-- Currency-aware perpetual inventory valuation and automatic double-entry posting.
ALTER TABLE public.client_inventory_items
  ADD COLUMN currency_code varchar(3) NOT NULL DEFAULT 'EGP',
  ADD CONSTRAINT client_inventory_items_currency_check CHECK (currency_code ~ '^[A-Z]{3}$');

ALTER TABLE public.client_accounting_account_mappings
  DROP CONSTRAINT client_accounting_account_mappings_mapping_type_check;
ALTER TABLE public.client_accounting_account_mappings
  ADD CONSTRAINT client_accounting_account_mappings_mapping_type_check CHECK (mapping_type IN (
    'receivable','sales_revenue','output_tax','payment_cash','payment_bank_transfer',
    'payment_card','payment_cheque','payment_other','inventory_asset','inventory_offset',
    'cost_of_goods_sold','inventory_adjustment'
  ));

CREATE OR REPLACE FUNCTION public.validate_client_accounting_mapping()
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
    WHEN NEW.mapping_type = 'output_tax' OR NEW.mapping_type = 'inventory_offset' THEN 'liability'
    WHEN NEW.mapping_type IN ('cost_of_goods_sold','inventory_adjustment') THEN 'expense'
    ELSE 'asset'
  END;
  IF actual_type IS DISTINCT FROM expected_type THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Mapped account type does not match mapping purpose.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE UNIQUE INDEX client_journal_entries_inventory_movement_source_unique
  ON public.client_journal_entries(source_id)
  WHERE source_type = 'client_inventory_movement' AND source_id IS NOT NULL;

COMMENT ON COLUMN public.client_inventory_items.currency_code IS
  'Functional transaction currency for inventory valuation and generated inventory journals.';
