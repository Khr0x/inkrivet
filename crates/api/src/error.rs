use axum::Json;
use axum::extract::rejection::JsonRejection;
use axum::extract::{FromRequest, Request};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use inkrivet_application::{Error, StoreError};
use inkrivet_contracts::{ErrorBody, ErrorCode};
use inkrivet_core::{EncodeError, Issue};
use serde::de::DeserializeOwned;

pub struct ApiError(ErrorBody);

impl ApiError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self(ErrorBody {
            code,
            message: message.into(),
            issues: Vec::new(),
        })
    }

    pub fn invalid(message: impl Into<String>, issues: Vec<Issue>) -> Self {
        Self(ErrorBody {
            code: ErrorCode::ValidationFailed,
            message: message.into(),
            issues,
        })
    }

    pub fn status(&self) -> StatusCode {
        StatusCode::from_u16(self.0.code.status()).expect("contract codes are valid HTTP statuses")
    }

    pub fn code(&self) -> ErrorCode {
        self.0.code
    }

    pub fn message(&self) -> &str {
        &self.0.message
    }

    pub fn not_found() -> Self {
        Self::new(ErrorCode::NotFound, "it does not exist")
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status(), Json(self.0)).into_response()
    }
}

impl From<StoreError> for ApiError {
    fn from(error: StoreError) -> Self {
        // The detail may reveal paths or queries: it only goes to the log.
        tracing::error!(%error, "storage failed");
        Self::new(ErrorCode::Unavailable, "the service is not available")
    }
}

impl From<Error> for ApiError {
    fn from(error: Error) -> Self {
        let code = match error {
            Error::Store(error) => return error.into(),
            Error::Invalid(issues) => {
                return Self::invalid("the document has fields to fix", issues);
            }
            Error::Forbidden => ErrorCode::Forbidden,
            Error::NotInitialized => ErrorCode::Unavailable,
            Error::AlreadyInitialized | Error::TooManySections => ErrorCode::Conflict,
            Error::Stale { .. } => ErrorCode::StaleRevision,
            Error::ReleaseNotFound
            | Error::ImageNotFound
            | Error::FormNotFound
            | Error::SubmissionNotFound
            | Error::SectionNotFound => ErrorCode::NotFound,
            Error::Encode(EncodeError::TooLarge { .. } | EncodeError::BlockTooLarge) => {
                ErrorCode::TooLarge
            }
            Error::InvalidRetention
            | Error::InvalidSectionName
            | Error::Encode(EncodeError::Json(_)) => ErrorCode::InvalidRequest,
        };
        Self::new(code, error.to_string())
    }
}

/// Axum's `Json` with errors in the contract format.
pub struct Body<T>(pub T);

impl<S: Send + Sync, T: DeserializeOwned> FromRequest<S> for Body<T> {
    type Rejection = ApiError;

    async fn from_request(request: Request, state: &S) -> Result<Self, ApiError> {
        match Json::from_request(request, state).await {
            Ok(Json(value)) => Ok(Self(value)),
            Err(rejection) => Err(reject(rejection)),
        }
    }
}

fn reject(rejection: JsonRejection) -> ApiError {
    let code = match rejection.status() {
        StatusCode::PAYLOAD_TOO_LARGE => ErrorCode::TooLarge,
        StatusCode::UNSUPPORTED_MEDIA_TYPE => ErrorCode::UnsupportedMedia,
        _ => ErrorCode::InvalidRequest,
    };
    ApiError::new(code, rejection.body_text())
}
