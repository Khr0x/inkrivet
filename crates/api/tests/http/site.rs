//! A complete server on a temporary database and disk, and how to talk to it.

use std::sync::Arc;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::{HeaderMap, Request, StatusCode};
use inkrivet_api::{App, Guard, invite, router};
use inkrivet_application::{Actor, Cms, MediaFiles, csrf_token, session_hash};
use inkrivet_core::{Document, Manifest, MediaKey, Role};
use inkrivet_sqlite::SqliteStore;
use inkrivet_storage::{Backend, MediaStorage};
use serde_json::{Value, json};
use sqlx::SqlitePool;
use tempfile::TempDir;
use tower::ServiceExt;

pub const SEED: &str = include_str!("../../../../contracts/fixtures/loma-cafe.document.json");
pub const MANIFEST: &str = include_str!("../../../../contracts/blocks/loma-cafe.manifest.json");
pub const ORIGIN: &str = "https://loma.example";
pub const SERVICE: &str = "service-credential-used-only-for-tests";
pub const DRAFT: &str = "/_cms/api/v1/draft";
pub const RELEASES: &str = "/_cms/api/v1/releases";

pub struct Site {
    pub router: Router,
    pub app: Arc<App>,
    pub store: SqliteStore,
    pub media: Backend,
    pub db: SqlitePool,
    _dir: TempDir,
}

pub struct Reply {
    pub status: StatusCode,
    pub headers: HeaderMap,
    pub body: Vec<u8>,
}

impl Reply {
    pub fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap()
    }

    #[track_caller]
    pub fn assert_error(&self, status: u16, code: &str) {
        let body = String::from_utf8_lossy(&self.body);
        assert_eq!(self.status, status, "{body}");
        assert_eq!(self.json()["code"], code);
    }
}

/// The seed without the hero, which needs an image in the library.
pub fn document(price: u64) -> Value {
    let mut doc: Value = serde_json::from_str(SEED).unwrap();
    let blocks = doc.pointer_mut("/pages/0/blocks").unwrap();
    blocks.as_array_mut().unwrap().remove(0);
    blocks[0]["props"]["items"][0]["priceMinor"] = json!(price);
    doc
}

impl Site {
    /// Content at revision 1 and one session per role, whose identifier is the role.
    pub async fn new() -> Self {
        let site = Self::empty().await;
        let cms = Cms {
            store: site.store.clone(),
            media: site.store.clone(),
            manifest: Manifest::from_json(MANIFEST).unwrap(),
            history_limit: None,
        };
        let owner = Actor {
            id: "usr_owner".into(),
            role: Role::Owner,
        };
        let seed: Document = serde_json::from_value(document(19500)).unwrap();
        cms.import(&owner, &seed).await.unwrap();
        site
    }

    pub async fn empty() -> Self {
        let dir = TempDir::new().unwrap();
        let store = SqliteStore::open(dir.path().join("site.db")).await.unwrap();
        let backend = Backend::Local {
            dir: dir.path().join("media"),
        };
        let files = MediaStorage::open(&backend).unwrap();
        let photo = MediaKey::public("img_farm", "960.webp").unwrap();
        files.put(&photo, b"photo".to_vec()).await.unwrap();

        let url = format!("sqlite://{}", dir.path().join("site.db").display());
        let db = SqlitePool::connect(&url).await.unwrap();
        for role in ["editor", "publisher", "owner"] {
            sqlx::query("INSERT INTO users (id, role) VALUES ('usr_' || ?, ?)")
                .bind(role)
                .bind(role)
                .execute(&db)
                .await
                .unwrap();
            sqlx::query(
                "INSERT INTO credentials (user_id, email) VALUES ('usr_' || ?, ? || '@loma.example')",
            )
            .bind(role)
            .bind(role)
            .execute(&db)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO sessions (token_hash, user_id, expires_at)
                 VALUES (?, 'usr_' || ?, unixepoch() + 3600)",
            )
            .bind(session_hash(role))
            .bind(role)
            .execute(&db)
            .await
            .unwrap();
        }
        let app = App {
            cms: Cms {
                store: store.clone(),
                media: store.clone(),
                manifest: Manifest::from_json(MANIFEST).unwrap(),
                history_limit: None,
            },
            files,
            media_url: "https://cdn.example".into(),
            site_origin: ORIGIN.into(),
            service_token: SERVICE.into(),
            guard: Guard::default(),
        };
        let app = Arc::new(app);
        Self {
            router: router(Arc::clone(&app)),
            app,
            store,
            media: backend,
            db,
            _dir: dir,
        }
    }

    pub async fn send(&self, request: Request<Body>) -> Reply {
        let response = self.router.clone().oneshot(request).await.unwrap();
        Reply {
            status: response.status(),
            headers: response.headers().clone(),
            body: to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap()
                .into(),
        }
    }

    pub async fn get(&self, path: &str, header: (&str, &str)) -> Reply {
        let request = Request::get(path).header(header.0, header.1);
        self.send(request.body(Body::empty()).unwrap()).await
    }

    pub async fn internal(&self, path: &str) -> Reply {
        self.get(path, ("authorization", &format!("Bearer {SERVICE}")))
            .await
    }

    pub async fn page(&self, revision: u64, path: &str) -> Reply {
        self.internal(&format!(
            "/internal/v1/releases/{revision}/page?path={path}"
        ))
        .await
    }

    pub async fn draft(&self, session: &str) -> Reply {
        self.get(DRAFT, ("cookie", &cookie(session))).await
    }

    pub async fn save(&self, session: &str, revision: u64, doc: &Value) -> Reply {
        let request = edit("PUT", DRAFT, session);
        let request = request.header("if-match", format!("\"draft-{revision}\""));
        self.send(request.body(doc.to_string().into()).unwrap())
            .await
    }

    pub async fn publish(&self, session: &str, revision: u64) -> Reply {
        let body = json!({ "expectedRevision": revision }).to_string();
        self.send(edit("POST", RELEASES, session).body(body.into()).unwrap())
            .await
    }

    pub async fn restore(&self, session: &str, release: &str, expected: u64) -> Reply {
        let path = format!("{RELEASES}/{release}/restore");
        let body = json!({ "expectedDraftRevision": expected }).to_string();
        self.send(edit("POST", &path, session).body(body.into()).unwrap())
            .await
    }
}

impl Site {
    /// Request without a previous session, as the sign-in screen sends it.
    pub async fn auth(&self, action: &str, body: Value) -> Reply {
        self.auth_from("203.0.113.7", action, body).await
    }

    pub async fn auth_from(&self, address: &str, action: &str, body: Value) -> Reply {
        let request = Request::post(format!("/_cms/api/v1/auth/{action}"))
            .header("origin", ORIGIN)
            .header("x-forwarded-for", address)
            .header("content-type", "application/json");
        self.send(request.body(body.to_string().into()).unwrap())
            .await
    }

    pub async fn login(&self, email: &str, password: &str) -> Reply {
        self.auth("login", json!({ "email": email, "password": password }))
            .await
    }

    /// Invites and returns the token in the link.
    pub async fn invite(&self, email: &str, role: Option<Role>) -> String {
        let link = invite(&self.app, email, role).await.unwrap();
        let token = link.strip_prefix("https://loma.example/admin/invitation#");
        token.unwrap().into()
    }

    pub async fn sql(&self, query: &'static str) {
        sqlx::query(query).execute(&self.db).await.unwrap();
    }
}

pub fn cookie(session: &str) -> String {
    format!("theme=dark; __Host-inkrivet={session}")
}

/// Modifying request exactly as the panel sends it.
pub fn edit(method: &str, path: &str, session: &str) -> axum::http::request::Builder {
    Request::builder()
        .method(method)
        .uri(path)
        .header("cookie", cookie(session))
        .header("origin", ORIGIN)
        .header("x-csrf-token", csrf_token(session))
        .header("content-type", "application/json")
}
