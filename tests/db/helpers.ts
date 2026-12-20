import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

const ROOT = join(__dirname, "..", "..");
const ADMIN_URL = process.env.TEST_PG_ADMIN_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";

/** Creates a fresh database, loads the local Supabase shim and every migration. */
export async function freshDb(name: string): Promise<Client> {
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.query(`create database ${name}`);
  await admin.end();

  const url = ADMIN_URL.replace(/\/[^/]*$/, `/${name}`);
  const db = new Client({ connectionString: url });
  await db.connect();
  await db.query(readFileSync(join(ROOT, "supabase/local/00_supabase_shim.sql"), "utf8"));
  const dir = join(ROOT, "supabase/migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    await db.query(readFileSync(join(dir, f), "utf8"));
  }
  return db;
}

/** Creates an auth user (and so a profile) and optionally gives it a role. */
export async function makeUser(db: Client, email: string, role?: string): Promise<string> {
  const { rows } = await db.query("insert into auth.users (email) values ($1) returning id", [email]);
  const id = rows[0].id as string;
  if (role) await db.query("update public.profiles set role_id = $1 where id = $2", [role, id]);
  return id;
}

/** Runs fn as a signed-in user, with row-level security, inside a rolled-back transaction. */
export async function asUser<T>(db: Client, userId: string, fn: () => Promise<T>): Promise<T> {
  await db.query("begin");
  try {
    await db.query("set local role authenticated");
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    return await fn();
  } finally {
    await db.query("rollback");
  }
}

/** Same as asUser but commits. */
export async function asUserCommit<T>(db: Client, userId: string, fn: () => Promise<T>): Promise<T> {
  await db.query("begin");
  try {
    await db.query("set local role authenticated");
    await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    const r = await fn();
    await db.query("commit");
    return r;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
