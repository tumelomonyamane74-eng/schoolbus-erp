// Who may do what - looked up from the roles the owner has set up.
import { db } from './db'
import { parsePerms } from './permissions'

export const roleOf = (user) => db.get('roles', user?.role)
export const roleLabel = (roleId) => db.get('roles', roleId)?.name || roleId || '-'
export const deptOf = (roleId) => db.get('departments', db.get('roles', roleId)?.department_id)

export function can(user, perm) {
  if (!user || user.active === false) return false
  if (user.role === 'owner') return true
  return parsePerms(roleOf(user)).includes(perm)
}
