//! What Astro requests to compose the site: the active release, its pages and the preview.

use axum::Json;
use axum::extract::{Path, Query, State};
use inkrivet_application::{PageLookup, ReleaseStore};
use inkrivet_contracts::{ErrorCode, LiveRelease, PageResult, PreviewResult, Readiness};
use inkrivet_core::Revision;

use crate::AppState;
use crate::auth::Session;
use crate::error::ApiError;

pub async fn ready(State(app): AppState) -> Result<Json<Readiness>, ApiError> {
    // Also checks that the database responds.
    app.cms.store.active_revision().await?;
    Ok(Json(Readiness::new(&app.cms.manifest)))
}

pub async fn live(State(app): AppState) -> Result<Json<LiveRelease>, ApiError> {
    let active = app.cms.store.active_revision().await?;
    let active_revision = active.ok_or_else(|| {
        ApiError::new(
            ErrorCode::Unavailable,
            "the site has not been published yet",
        )
    })?;
    Ok(Json(LiveRelease {
        active_revision,
        manifest_id: app.cms.manifest.manifest_id.clone(),
    }))
}

#[derive(serde::Deserialize)]
pub struct PageQuery {
    path: String,
}

pub async fn page(
    State(app): AppState,
    Path(revision): Path<u64>,
    Query(query): Query<PageQuery>,
) -> Result<Json<PageResult>, ApiError> {
    let gone = || ApiError::new(ErrorCode::Gone, "that revision is not published");
    let revision = Revision::try_from(revision).map_err(|_| gone())?;
    let lookup = app
        .cms
        .page_at(revision, &query.path, &app.media_url)
        .await?;
    match lookup {
        PageLookup::Page(page) => Ok(Json(PageResult::Page(page))),
        PageLookup::Redirect(location) => Ok(Json(PageResult::Redirect { location })),
        PageLookup::NotFound => Err(ApiError::new(
            ErrorCode::PageNotFound,
            "the page does not exist in that revision",
        )),
        PageLookup::Unpublished => Err(gone()),
    }
}

#[derive(serde::Deserialize)]
pub struct PreviewQuery {
    /// A release instead of the draft.
    release: Option<Revision>,
    /// Another one of the site.
    language: Option<String>,
}

/// Astro forwards the editor's cookie here: the service credential is not enough.
pub async fn preview(
    State(app): AppState,
    session: Session,
    Path(id): Path<String>,
    Query(query): Query<PreviewQuery>,
) -> Result<Json<PreviewResult>, ApiError> {
    let actor = session.account.actor;
    let preview = app
        .cms
        .preview(
            &actor,
            &id,
            query.release,
            query.language.as_deref(),
            &app.media_url,
        )
        .await?;
    let preview = preview
        .ok_or_else(|| ApiError::new(ErrorCode::PageNotFound, "that page is not in the version"))?;
    Ok(Json(PreviewResult {
        revision: preview.revision,
        manifest_id: app.cms.manifest.manifest_id.clone(),
        page: PageResult::Page(preview.page),
    }))
}
