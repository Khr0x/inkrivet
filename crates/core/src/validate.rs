use std::collections::{BTreeMap, BTreeSet, HashSet};

use indexmap::IndexMap;
use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::form::{MAX_LABEL, MAX_OPTION, MAX_OPTIONS};
use crate::language::{is_translatable, language_of, split_question};
use crate::rich_text::Formatted;
use crate::syntax::{
    is_date, is_external_link, is_id, is_internal_link, is_language, is_path, is_reserved, is_slug,
    is_video, js_trim,
};
use crate::{
    Block, Document, FieldDef, Language, Manifest, NavItem, Page, PieceDef, Question, QuestionKind,
    Rule, SCHEMA_VERSION,
};

#[derive(Debug, Clone, Copy)]
pub enum Mode<'a> {
    /// Saving: requires structure and formats, but accepts incomplete content.
    Draft,
    /// Publishing: also requires complete fields and references that resolve.
    Publish { ready_media: &'a BTreeSet<String> },
}

/// Why it was rejected, located so the editor can focus the field.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Issue {
    pub code: IssueCode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub block_id: Option<String>,
    /// Dotted path inside the block, the page or the document: `items.0.name`.
    pub field: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IssueCode {
    UnsupportedSchema,
    InvalidId,
    DuplicateId,
    InvalidPath,
    ReservedPath,
    DuplicatePath,
    UnknownBlock,
    UnknownField,
    InvalidType,
    Required,
    TooLong,
    TooManyItems,
    OutOfRange,
    InvalidOption,
    InvalidLink,
    BrokenLink,
    InvalidAnchor,
    DuplicateAnchor,
    MissingMedia,
    MissingPage,
    InvalidEmail,
    InvalidPhone,
}

/// Returns every problem in the document, in order of appearance.
/// An empty list means it is accepted in that mode.
///
/// Size is checked separately, in [`Document::to_json`].
pub fn validate(document: &Document, manifest: &Manifest, mode: Mode<'_>) -> Vec<Issue> {
    let mut validator = Validator {
        ready_media: match mode {
            Mode::Draft => None,
            Mode::Publish { ready_media } => Some(ready_media),
        },
        page_ids: document.pages.iter().map(|p| p.id.as_str()).collect(),
        paths: document
            .pages
            .iter()
            .filter(|p| !p.hidden)
            .map(|p| p.path.as_str())
            .collect(),
        redirects: document.redirects.iter().map(|r| r.from.as_str()).collect(),
        languages: document
            .other_languages()
            .iter()
            .map(|language| language.code.as_str())
            .collect(),
        ..Validator::new(manifest)
    };
    validator.document(document);
    validator.issues
}

/// The same as in a draft, for a section that is not on any page.
pub fn validate_block(block: &Block, manifest: &Manifest) -> Vec<Issue> {
    let mut validator = Validator::new(manifest);
    let at = At {
        page: None,
        block: Some(&block.id),
    };
    if !is_id(&block.id, "blk_") {
        validator.report(at, "id", IssueCode::InvalidId);
    }
    if validator.is_entry_block(block) {
        validator.report(at, "type", IssueCode::UnknownBlock);
    }
    validator.block(at, block, &mut PageRefs::default());
    validator.issues
}

#[derive(Clone, Copy, Default)]
struct At<'a> {
    page: Option<&'a str>,
    block: Option<&'a str>,
}

/// Links and anchors of a page, which can only be matched after walking all of it.
#[derive(Default)]
struct PageRefs<'a> {
    links: Vec<(At<'a>, String, &'a str)>,
    anchors: HashSet<&'a str>,
}

fn text_problem(
    text: &str,
    max_length: usize,
    trim: bool,
    if_empty: Option<IssueCode>,
) -> Option<IssueCode> {
    let text = if trim { js_trim(text) } else { text };
    if text.is_empty() {
        return if_empty;
    }
    (text.chars().count() > max_length).then_some(IssueCode::TooLong)
}

/// The most a listing can be limited to.
const MAX_ENTRIES: i64 = 100;
const MAX_LANGUAGES: usize = 20;
const MAX_LANGUAGE_LABEL: usize = 60;

/// How many equal parts a row of columns has, and the fewest a column can take.
const PARTS: u8 = 12;
const MIN_SPAN: u8 = 2;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Column<'a> {
    id: &'a str,
    span: u8,
    #[serde(borrow)]
    pieces: Vec<Piece<'a>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Piece<'a> {
    id: &'a str,
    #[serde(rename = "type")]
    kind: &'a str,
    visible: bool,
    /// Read from the document itself, which its links are borrowed from.
    #[serde(rename = "props")]
    _props: IgnoredAny,
}

/// What a question says in another language.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct QuestionWords<'a> {
    label: Option<&'a str>,
    /// By what each option says in the main language, which is what is sent.
    #[serde(default, borrow)]
    options: BTreeMap<&'a str, &'a str>,
}

struct Validator<'a> {
    manifest: &'a Manifest,
    /// `Some` only when publishing.
    ready_media: Option<&'a BTreeSet<String>>,
    page_ids: HashSet<&'a str>,
    paths: HashSet<&'a str>,
    redirects: HashSet<&'a str>,
    /// Those it can be translated into.
    languages: HashSet<&'a str>,
    issues: Vec<Issue>,
}

impl<'a> Validator<'a> {
    /// For a draft, without pages.
    fn new(manifest: &'a Manifest) -> Self {
        Self {
            manifest,
            ready_media: None,
            page_ids: HashSet::new(),
            paths: HashSet::new(),
            redirects: HashSet::new(),
            languages: HashSet::new(),
            issues: Vec::new(),
        }
    }

    fn publishing(&self) -> bool {
        self.ready_media.is_some()
    }

    fn report(&mut self, at: At<'_>, field: impl Into<String>, code: IssueCode) {
        self.issues.push(Issue {
            code,
            page_id: at.page.map(Into::into),
            block_id: at.block.map(Into::into),
            field: field.into(),
        });
    }

    /// Text of the document itself that may be empty only in a draft.
    fn required_text(&mut self, at: At<'_>, field: impl Into<String>, value: &str) {
        if self.publishing() && js_trim(value).is_empty() {
            self.report(at, field, IssueCode::Required);
        }
    }

    fn page_reference(&mut self, field: String, page_id: &str) {
        if !is_id(page_id, "pg_") {
            self.report(At::default(), field, IssueCode::InvalidId);
        } else if self.publishing() && !self.page_ids.contains(page_id) {
            self.report(At::default(), field, IssueCode::MissingPage);
        }
    }

    /// To a page, or outside the site with an ID of its own.
    fn menu_link<'d>(&mut self, field: &str, item: &'d NavItem, ids: &mut HashSet<&'d str>) {
        let root = At::default();
        match (&item.page_id, &item.id, &item.href) {
            (Some(page_id), None, None) => self.page_reference(format!("{field}.pageId"), page_id),
            (None, Some(id), Some(href)) => {
                if !is_id(id, "lnk_") {
                    self.report(root, format!("{field}.id"), IssueCode::InvalidId);
                } else if !ids.insert(id) {
                    self.report(root, format!("{field}.id"), IssueCode::DuplicateId);
                }
                if !is_external_link(href) {
                    self.report(root, format!("{field}.href"), IssueCode::InvalidLink);
                }
            }
            _ => self.report(root, field, IssueCode::InvalidType),
        }
    }

    fn path(&mut self, at: At<'_>, field: String, path: &str) {
        if !is_path(path) {
            self.report(at, field, IssueCode::InvalidPath);
        } else if is_reserved(path) {
            self.report(at, field, IssueCode::ReservedPath);
        } else if self.publishing()
            && self
                .languages
                .contains(path.split('/').nth(1).unwrap_or_default())
        {
            // Only then: a language can be added when there is already a page there.
            self.report(at, field, IssueCode::ReservedPath);
        }
    }

    fn document(&mut self, document: &'a Document) {
        let root = At::default();
        if document.schema_version != SCHEMA_VERSION {
            // With another format, the remaining rules do not apply.
            self.report(root, "schemaVersion", IssueCode::UnsupportedSchema);
            return;
        }
        if !self.manifest.themes.contains(&document.theme) {
            self.report(root, "theme", IssueCode::InvalidOption);
        }
        self.languages(&document.languages);
        // Without texts there are no links to check.
        let mut refs = PageRefs::default();
        let options = &self.manifest.style;
        self.fields(root, "style.", options, &document.style, true, &mut refs);
        for name in document.style.keys().filter(|n| language_of(n).is_some()) {
            self.report(root, format!("style.{name}"), IssueCode::UnknownField);
        }
        self.required_text(root, "globals.name", &document.globals.name);
        let mut link_ids = HashSet::new();
        for (i, item) in document.globals.navigation.iter().enumerate() {
            let field = format!("globals.navigation.{i}");
            self.menu_link(&field, item, &mut link_ids);
            self.required_text(root, format!("{field}.label"), &item.label);
        }

        let mut page_ids = HashSet::new();
        let mut paths = HashSet::new();
        // Unique across the site: duplicating a page generates new IDs.
        let mut block_ids = HashSet::new();
        for page in &document.pages {
            let at = At {
                page: Some(&page.id),
                block: None,
            };
            if !is_id(&page.id, "pg_") {
                self.report(at, "id", IssueCode::InvalidId);
            } else if !page_ids.insert(page.id.as_str()) {
                self.report(at, "id", IssueCode::DuplicateId);
            }
            self.path(at, "path".into(), &page.path);
            if !paths.insert(page.path.as_str()) && self.publishing() {
                self.report(at, "path", IssueCode::DuplicatePath);
            }
            // It can be half done: nobody will see it.
            let ready_media = self.ready_media.take_if(|_| page.hidden);
            self.page(at, page, &mut block_ids);
            self.ready_media = self.ready_media.or(ready_media);
        }

        for (i, redirect) in document.redirects.iter().enumerate() {
            let field = format!("redirects.{i}");
            self.path(root, format!("{field}.from"), &redirect.from);
            // `paths` already holds the pages: this also catches a redirect that would hide one.
            if !paths.insert(redirect.from.as_str()) && self.publishing() {
                self.report(root, format!("{field}.from"), IssueCode::DuplicatePath);
            }
            self.page_reference(format!("{field}.pageId"), &redirect.page_id);
        }
    }

    fn page(&mut self, at: At<'a>, page: &'a Page, block_ids: &mut HashSet<&'a str>) {
        if !self.manifest.layouts.contains(&page.layout) {
            self.report(at, "layout", IssueCode::InvalidOption);
        }
        self.collection(at, page);

        let mut refs = PageRefs::default();
        for (i, block) in page.blocks.iter().enumerate() {
            let at = At {
                block: Some(&block.id),
                ..at
            };
            if !is_id(&block.id, "blk_") {
                self.report(at, "id", IssueCode::InvalidId);
            } else if !block_ids.insert(&block.id) {
                self.report(at, "id", IssueCode::DuplicateId);
            }
            if self.is_entry_block(block) && (i > 0 || page.collection.is_none()) {
                self.report(at, "type", IssueCode::UnknownBlock);
            }
            self.block(at, block, &mut refs);
        }

        if self.publishing() {
            let mut broken = None;
            for (at, field, href) in refs.links {
                let resolves = match href.strip_prefix('#') {
                    Some(anchor) => refs.anchors.contains(anchor),
                    None => self.paths.contains(href) || self.redirects.contains(href),
                };
                // A text may have several links: it is reported once.
                let place = Some((at.block, field.clone()));
                if !resolves && broken != place {
                    self.report(at, field, IssueCode::BrokenLink);
                    broken = place;
                }
            }
        }
    }

    /// Only the first section of an entry can have the block of its collection.
    fn is_entry_block(&self, block: &Block) -> bool {
        let mut collections = self.manifest.collections.iter();
        collections.any(|collection| collection.block == block.kind)
    }

    fn collection(&mut self, at: At<'_>, page: &Page) {
        // Without a home page, the site would have no entrance.
        if page.hidden && page.path == "/" {
            self.report(at, "hidden", IssueCode::InvalidOption);
        }
        let Some(name) = &page.collection else {
            // The one of an entry is a field of its own.
            return self.required_text(at, "seo.title", &page.seo.title);
        };
        let known = self.manifest.collection(name);
        let entry = known.and_then(|collection| page.entry(collection));
        if !entry.is_some_and(|block| block.visible) {
            self.report(at, "collection", IssueCode::InvalidOption);
        }
    }

    fn block(&mut self, at: At<'a>, block: &'a Block, refs: &mut PageRefs<'a>) {
        let manifest = self.manifest;
        match manifest.block(&block.kind, block.version) {
            Some(def) => self.fields(at, "", &def.fields, &block.props, block.visible, refs),
            None => self.report(at, "type", IssueCode::UnknownBlock),
        }
    }

    fn languages(&mut self, languages: &[Language]) {
        let root = At::default();
        if languages.len() > MAX_LANGUAGES {
            self.report(root, "languages", IssueCode::TooManyItems);
        }
        let mut codes = HashSet::new();
        for (i, Language { code, label, .. }) in languages.iter().enumerate() {
            let known = is_language(code) && !is_reserved(&format!("/{code}"));
            if !known || !codes.insert(code) {
                self.report(
                    root,
                    format!("languages.{i}.code"),
                    IssueCode::InvalidOption,
                );
            }
            let empty = Some(IssueCode::Required);
            if let Some(problem) = text_problem(label, MAX_LANGUAGE_LABEL, true, empty) {
                self.report(root, format!("languages.{i}.label"), problem);
            }
        }
    }

    fn fields(
        &mut self,
        at: At<'a>,
        prefix: &str,
        defs: &IndexMap<String, FieldDef>,
        values: &'a Map<String, Value>,
        visible: bool,
        refs: &mut PageRefs<'a>,
    ) {
        for (name, value) in values {
            if let Some(language) = language_of(name) {
                self.words(at, prefix, defs, language, value, refs);
            } else if !defs.contains_key(name) {
                self.report(at, format!("{prefix}{name}"), IssueCode::UnknownField);
            }
        }
        for (name, def) in defs {
            let field = format!("{prefix}{name}");
            match values.get(name) {
                Some(value) => {
                    let required = def.required && self.publishing();
                    self.value(at, field, &def.rule, required, value, visible, refs);
                }
                None if matches!(def.rule, Rule::Select { style: true, .. }) => {}
                None if def.required && self.publishing() => {
                    self.report(at, field, IssueCode::Required);
                }
                None => {}
            }
        }
    }

    /// What is said in another language. Nothing is required: the original one shows instead.
    fn words(
        &mut self,
        at: At<'a>,
        prefix: &str,
        defs: &IndexMap<String, FieldDef>,
        language: &str,
        value: &'a Value,
        refs: &mut PageRefs<'a>,
    ) {
        let prefix = format!("{prefix}@{language}");
        let Some(words) = value.as_object().filter(|words| !words.is_empty()) else {
            return self.report(at, prefix, IssueCode::InvalidType);
        };
        // Those of a language the site no longer has stay, unused: nobody could fix them.
        if !self.languages.contains(language) {
            return;
        }
        for (name, value) in words {
            let field = format!("{prefix}.{name}");
            match defs.get(name).filter(|def| is_translatable(&def.rule)) {
                Some(def) => self.value(at, field, &def.rule, false, value, false, refs),
                None => self.report(at, field, IssueCode::UnknownField),
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn value(
        &mut self,
        at: At<'a>,
        field: String,
        rule: &Rule,
        required: bool,
        value: &'a Value,
        visible: bool,
        refs: &mut PageRefs<'a>,
    ) {
        let empty_code = required.then_some(IssueCode::Required);
        let code = match (rule, value) {
            (Rule::Integer { min, max, .. }, Value::Number(number)) => match number.as_i64() {
                Some(n) if (*min..=*max).contains(&n) => None,
                Some(_) => Some(IssueCode::OutOfRange),
                None => Some(IssueCode::InvalidType),
            },
            (Rule::Select { options, .. }, Value::String(option)) => {
                let known = options.iter().any(|known| known.value == *option);
                (!known).then_some(IssueCode::InvalidOption)
            }
            (
                Rule::Text {
                    max_length, trim, ..
                },
                Value::String(text),
            ) => text_problem(text, *max_length, *trim, empty_code),
            (
                Rule::Text {
                    max_length,
                    trim,
                    format: Some(format),
                },
                Value::Object(_),
            ) => match Formatted::deserialize(value) {
                Ok(Formatted { runs, .. }) if runs.iter().any(|run| run.text.is_empty()) => {
                    Some(IssueCode::InvalidType)
                }
                Ok(Formatted { level, .. })
                    if level.is_some_and(|level| !format.levels.contains(&level)) =>
                {
                    Some(IssueCode::InvalidOption)
                }
                Ok(Formatted { runs, .. }) => {
                    let known = |color| format.colors.iter().any(|known| known.value == color);
                    let mut code = runs
                        .iter()
                        .filter_map(|run| run.color)
                        .any(|color| !known(color))
                        .then_some(IssueCode::InvalidOption);
                    for href in runs.iter().filter_map(|run| run.link) {
                        if is_internal_link(href) {
                            refs.links.push((at, field.clone(), href));
                        } else if !is_external_link(href) {
                            code = Some(IssueCode::InvalidLink);
                        }
                    }
                    let text: String = runs.iter().map(|run| run.text).collect();
                    code.or_else(|| text_problem(&text, *max_length, *trim, empty_code))
                }
                Err(_) => Some(IssueCode::InvalidType),
            },
            (
                Rule::Link | Rule::Anchor | Rule::Media | Rule::Video | Rule::Date,
                Value::String(text),
            ) if text.is_empty() => empty_code,
            (Rule::Date, Value::String(day)) => (!is_date(day)).then_some(IssueCode::InvalidType),
            (Rule::Entries { .. }, Value::Number(limit)) => match limit.as_i64() {
                Some(1..=MAX_ENTRIES) => None,
                Some(_) => Some(IssueCode::OutOfRange),
                None => Some(IssueCode::InvalidType),
            },
            (Rule::Video, Value::String(url)) => (!is_video(url)).then_some(IssueCode::InvalidLink),
            (Rule::Link, Value::String(href)) => {
                if is_internal_link(href) {
                    refs.links.push((at, field.clone(), href));
                    None
                } else {
                    (!is_external_link(href)).then_some(IssueCode::InvalidLink)
                }
            }
            (Rule::Anchor, Value::String(anchor)) => {
                if !is_slug(anchor) {
                    Some(IssueCode::InvalidAnchor)
                } else if visible && !refs.anchors.insert(anchor) && self.publishing() {
                    Some(IssueCode::DuplicateAnchor)
                } else {
                    None
                }
            }
            (Rule::Media, Value::String(id)) => {
                if !is_id(id, "img_") {
                    Some(IssueCode::InvalidId)
                } else if self.ready_media.is_some_and(|ready| !ready.contains(id)) {
                    Some(IssueCode::MissingMedia)
                } else {
                    None
                }
            }
            (Rule::List { max_items, fields }, Value::Array(items)) => {
                for (i, item) in items.iter().enumerate() {
                    match item {
                        Value::Object(values) => {
                            let prefix = format!("{field}.{i}.");
                            self.fields(at, &prefix, fields, values, visible, refs);
                        }
                        _ => self.report(at, format!("{field}.{i}"), IssueCode::InvalidType),
                    }
                }
                if items.is_empty() {
                    empty_code
                } else {
                    (items.len() > *max_items).then_some(IssueCode::TooManyItems)
                }
            }
            (Rule::Questions { max_items, .. }, Value::Array(items)) => {
                let mut ids = HashSet::new();
                for (i, item) in items.iter().enumerate() {
                    let field = format!("{field}.{i}");
                    let read = split_question(item)
                        .and_then(|(own, words)| Some((Question::deserialize(own).ok()?, words)));
                    match read {
                        Some((question, words)) => {
                            self.question(at, &field, &question);
                            for (language, words) in words {
                                self.question_words(at, &field, language, words);
                            }
                            if !ids.insert(question.id) {
                                self.report(at, format!("{field}.id"), IssueCode::DuplicateId);
                            }
                        }
                        // Its shape does not depend on the site: only the panel writes it.
                        None => self.report(at, field, IssueCode::InvalidType),
                    }
                }
                if items.is_empty() {
                    empty_code
                } else {
                    (items.len() > *max_items).then_some(IssueCode::TooManyItems)
                }
            }
            (Rule::Columns { max_items, pieces }, Value::Array(items)) => {
                let empty = self.columns(at, &field, pieces, items, visible, refs);
                if items.is_empty() {
                    Some(IssueCode::InvalidType)
                } else if items.len() > *max_items {
                    Some(IssueCode::TooManyItems)
                } else {
                    empty_code.filter(|_| empty)
                }
            }
            _ => Some(IssueCode::InvalidType),
        };
        if let Some(code) = code {
            self.report(at, field, code);
        }
    }

    /// Whether there is nothing inside.
    fn columns(
        &mut self,
        at: At<'a>,
        field: &str,
        defs: &[PieceDef],
        columns: &'a [Value],
        visible: bool,
        refs: &mut PageRefs<'a>,
    ) -> bool {
        let mut ids = HashSet::new();
        let mut parts = Some(0u8);
        let mut empty = true;
        for (i, value) in columns.iter().enumerate() {
            let field = format!("{field}.{i}");
            // Its shape does not depend on the site: only the panel writes it.
            let Ok(column) = Column::deserialize(value) else {
                self.report(at, field, IssueCode::InvalidType);
                parts = None;
                continue;
            };
            self.inner_id(at, &field, column.id, "col_", &mut ids);
            if column.span < MIN_SPAN {
                self.report(at, format!("{field}.span"), IssueCode::OutOfRange);
            }
            parts = parts.map(|parts| parts.saturating_add(column.span));
            empty &= column.pieces.is_empty();
            for (j, piece) in column.pieces.iter().enumerate() {
                let field = format!("{field}.pieces.{j}");
                self.inner_id(at, &field, piece.id, "pc_", &mut ids);
                let def = defs.iter().find(|def| def.kind == piece.kind);
                let props = value["pieces"][j]["props"].as_object();
                match (def, props) {
                    (Some(def), Some(props)) => {
                        let prefix = format!("{field}.props.");
                        let visible = visible && piece.visible;
                        self.fields(at, &prefix, &def.fields, props, visible, refs);
                    }
                    (None, _) => self.report(at, format!("{field}.type"), IssueCode::InvalidOption),
                    (_, None) => {
                        self.report(at, format!("{field}.props"), IssueCode::InvalidType);
                    }
                }
            }
        }
        if !columns.is_empty() && parts.is_some_and(|parts| parts != PARTS) {
            self.report(at, format!("{field}.0.span"), IssueCode::OutOfRange);
        }
        empty
    }

    /// Unique within its section: a copy of the section keeps them.
    fn inner_id(
        &mut self,
        at: At<'_>,
        field: &str,
        id: &'a str,
        prefix: &str,
        ids: &mut HashSet<&'a str>,
    ) {
        if !is_id(id, prefix) {
            self.report(at, format!("{field}.id"), IssueCode::InvalidId);
        } else if !ids.insert(id) {
            self.report(at, format!("{field}.id"), IssueCode::DuplicateId);
        }
    }

    fn question_words(&mut self, at: At<'_>, field: &str, language: &str, value: &Value) {
        let field = format!("{field}.@{language}");
        let Ok(words) = QuestionWords::deserialize(value) else {
            return self.report(at, field, IssueCode::InvalidType);
        };
        if !self.languages.contains(language) {
            return;
        }
        let label = words.label.unwrap_or_default();
        if js_trim(label).chars().count() > MAX_LABEL {
            self.report(at, format!("{field}.label"), IssueCode::TooLong);
        }
        let mut names = words.options.values();
        if names.any(|name| name.chars().count() > MAX_OPTION) {
            self.report(at, format!("{field}.options"), IssueCode::TooLong);
        }
    }

    fn question(&mut self, at: At<'_>, field: &str, question: &Question) {
        if !is_id(&question.id, "q_") {
            self.report(at, format!("{field}.id"), IssueCode::InvalidId);
        }
        self.required_text(at, format!("{field}.label"), &question.label);
        if js_trim(&question.label).chars().count() > MAX_LABEL {
            self.report(at, format!("{field}.label"), IssueCode::TooLong);
        }
        let options = &question.options;
        let mut seen = HashSet::new();
        // What the visitor picks must arrive unchanged.
        let clean = |option: &String| {
            !option.is_empty() && js_trim(option) == option && !option.contains(char::is_control)
        };
        let code = if options.len() > MAX_OPTIONS {
            Some(IssueCode::TooManyItems)
        } else if options.iter().any(|o| o.chars().count() > MAX_OPTION) {
            Some(IssueCode::TooLong)
        } else if !options.iter().all(|o| clean(o) && seen.insert(o)) {
            Some(IssueCode::InvalidOption)
        } else {
            let missing = question.kind == QuestionKind::Choice && options.is_empty();
            (missing && self.publishing()).then_some(IssueCode::Required)
        };
        if let Some(code) = code {
            self.report(at, format!("{field}.options"), code);
        }
    }
}
