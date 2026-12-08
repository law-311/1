"use server";

import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import {
  auditLogs, clientAccountingReportSnapshots, clientChartAccounts, clientFiscalYears,
  clientJournalEntries, clientJournalLines, clientOpeningBalances,
} from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

const uuid=z.string().uuid();
const toUnits=(value:string|number)=>{const [whole,fraction=""]=String(value).split(".");return BigInt(whole||"0")*10000n+BigInt(fraction.padEnd(4,"0").slice(0,4));};
const fromUnits=(value:bigint)=>String(value/10000n)+"."+String(value%10000n).padStart(4,"0");
const titles={trial_balance:"ميزان المراجعة",income_statement:"قائمة الدخل",balance_sheet:"قائمة المركز المالي"} as const;

export async function publishAccountingReport(form:FormData){
  const session=await getInternalSession();
  if(!session) redirect("/login");
  requirePermission(session,"acc.reports.view");
  requirePermission(session,"portal.visibility.toggle");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed=z.object({
    clientId:uuid,fiscalYearId:uuid,
    reportType:z.enum(["trial_balance","income_statement","balance_sheet"]),
    currencyCode:z.string().regex(/^[A-Z]{3}$/),
  }).safeParse({
    clientId:String(form.get("clientId")||""),fiscalYearId:String(form.get("fiscalYearId")||""),
    reportType:String(form.get("reportType")||""),currencyCode:String(form.get("currencyCode")||"").toUpperCase(),
  });
  if(!parsed.success) redirect("/accounting/publications?error=validation");
  const data=parsed.data;
  const snapshotId=randomUUID();
  await withTenantScope(db,{userType:"internal"},async(tx)=>{
    const [year]=await tx.select().from(clientFiscalYears).where(and(
      eq(clientFiscalYears.id,data.fiscalYearId),eq(clientFiscalYears.clientId,data.clientId),
    )).limit(1);
    if(!year) throw new Error("السنة المالية غير موجودة لهذا العميل");
    const accounts=await tx.select({
      id:clientChartAccounts.id,code:clientChartAccounts.accountCode,name:clientChartAccounts.nameAr,
      type:clientChartAccounts.accountType,normal:clientChartAccounts.normalBalance,
    }).from(clientChartAccounts).where(and(eq(clientChartAccounts.clientId,data.clientId),eq(clientChartAccounts.isPostable,true)));
    const openings=await tx.select({
      accountId:clientOpeningBalances.accountId,debit:clientOpeningBalances.debit,credit:clientOpeningBalances.credit,
    }).from(clientOpeningBalances).where(and(
      eq(clientOpeningBalances.clientId,data.clientId),eq(clientOpeningBalances.fiscalYearId,year.id),
      eq(clientOpeningBalances.currencyCode,data.currencyCode),
    ));
    const movements=await tx.select({
      accountId:clientJournalLines.accountId,debit:clientJournalLines.debit,credit:clientJournalLines.credit,
    }).from(clientJournalLines).innerJoin(clientJournalEntries,eq(clientJournalLines.entryId,clientJournalEntries.id))
      .where(and(
        eq(clientJournalLines.clientId,data.clientId),eq(clientJournalEntries.clientId,data.clientId),
        eq(clientJournalEntries.fiscalYearId,year.id),eq(clientJournalEntries.currencyCode,data.currencyCode),
        eq(clientJournalEntries.status,"posted"),
      ));
    const totals=new Map<string,{openingDebit:bigint;openingCredit:bigint;movementDebit:bigint;movementCredit:bigint}>();
    const ensure=(id:string)=>{let row=totals.get(id);if(!row){row={openingDebit:0n,openingCredit:0n,movementDebit:0n,movementCredit:0n};totals.set(id,row);}return row;};
    for(const row of openings){const target=ensure(row.accountId);target.openingDebit+=toUnits(row.debit);target.openingCredit+=toUnits(row.credit);}
    for(const row of movements){const target=ensure(row.accountId);target.movementDebit+=toUnits(row.debit);target.movementCredit+=toUnits(row.credit);}
    const rows=accounts.map(account=>{
      const values=ensure(account.id);
      const net=values.openingDebit-values.openingCredit+values.movementDebit-values.movementCredit;
      return {
        accountId:account.id,accountCode:account.code,accountName:account.name,accountType:account.type,normalBalance:account.normal,
        openingDebit:values.openingDebit,openingCredit:values.openingCredit,
        debitMovement:values.movementDebit,creditMovement:values.movementCredit,
        debitBalance:net>0n?net:0n,creditBalance:net<0n?-net:0n,net,
      };
    }).filter(row=>row.openingDebit!==0n||row.openingCredit!==0n||row.debitMovement!==0n||row.creditMovement!==0n||data.reportType==="trial_balance");
    const sum=(items:typeof rows,selector:(row:typeof rows[number])=>bigint)=>items.reduce((total,row)=>total+selector(row),0n);
    let reportRows:unknown[]=[],reportTotals:Record<string,string>={};
    if(data.reportType==="trial_balance"){
      reportRows=rows.map(row=>({accountCode:row.accountCode,accountName:row.accountName,accountType:row.accountType,
        openingDebit:fromUnits(row.openingDebit),openingCredit:fromUnits(row.openingCredit),
        debitMovement:fromUnits(row.debitMovement),creditMovement:fromUnits(row.creditMovement),
        debitBalance:fromUnits(row.debitBalance),creditBalance:fromUnits(row.creditBalance)}));
      reportTotals={debit:fromUnits(sum(rows,row=>row.debitBalance)),credit:fromUnits(sum(rows,row=>row.creditBalance))};
    }else if(data.reportType==="income_statement"){
      const income=rows.filter(row=>["revenue","expense","cost"].includes(row.accountType));
      const revenue=sum(income.filter(row=>row.accountType==="revenue"),row=>row.net<0n?-row.net:0n);
      const expenses=sum(income.filter(row=>row.accountType!=="revenue"),row=>row.net>0n?row.net:0n);
      const netIncome=revenue-expenses;
      reportRows=income.map(row=>({accountCode:row.accountCode,accountName:row.accountName,category:row.accountType,
        amount:fromUnits(row.accountType==="revenue"?-row.net:row.net)}));
      reportTotals={revenue:fromUnits(revenue),expenses:fromUnits(expenses),netIncome:fromUnits(netIncome)};
    }else{
      const balanceRows=rows.filter(row=>["asset","liability","equity"].includes(row.accountType));
      const assets=sum(balanceRows.filter(row=>row.accountType==="asset"),row=>row.normalBalance==="credit"?-row.net:row.net);
      const liabilities=sum(balanceRows.filter(row=>row.accountType==="liability"),row=>row.normalBalance==="debit"?-row.net:row.net);
      const equity=sum(balanceRows.filter(row=>row.accountType==="equity"),row=>row.normalBalance==="debit"?-row.net:row.net);
      const incomeRows=rows.filter(row=>["revenue","expense","cost"].includes(row.accountType));
      const revenue=sum(incomeRows.filter(row=>row.accountType==="revenue"),row=>row.net<0n?-row.net:0n);
      const expenses=sum(incomeRows.filter(row=>row.accountType!=="revenue"),row=>row.net>0n?row.net:0n);
      const netIncome=revenue-expenses;
      reportRows=[
        ...balanceRows.map(row=>({accountCode:row.accountCode,accountName:row.accountName,category:row.accountType,
          balance:fromUnits(row.normalBalance==="credit"?-row.net:row.net)})),
        {accountCode:"—",accountName:"نتيجة الفترة الحالية",category:"current_period_result",balance:fromUnits(netIncome)},
      ];
      reportTotals={assets:fromUnits(assets),liabilities:fromUnits(liabilities),equity:fromUnits(equity),
        currentPeriodResult:fromUnits(netIncome),liabilitiesAndEquity:fromUnits(liabilities+equity+netIncome),
        difference:fromUnits(assets-liabilities-equity-netIncome)};
    }
    const payload={
      reportType:data.reportType,currencyCode:data.currencyCode,
      fiscalYear:{code:year.code,name:year.name,startDate:year.startDate,endDate:year.endDate},
      basis:"posted_journals_and_opening_balances",generatedAt:new Date().toISOString(),
      rows:reportRows,totals:reportTotals,
      note:"لقطة تقرير أعدها المكتب من الأرصدة الافتتاحية والقيود المرحلة فقط؛ لا تُعد اعتمادًا أو مراجعة تدقيقية مستقلة.",
    };
    await tx.update(clientAccountingReportSnapshots).set({status:"withdrawn"})
      .where(and(eq(clientAccountingReportSnapshots.clientId,data.clientId),eq(clientAccountingReportSnapshots.fiscalYearId,year.id),
        eq(clientAccountingReportSnapshots.reportType,data.reportType),eq(clientAccountingReportSnapshots.currencyCode,data.currencyCode),
        eq(clientAccountingReportSnapshots.status,"published")));
    await tx.insert(clientAccountingReportSnapshots).values({
      id:snapshotId,clientId:data.clientId,fiscalYearId:year.id,reportType:data.reportType,
      currencyCode:data.currencyCode,title:titles[data.reportType]+" — "+year.name,
      periodStart:year.startDate,periodEnd:year.endDate,payload,status:"published",generatedBy:session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:data.clientId,entityType:"client_accounting_report_snapshot",
      entityId:snapshotId,action: "approve",after:{reportType:data.reportType,currencyCode:data.currencyCode,fiscalYearId:year.id,status:"published"},
    });
  });
  revalidatePath("/accounting/publications");revalidatePath("/portal/financial-reports");
  redirect("/accounting/publications?published=1");
}
