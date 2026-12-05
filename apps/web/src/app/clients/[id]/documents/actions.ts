"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { auditLogs, documents } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

export async function publishDocument(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "docs.approve");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const clientId = z.string().uuid().parse(formData.get("clientId"));
  const documentId = z.string().uuid().parse(formData.get("documentId"));
  const [doc] = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select().from(documents).where(and(eq(documents.id, documentId), eq(documents.clientId, clientId), isNull(documents.deletedAt))).limit(1));
  if (!doc || !doc.currentVersionId || doc.confidentiality !== "normal") {
    redirect(`/clients/${clientId}/documents?error=not-publishable`);
  }
  const approvedVersionId = doc.currentVersionId;
  const published = await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const rows = await tx.update(documents).set({ visibility: "client", updatedAt: new Date() })
      .where(and(eq(documents.id, documentId), eq(documents.clientId, clientId), eq(documents.currentVersionId, approvedVersionId), eq(documents.confidentiality, "normal"), isNull(documents.deletedAt)))
      .returning({ id: documents.id });
    if (!rows.length) return false;
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId,
      entityType: "document", entityId: documentId, action: "deliver",
      before: { visibility: doc.visibility }, after: { visibility: "client", currentVersionId: approvedVersionId },
    });
    return true;
  });
  if (!published) redirect(`/clients/${clientId}/documents?error=version-changed`);
  revalidatePath(`/clients/${clientId}/documents`);
  revalidatePath("/portal/documents");
  redirect(`/clients/${clientId}/documents?published=1`);
}

export async function withdrawDocument(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "docs.approve");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const clientId = z.string().uuid().parse(formData.get("clientId"));
  const documentId = z.string().uuid().parse(formData.get("documentId"));
  const [doc] = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select().from(documents).where(and(eq(documents.id, documentId), eq(documents.clientId, clientId), isNull(documents.deletedAt))).limit(1));
  if (!doc) redirect(`/clients/${clientId}/documents?error=not-found`);
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    await tx.update(documents).set({ visibility: "internal", updatedAt: new Date() }).where(eq(documents.id, documentId));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId,
      entityType: "document", entityId: documentId, action: "update",
      before: { visibility: doc.visibility }, after: { visibility: "internal" },
    });
  });
  revalidatePath(`/clients/${clientId}/documents`);
  revalidatePath("/portal/documents");
  redirect(`/clients/${clientId}/documents?withdrawn=1`);
}

export async function archiveDocument(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "docs.delete");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const clientId = z.string().uuid().parse(formData.get("clientId"));
  const documentId = z.string().uuid().parse(formData.get("documentId"));
  const [doc] = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select().from(documents).where(and(eq(documents.id, documentId), eq(documents.clientId, clientId), isNull(documents.deletedAt))).limit(1));
  if (!doc) redirect(`/clients/${clientId}/documents?error=not-found`);
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    await tx.update(documents).set({ deletedAt: new Date(), visibility: "internal", updatedAt: new Date() }).where(eq(documents.id, documentId));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId,
      entityType: "document", entityId: documentId, action: "delete",
      before: { title: doc.title, visibility: doc.visibility }, after: { deletedAt: new Date().toISOString() },
    });
  });
  revalidatePath(`/clients/${clientId}/documents`);
  revalidatePath("/portal/documents");
  redirect(`/clients/${clientId}/documents?archived=1`);
}
