import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq, ne } from "drizzle-orm";
import { requirePermission } from "@platform/auth/permissions";
import { departments, roles, userRoles, users } from "@platform/db/schema";
import { db } from "@platform/db/client";
import { getInternalSession } from "@/lib/auth";
import { createInternalUser, resetInternalUserPassword, setInternalUserStatus, updateInternalUser } from "./actions";

export default async function InternalUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; created?: string; updated?: string; passwordReset?: string }>;
}) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  requirePermission(session, "settings.users.manage");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");

  const [userRows, roleRows, departmentRows, assignments, protectedAssignments, query] = await Promise.all([
    db.select({
      id: users.id, fullName: users.fullName, email: users.email, phone: users.phone,
      jobTitle: users.jobTitle, departmentId: users.departmentId, status: users.status,
      mustChangePassword: users.mustChangePassword, lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
    }).from(users).orderBy(asc(users.fullName)),
    db.select({ id: roles.id, code: roles.code, nameAr: roles.nameAr })
      .from(roles).where(and(eq(roles.scope, "internal"), ne(roles.code, "super_admin"))).orderBy(asc(roles.nameAr)),
    db.select({ id: departments.id, nameAr: departments.nameAr, isActive: departments.isActive })
      .from(departments).orderBy(asc(departments.nameAr)),
    db.select({ userId: userRoles.userId, roleId: userRoles.roleId }).from(userRoles),
    db.select({ userId: userRoles.userId }).from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id)).where(eq(roles.code, "super_admin")),
    searchParams,
  ]);

  const userRoleMap = new Map<string, Set<string>>();
  for (const assignment of assignments) {
    const set = userRoleMap.get(assignment.userId) ?? new Set<string>();
    set.add(assignment.roleId);
    userRoleMap.set(assignment.userId, set);
  }
  const departmentNames = new Map(departmentRows.map((item) => [item.id, item.nameAr]));
  const protectedUserIds = new Set(protectedAssignments.map((item) => item.userId));

  return (
    <main className="min-h-screen px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <Link href="/dashboard" className="text-sm font-semibold text-[var(--blue)]">العودة إلى لوحة المكتب</Link>
        <header className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold text-[var(--navy)]">إدارة الموظفين والمستخدمين</h1>
            <p className="mt-2 text-sm text-slate-600">حسابات فريق المؤسسة مستقلة تمامًا عن حسابات بوابة العملاء.</p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">{userRows.length} حسابًا داخليًا</span>
        </header>

        {query.error && <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {query.error === "email" ? "البريد الإلكتروني مستخدم بالفعل." : query.error === "self" ? "لا يمكن تغيير صلاحيات حسابك أو إيقافه من هذه الشاشة." : query.error === "assignment" ? "القسم أو الدور المحدد غير صالح." : query.error === "protected" ? "حساب المدير العام محمي ولا يمكن إيقافه أو تعديل أدواره من هنا." : query.error === "department-manager" ? "عيّن مديرًا آخر للقسم قبل إيقاف حساب هذا الموظف." : "راجع البيانات المطلوبة وحاول مرة أخرى."}
        </p>}
        {query.created && <p className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم إنشاء حساب الموظف. سلّم بيانات الدخول المؤقتة عبر قناة آمنة، وسيُطلب منه تغيير كلمة المرور عند أول دخول.</p>}
        {query.updated && <p className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تحديث بيانات الحساب وصلاحياته.</p>}
        {query.passwordReset && <p className="mt-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تمت إعادة تعيين كلمة المرور وإلغاء الجلسات النشطة. سلّم كلمة المرور المؤقتة عبر قناة آمنة.</p>}

        <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-[var(--navy)]">إنشاء حساب موظف</h2>
          <p className="mt-1 text-xs leading-6 text-slate-500">كلمة المرور تُخزن مشفرة باستخدام Argon2id ولا تُعرض مرة أخرى. الحد الأدنى 12 حرفًا.</p>
          <form action={createInternalUser} className="mt-4 grid gap-4 md:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">الاسم الكامل *
              <input name="fullName" required minLength={2} maxLength={150} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">البريد الإلكتروني *
              <input name="email" type="email" required maxLength={200} autoComplete="off" className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" dir="ltr" />
            </label>
            <label className="text-sm font-semibold text-slate-700">رقم الهاتف
              <input name="phone" maxLength={40} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">المسمى الوظيفي
              <input name="jobTitle" maxLength={120} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <label className="text-sm font-semibold text-slate-700">القسم
              <select name="departmentId" defaultValue="" className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal">
                <option value="">بدون قسم</option>
                {departmentRows.filter((department) => department.isActive).map((department) => <option key={department.id} value={department.id}>{department.nameAr}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-700">كلمة المرور المؤقتة *
              <input name="temporaryPassword" type="password" required minLength={12} maxLength={128} autoComplete="new-password" className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
            </label>
            <fieldset className="rounded-xl border border-slate-200 p-4 md:col-span-2">
              <legend className="px-2 text-sm font-bold text-[var(--navy)]">الأدوار والصلاحيات * — يمكن اختيار أكثر من دور</legend>
              {roleRows.length === 0 ? <p className="text-sm text-red-700">لا توجد أدوار داخلية. شغّل بيانات التأسيس أولًا.</p> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {roleRows.map((role) => <label key={role.id} className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" name="roleIds" value={role.id} className="size-4 accent-[var(--blue)]" />
                  <span>{role.nameAr} <code className="text-xs text-slate-400" dir="ltr">{role.code}</code></span>
                </label>)}
              </div>}
            </fieldset>
            <div className="md:col-span-2 flex justify-end">
              <button disabled={roleRows.length === 0} className="rounded-xl bg-[var(--navy)] px-6 py-3 text-sm font-bold text-white disabled:opacity-40">إنشاء حساب الموظف</button>
            </div>
          </form>
        </section>

        <section className="mt-8 space-y-5">
          <h2 className="text-xl font-bold text-[var(--navy)]">حسابات الفريق</h2>
          {userRows.map((user) => {
            const selected = userRoleMap.get(user.id) ?? new Set<string>();
            const protectedUser = protectedUserIds.has(user.id);
            return <article key={user.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div>
                  <h3 className="font-bold text-[var(--navy)]">{user.fullName} {protectedUser && <span className="mr-2 rounded-full bg-blue-50 px-2 py-1 text-xs text-blue-700">مدير عام محمي</span>}</h3>
                  <p className="mt-1 text-sm text-slate-500" dir="ltr">{user.email}</p>
                  <p className="mt-1 text-xs text-slate-400">{user.jobTitle || "بدون مسمى وظيفي"} · {user.departmentId ? departmentNames.get(user.departmentId) ?? "قسم غير محدد" : "بدون قسم"} · {user.status === "active" ? "نشط" : user.status === "suspended" ? "موقوف" : "مؤرشف"}</p>
                  <p className="mt-1 text-xs text-slate-400">{user.mustChangePassword ? "مطالب بتغيير كلمة المرور" : "كلمة المرور محدثة"} · آخر دخول: {user.lastLoginAt?.toLocaleString("ar-EG") ?? "لم يسجل الدخول"}</p>
                </div>
                {user.id !== session.userId && !protectedUser && <form action={setInternalUserStatus}>
                  <input type="hidden" name="userId" value={user.id} />
                  <input type="hidden" name="status" value={user.status === "active" ? "suspended" : "active"} />
                  <button className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold">{user.status === "active" ? "إيقاف الحساب" : "تفعيل الحساب"}</button>
                </form>}
              </div>
              <div className="grid gap-5 p-5 lg:grid-cols-2">
                <form action={updateInternalUser} className="space-y-3">
                  <input type="hidden" name="userId" value={user.id} />
                  <h4 className="text-sm font-bold text-[var(--navy)]">البيانات والأدوار</h4>
                  <label className="block text-xs font-semibold text-slate-600">الاسم
                    <input name="fullName" defaultValue={user.fullName} required minLength={2} maxLength={150} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal" />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs font-semibold text-slate-600">الهاتف
                      <input name="phone" defaultValue={user.phone ?? ""} maxLength={40} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal" />
                    </label>
                    <label className="text-xs font-semibold text-slate-600">المسمى الوظيفي
                      <input name="jobTitle" defaultValue={user.jobTitle ?? ""} maxLength={120} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal" />
                    </label>
                  </div>
                  <label className="block text-xs font-semibold text-slate-600">القسم
                    <select name="departmentId" defaultValue={user.departmentId ?? ""} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm font-normal">
                      <option value="">بدون قسم</option>
                      {departmentRows.filter((department) => department.isActive || department.id === user.departmentId).map((department) => <option key={department.id} value={department.id}>{department.nameAr}{department.isActive ? "" : " (قسم موقوف - التعيين الحالي)"}</option>)}
                    </select>
                  </label>
                  <fieldset className="rounded-lg border border-slate-200 p-3">
                    <legend className="px-1 text-xs font-bold">الأدوار المسندة</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {roleRows.map((role) => <label key={role.id} className="flex items-center gap-2 text-xs">
                        <input type="checkbox" name="roleIds" value={role.id} defaultChecked={selected.has(role.id)} className="size-4" />
                        {role.nameAr}
                      </label>)}
                    </div>
                  </fieldset>
                  <button disabled={user.id === session.userId || protectedUser} className="rounded-lg bg-[var(--blue)] px-4 py-2 text-xs font-bold text-white disabled:opacity-40">حفظ البيانات والأدوار</button>
                  {user.id === session.userId && <p className="text-xs text-slate-400">لا يمكن تعديل تعيينات الدور لحسابك من هذه الشاشة.</p>}
                  {protectedUser && <p className="text-xs text-slate-400">حساب المدير العام محمي من التعديل.</p>}
                </form>
                {user.id !== session.userId && !protectedUser && <form action={resetInternalUserPassword} className="space-y-3 rounded-xl bg-slate-50 p-4">
                  <input type="hidden" name="userId" value={user.id} />
                  <h4 className="text-sm font-bold text-[var(--navy)]">إعادة تعيين كلمة المرور</h4>
                  <p className="text-xs leading-5 text-slate-500">سيتم إلغاء جميع الجلسات الحالية وفرض تغيير كلمة المرور عند الدخول التالي.</p>
                  <label className="block text-xs font-semibold text-slate-600">كلمة مرور مؤقتة جديدة
                    <input name="temporaryPassword" type="password" required minLength={12} maxLength={128} autoComplete="new-password" className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm font-normal" />
                  </label>
                  <button className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold">إعادة تعيين كلمة المرور</button>
                </form>}
              </div>
            </article>;
          })}
        </section>
      </div>
    </main>
  );
}
