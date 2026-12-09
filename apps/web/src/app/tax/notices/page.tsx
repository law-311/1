import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientTaxNotices } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { createTaxNotice, updateTaxNoticeStatus } from "../actions";

const states: Record<string,string> = { open:"مفتوح", in_progress:"قيد المعالجة", responded:"تم الرد", closed:"مغلق" };

export default async function TaxNoticesPage({ searchParams }: { searchParams: Promise<{ created?: string; updated?: string; error?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("tax.notices.manage")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const [clientsRows, rows] = await withTenantScope(db, { userType: "internal" }, async (tx) => Promise.all([
    tx.select({ id: clients.id, code: clients.code, name: clients.tradeName, legalName: clients.legalNameAr }).from(clients).where(eq(clients.status, "active")).orderBy(asc(clients.tradeName)).limit(500),
    tx.select({ id: clientTaxNotices.id, code: clients.code, client: clients.tradeName, legalName: clients.legalNameAr, authority: clientTaxNotices.authority, type: clientTaxNotices.noticeType, ref: clientTaxNotices.referenceNo, issue: clientTaxNotices.issueDate, due: clientTaxNotices.dueDate, status: clientTaxNotices.status })
      .from(clientTaxNotices).innerJoin(clients, eq(clientTaxNotices.clientId, clients.id)).orderBy(desc(clientTaxNotices.issueDate)).limit(500),
  ]));
  const raw = await searchParams;
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl"><Link href="/tax" className="text-sm text-[var(--blue)]">← الإدارة الضريبية</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">الإخطارات والمكاتبات الضريبية</h1>
    {raw.created ? <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تسجيل الإخطار.</p> : null}
    {raw.updated ? <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تحديث حالة الإخطار.</p> : null}
    {raw.error ? <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">راجع بيانات الإخطار.</p> : null}
    <form action={createTaxNotice} className="mt-6 grid gap-3 rounded-2xl border bg-white p-5 md:grid-cols-3">
      <label className="text-sm font-semibold">العميل<select name="clientId" required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{clientsRows.map((c)=><option key={c.id} value={c.id}>{c.code} — {c.name||c.legalName}</option>)}</select></label>
      <label className="text-sm font-semibold">الجهة<input name="authority" required maxLength={180} placeholder="مصلحة الضرائب المصرية" className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold">نوع الإخطار<input name="noticeType" required maxLength={120} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold">رقم المرجع<input name="referenceNo" maxLength={120} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold">تاريخ الإخطار<input name="issueDate" type="date" required className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold">آخر موعد للرد<input name="dueDate" type="date" className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold md:col-span-3">ملاحظات الرد والمتابعة<textarea name="responseNotes" maxLength={4000} className="mt-2 w-full rounded-xl border p-3"/></label>
      <div className="md:col-span-3"><button className="rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">تسجيل الإخطار</button></div>
    </form>
    <section className="mt-6 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 text-sm text-slate-600">{rows.length} إخطار</div>{rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">العميل</th><th className="p-3">الجهة</th><th className="p-3">نوع الإخطار</th><th className="p-3">المرجع</th><th className="p-3">تاريخ الإخطار</th><th className="p-3">موعد الرد</th><th className="p-3">الحالة</th><th className="p-3">تحديث</th></tr></thead><tbody>{rows.map((r)=><tr key={r.id} className="border-t"><td className="p-3">{r.code} — {r.client||r.legalName}</td><td className="p-3">{r.authority}</td><td className="p-3">{r.type}</td><td className="p-3">{r.ref||"—"}</td><td className="p-3">{r.issue}</td><td className="p-3">{r.due||"—"}</td><td className="p-3">{states[r.status]}</td><td className="p-3">{r.status!=="closed"?<form action={updateTaxNoticeStatus} className="flex gap-2"><input type="hidden" name="noticeId" value={r.id}/><select name="status" className="rounded-lg border p-2 text-xs">{(r.status==="open"?["in_progress","responded","closed"]:r.status==="in_progress"?["responded","closed"]:["in_progress","closed"]).map((s)=><option key={s} value={s}>{states[s]}</option>)}</select><button className="text-[var(--blue)]">حفظ</button></form>:"—"}</td></tr>)}</tbody></table></div> : <p className="p-8 text-center text-sm text-slate-500">لا توجد إخطارات مسجلة.</p>}</section>
  </div></main>;
}
