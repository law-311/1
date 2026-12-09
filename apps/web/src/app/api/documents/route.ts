import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@platform/db/client";
import { auditLogs, clients, documentVersions, documents, telegramFileRefs } from "@platform/db/schema";
import { requirePermission } from "@platform/auth/permissions";
import { getInternalSession } from "@/lib/auth";
import { withTenantScope } from "@platform/db/tenant";
import {
  cleanOriginalName, getObjectStorage, makeStorageKey, MAX_DOCUMENT_BYTES, sha256Hex, verifyDocumentBytes,
} from "@/lib/document-storage";
import { getTelegramConfig, telegramSendDocument } from "@/lib/telegram";
import { scanDocumentFile } from "@/lib/antivirus";
import { nextEntityNumber } from "@/lib/numbering";

export const runtime = "nodejs";
export const maxDuration = 60;

async function readBoundedBody(request: Request, limit: number): Promise<Buffer> {
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new Error("BODY_TOO_LARGE");
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "طلب غير مسموح" }, { status: 403 });
  }
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_DOCUMENT_BYTES + 256 * 1024) {
    return NextResponse.json({ error: "الحد الأقصى لحجم الملف 25 ميجابايت" }, { status: 413 });
  }
  const session = await getInternalSession();
  if (!session) return NextResponse.json({ error: "يجب تسجيل الدخول" }, { status: 401 });
  try { requirePermission(session, "docs.upload"); }
  catch { return NextResponse.json({ error: "لا تملك صلاحية رفع المستندات" }, { status: 403 }); }
  if (!db) return NextResponse.json({ error: "قاعدة البيانات غير متاحة" }, { status: 503 });

  let form: FormData;
  try {
    const body = await readBoundedBody(request, MAX_DOCUMENT_BYTES + 256 * 1024);
    const contentType = request.headers.get("content-type");
    if (!contentType?.toLowerCase().startsWith("multipart/form-data;")) throw new Error("INVALID_CONTENT_TYPE");
    const boundedRequest = new Request(request.url, { method: "POST", headers: { "content-type": contentType }, body: new Uint8Array(body) });
    form = await boundedRequest.formData();
  } catch (error) {
    if (error instanceof Error && error.message === "BODY_TOO_LARGE") {
      return NextResponse.json({ error: "الحد الأقصى لحجم الطلب 25 ميجابايت" }, { status: 413 });
    }
    return NextResponse.json({ error: "تعذر قراءة الملف المرسل" }, { status: 400 });
  }
  const clientId = String(form.get("clientId") || "");
  const title = String(form.get("title") || "").trim();
  const category = String(form.get("category") || "").trim();
  const confidentiality = String(form.get("confidentiality") || "normal");
  const documentIdValue = String(form.get("documentId") || "");
  const file = form.get("file");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientId)) {
    return NextResponse.json({ error: "ملف العميل غير صحيح" }, { status: 400 });
  }
  if (title.length < 2 || title.length > 200 || category.length < 2 || category.length > 60) {
    return NextResponse.json({ error: "أدخل عنوانًا وتصنيفًا صحيحين" }, { status: 400 });
  }
  if (confidentiality !== "normal" && confidentiality !== "restricted") {
    return NextResponse.json({ error: "درجة السرية غير صحيحة" }, { status: 400 });
  }
  if (!(file instanceof File) || file.size < 1 || file.size > MAX_DOCUMENT_BYTES) {
    return NextResponse.json({ error: "الملف فارغ أو يتجاوز 25 ميجابايت" }, { status: 400 });
  }
  if (documentIdValue && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(documentIdValue)) {
    return NextResponse.json({ error: "معرّف المستند غير صحيح" }, { status: 400 });
  }
  const [client] = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select({ id: clients.id }).from(clients).where(and(eq(clients.id, clientId), isNull(clients.deletedAt))).limit(1));
  if (!client) return NextResponse.json({ error: "العميل غير موجود" }, { status: 404 });

  const bytes = Buffer.from(await file.arrayBuffer());
  const originalName = cleanOriginalName(file.name);
  const verified = await verifyDocumentBytes(bytes, originalName);
  if (!verified) {
    return NextResponse.json({ error: "نوع الملف غير مدعوم أو أن محتواه لا يطابق امتداده. المسموح PDF وJPG وPNG وDOCX وXLSX وZIP وDOC وXLS." }, { status: 415 });
  }
  const checksum = sha256Hex(bytes);

  const antivirus = await scanDocumentFile({ bytes, fileName: originalName, mimeType: verified.mimeType })
    .catch(() => null);
  if (antivirus?.status === "infected") {
    return NextResponse.json({ error: "تم رفض الملف لأنه لم يجتز فحص مكافحة الفيروسات." }, { status: 415 });
  }
  if (antivirus === null) {
    return NextResponse.json({ error: "تعذر تنفيذ فحص مكافحة الفيروسات. لم يتم رفع الملف." }, { status: 503 });
  }
  const documentId = documentIdValue || randomUUID();
  const versionId = randomUUID();
  const storageKey = makeStorageKey(clientId, category, verified.extension);

  let storage: ReturnType<typeof getObjectStorage>;
  try {
    storage = getObjectStorage();
    await storage.client.send(new PutObjectCommand({
      Bucket: storage.bucket,
      Key: storageKey,
      Body: bytes,
      ContentLength: bytes.length,
      ContentType: verified.mimeType,
      CacheControl: "private, no-store",
      Metadata: {
        checksum,
        "client-id": clientId,
        "document-id": documentId,
        "version-id": versionId,
      },
    }));
  } catch {
    return NextResponse.json({
      error: "تخزين S3 غير مهيأ أو تعذر الاتصال به. لم يتم تسجيل المستند أو إرساله إلى Telegram.",
    }, { status: 503 });
  }

  // Keep the existing Telegram mirror behavior, but S3 remains the primary
  // object store and the only storage key used by the download endpoint.
  // Deduplication: identical bytes previously mirrored to Telegram are
  // referenced, not re-sent (Telegram dedupes by file_unique_id anyway).
  let telegramFile: Awaited<ReturnType<typeof telegramSendDocument>> | null = null;
  let telegramChatId: string;
  let telegramDeduped = false;
  try {
    const telegramConfig = getTelegramConfig();
    telegramChatId = telegramConfig.chatId;
    const prior = await withTenantScope(db, { userType: "internal" }, (tx) =>
      tx.select({ messageId: telegramFileRefs.messageId, fileId: telegramFileRefs.fileId })
        .from(telegramFileRefs)
        .innerJoin(documentVersions, eq(telegramFileRefs.documentVersionId, documentVersions.id))
        .where(eq(documentVersions.checksum, checksum))
        .limit(1));
    if (prior.length) {
      telegramFile = {
        messageId: prior[0].messageId, fileId: prior[0].fileId,
        fileUniqueId: "", fileName: originalName, mimeType: verified.mimeType, fileSize: bytes.length,
      };
      telegramDeduped = true;
    } else {
      // One automatic retry guards against transient network failures; the
      // ref row is only written once a message is confirmed.
      for (let attempt = 0; attempt < 2 && !telegramFile; attempt++) {
        try {
          telegramFile = await telegramSendDocument({
            bytes,
            fileName: originalName,
            mimeType: verified.mimeType,
            caption: "مستند: " + title + " | التصنيف: " + category + " | العميل: " + clientId,
          });
        } catch (error) {
          if (attempt === 1) throw error;
          await new Promise((resolve) => setTimeout(resolve, 800));
        }
      }
    }
  } catch {
    try {
      await storage.client.send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: storageKey }));
    } catch {
      console.error("S3 cleanup failed after Telegram mirror delivery error");
    }
    return NextResponse.json({ error: "تعذر إرسال النسخة الاحتياطية إلى Telegram. تم إلغاء تسجيل المستند." }, { status: 502 });
  }
  try {
    const result = await withTenantScope(db, { userType: "internal" }, async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${documentId}))`);
      const [existing] = documentIdValue
        ? await tx.select().from(documents).where(and(eq(documents.id, documentId), eq(documents.clientId, clientId), isNull(documents.deletedAt))).limit(1)
        : [];
      if (documentIdValue && !existing) throw new Error("DOCUMENT_NOT_FOUND");
      const [latest] = documentIdValue
        ? await tx.select({ versionNo: documentVersions.versionNo }).from(documentVersions)
            .where(eq(documentVersions.documentId, documentId)).orderBy(desc(documentVersions.versionNo)).limit(1)
        : [];
      const versionNo = (latest?.versionNo || 0) + 1;
      if (existing) {
        await tx.update(documents).set({
          title, category, visibility: "internal", confidentiality,
          uploadedBy: session.userId, updatedAt: new Date(),
        }).where(eq(documents.id, documentId));
      } else {
        // Public file register number (DOC-YYYY-NNNN), sequential per client.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`DOC-${clientId}`}))`);
        const fileNo = await nextEntityNumber(tx, { prefix: "DOC", table: "documents", column: "file_no", clientId });
        await tx.insert(documents).values({
          id: documentId, clientId, fileNo, title, category, visibility: "internal",
          confidentiality, uploadedBy: session.userId,
        });
      }
      await tx.insert(documentVersions).values({
        id: versionId, documentId, versionNo, storageKey, originalName,
        mimeType: verified.mimeType, byteSize: bytes.length, checksum, uploadedBy: session.userId,
      });
      await tx.update(documents).set({ currentVersionId: versionId, updatedAt: new Date() }).where(eq(documents.id, documentId));
      const telegramRefTableRows = await tx.execute(sql`select to_regclass('public.telegram_file_refs') is not null as available`);
      const telegramReferenceIndexed = Boolean(
        (telegramRefTableRows as unknown as Array<{ available?: boolean }>)[0]?.available,
      );
      if (telegramReferenceIndexed && telegramFile && !telegramDeduped) {
        await tx.insert(telegramFileRefs).values({
          documentVersionId: versionId,
          chatId: telegramChatId,
          messageId: telegramFile.messageId,
          fileId: telegramFile.fileId,
          fileUniqueId: telegramFile.fileUniqueId,
          fileName: telegramFile.fileName,
          mimeType: telegramFile.mimeType,
          fileSize: telegramFile.fileSize,
          checksum,
        });
      }
      await tx.insert(auditLogs).values({
        actorType: "internal", actorId: session.userId, clientId,
        entityType: "document", entityId: documentId, action: existing ? "update" : "create",
        after: {
          title, category, versionNo, originalName, byteSize: bytes.length, checksum,
          visibility: "internal", confidentiality, storage: "s3",
          telegramMirror: telegramDeduped ? "deduped" : "sent", telegramReferenceIndexed, antivirusScan: antivirus.status,
        },
      });
      return { documentId, versionId, versionNo, telegramReferenceIndexed };
    });
    return NextResponse.json({ ok: true, storage: "s3", telegramMirror: "sent", ...result });
  } catch (error) {
    try {
      await storage.client.send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: storageKey }));
    } catch {
      console.error("S3 cleanup failed after document database transaction error");
    }
    if (error instanceof Error && error.message === "DOCUMENT_NOT_FOUND") {
      return NextResponse.json({ error: "المستند غير موجود لهذا العميل" }, { status: 404 });
    }
    return NextResponse.json({ error: "تعذر تسجيل المستند. تم تنظيف نسخة S3 إن أمكن، ولم يُنشر الملف للعميل." }, { status: 500 });
  }
}
