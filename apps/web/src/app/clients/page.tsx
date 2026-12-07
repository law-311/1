import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq, ilike, isNull, or } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { clients } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const statusLabels: Record<string, string> = { lead: "محتمل", active: "نشط", suspended: "موقوف", terminated: "منتهي" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; archived?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  requirePermission(session, "clients.view");
  const params = await searchParams;
  const q = (params.q || "").trim().slice(0, 100);
  const status = ["lead", "active", "suspended", "terminated"].includes(params.status || "") ? params.status : undefined;
  const rows = db ? await withTenantScope(db, { userType: "internal" }, (tx) => tx.select({
    id: clients.id, code: clients.code, legalNameAr: clients.legalNameAr,
    tradeName: clients.tradeName, activity: clients.activity, status: clients.status,
    phone: clients.phone, createdAt: clients.createdAt,
  }).from(clients).where(and(
    isNull(clients.deletedAt),
    status ? eq(clients.status, status as "lead" | "active" | "suspended" | "terminated") : undefined,
    q ? or(ilike(clients.legalNameAr, `%${q}%`), ilike(clients.tradeName, `%${q}%`), ilike(clients.code, `%${q}%`), ilike(clients.taxRegNo, `%${q}%`)) : undefined,
  )).orderBy(desc(clients.createdAt)).limit(100)) : [];

  return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4"><div><Link href="/dashboard" className="text-sm text-[var(--blue)]">لوحة التحكم</Link><h1 className="mt-2 text-3xl font-bold text-[var(--navy)]">العملاء</h1><p className="mt-2 text-sm text-slate-500">سجل الشركات والعملاء المتعاملين مع المكتب</p></div>{session.permissions.has("clients.create") && <Link href="/clients/new" className="rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-bold text-white">+ عميل جديد</Link>}</div>
    {params.archived === "1" && <p role="status" aria-live="polite" className="mb-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تمت أرشفة ملف العميل بنجاح.</p>}
    <form className="mb-4 grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-[1fr_190px_auto]"><input name="q" defaultValue={q} placeholder="ابحث بالاسم أو الكود أو الرقم الضريبي" className="rounded-xl border border-slate-300 px-3 py-3 text-sm" /><select name="status" defaultValue={status || ""} className="rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm"><option value="">كل الحالات</option><option value="lead">محتمل</option><option value="active">نشط</option><option value="suspended">موقوف</option><option value="terminated">منتهي</option></select><button className="rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-bold text-white">بحث</button></form>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b border-slate-100 px-5 py-4 font-semibold text-slate-800">نتائج البحث <span className="mr-2 text-xs font-normal text-slate-400">{rows.length} سجل (بحد أقصى 100)</span></div>
      {rows.length === 0 ? <div className="px-6 py-14 text-center"><p className="font-bold text-slate-700">لا توجد نتائج مطابقة</p><p className="mt-2 text-sm text-slate-500">جرّب تعديل كلمات البحث أو حالة العميل.</p></div> : <><div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[760px] text-right text-sm"><thead className="bg-slate-50 text-slate-500"><tr><th className="px-5 py-3">الكود</th><th className="px-5 py-3">الاسم القانوني</th><th className="px-5 py-3">الاسم التجاري</th><th className="px-5 py-3">النشاط</th><th className="px-5 py-3">الحالة</th><th className="px-5 py-3">الهاتف</th><th className="px-5 py-3">الملف</th></tr></thead><tbody>{rows.map(c => <tr key={c.id} className="border-t border-slate-100"><td className="px-5 py-4 font-mono text-xs text-slate-500">{c.code}</td><td className="px-5 py-4 font-semibold text-[var(--navy)]">{c.legalNameAr}</td><td className="px-5 py-4">{c.tradeName}</td><td className="px-5 py-4">{c.activity || "—"}</td><td className="px-5 py-4">{statusLabels[c.status] || c.status}</td><td className="px-5 py-4">{c.phone || "—"}</td><td className="px-5 py-4"><Link href={`/clients/${c.id}`} className="font-semibold text-[var(--blue)]">فتح الملف ←</Link></td></tr>)}</tbody></table></div><div className="grid gap-3 p-3 md:hidden">{rows.map(c => <article key={c.id} className="rounded-xl border border-slate-200 p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-[var(--navy)]">{c.legalNameAr}</p><p className="mt-1 font-mono text-xs text-slate-500">{c.code}</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">{statusLabels[c.status] || c.status}</span></div><dl className="mt-3 grid grid-cols-2 gap-3 text-sm"><div><dt className="text-xs text-slate-500">الاسم التجاري</dt><dd className="mt-1">{c.tradeName || "—"}</dd></div><div><dt className="text-xs text-slate-500">النشاط</dt><dd className="mt-1">{c.activity || "—"}</dd></div><div><dt className="text-xs text-slate-500">الهاتف</dt><dd className="mt-1">{c.phone || "—"}</dd></div></dl><Link href={`/clients/${c.id}`} className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-[var(--navy)] px-4 py-2 text-sm font-bold text-white">فتح الملف</Link></article>)}</div></>}
    </section><p className="mt-3 text-xs text-slate-400">تظهر السجلات غير المؤرشفة فقط. حد العرض 100 نتيجة.</p>
  </div></main>;
}
