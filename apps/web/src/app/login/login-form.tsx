"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { login, type LoginState } from "./actions";

const initialState: LoginState = {};

export function LoginForm() {
  const [state, action, pending] = useActionState(login, initialState);
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="space-y-5">
      <div>
        <label htmlFor="email" className="mb-2 block text-sm font-semibold text-slate-700">البريد الإلكتروني</label>
        <input id="email" name="email" type="email" autoComplete="username" required
          className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 outline-none transition focus:border-[var(--blue)] focus:ring-2 focus:ring-blue-100" />
      </div>
      <div>
        <label htmlFor="password" className="mb-2 block text-sm font-semibold text-slate-700">كلمة المرور</label>
        <input id="password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required
          className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 outline-none transition focus:border-[var(--blue)] focus:ring-2 focus:ring-blue-100" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <label className="flex items-center gap-2 text-slate-600"><input type="checkbox" name="remember" value="1" /> تذكرني لمدة 30 يومًا</label>
        <label className="flex items-center gap-2 text-slate-600"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> إظهار كلمة المرور</label>
      </div>
      <p className="text-left text-sm"><Link href="/forgot-password" className="font-semibold text-[var(--blue)]">نسيت كلمة المرور؟</Link></p>
      {state.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <button disabled={pending} className="w-full rounded-xl bg-[var(--navy)] px-4 py-3 font-bold text-white transition hover:bg-[var(--navy-soft)] disabled:opacity-60">
        {pending ? "جارٍ التحقق..." : "تسجيل الدخول"}
      </button>
    </form>
  );
}
