//! Sessions, roles and accounts.

use axum::body::Body;
use axum::http::Request;
use futures_util::future::join_all;
use inkrivet_api::invite;
use inkrivet_application::{AccountStore, csrf_token, invitation_hash, session_hash};
use inkrivet_core::Role;
use serde_json::json;

use crate::site::{DRAFT, ORIGIN, RELEASES, Reply, Site, cookie, document, edit};

/// The identifier the browser received.
#[track_caller]
fn session_of(reply: &Reply) -> String {
    assert_eq!(
        reply.status,
        200,
        "{}",
        String::from_utf8_lossy(&reply.body)
    );
    let cookie = reply.headers["set-cookie"].to_str().unwrap();
    let (value, attributes) = cookie.split_once("; ").unwrap();
    assert_eq!(
        attributes,
        "Path=/; Max-Age=2592000; Secure; HttpOnly; SameSite=Strict"
    );
    value.strip_prefix("__Host-inkrivet=").unwrap().into()
}

#[tokio::test]
async fn sessions_are_checked_on_every_request() {
    let site = Site::new().await;
    let anonymous = site.get(DRAFT, ("accept", "*/*")).await;
    anonymous.assert_error(401, "unauthenticated");
    site.draft("made-up")
        .await
        .assert_error(401, "unauthenticated");
    // What the database stores is of no use to sign in.
    let stolen = site.draft(&session_hash("owner")).await;
    stolen.assert_error(401, "unauthenticated");

    let info = site
        .get("/_cms/api/v1/session", ("cookie", &cookie("editor")))
        .await;
    let expected = json!({
        "userId": "usr_editor", "email": "editor@loma.example", "role": "editor", "csrfToken": csrf_token("editor")
    });
    assert_eq!(info.json(), expected);

    for (session, change) in [
        (
            "editor",
            "UPDATE sessions SET revoked_at = unixepoch() WHERE user_id = 'usr_editor'",
        ),
        (
            "publisher",
            "UPDATE sessions SET expires_at = unixepoch() WHERE user_id = 'usr_publisher'",
        ),
        (
            "owner",
            "UPDATE users SET active = 0 WHERE id = 'usr_owner'",
        ),
    ] {
        assert_eq!(site.draft(session).await.status, 200);
        sqlx::query(change).execute(&site.db).await.unwrap();
        site.draft(session)
            .await
            .assert_error(401, "unauthenticated");
        let saved = site.save(session, 1, &document(1)).await;
        saved.assert_error(401, "unauthenticated");
    }
}

#[tokio::test]
async fn changes_must_come_from_the_panel() {
    let site = Site::new().await;
    let body = || Body::from(json!({ "expectedRevision": 1 }).to_string());
    let request = |origin: Option<&str>, csrf: Option<String>| {
        let mut request = Request::post(RELEASES)
            .header("cookie", cookie("owner"))
            .header("content-type", "application/json");
        if let Some(origin) = origin {
            request = request.header("origin", origin);
        }
        if let Some(csrf) = csrf {
            request = request.header("x-csrf-token", csrf);
        }
        request.body(body()).unwrap()
    };
    let valid = || Some(csrf_token("owner"));
    for (origin, csrf) in [
        (Some(ORIGIN), None),
        (Some(ORIGIN), Some(csrf_token("editor"))),
        (Some("https://other.example"), valid()),
        (Some("null"), valid()),
    ] {
        let reply = site.send(request(origin, csrf)).await;
        reply.assert_error(403, "forbidden");
    }
    // Without `Origin`, the token is enough.
    assert_eq!(site.send(request(None, valid())).await.status, 201);
}

#[tokio::test]
async fn roles_limit_operations() {
    let site = Site::new().await;
    site.publish("editor", 1)
        .await
        .assert_error(403, "forbidden");
    assert_eq!(site.publish("publisher", 1).await.status, 201);
    let restored = site.restore("editor", "1", 1).await;
    restored.assert_error(403, "forbidden");
}

const PASSWORD: &str = "ripe cherries";

#[tokio::test]
async fn an_invitation_creates_the_owner_once() {
    let site = Site::new().await;
    let token = site.invite(" Admin@Example.com", None).await;
    let before = site.login("admin@example.com", PASSWORD).await;
    before.assert_error(401, "unauthenticated");

    let invitation = site.auth("invitation", json!({ "token": token })).await;
    assert_eq!(invitation.json(), json!({ "email": "admin@example.com" }));
    let accept = |password: &str| json!({ "token": token, "password": password });
    let short = site.auth("password", accept("seven.7")).await;
    short.assert_error(400, "invalid_request");

    let reply = site.auth("password", accept(PASSWORD)).await;
    let session = session_of(&reply);
    assert_eq!(reply.json()["email"], "admin@example.com");
    assert_eq!(reply.json()["role"], "owner");
    assert_eq!(reply.json()["csrfToken"], csrf_token(&session));
    assert_eq!(site.save(&session, 1, &document(1)).await.status, 200);

    for action in ["invitation", "password"] {
        let body = match action {
            "password" => accept("another password"),
            _ => json!({ "token": token }),
        };
        site.auth(action, body).await.assert_error(410, "gone");
    }
    // The database stores nothing that lets anyone in.
    let secrets: Vec<String> = sqlx::query_scalar(
        "SELECT password_hash FROM credentials WHERE password_hash IS NOT NULL
         UNION ALL SELECT token_hash FROM sessions",
    )
    .fetch_all(&site.db)
    .await
    .unwrap();
    assert!(!secrets.is_empty());
    for secret in secrets {
        assert!(!secret.contains(&session) && !secret.contains(&token));
        assert!(!secret.contains(PASSWORD));
    }
}

#[tokio::test]
async fn login_and_logout() {
    let site = Site::new().await;
    let token = site.invite("admin@example.com", Some(Role::Editor)).await;
    let accept = json!({ "token": token, "password": PASSWORD });
    let first = session_of(&site.auth("password", accept).await);

    let reply = site.login("ADMIN@example.com ", PASSWORD).await;
    let second = session_of(&reply);
    assert_eq!(reply.json()["role"], "editor");
    assert_ne!(first, second);

    let unknown = site.login("nobody@loma.example", PASSWORD).await;
    let wrong = site.login("admin@example.com", "green cherries").await;
    wrong.assert_error(401, "unauthenticated");
    assert!(!wrong.headers.contains_key("set-cookie"));
    assert_eq!(
        unknown.body, wrong.body,
        "does not reveal which emails exist"
    );

    let logout = "/_cms/api/v1/auth/logout";
    let forged = Request::post(logout).header("cookie", cookie(&second));
    let forged = site.send(forged.body(Body::empty()).unwrap()).await;
    forged.assert_error(403, "forbidden");
    let reply = edit("POST", logout, &second).body(Body::empty()).unwrap();
    let reply = site.send(reply).await;
    assert_eq!(reply.status, 204);
    let cleared = reply.headers["set-cookie"].to_str().unwrap();
    assert!(cleared.starts_with("__Host-inkrivet=; Path=/; Max-Age=0; Secure"));
    let closed = site.draft(&second).await;
    closed.assert_error(401, "unauthenticated");
    assert_eq!(
        site.draft(&first).await.status,
        200,
        "the other one is still open"
    );
}

#[tokio::test]
async fn a_new_invitation_recovers_the_account() {
    let site = Site::new().await;
    let email = "admin@example.com";
    let token = site.invite(email, Some(Role::Publisher)).await;
    let accept = json!({ "token": token, "password": PASSWORD });
    let old = session_of(&site.auth("password", accept).await);

    let replaced = site.invite(email, None).await;
    let token = site.invite(email, None).await;
    let reply = site.auth("invitation", json!({ "token": replaced })).await;
    reply.assert_error(410, "gone");
    // Until it is used, everything stays as it was.
    session_of(&site.login(email, PASSWORD).await);
    let checked = site.store.credential(email).await.unwrap().unwrap();

    let accept = json!({ "token": token, "password": "eight..8" });
    let reply = site.auth("password", accept).await;
    // Someone was signing in with the old one right when it changed.
    assert!(!site.store.open_session(&checked, "late").await.unwrap());
    assert_eq!(reply.json()["role"], "publisher", "keeps their role");
    session_of(&reply);
    site.draft(&old).await.assert_error(401, "unauthenticated");
    let previous = site.login(email, PASSWORD).await;
    previous.assert_error(401, "unauthenticated");
    session_of(&site.login(email, "eight..8").await);

    let token = site.invite(email, None).await;
    site.sql("UPDATE invitations SET expires_at = unixepoch()")
        .await;
    let accept = json!({ "token": token, "password": PASSWORD });
    let late = site.auth("password", accept).await;
    late.assert_error(410, "gone");
    // Not even if it expires between the lookup and the change.
    let invitation = invitation_hash(&token);
    let late = site.store.accept_invitation(&invitation, "x", "late");
    assert!(!late.await.unwrap());

    let token = site.invite(email, None).await;
    site.sql("UPDATE users SET active = 0").await;
    let accept = json!({ "token": token, "password": PASSWORD });
    let inactive = site.auth("password", accept).await;
    inactive.assert_error(410, "gone");
    let reply = site.login(email, "eight..8").await;
    reply.assert_error(401, "unauthenticated");
    assert!(invite(&site.app, email, None).await.is_err());
}

#[tokio::test]
async fn a_burst_of_logins_does_not_grow_the_queue() {
    let site = Site::new().await;
    let guess = |i: usize| {
        let body = json!({ "email": format!("n{i}@x.example"), "password": "just guessing this" });
        let site = &site;
        async move {
            site.auth_from(&format!("198.51.100.{i}"), "login", body)
                .await
        }
    };
    let mut refused = 0;
    for reply in join_all((0..60).map(guess)).await {
        if reply.status == 503 {
            reply.assert_error(503, "unavailable");
            refused += 1;
        } else {
            reply.assert_error(401, "unauthenticated");
        }
    }
    assert!((1..=28).contains(&refused), "{refused}");
    guess(60).await.assert_error(401, "unauthenticated");
}

#[tokio::test]
async fn repeated_logins_are_limited() {
    let site = Site::new().await;
    let token = site.invite("admin@example.com", None).await;
    let accept = json!({ "token": token, "password": PASSWORD });
    session_of(&site.auth("password", accept).await);

    // All at once, so that none slips in before being counted.
    let attempts = (0..12).map(|_| site.login("admin@example.com", "just guessing this"));
    let mut limited = 0;
    for reply in join_all(attempts).await {
        if reply.status == 429 {
            assert!(reply.headers.contains_key("retry-after"));
            limited += 1;
        } else {
            reply.assert_error(401, "unauthenticated");
        }
    }
    assert_eq!(limited, 2);
    let correct = json!({ "email": "admin@example.com", "password": PASSWORD });
    // Whoever guessed wrong blocks themselves, even with made-up addresses; not the owner.
    for address in ["203.0.113.7", "1.2.3.4, 203.0.113.7"] {
        let reply = site.auth_from(address, "login", correct.clone()).await;
        reply.assert_error(429, "rate_limited");
    }
    session_of(&site.auth_from("198.51.100.4", "login", correct).await);
    let other = site.login("eva@loma.example", PASSWORD).await;
    other.assert_error(401, "unauthenticated");
}

#[tokio::test]
async fn other_sites_cannot_open_a_session() {
    let site = Site::new().await;
    for action in ["login", "invitation", "password"] {
        let request = Request::post(format!("/_cms/api/v1/auth/{action}"))
            .header("origin", "https://other.example")
            .header("content-type", "application/json");
        let reply = site.send(request.body("{}".into()).unwrap()).await;
        reply.assert_error(403, "forbidden");
    }
}

#[tokio::test]
async fn using_the_panel_extends_the_session_up_to_a_limit() {
    let site = Site::new().await;
    let remaining = async || -> i64 {
        site.get("/_cms/api/v1/session", ("cookie", &cookie("editor")))
            .await;
        let left = "SELECT expires_at - unixepoch() FROM sessions WHERE user_id = 'usr_editor'";
        sqlx::query_scalar(left).fetch_one(&site.db).await.unwrap()
    };
    let week = 7 * 24 * 3600;
    assert!((week - 5..=week).contains(&remaining().await));

    site.sql(
        "UPDATE sessions SET created_at = datetime('now', '-29 days'),
                             expires_at = unixepoch() + 60",
    )
    .await;
    let day = 24 * 3600;
    assert!((day - 5..=day).contains(&remaining().await));
}
