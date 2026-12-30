//! InkRivet use cases.
//!
//! They combine the rules of `inkrivet-core` with ports implemented by each target
//! (SQLite on a VPS, D1 on Cloudflare). They do not depend on an executor or on HTTP.

mod cms;
mod forms;
mod library;
mod part;
mod ports;
mod sections;
mod session;

pub use cms::{Actor, Cms, Error, History, PageLookup, Preview, PublishOutcome, Review};
pub use forms::Inbox;
pub use library::Library;
pub use ports::{
    Account, AccountStore, Asset, Credential, Draft, DraftStore, LibraryImage, LibraryStore,
    MediaFiles, MediaStore, NewSubmission, PublicMedia, Release, ReleaseStore, SectionStore,
    SessionStore, StoreError, StoredSection, Submission, SubmissionStore,
};
pub use sections::SavedSection;
pub use session::{
    INVITATION_SECONDS, SESSION_IDLE_SECONDS, SESSION_MAX_SECONDS, csrf_token, invitation_hash,
    normalize_email, session_hash,
};
