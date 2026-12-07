import { redirect } from "next/navigation";
import { getClientSession } from "@/lib/auth";
import { changePortalPassword } from "./actions";
import { db } from "@platform/db/client";
import { clientUsers } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { eq } from "drizzle-orm";

export default async function ChangePortalPasswordPage({searchParams}:{searchParams:Promise<{error?:string}>}) {
 const session=await getClientSession(); if(!session) redirect("/portal/login?login=expired");
 if(!db) redirect("/portal/login");
 const [account]=await withTenantScope(db,{userType:"client",clientId:session.clientId},tx=>tx.select({mustChangePassword:clientUsers.mustChangePassword}).from(clientUsers).where(eq(clientUsers.id,session.userId)).limit(1));
 if(!account?.mustChangePassword) redirect("/portal");
 const query=await searchParams;
 return <main className="grid min-h-screen place-items-center bg-slate-50 px-4 py-10"><section className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7"><h1 className="text-2xl font-bold text-[var(--navy)]">تغيير كلمة المرور</h1><p className="mt-2 text-sm leading-7 text-slate-500">هذه أول مرة تدخل فيها إلى البوابة. أنشئ كلمة مرور جديدة قبل المتابعة.</p>{query.error&&<p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">كلمتا المرور غير متطابقتين أو لا تستوفيان الحد الأدنى.</p>}<form action={changePortalPassword} className="mt-5 space-y-4"><label className="block text-sm font-semibold">كلمة المرور الجديدة<input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" className="mt-2 w-full rounded-xl border border-slate-300 p-3"/></label><label className="block text-sm font-semibold">تأكيد كلمة المرور<input name="confirm" type="password" required minLength={12} maxLength={128} autoComplete="new-password" className="mt-2 w-full rounded-xl border border-slate-300 p-3"/></label><button className="w-full rounded-xl bg-[var(--navy)] px-5 py-3 font-bold text-white">حفظ كلمة المرور والمتابعة</button></form></section></main>;
}
