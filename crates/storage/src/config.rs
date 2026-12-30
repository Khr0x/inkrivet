use std::path::PathBuf;

const DEFAULT_DIR: &str = "/var/lib/inkrivet/media";
const DEFAULT_PUBLIC_URL: &str = "/_cms/media";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MediaConfig {
    pub backend: Backend,
    /// Base of public URLs, without a trailing slash. See [`inkrivet_core::MediaKey::url`].
    pub public_url: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Backend {
    Local {
        dir: PathBuf,
    },
    /// `endpoint` is only used with compatible services: R2, MinIO, Spaces, B2.
    S3 {
        bucket: String,
        region: String,
        endpoint: Option<String>,
    },
}

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub enum ConfigError {
    #[error("the variable {0} is missing")]
    Missing(&'static str),
    #[error("{name} does not accept the value {value:?}; expected {expected}")]
    Invalid {
        name: &'static str,
        value: String,
        expected: &'static str,
    },
}

impl MediaConfig {
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_vars(|name| std::env::var(name).ok())
    }

    /// An empty variable counts as missing.
    pub fn from_vars(get: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let get = |name: &str| get(name).filter(|value| !value.is_empty());
        let require = |name| get(name).ok_or(ConfigError::Missing(name));

        let storage = "INKRIVET_MEDIA_STORAGE";
        let backend = match get(storage).as_deref() {
            None | Some("local") => Backend::Local {
                dir: get("INKRIVET_MEDIA_DIR")
                    .unwrap_or_else(|| DEFAULT_DIR.into())
                    .into(),
            },
            Some("s3") => Backend::S3 {
                bucket: require("INKRIVET_MEDIA_S3_BUCKET")?,
                region: require("INKRIVET_MEDIA_S3_REGION")?,
                endpoint: get("INKRIVET_MEDIA_S3_ENDPOINT")
                    .map(|url| http_url("INKRIVET_MEDIA_S3_ENDPOINT", url))
                    .transpose()?,
            },
            Some(other) => {
                return Err(ConfigError::Invalid {
                    name: storage,
                    value: other.into(),
                    expected: "local or s3",
                });
            }
        };

        let public_url = match get("INKRIVET_MEDIA_PUBLIC_URL") {
            None => DEFAULT_PUBLIC_URL.into(),
            Some(url) => http_url("INKRIVET_MEDIA_PUBLIC_URL", url)?,
        };
        Ok(Self {
            backend,
            public_url,
        })
    }
}

fn http_url(name: &'static str, value: String) -> Result<String, ConfigError> {
    if value.starts_with("https://") || value.starts_with("http://") {
        Ok(value.trim_end_matches('/').into())
    } else {
        Err(ConfigError::Invalid {
            name,
            value,
            expected: "an http(s) URL",
        })
    }
}
