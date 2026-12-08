"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import {
  auditLogs, clients, clientTaxProfiles, clientTaxObligations, clientTaxReturns,
  clientTaxReturnLines, clientTaxNotices,
} from "@platform/db/schema";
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
export async function createTaxObligation(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "tax.obligations.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    clientId: uuid,
    obligationType: z.enum(["vat", "corporate_income", "payroll", "withholding", "stamp", "other"]),
    periodStart: isoDate, periodEnd: isoDate, dueDate: isoDate,
    notes: z.string().trim().max(4000).optional(),
  }).safeParse({
    clientId: field(form, "clientId"), obligationType: field(form, "obligationType"),
    periodStart: field(form, "periodStart"), periodEnd: field(form, "periodEnd"),
    dueDate: field(form, "dueDate"), notes: field(form, "notes") || undefined,
  });
  if (!parsed.success || parsed.data.periodStart > parsed.data.periodEnd) redirect("/tax/obligations?error=validation");
  const data = parsed.data, id = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [client] = await tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, data.clientId), eq(clients.status, "active"))).limit(1);
    if (!client) throw new Error("العميل غير متاح أو غير نشط");
    await tx.insert(clientTaxObligations).values({
      id, clientId: data.clientId, obligationType: data.obligationType,
      periodStart: data.periodStart, periodEnd: data.periodEnd, dueDate: data.dueDate,
      notes: data.notes ?? null, createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: data.clientId,
      entityType: "client_tax_obligation", entityId: id, action: "create",
      after: { obligationType: data.obligationType, periodStart: data.periodStart, periodEnd: data.periodEnd, dueDate: data.dueDate, status: "pending" },
    });
  });
  revalidatePath("/tax"); revalidatePath("/tax/obligations");
  redirect("/tax/obligations?created=1");
}

export async function updateTaxObligationStatus(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "tax.obligations.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    obligationId: uuid,
    status: z.enum(["pending", "in_progress", "prepared", "submitted", "paid", "overdue", "cancelled"]),
  }).safeParse({ obligationId: field(form, "obligationId"), status: field(form, "status") });
  if (!parsed.success) redirect("/tax/obligations?error=validation");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [row] = await tx.select().from(clientTaxObligations).where(eq(clientTaxObligations.id, parsed.data.obligationId)).limit(1).for("update");
    if (!row) throw new Error("الالتزام الضريبي غير موجود");
    const allowed: Record<string, string[]> = {
      pending: ["in_progress", "overdue", "cancelled"],
      in_progress: ["prepared", "overdue", "cancelled"],
      prepared: ["submitted", "overdue", "cancelled"],
      submitted: ["paid"], overdue: ["in_progress", "prepared", "submitted", "paid", "cancelled"],
      paid: [], cancelled: [],
    };
    if (!allowed[row.status]?.includes(parsed.data.status)) throw new Error("انتقال حالة الالتزام غير مسموح");
    await tx.update(clientTaxObligations).set({ status: parsed.data.status, updatedAt: new Date() }).where(eq(clientTaxObligations.id, row.id));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: row.clientId,
      entityType: "client_tax_obligation", entityId: row.id, action: "update",
      before: { status: row.status }, after: { status: parsed.data.status },
    });
  });
  revalidatePath("/tax"); revalidatePath("/tax/obligations");
  redirect("/tax/obligations?updated=1");
}

export async function createTaxReturn(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "tax.returns.prepare");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    clientId: uuid, obligationId: uuid.optional(),
    returnType: z.enum(["vat", "corporate_income", "payroll", "withholding", "stamp", "other"]),
    periodStart: isoDate, periodEnd: isoDate, dueDate: isoDate.optional(),
    notes: z.string().trim().max(4000).optional(),
  }).safeParse({
    clientId: field(form, "clientId"), obligationId: field(form, "obligationId") || undefined,
    returnType: field(form, "returnType"), periodStart: field(form, "periodStart"),
    periodEnd: field(form, "periodEnd"), dueDate: field(form, "dueDate") || undefined,
    notes: field(form, "notes") || undefined,
  });
  if (!parsed.success || parsed.data.periodStart > parsed.data.periodEnd) redirect("/tax/returns?error=validation");
  const data = parsed.data, id = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [client] = await tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, data.clientId), eq(clients.status, "active"))).limit(1);
    if (!client) throw new Error("العميل غير متاح أو غير نشط");
    if (data.obligationId) {
      const [obligation] = await tx.select().from(clientTaxObligations).where(and(
        eq(clientTaxObligations.id, data.obligationId), eq(clientTaxObligations.clientId, data.clientId),
      )).limit(1);
      if (!obligation || obligation.obligationType !== data.returnType ||
          obligation.periodStart !== data.periodStart || obligation.periodEnd !== data.periodEnd) {
        throw new Error("الالتزام المرتبط لا يطابق العميل أو نوع الإقرار أو الفترة");
      }
    }
    await tx.insert(clientTaxReturns).values({
      id, clientId: data.clientId, obligationId: data.obligationId ?? null,
      returnType: data.returnType, periodStart: data.periodStart, periodEnd: data.periodEnd,
      dueDate: data.dueDate ?? null, notes: data.notes ?? null, preparedBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: data.clientId,
      entityType: "client_tax_return", entityId: id, action: "create",
      after: { returnType: data.returnType, periodStart: data.periodStart, periodEnd: data.periodEnd, status: "draft" },
    });
  });
  revalidatePath("/tax"); revalidatePath("/tax/returns");
  redirect(`/tax/returns/${id}`);
}

export async function addTaxReturnLine(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "tax.returns.prepare");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    returnId: uuid, description: z.string().trim().min(2).max(500),
    lineCode: z.string().trim().max(80).optional(),
    taxableAmount: z.string().trim().regex(/^\d{1,15}(?:\.\d{1,4})?$/),
    taxRate: z.string().trim().regex(/^\d{1,3}(?:\.\d{1,4})?$/),
    taxAmount: z.string().trim().regex(/^\d{1,15}(?:\.\d{1,4})?$/),
    currencyCode: z.string().trim().regex(/^[A-Z]{3}$/).default("EGP"),
  }).safeParse({
    returnId: field(form, "returnId"), description: field(form, "description"),
    lineCode: field(form, "lineCode") || undefined, taxableAmount: field(form, "taxableAmount") || "0",
    taxRate: field(form, "taxRate") || "0", taxAmount: field(form, "taxAmount") || "0",
    currencyCode: field(form, "currencyCode") || "EGP",
  });
  if (!parsed.success || Number(parsed.data.taxRate) > 100) redirect("/tax/returns?error=line-validation");
  const data = parsed.data;
  const id = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [taxReturn] = await tx.select().from(clientTaxReturns).where(eq(clientTaxReturns.id, data.returnId)).limit(1).for("update");
    if (!taxReturn || taxReturn.status !== "draft") throw new Error("لا يمكن إضافة بنود إلا إلى إقرار مسودة");
    const lines = await tx.select({ lineNo: clientTaxReturnLines.lineNo }).from(clientTaxReturnLines)
      .where(eq(clientTaxReturnLines.returnId, taxReturn.id)).orderBy(asc(clientTaxReturnLines.lineNo));
    const lineNo = (lines.length ? lines[lines.length - 1].lineNo : 0) + 1;
    await tx.insert(clientTaxReturnLines).values({
      id, returnId: taxReturn.id, clientId: taxReturn.clientId, lineNo,
      lineCode: data.lineCode ?? null, description: data.description,
      taxableAmount: data.taxableAmount, taxRate: data.taxRate, taxAmount: data.taxAmount,
      currencyCode: data.currencyCode,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: taxReturn.clientId,
      entityType: "client_tax_return_line", entityId: id, action: "create",
      after: { returnId: taxReturn.id, lineNo, taxableAmount: data.taxableAmount, taxRate: data.taxRate, taxAmount: data.taxAmount, currencyCode: data.currencyCode },
    });
  });
  revalidatePath(`/tax/returns/${data.returnId}`);
  redirect(`/tax/returns/${data.returnId}?lineAdded=1`);
}

export async function transitionTaxReturn(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    returnId: uuid, action: z.enum(["review", "approve", "submit"]),
    submissionChannel: z.enum(["manual", "official_portal"]).optional(),
    submissionReference: z.string().trim().min(2).max(200).optional(),
  }).safeParse({
    returnId: field(form, "returnId"), action: field(form, "action"),
    submissionChannel: field(form, "submissionChannel") || undefined,
    submissionReference: field(form, "submissionReference") || undefined,
  });
  if (!parsed.success) redirect("/tax/returns?error=transition-validation");
  const permission = parsed.data.action === "review" || parsed.data.action === "approve" ? "tax.returns.review" : "tax.returns.submit";
  requirePermission(session, permission);
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [row] = await tx.select().from(clientTaxReturns).where(eq(clientTaxReturns.id, parsed.data.returnId)).limit(1).for("update");
    if (!row) throw new Error("الإقرار غير موجود");
    if (parsed.data.action === "review") {
      const [line] = await tx.select({ id: clientTaxReturnLines.id }).from(clientTaxReturnLines)
        .where(eq(clientTaxReturnLines.returnId, row.id)).limit(1);
      if (!line) throw new Error("لا يمكن إرسال إقرار فارغ للمراجعة؛ أضف بنود الإقرار أولًا");
    }
    if (parsed.data.action === "review" && row.status === "draft") {
      await tx.update(clientTaxReturns).set({ status: "in_review", reviewedBy: session.userId, updatedAt: new Date() }).where(eq(clientTaxReturns.id, row.id));
    } else if (parsed.data.action === "approve" && row.status === "in_review") {
      await tx.update(clientTaxReturns).set({ status: "approved", approvedBy: session.userId, updatedAt: new Date() }).where(eq(clientTaxReturns.id, row.id));
    } else if (parsed.data.action === "submit" && row.status === "approved" && parsed.data.submissionChannel && parsed.data.submissionReference) {
      await tx.update(clientTaxReturns).set({
        status: "submitted", submissionChannel: parsed.data.submissionChannel,
        submissionReference: parsed.data.submissionReference, submittedAt: new Date(), updatedAt: new Date(),
      }).where(eq(clientTaxReturns.id, row.id));
    } else {
      throw new Error("انتقال حالة الإقرار غير مسموح أو بيانات الإيداع الخارجي ناقصة");
    }
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: row.clientId,
      entityType: "client_tax_return", entityId: row.id, action: parsed.data.action === "approve" ? "approve" : parsed.data.action === "submit" ? "deliver" : "update",
      before: { status: row.status },
      after: { status: parsed.data.action === "review" ? "in_review" : parsed.data.action === "approve" ? "approved" : "submitted",
        submissionChannel: parsed.data.action === "submit" ? parsed.data.submissionChannel : null,
        submissionReference: parsed.data.action === "submit" ? parsed.data.submissionReference : null },
    });
  });
  revalidatePath("/tax"); revalidatePath("/tax/returns");
  redirect(`/tax/returns/${parsed.data.returnId}?updated=1`);
}


export async function saveTaxProfile(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "tax.files.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    clientId: uuid, taxRegistrationNo: z.string().trim().max(120).optional(),
    vatRegistrationNo: z.string().trim().max(120).optional(),
    incomeTaxFileNo: z.string().trim().max(120).optional(),
    payrollTaxFileNo: z.string().trim().max(120).optional(),
    taxOffice: z.string().trim().max(180).optional(),
    activityDescription: z.string().trim().max(1000).optional(),
    vatPeriod: z.enum(["monthly", "quarterly"]),
    notes: z.string().trim().max(4000).optional(),
  }).safeParse({
    clientId: field(form, "clientId"),
    taxRegistrationNo: field(form, "taxRegistrationNo") || undefined,
    vatRegistrationNo: field(form, "vatRegistrationNo") || undefined,
    incomeTaxFileNo: field(form, "incomeTaxFileNo") || undefined,
    payrollTaxFileNo: field(form, "payrollTaxFileNo") || undefined,
    taxOffice: field(form, "taxOffice") || undefined,
    activityDescription: field(form, "activityDescription") || undefined,
    vatPeriod: field(form, "vatPeriod") || "monthly",
    notes: field(form, "notes") || undefined,
  });
  if (!parsed.success) redirect("/tax/profiles?error=validation");
  const data = parsed.data;
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [client] = await tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, data.clientId), eq(clients.status, "active"))).limit(1);
    if (!client) throw new Error("العميل غير متاح أو غير نشط");
    const [existing] = await tx.select().from(clientTaxProfiles).where(eq(clientTaxProfiles.clientId, data.clientId)).limit(1).for("update");
    const values = {
      taxRegistrationNo: data.taxRegistrationNo ?? null, vatRegistrationNo: data.vatRegistrationNo ?? null,
      incomeTaxFileNo: data.incomeTaxFileNo ?? null, payrollTaxFileNo: data.payrollTaxFileNo ?? null,
      taxOffice: data.taxOffice ?? null, activityDescription: data.activityDescription ?? null,
      vatPeriod: data.vatPeriod, notes: data.notes ?? null, updatedBy: session.userId, updatedAt: new Date(),
    };
    let profileId: string;
    if (existing) {
      profileId = existing.id;
      await tx.update(clientTaxProfiles).set(values).where(eq(clientTaxProfiles.id, existing.id));
    } else {
      profileId = randomUUID();
      await tx.insert(clientTaxProfiles).values({ id: profileId, clientId: data.clientId, ...values, createdBy: session.userId });
    }
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: data.clientId,
      entityType: "client_tax_profile", entityId: profileId, action: existing ? "update" : "create",
      after: { taxRegistrationNo: values.taxRegistrationNo, vatRegistrationNo: values.vatRegistrationNo, incomeTaxFileNo: values.incomeTaxFileNo, payrollTaxFileNo: values.payrollTaxFileNo, taxOffice: values.taxOffice, vatPeriod: values.vatPeriod },
    });
  });
  revalidatePath("/tax/profiles");
  redirect(`/tax/profiles?clientId=${data.clientId}&saved=1`);
}

export async function updateTaxNoticeStatus(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "tax.notices.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({ noticeId: uuid, status: z.enum(["open", "in_progress", "responded", "closed"]), responseNotes: z.string().trim().max(4000).optional() }).safeParse({
    noticeId: field(form, "noticeId"), status: field(form, "status"), responseNotes: field(form, "responseNotes") || undefined,
  });
  if (!parsed.success) redirect("/tax/notices?error=validation");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [row] = await tx.select().from(clientTaxNotices).where(eq(clientTaxNotices.id, parsed.data.noticeId)).limit(1).for("update");
    if (!row) throw new Error("الإخطار غير موجود");
    const allowed: Record<string, string[]> = { open: ["in_progress", "responded", "closed"], in_progress: ["responded", "closed"], responded: ["in_progress", "closed"], closed: [] };
    if (row.status !== parsed.data.status && !allowed[row.status]?.includes(parsed.data.status)) throw new Error("انتقال حالة الإخطار غير مسموح");
    await tx.update(clientTaxNotices).set({ status: parsed.data.status, responseNotes: parsed.data.responseNotes ?? row.responseNotes, updatedAt: new Date() }).where(eq(clientTaxNotices.id, row.id));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: row.clientId,
      entityType: "client_tax_notice", entityId: row.id, action: "update",
      before: { status: row.status }, after: { status: parsed.data.status },
    });
  });
  revalidatePath("/tax"); revalidatePath("/tax/notices");
  redirect("/tax/notices?updated=1");
}

export async function publishTaxReturn(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "tax.returns.review");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({ returnId: uuid }).safeParse({ returnId: field(form, "returnId") });
  if (!parsed.success) redirect("/tax/returns?error=publish-validation");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [row] = await tx.select().from(clientTaxReturns).where(eq(clientTaxReturns.id, parsed.data.returnId)).limit(1).for("update");
    if (!row || !["approved","submitted"].includes(row.status)) throw new Error("لا يمكن نشر إقرار غير معتمد");
    if (row.clientVisible) throw new Error("الإقرار منشور بالفعل");
    await tx.update(clientTaxReturns).set({
      clientVisible: true, publishedAt: new Date(), publishedBy: session.userId, updatedAt: new Date(),
    }).where(eq(clientTaxReturns.id, row.id));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: row.clientId,
      entityType: "client_tax_return", entityId: row.id, action: "approve",
      before: { clientVisible: false }, after: { clientVisible: true, status: row.status },
    });
  });
  revalidatePath("/tax/returns"); revalidatePath("/portal/tax-returns");
  redirect(`/tax/returns/${parsed.data.returnId}?published=1`);
}

export async function createTaxNotice(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "tax.notices.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    clientId: uuid, authority: z.string().trim().min(2).max(180),
    noticeType: z.string().trim().min(2).max(120), referenceNo: z.string().trim().max(120).optional(),
    issueDate: isoDate, dueDate: isoDate.optional(), responseNotes: z.string().trim().max(4000).optional(),
  }).safeParse({
    clientId: field(form, "clientId"), authority: field(form, "authority"),
    noticeType: field(form, "noticeType"), referenceNo: field(form, "referenceNo") || undefined,
    issueDate: field(form, "issueDate"), dueDate: field(form, "dueDate") || undefined,
    responseNotes: field(form, "responseNotes") || undefined,
  });
  if (!parsed.success || (parsed.data.dueDate && parsed.data.dueDate < parsed.data.issueDate)) redirect("/tax/notices?error=validation");
  const data = parsed.data, id = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [client] = await tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, data.clientId), eq(clients.status, "active"))).limit(1);
    if (!client) throw new Error("العميل غير متاح أو غير نشط");
    await tx.insert(clientTaxNotices).values({
      id, clientId: data.clientId, authority: data.authority, noticeType: data.noticeType,
      referenceNo: data.referenceNo ?? null, issueDate: data.issueDate, dueDate: data.dueDate ?? null,
      responseNotes: data.responseNotes ?? null, createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: data.clientId,
      entityType: "client_tax_notice", entityId: id, action: "create",
      after: { authority: data.authority, noticeType: data.noticeType, referenceNo: data.referenceNo ?? null, issueDate: data.issueDate, dueDate: data.dueDate ?? null },
    });
  });
  revalidatePath("/tax"); revalidatePath("/tax/notices");
  redirect("/tax/notices?created=1");
}
