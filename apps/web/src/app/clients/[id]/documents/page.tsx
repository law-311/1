import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq, isNull } from "drizzle-orm";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { clients, documents, documentVersions } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";
import { archiveDocument, publishDocument, withdrawDocument } from "./actions";
import { DocumentUploadForm } from "./document-upload-form";

const visibilityLabels: Record<string,string> = { internal: "داخلي — غير منشور", client: "منشور للعميل" };
const confidentialityLabels: Record<string,string> = { normal: "عادي", restricted: "مقيد" };
export default async function ClientDocumentsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ published?: string; withdrawn?: string; archived?: string; error?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  requirePermission(session, "docs.view");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const { id } = await params;
  const query = await searchParams;
  const [client] = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select({ id: clients.id, name: clients.legalNameAr, code: clients.code })
      .from(clients).where(and(eq(clients.id, id), isNull(clients.deletedAt))).limit(1));
  if (!client) notFound();
  const rows = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select({
      id: documents.id, title: documents.title, category: documents.category,
      visibility: documents.visibility, confidentiality: documents.confidentiality,
      createdAt: documents.createdAt, currentVersionId: documentVersions.id,
      versionNo: documentVersions.versionNo, originalName: documentVersions.originalName,
      mimeType: documentVersions.mimeType, byteSize: documentVersions.byteSize,
      checksum: documentVersions.checksum, uploadedAt: documentVersions.createdAt,
    }).from(documents).leftJoin(documentVersions, eq(documents.currentVersionId, documentVersions.id))
      .where(and(eq(documents.clientId, id), isNull(documents.deletedAt)))
      .orderBy(desc(documents.updatedAt)).limit(200));
  const history = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select({
      documentId: documentVersions.documentId, id: documentVersions.id,
      versionNo: documentVersions.versionNo, originalName: documentVersions.originalName,
      byteSize: documentVersions.byteSize, createdAt: documentVersions.createdAt,
    }).from(documentVersions).innerJoin(documents, eq(documentVersions.documentId, documents.id))
      .where(and(eq(documents.clientId, id), isNull(documents.deletedAt)))
      .orderBy(desc(documentVersions.versionNo)).limit(1000));
  const grouped = new Map<string, typeof history>();
  for (const version of history) grouped.set(version.documentId, [...(grouped.get(version.documentId) || []), version]);
  return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <Link href={`/clients/${id}`} className="text-sm text-[var(--blue)]">← ملف العميل</Link>
    <header className="mt-4"><p className="font-mono text-xs text-slate-400">{client.code}</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">مستندات العميل</h1><p className="mt-2 text-sm text-slate-500">{client.name}</p></header>
    {query.published && <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم نشر المستند للعميل.</p>}
    {query.withdrawn && <p className="mt-4 rounded-xl bg-slate-100 p-3 text-sm text-slate-700">تم سحب المستند من بوابة العميل.</p>}
    {query.archived && <p className="mt-4 rounded-xl bg-slate-100 p-3 text-sm text-slate-700">تمت أرشفة المستند.</p>}
    {query.error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">تعذر تنفيذ الإجراء. تحقق من حالة المستند وصلاحياتك.</p>}
    {session.permissions.has("docs.upload") && <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-bold text-[var(--navy)]">إضافة مستند أو إصدار جديد</h2><p className="mt-1 text-xs text-slate-500">كل رفع ينشئ إصدارًا جديدًا غير قابل للاستبدال، ويعود المستند إلى الحالة الداخلية حتى إعادة اعتماده.</p><div className="mt-4"><DocumentUploadForm clientId={id}/></div></section>}
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold text-[var(--navy)]">أرشيف المستندات</h2><span className="text-xs text-slate-500">{rows.length} مستند</span></div>
    {rows.length===0 ? <p className="mt-5 rounded-xl bg-slate-50 p-5 text-center text-sm text-slate-500">لا توجد مستندات لهذا العميل.</p> : <div className="mt-3 divide-y divide-slate-100">{rows.map(doc=><article key={doc.id} className="py-5"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-bold text-[var(--navy)]">{doc.title}</h3><p className="mt-1 text-xs text-slate-500">{doc.category} · {visibilityLabels[doc.visibility] || doc.visibility} · {confidentialityLabels[doc.confidentiality] || doc.confidentiality}</p>{doc.originalName && <p className="mt-1 break-all text-xs text-slate-400">{doc.originalName} · الإصدار {doc.versionNo} · {(doc.byteSize! / 1024 / 1024).toFixed(2)} MB</p>}</div><div className="flex flex-wrap gap-2">{doc.currentVersionId && (doc.confidentiality!=="restricted" || session.permissions.has("docs.download_restricted")) && <Link href={`/api/files/${doc.currentVersionId}`} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold">تنزيل الإصدار الحالي</Link>}{session.permissions.has("docs.approve") && (doc.visibility==="client" ? <form action={withdrawDocument}><input type="hidden" name="clientId" value={id}/><input type="hidden" name="documentId" value={doc.id}/><button className="rounded-lg border border-amber-300 px-3 py-2 text-xs font-semibold text-amber-800">سحب النشر</button></form> : <form action={publishDocument}><input type="hidden" name="clientId" value={id}/><input type="hidden" name="documentId" value={doc.id}/><button disabled={!doc.currentVersionId || doc.confidentiality!=="normal"} className="rounded-lg bg-[var(--navy)] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">اعتماد ونشر</button></form>)}{session.permissions.has("docs.delete") && <form action={archiveDocument}><input type="hidden" name="clientId" value={id}/><input type="hidden" name="documentId" value={doc.id}/><button className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700">أرشفة</button></form>}</div></div>
    <details className="mt-3"><summary className="cursor-pointer text-xs font-semibold text-[var(--blue)]">سجل الإصدارات ({(grouped.get(doc.id)||[]).length})</summary><ul className="mt-2 space-y-2 border-r-2 border-slate-100 pr-3">{(grouped.get(doc.id)||[]).map(v=><li key={v.id} className="flex flex-wrap justify-between gap-2 text-xs text-slate-500"><span>الإصدار {v.versionNo} · {v.originalName} · {(v.byteSize/1024/1024).toFixed(2)} MB · {v.createdAt.toLocaleString("ar-EG")}</span>{(doc.confidentiality!=="restricted" || session.permissions.has("docs.download_restricted")) && <Link href={`/api/files/${v.id}`} className="font-semibold text-[var(--blue)]">تنزيل</Link>}</li>)}</ul></details>{session.permissions.has("docs.upload") && <details className="mt-3 rounded-xl bg-slate-50 p-3"><summary className="cursor-pointer text-xs font-semibold text-[var(--blue)]">رفع إصدار جديد لهذا المستند</summary><div className="mt-3"><DocumentUploadForm clientId={id} documentId={doc.id} defaultTitle={doc.title} defaultCategory={doc.category} defaultConfidentiality={doc.confidentiality}/></div></details>}</article>)}</div>}
    </section></div></main>;
}
