//! Forms of the public site and the inbox where they are read.

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use axum::Json;
use axum::extract::rejection::FormRejection;
use axum::extract::{Form, Path, Query, State};
use axum::http::header::{ACCEPT, LOCATION};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use inkrivet_application::SubmissionStore;
use inkrivet_contracts::{
    ErrorCode, RetentionEffect, RetentionUpdate, SubmissionInfo, SubmissionList, SubmissionUpdate,
    UnreadCount,
};
use inkrivet_core::{Issue, IssueCode};

use crate::auth::{Editing, Session};
use crate::error::{ApiError, Body};
use crate::limit::{Limiter, visitor};
use crate::login::random_token;
use crate::{App, AppState};

const WINDOW: Duration = Duration::from_secs(10 * 60);

/// Protects the disk and the inbox. Several people may share the address of one network,
/// so the cap per visitor leaves some slack.
pub struct FormLimits {
    visitor: Limiter,
    site: Limiter,
}

impl Default for FormLimits {
    fn default() -> Self {
        Self {
            visitor: Limiter::new(30, WINDOW),
            site: Limiter::new(300, WINDOW),
        }
    }
}

/// Requires neither a session nor `Origin`: sending a form uses no permission of the
/// visitor. With JavaScript it asks for JSON; without it, the browser gets a page or a
/// redirect.
pub async fn submit(
    State(app): AppState,
    Path(form_id): Path<String>,
    headers: HeaderMap,
    form: Result<Form<Vec<(String, String)>>, FormRejection>,
) -> Response {
    let accept = headers.get(ACCEPT).and_then(|value| value.to_str().ok());
    let json = accept.is_some_and(|accept| accept.contains("application/json"));
    let (language, result) = receive(&app, &form_id, &headers, form).await;
    match result {
        Ok(_) if json => StatusCode::NO_CONTENT.into_response(),
        Ok(page) => {
            let location = format!("{page}?sent={form_id}#{form_id}");
            (StatusCode::SEE_OTHER, [(LOCATION, location)]).into_response()
        }
        Err(error) if json => error.into_response(),
        Err(error) => problem_page(error, language.as_deref()),
    }
}

/// Besides the result, the language the visitor was reading.
async fn receive(
    app: &App,
    form_id: &str,
    headers: &HeaderMap,
    form: Result<Form<Vec<(String, String)>>, FormRejection>,
) -> (Option<String>, Result<String, ApiError>) {
    let sent = form.as_ref().ok().into_iter().flat_map(|form| &form.0);
    let language = sent.filter(|(name, _)| name == "_language");
    let language = language.map(|(_, code)| code.clone()).next();
    let result = store(app, form_id, headers, form, language.as_deref()).await;
    (language, result)
}

async fn store(
    app: &App,
    form_id: &str,
    headers: &HeaderMap,
    form: Result<Form<Vec<(String, String)>>, FormRejection>,
    language: Option<&str>,
) -> Result<String, ApiError> {
    let now = Instant::now();
    let limits = &app.guard.forms;
    let allowed = limits.visitor.begin(&visitor(headers), now);
    allowed
        .and_then(|()| limits.site.begin("", now))
        .map_err(|wait| {
            let minutes = wait.as_secs().div_ceil(60);
            ApiError::new(
                ErrorCode::RateLimited,
                format!("Too many messages have been sent. Try again in {minutes} min."),
            )
        })?;

    let Form(pairs) = form.map_err(|rejection| match rejection.status() {
        StatusCode::PAYLOAD_TOO_LARGE => {
            ApiError::new(ErrorCode::TooLarge, "The message is too long.")
        }
        _ => unreadable(),
    })?;
    let count = pairs.len();
    let mut values: BTreeMap<String, String> = pairs.into_iter().collect();
    if values.len() != count {
        return Err(unreadable());
    }
    values.remove("_language");
    // A field people do not see. We do not pretend it was stored: if a browser filled it in
    // on its own, the visitor must know that the message did not arrive.
    if values
        .remove("_website")
        .is_some_and(|trap| !trap.is_empty())
    {
        return Err(unreadable());
    }
    let key = match values.remove("_submission").filter(|key| !key.is_empty()) {
        Some(key) if is_key(&key) => key,
        Some(_) => return Err(unreadable()),
        None => random_token()?,
    };
    match app.cms.submit(form_id, &key, &values, language).await {
        Err(inkrivet_application::Error::Invalid(issues)) => Err(invalid(issues)),
        result => Ok(result?),
    }
}

fn unreadable() -> ApiError {
    ApiError::new(
        ErrorCode::InvalidRequest,
        "We could not read the message. Reload the page and try again.",
    )
}

fn invalid(issues: Vec<Issue>) -> ApiError {
    let outdated = issues.iter().any(|i| i.code == IssueCode::UnknownField);
    if outdated {
        return ApiError::new(
            ErrorCode::InvalidRequest,
            "The form has changed. Copy your message, reload the page and send it again.",
        );
    }
    ApiError::invalid("Some answers are missing or not valid.", issues)
}

fn is_key(key: &str) -> bool {
    (16..=64).contains(&key.len()) && key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// For whoever browses without JavaScript. The message is ours: it repeats nothing sent.
fn problem_page(error: ApiError, language: Option<&str>) -> Response {
    let status = error.status();
    let (language, title, message, back) = match language {
        Some("es") => (
            "es",
            "No se pudo enviar",
            in_spanish(error.code()),
            "Vuelve atrás en tu navegador para corregirlo.",
        ),
        _ => (
            "en",
            "It could not be sent",
            error.message(),
            "Go back in your browser to fix it.",
        ),
    };
    let html = format!(
        r#"<!doctype html><html lang="{language}"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>{title}</title>
<body style="font:1.125rem/1.5 system-ui;max-width:32rem;margin:20vh auto;padding:0 1.5rem">
<h1 style="font-size:1.75rem">{title}</h1><p>{message}</p><p>{back}</p>"#
    );
    (status, Html(html)).into_response()
}

/// The same `words.ts` says to whoever browses with JavaScript.
fn in_spanish(code: ErrorCode) -> &'static str {
    match code {
        ErrorCode::ValidationFailed => "Faltan respuestas o alguna no es válida.",
        ErrorCode::RateLimited => "Se enviaron demasiados mensajes. Inténtalo más tarde.",
        ErrorCode::TooLarge => "El mensaje es demasiado largo.",
        ErrorCode::NotFound => "Este formulario ya no está disponible.",
        ErrorCode::InvalidRequest => {
            "No pudimos leer el mensaje. Recarga la página e inténtalo de nuevo."
        }
        _ => "Inténtalo de nuevo en unos minutos.",
    }
}

#[derive(serde::Deserialize)]
pub struct InboxQuery {
    before: Option<i64>,
}

pub async fn inbox(
    State(app): AppState,
    session: Session,
    Query(query): Query<InboxQuery>,
) -> Result<Json<SubmissionList>, ApiError> {
    let actor = session.account.actor;
    let inbox = app.cms.inbox(&actor, query.before).await?;
    let submissions = inbox.submissions.into_iter().map(|item| SubmissionInfo {
        id: item.id,
        sent_at: item.sent_at,
        form: item.form,
        page: item.page,
        read: item.read,
        answers: item.answers,
    });
    Ok(Json(SubmissionList {
        submissions: submissions.collect(),
        next: inbox.next,
        unread: inbox.unread,
        retention_days: inbox.retention,
    }))
}

pub async fn unread(State(app): AppState, session: Session) -> Result<Json<UnreadCount>, ApiError> {
    let unread = app.cms.unread(&session.account.actor).await?;
    Ok(Json(UnreadCount { unread }))
}

pub async fn mark(
    State(app): AppState,
    Editing(actor): Editing,
    Path(id): Path<i64>,
    Body(update): Body<SubmissionUpdate>,
) -> Result<StatusCode, ApiError> {
    app.cms.mark_submission(&actor, id, update.read).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete(
    State(app): AppState,
    Editing(actor): Editing,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    app.cms.delete_submission(&actor, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(serde::Deserialize)]
pub struct RetentionQuery {
    days: u32,
}

pub async fn preview_retention(
    State(app): AppState,
    session: Session,
    Query(query): Query<RetentionQuery>,
) -> Result<Json<RetentionEffect>, ApiError> {
    let actor = session.account.actor;
    let deleted = app.cms.preview_retention(&actor, query.days).await?.into();
    Ok(Json(RetentionEffect { deleted }))
}

pub async fn set_retention(
    State(app): AppState,
    Editing(actor): Editing,
    Body(update): Body<RetentionUpdate>,
) -> Result<Json<RetentionEffect>, ApiError> {
    let deleted = app.cms.set_retention(&actor, update.days).await?;
    tracing::info!(user = %actor.id, days = update.days, deleted, "message retention set");
    Ok(Json(RetentionEffect { deleted }))
}

/// Every hour, deletes the messages past their retention period, starting right away.
pub async fn purge_forever(store: impl SubmissionStore) {
    // After suspending the machine once is enough, not once per missed hour.
    let mut hours = tokio::time::interval(Duration::from_secs(3600));
    hours.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    loop {
        hours.tick().await;
        match store.purge_submissions().await {
            Ok(0) => {}
            Ok(deleted) => tracing::info!(deleted, "messages past their retention period"),
            // It is tried again in an hour.
            Err(error) => tracing::error!(%error, "could not delete the messages"),
        }
    }
}
