import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientTaxReturns, clientTaxReturnLines } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { addTaxReturnLine, transitionTaxReturn, publishTaxReturn } from "../../actions";

const types: Record<string,string> = { vat:"القيمة المضافة", corporate_income:"الدخل", payroll:"المرتبات", withholding:"الخصم والتحصيل", stamp:"الدمغة", other:"أخرى" };
const states: Record<string,string> = { draft:"مسودة", in_review:"قيد المراجعة", approved:"معتمد", submitted:"تم تسجيل الإيداع الخارجي", rejected:"مرفوض" };
const units = (value: string | number) => { const [whole, fraction = ""] = String(value).split("."); return BigInt(whole || "0") * 10000n + BigInt(fraction.padEnd(4,"0").slice(0,4)); };
const money = (value: bigint) => `${value / 10000n}.${String(value % 10000n).padStart(4,"0")}`;
const rate = (value: string | number) => { const [whole, fraction = ""] = String(value).split("."); return `${whole}.${fraction.padEnd(4,"0").slice(0,4)}`; };

export default async function TaxReturnDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ updated?: string; lineAdded?: string; published?: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("tax.returns.prepare") && !session.permissions.has("tax.returns.review") && !session.permissions.has("tax.returns.submit")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const { id } = await params;
  const { updated, lineAdded, published } = await searchParams;
  const data = await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [row] = await tx.select({
      id: clientTaxReturns.id, clientId: clientTaxReturns.clientId, clientCode: clients.code,
      clientName: clients.tradeName, legalName: clients.legalNameAr, type: clientTaxReturns.returnType,
      start: clientTaxReturns.periodStart, end: clientTaxReturns.periodEnd, due: clientTaxReturns.dueDate,
      status: clientTaxReturns.status, notes: clientTaxReturns.notes, channel: clientTaxReturns.submissionChannel, clientVisible: clientTaxReturns.clientVisible,
      reference: clientTaxReturns.submissionReference, submittedAt: clientTaxReturns.submittedAt,
    }).from(clientTaxReturns).innerJoin(clients, eq(clientTaxReturns.clientId, clients.id))
      .where(eq(clientTaxReturns.id, id)).limit(1);
    if (!row) return null;
    const lines = await tx.select().from(clientTaxReturnLines).where(eq(clientTaxReturnLines.returnId, id)).orderBy(asc(clientTaxReturnLines.lineNo));
    return { row, lines };
  });
  if (!data) notFound();
  const totals = new Map<string, { taxable: bigint; tax: bigint }>();
  for (const line of data.lines) {
    const current = totals.get(line.currencyCode) ?? { taxable: 0n, tax: 0n };
    current.taxable += units(line.taxableAmount);
    current.tax += units(line.taxAmount);
    totals.set(line.currencyCode, current);
  }
  const canPrepare = session.permissions.has("tax.returns.prepare");
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl"><Link href="/tax/returns" className="text-sm text-[var(--blue)]">← الإقرارات الضريبية</Link>
    <header className="mt-4"><p className="text-sm text-slate-500">{data.row.clientCode} — {data.row.clientName||data.row.legalName}</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">{types[data.row.type]||data.row.type}</h1><p className="mt-2 text-sm text-slate-500">الفترة {data.row.start} إلى {data.row.end} · الاستحقاق {data.row.due||"غير محدد"} · الحالة {states[data.row.status]}</p></header>
    {updated||lineAdded||published ? <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم حفظ التحديث.</p> : null}
    <section className="mt-6 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">بنود الإقرار</div>{data.lines.length ? <div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">البند</th><th className="p-3">الوعاء</th><th className="p-3">النسبة %</th><th className="p-3">الضريبة</th><th className="p-3">العملة</th></tr></thead><tbody>{data.lines.map((line)=><tr key={line.id} className="border-t"><td className="p-3">{line.lineCode ? line.lineCode+" — " : ""}{line.description}</td><td className="p-3 tabular-nums">{money(units(line.taxableAmount))}</td><td className="p-3 tabular-nums">{rate(line.taxRate)}</td><td className="p-3 tabular-nums">{money(units(line.taxAmount))}</td><td className="p-3">{line.currencyCode}</td></tr>)}</tbody></table></div> : <p className="p-6 text-sm text-slate-500">لا توجد بنود مضافة إلى الإقرار.</p>}</section>
    {totals.size ? <section className="mt-4 rounded-2xl border bg-white p-4"><h2 className="font-bold">الإجماليات حسب العملة</h2><div className="mt-3 grid gap-2 md:grid-cols-2">{Array.from(totals.entries()).map(([currency, total])=><div key={currency} className="rounded-xl bg-slate-50 p-3 text-sm"><p className="font-semibold">{currency}</p><p className="mt-1">الوعاء: {money(total.taxable)}</p><p>الضريبة: {money(total.tax)}</p></div>)}</div></section> : null}
    {canPrepare && data.row.status==="draft" ? <form action={addTaxReturnLine} className="mt-5 grid gap-3 rounded-2xl border bg-white p-5 md:grid-cols-3"><input type="hidden" name="returnId" value={id}/><h2 className="font-bold md:col-span-3">إضافة بند يدوي</h2>
      <label className="text-sm">كود البند<input name="lineCode" maxLength={80} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm md:col-span-2">وصف البند<input name="description" required maxLength={500} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm">الوعاء الضريبي<input name="taxableAmount" type="number" min="0" step="0.0001" required className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm">نسبة الضريبة %<input name="taxRate" type="number" min="0" max="100" step="0.0001" required className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm">قيمة الضريبة<input name="taxAmount" type="number" min="0" step="0.0001" required className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm">العملة<input name="currencyCode" defaultValue="EGP" pattern="[A-Z]{3}" maxLength={3} required className="mt-2 w-full rounded-xl border p-3"/></label>
      <div className="md:col-span-3"><button className="rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">إضافة البند</button></div>
    </form> : null}
    <section className="mt-5 rounded-2xl border bg-white p-5"><h2 className="font-bold">سير اعتماد الإقرار</h2><div className="mt-4 flex flex-wrap gap-3">
      {data.row.status==="draft" && session.permissions.has("tax.returns.review") ? <form action={transitionTaxReturn}><input type="hidden" name="returnId" value={id}/><input type="hidden" name="action" value="review"/><button className="rounded-xl border px-4 py-2 font-semibold">إرسال للمراجعة</button></form> : null}
      {data.row.status==="in_review" && session.permissions.has("tax.returns.review") ? <form action={transitionTaxReturn}><input type="hidden" name="returnId" value={id}/><input type="hidden" name="action" value="approve"/><button className="rounded-xl bg-[var(--navy)] px-4 py-2 font-semibold text-white">اعتماد الإقرار داخليًا</button></form> : null}
      {data.row.status==="approved" && session.permissions.has("tax.returns.submit") ? <form action={transitionTaxReturn} className="grid w-full gap-3 md:grid-cols-3"><input type="hidden" name="returnId" value={id}/><input type="hidden" name="action" value="submit"/><label className="text-sm">طريقة الإيداع الخارجي<select name="submissionChannel" className="mt-2 w-full rounded-xl border p-3"><option value="manual">يدوي / ورقي خارج المنصة</option><option value="official_portal">بوابة رسمية (تم الإيداع خارج المنصة)</option></select></label><label className="text-sm md:col-span-2">رقم الإيصال أو مرجع الإيداع<input name="submissionReference" required minLength={2} maxLength={200} className="mt-2 w-full rounded-xl border p-3"/></label><div className="md:col-span-3"><button className="rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">تسجيل إثبات الإيداع الخارجي</button></div></form> : null}
    </div>
    {data.row.status==="submitted" ? <p className="mt-4 text-sm text-slate-600">مرجع الإيداع: {data.row.reference} · القناة: {data.row.channel} · التاريخ: {data.row.submittedAt?.toISOString()}</p> : null}
    {data.row.clientVisible ? <p className="mt-3 text-sm font-semibold text-emerald-700">هذا الإقرار منشور في بوابة العميل.</p> : null}
    {!data.row.clientVisible && ["approved","submitted"].includes(data.row.status) && session.permissions.has("tax.returns.review") ? <form action={publishTaxReturn} className="mt-4"><input type="hidden" name="returnId" value={id}/><button className="rounded-xl border border-[var(--navy)] px-5 py-3 font-semibold text-[var(--navy)]">نشر الإقرار المعتمد في بوابة العميل</button></form> : null}
    <p className="mt-4 text-xs leading-6 text-slate-500">اعتماد الإقرار داخل المكتب لا يرسله إلى الجهة الحكومية. خطوة الإيداع هنا تحفظ مرجعًا أدخله الموظف بعد تنفيذ الإيداع خارج المنصة. لا يوجد تكامل API رسمي في هذه المرحلة.</p>
    </section>
  </div></main>;
}
