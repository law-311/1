import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientFiscalYears, clientChartAccounts, clientJournalEntries, clientJournalLines, clientOpeningBalances } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const units = (value: string | number) => { const [whole, fraction = ""] = String(value).split("."); return BigInt(whole || "0") * 10000n + BigInt(fraction.padEnd(4, "0").slice(0, 4)); };
const money = (value: bigint) => `${value < 0n ? "-" : ""}${(value < 0n ? -value : value) / 10000n}.${String((value < 0n ? -value : value) % 10000n).padStart(4, "0")}`;

export default async function GeneralLedgerPage({ searchParams }: { searchParams: Promise<{ clientId?: string; fiscalYearId?: string; accountId?: string; currencyCode?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("acc.entries.view")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const filters = await searchParams;
  const clientId = filters.clientId && uuidPattern.test(filters.clientId) ? filters.clientId : "";
  const fiscalYearId = filters.fiscalYearId && uuidPattern.test(filters.fiscalYearId) ? filters.fiscalYearId : "";
  const accountId = filters.accountId && uuidPattern.test(filters.accountId) ? filters.accountId : "";
  const currencyCode = filters.currencyCode && /^[A-Za-z]{3}$/.test(filters.currencyCode) ? filters.currencyCode.toUpperCase() : "EGP";
  const options = await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const clientRows = await tx.select({ id: clients.id, code: clients.code, name: clients.tradeName, legalName: clients.legalNameAr }).from(clients).where(eq(clients.status, "active")).orderBy(asc(clients.tradeName));
    const years = clientId ? await tx.select({ id: clientFiscalYears.id, code: clientFiscalYears.code, name: clientFiscalYears.name, startDate: clientFiscalYears.startDate }).from(clientFiscalYears).where(eq(clientFiscalYears.clientId, clientId)).orderBy(asc(clientFiscalYears.startDate)) : [];
    const accounts = clientId ? await tx.select({ id: clientChartAccounts.id, code: clientChartAccounts.accountCode, name: clientChartAccounts.nameAr }).from(clientChartAccounts).where(and(eq(clientChartAccounts.clientId, clientId), eq(clientChartAccounts.isPostable, true))).orderBy(asc(clientChartAccounts.accountCode)) : [];
    return { clientRows, years, accounts };
  });
  const rows = clientId && fiscalYearId && accountId ? await withTenantScope(db, { userType: "internal" }, async (tx) => tx.select({
    date: clientJournalEntries.entryDate, entryNo: clientJournalEntries.entryNo, description: clientJournalEntries.description,
    lineDescription: clientJournalLines.description, debit: clientJournalLines.debit, credit: clientJournalLines.credit,
  }).from(clientJournalLines).innerJoin(clientJournalEntries, eq(clientJournalLines.entryId, clientJournalEntries.id))
    .where(and(eq(clientJournalLines.clientId, clientId), eq(clientJournalLines.accountId, accountId), eq(clientJournalEntries.fiscalYearId, fiscalYearId), eq(clientJournalEntries.status, "posted"), eq(clientJournalEntries.currencyCode, currencyCode)))
    .orderBy(asc(clientJournalEntries.entryDate), asc(clientJournalEntries.entryNo), asc(clientJournalLines.lineNo))) : [];
  const opening = clientId && fiscalYearId && accountId ? await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [row] = await tx.select({ debit: clientOpeningBalances.debit, credit: clientOpeningBalances.credit })
      .from(clientOpeningBalances).where(and(
        eq(clientOpeningBalances.clientId, clientId), eq(clientOpeningBalances.fiscalYearId, fiscalYearId),
        eq(clientOpeningBalances.accountId, accountId), eq(clientOpeningBalances.currencyCode, currencyCode),
      )).limit(1);
    return row ?? null;
  }) : null;
  const openingDebit = opening ? units(opening.debit) : 0n;
  const openingCredit = opening ? units(opening.credit) : 0n;
  let running = openingDebit - openingCredit;
  const movements = rows.map((row) => {
    const debit = units(row.debit), credit = units(row.credit);
    running += debit - credit;
    return { ...row, debit, credit, balance: running };
  });
  const totalDebit = movements.reduce((sum, row) => sum + row.debit, 0n);
  const totalCredit = movements.reduce((sum, row) => sum + row.credit, 0n);
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl">
    <Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">الأستاذ العام</h1><p className="mt-2 text-sm text-slate-500">حركة الحساب التفصيلية والرصيد الجاري من القيود المرحلة فقط.</p></header>
    <form method="get" className="mt-6 grid gap-3 rounded-2xl border bg-white p-4 md:grid-cols-5">
      <label className="text-sm font-semibold">العميل<select name="clientId" defaultValue={clientId} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{options.clientRows.map((client)=><option key={client.id} value={client.id}>{client.code} — {client.name||client.legalName}</option>)}</select></label>
      <label className="text-sm font-semibold">السنة المالية<select name="fiscalYearId" defaultValue={fiscalYearId} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر السنة</option>{options.years.map((year)=><option key={year.id} value={year.id}>{year.code} — {year.name}</option>)}</select></label>
      <label className="text-sm font-semibold">العملة<input name="currencyCode" required minLength={3} maxLength={3} pattern="[A-Za-z]{3}" defaultValue={currencyCode} className="mt-2 w-full rounded-xl border p-3" /></label>
      <label className="text-sm font-semibold">الحساب<select name="accountId" defaultValue={accountId} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر الحساب</option>{options.accounts.map((account)=><option key={account.id} value={account.id}>{account.code} — {account.name}</option>)}</select></label>
      <div className="flex items-end"><button className="w-full rounded-xl bg-[var(--navy)] p-3 font-bold text-white">عرض الأستاذ</button></div>
    </form>
    {clientId && fiscalYearId && accountId ? <div className="mt-4 flex flex-wrap gap-2 text-left"><a className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]" href={"/api/accounting/reports/export?report=general-ledger&clientId="+clientId+"&fiscalYearId="+fiscalYearId+"&accountId="+accountId+"&currencyCode="+currencyCode}>تصدير CSV</a><a className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]" href={"/api/accounting/reports/export?report=general-ledger&clientId="+clientId+"&fiscalYearId="+fiscalYearId+"&accountId="+accountId+"&currencyCode="+currencyCode + "&format=excel"}>تصدير Excel</a><a className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]" href={"/api/accounting/reports/export?report=general-ledger&clientId="+clientId+"&fiscalYearId="+fiscalYearId+"&accountId="+accountId+"&currencyCode="+currencyCode + "&format=pdf"}>تصدير PDF</a></div> : null}
    {clientId && fiscalYearId && accountId ? <section className="mt-6 overflow-hidden rounded-2xl border bg-white">
      <div className="border-b p-4 text-sm text-slate-600">{movements.length} حركة · رصيد افتتاحي {money(openingDebit - openingCredit)} · العملة {currencyCode} · رصيد ختامي {money(running)}</div>
      {movements.length===0?<p className="p-10 text-center text-sm text-slate-500">لا توجد حركات مرحلة لهذا الحساب في السنة المختارة. {opening ? `الرصيد الافتتاحي: ${money(openingDebit - openingCredit)} ${currencyCode}` : "ولا يوجد رصيد افتتاحي مسجل."}</p>:<div className="overflow-x-auto"><table className="w-full min-w-[850px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">التاريخ</th><th className="p-3">رقم القيد</th><th className="p-3">البيان</th><th className="p-3">مدين</th><th className="p-3">دائن</th><th className="p-3">الرصيد الجاري</th></tr></thead><tbody>{movements.map((row,index)=><tr key={row.entryNo+":"+index} className="border-t"><td className="p-3">{row.date}</td><td className="p-3 font-mono">{row.entryNo}</td><td className="p-3">{row.lineDescription||row.description}</td><td className="p-3 tabular-nums">{money(row.debit)}</td><td className="p-3 tabular-nums">{money(row.credit)}</td><td className="p-3 tabular-nums font-semibold">{money(row.balance)}</td></tr>)}</tbody><tfoot className="border-t-2 bg-slate-50 font-bold"><tr><td className="p-3" colSpan={3}>الإجمالي</td><td className="p-3">{money(totalDebit)}</td><td className="p-3">{money(totalCredit)}</td><td className="p-3">{money(running)}</td></tr></tfoot></table></div>}
    </section>:<p className="mt-6 rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">اختر العميل والسنة والحساب لعرض الأستاذ العام.</p>}
  </div></main>;
}
