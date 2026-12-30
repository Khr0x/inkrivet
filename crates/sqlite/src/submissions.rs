//! What visitors send and how long it is kept.

use inkrivet_application::{NewSubmission, StoreError, Submission, SubmissionStore};

use crate::SqliteStore;

impl SubmissionStore for SqliteStore {
    async fn insert_submission(&self, submission: &NewSubmission) -> Result<(), StoreError> {
        sqlx::query(
            "INSERT INTO form_submissions
               (submission_key, form_id, form_label, page_path, answers_json)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(submission_key) DO NOTHING",
        )
        .bind(&submission.key)
        .bind(&submission.form_id)
        .bind(&submission.form)
        .bind(&submission.page)
        .bind(serde_json::to_string(&submission.answers)?)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn submissions(
        &self,
        before: Option<i64>,
        limit: u32,
    ) -> Result<Vec<Submission>, StoreError> {
        let rows: Vec<(i64, String, String, String, bool, String)> = sqlx::query_as(
            "SELECT id, strftime('%Y-%m-%dT%H:%M:%SZ', created_at), form_label, page_path,
                    read_at IS NOT NULL, answers_json
             FROM form_submissions
             WHERE id < ?
             ORDER BY id DESC
             LIMIT ?",
        )
        .bind(before.unwrap_or(i64::MAX))
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;
        let rows = rows.into_iter();
        rows.map(|(id, sent_at, form, page, read, answers)| {
            Ok(Submission {
                id,
                sent_at,
                form,
                page,
                read,
                answers: serde_json::from_str(&answers)?,
            })
        })
        .collect()
    }

    async fn unread_submissions(&self) -> Result<u32, StoreError> {
        let query = "SELECT count(*) FROM form_submissions WHERE read_at IS NULL";
        Ok(sqlx::query_scalar(query).fetch_one(&self.pool).await?)
    }

    async fn mark_submission(&self, id: i64, read: bool) -> Result<bool, StoreError> {
        let result = sqlx::query(
            "UPDATE form_submissions
             SET read_at = CASE WHEN ? THEN coalesce(read_at, CURRENT_TIMESTAMP) END
             WHERE id = ?",
        )
        .bind(read)
        .bind(id)
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected() == 1)
    }

    async fn delete_submission(&self, id: i64) -> Result<bool, StoreError> {
        let result = sqlx::query("DELETE FROM form_submissions WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(result.rows_affected() == 1)
    }

    async fn retention(&self) -> Result<Option<u32>, StoreError> {
        let days: Option<Option<u32>> =
            sqlx::query_scalar("SELECT retention_days FROM form_settings WHERE id = 1")
                .fetch_optional(&self.pool)
                .await?;
        Ok(days.flatten())
    }

    async fn set_retention(&self, days: Option<u32>, actor: &str) -> Result<(), StoreError> {
        sqlx::query(
            "INSERT INTO form_settings (id, retention_days, updated_by) VALUES (1, ?, ?)
             ON CONFLICT(id) DO UPDATE
             SET retention_days = excluded.retention_days, updated_by = excluded.updated_by,
                 updated_at = CURRENT_TIMESTAMP",
        )
        .bind(days)
        .bind(actor)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn submissions_older_than(&self, days: u32) -> Result<u32, StoreError> {
        Ok(sqlx::query_scalar(
            "SELECT count(*) FROM form_submissions
             WHERE created_at <= datetime('now', '-' || ? || ' days')",
        )
        .bind(days)
        .fetch_one(&self.pool)
        .await?)
    }

    async fn purge_submissions(&self) -> Result<u64, StoreError> {
        // Without a limit the date is NULL, and no comparison holds with NULL. It is read
        // right here so that one that was just changed is not applied.
        let result = sqlx::query(
            "DELETE FROM form_submissions
             WHERE created_at <= datetime('now', '-' ||
               (SELECT retention_days FROM form_settings WHERE id = 1) || ' days')",
        )
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected())
    }
}
