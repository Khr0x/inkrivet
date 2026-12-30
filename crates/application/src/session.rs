use inkrivet_core::is_email;
use sha2::{Digest, Sha256};

/// After this long without using the panel, the session expires.
pub const SESSION_IDLE_SECONDS: u32 = 7 * 24 * 3600;
/// Even with daily use, signing in again is required.
pub const SESSION_MAX_SECONDS: u32 = 30 * 24 * 3600;
pub const INVITATION_SECONDS: u32 = 48 * 3600;

/// What is stored in the database instead of the session identifier, so that a copy of
/// the database does not let anyone in.
///
/// The identifier must be random, 256 bits: that is why a fast hash is enough.
pub fn session_hash(token: &str) -> String {
    derive("session", token)
}

/// Same as [`session_hash`], for an invitation token.
pub fn invitation_hash(token: &str) -> String {
    derive("invitation", token)
}

/// CSRF token of the session. It is derived from the identifier without revealing it, so
/// it does not have to be stored and it expires with the session.
pub fn csrf_token(token: &str) -> String {
    derive("csrf", token)
}

/// Single form of an email address, so there are no two accounts that only differ in
/// case. `None` if it cannot be an address; the invitation proves that it exists.
pub fn normalize_email(email: &str) -> Option<String> {
    let email = email.trim().to_lowercase();
    is_email(&email).then_some(email)
}

fn derive(purpose: &str, token: &str) -> String {
    let digest = Sha256::digest(format!("inkrivet:{purpose}:{token}"));
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derived_values_are_stable_and_distinct() {
        assert_eq!(session_hash("a").len(), 64);
        assert_eq!(session_hash("a"), session_hash("a"));
        assert_ne!(session_hash("a"), csrf_token("a"));
        assert_ne!(session_hash("a"), invitation_hash("a"));
        assert_ne!(session_hash("a"), session_hash("b"));
    }

    #[test]
    fn emails_have_one_form() {
        let admin = Some("admin@example.com".to_string());
        assert_eq!(normalize_email(" Admin@Example.com\n"), admin);
        for bad in [
            "",
            "ana",
            "@loma.example",
            "ana@",
            "a@b@c",
            "a na@loma.example",
        ] {
            assert_eq!(normalize_email(bad), None, "{bad}");
        }
    }
}
