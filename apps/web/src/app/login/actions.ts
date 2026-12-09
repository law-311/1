'use server';

import { and, eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@platform/db/client";
import { sessions, users } from "@platform/db/schema";
import { verifyPassword } from "@platform/auth/password";
import {
  createSessionToken, hashSessionToken, INTERNAL_SESSION_COOKIE, sessionCookieOptions,
  INTERNAL_IDLE_MINUTES, ABSOLUTE_SESSION_HOURS, REMEMBER_ME_DAYS,
} from "@platform/auth/session";

export type LoginState = { error?: string };

export async function login(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "أدخل البريد الإلكتروني وكلمة المرور." };

  const database = db;
  if (!database) return { error: "قاعدة البيانات غير متصلة. راجع إعدادات التشغيل." };

  const [user] = await database.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user || user.status !== "active") return { error: "بيانات الدخول غير صحيحة." };

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    return { error: "تم إيقاف محاولة الدخول مؤقتًا. حاول لاحقًا." };
  }

  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) {
    const attempts = user.failedAttempts + 1;
    await database.update(users).set({
      failedAttempts: attempts,
      lockedUntil: attempts >= 5 ? new Date(now.getTime() + 15 * 60 * 1000) : null,
    }).where(eq(users.id, user.id));
    return { error: "بيانات الدخول غير صحيحة." };
  }

  await database.update(users).set({
    failedAttempts: 0,
    lockedUntil: null,
    lastLoginAt: now,
  }).where(eq(users.id, user.id));

  const rememberMe = formData.get("remember") === "1";
  const token = createSessionToken();
  const requestHeaders = await headers();
  const forwardedFor = requestHeaders.get("x-forwarded-for");
  await database.insert(sessions).values({
    userType: "internal",
    userId: user.id,
    tokenHash: hashSessionToken(token),
    ip: forwardedFor?.split(",")[0]?.trim() ?? null,
    userAgent: requestHeaders.get("user-agent"),
    expiresAt: new Date(now.getTime() + (rememberMe
      ? REMEMBER_ME_DAYS * 24 * 60 * 60 * 1000
      : ABSOLUTE_SESSION_HOURS * 60 * 60 * 1000)),
  });

  (await cookies()).set(
    INTERNAL_SESSION_COOKIE,
    token,
    sessionCookieOptions(rememberMe ? REMEMBER_ME_DAYS * 24 * 60 * 60 : INTERNAL_IDLE_MINUTES * 60),
  );
  redirect(user.mustChangePassword ? "/change-password" : "/dashboard");
}

export async function logout(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(INTERNAL_SESSION_COOKIE)?.value;
  const database = db;
  if (token && database) {
    await database.update(sessions).set({ revokedAt: new Date() }).where(and(
      eq(sessions.tokenHash, hashSessionToken(token)),
      eq(sessions.userType, "internal"),
    ));
  }
  cookieStore.delete(INTERNAL_SESSION_COOKIE);
  redirect("/login");
}
