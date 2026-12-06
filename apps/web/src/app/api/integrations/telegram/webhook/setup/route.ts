import { NextResponse } from "next/server";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { configureTelegramWebhook } from "@/lib/telegram";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const session = await getInternalSession();
  if (!session) return NextResponse.json({ error: "يجب تسجيل الدخول" }, { status: 401 });
  try { requirePermission(session, "settings.manage"); }
  catch { return NextResponse.json({ error: "غير مصرح" }, { status: 403 }); }

  try {
    const origin = new URL(request.url).origin;
    const ok = await configureTelegramWebhook(`${origin}/api/integrations/telegram/webhook`);
    return NextResponse.json({ ok, webhook: "configured" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "TELEGRAM_WEBHOOK_SETUP_FAILED";
    const safeMessage = message.startsWith("TELEGRAM_API_ERROR:")
      ? "تعذر تسجيل Webhook لدى Telegram"
      : message;
    return NextResponse.json({ ok: false, error: safeMessage }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
