"use client";

import { useActionState, useState } from "react";
import { resetPassword } from "../forgot-password/actions";

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetPassword, {});
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="token" value={token} />
      <div>
        <label htmlFor="password" className="mb-2 block text-sm font-semibold text-slate-700">كلمة المرور الجديدة</label>
        <input id="password" name="password" type={show ? "text" : "password"} autoComplete="new-password" required minLength={12} maxLength={128} className="w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-[var(--blue)]" />
      </div>
      <div>
        <label htmlFor="confirm" className="mb-2 block text-sm font-semibold text-slate-700">تأكيد كلمة المرور</label>
        <input id="confirm" name="confirm" type={show ? "text" : "password"} autoComplete="new-password" required minLength={12} maxLength={128} className="w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-[var(--blue)]" />
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-600">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
        إظهار كلمة المرور
      </label>
      {state.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <button disabled={pending} className="w-full rounded-xl bg-[var(--navy)] px-4 py-3 font-bold text-white disabled:opacity-60">
        {pending ? "جارٍ الحفظ..." : "تعيين كلمة المرور"}
      </button>
    </form>
  );
}
