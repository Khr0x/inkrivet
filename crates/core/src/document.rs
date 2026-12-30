use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// Version of the document format this core understands.
pub const SCHEMA_VERSION: u32 = 1;

/// Maximum size of the serialized document, in UTF-8 bytes.
pub const MAX_DOCUMENT_BYTES: usize = 512 * 1024;

/// Full snapshot of a site's content: the unit of publication.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Document {
    pub schema_version: u32,
    pub theme: String,
    /// How the whole site looks, among the options of the manifest. Only what was chosen:
    /// the documents from before the site offered them stay valid.
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub style: Map<String, Value>,
    /// The first one is the main one: the one texts are written in, without a prefix in its
    /// addresses. The others are those it can be translated into. Without any, it is in English.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub languages: Vec<Language>,
    pub globals: Globals,
    pub pages: Vec<Page>,
    pub redirects: Vec<Redirect>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Language {
    /// `es`: it starts its addresses.
    pub code: String,
    /// What its speakers call it.
    pub label: String,
    /// Whether visitors can see it. The main one, always.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub visible: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Globals {
    pub name: String,
    pub navigation: Vec<NavItem>,
    pub footer: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub translations: BTreeMap<String, GlobalTexts>,
}

/// What is empty shows in the main language.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GlobalTexts {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub footer: String,
}

/// To a page, by its ID and not its path, so it survives a URL change; or outside the site,
/// with an ID of its own and where it leads.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NavItem {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub href: Option<String>,
    pub label: String,
    /// The label, by language.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub translations: BTreeMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Page {
    pub id: String,
    pub path: String,
    pub layout: String,
    /// The one it is an entry of. Its first section is the block of the collection.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub collection: Option<String>,
    /// Visitors cannot see it, and it can be half done when publishing. Never the home page.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hidden: bool,
    /// Of an entry, what is empty comes from its fields.
    pub seo: Seo,
    /// Of what search engines show.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub translations: BTreeMap<String, PageTexts>,
    pub blocks: Vec<Block>,
}

/// What is empty shows in the main language.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PageTexts {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub title: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Seo {
    pub title: String,
    pub description: String,
    pub index: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Block {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub version: u32,
    pub visible: bool,
    /// Its shape is defined by the manifest and checked in [`crate::validate`].
    pub props: Map<String, Value>,
}

/// 301 redirect. The target is a page, so it cannot form loops or go stale when that
/// page changes its path.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Redirect {
    pub from: String,
    pub page_id: String,
}

#[derive(Debug, thiserror::Error)]
pub enum EncodeError {
    #[error("the document takes {bytes} bytes and the maximum is {MAX_DOCUMENT_BYTES}")]
    TooLarge { bytes: usize },
    #[error("the section is too large to be saved")]
    BlockTooLarge,
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

/// Much more than any section has. They are read all at once.
const MAX_BLOCK_BYTES: usize = 128 * 1024;

/// For a section kept on its own, outside a document.
impl Block {
    pub fn from_json(json: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(json)
    }

    pub fn to_json(&self) -> Result<String, EncodeError> {
        let json = serde_json::to_string(self)?;
        if json.len() > MAX_BLOCK_BYTES {
            return Err(EncodeError::BlockTooLarge);
        }
        Ok(json)
    }
}

impl Document {
    pub fn from_json(json: &str) -> Result<Self, serde_json::Error> {
        serde_json::from_str(json)
    }

    /// Serializes for storage and applies the size limit to the result.
    pub fn to_json(&self) -> Result<String, EncodeError> {
        let json = serde_json::to_string(self)?;
        if json.len() > MAX_DOCUMENT_BYTES {
            return Err(EncodeError::TooLarge { bytes: json.len() });
        }
        Ok(json)
    }
}
