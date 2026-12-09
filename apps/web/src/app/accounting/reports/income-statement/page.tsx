import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientFiscalYears, clientChartAccounts, clientJournalEntries, clientJournalLines } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const units = (value: string | number) => { const [whole, fraction = ""] = String(value).split("."); return BigInt(whole || "0") * 10000n + BigInt(fraction.padEnd(4, "0").slice(0, 4)); };
const money = (value: bigint) => `${value < 0n ? "-" : ""}${(value < 0n ? -value : value) / 10000n}.${String((value < 0n ? -value : value) % 10000n).padStart(4, "0")}`;

export default async function IncomeStatementPage({ searchParams }: { searchParams: Promise<{ clientId?: string; fiscalYearId?: string; currencyCode?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("acc.reports.view")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const raw = await searchParams;
  const filters = {
    clientId: raw.clientId && uuidPattern.test(raw.clientId) ? raw.clientId : undefined,
    fiscalYearId: raw.fiscalYearId && uuidPattern.test(raw.fiscalYearId) ? raw.fiscalYearId : undefined,
    currencyCode: raw.currencyCode && /^[A-Za-z]{3}$/.test(raw.currencyCode) ? raw.currencyCode.toUpperCase() : "EGP",
  };
  const options = await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const clientRows = await tx.select({ id: clients.id, code: clients.code, name: clients.tradeName, legalName: clients.legalNameAr })
      .from(clients).where(eq(clients.status, "active")).orderBy(asc(clients.tradeName));
    const years = filters.clientId ? await tx.select({ id: clientFiscalYears.id, code: clientFiscalYears.code, name: clientFiscalYears.name })
      .from(clientFiscalYears).where(eq(clientFiscalYears.clientId, filters.clientId)).orderBy(asc(clientFiscalYears.startDate)) : [];
    return { clientRows, years };
  });
  const rows = filters.clientId && filters.fiscalYearId ? await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const accounts = await tx.select({
      id: clientChartAccounts.id, code: clientChartAccounts.accountCode, name: clientChartAccounts.nameAr,
      type: clientChartAccounts.accountType,
    }).from(clientChartAccounts).where(and(
      eq(clientChartAccounts.clientId, filters.clientId!), eq(clientChartAccounts.isPostable, true),
    )).orderBy(asc(clientChartAccounts.accountCode));
    const movements = await tx.select({
      accountId: clientJournalLines.accountId, debit: clientJournalLines.debit, credit: clientJournalLines.credit,
    }).from(clientJournalLines).innerJoin(clientJournalEntries, eq(clientJournalLines.entryId, clientJournalEntries.id))
      .where(and(
        eq(clientJournalLines.clientId, filters.clientId!),
        eq(clientJournalEntries.fiscalYearId, filters.fiscalYearId!),
        eq(clientJournalEntries.status, "posted"),
        eq(clientJournalEntries.currencyCode, filters.currencyCode),
      ));
    const totals = new Map<string, { debit: bigint; credit: bigint }>();
    for (const movement of movements) {
      const current = totals.get(movement.accountId) ?? { debit: 0n, credit: 0n };
      current.debit += units(movement.debit);
      current.credit += units(movement.credit);
      totals.set(movement.accountId, current);
    }
    return accounts.map((account) => {
      const total = totals.get(account.id) ?? { debit: 0n, credit: 0n };
      const amount = account.type === "revenue" ? total.credit - total.debit : total.debit - total.credit;
      return { ...account, amount };
    }).filter((account) => (account.type === "revenue" || account.type === "expense" || account.type === "cost") && account.amount !== 0n);
  }) : [];
  const revenue = rows.filter((row) => row.type === "revenue").reduce((sum, row) => sum + row.amount, 0n);
  const expenses = rows.filter((row) => row.type === "expense" || row.type === "cost").reduce((sum, row) => sum + row.amount, 0n);
  const net = revenue - expenses;
  const groups = [
    { key: "revenue", title: "الإيرادات", rows: rows.filter((row) => row.type === "revenue"), total: revenue },
    { key: "expenses", title: "المصروفات والتكاليف", rows: rows.filter((row) => row.type === "expense" || row.type === "cost"), total: expenses },
  ];
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">قائمة الدخل</h1><p className="mt-2 text-sm text-slate-500">إيرادات ومصروفات وتكاليف السنة المالية من القيود المرحلة فقط، مع فصل كل عملة عن الأخرى.</p></header>
    <form method="get" className="mt-6 grid gap-3 rounded-2xl border bg-white p-4 md:grid-cols-4">
      <label className="text-sm font-semibold">العميل<select name="clientId" defaultValue={filters.clientId ?? ""} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{options.clientRows.map((client)=><option key={client.id} value={client.id}>{client.code} — {client.name || client.legalName}</option>)}</select></label>
      <label className="text-sm font-semibold">السنة المالية<select name="fiscalYearId" defaultValue={filters.fiscalYearId ?? ""} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر السنة</option>{options.years.map((year)=><option key={year.id} value={year.id}>{year.code} — {year.name}</option>)}</select></label>
      <label className="text-sm font-semibold">العملة<input name="currencyCode" required minLength={3} maxLength={3} pattern="[A-Za-z]{3}" defaultValue={filters.currencyCode} className="mt-2 w-full rounded-xl border p-3"/></label>
      <div className="flex items-end"><button className="w-full rounded-xl bg-[var(--navy)] p-3 font-bold text-white">عرض قائمة الدخل</button></div>
    </form>
    {filters.clientId && filters.fiscalYearId ? <div className="mt-4 flex flex-wrap gap-2 text-left"><a className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]" href={"/api/accounting/reports/export?report=income-statement&clientId="+filters.clientId+"&fiscalYearId="+filters.fiscalYearId+"&currencyCode="+filters.currencyCode}>تصدير CSV</a><a className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]" href={"/api/accounting/reports/export?report=income-statement&clientId="+filters.clientId+"&fiscalYearId="+filters.fiscalYearId+"&currencyCode="+filters.currencyCode + "&format=excel"}>تصدير Excel</a><a className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]" href={"/api/accounting/reports/export?report=income-statement&clientId="+filters.clientId+"&fiscalYearId="+filters.fiscalYearId+"&currencyCode="+filters.currencyCode + "&format=pdf"}>تصدير PDF</a></div> : null}
    {filters.clientId && filters.fiscalYearId ? <section className="mt-6 space-y-4">
      {groups.map((group)=><div key={group.key} className="overflow-hidden rounded-2xl border bg-white">
        <div className="flex items-center justify-between border-b bg-slate-50 p-4 font-bold"><span>{group.title}</span><span className="tabular-nums">{money(group.total)} {filters.currencyCode}</span></div>
        {group.rows.length===0?<p className="p-5 text-sm text-slate-500">لا توجد حركات مرحلة في هذا البند.</p>:<div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead><tr><th className="p-3">كود الحساب</th><th className="p-3">الحساب</th><th className="p-3">القيمة</th></tr></thead><tbody>{group.rows.map(row=><tr key={row.id} className="border-t"><td className="p-3 font-mono">{row.code}</td><td className="p-3">{row.name}</td><td className="p-3 tabular-nums">{money(row.amount)}</td></tr>)}</tbody></table></div>}
      </div>)}
      <div className="flex items-center justify-between rounded-2xl border bg-white p-5"><div><p className="text-sm text-slate-500">صافي نتيجة النشاط للفترة</p><p className="mt-1 text-xs text-slate-400">الإيرادات ناقص المصروفات والتكاليف</p></div><strong className={net >= 0n ? "text-xl text-emerald-700" : "text-xl text-rose-700"}>{money(net)} {filters.currencyCode}</strong></div>
      <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">هذا التقرير يعرض حركة السنة المالية الحالية فقط، ولا يمثل قائمة مالية معتمدة أو قائمة مركز مالي؛ إذ لم تُبنَ بعد آلية الأرصدة الافتتاحية والإقفال السنوي والتسويات المعتمدة.</p>
    </section> : <p className="mt-6 rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">اختر العميل والسنة المالية لعرض قائمة الدخل.</p>}
  </div></main>;
}
