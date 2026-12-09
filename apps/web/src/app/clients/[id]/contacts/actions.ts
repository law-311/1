"use server";

import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@platform/db/client";
import { auditLogs, clientBranches, clientContacts, clients } from "@platform/db/schema";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { withTenantScope } from "@platform/db/tenant";

async function authorizeClient(clientId: string) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "clients.edit");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const [client] = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, clientId), isNull(clients.deletedAt))).limit(1));
  if (!client) redirect("/clients?error=not-found");
  return { session, database: db };
}

const optional = (value: unknown) => {
  const text = String(value ?? "").trim();
  return text ? text : null;
};

export async function addClientContact(formData: FormData) {
  const clientId = z.string().uuid().parse(formData.get("clientId"));
  const { session, database } = await authorizeClient(clientId);
  const fullName = String(formData.get("fullName") ?? "").trim();
  if (fullName.length < 2 || fullName.length > 200) redirect(`/clients/${clientId}/contacts?error=contact`);
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const id = randomUUID();
    await tx.insert(clientContacts).values({
      id, clientId, fullName, jobTitle: optional(formData.get("jobTitle")),
      phone: optional(formData.get("phone")), email: optional(formData.get("email")),
      notes: optional(formData.get("notes")), isPrimary: formData.get("isPrimary") === "1",
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId, entityType: "client_contact",
      entityId: id, action: "create", after: { fullName },
    });
  });
  revalidatePath(`/clients/${clientId}/contacts`);
  redirect(`/clients/${clientId}/contacts?added=contact`);
}

export async function deleteClientContact(formData: FormData) {
  const clientId = z.string().uuid().parse(formData.get("clientId"));
  const contactId = z.string().uuid().parse(formData.get("contactId"));
  const { session, database } = await authorizeClient(clientId);
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const [before] = await tx.select().from(clientContacts)
      .where(and(eq(clientContacts.id, contactId), eq(clientContacts.clientId, clientId))).limit(1);
    if (!before) return;
    await tx.delete(clientContacts).where(eq(clientContacts.id, contactId));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId, entityType: "client_contact",
      entityId: contactId, action: "delete", before: { fullName: before.fullName },
    });
  });
  revalidatePath(`/clients/${clientId}/contacts`);
  redirect(`/clients/${clientId}/contacts`);
}

export async function addClientBranch(formData: FormData) {
  const clientId = z.string().uuid().parse(formData.get("clientId"));
  const { session, database } = await authorizeClient(clientId);
  const branchName = String(formData.get("branchName") ?? "").trim();
  if (branchName.length < 2 || branchName.length > 200) redirect(`/clients/${clientId}/contacts?error=branch`);
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const id = randomUUID();
    await tx.insert(clientBranches).values({
      id, clientId, branchName, governorate: optional(formData.get("governorate")),
      city: optional(formData.get("city")), street: optional(formData.get("street")),
      phone: optional(formData.get("phone")), email: optional(formData.get("email")),
      isHeadOffice: formData.get("isHeadOffice") === "1",
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId, entityType: "client_branch",
      entityId: id, action: "create", after: { branchName },
    });
  });
  revalidatePath(`/clients/${clientId}/contacts`);
  redirect(`/clients/${clientId}/contacts?added=branch`);
}

export async function deleteClientBranch(formData: FormData) {
  const clientId = z.string().uuid().parse(formData.get("clientId"));
  const branchId = z.string().uuid().parse(formData.get("branchId"));
  const { session, database } = await authorizeClient(clientId);
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const [before] = await tx.select().from(clientBranches)
      .where(and(eq(clientBranches.id, branchId), eq(clientBranches.clientId, clientId))).limit(1);
    if (!before) return;
    await tx.delete(clientBranches).where(eq(clientBranches.id, branchId));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId, entityType: "client_branch",
      entityId: branchId, action: "delete", before: { branchName: before.branchName },
    });
  });
  revalidatePath(`/clients/${clientId}/contacts`);
  redirect(`/clients/${clientId}/contacts`);
}
