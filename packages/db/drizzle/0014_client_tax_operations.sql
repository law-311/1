-- Internal tax operations: client profiles, obligations, returns, return lines and authority notices.
CREATE TABLE public.client_tax_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL UNIQUE REFERENCES public.clients(id) ON DELETE RESTRICT,
  tax_registration_no text,
  vat_registration_no text,
  income_tax_file_no text,
  payroll_tax_file_no text,
  tax_office text,
  activity_description text,
  vat_period text NOT NULL DEFAULT 'monthly' CHECK (vat_period IN ('monthly','quarterly')),
  notes text,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  updated_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.client_tax_obligations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  obligation_type text NOT NULL CHECK (obligation_type IN ('vat','corporate_income','payroll','withholding','stamp','other')),
  period_start date NOT NULL,
  period_end date NOT NULL,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','in_progress','prepared','submitted','paid','overdue','cancelled')),
  assigned_to uuid REFERENCES public.users(id) ON DELETE SET NULL,
  external_reference text,
  notes text,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_tax_obligations_period_check CHECK (period_start <= period_end),
  CONSTRAINT client_tax_obligations_client_period_unique UNIQUE (client_id, obligation_type, period_start, period_end),
  CONSTRAINT client_tax_obligations_id_client_unique UNIQUE (id, client_id)
);
CREATE INDEX client_tax_obligations_due_status_idx ON public.client_tax_obligations(due_date, status);
CREATE INDEX client_tax_obligations_client_idx ON public.client_tax_obligations(client_id, period_start);

CREATE TABLE public.client_tax_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  obligation_id uuid,
  return_type text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  due_date date,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','approved','submitted','rejected')),
  client_visible boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  published_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  submission_channel text CHECK (submission_channel IS NULL OR submission_channel IN ('manual','official_portal')),
  submission_reference text,
  submitted_at timestamptz,
  prepared_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  reviewed_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  approved_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_tax_returns_period_check CHECK (period_start <= period_end),
  CONSTRAINT client_tax_returns_client_period_unique UNIQUE (client_id, return_type, period_start, period_end),
  CONSTRAINT client_tax_returns_id_client_unique UNIQUE (id, client_id),
  CONSTRAINT client_tax_returns_obligation_fk FOREIGN KEY (obligation_id, client_id)
    REFERENCES public.client_tax_obligations(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT client_tax_returns_visibility_check CHECK (NOT client_visible OR status IN ('approved','submitted')),
  CONSTRAINT client_tax_returns_submission_check CHECK (
    status <> 'submitted' OR (submitted_at IS NOT NULL AND submission_reference IS NOT NULL AND submission_channel IS NOT NULL)
  )
);
CREATE INDEX client_tax_returns_client_status_idx ON public.client_tax_returns(client_id, status, period_start);

CREATE TABLE public.client_tax_return_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id uuid NOT NULL,
  client_id uuid NOT NULL,
  line_no integer NOT NULL CHECK (line_no > 0),
  line_code text,
  description text NOT NULL,
  taxable_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (taxable_amount >= 0),
  tax_rate numeric(8,4) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  tax_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  currency_code varchar(3) NOT NULL DEFAULT 'EGP' CHECK (currency_code ~ '^[A-Z]{3}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_tax_return_lines_return_line_unique UNIQUE (return_id, line_no),
  CONSTRAINT client_tax_return_lines_return_fk FOREIGN KEY (return_id, client_id)
    REFERENCES public.client_tax_returns(id, client_id) ON DELETE CASCADE
);
CREATE INDEX client_tax_return_lines_client_idx ON public.client_tax_return_lines(client_id, return_id);

CREATE TABLE public.client_tax_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  authority text NOT NULL,
  notice_type text NOT NULL,
  reference_no text,
  issue_date date NOT NULL,
  due_date date,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','responded','closed')),
  assigned_to uuid REFERENCES public.users(id) ON DELETE SET NULL,
  response_notes text,
  source_document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_tax_notices_client_status_idx ON public.client_tax_notices(client_id, status, due_date);

-- Tax operations are internal-only until separately approved client-facing outputs exist.
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'client_tax_profiles','client_tax_obligations','client_tax_returns',
    'client_tax_return_lines','client_tax_notices'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I USING (current_setting(''app.user_type'', true) = ''internal'') WITH CHECK (current_setting(''app.user_type'', true) = ''internal'')',
      table_name || '_internal_only', table_name
    );
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
  END LOOP;
END;
$$;

INSERT INTO public.permissions (code, module, action, name_ar, description)
VALUES
  ('tax.obligations.manage', 'tax', 'obligations.manage', 'إدارة الالتزامات الضريبية', 'إنشاء ومتابعة الالتزامات ومواعيد الاستحقاق'),
  ('tax.returns.prepare', 'tax', 'returns.prepare', 'إعداد الإقرارات الضريبية', 'إعداد مسودات الإقرارات وبنودها'),
  ('tax.returns.review', 'tax', 'returns.review', 'مراجعة الإقرارات الضريبية', 'مراجعة واعتماد الإقرارات داخليًا'),
  ('tax.returns.submit', 'tax', 'returns.submit', 'تسجيل تقديم الإقرارات', 'تسجيل مرجع الإيداع الخارجي بعد تقديمه'),
  ('tax.notices.manage', 'tax', 'notices.manage', 'إدارة الإخطارات الضريبية', 'متابعة إخطارات ومكاتبات الجهات الضريبية')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON p.code IN (
  'tax.obligations.manage','tax.returns.prepare','tax.returns.review',
  'tax.returns.submit','tax.notices.manage'
)
WHERE r.code IN ('tax_officer','super_admin')
ON CONFLICT DO NOTHING;

CREATE POLICY client_tax_returns_published_read ON public.client_tax_returns
  FOR SELECT USING (
    current_setting('app.user_type', true) = 'internal'
    OR (
      current_setting('app.user_type', true) = 'client'
      AND client_id = current_setting('app.client_id', true)::uuid
      AND client_visible = true
      AND status IN ('approved','submitted')
    )
  );
CREATE POLICY client_tax_return_lines_published_read ON public.client_tax_return_lines
  FOR SELECT USING (
    current_setting('app.user_type', true) = 'internal'
    OR (
      current_setting('app.user_type', true) = 'client'
      AND client_id = current_setting('app.client_id', true)::uuid
      AND EXISTS (
        SELECT 1 FROM public.client_tax_returns r
        WHERE r.id = client_tax_return_lines.return_id
          AND r.client_id = client_tax_return_lines.client_id
          AND r.client_visible = true
          AND r.status IN ('approved','submitted')
      )
    )
  );

COMMENT ON TABLE public.client_tax_obligations IS 'Tax filing and payment deadlines tracked per client and tax period.';
COMMENT ON TABLE public.client_tax_returns IS 'Internal tax return workflow; submitted status records external filing evidence and does not itself file with an authority.';
COMMENT ON TABLE public.client_tax_notices IS 'Tax authority notices and correspondence tracked per client.';
