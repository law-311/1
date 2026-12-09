"use client";

import { useActionState } from "react";
import { requestPasswordReset } from "./actions";

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, {});
  return (
    <form action={action} className="space-y-5">
      <div>
        <label htmlFor="email" className="mb-2 block text-sm font-semibold text-slate-700">البريد الإلكتروني</label>
        <input id="email" name="email" type="email" autoComplete="email" required className="w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-[var(--blue)]" />
      </div>
      {state.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state.sent && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          إذا كان الحساب موجودًا، ستُرسل إليه تعليمات إعادة التعيين أو يمكنك طلب الرابط من مدير النظام.
        </p>
      )}
      <button disabled={pending} className="w-full rounded-xl bg-[var(--navy)] px-4 py-3 font-bold text-white disabled:opacity-60">
        {pending ? "جارٍ الإرسال..." : "إرسال تعليمات الاستعادة"}
      </button>
    </form>
  );
}
