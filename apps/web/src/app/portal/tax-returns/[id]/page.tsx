import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { getClientSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clientUsers, clientTaxReturns, clientTaxReturnLines } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const types:Record<string,string>={vat:"القيمة المضافة",corporate_income:"ضريبة الدخل",payroll:"ضرائب المرتبات",withholding:"الخصم والتحصيل",stamp:"ضريبة الدمغة",other:"أخرى"};
const units=(value:string|number)=>{const [whole,fraction=""]=String(value).split(".");return BigInt(whole||"0")*10000n+BigInt(fraction.padEnd(4,"0").slice(0,4));};
const money=(value:bigint)=>`${value/10000n}.${String(value%10000n).padStart(4,"0")}`;
const rate=(value:string|number)=>{const [whole,fraction=""]=String(value).split(".");return `${whole}.${fraction.padEnd(4,"0").slice(0,4)}`;};

export default async function PortalTaxReturnDetailPage({params}:{params:Promise<{id:string}>}){
  const session=await getClientSession();
  if(!session) redirect("/portal/login?login=expired");
  if(!db) redirect("/portal/login");
  const [account]=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({mustChangePassword:clientUsers.mustChangePassword}).from(clientUsers).where(eq(clientUsers.id,session.userId)).limit(1));
  if(account?.mustChangePassword) redirect("/portal/change-password");
  const {id}=await params;
  const data=await withTenantScope(db,{userType:"client",clientId:session.clientId},async(tx)=>{
    const [row]=await tx.select().from(clientTaxReturns).where(and(
      eq(clientTaxReturns.id,id),eq(clientTaxReturns.clientId,session.clientId),eq(clientTaxReturns.clientVisible,true),
    )).limit(1);
    if(!row) return null;
    const lines=await tx.select().from(clientTaxReturnLines).where(and(
      eq(clientTaxReturnLines.returnId,row.id),eq(clientTaxReturnLines.clientId,session.clientId),
    )).orderBy(asc(clientTaxReturnLines.lineNo));
    return {row,lines};
  });
  if(!data) notFound();
  const totals=new Map<string,{taxable:bigint;tax:bigint}>();
  for(const line of data.lines){const current=totals.get(line.currencyCode)||{taxable:0n,tax:0n};current.taxable+=units(line.taxableAmount);current.tax+=units(line.taxAmount);totals.set(line.currencyCode,current);}
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-5xl"><Link href="/portal/tax-returns" className="text-sm text-[var(--blue)]">← الإقرارات الضريبية</Link>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">{types[data.row.returnType]||data.row.returnType}</h1><p className="mt-2 text-sm text-slate-500">الفترة {data.row.periodStart} إلى {data.row.periodEnd} · الاستحقاق {data.row.dueDate||"غير محدد"}</p><p className="mt-1 text-xs text-slate-400">{data.row.status==="submitted"?"تم تسجيل الإيداع الخارجي":"إقرار معتمد ومنشور"}</p></header>
    <section className="mt-6 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">بنود الإقرار</div>{data.lines.length?<div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">البند</th><th className="p-3">الوعاء</th><th className="p-3">النسبة</th><th className="p-3">الضريبة</th><th className="p-3">العملة</th></tr></thead><tbody>{data.lines.map(line=><tr key={line.id} className="border-t"><td className="p-3">{line.lineCode?line.lineCode+" — ":""}{line.description}</td><td className="p-3">{money(units(line.taxableAmount))}</td><td className="p-3">{rate(line.taxRate)}%</td><td className="p-3">{money(units(line.taxAmount))}</td><td className="p-3">{line.currencyCode}</td></tr>)}</tbody></table></div>:<p className="p-6 text-sm text-slate-500">لا توجد بنود منشورة.</p>}</section>
    {totals.size?<section className="mt-4 rounded-2xl border bg-white p-4"><h2 className="font-bold">الإجماليات حسب العملة</h2><div className="mt-3 grid gap-2 md:grid-cols-2">{Array.from(totals.entries()).map(([currency,total])=><div key={currency} className="rounded-xl bg-slate-50 p-3 text-sm"><p className="font-semibold">{currency}</p><p className="mt-1">الوعاء: {money(total.taxable)}</p><p>الضريبة: {money(total.tax)}</p></div>)}</div></section>:null}
    {data.row.submissionReference?<p className="mt-4 rounded-xl border bg-white p-4 text-sm">مرجع الإيداع الخارجي: {data.row.submissionReference}</p>:null}
    <p className="mt-4 text-xs leading-6 text-slate-500">هذا المحتوى نشره المكتب لحساب شركتك بعد المراجعة والاعتماد. للاستفسار أو طلب تصحيح، أرسل طلبًا إلى المكتب من خلال بوابة الطلبات.</p>
  </div></main>;
}
