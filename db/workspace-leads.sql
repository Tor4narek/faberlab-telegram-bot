CREATE TABLE IF NOT EXISTS lead_profile (
  id text PRIMARY KEY, document jsonb NOT NULL, revision integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS leads (
  id uuid PRIMARY KEY, domain text NOT NULL UNIQUE, name text NOT NULL, website text NOT NULL,
  summary text NOT NULL DEFAULT '', fit text NOT NULL DEFAULT '', proposal text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','review','sent','replied','working','closed')),
  owner text NOT NULL DEFAULT '', next_type text, next_date date, next_note text NOT NULL DEFAULT '',
  last_contact_at timestamptz, blocked boolean NOT NULL DEFAULT false, close_reason text NOT NULL DEFAULT '',
  revision integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS lead_domains (
  domain text PRIMARY KEY, lead_id uuid NOT NULL REFERENCES leads(id)
);
CREATE TABLE IF NOT EXISTS lead_research (
  id uuid PRIMARY KEY, lead_id uuid NOT NULL REFERENCES leads(id), task_id uuid NOT NULL REFERENCES dot_tasks(id),
  result_key text NOT NULL, document jsonb NOT NULL, checked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(task_id,result_key)
);
CREATE TABLE IF NOT EXISTS lead_contacts (
  id uuid PRIMARY KEY, lead_id uuid NOT NULL REFERENCES leads(id), email text NOT NULL,
  name text NOT NULL DEFAULT '', role text NOT NULL DEFAULT '', source_url text NOT NULL DEFAULT '',
  source_note text NOT NULL DEFAULT '', checked_at timestamptz, verified boolean NOT NULL DEFAULT false,
  blocked boolean NOT NULL DEFAULT false, UNIQUE(lead_id,email)
);
CREATE TABLE IF NOT EXISTS lead_messages (
  id uuid PRIMARY KEY, lead_id uuid NOT NULL REFERENCES leads(id), contact_id uuid REFERENCES lead_contacts(id),
  subject text NOT NULL DEFAULT '', body text NOT NULL DEFAULT '', revision integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','sending','sent','unknown','failed')),
  sender text, recipient text, message_id text, sent_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS lead_events (
  id uuid PRIMARY KEY, lead_id uuid NOT NULL REFERENCES leads(id), kind text NOT NULL, actor text NOT NULL,
  document jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS leads_next_date_idx ON leads(next_date) WHERE status <> 'closed';
CREATE INDEX IF NOT EXISTS lead_events_lead_idx ON lead_events(lead_id,created_at DESC);
CREATE INDEX IF NOT EXISTS lead_messages_lead_idx ON lead_messages(lead_id,created_at DESC);
CREATE TABLE IF NOT EXISTS lead_pending_matches (
  id uuid PRIMARY KEY, task_id uuid NOT NULL REFERENCES dot_tasks(id), result_key text NOT NULL,
  document jsonb NOT NULL, resolved_lead_id uuid REFERENCES leads(id), created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(task_id,result_key)
);

ALTER TABLE dot_tasks ADD COLUMN IF NOT EXISTS lead_report jsonb;
ALTER TABLE lead_pending_matches ADD COLUMN IF NOT EXISTS dismissed_at timestamptz;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS deleted_by text;
