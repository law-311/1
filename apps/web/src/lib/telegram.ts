import { createHash } from "node:crypto";

const TELEGRAM_API = "https://api.telegram.org";

export function getTelegramConfig() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) throw new Error("TELEGRAM_NOT_CONFIGURED");
  if (!/^-?\d+$/.test(chatId)) throw new Error("TELEGRAM_CHAT_ID_INVALID");
  return { token, chatId };
}

export async function telegramCall<T>(method: string, payload?: Record<string, unknown>): Promise<T> {
  const { token } = getTelegramConfig();
  const response = await fetch(`${TELEGRAM_API}/bot${token}/${method}`, {
    method: payload ? "POST" : "GET",
    headers: payload ? { "content-type": "application/json" } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json() as { ok?: boolean; result?: T; description?: string };
  if (!response.ok || !data.ok) throw new Error(`TELEGRAM_API_ERROR:${method}:${response.status}:${data.description || "unknown"}`);
  return data.result as T;
}

export async function verifyTelegramChannel() {
  const { chatId } = getTelegramConfig();
  const me = await telegramCall<{ id: number; username?: string; first_name: string }>("getMe");
  const chat = await telegramCall<{ id: number; title?: string; type: string }>("getChat", { chat_id: chatId });
  const member = await telegramCall<{ status: string; can_post_messages?: boolean }>("getChatMember", { chat_id: chatId, user_id: me.id });
  if (chat.type !== "channel") throw new Error("TELEGRAM_TARGET_IS_NOT_CHANNEL");
  if (member.status !== "administrator" && member.status !== "creator") throw new Error("TELEGRAM_BOT_NOT_CHANNEL_ADMIN");
  if (member.status === "administrator" && member.can_post_messages === false) throw new Error("TELEGRAM_BOT_CANNOT_POST");
  return { botUsername: me.username ?? null, botName: me.first_name, channelTitle: chat.title ?? null, channelType: chat.type, botStatus: member.status };
}

export async function configureTelegramWebhook(webhookUrl: string) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
    throw new Error("TELEGRAM_WEBHOOK_SECRET_INVALID");
  }
  const url = new URL(webhookUrl);
  if (url.protocol !== "https:") throw new Error("TELEGRAM_WEBHOOK_HTTPS_REQUIRED");
  return telegramCall<boolean>("setWebhook", {
    url: url.toString(),
    secret_token: secret,
    allowed_updates: ["channel_post"],
    drop_pending_updates: false,
  });
}

export function telegramWebhookSecretMatches(value: string | null) {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected || !value) return false;
  const a = createHash("sha256").update(value).digest();
  const b = createHash("sha256").update(expected).digest();
  return a.length === b.length && a.equals(b);
}

export type TelegramStoredFile = {
  messageId: number;
  fileId: string;
  fileUniqueId: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
};

export async function telegramSendDocument(input: {
  bytes: Buffer;
  fileName: string;
  mimeType: string;
  caption: string;
}): Promise<TelegramStoredFile> {
  const { token, chatId } = getTelegramConfig();
  const body = new FormData();
  body.set("chat_id", chatId);
  body.set("caption", input.caption.slice(0, 900));
  body.set("document", new Blob([new Uint8Array(input.bytes)], { type: input.mimeType }), input.fileName);
  const response = await fetch(`${TELEGRAM_API}/bot${token}/sendDocument`, {
    method: "POST",
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(55000),
  });
  const data = await response.json() as {
    ok?: boolean;
    result?: {
      message_id?: number;
      document?: { file_id?: string; file_unique_id?: string; file_name?: string; mime_type?: string; file_size?: number };
    };
    description?: string;
  };
  const file = data.result?.document;
  if (!response.ok || !data.ok || !Number.isSafeInteger(data.result?.message_id)
    || !file?.file_id || !file.file_unique_id || !Number.isSafeInteger(file.file_size)) {
    throw new Error(`TELEGRAM_SEND_FAILED:${response.status}:${data.description || "invalid response"}`);
  }
  return {
    messageId: data.result!.message_id!,
    fileId: file.file_id,
    fileUniqueId: file.file_unique_id,
    fileName: file.file_name || input.fileName,
    mimeType: file.mime_type || input.mimeType,
    fileSize: file.file_size!,
  };
}

/**
 * Deletes a stored Telegram message. Used when a document is archived/deleted
 * in the platform. Returns true only when Telegram confirmed the deletion
 * (message deleted or already gone); callers must not claim deletion on false.
 */
/**
 * Whether a MIME type can be rendered inline in the browser (PDF / images).
 * Used to decide ?preview=1 inline delivery vs attachment download.
 * ZIP / Office files stay as attachments (the portal does not render them).
 */
export function canPreviewInline(mimeType: string): boolean {
  return ["application/pdf", "image/jpeg", "image/png"].includes(mimeType.toLowerCase());
}

export async function telegramDeleteMessage(input: { chatId: string; messageId: number }): Promise<boolean> {
  const { token } = getTelegramConfig();
  try {
    const data = await telegramCall<boolean>("deleteMessage", {
      chat_id: input.chatId,
      message_id: input.messageId,
    });
    return data === true;
  } catch (error) {
    // A message that no longer exists counts as deleted for sync purposes.
    if (error instanceof Error && /message to delete not found|message can't be deleted/i.test(error.message)) {
      return true;
    }
    return false;
  }
}

export async function telegramDownloadFile(fileId: string): Promise<Buffer> {
  const { token } = getTelegramConfig();
  const file = await telegramCall<{ file_path?: string }>("getFile", { file_id: fileId });
  if (!file.file_path || file.file_path.startsWith("/") || file.file_path.includes("..")) {
    throw new Error("TELEGRAM_FILE_PATH_INVALID");
  }
  const response = await fetch(`${TELEGRAM_API}/file/bot${token}/${file.file_path}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`TELEGRAM_FILE_DOWNLOAD_FAILED:${response.status}`);
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > 20 * 1024 * 1024) throw new Error("TELEGRAM_FILE_TOO_LARGE");
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 20 * 1024 * 1024) throw new Error("TELEGRAM_FILE_TOO_LARGE");
  return bytes;
}
