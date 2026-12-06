import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { clients, contracts, auditLogs } from "@platform/db/schema";
import { archiveClient } from "../actions";
import { withTenantScope } from "@platform/db/tenant";

const labels: Record<string,string> = { lead:"محتمل", active:"نشط", suspended:"موقوف", terminated:"منتهي" };
export default async function ClientDetailsPage({ params, searchParams }: { params: Promise<{ id:string }>; searchParams: Promise<{ updated?:string }> }) {
  const session=await getInternalSession(); if(!session) redirect("/login"); requirePermission(session,"clients.view");
  if(!db) throw new Error("قاعدة البيانات غير متصلة");
  const {id}=await params; const query=await searchParams;
  const [client]=await withTenantScope(db,{userType:"internal"},tx=>tx.select().from(clients).where(eq(clients.id,id)).limit(1));
  if(!client) notFound();
  const relatedContracts=await withTenantScope(db,{userType:"internal"},tx=>tx.select({id:contracts.id,contractNo:contracts.contractNo,status:contracts.status,startDate:contracts.startDate,endDate:contracts.endDate}).from(contracts).where(eq(contracts.clientId,id)).limit(20));
  const recentAudit= session.permissions.has("audit.view") ? await db.select({action:auditLogs.action,ts:auditLogs.ts,actorName:auditLogs.actorName}).from(auditLogs).where(and(eq(auditLogs.entityType,"client"),eq(auditLogs.entityId,id))).orderBy(desc(auditLogs.ts)).limit(10) : [];
  const fields:[string,string|null|undefined][]=[["الشكل القانوني",client.legalForm],["النشاط",client.activity],["السجل التجاري",client.commercialRegNo],["البطاقة الضريبية",client.taxCardNo],["رقم التسجيل الضريبي",client.taxRegNo],["تسجيل القيمة المضافة",client.vatRegNo],["مأمورية الضرائب",client.taxOffice],["الهاتف",client.phone],["البريد الإلكتروني",client.email],["الموقع الإلكتروني",client.website],["المحافظة",client.addressGovernorate],["المدينة",client.addressCity],["العنوان",client.addressStreet]];
  return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-5xl">
    <Link href="/clients" className="text-sm text-[var(--blue)]">← قائمة العملاء</Link>
    {query.updated==="1" && <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تحديث بيانات العميل.</p>}
    <header className="mt-4 flex flex-wrap items-start justify-between gap-4"><div><p className="font-mono text-xs text-slate-400">{client.code}</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">{client.legalNameAr}</h1><p className="mt-2 text-slate-500">{client.tradeName} · {labels[client.status] || client.status}{client.deletedAt ? " · مؤرشف" : ""}</p></div>{session.permissions.has("docs.view") && <Link href={`/clients/${id}/documents`} className="rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-[var(--navy)]">مستندات العميل</Link>}{session.permissions.has("clients.manage_accounts") && <Link href={`/clients/${id}/accounts`} className="rounded-xl border border-[var(--blue)] px-4 py-3 text-sm font-semibold text-[var(--blue)]">حسابات البوابة</Link>}{session.permissions.has("clients.edit") && !client.deletedAt && <div className="flex flex-wrap gap-2"><Link href={`/clients/${id}/edit`} className="rounded-xl bg-[var(--navy)] px-4 py-3 text-sm font-bold text-white">تعديل البيانات</Link><form action={archiveClient}><input type="hidden" name="clientId" value={id}/><button className="rounded-xl border border-red-200 px-4 py-3 text-sm font-semibold text-red-700">أرشفة الملف</button></form></div>}</header>
    <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">بيانات العميل</h2><div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{fields.map(([label,value])=><div key={label}><p className="text-xs text-slate-400">{label}</p><p className="mt-1 break-words text-sm font-medium text-slate-800">{value || "—"}</p></div>)}</div>{session.permissions.has("clients.edit") && client.internalNotes && <div className="mt-5 border-t border-slate-100 pt-4"><p className="text-xs text-slate-400">ملاحظات داخلية (لا تظهر للعميل)</p><p className="mt-2 whitespace-pre-wrap text-sm">{client.internalNotes}</p></div>}</section>
    <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">العقود المرتبطة</h2>{relatedContracts.length===0?<p className="mt-3 text-sm text-slate-500">لا توجد عقود مسجلة لهذا العميل حتى الآن.</p>:<div className="mt-3 divide-y divide-slate-100">{relatedContracts.map(c=><div key={c.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span className="font-semibold">{c.contractNo}</span><span className="text-slate-500">{c.startDate} — {c.endDate} · {c.status}</span></div>)}</div>}</section>
    {session.permissions.has("audit.view") && <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">آخر العمليات على الملف</h2>{recentAudit.length===0?<p className="mt-3 text-sm text-slate-500">لا توجد عمليات مسجلة.</p>:<ul className="mt-3 space-y-2 text-sm">{recentAudit.map((a,i)=><li key={i} className="flex justify-between gap-3 border-b border-slate-50 py-2"><span>{a.action} {a.actorName ? `· ${a.actorName}` : ""}</span><time className="text-xs text-slate-400">{a.ts.toLocaleString("ar-EG")}</time></li>)}</ul>}</section>}
  </div></main>;
}
