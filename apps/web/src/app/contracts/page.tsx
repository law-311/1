import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq, isNull } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { clients, contracts } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const statusLabels: Record<string,string> = {draft:"مسودة",active:"ساري",expiring:"قارب على الانتهاء",expired:"منتهي",terminated:"مُنْهى",renewed:"مُجدد"};
export default async function ContractsPage() {
 const session=await getInternalSession(); if(!session) redirect("/login"); requirePermission(session,"contracts.view");
 const rows=db?await withTenantScope(db,{userType:"internal"},tx=>tx.select({id:contracts.id,contractNo:contracts.contractNo,clientId:contracts.clientId,clientName:clients.legalNameAr,startDate:contracts.startDate,endDate:contracts.endDate,status:contracts.status,feesAmount:contracts.feesAmount,currency:contracts.currency})
  .from(contracts).innerJoin(clients,eq(contracts.clientId,clients.id)).where(isNull(contracts.deletedAt)).orderBy(desc(contracts.createdAt)).limit(100)):[];
 return <main className="min-h-screen px-4 py-8"><div className="mx-auto max-w-6xl"><Link href="/dashboard" className="text-sm text-[var(--blue)]">لوحة التحكم</Link><header className="my-5 flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-3xl font-bold text-[var(--navy)]">العقود</h1><p className="mt-2 text-sm text-slate-500">العقود والارتباطات التعاقدية مع العملاء</p></div>{session.permissions.has("contracts.create")&&<Link href="/contracts/new" className="rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-bold text-white">+ عقد جديد</Link>}</header><section className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b border-slate-100 p-4 text-sm font-semibold">أحدث العقود · {rows.length} سجل</div>{rows.length===0?<p className="p-10 text-center text-sm text-slate-500">لا توجد عقود مسجلة حتى الآن.</p>:<div className="overflow-x-auto"><table className="w-full min-w-[760px] text-right text-sm"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-4">رقم العقد</th><th className="p-4">العميل</th><th className="p-4">الفترة</th><th className="p-4">القيمة</th><th className="p-4">الحالة</th><th className="p-4">التفاصيل</th></tr></thead><tbody>{rows.map(c=><tr key={c.id} className="border-t border-slate-100"><td className="p-4 font-mono text-xs">{c.contractNo}</td><td className="p-4 font-semibold">{c.clientName}</td><td className="p-4">{c.startDate} – {c.endDate}</td><td className="p-4">{Number(c.feesAmount).toLocaleString("ar-EG")} {c.currency}</td><td className="p-4">{statusLabels[c.status]||c.status}</td><td className="p-4"><Link className="font-semibold text-[var(--blue)]" href={`/contracts/${c.id}`}>فتح العقد ←</Link></td></tr>)}</tbody></table></div>}</section></div></main>;
}
