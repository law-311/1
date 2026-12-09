import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { asc, and, eq } from "drizzle-orm";
import { getClientSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clientUsers, clientInvoices, clientInvoiceLines, clientInvoicePayments, clientCreditNotes } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

const units = (value: string | number) => { const [whole, fraction = ""] = String(value).split("."); return BigInt(whole || "0") * 10000n + BigInt(fraction.padEnd(4,"0").slice(0,4)); };
const money = (value: bigint) => `${value / 10000n}.${String(value % 10000n).padStart(4,"0")}`;
const states: Record<string,string> = { issued:"صادرة", partially_paid:"مدفوعة جزئيًا", partially_credited:"مخفضة جزئيًا بإشعار دائن", credited:"مغطاة بالكامل بإشعار دائن", settled:"مسواة بالسداد والإشعارات الدائنة", paid:"مسددة", overdue:"متأخرة" };

export default async function PortalInvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getClientSession();
  if (!session) redirect("/portal/login?login=expired");
  if (!db) redirect("/portal/login");
  const [account] = await withTenantScope(db, { userType: "client", clientId: session.clientId }, (tx) =>
    tx.select({ mustChangePassword: clientUsers.mustChangePassword }).from(clientUsers).where(eq(clientUsers.id, session.userId)).limit(1));
  if (account?.mustChangePassword) redirect("/portal/change-password");
  const { id } = await params;
  const data = await withTenantScope(db, { userType: "client", clientId: session.clientId }, async (tx) => {
    const [invoice] = await tx.select().from(clientInvoices).where(and(
      eq(clientInvoices.id, id), eq(clientInvoices.clientId, session.clientId),
      eq(clientInvoices.clientVisible, true),
    )).limit(1);
    if (!invoice) return null;
    const lines = await tx.select().from(clientInvoiceLines).where(and(
      eq(clientInvoiceLines.invoiceId, invoice.id), eq(clientInvoiceLines.clientId, session.clientId),
    )).orderBy(asc(clientInvoiceLines.lineNo));
    const payments = await tx.select().from(clientInvoicePayments).where(and(
      eq(clientInvoicePayments.invoiceId, invoice.id), eq(clientInvoicePayments.clientId, session.clientId),
    )).orderBy(asc(clientInvoicePayments.paymentDate));
    const credits = await tx.select().from(clientCreditNotes).where(and(
      eq(clientCreditNotes.invoiceId, invoice.id), eq(clientCreditNotes.clientId, session.clientId),
      eq(clientCreditNotes.clientVisible, true), eq(clientCreditNotes.status, "issued"),
    )).orderBy(asc(clientCreditNotes.issueDate));
    return { invoice, lines, payments, credits };
  });
  if (!data) notFound();
  const paid = data.payments.filter((p)=>p.status==="confirmed").reduce((sum,p)=>sum+units(p.amount),0n);
  const credited = data.credits.reduce((sum,credit)=>sum+units(credit.totalAmount),0n);
  const outstanding = units(data.invoice.totalAmount)-paid-credited;
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-5xl"><Link href="/portal/invoices" className="text-sm text-[var(--blue)]">← فواتير شركتك</Link>
    <header className="mt-4"><p className="text-xs font-mono text-slate-400">{data.invoice.invoiceNo}</p><h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">تفاصيل الفاتورة</h1><p className="mt-2 text-sm text-slate-500">تاريخ الإصدار {data.invoice.issueDate} · تاريخ الاستحقاق {data.invoice.dueDate} · {states[data.invoice.status]||data.invoice.status}</p></header>
    {data.credits.length?<section className="mt-5 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">الإشعارات الدائنة الصادرة</div><div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">رقم الإشعار</th><th className="p-3">التاريخ</th><th className="p-3">السبب</th><th className="p-3">الإجمالي</th></tr></thead><tbody>{data.credits.map(credit=><tr key={credit.id} className="border-t"><td className="p-3">{credit.creditNo}</td><td className="p-3">{credit.issueDate}</td><td className="p-3">{credit.reason}</td><td className="p-3">{money(units(credit.totalAmount))} {data.invoice.currencyCode}</td></tr>)}</tbody></table></div></section>:null}
    <section className="mt-6 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">تفاصيل البنود</div><div className="overflow-x-auto"><table className="w-full text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">الوصف</th><th className="p-3">الكمية</th><th className="p-3">سعر الوحدة</th><th className="p-3">الضريبة</th><th className="p-3">الإجمالي</th></tr></thead><tbody>{data.lines.map((line)=><tr key={line.id} className="border-t"><td className="p-3">{line.description}</td><td className="p-3">{money(units(line.quantity))}</td><td className="p-3">{money(units(line.unitPrice))}</td><td className="p-3">{money(units(line.taxAmount))}</td><td className="p-3">{money(units(line.lineTotal))} {data.invoice.currencyCode}</td></tr>)}</tbody></table></div>
      <div className="space-y-2 border-t p-4 text-sm"><p className="flex justify-between"><span>قبل الضريبة</span><strong>{money(units(data.invoice.subtotal))} {data.invoice.currencyCode}</strong></p><p className="flex justify-between"><span>الضريبة</span><strong>{money(units(data.invoice.taxAmount))} {data.invoice.currencyCode}</strong></p><p className="flex justify-between border-t pt-2 text-base"><span>الإجمالي</span><strong>{money(units(data.invoice.totalAmount))} {data.invoice.currencyCode}</strong></p><p className="flex justify-between"><span>المحصل</span><strong>{money(paid)} {data.invoice.currencyCode}</strong></p><p className="flex justify-between"><span>الإشعارات الدائنة</span><strong>{money(credited)} {data.invoice.currencyCode}</strong></p><p className="flex justify-between"><span>المتبقي</span><strong>{money(outstanding)} {data.invoice.currencyCode}</strong></p></div>
    </section>
    {data.payments.length ? <section className="mt-5 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">سجل الدفعات</div><table className="w-full text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">التاريخ</th><th className="p-3">المبلغ</th><th className="p-3">الطريقة</th><th className="p-3">المرجع</th></tr></thead><tbody>{data.payments.filter((p)=>p.status==="confirmed").map((p)=><tr key={p.id} className="border-t"><td className="p-3">{p.paymentDate}</td><td className="p-3">{money(units(p.amount))} {p.currencyCode}</td><td className="p-3">{p.method}</td><td className="p-3">{p.reference||"—"}</td></tr>)}</tbody></table></section> : null}
    <p className="mt-4 text-xs leading-6 text-slate-500">هذه نسخة عرض من الفاتورة المنشورة في بوابة شركتك. لتعديل أو الاستفسار عن بياناتها، يرجى إرسال طلب إلى المكتب.</p>
  </div></main>;
}
