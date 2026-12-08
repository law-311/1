import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientFiscalYears, clientAccountingReportSnapshots } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { publishAccountingReport } from "../publications-actions";

const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const types:Record<string,string>={trial_balance:"ميزان المراجعة",income_statement:"قائمة الدخل",balance_sheet:"قائمة المركز المالي"};
export default async function AccountingPublicationsPage({searchParams}:{searchParams:Promise<{clientId?:string;published?:string;error?:string}>}){
  const session=await getInternalSession();
  if(!session) redirect("/login?login=expired");
  if(!session.permissions.has("acc.reports.view")||!session.permissions.has("portal.visibility.toggle")) redirect("/dashboard");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const raw=await searchParams;
  const clientId=raw.clientId&&uuidPattern.test(raw.clientId)?raw.clientId:"";
  const [clientsRows,years,snapshots]=await withTenantScope(db,{userType:"internal"},async(tx)=>Promise.all([
    tx.select({id:clients.id,code:clients.code,name:clients.tradeName,legalName:clients.legalNameAr}).from(clients)
      .where(eq(clients.status,"active")).orderBy(asc(clients.tradeName)).limit(500),
    clientId?tx.select({id:clientFiscalYears.id,code:clientFiscalYears.code,name:clientFiscalYears.name,start:clientFiscalYears.startDate,end:clientFiscalYears.endDate,status:clientFiscalYears.status})
      .from(clientFiscalYears).where(eq(clientFiscalYears.clientId,clientId)).orderBy(desc(clientFiscalYears.startDate)).limit(100):Promise.resolve([]),
    clientId?tx.select({id:clientAccountingReportSnapshots.id,yearId:clientAccountingReportSnapshots.fiscalYearId,type:clientAccountingReportSnapshots.reportType,
      currency:clientAccountingReportSnapshots.currencyCode,title:clientAccountingReportSnapshots.title,status:clientAccountingReportSnapshots.status,
      publishedAt:clientAccountingReportSnapshots.publishedAt,periodStart:clientAccountingReportSnapshots.periodStart,periodEnd:clientAccountingReportSnapshots.periodEnd})
      .from(clientAccountingReportSnapshots).where(eq(clientAccountingReportSnapshots.clientId,clientId))
      .orderBy(desc(clientAccountingReportSnapshots.publishedAt)).limit(100):Promise.resolve([]),
  ]));
  const selected=clientsRows.find(c=>c.id===clientId);
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">نشر التقارير المالية للعميل</h1>
    <p className="mt-2 text-sm leading-7 text-slate-500">أنشئ لقطة ثابتة من ميزان المراجعة أو قائمة الدخل أو قائمة المركز المالي، ثم انشرها صراحة في بوابة العميل. كل تقرير منفصل حسب العملة ويعتمد على الأرصدة الافتتاحية والقيود المرحلة فقط.</p>
    {raw.published?<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم إنشاء اللقطة ونشر أحدث إصدار في بوابة العميل، وسحب نشر الإصدار السابق من النوع والعملة نفسيهما.</p>:null}
    {raw.error?<p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">تعذر نشر التقرير؛ راجع العميل والسنة والعملة والصلاحيات.</p>:null}
    <form method="get" className="mt-5 rounded-2xl border bg-white p-4"><label className="text-sm font-semibold">العميل<select name="clientId" defaultValue={clientId} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{clientsRows.map(c=><option key={c.id} value={c.id}>{c.code} — {c.name||c.legalName}</option>)}</select></label><button className="mt-3 rounded-xl border px-5 py-2 font-semibold">تحميل السنوات والتقارير</button></form>
    {selected?<><section className="mt-5 rounded-2xl border bg-white p-5"><h2 className="font-bold">{selected.code} — {selected.name||selected.legalName}</h2>
      {years.length?<form action={publishAccountingReport} className="mt-4 grid gap-3 md:grid-cols-4"><input type="hidden" name="clientId" value={clientId}/>
        <label className="text-sm">السنة المالية<select name="fiscalYearId" required className="mt-2 w-full rounded-xl border p-3">{years.map(y=><option key={y.id} value={y.id}>{y.code} — {y.name} ({y.start} إلى {y.end}) {y.status==="closed"?"· مغلقة":""}</option>)}</select></label>
        <label className="text-sm">نوع التقرير<select name="reportType" required className="mt-2 w-full rounded-xl border p-3"><option value="trial_balance">ميزان المراجعة</option><option value="income_statement">قائمة الدخل</option><option value="balance_sheet">قائمة المركز المالي</option></select></label>
        <label className="text-sm">العملة<select name="currencyCode" required className="mt-2 w-full rounded-xl border p-3"><option value="EGP">EGP</option><option value="USD">USD</option><option value="EUR">EUR</option><option value="SAR">SAR</option><option value="AED">AED</option><option value="GBP">GBP</option></select></label>
        <div className="flex items-end"><button className="w-full rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">إنشاء ونشر اللقطة</button></div>
      </form>:<p className="mt-4 text-sm text-slate-500">لا توجد سنوات مالية لهذا العميل.</p>}
    </section>
    <section className="mt-5 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">سجل نشر التقارير</div>{snapshots.length?<div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">التقرير</th><th className="p-3">الفترة</th><th className="p-3">العملة</th><th className="p-3">تاريخ النشر</th><th className="p-3">الحالة</th></tr></thead><tbody>{snapshots.map(s=><tr key={s.id} className="border-t"><td className="p-3">{types[s.type]||s.type}</td><td className="p-3">{s.periodStart} إلى {s.periodEnd}</td><td className="p-3">{s.currency}</td><td className="p-3">{s.publishedAt.toISOString().slice(0,16).replace("T"," ")}</td><td className="p-3">{s.status==="published"?"منشور":"تم سحب النشر"}</td></tr>)}</tbody></table></div>:<p className="p-6 text-sm text-slate-500">لم يتم نشر تقارير لهذا العميل بعد.</p>}</section></>:null}
  </div></main>;
}
