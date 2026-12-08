"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { auditLogs, clients, clientInvoices, clientInvoiceLines, clientInvoicePayments, clientAccountingAccountMappings, clientFiscalYears, clientChartAccounts, clientJournalEntries, clientJournalLines, clientCreditNotes } from "@platform/db/schema";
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

export async function createCreditNoteDraft(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "billing.invoices.approve");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    invoiceId: uuid, creditNo: z.string().trim().min(2).max(80), issueDate: isoDate,
    subtotal: z.string().trim().regex(/^\\d{1,16}(?:\\.\\d{1,4})?$/),
    taxAmount: z.string().trim().regex(/^\\d{1,16}(?:\\.\\d{1,4})?$/),
    reason: z.string().trim().min(5).max(2000),
  }).safeParse({
    invoiceId: field(form, "invoiceId"), creditNo: field(form, "creditNo"), issueDate: field(form, "issueDate"),
    subtotal: field(form, "subtotal"), taxAmount: field(form, "taxAmount") || "0", reason: field(form, "reason"),
  });
  if (!parsed.success) redirect("/billing/invoices?error=credit-validation");
  const subtotal = toUnits(parsed.data.subtotal), taxAmount = toUnits(parsed.data.taxAmount), total = subtotal + taxAmount;
  if (subtotal <= 0n || taxAmount < 0n || total <= 0n) redirect("/billing/invoices?error=credit-validation");
  const id = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [invoice] = await tx.select().from(clientInvoices).where(eq(clientInvoices.id, parsed.data.invoiceId)).limit(1).for("update");
    if (!invoice || !["issued","partially_paid","partially_credited","overdue"].includes(invoice.status)) throw new Error("لا يمكن إنشاء إشعار دائن لهذه الفاتورة");
    if (parsed.data.issueDate < invoice.issueDate) throw new Error("تاريخ الإشعار الدائن لا يمكن أن يسبق الفاتورة");
    const credits = await tx.select({ subtotal: clientCreditNotes.subtotal, taxAmount: clientCreditNotes.taxAmount, totalAmount: clientCreditNotes.totalAmount })
      .from(clientCreditNotes).where(and(eq(clientCreditNotes.invoiceId, invoice.id), eq(clientCreditNotes.status, "issued")));
    const creditedSubtotal = credits.reduce((sum,row)=>sum+toUnits(String(row.subtotal)),0n);
    const creditedTax = credits.reduce((sum,row)=>sum+toUnits(String(row.taxAmount)),0n);
    const creditedTotal = credits.reduce((sum,row)=>sum+toUnits(String(row.totalAmount)),0n);
    const payments = await tx.select({amount:clientInvoicePayments.amount}).from(clientInvoicePayments)
      .where(and(eq(clientInvoicePayments.invoiceId,invoice.id),eq(clientInvoicePayments.status,"confirmed")));
    const paid = payments.reduce((sum,row)=>sum+toUnits(String(row.amount)),0n);
    const outstanding = toUnits(String(invoice.totalAmount))-paid-creditedTotal;
    if(subtotal>toUnits(String(invoice.subtotal))-creditedSubtotal || taxAmount>toUnits(String(invoice.taxAmount))-creditedTax || total>outstanding) {
      throw new Error("قيمة الإشعار الدائن تتجاوز الجزء غير المسدد أو الرصيد المتبقي من الفاتورة");
    }
    await tx.insert(clientCreditNotes).values({
      id,invoiceId:invoice.id,clientId:invoice.clientId,creditNo:parsed.data.creditNo,issueDate:parsed.data.issueDate,
      reason:parsed.data.reason,subtotal:fromUnits(subtotal),taxAmount:fromUnits(taxAmount),totalAmount:fromUnits(total),
      status:"draft",clientVisible:false,createdBy:session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:invoice.clientId,entityType:"client_credit_note",
      entityId:id,action:"create",after:{invoiceId:invoice.id,creditNo:parsed.data.creditNo,subtotal:fromUnits(subtotal),taxAmount:fromUnits(taxAmount),totalAmount:fromUnits(total),status:"draft"},
    });
  });
  revalidatePath("/billing/invoices");
  redirect("/billing/invoices/" + parsed.data.invoiceId + "?creditDraft=1");
}

export async function issueCreditNote(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "billing.invoices.approve");
  requirePermission(session, "acc.entries.post");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({ creditNoteId: uuid }).safeParse({ creditNoteId: field(form, "creditNoteId") });
  if (!parsed.success) redirect("/billing/invoices?error=credit-validation");
  let redirectInvoiceId = "";
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [note] = await tx.select().from(clientCreditNotes).where(eq(clientCreditNotes.id, parsed.data.creditNoteId)).limit(1).for("update");
    if (!note || note.status !== "draft") throw new Error("الإشعار الدائن غير موجود أو سبق إصداره");
    redirectInvoiceId = note.invoiceId;
    const [invoice] = await tx.select().from(clientInvoices).where(eq(clientInvoices.id, note.invoiceId)).limit(1).for("update");
    if (!invoice || !["issued","partially_paid","partially_credited","overdue"].includes(invoice.status)) throw new Error("الفاتورة لم تعد قابلة للإشعار الدائن");
    if (note.issueDate < invoice.issueDate) throw new Error("تاريخ الإشعار الدائن غير صالح");
    const credits = await tx.select({subtotal:clientCreditNotes.subtotal,taxAmount:clientCreditNotes.taxAmount,totalAmount:clientCreditNotes.totalAmount})
      .from(clientCreditNotes).where(and(eq(clientCreditNotes.invoiceId,invoice.id),eq(clientCreditNotes.status,"issued")));
    const creditedSubtotal=credits.reduce((sum,row)=>sum+toUnits(String(row.subtotal)),0n);
    const creditedTax=credits.reduce((sum,row)=>sum+toUnits(String(row.taxAmount)),0n);
    const creditedTotal=credits.reduce((sum,row)=>sum+toUnits(String(row.totalAmount)),0n);
    const payments=await tx.select({amount:clientInvoicePayments.amount}).from(clientInvoicePayments)
      .where(and(eq(clientInvoicePayments.invoiceId,invoice.id),eq(clientInvoicePayments.status,"confirmed")));
    const paid=payments.reduce((sum,row)=>sum+toUnits(String(row.amount)),0n);
    const subtotal=toUnits(String(note.subtotal)),taxAmount=toUnits(String(note.taxAmount)),total=toUnits(String(note.totalAmount));
    const outstanding=toUnits(String(invoice.totalAmount))-paid-creditedTotal;
    if(subtotal>toUnits(String(invoice.subtotal))-creditedSubtotal||taxAmount>toUnits(String(invoice.taxAmount))-creditedTax||total>outstanding) {
      throw new Error("تجاوز الإشعار الدائن الرصيد القابل للخصم من الفاتورة");
    }
    const mappings=await tx.select({type:clientAccountingAccountMappings.mappingType,accountId:clientAccountingAccountMappings.accountId})
      .from(clientAccountingAccountMappings).where(eq(clientAccountingAccountMappings.clientId,invoice.clientId));
    const mapping=new Map(mappings.map(row=>[row.type,row.accountId]));
    const receivableId=mapping.get("receivable"),revenueId=mapping.get("sales_revenue"),taxId=mapping.get("output_tax");
    if(!receivableId||!revenueId||(taxAmount>0n&&!taxId)) throw new Error("يجب إعداد حساب الذمم والإيرادات وضريبة المخرجات قبل إصدار الإشعار الدائن");
    const accountIds=[...new Set([receivableId,revenueId,...(taxAmount>0n&&taxId?[taxId]:[])])];
    const accounts=await tx.select({id:clientChartAccounts.id,type:clientChartAccounts.accountType,active:clientChartAccounts.isActive,postable:clientChartAccounts.isPostable})
      .from(clientChartAccounts).where(and(eq(clientChartAccounts.clientId,invoice.clientId),inArray(clientChartAccounts.id,accountIds)));
    const accountMap=new Map(accounts.map(row=>[row.id,row]));
    if(accounts.length!==accountIds.length||
      !accountMap.get(receivableId)?.active||!accountMap.get(receivableId)?.postable||accountMap.get(receivableId)?.type!=="asset"||
      !accountMap.get(revenueId)?.active||!accountMap.get(revenueId)?.postable||accountMap.get(revenueId)?.type!=="revenue"||
      (taxAmount>0n&&(!taxId||!accountMap.get(taxId)?.active||!accountMap.get(taxId)?.postable||accountMap.get(taxId)?.type!=="liability"))) {
      throw new Error("حسابات الإشعار الدائن غير صالحة أو غير نشطة");
    }
    const [year]=await tx.select().from(clientFiscalYears).where(and(
      eq(clientFiscalYears.clientId,invoice.clientId),eq(clientFiscalYears.status,"open"),
      lte(clientFiscalYears.startDate,note.issueDate),gte(clientFiscalYears.endDate,note.issueDate),
    )).limit(1).for("update");
    if(!year) throw new Error("لا توجد سنة مالية مفتوحة تغطي تاريخ الإشعار الدائن");
    const entryId=randomUUID(),entryNo=year.code+"-"+String(year.nextEntryNumber).padStart(6,"0");
    await tx.update(clientFiscalYears).set({nextEntryNumber:year.nextEntryNumber+1,updatedAt:new Date()}).where(eq(clientFiscalYears.id,year.id));
    await tx.insert(clientJournalEntries).values({
      id:entryId,clientId:invoice.clientId,fiscalYearId:year.id,entryNo,entryDate:note.issueDate,
      description:"إشعار دائن للفاتورة "+invoice.invoiceNo+" — "+note.creditNo,
      currencyCode:invoice.currencyCode,status:"draft",sourceType:"client_credit_note",sourceId:note.id,createdBy:session.userId,
    });
    const lines=[
      {accountId:revenueId,debit:fromUnits(subtotal),credit:"0",description:"تخفيض إيرادات الفاتورة"},
      ...(taxAmount>0n&&taxId?[{accountId:taxId,debit:fromUnits(taxAmount),credit:"0",description:"عكس ضريبة المخرجات"}]:[]),
      {accountId:receivableId,debit:"0",credit:fromUnits(total),description:"تخفيض ذمم العميل"},
    ];
    await tx.insert(clientJournalLines).values(lines.map((line,index)=>({entryId,clientId:invoice.clientId,accountId:line.accountId,lineNo:index+1,description:line.description,debit:line.debit,credit:line.credit})));
    await tx.update(clientJournalEntries).set({status:"posted",postedBy:session.userId,postedAt:new Date(),updatedAt:new Date()}).where(eq(clientJournalEntries.id,entryId));
    await tx.update(clientCreditNotes).set({status:"issued",clientVisible:true,issuedBy:session.userId,issuedAt:new Date(),updatedAt:new Date()}).where(eq(clientCreditNotes.id,note.id));
    const newCredited=creditedTotal+total;
    const remaining=toUnits(String(invoice.totalAmount))-paid-newCredited;
    const nextStatus=remaining===0n?(paid>0n?"settled":"credited"):(newCredited>0n?"partially_credited":paid>0n?"partially_paid":"issued");
    await tx.update(clientInvoices).set({status:nextStatus,updatedAt:new Date()}).where(eq(clientInvoices.id,invoice.id));
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:invoice.clientId,entityType:"client_journal_entry",entityId:entryId,
      action:"credit_note_posting",after:{entryNo,invoiceId:invoice.id,creditNoteId:note.id,totalAmount:fromUnits(total),status:"posted"},
    });
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:invoice.clientId,entityType:"client_credit_note",entityId:note.id,
      action:"issue",before:{status:"draft",clientVisible:false},after:{status:"issued",clientVisible:true,invoiceStatus:nextStatus},
    });
  });
  revalidatePath("/billing/invoices"); revalidatePath("/portal/invoices"); revalidatePath("/accounting/journals");
  redirect("/billing/invoices/" + redirectInvoiceId + "?creditIssued=1");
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
    if (!invoice || !["issued","partially_paid","partially_credited","overdue"].includes(invoice.status)) throw new Error("لا يمكن تسجيل دفعة على هذه الفاتورة");
    if (parsed.data.paymentDate < invoice.issueDate) throw new Error("تاريخ الدفع لا يمكن أن يسبق تاريخ إصدار الفاتورة");
    const payments = await tx.select({ amount: clientInvoicePayments.amount }).from(clientInvoicePayments)
      .where(and(eq(clientInvoicePayments.invoiceId, invoice.id), eq(clientInvoicePayments.status, "confirmed")));
    const paid = payments.reduce((sum, row) => sum + toUnits(String(row.amount)), 0n);
    const creditRows = await tx.select({ subtotal: clientCreditNotes.subtotal, taxAmount: clientCreditNotes.taxAmount, totalAmount: clientCreditNotes.totalAmount })
      .from(clientCreditNotes).where(and(eq(clientCreditNotes.invoiceId, invoice.id), eq(clientCreditNotes.status, "issued")));
    const credited = creditRows.reduce((sum, row) => sum + toUnits(String(row.totalAmount)), 0n);
    const outstanding = toUnits(String(invoice.totalAmount)) - paid - credited;
    if (amount > outstanding) throw new Error("قيمة الدفعة أكبر من الرصيد المستحق بعد الإشعارات الدائنة");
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
    const remainingAfterPayment = outstanding - amount;
    const nextStatus = remainingAfterPayment === 0n ? (credited > 0n ? "settled" : "paid") : (credited > 0n ? "partially_credited" : "partially_paid");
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
