import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import { clients, clientSubscriptions, subscriptionPlans } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { assignSubscription, createPlan } from "./actions";

const statusLabels: Record<string, string> = {
  active: "نشط", expired: "منتهٍ", suspended: "موقوف", cancelled: "ملغى",
};

export default async function SubscriptionsPage({
  searchParams,
}: {
  searchParams: Promise<{ created?: string; error?: string }>;
}) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  if (!session.permissions.has("subscriptions.manage")) redirect("/dashboard");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const params = await searchParams;
  const data = await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [plans, subscriptions, clientRows] = await Promise.all([
      tx.select().from(subscriptionPlans).orderBy(subscriptionPlans.name),
      tx.select({
        id: clientSubscriptions.id, status: clientSubscriptions.status,
        startDate: clientSubscriptions.startDate, endDate: clientSubscriptions.endDate,
        clientName: clients.tradeName, planName: subscriptionPlans.name,
      }).from(clientSubscriptions)
        .innerJoin(clients, eq(clientSubscriptions.clientId, clients.id))
        .innerJoin(subscriptionPlans, eq(clientSubscriptions.planId, subscriptionPlans.id))
        .orderBy(desc(clientSubscriptions.createdAt)).limit(100),
      tx.select({ id: clients.id, tradeName: clients.tradeName }).from(clients)
        .where(eq(clients.status, "active")).orderBy(clients.tradeName).limit(200),
    ]);
    return { plans, subscriptions, clientRows };
  });
  return <main dir="rtl" className="min-h-screen px-4 py-8 sm:px-6"><div className="mx-auto max-w-6xl">
    <Link href="/settings/organization" className="text-sm text-[var(--blue)]">← إعدادات المنظمة</Link>
    <header className="mt-4"><h1 className="text-3xl font-bold text-[var(--navy)]">خطط واشتراكات العملاء</h1>
      <p className="mt-2 text-sm leading-7 text-slate-500">
        إدارة داخلية للخطط والاشتراكات. لا يوجد بوابة دفع خارجية؛ تُسجل الفواتير المستحقة عبر وحدة الفوترة عند الحاجة.
      </p></header>
    {params.created ? <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">تم الحفظ بنجاح.</p> : null}
    {params.error ? <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">بيانات غير صالحة، راجع الحقول وحاول مجددًا.</p> : null}

    <section className="mt-6 overflow-hidden rounded-2xl border bg-white">
      <h2 className="border-b bg-slate-50 p-4 font-bold text-[var(--navy)]">الخطط ({data.plans.length})</h2>
      {data.plans.length ? <div className="overflow-x-auto"><table className="w-full text-right text-sm">
        <thead className="bg-slate-50"><tr><th className="p-3">الخطة</th><th className="p-3">السعر</th><th className="p-3">المدة</th><th className="p-3">المزايا</th><th className="p-3">الحالة</th></tr></thead>
        <tbody>{data.plans.map((plan) => <tr key={plan.id} className="border-t">
          <td className="p-3">{plan.name}</td>
          <td className="p-3 tabular-nums">{plan.price} {plan.currencyCode}</td>
          <td className="p-3">{plan.durationDays} يومًا</td>
          <td className="p-3">{Array.isArray(plan.features) ? plan.features.join("، ") : "—"}</td>
          <td className="p-3">{plan.isActive ? "نشطة" : "غير نشطة"}</td>
        </tr>)}</tbody></table></div>
        : <p className="p-6 text-sm text-slate-500">لا توجد خطط بعد.</p>}
    </section>

    <div className="mt-6 grid gap-4 lg:grid-cols-2">
      <form action={createPlan} className="rounded-2xl border bg-white p-5">
        <h3 className="font-bold text-[var(--navy)]">إنشاء خطة</h3>
        <div className="mt-3 grid gap-3">
          <label className="text-sm">اسم الخطة<input name="name" required maxLength={200} className="mt-1 w-full rounded-xl border p-3" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">السعر<input name="price" required pattern="[0-9]+(\.[0-9]{1,4})?" className="mt-1 w-full rounded-xl border p-3" /></label>
            <label className="text-sm">العملة<input name="currencyCode" defaultValue="EGP" pattern="[A-Za-z]{3}" maxLength={3} className="mt-1 w-full rounded-xl border p-3" /></label>
          </div>
          <label className="text-sm">المدة (أيام)<input name="durationDays" type="number" min={1} max={3650} defaultValue={365} required className="mt-1 w-full rounded-xl border p-3" /></label>
          <label className="text-sm">المزايا (كل مزايا في سطر)<textarea name="features" maxLength={4000} rows={3} className="mt-1 w-full rounded-xl border p-3" /></label>
          <label className="text-sm">وصف<textarea name="description" maxLength={4000} rows={2} className="mt-1 w-full rounded-xl border p-3" /></label>
        </div>
        <button className="mt-4 rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">حفظ الخطة</button>
      </form>

      <form action={assignSubscription} className="rounded-2xl border bg-white p-5">
        <h3 className="font-bold text-[var(--navy)]">إسناد اشتراك لعميل</h3>
        <div className="mt-3 grid gap-3">
          <label className="text-sm">العميل<select name="clientId" required className="mt-1 w-full rounded-xl border p-3">
            {data.clientRows.map((c) => <option key={c.id} value={c.id}>{c.tradeName}</option>)}
          </select></label>
          <label className="text-sm">الخطة<select name="planId" required className="mt-1 w-full rounded-xl border p-3">
            {data.plans.filter((p) => p.isActive).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">من تاريخ<input name="startDate" type="date" required className="mt-1 w-full rounded-xl border p-3" /></label>
            <label className="text-sm">إلى تاريخ<input name="endDate" type="date" required className="mt-1 w-full rounded-xl border p-3" /></label>
          </div>
          <label className="text-sm">ملاحظات<textarea name="notes" maxLength={4000} rows={2} className="mt-1 w-full rounded-xl border p-3" /></label>
        </div>
        <button className="mt-4 rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">إسناد الاشتراك</button>
      </form>
    </div>

    <section className="mt-6 overflow-hidden rounded-2xl border bg-white">
      <h2 className="border-b bg-slate-50 p-4 font-bold text-[var(--navy)]">الاشتراكات ({data.subscriptions.length})</h2>
      {data.subscriptions.length ? <div className="overflow-x-auto"><table className="w-full text-right text-sm">
        <thead className="bg-slate-50"><tr><th className="p-3">العميل</th><th className="p-3">الخطة</th><th className="p-3">الحالة</th><th className="p-3">المدة</th></tr></thead>
        <tbody>{data.subscriptions.map((sub) => <tr key={sub.id} className="border-t">
          <td className="p-3">{sub.clientName}</td><td className="p-3">{sub.planName}</td>
          <td className="p-3">{statusLabels[sub.status] ?? sub.status}</td>
          <td className="p-3 tabular-nums">{sub.startDate} ← {sub.endDate}</td>
        </tr>)}</tbody></table></div>
        : <p className="p-6 text-sm text-slate-500">لا توجد اشتراكات مسجلة بعد.</p>}
    </section>
  </div></main>;
}
