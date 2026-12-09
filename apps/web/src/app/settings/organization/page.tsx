import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { requirePermission } from "@platform/auth/permissions";
import { departments, organizations, users } from "@platform/db/schema";
import { db } from "@platform/db/client";
import { getInternalSession } from "@/lib/auth";
import { createDepartment, saveOrganizationSettings, updateDepartment } from "./actions";
import { TelegramIntegrationPanel } from "./telegram-integration-panel";

const months = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];

export default async function OrganizationSettingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  const canManageOrganization = session.permissions.has("settings.manage");
  const canManageDepartments = session.permissions.has("settings.departments.manage");
  if (!canManageOrganization && !canManageDepartments) requirePermission(session, "settings.manage");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");

  const [organizationRows, departmentRows, activeUsers, query] = await Promise.all([
    db.select().from(organizations).limit(1),
    db.select().from(departments).orderBy(asc(departments.nameAr)),
    db.select({ id: users.id, fullName: users.fullName, departmentId: users.departmentId })
      .from(users).where(eq(users.status, "active")).orderBy(asc(users.fullName)),
    searchParams,
  ]);
  const organization = organizationRows[0];
  const usersByDepartment = new Map<string, typeof activeUsers>();
  for (const user of activeUsers) {
    if (!user.departmentId) continue;
    const group = usersByDepartment.get(user.departmentId) ?? [];
    group.push(user);
    usersByDepartment.set(user.departmentId, group);
  }

  return (
    <main className="min-h-screen px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <Link href="/dashboard" className="text-sm font-semibold text-[var(--blue)]">العودة إلى لوحة المكتب</Link>
        <Link href="/settings/subscriptions" className="ms-4 text-sm font-semibold text-[var(--blue)]">خطط واشتراكات العملاء</Link>
        <Link href="/settings/organization/history" className="ms-4 text-sm font-semibold text-[var(--blue)]">سجل تغييرات الأقسام</Link>
        <header className="mt-3">
          <h1 className="text-3xl font-bold text-[var(--navy)]">بيانات المؤسسة والأقسام</h1>
          <p className="mt-2 text-sm leading-7 text-slate-600">إعداد بيانات المكتب والسنة المالية والعملة، وإدارة الأقسام وربط مدير كل قسم بالموظف المسجل في النظام.</p>
        </header>

        {canManageOrganization && <TelegramIntegrationPanel />}

        {query.error && <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {query.error === "department-duplicate" ? "رمز القسم مستخدم بالفعل." : query.error === "manager" ? "يجب أن يكون مدير القسم موظفًا نشطًا ومُسندًا إلى القسم نفسه." : query.error === "manager-reassign" ? "يجب تعيين مدير آخر للقسم قبل نقل هذا الموظف إلى قسم مختلف." : "تعذر حفظ البيانات. راجع الحقول المطلوبة وحاول مرة أخرى."}
        </p>}
        {query.saved && <p className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم حفظ بيانات المؤسسة.</p>}
        {query.departmentCreated && <p className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم إنشاء القسم.</p>}
        {query.departmentUpdated && <p className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تحديث بيانات القسم.</p>}

        {canManageOrganization && <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-xl font-bold text-[var(--navy)]">بيانات المؤسسة</h2>
          <p className="mt-1 text-xs leading-6 text-slate-500">يُدار سجل مؤسسة واحد للمنصة. تُستخدم العملة والمنطقة الزمنية كقيم افتراضية، ولا تُغيّر بيانات العقود أو القيود السابقة.</p>
          <form action={saveOrganizationSettings} className="mt-5 grid gap-4 md:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">الاسم القانوني بالعربية *
              <input name="nameAr" required minLength={2} maxLength={180} defaultValue={organization?.nameAr ?? ""} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">الاسم بالإنجليزية
              <input name="nameEn" maxLength={180} defaultValue={organization?.nameEn ?? ""} dir="ltr" className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">الشكل القانوني
              <input name="legalForm" maxLength={120} defaultValue={organization?.legalForm ?? ""} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">الرقم الضريبي
              <input name="taxId" maxLength={80} defaultValue={organization?.taxId ?? ""} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">رقم السجل التجاري
              <input name="commercialRegNo" maxLength={80} defaultValue={organization?.commercialRegNo ?? ""} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">الهاتف
              <input name="phone" maxLength={40} defaultValue={organization?.phone ?? ""} dir="ltr" className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">البريد الإلكتروني
              <input name="email" type="email" maxLength={200} defaultValue={organization?.email ?? ""} dir="ltr" className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">الموقع الإلكتروني
              <input name="website" type="url" maxLength={200} defaultValue={organization?.website ?? ""} dir="ltr" className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">المحافظة
              <input name="addressGovernorate" maxLength={100} defaultValue={organization?.addressGovernorate ?? ""} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">المدينة
              <input name="addressCity" maxLength={100} defaultValue={organization?.addressCity ?? ""} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700 md:col-span-2">العنوان
              <input name="addressStreet" maxLength={240} defaultValue={organization?.addressStreet ?? ""} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">بداية السنة المالية
              <select name="fiscalYearStartMonth" defaultValue={String(organization?.fiscalYearStartMonth ?? 1)} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal">
                {months.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700">العملة الافتراضية (رمز ISO) *
              <input name="defaultCurrency" required minLength={3} maxLength={3} pattern="[A-Za-z]{3}" defaultValue={organization?.defaultCurrency ?? "EGP"} dir="ltr" className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal uppercase" />
            </label>
            <label className="text-sm font-semibold text-slate-700">المنطقة الزمنية *
              <input name="timezone" required minLength={3} maxLength={80} defaultValue={organization?.timezone ?? "Africa/Cairo"} dir="ltr" className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <div className="md:col-span-2 flex justify-end">
              <button className="rounded-xl bg-[var(--navy)] px-6 py-3 text-sm font-bold text-white">حفظ بيانات المؤسسة</button>
            </div>
          </form>
        </section>}

        {canManageDepartments && <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-xl font-bold text-[var(--navy)]">إدارة الأقسام</h2>
          <form action={createDepartment} className="mt-4 grid gap-3 md:grid-cols-[1fr_2fr_auto]">
            <label className="text-sm font-semibold text-slate-700">رمز القسم *
              <input name="code" required minLength={2} maxLength={40} pattern="[a-z][a-z0-9_-]*" placeholder="مثال: compliance" dir="ltr" className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">اسم القسم *
              <input name="nameAr" required minLength={2} maxLength={120} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <button className="self-end rounded-xl bg-[var(--blue)] px-5 py-3 text-sm font-bold text-white">إضافة قسم</button>
          </form>

          <div className="mt-6 space-y-4">
            {departmentRows.map((department) => {
              const departmentUsers = usersByDepartment.get(department.id) ?? [];
              return <article key={department.id} className="rounded-xl border border-slate-200 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-[var(--navy)]">{department.nameAr}</h3>
                    <p className="mt-1 text-xs text-slate-500" dir="ltr">{department.code}</p>
                  </div>
                  <span className={department.isActive ? "rounded-full bg-emerald-50 px-3 py-1 text-xs text-emerald-700" : "rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-500"}>{department.isActive ? "نشط" : "موقوف"}</span>
                </div>
                <form action={updateDepartment} className="grid gap-3 md:grid-cols-3">
                  <input type="hidden" name="departmentId" value={department.id} />
                  <label className="text-sm font-semibold text-slate-700">اسم القسم
                    <input name="nameAr" required minLength={2} maxLength={120} defaultValue={department.nameAr} className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal" />
                  </label>
                  <label className="text-sm font-semibold text-slate-700">مدير القسم
                    <select name="managerId" defaultValue={department.managerId ?? ""} disabled={!department.isActive} className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal disabled:bg-slate-100">
                      <option value="">بدون مدير</option>
                      {departmentUsers.map((user) => <option key={user.id} value={user.id}>{user.fullName}</option>)}
                    </select>
                  </label>
                  <label className="text-sm font-semibold text-slate-700">الحالة
                    <select name="isActive" defaultValue={String(department.isActive)} className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal">
                      <option value="true">نشط</option>
                      <option value="false">موقوف</option>
                    </select>
                  </label>
                  <div className="md:col-span-3 flex items-center justify-between gap-3">
                    <p className="text-xs text-slate-500">{departmentUsers.length} موظفًا مرتبطًا بالقسم</p>
                    <button className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-bold text-[var(--navy)]">حفظ القسم</button>
                  </div>
                </form>
              </article>;
            })}
            {departmentRows.length === 0 && <p className="text-sm text-slate-500">لا توجد أقسام بعد.</p>}
          </div>
        </section>}
      </div>
    </main>
  );
}
