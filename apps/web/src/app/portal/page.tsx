import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@platform/db/client";
import { clientUsers, clients } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getClientSession } from "@/lib/auth";
import { portalLogout } from "./login/actions";

export default async function PortalHomePage() {
  const session = await getClientSession();
  if (!session) redirect("/portal/login");
  if (!db) redirect("/portal/login");

  const [client] = await withTenantScope(db, {
    userType: "client", clientId: session.clientId,
  }, (tx) => tx.select({
    tradeName: clients.tradeName,
    legalName: clients.legalNameAr,
    code: clients.code,
  }).from(clients).where(eq(clients.id, session.clientId)).limit(1));

  if (!client) redirect("/portal/login");
  const [account] = await withTenantScope(db, { userType: "client", clientId: session.clientId }, (tx) => tx.select({ mustChangePassword: clientUsers.mustChangePassword }).from(clientUsers).where(eq(clientUsers.id, session.userId)).limit(1));
  if (account?.mustChangePassword) redirect("/portal/change-password");
  return (
    <main className="min-h-screen px-5 py-10">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm text-slate-500">بوابة العميل</p>
            <h1 className="mt-1 text-3xl font-bold text-[var(--navy)]">{client.tradeName}</h1>
            <p className="mt-2 text-sm text-slate-500">{client.legalName} · {client.code}</p>
          </div>
          <form action={portalLogout}><button className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold">تسجيل الخروج</button></form>
        </header>
        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="font-bold text-[var(--navy)]">مرحبًا بك في بوابة شركتك</h2>
          <p className="mt-2 text-sm leading-7 text-slate-600">سيتم عرض الأعمال والتقارير والمستندات المعتمدة الخاصة بشركتك فقط عند استكمال وحدات النشر والتقارير.</p>
        </section>
      </div>
    </main>
  );
}
