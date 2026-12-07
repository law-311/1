import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq, isNull, or } from "drizzle-orm";
import { db } from "@platform/db/client";
import {
  clients, contracts, contractServices, departments, services, tasks, users,
} from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";
import { createTask } from "./actions";
import { canManageTaskDepartment } from "@/lib/task-access";

const statusLabels: Record<string, string> = {
  new: "جديدة", assigned: "تم إسنادها", in_progress: "قيد التنفيذ",
  waiting_client: "في انتظار مستندات العميل", review: "في انتظار المراجعة",
  needs_revision: "تحتاج إلى تعديل", approved: "معتمدة",
  delivered: "تم تسليمها", postponed: "مؤجلة", cancelled: "ملغاة",
};
const priorityLabels: Record<string, string> = { low: "منخفضة", normal: "عادية", high: "عالية", urgent: "عاجلة" };

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ created?: string; error?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!["tasks.view_all", "tasks.view_department", "tasks.view_assigned"].some((p) => session.permissions.has(p)) && !session.permissions.has("tasks.create")) {
    redirect("/dashboard");
  }
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const canCreateAcrossDepartments = session.permissions.has("tasks.view_all");
  const canCreateInScope = session.permissions.has("tasks.create")
    && (canCreateAcrossDepartments || (session.permissions.has("tasks.view_department") && Boolean(session.departmentId)));
  const params = await searchParams;
  const scope = session.permissions.has("tasks.view_all")
    ? undefined
    : session.permissions.has("tasks.view_department") && session.departmentId
      ? eq(tasks.departmentId, session.departmentId)
      : or(eq(tasks.assigneeId, session.userId), eq(tasks.reviewerId, session.userId), eq(tasks.createdBy, session.userId));
  const rows = await withTenantScope(db, { userType: "internal" }, (tx) => tx.select({
    id: tasks.id, taskNo: tasks.taskNo, title: tasks.title, status: tasks.status,
    priority: tasks.priority, dueDate: tasks.dueDate, clientName: clients.tradeName,
    assigneeName: users.fullName, assigneeId: tasks.assigneeId,
  }).from(tasks)
    .innerJoin(clients, eq(tasks.clientId, clients.id))
    .leftJoin(users, eq(tasks.assigneeId, users.id))
    .where(scope)
    .orderBy(desc(tasks.createdAt)).limit(200));

  const [contractServiceRows, departmentRows, employeeRows] = canCreateInScope
    ? await withTenantScope(db, { userType: "internal" }, async (tx) => Promise.all([
        tx.select({
          id: contractServices.id, clientId: contracts.clientId, contractNo: contracts.contractNo,
          clientName: clients.tradeName, serviceName: services.nameAr,
        }).from(contractServices)
          .innerJoin(contracts, eq(contractServices.contractId, contracts.id))
          .innerJoin(clients, eq(contracts.clientId, clients.id))
          .innerJoin(services, eq(contractServices.serviceId, services.id))
          .where(and(
            eq(contracts.status, "active"),
            eq(contractServices.isActive, true),
            isNull(contracts.deletedAt),
            ...(canCreateAcrossDepartments ? [] : [eq(services.departmentId, session.departmentId!)]),
          ))
          .orderBy(desc(contracts.createdAt)).limit(500),
        tx.select({ id: departments.id, name: departments.nameAr }).from(departments)
          .where(and(
            eq(departments.isActive, true),
            ...(canCreateAcrossDepartments ? [] : [eq(departments.id, session.departmentId!)]),
          ))
          .orderBy(departments.nameAr),
        tx.select({ id: users.id, name: users.fullName, departmentId: users.departmentId }).from(users)
          .where(and(
            eq(users.status, "active"),
            ...(canCreateAcrossDepartments ? [] : [eq(users.departmentId, session.departmentId!)]),
          ))
          .orderBy(users.fullName).limit(300),
      ]))
    : [[], [], []] as const;
  const clientRows = Array.from(new Map(
    contractServiceRows.map((row) => [row.clientId, { id: row.clientId, name: row.clientName }]),
  ).values());

  const errors: Record<string, string> = {
    validation: "راجع الحقول المطلوبة وتأكد من صحة البيانات.",
    assignment: "يجب تحديد المنفذ والمراجع معًا.",
    "self-review": "لا يجوز أن يكون منفذ المهمة هو مراجعها.",
    "assignment-department": "تعذر الإسناد: يجب اختيار منفذ ومراجع نشطين ومحددي القسم، ومن القسم المختار للمهمة.",
    "service-department": "القسم المختار لا يطابق القسم المحدد للخدمة في العقد.",
    "contract-date": "العقد المحدد غير سارٍ في تاريخ إنشاء المهمة.",
    "related-record": "العميل أو القسم أو الخدمة التعاقدية غير صالحة أو غير نشطة.",
    save: "تعذر إنشاء المهمة بسبب تعارض في البيانات أو علاقة غير صالحة. راجع العميل والعقد والقسم والموظفين ثم أعد المحاولة.",
    scope: "لا تملك صلاحية إنشاء مهام خارج نطاق قسمك.",
  };
  return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl">
    <Link href="/dashboard" className="text-sm text-[var(--blue)]">← لوحة التحكم</Link>
    <header className="mt-4 flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm text-slate-500">تشغيل المكتب</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">إدارة المهام</h1><p className="mt-2 text-sm text-slate-500">إسناد الأعمال ومتابعة التنفيذ والمراجعة والاعتماد والتسليم.</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-sm">{rows.length} مهمة</span></header>
    {params.created && <p role="status" aria-live="polite" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم إنشاء المهمة بنجاح.</p>}
    {params.error && <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{errors[params.error] || "تعذر تنفيذ العملية."}</p>}
    {session.permissions.has("tasks.create") && !canCreateInScope && <p role="alert" className="mt-6 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">لا يمكن إنشاء مهام خارج نطاق القسم المصرح لك به.</p>}
    {canCreateInScope && <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-lg font-bold text-[var(--navy)]">إنشاء مهمة جديدة</h2>
      <p className="mt-1 text-sm text-slate-500">لا يمكن إنشاء مهمة إلا على خدمة مرتبطة بعقد سارٍ للعميل.</p>
      <form action={createTask} className="mt-4 grid gap-3 md:grid-cols-2">
        <label className="grid gap-1 text-sm">العميل<select name="clientId" required className="rounded-lg border border-slate-300 bg-white p-2.5"><option value="">اختر العميل</option>{clientRows.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="grid gap-1 text-sm">الخدمة المتعاقد عليها<select name="contractServiceId" required className="rounded-lg border border-slate-300 bg-white p-2.5"><option value="">اختر العقد والخدمة</option>{contractServiceRows.map(s=><option key={s.id} value={s.id}>{s.clientName} · {s.contractNo} · {s.serviceName}</option>)}</select></label>
        <label className="grid gap-1 text-sm">القسم<select name="departmentId" required className="rounded-lg border border-slate-300 bg-white p-2.5"><option value="">اختر القسم</option>{departmentRows.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label className="grid gap-1 text-sm">عنوان المهمة<input name="title" required minLength={2} maxLength={200} className="rounded-lg border border-slate-300 p-2.5"/></label>
        <label className="grid gap-1 text-sm md:col-span-2">وصف العمل<textarea name="description" required minLength={2} maxLength={10000} rows={3} className="rounded-lg border border-slate-300 p-2.5"/></label>
        {session.permissions.has("tasks.assign")&&<><label className="grid gap-1 text-sm">المنفذ (اختياري)<select name="assigneeId" className="rounded-lg border border-slate-300 bg-white p-2.5"><option value="">يُسند لاحقًا</option>{employeeRows.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <label className="grid gap-1 text-sm">المراجع (اختياري مع المنفذ)<select name="reviewerId" className="rounded-lg border border-slate-300 bg-white p-2.5"><option value="">يحدد عند الإسناد</option>{employeeRows.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label></>}
        <label className="grid gap-1 text-sm">تاريخ الاستحقاق<input name="dueDate" type="date" className="rounded-lg border border-slate-300 p-2.5"/></label>
        <label className="grid gap-1 text-sm">الأولوية<select name="priority" defaultValue="normal" className="rounded-lg border border-slate-300 bg-white p-2.5"><option value="low">منخفضة</option><option value="normal">عادية</option><option value="high">عالية</option><option value="urgent">عاجلة</option></select></label>
        <div className="md:col-span-2"><button className="rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-bold text-white">إنشاء المهمة</button></div>
      </form>
    </section>}
    <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 p-4 font-semibold text-[var(--navy)]">سجل المهام</div>
      {rows.length===0?<p className="p-10 text-center text-sm text-slate-500">لا توجد مهام ضمن نطاق صلاحياتك.</p>:<><div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[900px] text-right text-sm"><thead className="bg-slate-50 text-slate-500"><tr><th className="p-4">رقم المهمة</th><th className="p-4">المهمة</th><th className="p-4">العميل</th><th className="p-4">المنفذ</th><th className="p-4">الاستحقاق</th><th className="p-4">الأولوية</th><th className="p-4">الحالة</th><th className="p-4">التفاصيل</th></tr></thead><tbody>{rows.map(t=><tr key={t.id} className="border-t border-slate-100"><td className="p-4 font-mono text-xs">{t.taskNo}</td><td className="p-4 font-semibold">{t.title}</td><td className="p-4">{t.clientName}</td><td className="p-4">{t.assigneeName||"غير مسندة"}</td><td className="p-4">{t.dueDate||"—"}</td><td className="p-4">{priorityLabels[t.priority]||t.priority}</td><td className="p-4"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">{statusLabels[t.status]||t.status}</span></td><td className="p-4"><Link href={`/tasks/${t.id}`} className="font-semibold text-[var(--blue)]">فتح المهمة ←</Link></td></tr>)}</tbody></table></div>
        <div className="grid gap-3 p-3 md:hidden">{rows.map(t=><article key={t.id} className="rounded-xl border border-slate-200 p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-[var(--navy)]">{t.title}</p><p className="mt-1 font-mono text-xs text-slate-500">{t.taskNo}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">{statusLabels[t.status]||t.status}</span></div><dl className="mt-3 grid grid-cols-2 gap-3 text-sm"><div><dt className="text-xs text-slate-500">العميل</dt><dd className="mt-1">{t.clientName}</dd></div><div><dt className="text-xs text-slate-500">المنفذ</dt><dd className="mt-1">{t.assigneeName||"غير مسندة"}</dd></div><div><dt className="text-xs text-slate-500">الاستحقاق</dt><dd className="mt-1">{t.dueDate||"—"}</dd></div><div><dt className="text-xs text-slate-500">الأولوية</dt><dd className="mt-1">{priorityLabels[t.priority]||t.priority}</dd></div></dl><Link href={`/tasks/${t.id}`} className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-[var(--navy)] px-4 py-2 text-sm font-bold text-white">فتح المهمة</Link></article>)}</div></>}
    </section>
  </div></main>;
}
