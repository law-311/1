"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import {
  auditLogs, clientAccountingParties, clientAccountingAccountMappings, clientChartAccounts,
  clientFiscalYears, clientInventoryItems, clientInventoryMovements, clientJournalEntries,
  clientJournalLines, clientPurchaseInvoices, clientPurchaseInvoiceLines, clientPurchaseInvoicePayments,
  clientPurchaseReturns, clientPurchaseReturnLines,
} from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

const uuid=z.string().uuid();
const field=(form:FormData,key:string)=>{const value=form.get(key);return typeof value==="string"?value.trim():"";};
const toUnits=(value:string)=>{const [whole,fraction=""]=value.split(".");return BigInt(whole||"0")*10000n+BigInt(fraction.padEnd(4,"0").slice(0,4));};
const fromUnits=(value:bigint)=>`${value/10000n}.${String(value%10000n).padStart(4,"0")}`;
const isoDate=z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/).refine(value=>{const d=new Date(value+"T00:00:00.000Z");return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===value;});

export async function createPurchaseDraft(form:FormData){
  const session=await getInternalSession();
  if(!session) redirect("/login");
  requirePermission(session,"acc.purchases.manage");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const itemIds=form.getAll("itemId"), quantities=form.getAll("quantity"), costs=form.getAll("unitCost"), rates=form.getAll("taxRate");
  const parsed=z.object({
    clientId:uuid,supplierId:uuid,invoiceNo:z.string().trim().min(2).max(80),
    supplierInvoiceNo:z.string().trim().max(120).optional(),
    invoiceDate:isoDate,dueDate:isoDate.optional(),currencyCode:z.string().regex(/^[A-Z]{3}$/),
    notes:z.string().trim().max(3000).optional(),
    lines:z.array(z.object({itemId:uuid,quantity:z.string().regex(/^\\d{1,12}(?:\\.\\d{1,4})?$/),unitCost:z.string().regex(/^\\d{1,16}(?:\\.\\d{1,4})?$/),taxRate:z.string().regex(/^\\d{1,3}(?:\\.\\d{1,4})?$/)})).min(1).max(40),
  }).safeParse({
    clientId:field(form,"clientId"),supplierId:field(form,"supplierId"),invoiceNo:field(form,"invoiceNo"),
    supplierInvoiceNo:field(form,"supplierInvoiceNo")||undefined,invoiceDate:field(form,"invoiceDate"),
    dueDate:field(form,"dueDate")||undefined,currencyCode:field(form,"currencyCode").toUpperCase(),
    notes:field(form,"notes")||undefined,
    lines:itemIds.map((itemId,index)=>({itemId:typeof itemId==="string"?itemId:"",quantity:typeof quantities[index]==="string"?quantities[index]:"",unitCost:typeof costs[index]==="string"?costs[index]:"",taxRate:typeof rates[index]==="string"&&rates[index]?rates[index]:"0"}))
      .filter(line=>line.itemId||line.quantity||line.unitCost),
  });
  if(!parsed.success || (parsed.data.dueDate&&parsed.data.invoiceDate>parsed.data.dueDate)) redirect("/accounting/purchases?error=validation");
  const data=parsed.data;
  const lines=data.lines.map(line=>{
    const quantity=toUnits(line.quantity),unitCost=toUnits(line.unitCost),taxRate=toUnits(line.taxRate);
    if(quantity<=0n||taxRate>1000000n) throw new Error("كمية أو نسبة ضريبة غير صالحة");
    const subtotal=(quantity*unitCost+5000n)/10000n;
    const tax=(subtotal*taxRate+500000n)/1000000n;
    return {...line,subtotal,tax,total:subtotal+tax};
  });
  const subtotal=lines.reduce((sum,line)=>sum+line.subtotal,0n);
  const taxAmount=lines.reduce((sum,line)=>sum+line.tax,0n);
  const total=subtotal+taxAmount;
  if(subtotal<=0n) redirect("/accounting/purchases?error=validation");
  const invoiceId=randomUUID();
  await withTenantScope(db,{userType:"internal"},async(tx)=>{
    const [supplier]=await tx.select().from(clientAccountingParties).where(and(
      eq(clientAccountingParties.id,data.supplierId),eq(clientAccountingParties.clientId,data.clientId),eq(clientAccountingParties.status,"active"),
    )).limit(1);
    if(!supplier||!["supplier","both"].includes(supplier.partyType)) throw new Error("المورد غير نشط أو لا يتبع العميل");
    const ids=[...new Set(lines.map(line=>line.itemId))];
    const items=await tx.select().from(clientInventoryItems).where(and(eq(clientInventoryItems.clientId,data.clientId),inArray(clientInventoryItems.id,ids)));
    if(items.length!==ids.length||items.some(item=>!item.isActive||item.currencyCode!==data.currencyCode)) throw new Error("يجب اختيار أصناف نشطة من العميل نفسه وبعملة فاتورة الشراء");
    await tx.insert(clientPurchaseInvoices).values({
      id:invoiceId,clientId:data.clientId,supplierId:data.supplierId,invoiceNo:data.invoiceNo,
      supplierInvoiceNo:data.supplierInvoiceNo??null,invoiceDate:data.invoiceDate,dueDate:data.dueDate??null,
      currencyCode:data.currencyCode,subtotal:fromUnits(subtotal),taxAmount:fromUnits(taxAmount),totalAmount:fromUnits(total),
      status:"draft",notes:data.notes??null,createdBy:session.userId,
    });
    await tx.insert(clientPurchaseInvoiceLines).values(lines.map((line,index)=>({
      invoiceId,clientId:data.clientId,itemId:line.itemId,lineNo:index+1,
      description:items.find(item=>item.id===line.itemId)?.name||"صنف مخزون",
      quantity:line.quantity,unitCost:line.unitCost,taxRate:line.taxRate,
      lineSubtotal:fromUnits(line.subtotal),taxAmount:fromUnits(line.tax),lineTotal:fromUnits(line.total),
    })));
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:data.clientId,entityType:"client_purchase_invoice",
      entityId:invoiceId,action:"create",after:{invoiceNo:data.invoiceNo,supplierId:data.supplierId,currencyCode:data.currencyCode,
        subtotal:fromUnits(subtotal),taxAmount:fromUnits(taxAmount),totalAmount:fromUnits(total),lineCount:lines.length,status:"draft"},
    });
  });
  revalidatePath("/accounting/purchases");
  redirect("/accounting/purchases?created=1");
}

export async function postPurchaseInvoice(form:FormData){
  const session=await getInternalSession();
  if(!session) redirect("/login");
  requirePermission(session,"acc.purchases.manage");
  requirePermission(session,"acc.inventory.manage");
  requirePermission(session,"acc.entries.post");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed=z.object({invoiceId:uuid}).safeParse({invoiceId:field(form,"invoiceId")});
  if(!parsed.success) redirect("/accounting/purchases?error=validation");
  await withTenantScope(db,{userType:"internal"},async(tx)=>{
    const [invoice]=await tx.select().from(clientPurchaseInvoices).where(eq(clientPurchaseInvoices.id,parsed.data.invoiceId)).limit(1).for("update");
    if(!invoice||invoice.status!=="draft") throw new Error("فاتورة المشتريات غير موجودة أو سبق ترحيلها");
    const lines=await tx.select().from(clientPurchaseInvoiceLines).where(eq(clientPurchaseInvoiceLines.invoiceId,invoice.id)).orderBy(asc(clientPurchaseInvoiceLines.lineNo));
    if(!lines.length) throw new Error("لا يمكن ترحيل فاتورة مشتريات بلا بنود");
    for(const line of lines){
      const quantity=toUnits(String(line.quantity)),unitCost=toUnits(String(line.unitCost)),taxRate=toUnits(String(line.taxRate));
      const expectedSubtotal=(quantity*unitCost+5000n)/10000n;
      const expectedTax=(expectedSubtotal*taxRate+500000n)/1000000n;
      if(expectedSubtotal!==toUnits(String(line.lineSubtotal))||expectedTax!==toUnits(String(line.taxAmount))||
        expectedSubtotal+expectedTax!==toUnits(String(line.lineTotal))) throw new Error("قيمة أحد بنود فاتورة الشراء لا تطابق الكمية والتكلفة والضريبة");
    }
    const subtotal=lines.reduce((sum,line)=>sum+toUnits(String(line.lineSubtotal)),0n);
    const taxAmount=lines.reduce((sum,line)=>sum+toUnits(String(line.taxAmount)),0n);
    const total=lines.reduce((sum,line)=>sum+toUnits(String(line.lineTotal)),0n);
    if(subtotal!==toUnits(String(invoice.subtotal))||taxAmount!==toUnits(String(invoice.taxAmount))||total!==toUnits(String(invoice.totalAmount))||subtotal+taxAmount!==total) throw new Error("إجماليات فاتورة المشتريات لا تطابق البنود");
    const itemIds=[...new Set(lines.map(line=>line.itemId))];
    const items=await tx.select().from(clientInventoryItems).where(and(eq(clientInventoryItems.clientId,invoice.clientId),inArray(clientInventoryItems.id,itemIds))).orderBy(asc(clientInventoryItems.sku)).for("update");
    if(items.length!==itemIds.length||items.some(item=>!item.isActive||item.currencyCode!==invoice.currencyCode)) throw new Error("أصناف الفاتورة غير متاحة أو بعملة مختلفة");
    const supplier=[...(await tx.select().from(clientAccountingParties).where(and(eq(clientAccountingParties.id,invoice.supplierId),eq(clientAccountingParties.clientId,invoice.clientId),eq(clientAccountingParties.status,"active"))).limit(1))][0];
    if(!supplier||!["supplier","both"].includes(supplier.partyType)) throw new Error("المورد غير نشط");
    const existingMovements=await tx.select({itemId:clientInventoryMovements.itemId,movementDate:clientInventoryMovements.movementDate})
      .from(clientInventoryMovements).where(and(eq(clientInventoryMovements.clientId,invoice.clientId),inArray(clientInventoryMovements.itemId,itemIds)));
    for(const itemId of itemIds){
      const latest=existingMovements.filter(m=>m.itemId===itemId).reduce((max,m)=>m.movementDate>max?m.movementDate:max,"0000-00-00");
      if(invoice.invoiceDate<latest) throw new Error("تاريخ فاتورة الشراء أقدم من آخر حركة مخزون؛ يلزم إدخالها بترتيب تاريخي");
    }
    const mappings=await tx.select({type:clientAccountingAccountMappings.mappingType,accountId:clientAccountingAccountMappings.accountId})
      .from(clientAccountingAccountMappings).where(eq(clientAccountingAccountMappings.clientId,invoice.clientId));
    const mapping=new Map(mappings.map(row=>[row.type,row.accountId]));
    const inventoryAccount=mapping.get("inventory_asset"),payableAccount=mapping.get("accounts_payable"),inputTaxAccount=mapping.get("input_tax");
    if(!inventoryAccount||!payableAccount||(taxAmount>0n&&!inputTaxAccount)) throw new Error("يجب إعداد حساب المخزون والموردين وضريبة المدخلات قبل ترحيل فاتورة الشراء");
    const selectedIds=[...new Set([inventoryAccount,payableAccount,...(taxAmount>0n&&inputTaxAccount?[inputTaxAccount]:[])])];
    const accountRows=await tx.select({id:clientChartAccounts.id,type:clientChartAccounts.accountType,active:clientChartAccounts.isActive,postable:clientChartAccounts.isPostable})
      .from(clientChartAccounts).where(and(eq(clientChartAccounts.clientId,invoice.clientId),inArray(clientChartAccounts.id,selectedIds)));
    const accountMap=new Map(accountRows.map(row=>[row.id,row]));
    if(accountRows.length!==selectedIds.length||
      !accountMap.get(inventoryAccount)?.active||!accountMap.get(inventoryAccount)?.postable||accountMap.get(inventoryAccount)?.type!=="asset"||
      !accountMap.get(payableAccount)?.active||!accountMap.get(payableAccount)?.postable||accountMap.get(payableAccount)?.type!=="liability"||
      (taxAmount>0n&&(!inputTaxAccount||!accountMap.get(inputTaxAccount)?.active||!accountMap.get(inputTaxAccount)?.postable||accountMap.get(inputTaxAccount)?.type!=="asset"))) throw new Error("حسابات المشتريات غير صالحة أو غير نشطة");
    const [year]=await tx.select().from(clientFiscalYears).where(and(
      eq(clientFiscalYears.clientId,invoice.clientId),eq(clientFiscalYears.status,"open"),
      lte(clientFiscalYears.startDate,invoice.invoiceDate),gte(clientFiscalYears.endDate,invoice.invoiceDate),
    )).limit(1).for("update");
    if(!year) throw new Error("لا توجد سنة مالية مفتوحة تغطي تاريخ فاتورة الشراء");
    for(const line of lines){
      const movementId=randomUUID();
      await tx.insert(clientInventoryMovements).values({
        id:movementId,clientId:invoice.clientId,itemId:line.itemId,movementType:"in",movementDate:invoice.invoiceDate,
        quantity:line.quantity,unitCost:line.unitCost,reference:invoice.invoiceNo,
        notes:"استلام أصناف فاتورة المورد "+(invoice.supplierInvoiceNo||invoice.invoiceNo),createdBy:session.userId,
      });
      await tx.insert(auditLogs).values({
        actorType:"internal",actorId:session.userId,clientId:invoice.clientId,entityType:"client_inventory_movement",
        entityId:movementId,action: "create",after:{purchaseInvoiceId:invoice.id,itemId:line.itemId,quantity:line.quantity,unitCost:line.unitCost},
      });
    }
    const entryId=randomUUID(),entryNo=`${year.code}-${String(year.nextEntryNumber).padStart(6,"0")}`;
    await tx.update(clientFiscalYears).set({nextEntryNumber:year.nextEntryNumber+1,updatedAt:new Date()}).where(eq(clientFiscalYears.id,year.id));
    await tx.insert(clientJournalEntries).values({
      id:entryId,clientId:invoice.clientId,fiscalYearId:year.id,entryNo,entryDate:invoice.invoiceDate,
      description:"فاتورة مشتريات مورد "+(invoice.supplierInvoiceNo||invoice.invoiceNo),
      currencyCode:invoice.currencyCode,status:"draft",sourceType:"client_purchase_invoice",sourceId:invoice.id,createdBy:session.userId,
    });
    const journalLines=[
      {accountId:inventoryAccount,debit:fromUnits(subtotal),credit:"0",description:"إثبات قيمة الأصناف الواردة"},
      ...(taxAmount>0n&&inputTaxAccount?[{accountId:inputTaxAccount,debit:fromUnits(taxAmount),credit:"0",description:"ضريبة مدخلات قابلة للخصم"}]:[]),
      {accountId:payableAccount,debit:"0",credit:fromUnits(total),description:"إثبات مستحقات المورد"},
    ];
    await tx.insert(clientJournalLines).values(journalLines.map((line,index)=>({
      entryId,clientId:invoice.clientId,accountId:line.accountId,lineNo:index+1,
      description:line.description,debit:line.debit,credit:line.credit,
    })));
    await tx.update(clientJournalEntries).set({status:"posted",postedBy:session.userId,postedAt:new Date(),updatedAt:new Date()}).where(eq(clientJournalEntries.id,entryId));
    await tx.update(clientPurchaseInvoices).set({status:"posted",postedBy:session.userId,postedAt:new Date(),updatedAt:new Date()})
      .where(and(eq(clientPurchaseInvoices.id,invoice.id),eq(clientPurchaseInvoices.status,"draft")));
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:invoice.clientId,entityType:"client_purchase_invoice",
      entityId:invoice.id,action: "approve",before:{status:"draft"},after:{status:"posted",entryNo,currencyCode:invoice.currencyCode,totalAmount:fromUnits(total)},
    });
  });
  revalidatePath("/accounting/purchases"); revalidatePath("/accounting/inventory");
  revalidatePath("/accounting/journals"); revalidatePath("/accounting/reports/general-ledger");
  revalidatePath("/accounting/reports/trial-balance"); revalidatePath("/accounting/reports/balance-sheet");
  redirect("/accounting/purchases?posted=1");
}


export async function recordPurchasePayment(form:FormData){
  const session=await getInternalSession();
  if(!session) redirect("/login");
  requirePermission(session,"acc.purchases.manage");
  requirePermission(session,"acc.entries.post");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed=z.object({
    invoiceId:uuid,paymentDate:isoDate,amount:z.string().regex(/^\\d{1,16}(?:\\.\\d{1,4})?$/),
    method:z.enum(["cash","bank_transfer","card","cheque","other"]),reference:z.string().trim().max(180).optional(),
  }).safeParse({
    invoiceId:field(form,"invoiceId"),paymentDate:field(form,"paymentDate"),amount:field(form,"amount"),
    method:field(form,"method"),reference:field(form,"reference")||undefined,
  });
  if(!parsed.success) redirect("/accounting/purchases?error=payment-validation");
  const amount=toUnits(parsed.data.amount);
  if(amount<=0n) redirect("/accounting/purchases?error=payment-validation");
  const paymentId=randomUUID();
  await withTenantScope(db,{userType:"internal"},async(tx)=>{
    const [invoice]=await tx.select().from(clientPurchaseInvoices).where(eq(clientPurchaseInvoices.id,parsed.data.invoiceId)).limit(1).for("update");
    if(!invoice||!["posted","partially_paid","partially_returned"].includes(invoice.status)) throw new Error("لا يمكن تسجيل دفعة على فاتورة مشتريات غير مرحلة أو مسددة أو مردودة بالكامل");
    if(parsed.data.paymentDate<invoice.invoiceDate) throw new Error("تاريخ السداد لا يمكن أن يسبق تاريخ فاتورة المورد");
    const payments=await tx.select({amount:clientPurchaseInvoicePayments.amount}).from(clientPurchaseInvoicePayments)
      .where(and(eq(clientPurchaseInvoicePayments.invoiceId,invoice.id),eq(clientPurchaseInvoicePayments.status,"confirmed")));
    const paid=payments.reduce((sum,row)=>sum+toUnits(String(row.amount)),0n);
    const postedReturns=await tx.select({totalAmount:clientPurchaseReturns.totalAmount}).from(clientPurchaseReturns)
      .where(and(eq(clientPurchaseReturns.invoiceId,invoice.id),eq(clientPurchaseReturns.status,"posted")));
    const returned=postedReturns.reduce((sum,row)=>sum+toUnits(String(row.totalAmount)),0n);
    const outstanding=toUnits(String(invoice.totalAmount))-paid-returned;
    if(amount>outstanding) throw new Error("قيمة السداد أكبر من مستحق المورد بعد المرتجعات");
    const mappingRows=await tx.select({type:clientAccountingAccountMappings.mappingType,accountId:clientAccountingAccountMappings.accountId})
      .from(clientAccountingAccountMappings).where(eq(clientAccountingAccountMappings.clientId,invoice.clientId));
    const mapping=new Map(mappingRows.map(row=>[row.type,row.accountId]));
    const payableAccount=mapping.get("accounts_payable");
    const paymentAccount=mapping.get("payment_"+parsed.data.method);
    if(!payableAccount||!paymentAccount||payableAccount===paymentAccount) throw new Error("يجب إعداد حساب الموردين وحساب وسيلة السداد المختارة");
    const accountIds=[payableAccount,paymentAccount];
    const accountRows=await tx.select({id:clientChartAccounts.id,type:clientChartAccounts.accountType,active:clientChartAccounts.isActive,postable:clientChartAccounts.isPostable})
      .from(clientChartAccounts).where(and(eq(clientChartAccounts.clientId,invoice.clientId),inArray(clientChartAccounts.id,accountIds)));
    const accountMap=new Map(accountRows.map(row=>[row.id,row]));
    if(accountRows.length!==2||
      !accountMap.get(payableAccount)?.active||!accountMap.get(payableAccount)?.postable||accountMap.get(payableAccount)?.type!=="liability"||
      !accountMap.get(paymentAccount)?.active||!accountMap.get(paymentAccount)?.postable||accountMap.get(paymentAccount)?.type!=="asset"){
      throw new Error("حسابات المورد أو وسيلة السداد غير صالحة");
    }
    const [year]=await tx.select().from(clientFiscalYears).where(and(
      eq(clientFiscalYears.clientId,invoice.clientId),eq(clientFiscalYears.status,"open"),
      lte(clientFiscalYears.startDate,parsed.data.paymentDate),gte(clientFiscalYears.endDate,parsed.data.paymentDate),
    )).limit(1).for("update");
    if(!year) throw new Error("لا توجد سنة مالية مفتوحة تغطي تاريخ السداد");
    await tx.insert(clientPurchaseInvoicePayments).values({
      id:paymentId,invoiceId:invoice.id,clientId:invoice.clientId,paymentDate:parsed.data.paymentDate,
      amount:fromUnits(amount),currencyCode:invoice.currencyCode,method:parsed.data.method,
      reference:parsed.data.reference??null,status:"confirmed",recordedBy:session.userId,
    });
    const entryId=randomUUID(),entryNo=`${year.code}-${String(year.nextEntryNumber).padStart(6,"0")}`;
    await tx.update(clientFiscalYears).set({nextEntryNumber:year.nextEntryNumber+1,updatedAt:new Date()}).where(eq(clientFiscalYears.id,year.id));
    await tx.insert(clientJournalEntries).values({
      id:entryId,clientId:invoice.clientId,fiscalYearId:year.id,entryNo,entryDate:parsed.data.paymentDate,
      description:"سداد فاتورة مورد "+invoice.invoiceNo,currencyCode:invoice.currencyCode,
      status:"draft",sourceType:"client_purchase_payment",sourceId:paymentId,createdBy:session.userId,
    });
    await tx.insert(clientJournalLines).values([
      {entryId,clientId:invoice.clientId,accountId:payableAccount,lineNo:1,description:"تخفيض مستحقات المورد",debit:fromUnits(amount),credit:"0"},
      {entryId,clientId:invoice.clientId,accountId:paymentAccount,lineNo:2,description:"إثبات السداد",debit:"0",credit:fromUnits(amount)},
    ]);
    await tx.update(clientJournalEntries).set({status:"posted",postedBy:session.userId,postedAt:new Date(),updatedAt:new Date()})
      .where(eq(clientJournalEntries.id,entryId));
    const remainingAfterPayment=outstanding-amount;\n    const nextStatus=remainingAfterPayment===0n?(returned>0n?"settled":"paid"):returned>0n?"partially_returned":paid+amount>0n?"partially_paid":"posted";
    await tx.update(clientPurchaseInvoices).set({status:nextStatus,updatedAt:new Date()})
      .where(eq(clientPurchaseInvoices.id,invoice.id));
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:invoice.clientId,entityType:"client_journal_entry",
      entityId:entryId,action: "create",after:{entryNo,purchaseInvoiceId:invoice.id,paymentId,currencyCode:invoice.currencyCode,amount:fromUnits(amount)},
    });
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:invoice.clientId,entityType:"client_purchase_invoice",
      entityId:invoice.id,action: "create",before:{status:invoice.status},after:{status:nextStatus,paid:fromUnits(paid+amount),returned:fromUnits(returned),outstanding:fromUnits(remainingAfterPayment)},
    });
  });
  revalidatePath("/accounting/purchases"); revalidatePath("/accounting/journals");
  revalidatePath("/accounting/reports/general-ledger"); revalidatePath("/accounting/reports/trial-balance");
  revalidatePath("/accounting/reports/balance-sheet");
  redirect("/accounting/purchases?payment=1");
}
