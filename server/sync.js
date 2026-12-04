// Sync between phones and PostgreSQL.
// PUSH: phones send the changes they made (also changes made offline).
//       The server checks the user's permissions for EVERY change before saving.
// PULL: phones download everything that changed since their last sync.
import { SCHEMA, TABLES, cleanRow } from '../src/lib/schema.js'
import { transaction, query, T, out } from './db.js'

// Which permission is needed to write to each table (any one of the list)
const WRITE = {
  settings: ['settings.manage'],
  departments: ['users.manage'],
  roles: ['users.manage'],
  profiles: ['users.manage'],
  schools: ['students.manage', 'routes.manage'],
  buses: ['fleet.manage'],
  routes: ['routes.manage'],
  stops: ['routes.manage'],
  parents: ['students.manage', 'parents.portal'],
  students: ['students.manage'],
  charges: ['billing.manage', 'fares.collect'],
  payments: ['payments.record', 'payments.void', 'fares.collect'],
  allocations: ['payments.record', 'payments.void', 'billing.manage', 'fares.collect'],
  fuel_logs: ['fuel.record'],
  maintenance: ['maintenance.record'],
  expenses: ['expenses.manage'],
  owner_transactions: ['owner.manage'],
  trips: ['trips.run'],
  attendance: ['trips.run'],
  audit_logs: null, // any logged-in user, insert only
}
const DELETE = {
  stops: ['routes.manage'], roles: ['users.manage'], departments: ['users.manage'],
  allocations: ['payments.void', 'billing.manage'], owner_transactions: ['owner.manage'],
  expenses: ['expenses.manage'], fuel_logs: ['expenses.view'], maintenance: ['expenses.view'],
}
// Tables only some users may download
const READ = {
  owner_transactions: ['owner.view', 'owner.manage'],
  audit_logs: ['audit.view'],
  charges: ['billing.view', 'billing.manage', 'payments.record', 'fares.collect'],
  payments: ['billing.view', 'payments.record', 'fares.collect'],
  allocations: ['billing.view', 'payments.record', 'fares.collect'],
  expenses: ['expenses.view', 'expenses.manage'],
  maintenance: ['expenses.view', 'maintenance.record', 'fleet.manage'],
}

const allowed = (user, list) => !list || list.some((p) => user.can(p))

class Rejected extends Error {}

async function applyOp(sql, user, op) {
  const { table } = op
  if (!SCHEMA[table]) throw new Rejected(`Unknown table ${table}`)

  if (op.op === 'delete') {
    if (!allowed(user, DELETE[table] || ['__owner_only__']) && user.role !== 'owner') throw new Rejected(`Not allowed to delete from ${table}`)
    if (table === 'roles') {
      if (op.id === 'owner') throw new Rejected('The Owner role cannot be deleted')
      const used = await sql(`select count(*)::int as n from ${T('profiles')} where role = $1`, [op.id])
      if (used[0].n > 0) throw new Rejected('This role is still given to some users')
    }
    await sql(`delete from ${T(table)} where id = $1 returning id`, [op.id])
    await sql(`insert into ${T('deleted_rows')} (table_name, row_id) values ($1, $2) returning row_id`, [table, op.id])
    return
  }

  for (const raw of op.rows || []) {
    const row = cleanRow(table, raw)
    if (!row.id) throw new Rejected('Missing id')
    const existing = (await sql(`select * from ${T(table)} where id = $1`, [row.id]))[0]

    if (table === 'audit_logs') {
      if (existing) continue
      row.user_id = user.id
      row.user_name = user.name
    } else if (!allowed(user, WRITE[table])) {
      throw new Rejected(`Your role is not allowed to change ${table.replace('_', ' ')}`)
    }

    // Extra business rules
    if (table === 'payments' && existing && !user.can('payments.void')) throw new Rejected('Only roles with "Cancel payments" can change a recorded payment')
    if (table === 'charges' && existing && !user.can('billing.manage')) throw new Rejected('Only roles with "Create charges" can change a charge')
    // Drivers who may only collect fares: new bus-fare records only, paid by the student, with cash / M-Pesa / EcoCash
    const fareOnly = (perm) => !user.can(perm) && user.can('fares.collect')
    if (table === 'charges' && fareOnly('billing.manage') && !String(row.period_key || '').startsWith('D:')) throw new Rejected('Drivers can only record bus fares')
    if (table === 'payments' && fareOnly('payments.record') && (row.payer !== 'student' || !['cash', 'mpesa', 'ecocash'].includes(row.method))) throw new Rejected('Drivers can only record fares paid by students (cash, M-Pesa or EcoCash)')
    if (table === 'attendance' && existing && existing.by && existing.by !== user.id && !user.can('trips.view_all')) throw new Rejected('This attendance was marked by someone else')
    if (table === 'profiles') {
      if (!existing) throw new Rejected('Create new users from Users & Roles (they need a password)')
      if (existing.role === 'owner' && user.role !== 'owner') throw new Rejected('Only the owner can change an owner account')
      if (row.role === 'owner' && user.role !== 'owner') throw new Rejected('Only the owner can grant the Owner role')
      if (row.id === user.id && (row.role !== user.role || row.active === false)) throw new Rejected('You cannot change your own role or disable yourself')
      if (row.role && !(await sql(`select id from ${T('roles')} where id = $1`, [row.role]))[0]) throw new Rejected('That role does not exist')
    }
    if (table === 'roles' && row.id === 'owner') throw new Rejected('The Owner role always has full access and cannot be changed')

    // Who created it is always the logged-in user (cannot be faked)
    if (!existing && 'created_by' in SCHEMA[table]) row.created_by = user.id
    if (existing) delete row.created_by
    delete row.created_at
    delete row.updated_at

    const cols = Object.keys(row)
    const vals = cols.map((c) => row[c])
    const updates = cols.filter((c) => c !== 'id').map((c) => `"${c}" = excluded."${c}"`)
    await sql(
      `insert into ${T(table)} (${cols.map((c) => `"${c}"`).join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})
       on conflict (id) do ${updates.length ? `update set ${updates.join(', ')}` : 'nothing'} returning id`,
      vals,
    )
  }
}

export async function push(user, ops) {
  const results = []
  await transaction(async (sql) => {
    for (let i = 0; i < ops.length; i++) {
      await sql(`savepoint op_${i}`)
      try {
        await applyOp(sql, user, ops[i])
        await sql(`release savepoint op_${i}`)
        results.push({ ok: true })
      } catch (e) {
        await sql(`rollback to savepoint op_${i}`)
        results.push({ ok: false, error: e instanceof Rejected ? e.message : `Database error: ${e.message}` })
        if (!(e instanceof Rejected)) console.error('push error', ops[i].table, e.message)
      }
    }
  })
  return results
}

export async function pull(user, since) {
  // Small overlap so nothing saved at the same moment is missed (duplicates are harmless)
  const now = (await query('select now() - interval \'5 seconds\' as t'))[0].t
  const tables = {}
  for (const t of TABLES) {
    if (READ[t] && !allowed(user, READ[t])) continue
    const cols = Object.keys(SCHEMA[t]).map((c) => `"${c}"`).join(', ') // never includes password_hash
    const rows = since
      ? await query(`select ${cols} from ${T(t)} where updated_at > $1 order by updated_at`, [since])
      : await query(`select ${cols} from ${T(t)} order by updated_at`)
    tables[t] = rows.map(out)
  }
  const deleted = since ? (await query(`select table_name, row_id from ${T('deleted_rows')} where deleted_at > $1`, [since])) : []
  return { tables, deleted, cursor: now instanceof Date ? now.toISOString() : new Date(now).toISOString(), full: !since }
}
