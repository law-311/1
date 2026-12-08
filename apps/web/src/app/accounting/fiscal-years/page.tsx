import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientFiscalYears, clientChartAccounts } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { closeFiscalYear } from "../actions";

export default async function FiscalYearsPage() {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("acc.entries.view") && !session.permissions.has("acc.periods.close") && !session.permissions.has("acc.fiscal_years.manage")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const [rows, closingAccounts] = await Promise.all([withTenantScope(db, { userType: "internal" }, (tx) => tx.select({
    id: clientFiscalYears.id, clientId: clients.id, clientCode: clients.code,
    clientName: clients.tradeName, legalName: clients.legalNameAr, code: clientFiscalYears.code,
    name: clientFiscalYears.name, startDate: clientFiscalYears.startDate, endDate: clientFiscalYears.endDate,
    status: clientFiscalYears.status, isCurrent: clientFiscalYears.isCurrent,
  }).from(clientFiscalYears).innerJoin(clients, eq(clientFiscalYears.clientId, clients.id))
    .orderBy(desc(clientFiscalYears.startDate), asc(clients.tradeName)).limit(500)),
    withTenantScope(db, { userType: "internal" }, (tx) => tx.select({
      id: clientChartAccounts.id, clientId: clientChartAccounts.clientId,
      code: clientChartAccounts.accountCode, name: clientChartAccounts.nameAr,
    }).from(clientChartAccounts).where(and(
      eq(clientChartAccounts.accountType, "equity"), eq(clientChartAccounts.isActive, true),
      eq(clientChartAccounts.isPostable, true),
    )).orderBy(asc(clientChartAccounts.accountCode)).limit(2000)),
  ]);
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl"><Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link><header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">السنوات المالية</h1><p className="mt-2 text-sm text-slate-500">الفترات المالية المسجلة لكل شركة عميلة.</p>{session.permissions.has("acc.fiscal_years.manage")&&<Link href="/accounting/fiscal-years/new" className="mt-4 inline-block rounded-xl bg-[var(--navy)] px-4 py-2 text-sm font-bold text-white">إضافة سنة مالية</Link>}</header>
    <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b border-slate-100 p-4 text-sm text-slate-600">{rows.length} سنة مالية</div>{rows.length===0?<p className="p-10 text-center text-sm text-slate-500">لا توجد سنوات مالية مسجلة. لم يتم إنشاء بيانات تلقائيًا.</p>:<div className="overflow-x-auto"><table className="w-full min-w-[760px] text-right text-sm"><thead className="bg-slate-50 text-slate-600"><tr><th className="p-4">العميل</th><th className="p-4">رمز السنة</th><th className="p-4">اسم السنة</th><th className="p-4">من</th><th className="p-4">إلى</th><th className="p-4">الحالة</th><th className="p-4">السنة الحالية</th><th className="p-4">إجراء</th></tr></thead><tbody>{rows.map((r)=><tr key={r.id} className="border-t border-slate-100"><td className="p-4">{r.clientCode} — {r.clientName||r.legalName}</td><td className="p-4 font-mono">{r.code}</td><td className="p-4">{r.name}</td><td className="p-4">{r.startDate}</td><td className="p-4">{r.endDate}</td><td className="p-4">{r.status==="open"?"مفتوحة":"مغلقة"}</td><td className="p-4">{r.isCurrent?"نعم":"—"}</td><td className="p-4">{r.status==="open"&&session.permissions.has("acc.periods.close")?<form action={closeFiscalYear} className="flex min-w-64 items-center gap-2"><input type="hidden" name="yearId" value={r.id}/><select name="closingAccountId" required className="min-w-0 flex-1 rounded-lg border p-2 text-xs"><option value="">حساب نتيجة النشاط</option>{closingAccounts.filter((account)=>account.clientId===r.clientId).map((account)=><option key={account.id} value={account.id}>{account.code} — {account.name}</option>)}</select><button disabled={!closingAccounts.some((account)=>account.clientId===r.clientId)} className="text-sm font-semibold text-red-700 disabled:text-slate-400">إقفال</button></form>:"—"}</td></tr>)}</tbody></table></div>}</section>
  </div></main>;
}
