-- Supplier purchase invoices and controlled inventory receipt posting.
ALTER TABLE public.client_accounting_account_mappings
  DROP CONSTRAINT IF EXISTS client_accounting_account_mappings_mapping_type_check;
ALTER TABLE public.client_accounting_account_mappings
  ADD CONSTRAINT client_accounting_account_mappings_mapping_type_check CHECK (mapping_type IN (
    'receivable','sales_revenue','output_tax','payment_cash','payment_bank_transfer','payment_card',
    'payment_cheque','payment_other','inventory_asset','inventory_offset','cost_of_goods_sold',
    'inventory_adjustment','input_tax','accounts_payable'
  ));

CREATE OR REPLACE FUNCTION public.validate_client_accounting_mapping()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE actual_type text; account_active boolean; account_postable boolean; expected_type text;
BEGIN
  SELECT account_type,is_active,is_postable INTO actual_type,account_active,account_postable
  FROM public.client_chart_accounts WHERE id=NEW.account_id AND client_id=NEW.client_id;
  IF NOT FOUND OR account_active IS DISTINCT FROM true OR account_postable IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Mapped account must be active, postable and owned by the same client.';
  END IF;
  expected_type := CASE
    WHEN NEW.mapping_type='sales_revenue' THEN 'revenue'
    WHEN NEW.mapping_type IN ('output_tax','inventory_offset','accounts_payable') THEN 'liability'
    WHEN NEW.mapping_type IN ('cost_of_goods_sold','inventory_adjustment') THEN 'expense'
    ELSE 'asset'
  END;
  IF actual_type IS DISTINCT FROM expected_type THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Mapped account type does not match mapping purpose.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TABLE public.client_purchase_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  supplier_id uuid NOT NULL,
  invoice_no text NOT NULL,
  supplier_invoice_no text,
  invoice_date date NOT NULL,
  due_date date,
  currency_code varchar(3) NOT NULL CHECK (currency_code ~ '^[A-Z]{3}$'),
  subtotal numeric(20,4) NOT NULL CHECK (subtotal > 0),
  tax_amount numeric(20,4) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount numeric(20,4) NOT NULL CHECK (total_amount = subtotal + tax_amount),
  status text NOT NULL DEFAULT 'draft',
  notes text,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  posted_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_purchase_invoices_client_no_unique UNIQUE(client_id,invoice_no),
  CONSTRAINT client_purchase_invoices_supplier_fk FOREIGN KEY(supplier_id,client_id)
    REFERENCES public.client_accounting_parties(id,client_id) ON DELETE RESTRICT,
  CONSTRAINT client_purchase_invoices_dates_check CHECK(due_date IS NULL OR invoice_date<=due_date),
  CONSTRAINT client_purchase_invoices_status_check CHECK(
    (status='draft' AND posted_by IS NULL AND posted_at IS NULL) OR
    (status='posted' AND posted_by IS NOT NULL AND posted_at IS NOT NULL)
  ),
  CONSTRAINT client_purchase_invoices_id_client_unique UNIQUE(id,client_id)
);
CREATE UNIQUE INDEX client_purchase_invoices_supplier_no_unique
  ON public.client_purchase_invoices(client_id,supplier_id,supplier_invoice_no)
  WHERE supplier_invoice_no IS NOT NULL;
CREATE INDEX client_purchase_invoices_client_status_date_idx
  ON public.client_purchase_invoices(client_id,status,invoice_date);

CREATE TABLE public.client_purchase_invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL,
  client_id uuid NOT NULL,
  item_id uuid NOT NULL,
  line_no integer NOT NULL CHECK(line_no>0),
  description text NOT NULL,
  quantity numeric(20,4) NOT NULL CHECK(quantity>0),
  unit_cost numeric(20,4) NOT NULL CHECK(unit_cost>=0),
  tax_rate numeric(8,4) NOT NULL DEFAULT 0 CHECK(tax_rate>=0 AND tax_rate<=100),
  line_subtotal numeric(20,4) NOT NULL CHECK(line_subtotal>=0),
  tax_amount numeric(20,4) NOT NULL CHECK(tax_amount>=0),
  line_total numeric(20,4) NOT NULL CHECK(line_total=line_subtotal+tax_amount),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_purchase_invoice_lines_invoice_line_unique UNIQUE(invoice_id,line_no),
  CONSTRAINT client_purchase_invoice_lines_invoice_fk FOREIGN KEY(invoice_id,client_id)
    REFERENCES public.client_purchase_invoices(id,client_id) ON DELETE CASCADE,
  CONSTRAINT client_purchase_invoice_lines_item_fk FOREIGN KEY(item_id,client_id)
    REFERENCES public.client_inventory_items(id,client_id) ON DELETE RESTRICT
);
CREATE INDEX client_purchase_invoice_lines_client_item_idx ON public.client_purchase_invoice_lines(client_id,item_id);

ALTER TABLE public.client_purchase_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_purchase_invoices FORCE ROW LEVEL SECURITY;
ALTER TABLE public.client_purchase_invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_purchase_invoice_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY client_purchase_invoices_internal_only ON public.client_purchase_invoices
  FOR ALL USING(current_setting('app.user_type',true)='internal')
  WITH CHECK(current_setting('app.user_type',true)='internal');
CREATE POLICY client_purchase_invoice_lines_internal_only ON public.client_purchase_invoice_lines
  FOR ALL USING(current_setting('app.user_type',true)='internal')
  WITH CHECK(current_setting('app.user_type',true)='internal');
REVOKE ALL PRIVILEGES ON TABLE public.client_purchase_invoices,public.client_purchase_invoice_lines FROM PUBLIC,anon,authenticated;

CREATE UNIQUE INDEX client_journal_entries_purchase_invoice_source_unique
  ON public.client_journal_entries(source_id)
  WHERE source_type='client_purchase_invoice' AND source_id IS NOT NULL;

INSERT INTO public.permissions (code,module,action,name_ar,description)
VALUES ('acc.purchases.manage','acc','purchases.manage','إدارة فواتير المشتريات واستلام المخزون','إنشاء ومراجعة وترحيل فواتير الموردين وحركات الاستلام')
ON CONFLICT (code) DO UPDATE SET
  module=EXCLUDED.module, action=EXCLUDED.action, name_ar=EXCLUDED.name_ar, description=EXCLUDED.description;
INSERT INTO public.role_permissions (role_id,permission_id)
SELECT r.id,p.id
FROM public.roles r CROSS JOIN public.permissions p
WHERE r.code IN ('super_admin','accountant') AND p.code='acc.purchases.manage'
ON CONFLICT DO NOTHING;

CREATE FUNCTION public.validate_client_purchase_supplier()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE supplier_type text; supplier_status text;
BEGIN
  SELECT party_type,status INTO supplier_type,supplier_status
  FROM public.client_accounting_parties
  WHERE id=NEW.supplier_id AND client_id=NEW.client_id;
  IF NOT FOUND OR supplier_status IS DISTINCT FROM 'active' OR supplier_type NOT IN ('supplier','both') THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Purchase invoice supplier must be an active supplier belonging to the same client.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER client_purchase_invoices_supplier_validate
BEFORE INSERT OR UPDATE OF supplier_id,client_id ON public.client_purchase_invoices
FOR EACH ROW EXECUTE FUNCTION public.validate_client_purchase_supplier();

CREATE FUNCTION public.validate_client_purchase_invoice_line()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE invoice_currency varchar(3); item_currency varchar(3); expected_subtotal numeric(20,4); expected_tax numeric(20,4);
BEGIN
  SELECT i.currency_code,p.currency_code
    INTO invoice_currency,item_currency
  FROM public.client_purchase_invoices i
  JOIN public.client_inventory_items p ON p.id=NEW.item_id AND p.client_id=NEW.client_id
  WHERE i.id=NEW.invoice_id AND i.client_id=NEW.client_id;
  IF NOT FOUND OR invoice_currency IS DISTINCT FROM item_currency THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Purchase invoice and inventory item must belong to the same client and currency.';
  END IF;
  expected_subtotal:=round(NEW.quantity*NEW.unit_cost,4);
  expected_tax:=round(expected_subtotal*NEW.tax_rate/100,4);
  IF NEW.line_subtotal IS DISTINCT FROM expected_subtotal OR NEW.tax_amount IS DISTINCT FROM expected_tax OR
     NEW.line_total IS DISTINCT FROM expected_subtotal+expected_tax THEN
    RAISE EXCEPTION USING ERRCODE='23514', MESSAGE='Purchase invoice line totals do not match quantity, cost and tax rate.';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER client_purchase_invoice_lines_validate
BEFORE INSERT OR UPDATE ON public.client_purchase_invoice_lines
FOR EACH ROW EXECUTE FUNCTION public.validate_client_purchase_invoice_line();
