import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;

if (!connectionString && process.env.NODE_ENV === "production") {
  throw new Error("DATABASE_URL is required in production");
}

const sql = connectionString
  ? postgres(connectionString, { max: 10, prepare: false })
  : null;

export const db = sql ? drizzle(sql, { schema }) : null;
export type Database = NonNullable<typeof db>;