//! DTOs must read and write back the contract examples unchanged.

use inkrivet_contracts::{
    AssetList, DraftReview, DraftSaved, ErrorBody, ErrorCode, Invitation, InvitationRequest,
    LiveRelease, LoginRequest, PageResult, PasswordRequest, PreviewResult, PublishRequest,
    PublishResponse, Readiness, ReleaseList, RestoreRequest, RetentionEffect, RetentionUpdate,
    SectionList, SectionRename, SectionRequest, SessionInfo, SubmissionList, SubmissionUpdate,
    UnreadCount, draft_etag, parse_draft_etag,
};
use inkrivet_core::Revision;
use serde::{Serialize, de::DeserializeOwned};
use serde_json::Value;

fn round_trip<T: Serialize + DeserializeOwned>(json: &str) -> T {
    let expected: Value = serde_json::from_str(json).unwrap();
    let dto: T = serde_json::from_str(json).unwrap();
    assert_eq!(serde_json::to_value(&dto).unwrap(), expected);
    dto
}

#[test]
fn publish() {
    let request: PublishRequest = round_trip(include_str!(
        "../../../contracts/fixtures/publish-request.json"
    ));
    assert_eq!(request.expected_revision.get(), 13);
    round_trip::<PublishResponse>(include_str!(
        "../../../contracts/fixtures/publish-response.json"
    ));
}

#[test]
fn validation_error() {
    let body: ErrorBody = round_trip(include_str!(
        "../../../contracts/fixtures/error-validation.json"
    ));
    assert_eq!(body.code, ErrorCode::ValidationFailed);
    assert_eq!(body.code.status(), 422);
}

#[test]
fn publish_request_rejects_bad_input() {
    for bad in [
        r#"{}"#,
        r#"{"expectedRevision":0}"#,
        r#"{"expectedRevision":-1}"#,
        r#"{"expectedRevision":1.5}"#,
        r#"{"expectedRevision":"13"}"#,
        r#"{"expectedRevision":9007199254740992}"#,
        r#"{"expectedRevision":13,"actor":"usr_other"}"#,
    ] {
        assert!(
            serde_json::from_str::<PublishRequest>(bad).is_err(),
            "{bad}"
        );
    }
    assert!(
        serde_json::from_str::<PublishRequest>(r#"{"expectedRevision":9007199254740991}"#).is_ok()
    );
}

#[test]
fn service_and_editor_responses() {
    round_trip::<Readiness>(include_str!("../../../contracts/fixtures/readiness.json"));
    round_trip::<LiveRelease>(include_str!("../../../contracts/fixtures/live.json"));
    round_trip::<PageResult>(include_str!("../../../contracts/fixtures/page.json"));
    round_trip::<PageResult>(include_str!(
        "../../../contracts/fixtures/page-redirect.json"
    ));
    round_trip::<PreviewResult>(include_str!("../../../contracts/fixtures/preview.json"));
    round_trip::<DraftReview>(include_str!(
        "../../../contracts/fixtures/draft-review.json"
    ));
    round_trip::<SessionInfo>(include_str!("../../../contracts/fixtures/session.json"));
    round_trip::<DraftSaved>(include_str!("../../../contracts/fixtures/draft-saved.json"));
    round_trip::<ReleaseList>(include_str!("../../../contracts/fixtures/releases.json"));
    round_trip::<RestoreRequest>(include_str!(
        "../../../contracts/fixtures/restore-request.json"
    ));
}

#[test]
fn accounts_and_library() {
    round_trip::<LoginRequest>(include_str!(
        "../../../contracts/fixtures/login-request.json"
    ));
    round_trip::<InvitationRequest>(include_str!(
        "../../../contracts/fixtures/invitation-request.json"
    ));
    round_trip::<Invitation>(include_str!("../../../contracts/fixtures/invitation.json"));
    round_trip::<PasswordRequest>(include_str!(
        "../../../contracts/fixtures/password-request.json"
    ));
    round_trip::<AssetList>(include_str!("../../../contracts/fixtures/assets.json"));
}

#[test]
fn saved_sections() {
    round_trip::<SectionList>(include_str!("../../../contracts/fixtures/sections.json"));
    round_trip::<SectionRequest>(include_str!(
        "../../../contracts/fixtures/section-request.json"
    ));
    round_trip::<SectionRename>(include_str!(
        "../../../contracts/fixtures/section-rename.json"
    ));
}

#[test]
fn submissions() {
    round_trip::<SubmissionList>(include_str!("../../../contracts/fixtures/submissions.json"));
    round_trip::<UnreadCount>(include_str!(
        "../../../contracts/fixtures/unread-count.json"
    ));
    round_trip::<SubmissionUpdate>(include_str!(
        "../../../contracts/fixtures/submission-update.json"
    ));
    round_trip::<RetentionUpdate>(include_str!(
        "../../../contracts/fixtures/retention-update.json"
    ));
    round_trip::<RetentionEffect>(include_str!(
        "../../../contracts/fixtures/retention-effect.json"
    ));
    assert!(serde_json::from_str::<RetentionUpdate>("{}").is_err());
    assert!(serde_json::from_str::<RetentionUpdate>(r#"{"days":null}"#).is_ok());
}

#[test]
fn draft_etags() {
    let revision = Revision::try_from(12).unwrap();
    assert_eq!(draft_etag(revision), "\"draft-12\"");
    assert_eq!(parse_draft_etag("\"draft-12\""), Some(revision));
    assert_eq!(parse_draft_etag("W/\"draft-12\""), Some(revision));
    for bad in [
        "*",
        "draft-12",
        "\"12\"",
        "\"draft-0\"",
        "\"draft-1\", \"draft-2\"",
    ] {
        assert_eq!(parse_draft_etag(bad), None, "{bad}");
    }
}
