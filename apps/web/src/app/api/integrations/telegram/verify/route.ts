import { NextResponse } from "next/server";
import { requirePermission } from "@platform/auth/permissions";
import { getInternalSession } from "@/lib/auth";
import { verifyTelegramChannel } from "@/lib/telegram";

export const runtime = "nodejs";

export async function GET() {
  const session = await getInternalSession();
  if (!session) return NextResponse.json({ error: "يجب تسجيل الدخول" }, { status: 401 });
  try { requirePermission(session, "settings.manage"); }
  catch { return NextResponse.json({ error: "غير مصرح" }, { status: 403 }); }
  try {
    const result = await verifyTelegramChannel();
    return NextResponse.json({ ok: true, integration: result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "TELEGRAM_CHECK_FAILED";
    const safeMessage = message.startsWith("TELEGRAM_API_ERROR:") ? "تعذر التواصل مع Telegram Bot API" : message;
    return NextResponse.json({ ok: false, error: safeMessage }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}