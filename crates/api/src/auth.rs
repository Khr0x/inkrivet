use std::sync::Arc;

use axum::extract::{FromRequestParts, Request, State};
use axum::http::HeaderMap;
use axum::http::header::{AUTHORIZATION, COOKIE, ORIGIN};
use axum::http::request::Parts;
use axum::middleware::Next;
use axum::response::Response;
use inkrivet_application::{Account, Actor, SessionStore, csrf_token, session_hash};
use inkrivet_contracts::ErrorCode;
use subtle::ConstantTimeEq;

use crate::App;
use crate::error::ApiError;

/// The `__Host-` prefix makes the browser require `Secure`, `Path=/` and the same host.
pub const SESSION_COOKIE: &str = "__Host-inkrivet";

/// Valid session. It is looked up on every request, so revoking it takes effect at once.
pub struct Session {
    pub account: Account,
    pub hash: String,
    pub csrf_token: String,
}

impl FromRequestParts<Arc<App>> for Session {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, ApiError> {
        let denied = || ApiError::new(ErrorCode::Unauthenticated, "sign in again");
        let token = cookie(&parts.headers, SESSION_COOKIE).ok_or_else(denied)?;
        let store = &app.cms.store;
        let hash = session_hash(token);
        let account = store.account_by_session(&hash).await?;
        Ok(Self {
            account: account.ok_or_else(denied)?,
            hash,
            csrf_token: csrf_token(token),
        })
    }
}

/// Rejects whatever a browser sends from another site. Browsers always set `Origin` when
/// modifying; without it there is no foreign page behind the request.
pub struct SameOrigin;

impl FromRequestParts<Arc<App>> for SameOrigin {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, ApiError> {
        let origin = parts.headers.get(ORIGIN);
        if origin.is_none_or(|origin| origin.as_bytes() == app.site_origin.as_bytes()) {
            Ok(Self)
        } else {
            Err(foreign())
        }
    }
}

fn foreign() -> ApiError {
    ApiError::new(
        ErrorCode::Forbidden,
        "the request does not come from the panel",
    )
}

/// Whoever modifies: besides the session, requires the request to come from the panel.
pub struct Editing(pub Actor);

impl FromRequestParts<Arc<App>> for Editing {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self, ApiError> {
        let session = Session::from_request_parts(parts, app).await?;
        SameOrigin::from_request_parts(parts, app).await?;
        let token = parts.headers.get("x-csrf-token");
        let token = token.map(|value| value.as_bytes()).unwrap_or_default();
        if same_secret(token, &session.csrf_token) {
            Ok(Self(session.account.actor))
        } else {
            Err(foreign())
        }
    }
}

/// Protects `/internal`. The proxy must also reject those routes from outside.
pub async fn require_service(
    State(app): State<Arc<App>>,
    request: Request,
    next: Next,
) -> Result<Response, ApiError> {
    let header = request.headers().get(AUTHORIZATION);
    let token = header.and_then(|value| value.as_bytes().strip_prefix(b"Bearer "));
    if token.is_some_and(|token| same_secret(token, &app.service_token)) {
        Ok(next.run(request).await)
    } else {
        Err(ApiError::new(
            ErrorCode::Unauthenticated,
            "the service credential is missing",
        ))
    }
}

fn same_secret(given: &[u8], expected: &str) -> bool {
    given.ct_eq(expected.as_bytes()).into()
}

fn cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get_all(COOKIE)
        .iter()
        .filter_map(|header| header.to_str().ok())
        .flat_map(|header| header.split(';'))
        .find_map(|pair| pair.trim().strip_prefix(name)?.strip_prefix('='))
}
