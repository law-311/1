import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientAccountingParties, clientInventoryItems, clientPurchaseInvoices, clientPurchaseInvoicePayments } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { createPurchaseDraft, postPurchaseInvoice, recordPurchasePayment } from "../purchases-actions";

const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const units=(value:string|number)=>{const [whole,fraction=""]=String(value).split(".");return BigInt(whole||"0")*10000n+BigInt(fraction.padEnd(4,"0").slice(0,4));};
const money=(value:bigint|string|number)=>{const amount=typeof value==="bigint"?value:units(value);return (amount/10000n)+"."+String(amount%10000n).padStart(4,"0");};
const states:Record<string,string>={draft:"مسودة",posted:"مرحّلة",partially_paid:"مدفوعة جزئيًا",paid:"مسددة"};

export default async function PurchasesPage({searchParams}:{searchParams:Promise<{clientId?:string;created?:string;posted?:string;payment?:string;error?:string}>}){
  const session=await getInternalSession();
  if(!session) redirect("/login?login=expired");
  if(!session.permissions.has("acc.purchases.manage")) redirect("/dashboard");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const raw=await searchParams;
  const clientId=raw.clientId&&uuidPattern.test(raw.clientId)?raw.clientId:"";
  const [clientsRows,suppliers,items,invoices]=await withTenantScope(db,{userType:"internal"},async(tx)=>Promise.all([
    tx.select({id:clients.id,code:clients.code,name:clients.tradeName,legalName:clients.legalNameAr}).from(clients).where(eq(clients.status,"active")).orderBy(asc(clients.tradeName)).limit(500),
    clientId?tx.select({id:clientAccountingParties.id,code:clientAccountingParties.partyCode,name:clientAccountingParties.legalName}).from(clientAccountingParties)
      .where(and(eq(clientAccountingParties.clientId,clientId),eq(clientAccountingParties.status,"active"),inArray(clientAccountingParties.partyType,["supplier","both"]))).orderBy(asc(clientAccountingParties.legalName)).limit(500):Promise.resolve([]),
    clientId?tx.select({id:clientInventoryItems.id,sku:clientInventoryItems.sku,name:clientInventoryItems.name,currency:clientInventoryItems.currencyCode,unit:clientInventoryItems.unit})
      .from(clientInventoryItems).where(and(eq(clientInventoryItems.clientId,clientId),eq(clientInventoryItems.isActive,true))).orderBy(asc(clientInventoryItems.sku)).limit(1000):Promise.resolve([]),
    clientId?tx.select({id:clientPurchaseInvoices.id,invoiceNo:clientPurchaseInvoices.invoiceNo,supplierInvoiceNo:clientPurchaseInvoices.supplierInvoiceNo,
      invoiceDate:clientPurchaseInvoices.invoiceDate,currency:clientPurchaseInvoices.currencyCode,total:clientPurchaseInvoices.totalAmount,
      status:clientPurchaseInvoices.status,supplierName:clientAccountingParties.legalName})
      .from(clientPurchaseInvoices).innerJoin(clientAccountingParties,eq(clientPurchaseInvoices.supplierId,clientAccountingParties.id))
      .where(eq(clientPurchaseInvoices.clientId,clientId)).orderBy(desc(clientPurchaseInvoices.invoiceDate),desc(clientPurchaseInvoices.createdAt)).limit(300):Promise.resolve([]),
  ]));
  const payments=clientId?await withTenantScope(db,{userType:"internal"},tx=>tx.select({
    invoiceId:clientPurchaseInvoicePayments.invoiceId,amount:clientPurchaseInvoicePayments.amount,
    currency:clientPurchaseInvoicePayments.currencyCode,date:clientPurchaseInvoicePayments.paymentDate,
    method:clientPurchaseInvoicePayments.method,reference:clientPurchaseInvoicePayments.reference,
  }).from(clientPurchaseInvoicePayments).where(and(eq(clientPurchaseInvoicePayments.clientId,clientId),eq(clientPurchaseInvoicePayments.status,"confirmed"))).orderBy(asc(clientPurchaseInvoicePayments.paymentDate))):[];
  const paymentsByInvoice=new Map<string,typeof payments>();
  for(const payment of payments){const list=paymentsByInvoice.get(payment.invoiceId);if(list)list.push(payment);else paymentsByInvoice.set(payment.invoiceId,[payment]);}
  const selected=clientsRows.find(client=>client.id===clientId);
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl">
    <Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">فواتير المشتريات واستلام المخزون</h1>
    <p className="mt-2 text-sm leading-7 text-slate-500">سجل فاتورة المورد كمسودة، ثم رحّلها بعد المراجعة لإنشاء حركة وارد للمخزون وقيد محاسبي متوازن للمخزون وضريبة المدخلات ومستحقات المورد.</p>
    <Link href="/accounting/mappings" className="mt-2 inline-block text-sm font-semibold text-[var(--blue)]">إعداد حسابات المخزون والموردين والضريبة ←</Link>
    {raw.created?<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم حفظ مسودة فاتورة المشتريات.</p>:null}
    {raw.posted?<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم ترحيل فاتورة المورد وتسجيل الوارد والقيد المحاسبي.</p>:null}{raw.payment?<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تسجيل سداد المورد وترحيل القيد المحاسبي.</p>:null}
    {raw.error?<p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">تعذر حفظ العملية؛ راجع المورد والأصناف والعملة والتواريخ وربط الحسابات.</p>:null}
    <form method="get" className="mt-5 rounded-2xl border bg-white p-4"><label className="text-sm font-semibold">العميل<select name="clientId" defaultValue={clientId} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{clientsRows.map(client=><option key={client.id} value={client.id}>{client.code} — {client.name||client.legalName}</option>)}</select></label><button className="mt-3 rounded-xl border px-5 py-2 font-semibold">تحميل الموردين والأصناف</button></form>
    {selected?<><section className="mt-5 rounded-2xl border bg-white p-5"><h2 className="font-bold">إنشاء مسودة فاتورة مشتريات — {selected.code} · {selected.name||selected.legalName}</h2>
      {suppliers.length&&items.length?<form action={createPurchaseDraft} className="mt-4 space-y-4"><input type="hidden" name="clientId" value={clientId}/>
        <div className="grid gap-3 md:grid-cols-3"><label className="text-sm">المورد<select name="supplierId" required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر المورد</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.code} — {s.name}</option>)}</select></label>
        <label className="text-sm">رقم فاتورة المكتب<input name="invoiceNo" required maxLength={80} className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm">رقم فاتورة المورد<input name="supplierInvoiceNo" maxLength={120} className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm">تاريخ الفاتورة<input name="invoiceDate" type="date" required className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm">تاريخ الاستحقاق<input name="dueDate" type="date" className="mt-2 w-full rounded-xl border p-3"/></label>
        <label className="text-sm">العملة<select name="currencyCode" required className="mt-2 w-full rounded-xl border p-3"><option value="EGP">EGP</option><option value="USD">USD</option><option value="EUR">EUR</option><option value="SAR">SAR</option><option value="AED">AED</option><option value="GBP">GBP</option></select></label></div>
        <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-2">الصنف</th><th className="p-2">الكمية</th><th className="p-2">تكلفة الوحدة</th><th className="p-2">الضريبة %</th></tr></thead><tbody>{Array.from({length:6},(_,i)=><tr key={i} className="border-t"><td className="p-2"><select name="itemId" className="w-full rounded-lg border p-2" defaultValue=""><option value="">— بند اختياري —</option>{items.map(item=><option key={item.id} value={item.id}>{item.sku} — {item.name} ({item.currency})</option>)}</select></td><td className="p-2"><input name="quantity" type="number" min="0.0001" step="0.0001" className="w-full rounded-lg border p-2"/></td><td className="p-2"><input name="unitCost" type="number" min="0" step="0.0001" className="w-full rounded-lg border p-2"/></td><td className="p-2"><input name="taxRate" type="number" min="0" max="100" step="0.0001" defaultValue="0" className="w-full rounded-lg border p-2"/></td></tr>)}</tbody></table></div>
        <label className="block text-sm">ملاحظات<textarea name="notes" maxLength={3000} rows={2} className="mt-2 w-full rounded-xl border p-3"/></label>
        <p className="text-xs leading-6 text-slate-500">يجب أن تكون عملة الفاتورة مطابقة لعملة تقييم جميع الأصناف المختارة. تكلفة الوحدة قبل الضريبة؛ وتُعالج ضريبة المدخلات منفصلة إذا تم إعداد حسابها.</p>
        <button className="rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">حفظ مسودة المشتريات</button>
      </form>:<p className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">يلزم إنشاء مورد وصنف مخزون واحد على الأقل لهذا العميل قبل تسجيل فاتورة المشتريات.</p>}
    </section>
    <section className="mt-5 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">سجل فواتير المشتريات</div>{invoices.length?<div className="overflow-x-auto"><table className="w-full min-w-[850px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">رقم الفاتورة</th><th className="p-3">فاتورة المورد</th><th className="p-3">المورد</th><th className="p-3">التاريخ</th><th className="p-3">الإجمالي</th><th className="p-3">الحالة</th><th className="p-3">الإجراء</th></tr></thead><tbody>{invoices.map(invoice=>{
  const invoicePayments=paymentsByInvoice.get(invoice.id)||[];
  const paid=invoicePayments.reduce((sum,payment)=>sum+units(payment.amount),0n);
  const outstanding=units(invoice.total)-paid;
  return <tr key={invoice.id} className="border-t align-top">
    <td className="p-3 font-mono">{invoice.invoiceNo}</td><td className="p-3">{invoice.supplierInvoiceNo||"—"}</td><td className="p-3">{invoice.supplierName}</td><td className="p-3">{invoice.invoiceDate}</td>
    <td className="p-3">{money(invoice.total)} {invoice.currency}<p className="mt-1 text-xs text-slate-500">المسدد: {money(paid)} · المتبقي: {money(outstanding)}</p></td>
    <td className="p-3">{states[invoice.status]||invoice.status}</td>
    <td className="p-3 space-y-2">
      {invoice.status==="draft"&&session.permissions.has("acc.entries.post")&&session.permissions.has("acc.inventory.manage")?<form action={postPurchaseInvoice}><input type="hidden" name="invoiceId" value={invoice.id}/><button className="rounded-lg bg-[var(--navy)] px-3 py-2 text-xs font-semibold text-white">مراجعة وترحيل</button></form>:null}
      {["posted","partially_paid"].includes(invoice.status)&&outstanding>0n?<form action={recordPurchasePayment} className="min-w-[220px] space-y-2">
        <input type="hidden" name="invoiceId" value={invoice.id}/><input name="paymentDate" type="date" required className="w-full rounded-lg border p-2 text-xs"/>
        <input name="amount" type="number" min="0.0001" max={money(outstanding)} step="0.0001" required placeholder="مبلغ السداد" className="w-full rounded-lg border p-2 text-xs"/>
        <select name="method" className="w-full rounded-lg border bg-white p-2 text-xs"><option value="bank_transfer">تحويل بنكي</option><option value="cash">نقدي</option><option value="card">بطاقة</option><option value="cheque">شيك</option><option value="other">أخرى</option></select>
        <input name="reference" maxLength={180} placeholder="مرجع السداد" className="w-full rounded-lg border p-2 text-xs"/>
        <button className="w-full rounded-lg border border-[var(--navy)] px-3 py-2 text-xs font-semibold">تسجيل سداد</button></form>:invoice.status==="paid"?"تم السداد بالكامل":null}
    </td>
  </tr>;
})}</tbody></table></div>:<p className="p-6 text-center text-sm text-slate-500">لا توجد فواتير مشتريات مسجلة.</p>}</section>
    </>:null}
  </div></main>;
}
