import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientFiscalYears, clientChartAccounts, clientOpeningBalances } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { createOpeningBalances, carryForwardOpeningBalances } from "../actions";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const money = (value: string | number) => { const [whole, fraction = ""] = String(value).split("."); return `${whole}.${fraction.padEnd(4, "0").slice(0, 4)}`; };

export default async function OpeningBalancesPage({ searchParams }: { searchParams: Promise<{ clientId?: string; fiscalYearId?: string; currencyCode?: string; error?: string; created?: string; carried?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("acc.opening_balances.manage") && !session.permissions.has("acc.entries.view")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const raw = await searchParams;
  const clientId = raw.clientId && uuidPattern.test(raw.clientId) ? raw.clientId : "";
  const fiscalYearId = raw.fiscalYearId && uuidPattern.test(raw.fiscalYearId) ? raw.fiscalYearId : "";
  const currencyCode = raw.currencyCode && /^[A-Za-z]{3}$/.test(raw.currencyCode) ? raw.currencyCode.toUpperCase() : "EGP";
  const data = await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const clientRows = await tx.select({ id: clients.id, code: clients.code, name: clients.tradeName, legalName: clients.legalNameAr })
      .from(clients).where(eq(clients.status, "active")).orderBy(asc(clients.tradeName)).limit(500);
    const years = clientId ? await tx.select({ id: clientFiscalYears.id, code: clientFiscalYears.code, name: clientFiscalYears.name, status: clientFiscalYears.status, startDate: clientFiscalYears.startDate, endDate: clientFiscalYears.endDate })
      .from(clientFiscalYears).where(eq(clientFiscalYears.clientId, clientId)).orderBy(asc(clientFiscalYears.startDate)) : [];
    const accounts = clientId ? await tx.select({ id: clientChartAccounts.id, code: clientChartAccounts.accountCode, name: clientChartAccounts.nameAr })
      .from(clientChartAccounts).where(and(eq(clientChartAccounts.clientId, clientId), eq(clientChartAccounts.isActive, true), eq(clientChartAccounts.isPostable, true), inArray(clientChartAccounts.accountType, ["asset", "liability", "equity"])))
      .orderBy(asc(clientChartAccounts.accountCode)).limit(500) : [];
    const balances = clientId && fiscalYearId ? await tx.select({
      accountId: clientOpeningBalances.accountId, code: clientChartAccounts.accountCode, name: clientChartAccounts.nameAr,
      debit: clientOpeningBalances.debit, credit: clientOpeningBalances.credit,
    }).from(clientOpeningBalances).innerJoin(clientChartAccounts, eq(clientOpeningBalances.accountId, clientChartAccounts.id))
      .where(and(eq(clientOpeningBalances.clientId, clientId), eq(clientOpeningBalances.fiscalYearId, fiscalYearId), eq(clientOpeningBalances.currencyCode, currencyCode)))
      .orderBy(asc(clientChartAccounts.accountCode)) : [];
    return { clientRows, years, accounts, balances };
  });
  const canManage = session.permissions.has("acc.opening_balances.manage");
  const existingIds = new Set(data.balances.map((row) => row.accountId));
  const errorMessages: Record<string,string> = {
    "carry-validation": "اختر سنتين مختلفتين للعميل نفسه.",
    validation: "راجع بيانات العميل والسنة والعملة.",
    amount: "أحد المبالغ غير صالح؛ استخدم أرقامًا حتى أربع منازل عشرية.",
    "one-side": "يجب إدخال المدين أو الدائن فقط لكل حساب.",
    "line-count": "أدخل رصيدين افتتاحيين على الأقل، وبحد أقصى 500 حساب.",
    unbalanced: "إجمالي الأرصدة الافتتاحية المدينة يجب أن يساوي إجمالي الأرصدة الدائنة.",
    "duplicate-account": "لا تكرر الحساب في النموذج نفسه.",
  };
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl">
    <Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">الأرصدة الافتتاحية</h1><p className="mt-2 text-sm text-slate-500">أرصدة بداية السنة لحسابات الأصول والالتزامات وحقوق الملكية. يجب أن يتساوى إجمالي المدين والدائن لكل عملة.</p></header>
    {raw.created ? <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم حفظ الأرصدة الافتتاحية.</p> : null}
    {raw.carried ? <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم ترحيل الأرصدة الختامية إلى السنة التالية.</p> : null}
    {raw.error && errorMessages[raw.error] ? <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{errorMessages[raw.error]}</p> : null}
    <form method="get" className="mt-6 grid gap-3 rounded-2xl border bg-white p-4 md:grid-cols-4">
      <label className="text-sm font-semibold">العميل<select name="clientId" defaultValue={clientId} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{data.clientRows.map((client)=><option key={client.id} value={client.id}>{client.code} — {client.name || client.legalName}</option>)}</select></label>
      <label className="text-sm font-semibold">السنة المالية<select name="fiscalYearId" defaultValue={fiscalYearId} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر السنة</option>{data.years.map((year)=><option key={year.id} value={year.id}>{year.code} — {year.name} ({year.status === "open" ? "مفتوحة" : "مغلقة"})</option>)}</select></label>
      <label className="text-sm font-semibold">العملة<input name="currencyCode" defaultValue={currencyCode} pattern="[A-Za-z]{3}" maxLength={3} minLength={3} required className="mt-2 w-full rounded-xl border p-3"/></label>
      <div className="flex items-end"><button className="w-full rounded-xl bg-[var(--navy)] p-3 font-bold text-white">تحميل الحسابات</button></div>
    </form>
    {clientId && canManage && data.years.some((year)=>year.status==="closed") && data.years.some((year)=>year.status==="open") ? <form action={carryForwardOpeningBalances} className="mt-6 grid gap-3 rounded-2xl border bg-white p-4 md:grid-cols-3">
      <div className="md:col-span-3"><h2 className="font-bold">ترحيل الأرصدة إلى سنة لاحقة</h2><p className="mt-1 text-xs leading-6 text-slate-500">ينقل الأرصدة الختامية لحسابات الأصول والالتزامات وحقوق الملكية بعد إقفال السنة، ويفصل كل عملة. يشترط ألا تكون السنة المستهدفة قد احتوت أرصدة افتتاحية من قبل.</p></div>
      <label className="text-sm font-semibold">السنة المصدر<select name="sourceYearId" required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر السنة المغلقة</option>{data.years.filter((year)=>year.status==="closed").map((year)=><option key={year.id} value={year.id}>{year.code} — {year.name} ({year.endDate})</option>)}</select></label>
      <label className="text-sm font-semibold">السنة المستهدفة<select name="targetYearId" required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر السنة المفتوحة</option>{data.years.filter((year)=>year.status==="open").map((year)=><option key={year.id} value={year.id}>{year.code} — {year.name} ({year.startDate})</option>)}</select></label>
      <div className="flex items-end"><button className="w-full rounded-xl border border-[var(--navy)] p-3 font-bold text-[var(--navy)]">ترحيل الأرصدة</button></div>
    </form> : null}
    {clientId && fiscalYearId ? <section className="mt-6 overflow-hidden rounded-2xl border bg-white">
      <div className="border-b p-4 text-sm text-slate-600">{data.accounts.length} حساب قابل للترحيل · {data.balances.length} رصيد مسجل · {currencyCode}</div>
      {canManage && data.years.find((year) => year.id === fiscalYearId)?.status === "open" && data.accounts.some((account) => !existingIds.has(account.id)) ? <form action={createOpeningBalances} className="p-4">
        <input type="hidden" name="clientId" value={clientId}/><input type="hidden" name="fiscalYearId" value={fiscalYearId}/><input type="hidden" name="currencyCode" value={currencyCode}/>
        <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">كود الحساب</th><th className="p-3">الحساب</th><th className="p-3">مدين افتتاحي</th><th className="p-3">دائن افتتاحي</th></tr></thead><tbody>{data.accounts.filter((account) => !existingIds.has(account.id)).map((account) => <tr key={account.id} className="border-t">
          <td className="p-3 font-mono">{account.code}</td><td className="p-3">{account.name}</td><td className="p-2"><input type="hidden" name="accountId" value={account.id}/><input name="debit" inputMode="decimal" placeholder="0.0000" className="w-full rounded-lg border p-2"/></td><td className="p-2"><input name="credit" inputMode="decimal" placeholder="0.0000" className="w-full rounded-lg border p-2"/></td>
        </tr>)}</tbody></table></div>
        <p className="mt-3 text-xs leading-6 text-slate-500">لا يمكن تعديل رصيد محفوظ أو تكرار الحساب في السنة والعملة نفسيهما. صحح الأرصدة لاحقًا بقيد تسوية معتمد. الحد الأقصى 100 حساب في الدفعة.</p>
        <button className="mt-4 rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">حفظ الأرصدة الافتتاحية</button>
      </form> : null}
      {data.balances.length ? <div className="overflow-x-auto border-t"><table className="w-full text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">الحساب</th><th className="p-3">مدين</th><th className="p-3">دائن</th></tr></thead><tbody>{data.balances.map((row)=><tr key={row.accountId} className="border-t"><td className="p-3">{row.code} — {row.name}</td><td className="p-3 tabular-nums">{money(row.debit)}</td><td className="p-3 tabular-nums">{money(row.credit)}</td></tr>)}</tbody></table></div> : <p className="p-6 text-sm text-slate-500">لا توجد أرصدة افتتاحية مسجلة لهذه السنة والعملة.</p>}
    </section> : <p className="mt-6 rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">اختر العميل والسنة المالية لتحميل دليل الحسابات.</p>}
  </div></main>;
}
