import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientChartAccounts, clientAccountingAccountMappings } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { saveAccountingMappings } from "../mappings-actions";

const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const mappings=[
  {type:"receivable",title:"حساب العملاء / الذمم المدينة",accountType:"asset",required:true},
  {type:"sales_revenue",title:"حساب إيرادات الخدمات",accountType:"revenue",required:true},
  {type:"output_tax",title:"حساب ضريبة المخرجات المستحقة",accountType:"liability",required:false},
  {type:"payment_cash",title:"حساب الصندوق (التحصيل النقدي)",accountType:"asset",required:false},
  {type:"payment_bank_transfer",title:"حساب البنك (التحويلات)",accountType:"asset",required:false},
  {type:"payment_card",title:"حساب تحصيل البطاقات",accountType:"asset",required:false},
  {type:"payment_cheque",title:"حساب الشيكات",accountType:"asset",required:false},
  {type:"payment_other",title:"حساب وسائل التحصيل الأخرى",accountType:"asset",required:false},
  {type:"inventory_asset",title:"حساب المخزون (أصل)",accountType:"asset",required:false},
  {type:"inventory_offset",title:"حساب مقابل مشتريات المخزون",accountType:"liability",required:false},
  {type:"cost_of_goods_sold",title:"حساب تكلفة البضاعة المباعة",accountType:"expense",required:false},
  {type:"inventory_adjustment",title:"حساب تسويات المخزون",accountType:"expense",required:false},
  {type:"input_tax",title:"حساب ضريبة المدخلات القابلة للخصم",accountType:"asset",required:false},
  {type:"accounts_payable",title:"حساب الموردين / الذمم الدائنة",accountType:"liability",required:false},
];

export default async function AccountingMappingsPage({searchParams}:{searchParams:Promise<{clientId?:string;saved?:string;error?:string}>}){
  const session=await getInternalSession();
  if(!session) redirect("/login?login=expired");
  if(!session.permissions.has("acc.coa.manage")) redirect("/dashboard");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const raw=await searchParams;
  const clientId=raw.clientId&&uuidPattern.test(raw.clientId)?raw.clientId:"";
  const [clientsRows,accounts,existing]=await withTenantScope(db,{userType:"internal"},async(tx)=>Promise.all([
    tx.select({id:clients.id,code:clients.code,name:clients.tradeName,legalName:clients.legalNameAr}).from(clients).where(eq(clients.status,"active")).orderBy(asc(clients.tradeName)).limit(500),
    clientId?tx.select({id:clientChartAccounts.id,code:clientChartAccounts.accountCode,name:clientChartAccounts.nameAr,type:clientChartAccounts.accountType})
      .from(clientChartAccounts).where(and(eq(clientChartAccounts.clientId,clientId),eq(clientChartAccounts.isActive,true),eq(clientChartAccounts.isPostable,true))).orderBy(asc(clientChartAccounts.accountCode)).limit(2000):Promise.resolve([]),
    clientId?tx.select().from(clientAccountingAccountMappings).where(eq(clientAccountingAccountMappings.clientId,clientId)):Promise.resolve([]),
  ]));
  const selected=clientsRows.find(c=>c.id===clientId);
  const values=new Map(existing.map(m=>[m.mappingType,m.accountId]));
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-5xl"><Link href="/accounting" className="text-sm text-[var(--blue)]">← النظام المحاسبي</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">ربط الحسابات بالفواتير والتحصيل</h1>
    <p className="mt-2 text-sm leading-7 text-slate-500">تحدد هذه الإعدادات الحسابات التي تستخدمها المنصة لإنشاء قيود يومية تلقائية للفواتير والتحصيل وحركات المخزون وتكلفة المبيعات.</p>
    <form method="get" className="mt-5 rounded-2xl border bg-white p-4"><label className="text-sm font-semibold">العميل<select name="clientId" defaultValue={clientId} required className="mt-2 w-full rounded-xl border p-3"><option value="">اختر العميل</option>{clientsRows.map(c=><option key={c.id} value={c.id}>{c.code} — {c.name||c.legalName}</option>)}</select></label><button className="mt-3 rounded-xl border px-5 py-2 font-semibold">تحميل الحسابات</button></form>
    {raw.saved?<p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم حفظ ربط الحسابات.</p>:null}
    {raw.error?<p className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">راجع الحسابات المختارة؛ يجب أن تكون من العميل نفسه ونشطة وقابلة للترحيل ومطابقة لنوع الحساب.</p>:null}
    {selected?<form action={saveAccountingMappings} className="mt-5 space-y-4 rounded-2xl border bg-white p-5"><input type="hidden" name="clientId" value={clientId}/><h2 className="font-bold">{selected.code} — {selected.name||selected.legalName}</h2>
      {mappings.map((mapping)=><label key={mapping.type} className="block text-sm font-semibold">{mapping.title}{mapping.required?<span className="mr-1 text-red-600">*</span>:null}<select name={mapping.type} required={mapping.required} defaultValue={values.get(mapping.type)||""} className="mt-2 w-full rounded-xl border p-3"><option value="">— غير محدد —</option>{accounts.filter(a=>a.type===mapping.accountType).map(a=><option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label>)}
      <p className="text-xs leading-6 text-slate-500">يلزم تحديد حساب الذمم والإيرادات للفواتير، وحسابات وسائل التحصيل المستخدمة. ولتشغيل تقييم المخزون والمشتريات آليًا يلزم تحديد حساب المخزون ومقابل المشتريات وتكلفة المبيعات والتسويات، وحساب الموردين وضريبة المدخلات عند وجودها.</p>
      <button className="rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">حفظ الربط المحاسبي</button>
    </form>:null}
  </div></main>;
}
