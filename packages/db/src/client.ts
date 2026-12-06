import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

/**
 * Accept a plain PostgreSQL URL. Vercel environment values are sometimes
 * pasted together with Markdown code fences; remove only an enclosing fence
 * and surrounding whitespace, never alter the credential itself.
 */
function normalizeDatabaseUrl(value: string | undefined): string | null {
  if (!value) return null;
  const normalized = value
    .trim()
    .replace(/^\x60{3}[a-zA-Z0-9_-]*\s*/, "")
    .replace(/\s*\x60{3}$/, "")
    .trim();

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL (without Markdown formatting)");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use the postgres:// or postgresql:// protocol");
  }
  if (!parsed.hostname || !parsed.pathname || parsed.pathname === "/") {
    throw new Error("DATABASE_URL is missing its database host or database name");
  }
  return normalized;
}

const connectionString = normalizeDatabaseUrl(process.env.DATABASE_URL);
const sql = connectionString
  ? postgres(connectionString, { max: 10, prepare: false })
  : null;

export const db = sql ? drizzle(sql, { schema }) : null;
export type Database = NonNullable<typeof db>;

export function requireDatabase(): Database {
  if (!db) throw new Error("DATABASE_URL is not configured");
  return db;
}
