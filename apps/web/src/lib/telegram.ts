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