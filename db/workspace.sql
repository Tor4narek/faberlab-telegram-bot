CREATE TABLE IF NOT EXISTS workspace_posts (
 id uuid PRIMARY KEY, origin text NOT NULL CHECK(origin IN ('manual','dot','legacy')),
 source_id uuid, source_revision integer, revision integer NOT NULL DEFAULT 1,
 document jsonb NOT NULL, suggested jsonb, modified boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(origin,source_id)
);
CREATE INDEX IF NOT EXISTS workspace_posts_updated_idx ON workspace_posts(updated_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS workspace_post_versions (
 post_id uuid NOT NULL REFERENCES workspace_posts(id), revision integer NOT NULL,
 document jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(post_id,revision)
);
CREATE TABLE IF NOT EXISTS workspace_media (
 id uuid PRIMARY KEY, digest text NOT NULL UNIQUE, mime text NOT NULL, width integer NOT NULL,
 height integer NOT NULL, content bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS workspace_deliveries (
 id uuid PRIMARY KEY, post_id uuid NOT NULL REFERENCES workspace_posts(id), revision integer NOT NULL,
 target text NOT NULL, platform text NOT NULL, plan_hash text NOT NULL, snapshot jsonb NOT NULL,
 status text NOT NULL CHECK(status IN ('sending','sent','unknown','rejected')),
 external_id text, error text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_delivery_active_idx ON workspace_deliveries(post_id,target)
 WHERE status IN ('sending','sent','unknown');
ALTER TABLE workspace_deliveries ADD COLUMN IF NOT EXISTS started_at timestamptz;
CREATE TABLE IF NOT EXISTS workspace_publish_requests (
 key text PRIMARY KEY, request_hash text NOT NULL,
 delivery_id uuid NOT NULL REFERENCES workspace_deliveries(id)
);
CREATE TABLE IF NOT EXISTS workspace_events (
 id uuid PRIMARY KEY, type text NOT NULL, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_cover_request_idx ON workspace_events
 ((payload->>'postId'),(payload->>'sourceRevision')) WHERE type='cover.requested';
CREATE TABLE IF NOT EXISTS workspace_event_runs (
 event_id uuid NOT NULL REFERENCES workspace_events(id), handler text NOT NULL, status text NOT NULL,
 attempts integer NOT NULL DEFAULT 0, lease_until timestamptz, next_at timestamptz NOT NULL DEFAULT now(),
 error text, PRIMARY KEY(event_id,handler)
);
CREATE TABLE IF NOT EXISTS workspace_requests (
 key text PRIMARY KEY, post_id uuid NOT NULL REFERENCES workspace_posts(id), request_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_notifications (
 post_id uuid PRIMARY KEY REFERENCES workspace_posts(id), chat_id text NOT NULL,
 topic_id bigint, message_id bigint, media_id uuid, revision integer NOT NULL DEFAULT 0,
 status text NOT NULL DEFAULT 'pending', lease_until timestamptz, error text
);
CREATE TABLE IF NOT EXISTS workspace_publication_settings (
 id text PRIMARY KEY, test_channel text, tested_at timestamptz,
 rich_enabled boolean NOT NULL DEFAULT false
);
