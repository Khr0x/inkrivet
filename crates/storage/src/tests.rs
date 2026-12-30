use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use inkrivet_core::ImageFormat;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;

use super::*;

fn original() -> MediaKey {
    MediaKey::original("img_farm", ImageFormat::Jpeg).unwrap()
}

fn public() -> MediaKey {
    MediaKey::public("img_farm", "960.webp").unwrap()
}

/// What every backend must comply with.
async fn check_contract(storage: &MediaStorage) {
    assert_eq!(storage.get(&public()).await.unwrap(), None);
    storage.put(&public(), b"one".to_vec()).await.unwrap();
    assert_eq!(storage.get(&public()).await.unwrap().unwrap(), b"one");

    // Immutable: a second attempt fails and keeps the file.
    assert!(storage.put(&public(), b"two".to_vec()).await.is_err());
    assert_eq!(storage.get(&public()).await.unwrap().unwrap(), b"one");

    storage.put(&original(), b"private".to_vec()).await.unwrap();
    assert_eq!(storage.get(&original()).await.unwrap().unwrap(), b"private");
}

#[tokio::test]
async fn local() {
    let dir = tempfile::tempdir().unwrap();
    let backend = Backend::Local {
        dir: dir.path().join("new/media"),
    };
    check_contract(&MediaStorage::open(&backend).unwrap()).await;
    let file = dir.path().join("new/media/public/img_farm/960.webp");
    assert_eq!(std::fs::read(file).unwrap(), b"one");
    // Still there after a restart. `spawn` also checks that the futures are `Send`.
    let reopened = MediaStorage::open(&backend).unwrap();
    let task = tokio::spawn(async move {
        let repeated = reopened.put(&public(), b"two".to_vec()).await;
        (repeated.is_err(), reopened.get(&public()).await.unwrap())
    });
    assert_eq!(task.await.unwrap(), (true, Some(b"one".to_vec())));
}

type Headers = HashMap<String, String>;
type Objects = Arc<Mutex<HashMap<String, (Headers, Vec<u8>)>>>;

/// Minimal server with the subset of S3 in use: conditional PUT and GET.
async fn fake_s3() -> (String, Objects) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = format!("http://{}", listener.local_addr().unwrap());
    let objects = Objects::default();
    let shared = Arc::clone(&objects);
    tokio::spawn(async move {
        loop {
            let (stream, _) = listener.accept().await.unwrap();
            let objects = Arc::clone(&shared);
            tokio::spawn(async move {
                let mut stream = BufReader::new(stream);
                let mut line = String::new();
                stream.read_line(&mut line).await.unwrap();
                let mut request = line.split(' ');
                let method = request.next().unwrap().to_owned();
                let path = request.next().unwrap_or_default().to_owned();
                let mut headers = Headers::new();
                loop {
                    let mut line = String::new();
                    stream.read_line(&mut line).await.unwrap();
                    let Some((name, value)) = line.trim_end().split_once(": ") else {
                        break;
                    };
                    headers.insert(name.to_lowercase(), value.into());
                }
                let length = headers
                    .get("content-length")
                    .map_or(0, |n| n.parse().unwrap());
                let mut body = vec![0; length];
                stream.read_exact(&mut body).await.unwrap();

                let (status, body) = {
                    let mut objects = objects.lock().unwrap();
                    let exists = objects.contains_key(&path);
                    match method.as_str() {
                        "PUT" if exists && headers.contains_key("if-none-match") => {
                            ("412 Precondition Failed", vec![])
                        }
                        "PUT" => {
                            objects.insert(path, (headers, body));
                            ("200 OK", vec![])
                        }
                        "GET" if exists => ("200 OK", objects[&path].1.clone()),
                        _ => ("404 Not Found", vec![]),
                    }
                };
                let head = format!(
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nETag: \"x\"\r\n\
                     Last-Modified: Sat, 26 Dec 2026 12:00:00 GMT\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                stream.write_all(head.as_bytes()).await.unwrap();
                stream.write_all(&body).await.unwrap();
                stream.shutdown().await.unwrap();
            });
        }
    });
    (endpoint, objects)
}

#[tokio::test]
async fn s3_compatible() {
    let (endpoint, objects) = fake_s3().await;
    let builder = AmazonS3Builder::new()
        .with_access_key_id("test-key")
        .with_secret_access_key("test-secret");
    let storage = MediaStorage::s3(builder, "loma", "auto", Some(&endpoint)).unwrap();
    check_contract(&storage).await;

    let objects = objects.lock().unwrap();
    let (headers, _) = &objects["/loma/public/img_farm/960.webp"];
    assert_eq!(headers["content-type"], "image/webp");
    assert_eq!(headers["cache-control"], PUBLIC_CACHE);
    assert!(headers["authorization"].contains("Credential=test-key/"));
    assert!(headers["authorization"].contains("/auto/s3/aws4_request"));

    let (headers, _) = &objects["/loma/originals/img_farm.jpg"];
    assert_eq!(headers["content-type"], "image/jpeg");
    assert!(!headers.contains_key("cache-control"));
}

/// Against the real bucket given by the environment variables:
/// `cargo test -p inkrivet-storage -- --ignored`
#[tokio::test]
#[ignore = "needs a bucket and credentials"]
async fn configured_bucket() {
    let config = MediaConfig::from_env().unwrap();
    assert!(matches!(config.backend, Backend::S3 { .. }));
    let storage = MediaStorage::open(&config.backend).unwrap();
    let id = format!("img_test-{}", std::process::id());
    let key = MediaKey::public(&id, "1.webp").unwrap();
    storage.put(&key, b"one".to_vec()).await.unwrap();
    let repeated = storage.put(&key, b"two".to_vec()).await;
    let stored = storage.get(&key).await.unwrap();
    storage.store.delete(&Path::from(key.path())).await.unwrap();
    assert!(repeated.is_err(), "the service ignores If-None-Match");
    assert_eq!(stored.unwrap(), b"one");
}

fn config(vars: &[(&str, &str)]) -> Result<MediaConfig, ConfigError> {
    let vars: HashMap<_, _> = vars.iter().copied().collect();
    MediaConfig::from_vars(|name| vars.get(name).map(|value| value.to_string()))
}

#[test]
fn defaults_to_local_files_served_by_the_api() {
    let expected = MediaConfig {
        backend: Backend::Local {
            dir: "/var/lib/inkrivet/media".into(),
        },
        public_url: "/_cms/media".into(),
    };
    assert_eq!(config(&[]).unwrap(), expected);
    assert_eq!(config(&[("INKRIVET_MEDIA_STORAGE", "")]).unwrap(), expected);
}

#[test]
fn s3_with_a_cdn() {
    let config = config(&[
        ("INKRIVET_MEDIA_STORAGE", "s3"),
        ("INKRIVET_MEDIA_S3_BUCKET", "loma"),
        ("INKRIVET_MEDIA_S3_REGION", "us-east-1"),
        ("INKRIVET_MEDIA_PUBLIC_URL", "https://d111.cloudfront.net/"),
    ])
    .unwrap();
    assert_eq!(
        config.backend,
        Backend::S3 {
            bucket: "loma".into(),
            region: "us-east-1".into(),
            endpoint: None
        }
    );
    assert_eq!(
        public().url(&config.public_url).unwrap(),
        "https://d111.cloudfront.net/img_farm/960.webp"
    );
}

#[test]
fn a_cdn_also_works_with_local_files() {
    let config = config(&[("INKRIVET_MEDIA_PUBLIC_URL", "https://cdn.example.com")]).unwrap();
    assert!(matches!(config.backend, Backend::Local { .. }));
    assert_eq!(config.public_url, "https://cdn.example.com");
}

#[test]
fn incomplete_configuration_names_the_variable() {
    assert_eq!(
        config(&[("INKRIVET_MEDIA_STORAGE", "s3")]),
        Err(ConfigError::Missing("INKRIVET_MEDIA_S3_BUCKET"))
    );
    for (name, value) in [
        ("INKRIVET_MEDIA_STORAGE", "S3"),
        ("INKRIVET_MEDIA_PUBLIC_URL", "d111.cloudfront.net"),
    ] {
        let error = config(&[(name, value)]).unwrap_err().to_string();
        assert!(error.contains(name), "{error}");
    }
}
