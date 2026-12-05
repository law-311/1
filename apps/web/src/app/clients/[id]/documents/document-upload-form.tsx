"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export function DocumentUploadForm({ clientId, documentId, defaultTitle, defaultCategory, defaultConfidentiality }: { clientId: string; documentId?: string; defaultTitle?: string; defaultCategory?: string; defaultConfidentiality?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/documents", { method: "POST", body: new FormData(form) });
      const result = await response.json() as { ok?: boolean; error?: string; versionNo?: number };
      if (!response.ok || !result.ok) {
        setMessage(result.error || "تعذر رفع المستند.");
        return;
      }
      setMessage(`تم رفع المستند بنجاح — الإصدار رقم ${result.versionNo}. المستند داخلي حتى يعتمد المكتب نشره.`);
      form.reset();
      router.refresh();
    } catch {
      setMessage("تعذر الاتصال بالخادم. حاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }
  return <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
    <input type="hidden" name="clientId" value={clientId}/>
    {documentId && <input type="hidden" name="documentId" value={documentId}/>}
    <label className="text-sm font-semibold">عنوان المستند *
      <input name="title" required minLength={2} maxLength={200} defaultValue={defaultTitle} className="mt-2 w-full rounded-xl border border-slate-300 p-3 font-normal"/>
    </label>
    <label className="text-sm font-semibold">التصنيف *
      <select name="category" required defaultValue={defaultCategory || "general"} className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 font-normal">
        <option value="general">عام</option><option value="legal">قانوني</option><option value="accounting">محاسبي</option><option value="tax">ضريبي</option><option value="contracts">عقود</option><option value="identity">مستندات الشركة</option><option value="correspondence">مراسلات</option>
      </select>
    </label>
    <label className="text-sm font-semibold">درجة السرية
      <select name="confidentiality" defaultValue={defaultConfidentiality || "normal"} className="mt-2 w-full rounded-xl border border-slate-300 bg-white p-3 font-normal"><option value="normal">عادي</option><option value="restricted">مقيد — داخلي فقط</option></select>
    </label>
    <label className="text-sm font-semibold">الملف *
      <input name="file" type="file" required accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx,application/pdf,image/jpeg,image/png" className="mt-2 block w-full rounded-xl border border-slate-300 p-2 font-normal"/>
      <span className="mt-1 block text-xs font-normal text-slate-500">PDF أو JPG أو PNG أو DOCX أو XLSX — بحد أقصى 25 ميجابايت. ملفات ZIP وDOC/XLS القديمة غير مدعومة حاليًا.</span>
    </label>
    <div className="flex items-end sm:col-span-2"><button disabled={busy} className="rounded-xl bg-[var(--navy)] px-6 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? "جارٍ الرفع والتحقق..." : documentId ? "رفع إصدار جديد" : "رفع المستند"}</button></div>
    {message && <p role="status" className="sm:col-span-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{message}</p>}
  </form>;
}
