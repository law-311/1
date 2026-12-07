import Link from "next/link";
import { redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientChartAccounts } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const types: Record<string,string> = {asset:"أصول",liability:"التزامات",equity:"حقوق ملكية",revenue:"إيرادات",expense:"مصروفات",cost:"تكاليف"};
export default async function ChartOfAccountsPage() {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("acc.entries.view") && !session.permissions.has("acc.coa.manage")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const rows = await withTenantScope(db, { userType: "internal" }, (tx) => tx.select({
    id: clientChartAccounts.id, clientCode: clients.code, clientName: clients.tradeName,
    legalName: clients.legalNameAr, accountCode: clientChartAccounts.accountCode,
    name: clientChartAccounts.nameAr, type: clientChartAccounts.accountType,
    normalBalance: clientChartAccounts.normalBalance, parentId: clientChartAccounts.parentId,
    postable: clientChartAccounts.isPostable, active: clientChartAccounts.isActive,
  }).from(clientChartAccounts).innerJoin(clients, eq(clientChartAccounts.clientId, clients.id))
    .orderBy(asc(clients.tradeName), asc(clientChartAccounts.accountCode)).limit(1000));
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl"><Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link><header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">دليل الحسابات</h1><p className="mt-2 text-sm text-slate-500">دليل مستقل لكل عميل مع الحفاظ على التسلسل الهرمي وقابلية الترحيل.</p>{session.permissions.has("acc.coa.manage")&&<Link href="/accounting/accounts/new" className="mt-4 inline-block rounded-xl bg-[var(--navy)] px-4 py-2 text-sm font-bold text-white">إضافة حساب</Link>}</header>
    <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="border-b border-slate-100 p-4 text-sm text-slate-600">{rows.length} حساب</div>{rows.length===0?<p className="p-10 text-center text-sm text-slate-500">لا توجد حسابات مسجلة. لن يتم إنشاء دليل افتراضي نيابة عن العميل.</p>:<div className="overflow-x-auto"><table className="w-full min-w-[900px] text-right text-sm"><thead className="bg-slate-50 text-slate-600"><tr><th className="p-4">العميل</th><th className="p-4">كود الحساب</th><th className="p-4">اسم الحساب</th><th className="p-4">التصنيف</th><th className="p-4">الرصيد الطبيعي</th><th className="p-4">النوع</th><th className="p-4">الحالة</th></tr></thead><tbody>{rows.map((r)=><tr key={r.id} className="border-t border-slate-100"><td className="p-4">{r.clientCode} — {r.clientName||r.legalName}</td><td className="p-4 font-mono">{r.accountCode}</td><td className="p-4">{r.parentId?"↳ ":""}{r.name}{session.permissions.has("acc.coa.manage")&&<Link className="mr-3 text-[var(--blue)]" href={`/accounting/accounts/${r.id}/edit`}>تعديل</Link>}</td><td className="p-4">{types[r.type]||r.type}</td><td className="p-4">{r.normalBalance==="debit"?"مدين":"دائن"}</td><td className="p-4">{r.postable?"يقبل الترحيل":"رئيسي"}</td><td className="p-4">{r.active?"نشط":"غير نشط"}</td></tr>)}</tbody></table></div>}</section>
  </div></main>;
}
