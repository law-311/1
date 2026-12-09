-- Client subscription plans and assignments. No external payment provider is
-- integrated here; invoices for subscriptions, when needed, are recorded
-- through the existing billing module by office staff.

CREATE TABLE public.subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  description text,
  price numeric(19,4) NOT NULL DEFAULT 0 CHECK (price >= 0),
  currency_code varchar(3) NOT NULL DEFAULT 'EGP',
  duration_days integer NOT NULL DEFAULT 365 CHECK (duration_days > 0),
  features jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.client_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','suspended','cancelled')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  notes text,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_subscriptions_dates_check CHECK (start_date <= end_date)
);
CREATE INDEX client_subscriptions_client_status_idx ON public.client_subscriptions(client_id, status, end_date);

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans FORCE ROW LEVEL SECURITY;
ALTER TABLE public.client_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_subscriptions FORCE ROW LEVEL SECURITY;

CREATE POLICY subscription_plans_internal_access ON public.subscription_plans
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY client_subscriptions_internal_access ON public.client_subscriptions
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY client_subscriptions_client_access ON public.client_subscriptions
  USING (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  )
  WITH CHECK (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  );

REVOKE ALL PRIVILEGES ON TABLE public.subscription_plans, public.client_subscriptions
FROM PUBLIC, anon, authenticated;

INSERT INTO public.permissions (code, module, action, name_ar, description)
VALUES ('subscriptions.manage', 'subscriptions', 'manage', 'إدارة الاشتراكات', 'إدارة الخطط واشتراكات العملاء')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r
JOIN public.permissions p ON p.code = 'subscriptions.manage'
WHERE r.code = 'super_admin'
ON CONFLICT DO NOTHING;

COMMENT ON TABLE public.subscription_plans IS 'Office service plans; no external payment provider is connected.';
COMMENT ON TABLE public.client_subscriptions IS 'Per-client subscription assignments with validity window and status.';
