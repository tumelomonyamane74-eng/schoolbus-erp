import { useState } from 'react'
import { FiEye, FiEyeOff, FiWifiOff } from 'react-icons/fi'
import { db, login, setupBusiness, flush } from '../lib/db'
import { Button, Field } from '../components/ui'
import { loadSampleData } from '../lib/logic'
import { useImageSrc } from '../lib/images'

export function Brand({ big }) {
  const s = db.get('settings', 'main')
  if (big) {
    return (
      <div className="brand-logo">
        <LogoImg />
        <strong>{s?.business_name || 'School Transport Services'}</strong>
        <span>School Bus Manager</span>
      </div>
    )
  }
  return (
    <div className="brand">
      <span className="brand-tile"><LogoImg /></span>
      <div>
        <strong>{s?.business_name || 'School Transport Services'}</strong>
        <span>School Bus Manager</span>
      </div>
    </div>
  )
}

// The business logo uploaded in Settings, or the built-in School Bus Manager logo
export function LogoImg({ full }) {
  const s = db.get('settings', 'main')
  const custom = useImageSrc(s?.logo_url || null)
  return <img src={custom || '/brand/logo-mark.png'} alt={s?.business_name || 'School Bus Manager'} />
}

function Password({ value, onChange, autoComplete = 'current-password' }) {
  const [show, setShow] = useState(false)
  return (
    <div className="pw">
      <input type={show ? 'text' : 'password'} value={value} onChange={onChange} autoComplete={autoComplete} required minLength={6} />
      <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? <FiEyeOff /> : <FiEye />}</button>
    </div>
  )
}

// First time the system is opened: create the business owner account (saved in PostgreSQL)
export function Setup({ onDone }) {
  const [f, setF] = useState({
    business_name: 'School Transport Services', slogan: 'Safe rides to school, every day.', phone: '',
    branch_name: 'Main Depot', location: 'Maseru', owner_name: '', username: '', password: '', password2: '', sample: false,
  })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : k === 'username' ? e.target.value.toLowerCase().replace(/\s/g, '') : e.target.value })

  async function submit(e) {
    e.preventDefault()
    if (f.password !== f.password2) return setErr('Passwords do not match')
    setBusy(true); setErr('')
    try {
      const user = await setupBusiness(f)
      if (f.sample) { loadSampleData(user); await flush() }
      onDone()
    } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }

  return (
    <div className="auth-page">
      <form className="auth-card wide" onSubmit={submit}>
        <Brand big />
        <h2>Welcome! Set up the business</h2>
        <p className="muted center">This creates the <b>Owner</b> account. You will add employees and give them roles afterwards.</p>
        <div className="grid2">
          <Field label="Business name"><input value={f.business_name} onChange={set('business_name')} required /></Field>
          <Field label="Slogan"><input value={f.slogan} onChange={set('slogan')} /></Field>
          <Field label="Town / address"><input value={f.location} onChange={set('location')} /></Field>
          <span />
          <Field label="Your full name (owner)"><input value={f.owner_name} onChange={set('owner_name')} required autoFocus /></Field>
          <Field label="Business phone"><input value={f.phone} onChange={set('phone')} inputMode="tel" /></Field>
          <Field label="Username" hint="Small letters, no spaces - e.g. thabo"><input value={f.username} onChange={set('username')} required autoComplete="username" /></Field>
          <span />
          <Field label="Password (6+ characters)"><Password value={f.password} onChange={set('password')} autoComplete="new-password" /></Field>
          <Field label="Repeat password"><Password value={f.password2} onChange={set('password2')} autoComplete="new-password" /></Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={f.sample} onChange={set('sample')} />
          Add sample schools, buses, routes, parents and students so I can explore (you can delete them later)
        </label>
        {err && <p className="error">{err}</p>}
        <Button type="submit" className="full" disabled={busy}>{busy ? 'Setting up…' : 'Create business & start'}</Button>
      </form>
    </div>
  )
}

export function Login({ onDone, offline }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setBusy(true); setErr('')
    try { await login(username.trim().toLowerCase(), password); onDone() } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
  }
  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <Brand big />
        <h2>Log in</h2>
        {offline && <p className="notice"><FiWifiOff /> No connection to the server. The first login on a phone needs internet; after that the app works offline.</p>}
        <Field label="Username"><input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required autoFocus /></Field>
        <Field label="Password"><Password value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {err && <p className="error">{err}</p>}
        <Button type="submit" className="full" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</Button>
        <p className="muted small center">Forgot your password? Ask the owner to reset it in Users & Roles.</p>
      </form>
    </div>
  )
}
