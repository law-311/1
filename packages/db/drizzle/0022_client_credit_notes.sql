-- Customer credit notes with balanced receivable/revenue/tax reversal journals.
ALTER TABLE public.client_invoices
  DROP CONSTRAINT client_invoices_status_check,
  DROP CONSTRAINT client_invoices_visibility_check;
ALTER TABLE public.client_invoices
  ADD CONSTRAINT client_invoices_status_check CHECK(status IN (
    'draft','issued','partially_paid','partially_credited','credited','settled','paid','overdue','cancelled'
  )),
  ADD CONSTRAINT client_invoices_visibility_check CHECK(
    NOT client_visible OR status IN ('issued','partially_paid','partially_credited','credited','settled','paid','overdue')
  );

CREATE TABLE public.client_credit_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL,
  client_id uuid NOT NULL,
  credit_no text NOT NULL,
  issue_date date NOT NULL,
  reason text NOT NULL,
  subtotal numeric(20,4) NOT NULL CHECK(subtotal>0),
  tax_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK(tax_amount>=0),
  total_amount numeric(20,4) NOT NULL CHECK(total_amount=subtotal+tax_amount),
  status text NOT NULL DEFAULT 'draft',
  client_visible boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  issued_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  issued_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_credit_notes_client_no_unique UNIQUE(client_id,credit_no),
  CONSTRAINT client_credit_notes_id_client_unique UNIQUE(id,client_id),
  CONSTRAINT client_credit_notes_invoice_fk FOREIGN KEY(invoice_id,client_id)
    REFERENCES public.client_invoices(id,client_id) ON DELETE RESTRICT,
  CONSTRAINT client_credit_notes_status_check CHECK(
    (status='draft' AND issued_by IS NULL AND issued_at IS NULL AND client_visible=false) OR
    (status='issued' AND issued_by IS NOT NULL AND issued_at IS NOT NULL)
  )
);
CREATE INDEX client_credit_notes_invoice_date_idx ON public.client_credit_notes(invoice_id,issue_date);

ALTER TABLE public.client_credit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_credit_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY client_credit_notes_internal_all ON public.client_credit_notes
  FOR ALL USING(current_setting('app.user_type',true)='internal')
  WITH CHECK(current_setting('app.user_type',true)='internal');
CREATE POLICY client_credit_notes_published_read ON public.client_credit_notes
  FOR SELECT USING(
    current_setting('app.user_type',true)='client'
    AND client_id=current_setting('app.client_id',true)::uuid
    AND client_visible=true AND status='issued'
    AND EXISTS(
      SELECT 1 FROM public.client_invoices i
      WHERE i.id=client_credit_notes.invoice_id AND i.client_id=client_credit_notes.client_id
        AND i.client_visible=true
    )
  );
REVOKE ALL PRIVILEGES ON TABLE public.client_credit_notes FROM PUBLIC,anon,authenticated;

CREATE UNIQUE INDEX client_journal_entries_credit_note_source_unique
  ON public.client_journal_entries(source_id)
  WHERE source_type='client_credit_note' AND source_id IS NOT NULL;

DROP POLICY client_invoices_read_policy ON public.client_invoices;
CREATE POLICY client_invoices_read_policy ON public.client_invoices
  FOR SELECT USING (
    current_setting('app.user_type', true) = 'internal'
    OR (
      current_setting('app.user_type', true) = 'client'
      AND client_id = current_setting('app.client_id', true)::uuid
      AND client_visible = true
      AND status IN ('issued','partially_paid','partially_credited','credited','settled','paid','overdue')
    )
  );
DROP POLICY client_invoice_lines_read_policy ON public.client_invoice_lines;
CREATE POLICY client_invoice_lines_read_policy ON public.client_invoice_lines
  FOR SELECT USING (
    current_setting('app.user_type', true) = 'internal'
    OR (
      current_setting('app.user_type', true) = 'client'
      AND client_id = current_setting('app.client_id', true)::uuid
      AND EXISTS (
        SELECT 1 FROM public.client_invoices i
        WHERE i.id = client_invoice_lines.invoice_id AND i.client_id = client_invoice_lines.client_id
          AND i.client_visible = true
          AND i.status IN ('issued','partially_paid','partially_credited','credited','settled','paid','overdue')
      )
    )
  );
DROP POLICY client_invoice_payments_read_policy ON public.client_invoice_payments;
CREATE POLICY client_invoice_payments_read_policy ON public.client_invoice_payments
  FOR SELECT USING (
    current_setting('app.user_type', true) = 'internal'
    OR (
      current_setting('app.user_type', true) = 'client'
      AND client_id = current_setting('app.client_id', true)::uuid
      AND EXISTS (
        SELECT 1 FROM public.client_invoices i
        WHERE i.id = client_invoice_payments.invoice_id AND i.client_id = client_invoice_payments.client_id
          AND i.client_visible = true
          AND i.status IN ('issued','partially_paid','partially_credited','credited','settled','paid','overdue')
      )
    )
  );
