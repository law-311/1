-- Pin trigger-function name resolution to an empty search_path.
-- All referenced application objects are schema-qualified to prevent object-shadowing.
CREATE OR REPLACE FUNCTION public.enforce_department_manager_assignment()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
DECLARE
  manager_department_id uuid;
  manager_status public.user_status;
BEGIN
  IF NEW.manager_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT department_id, status
    INTO manager_department_id, manager_status
    FROM public.users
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
$function$;

CREATE OR REPLACE FUNCTION public.prevent_invalid_department_manager_user_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.departments
     WHERE manager_id = NEW.id
       AND (
         NEW.department_id IS DISTINCT FROM public.departments.id
         OR NEW.status <> 'active'
       )
  ) THEN
    RAISE EXCEPTION 'Reassign the department manager before changing their department or suspending the account'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;
