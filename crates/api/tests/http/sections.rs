//! Sections kept to use them again.

use serde_json::{Value, json};

use crate::site::{Reply, Site, cookie, document, edit};

const SECTIONS: &str = "/_cms/api/v1/sections";

impl Site {
    async fn keep(&self, session: &str, name: &str, block: &Value) -> Reply {
        let body = json!({ "name": name, "block": block }).to_string();
        self.send(edit("POST", SECTIONS, session).body(body.into()).unwrap())
            .await
    }

    async fn kept(&self) -> Vec<Value> {
        let reply = self.get(SECTIONS, ("cookie", &cookie("editor"))).await;
        assert_eq!(reply.status, 200);
        assert_eq!(reply.headers["cache-control"], "no-store");
        reply.json()["sections"].as_array().unwrap().clone()
    }

    async fn change(&self, method: &str, id: &Value, body: Value) -> Reply {
        let path = format!("{SECTIONS}/{id}");
        let request = edit(method, &path, "editor").body(body.to_string().into());
        self.send(request.unwrap()).await
    }
}

fn block() -> Value {
    document(19500)["pages"][0]["blocks"][0].clone()
}

#[tokio::test]
async fn a_section_is_kept_renamed_and_deleted() {
    let site = Site::new().await;
    assert!(site.kept().await.is_empty());
    let first = site.keep("editor", "  Coffees \n", &block()).await;
    assert_eq!(first.status, 201);
    let first = first.json();
    assert_eq!(first["name"], "Coffees");
    assert_eq!(first["usable"], true);
    assert_eq!(first["block"], block());
    // Two may share a name and content.
    let second = site.keep("owner", "Coffees", &block()).await.json();
    assert_eq!(site.kept().await, [second.clone(), first.clone()]);

    let renamed = site
        .change("PATCH", &first["id"], json!({ "name": "Menu" }))
        .await;
    assert_eq!(renamed.status, 204);
    assert_eq!(site.kept().await[1]["name"], "Menu");
    let deleted = site.change("DELETE", &second["id"], Value::Null).await;
    assert_eq!(deleted.status, 204);
    assert_eq!(site.kept().await.len(), 1);
    for (method, body) in [("PATCH", json!({ "name": "x" })), ("DELETE", Value::Null)] {
        let gone = site.change(method, &second["id"], body).await;
        gone.assert_error(404, "not_found");
    }

    // None of this touches the draft.
    assert_eq!(site.draft("owner").await.headers["etag"], "\"draft-1\"");
}

#[tokio::test]
async fn what_the_site_would_not_accept_is_not_kept() {
    let site = Site::new().await;
    let with = |path: &str, value: Value| {
        let mut block = block();
        *block.pointer_mut(path).unwrap() = value;
        block
    };
    for bad in [
        with("/type", json!("other")),
        with("/version", json!(9)),
        with("/id", json!("menu")),
        with("/props/items/0/priceMinor", json!("free")),
    ] {
        let reply = site.keep("editor", "Coffees", &bad).await;
        reply.assert_error(422, "validation_failed");
    }
    for name in ["", " \n", &"ñ".repeat(81)] {
        let reply = site.keep("editor", name, &block()).await;
        reply.assert_error(400, "invalid_request");
    }
    // Incomplete is fine, like in a draft.
    let empty = with("/props/title", json!(""));
    let reply = site.keep("editor", &"ñ".repeat(80), &empty).await;
    assert_eq!(reply.status, 201);
}

#[tokio::test]
async fn one_from_before_the_site_changed_is_marked() {
    let site = Site::new().await;
    site.keep("editor", "Coffees", &block()).await;
    site.sql("UPDATE saved_sections SET block_json = json_set(block_json, '$.props.old', 1)")
        .await;
    assert_eq!(site.kept().await[0]["usable"], false);
}

#[tokio::test]
async fn there_is_a_limit() {
    let site = Site::new().await;
    site.sql(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 99)
         INSERT INTO saved_sections (name, block_json, created_by)
         SELECT 'x', '{\"id\":\"blk_x\",\"type\":\"x\",\"version\":1,\"visible\":true,\"props\":{}}', 'x' FROM n",
    )
    .await;
    assert_eq!(site.keep("editor", "Coffees", &block()).await.status, 201);
    let full = site.keep("editor", "Coffees", &block()).await;
    full.assert_error(409, "conflict");
    assert_eq!(site.kept().await.len(), 100);
}

#[tokio::test]
async fn it_takes_a_session_and_its_token() {
    let site = Site::new().await;
    let anyone = site.get(SECTIONS, ("accept", "*/*")).await;
    anyone.assert_error(401, "unauthenticated");
    let body = json!({ "name": "x", "block": block() }).to_string();
    let request = axum::http::Request::post(SECTIONS)
        .header("cookie", cookie("editor"))
        .header("content-type", "application/json");
    let forged = site.send(request.body(body.into()).unwrap()).await;
    forged.assert_error(403, "forbidden");
    assert!(site.kept().await.is_empty());
}
