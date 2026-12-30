//! Which handler answers each route, and the limits of each group.

use std::sync::Arc;
use std::time::Duration;

use axum::extract::{DefaultBodyLimit, Request};
use axum::http::header::CACHE_CONTROL;
use axum::http::{HeaderValue, StatusCode};
use axum::routing::{get, patch, post};
use axum::{Router, middleware};
use inkrivet_core::MAX_DOCUMENT_BYTES;
use tower::ServiceBuilder;
use tower_http::request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer};
use tower_http::set_header::SetResponseHeaderLayer;
use tower_http::timeout::TimeoutLayer;
use tower_http::trace::{DefaultOnResponse, TraceLayer};
use tracing::Level;

use crate::App;
use crate::auth::require_service;
use crate::error::ApiError;
use crate::{content, forms, images, internal, library, login, sections};

pub fn router(app: Arc<App>) -> Router {
    let internal = Router::new()
        .route("/ready", get(internal::ready))
        .route("/live", get(internal::live))
        .route("/releases/{revision}/page", get(internal::page))
        .route("/preview/{page}", get(internal::preview))
        .route_layer(middleware::from_fn_with_state(
            Arc::clone(&app),
            require_service,
        ))
        .layer(patience(30));
    let studio = Router::new()
        .route("/auth/login", post(login::login))
        .route("/auth/logout", post(login::logout))
        .route("/auth/invitation", post(login::invitation))
        .route("/auth/password", post(login::set_password))
        .route("/session", get(login::session))
        .route("/manifest", get(content::manifest))
        .route("/assets", get(library::assets))
        .route("/assets/{id}", get(library::asset))
        .route("/draft", get(content::draft).put(content::save_draft))
        .route("/draft/validate", post(content::review))
        .route("/releases", get(content::history).post(content::publish))
        .route("/releases/{revision}", get(content::release))
        .route("/releases/{revision}/restore", post(content::restore))
        .route("/sections", get(sections::sections).post(sections::save))
        .route(
            "/sections/{id}",
            patch(sections::rename).delete(sections::delete),
        )
        .route("/submissions", get(forms::inbox))
        .route("/submissions/unread", get(forms::unread))
        .route(
            "/submissions/retention",
            get(forms::preview_retention).put(forms::set_retention),
        )
        .route(
            "/submissions/{id}",
            patch(forms::mark).delete(forms::delete),
        )
        // The real limit is on the serialized document; double leaves room for indentation
        // and escapes without accepting arbitrary bodies.
        .layer(DefaultBodyLimit::max(2 * MAX_DOCUMENT_BYTES))
        .layer(patience(30));
    let uploads = Router::new()
        .route("/assets", post(library::add_asset))
        // The image and what wraps it in the form.
        .layer(DefaultBodyLimit::max(images::MAX_BYTES + 64 * 1024))
        // A 10 MB photo over a phone connection.
        .layer(patience(180));
    let public_forms = Router::new()
        .route("/{form}", post(forms::submit))
        .layer(DefaultBodyLimit::max(64 * 1024))
        .layer(patience(30));
    let private = Router::new()
        .nest("/api/forms", public_forms)
        .nest("/internal/v1", internal)
        .nest("/_cms/api/v1", studio.merge(uploads))
        .layer(SetResponseHeaderLayer::overriding(
            CACHE_CONTROL,
            HeaderValue::from_static("no-store"),
        ));

    private
        .route(
            "/_cms/media/{asset}/{file}",
            get(library::media).layer(patience(30)),
        )
        .fallback(async || ApiError::not_found())
        .layer(
            ServiceBuilder::new()
                // Keeps the ID set by the proxy, to follow the whole request.
                .layer(SetRequestIdLayer::x_request_id(MakeRequestUuid))
                .layer(
                    TraceLayer::new_for_http()
                        .make_span_with(span)
                        .on_response(DefaultOnResponse::new().level(Level::INFO)),
                )
                .layer(PropagateRequestIdLayer::x_request_id()),
        )
        .with_state(app)
}

/// Also counts the time the body takes to arrive.
fn patience(seconds: u64) -> TimeoutLayer {
    let limit = Duration::from_secs(seconds);
    TimeoutLayer::with_status_code(StatusCode::SERVICE_UNAVAILABLE, limit)
}

/// Without the URL query, headers or body: they may carry private data.
fn span(request: &Request) -> tracing::Span {
    let id = request.headers().get("x-request-id");
    tracing::info_span!(
        "http",
        method = %request.method(),
        path = request.uri().path(),
        id = id.and_then(|id| id.to_str().ok()),
    )
}
