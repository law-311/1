import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { normalizeDatabaseUrl } from "./connection";

const connectionString = normalizeDatabaseUrl(process.env.DATABASE_URL);
const sql = connectionString
  ? postgres(connectionString, {
      max: 10,
      prepare: false,
      ssl: "require",
    })
  : null;

export const db = sql ? drizzle(sql, { schema }) : null;
export type Database = NonNullable<typeof db>;

export function requireDatabase(): Database {
  if (!db) throw new Error("DATABASE_URL is not configured");
  return db;
}
