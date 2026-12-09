-- Tenant-scoped case timeline events, filings and actionable deadlines.
CREATE TABLE public.legal_case_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL,
  client_id uuid NOT NULL,
  event_type text NOT NULL CHECK(event_type IN (
    'filing','deadline','correspondence','document_review','enforcement','internal_note','other'
  )),
  title text NOT NULL,
  details text,
  event_date date NOT NULL,
  due_date date,
  status text NOT NULL DEFAULT 'planned',
  external_reference text,
  client_visible boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  completed_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT legal_case_events_case_fk FOREIGN KEY(case_id,client_id)
    REFERENCES public.legal_cases(id,client_id) ON DELETE CASCADE,
  CONSTRAINT legal_case_events_dates_check CHECK(due_date IS NULL OR due_date>=event_date),
  CONSTRAINT legal_case_events_visibility_check CHECK(NOT client_visible OR event_type<>'internal_note'),
  CONSTRAINT legal_case_events_status_check CHECK(
    (status IN ('planned','cancelled') AND completed_by IS NULL AND completed_at IS NULL) OR
    (status='completed' AND completed_by IS NOT NULL AND completed_at IS NOT NULL)
  )
);
CREATE INDEX legal_case_events_client_due_status_idx
  ON public.legal_case_events(client_id,due_date,status);
CREATE INDEX legal_case_events_case_date_idx
  ON public.legal_case_events(case_id,event_date DESC);

ALTER TABLE public.legal_case_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_case_events FORCE ROW LEVEL SECURITY;
CREATE POLICY legal_case_events_internal_all ON public.legal_case_events
  FOR ALL USING(current_setting('app.user_type',true)='internal')
  WITH CHECK(current_setting('app.user_type',true)='internal');
CREATE POLICY legal_case_events_client_published_read ON public.legal_case_events
  FOR SELECT USING(
    current_setting('app.user_type',true)='client'
    AND client_id=current_setting('app.client_id',true)::uuid
    AND client_visible=true
    AND status<>'cancelled'
    AND EXISTS(
      SELECT 1 FROM public.legal_cases c
      WHERE c.id=legal_case_events.case_id
        AND c.client_id=legal_case_events.client_id
        AND c.client_visible=true
    )
  );
REVOKE ALL PRIVILEGES ON TABLE public.legal_case_events FROM PUBLIC,anon,authenticated;
COMMENT ON TABLE public.legal_case_events IS
  'Tenant-scoped legal case timeline and deadlines; client reads require explicit publication and a published parent case.';
