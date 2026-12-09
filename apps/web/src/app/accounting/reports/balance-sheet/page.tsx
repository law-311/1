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
const money = (value: bigint) => {
  const absolute = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${absolute / 10000n}.${String(absolute % 10000n).padStart(4, "0")}`;
};
const labels: Record<string, string> = { asset: "الأصول", liability: "الالتزامات", equity: "حقوق الملكية" };

export default async function BalanceSheetPage({ searchParams }: { searchParams: Promise<{ clientId?: string; fiscalYearId?: string; currencyCode?: string }> }) {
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
    const years = filters.clientId ? await tx.select({
      id: clientFiscalYears.id, code: clientFiscalYears.code, name: clientFiscalYears.name,
      endDate: clientFiscalYears.endDate, status: clientFiscalYears.status,
    }).from(clientFiscalYears).where(eq(clientFiscalYears.clientId, filters.clientId)).orderBy(asc(clientFiscalYears.startDate)) : [];
    return { clientRows, years };
  });
  const report = filters.clientId && filters.fiscalYearId ? await withTenantScope(db, { userType: "internal" }, async (tx) => {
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
    const opening = await tx.select({
      accountId: clientOpeningBalances.accountId, debit: clientOpeningBalances.debit, credit: clientOpeningBalances.credit,
    }).from(clientOpeningBalances).where(and(
      eq(clientOpeningBalances.clientId, filters.clientId!),
      eq(clientOpeningBalances.fiscalYearId, filters.fiscalYearId!),
      eq(clientOpeningBalances.currencyCode, filters.currencyCode),
    ));
    const totals = new Map<string, { debit: bigint; credit: bigint }>();
    for (const line of [...opening, ...movements]) {
      const current = totals.get(line.accountId) ?? { debit: 0n, credit: 0n };
      current.debit += units(line.debit);
      current.credit += units(line.credit);
      totals.set(line.accountId, current);
    }
    const rows = accounts.filter((account) => ["asset", "liability", "equity"].includes(account.type))
      .map((account) => {
        const total = totals.get(account.id) ?? { debit: 0n, credit: 0n };
        const net = total.debit - total.credit;
        const balance = account.type === "asset" ? net : -net;
        return { ...account, balance };
      }).filter((account) => account.balance !== 0n);
    return {
      rows,
      hasOpeningBalances: opening.length > 0,
      totals: {
        asset: rows.filter((row) => row.type === "asset").reduce((sum, row) => sum + row.balance, 0n),
        liability: rows.filter((row) => row.type === "liability").reduce((sum, row) => sum + row.balance, 0n),
        equity: rows.filter((row) => row.type === "equity").reduce((sum, row) => sum + row.balance, 0n),
      },
    };
  }) : null;
  const sections = report ? ["asset", "liability", "equity"].map((type) => ({
    type, title: labels[type], rows: report.rows.filter((row) => row.type === type),
    total: report.totals[type as keyof typeof report.totals],
  })) : [];
  const difference = report ? report.totals.asset - report.totals.liability - report.totals.equity : 0n;
  const selectedYear = options.years.find((year) => year.id === filters.fiscalYearId);
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">قائمة المركز المالي</h1><p className="mt-2 text-sm text-slate-500">الأصول والالتزامات وحقوق الملكية في نهاية السنة المالية، حسب العملة.</p></header>
    <form method="get" className="mt-6 grid gap-3 rounded-2xl border bg-white p-4 md:grid-cols-4">
      <label className="text-sm font-semibold">العميل<select name="clientId" defaultValue={filters.clientId ?? ""} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{options.clientRows.map((client)=><option key={client.id} value={client.id}>{client.code} — {client.name || client.legalName}</option>)}</select></label>
      <label className="text-sm font-semibold">السنة المالية<select name="fiscalYearId" defaultValue={filters.fiscalYearId ?? ""} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر السنة</option>{options.years.map((year)=><option key={year.id} value={year.id}>{year.code} — {year.name}</option>)}</select></label>
      <label className="text-sm font-semibold">العملة<input name="currencyCode" defaultValue={filters.currencyCode} pattern="[A-Za-z]{3}" maxLength={3} minLength={3} required className="mt-2 w-full rounded-xl border p-3"/></label>
      <div className="flex items-end"><button className="w-full rounded-xl bg-[var(--navy)] p-3 font-bold text-white">عرض القائمة</button></div>
    </form>
    {report ? <div className="mt-4 flex flex-wrap gap-2 text-left"><a className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]" href={"/api/accounting/reports/export?report=balance-sheet&clientId="+filters.clientId+"&fiscalYearId="+filters.fiscalYearId+"&currencyCode="+filters.currencyCode}>تصدير CSV</a><a className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]" href={"/api/accounting/reports/export?report=balance-sheet&clientId="+filters.clientId+"&fiscalYearId="+filters.fiscalYearId+"&currencyCode="+filters.currencyCode + "&format=excel"}>تصدير Excel</a><a className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]" href={"/api/accounting/reports/export?report=balance-sheet&clientId="+filters.clientId+"&fiscalYearId="+filters.fiscalYearId+"&currencyCode="+filters.currencyCode + "&format=pdf"}>تصدير PDF</a></div> : null}
    {report ? <section className="mt-6 space-y-4">
      <div className="rounded-xl border bg-white p-4 text-sm text-slate-600">كما في {selectedYear?.endDate ?? "نهاية السنة"} · العملة {filters.currencyCode} · {selectedYear?.status === "closed" ? "سنة مغلقة" : "سنة مفتوحة"}</div>
      {sections.map((section) => <div key={section.type} className="overflow-hidden rounded-2xl border bg-white">
        <div className="flex items-center justify-between border-b bg-slate-50 p-4 font-bold"><span>{section.title}</span><span className="tabular-nums">{money(section.total)} {filters.currencyCode}</span></div>
        {section.rows.length ? <div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead><tr><th className="p-3">كود الحساب</th><th className="p-3">الحساب</th><th className="p-3">الرصيد</th></tr></thead><tbody>{section.rows.map((row)=><tr key={row.id} className="border-t"><td className="p-3 font-mono">{row.code}</td><td className="p-3">{row.name}</td><td className="p-3 tabular-nums">{money(row.balance)}</td></tr>)}</tbody></table></div> : <p className="p-5 text-sm text-slate-500">لا توجد أرصدة في هذا القسم.</p>}
      </div>)}
      <div className="rounded-2xl border bg-white p-5"><div className="flex justify-between"><span>إجمالي الأصول</span><strong>{money(report.totals.asset)}</strong></div><div className="mt-2 flex justify-between"><span>إجمالي الالتزامات وحقوق الملكية</span><strong>{money(report.totals.liability + report.totals.equity)}</strong></div><div className="mt-3 flex justify-between border-t pt-3 font-bold"><span>فرق التوازن</span><strong>{money(difference)} {filters.currencyCode}</strong></div></div>
      {!report.hasOpeningBalances ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">لا توجد أرصدة افتتاحية مسجلة لهذه السنة والعملة؛ قد لا تعكس القائمة المركز المالي الكامل إذا كانت هناك أرصدة مرحّلة من سنة سابقة.</p> : null}
      <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">تقرير إداري أولي وليس قائمة مالية معتمدة. يلزم استكمال الأرصدة الافتتاحية والتسويات والمراجعة المهنية قبل الاعتماد أو النشر للعميل.</p>
    </section> : <p className="mt-6 rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">اختر العميل والسنة المالية لعرض قائمة المركز المالي.</p>}
  </div></main>;
}
