import Link from "next/link";

const features = [
  { number: "01", title: "إدارة العملاء", description: "ملفات العملاء والشركات وبياناتهم ومستنداتهم." },
  { number: "02", title: "العقود والخدمات", description: "العقود والملاحق والخدمات المرتبطة بكل عميل." },
  { number: "03", title: "القضايا والجلسات", description: "ملفات القضايا ومواعيد الجلسات والإجراءات القانونية." },
  { number: "04", title: "المهام وسير العمل", description: "توزيع الأعمال ومتابعة التنفيذ والمراجعة والتسليم." },
  { number: "05", title: "بوابة العميل", description: "متابعة الأعمال والطلبات والمستندات المنشورة من المكتب." },
  { number: "06", title: "إدارة فريق المكتب", description: "المستخدمون والأقسام والأدوار والصلاحيات." },
  { number: "07", title: "النظام المحاسبي والضريبي", description: "السنوات المالية ودليل الحسابات والقيود والتقارير، مع الملفات والالتزامات والإقرارات الضريبية لكل عميل." },
  { number: "08", title: "التكاملات الرسمية والبوابات", description: "سجل موحد للجهات الحكومية والخدمات الرسمية والمصادر القانونية مع بديل يدوي موثق وتسجيل نتائج كل استعلام." },
];

export default function HomePage() {
  return (
    <main className="min-h-screen overflow-hidden">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-stretch justify-between gap-4 px-5 py-4 sm:flex-row sm:items-center">
          <Link href="/" className="flex items-center gap-3" aria-label="الصفحة الرئيسية">
            <span className="grid size-12 place-items-center rounded-2xl bg-[var(--navy)] text-lg font-extrabold text-white shadow-sm">AH</span>
            <span>
              <span className="block font-extrabold text-[var(--navy)]">منصة إدارة الخدمات المتكاملة</span>
              <span className="mt-1 block text-xs text-slate-500">القانونية · المحاسبية · الضريبية</span>
            </span>
          </Link>
          <nav className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <Link href="/portal/login" className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-[var(--navy)] hover:border-[var(--blue)] sm:w-auto">بوابة العميل</Link>
            <Link href="/login" className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-[var(--navy)] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[var(--navy-soft)] sm:w-auto">دخول فريق المكتب</Link>
          </nav>
        </div>
      </header>

      <section className="relative">
        <div className="absolute inset-0 bg-gradient-to-bl from-blue-50 via-white to-amber-50" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-5 py-16 lg:grid-cols-[1.15fr_.85fr] md:py-20 lg:py-24">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-blue-100 bg-white/80 px-4 py-2 text-xs font-bold text-[var(--blue)]">
              <span className="size-2 rounded-full bg-emerald-500" /> منصة موحدة لإدارة أعمال المكتب والعملاء
            </span>
            <h1 className="mt-6 max-w-3xl text-4xl font-black leading-[1.35] text-[var(--navy)] lg:text-6xl">
              كل أعمال مكتبك، <span className="text-[var(--blue)]">في مكان واحد</span>
            </h1>
            <p className="mt-6 max-w-2xl text-base leading-8 text-slate-600 md:text-lg">
              بيئة عمل مترابطة لإدارة العملاء والعقود والمهام والملفات القانونية، مع نظام محاسبي وضريبي كامل وتكاملات رسمية موثقة، وبوابة إلكترونية مستقلة تتيح لكل عميل متابعة أعماله بأمان.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/login" className="rounded-xl bg-[var(--navy)] px-7 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-950/10 hover:bg-[var(--navy-soft)]">الدخول إلى النظام الداخلي</Link>
              <Link href="/portal/login" className="rounded-xl border border-slate-300 bg-white px-7 py-3.5 text-sm font-bold text-[var(--navy)] hover:border-[var(--blue)]">الدخول إلى بوابة العملاء</Link>
            </div>
            <p className="mt-4 text-xs leading-6 text-slate-500">الدخول يتطلب حسابًا فعّالًا صادرًا عن إدارة المكتب.</p>
          </div>

          <div className="mx-auto w-full max-w-lg">
            <div className="rounded-[2rem] border border-white bg-white/90 p-5 shadow-2xl shadow-slate-900/10 backdrop-blur">
              <div className="rounded-2xl bg-[var(--navy)] p-6 text-white">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-blue-100">مساحة العمل الرقمية</span>
                  <span className="rounded-full border border-white/20 px-3 py-1 text-xs text-blue-100">AH</span>
                </div>
                <div className="mt-9">
                  <p className="text-sm text-blue-100">إدارة مترابطة</p>
                  <p className="mt-2 text-2xl font-extrabold">من العميل إلى إنجاز العمل</p>
                  <p className="mt-3 text-sm leading-7 text-slate-300">ملف واحد، مهام واضحة، مستندات منظمة، ومتابعة مستمرة.</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 p-2 pt-5">
                <div className="rounded-xl bg-blue-50 p-4"><p className="text-xs text-slate-500">إدارة المكتب</p><p className="mt-2 font-bold text-[var(--navy)]">نظام داخلي</p></div>
                <div className="rounded-xl bg-amber-50 p-4"><p className="text-xs text-slate-500">خدمة العملاء</p><p className="mt-2 font-bold text-[var(--navy)]">بوابة مستقلة</p></div>
                <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">تنظيم العمل</p><p className="mt-2 font-bold text-[var(--navy)]">مهام ومراجعة</p></div>
                <div className="rounded-xl bg-slate-50 p-4"><p className="text-xs text-slate-500">حوكمة البيانات</p><p className="mt-2 font-bold text-[var(--navy)]">صلاحيات وسجل</p></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-16">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold tracking-widest text-[var(--blue)]">WORKSPACE MODULES</p>
            <h2 className="mt-2 text-2xl font-extrabold text-[var(--navy)] md:text-3xl">مساحات العمل داخل المنصة</h2>
          </div>
          <p className="max-w-xl text-sm leading-7 text-slate-500">الوحدات التالية تمثل وظائف النظام المتاحة بحسب حساب المستخدم وصلاحياته.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => (
            <article key={feature.number} className="rounded-2xl border border-slate-200 bg-white p-6 transition hover:-translate-y-1 hover:border-blue-200 hover:shadow-lg">
              <span className="text-xs font-extrabold tracking-widest text-[#a67c00]">{feature.number}</span>
              <h3 className="mt-4 text-lg font-bold text-[var(--navy)]">{feature.title}</h3>
              <p className="mt-2 text-sm leading-7 text-slate-500">{feature.description}</p>
            </article>
          ))}
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-slate-600">
          <span>منصة إدارة الخدمات المتكاملة</span>
          <div className="flex flex-wrap gap-2"><Link href="/login" className="inline-flex min-h-11 items-center rounded-lg px-3 hover:text-[var(--blue)]">دخول المكتب</Link><Link href="/portal/login" className="inline-flex min-h-11 items-center rounded-lg px-3 hover:text-[var(--blue)]">بوابة العميل</Link></div>
        </div>
      </footer>
    </main>
  );
}
