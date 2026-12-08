import postgres from "postgres";
import { normalizeDatabaseUrl } from "./connection";

const url = normalizeDatabaseUrl(process.env.DATABASE_URL);
if (!url) throw new Error("DATABASE_URL is required");

const sql = postgres(url, { max: 1, ssl: "require" });
const departments = [
  ["legal", "القسم القانوني"], ["accounting", "القسم المحاسبي"],
  ["tax", "القسم الضريبي"], ["admin", "الإدارة"], ["visits", "الزيارات"],
  ["marketing", "التسويق"], ["management", "الإدارة العامة"],
];
const roles = [
  ["super_admin", "المدير العام", "internal"], ["dept_manager", "مدير قسم", "internal"],
  ["lawyer", "محامي", "internal"], ["accountant", "محاسب", "internal"],
  ["tax_officer", "مسؤول ضرائب", "internal"], ["secretary", "سكرتارية", "internal"],
  ["visits_marketing", "زيارات وتسويق", "internal"], ["client", "العميل", "client"],
];
const permissionDefinitions: Array<[string, string]> = [
  ["clients.view", "عرض العملاء"], ["clients.create", "إنشاء عميل"],
  ["clients.edit", "تعديل بيانات العميل"], ["clients.archive", "أرشفة العميل"],
  ["clients.view_financials", "عرض البيانات المالية للعميل"],
  ["clients.manage_accounts", "إدارة حسابات بوابة العميل"],
  ["contracts.view", "عرض العقود"], ["contracts.create", "إنشاء عقد"],
  ["contracts.edit", "تعديل العقد"], ["contracts.approve", "اعتماد عقد"],
  ["contracts.annex", "إدارة ملاحق العقود"], ["contracts.terminate", "إنهاء العقد"],
  ["services.view", "عرض الخدمات"], ["services.manage", "إدارة كتالوج الخدمات"],
  ["legal.cases.view", "عرض القضايا"], ["legal.cases.create", "إنشاء قضية"],
  ["legal.cases.edit", "تعديل القضية"], ["legal.cases.close", "إغلاق القضية"],
  ["legal.hearings.manage", "إدارة الجلسات"], ["legal.consultations.write", "كتابة الاستشارات"],
  ["legal.consultations.approve", "اعتماد الاستشارات"], ["legal.claims.manage", "إدارة المطالبات"],
  ["legal.labor.manage", "إدارة شؤون العمل"], ["legal.library.view", "عرض المكتبة القانونية"],
  ["legal.library.manage", "إدارة المكتبة القانونية"],
  ["acc.coa.manage", "إدارة دليل الحسابات"], ["acc.fiscal_years.manage", "إدارة السنوات المالية"], ["acc.opening_balances.manage", "إدارة الأرصدة الافتتاحية"], ["acc.entries.view", "عرض القيود"],
  ["acc.entries.create", "إنشاء القيود"], ["acc.entries.review", "مراجعة القيود"],
  ["acc.entries.post", "ترحيل القيود"], ["acc.entries.reverse", "عكس القيود المرحلة"], ["acc.periods.close", "إقفال الفترات المحاسبية"],
  ["acc.reports.view", "عرض التقارير المحاسبية"], ["acc.inventory.manage", "إدارة المخزون"],
  ["acc.parties.manage", "إدارة العملاء والموردين المحاسبيين"],
  ["acc.purchases.manage", "إدارة فواتير المشتريات واستلام المخزون"],
  ["acc.reports.publish", "نشر التقارير المالية للعملاء"],
  ["tax.files.view", "عرض الملفات الضريبية"], ["tax.files.manage", "إدارة الملفات الضريبية"],
  ["tax.returns.prepare", "إعداد الإقرارات"], ["tax.returns.review", "مراجعة الإقرارات"],
  ["tax.returns.submit", "تقديم الإقرارات"], ["tax.obligations.manage", "إدارة الالتزامات الضريبية"],
  ["tax.assessments.manage", "إدارة الفحص والتسويات"], ["tax.notices.manage", "إدارة الإخطارات"],
  ["tax.rules.manage", "إدارة القواعد الضريبية"],
  ["tasks.view_all", "عرض جميع المهام"], ["tasks.view_department", "عرض مهام القسم"],
  ["tasks.view_assigned", "عرض المهام المسندة"], ["tasks.create", "إنشاء مهمة"],
  ["tasks.edit", "تعديل مهمة"], ["tasks.assign", "إسناد المهام"],
  ["tasks.review", "مراجعة المهام"], ["tasks.approve", "اعتماد المهام"],
  ["tasks.deliver", "تسليم المهام"], ["tasks.cancel", "إلغاء المهام"],
  ["tasks.approve_self_override", "استثناء اعتماد المدير العام لمهمته مع تسجيل السبب"],
  ["visits.view", "عرض الزيارات"], ["visits.create", "إنشاء زيارة"],
  ["visits.edit", "تعديل الزيارة"], ["visits.complete", "تسجيل نتيجة الزيارة"],
  ["portal.requests.view", "عرض طلبات العملاء"], ["portal.requests.respond", "الرد على طلبات العملاء"],
  ["portal.requests.close", "إغلاق طلبات العملاء"], ["portal.accounts.manage", "إدارة حسابات البوابة"],
  ["portal.visibility.toggle", "التحكم في ظهور البيانات للعميل"],
  ["docs.view", "عرض المستندات"], ["docs.upload", "رفع مستند"],
  ["docs.edit", "تعديل بيانات المستند"], ["docs.approve", "اعتماد ونشر المستند للعميل"],
  ["docs.delete", "أرشفة المستند"], ["docs.download_restricted", "تنزيل المستندات المقيدة"],
  ["reports.view", "عرض التقارير"], ["reports.create", "إنشاء تقرير"],
  ["reports.review", "مراجعة التقارير"], ["reports.approve", "اعتماد التقارير"],
  ["reports.publish", "نشر التقارير"],
  ["billing.invoices.view", "عرض الفواتير"], ["billing.invoices.create", "إنشاء فاتورة"],
  ["billing.invoices.approve", "اعتماد الفواتير"], ["billing.payments.record", "تسجيل المدفوعات"],
  ["billing.credit_notes.issue", "إصدار إشعارات دائنة"],
  ["finance.transactions.view", "عرض حركات مالية المؤسسة"],
  ["finance.transactions.record", "تسجيل حركة مالية"], ["finance.expenses.approve", "اعتماد المصروفات"],
  ["finance.reports.view", "عرض تقارير مالية المؤسسة"],
  ["hr.employees.view", "عرض الموظفين"], ["hr.employees.manage", "إدارة الموظفين"],
  ["hr.leaves.approve", "اعتماد الإجازات"], ["hr.performance.review", "مراجعة الأداء"],
  ["hr.attendance.manage", "إدارة الحضور والانصراف"],
  ["crm.leads.view", "عرض العملاء المحتملين"], ["crm.leads.manage", "إدارة العملاء المحتملين"],
  ["crm.leads.convert", "تحويل عميل محتمل إلى عميل"],
  ["settings.view", "عرض الإعدادات"], ["settings.manage", "إدارة الإعدادات"],
  ["settings.users.manage", "إدارة المستخدمين"], ["settings.roles.manage", "إدارة الأدوار والصلاحيات"],
  ["settings.departments.manage", "إدارة الأقسام"],
  ["settings.tax_rules.manage", "إدارة القواعد الضريبية من الإعدادات"],
  ["settings.backup.manage", "إدارة النسخ الاحتياطي"],
  ["audit.view", "عرض سجل العمليات"], ["search.global", "البحث الموحد"],
];


const defaultRolePermissions: Array<[string, string[]]> = [
  ["dept_manager", [
    "tasks.view_department", "tasks.create", "tasks.edit", "tasks.assign",
    "tasks.review", "tasks.approve", "tasks.deliver", "tasks.cancel",
    "legal.cases.view", "legal.cases.create", "legal.cases.edit", "legal.cases.close", "legal.hearings.manage",
  ]],
  ["lawyer", [
    "clients.view", "contracts.view", "services.view", "legal.cases.view", "legal.cases.create",
    "legal.cases.edit", "legal.cases.close", "legal.hearings.manage", "legal.consultations.write",
    "legal.consultations.approve", "legal.claims.manage", "legal.labor.manage", "legal.library.view",
    "legal.library.manage", "tasks.view_assigned", "tasks.edit", "visits.view", "portal.requests.view",
    "portal.requests.respond", "reports.view", "reports.create", "search.global",
  ]],
  ["accountant", [
    "clients.view", "clients.view_financials", "contracts.view", "services.view", "acc.coa.manage", "acc.fiscal_years.manage", "acc.opening_balances.manage",
    "acc.entries.view", "acc.entries.create", "acc.entries.review", "acc.entries.post", "acc.entries.reverse",
    "acc.periods.close", "acc.reports.view", "acc.inventory.manage", "acc.parties.manage", "acc.purchases.manage", "acc.reports.publish",
    "tasks.view_assigned", "tasks.edit", "visits.view", "reports.view",
    "reports.create", "billing.invoices.view", "billing.invoices.create", "billing.payments.record",
    "search.global",
  ]],
  ["tax_officer", [
    "clients.view", "contracts.view", "services.view", "tax.files.view", "tax.files.manage",
    "tax.returns.prepare", "tax.returns.review", "tax.returns.submit", "tax.obligations.manage",
    "tax.assessments.manage", "tax.notices.manage", "tax.rules.manage", "tasks.view_assigned", "tasks.edit",
    "visits.view", "portal.requests.view", "portal.requests.respond", "docs.view", "docs.upload",
    "reports.view", "reports.create", "search.global",
  ]],
  ["secretary", [
    "clients.view", "clients.create", "clients.edit", "contracts.view", "services.view",
    "visits.view", "visits.create", "visits.edit", "portal.requests.view", "portal.requests.respond",
    "docs.view", "docs.upload", "docs.edit", "legal.cases.view", "tasks.view_department", "tasks.create", "tasks.edit",
    "tasks.assign", "search.global",
  ]],
  ["visits_marketing", [
    "clients.view", "clients.create", "clients.edit", "services.view", "visits.view",
    "visits.create", "visits.edit", "visits.complete", "crm.leads.view", "crm.leads.manage",
    "crm.leads.convert", "tasks.view_assigned", "tasks.create", "docs.view", "docs.upload", "search.global",
  ]],
];

const serviceCatalog = [
  ["LEGAL-CONSULT", "استشارات وخدمات قانونية", "legal", "تقديم الاستشارات والخدمات القانونية", "monthly"],
  ["ACCOUNTING", "مسك الدفاتر وإعداد الحسابات", "accounting", "خدمات المحاسبة وإعداد التقارير المالية", "monthly"],
  ["TAX-COMPLIANCE", "الخدمات والالتزامات الضريبية", "tax", "متابعة الالتزامات والإقرارات الضريبية", "monthly"],
  ["CORP-SERVICES", "تأسيس وتعديلات الشركات", "legal", "إجراءات تأسيس الشركات وتعديلاتها", "one_time"],
];
try {
  await sql.begin(async (tx) => {
    for (const [code, name] of departments) {
      await tx`INSERT INTO departments (code, name_ar) VALUES (${code}, ${name}) ON CONFLICT (code) DO NOTHING`;
    }
    for (const [code, name, scope] of roles) {
      await tx`INSERT INTO roles (code, name_ar, scope, is_system) VALUES (${code}, ${name}, ${scope}::role_scope, true) ON CONFLICT (code) DO NOTHING`;
    }
    for (const [code, name] of permissionDefinitions) {
      const [module, ...actionParts] = code.split(".");
      const action = actionParts.join(".");
      await tx`INSERT INTO permissions (code, module, action, name_ar) VALUES (${code}, ${module}, ${action}, ${name}) ON CONFLICT (code) DO NOTHING`;
    }
    const [superAdmin] = await tx`SELECT id FROM roles WHERE code = 'super_admin' LIMIT 1`;
    const permissionRows = await tx`SELECT id FROM permissions`;
    if (superAdmin) {
      for (const permission of permissionRows) {
        await tx`INSERT INTO role_permissions (role_id, permission_id) VALUES (${superAdmin.id}, ${permission.id}) ON CONFLICT DO NOTHING`;
      }
    }
    const permissionByCode = new Map(permissionRows.map((permission) => [permission.code, permission.id]));
    for (const [roleCode, codes] of defaultRolePermissions) {
      const [role] = await tx`SELECT id FROM roles WHERE code = ${roleCode} AND scope = 'internal' LIMIT 1`;
      if (!role) continue;
      for (const code of codes) {
        const permissionId = permissionByCode.get(code);
        if (permissionId) {
          await tx`INSERT INTO role_permissions (role_id, permission_id) VALUES (${role.id}, ${permissionId}) ON CONFLICT DO NOTHING`;
        }
      }
    }
    for (const [code, name, departmentCode, description, billingUnit] of serviceCatalog) {
      const [department] = await tx`SELECT id FROM departments WHERE code = ${departmentCode} LIMIT 1`;
      await tx`INSERT INTO services (code, name_ar, department_id, description, billing_unit, is_active)
        VALUES (${code}, ${name}, ${department?.id ?? null}, ${description}, ${billingUnit}, true)
        ON CONFLICT (code) DO NOTHING`;
    }
  });
} finally {
  await sql.end();
}
