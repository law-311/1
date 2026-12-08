import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { getClientSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clientUsers, clientAccountingReportSnapshots } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

type ReportPayload={
  reportType:string;currencyCode:string;
  fiscalYear:{code:string;name:string;startDate:string;endDate:string};
  rows:Array<Record<string,string>>;
  totals:Record<string,string>;
  note:string;
};
const types:Record<string,string>={trial_balance:"ميزان المراجعة",income_statement:"قائمة الدخل",balance_sheet:"قائمة المركز المالي"};
const labels:Record<string,string>={revenue:"إيرادات",expense:"مصروفات",cost:"تكاليف",asset:"أصول",liability:"التزامات",equity:"حقوق ملكية",current_period_result:"نتيجة الفترة"};
const totalLabels:Record<string,string>={debit:"إجمالي الأرصدة المدينة",credit:"إجمالي الأرصدة الدائنة",revenue:"الإيرادات",expenses:"المصروفات والتكاليف",netIncome:"صافي نتيجة النشاط",assets:"إجمالي الأصول",liabilities:"إجمالي الالتزامات",equity:"حقوق الملكية",currentPeriodResult:"نتيجة الفترة الحالية",liabilitiesAndEquity:"الالتزامات وحقوق الملكية",difference:"فرق التوازن"};
export default async function PortalFinancialReportsPage(){
  const session=await getClientSession();
  if(!session) redirect("/portal/login?login=expired");
  if(!db) redirect("/portal/login");
  const [account]=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({mustChangePassword:clientUsers.mustChangePassword})
    .from(clientUsers).where(eq(clientUsers.id,session.userId)).limit(1));
  if(account?.mustChangePassword) redirect("/portal/change-password");
  const snapshots=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({
    id:clientAccountingReportSnapshots.id,title:clientAccountingReportSnapshots.title,type:clientAccountingReportSnapshots.reportType,
    currency:clientAccountingReportSnapshots.currencyCode,start:clientAccountingReportSnapshots.periodStart,
    end:clientAccountingReportSnapshots.periodEnd,payload:clientAccountingReportSnapshots.payload,
    publishedAt:clientAccountingReportSnapshots.publishedAt,
  }).from(clientAccountingReportSnapshots).where(and(eq(clientAccountingReportSnapshots.clientId,session.clientId),eq(clientAccountingReportSnapshots.status,"published")))
    .orderBy(desc(clientAccountingReportSnapshots.publishedAt)).limit(100));
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <Link href="/portal" className="text-sm text-[var(--blue)]">← الصفحة الرئيسية</Link>
    <header className="mt-4"><p className="text-sm text-slate-500">تقارير أعدها المكتب ونشرها لحساب شركتك</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">التقارير المالية</h1><p className="mt-2 text-sm text-slate-500">تعرض هذه الصفحة أحدث النسخ المنشورة فقط، مع فصل كل عملة عن الأخرى.</p></header>
    {snapshots.length?snapshots.map(snapshot=>{
      const payload=snapshot.payload as ReportPayload;
      return <section key={snapshot.id} className="mt-5 overflow-hidden rounded-2xl border bg-white">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b p-4"><div><h2 className="font-bold text-[var(--navy)]">{types[snapshot.type]||snapshot.title}</h2><p className="mt-1 text-xs text-slate-500">{snapshot.start} إلى {snapshot.end} · {snapshot.currency} · نُشر {snapshot.publishedAt.toISOString().slice(0,10)}</p></div><span className="rounded-lg bg-slate-100 px-3 py-1 text-xs">{snapshot.currency}</span></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-right text-sm"><thead className="bg-slate-50"><tr>{snapshot.type==="trial_balance"?<><th className="p-3">كود الحساب</th><th className="p-3">الحساب</th><th className="p-3">مدين</th><th className="p-3">دائن</th></>:snapshot.type==="income_statement"?<><th className="p-3">الحساب</th><th className="p-3">التصنيف</th><th className="p-3">القيمة</th></>:<><th className="p-3">كود الحساب</th><th className="p-3">الحساب</th><th className="p-3">التصنيف</th><th className="p-3">الرصيد</th></>}</tr></thead><tbody>{payload.rows.map((row,index)=><tr key={index} className="border-t">{snapshot.type==="trial_balance"?<><td className="p-3 font-mono">{row.accountCode}</td><td className="p-3">{row.accountName}</td><td className="p-3 tabular-nums">{row.debitBalance}</td><td className="p-3 tabular-nums">{row.creditBalance}</td></>:snapshot.type==="income_statement"?<><td className="p-3">{row.accountName}</td><td className="p-3">{labels[row.category]||row.category}</td><td className="p-3 tabular-nums">{row.amount}</td></>:<><td className="p-3 font-mono">{row.accountCode}</td><td className="p-3">{row.accountName}</td><td className="p-3">{labels[row.category]||row.category}</td><td className="p-3 tabular-nums">{row.balance}</td></>}</tr>)}</tbody></table></div>
        <div className="grid gap-2 border-t bg-slate-50 p-4 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(payload.totals).map(([key,value])=><div key={key} className="rounded-xl bg-white p-3"><p className="text-xs text-slate-500">{totalLabels[key]||key}</p><p className="mt-1 font-bold tabular-nums">{value} {snapshot.currency}</p></div>)}</div>
        <p className="border-t p-4 text-xs leading-6 text-slate-500">{payload.note}</p>
      </section>;
    }):<p className="mt-6 rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">لم ينشر المكتب تقارير مالية لحساب شركتك حتى الآن.</p>}
  </div></main>;
}
