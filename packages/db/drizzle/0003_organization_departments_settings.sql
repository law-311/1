-- Enforce the single-organization model used by the institution settings screen.
DO $$
BEGIN
  IF (SELECT count(*) FROM organizations) > 1 THEN
    RAISE EXCEPTION 'Cannot enforce a single organization: multiple organization rows already exist';
  END IF;
END $$;

CREATE UNIQUE INDEX organizations_singleton_unique ON organizations ((true));
CREATE INDEX departments_active_name_idx ON departments (is_active, name_ar);
CREATE INDEX departments_manager_idx ON departments (manager_id) WHERE manager_id IS NOT NULL;
