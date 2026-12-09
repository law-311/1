"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/login/actions";
import { NAV_GROUPS, isNavActive, navLabelFor } from "./navigation";

/**
 * Internal header — renders the unified navigation from navigation.ts so every
 * module (accounting, tax, legal, government integrations, admin, ...) is
 * always visible. Pages keep their own permission gates; the header never
 * grants access on its own.
 */
export function InternalHeader() {
  const pathname = usePathname() || "/";
  if (pathname === "/" || pathname === "/login" || pathname.startsWith("/portal")) return null;
  const label = navLabelFor(pathname);
  const onDashboard = pathname === "/dashboard";
  return (
    <header className="nav-shell border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/dashboard" aria-label="لوحة التحكم" className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--navy)] font-extrabold text-white">AH</Link>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-[var(--navy)]">منصة إدارة الخدمات المتكاملة</p>
            <nav aria-label="مسار التنقل" className="mt-1 flex flex-wrap items-center gap-1 text-xs text-slate-500">
              <Link href="/dashboard" className="hover:text-[var(--blue)]">الرئيسية</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page" className="font-semibold text-slate-700">{label}</span>
            </nav>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/dashboard" aria-current={onDashboard ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-sm font-semibold transition ${onDashboard ? "border-[var(--navy)] bg-[var(--navy)] text-white" : "border-slate-200 text-[var(--navy)] hover:bg-slate-50"}`}>لوحة التحكم</Link>
          <form action={logout}>
            <button className="inline-flex min-h-11 items-center rounded-lg bg-[var(--navy)] px-4 text-sm font-semibold text-white transition hover:bg-[var(--navy-soft)]">تسجيل الخروج</button>
          </form>
        </div>
      </div>
      <nav aria-label="التنقل الرئيسي" className="nav-groups mx-auto grid max-w-7xl gap-x-6 gap-y-3 px-4 pb-4 sm:px-6 lg:grid-cols-2">
        {NAV_GROUPS.map((group) => (
          <div key={group.id} className="min-w-0">
            <p className={`nav-group-title nav-accent-${group.accent}`}>{group.title}</p>
            <div className="nav-pills">
              {group.items.map((item) => {
                const active = isNavActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={item.description}
                    aria-current={active ? "page" : undefined}
                    className={`shrink-0 rounded-full px-3 py-2 text-xs font-semibold transition ${active ? "bg-[var(--navy)] text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-[var(--navy)]"}`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </header>
  );
}
