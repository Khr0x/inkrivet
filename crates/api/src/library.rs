//! The image library and the public media files.

use axum::Json;
use axum::extract::multipart::{MultipartError, MultipartRejection};
use axum::extract::{Multipart, Path, Query, State};
use axum::http::StatusCode;
use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE, X_CONTENT_TYPE_OPTIONS};
use axum::response::{IntoResponse, Response};
use inkrivet_application::{LibraryImage, MediaFiles};
use inkrivet_contracts::{AssetInfo, AssetList, ErrorCode};
use inkrivet_core::MediaKey;
use inkrivet_storage::PUBLIC_CACHE;

use crate::AppState;
use crate::auth::{Editing, Session};
use crate::error::ApiError;
use crate::images::{self, ImageError};

#[derive(serde::Deserialize)]
pub struct LibraryQuery {
    before: Option<String>,
}

pub async fn assets(
    State(app): AppState,
    session: Session,
    Query(query): Query<LibraryQuery>,
) -> Result<Json<AssetList>, ApiError> {
    let actor = session.account.actor;
    let library = app.cms.library(&actor, query.before.as_deref()).await?;
    let images = library.images.into_iter();
    let assets = images.filter_map(|image| asset_info(image, &app.media_url));
    Ok(Json(AssetList {
        assets: assets.collect(),
        next: library.next,
    }))
}

pub async fn asset(
    State(app): AppState,
    session: Session,
    Path(id): Path<String>,
) -> Result<Json<AssetInfo>, ApiError> {
    let image = app.cms.library_image(&session.account.actor, &id).await?;
    let info = asset_info(image, &app.media_url).ok_or_else(ApiError::not_found)?;
    Ok(Json(info))
}

pub async fn add_asset(
    State(app): AppState,
    Editing(actor): Editing,
    form: Result<Multipart, MultipartRejection>,
) -> Result<(StatusCode, Json<AssetInfo>), ApiError> {
    let missing = || ApiError::new(ErrorCode::InvalidRequest, "the image is missing in `file`");
    let mut form = form.map_err(|_| missing())?;
    let (name, bytes) = loop {
        let field = form.next_field().await.map_err(unreadable)?;
        let field = field.ok_or_else(missing)?;
        if field.name() == Some("file") {
            let name = field.file_name().unwrap_or_default().to_owned();
            break (name, field.bytes().await.map_err(unreadable)?);
        }
    };
    let image = images::prepare_upload(&name, bytes.into()).await?;
    let image = image.map_err(|error| match error {
        ImageError::Unsupported => ApiError::new(ErrorCode::UnsupportedMedia, error.to_string()),
        ImageError::TooLarge => ApiError::new(ErrorCode::TooLarge, error.to_string()),
        // The detail comes from the decoder and does not help whoever uploads it.
        ImageError::Damaged(_) | ImageError::InvalidId => ApiError::new(
            ErrorCode::InvalidRequest,
            "the image is damaged or incomplete",
        ),
    })?;
    let added = LibraryImage {
        name: image.asset.name.clone(),
        public: image.asset.public.clone(),
        thumbnail_file: Some(image.asset.thumbnail_file.clone()),
    };
    images::store(image, &app.files, &app.cms.store, &actor.id).await?;
    let info = asset_info(added, &app.media_url).ok_or_else(ApiError::not_found)?;
    Ok((StatusCode::CREATED, Json(info)))
}

pub async fn media(
    State(app): AppState,
    Path((asset, file)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    let key = MediaKey::public(&asset, &file).ok_or_else(ApiError::not_found)?;
    let bytes = app.files.get(&key).await?;
    let headers = [
        (CONTENT_TYPE, key.format().mime()),
        (CACHE_CONTROL, PUBLIC_CACHE),
        (X_CONTENT_TYPE_OPTIONS, "nosniff"),
    ];
    Ok((headers, bytes.ok_or_else(ApiError::not_found)?).into_response())
}

fn asset_info(image: LibraryImage, media_url: &str) -> Option<AssetInfo> {
    let LibraryImage {
        name,
        public: media,
        thumbnail_file,
    } = image;
    let url = |file: &str| MediaKey::public(&media.id, file)?.url(media_url);
    Some(AssetInfo {
        url: url(&media.file)?,
        thumbnail_url: url(thumbnail_file.as_ref().unwrap_or(&media.file))?,
        id: media.id,
        name,
        width: media.width,
        height: media.height,
    })
}

fn unreadable(error: MultipartError) -> ApiError {
    if error.status() == StatusCode::PAYLOAD_TOO_LARGE {
        ApiError::new(ErrorCode::TooLarge, ImageError::TooLarge.to_string())
    } else {
        ApiError::new(ErrorCode::InvalidRequest, "the image arrived incomplete")
    }
}
