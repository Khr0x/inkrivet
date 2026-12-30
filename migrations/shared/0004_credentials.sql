-- Access of each account. No password until it accepts its invitation.
CREATE TABLE credentials (
  user_id TEXT PRIMARY KEY REFERENCES users (id),
  email TEXT NOT NULL UNIQUE, -- normalized to lowercase
  password_hash TEXT
);

-- Single use: accepting it deletes it. Stores the hash of the token, never the token.
CREATE TABLE invitations (
  user_id TEXT PRIMARY KEY REFERENCES users (id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL -- Unix seconds
);
