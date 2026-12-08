import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clientUsers, clients, contractAnnexes, contracts, contractServices, services } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getClientSession } from "@/lib/auth";
import { portalLogout } from "./login/actions";

const contractLabels:Record<string,string>={active:"ساري",expiring:"قارب على الانتهاء",expired:"منتهي",terminated:"مُنْهى",renewed:"مُجدد"};
export default async function PortalHomePage() {
 const session=await getClientSession(); if(!session) redirect("/portal/login?login=expired"); if(!db) redirect("/portal/login?login=expired");
 const [client]=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({
  tradeName:clients.tradeName,legalName:clients.legalNameAr,code:clients.code,
 }).from(clients).where(eq(clients.id,session.clientId)).limit(1));
 if(!client) redirect("/portal/login?login=expired");
 const [account]=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({
  mustChangePassword:clientUsers.mustChangePassword,fullName:clientUsers.fullName,
 }).from(clientUsers).where(eq(clientUsers.id,session.userId)).limit(1));
 if(account?.mustChangePassword) redirect("/portal/change-password");
 const contractRows=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({
  id:contracts.id,contractNo:contracts.contractNo,startDate:contracts.startDate,endDate:contracts.endDate,
  status:contracts.status,scopeOfWork:contracts.scopeOfWork,feesAmount:contracts.feesAmount,currency:contracts.currency,
  serviceName:services.nameAr,serviceFee:contractServices.feeAmount,serviceNote:contractServices.scopeNote,
 }).from(contracts).innerJoin(contractServices,eq(contractServices.contractId,contracts.id))
  .innerJoin(services,eq(services.id,contractServices.serviceId))
  .where(and(eq(contracts.clientId,session.clientId),ne(contracts.status,"draft")))
  .orderBy(desc(contracts.startDate)).limit(100));
 const annexRows=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({
  id:contractAnnexes.id,contractId:contractAnnexes.contractId,annexNo:contractAnnexes.annexNo,
  title:contractAnnexes.title,content:contractAnnexes.content,approvedAt:contractAnnexes.approvedAt,
 }).from(contractAnnexes).innerJoin(contracts,eq(contractAnnexes.contractId,contracts.id)).where(and(eq(contracts.clientId,session.clientId),eq(contractAnnexes.status,"approved"))).orderBy(desc(contractAnnexes.createdAt)).limit(100));
 return <main className="min-h-screen px-5 py-10"><div className="mx-auto max-w-5xl"><header className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-sm text-slate-500">بوابة العميل</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">{client.tradeName}</h1><p className="mt-2 text-sm text-slate-500">{client.legalName} · {client.code}</p><p className="mt-1 text-xs text-slate-400">مرحبًا {account?.fullName||""}</p></div><form action={portalLogout}><button className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold">تسجيل الخروج</button></form></header>
 <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold text-[var(--navy)]">عقود وخدمات شركتك</h2><p className="mt-1 text-sm text-slate-500">العقود التي اعتمدها المكتب فقط؛ المسودات الداخلية لا تظهر في البوابة.</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{contractRows.length} خدمة مرتبطة</span></div>
 {contractRows.length===0?<p className="mt-5 rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">لا توجد عقود معتمدة متاحة للعرض حتى الآن.</p>:<div className="mt-4 space-y-4">{contractRows.map((row)=><article key={row.id+row.serviceName} className="rounded-xl border border-slate-200 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-xs text-slate-400">{row.contractNo}</p><h3 className="mt-1 font-bold text-[var(--navy)]">{row.serviceName}</h3></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{contractLabels[row.status]||row.status}</span></div><p className="mt-3 text-sm leading-7 text-slate-600">{row.scopeOfWork}</p><div className="mt-3 grid gap-2 border-t border-slate-100 pt-3 text-sm sm:grid-cols-3"><p><span className="text-xs text-slate-400">الفترة</span><br/>{row.startDate} — {row.endDate}</p><p><span className="text-xs text-slate-400">قيمة العقد</span><br/>{Number(row.feesAmount).toLocaleString("ar-EG")} {row.currency}</p><p><span className="text-xs text-slate-400">قيمة الخدمة</span><br/>{Number(row.serviceFee).toLocaleString("ar-EG")} {row.currency}</p></div>{row.serviceNote&&<p className="mt-2 text-xs text-slate-500">{row.serviceNote}</p>}{annexRows.filter(a=>a.contractId===row.id).map(a=><div key={a.id} className="mt-3 rounded-lg bg-blue-50 p-3"><p className="text-xs font-semibold text-blue-900">ملحق معتمد · {a.annexNo} · {a.title}</p><p className="mt-1 whitespace-pre-wrap text-sm text-blue-900">{a.content}</p></div>)}</article>)}</div>}</section>
 <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-6"><h2 className="font-bold text-[var(--navy)]">متابعة الأعمال</h2><p className="mt-2 text-sm leading-7 text-slate-600">تابع الأعمال التي اعتمد المكتب إظهارها لحساب شركتك، مع الحالة المبسطة وآخر تحديث.</p><Link href="/portal/tasks" className="mt-4 inline-flex rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-semibold text-white">متابعة أعمال شركتك</Link></section><section className="mt-5 rounded-2xl border border-slate-200 bg-white p-6"><h2 className="font-bold text-[var(--navy)]">القضايا المعروضة</h2><p className="mt-2 text-sm leading-7 text-slate-600">اطّلع على القضايا التي اختار المكتب إتاحتها لحساب شركتك ومواعيد جلساتها المنشورة.</p><Link href="/portal/cases" className="mt-4 inline-flex rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-semibold text-white">متابعة القضايا</Link></section><section className="mt-5 rounded-2xl border border-slate-200 bg-white p-6"><h2 className="font-bold text-[var(--navy)]">التواصل مع المكتب</h2><p className="mt-2 text-sm leading-7 text-slate-600">أرسل طلبًا جديدًا أو تابع الردود وحالة الطلبات السابقة.</p><Link href="/portal/requests" className="mt-4 inline-flex rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-semibold text-white">طلبات شركتك</Link></section><section className="mt-5 rounded-2xl border border-slate-200 bg-white p-6"><h2 className="font-bold text-[var(--navy)]">مساحة شركتك</h2><p className="mt-2 text-sm leading-7 text-slate-600">يمكنك الوصول إلى المستندات التي اعتمدها المكتب ونشرها لحسابك من المساحة المخصصة أدناه.</p><Link href="/portal/documents" className="mt-4 inline-flex rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-semibold text-white">فتح مستندات شركتك</Link></section></div></main>;
}
