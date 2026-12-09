import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq, gte, lte, ne, notInArray } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, legalCases, legalHearings, legalCaseEvents, clientTaxObligations } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const taxTypes:Record<string,string>={vat:"القيمة المضافة",corporate_income:"ضريبة الدخل",payroll:"ضرائب المرتبات",withholding:"الخصم والتحصيل",stamp:"ضريبة الدمغة",other:"التزام ضريبي"};
const taxStates:Record<string,string>={pending:"بانتظار العمل",in_progress:"جارٍ العمل",prepared:"مُعد للمراجعة",overdue:"متأخر"};
const hearingStates:Record<string,string>={scheduled:"جلسة محددة",adjourned:"مؤجلة",reserved:"محجوزة للحكم",judgment:"صدر حكم",struck_out:"شطب",attendance_proved:"إثبات حضور",other:"إجراء قضائي"};

export default async function OfficeCalendarPage(){
  const session=await getInternalSession();
  if(!session) redirect("/login?login=expired");
  const canLegal=session.permissions.has("legal.cases.view")||session.permissions.has("legal.hearings.manage");
  const canTax=session.permissions.has("tax.obligations.manage");
  if(!canLegal&&!canTax) redirect("/dashboard");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Cairo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const horizon=new Date(today+"T00:00:00.000Z");horizon.setUTCDate(horizon.getUTCDate()+90);
  const end=horizon.toISOString().slice(0,10);
  const overdueStart=new Date(today+"T00:00:00.000Z");overdueStart.setUTCDate(overdueStart.getUTCDate()-30);
  const startWindow=overdueStart.toISOString().slice(0,10);
  const [hearings,obligations,caseEvents]=await withTenantScope(db,{userType:"internal"},async(tx)=>Promise.all([
    canLegal?tx.select({
      id:legalHearings.id,caseId:legalCases.id,caseNo:legalCases.caseNo,subject:legalCases.subject,
      clientName:clients.tradeName,date:legalHearings.hearingDate,time:legalHearings.hearingTime,
      court:legalHearings.court,purpose:legalHearings.purpose,outcome:legalHearings.outcome,
    }).from(legalHearings).innerJoin(legalCases,eq(legalHearings.caseId,legalCases.id))
      .innerJoin(clients,eq(legalCases.clientId,clients.id))
      .where(and(gte(legalHearings.hearingDate,today),lte(legalHearings.hearingDate,end),ne(legalCases.status,"closed")))
      .orderBy(asc(legalHearings.hearingDate)).limit(500):Promise.resolve([]),
    canTax?tx.select({
      id:clientTaxObligations.id,clientId:clientTaxObligations.clientId,clientName:clients.tradeName,
      type:clientTaxObligations.obligationType,date:clientTaxObligations.dueDate,status:clientTaxObligations.status,
      periodStart:clientTaxObligations.periodStart,periodEnd:clientTaxObligations.periodEnd,
    }).from(clientTaxObligations).innerJoin(clients,eq(clientTaxObligations.clientId,clients.id))
      .where(and(gte(clientTaxObligations.dueDate,startWindow),lte(clientTaxObligations.dueDate,end),
        notInArray(clientTaxObligations.status,["submitted","paid","cancelled"])))
      .orderBy(asc(clientTaxObligations.dueDate)).limit(500):Promise.resolve([]),
    canLegal?tx.select({
      id:legalCaseEvents.id,caseId:legalCases.id,caseNo:legalCases.caseNo,subject:legalCases.subject,
      clientName:clients.tradeName,title:legalCaseEvents.title,date:legalCaseEvents.dueDate,status:legalCaseEvents.status,
    }).from(legalCaseEvents).innerJoin(legalCases,eq(legalCaseEvents.caseId,legalCases.id))
      .innerJoin(clients,eq(legalCases.clientId,clients.id))
      .where(and(gte(legalCaseEvents.dueDate,startWindow),lte(legalCaseEvents.dueDate,end),
        eq(legalCaseEvents.status,"planned"),ne(legalCases.status,"closed")))
      .orderBy(asc(legalCaseEvents.dueDate)).limit(500):Promise.resolve([]),
  ]));
  const events=[
    ...hearings.map(row=>({id:"hearing-"+row.id,date:row.date,kind:"hearing",title:row.purpose,client:row.clientName,
      detail:row.caseNo+" · "+row.subject+" · "+row.court+(row.time?" · "+row.time:""),
      status:hearingStates[row.outcome]||row.outcome,href:"/legal/cases/"+row.caseId})),
    ...obligations.map(row=>({id:"tax-"+row.id,date:row.date,kind:"tax",title:taxTypes[row.type]||row.type,client:row.clientName,
      detail:"الفترة "+row.periodStart+" إلى "+row.periodEnd,status:taxStates[row.status]||row.status,
      href:"/tax/obligations"})),
    ...caseEvents.map(row=>({id:"case-event-"+row.id,date:row.date!,kind:"case_event",title:row.title,client:row.clientName,
      detail:row.caseNo+" · "+row.subject,status:"إجراء قانوني قيد التنفيذ",href:"/legal/cases/"+row.caseId})),
  ].sort((a,b)=>a.date.localeCompare(b.date));
  const daysAway=(date:string)=>Math.round((new Date(date+"T00:00:00.000Z").getTime()-new Date(today+"T00:00:00.000Z").getTime())/86400000);
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <Link href="/dashboard" className="text-sm text-[var(--blue)]">← لوحة التحكم</Link>
    <header className="mt-4"><p className="text-sm text-slate-500">المكتب القانوني والضريبي</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">الأجندة والمواعيد</h1><p className="mt-2 text-sm text-slate-500">الجلسات القضائية والإجراءات المستحقة والالتزامات الضريبية خلال التسعين يومًا القادمة، وفق توقيت القاهرة.</p></header>
    <div className="mt-5 grid gap-3 sm:grid-cols-4"><div className="rounded-2xl border bg-white p-4"><p className="text-xs text-slate-500">جلسات قادمة</p><p className="mt-1 text-2xl font-bold text-[var(--navy)]">{hearings.length}</p></div><div className="rounded-2xl border bg-white p-4"><p className="text-xs text-slate-500">إجراءات قانونية مستحقة</p><p className="mt-1 text-2xl font-bold text-[var(--navy)]">{caseEvents.length}</p></div><div className="rounded-2xl border bg-white p-4"><p className="text-xs text-slate-500">التزامات ضريبية</p><p className="mt-1 text-2xl font-bold text-[var(--navy)]">{obligations.length}</p></div><div className="rounded-2xl border bg-white p-4"><p className="text-xs text-slate-500">إجمالي المواعيد</p><p className="mt-1 text-2xl font-bold text-[var(--navy)]">{events.length}</p></div></div>
    <section className="mt-6 rounded-2xl border bg-white p-5"><h2 className="font-bold text-[var(--navy)]">الأحداث القادمة</h2>
      {events.length?<div className="mt-3 divide-y divide-slate-100">{events.map(event=><article key={event.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
        <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="rounded-lg bg-slate-100 px-2 py-1 text-xs">{event.kind==="hearing"?"قضائي":event.kind==="tax"?"ضريبي":"إجراء قانوني"}</span><strong className="text-[var(--navy)]">{event.title}</strong><span className="text-xs text-slate-500">{event.status}</span></div>
          <p className="mt-2 text-sm text-slate-600">{event.client} · {event.detail}</p></div>
        <div className="shrink-0 text-left"><p className="font-semibold tabular-nums">{event.date}</p><p className="mt-1 text-xs text-slate-500">{daysAway(event.date)<0?"متأخر "+Math.abs(daysAway(event.date))+" يومًا":daysAway(event.date)===0?"اليوم":daysAway(event.date)===1?"غدًا":"بعد "+daysAway(event.date)+" يومًا"}</p><Link href={event.href} className="mt-2 inline-block text-xs font-semibold text-[var(--blue)]">فتح التفاصيل ←</Link></div>
      </article>)}</div>:<p className="mt-4 rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">لا توجد جلسات أو إجراءات أو التزامات مستحقة خلال التسعين يومًا القادمة.</p>}
    </section>
  </div></main>;
}
