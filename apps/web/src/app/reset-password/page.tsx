import Link from "next/link";
import { ResetPasswordForm } from "./reset-form";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const query = await searchParams;
  const token = typeof query.token === "string" ? query.token : "";
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <Link href="/login" className="text-sm text-[var(--blue)]">← تسجيل الدخول</Link>
        <h1 className="mt-3 text-2xl font-bold text-[var(--navy)]">تعيين كلمة المرور</h1>
        {token ? (
          <div className="mt-6">
            <ResetPasswordForm token={token} />
          </div>
        ) : (
          <p role="alert" className="mt-6 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            رابط الاستعادة غير صالح. اطلب رابطًا جديدًا من صفحة «نسيت كلمة المرور».
          </p>
        )}
      </div>
    </main>
  );
}
