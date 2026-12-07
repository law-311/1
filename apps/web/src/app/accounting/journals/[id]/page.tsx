import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientFiscalYears, clientChartAccounts, clientJournalEntries, clientJournalLines } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { postJournalEntry } from "../../actions";
export default async function JournalDetailPage({params}:{params:Promise<{id:string}>}) {
 const session=await getInternalSession(); if(!session) redirect("/login?login=expired");
 if(!session.permissions.has("acc.entries.view")&&!session.permissions.has("acc.entries.post")) redirect("/dashboard");
 if(!db) throw new Error("قاعدة البيانات غير متاحة");
 const {id}=await params;
 const data=await withTenantScope(db,{userType:"internal"},async tx=>{
  const [entry]=await tx.select({id:clientJournalEntries.id,clientCode:clients.code,clientName:clients.tradeName,legalName:clients.legalNameAr,entryNo:clientJournalEntries.entryNo,date:clientJournalEntries.entryDate,description:clientJournalEntries.description,currency:clientJournalEntries.currencyCode,status:clientJournalEntries.status,year:clientFiscalYears.name}).from(clientJournalEntries).innerJoin(clients,eq(clientJournalEntries.clientId,clients.id)).innerJoin(clientFiscalYears,eq(clientJournalEntries.fiscalYearId,clientFiscalYears.id)).where(eq(clientJournalEntries.id,id)).limit(1);
  if(!entry)return null;
  const lines=await tx.select({lineNo:clientJournalLines.lineNo,description:clientJournalLines.description,debit:clientJournalLines.debit,credit:clientJournalLines.credit,code:clientChartAccounts.accountCode,name:clientChartAccounts.nameAr}).from(clientJournalLines).innerJoin(clientChartAccounts,eq(clientJournalLines.accountId,clientChartAccounts.id)).where(eq(clientJournalLines.entryId,id)).orderBy(asc(clientJournalLines.lineNo));
  return {entry,lines};
 });
 if(!data)notFound();
 const debit=data.lines.reduce((s,l)=>s+Number(l.debit),0),credit=data.lines.reduce((s,l)=>s+Number(l.credit),0);
 return <main dir="rtl" className="min-h-screen px-4 py-8"><div className="mx-auto max-w-5xl"><Link href="/accounting/journals">← القيود اليومية</Link><h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">القيد {data.entry.entryNo}</h1><p className="mt-2 text-sm text-slate-500">{data.entry.clientCode} — {data.entry.clientName||data.entry.legalName} · {data.entry.year} · {data.entry.date}</p><section className="mt-6 rounded-2xl border bg-white p-5"><p className="font-semibold">{data.entry.description}</p><p className="mt-2 text-sm text-slate-500">الحالة: {data.entry.status==="posted"?"مرحّل — غير قابل للتعديل":"مسودة"} · العملة: {data.entry.currency}</p><div className="mt-5 overflow-x-auto"><table className="w-full min-w-[600px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">الحساب</th><th className="p-3">البيان</th><th className="p-3">مدين</th><th className="p-3">دائن</th></tr></thead><tbody>{data.lines.map(l=><tr key={l.lineNo} className="border-t"><td className="p-3">{l.code} — {l.name}</td><td className="p-3">{l.description||"—"}</td><td className="p-3">{Number(l.debit).toFixed(4)}</td><td className="p-3">{Number(l.credit).toFixed(4)}</td></tr>)}</tbody><tfoot className="border-t-2 font-bold"><tr><td className="p-3" colSpan={2}>الإجمالي</td><td className="p-3">{debit.toFixed(4)}</td><td className="p-3">{credit.toFixed(4)}</td></tr></tfoot></table></div>{data.entry.status==="draft"&&session.permissions.has("acc.entries.post")&&<form action={postJournalEntry} className="mt-6 border-t pt-5"><input type="hidden" name="entryId" value={data.entry.id}/><p className="mb-3 text-sm text-amber-800">الترحيل نهائي؛ لا يمكن تعديل القيد بعده، ويكون التصحيح بقيد عكسي.</p><button className="rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">ترحيل القيد</button></form>}</section></div></main>;
}