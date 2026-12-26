CREATE TABLE IF NOT EXISTS dot_handoffs (
  task_id uuid PRIMARY KEY REFERENCES dot_tasks(id) ON DELETE CASCADE,
  status text NOT NULL CHECK (status IN ('pending','sending','sent','failed','unknown')),
  message_id text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='dot_handoffs'::regclass
  AND conname='dot_handoffs_status_check' AND pg_get_constraintdef(oid) NOT LIKE '%pending%') THEN
  ALTER TABLE dot_handoffs DROP CONSTRAINT dot_handoffs_status_check;
  ALTER TABLE dot_handoffs ADD CONSTRAINT dot_handoffs_status_check
    CHECK(status IN ('pending','sending','sent','failed','unknown'));
 END IF;
END $$;
