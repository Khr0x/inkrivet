use crate::syntax::{is_id, is_slug};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImageFormat {
    Jpeg,
    Png,
    Webp,
}

impl ImageFormat {
    pub fn mime(self) -> &'static str {
        match self {
            Self::Jpeg => "image/jpeg",
            Self::Png => "image/png",
            Self::Webp => "image/webp",
        }
    }

    fn extension(self) -> &'static str {
        match self {
            Self::Jpeg => "jpg",
            Self::Png => "png",
            Self::Webp => "webp",
        }
    }

    fn from_extension(extension: &str) -> Option<Self> {
        [Self::Jpeg, Self::Png, Self::Webp]
            .into_iter()
            .find(|format| format.extension() == extension)
    }
}

/// Storage key of a file. It is the same on disk, S3 or R2, so switching providers is a
/// matter of copying the files.
///
/// Only built from validated parts: it cannot leave its folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MediaKey {
    path: String,
    format: ImageFormat,
}

const PUBLIC: &str = "public/";

impl MediaKey {
    /// File exactly as uploaded. Never served to visitors.
    pub fn original(asset_id: &str, format: ImageFormat) -> Option<Self> {
        is_id(asset_id, "img_").then(|| Self {
            path: format!("originals/{asset_id}.{}", format.extension()),
            format,
        })
    }

    /// Public derivative. `file` is the last part of its URL, such as `960.webp`.
    pub fn public(asset_id: &str, file: &str) -> Option<Self> {
        let (name, extension) = file.split_once('.')?;
        let format = ImageFormat::from_extension(extension)?;
        (is_id(asset_id, "img_") && is_slug(name)).then(|| Self {
            path: format!("{PUBLIC}{asset_id}/{file}"),
            format,
        })
    }

    pub fn path(&self) -> &str {
        &self.path
    }

    pub fn format(&self) -> ImageFormat {
        self.format
    }

    pub fn is_public(&self) -> bool {
        self.path.starts_with(PUBLIC)
    }

    /// URL for visitors, or `None` if the file is private. `base` has no trailing slash:
    /// `/_cms/media` when the API serves it, or the CDN origin.
    pub fn url(&self, base: &str) -> Option<String> {
        let path = self.path.strip_prefix(PUBLIC)?;
        Some(format!("{base}/{path}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_and_urls() {
        let original = MediaKey::original("img_farm", ImageFormat::Jpeg).unwrap();
        assert_eq!(original.path(), "originals/img_farm.jpg");
        assert_eq!(original.url("/_cms/media"), None);

        let public = MediaKey::public("img_farm", "960.webp").unwrap();
        assert_eq!(public.path(), "public/img_farm/960.webp");
        assert_eq!(public.format().mime(), "image/webp");
        assert_eq!(
            public.url("https://media.example.com").unwrap(),
            "https://media.example.com/img_farm/960.webp"
        );
    }

    #[test]
    fn rejects_names_that_could_escape_or_execute() {
        assert_eq!(MediaKey::original("../site", ImageFormat::Png), None);
        for (asset, file) in [
            ("img_..", "960.webp"),
            ("img_a/b", "960.webp"),
            ("farm", "960.webp"),
            ("img_farm", "../x.webp"),
            ("img_farm", "a/b.webp"),
            ("img_farm", "%2e%2e.webp"),
            ("img_farm", ".webp"),
            ("img_farm", "960"),
            ("img_farm", "960.svg"),
            ("img_farm", "960.html.webp"),
        ] {
            assert_eq!(MediaKey::public(asset, file), None, "{asset}/{file}");
        }
    }
}
