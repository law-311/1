/**
 * Automatic numbering for operational records (contracts, annexes, client
 * requests, transaction documents...).
 *
 * Format: PREFIX-YYYY-NNNN where NNNN is the zero-padded sequence within the
 * calendar year for the same prefix and the same client scope (or globally
 * when clientId is null). Uniqueness is guaranteed by the unique constraints
 * on the existing number columns; callers should retry on unique violation
 * in the rare race where two writers compute the same next value.
 */

export interface NumberScope {
  prefix: string;
  clientId?: string | null;
}

export function nextSequentialNumber(input: {
  prefix: string;
  year: number;
  sequence: number;
}): string {
  const safePrefix = input.prefix.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12) || "DOC";
  const seq = Math.max(1, Math.min(999999, Math.floor(input.sequence)));
  return `${safePrefix}-${input.year}-${String(seq).padStart(4, "0")}`;
}

/** Suggested prefixes used across the platform. */
export const NUMBER_PREFIXES = {
  contract: "CTR",
  contractAnnex: "ANX",
  clientRequest: "REQ",
  journalEntry: "JE",
  invoice: "INV",
  purchaseInvoice: "PINV",
  creditNote: "CN",
  documentFile: "DOC",
} as const;

import { sql } from "drizzle-orm";
import type { Database } from "@platform/db/client";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Computes the next sequential number for an entity inside the caller's
 * tenant transaction. Table/column identifiers come from this codebase only
 * (never from user input) and are validated before use.
 *
 * The sequence is per calendar year and, when clientId is given, per client.
 * Callers should hold a pg advisory lock scoped to the same key to avoid
 * two concurrent writers computing the same next value; the unique
 * constraint on the number column is the final guard.
 */
export async function nextEntityNumber(
  tx: Tx,
  input: { prefix: string; table: string; column: string; clientId?: string | null; year?: number },
): Promise<string> {
  const identifier = /^[a-z_][a-z0-9_]*$/;
  if (!identifier.test(input.table) || !identifier.test(input.column)) {
    throw new Error("Invalid numbering identifier");
  }
  const year = input.year ?? new Date().getFullYear();
  const pattern = `${input.prefix.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 12) || "DOC"}-${year}-%`;
  const rows = input.clientId
    ? await tx.execute(sql`select count(*)::int as n from ${sql.raw(`public.${input.table}`)} where ${sql.raw(input.column)} like ${pattern} and client_id::text = ${input.clientId}`)
    : await tx.execute(sql`select count(*)::int as n from ${sql.raw(`public.${input.table}`)} where ${sql.raw(input.column)} like ${pattern}`);
  const count = Number((rows as unknown as Array<{ n: number }>)[0]?.n ?? 0);
  return nextSequentialNumber({ prefix: input.prefix, year, sequence: count + 1 });
}
