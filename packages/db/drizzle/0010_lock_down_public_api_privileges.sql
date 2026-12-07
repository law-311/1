-- The application accesses PostgreSQL only from its authenticated Next.js server
-- through DATABASE_URL (postgres role). Supabase Data API roles are not used by
-- the application and must not receive direct access to internal/core tables.
--
-- Keep the existing tenant RLS policies as defense in depth, but do not rely on
-- RLS to protect operations such as TRUNCATE, which bypass row-level policies.

REVOKE ALL PRIVILEGES ON TABLE
  public.organizations,
  public.departments,
  public.users,
  public.roles,
  public.permissions,
  public.role_permissions,
  public.user_roles,
  public.services,
  public.contract_services,
  public.sessions,
  public.audit_logs,
  public.platform_schema_migrations
FROM anon, authenticated;

-- Remove table privileges that are not constrained by row-level security.
REVOKE TRUNCATE, TRIGGER, REFERENCES
ON ALL TABLES IN SCHEMA public
FROM PUBLIC, anon, authenticated;

-- No browser/client code uses Supabase Data API or direct database credentials.
-- Future access must be granted explicitly alongside an appropriate security review.
REVOKE ALL PRIVILEGES
ON ALL SEQUENCES IN SCHEMA public
FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE
ON ALL FUNCTIONS IN SCHEMA public
FROM PUBLIC, anon, authenticated;

-- Keep future objects created by the application's postgres migration role private
-- by default. New API exposure must be explicit and policy-backed.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
