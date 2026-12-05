"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import { auditLogs, clientRequests, clientRequestMessages } from "@platform/db/schema";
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
  await withTenantScope(db,{userType:"internal"},async(tx)=>{
    const [current]=await tx.select().from(clientRequests).where(eq(clientRequests.id,requestId)).limit(1);
    if(!current) return;
    await tx.update(clientRequests).set({status,closedAt:status==="closed"?new Date():null,updatedAt:new Date()}).where(eq(clientRequests.id,requestId));
    if(body) await tx.insert(clientRequestMessages).values({requestId,authorType:"internal",authorId:session.userId,body});
    await tx.insert(auditLogs).values({
      actorType:"internal",actorId:session.userId,clientId:current.clientId,
      entityType:"client_request",entityId:requestId,action:"update",
      before:{status:current.status},after:{status,messageAdded:Boolean(body)},
    });
  });
  revalidatePath("/requests");
  revalidatePath("/portal/requests");
  redirect("/requests?updated=1");
}
