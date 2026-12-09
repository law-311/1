-- Client contact persons and branches. Additive only.
-- RLS is enabled with restrictive tenant policies (no read/write-for-all).
-- The application server role accesses rows inside withTenantScope, which
-- sets app.user_type / app.client_id; direct API roles have no privileges.

CREATE TABLE public.client_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  job_title text,
  phone text,
  email text,
  notes text,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_contacts_client_idx ON public.client_contacts(client_id);

CREATE TABLE public.client_branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  branch_name text NOT NULL,
  governorate text,
  city text,
  street text,
  phone text,
  email text,
  is_head_office boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_branches_client_idx ON public.client_branches(client_id);

ALTER TABLE public.client_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_branches ENABLE ROW LEVEL SECURITY;

CREATE POLICY client_contacts_internal_access ON public.client_contacts
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY client_contacts_client_access ON public.client_contacts
  USING (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  )
  WITH CHECK (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  );

CREATE POLICY client_branches_internal_access ON public.client_branches
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY client_branches_client_access ON public.client_branches
  USING (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  )
  WITH CHECK (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  );

REVOKE ALL PRIVILEGES ON TABLE public.client_contacts FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.client_branches FROM PUBLIC, anon, authenticated;
