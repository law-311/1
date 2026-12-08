import { sql } from "drizzle-orm";
import {
  pgTable, pgEnum, uuid, text, varchar, boolean, timestamp, date, integer,
  numeric, bigint, jsonb, uniqueIndex, index, primaryKey, foreignKey, check,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const userStatus = pgEnum("user_status", ["active", "suspended", "archived"]);
export const clientStatus = pgEnum("client_status", ["lead", "active", "suspended", "terminated"]);
export const roleScope = pgEnum("role_scope", ["internal", "client"]);
export const contractStatus = pgEnum("contract_status", ["draft", "active", "expiring", "expired", "terminated", "renewed"]);
export const sessionUserType = pgEnum("session_user_type", ["internal", "client"]);
export const auditActorType = pgEnum("audit_actor_type", ["internal", "client", "system"]);
export const auditAction = pgEnum("audit_action", ["create", "update", "delete", "approve", "reject", "deliver", "login", "export", "download", "permission_change"]);

export const organizations = pgTable("organizations", {
  id: uuid("id").defaultRandom().primaryKey(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en"),
  legalForm: text("legal_form"),
  taxId: text("tax_id"),
  commercialRegNo: text("commercial_reg_no"),
  phone: text("phone"),
  email: text("email"),
  website: text("website"),
  addressGovernorate: text("address_governorate"),
  addressCity: text("address_city"),
  addressStreet: text("address_street"),
  fiscalYearStartMonth: integer("fiscal_year_start_month").notNull().default(1),
  defaultCurrency: varchar("default_currency", { length: 3 }).notNull().default("EGP"),
  timezone: text("timezone").notNull().default("Africa/Cairo"),
  ...timestamps,
});

export const departments = pgTable("departments", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  nameAr: text("name_ar").notNull(),
  managerId: uuid("manager_id"),
  isActive: boolean("is_active").notNull().default(true),
  ...timestamps,
}, (t) => [index("departments_active_name_idx").on(t.isActive, t.nameAr)]);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull().unique(),
  phone: text("phone"),
  passwordHash: text("password_hash").notNull(),
  departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
  jobTitle: text("job_title"),
  status: userStatus("status").notNull().default("active"),
  mustChangePassword: boolean("must_change_password").notNull().default(false),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  clientScope: uuid("client_scope").array(),
  ...timestamps,
}, (t) => [index("users_department_idx").on(t.departmentId)]);

export const roles = pgTable("roles", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  nameAr: text("name_ar").notNull(),
  scope: roleScope("scope").notNull(),
  isSystem: boolean("is_system").notNull().default(false),
  description: text("description"),
  ...timestamps,
});

export const permissions = pgTable("permissions", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  module: text("module").notNull(),
  action: text("action").notNull(),
  nameAr: text("name_ar").notNull(),
  description: text("description"),
});

export const rolePermissions = pgTable("role_permissions", {
  roleId: uuid("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
  permissionId: uuid("permission_id").notNull().references(() => permissions.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })]);

export const userRoles = pgTable("user_roles", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  roleId: uuid("role_id").notNull().references(() => roles.id, { onDelete: "restrict" }),
}, (t) => [primaryKey({ columns: [t.userId, t.roleId] })]);

export const clients = pgTable("clients", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  legalNameAr: text("legal_name_ar").notNull(),
  legalNameEn: text("legal_name_en"),
  tradeName: text("trade_name").notNull(),
  legalForm: text("legal_form").notNull(),
  activity: text("activity"),
  commercialRegNo: text("commercial_reg_no"),
  commercialRegExpiry: date("commercial_reg_expiry"),
  taxCardNo: text("tax_card_no"),
  taxRegNo: text("tax_reg_no"),
  vatRegNo: text("vat_reg_no"),
  taxOffice: text("tax_office"),
  addressGovernorate: text("address_governorate"),
  addressCity: text("address_city"),
  addressStreet: text("address_street"),
  phone: text("phone"),
  email: text("email"),
  website: text("website"),
  status: clientStatus("status").notNull().default("lead"),
  clientSince: date("client_since"),
  accountManagerId: uuid("account_manager_id").references(() => users.id, { onDelete: "set null" }),
  servicesSummary: text("services_summary"),
  internalNotes: text("internal_notes"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [index("clients_status_idx").on(t.status), index("clients_name_idx").on(t.legalNameAr)]);

export const clientUsers = pgTable("client_users", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  fullName: text("full_name").notNull(),
  username: text("username").notNull().unique(),
  email: text("email"),
  phone: text("phone"),
  passwordHash: text("password_hash").notNull(),
  isPrimary: boolean("is_primary").notNull().default(false),
  canViewInvoices: boolean("can_view_invoices").notNull().default(false),
  canUpload: boolean("can_upload").notNull().default(false),
  canViewCases: boolean("can_view_cases").notNull().default(false),
  status: text("status").notNull().default("active"),
  mustChangePassword: boolean("must_change_password").notNull().default(true),
  failedAttempts: integer("failed_attempts").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [index("client_users_client_idx").on(t.clientId)]);

export const services = pgTable("services", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: text("code").notNull().unique(),
  nameAr: text("name_ar").notNull(),
  departmentId: uuid("department_id").references(() => departments.id, { onDelete: "set null" }),
  description: text("description"),
  defaultPrice: numeric("default_price", { precision: 15, scale: 2 }),
  billingUnit: text("billing_unit").notNull().default("monthly"),
  isActive: boolean("is_active").notNull().default(true),
  ...timestamps,
});

export const contracts = pgTable("contracts", {
  id: uuid("id").defaultRandom().primaryKey(),
  contractNo: text("contract_no").notNull().unique(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  parentContractId: uuid("parent_contract_id"),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  status: contractStatus("status").notNull().default("draft"),
  scopeOfWork: text("scope_of_work").notNull(),
  deliverables: text("deliverables"),
  feesAmount: numeric("fees_amount", { precision: 15, scale: 2 }).notNull().default("0"),
  currency: varchar("currency", { length: 3 }).notNull().default("EGP"),
  paymentMethod: text("payment_method"),
  paymentFrequency: text("payment_frequency"),
  includedVisitsCount: integer("included_visits_count").notNull().default(0),
  extraVisitTerms: text("extra_visit_terms"),
  mutualObligations: text("mutual_obligations"),
  signedAt: date("signed_at"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  terminatedAt: timestamp("terminated_at", { withTimezone: true }),
  terminatedBy: uuid("terminated_by").references(() => users.id, { onDelete: "set null" }),
  terminationReason: text("termination_reason"),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [index("contracts_client_idx").on(t.clientId), index("contracts_status_idx").on(t.status), index("contracts_parent_contract_idx").on(t.parentContractId)]);

export const contractAnnexes = pgTable("contract_annexes", {
  id: uuid("id").defaultRandom().primaryKey(),
  annexNo: text("annex_no").notNull().unique(),
  contractId: uuid("contract_id").notNull().references(() => contracts.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  content: text("content").notNull(),
  status: text("status").notNull().default("draft"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [index("contract_annexes_contract_idx").on(t.contractId, t.createdAt)]);

export const contractServices = pgTable("contract_services", {
  id: uuid("id").defaultRandom().primaryKey(),
  contractId: uuid("contract_id").notNull().references(() => contracts.id, { onDelete: "cascade" }),
  serviceId: uuid("service_id").notNull().references(() => services.id, { onDelete: "restrict" }),
  feeAmount: numeric("fee_amount", { precision: 15, scale: 2 }).notNull().default("0"),
  quantity: numeric("quantity", { precision: 12, scale: 3 }).notNull().default("1"),
  scopeNote: text("scope_note"),
  isActive: boolean("is_active").notNull().default(true),
}, (t) => [uniqueIndex("contract_services_unique").on(t.contractId, t.serviceId)]);

export const documents = pgTable("documents", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").references(() => clients.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  category: text("category").notNull(),
  visibility: text("visibility").notNull().default("internal"),
  confidentiality: text("confidentiality").notNull().default("normal"),
  currentVersionId: uuid("current_version_id"),
  uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [index("documents_client_idx").on(t.clientId), uniqueIndex("documents_id_client_unique").on(t.id,t.clientId)]);

export const documentVersions = pgTable("document_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  documentId: uuid("document_id").notNull().references(() => documents.id, { onDelete: "cascade" }),
  versionNo: integer("version_no").notNull(),
  storageKey: text("storage_key").notNull(),
  originalName: text("original_name").notNull(),
  mimeType: text("mime_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  checksum: text("checksum").notNull(),
  uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("document_versions_no_unique").on(t.documentId, t.versionNo)]);

export const telegramFileRefs = pgTable("telegram_file_refs", {
  id: uuid("id").defaultRandom().primaryKey(),
  documentVersionId: uuid("document_version_id").notNull().unique().references(() => documentVersions.id, { onDelete: "restrict" }),
  chatId: text("chat_id").notNull(),
  messageId: bigint("message_id", { mode: "number" }).notNull(),
  fileId: text("file_id").notNull(),
  fileUniqueId: text("file_unique_id").notNull(),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  fileSize: bigint("file_size", { mode: "number" }).notNull(),
  checksum: text("checksum").notNull(),
  syncStatus: text("sync_status").notNull().default("synced"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("telegram_file_refs_message_unique").on(t.chatId, t.messageId),
  index("telegram_file_refs_unique_file_idx").on(t.fileUniqueId),
]);

export const telegramInbox = pgTable("telegram_inbox", {
  id: uuid("id").defaultRandom().primaryKey(),
  chatId: text("chat_id").notNull(),
  messageId: bigint("message_id", { mode: "number" }).notNull(),
  fileId: text("file_id").notNull(),
  fileUniqueId: text("file_unique_id").notNull(),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  fileSize: bigint("file_size", { mode: "number" }).notNull(),
  caption: text("caption"),
  messageDate: timestamp("message_date", { withTimezone: true }),
  rawUpdate: jsonb("raw_update").notNull(),
  status: text("status").notNull().default("pending_review"),
  documentId: uuid("document_id").references(() => documents.id, { onDelete: "set null" }),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
}, (t) => [
  uniqueIndex("telegram_inbox_message_unique").on(t.chatId, t.messageId),
  index("telegram_inbox_status_received_idx").on(t.status, t.receivedAt),
  index("telegram_inbox_unique_file_idx").on(t.fileUniqueId),
]);

export const sessions = pgTable("sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  userType: sessionUserType("user_type").notNull(),
  userId: uuid("user_id").notNull(),
  clientId: uuid("client_id"),
  tokenHash: text("token_hash").notNull().unique(),
  ip: text("ip"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [index("sessions_user_idx").on(t.userType, t.userId), index("sessions_expiry_idx").on(t.expiresAt)]);

export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").defaultRandom().primaryKey(),
  actorType: auditActorType("actor_type").notNull(),
  actorId: uuid("actor_id"),
  actorName: text("actor_name"),
  clientId: uuid("client_id"),
  entityType: text("entity_type").notNull(),
  entityId: uuid("entity_id"),
  action: auditAction("action").notNull(),
  before: jsonb("before"),
  after: jsonb("after"),
  ip: text("ip"),
  userAgent: text("user_agent"),
  ts: timestamp("ts", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("audit_entity_idx").on(t.entityType, t.entityId), index("audit_client_idx").on(t.clientId), index("audit_ts_idx").on(t.ts)]);


export const clientRequests = pgTable("client_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  requestNo: text("request_no").notNull().unique(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  subject: text("subject").notNull(),
  body: text("body").notNull(),
  department: text("department").notNull(),
  status: text("status").notNull().default("new"),
  createdByClientUserId: uuid("created_by_client_user_id").references(() => clientUsers.id, { onDelete: "set null" }),
  assignedTo: uuid("assigned_to").references(() => users.id, { onDelete: "set null" }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [index("client_requests_client_idx").on(t.clientId, t.createdAt), index("client_requests_status_idx").on(t.status, t.createdAt)]);

export const clientRequestMessages = pgTable("client_request_messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  requestId: uuid("request_id").notNull().references(() => clientRequests.id, { onDelete: "cascade" }),
  authorType: text("author_type").notNull(),
  authorId: uuid("author_id"),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("client_request_messages_request_idx").on(t.requestId, t.createdAt)]);


export const tasks = pgTable("tasks", {
  id: uuid("id").defaultRandom().primaryKey(),
  taskNo: text("task_no").notNull().unique(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  contractId: uuid("contract_id").notNull().references(() => contracts.id, { onDelete: "restrict" }),
  contractServiceId: uuid("contract_service_id").notNull().references(() => contractServices.id, { onDelete: "restrict" }),
  departmentId: uuid("department_id").notNull().references(() => departments.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  description: text("description").notNull(),
  assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
  reviewerId: uuid("reviewer_id").references(() => users.id, { onDelete: "set null" }),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  dueDate: date("due_date"),
  priority: text("priority").notNull().default("normal"),
  status: text("status").notNull().default("new"),
  clientVisible: boolean("client_visible").notNull().default(false),
  clientStatusLabel: text("client_status_label"),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [
  index("tasks_client_due_idx").on(t.clientId, t.dueDate),
  index("tasks_assignee_status_idx").on(t.assigneeId, t.status),
  index("tasks_department_status_idx").on(t.departmentId, t.status),
  index("tasks_contract_idx").on(t.contractId),
]);

export const taskStatusHistory = pgTable("task_status_history", {
  id: uuid("id").defaultRandom().primaryKey(),
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  note: text("note"),
  changedBy: uuid("changed_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("task_status_history_task_idx").on(t.taskId, t.createdAt)]);

export const taskDocuments = pgTable("task_documents", {
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  documentId: uuid("document_id").notNull().references(() => documents.id, { onDelete: "restrict" }),
  addedBy: uuid("added_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.taskId, t.documentId] })]);


export const legalCases = pgTable("legal_cases", {
  id: uuid("id").defaultRandom().primaryKey(),
  caseNo: text("case_no").notNull().unique(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  caseType: text("case_type").notNull(),
  court: text("court").notNull(),
  circuit: text("circuit"),
  caseNumber: text("case_number"),
  caseYear: integer("case_year"),
  subject: text("subject").notNull(),
  parties: text("parties"),
  status: text("status").notNull().default("open"),
  assignedLawyerId: uuid("assigned_lawyer_id").references(() => users.id, { onDelete: "set null" }),
  nextHearingAt: date("next_hearing_at"),
  sourceReference: text("source_reference"),
  clientVisible: boolean("client_visible").notNull().default(false),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  ...timestamps,
}, (t) => [
  uniqueIndex("legal_cases_id_client_unique").on(t.id,t.clientId),
  index("legal_cases_client_status_idx").on(t.clientId, t.status),
  index("legal_cases_lawyer_idx").on(t.assignedLawyerId, t.status),
  index("legal_cases_next_hearing_idx").on(t.nextHearingAt),
]);

export const legalHearings = pgTable("legal_hearings", {
  id: uuid("id").defaultRandom().primaryKey(),
  caseId: uuid("case_id").notNull().references(() => legalCases.id, { onDelete: "cascade" }),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  hearingDate: date("hearing_date").notNull(),
  hearingTime: text("hearing_time"),
  court: text("court").notNull(),
  circuit: text("circuit"),
  judge: text("judge"),
  purpose: text("purpose").notNull(),
  outcome: text("outcome").notNull().default("scheduled"),
  nextAction: text("next_action"),
  sourceReference: text("source_reference"),
  attendedBy: uuid("attended_by").references(() => users.id, { onDelete: "set null" }),
  notes: text("notes"),
  clientVisible: boolean("client_visible").notNull().default(false),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("legal_hearings_case_date_idx").on(t.caseId, t.hearingDate),
  index("legal_hearings_client_date_idx").on(t.clientId, t.hearingDate),
]);


export const legalCaseDocuments = pgTable("legal_case_documents", {
  id: uuid("id").defaultRandom().primaryKey(),
  caseId: uuid("case_id").notNull(),
  clientId: uuid("client_id").notNull(),
  documentId: uuid("document_id").notNull(),
  clientVisible: boolean("client_visible").notNull().default(false),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("legal_case_documents_case_document_unique").on(t.caseId,t.documentId),
  foreignKey({name:"legal_case_documents_case_fk",columns:[t.caseId,t.clientId],foreignColumns:[legalCases.id,legalCases.clientId]}).onDelete("cascade"),
  foreignKey({name:"legal_case_documents_document_fk",columns:[t.documentId,t.clientId],foreignColumns:[documents.id,documents.clientId]}).onDelete("restrict"),
  index("legal_case_documents_client_case_idx").on(t.clientId,t.caseId),
]);

export const clientFiscalYears = pgTable("client_fiscal_years", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  code: text("code").notNull(),
  name: text("name").notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  status: text("status").notNull().default("open"),
  isCurrent: boolean("is_current").notNull().default(false),
  nextEntryNumber: integer("next_entry_number").notNull().default(1),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  closedBy: uuid("closed_by").references(() => users.id, { onDelete: "restrict" }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_fiscal_years_client_code_unique").on(t.clientId, t.code),
  uniqueIndex("client_fiscal_years_id_client_unique").on(t.id, t.clientId),
  uniqueIndex("client_fiscal_years_one_current_idx").on(t.clientId).where(sql`${t.isCurrent} = true`),
  index("client_fiscal_years_client_dates_idx").on(t.clientId, t.startDate, t.endDate),
  check("client_fiscal_years_dates_check", sql`${t.startDate} <= ${t.endDate}`),
  check("client_fiscal_years_status_check", sql`${t.status} IN ('open','closed')`),
  check("client_fiscal_years_next_entry_number_check", sql`${t.nextEntryNumber} > 0`),
  check("client_fiscal_years_status_dates_check", sql`(${t.status} = 'open' AND ${t.closedAt} IS NULL AND ${t.closedBy} IS NULL) OR (${t.status} = 'closed' AND ${t.closedAt} IS NOT NULL AND ${t.closedBy} IS NOT NULL AND ${t.isCurrent} = false)`),
]);

export const clientChartAccounts = pgTable("client_chart_accounts", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  parentId: uuid("parent_id"),
  accountCode: text("account_code").notNull(),
  nameAr: text("name_ar").notNull(),
  nameEn: text("name_en"),
  accountType: text("account_type").notNull(),
  normalBalance: text("normal_balance").notNull(),
  isPostable: boolean("is_postable").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true),
  allowReconciliation: boolean("allow_reconciliation").notNull().default(false),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_chart_accounts_client_code_unique").on(t.clientId, t.accountCode),
  uniqueIndex("client_chart_accounts_id_client_unique").on(t.id, t.clientId),
  foreignKey({
    name: "client_chart_accounts_parent_fk",
    columns: [t.parentId, t.clientId],
    foreignColumns: [t.id, t.clientId],
  }).onDelete("restrict"),
  index("client_chart_accounts_client_parent_idx").on(t.clientId, t.parentId),
  index("client_chart_accounts_client_type_idx").on(t.clientId, t.accountType, t.isActive),
  check("client_chart_accounts_type_check", sql`${t.accountType} IN ('asset','liability','equity','revenue','expense','cost')`),
  check("client_chart_accounts_balance_check", sql`${t.normalBalance} IN ('debit','credit')`),
  check("client_chart_accounts_not_own_parent", sql`${t.parentId} IS NULL OR ${t.parentId} <> ${t.id}`),
]);

export const clientJournalEntries = pgTable("client_journal_entries", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  fiscalYearId: uuid("fiscal_year_id").notNull(),
  entryNo: text("entry_no").notNull(),
  entryDate: date("entry_date").notNull(),
  description: text("description").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).notNull().default("EGP"),
  status: text("status").notNull().default("draft"),
  sourceType: text("source_type"),
  sourceId: uuid("source_id"),
  reversalOfId: uuid("reversal_of_id"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  postedBy: uuid("posted_by").references(() => users.id, { onDelete: "restrict" }),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_journal_entries_number_unique").on(t.clientId, t.fiscalYearId, t.entryNo),
  uniqueIndex("client_journal_entries_id_client_unique").on(t.id, t.clientId),
  uniqueIndex("client_journal_entries_one_reversal").on(t.reversalOfId),
  foreignKey({
    name: "client_journal_entries_fiscal_year_fk",
    columns: [t.fiscalYearId, t.clientId],
    foreignColumns: [clientFiscalYears.id, clientFiscalYears.clientId],
  }).onDelete("restrict"),
  foreignKey({
    name: "client_journal_entries_reversal_fk",
    columns: [t.reversalOfId, t.clientId],
    foreignColumns: [t.id, t.clientId],
  }).onDelete("restrict"),
  index("client_journal_entries_client_date_idx").on(t.clientId, t.entryDate),
  index("client_journal_entries_year_status_idx").on(t.fiscalYearId, t.status, t.entryDate),
  check("client_journal_entries_status_check", sql`${t.status} IN ('draft','posted')`),
  check("client_journal_entries_posting_fields_check", sql`(${t.status} = 'draft' AND ${t.postedBy} IS NULL AND ${t.postedAt} IS NULL) OR (${t.status} = 'posted' AND ${t.postedBy} IS NOT NULL AND ${t.postedAt} IS NOT NULL)`),
  check("client_journal_entries_currency_check", sql`${t.currencyCode} ~ '^[A-Z]{3}$'`),
  check("client_journal_entries_not_self_reversal", sql`${t.reversalOfId} IS NULL OR ${t.reversalOfId} <> ${t.id}`),
]);

export const clientJournalLines = pgTable("client_journal_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  entryId: uuid("entry_id").notNull(),
  clientId: uuid("client_id").notNull(),
  accountId: uuid("account_id").notNull(),
  lineNo: integer("line_no").notNull(),
  description: text("description"),
  debit: numeric("debit", { precision: 20, scale: 4 }).notNull().default("0"),
  credit: numeric("credit", { precision: 20, scale: 4 }).notNull().default("0"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_journal_lines_entry_line_unique").on(t.entryId, t.lineNo),
  foreignKey({
    name: "client_journal_lines_entry_fk",
    columns: [t.entryId, t.clientId],
    foreignColumns: [clientJournalEntries.id, clientJournalEntries.clientId],
  }).onDelete("cascade"),
  foreignKey({
    name: "client_journal_lines_account_fk",
    columns: [t.accountId, t.clientId],
    foreignColumns: [clientChartAccounts.id, clientChartAccounts.clientId],
  }).onDelete("restrict"),
  index("client_journal_lines_client_account_idx").on(t.clientId, t.accountId),
  check("client_journal_lines_line_no_check", sql`${t.lineNo} > 0`),
  check("client_journal_lines_amounts_nonnegative_check", sql`${t.debit} >= 0 AND ${t.credit} >= 0`),
  check("client_journal_lines_one_side_check", sql`(${t.debit} > 0 AND ${t.credit} = 0) OR (${t.credit} > 0 AND ${t.debit} = 0)`),
]);

export const clientOpeningBalances = pgTable("client_opening_balances", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  fiscalYearId: uuid("fiscal_year_id").notNull(),
  accountId: uuid("account_id").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).notNull().default("EGP"),
  debit: numeric("debit", { precision: 20, scale: 4 }).notNull().default("0"),
  credit: numeric("credit", { precision: 20, scale: 4 }).notNull().default("0"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_opening_balances_year_account_currency_unique").on(t.fiscalYearId, t.accountId, t.currencyCode),
  foreignKey({
    name: "client_opening_balances_fiscal_year_fk",
    columns: [t.fiscalYearId, t.clientId],
    foreignColumns: [clientFiscalYears.id, clientFiscalYears.clientId],
  }).onDelete("restrict"),
  foreignKey({
    name: "client_opening_balances_account_fk",
    columns: [t.accountId, t.clientId],
    foreignColumns: [clientChartAccounts.id, clientChartAccounts.clientId],
  }).onDelete("restrict"),
  index("client_opening_balances_client_year_currency_idx").on(t.clientId, t.fiscalYearId, t.currencyCode),
  check("client_opening_balances_currency_check", sql`${t.currencyCode} ~ '^[A-Z]{3}
`),
  check("client_opening_balances_amounts_check", sql`${t.debit} >= 0 AND ${t.credit} >= 0`),
  check("client_opening_balances_one_side_check", sql`(${t.debit} > 0 AND ${t.credit} = 0) OR (${t.credit} > 0 AND ${t.debit} = 0)`),
]);


export const clientAccountingReportSnapshots = pgTable("client_accounting_report_snapshots", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull(),
  fiscalYearId: uuid("fiscal_year_id").notNull(),
  reportType: text("report_type").notNull(),
  currencyCode: varchar("currency_code",{length:3}).notNull(),
  title: text("title").notNull(),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  payload: jsonb("payload").notNull(),
  status: text("status").notNull().default("published"),
  generatedBy: uuid("generated_by").notNull().references(()=>users.id,{onDelete:"restrict"}),
  publishedAt: timestamp("published_at",{withTimezone:true}).notNull().defaultNow(),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},(t)=>[
  foreignKey({name:"client_accounting_report_snapshots_year_fk",columns:[t.fiscalYearId,t.clientId],foreignColumns:[clientFiscalYears.id,clientFiscalYears.clientId]}).onDelete("restrict"),
  index("client_accounting_report_snapshots_client_year_idx").on(t.clientId,t.fiscalYearId,t.reportType,t.currencyCode,t.publishedAt),
  check("client_accounting_report_snapshots_type_check",sql`${t.reportType} IN ('trial_balance','income_statement','balance_sheet')`),
  check("client_accounting_report_snapshots_currency_check",sql`${t.currencyCode} ~ '^[A-Z]{3}
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().unique().references(() => clients.id, { onDelete: "restrict" }),
  taxRegistrationNo: text("tax_registration_no"),
  vatRegistrationNo: text("vat_registration_no"),
  incomeTaxFileNo: text("income_tax_file_no"),
  payrollTaxFileNo: text("payroll_tax_file_no"),
  taxOffice: text("tax_office"),
  activityDescription: text("activity_description"),
  vatPeriod: text("vat_period").notNull().default("monthly"),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("client_tax_profiles_vat_period_check", sql`${t.vatPeriod} IN ('monthly','quarterly')`),
]);

export const clientTaxObligations = pgTable("client_tax_obligations", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  obligationType: text("obligation_type").notNull(),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  dueDate: date("due_date").notNull(),
  status: text("status").notNull().default("pending"),
  assignedTo: uuid("assigned_to").references(() => users.id, { onDelete: "set null" }),
  externalReference: text("external_reference"),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_tax_obligations_client_period_unique").on(t.clientId, t.obligationType, t.periodStart, t.periodEnd),
  uniqueIndex("client_tax_obligations_id_client_unique").on(t.id, t.clientId),
  index("client_tax_obligations_due_status_idx").on(t.dueDate, t.status),
  index("client_tax_obligations_client_idx").on(t.clientId, t.periodStart),
  check("client_tax_obligations_period_check", sql`${t.periodStart} <= ${t.periodEnd}`),
  check("client_tax_obligations_status_check", sql`${t.status} IN ('pending','in_progress','prepared','submitted','paid','overdue','cancelled')`),
  check("client_tax_obligations_type_check", sql`${t.obligationType} IN ('vat','corporate_income','payroll','withholding','stamp','other')`),
]);

export const clientTaxReturns = pgTable("client_tax_returns", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  obligationId: uuid("obligation_id"),
  returnType: text("return_type").notNull(),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  dueDate: date("due_date"),
  status: text("status").notNull().default("draft"),
  clientVisible: boolean("client_visible").notNull().default(false),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  publishedBy: uuid("published_by").references(() => users.id, { onDelete: "restrict" }),
  submissionChannel: text("submission_channel"),
  submissionReference: text("submission_reference"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  preparedBy: uuid("prepared_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "restrict" }),
  approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "restrict" }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_tax_returns_client_period_unique").on(t.clientId, t.returnType, t.periodStart, t.periodEnd),
  uniqueIndex("client_tax_returns_id_client_unique").on(t.id, t.clientId),
  foreignKey({
    name: "client_tax_returns_obligation_fk",
    columns: [t.obligationId, t.clientId],
    foreignColumns: [clientTaxObligations.id, clientTaxObligations.clientId],
  }).onDelete("restrict"),
  index("client_tax_returns_client_status_idx").on(t.clientId, t.status, t.periodStart),
  check("client_tax_returns_period_check", sql`${t.periodStart} <= ${t.periodEnd}`),
  check("client_tax_returns_status_check", sql`${t.status} IN ('draft','in_review','approved','submitted','rejected')`),
  check("client_tax_returns_visibility_check", sql`NOT ${t.clientVisible} OR ${t.status} IN ('approved','submitted')`),
  check("client_tax_returns_submission_check", sql`(${t.status} <> 'submitted') OR (${t.submittedAt} IS NOT NULL AND ${t.submissionReference} IS NOT NULL AND ${t.submissionChannel} IS NOT NULL)`),
  check("client_tax_returns_channel_check", sql`${t.submissionChannel} IS NULL OR ${t.submissionChannel} IN ('manual','official_portal')`),
]);

export const clientTaxReturnLines = pgTable("client_tax_return_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  returnId: uuid("return_id").notNull(),
  clientId: uuid("client_id").notNull(),
  lineNo: integer("line_no").notNull(),
  lineCode: text("line_code"),
  description: text("description").notNull(),
  taxableAmount: numeric("taxable_amount", { precision: 20, scale: 4 }).notNull().default("0"),
  taxRate: numeric("tax_rate", { precision: 8, scale: 4 }).notNull().default("0"),
  taxAmount: numeric("tax_amount", { precision: 20, scale: 4 }).notNull().default("0"),
  currencyCode: varchar("currency_code", { length: 3 }).notNull().default("EGP"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_tax_return_lines_return_line_unique").on(t.returnId, t.lineNo),
  foreignKey({
    name: "client_tax_return_lines_return_fk",
    columns: [t.returnId, t.clientId],
    foreignColumns: [clientTaxReturns.id, clientTaxReturns.clientId],
  }).onDelete("cascade"),
  index("client_tax_return_lines_client_idx").on(t.clientId, t.returnId),
  check("client_tax_return_lines_line_no_check", sql`${t.lineNo} > 0`),
  check("client_tax_return_lines_amounts_check", sql`${t.taxableAmount} >= 0 AND ${t.taxRate} >= 0 AND ${t.taxRate} <= 100 AND ${t.taxAmount} >= 0`),
  check("client_tax_return_lines_currency_check", sql`${t.currencyCode} ~ '^[A-Z]{3}$'`),
]);

export const clientTaxNotices = pgTable("client_tax_notices", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  authority: text("authority").notNull(),
  noticeType: text("notice_type").notNull(),
  referenceNo: text("reference_no"),
  issueDate: date("issue_date").notNull(),
  dueDate: date("due_date"),
  status: text("status").notNull().default("open"),
  assignedTo: uuid("assigned_to").references(() => users.id, { onDelete: "set null" }),
  responseNotes: text("response_notes"),
  sourceDocumentId: uuid("source_document_id").references(() => documents.id, { onDelete: "set null" }),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("client_tax_notices_client_status_idx").on(t.clientId, t.status, t.dueDate),
  check("client_tax_notices_status_check", sql`${t.status} IN ('open','in_progress','responded','closed')`),
]);


export const clientInvoices = pgTable("client_invoices", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  invoiceNo: text("invoice_no").notNull(),
  issueDate: date("issue_date").notNull(),
  dueDate: date("due_date").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).notNull().default("EGP"),
  subtotal: numeric("subtotal", { precision: 20, scale: 4 }).notNull().default("0"),
  taxAmount: numeric("tax_amount", { precision: 20, scale: 4 }).notNull().default("0"),
  totalAmount: numeric("total_amount", { precision: 20, scale: 4 }).notNull().default("0"),
  status: text("status").notNull().default("draft"),
  clientVisible: boolean("client_visible").notNull().default(false),
  issuedAt: timestamp("issued_at", { withTimezone: true }),
  approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "restrict" }),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_invoices_client_no_unique").on(t.clientId, t.invoiceNo),
  uniqueIndex("client_invoices_id_client_unique").on(t.id, t.clientId),
  index("client_invoices_client_status_date_idx").on(t.clientId, t.status, t.issueDate),
  check("client_invoices_currency_check", sql`${t.currencyCode} ~ '^[A-Z]{3}$'`),
  check("client_invoices_dates_check", sql`${t.issueDate} <= ${t.dueDate}`),
  check("client_invoices_amounts_check", sql`${t.subtotal} >= 0 AND ${t.taxAmount} >= 0 AND ${t.totalAmount} = ${t.subtotal} + ${t.taxAmount}`),
  check("client_invoices_status_check", sql`${t.status} IN ('draft','issued','partially_paid','partially_credited','credited','settled','paid','overdue','cancelled')`),
  check("client_invoices_visibility_check", sql`(${t.clientVisible} = false) OR (${t.status} IN ('issued','partially_paid','partially_credited','credited','settled','paid','overdue'))`),
]);

export const clientInvoiceLines = pgTable("client_invoice_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id").notNull(),
  clientId: uuid("client_id").notNull(),
  lineNo: integer("line_no").notNull(),
  description: text("description").notNull(),
  quantity: numeric("quantity", { precision: 14, scale: 4 }).notNull(),
  unitPrice: numeric("unit_price", { precision: 20, scale: 4 }).notNull(),
  taxRate: numeric("tax_rate", { precision: 8, scale: 4 }).notNull().default("0"),
  lineSubtotal: numeric("line_subtotal", { precision: 20, scale: 4 }).notNull(),
  taxAmount: numeric("tax_amount", { precision: 20, scale: 4 }).notNull(),
  lineTotal: numeric("line_total", { precision: 20, scale: 4 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_invoice_lines_invoice_line_unique").on(t.invoiceId, t.lineNo),
  foreignKey({
    name: "client_invoice_lines_invoice_fk",
    columns: [t.invoiceId, t.clientId],
    foreignColumns: [clientInvoices.id, clientInvoices.clientId],
  }).onDelete("cascade"),
  index("client_invoice_lines_client_invoice_idx").on(t.clientId, t.invoiceId),
  check("client_invoice_lines_line_no_check", sql`${t.lineNo} > 0`),
  check("client_invoice_lines_values_check", sql`${t.quantity} > 0 AND ${t.unitPrice} >= 0 AND ${t.taxRate} >= 0 AND ${t.taxRate} <= 100 AND ${t.lineSubtotal} >= 0 AND ${t.taxAmount} >= 0 AND ${t.lineTotal} = ${t.lineSubtotal} + ${t.taxAmount}`),
]);

export const clientInvoicePayments = pgTable("client_invoice_payments", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id").notNull(),
  clientId: uuid("client_id").notNull(),
  paymentDate: date("payment_date").notNull(),
  amount: numeric("amount", { precision: 20, scale: 4 }).notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).notNull(),
  method: text("method").notNull(),
  reference: text("reference"),
  status: text("status").notNull().default("confirmed"),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  foreignKey({
    name: "client_invoice_payments_invoice_fk",
    columns: [t.invoiceId, t.clientId],
    foreignColumns: [clientInvoices.id, clientInvoices.clientId],
  }).onDelete("restrict"),
  index("client_invoice_payments_invoice_idx").on(t.invoiceId, t.paymentDate),
  check("client_invoice_payments_amount_check", sql`${t.amount} > 0`),
  check("client_invoice_payments_currency_check", sql`${t.currencyCode} ~ '^[A-Z]{3}$'`),
  check("client_invoice_payments_method_check", sql`${t.method} IN ('cash','bank_transfer','card','cheque','other')`),
  check("client_invoice_payments_status_check", sql`${t.status} IN ('confirmed','reversed')`),
]);


export const clientCreditNotes = pgTable("client_credit_notes", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id").notNull(),
  clientId: uuid("client_id").notNull(),
  creditNo: text("credit_no").notNull(),
  issueDate: date("issue_date").notNull(),
  reason: text("reason").notNull(),
  subtotal: numeric("subtotal",{precision:20,scale:4}).notNull(),
  taxAmount: numeric("tax_amount",{precision:20,scale:4}).notNull().default("0"),
  totalAmount: numeric("total_amount",{precision:20,scale:4}).notNull(),
  status: text("status").notNull().default("draft"),
  clientVisible: boolean("client_visible").notNull().default(false),
  createdBy: uuid("created_by").notNull().references(()=>users.id,{onDelete:"restrict"}),
  issuedBy: uuid("issued_by").references(()=>users.id,{onDelete:"restrict"}),
  issuedAt: timestamp("issued_at",{withTimezone:true}),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
  updatedAt: timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
},(t)=>[
  uniqueIndex("client_credit_notes_client_no_unique").on(t.clientId,t.creditNo),
  uniqueIndex("client_credit_notes_id_client_unique").on(t.id,t.clientId),
  foreignKey({name:"client_credit_notes_invoice_fk",columns:[t.invoiceId,t.clientId],foreignColumns:[clientInvoices.id,clientInvoices.clientId]}).onDelete("restrict"),
  index("client_credit_notes_invoice_date_idx").on(t.invoiceId,t.issueDate),
  check("client_credit_notes_amounts_check",sql`${t.subtotal}>0 AND ${t.taxAmount}>=0 AND ${t.totalAmount}=${t.subtotal}+${t.taxAmount}`),
  check("client_credit_notes_status_check",sql`(${t.status}='draft' AND ${t.issuedBy} IS NULL AND ${t.issuedAt} IS NULL AND ${t.clientVisible}=false) OR (${t.status}='issued' AND ${t.issuedBy} IS NOT NULL AND ${t.issuedAt} IS NOT NULL)`),
]);
export const clientAccountingParties = pgTable("client_accounting_parties", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  partyCode: text("party_code").notNull(),
  partyType: text("party_type").notNull(),
  legalName: text("legal_name").notNull(),
  taxRegistrationNo: text("tax_registration_no"),
  commercialRegistrationNo: text("commercial_registration_no"),
  contactName: text("contact_name"),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  status: text("status").notNull().default("active"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_accounting_parties_client_code_unique").on(t.clientId, t.partyCode),
  uniqueIndex("client_accounting_parties_id_client_unique").on(t.id, t.clientId),
  index("client_accounting_parties_client_type_idx").on(t.clientId, t.partyType, t.status),
  check("client_accounting_parties_type_check", sql`${t.partyType} IN ('customer','supplier','both')`),
  check("client_accounting_parties_status_check", sql`${t.status} IN ('active','inactive')`),
]);

export const clientInventoryItems = pgTable("client_inventory_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  sku: text("sku").notNull(),
  name: text("name").notNull(),
  unit: text("unit").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).notNull().default("EGP"),
  reorderLevel: numeric("reorder_level", { precision: 20, scale: 4 }).notNull().default("0"),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_inventory_items_client_sku_unique").on(t.clientId, t.sku),
  uniqueIndex("client_inventory_items_id_client_unique").on(t.id, t.clientId),
  index("client_inventory_items_client_active_idx").on(t.clientId, t.isActive),
  check("client_inventory_items_reorder_check", sql`${t.reorderLevel} >= 0`),
]);

export const clientPurchaseInvoices = pgTable("client_purchase_invoices", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  supplierId: uuid("supplier_id").notNull(),
  invoiceNo: text("invoice_no").notNull(),
  supplierInvoiceNo: text("supplier_invoice_no"),
  invoiceDate: date("invoice_date").notNull(),
  dueDate: date("due_date"),
  currencyCode: varchar("currency_code", { length: 3 }).notNull(),
  subtotal: numeric("subtotal", { precision: 20, scale: 4 }).notNull(),
  taxAmount: numeric("tax_amount", { precision: 20, scale: 4 }).notNull().default("0"),
  totalAmount: numeric("total_amount", { precision: 20, scale: 4 }).notNull(),
  status: text("status").notNull().default("draft"),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  postedBy: uuid("posted_by").references(() => users.id, { onDelete: "restrict" }),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_purchase_invoices_client_no_unique").on(t.clientId,t.invoiceNo),
  uniqueIndex("client_purchase_invoices_supplier_no_unique").on(t.clientId,t.supplierId,t.supplierInvoiceNo).where(sql`${t.supplierInvoiceNo} IS NOT NULL`),
  uniqueIndex("client_purchase_invoices_id_client_unique").on(t.id,t.clientId),
  foreignKey({name:"client_purchase_invoices_supplier_fk",columns:[t.supplierId,t.clientId],foreignColumns:[clientAccountingParties.id,clientAccountingParties.clientId]}).onDelete("restrict"),
  index("client_purchase_invoices_client_status_date_idx").on(t.clientId,t.status,t.invoiceDate),
  check("client_purchase_invoices_currency_check",sql`${t.currencyCode} ~ '^[A-Z]{3}
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull(),
  itemId: uuid("item_id").notNull(),
  movementType: text("movement_type").notNull(),
  movementDate: date("movement_date").notNull(),
  quantity: numeric("quantity", { precision: 20, scale: 4 }).notNull(),
  unitCost: numeric("unit_cost", { precision: 20, scale: 4 }).notNull().default("0"),
  reference: text("reference"),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  foreignKey({
    name: "client_inventory_movements_item_fk",
    columns: [t.itemId, t.clientId],
    foreignColumns: [clientInventoryItems.id, clientInventoryItems.clientId],
  }).onDelete("restrict"),
  index("client_inventory_movements_client_item_date_idx").on(t.clientId, t.itemId, t.movementDate),
  check("client_inventory_movements_type_check", sql`${t.movementType} IN ('in','out','adjustment')`),
  check("client_inventory_movements_quantity_check", sql`(${t.movementType} IN ('in','out') AND ${t.quantity} > 0) OR (${t.movementType} = 'adjustment' AND ${t.quantity} <> 0)`),
  check("client_inventory_movements_cost_check", sql`${t.unitCost} >= 0`),
]);


export const clientAccountingAccountMappings = pgTable("client_accounting_account_mappings", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  mappingType: text("mapping_type").notNull(),
  accountId: uuid("account_id").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_accounting_account_mappings_client_type_unique").on(t.clientId, t.mappingType),
  foreignKey({
    name: "client_accounting_account_mappings_account_fk",
    columns: [t.accountId, t.clientId],
    foreignColumns: [clientChartAccounts.id, clientChartAccounts.clientId],
  }).onDelete("restrict"),
  check("client_accounting_account_mappings_mapping_type_check", sql`${t.mappingType} IN ('receivable','sales_revenue','output_tax','payment_cash','payment_bank_transfer','payment_card','payment_cheque','payment_other','inventory_asset','inventory_offset','cost_of_goods_sold','inventory_adjustment','input_tax','accounts_payable')`),
]);
`),
  check("client_purchase_invoices_amounts_check",sql`${t.subtotal} > 0 AND ${t.taxAmount} >= 0 AND ${t.totalAmount} = ${t.subtotal} + ${t.taxAmount}`),
  check("client_purchase_invoices_dates_check",sql`${t.dueDate} IS NULL OR ${t.invoiceDate} <= ${t.dueDate}`),
  check("client_purchase_invoices_status_check",sql`(${t.status} = 'draft' AND ${t.postedBy} IS NULL AND ${t.postedAt} IS NULL) OR (${t.status} IN ('posted','partially_paid','paid') AND ${t.postedBy} IS NOT NULL AND ${t.postedAt} IS NOT NULL)`),
]);

export const clientPurchaseInvoiceLines = pgTable("client_purchase_invoice_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id").notNull(),
  clientId: uuid("client_id").notNull(),
  itemId: uuid("item_id").notNull(),
  lineNo: integer("line_no").notNull(),
  description: text("description").notNull(),
  quantity: numeric("quantity",{precision:20,scale:4}).notNull(),
  unitCost: numeric("unit_cost",{precision:20,scale:4}).notNull(),
  taxRate: numeric("tax_rate",{precision:8,scale:4}).notNull().default("0"),
  lineSubtotal: numeric("line_subtotal",{precision:20,scale:4}).notNull(),
  taxAmount: numeric("tax_amount",{precision:20,scale:4}).notNull(),
  lineTotal: numeric("line_total",{precision:20,scale:4}).notNull(),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_purchase_invoice_lines_invoice_line_unique").on(t.invoiceId,t.lineNo),
  foreignKey({name:"client_purchase_invoice_lines_invoice_fk",columns:[t.invoiceId,t.clientId],foreignColumns:[clientPurchaseInvoices.id,clientPurchaseInvoices.clientId]}).onDelete("cascade"),
  foreignKey({name:"client_purchase_invoice_lines_item_fk",columns:[t.itemId,t.clientId],foreignColumns:[clientInventoryItems.id,clientInventoryItems.clientId]}).onDelete("restrict"),
  index("client_purchase_invoice_lines_client_item_idx").on(t.clientId,t.itemId),
  check("client_purchase_invoice_lines_values_check",sql`${t.lineNo}>0 AND ${t.quantity}>0 AND ${t.unitCost}>=0 AND ${t.taxRate}>=0 AND ${t.taxRate}<=100 AND ${t.lineSubtotal}>=0 AND ${t.taxAmount}>=0 AND ${t.lineTotal}=${t.lineSubtotal}+${t.taxAmount}`),
]);

export const clientPurchaseInvoicePayments = pgTable("client_purchase_invoice_payments", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id").notNull(),
  clientId: uuid("client_id").notNull(),
  paymentDate: date("payment_date").notNull(),
  amount: numeric("amount",{precision:20,scale:4}).notNull(),
  currencyCode: varchar("currency_code",{length:3}).notNull(),
  method: text("method").notNull(),
  reference: text("reference"),
  status: text("status").notNull().default("confirmed"),
  recordedBy: uuid("recorded_by").notNull().references(()=>users.id,{onDelete:"restrict"}),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},(t)=>[
  foreignKey({name:"client_purchase_invoice_payments_invoice_fk",columns:[t.invoiceId,t.clientId],foreignColumns:[clientPurchaseInvoices.id,clientPurchaseInvoices.clientId]}).onDelete("restrict"),
  index("client_purchase_invoice_payments_invoice_idx").on(t.invoiceId,t.paymentDate),
  check("client_purchase_invoice_payments_amount_check",sql`${t.amount}>0`),
  check("client_purchase_invoice_payments_currency_check",sql`${t.currencyCode} ~ '^[A-Z]{3}
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull(),
  itemId: uuid("item_id").notNull(),
  movementType: text("movement_type").notNull(),
  movementDate: date("movement_date").notNull(),
  quantity: numeric("quantity", { precision: 20, scale: 4 }).notNull(),
  unitCost: numeric("unit_cost", { precision: 20, scale: 4 }).notNull().default("0"),
  reference: text("reference"),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  foreignKey({
    name: "client_inventory_movements_item_fk",
    columns: [t.itemId, t.clientId],
    foreignColumns: [clientInventoryItems.id, clientInventoryItems.clientId],
  }).onDelete("restrict"),
  index("client_inventory_movements_client_item_date_idx").on(t.clientId, t.itemId, t.movementDate),
  check("client_inventory_movements_type_check", sql`${t.movementType} IN ('in','out','adjustment')`),
  check("client_inventory_movements_quantity_check", sql`(${t.movementType} IN ('in','out') AND ${t.quantity} > 0) OR (${t.movementType} = 'adjustment' AND ${t.quantity} <> 0)`),
  check("client_inventory_movements_cost_check", sql`${t.unitCost} >= 0`),
]);


export const clientAccountingAccountMappings = pgTable("client_accounting_account_mappings", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  mappingType: text("mapping_type").notNull(),
  accountId: uuid("account_id").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_accounting_account_mappings_client_type_unique").on(t.clientId, t.mappingType),
  foreignKey({
    name: "client_accounting_account_mappings_account_fk",
    columns: [t.accountId, t.clientId],
    foreignColumns: [clientChartAccounts.id, clientChartAccounts.clientId],
  }).onDelete("restrict"),
  check("client_accounting_account_mappings_type_check", sql`${t.mappingType} IN ('receivable','sales_revenue','output_tax','payment_cash','payment_bank_transfer','payment_card','payment_cheque','payment_other','inventory_asset','inventory_offset','cost_of_goods_sold','inventory_adjustment')`),
]);
`),
  check("client_purchase_invoice_payments_method_check",sql`${t.method} IN ('cash','bank_transfer','card','cheque','other')`),
  check("client_purchase_invoice_payments_status_check",sql`${t.status} IN ('confirmed','reversed')`),
]);

export const clientInventoryMovements = pgTable("client_inventory_movements", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull(),
  itemId: uuid("item_id").notNull(),
  movementType: text("movement_type").notNull(),
  movementDate: date("movement_date").notNull(),
  quantity: numeric("quantity", { precision: 20, scale: 4 }).notNull(),
  unitCost: numeric("unit_cost", { precision: 20, scale: 4 }).notNull().default("0"),
  reference: text("reference"),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  foreignKey({
    name: "client_inventory_movements_item_fk",
    columns: [t.itemId, t.clientId],
    foreignColumns: [clientInventoryItems.id, clientInventoryItems.clientId],
  }).onDelete("restrict"),
  index("client_inventory_movements_client_item_date_idx").on(t.clientId, t.itemId, t.movementDate),
  check("client_inventory_movements_type_check", sql`${t.movementType} IN ('in','out','adjustment')`),
  check("client_inventory_movements_quantity_check", sql`(${t.movementType} IN ('in','out') AND ${t.quantity} > 0) OR (${t.movementType} = 'adjustment' AND ${t.quantity} <> 0)`),
  check("client_inventory_movements_cost_check", sql`${t.unitCost} >= 0`),
]);


export const clientAccountingAccountMappings = pgTable("client_accounting_account_mappings", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  mappingType: text("mapping_type").notNull(),
  accountId: uuid("account_id").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_accounting_account_mappings_client_type_unique").on(t.clientId, t.mappingType),
  foreignKey({
    name: "client_accounting_account_mappings_account_fk",
    columns: [t.accountId, t.clientId],
    foreignColumns: [clientChartAccounts.id, clientChartAccounts.clientId],
  }).onDelete("restrict"),
  check("client_accounting_account_mappings_type_check", sql`${t.mappingType} IN ('receivable','sales_revenue','output_tax','payment_cash','payment_bank_transfer','payment_card','payment_cheque','payment_other','inventory_asset','inventory_offset','cost_of_goods_sold','inventory_adjustment')`),
]);
`),
  check("client_accounting_report_snapshots_status_check",sql`${t.status} IN ('published','withdrawn')`),
]);
export const clientTaxProfiles = pgTable("client_tax_profiles", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().unique().references(() => clients.id, { onDelete: "restrict" }),
  taxRegistrationNo: text("tax_registration_no"),
  vatRegistrationNo: text("vat_registration_no"),
  incomeTaxFileNo: text("income_tax_file_no"),
  payrollTaxFileNo: text("payroll_tax_file_no"),
  taxOffice: text("tax_office"),
  activityDescription: text("activity_description"),
  vatPeriod: text("vat_period").notNull().default("monthly"),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("client_tax_profiles_vat_period_check", sql`${t.vatPeriod} IN ('monthly','quarterly')`),
]);

export const clientTaxObligations = pgTable("client_tax_obligations", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  obligationType: text("obligation_type").notNull(),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  dueDate: date("due_date").notNull(),
  status: text("status").notNull().default("pending"),
  assignedTo: uuid("assigned_to").references(() => users.id, { onDelete: "set null" }),
  externalReference: text("external_reference"),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_tax_obligations_client_period_unique").on(t.clientId, t.obligationType, t.periodStart, t.periodEnd),
  uniqueIndex("client_tax_obligations_id_client_unique").on(t.id, t.clientId),
  index("client_tax_obligations_due_status_idx").on(t.dueDate, t.status),
  index("client_tax_obligations_client_idx").on(t.clientId, t.periodStart),
  check("client_tax_obligations_period_check", sql`${t.periodStart} <= ${t.periodEnd}`),
  check("client_tax_obligations_status_check", sql`${t.status} IN ('pending','in_progress','prepared','submitted','paid','overdue','cancelled')`),
  check("client_tax_obligations_type_check", sql`${t.obligationType} IN ('vat','corporate_income','payroll','withholding','stamp','other')`),
]);

export const clientTaxReturns = pgTable("client_tax_returns", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  obligationId: uuid("obligation_id"),
  returnType: text("return_type").notNull(),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  dueDate: date("due_date"),
  status: text("status").notNull().default("draft"),
  clientVisible: boolean("client_visible").notNull().default(false),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  publishedBy: uuid("published_by").references(() => users.id, { onDelete: "restrict" }),
  submissionChannel: text("submission_channel"),
  submissionReference: text("submission_reference"),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  preparedBy: uuid("prepared_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "restrict" }),
  approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "restrict" }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_tax_returns_client_period_unique").on(t.clientId, t.returnType, t.periodStart, t.periodEnd),
  uniqueIndex("client_tax_returns_id_client_unique").on(t.id, t.clientId),
  foreignKey({
    name: "client_tax_returns_obligation_fk",
    columns: [t.obligationId, t.clientId],
    foreignColumns: [clientTaxObligations.id, clientTaxObligations.clientId],
  }).onDelete("restrict"),
  index("client_tax_returns_client_status_idx").on(t.clientId, t.status, t.periodStart),
  check("client_tax_returns_period_check", sql`${t.periodStart} <= ${t.periodEnd}`),
  check("client_tax_returns_status_check", sql`${t.status} IN ('draft','in_review','approved','submitted','rejected')`),
  check("client_tax_returns_visibility_check", sql`NOT ${t.clientVisible} OR ${t.status} IN ('approved','submitted')`),
  check("client_tax_returns_submission_check", sql`(${t.status} <> 'submitted') OR (${t.submittedAt} IS NOT NULL AND ${t.submissionReference} IS NOT NULL AND ${t.submissionChannel} IS NOT NULL)`),
  check("client_tax_returns_channel_check", sql`${t.submissionChannel} IS NULL OR ${t.submissionChannel} IN ('manual','official_portal')`),
]);

export const clientTaxReturnLines = pgTable("client_tax_return_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  returnId: uuid("return_id").notNull(),
  clientId: uuid("client_id").notNull(),
  lineNo: integer("line_no").notNull(),
  lineCode: text("line_code"),
  description: text("description").notNull(),
  taxableAmount: numeric("taxable_amount", { precision: 20, scale: 4 }).notNull().default("0"),
  taxRate: numeric("tax_rate", { precision: 8, scale: 4 }).notNull().default("0"),
  taxAmount: numeric("tax_amount", { precision: 20, scale: 4 }).notNull().default("0"),
  currencyCode: varchar("currency_code", { length: 3 }).notNull().default("EGP"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_tax_return_lines_return_line_unique").on(t.returnId, t.lineNo),
  foreignKey({
    name: "client_tax_return_lines_return_fk",
    columns: [t.returnId, t.clientId],
    foreignColumns: [clientTaxReturns.id, clientTaxReturns.clientId],
  }).onDelete("cascade"),
  index("client_tax_return_lines_client_idx").on(t.clientId, t.returnId),
  check("client_tax_return_lines_line_no_check", sql`${t.lineNo} > 0`),
  check("client_tax_return_lines_amounts_check", sql`${t.taxableAmount} >= 0 AND ${t.taxRate} >= 0 AND ${t.taxRate} <= 100 AND ${t.taxAmount} >= 0`),
  check("client_tax_return_lines_currency_check", sql`${t.currencyCode} ~ '^[A-Z]{3}$'`),
]);

export const clientTaxNotices = pgTable("client_tax_notices", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  authority: text("authority").notNull(),
  noticeType: text("notice_type").notNull(),
  referenceNo: text("reference_no"),
  issueDate: date("issue_date").notNull(),
  dueDate: date("due_date"),
  status: text("status").notNull().default("open"),
  assignedTo: uuid("assigned_to").references(() => users.id, { onDelete: "set null" }),
  responseNotes: text("response_notes"),
  sourceDocumentId: uuid("source_document_id").references(() => documents.id, { onDelete: "set null" }),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index("client_tax_notices_client_status_idx").on(t.clientId, t.status, t.dueDate),
  check("client_tax_notices_status_check", sql`${t.status} IN ('open','in_progress','responded','closed')`),
]);


export const clientInvoices = pgTable("client_invoices", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  invoiceNo: text("invoice_no").notNull(),
  issueDate: date("issue_date").notNull(),
  dueDate: date("due_date").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).notNull().default("EGP"),
  subtotal: numeric("subtotal", { precision: 20, scale: 4 }).notNull().default("0"),
  taxAmount: numeric("tax_amount", { precision: 20, scale: 4 }).notNull().default("0"),
  totalAmount: numeric("total_amount", { precision: 20, scale: 4 }).notNull().default("0"),
  status: text("status").notNull().default("draft"),
  clientVisible: boolean("client_visible").notNull().default(false),
  issuedAt: timestamp("issued_at", { withTimezone: true }),
  approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "restrict" }),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_invoices_client_no_unique").on(t.clientId, t.invoiceNo),
  uniqueIndex("client_invoices_id_client_unique").on(t.id, t.clientId),
  index("client_invoices_client_status_date_idx").on(t.clientId, t.status, t.issueDate),
  check("client_invoices_currency_check", sql`${t.currencyCode} ~ '^[A-Z]{3}$'`),
  check("client_invoices_dates_check", sql`${t.issueDate} <= ${t.dueDate}`),
  check("client_invoices_amounts_check", sql`${t.subtotal} >= 0 AND ${t.taxAmount} >= 0 AND ${t.totalAmount} = ${t.subtotal} + ${t.taxAmount}`),
  check("client_invoices_status_check", sql`${t.status} IN ('draft','issued','partially_paid','partially_credited','credited','settled','paid','overdue','cancelled')`),
  check("client_invoices_visibility_check", sql`(${t.clientVisible} = false) OR (${t.status} IN ('issued','partially_paid','partially_credited','credited','settled','paid','overdue'))`),
]);

export const clientInvoiceLines = pgTable("client_invoice_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id").notNull(),
  clientId: uuid("client_id").notNull(),
  lineNo: integer("line_no").notNull(),
  description: text("description").notNull(),
  quantity: numeric("quantity", { precision: 14, scale: 4 }).notNull(),
  unitPrice: numeric("unit_price", { precision: 20, scale: 4 }).notNull(),
  taxRate: numeric("tax_rate", { precision: 8, scale: 4 }).notNull().default("0"),
  lineSubtotal: numeric("line_subtotal", { precision: 20, scale: 4 }).notNull(),
  taxAmount: numeric("tax_amount", { precision: 20, scale: 4 }).notNull(),
  lineTotal: numeric("line_total", { precision: 20, scale: 4 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_invoice_lines_invoice_line_unique").on(t.invoiceId, t.lineNo),
  foreignKey({
    name: "client_invoice_lines_invoice_fk",
    columns: [t.invoiceId, t.clientId],
    foreignColumns: [clientInvoices.id, clientInvoices.clientId],
  }).onDelete("cascade"),
  index("client_invoice_lines_client_invoice_idx").on(t.clientId, t.invoiceId),
  check("client_invoice_lines_line_no_check", sql`${t.lineNo} > 0`),
  check("client_invoice_lines_values_check", sql`${t.quantity} > 0 AND ${t.unitPrice} >= 0 AND ${t.taxRate} >= 0 AND ${t.taxRate} <= 100 AND ${t.lineSubtotal} >= 0 AND ${t.taxAmount} >= 0 AND ${t.lineTotal} = ${t.lineSubtotal} + ${t.taxAmount}`),
]);

export const clientInvoicePayments = pgTable("client_invoice_payments", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id").notNull(),
  clientId: uuid("client_id").notNull(),
  paymentDate: date("payment_date").notNull(),
  amount: numeric("amount", { precision: 20, scale: 4 }).notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).notNull(),
  method: text("method").notNull(),
  reference: text("reference"),
  status: text("status").notNull().default("confirmed"),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  foreignKey({
    name: "client_invoice_payments_invoice_fk",
    columns: [t.invoiceId, t.clientId],
    foreignColumns: [clientInvoices.id, clientInvoices.clientId],
  }).onDelete("restrict"),
  index("client_invoice_payments_invoice_idx").on(t.invoiceId, t.paymentDate),
  check("client_invoice_payments_amount_check", sql`${t.amount} > 0`),
  check("client_invoice_payments_currency_check", sql`${t.currencyCode} ~ '^[A-Z]{3}$'`),
  check("client_invoice_payments_method_check", sql`${t.method} IN ('cash','bank_transfer','card','cheque','other')`),
  check("client_invoice_payments_status_check", sql`${t.status} IN ('confirmed','reversed')`),
]);


export const clientCreditNotes = pgTable("client_credit_notes", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id").notNull(),
  clientId: uuid("client_id").notNull(),
  creditNo: text("credit_no").notNull(),
  issueDate: date("issue_date").notNull(),
  reason: text("reason").notNull(),
  subtotal: numeric("subtotal",{precision:20,scale:4}).notNull(),
  taxAmount: numeric("tax_amount",{precision:20,scale:4}).notNull().default("0"),
  totalAmount: numeric("total_amount",{precision:20,scale:4}).notNull(),
  status: text("status").notNull().default("draft"),
  clientVisible: boolean("client_visible").notNull().default(false),
  createdBy: uuid("created_by").notNull().references(()=>users.id,{onDelete:"restrict"}),
  issuedBy: uuid("issued_by").references(()=>users.id,{onDelete:"restrict"}),
  issuedAt: timestamp("issued_at",{withTimezone:true}),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
  updatedAt: timestamp("updated_at",{withTimezone:true}).notNull().defaultNow(),
},(t)=>[
  uniqueIndex("client_credit_notes_client_no_unique").on(t.clientId,t.creditNo),
  uniqueIndex("client_credit_notes_id_client_unique").on(t.id,t.clientId),
  foreignKey({name:"client_credit_notes_invoice_fk",columns:[t.invoiceId,t.clientId],foreignColumns:[clientInvoices.id,clientInvoices.clientId]}).onDelete("restrict"),
  index("client_credit_notes_invoice_date_idx").on(t.invoiceId,t.issueDate),
  check("client_credit_notes_amounts_check",sql`${t.subtotal}>0 AND ${t.taxAmount}>=0 AND ${t.totalAmount}=${t.subtotal}+${t.taxAmount}`),
  check("client_credit_notes_status_check",sql`(${t.status}='draft' AND ${t.issuedBy} IS NULL AND ${t.issuedAt} IS NULL AND ${t.clientVisible}=false) OR (${t.status}='issued' AND ${t.issuedBy} IS NOT NULL AND ${t.issuedAt} IS NOT NULL)`),
]);
export const clientAccountingParties = pgTable("client_accounting_parties", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  partyCode: text("party_code").notNull(),
  partyType: text("party_type").notNull(),
  legalName: text("legal_name").notNull(),
  taxRegistrationNo: text("tax_registration_no"),
  commercialRegistrationNo: text("commercial_registration_no"),
  contactName: text("contact_name"),
  phone: text("phone"),
  email: text("email"),
  address: text("address"),
  status: text("status").notNull().default("active"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_accounting_parties_client_code_unique").on(t.clientId, t.partyCode),
  uniqueIndex("client_accounting_parties_id_client_unique").on(t.id, t.clientId),
  index("client_accounting_parties_client_type_idx").on(t.clientId, t.partyType, t.status),
  check("client_accounting_parties_type_check", sql`${t.partyType} IN ('customer','supplier','both')`),
  check("client_accounting_parties_status_check", sql`${t.status} IN ('active','inactive')`),
]);

export const clientInventoryItems = pgTable("client_inventory_items", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  sku: text("sku").notNull(),
  name: text("name").notNull(),
  unit: text("unit").notNull(),
  currencyCode: varchar("currency_code", { length: 3 }).notNull().default("EGP"),
  reorderLevel: numeric("reorder_level", { precision: 20, scale: 4 }).notNull().default("0"),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_inventory_items_client_sku_unique").on(t.clientId, t.sku),
  uniqueIndex("client_inventory_items_id_client_unique").on(t.id, t.clientId),
  index("client_inventory_items_client_active_idx").on(t.clientId, t.isActive),
  check("client_inventory_items_reorder_check", sql`${t.reorderLevel} >= 0`),
]);

export const clientPurchaseInvoices = pgTable("client_purchase_invoices", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  supplierId: uuid("supplier_id").notNull(),
  invoiceNo: text("invoice_no").notNull(),
  supplierInvoiceNo: text("supplier_invoice_no"),
  invoiceDate: date("invoice_date").notNull(),
  dueDate: date("due_date"),
  currencyCode: varchar("currency_code", { length: 3 }).notNull(),
  subtotal: numeric("subtotal", { precision: 20, scale: 4 }).notNull(),
  taxAmount: numeric("tax_amount", { precision: 20, scale: 4 }).notNull().default("0"),
  totalAmount: numeric("total_amount", { precision: 20, scale: 4 }).notNull(),
  status: text("status").notNull().default("draft"),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  postedBy: uuid("posted_by").references(() => users.id, { onDelete: "restrict" }),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_purchase_invoices_client_no_unique").on(t.clientId,t.invoiceNo),
  uniqueIndex("client_purchase_invoices_supplier_no_unique").on(t.clientId,t.supplierId,t.supplierInvoiceNo).where(sql`${t.supplierInvoiceNo} IS NOT NULL`),
  uniqueIndex("client_purchase_invoices_id_client_unique").on(t.id,t.clientId),
  foreignKey({name:"client_purchase_invoices_supplier_fk",columns:[t.supplierId,t.clientId],foreignColumns:[clientAccountingParties.id,clientAccountingParties.clientId]}).onDelete("restrict"),
  index("client_purchase_invoices_client_status_date_idx").on(t.clientId,t.status,t.invoiceDate),
  check("client_purchase_invoices_currency_check",sql`${t.currencyCode} ~ '^[A-Z]{3}
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull(),
  itemId: uuid("item_id").notNull(),
  movementType: text("movement_type").notNull(),
  movementDate: date("movement_date").notNull(),
  quantity: numeric("quantity", { precision: 20, scale: 4 }).notNull(),
  unitCost: numeric("unit_cost", { precision: 20, scale: 4 }).notNull().default("0"),
  reference: text("reference"),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  foreignKey({
    name: "client_inventory_movements_item_fk",
    columns: [t.itemId, t.clientId],
    foreignColumns: [clientInventoryItems.id, clientInventoryItems.clientId],
  }).onDelete("restrict"),
  index("client_inventory_movements_client_item_date_idx").on(t.clientId, t.itemId, t.movementDate),
  check("client_inventory_movements_type_check", sql`${t.movementType} IN ('in','out','adjustment')`),
  check("client_inventory_movements_quantity_check", sql`(${t.movementType} IN ('in','out') AND ${t.quantity} > 0) OR (${t.movementType} = 'adjustment' AND ${t.quantity} <> 0)`),
  check("client_inventory_movements_cost_check", sql`${t.unitCost} >= 0`),
]);


export const clientAccountingAccountMappings = pgTable("client_accounting_account_mappings", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  mappingType: text("mapping_type").notNull(),
  accountId: uuid("account_id").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_accounting_account_mappings_client_type_unique").on(t.clientId, t.mappingType),
  foreignKey({
    name: "client_accounting_account_mappings_account_fk",
    columns: [t.accountId, t.clientId],
    foreignColumns: [clientChartAccounts.id, clientChartAccounts.clientId],
  }).onDelete("restrict"),
  check("client_accounting_account_mappings_mapping_type_check", sql`${t.mappingType} IN ('receivable','sales_revenue','output_tax','payment_cash','payment_bank_transfer','payment_card','payment_cheque','payment_other','inventory_asset','inventory_offset','cost_of_goods_sold','inventory_adjustment','input_tax','accounts_payable')`),
]);
`),
  check("client_purchase_invoices_amounts_check",sql`${t.subtotal} > 0 AND ${t.taxAmount} >= 0 AND ${t.totalAmount} = ${t.subtotal} + ${t.taxAmount}`),
  check("client_purchase_invoices_dates_check",sql`${t.dueDate} IS NULL OR ${t.invoiceDate} <= ${t.dueDate}`),
  check("client_purchase_invoices_status_check",sql`(${t.status} = 'draft' AND ${t.postedBy} IS NULL AND ${t.postedAt} IS NULL) OR (${t.status} IN ('posted','partially_paid','paid') AND ${t.postedBy} IS NOT NULL AND ${t.postedAt} IS NOT NULL)`),
]);

export const clientPurchaseInvoiceLines = pgTable("client_purchase_invoice_lines", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id").notNull(),
  clientId: uuid("client_id").notNull(),
  itemId: uuid("item_id").notNull(),
  lineNo: integer("line_no").notNull(),
  description: text("description").notNull(),
  quantity: numeric("quantity",{precision:20,scale:4}).notNull(),
  unitCost: numeric("unit_cost",{precision:20,scale:4}).notNull(),
  taxRate: numeric("tax_rate",{precision:8,scale:4}).notNull().default("0"),
  lineSubtotal: numeric("line_subtotal",{precision:20,scale:4}).notNull(),
  taxAmount: numeric("tax_amount",{precision:20,scale:4}).notNull(),
  lineTotal: numeric("line_total",{precision:20,scale:4}).notNull(),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_purchase_invoice_lines_invoice_line_unique").on(t.invoiceId,t.lineNo),
  foreignKey({name:"client_purchase_invoice_lines_invoice_fk",columns:[t.invoiceId,t.clientId],foreignColumns:[clientPurchaseInvoices.id,clientPurchaseInvoices.clientId]}).onDelete("cascade"),
  foreignKey({name:"client_purchase_invoice_lines_item_fk",columns:[t.itemId,t.clientId],foreignColumns:[clientInventoryItems.id,clientInventoryItems.clientId]}).onDelete("restrict"),
  index("client_purchase_invoice_lines_client_item_idx").on(t.clientId,t.itemId),
  check("client_purchase_invoice_lines_values_check",sql`${t.lineNo}>0 AND ${t.quantity}>0 AND ${t.unitCost}>=0 AND ${t.taxRate}>=0 AND ${t.taxRate}<=100 AND ${t.lineSubtotal}>=0 AND ${t.taxAmount}>=0 AND ${t.lineTotal}=${t.lineSubtotal}+${t.taxAmount}`),
]);

export const clientPurchaseInvoicePayments = pgTable("client_purchase_invoice_payments", {
  id: uuid("id").defaultRandom().primaryKey(),
  invoiceId: uuid("invoice_id").notNull(),
  clientId: uuid("client_id").notNull(),
  paymentDate: date("payment_date").notNull(),
  amount: numeric("amount",{precision:20,scale:4}).notNull(),
  currencyCode: varchar("currency_code",{length:3}).notNull(),
  method: text("method").notNull(),
  reference: text("reference"),
  status: text("status").notNull().default("confirmed"),
  recordedBy: uuid("recorded_by").notNull().references(()=>users.id,{onDelete:"restrict"}),
  createdAt: timestamp("created_at",{withTimezone:true}).notNull().defaultNow(),
},(t)=>[
  foreignKey({name:"client_purchase_invoice_payments_invoice_fk",columns:[t.invoiceId,t.clientId],foreignColumns:[clientPurchaseInvoices.id,clientPurchaseInvoices.clientId]}).onDelete("restrict"),
  index("client_purchase_invoice_payments_invoice_idx").on(t.invoiceId,t.paymentDate),
  check("client_purchase_invoice_payments_amount_check",sql`${t.amount}>0`),
  check("client_purchase_invoice_payments_currency_check",sql`${t.currencyCode} ~ '^[A-Z]{3}
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull(),
  itemId: uuid("item_id").notNull(),
  movementType: text("movement_type").notNull(),
  movementDate: date("movement_date").notNull(),
  quantity: numeric("quantity", { precision: 20, scale: 4 }).notNull(),
  unitCost: numeric("unit_cost", { precision: 20, scale: 4 }).notNull().default("0"),
  reference: text("reference"),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  foreignKey({
    name: "client_inventory_movements_item_fk",
    columns: [t.itemId, t.clientId],
    foreignColumns: [clientInventoryItems.id, clientInventoryItems.clientId],
  }).onDelete("restrict"),
  index("client_inventory_movements_client_item_date_idx").on(t.clientId, t.itemId, t.movementDate),
  check("client_inventory_movements_type_check", sql`${t.movementType} IN ('in','out','adjustment')`),
  check("client_inventory_movements_quantity_check", sql`(${t.movementType} IN ('in','out') AND ${t.quantity} > 0) OR (${t.movementType} = 'adjustment' AND ${t.quantity} <> 0)`),
  check("client_inventory_movements_cost_check", sql`${t.unitCost} >= 0`),
]);


export const clientAccountingAccountMappings = pgTable("client_accounting_account_mappings", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  mappingType: text("mapping_type").notNull(),
  accountId: uuid("account_id").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_accounting_account_mappings_client_type_unique").on(t.clientId, t.mappingType),
  foreignKey({
    name: "client_accounting_account_mappings_account_fk",
    columns: [t.accountId, t.clientId],
    foreignColumns: [clientChartAccounts.id, clientChartAccounts.clientId],
  }).onDelete("restrict"),
  check("client_accounting_account_mappings_type_check", sql`${t.mappingType} IN ('receivable','sales_revenue','output_tax','payment_cash','payment_bank_transfer','payment_card','payment_cheque','payment_other','inventory_asset','inventory_offset','cost_of_goods_sold','inventory_adjustment')`),
]);
`),
  check("client_purchase_invoice_payments_method_check",sql`${t.method} IN ('cash','bank_transfer','card','cheque','other')`),
  check("client_purchase_invoice_payments_status_check",sql`${t.status} IN ('confirmed','reversed')`),
]);

export const clientInventoryMovements = pgTable("client_inventory_movements", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull(),
  itemId: uuid("item_id").notNull(),
  movementType: text("movement_type").notNull(),
  movementDate: date("movement_date").notNull(),
  quantity: numeric("quantity", { precision: 20, scale: 4 }).notNull(),
  unitCost: numeric("unit_cost", { precision: 20, scale: 4 }).notNull().default("0"),
  reference: text("reference"),
  notes: text("notes"),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  foreignKey({
    name: "client_inventory_movements_item_fk",
    columns: [t.itemId, t.clientId],
    foreignColumns: [clientInventoryItems.id, clientInventoryItems.clientId],
  }).onDelete("restrict"),
  index("client_inventory_movements_client_item_date_idx").on(t.clientId, t.itemId, t.movementDate),
  check("client_inventory_movements_type_check", sql`${t.movementType} IN ('in','out','adjustment')`),
  check("client_inventory_movements_quantity_check", sql`(${t.movementType} IN ('in','out') AND ${t.quantity} > 0) OR (${t.movementType} = 'adjustment' AND ${t.quantity} <> 0)`),
  check("client_inventory_movements_cost_check", sql`${t.unitCost} >= 0`),
]);


export const clientAccountingAccountMappings = pgTable("client_accounting_account_mappings", {
  id: uuid("id").defaultRandom().primaryKey(),
  clientId: uuid("client_id").notNull().references(() => clients.id, { onDelete: "restrict" }),
  mappingType: text("mapping_type").notNull(),
  accountId: uuid("account_id").notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("client_accounting_account_mappings_client_type_unique").on(t.clientId, t.mappingType),
  foreignKey({
    name: "client_accounting_account_mappings_account_fk",
    columns: [t.accountId, t.clientId],
    foreignColumns: [clientChartAccounts.id, clientChartAccounts.clientId],
  }).onDelete("restrict"),
  check("client_accounting_account_mappings_type_check", sql`${t.mappingType} IN ('receivable','sales_revenue','output_tax','payment_cash','payment_bank_transfer','payment_card','payment_cheque','payment_other','inventory_asset','inventory_offset','cost_of_goods_sold','inventory_adjustment')`),
]);
