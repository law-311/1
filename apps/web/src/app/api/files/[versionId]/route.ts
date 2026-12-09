import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { auditLogs, clientUsers, documentVersions, documents, telegramFileRefs } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getClientSession, getInternalSession } from "@/lib/auth";
import { getObjectStorage, SIGNED_DOWNLOAD_SECONDS } from "@/lib/document-storage";
import { canPreviewInline, telegramDownloadFile } from "@/lib/telegram";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ versionId: string }> }) {
  const { versionId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(versionId)) {
    return new Response("Not found", { status: 404 });
  }
  if (!db) return NextResponse.json({ error: "الخدمة غير متاحة" }, { status: 503 });
  const internal = await getInternalSession();
  const portal = internal ? null : await getClientSession();
  if (!internal && !portal) return NextResponse.json({ error: "يجب تسجيل الدخول" }, { status: 401 });

  if (portal) {
    const [account] = await withTenantScope(db, { userType: "client", clientId: portal.clientId }, (tx) => tx.select({ mustChangePassword: clientUsers.mustChangePassword }).from(clientUsers).where(eq(clientUsers.id, portal.userId)).limit(1));
    if (account?.mustChangePassword) return NextResponse.json({ error: "يجب تغيير كلمة المرور أولًا" }, { status: 403 });
  }

  const lookup = async (scope: { userType: "internal" } | { userType: "client"; clientId: string }) =>
    withTenantScope(db!, scope, (tx) => tx.select({
      versionId: documentVersions.id, storageKey: documentVersions.storageKey,
      originalName: documentVersions.originalName, mimeType: documentVersions.mimeType,
      documentId: documents.id, clientId: documents.clientId, title: documents.title,
      visibility: documents.visibility, confidentiality: documents.confidentiality,
      currentVersionId: documents.currentVersionId,
    }).from(documentVersions).innerJoin(documents, eq(documentVersions.documentId, documents.id))
      .where(and(eq(documentVersions.id, versionId), isNull(documents.deletedAt))).limit(1));
  const rows = internal
    ? await lookup({ userType: "internal" })
    : await lookup({ userType: "client", clientId: portal!.clientId });
  const record = rows[0];
  if (!record) return new Response("Not found", { status: 404 });

  if (internal) {
    try { requirePermission(internal, "docs.view"); }
    catch { return NextResponse.json({ error: "غير مصرح" }, { status: 403 }); }
    if (record.confidentiality === "restricted" && !internal.permissions.has("docs.download_restricted")) {
      return NextResponse.json({ error: "هذا المستند مقيد ولا تملك صلاحية تنزيله" }, { status: 403 });
    }
  } else {
    if (record.clientId !== portal!.clientId || record.visibility !== "client"
      || record.confidentiality !== "normal" || record.currentVersionId !== versionId) {
      return new Response("Not found", { status: 404 });
    }
  }

  const preview = new URL(request.url).searchParams.get("preview") === "1" && canPreviewInline(record.mimeType);
  try {
    const storage = getObjectStorage();
    const safeName = record.originalName.replace(/[\\r\\n"]/g, "_");
    const encodedName = encodeURIComponent(safeName).replace(/['()*!]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
    const disposition = preview
      ? `inline; filename*=UTF-8''${encodedName}`
      : `attachment; filename="document"; filename*=UTF-8''${encodedName}`;
    const url = await getSignedUrl(storage.client, new GetObjectCommand({
      Bucket: storage.bucket, Key: record.storageKey,
      ResponseContentType: record.mimeType,
      ResponseContentDisposition: disposition,
      ResponseCacheControl: "private, no-store",
    }), { expiresIn: SIGNED_DOWNLOAD_SECONDS });
    await db.insert(auditLogs).values({
      actorType: internal ? "internal" : "client",
      actorId: internal?.userId ?? portal!.userId,
      clientId: record.clientId,
      entityType: "document", entityId: record.documentId, action: "download",
      after: { versionId, actorType: internal ? "internal" : "client" },
    });
    const response = NextResponse.redirect(url, { status: 302 });
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch {
    // Fallback: serve the mirrored copy from Telegram when the primary
    // object store is unavailable. The bot token never leaves the server.
    try {
      const [ref] = await withTenantScope(db!, internal ? { userType: "internal" } : { userType: "client", clientId: portal!.clientId }, (tx) =>
        tx.select({ fileId: telegramFileRefs.fileId }).from(telegramFileRefs)
          .where(eq(telegramFileRefs.documentVersionId, versionId)).limit(1));
      if (!ref) return NextResponse.json({ error: "تعذر إنشاء رابط تنزيل آمن" }, { status: 503 });
      const bytes = await telegramDownloadFile(ref.fileId);
      await db!.insert(auditLogs).values({
        actorType: internal ? "internal" : "client",
        actorId: internal?.userId ?? portal!.userId,
        clientId: record.clientId,
        entityType: "document", entityId: record.documentId, action: "download",
        after: { versionId, actorType: internal ? "internal" : "client", source: "telegram_fallback" },
      });
      const safeName = record.originalName.replace(/[\\r\\n"]/g, "_");
      const encodedName = encodeURIComponent(safeName).replace(/['()*!]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
      return new Response(bytes, {
        headers: {
          "Content-Type": record.mimeType,
          "Content-Disposition": preview
            ? `inline; filename*=UTF-8''${encodedName}`
            : `attachment; filename="document"; filename*=UTF-8''${encodedName}`,
          "Cache-Control": "no-store",
        },
      });
    } catch {
      return NextResponse.json({ error: "تعذر إنشاء رابط تنزيل آمن" }, { status: 503 });
    }
  }
}
