-- Additive: link quarantined Telegram inbox items to the owning client so the
-- review UI can assign incoming files to a client/entity before import.
-- Existing rows and columns are untouched.

ALTER TABLE public.telegram_inbox
  ADD COLUMN client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL;
CREATE INDEX telegram_inbox_client_idx ON public.telegram_inbox(client_id);

COMMENT ON COLUMN public.telegram_inbox.client_id IS 'Owning client assigned during inbox review; null while the incoming file is unassigned.';
