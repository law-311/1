import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { notifications } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { markAllNotificationsRead, markNotificationRead } from "./actions";

const typeLabels: Record<string, string> = {
  hearing_upcoming: "جلسة قادمة", appeal_deadline: "موعد طعن", contract_expiring: "انتهاء عقد",
  contract_renewal: "تجديد عقد", financial_obligation: "التزام مالي", invoice_due: "فاتورة مستحقة",
  task_overdue: "مهمة متأخرة", new_request: "طلب جديد", case_update: "تحديث قضية",
  new_document: "مستند جديد", transaction_status: "حالة معاملة", general: "عام",
};

export default async function NotificationsPage() {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const rows = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select().from(notifications)
      .where(eq(notifications.userId, session.userId))
      .orderBy(desc(notifications.createdAt)).limit(100));
  const unread = rows.filter((row) => !row.isRead).length;
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-4xl">
    <Link href="/dashboard" className="text-sm text-[var(--blue)]">← لوحة التحكم</Link>
    <header className="mt-4 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-3xl font-bold text-[var(--navy)]">الإشعارات</h1>
        <p className="mt-2 text-sm text-slate-500">{unread ? `${unread} غير مقروءة` : "لا إشعارات غير مقروءة"}</p></div>
      {unread ? <form action={markAllNotificationsRead}><button className="rounded-xl border px-4 py-2 text-sm font-bold text-[var(--navy)]">تعليم الكل كمقروء</button></form> : null}
    </header>
    <section className="mt-6 overflow-hidden rounded-2xl border bg-white">
      {rows.length ? <div className="divide-y">{rows.map((row) => <article key={row.id} className={`flex flex-wrap items-start justify-between gap-3 p-4 ${row.isRead ? "" : "bg-blue-50/50"}`}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg bg-slate-100 px-2 py-1 text-xs">{typeLabels[row.type] ?? row.type}</span>
            <strong className="text-[var(--navy)]">{row.title}</strong>
            {!row.isRead ? <span className="h-2 w-2 rounded-full bg-[var(--blue)]" /> : null}
          </div>
          {row.body ? <p className="mt-2 text-sm leading-6 text-slate-600">{row.body}</p> : null}
          <p className="mt-1 text-xs text-slate-400">{row.createdAt ? new Date(row.createdAt).toLocaleString("ar-EG") : ""}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {row.link ? <Link href={row.link} className="text-xs font-semibold text-[var(--blue)]">فتح ←</Link> : null}
          {!row.isRead ? <form action={markNotificationRead}><input type="hidden" name="id" value={row.id} />
            <button className="text-xs font-semibold text-[var(--navy)]">تعليم كمقروء</button></form> : null}
        </div>
      </article>)}</div>
        : <p className="p-8 text-center text-sm text-slate-500">لا توجد إشعارات بعد. تُنشأ الإشعارات تلقائيًا عند تسجيل جلسات ومهام وتحديثات القضايا.</p>}
    </section>
  </div></main>;
}
