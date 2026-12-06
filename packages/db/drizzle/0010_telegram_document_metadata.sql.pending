-- Telegram references and quarantined channel imports.
-- File bytes remain in the existing private object storage until the full migration is tested.
CREATE TABLE telegram_file_refs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_version_id uuid NOT NULL UNIQUE REFERENCES document_versions(id) ON DELETE RESTRICT,
  chat_id text NOT NULL,
  message_id bigint NOT NULL,
  file_id text NOT NULL,
  file_unique_id text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size bigint NOT NULL CHECK (file_size > 0),
  checksum text NOT NULL,
  sync_status text NOT NULL DEFAULT 'synced',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT telegram_file_refs_message_unique UNIQUE (chat_id, message_id)
);
CREATE INDEX telegram_file_refs_unique_file_idx ON telegram_file_refs(file_unique_id);

CREATE TABLE telegram_inbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id text NOT NULL,
  message_id bigint NOT NULL,
  file_id text NOT NULL,
  file_unique_id text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size bigint NOT NULL CHECK (file_size > 0),
  caption text,
  message_date timestamptz,
  raw_update jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending_review',
  document_id uuid REFERENCES documents(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CONSTRAINT telegram_inbox_message_unique UNIQUE (chat_id, message_id)
);
CREATE INDEX telegram_inbox_status_received_idx ON telegram_inbox(status, received_at);
CREATE INDEX telegram_inbox_unique_file_idx ON telegram_inbox(file_unique_id);

ALTER TABLE telegram_file_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE telegram_file_refs FORCE ROW LEVEL SECURITY;
ALTER TABLE telegram_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE telegram_inbox FORCE ROW LEVEL SECURITY;
