"use server";

import { and, eq, isNull, ne } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { hashPassword } from "@platform/auth/password";
import { hashSessionToken, INTERNAL_SESSION_COOKIE } from "@platform/auth/session";
import { auditLogs, sessions, users } from "@platform/db/schema";
import { db } from "@platform/db/client";
import { getInternalSession } from "@/lib/auth";

export async function changeInternalPassword(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  if (!session.mustChangePassword) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");

  const parsed = z.object({
    password: z.string().min(12).max(128),
    confirmation: z.string().min(12).max(128),
  }).refine((value) => value.password === value.confirmation).safeParse({
    password: formData.get("password"),
    confirmation: formData.get("confirmation"),
  });
  if (!parsed.success) redirect("/change-password?error=validation");

  const cookieStore = await cookies();
  const token = cookieStore.get(INTERNAL_SESSION_COOKIE)?.value;
  if (!token) redirect("/login");
  const tokenHash = hashSessionToken(token);
  const passwordHash = await hashPassword(parsed.data.password);
  const now = new Date();

  await db.transaction(async (tx) => {
    const updated = await tx.update(users).set({
      passwordHash, mustChangePassword: false, failedAttempts: 0, lockedUntil: null, updatedAt: now,
    }).where(and(eq(users.id, session.userId), eq(users.status, "active")))
      .returning({ id: users.id });
    if (!updated.length) throw new Error("تعذر تحديث كلمة المرور");
    await tx.update(sessions).set({ revokedAt: now }).where(and(
      eq(sessions.userType, "internal"), eq(sessions.userId, session.userId),
      isNull(sessions.revokedAt), ne(sessions.tokenHash, tokenHash),
    ));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId,
      entityType: "user", entityId: session.userId, action: "update",
      after: { passwordChanged: true, forcedChangeCompleted: true, otherSessionsRevoked: true },
    });
  });

  redirect("/dashboard?passwordChanged=1");
}
