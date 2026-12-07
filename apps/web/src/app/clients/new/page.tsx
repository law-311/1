import Link from "next/link";
import { redirect } from "next/navigation";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { createClient } from "../actions";
import { asc, eq } from "drizzle-orm";
import { db } from "@platform/db/client";
import { users } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

export default async function NewClientPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  requirePermission(session, "clients.create");
  const params = await searchParams;
  const managers = db ? await withTenantScope(db, { userType: "internal" }, (tx) => tx.select({ id: users.id, fullName: users.fullName }).from(users).where(eq(users.status, "active")).orderBy(asc(users.fullName))) : [];
  return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-3xl">
    <Link href="/clients" className="text-sm text-[var(--blue)]">← قائمة العملاء</Link>
    <h1 className="mt-3 text-3xl font-bold text-[var(--navy)]">إضافة عميل جديد</h1>
    <p className="mt-2 text-sm text-slate-500">تسجيل البيانات الأساسية والضريبية للشركة. يبدأ السجل بحالة «محتمل» إلى حين استكمال التعاقد.</p>
    {params.error === "validation" && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">يرجى مراجعة الحقول المطلوبة وصحة البريد الإلكتروني والتواريخ.</p>}{params.error === "manager" && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">الموظف المسؤول المحدد غير نشط أو غير موجود.</p>}
    <form action={createClient} className="mt-6 space-y-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
      <section><h2 className="mb-4 font-bold text-[var(--navy)]">البيانات الأساسية</h2><div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold">الاسم القانوني بالعربية *<input name="legalNameAr" required minLength={2} maxLength={200} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
        <label className="text-sm font-semibold">الاسم القانوني بالإنجليزية<input name="legalNameEn" maxLength={200} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
        <label className="text-sm font-semibold">الاسم التجاري *<input name="tradeName" required minLength={2} maxLength={200} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
        <label className="text-sm font-semibold">الشكل القانوني *<select name="legalForm" required className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 font-normal"><option value="">اختر الشكل القانوني</option><option>منشأة فردية</option><option>شركة ذات مسؤولية محدودة</option><option>شركة مساهمة</option><option>شركة تضامن</option><option>شركة توصية بسيطة</option><option>أخرى</option></select></label>
        <label className="text-sm font-semibold">النشاط<input name="activity" maxLength={300} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
      </div></section>
      <section><h2 className="mb-4 font-bold text-[var(--navy)]">بيانات التسجيل</h2><div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold">رقم السجل التجاري<input name="commercialRegNo" maxLength={80} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
        <label className="text-sm font-semibold">تاريخ انتهاء السجل التجاري<input name="commercialRegExpiry" type="date" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
        <label className="text-sm font-semibold">رقم التسجيل الضريبي<input name="taxRegNo" maxLength={80} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
        <label className="text-sm font-semibold">رقم تسجيل القيمة المضافة<input name="vatRegNo" maxLength={80} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
      </div></section>
      <section><h2 className="mb-4 font-bold text-[var(--navy)]">إدارة العلاقة مع العميل</h2><div className="grid gap-4 sm:grid-cols-2"><label className="text-sm font-semibold">مسؤول الحساب<select name="accountManagerId" defaultValue="" className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 font-normal"><option value="">بدون مسؤول محدد</option>{managers.map((manager)=><option key={manager.id} value={manager.id}>{manager.fullName}</option>)}</select></label><label className="text-sm font-semibold">تاريخ بدء التعامل<input name="clientSince" type="date" className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label><label className="text-sm font-semibold sm:col-span-2">ملخص الخدمات الحالية<textarea name="servicesSummary" rows={3} maxLength={3000} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label></div></section>
      <section><h2 className="mb-4 font-bold text-[var(--navy)]">التواصل والعنوان</h2><div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-semibold">الهاتف<input name="phone" maxLength={40} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
        <label className="text-sm font-semibold">البريد الإلكتروني<input name="email" type="email" maxLength={200} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
        <label className="text-sm font-semibold">المحافظة<input name="addressGovernorate" maxLength={100} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
        <label className="text-sm font-semibold">المدينة<input name="addressCity" maxLength={100} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
        <label className="text-sm font-semibold sm:col-span-2">العنوان التفصيلي<input name="addressStreet" maxLength={300} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal" /></label>
      </div></section>
      <div className="flex flex-wrap justify-end gap-3 border-t border-slate-100 pt-5"><Link href="/clients" className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold">إلغاء</Link><button type="submit" className="rounded-xl bg-[var(--navy)] px-6 py-3 text-sm font-bold text-white">حفظ العميل</button></div>
    </form>
  </div></main>;
}
