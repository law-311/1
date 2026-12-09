"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { nextEntityNumber } from "@/lib/numbering";
import { z } from "zod";
import { db } from "@platform/db/client";
import { auditLogs, clients, contractServices, contracts, services } from "@platform/db/schema";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { withTenantScope } from "@platform/db/tenant";

const validDate = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});

const contractInput = z.object({
  clientId: z.string().uuid(),
  startDate: validDate,
  endDate: validDate,
  scopeOfWork: z.string().trim().min(10).max(10000),
  deliverables: z.string().trim().max(5000).optional(),
  feesAmount: z.coerce.number().finite().min(0).max(999999999999),
  currency: z.enum(["EGP", "USD", "EUR"]),
  paymentMethod: z.string().trim().max(100).optional(),
  paymentFrequency: z.string().trim().max(100).optional(),
}).refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "تاريخ الانتهاء يجب ألا يسبق البداية" });

export async function createContract(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "contracts.create");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  const parsed = contractInput.safeParse(Object.fromEntries(formData.entries()));
  const serviceIds = formData.getAll("serviceId").map((value) => String(value));
  if (!parsed.success || serviceIds.length === 0 || serviceIds.length > 50 ||
      new Set(serviceIds).size !== serviceIds.length || serviceIds.some((id) => !z.string().uuid().safeParse(id).success)) {
    redirect("/contracts/new?error=validation");
  }
  const v = parsed.data;
  const selectedServices = serviceIds.map((serviceId) => {
    const feeValue = formData.get(`serviceFee_${serviceId}`);
    const fee = z.coerce.number().finite().min(0).max(999999999999).safeParse(feeValue);
    const note = z.string().trim().max(1000).safeParse(formData.get(`serviceNote_${serviceId}`) || "");
    if (!fee.success || !note.success) return null;
    return { serviceId, feeAmount: fee.data.toFixed(2), scopeNote: note.data || null };
  });
  if (selectedServices.some((service) => service === null)) redirect("/contracts/new?error=validation");
  const [client] = await withTenantScope(db, { userType: "internal" }, (tx) => tx.select({ id: clients.id, code: clients.code }).from(clients)
    .where(and(eq(clients.id, v.clientId), isNull(clients.deletedAt))).limit(1));
  const availableServices = await withTenantScope(db, { userType: "internal" }, (tx) => tx.select({ id: services.id }).from(services)
    .where(and(eq(services.isActive, true), inArray(services.id, serviceIds))));
  if (!client || availableServices.length !== serviceIds.length) redirect("/contracts/new?error=selection");
  const calculatedFees = selectedServices.reduce((total, service) => total + Number(service!.feeAmount), 0);
  if (Math.abs(calculatedFees - v.feesAmount) > 0.005) redirect("/contracts/new?error=fees");
  const id = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    // Automatic sequential numbering (CTR-YYYY-NNNN) guarded by an advisory
    // lock so concurrent writers cannot compute the same next value.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'CTR-' + new Date().getFullYear()}))`);
    const contractNo = await nextEntityNumber(tx, { prefix: "CTR", table: "contracts", column: "contract_no" });
    await tx.insert(contracts).values({
      id, contractNo, clientId: v.clientId, startDate: v.startDate, endDate: v.endDate,
      status: "draft", scopeOfWork: v.scopeOfWork, deliverables: v.deliverables || null,
      feesAmount: v.feesAmount.toFixed(2), currency: v.currency,
      paymentMethod: v.paymentMethod || null, paymentFrequency: v.paymentFrequency || null,
      createdBy: session.userId,
    });
    await tx.insert(contractServices).values(selectedServices.map((service) => ({
      id: randomUUID(), contractId: id, serviceId: service!.serviceId,
      feeAmount: service!.feeAmount, quantity: "1", scopeNote: service!.scopeNote,
    })));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "contract",
      entityId: id, clientId: v.clientId, action: "create",
      after: { contractNo, clientId: v.clientId, serviceIds, feesAmount: v.feesAmount, status: "draft" },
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
