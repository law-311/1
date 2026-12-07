import Link from "next/link";
import { redirect } from "next/navigation";
import { and,asc,desc,eq } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clientUsers,legalCases,legalHearings } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getClientSession } from "@/lib/auth";

export default async function PortalCasesPage() {
 const session=await getClientSession(); if(!session) redirect("/portal/login?login=expired"); if(!db) redirect("/portal/login");
 const [account]=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({mustChangePassword:clientUsers.mustChangePassword}).from(clientUsers).where(eq(clientUsers.id,session.userId)).limit(1));
 if(account?.mustChangePassword) redirect("/portal/change-password");
 const rows=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({
  id:legalCases.id,caseNo:legalCases.caseNo,caseType:legalCases.caseType,court:legalCases.court,
  caseNumber:legalCases.caseNumber,caseYear:legalCases.caseYear,subject:legalCases.subject,status:legalCases.status,nextHearingAt:legalCases.nextHearingAt,
 }).from(legalCases).where(and(eq(legalCases.clientId,session.clientId),eq(legalCases.clientVisible,true))).orderBy(desc(legalCases.updatedAt)).limit(100));
 const ids=rows.map(row=>row.id);
 const hearings=ids.length?await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({
  id:legalHearings.id,caseId:legalHearings.caseId,hearingDate:legalHearings.hearingDate,hearingTime:legalHearings.hearingTime,
  court:legalHearings.court,purpose:legalHearings.purpose,outcome:legalHearings.outcome,
 }).from(legalHearings).where(and(eq(legalHearings.clientId,session.clientId),eq(legalHearings.clientVisible,true))).orderBy(asc(legalHearings.hearingDate)).limit(300)): [];
 const labels:Record<string,string>={open:"منظورة",suspended:"موقوفة",reserved:"محجوزة للحكم",judgment_issued:"صدر فيها حكم",closed:"مغلقة"};
 return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-5xl"><Link href="/portal" className="text-sm text-[var(--blue)]">← بوابة شركتك</Link><header className="mt-4"><p className="text-sm text-slate-500">المعلومات التي نشرها المكتب</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">قضايا شركتك</h1><p className="mt-2 text-sm text-slate-500">لا تعرض هذه الصفحة الملاحظات الداخلية أو الإجراءات غير المنشورة.</p></header>
 <section className="mt-6 space-y-4">{rows.length===0?<p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">لا توجد قضايا منشورة لحسابك.</p>:rows.map(c=><article key={c.id} className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-xs text-slate-400">{c.caseNo}</p><h2 className="mt-1 font-bold text-[var(--navy)]">{c.subject}</h2><p className="mt-1 text-sm text-slate-500">{c.caseType} · {c.court} · {c.caseNumber||"—"}/{c.caseYear||"—"}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs">{labels[c.status]||c.status}</span></div><p className="mt-3 text-sm text-slate-600">الجلسة القادمة: {c.nextHearingAt||"لا يوجد موعد منشور"}</p><div className="mt-3 border-t border-slate-100 pt-3"><h3 className="text-sm font-semibold">الجلسات المنشورة</h3>{hearings.filter(h=>h.caseId===c.id).length===0?<p className="mt-2 text-xs text-slate-500">لا توجد جلسات منشورة.</p>:hearings.filter(h=>h.caseId===c.id).map(h=><div key={h.id} className="mt-2 rounded-lg bg-slate-50 p-3"><p className="text-sm font-semibold">{h.hearingDate} {h.hearingTime||""} · {h.purpose}</p><p className="mt-1 text-xs text-slate-500">{h.court} · {h.outcome}</p></div>)}</div></article>)}</section>
 </div></main>;
}
