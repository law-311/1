"use client";

import { useState } from "react";

type TelegramResult = {
  ok?: boolean;
  error?: string;
  integration?: {
    botUsername?: string;
    botName?: string;
    channelTitle?: string;
    channelType?: string;
    botStatus?: string;
  };
  webhook?: string;
};

export function TelegramIntegrationPanel() {
  const [loading, setLoading] = useState<"verify" | "setup" | null>(null);
  const [message, setMessage] = useState<string>("");
  const [details, setDetails] = useState<TelegramResult["integration"] | null>(null);

  async function run(action: "verify" | "setup") {
    setLoading(action);
    setMessage("");
    try {
      const response = await fetch(
        action === "verify"
          ? "/api/integrations/telegram/verify"
          : "/api/integrations/telegram/webhook/setup",
        { method: action === "verify" ? "GET" : "POST", cache: "no-store" },
      );
      const result = (await response.json()) as TelegramResult;
      if (!response.ok || !result.ok) {
        throw new Error(result.error || "تعذر إتمام العملية.");
      }
      if (action === "verify") {
        setDetails(result.integration ?? null);
        setMessage("تم التحقق من اتصال البوت والقناة وصلاحية الإدارة.");
      } else {
        setMessage("تم تسجيل عنوان Webhook لدى Telegram. لكن استقبال الملفات وتسجيلها في قاعدة البيانات لن يكتمل قبل تطبيق ترحيل 0010 واختبار صندوق المراجعة.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "حدث خطأ غير متوقع.");
    } finally {
      setLoading(null);
    }
  }

  return (
    <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-xl font-bold text-[var(--navy)]">تكامل Telegram للمستندات</h2>
      <p className="mt-2 text-sm leading-7 text-slate-600">
        تحقق من البوت والقناة، وسجّل عنوان Webhook بعد تجهيز قاعدة البيانات بترحيل Telegram واختبار مسار الاستقبال.
        لا يؤدي هذا الإعداد إلى نقل ملفات التخزين الحالية أو إيقاف S3.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => run("verify")}
          disabled={loading !== null}
          className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-bold text-[var(--navy)] disabled:opacity-50"
        >
          {loading === "verify" ? "جارٍ التحقق..." : "التحقق من اتصال Telegram"}
        </button>
        <button
          type="button"
          onClick={() => run("setup")}
          disabled={loading !== null}
          className="rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-bold text-white disabled:opacity-50"
        >
          {loading === "setup" ? "جارٍ التفعيل..." : "تفعيل استقبال الملفات (Webhook)"}
        </button>
      </div>
      {message && (
        <p role="status" aria-live="polite" className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
          {message}
        </p>
      )}
      {details && (
        <dl className="mt-4 grid gap-3 rounded-xl border border-slate-200 p-4 text-sm sm:grid-cols-2">
          <div><dt className="text-slate-500">اسم البوت</dt><dd className="mt-1 font-semibold" dir="ltr">{details.botUsername ?? details.botName ?? "—"}</dd></div>
          <div><dt className="text-slate-500">القناة</dt><dd className="mt-1 font-semibold">{details.channelTitle ?? "—"}</dd></div>
          <div><dt className="text-slate-500">نوع القناة</dt><dd className="mt-1 font-semibold">{details.channelType ?? "—"}</dd></div>
          <div><dt className="text-slate-500">صلاحية البوت</dt><dd className="mt-1 font-semibold">{details.botStatus ?? "—"}</dd></div>
        </dl>
      )}
      <p className="mt-4 text-xs leading-6 text-amber-700">
        ملاحظة: تسجيل Webhook وحده لا يثبت اكتمال الاستقبال. يلزم تطبيق ترحيل 0010 أولًا؛ وبعد ذلك تُحفظ الملفات الواردة في صندوق مراجعة داخلي ولا تُنشر تلقائيًا للعملاء.
      </p>
    </section>
  );
}
