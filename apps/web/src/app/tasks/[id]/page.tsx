import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { asc, and, eq, isNull } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clients, departments, documents, taskDocuments, taskStatusHistory, tasks, users } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";
import { assignTask, attachTaskDocument, setTaskPortalVisibility, transitionTask } from "../actions";

const labels: Record<string,string> = {
  new:"جديدة",assigned:"تم إسنادها",in_progress:"قيد التنفيذ",
  waiting_client:"في انتظار مستندات العميل",review:"في انتظار المراجعة",
  needs_revision:"تحتاج إلى تعديل",approved:"معتمدة",delivered:"تم تسليمها",
  postponed:"مؤجلة",cancelled:"ملغاة",
};
const nextOptions: Record<string,string[]> = {
  new:["cancelled"], assigned:["in_progress","waiting_client","postponed","cancelled"],
  in_progress:["waiting_client","review","postponed","cancelled"],
  waiting_client:["in_progress","postponed","cancelled"],
  review:["needs_revision","approved","cancelled"],
  needs_revision:["in_progress","review","postponed","cancelled"],
  approved:["delivered"], postponed:["in_progress","cancelled"],
  delivered:[],cancelled:[],
};
const permissionFor: Record<string,string> = {
  review:"tasks.review",approved:"tasks.approve",delivered:"tasks.deliver",cancelled:"tasks.cancel",
  in_progress:"tasks.edit",waiting_client:"tasks.edit",needs_revision:"tasks.review",postponed:"tasks.edit",
};

export default async function TaskDetailsPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{updated?:string;visibility?:string;error?:string}>}) {
  const session=await getInternalSession();
  if(!session) redirect("/login?login=expired");
  const {id}=await params;
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const [task]=await withTenantScope(db,{userType:"internal"},tx=>tx.select({
    id:tasks.id,taskNo:tasks.taskNo,title:tasks.title,description:tasks.description,
    status:tasks.status,priority:tasks.priority,dueDate:tasks.dueDate,
    clientId:tasks.clientId,clientName:clients.tradeName,departmentId:tasks.departmentId,
    departmentName:departments.nameAr,assigneeId:tasks.assigneeId,assigneeName:users.fullName,
    reviewerId:tasks.reviewerId,clientVisible:tasks.clientVisible,clientStatusLabel:tasks.clientStatusLabel,
    createdAt:tasks.createdAt,updatedAt:tasks.updatedAt,createdBy:tasks.createdBy,
  }).from(tasks).innerJoin(clients,eq(tasks.clientId,clients.id))
    .innerJoin(departments,eq(tasks.departmentId,departments.id))
    .leftJoin(users,eq(tasks.assigneeId,users.id)).where(eq(tasks.id,id)).limit(1));
  if(!task) notFound();
  const inDepartment=session.permissions.has("tasks.view_department")&&session.departmentId===task.departmentId;
  if(!session.permissions.has("tasks.view_all")&&!inDepartment
    &&task.assigneeId!==session.userId&&task.reviewerId!==session.userId&&task.createdBy!==session.userId) notFound();
  const [history,reviewer,employees,linkedDocs,availableDocs]=await withTenantScope(db,{userType:"internal"},async tx=>Promise.all([
    tx.select({id:taskStatusHistory.id,fromStatus:taskStatusHistory.fromStatus,toStatus:taskStatusHistory.toStatus,note:taskStatusHistory.note,changedAt:taskStatusHistory.createdAt,actorName:users.fullName})
      .from(taskStatusHistory).leftJoin(users,eq(taskStatusHistory.changedBy,users.id))
      .where(eq(taskStatusHistory.taskId,id)).orderBy(asc(taskStatusHistory.createdAt)),
    task.reviewerId?tx.select({id:users.id,name:users.fullName}).from(users).where(eq(users.id,task.reviewerId)).limit(1):Promise.resolve([]),
    tx.select({id:users.id,name:users.fullName,departmentId:users.departmentId}).from(users)
      .where(eq(users.status,"active")).orderBy(users.fullName),
    tx.select({id:documents.id,title:documents.title,category:documents.category,confidentiality:documents.confidentiality,currentVersionId:documents.currentVersionId})
      .from(taskDocuments).innerJoin(documents,eq(taskDocuments.documentId,documents.id))
      .where(eq(taskDocuments.taskId,id)),
    tx.select({id:documents.id,title:documents.title,category:documents.category})
      .from(documents).where(and(eq(documents.clientId,task.clientId),isNull(documents.deletedAt))).orderBy(asc(documents.createdAt)).limit(100),
  ]));
  const query=await searchParams;
  const allowed=nextOptions[task.status]||[];
  const priorityLabels:Record<string,string>={low:"منخفضة",normal:"عادية",high:"عالية",urgent:"عاجلة"};
  return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-5xl">
    <Link href="/tasks" className="text-sm text-[var(--blue)]">← إدارة المهام</Link>
    <header className="mt-4 flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-xs text-slate-400">{task.taskNo}</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">{task.title}</h1><p className="mt-2 text-sm text-slate-500">{task.clientName} · {task.departmentName}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-sm">{labels[task.status]||task.status}</span></header>
    {query.updated&&<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تحديث المهمة.</p>}
    {query.visibility&&<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تحديث ظهور المهمة في بوابة العميل.</p>}{query.error==="approval-required"&&<p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">لا يمكن نشر المهمة للعميل قبل اعتمادها. أكمل المراجعة والاعتماد أولًا.</p>}{query.error==="cancel-reason"&&<p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">اكتب سبب الإلغاء (5 أحرف على الأقل) قبل تأكيد الإلغاء.</p>}{query.error==="assignment"&&<p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">تعذر الإسناد: اختر منفذًا ومراجعًا نشطين ومحددي القسم نفسه، ويجب أن يختلفا.</p>}{query.error==="transition"&&<p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">تعذر تغيير حالة المهمة. ربما تغيرت حالتها أو لا تملك صلاحية تنفيذ هذا الانتقال.</p>}{query.error==="visibility"&&<p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">تعذر تحديث ظهور المهمة. تحقق من صلاحيتك ومن اعتماد المهمة ووجود وصف مختصر للعميل.</p>}
    <section className="mt-6 grid gap-4 md:grid-cols-3">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 md:col-span-2"><h2 className="font-bold text-[var(--navy)]">وصف العمل</h2><p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-700">{task.description}</p></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">بيانات المهمة</h2><dl className="mt-3 space-y-3 text-sm"><div><dt className="text-slate-500">الأولوية</dt><dd className="mt-1 font-semibold">{priorityLabels[task.priority]||task.priority}</dd></div><div><dt className="text-slate-500">الاستحقاق</dt><dd className="mt-1 font-semibold">{task.dueDate||"غير محدد"}</dd></div><div><dt className="text-slate-500">المنفذ</dt><dd className="mt-1 font-semibold">{task.assigneeName||"غير مسندة"}</dd></div><div><dt className="text-slate-500">المراجع</dt><dd className="mt-1 font-semibold">{reviewer[0]?.name||"غير محدد"}</dd></div></dl></div>
    </section>
    {session.permissions.has("tasks.assign")&&["new","postponed","needs_revision"].includes(task.status)&&<section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">إسناد المهمة</h2>{!employees.some(e=>e.departmentId===task.departmentId)&&<p role="status" className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">لا يوجد موظفون نشطون مرتبطون بهذا القسم حاليًا. حدّث القسم في ملفي الموظفين أولًا؛ لن يسمح النظام بإسناد المهمة لموظف من قسم آخر.</p>}<form action={assignTask} className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"><input type="hidden" name="taskId" value={task.id}/><label className="grid gap-1 text-sm">المنفذ<select name="assigneeId" required className="rounded-lg border border-slate-300 bg-white p-2.5"><option value="">اختر</option>{employees.map(e=><option key={e.id} value={e.id} disabled={e.departmentId!==task.departmentId}>{e.name}{e.departmentId!==task.departmentId?" · خارج القسم":" "}</option>)}</select></label><label className="grid gap-1 text-sm">المراجع (يجب أن يختلف عن المنفذ)<select name="reviewerId" required className="rounded-lg border border-slate-300 bg-white p-2.5"><option value="">اختر</option>{employees.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label><button disabled={!employees.some(e=>e.departmentId===task.departmentId)} className="self-end rounded-xl bg-[var(--navy)] px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">إسناد</button></form></section>}
    {allowed.length>0&&<section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">تحديث سير العمل</h2><div className="mt-3 flex flex-wrap gap-3">{allowed.filter(s=>session.permissions.has(permissionFor[s]||"tasks.edit")).map(s=><form key={s} action={transitionTask} className="flex min-w-[220px] flex-1 flex-col gap-2 rounded-xl bg-slate-50 p-3"><input type="hidden" name="taskId" value={task.id}/><input type="hidden" name="status" value={s}/>{(s==="approved"&&session.permissions.has("tasks.approve_self_override"))&&<p className="text-xs text-amber-700">يمكن للمدير العام الاعتماد استثنائيًا بشرط تسجيل سبب موثق (10 أحرف على الأقل).</p>}<input name="note" maxLength={2000} required={s==="cancelled"||(s==="approved"&&session.permissions.has("tasks.approve_self_override"))} minLength={s==="cancelled"?5:s==="approved"&&session.permissions.has("tasks.approve_self_override")?10:undefined} placeholder={s==="cancelled"?"سبب الإلغاء (إلزامي)":s==="approved"&&session.permissions.has("tasks.approve_self_override")?"سبب الاستثناء (10 أحرف على الأقل)":"ملاحظة (اختيارية)"} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"/><button className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold">{labels[s]}</button></form>)}</div></section>}
    {session.permissions.has("portal.visibility.toggle")&&<section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">ظهور المهمة للعميل</h2><p className="mt-1 text-xs text-slate-500">لا يمكن نشر المهمة قبل اعتمادها أو تسليمها. لن يظهر للعميل أي وصف داخلي أو سجل مراجعة.</p><form action={setTaskPortalVisibility} className="mt-3 flex flex-wrap items-end gap-3"><input type="hidden" name="taskId" value={task.id}/><label className="grid gap-1 text-sm">الظهور<select name="visible" defaultValue={task.clientVisible?"true":"false"} className="rounded-lg border border-slate-300 bg-white p-2.5"><option value="false">غير ظاهرة</option><option value="true">ظاهرة للعميل</option></select></label><label className="grid min-w-64 flex-1 gap-1 text-sm">الحالة المبسطة للعميل<input name="clientStatusLabel" defaultValue={task.clientStatusLabel||""} maxLength={120} placeholder="مثال: تم إنجاز العمل وجارٍ التسليم" className="rounded-lg border border-slate-300 p-2.5"/></label><button className="rounded-xl bg-[var(--navy)] px-4 py-2.5 text-sm font-bold text-white">حفظ الظهور</button></form></section>}
    {session.permissions.has("docs.view")&&<section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">مستندات المهمة</h2><p className="mt-1 text-xs text-slate-500">اربط المستندات الموجودة في ملف العميل بالمهمة. لا يُنسخ الملف ولا تتغير صلاحية نشره.</p><div className="mt-3 space-y-2">{linkedDocs.map(doc=><div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3"><div><p className="text-sm font-semibold">{doc.title}</p><p className="text-xs text-slate-500">{doc.category}</p></div>{doc.currentVersionId&&(doc.confidentiality!=="restricted"||session.permissions.has("docs.download_restricted"))&&<a href={`/api/files/${doc.currentVersionId}`} className="text-sm font-semibold text-[var(--blue)]">تنزيل المستند</a> }</div>)}</div>{session.permissions.has("tasks.edit")&&session.permissions.has("docs.view")&&<form action={attachTaskDocument} className="mt-4 flex flex-wrap gap-2"><input type="hidden" name="taskId" value={task.id}/><select name="documentId" required className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white p-2.5 text-sm"><option value="">اختر مستندًا من ملف العميل</option>{availableDocs.filter(doc=>!linkedDocs.some(linked=>linked.id===doc.id)).map(doc=><option key={doc.id} value={doc.id}>{doc.title} · {doc.category}</option>)}</select><button className="rounded-lg bg-[var(--navy)] px-4 py-2.5 text-sm font-semibold text-white">ربط المستند</button></form>}</section>}
    <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">السجل الزمني</h2><ol className="mt-4 space-y-4">{history.map(event=><li key={event.id} className="relative border-r-2 border-slate-200 pr-5"><span className="absolute -right-[5px] top-1 h-2 w-2 rounded-full bg-[var(--blue)]"/><p className="font-semibold text-sm">{event.fromStatus?labels[event.fromStatus]||event.fromStatus:"إنشاء"} ← {labels[event.toStatus]||event.toStatus}</p><p className="mt-1 text-xs text-slate-500">{event.actorName||"مستخدم"} · {event.changedAt.toLocaleString("ar-EG")}</p>{event.note&&<p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{event.note}</p>}</li>)}</ol></section>
  </div></main>;
}
