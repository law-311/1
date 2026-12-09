import { notFound, redirect } from "next/navigation";
import { and, asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import {
  auditLogs, clientChartAccounts, clientJournalEntries, clientJournalLines,
  clientOpeningBalances,
} from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { PrintButton } from "./print-button";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const units = (value: string | number) => {
  const [whole, fraction = ""] = String(value).split(".");
  return BigInt(whole || "0") * 10000n + BigInt(fraction.padEnd(4, "0").slice(0, 4));
};
const money = (value: bigint) =>
  `${value < 0n ? "-" : ""}${(value < 0n ? -value : value) / 10000n}.${String((value < 0n ? -value : value) % 10000n).padStart(4, "0")}`;

const titles: Record<string, string> = {
  "trial-balance": "ميزان المراجعة",
  "income-statement": "قائمة الدخل",
  "balance-sheet": "قائمة المركز المالي",
  "general-ledger": "الأستاذ العام",
};

/**
 * Print-ready report page used for PDF export ("Save as PDF"). It renders
 * the same posted figures and Arabic layout as the CSV / Excel exports;
 * no fake data is introduced.
 */
export default async function PrintReportPage({
  searchParams,
}: {
  searchParams: Promise<{
    report?: string; clientId?: string; fiscalYearId?: string;
    accountId?: string; currencyCode?: string;
  }>;
}) {
  const session = await getInternalSession();
  if (!session) redirect("/login?login=expired");
  const query = await searchParams;
  const report = query.report ?? "";
  const clientId = query.clientId ?? "";
  const fiscalYearId = query.fiscalYearId ?? "";
  const accountId = query.accountId ?? "";
  const currencyCode = /^[A-Za-z]{3}$/.test(query.currencyCode ?? "")
    ? (query.currencyCode as string).toUpperCase() : "EGP";
  const reports = ["trial-balance", "income-statement", "balance-sheet", "general-ledger"];
  if (!reports.includes(report) || !uuidPattern.test(clientId) || !uuidPattern.test(fiscalYearId)
    || (report === "general-ledger" && !uuidPattern.test(accountId))) {
    notFound();
  }
  requirePermission(session, report === "trial-balance" || report === "general-ledger" ? "acc.entries.view" : "acc.reports.view");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");

  const data = await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const accounts = await tx.select({
      id: clientChartAccounts.id, code: clientChartAccounts.accountCode,
      name: clientChartAccounts.nameAr, type: clientChartAccounts.accountType,
      postable: clientChartAccounts.isPostable,
    }).from(clientChartAccounts)
      .where(eq(clientChartAccounts.clientId, clientId)).orderBy(asc(clientChartAccounts.accountCode));
    const movements = await tx.select({
      accountId: clientJournalLines.accountId, debit: clientJournalLines.debit,
      credit: clientJournalLines.credit, date: clientJournalEntries.entryDate,
      entryNo: clientJournalEntries.entryNo, description: clientJournalEntries.description,
      lineDescription: clientJournalLines.description, lineNo: clientJournalLines.lineNo,
    }).from(clientJournalLines)
      .innerJoin(clientJournalEntries, eq(clientJournalLines.entryId, clientJournalEntries.id))
      .where(and(
        eq(clientJournalLines.clientId, clientId),
        eq(clientJournalEntries.fiscalYearId, fiscalYearId),
        eq(clientJournalEntries.status, "posted"),
        eq(clientJournalEntries.currencyCode, currencyCode),
      )).orderBy(asc(clientJournalEntries.entryDate), asc(clientJournalEntries.entryNo), asc(clientJournalLines.lineNo));
    const opening = await tx.select({
      accountId: clientOpeningBalances.accountId, debit: clientOpeningBalances.debit,
      credit: clientOpeningBalances.credit,
    }).from(clientOpeningBalances).where(and(
      eq(clientOpeningBalances.clientId, clientId),
      eq(clientOpeningBalances.fiscalYearId, fiscalYearId),
      eq(clientOpeningBalances.currencyCode, currencyCode),
    ));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId, entityType: "accounting_report",
      entityId: fiscalYearId, action: "export",
      after: { report, currencyCode, format: "pdf", exportedAt: new Date().toISOString() },
    });
    return { accounts, movements, opening };
  });

  const totals = new Map<string, { debit: bigint; credit: bigint }>();
  const add = (rowsArr: Array<{ accountId: string; debit: string | number; credit: string | number }>) => {
    for (const row of rowsArr) {
      const current = totals.get(row.accountId) ?? { debit: 0n, credit: 0n };
      current.debit += units(row.debit); current.credit += units(row.credit);
      totals.set(row.accountId, current);
    }
  };
  add(data.opening); add(data.movements);

  let rows: string[][];
  if (report === "trial-balance") {
    rows = [["كود الحساب", "الحساب", "النوع", "مدين", "دائن", "رصيد مدين", "رصيد دائن", "العملة"]];
    for (const account of data.accounts.filter((a) => a.postable || totals.has(a.id))) {
      const total = totals.get(account.id) ?? { debit: 0n, credit: 0n };
      const balance = total.debit - total.credit;
      rows.push([account.code, account.name, account.type, money(total.debit), money(total.credit),
        money(balance > 0n ? balance : 0n), money(balance < 0n ? -balance : 0n), currencyCode]);
    }
  } else if (report === "income-statement") {
    rows = [["كود الحساب", "الحساب", "النوع", "القيمة", "العملة"]];
    for (const account of data.accounts.filter((a) => a.postable)) {
      const total = totals.get(account.id) ?? { debit: 0n, credit: 0n };
      const amount = account.type === "revenue" ? total.credit - total.debit : total.debit - total.credit;
      if ((account.type === "revenue" || account.type === "expense" || account.type === "cost") && amount !== 0n) {
        rows.push([account.code, account.name, account.type, money(amount), currencyCode]);
      }
    }
  } else if (report === "balance-sheet") {
    rows = [["كود الحساب", "الحساب", "النوع", "الرصيد", "العملة"]];
    for (const account of data.accounts.filter((a) => a.postable && ["asset", "liability", "equity"].includes(a.type))) {
      const total = totals.get(account.id) ?? { debit: 0n, credit: 0n };
      const net = total.debit - total.credit;
      rows.push([account.code, account.name, account.type, money(account.type === "asset" ? net : -net), currencyCode]);
    }
  } else {
    rows = [["التاريخ", "رقم القيد", "البيان", "مدين", "دائن", "الرصيد الجاري", "العملة"]];
    const account = data.accounts.find((a) => a.id === accountId);
    let running = 0n;
    for (const row of data.opening.filter((o) => o.accountId === accountId)) {
      running += units(row.debit) - units(row.credit);
    }
    rows.push(["رصيد افتتاحي", "", account?.name ?? "", money(running > 0n ? running : 0n), money(running < 0n ? -running : 0n), money(running), currencyCode]);
    for (const movement of data.movements.filter((m) => m.accountId === accountId)) {
      const debit = units(movement.debit), credit = units(movement.credit);
      running += debit - credit;
      rows.push([movement.date, movement.entryNo, movement.lineDescription || movement.description,
        money(debit), money(credit), money(running), currencyCode]);
    }
  }

  const [header, ...body] = rows;
  return (
    <main className="mx-auto max-w-6xl p-6 print:p-2">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--navy)]">{titles[report]}</h1>
          <p className="mt-1 text-sm text-slate-500">
            من البيانات المرحّلة فقط · العملة {currencyCode} · {new Date().toLocaleString("ar-EG")}
          </p>
        </div>
        <PrintButton />
      </div>
      <table className="mt-6 w-full border-collapse text-sm">
        <thead>
          <tr>{header.map((cell, i) => <th key={i} className="border border-slate-300 bg-slate-50 px-3 py-2 text-right font-bold">{cell}</th>)}</tr>
        </thead>
        <tbody>
          {body.map((row, i) => (
            <tr key={i}>{row.map((cell, j) => <td key={j} className="border border-slate-200 px-3 py-1.5">{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 text-xs text-slate-400">تقرير تشغيلي من القيود المرحّلة؛ ليس مراجعة تدقيقية مستقلة. سُجّلت عملية التصدير في سجل التدقيق.</p>
    </main>
  );
}
