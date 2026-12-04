// School Bus Manager - business rules
// ---------------------------------------------------------------
// MONEY IN
//   charges     = fees parents MUST pay (one per student per month/term/year)
//   payments    = money ACTUALLY received
//   allocations = which charges a payment paid (partial payments allowed)
//   Outstanding = charges - allocated payments.  Extra money = parent credit.
// MONEY OUT
//   fuel_logs, maintenance, expenses (per bus where possible)
// "Fees charged" and "money received" are always kept separate, and
// income is never treated as profit: profit = received - expenses.
// ---------------------------------------------------------------
import { db } from './db'
import { n, round2, nowISO, todayStr, inRange, dayOf, nextDocNo, sum, addDays, localDate, uid } from './utils'

// ---------------------------------------------------------------- constants
export const PAYMENT_METHODS = [
  { id: 'cash', label: 'Cash' },
  { id: 'mpesa', label: 'M-Pesa' },
  { id: 'ecocash', label: 'EcoCash' },
  { id: 'card', label: 'Card' },
  { id: 'bank', label: 'Bank transfer' },
  { id: 'other', label: 'Other' },
]
// Methods a driver may accept on the bus
export const BUS_METHODS = ['cash', 'mpesa', 'ecocash']
export const methodLabel = (m, other, provider) => {
  if (m === 'mobile_money') return provider === 'EcoCash' ? 'EcoCash' : provider === 'M-Pesa' ? 'M-Pesa' : 'Mobile money' // older records
  if (m === 'other' && other) return other
  return PAYMENT_METHODS.find((x) => x.id === m)?.label || m || '-'
}
export const payerLabel = (p) => {
  if (p?.payer === 'student') return `${db.get('students', p.student_id)?.name || 'Student'} (paid for self)`
  return db.get('parents', p?.parent_id)?.name || '-'
}
export const CURRENCIES = [{ id: 'LSL', label: 'Maloti (LSL)' }, { id: 'ZAR', label: 'Rand (ZAR)' }]
export const zarRate = () => n(db.get('settings', 'main')?.zar_rate) || 1
export const toLSL = (amount, currency) => round2(currency === 'ZAR' ? n(amount) * zarRate() : n(amount))

export const PLANS = [
  { id: 'monthly', label: 'Monthly' },
  { id: 'termly', label: 'Per term' },
  { id: 'annual', label: 'Per year' },
  { id: 'daily', label: 'Pays per trip (daily fare)' },
]
export const planLabel = (p) => PLANS.find((x) => x.id === p)?.label || p
export const TRIP_TYPES = [
  { id: 'both', label: 'Morning & afternoon' },
  { id: 'morning', label: 'Morning only' },
  { id: 'afternoon', label: 'Afternoon only' },
]
export const STUDENT_STATUS = [
  { id: 'active', label: 'Active', color: 'green' },
  { id: 'paused', label: 'Paused', color: 'orange' },
  { id: 'left', label: 'Left', color: 'gray' },
]
export const MAINT_TYPES = ['Service', 'Repair', 'Tyres', 'Brakes', 'Battery', 'Electrical', 'Body work', 'Inspection / Roadworthy', 'Other']
export const EXPENSE_CATEGORIES = [
  'Driver wages', 'Assistant wages', 'Insurance', 'Licences & permits', 'Tolls & parking', 'Cleaning', 'Phone & data',
  'Bank & mobile money fees', 'Office & stationery', 'Tracking / GPS', 'Other',
]
export const BUS_DOCS = [
  { key: 'licence_expiry', label: 'Vehicle licence disc' },
  { key: 'insurance_expiry', label: 'Insurance' },
  { key: 'roadworthy_expiry', label: 'Roadworthy certificate' },
  { key: 'permit_expiry', label: 'Operating permit' },
  { key: 'next_service_date', label: 'Next service' },
]
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const monthLabel = (ym) => `${MONTHS[parseInt(ym.slice(5, 7), 10) - 1]} ${ym.slice(0, 4)}`

// ---------------------------------------------------------------- audit
export function audit(user, action, entity, entity_id, details = '') {
  db.upsert('audit_logs', { user_id: user?.id, user_name: user?.name, action, entity, entity_id, details: typeof details === 'string' ? details : JSON.stringify(details) })
}

// ---------------------------------------------------------------- lookups
export const settings = () => db.get('settings', 'main') || {}
export const activeStudents = () => db.all('students').filter((s) => (s.status || 'active') === 'active')
export const busOfRoute = (routeId) => db.get('buses', db.get('routes', routeId)?.bus_id)
export const studentsOnRoute = (routeId, session) =>
  activeStudents().filter((s) => s.route_id === routeId && (!session || s.trip_type === 'both' || !s.trip_type || s.trip_type === session))

// ---------------------------------------------------------------- balances (memoised)
let memo = { key: null }
function money() {
  const ch = db.all('charges'), pa = db.all('payments'), al = db.all('allocations')
  if (memo.ch === ch && memo.pa === pa && memo.al === al) return memo
  const okPay = new Map(pa.filter((p) => p.status !== 'void').map((p) => [p.id, p]))
  const paidByCharge = new Map(), allocByPayment = new Map(), paidByStudent = new Map()
  for (const a of al) {
    if (!okPay.has(a.payment_id)) continue
    paidByCharge.set(a.charge_id, (paidByCharge.get(a.charge_id) || 0) + n(a.amount))
    allocByPayment.set(a.payment_id, (allocByPayment.get(a.payment_id) || 0) + n(a.amount))
    if (a.student_id) paidByStudent.set(a.student_id, (paidByStudent.get(a.student_id) || 0) + n(a.amount))
  }
  memo = { ch, pa, al, okPay, paidByCharge, allocByPayment, paidByStudent }
  return memo
}
export const chargePaid = (c) => round2(money().paidByCharge.get(c.id) || 0)
export const chargeDue = (c) => (c.status === 'void' ? 0 : round2(n(c.amount) - chargePaid(c)))
export const paymentUnallocated = (p) => (p.status === 'void' ? 0 : round2(n(p.amount) - (money().allocByPayment.get(p.id) || 0)))
export const openCharges = (filter) => db.all('charges').filter((c) => c.status !== 'void' && (!filter || filter(c)) && chargeDue(c) > 0.004)
  .sort((a, b) => ((a.period_start || a.created_at) > (b.period_start || b.created_at) ? 1 : -1))

export function studentAccount(studentId) {
  const charges = db.all('charges').filter((c) => c.student_id === studentId && c.status !== 'void')
  const charged = round2(sum(charges, (c) => c.amount))
  const paid = round2(money().paidByStudent.get(studentId) || 0)
  return { charged, paid, owed: round2(Math.max(0, charged - paid)) }
}
export function parentAccount(parentId) {
  const charges = db.all('charges').filter((c) => c.parent_id === parentId && c.status !== 'void')
  const payments = db.all('payments').filter((p) => p.parent_id === parentId && p.status !== 'void')
  const charged = round2(sum(charges, (c) => c.amount))
  const received = round2(sum(payments, (p) => p.amount))
  const owed = round2(sum(charges, chargeDue))
  const credit = round2(sum(payments, paymentUnallocated))
  return { charged, received, owed, credit }
}
export const parentsOwing = () => db.all('parents').map((p) => ({ parent: p, ...parentAccount(p.id) })).filter((x) => x.owed > 0.004).sort((a, b) => b.owed - a.owed)

// ---------------------------------------------------------------- charges (billing)
export function periodFor(plan, { month, termLabel, termStart, termEnd, year }) {
  if (plan === 'monthly') {
    const start = `${month}-01`
    const d = new Date(+month.slice(0, 4), +month.slice(5, 7), 0)
    return { key: `M:${month}`, label: monthLabel(month), start, end: localDate(d) }
  }
  if (plan === 'termly') return { key: `T:${termLabel.trim().toUpperCase()}`, label: termLabel.trim(), start: termStart, end: termEnd }
  return { key: `Y:${year}`, label: `Year ${year}`, start: `${year}-01-01`, end: `${year}-12-31` }
}

// Creates one charge per active student on that plan (skips students already charged for the period)
export function generateCharges(user, plan, period, dueDate, onlyIds) {
  const existing = new Set(db.all('charges').filter((c) => c.status !== 'void' && c.period_key === period.key).map((c) => c.student_id))
  const targets = activeStudents().filter((s) => (s.plan || 'monthly') === plan && plan !== 'daily' && (!onlyIds || onlyIds.includes(s.id)))
    .filter((s) => !existing.has(s.id) && n(s.fee) > 0)
    .filter((s) => !s.start_date || s.start_date <= period.end)
  db.batch(() => {
    for (const s of targets) {
      const route = db.get('routes', s.route_id)
      db.upsert('charges', {
        student_id: s.id, parent_id: s.parent_id, school_id: s.school_id, route_id: s.route_id, bus_id: route?.bus_id || null,
        plan, period_key: period.key, period_label: period.label, period_start: period.start, period_end: period.end,
        due_date: dueDate || period.start, amount: round2(s.fee), description: `Transport fee - ${period.label}`, status: 'open', created_by: user?.id,
      })
    }
    for (const pid of new Set(targets.map((s) => s.parent_id))) allocateParent(pid)
    audit(user, 'generate_charges', 'charges', period.key, `${targets.length} students, ${period.label}`)
  })
  return { created: targets.length, skipped: activeStudents().filter((s) => (s.plan || 'monthly') === plan).length - targets.length }
}

export function addCharge(user, student, { amount, label, description, due_date }) {
  const route = db.get('routes', student.route_id)
  return db.batch(() => {
    const c = db.upsert('charges', {
      student_id: student.id, parent_id: student.parent_id, school_id: student.school_id, route_id: student.route_id, bus_id: route?.bus_id || null,
      plan: 'once', period_key: `X:${uid()}`, period_label: label || 'Once-off', period_start: todayStr(), period_end: todayStr(),
      due_date: due_date || todayStr(), amount: round2(amount), description: description || label, status: 'open', created_by: user?.id,
    })
    allocateParent(student.parent_id)
    audit(user, 'charge', 'student', student.id, `${label} ${amount}`)
    return c
  })
}

export function voidCharge(user, charge, reason) {
  db.batch(() => {
    for (const a of db.all('allocations').filter((x) => x.charge_id === charge.id)) db.remove('allocations', a.id)
    db.upsert('charges', { id: charge.id, status: 'void', description: `${charge.description || ''} (VOID: ${reason || ''})` })
    allocateParent(charge.parent_id)
    audit(user, 'void_charge', 'charge', charge.id, reason)
  })
}

// ---------------------------------------------------------------- payments
// For a student with no parent on record (pays for themself)
export function allocateStudent(studentId) {
  if (!studentId) return
  for (const p of db.all('payments').filter((x) => x.student_id === studentId && !x.parent_id && x.status !== 'void')) {
    let left = paymentUnallocated(p)
    for (const c of openCharges((c) => c.student_id === studentId)) {
      if (left <= 0.004) break
      const pay = round2(Math.min(left, chargeDue(c)))
      if (pay <= 0) continue
      db.upsert('allocations', { payment_id: p.id, charge_id: c.id, student_id: studentId, parent_id: null, amount: pay })
      left = round2(left - pay)
    }
  }
}

// A child pays the fare for one trip on the bus (e.g. Nthabi pays M15 cash in the morning).
// Creates the trip charge and the payment together, so the fare is income for that student, route and bus.
export function fareCharge(studentId, date, session) {
  return db.all('charges').find((c) => c.student_id === studentId && c.period_key === `D:${date}:${session}` && c.status !== 'void')
}
export function payFare(user, { student, trip, amount, method, reference }) {
  amount = round2(amount)
  if (amount <= 0) throw new Error('Enter the fare amount')
  if (!BUS_METHODS.includes(method)) throw new Error('On the bus, use Cash, M-Pesa or EcoCash')
  const date = trip?.date || todayStr(), session = trip?.session || 'morning'
  if (fareCharge(student.id, date, session)) throw new Error(`${student.name} has already paid for this trip`)
  const route = db.get('routes', trip?.route_id || student.route_id)
  const label = `${session === 'morning' ? 'Morning' : 'Afternoon'} trip ${date.slice(8, 10)}/${date.slice(5, 7)}`
  return db.batch(() => {
    const c = db.upsert('charges', {
      student_id: student.id, parent_id: student.parent_id || null, school_id: student.school_id, route_id: route?.id || student.route_id, bus_id: trip?.bus_id || route?.bus_id || null,
      plan: 'daily', period_key: `D:${date}:${session}`, period_label: label, period_start: date, period_end: date, due_date: date,
      amount, description: `Bus fare - ${label}`, status: 'open', created_by: user?.id,
    })
    const p = db.upsert('payments', {
      receipt_no: nextDocNo('RC', db.all('payments'), 'receipt_no'), parent_id: student.parent_id || null, student_id: student.id, payer: 'student',
      date, amount, method, method_other: '', provider: '', reference: reference || '', currency: 'LSL', original_amount: amount, exchange_rate: 1,
      notes: `Paid on the bus`, status: 'ok', created_by: user?.id, trip_id: trip?.id || null, session,
    })
    db.upsert('allocations', { payment_id: p.id, charge_id: c.id, student_id: student.id, parent_id: student.parent_id || null, amount })
    audit(user, 'fare', 'student', student.id, `${student.name} paid ${amount} ${methodLabel(method)} (${label})`)
    return p
  })
}
// Fares collected on the bus: per trip or per day (what the driver must hand in)
export function faresFor(filter) {
  const pays = db.all('payments').filter((p) => p.status !== 'void' && p.payer === 'student' && p.session && filter(p))
  const by = {}
  for (const p of pays) by[p.method] = round2((by[p.method] || 0) + n(p.amount))
  return { list: pays, total: round2(sum(pays, (p) => p.amount)), byMethod: by }
}
// Uses any unallocated money of the parent to pay their oldest open charges
export function allocateParent(parentId, preferStudentId) {
  if (!parentId) return
  const pays = db.all('payments').filter((p) => p.parent_id === parentId && p.status !== 'void').sort((a, b) => ((a.date || '') + a.created_at > (b.date || '') + b.created_at ? 1 : -1))
  for (const p of pays) {
    let left = paymentUnallocated(p)
    if (left <= 0.004) continue
    const target = p.student_id || preferStudentId
    const charges = openCharges((c) => c.parent_id === parentId)
      .sort((a, b) => (a.student_id === target ? 0 : 1) - (b.student_id === target ? 0 : 1) || ((a.period_start || '') > (b.period_start || '') ? 1 : -1))
    for (const c of charges) {
      if (left <= 0.004) break
      const pay = round2(Math.min(left, chargeDue(c)))
      if (pay <= 0) continue
      db.upsert('allocations', { payment_id: p.id, charge_id: c.id, student_id: c.student_id, parent_id: parentId, amount: pay })
      left = round2(left - pay)
    }
  }
}

export function recordPayment(user, data) {
  const currency = data.currency || 'LSL'
  const rate = currency === 'ZAR' ? zarRate() : 1
  const original = round2(data.amount)
  const amount = round2(original * rate)
  if (amount <= 0) throw new Error('Enter the amount received')
  const payer = data.payer === 'student' ? 'student' : 'parent'
  if (payer === 'student' && !data.student_id) throw new Error('Choose the student who paid')
  const parentId = data.parent_id || (data.student_id ? db.get('students', data.student_id)?.parent_id : '') || ''
  if (payer === 'parent' && !parentId) throw new Error('Choose the parent who paid')
  return db.batch(() => {
    const p = db.upsert('payments', {
      receipt_no: nextDocNo('RC', db.all('payments'), 'receipt_no'), parent_id: parentId || null, student_id: data.student_id || null, payer,
      date: data.date || todayStr(), amount, method: data.method || 'cash', method_other: data.method_other || '', provider: data.provider || '',
      reference: data.reference || '', currency, original_amount: original, exchange_rate: rate, notes: data.notes || '', status: 'ok', created_by: user?.id, proof_url: data.proof_url || null,
    })
    if (parentId) allocateParent(parentId, data.student_id); else allocateStudent(data.student_id)
    audit(user, 'payment', 'payment', p.id, `${p.receipt_no} ${amount} ${methodLabel(p.method, p.method_other, p.provider)}`)
    return p
  })
}

export function voidPayment(user, payment, reason) {
  db.batch(() => {
    for (const a of db.all('allocations').filter((x) => x.payment_id === payment.id)) db.remove('allocations', a.id)
    db.upsert('payments', { id: payment.id, status: 'void', void_reason: reason || '' })
    allocateParent(payment.parent_id)
    audit(user, 'void_payment', 'payment', payment.id, `${payment.receipt_no}: ${reason || ''}`)
  })
}

// ---------------------------------------------------------------- fleet
export function busOdometer(busId) {
  const b = db.get('buses', busId)
  const fuel = db.all('fuel_logs').filter((f) => f.bus_id === busId).map((f) => n(f.odometer))
  const trips = db.all('trips').filter((t) => t.bus_id === busId).map((t) => n(t.end_odometer || t.start_odometer))
  const maint = db.all('maintenance').filter((m) => m.bus_id === busId).map((m) => n(m.odometer))
  return Math.max(n(b?.odometer), ...fuel, ...trips, ...maint, 0)
}

// Fuel efficiency from consecutive fill-ups with odometer readings
export function fuelEfficiency(busId) {
  const logs = db.all('fuel_logs').filter((f) => f.bus_id === busId && n(f.odometer) > 0).sort((a, b) => n(a.odometer) - n(b.odometer))
  if (logs.length < 2) return null
  const km = n(logs[logs.length - 1].odometer) - n(logs[0].odometer)
  const litres = sum(logs.slice(1), (f) => f.litres)
  const cost = sum(logs.slice(1), (f) => f.amount)
  if (km <= 0 || litres <= 0) return null
  return { km: round2(km), litres: round2(litres), kmPerLitre: round2(km / litres), costPerKm: round2(cost / km) }
}

// Documents expiring / service due
export function fleetAlerts() {
  const s = settings()
  const days = n(s.alert_days) || 30
  const today = todayStr()
  const soon = addDays(today, days)
  const out = []
  for (const b of db.all('buses').filter((x) => (x.status || 'active') !== 'retired')) {
    for (const d of BUS_DOCS) {
      const v = b[d.key]
      if (!v) { if (d.key !== 'next_service_date') out.push({ bus: b, label: d.label, date: null, level: 'missing', text: 'No date recorded' }); continue }
      if (v < today) out.push({ bus: b, label: d.label, date: v, level: 'expired', text: d.key === 'next_service_date' ? 'Service overdue' : 'Expired' })
      else if (v <= soon) out.push({ bus: b, label: d.label, date: v, level: 'soon', text: d.key === 'next_service_date' ? 'Service due soon' : 'Expires soon' })
    }
    if (n(b.next_service_km) > 0) {
      const odo = busOdometer(b.id)
      if (odo >= n(b.next_service_km)) out.push({ bus: b, label: 'Service (km)', date: null, level: 'expired', text: `Service due at ${n(b.next_service_km)} km - now ${odo} km` })
      else if (n(b.next_service_km) - odo <= 1000) out.push({ bus: b, label: 'Service (km)', date: null, level: 'soon', text: `Service in ${n(b.next_service_km) - odo} km` })
    }
  }
  for (const d of db.all('profiles').filter((p) => p.active !== false && p.licence_expiry)) {
    if (d.licence_expiry < today) out.push({ driver: d, label: `Driver licence - ${d.name}`, date: d.licence_expiry, level: 'expired', text: 'Expired' })
    else if (d.licence_expiry <= soon) out.push({ driver: d, label: `Driver licence - ${d.name}`, date: d.licence_expiry, level: 'soon', text: 'Expires soon' })
  }
  const rank = { expired: 0, soon: 1, missing: 2 }
  return out.sort((a, b) => rank[a.level] - rank[b.level] || ((a.date || '9') > (b.date || '9') ? 1 : -1))
}

// ---------------------------------------------------------------- trips & attendance
export function tripFor(routeId, date, session) {
  return db.all('trips').find((t) => t.route_id === routeId && t.date === date && t.session === session)
}
export function startTrip(user, { route_id, session, start_odometer }) {
  const route = db.get('routes', route_id)
  const existing = tripFor(route_id, todayStr(), session)
  if (existing) return existing
  const t = db.upsert('trips', {
    date: todayStr(), session, route_id, bus_id: route?.bus_id || null, driver_id: user.id, status: 'in_progress',
    started_at: nowISO(), start_odometer: n(start_odometer) || null, created_by: user.id,
  })
  audit(user, 'start_trip', 'trip', t.id, `${route?.name} ${session}`)
  return t
}
export function attendanceFor(tripId) {
  const map = new Map()
  for (const a of db.all('attendance').filter((x) => x.trip_id === tripId)) map.set(a.student_id, a)
  return map
}
export function markAttendance(user, trip, student, status) {
  const existing = attendanceFor(trip.id).get(student.id)
  return db.upsert('attendance', {
    ...(existing ? { id: existing.id } : {}), trip_id: trip.id, student_id: student.id, date: trip.date, session: trip.session,
    route_id: trip.route_id, status, at: nowISO(), by: user.id,
  })
}
export function endTrip(user, trip, end_odometer, notes) {
  db.upsert('trips', { id: trip.id, status: 'completed', ended_at: nowISO(), end_odometer: n(end_odometer) || null, notes: notes || '' })
  audit(user, 'end_trip', 'trip', trip.id, `${db.get('routes', trip.route_id)?.name} ${trip.session}`)
}

// ---------------------------------------------------------------- reports
/**
 * filters: { from, to, school_id, route_id, bus_id }
 * - Students and fees follow school/route filters.
 * - Fuel/maintenance/expenses follow the bus filter (and route -> its bus).
 */
export function report({ from, to, school_id, route_id, bus_id }) {
  const busFilter = bus_id || (route_id ? db.get('routes', route_id)?.bus_id : null)
  const studentOk = (s) => (!school_id || s.school_id === school_id) && (!route_id || s.route_id === route_id) && (!bus_id || db.get('routes', s.route_id)?.bus_id === bus_id)
  const chargeOk = (c) => (!school_id || c.school_id === school_id) && (!route_id || c.route_id === route_id) && (!bus_id || c.bus_id === bus_id)

  const students = db.all('students').filter(studentOk)
  const active = students.filter((s) => (s.status || 'active') === 'active')

  // fees charged in the period (by period start)
  const charges = db.all('charges').filter((c) => c.status !== 'void' && chargeOk(c) && inRange(c.period_start || c.created_at, from, to))
  const charged = round2(sum(charges, (c) => c.amount))
  const chargesPaid = round2(sum(charges, chargePaid))

  // money received in the period (by payment date). With school/route/bus filters,
  // only the part of each payment allocated to matching charges counts.
  const filtered = !!(school_id || route_id || bus_id)
  const pays = db.all('payments').filter((p) => p.status !== 'void' && inRange(p.date, from, to))
  const allocs = db.all('allocations')
  const chargeById = (id) => db.get('charges', id)
  let received = 0
  const byMethod = {}
  const incomeByStudent = new Map(), incomeBySchool = new Map(), incomeByRoute = new Map()
  for (const p of pays) {
    const pa = allocs.filter((a) => a.payment_id === p.id)
    let amt = filtered ? 0 : n(p.amount)
    for (const a of pa) {
      const c = chargeById(a.charge_id)
      if (!c || (filtered && !chargeOk(c))) continue
      if (filtered) amt += n(a.amount)
      incomeByStudent.set(c.student_id, (incomeByStudent.get(c.student_id) || 0) + n(a.amount))
      incomeBySchool.set(c.school_id || '-', (incomeBySchool.get(c.school_id || '-') || 0) + n(a.amount))
      incomeByRoute.set(c.route_id || '-', (incomeByRoute.get(c.route_id || '-') || 0) + n(a.amount))
    }
    received += amt
    const label = methodLabel(p.method, p.method_other, p.provider === 'Other' ? '' : p.provider)
    const key = label
    if (amt) byMethod[key] = round2((byMethod[key] || 0) + amt)
  }
  received = round2(received)

  // outstanding right now (all time) for the filtered students
  const outstanding = round2(sum(db.all('charges').filter((c) => c.status !== 'void' && chargeOk(c)), chargeDue))
  const credit = filtered ? 0 : round2(sum(db.all('payments'), paymentUnallocated))

  // expenses
  const busOk = (x) => !busFilter || x.bus_id === busFilter
  const fuel = db.all('fuel_logs').filter((f) => busOk(f) && inRange(f.date, from, to))
  const maint = db.all('maintenance').filter((m) => busOk(m) && inRange(m.date, from, to))
  const other = db.all('expenses').filter((e) => (busFilter ? e.bus_id === busFilter || (route_id && e.route_id === route_id) : true) && inRange(e.date, from, to))
  const fuelTotal = round2(sum(fuel, (f) => f.amount))
  const maintTotal = round2(sum(maint, (m) => m.amount))
  const otherTotal = round2(sum(other, (e) => e.amount))
  const expenses = round2(fuelTotal + maintTotal + otherTotal)

  // per bus costs
  const perBus = db.all('buses').filter((b) => !busFilter || b.id === busFilter).map((b) => {
    const f = round2(sum(fuel.filter((x) => x.bus_id === b.id), (x) => x.amount))
    const m = round2(sum(maint.filter((x) => x.bus_id === b.id), (x) => x.amount))
    const o = round2(sum(other.filter((x) => x.bus_id === b.id), (x) => x.amount))
    const litres = round2(sum(fuel.filter((x) => x.bus_id === b.id), (x) => x.litres))
    const inc = round2(sum(db.all('allocations').filter((a) => {
      const p = db.get('payments', a.payment_id); const c = chargeById(a.charge_id)
      return p && p.status !== 'void' && inRange(p.date, from, to) && c?.bus_id === b.id
    }), (a) => a.amount))
    return { bus: b, fuel: f, litres, maintenance: m, other: o, total: round2(f + m + o), income: inc, net: round2(inc - f - m - o) }
  })

  // monthly series (received vs expenses)
  const months = new Map()
  const mrow = (k) => months.get(k) || { month: k, charged: 0, received: 0, fuel: 0, maintenance: 0, other: 0 }
  for (const c of charges) { const k = (c.period_start || dayOf(c.created_at)).slice(0, 7); const r = mrow(k); r.charged += n(c.amount); months.set(k, r) }
  for (const p of pays) { const k = p.date.slice(0, 7); const r = mrow(k); r.received += filtered ? sum(allocs.filter((a) => a.payment_id === p.id && chargeOk(chargeById(a.charge_id) || {})), (a) => a.amount) : n(p.amount); months.set(k, r) }
  for (const f of fuel) { const k = f.date.slice(0, 7); const r = mrow(k); r.fuel += n(f.amount); months.set(k, r) }
  for (const m of maint) { const k = m.date.slice(0, 7); const r = mrow(k); r.maintenance += n(m.amount); months.set(k, r) }
  for (const e of other) { const k = e.date.slice(0, 7); const r = mrow(k); r.other += n(e.amount); months.set(k, r) }
  const monthly = [...months.values()].sort((a, b) => (a.month > b.month ? 1 : -1))

  // students per school / route / stop
  const countBy = (arr, f) => { const m = new Map(); for (const x of arr) { const k = f(x) || '-'; m.set(k, (m.get(k) || 0) + 1) } return m }
  const perSchool = countBy(active, (s) => s.school_id)
  const perRoute = countBy(active, (s) => s.route_id)
  const perStop = countBy(active, (s) => s.stop_id)

  const expByCat = {}
  for (const e of other) expByCat[e.category] = round2((expByCat[e.category] || 0) + n(e.amount))
  const maintByType = {}
  for (const m of maint) maintByType[m.type || 'Other'] = round2((maintByType[m.type || 'Other'] || 0) + n(m.amount))

  return {
    students, active, charges, charged, chargesPaid, received, outstanding, credit, byMethod,
    collectionRate: charged > 0 ? chargesPaid / charged : 0,
    fuel, maint, other, fuelTotal, maintTotal, otherTotal, expenses,
    net: round2(received - expenses), perBus, monthly, perSchool, perRoute, perStop, expByCat, maintByType,
    incomeByStudent, incomeBySchool, incomeByRoute, payments: pays,
    selfPaid: round2(sum(pays.filter((p) => p.payer === 'student'), (p) => p.amount)),
    busFares: round2(sum(pays.filter((p) => p.payer === 'student' && p.session), (p) => p.amount)),
  }
}

// ---------------------------------------------------------------- sample data
export function loadSampleData(user) {
  const today = todayStr()
  db.batch(() => {
    const drv = user.id
    const [s1, s2] = db.upsert('schools', [
      { name: 'Maseru Preparatory School', address: 'Maseru West', active: true },
      { name: 'St Joseph Primary', address: 'Ha Thetsane', active: true },
    ])
    const [b1, b2] = db.upsert('buses', [
      { reg_no: 'A 1234', name: 'Bus 1 (Quantum)', make_model: 'Toyota Quantum', year: 2019, seats: 15, status: 'active', odometer: 182000,
        licence_expiry: addDays(today, 20), insurance_expiry: addDays(today, 200), roadworthy_expiry: addDays(today, -3), permit_expiry: addDays(today, 120), next_service_date: addDays(today, 10), next_service_km: 185000 },
      { reg_no: 'B 5678', name: 'Bus 2 (Coaster)', make_model: 'Toyota Coaster', year: 2016, seats: 30, status: 'active', odometer: 240500,
        licence_expiry: addDays(today, 90), insurance_expiry: addDays(today, 60), roadworthy_expiry: addDays(today, 150), permit_expiry: addDays(today, 300), next_service_date: addDays(today, 45), next_service_km: 250000 },
    ])
    const [r1, r2] = db.upsert('routes', [
      { name: 'Route A - Ha Thetsane', bus_id: b1.id, driver_id: drv, monthly_fee: 450, morning_start: '06:30', afternoon_start: '14:00', active: true },
      { name: 'Route B - Maseru West', bus_id: b2.id, driver_id: drv, monthly_fee: 380, morning_start: '06:45', afternoon_start: '14:15', active: true },
    ])
    const stopsA = db.upsert('stops', [
      { route_id: r1.id, name: 'Thetsane Shopping Centre', seq: 1, pickup_time: '06:35', dropoff_time: '14:50' },
      { route_id: r1.id, name: 'Ha Abia Church', seq: 2, pickup_time: '06:50', dropoff_time: '14:35' },
    ])
    const stopsB = db.upsert('stops', [
      { route_id: r2.id, name: 'Lakeside', seq: 1, pickup_time: '06:50', dropoff_time: '14:45' },
      { route_id: r2.id, name: 'Maseru Mall', seq: 2, pickup_time: '07:05', dropoff_time: '14:30' },
    ])
    const parents = db.upsert('parents', [
      { name: 'Mpho Mokoena', phone: '58123456', active: true }, { name: 'Lineo Mohapi', phone: '62987654', active: true },
      { name: 'Teboho Ntlhola', phone: '57001122', active: true },
    ])
    db.upsert('students', [
      { name: 'Karabo Mokoena', grade: 'Grade 3', school_id: s1.id, parent_id: parents[0].id, route_id: r1.id, stop_id: stopsA[0].id, trip_type: 'both', plan: 'monthly', fee: 450, start_date: today.slice(0, 8) + '01', status: 'active' },
      { name: 'Neo Mokoena', grade: 'Grade 1', school_id: s1.id, parent_id: parents[0].id, route_id: r1.id, stop_id: stopsA[0].id, trip_type: 'both', plan: 'monthly', fee: 400, start_date: today.slice(0, 8) + '01', status: 'active' },
      { name: 'Rethabile Mohapi', grade: 'Grade 5', school_id: s2.id, parent_id: parents[1].id, route_id: r2.id, stop_id: stopsB[1].id, trip_type: 'morning', plan: 'monthly', fee: 300, start_date: today.slice(0, 8) + '01', status: 'active' },
      { name: 'Lerato Ntlhola', grade: 'Grade 6', school_id: s2.id, parent_id: parents[2].id, route_id: r2.id, stop_id: stopsB[0].id, trip_type: 'both', plan: 'termly', fee: 1100, start_date: today.slice(0, 8) + '01', status: 'active' },
      { name: 'Nthabiseng Lebona', grade: 'Grade 9', phone: '62345678', school_id: s1.id, parent_id: parents[2].id, route_id: r1.id, stop_id: stopsA[1]?.id || stopsA[0].id, trip_type: 'both', plan: 'daily', fee: 15, start_date: today.slice(0, 8) + '01', status: 'active', notes: 'Pays the driver each trip' },
    ])
  })
}
