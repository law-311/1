import Link from "next/link";

export default function NotFound() {
  return (
    <main dir="rtl" className="grid min-h-screen place-items-center bg-[var(--canvas)] px-4 py-12 text-center">
      <section className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-[var(--navy)] text-lg font-extrabold text-white">AH</div>
        <p className="mt-6 text-sm font-bold tracking-widest text-[var(--blue)]">404</p>
        <h1 className="mt-2 text-3xl font-extrabold leading-tight text-[var(--navy)]">الصفحة غير موجودة</h1>
        <p className="mt-3 text-sm leading-7 text-slate-600">قد يكون الرابط غير صحيح أو أن الصفحة نُقلت إلى مكان آخر.</p>
        <Link href="/" className="mt-7 inline-flex min-h-11 items-center justify-center rounded-xl bg-[var(--navy)] px-6 py-3 text-sm font-bold text-white transition hover:bg-[var(--navy-soft)]">العودة للرئيسية</Link>
      </section>
    </main>
  );
}
