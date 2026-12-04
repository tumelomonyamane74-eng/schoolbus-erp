// School Bus Manager data layer (works offline)
// ---------------------------------------------------------------
// Every screen reads from a copy of the database kept ON THE PHONE.
// That is why the app keeps working with no internet.
//
//  - Every change is saved on the phone at once AND put in an "outbox".
//  - When there is internet, the outbox is sent to the School Bus Manager server,
//    which checks the user's permissions and saves it in PostgreSQL.
//  - Changes made by other users/devices are downloaded ("pulled").
// ---------------------------------------------------------------
import { useSyncExternalStore } from 'react'
import { TABLES, cleanRow } from './schema'
import { nowISO, uid } from './utils'

const KEY = 'schoolbus_erp_v1'
const TOKEN_KEY = 'schoolbus_token'
const USER_KEY = 'schoolbus_user'
// When the app and server are on the same address (normal), leave this empty.
const API_BASE = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '')

function emptyState() {
  const tables = {}
  for (const t of TABLES) tables[t] = []
  return { tables, outbox: [], failed: [], cursor: null, lastSync: null }
}

function load() {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return emptyState()
    const s = JSON.parse(raw)
    const base = emptyState()
    return { ...base, ...s, tables: { ...base.tables, ...(s.tables || {}) } }
  } catch {
    return emptyState()
  }
}

let state = load()
let version = 0
let batching = 0
let dirty = false
const listeners = new Set()
const indexCache = new Map()

export const syncStatus = { syncing: false, error: null, online: typeof navigator === 'undefined' ? true : navigator.onLine }

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch (e) {
    console.error('Could not save data on this device', e)
    syncStatus.error = 'Phone storage is full'
  }
}
function notify() {
  version++
  listeners.forEach((l) => l())
}
function changed() {
  if (batching) { dirty = true; return }
  persist()
  notify()
}

// ---------------------------------------------------------------- API
export class ApiError extends Error {
  constructor(status, msg) { super(msg); this.status = status }
}
export const getToken = () => localStorage.getItem(TOKEN_KEY)
let onUnauthorized = () => {}
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn }

export async function api(path, { method = 'GET', body } = {}) {
  let res
  try {
    res = await fetch(API_BASE + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'No internet connection (or the server is starting up - try again in a minute)')
  }
  let data = {}
  try { data = await res.json() } catch {}
  if (!res.ok) {
    if (res.status === 401 && getToken()) onUnauthorized()
    throw new ApiError(res.status, data.error || `Server error (${res.status})`)
  }
  return data
}

// ---------------------------------------------------------------- store
export const db = {
  all(table) {
    return state.tables[table] || []
  },
  get(table, id) {
    if (!id) return undefined
    const arr = state.tables[table] || []
    let c = indexCache.get(table)
    if (!c || c.arr !== arr) {
      c = { arr, map: new Map(arr.map((r) => [r.id, r])) }
      indexCache.set(table, c)
    }
    return c.map.get(id)
  },
  upsert(table, rowOrRows) {
    const rows = (Array.isArray(rowOrRows) ? rowOrRows : [rowOrRows]).map((r) => ({
      ...r, id: r.id || uid(), created_at: r.created_at || nowISO(), updated_at: nowISO(),
    }))
    const arr = [...(state.tables[table] || [])]
    const pos = new Map(arr.map((r, i) => [r.id, i]))
    for (const r of rows) {
      if (pos.has(r.id)) arr[pos.get(r.id)] = { ...arr[pos.get(r.id)], ...r }
      else { pos.set(r.id, arr.length); arr.push(r) }
    }
    state.tables = { ...state.tables, [table]: arr }
    state.outbox.push({ op: 'upsert', table, rows: rows.map((r) => cleanRow(table, arr[pos.get(r.id)])) })
    scheduleFlush()
    changed()
    return rows.length === 1 && !Array.isArray(rowOrRows) ? arr[pos.get(rows[0].id)] : rows
  },
  remove(table, id) {
    state.tables = { ...state.tables, [table]: (state.tables[table] || []).filter((r) => r.id !== id) }
    state.outbox.push({ op: 'delete', table, id })
    scheduleFlush()
    changed()
  },
  // Put rows into the phone copy only (used for data that came FROM the server)
  local(table, row) {
    const arr = [...(state.tables[table] || [])]
    const i = arr.findIndex((r) => r.id === row.id)
    if (i >= 0) arr[i] = { ...arr[i], ...row }
    else arr.push(row)
    state.tables = { ...state.tables, [table]: arr }
    changed()
  },
  batch(fn) {
    batching++
    try {
      return fn()
    } finally {
      batching--
      if (!batching && dirty) { dirty = false; changed() }
    }
  },
  subscribe(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
  version: () => version,
  pending: () => state.outbox.length,
  failed: () => state.failed,
  clearFailed() { state.failed = []; changed() },
  lastSync: () => state.lastSync,
  exportAll() {
    return JSON.stringify({ app: 'School Bus Manager', exported_at: nowISO(), tables: state.tables }, null, 1)
  },
  importAll(data) {
    if (!data.tables) throw new Error('This is not a School Bus Manager backup file')
    db.batch(() => {
      for (const t of TABLES) {
        if (t === 'profiles') continue // users are created with passwords on the server
        const rows = data.tables[t] || []
        if (rows.length) db.upsert(t, rows)
      }
    })
  },
}

export function useDB() {
  useSyncExternalStore(db.subscribe, db.version)
  return db
}

// ---------------------------------------------------------------- login
export const cachedUser = () => {
  try { return JSON.parse(localStorage.getItem(USER_KEY)) } catch { return null }
}
function rememberLogin(token, user) {
  const prev = cachedUser()
  // Different person on this phone -> start with a clean copy of the data
  if (prev && user && prev.id !== user.id && state.outbox.length === 0) state = emptyState()
  localStorage.setItem(TOKEN_KEY, token)
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user))
  persist()
}
export async function login(username, password) {
  const { token, user } = await api('/api/login', { method: 'POST', body: { username, password } })
  rememberLogin(token, user)
  await pull(true)
  return user
}
export async function setupBusiness(form) {
  const { token } = await api('/api/setup', { method: 'POST', body: form })
  localStorage.setItem(TOKEN_KEY, token)
  const { user } = await api('/api/me')
  rememberLogin(token, user)
  await pull(true)
  return user
}
export async function logout({ force } = {}) {
  await flush()
  if (state.outbox.length && !force) return false
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
  state = emptyState()
  persist()
  notify()
  return true
}

// ---------------------------------------------------------------- sync
let flushing = false
let flushTimer = null
function scheduleFlush() {
  clearTimeout(flushTimer)
  flushTimer = setTimeout(() => flush(), 500)
}

export async function flush() {
  if (flushing || !getToken() || !navigator.onLine || !state.outbox.length) return
  flushing = true
  syncStatus.syncing = true
  notify()
  try {
    while (state.outbox.length) {
      const batch = state.outbox.slice(0, 100)
      const { results } = await api('/api/sync/push', { method: 'POST', body: { ops: batch } })
      results.forEach((r, i) => {
        if (!r.ok) state.failed.push({ ...batch[i], rows: undefined, error: r.error, at: nowISO() })
      })
      state.outbox.splice(0, batch.length)
      persist()
    }
    syncStatus.error = null
  } catch (e) {
    syncStatus.error = e.status === 0 ? 'Offline - changes are saved on this phone and will upload later' : e.message
  } finally {
    flushing = false
    syncStatus.syncing = false
    notify()
  }
}

let pulling = false
export async function pull(full = false) {
  if (pulling || !getToken() || !navigator.onLine) return
  await flush()
  if (state.outbox.length) return // still offline - keep local changes safe
  pulling = true
  syncStatus.syncing = true
  notify()
  try {
    const since = full || !state.cursor ? '' : `?since=${encodeURIComponent(state.cursor)}`
    const data = await api(`/api/sync/pull${since}`)
    if (state.outbox.length) return // user made changes while downloading; next pull will catch up
    const next = { ...state.tables }
    for (const t of TABLES) {
      const rows = data.tables[t]
      if (!rows) { if (data.full) next[t] = []; continue }
      if (data.full) next[t] = rows
      else if (rows.length) {
        const map = new Map(next[t].map((r) => [r.id, r]))
        for (const r of rows) map.set(r.id, r)
        next[t] = [...map.values()]
      }
    }
    for (const d of data.deleted || []) {
      if (next[d.table_name]) next[d.table_name] = next[d.table_name].filter((r) => r.id !== d.row_id)
    }
    state.tables = next
    state.cursor = data.cursor
    state.lastSync = nowISO()
    syncStatus.error = null
    // keep the cached login user fresh (role changes etc.)
    const me = cachedUser()
    const fresh = me && next.profiles.find((p) => p.id === me.id)
    if (fresh) localStorage.setItem(USER_KEY, JSON.stringify(fresh))
  } catch (e) {
    syncStatus.error = e.status === 0 ? 'Offline - working from the copy on this phone' : e.message
  } finally {
    pulling = false
    syncStatus.syncing = false
    persist()
    notify()
  }
}

let started = false
export function startAutoSync() {
  if (started) return
  started = true
  window.addEventListener('online', () => { syncStatus.online = true; pull() })
  window.addEventListener('offline', () => { syncStatus.online = false; notify() })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull() })
  setInterval(() => pull(), 30_000)
}
