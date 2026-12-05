'use server';

import { cookies } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@platform/db/client";
import { permissions, rolePermissions, roles, sessions, userRoles, users } from "@platform/db/schema";
import { hashSessionToken, INTERNAL_SESSION_COOKIE } from "@platform/auth/session";
import type { InternalSession } from "@platform/auth/permissions";

export async function getInternalSession(): Promise<InternalSession | null> {
  const database = db;
  if (!database) return null;
  const token = (await cookies()).get(INTERNAL_SESSION_COOKIE)?.value;
  if (!token) return null;

  const now = new Date();
  const [record] = await database
    .select({ userId: users.id, departmentId: users.departmentId })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(
      eq(sessions.tokenHash, hashSessionToken(token)),
      eq(sessions.userType, "internal"),
      isNull(sessions.revokedAt),
      gt(sessions.expiresAt, now),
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
    permissions: new Set(granted.map((item) => item.code)),
  };
}
