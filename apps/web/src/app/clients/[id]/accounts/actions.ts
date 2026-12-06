"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@platform/db/client";
import { auditLogs, clientUsers, clients, sessions } from "@platform/db/schema";
import { hashPassword } from "@platform/auth/password";
import { requirePermission } from "@platform/auth/permissions";
import { getInternalSession } from "@/lib/auth";
import { withTenantScope } from "@platform/db/tenant";

const accountInput = z.object({
  fullName: z.string().trim().min(2).max(150),
  username: z.string().trim().toLowerCase().min(4).max(60).regex(/^[a-z0-9._-]+$/),
  email: z.union([z.string().trim().email().max(200), z.literal("")]).optional(),
  phone: z.string().trim().max(40).optional(),
  temporaryPassword: z.string().min(12).max(128),
  isPrimary: z.enum(["yes", "no"]).default("no"),
  canUpload: z.enum(["yes", "no"]).default("no"),
  canViewInvoices: z.enum(["yes", "no"]).default("no"),
  canViewCases: z.enum(["yes", "no"]).default("no"),
});

export async function createPortalAccount(clientId: string, formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "clients.manage_accounts");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  const parsed = accountInput.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect(`/clients/${clientId}/accounts?error=validation`);
  const value = parsed.data;
  const [client] = await withTenantScope(db, { userType: "internal" }, (tx) => tx.select({ id: clients.id, code: clients.code })
    .from(clients).where(and(eq(clients.id, clientId), isNull(clients.deletedAt))).limit(1));
  if (!client) redirect("/clients?error=not-found");
  const existing = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select({ id: clientUsers.id }).from(clientUsers).where(eq(clientUsers.username, value.username)).limit(1));
  if (existing.length) redirect(`/clients/${clientId}/accounts?error=username`);
  const passwordHash = await hashPassword(value.temporaryPassword);
  const id = randomUUID();
  try {
    await withTenantScope(db, { userType: "internal" }, async (tx) => {
      if (value.isPrimary === "yes") {
        await tx.update(clientUsers).set({ isPrimary: false, updatedAt: new Date() }).where(eq(clientUsers.clientId, clientId));
      }
      await tx.insert(clientUsers).values({
        id, clientId, fullName: value.fullName, username: value.username,
        email: value.email || null, phone: value.phone || null, passwordHash,
        isPrimary: value.isPrimary === "yes", canUpload: value.canUpload === "yes",
        canViewInvoices: value.canViewInvoices === "yes", canViewCases: value.canViewCases === "yes",
        status: "active", mustChangePassword: true,
      });
      await tx.insert(auditLogs).values({
        actorType: "internal", actorId: session.userId, clientId,
        entityType: "client_user", entityId: id, action: "create",
        after: { username: value.username, fullName: value.fullName, mustChangePassword: true },
      });
    });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      redirect(`/clients/${clientId}/accounts?error=username`);
    }
    throw error;
  }
  revalidatePath(`/clients/${clientId}/accounts`);
  redirect(`/clients/${clientId}/accounts?created=1`);
}

export async function setPortalAccountStatus(clientId: string, formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "clients.manage_accounts");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  const accountId = z.string().uuid().parse(formData.get("accountId"));
  const status = z.enum(["active", "suspended"]).parse(formData.get("status"));
  if (status === "active") {
    const [client] = await withTenantScope(db, { userType: "internal" }, (tx) =>
      tx.select({ id: clients.id }).from(clients)
        .where(and(eq(clients.id, clientId), isNull(clients.deletedAt))).limit(1));
    if (!client) redirect(`/clients/${clientId}/accounts?error=archived`);
  }
  const rows = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.update(clientUsers).set({ status, updatedAt: new Date() })
      .where(and(eq(clientUsers.id, accountId), eq(clientUsers.clientId, clientId)))
      .returning({ id: clientUsers.id, username: clientUsers.username, status: clientUsers.status }));
  if (!rows.length) redirect(`/clients/${clientId}/accounts?error=not-found`);
  if (status === "suspended") {
    await db.update(sessions).set({ revokedAt: new Date() })
      .where(and(eq(sessions.userType, "client"), eq(sessions.userId, accountId), isNull(sessions.revokedAt)));
  }
  await db.insert(auditLogs).values({
    actorType: "internal", actorId: session.userId, clientId,
    entityType: "client_user", entityId: accountId, action: "permission_change",
    after: { status },
  });
  revalidatePath(`/clients/${clientId}/accounts`);
  redirect(`/clients/${clientId}/accounts?updated=1`);
}
