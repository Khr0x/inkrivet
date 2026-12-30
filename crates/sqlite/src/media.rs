//! The registered images. Their files live in `inkrivet-storage`.

use std::collections::BTreeSet;

use inkrivet_application::{
    Asset, LibraryImage, LibraryStore, MediaStore, PublicMedia, StoreError,
};

use crate::SqliteStore;

impl SqliteStore {
    /// Registers a media item whose files are already stored.
    pub async fn insert_asset(&self, asset: &Asset, actor: &str) -> Result<(), StoreError> {
        sqlx::query(
            "INSERT INTO assets
               (id, name, original_key, mime, bytes, public_file, width, height,
                thumbnail_file, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&asset.public.id)
        .bind(&asset.name)
        .bind(&asset.original_key)
        .bind(asset.mime)
        .bind(i64::try_from(asset.bytes)?)
        .bind(&asset.public.file)
        .bind(asset.public.width)
        .bind(asset.public.height)
        .bind(&asset.thumbnail_file)
        .bind(actor)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    /// ID and public file of the media items that have no thumbnail.
    pub async fn without_thumbnail(&self) -> Result<Vec<(String, String)>, StoreError> {
        let query = "SELECT id, public_file FROM assets WHERE thumbnail_file IS NULL";
        Ok(sqlx::query_as(query).fetch_all(&self.pool).await?)
    }

    /// Registers the thumbnail of a media item, whose file is already stored.
    pub async fn set_thumbnail(&self, id: &str, file: &str) -> Result<(), StoreError> {
        sqlx::query("UPDATE assets SET thumbnail_file = ? WHERE id = ?")
            .bind(file)
            .bind(id)
            .execute(&self.pool)
            .await?;
        Ok(())
    }
}

impl MediaStore for SqliteStore {
    async fn public_media(&self, ids: &BTreeSet<String>) -> Result<Vec<PublicMedia>, StoreError> {
        let rows: Vec<MediaRow> = sqlx::query_as(
            "SELECT id, public_file, width, height FROM assets
             WHERE id IN (SELECT value FROM json_each(?))",
        )
        .bind(serde_json::to_string(ids)?)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(public_media).collect())
    }

    /// Includes archived ones: it must be possible to publish a restored old version.
    async fn ready_media(&self) -> Result<BTreeSet<String>, StoreError> {
        let ids: Vec<String> = sqlx::query_scalar("SELECT id FROM assets")
            .fetch_all(&self.pool)
            .await?;
        Ok(ids.into_iter().collect())
    }
}

impl LibraryStore for SqliteStore {
    async fn library(
        &self,
        before: Option<&str>,
        limit: u32,
    ) -> Result<Vec<LibraryImage>, StoreError> {
        // `rowid` is the order they were added in. After an unknown image it is NULL and there
        // is nothing, instead of going back to the start.
        let rows: Vec<LibraryRow> = sqlx::query_as(
            "SELECT name, thumbnail_file, id, public_file, width, height FROM assets
             WHERE status = 'ready'
               AND rowid < CASE WHEN ?1 IS NULL THEN 9223372036854775807
                           ELSE (SELECT rowid FROM assets WHERE id = ?1) END
             ORDER BY rowid DESC
             LIMIT ?2",
        )
        .bind(before)
        .bind(limit)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(library_image).collect())
    }

    async fn library_image(&self, id: &str) -> Result<Option<LibraryImage>, StoreError> {
        let row: Option<LibraryRow> = sqlx::query_as(
            "SELECT name, thumbnail_file, id, public_file, width, height FROM assets WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(library_image))
    }
}

type MediaRow = (String, String, u32, u32);

fn public_media((id, file, width, height): MediaRow) -> PublicMedia {
    PublicMedia {
        id,
        file,
        width,
        height,
    }
}

type LibraryRow = (String, Option<String>, String, String, u32, u32);

fn library_image(row: LibraryRow) -> LibraryImage {
    let (name, thumbnail_file, id, file, width, height) = row;
    LibraryImage {
        name,
        public: public_media((id, file, width, height)),
        thumbnail_file,
    }
}
