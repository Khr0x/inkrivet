//! The sections kept to use them again.

use inkrivet_application::{SectionStore, StoreError, StoredSection};

use crate::SqliteStore;

impl SectionStore for SqliteStore {
    async fn sections(&self) -> Result<Vec<StoredSection>, StoreError> {
        let query = "SELECT id, name, block_json FROM saved_sections ORDER BY id DESC";
        let rows: Vec<(i64, String, String)> = sqlx::query_as(query).fetch_all(&self.pool).await?;
        let rows = rows.into_iter();
        Ok(rows
            .map(|(id, name, json)| StoredSection { id, name, json })
            .collect())
    }

    async fn insert_section(
        &self,
        name: &str,
        json: &str,
        actor: &str,
        max: u32,
    ) -> Result<Option<i64>, StoreError> {
        Ok(sqlx::query_scalar(
            "INSERT INTO saved_sections (name, block_json, created_by)
             SELECT ?, ?, ? WHERE (SELECT count(*) FROM saved_sections) < ?
             RETURNING id",
        )
        .bind(name)
        .bind(json)
        .bind(actor)
        .bind(max)
        .fetch_optional(&self.pool)
        .await?)
    }

    async fn rename_section(&self, id: i64, name: &str) -> Result<bool, StoreError> {
        let result = sqlx::query("UPDATE saved_sections SET name = ? WHERE id = ?")
            .bind(name)
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(result.rows_affected() == 1)
    }

    async fn delete_section(&self, id: i64) -> Result<bool, StoreError> {
        let result = sqlx::query("DELETE FROM saved_sections WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(result.rows_affected() == 1)
    }
}
