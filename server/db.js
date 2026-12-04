// PostgreSQL connection (works with a local pgAdmin 4 database or Supabase)
import pg from 'pg'

const { Pool, types } = pg
types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v))) // numeric -> number
types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10))) // bigint (count) -> number
types.setTypeParser(1082, (v) => v) // date -> 'YYYY-MM-DD'

export const SCHEMA_NAME = 'schoolbus'
export const T = (table) => `${SCHEMA_NAME}."${table}"`

// Two ways to configure (see .env.example):
//  A) DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD   - easiest with pgAdmin 4
//  B) DATABASE_URL=postgresql://user:password@host:5432/dbname   - what Supabase gives you
export function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL
  const { DB_HOST = 'localhost', DB_PORT = '5432', DB_NAME = 'schoolbus', DB_USER = 'postgres', DB_PASSWORD } = process.env
  if (DB_PASSWORD === undefined) return null
  return `postgresql://${encodeURIComponent(DB_USER)}:${encodeURIComponent(DB_PASSWORD)}@${DB_HOST}:${DB_PORT}/${encodeURIComponent(DB_NAME)}`
}

function config() {
  const raw = databaseUrl()
  if (!raw) {
    console.error('\n  No database settings found. Copy .env.example to .env and type your PostgreSQL password.\n')
    process.exit(1)
  }
  let url
  try { url = new URL(raw) } catch {
    console.error('\n  DATABASE_URL is not valid. If your password has symbols like @ # / ?, use DB_PASSWORD in .env instead.\n')
    process.exit(1)
  }
  const isLocal = ['localhost', '127.0.0.1', '::1'].includes(url.hostname)
  // We control SSL ourselves (Supabase and most hosts need SSL, local pgAdmin does not)
  url.searchParams.delete('sslmode')
  const ssl = process.env.DATABASE_SSL === 'false' || (isLocal && process.env.DATABASE_SSL !== 'true') ? false : { rejectUnauthorized: false }
  return { connectionString: url.toString(), ssl, max: Number(process.env.DB_POOL_SIZE || 5), idleTimeoutMillis: 30000 }
}

export const pool = new Pool(config())
pool.on('error', (e) => console.error('PostgreSQL pool error:', e.message))

export const query = (text, params) => pool.query(text, params).then((r) => r.rows)

// Run several statements as ONE transaction: all succeed or none do.
export async function transaction(fn) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn((text, params) => client.query(text, params).then((r) => r.rows))
    await client.query('COMMIT')
    return result
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

// Dates from PostgreSQL -> ISO strings for the app
export function out(row) {
  if (!row) return row
  const o = {}
  for (const [k, v] of Object.entries(row)) o[k] = v instanceof Date ? v.toISOString() : v
  return o
}
