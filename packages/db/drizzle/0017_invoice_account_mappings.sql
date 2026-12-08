-- Per-client account mappings used to generate balanced invoice and receipt journals.
CREATE TABLE public.client_accounting_account_mappings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  mapping_type text NOT NULL CHECK (mapping_type IN (
    'receivable','sales_revenue','output_tax',
    'payment_cash','payment_bank_transfer','payment_card','payment_cheque','payment_other'
  )),
  account_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  updated_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_accounting_account_mappings_client_type_unique UNIQUE (client_id, mapping_type),
  CONSTRAINT client_accounting_account_mappings_account_fk FOREIGN KEY (account_id, client_id)
    REFERENCES public.client_chart_accounts(id, client_id) ON DELETE RESTRICT
);
CREATE INDEX client_accounting_account_mappings_client_idx
  ON public.client_accounting_account_mappings(client_id);

CREATE FUNCTION public.validate_client_accounting_mapping()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  actual_type text;
  account_active boolean;
  account_postable boolean;
  expected_type text;
BEGIN
  SELECT account_type, is_active, is_postable
    INTO actual_type, account_active, account_postable
  FROM public.client_chart_accounts
  WHERE id = NEW.account_id AND client_id = NEW.client_id;
  IF NOT FOUND OR account_active IS DISTINCT FROM true OR account_postable IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Mapped account must be active, postable and owned by the same client.';
  END IF;
  expected_type := CASE
    WHEN NEW.mapping_type = 'sales_revenue' THEN 'revenue'
    WHEN NEW.mapping_type = 'output_tax' THEN 'liability'
    ELSE 'asset'
  END;
  IF actual_type IS DISTINCT FROM expected_type THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Mapped account type does not match mapping purpose.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER client_accounting_account_mappings_validate
BEFORE INSERT OR UPDATE ON public.client_accounting_account_mappings
FOR EACH ROW EXECUTE FUNCTION public.validate_client_accounting_mapping();

ALTER TABLE public.client_accounting_account_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_accounting_account_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY client_accounting_account_mappings_internal_only ON public.client_accounting_account_mappings
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
REVOKE ALL PRIVILEGES ON TABLE public.client_accounting_account_mappings FROM PUBLIC, anon, authenticated;

CREATE UNIQUE INDEX client_journal_entries_invoice_source_unique
  ON public.client_journal_entries(source_id)
  WHERE source_type = 'client_invoice' AND source_id IS NOT NULL;
CREATE UNIQUE INDEX client_journal_entries_invoice_payment_source_unique
  ON public.client_journal_entries(source_id)
  WHERE source_type = 'client_invoice_payment' AND source_id IS NOT NULL;

COMMENT ON TABLE public.client_accounting_account_mappings IS
  'Per-client chart-of-account mapping for automatic invoice issuance and payment journals.';
