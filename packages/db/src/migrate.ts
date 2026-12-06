import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import postgres from "postgres";
import { normalizeDatabaseUrl } from "./connection";

const connectionString = normalizeDatabaseUrl(process.env.DATABASE_URL);
if (!connectionString) {
  throw new Error("DATABASE_URL is required to apply database migrations.");
}

const migrationsDirectory = fileURLToPath(new URL("../drizzle/", import.meta.url));
// Only numbered .sql files are automatic migrations. Files ending in .sql.pending are deliberately deferred.
const migrationFiles = (await readdir(migrationsDirectory))
  .filter((name) => /^\d{4}_[a-z0-9_-]+\.sql$/i.test(name))
  .sort();

if (migrationFiles.length === 0) {
  throw new Error("No SQL migration files were found.");
}

const sql = postgres(connectionString, { max: 1, prepare: false, ssl: "require" });
try {
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(7311042026)`;
    await tx`
      CREATE TABLE IF NOT EXISTS platform_schema_migrations (
        migration_name text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `;

    for (const migrationName of migrationFiles) {
      const contents = await readFile(path.join(migrationsDirectory, migrationName), "utf8");
      const checksum = createHash("sha256").update(contents).digest("hex");
      const [existing] = await tx`
        SELECT checksum FROM platform_schema_migrations
        WHERE migration_name = ${migrationName}
        LIMIT 1
      `;

      if (existing) {
        if (existing.checksum !== checksum) {
          throw new Error(`Applied migration was modified: ${migrationName}. Create a new migration instead.`);
        }
        process.stdout.write(`Already applied: ${migrationName}\n`);
        continue;
      }

      process.stdout.write(`Applying: ${migrationName}\n`);
      await tx.unsafe(contents);
      await tx`
        INSERT INTO platform_schema_migrations (migration_name, checksum)
        VALUES (${migrationName}, ${checksum})
      `;
    }
  });
  process.stdout.write("Database migrations are up to date.\n");
} finally {
  await sql.end();
}
