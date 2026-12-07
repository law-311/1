-- Opening balances are stored per client, fiscal year, account and currency.
-- Rows are immutable after creation; corrections are handled by accounting adjustment entries.
CREATE TABLE public.client_opening_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  fiscal_year_id uuid NOT NULL,
  account_id uuid NOT NULL,
  currency_code varchar(3) NOT NULL DEFAULT 'EGP' CHECK (currency_code ~ '^[A-Z]{3}$'),
  debit numeric(20,4) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(20,4) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_opening_balances_fiscal_year_fk
    FOREIGN KEY (fiscal_year_id, client_id)
    REFERENCES public.client_fiscal_years(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT client_opening_balances_account_fk
    FOREIGN KEY (account_id, client_id)
    REFERENCES public.client_chart_accounts(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT client_opening_balances_year_account_currency_unique
    UNIQUE (fiscal_year_id, account_id, currency_code),
  CONSTRAINT client_opening_balances_one_side_check
    CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);
CREATE INDEX client_opening_balances_client_year_currency_idx
  ON public.client_opening_balances(client_id, fiscal_year_id, currency_code);

ALTER TABLE public.client_opening_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_opening_balances FORCE ROW LEVEL SECURITY;
CREATE POLICY client_opening_balances_internal_only ON public.client_opening_balances
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
REVOKE ALL PRIVILEGES ON TABLE public.client_opening_balances FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.validate_client_opening_balance()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $
DECLARE
  year_status text;
  account_active boolean;
  account_postable boolean;
  account_type text;
BEGIN
  SELECT status INTO year_status
  FROM public.client_fiscal_years
  WHERE id = NEW.fiscal_year_id AND client_id = NEW.client_id
  FOR UPDATE;
  IF year_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Opening balances can only be added to an open fiscal year.';
  END IF;

  SELECT is_active, is_postable, account_type
    INTO account_active, account_postable, account_type
  FROM public.client_chart_accounts
  WHERE id = NEW.account_id AND client_id = NEW.client_id;
  IF NOT FOUND OR account_active IS DISTINCT FROM true OR account_postable IS DISTINCT FROM true
     OR account_type NOT IN ('asset', 'liability', 'equity') THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Opening balances require an active postable balance-sheet account owned by the same client.';
  END IF;
  RETURN NEW;
END;
$;
CREATE TRIGGER client_opening_balances_validate
BEFORE INSERT ON public.client_opening_balances
FOR EACH ROW EXECUTE FUNCTION public.validate_client_opening_balance();

CREATE FUNCTION public.prevent_client_opening_balance_mutation()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '23514',
    MESSAGE = 'Opening balances are immutable; use an accounting adjustment entry.';
END;
$$;
CREATE TRIGGER client_opening_balances_immutable
BEFORE UPDATE OR DELETE ON public.client_opening_balances
FOR EACH ROW EXECUTE FUNCTION public.prevent_client_opening_balance_mutation();

INSERT INTO public.permissions (code, module, action, name_ar, description)
VALUES ('acc.opening_balances.manage', 'acc', 'opening_balances.manage',
        'إدارة الأرصدة الافتتاحية', 'إدخال أرصدة بداية السنة المالية')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM public.roles r
JOIN public.permissions p ON p.code = 'acc.opening_balances.manage'
WHERE r.code IN ('accountant', 'super_admin')
ON CONFLICT DO NOTHING;

COMMENT ON TABLE public.client_opening_balances IS
  'Immutable client opening balances, unique per fiscal year, account and currency; application inserts must balance by currency.';
