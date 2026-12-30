use serde::{Deserialize, Deserializer};

/// Text with format, as the section stores it. Without any, it is stored as a plain string.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Formatted<'a> {
    #[serde(default, deserialize_with = "present")]
    pub level: Option<u8>,
    #[serde(borrow)]
    pub runs: Vec<Run<'a>>,
}

/// A stretch of text that looks the same from start to end.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Run<'a> {
    pub text: &'a str,
    /// Only the web uses it; here it is just checked to be what it should.
    #[serde(default, rename = "bold")]
    pub _bold: bool,
    #[serde(default, rename = "italic")]
    pub _italic: bool,
    #[serde(default, rename = "underline")]
    pub _underline: bool,
    #[serde(default, rename = "strike")]
    pub _strike: bool,
    #[serde(default, borrow, deserialize_with = "present")]
    pub color: Option<&'a str>,
    #[serde(default, borrow, deserialize_with = "present")]
    pub link: Option<&'a str>,
}

/// Missing is fine, but `null` is not: the SDK does not accept it either.
fn present<'de, D: Deserializer<'de>, T: Deserialize<'de>>(from: D) -> Result<Option<T>, D::Error> {
    T::deserialize(from).map(Some)
}
