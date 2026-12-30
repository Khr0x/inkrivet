use std::net::SocketAddr;
use std::num::NonZeroU32;
use std::path::PathBuf;

use inkrivet_storage::MediaConfig;

/// Server configuration. Without `Debug`, because it includes the service credential.
pub struct Config {
    pub listen: SocketAddr,
    pub database: PathBuf,
    pub manifest: PathBuf,
    pub site_origin: String,
    pub service_token: String,
    pub media: MediaConfig,
    /// How many releases are kept. All of them if unset.
    pub history_limit: Option<NonZeroU32>,
}

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("the variable {0} is missing")]
    Missing(&'static str),
    #[error("{name}: expected {expected}")]
    Invalid {
        name: &'static str,
        expected: &'static str,
    },
    #[error(transparent)]
    Media(#[from] inkrivet_storage::ConfigError),
}

impl Config {
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_vars(|name| std::env::var(name).ok())
    }

    /// An empty variable counts as missing.
    pub fn from_vars(vars: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let get = |name: &str| vars(name).filter(|value| !value.is_empty());
        let require = |name| get(name).ok_or(ConfigError::Missing(name));

        let listen = get("INKRIVET_LISTEN").unwrap_or_else(|| "127.0.0.1:4100".into());
        let site_origin = require("INKRIVET_SITE_ORIGIN")?;
        let authority = site_origin
            .strip_prefix("https://")
            .or_else(|| site_origin.strip_prefix("http://"));
        if !authority.is_some_and(|host| !host.is_empty() && !host.contains('/')) {
            return Err(ConfigError::Invalid {
                name: "INKRIVET_SITE_ORIGIN",
                expected: "an origin without a path or trailing slash, such as https://loma.example",
            });
        }
        let service_token = require("INKRIVET_SERVICE_TOKEN")?;
        if service_token.len() < 32 {
            return Err(ConfigError::Invalid {
                name: "INKRIVET_SERVICE_TOKEN",
                expected: "at least 32 random characters",
            });
        }
        let history_limit = get("INKRIVET_HISTORY_LIMIT").map(|value| value.parse());
        Ok(Self {
            listen: listen.parse().map_err(|_| ConfigError::Invalid {
                name: "INKRIVET_LISTEN",
                expected: "an address with a port, such as 127.0.0.1:4100",
            })?,
            database: get("INKRIVET_DB")
                .unwrap_or_else(|| "/var/lib/inkrivet/site.db".into())
                .into(),
            manifest: require("INKRIVET_MANIFEST")?.into(),
            site_origin,
            service_token,
            media: MediaConfig::from_vars(&vars)?,
            history_limit: history_limit
                .transpose()
                .map_err(|_| ConfigError::Invalid {
                    name: "INKRIVET_HISTORY_LIMIT",
                    expected: "a number of versions greater than zero, such as 100",
                })?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn error(name: &str, value: &str) -> String {
        let result = Config::from_vars(|var| {
            if var == name {
                return Some(value.into());
            }
            Some(match var {
                "INKRIVET_SITE_ORIGIN" => "https://loma.example".into(),
                "INKRIVET_SERVICE_TOKEN" => "x".repeat(32),
                "INKRIVET_MANIFEST" => "manifest.json".into(),
                _ => return None,
            })
        });
        result.err().map(|e| e.to_string()).unwrap_or_default()
    }

    #[test]
    fn reports_the_variable_without_its_value() {
        assert_eq!(error("", ""), "");
        for (name, bad) in [
            ("INKRIVET_SITE_ORIGIN", "loma.example"),
            ("INKRIVET_SITE_ORIGIN", "https://loma.example/"),
            ("INKRIVET_SERVICE_TOKEN", "short-and-secret"),
            ("INKRIVET_SERVICE_TOKEN", ""),
            ("INKRIVET_MANIFEST", ""),
            ("INKRIVET_LISTEN", "4100"),
            ("INKRIVET_HISTORY_LIMIT", "0"),
            ("INKRIVET_HISTORY_LIMIT", "all"),
        ] {
            let message = error(name, bad);
            assert!(message.contains(name), "{name}: {message}");
            assert!(!message.contains("short-and-secret"));
        }
    }
}
