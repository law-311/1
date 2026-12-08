import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clients, departments, legalCases, users } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";
import { createLegalCase } from "./actions";

const statusLabels:Record<string,string>={open:"منظورة",suspended:"موقوفة",reserved:"محجوزة للحكم",judgment_issued:"صدر فيها حكم",closed:"مغلقة"};
export default async function LegalCasesPage({searchParams}:{searchParams:Promise<{created?:string;error?:string;clientId?:string}>}) {
 const session=await getInternalSession(); if(!session) redirect("/login?login=expired");
 if(!session.permissions.has("legal.cases.view")&&!session.permissions.has("legal.cases.create")) redirect("/dashboard");
 if(!db) throw new Error("قاعدة البيانات غير متاحة");
 const query=await searchParams;
 const filterClientId = query.clientId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(query.clientId) ? query.clientId : undefined;
 const canViewCases = session.permissions.has("legal.cases.view");
 const [rows,clientRows,lawyers,selectedClient]=await withTenantScope(db,{userType:"internal"},tx=>Promise.all([
  canViewCases ? tx.select({id:legalCases.id,caseNo:legalCases.caseNo,caseType:legalCases.caseType,court:legalCases.court,subject:legalCases.subject,status:legalCases.status,nextHearingAt:legalCases.nextHearingAt,clientName:clients.tradeName,lawyerName:users.fullName})
   .from(legalCases).innerJoin(clients,eq(legalCases.clientId,clients.id)).leftJoin(users,eq(legalCases.assignedLawyerId,users.id))
   .where(filterClientId ? eq(legalCases.clientId,filterClientId) : undefined)
   .orderBy(desc(legalCases.createdAt)).limit(300) : Promise.resolve([]),
  tx.select({id:clients.id,name:clients.tradeName}).from(clients).where(and(eq(clients.status,"active"),isNull(clients.deletedAt))).orderBy(clients.tradeName).limit(500),
  tx.select({id:users.id,name:users.fullName}).from(users).innerJoin(departments,eq(users.departmentId,departments.id)).where(and(eq(users.status,"active"),eq(departments.code,"legal"))).orderBy(users.fullName).limit(200),
  filterClientId ? tx.select({id:clients.id,name:clients.tradeName}).from(clients).where(eq(clients.id,filterClientId)).limit(1) : Promise.resolve([]),
 ]));
 return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl">
 <Link href={filterClientId ? `/clients/${filterClientId}` : "/dashboard"} className="text-sm text-[var(--blue)]">← {filterClientId ? "ملف العميل" : "لوحة التحكم"}</Link>
 <header className="mt-4"><p className="text-sm text-slate-500">القسم القانوني</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">القضايا والجلسات</h1><Link href="/legal/portals" className="mt-3 inline-block text-sm font-semibold text-[var(--blue)]">البوابات الرسمية والمصادر القانونية ←</Link><p className="mt-2 text-sm text-slate-500">{selectedClient[0] ? `ملفات القضايا الخاصة بـ${selectedClient[0].name}` : "ملفات القضايا، المحاكم والدوائر، المحامي المسؤول، ومواعيد الجلسات القادمة."}</p></header>
 {query.created&&<p role="status" aria-live="polite" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تسجيل القضية بنجاح.</p>}
 {query.error&&<p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">تعذر حفظ البيانات. راجع الحقول المطلوبة.</p>}
 {session.permissions.has("legal.cases.create")&&<section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">فتح ملف قضية</h2>
 <form action={createLegalCase} className="mt-4 grid gap-3 md:grid-cols-2">
 <label className="grid gap-1 text-sm">العميل<select name="clientId" required defaultValue={filterClientId || ""} className="rounded-lg border border-slate-300 bg-white p-2.5"><option value="">اختر العميل</option>{clientRows.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
 <label className="grid gap-1 text-sm">نوع القضية<input name="caseType" required minLength={2} maxLength={80} placeholder="مدني، تجاري، عمالي..." className="rounded-lg border border-slate-300 p-2.5"/></label>
 <label className="grid gap-1 text-sm">المحكمة<input name="court" required maxLength={180} className="rounded-lg border border-slate-300 p-2.5"/></label>
 <label className="grid gap-1 text-sm">الدائرة<input name="circuit" maxLength={180} className="rounded-lg border border-slate-300 p-2.5"/></label>
 <label className="grid gap-1 text-sm">رقم القضية<input name="caseNumber" maxLength={80} className="rounded-lg border border-slate-300 p-2.5"/></label>
 <label className="grid gap-1 text-sm">السنة<input name="caseYear" type="number" min="1900" max="2200" className="rounded-lg border border-slate-300 p-2.5"/></label>
 <label className="grid gap-1 text-sm md:col-span-2">موضوع القضية<input name="subject" required minLength={3} maxLength={5000} className="rounded-lg border border-slate-300 p-2.5"/></label>
 <label className="grid gap-1 text-sm md:col-span-2">الخصوم وصفاتهم<textarea name="parties" rows={2} maxLength={5000} className="rounded-lg border border-slate-300 p-2.5"/></label>
 <label className="grid gap-1 text-sm">المحامي المسؤول<select name="assignedLawyerId" className="rounded-lg border border-slate-300 bg-white p-2.5"><option value="">يحدد لاحقًا</option>{lawyers.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label><label className="grid gap-1 text-sm">مرجع المصدر (رقم/رابط مستند)<input name="sourceReference" maxLength={2000} className="rounded-lg border border-slate-300 p-2.5"/></label>
 <div className="md:col-span-2"><button className="rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-bold text-white">إنشاء ملف القضية</button></div>
 </form></section>}
 <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b border-slate-100 p-4 font-semibold text-[var(--navy)]">{canViewCases ? `${rows.length} قضية` : "إدخال قضية جديدة"}</div>
 {!canViewCases ? <p className="p-10 text-center text-sm text-slate-500">لا تملك صلاحية عرض ملفات القضايا.</p> : rows.length===0?<p className="p-10 text-center text-sm text-slate-500">لا توجد قضايا مسجلة بعد.</p>:<><div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[900px] text-right text-sm"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-4">رقم الملف</th><th className="p-4">العميل</th><th className="p-4">النوع والمحكمة</th><th className="p-4">الموضوع</th><th className="p-4">المحامي</th><th className="p-4">الجلسة القادمة</th><th className="p-4">الحالة</th></tr></thead><tbody>{rows.map(c=><tr key={c.id} className="border-t border-slate-100"><td className="p-4 font-mono text-xs"><Link className="text-[var(--blue)]" href={`/legal/cases/${c.id}`}>{c.caseNo}</Link></td><td className="p-4">{c.clientName}</td><td className="p-4">{c.caseType}<br/><span className="text-xs text-slate-500">{c.court}</span></td><td className="p-4 max-w-sm">{c.subject}</td><td className="p-4">{c.lawyerName||"غير محدد"}</td><td className="p-4">{c.nextHearingAt||"—"}</td><td className="p-4">{statusLabels[c.status]||c.status}</td></tr>)}</tbody></table></div>
        <div className="grid gap-3 p-3 md:hidden">{rows.map(c=><article key={c.id} className="rounded-xl border border-slate-200 p-4"><div className="flex items-start justify-between gap-3"><Link className="font-mono text-sm font-semibold text-[var(--blue)]" href={`/legal/cases/${c.id}`}>{c.caseNo}</Link><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">{statusLabels[c.status]||c.status}</span></div><p className="mt-2 font-semibold text-[var(--navy)]">{c.subject}</p><dl className="mt-3 grid grid-cols-2 gap-3 text-sm"><div><dt className="text-xs text-slate-500">العميل</dt><dd className="mt-1">{c.clientName}</dd></div><div><dt className="text-xs text-slate-500">النوع والمحكمة</dt><dd className="mt-1">{c.caseType} · {c.court}</dd></div><div><dt className="text-xs text-slate-500">المحامي</dt><dd className="mt-1">{c.lawyerName||"غير محدد"}</dd></div><div><dt className="text-xs text-slate-500">الجلسة القادمة</dt><dd className="mt-1">{c.nextHearingAt||"—"}</dd></div></dl><Link href={`/legal/cases/${c.id}`} className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-[var(--navy)] px-4 py-2 text-sm font-bold text-white">فتح ملف القضية</Link></article>)}</div></>}
 </section>
 </div></main>;
}
