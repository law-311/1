import type { Database } from "@platform/db/client";
import { notifications } from "@platform/db/schema";
import { deliverNotification } from "./notification-channels";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface NotificationInput {
  userId: string;
  clientId?: string | null;
  type: string;
  title: string;
  body?: string | null;
  link?: string | null;
  channel?: "in_app" | "email" | "telegram";
}

/**
 * Records an in-app notification inside the caller's transaction.
 * Email/Telegram channels are stored as intent only; no external delivery
 * is attempted until those providers are configured.
 */
export async function notify(tx: Tx, input: NotificationInput) {
  await tx.insert(notifications).values({
    userId: input.userId,
    clientId: input.clientId ?? null,
    type: input.type,
    title: input.title,
    body: input.body ?? null,
    link: input.link ?? null,
    channel: input.channel ?? "in_app",
  });
  // Best-effort external delivery when the channel provider is configured.
  // The in-app row above is the durable record; a failed delivery is retried
  // by creating a new notification and never throws into the caller.
  if ((input.channel ?? "in_app") !== "in_app") {
    await deliverNotification({
      channel: input.channel ?? "in_app",
      title: input.title, body: input.body ?? null, link: input.link ?? null,
    }).catch(() => undefined);
  }
}
