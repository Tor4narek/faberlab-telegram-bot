CREATE TABLE IF NOT EXISTS workspace_post_templates (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  document jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
