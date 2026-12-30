//! Account sign-up, sign-in and sign-out.

use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};

use argon2::Argon2;
use argon2::password_hash::phc::PasswordHash;
use argon2::password_hash::{PasswordHasher, PasswordVerifier};
use axum::Json;
use axum::extract::State;
use axum::http::header::{RETRY_AFTER, SET_COOKIE};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use inkrivet_application::{
    AccountStore, SESSION_MAX_SECONDS, SessionStore, StoreError, csrf_token, invitation_hash,
    normalize_email, session_hash,
};
use inkrivet_contracts::{
    ErrorCode, Invitation, InvitationRequest, LoginRequest, PasswordRequest, SessionInfo,
};
use inkrivet_core::Role;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

use crate::auth::{Editing, SESSION_COOKIE, SameOrigin, Session};
use crate::error::{ApiError, Body};
use crate::forms::FormLimits;
use crate::limit::{Limiter, visitor};
use crate::{App, AppState};

const MIN_PASSWORD: usize = 8;
/// Keeps anyone from tying up the server with huge passwords.
const MAX_PASSWORD: usize = 256;

/// Holds back abuse from people who have not signed in.
pub struct Guard {
    /// Each check uses 19 MB: without a cap, many at once would exhaust the memory.
    hashing: Arc<Semaphore>,
    /// The ones being checked and the ones waiting: without a cap, a burst would make the
    /// queue longer for everyone.
    places: Arc<Semaphore>,
    logins: LoginLimits,
    pub(crate) forms: FormLimits,
}

impl Default for Guard {
    fn default() -> Self {
        Self {
            hashing: Arc::new(Semaphore::new(2)),
            places: Arc::new(Semaphore::new(MAX_PLACES)),
            logins: LoginLimits::default(),
            forms: FormLimits::default(),
        }
    }
}

const MAX_PLACES: usize = 32;

impl Guard {
    /// A place in the queue. Taken before counting the attempt: whoever does not fit is not
    /// charged for it.
    fn place(&self) -> Result<OwnedSemaphorePermit, ApiError> {
        Arc::clone(&self.places).try_acquire_owned().map_err(|_| {
            ApiError::new(
                ErrorCode::Unavailable,
                "too many people are signing in at once; try again in a few seconds",
            )
        })
    }

    /// Off the thread that serves requests, and with a bounded number of simultaneous
    /// checks. The work holds the permits: it goes on even if the client leaves, and
    /// releasing them earlier would let others in while it still uses the memory.
    async fn hashing<T: Send + 'static>(
        &self,
        place: OwnedSemaphorePermit,
        work: impl FnOnce() -> T + Send + 'static,
    ) -> Result<T, StoreError> {
        let turn = Arc::clone(&self.hashing).acquire_owned().await?;
        let work = move || {
            let _held = (place, turn);
            work()
        };
        Ok(tokio::task::spawn_blocking(work).await?)
    }
}

const WINDOW: Duration = Duration::from_secs(5 * 60);

/// Passwords that can be tried, whether or not the account exists.
struct LoginLimits {
    /// From one visitor, with any email.
    visitor: Limiter,
    /// From one visitor with one email. Whoever gets someone else's wrong blocks themselves,
    /// not the other person.
    pair: Limiter,
    /// For one email across all visitors, against whoever uses many addresses. It is high
    /// because once reached its owner cannot get in either, except with a new link.
    account: Limiter,
}

impl Default for LoginLimits {
    fn default() -> Self {
        Self {
            visitor: Limiter::new(30, WINDOW),
            pair: Limiter::new(10, WINDOW),
            account: Limiter::new(200, WINDOW),
        }
    }
}

impl LoginLimits {
    /// Each limit only counts what the previous ones let through.
    fn begin(&self, visitor: &str, email: &str, now: Instant) -> Result<(), Duration> {
        self.visitor.begin(visitor, now)?;
        self.pair.begin(&pair(visitor, email), now)?;
        self.account.begin(email, now)
    }

    /// They got in: their mistakes with that email no longer count.
    fn succeeded(&self, visitor: &str, email: &str) {
        self.pair.reset(&pair(visitor, email));
    }

    /// They changed their password with a link: they can sign in even while under attack.
    fn renewed(&self, visitor: &str, email: &str) {
        self.succeeded(visitor, email);
        self.account.reset(email);
    }
}

/// No email or address contains spaces.
fn pair(visitor: &str, email: &str) -> String {
    format!("{email} {visitor}")
}

/// Prepares the link to create or change the password. The token goes after `#`, so
/// neither the proxy nor the logs get to see it.
pub async fn invite(app: &App, email: &str, role: Option<Role>) -> Result<String, StoreError> {
    let email = normalize_email(email).ok_or("the email is not valid")?;
    let token = random_token()?;
    let user_id = format!("usr_{}", &random_token()?[..16]);
    let store = &app.cms.store;
    let invitation = invitation_hash(&token);
    if store.invite(&email, role, &user_id, &invitation).await? {
        Ok(format!("{}/admin/invitation#{token}", app.site_origin))
    } else {
        Err("that account is deactivated".into())
    }
}

pub async fn invitation(
    State(app): AppState,
    _: SameOrigin,
    Body(request): Body<InvitationRequest>,
) -> Result<Json<Invitation>, ApiError> {
    let invitation = invitation_hash(&request.token);
    let email = app.cms.store.invited_email(&invitation).await?;
    let email = email.ok_or_else(expired)?;
    Ok(Json(Invitation { email }))
}

pub async fn set_password(
    State(app): AppState,
    headers: HeaderMap,
    _: SameOrigin,
    Body(request): Body<PasswordRequest>,
) -> Result<Response, ApiError> {
    let length = request.password.chars().count();
    if !(MIN_PASSWORD..=MAX_PASSWORD).contains(&length) {
        return Err(ApiError::new(
            ErrorCode::InvalidRequest,
            format!("the password must have between {MIN_PASSWORD} and {MAX_PASSWORD} characters"),
        ));
    }
    let store = &app.cms.store;
    let invitation = invitation_hash(&request.token);
    // Checked before computing the hash, which is the expensive part.
    let email = store.invited_email(&invitation).await?;
    let email = email.ok_or_else(expired)?;
    let place = app.guard.place()?;
    let hash = app
        .guard
        .hashing(place, move || hash_password(&request.password));
    let hash = hash.await??;

    let token = random_token()?;
    let session = session_hash(&token);
    if !store
        .accept_invitation(&invitation, &hash, &session)
        .await?
    {
        return Err(expired());
    }
    app.guard.logins.renewed(&visitor(&headers), &email);
    signed_in(&app, &token).await
}

pub async fn login(
    State(app): AppState,
    headers: HeaderMap,
    _: SameOrigin,
    Body(request): Body<LoginRequest>,
) -> Result<Response, ApiError> {
    // The same answer in every case: it does not reveal which emails have an account.
    let denied = || ApiError::new(ErrorCode::Unauthenticated, "wrong email or password");
    let email = normalize_email(&request.email).ok_or_else(denied)?;
    if request.password.chars().count() > MAX_PASSWORD {
        return Err(denied());
    }
    let visitor = visitor(&headers);
    let place = app.guard.place()?;
    if let Err(wait) = app.guard.logins.begin(&visitor, &email, Instant::now()) {
        let minutes = wait.as_secs().div_ceil(60);
        let error = ApiError::new(
            ErrorCode::RateLimited,
            format!("too many attempts; wait {minutes} min"),
        );
        return Ok(([(RETRY_AFTER, wait.as_secs().max(1))], error).into_response());
    }

    let store = &app.cms.store;
    let credential = store.credential(&email).await?;
    let stored = credential.as_ref().map(|found| found.password_hash.clone());
    let matches = app
        .guard
        .hashing(place, move || verify(&request.password, stored));
    let matches = matches.await?;
    let credential = credential.filter(|_| matches).ok_or_else(denied)?;
    let token = random_token()?;
    // Fails if the password changed while it was being checked.
    if !store
        .open_session(&credential, &session_hash(&token))
        .await?
    {
        return Err(denied());
    }
    app.guard.logins.succeeded(&visitor, &email);
    signed_in(&app, &token).await
}

/// The panel requests it when opened: that is what counts as using the session.
pub async fn session(
    State(app): AppState,
    session: Session,
) -> Result<Json<SessionInfo>, ApiError> {
    app.cms.store.renew_session(&session.hash).await?;
    Ok(Json(SessionInfo {
        user_id: session.account.actor.id,
        email: session.account.email,
        role: session.account.actor.role,
        csrf_token: session.csrf_token,
    }))
}

pub async fn logout(
    State(app): AppState,
    _: Editing,
    session: Session,
) -> Result<Response, ApiError> {
    app.cms.store.revoke_session(&session.hash).await?;
    Ok((StatusCode::NO_CONTENT, [(SET_COOKIE, set_cookie("", 0))]).into_response())
}

async fn signed_in(app: &App, token: &str) -> Result<Response, ApiError> {
    let session = session_hash(token);
    let account = app.cms.store.account_by_session(&session).await?;
    let account = account.ok_or_else(|| {
        // Only if it was deactivated or closed at this very instant.
        ApiError::new(ErrorCode::Unauthenticated, "sign in again")
    })?;
    tracing::info!(user = %account.actor.id, "signed in");
    let info = SessionInfo {
        user_id: account.actor.id,
        email: account.email,
        role: account.actor.role,
        csrf_token: csrf_token(token),
    };
    let cookie = set_cookie(token, SESSION_MAX_SECONDS);
    Ok(([(SET_COOKIE, cookie)], Json(info)).into_response())
}

fn set_cookie(value: &str, max_age: u32) -> String {
    format!(
        "{SESSION_COOKIE}={value}; Path=/; Max-Age={max_age}; Secure; HttpOnly; SameSite=Strict"
    )
}

fn expired() -> ApiError {
    ApiError::new(
        ErrorCode::Gone,
        "the link expired or was already used; ask for a new one",
    )
}

fn hash_password(password: &str) -> Result<String, StoreError> {
    let hash = Argon2::default().hash_password(password.as_bytes());
    Ok(hash.map_err(|error| error.to_string())?.to_string())
}

/// Without an account, checks against some other hash so it takes the same time.
fn verify(password: &str, stored: Option<String>) -> bool {
    static DECOY: LazyLock<String> = LazyLock::new(|| hash_password("decoy").unwrap_or_default());
    let known = stored.is_some();
    let stored = stored.unwrap_or_else(|| DECOY.clone());
    let Ok(hash) = PasswordHash::new(&stored) else {
        return false;
    };
    let matches = Argon2::default().verify_password(password.as_bytes(), &hash);
    known && matches.is_ok()
}

pub(crate) fn random_token() -> Result<String, StoreError> {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).map_err(|error| error.to_string())?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passwords_are_salted_and_verified() {
        let hash = hash_password("ripe cherries").unwrap();
        assert!(
            hash.starts_with("$argon2id$v=19$m=19456,t=2,p=1$"),
            "{hash}"
        );
        assert_ne!(hash, hash_password("ripe cherries").unwrap());
        assert!(verify("ripe cherries", Some(hash.clone())));
        assert!(!verify("green cherries", Some(hash)));
        assert!(!verify("decoy", None), "the decoy opens nothing");
        assert!(!verify("", Some(String::new())));
    }

    #[test]
    fn a_stranger_blocks_only_themselves() {
        let limits = LoginLimits::default();
        let now = Instant::now();
        let admin = "admin@example.com";
        for _ in 0..10 {
            assert_eq!(limits.begin("stranger", admin, now), Ok(()));
        }
        assert_eq!(limits.begin("stranger", admin, now), Err(WINDOW));
        assert_eq!(limits.begin("ana", admin, now), Ok(()));
        // Nor can they go on forever by trying other emails.
        let others = (0..30).filter(|i| limits.begin("stranger", &format!("{i}@x"), now).is_ok());
        assert_eq!(others.count(), 19);
    }

    #[test]
    fn an_account_is_protected_from_many_addresses() {
        let limits = LoginLimits::default();
        let now = Instant::now();
        let admin = "admin@example.com";
        let guesses =
            (0..250).filter(|i| limits.begin(&format!("network {i}"), admin, now).is_ok());
        assert_eq!(guesses.count(), 200);
        limits.renewed("ana", admin);
        assert_eq!(limits.begin("ana", admin, now), Ok(()));
    }

    #[tokio::test]
    async fn leaving_early_does_not_free_the_memory_in_use() {
        let guard = Arc::new(Guard::default());
        let (started, has_started) = tokio::sync::oneshot::channel();
        let (finish, finished) = std::sync::mpsc::channel::<()>();
        let place = guard.place().ok().unwrap();
        let request = tokio::spawn({
            let guard = Arc::clone(&guard);
            async move {
                let work = move || {
                    started.send(()).unwrap();
                    let _ = finished.recv();
                };
                guard.hashing(place, work).await
            }
        });
        has_started.await.unwrap();
        request.abort();
        assert!(request.await.unwrap_err().is_cancelled());
        assert_eq!(guard.hashing.available_permits(), 1);
        assert_eq!(guard.places.available_permits(), MAX_PLACES - 1);
        drop(finish);
        let _all = guard.hashing.acquire_many(2).await.unwrap();
    }
}
