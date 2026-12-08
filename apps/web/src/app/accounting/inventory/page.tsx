import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientInventoryItems, clientInventoryMovements } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { createInventoryItem, recordInventoryMovement } from "../parties-actions";

const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const units=(value:string|number)=>{const [whole,fraction=""]=String(value).split(".");return BigInt(whole||"0")*10000n+BigInt(fraction.padEnd(4,"0").slice(0,4));};
const money=(value:bigint)=>`${value<0n?"-":""}${(value<0n?-value:value)/10000n}.${String((value<0n?-value:value)%10000n).padStart(4,"0")}`;

export default async function InventoryPage({searchParams}:{searchParams:Promise<{clientId?:string;created?:string;movement?:string;error?:string}>}) {
  const session=await getInternalSession();
  if(!session) redirect("/login?login=expired");
  if(!session.permissions.has("acc.inventory.manage")) redirect("/dashboard");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const raw=await searchParams;
  const clientId=raw.clientId&&uuidPattern.test(raw.clientId)?raw.clientId:"";
  const [clientsRows,data]=await withTenantScope(db,{userType:"internal"},async(tx)=>Promise.all([
    tx.select({id:clients.id,code:clients.code,name:clients.tradeName,legalName:clients.legalNameAr}).from(clients).where(eq(clients.status,"active")).orderBy(asc(clients.tradeName)).limit(500),
    clientId?Promise.all([
      tx.select().from(clientInventoryItems).where(eq(clientInventoryItems.clientId,clientId)).orderBy(asc(clientInventoryItems.sku)).limit(500),
      tx.select({itemId:clientInventoryMovements.itemId,type:clientInventoryMovements.movementType,quantity:clientInventoryMovements.quantity,unitCost:clientInventoryMovements.unitCost}).from(clientInventoryMovements).where(eq(clientInventoryMovements.clientId,clientId)),
    ]).then(([items,movements])=>({items,movements})):Promise.resolve({items:[],movements:[]}),
  ]));
  const stock=new Map<string,bigint>(), valuation=new Map<string,bigint>();
  for(const m of data.movements){
    const q=units(m.quantity),cost=units(m.unitCost);
    stock.set(m.itemId,(stock.get(m.itemId)||0n)+(m.type==="in"?q:m.type==="out"?-q:q));
    const value=(q*cost+5000n)/10000n;
    valuation.set(m.itemId,(valuation.get(m.itemId)||0n)+(m.type==="in"?value:m.type==="out"?-value:(q>0n?value:-value)));
  }
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-7xl"><Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">الأصناف وحركة المخزون</h1>
    {raw.created?<p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم إنشاء الصنف.</p>:null}
    {raw.movement?<p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم تسجيل حركة المخزون.</p>:null}
    {raw.error?<p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">تعذر تنفيذ العملية؛ راجع الكميات والبيانات.</p>:null}
    <form method="get" className="mt-5 rounded-2xl border bg-white p-4"><label className="text-sm font-semibold">العميل<select name="clientId" defaultValue={clientId} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{clientsRows.map(c=><option key={c.id} value={c.id}>{c.code} — {c.name||c.legalName}</option>)}</select></label><button className="mt-3 rounded-xl border px-5 py-2 font-semibold">تحميل مخزون العميل</button></form>
    {clientId?<><form action={createInventoryItem} className="mt-5 grid gap-3 rounded-2xl border bg-white p-5 md:grid-cols-4"><input type="hidden" name="clientId" value={clientId}/><h2 className="font-bold md:col-span-4">إضافة صنف</h2><label className="text-sm">كود الصنف<input name="sku" required maxLength={80} className="mt-2 w-full rounded-xl border p-3"/></label><label className="text-sm md:col-span-2">اسم الصنف<input name="name" required maxLength={240} className="mt-2 w-full rounded-xl border p-3"/></label><label className="text-sm">وحدة القياس<input name="unit" required maxLength={40} placeholder="قطعة / كجم / متر" className="mt-2 w-full rounded-xl border p-3"/></label><label className="text-sm">عملة تقييم المخزون<select name="currencyCode" defaultValue="EGP" required className="mt-2 w-full rounded-xl border p-3"><option value="EGP">EGP — جنيه مصري</option><option value="USD">USD — دولار أمريكي</option><option value="EUR">EUR — يورو</option><option value="SAR">SAR — ريال سعودي</option><option value="AED">AED — درهم إماراتي</option><option value="GBP">GBP — جنيه إسترليني</option></select></label><label className="text-sm">حد إعادة الطلب<input name="reorderLevel" type="number" min="0" step="0.0001" defaultValue="0" className="mt-2 w-full rounded-xl border p-3"/></label><div className="flex items-end"><button className="rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">حفظ الصنف</button></div></form>
      {data.items.length?<section className="mt-5 overflow-hidden rounded-2xl border bg-white"><div className="border-b p-4 font-bold">رصيد الأصناف</div><div className="overflow-x-auto"><table className="w-full min-w-[800px] text-right text-sm"><thead className="bg-slate-50"><tr><th className="p-3">الكود</th><th className="p-3">الصنف</th><th className="p-3">الوحدة</th><th className="p-3">العملة</th><th className="p-3">الرصيد</th><th className="p-3">قيمة المخزون</th><th className="p-3">حد إعادة الطلب</th><th className="p-3">الحالة</th></tr></thead><tbody>{data.items.map(item=>{const qty=stock.get(item.id)||0n;return <tr key={item.id} className="border-t"><td className="p-3 font-mono">{item.sku}</td><td className="p-3">{item.name}</td><td className="p-3">{item.unit}</td><td className="p-3">{item.currencyCode}</td><td className="p-3 tabular-nums">{money(qty)}</td><td className="p-3 tabular-nums">{money(valuation.get(item.id)||0n)} {item.currencyCode}</td><td className="p-3 tabular-nums">{money(units(item.reorderLevel))}</td><td className="p-3">{!item.isActive?"موقوف":qty<=units(item.reorderLevel)?"يحتاج إعادة طلب":"متاح"}</td></tr>})}</tbody></table></div></section>:<p className="mt-5 rounded-xl border border-dashed p-6 text-center text-sm text-slate-500">لا توجد أصناف مسجلة لهذا العميل.</p>}
      {data.items.length?<form action={recordInventoryMovement} className="mt-5 grid gap-3 rounded-2xl border bg-white p-5 md:grid-cols-3"><h2 className="font-bold md:col-span-3">تسجيل حركة مخزون</h2><label className="text-sm">الصنف<select name="itemId" required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر الصنف</option>{data.items.filter(i=>i.isActive).map(i=><option key={i.id} value={i.id}>{i.sku} — {i.name}</option>)}</select></label><label className="text-sm">نوع الحركة<select name="movementType" className="mt-2 w-full rounded-xl border p-3"><option value="in">وارد</option><option value="out">منصرف</option><option value="adjustment">تسوية (+/-)</option></select></label><label className="text-sm">تاريخ الحركة<input name="movementDate" type="date" required className="mt-2 w-full rounded-xl border p-3"/></label><label className="text-sm">الكمية<input name="quantity" type="number" step="0.0001" required className="mt-2 w-full rounded-xl border p-3"/></label><label className="text-sm">تكلفة الوحدة (للورود والتسوية الموجبة)<input name="unitCost" type="number" min="0" step="0.0001" defaultValue="0" className="mt-2 w-full rounded-xl border p-3"/><span className="text-xs text-slate-500">يحتسب المنصرف تلقائيًا بمتوسط التكلفة المرجح.</span></label><label className="text-sm">مرجع الحركة<input name="reference" maxLength={180} className="mt-2 w-full rounded-xl border p-3"/></label><label className="text-sm md:col-span-3">ملاحظات<textarea name="notes" maxLength={2000} className="mt-2 w-full rounded-xl border p-3"/></label><div className="md:col-span-3"><button className="rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">حفظ الحركة</button></div></form>:null}
    </>:<p className="mt-5 rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">اختر العميل لإدارة الأصناف والمخزون.</p>}
    <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">الرصيد الحالي محسوب من سجل الحركات. هذه الوحدة لا تنشئ قيود تكلفة مخزون أو قيود شراء/بيع تلقائيًا قبل ربطها بحسابات المخزون والتكلفة والموردين والفواتير.</p>
  </div></main>;
}
