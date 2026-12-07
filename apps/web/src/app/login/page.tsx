import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <main className="grid min-h-screen place-items-center px-5 py-10">
      <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-8 flex items-center gap-3">
          <div className="grid size-12 place-items-center rounded-xl bg-[var(--navy)] font-bold text-white">AH</div>
          <div>
            <h1 className="text-2xl font-extrabold leading-8 text-[var(--navy)]">دخول النظام الداخلي</h1>
            <p className="mt-1 text-xs text-slate-500">منصة إدارة الخدمات المتكاملة</p>
          </div>
        </div>
        <LoginForm />
        <p className="mt-6 text-center text-xs leading-6 text-slate-400">الدخول مخصص لحسابات فريق المؤسسة. حسابات العملاء تستخدم بوابة مستقلة.</p>
      </section>
    </main>
  );
}
