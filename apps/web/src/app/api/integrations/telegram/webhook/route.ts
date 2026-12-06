import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@platform/db/client";
import { telegramInbox } from "@platform/db/schema";
import { getTelegramConfig, telegramWebhookSecretMatches } from "@/lib/telegram";

export const runtime = "nodejs";
export const maxDuration = 15;

type TelegramDocument = {
  file_id?: string;
  file_unique_id?: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
};

type TelegramChannelPost = {
  message_id?: number;
  date?: number;
  chat?: { id?: number | string; type?: string; title?: string };
  document?: TelegramDocument;
  caption?: string;
};

export async function POST(request: Request) {
  if (!telegramWebhookSecretMatches(request.headers.get("x-telegram-bot-api-secret-token"))) {
    return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
  }
  if (!db) return NextResponse.json({ error: "الخدمة غير متاحة" }, { status: 503 });

  const length = Number(request.headers.get("content-length") || 0);
  if (length > 1024 * 1024) return NextResponse.json({ error: "الطلب أكبر من المسموح" }, { status: 413 });

  let update: { channel_post?: TelegramChannelPost };
  try {
    update = await request.json() as { channel_post?: TelegramChannelPost };
  } catch {
    return NextResponse.json({ error: "JSON غير صالح" }, { status: 400 });
  }

  const post = update.channel_post;
  const document = post?.document;
  if (!post || !document) return NextResponse.json({ ok: true, ignored: true });

  let chatId: string;
  try { chatId = getTelegramConfig().chatId; }
  catch { return NextResponse.json({ error: "التكامل غير مهيأ" }, { status: 503 }); }

  const receivedChatId = String(post.chat?.id ?? "");
  if (receivedChatId !== chatId || post.chat?.type !== "channel") {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const messageId = post.message_id;
  const fileId = document.file_id;
  const fileUniqueId = document.file_unique_id;
  const fileSize = document.file_size;
  if (!Number.isSafeInteger(messageId) || !fileId || !fileUniqueId
    || !Number.isSafeInteger(fileSize) || (fileSize ?? 0) < 1) {
    return NextResponse.json({ error: "بيانات المستند غير مكتملة" }, { status: 400 });
  }

  const fileName = (document.file_name || "telegram-document").replace(/[\\\\/\\x00-\\x1f\\x7f]/g, "_").slice(0, 180);
  const mimeType = (document.mime_type || "application/octet-stream").slice(0, 160);
  try {
    await db.insert(telegramInbox).values({
      chatId,
      messageId: messageId!,
      fileId,
      fileUniqueId,
      fileName,
      mimeType,
      fileSize: fileSize!,
      caption: post.caption?.slice(0, 4000) ?? null,
      messageDate: post.date ? new Date(post.date * 1000) : null,
      rawUpdate: update,
    }).onConflictDoNothing();
    return NextResponse.json({ ok: true, accepted: true });
  } catch {
    return NextResponse.json({ error: "تعذر تسجيل بيانات الملف" }, { status: 503 });
  }
}
