import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import {
  clients, governmentAuthorities, governmentQueryLogs, governmentServices, legalSources,
} from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { createAuthority, createLegalSource, createService, recordQuery } from "./actions";

const categoryLabels: Record<string, string> = {
  justice: "وزارة العدل", courts: "المحاكم", state_council: "مجلس الدولة",
  parliament: "السلطة التشريعية", customs: "الجمارك", tax: "الضرائب", trade: "التجارة والاستثمار", other: "جهة أخرى",
};
const statusLabels: Record<string, string> = {
  manual_only: "يدوي فقط", api_available: "API رسمي متاح", integrated: "متكامل", suspended: "موقوف",
  recorded: "مسجل", success: "ناجح", failed: "فشل", pending: "قيد الانتظار",
};
const sourceTypeLabels: Record<string, string> = {
  legislation: "تشريع", law: "قانون", regulation: "لائحة", decision: "قرار",
  judgment: "حكم", publication: "منشور", other: "مصدر آخر",
};

export default async function GovernmentIntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ created?: string; error?: string }>;
}) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("government.integrations.manage")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const params = await searchParams;
  const data = await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [authorities, services, logs, sources, clientRows] = await Promise.all([
      tx.select().from(governmentAuthorities).orderBy(governmentAuthorities.name),
      tx.select().from(governmentServices).orderBy(governmentServices.name),
      tx.select({
        id: governmentQueryLogs.id, queryType: governmentQueryLogs.queryType,
        referenceNo: governmentQueryLogs.referenceNo, status: governmentQueryLogs.status,
        createdAt: governmentQueryLogs.createdAt, serviceName: governmentServices.name,
        authorityName: governmentAuthorities.name, clientName: clients.tradeName,
      }).from(governmentQueryLogs)
        .innerJoin(governmentServices, eq(governmentQueryLogs.serviceId, governmentServices.id))
        .innerJoin(governmentAuthorities, eq(governmentServices.authorityId, governmentAuthorities.id))
        .leftJoin(clients, eq(governmentQueryLogs.clientId, clients.id))
        .orderBy(desc(governmentQueryLogs.createdAt)).limit(50),
      tx.select().from(legalSources).orderBy(desc(legalSources.updatedDate)).limit(100),
      tx.select({ id: clients.id, tradeName: clients.tradeName }).from(clients)
        .where(eq(clients.status, "active")).orderBy(clients.tradeName).limit(200),
    ]);
    return { authorities, services, logs, sources, clientRows };
  });
  const canManage = session.permissions.has("government.integrations.manage");
  const servicesByAuthority = new Map<string, typeof data.services>();
  for (const service of data.services) {
    const list = servicesByAuthority.get(service.authorityId) ?? [];
    list.push(service);
    servicesByAuthority.set(service.authorityId, list);
  }
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <Link href="/legal/portals" className="text-sm text-[var(--blue)]">← البوابات الرسمية</Link>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">التكاملات الحكومية والمصادر القانونية</h1>
      <p className="mt-2 text-sm leading-7 text-slate-500">
        سجل مركزي للجهات والخدمات الرسمية. لا يُدَّعى أي اتصال آلي إلا بعد التحقق من API رسمي مخوَّل؛
        عند غيابه يتم التعامل يدويًا مع تسجيل نتيجة كل استعلام ومصدره ووقته.
      </p></header>
    {params.created ? <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم الحفظ بنجاح.</p> : null}
    {params.error ? <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">بيانات غير صالحة، راجع الحقول وحاول مجددًا.</p> : null}

    <section className="mt-6 overflow-hidden rounded-2xl border bg-white">
      <h2 className="border-b bg-slate-50 p-4 font-bold text-[var(--navy)]">الجهات والخدمات الرسمية ({data.authorities.length})</h2>
      {data.authorities.length ? <div className="divide-y">
        {data.authorities.map((authority) => <article key={authority.id} className="p-4">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-[var(--navy)]">{authority.name}</strong>
            <span className="rounded-lg bg-slate-100 px-2 py-1 text-xs">{categoryLabels[authority.category] ?? authority.category}</span>
            {!authority.isActive ? <span className="rounded-lg bg-red-50 px-2 py-1 text-xs text-red-700">غير نشطة</span> : null}
            {authority.officialUrl ? <a href={authority.officialUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-[var(--blue)]">الموقع الرسمي ←</a> : null}
          </div>
          {authority.notes ? <p className="mt-2 text-sm leading-6 text-slate-600">{authority.notes}</p> : null}
          {(servicesByAuthority.get(authority.id) ?? []).length ? <div className="mt-3 grid gap-2 md:grid-cols-2">
            {(servicesByAuthority.get(authority.id) ?? []).map((service) => <div key={service.id} className="rounded-xl border p-3">
              <div className="flex flex-wrap items-center gap-2"><strong className="text-sm">{service.name}</strong>
                <span className="rounded-lg bg-slate-100 px-2 py-1 text-xs">{statusLabels[service.status] ?? service.status}</span>
                <span className="text-xs text-slate-500">{service.hasOfficialApi ? "يتوفر API رسمي" : "لا يتوفر API رسمي"}</span></div>
              {service.officialUrl ? <a href={service.officialUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs font-semibold text-[var(--blue)]">فتح الخدمة ←</a> : null}
              {service.lastSyncAt ? <p className="mt-1 text-xs text-slate-400">آخر مزامنة: {new Date(service.lastSyncAt).toLocaleString("ar-EG")}</p> : null}
            </div>)}
          </div> : <p className="mt-2 text-xs text-slate-400">لا توجد خدمات مسجلة لهذه الجهة بعد.</p>}
        </article>)}
      </div> : <p className="p-6 text-sm text-slate-500">لا توجد جهات مسجلة بعد. أضف أول جهة من النموذج التالي.</p>}
    </section>

    {canManage ? <div className="mt-6 grid gap-4 lg:grid-cols-2">
      <form action={createAuthority} className="rounded-2xl border bg-white p-5">
        <h3 className="font-bold text-[var(--navy)]">تسجيل جهة حكومية</h3>
        <div className="mt-3 grid gap-3">
          <label className="text-sm">اسم الجهة<input name="name" required maxLength={200} className="mt-1 w-full rounded-xl border p-3" /></label>
          <label className="text-sm">التصنيف<select name="category" className="mt-1 w-full rounded-xl border p-3">
            {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label className="text-sm">الموقع الرسمي (URL)<input name="officialUrl" type="url" maxLength={2000} className="mt-1 w-full rounded-xl border p-3" dir="ltr" /></label>
          <label className="text-sm">ملاحظات<textarea name="notes" maxLength={4000} className="mt-1 w-full rounded-xl border p-3" rows={2} /></label>
        </div>
        <button className="mt-4 rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">حفظ الجهة</button>
      </form>

      <form action={createService} className="rounded-2xl border bg-white p-5">
        <h3 className="font-bold text-[var(--navy)]">تسجيل خدمة رسمية</h3>
        <div className="mt-3 grid gap-3">
          <label className="text-sm">الجهة<select name="authorityId" required className="mt-1 w-full rounded-xl border p-3">
            {data.authorities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></label>
          <label className="text-sm">اسم الخدمة<input name="name" required maxLength={200} className="mt-1 w-full rounded-xl border p-3" /></label>
          <label className="text-sm">رابط الخدمة الرسمي<input name="officialUrl" type="url" maxLength={2000} className="mt-1 w-full rounded-xl border p-3" dir="ltr" /></label>
          <label className="text-sm">هل يتوفر API رسمي موثق؟<select name="hasOfficialApi" className="mt-1 w-full rounded-xl border p-3">
            <option value="no">لا — التعامل يدوي</option><option value="yes">نعم — متاح للدراسة</option>
          </select></label>
          <label className="text-sm">متطلبات المصادقة<textarea name="authRequirements" maxLength={2000} className="mt-1 w-full rounded-xl border p-3" rows={2} /></label>
          <label className="text-sm">شروط الاستخدام<textarea name="usageTerms" maxLength={4000} className="mt-1 w-full rounded-xl border p-3" rows={2} /></label>
        </div>
        <button className="mt-4 rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">حفظ الخدمة</button>
      </form>

      <form action={recordQuery} className="rounded-2xl border bg-white p-5">
        <h3 className="font-bold text-[var(--navy)]">تسجيل نتيجة استعلام</h3>
        <div className="mt-3 grid gap-3">
          <label className="text-sm">الخدمة<select name="serviceId" required className="mt-1 w-full rounded-xl border p-3">
            {data.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></label>
          <label className="text-sm">العميل (اختياري)<select name="clientId" className="mt-1 w-full rounded-xl border p-3">
            <option value="">— بدون عميل —</option>
            {data.clientRows.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
          </select></label>
          <label className="text-sm">نوع الاستعلام<input name="queryType" required maxLength={120} className="mt-1 w-full rounded-xl border p-3" /></label>
          <label className="text-sm">رقم المرجع<input name="referenceNo" maxLength={200} className="mt-1 w-full rounded-xl border p-3" /></label>
          <label className="text-sm">نتيجة الاستعلام<textarea name="resultSummary" maxLength={8000} className="mt-1 w-full rounded-xl border p-3" rows={3} /></label>
          <label className="text-sm">مصدر النتيجة (رابط)<input name="sourceUrl" type="url" maxLength={2000} className="mt-1 w-full rounded-xl border p-3" dir="ltr" /></label>
          <label className="text-sm">الحالة<select name="status" className="mt-1 w-full rounded-xl border p-3">
            {Object.entries(statusLabels).filter(([k]) => ["recorded", "success", "failed", "pending"].includes(k))
              .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label className="text-sm">رسالة خطأ (عند الفشل)<input name="errorMessage" maxLength={2000} className="mt-1 w-full rounded-xl border p-3" /></label>
        </div>
        <button className="mt-4 rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">حفظ السجل</button>
      </form>

      <form action={createLegalSource} className="rounded-2xl border bg-white p-5">
        <h3 className="font-bold text-[var(--navy)]">تسجيل مصدر قانوني</h3>
        <div className="mt-3 grid gap-3">
          <label className="text-sm">العنوان<input name="title" required maxLength={500} className="mt-1 w-full rounded-xl border p-3" /></label>
          <label className="text-sm">نوع المصدر<select name="sourceType" className="mt-1 w-full rounded-xl border p-3">
            {Object.entries(sourceTypeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label className="text-sm">جهة/مصدر النشر<input name="sourceName" required maxLength={300} className="mt-1 w-full rounded-xl border p-3" /></label>
          <label className="text-sm">رابط المصدر<input name="sourceUrl" type="url" maxLength={2000} className="mt-1 w-full rounded-xl border p-3" dir="ltr" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">تاريخ النشر<input name="publicationDate" type="date" className="mt-1 w-full rounded-xl border p-3" /></label>
            <label className="text-sm">آخر تحديث<input name="updatedDate" type="date" className="mt-1 w-full rounded-xl border p-3" /></label>
          </div>
          <label className="text-sm">ملاحظات<textarea name="notes" maxLength={4000} className="mt-1 w-full rounded-xl border p-3" rows={2} /></label>
        </div>
        <button className="mt-4 rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">حفظ المصدر</button>
      </form>
    </div> : null}

    <section className="mt-6 overflow-hidden rounded-2xl border bg-white">
      <h2 className="border-b bg-slate-50 p-4 font-bold text-[var(--navy)]">سجل الاستعلامات الأخير</h2>
      {data.logs.length ? <div className="overflow-x-auto"><table className="w-full text-right text-sm">
        <thead className="bg-slate-50"><tr><th className="p-3">الخدمة</th><th className="p-3">الجهة</th><th className="p-3">النوع</th><th className="p-3">العميل</th><th className="p-3">الحالة</th><th className="p-3">الوقت</th></tr></thead>
        <tbody>{data.logs.map((log) => <tr key={log.id} className="border-t">
          <td className="p-3">{log.serviceName}</td><td className="p-3">{log.authorityName}</td>
          <td className="p-3">{log.queryType}</td><td className="p-3">{log.clientName ?? "—"}</td>
          <td className="p-3">{statusLabels[log.status] ?? log.status}</td>
          <td className="p-3">{log.createdAt ? new Date(log.createdAt).toLocaleString("ar-EG") : "—"}</td>
        </tr>)}</tbody></table></div>
        : <p className="p-6 text-sm text-slate-500">لا توجد سجلات استعلام بعد.</p>}
    </section>

    <section className="mt-6 overflow-hidden rounded-2xl border bg-white">
      <h2 className="border-b bg-slate-50 p-4 font-bold text-[var(--navy)]">المصادر القانونية ({data.sources.length})</h2>
      {data.sources.length ? <div className="overflow-x-auto"><table className="w-full text-right text-sm">
        <thead className="bg-slate-50"><tr><th className="p-3">العنوان</th><th className="p-3">النوع</th><th className="p-3">المصدر</th><th className="p-3">النشر</th><th className="p-3">آخر تحديث</th><th className="p-3">رابط</th></tr></thead>
        <tbody>{data.sources.map((source) => <tr key={source.id} className="border-t">
          <td className="p-3">{source.title}</td><td className="p-3">{sourceTypeLabels[source.sourceType] ?? source.sourceType}</td>
          <td className="p-3">{source.sourceName}</td><td className="p-3">{source.publicationDate ?? "—"}</td>
          <td className="p-3">{source.updatedDate ?? "—"}</td>
          <td className="p-3">{source.sourceUrl ? <a href={source.sourceUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-[var(--blue)]">فتح ←</a> : "—"}</td>
        </tr>)}</tbody></table></div>
        : <p className="p-6 text-sm text-slate-500">لا توجد مصادر مسجلة بعد.</p>}
    </section>
  </div></main>;
}
