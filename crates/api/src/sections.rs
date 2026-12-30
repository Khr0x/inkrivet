//! Sections kept to use them again.

use axum::Json;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use inkrivet_application::SavedSection;
use inkrivet_contracts::{SectionInfo, SectionList, SectionRename, SectionRequest};

use crate::AppState;
use crate::auth::{Editing, Session};
use crate::error::{ApiError, Body};

pub async fn sections(
    State(app): AppState,
    session: Session,
) -> Result<Json<SectionList>, ApiError> {
    let sections = app.cms.sections(&session.account.actor).await?;
    Ok(Json(SectionList {
        sections: sections.into_iter().map(info).collect(),
    }))
}

pub async fn save(
    State(app): AppState,
    Editing(actor): Editing,
    Body(request): Body<SectionRequest>,
) -> Result<(StatusCode, Json<SectionInfo>), ApiError> {
    let SectionRequest { name, block } = request;
    let section = app.cms.save_section(&actor, &name, block).await?;
    Ok((StatusCode::CREATED, Json(info(section))))
}

pub async fn rename(
    State(app): AppState,
    Editing(actor): Editing,
    Path(id): Path<i64>,
    Body(SectionRename { name }): Body<SectionRename>,
) -> Result<StatusCode, ApiError> {
    app.cms.rename_section(&actor, id, &name).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete(
    State(app): AppState,
    Editing(actor): Editing,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    app.cms.delete_section(&actor, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

fn info(section: SavedSection) -> SectionInfo {
    SectionInfo {
        id: section.id,
        name: section.name,
        usable: section.usable,
        block: section.block,
    }
}
