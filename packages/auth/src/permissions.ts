export type InternalRole =
  | "super_admin" | "dept_manager" | "lawyer" | "accountant"
  | "tax_officer" | "secretary" | "visits_marketing";

export interface InternalSession {
  type: "internal";
  userId: string;
  departmentId: string | null;
  mustChangePassword: boolean;
  permissions: ReadonlySet<string>;
}

export interface ClientSession {
  type: "client";
  userId: string;
  clientId: string;
}

export class AuthorizationError extends Error {
  readonly status = 403;
  constructor(message = "لا تملك صلاحية تنفيذ هذا الإجراء") {
    super(message);
    this.name = "AuthorizationError";
  }
}

export class AuthenticationError extends Error {
  readonly status = 401;
  constructor(message = "يجب تسجيل الدخول أولًا") {
    super(message);
    this.name = "AuthenticationError";
  }
}

export function requireInternal(session: InternalSession | ClientSession): asserts session is InternalSession {
  if (session.type !== "internal") throw new AuthorizationError();
}

export function requirePermission(session: InternalSession | ClientSession, permission: string): asserts session is InternalSession {
  requireInternal(session);
  if (!session.permissions.has(permission)) throw new AuthorizationError();
}

export function requireClient(session: InternalSession | ClientSession): asserts session is ClientSession {
  if (session.type !== "client") throw new AuthorizationError("هذا المسار مخصص لحسابات العملاء");
}
