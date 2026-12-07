import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clientUsers, departments, tasks } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getClientSession } from "@/lib/auth";

export default async function PortalTasksPage() {
  const session=await getClientSession();
  if(!session) redirect("/portal/login?login=expired");
  if(!db) redirect("/portal/login");
  const [account]=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({mustChangePassword:clientUsers.mustChangePassword}).from(clientUsers).where(eq(clientUsers.id,session.userId)).limit(1));
  if(account?.mustChangePassword) redirect("/portal/change-password");
  const rows=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({
    id:tasks.id,title:tasks.title,clientStatusLabel:tasks.clientStatusLabel,
    dueDate:tasks.dueDate,updatedAt:tasks.updatedAt,departmentName:departments.nameAr,
  }).from(tasks).innerJoin(departments,eq(tasks.departmentId,departments.id))
    .where(and(eq(tasks.clientId,session.clientId),eq(tasks.clientVisible,true)))
    .orderBy(desc(tasks.updatedAt)).limit(100));
  return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-5xl">
    <Link href="/portal" className="text-sm text-[var(--blue)]">← بوابة شركتك</Link>
    <header className="mt-4"><p className="text-sm text-slate-500">متابعة الأعمال المعتمدة للعرض</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">أعمال شركتك</h1><p className="mt-2 text-sm text-slate-500">تعرض هذه الصفحة المهام التي اعتمد المكتب إظهارها لحساب شركتك فقط.</p></header>
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
      <p className="text-sm text-slate-500">{rows.length} عمل متاح للعرض</p>
      {rows.length===0?<p className="mt-4 rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-500">لا توجد أعمال منشورة لحسابك حتى الآن.</p>:<div className="mt-3 divide-y divide-slate-100">{rows.map(row=><article key={row.id} className="py-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-bold text-[var(--navy)]">{row.title}</h2><p className="mt-1 text-xs text-slate-500">{row.departmentName}</p></div><span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-900">{row.clientStatusLabel||"قيد المتابعة"}</span></div><div className="mt-3 flex flex-wrap gap-5 text-xs text-slate-500"><span>آخر تحديث: {row.updatedAt.toLocaleDateString("ar-EG")}</span><span>الاستحقاق: {row.dueDate||"غير محدد"}</span></div></article>)}</div>}
    </section>
  </div></main>;
}
