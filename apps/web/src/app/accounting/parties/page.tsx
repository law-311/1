import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientAccountingParties } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { createAccountingParty } from "../parties-actions";

export default async function AccountingPartiesPage({ searchParams }: { searchParams: Promise<{ created?: string; error?: string }> }) {
  const session=await getInternalSession();
  if(!session) redirect("/login?login=expired");
  if(!session.permissions.has("acc.parties.manage")) redirect("/dashboard");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const [clientsRows,rows]=await withTenantScope(db,{userType:"internal"},async(tx)=>Promise.all([
    tx.select({id:clients.id,code:clients.code,name:clients.tradeName,legalName:clients.legalNameAr}).from(clients).where(eq(clients.status,"active")).orderBy(asc(clients.tradeName)).limit(500),
    tx.select({id:clientAccountingParties.id,clientCode:clients.code,client:clients.tradeName,legalName:clients.legalNameAr,code:clientAccountingParties.partyCode,type:clientAccountingParties.partyType,name:clientAccountingParties.legalName,tax:clientAccountingParties.taxRegistrationNo,phone:clientAccountingParties.phone,status:clientAccountingParties.status})
      .from(clientAccountingParties).innerJoin(clients,eq(clientAccountingParties.clientId,clients.id)).orderBy(desc(clientAccountingParties.createdAt)).limit(1000),
  ]));
  const raw=await searchParams;
  const types:Record<string,string>={customer:"عميل تجاري",supplier:"مورد",both:"عميل ومورد"};
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl"><Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">العملاء والموردون المحاسبيون</h1>
    {raw.created?<p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تسجيل الطرف المحاسبي.</p>:null}
    {raw.error?<p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">راجع بيانات الطرف المحاسبي.</p>:null}
    <form action={createAccountingParty} className="mt-6 grid gap-3 rounded-2xl border bg-white p-5 md:grid-cols-3">
      <label className="text-sm font-semibold">العميل صاحب الدفاتر<select name="clientId" required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{clientsRows.map(c=><option key={c.id} value={c.id}>{c.code} — {c.name||c.legalName}</option>)}</select></label>
      <label className="text-sm font-semibold">كود الطرف<input name="partyCode" required maxLength={80} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold">نوع الطرف<select name="partyType" className="mt-2 w-full rounded-xl border p-3"><option value="supplier">مورد</option><option value="customer">عميل تجاري</option><option value="both">عميل ومورد</option></select></label>
      <label className="text-sm font-semibold md:col-span-2">الاسم القانوني<input name="legalName" required maxLength={240} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold">الرقم الضريبي<input name="taxRegistrationNo" maxLength={120} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold">السجل التجاري<input name="commercialRegistrationNo" maxLength={120} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold">مسؤول التواصل<input name="contactName" maxLength={180} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold">الهاتف<input name="phone" maxLength={80} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold">البريد الإلكتروني<input name="email" type="email" maxLength={180} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm font-semibold md:col-span-3">العنوان<input name="address" maxLength={1000} className="mt-2 w-full rounded-xl border p-3"/></label>
      <div className="md:col-span-3"><button className="rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">إضافة الطرف</button></div>
    </form>
    <section className="mt-6 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 text-sm text-slate-600">{rows.length} طرف محاسبي</div>{rows.length?<div className="overflow-x-auto"><table className="w-full min-w-[900px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">العميل صاحب الدفاتر</th><th className="p-3">الكود</th><th className="p-3">الاسم</th><th className="p-3">النوع</th><th className="p-3">الرقم الضريبي</th><th className="p-3">الهاتف</th><th className="p-3">الحالة</th></tr></thead><tbody>{rows.map(r=><tr key={r.id} className="border-t"><td className="p-3">{r.clientCode} — {r.client||r.legalName}</td><td className="p-3 font-mono">{r.code}</td><td className="p-3">{r.name}</td><td className="p-3">{types[r.type]||r.type}</td><td className="p-3">{r.tax||"—"}</td><td className="p-3">{r.phone||"—"}</td><td className="p-3">{r.status==="active"?"نشط":"موقوف"}</td></tr>)}</tbody></table></div>:<p className="p-8 text-center text-sm text-slate-500">لا توجد أطراف محاسبية مسجلة.</p>}</section>
  </div></main>;
}
