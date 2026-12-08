"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { auditLogs, clients, departments, legalCases, legalHearings, legalCaseDocuments, documents, users } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

const optionalText = (value: FormDataEntryValue | null) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

const dateSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(value + "T00:00:00Z");
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  });

export async function createLegalCase(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "legal.cases.create");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");

  const parsed = z.object({
    clientId: z.string().uuid(),
    caseType: z.string().trim().min(2).max(80),
    court: z.string().trim().min(2).max(180),
    circuit: z.string().trim().max(180).optional(),
    caseNumber: z.string().trim().max(80).optional(),
    caseYear: z.coerce.number().int().min(1900).max(2200).optional(),
    subject: z.string().trim().min(3).max(5000),
    parties: z.string().trim().max(5000).optional(),
    assignedLawyerId: z.string().uuid().optional(),
    sourceReference: z.string().trim().max(2000).optional(),
  }).safeParse({
    clientId: formData.get("clientId"),
    caseType: formData.get("caseType"),
    court: formData.get("court"),
    circuit: optionalText(formData.get("circuit")),
    caseNumber: optionalText(formData.get("caseNumber")),
    caseYear: optionalText(formData.get("caseYear")),
    subject: formData.get("subject"),
    parties: optionalText(formData.get("parties")),
    assignedLawyerId: optionalText(formData.get("assignedLawyerId")),
    sourceReference: optionalText(formData.get("sourceReference")),
  });
  if (!parsed.success) redirect("/legal/cases?error=validation");

  const data = parsed.data;
  const id = randomUUID();
  const caseNo = `LC-${new Date().getFullYear()}-${id.slice(0, 8).toUpperCase()}`;

  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [client] = await tx.select({ id: clients.id, status: clients.status })
      .from(clients)
      .where(and(eq(clients.id, data.clientId), isNull(clients.deletedAt)))
      .limit(1);
    if (!client || client.status !== "active") throw new Error("العميل غير نشط أو غير موجود");

    if (data.assignedLawyerId) {
      const [lawyer] = await tx.select({ id: users.id, departmentId: users.departmentId, status: users.status })
        .from(users)
        .where(eq(users.id, data.assignedLawyerId))
        .limit(1);
      if (!lawyer || lawyer.status !== "active") throw new Error("المحامي المحدد غير نشط");
      const [legalDept] = await tx.select({ id: departments.id })
        .from(departments)
        .where(eq(departments.code, "legal"))
        .limit(1);
      if (legalDept && lawyer.departmentId !== legalDept.id) throw new Error("يجب إسناد القضية إلى موظف من القسم القانوني");
    }

    await tx.insert(legalCases).values({
      id,
      caseNo,
      clientId: data.clientId,
      caseType: data.caseType,
      court: data.court,
      circuit: data.circuit ?? null,
      caseNumber: data.caseNumber ?? null,
      caseYear: data.caseYear ?? null,
      subject: data.subject,
      parties: data.parties ?? null,
      assignedLawyerId: data.assignedLawyerId ?? null,
      sourceReference: data.sourceReference ?? null,
      createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal",
      actorId: session.userId,
      clientId: data.clientId,
      entityType: "legal_case",
      entityId: id,
      action: "create",
      after: { caseNo, caseType: data.caseType, court: data.court },
    });
  });

  revalidatePath("/legal/cases");
  revalidatePath(`/clients/${data.clientId}`);
  redirect(`/legal/cases?created=1&clientId=${encodeURIComponent(data.clientId)}`);
}

export async function addLegalHearing(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "legal.hearings.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");

  const parsed = z.object({
    caseId: z.string().uuid(),
    hearingDate: dateSchema,
    hearingTime: z.string().max(20).optional(),
    court: z.string().trim().min(2).max(180),
    circuit: z.string().trim().max(180).optional(),
    judge: z.string().trim().max(180).optional(),
    purpose: z.string().trim().min(2).max(1000),
    outcome: z.enum(["scheduled", "adjourned", "reserved", "judgment", "struck_out", "attendance_proved", "other"]),
    nextHearingDate: dateSchema.optional(),
    nextAction: z.string().trim().max(2000).optional(),
    attendedBy: z.string().uuid().optional(),
    notes: z.string().trim().max(5000).optional(),
    sourceReference: z.string().trim().max(2000).optional(),
  }).safeParse({
    caseId: formData.get("caseId"),
    hearingDate: formData.get("hearingDate"),
    hearingTime: optionalText(formData.get("hearingTime")),
    court: formData.get("court"),
    circuit: optionalText(formData.get("circuit")),
    judge: optionalText(formData.get("judge")),
    purpose: formData.get("purpose"),
    outcome: formData.get("outcome"),
    nextHearingDate: optionalText(formData.get("nextHearingDate")),
    nextAction: optionalText(formData.get("nextAction")),
    attendedBy: optionalText(formData.get("attendedBy")),
    notes: optionalText(formData.get("notes")),
    sourceReference: optionalText(formData.get("sourceReference")),
  });
  if (!parsed.success) redirect("/legal/cases?error=hearing");

  const data = parsed.data;
  if (data.outcome === "adjourned" && !data.nextHearingDate) {
    redirect(`/legal/cases/${data.caseId}?error=next-date`);
  }

  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [legalCase] = await tx.select().from(legalCases)
      .where(eq(legalCases.id, data.caseId))
      .limit(1);
    if (!legalCase || legalCase.status === "closed") throw new Error("القضية غير موجودة أو مغلقة");

    const hearingId = randomUUID();
    await tx.insert(legalHearings).values({
      id: hearingId,
      caseId: legalCase.id,
      clientId: legalCase.clientId,
      hearingDate: data.hearingDate,
      hearingTime: data.hearingTime ?? null,
      court: data.court,
      circuit: data.circuit ?? null,
      judge: data.judge ?? null,
      purpose: data.purpose,
      outcome: data.outcome,
      nextAction: data.nextAction ?? null,
      sourceReference: data.sourceReference ?? null,
      attendedBy: data.attendedBy ?? session.userId,
      notes: data.notes ?? null,
      createdBy: session.userId,
    });

    if (data.nextHearingDate) {
      await tx.insert(legalHearings).values({
        caseId: legalCase.id,
        clientId: legalCase.clientId,
        hearingDate: data.nextHearingDate,
        court: data.court,
        circuit: data.circuit ?? null,
        purpose: "جلسة تالية بعد الإجراء السابق",
        outcome: "scheduled",
        createdBy: session.userId,
      });
    }

    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const [nextUpcoming] = await tx.select({ hearingDate: legalHearings.hearingDate })
      .from(legalHearings)
      .where(and(eq(legalHearings.caseId, legalCase.id), gte(legalHearings.hearingDate, today)))
      .orderBy(asc(legalHearings.hearingDate))
      .limit(1);

    await tx.update(legalCases)
      .set({ nextHearingAt: nextUpcoming?.hearingDate ?? null, updatedAt: new Date() })
      .where(eq(legalCases.id, legalCase.id));

    await tx.insert(auditLogs).values({
      actorType: "internal",
      actorId: session.userId,
      clientId: legalCase.clientId,
      entityType: "legal_hearing",
      entityId: hearingId,
      action: "create",
      after: {
        caseId: legalCase.id,
        hearingDate: data.hearingDate,
        outcome: data.outcome,
        nextHearingDate: data.nextHearingDate ?? null,
      },
    });
  });

  revalidatePath("/legal/cases");
  revalidatePath(`/legal/cases/${data.caseId}`);
  revalidatePath("/portal/cases");
  redirect(`/legal/cases/${data.caseId}?hearing=created`);
}

export async function closeLegalCase(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "legal.cases.close");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");

  const parsed = z.object({
    caseId: z.string().uuid(),
    reason: z.string().trim().min(5).max(1000),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/legal/cases?error=close");

  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [legalCase] = await tx.select().from(legalCases)
      .where(eq(legalCases.id, parsed.data.caseId))
      .limit(1);
    if (!legalCase) throw new Error("القضية غير موجودة");
    if (legalCase.status === "closed") throw new Error("القضية مغلقة بالفعل");

    await tx.update(legalCases)
      .set({ status: "closed", closedAt: new Date(), updatedAt: new Date() })
      .where(eq(legalCases.id, legalCase.id));
    await tx.insert(auditLogs).values({
      actorType: "internal",
      actorId: session.userId,
      clientId: legalCase.clientId,
      entityType: "legal_case",
      entityId: legalCase.id,
      action: "update",
      before: { status: legalCase.status },
      after: { status: "closed", reason: parsed.data.reason },
    });
  });

  revalidatePath("/legal/cases");
  revalidatePath(`/legal/cases/${parsed.data.caseId}`);
  redirect(`/legal/cases/${parsed.data.caseId}?closed=1`);
}

export async function setLegalCaseVisibility(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "portal.visibility.toggle");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");

  const parsed = z.object({
    caseId: z.string().uuid(),
    visible: z.enum(["true", "false"]),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/legal/cases");

  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    // Serialize parent and child publication changes on the case row.
    await tx.execute(sql`select id from public.legal_cases where id = ${parsed.data.caseId} for update`);
    const [legalCase] = await tx.select().from(legalCases)
      .where(eq(legalCases.id, parsed.data.caseId))
      .limit(1);
    if (!legalCase) throw new Error("القضية غير موجودة");

    const visible = parsed.data.visible === "true";
    const [updatedCase] = await tx.update(legalCases)
      .set({ clientVisible: visible, updatedAt: new Date() })
      .where(and(eq(legalCases.id, legalCase.id), eq(legalCases.clientVisible, legalCase.clientVisible)))
      .returning({ id: legalCases.id });
    if (!updatedCase) throw new Error("تغيرت حالة النشر بالتزامن؛ أعد تحميل الصفحة");

    if (!visible) {
      const hiddenHearings = await tx.update(legalHearings)
        .set({ clientVisible: false, updatedAt: new Date() })
        .where(and(eq(legalHearings.caseId, legalCase.id), eq(legalHearings.clientVisible, true)))
        .returning({ id: legalHearings.id });
      if (hiddenHearings.length) {
        await tx.insert(auditLogs).values(hiddenHearings.map((hearing) => ({
          actorType: "internal" as const,
          actorId: session.userId,
          clientId: legalCase.clientId,
          entityType: "legal_hearing",
          entityId: hearing.id,
          action: "update" as const,
          before: { clientVisible: true },
          after: { clientVisible: false, reason: "parent_case_unpublished" },
        })));
      }
      const hiddenDocuments = await tx.update(legalCaseDocuments)
        .set({ clientVisible: false, updatedAt: new Date() })
        .where(and(eq(legalCaseDocuments.caseId, legalCase.id), eq(legalCaseDocuments.clientVisible, true)))
        .returning({ id: legalCaseDocuments.id });
      if (hiddenDocuments.length) {
        await tx.insert(auditLogs).values(hiddenDocuments.map((document) => ({
          actorType: "internal" as const, actorId: session.userId, clientId: legalCase.clientId,
          entityType: "legal_case_document", entityId: document.id, action: "update" as const,
          before: { clientVisible: true }, after: { clientVisible: false, reason: "parent_case_unpublished" },
        })));
      }
    }

    await tx.insert(auditLogs).values({
      actorType: "internal",
      actorId: session.userId,
      clientId: legalCase.clientId,
      entityType: "legal_case",
      entityId: legalCase.id,
      action: "update",
      before: { clientVisible: legalCase.clientVisible },
      after: { clientVisible: visible },
    });
  });

  revalidatePath("/legal/cases");
  revalidatePath(`/legal/cases/${parsed.data.caseId}`);
  revalidatePath("/portal/cases");
  redirect(`/legal/cases/${parsed.data.caseId}?visibility=1`);
}


export async function attachLegalCaseDocument(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "legal.cases.edit");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({ caseId: z.string().uuid(), documentId: z.string().uuid() })
    .safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/legal/cases");
  const linkId = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [legalCase] = await tx.select({ id: legalCases.id, clientId: legalCases.clientId })
      .from(legalCases).where(eq(legalCases.id, parsed.data.caseId)).limit(1);
    const [document] = await tx.select({ id: documents.id, clientId: documents.clientId, currentVersionId: documents.currentVersionId })
      .from(documents).where(and(eq(documents.id, parsed.data.documentId), isNull(documents.deletedAt))).limit(1);
    if (!legalCase || !document || document.clientId !== legalCase.clientId || !document.currentVersionId) {
      throw new Error("المستند غير متاح أو لا يتبع عميل القضية");
    }
    await tx.insert(legalCaseDocuments).values({
      id: linkId, caseId: legalCase.id, clientId: legalCase.clientId, documentId: document.id,
      clientVisible: false, createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: legalCase.clientId,
      entityType: "legal_case_document", entityId: linkId, action: "create",
      after: { caseId: legalCase.id, documentId: document.id, clientVisible: false },
    });
  });
  revalidatePath("/legal/cases/" + parsed.data.caseId);
  revalidatePath("/portal/cases");
  redirect("/legal/cases/" + parsed.data.caseId + "?document=1");
}

export async function setLegalCaseDocumentVisibility(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "portal.visibility.toggle");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({ linkId: z.string().uuid(), caseId: z.string().uuid(), visible: z.enum(["true", "false"]) })
    .safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/legal/cases");
  const visible = parsed.data.visible === "true";
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [link] = await tx.select({
      id: legalCaseDocuments.id, caseId: legalCaseDocuments.caseId, clientId: legalCaseDocuments.clientId,
      currentVisible: legalCaseDocuments.clientVisible, caseVisible: legalCases.clientVisible,
      documentVisibility: documents.visibility, confidentiality: documents.confidentiality,
      deletedAt: documents.deletedAt, currentVersionId: documents.currentVersionId,
    }).from(legalCaseDocuments)
      .innerJoin(legalCases, eq(legalCaseDocuments.caseId, legalCases.id))
      .innerJoin(documents, eq(legalCaseDocuments.documentId, documents.id))
      .where(eq(legalCaseDocuments.id, parsed.data.linkId)).limit(1).for("update");
    if (!link || link.caseId !== parsed.data.caseId) throw new Error("رابط مستند القضية غير موجود");
    if (visible && (!link.caseVisible || link.documentVisibility !== "client" || link.confidentiality !== "normal" || link.deletedAt || !link.currentVersionId)) {
      throw new Error("لا يمكن نشر المستند: يجب نشر القضية والمستند نفسه وأن يكون غير سري وله إصدار حالي");
    }
    await tx.update(legalCaseDocuments).set({ clientVisible: visible, updatedAt: new Date() })
      .where(eq(legalCaseDocuments.id, link.id));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: link.clientId,
      entityType: "legal_case_document", entityId: link.id, action: "update",
      before: { clientVisible: link.currentVisible },
      after: { clientVisible: visible, caseId: link.caseId },
    });
  });
  revalidatePath("/portal/cases");
  revalidatePath("/legal/cases");
  redirect("/legal/cases/" + parsed.data.caseId + "?documentVisibility=1");
}

export async function setLegalHearingVisibility(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "portal.visibility.toggle");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");

  const parsed = z.object({
    hearingId: z.string().uuid(),
    visible: z.enum(["true", "false"]),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/legal/cases");

  let caseId: string | undefined;
  let blockedByHiddenCase = false;

  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [initialHearing] = await tx.select({
      caseId: legalHearings.caseId,
      clientId: legalHearings.clientId,
    })
      .from(legalHearings)
      .where(eq(legalHearings.id, parsed.data.hearingId))
      .limit(1);
    if (!initialHearing) throw new Error("الجلسة غير موجودة");

    caseId = initialHearing.caseId;
    // Use the same parent-row lock as case publication to avoid a race.
    await tx.execute(sql`select id from public.legal_cases where id = ${initialHearing.caseId} for update`);

    const [hearing] = await tx.select().from(legalHearings)
      .where(eq(legalHearings.id, parsed.data.hearingId))
      .limit(1);
    if (!hearing) throw new Error("الجلسة غير موجودة");

    const visible = parsed.data.visible === "true";
    if (visible) {
      const [parentCase] = await tx.select({ clientVisible: legalCases.clientVisible })
        .from(legalCases)
        .where(and(eq(legalCases.id, hearing.caseId), eq(legalCases.clientId, hearing.clientId)))
        .limit(1);
      if (!parentCase?.clientVisible) {
        blockedByHiddenCase = true;
        return;
      }
    }

    const [updatedHearing] = await tx.update(legalHearings)
      .set({ clientVisible: visible, updatedAt: new Date() })
      .where(and(eq(legalHearings.id, hearing.id), eq(legalHearings.clientVisible, hearing.clientVisible)))
      .returning({ id: legalHearings.id });
    if (!updatedHearing) throw new Error("تغيرت حالة إتاحة الجلسة بالتزامن؛ أعد تحميل الصفحة");

    await tx.insert(auditLogs).values({
      actorType: "internal",
      actorId: session.userId,
      clientId: hearing.clientId,
      entityType: "legal_hearing",
      entityId: hearing.id,
      action: "update",
      before: { clientVisible: hearing.clientVisible },
      after: { clientVisible: visible },
    });
  });

  if (blockedByHiddenCase) redirect(`/legal/cases/${caseId}?error=case-hidden`);
  if (!caseId) redirect("/legal/cases");

  revalidatePath("/legal/cases");
  revalidatePath("/portal/cases");
  redirect(`/legal/cases/${caseId}?visibility=1`);
}
