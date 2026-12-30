//! The draft and the published releases.

use std::num::NonZeroU32;

use inkrivet_application::{Draft, DraftStore, Release, ReleaseStore, StoreError};
use inkrivet_core::Revision;

use crate::SqliteStore;

impl DraftStore for SqliteStore {
    async fn draft(&self) -> Result<Option<Draft>, StoreError> {
        let row: Option<(i64, String)> =
            sqlx::query_as("SELECT draft_rev, draft_json FROM site_state WHERE id = 1")
                .fetch_optional(&self.pool)
                .await?;
        row.map(|(rev, json)| {
            Ok(Draft {
                revision: revision(rev)?,
                json,
            })
        })
        .transpose()
    }

    async fn initialize(&self, json: &str, actor: &str) -> Result<bool, StoreError> {
        let result = sqlx::query(
            "INSERT INTO site_state (id, draft_rev, draft_json, updated_by)
             VALUES (1, 1, ?, ?)
             ON CONFLICT(id) DO NOTHING",
        )
        .bind(json)
        .bind(actor)
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected() == 1)
    }

    async fn save_if_revision(
        &self,
        expected: Revision,
        json: &str,
        actor: &str,
    ) -> Result<Option<Revision>, StoreError> {
        let rev: Option<i64> = sqlx::query_scalar(
            "UPDATE site_state
             SET draft_json = ?, draft_rev = draft_rev + 1,
                 updated_by = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = 1 AND draft_rev = ?
             RETURNING draft_rev",
        )
        .bind(json)
        .bind(actor)
        .bind(column(expected))
        .fetch_optional(&self.pool)
        .await?;
        rev.map(revision).transpose()
    }
}

impl ReleaseStore for SqliteStore {
    async fn insert_from_draft(
        &self,
        revision: Revision,
        actor: &str,
        keep: Option<NonZeroU32>,
    ) -> Result<bool, StoreError> {
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let result = sqlx::query(
            "INSERT INTO releases (source_rev, document_json, published_by)
             SELECT draft_rev, draft_json, ?
             FROM site_state
             WHERE id = 1 AND draft_rev = ?
             ON CONFLICT(source_rev) DO NOTHING",
        )
        .bind(actor)
        .bind(column(revision))
        .execute(&mut *tx)
        .await?;
        let inserted = result.rows_affected() == 1;
        if let Some(keep) = keep.filter(|_| inserted) {
            // The first one beyond the limit. If there is none it is NULL, and nothing is deleted.
            sqlx::query(
                "DELETE FROM releases WHERE source_rev <=
                   (SELECT source_rev FROM releases ORDER BY source_rev DESC LIMIT 1 OFFSET ?)",
            )
            .bind(keep.get())
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(inserted)
    }

    async fn active_revision(&self) -> Result<Option<Revision>, StoreError> {
        let rev: Option<i64> =
            sqlx::query_scalar("SELECT source_rev FROM releases ORDER BY source_rev DESC LIMIT 1")
                .fetch_optional(&self.pool)
                .await?;
        rev.map(revision).transpose()
    }

    async fn releases(
        &self,
        before: Option<Revision>,
        limit: u32,
    ) -> Result<Vec<Release>, StoreError> {
        let rows: Vec<(i64, String, Option<String>)> = sqlx::query_as(
            "SELECT releases.source_rev,
                    strftime('%Y-%m-%dT%H:%M:%SZ', releases.published_at),
                    credentials.email
             FROM releases
             LEFT JOIN credentials ON credentials.user_id = releases.published_by
             WHERE releases.source_rev < ?
             ORDER BY releases.source_rev DESC
             LIMIT ?",
        )
        .bind(before.map_or(i64::MAX, column))
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;
        let rows = rows.into_iter();
        rows.map(|(rev, published_at, published_by)| {
            Ok(Release {
                revision: revision(rev)?,
                published_at,
                published_by,
            })
        })
        .collect()
    }

    async fn document_at(&self, revision: Revision) -> Result<Option<String>, StoreError> {
        Ok(
            sqlx::query_scalar("SELECT document_json FROM releases WHERE source_rev = ?")
                .bind(column(revision))
                .fetch_optional(&self.pool)
                .await?,
        )
    }
}

fn revision(value: i64) -> Result<Revision, StoreError> {
    Ok(Revision::try_from(u64::try_from(value)?)?)
}

fn column(revision: Revision) -> i64 {
    // `Revision::MAX` is 2^53 - 1, so it always fits.
    revision.get() as i64
}
