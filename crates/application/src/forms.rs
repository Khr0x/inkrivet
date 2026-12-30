//! What visitors send and who can read it.

use std::collections::BTreeMap;

use inkrivet_core::{Role, answers, public_path, questions};

use crate::part::part;
use crate::{
    Actor, Cms, DraftStore, Error, MediaStore, NewSubmission, ReleaseStore, Submission,
    SubmissionStore,
};

/// How many submissions are returned at a time.
const INBOX_PAGE: usize = 30;
/// Ten years: anything longer is the same as having no limit.
pub(crate) const MAX_RETENTION_DAYS: u32 = 3650;

/// One part of the submissions, newest first.
#[derive(Debug, PartialEq)]
pub struct Inbox {
    pub submissions: Vec<Submission>,
    /// Where to continue from. `None` if there are no more.
    pub next: Option<i64>,
    /// Of all of them, not just this part.
    pub unread: u32,
    /// How many days they are kept. `None` if there is no limit.
    pub retention: Option<u32>,
}

impl<S: DraftStore + ReleaseStore + SubmissionStore, M: MediaStore> Cms<S, M> {
    /// Stores what a visitor sent if the form is published. The same `key` is stored only
    /// once. `language` is the one they were reading. Returns the path of its page.
    pub async fn submit(
        &self,
        form_id: &str,
        key: &str,
        values: &BTreeMap<String, String>,
        language: Option<&str>,
    ) -> Result<String, Error> {
        let document = self.published().await?.ok_or(Error::FormNotFound)?;
        let found = document.pages.iter().find_map(|page| {
            let block = page.blocks.iter().find(|block| block.id == form_id)?;
            let def = self.manifest.block(&block.kind, block.version)?;
            let questions = questions(def, &block.props)?;
            (block.visible && !page.hidden).then_some((page, def, questions))
        });
        let (page, def, questions) = found.ok_or(Error::FormNotFound)?;
        let submission = NewSubmission {
            key: key.into(),
            form_id: form_id.into(),
            form: def.label.clone(),
            page: public_path(&document, page, language),
            answers: answers(&questions, values).map_err(Error::Invalid)?,
        };
        self.store.insert_submission(&submission).await?;
        Ok(submission.page)
    }

    pub async fn inbox(&self, actor: &Actor, before: Option<i64>) -> Result<Inbox, Error> {
        actor.require(Role::Publisher)?;
        let submissions = self
            .store
            .submissions(before, INBOX_PAGE as u32 + 1)
            .await?;
        let (submissions, next) = part(submissions, INBOX_PAGE, |submission| submission.id);
        Ok(Inbox {
            submissions,
            next,
            unread: self.store.unread_submissions().await?,
            retention: self.store.retention().await?,
        })
    }

    /// How many are unread, without fetching any.
    pub async fn unread(&self, actor: &Actor) -> Result<u32, Error> {
        actor.require(Role::Publisher)?;
        Ok(self.store.unread_submissions().await?)
    }

    pub async fn mark_submission(&self, actor: &Actor, id: i64, read: bool) -> Result<(), Error> {
        actor.require(Role::Publisher)?;
        found(self.store.mark_submission(id, read).await?)
    }

    /// Deletes it forever: it is personal data.
    pub async fn delete_submission(&self, actor: &Actor, id: i64) -> Result<(), Error> {
        actor.require(Role::Publisher)?;
        found(self.store.delete_submission(id).await?)
    }

    /// How many submissions that period would already delete.
    pub async fn preview_retention(&self, actor: &Actor, days: u32) -> Result<u32, Error> {
        actor.require(Role::Owner)?;
        check_retention(days)?;
        Ok(self.store.submissions_older_than(days).await?)
    }

    /// Sets the period, deletes whatever is already past it and returns how many. The rest
    /// is deleted later, when the server calls `purge_submissions`.
    pub async fn set_retention(&self, actor: &Actor, days: Option<u32>) -> Result<u64, Error> {
        actor.require(Role::Owner)?;
        days.map(check_retention).transpose()?;
        self.store.set_retention(days, &actor.id).await?;
        Ok(self.store.purge_submissions().await?)
    }
}

fn check_retention(days: u32) -> Result<(), Error> {
    let valid = (1..=MAX_RETENTION_DAYS).contains(&days);
    valid.then_some(()).ok_or(Error::InvalidRetention)
}

fn found(exists: bool) -> Result<(), Error> {
    exists.then_some(()).ok_or(Error::SubmissionNotFound)
}
