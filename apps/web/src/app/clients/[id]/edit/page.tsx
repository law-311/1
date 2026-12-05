import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { clients } from "@platform/db/schema";
import { updateClient } from "../../actions";
import { withTenantScope } from "@platform/db/tenant";

export default async function EditClientPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{error?:string}>}) {
 const session=await getInternalSession(); if(!session) redirect("/login"); requirePermission(session,"clients.edit");
 if(!db) throw new Error("قاعدة البيانات غير متصلة");
 const {id}=await params; const query=await searchParams;
 const [c]=await withTenantScope(db,{userType:"internal"},tx=>tx.select().from(clients).where(and(eq(clients.id,id),isNull(clients.deletedAt))).limit(1));
 if(!c) notFound();
 const action=updateClient.bind(null,id);
 const fields=[["legalNameAr","الاسم القانوني بالعربية",c.legalNameAr],["tradeName","الاسم التجاري",c.tradeName],["legalForm","الشكل القانوني",c.legalForm],["activity","النشاط",c.activity],["commercialRegNo","رقم السجل التجاري",c.commercialRegNo],["taxCardNo","رقم البطاقة الضريبية",c.taxCardNo],["taxRegNo","رقم التسجيل الضريبي",c.taxRegNo],["vatRegNo","رقم تسجيل القيمة المضافة",c.vatRegNo],["taxOffice","مأمورية الضرائب",c.taxOffice],["phone","الهاتف",c.phone],["email","البريد الإلكتروني",c.email],["website","الموقع الإلكتروني",c.website],["addressGovernorate","المحافظة",c.addressGovernorate],["addressCity","المدينة",c.addressCity],["addressStreet","العنوان التفصيلي",c.addressStreet]] as const;
 return <main className="min-h-screen px-4 py-8"><div className="mx-auto max-w-3xl"><Link href={`/clients/${id}`} className="text-sm text-[var(--blue)]">← العودة إلى ملف العميل</Link><h1 className="mt-3 text-3xl font-bold text-[var(--navy)]">تعديل بيانات العميل</h1>{query.error==="validation"&&<p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">راجع الحقول المطلوبة وصحة البريد الإلكتروني.</p>}
 <form action={action} className="mt-6 grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2">{fields.map(([name,label,value])=><label key={name} className="text-sm font-semibold">{label}<input name={name} defaultValue={value||""} required={["legalNameAr","tradeName","legalForm"].includes(name)} type={name==="email"?"email":"text"} maxLength={name==="activity"?300:300} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal"/></label>)}<label className="text-sm font-semibold sm:col-span-2">حالة العميل<select name="status" defaultValue={c.status} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 font-normal"><option value="lead">محتمل</option><option value="active">نشط</option><option value="suspended">موقوف</option><option value="terminated">منتهي</option></select></label><label className="text-sm font-semibold sm:col-span-2">ملاحظات داخلية<textarea name="internalNotes" defaultValue={c.internalNotes||""} rows={4} maxLength={5000} className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3 font-normal"/></label><div className="flex justify-end gap-3 sm:col-span-2"><Link href={`/clients/${id}`} className="rounded-xl border border-slate-300 px-5 py-3 text-sm">إلغاء</Link><button className="rounded-xl bg-[var(--navy)] px-6 py-3 text-sm font-bold text-white">حفظ التعديلات</button></div></form></div></main>;
}
