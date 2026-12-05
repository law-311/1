"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@platform/db/client";
import { auditLogs, permissions, rolePermissions, roles, userRoles } from "@platform/db/schema";
import { requirePermission } from "@platform/auth/permissions";
import { getInternalSession } from "@/lib/auth";
import { withTenantScope } from "@platform/db/tenant";

const roleCodeSchema = z.string().trim().min(3).max(40).regex(/^[a-z][a-z0-9_]*$/, "رمز الدور يجب أن يبدأ بحرف إنجليزي ويحتوي على حروف صغيرة وأرقام وشرطة سفلية فقط");
const roleNameSchema = z.string().trim().min(2).max(100);

async function authorizeRoleManagement() {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "settings.roles.manage");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  return { session, database: db };
}

export async function createRole(formData: FormData) {
  const { session, database } = await authorizeRoleManagement();
  const parsed = z.object({
    code: roleCodeSchema,
    nameAr: roleNameSchema,
    description: z.string().trim().max(500).optional(),
  }).safeParse({
    code: formData.get("code"),
    nameAr: formData.get("nameAr"),
    description: formData.get("description") || "",
  });
  if (!parsed.success) redirect("/settings/roles?error=validation");

  const id = randomUUID();
  try {
    await withTenantScope(database, { userType: "internal" }, async (tx) => {
      await tx.insert(roles).values({
        id,
        code: parsed.data.code,
        nameAr: parsed.data.nameAr,
        description: parsed.data.description || null,
        scope: "internal",
        isSystem: false,
      });
      await tx.insert(auditLogs).values({
        actorType: "internal",
        actorId: session.userId,
        entityType: "role",
        entityId: id,
        action: "create",
        after: { code: parsed.data.code, nameAr: parsed.data.nameAr, scope: "internal" },
      });
    });
  } catch {
    redirect("/settings/roles?error=duplicate");
  }
  revalidatePath("/settings/roles");
  redirect("/settings/roles?created=1");
}

export async function saveRolePermissions(formData: FormData) {
  const { session, database } = await authorizeRoleManagement();
  const parsedRoleId = z.string().uuid().safeParse(formData.get("roleId"));
  const permissionIds = formData.getAll("permissionIds");
  const parsedPermissionIds = z.array(z.string().uuid()).max(300).safeParse(permissionIds);
  if (!parsedRoleId.success || !parsedPermissionIds.success) redirect("/settings/roles?error=validation");

  const uniquePermissionIds = [...new Set(parsedPermissionIds.data)];
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const [role] = await tx.select({ id: roles.id, code: roles.code, scope: roles.scope })
      .from(roles).where(eq(roles.id, parsedRoleId.data)).limit(1);
    if (!role || role.scope !== "internal" || role.code === "super_admin") {
      throw new Error("لا يمكن تعديل هذا الدور");
    }

    const validPermissions = uniquePermissionIds.length
      ? await tx.select({ id: permissions.id, code: permissions.code }).from(permissions)
        .where(inArray(permissions.id, uniquePermissionIds))
      : [];
    if (validPermissions.length !== uniquePermissionIds.length) {
      throw new Error("تحتوي القائمة على صلاحية غير معروفة");
    }

    const [currentAssignment] = await tx.select({ roleId: userRoles.roleId })
      .from(userRoles)
      .where(and(eq(userRoles.userId, session.userId), eq(userRoles.roleId, role.id)))
      .limit(1);
    if (currentAssignment && !validPermissions.some((item) => item.code === "settings.roles.manage")) {
      throw new Error("لا يمكنك إزالة صلاحية إدارة الأدوار من الدور المرتبط بحسابك الحالي");
    }

    const before = await tx.select({ code: permissions.code })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(eq(rolePermissions.roleId, role.id));

    await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, role.id));
    if (uniquePermissionIds.length) {
      await tx.insert(rolePermissions).values(uniquePermissionIds.map((permissionId) => ({
        roleId: role.id,
        permissionId,
      })));
    }

    await tx.insert(auditLogs).values({
      actorType: "internal",
      actorId: session.userId,
      entityType: "role",
      entityId: role.id,
      action: "permission_change",
      before: { permissions: before.map((item) => item.code) },
      after: { permissions: validPermissions.map((item) => item.code) },
    });
  });

  revalidatePath("/settings/roles");
  revalidatePath("/dashboard");
  redirect("/settings/roles?saved=1");
}
