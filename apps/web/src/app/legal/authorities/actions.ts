"use server";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import {
  auditLogs, clients, governmentAuthorities, governmentQueryLogs,
  governmentServices, legalSources,
} from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

const uuid = z.string().uuid();
const field = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
};
const optionalUrl = z.string().trim().url().max(2000).optional().or(z.literal(""));
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal(""));

async function guard() {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "government.integrations.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  return session;
}

export async function createAuthority(form: FormData) {
  const session = await guard();
  const parsed = z.object({
    name: z.string().trim().min(2).max(200),
    category: z.enum(["justice", "courts", "state_council", "parliament", "customs", "tax", "trade", "other"]),
    officialUrl: optionalUrl,
    notes: z.string().trim().max(4000).optional(),
  }).safeParse({
    name: field(form, "name"), category: field(form, "category"),
    officialUrl: field(form, "officialUrl") || undefined, notes: field(form, "notes") || undefined,
  });
  if (!parsed.success) redirect("/legal/authorities?error=validation");
  const data = parsed.data, id = randomUUID();
  await withTenantScope(db!, { userType: "internal" }, async (tx) => {
    await tx.insert(governmentAuthorities).values({
      id, name: data.name, category: data.category,
      officialUrl: data.officialUrl || null, notes: data.notes || null, createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "government_authority",
      entityId: id, action: "create", after: { name: data.name, category: data.category },
    });
  });
  revalidatePath("/legal/authorities");
  redirect("/legal/authorities?created=1");
}

export async function createService(form: FormData) {
  const session = await guard();
  const parsed = z.object({
    authorityId: uuid,
    name: z.string().trim().min(2).max(200),
    description: z.string().trim().max(4000).optional(),
    officialUrl: optionalUrl,
    hasOfficialApi: z.enum(["yes", "no"]).default("no"),
    authRequirements: z.string().trim().max(2000).optional(),
    usageTerms: z.string().trim().max(4000).optional(),
  }).safeParse({
    authorityId: field(form, "authorityId"), name: field(form, "name"),
    description: field(form, "description") || undefined,
    officialUrl: field(form, "officialUrl") || undefined,
    hasOfficialApi: field(form, "hasOfficialApi") || "no",
    authRequirements: field(form, "authRequirements") || undefined,
    usageTerms: field(form, "usageTerms") || undefined,
  });
  if (!parsed.success) redirect("/legal/authorities?error=validation");
  const data = parsed.data, id = randomUUID();
  await withTenantScope(db!, { userType: "internal" }, async (tx) => {
    await tx.insert(governmentServices).values({
      id, authorityId: data.authorityId, name: data.name,
      description: data.description || null, officialUrl: data.officialUrl || null,
      hasOfficialApi: data.hasOfficialApi === "yes",
      authRequirements: data.authRequirements || null, usageTerms: data.usageTerms || null,
      status: data.hasOfficialApi === "yes" ? "api_available" : "manual_only",
      createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "government_service",
      entityId: id, action: "create", after: { name: data.name, api: data.hasOfficialApi },
    });
  });
  revalidatePath("/legal/authorities");
  redirect("/legal/authorities?created=1");
}

export async function recordQuery(form: FormData) {
  const session = await guard();
  const parsed = z.object({
    serviceId: uuid,
    clientId: uuid.optional().or(z.literal("")),
    queryType: z.string().trim().min(2).max(120),
    referenceNo: z.string().trim().max(200).optional(),
    resultSummary: z.string().trim().max(8000).optional(),
    sourceUrl: optionalUrl,
    status: z.enum(["recorded", "success", "failed", "pending"]),
    errorMessage: z.string().trim().max(2000).optional(),
  }).safeParse({
    serviceId: field(form, "serviceId"), clientId: field(form, "clientId") || undefined,
    queryType: field(form, "queryType"), referenceNo: field(form, "referenceNo") || undefined,
    resultSummary: field(form, "resultSummary") || undefined,
    sourceUrl: field(form, "sourceUrl") || undefined,
    status: field(form, "status"), errorMessage: field(form, "errorMessage") || undefined,
  });
  if (!parsed.success) redirect("/legal/authorities?error=validation");
  const data = parsed.data, id = randomUUID();
  await withTenantScope(db!, { userType: "internal" }, async (tx) => {
    if (data.clientId) {
      const [client] = await tx.select({ id: clients.id }).from(clients)
        .where(eq(clients.id, data.clientId)).limit(1);
      if (!client) throw new Error("العميل غير موجود");
    }
    await tx.insert(governmentQueryLogs).values({
      id, serviceId: data.serviceId, clientId: data.clientId || null,
      queryType: data.queryType, referenceNo: data.referenceNo || null,
      resultSummary: data.resultSummary || null, sourceUrl: data.sourceUrl || null,
      status: data.status, errorMessage: data.errorMessage || null, queriedBy: session.userId,
    });
    await tx.update(governmentServices).set({ lastSyncAt: new Date(), updatedAt: new Date() })
      .where(eq(governmentServices.id, data.serviceId));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: data.clientId || null,
      entityType: "government_query_log", entityId: id, action: "create",
      after: { queryType: data.queryType, status: data.status },
    });
  });
  revalidatePath("/legal/authorities");
  redirect("/legal/authorities?created=1");
}

export async function createLegalSource(form: FormData) {
  const session = await guard();
  const parsed = z.object({
    title: z.string().trim().min(2).max(500),
    sourceType: z.enum(["legislation", "law", "regulation", "decision", "judgment", "publication", "other"]),
    sourceName: z.string().trim().min(2).max(300),
    sourceUrl: optionalUrl,
    publicationDate: isoDate,
    updatedDate: isoDate,
    notes: z.string().trim().max(4000).optional(),
  }).safeParse({
    title: field(form, "title"), sourceType: field(form, "sourceType"),
    sourceName: field(form, "sourceName"), sourceUrl: field(form, "sourceUrl") || undefined,
    publicationDate: field(form, "publicationDate") || undefined,
    updatedDate: field(form, "updatedDate") || undefined,
    notes: field(form, "notes") || undefined,
  });
  if (!parsed.success) redirect("/legal/authorities?error=validation");
  const data = parsed.data, id = randomUUID();
  await withTenantScope(db!, { userType: "internal" }, async (tx) => {
    await tx.insert(legalSources).values({
      id, title: data.title, sourceType: data.sourceType, sourceName: data.sourceName,
      sourceUrl: data.sourceUrl || null,
      publicationDate: data.publicationDate || null, updatedDate: data.updatedDate || null,
      notes: data.notes || null, createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, entityType: "legal_source",
      entityId: id, action: "create", after: { title: data.title, sourceType: data.sourceType },
    });
  });
  revalidatePath("/legal/authorities");
  redirect("/legal/authorities?created=1");
}
