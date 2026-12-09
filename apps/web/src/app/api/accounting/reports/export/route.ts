import { and, asc, eq } from "drizzle-orm";
import { getInternalSession } from "@/lib/auth";
import { db } from "@platform/db/client";
import {
  auditLogs, clientChartAccounts, clientJournalEntries, clientJournalLines,
  clientOpeningBalances,
} from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const units = (value: string | number) => {
  const [whole, fraction = ""] = String(value).split(".");
  return BigInt(whole || "0") * 10000n + BigInt(fraction.padEnd(4, "0").slice(0, 4));
};
const money = (value: bigint) =>
  `${value < 0n ? "-" : ""}${(value < 0n ? -value : value) / 10000n}.${String((value < 0n ? -value : value) % 10000n).padStart(4, "0")}`;

function csvCell(value: string | number) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
function escapeCell(value: string) {
  return value.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]!));
}
/** Excel-compatible .xls (HTML table). Opens in Excel/Sheets directly. */
function rowsToXls(rows: string[][]) {
  const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeCell(cell)}</td>`).join("")}</tr>`).join("");
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"></head><body dir="rtl"><table border="1">${body}</table></body></html>`;
}
function toCsv(rows: string[][]) {
  return "﻿" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export async function GET(request: Request) {
  const session = await getInternalSession();
  if (!session) return new Response("غير مصرح", { status: 401 });
  if (!db) return new Response("قاعدة البيانات غير متاحة", { status: 503 });
  const url = new URL(request.url);
  const report = url.searchParams.get("report") ?? "";
  const clientId = url.searchParams.get("clientId") ?? "";
  const fiscalYearId = url.searchParams.get("fiscalYearId") ?? "";
  const accountId = url.searchParams.get("accountId") ?? "";
  const currencyCode = /^[A-Za-z]{3}$/.test(url.searchParams.get("currencyCode") ?? "")
    ? (url.searchParams.get("currencyCode") as string).toUpperCase() : "EGP";
  const formatParam = url.searchParams.get("format") ?? "csv";
  const format = formatParam === "xls" || formatParam === "excel" ? "excel" : formatParam === "pdf" ? "pdf" : "csv";
  const reports = ["trial-balance", "income-statement", "balance-sheet", "general-ledger"];
  if (!reports.includes(report) || !uuidPattern.test(clientId) || !uuidPattern.test(fiscalYearId)) {
    return new Response("معلمات غير صالحة", { status: 400 });
  }
  if (report === "general-ledger" && !uuidPattern.test(accountId)) {
    return new Response("معلمات غير صالحة", { status: 400 });
  }
  const permission = report === "trial-balance" || report === "general-ledger"
    ? "acc.entries.view" : "acc.reports.view";
  if (!session.permissions.has(permission)) return new Response("لا تملك صلاحية التصدير", { status: 403 });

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
      after: { report, currencyCode, format, exportedAt: new Date().toISOString() },
    });
    return { accounts, movements, opening };
  });

  const totals = new Map<string, { debit: bigint; credit: bigint }>();
  const add = (rows: Array<{ accountId: string; debit: string | number; credit: string | number }>) => {
    for (const row of rows) {
      const current = totals.get(row.accountId) ?? { debit: 0n, credit: 0n };
      current.debit += units(row.debit); current.credit += units(row.credit);
      totals.set(row.accountId, current);
    }
  };
  add(data.opening); add(data.movements);

  let rows: string[][];
  let filename = `${report}-${currencyCode}.csv`;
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
    filename = `general-ledger-${account?.code ?? accountId}-${currencyCode}.csv`;
  }

  if (format === "pdf") {
    // PDF export is the print-ready report page (browser "Save as PDF"),
    // which renders Arabic correctly without a PDF rendering library.
    const params = new URLSearchParams({
      report, clientId, fiscalYearId, currencyCode,
      ...(report === "general-ledger" ? { accountId } : {}),
    });
    return Response.redirect(new URL(`/accounting/reports/export/print?${params.toString()}`, request.url));
  }
  if (format === "excel") {
    return new Response(rowsToXls(rows), {
      headers: {
        "Content-Type": "application/vnd.ms-excel; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename.replace(/\.csv$/, ".xls")}"`,
        "Cache-Control": "no-store",
      },
    });
  }
  return new Response(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
