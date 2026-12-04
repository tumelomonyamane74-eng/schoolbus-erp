import { useEffect, useMemo, useState } from 'react'
import {
  FiHome, FiUsers, FiMap, FiTruck, FiDroplet, FiCreditCard, FiPieChart, FiUserCheck, FiSettings, FiActivity,
  FiMenu, FiLogOut, FiCloud, FiCloudOff, FiRefreshCw, FiUser, FiCheckSquare, FiDollarSign,
} from 'react-icons/fi'
import { db, useDB, pull, startAutoSync, syncStatus, getToken, cachedUser, logout as doLogout, api, setUnauthorizedHandler } from './lib/db'
import { can, roleLabel } from './lib/access'
import { setCurrency } from './lib/utils'
import { uploadPendingImages } from './lib/images'
import { AppCtx, ToastHost, useToast } from './components/ui'
import { Setup, Login, Brand } from './pages/Auth'
import Account from './pages/Account'
import ParentPortal from './pages/ParentPortal'
import Dashboard from './pages/Dashboard'
import Students from './pages/Students'
import Billing from './pages/Billing'
import Trips from './pages/Trips'
import RoutesPage from './pages/Routes'
import Fleet from './pages/Fleet'
import Costs from './pages/Costs'
import Reports from './pages/Reports'
import Users from './pages/Users'
import Settings from './pages/Settings'
import Audit from './pages/Audit'

export const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: FiHome, el: Dashboard },
  { id: 'trips', label: 'Trips & Attendance', icon: FiCheckSquare, el: Trips, perm: ['trips.run', 'trips.view_all'] },
  { id: 'students', label: 'Students & Parents', icon: FiUsers, el: Students, perm: 'students.view' },
  { id: 'billing', label: 'Fees & Payments', icon: FiDollarSign, el: Billing, perm: ['billing.view', 'payments.record'] },
  { id: 'routes', label: 'Schools & Routes', icon: FiMap, el: RoutesPage, perm: ['routes.manage', 'students.view'] },
  { id: 'fleet', label: 'Buses', icon: FiTruck, el: Fleet, perm: 'fleet.view' },
  { id: 'costs', label: 'Fuel & Expenses', icon: FiDroplet, el: Costs, perm: ['fuel.record', 'maintenance.record', 'expenses.manage', 'expenses.view'] },
  { id: 'reports', label: 'Reports', icon: FiPieChart, el: Reports, perm: ['reports.view', 'owner.view'] },
  { id: 'users', label: 'Users & Roles', icon: FiUserCheck, el: Users, perm: 'users.manage' },
  { id: 'settings', label: 'Settings', icon: FiSettings, el: Settings, perm: 'settings.manage' },
  { id: 'audit', label: 'Activity Log', icon: FiActivity, el: Audit, perm: 'audit.view' },
  { id: 'account', label: 'My Account', icon: FiUser, el: Account },
]
const allowed = (user, item) => !item.perm || (Array.isArray(item.perm) ? item.perm.some((p) => can(user, p)) : can(user, item.perm))

function useHashRoute() {
  const read = () => (location.hash.replace(/^#\/?/, '') || 'dashboard').split('?')[0]
  const [route, setRoute] = useState(read)
  useEffect(() => {
    const f = () => setRoute(read())
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  return [route, (r) => { location.hash = '/' + r }]
}

export default function App() {
  return (
    <ToastHost>
      <Root />
    </ToastHost>
  )
}

function Root() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const f = () => setHash(location.hash)
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  // Public page for parents - separate login with phone + PIN
  if (hash.startsWith('#/parent')) return <ParentPortal />
  return <Private />
}

function Private() {
  useDB()
  const [token, setToken] = useState(getToken)
  const [status, setStatus] = useState(null) // { needsSetup }
  const [checking, setChecking] = useState(!getToken())

  useEffect(() => {
    setUnauthorizedHandler(() => { doLogout({ force: true }).then(() => setToken(null)) })
    // Only ask the server about first-time setup when nobody is logged in on this phone
    if (!getToken()) {
      api('/api/status').then(setStatus).catch(() => setStatus({ offline: true })).finally(() => setChecking(false))
    } else {
      startAutoSync()
      pull(!db.lastSync()).then(() => import('./lib/images').then((m) => m.uploadPendingImages()))
      window.addEventListener('online', () => import('./lib/images').then((m) => m.uploadPendingImages()))
    }
  }, [token])

  const settings = db.get('settings', 'main')
  setCurrency(settings?.currency)

  const onLoggedIn = () => setToken(getToken())
  const logout = async () => {
    const ok = await doLogout()
    if (!ok) {
      if (!confirm(`${db.pending()} change(s) have not reached the server yet (no internet). Log out anyway and LOSE them?`)) return
      await doLogout({ force: true })
    }
    setToken(null)
  }

  if (!token) {
    if (checking) return <div className="splash"><Brand big /><p>Connecting…</p></div>
    if (status?.needsSetup) return <Setup onDone={onLoggedIn} />
    return <Login onDone={onLoggedIn} offline={status?.offline} />
  }
  const me = cachedUser()
  const u = (me && db.get('profiles', me.id)) || me
  if (!u) return <div className="splash"><Brand big /><p>Loading your account…</p><button className="link" onClick={logout}>Log out</button></div>
  if (u.active === false) return <div className="splash"><Brand big /><p>This account is disabled.</p><button className="link" onClick={logout}>Log out</button></div>
  return <Shell user={u} logout={logout} settings={settings} />
}

function Shell({ user, logout, settings }) {
  const toast = useToast()
  const [route, go] = useHashRoute()
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => setMenuOpen(false), [route])
  const nav = NAV.filter((x) => allowed(user, x))
  const current = nav.find((x) => x.id === route) || nav[0]
  const Page = current.el
  const ctx = useMemo(() => ({ user, settings, toast, go }), [user, settings, toast])

  const mobileMain = ['dashboard', 'trips', 'students', 'billing'].map((id) => nav.find((x) => x.id === id)).filter(Boolean)

  return (
    <AppCtx.Provider value={ctx}>
      <div className="shell">
        <aside className={`sidebar ${menuOpen ? 'open' : ''}`} onClick={() => setMenuOpen(false)}>
          <div className="sidebar-inner" onClick={(e) => e.stopPropagation()}>
            <Brand />
            <nav>
              {nav.map((x) => (
                <a key={x.id} href={`#/${x.id}`} className={x.id === current.id ? 'active' : ''} onClick={() => setMenuOpen(false)}>
                  <x.icon /> {x.label}
                </a>
              ))}
            </nav>
            <div className="sidebar-foot">
              <div className="me">
                <span className="avatar">{user.name[0]}</span>
                <div><strong>{user.name}</strong><small>{roleLabel(user.role)}</small></div>
              </div>
              <button className="btn btn-ghost full" onClick={logout}><FiLogOut /> <span>Log out</span></button>
            </div>
          </div>
        </aside>

        <div className="main">
          <header className="topbar">
            <button className="icon-btn only-mobile" onClick={() => setMenuOpen(true)} aria-label="Menu"><FiMenu /></button>
            <div className="topbar-title only-mobile">{current.label}</div>
            <div className="topbar-right">
              <span className="branch-pill">{settings?.business_name || 'School Bus Manager'}</span>
              <SyncBadge />
            </div>
          </header>
          <main className="content">
            <Page key={current.id} />
          </main>
        </div>

        <nav className="bottom-nav">
          {mobileMain.map((x) => (
            <a key={x.id} href={`#/${x.id}`} className={x.id === current.id ? 'active' : ''}><x.icon /><span>{x.short || x.label.split(' ')[0]}</span></a>
          ))}
          <button onClick={() => setMenuOpen(true)}><FiMenu /><span>More</span></button>
        </nav>
      </div>
    </AppCtx.Provider>
  )
}

function SyncBadge() {
  useDB()
  const pending = db.pending()
  const online = navigator.onLine
  return (
    <button className={`sync ${online ? '' : 'off'}`} onClick={() => pull()} title={syncStatus.error || 'Tap to sync now'}>
      {syncStatus.syncing ? <FiRefreshCw className="spin" /> : online ? <FiCloud /> : <FiCloudOff />}
      <span className="hide-sm">{!online ? `Offline${pending ? ` · ${pending} saved` : ''}` : pending ? `${pending} to upload` : 'Synced'}</span>
    </button>
  )
}
