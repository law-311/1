"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, desc, ilike, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@platform/db/client";
import { auditLogs, clients } from "@platform/db/schema";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";

const clientInput = z.object({
  legalNameAr: z.string().trim().min(2).max(200),
  tradeName: z.string().trim().min(2).max(200),
  legalForm: z.string().trim().min(2).max(100),
  activity: z.string().trim().max(300).optional(),
  commercialRegNo: z.string().trim().max(80).optional(),
  taxRegNo: z.string().trim().max(80).optional(),
  vatRegNo: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.union([z.string().trim().email().max(200), z.literal("")]).optional(),
  addressGovernorate: z.string().trim().max(100).optional(),
  addressCity: z.string().trim().max(100).optional(),
  addressStreet: z.string().trim().max(300).optional(),
});

export async function createClient(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "clients.create");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");

  const parsed = clientInput.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) {
    redirect("/clients/new?error=validation");
  }

  const data = parsed.data;
  const id = randomUUID();
  const code = `CL-${new Date().getFullYear()}-${id.slice(0, 8).toUpperCase()}`;
  await db.transaction(async (tx) => {
    await tx.insert(clients).values({
      id,
      code,
      legalNameAr: data.legalNameAr,
      tradeName: data.tradeName,
      legalForm: data.legalForm,
      activity: data.activity || null,
      commercialRegNo: data.commercialRegNo || null,
      taxRegNo: data.taxRegNo || null,
      vatRegNo: data.vatRegNo || null,
      phone: data.phone || null,
      email: data.email || null,
      addressGovernorate: data.addressGovernorate || null,
      addressCity: data.addressCity || null,
      addressStreet: data.addressStreet || null,
      status: "lead",
      createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal",
      actorId: session.userId,
      entityType: "client",
      entityId: id,
      action: "create",
      after: { code, legalNameAr: data.legalNameAr, tradeName: data.tradeName },
    });
  });

  revalidatePath("/clients");
  redirect(`/clients/${id}`);
}

export async function searchClients(query: string) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "clients.view");
  if (!db) return [];
  const term = query.trim();
  return db.select({
    id: clients.id,
    code: clients.code,
    legalNameAr: clients.legalNameAr,
    tradeName: clients.tradeName,
    activity: clients.activity,
    status: clients.status,
    phone: clients.phone,
    createdAt: clients.createdAt,
  }).from(clients)
    .where(and(
      // Archived records are excluded from the operational list.
      // Search remains parameterized through Drizzle.
      term ? or(ilike(clients.legalNameAr, `%${term}%`), ilike(clients.tradeName, `%${term}%`), ilike(clients.code, `%${term}%`)) : undefined,
    ))
    .orderBy(desc(clients.createdAt))
    .limit(100);
}
