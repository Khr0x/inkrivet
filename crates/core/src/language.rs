//! The same site in several languages. The design is shared: only what is read changes.
//!
//! Inside a section, the texts in another language go next to the original ones, so they
//! follow them when a list is sorted or a section is copied: `{ "title": "Hello", "@es": {
//! "title": "Hola" } }`. What has no translation shows in the main language.

use indexmap::IndexMap;
use serde_json::{Map, Value};

use crate::syntax::{is_language, js_trim};
use crate::{Document, FieldDef, Language, Page, Rule};

type Props = Map<String, Value>;

impl Document {
    pub fn main_language(&self) -> &str {
        self.languages.first().map_or("en", |main| &main.code)
    }

    /// Those it can be translated into.
    pub(crate) fn other_languages(&self) -> &[Language] {
        self.languages.get(1..).unwrap_or_default()
    }

    pub fn translates_into(&self, language: &str) -> bool {
        let mut others = self.other_languages().iter();
        others.any(|known| known.code == language)
    }

    /// Those that visitors can see besides the main one.
    pub(crate) fn visible_languages(&self) -> impl Iterator<Item = &str> {
        let others = self.other_languages().iter();
        others
            .filter(|language| language.visible)
            .map(|language| language.code.as_str())
    }
}

/// `es` in `@es`.
pub(crate) fn language_of(key: &str) -> Option<&str> {
    key.strip_prefix('@').filter(|code| is_language(code))
}

/// Whether each language can have its own: texts, and where they or an image lead.
pub(crate) fn is_translatable(rule: &Rule) -> bool {
    matches!(
        rule,
        Rule::Text { .. } | Rule::Link | Rule::Media | Rule::Video
    )
}

/// `/pricing` is `/es/pricing`. Without a language, it is the main one.
pub(crate) fn path_in(path: &str, language: Option<&str>) -> String {
    match language {
        None => path.into(),
        Some(code) if path == "/" => format!("/{code}"),
        Some(code) => format!("/{code}{path}"),
    }
}

/// The opposite, only for languages that visitors can see.
pub(crate) fn split_path<'a, 'd>(
    document: &'d Document,
    path: &'a str,
) -> (Option<&'d str>, &'a str) {
    for language in document.visible_languages() {
        let rest = path
            .strip_prefix('/')
            .and_then(|path| path.strip_prefix(language));
        match rest {
            Some("") => return (Some(language), "/"),
            Some(rest) if rest.starts_with('/') => return (Some(language), rest),
            _ => {}
        }
    }
    (None, path)
}

/// Path of a page for visitors, in the main language if they cannot see it in that one.
pub fn public_path(document: &Document, page: &Page, language: Option<&str>) -> String {
    let mut known = document.visible_languages();
    path_in(&page.path, known.find(|code| Some(*code) == language))
}

/// What a visitor gets: in that language, without the others and without the pieces that
/// are hidden.
pub(crate) fn localize(
    fields: &IndexMap<String, FieldDef>,
    props: &Props,
    language: Option<&str>,
) -> Props {
    let (mut local, words) = split(props, language);
    for (name, def) in fields {
        let Some(value) = local.get_mut(name) else {
            // Something only that language has, such as an image.
            if let Some(word) = translation(words, name, &def.rule) {
                local.insert(name.clone(), linked(&def.rule, word.clone(), language));
            }
            continue;
        };
        match &def.rule {
            Rule::List { fields, .. } => {
                for item in value.as_array_mut().into_iter().flatten() {
                    if let Value::Object(values) = item {
                        *values = localize(fields, values, language);
                    }
                }
            }
            Rule::Questions { .. } => {
                for question in value.as_array_mut().into_iter().flatten() {
                    if let Value::Object(values) = question {
                        *values = localize_question(values, language);
                    }
                }
            }
            Rule::Columns { pieces: defs, .. } => {
                for column in value.as_array_mut().into_iter().flatten() {
                    let Some(pieces) = column.get_mut("pieces").and_then(Value::as_array_mut)
                    else {
                        continue;
                    };
                    pieces.retain(|piece| piece["visible"] != Value::Bool(false));
                    for piece in pieces {
                        let def = defs.iter().find(|def| piece["type"] == def.kind.as_str());
                        if let (Some(def), Some(Value::Object(props))) =
                            (def, piece.get_mut("props"))
                        {
                            *props = localize(&def.fields, props, language);
                        }
                    }
                }
            }
            rule => {
                if let Some(word) = translation(words, name, rule) {
                    *value = with_level(word, value);
                }
                *value = linked(rule, value.take(), language);
            }
        }
    }
    local
}

/// What is in the main language, and what is in the other one.
fn split<'a>(props: &'a Props, language: Option<&str>) -> (Props, Option<&'a Props>) {
    let words = language.and_then(|code| props.get(&format!("@{code}")));
    let own = props.iter().filter(|(key, _)| !key.starts_with('@'));
    let own = own.map(|(key, value)| (key.clone(), value.clone()));
    (own.collect(), words.and_then(Value::as_object))
}

fn translation<'a>(words: Option<&'a Props>, name: &str, rule: &Rule) -> Option<&'a Value> {
    let word = words?.get(name)?;
    (is_translatable(rule) && !is_blank(word)).then_some(word)
}

fn is_blank(value: &Value) -> bool {
    match value {
        Value::String(text) => js_trim(text).is_empty(),
        Value::Object(formatted) => {
            let runs = formatted.get("runs").and_then(Value::as_array);
            let mut texts = runs
                .into_iter()
                .flatten()
                .filter_map(|run| run["text"].as_str());
            texts.all(|text| js_trim(text).is_empty())
        }
        _ => true,
    }
}

/// The level of a heading is part of the design: it is the one of the original.
fn with_level(word: &Value, original: &Value) -> Value {
    let level = original.get("level");
    let mut formatted = match word {
        Value::Object(formatted) => formatted.clone(),
        text if level.is_none() => return text.clone(),
        text => Map::from_iter([("runs".into(), serde_json::json!([{ "text": text }]))]),
    };
    match level {
        Some(level) => formatted.insert("level".into(), level.clone()),
        None => formatted.remove("level"),
    };
    Value::Object(formatted)
}

/// Links to pages of the site lead to them in the same language.
fn linked(rule: &Rule, mut value: Value, language: Option<&str>) -> Value {
    let translate = |link: &mut Value| {
        if let Some(path) = link.as_str().filter(|href| href.starts_with('/')) {
            *link = path_in(path, language).into();
        }
    };
    match rule {
        Rule::Link => translate(&mut value),
        Rule::Text { .. } => {
            let runs = value.get_mut("runs").and_then(Value::as_array_mut);
            let links = runs
                .into_iter()
                .flatten()
                .filter_map(|run| run.get_mut("link"));
            links.for_each(translate);
        }
        _ => {}
    }
    value
}

/// The options keep the value they are sent with, and `names` says what is read.
fn localize_question(question: &Props, language: Option<&str>) -> Props {
    let (mut local, words) = split(question, language);
    let Some(words) = words else {
        return local;
    };
    if let Some(label) = words.get("label").filter(|label| !is_blank(label)) {
        local.insert("label".into(), label.clone());
    }
    if let (Some(names), Some(options)) = (
        words.get("options").and_then(Value::as_object),
        local.get("options").and_then(Value::as_array),
    ) {
        let name = |option: &Value| {
            let name = names.get(option.as_str()?)?;
            (!is_blank(name)).then(|| name.clone())
        };
        let names = options
            .iter()
            .map(|option| name(option).unwrap_or_else(|| option.clone()));
        local.insert("names".into(), names.collect());
    }
    local
}

/// A question without what it says in other languages, which is returned apart.
pub(crate) fn split_question(question: &Value) -> Option<(Value, Vec<(&str, &Value)>)> {
    let question = question.as_object()?;
    let words = question
        .iter()
        .filter_map(|(key, value)| Some((language_of(key)?, value)));
    let words = words.collect();
    let own = question
        .iter()
        .filter(|(key, _)| language_of(key).is_none())
        .map(|(key, value)| (key.clone(), value.clone()));
    Some((Value::Object(own.collect()), words))
}
