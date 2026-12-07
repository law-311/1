import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clientChartAccounts, clientJournalEntries, clientJournalLines } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { updateJournalDraft } from "../../../actions";

export default async function EditJournalDraftPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ updated?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("acc.entries.create")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) notFound();
  const data = await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [entry] = await tx.select().from(clientJournalEntries).where(eq(clientJournalEntries.id, id)).limit(1);
    if (!entry) return null;
    const lines = await tx.select({
      accountId: clientJournalLines.accountId, debit: clientJournalLines.debit,
      credit: clientJournalLines.credit, description: clientJournalLines.description,
      lineNo: clientJournalLines.lineNo,
    }).from(clientJournalLines).where(eq(clientJournalLines.entryId, id)).orderBy(asc(clientJournalLines.lineNo));
    const accounts = await tx.select({
      id: clientChartAccounts.id, code: clientChartAccounts.accountCode, name: clientChartAccounts.nameAr,
    }).from(clientChartAccounts).where(and(
      eq(clientChartAccounts.clientId, entry.clientId), eq(clientChartAccounts.isActive, true),
      eq(clientChartAccounts.isPostable, true),
    )).orderBy(asc(clientChartAccounts.accountCode));
    return { entry, lines, accounts };
  });
  if (!data) notFound();
  if (data.entry.status !== "draft") redirect(`/accounting/journals/${id}`);
  const query = await searchParams;
  return <main dir="rtl" className="min-h-screen px-4 py-8"><div className="mx-auto max-w-4xl">
    <Link href={`/accounting/journals/${id}`} className="text-sm text-[var(--blue)]">← تفاصيل القيد</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">تعديل مسودة القيد {data.entry.entryNo}</h1>
    {query.updated && <p role="status" className="mt-3 rounded-xl bg-green-50 p-3 text-sm text-green-800">تم حفظ التعديلات.</p>}
    <p className="mt-2 text-sm text-slate-500">يمكن تعديل المسودة فقط. تبقى في سنتها المالية الأصلية، ولا يسمح بتعديل القيد بعد ترحيله.</p>
    <form action={updateJournalDraft} className="mt-6 space-y-4 rounded-2xl border bg-white p-5">
      <input type="hidden" name="entryId" value={data.entry.id}/>
      <input type="hidden" name="clientId" value={data.entry.clientId}/>
      <input type="hidden" name="fiscalYearId" value={data.entry.fiscalYearId}/>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold">تاريخ القيد<input type="date" name="entryDate" required defaultValue={data.entry.entryDate} className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm font-semibold">العملة<select name="currencyCode" defaultValue={data.entry.currencyCode} className="mt-2 w-full rounded-xl border p-3"><option value="EGP">EGP</option><option value="USD">USD</option><option value="EUR">EUR</option></select></label>
      </div>
      <label className="block text-sm font-semibold">البيان<input name="description" required minLength={2} maxLength={2000} defaultValue={data.entry.description} className="mt-2 w-full rounded-xl border p-3"/></label>
      <h2 className="border-t pt-4 font-bold">بنود القيد</h2>
      {[...data.lines, ...Array.from({ length: 4 }, (_, index) => ({ lineNo: data.lines.length + index + 1, accountId: "", debit: "0", credit: "0", description: null }))].map((line)=><div key={line.lineNo} className="grid gap-3 rounded-xl border p-3 sm:grid-cols-[minmax(0,1fr)_8rem_8rem]">
        <label className="text-xs font-semibold">الحساب<select name="accountId" defaultValue={line.accountId} className="mt-1 w-full rounded-lg border p-2"><option value="">اختر الحساب</option>{data.accounts.map(account=><option key={account.id} value={account.id}>{account.code} — {account.name}</option>)}</select></label>
        <label className="text-xs font-semibold">مدين<input name="debit" type="number" min="0" step="0.0001" required defaultValue={String(line.debit)} className="mt-1 w-full rounded-lg border p-2"/></label>
        <label className="text-xs font-semibold">دائن<input name="credit" type="number" min="0" step="0.0001" required defaultValue={String(line.credit)} className="mt-1 w-full rounded-lg border p-2"/></label>
        <label className="text-xs font-semibold sm:col-span-3">بيان البند<input name="lineDescription" maxLength={500} defaultValue={line.description ?? ""} className="mt-1 w-full rounded-lg border p-2"/></label>
      </div>)}
      <p className="rounded-xl bg-slate-50 p-3 text-xs leading-6 text-slate-600">يمكنك إضافة حتى أربعة بنود جديدة في كل عملية حفظ. لحذف بند، امسح الحساب واجعل المدين والدائن صفرًا. يجب أن يحتوي كل بند مستخدم على مبلغ مدين أو دائن فقط، وأن يتساوى إجمالي الطرفين.</p>
      <button className="rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">حفظ المسودة</button>
    </form>
  </div></main>;
}
