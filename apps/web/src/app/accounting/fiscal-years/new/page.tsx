import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, and, eq, isNull } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { clients } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { createFiscalYear } from "../../actions";
export default async function NewFiscalYearPage({searchParams}:{searchParams:Promise<{error?:string}>}) {
 const session=await getInternalSession(); if(!session) redirect("/login?login=expired"); requirePermission(session,"acc.fiscal_years.manage");
 if(!db) throw new Error("قاعدة البيانات غير متاحة");
 const [rows,q]=await Promise.all([withTenantScope(db,{userType:"internal"},tx=>tx.select({id:clients.id,code:clients.code,name:clients.tradeName,legal:clients.legalNameAr}).from(clients).where(and(eq(clients.status,"active"),isNull(clients.deletedAt))).orderBy(asc(clients.tradeName)).limit(500)),searchParams]);
 return <main dir="rtl" className="min-h-screen px-4 py-8"><div className="mx-auto max-w-2xl"><Link href="/accounting/fiscal-years">← السنوات المالية</Link><h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">إضافة سنة مالية</h1>{q.error&&<p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">راجع العميل والرمز والتواريخ؛ لا يسمح بتداخل السنوات للعميل.</p>}<form action={createFiscalYear} className="mt-6 space-y-4 rounded-2xl border bg-white p-5"><label className="block text-sm font-semibold">العميل<select name="clientId" required className="mt-2 w-full rounded-xl border p-3">{rows.map(c=><option key={c.id} value={c.id}>{c.code} — {c.name||c.legal}</option>)}</select></label><div className="grid gap-4 sm:grid-cols-2">{[["code","رمز السنة","FY-2026"],["name","اسم السنة","السنة المالية 2026"]].map(([n,l,p])=><label key={n} className="text-sm font-semibold">{l}<input name={n} required maxLength={160} placeholder={p} className="mt-2 w-full rounded-xl border p-3"/></label>)}<label className="text-sm font-semibold">من تاريخ<input type="date" name="startDate" required className="mt-2 w-full rounded-xl border p-3"/></label><label className="text-sm font-semibold">إلى تاريخ<input type="date" name="endDate" required className="mt-2 w-full rounded-xl border p-3"/></label></div><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isCurrent" value="true"/> السنة الحالية للعميل</label><button className="rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">حفظ السنة</button></form></div></main>;
}