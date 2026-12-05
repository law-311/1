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
  } catch {
    return Response.json({ status: "not_ready", database: "unavailable" }, {
      status: 503,
      headers: { "cache-control": "no-store" },
    });
  }
}
