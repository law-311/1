import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq, isNull } from "drizzle-orm";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { clients, documents, documentVersions } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

const visibilityLabels: Record<string,string> = { internal: "داخلي", client: "منشور للعميل" };
export default async function DocumentsIndexPage() {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "docs.view");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const rows = await withTenantScope(db, { userType: "internal" }, (tx) =>
    tx.select({
      id: documents.id, title: documents.title, category: documents.category,
      visibility: documents.visibility, confidentiality: documents.confidentiality,
      updatedAt: documents.updatedAt, clientId: clients.id, clientName: clients.legalNameAr,
      clientCode: clients.code, versionId: documentVersions.id, versionNo: documentVersions.versionNo,
      originalName: documentVersions.originalName, byteSize: documentVersions.byteSize,
    }).from(documents).innerJoin(clients, eq(documents.clientId, clients.id))
      .leftJoin(documentVersions, eq(documents.currentVersionId, documentVersions.id))
      .where(isNull(documents.deletedAt)).orderBy(desc(documents.updatedAt)).limit(200));
  return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <Link href="/dashboard" className="text-sm text-[var(--blue)]">← لوحة التحكم</Link>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">مستندات المكتب والعملاء</h1><p className="mt-2 text-sm text-slate-500">سجل المستندات والإصدارات وحالة إتاحتها للعملاء.</p></header>
    <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-5 py-4 text-sm font-semibold">آخر المستندات <span className="mr-2 text-xs font-normal text-slate-400">{rows.length} سجل (بحد أقصى 200)</span></div>
      {rows.length===0 ? <p className="p-8 text-center text-sm text-slate-500">لا توجد مستندات مسجلة.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-right text-sm"><thead className="bg-slate-50 text-slate-500"><tr><th className="px-4 py-3">المستند</th><th className="px-4 py-3">العميل</th><th className="px-4 py-3">التصنيف</th><th className="px-4 py-3">الإصدار</th><th className="px-4 py-3">الإتاحة</th><th className="px-4 py-3">آخر تحديث</th><th className="px-4 py-3">الملف</th></tr></thead><tbody>{rows.map(row=><tr key={row.id} className="border-t border-slate-100"><td className="px-4 py-4"><p className="font-semibold text-[var(--navy)]">{row.title}</p><p className="mt-1 text-xs text-slate-400">{row.originalName || "لا يوجد إصدار"}</p></td><td className="px-4 py-4"><p>{row.clientName}</p><p className="mt-1 font-mono text-xs text-slate-400">{row.clientCode}</p></td><td className="px-4 py-4">{row.category}</td><td className="px-4 py-4">{row.versionNo ? `v${row.versionNo}` : "—"}</td><td className="px-4 py-4">{visibilityLabels[row.visibility] || row.visibility} · {row.confidentiality==="restricted"?"مقيد":"عادي"}</td><td className="px-4 py-4 text-xs text-slate-500">{row.updatedAt.toLocaleDateString("ar-EG")}</td><td className="px-4 py-4"><Link href={`/clients/${row.clientId}/documents`} className="font-semibold text-[var(--blue)]">فتح الأرشيف ←</Link></td></tr>)}</tbody></table></div>}
    </section>
  </div></main>;
}
