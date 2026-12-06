import { sql } from "drizzle-orm";
import { db } from "@platform/db/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    const databaseError = error as { name?: unknown; code?: unknown };
    console.error("Database health check failed", {
      name: typeof databaseError?.name === "string" ? databaseError.name.slice(0, 80) : "UnknownError",
      code: typeof databaseError?.code === "string" ? databaseError.code.slice(0, 16) : undefined,
    });
    return Response.json({ status: "not_ready", database: "unavailable" }, {
      status: 503,
      headers: { "cache-control": "no-store" },
    });
  }
}
