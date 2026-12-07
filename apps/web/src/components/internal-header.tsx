"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logout } from "@/app/login/actions";

const sections: Array<{ href: string; label: string }> = [
  { href: "/dashboard", label: "لوحة التحكم" },
  { href: "/clients", label: "العملاء" },
  { href: "/contracts", label: "العقود" },
  { href: "/legal/cases", label: "القضايا" },
  { href: "/tasks", label: "المهام" },
  { href: "/requests", label: "طلبات العملاء" },
  { href: "/documents", label: "المستندات" },
  { href: "/services", label: "الخدمات" },
];

function currentLabel(path: string): string {
  if (path === "/dashboard") return "لوحة التحكم";
  if (path.startsWith("/clients")) return path.endsWith("/new") ? "عميل جديد" : path.includes("/edit") ? "تعديل بيانات العميل" : path.includes("/documents") ? "أرشيف العميل" : path.includes("/accounts") ? "حسابات العميل" : path.split("/").length > 3 ? "ملف العميل" : "العملاء";
  if (path.startsWith("/contracts")) return path.endsWith("/new") ? "عقد جديد" : path.split("/").length > 2 ? "تفاصيل العقد" : "العقود";
  if (path.startsWith("/legal/cases")) return path.split("/").length > 3 ? "تفاصيل القضية" : "القضايا والجلسات";
  if (path.startsWith("/tasks")) return path.split("/").length > 2 ? "تفاصيل المهمة" : "إدارة المهام";
  if (path.startsWith("/requests")) return "طلبات العملاء";
  if (path.startsWith("/documents")) return "المستندات";
  if (path.startsWith("/services")) return "الخدمات";
  if (path.startsWith("/settings/roles")) return "الأدوار والصلاحيات";
  if (path.startsWith("/settings/users")) return "الموظفون والمستخدمون";
  if (path.startsWith("/settings/organization")) return "بيانات المؤسسة";
  if (path.startsWith("/change-password")) return "تغيير كلمة المرور";
  return "النظام الداخلي";
}

export function InternalHeader() {
  const pathname = usePathname() || "/";
  if (pathname === "/" || pathname === "/login" || pathname.startsWith("/portal")) return null;
  const label = currentLabel(pathname);
  return (
    <header className="border-b border-slate-200 bg-white">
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
          <Link href="/dashboard" className="inline-flex min-h-11 items-center rounded-lg border border-slate-200 px-3 text-sm font-semibold text-[var(--navy)] hover:bg-slate-50">لوحة التحكم</Link>
          <form action={logout}>
            <button className="inline-flex min-h-11 items-center rounded-lg bg-[var(--navy)] px-4 text-sm font-semibold text-white hover:bg-[var(--navy-soft)]">تسجيل الخروج</button>
          </form>
        </div>
      </div>
      <nav aria-label="التنقل الرئيسي" className="mx-auto flex max-w-7xl gap-2 overflow-x-auto px-4 pb-3 sm:px-6">
        {sections.filter((item) => item.href !== "/dashboard").map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + "/");
          return <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={`shrink-0 rounded-full px-3 py-2 text-xs font-semibold transition ${active ? "bg-blue-50 text-[var(--blue)]" : "text-slate-600 hover:bg-slate-100"}`}>{item.label}</Link>;
        })}
      </nav>
    </header>
  );
}
