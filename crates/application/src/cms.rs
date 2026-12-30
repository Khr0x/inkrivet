use std::num::NonZeroU32;

use inkrivet_core::{
    Document, EncodeError, Issue, Manifest, MediaKey, Mode, PublicImage, PublicPage, Resolution,
    Revision, Role, changed_paths, public_page, resolve, validate,
};

use crate::forms::MAX_RETENTION_DAYS;
use crate::part::part;
use crate::sections::{MAX_SECTION_NAME, MAX_SECTIONS};
use crate::{Draft, DraftStore, MediaStore, Release, ReleaseStore, StoreError};

/// How many releases are returned at a time.
const HISTORY_PAGE: usize = 30;

/// Who performs the operation. Taken from the session, never from the request body.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Actor {
    pub id: String,
    pub role: Role,
}

impl Actor {
    pub(crate) fn require(&self, role: Role) -> Result<(), Error> {
        if self.role >= role {
            Ok(())
        } else {
            Err(Error::Forbidden)
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum PublishOutcome {
    Created {
        revision: Revision,
        /// Compared with the previous release.
        changed_paths: Vec<String>,
    },
    /// It was already published. `active` may be newer.
    Replayed {
        revision: Revision,
        active: Revision,
    },
    /// The draft moved on and the requested revision was never published.
    Conflict { current_draft: Revision },
}

#[derive(Debug, PartialEq)]
pub enum PageLookup {
    Page(Box<PublicPage>),
    Redirect(String),
    NotFound,
    /// That revision is not published, or was already dropped.
    Unpublished,
}

/// One part of the history, newest first.
#[derive(Debug, PartialEq)]
pub struct History {
    pub releases: Vec<Release>,
    /// Where to continue from. `None` if there are no more.
    pub next: Option<Revision>,
}

/// A page of the draft or of a release, as a visitor sees it.
#[derive(Debug, PartialEq)]
pub struct Preview {
    pub revision: Revision,
    pub page: Box<PublicPage>,
}

/// What would happen when publishing the current draft.
#[derive(Debug, PartialEq)]
pub struct Review {
    pub revision: Revision,
    /// What prevents publishing it.
    pub issues: Vec<Issue>,
    pub changed_paths: Vec<String>,
    /// What it was compared with. `None` if the site has never been published.
    pub published: Option<Document>,
}

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("your role does not allow this")]
    Forbidden,
    #[error("the installation has no content yet")]
    NotInitialized,
    #[error("the installation already has content")]
    AlreadyInitialized,
    #[error("the draft is at revision {}", current.get())]
    Stale { current: Revision },
    #[error("that version is not in the history")]
    ReleaseNotFound,
    #[error("that image does not exist")]
    ImageNotFound,
    #[error("This form is no longer available.")]
    FormNotFound,
    #[error("the retention period must be between 1 and {MAX_RETENTION_DAYS} days")]
    InvalidRetention,
    #[error("that message no longer exists")]
    SubmissionNotFound,
    #[error("that saved section no longer exists")]
    SectionNotFound,
    #[error("the name must have between 1 and {MAX_SECTION_NAME} characters")]
    InvalidSectionName,
    #[error("there are already {MAX_SECTIONS} saved sections: delete one you no longer use")]
    TooManySections,
    #[error("the document has {} problems", .0.len())]
    Invalid(Vec<Issue>),
    #[error(transparent)]
    Encode(#[from] EncodeError),
    #[error("storage failed: {0}")]
    Store(#[from] StoreError),
}

/// Content of an installation: one draft and its releases.
pub struct Cms<S, M> {
    pub store: S,
    pub media: M,
    pub manifest: Manifest,
    /// How many releases are kept. `None`: all of them.
    pub history_limit: Option<NonZeroU32>,
}

impl<S: DraftStore + ReleaseStore, M: MediaStore> Cms<S, M> {
    /// Imports the seed as revision 1. Fails if the installation already has data.
    pub async fn import(&self, actor: &Actor, document: &Document) -> Result<(), Error> {
        actor.require(Role::Owner)?;
        let json = self.encode_draft(document)?;
        if self.store.initialize(&json, &actor.id).await? {
            Ok(())
        } else {
            Err(Error::AlreadyInitialized)
        }
    }

    /// Saves the draft if nobody changed it since `expected`.
    pub async fn save_draft(
        &self,
        actor: &Actor,
        expected: Revision,
        document: &Document,
    ) -> Result<Revision, Error> {
        actor.require(Role::Editor)?;
        let json = self.encode_draft(document)?;
        self.save(actor, expected, &json).await
    }

    pub async fn publish(
        &self,
        actor: &Actor,
        revision: Revision,
    ) -> Result<PublishOutcome, Error> {
        actor.require(Role::Publisher)?;
        if let Some(replayed) = self.replayed(revision).await? {
            return Ok(replayed);
        }
        let draft = self.draft().await?;
        if draft.revision != revision {
            return Ok(PublishOutcome::Conflict {
                current_draft: draft.revision,
            });
        }

        let document = decode(&draft.json)?;
        let issues = self.blockers(&document).await?;
        if !issues.is_empty() {
            return Err(Error::Invalid(issues));
        }
        let changed_paths =
            changed_paths(self.published().await?.as_ref(), &document, &self.manifest);

        // The insert requires the same revision that was just validated.
        let keep = self.history_limit;
        if self
            .store
            .insert_from_draft(revision, &actor.id, keep)
            .await?
        {
            return Ok(PublishOutcome::Created {
                revision,
                changed_paths,
            });
        }
        // Not inserted: another request published it first, or the draft moved on.
        match self.replayed(revision).await? {
            Some(replayed) => Ok(replayed),
            None => Ok(PublishOutcome::Conflict {
                current_draft: self.draft().await?.revision,
            }),
        }
    }

    /// Compares the saved draft with what is published. Changes nothing.
    pub async fn review(&self, actor: &Actor) -> Result<Review, Error> {
        actor.require(Role::Editor)?;
        let draft = self.draft().await?;
        let document = decode(&draft.json)?;
        let published = self.published().await?;
        Ok(Review {
            revision: draft.revision,
            issues: self.blockers(&document).await?,
            changed_paths: changed_paths(published.as_ref(), &document, &self.manifest),
            published,
        })
    }

    pub async fn history(&self, actor: &Actor, before: Option<Revision>) -> Result<History, Error> {
        actor.require(Role::Editor)?;
        let releases = self.store.releases(before, HISTORY_PAGE as u32 + 1).await?;
        let (releases, next) = part(releases, HISTORY_PAGE, |release| release.revision);
        Ok(History { releases, next })
    }

    /// The document of a release, exactly as published.
    pub async fn release(&self, actor: &Actor, revision: Revision) -> Result<String, Error> {
        actor.require(Role::Editor)?;
        let json = self.store.document_at(revision).await?;
        json.ok_or(Error::ReleaseNotFound)
    }

    /// A page of the draft or, with `release`, of that release. `None` if it does not exist.
    /// `language`: another one of the site, which visitors may not see yet.
    pub async fn preview(
        &self,
        actor: &Actor,
        page_id: &str,
        release: Option<Revision>,
        language: Option<&str>,
        media_url: &str,
    ) -> Result<Option<Preview>, Error> {
        actor.require(Role::Editor)?;
        let (revision, json) = match release {
            None => {
                let draft = self.draft().await?;
                (draft.revision, draft.json)
            }
            Some(revision) => match self.store.document_at(revision).await? {
                Some(json) => (revision, json),
                None => return Ok(None),
            },
        };
        let document = decode(&json)?;
        let language = language.filter(|code| document.translates_into(code));
        let Some(page) = document.pages.iter().find(|page| page.id == page_id) else {
            return Ok(None);
        };
        let mut page = Box::new(public_page(&document, page, &self.manifest, language));
        self.add_media(&mut page, media_url).await?;
        Ok(Some(Preview { revision, page }))
    }

    /// Copies a release into a new draft. The public site does not change.
    pub async fn restore(
        &self,
        actor: &Actor,
        release: Revision,
        expected_draft: Revision,
    ) -> Result<Revision, Error> {
        actor.require(Role::Publisher)?;
        let json = self
            .store
            .document_at(release)
            .await?
            .ok_or(Error::ReleaseNotFound)?;
        // The manifest may have changed since it was published.
        let json = self.encode_draft(&decode(&json)?)?;
        self.save(actor, expected_draft, &json).await
    }

    /// What is shown at `path` in one exact release, without mixing revisions.
    /// `media_url` is the base of public media URLs.
    pub async fn page_at(
        &self,
        revision: Revision,
        path: &str,
        media_url: &str,
    ) -> Result<PageLookup, Error> {
        let Some(json) = self.store.document_at(revision).await? else {
            return Ok(PageLookup::Unpublished);
        };
        let mut page = match resolve(&decode(&json)?, path, &self.manifest) {
            Resolution::Page(page) => page,
            Resolution::Redirect(target) => return Ok(PageLookup::Redirect(target)),
            Resolution::NotFound => return Ok(PageLookup::NotFound),
        };
        self.add_media(&mut page, media_url).await?;
        Ok(PageLookup::Page(page))
    }

    async fn add_media(&self, page: &mut PublicPage, media_url: &str) -> Result<(), Error> {
        let ids = page.media_ids(&self.manifest);
        if ids.is_empty() {
            return Ok(());
        }
        for media in self.media.public_media(&ids).await? {
            let key = MediaKey::public(&media.id, &media.file);
            if let Some(url) = key.and_then(|key| key.url(media_url)) {
                let image = PublicImage {
                    url,
                    width: media.width,
                    height: media.height,
                };
                page.media.insert(media.id, image);
            }
        }
        Ok(())
    }

    async fn save(&self, actor: &Actor, expected: Revision, json: &str) -> Result<Revision, Error> {
        match self
            .store
            .save_if_revision(expected, json, &actor.id)
            .await?
        {
            Some(revision) => Ok(revision),
            None => Err(Error::Stale {
                current: self.draft().await?.revision,
            }),
        }
    }

    async fn draft(&self) -> Result<Draft, Error> {
        self.store.draft().await?.ok_or(Error::NotInitialized)
    }

    pub(crate) async fn published(&self) -> Result<Option<Document>, Error> {
        let Some(active) = self.store.active_revision().await? else {
            return Ok(None);
        };
        let json = self.store.document_at(active).await?;
        json.as_deref().map(decode).transpose()
    }

    /// What prevents publishing the document.
    async fn blockers(&self, document: &Document) -> Result<Vec<Issue>, Error> {
        let ready_media = self.media.ready_media().await?;
        let mode = Mode::Publish {
            ready_media: &ready_media,
        };
        Ok(validate(document, &self.manifest, mode))
    }

    async fn replayed(&self, revision: Revision) -> Result<Option<PublishOutcome>, Error> {
        if self.store.document_at(revision).await?.is_none() {
            return Ok(None);
        }
        // Read afterwards: that way the active one is never older than the revision found.
        let active = self.store.active_revision().await?;
        Ok(active.map(|active| PublishOutcome::Replayed { revision, active }))
    }

    fn encode_draft(&self, document: &Document) -> Result<String, Error> {
        let issues = validate(document, &self.manifest, Mode::Draft);
        if issues.is_empty() {
            Ok(document.to_json()?)
        } else {
            Err(Error::Invalid(issues))
        }
    }
}

/// Reads a stored document: if it cannot be parsed, the stored data is wrong.
fn decode(json: &str) -> Result<Document, Error> {
    Document::from_json(json).map_err(|error| Error::Store(error.into()))
}
