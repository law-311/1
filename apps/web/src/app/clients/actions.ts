"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, desc, eq, ilike, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@platform/db/client";
import { auditLogs, clientUsers, clients, sessions, users } from "@platform/db/schema";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { withTenantScope } from "@platform/db/tenant";

const validOptionalDate = z.string().refine((value) => {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}).optional();

const clientInput = z.object({
  legalNameAr: z.string().trim().min(2).max(200),
  legalNameEn: z.string().trim().max(200).optional(),
  tradeName: z.string().trim().min(2).max(200),
  legalForm: z.string().trim().min(2).max(100),
  activity: z.string().trim().max(300).optional(),
  commercialRegNo: z.string().trim().max(80).optional(),
  commercialRegExpiry: validOptionalDate,
  clientSince: validOptionalDate,
  accountManagerId: z.union([z.string().uuid(), z.literal("")]).optional(),
  servicesSummary: z.string().trim().max(3000).optional(),
  taxRegNo: z.string().trim().max(80).optional(),
  vatRegNo: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.union([z.string().trim().email().max(200), z.literal("")]).optional(),
  addressGovernorate: z.string().trim().max(100).optional(),
  addressCity: z.string().trim().max(100).optional(),
  addressStreet: z.string().trim().max(300).optional(),
  website: z.string().trim().max(200).optional(),
  taxOffice: z.string().trim().max(150).optional(),
  taxCardNo: z.string().trim().max(80).optional(),
  internalNotes: z.string().trim().max(5000).optional(),
  status: z.enum(["lead", "active", "suspended", "terminated"]).optional(),
});

const optional = (value?: string) => value || null;

export async function createClient(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "clients.create");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");

  const parsed = clientInput.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/clients/new?error=validation");

  const data = parsed.data;
  if (data.accountManagerId) {
    const [manager] = await withTenantScope(db, { userType: "internal" }, (tx) => tx.select({ id: users.id }).from(users).where(and(eq(users.id, data.accountManagerId!), eq(users.status, "active"))).limit(1));
    if (!manager) redirect("/clients/new?error=manager");
  }
  const id = randomUUID();
  const code = `CL-${new Date().getFullYear()}-${id.slice(0, 8).toUpperCase()}`;
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    await tx.insert(clients).values({
      id, code, legalNameAr: data.legalNameAr, legalNameEn: optional(data.legalNameEn), tradeName: data.tradeName,
      legalForm: data.legalForm, activity: optional(data.activity),
      commercialRegNo: optional(data.commercialRegNo), commercialRegExpiry: optional(data.commercialRegExpiry),
      clientSince: optional(data.clientSince), accountManagerId: optional(data.accountManagerId),
      servicesSummary: optional(data.servicesSummary), taxRegNo: optional(data.taxRegNo),
      vatRegNo: optional(data.vatRegNo), taxCardNo: optional(data.taxCardNo),
      taxOffice: optional(data.taxOffice), phone: optional(data.phone),
      email: optional(data.email), website: optional(data.website),
      addressGovernorate: optional(data.addressGovernorate),
      addressCity: optional(data.addressCity), addressStreet: optional(data.addressStreet),
      internalNotes: optional(data.internalNotes), status: "lead", createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "client",
      entityId: id, action: "create",
      after: { code, legalNameAr: data.legalNameAr, tradeName: data.tradeName },
    });
  });
  revalidatePath("/clients");
  redirect(`/clients/${id}`);
}

export async function updateClient(id: string, formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "clients.edit");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");

  const parsed = clientInput.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect(`/clients/${id}/edit?error=validation`);
  const [before] = await withTenantScope(db, { userType: "internal" }, (tx) => tx.select().from(clients).where(and(eq(clients.id, id), isNull(clients.deletedAt))).limit(1));
  if (!before) redirect("/clients?error=not-found");

  const data = parsed.data;
  if (data.accountManagerId) {
    const [manager] = await withTenantScope(db, { userType: "internal" }, (tx) => tx.select({ id: users.id }).from(users).where(and(eq(users.id, data.accountManagerId!), eq(users.status, "active"))).limit(1));
    if (!manager) redirect(`/clients/${id}/edit?error=manager`);
  }
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    await tx.update(clients).set({
      legalNameAr: data.legalNameAr, legalNameEn: optional(data.legalNameEn), tradeName: data.tradeName, legalForm: data.legalForm,
      activity: optional(data.activity), commercialRegNo: optional(data.commercialRegNo),
      commercialRegExpiry: optional(data.commercialRegExpiry), clientSince: optional(data.clientSince),
      accountManagerId: optional(data.accountManagerId), servicesSummary: optional(data.servicesSummary),
      taxRegNo: optional(data.taxRegNo), vatRegNo: optional(data.vatRegNo),
      taxCardNo: optional(data.taxCardNo), taxOffice: optional(data.taxOffice),
      phone: optional(data.phone), email: optional(data.email), website: optional(data.website),
      addressGovernorate: optional(data.addressGovernorate), addressCity: optional(data.addressCity),
      addressStreet: optional(data.addressStreet), internalNotes: optional(data.internalNotes),
      status: data.status || before.status,
      updatedAt: new Date(),
    }).where(eq(clients.id, id));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "client",
      entityId: id, action: "update",
      before: { legalNameAr: before.legalNameAr, legalNameEn: before.legalNameEn, tradeName: before.tradeName, status: before.status, commercialRegExpiry: before.commercialRegExpiry, clientSince: before.clientSince, accountManagerId: before.accountManagerId, servicesSummary: before.servicesSummary },
      after: { legalNameAr: data.legalNameAr, legalNameEn: optional(data.legalNameEn), tradeName: data.tradeName, status: data.status || before.status, commercialRegExpiry: optional(data.commercialRegExpiry), clientSince: optional(data.clientSince), accountManagerId: optional(data.accountManagerId), servicesSummary: optional(data.servicesSummary) },
    });
  });
  revalidatePath("/clients");
  revalidatePath(`/clients/${id}`);
  redirect(`/clients/${id}?updated=1`);
}

export async function archiveClient(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "clients.edit");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  const id = z.string().uuid().parse(formData.get("clientId"));
  const [before] = await withTenantScope(db, { userType: "internal" }, (tx) => tx.select().from(clients).where(and(eq(clients.id, id), isNull(clients.deletedAt))).limit(1));
  if (!before) redirect("/clients?error=not-found");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const archivedAt = new Date();
    const accountRows = await tx.select({ id: clientUsers.id }).from(clientUsers)
      .where(and(eq(clientUsers.clientId, id), eq(clientUsers.status, "active")));
    if (accountRows.length) {
      await tx.update(clientUsers).set({ status: "suspended", updatedAt: archivedAt })
        .where(inArray(clientUsers.id, accountRows.map((account) => account.id)));
      await tx.update(sessions).set({ revokedAt: archivedAt })
        .where(and(eq(sessions.userType, "client"), inArray(sessions.userId, accountRows.map((account) => account.id)), isNull(sessions.revokedAt)));
    }
    await tx.update(clients).set({ deletedAt: archivedAt, updatedAt: archivedAt }).where(eq(clients.id, id));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "client",
      entityId: id, action: "delete", before: { code: before.code, legalNameAr: before.legalNameAr },
      after: { archived: true },
    });
  });
  revalidatePath("/clients");
  redirect("/clients?archived=1");
}

export async function restoreClient(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "clients.edit");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  const id = z.string().uuid().parse(formData.get("clientId"));
  const [before] = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select().from(clients).where(eq(clients.id, id)).limit(1));
  if (!before || !before.deletedAt) redirect("/clients?error=not-found");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const restoredAt = new Date();
    // Reactivate portal accounts suspended by archiving. Sessions stay revoked
    // on purpose: users must log in again after a restore.
    await tx.update(clientUsers).set({ status: "active", updatedAt: restoredAt })
      .where(and(eq(clientUsers.clientId, id), eq(clientUsers.status, "suspended")));
    await tx.update(clients).set({ deletedAt: null, updatedAt: restoredAt }).where(eq(clients.id, id));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "client",
      entityId: id, action: "update",
      before: { code: before.code, legalNameAr: before.legalNameAr, deletedAt: before.deletedAt.toISOString() },
      after: { restored: true },
    });
  });
  revalidatePath("/clients");
  redirect(`/clients/${id}`);
}
