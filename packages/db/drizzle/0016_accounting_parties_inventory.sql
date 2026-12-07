-- Client-specific accounting parties and inventory tracking.
CREATE TABLE public.client_accounting_parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  party_code text NOT NULL,
  party_type text NOT NULL CHECK (party_type IN ('customer','supplier','both')),
  legal_name text NOT NULL,
  tax_registration_no text,
  commercial_registration_no text,
  contact_name text,
  phone text,
  email text,
  address text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_accounting_parties_client_code_unique UNIQUE (client_id, party_code),
  CONSTRAINT client_accounting_parties_id_client_unique UNIQUE (id, client_id)
);
CREATE INDEX client_accounting_parties_client_type_idx ON public.client_accounting_parties(client_id, party_type, status);

CREATE TABLE public.client_inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  sku text NOT NULL,
  name text NOT NULL,
  unit text NOT NULL,
  reorder_level numeric(20,4) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_inventory_items_client_sku_unique UNIQUE (client_id, sku),
  CONSTRAINT client_inventory_items_id_client_unique UNIQUE (id, client_id)
);
CREATE INDEX client_inventory_items_client_active_idx ON public.client_inventory_items(client_id, is_active);

CREATE TABLE public.client_inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL,
  item_id uuid NOT NULL,
  movement_type text NOT NULL CHECK (movement_type IN ('in','out','adjustment')),
  movement_date date NOT NULL,
  quantity numeric(20,4) NOT NULL,
  unit_cost numeric(20,4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  reference text,
  notes text,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_inventory_movements_item_fk FOREIGN KEY (item_id, client_id)
    REFERENCES public.client_inventory_items(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT client_inventory_movements_quantity_check CHECK (
    (movement_type IN ('in','out') AND quantity > 0) OR (movement_type = 'adjustment' AND quantity <> 0)
  )
);
CREATE INDEX client_inventory_movements_client_item_date_idx ON public.client_inventory_movements(client_id, item_id, movement_date);

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['client_accounting_parties','client_inventory_items','client_inventory_movements'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I USING (current_setting(''app.user_type'', true) = ''internal'') WITH CHECK (current_setting(''app.user_type'', true) = ''internal'')',
      table_name || '_internal_only', table_name
    );
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
  END LOOP;
END;
$$;

CREATE FUNCTION public.prevent_client_inventory_movement_mutation()
RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $
BEGIN
  RAISE EXCEPTION USING ERRCODE = '23514',
    MESSAGE = 'Inventory movements are immutable; record a compensating adjustment instead.';
END;
$;
CREATE TRIGGER client_inventory_movements_immutable
BEFORE UPDATE OR DELETE ON public.client_inventory_movements
FOR EACH ROW EXECUTE FUNCTION public.prevent_client_inventory_movement_mutation();

COMMENT ON TABLE public.client_accounting_parties IS 'Client-owned counterparties for accounting subledgers.';
COMMENT ON TABLE public.client_inventory_movements IS 'Immutable-by-application stock movements; on-hand quantities are derived from movement history.';
