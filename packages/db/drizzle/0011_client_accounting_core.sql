-- Client accounting core: fiscal years, chart of accounts and immutable double-entry journals.
-- This migration is additive. It does not alter client, Telegram, document or existing accounting data.

CREATE TABLE public.client_fiscal_years (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  code text NOT NULL CHECK (length(trim(code)) BETWEEN 2 AND 40),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 160),
  start_date date NOT NULL,
  end_date date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  is_current boolean NOT NULL DEFAULT false,
  next_entry_number integer NOT NULL DEFAULT 1 CHECK (next_entry_number > 0),
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  closed_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_fiscal_years_dates_check CHECK (start_date <= end_date),
  CONSTRAINT client_fiscal_years_status_dates_check CHECK (
    (status = 'open' AND closed_at IS NULL AND closed_by IS NULL)
    OR (status = 'closed' AND closed_at IS NOT NULL AND closed_by IS NOT NULL AND is_current = false)
  ),
  CONSTRAINT client_fiscal_years_client_code_unique UNIQUE (client_id, code),
  CONSTRAINT client_fiscal_years_id_client_unique UNIQUE (id, client_id)
);
CREATE INDEX client_fiscal_years_client_dates_idx ON public.client_fiscal_years(client_id, start_date, end_date);
CREATE UNIQUE INDEX client_fiscal_years_one_current_idx ON public.client_fiscal_years(client_id) WHERE is_current = true;

CREATE FUNCTION public.prevent_client_fiscal_year_overlap()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.client_id <> OLD.client_id THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A fiscal year cannot be moved to another client.';
  END IF;

  PERFORM 1 FROM public.clients WHERE id = NEW.client_id FOR UPDATE;

  IF EXISTS (
    SELECT 1
    FROM public.client_fiscal_years fy
    WHERE fy.client_id = NEW.client_id
      AND fy.id <> NEW.id
      AND daterange(fy.start_date, fy.end_date, '[]') && daterange(NEW.start_date, NEW.end_date, '[]')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23P01', MESSAGE = 'Fiscal years for the same client cannot overlap.';
  END IF;

  RETURN NEW;
END;
$$;
CREATE TRIGGER client_fiscal_years_no_overlap
BEFORE INSERT OR UPDATE OF client_id, start_date, end_date
ON public.client_fiscal_years
FOR EACH ROW EXECUTE FUNCTION public.prevent_client_fiscal_year_overlap();

CREATE FUNCTION public.guard_client_fiscal_year_close()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.status = 'closed' AND NEW.status <> 'closed' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A closed fiscal year cannot be reopened.';
  END IF;

  IF (NEW.start_date <> OLD.start_date OR NEW.end_date <> OLD.end_date)
     AND EXISTS (
       SELECT 1 FROM public.client_journal_entries je
       WHERE je.fiscal_year_id = OLD.id AND je.status = 'posted'
     ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Fiscal year dates cannot change after journal entries are posted.';
  END IF;

  IF OLD.status = 'open' AND NEW.status = 'closed' THEN
    IF EXISTS (
      SELECT 1 FROM public.client_journal_entries je
      WHERE je.fiscal_year_id = OLD.id AND je.status = 'draft'
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A fiscal year cannot close while draft journal entries remain.';
    END IF;
    NEW.closed_at := COALESCE(NEW.closed_at, now());
    NEW.is_current := false;
  END IF;

  RETURN NEW;
END;
$$;
CREATE TRIGGER client_fiscal_years_close_guard
BEFORE UPDATE ON public.client_fiscal_years
FOR EACH ROW EXECUTE FUNCTION public.guard_client_fiscal_year_close();

CREATE TABLE public.client_chart_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  parent_id uuid,
  account_code text NOT NULL CHECK (length(trim(account_code)) BETWEEN 1 AND 40),
  name_ar text NOT NULL CHECK (length(trim(name_ar)) BETWEEN 2 AND 180),
  name_en text,
  account_type text NOT NULL CHECK (account_type IN ('asset','liability','equity','revenue','expense','cost')),
  normal_balance text NOT NULL CHECK (normal_balance IN ('debit','credit')),
  is_postable boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  allow_reconciliation boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_chart_accounts_client_code_unique UNIQUE (client_id, account_code),
  CONSTRAINT client_chart_accounts_id_client_unique UNIQUE (id, client_id),
  CONSTRAINT client_chart_accounts_parent_fk FOREIGN KEY (parent_id, client_id)
    REFERENCES public.client_chart_accounts(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT client_chart_accounts_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id)
);
CREATE INDEX client_chart_accounts_client_parent_idx ON public.client_chart_accounts(client_id, parent_id);
CREATE INDEX client_chart_accounts_client_type_idx ON public.client_chart_accounts(client_id, account_type, is_active);

CREATE FUNCTION public.validate_client_chart_account_hierarchy()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  parent_postable boolean;
  parent_type text;
  parent_balance text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.client_id <> OLD.client_id THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A chart account cannot be moved to another client.';
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    SELECT is_postable, account_type, normal_balance
      INTO parent_postable, parent_type, parent_balance
    FROM public.client_chart_accounts
    WHERE id = NEW.parent_id AND client_id = NEW.client_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'Parent account does not belong to this client.';
    END IF;
    IF parent_postable THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A postable account cannot have child accounts.';
    END IF;
    IF parent_type <> NEW.account_type OR parent_balance <> NEW.normal_balance THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Child account type and normal balance must match its parent.';
    END IF;
  END IF;

  IF NEW.is_postable AND EXISTS (
    SELECT 1 FROM public.client_chart_accounts child
    WHERE child.parent_id = NEW.id AND child.client_id = NEW.client_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'An account with children cannot be postable.';
  END IF;

  IF TG_OP = 'UPDATE'
     AND EXISTS (
       SELECT 1
       FROM public.client_journal_lines jl
       JOIN public.client_journal_entries je ON je.id = jl.entry_id
       WHERE jl.account_id = OLD.id
         AND je.status = 'posted'
     )
     AND (
       NEW.account_code <> OLD.account_code
       OR NEW.account_type <> OLD.account_type
       OR NEW.normal_balance <> OLD.normal_balance
       OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
       OR NEW.is_postable <> OLD.is_postable
     ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Account structure cannot change after it is used in a posted journal entry.';
  END IF;

  RETURN NEW;
END;
$$;
CREATE TRIGGER client_chart_accounts_hierarchy_guard
BEFORE INSERT OR UPDATE ON public.client_chart_accounts
FOR EACH ROW EXECUTE FUNCTION public.validate_client_chart_account_hierarchy();

CREATE TABLE public.client_journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  fiscal_year_id uuid NOT NULL,
  entry_no text NOT NULL CHECK (length(trim(entry_no)) BETWEEN 2 AND 60),
  entry_date date NOT NULL,
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 2 AND 2000),
  currency_code varchar(3) NOT NULL DEFAULT 'EGP' CHECK (currency_code ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted')),
  source_type text,
  source_id uuid,
  reversal_of_id uuid,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  posted_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_journal_entries_number_unique UNIQUE (client_id, fiscal_year_id, entry_no),
  CONSTRAINT client_journal_entries_id_client_unique UNIQUE (id, client_id),
  CONSTRAINT client_journal_entries_fiscal_year_fk FOREIGN KEY (fiscal_year_id, client_id)
    REFERENCES public.client_fiscal_years(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT client_journal_entries_reversal_fk FOREIGN KEY (reversal_of_id, client_id)
    REFERENCES public.client_journal_entries(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT client_journal_entries_one_reversal UNIQUE (reversal_of_id),
  CONSTRAINT client_journal_entries_posting_fields_check CHECK (
    (status = 'draft' AND posted_by IS NULL AND posted_at IS NULL)
    OR (status = 'posted' AND posted_by IS NOT NULL AND posted_at IS NOT NULL)
  ),
  CONSTRAINT client_journal_entries_not_self_reversal CHECK (reversal_of_id IS NULL OR reversal_of_id <> id)
);
CREATE INDEX client_journal_entries_client_date_idx ON public.client_journal_entries(client_id, entry_date DESC);
CREATE INDEX client_journal_entries_year_status_idx ON public.client_journal_entries(fiscal_year_id, status, entry_date);

CREATE TABLE public.client_journal_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL,
  client_id uuid NOT NULL,
  account_id uuid NOT NULL,
  line_no integer NOT NULL CHECK (line_no > 0),
  description text,
  debit numeric(20,4) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(20,4) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT client_journal_lines_entry_line_unique UNIQUE (entry_id, line_no),
  CONSTRAINT client_journal_lines_entry_fk FOREIGN KEY (entry_id, client_id)
    REFERENCES public.client_journal_entries(id, client_id) ON DELETE CASCADE,
  CONSTRAINT client_journal_lines_account_fk FOREIGN KEY (account_id, client_id)
    REFERENCES public.client_chart_accounts(id, client_id) ON DELETE RESTRICT,
  CONSTRAINT client_journal_lines_one_side_check CHECK (
    (debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)
  )
);
CREATE INDEX client_journal_lines_entry_idx ON public.client_journal_lines(entry_id, line_no);
CREATE INDEX client_journal_lines_client_account_idx ON public.client_journal_lines(client_id, account_id);

CREATE FUNCTION public.guard_client_journal_line_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  target_entry_id uuid;
  entry_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_entry_id := OLD.entry_id;
    SELECT status INTO entry_status
    FROM public.client_journal_entries
    WHERE id = target_entry_id
    FOR UPDATE;

    -- A missing parent is only possible during its ON DELETE CASCADE.
    IF NOT FOUND THEN RETURN OLD; END IF;
    IF entry_status <> 'draft' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Journal lines are immutable after posting; create a reversal entry.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.entry_id <> OLD.entry_id OR NEW.client_id <> OLD.client_id THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A journal line cannot be moved between entries or clients.';
    END IF;
    target_entry_id := OLD.entry_id;
  ELSE
    target_entry_id := NEW.entry_id;
  END IF;

  SELECT status INTO entry_status
  FROM public.client_journal_entries
  WHERE id = target_entry_id
  FOR UPDATE;

  IF entry_status IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Journal lines can only be changed while their entry is a draft.';
  END IF;

  RETURN NEW;
END;
$$;
CREATE TRIGGER client_journal_lines_draft_only
BEFORE INSERT OR UPDATE OR DELETE ON public.client_journal_lines
FOR EACH ROW EXECUTE FUNCTION public.guard_client_journal_line_mutation();

CREATE FUNCTION public.guard_client_journal_entry_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status = 'posted' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted journal entries cannot be deleted; create a reversal entry.';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status = 'posted' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posted journal entries are immutable; create a reversal entry.';
  END IF;

  IF NEW.client_id <> OLD.client_id THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A journal entry cannot be moved to another client.';
  END IF;

  RETURN NEW;
END;
$$;
CREATE TRIGGER client_journal_entries_immutable
BEFORE UPDATE OR DELETE ON public.client_journal_entries
FOR EACH ROW EXECUTE FUNCTION public.guard_client_journal_entry_immutability();

CREATE FUNCTION public.validate_client_journal_entry_posting()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  year_status text;
  year_start date;
  year_end date;
  line_count bigint;
  debit_total numeric(20,4);
  credit_total numeric(20,4);
  original_status text;
BEGIN
  IF NEW.status = 'posted' AND (TG_OP = 'INSERT' OR OLD.status = 'draft') THEN
    SELECT status, start_date, end_date
      INTO year_status, year_start, year_end
    FROM public.client_fiscal_years
    WHERE id = NEW.fiscal_year_id AND client_id = NEW.client_id
    FOR UPDATE;

    IF NOT FOUND OR year_status <> 'open' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Journal entries can only be posted in an open fiscal year.';
    END IF;
    IF NEW.entry_date < year_start OR NEW.entry_date > year_end THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Journal entry date must be inside its fiscal year.';
    END IF;
    IF NEW.posted_by IS NULL OR NEW.posted_at IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Posting user and timestamp are required.';
    END IF;

    SELECT count(*), COALESCE(sum(debit), 0), COALESCE(sum(credit), 0)
      INTO line_count, debit_total, credit_total
    FROM public.client_journal_lines
    WHERE entry_id = NEW.id AND client_id = NEW.client_id;

    IF line_count < 2 OR debit_total <= 0 OR debit_total <> credit_total THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A journal entry must contain at least two lines and equal debit and credit totals.';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.client_journal_lines jl
      JOIN public.client_chart_accounts ca ON ca.id = jl.account_id AND ca.client_id = jl.client_id
      WHERE jl.entry_id = NEW.id
        AND (ca.is_active = false OR ca.is_postable = false)
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Journal entries can only use active postable accounts.';
    END IF;

    IF NEW.reversal_of_id IS NOT NULL THEN
      SELECT status INTO original_status
      FROM public.client_journal_entries
      WHERE id = NEW.reversal_of_id AND client_id = NEW.client_id
      FOR UPDATE;

      IF original_status IS DISTINCT FROM 'posted' THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Only a posted journal entry can be reversed.';
      END IF;

      IF EXISTS (
        SELECT 1
        FROM (
          SELECT account_id, sum(debit) AS debit, sum(credit) AS credit
          FROM public.client_journal_lines
          WHERE entry_id = NEW.id AND client_id = NEW.client_id
          GROUP BY account_id
        ) reversal
        FULL OUTER JOIN (
          SELECT account_id, sum(credit) AS debit, sum(debit) AS credit
          FROM public.client_journal_lines
          WHERE entry_id = NEW.reversal_of_id AND client_id = NEW.client_id
          GROUP BY account_id
        ) original USING (account_id)
        WHERE COALESCE(reversal.debit, 0) <> COALESCE(original.debit, 0)
           OR COALESCE(reversal.credit, 0) <> COALESCE(original.credit, 0)
      ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Reversal lines must exactly reverse the original account balances.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
CREATE TRIGGER client_journal_entries_validate_posting
BEFORE INSERT OR UPDATE OF status ON public.client_journal_entries
FOR EACH ROW EXECUTE FUNCTION public.validate_client_journal_entry_posting();

-- All accounting data is internal. Client portal access is granted only to separately approved reports.
ALTER TABLE public.client_fiscal_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_fiscal_years FORCE ROW LEVEL SECURITY;
CREATE POLICY client_fiscal_years_internal_only ON public.client_fiscal_years
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');

ALTER TABLE public.client_chart_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_chart_accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY client_chart_accounts_internal_only ON public.client_chart_accounts
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');

ALTER TABLE public.client_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_journal_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY client_journal_entries_internal_only ON public.client_journal_entries
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');

ALTER TABLE public.client_journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_journal_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY client_journal_lines_internal_only ON public.client_journal_lines
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');

REVOKE ALL PRIVILEGES ON TABLE
  public.client_fiscal_years,
  public.client_chart_accounts,
  public.client_journal_entries,
  public.client_journal_lines
FROM PUBLIC, anon, authenticated;

INSERT INTO public.permissions (code, module, action, name_ar, description)
VALUES
  ('accounting.view', 'accounting', 'view', 'عرض الملف المحاسبي', 'عرض السنوات المالية ودليل الحسابات والقيود'),
  ('accounting.fiscal_years.manage', 'accounting', 'fiscal_years.manage', 'إدارة السنوات المالية', 'إنشاء السنوات المالية وإغلاقها'),
  ('accounting.accounts.manage', 'accounting', 'accounts.manage', 'إدارة دليل الحسابات', 'إنشاء وتعديل الحسابات وتصنيفها'),
  ('accounting.journals.create', 'accounting', 'journals.create', 'إنشاء القيود اليومية', 'إنشاء وتعديل القيود قبل الترحيل'),
  ('accounting.journals.post', 'accounting', 'journals.post', 'ترحيل القيود اليومية', 'اعتماد وترحيل القيود المتوازنة'),
  ('accounting.journals.reverse', 'accounting', 'journals.reverse', 'عكس القيود المرحلة', 'إنشاء قيد عكسي موثق لقيد مرحل'),
  ('accounting.reports.view', 'accounting', 'reports.view', 'عرض التقارير المحاسبية', 'عرض الأستاذ وميزان المراجعة والقوائم')
ON CONFLICT (code) DO NOTHING;

COMMENT ON TABLE public.client_fiscal_years IS 'Financial years configured independently for each client company.';
COMMENT ON TABLE public.client_chart_accounts IS 'Client-specific hierarchical chart of accounts; not shared with firm internal finances.';
COMMENT ON TABLE public.client_journal_entries IS 'Double-entry journal headers. Posted entries are immutable and corrected through reversal entries.';
COMMENT ON TABLE public.client_journal_lines IS 'Debit and credit lines for client journal entries; posting requires balanced totals.';
