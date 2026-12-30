//! The image library.

use axum::body::Body;
use axum::http::Request;
use futures_util::future::join_all;
use inkrivet_api::images;
use inkrivet_application::MediaFiles;
use inkrivet_core::MediaKey;
use inkrivet_storage::{Backend, MediaStorage};
use serde_json::{Value, json};

use crate::site::{MANIFEST, Reply, SEED, Site, cookie, document, edit};

#[tokio::test]
async fn the_panel_reads_blocks_and_images() {
    let site = Site::new().await;
    let manifest = "/_cms/api/v1/manifest";
    let assets = "/_cms/api/v1/assets";
    for path in [manifest, assets] {
        let anonymous = site.get(path, ("accept", "*/*")).await;
        anonymous.assert_error(401, "unauthenticated");
    }
    let session = cookie("editor");
    let expected: Value = serde_json::from_str(MANIFEST).unwrap();
    let reply = site.get(manifest, ("cookie", &session)).await;
    assert_eq!(reply.json(), expected);
    let text = String::from_utf8(reply.body).unwrap();
    let position = |field: &str| text.find(&format!("\"{field}\":{{")).unwrap();
    assert!(position("title") < position("align"), "keeps the order");

    site.sql(
        "INSERT INTO assets (id, name, original_key, mime, bytes, public_file, width, height, status, created_by)
         VALUES ('img_a', 'Cup', 'a', 'image/png', 1, '20.jpg', 20, 10, 'ready', 'x'),
                ('img_b', 'Old', 'b', 'image/png', 1, '20.jpg', 20, 10, 'archived', 'x')",
    )
    .await;
    let reply = site.get(assets, ("cookie", &session)).await;
    assert_eq!(
        reply.json(),
        json!({ "assets": [
            { "id": "img_a", "name": "Cup", "url": "https://cdn.example/img_a/20.jpg",
              "thumbnailUrl": "https://cdn.example/img_a/20.jpg", "width": 20, "height": 10 }
        ], "next": null })
    );
    // Archived images cannot be picked, but an old version may show them.
    let old = site
        .get(&format!("{assets}/img_b"), ("cookie", &session))
        .await;
    assert_eq!(old.json()["name"], "Old");
    let unknown = site
        .get(&format!("{assets}/img_x"), ("cookie", &session))
        .await;
    unknown.assert_error(404, "not_found");
    let anonymous = site
        .get(&format!("{assets}/img_a"), ("accept", "*/*"))
        .await;
    anonymous.assert_error(401, "unauthenticated");
}

#[tokio::test]
async fn the_library_is_read_in_parts() {
    let site = Site::new().await;
    // 125: two full parts and a remainder. All with the same date, and two archived.
    site.sql(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 127)
         INSERT INTO assets (id, name, original_key, mime, bytes, public_file, width, height, status, created_by)
         SELECT 'img_' || i, 'Photo ' || i, i, 'image/png', 1, '20.jpg', 20, 10,
                iif(i IN (60, 127), 'archived', 'ready'), 'x' FROM n",
    )
    .await;
    let session = cookie("editor");
    let mut seen = Vec::new();
    let mut sizes = Vec::new();
    let mut query = String::new();
    loop {
        let reply = site
            .get(&format!("{ASSETS}{query}"), ("cookie", &session))
            .await;
        let part = reply.json();
        let ids = part["assets"].as_array().unwrap().iter();
        let ids: Vec<_> = ids.map(|a| a["id"].as_str().unwrap().to_owned()).collect();
        sizes.push(ids.len());
        seen.extend(ids);
        let Some(next) = part["next"].as_str() else {
            break;
        };
        query = format!("?before={next}");
    }
    assert_eq!(sizes, [60, 60, 5]);
    let expected = (1..127).rev().filter(|i| *i != 60);
    assert_eq!(
        seen,
        expected.map(|i| format!("img_{i}")).collect::<Vec<_>>()
    );

    let unknown = site
        .get(&format!("{ASSETS}?before=img_x"), ("cookie", &session))
        .await;
    assert_eq!(unknown.json(), json!({ "assets": [], "next": null }));
}

const ASSETS: &str = "/_cms/api/v1/assets";

fn picture(width: u32, height: u32, format: image::ImageFormat) -> Vec<u8> {
    let mut out = std::io::Cursor::new(Vec::new());
    let picture = image::RgbImage::new(width, height);
    picture.write_to(&mut out, format).unwrap();
    out.into_inner()
}

/// What a browser sends when uploading a file in the field `field`.
fn form(field: &str, file_name: &str, bytes: &[u8]) -> Body {
    let head = format!(
        "--sep\r\nContent-Disposition: form-data; name=\"{field}\"; filename=\"{file_name}\"\r\n\
         Content-Type: image/jpeg\r\n\r\n"
    );
    [head.as_bytes(), bytes, b"\r\n--sep--\r\n"].concat().into()
}

async fn upload(site: &Site, body: Body) -> Reply {
    upload_as(site, "multipart/form-data; boundary=sep", body).await
}

async fn upload_as(site: &Site, content_type: &str, body: Body) -> Reply {
    let mut request = edit("POST", ASSETS, "editor").body(body).unwrap();
    let content_type = content_type.parse().unwrap();
    request.headers_mut().insert("content-type", content_type);
    site.send(request).await
}

#[tokio::test]
async fn an_uploaded_image_can_be_published() {
    let site = Site::new().await;
    let bytes = picture(2000, 1000, image::ImageFormat::Png);
    let reply = upload(&site, form("file", "Farm ñandú.png", &bytes)).await;
    assert_eq!(
        reply.status,
        201,
        "{}",
        String::from_utf8_lossy(&reply.body)
    );
    assert_eq!(reply.headers["cache-control"], "no-store");
    let asset = reply.json();
    let id = asset["id"].as_str().unwrap();
    assert_eq!(
        asset,
        json!({
            "id": id, "name": "Farm ñandú", "url": format!("https://cdn.example/{id}/1600.jpg"),
            "thumbnailUrl": format!("https://cdn.example/{id}/682.jpg"),
            "width": 1600, "height": 800
        })
    );
    // The ID neither reveals the file name nor can be guessed.
    assert_eq!(id.len(), "img_".len() + 20);

    // The same photo again is another image, and the newest goes first.
    let second = upload(&site, form("file", "Farm ñandú.png", &bytes))
        .await
        .json();
    assert_ne!(second["id"], asset["id"]);
    let library = site.get(ASSETS, ("cookie", &cookie("editor"))).await;
    assert_eq!(library.json()["assets"], json!([second, asset]));

    let path = format!("/_cms/media/{id}/1600.jpg");
    let public = site.get(&path, ("accept", "*/*")).await;
    assert_eq!(public.headers["content-type"], "image/jpeg");
    let small = site
        .get(&format!("/_cms/media/{id}/682.jpg"), ("accept", "*/*"))
        .await;
    assert_eq!(small.headers["content-type"], "image/jpeg");
    assert!(small.body.len() < public.body.len());
    let files = MediaStorage::open(&site.media).unwrap();
    let original = MediaKey::original(id, inkrivet_core::ImageFormat::Png).unwrap();
    assert_eq!(files.get(&original).await.unwrap().unwrap(), bytes);

    let mut doc: Value = serde_json::from_str(SEED).unwrap();
    doc["pages"][0]["blocks"][0]["props"]["imageId"] = json!(id);
    assert_eq!(site.save("editor", 1, &doc).await.status, 200);
    assert_eq!(site.publish("owner", 2).await.status, 201);
    let page = site.page(2, "/").await.json();
    assert_eq!(page["media"][id]["url"], asset["url"]);
}

#[tokio::test]
async fn older_images_get_their_thumbnail() {
    let site = Site::new().await;
    let files = MediaStorage::open(&site.media).unwrap();
    let photo = picture(1500, 1000, image::ImageFormat::Jpeg);
    for (id, bytes) in [
        ("img_old", photo.clone()),
        ("img_mini", picture(300, 200, image::ImageFormat::Jpeg)),
        ("img_broken", b"not a photo".to_vec()),
    ] {
        let key = MediaKey::public(id, "1500.jpg").unwrap();
        files.put(&key, bytes).await.unwrap();
    }
    site.sql(
        "INSERT INTO assets (id, name, original_key, mime, bytes, public_file, width, height, created_by)
         SELECT 'img_' || value, value, value, 'image/jpeg', 1, '1500.jpg', 1500, 1000, 'x'
         FROM json_each('[\"old\", \"broken\", \"lost\", \"mini\"]')",
    )
    .await;
    let thumbnail = async |id: &str| {
        let path = format!("{ASSETS}/{id}");
        let asset = site.get(&path, ("cookie", &cookie("editor"))).await.json();
        let url = asset["thumbnailUrl"].as_str().unwrap();
        url.rsplit('/').next().unwrap().to_owned()
    };
    // Until it has one, the large image.
    assert_eq!(thumbnail("img_old").await, "1500.jpg");

    // Repeating it after an interruption, with the file already stored, does not fail.
    for _ in 0..2 {
        inkrivet_api::images::add_missing_thumbnails(&files, &site.store).await;
        assert_eq!(thumbnail("img_old").await, "512.jpg");
        site.sql("UPDATE assets SET thumbnail_file = NULL WHERE id = 'img_old'")
            .await;
    }
    let key = MediaKey::public("img_old", "512.jpg").unwrap();
    let small = files.get(&key).await.unwrap().unwrap();
    assert!(small.len() < photo.len());

    // One that was already small is not revisited; failures do not stop the others.
    assert_eq!(thumbnail("img_mini").await, "1500.jpg");
    assert_eq!(thumbnail("img_broken").await, "1500.jpg");
    let mut pending = site.store.without_thumbnail().await.unwrap();
    pending.sort();
    let pending: Vec<_> = pending.iter().map(|(id, _)| id.as_str()).collect();
    assert_eq!(pending, ["img_broken", "img_lost", "img_old"]);
}

#[tokio::test]
async fn uploads_are_checked() {
    let site = Site::new().await;
    let photo = picture(20, 10, image::ImageFormat::Jpeg);
    let multipart = "multipart/form-data; boundary=sep";

    // Without a session, or from another page.
    let request = Request::post(ASSETS).header("content-type", multipart);
    let reply = site
        .send(request.body(form("file", "a.jpg", &photo)).unwrap())
        .await;
    reply.assert_error(401, "unauthenticated");
    let request = Request::post(ASSETS)
        .header("content-type", multipart)
        .header("cookie", cookie("editor"));
    let reply = site
        .send(request.body(form("file", "a.jpg", &photo)).unwrap())
        .await;
    reply.assert_error(403, "forbidden");

    // What counts is the content, not the name or the declared type.
    let svg = form("file", "a.jpg", b"<svg onload='x'/>");
    upload(&site, svg)
        .await
        .assert_error(415, "unsupported_media");
    let cut = form("file", "a.jpg", &photo[..photo.len() / 4]);
    upload(&site, cut)
        .await
        .assert_error(400, "invalid_request");

    // Right at the limit it is read in full and examined; one more byte, no.
    let limit = images::MAX_BYTES;
    let full = form("file", "a.jpg", &vec![0; limit]);
    upload(&site, full)
        .await
        .assert_error(415, "unsupported_media");
    for size in [limit + 1, 2 * limit] {
        let reply = upload(&site, form("file", "a.jpg", &vec![0; size])).await;
        reply.assert_error(413, "too_large");
    }

    let other = form("other", "a.jpg", &photo);
    upload(&site, other)
        .await
        .assert_error(400, "invalid_request");
    let half = Body::from("--sep\r\nContent-Disposition: form-data; name=\"file\"\r\n\r\nabc");
    upload(&site, half)
        .await
        .assert_error(400, "invalid_request");
    let reply = upload_as(&site, "image/jpeg", photo.into()).await;
    reply.assert_error(400, "invalid_request");

    // The draft keeps its own limit.
    let mut doc = document(19500);
    doc["pages"][0]["seo"]["title"] = json!("a".repeat(5 * 1024 * 1024));
    site.save("editor", 1, &doc)
        .await
        .assert_error(413, "too_large");

    let library = site.get(ASSETS, ("cookie", &cookie("editor"))).await;
    assert_eq!(library.json(), json!({ "assets": [], "next": null }));
    let stored = |dir: &str| match &site.media {
        Backend::Local { dir: root } => root.join(dir).exists(),
        Backend::S3 { .. } => unreachable!(),
    };
    assert!(!stored("originals"), "what is rejected leaves no files");
}

#[tokio::test]
async fn many_uploads_at_once_wait_their_turn() {
    let site = Site::new().await;
    let photo = picture(300, 200, image::ImageFormat::Jpeg);
    let replies = join_all((0..8).map(|n| {
        let body = form("file", &format!("{n}.jpg"), &photo);
        upload(&site, body)
    }))
    .await;
    assert!(replies.iter().all(|reply| reply.status == 201));
    let library = site.get(ASSETS, ("cookie", &cookie("editor"))).await;
    assert_eq!(library.json()["assets"].as_array().unwrap().len(), 8);
}
