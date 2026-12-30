use std::path::Path;
use std::process::ExitCode;
use std::sync::Arc;

use inkrivet_api::{App, Config, Guard, images, invite, purge_forever, router};
use inkrivet_application::{Actor, Cms, DraftStore, PublishOutcome, StoreError as BoxError};
use inkrivet_core::{Document, Manifest, Role};
use inkrivet_sqlite::SqliteStore;
use inkrivet_storage::MediaStorage;
use tokio::net::TcpListener;

const USAGE: &str = "usage: inkrivet-api                       starts the server
     inkrivet-api import <document>     loads the initial content
     inkrivet-api add-image <id> <file> adds an image to the library
     inkrivet-api publish               publishes the current draft
     inkrivet-api invite <email> [role] gives a link to create or change the password
                                        (role: owner, publisher or editor)";

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt().init();
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("error: {error}");
            ExitCode::FAILURE
        }
    }
}

async fn run() -> Result<(), BoxError> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    if !matches!(
        args[..],
        [] | ["import", _] | ["add-image", _, _] | ["publish"] | ["invite", _] | ["invite", _, _]
    ) {
        return Err(USAGE.into());
    }

    let config = Config::from_env()?;
    let store = SqliteStore::open(&config.database).await?;
    let app = App {
        cms: Cms {
            media: store.clone(),
            store,
            manifest: Manifest::from_json(&read(&config.manifest)?)?,
            history_limit: config.history_limit,
        },
        files: MediaStorage::open(&config.media.backend)?,
        media_url: config.media.public_url,
        site_origin: config.site_origin,
        service_token: config.service_token,
        guard: Guard::default(),
    };
    // Whoever runs the binary already has access to the database.
    let operator = Actor {
        id: "operator".into(),
        role: Role::Owner,
    };
    match args[..] {
        ["import", path] => {
            let document = Document::from_json(&read(path.as_ref())?)?;
            explain(app.cms.import(&operator, &document).await)
        }
        ["add-image", id, path] => {
            let bytes = std::fs::read(path).map_err(|error| format!("{path}: {error}"))?;
            let image = images::prepare(id, id.trim_start_matches("img_"), bytes)?;
            images::store(image, &app.files, &app.cms.store, &operator.id).await
        }
        ["invite", email, ref role @ ..] => {
            let role = match role {
                [] => None,
                ["owner"] => Some(Role::Owner),
                ["publisher"] => Some(Role::Publisher),
                ["editor"] => Some(Role::Editor),
                _ => return Err(USAGE.into()),
            };
            println!("{}", invite(&app, email, role).await?);
            eprintln!("The link works once and expires in 48 hours.");
            Ok(())
        }
        ["publish"] => {
            let draft = app.cms.store.draft().await?;
            let draft = draft.ok_or("the installation has no content yet")?;
            match explain(app.cms.publish(&operator, draft.revision).await)? {
                PublishOutcome::Conflict { .. } => Err("the draft changed; try again".into()),
                _ => {
                    println!("published revision {}", draft.revision.get());
                    Ok(())
                }
            }
        }
        _ => {
            let listener = TcpListener::bind(config.listen).await?;
            tracing::info!(address = %listener.local_addr()?, "server started");
            let app = Arc::new(app);
            tokio::spawn(purge_forever(app.cms.store.clone()));
            let library = Arc::clone(&app);
            tokio::spawn(async move {
                images::add_missing_thumbnails(&library.files, &library.cms.store).await;
            });
            axum::serve(listener, router(app))
                .with_graceful_shutdown(shutdown())
                .await?;
            Ok(())
        }
    }
}

/// In the terminal there is no editor to locate the problems: they are listed.
fn explain<T>(result: Result<T, inkrivet_application::Error>) -> Result<T, BoxError> {
    result.map_err(|error| match error {
        inkrivet_application::Error::Invalid(issues) => {
            format!("the document has problems: {issues:#?}").into()
        }
        error => error.into(),
    })
}

fn read(path: &Path) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|error| format!("{}: {error}", path.display()))
}

/// Lets ongoing requests finish on Ctrl+C or SIGTERM.
async fn shutdown() {
    let interrupt = async { tokio::signal::ctrl_c().await.ok() };
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut terminate = signal(SignalKind::terminate()).expect("SIGTERM can be listened to");
        tokio::select! { _ = interrupt => {}, _ = terminate.recv() => {} }
    }
    #[cfg(not(unix))]
    interrupt.await;
}
