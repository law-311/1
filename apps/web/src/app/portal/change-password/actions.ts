"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@platform/db/client";
import { clientUsers } from "@platform/db/schema";
import { hashPassword } from "@platform/auth/password";
import { getClientSession } from "@/lib/auth";
import { withTenantScope } from "@platform/db/tenant";

export async function changePortalPassword(formData: FormData) {
 const session=await getClientSession(); if(!session) redirect("/portal/login");
 const parsed=z.object({password:z.string().min(12).max(128),confirm:z.string()}).refine(v=>v.password===v.confirm).safeParse({
  password:formData.get("password"),confirm:formData.get("confirm"),
 });
 if(!parsed.success) redirect("/portal/change-password?error=validation");
 if(!db) throw new Error("قاعدة البيانات غير متصلة");
 const passwordHash=await hashPassword(parsed.data.password);
 await withTenantScope(db,{userType:"client",clientId:session.clientId},async(tx)=>{
  await tx.update(clientUsers).set({passwordHash,mustChangePassword:false,failedAttempts:0,lockedUntil:null,updatedAt:new Date()})
   .where(eq(clientUsers.id,session.userId));
 });
 redirect("/portal?passwordChanged=1");
}
