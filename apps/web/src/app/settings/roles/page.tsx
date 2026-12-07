import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db } from "@platform/db/client";
import { permissions, rolePermissions, roles } from "@platform/db/schema";
import { requirePermission } from "@platform/auth/permissions";
import { getInternalSession } from "@/lib/auth";
import { createRole, saveRolePermissions } from "./actions";

const moduleNames: Record<string, string> = {
  clients: "العملاء",
  contracts: "العقود",
  services: "الخدمات",
  legal: "القسم القانوني",
  acc: "القسم المحاسبي",
  tax: "القسم الضريبي",
  tasks: "المهام",
  visits: "الزيارات",
  portal: "بوابة العملاء",
  docs: "المستندات",
  reports: "التقارير",
  billing: "الفواتير",
  finance: "مالية المؤسسة",
  hr: "الموارد البشرية",
  crm: "التسويق والعملاء المحتملون",
  settings: "الإعدادات",
  audit: "سجل العمليات",
  search: "البحث",
};

export default async function RolesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; created?: string; saved?: string }>;
}) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  requirePermission(session, "settings.roles.manage");
  if (!db) throw new Error("قاعدة البيانات غير متصلة");

  const [roleRows, permissionRows, assignmentRows, query] = await Promise.all([
    db.select().from(roles).where(eq(roles.scope, "internal")).orderBy(asc(roles.isSystem), asc(roles.nameAr)),
    db.select().from(permissions).orderBy(asc(permissions.module), asc(permissions.nameAr)),
    db.select({ roleId: rolePermissions.roleId, permissionId: rolePermissions.permissionId }).from(rolePermissions),
    searchParams,
  ]);

  const assignments = new Map<string, Set<string>>();
  for (const item of assignmentRows) {
    const set = assignments.get(item.roleId) ?? new Set<string>();
    set.add(item.permissionId);
    assignments.set(item.roleId, set);
  }

  const grouped = new Map<string, typeof permissionRows>();
  for (const permission of permissionRows) {
    const group = grouped.get(permission.module) ?? [];
    group.push(permission);
    grouped.set(permission.module, group);
  }

  return (
    <main className="min-h-screen px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/dashboard" className="text-sm font-semibold text-[var(--blue)]">العودة إلى لوحة المكتب</Link>
            <h1 className="mt-3 text-3xl font-bold text-[var(--navy)]">الأدوار والصلاحيات</h1>
            <p className="mt-2 text-sm text-slate-600">تحكم في صلاحيات أدوار فريق المؤسسة. المنع هو الأصل، وكل تغيير يُسجل في سجل العمليات.</p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{roleRows.length} دورًا داخليًا</span>
        </header>

        {query.error && (
          <p role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {query.error === "duplicate" ? "رمز الدور مستخدم بالفعل." : "تعذر حفظ البيانات. راجع المدخلات وحاول مرة أخرى."}
          </p>
        )}
        {query.created && <p className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">تم إنشاء الدور بنجاح.</p>}
        {query.saved && <p className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">تم تحديث الصلاحيات وتسجيل التغيير.</p>}

        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-[var(--navy)]">إنشاء دور داخلي جديد</h2>
          <form action={createRole} className="mt-4 grid gap-3 md:grid-cols-3">
            <label className="text-sm font-semibold text-slate-700">رمز الدور (إنجليزي)
              <input name="code" required minLength={3} maxLength={40} pattern="[a-z][a-z0-9_]*" placeholder="legal_reviewer" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-left" dir="ltr" />
            </label>
            <label className="text-sm font-semibold text-slate-700">اسم الدور
              <input name="nameAr" required minLength={2} maxLength={100} placeholder="مراجع قانوني" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
            </label>
            <label className="text-sm font-semibold text-slate-700">الوصف
              <input name="description" maxLength={500} placeholder="وصف مختصر للدور" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" />
            </label>
            <div className="md:col-span-3">
              <button className="rounded-xl bg-[var(--navy)] px-5 py-2.5 text-sm font-bold text-white hover:opacity-90">إنشاء الدور</button>
            </div>
          </form>
        </section>

        <section className="mt-8 space-y-5">
          {roleRows.map((role) => {
            const selected = assignments.get(role.id) ?? new Set<string>();
            const protectedRole = role.code === "super_admin";
            return (
              <article key={role.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-bold text-[var(--navy)]">{role.nameAr}</h2>
                      {role.isSystem
                        ? <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs text-blue-700">دور نظام</span>
                        : <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">دور مخصص</span>}
                      <code className="text-xs text-slate-500" dir="ltr">{role.code}</code>
                    </div>
                    {role.description && <p className="mt-1 text-sm text-slate-500">{role.description}</p>}
                  </div>
                  <span className="text-sm text-slate-500">{selected.size} / {permissionRows.length} صلاحية</span>
                </div>
                {selected.size === 0 && !protectedRole && (
                  <p className="border-b border-amber-100 bg-amber-50 px-5 py-3 text-sm text-amber-800">
                    هذا الدور بلا صلاحيات حاليًا، لذلك لن يستطيع تنفيذ أي إجراء. اختر الصلاحيات المناسبة واحفظها من النموذج أدناه قبل إسناد الدور لأي موظف.
                  </p>
                )}
                {protectedRole ? (
                  <p className="px-5 py-4 text-sm text-slate-600">الدور المحوري محمي ولا يمكن تعديل صلاحياته من هذه الشاشة لضمان عدم فقدان صلاحية الإدارة العليا.</p>
                ) : (
                  <form action={saveRolePermissions} className="p-5">
                    <input type="hidden" name="roleId" value={role.id} />
                    <div className="grid gap-5 md:grid-cols-2">
                      {[...grouped.entries()].map(([module, items]) => (
                        <fieldset key={module} className="rounded-xl border border-slate-200 p-4">
                          <legend className="px-2 text-sm font-bold text-[var(--navy)]">{moduleNames[module] ?? module}</legend>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {items.map((permission) => (
                              <label key={permission.id} className="flex items-start gap-2 text-sm text-slate-700">
                                <input
                                  type="checkbox"
                                  name="permissionIds"
                                  value={permission.id}
                                  defaultChecked={selected.has(permission.id)}
                                  className="mt-1 accent-[var(--blue)]"
                                />
                                <span>
                                  <span className="block">{permission.nameAr}</span>
                                  <code className="text-[11px] text-slate-400" dir="ltr">{permission.code}</code>
                                </span>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      ))}
                    </div>
                    <div className="mt-5 flex justify-end">
                      <button className="rounded-xl bg-[var(--blue)] px-5 py-2.5 text-sm font-bold text-white hover:opacity-90">حفظ صلاحيات هذا الدور</button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
        </section>
      </div>
    </main>
  );
}
