import Link from "next/link";
import { redirect } from "next/navigation";
import { getInternalSession } from "@/lib/auth";

const groups = [
  {
    title: "التشريعات والسلطة النيابية",
    items: [
      { name: "بوابة القوانين الصادرة — وزارة شؤون المجالس النيابية", url: "https://mpa.gov.eg/legislative-results/parliament", desc: "البحث في القوانين الصادرة حسب الفصل التشريعي ودور الانعقاد." },
      { name: "مجلس النواب المصري", url: "https://www.parliament.gov.eg/", desc: "الموقع الرسمي للمجلس وأعماله التشريعية واللجان." },
    ],
  },
  {
    title: "المحاكم ومجلس الدولة",
    items: [
      { name: "الخدمات الإلكترونية — مجلس الدولة", url: "https://esc.gov.eg/en/the-electronic-services/", desc: "بوابة الخدمات الإلكترونية لمجلس الدولة." },
      { name: "التقاضي الجنائي عن بُعد — وزارة العدل", url: "https://lawyers.moj.gov.eg/", desc: "منصة المحامين لخدمات القضايا والجلسات الجنائية عن بُعد، وتتطلب حسابًا لدى الجهة." },
      { name: "وزارة العدل المصرية", url: "https://moj.gov.eg/", desc: "الموقع الرسمي لوزارة العدل والأخبار والخدمات المعلنة." },
    ],
  },
  {
    title: "الضرائب والجمارك والتجارة",
    items: [
      { name: "مصلحة الضرائب المصرية", url: "https://portal.eta.gov.eg/ar/home", desc: "الموقع الرسمي والإرشادات والخدمات الضريبية." },
      { name: "بوابة الخدمات الضريبية", url: "https://eservice.incometax.gov.eg/etax", desc: "بوابة الخدمات الإلكترونية للممولين؛ تسجيل الدخول يتم لدى الجهة." },
      { name: "دليل مطوري الفاتورة والإيصال الإلكتروني", url: "https://sdk.invoicing.eta.gov.eg/", desc: "وثائق API رسمية من مصلحة الضرائب لدراسة تكامل ERP، ولا يعني إدراج الرابط أن التكامل نُفّذ." },
      { name: "منصة نافذة — الجمارك المصرية", url: "https://nafeza.gov.eg/en", desc: "النافذة القومية للتجارة الخارجية وخدمات إجراءات الاستيراد والتصدير." },
    ],
  },
];

export default async function LegalPortalsPage() {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  const allowed = ["legal.cases.view","legal.library.view","tax.files.view","tax.files.manage","tax.obligations.manage"].some((p)=>session.permissions.has(p));
  if (!allowed) redirect("/dashboard");
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <div className="flex flex-wrap items-center justify-between gap-3"><Link href="/dashboard" className="text-sm text-[var(--blue)]">← لوحة التحكم</Link><Link href="/legal/authorities" className="rounded-xl bg-[var(--navy)] px-4 py-2 text-sm font-bold text-white">سجل الجهات والاستعلامات</Link></div>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">البوابات الرسمية والمصادر القانونية</h1><p className="mt-2 text-sm leading-7 text-slate-500">دليل وصول موحد للجهات الحكومية ذات الصلة بأعمال المكتب وعملائه. الروابط أدناه تفتح مواقع الجهات نفسها ولا تنقل بيانات العملاء إليها.</p></header>
    <div className="mt-6 space-y-5">{groups.map((group)=><section key={group.title} className="overflow-hidden rounded-2xl border bg-white"><h2 className="border-b bg-slate-50 p-4 font-bold text-[var(--navy)]">{group.title}</h2><div className="grid gap-3 p-4 md:grid-cols-2">{group.items.map((item)=><article key={item.url} className="rounded-xl border p-4"><h3 className="font-bold">{item.name}</h3><p className="mt-2 text-sm leading-6 text-slate-600">{item.desc}</p><a href={item.url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block text-sm font-semibold text-[var(--blue)]">فتح الموقع الرسمي ←</a></article>)}</div></section>)}</div>
    <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-7 text-amber-900"><strong>حالة الربط:</strong> هذه المرحلة توفر دليلًا وروابط تشغيلية فقط. لا يوجد تسجيل دخول آلي أو سحب بيانات أو تقديم طلبات بالنيابة عن المستخدم. تكامل ETA للفواتير الإلكترونية قابل للدراسة من خلال وثائق API الرسمية بعد توفير بيانات اعتماد مخولة ومراجعة متطلبات الجهة؛ أما البوابات التي لا توفر واجهة موثقة فسيظل التعامل معها يدويًا مع تسجيل رقم المرجع والمستندات داخل ملف العميل.</div>
    <p className="mt-3 text-xs text-slate-400">مراجعة الروابط: 8 ديسمبر 2026. قد تتغير الخدمات أو عناوينها وفق تحديثات الجهات الرسمية.</p>
  </div></main>;
}
