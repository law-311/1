/**
 * Normalize a PostgreSQL URL copied from a Markdown code block.
 * Only enclosing fences and surrounding whitespace are removed.
 */
export function normalizeDatabaseUrl(value: string | undefined): string | null {
  if (!value) return null;
  const normalized = value
    .trim()
    .replace(/^\x60{3}[a-zA-Z0-9_-]*\s*/, "")
    .replace(/\s*\x60{3}$/, "")
    .trim();

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL (without Markdown formatting)");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use the postgres:// or postgresql:// protocol");
  }
  if (!parsed.hostname || !parsed.pathname || parsed.pathname === "/") {
    throw new Error("DATABASE_URL is missing its database host or database name");
  }
  return normalized;
}
