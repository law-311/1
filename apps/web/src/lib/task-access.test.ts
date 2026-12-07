import assert from "node:assert/strict";
import test from "node:test";
import { canManageTaskDepartment } from "./task-access";

test("view_all permits task operations across departments", () => {
  assert.equal(canManageTaskDepartment(new Set(["tasks.view_all"]), null, "dept-b"), true);
});

test("view_department permits task operations only in the user's department", () => {
  const permissions = new Set(["tasks.view_department"]);
  assert.equal(canManageTaskDepartment(permissions, "dept-a", "dept-a"), true);
  assert.equal(canManageTaskDepartment(permissions, "dept-a", "dept-b"), false);
});

test("task creation alone does not grant cross-department access", () => {
  assert.equal(canManageTaskDepartment(new Set(["tasks.create"]), "dept-a", "dept-b"), false);
  assert.equal(canManageTaskDepartment(new Set(["tasks.view_department"]), null, "dept-a"), false);
});
