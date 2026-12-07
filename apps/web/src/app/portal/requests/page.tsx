import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clientRequests, clientRequestMessages, clientUsers } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getClientSession } from "@/lib/auth";
import { createClientRequest, replyToClientRequest } from "./actions";

const statusLabels:Record<string,string>={new:"جديد",in_progress:"قيد المعالجة",waiting_client:"بانتظار ردكم",resolved:"تمت المعالجة",closed:"مغلق"};
const departmentLabels:Record<string,string>={legal:"قانوني",accounting:"محاسبي",tax:"ضريبي",general:"عام"};
export default async function PortalRequestsPage({searchParams}:{searchParams:Promise<{created?:string;replied?:string;error?:string}>}) {
  const session=await getClientSession();
  if(!session) redirect("/portal/login?login=expired");
  if(!db) redirect("/portal/login");
  const query=await searchParams;
  const [account]=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({mustChangePassword:clientUsers.mustChangePassword}).from(clientUsers).where(eq(clientUsers.id,session.userId)).limit(1));
  if(account?.mustChangePassword) redirect("/portal/change-password");
  const rows=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({
    id:clientRequests.id,requestNo:clientRequests.requestNo,subject:clientRequests.subject,
    department:clientRequests.department,status:clientRequests.status,createdAt:clientRequests.createdAt,
  }).from(clientRequests).where(eq(clientRequests.clientId,session.clientId)).orderBy(desc(clientRequests.createdAt)).limit(100));
  const messages=rows.length?await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({
    id:clientRequestMessages.id,requestId:clientRequestMessages.requestId,
    authorType:clientRequestMessages.authorType,body:clientRequestMessages.body,createdAt:clientRequestMessages.createdAt,
  }).from(clientRequestMessages).innerJoin(clientRequests,eq(clientRequestMessages.requestId,clientRequests.id))
    .where(eq(clientRequests.clientId,session.clientId)).orderBy(desc(clientRequestMessages.createdAt)).limit(500)):[];
  return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-4xl">
    <Link href="/portal" className="text-sm text-[var(--blue)]">← الصفحة الرئيسية</Link>
    <header className="mt-4"><p className="text-sm text-slate-500">بوابة العميل</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">طلبات شركتك</h1><p className="mt-2 text-sm text-slate-500">أرسل استفسارًا أو طلب خدمة، وتابع ردود فريق المكتب من مكان واحد.</p></header>
    {query.created&&<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تسجيل طلبك وإرساله إلى المكتب.</p>}
    {query.replied&&<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم إرسال ردك إلى فريق المكتب.</p>}
    {query.error&&<p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">راجع البيانات: الموضوع 3 أحرف على الأقل والتفاصيل 5 أحرف على الأقل.</p>}
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">إنشاء طلب جديد</h2>
      <form action={createClientRequest} className="mt-4 grid gap-3">
        <label className="grid gap-1 text-sm font-medium">موضوع الطلب<input name="subject" required minLength={3} maxLength={180} className="rounded-xl border border-slate-300 px-3 py-2"/></label>
        <label className="grid gap-1 text-sm font-medium">القسم<select name="department" className="rounded-xl border border-slate-300 px-3 py-2"><option value="general">عام</option><option value="legal">قانوني</option><option value="accounting">محاسبي</option><option value="tax">ضريبي</option></select></label>
        <label className="grid gap-1 text-sm font-medium">التفاصيل<textarea name="body" required minLength={5} maxLength={10000} rows={4} className="rounded-xl border border-slate-300 px-3 py-2"/></label>
        <button className="w-fit rounded-xl bg-[var(--navy)] px-5 py-2.5 text-sm font-semibold text-white">إرسال الطلب</button>
      </form>
    </section>
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">سجل الطلبات ({rows.length})</h2>
      {rows.length===0?<p className="mt-4 rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">لم ترسل أي طلب حتى الآن.</p>:<div className="mt-3 divide-y divide-slate-100">{rows.map(r=><article key={r.id} className="py-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-mono text-xs text-slate-400">{r.requestNo} · {departmentLabels[r.department]||r.department}</p><h3 className="mt-1 font-semibold text-[var(--navy)]">{r.subject}</h3><p className="mt-1 text-xs text-slate-400">{r.createdAt.toLocaleString("ar-EG")}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{statusLabels[r.status]||r.status}</span></div>
        <div className="mt-3 space-y-2">{messages.filter(m=>m.requestId===r.id).reverse().map(m=><div key={m.id} className={m.authorType==="client"?"mr-5 rounded-xl bg-slate-50 p-3":"ml-5 rounded-xl bg-blue-50 p-3"}><p className="text-xs font-semibold text-slate-500">{m.authorType==="client"?"رسالتك":"رد المكتب"} · {m.createdAt.toLocaleString("ar-EG")}</p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700">{m.body}</p></div>)}</div>
        {r.status!=="closed"&&<form action={replyToClientRequest} className="mt-3 flex flex-col gap-2 sm:flex-row"><input type="hidden" name="requestId" value={r.id}/><textarea name="body" required maxLength={10000} rows={2} placeholder="اكتب ردًا أو أضف معلومات..." className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"/><button className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold">إرسال رد</button></form>}
      </article>)}</div>}
    </section>
  </div></main>;
}
