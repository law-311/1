import { sql } from "drizzle-orm";
import type { Database } from "./client";

type TenantScope =
  | { userType: "internal" }
  | { userType: "client"; clientId: string };

type TenantTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Runs queries with transaction-local PostgreSQL tenant context.
 * For portal requests, clientId must come from the authenticated server session.
 */
export async function withTenantScope<T>(
  database: Database,
  scope: TenantScope,
  callback: (tx: TenantTransaction) => Promise<T>,
): Promise<T> {
  return database.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_type', ${scope.userType}, true)`);
    await tx.execute(sql`select set_config('app.client_id', ${scope.userType === "client" ? scope.clientId : ""}, true)`);
    return callback(tx);
  });
}