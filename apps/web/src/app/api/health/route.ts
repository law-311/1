import { sql } from "drizzle-orm";
import { db } from "@platform/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function classifyDatabaseError(error: unknown) {
  const chain: unknown[] = [];
  let current: unknown = error;
  for (let i = 0; i < 5 && current && typeof current === "object"; i++) {
    chain.push(current);
    current = (current as { cause?: unknown }).cause;
  }

  const codes = chain
    .map((item) => (item as { code?: unknown }).code)
    .filter((code): code is string => typeof code === "string")
    .map((code) => code.slice(0, 24));

  const messages = chain
    .map((item) => (item as { message?: unknown }).message)
    .filter((message): message is string => typeof message === "string")
    .map((message) => message.toLowerCase());

  const has = (...terms: string[]) => messages.some((message) => terms.some((term) => message.includes(term)));

  let reason = "other";
  if (has("password authentication failed", "invalid password", "authentication failed")) reason = "authentication";
  else if (has("getaddrinfo", "enotfound", "name or service not known")) reason = "dns";
  else if (has("etimedout", "timed out", "timeout")) reason = "timeout";
  else if (has("econnrefused", "connection refused")) reason = "connection_refused";
  else if (has("no pg_hba.conf entry", "not allowed to connect")) reason = "access_denied";
  else if (has("does not exist")) reason = "database_or_role_missing";
  else if (has("too many clients", "remaining connection slots")) reason = "connection_limit";
  else if (has("socket hang up", "econnreset")) reason = "connection_reset";

  return { reason, codes: [...new Set(codes)] };
}

export async function GET() {
  if (!db) {
    return Response.json({ status: "not_ready", database: "not_configured" }, { status: 503 });
  }

  try {
    await db.execute(sql`select 1`);
    return Response.json({ status: "ok", database: "connected" }, {
      status: 200,
      headers: { "cache-control": "no-store" },
    });
  } catch (error: unknown) {
    console.error("Database health check failed", classifyDatabaseError(error));
    return Response.json({ status: "not_ready", database: "unavailable" }, {
      status: 503,
      headers: { "cache-control": "no-store" },
    });
  }
}
