import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientTaxObligations } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { createTaxObligation, updateTaxObligationStatus } from "../actions";

const types: Record<string,string> = { vat: "القيمة المضافة", corporate_income: "الدخل", payroll: "المرتبات", withholding: "الخصم والتحصيل", stamp: "الدمغة", other: "أخرى" };
const states: Record<string,string[]> = { pending:["in_progress","overdue","cancelled"], in_progress:["prepared","overdue","cancelled"], prepared:["submitted","overdue","cancelled"], submitted:["paid"], overdue:["in_progress","prepared","submitted","paid","cancelled"] };
const labels: Record<string,string> = { pending:"معلق", in_progress:"قيد التنفيذ", prepared:"مجهز", submitted:"تم التقديم", paid:"مسدد", overdue:"متأخر", cancelled:"ملغى" };

export default async function TaxObligationsPage({ searchParams }: { searchParams: Promise<{ created?: string; updated?: string; error?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("tax.obligations.manage")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const [clientsRows, rows] = await withTenantScope(db, { userType: "internal" }, async (tx) => Promise.all([
    tx.select({ id: clients.id, code: clients.code, name: clients.tradeName, legalName: clients.legalNameAr }).from(clients).where(eq(clients.status, "active")).orderBy(asc(clients.tradeName)).limit(500),
    tx.select({ id: clientTaxObligations.id, clientId: clientTaxObligations.clientId, code: clients.code, client: clients.tradeName, legalName: clients.legalNameAr, type: clientTaxObligations.obligationType, start: clientTaxObligations.periodStart, end: clientTaxObligations.periodEnd, due: clientTaxObligations.dueDate, status: clientTaxObligations.status, notes: clientTaxObligations.notes })
      .from(clientTaxObligations).innerJoin(clients, eq(clientTaxObligations.clientId, clients.id)).orderBy(desc(clientTaxObligations.dueDate)).limit(500),
  ]));
  const raw = await searchParams;
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl"><Link href="/tax" className="text-sm text-[var(--blue)]">← الإدارة الضريبية</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">الالتزامات والمواعيد الضريبية</h1>
    {raw.created ? <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تسجيل الالتزام.</p> : null}
    {raw.updated ? <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تحديث حالة الالتزام.</p> : null}
    {raw.error ? <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">راجع بيانات الالتزام والفترة.</p> : null}
    <form action={createTaxObligation} className="mt-6 grid gap-3 rounded-2xl border bg-white p-5 md:grid-cols-3">
      <label className="text-sm font-semibold">العميل<select name="clientId" required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{clientsRows.map((c)=><option key={c.id} value={c.id}>{c.code} — {c.name||c.legalName}</option>)}</select></label>
      <label className="text-sm font-semibold">نوع الالتزام<select name="obligationType" required className="mt-2 w-full rounded-xl border p-3"><option value="vat">القيمة المضافة</option><option value="corporate_income">ضريبة الدخل</option><option value="payroll">المرتبات</option><option value="withholding">الخصم والتحصيل</option><option value="stamp">الدمغة</option><option value="other">أخرى</option></select></label>
      <label className="text-sm font-semibold">تاريخ الاستحقاق<input name="dueDate" type="date" required className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold">بداية الفترة<input name="periodStart" type="date" required className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold">نهاية الفترة<input name="periodEnd" type="date" required className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold md:col-span-3">ملاحظات<textarea name="notes" maxLength={4000} className="mt-2 w-full rounded-xl border p-3"/></label>
      <div className="md:col-span-3"><button className="rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">تسجيل الالتزام</button></div>
    </form>
    <section className="mt-6 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 text-sm text-slate-600">{rows.length} التزام</div>{rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[950px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">العميل</th><th className="p-3">النوع</th><th className="p-3">الفترة</th><th className="p-3">الاستحقاق</th><th className="p-3">الحالة</th><th className="p-3">تحديث الحالة</th></tr></thead><tbody>{rows.map((r)=><tr key={r.id} className="border-t"><td className="p-3">{r.code} — {r.client||r.legalName}</td><td className="p-3">{types[r.type]||r.type}</td><td className="p-3">{r.start} إلى {r.end}</td><td className="p-3">{r.due}</td><td className="p-3">{labels[r.status]}</td><td className="p-3">{states[r.status]?.length ? <form action={updateTaxObligationStatus} className="flex gap-2"><input type="hidden" name="obligationId" value={r.id}/><select name="status" className="rounded-lg border p-2">{states[r.status].map((s)=><option key={s} value={s}>{labels[s]}</option>)}</select><button className="text-[var(--blue)]">حفظ</button></form> : "—"}</td></tr>)}</tbody></table></div> : <p className="p-8 text-center text-sm text-slate-500">لا توجد التزامات مسجلة.</p>}</section>
  </div></main>;
}
