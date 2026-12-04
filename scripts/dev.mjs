// Starts the server (port 3000) and the app (port 5173) together for development.
import { spawn } from 'node:child_process'

const run = (name, cmd, args) => {
  const p = spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' })
  p.on('exit', (code) => { console.log(`${name} stopped (${code})`); process.exit(code ?? 0) })
  return p
}
const server = run('server', 'node', ['--watch', 'server/index.js'])
const app = run('app', 'npx', ['vite'])
process.on('SIGINT', () => { server.kill(); app.kill(); process.exit(0) })
