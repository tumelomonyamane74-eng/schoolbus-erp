// Permissions, default departments and default roles.
// The OWNER can create new roles and change what each role may do in
// Users & Roles; these are only the starting values.

export const PERMISSION_GROUPS = [
  { name: 'Students & Parents', perms: {
    'students.view': 'See students and parents',
    'students.manage': 'Add & edit students, parents and schools',
    'parents.portal': 'Give parents portal access (PIN)',
  } },
  { name: 'Fees & Payments', perms: {
    'billing.view': 'See fees, balances and payments',
    'billing.manage': 'Create monthly/term charges, void charges',
    'payments.record': 'Record payments & issue receipts',
    'payments.void': 'Cancel (void) payments',
    'fares.collect': 'Collect fares on the bus (cash, M-Pesa, EcoCash)',
  } },
  { name: 'Trips & Routes', perms: {
    'trips.run': 'Run trips & mark attendance (drivers)',
    'trips.view_all': "See all trips and attendance",
    'routes.manage': 'Manage routes, stops and schedules',
  } },
  { name: 'Fleet & Expenses', perms: {
    'fleet.view': 'See buses and their documents',
    'fleet.manage': 'Add & edit buses, documents, service dates',
    'fuel.record': 'Record fuel',
    'maintenance.record': 'Record maintenance & repairs',
    'expenses.manage': 'Record other expenses',
    'expenses.view': 'See all fuel, maintenance & expenses',
  } },
  { name: 'Reports & Admin', perms: {
    'reports.view': 'Owner dashboard & financial reports',
    'owner.view': 'See owner capital & drawings',
    'owner.manage': 'Record owner capital & drawings',
    'users.manage': 'Create users & grant roles',
    'settings.manage': 'Business settings',
    'audit.view': 'See activity log',
  } },
]

export const PERMISSIONS = Object.assign({}, ...PERMISSION_GROUPS.map((g) => g.perms))
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS)

export const DEFAULT_DEPARTMENTS = [
  { id: 'management', name: 'Management', description: 'The owner and managers: approvals, settings, staff, all reports.' },
  { id: 'operations', name: 'Transport Operations', description: 'Drivers and assistants: daily trips, attendance, fuel.' },
  { id: 'admin', name: 'Office & Parent Relations', description: 'Registers students and parents, records payments, sends receipts.' },
  { id: 'finance', name: 'Finance & Accounts', description: 'Fees, payments, expenses and reports.' },
  { id: 'fleet', name: 'Fleet & Maintenance', description: 'Buses, documents, servicing and repairs.' },
]

const without = (list) => ALL_PERMISSIONS.filter((p) => !list.includes(p))

export const DEFAULT_ROLES = [
  { id: 'owner', name: 'Owner', department_id: 'management', description: 'Full access to everything. Cannot be changed.', is_system: true, permissions: ALL_PERMISSIONS },
  { id: 'manager', name: 'Transport Manager', department_id: 'management', description: 'Runs the business day to day.', is_system: false,
    permissions: without(['users.manage', 'settings.manage', 'owner.view', 'owner.manage']) },
  { id: 'driver', name: 'Driver', department_id: 'operations', description: 'Runs trips, marks attendance, records fuel for their bus.', is_system: false,
    permissions: ['trips.run', 'fares.collect', 'fuel.record', 'fleet.view'] },
  { id: 'clerk', name: 'Office Clerk', department_id: 'admin', description: 'Students, parents, payments and receipts.', is_system: false,
    permissions: ['students.view', 'students.manage', 'parents.portal', 'billing.view', 'payments.record', 'trips.view_all'] },
  { id: 'accountant', name: 'Accountant', department_id: 'finance', description: 'Fees, payments, expenses and reports.', is_system: false,
    permissions: ['students.view', 'billing.view', 'billing.manage', 'payments.record', 'payments.void', 'expenses.manage', 'expenses.view', 'reports.view', 'owner.view', 'audit.view', 'fleet.view'] },
  { id: 'fleet_officer', name: 'Fleet Officer', department_id: 'fleet', description: 'Buses, documents, fuel and maintenance.', is_system: false,
    permissions: ['fleet.view', 'fleet.manage', 'fuel.record', 'maintenance.record', 'expenses.view', 'trips.view_all'] },
]

export function parsePerms(role) {
  if (!role) return []
  if (role.id === 'owner') return ALL_PERMISSIONS
  if (Array.isArray(role.permissions)) return role.permissions
  try { return JSON.parse(role.permissions || '[]') } catch { return [] }
}
