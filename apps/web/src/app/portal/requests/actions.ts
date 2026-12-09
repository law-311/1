"use server";

import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { nextEntityNumber } from "@/lib/numbering";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@platform/db/client";
import { auditLogs, clientRequests, clientRequestMessages } from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getClientSession } from "@/lib/auth";

const requestSchema = z.object({
  subject: z.string().trim().min(3).max(180),
  department: z.enum(["legal","accounting","tax","general"]),
  body: z.string().trim().min(5).max(10000),
});

export async function createClientRequest(formData: FormData) {
  const session = await getClientSession();
  if (!session) redirect("/portal/login");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = requestSchema.safeParse({
    subject: formData.get("subject"),
    department: formData.get("department"),
    body: formData.get("body"),
  });
  if (!parsed.success) redirect("/portal/requests?error=invalid");
  const id = randomUUID();
  await withTenantScope(db,{userType:"client",clientId:session.clientId},async(tx)=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`REQ-${session.clientId}`}))`);
    const requestNo = await nextEntityNumber(tx, { prefix: "REQ", table: "client_requests", column: "request_no", clientId: session.clientId });
    await tx.insert(clientRequests).values({
      id, requestNo, clientId:session.clientId,
      createdByClientUserId:session.userId,
      subject:parsed.data.subject, department:parsed.data.department, body:parsed.data.body,
    });
    await tx.insert(clientRequestMessages).values({
      requestId:id, authorType:"client", authorId:session.userId, body:parsed.data.body,
    });
    await tx.insert(auditLogs).values({
      actorType:"client", actorId:session.userId, clientId:session.clientId,
      entityType:"client_request", entityId:id, action:"create",
      after:{requestNo,subject:parsed.data.subject,department:parsed.data.department},
    });
  });
  revalidatePath("/portal/requests");
  redirect("/portal/requests?created=1");
}

export async function replyToClientRequest(formData: FormData) {
  const session = await getClientSession();
  if (!session) redirect("/portal/login");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const requestId = z.string().uuid().parse(formData.get("requestId"));
  const body = z.string().trim().min(1).max(10000).parse(formData.get("body"));
  await withTenantScope(db,{userType:"client",clientId:session.clientId},async(tx)=>{
    const [request] = await tx.select({id:clientRequests.id,status:clientRequests.status})
      .from(clientRequests).where(and(eq(clientRequests.id,requestId),eq(clientRequests.clientId,session.clientId))).limit(1);
    if (!request || request.status==="closed") return;
    await tx.insert(clientRequestMessages).values({requestId,authorType:"client",authorId:session.userId,body});
    await tx.update(clientRequests).set({status:"in_progress",closedAt:null,updatedAt:new Date()})
      .where(and(eq(clientRequests.id,requestId),eq(clientRequests.clientId,session.clientId)));
    await tx.insert(auditLogs).values({
      actorType:"client",actorId:session.userId,clientId:session.clientId,
      entityType:"client_request",entityId:requestId,action:"update",
      before:{status:request.status},after:{status:"in_progress",messageAdded:true},
    });
  });
  revalidatePath("/portal/requests");
  revalidatePath("/requests");
  redirect("/portal/requests?replied=1");
}
