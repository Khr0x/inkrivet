//! What the site and the proxy receive.

use axum::body::Body;
use axum::http::{Request, StatusCode};
use inkrivet_core::Manifest;
use serde_json::{Value, json};

use crate::site::{MANIFEST, SERVICE, Site, cookie, document};

#[tokio::test]
async fn internal_routes_require_the_service_credential() {
    let site = Site::new().await;
    for path in ["/internal/v1/ready", "/internal/v1/live"] {
        for header in [
            ("authorization", "Bearer another"),
            ("authorization", SERVICE),
            // A panel session does not give access.
            ("cookie", &cookie("owner")),
        ] {
            let reply = site.get(path, header).await;
            reply.assert_error(401, "unauthenticated");
        }
    }

    let ready = site.internal("/internal/v1/ready").await;
    assert_eq!(ready.status, 200);
    let expected = include_str!("../../../../contracts/fixtures/readiness.json");
    let mut expected: Value = serde_json::from_str(expected).unwrap();
    let manifest = Manifest::from_json(MANIFEST).unwrap();
    expected["manifestId"] = json!(manifest.manifest_id);
    assert_eq!(ready.json(), expected);

    let live = site.internal("/internal/v1/live").await;
    live.assert_error(503, "unavailable");
}

#[tokio::test]
async fn pages_are_resolved_within_one_release() {
    let site = Site::new().await;
    site.publish("owner", 1).await;
    let mut next = document(19500);
    next["globals"]["navigation"] = json!([{ "pageId": "pg_tastings", "label": "Tastings" }]);
    next["redirects"] = json!([{ "from": "/old", "pageId": "pg_tastings" }]);
    let mut hidden = next["pages"][0]["blocks"][0].clone();
    hidden["id"] = json!("blk_hidden");
    hidden["visible"] = json!(false);
    hidden["props"]["title"] = json!("Secret");
    let tastings = json!({
        "id": "pg_tastings", "path": "/tastings", "layout": "default",
        "seo": { "title": "Tastings", "description": "", "index": false },
        "blocks": [hidden]
    });
    next["pages"].as_array_mut().unwrap().push(tastings);
    assert_eq!(site.save("owner", 1, &next).await.status, 200);

    // Until published, neither the new page nor its revision exists for visitors.
    site.page(1, "/tastings")
        .await
        .assert_error(404, "page_not_found");
    site.page(2, "/tastings").await.assert_error(410, "gone");
    site.page(0, "/").await.assert_error(410, "gone");

    assert_eq!(site.publish("owner", 2).await.status, 201);
    assert_eq!(
        site.page(2, "/tastings").await.json(),
        json!({
            "kind": "page", "language": "en", "languages": [], "home": "/",
            "theme": "loma", "style": {}, "name": "Loma Café",
            "footer": "Tuxtla Gutiérrez, Chiapas",
            "navigation": [{ "label": "Tastings", "href": "/tastings" }],
            "path": "/tastings", "layout": "default",
            "seo": { "title": "Tastings", "description": "", "index": false },
            "blocks": [], "media": {}
        }),
        "no hidden blocks or internal IDs"
    );
    assert_eq!(
        site.page(2, "/old").await.json(),
        json!({ "kind": "redirect", "location": "/tastings" })
    );
    // The previous revision stays the same.
    let old = site.page(1, "/").await.json();
    assert_eq!(old["navigation"][0]["label"], "Home");
    let external = "/internal/v1/releases/1/page?path=/";
    let external = site.get(external, ("accept", "*/*")).await;
    external.assert_error(401, "unauthenticated");
}

#[tokio::test]
async fn an_empty_installation_is_unavailable() {
    let site = Site::empty().await;
    site.draft("owner").await.assert_error(503, "unavailable");
    assert_eq!(site.internal("/internal/v1/ready").await.status, 200);
}

/// A database failure must not look like missing content nor reveal details.
#[tokio::test]
async fn storage_failures_are_reported_as_unavailable() {
    let site = Site::new().await;
    sqlx::query("ALTER TABLE releases RENAME TO broken")
        .execute(&site.db)
        .await
        .unwrap();
    for path in ["/internal/v1/ready", "/internal/v1/live"] {
        let reply = site.internal(path).await;
        reply.assert_error(503, "unavailable");
        assert!(!String::from_utf8_lossy(&reply.body).contains("releases"));
    }
}

#[tokio::test]
async fn media_is_public_and_immutable() {
    let site = Site::new().await;
    let photo = site
        .get("/_cms/media/img_farm/960.webp", ("accept", "*/*"))
        .await;
    assert_eq!(photo.status, 200);
    assert_eq!(photo.body, b"photo");
    assert_eq!(photo.headers["content-type"], "image/webp");
    assert_eq!(photo.headers["x-content-type-options"], "nosniff");
    assert!(
        photo.headers["cache-control"]
            .to_str()
            .unwrap()
            .contains("immutable")
    );

    for path in [
        "/_cms/media/img_farm/480.webp",
        "/_cms/media/img_farm/..%2f..%2f..%2fsite.db",
        "/_cms/media/..%2foriginals/img_farm.webp",
        "/other",
    ] {
        let reply = site.get(path, ("accept", "*/*")).await;
        reply.assert_error(404, "not_found");
        assert!(!reply.headers.contains_key("cache-control"));
    }
}

#[tokio::test]
async fn request_id_is_kept_or_created() {
    let site = Site::new().await;
    let reply = site.get("/other", ("x-request-id", "edge-1")).await;
    assert_eq!(reply.headers["x-request-id"], "edge-1");
    let reply = site.get("/other", ("accept", "*/*")).await;
    assert!(!reply.headers["x-request-id"].is_empty());
}

#[tokio::test]
async fn previewing_the_draft_needs_the_service_and_a_session() {
    let site = Site::new().await;
    assert_eq!(site.publish("owner", 1).await.status, 201);
    assert_eq!(
        site.save("editor", 1, &document(21500)).await.status,
        StatusCode::OK
    );
    let preview = async |page: &str, session: Option<&str>, service: bool| {
        let mut request = Request::get(format!("/internal/v1/preview/{page}"));
        if let Some(session) = session {
            request = request.header("cookie", cookie(session));
        }
        if service {
            request = request.header("authorization", format!("Bearer {SERVICE}"));
        }
        site.send(request.body(Body::empty()).unwrap()).await
    };

    let reply = preview("pg_home", Some("editor"), true).await;
    assert_eq!(reply.status, StatusCode::OK);
    assert_eq!(reply.headers["cache-control"], "no-store");
    let body = reply.json();
    assert_eq!(body["revision"], 2);
    let block = &body["page"]["blocks"][0];
    assert_eq!(block["id"], "blk_menu");
    assert_eq!(block["props"]["items"][0]["priceMinor"], 21500);
    // Before visitors can see it.
    let spanish = preview("pg_home?language=es", Some("editor"), true).await;
    assert_eq!(spanish.json()["page"]["path"], "/es");
    let unknown = preview("pg_home?language=fr", Some("editor"), true).await;
    assert_eq!(unknown.json()["page"]["path"], "/");
    // What is published stays the same.
    let live = site.page(1, "/").await.json();
    assert_eq!(live["blocks"][0]["props"]["items"][0]["priceMinor"], 19500);

    for (session, service) in [
        (None, true),
        (Some("another"), true),
        (Some("editor"), false),
    ] {
        let reply = preview("pg_home", session, service).await;
        reply.assert_error(401, "unauthenticated");
    }
    let missing = preview("pg_other", Some("editor"), true).await;
    missing.assert_error(404, "page_not_found");
}
