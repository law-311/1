import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientChartAccounts } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { updateChartAccount } from "../../../actions";

export default async function EditAccountPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("acc.coa.manage")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) notFound();
  const account = await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [row] = await tx.select({
      id: clientChartAccounts.id, clientCode: clients.code, clientName: clients.tradeName,
      legalName: clients.legalNameAr, accountCode: clientChartAccounts.accountCode,
      nameAr: clientChartAccounts.nameAr, nameEn: clientChartAccounts.nameEn,
      isActive: clientChartAccounts.isActive, isPostable: clientChartAccounts.isPostable,
      accountType: clientChartAccounts.accountType, normalBalance: clientChartAccounts.normalBalance,
    }).from(clientChartAccounts).innerJoin(clients, eq(clientChartAccounts.clientId, clients.id))
      .where(eq(clientChartAccounts.id, id)).limit(1);
    return row ?? null;
  });
  if (!account) notFound();
  return <main dir="rtl" className="min-h-screen px-4 py-8"><div className="mx-auto max-w-2xl">
    <Link href="/accounting/accounts" className="text-sm text-[var(--blue)]">← دليل الحسابات</Link>
    <h1 className="mt-4 text-3xl font-bold text-[var(--navy)]">تعديل الحساب</h1>
    <p className="mt-2 text-sm text-slate-500">{account.clientCode} — {account.clientName || account.legalName} · {account.accountType} · {account.normalBalance === "debit" ? "مدين" : "دائن"} · {account.isPostable ? "يقبل الترحيل" : "حساب تجميعي"}</p>
    <form action={updateChartAccount} className="mt-6 space-y-4 rounded-2xl border bg-white p-5">
      <input type="hidden" name="accountId" value={account.id}/>
      <label className="block text-sm font-semibold">كود الحساب<input name="accountCode" required maxLength={40} defaultValue={account.accountCode} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="block text-sm font-semibold">اسم الحساب بالعربية<input name="nameAr" required minLength={2} maxLength={180} defaultValue={account.nameAr} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="block text-sm font-semibold">الاسم بالإنجليزية<input name="nameEn" maxLength={180} defaultValue={account.nameEn ?? ""} className="mt-2 w-full rounded-xl border p-3"/></label>
      <label className="block text-sm font-semibold">حالة الحساب<select name="isActive" defaultValue={String(account.isActive)} className="mt-2 w-full rounded-xl border p-3"><option value="true">نشط</option><option value="false">غير نشط</option></select></label>
      <p className="rounded-xl bg-slate-50 p-3 text-xs leading-6 text-slate-600">لا يسمح هذا النموذج بتغيير نوع الحساب أو الحساب الأب أو طبيعة الرصيد أو قابلية الترحيل؛ لتجنب كسر شجرة الحسابات أو التأثير على القيود السابقة. لا يمكن إيقاف حساب له حسابات فرعية نشطة.</p>
      <button className="rounded-xl bg-[var(--navy)] px-6 py-3 font-bold text-white">حفظ التعديلات</button>
    </form>
  </div></main>;
}
