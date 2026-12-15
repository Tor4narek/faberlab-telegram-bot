CREATE TABLE IF NOT EXISTS drafts (
  id uuid PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  payload_hash text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','archived','publishing','published','publication_unknown')),
  render_status text NOT NULL DEFAULT 'pending' CHECK (render_status IN ('pending','running','ready','fallback','failed')),
  revision integer NOT NULL DEFAULT 1,
  cover_revision integer NOT NULL DEFAULT 0,
  template_version text NOT NULL DEFAULT 'figma-264-879-v1',
  image_file_id text,
  preview_message_id bigint,
  editor_message_id bigint,
  publication_message_id bigint,
  publication_actor bigint,
  publication_attempt_id uuid,
  publication_started_at timestamptz,
  published_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS drafts_queue_idx ON drafts(status, created_at DESC);
CREATE TABLE IF NOT EXISTS jobs (
  id uuid PRIMARY KEY,
  type text NOT NULL CHECK (type IN ('render','notify')),
  draft_id uuid NOT NULL REFERENCES drafts(id),
  input_revision integer NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','done','failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobs_due_idx ON jobs(status, next_attempt_at);
CREATE TABLE IF NOT EXISTS publications (
  id uuid PRIMARY KEY,
  draft_id uuid NOT NULL REFERENCES drafts(id),
  revision integer NOT NULL,
  status text NOT NULL CHECK (status IN ('sending','published','unknown','rejected')),
  channel_id text NOT NULL,
  message_id bigint,
  actor_id bigint NOT NULL,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS publications_draft_idx ON publications(draft_id,created_at DESC);
CREATE TABLE IF NOT EXISTS edit_sessions (
  user_id bigint PRIMARY KEY,
  chat_id bigint NOT NULL,
  prompt_message_id bigint NOT NULL,
  draft_id uuid NOT NULL REFERENCES drafts(id),
  base_revision integer NOT NULL,
  kind text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS telegram_updates (
  update_id bigint PRIMARY KEY,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing','done')),
  lease_until timestamptz NOT NULL DEFAULT now() + interval '2 minutes',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_events (
  id uuid PRIMARY KEY,
  draft_id uuid REFERENCES drafts(id),
  actor_id bigint,
  action text NOT NULL,
  revision integer,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS api_usage (
  key_hash text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL,
  PRIMARY KEY (key_hash, window_start)
);
CREATE TABLE IF NOT EXISTS discovered_chats (
  chat_id bigint PRIMARY KEY,
  chat_type text NOT NULL,
  title text,
  username text,
  bot_status text,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS editor_topics (
  chat_id bigint PRIMARY KEY,
  topic_id bigint
);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS editor_thread_id bigint;
ALTER TABLE edit_sessions ADD COLUMN IF NOT EXISTS panel_message_id bigint;
ALTER TABLE edit_sessions ADD COLUMN IF NOT EXISTS panel_filter text;
ALTER TABLE edit_sessions ADD COLUMN IF NOT EXISTS panel_offset integer;
