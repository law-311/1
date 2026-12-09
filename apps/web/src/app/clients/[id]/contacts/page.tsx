import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { asc, eq, isNull, and } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clientBranches, clientContacts, clients } from "@platform/db/schema";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { withTenantScope } from "@platform/db/tenant";
import { addClientBranch, addClientContact, deleteClientBranch, deleteClientContact } from "./actions";

export const dynamic = "force-dynamic";

const inputClass = "mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-sm";
const labelClass = "block text-xs font-semibold text-slate-600";

export default async function ClientContactsPage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; added?: string }>;
}) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  requirePermission(session, "clients.view");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const { id } = await params;
  const query = await searchParams;
  const canEdit = session.permissions.has("clients.edit");

  const [client] = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select().from(clients).where(and(eq(clients.id, id), isNull(clients.deletedAt))).limit(1));
  if (!client) notFound();

  const [contacts, branches] = await Promise.all([
    withTenantScope(db, { userType: "internal" }, (tx) =>
      tx.select().from(clientContacts).where(eq(clientContacts.clientId, id)).orderBy(asc(clientContacts.fullName))),
    withTenantScope(db, { userType: "internal" }, (tx) =>
      tx.select().from(clientBranches).where(eq(clientBranches.clientId, id)).orderBy(asc(clientBranches.branchName))),
  ]);

  return (
    <main className="min-h-screen px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <Link href={`/clients/${id}`} className="text-sm text-[var(--blue)]">← ملف العميل</Link>
        <h1 className="mt-3 text-3xl font-bold text-[var(--navy)]">جهات الاتصال والفروع</h1>
        <p className="mt-2 text-sm text-slate-500">{client.legalNameAr} · {client.code}</p>
        {query.error === "contact" && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">أدخل اسم جهة الاتصال بشكل صحيح.</p>}
        {query.error === "branch" && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">أدخل اسم الفرع بشكل صحيح.</p>}
        {query.added === "contact" && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">أُضيفت جهة الاتصال.</p>}
        {query.added === "branch" && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">أُضيف الفرع.</p>}

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-[var(--navy)]">جهات الاتصال ({contacts.length})</h2>
          {contacts.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">لا توجد جهات اتصال مسجلة لهذا العميل بعد.</p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {contacts.map((c) => (
                <article key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-slate-800">{c.fullName}{c.isPrimary ? " · جهة أساسية" : ""}</h3>
                    <p className="mt-0.5 text-xs text-slate-500">{c.jobTitle || "—"}{c.phone ? ` · ${c.phone}` : ""}{c.email ? ` · ${c.email}` : ""}</p>
                    {c.notes && <p className="mt-0.5 text-xs text-slate-400">{c.notes}</p>}
                  </div>
                  {canEdit && (
                    <form action={deleteClientContact}>
                      <input type="hidden" name="clientId" value={id} />
                      <input type="hidden" name="contactId" value={c.id} />
                      <button className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">حذف</button>
                    </form>
                  )}
                </article>
              ))}
            </div>
          )}
          {canEdit && (
            <form action={addClientContact} className="mt-4 grid gap-3 md:grid-cols-2">
              <input type="hidden" name="clientId" value={id} />
              <label className={labelClass}>الاسم<input name="fullName" required maxLength={200} className={inputClass} /></label>
              <label className={labelClass}>المسمى الوظيفي<input name="jobTitle" maxLength={120} className={inputClass} /></label>
              <label className={labelClass}>الهاتف<input name="phone" maxLength={40} className={inputClass} /></label>
              <label className={labelClass}>البريد الإلكتروني<input name="email" type="email" maxLength={200} className={inputClass} /></label>
              <label className={`${labelClass} md:col-span-2`}>ملاحظات<input name="notes" maxLength={500} className={inputClass} /></label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isPrimary" value="1" /> جهة اتصال أساسية</label>
              <div><button className="rounded-xl bg-[var(--navy)] px-4 py-2.5 text-sm font-bold text-white">إضافة جهة اتصال</button></div>
            </form>
          )}
        </section>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-bold text-[var(--navy)]">الفروع ({branches.length})</h2>
          {branches.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">لا توجد فروع مسجلة لهذا العميل بعد.</p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {branches.map((b) => (
                <article key={b.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-slate-800">{b.branchName}{b.isHeadOffice ? " · المقر الرئيسي" : ""}</h3>
                    <p className="mt-0.5 text-xs text-slate-500">{[b.governorate, b.city, b.street].filter(Boolean).join(" — ") || "—"}{b.phone ? ` · ${b.phone}` : ""}{b.email ? ` · ${b.email}` : ""}</p>
                  </div>
                  {canEdit && (
                    <form action={deleteClientBranch}>
                      <input type="hidden" name="clientId" value={id} />
                      <input type="hidden" name="branchId" value={b.id} />
                      <button className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">حذف</button>
                    </form>
                  )}
                </article>
              ))}
            </div>
          )}
          {canEdit && (
            <form action={addClientBranch} className="mt-4 grid gap-3 md:grid-cols-2">
              <input type="hidden" name="clientId" value={id} />
              <label className={labelClass}>اسم الفرع<input name="branchName" required maxLength={200} className={inputClass} /></label>
              <label className={labelClass}>المحافظة<input name="governorate" maxLength={100} className={inputClass} /></label>
              <label className={labelClass}>المدينة<input name="city" maxLength={100} className={inputClass} /></label>
              <label className={labelClass}>الشارع<input name="street" maxLength={300} className={inputClass} /></label>
              <label className={labelClass}>الهاتف<input name="phone" maxLength={40} className={inputClass} /></label>
              <label className={labelClass}>البريد الإلكتروني<input name="email" type="email" maxLength={200} className={inputClass} /></label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isHeadOffice" value="1" /> المقر الرئيسي</label>
              <div><button className="rounded-xl bg-[var(--navy)] px-4 py-2.5 text-sm font-bold text-white">إضافة فرع</button></div>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}
