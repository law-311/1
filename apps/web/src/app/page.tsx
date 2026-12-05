const modules = [
  { title: "العملاء والشركات", detail: "ملفات موحدة وبيانات الاتصال والفروع", icon: "01" },
  { title: "العقود والخدمات", detail: "العقود والملاحق والخدمات النشطة", icon: "02" },
  { title: "القسم القانوني", detail: "القضايا والجلسات والاستشارات", icon: "03" },
  { title: "القسم المحاسبي", detail: "القيود والحسابات والتقارير المالية", icon: "04" },
  { title: "القسم الضريبي", detail: "الملفات والإقرارات والالتزامات", icon: "05" },
  { title: "المهام والزيارات", detail: "التكليفات والمراجعة والزيارات الميدانية", icon: "06" },
];

export default function HomePage() {
  return (
    <main className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="grid size-11 place-items-center rounded-xl bg-[var(--navy)] text-sm font-bold text-white">AH</div>
            <div>
              <p className="font-bold text-[var(--navy)]">منصة إدارة الخدمات المتكاملة</p>
              <p className="text-xs text-slate-500">القانونية · المحاسبية · الضريبية</p>
            </div>
          </div>
          <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">بيئة تأسيسية</span>
        </div>
      </header>

      <section className="mx-auto max-w-7xl px-5 py-12">
        <div className="overflow-hidden rounded-3xl bg-[var(--navy)] p-8 text-white md:p-12">
          <p className="mb-3 text-sm font-semibold text-amber-300">نظام واحد · بيانات مترابطة · صلاحيات محكمة</p>
          <h1 className="max-w-3xl text-3xl font-bold leading-tight md:text-5xl">إدارة أعمال المكتب وعلاقات العملاء من منصة واحدة</h1>
          <p className="mt-5 max-w-2xl text-sm leading-8 text-slate-200 md:text-base">الأساس التقني لمنظومة تشغيل داخلية وبوابة مستقلة لكل عميل، مع فصل صارم للبيانات وسجل واضح للعمليات.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#modules" className="rounded-xl bg-[var(--gold)] px-5 py-3 text-sm font-bold text-[var(--navy)]">استعراض وحدات المنصة</a>
            <span className="rounded-xl border border-white/20 px-5 py-3 text-sm text-slate-100">المرحلة الثانية · تأسيس النظام</span>
          </div>
        </div>

        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" id="modules">
          {modules.map((module) => (
            <article key={module.icon} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <span className="text-xs font-bold tracking-widest text-[var(--blue)]">{module.icon}</span>
              <h2 className="mt-4 text-lg font-bold text-[var(--navy)]">{module.title}</h2>
              <p className="mt-2 text-sm leading-7 text-slate-500">{module.detail}</p>
            </article>
          ))}
        </div>
        <p className="mt-8 text-center text-xs text-slate-400">هذه واجهة تأسيسية؛ لا تعرض بيانات عملاء أو معاملات وهمية.</p>
      </section>
    </main>
  );
}