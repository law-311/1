import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientInvoices } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { createInvoiceDraft } from "../actions";

const states: Record<string,string> = { draft:"مسودة", issued:"صادرة", partially_paid:"مدفوعة جزئيًا", partially_credited:"مخفضة جزئيًا", credited:"مغطاة بإشعار دائن", settled:"مسواة", paid:"مسددة", overdue:"متأخرة", cancelled:"ملغاة" };
const money = (value: string | number) => { const [whole, fraction = ""] = String(value).split("."); return `${whole}.${fraction.padEnd(4,"0").slice(0,4)}`; };

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("billing.invoices.view") && !session.permissions.has("billing.invoices.create")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const [clientsRows, rows] = await withTenantScope(db, { userType: "internal" }, async (tx) => Promise.all([
    tx.select({ id: clients.id, code: clients.code, name: clients.tradeName, legalName: clients.legalNameAr })
      .from(clients).where(eq(clients.status, "active")).orderBy(asc(clients.tradeName)).limit(500),
    session.permissions.has("billing.invoices.view") ? tx.select({
      id: clientInvoices.id, clientCode: clients.code, client: clients.tradeName, legalName: clients.legalNameAr,
      invoiceNo: clientInvoices.invoiceNo, issueDate: clientInvoices.issueDate, dueDate: clientInvoices.dueDate,
      currency: clientInvoices.currencyCode, total: clientInvoices.totalAmount, status: clientInvoices.status,
      visible: clientInvoices.clientVisible,
    }).from(clientInvoices).innerJoin(clients, eq(clientInvoices.clientId, clients.id))
      .orderBy(desc(clientInvoices.issueDate), desc(clientInvoices.createdAt)).limit(500) : Promise.resolve([]),
  ]));
  const raw = await searchParams;
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl"><Link href="/dashboard" className="text-sm text-[var(--blue)]">← لوحة التحكم</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">فواتير العملاء والتحصيل</h1>{session.permissions.has("acc.coa.manage")?<Link href="/accounting/mappings" className="mt-3 inline-block text-sm font-semibold text-[var(--blue)]">إعداد الربط المحاسبي للفواتير والتحصيل ←</Link>:null}
    {raw.error ? <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">تعذر حفظ الفاتورة أو الدفعة؛ راجع البيانات والحالة الحالية.</p> : null}
    {session.permissions.has("billing.invoices.create") ? <form action={createInvoiceDraft} className="mt-6 rounded-2xl border bg-white p-5">
      <h2 className="font-bold">إنشاء مسودة فاتورة</h2><div className="mt-4 grid gap-3 md:grid-cols-4">
        <label className="text-sm font-semibold md:col-span-2">العميل<select name="clientId" required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{clientsRows.map((c)=><option key={c.id} value={c.id}>{c.code} — {c.name||c.legalName}</option>)}</select></label>
        <label className="text-sm font-semibold">رقم الفاتورة<input name="invoiceNo" required maxLength={80} className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm font-semibold">العملة<input name="currencyCode" defaultValue="EGP" pattern="[A-Z]{3}" maxLength={3} required className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm font-semibold">تاريخ الإصدار<input name="issueDate" type="date" required className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm font-semibold">تاريخ الاستحقاق<input name="dueDate" type="date" required className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm font-semibold md:col-span-2">ملاحظات<textarea name="notes" maxLength={4000} className="mt-2 w-full rounded-xl border p-3"/></label>
      </div>
      <h3 className="mt-5 font-semibold">بنود الفاتورة</h3>
      <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[850px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-2">الوصف</th><th className="p-2">الكمية</th><th className="p-2">سعر الوحدة</th><th className="p-2">الضريبة %</th></tr></thead><tbody>{Array.from({length:8},(_,i)=><tr key={i} className="border-t"><td className="p-2"><input name="description" maxLength={500} placeholder={`البند ${i+1}`} className="w-full rounded-lg border p-2"/></td><td className="p-2"><input name="quantity" type="number" min="0" step="0.0001" className="w-full rounded-lg border p-2"/></td><td className="p-2"><input name="unitPrice" type="number" min="0" step="0.0001" className="w-full rounded-lg border p-2"/></td><td className="p-2"><input name="taxRate" type="number" min="0" max="100" step="0.0001" defaultValue="0" className="w-full rounded-lg border p-2"/></td></tr>)}</tbody></table></div>
      <p className="mt-3 text-xs leading-6 text-slate-500">تحسب المنصة قيمة البند والضريبة بدقة أربع منازل عشرية. إنشاء الفاتورة يحفظها كمسودة داخلية فقط؛ لا تظهر للعميل إلا بعد الاعتماد والإصدار.</p>
      <button className="mt-4 rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">حفظ مسودة الفاتورة</button>
    </form> : null}
    {session.permissions.has("billing.invoices.view") ? <section className="mt-6 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 text-sm text-slate-600">{rows.length} فاتورة</div>{rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">رقم الفاتورة</th><th className="p-3">العميل</th><th className="p-3">الإصدار</th><th className="p-3">الاستحقاق</th><th className="p-3">الإجمالي</th><th className="p-3">الحالة</th><th className="p-3">البوابة</th><th className="p-3">التفاصيل</th></tr></thead><tbody>{rows.map((r)=><tr key={r.id} className="border-t"><td className="p-3 font-mono">{r.invoiceNo}</td><td className="p-3">{r.clientCode} — {r.client||r.legalName}</td><td className="p-3">{r.issueDate}</td><td className="p-3">{r.dueDate}</td><td className="p-3 tabular-nums">{money(r.total)} {r.currency}</td><td className="p-3">{states[r.status]}</td><td className="p-3">{r.visible?"منشورة":"داخلية"}</td><td className="p-3"><Link href={`/billing/invoices/${r.id}`} className="font-semibold text-[var(--blue)]">فتح ←</Link></td></tr>)}</tbody></table></div> : <p className="p-8 text-center text-sm text-slate-500">لا توجد فواتير مسجلة.</p>}</section> : null}
  </div></main>;
}
