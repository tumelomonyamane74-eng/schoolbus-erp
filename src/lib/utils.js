export const n = (v) => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}

export const round2 = (v) => Math.round(n(v) * 100) / 100

export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 3) | 8).toString(16)
  })
}

export const nowISO = () => new Date().toISOString()

export function localDate(d = new Date()) {
  const x = new Date(d)
  const p = (v) => String(v).padStart(2, '0')
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`
}
export const todayStr = () => localDate(new Date())
export const dayOf = (iso) => (iso ? (iso.length === 10 ? iso : localDate(iso)) : '')
export const inRange = (iso, from, to) => {
  const d = dayOf(iso)
  if (!d) return false
  return (!from || d >= from) && (!to || d <= to)
}
export function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T12:00:00')
  d.setDate(d.getDate() + days)
  return localDate(d)
}

let CURRENCY = 'M'
export const setCurrency = (c) => { CURRENCY = c || 'M' }
export function money(v) {
  const x = n(v)
  const s = Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${x < 0 ? '-' : ''}${CURRENCY} ${s}`
}
export const qtyFmt = (v) => {
  const x = n(v)
  return Number.isInteger(x) ? String(x) : x.toFixed(2)
}
export const pct = (v) => `${(n(v) * 100).toFixed(1)}%`

export function fmtDate(iso) {
  if (!iso) return ''
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso)
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}
export function fmtDateTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}

// A short code per device so receipt numbers made offline on two phones never clash.
export function deviceCode() {
  let c = null
  try { c = localStorage.getItem('schoolbus_device') } catch {}
  if (!c) {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    c = abc[Math.floor(Math.random() * abc.length)] + abc[Math.floor(Math.random() * abc.length)]
    try { localStorage.setItem('schoolbus_device', c) } catch {}
  }
  return c
}

// e.g. R251121-K7-004
export function nextDocNo(prefix, rows, field) {
  const d = todayStr().slice(2).replace(/-/g, '')
  const dev = deviceCode()
  const stem = `${prefix}${d}-${dev}-`
  let max = 0
  for (const r of rows) {
    const v = r[field]
    if (v && v.startsWith(stem)) max = Math.max(max, parseInt(v.slice(stem.length), 10) || 0)
  }
  return stem + String(max + 1).padStart(3, '0')
}

// Lesotho numbers: 5xxxxxxx / 6xxxxxxx -> 266xxxxxxxx for WhatsApp links
export function waNumber(phone) {
  if (!phone) return ''
  let d = String(phone).replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  if (d.startsWith('0')) d = d.slice(1)
  if (d.length === 8) d = '266' + d
  return d
}
export function whatsappLink(phone, text) {
  const num = waNumber(phone)
  return `https://wa.me/${num}?text=${encodeURIComponent(text)}`
}

export function downloadFile(filename, content, type = 'text/plain') {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function toCSV(rows, columns) {
  const esc = (v) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const head = columns.map((c) => esc(c.label)).join(',')
  const body = rows.map((r) => columns.map((c) => esc(typeof c.value === 'function' ? c.value(r) : r[c.value])).join(','))
  return [head, ...body].join('\n')
}

export const by = (key, dir = 1) => (a, b) => {
  const x = typeof key === 'function' ? key(a) : a[key]
  const y = typeof key === 'function' ? key(b) : b[key]
  return x > y ? dir : x < y ? -dir : 0
}

export const sum = (arr, f = (x) => x) => arr.reduce((s, x) => s + n(f(x)), 0)

export function groupBy(arr, f) {
  const m = new Map()
  for (const x of arr) {
    const k = f(x)
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(x)
  }
  return m
}

// Database rows can contain null; form inputs need '' instead
export const noNull = (row) => Object.fromEntries(Object.entries(row || {}).map(([k, v]) => [k, v === null ? '' : v]))
