import Link from "next/link";
import { redirect } from "next/navigation";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";

export default async function AccountingHomePage() {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  const canView = ["acc.entries.view", "acc.coa.manage", "acc.periods.close", "acc.entries.create", "acc.entries.post", "acc.entries.reverse", "acc.fiscal_years.manage", "acc.purchases.manage"].some((p) => session.permissions.has(p));
  if (!canView) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const links = [
    { href: "/accounting/fiscal-years", title: "السنوات المالية", description: "إدارة الفترات المالية لكل عميل", permission: "acc.entries.view" },
    { href: "/accounting/opening-balances", title: "الأرصدة الافتتاحية", description: "إدخال أرصدة بداية السنة لكل حساب وعملة", permission: "acc.opening_balances.manage" },
    { href: "/accounting/parties", title: "العملاء والموردون", description: "دليل الأطراف المحاسبية لكل عميل", permission: "acc.parties.manage" },
    { href: "/accounting/inventory", title: "الأصناف والمخزون", description: "دليل الأصناف وحركة ورصيد المخزون", permission: "acc.inventory.manage" },
    { href: "/accounting/purchases", title: "فواتير المشتريات", description: "فواتير الموردين واستلام المخزون وترحيل مستحقاتهم", permission: "acc.purchases.manage" },
    { href: "/accounting/mappings", title: "ربط الحسابات التشغيلية", description: "ربط حسابات الفواتير والتحصيل والمخزون والمشتريات", permission: "acc.coa.manage" },
    { href: "/accounting/accounts", title: "دليل الحسابات", description: "عرض شجرة الحسابات وتصنيفاتها", permission: "acc.entries.view" },
    { href: "/accounting/journals", title: "القيود اليومية", description: "متابعة القيود والمسودات والقيود المرحلة", permission: "acc.entries.view" },
    { href: "/accounting/reports/general-ledger", title: "الأستاذ العام", description: "تفاصيل حركة الحساب والرصيد الجاري", permission: "acc.entries.view" },
    { href: "/accounting/reports/trial-balance", title: "ميزان المراجعة", description: "أرصدة الحسابات من القيود المرحلة", permission: "acc.entries.view" },
    { href: "/accounting/reports/income-statement", title: "قائمة الدخل", description: "الإيرادات والمصروفات والتكاليف خلال السنة المالية", permission: "acc.reports.view" },
    { href: "/accounting/reports/balance-sheet", title: "قائمة المركز المالي", description: "الأصول والالتزامات وحقوق الملكية حسب العملة", permission: "acc.reports.view" },
    { href: "/accounting/reports/cash-flow", title: "التدفقات النقدية", description: "مقبوضات ومدفوعات حسابات الصندوق والبنوك حسب طرف القيد", permission: "acc.reports.view" },
    { href: "/accounting/publications", title: "نشر التقارير للعميل", description: "إنشاء لقطات مالية ونشرها في بوابة العميل", permission: "acc.reports.view" },
  ];
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl">
    <Link href="/dashboard" className="text-sm text-[var(--blue)]">← لوحة التحكم</Link>
    <header className="mt-4"><p className="text-sm text-slate-500">إدارة ملفات العملاء</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">النظام المحاسبي</h1><p className="mt-2 text-sm text-slate-600">السنوات المالية ودليل الحسابات والقيود المزدوجة لكل عميل على حدة.</p></header>
    <section className="mt-7 grid gap-4 md:grid-cols-2 lg:grid-cols-3">{links.filter((item) => session.permissions.has(item.permission) || (item.href.endsWith("/accounts") && session.permissions.has("acc.coa.manage")) || (item.href.endsWith("/fiscal-years") && session.permissions.has("acc.periods.close"))).map((item) => <Link key={item.href} href={item.href} className="rounded-2xl border border-slate-200 bg-white p-6 transition hover:border-[var(--blue)]"><h2 className="text-lg font-bold text-[var(--navy)]">{item.title}</h2><p className="mt-2 text-sm text-slate-500">{item.description}</p><span className="mt-5 inline-block text-sm font-semibold text-[var(--blue)]">فتح القسم ←</span></Link>)}</section>
    <p className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">التقارير تحتسب القيود المرحلة فقط، ولا تُدخل المسودات ضمن الأرصدة. تبقى مراجعة واعتماد تكامل قاعدة البيانات ضمن المرحلة المخصصة لذلك.</p>
  </div></main>;
}
