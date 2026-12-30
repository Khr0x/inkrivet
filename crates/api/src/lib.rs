//! InkRivet HTTP API on Axum.

mod auth;
mod config;
mod content;
mod error;
mod forms;
pub mod images;
mod internal;
mod library;
mod limit;
mod login;
mod routes;
mod sections;

use std::sync::Arc;

use axum::extract::State;
use inkrivet_application::Cms;
use inkrivet_sqlite::SqliteStore;
use inkrivet_storage::MediaStorage;

pub use config::{Config, ConfigError};
pub use forms::purge_forever;
pub use login::{Guard, invite};
pub use routes::router;

pub struct App {
    pub cms: Cms<SqliteStore, SqliteStore>,
    pub files: MediaStorage,
    /// Base of public media URLs.
    pub media_url: String,
    /// Origin of the site, such as `https://loma.example`. Only it can modify.
    pub site_origin: String,
    /// Credential Astro uses to call `/internal`.
    pub service_token: String,
    pub guard: Guard,
}

type AppState = State<Arc<App>>;
