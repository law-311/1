"use client";

export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="rounded-xl bg-[var(--navy)] px-5 py-2.5 text-sm font-bold text-white print:hidden"
    >
      طباعة / حفظ PDF
    </button>
  );
}
