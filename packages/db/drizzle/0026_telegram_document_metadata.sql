-- Telegram document metadata: file references and quarantined channel imports.
-- Activated as migration 0026 (previously deferred as .sql.pending) so that the
-- telegram_file_refs / telegram_inbox tables used by the API routes exist in the
-- database. Additive only; file bytes remain in the existing private object storage
-- and Telegram remains the synchronized attachment store.

CREATE TABLE public.telegram_file_refs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_version_id uuid NOT NULL UNIQUE REFERENCES public.document_versions(id) ON DELETE RESTRICT,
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
CREATE INDEX telegram_file_refs_unique_file_idx ON public.telegram_file_refs(file_unique_id);

CREATE TABLE public.telegram_inbox (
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
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CONSTRAINT telegram_inbox_message_unique UNIQUE (chat_id, message_id)
);
CREATE INDEX telegram_inbox_status_received_idx ON public.telegram_inbox(status, received_at);
CREATE INDEX telegram_inbox_unique_file_idx ON public.telegram_inbox(file_unique_id);

ALTER TABLE public.telegram_file_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_file_refs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_inbox FORCE ROW LEVEL SECURITY;
