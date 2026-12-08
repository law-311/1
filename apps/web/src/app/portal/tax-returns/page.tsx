import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getClientSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clientUsers, clientTaxReturns } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const types:Record<string,string>={vat:"القيمة المضافة",corporate_income:"ضريبة الدخل",payroll:"ضرائب المرتبات",withholding:"الخصم والتحصيل",stamp:"ضريبة الدمغة",other:"أخرى"};
const states:Record<string,string>={approved:"معتمد",submitted:"تم تسجيل الإيداع الخارجي"};

export default async function PortalTaxReturnsPage(){
  const session=await getClientSession();
  if(!session) redirect("/portal/login?login=expired");
  if(!db) redirect("/portal/login");
  const [account]=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({mustChangePassword:clientUsers.mustChangePassword}).from(clientUsers).where(eq(clientUsers.id,session.userId)).limit(1));
  if(account?.mustChangePassword) redirect("/portal/change-password");
  const rows=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({
    id:clientTaxReturns.id,type:clientTaxReturns.returnType,start:clientTaxReturns.periodStart,end:clientTaxReturns.periodEnd,
    due:clientTaxReturns.dueDate,status:clientTaxReturns.status,submittedAt:clientTaxReturns.submittedAt,
  }).from(clientTaxReturns).where(eq(clientTaxReturns.clientId,session.clientId)).orderBy(desc(clientTaxReturns.periodEnd)).limit(100));
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-5xl"><Link href="/portal" className="text-sm text-[var(--blue)]">← الصفحة الرئيسية</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">الإقرارات الضريبية المنشورة</h1><p className="mt-2 text-sm text-slate-500">تظهر هنا الإقرارات التي اعتمدها المكتب واختار نشرها لحساب شركتك فقط.</p>
    {rows.length?<div className="mt-6 overflow-hidden rounded-2xl border bg-white"><table className="w-full text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">النوع</th><th className="p-3">الفترة</th><th className="p-3">الاستحقاق</th><th className="p-3">الحالة</th><th className="p-3">التفاصيل</th></tr></thead><tbody>{rows.map(r=><tr key={r.id} className="border-t"><td className="p-3">{types[r.type]||r.type}</td><td className="p-3">{r.start} إلى {r.end}</td><td className="p-3">{r.due||"—"}</td><td className="p-3">{states[r.status]||r.status}</td><td className="p-3"><Link href={`/portal/tax-returns/${r.id}`} className="font-semibold text-[var(--blue)]">عرض ←</Link></td></tr>)}</tbody></table></div>:<p className="mt-6 rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">لا توجد إقرارات منشورة لحساب شركتك حتى الآن.</p>}
  </div></main>;
}
