//! Serializable DTOs and errors of API v1.
//!
//! The examples in `contracts/fixtures` pin down their JSON shape.

use inkrivet_core::{
    Answer, Block, Document, Issue, Manifest, PublicPage, Revision, Role, SCHEMA_VERSION,
};
use serde::{Deserialize, Serialize};

/// Version of the routes and DTOs. The web and the backend must match.
pub const API_VERSION: u32 = 1;

/// `GET /internal/v1/ready`: what the backend is compatible with. No secrets or content.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Readiness {
    pub api_version: u32,
    pub schema_version: u32,
    pub manifest_id: String,
}

impl Readiness {
    pub fn new(manifest: &Manifest) -> Self {
        Self {
            api_version: API_VERSION,
            schema_version: SCHEMA_VERSION,
            manifest_id: manifest.manifest_id.clone(),
        }
    }
}

/// `GET /internal/v1/live`
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LiveRelease {
    pub active_revision: Revision,
    pub manifest_id: String,
}

/// `GET /internal/v1/releases/{rev}/page?path=/`
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum PageResult {
    Page(Box<PublicPage>),
    /// Permanent redirect to another path of the site.
    Redirect {
        location: String,
    },
}

/// `GET /internal/v1/preview/{pageId}`: a draft page, for whoever has a session.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PreviewResult {
    pub revision: Revision,
    pub manifest_id: String,
    pub page: PageResult,
}

/// `GET /_cms/api/v1/session`
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionInfo {
    pub user_id: String,
    pub email: String,
    pub role: Role,
    /// Sent back in `X-CSRF-Token` when modifying.
    pub csrf_token: String,
}

/// `POST /_cms/api/v1/auth/login`. Without `Debug`, like everything carrying a password.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

/// `POST /_cms/api/v1/auth/invitation`
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InvitationRequest {
    pub token: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Invitation {
    pub email: String,
}

/// `POST /_cms/api/v1/auth/password`: spends the invitation and opens the session.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PasswordRequest {
    pub token: String,
    pub password: String,
}

/// `GET /_cms/api/v1/assets`, newest first. `POST` to the same path, with the file in
/// `file`, and `GET /_cms/api/v1/assets/{id}` return a single [`AssetInfo`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssetList {
    pub assets: Vec<AssetInfo>,
    /// Sent in `before` to request older ones. `null` if there are no more.
    pub next: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssetInfo {
    pub id: String,
    /// To recognize it in the library: when uploaded, the file name.
    pub name: String,
    pub url: String,
    /// Thumbnail for the panel. Same as `url` if there is no other.
    pub thumbnail_url: String,
    pub width: u32,
    pub height: u32,
}

/// New draft, from saving or restoring. Comes with [`draft_etag`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DraftSaved {
    pub revision: Revision,
}

pub fn draft_etag(revision: Revision) -> String {
    format!("\"draft-{}\"", revision.get())
}

/// Accepts the `W/` prefix: a compressing proxy adds it, and the revision still
/// identifies the same draft.
pub fn parse_draft_etag(value: &str) -> Option<Revision> {
    let value = value.strip_prefix("W/").unwrap_or(value);
    let digits = value.strip_prefix("\"draft-")?.strip_suffix('"')?;
    Revision::try_from(digits.parse::<u64>().ok()?).ok()
}

/// `POST /_cms/api/v1/draft/validate`: what would happen when publishing the saved draft.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DraftReview {
    pub revision: Revision,
    /// What prevents publishing it.
    pub issues: Vec<Issue>,
    pub changed_paths: Vec<String>,
    /// The published document, to show the differences. `null` if there is none.
    pub published: Option<Document>,
}

/// `GET /_cms/api/v1/releases`, newest first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReleaseList {
    pub releases: Vec<ReleaseInfo>,
    /// Sent in `before` to request older ones. `null` if there are no more.
    pub next: Option<Revision>,
    /// How many are kept: publishing deletes the oldest ones. `null` if all are.
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReleaseInfo {
    pub revision: Revision,
    /// UTC, in RFC 3339.
    pub published_at: String,
    /// Email of who published it. `null` if it was not from an account.
    pub published_by: Option<String>,
}

/// `GET /_cms/api/v1/sections`: the ones kept to use them again, newest first.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SectionList {
    pub sections: Vec<SectionInfo>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SectionInfo {
    pub id: i64,
    pub name: String,
    /// `false` if the site changed and no longer accepts it.
    pub usable: bool,
    pub block: Block,
}

/// `POST /_cms/api/v1/sections`: returns its [`SectionInfo`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SectionRequest {
    pub name: String,
    pub block: Block,
}

/// `PATCH /_cms/api/v1/sections/{id}`
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SectionRename {
    pub name: String,
}

/// `GET /_cms/api/v1/submissions`, newest first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubmissionList {
    pub submissions: Vec<SubmissionInfo>,
    /// Sent in `before` to request older ones. `null` if there are no more.
    pub next: Option<i64>,
    /// Unread, counting the ones that are not in this part.
    pub unread: u32,
    /// Days they are kept. `null` if there is no limit.
    pub retention_days: Option<u32>,
}

/// `GET /_cms/api/v1/submissions/unread`: for the badge, without fetching any message.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UnreadCount {
    pub unread: u32,
}

/// `PUT /_cms/api/v1/submissions/retention`: with `null` they stop being deleted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RetentionUpdate {
    // Required even if it is `null`: omitting it by mistake must not remove the limit.
    #[serde(deserialize_with = "Option::deserialize")]
    pub days: Option<u32>,
}

/// Messages a retention period deletes: those it would delete, when asked with
/// `GET ?days=90`, or those it deleted, when set.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RetentionEffect {
    pub deleted: u64,
}

/// What a visitor sent, with the questions as they were asked.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubmissionInfo {
    pub id: i64,
    /// UTC, in RFC 3339.
    pub sent_at: String,
    pub form: String,
    /// Path of the page it was on.
    pub page: String,
    pub read: bool,
    /// Only what they answered.
    pub answers: Vec<Answer>,
}

/// `PATCH /_cms/api/v1/submissions/{id}`
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubmissionUpdate {
    pub read: bool,
}

/// `POST /_cms/api/v1/releases/{rev}/restore`
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RestoreRequest {
    pub expected_draft_revision: Revision,
}

/// `POST /_cms/api/v1/releases`
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublishRequest {
    pub expected_revision: Revision,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublishResponse {
    pub published_revision: Revision,
    /// May be newer than the published one if an old request is repeated.
    pub active_revision: Revision,
    /// Empty if `replayed`.
    pub changed_paths: Vec<String>,
    /// The revision was already published; it was not inserted again.
    pub replayed: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ErrorBody {
    pub code: ErrorCode,
    pub message: String,
    /// Only with [`ErrorCode::ValidationFailed`].
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub issues: Vec<Issue>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    /// Malformed JSON, or JSON with another structure.
    InvalidRequest,
    Unauthenticated,
    Forbidden,
    NotFound,
    /// The revision exists and that path is not in it: it is safe to answer 404.
    PageNotFound,
    /// Publishing, restoring or URL conflict.
    Conflict,
    /// The revision is not published, or was already dropped.
    Gone,
    /// `If-Match` does not match the current draft.
    StaleRevision,
    TooLarge,
    UnsupportedMedia,
    ValidationFailed,
    /// `If-Match` is missing.
    RevisionRequired,
    RateLimited,
    Unavailable,
}

impl ErrorCode {
    pub fn status(self) -> u16 {
        match self {
            Self::InvalidRequest => 400,
            Self::Unauthenticated => 401,
            Self::Forbidden => 403,
            Self::NotFound | Self::PageNotFound => 404,
            Self::Conflict => 409,
            Self::Gone => 410,
            Self::StaleRevision => 412,
            Self::TooLarge => 413,
            Self::UnsupportedMedia => 415,
            Self::ValidationFailed => 422,
            Self::RevisionRequired => 428,
            Self::RateLimited => 429,
            Self::Unavailable => 503,
        }
    }
}
