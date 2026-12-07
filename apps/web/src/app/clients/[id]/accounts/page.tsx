import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { clientUsers, clients } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { createPortalAccount, setPortalAccountStatus } from "./actions";

export default async function ClientAccountsPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{error?:string;created?:string;updated?:string}>}) {
 const session=await getInternalSession(); if(!session) redirect("/login?login=expired"); requirePermission(session,"clients.manage_accounts");
 if(!db) throw new Error("قاعدة البيانات غير متصلة");
 const {id}=await params; const query=await searchParams;
 const [client]=await withTenantScope(db,{userType:"internal"},tx=>tx.select({id:clients.id,code:clients.code,name:clients.legalNameAr,deletedAt:clients.deletedAt}).from(clients).where(eq(clients.id,id)).limit(1));
 if(!client) notFound();
 const accounts=await withTenantScope(db,{userType:"internal"},(tx)=>tx.select({
  id:clientUsers.id,fullName:clientUsers.fullName,username:clientUsers.username,email:clientUsers.email,
  phone:clientUsers.phone,isPrimary:clientUsers.isPrimary,status:clientUsers.status,
  mustChangePassword:clientUsers.mustChangePassword,lastLoginAt:clientUsers.lastLoginAt,
  canUpload:clientUsers.canUpload,canViewInvoices:clientUsers.canViewInvoices,canViewCases:clientUsers.canViewCases,
 }).from(clientUsers).where(eq(clientUsers.clientId,id)).orderBy(asc(clientUsers.createdAt)));
 const action=createPortalAccount.bind(null,id);
 const statusAction=setPortalAccountStatus.bind(null,id);
 return <main className="min-h-screen px-4 py-8"><div className="mx-auto max-w-5xl"><Link href={`/clients/${id}`} className="text-sm text-[var(--blue)]">← ملف العميل</Link><h1 className="mt-3 text-3xl font-bold text-[var(--navy)]">حسابات بوابة العميل</h1><p className="mt-2 text-sm text-slate-500">{client.name} · {client.code} · {client.deletedAt ? "عميل مؤرشف — جميع حسابات البوابة موقوفة" : "عميل نشط"}</p>
 {query.created==="1"&&<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم إنشاء الحساب. سلّم اسم المستخدم وكلمة المرور المؤقتة لصاحب الحساب عبر قناة آمنة؛ سيُطلب منه تغييرها عند أول دخول.</p>}
 {query.updated==="1"&&<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تحديث حالة الحساب.</p>}
 {query.error==="username"&&<p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">اسم المستخدم مستخدم بالفعل، اختر اسمًا آخر.</p>}
 {query.error==="validation"&&<p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">راجع البيانات، وتأكد أن كلمة المرور المؤقتة لا تقل عن 12 حرفًا.</p>}{query.error==="archived"&&<p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">لا يمكن تفعيل حساب بوابة لعميل مؤرشف. أعد تفعيل ملف العميل أولًا وفق إجراءات المكتب.</p>}
 {!client.deletedAt && <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">إنشاء حساب جديد</h2><p className="mt-1 text-xs leading-6 text-slate-500">كلمة المرور المؤقتة لا تُعرض مرة أخرى ولا تُحفظ كنص صريح. سلّمها للعميل خارج النظام.</p>
 <form action={action} className="mt-4 grid gap-4 sm:grid-cols-2"><label className="text-sm font-semibold">اسم صاحب الحساب *<input name="fullName" required minLength={2} maxLength={150} className="mt-2 w-full rounded-xl border border-slate-300 p-3 font-normal"/></label><label className="text-sm font-semibold">اسم المستخدم *<input name="username" required minLength={4} maxLength={60} pattern="[a-zA-Z0-9._-]+" autoComplete="off" className="mt-2 w-full rounded-xl border border-slate-300 p-3 font-normal"/></label><label className="text-sm font-semibold">البريد الإلكتروني<input name="email" type="email" className="mt-2 w-full rounded-xl border border-slate-300 p-3 font-normal"/></label><label className="text-sm font-semibold">الهاتف<input name="phone" maxLength={40} className="mt-2 w-full rounded-xl border border-slate-300 p-3 font-normal"/></label><label className="text-sm font-semibold sm:col-span-2">كلمة المرور المؤقتة *<input name="temporaryPassword" type="password" required minLength={12} maxLength={128} autoComplete="new-password" className="mt-2 w-full rounded-xl border border-slate-300 p-3 font-normal"/></label>
 <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">{[["isPrimary","حساب رئيسي"],["canUpload","السماح برفع المستندات"],["canViewInvoices","السماح بعرض الفواتير"],["canViewCases","السماح بعرض القضايا"]].map(([name,label])=><label key={name} className="flex items-center gap-2 text-sm"><input type="checkbox" name={name} value="yes" className="size-4"/> {label}</label>)}</div>
 <div className="sm:col-span-2 flex justify-end"><button className="rounded-xl bg-[var(--navy)] px-6 py-3 text-sm font-bold text-white">إنشاء الحساب</button></div></form></section>}
 <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">الحسابات المسجلة · {accounts.length}</h2>{accounts.length===0?<p className="mt-4 text-sm text-slate-500">لا توجد حسابات بوابة لهذا العميل.</p>:<div className="mt-3 divide-y divide-slate-100">{accounts.map(a=><article key={a.id} className="flex flex-wrap items-center justify-between gap-4 py-4"><div><p className="font-semibold">{a.fullName} {a.isPrimary&&<span className="text-xs text-[var(--blue)]">· رئيسي</span>}</p><p className="mt-1 text-sm text-slate-500" dir="ltr">{a.username} · {a.email||"لا يوجد بريد"}</p><p className="mt-1 text-xs text-slate-400">{a.status==="active"?"نشط":"موقوف"} · {a.mustChangePassword?"مطالب بتغيير كلمة المرور":"كلمة المرور محدثة"} · آخر دخول: {a.lastLoginAt?.toLocaleString("ar-EG")||"لم يسجل الدخول"}</p><p className="mt-1 text-xs text-slate-400">رفع مستندات: {a.canUpload?"نعم":"لا"} · فواتير: {a.canViewInvoices?"نعم":"لا"} · قضايا: {a.canViewCases?"نعم":"لا"}</p></div><form action={statusAction} className="flex items-center gap-2"><input type="hidden" name="accountId" value={a.id}/><input type="hidden" name="status" value={a.status==="active"?"suspended":"active"}/><button className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold">{a.status==="active"?"إيقاف الحساب":"تفعيل الحساب"}</button></form></article>)}</div>}</section></div></main>;
}
