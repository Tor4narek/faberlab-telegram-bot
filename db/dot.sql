CREATE TABLE IF NOT EXISTS dot_templates (
 id uuid PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dot_tasks (
 id uuid PRIMARY KEY, template_id uuid REFERENCES dot_templates(id), snapshot jsonb NOT NULL,
 inputs jsonb NOT NULL, status text NOT NULL DEFAULT 'new',
 owner text, attempt uuid, lease_until timestamptz, result jsonb, result_hash text,
 revision integer NOT NULL DEFAULT 1, question text, history jsonb NOT NULL DEFAULT '[]',
 settings jsonb NOT NULL DEFAULT '{}', external_id text, delivery text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dot_sessions (
 actor text PRIMARY KEY, data jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS dot_channels (
 id text PRIMARY KEY, label text NOT NULL
);
CREATE TABLE IF NOT EXISTS dot_companies (
 domain text PRIMARY KEY, task_id uuid NOT NULL REFERENCES dot_tasks(id), data jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS dot_assets (
 task_id uuid PRIMARY KEY REFERENCES dot_tasks(id), revision integer NOT NULL, image bytea NOT NULL
);
CREATE TABLE IF NOT EXISTS dot_connections (
 id text PRIMARY KEY, encrypted text NOT NULL
);
CREATE TABLE IF NOT EXISTS dot_publications (
 task_id uuid NOT NULL REFERENCES dot_tasks(id), platform text NOT NULL,
 revision integer NOT NULL, status text NOT NULL, external_id text,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(task_id,platform)
);
CREATE TABLE IF NOT EXISTS dot_screenshots (
 task_id uuid PRIMARY KEY REFERENCES dot_tasks(id), attempt uuid NOT NULL,
 image bytea NOT NULL, filename text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE dot_tasks ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE dot_tasks ADD COLUMN IF NOT EXISTS deleted_by text;
