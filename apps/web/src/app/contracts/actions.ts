"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@platform/db/client";
import { auditLogs, clients, contractServices, contracts, services } from "@platform/db/schema";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { withTenantScope } from "@platform/db/tenant";

const contractInput = z.object({
  clientId: z.string().uuid(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scopeOfWork: z.string().trim().min(10).max(10000),
  deliverables: z.string().trim().max(5000).optional(),
  feesAmount: z.coerce.number().finite().min(0).max(999999999999),
  currency: z.enum(["EGP", "USD", "EUR"]),
  paymentMethod: z.string().trim().max(100).optional(),
  paymentFrequency: z.string().trim().max(100).optional(),
  serviceId: z.string().uuid(),
  serviceFee: z.coerce.number().finite().min(0).max(999999999999),
  serviceNote: z.string().trim().max(1000).optional(),
}).refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "تاريخ الانتهاء يجب ألا يسبق البداية" });

export async function createContract(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "contracts.create");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  const parsed = contractInput.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/contracts/new?error=validation");
  const v = parsed.data;
  const [client] = await withTenantScope(db, { userType: "internal" }, (tx) => tx.select({ id: clients.id, code: clients.code }).from(clients)
    .where(and(eq(clients.id, v.clientId), isNull(clients.deletedAt))).limit(1));
  const [service] = await db.select({ id: services.id }).from(services)
    .where(and(eq(services.id, v.serviceId), eq(services.isActive, true))).limit(1);
  if (!client || !service) redirect("/contracts/new?error=selection");
  const id = randomUUID();
  const contractNo = `CTR-${new Date().getFullYear()}-${id.slice(0, 8).toUpperCase()}`;
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    await tx.insert(contracts).values({
      id, contractNo, clientId: v.clientId, startDate: v.startDate, endDate: v.endDate,
      status: "draft", scopeOfWork: v.scopeOfWork, deliverables: v.deliverables || null,
      feesAmount: v.feesAmount.toFixed(2), currency: v.currency,
      paymentMethod: v.paymentMethod || null, paymentFrequency: v.paymentFrequency || null,
      createdBy: session.userId,
    });
    await tx.insert(contractServices).values({
      id: randomUUID(), contractId: id, serviceId: v.serviceId,
      feeAmount: v.serviceFee.toFixed(2), quantity: "1", scopeNote: v.serviceNote || null,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "contract",
      entityId: id, clientId: v.clientId, action: "create",
      after: { contractNo, clientId: v.clientId, serviceId: v.serviceId, feesAmount: v.feesAmount, status: "draft" },
    });
  });
  revalidatePath("/contracts");
  revalidatePath(`/clients/${v.clientId}`);
  redirect(`/contracts/${id}`);
}

export async function approveContract(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "contracts.approve");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  const id = z.string().uuid().parse(formData.get("contractId"));
  const [contract] = await withTenantScope(db, { userType: "internal" }, (tx) => tx.select().from(contracts)
    .where(and(eq(contracts.id, id), isNull(contracts.deletedAt))).limit(1));
  if (!contract) redirect("/contracts?error=not-found");
  if (contract.status !== "draft") redirect(`/contracts/${id}?error=not-draft`);
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const updated = await tx.update(contracts).set({
      status: "active", approvedBy: session.userId, approvedAt: new Date(), updatedAt: new Date(),
    }).where(and(eq(contracts.id, id), eq(contracts.status, "draft"))).returning({ id: contracts.id });
    if (updated.length !== 1) throw new Error("تم تغيير حالة العقد بواسطة مستخدم آخر؛ أعد تحميل الصفحة");
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "contract",
      entityId: id, clientId: contract.clientId, action: "approve",
      before: { status: "draft" }, after: { status: "active" },
    });
  });
  revalidatePath("/contracts");
  revalidatePath(`/contracts/${id}`);
  revalidatePath(`/clients/${contract.clientId}`);
  redirect(`/contracts/${id}?approved=1`);
}
