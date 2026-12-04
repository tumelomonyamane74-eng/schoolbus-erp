// Emergency password reset (e.g. the owner forgot their password).
// Usage:  npm run reset-password -- <username> <new-password>
// Uses the same database settings as the server (.env).
import '../server/env.js'
import { query, T, pool } from '../server/db.js'
import { hashPassword } from '../server/auth.js'

const [username, password] = process.argv.slice(2)
if (!username || !password || password.length < 6) {
  console.log('Usage: npm run reset-password -- <username> <new-password (6+ characters)>')
  process.exit(1)
}
const rows = await query(`update ${T('profiles')} set password_hash = $1, active = true where lower(username) = lower($2) returning name, role`, [hashPassword(password), username])
console.log(rows.length ? `Password changed for ${rows[0].name} (${rows[0].role}).` : `No user called "${username}".`)
await pool.end()
