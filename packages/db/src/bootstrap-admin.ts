import postgres from "postgres";
import { normalizeDatabaseUrl } from "./connection";
import argon2 from "argon2";

const url = normalizeDatabaseUrl(process.env.DATABASE_URL);
const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const name = process.env.ADMIN_NAME?.trim() || "مدير النظام";
const password = process.env.ADMIN_PASSWORD;

if (!url || !email || !password) {
  throw new Error("Set DATABASE_URL, ADMIN_EMAIL, and ADMIN_PASSWORD before bootstrapping.");
}
if (password.length < 12 || password.length > 128) {
  throw new Error("ADMIN_PASSWORD must contain between 12 and 128 characters.");
}

const sql = postgres(url, { max: 1, prepare: false, ssl: "require" });
try {
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('platform-initial-admin-bootstrap'))`;
    const existing = await tx`SELECT id FROM users LIMIT 1`;
    if (existing.length) {
      throw new Error("An internal user already exists; bootstrap is allowed only on an empty users table.");
    }

    const [role] = await tx`SELECT id FROM roles WHERE code = 'super_admin' AND scope = 'internal' LIMIT 1`;
    if (!role) throw new Error("Run the database seed script before bootstrapping the administrator.");

    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1,
    });
    const [user] = await tx`
      INSERT INTO users (full_name, email, password_hash, status, must_change_password)
      VALUES (${name}, ${email}, ${passwordHash}, 'active', true)
      RETURNING id
    `;
    await tx`INSERT INTO user_roles (user_id, role_id) VALUES (${user.id}, ${role.id})`;
    await tx`
      INSERT INTO audit_logs (actor_type, actor_id, actor_name, entity_type, entity_id, action, after)
      VALUES ('system', ${user.id}, 'bootstrap', 'user', ${user.id}, 'create',
        jsonb_build_object('email', ${email}::text, 'role', 'super_admin', 'must_change_password', true))
    `;
  });
  process.stdout.write("Initial super administrator created. Change the temporary password at first login and remove bootstrap secrets.\n");
} finally {
  await sql.end();
}
