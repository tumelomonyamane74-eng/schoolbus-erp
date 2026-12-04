// Single source of truth for the database structure.
// Shared by the phone app (what to keep offline) and the server (which
// columns may be written). scripts/generate-sql.mjs turns it into
// database/schoolbus_database.sql for pgAdmin 4 / Supabase.
//
// Column types: text, num (money/quantities), int, bool, ts (date+time), date

const base = { id: 'text', created_at: 'ts', updated_at: 'ts' }

export const SCHEMA = {
  settings: {
    ...base,
    business_name: 'text', slogan: 'text', phone: 'text', whatsapp: 'text', email: 'text', address: 'text',
    currency: 'text', receipt_footer: 'text', zar_rate: 'num', zar_rate_updated_at: 'ts',
    logo_url: 'text', slip_paper: 'text', due_day: 'int', alert_days: 'int', service_km_interval: 'int',
    default_fare: 'num', // usual fare per trip for students who pay on the bus
  },
  departments: { ...base, name: 'text', description: 'text', active: 'bool' },
  // permissions = JSON list of permission keys, e.g. ["students.view","trips.run"]
  roles: { ...base, name: 'text', department_id: 'text', description: 'text', permissions: 'text', is_system: 'bool' },
  // Staff users. Passwords are stored ONLY on the server (password_hash, never sent to phones).
  profiles: {
    ...base,
    name: 'text', username: 'text', email: 'text', phone: 'text', role: 'text', branch_id: 'text', active: 'bool',
    licence_no: 'text', licence_expiry: 'date', last_login_at: 'ts',
  },

  // ---------------- transport setup
  schools: { ...base, name: 'text', address: 'text', phone: 'text', contact_person: 'text', active: 'bool' },
  buses: {
    ...base,
    reg_no: 'text', name: 'text', make_model: 'text', year: 'int', seats: 'int', status: 'text', driver_id: 'text',
    odometer: 'num', licence_expiry: 'date', insurance_expiry: 'date', roadworthy_expiry: 'date', permit_expiry: 'date',
    next_service_date: 'date', next_service_km: 'num', notes: 'text', photo_url: 'text',
  },
  routes: {
    ...base,
    name: 'text', description: 'text', bus_id: 'text', driver_id: 'text', monthly_fee: 'num',
    morning_start: 'text', afternoon_start: 'text', active: 'bool',
  },
  // pickup / drop-off points along a route
  stops: { ...base, route_id: 'text', name: 'text', seq: 'int', pickup_time: 'text', dropoff_time: 'text', landmark: 'text', fee: 'num' },

  // ---------------- people
  // Parent portal PIN is stored ONLY on the server (pin_hash).
  parents: { ...base, name: 'text', phone: 'text', phone2: 'text', email: 'text', address: 'text', notes: 'text', portal_enabled: 'bool', active: 'bool' },
  students: {
    ...base,
    name: 'text', grade: 'text', phone: 'text', school_id: 'text', parent_id: 'text', route_id: 'text', stop_id: 'text',
    trip_type: 'text', // both | morning | afternoon
    plan: 'text', // monthly | termly | annual | daily (pays per trip, e.g. on the bus)
    fee: 'num', // agreed fee per billing period (daily plan: fare per trip)
    start_date: 'date', end_date: 'date', status: 'text', // active | paused | left
    medical_notes: 'text', notes: 'text',
  },

  // ---------------- money in
  // A charge = what a parent must pay for one student for one period (e.g. "December 2026")
  charges: {
    ...base,
    student_id: 'text', parent_id: 'text', school_id: 'text', route_id: 'text', bus_id: 'text',
    plan: 'text', period_key: 'text', period_label: 'text', period_start: 'date', period_end: 'date', due_date: 'date',
    amount: 'num', description: 'text', status: 'text', // open | void
    created_by: 'text',
  },
  payments: {
    ...base,
    receipt_no: 'text', parent_id: 'text', student_id: 'text', date: 'date', amount: 'num',
    method: 'text', method_other: 'text', provider: 'text', reference: 'text',
    currency: 'text', original_amount: 'num', exchange_rate: 'num',
    notes: 'text', status: 'text', // ok | void
    void_reason: 'text', created_by: 'text', proof_url: 'text',
    payer: 'text', // parent | student (a child paying for themself)
    trip_id: 'text', session: 'text', // set when a fare is paid on the bus
  },
  // which charge(s) each payment paid for (supports partial payments)
  allocations: { ...base, payment_id: 'text', charge_id: 'text', student_id: 'text', parent_id: 'text', amount: 'num' },

  // ---------------- money out
  fuel_logs: {
    ...base,
    bus_id: 'text', driver_id: 'text', date: 'date', litres: 'num', price_per_litre: 'num', amount: 'num',
    odometer: 'num', station: 'text', full_tank: 'bool', method: 'text', reference: 'text', receipt_url: 'text', notes: 'text', created_by: 'text',
  },
  maintenance: {
    ...base,
    bus_id: 'text', date: 'date', type: 'text', description: 'text', odometer: 'num', amount: 'num', garage: 'text',
    method: 'text', reference: 'text', receipt_url: 'text', next_service_date: 'date', next_service_km: 'num', created_by: 'text',
  },
  expenses: {
    ...base,
    bus_id: 'text', route_id: 'text', category: 'text', amount: 'num', method: 'text', reference: 'text',
    description: 'text', date: 'date', receipt_url: 'text', created_by: 'text',
  },
  owner_transactions: { ...base, type: 'text', amount: 'num', method: 'text', note: 'text', date: 'date', created_by: 'text' },

  // ---------------- daily operations
  trips: {
    ...base,
    date: 'date', session: 'text', // morning | afternoon
    route_id: 'text', bus_id: 'text', driver_id: 'text', status: 'text', // in_progress | completed
    started_at: 'ts', ended_at: 'ts', start_odometer: 'num', end_odometer: 'num', notes: 'text', created_by: 'text',
  },
  attendance: {
    ...base,
    trip_id: 'text', student_id: 'text', date: 'date', session: 'text', route_id: 'text',
    status: 'text', // boarded | dropped | absent
    at: 'ts', by: 'text', note: 'text',
  },

  audit_logs: { ...base, user_id: 'text', user_name: 'text', action: 'text', entity: 'text', entity_id: 'text', details: 'text' },
}

export const TABLES = Object.keys(SCHEMA)

// Columns that exist only in the database (never synced to phones)
export const SERVER_ONLY = { profiles: { password_hash: 'text' }, parents: { pin_hash: 'text' } }

// Strip any field the database does not know about (protects sync).
export function cleanRow(table, row) {
  const cols = SCHEMA[table]
  const out = {}
  for (const k of Object.keys(cols)) if (row[k] !== undefined) out[k] = row[k]
  return out
}
