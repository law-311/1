"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { auditLogs, clientAccountingAccountMappings, clientChartAccounts } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

const uuid=z.string().uuid();
const field=(form:FormData,key:string)=>{const value=form.get(key);return typeof value==="string"?value.trim():"";};
const mappingTypes=["receivable","sales_revenue","output_tax","payment_cash","payment_bank_transfer","payment_card","payment_cheque","payment_other","inventory_asset","inventory_offset","cost_of_goods_sold","inventory_adjustment","input_tax","accounts_payable"] as const;
const expectedTypes:Record<(typeof mappingTypes)[number],string>={receivable:"asset",sales_revenue:"revenue",output_tax:"liability",payment_cash:"asset",payment_bank_transfer:"asset",payment_card:"asset",payment_cheque:"asset",payment_other:"asset",inventory_asset:"asset",inventory_offset:"liability",cost_of_goods_sold:"expense",inventory_adjustment:"expense",input_tax:"asset",accounts_payable:"liability"};

export async function saveAccountingMappings(form:FormData){
  const session=await getInternalSession();
  if(!session) redirect("/login");
  requirePermission(session,"acc.coa.manage");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed=z.object({
    clientId:uuid,
    receivable:uuid,sales_revenue:uuid,output_tax:uuid.optional(),
    payment_cash:uuid.optional(),payment_bank_transfer:uuid.optional(),payment_card:uuid.optional(),
    payment_cheque:uuid.optional(),payment_other:uuid.optional(),
    inventory_asset:uuid.optional(),inventory_offset:uuid.optional(),cost_of_goods_sold:uuid.optional(),inventory_adjustment:uuid.optional(),
    input_tax:uuid.optional(),accounts_payable:uuid.optional(),
  }).safeParse({
    clientId:field(form,"clientId"),receivable:field(form,"receivable"),sales_revenue:field(form,"sales_revenue"),
    output_tax:field(form,"output_tax")||undefined,payment_cash:field(form,"payment_cash")||undefined,
    payment_bank_transfer:field(form,"payment_bank_transfer")||undefined,payment_card:field(form,"payment_card")||undefined,
    payment_cheque:field(form,"payment_cheque")||undefined,payment_other:field(form,"payment_other")||undefined,
    inventory_asset:field(form,"inventory_asset")||undefined,inventory_offset:field(form,"inventory_offset")||undefined,
    cost_of_goods_sold:field(form,"cost_of_goods_sold")||undefined,inventory_adjustment:field(form,"inventory_adjustment")||undefined,
    input_tax:field(form,"input_tax")||undefined,accounts_payable:field(form,"accounts_payable")||undefined,
  });
  if(!parsed.success) redirect("/accounting/mappings?error=validation");
  const data=parsed.data;
  const selections=mappingTypes.map((type)=>({type,accountId:data[type]})).filter((x)=>x.accountId);
  const accountIds=selections.map((x)=>x.accountId!);
  if(new Set(accountIds).size!==accountIds.length) redirect("/accounting/mappings?error=duplicate");
  await withTenantScope(db,{userType:"internal"},async(tx)=>{
    const accounts=await tx.select({id:clientChartAccounts.id,type:clientChartAccounts.accountType,active:clientChartAccounts.isActive,postable:clientChartAccounts.isPostable})
      .from(clientChartAccounts).where(and(eq(clientChartAccounts.clientId,data.clientId),inArray(clientChartAccounts.id,accountIds)));
    if(accounts.length!==accountIds.length || selections.some((selection)=>{const account=accounts.find((a)=>a.id===selection.accountId);return !account||!account.active||!account.postable||account.type!==expectedTypes[selection.type];})){
      throw new Error("الحساب المختار غير نشط أو لا يطابق طبيعة الربط المطلوبة");
    }
    const before=await tx.select().from(clientAccountingAccountMappings).where(eq(clientAccountingAccountMappings.clientId,data.clientId));
    for(const type of mappingTypes){
      const accountId=data[type]||null;
      const [existing]=await tx.select().from(clientAccountingAccountMappings).where(and(
        eq(clientAccountingAccountMappings.clientId,data.clientId),eq(clientAccountingAccountMappings.mappingType,type),
      )).limit(1).for("update");
      if(!accountId){
        if(existing) await tx.delete(clientAccountingAccountMappings).where(eq(clientAccountingAccountMappings.id,existing.id));
      }else if(existing){
        await tx.update(clientAccountingAccountMappings).set({accountId,updatedBy:session.userId,updatedAt:new Date()}).where(eq(clientAccountingAccountMappings.id,existing.id));
      }else{
        await tx.insert(clientAccountingAccountMappings).values({
          id:randomUUID(),clientId:data.clientId,mappingType:type,accountId,createdBy:session.userId,updatedBy:session.userId,
        });
      }
    }
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:data.clientId,
      entityType:"client_accounting_account_mapping",entityId:data.clientId,action: "update",
      before:{mappings:before.map((m)=>({type:m.mappingType,accountId:m.accountId}))},
      after:{mappings:selections},
    });
  });
  revalidatePath("/accounting/mappings");
  redirect(`/accounting/mappings?clientId=${data.clientId}&saved=1`);
}
