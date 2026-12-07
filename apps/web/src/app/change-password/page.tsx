import { redirect } from "next/navigation";
import { getInternalSession } from "@/lib/auth";
import { changeInternalPassword } from "./actions";

export default async function InternalPasswordChangePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.mustChangePassword) redirect("/dashboard");
  const query = await searchParams;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <p className="text-sm font-semibold text-[var(--blue)]">حماية حساب المؤسسة</p>
        <h1 className="mt-2 text-2xl font-bold text-[var(--navy)]">تغيير كلمة المرور</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">يجب تعيين كلمة مرور شخصية قبل استخدام النظام. استخدم 12 حرفًا على الأقل ولا تشاركها مع أي شخص.</p>
        {query.error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">كلمتا المرور غير متطابقتين أو لا تستوفيان شروط الأمان.</p>}
        <form action={changeInternalPassword} className="mt-6 space-y-4">
          <label className="block text-sm font-semibold text-slate-700">كلمة المرور الجديدة
            <input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" className="mt-2 w-full rounded-xl border border-slate-300 p-3" />
          </label>
          <label className="block text-sm font-semibold text-slate-700">تأكيد كلمة المرور
            <input name="confirmation" type="password" required minLength={12} maxLength={128} autoComplete="new-password" className="mt-2 w-full rounded-xl border border-slate-300 p-3" />
          </label>
          <button className="w-full rounded-xl bg-[var(--navy)] px-5 py-3 text-sm font-bold text-white">حفظ كلمة المرور والمتابعة</button>
        </form>
      </section>
    </main>
  );
}
