-- Legal case files and hearing calendar with explicit client publication controls.
CREATE TABLE legal_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_no text NOT NULL UNIQUE,
  client_id uuid NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  case_type text NOT NULL CHECK (length(trim(case_type)) BETWEEN 2 AND 80),
  court text NOT NULL CHECK (length(trim(court)) BETWEEN 2 AND 180),
  circuit text,
  case_number text,
  case_year integer CHECK (case_year IS NULL OR case_year BETWEEN 1900 AND 2200),
  subject text NOT NULL CHECK (length(trim(subject)) BETWEEN 3 AND 5000),
  parties text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','suspended','reserved','judgment_issued','closed')),
  assigned_lawyer_id uuid REFERENCES users(id) ON DELETE SET NULL,
  next_hearing_at date,
  source_reference text,
  client_visible boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX legal_cases_client_status_idx ON legal_cases(client_id,status);
CREATE INDEX legal_cases_lawyer_idx ON legal_cases(assigned_lawyer_id,status);
CREATE INDEX legal_cases_next_hearing_idx ON legal_cases(next_hearing_at);

CREATE TABLE legal_hearings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES legal_cases(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  hearing_date date NOT NULL,
  hearing_time text,
  court text NOT NULL,
  circuit text,
  judge text,
  purpose text NOT NULL CHECK (length(trim(purpose)) BETWEEN 2 AND 1000),
  outcome text NOT NULL DEFAULT 'scheduled' CHECK (outcome IN ('scheduled','adjourned','reserved','judgment','struck_out','attendance_proved','other')),
  next_action text,
  source_reference text,
  attended_by uuid REFERENCES users(id) ON DELETE SET NULL,
  notes text,
  client_visible boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX legal_hearings_case_date_idx ON legal_hearings(case_id,hearing_date);
CREATE INDEX legal_hearings_client_date_idx ON legal_hearings(client_id,hearing_date);

ALTER TABLE legal_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE legal_cases FORCE ROW LEVEL SECURITY;
CREATE POLICY legal_cases_tenant_policy ON legal_cases
  USING (
    current_setting('app.user_type',true) = 'internal'
    OR (current_setting('app.user_type',true) = 'client'
      AND client_id::text = current_setting('app.client_id',true)
      AND client_visible = true)
  )
  WITH CHECK (current_setting('app.user_type',true) = 'internal');

ALTER TABLE legal_hearings ENABLE ROW LEVEL SECURITY;
ALTER TABLE legal_hearings FORCE ROW LEVEL SECURITY;
CREATE POLICY legal_hearings_tenant_policy ON legal_hearings
  USING (
    current_setting('app.user_type',true) = 'internal'
    OR (current_setting('app.user_type',true) = 'client'
      AND client_id::text = current_setting('app.client_id',true)
      AND client_visible = true
      AND EXISTS (SELECT 1 FROM legal_cases c
        WHERE c.id = case_id AND c.client_id = legal_hearings.client_id AND c.client_visible = true))
  )
  WITH CHECK (current_setting('app.user_type',true) = 'internal');
