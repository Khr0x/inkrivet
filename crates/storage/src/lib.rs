//! Media files on disk or in S3 and compatible services.
//!
//! Where they are stored and which URL serves them are independent decisions: the public
//! URL can be the API itself or a CDN such as CloudFront, with any backend.

mod config;
#[cfg(test)]
mod tests;

use std::time::Duration;

use inkrivet_application::{MediaFiles, StoreError};
use inkrivet_core::MediaKey;
use object_store::aws::AmazonS3Builder;
use object_store::local::LocalFileSystem;
use object_store::path::Path;
use object_store::{
    Attribute, Attributes, Error, ObjectStore, ObjectStoreExt, PutMode, PutOptions, RetryConfig,
};

pub use config::{Backend, ConfigError, MediaConfig};

/// Public files never change under the same URL.
pub const PUBLIC_CACHE: &str = "public, max-age=31536000, immutable";

pub struct MediaStorage {
    store: Box<dyn ObjectStore>,
    /// S3 stores type and caching with the object; the disk does not, and the API sets them
    /// when serving.
    keeps_headers: bool,
}

impl MediaStorage {
    /// On S3 the credentials come from the standard `AWS_*` variables or, if missing, from
    /// the role of the machine or container.
    pub fn open(backend: &Backend) -> Result<Self, StoreError> {
        match backend {
            Backend::Local { dir } => {
                std::fs::create_dir_all(dir)?;
                Ok(Self {
                    store: Box::new(LocalFileSystem::new_with_prefix(dir)?.with_fsync(true)),
                    keeps_headers: false,
                })
            }
            Backend::S3 {
                bucket,
                region,
                endpoint,
            } => Self::s3(
                AmazonS3Builder::from_env(),
                bucket,
                region,
                endpoint.as_deref(),
            ),
        }
    }

    fn s3(
        builder: AmazonS3Builder,
        bucket: &str,
        region: &str,
        endpoint: Option<&str>,
    ) -> Result<Self, StoreError> {
        let mut builder = builder
            .with_bucket_name(bucket)
            .with_region(region)
            // By default it retries for up to three minutes, with a person waiting.
            .with_retry(RetryConfig {
                max_retries: 3,
                retry_timeout: Duration::from_secs(15),
                ..Default::default()
            });
        if let Some(endpoint) = endpoint {
            builder = builder
                .with_endpoint(endpoint)
                .with_allow_http(endpoint.starts_with("http://"));
        }
        Ok(Self {
            store: Box::new(builder.build()?),
            keeps_headers: true,
        })
    }
}

impl MediaFiles for MediaStorage {
    async fn put(&self, key: &MediaKey, bytes: Vec<u8>) -> Result<(), StoreError> {
        let mut options = PutOptions::from(PutMode::Create);
        if self.keeps_headers {
            let mut headers = Attributes::new();
            headers.insert(Attribute::ContentType, key.format().mime().into());
            if key.is_public() {
                headers.insert(Attribute::CacheControl, PUBLIC_CACHE.into());
            }
            options.attributes = headers;
        }
        self.store
            .put_opts(&Path::from(key.path()), bytes.into(), options)
            .await?;
        Ok(())
    }

    async fn get(&self, key: &MediaKey) -> Result<Option<Vec<u8>>, StoreError> {
        match self.store.get(&Path::from(key.path())).await {
            Ok(file) => Ok(Some(file.bytes().await?.into())),
            Err(Error::NotFound { .. }) => Ok(None),
            Err(error) => Err(error.into()),
        }
    }
}
