import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clientUsers, legalCases, legalHearings, legalCaseDocuments, legalCaseEvents, documents, documentVersions } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getClientSession } from "@/lib/auth";
import { getNextVisibleHearingDate } from "@/lib/legal-portal";

export default async function PortalCasesPage() {
  const session = await getClientSession();
  if (!session) redirect("/portal/login?login=expired");
  if (!db) redirect("/portal/login");

  const [account] = await withTenantScope(db, { userType: "client", clientId: session.clientId }, (tx) =>
    tx.select({ mustChangePassword: clientUsers.mustChangePassword })
      .from(clientUsers)
      .where(eq(clientUsers.id, session.userId))
      .limit(1),
  );
  if (account?.mustChangePassword) redirect("/portal/change-password");

  const rows = await withTenantScope(db, { userType: "client", clientId: session.clientId }, (tx) =>
    tx.select({
      id: legalCases.id,
      caseNo: legalCases.caseNo,
      caseType: legalCases.caseType,
      court: legalCases.court,
      caseNumber: legalCases.caseNumber,
      caseYear: legalCases.caseYear,
      subject: legalCases.subject,
      sourceReference: legalCases.sourceReference,
      status: legalCases.status,
    })
      .from(legalCases)
      .where(and(eq(legalCases.clientId, session.clientId), eq(legalCases.clientVisible, true)))
      .orderBy(desc(legalCases.updatedAt))
      .limit(100),
  );

  const ids = rows.map((row) => row.id);
  const hearings = ids.length
    ? await withTenantScope(db, { userType: "client", clientId: session.clientId }, (tx) =>
        tx.select({
          id: legalHearings.id,
          caseId: legalHearings.caseId,
          hearingDate: legalHearings.hearingDate,
          hearingTime: legalHearings.hearingTime,
          court: legalHearings.court,
          purpose: legalHearings.purpose,
          outcome: legalHearings.outcome,
        })
          .from(legalHearings)
          .innerJoin(legalCases, eq(legalCases.id, legalHearings.caseId))
          .where(and(
            eq(legalHearings.clientId, session.clientId),
            eq(legalHearings.clientVisible, true),
            eq(legalCases.clientId, session.clientId),
            eq(legalCases.clientVisible, true),
            inArray(legalHearings.caseId, ids),
          ))
          .orderBy(asc(legalHearings.hearingDate))
          .limit(300),
      )
    : [];

  const caseEvents = ids.length
    ? await withTenantScope(db, { userType: "client", clientId: session.clientId }, (tx) =>
        tx.select({
          id: legalCaseEvents.id, caseId: legalCaseEvents.caseId, eventType: legalCaseEvents.eventType,
          title: legalCaseEvents.title, details: legalCaseEvents.details, eventDate: legalCaseEvents.eventDate,
          dueDate: legalCaseEvents.dueDate, status: legalCaseEvents.status, externalReference: legalCaseEvents.externalReference,
        }).from(legalCaseEvents)
          .innerJoin(legalCases, eq(legalCases.id, legalCaseEvents.caseId))
          .where(and(
            eq(legalCaseEvents.clientId, session.clientId), eq(legalCaseEvents.clientVisible, true),
            eq(legalCases.clientId, session.clientId), eq(legalCases.clientVisible, true),
            inArray(legalCaseEvents.caseId, ids),
          ))
          .orderBy(asc(legalCaseEvents.eventDate)).limit(500),
      )
    : [];

  const caseDocuments = ids.length
    ? await withTenantScope(db, { userType: "client", clientId: session.clientId }, (tx) =>
        tx.select({
          caseId: legalCaseDocuments.caseId,
          title: documents.title,
          category: documents.category,
          versionId: documentVersions.id,
          originalName: documentVersions.originalName,
          versionNo: documentVersions.versionNo,
        })
          .from(legalCaseDocuments)
          .innerJoin(legalCases, eq(legalCases.id, legalCaseDocuments.caseId))
          .innerJoin(documents, eq(documents.id, legalCaseDocuments.documentId))
          .innerJoin(documentVersions, eq(documents.currentVersionId, documentVersions.id))
          .where(and(
            eq(legalCaseDocuments.clientId, session.clientId),
            eq(legalCaseDocuments.clientVisible, true),
            eq(legalCases.clientVisible, true),
            eq(documents.visibility, "client"),
            eq(documents.confidentiality, "normal"),
            isNull(documents.deletedAt),
            inArray(legalCaseDocuments.caseId, ids),
          ))
          .orderBy(desc(documents.updatedAt))
          .limit(300),
      )
    : [];

  const eventsByCase = new Map<string, typeof caseEvents>();
  for (const event of caseEvents) {
    const existing = eventsByCase.get(event.caseId);
    if (existing) existing.push(event);
    else eventsByCase.set(event.caseId, [event]);
  }

  const documentsByCase = new Map<string, typeof caseDocuments>();
  for (const document of caseDocuments) {
    const existing = documentsByCase.get(document.caseId);
    if (existing) existing.push(document);
    else documentsByCase.set(document.caseId, [document]);
  }

  const hearingsByCase = new Map<string, typeof hearings>();
  for (const hearing of hearings) {
    const existing = hearingsByCase.get(hearing.caseId);
    if (existing) existing.push(hearing);
    else hearingsByCase.set(hearing.caseId, [hearing]);
  }

  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const safeExternalUrl=(value:string|null|undefined)=>{if(!value)return null;try{const url=new URL(value);return url.protocol==="https:"||url.protocol==="http:"?url.toString():null;}catch{return null;}};

  const labels: Record<string, string> = {
    open: "منظورة",
    suspended: "موقوفة",
    reserved: "محجوزة للحكم",
    judgment_issued: "صدر فيها حكم",
    closed: "مغلقة",
  };

  return (
    <main className="min-h-screen px-4 py-8 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <Link href="/portal" className="text-sm text-[var(--blue)]">← بوابة شركتك</Link>
        <header className="mt-4">
          <p className="text-sm text-slate-500">المعلومات التي نشرها المكتب</p>
          <h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">قضايا شركتك</h1>
          <p className="mt-2 text-sm text-slate-500">لا تعرض هذه الصفحة الملاحظات الداخلية أو الإجراءات غير المنشورة.</p>
        </header>

        <section className="mt-6 space-y-4">
          {rows.length === 0 ? (
            <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              لا توجد قضايا منشورة لحسابك.
            </p>
          ) : rows.map((c) => {
            const caseHearings = hearingsByCase.get(c.id) ?? [];
            const publishedDocuments = documentsByCase.get(c.id) ?? [];
            const publishedEvents = eventsByCase.get(c.id) ?? [];
            const nextPublishedHearing = getNextVisibleHearingDate(c.id, caseHearings, today);
            return (
              <article key={c.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-xs text-slate-400">{c.caseNo}</p>
                    <h2 className="mt-1 font-bold text-[var(--navy)]">{c.subject}</h2>{safeExternalUrl(c.sourceReference)?<a href={safeExternalUrl(c.sourceReference)!} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs text-[var(--blue)] underline">فتح مرجع القضية الخارجي</a>:null}
                    <p className="mt-1 text-sm text-slate-500">
                      {c.caseType} · {c.court} · {c.caseNumber || "—"}/{c.caseYear || "—"}
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs">{labels[c.status] || c.status}</span>
                </div>
                <p className="mt-3 text-sm text-slate-600">
                  الجلسة القادمة: {nextPublishedHearing || "لا يوجد موعد منشور"}
                </p>
                {publishedDocuments.length > 0 ? (
                  <div className="mt-3 border-t border-slate-100 pt-3">
                    <h3 className="text-sm font-semibold">مستندات القضية المنشورة</h3>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {publishedDocuments.map((document) => (
                        <Link key={document.versionId} href={"/api/files/" + document.versionId} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[var(--blue)]">
                          {document.title} · تنزيل
                        </Link>
                      ))}
                    </div>
                  </div>
                ) : null}
                {publishedEvents.length > 0 ? (
                  <div className="mt-3 border-t border-slate-100 pt-3">
                    <h3 className="text-sm font-semibold">الإجراءات والمواعيد المنشورة</h3>
                    {publishedEvents.map((event) => (
                      <div key={event.id} className="mt-2 rounded-lg bg-slate-50 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold">{event.title}</p>
                          <span className="text-xs text-slate-500">{event.eventDate}{event.dueDate ? " · الاستحقاق " + event.dueDate : ""}</span>
                        </div>
                        {event.details ? <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{event.details}</p> : null}
                        {event.externalReference && (event.externalReference.startsWith("https://") || event.externalReference.startsWith("http://")) ? <a href={event.externalReference} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs text-[var(--blue)] underline">فتح المرجع الخارجي</a> : null}
                      </div>
                    ))}
                  </div>
                ) : null}
                <div className="mt-3 border-t border-slate-100 pt-3">
                  <h3 className="text-sm font-semibold">الجلسات المنشورة</h3>
                  {caseHearings.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">لا توجد جلسات منشورة.</p>
                  ) : caseHearings.map((hearing) => (
                    <div key={hearing.id} className="mt-2 rounded-lg bg-slate-50 p-3">
                      <p className="text-sm font-semibold">
                        {hearing.hearingDate} {hearing.hearingTime || ""} · {hearing.purpose}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">{hearing.court} · {hearing.outcome}</p>
                    </div>
                  ))}
                </div>
              </article>
            );
          })}
        </section>
      </div>
    </main>
  );
}
