import { PortalLoginForm } from "./login-form";

export default async function PortalLoginPage({ searchParams }: { searchParams: Promise<{ login?: string }> }) {\n  const params = await searchParams;
  return (
    <main className="grid min-h-screen place-items-center px-5 py-10">
      <section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-8">
          <div className="mb-4 grid size-12 place-items-center rounded-xl bg-[var(--blue)] font-bold text-white">P</div>
          <h1 className="text-2xl font-extrabold leading-8 text-[var(--navy)]">بوابة العميل</h1>
          <p className="mt-2 text-sm leading-7 text-slate-500">تابع أعمال شركتك ومستنداتها وتقاريرها من حسابك المخصص.</p>
        </div>
        {params.login === "expired" && <p role="alert" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-6 text-amber-900">انتهت صلاحية جلستك أو لم تعد صالحة. سجّل الدخول مرة أخرى لمتابعة البوابة.</p>}\n        <PortalLoginForm />
      </section>
    </main>
  );
}
