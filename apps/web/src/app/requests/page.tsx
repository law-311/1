import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { clients, clientRequests, clientRequestMessages, departments, users } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";
import { updateClientRequest } from "./actions";

const statusLabels:Record<string,string>={new:"جديد",in_progress:"قيد المعالجة",waiting_client:"بانتظار العميل",resolved:"تمت المعالجة",closed:"مغلق"};
const departmentLabels:Record<string,string>={legal:"قانوني",accounting:"محاسبي",tax:"ضريبي",general:"عام"};
export default async function RequestsPage({searchParams}:{searchParams:Promise<{updated?:string;error?:string}>}) {
 const session=await getInternalSession();if(!session)redirect("/login?login=expired");
 requirePermission(session,"portal.requests.view");
 if(!db)throw new Error("قاعدة البيانات غير متاحة");
 const query=await searchParams;
 const [rows,assignees]=await Promise.all([withTenantScope(db,{userType:"internal"},tx=>tx.select({
  id:clientRequests.id,requestNo:clientRequests.requestNo,clientName:clients.tradeName,
  clientId:clientRequests.clientId,subject:clientRequests.subject,body:clientRequests.body,assignedToName:users.fullName,
  department:clientRequests.department,status:clientRequests.status,assignedTo:clientRequests.assignedTo,createdAt:clientRequests.createdAt,
 }).from(clientRequests).innerJoin(clients,eq(clientRequests.clientId,clients.id)).leftJoin(users,eq(clientRequests.assignedTo,users.id)).orderBy(desc(clientRequests.createdAt)).limit(200)),db.select({id:users.id,fullName:users.fullName,departmentCode:departments.code}).from(users).innerJoin(departments,eq(users.departmentId,departments.id)).where(and(eq(users.status,"active"),eq(departments.isActive,true)))]);
 const messages=rows.length?await withTenantScope(db,{userType:"internal"},tx=>tx.select({
  id:clientRequestMessages.id,requestId:clientRequestMessages.requestId,authorType:clientRequestMessages.authorType,
  body:clientRequestMessages.body,createdAt:clientRequestMessages.createdAt,
 }).from(clientRequestMessages).orderBy(desc(clientRequestMessages.createdAt)).limit(1000)):[];
 return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl"><Link href="/dashboard" className="text-sm text-[var(--blue)]">← لوحة التحكم</Link>
 <header className="mt-4"><p className="text-sm text-slate-500">إدارة علاقات العملاء</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">طلبات العملاء</h1><p className="mt-2 text-sm text-slate-500">صندوق موحد لطلبات البوابة ومتابعة الردود والحالات.</p></header>
 {query.updated&&<p role="status" aria-live="polite" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تحديث الطلب.</p>}{query.error&&<p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{query.error==="assignee"?"الموظف المحدد غير نشط أو لا يتبع القسم المختص.":"تعذر حفظ التعديل؛ راجع البيانات وحاول مرة أخرى."}</p>}
 <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5"><p className="text-sm text-slate-500">إجمالي الطلبات: {rows.length}</p>
 {rows.length===0?<p className="mt-4 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">لا توجد طلبات واردة.</p>:<div className="mt-3 divide-y divide-slate-100">{rows.map(r=><article key={r.id} className="py-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-xs text-slate-400">{r.requestNo} · {departmentLabels[r.department]||r.department}</p><h2 className="mt-1 text-lg font-bold text-[var(--navy)]">{r.subject}</h2><p className="mt-1 text-sm text-slate-500">{r.clientName} · {r.createdAt.toLocaleString("ar-EG")}</p><p className="mt-1 text-xs text-slate-500">المسؤول الحالي: {r.assignedToName||"لم يُعيّن بعد"}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{statusLabels[r.status]||r.status}</span></div>
 <div className="mt-3 space-y-2">{messages.filter(m=>m.requestId===r.id).reverse().map(m=><div key={m.id} className={m.authorType==="internal"?"ml-5 rounded-xl bg-slate-50 p-3":"mr-5 rounded-xl bg-blue-50 p-3"}><p className="text-xs font-semibold text-slate-500">{m.authorType==="internal"?"رد المكتب":"رسالة العميل"} · {m.createdAt.toLocaleString("ar-EG")}</p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">{m.body}</p></div>)}</div>
 {session.permissions.has("portal.requests.respond")?<form action={updateClientRequest} className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-2"><input type="hidden" name="requestId" value={r.id}/><select name="assignedTo" defaultValue={r.assignedTo||""} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="">بدون مسؤول</option>{assignees.filter(u=>r.department==="general"||u.departmentCode===r.department).map(u=><option key={u.id} value={u.id}>{u.fullName}</option>)}</select><select name="status" defaultValue={r.status} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">{Object.entries(statusLabels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select><input name="body" maxLength={10000} placeholder="رد اختياري للعميل..." className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"/><button className="rounded-lg bg-[var(--navy)] px-4 py-2 text-sm font-semibold text-white sm:col-span-2">حفظ وإرسال</button></form>:<p className="mt-3 text-xs text-slate-400">لديك صلاحية العرض فقط.</p>}
 </article>)}</div>}</section></div></main>;
}
