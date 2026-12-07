"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { auditLogs, clients, clientInvoices, clientInvoiceLines, clientInvoicePayments, clientAccountingAccountMappings, clientFiscalYears, clientChartAccounts, clientJournalEntries, clientJournalLines } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
});
const field = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
};
const toUnits = (value: string) => {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole || "0") * 10000n + BigInt(fraction.padEnd(4, "0"));
};
const fromUnits = (value: bigint) => `${value / 10000n}.${String(value % 10000n).padStart(4, "0")}`;

export async function createInvoiceDraft(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "billing.invoices.create");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const descriptions = form.getAll("description");
  const quantities = form.getAll("quantity");
  const prices = form.getAll("unitPrice");
  const rates = form.getAll("taxRate");
  const parsed = z.object({
    clientId: uuid, invoiceNo: z.string().trim().min(2).max(80),
    issueDate: isoDate, dueDate: isoDate,
    currencyCode: z.string().trim().regex(/^[A-Z]{3}$/).default("EGP"),
    notes: z.string().trim().max(4000).optional(),
    lines: z.array(z.object({
      description: z.string().trim().min(2).max(500),
      quantity: z.string().trim().regex(/^\d{1,10}(?:\.\d{1,4})?$/),
      unitPrice: z.string().trim().regex(/^\d{1,16}(?:\.\d{1,4})?$/),
      taxRate: z.string().trim().regex(/^\d{1,3}(?:\.\d{1,4})?$/),
    })).min(1).max(100),
  }).safeParse({
    clientId: field(form, "clientId"), invoiceNo: field(form, "invoiceNo"),
    issueDate: field(form, "issueDate"), dueDate: field(form, "dueDate"),
    currencyCode: field(form, "currencyCode") || "EGP", notes: field(form, "notes") || undefined,
    lines: descriptions.map((description, index) => ({
      description: typeof description === "string" ? description : "",
      quantity: typeof quantities[index] === "string" ? quantities[index] : "",
      unitPrice: typeof prices[index] === "string" ? prices[index] : "",
      taxRate: typeof rates[index] === "string" && rates[index] ? rates[index] : "0",
    })).filter((line) => line.description || line.quantity || line.unitPrice),
  });
  if (!parsed.success || parsed.data.issueDate > parsed.data.dueDate) redirect("/billing/invoices?error=validation");
  const data = parsed.data;
  const lines = data.lines.map((line) => {
    const quantity = toUnits(line.quantity), unitPrice = toUnits(line.unitPrice), taxRate = toUnits(line.taxRate);
    if (quantity <= 0n || taxRate > 1000000n) throw new Error("كمية أو نسبة ضريبة غير صالحة");
    const subtotal = (quantity * unitPrice + 5000n) / 10000n;
    const tax = (subtotal * taxRate + 500000n) / 1000000n;
    return { description: line.description, quantity: line.quantity, unitPrice: line.unitPrice, taxRate: line.taxRate,
      subtotal, tax, total: subtotal + tax };
  });
  const subtotal = lines.reduce((sum, line) => sum + line.subtotal, 0n);
  const taxAmount = lines.reduce((sum, line) => sum + line.tax, 0n);
  const total = subtotal + taxAmount;
  if (total <= 0n) redirect("/billing/invoices?error=validation");
  const id = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [client] = await tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, data.clientId), eq(clients.status, "active"))).limit(1);
    if (!client) throw new Error("العميل غير متاح أو غير نشط");
    await tx.insert(clientInvoices).values({
      id, clientId: data.clientId, invoiceNo: data.invoiceNo,
      issueDate: data.issueDate, dueDate: data.dueDate, currencyCode: data.currencyCode,
      subtotal: fromUnits(subtotal), taxAmount: fromUnits(taxAmount), totalAmount: fromUnits(total),
      status: "draft", clientVisible: false, createdBy: session.userId, notes: data.notes ?? null,
    });
    await tx.insert(clientInvoiceLines).values(lines.map((line, index) => ({
      invoiceId: id, clientId: data.clientId, lineNo: index + 1,
      description: line.description, quantity: line.quantity, unitPrice: line.unitPrice, taxRate: line.taxRate,
      lineSubtotal: fromUnits(line.subtotal), taxAmount: fromUnits(line.tax), lineTotal: fromUnits(line.total),
    })));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: data.clientId,
      entityType: "client_invoice", entityId: id, action: "create",
      after: { invoiceNo: data.invoiceNo, issueDate: data.issueDate, dueDate: data.dueDate, currencyCode: data.currencyCode, subtotal: fromUnits(subtotal), taxAmount: fromUnits(taxAmount), totalAmount: fromUnits(total), lineCount: lines.length, status: "draft" },
    });
  });
  revalidatePath("/billing/invoices");
  redirect(`/billing/invoices/${id}`);
}

export async function issueInvoice(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "billing.invoices.approve");
  requirePermission(session, "acc.entries.post");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({ invoiceId: uuid }).safeParse({ invoiceId: field(form, "invoiceId") });
  if (!parsed.success) redirect("/billing/invoices?error=validation");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [invoice] = await tx.select().from(clientInvoices).where(eq(clientInvoices.id, parsed.data.invoiceId)).limit(1).for("update");
    if (!invoice || invoice.status !== "draft") throw new Error("الفاتورة غير موجودة أو لم تعد مسودة");
    const lines = await tx.select().from(clientInvoiceLines).where(eq(clientInvoiceLines.invoiceId, invoice.id)).orderBy(asc(clientInvoiceLines.lineNo));
    if (!lines.length) throw new Error("لا يمكن إصدار فاتورة دون بنود");
    const subtotal = lines.reduce((sum, line) => sum + toUnits(String(line.lineSubtotal)), 0n);
    const taxAmount = lines.reduce((sum, line) => sum + toUnits(String(line.taxAmount)), 0n);
    const total = lines.reduce((sum, line) => sum + toUnits(String(line.lineTotal)), 0n);
    if (subtotal !== toUnits(String(invoice.subtotal)) || taxAmount !== toUnits(String(invoice.taxAmount)) || total !== toUnits(String(invoice.totalAmount)) || subtotal + taxAmount !== total) {
      throw new Error("إجماليات الفاتورة لا تطابق بنودها؛ لا يمكن إصدارها");
    }
    const mappings = await tx.select({ type: clientAccountingAccountMappings.mappingType, accountId: clientAccountingAccountMappings.accountId })
      .from(clientAccountingAccountMappings).where(eq(clientAccountingAccountMappings.clientId, invoice.clientId));
    const mapping = new Map(mappings.map((item) => [item.type, item.accountId]));
    const receivableId = mapping.get("receivable");
    const revenueId = mapping.get("sales_revenue");
    const taxId = mapping.get("output_tax");
    if (!receivableId || !revenueId || (taxAmount > 0n && !taxId)) {
      throw new Error("يجب إعداد ربط حساب الذمم المدينة والإيرادات وضريبة المخرجات قبل إصدار الفاتورة");
    }
    const journalAccountIds = [receivableId, revenueId, ...(taxAmount > 0n && taxId ? [taxId] : [])];
    const accounts = await tx.select({ id: clientChartAccounts.id, type: clientChartAccounts.accountType, active: clientChartAccounts.isActive, postable: clientChartAccounts.isPostable })
      .from(clientChartAccounts).where(and(eq(clientChartAccounts.clientId, invoice.clientId), inArray(clientChartAccounts.id, journalAccountIds)));
    const accountMap = new Map(accounts.map((account) => [account.id, account]));
    if (accounts.length !== journalAccountIds.length ||
        !accountMap.get(receivableId)?.active || !accountMap.get(receivableId)?.postable || accountMap.get(receivableId)?.type !== "asset" ||
        !accountMap.get(revenueId)?.active || !accountMap.get(revenueId)?.postable || accountMap.get(revenueId)?.type !== "revenue" ||
        (taxAmount > 0n && (!taxId || !accountMap.get(taxId)?.active || !accountMap.get(taxId)?.postable || accountMap.get(taxId)?.type !== "liability"))) {
      throw new Error("ربط الحسابات غير صالح أو توجد حسابات غير نشطة");
    }
    const [year] = await tx.select().from(clientFiscalYears).where(and(
      eq(clientFiscalYears.clientId, invoice.clientId), eq(clientFiscalYears.status, "open"),
      lte(clientFiscalYears.startDate, invoice.issueDate), gte(clientFiscalYears.endDate, invoice.issueDate),
    )).limit(1).for("update");
    if (!year) throw new Error("لا توجد سنة مالية مفتوحة تغطي تاريخ الفاتورة");
    const entryId = randomUUID();
    const entryNo = `${year.code}-${String(year.nextEntryNumber).padStart(6, "0")}`;
    await tx.update(clientFiscalYears).set({ nextEntryNumber: year.nextEntryNumber + 1, updatedAt: new Date() }).where(eq(clientFiscalYears.id, year.id));
    await tx.insert(clientJournalEntries).values({
      id: entryId, clientId: invoice.clientId, fiscalYearId: year.id, entryNo,
      entryDate: invoice.issueDate, description: `إثبات فاتورة العميل ${invoice.invoiceNo}`,
      currencyCode: invoice.currencyCode, status: "draft", sourceType: "client_invoice", sourceId: invoice.id,
      createdBy: session.userId,
    });
    const journalLines = [
      { accountId: receivableId, debit: fromUnits(total), credit: "0", description: "إثبات الذمم المدينة" },
      { accountId: revenueId, debit: "0", credit: fromUnits(subtotal), description: "إثبات إيرادات الخدمات" },
      ...(taxAmount > 0n && taxId ? [{ accountId: taxId, debit: "0", credit: fromUnits(taxAmount), description: "ضريبة مخرجات مستحقة" }] : []),
    ];
    await tx.insert(clientJournalLines).values(journalLines.map((line, index) => ({
      entryId, clientId: invoice.clientId, accountId: line.accountId, lineNo: index + 1,
      description: line.description, debit: line.debit, credit: line.credit,
    })));
    await tx.update(clientJournalEntries).set({ status: "posted", postedBy: session.userId, postedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(clientJournalEntries.id, entryId), eq(clientJournalEntries.status, "draft")));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: invoice.clientId,
      entityType: "client_journal_entry", entityId: entryId, action: "invoice_issue_posting",
      after: { entryNo, invoiceId: invoice.id, currencyCode: invoice.currencyCode, status: "posted" },
    });
    await tx.update(clientInvoices).set({
      status: "issued", clientVisible: true, approvedBy: session.userId,
      issuedAt: new Date(), updatedAt: new Date(),
    }).where(and(eq(clientInvoices.id, invoice.id), eq(clientInvoices.status, "draft")));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: invoice.clientId,
      entityType: "client_invoice", entityId: invoice.id, action: "issue",
      before: { status: "draft", clientVisible: false },
      after: { status: "issued", clientVisible: true, invoiceNo: invoice.invoiceNo },
    });
  });
  revalidatePath("/billing/invoices"); revalidatePath("/portal/invoices"); revalidatePath("/accounting/journals");
  redirect(`/billing/invoices/${parsed.data.invoiceId}?issued=1`);
}

export async function recordInvoicePayment(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "billing.payments.record");
  requirePermission(session, "acc.entries.post");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    invoiceId: uuid, paymentDate: isoDate,
    amount: z.string().trim().regex(/^\d{1,16}(?:\.\d{1,4})?$/),
    method: z.enum(["cash","bank_transfer","card","cheque","other"]),
    reference: z.string().trim().max(180).optional(),
  }).safeParse({
    invoiceId: field(form, "invoiceId"), paymentDate: field(form, "paymentDate"),
    amount: field(form, "amount"), method: field(form, "method"),
    reference: field(form, "reference") || undefined,
  });
  if (!parsed.success) redirect("/billing/invoices?error=payment-validation");
  const amount = toUnits(parsed.data.amount);
  if (amount <= 0n) redirect("/billing/invoices?error=payment-validation");
  const paymentId = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [invoice] = await tx.select().from(clientInvoices).where(eq(clientInvoices.id, parsed.data.invoiceId)).limit(1).for("update");
    if (!invoice || !["issued","partially_paid"].includes(invoice.status)) throw new Error("لا يمكن تسجيل دفعة على هذه الفاتورة");
    if (parsed.data.paymentDate < invoice.issueDate) throw new Error("تاريخ الدفع لا يمكن أن يسبق تاريخ إصدار الفاتورة");
    const payments = await tx.select({ amount: clientInvoicePayments.amount }).from(clientInvoicePayments)
      .where(and(eq(clientInvoicePayments.invoiceId, invoice.id), eq(clientInvoicePayments.status, "confirmed")));
    const paid = payments.reduce((sum, row) => sum + toUnits(String(row.amount)), 0n);
    const outstanding = toUnits(String(invoice.totalAmount)) - paid;
    if (amount > outstanding) throw new Error("قيمة الدفعة أكبر من الرصيد المستحق");
    const mappings = await tx.select({ type: clientAccountingAccountMappings.mappingType, accountId: clientAccountingAccountMappings.accountId })
      .from(clientAccountingAccountMappings).where(eq(clientAccountingAccountMappings.clientId, invoice.clientId));
    const mapping = new Map(mappings.map((item) => [item.type, item.accountId]));
    const receivableId = mapping.get("receivable");
    const paymentAccountId = mapping.get(`payment_${parsed.data.method}`);
    if (!receivableId || !paymentAccountId || receivableId === paymentAccountId) {
      throw new Error("يجب إعداد حساب الذمم المدينة وحساب وسيلة التحصيل المختارة قبل تسجيل الدفعة");
    }
    const accounts = await tx.select({ id: clientChartAccounts.id, type: clientChartAccounts.accountType, active: clientChartAccounts.isActive, postable: clientChartAccounts.isPostable })
      .from(clientChartAccounts).where(and(eq(clientChartAccounts.clientId, invoice.clientId), inArray(clientChartAccounts.id, [receivableId, paymentAccountId])));
    const accountMap = new Map(accounts.map((account) => [account.id, account]));
    if (accounts.length !== 2 ||
        !accountMap.get(receivableId)?.active || !accountMap.get(receivableId)?.postable || accountMap.get(receivableId)?.type !== "asset" ||
        !accountMap.get(paymentAccountId)?.active || !accountMap.get(paymentAccountId)?.postable || accountMap.get(paymentAccountId)?.type !== "asset") {
      throw new Error("حسابات التحصيل غير صالحة أو غير نشطة");
    }
    const [year] = await tx.select().from(clientFiscalYears).where(and(
      eq(clientFiscalYears.clientId, invoice.clientId), eq(clientFiscalYears.status, "open"),
      lte(clientFiscalYears.startDate, parsed.data.paymentDate), gte(clientFiscalYears.endDate, parsed.data.paymentDate),
    )).limit(1).for("update");
    if (!year) throw new Error("لا توجد سنة مالية مفتوحة تغطي تاريخ الدفعة");
    await tx.insert(clientInvoicePayments).values({
      id: paymentId, invoiceId: invoice.id, clientId: invoice.clientId,
      paymentDate: parsed.data.paymentDate, amount: parsed.data.amount,
      currencyCode: invoice.currencyCode, method: parsed.data.method,
      reference: parsed.data.reference ?? null, status: "confirmed", recordedBy: session.userId,
    });
    const entryId = randomUUID();
    const entryNo = `${year.code}-${String(year.nextEntryNumber).padStart(6, "0")}`;
    await tx.update(clientFiscalYears).set({ nextEntryNumber: year.nextEntryNumber + 1, updatedAt: new Date() }).where(eq(clientFiscalYears.id, year.id));
    await tx.insert(clientJournalEntries).values({
      id: entryId, clientId: invoice.clientId, fiscalYearId: year.id, entryNo,
      entryDate: parsed.data.paymentDate, description: `إثبات تحصيل فاتورة ${invoice.invoiceNo}`,
      currencyCode: invoice.currencyCode, status: "draft", sourceType: "client_invoice_payment", sourceId: paymentId,
      createdBy: session.userId,
    });
    await tx.insert(clientJournalLines).values([
      { entryId, clientId: invoice.clientId, accountId: paymentAccountId, lineNo: 1, description: "إثبات النقدية أو التحويل المحصل", debit: fromUnits(amount), credit: "0" },
      { entryId, clientId: invoice.clientId, accountId: receivableId, lineNo: 2, description: "تخفيض الذمم المدينة", debit: "0", credit: fromUnits(amount) },
    ]);
    await tx.update(clientJournalEntries).set({ status: "posted", postedBy: session.userId, postedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(clientJournalEntries.id, entryId), eq(clientJournalEntries.status, "draft")));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: invoice.clientId,
      entityType: "client_journal_entry", entityId: entryId, action: "invoice_payment_posting",
      after: { entryNo, invoiceId: invoice.id, paymentId, currencyCode: invoice.currencyCode, status: "posted" },
    });
    const nextStatus = amount === outstanding ? "paid" : "partially_paid";
    await tx.update(clientInvoices).set({ status: nextStatus, updatedAt: new Date() }).where(eq(clientInvoices.id, invoice.id));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: invoice.clientId,
      entityType: "client_invoice_payment", entityId: paymentId, action: "record",
      after: { invoiceId: invoice.id, amount: parsed.data.amount, currencyCode: invoice.currencyCode, method: parsed.data.method, reference: parsed.data.reference ?? null, status: "confirmed", invoiceStatus: nextStatus },
    });
  });
  revalidatePath("/billing/invoices"); revalidatePath("/portal/invoices"); revalidatePath("/accounting/journals");
  redirect(`/billing/invoices/${parsed.data.invoiceId}?payment=1`);
}
