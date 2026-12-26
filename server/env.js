import "dotenv/config";
import { z } from "zod";

const local = (host) => ["localhost", "127.0.0.1", "[::1]"].includes(host);

export function readDatabaseEnv(env = process.env) {
  const max = z.coerce.number().int().min(1).max(50).default(10).safeParse(env.DB_POOL_MAX);
  if (!max.success) throw Error("DB_POOL_MAX: 1–50");
  const url = URL.parse(env.DATABASE_URL);
  if (
    !url ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !/^\/[^/]+$/.test(url.pathname) ||
    url.hash ||
    url.port === "0" ||
    (url.port === "6543" && url.hostname.endsWith(".supabase.com")) ||
    [...url.searchParams.keys()].some((key) => key !== "sslmode") ||
    url.searchParams.getAll("sslmode").length > 1
  )
    throw Error("Invalid DATABASE_URL");
  const mode = url.searchParams.get("sslmode");
  const loopback = local(url.hostname);
  if (
    mode !== null &&
    !["verify-full", "require"].includes(mode) &&
    !(loopback && mode === "disable")
  )
    throw Error("DATABASE_URL requires verified TLS");
  let user, password, database;
  try {
    [user, password, database] = [url.username, url.password, url.pathname.slice(1)].map(
      decodeURIComponent,
    );
  } catch {
    throw Error("Invalid DATABASE_URL encoding");
  }
  if ([user, password, database].some((value) => value.includes("\0")))
    throw Error("Invalid DATABASE_URL");
  return {
    host: url.hostname.replace(/^\[|\]$/g, ""),
    port: Number(url.port || 5432),
    database,
    user,
    password,
    max: max.data,
    ssl: !loopback || (mode && mode !== "disable") ? { rejectUnauthorized: true } : false,
    options: "-c search_path=ares",
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: 30000,
    lock_timeout: 5000,
    idle_in_transaction_session_timeout: 30000,
  };
}

export function publicOrigin(name, env = process.env) {
  const url = URL.parse(env[name]);
  if (
    !url ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" && local(url.hostname) && env.NODE_ENV !== "production")
    )
  )
    throw Error(`Invalid origin: ${name}`);
  return url.origin;
}
