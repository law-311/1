"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { auditLogs, clients, departments, legalCases, legalHearings, users } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

const optionalText=(value:FormDataEntryValue|null)=>typeof value==="string"&&value.trim()?value.trim():undefined;
const dateSchema=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v=>{const d=new Date(v+"T00:00:00Z");return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v;});

export async function createLegalCase(formData:FormData) {
 const session=await getInternalSession(); if(!session) redirect("/login");
 requirePermission(session,"legal.cases.create"); if(!db) throw new Error("قاعدة البيانات غير متاحة");
 const parsed=z.object({
  clientId:z.string().uuid(),caseType:z.string().trim().min(2).max(80),
  court:z.string().trim().min(2).max(180),circuit:z.string().trim().max(180).optional(),
  caseNumber:z.string().trim().max(80).optional(),caseYear:z.coerce.number().int().min(1900).max(2200).optional(),
  subject:z.string().trim().min(3).max(5000),parties:z.string().trim().max(5000).optional(),
  assignedLawyerId:z.string().uuid().optional(),sourceReference:z.string().trim().max(2000).optional(),
 }).safeParse({
  clientId:formData.get("clientId"),caseType:formData.get("caseType"),court:formData.get("court"),
  circuit:optionalText(formData.get("circuit")),caseNumber:optionalText(formData.get("caseNumber")),
  caseYear:optionalText(formData.get("caseYear")),subject:formData.get("subject"),parties:optionalText(formData.get("parties")),
  assignedLawyerId:optionalText(formData.get("assignedLawyerId")),sourceReference:optionalText(formData.get("sourceReference")),
 });
 if(!parsed.success) redirect("/legal/cases?error=validation");
 const data=parsed.data; const id=randomUUID(); const caseNo=`LC-${new Date().getFullYear()}-${id.slice(0,8).toUpperCase()}`;
 await withTenantScope(db,{userType:"internal"},async tx=>{
  const [client]=await tx.select({id:clients.id,status:clients.status}).from(clients)
   .where(and(eq(clients.id,data.clientId),isNull(clients.deletedAt))).limit(1);
  if(!client||client.status!=="active") throw new Error("العميل غير نشط أو غير موجود");
  if(data.assignedLawyerId){
   const [lawyer]=await tx.select({id:users.id,departmentId:users.departmentId,status:users.status}).from(users)
    .where(eq(users.id,data.assignedLawyerId)).limit(1);
   if(!lawyer||lawyer.status!=="active") throw new Error("المحامي المحدد غير نشط");
   const [legalDept]=await tx.select({id:departments.id}).from(departments).where(eq(departments.code,"legal")).limit(1);
   if(legalDept&&lawyer.departmentId!==legalDept.id) throw new Error("يجب إسناد القضية إلى موظف من القسم القانوني");
  }
  await tx.insert(legalCases).values({id,caseNo,clientId:data.clientId,caseType:data.caseType,court:data.court,
   circuit:data.circuit??null,caseNumber:data.caseNumber??null,caseYear:data.caseYear??null,subject:data.subject,
   parties:data.parties??null,assignedLawyerId:data.assignedLawyerId??null,sourceReference:data.sourceReference??null,createdBy:session.userId});
  await tx.insert(auditLogs).values({actorType:"internal",actorId:session.userId,clientId:data.clientId,
   entityType:"legal_case",entityId:id,action:"create",after:{caseNo,caseType:data.caseType,court:data.court}});
 });
 revalidatePath("/legal/cases"); revalidatePath(`/clients/${data.clientId}`); redirect(`/legal/cases?created=1&clientId=${encodeURIComponent(data.clientId)}`);
}

export async function addLegalHearing(formData:FormData) {
 const session=await getInternalSession(); if(!session) redirect("/login");
 requirePermission(session,"legal.hearings.manage"); if(!db) throw new Error("قاعدة البيانات غير متاحة");
 const parsed=z.object({caseId:z.string().uuid(),hearingDate:dateSchema,hearingTime:z.string().max(20).optional(),
  court:z.string().trim().min(2).max(180),circuit:z.string().trim().max(180).optional(),judge:z.string().trim().max(180).optional(),
  purpose:z.string().trim().min(2).max(1000),outcome:z.enum(["scheduled","adjourned","reserved","judgment","struck_out","attendance_proved","other"]),
  nextHearingDate:dateSchema.optional(),nextAction:z.string().trim().max(2000).optional(),attendedBy:z.string().uuid().optional(),
  notes:z.string().trim().max(5000).optional(),sourceReference:z.string().trim().max(2000).optional(),
 }).safeParse({caseId:formData.get("caseId"),hearingDate:formData.get("hearingDate"),hearingTime:optionalText(formData.get("hearingTime")),
  court:formData.get("court"),circuit:optionalText(formData.get("circuit")),judge:optionalText(formData.get("judge")),
  purpose:formData.get("purpose"),outcome:formData.get("outcome"),nextHearingDate:optionalText(formData.get("nextHearingDate")),
  nextAction:optionalText(formData.get("nextAction")),attendedBy:optionalText(formData.get("attendedBy")),notes:optionalText(formData.get("notes")),sourceReference:optionalText(formData.get("sourceReference"))});
 if(!parsed.success) redirect("/legal/cases?error=hearing");
 const d=parsed.data; if(d.outcome==="adjourned"&&!d.nextHearingDate) redirect(`/legal/cases/${d.caseId}?error=next-date`);
 await withTenantScope(db,{userType:"internal"},async tx=>{
  const [c]=await tx.select().from(legalCases).where(eq(legalCases.id,d.caseId)).limit(1);
  if(!c||c.status==="closed") throw new Error("القضية غير موجودة أو مغلقة");
  const hearingId=randomUUID();
  await tx.insert(legalHearings).values({id:hearingId,caseId:c.id,clientId:c.clientId,hearingDate:d.hearingDate,
   hearingTime:d.hearingTime??null,court:d.court,circuit:d.circuit??null,judge:d.judge??null,purpose:d.purpose,
   outcome:d.outcome,nextAction:d.nextAction??null,sourceReference:d.sourceReference??null,attendedBy:d.attendedBy??session.userId,notes:d.notes??null,createdBy:session.userId});
  if(d.nextHearingDate){
   await tx.insert(legalHearings).values({caseId:c.id,clientId:c.clientId,hearingDate:d.nextHearingDate,court:d.court,
    circuit:d.circuit??null,purpose:"جلسة تالية بعد الإجراء السابق",outcome:"scheduled",createdBy:session.userId});
  }
  const today=new Date().toISOString().slice(0,10);
  const [nextUpcoming]=await tx.select({hearingDate:legalHearings.hearingDate}).from(legalHearings)
   .where(and(eq(legalHearings.caseId,c.id),gte(legalHearings.hearingDate,today)))
   .orderBy(asc(legalHearings.hearingDate)).limit(1);
  await tx.update(legalCases).set({nextHearingAt:nextUpcoming?.hearingDate??null,updatedAt:new Date()}).where(eq(legalCases.id,c.id));
  await tx.insert(auditLogs).values({actorType:"internal",actorId:session.userId,clientId:c.clientId,
   entityType:"legal_hearing",entityId:hearingId,action:"create",after:{caseId:c.id,hearingDate:d.hearingDate,outcome:d.outcome,nextHearingDate:d.nextHearingDate??null}});
 });
 revalidatePath("/legal/cases"); revalidatePath(`/legal/cases/${d.caseId}`); revalidatePath("/portal/cases");
 redirect(`/legal/cases/${d.caseId}?hearing=created`);
}

export async function closeLegalCase(formData:FormData) {
 const session=await getInternalSession(); if(!session) redirect("/login");
 requirePermission(session,"legal.cases.close"); if(!db) throw new Error("قاعدة البيانات غير متاحة");
 const parsed=z.object({caseId:z.string().uuid(),reason:z.string().trim().min(5).max(1000)}).safeParse(Object.fromEntries(formData.entries()));
 if(!parsed.success) redirect("/legal/cases?error=close");
 await withTenantScope(db,{userType:"internal"},async tx=>{
  const [c]=await tx.select().from(legalCases).where(eq(legalCases.id,parsed.data.caseId)).limit(1);
  if(!c) throw new Error("القضية غير موجودة");
  if(c.status==="closed") throw new Error("القضية مغلقة بالفعل");
  await tx.update(legalCases).set({status:"closed",closedAt:new Date(),updatedAt:new Date()}).where(eq(legalCases.id,c.id));
  await tx.insert(auditLogs).values({actorType:"internal",actorId:session.userId,clientId:c.clientId,
   entityType:"legal_case",entityId:c.id,action:"update",before:{status:c.status},after:{status:"closed",reason:parsed.data.reason}});
 });
 revalidatePath("/legal/cases"); revalidatePath(`/legal/cases/${parsed.data.caseId}`); redirect(`/legal/cases/${parsed.data.caseId}?closed=1`);
}

export async function setLegalCaseVisibility(formData:FormData) {
 const session=await getInternalSession(); if(!session) redirect("/login");
 requirePermission(session,"portal.visibility.toggle"); if(!db) throw new Error("قاعدة البيانات غير متاحة");
 const parsed=z.object({caseId:z.string().uuid(),visible:z.enum(["true","false"])}).safeParse(Object.fromEntries(formData.entries()));
 if(!parsed.success) redirect("/legal/cases");
 await withTenantScope(db,{userType:"internal"},async tx=>{
  const [c]=await tx.select().from(legalCases).where(eq(legalCases.id,parsed.data.caseId)).limit(1);
  if(!c) throw new Error("القضية غير موجودة");
  await tx.update(legalCases).set({clientVisible:parsed.data.visible==="true",updatedAt:new Date()}).where(eq(legalCases.id,c.id));
  await tx.insert(auditLogs).values({actorType:"internal",actorId:session.userId,clientId:c.clientId,
   entityType:"legal_case",entityId:c.id,action:"update",before:{clientVisible:c.clientVisible},after:{clientVisible:parsed.data.visible==="true"}});
 });
 revalidatePath("/legal/cases"); revalidatePath(`/legal/cases/${parsed.data.caseId}`); revalidatePath("/portal/cases");
 redirect(`/legal/cases/${parsed.data.caseId}?visibility=1`);
}


export async function setLegalHearingVisibility(formData:FormData) {
 const session=await getInternalSession(); if(!session) redirect("/login");
 requirePermission(session,"portal.visibility.toggle"); if(!db) throw new Error("قاعدة البيانات غير متاحة");
 const parsed=z.object({hearingId:z.string().uuid(),visible:z.enum(["true","false"])}).safeParse(Object.fromEntries(formData.entries()));
 if(!parsed.success) redirect("/legal/cases");
 let caseId:string|undefined;
 await withTenantScope(db,{userType:"internal"},async tx=>{
  const [h]=await tx.select().from(legalHearings).where(eq(legalHearings.id,parsed.data.hearingId)).limit(1);
  if(!h) throw new Error("الجلسة غير موجودة");
  caseId=h.caseId;
  const visible=parsed.data.visible==="true";
  await tx.update(legalHearings).set({clientVisible:visible,updatedAt:new Date()}).where(eq(legalHearings.id,h.id));
  await tx.insert(auditLogs).values({actorType:"internal",actorId:session.userId,clientId:h.clientId,
   entityType:"legal_hearing",entityId:h.id,action:"update",before:{clientVisible:h.clientVisible},after:{clientVisible:visible}});
 });
 revalidatePath("/legal/cases"); revalidatePath("/portal/cases");
 if(!caseId) redirect("/legal/cases");
 redirect(`/legal/cases/${caseId}?visibility=1`);
}
