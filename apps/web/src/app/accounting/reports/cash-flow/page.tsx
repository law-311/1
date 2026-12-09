import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import {
  clients, clientAccountingAccountMappings, clientChartAccounts, clientFiscalYears,
  clientJournalEntries, clientJournalLines, clientOpeningBalances,
} from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const units = (value: string | number) => {
  const [whole, fraction = ""] = String(value).split(".");
  return BigInt(whole || "0") * 10000n + BigInt(fraction.padEnd(4, "0").slice(0, 4));
};
const money = (value: bigint) =>
  `${value < 0n ? "-" : ""}${(value < 0n ? -value : value) / 10000n}.${String((value < 0n ? -value : value) % 10000n).padStart(4, "0")}`;

const categoryLabels: Record<string, string> = {
  revenue: "إيرادات محصلة",
  expense: "مصروفات وتكاليف مدفوعة",
  asset: "حركة أصول غير نقدية",
  liability: "حركة التزامات",
  equity: "حركة حقوق ملكية",
};

export default async function CashFlowPage({ searchParams }: { searchParams: Promise<{ clientId?: string; fiscalYearId?: string; currencyCode?: string }> }) {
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
  const report = filters.clientId && filters.fiscalYearId ? await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const mappings = await tx.select({ accountId: clientAccountingAccountMappings.accountId, mappingType: clientAccountingAccountMappings.mappingType })
      .from(clientAccountingAccountMappings)
      .where(and(eq(clientAccountingAccountMappings.clientId, filters.clientId!),
        inArray(clientAccountingAccountMappings.mappingType,
          ["payment_cash", "payment_bank_transfer", "payment_card", "payment_cheque", "payment_other"])));
    const cashAccountIds = [...new Set(mappings.map((row) => row.accountId))];
    const accounts = await tx.select({
      id: clientChartAccounts.id, code: clientChartAccounts.accountCode,
      name: clientChartAccounts.nameAr, type: clientChartAccounts.accountType,
    }).from(clientChartAccounts).where(eq(clientChartAccounts.clientId, filters.clientId!));
    const accountById = new Map(accounts.map((account) => [account.id, account]));
    const openingRows = cashAccountIds.length ? await tx.select({
      accountId: clientOpeningBalances.accountId, debit: clientOpeningBalances.debit, credit: clientOpeningBalances.credit,
    }).from(clientOpeningBalances).where(and(
      eq(clientOpeningBalances.clientId, filters.clientId!),
      eq(clientOpeningBalances.fiscalYearId, filters.fiscalYearId!),
      eq(clientOpeningBalances.currencyCode, filters.currencyCode),
      inArray(clientOpeningBalances.accountId, cashAccountIds))) : [];
    const openingCash = openingRows.reduce((sum, row) => sum + units(row.debit) - units(row.credit), 0n);
    const entries = await tx.select({ id: clientJournalEntries.id })
      .from(clientJournalEntries)
      .where(and(eq(clientJournalEntries.clientId, filters.clientId!), eq(clientJournalEntries.fiscalYearId, filters.fiscalYearId!),
        eq(clientJournalEntries.status, "posted"), eq(clientJournalEntries.currencyCode, filters.currencyCode)));
    const entryIds = entries.map((entry) => entry.id);
    const lines = entryIds.length ? await tx.select({
      entryId: clientJournalLines.entryId, accountId: clientJournalLines.accountId,
      debit: clientJournalLines.debit, credit: clientJournalLines.credit,
    }).from(clientJournalLines)
      .where(and(eq(clientJournalLines.clientId, filters.clientId!), inArray(clientJournalLines.entryId, entryIds))) : [];
    const linesByEntry = new Map<string, typeof lines>();
    for (const line of lines) {
      const list = linesByEntry.get(line.entryId) ?? [];
      list.push(line);
      linesByEntry.set(line.entryId, list);
    }
    const cashSet = new Set(cashAccountIds);
    const categories = new Map<string, bigint>();
    for (const entryLines of linesByEntry.values()) {
      const cashLines = entryLines.filter((line) => cashSet.has(line.accountId));
      if (!cashLines.length) continue;
      const netCash = cashLines.reduce((sum, line) => sum + units(line.debit) - units(line.credit), 0n);
      if (netCash === 0n) continue;
      const counterparts = entryLines.filter((line) => !cashSet.has(line.accountId));
      const counterpartType = counterparts.length
        ? (accountById.get(counterparts[0].accountId)?.type ?? "other") : "other";
      const key = netCash >= 0n ? `${counterpartType}:in` : `${counterpartType}:out`;
      categories.set(key, (categories.get(key) ?? 0n) + (netCash >= 0n ? netCash : -netCash));
    }
    const inflow = [...categories.entries()].filter(([key]) => key.endsWith(":in"))
      .reduce((sum, [, value]) => sum + value, 0n);
    const outflow = [...categories.entries()].filter(([key]) => key.endsWith(":out"))
      .reduce((sum, [, value]) => sum + value, 0n);
    return { cashAccountIds, openingCash, categories, inflow, outflow, closingCash: openingCash + inflow - outflow };
  }) : null;

  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">التدفقات النقدية</h1>
      <p className="mt-2 text-sm text-slate-500">
        حركة حسابات الصندوق والبنوك المربوطة في إعدادات الحسابات، مصنفة بطرف القيد المقابل من القيود المرحلة فقط.
        {report && report.cashAccountIds.length === 0 ? " لم تُربط حسابات نقدية بعد في صفحة الحسابات." : ""}
      </p></header>
    <form method="get" className="mt-6 grid gap-3 rounded-2xl border bg-white p-4 md:grid-cols-4">
      <label className="text-sm font-semibold">العميل<select name="clientId" defaultValue={filters.clientId ?? ""} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{options.clientRows.map((client) => <option key={client.id} value={client.id}>{client.code} — {client.name || client.legalName}</option>)}</select></label>
      <label className="text-sm font-semibold">السنة المالية<select name="fiscalYearId" defaultValue={filters.fiscalYearId ?? ""} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر السنة</option>{options.years.map((year) => <option key={year.id} value={year.id}>{year.code} — {year.name}</option>)}</select></label>
      <label className="text-sm font-semibold">العملة<input name="currencyCode" required minLength={3} maxLength={3} pattern="[A-Za-z]{3}" defaultValue={filters.currencyCode} className="mt-2 w-full rounded-xl border p-3" /></label>
      <div className="flex items-end"><button className="w-full rounded-xl bg-[var(--navy)] p-3 font-bold text-white">عرض التدفقات</button></div>
    </form>
    {report ? <section className="mt-6 space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border bg-white p-4"><p className="text-xs text-slate-500">رصيد نقدي افتتاحي</p><p className="mt-1 text-xl font-bold text-[var(--navy)]">{money(report.openingCash)} {filters.currencyCode}</p></div>
        <div className="rounded-2xl border bg-white p-4"><p className="text-xs text-slate-500">مقبوضات الفترة</p><p className="mt-1 text-xl font-bold text-emerald-700">{money(report.inflow)} {filters.currencyCode}</p></div>
        <div className="rounded-2xl border bg-white p-4"><p className="text-xs text-slate-500">مدفوعات الفترة</p><p className="mt-1 text-xl font-bold text-rose-700">{money(report.outflow)} {filters.currencyCode}</p></div>
        <div className="rounded-2xl border bg-white p-4"><p className="text-xs text-slate-500">رصيد نقدي ختامي</p><p className="mt-1 text-xl font-bold text-[var(--navy)]">{money(report.closingCash)} {filters.currencyCode}</p></div>
      </div>
      <div className="overflow-hidden rounded-2xl border bg-white">
        <h2 className="border-b bg-slate-50 p-4 font-bold text-[var(--navy)]">تصنيف التدفقات حسب طرف القيد</h2>
        {report.categories.size ? <div className="overflow-x-auto"><table className="w-full text-right text-sm">
          <thead className="bg-slate-50"><tr><th className="p-3">التصنيف</th><th className="p-3">الاتجاه</th><th className="p-3">القيمة</th></tr></thead>
          <tbody>{[...report.categories.entries()].map(([key, value]) => <tr key={key} className="border-t">
            <td className="p-3">{categoryLabels[key.split(":")[0]] ?? key.split(":")[0]}</td>
            <td className="p-3">{key.endsWith(":in") ? "مقبوض" : "مدفوع"}</td>
            <td className="p-3 tabular-nums">{money(value)} {filters.currencyCode}</td></tr>)}</tbody></table></div>
          : <p className="p-6 text-sm text-slate-500">لا توجد حركات نقدية مرحلة لهذه السنة والعملة.</p>}
      </div>
      <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
        هذا تقرير تدفقات مباشر مشتق من القيود المرحلة وحسابات الصندوق/البنك المربوطة، وليس قائمة تدفقات نقدية معتمدة
        وفق معايير محاسبية؛ يلزم الاعتماد المهني قبل النشر أو الاعتماد.
      </p>
    </section> : <p className="mt-6 rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">اختر العميل والسنة المالية لعرض التدفقات النقدية.</p>}
  </div></main>;
}
