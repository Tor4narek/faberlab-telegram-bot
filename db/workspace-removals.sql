ALTER TABLE dot_tasks ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE dot_tasks ADD COLUMN IF NOT EXISTS deleted_by text;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS deleted_by text;
