import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db } from "@platform/db/client";
import { departments, services } from "@platform/db/schema";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { createService, toggleService, updateService } from "./actions";

const units: Record<string, string> = {
  monthly: "شهري", quarterly: "ربع سنوي", annually: "سنوي",
  one_time: "مرة واحدة", hourly: "بالساعة", custom: "حسب الاتفاق",
};

export default async function ServicesPage({ searchParams }: { searchParams: Promise<{ error?: string; created?: string; updated?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("services.view") && !session.permissions.has("services.manage")) redirect("/dashboard?error=forbidden");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");
  const [rows, departmentRows, query] = await Promise.all([
    db.select({ id: services.id, code: services.code, nameAr: services.nameAr, departmentId: services.departmentId,
      departmentName: departments.nameAr, description: services.description, defaultPrice: services.defaultPrice,
      billingUnit: services.billingUnit, isActive: services.isActive })
      .from(services).leftJoin(departments, eq(services.departmentId, departments.id)).orderBy(asc(services.nameAr)),
    db.select({ id: departments.id, nameAr: departments.nameAr }).from(departments)
      .where(eq(departments.isActive, true)).orderBy(asc(departments.nameAr)),
    searchParams,
  ]);
  const canManage = session.permissions.has("services.manage");
  return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <Link href="/dashboard" className="text-sm text-[var(--blue)]">← لوحة التشغيل</Link>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">كتالوج الخدمات</h1><p className="mt-2 text-sm text-slate-500">إدارة الخدمات التي يمكن ربطها بعقود العملاء، مع الاحتفاظ بالخدمات المرتبطة بالعقود السابقة.</p></header>
    {query.error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{query.error === "duplicate" ? "رمز الخدمة مستخدم بالفعل." : query.error === "not-found" ? "الخدمة غير موجودة." : "راجع البيانات المدخلة."}</p>}
    {query.created === "1" && <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تمت إضافة الخدمة.</p>}
    {query.updated === "1" && <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تحديث الخدمة.</p>}
    {canManage && <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">إضافة خدمة جديدة</h2><form action={createService} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <label className="text-sm font-semibold">رمز الخدمة *<input name="code" required maxLength={40} pattern="[A-Za-z0-9][A-Za-z0-9_-]{1,39}" className="mt-1 w-full rounded-xl border border-slate-300 p-3" placeholder="LEGAL-CONSULT"/></label>
      <label className="text-sm font-semibold">اسم الخدمة *<input name="nameAr" required minLength={2} maxLength={200} className="mt-1 w-full rounded-xl border border-slate-300 p-3"/></label>
      <label className="text-sm font-semibold">القسم<select name="departmentId" className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3"><option value="">غير محدد</option>{departmentRows.map(d=><option key={d.id} value={d.id}>{d.nameAr}</option>)}</select></label>
      <label className="text-sm font-semibold">السعر الافتراضي<input name="defaultPrice" type="number" min="0" step="0.01" className="mt-1 w-full rounded-xl border border-slate-300 p-3"/></label>
      <label className="text-sm font-semibold">وحدة الفوترة<select name="billingUnit" className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3">{Object.entries(units).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      <label className="text-sm font-semibold sm:col-span-2 lg:col-span-3">الوصف<textarea name="description" maxLength={2000} rows={2} className="mt-1 w-full rounded-xl border border-slate-300 p-3"/></label>
      <div className="sm:col-span-2 lg:col-span-3"><button className="rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-bold text-white">إضافة الخدمة</button></div>
    </form></section>}
    <section className="mt-6 space-y-4">{rows.length === 0 ? <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">لا توجد خدمات مسجلة.</p> : rows.map(service => <article key={service.id} className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-xs text-slate-400">{service.code}</p><h2 className="mt-1 font-bold text-[var(--navy)]">{service.nameAr}</h2><p className="mt-1 text-xs text-slate-500">{service.departmentName || "دون قسم"} · {units[service.billingUnit] || service.billingUnit} · {service.defaultPrice ? Number(service.defaultPrice).toLocaleString("ar-EG") : "لا يوجد سعر افتراضي"}</p>{service.description && <p className="mt-2 text-sm text-slate-600">{service.description}</p>}</div><span className={service.isActive ? "rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700" : "rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600"}>{service.isActive ? "نشطة" : "موقوفة"}</span></div>
      {canManage && <div className="mt-4 border-t border-slate-100 pt-4"><details><summary className="cursor-pointer text-sm font-semibold text-[var(--blue)]">تعديل بيانات الخدمة</summary><form action={updateService} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><input type="hidden" name="serviceId" value={service.id}/><label className="text-sm font-semibold">رمز الخدمة<input name="code" required maxLength={40} defaultValue={service.code} className="mt-1 w-full rounded-xl border border-slate-300 p-3"/></label><label className="text-sm font-semibold">اسم الخدمة<input name="nameAr" required minLength={2} maxLength={200} defaultValue={service.nameAr} className="mt-1 w-full rounded-xl border border-slate-300 p-3"/></label><label className="text-sm font-semibold">القسم<select name="departmentId" defaultValue={service.departmentId || ""} className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3"><option value="">غير محدد</option>{departmentRows.map(d=><option key={d.id} value={d.id}>{d.nameAr}</option>)}</select></label><label className="text-sm font-semibold">السعر الافتراضي<input name="defaultPrice" type="number" min="0" step="0.01" defaultValue={service.defaultPrice || ""} className="mt-1 w-full rounded-xl border border-slate-300 p-3"/></label><label className="text-sm font-semibold">وحدة الفوترة<select name="billingUnit" defaultValue={service.billingUnit} className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3">{Object.entries(units).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label className="text-sm font-semibold sm:col-span-2 lg:col-span-3">الوصف<textarea name="description" maxLength={2000} rows={2} defaultValue={service.description || ""} className="mt-1 w-full rounded-xl border border-slate-300 p-3"/></label><div className="sm:col-span-2 lg:col-span-3"><button className="rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-bold text-white">حفظ التعديلات</button></div></form></details><form action={toggleService} className="mt-3"><input type="hidden" name="serviceId" value={service.id}/><button className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold">{service.isActive ? "إيقاف الخدمة عن العقود الجديدة" : "إعادة تفعيل الخدمة"}</button></form></div>}
    </article>)}</section>
  </div></main>;
}
