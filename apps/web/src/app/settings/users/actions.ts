"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { hashPassword } from "@platform/auth/password";
import { requirePermission } from "@platform/auth/permissions";
import { auditLogs, departments, roles, sessions, userRoles, users } from "@platform/db/schema";
import { db } from "@platform/db/client";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

const userSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().email().max(200).toLowerCase(),
  phone: z.string().trim().max(40).optional(),
  jobTitle: z.string().trim().max(120).optional(),
  departmentId: z.union([z.string().uuid(), z.literal("")]).optional(),
  temporaryPassword: z.string().min(12).max(128),
  roleIds: z.array(z.string().uuid()).min(1).max(30),
});

async function authorize() {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "settings.users.manage");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  return { session, database: db };
}

export async function createInternalUser(formData: FormData) {
  const { session, database } = await authorize();
  const parsed = userSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    phone: formData.get("phone") || "",
    jobTitle: formData.get("jobTitle") || "",
    departmentId: formData.get("departmentId") || "",
    temporaryPassword: formData.get("temporaryPassword"),
    roleIds: formData.getAll("roleIds"),
  });
  if (!parsed.success) redirect("/settings/users?error=validation");

  const value = parsed.data;
  const roleIds = [...new Set(value.roleIds)];
  const passwordHash = await hashPassword(value.temporaryPassword);
  const id = randomUUID();

  try {
    await withTenantScope(database, { userType: "internal" }, async (tx) => {
      if (value.departmentId) {
        const [department] = await tx.select({ id: departments.id })
          .from(departments).where(and(eq(departments.id, value.departmentId), eq(departments.isActive, true))).limit(1);
        if (!department) throw new Error("DEPARTMENT_INVALID");
      }
      const validRoles = await tx.select({ id: roles.id })
        .from(roles).where(and(inArray(roles.id, roleIds), eq(roles.scope, "internal"), ne(roles.code, "super_admin")));
      if (validRoles.length !== roleIds.length) throw new Error("ROLE_INVALID");

      await tx.insert(users).values({
        id, fullName: value.fullName, email: value.email,
        phone: value.phone || null, jobTitle: value.jobTitle || null,
        departmentId: value.departmentId || null,
        passwordHash, status: "active", mustChangePassword: true,
      });
      await tx.insert(userRoles).values(roleIds.map((roleId) => ({ userId: id, roleId })));
      await tx.insert(auditLogs).values({
        actorType: "internal", actorId: session.userId,
        entityType: "user", entityId: id, action: "create",
        after: { fullName: value.fullName, email: value.email, departmentId: value.departmentId || null, roleIds, mustChangePassword: true },
      });
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      redirect("/settings/users?error=email");
    }
    if (error instanceof Error && (error.message === "ROLE_INVALID" || error.message === "DEPARTMENT_INVALID")) {
      redirect("/settings/users?error=assignment");
    }
    throw error;
  }

  revalidatePath("/settings/users");
  redirect("/settings/users?created=1");
}

export async function updateInternalUser(formData: FormData) {
  const { session, database } = await authorize();
  const userId = z.string().uuid().safeParse(formData.get("userId"));
  const fullName = z.string().trim().min(2).max(150).safeParse(formData.get("fullName"));
  const phone = z.string().trim().max(40).safeParse(formData.get("phone") || "");
  const jobTitle = z.string().trim().max(120).safeParse(formData.get("jobTitle") || "");
  const departmentId = z.union([z.string().uuid(), z.literal("")]).safeParse(formData.get("departmentId") || "");
  const roleIdsResult = z.array(z.string().uuid()).min(1).max(30).safeParse(formData.getAll("roleIds"));
  if (!userId.success || !fullName.success || !phone.success || !jobTitle.success || !departmentId.success || !roleIdsResult.success) {
    redirect("/settings/users?error=validation");
  }
  if (userId.data === session.userId) redirect("/settings/users?error=self");

  const roleIds = [...new Set(roleIdsResult.data)];
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const [target] = await tx.select({ id: users.id, email: users.email, departmentId: users.departmentId })
      .from(users).where(eq(users.id, userId.data)).limit(1);
    if (!target) throw new Error("المستخدم غير موجود");
    const [protectedRole] = await tx.select({ id: roles.id }).from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(and(eq(userRoles.userId, userId.data), eq(roles.code, "super_admin"))).limit(1);
    if (protectedRole) redirect("/settings/users?error=protected");
    const [managedDepartment] = await tx.select({ id: departments.id })
      .from(departments).where(eq(departments.managerId, userId.data)).limit(1);
    if (managedDepartment && departmentId.data !== managedDepartment.id) {
      redirect("/settings/organization?error=manager-reassign");
    }
    if (departmentId.data) {
      const [department] = await tx.select({ id: departments.id, isActive: departments.isActive })
        .from(departments).where(eq(departments.id, departmentId.data)).limit(1);
      if (!department || (!department.isActive && target.departmentId !== department.id)) {
        throw new Error("القسم غير صالح");
      }
    }
    const validRoles = await tx.select({ id: roles.id })
      .from(roles).where(and(inArray(roles.id, roleIds), eq(roles.scope, "internal"), ne(roles.code, "super_admin")));
    if (validRoles.length !== roleIds.length) throw new Error("الدور غير صالح");

    const beforeRoles = await tx.select({ roleId: userRoles.roleId }).from(userRoles).where(eq(userRoles.userId, userId.data));
    await tx.update(users).set({
      fullName: fullName.data, phone: phone.data || null, jobTitle: jobTitle.data || null,
      departmentId: departmentId.data || null, updatedAt: new Date(),
    }).where(eq(users.id, userId.data));
    await tx.delete(userRoles).where(eq(userRoles.userId, userId.data));
    await tx.insert(userRoles).values(roleIds.map((roleId) => ({ userId: userId.data, roleId })));
    await tx.update(sessions).set({ revokedAt: new Date() }).where(and(
      eq(sessions.userType, "internal"), eq(sessions.userId, userId.data), isNull(sessions.revokedAt),
    ));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId,
      entityType: "user", entityId: userId.data, action: "permission_change",
      before: { roleIds: beforeRoles.map((item) => item.roleId) },
      after: { roleIds, fullName: fullName.data, departmentId: departmentId.data || null },
    });
  });

  revalidatePath("/settings/users");
  redirect("/settings/users?updated=1");
}

export async function setInternalUserStatus(formData: FormData) {
  const { session, database } = await authorize();
  const userId = z.string().uuid().safeParse(formData.get("userId"));
  const status = z.enum(["active", "suspended"]).safeParse(formData.get("status"));
  if (!userId.success || !status.success) redirect("/settings/users?error=validation");
  if (userId.data === session.userId) redirect("/settings/users?error=self");

  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const [protectedRole] = await tx.select({ id: roles.id }).from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(and(eq(userRoles.userId, userId.data), eq(roles.code, "super_admin"))).limit(1);
    if (protectedRole) redirect("/settings/users?error=protected");

    if (status.data === "suspended") {
      const [managedDepartment] = await tx.select({ id: departments.id })
        .from(departments).where(eq(departments.managerId, userId.data)).limit(1);
      if (managedDepartment) redirect("/settings/users?error=department-manager");
    }

    const rows = await tx.update(users).set({ status: status.data, updatedAt: new Date() })
      .where(eq(users.id, userId.data)).returning({ id: users.id });
    if (!rows.length) redirect("/settings/users?error=not-found");

    if (status.data === "suspended") {
      await tx.update(sessions).set({ revokedAt: new Date() }).where(and(
        eq(sessions.userType, "internal"), eq(sessions.userId, userId.data), isNull(sessions.revokedAt),
      ));
    }
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId,
      entityType: "user", entityId: userId.data, action: "permission_change",
      after: { status: status.data },
    });
  });

  revalidatePath("/settings/users");
  revalidatePath("/settings/organization");
  redirect("/settings/users?updated=1");
}

export async function resetInternalUserPassword(formData: FormData) {
  const { session, database } = await authorize();
  const userId = z.string().uuid().safeParse(formData.get("userId"));
  const password = z.string().min(12).max(128).safeParse(formData.get("temporaryPassword"));
  if (!userId.success || !password.success) redirect("/settings/users?error=validation");
  if (userId.data === session.userId) redirect("/settings/users?error=self");

  const passwordHash = await hashPassword(password.data);
  const rows = await database.update(users).set({
    passwordHash, mustChangePassword: true, failedAttempts: 0, lockedUntil: null, updatedAt: new Date(),
  }).where(eq(users.id, userId.data)).returning({ id: users.id });
  if (!rows.length) redirect("/settings/users?error=not-found");

  await database.update(sessions).set({ revokedAt: new Date() }).where(and(
    eq(sessions.userType, "internal"), eq(sessions.userId, userId.data), isNull(sessions.revokedAt),
  ));
  await database.insert(auditLogs).values({
    actorType: "internal", actorId: session.userId,
    entityType: "user", entityId: userId.data, action: "permission_change",
    after: { passwordReset: true, mustChangePassword: true, sessionsRevoked: true },
  });
  revalidatePath("/settings/users");
  redirect("/settings/users?passwordReset=1");
}
