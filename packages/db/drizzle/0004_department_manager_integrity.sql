-- Keep department managers active and assigned to the department they manage.
CREATE OR REPLACE FUNCTION enforce_department_manager_assignment()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  manager_department_id uuid;
  manager_status user_status;
BEGIN
  IF NEW.manager_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT department_id, status
    INTO manager_department_id, manager_status
    FROM users
   WHERE id = NEW.manager_id;

  IF NOT FOUND
     OR manager_department_id IS DISTINCT FROM NEW.id
     OR manager_status <> 'active'
     OR NEW.is_active IS NOT TRUE THEN
    RAISE EXCEPTION 'Department manager must be an active user assigned to the same active department'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER departments_manager_assignment_check
BEFORE INSERT OR UPDATE OF manager_id, is_active ON departments
FOR EACH ROW
EXECUTE FUNCTION enforce_department_manager_assignment();

CREATE OR REPLACE FUNCTION prevent_invalid_department_manager_user_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM departments
     WHERE manager_id = NEW.id
       AND (
         NEW.department_id IS DISTINCT FROM departments.id
         OR NEW.status <> 'active'
       )
  ) THEN
    RAISE EXCEPTION 'Reassign the department manager before changing their department or suspending the account'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER users_department_manager_integrity_check
BEFORE UPDATE OF department_id, status ON users
FOR EACH ROW
EXECUTE FUNCTION prevent_invalid_department_manager_user_change();
