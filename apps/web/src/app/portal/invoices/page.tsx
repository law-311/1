import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getClientSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clientUsers, clientInvoices } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const states: Record<string,string> = { issued:"صادرة", partially_paid:"مدفوعة جزئيًا", partially_credited:"مخفضة جزئيًا بإشعار دائن", credited:"مغطاة بإشعار دائن", settled:"مسواة", paid:"مسددة", overdue:"متأخرة" };
const money = (value: string | number) => { const [whole, fraction = ""] = String(value).split("."); return `${whole}.${fraction.padEnd(4,"0").slice(0,4)}`; };

export default async function PortalInvoicesPage() {
  const session = await getClientSession();
  if (!session) redirect("/portal/login?login=expired");
  if (!db) redirect("/portal/login");
  const [account] = await withTenantScope(db, { userType: "client", clientId: session.clientId }, (tx) =>
    tx.select({ mustChangePassword: clientUsers.mustChangePassword }).from(clientUsers).where(eq(clientUsers.id, session.userId)).limit(1));
  if (account?.mustChangePassword) redirect("/portal/change-password");
  const rows = await withTenantScope(db, { userType: "client", clientId: session.clientId }, (tx) =>
    tx.select({ id: clientInvoices.id, invoiceNo: clientInvoices.invoiceNo, issueDate: clientInvoices.issueDate,
      dueDate: clientInvoices.dueDate, currency: clientInvoices.currencyCode, total: clientInvoices.totalAmount,
      status: clientInvoices.status })
      .from(clientInvoices).where(eq(clientInvoices.clientId, session.clientId))
      .orderBy(desc(clientInvoices.issueDate)).limit(100));
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-5xl"><Link href="/portal" className="text-sm text-[var(--blue)]">← الصفحة الرئيسية</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">فواتير شركتك</h1><p className="mt-2 text-sm text-slate-500">الفواتير التي أصدرها المكتب ونشرها لحساب شركتك فقط.</p>
    {rows.length ? <div className="mt-6 overflow-hidden rounded-2xl border bg-white"><table className="w-full text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">الفاتورة</th><th className="p-3">التاريخ</th><th className="p-3">الاستحقاق</th><th className="p-3">القيمة</th><th className="p-3">الحالة</th><th className="p-3">التفاصيل</th></tr></thead><tbody>{rows.map((r)=><tr key={r.id} className="border-t"><td className="p-3 font-mono">{r.invoiceNo}</td><td className="p-3">{r.issueDate}</td><td className="p-3">{r.dueDate}</td><td className="p-3">{money(r.total)} {r.currency}</td><td className="p-3">{states[r.status]||r.status}</td><td className="p-3"><Link href={`/portal/invoices/${r.id}`} className="font-semibold text-[var(--blue)]">عرض ←</Link></td></tr>)}</tbody></table></div> : <p className="mt-6 rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">لا توجد فواتير منشورة لحساب شركتك.</p>}
  </div></main>;
}
