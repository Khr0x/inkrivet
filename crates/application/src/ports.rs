// Without requiring `Send` futures: those of D1 on Wasm are not. The native server uses
// concrete types, where the compiler already checks that they are.
#![allow(async_fn_in_trait)]

use std::collections::BTreeSet;
use std::num::NonZeroU32;

use inkrivet_core::{Answer, MediaKey, Revision, Role};

use crate::Actor;

/// Infrastructure failure. A revision conflict is not a port error.
pub type StoreError = Box<dyn std::error::Error + Send + Sync>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Draft {
    pub revision: Revision,
    pub json: String,
}

pub trait DraftStore {
    /// `None` if the installation has no content yet.
    async fn draft(&self) -> Result<Option<Draft>, StoreError>;

    /// Creates the draft at revision 1. Returns `false` if it already existed.
    async fn initialize(&self, json: &str, actor: &str) -> Result<bool, StoreError>;

    /// Replaces the draft in a single operation, only if it is still at `expected`.
    /// Returns the new revision, or `None` if it did not match.
    async fn save_if_revision(
        &self,
        expected: Revision,
        json: &str,
        actor: &str,
    ) -> Result<Option<Revision>, StoreError>;
}

/// A release, without its content.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Release {
    pub revision: Revision,
    /// UTC, in RFC 3339.
    pub published_at: String,
    /// Email of who published it. `None` if it was not from an account.
    pub published_by: Option<String>,
}

pub trait ReleaseStore {
    /// Copies the draft into a release in a single operation, only if it is still at
    /// `revision` and that revision was not published yet. Returns whether it was inserted.
    ///
    /// When inserting, that same operation deletes the oldest ones beyond `keep`.
    /// Without it, none are deleted.
    async fn insert_from_draft(
        &self,
        revision: Revision,
        actor: &str,
        keep: Option<NonZeroU32>,
    ) -> Result<bool, StoreError>;

    /// The release with the highest revision.
    async fn active_revision(&self) -> Result<Option<Revision>, StoreError>;

    /// Releases before `before`, or all of them, newest first and at most `limit`.
    async fn releases(
        &self,
        before: Option<Revision>,
        limit: u32,
    ) -> Result<Vec<Release>, StoreError>;

    /// Document published in that exact revision.
    async fn document_at(&self, revision: Revision) -> Result<Option<String>, StoreError>;
}

/// Public derivative of a media item. `file` is the last part of its URL.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PublicMedia {
    pub id: String,
    pub file: String,
    pub width: u32,
    pub height: u32,
}

/// Media item whose files are already stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Asset {
    /// How editors recognize it. Visitors do not see it.
    pub name: String,
    pub original_key: String,
    pub mime: &'static str,
    pub bytes: u64,
    pub public: PublicMedia,
    /// File of its thumbnail, which is the public one if that was already small.
    pub thumbnail_file: String,
}

pub trait MediaStore {
    async fn public_media(&self, ids: &BTreeSet<String>) -> Result<Vec<PublicMedia>, StoreError>;

    /// IDs of the complete media items, fit for publishing.
    async fn ready_media(&self) -> Result<BTreeSet<String>, StoreError>;
}

/// An image, as recognized in the panel.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LibraryImage {
    pub name: String,
    pub public: PublicMedia,
    /// File of its thumbnail. `None` if it has not been created yet.
    pub thumbnail_file: Option<String>,
}

pub trait LibraryStore {
    /// The ones that can be picked, older than image `before`, or all of them, newest first
    /// and at most `limit`.
    async fn library(
        &self,
        before: Option<&str>,
        limit: u32,
    ) -> Result<Vec<LibraryImage>, StoreError>;

    /// Includes archived ones: an old version may use them.
    async fn library_image(&self, id: &str) -> Result<Option<LibraryImage>, StoreError>;
}

/// A section kept to use it again.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredSection {
    pub id: i64,
    pub name: String,
    pub json: String,
}

pub trait SectionStore {
    /// All of them, newest first.
    async fn sections(&self) -> Result<Vec<StoredSection>, StoreError>;

    /// Returns its ID, or `None` if there were already `max`, in a single operation.
    async fn insert_section(
        &self,
        name: &str,
        json: &str,
        actor: &str,
        max: u32,
    ) -> Result<Option<i64>, StoreError>;

    /// Returns `false` if it does not exist, same as when deleting it.
    async fn rename_section(&self, id: i64, name: &str) -> Result<bool, StoreError>;

    async fn delete_section(&self, id: i64) -> Result<bool, StoreError>;
}

/// Content of media files. It knows nothing about their state or permissions: those live
/// in the database, next to [`MediaStore`].
pub trait MediaFiles {
    /// Stores a complete new file. Fails if the key already exists, because files are
    /// immutable: replacing a photo creates another ID.
    async fn put(&self, key: &MediaKey, bytes: Vec<u8>) -> Result<(), StoreError>;

    async fn get(&self, key: &MediaKey) -> Result<Option<Vec<u8>>, StoreError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Account {
    pub actor: Actor,
    pub email: String,
}

/// Always receives the result of [`crate::session_hash`], never the identifier.
pub trait SessionStore {
    /// Who opened the session, only if it did not expire, was not revoked and the account is
    /// still active.
    async fn account_by_session(&self, session: &str) -> Result<Option<Account>, StoreError>;

    /// Postpones expiry due to inactivity, without going past the maximum.
    async fn renew_session(&self, session: &str) -> Result<(), StoreError>;

    async fn revoke_session(&self, session: &str) -> Result<(), StoreError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Credential {
    pub user_id: String,
    pub password_hash: String,
}

/// Sign-up and sign-in. Emails arrive normalized and tokens arrive hashed.
pub trait AccountStore {
    /// Prepares an invitation and cancels the previous one. Creates the account if it does
    /// not exist: without `role`, as an owner. Returns `false` if it is deactivated.
    async fn invite(
        &self,
        email: &str,
        role: Option<Role>,
        new_user_id: &str,
        invitation: &str,
    ) -> Result<bool, StoreError>;

    /// Email a valid invitation belongs to.
    async fn invited_email(&self, invitation: &str) -> Result<Option<String>, StoreError>;

    /// Spends the invitation, changes the password, closes the other sessions and opens one,
    /// all or nothing. Returns `false` if the invitation is no longer valid.
    async fn accept_invitation(
        &self,
        invitation: &str,
        password_hash: &str,
        session: &str,
    ) -> Result<bool, StoreError>;

    /// Credential of an active account that already has a password.
    async fn credential(&self, email: &str) -> Result<Option<Credential>, StoreError>;

    /// Opens a session if the password that was checked is still the current one.
    async fn open_session(
        &self,
        credential: &Credential,
        session: &str,
    ) -> Result<bool, StoreError>;
}

/// What a visitor sends, already checked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewSubmission {
    pub key: String,
    pub form_id: String,
    /// Name of the form and path of its page, as they were when it was sent.
    pub form: String,
    pub page: String,
    pub answers: Vec<Answer>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Submission {
    pub id: i64,
    /// UTC, in RFC 3339.
    pub sent_at: String,
    pub form: String,
    pub page: String,
    pub read: bool,
    pub answers: Vec<Answer>,
}

pub trait SubmissionStore {
    /// Does nothing if there is already one with the same `key`.
    async fn insert_submission(&self, submission: &NewSubmission) -> Result<(), StoreError>;

    /// The ones before `before`, or all of them, newest first and at most `limit`.
    async fn submissions(
        &self,
        before: Option<i64>,
        limit: u32,
    ) -> Result<Vec<Submission>, StoreError>;

    async fn unread_submissions(&self) -> Result<u32, StoreError>;

    /// Returns `false` if it does not exist, same as when deleting it.
    async fn mark_submission(&self, id: i64, read: bool) -> Result<bool, StoreError>;

    async fn delete_submission(&self, id: i64) -> Result<bool, StoreError>;

    /// How many days they are kept. `None` if there is no limit.
    async fn retention(&self) -> Result<Option<u32>, StoreError>;

    async fn set_retention(&self, days: Option<u32>, actor: &str) -> Result<(), StoreError>;

    /// How many are already `days` days old.
    async fn submissions_older_than(&self, days: u32) -> Result<u32, StoreError>;

    /// Deletes the ones past the stored period and returns how many there were.
    async fn purge_submissions(&self) -> Result<u64, StoreError>;
}
