-- Client invoices and receipts; internal staff issue invoices and record payments.
CREATE TABLE public.client_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  invoice_no text NOT NULL,
  issue_date date NOT NULL,
  due_date date NOT NULL,
  currency_code varchar(3) NOT NULL DEFAULT 'EGP' CHECK (currency_code ~ '^[A-Z]{3}$'),
  subtotal numeric(20,4) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (total_amount = subtotal + tax_amount),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','partially_paid','paid','overdue','cancelled')),
  client_visible boolean NOT NULL DEFAULT false,
  issued_at timestamptz,
  approved_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_invoices_client_no_unique UNIQUE (client_id, invoice_no),
  CONSTRAINT client_invoices_id_client_unique UNIQUE (id, client_id),
  CONSTRAINT client_invoices_dates_check CHECK (issue_date <= due_date),
  CONSTRAINT client_invoices_visibility_check CHECK (NOT client_visible OR status IN ('issued','partially_paid','paid','overdue'))
);
CREATE INDEX client_invoices_client_status_date_idx ON public.client_invoices(client_id, status, issue_date);

CREATE TABLE public.client_invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL,
  client_id uuid NOT NULL,
  line_no integer NOT NULL CHECK (line_no > 0),
  description text NOT NULL,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_price numeric(20,4) NOT NULL CHECK (unit_price >= 0),
  tax_rate numeric(8,4) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  line_subtotal numeric(20,4) NOT NULL CHECK (line_subtotal >= 0),
  tax_amount numeric(20,4) NOT NULL CHECK (tax_amount >= 0),
  line_total numeric(20,4) NOT NULL CHECK (line_total = line_subtotal + tax_amount),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_invoice_lines_invoice_line_unique UNIQUE (invoice_id, line_no),
  CONSTRAINT client_invoice_lines_invoice_fk FOREIGN KEY (invoice_id, client_id)
    REFERENCES public.client_invoices(id, client_id) ON DELETE CASCADE
);
CREATE INDEX client_invoice_lines_client_invoice_idx ON public.client_invoice_lines(client_id, invoice_id);

CREATE TABLE public.client_invoice_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL,
  client_id uuid NOT NULL,
  payment_date date NOT NULL,
  amount numeric(20,4) NOT NULL CHECK (amount > 0),
  currency_code varchar(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  method text NOT NULL CHECK (method IN ('cash','bank_transfer','card','cheque','other')),
  reference text,
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','reversed')),
  recorded_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_invoice_payments_invoice_fk FOREIGN KEY (invoice_id, client_id)
    REFERENCES public.client_invoices(id, client_id) ON DELETE RESTRICT
);
CREATE INDEX client_invoice_payments_invoice_idx ON public.client_invoice_payments(invoice_id, payment_date);

ALTER TABLE public.client_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY client_invoices_read_policy ON public.client_invoices
  FOR SELECT USING (
    current_setting('app.user_type', true) = 'internal'
    OR (
      current_setting('app.user_type', true) = 'client'
      AND client_id = current_setting('app.client_id', true)::uuid
      AND client_visible = true
      AND status IN ('issued','partially_paid','paid','overdue')
    )
  );
CREATE POLICY client_invoices_write_policy ON public.client_invoices
  FOR ALL USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
REVOKE ALL PRIVILEGES ON TABLE public.client_invoices FROM PUBLIC, anon, authenticated;

ALTER TABLE public.client_invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_invoice_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY client_invoice_lines_read_policy ON public.client_invoice_lines
  FOR SELECT USING (
    current_setting('app.user_type', true) = 'internal'
    OR (
      current_setting('app.user_type', true) = 'client'
      AND client_id = current_setting('app.client_id', true)::uuid
      AND EXISTS (
        SELECT 1 FROM public.client_invoices i
        WHERE i.id = client_invoice_lines.invoice_id AND i.client_id = client_invoice_lines.client_id
          AND i.client_visible = true AND i.status IN ('issued','partially_paid','paid','overdue')
      )
    )
  );
CREATE POLICY client_invoice_lines_write_policy ON public.client_invoice_lines
  FOR ALL USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
REVOKE ALL PRIVILEGES ON TABLE public.client_invoice_lines FROM PUBLIC, anon, authenticated;

ALTER TABLE public.client_invoice_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_invoice_payments FORCE ROW LEVEL SECURITY;
CREATE POLICY client_invoice_payments_read_policy ON public.client_invoice_payments
  FOR SELECT USING (
    current_setting('app.user_type', true) = 'internal'
    OR (
      current_setting('app.user_type', true) = 'client'
      AND client_id = current_setting('app.client_id', true)::uuid
      AND EXISTS (
        SELECT 1 FROM public.client_invoices i
        WHERE i.id = client_invoice_payments.invoice_id AND i.client_id = client_invoice_payments.client_id
          AND i.client_visible = true AND i.status IN ('issued','partially_paid','paid','overdue')
      )
    )
  );
CREATE POLICY client_invoice_payments_write_policy ON public.client_invoice_payments
  FOR ALL USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
REVOKE ALL PRIVILEGES ON TABLE public.client_invoice_payments FROM PUBLIC, anon, authenticated;

COMMENT ON TABLE public.client_invoices IS 'Invoices issued by the office; only explicitly published non-draft invoices are visible to the matching client portal.';
COMMENT ON TABLE public.client_invoice_payments IS 'Payment receipts recorded by internal staff and visible only with the parent published invoice.';
