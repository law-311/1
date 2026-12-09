"use server";

import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@platform/db/client";
import { auditLogs, clients, documentVersions, documents, telegramFileRefs, telegramInbox } from "@platform/db/schema";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { withTenantScope } from "@platform/db/tenant";
import { cleanOriginalName, getObjectStorage, makeStorageKey, sha256Hex, verifyDocumentBytes } from "@/lib/document-storage";
import { getTelegramConfig, telegramDownloadFile } from "@/lib/telegram";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { nextEntityNumber } from "@/lib/numbering";
import { sql } from "drizzle-orm";

/**
 * Telegram inbox review: incoming channel files arrive via webhook into
 * telegram_inbox (status pending_review). An internal reviewer assigns the
 * owning client, then either imports the file into the document store
 * (download from Telegram → verify → S3 → document + version + ref) or
 * rejects it. Nothing is imported automatically.
 */

async function authorize() {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "docs.upload");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  return { session, database: db };
}

export async function assignInboxClient(formData: FormData) {
  const { session, database } = await authorize();
  const inboxId = z.string().uuid().parse(formData.get("inboxId"));
  const clientId = z.string().uuid().parse(formData.get("clientId"));
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const [item] = await tx.select().from(telegramInbox).where(eq(telegramInbox.id, inboxId)).limit(1);
    if (!item || item.status !== "pending_review") return;
    const [client] = await tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, clientId), isNull(clients.deletedAt))).limit(1);
    if (!client) return;
    await tx.update(telegramInbox).set({ clientId }).where(eq(telegramInbox.id, inboxId));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId,
      entityType: "telegram_inbox", entityId: inboxId, action: "update",
      after: { assignedClientId: clientId },
    });
  });
  revalidatePath("/settings/telegram/inbox");
  redirect("/settings/telegram/inbox?assigned=1");
}

export async function importInboxItem(formData: FormData) {
  const { session, database } = await authorize();
  const inboxId = z.string().uuid().parse(formData.get("inboxId"));
  const titleInput = String(formData.get("title") ?? "").trim();
  const category = String(formData.get("category") ?? "general").trim() || "general";
  const [item] = await withTenantScope(database, { userType: "internal" }, (tx) =>
    tx.select().from(telegramInbox).where(eq(telegramInbox.id, inboxId)).limit(1));
  if (!item || item.status !== "pending_review" || !item.clientId) {
    redirect("/settings/telegram/inbox?error=not-ready");
  }
  const title = titleInput.length >= 2 && titleInput.length <= 200 ? titleInput : item.fileName.slice(0, 200);
  const clientId = item.clientId!;

  // Download the bytes from Telegram (server-side; token never exposed).
  let bytes: Buffer;
  try {
    bytes = await telegramDownloadFile(item.fileId);
  } catch {
    redirect("/settings/telegram/inbox?error=download");
  }
  const originalName = cleanOriginalName(item.fileName);
  const verified = await verifyDocumentBytes(bytes, originalName);
  if (!verified) redirect("/settings/telegram/inbox?error=unsupported");

  const documentId = randomUUID();
  const versionId = randomUUID();
  const checksum = sha256Hex(bytes);
  const storageKey = makeStorageKey(clientId, category, verified.extension);
  let storage: ReturnType<typeof getObjectStorage>;
  try {
    storage = getObjectStorage();
    await storage.client.send(new PutObjectCommand({
      Bucket: storage.bucket, Key: storageKey, Body: bytes, ContentLength: bytes.length,
      ContentType: verified.mimeType, CacheControl: "private, no-store",
      Metadata: { checksum, "client-id": clientId, "document-id": documentId, "version-id": versionId },
    }));
  } catch {
    redirect("/settings/telegram/inbox?error=storage");
  }

  const telegramConfig = getTelegramConfig();
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`DOC-${clientId}`}))`);
    const fileNo = await nextEntityNumber(tx, { prefix: "DOC", table: "documents", column: "file_no", clientId });
    await tx.insert(documents).values({
      id: documentId, clientId, fileNo, title, category, visibility: "internal",
      confidentiality: "normal", uploadedBy: session.userId,
    });
    await tx.insert(documentVersions).values({
      id: versionId, documentId, versionNo: 1, storageKey, originalName,
      mimeType: verified.mimeType, byteSize: bytes.length, checksum, uploadedBy: session.userId,
    });
    await tx.update(documents).set({ currentVersionId: versionId, updatedAt: new Date() }).where(eq(documents.id, documentId));
    // Point the file reference at the new version (the message already holds
    // these bytes; keep the original chat/message ids).
    await tx.insert(telegramFileRefs).values({
      documentVersionId: versionId, chatId: telegramConfig.chatId, messageId: item.messageId,
      fileId: item.fileId, fileUniqueId: item.fileUniqueId, fileName: originalName,
      mimeType: verified.mimeType, fileSize: bytes.length, checksum,
    });
    await tx.update(telegramInbox).set({ status: "imported", documentId, processedAt: new Date() })
      .where(eq(telegramInbox.id, inboxId));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId,
      entityType: "telegram_inbox", entityId: inboxId, action: "create",
      after: { importedDocumentId: documentId, versionId, title, category, checksum, fileNo },
    });
  });
  revalidatePath("/settings/telegram/inbox");
  redirect("/settings/telegram/inbox?imported=1");
}

export async function rejectInboxItem(formData: FormData) {
  const { session, database } = await authorize();
  const inboxId = z.string().uuid().parse(formData.get("inboxId"));
  await withTenantScope(database, { userType: "internal" }, async (tx) => {
    const [item] = await tx.select().from(telegramInbox).where(eq(telegramInbox.id, inboxId)).limit(1);
    if (!item || item.status !== "pending_review") return;
    await tx.update(telegramInbox).set({ status: "rejected", processedAt: new Date() })
      .where(eq(telegramInbox.id, inboxId));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: item.clientId ?? null,
      entityType: "telegram_inbox", entityId: inboxId, action: "delete",
      after: { rejected: true, fileName: item.fileName },
    });
  });
  revalidatePath("/settings/telegram/inbox");
  redirect("/settings/telegram/inbox");
}

