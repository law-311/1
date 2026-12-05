"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@platform/db/client";
import { auditLogs, departments, services } from "@platform/db/schema";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { withTenantScope } from "@platform/db/tenant";

const serviceInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,39}$/),
  nameAr: z.string().trim().min(2).max(200),
  departmentId: z.union([z.string().uuid(), z.literal("")]).optional(),
  description: z.string().trim().max(2000).optional(),
  defaultPrice: z.union([z.literal(""), z.coerce.number().finite().min(0).max(999999999999)]).optional(),
  billingUnit: z.enum(["monthly", "quarterly", "annually", "one_time", "hourly", "custom"]),
});

async function authorized(permission: string) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, permission);
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  return session;
}

export async function createService(formData: FormData) {
  const session = await authorized("services.manage");
  const parsed = serviceInput.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/services?error=validation");
  const value = parsed.data;
  try {
    await withTenantScope(db!, { userType: "internal" }, async (tx) => {
      await tx.insert(services).values({
        code: value.code,
        nameAr: value.nameAr,
        departmentId: value.departmentId || null,
        description: value.description || null,
        defaultPrice: value.defaultPrice === "" || value.defaultPrice === undefined ? null : String(value.defaultPrice),
        billingUnit: value.billingUnit,
        isActive: true,
      });
      await tx.insert(auditLogs).values({
        actorType: "internal", actorId: session.userId, entityType: "service",
        action: "create", after: { code: value.code, nameAr: value.nameAr, billingUnit: value.billingUnit },
      });
    });
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      redirect("/services?error=duplicate");
    }
    throw error;
  }
  revalidatePath("/services");
  redirect("/services?created=1");
}

export async function updateService(formData: FormData) {
  const session = await authorized("services.manage");
  const id = z.string().uuid().parse(formData.get("serviceId"));
  const parsed = serviceInput.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/services?error=validation");
  const value = parsed.data;
  const [before] = await db!.select().from(services).where(eq(services.id, id)).limit(1);
  if (!before) redirect("/services?error=not-found");
  try {
    await withTenantScope(db!, { userType: "internal" }, async (tx) => {
      await tx.update(services).set({
        code: value.code, nameAr: value.nameAr, departmentId: value.departmentId || null,
        description: value.description || null,
        defaultPrice: value.defaultPrice === "" || value.defaultPrice === undefined ? null : String(value.defaultPrice),
        billingUnit: value.billingUnit, updatedAt: new Date(),
      }).where(eq(services.id, id));
      await tx.insert(auditLogs).values({
        actorType: "internal", actorId: session.userId, entityType: "service",
        entityId: id, action: "update",
        before: { code: before.code, nameAr: before.nameAr, isActive: before.isActive },
        after: { code: value.code, nameAr: value.nameAr, billingUnit: value.billingUnit },
      });
    });
  } catch {
    redirect("/services?error=duplicate");
  }
  revalidatePath("/services");
  revalidatePath("/contracts/new");
  redirect("/services?updated=1");
}

export async function toggleService(formData: FormData) {
  const session = await authorized("services.manage");
  const id = z.string().uuid().parse(formData.get("serviceId"));
  const [before] = await db!.select().from(services).where(eq(services.id, id)).limit(1);
  if (!before) redirect("/services?error=not-found");
  await withTenantScope(db!, { userType: "internal" }, async (tx) => {
    await tx.update(services).set({ isActive: !before.isActive, updatedAt: new Date() }).where(and(eq(services.id, id), eq(services.isActive, before.isActive)));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "service",
      entityId: id, action: "update",
      before: { isActive: before.isActive }, after: { isActive: !before.isActive },
    });
  });
  revalidatePath("/services");
  revalidatePath("/contracts/new");
  redirect("/services?updated=1");
}
