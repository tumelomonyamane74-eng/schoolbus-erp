import { useState } from 'react'
import { useDB, api } from '../lib/db'
import { useApp, PageHeader, Card, Field, Button } from '../components/ui'
import { roleLabel, deptOf } from '../lib/access'
import { db } from '../lib/db'
import { parsePerms, PERMISSIONS } from '../lib/permissions'
import { getWaMode, setWaMode, isPhone } from '../components/Receipt'

export default function Account() {
  useDB()
  const { user, toast } = useApp()
  const [f, setF] = useState({ current: '', next: '', next2: '' })
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const perms = user.role === 'owner' ? Object.keys(PERMISSIONS) : parsePerms(db.get('roles', user.role))

  async function change(e) {
    e.preventDefault()
    if (f.next !== f.next2) return toast('New passwords do not match', 'error')
    setBusy(true)
    try {
      await api('/api/me/password', { method: 'POST', body: { current: f.current, next: f.next } })
      toast('Password changed')
      setF({ current: '', next: '', next2: '' })
    } catch (e2) { toast(e2.message, 'error') } finally { setBusy(false) }
  }

  return (
    <div className="page">
      <PageHeader title="My account" />
      <div className="grid-2">
        <Card title={user.name}>
          <p>Username: <b>{user.username}</b></p>
          <p>Role: <b>{roleLabel(user.role)}</b> · {deptOf(user.role)?.name || '-'}</p>
          <h4>What you can do</h4>
          <ul className="perm-list">{perms.map((p) => <li key={p}>{PERMISSIONS[p] || p}</li>)}</ul>
        </Card>
        {!isPhone() && (
          <Card title="WhatsApp on this computer">
            <Field label="When I send a slip, open" hint="The picture is copied; paste it in the chat with Ctrl + V">
              <select defaultValue={getWaMode()} onChange={(e) => { setWaMode(e.target.value); toast('Saved') }}>
                <option value="app">The WhatsApp app installed on this computer</option>
                <option value="web">WhatsApp Web in the browser</option>
              </select>
            </Field>
          </Card>
        )}
        <Card title="Change my password">
          <form onSubmit={change}>
            <Field label="Current password"><input type="password" value={f.current} onChange={set('current')} required autoComplete="current-password" /></Field>
            <Field label="New password (6+ characters)"><input type="password" value={f.next} onChange={set('next')} required minLength={6} autoComplete="new-password" /></Field>
            <Field label="Repeat new password"><input type="password" value={f.next2} onChange={set('next2')} required autoComplete="new-password" /></Field>
            <Button type="submit" disabled={busy}>Change password</Button>
            <p className="muted small">Needs internet.</p>
          </form>
        </Card>
      </div>
    </div>
  )
}
