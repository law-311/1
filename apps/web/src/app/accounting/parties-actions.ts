"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import {
  auditLogs, clients, clientAccountingParties, clientInventoryItems, clientInventoryMovements,
} from "@platform/db/schema";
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
  const negative = value.startsWith("-");
  const raw = negative ? value.slice(1) : value;
  const [whole, fraction = ""] = raw.split(".");
  const units = BigInt(whole || "0") * 10000n + BigInt(fraction.padEnd(4, "0"));
  return negative ? -units : units;
};
const fromUnits = (value: bigint) => `${value < 0n ? "-" : ""}${(value < 0n ? -value : value) / 10000n}.${String((value < 0n ? -value : value) % 10000n).padStart(4, "0")}`;

export async function createAccountingParty(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "acc.parties.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    clientId: uuid, partyCode: z.string().trim().min(1).max(80),
    partyType: z.enum(["customer","supplier","both"]), legalName: z.string().trim().min(2).max(240),
    taxRegistrationNo: z.string().trim().max(120).optional(),
    commercialRegistrationNo: z.string().trim().max(120).optional(),
    contactName: z.string().trim().max(180).optional(), phone: z.string().trim().max(80).optional(),
    email: z.string().trim().email().max(180).optional(), address: z.string().trim().max(1000).optional(),
  }).safeParse({
    clientId: field(form,"clientId"), partyCode: field(form,"partyCode"), partyType: field(form,"partyType"),
    legalName: field(form,"legalName"), taxRegistrationNo: field(form,"taxRegistrationNo")||undefined,
    commercialRegistrationNo: field(form,"commercialRegistrationNo")||undefined, contactName: field(form,"contactName")||undefined,
    phone: field(form,"phone")||undefined, email: field(form,"email")||undefined, address: field(form,"address")||undefined,
  });
  if (!parsed.success) redirect("/accounting/parties?error=validation");
  const data=parsed.data, id=randomUUID();
  await withTenantScope(db,{userType:"internal"},async(tx)=>{
    const [client]=await tx.select({id:clients.id}).from(clients).where(and(eq(clients.id,data.clientId),eq(clients.status,"active"))).limit(1);
    if(!client) throw new Error("العميل غير متاح أو غير نشط");
    await tx.insert(clientAccountingParties).values({
      id,clientId:data.clientId,partyCode:data.partyCode,partyType:data.partyType,legalName:data.legalName,
      taxRegistrationNo:data.taxRegistrationNo??null,commercialRegistrationNo:data.commercialRegistrationNo??null,
      contactName:data.contactName??null,phone:data.phone??null,email:data.email??null,address:data.address??null,
      createdBy:session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:data.clientId,entityType:"client_accounting_party",entityId:id,action:"create",
      after:{partyCode:data.partyCode,partyType:data.partyType,legalName:data.legalName},
    });
  });
  revalidatePath("/accounting/parties");
  redirect("/accounting/parties?created=1");
}

export async function createInventoryItem(form: FormData) {
  const session=await getInternalSession();
  if(!session) redirect("/login");
  requirePermission(session,"acc.inventory.manage");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed=z.object({
    clientId:uuid,sku:z.string().trim().min(1).max(80),name:z.string().trim().min(2).max(240),
    unit:z.string().trim().min(1).max(40),reorderLevel:z.string().trim().regex(/^\d{1,15}(?:\.\d{1,4})?$/).default("0"),
  }).safeParse({
    clientId:field(form,"clientId"),sku:field(form,"sku"),name:field(form,"name"),
    unit:field(form,"unit"),reorderLevel:field(form,"reorderLevel")||"0",
  });
  if(!parsed.success) redirect("/accounting/inventory?error=item-validation");
  const data=parsed.data,id=randomUUID();
  await withTenantScope(db,{userType:"internal"},async(tx)=>{
    const [client]=await tx.select({id:clients.id}).from(clients).where(and(eq(clients.id,data.clientId),eq(clients.status,"active"))).limit(1);
    if(!client) throw new Error("العميل غير متاح أو غير نشط");
    await tx.insert(clientInventoryItems).values({id,clientId:data.clientId,sku:data.sku,name:data.name,unit:data.unit,reorderLevel:data.reorderLevel,createdBy:session.userId});
    await tx.insert(auditLogs).values({actorType:"internal",actorId:session.userId,clientId:data.clientId,entityType:"client_inventory_item",entityId:id,action:"create",after:{sku:data.sku,name:data.name,unit:data.unit}});
  });
  revalidatePath("/accounting/inventory");
  redirect("/accounting/inventory?created=1");
}

export async function recordInventoryMovement(form: FormData) {
  const session=await getInternalSession();
  if(!session) redirect("/login");
  requirePermission(session,"acc.inventory.manage");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed=z.object({
    itemId:uuid,movementType:z.enum(["in","out","adjustment"]),movementDate:isoDate,
    quantity:z.string().trim().regex(/^-?\d{1,15}(?:\.\d{1,4})?$/),
    unitCost:z.string().trim().regex(/^\d{1,15}(?:\.\d{1,4})?$/).default("0"),
    reference:z.string().trim().max(180).optional(),notes:z.string().trim().max(2000).optional(),
  }).safeParse({
    itemId:field(form,"itemId"),movementType:field(form,"movementType"),movementDate:field(form,"movementDate"),
    quantity:field(form,"quantity"),unitCost:field(form,"unitCost")||"0",
    reference:field(form,"reference")||undefined,notes:field(form,"notes")||undefined,
  });
  if(!parsed.success) redirect("/accounting/inventory?error=movement-validation");
  const data=parsed.data, quantity=toUnits(data.quantity), unitCost=toUnits(data.unitCost);
  if(quantity===0n || (data.movementType!=="adjustment" && quantity<0n) || (data.movementType==="adjustment" && quantity===0n)) redirect("/accounting/inventory?error=movement-validation");
  const id=randomUUID();
  await withTenantScope(db,{userType:"internal"},async(tx)=>{
    const [item]=await tx.select().from(clientInventoryItems).where(eq(clientInventoryItems.id,data.itemId)).limit(1).for("update");
    if(!item || !item.isActive) throw new Error("الصنف غير موجود أو غير نشط");
    const movements=await tx.select({type:clientInventoryMovements.movementType,quantity:clientInventoryMovements.quantity})
      .from(clientInventoryMovements).where(and(eq(clientInventoryMovements.itemId,item.id),eq(clientInventoryMovements.clientId,item.clientId)));
    const onHand=movements.reduce((sum,m)=>{
      const amount=toUnits(String(m.quantity));
      return sum+(m.type==="in"?amount:m.type==="out"?-amount:amount);
    },0n);
    const delta=data.movementType==="in"?quantity:data.movementType==="out"?-quantity:quantity;
    if(onHand+delta<0n) throw new Error("لا يمكن تسجيل حركة تؤدي إلى رصيد مخزون سالب");
    await tx.insert(clientInventoryMovements).values({
      id,clientId:item.clientId,itemId:item.id,movementType:data.movementType,movementDate:data.movementDate,
      quantity:fromUnits(quantity),unitCost:fromUnits(unitCost),reference:data.reference??null,notes:data.notes??null,createdBy:session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:item.clientId,entityType:"client_inventory_movement",entityId:id,action:"record",
      after:{itemId:item.id,movementType:data.movementType,quantity:fromUnits(quantity),unitCost:fromUnits(unitCost),onHandAfter:fromUnits(onHand+delta)},
    });
  });
  revalidatePath("/accounting/inventory");
  redirect("/accounting/inventory?movement=1");
}
