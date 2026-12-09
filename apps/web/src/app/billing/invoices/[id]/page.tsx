import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientInvoices, clientInvoiceLines, clientInvoicePayments, clientCreditNotes } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { issueInvoice, recordInvoicePayment, createCreditNoteDraft, issueCreditNote } from "../../actions";

const states: Record<string,string> = { draft:"مسودة", issued:"صادرة", partially_paid:"مدفوعة جزئيًا", partially_credited:"مخفضة جزئيًا بإشعار دائن", credited:"مغطاة بالكامل بإشعار دائن", settled:"مسواة بالسداد والإشعارات الدائنة", paid:"مسددة", overdue:"متأخرة", cancelled:"ملغاة" };
const units = (value: string | number) => { const [whole, fraction = ""] = String(value).split("."); return BigInt(whole || "0") * 10000n + BigInt(fraction.padEnd(4,"0").slice(0,4)); };
const money = (value: bigint) => `${value / 10000n}.${String(value % 10000n).padStart(4,"0")}`;

export default async function InvoiceDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ issued?: string; payment?: string; creditDraft?:string; creditIssued?:string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("billing.invoices.view") && !session.permissions.has("billing.invoices.approve") && !session.permissions.has("billing.payments.record")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const { id } = await params;
  const query = await searchParams;
  const data = await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [invoice] = await tx.select({
      id: clientInvoices.id, clientId: clientInvoices.clientId, clientCode: clients.code,
      clientName: clients.tradeName, legalName: clients.legalNameAr, invoiceNo: clientInvoices.invoiceNo,
      issueDate: clientInvoices.issueDate, dueDate: clientInvoices.dueDate, currency: clientInvoices.currencyCode,
      subtotal: clientInvoices.subtotal, taxAmount: clientInvoices.taxAmount, total: clientInvoices.totalAmount,
      status: clientInvoices.status, visible: clientInvoices.clientVisible, notes: clientInvoices.notes,
    }).from(clientInvoices).innerJoin(clients, eq(clientInvoices.clientId, clients.id))
      .where(eq(clientInvoices.id, id)).limit(1);
    if (!invoice) return null;
    const lines = await tx.select().from(clientInvoiceLines).where(eq(clientInvoiceLines.invoiceId, id)).orderBy(asc(clientInvoiceLines.lineNo));
    const payments = await tx.select().from(clientInvoicePayments).where(eq(clientInvoicePayments.invoiceId, id)).orderBy(asc(clientInvoicePayments.paymentDate));
    const credits = await tx.select().from(clientCreditNotes).where(eq(clientCreditNotes.invoiceId,id)).orderBy(asc(clientCreditNotes.issueDate));
    return { invoice, lines, payments, credits };
  });
  if (!data) notFound();
  const paid = data.payments.filter((p)=>p.status==="confirmed").reduce((sum,p)=>sum+units(p.amount),0n);
  const credited = data.credits.filter((credit)=>credit.status==="issued").reduce((sum,credit)=>sum+units(credit.totalAmount),0n);
  const outstanding = units(data.invoice.total)-paid-credited;
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl"><Link href="/billing/invoices" className="text-sm text-[var(--blue)]">← فواتير العملاء</Link>
    <header className="mt-4"><p className="text-xs font-mono text-slate-400">{data.invoice.invoiceNo}</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">فاتورة العميل</h1><p className="mt-2 text-sm text-slate-500">{data.invoice.clientCode} — {data.invoice.clientName||data.invoice.legalName} · {data.invoice.issueDate} · استحقاق {data.invoice.dueDate}</p></header>
    {query.issued ? <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم إصدار الفاتورة ونشرها في بوابة العميل.</p> : null}
    {query.payment ? <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تسجيل الدفعة.</p> : null}{query.creditDraft?<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم إنشاء مسودة الإشعار الدائن؛ راجعها قبل الإصدار.</p>:null}{query.creditIssued?<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم إصدار الإشعار الدائن وترحيل قيده ونشره في بوابة العميل.</p>:null}
    <section className="mt-6 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">بنود الفاتورة</div><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">الوصف</th><th className="p-3">الكمية</th><th className="p-3">سعر الوحدة</th><th className="p-3">الضريبة %</th><th className="p-3">الإجمالي</th></tr></thead><tbody>{data.lines.map((line)=><tr key={line.id} className="border-t"><td className="p-3">{line.description}</td><td className="p-3">{money(units(line.quantity))}</td><td className="p-3">{money(units(line.unitPrice))}</td><td className="p-3">{money(units(line.taxRate))}</td><td className="p-3">{money(units(line.lineTotal))} {data.invoice.currency}</td></tr>)}</tbody></table></div>
      <div className="space-y-2 border-t p-4 text-sm"><p className="flex justify-between"><span>قبل الضريبة</span><strong>{money(units(data.invoice.subtotal))} {data.invoice.currency}</strong></p><p className="flex justify-between"><span>الضريبة</span><strong>{money(units(data.invoice.taxAmount))} {data.invoice.currency}</strong></p><p className="flex justify-between border-t pt-2 text-base"><span>الإجمالي</span><strong>{money(units(data.invoice.total))} {data.invoice.currency}</strong></p><p className="flex justify-between"><span>المحصل</span><strong>{money(paid)} {data.invoice.currency}</strong></p><p className="flex justify-between"><span>الإشعارات الدائنة</span><strong>{money(credited)} {data.invoice.currency}</strong></p><p className="flex justify-between"><span>المتبقي</span><strong>{money(outstanding)} {data.invoice.currency}</strong></p></div>
    </section>
    {data.invoice.notes ? <p className="mt-4 rounded-xl border bg-white p-4 text-sm leading-7">{data.invoice.notes}</p> : null}
    {["issued","partially_paid","partially_credited","overdue"].includes(data.invoice.status) && outstanding>0n && session.permissions.has("billing.invoices.approve") ? <section className="mt-5 rounded-2xl border bg-white p-5">
      <h2 className="font-bold text-[var(--navy)]">إشعار دائن / تخفيض الفاتورة</h2>
      <p className="mt-2 text-sm text-slate-500">لا يمكن تجاوز المبلغ غير المسدد. يصدر الإشعار قيدًا عكسيًا للإيراد وضريبة المخرجات ويظهر للعميل بعد الإصدار.</p>
      <form action={createCreditNoteDraft} className="mt-4 grid gap-3 md:grid-cols-2"><input type="hidden" name="invoiceId" value={id}/>
        <label className="text-sm">رقم الإشعار<input name="creditNo" required maxLength={80} className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm">تاريخ الإشعار<input type="date" name="issueDate" required className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm">قيمة التخفيض قبل الضريبة<input type="number" name="subtotal" min="0.0001" step="0.0001" required className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm">ضريبة المخرجات المعكوسة<input type="number" name="taxAmount" min="0" step="0.0001" defaultValue="0" className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm md:col-span-2">سبب الإشعار<textarea name="reason" required minLength={5} maxLength={2000} rows={2} className="mt-2 w-full rounded-xl border p-3"/></label>
        <button className="rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white md:col-span-2">حفظ مسودة الإشعار الدائن</button>
      </form>
    </section>:null}
    <section className="mt-5 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">الإشعارات الدائنة</div>{data.credits.length?<div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">رقم الإشعار</th><th className="p-3">التاريخ</th><th className="p-3">السبب</th><th className="p-3">الإجمالي</th><th className="p-3">الحالة</th><th className="p-3">الإجراء</th></tr></thead><tbody>{data.credits.map(credit=><tr key={credit.id} className="border-t"><td className="p-3">{credit.creditNo}</td><td className="p-3">{credit.issueDate}</td><td className="p-3">{credit.reason}</td><td className="p-3">{money(units(credit.totalAmount))} {data.invoice.currency}</td><td className="p-3">{credit.status==="issued"?"صادر ومنشور":"مسودة"}</td><td className="p-3">{credit.status==="draft"&&session.permissions.has("billing.invoices.approve")&&session.permissions.has("acc.entries.post")?<form action={issueCreditNote}><input type="hidden" name="creditNoteId" value={credit.id}/><button className="rounded-lg bg-[var(--navy)] px-3 py-2 text-xs font-semibold text-white">مراجعة وإصدار</button></form>:credit.status==="issued"?"تم الإصدار":"—"}</td></tr>)}</tbody></table></div>:<p className="p-6 text-sm text-slate-500">لا توجد إشعارات دائنة لهذه الفاتورة.</p>}</section>
    {data.invoice.status==="draft" && session.permissions.has("billing.invoices.approve") && session.permissions.has("acc.entries.post") ? <form action={issueInvoice} className="mt-5 rounded-2xl border bg-white p-5"><input type="hidden" name="invoiceId" value={id}/><p className="text-sm text-slate-600">إصدار الفاتورة ينشئ قيدًا يوميًا مرحّلًا باستخدام ربط الحسابات، ثم يجعلها مرئية لمستخدمي بوابة العميل.</p><button className="mt-3 rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">اعتماد وإصدار ونشر الفاتورة</button></form> : null}
    {["issued","partially_paid","partially_credited","overdue"].includes(data.invoice.status) && outstanding>0n && session.permissions.has("billing.payments.record") && session.permissions.has("acc.entries.post") ? <form action={recordInvoicePayment} className="mt-5 grid gap-3 rounded-2xl border bg-white p-5 md:grid-cols-4"><input type="hidden" name="invoiceId" value={id}/><h2 className="font-bold md:col-span-4">تسجيل دفعة</h2>
      <label className="text-sm">تاريخ الدفع<input type="date" name="paymentDate" required className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm">المبلغ<input type="number" name="amount" min="0.0001" step="0.0001" required className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="text-sm">طريقة الدفع<select name="method" className="mt-2 w-full rounded-xl border p-3"><option value="bank_transfer">تحويل بنكي</option><option value="cash">نقدي</option><option value="card">بطاقة</option><option value="cheque">شيك</option><option value="other">أخرى</option></select></label>
      <label className="text-sm">مرجع الدفع<input name="reference" maxLength={180} className="mt-2 w-full rounded-xl border p-3"/></label>
      <div className="md:col-span-4"><button className="rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">حفظ الدفعة</button></div>
    </form> : null}
    <section className="mt-5 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">سجل التحصيل</div>{data.payments.length ? <div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">التاريخ</th><th className="p-3">المبلغ</th><th className="p-3">الطريقة</th><th className="p-3">المرجع</th><th className="p-3">الحالة</th></tr></thead><tbody>{data.payments.map((p)=><tr key={p.id} className="border-t"><td className="p-3">{p.paymentDate}</td><td className="p-3">{money(units(p.amount))} {p.currencyCode}</td><td className="p-3">{p.method}</td><td className="p-3">{p.reference||"—"}</td><td className="p-3">{p.status==="confirmed"?"مؤكد":"معكوس"}</td></tr>)}</tbody></table></div> : <p className="p-6 text-sm text-slate-500">لا توجد دفعات مسجلة.</p>}</section>
  </div></main>;
}
