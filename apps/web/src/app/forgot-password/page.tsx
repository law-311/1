import Link from "next/link";
import { ForgotPasswordForm } from "./forgot-form";

export default function ForgotPasswordPage() {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <Link href="/login" className="text-sm text-[var(--blue)]">← تسجيل الدخول</Link>
        <h1 className="mt-3 text-2xl font-bold text-[var(--navy)]">نسيت كلمة المرور</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          أدخل بريدك الإلكتروني وسنجهّز رابط استعادة صالحًا لساعة واحدة. تُسلَّم الرابط عبر
          البريد الإلكتروني عند إعداد مزوّده، أو عبر مدير النظام خارج النظام.
        </p>
        <div className="mt-6">
          <ForgotPasswordForm />
        </div>
      </div>
    </main>
  );
}
