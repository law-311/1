import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clients, telegramInbox } from "@platform/db/schema";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { withTenantScope } from "@platform/db/tenant";
import { assignInboxClient, importInboxItem, rejectInboxItem } from "./actions";

export const dynamic = "force-dynamic";

const categoryOptions = [
  ["general", "عام"], ["legal", "قانوني"], ["accounting", "محاسبي"], ["tax", "ضريبي"],
  ["contracts", "عقود"], ["identity", "مستندات الشركة"], ["correspondence", "مراسلات"],
] as const;

const errors: Record<string, string> = {
  "not-ready": "العنصر غير جاهز للاستيراد (يلزم تعيين العميل أولًا).",
  download: "تعذر تنزيل الملف من Telegram. أعد المحاولة.",
  unsupported: "نوع الملف الوارد غير مدعوم (المسموح PDF وJPG وPNG وDOCX وXLSX وZIP وDOC وXLS).",
  storage: "تعذر حفظ الملف في المخزن الرئيسي. لم يتم إنشاء المستند.",
};

/**
 * Telegram incoming-file review queue. Files arrive through the channel
 * webhook into telegram_inbox; a reviewer assigns a client, then imports the
 * file into the document store or rejects it. Automated import never happens.
 */
export default async function TelegramInboxPage({ searchParams }: { searchParams: Promise<{ error?: string; assigned?: string; imported?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  requirePermission(session, "docs.view");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const query = await searchParams;
  const canManage = session.permissions.has("docs.upload");

  const items = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select().from(telegramInbox).orderBy(desc(telegramInbox.receivedAt)).limit(100));
  const clientRows = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select({ id: clients.id, code: clients.code, name: clients.legalNameAr })
      .from(clients).orderBy(desc(clients.createdAt)).limit(200));
  const pending = items.filter((i) => i.status === "pending_review");
  const done = items.filter((i) => i.status !== "pending_review");

  const selectClass = "mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm";
  return (
    <main className="min-h-screen px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <Link href="/settings/organization" className="text-sm text-[var(--blue)]">← الإعدادات</Link>
        <h1 className="mt-3 text-3xl font-bold text-[var(--navy)]">مراجعة وارد Telegram</h1>
        <p className="mt-2 text-sm text-slate-500">
          الملفات الواصلة إلى قناة Telegram تُحفظ هنا قيد المراجعة ({pending.length} قيد الانتظار)، ولا تُستورد تلقائيًا.
          عيّن العميل ثم استورد الملف إلى مستنداته أو ارفضه.
        </p>
        {query.error && errors[query.error] && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{errors[query.error]}</p>}
        {query.assigned && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">عُيّن العميل للعنصر.</p>}
        {query.imported && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">استُورد الملف كمستند داخلي.</p>}

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
          {pending.length === 0 ? (
            <p className="text-sm text-slate-500">لا توجد ملفات واردة قيد المراجعة حاليًا.</p>
          ) : (
            <div className="space-y-4">
              {pending.map((item) => (
                <article key={item.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="break-all font-bold text-[var(--navy)]">{item.fileName}</h2>
                      <p className="mt-1 text-xs text-slate-500">
                        {item.mimeType} · {(item.fileSize / 1024 / 1024).toFixed(2)} MB
                        {item.caption ? ` · ${item.caption}` : ""}
                        {item.receivedAt ? ` · ورد في ${item.receivedAt.toLocaleString("ar-EG")}` : ""}
                      </p>
                    </div>
                    <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">قيد المراجعة</span>
                  </div>
                  {canManage && (
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      <form action={assignInboxClient} className="flex items-end gap-2">
                        <input type="hidden" name="inboxId" value={item.id} />
                        <label className="block flex-1 text-xs font-semibold text-slate-600">العميل المسؤول
                          <select name="clientId" required defaultValue={item.clientId ?? ""} className={selectClass}>
                            <option value="" disabled>اختر العميل…</option>
                            {clientRows.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
                          </select>
                        </label>
                        <button className="shrink-0 rounded-xl border border-[var(--blue)] px-3 py-2.5 text-sm font-semibold text-[var(--blue)]">تعيين</button>
                      </form>
                      <form action={importInboxItem} className="flex items-end gap-2">
                        <input type="hidden" name="inboxId" value={item.id} />
                        <label className="block flex-1 text-xs font-semibold text-slate-600">عنوان المستند
                          <input name="title" maxLength={200} defaultValue={item.fileName.replace(/\.[^.]+$/, "")} className={selectClass} />
                        </label>
                        <label className="block w-36 text-xs font-semibold text-slate-600">التصنيف
                          <select name="category" className={selectClass}>
                            {categoryOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                          </select>
                        </label>
                        <button disabled={!item.clientId} className="shrink-0 rounded-xl bg-[var(--navy)] px-3 py-2.5 text-sm font-bold text-white disabled:opacity-40">
                          استيراد{!item.clientId ? " (عيّن العميل أولًا)" : ""}
                        </button>
                      </form>
                      <form action={rejectInboxItem}>
                        <input type="hidden" name="inboxId" value={item.id} />
                        <button className="rounded-xl border border-red-200 px-3 py-2 text-sm font-semibold text-red-700">رفض العنصر</button>
                      </form>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>

        {done.length > 0 && (
          <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="font-bold text-[var(--navy)]">تمت معالجتها</h2>
            <div className="mt-3 divide-y divide-slate-100">
              {done.slice(0, 20).map((item) => (
                <div key={item.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                  <span className="break-all">{item.fileName}</span>
                  <span className="text-xs text-slate-400">{item.status === "imported" ? "استُورد" : "رُفض"}{item.processedAt ? ` · ${item.processedAt.toLocaleString("ar-EG")}` : ""}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
