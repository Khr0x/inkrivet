//! What visitors send.

use axum::body::Body;
use axum::http::Request;
use futures_util::future::join_all;
use inkrivet_api::purge_forever;
use inkrivet_application::SubmissionStore;
use serde_json::{Value, json};

use crate::site::{Reply, Site, cookie, document, edit};

const SUBMISSIONS: &str = "/_cms/api/v1/submissions";
const EVA: &str =
    "q_name=Eva&q_email=eva%40x.example&q_message=Hello%0D%0AI+want+two+seats&_website=";

fn question(id: &str, kind: &str, label: &str, required: bool) -> Value {
    json!({ "id": id, "kind": kind, "label": label, "required": required, "options": [] })
}

impl Site {
    /// With a form published at `/`, and another one hidden.
    async fn with_form() -> Self {
        let site = Self::new().await;
        let mut doc = document(19500);
        let blocks = doc.pointer_mut("/pages/0/blocks").unwrap();
        for (id, visible) in [("blk_contact", true), ("blk_hidden", false)] {
            blocks.as_array_mut().unwrap().push(json!({
                "id": id, "type": "contact", "version": 1, "visible": visible,
                "props": { "anchor": "", "title": "Write to us", "description": "",
                           "questions": [
                               question("q_name", "name", "Name", true),
                               question("q_email", "email", "Email", true),
                               question("q_phone", "phone", "Phone", false),
                               question("q_message", "message", "Message", true),
                           ],
                           "submitLabel": "", "sentMessage": "", "privacy": "" },
            }));
        }
        assert_eq!(site.save("owner", 1, &doc).await.status, 200);
        assert_eq!(site.publish("owner", 2).await.status, 201);
        site
    }

    async fn submit(&self, form: &str, accept: &str, body: &str) -> Reply {
        let request = Request::post(format!("/api/forms/{form}"))
            .header("accept", accept)
            .header("content-type", "application/x-www-form-urlencoded");
        self.send(request.body(body.to_owned().into()).unwrap())
            .await
    }

    async fn submit_json(&self, body: &str) -> Reply {
        self.submit("blk_contact", "application/json", body).await
    }

    async fn inbox(&self) -> Value {
        self.get(SUBMISSIONS, ("cookie", &cookie("publisher")))
            .await
            .json()
    }
}

#[tokio::test]
async fn a_visitor_writes_and_the_owner_reads_it() {
    let site = Site::with_form().await;
    assert_eq!(site.submit_json(EVA).await.status, 204);
    let inbox = site.inbox().await;
    assert_eq!(inbox["unread"], 1);
    assert_eq!(inbox["next"], Value::Null);
    let sent = &inbox["submissions"][0];
    assert_eq!(sent["form"], "Contact form");
    assert_eq!(sent["page"], "/");
    assert_eq!(sent["read"], false);
    let expected = json!([
        { "label": "Name", "kind": "text", "value": "Eva" },
        { "label": "Email", "kind": "email", "value": "eva@x.example" },
        { "label": "Message", "kind": "text", "value": "Hello\nI want two seats" },
    ]);
    assert_eq!(sent["answers"], expected);

    let path = format!("{SUBMISSIONS}/{}", sent["id"]);
    let update = |read: bool| {
        let body = json!({ "read": read }).to_string();
        site.send(edit("PATCH", &path, "owner").body(body.into()).unwrap())
    };
    let unread = async || {
        let reply = site
            .get(
                &format!("{SUBMISSIONS}/unread"),
                ("cookie", &cookie("publisher")),
            )
            .await;
        reply.json()
    };
    assert_eq!(update(true).await.status, 204);
    assert_eq!(site.inbox().await["unread"], 0);
    assert_eq!(unread().await, json!({ "unread": 0 }));
    assert_eq!(update(false).await.status, 204);
    assert_eq!(site.inbox().await["unread"], 1);
    assert_eq!(unread().await, json!({ "unread": 1 }));

    let delete = |session| site.send(edit("DELETE", &path, session).body(Body::empty()).unwrap());
    delete("editor").await.assert_error(403, "forbidden");
    assert_eq!(delete("publisher").await.status, 204);
    delete("publisher").await.assert_error(404, "not_found");
    update(true).await.assert_error(404, "not_found");
    assert_eq!(site.inbox().await["submissions"], json!([]));
}

#[tokio::test]
async fn personal_data_needs_a_role() {
    let site = Site::with_form().await;
    let as_editor = site.get(SUBMISSIONS, ("cookie", &cookie("editor"))).await;
    as_editor.assert_error(403, "forbidden");
    let anyone = site.get(SUBMISSIONS, ("accept", "*/*")).await;
    anyone.assert_error(401, "unauthenticated");
    let unread = format!("{SUBMISSIONS}/unread");
    let as_editor = site.get(&unread, ("cookie", &cookie("editor"))).await;
    as_editor.assert_error(403, "forbidden");
    let anyone = site.get(&unread, ("accept", "*/*")).await;
    anyone.assert_error(401, "unauthenticated");
    // Without the CSRF token nothing is modified even with a session.
    let request = Request::delete(format!("{SUBMISSIONS}/1")).header("cookie", cookie("owner"));
    let reply = site.send(request.body(Body::empty()).unwrap()).await;
    reply.assert_error(403, "forbidden");
}

#[tokio::test]
async fn retries_are_stored_once() {
    let site = Site::with_form().await;
    let keyed = format!("{EVA}&_submission=0123456789abcdef");
    let replies = join_all((0..5).map(|_| site.submit_json(&keyed))).await;
    assert!(replies.iter().all(|reply| reply.status == 204));
    assert_eq!(site.inbox().await["unread"], 1);
    // Without an identifier, two equal messages are two.
    site.submit_json(EVA).await;
    site.submit_json(EVA).await;
    assert_eq!(site.inbox().await["unread"], 3);
}

#[tokio::test]
async fn bad_submissions_are_explained_and_not_stored() {
    let site = Site::with_form().await;
    let reply = site
        .submit_json("q_name=+&q_email=eva&q_message=Hello")
        .await;
    reply.assert_error(422, "validation_failed");
    let expected = json!([
        { "code": "required", "field": "q_name" },
        { "code": "invalid_email", "field": "q_email" },
    ]);
    assert_eq!(reply.json()["issues"], expected);

    for bad in [
        format!("{EVA}&other=x"),
        format!("{EVA}&q_name=Ana"),
        format!("{EVA}buy-here"),
        format!("{EVA}&_submission=short"),
    ] {
        let reply = site.submit_json(&bad).await;
        reply.assert_error(400, "invalid_request");
    }
    let long = format!("{EVA}&q_message={}", "a".repeat(70_000));
    let reply = site.submit_json(&long).await;
    reply.assert_error(413, "too_large");
    for form in ["blk_hidden", "blk_nobody", "blk_products"] {
        let reply = site.submit(form, "application/json", EVA).await;
        reply.assert_error(404, "not_found");
    }
    assert_eq!(site.inbox().await["submissions"], json!([]));
}

#[tokio::test]
async fn it_works_without_javascript() {
    let site = Site::with_form().await;
    let reply = site.submit("blk_contact", "text/html", EVA).await;
    assert_eq!(reply.status, 303);
    assert_eq!(reply.headers["location"], "/?sent=blk_contact#blk_contact");
    assert_eq!(reply.headers["cache-control"], "no-store");
    let reply = site.submit("blk_contact", "text/html", "q_name=").await;
    assert_eq!(reply.status, 422);
    let html = String::from_utf8(reply.body).unwrap();
    assert!(html.contains("Some answers are missing"), "{html}");
}

#[tokio::test]
async fn a_visitor_writes_from_the_page_in_their_language() {
    let site = Site::with_form().await;
    let spanish = format!("{EVA}&_language=es");
    // Nobody can see it yet: they go to the one there is.
    let reply = site.submit("blk_contact", "text/html", &spanish).await;
    assert_eq!(reply.headers["location"], "/?sent=blk_contact#blk_contact");

    let mut doc = site.draft("owner").await.json();
    doc["languages"][1]["visible"] = json!(true);
    assert_eq!(site.save("owner", 2, &doc).await.status, 200);
    assert_eq!(site.publish("owner", 3).await.status, 201);
    let reply = site.submit("blk_contact", "text/html", &spanish).await;
    assert_eq!(
        reply.headers["location"],
        "/es?sent=blk_contact#blk_contact"
    );
    assert_eq!(site.inbox().await["submissions"][0]["page"], "/es");

    let bad = "q_name=&_language=es";
    let reply = site.submit("blk_contact", "text/html", bad).await;
    let html = String::from_utf8(reply.body).unwrap();
    assert!(
        html.contains("lang=\"es\"") && html.contains("Faltan respuestas"),
        "{html}"
    );
}

#[tokio::test]
async fn one_visitor_cannot_flood_the_inbox() {
    let site = Site::with_form().await;
    let from = |address: &'static str| {
        let request = Request::post("/api/forms/blk_contact")
            .header("accept", "application/json")
            .header("x-forwarded-for", address)
            .header("content-type", "application/x-www-form-urlencoded");
        site.send(request.body(EVA.into()).unwrap())
    };
    for _ in 0..30 {
        assert_eq!(from("203.0.113.7").await.status, 204);
    }
    let blocked = from("1.2.3.4, 203.0.113.7").await;
    blocked.assert_error(429, "rate_limited");
    assert_eq!(from("203.0.113.8").await.status, 204);
    let inbox = site.inbox().await;
    assert_eq!(inbox["unread"], 31);
    assert_eq!(inbox["submissions"].as_array().unwrap().len(), 30);
    let older = format!("{SUBMISSIONS}?before={}", inbox["next"]);
    let older = site.get(&older, ("cookie", &cookie("owner"))).await.json();
    assert_eq!(older["submissions"].as_array().unwrap().len(), 1);
    assert_eq!(older["next"], Value::Null);
}

#[tokio::test]
async fn messages_are_deleted_when_their_time_is_up() {
    let site = Site::with_form().await;
    for _ in 0..3 {
        site.submit_json(EVA).await;
    }
    site.sql("UPDATE form_submissions SET created_at = datetime('now', '-100 days') WHERE id = 1")
        .await;
    site.sql("UPDATE form_submissions SET created_at = datetime('now', '-29 days') WHERE id = 2")
        .await;
    let left = async || {
        let inbox = site.inbox().await;
        let ids = inbox["submissions"].as_array().unwrap().iter();
        ids.map(|item| item["id"].as_i64().unwrap())
            .collect::<Vec<_>>()
    };
    // Without a limit nothing is deleted, not even old messages.
    assert_eq!(site.inbox().await["retentionDays"], Value::Null);
    assert_eq!(site.store.purge_submissions().await.unwrap(), 0);
    assert_eq!(left().await, [3, 2, 1]);

    let path = format!("{SUBMISSIONS}/retention");
    let set = |session, days: Value| {
        let body = json!({ "days": days }).to_string();
        site.send(edit("PUT", &path, session).body(body.into()).unwrap())
    };
    let preview = format!("{path}?days=30");
    let reply = site.get(&preview, ("cookie", &cookie("owner"))).await;
    assert_eq!(reply.json()["deleted"], 1);
    assert_eq!(left().await, [3, 2, 1], "asking does not delete");

    // It is a rule for every account: only an owner changes it.
    set("publisher", json!(30))
        .await
        .assert_error(403, "forbidden");
    let reply = site.get(&preview, ("cookie", &cookie("publisher"))).await;
    reply.assert_error(403, "forbidden");
    for bad in [json!(0), json!(3651)] {
        let reply = set("owner", bad).await;
        reply.assert_error(400, "invalid_request");
    }
    assert_eq!(left().await, [3, 2, 1]);

    assert_eq!(set("owner", json!(30)).await.json()["deleted"], 1);
    assert_eq!(left().await, [3, 2]);
    assert_eq!(site.inbox().await["retentionDays"], 30);

    // Time goes by: the server's cleanup deletes it, without anyone signing in.
    site.sql("UPDATE form_submissions SET created_at = datetime('now', '-30 days') WHERE id = 2")
        .await;
    let purge = tokio::spawn(purge_forever(site.store.clone()));
    for _ in 0..100 {
        if left().await == [3] {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    purge.abort();
    assert_eq!(left().await, [3]);

    set("owner", Value::Null).await;
    site.sql("UPDATE form_submissions SET created_at = '2001-01-01 00:00:00'")
        .await;
    assert_eq!(site.store.purge_submissions().await.unwrap(), 0);
    assert_eq!(left().await, [3], "without a limit they are kept");
}

#[tokio::test]
async fn questions_change_when_they_are_published() {
    let site = Site::with_form().await;
    let mut doc = site.draft("owner").await.json();
    let props = doc.pointer_mut("/pages/0/blocks/1/props").unwrap();
    let mut day = question("q_day", "choice", "Which day?", true);
    day["options"] = json!(["Saturday", "Sunday"]);
    props["questions"] = json!([day, question("q_email", "email", "Your email", false)]);
    assert_eq!(site.save("editor", 2, &doc).await.status, 200);
    // Visitors still see what is published.
    assert_eq!(site.submit_json(EVA).await.status, 204);
    assert_eq!(site.publish("owner", 3).await.status, 201);

    // Whoever had the previous page open finds out.
    let reply = site.submit_json(EVA).await;
    reply.assert_error(400, "invalid_request");
    let reply = site.submit_json("q_day=Monday&q_email=").await;
    reply.assert_error(422, "validation_failed");
    let sent = "q_email=eva@x.example&q_day=Saturday";
    assert_eq!(site.submit_json(sent).await.status, 204);
    let inbox = site.inbox().await;
    let expected = json!([
        { "label": "Which day?", "kind": "text", "value": "Saturday" },
        { "label": "Your email", "kind": "email", "value": "eva@x.example" },
    ]);
    assert_eq!(inbox["submissions"][0]["answers"], expected);
    // What had already arrived keeps its questions.
    assert_eq!(inbox["submissions"][1]["answers"][0]["label"], "Name");
}
