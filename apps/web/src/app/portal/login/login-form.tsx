"use client";

import { useActionState } from "react";
import { portalLogin, type PortalLoginState } from "./actions";

export function PortalLoginForm() {
  const [state, action, pending] = useActionState(portalLogin, {} as PortalLoginState);
  return (
    <form action={action} className="space-y-5">
      <div>
        <label htmlFor="username" className="mb-2 block text-sm font-semibold text-slate-700">اسم المستخدم</label>
        <input id="username" name="username" autoComplete="username" required className="w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-[var(--blue)]" />
      </div>
      <div>
        <label htmlFor="password" className="mb-2 block text-sm font-semibold text-slate-700">كلمة المرور</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className="w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-[var(--blue)]" />
      </div>
      {state.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <button disabled={pending} className="w-full rounded-xl bg-[var(--navy)] px-4 py-3 font-bold text-white disabled:opacity-60">{pending ? "جارٍ التحقق..." : "دخول بوابة العميل"}</button>
    </form>
  );
}
