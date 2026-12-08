-- Supplier purchase returns: partial quantity returns, inventory valuation and payable credits.
ALTER TABLE public.client_purchase_invoices
  DROP CONSTRAINT client_purchase_invoices_status_check;
ALTER TABLE public.client_purchase_invoices
  ADD CONSTRAINT client_purchase_invoices_status_check CHECK(
    (status='draft' AND posted_by IS NULL AND posted_at IS NULL) OR
    (status IN ('posted','partially_paid','partially_returned','returned','settled','paid')
      AND posted_by IS NOT NULL AND posted_at IS NOT NULL)
  );

CREATE UNIQUE INDEX client_purchase_invoice_lines_id_invoice_client_unique
  ON public.client_purchase_invoice_lines(id,invoice_id,client_id);

CREATE TABLE public.client_purchase_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  return_no text NOT NULL,
  return_date date NOT NULL,
  currency_code varchar(3) NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  subtotal numeric(20,4) NOT NULL CHECK(subtotal>0),
  tax_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK(tax_amount>=0),
  total_amount numeric(20,4) NOT NULL CHECK(total_amount=subtotal+tax_amount),
  status text NOT NULL DEFAULT 'draft',
  notes text,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  posted_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_purchase_returns_client_no_unique UNIQUE(client_id,return_no),
  CONSTRAINT client_purchase_returns_id_invoice_client_unique UNIQUE(id,invoice_id,client_id),
  CONSTRAINT client_purchase_returns_invoice_fk FOREIGN KEY(invoice_id,client_id)
    REFERENCES public.client_purchase_invoices(id,client_id) ON DELETE RESTRICT,
  CONSTRAINT client_purchase_returns_supplier_fk FOREIGN KEY(supplier_id,client_id)
    REFERENCES public.client_accounting_parties(id,client_id) ON DELETE RESTRICT,
  CONSTRAINT client_purchase_returns_status_check CHECK(
    (status IN ('draft','cancelled') AND posted_by IS NULL AND posted_at IS NULL) OR
    (status='posted' AND posted_by IS NOT NULL AND posted_at IS NOT NULL)
  )
);
CREATE INDEX client_purchase_returns_invoice_date_idx
  ON public.client_purchase_returns(invoice_id,return_date);

CREATE TABLE public.client_purchase_return_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  client_id uuid NOT NULL,
  invoice_line_id uuid NOT NULL,
  item_id uuid NOT NULL,
  line_no integer NOT NULL CHECK(line_no>0),
  quantity numeric(20,4) NOT NULL CHECK(quantity>0),
  unit_cost numeric(20,4) NOT NULL CHECK(unit_cost>=0),
  tax_rate numeric(8,4) NOT NULL CHECK(tax_rate>=0 AND tax_rate<=100),
  line_subtotal numeric(20,4) NOT NULL CHECK(line_subtotal>0),
  tax_amount numeric(20,4) NOT NULL CHECK(tax_amount>=0),
  line_total numeric(20,4) NOT NULL CHECK(line_total=line_subtotal+tax_amount),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_purchase_return_lines_return_line_unique UNIQUE(return_id,line_no),
  CONSTRAINT client_purchase_return_lines_return_invoice_line_unique UNIQUE(return_id,invoice_line_id),
  CONSTRAINT client_purchase_return_lines_return_fk FOREIGN KEY(return_id,invoice_id,client_id)
    REFERENCES public.client_purchase_returns(id,invoice_id,client_id) ON DELETE CASCADE,
  CONSTRAINT client_purchase_return_lines_invoice_line_fk FOREIGN KEY(invoice_line_id,invoice_id,client_id)
    REFERENCES public.client_purchase_invoice_lines(id,invoice_id,client_id) ON DELETE RESTRICT,
  CONSTRAINT client_purchase_return_lines_item_fk FOREIGN KEY(item_id,client_id)
    REFERENCES public.client_inventory_items(id,client_id) ON DELETE RESTRICT
);
CREATE INDEX client_purchase_return_lines_invoice_line_idx
  ON public.client_purchase_return_lines(invoice_line_id,client_id);

ALTER TABLE public.client_purchase_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_purchase_returns FORCE ROW LEVEL SECURITY;
CREATE POLICY client_purchase_returns_internal_all ON public.client_purchase_returns
  FOR ALL USING(current_setting('app.user_type',true)='internal')
  WITH CHECK(current_setting('app.user_type',true)='internal');
REVOKE ALL PRIVILEGES ON TABLE public.client_purchase_returns FROM PUBLIC,anon,authenticated;

ALTER TABLE public.client_purchase_return_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_purchase_return_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY client_purchase_return_lines_internal_all ON public.client_purchase_return_lines
  FOR ALL USING(current_setting('app.user_type',true)='internal')
  WITH CHECK(current_setting('app.user_type',true)='internal');
REVOKE ALL PRIVILEGES ON TABLE public.client_purchase_return_lines FROM PUBLIC,anon,authenticated;

CREATE UNIQUE INDEX client_journal_entries_purchase_return_source_unique
  ON public.client_journal_entries(source_id)
  WHERE source_type='client_purchase_return' AND source_id IS NOT NULL;
