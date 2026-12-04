import { useState } from 'react'
import { FiPlus, FiCheck, FiKey, FiShield, FiTrash2 } from 'react-icons/fi'
import { db, useDB, api } from '../lib/db'
import { useApp, PageHeader, Tabs, DataTable, Badge, Modal, Button, Field, Card } from '../components/ui'
import { PERMISSION_GROUPS, PERMISSIONS, parsePerms } from '../lib/permissions'
import { roleLabel, deptOf } from '../lib/access'
import { audit } from '../lib/logic'
import { fmtDateTime, fmtDate, todayStr } from '../lib/utils'

export default function Users() {
  useDB()
  const [tab, setTab] = useState('staff')
  const users = [...db.all('profiles')].sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : a.name.localeCompare(b.name)))
  return (
    <div className="page">
      <PageHeader title="Users, Roles & Departments" subtitle="Create accounts for your staff and decide exactly what each role can do" />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'staff', label: 'Users', count: users.length },
        { id: 'roles', label: 'Roles & permissions', count: db.all('roles').length },
        { id: 'depts', label: 'Departments', count: db.all('departments').filter((d) => d.active !== false).length },
        { id: 'matrix', label: 'Overview' },
      ]} />
      {tab === 'staff' && <Staff users={users} />}
      {tab === 'roles' && <Roles />}
      {tab === 'depts' && <Departments />}
      {tab === 'matrix' && <Matrix />}
    </div>
  )
}

// ------------------------------------------------------------------ users
function Staff({ users }) {
  const [edit, setEdit] = useState(null)
  const [reset, setReset] = useState(null)
  return (
    <>
      <div className="toolbar"><Button icon={FiPlus} onClick={() => setEdit({})}>Add user</Button></div>
      <DataTable rows={users} onRow={setEdit} columns={[
        { label: 'Name', render: (u) => <><b>{u.name}</b><small className="muted block">@{u.username}</small></> },
        { label: 'Role', render: (u) => <Badge color={u.role === 'owner' ? 'dark' : 'blue'}>{roleLabel(u.role)}</Badge> },
        { label: 'Department', render: (u) => deptOf(u.role)?.name || '-' },
        { label: 'Driver licence', render: (u) => u.licence_expiry ? <Badge color={u.licence_expiry < todayStr() ? 'red' : 'gray'}>{fmtDate(u.licence_expiry)}</Badge> : '-' },
        { label: 'Last login', render: (u) => (u.last_login_at ? fmtDateTime(u.last_login_at) : 'never') },
        { label: 'Status', render: (u) => (u.active !== false ? <Badge color="green">Active</Badge> : <Badge color="red">Disabled</Badge>) },
        { label: '', render: (u) => <Button size="sm" variant="ghost" icon={FiKey} onClick={(e) => { e.stopPropagation(); setReset(u) }}>Password</Button> },
      ]} />
      {edit && <UserForm u={edit} onClose={() => setEdit(null)} />}
      {reset && <ResetPassword u={reset} onClose={() => setReset(null)} />}
    </>
  )
}

function RoleSelect({ value, onChange, disabled }) {
  const { user } = useApp()
  const roles = [...db.all('roles')].sort((a, b) => a.name.localeCompare(b.name)).filter((r) => r.id !== 'owner' || user.role === 'owner')
  return (
    <select value={value} onChange={onChange} disabled={disabled}>
      {roles.map((r) => <option key={r.id} value={r.id}>{r.name}{db.get('departments', r.department_id) ? ` - ${db.get('departments', r.department_id).name}` : ''}</option>)}
    </select>
  )
}

function UserForm({ u, onClose }) {
  const { user, toast } = useApp()
  const isNew = !u.id
  const self = u.id === user.id
  const [f, setF] = useState({
    name: u.name || '', username: u.username || '', password: '', phone: u.phone || '', email: u.email || '',
    role: u.role || 'driver', branch_id: u.branch_id || 'main', active: u.active !== false, licence_no: u.licence_no || '', licence_expiry: u.licence_expiry || '',
  })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : k === 'username' ? e.target.value.toLowerCase().replace(/\s/g, '') : e.target.value })
  const role = db.get('roles', f.role)

  async function save(e) {
    e.preventDefault()
    setErr('')
    if (!f.name.trim()) return setErr('Name is required')
    if (isNew) {
      setBusy(true)
      try {
        const { user: created } = await api('/api/users', { method: 'POST', body: f })
        db.local('profiles', created)
        if (f.licence_no || f.licence_expiry) db.upsert('profiles', { ...created, licence_no: f.licence_no, licence_expiry: f.licence_expiry || null })
        toast(`${created.name} can now log in as "${created.username}"`)
        onClose()
      } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
      return
    }
    if (u.role === 'owner' && user.role !== 'owner') return setErr('Only the owner can change an owner account')
    db.upsert('profiles', { id: u.id, name: f.name.trim(), phone: f.phone, email: f.email, role: f.role, licence_no: f.licence_no, licence_expiry: f.licence_expiry || null, active: f.active })
    audit(user, 'update', 'user', u.id, `${f.name}: role ${roleLabel(f.role)}${f.active ? '' : ' (disabled)'}`)
    toast('User saved')
    onClose()
  }

  return (
    <Modal title={isNew ? 'Add a user' : `Edit ${u.name}`} onClose={onClose} footer={<Button type="submit" form="user-form" disabled={busy}>{isNew ? (busy ? 'Creating…' : 'Create user') : 'Save'}</Button>}>
      <form id="user-form" onSubmit={save}>
        <Field label="Full name"><input value={f.name} onChange={set('name')} autoFocus /></Field>
        {isNew ? (
          <div className="grid2">
            <Field label="Username (for logging in)" hint="e.g. thabo.driver"><input value={f.username} onChange={set('username')} autoComplete="off" /></Field>
            <Field label="Starting password" hint="They can change it in My Account"><input value={f.password} onChange={set('password')} autoComplete="new-password" /></Field>
          </div>
        ) : <p className="muted">Username: <b>@{u.username}</b></p>}
        <div className="grid2">
          <Field label="Phone"><input value={f.phone} onChange={set('phone')} inputMode="tel" /></Field>
          <Field label="Email"><input value={f.email} onChange={set('email')} type="email" /></Field>
        </div>
        <Field label="Role (what this person may do)" hint={self ? 'You cannot change your own role' : role?.description}>
          <RoleSelect value={f.role} onChange={set('role')} disabled={self} />
        </Field>
        {role && f.role !== 'owner' && (
          <details className="perm-preview"><summary>{parsePerms(role).length} permissions in this role</summary>
            <ul className="perm-list">{parsePerms(role).map((p) => <li key={p}>{PERMISSIONS[p] || p}</li>)}</ul>
          </details>
        )}
        <div className="grid2">
          <Field label="Driver's licence no. (drivers)"><input value={f.licence_no} onChange={set('licence_no')} /></Field>
          <Field label="Licence expiry" hint="You get a reminder before it expires"><input type="date" value={f.licence_expiry} onChange={set('licence_expiry')} /></Field>
        </div>
        {!isNew && !self && <label className="check"><input type="checkbox" checked={f.active} onChange={set('active')} /> Active (can log in)</label>}
        {isNew && <p className="muted small">Creating users needs internet.</p>}
        {err && <p className="error">{err}</p>}
      </form>
    </Modal>
  )
}

function ResetPassword({ u, onClose }) {
  const { toast } = useApp()
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  return (
    <Modal title={`New password for ${u.name}`} onClose={onClose} footer={<Button onClick={async () => {
      try { await api(`/api/users/${u.id}/password`, { method: 'POST', body: { password: pw } }); toast('Password reset - tell them the new one'); onClose() } catch (e) { setErr(e.message) }
    }}>Set password</Button>}>
      <Field label="New password (6+ characters)"><input value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></Field>
      {err && <p className="error">{err}</p>}
    </Modal>
  )
}

// ------------------------------------------------------------------ roles
function Roles() {
  const [edit, setEdit] = useState(null)
  const roles = [...db.all('roles')].sort((a, b) => (a.id === 'owner' ? -1 : b.id === 'owner' ? 1 : a.name.localeCompare(b.name)))
  const count = (id) => db.all('profiles').filter((p) => p.role === id).length
  return (
    <>
      <p className="muted">A <b>role</b> is a set of permissions. Create roles that match the jobs in your business, then give each user a role. Changes apply to everyone with that role.</p>
      <div className="toolbar"><Button icon={FiPlus} onClick={() => setEdit({ permissions: '[]' })}>Create role</Button></div>
      <div className="role-grid">
        {roles.map((r) => (
          <button key={r.id} className="role-card" onClick={() => setEdit(r)}>
            <div className="row-between"><b><FiShield /> {r.name}</b>{r.id === 'owner' && <Badge color="dark">Full access</Badge>}</div>
            <div className="muted small">{db.get('departments', r.department_id)?.name || 'No department'}</div>
            <div className="small">{r.description}</div>
            <div className="row-between small"><span>{r.id === 'owner' ? 'All' : parsePerms(r).length} permissions</span><span>{count(r.id)} user(s)</span></div>
          </button>
        ))}
      </div>
      {edit && <RoleForm role={edit} onClose={() => setEdit(null)} count={edit.id ? count(edit.id) : 0} />}
    </>
  )
}

function RoleForm({ role, onClose, count }) {
  const { user, toast } = useApp()
  const locked = role.id === 'owner'
  const [name, setName] = useState(role.name || '')
  const [dept, setDept] = useState(role.department_id || '')
  const [desc, setDesc] = useState(role.description || '')
  const [perms, setPerms] = useState(new Set(parsePerms(role)))
  const [err, setErr] = useState('')
  const toggle = (p) => { const s = new Set(perms); s.has(p) ? s.delete(p) : s.add(p); setPerms(s) }
  const toggleGroup = (g) => {
    const keys = Object.keys(g.perms)
    const all = keys.every((k) => perms.has(k))
    const s = new Set(perms)
    keys.forEach((k) => (all ? s.delete(k) : s.add(k)))
    setPerms(s)
  }

  function save() {
    if (!name.trim()) return setErr('Give the role a name')
    const r = db.upsert('roles', { ...(role.id ? { id: role.id } : {}), name: name.trim(), department_id: dept || null, description: desc, permissions: JSON.stringify([...perms]), is_system: false })
    audit(user, role.id ? 'update' : 'create', 'role', r.id, `${r.name}: ${perms.size} permissions`)
    toast(`Role "${r.name}" saved`)
    onClose()
  }
  function remove() {
    if (count > 0) return setErr(`${count} user(s) still have this role. Give them another role first.`)
    if (!confirm(`Delete the role "${role.name}"?`)) return
    db.remove('roles', role.id)
    audit(user, 'delete', 'role', role.id, role.name)
    onClose()
  }

  return (
    <Modal title={locked ? 'Owner role' : role.id ? `Edit role: ${role.name}` : 'Create a role'} size="lg" onClose={onClose} footer={!locked && <>
      {role.id && <Button variant="ghost" icon={FiTrash2} onClick={remove}>Delete role</Button>}
      <Button onClick={save}>Save role</Button>
    </>}>
      {locked ? <p>The Owner always has <b>every</b> permission. This keeps you from locking yourself out.</p> : (
        <>
          <div className="grid2">
            <Field label="Role name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Junior Technician" autoFocus /></Field>
            <Field label="Department">
              <select value={dept} onChange={(e) => setDept(e.target.value)}>
                <option value="">-</option>
                {db.all('departments').filter((d) => d.active !== false).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
            <Field label="Description" className="span2"><input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What this person does" /></Field>
          </div>
          <h4>Permissions ({perms.size})</h4>
          <div className="perm-groups">
            {PERMISSION_GROUPS.map((g) => (
              <div key={g.name} className="perm-group">
                <label className="check strong"><input type="checkbox" checked={Object.keys(g.perms).every((k) => perms.has(k))} onChange={() => toggleGroup(g)} /> {g.name}</label>
                {Object.entries(g.perms).map(([k, label]) => (
                  <label key={k} className="check"><input type="checkbox" checked={perms.has(k)} onChange={() => toggle(k)} /> {label}</label>
                ))}
              </div>
            ))}
          </div>
          {err && <p className="error">{err}</p>}
        </>
      )}
    </Modal>
  )
}

// ------------------------------------------------------------------ departments
function Departments() {
  const { user } = useApp()
  const [edit, setEdit] = useState(null)
  const depts = db.all('departments')
  return (
    <>
      <div className="toolbar"><Button icon={FiPlus} onClick={() => setEdit({ active: true })}>Add department</Button></div>
      <div className="grid-2">
        {depts.map((d) => {
          const roles = db.all('roles').filter((r) => r.department_id === d.id)
          const staff = db.all('profiles').filter((p) => roles.some((r) => r.id === p.role) && p.active !== false)
          return (
            <Card key={d.id} title={d.name} actions={<Button size="sm" variant="ghost" onClick={() => setEdit(d)}>Edit</Button>}>
              {d.active === false && <Badge color="red">Inactive</Badge>}
              <p className="muted">{d.description}</p>
              <p><b>Roles:</b> {roles.map((r) => r.name).join(', ') || <span className="muted">none yet</span>}</p>
              <p><b>Staff:</b> {staff.map((u) => u.name).join(', ') || <span className="muted">none yet - the owner covers this</span>}</p>
            </Card>
          )
        })}
      </div>
      {edit && (
        <Modal title={edit.id ? 'Edit department' : 'New department'} onClose={() => setEdit(null)} footer={<Button type="submit" form="dept-form">Save</Button>}>
          <form id="dept-form" onSubmit={(e) => {
            e.preventDefault()
            const fd = Object.fromEntries(new FormData(e.target))
            if (!fd.name.trim()) return
            const d = db.upsert('departments', { ...(edit.id ? { id: edit.id } : {}), name: fd.name.trim(), description: fd.description, active: fd.active === 'on' })
            audit(user, edit.id ? 'update' : 'create', 'department', d.id, d.name)
            setEdit(null)
          }}>
            <Field label="Name"><input name="name" defaultValue={edit.name} required autoFocus placeholder="e.g. Marketing & Online Sales" /></Field>
            <Field label="What this department does"><textarea name="description" rows={2} defaultValue={edit.description} /></Field>
            <label className="check"><input type="checkbox" name="active" defaultChecked={edit.active !== false} /> Active</label>
          </form>
        </Modal>
      )}
    </>
  )
}

function Matrix() {
  const roles = [...db.all('roles')].sort((a, b) => (a.id === 'owner' ? -1 : b.id === 'owner' ? 1 : a.name.localeCompare(b.name)))
  return (
    <div className="table-wrap">
      <table className="table matrix">
        <thead><tr><th>Permission</th>{roles.map((r) => <th key={r.id}>{r.name}</th>)}</tr></thead>
        <tbody>
          {Object.entries(PERMISSIONS).map(([p, label]) => (
            <tr key={p}><td>{label}</td>{roles.map((r) => <td key={r.id} className="center">{parsePerms(r).includes(p) ? <FiCheck className="pos" /> : ''}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
