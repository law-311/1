import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientFiscalYears, clientChartAccounts, clientJournalEntries, clientJournalLines, clientOpeningBalances } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const units = (value: string | number) => {
  const [whole, fraction = ""] = String(value).split(".");
  return BigInt(whole || "0") * 10000n + BigInt(fraction.padEnd(4, "0").slice(0, 4));
};
const money = (value: bigint) => `${value / 10000n}.${String(value % 10000n).padStart(4, "0")}`;

export default async function TrialBalancePage({ searchParams }: { searchParams: Promise<{ clientId?: string; fiscalYearId?: string; currencyCode?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("acc.entries.view")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const rawFilters = await searchParams;
  const filters = { clientId: rawFilters.clientId && uuidPattern.test(rawFilters.clientId) ? rawFilters.clientId : undefined, fiscalYearId: rawFilters.fiscalYearId && uuidPattern.test(rawFilters.fiscalYearId) ? rawFilters.fiscalYearId : undefined, currencyCode: rawFilters.currencyCode && /^[A-Za-z]{3}$/.test(rawFilters.currencyCode) ? rawFilters.currencyCode.toUpperCase() : "EGP" };
  const options = await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const clientRows = await tx.select({ id: clients.id, code: clients.code, name: clients.tradeName, legalName: clients.legalNameAr }).from(clients).where(eq(clients.status, "active")).orderBy(asc(clients.tradeName));
    const years = filters.clientId ? await tx.select({ id: clientFiscalYears.id, code: clientFiscalYears.code, name: clientFiscalYears.name }).from(clientFiscalYears).where(eq(clientFiscalYears.clientId, filters.clientId)).orderBy(asc(clientFiscalYears.startDate)) : [];
    return { clientRows, years };
  });
  const rows = filters.clientId && filters.fiscalYearId ? await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const posted = await tx.select({
      accountId: clientJournalLines.accountId, debit: clientJournalLines.debit, credit: clientJournalLines.credit,
    }).from(clientJournalLines).innerJoin(clientJournalEntries, eq(clientJournalLines.entryId, clientJournalEntries.id))
      .where(and(eq(clientJournalLines.clientId, filters.clientId!), eq(clientJournalEntries.fiscalYearId, filters.fiscalYearId!), eq(clientJournalEntries.status, "posted"), eq(clientJournalEntries.currencyCode, filters.currencyCode)));
    const opening = await tx.select({
      accountId: clientOpeningBalances.accountId, debit: clientOpeningBalances.debit, credit: clientOpeningBalances.credit,
    }).from(clientOpeningBalances).where(and(
      eq(clientOpeningBalances.clientId, filters.clientId!), eq(clientOpeningBalances.fiscalYearId, filters.fiscalYearId!),
      eq(clientOpeningBalances.currencyCode, filters.currencyCode),
    ));
    const accounts = await tx.select({ id: clientChartAccounts.id, code: clientChartAccounts.accountCode, name: clientChartAccounts.nameAr, type: clientChartAccounts.accountType, active: clientChartAccounts.isActive, postable: clientChartAccounts.isPostable }).from(clientChartAccounts)
      .where(eq(clientChartAccounts.clientId, filters.clientId!)).orderBy(asc(clientChartAccounts.accountCode));
    const totals = new Map<string, { debit: bigint; credit: bigint }>();
    for (const line of posted) {
      const current = totals.get(line.accountId) ?? { debit: 0n, credit: 0n };
      current.debit += units(line.debit); current.credit += units(line.credit); totals.set(line.accountId, current);
    }
    for (const balance of opening) {
      const current = totals.get(balance.accountId) ?? { debit: 0n, credit: 0n };
      current.debit += units(balance.debit);
      current.credit += units(balance.credit);
      totals.set(balance.accountId, current);
    }
    return accounts.filter((account) => account.postable || totals.has(account.id)).map((account) => {
      const total = totals.get(account.id) ?? { debit: 0n, credit: 0n };
      const balance = total.debit - total.credit;
      return { ...account, debit: total.debit, credit: total.credit, debitBalance: balance > 0n ? balance : 0n, creditBalance: balance < 0n ? -balance : 0n };
    });
  }) : [];
  const sumDebit = rows.reduce((sum, row) => sum + row.debit, 0n);
  const sumCredit = rows.reduce((sum, row) => sum + row.credit, 0n);
  const balanceDebit = rows.reduce((sum, row) => sum + row.debitBalance, 0n);
  const balanceCredit = rows.reduce((sum, row) => sum + row.creditBalance, 0n);
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl">
    <Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">ميزان المراجعة</h1><p className="mt-2 text-sm text-slate-500">الأرصدة الافتتاحية مضافًا إليها حركات القيود المرحلة، مع استبعاد المسودات وفصل العملات.</p></header>
    <form method="get" className="mt-6 grid gap-3 rounded-2xl border bg-white p-4 md:grid-cols-4">
      <label className="text-sm font-semibold">العميل<select name="clientId" defaultValue={filters.clientId ?? ""} required className="mt-2 w-full rounded-xl border p-3" ><option value="">اختر العميل</option>{options.clientRows.map((client)=><option key={client.id} value={client.id}>{client.code} — {client.name||client.legalName}</option>)}</select></label>
      <label className="text-sm font-semibold">السنة المالية<select name="fiscalYearId" defaultValue={filters.fiscalYearId ?? ""} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر السنة</option>{options.years.map((year)=><option key={year.id} value={year.id}>{year.code} — {year.name}</option>)}</select></label>
      <label className="text-sm font-semibold">العملة<input name="currencyCode" required minLength={3} maxLength={3} pattern="[A-Za-z]{3}" defaultValue={filters.currencyCode} className="mt-2 w-full rounded-xl border p-3"/></label><div className="flex items-end"><button className="w-full rounded-xl bg-[var(--navy)] p-3 font-bold text-white">عرض الميزان</button></div>
    </form>
    {filters.clientId && filters.fiscalYearId ? <div className="mt-4 flex flex-wrap gap-2 text-left"><a className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]" href={"/api/accounting/reports/export?report=trial-balance&clientId="+filters.clientId+"&fiscalYearId="+filters.fiscalYearId+"&currencyCode="+filters.currencyCode}>تصدير CSV</a><a className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]" href={"/api/accounting/reports/export?report=trial-balance&clientId="+filters.clientId+"&fiscalYearId="+filters.fiscalYearId+"&currencyCode="+filters.currencyCode + "&format=excel"}>تصدير Excel</a><a className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]" href={"/api/accounting/reports/export?report=trial-balance&clientId="+filters.clientId+"&fiscalYearId="+filters.fiscalYearId+"&currencyCode="+filters.currencyCode + "&format=pdf"}>تصدير PDF</a></div> : null}
    {filters.clientId && filters.fiscalYearId ? <section className="mt-6 overflow-hidden rounded-2xl border bg-white">
      <div className="border-b p-4 text-sm text-slate-600">{rows.length} حساب · العملة {filters.currencyCode} · الأرصدة الافتتاحية والحركات المرحلة</div>
      {rows.length===0?<p className="p-10 text-center text-sm text-slate-500">لا توجد حسابات أو حركات مرحلة لهذه السنة.</p>:<div className="overflow-x-auto"><table className="w-full min-w-[850px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">كود الحساب</th><th className="p-3">الحساب</th><th className="p-3">التصنيف</th><th className="p-3">إجمالي مدين</th><th className="p-3">إجمالي دائن</th><th className="p-3">رصيد مدين</th><th className="p-3">رصيد دائن</th></tr></thead><tbody>{rows.map(row=><tr key={row.id} className="border-t"><td className="p-3 font-mono">{row.code}</td><td className="p-3">{row.name}</td><td className="p-3">{row.type}</td><td className="p-3 tabular-nums">{money(row.debit)}</td><td className="p-3 tabular-nums">{money(row.credit)}</td><td className="p-3 tabular-nums">{money(row.debitBalance)}</td><td className="p-3 tabular-nums">{money(row.creditBalance)}</td></tr>)}</tbody><tfoot className="border-t-2 bg-slate-50 font-bold"><tr><td className="p-3" colSpan={3}>الإجمالي</td><td className="p-3">{money(sumDebit)}</td><td className="p-3">{money(sumCredit)}</td><td className="p-3">{money(balanceDebit)}</td><td className="p-3">{money(balanceCredit)}</td></tr></tfoot></table></div>}
      {sumDebit!==sumCredit?<p className="border-t bg-amber-50 p-4 text-sm text-amber-900">تنبيه: إجمالي المدين لا يساوي إجمالي الدائن بعد إضافة الأرصدة الافتتاحية؛ راجع الأرصدة والقيود.</p>:null}
      {balanceDebit!==balanceCredit?<p className="border-t bg-amber-50 p-4 text-sm text-amber-900">تنبيه: أرصدة الميزان غير متساوية. لا تعتمد التقرير قبل مراجعة البيانات.</p>:null}
    </section>:<p className="mt-6 rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">اختر العميل والسنة المالية لعرض ميزان المراجعة.</p>}
  </div></main>;
}
