CREATE TABLE IF NOT EXISTS dot_handoffs (
  task_id uuid PRIMARY KEY REFERENCES dot_tasks(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('sending','sent','failed','unknown')),
  message_id text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
