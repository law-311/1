-- Contract lifecycle: renewals, termination metadata, and auditable annexes.
ALTER TABLE contracts
  ADD COLUMN parent_contract_id uuid REFERENCES contracts(id) ON DELETE RESTRICT,
  ADD COLUMN terminated_at timestamptz,
  ADD COLUMN terminated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN termination_reason text;

CREATE INDEX contracts_parent_contract_idx ON contracts(parent_contract_id);

CREATE TABLE contract_annexes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  annex_no text NOT NULL UNIQUE,
  contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE RESTRICT,
  title text NOT NULL,
  content text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'rejected')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT contract_annex_approval_integrity CHECK (
    (status = 'approved' AND approved_by IS NOT NULL AND approved_at IS NOT NULL)
    OR status <> 'approved'
  )
);

CREATE INDEX contract_annexes_contract_idx ON contract_annexes(contract_id, created_at DESC);
ALTER TABLE contract_annexes ENABLE ROW LEVEL SECURITY;
ALTER TABLE contract_annexes FORCE ROW LEVEL SECURITY;
CREATE POLICY contract_annexes_internal_access ON contract_annexes
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY contract_annexes_client_access ON contract_annexes
  USING (
    current_setting('app.user_type', true) = 'client'
    AND contract_id IN (
      SELECT c.id FROM contracts c
      WHERE c.client_id::text = current_setting('app.client_id', true)
        AND c.status <> 'draft'
        AND contract_annexes.status = 'approved'
    )
  )
  WITH CHECK (false);
