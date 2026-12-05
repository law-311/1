'use server';

import { cookies } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clientUsers, permissions, rolePermissions, roles, sessions, userRoles, users } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { hashSessionToken, INTERNAL_SESSION_COOKIE, PORTAL_SESSION_COOKIE } from "@platform/auth/session";
import type { ClientSession, InternalSession } from "@platform/auth/permissions";

export async function getInternalSession(): Promise<InternalSession | null> {
  const database = db;
  if (!database) return null;
  const token = (await cookies()).get(INTERNAL_SESSION_COOKIE)?.value;
  if (!token) return null;

  const [record] = await database
    .select({ userId: users.id, departmentId: users.departmentId, mustChangePassword: users.mustChangePassword })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(
      eq(sessions.tokenHash, hashSessionToken(token)),
      eq(sessions.userType, "internal"),
      isNull(sessions.revokedAt),
      gt(sessions.expiresAt, new Date()),
      eq(users.status, "active"),
    ))
    .limit(1);
  if (!record) return null;

  const granted = await database
    .select({ code: permissions.code })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .innerJoin(rolePermissions, eq(roles.id, rolePermissions.roleId))
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(userRoles.userId, record.userId));

  return {
    type: "internal",
    userId: record.userId,
    departmentId: record.departmentId,
    mustChangePassword: record.mustChangePassword,
    permissions: new Set(record.mustChangePassword ? [] : granted.map((item) => item.code)),
  };
}

export async function getClientSession(): Promise<ClientSession | null> {
  const database = db;
  if (!database) return null;
  const token = (await cookies()).get(PORTAL_SESSION_COOKIE)?.value;
  if (!token) return null;

  const [record] = await database.select({
    userId: sessions.userId,
    clientId: sessions.clientId,
  }).from(sessions).where(and(
    eq(sessions.tokenHash, hashSessionToken(token)),
    eq(sessions.userType, "client"),
    isNull(sessions.revokedAt),
    gt(sessions.expiresAt, new Date()),
  )).limit(1);

  if (!record?.clientId) return null;
  const clientId = record.clientId;
  const activeUser = await withTenantScope(database, {
    userType: "client", clientId,
  }, async (tx) => tx.select({ id: clientUsers.id })
    .from(clientUsers)
    .where(and(eq(clientUsers.id, record.userId), eq(clientUsers.clientId, clientId), eq(clientUsers.status, "active")))
    .limit(1));
  if (!activeUser.length) return null;

  return { type: "client", userId: record.userId, clientId };
}
