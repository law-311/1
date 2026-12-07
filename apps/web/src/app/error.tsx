"use client";

import Link from "next/link";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main dir="rtl" className="grid min-h-screen place-items-center bg-[var(--canvas)] px-4 py-12 text-center">
      <section role="alert" className="w-full max-w-lg rounded-3xl border border-red-200 bg-white p-8 shadow-sm sm:p-10">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-[var(--navy)] text-lg font-extrabold text-white">AH</div>
        <h1 className="mt-6 text-2xl font-extrabold leading-8 text-[var(--navy)]">حدث خطأ غير متوقع</h1>
        <p className="mt-3 text-sm leading-7 text-slate-600">تعذر إكمال عرض الصفحة. يمكنك إعادة المحاولة أو العودة إلى الصفحة الرئيسية.</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => reset()} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--navy)] px-6 py-3 text-sm font-bold text-white hover:bg-[var(--navy-soft)]">إعادة المحاولة</button>
          <Link href="/" className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-[var(--navy)] hover:border-[var(--blue)]">العودة للرئيسية</Link>
        </div>
      </section>
    </main>
  );
}
