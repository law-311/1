import { sql } from "drizzle-orm";
import type { Database } from "./client";

/**
 * Runs a query callback with transaction-local PostgreSQL tenant context.
 * Always derive clientId from the authenticated server session, never request input.
 */
export async function withTenantScope<T>(
  database: Database,
  scope: { userType: "internal" } | { userType: "client"; clientId: string },
  callback: (tx: Parameters<Parameters<Database["transaction"]>[0]>[0]) => Promise<T>,
): Promise<T> {
  return database.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_type', ${scope.userType}, true)`);
    if (scope.userType === "client") {
      await tx.execute(sql`select set_config('app.client_id', ${scope.clientId}, true)`);
    } else {
      await tx.execute(sql`select set_config('app.client_id', '', true)`);
    }
    return callback(tx);
  });
}
