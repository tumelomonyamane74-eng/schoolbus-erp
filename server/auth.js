// Passwords (scrypt) and login tokens (signed with HMAC-SHA256) using Node's built-in crypto.
import crypto from 'node:crypto'
import { query, T } from './db.js'
import { parsePerms } from '../src/lib/permissions.js'

const TOKEN_DAYS = Number(process.env.TOKEN_DAYS || 30) // stays logged in offline for this long

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex')
  return `scrypt$${salt}$${hash}`
}

export function checkPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false
  const [, salt, hash] = stored.split('$')
  const test = crypto.scryptSync(String(password), salt, 64)
  const real = Buffer.from(hash, 'hex')
  return real.length === test.length && crypto.timingSafeEqual(real, test)
}

let SECRET = process.env.JWT_SECRET || null
// If JWT_SECRET is not set, a random secret is created once and kept in the database.
export async function loadSecret() {
  if (SECRET) return
  const rows = await query(`select value from ${T('app_secrets')} where key = 'jwt_secret'`)
  if (rows[0]) SECRET = rows[0].value
  else {
    SECRET = crypto.randomBytes(48).toString('hex')
    await query(`insert into ${T('app_secrets')} (key, value) values ('jwt_secret', $1) on conflict (key) do nothing returning key`, [SECRET])
    const again = await query(`select value from ${T('app_secrets')} where key = 'jwt_secret'`)
    SECRET = again[0].value
  }
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
const sign = (data) => crypto.createHmac('sha256', SECRET).update(data).digest('base64url')

export function makeToken(userId) {
  const head = b64({ alg: 'HS256', typ: 'JWT' })
  const body = b64({ sub: userId, exp: Math.floor(Date.now() / 1000) + TOKEN_DAYS * 86400 })
  return `${head}.${body}.${sign(`${head}.${body}`)}`
}

export function readToken(token) {
  if (!token) return null
  const [head, body, sig] = token.split('.')
  if (!head || !body || !sig) return null
  const good = sign(`${head}.${body}`)
  if (good.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(good), Buffer.from(sig))) return null
  const data = JSON.parse(Buffer.from(body, 'base64url').toString())
  if (data.exp < Date.now() / 1000) return null
  return data.sub
}

// Loads the logged-in user + their role permissions from the database.
export async function userFromRequest(req) {
  const h = req.headers.authorization || ''
  const id = readToken(h.startsWith('Bearer ') ? h.slice(7) : null)
  if (!id) return null
  const rows = await query(
    `select p.id, p.name, p.username, p.role, p.branch_id, p.active, r.permissions, r.id as role_id
     from ${T('profiles')} p left join ${T('roles')} r on r.id = p.role where p.id = $1`, [id])
  const u = rows[0]
  if (!u || u.active === false) return null
  const perms = new Set(parsePerms({ id: u.role, permissions: u.permissions }))
  return { id: u.id, name: u.name, username: u.username, role: u.role, branch_id: u.branch_id, can: (p) => u.role === 'owner' || perms.has(p) }
}

// Simple protection against password guessing: 10 tries per 15 minutes per IP + username.
const attempts = new Map()
export function tooManyAttempts(key) {
  const now = Date.now()
  const a = attempts.get(key)
  if (!a || a.until < now) return false
  return a.count >= 10
}
export function recordFailure(key) {
  const now = Date.now()
  const a = attempts.get(key)
  if (!a || a.until < now) attempts.set(key, { count: 1, until: now + 15 * 60_000 })
  else a.count++
}
export const clearFailures = (key) => attempts.delete(key)
