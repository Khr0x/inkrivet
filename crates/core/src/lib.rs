//! InkRivet documents and domain rules.
//!
//! This crate only works on values: it does not depend on network, clock, disk or
//! runtime, so it compiles the same for the native server and for Wasm.

mod changes;
mod collection;
mod document;
mod form;
mod language;
mod manifest;
mod media;
mod public;
mod revision;
mod rich_text;
mod role;
mod syntax;
mod validate;

pub use changes::changed_paths;
pub use document::{
    Block, Document, EncodeError, GlobalTexts, Globals, Language, MAX_DOCUMENT_BYTES, NavItem,
    Page, PageTexts, Redirect, SCHEMA_VERSION, Seo,
};
pub use form::{Answer, AnswerKind, Question, QuestionKind, answers, questions};
pub use language::public_path;
pub use manifest::{
    BlockDef, Collection, CollectionStart, FieldDef, Manifest, ManifestError, PieceDef, Rule,
    StartQuestion, TextFormat,
};
pub use media::{ImageFormat, MediaKey};
pub use public::{
    PublicBlock, PublicImage, PublicLanguage, PublicLink, PublicPage, Resolution, public_page,
    resolve,
};
pub use revision::{InvalidRevision, Revision};
pub use role::Role;
pub use syntax::is_email;
pub use validate::{Issue, IssueCode, Mode, validate, validate_block};
