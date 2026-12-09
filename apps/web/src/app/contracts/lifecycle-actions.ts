"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNull, sql } from "drizzle-orm";
import { nextEntityNumber } from "@/lib/numbering";
import { z } from "zod";
import { db } from "@platform/db/client";
import { auditLogs, contractAnnexes, contractServices, contracts } from "@platform/db/schema";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { withTenantScope } from "@platform/db/tenant";

async function authorize(permission: string) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, permission);
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  return { session, database: db };
}

const contractIdSchema = z.string().uuid();
const validContractDate = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});

const annexInput = z.object({
  contractId: contractIdSchema,
  title: z.string().trim().min(3).max(200),
  content: z.string().trim().min(10).max(10000),
});

export async function createContractAnnex(formData: FormData) {
  const { session, database } = await authorize("contracts.annex");
  const parsed = annexInput.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/contracts?error=validation");
  const [contract] = await withTenantScope(database, { userType: "internal" }, (tx) =>
    tx.select({ id: contracts.id, clientId: contracts.clientId, contractNo: contracts.contractNo, status: contracts.status })
      .from(contracts).where(and(eq(contracts.id, parsed.data.contractId), isNull(contracts.deletedAt))).limit(1));
  if (!contract || !["active", "expiring"].includes(contract.status)) redirect("/contracts?error=not-active");
  const id = randomUUID();
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'ANX-' + new Date().getFullYear()}))`);
    const annexNo = await nextEntityNumber(tx, { prefix: "ANX", table: "contract_annexes", column: "annex_no" });
    await tx.insert(contractAnnexes).values({
      id, annexNo, contractId: contract.id, title: parsed.data.title,
      content: parsed.data.content, createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: contract.clientId,
      entityType: "contract_annex", entityId: id, action: "create",
      after: { annexNo, contractId: contract.id, status: "draft" },
    });
  });
  revalidatePath(`/contracts/${contract.id}`);
  redirect(`/contracts/${contract.id}?annexCreated=1`);
}

export async function approveContractAnnex(formData: FormData) {
  const { session, database } = await authorize("contracts.approve");
  const id = contractIdSchema.parse(formData.get("annexId"));
  const [annex] = await withTenantScope(database, { userType: "internal" }, (tx) =>
    tx.select({ annex: contractAnnexes, clientId: contracts.clientId, contractStatus: contracts.status })
      .from(contractAnnexes).innerJoin(contracts, eq(contractAnnexes.contractId, contracts.id))
      .where(eq(contractAnnexes.id, id)).limit(1));
  if (!annex || annex.annex.status !== "draft" || !["active", "expiring"].includes(annex.contractStatus)) redirect("/contracts?error=annex-not-draft");
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const rows = await tx.update(contractAnnexes).set({
      status: "approved", approvedBy: session.userId, approvedAt: new Date(), updatedAt: new Date(),
    }).where(and(eq(contractAnnexes.id, id), eq(contractAnnexes.status, "draft"))).returning({ id: contractAnnexes.id });
    if (!rows.length) throw new Error("تم تغيير حالة الملحق بواسطة مستخدم آخر");
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: annex.clientId,
      entityType: "contract_annex", entityId: id, action: "approve",
      before: { status: "draft" }, after: { status: "approved" },
    });
  });
  revalidatePath(`/contracts/${annex.annex.contractId}`);
  redirect(`/contracts/${annex.annex.contractId}?annexApproved=1`);
}

export async function renewContract(formData: FormData) {
  const { session, database } = await authorize("contracts.annex");
  const parsed = z.object({
    contractId: contractIdSchema,
    startDate: validContractDate,
    endDate: validContractDate,
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success || parsed.data.endDate < parsed.data.startDate) redirect("/contracts?error=validation");
  const [source] = await withTenantScope(database, { userType: "internal" }, (tx) =>
    tx.select().from(contracts).where(and(eq(contracts.id, parsed.data.contractId), isNull(contracts.deletedAt))).limit(1));
  if (!source || !["active", "expiring", "expired"].includes(source.status)) redirect("/contracts?error=not-renewable");
  const sourceServices = await withTenantScope(database, { userType: "internal" }, (tx) =>
    tx.select().from(contractServices).where(eq(contractServices.contractId, source.id)));
  if (!sourceServices.length) redirect(`/contracts/${source.id}?error=no-services`);
  const newId = randomUUID();
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'CTR-' + new Date().getFullYear()}))`);
    const contractNo = await nextEntityNumber(tx, { prefix: "CTR", table: "contracts", column: "contract_no" });
    const changed = await tx.update(contracts).set({ status: "renewed", updatedAt: new Date() })
      .where(and(eq(contracts.id, source.id), eq(contracts.status, source.status))).returning({ id: contracts.id });
    if (!changed.length) throw new Error("تغيرت حالة العقد؛ أعد المحاولة");
    await tx.insert(contracts).values({
      id: newId, contractNo, parentContractId: source.id, clientId: source.clientId,
      startDate: parsed.data.startDate, endDate: parsed.data.endDate, status: "active",
      scopeOfWork: source.scopeOfWork, deliverables: source.deliverables,
      feesAmount: source.feesAmount, currency: source.currency,
      paymentMethod: source.paymentMethod, paymentFrequency: source.paymentFrequency,
      includedVisitsCount: source.includedVisitsCount, extraVisitTerms: source.extraVisitTerms,
      mutualObligations: source.mutualObligations, createdBy: session.userId,
      approvedBy: session.userId, approvedAt: new Date(),
    });
    await tx.insert(contractServices).values(sourceServices.map((item) => ({
      id: randomUUID(), contractId: newId, serviceId: item.serviceId,
      feeAmount: item.feeAmount, quantity: item.quantity, scopeNote: item.scopeNote, isActive: item.isActive,
    })));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: source.clientId,
      entityType: "contract", entityId: source.id, action: "update",
      before: { status: source.status }, after: { status: "renewed", renewedAs: contractNo },
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: source.clientId,
      entityType: "contract", entityId: newId, action: "create",
      after: { contractNo, parentContractId: source.id, status: "active", renewal: true },
    });
  });
  revalidatePath("/contracts");
  revalidatePath(`/contracts/${source.id}`);
  revalidatePath(`/clients/${source.clientId}`);
  redirect(`/contracts/${newId}?renewed=1`);
}

export async function terminateContract(formData: FormData) {
  const { session, database } = await authorize("contracts.terminate");
  const parsed = z.object({
    contractId: contractIdSchema,
    reason: z.string().trim().min(10).max(2000),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/contracts?error=validation");
  const [contract] = await withTenantScope(database, { userType: "internal" }, (tx) =>
    tx.select().from(contracts).where(and(eq(contracts.id, parsed.data.contractId), isNull(contracts.deletedAt))).limit(1));
  if (!contract || !["active", "expiring"].includes(contract.status)) redirect("/contracts?error=not-terminable");
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const now = new Date();
    const changed = await tx.update(contracts).set({
      status: "terminated", terminatedAt: now, terminatedBy: session.userId,
      terminationReason: parsed.data.reason, updatedAt: now,
    }).where(and(eq(contracts.id, contract.id), eq(contracts.status, contract.status))).returning({ id: contracts.id });
    if (!changed.length) throw new Error("تغيرت حالة العقد؛ أعد تحميل الصفحة");
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: contract.clientId,
      entityType: "contract", entityId: contract.id, action: "update",
      before: { status: contract.status },
      after: { status: "terminated", reason: parsed.data.reason, terminatedAt: now.toISOString() },
    });
  });
  revalidatePath("/contracts");
  revalidatePath(`/contracts/${contract.id}`);
  revalidatePath(`/clients/${contract.clientId}`);
  revalidatePath("/portal");
  redirect(`/contracts/${contract.id}?terminated=1`);
}
