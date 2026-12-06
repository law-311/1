"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { auditLogs, clientRequests, clientRequestMessages, departments, users } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

export async function updateClientRequest(formData:FormData) {
  const session=await getInternalSession();
  if(!session) redirect("/login");
  requirePermission(session,"portal.requests.respond");
  if(!db) throw new Error("قاعدة البيانات غير متاحة");
  const requestId=z.string().uuid().parse(formData.get("requestId"));
  const status=z.enum(["new","in_progress","waiting_client","resolved","closed"]).parse(formData.get("status"));
  const body=z.string().trim().max(10000).optional().parse(formData.get("body")||undefined);
  const assignedToValue=formData.get("assignedTo");
  const assignedTo=assignedToValue ? z.string().uuid().parse(assignedToValue) : null;
  try {
  const found=await withTenantScope(db,{userType:"internal"},async(tx)=>{
    const [current]=await tx.select().from(clientRequests).where(eq(clientRequests.id,requestId)).limit(1);
    if(!current) return false;
    if(assignedTo) {
      const [assignee]=await tx.select({id:users.id,departmentCode:departments.code})
        .from(users).innerJoin(departments,eq(users.departmentId,departments.id))
        .where(and(eq(users.id,assignedTo),eq(users.status,"active"),eq(departments.isActive,true))).limit(1);
      if(!assignee || (current.department!=="general" && assignee.departmentCode!==current.department)) {
        throw new Error("الموظف المحدد غير نشط أو لا يتبع القسم المختص");
      }
    }
    await tx.update(clientRequests).set({status,assignedTo,closedAt:status==="closed"?new Date():null,updatedAt:new Date()}).where(eq(clientRequests.id,requestId));
    if(body) await tx.insert(clientRequestMessages).values({requestId,authorType:"internal",authorId:session.userId,body});
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:current.clientId,
      entityType:"client_request",entityId:requestId,action:"update",
      before:{status:current.status,assignedTo:current.assignedTo},after:{status,assignedTo,messageAdded:Boolean(body)},
    });
    return true;
  });
  if(!found) redirect("/requests?error=notfound");
  } catch (error) {
    if(error instanceof Error && error.message.includes("الموظف المحدد")) redirect("/requests?error=assignee");
    redirect("/requests?error=save");
  }
  revalidatePath("/requests");
  revalidatePath("/portal/requests");
  redirect("/requests?updated=1");
}
