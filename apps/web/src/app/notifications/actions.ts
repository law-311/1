"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@platform/db/client";
import { notifications } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

export async function markNotificationRead(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const id = formData.get("id");
  if (typeof id !== "string") redirect("/notifications?error=validation");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    await tx.update(notifications)
      .set({ isRead: true, readAt: new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.userId, session.userId)));
  });
  revalidatePath("/notifications");
  redirect("/notifications");
}

export async function markAllNotificationsRead() {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    await tx.update(notifications)
      .set({ isRead: true, readAt: new Date() })
      .where(and(eq(notifications.userId, session.userId), eq(notifications.isRead, false)));
  });
  revalidatePath("/notifications");
  redirect("/notifications");
}
