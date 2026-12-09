-- Government integration registry: authorities, official services, manual query
-- records and legal sources. Additive only; no official API integration is
-- claimed by this migration. Official integrations require an authorized
-- official API and credentials reviewed separately.

CREATE TABLE public.government_authorities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL DEFAULT 'other'
    CHECK (category IN ('justice','courts','state_council','parliament','customs','tax','trade','other')),
  official_url text,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT government_authorities_name_unique UNIQUE (name)
);

CREATE TABLE public.government_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  authority_id uuid NOT NULL REFERENCES public.government_authorities(id) ON DELETE RESTRICT,
  name text NOT NULL,
  description text,
  official_url text,
  has_official_api boolean NOT NULL DEFAULT false,
  auth_requirements text,
  usage_terms text,
  status text NOT NULL DEFAULT 'manual_only'
    CHECK (status IN ('manual_only','api_available','integrated','suspended')),
  last_sync_at timestamptz,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT government_services_authority_name_unique UNIQUE (authority_id, name)
);
CREATE INDEX government_services_authority_idx ON public.government_services(authority_id);

CREATE TABLE public.government_query_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  service_id uuid NOT NULL REFERENCES public.government_services(id) ON DELETE RESTRICT,
  query_type text NOT NULL,
  reference_no text,
  result_summary text,
  source_url text,
  status text NOT NULL DEFAULT 'recorded'
    CHECK (status IN ('recorded','success','failed','pending')),
  error_message text,
  queried_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX government_query_logs_service_created_idx ON public.government_query_logs(service_id, created_at DESC);
CREATE INDEX government_query_logs_client_idx ON public.government_query_logs(client_id);

CREATE TABLE public.legal_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  source_type text NOT NULL
    CHECK (source_type IN ('legislation','law','regulation','decision','judgment','publication','other')),
  source_name text NOT NULL,
  source_url text,
  publication_date date,
  updated_date date,
  notes text,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX legal_sources_type_idx ON public.legal_sources(source_type, updated_date DESC);

ALTER TABLE public.government_authorities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.government_authorities FORCE ROW LEVEL SECURITY;
ALTER TABLE public.government_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.government_services FORCE ROW LEVEL SECURITY;
ALTER TABLE public.government_query_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.government_query_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.legal_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_sources FORCE ROW LEVEL SECURITY;

CREATE POLICY government_authorities_internal_access ON public.government_authorities
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY government_services_internal_access ON public.government_services
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY government_query_logs_internal_access ON public.government_query_logs
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY legal_sources_internal_access ON public.legal_sources
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');

REVOKE ALL PRIVILEGES ON TABLE
  public.government_authorities, public.government_services,
  public.government_query_logs, public.legal_sources
FROM PUBLIC, anon, authenticated;

INSERT INTO public.permissions (code, module, action, name_ar, description)
VALUES ('government.integrations.manage', 'government', 'integrations.manage',
        'إدارة التكاملات الحكومية', 'تسجيل الجهات والخدمات الرسمية وسجلات الاستعلامات والمصادر القانونية')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code = 'government.integrations.manage'
WHERE r.code = 'super_admin'
   OR EXISTS (
     SELECT 1 FROM public.role_permissions rp2
     JOIN public.permissions p2 ON p2.id = rp2.permission_id
     WHERE rp2.role_id = r.id AND p2.code IN ('legal.library.view','tax.files.manage')
   )
ON CONFLICT DO NOTHING;

COMMENT ON TABLE public.government_authorities IS 'Registry of government bodies relevant to the office and its clients.';
COMMENT ON TABLE public.government_services IS 'Official services per authority; has_official_api stays false until an authorized official API integration is verified.';
COMMENT ON TABLE public.government_query_logs IS 'Manual or automated official-portal query results with source, time and status; no fabricated results.';
COMMENT ON TABLE public.legal_sources IS 'Legal sources (legislation, judgments, publications) with source and update dates.';
