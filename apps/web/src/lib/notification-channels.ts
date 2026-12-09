/**
 * External notification channel adapters.
 *
 * The unified notification center (lib/notifications.ts) always records the
 * in-app row. Delivery to email or Telegram happens here and only when the
 * provider is configured in the environment:
 *
 * - Email: SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM.
 *   Sending requires an SMTP client in the deployment; until the provider
 *   library is added the email adapter reports `not_configured` even when
 *   the variables exist, and the notification remains as recorded intent.
 *   (Documented external dependency — see README.)
 * - Telegram: reuses the bot configuration in lib/telegram.ts
 *   (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID). A notification row with
 *   channel "telegram" is delivered as a plain-text message to the channel.
 *
 * Nothing here throws for missing configuration; delivery results are
 * returned as data so callers can log the outcome.
 */

import { getTelegramConfig } from "./telegram";

export type ChannelDelivery =
  | { delivered: true; channel: "telegram" }
  | { delivered: false; channel: "email" | "telegram" | "in_app"; reason: string };

export function emailChannelConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST && process.env.SMTP_PORT
    && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.SMTP_FROM,
  );
}

export function telegramChannelConfigured(): boolean {
  try {
    getTelegramConfig();
    return true;
  } catch {
    return false;
  }
}

export async function deliverNotification(input: {
  channel: "in_app" | "email" | "telegram";
  title: string;
  body?: string | null;
  link?: string | null;
}): Promise<ChannelDelivery> {
  if (input.channel === "in_app") {
    return { delivered: false, channel: "in_app", reason: "IN_APP_RECORDED" };
  }
  if (input.channel === "email") {
    if (!emailChannelConfigured()) {
      return { delivered: false, channel: "email", reason: "CHANNEL_NOT_CONFIGURED" };
    }
    return {
      delivered: false,
      channel: "email",
      reason: "EMAIL_PROVIDER_NOT_WIRED: SMTP variables exist but no SMTP client is bundled; notification kept as recorded intent.",
    };
  }
  // telegram
  if (!telegramChannelConfigured()) {
    return { delivered: false, channel: "telegram", reason: "CHANNEL_NOT_CONFIGURED" };
  }
  const { token, chatId } = getTelegramConfig();
  const text = [input.title, input.body ?? null, input.link ?? null]
    .filter(Boolean)
    .join("\n")
    .slice(0, 4000);
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      cache: "no-store",
      signal: AbortSignal.timeout(30000),
    });
    const data = await response.json() as { ok?: boolean };
    if (response.ok && data.ok) return { delivered: true, channel: "telegram" };
    return { delivered: false, channel: "telegram", reason: `TELEGRAM_DELIVERY_FAILED:${response.status}` };
  } catch {
    return { delivered: false, channel: "telegram", reason: "TELEGRAM_DELIVERY_FAILED:network" };
  }
}
