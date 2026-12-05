import Link from "next/link";
import { notFound,redirect } from "next/navigation";
import { asc,desc,eq } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clients,legalCases,legalHearings,users } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";
import { addLegalHearing,closeLegalCase,setLegalCaseVisibility } from "../actions";

const outcomeLabels:Record<string,string>={scheduled:"محددة",adjourned:"تأجيل",reserved:"حجز للحكم",judgment:"حكم",struck_out:"شطب",attendance_proved:"إثبات حضور",other:"أخرى"};
export default async function LegalCaseDetails({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{hearing?:string;visibility?:string;closed?:string;error?:string}>}) {
 const session=await getInternalSession(); if(!session) redirect("/login");
 if(!session.permissions.has("legal.cases.view")&&!session.permissions.has("legal.hearings.manage")) redirect("/dashboard");
 if(!db) throw new Error("قاعدة البيانات غير متاحة");
 const {id}=await params; const [c]=await withTenantScope(db,{userType:"internal"},tx=>tx.select({
  id:legalCases.id,caseNo:legalCases.caseNo,clientId:legalCases.clientId,clientName:clients.tradeName,
  caseType:legalCases.caseType,court:legalCases.court,circuit:legalCases.circuit,caseNumber:legalCases.caseNumber,
  caseYear:legalCases.caseYear,subject:legalCases.subject,parties:legalCases.parties,status:legalCases.status,
  nextHearingAt:legalCases.nextHearingAt,sourceReference:legalCases.sourceReference,clientVisible:legalCases.clientVisible,
  lawyerName:users.fullName,
 }).from(legalCases).innerJoin(clients,eq(legalCases.clientId,clients.id)).leftJoin(users,eq(legalCases.assignedLawyerId,users.id))
 .where(eq(legalCases.id,id)).limit(1));
 if(!c) notFound();
 const [hearings,employees]=await withTenantScope(db,{userType:"internal"},tx=>Promise.all([
  tx.select({id:legalHearings.id,hearingDate:legalHearings.hearingDate,hearingTime:legalHearings.hearingTime,court:legalHearings.court,circuit:legalHearings.circuit,judge:legalHearings.judge,purpose:legalHearings.purpose,outcome:legalHearings.outcome,nextAction:legalHearings.nextAction,notes:legalHearings.notes,attendee:users.fullName})
   .from(legalHearings).leftJoin(users,eq(legalHearings.attendedBy,users.id)).where(eq(legalHearings.caseId,id)).orderBy(desc(legalHearings.hearingDate)),
  tx.select({id:users.id,name:users.fullName}).from(users).where(eq(users.status,"active")).orderBy(users.fullName).limit(300),
 ]));
 const q=await searchParams;
 return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-5xl"><Link href="/legal/cases" className="text-sm text-[var(--blue)]">← القضايا والجلسات</Link>
 <header className="mt-4"><p className="font-mono text-xs text-slate-400">{c.caseNo}</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">{c.subject}</h1><p className="mt-2 text-sm text-slate-500">{c.clientName} · {c.caseType} · {c.court}</p></header>
 {q.hearing&&<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تسجيل الجلسة وتحديث الموعد القادم.</p>}{q.visibility&&<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تحديث إعداد النشر للعميل.</p>}{q.closed&&<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم إغلاق القضية.</p>}{q.error&&<p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">عند التأجيل يجب تحديد موعد الجلسة التالية.</p>}
 <section className="mt-6 grid gap-4 md:grid-cols-2"><article className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">بيانات القضية</h2><dl className="mt-3 space-y-2 text-sm"><div>رقم الدعوى: {c.caseNumber||"—"} / {c.caseYear||"—"}</div><div>الدائرة: {c.circuit||"—"}</div><div>المحامي: {c.lawyerName||"غير محدد"}</div><div>الحالة: {c.status}</div><div>الجلسة القادمة: {c.nextHearingAt||"لا يوجد موعد محدد"}</div><div>مرجع المصدر: {c.sourceReference||"غير موثق"}</div></dl><p className="mt-3 whitespace-pre-wrap text-sm text-slate-600">{c.parties||"لم تُسجل بيانات الخصوم."}</p></article>
 <article className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">إتاحة بيانات القضية للعميل</h2><p className="mt-2 text-sm text-slate-500">لن تظهر القضية أو جلساتها في البوابة إلا بعد تفعيل النشر، كما يجب نشر كل جلسة على حدة.</p>{session.permissions.has("portal.visibility.toggle")&&<form action={setLegalCaseVisibility} className="mt-3 flex items-center gap-3"><input type="hidden" name="caseId" value={c.id}/><select name="visible" defaultValue={String(c.clientVisible)} className="rounded-lg border border-slate-300 bg-white p-2"><option value="false">مخفية</option><option value="true">منشورة</option></select><button className="rounded-lg bg-[var(--navy)] px-4 py-2 text-sm text-white">حفظ</button></form>}</article></section>
 {session.permissions.has("legal.hearings.manage")&&c.status!=="closed"&&<section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">تسجيل جلسة أو إجراء</h2><form action={addLegalHearing} className="mt-4 grid gap-3 md:grid-cols-2"><input type="hidden" name="caseId" value={c.id}/>
 <label className="grid gap-1 text-sm">تاريخ الجلسة<input type="date" name="hearingDate" required className="rounded-lg border border-slate-300 p-2.5"/></label><label className="grid gap-1 text-sm">الوقت<input type="time" name="hearingTime" className="rounded-lg border border-slate-300 p-2.5"/></label>
 <label className="grid gap-1 text-sm">المحكمة<input name="court" required defaultValue={c.court} className="rounded-lg border border-slate-300 p-2.5"/></label><label className="grid gap-1 text-sm">الدائرة<input name="circuit" defaultValue={c.circuit||""} className="rounded-lg border border-slate-300 p-2.5"/></label>
 <label className="grid gap-1 text-sm">القاضي<input name="judge" className="rounded-lg border border-slate-300 p-2.5"/></label><label className="grid gap-1 text-sm">الحاضر من المكتب<select name="attendedBy" className="rounded-lg border border-slate-300 bg-white p-2.5"><option value="">المستخدم الحالي</option>{employees.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
 <label className="grid gap-1 text-sm md:col-span-2">الغرض / الطلبات<input name="purpose" required className="rounded-lg border border-slate-300 p-2.5"/></label>
 <label className="grid gap-1 text-sm">النتيجة<select name="outcome" defaultValue="scheduled" className="rounded-lg border border-slate-300 bg-white p-2.5">{Object.entries(outcomeLabels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 <label className="grid gap-1 text-sm">تاريخ الجلسة التالية (إلزامي عند التأجيل)<input type="date" name="nextHearingDate" className="rounded-lg border border-slate-300 p-2.5"/></label>
 <label className="grid gap-1 text-sm md:col-span-2">الإجراء المطلوب<input name="nextAction" className="rounded-lg border border-slate-300 p-2.5"/></label><label className="grid gap-1 text-sm md:col-span-2">ملاحظات داخلية<textarea name="notes" rows={3} className="rounded-lg border border-slate-300 p-2.5"/></label>
 <div className="md:col-span-2"><button className="rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-bold text-white">حفظ الجلسة</button></div></form></section>}
 <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">سجل الجلسات</h2>{hearings.length===0?<p className="mt-3 text-sm text-slate-500">لا توجد جلسات مسجلة.</p>:<div className="mt-3 divide-y divide-slate-100">{hearings.map(h=><article key={h.id} className="py-4"><div className="flex flex-wrap justify-between gap-2"><strong>{h.hearingDate} {h.hearingTime||""}</strong><span className="text-xs text-slate-500">{outcomeLabels[h.outcome]||h.outcome}</span></div><p className="mt-1 text-sm">{h.purpose}</p><p className="mt-1 text-xs text-slate-500">{h.court} · {h.circuit||"دون دائرة"} · {h.judge||"دون قاضٍ مسجل"} · الحاضر: {h.attendee||"—"}</p>{h.nextAction&&<p className="mt-2 text-sm text-slate-600">الإجراء التالي: {h.nextAction}</p>}{h.notes&&<p className="mt-2 whitespace-pre-wrap text-xs text-slate-500">{h.notes}</p>}</article>)}</div>}</section>
 {session.permissions.has("legal.cases.close")&&c.status!=="closed"&&<section className="mt-5 rounded-2xl border border-amber-200 bg-white p-5"><h2 className="font-bold text-amber-900">إغلاق القضية</h2><form action={closeLegalCase} className="mt-3 flex flex-wrap gap-3"><input type="hidden" name="caseId" value={c.id}/><input name="reason" required minLength={5} placeholder="سبب الإغلاق" className="min-w-[220px] flex-1 rounded-lg border border-slate-300 p-2.5"/><button className="rounded-xl bg-amber-700 px-4 py-2.5 text-sm font-bold text-white">إغلاق الملف</button></form></section>}
 </div></main>;
}
