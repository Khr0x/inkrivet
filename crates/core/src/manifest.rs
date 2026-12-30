use std::collections::HashSet;

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

use crate::{QuestionKind, SCHEMA_VERSION};

/// Blocks installed on the site. It is the authority when validating: it ships with the
/// deployment and never comes from the browser.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    pub manifest_id: String,
    pub schema_version: u32,
    pub themes: Vec<String>,
    /// How the whole site looks: only [`Rule::Select`] with `style`.
    #[serde(default, skip_serializing_if = "IndexMap::is_empty")]
    pub style: IndexMap<String, FieldDef>,
    pub layouts: Vec<String>,
    pub blocks: Vec<BlockDef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub collections: Vec<Collection>,
}

/// Pages of the same kind, such as the posts of a blog.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Collection {
    pub name: String,
    /// What Studio calls all of them.
    pub label: String,
    /// What it calls one of them.
    pub item: String,
    /// Where Studio puts the new ones.
    pub path: String,
    /// The type of their first section. Only they can have it.
    pub block: String,
    /// Fields of that section: its name, what search engines show, and the date they are
    /// sorted by. Without a date, they are in the order of the document.
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<CollectionStart>,
}

/// The section a new entry brings below. Only Studio uses it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CollectionStart {
    pub block: String,
    pub pieces: Vec<String>,
    pub props: IndexMap<String, String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BlockDef {
    #[serde(rename = "type")]
    pub kind: String,
    pub version: u32,
    /// Name shown in Studio.
    pub label: String,
    /// In the order Studio shows them.
    pub fields: IndexMap<String, FieldDef>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FieldDef {
    /// Name shown in Studio.
    pub label: String,
    /// Requires a non-empty value when publishing. One that is not required may be missing: a
    /// site can add it to blocks already in use.
    #[serde(default)]
    pub required: bool,
    pub rule: Rule,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Rule {
    /// `max_length` counts Unicode characters, like Zod: a simple emoji is one.
    Text {
        max_length: usize,
        #[serde(default)]
        trim: bool,
        /// Without it, the text is plain.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        format: Option<TextFormat>,
    },
    Integer {
        min: i64,
        max: i64,
        /// How the editor presents it: with 2, `19500` is shown and typed as 195.00.
        #[serde(default, skip_serializing_if = "is_zero")]
        decimals: u8,
    },
    Select {
        options: Vec<SelectOption>,
        /// How the section looks. Without a value it is the first option, so a site can
        /// add it to blocks already in use.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        style: bool,
    },
    /// Internal path (`/tastings`), an anchor on the same page (`#coffees`), or outside the
    /// site: a web address, an email or a phone.
    Link,
    /// Name of the anchor the block renders, without `#`.
    Anchor,
    /// ID of a media item in the library.
    Media,
    /// Canonical address of a video on YouTube or Vimeo.
    Video,
    /// A day: `2026-03-31`.
    Date,
    /// The entries of a collection. The section stores how many it shows, or nothing for all.
    Entries { collection: String },
    List {
        max_items: usize,
        fields: IndexMap<String, FieldDef>,
    },
    /// What visitors are asked. A block with this field is a form.
    Questions {
        max_items: usize,
        /// The ones a new section starts with. Only Studio uses them.
        start: Vec<StartQuestion>,
    },
    /// Columns whose content is put together in Studio.
    Columns {
        max_items: usize,
        /// What can go inside, in the order Studio offers it.
        pieces: Vec<PieceDef>,
    },
}

/// Something that goes inside a column, such as a text or a button.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PieceDef {
    #[serde(rename = "type")]
    pub kind: String,
    /// Name shown in Studio.
    pub label: String,
    pub fields: IndexMap<String, FieldDef>,
}

/// The text accepts bold, italics, underline, strikethrough and links.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TextFormat {
    /// Heading levels it can have. The first one is what the component uses by default.
    pub levels: Vec<u8>,
    /// Those some of its words can have. The site says what they look like.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub colors: Vec<SelectOption>,
}

/// A question that has no identity yet.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StartQuestion {
    pub kind: QuestionKind,
    pub label: String,
    pub required: bool,
    pub options: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SelectOption {
    pub value: String,
    /// Name shown in Studio.
    pub label: String,
    /// A sample of what it paints. Only Studio uses it.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub colors: Vec<String>,
}

fn is_zero(value: &u8) -> bool {
    *value == 0
}

#[derive(Debug, thiserror::Error)]
pub enum ManifestError {
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error("the manifest uses schemaVersion {0} and this core supports {SCHEMA_VERSION}")]
    UnsupportedSchema(u32),
    #[error("block {kind}@{version} is repeated in the manifest")]
    DuplicateBlock { kind: String, version: u32 },
}

impl Manifest {
    pub fn from_json(json: &str) -> Result<Self, ManifestError> {
        let manifest: Self = serde_json::from_str(json)?;
        if manifest.schema_version != SCHEMA_VERSION {
            return Err(ManifestError::UnsupportedSchema(manifest.schema_version));
        }
        let mut seen = HashSet::new();
        for block in &manifest.blocks {
            if !seen.insert((&block.kind, block.version)) {
                return Err(ManifestError::DuplicateBlock {
                    kind: block.kind.clone(),
                    version: block.version,
                });
            }
        }
        Ok(manifest)
    }

    pub fn collection(&self, name: &str) -> Option<&Collection> {
        self.collections.iter().find(|known| known.name == name)
    }

    pub fn block(&self, kind: &str, version: u32) -> Option<&BlockDef> {
        self.blocks
            .iter()
            .find(|block| block.kind == kind && block.version == version)
    }
}
