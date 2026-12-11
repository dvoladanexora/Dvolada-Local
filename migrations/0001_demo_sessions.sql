CREATE TABLE IF NOT EXISTS demo_sessions (token_hash TEXT PRIMARY KEY NOT NULL, account TEXT NOT NULL CHECK (account = 'ADMINNEX'), credential_version TEXT NOT NULL, expires_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_demo_sessions_exp ON demo_sessions(expires_at);
