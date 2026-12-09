import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientTaxObligations, clientTaxReturns, clientTaxNotices } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const types: Record<string,string> = { vat: "ضريبة القيمة المضافة", corporate_income: "ضريبة الدخل", payroll: "ضرائب المرتبات", withholding: "الخصم والتحصيل", stamp: "ضريبة الدمغة", other: "أخرى" };
const statuses: Record<string,string> = { pending: "معلق", in_progress: "قيد التنفيذ", prepared: "مجهز", submitted: "تم التقديم", paid: "مسدد", overdue: "متأخر", cancelled: "ملغى", draft: "مسودة", in_review: "قيد المراجعة", approved: "معتمد", rejected: "مرفوض", open: "مفتوح", responded: "تم الرد", closed: "مغلق" };

export default async function TaxHomePage() {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  const canAccess = ["tax.files.view","tax.files.manage","tax.obligations.manage","tax.returns.prepare","tax.returns.review","tax.returns.submit","tax.notices.manage"].some((p)=>session.permissions.has(p));
  if (!canAccess) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const [obligations, returns, notices] = await withTenantScope(db, { userType: "internal" }, async (tx) => Promise.all([
    tx.select({ id: clientTaxObligations.id, client: clients.tradeName, legalName: clients.legalNameAr, code: clients.code, type: clientTaxObligations.obligationType, dueDate: clientTaxObligations.dueDate, status: clientTaxObligations.status })
      .from(clientTaxObligations).innerJoin(clients, eq(clientTaxObligations.clientId, clients.id))
      .where(inArray(clientTaxObligations.status, ["pending","in_progress","prepared","overdue"])).orderBy(asc(clientTaxObligations.dueDate)).limit(8),
    tx.select({ id: clientTaxReturns.id, client: clients.tradeName, legalName: clients.legalNameAr, code: clients.code, type: clientTaxReturns.returnType, status: clientTaxReturns.status, periodStart: clientTaxReturns.periodStart, periodEnd: clientTaxReturns.periodEnd })
      .from(clientTaxReturns).innerJoin(clients, eq(clientTaxReturns.clientId, clients.id))
      .orderBy(desc(clientTaxReturns.createdAt)).limit(8),
    tx.select({ id: clientTaxNotices.id, client: clients.tradeName, legalName: clients.legalNameAr, code: clients.code, authority: clientTaxNotices.authority, dueDate: clientTaxNotices.dueDate, status: clientTaxNotices.status })
      .from(clientTaxNotices).innerJoin(clients, eq(clientTaxNotices.clientId, clients.id))
      .where(inArray(clientTaxNotices.status, ["open","in_progress"])).orderBy(asc(clientTaxNotices.dueDate)).limit(5),
  ]));
  const links = [
    { href: "/tax/profiles", title: "الملفات الضريبية", desc: "أرقام التسجيل والملفات ومأمورية العميل", permission: "tax.files.manage" },
    { href: "/tax/obligations", title: "الالتزامات والمواعيد", desc: "مواعيد الإقرارات والسداد ومتابعة حالتها", permission: "tax.obligations.manage" },
    { href: "/tax/returns", title: "الإقرارات الضريبية", desc: "إعداد الإقرارات ومراجعتها وتوثيق الإيداع", permission: "tax.returns.prepare" },
    { href: "/tax/notices", title: "الإخطارات والمأموريات", desc: "تسجيل إخطارات الجهات والردود والمواعيد", permission: "tax.notices.manage" },
  ];
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl">
    <Link href="/dashboard" className="text-sm text-[var(--blue)]">← لوحة التحكم</Link>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">إدارة الملفات الضريبية</h1><p className="mt-2 text-sm text-slate-500">متابعة الالتزامات والإقرارات والإخطارات لكل عميل داخل المكتب.</p></header>
    <section className="mt-6 grid gap-4 md:grid-cols-3">{links.filter((link)=>session.permissions.has(link.permission)).map((link)=><Link key={link.href} href={link.href} className="rounded-2xl border bg-white p-5 hover:border-[var(--blue)]"><h2 className="font-bold text-[var(--navy)]">{link.title}</h2><p className="mt-2 text-sm text-slate-500">{link.desc}</p><span className="mt-4 inline-block text-sm font-semibold text-[var(--blue)]">فتح القسم ←</span></Link>)}</section>
    <section className="mt-7 grid gap-5 lg:grid-cols-2">
      <div className="overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">الالتزامات القادمة والمتأخرة</div>{obligations.length ? obligations.map((row)=><div key={row.id} className="flex items-center justify-between gap-3 border-b p-4 text-sm last:border-0"><div><p className="font-semibold">{row.code} — {row.client||row.legalName}</p><p className="mt-1 text-slate-500">{types[row.type]||row.type} · الاستحقاق {row.dueDate}</p></div><span className="text-xs">{statuses[row.status]}</span></div>) : <p className="p-6 text-sm text-slate-500">لا توجد التزامات مفتوحة مسجلة.</p>}</div>
      <div className="overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">أحدث الإقرارات</div>{returns.length ? returns.map((row)=><Link key={row.id} href={`/tax/returns/${row.id}`} className="flex items-center justify-between gap-3 border-b p-4 text-sm last:border-0"><div><p className="font-semibold">{row.code} — {row.client||row.legalName}</p><p className="mt-1 text-slate-500">{types[row.type]||row.type} · {row.periodStart} إلى {row.periodEnd}</p></div><span className="text-xs">{statuses[row.status]}</span></Link>) : <p className="p-6 text-sm text-slate-500">لا توجد إقرارات مسجلة.</p>}</div>
    </section>
    <section className="mt-5 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">إخطارات ضريبية مفتوحة</div>{notices.length ? notices.map((row)=><div key={row.id} className="flex items-center justify-between gap-3 border-b p-4 text-sm last:border-0"><div><p className="font-semibold">{row.code} — {row.client||row.legalName}</p><p className="mt-1 text-slate-500">{row.authority} · موعد الرد {row.dueDate||"غير محدد"}</p></div><span>{statuses[row.status]}</span></div>) : <p className="p-6 text-sm text-slate-500">لا توجد إخطارات مفتوحة.</p>}</section>
    <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">هذه الوحدة تسجل الأعمال والمواعيد والمستندات ومرجع الإيداع الخارجي. لا تنفذ إيداعًا إلكترونيًا لدى مصلحة الضرائب أو أي جهة حكومية، ولا تدعي وجود اتصال رسمي قبل توفير واجهة معتمدة وصلاحيات الربط.</p>
  </div></main>;
}
