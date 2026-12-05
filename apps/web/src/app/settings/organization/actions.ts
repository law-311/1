"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { auditLogs, departments, organizations, users } from "@platform/db/schema";
import { db } from "@platform/db/client";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

async function authorize(permission: "settings.manage" | "settings.departments.manage") {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, permission);
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  return { session, database: db };
}

const optionalText = (max: number) => z.string().trim().max(max).optional().transform((value) => value || null);

export async function saveOrganizationSettings(formData: FormData) {
  const { session, database } = await authorize("settings.manage");
  const parsed = z.object({
    nameAr: z.string().trim().min(2).max(180),
    nameEn: optionalText(180),
    legalForm: optionalText(120),
    taxId: optionalText(80),
    commercialRegNo: optionalText(80),
    phone: optionalText(40),
    email: z.union([z.literal(""), z.string().trim().email().max(200)]).optional(),
    website: z.union([z.literal(""), z.string().trim().url().max(200)]).optional(),
    addressGovernorate: optionalText(100),
    addressCity: optionalText(100),
    addressStreet: optionalText(240),
    fiscalYearStartMonth: z.coerce.number().int().min(1).max(12),
    defaultCurrency: z.string().trim().length(3).regex(/^[A-Za-z]{3}$/).transform((value) => value.toUpperCase()),
    timezone: z.string().trim().min(3).max(80),
  }).safeParse({
    nameAr: formData.get("nameAr"),
    nameEn: formData.get("nameEn") || "",
    legalForm: formData.get("legalForm") || "",
    taxId: formData.get("taxId") || "",
    commercialRegNo: formData.get("commercialRegNo") || "",
    phone: formData.get("phone") || "",
    email: formData.get("email") || "",
    website: formData.get("website") || "",
    addressGovernorate: formData.get("addressGovernorate") || "",
    addressCity: formData.get("addressCity") || "",
    addressStreet: formData.get("addressStreet") || "",
    fiscalYearStartMonth: formData.get("fiscalYearStartMonth"),
    defaultCurrency: formData.get("defaultCurrency"),
    timezone: formData.get("timezone"),
  });
  if (!parsed.success) redirect("/settings/organization?error=organization");

  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const [existing] = await tx.select({ id: organizations.id }).from(organizations).limit(1);
    const values = { ...parsed.data, email: parsed.data.email || null, website: parsed.data.website || null, updatedAt: new Date() };
    if (existing) {
      await tx.update(organizations).set(values).where(eq(organizations.id, existing.id));
      await tx.insert(auditLogs).values({
        actorType: "internal", actorId: session.userId, entityType: "organization",
        entityId: existing.id, action: "update", after: parsed.data,
      });
    } else {
      const id = randomUUID();
      await tx.insert(organizations).values({ id, ...values });
      await tx.insert(auditLogs).values({
        actorType: "internal", actorId: session.userId, entityType: "organization",
        entityId: id, action: "create", after: parsed.data,
      });
    }
  });

  revalidatePath("/settings/organization");
  revalidatePath("/dashboard");
  redirect("/settings/organization?saved=1");
}

export async function createDepartment(formData: FormData) {
  const { session, database } = await authorize("settings.departments.manage");
  const parsed = z.object({
    code: z.string().trim().min(2).max(40).regex(/^[a-z][a-z0-9_-]*$/),
    nameAr: z.string().trim().min(2).max(120),
  }).safeParse({ code: formData.get("code"), nameAr: formData.get("nameAr") });
  if (!parsed.success) redirect("/settings/organization?error=department");
  const id = randomUUID();

  try {
    await withTenantScope(database, { userType: "internal" }, async (tx) => {
      await tx.insert(departments).values({ id, ...parsed.data });
      await tx.insert(auditLogs).values({
        actorType: "internal", actorId: session.userId, entityType: "department",
        entityId: id, action: "create", after: parsed.data,
      });
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      redirect("/settings/organization?error=department-duplicate");
    }
    throw error;
  }

  revalidatePath("/settings/organization");
  revalidatePath("/settings/users");
  redirect("/settings/organization?departmentCreated=1");
}

export async function updateDepartment(formData: FormData) {
  const { session, database } = await authorize("settings.departments.manage");
  const parsed = z.object({
    departmentId: z.string().uuid(),
    nameAr: z.string().trim().min(2).max(120),
    managerId: z.union([z.string().uuid(), z.literal("")]),
    isActive: z.enum(["true", "false"]),
  }).safeParse({
    departmentId: formData.get("departmentId"),
    nameAr: formData.get("nameAr"),
    managerId: formData.get("managerId") || "",
    isActive: formData.get("isActive"),
  });
  if (!parsed.success) redirect("/settings/organization?error=department");
  const { departmentId, nameAr, managerId, isActive } = parsed.data;

  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const [current] = await tx.select({
      id: departments.id, code: departments.code, nameAr: departments.nameAr,
      managerId: departments.managerId, isActive: departments.isActive,
    }).from(departments).where(eq(departments.id, departmentId)).limit(1);
    if (!current) throw new Error("DEPARTMENT_NOT_FOUND");

    if (managerId) {
      const [manager] = await tx.select({ id: users.id }).from(users).where(and(
        eq(users.id, managerId), eq(users.departmentId, departmentId), eq(users.status, "active"),
      )).limit(1);
      if (!manager) redirect("/settings/organization?error=manager");
    }

    const nextActive = isActive === "true";
    const nextManagerId = nextActive ? (managerId || null) : null;
    await tx.update(departments).set({
      nameAr, managerId: nextManagerId, isActive: nextActive, updatedAt: new Date(),
    }).where(eq(departments.id, departmentId));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "department",
      entityId: departmentId, action: "update",
      before: { nameAr: current.nameAr, managerId: current.managerId, isActive: current.isActive },
      after: { nameAr, managerId: nextManagerId, isActive: nextActive },
    });
  });

  revalidatePath("/settings/organization");
  revalidatePath("/settings/users");
  revalidatePath("/dashboard");
  redirect("/settings/organization?departmentUpdated=1");
}
