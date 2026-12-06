'use server';

import { and, eq, isNull } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@platform/db/client";
import { clientUsers, clients, sessions } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { verifyPassword } from "@platform/auth/password";
import {
  createSessionToken, hashSessionToken, PORTAL_SESSION_COOKIE, sessionCookieOptions,
  PORTAL_IDLE_MINUTES, ABSOLUTE_SESSION_HOURS,
} from "@platform/auth/session";

export type PortalLoginState = { error?: string };

export async function portalLogin(_previous: PortalLoginState, formData: FormData): Promise<PortalLoginState> {
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!username || !password) return { error: "أدخل اسم المستخدم وكلمة المرور." };
  const database = db;
  if (!database) return { error: "بوابة العملاء غير متاحة حاليًا." };

  // This narrowly scoped server-side lookup is required because the client ID is not known until identity is resolved.
  const user = await withTenantScope(database, { userType: "internal" }, async (tx) =>
    tx.select().from(clientUsers).where(eq(clientUsers.username, username)).limit(1).then((rows) => rows[0])
  );
  if (!user || user.status !== "active") return { error: "بيانات الدخول غير صحيحة." };
  const [client] = await withTenantScope(database, { userType: "internal" }, (tx) =>
    tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, user.clientId), isNull(clients.deletedAt))).limit(1)
  );
  if (!client) return { error: "هذا الحساب غير متاح لأن ملف العميل مؤرشف أو موقوف." };

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) return { error: "تم إيقاف محاولة الدخول مؤقتًا. حاول لاحقًا." };
  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) {
    const attempts = user.failedAttempts + 1;
    await withTenantScope(database, { userType: "internal" }, async (tx) => tx.update(clientUsers).set({
      failedAttempts: attempts,
      lockedUntil: attempts >= 5 ? new Date(now.getTime() + 15 * 60 * 1000) : null,
    }).where(eq(clientUsers.id, user.id)));
    return { error: "بيانات الدخول غير صحيحة." };
  }

  await withTenantScope(database, { userType: "internal" }, async (tx) => tx.update(clientUsers).set({
    failedAttempts: 0, lockedUntil: null, lastLoginAt: now,
  }).where(eq(clientUsers.id, user.id)));

  const token = createSessionToken();
  const requestHeaders = await headers();
  await database.insert(sessions).values({
    userType: "client", userId: user.id, clientId: user.clientId,
    tokenHash: hashSessionToken(token),
    ip: requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    userAgent: requestHeaders.get("user-agent"),
    expiresAt: new Date(now.getTime() + ABSOLUTE_SESSION_HOURS * 60 * 60 * 1000),
  });
  (await cookies()).set(PORTAL_SESSION_COOKIE, token, sessionCookieOptions(PORTAL_IDLE_MINUTES * 60));
  redirect(user.mustChangePassword ? "/portal/change-password" : "/portal");
}

export async function portalLogout(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(PORTAL_SESSION_COOKIE)?.value;
  const database = db;
  if (token && database) {
    await database.update(sessions).set({ revokedAt: new Date() }).where(and(
      eq(sessions.tokenHash, hashSessionToken(token)), eq(sessions.userType, "client"),
    ));
  }
  cookieStore.delete(PORTAL_SESSION_COOKIE);
  redirect("/portal/login");
}
