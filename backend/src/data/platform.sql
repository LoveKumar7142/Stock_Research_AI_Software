CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','user')),
  active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS user_sessions (
  hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), csrf TEXT NOT NULL,
  created_at INTEGER NOT NULL, seen_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS session_owner ON user_sessions(user_id);
CREATE TABLE IF NOT EXISTS platform_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS auth_attempts (key TEXT PRIMARY KEY, count INTEGER NOT NULL, since INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reset_tokens (
  hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS access_tokens (
  id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL, scopes TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_used INTEGER
);
CREATE TABLE IF NOT EXISTS usage_daily (
  user_id TEXT NOT NULL REFERENCES users(id), day TEXT NOT NULL, calls INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(user_id,day)
);
CREATE TABLE IF NOT EXISTS provider_usage_daily (
  day TEXT PRIMARY KEY, calls INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS audit_events (
  id INTEGER PRIMARY KEY, user_id TEXT REFERENCES users(id), kind TEXT NOT NULL, detail TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
  hash TEXT NOT NULL, format TEXT NOT NULL, status TEXT NOT NULL, issue TEXT,
  characters INTEGER NOT NULL, chunk_count INTEGER NOT NULL, embedding_model TEXT, created_at INTEGER NOT NULL,
  UNIQUE(user_id,hash)
);
CREATE INDEX IF NOT EXISTS document_owner ON documents(user_id);
CREATE TABLE IF NOT EXISTS document_chunks (
  id INTEGER PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id), ordinal INTEGER NOT NULL, page INTEGER,
  text TEXT NOT NULL, vector TEXT, model TEXT, UNIQUE(document_id,ordinal)
);
CREATE INDEX IF NOT EXISTS chunk_owner ON document_chunks(user_id,document_id);
CREATE VIRTUAL TABLE IF NOT EXISTS chunk_search USING fts5(text, tokenize='unicode61');
CREATE TRIGGER IF NOT EXISTS chunk_insert AFTER INSERT ON document_chunks BEGIN
  INSERT INTO chunk_search(rowid,text) VALUES(new.id,new.text);
END;
CREATE TRIGGER IF NOT EXISTS chunk_delete AFTER DELETE ON document_chunks BEGIN
  DELETE FROM chunk_search WHERE rowid=old.id;
END;
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL, content TEXT NOT NULL, sources TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_owner ON conversations(user_id,updated_at);
CREATE TABLE IF NOT EXISTS action_proposals (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), tool TEXT NOT NULL, arguments TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', result TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS research_jobs (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL,
  config TEXT NOT NULL, trigger TEXT NOT NULL, time_ist TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
  next_at INTEGER NOT NULL, last_revision INTEGER NOT NULL DEFAULT -1, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS job_owner ON research_jobs(user_id);
CREATE TABLE IF NOT EXISTS research_runs (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES research_jobs(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id), run_key TEXT NOT NULL, state TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, lease_until INTEGER, available_at INTEGER NOT NULL,
  report TEXT, issue TEXT, created_at INTEGER NOT NULL, finished_at INTEGER, UNIQUE(job_id,run_key)
);
CREATE INDEX IF NOT EXISTS run_queue ON research_runs(state,available_at);
