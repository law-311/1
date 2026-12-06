import {
  pgTable, pgEnum, uuid, text, varchar, boolean, timestamp, date, integer,
  numeric, bigint, jsonb, uniqueIndex, index, primaryKey,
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
}, (t) => [index("documents_client_idx").on(t.clientId)]);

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
]));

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
