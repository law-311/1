import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientTaxProfiles } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { saveTaxProfile } from "../actions";

export default async function TaxProfilesPage({ searchParams }: { searchParams: Promise<{ clientId?: string; saved?: string; error?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("tax.files.view") && !session.permissions.has("tax.files.manage")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const raw = await searchParams;
  const clientId = raw.clientId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw.clientId) ? raw.clientId : "";
  const [clientsRows, profile] = await withTenantScope(db, { userType: "internal" }, async (tx) => Promise.all([
    tx.select({ id: clients.id, code: clients.code, name: clients.tradeName, legalName: clients.legalNameAr })
      .from(clients).where(eq(clients.status, "active")).orderBy(asc(clients.tradeName)).limit(500),
    clientId ? tx.select().from(clientTaxProfiles).where(eq(clientTaxProfiles.clientId, clientId)).limit(1).then(rows=>rows[0]??null) : Promise.resolve(null),
  ]));
  const selected = clientsRows.find((c)=>c.id===clientId);
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-5xl"><Link href="/tax" className="text-sm text-[var(--blue)]">← الإدارة الضريبية</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">الملفات الضريبية للعملاء</h1>
    <form method="get" className="mt-5 rounded-2xl border bg-white p-4"><label className="text-sm font-semibold">اختيار العميل<select name="clientId" defaultValue={clientId} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{clientsRows.map((c)=><option key={c.id} value={c.id}>{c.code} — {c.name||c.legalName}</option>)}</select></label><button className="mt-3 rounded-xl border px-5 py-2 font-semibold">عرض الملف</button></form>
    {raw.saved ? <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم حفظ الملف الضريبي.</p> : null}
    {raw.error ? <p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">راجع بيانات الملف.</p> : null}
    {selected && session.permissions.has("tax.files.manage") ? <form action={saveTaxProfile} className="mt-5 grid gap-3 rounded-2xl border bg-white p-5 md:grid-cols-2">
      <input type="hidden" name="clientId" value={clientId}/><div className="md:col-span-2"><h2 className="font-bold">{selected.code} — {selected.name||selected.legalName}</h2><p className="mt-1 text-xs text-slate-500">بيانات تعريفية يحتفظ بها المكتب؛ لا يتم الاستعلام عنها تلقائيًا من بوابة حكومية.</p></div>
      <label className="text-sm">رقم التسجيل الضريبي<input name="taxRegistrationNo" defaultValue={profile?.taxRegistrationNo??""} maxLength={120} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm">رقم تسجيل القيمة المضافة<input name="vatRegistrationNo" defaultValue={profile?.vatRegistrationNo??""} maxLength={120} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm">رقم ملف ضريبة الدخل<input name="incomeTaxFileNo" defaultValue={profile?.incomeTaxFileNo??""} maxLength={120} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm">رقم ملف ضرائب المرتبات<input name="payrollTaxFileNo" defaultValue={profile?.payrollTaxFileNo??""} maxLength={120} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm">المأمورية المختصة<input name="taxOffice" defaultValue={profile?.taxOffice??""} maxLength={180} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm">دورية القيمة المضافة<select name="vatPeriod" defaultValue={profile?.vatPeriod??"monthly"} className="mt-2 w-full rounded-xl border p-3"><option value="monthly">شهري</option><option value="quarterly">ربع سنوي</option></select></label>
      <label className="text-sm md:col-span-2">النشاط<input name="activityDescription" defaultValue={profile?.activityDescription??""} maxLength={1000} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm md:col-span-2">ملاحظات<textarea name="notes" defaultValue={profile?.notes??""} maxLength={4000} className="mt-2 w-full rounded-xl border p-3"/></label>
      <div className="md:col-span-2"><button className="rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">حفظ الملف الضريبي</button></div>
    </form> : null}
  </div></main>;
}
