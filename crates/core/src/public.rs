//! What the renderer receives: visible content only.

use std::collections::{BTreeMap, BTreeSet};

use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::collection::{fill_listings, plain};
use crate::language::{localize, path_in, split_path};
use crate::syntax::js_trim;
use crate::{BlockDef, Document, FieldDef, Manifest, Page, Rule, Seo};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublicPage {
    pub language: String,
    /// The same page in each language, the main one first. Empty if there is only one.
    pub languages: Vec<PublicLanguage>,
    /// Path of the home page in this language.
    pub home: String,
    pub theme: String,
    /// Only what was chosen: the web knows what goes in place of the rest.
    pub style: Map<String, Value>,
    pub name: String,
    pub footer: String,
    pub navigation: Vec<PublicLink>,
    pub path: String,
    pub layout: String,
    pub seo: Seo,
    pub blocks: Vec<PublicBlock>,
    /// Media used by the blocks, by ID.
    pub media: BTreeMap<String, PublicImage>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublicLink {
    pub label: String,
    pub href: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublicLanguage {
    pub code: String,
    /// What its speakers call it.
    pub label: String,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublicBlock {
    /// Identifies the section in the preview. In public HTML only a form's ID is written,
    /// as the address it is sent to.
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub version: u32,
    pub props: Map<String, Value>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublicImage {
    pub url: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Resolution {
    /// With `media` empty: URLs depend on the installation.
    Page(Box<PublicPage>),
    /// Current path of the target page.
    Redirect(String),
    NotFound,
}

pub fn resolve(document: &Document, path: &str, manifest: &Manifest) -> Resolution {
    let (language, path) = split_path(document, path);
    if let Some(page) = document
        .pages
        .iter()
        .find(|page| page.path == path && !page.hidden)
    {
        return Resolution::Page(Box::new(public_page(document, page, manifest, language)));
    }
    let redirect = document.redirects.iter().find(|r| r.from == path);
    match redirect.and_then(|r| path_of(document, &r.page_id)) {
        Some(target) => Resolution::Redirect(path_in(target, language)),
        None => Resolution::NotFound,
    }
}

/// Of one that visitors can see.
pub(crate) fn path_of<'a>(document: &'a Document, id: &str) -> Option<&'a str> {
    let mut pages = document.pages.iter();
    let page = pages.find(|page| page.id == id && !page.hidden);
    page.map(|page| page.path.as_str())
}

/// A page with the data shared by the whole site, in its main language or in another one of
/// its own. `media` is left empty.
pub fn public_page(
    document: &Document,
    page: &Page,
    manifest: &Manifest,
    language: Option<&str>,
) -> PublicPage {
    let globals = &document.globals;
    let blocks = page.blocks.iter().filter(|block| block.visible);
    let texts = language.and_then(|code| page.translations.get(code));
    let shared = language.and_then(|code| globals.translations.get(code));
    let seo = seo_of(page, manifest, language);
    PublicPage {
        language: language.unwrap_or(document.main_language()).into(),
        languages: alternatives(document, page),
        home: path_in("/", language),
        theme: document.theme.clone(),
        style: document.style.clone(),
        name: globals.name.clone(),
        footer: or(shared.map(|texts| &texts.footer), &globals.footer),
        navigation: globals
            .navigation
            .iter()
            .filter_map(|item| {
                let label = language.and_then(|code| item.translations.get(code));
                Some(PublicLink {
                    label: or(label, &item.label),
                    href: match &item.page_id {
                        Some(id) => path_in(path_of(document, id)?, language),
                        None => item.href.clone()?,
                    },
                })
            })
            .collect(),
        path: path_in(&page.path, language),
        layout: page.layout.clone(),
        seo: Seo {
            title: or(texts.map(|texts| &texts.title), &seo.title),
            description: or(texts.map(|texts| &texts.description), &seo.description),
            index: seo.index,
        },
        blocks: blocks
            .map(|block| PublicBlock {
                id: block.id.clone(),
                kind: block.kind.clone(),
                version: block.version,
                props: match manifest.block(&block.kind, block.version) {
                    Some(def) => {
                        let mut props = localize(&def.fields, &block.props, language);
                        fill_listings(document, manifest, page, block, language, &mut props);
                        props
                    }
                    None => block.props.clone(),
                },
            })
            .collect(),
        media: BTreeMap::new(),
    }
}

/// What search engines show. An entry has a title and a description of its own to use.
fn seo_of(page: &Page, manifest: &Manifest, language: Option<&str>) -> Seo {
    let mut seo = page.seo.clone();
    let name = page.collection.as_ref();
    let Some(collection) = name.and_then(|name| manifest.collection(name)) else {
        return seo;
    };
    let block = page.entry(collection);
    let Some(def) = block.and_then(|block| manifest.block(&block.kind, block.version)) else {
        return seo;
    };
    let props = block.map(|block| localize(&def.fields, &block.props, language));
    let props = props.unwrap_or_default();
    if js_trim(&seo.title).is_empty() {
        seo.title = plain(&props, Some(&collection.title));
    }
    if js_trim(&seo.description).is_empty() {
        seo.description = plain(&props, collection.description.as_ref());
    }
    seo
}

/// The translation, unless there is none.
fn or(text: Option<&String>, original: &str) -> String {
    let text = text
        .map(String::as_str)
        .filter(|text| !js_trim(text).is_empty());
    text.unwrap_or(original).into()
}

/// The same page in each language visitors can see. With only one there is nothing to choose.
fn alternatives(document: &Document, page: &Page) -> Vec<PublicLanguage> {
    if document.visible_languages().next().is_none() {
        return Vec::new();
    }
    let known = document.languages.iter().enumerate();
    known
        .filter(|(i, language)| *i == 0 || language.visible)
        .map(|(i, language)| PublicLanguage {
            code: language.code.clone(),
            label: language.label.clone(),
            path: path_in(&page.path, (i > 0).then_some(&language.code)),
        })
        .collect()
}

impl PublicPage {
    /// IDs of the media its blocks use, according to the manifest.
    pub fn media_ids(&self, manifest: &Manifest) -> BTreeSet<String> {
        let mut ids = BTreeSet::new();
        for block in &self.blocks {
            if let Some(def) = manifest.block(&block.kind, block.version) {
                collect(&def.fields, &block.props, &mut ids);
                collect_listed(manifest, def, &block.props, &mut ids);
            }
        }
        ids
    }
}

/// Those of the entries it lists.
fn collect_listed(
    manifest: &Manifest,
    def: &BlockDef,
    props: &Map<String, Value>,
    ids: &mut BTreeSet<String>,
) {
    for (name, field) in &def.fields {
        let Rule::Entries { collection } = &field.rule else {
            continue;
        };
        let kind = manifest.collection(collection).map(|known| &known.block);
        // A site has only one version of each block.
        let Some(def) = manifest.blocks.iter().find(|def| Some(&def.kind) == kind) else {
            continue;
        };
        let entries = props.get(name).and_then(Value::as_array);
        for entry in entries.into_iter().flatten() {
            if let Some(props) = entry["props"].as_object() {
                collect(&def.fields, props, ids);
            }
        }
    }
}

fn collect(
    defs: &IndexMap<String, FieldDef>,
    values: &Map<String, Value>,
    ids: &mut BTreeSet<String>,
) {
    for (name, def) in defs {
        match (&def.rule, values.get(name)) {
            (Rule::Media, Some(Value::String(id))) if !id.is_empty() => {
                ids.insert(id.clone());
            }
            (Rule::List { fields, .. }, Some(Value::Array(items))) => {
                for item in items.iter().filter_map(Value::as_object) {
                    collect(fields, item, ids);
                }
            }
            (Rule::Columns { pieces, .. }, Some(Value::Array(columns))) => {
                let inside = columns
                    .iter()
                    .filter_map(|column| column["pieces"].as_array());
                for piece in inside.flatten() {
                    let def = pieces.iter().find(|def| piece["type"] == def.kind.as_str());
                    if let (Some(def), Some(props)) = (def, piece["props"].as_object()) {
                        collect(&def.fields, props, ids);
                    }
                }
            }
            _ => {}
        }
    }
}
