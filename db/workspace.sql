CREATE TABLE IF NOT EXISTS workspace_posts (
 id uuid PRIMARY KEY, origin text NOT NULL CHECK(origin IN ('manual','dot','legacy')),
 source_id uuid, source_revision integer, revision integer NOT NULL DEFAULT 1,
 document jsonb NOT NULL, suggested jsonb, modified boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(), removed_at timestamptz, UNIQUE(origin,source_id)
);
CREATE INDEX IF NOT EXISTS workspace_posts_updated_idx ON workspace_posts(updated_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS workspace_post_versions (
 post_id uuid NOT NULL REFERENCES workspace_posts(id), revision integer NOT NULL,
 document jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(post_id,revision)
);
ALTER TABLE workspace_post_versions ADD COLUMN IF NOT EXISTS content_changed boolean NOT NULL DEFAULT true;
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
ALTER TABLE workspace_posts ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false;
ALTER TABLE workspace_posts ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;
ALTER TABLE workspace_deliveries ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
CREATE TABLE IF NOT EXISTS workspace_assets (
 id uuid PRIMARY KEY, pathname text NOT NULL UNIQUE, mime text NOT NULL, filename text NOT NULL,
 size bigint NOT NULL, digest text NOT NULL, status text NOT NULL DEFAULT 'ready',
 original_id uuid, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS workspace_schedules (
 id uuid PRIMARY KEY, post_id uuid NOT NULL REFERENCES workspace_posts(id), revision integer NOT NULL,
 target text NOT NULL, plan_hash text NOT NULL, run_at timestamptz NOT NULL,
 status text NOT NULL CHECK(status IN ('scheduled','cancelled','running','sent','failed','unknown')),
 generation integer NOT NULL DEFAULT 1, workflow_id text, delivery_id uuid, error text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_schedule_active_idx ON workspace_schedules(post_id,target)
 WHERE status IN ('scheduled','running','unknown');
CREATE TABLE IF NOT EXISTS workspace_message_operations (
 id uuid PRIMARY KEY, delivery_id uuid NOT NULL REFERENCES workspace_deliveries(id), revision integer NOT NULL,
 action text NOT NULL, status text NOT NULL, error text, created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE workspace_message_operations ADD COLUMN IF NOT EXISTS snapshot jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS workspace_message_operation_active_idx ON workspace_message_operations(delivery_id)
 WHERE status IN ('working','unknown');
CREATE TABLE IF NOT EXISTS workspace_members (
 telegram_id bigint PRIMARY KEY, display_name text, role text NOT NULL CHECK(role IN ('owner','editor')),
 active boolean NOT NULL DEFAULT true, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS workspace_channel_grants (
 telegram_id bigint NOT NULL REFERENCES workspace_members(telegram_id), target text NOT NULL,
 PRIMARY KEY(telegram_id,target)
);
ALTER TABLE workspace_assets ADD COLUMN IF NOT EXISTS owner_telegram_id bigint;
ALTER TABLE workspace_media ADD COLUMN IF NOT EXISTS owner_telegram_id bigint;
CREATE TABLE IF NOT EXISTS workspace_asset_owners (
 asset_id uuid NOT NULL, telegram_id bigint NOT NULL, PRIMARY KEY(asset_id,telegram_id)
);
CREATE TABLE IF NOT EXISTS workspace_uploads (
 pathname text PRIMARY KEY, actor text NOT NULL, metadata jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS workspace_emoji_packs (
 name text PRIMARY KEY, title text NOT NULL, items jsonb NOT NULL,
 position integer NOT NULL DEFAULT 0, hidden boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE workspace_schedules ADD COLUMN IF NOT EXISTS requested_by text;
ALTER TABLE workspace_schedules ADD COLUMN IF NOT EXISTS time_zone text;
ALTER TABLE workspace_schedules ADD COLUMN IF NOT EXISTS source_revision integer;
ALTER TABLE workspace_deliveries ADD COLUMN IF NOT EXISTS approved_by text;
CREATE TABLE IF NOT EXISTS workspace_bots (
 id uuid PRIMARY KEY, telegram_bot_id bigint UNIQUE NOT NULL, username text NOT NULL,
 owner_telegram_id bigint NOT NULL, encrypted text NOT NULL, status text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS workspace_bot_channels (
 target text PRIMARY KEY, bot_id uuid NOT NULL REFERENCES workspace_bots(id)
);
CREATE TABLE IF NOT EXISTS workspace_bot_updates (
 bot_id uuid NOT NULL REFERENCES workspace_bots(id), update_id bigint NOT NULL,
 PRIMARY KEY(bot_id,update_id)
);
ALTER TABLE workspace_posts ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES workspace_bots(id);
ALTER TABLE workspace_bots ADD COLUMN IF NOT EXISTS test_channel text;
ALTER TABLE workspace_bots ADD COLUMN IF NOT EXISTS tested_at timestamptz;
ALTER TABLE workspace_bots ADD COLUMN IF NOT EXISTS rich_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS workspace_emoji_sets (
 name text PRIMARY KEY, workspace_id uuid REFERENCES workspace_bots(id), owner_telegram_id bigint NOT NULL,
 title text NOT NULL, items jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS workspace_emoji_conversions (
 id uuid PRIMARY KEY, set_name text NOT NULL, status text NOT NULL, result jsonb, created_at timestamptz NOT NULL DEFAULT now()
);

-- Conservative candidate index. The access layer verifies actual asset fields.
CREATE OR REPLACE FUNCTION workspace_document_refs(doc jsonb) RETURNS text[]
LANGUAGE sql IMMUTABLE STRICT AS $$
 SELECT ARRAY(SELECT lower(m[1]) FROM regexp_matches(doc::text,'([0-9a-fA-F-]{36})','g') AS m)
$$;
CREATE INDEX IF NOT EXISTS workspace_document_refs_idx ON workspace_posts USING gin(workspace_document_refs(document));
