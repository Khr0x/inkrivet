//! Use cases against a temporary on-disk SQLite database.

use std::collections::BTreeSet;
use std::num::NonZeroU32;
use std::sync::Arc;

use inkrivet_application::{
    Actor, Cms, DraftStore, Error, MediaStore, PageLookup, PublicMedia, PublishOutcome,
    ReleaseStore, StoreError,
};
use inkrivet_core::{Document, IssueCode, Manifest, Revision, Role};
use inkrivet_sqlite::SqliteStore;
use tempfile::TempDir;

const SEED: &str = include_str!("../../../contracts/fixtures/loma-cafe.document.json");
const MANIFEST: &str = include_str!("../../../contracts/blocks/loma-cafe.manifest.json");

struct Media(BTreeSet<String>);

impl MediaStore for Media {
    async fn public_media(&self, _: &BTreeSet<String>) -> Result<Vec<PublicMedia>, StoreError> {
        Ok(Vec::new())
    }

    async fn ready_media(&self) -> Result<BTreeSet<String>, StoreError> {
        Ok(self.0.clone())
    }
}

type TestCms = Cms<SqliteStore, Media>;

fn rev(value: u64) -> Revision {
    Revision::try_from(value).unwrap()
}

fn actor(role: Role) -> Actor {
    Actor {
        id: "usr_ana".into(),
        role,
    }
}

fn owner() -> Actor {
    actor(Role::Owner)
}

fn manifest() -> Manifest {
    Manifest::from_json(MANIFEST).unwrap()
}

/// The seed with another title on the home page.
fn titled(title: &str) -> Document {
    let mut doc = Document::from_json(SEED).unwrap();
    doc.pages[0].blocks[0]
        .props
        .insert("title".into(), title.into());
    doc
}

fn title(json: &str) -> String {
    let doc = Document::from_json(json).unwrap();
    doc.pages[0].blocks[0].props["title"]
        .as_str()
        .unwrap()
        .into()
}

async fn open(dir: &TempDir) -> TestCms {
    Cms {
        store: SqliteStore::open(dir.path().join("site.db")).await.unwrap(),
        media: Media(BTreeSet::from(["img_farm".into()])),
        manifest: manifest(),
        history_limit: None,
    }
}

/// New installation with the title "one" at revision 1.
async fn site() -> (TempDir, TestCms) {
    let dir = TempDir::new().unwrap();
    let cms = open(&dir).await;
    cms.import(&owner(), &titled("one")).await.unwrap();
    (dir, cms)
}

async fn draft_title(cms: &TestCms) -> (u64, String) {
    let draft = cms.store.draft().await.unwrap().unwrap();
    (draft.revision.get(), title(&draft.json))
}

async fn release_title(cms: &TestCms, revision: u64) -> Option<String> {
    let json = cms.store.document_at(rev(revision)).await.unwrap();
    json.map(|json| title(&json))
}

async fn active(cms: &TestCms) -> Option<u64> {
    let active = cms.store.active_revision().await.unwrap();
    active.map(Revision::get)
}

#[tokio::test]
async fn import_runs_once() {
    let dir = TempDir::new().unwrap();
    let cms = open(&dir).await;
    assert!(matches!(
        cms.save_draft(&owner(), rev(1), &titled("x")).await,
        Err(Error::NotInitialized)
    ));
    assert!(matches!(
        cms.publish(&owner(), rev(1)).await,
        Err(Error::NotInitialized)
    ));

    cms.import(&owner(), &titled("one")).await.unwrap();
    assert!(matches!(
        cms.import(&owner(), &titled("other")).await,
        Err(Error::AlreadyInitialized)
    ));
    assert_eq!(draft_title(&cms).await, (1, "one".into()));
    assert_eq!(active(&cms).await, None);
}

#[tokio::test]
async fn data_survives_reopening() {
    let (dir, cms) = site().await;
    cms.save_draft(&owner(), rev(1), &titled("two"))
        .await
        .unwrap();
    cms.publish(&owner(), rev(2)).await.unwrap();
    cms.store.close().await;

    let cms = open(&dir).await;
    assert_eq!(draft_title(&cms).await, (2, "two".into()));
    assert_eq!(release_title(&cms, 2).await.as_deref(), Some("two"));
}

#[tokio::test]
async fn stale_save_keeps_the_newer_draft() {
    let (_dir, cms) = site().await;
    let saved = cms.save_draft(&owner(), rev(1), &titled("two")).await;
    assert_eq!(saved.unwrap(), rev(2));

    match cms.save_draft(&owner(), rev(1), &titled("old")).await {
        Err(Error::Stale { current }) => assert_eq!(current, rev(2)),
        other => panic!("{other:?}"),
    }
    assert_eq!(draft_title(&cms).await, (2, "two".into()));
}

/// Also checks that the futures with SQLite are `Send`, as Axum requires.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn only_one_of_many_concurrent_saves_wins() {
    let (_dir, cms) = site().await;
    let cms = Arc::new(cms);
    let tasks: Vec<_> = (0..20)
        .map(|i| {
            let cms = Arc::clone(&cms);
            tokio::spawn(async move {
                let doc = titled(&format!("tab {i}"));
                cms.save_draft(&owner(), rev(1), &doc).await
            })
        })
        .collect();

    let mut winners = Vec::new();
    for (i, task) in tasks.into_iter().enumerate() {
        match task.await.unwrap() {
            Ok(revision) => winners.push((revision.get(), format!("tab {i}"))),
            Err(Error::Stale { current }) => assert_eq!(current, rev(2)),
            Err(other) => panic!("{other:?}"),
        }
    }
    assert_eq!(winners, [draft_title(&cms).await]);
}

#[tokio::test]
async fn invalid_save_does_not_advance_the_revision() {
    let (_dir, cms) = site().await;
    let mut doc = titled("two");
    doc.pages[0].blocks[0].kind = "video".into();
    match cms.save_draft(&owner(), rev(1), &doc).await {
        Err(Error::Invalid(issues)) => assert_eq!(issues[0].code, IssueCode::UnknownBlock),
        other => panic!("{other:?}"),
    }

    let mut doc = titled("two");
    doc.globals.footer = "a".repeat(600 * 1024);
    assert!(matches!(
        cms.save_draft(&owner(), rev(1), &doc).await,
        Err(Error::Encode(_))
    ));
    assert_eq!(draft_title(&cms).await, (1, "one".into()));
}

#[tokio::test]
async fn saving_does_not_change_the_published_site() {
    let (_dir, cms) = site().await;
    let created = cms.publish(&owner(), rev(1)).await.unwrap();
    assert_eq!(
        created,
        PublishOutcome::Created {
            revision: rev(1),
            changed_paths: vec!["/".into()],
        }
    );

    cms.save_draft(&owner(), rev(1), &titled("two"))
        .await
        .unwrap();
    assert_eq!(active(&cms).await, Some(1));
    assert_eq!(release_title(&cms, 1).await.as_deref(), Some("one"));
    assert_eq!(release_title(&cms, 2).await, None);
}

#[tokio::test]
async fn repeated_publish_reports_the_active_revision() {
    let (_dir, cms) = site().await;
    cms.publish(&owner(), rev(1)).await.unwrap();
    let replayed = |active| PublishOutcome::Replayed {
        revision: rev(1),
        active: rev(active),
    };
    assert_eq!(cms.publish(&owner(), rev(1)).await.unwrap(), replayed(1));

    cms.save_draft(&owner(), rev(1), &titled("two"))
        .await
        .unwrap();
    cms.publish(&owner(), rev(2)).await.unwrap();
    // Repeating an old request does not activate it again.
    assert_eq!(cms.publish(&owner(), rev(1)).await.unwrap(), replayed(2));
    assert_eq!(active(&cms).await, Some(2));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn concurrent_publishes_create_one_release() {
    let (_dir, cms) = site().await;
    let cms = Arc::new(cms);
    let tasks: Vec<_> = (0..20)
        .map(|_| {
            let cms = Arc::clone(&cms);
            tokio::spawn(async move { cms.publish(&owner(), rev(1)).await.unwrap() })
        })
        .collect();
    let mut created = 0;
    for task in tasks {
        match task.await.unwrap() {
            PublishOutcome::Created { .. } => created += 1,
            PublishOutcome::Replayed { active, .. } => assert_eq!(active, rev(1)),
            other => panic!("{other:?}"),
        }
    }
    assert_eq!(created, 1);
}

#[tokio::test]
async fn publishing_an_outdated_draft_conflicts() {
    let (_dir, cms) = site().await;
    cms.save_draft(&owner(), rev(1), &titled("two"))
        .await
        .unwrap();
    for never_published in [1, 9] {
        assert_eq!(
            cms.publish(&owner(), rev(never_published)).await.unwrap(),
            PublishOutcome::Conflict {
                current_draft: rev(2)
            }
        );
    }
    assert_eq!(active(&cms).await, None);
}

/// Another tab saves right while the release is being validated.
#[tokio::test]
async fn draft_changed_during_validation_is_not_published() {
    struct SavesMeanwhile(SqliteStore);
    impl MediaStore for SavesMeanwhile {
        async fn public_media(&self, _: &BTreeSet<String>) -> Result<Vec<PublicMedia>, StoreError> {
            unreachable!()
        }

        async fn ready_media(&self) -> Result<BTreeSet<String>, StoreError> {
            let json = titled("intruder").to_json()?;
            self.0.save_if_revision(rev(1), &json, "usr_bob").await?;
            Ok(BTreeSet::from(["img_farm".into()]))
        }
    }

    let (_dir, cms) = site().await;
    let racing = Cms {
        store: cms.store.clone(),
        media: SavesMeanwhile(cms.store.clone()),
        manifest: manifest(),
        history_limit: None,
    };
    assert_eq!(
        racing.publish(&owner(), rev(1)).await.unwrap(),
        PublishOutcome::Conflict {
            current_draft: rev(2)
        }
    );
    assert_eq!(active(&cms).await, None);
}

#[tokio::test]
async fn incomplete_drafts_are_saved_but_not_published() {
    let (_dir, mut cms) = site().await;
    cms.save_draft(&owner(), rev(1), &titled("")).await.unwrap();
    match cms.publish(&owner(), rev(2)).await {
        Err(Error::Invalid(issues)) => assert_eq!(issues[0].code, IssueCode::Required),
        other => panic!("{other:?}"),
    }

    cms.save_draft(&owner(), rev(2), &titled("three"))
        .await
        .unwrap();
    cms.media.0.clear();
    match cms.publish(&owner(), rev(3)).await {
        Err(Error::Invalid(issues)) => assert_eq!(issues[0].code, IssueCode::MissingMedia),
        other => panic!("{other:?}"),
    }
    assert_eq!(active(&cms).await, None);
}

/// The example in the spec: restoring a version creates a higher revision.
#[tokio::test]
async fn restore_creates_a_new_draft() {
    let (_dir, cms) = site().await;
    cms.publish(&owner(), rev(1)).await.unwrap();
    cms.save_draft(&owner(), rev(1), &titled("two"))
        .await
        .unwrap();
    cms.publish(&owner(), rev(2)).await.unwrap();

    assert_eq!(cms.restore(&owner(), rev(1), rev(2)).await.unwrap(), rev(3));
    assert_eq!(draft_title(&cms).await, (3, "one".into()));
    assert_eq!(active(&cms).await, Some(2), "restoring does not publish");

    cms.publish(&owner(), rev(3)).await.unwrap();
    assert_eq!(active(&cms).await, Some(3));
    assert_eq!(release_title(&cms, 3).await.as_deref(), Some("one"));
    assert_eq!(release_title(&cms, 2).await.as_deref(), Some("two"));
}

#[tokio::test]
async fn restore_rejects_stale_drafts_and_unknown_releases() {
    let (_dir, cms) = site().await;
    cms.publish(&owner(), rev(1)).await.unwrap();
    cms.save_draft(&owner(), rev(1), &titled("two"))
        .await
        .unwrap();

    assert!(matches!(
        cms.restore(&owner(), rev(1), rev(1)).await,
        Err(Error::Stale { current }) if current == rev(2)
    ));
    assert!(matches!(
        cms.restore(&owner(), rev(2), rev(2)).await,
        Err(Error::ReleaseNotFound)
    ));
    assert_eq!(draft_title(&cms).await, (2, "two".into()));
}

#[tokio::test]
async fn publishing_forgets_the_oldest_releases_past_the_limit() {
    let (_dir, mut cms) = site().await;
    let kept = async |cms: &TestCms| -> Vec<u64> {
        let releases = cms.store.releases(None, 100).await.unwrap();
        releases.iter().map(|r| r.revision.get()).collect()
    };
    // Without a limit, none are deleted.
    cms.publish(&owner(), rev(1)).await.unwrap();
    for (revision, name) in (1..).zip(["two", "three", "four"]) {
        let next = cms.save_draft(&owner(), rev(revision), &titled(name)).await;
        cms.publish(&owner(), next.unwrap()).await.unwrap();
    }
    assert_eq!(kept(&cms).await, [4, 3, 2, 1]);

    cms.history_limit = NonZeroU32::new(2);
    // Whatever publishes nothing new does not delete either.
    cms.publish(&owner(), rev(4)).await.unwrap();
    cms.save_draft(&owner(), rev(4), &titled("five"))
        .await
        .unwrap();
    cms.publish(&owner(), rev(9)).await.unwrap();
    assert_eq!(kept(&cms).await, [4, 3, 2, 1]);

    let outcome = cms.publish(&owner(), rev(5)).await.unwrap();
    assert!(matches!(outcome, PublishOutcome::Created { .. }));
    assert_eq!(kept(&cms).await, [5, 4]);
    assert_eq!(release_title(&cms, 5).await.as_deref(), Some("five"));

    // What was dropped is reported like something that was never published.
    assert!(matches!(
        cms.restore(&owner(), rev(1), rev(5)).await,
        Err(Error::ReleaseNotFound)
    ));
    assert_eq!(
        cms.page_at(rev(1), "/", "/m").await.unwrap(),
        PageLookup::Unpublished
    );
    assert_eq!(
        cms.publish(&owner(), rev(1)).await.unwrap(),
        PublishOutcome::Conflict {
            current_draft: rev(5)
        }
    );

    // With a limit of one, the live one remains.
    cms.history_limit = NonZeroU32::new(1);
    cms.restore(&owner(), rev(4), rev(5)).await.unwrap();
    cms.publish(&owner(), rev(6)).await.unwrap();
    assert_eq!(kept(&cms).await, [6]);
    assert_eq!(active(&cms).await, Some(6));
}

#[tokio::test]
async fn roles() {
    let (_dir, cms) = site().await;
    let editor = actor(Role::Editor);
    let publisher = actor(Role::Publisher);

    cms.save_draft(&editor, rev(1), &titled("two"))
        .await
        .unwrap();
    assert!(matches!(
        cms.publish(&editor, rev(2)).await,
        Err(Error::Forbidden)
    ));
    cms.publish(&publisher, rev(2)).await.unwrap();
    assert!(matches!(
        cms.restore(&editor, rev(2), rev(2)).await,
        Err(Error::Forbidden)
    ));
    cms.restore(&publisher, rev(2), rev(2)).await.unwrap();
    assert!(matches!(
        cms.import(&publisher, &titled("x")).await,
        Err(Error::Forbidden)
    ));
}
