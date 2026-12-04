import { useState } from 'react'
import { FiPlus, FiTrash2, FiArrowUp, FiArrowDown } from 'react-icons/fi'
import { db, useDB } from '../lib/db'
import { useApp, PageHeader, Tabs, DataTable, Badge, Modal, Button, Field, Pick } from '../components/ui'
import { audit, activeStudents } from '../lib/logic'
import { money, n, noNull } from '../lib/utils'
import { can as canUser } from '../lib/access'

export default function RoutesPage() {
  useDB()
  const [tab, setTab] = useState('routes')
  return (
    <div className="page">
      <PageHeader title="Schools & Routes" subtitle="Routes, pickup points and the schools you serve" />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'routes', label: 'Routes', count: db.all('routes').filter((r) => r.active !== false).length },
        { id: 'schools', label: 'Schools', count: db.all('schools').filter((s) => s.active !== false).length },
      ]} />
      {tab === 'routes' ? <RouteList /> : <SchoolList />}
    </div>
  )
}

const drivers = () => db.all('profiles').filter((p) => p.active !== false && canUser(p, 'trips.run'))

function RouteList() {
  const { can } = useApp()
  const [open, setOpen] = useState(null)
  const rows = [...db.all('routes')].sort((a, b) => a.name.localeCompare(b.name))
  const count = (id) => activeStudents().filter((s) => s.route_id === id).length
  return (
    <>
      {can('routes.manage') && <div className="toolbar"><Button icon={FiPlus} onClick={() => setOpen({ active: true })}>Add route</Button></div>}
      <DataTable rows={rows} onRow={can('routes.manage') ? setOpen : undefined} empty="No routes yet" columns={[
        { label: 'Route', render: (r) => <><b>{r.name}</b><small className="muted block">{r.description}</small></> },
        { label: 'Bus', render: (r) => db.get('buses', r.bus_id)?.reg_no || '-' },
        { label: 'Driver', render: (r) => db.get('profiles', r.driver_id)?.name || '-' },
        { label: 'Times', render: (r) => `${r.morning_start || '-'} / ${r.afternoon_start || '-'}` },
        { label: 'Stops', num: true, render: (r) => db.all('stops').filter((s) => s.route_id === r.id).length },
        { label: 'Students', num: true, render: (r) => { const c = count(r.id); const seats = n(db.get('buses', r.bus_id)?.seats); return seats && c > seats ? <Badge color="red">{c} / {seats} seats</Badge> : c } },
        { label: 'Fee / month', num: true, render: (r) => money(r.monthly_fee) },
        { label: '', render: (r) => (r.active === false ? <Badge>Inactive</Badge> : '') },
      ]} />
      {open && <RouteForm route={open} onClose={() => setOpen(null)} />}
    </>
  )
}

function RouteForm({ route, onClose }) {
  useDB()
  const { user, toast } = useApp()
  const [f, setF] = useState({ name: '', description: '', bus_id: '', driver_id: '', monthly_fee: '', morning_start: '06:30', afternoon_start: '14:00', active: true, ...noNull(route) })
  const [id, setId] = useState(route.id || null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const stops = db.all('stops').filter((s) => s.route_id === id).sort((a, b) => n(a.seq) - n(b.seq))

  function save() {
    if (!f.name.trim()) return toast('Give the route a name', 'warn')
    const r = db.upsert('routes', { ...(id ? { id } : {}), name: f.name.trim(), description: f.description, bus_id: f.bus_id || null, driver_id: f.driver_id || null,
      monthly_fee: n(f.monthly_fee), morning_start: f.morning_start, afternoon_start: f.afternoon_start, active: f.active })
    audit(user, id ? 'update' : 'create', 'route', r.id, r.name)
    setId(r.id)
    toast('Route saved')
    return r
  }
  const move = (s, dir) => {
    const i = stops.indexOf(s), j = i + dir
    if (j < 0 || j >= stops.length) return
    db.batch(() => { db.upsert('stops', { id: s.id, seq: n(stops[j].seq) }); db.upsert('stops', { id: stops[j].id, seq: n(s.seq) }) })
  }

  return (
    <Modal title={id ? `Route: ${f.name}` : 'New route'} size="lg" onClose={onClose} footer={<Button onClick={() => { save(); onClose() }}>Save & close</Button>}>
      <div className="grid2">
        <Field label="Route name"><input value={f.name} onChange={set('name')} placeholder="e.g. Route A - Ha Thetsane" autoFocus /></Field>
        <Field label="Description"><input value={f.description} onChange={set('description')} placeholder="Areas covered" /></Field>
        <Field label="Bus"><Pick table="buses" value={f.bus_id} onChange={(v) => setF({ ...f, bus_id: v })} label={(b) => `${b.reg_no} ${b.name || ''} (${b.seats || '?'} seats)`} placeholder="Choose bus…" /></Field>
        <Field label="Driver">
          <select value={f.driver_id || ''} onChange={set('driver_id')}>
            <option value="">-</option>{drivers().map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
        <Field label="Standard fee per month" hint="Suggested fee for new students on this route"><input type="number" step="0.01" value={f.monthly_fee} onChange={set('monthly_fee')} /></Field>
        <div className="grid2">
          <Field label="Morning start"><input type="time" value={f.morning_start || ''} onChange={set('morning_start')} /></Field>
          <Field label="Afternoon start"><input type="time" value={f.afternoon_start || ''} onChange={set('afternoon_start')} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={f.active !== false} onChange={set('active')} /> Route is active</label>
      </div>
      <h4>Pickup / drop-off points (in morning order)</h4>
      {!id && <p className="muted">Save the route first, then add its stops. <Button size="sm" onClick={save}>Save route</Button></p>}
      {id && (
        <>
          {stops.map((s) => <StopRow key={s.id} stop={s} onUp={() => move(s, -1)} onDown={() => move(s, 1)} />)}
          <Button size="sm" variant="secondary" icon={FiPlus} onClick={() => db.upsert('stops', { route_id: id, name: `Stop ${stops.length + 1}`, seq: (stops.length ? n(stops[stops.length - 1].seq) : 0) + 1 })}>Add stop</Button>
        </>
      )}
    </Modal>
  )
}

function StopRow({ stop, onUp, onDown }) {
  const save = (k) => (e) => e.target.value !== (stop[k] ?? '') && db.upsert('stops', { id: stop.id, [k]: k === 'fee' ? n(e.target.value) || null : e.target.value })
  const used = activeStudents().filter((s) => s.stop_id === stop.id).length
  return (
    <div className="stop-row">
      <div className="stop-order"><button className="icon-btn sm" onClick={onUp} aria-label="Move up"><FiArrowUp /></button><button className="icon-btn sm" onClick={onDown} aria-label="Move down"><FiArrowDown /></button></div>
      <input defaultValue={stop.name} onBlur={save('name')} placeholder="Stop name" />
      <input defaultValue={stop.landmark} onBlur={save('landmark')} placeholder="Landmark" />
      <input type="time" defaultValue={stop.pickup_time} onBlur={save('pickup_time')} title="Morning pickup" />
      <input type="time" defaultValue={stop.dropoff_time} onBlur={save('dropoff_time')} title="Afternoon drop-off" />
      <input type="number" defaultValue={stop.fee ?? ''} onBlur={save('fee')} placeholder="Fee (opt.)" title="Fee for this stop if different" />
      <span className="muted small">{used} kids</span>
      <button className="icon-btn sm" disabled={used > 0} title={used ? 'Move its students first' : 'Delete stop'} onClick={() => db.remove('stops', stop.id)}><FiTrash2 /></button>
    </div>
  )
}

function SchoolList() {
  const { user, can } = useApp()
  const [edit, setEdit] = useState(null)
  const rows = [...db.all('schools')].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <>
      {can('students.manage') && <div className="toolbar"><Button icon={FiPlus} onClick={() => setEdit({ active: true })}>Add school</Button></div>}
      <DataTable rows={rows} onRow={can('students.manage') ? setEdit : undefined} empty="No schools yet" columns={[
        { label: 'School', render: (s) => <b>{s.name}</b> },
        { label: 'Address', render: (s) => s.address },
        { label: 'Contact', render: (s) => [s.contact_person, s.phone].filter(Boolean).join(' · ') },
        { label: 'Students', num: true, render: (s) => activeStudents().filter((x) => x.school_id === s.id).length },
      ]} />
      {edit && (
        <Modal title={edit.id ? 'Edit school' : 'New school'} onClose={() => setEdit(null)} footer={<Button type="submit" form="school-form">Save</Button>}>
          <form id="school-form" onSubmit={(e) => {
            e.preventDefault()
            const fd = Object.fromEntries(new FormData(e.target))
            if (!fd.name.trim()) return
            const s = db.upsert('schools', { ...(edit.id ? { id: edit.id } : {}), ...fd, active: fd.active === 'on' })
            audit(user, edit.id ? 'update' : 'create', 'school', s.id, s.name)
            setEdit(null)
          }}>
            <Field label="School name"><input name="name" defaultValue={edit.name} required autoFocus /></Field>
            <Field label="Address"><input name="address" defaultValue={edit.address} /></Field>
            <div className="grid2">
              <Field label="Contact person"><input name="contact_person" defaultValue={edit.contact_person} /></Field>
              <Field label="Phone"><input name="phone" defaultValue={edit.phone} /></Field>
            </div>
            <label className="check"><input type="checkbox" name="active" defaultChecked={edit.active !== false} /> Active</label>
          </form>
        </Modal>
      )}
    </>
  )
}
