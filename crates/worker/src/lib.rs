//! InkRivet entry point for Cloudflare Workers.
//!
//! For now it only answers the probe, with the same contract as the native server.
//! This Worker must not have public routes: Astro calls it through a Service Binding,
//! which replaces the service credential used on a VPS.

use inkrivet_contracts::{ErrorBody, ErrorCode, Readiness};
use inkrivet_core::Manifest;
use worker::{Context, Env, Method, Request, Response, Result, console_error, event};

/// Text variable with the installed manifest. Workers limits each one to 5 KB; if the
/// manifest outgrows that, it will have to be read from R2 once that binding is connected.
const MANIFEST: &str = "INKRIVET_MANIFEST";

#[event(fetch)]
async fn fetch(request: Request, env: Env, _context: Context) -> Result<Response> {
    let response = match (request.method(), request.path().as_str()) {
        (Method::Get, "/internal/v1/ready") => ready(&env)?,
        _ => error(ErrorCode::NotFound, "it does not exist")?,
    };
    response.headers().set("cache-control", "no-store")?;
    Ok(response)
}

fn ready(env: &Env) -> Result<Response> {
    let manifest = env.var(MANIFEST).map_err(|error| error.to_string());
    let manifest = manifest
        .and_then(|json| Manifest::from_json(&json.to_string()).map_err(|error| error.to_string()));
    match manifest {
        Ok(manifest) => Response::from_json(&Readiness::new(&manifest)),
        Err(reason) => {
            console_error!("{MANIFEST}: {reason}");
            error(ErrorCode::Unavailable, "the service is not available")
        }
    }
}

fn error(code: ErrorCode, message: &str) -> Result<Response> {
    let body = ErrorBody {
        code,
        message: message.into(),
        issues: Vec::new(),
    };
    Ok(Response::from_json(&body)?.with_status(code.status()))
}
