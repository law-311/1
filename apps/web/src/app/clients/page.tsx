import Link from "next/link";
import { redirect } from "next/navigation";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { clients } from "@platform/db/schema";
import { desc } from "drizzle-orm";

const statusLabels: Record<string, string> = {
  lead: "محتمل", active: "نشط", suspended: "موقوف", terminated: "منتهي",
};

export default async function ClientsPage() {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "clients.view");
  const rows = db ? await db.select({
    id: clients.id, code: clients.code, legalNameAr: clients.legalNameAr,
    tradeName: clients.tradeName, activity: clients.activity, status: clients.status,
    phone: clients.phone, createdAt: clients.createdAt,
  }).from(clients).orderBy(desc(clients.createdAt)).limit(100) : [];

  return <main className="min-h-screen px-4 py-8 sm:px-6">
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div><Link href="/dashboard" className="text-sm text-[var(--blue)]">لوحة التحكم</Link><h1 className="mt-2 text-3xl font-bold text-[var(--navy)]">العملاء</h1><p className="mt-2 text-sm text-slate-500">سجل الشركات والعملاء المتعاملين مع المكتب</p></div>
        {session.permissions.has("clients.create") && <Link href="/clients/new" className="rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-bold text-white">+ عميل جديد</Link>}
      </div>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-5 py-4"><p className="font-semibold text-slate-800">قائمة العملاء <span className="mr-2 text-xs font-normal text-slate-400">{rows.length} سجل (بحد أقصى 100)</span></p></div>
        {rows.length === 0 ? <div className="px-6 py-14 text-center"><p className="font-bold text-slate-700">لا يوجد عملاء مسجلون حتى الآن</p><p className="mt-2 text-sm text-slate-500">ابدأ بإضافة أول شركة إلى قاعدة بيانات المكتب.</p>{session.permissions.has("clients.create") && <Link href="/clients/new" className="mt-5 inline-flex rounded-xl bg-[var(--blue)] px-5 py-3 text-sm font-bold text-white">إضافة أول عميل</Link>}</div> :
        <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-right text-sm"><thead className="bg-slate-50 text-slate-500"><tr><th className="px-5 py-3">الكود</th><th className="px-5 py-3">الاسم القانوني</th><th className="px-5 py-3">الاسم التجاري</th><th className="px-5 py-3">النشاط</th><th className="px-5 py-3">الحالة</th><th className="px-5 py-3">الهاتف</th></tr></thead><tbody>{rows.map((client) => <tr key={client.id} className="border-t border-slate-100"><td className="px-5 py-4 font-mono text-xs text-slate-500">{client.code}</td><td className="px-5 py-4 font-semibold text-[var(--navy)]">{client.legalNameAr}</td><td className="px-5 py-4">{client.tradeName}</td><td className="px-5 py-4">{client.activity || "—"}</td><td className="px-5 py-4"><span className="rounded-full bg-slate-100 px-3 py-1 text-xs">{statusLabels[client.status] || client.status}</span></td><td className="px-5 py-4">{client.phone || "—"}</td></tr>)}</tbody></table></div>}
      </section>
      <p className="mt-3 text-xs text-slate-400">يتم عرض أحدث 100 سجل. تفاصيل الملف والتصفية المتقدمة ضمن الدفعات التالية.</p>
    </div>
  </main>;
}
