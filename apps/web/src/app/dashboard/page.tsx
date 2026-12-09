import Link from "next/link";
import { redirect } from "next/navigation";
import { getInternalSession } from "@/lib/auth";
import { logout } from "../login/actions";
import { NAV_GROUPS } from "@/components/navigation";

export default async function DashboardPage() {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (session.mustChangePassword) redirect("/change-password");
  const has = (...permissions: string[]) => permissions.some((p) => session.permissions.has(p));

  // Which modules this user may open. Gates mirror the page-level checks
  // exactly; a hidden card never grants access on its own.
  const visible: Record<string, boolean> = {
    "/accounting": has("acc.entries.view", "acc.coa.manage", "acc.entries.create", "acc.reports.view"),
    "/tax": has("tax.files.view", "tax.files.manage", "tax.obligations.manage", "tax.returns.prepare", "tax.notices.manage"),
    "/billing/invoices": has("billing.invoices.view", "billing.invoices.create", "billing.payments.record"),
    "/legal/cases": has("legal.cases.view", "legal.cases.create"),
    "/legal/portals": has("legal.cases.view", "legal.library.view", "tax.files.view", "tax.files.manage", "tax.obligations.manage"),
    "/legal/authorities": has("government.integrations.manage"),
    "/calendar": has("legal.cases.view", "legal.hearings.manage", "tax.obligations.manage"),
    "/clients": has("clients.view"),
    "/contracts": has("contracts.view"),
    "/services": has("services.view", "services.manage"),
    "/requests": has("portal.requests.view"),
    "/tasks": has("tasks.view_all", "tasks.view_department", "tasks.view_assigned", "tasks.create"),
    "/documents": has("docs.view"),
    "/notifications": true,
    "/settings/roles": has("settings.roles.manage"),
    "/settings/users": has("settings.users.manage"),
    "/settings/organization": has("settings.manage", "settings.departments.manage"),
    "/settings/subscriptions": has("subscriptions.manage"),
    "/settings/telegram/inbox": has("docs.view"),
  };

  return (
    <main className="min-h-screen px-5 py-10">
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm text-slate-500">النظام الداخلي</p>
            <h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">لوحة تشغيل المكتب</h1>
          </div>
          <form action={logout}>
            <button className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold">تسجيل الخروج</button>
          </form>
        </header>

        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="font-bold text-[var(--navy)]">مرحبًا بك في نظام إدارة المكتب</h2>
          <p className="mt-2 text-sm leading-7 text-slate-600">
            اختر الوحدة التي تملك صلاحية الوصول إليها. كل الوحدات ظاهرة هنا بحسب مجموعاتها —
            المحاسبي والضريبي، القانوني والرسمي، العملاء والتشغيل، والإدارة — ومن القائمة
            العلوية في أي صفحة داخلية.
          </p>

          {NAV_GROUPS.map((group) => {
            const items = group.items.filter((item) => visible[item.href]);
            if (!items.length) return null;
            return (
              <div key={group.id} className="mt-8 first:mt-6">
                <h3 className={`nav-group-title nav-accent-${group.accent} text-sm`}>{group.title}</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="module-card group rounded-xl border border-slate-200 bg-slate-50/60 p-4 transition hover:border-[var(--blue)] hover:bg-white hover:shadow-sm"
                    >
                      <span className={`module-marker nav-accent-bg-${group.accent}`}>{item.marker}</span>
                      <span className="mt-3 block font-bold text-[var(--navy)]">{item.label}</span>
                      <p className="mt-1 text-sm leading-6 text-slate-500">{item.description}</p>
                      <span className="mt-3 inline-block text-sm font-semibold text-[var(--blue)] transition group-hover:translate-x-[-2px]">فتح القسم ←</span>
                    </Link>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      </div>
    </main>
  );
}
