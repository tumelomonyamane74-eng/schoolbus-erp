import { useState } from 'react'
import { FiPlay, FiCheck, FiX, FiFlag, FiAlertCircle, FiDownload, FiDollarSign } from 'react-icons/fi'
import { db, useDB } from '../lib/db'
import { useApp, PageHeader, Tabs, DataTable, Badge, Modal, Button, Field, Stat, Pick, RangePicker, useRange, Empty, Card, CallButton } from '../components/ui'
import { PaymentReceipt } from '../components/Receipt'
import { studentsOnRoute, tripFor, startTrip, attendanceFor, markAttendance, endTrip, busOdometer, fareCharge, payFare, faresFor, methodLabel, BUS_METHODS, settings } from '../lib/logic'
import { fmtDate, fmtDateTime, todayStr, inRange, toCSV, downloadFile, n, money } from '../lib/utils'

const time = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '')

export default function Trips() {
  useDB()
  const { can } = useApp()
  const [tab, setTab] = useState('today')
  return (
    <div className="page">
      <PageHeader title="Trips & Attendance" subtitle="Mark every child picked up and dropped off - parents can see it in the portal" />
      <Tabs value={tab} onChange={setTab} tabs={[
        can('trips.run') && { id: 'today', label: "Today's trips" },
        { id: 'history', label: 'Trip history' },
        { id: 'report', label: 'Attendance report' },
      ]} />
      {tab === 'today' && can('trips.run') && <Today />}
      {(tab === 'history' || (tab === 'today' && !can('trips.run'))) && <History />}
      {tab === 'report' && <AttendanceReport />}
    </div>
  )
}

function Today() {
  const { user, can } = useApp()
  const [session, setSession] = useState(new Date().getHours() < 12 ? 'morning' : 'afternoon')
  const [routeId, setRouteId] = useState(null)
  const routes = db.all('routes').filter((r) => r.active !== false)
    .filter((r) => can('trips.view_all') || r.driver_id === user.id || db.get('buses', r.bus_id)?.driver_id === user.id)
    .sort((a, b) => a.name.localeCompare(b.name))
  if (routeId) return <TripRunner routeId={routeId} session={session} onBack={() => setRouteId(null)} />
  return (
    <>
      <div className="session-switch">
        <button className={`chip ${session === 'morning' ? 'active' : ''}`} onClick={() => setSession('morning')}>Morning (to school)</button>
        <button className={`chip ${session === 'afternoon' ? 'active' : ''}`} onClick={() => setSession('afternoon')}>Afternoon (home)</button>
      </div>
      {!routes.length && <Empty title="No routes assigned to you">Ask the manager to set you as the driver of a route or bus.</Empty>}
      <div className="job-grid">
        {routes.map((r) => {
          const kids = studentsOnRoute(r.id, session)
          const trip = tripFor(r.id, todayStr(), session)
          const marked = trip ? attendanceFor(trip.id).size : 0
          return (
            <button key={r.id} className="job-card" onClick={() => setRouteId(r.id)}>
              <div className="row-between"><b>{r.name}</b>
                {trip ? (trip.status === 'completed' ? <Badge color="green">Done</Badge> : <Badge color="blue">In progress</Badge>) : <Badge>Not started</Badge>}
              </div>
              <div className="muted small">{db.get('buses', r.bus_id)?.reg_no || 'No bus'} · starts {session === 'morning' ? r.morning_start || '-' : r.afternoon_start || '-'}</div>
              <div className="row-between small"><span>{kids.length} students</span>{trip && <span>{marked}/{kids.length} marked</span>}</div>
            </button>
          )
        })}
      </div>
    </>
  )
}

function TripRunner({ routeId, session, onBack }) {
  useDB()
  const { user, toast, can } = useApp()
  const [paying, setPaying] = useState(null)
  const [receipt, setReceipt] = useState(null)
  const canFare = can('fares.collect') || can('payments.record')
  const route = db.get('routes', routeId)
  const trip = tripFor(routeId, todayStr(), session)
  const [odo, setOdo] = useState('')
  const [ending, setEnding] = useState(false)
  const kids = studentsOnRoute(routeId, session)
  const att = trip ? attendanceFor(trip.id) : new Map()
  const stops = db.all('stops').filter((s) => s.route_id === routeId).sort((a, b) => (session === 'morning' ? n(a.seq) - n(b.seq) : n(b.seq) - n(a.seq)))
  const groups = [...stops.map((s) => ({ stop: s, kids: kids.filter((k) => k.stop_id === s.id) })), { stop: null, kids: kids.filter((k) => !stops.some((s) => s.id === k.stop_id)) }].filter((g) => g.kids.length)
  const okWord = session === 'morning' ? 'Picked up' : 'Dropped off'
  const okStatus = session === 'morning' ? 'boarded' : 'dropped'
  const done = [...att.values()].filter((a) => a.status !== 'absent').length
  const absent = [...att.values()].filter((a) => a.status === 'absent').length
  const bus = db.get('buses', route?.bus_id)

  return (
    <div>
      <button className="link" onClick={onBack}>← All routes</button>
      <h2>{route?.name} · {session === 'morning' ? 'Morning' : 'Afternoon'}</h2>
      <p className="muted">{bus ? `${bus.reg_no} ${bus.name || ''}` : 'No bus set'} · {fmtDate(todayStr())}</p>
      {!trip ? (
        <Card>
          <p><b>{kids.length}</b> students on this trip.</p>
          <Field label="Odometer reading now (km, optional)" hint={bus ? `Last known: ${busOdometer(bus.id)} km` : null}><input type="number" inputMode="numeric" value={odo} onChange={(e) => setOdo(e.target.value)} /></Field>
          <Button icon={FiPlay} className="full lg" onClick={() => { startTrip(user, { route_id: routeId, session, start_odometer: odo }); setOdo('') }}>Start trip</Button>
        </Card>
      ) : (
        <>
          <div className="stats small">
            <Stat label={okWord} value={`${done} / ${kids.length}`} tone="good" />
            <Stat label="Absent" value={absent} tone={absent ? 'warn' : ''} />
            <Stat label="Not marked" value={kids.length - att.size} />
          </div>
          {groups.map((g) => (
            <div key={g.stop?.id || 'none'} className="stop-group">
              <h4>{g.stop ? `${g.stop.name}` : 'No pickup point set'}{g.stop && <span className="muted small"> · {session === 'morning' ? g.stop.pickup_time : g.stop.dropoff_time}</span>}</h4>
              {g.kids.map((k) => {
                const a = att.get(k.id)
                const parent = db.get('parents', k.parent_id)
                return (
                  <div key={k.id} className={`att-row ${a ? (a.status === 'absent' ? 'is-absent' : 'is-ok') : ''}`}>
                    <div className="att-name">
                      <b>{k.name}</b>
                      <small className="muted block">{k.grade} · {db.get('schools', k.school_id)?.name}{a && ` · ${a.status === 'absent' ? 'Absent' : okWord} ${time(a.at)}`}</small>
                      {k.medical_notes && <small className="neg block"><FiAlertCircle /> {k.medical_notes}</small>}
                    </div>
                    <div className="att-tools">
                      {(() => {
                        const fc = fareCharge(k.id, trip.date, session)
                        if (fc) { const p = db.all('payments').find((x) => x.status !== 'void' && x.trip_id && x.student_id === k.id && x.date === trip.date && x.session === session); return <button className="fare-paid link" onClick={() => p && setReceipt(p.id)}>✓ Paid {money(fc.amount)}{p ? ` ${methodLabel(p.method)}` : ''}</button> }
                        if (!canFare || k.plan !== 'daily' || trip.status === 'completed') return null
                        return <button className="fare-btn" onClick={() => setPaying(k)}><FiDollarSign /> Pays {money(n(k.fee) || n(settings().default_fare) || 0)}</button>
                      })()}
                      <CallButton phone={parent?.phone || k.phone} name={parent ? `${parent.name} (${k.name}'s parent)` : k.name} />
                    </div>
                    {trip.status !== 'completed' && (
                      <div className="att-btns">
                        <button className={`att-ok ${a && a.status !== 'absent' ? 'on' : ''}`} onClick={() => markAttendance(user, trip, k, okStatus)}><FiCheck /> {okWord}</button>
                        <button className={`att-no ${a?.status === 'absent' ? 'on' : ''}`} onClick={() => markAttendance(user, trip, k, 'absent')}><FiX /> Absent</button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
          {(() => {
            const f = faresFor((p) => p.trip_id === trip.id)
            if (!f.list.length) return null
            return <div className="fare-summary"><span className="muted small block">Fares paid on the bus this trip</span><b>{money(f.total)}</b> <span className="small">{Object.entries(f.byMethod).map(([m, v]) => `${methodLabel(m)} ${money(v)}`).join(' · ')}</span>{f.byMethod.cash ? <span className="small block">Cash to hand in: <b>{money(f.byMethod.cash)}</b></span> : null}</div>
          })()}
          {trip.status !== 'completed' ? (
            <Button icon={FiFlag} className="full lg" onClick={() => setEnding(true)}>End trip</Button>
          ) : <p className="success-banner"><FiCheck /> Trip completed {time(trip.ended_at)}</p>}
        </>
      )}
      {paying && <FareModal student={paying} trip={trip} onClose={() => setPaying(null)} onPaid={(p) => { setPaying(null); toast(`${paying.name} paid ${money(p.amount)} ${methodLabel(p.method)}`); setReceipt(p.id) }} />}
      {receipt && <Modal title="Receipt" onClose={() => setReceipt(null)}><PaymentReceipt payment={{ id: receipt }} /></Modal>}
      {ending && (
        <Modal title="End trip" onClose={() => setEnding(false)} footer={<Button onClick={() => { endTrip(user, trip, odo, ''); setEnding(false); toast('Trip completed') }}>Finish</Button>}>
          {kids.length - att.size > 0 && <p className="notice">{kids.length - att.size} student(s) are not marked yet.</p>}
          <Field label="Odometer reading now (km, optional)"><input type="number" inputMode="numeric" value={odo} onChange={(e) => setOdo(e.target.value)} /></Field>
        </Modal>
      )}
    </div>
  )
}

// A child paying the fare for themself on the bus (cash, M-Pesa or EcoCash)
function FareModal({ student, trip, onClose, onPaid }) {
  const { user } = useApp()
  const [amount, setAmount] = useState(String(n(student.fee) || n(settings().default_fare) || ''))
  const [method, setMethod] = useState('cash')
  const [ref, setRef] = useState('')
  const [err, setErr] = useState('')
  const save = () => {
    try { onPaid(payFare(user, { student, trip, amount: n(amount), method, reference: ref })) } catch (e) { setErr(e.message) }
  }
  return (
    <Modal title={`${student.name} pays for the trip`} onClose={onClose} footer={<Button icon={FiCheck} onClick={save}>Save payment</Button>}>
      <p className="muted">{trip.session === 'morning' ? 'Morning' : 'Afternoon'} trip · {fmtDate(trip.date)} · paid by the student</p>
      <Field label="Amount (M)"><input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
      <span className="field-label">Paid with</span>
      <div className="chips">{BUS_METHODS.map((m) => <button key={m} type="button" className={`chip ${method === m ? 'active' : ''}`} onClick={() => setMethod(m)}>{methodLabel(m)}</button>)}</div>
      {method !== 'cash' && <Field label={`${methodLabel(method)} reference (from the SMS)`}><input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. QK7XXXXXX" /></Field>}
      {err && <p className="error">{err}</p>}
    </Modal>
  )
}

function History() {
  const { user, can } = useApp()
  const range = useRange('week')
  const [routeId, setRouteId] = useState(null)
  const [open, setOpen] = useState(null)
  const rows = db.all('trips').filter((t) => inRange(t.date, range.from, range.to) && (!routeId || t.route_id === routeId))
    .filter((t) => can('trips.view_all') || t.driver_id === user.id)
    .sort((a, b) => (a.date + a.session < b.date + b.session ? 1 : -1))
  return (
    <>
      <div className="toolbar"><RangePicker range={range} /><Pick table="routes" value={routeId} onChange={setRouteId} placeholder="All routes" /></div>
      <DataTable rows={rows} onRow={setOpen} empty="No trips in this period" columns={[
        { label: 'Date', render: (t) => fmtDate(t.date) },
        { label: 'Trip', render: (t) => (t.session === 'morning' ? 'Morning' : 'Afternoon') },
        { label: 'Route', render: (t) => db.get('routes', t.route_id)?.name },
        { label: 'Driver', render: (t) => db.get('profiles', t.driver_id)?.name },
        { label: 'Present / absent', render: (t) => { const a = [...attendanceFor(t.id).values()]; return `${a.filter((x) => x.status !== 'absent').length} / ${a.filter((x) => x.status === 'absent').length}` } },
        { label: 'Km', num: true, render: (t) => (n(t.end_odometer) && n(t.start_odometer) ? n(t.end_odometer) - n(t.start_odometer) : '') },
        { label: 'Status', render: (t) => (t.status === 'completed' ? <Badge color="green">Done {time(t.ended_at)}</Badge> : <Badge color="blue">In progress</Badge>) },
      ]} />
      {open && (
        <Modal title={`${db.get('routes', open.route_id)?.name} · ${fmtDate(open.date)} ${open.session}`} onClose={() => setOpen(null)}>
          <DataTable rows={[...attendanceFor(open.id).values()]} empty="Nobody marked" columns={[
            { label: 'Student', render: (a) => db.get('students', a.student_id)?.name },
            { label: 'Status', render: (a) => <Badge color={a.status === 'absent' ? 'red' : 'green'}>{a.status === 'boarded' ? 'Picked up' : a.status === 'dropped' ? 'Dropped off' : 'Absent'}</Badge> },
            { label: 'Time', render: (a) => time(a.at) },
          ]} />
        </Modal>
      )}
    </>
  )
}

function AttendanceReport() {
  const range = useRange('month')
  const [routeId, setRouteId] = useState(null)
  const att = db.all('attendance').filter((a) => inRange(a.date, range.from, range.to) && (!routeId || a.route_id === routeId))
  const per = new Map()
  for (const a of att) {
    const x = per.get(a.student_id) || { id: a.student_id, present: 0, absent: 0, last: null }
    if (a.status === 'absent') x.absent++; else x.present++
    if (!x.last || a.at > x.last) x.last = a.at
    per.set(a.student_id, x)
  }
  const rows = [...per.values()].sort((a, b) => b.absent - a.absent)
  return (
    <>
      <div className="toolbar">
        <RangePicker range={range} /><Pick table="routes" value={routeId} onChange={setRouteId} placeholder="All routes" />
        <Button variant="secondary" icon={FiDownload} onClick={() => downloadFile(`attendance-${todayStr()}.csv`, toCSV(rows, [
          { label: 'Student', value: (x) => db.get('students', x.id)?.name }, { label: 'Present (trips)', value: 'present' }, { label: 'Absent (trips)', value: 'absent' },
        ]), 'text/csv')}>CSV</Button>
      </div>
      <DataTable rows={rows} empty="No attendance in this period" columns={[
        { label: 'Student', render: (x) => db.get('students', x.id)?.name },
        { label: 'Route', render: (x) => db.get('routes', db.get('students', x.id)?.route_id)?.name },
        { label: 'Trips present', num: true, render: (x) => x.present },
        { label: 'Trips absent', num: true, render: (x) => (x.absent ? <Badge color="orange">{x.absent}</Badge> : 0) },
        { label: 'Last trip', render: (x) => fmtDateTime(x.last) },
      ]} />
    </>
  )
}
