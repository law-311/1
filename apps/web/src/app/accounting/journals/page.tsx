import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientFiscalYears, clientJournalEntries } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

export default async function JournalsPage() {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("acc.entries.view") && !session.permissions.has("acc.entries.create") && !session.permissions.has("acc.entries.post")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const rows = await withTenantScope(db, { userType: "internal" }, (tx) => tx.select({
    id: clientJournalEntries.id, clientCode: clients.code, clientName: clients.tradeName,
    legalName: clients.legalNameAr, entryNo: clientJournalEntries.entryNo,
    entryDate: clientJournalEntries.entryDate, description: clientJournalEntries.description,
    currency: clientJournalEntries.currencyCode, status: clientJournalEntries.status,
    yearName: clientFiscalYears.name,
  }).from(clientJournalEntries)
    .innerJoin(clients, eq(clientJournalEntries.clientId, clients.id))
    .innerJoin(clientFiscalYears, eq(clientJournalEntries.fiscalYearId, clientFiscalYears.id))
    .orderBy(desc(clientJournalEntries.entryDate), desc(clientJournalEntries.createdAt)).limit(500));
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl"><Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link><header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">القيود اليومية</h1><p className="mt-2 text-sm text-slate-500">سجل القيود المحاسبية لكل عميل، مع تمييز المسودات عن القيود المرحلة.</p>{session.permissions.has("acc.entries.create")&&<Link href="/accounting/journals/new" className="mt-4 inline-block rounded-xl bg-[var(--navy)] px-4 py-2 text-sm font-bold text-white">إنشاء قيد يومية</Link>}</header>
    <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b border-slate-100 p-4 text-sm text-slate-600">{rows.length} قيد</div>{rows.length===0?<p className="p-10 text-center text-sm text-slate-500">لا توجد قيود مسجلة حتى الآن.</p>:<div className="overflow-x-auto"><table className="w-full min-w-[900px] text-right text-sm"><thead className="bg-slate-50 text-slate-600"><tr><th className="p-4">العميل</th><th className="p-4">رقم القيد</th><th className="p-4">التاريخ</th><th className="p-4">السنة المالية</th><th className="p-4">البيان</th><th className="p-4">العملة</th><th className="p-4">الحالة</th><th className="p-4">التفاصيل</th></tr></thead><tbody>{rows.map((r)=><tr key={r.id} className="border-t border-slate-100"><td className="p-4">{r.clientCode} — {r.clientName||r.legalName}</td><td className="p-4 font-mono">{r.entryNo}</td><td className="p-4">{r.entryDate}</td><td className="p-4">{r.yearName}</td><td className="p-4">{r.description}</td><td className="p-4">{r.currency}</td><td className="p-4">{r.status==="posted"?"مرحّل":"مسودة"}</td><td className="p-4"><Link className="text-[var(--blue)]" href={`/accounting/journals/${r.id}`}>التفاصيل</Link></td></tr>)}</tbody></table></div>}</section>
  </div></main>;
}
