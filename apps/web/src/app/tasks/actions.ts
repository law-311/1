"use server";

import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import {
  auditLogs, clients, contracts, contractServices, departments, documents, services,
  taskDocuments, taskStatusHistory, tasks, users,
} from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";
import { notify } from "@/lib/notifications";
import { canManageTaskDepartment } from "@/lib/task-access";

const emptyToUndefined = (value: FormDataEntryValue | null) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const taskInput = z.object({
  clientId: z.string().uuid(),
  contractServiceId: z.string().uuid(),
  departmentId: z.string().uuid(),
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().min(2).max(10000),
  assigneeId: z.string().uuid().optional(),
  reviewerId: z.string().uuid().optional(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => { const date = new Date(`${value}T00:00:00Z`); return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value; }).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
});

const transitions: Record<string, string[]> = {
  new: ["assigned", "cancelled"],
  assigned: ["in_progress", "waiting_client", "postponed", "cancelled"],
  in_progress: ["waiting_client", "review", "postponed", "cancelled"],
  waiting_client: ["in_progress", "postponed", "cancelled"],
  review: ["needs_revision", "approved", "cancelled"],
  needs_revision: ["in_progress", "review", "postponed", "cancelled"],
  approved: ["delivered"],
  postponed: ["assigned", "in_progress", "cancelled"],
  delivered: [],
  cancelled: [],
};

export async function createTask(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "tasks.create");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");

  const parsed = taskInput.safeParse({
    clientId: formData.get("clientId"),
    contractServiceId: formData.get("contractServiceId"),
    departmentId: formData.get("departmentId"),
    title: formData.get("title"),
    description: formData.get("description"),
    assigneeId: emptyToUndefined(formData.get("assigneeId")),
    reviewerId: emptyToUndefined(formData.get("reviewerId")),
    dueDate: emptyToUndefined(formData.get("dueDate")),
    priority: formData.get("priority") || "normal",
  });
  if (!parsed.success) redirect("/tasks?error=validation");
  const data = parsed.data;
  if (!canManageTaskDepartment(session.permissions, session.departmentId, data.departmentId)) {
    redirect("/tasks?error=scope");
  }
  if (Boolean(data.assigneeId) !== Boolean(data.reviewerId)) redirect("/tasks?error=assignment");
  if (data.assigneeId) requirePermission(session, "tasks.assign");
  if (data.assigneeId && data.assigneeId === data.reviewerId) redirect("/tasks?error=self-review");

  const id = randomUUID();
  const taskNo = `TSK-${new Date().getFullYear()}-${id.slice(0, 8).toUpperCase()}`;
  try {
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [client] = await tx.select({ id: clients.id, status: clients.status })
      .from(clients).where(and(eq(clients.id, data.clientId), isNull(clients.deletedAt))).limit(1);
    const [department] = await tx.select({ id: departments.id })
      .from(departments).where(and(eq(departments.id, data.departmentId), eq(departments.isActive, true))).limit(1);
    const [serviceLink] = await tx.select({
      contractId: contracts.id, clientId: contracts.clientId, serviceDepartmentId: services.departmentId, startDate: contracts.startDate, endDate: contracts.endDate,
    }).from(contractServices)
      .innerJoin(contracts, eq(contractServices.contractId, contracts.id))
      .innerJoin(services, eq(contractServices.serviceId, services.id))
      .where(and(
        eq(contractServices.id, data.contractServiceId),
        eq(contractServices.isActive, true),
        eq(contracts.status, "active"),
        eq(contracts.clientId, data.clientId),
        isNull(contracts.deletedAt),
      )).limit(1);
    if (!client || client.status !== "active" || !department || !serviceLink) throw new Error("العميل أو القسم أو الخدمة التعاقدية غير صالحة");
    const today = new Date().toISOString().slice(0, 10);
    if (serviceLink.startDate > today || serviceLink.endDate < today) throw new Error("العقد المحدد ليس ساريًا في تاريخ إنشاء المهمة");
    if (serviceLink.serviceDepartmentId && serviceLink.serviceDepartmentId !== data.departmentId) {
      throw new Error("القسم المحدد لا يطابق قسم الخدمة المتعاقد عليها");
    }
    if (!session.permissions.has("tasks.view_all") && serviceLink.serviceDepartmentId !== data.departmentId) {
      throw new Error("لا يمكن إنشاء مهمة على خدمة غير مخصصة لقسمك");
    }
    if (data.assigneeId && data.reviewerId) {
      const employees = await tx.select({ id: users.id, departmentId: users.departmentId })
        .from(users).where(and(inArray(users.id, [data.assigneeId, data.reviewerId]), eq(users.status, "active")));
      if (employees.length !== 2 || employees.some((employee) => employee.departmentId !== data.departmentId)) {
        throw new Error("يجب اختيار منفذ ومراجع نشطين من القسم المحدد");
      }
    }
    const status = data.assigneeId ? "assigned" : "new";
    await tx.insert(tasks).values({
      id, taskNo, clientId: data.clientId, contractId: serviceLink.contractId,
      contractServiceId: data.contractServiceId, departmentId: data.departmentId,
      title: data.title, description: data.description,
      assigneeId: data.assigneeId ?? null, reviewerId: data.reviewerId ?? null,
      createdBy: session.userId, dueDate: data.dueDate ?? null, priority: data.priority, status,
    });
    await tx.insert(taskStatusHistory).values({
      taskId: id, clientId: data.clientId, fromStatus: null, toStatus: status,
      note: "إنشاء المهمة", changedBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: data.clientId,
      entityType: "task", entityId: id, action: "create",
      after: { taskNo, status, contractId: serviceLink.contractId, assigneeId: data.assigneeId ?? null, reviewerId: data.reviewerId ?? null },
    });
    if (data.assigneeId && data.assigneeId !== session.userId) {
      await notify(tx, {
        userId: data.assigneeId, clientId: data.clientId, type: "general",
        title: "مهمة جديدة مسندة إليك",
        body: `${taskNo} — ${data.title}`,
        link: `/tasks/${id}`,
      });
    }
  });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("منفذ ومراجع") || message.includes("موظفين نشطين")) {
      redirect("/tasks?error=assignment-department");
    }
    if (message.includes("القسم المحدد")) redirect("/tasks?error=service-department");
    if (message.includes("العقد المحدد")) redirect("/tasks?error=contract-date");
    if (message.includes("العميل أو القسم أو الخدمة")) redirect("/tasks?error=related-record");
    redirect("/tasks?error=save");
  }
  revalidatePath("/tasks");
  redirect("/tasks?created=1");
}

export async function assignTask(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "tasks.assign");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    taskId: z.string().uuid(), assigneeId: z.string().uuid(), reviewerId: z.string().uuid(),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success || parsed.data.assigneeId === parsed.data.reviewerId) redirect("/tasks?error=assignment");

  try {
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [task] = await tx.select().from(tasks).where(eq(tasks.id, parsed.data.taskId)).limit(1).for("update");
    if (!task || !["new", "postponed", "needs_revision"].includes(task.status)) throw new Error("لا يمكن إسناد المهمة في حالتها الحالية");
    if (!canManageTaskDepartment(session.permissions, session.departmentId, task.departmentId)) throw new Error("لا يمكنك إسناد مهام خارج نطاق قسمك");
    const employees = await tx.select({ id: users.id, departmentId: users.departmentId })
      .from(users).where(and(inArray(users.id, [parsed.data.assigneeId, parsed.data.reviewerId]), eq(users.status, "active")));
    if (employees.length !== 2 || employees.some((employee) => employee.departmentId !== task.departmentId)) {
      throw new Error("المنفذ والمراجع يجب أن يكونا موظفين نشطين من القسم نفسه");
    }
    const [updatedTask] = await tx.update(tasks).set({
      assigneeId: parsed.data.assigneeId, reviewerId: parsed.data.reviewerId,
      status: "assigned", updatedAt: new Date(),
    }).where(and(
      eq(tasks.id, task.id),
      eq(tasks.status, task.status),
    )).returning({ id: tasks.id });
    if (!updatedTask) throw new Error("تغيرت المهمة بالتزامن؛ أعد تحميل الصفحة وحاول مرة أخرى");
    await tx.insert(taskStatusHistory).values({
      taskId: task.id, clientId: task.clientId, fromStatus: task.status, toStatus: "assigned",
      note: "إسناد المهمة وتحديد المراجع", changedBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: task.clientId,
      entityType: "task", entityId: task.id, action: "update",
      before: { status: task.status, assigneeId: task.assigneeId, reviewerId: task.reviewerId },
      after: { status: "assigned", assigneeId: parsed.data.assigneeId, reviewerId: parsed.data.reviewerId },
    });
  });
  } catch {
    redirect(`/tasks/${parsed.data.taskId}?error=assignment`);
  }
  revalidatePath("/tasks");
  revalidatePath(`/tasks/${parsed.data.taskId}`);
  redirect(`/tasks/${parsed.data.taskId}?updated=1`);
}

export async function transitionTask(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    taskId: z.string().uuid(),
    status: z.enum(["in_progress", "waiting_client", "review", "needs_revision", "approved", "delivered", "postponed", "cancelled"]),
    note: z.string().trim().max(2000).optional(),
  }).safeParse({
    taskId: formData.get("taskId"), status: formData.get("status"),
    note: emptyToUndefined(formData.get("note")),
  });
  if (!parsed.success) redirect("/tasks?error=validation");
  const { taskId, status, note } = parsed.data;
  if (status === "cancelled" && (!note || note.trim().length < 5)) redirect(`/tasks/${taskId}?error=cancel-reason`);
  const neededPermission = status === "review" ? "tasks.review"
    : status === "approved" ? "tasks.approve"
    : status === "delivered" ? "tasks.deliver"
    : status === "cancelled" ? "tasks.cancel" : "tasks.edit";
  requirePermission(session, neededPermission);

  try {
    await withTenantScope(db, { userType: "internal" }, async (tx) => {
      const [task] = await tx.select().from(tasks).where(eq(tasks.id, taskId)).limit(1).for("update");
      if (!task) throw new Error("المهمة غير موجودة");
      if (!transitions[task.status]?.includes(status)) throw new Error("انتقال الحالة المطلوب غير مسموح");
      const canManageDepartment = canManageTaskDepartment(session.permissions, session.departmentId, task.departmentId);
      if (!canManageDepartment && task.assigneeId !== session.userId && task.reviewerId !== session.userId && task.createdBy !== session.userId) {
        throw new Error("لا يمكنك تعديل مهمة غير مسندة إليك");
      }
      if (status === "approved") {
        const isAssignedReviewer = task.reviewerId === session.userId && task.assigneeId !== session.userId;
        const isManagerOverride = Boolean(task.assigneeId)
          && session.permissions.has("tasks.approve_self_override")
          && Boolean(note && note.trim().length >= 10);
        if (!isAssignedReviewer && !isManagerOverride) {
          throw new Error("اعتماد المهمة يتطلب مراجعًا مختلفًا عن المنفذ، أو استثناءً موثقًا من المدير العام");
        }
      }
      if (status === "delivered" && task.status !== "approved") throw new Error("لا يمكن تسليم مهمة قبل اعتمادها");
      const [updatedTask] = await tx.update(tasks).set({
        status, completedAt: status === "delivered" ? new Date() : task.completedAt,
        updatedAt: new Date(),
      }).where(and(eq(tasks.id, taskId), eq(tasks.status, task.status))).returning({ id: tasks.id });
      if (!updatedTask) throw new Error("تغيرت حالة المهمة بالتزامن؛ أعد تحميل الصفحة وحاول مرة أخرى");
      await tx.insert(taskStatusHistory).values({
        taskId, clientId: task.clientId, fromStatus: task.status, toStatus: status,
        note: note ?? null, changedBy: session.userId,
      });
      await tx.insert(auditLogs).values({
        actorType: "internal", actorId: session.userId, clientId: task.clientId,
        entityType: "task", entityId: taskId,
        action: status === "approved" ? "approve" : status === "delivered" ? "deliver" : "update",
        before: { status: task.status }, after: { status, note: note ?? null },
      });
    });
  } catch {
    redirect(`/tasks/${taskId}?error=transition`);
  }
  revalidatePath("/tasks");
  revalidatePath(`/tasks/${taskId}`);
  revalidatePath("/portal");
  revalidatePath("/portal/tasks");
  redirect(`/tasks/${taskId}?updated=1`);
}

export async function setTaskPortalVisibility(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "portal.visibility.toggle");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    taskId: z.string().uuid(),
    visible: z.enum(["true", "false"]),
    clientStatusLabel: z.string().trim().max(120).optional(),
  }).safeParse({
    taskId: formData.get("taskId"), visible: formData.get("visible"),
    clientStatusLabel: emptyToUndefined(formData.get("clientStatusLabel")),
  });
  if (!parsed.success) redirect("/tasks?error=validation");
  try {
    await withTenantScope(db, { userType: "internal" }, async (tx) => {
      const [task] = await tx.select().from(tasks).where(eq(tasks.id, parsed.data.taskId)).limit(1).for("update");
      if (!task) throw new Error("المهمة غير موجودة");
      const canManageDepartment = canManageTaskDepartment(session.permissions, session.departmentId, task.departmentId);
      if (!canManageDepartment && task.assigneeId !== session.userId && task.reviewerId !== session.userId && task.createdBy !== session.userId) {
        throw new Error("لا يمكنك تعديل ظهور مهمة خارج نطاقك");
      }
      if (parsed.data.visible === "true" && !["approved", "delivered"].includes(task.status)) {
        throw new Error("لا يمكن نشر المهمة للعميل قبل اعتمادها أو تسليمها");
      }
      if (parsed.data.visible === "true" && !parsed.data.clientStatusLabel) {
        throw new Error("أدخل الحالة المبسطة التي ستظهر للعميل");
      }
      const visibilityCondition = parsed.data.visible === "true"
        ? and(
            eq(tasks.id, task.id),
            eq(tasks.clientVisible, task.clientVisible),
            inArray(tasks.status, ["approved", "delivered"]),
          )
        : and(
            eq(tasks.id, task.id),
            eq(tasks.clientVisible, task.clientVisible),
          );
      const [updatedTask] = await tx.update(tasks).set({
        clientVisible: parsed.data.visible === "true",
        clientStatusLabel: parsed.data.visible === "true" ? parsed.data.clientStatusLabel! : null,
        updatedAt: new Date(),
      }).where(visibilityCondition).returning({ id: tasks.id });
      if (!updatedTask) throw new Error("لم تعد المهمة معتمدة أو تم تغييرها بالتزامن");
      await tx.insert(auditLogs).values({
        actorType: "internal", actorId: session.userId, clientId: task.clientId,
        entityType: "task", entityId: task.id, action: "update",
        before: { clientVisible: task.clientVisible, clientStatusLabel: task.clientStatusLabel },
        after: { clientVisible: parsed.data.visible === "true", clientStatusLabel: parsed.data.clientStatusLabel ?? null },
      });
    });
  } catch {
    redirect(`/tasks/${parsed.data.taskId}?error=visibility`);
  }
  revalidatePath("/tasks");
  revalidatePath(`/tasks/${parsed.data.taskId}`);
  revalidatePath("/portal");
  revalidatePath("/portal/tasks");
  redirect(`/tasks/${parsed.data.taskId}?visibility=updated`);
}


export async function attachTaskDocument(formData: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "tasks.edit");
  requirePermission(session, "docs.view");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({ taskId: z.string().uuid(), documentId: z.string().uuid() })
    .safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) redirect("/tasks?error=validation");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [task] = await tx.select().from(tasks).where(eq(tasks.id, parsed.data.taskId)).limit(1);
    const [document] = await tx.select().from(documents)
      .where(and(eq(documents.id, parsed.data.documentId), eq(documents.clientId, task?.clientId ?? ""), isNull(documents.deletedAt))).limit(1);
    if (!task || !document) throw new Error("المستند غير موجود أو لا يخص العميل المرتبط بالمهمة");
    const canManageDepartment = canManageTaskDepartment(session.permissions, session.departmentId, task.departmentId);
    if (!canManageDepartment
      && task.assigneeId !== session.userId && task.reviewerId !== session.userId && task.createdBy !== session.userId) {
      throw new Error("لا يمكنك تعديل هذه المهمة");
    }
    const [existing] = await tx.select({ taskId: taskDocuments.taskId }).from(taskDocuments)
      .where(and(eq(taskDocuments.taskId, task.id), eq(taskDocuments.documentId, document.id))).limit(1);
    if (!existing) {
      await tx.insert(taskDocuments).values({ taskId: task.id, documentId: document.id, addedBy: session.userId });
      await tx.insert(auditLogs).values({
        actorType: "internal", actorId: session.userId, clientId: task.clientId,
        entityType: "task", entityId: task.id, action: "update",
        after: { documentAttached: document.id, documentTitle: document.title },
      });
    }
  });
  revalidatePath(`/tasks/${parsed.data.taskId}`);
  redirect(`/tasks/${parsed.data.taskId}?documents=updated`);
}
