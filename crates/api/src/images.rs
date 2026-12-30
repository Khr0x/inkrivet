//! Image checks and their public derivatives.

use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, ImageDecoder, ImageEncoder, ImageReader};
use inkrivet_application::{Asset, MediaFiles, PublicMedia, StoreError};
use inkrivet_core::{ImageFormat, MediaKey};
use inkrivet_sqlite::SqliteStore;
use tokio::sync::Semaphore;

pub const MAX_BYTES: usize = 10 * 1024 * 1024;
const MAX_PIXELS: u64 = 40_000_000;
const PUBLIC_WIDTH: u32 = 1600;
/// What the thumbnail covers: one cell of the library on a high-density screen,
/// including a phone's.
const THUMBNAIL: (u32, u32) = (512, 341);
const MAX_NAME: usize = 100;

/// Uncompressed, a large photo takes over 100 MB: they are prepared one at a time.
static PREPARING: Semaphore = Semaphore::const_new(1);

#[derive(Debug, thiserror::Error)]
pub enum ImageError {
    #[error("the ID must look like img_name")]
    InvalidId,
    #[error("only JPEG, PNG and WebP are supported")]
    Unsupported,
    #[error("the image is over 10 MB or 40 megapixels")]
    TooLarge,
    #[error("the image is damaged: {0}")]
    Damaged(#[from] image::ImageError),
}

/// Files ready to be stored and the row that describes them.
pub struct NewImage {
    pub asset: Asset,
    pub original: (MediaKey, Vec<u8>),
    pub public: (MediaKey, Vec<u8>),
    /// `None` if the public one is already small.
    pub thumbnail: Option<(MediaKey, Vec<u8>)>,
}

/// The format comes from the content, not the name. Derivatives are encoded again, so they
/// do not keep the original's metadata, which may include the location.
pub fn prepare(id: &str, name: &str, bytes: Vec<u8>) -> Result<NewImage, ImageError> {
    if bytes.len() > MAX_BYTES {
        return Err(ImageError::TooLarge);
    }
    let reader = ImageReader::new(Cursor::new(&bytes)).with_guessed_format();
    let reader = reader.map_err(image::ImageError::from)?;
    let format = match reader.format() {
        Some(image::ImageFormat::Jpeg) => ImageFormat::Jpeg,
        Some(image::ImageFormat::Png) => ImageFormat::Png,
        Some(image::ImageFormat::WebP) => ImageFormat::Webp,
        _ => return Err(ImageError::Unsupported),
    };
    let original = MediaKey::original(id, format).ok_or(ImageError::InvalidId)?;

    let mut decoder = reader.into_decoder()?;
    let (width, height) = decoder.dimensions();
    if u64::from(width) * u64::from(height) > MAX_PIXELS {
        return Err(ImageError::TooLarge);
    }
    let orientation = decoder.orientation()?;
    let color_profile = decoder.icc_profile()?;
    let mut picture = DynamicImage::from_decoder(decoder)?;
    picture.apply_orientation(orientation);
    if picture.width() > PUBLIC_WIDTH {
        picture = picture.resize(PUBLIC_WIDTH, u32::MAX, FilterType::Lanczos3);
    }

    let thumbnail = thumbnail(id, &picture, color_profile.clone())?;
    let (file, encoded) = encode(&picture, color_profile, 82)?;
    let public = MediaKey::public(id, &file).ok_or(ImageError::InvalidId)?;
    let (thumbnail_file, thumbnail) = match thumbnail {
        Some((file, key, bytes)) => (file, Some((key, bytes))),
        None => (file.clone(), None),
    };
    Ok(NewImage {
        asset: Asset {
            name: name.into(),
            original_key: original.path().into(),
            mime: format.mime(),
            bytes: bytes.len() as u64,
            public: PublicMedia {
                id: id.into(),
                file,
                width: picture.width(),
                height: picture.height(),
            },
            thumbnail_file,
        },
        original: (original, bytes),
        public: (public, encoded),
        thumbnail,
    })
}

type Thumbnail = (String, MediaKey, Vec<u8>);

/// The thumbnail, uncropped: whoever shows it does the cropping. `None` if it would not be
/// smaller. Its width is never the public one's, so their names do not collide.
fn thumbnail(
    id: &str,
    picture: &DynamicImage,
    color_profile: Option<Vec<u8>>,
) -> Result<Option<Thumbnail>, ImageError> {
    let (width, height) = (f64::from(picture.width()), f64::from(picture.height()));
    let scale = (f64::from(THUMBNAIL.0) / width).max(f64::from(THUMBNAIL.1) / height);
    let small = |side: f64| (side * scale).round() as u32;
    if small(width) >= picture.width() {
        return Ok(None);
    }
    // At least one pixel: an image can be very elongated.
    let (width, height) = (small(width).max(1), small(height).max(1));
    let picture = picture.resize_exact(width, height, FilterType::Lanczos3);
    let (file, bytes) = encode(&picture, color_profile, 75)?;
    let key = MediaKey::public(id, &file).ok_or(ImageError::InvalidId)?;
    Ok(Some((file, key, bytes)))
}

/// The file, named after its width, and its content. PNG only if there is transparency:
/// for photos it weighs much more.
fn encode(
    picture: &DynamicImage,
    color_profile: Option<Vec<u8>>,
    quality: u8,
) -> Result<(String, Vec<u8>), image::ImageError> {
    fn write(
        mut encoder: impl ImageEncoder,
        picture: &DynamicImage,
        color_profile: Option<Vec<u8>>,
    ) -> Result<(), image::ImageError> {
        if let Some(profile) = color_profile {
            // Without the profile, wide-gamut photos would look dull.
            encoder.set_icc_profile(profile).ok();
        }
        picture.write_with_encoder(encoder)
    }

    let width = picture.width();
    let mut out = Vec::new();
    if picture.color().has_alpha() {
        let picture = DynamicImage::from(picture.to_rgba8());
        write(PngEncoder::new(&mut out), &picture, color_profile)?;
        Ok((format!("{width}.png"), out))
    } else {
        let picture = DynamicImage::from(picture.to_rgb8());
        write(
            JpegEncoder::new_with_quality(&mut out, quality),
            &picture,
            color_profile,
        )?;
        Ok((format!("{width}.jpg"), out))
    }
}

/// [`prepare`] off the threads that serve requests. Whoever uploads an image does not
/// choose its ID, which is part of a public address.
pub async fn prepare_upload(
    file_name: &str,
    bytes: Vec<u8>,
) -> Result<Result<NewImage, ImageError>, StoreError> {
    let id = format!("img_{}", &crate::login::random_token()?[..20]);
    let name = display_name(file_name);
    let turn = PREPARING.acquire().await?;
    let prepared = tokio::task::spawn_blocking(move || {
        // Stays here even if the request is cancelled: the work still takes up memory.
        let _turn = turn;
        prepare(&id, &name, bytes)
    });
    Ok(prepared.await?)
}

/// `C:\photos\Farm at dawn.JPG` is "Farm at dawn".
fn display_name(file_name: &str) -> String {
    let name = file_name.rsplit(['/', '\\']).next().unwrap_or_default();
    let name = match name.rsplit_once('.') {
        Some((stem, _)) if !stem.is_empty() => stem,
        _ => name,
    };
    let name: String = name.chars().filter(|c| !c.is_control()).collect();
    let name: String = name.trim().chars().take(MAX_NAME).collect();
    if name.is_empty() {
        "image".into()
    } else {
        name
    }
}

/// Stores the files and then the row: if something fails, the media item never exists.
pub async fn store(
    image: NewImage,
    files: &impl MediaFiles,
    assets: &SqliteStore,
    actor: &str,
) -> Result<(), StoreError> {
    let NewImage {
        asset,
        original,
        public,
        thumbnail,
    } = image;
    files.put(&original.0, original.1).await?;
    files.put(&public.0, public.1).await?;
    if let Some((key, bytes)) = thumbnail {
        files.put(&key, bytes).await?;
    }
    assets.insert_asset(&asset, actor).await
}

/// Creates the thumbnail of images added before thumbnails existed. If one fails the large
/// image is still shown, and it is tried again on the next start.
pub async fn add_missing_thumbnails(files: &impl MediaFiles, assets: &SqliteStore) {
    let pending = match assets.without_thumbnail().await {
        Ok(pending) => pending,
        Err(error) => return tracing::error!(%error, "could not look up missing thumbnails"),
    };
    let total = pending.len();
    let mut added = 0;
    for (id, file) in pending {
        match add_thumbnail(files, assets, &id, file).await {
            Ok(()) => added += 1,
            Err(error) => tracing::warn!(%id, %error, "could not create the thumbnail"),
        }
    }
    if total > 0 {
        tracing::info!(added, total, "thumbnails of earlier images");
    }
}

/// Starts from the public copy, which is already rotated, has no metadata and is lighter.
async fn add_thumbnail(
    files: &impl MediaFiles,
    assets: &SqliteStore,
    id: &str,
    public_file: String,
) -> Result<(), StoreError> {
    let key = MediaKey::public(id, &public_file).ok_or("its file is not valid")?;
    let bytes = files.get(&key).await?.ok_or("its file is missing")?;
    let turn = PREPARING.acquire().await?;
    let owner = id.to_owned();
    let made = tokio::task::spawn_blocking(move || {
        let _turn = turn;
        let reader = ImageReader::new(Cursor::new(&bytes)).with_guessed_format();
        let mut decoder = reader.map_err(image::ImageError::from)?.into_decoder()?;
        let color_profile = decoder.icc_profile()?;
        thumbnail(&owner, &DynamicImage::from_decoder(decoder)?, color_profile)
    });
    let file = match made.await?? {
        Some((file, key, bytes)) => {
            // Already there if the server stopped before registering it.
            if files.get(&key).await?.is_none() {
                files.put(&key, bytes).await?;
            }
            file
        }
        None => public_file,
    };
    assets.set_thumbnail(id, &file).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage, RgbaImage};

    fn encoded(picture: impl Into<DynamicImage>, format: image::ImageFormat) -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        picture.into().write_to(&mut out, format).unwrap();
        out.into_inner()
    }

    #[test]
    fn public_copy_is_resized_and_loses_metadata() {
        // JPEG with an EXIF block: rotate 90° and a text that must not be published.
        let photo = encoded(RgbImage::new(2000, 1000), image::ImageFormat::Jpeg);
        let mut exif =
            b"Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0\x06\0\0\0\0\0\0".to_vec();
        exif.extend(b"MY_PLACE!");
        let mut bytes = photo[..2].to_vec();
        bytes.extend([0xff, 0xe1]);
        bytes.extend((exif.len() as u16 + 2).to_be_bytes());
        bytes.extend(&exif);
        bytes.extend(&photo[2..]);

        let image = prepare("img_farm", "farm", bytes.clone()).unwrap();
        assert_eq!(image.original.0.path(), "originals/img_farm.jpg");
        assert_eq!(image.original.1, bytes, "the original is kept intact");
        let public = &image.asset.public;
        // Once rotated it is 1000 wide, so it is not reduced.
        assert_eq!((public.width, public.height), (1000, 2000));
        assert_eq!(public.file, "1000.jpg");
        let copy = &image.public.1;
        assert!(!copy.windows(9).any(|w| w == b"MY_PLACE!"));
        let (key, small) = image.thumbnail.unwrap();
        assert_eq!(key.path(), "public/img_farm/512.jpg");
        assert_eq!(image.asset.thumbnail_file, "512.jpg");
        assert!(!small.windows(9).any(|w| w == b"MY_PLACE!"));

        let wide = encoded(RgbImage::new(2000, 1000), image::ImageFormat::WebP);
        let public = prepare("img_farm", "farm", wide).unwrap().asset.public;
        assert_eq!((public.width, public.height), (1600, 800));
        assert_eq!(public.file, "1600.jpg");
    }

    #[test]
    fn the_thumbnail_covers_its_box_without_enlarging() {
        for (size, thumbnail) in [
            ((1500, 1000), Some((512, 341))),
            // Portrait and panorama: the short side fills the cell.
            ((1000, 2000), Some((512, 1024))),
            ((1600, 400), Some((1364, 341))),
            // Small, or so elongated that reducing them would leave them blurry.
            ((512, 900), None),
            ((1600, 300), None),
            ((1, 1), None),
        ] {
            let picture = encoded(RgbImage::new(size.0, size.1), image::ImageFormat::Png);
            let image = prepare("img_farm", "farm", picture).unwrap();
            let asset = image.asset;
            let made = image.thumbnail.map(|(key, bytes)| {
                assert!(key.path().ends_with(&asset.thumbnail_file));
                assert_ne!(asset.thumbnail_file, asset.public.file);
                let small = image::load_from_memory(&bytes).unwrap();
                (small.width(), small.height())
            });
            assert_eq!(made, thumbnail, "{size:?}");
            if made.is_none() {
                assert_eq!(asset.thumbnail_file, asset.public.file);
            }
        }
    }

    #[test]
    fn transparency_is_kept() {
        let logo = encoded(RgbaImage::new(900, 900), image::ImageFormat::Png);
        let large = prepare("img_logo", "logo", logo).unwrap();
        assert_eq!(large.asset.thumbnail_file, "512.png");
        let logo = encoded(RgbaImage::new(10, 10), image::ImageFormat::Png);
        assert_eq!(
            prepare("img_logo", "farm", logo).unwrap().asset.public.file,
            "10.png"
        );
    }

    #[test]
    fn the_name_comes_from_the_file() {
        for (file, name) in [
            ("Farm at dawn.JPG", "Farm at dawn"),
            ("C:\\photos\\café 1.2.png", "café 1.2"),
            ("../../etc/passwd", "passwd"),
            (".jpg", ".jpg"),
            ("a\u{0}\nb.webp", "ab"),
            ("  .png", "image"),
            ("", "image"),
        ] {
            assert_eq!(display_name(file), name, "{file:?}");
        }
        assert_eq!(display_name(&"ñ".repeat(500)).chars().count(), MAX_NAME);
    }

    #[test]
    fn rejects_other_content() {
        let small = || {
            encoded(
                RgbImage::from_pixel(2, 2, Rgb([9; 3])),
                image::ImageFormat::Png,
            )
        };
        let error = |id: &str, bytes| prepare(id, "farm", bytes).err().unwrap();
        assert!(matches!(error("farm", small()), ImageError::InvalidId));
        assert!(matches!(
            error("img_a", b"<svg onload='x'/>".to_vec()),
            ImageError::Unsupported
        ));
        assert!(matches!(
            error("img_a", vec![0; MAX_BYTES + 1]),
            ImageError::TooLarge
        ));
        let mut cut = small();
        cut.truncate(40);
        assert!(matches!(error("img_a", cut), ImageError::Damaged(_)));
        // Huge dimensions in a tiny file: rejected without decompressing it.
        let mut bomb = small();
        bomb[16..24].copy_from_slice(&[0, 0, 0x40, 0, 0, 0, 0x40, 0]);
        let crc = crc32(&bomb[12..29]);
        bomb[29..33].copy_from_slice(&crc.to_be_bytes());
        assert!(matches!(error("img_a", bomb), ImageError::TooLarge));
    }

    fn crc32(bytes: &[u8]) -> u32 {
        !bytes.iter().fold(!0, |crc, byte| {
            (0..8).fold(crc ^ u32::from(*byte), |crc, _| {
                (crc >> 1) ^ (0xedb8_8320 & (crc & 1).wrapping_neg())
            })
        })
    }
}
