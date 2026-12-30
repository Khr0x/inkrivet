use serde::{Deserialize, Serialize};

/// Revision number: a positive integer JavaScript represents without loss.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "u64", into = "u64")]
pub struct Revision(u64);

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
#[error("the revision must be between 1 and {}", Revision::MAX)]
pub struct InvalidRevision;

impl Revision {
    /// `Number.MAX_SAFE_INTEGER`.
    pub const MAX: u64 = (1 << 53) - 1;

    pub fn get(self) -> u64 {
        self.0
    }
}

impl TryFrom<u64> for Revision {
    type Error = InvalidRevision;

    fn try_from(value: u64) -> Result<Self, InvalidRevision> {
        if (1..=Self::MAX).contains(&value) {
            Ok(Self(value))
        } else {
            Err(InvalidRevision)
        }
    }
}

impl From<Revision> for u64 {
    fn from(revision: Revision) -> Self {
        revision.0
    }
}
