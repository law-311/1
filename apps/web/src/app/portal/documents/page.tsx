import Link from "next/link";
import { redirect } from "next/navigation";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clientUsers, documentVersions, documents } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getClientSession } from "@/lib/auth";
import { canPreviewInline } from "@/lib/telegram";

const categoryLabels: Record<string,string> = {
  general: "عام", legal: "قانوني", accounting: "محاسبي", tax: "ضريبي",
  contracts: "عقود", identity: "مستندات الشركة", correspondence: "مراسلات",
};
export default async function PortalDocumentsPage() {
  const session = await getClientSession();
  if (!session) redirect("/portal/login?login=expired");
  if (!db) redirect("/portal/login");
  const [account] = await withTenantScope(db, { userType: "client", clientId: session.clientId }, (tx) => tx.select({ mustChangePassword: clientUsers.mustChangePassword }).from(clientUsers).where(eq(clientUsers.id, session.userId)).limit(1));
  if (account?.mustChangePassword) redirect("/portal/change-password");
  const rows = await withTenantScope(db, { userType: "client", clientId: session.clientId }, (tx) =>
    tx.select({
      id: documents.id, title: documents.title, category: documents.category,
      updatedAt: documents.updatedAt, versionId: documentVersions.id,
      originalName: documentVersions.originalName, mimeType: documentVersions.mimeType,
      byteSize: documentVersions.byteSize, versionNo: documentVersions.versionNo,
    }).from(documents).innerJoin(documentVersions, eq(documents.currentVersionId, documentVersions.id))
      .where(and(eq(documents.clientId, session.clientId), eq(documents.visibility, "client"),
        eq(documents.confidentiality, "normal"), isNull(documents.deletedAt), isNotNull(documents.currentVersionId)))
      .orderBy(desc(documents.updatedAt)).limit(200));
  return <main className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-4xl">
    <Link href="/portal" className="text-sm text-[var(--blue)]">← الصفحة الرئيسية</Link>
    <header className="mt-4"><p className="text-sm text-slate-500">بوابة العميل</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">مستندات شركتك</h1><p className="mt-2 text-sm text-slate-500">المستندات التي اعتمدها المكتب للنشر فقط.</p></header>
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
      {rows.length === 0 ? <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">لا توجد مستندات منشورة لحسابك حاليًا.</p> : <div className="divide-y divide-slate-100">{rows.map(doc=><article key={doc.id} className="flex flex-wrap items-center justify-between gap-4 py-4"><div className="min-w-0"><h2 className="font-bold text-[var(--navy)]">{doc.title}</h2><p className="mt-1 text-xs text-slate-500">{categoryLabels[doc.category] || doc.category} · الإصدار {doc.versionNo}</p><p className="mt-1 break-all text-xs text-slate-400">{doc.originalName} · {(doc.byteSize/1024/1024).toFixed(2)} MB · {doc.updatedAt.toLocaleDateString("ar-EG")}</p></div><div className="flex shrink-0 flex-wrap gap-2">{canPreviewInline(doc.mimeType) && <Link href={`/api/files/${doc.versionId}?preview=1`} target="_blank" rel="noreferrer" className="rounded-xl border border-[var(--blue)] px-4 py-2.5 text-sm font-semibold text-[var(--blue)]">معاينة</Link>}<Link href={`/api/files/${doc.versionId}`} className="rounded-xl bg-[var(--navy)] px-4 py-2.5 text-sm font-semibold text-white">تنزيل المستند</Link></div></article>)}</div>}
    </section>
  </div></main>;
}
