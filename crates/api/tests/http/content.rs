//! Draft, publishing and history.

use axum::body::Body;
use axum::http::{Request, StatusCode};
use inkrivet_api::images;
use inkrivet_application::csrf_token;
use inkrivet_storage::MediaStorage;
use serde_json::{Value, json};

use crate::site::{DRAFT, RELEASES, Reply, SEED, SERVICE, Site, cookie, document, edit};

/// The example in section 8 of the spec.
#[tokio::test]
async fn price_change_from_draft_to_release() {
    let site = Site::new().await;
    let first = site.publish("owner", 1).await;
    assert_eq!(first.status, 201);

    let draft = site.draft("editor").await;
    assert_eq!(draft.headers["etag"], "\"draft-1\"");
    assert_eq!(draft.headers["cache-control"], "no-store");
    assert_eq!(draft.json(), document(19500));

    let saved = site.save("editor", 1, &document(21500)).await;
    assert_eq!(saved.status, 200);
    assert_eq!(saved.headers["etag"], "\"draft-2\"");
    assert_eq!(saved.json(), json!({ "revision": 2 }));
    let live = site.internal("/internal/v1/live").await;
    assert_eq!(live.json()["activeRevision"], 1, "saving does not publish");

    let published = site.publish("publisher", 2).await;
    assert_eq!(published.status, 201);
    let mut expected = json!({
        "publishedRevision": 2, "activeRevision": 2,
        "changedPaths": ["/"], "replayed": false
    });
    assert_eq!(published.json(), expected);

    let repeated = site.publish("publisher", 2).await;
    assert_eq!(repeated.status, 200);
    expected["replayed"] = json!(true);
    expected["changedPaths"] = json!([]);
    assert_eq!(repeated.json(), expected);
    assert_eq!(
        site.publish("publisher", 1).await.json()["activeRevision"],
        2
    );

    let restored = site.restore("publisher", "1", 2).await;
    assert_eq!(restored.headers["etag"], "\"draft-3\"");
    assert_eq!(site.draft("editor").await.json(), document(19500));
}

#[tokio::test]
async fn revision_errors() {
    let site = Site::new().await;
    let request = edit("PUT", DRAFT, "editor");
    let missing = request.body(document(1).to_string().into()).unwrap();
    let missing = site.send(missing).await;
    missing.assert_error(428, "revision_required");

    assert_eq!(site.save("editor", 1, &document(2)).await.status, 200);
    let stale = site.save("editor", 1, &document(3)).await;
    stale.assert_error(412, "stale_revision");
    assert_eq!(site.draft("editor").await.json(), document(2));

    site.publish("owner", 1).await.assert_error(409, "conflict");
    assert_eq!(site.publish("owner", 2).await.status, 201);
    let stale = site.restore("owner", "2", 1).await;
    stale.assert_error(409, "conflict");
    for unknown in ["1", "0", "99"] {
        let reply = site.restore("owner", unknown, 2).await;
        reply.assert_error(404, "not_found");
    }
}

#[tokio::test]
async fn invalid_documents() {
    let site = Site::new().await;
    let mut unknown_block = document(1);
    unknown_block["pages"][0]["blocks"][0]["type"] = json!("video");
    let reply = site.save("owner", 1, &unknown_block).await;
    reply.assert_error(422, "validation_failed");
    assert_eq!(
        reply.json()["issues"],
        json!([{
            "code": "unknown_block", "pageId": "pg_home",
            "blockId": "blk_menu", "field": "type"
        }])
    );

    let mut unknown_field = document(1);
    unknown_field["role"] = json!("owner");
    let reply = site.save("owner", 1, &unknown_field).await;
    reply.assert_error(400, "invalid_request");

    let mut large = document(1);
    for (size, limit) in [(600 * 1024, "document"), (2 * 1024 * 1024, "request body")] {
        large["globals"]["footer"] = json!("a".repeat(size));
        let reply = site.save("owner", 1, &large).await;
        assert_eq!(reply.status, 413, "limit of {limit}");
        assert_eq!(reply.json()["code"], "too_large");
    }

    let request = edit("PUT", DRAFT, "owner").header("if-match", "\"draft-1\"");
    let reply = site.send(request.body("{".into()).unwrap()).await;
    reply.assert_error(400, "invalid_request");
    let request = Request::post(RELEASES)
        .header("cookie", cookie("owner"))
        .header("x-csrf-token", csrf_token("owner"));
    let reply = site.send(request.body("a=1".into()).unwrap()).await;
    reply.assert_error(415, "unsupported_media");

    assert_eq!(site.draft("owner").await.headers["etag"], "\"draft-1\"");
}

#[tokio::test]
async fn images_must_be_in_the_library_to_publish() {
    let site = Site::new().await;
    let seed: Value = serde_json::from_str(SEED).unwrap();
    assert_eq!(site.save("owner", 1, &seed).await.status, 200);
    let reply = site.publish("owner", 2).await;
    reply.assert_error(422, "validation_failed");
    assert_eq!(reply.json()["issues"][0]["code"], "missing_media");

    let mut photo = std::io::Cursor::new(Vec::new());
    image::RgbImage::new(20, 10)
        .write_to(&mut photo, image::ImageFormat::Png)
        .unwrap();
    let photo = images::prepare("img_farm", "farm", photo.into_inner()).unwrap();
    let files = MediaStorage::open(&site.media).unwrap();
    images::store(photo, &files, &site.store, "usr_owner")
        .await
        .unwrap();
    assert_eq!(site.publish("owner", 2).await.status, 201);

    let page = site.page(2, "/").await.json();
    assert_eq!(
        page["media"],
        json!({ "img_farm": {
            "url": "https://cdn.example/img_farm/20.jpg", "width": 20, "height": 10
        } })
    );
    let photo = site
        .get("/_cms/media/img_farm/20.jpg", ("accept", "*/*"))
        .await;
    assert_eq!(photo.headers["content-type"], "image/jpeg");
    let original = site
        .get("/_cms/media/originals/img_farm.png", ("accept", "*/*"))
        .await;
    original.assert_error(404, "not_found");
}

#[tokio::test]
async fn the_review_compares_the_draft_with_the_release() {
    let site = Site::new().await;
    let review = async |session: &str| {
        let request = edit("POST", "/_cms/api/v1/draft/validate", session);
        site.send(request.body(Body::empty()).unwrap()).await
    };
    let first = review("editor").await.json();
    assert_eq!(first["revision"], 1);
    assert_eq!(first["published"], Value::Null);
    assert_eq!(first["changedPaths"], json!(["/"]));

    site.publish("owner", 1).await;
    let same = review("editor").await.json();
    assert_eq!(same["changedPaths"], json!([]));
    assert_eq!(same["published"], document(19500));

    let mut incomplete = document(21500);
    incomplete["pages"][0]["blocks"][0]["props"]["title"] = json!("");
    site.save("editor", 1, &incomplete).await;
    let blocked = review("editor").await.json();
    assert_eq!(blocked["revision"], 2);
    assert_eq!(blocked["changedPaths"], json!(["/"]));
    assert_eq!(blocked["issues"][0]["field"], "title");
    assert_eq!(blocked["issues"].as_array().unwrap().len(), 1);
    // Reviewing does not publish, and publishing reaches the same conclusion.
    assert_eq!(site.page(2, "/").await.status, StatusCode::GONE);
    site.publish("owner", 2)
        .await
        .assert_error(422, "validation_failed");

    let request = Request::post("/_cms/api/v1/draft/validate").header("cookie", cookie("editor"));
    let forged = site.send(request.body(Body::empty()).unwrap()).await;
    forged.assert_error(403, "forbidden");
}

#[tokio::test]
async fn the_history_lists_every_release() {
    let site = Site::new().await;
    let history = async |query: &str| {
        site.get(&format!("{RELEASES}{query}"), ("cookie", &cookie("editor")))
            .await
    };
    let empty = history("").await.json();
    assert_eq!(
        empty,
        json!({ "releases": [], "next": null, "limit": null })
    );

    // 31 releases: one more than the first response can hold.
    site.publish("owner", 1).await;
    for revision in 1..31 {
        site.save("editor", revision, &document(revision)).await;
        let reply = site.publish("publisher", revision + 1).await;
        assert_eq!(reply.status, 201);
    }
    // The first one was imported from the command line.
    site.sql("UPDATE releases SET published_by = 'cli', published_at = '2026-12-01 09:05:00' WHERE source_rev = 1")
        .await;

    let first = history("").await;
    assert_eq!(first.headers["cache-control"], "no-store");
    let first = first.json();
    let revisions = |list: &Value| -> Vec<u64> {
        let releases = list["releases"].as_array().unwrap().iter();
        releases.map(|r| r["revision"].as_u64().unwrap()).collect()
    };
    assert_eq!(revisions(&first), (2..=31).rev().collect::<Vec<_>>());
    assert_eq!(
        first["releases"][0]["publishedBy"],
        "publisher@loma.example"
    );
    assert_eq!(first["next"], 2);
    assert_eq!(
        history("?before=2").await.json(),
        json!({
            "releases": [{ "revision": 1, "publishedAt": "2026-12-01T09:05:00Z", "publishedBy": null }],
            "next": null,
            "limit": null
        })
    );
    assert_eq!(history("?before=0").await.status, 400);
}

#[tokio::test]
async fn a_release_can_be_seen_again_with_a_session() {
    let site = Site::new().await;
    site.publish("owner", 1).await;
    site.save("editor", 1, &document(21500)).await;

    let release = format!("{RELEASES}/1");
    let editor = cookie("editor");
    let reply = site.get(&release, ("cookie", &editor)).await;
    assert_eq!(reply.headers["content-type"], "application/json");
    assert_eq!(reply.json(), document(19500));
    for path in [RELEASES, release.as_str()] {
        let anonymous = site.get(path, ("accept", "*/*")).await;
        anonymous.assert_error(401, "unauthenticated");
    }
    // The draft is not a release.
    for unknown in ["2", "0"] {
        let path = format!("{RELEASES}/{unknown}");
        let reply = site.get(&path, ("cookie", &editor)).await;
        reply.assert_error(404, "not_found");
    }

    let preview = async |path: &str, session: &str| {
        let request = Request::get(format!("/internal/v1/preview/{path}"))
            .header("authorization", format!("Bearer {SERVICE}"))
            .header("cookie", cookie(session));
        site.send(request.body(Body::empty()).unwrap()).await
    };
    let price = |reply: &Reply| {
        let item = "/page/blocks/0/props/items/0/priceMinor";
        reply.json().pointer(item).cloned()
    };
    let old = preview("pg_home?release=1", "editor").await;
    assert_eq!(old.json()["revision"], 1);
    assert_eq!(price(&old), Some(json!(19500)));
    let draft = preview("pg_home", "editor").await;
    assert_eq!(price(&draft), Some(json!(21500)));
    for missing in ["pg_home?release=2", "pg_other?release=1"] {
        let reply = preview(missing, "editor").await;
        reply.assert_error(404, "page_not_found");
    }
    let stranger = preview("pg_home?release=1", "another").await;
    stranger.assert_error(401, "unauthenticated");
}
