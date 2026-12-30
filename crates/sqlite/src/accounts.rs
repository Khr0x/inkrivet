//! Accounts, invitations and sessions.

use inkrivet_application::{
    Account, AccountStore, Actor, Credential, INVITATION_SECONDS, SESSION_IDLE_SECONDS,
    SESSION_MAX_SECONDS, SessionStore, StoreError,
};
use inkrivet_core::Role;

use crate::SqliteStore;

impl SessionStore for SqliteStore {
    async fn account_by_session(&self, session: &str) -> Result<Option<Account>, StoreError> {
        let row: Option<(String, String, String)> = sqlx::query_as(
            "SELECT users.id, users.role, credentials.email
             FROM sessions
             JOIN users ON users.id = sessions.user_id
             JOIN credentials ON credentials.user_id = users.id
             WHERE sessions.token_hash = ?
               AND sessions.revoked_at IS NULL
               AND sessions.expires_at > unixepoch()
               AND users.active = 1",
        )
        .bind(session)
        .fetch_optional(&self.pool)
        .await?;
        row.map(|(id, role, email)| {
            let role = match role.as_str() {
                "editor" => Role::Editor,
                "publisher" => Role::Publisher,
                "owner" => Role::Owner,
                _ => return Err(format!("unknown role in the database: {role}").into()),
            };
            Ok(Account {
                actor: Actor { id, role },
                email,
            })
        })
        .transpose()
    }

    async fn renew_session(&self, session: &str) -> Result<(), StoreError> {
        sqlx::query(
            "UPDATE sessions
             SET expires_at = max(expires_at,
                                  min(unixepoch() + ?, unixepoch(created_at) + ?))
             WHERE token_hash = ? AND expires_at > unixepoch()",
        )
        .bind(SESSION_IDLE_SECONDS)
        .bind(SESSION_MAX_SECONDS)
        .bind(session)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn revoke_session(&self, session: &str) -> Result<(), StoreError> {
        sqlx::query(
            "UPDATE sessions SET revoked_at = unixepoch()
             WHERE token_hash = ? AND revoked_at IS NULL",
        )
        .bind(session)
        .execute(&self.pool)
        .await?;
        Ok(())
    }
}

impl AccountStore for SqliteStore {
    async fn invite(
        &self,
        email: &str,
        role: Option<Role>,
        new_user_id: &str,
        invitation: &str,
    ) -> Result<bool, StoreError> {
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let existing: Option<(String, bool)> = sqlx::query_as(
            "SELECT users.id, users.active
             FROM credentials JOIN users ON users.id = credentials.user_id
             WHERE credentials.email = ?",
        )
        .bind(email)
        .fetch_optional(&mut *tx)
        .await?;
        let user_id = match existing {
            Some((_, false)) => return Ok(false),
            Some((id, true)) => {
                if let Some(role) = role {
                    sqlx::query("UPDATE users SET role = ? WHERE id = ?")
                        .bind(role_name(role))
                        .bind(&id)
                        .execute(&mut *tx)
                        .await?;
                }
                id
            }
            None => {
                sqlx::query("INSERT INTO users (id, role) VALUES (?, ?)")
                    .bind(new_user_id)
                    .bind(role_name(role.unwrap_or(Role::Owner)))
                    .execute(&mut *tx)
                    .await?;
                sqlx::query("INSERT INTO credentials (user_id, email) VALUES (?, ?)")
                    .bind(new_user_id)
                    .bind(email)
                    .execute(&mut *tx)
                    .await?;
                new_user_id.into()
            }
        };
        sqlx::query(
            "INSERT INTO invitations (user_id, token_hash, expires_at)
             VALUES (?, ?, unixepoch() + ?)
             ON CONFLICT(user_id) DO UPDATE
             SET token_hash = excluded.token_hash, expires_at = excluded.expires_at",
        )
        .bind(user_id)
        .bind(invitation)
        .bind(INVITATION_SECONDS)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(true)
    }

    async fn invited_email(&self, invitation: &str) -> Result<Option<String>, StoreError> {
        Ok(sqlx::query_scalar(
            "SELECT credentials.email
             FROM invitations
             JOIN credentials ON credentials.user_id = invitations.user_id
             JOIN users ON users.id = invitations.user_id
             WHERE invitations.token_hash = ?
               AND invitations.expires_at > unixepoch()
               AND users.active = 1",
        )
        .bind(invitation)
        .fetch_optional(&self.pool)
        .await?)
    }

    async fn accept_invitation(
        &self,
        invitation: &str,
        password_hash: &str,
        session: &str,
    ) -> Result<bool, StoreError> {
        let mut tx = self.pool.begin_with("BEGIN IMMEDIATE").await?;
        let user_id: Option<String> = sqlx::query_scalar(
            "DELETE FROM invitations
             WHERE token_hash = ?
               AND expires_at > unixepoch()
               AND user_id IN (SELECT id FROM users WHERE active = 1)
             RETURNING user_id",
        )
        .bind(invitation)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(user_id) = user_id else {
            return Ok(false);
        };
        sqlx::query("UPDATE credentials SET password_hash = ? WHERE user_id = ?")
            .bind(password_hash)
            .bind(&user_id)
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "UPDATE sessions SET revoked_at = unixepoch()
             WHERE user_id = ? AND revoked_at IS NULL",
        )
        .bind(&user_id)
        .execute(&mut *tx)
        .await?;
        sqlx::query(
            "INSERT INTO sessions (token_hash, user_id, expires_at)
             VALUES (?, ?, unixepoch() + ?)",
        )
        .bind(session)
        .bind(&user_id)
        .bind(SESSION_IDLE_SECONDS)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(true)
    }

    async fn credential(&self, email: &str) -> Result<Option<Credential>, StoreError> {
        let row: Option<(String, String)> = sqlx::query_as(
            "SELECT credentials.user_id, credentials.password_hash
             FROM credentials JOIN users ON users.id = credentials.user_id
             WHERE credentials.email = ?
               AND credentials.password_hash IS NOT NULL
               AND users.active = 1",
        )
        .bind(email)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|(user_id, password_hash)| Credential {
            user_id,
            password_hash,
        }))
    }

    async fn open_session(
        &self,
        credential: &Credential,
        session: &str,
    ) -> Result<bool, StoreError> {
        // The ones that are no longer valid only take up space.
        sqlx::query("DELETE FROM sessions WHERE user_id = ? AND expires_at <= unixepoch()")
            .bind(&credential.user_id)
            .execute(&self.pool)
            .await?;
        let result = sqlx::query(
            "INSERT INTO sessions (token_hash, user_id, expires_at)
             SELECT ?, user_id, unixepoch() + ?
             FROM credentials WHERE user_id = ? AND password_hash = ?",
        )
        .bind(session)
        .bind(SESSION_IDLE_SECONDS)
        .bind(&credential.user_id)
        .bind(&credential.password_hash)
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected() == 1)
    }
}

fn role_name(role: Role) -> &'static str {
    match role {
        Role::Editor => "editor",
        Role::Publisher => "publisher",
        Role::Owner => "owner",
    }
}
