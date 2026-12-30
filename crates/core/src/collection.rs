//! Pages of the same kind, such as the posts of a blog. An entry is a page like any other,
//! whose first section has what the listings show of it.

use serde_json::{Map, Value, json};

use crate::language::{localize, path_in};
use crate::{Block, Collection, Document, Manifest, Page, Rule};

impl Page {
    /// The section with its own data, if it is an entry of that collection.
    pub(crate) fn entry(&self, collection: &Collection) -> Option<&Block> {
        let own = self.collection.as_ref() == Some(&collection.name);
        self.blocks
            .first()
            .filter(|block| own && block.kind == collection.block)
    }
}

/// What a listing shows on `page`: the entries visitors can see, except the page itself.
/// `limit` is what the section stores.
pub(crate) fn listed<'a>(
    document: &'a Document,
    collection: &Collection,
    page: &Page,
    limit: Option<&Value>,
) -> Vec<(&'a Page, &'a Block)> {
    let others = document
        .pages
        .iter()
        .filter(|entry| !entry.hidden && entry.id != page.id);
    let mut entries: Vec<_> = others
        .filter_map(|entry| Some((entry, entry.entry(collection)?)))
        .collect();
    if let Some(field) = &collection.date {
        // Of the same day, the last one added goes first.
        entries.reverse();
        let day = |block: &'a Block| block.props.get(field).and_then(Value::as_str);
        entries.sort_by(|(_, a), (_, b)| day(b).cmp(&day(a)));
    }
    let limit = limit.and_then(Value::as_u64);
    entries.truncate(limit.map_or(usize::MAX, |limit| limit as usize));
    entries
}

/// The listings of a section, by the name of their field.
pub(crate) fn listings<'a>(
    manifest: &'a Manifest,
    block: &Block,
) -> impl Iterator<Item = (&'a String, &'a Collection)> {
    let def = manifest.block(&block.kind, block.version);
    let fields = def.into_iter().flat_map(|def| &def.fields);
    fields.filter_map(|(name, field)| match &field.rule {
        Rule::Entries { collection } => Some((name, manifest.collection(collection)?)),
        _ => None,
    })
}

/// Puts the entries in the place of how many there have to be.
pub(crate) fn fill_listings(
    document: &Document,
    manifest: &Manifest,
    page: &Page,
    block: &Block,
    language: Option<&str>,
    props: &mut Map<String, Value>,
) {
    for (field, collection) in listings(manifest, block) {
        let entries = listed(document, collection, page, block.props.get(field));
        let shown = entries.into_iter().filter_map(|(entry, block)| {
            let def = manifest.block(&block.kind, block.version)?;
            Some(json!({
                "href": path_in(&entry.path, language),
                "props": localize(&def.fields, &block.props, language),
            }))
        });
        props.insert(field.clone(), shown.collect());
    }
}

/// A text of the entry as search engines show it: in one line and without format.
pub(crate) fn plain(props: &Map<String, Value>, field: Option<&String>) -> String {
    let text = match field.and_then(|field| props.get(field)) {
        Some(Value::String(text)) => text.clone(),
        Some(formatted) => {
            let runs = formatted["runs"].as_array().into_iter().flatten();
            runs.filter_map(|run| run["text"].as_str()).collect()
        }
        None => String::new(),
    };
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}
