"use server";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { auditLogs, clients, clientSubscriptions, subscriptionPlans } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
});
const field = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
};

async function guard() {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "subscriptions.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  return session;
}

export async function createPlan(form: FormData) {
  const session = await guard();
  const parsed = z.object({
    name: z.string().trim().min(2).max(200),
    description: z.string().trim().max(4000).optional(),
    price: z.string().trim().regex(/^\d{1,16}(?:\.\d{1,4})?$/),
    currencyCode: z.string().trim().regex(/^[A-Z]{3}$/).default("EGP"),
    durationDays: z.coerce.number().int().min(1).max(3650),
    features: z.string().trim().max(4000).optional(),
  }).safeParse({
    name: field(form, "name"), description: field(form, "description") || undefined,
    price: field(form, "price"), currencyCode: field(form, "currencyCode") || "EGP",
    durationDays: field(form, "durationDays"),
    features: field(form, "features") || undefined,
  });
  if (!parsed.success) redirect("/settings/subscriptions?error=validation");
  const data = parsed.data, id = randomUUID();
  const features = (data.features ?? "").split(/\n|،|,/).map((item) => item.trim()).filter(Boolean);
  await withTenantScope(db!, { userType: "internal" }, async (tx) => {
    await tx.insert(subscriptionPlans).values({
      id, name: data.name, description: data.description || null, price: data.price,
      currencyCode: data.currencyCode, durationDays: data.durationDays,
      features, createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "subscription_plan",
      entityId: id, action: "create", after: { name: data.name },
    });
  });
  revalidatePath("/settings/subscriptions");
  redirect("/settings/subscriptions?created=1");
}

export async function assignSubscription(form: FormData) {
  const session = await guard();
  const parsed = z.object({
    clientId: uuid, planId: uuid, startDate: isoDate, endDate: isoDate,
    notes: z.string().trim().max(4000).optional(),
  }).safeParse({
    clientId: field(form, "clientId"), planId: field(form, "planId"),
    startDate: field(form, "startDate"), endDate: field(form, "endDate"),
    notes: field(form, "notes") || undefined,
  });
  if (!parsed.success || parsed.data.startDate > parsed.data.endDate) {
    redirect("/settings/subscriptions?error=validation");
  }
  const data = parsed.data, id = randomUUID();
  await withTenantScope(db!, { userType: "internal" }, async (tx) => {
    const [client] = await tx.select({ id: clients.id }).from(clients)
      .where(eq(clients.id, data.clientId)).limit(1);
    if (!client) throw new Error("العميل غير موجود");
    await tx.insert(clientSubscriptions).values({
      id, clientId: data.clientId, planId: data.planId, status: "active",
      startDate: data.startDate, endDate: data.endDate, notes: data.notes || null,
      createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: data.clientId,
      entityType: "client_subscription", entityId: id, action: "create",
      after: { planId: data.planId, startDate: data.startDate, endDate: data.endDate },
    });
  });
  revalidatePath("/settings/subscriptions");
  redirect("/settings/subscriptions?created=1");
}
