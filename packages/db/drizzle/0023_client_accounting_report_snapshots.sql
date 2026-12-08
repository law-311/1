-- Immutable client-facing snapshots of reviewed accounting reports.
CREATE TABLE public.client_accounting_report_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL,
  fiscal_year_id uuid NOT NULL,
  report_type text NOT NULL CHECK(report_type IN ('trial_balance','income_statement','balance_sheet')),
  currency_code varchar(3) NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  title text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'published' CHECK(status IN ('published','withdrawn')),
  generated_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  published_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_accounting_report_snapshots_year_fk FOREIGN KEY(fiscal_year_id,client_id)
    REFERENCES public.client_fiscal_years(id,client_id) ON DELETE RESTRICT,
  CONSTRAINT client_accounting_report_snapshots_period_check CHECK(period_start<=period_end)
);
CREATE INDEX client_accounting_report_snapshots_client_year_idx
  ON public.client_accounting_report_snapshots(client_id,fiscal_year_id,report_type,currency_code,published_at DESC);

ALTER TABLE public.client_accounting_report_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_accounting_report_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY client_accounting_report_snapshots_internal_all ON public.client_accounting_report_snapshots
  FOR ALL USING(current_setting('app.user_type',true)='internal')
  WITH CHECK(current_setting('app.user_type',true)='internal');
CREATE POLICY client_accounting_report_snapshots_client_read ON public.client_accounting_report_snapshots
  FOR SELECT USING(
    current_setting('app.user_type',true)='client'
    AND client_id=current_setting('app.client_id',true)::uuid
    AND status='published'
  );
REVOKE ALL PRIVILEGES ON TABLE public.client_accounting_report_snapshots FROM PUBLIC,anon,authenticated;
COMMENT ON TABLE public.client_accounting_report_snapshots IS
  'Immutable point-in-time accounting report payloads; clients can read only snapshots explicitly published by internal staff.';

INSERT INTO public.permissions (code,module,action,name_ar,description)
VALUES ('acc.reports.publish','acc','reports.publish','نشر التقارير المالية للعملاء','إنشاء ونشر لقطات ميزان المراجعة والقوائم المالية في بوابة العميل')
ON CONFLICT (code) DO UPDATE SET
  module=EXCLUDED.module,action=EXCLUDED.action,name_ar=EXCLUDED.name_ar,description=EXCLUDED.description;
INSERT INTO public.role_permissions (role_id,permission_id)
SELECT r.id,p.id FROM public.roles r CROSS JOIN public.permissions p
WHERE r.code IN ('super_admin','accountant') AND p.code='acc.reports.publish'
ON CONFLICT DO NOTHING;
