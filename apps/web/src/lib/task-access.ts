export function canManageTaskDepartment(
  permissions: ReadonlySet<string>,
  userDepartmentId: string | null,
  targetDepartmentId: string,
): boolean {
  return permissions.has("tasks.view_all")
    || (permissions.has("tasks.view_department")
      && userDepartmentId !== null
      && userDepartmentId === targetDepartmentId);
}
