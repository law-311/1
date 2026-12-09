import { createHash, randomBytes } from "node:crypto";

export const INTERNAL_SESSION_COOKIE = "ins_session";
export const PORTAL_SESSION_COOKIE = "ins_portal_session";
export const INTERNAL_IDLE_MINUTES = 8 * 60;
export const PORTAL_IDLE_MINUTES = 2 * 60;
export const ABSOLUTE_SESSION_HOURS = 12;
/** Extended absolute session lifetime when "تذكرني" is checked. */
export const REMEMBER_ME_DAYS = 30;

export function createSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function sessionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}
