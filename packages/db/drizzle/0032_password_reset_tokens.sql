-- Password reset tokens for the internal forgot/reset-password flow.
-- Only token hashes are stored; raw tokens travel out-of-band (email provider
-- or administrator handoff) and are never written to the database or logs.

CREATE TABLE public.password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_reset_tokens_user_idx ON public.password_reset_tokens(user_id);

ALTER TABLE public.password_reset_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY password_reset_tokens_internal_access ON public.password_reset_tokens
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');

REVOKE ALL PRIVILEGES ON TABLE public.password_reset_tokens FROM PUBLIC, anon, authenticated;
