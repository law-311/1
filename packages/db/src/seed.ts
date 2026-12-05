import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const sql = postgres(url, { max: 1 });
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
const permissions = [
  ["clients.view", "clients", "view", "عرض العملاء"],
  ["clients.create", "clients", "create", "إنشاء عميل"],
  ["clients.edit", "clients", "edit", "تعديل بيانات العميل"],
  ["clients.manage_accounts", "clients", "manage_accounts", "إدارة حسابات بوابة العميل"],
  ["portal.accounts.manage", "portal", "accounts_manage", "إدارة حسابات البوابة"],
  ["contracts.view", "contracts", "view", "عرض العقود"],
  ["contracts.create", "contracts", "create", "إنشاء عقد"],
  ["contracts.approve", "contracts", "approve", "اعتماد عقد"],
  ["docs.view", "docs", "view", "عرض المستندات"],
  ["docs.upload", "docs", "upload", "رفع مستند"],
  ["docs.edit", "docs", "edit", "تعديل بيانات المستند"],
  ["docs.approve", "docs", "approve", "اعتماد ونشر المستند للعميل"],
  ["docs.delete", "docs", "delete", "أرشفة المستند"],
  ["docs.download_restricted", "docs", "download_restricted", "تنزيل المستندات المقيدة"],
  ["settings.users.manage", "settings", "manage", "إدارة المستخدمين"],
  ["settings.roles.manage", "settings", "manage", "إدارة الأدوار والصلاحيات"],
  ["audit.view", "audit", "view", "عرض سجل العمليات"],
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
    for (const [code, module, action, name] of permissions) {
      await tx`INSERT INTO permissions (code, module, action, name_ar) VALUES (${code}, ${module}, ${action}, ${name}) ON CONFLICT (code) DO NOTHING`;
    }
    const [superAdmin] = await tx`SELECT id FROM roles WHERE code = 'super_admin' LIMIT 1`;
    const permissionRows = await tx`SELECT id FROM permissions`;
    if (superAdmin) {
      for (const permission of permissionRows) {
        await tx`INSERT INTO role_permissions (role_id, permission_id) VALUES (${superAdmin.id}, ${permission.id}) ON CONFLICT DO NOTHING`;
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
