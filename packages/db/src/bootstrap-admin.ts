import postgres from "postgres";
import argon2 from "argon2";

const url = process.env.DATABASE_URL;
const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const name = process.env.ADMIN_NAME?.trim() || "مدير النظام";
const password = process.env.ADMIN_PASSWORD;

if (!url || !email || !password) {
  throw new Error("Set DATABASE_URL, ADMIN_EMAIL, and ADMIN_PASSWORD before bootstrapping.");
}
if (password.length < 12) {
  throw new Error("ADMIN_PASSWORD must contain at least 12 characters.");
}

const sql = postgres(url, { max: 1 });
try {
  await sql.begin(async (tx) => {
    const existing = await tx`SELECT id FROM users LIMIT 1`;
    if (existing.length) throw new Error("An internal user already exists; bootstrap is allowed only on an empty users table.");

    const [role] = await tx`SELECT id FROM roles WHERE code = 'super_admin' AND scope = 'internal' LIMIT 1`;
    if (!role) throw new Error("Run the database seed script before bootstrapping the administrator.");

    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id, memoryCost: 65_536, timeCost: 3, parallelism: 1,
    });
    const [user] = await tx`
      INSERT INTO users (full_name, email, password_hash, status, must_change_password)
      VALUES (${name}, ${email}, ${passwordHash}, 'active', false)
      RETURNING id
    `;
    await tx`INSERT INTO user_roles (user_id, role_id) VALUES (${user.id}, ${role.id})`;
    await tx`
      INSERT INTO audit_logs (actor_type, actor_id, actor_name, entity_type, entity_id, action, after)
      VALUES ('system', ${user.id}, 'bootstrap', 'user', ${user.id}, 'create',
        jsonb_build_object('email', ${email}, 'role', 'super_admin'))
    `;
  });
  process.stdout.write("Initial super administrator created. Remove bootstrap credentials from the environment.\n");
} finally {
  await sql.end();
}
