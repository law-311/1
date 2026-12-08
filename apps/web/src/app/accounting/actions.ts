"use server";

import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, isNull, lte } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@platform/auth/permissions";
import { db } from "@platform/db/client";
import {
  auditLogs, clients, clientChartAccounts, clientFiscalYears,
  clientJournalEntries, clientJournalLines, clientOpeningBalances,
} from "@platform/db/schema";
import { withTenantScope } from "@platform/db/tenant";
import { getInternalSession } from "@/lib/auth";

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
});
const decimal = z.string().trim().regex(/^\d{1,15}(?:\.\d{1,4})?$/).refine((value) => Number(value) > 0);
const toUnits = (value: string) => {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, "0"));
};
const fromUnits = (value: bigint) => `${value / 10000n}.${String(value % 10000n).padStart(4, "0")}`;
const textField = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
};

export async function createFiscalYear(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "acc.fiscal_years.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    clientId: uuid, code: z.string().trim().min(2).max(40),
    name: z.string().trim().min(2).max(160), startDate: isoDate,
    endDate: isoDate, isCurrent: z.enum(["true", "false"]).default("false"),
  }).safeParse({
    clientId: textField(form, "clientId"), code: textField(form, "code"),
    name: textField(form, "name"), startDate: textField(form, "startDate"),
    endDate: textField(form, "endDate"), isCurrent: textField(form, "isCurrent") || "false",
  });
  if (!parsed.success || parsed.data.startDate > parsed.data.endDate) redirect("/accounting/fiscal-years?error=validation");
  const data = parsed.data;
  const id = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [client] = await tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, data.clientId), eq(clients.status, "active"), isNull(clients.deletedAt))).limit(1).for("update");
    if (!client) throw new Error("العميل غير متاح أو غير نشط");
    const overlapping = await tx.select({ id: clientFiscalYears.id }).from(clientFiscalYears).where(and(
      eq(clientFiscalYears.clientId, data.clientId),
      lte(clientFiscalYears.startDate, data.endDate),
      gte(clientFiscalYears.endDate, data.startDate),
    )).limit(1);
    if (overlapping.length) throw new Error("تتداخل السنة المالية مع سنة مسجلة لهذا العميل");
    if (data.isCurrent === "true") {
      await tx.update(clientFiscalYears).set({ isCurrent: false, updatedAt: new Date() })
        .where(eq(clientFiscalYears.clientId, data.clientId));
    }
    await tx.insert(clientFiscalYears).values({
      id, clientId: data.clientId, code: data.code, name: data.name,
      startDate: data.startDate, endDate: data.endDate,
      isCurrent: data.isCurrent === "true", createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: data.clientId,
      entityType: "client_fiscal_year", entityId: id, action: "create",
      after: { code: data.code, name: data.name, startDate: data.startDate, endDate: data.endDate, isCurrent: data.isCurrent === "true" },
    });
  });
  revalidatePath("/accounting/fiscal-years");
  redirect("/accounting/fiscal-years?created=1");
}


export async function createOpeningBalances(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "acc.opening_balances.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const accountIds = form.getAll("accountId");
  const debits = form.getAll("debit");
  const credits = form.getAll("credit");
  const parsed = z.object({
    clientId: uuid, fiscalYearId: uuid,
    currencyCode: z.string().trim().regex(/^[A-Z]{3}$/).default("EGP"),
  }).safeParse({
    clientId: textField(form, "clientId"),
    fiscalYearId: textField(form, "fiscalYearId"),
    currencyCode: textField(form, "currencyCode") || "EGP",
  });
  if (!parsed.success || accountIds.length !== debits.length || accountIds.length !== credits.length) {
    redirect("/accounting/opening-balances?error=validation");
  }
  const amount = z.string().trim().regex(/^\d{1,15}(?:\.\d{1,4})?$/);
  const lines: Array<{ accountId: string; debit: string; credit: string }> = [];
  for (let i = 0; i < accountIds.length; i++) {
    const accountValue = accountIds[i];
    const debitValue = debits[i];
    const creditValue = credits[i];
    const accountId = typeof accountValue === "string" ? accountValue : "";
    const debitRaw = typeof debitValue === "string" && debitValue.trim() ? debitValue.trim() : "0";
    const creditRaw = typeof creditValue === "string" && creditValue.trim() ? creditValue.trim() : "0";
    if (!uuid.safeParse(accountId).success || !amount.safeParse(debitRaw).success || !amount.safeParse(creditRaw).success) {
      redirect("/accounting/opening-balances?error=amount");
    }
    const debit = /^0(?:\.0{1,4})?$/.test(debitRaw) ? "0" : decimal.parse(debitRaw);
    const credit = /^0(?:\.0{1,4})?$/.test(creditRaw) ? "0" : decimal.parse(creditRaw);
    if (debit === "0" && credit === "0") continue;
    if ((debit === "0") === (credit === "0")) redirect("/accounting/opening-balances?error=one-side");
    lines.push({ accountId, debit, credit });
  }
  if (lines.length < 2 || lines.length > 500) redirect("/accounting/opening-balances?error=line-count");
  const debitTotal = lines.reduce((sum, line) => sum + (line.debit === "0" ? 0n : toUnits(line.debit)), 0n);
  const creditTotal = lines.reduce((sum, line) => sum + (line.credit === "0" ? 0n : toUnits(line.credit)), 0n);
  if (debitTotal <= 0n || debitTotal !== creditTotal) redirect("/accounting/opening-balances?error=unbalanced");
  if (new Set(lines.map((line) => line.accountId)).size !== lines.length) redirect("/accounting/opening-balances?error=duplicate-account");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [year] = await tx.select().from(clientFiscalYears).where(and(
      eq(clientFiscalYears.id, parsed.data.fiscalYearId),
      eq(clientFiscalYears.clientId, parsed.data.clientId),
    )).limit(1).for("update");
    if (!year || year.status !== "open") throw new Error("السنة المالية غير موجودة أو مغلقة");
    const accounts = await tx.select({
      id: clientChartAccounts.id, active: clientChartAccounts.isActive, postable: clientChartAccounts.isPostable, accountType: clientChartAccounts.accountType,
    }).from(clientChartAccounts).where(and(
      eq(clientChartAccounts.clientId, parsed.data.clientId),
      inArray(clientChartAccounts.id, lines.map((line) => line.accountId)),
    ));
    if (accounts.length !== lines.length || accounts.some((account) => !account.active || !account.postable || !["asset", "liability", "equity"].includes(account.accountType))) {
      throw new Error("الأرصدة الافتتاحية تقتصر على حسابات الأصول والالتزامات وحقوق الملكية النشطة والقابلة للترحيل التابعة للعميل نفسه");
    }
    await tx.insert(clientOpeningBalances).values(lines.map((line) => ({
      clientId: parsed.data.clientId, fiscalYearId: year.id, accountId: line.accountId,
      currencyCode: parsed.data.currencyCode, debit: line.debit, credit: line.credit,
      createdBy: session.userId,
    })));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: parsed.data.clientId,
      entityType: "client_opening_balance", entityId: year.id, action: "create",
      after: { fiscalYearId: year.id, currencyCode: parsed.data.currencyCode, lineCount: lines.length, debitTotal: String(debitTotal), creditTotal: String(creditTotal) },
    });
  });
  revalidatePath("/accounting/opening-balances");
  revalidatePath("/accounting/reports/general-ledger");
  revalidatePath("/accounting/reports/trial-balance");
  redirect("/accounting/opening-balances?created=1");
}


export async function carryForwardOpeningBalances(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "acc.opening_balances.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({ sourceYearId: uuid, targetYearId: uuid }).safeParse({
    sourceYearId: textField(form, "sourceYearId"), targetYearId: textField(form, "targetYearId"),
  });
  if (!parsed.success || parsed.data.sourceYearId === parsed.data.targetYearId) redirect("/accounting/opening-balances?error=carry-validation");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [source] = await tx.select().from(clientFiscalYears).where(eq(clientFiscalYears.id, parsed.data.sourceYearId)).limit(1).for("update");
    const [target] = await tx.select().from(clientFiscalYears).where(eq(clientFiscalYears.id, parsed.data.targetYearId)).limit(1).for("update");
    if (!source || !target || source.clientId !== target.clientId || source.status !== "closed" || target.status !== "open" || source.endDate >= target.startDate) {
      throw new Error("يجب اختيار سنة سابقة مغلقة وسنة لاحقة مفتوحة للعميل نفسه");
    }
    const existing = await tx.select({ id: clientOpeningBalances.id }).from(clientOpeningBalances)
      .where(and(eq(clientOpeningBalances.clientId, target.clientId), eq(clientOpeningBalances.fiscalYearId, target.id))).limit(1);
    if (existing.length) throw new Error("توجد أرصدة افتتاحية في السنة المستهدفة؛ لا يمكن استبدالها أو دمجها تلقائيًا");
    const opening = await tx.select({
      accountId: clientOpeningBalances.accountId, currencyCode: clientOpeningBalances.currencyCode,
      debit: clientOpeningBalances.debit, credit: clientOpeningBalances.credit,
    }).from(clientOpeningBalances).where(and(
      eq(clientOpeningBalances.clientId, source.clientId), eq(clientOpeningBalances.fiscalYearId, source.id),
    ));
    const movements = await tx.select({
      accountId: clientJournalLines.accountId, currencyCode: clientJournalEntries.currencyCode,
      debit: clientJournalLines.debit, credit: clientJournalLines.credit,
    }).from(clientJournalLines)
      .innerJoin(clientJournalEntries, eq(clientJournalLines.entryId, clientJournalEntries.id))
      .innerJoin(clientChartAccounts, eq(clientJournalLines.accountId, clientChartAccounts.id))
      .where(and(
        eq(clientJournalEntries.fiscalYearId, source.id), eq(clientJournalEntries.status, "posted"),
        eq(clientJournalLines.clientId, source.clientId),
        inArray(clientChartAccounts.accountType, ["asset", "liability", "equity"]),
      ));
    const balances = new Map<string, Map<string, bigint>>();
    for (const row of [...opening, ...movements]) {
      const byAccount = balances.get(row.currencyCode) ?? new Map<string, bigint>();
      byAccount.set(row.accountId, (byAccount.get(row.accountId) ?? 0n) + toUnits(String(row.debit)) - toUnits(String(row.credit)));
      balances.set(row.currencyCode, byAccount);
    }
    const inserts: Array<{ clientId: string; fiscalYearId: string; accountId: string; currencyCode: string; debit: string; credit: string; createdBy: string }> = [];
    for (const [currencyCode, byAccount] of balances) {
      let debitTotal = 0n, creditTotal = 0n;
      for (const [accountId, net] of byAccount) {
        if (net > 0n) {
          debitTotal += net;
          inserts.push({ clientId: source.clientId, fiscalYearId: target.id, accountId, currencyCode, debit: fromUnits(net), credit: "0", createdBy: session.userId });
        } else if (net < 0n) {
          creditTotal += -net;
          inserts.push({ clientId: source.clientId, fiscalYearId: target.id, accountId, currencyCode, debit: "0", credit: fromUnits(-net), createdBy: session.userId });
        }
      }
      if (debitTotal !== creditTotal) throw new Error(`الأرصدة الختامية غير متوازنة للعملة ${currencyCode}; راجع قيود السنة السابقة قبل الترحيل`);
    }
    if (!inserts.length) throw new Error("لا توجد أرصدة ختامية قابلة للترحيل إلى السنة التالية");
    await tx.insert(clientOpeningBalances).values(inserts);
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: source.clientId,
      entityType: "client_opening_balance", entityId: target.id, action: "create",
      before: { sourceFiscalYearId: source.id, targetFiscalYearId: target.id },
      after: { sourceFiscalYearId: source.id, targetFiscalYearId: target.id, lineCount: inserts.length, currencies: [...balances.keys()] },
    });
  });
  revalidatePath("/accounting/opening-balances");
  revalidatePath("/accounting/reports/balance-sheet");
  revalidatePath("/accounting/reports/trial-balance");
  redirect("/accounting/opening-balances?carried=1");
}

export async function createChartAccount(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "acc.coa.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    clientId: uuid, parentId: uuid.optional(), accountCode: z.string().trim().min(1).max(40),
    nameAr: z.string().trim().min(2).max(180), nameEn: z.string().trim().max(180).optional(),
    accountType: z.enum(["asset", "liability", "equity", "revenue", "expense", "cost"]),
    normalBalance: z.enum(["debit", "credit"]),
    isPostable: z.enum(["true", "false"]).default("true"),
  }).safeParse({
    clientId: textField(form, "clientId"), parentId: textField(form, "parentId") || undefined,
    accountCode: textField(form, "accountCode"), nameAr: textField(form, "nameAr"),
    nameEn: textField(form, "nameEn") || undefined, accountType: textField(form, "accountType"),
    normalBalance: textField(form, "normalBalance"), isPostable: textField(form, "isPostable") || "true",
  });
  if (!parsed.success) redirect("/accounting/accounts?error=validation");
  const data = parsed.data;
  const id = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [client] = await tx.select({ id: clients.id }).from(clients)
      .where(and(eq(clients.id, data.clientId), eq(clients.status, "active"), isNull(clients.deletedAt))).limit(1);
    if (!client) throw new Error("العميل غير متاح أو غير نشط");
    if (data.parentId) {
      const [parent] = await tx.select({
        id: clientChartAccounts.id, isPostable: clientChartAccounts.isPostable,
        accountType: clientChartAccounts.accountType,
      }).from(clientChartAccounts).where(and(
        eq(clientChartAccounts.id, data.parentId), eq(clientChartAccounts.clientId, data.clientId),
        eq(clientChartAccounts.isActive, true),
      )).limit(1);
      if (!parent || parent.isPostable || parent.accountType !== data.accountType) {
        throw new Error("الحساب الأب غير صالح أو لا يسمح بإضافة حساب فرعي");
      }
    }
    await tx.insert(clientChartAccounts).values({
      id, clientId: data.clientId, parentId: data.parentId ?? null,
      accountCode: data.accountCode, nameAr: data.nameAr, nameEn: data.nameEn ?? null,
      accountType: data.accountType, normalBalance: data.normalBalance,
      isPostable: data.isPostable === "true", createdBy: session.userId,
    });
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: data.clientId,
      entityType: "client_chart_account", entityId: id, action: "create",
      after: { accountCode: data.accountCode, nameAr: data.nameAr, accountType: data.accountType, normalBalance: data.normalBalance, parentId: data.parentId ?? null },
    });
  });
  revalidatePath("/accounting/accounts");
  redirect("/accounting/accounts?created=1");
}

export async function updateChartAccount(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "acc.coa.manage");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({
    accountId: uuid, accountCode: z.string().trim().min(1).max(40),
    nameAr: z.string().trim().min(2).max(180), nameEn: z.string().trim().max(180).optional(),
    isActive: z.enum(["true", "false"]),
  }).safeParse({
    accountId: textField(form, "accountId"), accountCode: textField(form, "accountCode"),
    nameAr: textField(form, "nameAr"), nameEn: textField(form, "nameEn") || undefined,
    isActive: textField(form, "isActive"),
  });
  if (!parsed.success) redirect("/accounting/accounts?error=validation");
  const data = parsed.data;
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [account] = await tx.select().from(clientChartAccounts)
      .where(eq(clientChartAccounts.id, data.accountId)).limit(1).for("update");
    if (!account) throw new Error("الحساب غير موجود");
    if (account.isActive && data.isActive === "false") {
      const children = await tx.select({ id: clientChartAccounts.id }).from(clientChartAccounts)
        .where(and(eq(clientChartAccounts.parentId, account.id), eq(clientChartAccounts.isActive, true))).limit(1);
      if (children.length) throw new Error("لا يمكن إيقاف حساب له حسابات فرعية نشطة");
    }
    await tx.update(clientChartAccounts).set({
      accountCode: data.accountCode, nameAr: data.nameAr, nameEn: data.nameEn ?? null,
      isActive: data.isActive === "true", updatedAt: new Date(),
    }).where(eq(clientChartAccounts.id, account.id));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: account.clientId,
      entityType: "client_chart_account", entityId: account.id, action: "update",
      before: { accountCode: account.accountCode, nameAr: account.nameAr, nameEn: account.nameEn, isActive: account.isActive },
      after: { accountCode: data.accountCode, nameAr: data.nameAr, nameEn: data.nameEn ?? null, isActive: data.isActive === "true" },
    });
  });
  revalidatePath("/accounting/accounts");
  redirect("/accounting/accounts?updated=1");
}

export async function createJournalDraft(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "acc.entries.create");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const accountIds = form.getAll("accountId");
  const debits = form.getAll("debit");
  const credits = form.getAll("credit");
  const descriptions = form.getAll("lineDescription");
  const parsed = z.object({
    clientId: uuid, fiscalYearId: uuid, entryDate: isoDate,
    description: z.string().trim().min(2).max(2000),
    currencyCode: z.string().trim().regex(/^[A-Z]{3}$/).default("EGP"),
    lines: z.array(z.object({
      accountId: uuid, debit: z.string().trim().default("0"),
      credit: z.string().trim().default("0"),
      description: z.string().trim().max(500).optional(),
    })).min(2).max(100),
  }).safeParse({
    clientId: textField(form, "clientId"), fiscalYearId: textField(form, "fiscalYearId"),
    entryDate: textField(form, "entryDate"), description: textField(form, "description"),
    currencyCode: textField(form, "currencyCode") || "EGP",
    lines: accountIds.map((accountId, index) => ({
      accountId: typeof accountId === "string" ? accountId : "",
      debit: typeof debits[index] === "string" ? debits[index] : "0",
      credit: typeof credits[index] === "string" ? credits[index] : "0",
      description: typeof descriptions[index] === "string" ? descriptions[index] : "",
    })).filter((line) => line.accountId || Number(line.debit) !== 0 || Number(line.credit) !== 0),
  });
  if (!parsed.success) redirect("/accounting/journals/new?error=validation");
  const data = parsed.data;
  const normalized = data.lines.map((line) => ({
    ...line,
    debit: Number(line.debit) === 0 ? "0" : decimal.parse(line.debit),
    credit: Number(line.credit) === 0 ? "0" : decimal.parse(line.credit),
  }));
  if (normalized.some((line) => (line.debit === "0") === (line.credit === "0"))) redirect("/accounting/journals/new?error=line-amount");
  const debitTotal = normalized.reduce((sum, line) => sum + (line.debit === "0" ? 0n : toUnits(line.debit)), 0n);
  const creditTotal = normalized.reduce((sum, line) => sum + (line.credit === "0" ? 0n : toUnits(line.credit)), 0n);
  if (debitTotal <= 0n || debitTotal !== creditTotal) redirect("/accounting/journals/new?error=unbalanced");
  const id = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [year] = await tx.select().from(clientFiscalYears).where(and(
      eq(clientFiscalYears.id, data.fiscalYearId), eq(clientFiscalYears.clientId, data.clientId),
    )).limit(1).for("update");
    if (!year || year.status !== "open" || data.entryDate < year.startDate || data.entryDate > year.endDate) {
      throw new Error("السنة المالية مغلقة أو تاريخ القيد خارج نطاقها");
    }
    const accountIds = [...new Set(normalized.map((line) => line.accountId))];
    const accounts = await tx.select({
      id: clientChartAccounts.id, isActive: clientChartAccounts.isActive,
      isPostable: clientChartAccounts.isPostable,
    }).from(clientChartAccounts).where(and(
      eq(clientChartAccounts.clientId, data.clientId), inArray(clientChartAccounts.id, accountIds),
    ));
    if (accounts.length !== accountIds.length || accounts.some((account) => !account.isActive || !account.isPostable)) {
      throw new Error("توجد حسابات غير نشطة أو غير قابلة للترحيل");
    }
    const entryNo = `${year.code}-${String(year.nextEntryNumber).padStart(6, "0")}`;
    await tx.update(clientFiscalYears).set({
      nextEntryNumber: year.nextEntryNumber + 1, updatedAt: new Date(),
    }).where(eq(clientFiscalYears.id, year.id));
    await tx.insert(clientJournalEntries).values({
      id, clientId: data.clientId, fiscalYearId: year.id, entryNo,
      entryDate: data.entryDate, description: data.description,
      currencyCode: data.currencyCode, status: "draft", createdBy: session.userId,
    });
    await tx.insert(clientJournalLines).values(normalized.map((line, index) => ({
      entryId: id, clientId: data.clientId, accountId: line.accountId,
      lineNo: index + 1, description: line.description || null,
      debit: line.debit, credit: line.credit,
    })));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: data.clientId,
      entityType: "client_journal_entry", entityId: id, action: "create",
      after: { entryNo, entryDate: data.entryDate, currencyCode: data.currencyCode, status: "draft", lineCount: normalized.length },
    });
  });
  revalidatePath("/accounting/journals");
  redirect("/accounting/journals?created=1");
}

export async function updateJournalDraft(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "acc.entries.create");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const accountIdsRaw = form.getAll("accountId");
  const debits = form.getAll("debit");
  const credits = form.getAll("credit");
  const descriptions = form.getAll("lineDescription");
  const parsed = z.object({
    entryId: uuid, clientId: uuid, fiscalYearId: uuid, entryDate: isoDate,
    description: z.string().trim().min(2).max(2000),
    currencyCode: z.string().trim().regex(/^[A-Z]{3}$/).default("EGP"),
    lines: z.array(z.object({
      accountId: uuid, debit: z.string().trim().default("0"),
      credit: z.string().trim().default("0"), description: z.string().trim().max(500).optional(),
    })).min(2).max(100),
  }).safeParse({
    entryId: textField(form, "entryId"), clientId: textField(form, "clientId"),
    fiscalYearId: textField(form, "fiscalYearId"), entryDate: textField(form, "entryDate"),
    description: textField(form, "description"), currencyCode: textField(form, "currencyCode") || "EGP",
    lines: accountIdsRaw.map((accountId, index) => ({
      accountId: typeof accountId === "string" ? accountId : "",
      debit: typeof debits[index] === "string" ? debits[index] : "0",
      credit: typeof credits[index] === "string" ? credits[index] : "0",
      description: typeof descriptions[index] === "string" ? descriptions[index] : "",
    })).filter((line) => line.accountId || line.debit !== "0" || line.credit !== "0"),
  });
  if (!parsed.success) redirect("/accounting/journals?error=validation");
  const data = parsed.data;
  const normalized = data.lines.map((line) => ({
    ...line, debit: Number(line.debit) === 0 ? "0" : decimal.parse(line.debit),
    credit: Number(line.credit) === 0 ? "0" : decimal.parse(line.credit),
  }));
  if (normalized.some((line) => (line.debit === "0") === (line.credit === "0"))) redirect("/accounting/journals?error=line-amount");
  const debitTotal = normalized.reduce((sum, line) => sum + (line.debit === "0" ? 0n : toUnits(line.debit)), 0n);
  const creditTotal = normalized.reduce((sum, line) => sum + (line.credit === "0" ? 0n : toUnits(line.credit)), 0n);
  if (debitTotal <= 0n || debitTotal !== creditTotal) redirect("/accounting/journals?error=unbalanced");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [entry] = await tx.select().from(clientJournalEntries).where(eq(clientJournalEntries.id, data.entryId)).limit(1).for("update");
    if (!entry || entry.status !== "draft" || entry.clientId !== data.clientId) throw new Error("القيد غير موجود أو لم يعد مسودة");
    const [year] = await tx.select().from(clientFiscalYears).where(and(
      eq(clientFiscalYears.id, data.fiscalYearId), eq(clientFiscalYears.clientId, data.clientId),
    )).limit(1).for("update");
    if (!year || year.id !== entry.fiscalYearId || year.status !== "open" || data.entryDate < year.startDate || data.entryDate > year.endDate) {
      throw new Error("يجب إبقاء القيد في سنته المالية الأصلية المفتوحة وأن يكون التاريخ ضمن نطاقها");
    }
    const uniqueAccountIds = [...new Set(normalized.map((line) => line.accountId))];
    const accounts = await tx.select({ id: clientChartAccounts.id, isActive: clientChartAccounts.isActive, isPostable: clientChartAccounts.isPostable })
      .from(clientChartAccounts).where(and(eq(clientChartAccounts.clientId, data.clientId), inArray(clientChartAccounts.id, uniqueAccountIds)));
    if (accounts.length !== uniqueAccountIds.length || accounts.some((account) => !account.isActive || !account.isPostable)) {
      throw new Error("توجد حسابات غير نشطة أو غير قابلة للترحيل");
    }
    await tx.delete(clientJournalLines).where(eq(clientJournalLines.entryId, entry.id));
    await tx.insert(clientJournalLines).values(normalized.map((line, index) => ({
      entryId: entry.id, clientId: entry.clientId, accountId: line.accountId, lineNo: index + 1,
      description: line.description || null, debit: line.debit, credit: line.credit,
    })));
    await tx.update(clientJournalEntries).set({
      fiscalYearId: year.id, entryDate: data.entryDate, description: data.description,
      currencyCode: data.currencyCode, updatedAt: new Date(),
    }).where(and(eq(clientJournalEntries.id, entry.id), eq(clientJournalEntries.status, "draft")));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: entry.clientId,
      entityType: "client_journal_entry", entityId: entry.id, action: "update",
      before: { entryNo: entry.entryNo, entryDate: entry.entryDate, fiscalYearId: entry.fiscalYearId, status: "draft" },
      after: { entryNo: entry.entryNo, entryDate: data.entryDate, fiscalYearId: year.id, status: "draft", lineCount: normalized.length },
    });
  });
  revalidatePath("/accounting/journals");
  revalidatePath(`/accounting/journals/${data.entryId}`);
  redirect(`/accounting/journals/${data.entryId}?updated=1`);
}

export async function postJournalEntry(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "acc.entries.post");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const entryId = uuid.safeParse(textField(form, "entryId"));
  if (!entryId.success) redirect("/accounting/journals?error=validation");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [entry] = await tx.select().from(clientJournalEntries)
      .where(eq(clientJournalEntries.id, entryId.data)).limit(1).for("update");
    if (!entry || entry.status !== "draft") throw new Error("القيد غير موجود أو ليس مسودة");
    const [year] = await tx.select().from(clientFiscalYears)
      .where(eq(clientFiscalYears.id, entry.fiscalYearId)).limit(1).for("update");
    if (!year || year.status !== "open" || entry.entryDate < year.startDate || entry.entryDate > year.endDate) {
      throw new Error("لا يمكن ترحيل القيد في سنة مالية مغلقة أو خارج تاريخها");
    }
    const lines = await tx.select({
      accountId: clientJournalLines.accountId, debit: clientJournalLines.debit,
      credit: clientJournalLines.credit,
    }).from(clientJournalLines).where(eq(clientJournalLines.entryId, entry.id)).orderBy(asc(clientJournalLines.lineNo));
    if (lines.length < 2) throw new Error("القيد يجب أن يحتوي على بندين على الأقل");
    const debit = lines.reduce((sum, line) => sum + toUnits(String(line.debit)), 0n);
    const credit = lines.reduce((sum, line) => sum + toUnits(String(line.credit)), 0n);
    if (debit <= 0n || debit !== credit) throw new Error("القيد غير متوازن");
    const accounts = await tx.select({
      id: clientChartAccounts.id, isActive: clientChartAccounts.isActive,
      isPostable: clientChartAccounts.isPostable,
    }).from(clientChartAccounts).where(and(
      eq(clientChartAccounts.clientId, entry.clientId),
      inArray(clientChartAccounts.id, [...new Set(lines.map((line) => line.accountId))]),
    ));
    if (accounts.length !== new Set(lines.map((line) => line.accountId)).size || accounts.some((account) => !account.isActive || !account.isPostable)) {
      throw new Error("القيد يتضمن حسابًا غير صالح للترحيل");
    }
    await tx.update(clientJournalEntries).set({
      status: "posted", postedBy: session.userId, postedAt: new Date(), updatedAt: new Date(),
    }).where(and(eq(clientJournalEntries.id, entry.id), eq(clientJournalEntries.status, "draft")));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: entry.clientId,
      entityType: "client_journal_entry", entityId: entry.id, action: "approve",
      before: { status: "draft" }, after: { status: "posted", entryNo: entry.entryNo, lineCount: lines.length },
    });
  });
  revalidatePath("/accounting/journals");
  revalidatePath(`/accounting/journals/${entryId.data}`);
  redirect("/accounting/journals?posted=1");
}


export async function closeFiscalYear(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "acc.periods.close");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({ yearId: uuid, closingAccountId: uuid }).safeParse({
    yearId: textField(form, "yearId"), closingAccountId: textField(form, "closingAccountId"),
  });
  if (!parsed.success) redirect("/accounting/fiscal-years?error=closing-validation");
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [year] = await tx.select().from(clientFiscalYears).where(eq(clientFiscalYears.id, parsed.data.yearId)).limit(1).for("update");
    if (!year || year.status !== "open") throw new Error("السنة المالية غير موجودة أو مغلقة بالفعل");
    const [closingAccount] = await tx.select({
      id: clientChartAccounts.id, accountType: clientChartAccounts.accountType,
      isActive: clientChartAccounts.isActive, isPostable: clientChartAccounts.isPostable,
    }).from(clientChartAccounts).where(and(
      eq(clientChartAccounts.id, parsed.data.closingAccountId),
      eq(clientChartAccounts.clientId, year.clientId),
    )).limit(1).for("update");
    if (!closingAccount || closingAccount.accountType !== "equity" || !closingAccount.isActive || !closingAccount.isPostable) {
      throw new Error("يجب اختيار حساب حقوق ملكية نشط وقابل للترحيل تابع للعميل");
    }
    const drafts = await tx.select({ id: clientJournalEntries.id }).from(clientJournalEntries)
      .where(and(eq(clientJournalEntries.fiscalYearId, year.id), eq(clientJournalEntries.status, "draft"))).limit(1);
    if (drafts.length) throw new Error("لا يمكن إقفال سنة مالية تحتوي على قيود مسودة");
    const previousClosings = await tx.select({ id: clientJournalEntries.id }).from(clientJournalEntries)
      .where(and(eq(clientJournalEntries.fiscalYearId, year.id), eq(clientJournalEntries.sourceType, "year_end_close"))).limit(1);
    if (previousClosings.length) throw new Error("يوجد قيد إقفال سابق لهذه السنة؛ راجع القيود قبل المتابعة");

    const movements = await tx.select({
      accountId: clientJournalLines.accountId, accountType: clientChartAccounts.accountType,
      currencyCode: clientJournalEntries.currencyCode, debit: clientJournalLines.debit, credit: clientJournalLines.credit,
    }).from(clientJournalLines)
      .innerJoin(clientJournalEntries, eq(clientJournalLines.entryId, clientJournalEntries.id))
      .innerJoin(clientChartAccounts, eq(clientJournalLines.accountId, clientChartAccounts.id))
      .where(and(
        eq(clientJournalEntries.fiscalYearId, year.id), eq(clientJournalEntries.status, "posted"),
        inArray(clientChartAccounts.accountType, ["revenue", "expense", "cost"]),
      ));
    const grouped = new Map<string, Map<string, { debit: bigint; credit: bigint }>>();
    for (const movement of movements) {
      const byAccount = grouped.get(movement.currencyCode) ?? new Map();
      const current = byAccount.get(movement.accountId) ?? { debit: 0n, credit: 0n };
      current.debit += toUnits(String(movement.debit));
      current.credit += toUnits(String(movement.credit));
      byAccount.set(movement.accountId, current);
      grouped.set(movement.currencyCode, byAccount);
    }
    for (const [currencyCode, byAccount] of grouped) {
      const closingLines: Array<{ accountId: string; debit: string; credit: string; description: string }> = [];
      let netDebit = 0n;
      for (const [accountId, balance] of byAccount) {
        const net = balance.debit - balance.credit;
        netDebit += net;
        if (net > 0n) closingLines.push({ accountId, debit: "0", credit: fromUnits(net), description: "إقفال حساب نتيجة النشاط" });
        else if (net < 0n) closingLines.push({ accountId, debit: fromUnits(-net), credit: "0", description: "إقفال حساب نتيجة النشاط" });
      }
      if (netDebit < 0n) closingLines.push({ accountId: closingAccount.id, debit: "0", credit: fromUnits(-netDebit), description: "ترحيل صافي ربح السنة إلى حقوق الملكية" });
      else if (netDebit > 0n) closingLines.push({ accountId: closingAccount.id, debit: fromUnits(netDebit), credit: "0", description: "ترحيل صافي خسارة السنة إلى حقوق الملكية" });
      if (closingLines.length < 2) continue;
      const entryId = randomUUID();
      const entryNo = `${year.code}-CLS-${String(year.nextEntryNumber).padStart(6, "0")}`;
      await tx.update(clientFiscalYears).set({ nextEntryNumber: year.nextEntryNumber + 1, updatedAt: new Date() }).where(eq(clientFiscalYears.id, year.id));
      year.nextEntryNumber += 1;
      await tx.insert(clientJournalEntries).values({
        id: entryId, clientId: year.clientId, fiscalYearId: year.id, entryNo,
        entryDate: year.endDate, description: `قيد إقفال نتائج السنة المالية ${year.name}`,
        currencyCode, status: "draft", sourceType: "year_end_close", sourceId: year.id,
        createdBy: session.userId,
      });
      await tx.insert(clientJournalLines).values(closingLines.map((line, index) => ({
        entryId, clientId: year.clientId, accountId: line.accountId, lineNo: index + 1,
        description: line.description, debit: line.debit, credit: line.credit,
      })));
      await tx.update(clientJournalEntries).set({
        status: "posted", postedBy: session.userId, postedAt: new Date(), updatedAt: new Date(),
      }).where(and(eq(clientJournalEntries.id, entryId), eq(clientJournalEntries.status, "draft")));
      await tx.insert(auditLogs).values({
        actorType: "internal", actorId: session.userId, clientId: year.clientId,
        entityType: "client_journal_entry", entityId: entryId, action: "approve",
        after: { entryNo, fiscalYearId: year.id, currencyCode, lineCount: closingLines.length, status: "posted" },
      });
    }
    await tx.update(clientFiscalYears).set({
      status: "closed", isCurrent: false, closedBy: session.userId, closedAt: new Date(), updatedAt: new Date(),
    }).where(and(eq(clientFiscalYears.id, year.id), eq(clientFiscalYears.status, "open")));
    await tx.insert(auditLogs).values({
      actorType: "internal", actorId: session.userId, clientId: year.clientId,
      entityType: "client_fiscal_year", entityId: year.id, action: "approve",
      before: { status: "open", isCurrent: year.isCurrent },
      after: { status: "closed", isCurrent: false, closingAccountId: closingAccount.id },
    });
  });
  revalidatePath("/accounting/fiscal-years");
  revalidatePath("/accounting/journals");
  revalidatePath("/accounting/reports/general-ledger");
  revalidatePath("/accounting/reports/trial-balance");
  revalidatePath("/accounting/reports/income-statement");
  redirect("/accounting/fiscal-years?closed=1");
}

export async function reverseJournalEntry(form: FormData) {
  const session = await getInternalSession();
  if (!session) redirect("/login");
  requirePermission(session, "acc.entries.reverse");
  if (!db) throw new Error("قاعدة البيانات غير متاحة");
  const parsed = z.object({ entryId: uuid, fiscalYearId: uuid, entryDate: isoDate, description: z.string().trim().min(2).max(2000) }).safeParse({
    entryId: textField(form, "entryId"), fiscalYearId: textField(form, "fiscalYearId"), entryDate: textField(form, "entryDate"), description: textField(form, "description"),
  });
  if (!parsed.success) redirect("/accounting/journals?error=reverse-validation");
  const reversalId = randomUUID();
  await withTenantScope(db, { userType: "internal" }, async (tx) => {
    const [original] = await tx.select().from(clientJournalEntries).where(eq(clientJournalEntries.id, parsed.data.entryId)).limit(1).for("update");
    if (!original || original.status !== "posted") throw new Error("لا يمكن عكس قيد غير مرحل");
    const [year] = await tx.select().from(clientFiscalYears).where(and(eq(clientFiscalYears.id, parsed.data.fiscalYearId), eq(clientFiscalYears.clientId, original.clientId))).limit(1).for("update");
    if (!year || year.status !== "open" || parsed.data.entryDate < year.startDate || parsed.data.entryDate > year.endDate) throw new Error("السنة المالية المختارة غير مفتوحة أو التاريخ خارج نطاقها");
    const existing = await tx.select({ id: clientJournalEntries.id }).from(clientJournalEntries).where(eq(clientJournalEntries.reversalOfId, original.id)).limit(1);
    if (existing.length) throw new Error("سبق إنشاء قيد عكسي لهذا القيد");
    const lines = await tx.select({ accountId: clientJournalLines.accountId, lineNo: clientJournalLines.lineNo, description: clientJournalLines.description, debit: clientJournalLines.debit, credit: clientJournalLines.credit })
      .from(clientJournalLines).where(eq(clientJournalLines.entryId, original.id)).orderBy(asc(clientJournalLines.lineNo));
    if (lines.length < 2) throw new Error("القيد الأصلي لا يحتوي بنودًا كافية للعكس");
    const entryNo = `${year.code}-${String(year.nextEntryNumber).padStart(6, "0")}`;
    await tx.update(clientFiscalYears).set({ nextEntryNumber: year.nextEntryNumber + 1, updatedAt: new Date() }).where(eq(clientFiscalYears.id, year.id));
    await tx.insert(clientJournalEntries).values({ id: reversalId, clientId: original.clientId, fiscalYearId: year.id, entryNo, entryDate: parsed.data.entryDate, description: parsed.data.description, currencyCode: original.currencyCode, status: "draft", reversalOfId: original.id, createdBy: session.userId });
    await tx.insert(clientJournalLines).values(lines.map((line, index) => ({ entryId: reversalId, clientId: original.clientId, accountId: line.accountId, lineNo: index + 1, description: line.description, debit: String(line.credit), credit: String(line.debit) })));
    await tx.update(clientJournalEntries).set({ status: "posted", postedBy: session.userId, postedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(clientJournalEntries.id, reversalId), eq(clientJournalEntries.status, "draft")));
    await tx.insert(auditLogs).values({ actorType: "internal", actorId: session.userId, clientId: original.clientId, entityType: "client_journal_entry", entityId: reversalId, action: "create", before: { originalEntryId: original.id, originalEntryNo: original.entryNo }, after: { reversalEntryNo: entryNo, status: "posted", fiscalYearId: year.id, lineCount: lines.length } });
  });
  revalidatePath("/accounting/journals");
  revalidatePath(`/accounting/journals/${parsed.data.entryId}`);
  redirect(`/accounting/journals/${reversalId}`);
}
