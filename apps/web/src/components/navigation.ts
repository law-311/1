/**
 * Unified internal navigation — single source of truth for every internal module.
 * The header and the dashboard both render from this file so no module can
 * disappear from one surface while existing on the other.
 *
 * Permission gating stays inside each page (they redirect to /dashboard or
 * /login). The navigation only declares where a module lives; it never grants
 * access by itself.
 *
 * Identity is preserved: Navy #0b2545, Blue #1d6fb8, Gold #c9a227, Arabic RTL.
 */
export type NavItem = {
  href: string;
  label: string;
  description: string;
  /** Short visual marker shown on grouped cards (initials, not an icon font). */
  marker: string;
};

export type NavGroup = {
  id: string;
  title: string;
  accent: "navy" | "blue" | "gold";
  items: NavItem[];
};

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "finance",
    title: "المحاسبي والضريبي",
    accent: "navy",
    items: [
      {
        href: "/accounting",
        label: "النظام المحاسبي",
        description: "السنوات المالية ودليل الحسابات والقيود والأستاذ العام وميزان المراجعة والتقارير المالية لكل عميل على حدة.",
        marker: "مح",
      },
      {
        href: "/tax",
        label: "الإدارة الضريبية",
        description: "ملفات العملاء والالتزامات والإقرارات والإخطارات الضريبية.",
        marker: "ضر",
      },
      {
        href: "/billing/invoices",
        label: "فواتير العملاء والتحصيل",
        description: "إصدار الفواتير ومتابعة السداد وإثبات التحصيل.",
        marker: "فو",
      },
    ],
  },
  {
    id: "legal",
    title: "القانوني والرسمي",
    accent: "blue",
    items: [
      {
        href: "/legal/cases",
        label: "القضايا والجلسات",
        description: "ملفات القضايا ومواعيد الجلسات والإجراءات القانونية.",
        marker: "قض",
      },
      {
        href: "/legal/portals",
        label: "البوابات الرسمية",
        description: "مصادر التشريعات والمحاكم والضرائب والجمارك.",
        marker: "بو",
      },
      {
        href: "/legal/authorities",
        label: "التكاملات الحكومية",
        description: "سجل الجهات والخدمات الرسمية والمصادر القانونية مع البديل اليدوي الموثق.",
        marker: "حك",
      },
      {
        href: "/calendar",
        label: "الأجندة والمواعيد",
        description: "الجلسات القضائية ومواعيد الالتزامات الضريبية القادمة.",
        marker: "أج",
      },
    ],
  },
  {
    id: "operations",
    title: "العملاء والتشغيل",
    accent: "gold",
    items: [
      {
        href: "/clients",
        label: "إدارة العملاء",
        description: "قائمة الشركات وملفات العملاء.",
        marker: "عم",
      },
      {
        href: "/contracts",
        label: "العقود والخدمات",
        description: "إنشاء العقود ومراجعتها واعتمادها.",
        marker: "عق",
      },
      {
        href: "/services",
        label: "كتالوج الخدمات",
        description: "عرض وإدارة الخدمات وأسعارها الافتراضية.",
        marker: "خد",
      },
      {
        href: "/requests",
        label: "طلبات العملاء",
        description: "استقبال الطلبات والرد عليها ومتابعة حالتها.",
        marker: "طل",
      },
      {
        href: "/tasks",
        label: "إدارة المهام",
        description: "إسناد الأعمال ومتابعة التنفيذ والمراجعة والاعتماد.",
        marker: "مه",
      },
      {
        href: "/documents",
        label: "المستندات",
        description: "أرشيف المكتب وملفات العملاء والإصدارات والنشر.",
        marker: "مس",
      },
      {
        href: "/notifications",
        label: "الإشعارات",
        description: "تنبيهات الجلسات والمهام والعقود والفواتير والمستندات.",
        marker: "إش",
      },
    ],
  },
  {
    id: "admin",
    title: "الإدارة والإعدادات",
    accent: "navy",
    items: [
      {
        href: "/settings/roles",
        label: "الأدوار والصلاحيات",
        description: "إدارة أدوار الفريق والتحكم الدقيق في الصلاحيات.",
        marker: "أد",
      },
      {
        href: "/settings/users",
        label: "الموظفون والمستخدمون",
        description: "حسابات فريق المكتب والأقسام والأدوار.",
        marker: "مو",
      },
      {
        href: "/settings/organization",
        label: "بيانات المؤسسة والأقسام",
        description: "إعداد المؤسسة والسنة المالية وإدارة الأقسام.",
        marker: "مؤ",
      },
      {
        href: "/settings/subscriptions",
        label: "الاشتراكات",
        description: "خطط الاشتراكات وحدود الاستخدام وحالة كل اشتراك.",
        marker: "اش",
      },
      {
        href: "/settings/telegram/inbox",
        label: "مراجعة وارد Telegram",
        description: "مراجعة الملفات الواصلة إلى قناة Telegram وربطها بالعملاء.",
        marker: "تل",
      },
    ],
  },
];

/** Flat list in display order (used by the header pills). */
export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

/** Human-readable label for breadcrumbs, covering every internal route. */
export function navLabelFor(path: string): string {
  if (path === "/dashboard") return "لوحة التحكم";
  if (path === "/notifications") return "الإشعارات";
  if (path === "/calendar") return "الأجندة والمواعيد";
  if (path === "/change-password") return "تغيير كلمة المرور";
  if (/^\/clients(\/|$)/.test(path)) {
    if (path.endsWith("/new")) return "عميل جديد";
    if (path.includes("/edit")) return "تعديل بيانات العميل";
    if (path.includes("/documents")) return "أرشيف العميل";
    if (path.includes("/accounts")) return "حسابات العميل";
    if (path.includes("/contacts")) return "جهات اتصال العميل";
    return path.split("/").length > 3 ? "ملف العميل" : "العملاء";
  }
  if (/^\/contracts(\/|$)/.test(path)) return path.endsWith("/new") ? "عقد جديد" : path.split("/").length > 2 ? "تفاصيل العقد" : "العقود";
  if (path.startsWith("/legal/cases")) return path.split("/").length > 3 ? "تفاصيل القضية" : "القضايا والجلسات";
  if (path.startsWith("/legal/authorities")) return "التكاملات الحكومية";
  if (path.startsWith("/legal/portals")) return "البوابات الرسمية";
  if (/^\/accounting(\/|$)/.test(path)) {
    if (path === "/accounting") return "النظام المحاسبي";
    if (path.startsWith("/accounting/fiscal-years")) return "السنوات المالية";
    if (path.startsWith("/accounting/opening-balances")) return "الأرصدة الافتتاحية";
    if (path.startsWith("/accounting/parties")) return "العملاء والموردون";
    if (path.startsWith("/accounting/inventory")) return "الأصناف والمخزون";
    if (path.startsWith("/accounting/purchases")) return "فواتير المشتريات";
    if (path.startsWith("/accounting/mappings")) return "ربط الحسابات التشغيلية";
    if (path.startsWith("/accounting/accounts")) return "دليل الحسابات";
    if (path.startsWith("/accounting/journals")) return "القيود اليومية";
    if (path.startsWith("/accounting/publications")) return "نشر التقارير للعميل";
    if (path.startsWith("/accounting/reports/general-ledger")) return "الأستاذ العام";
    if (path.startsWith("/accounting/reports/trial-balance")) return "ميزان المراجعة";
    if (path.startsWith("/accounting/reports/income-statement")) return "قائمة الدخل";
    if (path.startsWith("/accounting/reports/balance-sheet")) return "قائمة المركز المالي";
    if (path.startsWith("/accounting/reports/cash-flow")) return "التدفقات النقدية";
    if (path.startsWith("/accounting/reports/export")) return "تصدير التقارير";
    return "النظام المحاسبي";
  }
  if (/^\/tax(\/|$)/.test(path)) {
    if (path === "/tax") return "الإدارة الضريبية";
    if (path.startsWith("/tax/obligations")) return "الالتزامات الضريبية";
    if (path.startsWith("/tax/returns")) return "الإقرارات الضريبية";
    if (path.startsWith("/tax/notices")) return "الإخطارات الضريبية";
    if (path.startsWith("/tax/profiles")) return "الملفات الضريبية";
    return "الإدارة الضريبية";
  }
  if (path.startsWith("/billing/invoices")) return "فواتير العملاء والتحصيل";
  if (path.startsWith("/tasks")) return path.split("/").length > 2 ? "تفاصيل المهمة" : "إدارة المهام";
  if (path.startsWith("/requests")) return "طلبات العملاء";
  if (path.startsWith("/documents")) return "المستندات";
  if (path.startsWith("/services")) return "الخدمات";
  if (path.startsWith("/settings/roles")) return "الأدوار والصلاحيات";
  if (path.startsWith("/settings/users")) return "الموظفون والمستخدمون";
  if (path.startsWith("/settings/organization")) return "بيانات المؤسسة";
  if (path.startsWith("/settings/subscriptions")) return "الاشتراكات";
  if (path.startsWith("/settings/telegram/inbox")) return "مراجعة وارد Telegram";
  return "النظام الداخلي";
}

/** True when the current pathname is inside the given href (exact or nested). */
export function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
