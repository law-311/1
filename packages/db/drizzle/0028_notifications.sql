-- Unified in-app notifications. Email/Telegram delivery channels require their
-- providers to be configured separately; this table records in-app delivery
-- state and the intended channel for future adapters.

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN (
    'hearing_upcoming','appeal_deadline','contract_expiring','contract_renewal',
    'financial_obligation','invoice_due','task_overdue','new_request',
    'case_update','new_document','transaction_status','general')),
  title text NOT NULL,
  body text,
  link text,
  channel text NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app','email','telegram')),
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_unread_idx ON public.notifications(user_id, is_read, created_at DESC);
CREATE INDEX notifications_client_idx ON public.notifications(client_id);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;

CREATE POLICY notifications_internal_access ON public.notifications
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY notifications_client_access ON public.notifications
  USING (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  )
  WITH CHECK (
    current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true)
  );

REVOKE ALL PRIVILEGES ON TABLE public.notifications FROM PUBLIC, anon, authenticated;

INSERT INTO public.permissions (code, module, action, name_ar, description)
VALUES ('notifications.view', 'notifications', 'view', 'عرض الإشعارات', 'عرض إشعارات المستخدم وإرشادها كمقروءة')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r
JOIN public.permissions p ON p.code = 'notifications.view'
ON CONFLICT DO NOTHING;

COMMENT ON TABLE public.notifications IS 'Unified notification center records; email and Telegram adapters may consume these rows once configured.';
