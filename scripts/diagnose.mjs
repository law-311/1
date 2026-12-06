import postgres from "postgres";

const EXPECTED_TABLES = [
  "organizations", "departments", "users", "roles", "permissions",
  "role_permissions", "user_roles", "clients", "client_users", "services",
  "contracts", "contract_services", "documents", "document_versions",
  "sessions", "audit_logs", "contract_annexes", "client_requests",
  "client_request_messages", "tasks", "task_status_history", "task_documents",
  "legal_cases", "legal_hearings",
];
const results = [];
const add = (area, name, status, detail) => results.push({ area, name, status, detail });
const present = (value) => typeof value === "string" && value.trim().length > 0;
const env = (name) => process.env[name];
const databaseUrl = (value) => {
  if (!value) return null;
  return value.trim().replace(/^\x60{3}[a-zA-Z0-9_-]*\s*/, "").replace(/\s*\x60{3}$/, "").trim();
};

add("Environment", "DATABASE_URL", present(env("DATABASE_URL")) ? "PASS" : "FAIL",
  present(env("DATABASE_URL")) ? "Database connection string is configured (value hidden)." : "Missing DATABASE_URL.");
add("Environment", "SESSION_SECRET", present(env("SESSION_SECRET")) && env("SESSION_SECRET").length >= 32 ? "PASS" : "WARN",
  present(env("SESSION_SECRET")) && env("SESSION_SECRET").length >= 32
    ? "Session secret is present and at least 32 characters."
    : "Missing or shorter than 32 characters; verify production session configuration.");
add("Environment", "Private object storage", ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"].every((key) => present(env(key))) ? "PASS" : "WARN",
  ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"].every((key) => present(env(key)))
    ? "All required S3-compatible storage settings are present; credentials were not displayed."
    : "One or more S3 settings are missing. Document upload/download storage may not be connected.");

const storageConfigured = ["S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"].every((key) => present(env(key)));
if (storageConfigured) {
  try {
    const { S3Client, HeadBucketCommand } = await import("@aws-sdk/client-s3");
    const client = new S3Client({
      endpoint: env("S3_ENDPOINT"),
      region: env("S3_REGION") || "us-east-1",
      forcePathStyle: env("S3_FORCE_PATH_STYLE") !== "false",
      credentials: { accessKeyId: env("S3_ACCESS_KEY_ID"), secretAccessKey: env("S3_SECRET_ACCESS_KEY") },
    });
    await client.send(new HeadBucketCommand({ Bucket: env("S3_BUCKET") }), { abortSignal: AbortSignal.timeout(10000) });
    add("Storage", "Private object storage connection", "PASS", "The configured S3-compatible endpoint accepted a bucket access check.");
    client.destroy();
  } catch (error) {
    add("Storage", "Private object storage connection", "FAIL",
      "Could not verify S3 bucket access. Check endpoint, bucket name, credentials, network access, and bucket permissions. Error type: " + (error instanceof Error ? error.name : "unknown"));
  }
} else {
  add("Storage", "Private object storage connection", "SKIP", "S3 settings are incomplete; no storage connection test was attempted.");
}

let sql;
if (present(env("DATABASE_URL"))) {
  try {
    sql = postgres(databaseUrl(env("DATABASE_URL")), { max: 1, prepare: false, connect_timeout: 8, idle_timeout: 3 });
    const connectionRows = await sql.unsafe("select current_database() as database_name, version() as version");
    add("Database", "PostgreSQL connection", "PASS", "Connected to database " + connectionRows[0].database_name + ".");
    const rows = await sql.unsafe("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'");
    const actual = new Set(rows.map((row) => row.table_name));
    const missing = EXPECTED_TABLES.filter((table) => !actual.has(table));
    add("Database", "Core schema", missing.length ? "FAIL" : "PASS",
      missing.length ? "Missing tables: " + missing.join(", ") : EXPECTED_TABLES.length + " expected application tables exist.");

    const ledgerRows = await sql.unsafe("select to_regclass('supabase_migrations.schema_migrations')::text as supabase_ledger, to_regclass('public.platform_schema_migrations')::text as app_ledger");
    const ledger = ledgerRows[0];
    if (ledger.supabase_ledger) {
      const appliedRows = await sql.unsafe("select count(*)::int as applied_count from supabase_migrations.schema_migrations");
      add("Database", "Migration history", Number(appliedRows[0].applied_count) >= 9 ? "PASS" : "WARN",
        "Supabase migration ledger contains " + appliedRows[0].applied_count + " recorded migration(s); expected at least 9 for the current baseline.");
    } else if (ledger.app_ledger) {
      const appliedRows = await sql.unsafe("select count(*)::int as applied_count from public.platform_schema_migrations");
      add("Database", "Migration history", Number(appliedRows[0].applied_count) >= 9 ? "PASS" : "WARN",
        "Application migration ledger contains " + appliedRows[0].applied_count + " recorded migration(s); expected at least 9 for the current baseline.");
    } else {
      add("Database", "Migration history", "WARN", "No recognized migration ledger found; compare the database schema with the migration files before applying changes.");
    }

    const rlsRows = await sql.unsafe("select c.relname as table_name, c.relrowsecurity as rls_enabled, count(p.policyname)::int as policy_count from pg_class c join pg_namespace n on n.oid = c.relnamespace left join pg_policies p on p.schemaname = n.nspname and p.tablename = c.relname where n.nspname = 'public' and c.relkind = 'r' group by c.relname, c.relrowsecurity order by c.relname");
    const noRls = rlsRows.filter((row) => !row.rls_enabled).map((row) => row.table_name);
    const noPolicies = rlsRows.filter((row) => row.rls_enabled && Number(row.policy_count) === 0).map((row) => row.table_name);
    add("Security", "Row Level Security", noRls.length ? "FAIL" : "PASS",
      noRls.length ? "RLS disabled on: " + noRls.join(", ") : "RLS is enabled on every public application table.");
    add("Security", "RLS policies", noPolicies.length ? "WARN" : "PASS",
      noPolicies.length ? "RLS enabled but no policies found on: " + noPolicies.join(", ") : "Every RLS-enabled public table has at least one policy.");

    const seedRows = await sql.unsafe("select (select count(*)::int from roles where code = 'super_admin' and scope = 'internal') as owner_role_count, (select count(*)::int from permissions) as permission_count, (select count(*)::int from role_permissions rp join roles r on r.id = rp.role_id where r.code = 'super_admin') as owner_permission_count, (select count(*)::int from departments) as department_count, (select count(*)::int from services) as service_count, (select count(*)::int from organizations) as organization_count, (select count(*)::int from users) as internal_user_count");
    const seed = seedRows[0];
    add("Setup", "Reference data / roles", Number(seed.owner_role_count) > 0 && Number(seed.permission_count) > 0 && Number(seed.owner_permission_count) > 0 ? "PASS" : "FAIL",
      "super_admin roles: " + seed.owner_role_count + "; permissions: " + seed.permission_count + "; owner permissions: " + seed.owner_permission_count + ".");
    add("Setup", "Departments and service catalog", Number(seed.department_count) > 0 && Number(seed.service_count) > 0 ? "PASS" : "WARN",
      "Departments: " + seed.department_count + "; services: " + seed.service_count + ".");
    add("Setup", "Organization profile", Number(seed.organization_count) > 0 ? "PASS" : "WARN",
      Number(seed.organization_count) > 0 ? "At least one organization record exists." : "No organization profile has been created yet.");
    const ownerEmail = (env("ADMIN_EMAIL") || "alih303200@gmail.com").trim().toLowerCase();
    const ownerRows = await sql.unsafe("select u.id, u.status, u.must_change_password, exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = u.id and r.code = 'super_admin' and r.scope = 'internal') as is_super_admin from users u where lower(u.email) = $1 limit 1", [ownerEmail]);
    const owner = ownerRows[0];
    add("Setup", "Initial owner account", owner && owner.is_super_admin ? "PASS" : "WARN",
      owner ? "Owner account exists; active: " + (owner.status === "active") + "; super_admin: " + owner.is_super_admin + "; change password at first login: " + owner.must_change_password + "."
        : "No internal owner account found for " + ownerEmail + ".");
    add("Setup", "Internal users", Number(seed.internal_user_count) > 0 ? "PASS" : "WARN",
      seed.internal_user_count + " internal user record(s) found.");
  } catch (error) {
    add("Database", "Database diagnostics", "FAIL",
      error instanceof Error ? error.message.replace(env("DATABASE_URL") || "", "[hidden connection string]") : "Unknown database error.");
  } finally {
    if (sql) await sql.end({ timeout: 3 }).catch(() => {});
  }
} else {
  add("Database", "PostgreSQL connection", "SKIP", "Cannot test database because DATABASE_URL is missing.");
}

const appUrl = env("APP_URL")?.replace(/\/+$/, "");
if (present(appUrl)) {
  for (const path of ["/", "/login", "/portal/login"]) {
    try {
      const response = await fetch(new URL(path, appUrl), { redirect: "manual", signal: AbortSignal.timeout(10000) });
      add("Application", "HTTP " + path, response.status >= 200 && response.status < 400 ? "PASS" : "FAIL", "Received HTTP " + response.status + ".");
    } catch (error) {
      add("Application", "HTTP " + path, "FAIL", error instanceof Error ? error.message : "Request failed.");
    }
  }
} else {
  add("Application", "Published site endpoints", "SKIP", "Set APP_URL to test the deployed home, staff login, and client portal login pages.");
}

const order = { FAIL: 0, WARN: 1, SKIP: 2, PASS: 3 };
results.sort((a, b) => order[a.status] - order[b.status]);
const counts = results.reduce((acc, item) => (acc[item.status] = (acc[item.status] || 0) + 1, acc), {});
console.log("\n=== Platform connection and readiness diagnostic ===");
console.log("Generated: " + new Date().toISOString());
for (const item of results) console.log("[" + item.status + "] " + item.area + " / " + item.name + ": " + item.detail);
console.log("\nSummary: " + JSON.stringify(counts));
console.log("Read-only: no users or data are created, no RLS is changed, and no credentials are printed.");
if (counts.FAIL) process.exitCode = 1;
