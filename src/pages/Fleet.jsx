import { useState } from 'react'
import { FiPlus, FiAlertTriangle } from 'react-icons/fi'
import { db, useDB } from '../lib/db'
import { useApp, PageHeader, Tabs, DataTable, Badge, Modal, Button, Field, Stat, RangePicker, useRange, Card, BarChart } from '../components/ui'
import { audit, BUS_DOCS, fleetAlerts, busOdometer, fuelEfficiency, activeStudents, report } from '../lib/logic'
import { money, n, fmtDate, todayStr, addDays, sum, inRange, noNull } from '../lib/utils'
import { can as canUser } from '../lib/access'

const docBadge = (date) => {
  if (!date) return <Badge>Not set</Badge>
  const today = todayStr()
  const soon = addDays(today, n(db.get('settings', 'main')?.alert_days) || 30)
  return <Badge color={date < today ? 'red' : date <= soon ? 'orange' : 'green'}>{fmtDate(date)}</Badge>
}

export default function Fleet() {
  useDB()
  const { can } = useApp()
  const [edit, setEdit] = useState(null)
  const [open, setOpen] = useState(null)
  const alerts = fleetAlerts()
  const buses = [...db.all('buses')].sort((a, b) => (a.reg_no || '').localeCompare(b.reg_no || ''))
  return (
    <div className="page">
      <PageHeader title="Buses" subtitle="Documents, service dates and the cost of each bus" actions={can('fleet.manage') && <Button icon={FiPlus} onClick={() => setEdit({ status: 'active' })}>Add bus</Button>} />
      {alerts.filter((a) => a.level !== 'missing').length > 0 && (
        <Card title={<><FiAlertTriangle /> Needs attention</>}>
          <ul className="list">
            {alerts.filter((a) => a.level !== 'missing').map((a, i) => (
              <li key={i}><span><b>{a.bus?.reg_no || ''}</b> {a.label}{a.date && ` · ${fmtDate(a.date)}`}</span><Badge color={a.level === 'expired' ? 'red' : 'orange'}>{a.text}</Badge></li>
            ))}
          </ul>
        </Card>
      )}
      <DataTable rows={buses} onRow={setOpen} empty="No buses yet" columns={[
        { label: 'Bus', render: (b) => <><b>{b.reg_no}</b><small className="muted block">{b.name} {b.make_model}</small></> },
        { label: 'Seats / students', render: (b) => { const c = activeStudents().filter((s) => db.get('routes', s.route_id)?.bus_id === b.id).length; return <span className={c > n(b.seats) ? 'neg' : ''}>{c} / {b.seats || '?'}</span> } },
        { label: 'Driver', render: (b) => db.get('profiles', b.driver_id)?.name || '-' },
        { label: 'Licence', render: (b) => docBadge(b.licence_expiry) },
        { label: 'Insurance', render: (b) => docBadge(b.insurance_expiry) },
        { label: 'Roadworthy', render: (b) => docBadge(b.roadworthy_expiry) },
        { label: 'Next service', render: (b) => <>{docBadge(b.next_service_date)}{n(b.next_service_km) > 0 && <small className="muted block">or {n(b.next_service_km)} km</small>}</> },
        { label: 'Km', num: true, render: (b) => busOdometer(b.id).toLocaleString() },
        { label: 'Status', render: (b) => <Badge color={b.status === 'active' ? 'green' : b.status === 'repair' ? 'orange' : 'gray'}>{b.status === 'repair' ? 'In repair' : b.status === 'retired' ? 'Retired' : 'Active'}</Badge> },
      ]} />
      {edit && <BusForm bus={edit} onClose={() => setEdit(null)} />}
      {open && <BusDetail id={open.id} onClose={() => setOpen(null)} onEdit={() => { setEdit(db.get('buses', open.id)); setOpen(null) }} />}
    </div>
  )
}

function BusForm({ bus, onClose }) {
  const { user, toast } = useApp()
  const [f, setF] = useState({ reg_no: '', name: '', make_model: '', year: '', seats: '', status: 'active', driver_id: '', odometer: '', licence_expiry: '', insurance_expiry: '', roadworthy_expiry: '', permit_expiry: '', next_service_date: '', next_service_km: '', notes: '', ...noNull(bus) })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  function save() {
    if (!f.reg_no.trim()) return toast('Enter the registration number', 'warn')
    const dates = Object.fromEntries(BUS_DOCS.map((d) => [d.key, f[d.key] || null]))
    const b = db.upsert('buses', { ...(bus.id ? { id: bus.id } : {}), reg_no: f.reg_no.trim().toUpperCase(), name: f.name, make_model: f.make_model, year: parseInt(f.year, 10) || null,
      seats: parseInt(f.seats, 10) || null, status: f.status, driver_id: f.driver_id || null, odometer: n(f.odometer) || null, ...dates, next_service_km: n(f.next_service_km) || null, notes: f.notes })
    audit(user, bus.id ? 'update' : 'create', 'bus', b.id, b.reg_no)
    toast('Bus saved'); onClose()
  }
  return (
    <Modal title={bus.id ? `Edit ${bus.reg_no}` : 'Add a bus'} size="lg" onClose={onClose} footer={<Button onClick={save}>Save bus</Button>}>
      <div className="grid2">
        <Field label="Registration number"><input value={f.reg_no} onChange={set('reg_no')} autoFocus /></Field>
        <Field label="Name / nickname"><input value={f.name} onChange={set('name')} placeholder="e.g. Bus 1" /></Field>
        <Field label="Make & model"><input value={f.make_model} onChange={set('make_model')} placeholder="e.g. Toyota Quantum" /></Field>
        <div className="grid2">
          <Field label="Year"><input type="number" value={f.year || ''} onChange={set('year')} /></Field>
          <Field label="Seats"><input type="number" value={f.seats || ''} onChange={set('seats')} /></Field>
        </div>
        <Field label="Usual driver">
          <select value={f.driver_id || ''} onChange={set('driver_id')}><option value="">-</option>
            {db.all('profiles').filter((p) => p.active !== false && canUser(p, 'trips.run')).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
        </Field>
        <Field label="Status">
          <select value={f.status} onChange={set('status')}><option value="active">Active</option><option value="repair">In repair</option><option value="retired">Retired / sold</option></select>
        </Field>
        <Field label="Odometer (km)" hint="Updated automatically from fuel and trips"><input type="number" value={f.odometer || ''} onChange={set('odometer')} /></Field>
      </div>
      <h4>Documents & service (you get reminders before these dates)</h4>
      <div className="grid2">
        {BUS_DOCS.map((d) => <Field key={d.key} label={d.label}><input type="date" value={f[d.key] || ''} onChange={set(d.key)} /></Field>)}
        <Field label="Next service at (km)"><input type="number" value={f.next_service_km || ''} onChange={set('next_service_km')} /></Field>
      </div>
      <Field label="Notes"><input value={f.notes || ''} onChange={set('notes')} /></Field>
    </Modal>
  )
}

function BusDetail({ id, onClose, onEdit }) {
  useDB()
  const { can } = useApp()
  const b = db.get('buses', id)
  const range = useRange('year')
  const [tab, setTab] = useState('costs')
  if (!b) return null
  const r = report({ from: range.from, to: range.to, bus_id: id })
  const eff = fuelEfficiency(id)
  const fuel = db.all('fuel_logs').filter((f) => f.bus_id === id && inRange(f.date, range.from, range.to)).sort((a, c) => (a.date < c.date ? 1 : -1))
  const maint = db.all('maintenance').filter((m) => m.bus_id === id && inRange(m.date, range.from, range.to)).sort((a, c) => (a.date < c.date ? 1 : -1))
  const seeCosts = can('expenses.view')
  return (
    <Modal title={`${b.reg_no} ${b.name || ''}`} size="lg" onClose={onClose} footer={can('fleet.manage') && <Button variant="secondary" onClick={onEdit}>Edit bus</Button>}>
      <p className="muted">{b.make_model} {b.year} · {b.seats} seats · driver {db.get('profiles', b.driver_id)?.name || '-'} · {busOdometer(id).toLocaleString()} km</p>
      <div className="toolbar"><RangePicker range={range} /></div>
      <Tabs value={tab} onChange={setTab} tabs={[seeCosts && { id: 'costs', label: 'Costs' }, { id: 'fuel', label: `Fuel (${fuel.length})` }, seeCosts && { id: 'maint', label: `Maintenance (${maint.length})` }, { id: 'docs', label: 'Documents' }]} />
      {tab === 'costs' && seeCosts && (
        <>
          <div className="stats small">
            <Stat label="Fuel" value={money(r.fuelTotal)} sub={`${sum(r.fuel, (f) => f.litres).toFixed(0)} litres`} />
            <Stat label="Maintenance" value={money(r.maintTotal)} />
            <Stat label="Other costs" value={money(r.otherTotal)} />
            <Stat label="Fees received for this bus" value={money(r.perBus[0]?.income || 0)} tone="good" />
            <Stat label="Bus profit" value={money(r.perBus[0]?.net || 0)} tone={(r.perBus[0]?.net || 0) >= 0 ? 'good' : 'bad'} />
            {eff && <Stat label="Fuel use" value={`${eff.kmPerLitre} km/L`} sub={`${money(eff.costPerKm)} per km`} />}
          </div>
          <BarChart data={r.monthly.map((m) => ({ label: m.month, short: m.month.slice(5), fuel: m.fuel, maint: m.maintenance }))} series={[{ key: 'fuel', label: 'Fuel', cls: 'bar-a' }, { key: 'maint', label: 'Maintenance', cls: 'bar-b' }]} />
        </>
      )}
      {tab === 'fuel' && <DataTable rows={fuel} empty="No fuel recorded" columns={[
        { label: 'Date', render: (f) => fmtDate(f.date) }, { label: 'Litres', num: true, render: (f) => n(f.litres).toFixed(1) },
        { label: 'Amount', num: true, render: (f) => money(f.amount) }, { label: 'Km', num: true, render: (f) => f.odometer || '' }, { label: 'Station', render: (f) => f.station },
      ]} />}
      {tab === 'maint' && <DataTable rows={maint} empty="No maintenance recorded" columns={[
        { label: 'Date', render: (m) => fmtDate(m.date) }, { label: 'Type', render: (m) => m.type }, { label: 'Work done', render: (m) => m.description },
        { label: 'Garage', render: (m) => m.garage }, { label: 'Amount', num: true, render: (m) => money(m.amount) },
      ]} />}
      {tab === 'docs' && (
        <ul className="list">
          {BUS_DOCS.map((d) => <li key={d.key}><span>{d.label}</span>{docBadge(b[d.key])}</li>)}
          {n(b.next_service_km) > 0 && <li><span>Next service at</span><b>{n(b.next_service_km).toLocaleString()} km</b></li>}
        </ul>
      )}
    </Modal>
  )
}
