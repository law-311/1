import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq, inArray } from "drizzle-orm";
import { requirePermission } from "@platform/auth/permissions";
import { auditLogs, departments } from "@platform/db/schema";
import { db } from "@platform/db/client";
import { getInternalSession } from "@/lib/auth";

const entityLabels: Record<string, string> = {
  department: "القسم",
  organization: "المؤسسة",
  user: "المستخدم",
  user_role: "دور المستخدم",
  role: "الدور",
};

export default async function DepartmentHistoryPage() {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("settings.departments.manage") && !session.permissions.has("settings.manage")) {
    requirePermission(session, "settings.manage");
  }
  if (!db) throw new Error("قاعدة البيانات غير متصلة");

  const deptRows = await db.select({ id: departments.id, nameAr: departments.nameAr, code: departments.code }).from(departments);
  const deptName = new Map(deptRows.map((d) => [d.id, `${d.nameAr} (${d.code})`]));

  const rows = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      actorName: auditLogs.actorName,
      ts: auditLogs.ts,
      before: auditLogs.before,
      after: auditLogs.after,
    })
    .from(auditLogs)
    .where(inArray(auditLogs.entityType, ["department", "organization", "user", "user_role", "role"]))
    .orderBy(desc(auditLogs.ts))
    .limit(200);

  return (
    <main className="min-h-screen px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <Link href="/settings/organization" className="text-sm font-semibold text-[var(--blue)]">← بيانات المؤسسة والأقسام</Link>
        <header className="mt-3">
          <h1 className="text-3xl font-bold text-[var(--navy)]">سجل تغييرات الأقسام</h1>
          <p className="mt-2 text-sm leading-7 text-slate-600">آخر 200 عملية مسجلة على المؤسسة والأقسام والمستخدمين والأدوار من سجل التدقيق. القيم قبل/بعد تظهر كما سُجلت وقت العملية.</p>
        </header>
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
          {rows.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">لا توجد تغييرات مسجلة بعد.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {rows.map((r) => {
                const target = r.entityId ? deptName.get(r.entityId as string) ?? r.entityId : "—";
                return (
                  <article key={r.id} className="py-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-sm font-semibold text-[var(--navy)]">
                        {entityLabels[r.entityType] ?? r.entityType} · {target}
                      </p>
                      <p className="text-xs text-slate-400">
                        {r.actorName ? `بواسطة ${r.actorName} · ` : ""}{r.ts.toLocaleString("ar-EG")}
                      </p>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">الإجراء: <span dir="ltr">{r.action}</span></p>
                    {(r.before || r.after) && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-semibold text-[var(--blue)]">عرض القيم قبل وبعد</summary>
                        <pre dir="ltr" className="mt-2 overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs leading-5 text-slate-700">
                          {JSON.stringify({ before: r.before ?? null, after: r.after ?? null }, null, 2)}
                        </pre>
                      </details>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
