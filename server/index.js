// School Bus Manager server
// - Serves the app (the built React files in /dist)
// - Provides the API the app uses to log in and sync with PostgreSQL
// Start: npm start   (or npm run dev while developing)
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import './env.js'
import { query, transaction, T, out, pool, databaseUrl } from './db.js'
import { hashPassword, checkPassword, makeToken, readToken, loadSecret, userFromRequest, tooManyAttempts, recordFailure, clearFailures } from './auth.js'
import { push, pull } from './sync.js'
import { SCHEMA } from '../src/lib/schema.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'dist')
const PORT = Number(process.env.PORT || 3000)
const MAX_BODY = 8 * 1024 * 1024

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status } }
const fail = (status, msg) => { throw new HttpError(status, msg) }

function send(res, status, data, headers = {}) {
  const body = typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > MAX_BODY) { reject(new HttpError(413, 'Request too large')); req.destroy() } else chunks.push(c)
    })
    req.on('end', () => {
      if (!chunks.length) return resolve({})
      try { resolve(JSON.parse(Buffer.concat(chunks).toString())) } catch { reject(new HttpError(400, 'Invalid JSON')) }
    })
    req.on('error', reject)
  })
}

async function needUser(req, perm) {
  const user = await userFromRequest(req)
  if (!user) fail(401, 'Please log in again')
  if (perm && !user.can(perm)) fail(403, 'Your role is not allowed to do this')
  return user
}

const publicUser = (p) => {
  const { password_hash, ...rest } = p
  return out(rest)
}

function validUsername(u) {
  return typeof u === 'string' && /^[a-z0-9._-]{3,30}$/.test(u)
}

// ------------------------------------------------------------------ API routes
const routes = {
  'GET /api/health': async () => {
    await query('select 1 as ok')
    return { ok: true, time: new Date().toISOString() }
  },

  'GET /api/status': async () => {
    const n = (await query(`select count(*)::int as n from ${T('profiles')}`))[0].n
    const s = (await query(`select business_name, slogan from ${T('settings')} where id = 'main'`))[0]
    return { needsSetup: n === 0, business_name: s?.business_name, slogan: s?.slogan }
  },

  // First run: create the owner account
  'POST /api/setup': async (req, body) => {
    const { business_name, slogan, phone, branch_name, location, owner_name, username, password } = body
    if (!owner_name?.trim()) fail(400, 'Enter your name')
    if (!validUsername(username)) fail(400, 'Username: 3-30 small letters, numbers, dot, dash or underscore')
    if (!password || password.length < 6) fail(400, 'Password must be at least 6 characters')
    const id = crypto.randomUUID()
    await transaction(async (sql) => {
      const n = (await sql(`select count(*)::int as n from ${T('profiles')}`))[0].n
      if (n > 0) fail(409, 'Setup is already done - please log in')
      await sql(`update ${T('settings')} set business_name = coalesce(nullif($1,''), business_name), slogan = coalesce(nullif($2,''), slogan), phone = $3, address = $4 where id = 'main' returning id`, [business_name, slogan, phone || '', location || ''])
      await sql(`insert into ${T('profiles')} (id, name, username, phone, role, branch_id, active, password_hash) values ($1,$2,$3,$4,'owner','main-branch',true,$5) returning id`,
        [id, owner_name.trim(), username, phone || '', hashPassword(password)])
      await sql(`insert into ${T('audit_logs')} (id, user_id, user_name, action, entity, entity_id, details) values ($1,$2,$3,'setup','business','main',$4) returning id`,
        [crypto.randomUUID(), id, owner_name.trim(), business_name || ''])
    })
    return { token: makeToken(id) }
  },

  'POST /api/login': async (req, body) => {
    const username = String(body.username || '').trim().toLowerCase()
    const key = `${req.socket.remoteAddress}|${username}`
    if (tooManyAttempts(key)) fail(429, 'Too many wrong attempts. Wait 15 minutes and try again.')
    const u = (await query(`select * from ${T('profiles')} where lower(username) = $1`, [username]))[0]
    if (!u || !checkPassword(body.password || '', u.password_hash)) { recordFailure(key); fail(401, 'Wrong username or password') }
    if (u.active === false) fail(403, 'This account is disabled. Ask the owner.')
    clearFailures(key)
    await query(`update ${T('profiles')} set last_login_at = now() where id = $1 returning id`, [u.id])
    return { token: makeToken(u.id), user: publicUser(u) }
  },

  'GET /api/me': async (req) => {
    const user = await needUser(req)
    const u = (await query(`select * from ${T('profiles')} where id = $1`, [user.id]))[0]
    return { user: publicUser(u) }
  },

  'POST /api/me/password': async (req, body) => {
    const user = await needUser(req)
    const u = (await query(`select password_hash from ${T('profiles')} where id = $1`, [user.id]))[0]
    if (!checkPassword(body.current || '', u.password_hash)) fail(400, 'Current password is wrong')
    if (!body.next || body.next.length < 6) fail(400, 'New password must be at least 6 characters')
    await query(`update ${T('profiles')} set password_hash = $1 where id = $2 returning id`, [hashPassword(body.next), user.id])
    return { ok: true }
  },

  // Owner / users.manage: create an employee account and grant a role
  'POST /api/users': async (req, body) => {
    const user = await needUser(req, 'users.manage')
    const username = String(body.username || '').trim().toLowerCase()
    if (!body.name?.trim()) fail(400, 'Name is required')
    if (!validUsername(username)) fail(400, 'Username: 3-30 small letters, numbers, dot, dash or underscore')
    if (!body.password || body.password.length < 6) fail(400, 'Password must be at least 6 characters')
    if (body.role === 'owner' && user.role !== 'owner') fail(403, 'Only the owner can grant the Owner role')
    if (!(await query(`select id from ${T('roles')} where id = $1`, [body.role]))[0]) fail(400, 'Choose a valid role')
    if ((await query(`select id from ${T('profiles')} where lower(username) = $1`, [username]))[0]) fail(409, 'That username is already taken')
    const id = crypto.randomUUID()
    await query(
      `insert into ${T('profiles')} (id, name, username, email, phone, role, branch_id, active, password_hash) values ($1,$2,$3,$4,$5,$6,$7,true,$8) returning id`,
      [id, body.name.trim(), username, body.email || '', body.phone || '', body.role, body.branch_id || 'main-branch', hashPassword(body.password)])
    await query(`insert into ${T('audit_logs')} (id, user_id, user_name, action, entity, entity_id, details) values ($1,$2,$3,'create','user',$4,$5) returning id`,
      [crypto.randomUUID(), user.id, user.name, id, `${body.name} (${username}) as ${body.role}`])
    const p = (await query(`select * from ${T('profiles')} where id = $1`, [id]))[0]
    return { user: publicUser(p) }
  },

  'POST /api/users/:id/password': async (req, body, params) => {
    const user = await needUser(req, 'users.manage')
    const target = (await query(`select id, role, name from ${T('profiles')} where id = $1`, [params.id]))[0]
    if (!target) fail(404, 'User not found')
    if (target.role === 'owner' && user.role !== 'owner') fail(403, 'Only the owner can reset an owner password')
    if (!body.password || body.password.length < 6) fail(400, 'Password must be at least 6 characters')
    await query(`update ${T('profiles')} set password_hash = $1 where id = $2 returning id`, [hashPassword(body.password), params.id])
    await query(`insert into ${T('audit_logs')} (id, user_id, user_name, action, entity, entity_id, details) values ($1,$2,$3,'reset_password','user',$4,$5) returning id`,
      [crypto.randomUUID(), user.id, user.name, params.id, target.name])
    return { ok: true }
  },

  'POST /api/sync/push': async (req, body) => {
    const user = await needUser(req)
    const ops = Array.isArray(body.ops) ? body.ops.slice(0, 300) : []
    return { results: await push(user, ops) }
  },

  'GET /api/sync/pull': async (req, body, params, url) => {
    const user = await needUser(req)
    return pull(user, url.searchParams.get('since') || null)
  },

  // Product pictures are stored inside PostgreSQL (image_files table)
  'POST /api/images': async (req, body) => {
    const user = await needUser(req)
    if (!['settings.manage', 'fleet.manage', 'fuel.record', 'maintenance.record', 'expenses.manage', 'payments.record', 'students.manage'].some((p) => user.can(p))) fail(403, 'Your role is not allowed to upload pictures or documents')
    const { id, mime, data } = body
    if (!/^[0-9a-f-]{36}$/i.test(id || '')) fail(400, 'Bad image id')
    if (!['image/webp', 'image/jpeg', 'image/png', 'application/pdf'].includes(mime)) fail(400, 'Only JPG, PNG, WebP pictures or PDF documents')
    if (!data || data.length > 7_000_000) fail(400, 'File is too large (max 5 MB)')
    await query(`insert into ${T('image_files')} (id, mime, data, created_by) values ($1, $2, decode($3, 'base64'), $4)
                 on conflict (id) do update set mime = excluded.mime, data = excluded.data returning id`, [id, mime, data, user.id])
    return { url: `/api/images/${id}` }
  },

  'GET /api/images/:id': async (req, body, params, url, res) => {
    const row = (await query(`select mime, encode(data, 'base64') as b64 from ${T('image_files')} where id = $1`, [params.id]))[0]
    if (!row) fail(404, 'Not found')
    res.writeHead(200, { 'Content-Type': row.mime, 'Cache-Control': 'public, max-age=31536000, immutable', 'Access-Control-Allow-Origin': '*' })
    res.end(Buffer.from(row.b64, 'base64'))
    return undefined
  },
}

// ------------------------------------------------------------------ PARENT PORTAL
// Staff with "parents.portal" give a parent a PIN. The parent logs in with phone + PIN
// and can only see their own children, fees, payments and today's trips.
routes['POST /api/parents/:id/pin'] = async (req, body, params) => {
  const user = await needUser(req, 'parents.portal')
  const pin = String(body.pin || '')
  if (!/^\d{4,6}$/.test(pin)) fail(400, 'PIN must be 4 to 6 digits')
  const p = (await query(`update ${T('parents')} set pin_hash = $1, portal_enabled = true where id = $2 returning id, name`, [hashPassword(pin), params.id]))[0]
  if (!p) fail(404, 'Parent not found - wait for the parent to sync, then try again')
  await query(`insert into ${T('audit_logs')} (id, user_id, user_name, action, entity, entity_id, details) values ($1,$2,$3,'portal_pin','parent',$4,$5) returning id`,
    [crypto.randomUUID(), user.id, user.name, p.id, p.name])
  return { ok: true }
}

const digits = (s) => String(s || '').replace(/\D/g, '')
const last8 = (s) => digits(s).slice(-8)

routes['POST /api/parent/login'] = async (req, body) => {
  const phone = last8(body.phone)
  const key = `parent|${req.socket.remoteAddress}|${phone}`
  if (tooManyAttempts(key)) fail(429, 'Too many wrong attempts. Wait 15 minutes and try again.')
  if (phone.length < 8) fail(400, 'Enter your phone number')
  const rows = await query(`select id, name, phone, phone2, pin_hash, portal_enabled, active from ${T('parents')} where pin_hash is not null`)
  const p = rows.find((r) => (last8(r.phone) === phone || last8(r.phone2) === phone) && r.portal_enabled !== false && r.active !== false && checkPassword(String(body.pin || ''), r.pin_hash))
  if (!p) { recordFailure(key); fail(401, 'Wrong phone number or PIN') }
  clearFailures(key)
  return { token: makeToken(`parent:${p.id}`), name: p.name }
}

async function parentFromRequest(req) {
  const h = req.headers.authorization || ''
  const sub = readToken(h.startsWith('Bearer ') ? h.slice(7) : null)
  if (!sub || !sub.startsWith('parent:')) fail(401, 'Please log in again')
  const p = (await query(`select * from ${T('parents')} where id = $1`, [sub.slice(7)]))[0]
  if (!p || p.portal_enabled === false || p.active === false) fail(401, 'Portal access is switched off. Contact the office.')
  return p
}

routes['GET /api/parent/me'] = async (req) => {
  const p = await parentFromRequest(req)
  const s = (await query(`select business_name, slogan, phone, whatsapp, email, address, currency, receipt_footer, logo_url from ${T('settings')} where id = 'main'`))[0] || {}
  const students = await query(
    `select st.id, st.name, st.grade, st.status, st.trip_type, st.plan, st.fee, sc.name as school, r.name as route, r.morning_start, r.afternoon_start,
            sp.name as stop, sp.pickup_time, sp.dropoff_time, b.reg_no as bus, b.name as bus_name, d.name as driver, d.phone as driver_phone
     from ${T('students')} st
     left join ${T('schools')} sc on sc.id = st.school_id
     left join ${T('routes')} r on r.id = st.route_id
     left join ${T('stops')} sp on sp.id = st.stop_id
     left join ${T('buses')} b on b.id = r.bus_id
     left join ${T('profiles')} d on d.id = coalesce(r.driver_id, b.driver_id)
     where st.parent_id = $1 order by st.name`, [p.id])
  const ids = students.map((x) => x.id)
  const att = ids.length ? await query(
    `select a.student_id, a.date, a.session, a.status, a.at from ${T('attendance')} a
     where a.student_id = any($1::text[]) and a.date >= (current_date - 14) order by a.date desc, a.at desc`, [`{${ids.map((i) => `"${i}"`).join(',')}}`]) : []
  const charges = await query(
    `select c.id, c.student_id, c.period_label, c.due_date, c.amount, c.description, c.created_at,
            coalesce((select sum(al.amount) from ${T('allocations')} al join ${T('payments')} pm on pm.id = al.payment_id
                      where al.charge_id = c.id and coalesce(pm.status,'ok') <> 'void'), 0) as paid
     from ${T('charges')} c where c.parent_id = $1 and coalesce(c.status,'open') <> 'void' order by c.period_start, c.created_at`, [p.id])
  const payments = await query(
    `select id, receipt_no, date, amount, method, method_other, provider, reference, payer, session, student_id, currency, original_amount, exchange_rate, created_at
     from ${T('payments')} where parent_id = $1 and coalesce(status,'ok') <> 'void' order by date desc, created_at desc`, [p.id])
  const allocs = await query(
    `select al.payment_id, al.charge_id, al.student_id, al.amount from ${T('allocations')} al
     join ${T('payments')} pm on pm.id = al.payment_id where pm.parent_id = $1 and coalesce(pm.status,'ok') <> 'void'`, [p.id])
  const charged = charges.reduce((a, c) => a + Number(c.amount), 0)
  const paidTotal = payments.reduce((a, x) => a + Number(x.amount), 0)
  const allocated = allocs.reduce((a, x) => a + Number(x.amount), 0)
  return {
    business: s, parent: { id: p.id, name: p.name, phone: p.phone },
    students: students.map(out), attendance: att.map(out), charges: charges.map(out), payments: payments.map(out), allocations: allocs,
    totals: { charged, paid: paidTotal, owed: Math.max(0, charged - allocated), credit: Math.max(0, paidTotal - allocated) },
  }
}

const compiled = Object.entries(routes).map(([key, fn]) => {
  const [method, pattern] = key.split(' ')
  const names = []
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)' }) + '$')
  return { method, re, names, fn }
})

// ------------------------------------------------------------------ static files (the app)
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain',
}
function serveStatic(req, res, pathname) {
  if (!fs.existsSync(DIST)) {
    return send(res, 200, '<h2>School Bus Manager API is running.</h2><p>Run <code>npm run build</code> to build the app, or use <code>npm run dev</code> while developing.</p>', { 'Content-Type': 'text/html' })
  }
  let file = path.normalize(path.join(DIST, decodeURIComponent(pathname)))
  if (!file.startsWith(DIST)) return send(res, 403, { error: 'Forbidden' })
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html') // app routes
  const ext = path.extname(file)
  const cache = file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable'
    : ext === '.html' || pathname.endsWith('sw.js') ? 'no-cache' : 'public, max-age=3600'
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': cache })
  fs.createReadStream(file).pipe(res)
}

// ------------------------------------------------------------------ server
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'same-origin')
  if (!url.pathname.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' })
    return serveStatic(req, res, url.pathname)
  }
  try {
    for (const r of compiled) {
      if (r.method !== req.method) continue
      const m = url.pathname.match(r.re)
      if (!m) continue
      const params = Object.fromEntries(r.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]))
      const body = req.method === 'POST' ? await readBody(req) : {}
      const result = await r.fn(req, body, params, url, res)
      if (result !== undefined) send(res, 200, result)
      return
    }
    send(res, 404, { error: 'Not found' })
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message })
    console.error(e)
    const dbDown = /ECONNREFUSED|ENOTFOUND|password authentication|does not exist|timeout/i.test(e.message)
    send(res, 500, { error: dbDown ? `Database problem: ${e.message}` : 'Server error - see server logs' })
  }
})

// Adds any NEW columns of a newer app version to the existing database. Never deletes data.
const PG_TYPE = { text: 'text', num: 'numeric(14,3)', int: 'integer', bool: 'boolean', ts: 'timestamptz', date: 'date' }
async function upgradeDatabase() {
  for (const [table, cols] of Object.entries(SCHEMA)) {
    const have = new Set((await query(
      `select column_name from information_schema.columns where table_schema = 'schoolbus' and table_name = $1`, [table])).map((r) => r.column_name))
    if (!have.size) continue
    const missing = Object.entries(cols).filter(([c]) => !have.has(c))
    if (!missing.length) continue
    await query(`alter table ${T(table)} ${missing.map(([c, t]) => `add column if not exists "${c}" ${PG_TYPE[t]}`).join(', ')}`)
    console.log(`  Database upgraded: ${table} + ${missing.map(([c]) => c).join(', ')}`)
    // v1.1: drivers may collect bus fares (added once, when this version first starts)
    if (table === 'payments' && missing.some(([c]) => c === 'payer')) {
      await query(`update ${T('roles')} set permissions = (permissions::jsonb || '["fares.collect"]'::jsonb)::text where id = 'driver' and permissions not like '%fares.collect%' returning id`)
    }
  }
}

async function start() {
  try {
    await query(`select 1 from ${T('settings')} limit 1`)
  } catch (e) {
    console.error('\n  Could not use the School Bus Manager database:', e.message)
    console.error('  1) Check DATABASE_URL in .env (password, host, database name)')
    console.error('  2) Run database/schoolbus_database.sql in pgAdmin 4 (Query Tool) first.\n')
    process.exit(1)
  }
  try { await upgradeDatabase() } catch (e) { console.error('  Could not upgrade the database automatically:', e.message) }
  await loadSecret()
  server.listen(PORT, () => {
    const db = new URL(databaseUrl())
    const host = `${db.hostname}${db.pathname}`
    console.log(`\n  School Bus Manager server running on http://localhost:${PORT}`)
    console.log(`  Database: ${host}\n`)
  })
}

process.on('SIGTERM', () => server.close(() => pool.end().then(() => process.exit(0))))
start()
