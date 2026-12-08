-- Supplier invoice settlements with balanced payable reduction journals.
ALTER TABLE public.client_purchase_invoices
  DROP CONSTRAINT client_purchase_invoices_status_check;
ALTER TABLE public.client_purchase_invoices
  ADD CONSTRAINT client_purchase_invoices_status_check CHECK (
    (status='draft' AND posted_by IS NULL AND posted_at IS NULL) OR
    (status IN ('posted','partially_paid','paid') AND posted_by IS NOT NULL AND posted_at IS NOT NULL)
  );

CREATE TABLE public.client_purchase_invoice_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL,
  client_id uuid NOT NULL,
  payment_date date NOT NULL,
  amount numeric(20,4) NOT NULL CHECK(amount>0),
  currency_code varchar(3) NOT NULL CHECK(currency_code ~ '^[A-Z]{3}$'),
  method text NOT NULL CHECK(method IN ('cash','bank_transfer','card','cheque','other')),
  reference text,
  status text NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed','reversed')),
  recorded_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_purchase_invoice_payments_invoice_fk FOREIGN KEY(invoice_id,client_id)
    REFERENCES public.client_purchase_invoices(id,client_id) ON DELETE RESTRICT
);
CREATE INDEX client_purchase_invoice_payments_invoice_idx
  ON public.client_purchase_invoice_payments(invoice_id,payment_date);

ALTER TABLE public.client_purchase_invoice_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_purchase_invoice_payments FORCE ROW LEVEL SECURITY;
CREATE POLICY client_purchase_invoice_payments_internal_only ON public.client_purchase_invoice_payments
  FOR ALL USING(current_setting('app.user_type',true)='internal')
  WITH CHECK(current_setting('app.user_type',true)='internal');
REVOKE ALL PRIVILEGES ON TABLE public.client_purchase_invoice_payments FROM PUBLIC,anon,authenticated;

CREATE UNIQUE INDEX client_journal_entries_purchase_payment_source_unique
  ON public.client_journal_entries(source_id)
  WHERE source_type='client_purchase_payment' AND source_id IS NOT NULL;
