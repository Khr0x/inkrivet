//! The content in the panel: blocks, draft, publishing and history.

use std::num::NonZeroU32;

use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::header::{CONTENT_TYPE, ETAG, IF_MATCH};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use inkrivet_application::{DraftStore, Error, PublishOutcome};
use inkrivet_contracts::{
    DraftReview, DraftSaved, ErrorCode, PublishRequest, PublishResponse, ReleaseInfo, ReleaseList,
    RestoreRequest, draft_etag, parse_draft_etag,
};
use inkrivet_core::{Document, Manifest, Revision};

use crate::AppState;
use crate::auth::{Editing, Session};
use crate::error::{ApiError, Body};

pub async fn manifest(State(app): AppState, _: Session) -> Json<Manifest> {
    Json(app.cms.manifest.clone())
}

pub async fn draft(State(app): AppState, _: Session) -> Result<Response, ApiError> {
    let draft = app.cms.store.draft().await?.ok_or(Error::NotInitialized)?;
    let headers = [
        (ETAG, draft_etag(draft.revision)),
        (CONTENT_TYPE, "application/json".into()),
    ];
    Ok((headers, draft.json).into_response())
}

pub async fn save_draft(
    State(app): AppState,
    Editing(actor): Editing,
    headers: HeaderMap,
    Body(document): Body<Document>,
) -> Result<Response, ApiError> {
    let expected = headers.get(IF_MATCH).ok_or_else(|| {
        ApiError::new(
            ErrorCode::RevisionRequired,
            "If-Match with the draft revision is missing",
        )
    })?;
    let expected = expected.to_str().ok().and_then(parse_draft_etag);
    let expected = expected.ok_or_else(|| {
        ApiError::new(ErrorCode::StaleRevision, "If-Match does not match a draft")
    })?;
    let revision = app.cms.save_draft(&actor, expected, &document).await?;
    Ok(draft_saved(revision))
}

pub async fn review(
    State(app): AppState,
    Editing(actor): Editing,
) -> Result<Json<DraftReview>, ApiError> {
    let review = app.cms.review(&actor).await?;
    Ok(Json(DraftReview {
        revision: review.revision,
        issues: review.issues,
        changed_paths: review.changed_paths,
        published: review.published,
    }))
}

pub async fn publish(
    State(app): AppState,
    Editing(actor): Editing,
    Body(request): Body<PublishRequest>,
) -> Result<Response, ApiError> {
    match app.cms.publish(&actor, request.expected_revision).await? {
        PublishOutcome::Created {
            revision,
            changed_paths,
        } => {
            let response = PublishResponse {
                published_revision: revision,
                active_revision: revision,
                changed_paths,
                replayed: false,
            };
            Ok((StatusCode::CREATED, Json(response)).into_response())
        }
        PublishOutcome::Replayed { revision, active } => Ok(Json(PublishResponse {
            published_revision: revision,
            active_revision: active,
            changed_paths: Vec::new(),
            replayed: true,
        })
        .into_response()),
        PublishOutcome::Conflict { current_draft } => Err(ApiError::new(
            ErrorCode::Conflict,
            format!("the draft is at revision {}", current_draft.get()),
        )),
    }
}

#[derive(serde::Deserialize)]
pub struct HistoryQuery {
    before: Option<Revision>,
}

pub async fn history(
    State(app): AppState,
    session: Session,
    Query(query): Query<HistoryQuery>,
) -> Result<Json<ReleaseList>, ApiError> {
    let actor = session.account.actor;
    let history = app.cms.history(&actor, query.before).await?;
    let releases = history.releases.into_iter().map(|release| ReleaseInfo {
        revision: release.revision,
        published_at: release.published_at,
        published_by: release.published_by,
    });
    Ok(Json(ReleaseList {
        releases: releases.collect(),
        next: history.next,
        limit: app.cms.history_limit.map(NonZeroU32::get),
    }))
}

pub async fn release(
    State(app): AppState,
    session: Session,
    Path(revision): Path<u64>,
) -> Result<Response, ApiError> {
    let revision = Revision::try_from(revision).map_err(|_| ApiError::not_found())?;
    let json = app.cms.release(&session.account.actor, revision).await?;
    Ok(([(CONTENT_TYPE, "application/json")], json).into_response())
}

pub async fn restore(
    State(app): AppState,
    Editing(actor): Editing,
    Path(release): Path<u64>,
    Body(request): Body<RestoreRequest>,
) -> Result<Response, ApiError> {
    let release = Revision::try_from(release).map_err(|_| ApiError::not_found())?;
    let expected = request.expected_draft_revision;
    match app.cms.restore(&actor, release, expected).await {
        Ok(revision) => Ok(draft_saved(revision)),
        // Here the revision travels in the body, not in `If-Match`: it is 409, not 412.
        Err(error @ Error::Stale { .. }) => {
            Err(ApiError::new(ErrorCode::Conflict, error.to_string()))
        }
        Err(error) => Err(error.into()),
    }
}

fn draft_saved(revision: Revision) -> Response {
    let etag = [(ETAG, draft_etag(revision))];
    (etag, Json(DraftSaved { revision })).into_response()
}
