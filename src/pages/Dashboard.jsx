import { useState } from 'react'
import { FiUsers, FiUserCheck, FiFileText, FiDollarSign, FiAlertCircle, FiDroplet, FiTool, FiTrendingUp, FiDownload, FiCheckSquare, FiAlertTriangle } from 'react-icons/fi'
import { db, useDB } from '../lib/db'
import { useApp, Stat, Card, BarChart, HBars, Button, Empty, Badge, FilterBar, useRange, DataTable } from '../components/ui'
import { report, fleetAlerts, PAYMENT_METHODS, tripFor, attendanceFor, studentsOnRoute } from '../lib/logic'
import { money, pct, todayStr, fmtDate, toCSV, downloadFile, round2 } from '../lib/utils'

export default function Dashboard() {
  useDB()
  const { user, can, go, settings } = useApp()
  const hour = new Date().getHours()
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  return (
    <div className="page">
      <div className="hero">
        <div>
          <h1>{greet}, {user.name.split(' ')[0]}</h1>
          <p>{settings?.slogan || 'Safe rides to school, every day.'}</p>
        </div>
        <div className="quick">
          {can('trips.run') && <Button icon={FiCheckSquare} onClick={() => go('trips')}>Start a trip</Button>}
          {can('payments.record') && <Button variant="secondary" icon={FiDollarSign} onClick={() => go('billing')}>Record payment</Button>}
          {can('fuel.record') && <Button variant="secondary" icon={FiDroplet} onClick={() => go('costs')}>Record fuel</Button>}
        </div>
      </div>
      {can('reports.view') ? <OwnerOverview /> : <StaffOverview />}
    </div>
  )
}

function OwnerOverview() {
  const range = useRange('month')
  const [f, setF] = useState({})
  const r = report({ from: range.from, to: range.to, ...f })
  const name = (t, id) => (id === '-' ? 'Not set' : db.get(t, id)?.name || db.get(t, id)?.reg_no || '-')
  const methods = Object.fromEntries(PAYMENT_METHODS.map((m) => [m.label === 'Bank transfer / deposit' ? 'Bank transfer / deposit' : m.label, 0]))
  for (const [k, v] of Object.entries(r.byMethod)) methods[k] = (methods[k] || 0) + v
  const perSchool = [...r.perSchool.entries()].map(([id, count]) => ({ id, label: name('schools', id), count, income: round2(r.incomeBySchool.get(id) || 0) })).sort((a, b) => b.count - a.count)
  const perRoute = [...r.perRoute.entries()].map(([id, count]) => ({ id, label: name('routes', id), count, income: round2(r.incomeByRoute.get(id) || 0) })).sort((a, b) => b.count - a.count)
  const perStop = [...r.perStop.entries()].map(([id, count]) => ({ id, label: id === '-' ? 'Not set' : `${db.get('stops', id)?.name} (${db.get('routes', db.get('stops', id)?.route_id)?.name || ''})`, count })).sort((a, b) => b.count - a.count)
  const alerts = fleetAlerts().filter((a) => a.level !== 'missing')
  const periodText = range.from ? `${fmtDate(range.from)} – ${fmtDate(range.to)}` : 'All time'

  function exportSummary() {
    const rows = [
      ['Period', periodText], ['School', f.school_id ? name('schools', f.school_id) : 'All'], ['Route', f.route_id ? name('routes', f.route_id) : 'All'], ['Bus', f.bus_id ? db.get('buses', f.bus_id)?.reg_no : 'All'],
      [], ['Registered students', r.students.length], ['Active students', r.active.length],
      ['Fees charged', r.charged], ['Money received', r.received], ['Outstanding (owed now)', r.outstanding], ['Collection rate', pct(r.collectionRate)], ['Paid by students themselves', r.selfPaid], ['Fares paid on the bus', r.busFares],
      ['Fuel', r.fuelTotal], ['Maintenance', r.maintTotal], ['Other expenses', r.otherTotal], ['Total expenses', r.expenses], ['Net (received - expenses)', r.net],
      [], ['Payment method', 'Received'], ...Object.entries(methods),
      [], ['School', 'Active students', 'Income received'], ...perSchool.map((x) => [x.label, x.count, x.income]),
      [], ['Route', 'Active students', 'Income received'], ...perRoute.map((x) => [x.label, x.count, x.income]),
      [], ['Bus', 'Fuel', 'Maintenance', 'Other', 'Income', 'Net'], ...r.perBus.map((b) => [b.bus.reg_no, b.fuel, b.maintenance, b.other, b.income, b.net]),
    ]
    downloadFile(`transport-overview-${todayStr()}.csv`, rows.map((x) => x.map((c) => (/[",\n]/.test(String(c ?? '')) ? `"${String(c).replace(/"/g, '""')}"` : c ?? '')).join(',')).join('\n'), 'text/csv')
  }

  return (
    <>
      <div className="row-between wrap-sm">
        <h2>School Transport Overview <small className="muted">· {periodText}</small></h2>
        <Button variant="secondary" icon={FiDownload} onClick={exportSummary}>Export report</Button>
      </div>
      <FilterBar range={range} f={f} setF={setF} />

      <h3 className="section-title">Students & fees</h3>
      <div className="stats">
        <Stat label="Registered students" value={r.students.length} icon={FiUsers} />
        <Stat label="Active students" value={r.active.length} sub="Using transport now" icon={FiUserCheck} />
        <Stat label="Fees charged" value={money(r.charged)} sub="What parents must pay" icon={FiFileText} />
        <Stat label="Money received" value={money(r.received)} sub={`${pct(r.collectionRate)} of this period's fees paid`} tone="good" icon={FiDollarSign} />
        <Stat label="Outstanding (owed now)" value={money(r.outstanding)} sub="All unpaid fees to date" tone={r.outstanding > 0 ? 'warn' : ''} icon={FiAlertCircle} />
        <Stat label="Paid by students themselves" value={money(r.selfPaid)} sub={`${money(r.busFares)} of it as fares on the bus`} icon={FiDollarSign} />
      </div>

      <h3 className="section-title">Money out & true position</h3>
      <div className="stats">
        <Stat label="Fuel" value={money(r.fuelTotal)} tone="bad" icon={FiDroplet} />
        <Stat label="Maintenance" value={money(r.maintTotal)} tone="bad" icon={FiTool} />
        <Stat label="Other expenses" value={money(r.otherTotal)} sub="Wages, insurance, licences…" tone="bad" />
        <Stat label="Total expenses" value={money(r.expenses)} tone="bad" />
        <Stat label="Net position" value={money(r.net)} sub="Money received − expenses" tone={r.net >= 0 ? 'good' : 'bad'} icon={FiTrendingUp} />
      </div>

      <div className="grid-2">
        <Card title="Money received by payment method">
          <HBars rows={Object.entries(methods).map(([label, value]) => ({ label, value }))} />
        </Card>
        <Card title="Money received vs expenses per month">
          {r.monthly.length ? (
            <BarChart data={r.monthly.map((m) => ({ label: m.month, short: m.month.slice(2), rec: m.received, exp: m.fuel + m.maintenance + m.other }))}
              series={[{ key: 'rec', label: 'Received', cls: 'bar-a' }, { key: 'exp', label: 'Expenses', cls: 'bar-b' }]} />
          ) : <Empty title="No activity in this period" />}
        </Card>
        <Card title="Students & income per school">
          <DataTable rows={perSchool} empty="No students" columns={[{ label: 'School', render: (x) => x.label }, { label: 'Students', num: true, render: (x) => x.count }, { label: 'Received', num: true, render: (x) => money(x.income) }]} />
        </Card>
        <Card title="Students & income per route">
          <DataTable rows={perRoute} empty="No students" columns={[{ label: 'Route', render: (x) => x.label }, { label: 'Students', num: true, render: (x) => x.count }, { label: 'Received', num: true, render: (x) => money(x.income) }]} />
        </Card>
        <Card title="Students per pickup point">
          <DataTable rows={perStop} empty="No students" columns={[{ label: 'Pickup point', render: (x) => x.label }, { label: 'Students', num: true, render: (x) => x.count }]} />
        </Card>
        <Card title="Costs and profit per bus">
          <DataTable rows={r.perBus} rowKey={(x) => x.bus.id} empty="No buses" columns={[
            { label: 'Bus', render: (x) => x.bus.reg_no }, { label: 'Fuel', num: true, render: (x) => money(x.fuel) }, { label: 'Maint.', num: true, render: (x) => money(x.maintenance) },
            { label: 'Income', num: true, render: (x) => money(x.income) }, { label: 'Net', num: true, render: (x) => <b className={x.net >= 0 ? 'pos' : 'neg'}>{money(x.net)}</b> },
          ]} />
        </Card>
        <Alerts alerts={alerts} />
        <TodayTrips />
      </div>
    </>
  )
}

function Alerts({ alerts }) {
  const { go } = useApp()
  return (
    <Card title={<><FiAlertTriangle /> Documents & service ({alerts.length})</>} actions={<Button size="sm" variant="ghost" onClick={() => go('fleet')}>Buses</Button>}>
      {alerts.length ? (
        <ul className="list">
          {alerts.slice(0, 8).map((a, i) => (
            <li key={i}><span><b>{a.bus?.reg_no || ''}</b> {a.label}{a.date ? ` · ${fmtDate(a.date)}` : ''}</span><Badge color={a.level === 'expired' ? 'red' : 'orange'}>{a.text}</Badge></li>
          ))}
        </ul>
      ) : <Empty title="All documents are up to date" />}
    </Card>
  )
}

function TodayTrips() {
  const { go } = useApp()
  const routes = db.all('routes').filter((r) => r.active !== false)
  const rows = []
  for (const r of routes) for (const s of ['morning', 'afternoon']) {
    const t = tripFor(r.id, todayStr(), s)
    const kids = studentsOnRoute(r.id, s).length
    const a = t ? [...attendanceFor(t.id).values()] : []
    rows.push({ id: r.id + s, route: r.name, session: s, trip: t, kids, ok: a.filter((x) => x.status !== 'absent').length, absent: a.filter((x) => x.status === 'absent').length })
  }
  return (
    <Card title="Today's trips" actions={<Button size="sm" variant="ghost" onClick={() => go('trips')}>Open</Button>}>
      {rows.length ? (
        <ul className="list">
          {rows.map((x) => (
            <li key={x.id}><span><b>{x.route}</b> · {x.session === 'morning' ? 'Morning' : 'Afternoon'}<small className="muted block">{x.trip ? `${x.ok} on board / dropped · ${x.absent} absent of ${x.kids}` : `${x.kids} students`}</small></span>
              {x.trip ? (x.trip.status === 'completed' ? <Badge color="green">Done</Badge> : <Badge color="blue">In progress</Badge>) : <Badge>Not started</Badge>}</li>
          ))}
        </ul>
      ) : <Empty title="No routes yet" />}
    </Card>
  )
}

function StaffOverview() {
  const { can } = useApp()
  const alerts = fleetAlerts().filter((a) => a.level !== 'missing')
  return (
    <div className="grid-2">
      {(can('trips.run') || can('trips.view_all')) && <TodayTrips />}
      {can('fleet.view') && <Alerts alerts={alerts} />}
    </div>
  )
}
