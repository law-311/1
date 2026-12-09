"use server";

import { randomBytes, createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@platform/db/client";
import { passwordResetTokens, sessions, users } from "@platform/db/schema";
import { hashPassword } from "@platform/auth/password";
import { withTenantScope } from "@platform/db/tenant";

export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

export type ForgotState = { sent?: boolean; error?: string };

/**
 * Forgot-password for internal users. A single-use token is created and
 * stored hashed; the token itself is handed out through the administrator
 * (or a configured email provider). The response is identical whether the
 * account exists or not, so addresses cannot be enumerated.
 */
export async function requestPasswordReset(_previous: ForgotState, formData: FormData): Promise<ForgotState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "أدخل بريدًا إلكترونيًا صحيحًا." };
  }
  const database = db;
  if (!database) return { sent: true }; // generic response; service unavailable

  const [user] = await withTenantScope(database, { userType: "internal" }, (tx) =>
    tx.select({ id: users.id, status: users.status }).from(users)
      .where(eq(users.email, email)).limit(1));
  if (user && user.status === "active") {
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    await withTenantScope(database, { userType: "internal" }, async (tx) => {
      // Invalidate any outstanding tokens for this user.
      await tx.update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(passwordResetTokens.userId, user.id), isNull(passwordResetTokens.usedAt)));
      await tx.insert(passwordResetTokens).values({
        userId: user.id, tokenHash, expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      });
    });
    // Delivery: no email provider is wired in this environment; an
    // administrator can create the same link and hand it over out-of-band.
    console.log(`[password-reset] token created for user ${user.id} (hash only stored)`);
  }
  return { sent: true };
}

export type ResetState = { error?: string };

export async function resetPassword(_previous: ResetState, formData: FormData): Promise<ResetState> {
  const token = String(formData.get("token") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  if (!token) return { error: "رابط الاستعادة غير صالح." };
  if (password.length < 12 || password.length > 128) return { error: "يجب ألا تقل كلمة المرور عن 12 حرفًا." };
  if (password !== confirm) return { error: "تأكيد كلمة المرور غير مطابق." };
  const database = db;
  if (!database) return { error: "قاعدة البيانات غير متاحة حاليًا." };

  const tokenHash = createHash("sha256").update(token).digest("hex");
  const [record] = await withTenantScope(database, { userType: "internal" }, (tx) =>
    tx.select().from(passwordResetTokens)
      .where(and(eq(passwordResetTokens.tokenHash, tokenHash), isNull(passwordResetTokens.usedAt)))
      .limit(1));
  if (!record || record.expiresAt < new Date()) {
    return { error: "رابط الاستعادة منتهي أو مستخدم مسبقًا. اطلب رابطًا جديدًا." };
  }
  const passwordHash = await hashPassword(password);
  const now = new Date();
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    await tx.update(passwordResetTokens).set({ usedAt: now }).where(eq(passwordResetTokens.id, record.id));
    await tx.update(users).set({
      passwordHash, mustChangePassword: false, failedAttempts: 0, lockedUntil: null, updatedAt: now,
    }).where(eq(users.id, record.userId));
    await tx.update(sessions).set({ revokedAt: now })
      .where(and(eq(sessions.userId, record.userId), eq(sessions.userType, "internal"), isNull(sessions.revokedAt)));
  });
  redirect("/login?reset=1");
}
