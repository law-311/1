-- RLS expansion for operational tables (additive, non-destructive).
--
-- Background: the application runs on its authenticated Next.js server through
-- DATABASE_URL (postgres role) and scopes every query with withTenantScope,
-- which sets app.user_type / app.client_id. anon/authenticated hold no table
-- privileges (see 0010). Policies below are defense-in-depth: restrictive
-- tenant policies per operational table, never read/write-for-all.
--
-- A: tables that had neither ENABLE nor any policy.
-- B: tables that had policies but were never ENABLEd (policies were inert).
-- C: tables that are ENABLEd but had no policy (owner bypass only).
-- D: Telegram tables are FORCE RLS without any policy; add explicit
--    internal-only policies so access is deliberate (server role only).

-- ---------- A: previously uncovered operational tables ----------
ALTER TABLE public.client_accounting_parties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_tax_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_tax_obligations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_tax_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY client_accounting_parties_internal_access ON public.client_accounting_parties
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY client_accounting_parties_client_access ON public.client_accounting_parties
  USING (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  )
  WITH CHECK (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  );

CREATE POLICY client_inventory_items_internal_access ON public.client_inventory_items
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY client_inventory_items_client_access ON public.client_inventory_items
  USING (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  )
  WITH CHECK (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  );

CREATE POLICY client_inventory_movements_internal_access ON public.client_inventory_movements
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY client_inventory_movements_client_access ON public.client_inventory_movements
  USING (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  )
  WITH CHECK (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  );

CREATE POLICY client_tax_notices_internal_access ON public.client_tax_notices
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY client_tax_notices_client_access ON public.client_tax_notices
  USING (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  )
  WITH CHECK (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  );

CREATE POLICY client_tax_obligations_internal_access ON public.client_tax_obligations
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY client_tax_obligations_client_access ON public.client_tax_obligations
  USING (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  )
  WITH CHECK (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  );

CREATE POLICY client_tax_profiles_internal_access ON public.client_tax_profiles
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY client_tax_profiles_client_access ON public.client_tax_profiles
  USING (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  )
  WITH CHECK (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  );

REVOKE ALL PRIVILEGES ON TABLE public.client_accounting_parties FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.client_inventory_items FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.client_inventory_movements FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.client_tax_notices FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.client_tax_obligations FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.client_tax_profiles FROM PUBLIC, anon, authenticated;

-- ---------- B: existing policies now activated by ENABLE ----------
ALTER TABLE public.client_tax_return_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_tax_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

-- ---------- C: enabled tables that had no policy -> explicit internal-only ----------
CREATE POLICY audit_logs_internal_access ON public.audit_logs
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY contract_services_internal_access ON public.contract_services
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY departments_internal_access ON public.departments
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY organizations_internal_access ON public.organizations
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY permissions_internal_access ON public.permissions
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY role_permissions_internal_access ON public.role_permissions
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY roles_internal_access ON public.roles
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY services_internal_access ON public.services
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY sessions_internal_access ON public.sessions
  USING (
    current_setting('app.user_type', true) = 'internal'
    OR (
      current_setting('app.user_type', true) = 'client'
      AND client_id::text = current_setting('app.client_id', true)
    )
  )
  WITH CHECK (
    current_setting('app.user_type', true) = 'internal'
    OR (
      current_setting('app.user_type', true) = 'client'
      AND client_id::text = current_setting('app.client_id', true)
    )
  );
CREATE POLICY user_roles_internal_access ON public.user_roles
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY users_internal_access ON public.users
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');

-- ---------- D: explicit policies for FORCE RLS Telegram tables ----------
CREATE POLICY telegram_file_refs_internal_access ON public.telegram_file_refs
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY telegram_inbox_internal_access ON public.telegram_inbox
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');

REVOKE ALL PRIVILEGES ON TABLE public.telegram_file_refs FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.telegram_inbox FROM PUBLIC, anon, authenticated;
