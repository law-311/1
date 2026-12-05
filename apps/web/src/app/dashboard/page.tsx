import { redirect } from "next/navigation";
import { getInternalSession } from "@/lib/auth";
import { logout } from "../login/actions";

export default async function DashboardPage() {
  const session = await getInternalSession();
  if (!session) redirect("/login");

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
          <h2 className="font-bold text-[var(--navy)]">تم التحقق من الجلسة</h2>
          <p className="mt-2 text-sm leading-7 text-slate-600">أنت مسجل دخول بحساب داخلي. ستظهر وحدات العملاء والعقود والمهام هنا بعد ربط خدماتها بقاعدة البيانات والصلاحيات.</p>
          <p className="mt-4 text-xs text-slate-400">معرّف المستخدم: {session.userId}</p>
        </section>
      </div>
    </main>
  );
}
