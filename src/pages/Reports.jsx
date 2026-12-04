import { useState } from 'react'
import { FiDownload, FiPlus } from 'react-icons/fi'
import { db, useDB } from '../lib/db'
import { useApp, PageHeader, Tabs, DataTable, Modal, Button, Field, Stat, useRange, Card, BarChart, HBars, FilterBar, rangeFor } from '../components/ui'
import { report, studentAccount, PAYMENT_METHODS, methodLabel, audit, fuelEfficiency, monthLabel } from '../lib/logic'
import { money, n, pct, fmtDate, todayStr, sum, toCSV, downloadFile, round2 } from '../lib/utils'

export default function Reports() {
  useDB()
  const { can } = useApp()
  const tabs = [
    can('reports.view') && { id: 'pl', label: 'Income vs expenses' },
    can('reports.view') && { id: 'students', label: 'Income per student' },
    can('reports.view') && { id: 'expenses', label: 'Fuel & maintenance' },
    can('reports.view') && { id: 'year', label: 'Monthly / yearly' },
    can('reports.view') && { id: 'fares', label: 'Fares paid on the bus' },
    can('owner.view') && { id: 'owner', label: 'Owner (capital & drawings)' },
  ].filter(Boolean)
  const [tab, setTab] = useState(tabs[0]?.id)
  const range = useRange('month')
  const [f, setF] = useState({})
  const r = report({ from: range.from, to: range.to, ...f })
  return (
    <div className="page">
      <PageHeader title="Reports" subtitle="Fees charged and money received are shown separately; profit = money received − expenses" />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab !== 'owner' && tab !== 'year' && <FilterBar range={range} f={f} setF={setF} />}
      {tab === 'pl' && <ProfitLoss r={r} range={range} />}
      {tab === 'students' && <PerStudent r={r} />}
      {tab === 'expenses' && <Expenses r={r} />}
      {tab === 'year' && <Yearly />}
      {tab === 'fares' && <Fares r={r} />}
      {tab === 'owner' && <Owner />}
    </div>
  )
}

function ProfitLoss({ r, range }) {
  return (
    <div className="grid-2">
      <Card title={`Statement · ${range.from ? `${fmtDate(range.from)} – ${fmtDate(range.to)}` : 'All time'}`} actions={<Button size="sm" variant="ghost" onClick={() => window.print()}>Print</Button>}>
        <table className="statement">
          <tbody>
            <tr className="h"><td>Fees</td><td /></tr>
            <tr><td>Fees charged to parents</td><td>{money(r.charged)}</td></tr>
            <tr><td>…of which already paid</td><td>{money(r.chargesPaid)} ({pct(r.collectionRate)})</td></tr>
            <tr><td>Total outstanding (all unpaid fees to date)</td><td>{money(r.outstanding)}</td></tr>
            <tr className="h"><td>Money received</td><td /></tr>
            {Object.entries(r.byMethod).map(([k, v]) => <tr key={k}><td>{k}</td><td>{money(v)}</td></tr>)}
            <tr className="t"><td>Total money received</td><td>{money(r.received)}</td></tr>
            <tr className="h"><td>Expenses</td><td /></tr>
            <tr><td>Fuel</td><td>({money(r.fuelTotal)})</td></tr>
            <tr><td>Maintenance & repairs</td><td>({money(r.maintTotal)})</td></tr>
            {Object.entries(r.expByCat).map(([k, v]) => <tr key={k}><td>{k}</td><td>({money(v)})</td></tr>)}
            <tr className="t"><td>Total expenses</td><td>({money(r.expenses)})</td></tr>
            <tr className="g"><td>NET (money received − expenses)</td><td>{money(r.net)}</td></tr>
          </tbody>
        </table>
        {r.credit > 0 && <p className="muted small">Parents have also paid {money(r.credit)} in advance (credit for future fees).</p>}
      </Card>
      <Card title="Per bus">
        <DataTable rows={r.perBus} rowKey={(x) => x.bus.id} columns={[
          { label: 'Bus', render: (x) => x.bus.reg_no },
          { label: 'Income', num: true, render: (x) => money(x.income) },
          { label: 'Expenses', num: true, render: (x) => money(x.total) },
          { label: 'Net', num: true, render: (x) => <b className={x.net >= 0 ? 'pos' : 'neg'}>{money(x.net)}</b> },
        ]} />
        <p className="muted small">Income per bus = fees received from students on routes served by that bus.</p>
      </Card>
    </div>
  )
}

function PerStudent({ r }) {
  const [view, setView] = useState('student')
  const rows = view === 'student'
    ? r.students.map((s) => ({ id: s.id, name: s.name, sub: `${db.get('schools', s.school_id)?.name || ''} · ${db.get('routes', s.route_id)?.name || ''}`,
      received: round2(r.incomeByStudent.get(s.id) || 0), charged: round2(sum(r.charges.filter((c) => c.student_id === s.id), (c) => c.amount)), owed: studentAccount(s.id).owed }))
    : [...(view === 'school' ? r.incomeBySchool : r.incomeByRoute).entries()].map(([id, v]) => ({ id, name: db.get(view === 'school' ? 'schools' : 'routes', id)?.name || 'Not set',
      received: round2(v), charged: round2(sum(r.charges.filter((c) => (view === 'school' ? c.school_id : c.route_id) === id), (c) => c.amount)),
      owed: 0, students: (view === 'school' ? r.perSchool : r.perRoute).get(id) || 0 }))
  rows.sort((a, b) => b.received - a.received)
  return (
    <>
      <div className="toolbar">
        {['student', 'school', 'route'].map((v) => <button key={v} className={`chip ${view === v ? 'active' : ''}`} onClick={() => setView(v)}>Per {v}</button>)}
        <Button variant="secondary" icon={FiDownload} onClick={() => downloadFile(`income-per-${view}-${todayStr()}.csv`, toCSV(rows, [
          { label: view, value: 'name' }, { label: 'Fees charged', value: 'charged' }, { label: 'Money received', value: 'received' }, ...(view === 'student' ? [{ label: 'Owes now', value: 'owed' }] : [{ label: 'Active students', value: 'students' }]),
        ]), 'text/csv')}>CSV</Button>
      </div>
      <DataTable rows={rows} empty="Nothing in this period" columns={[
        { label: view[0].toUpperCase() + view.slice(1), render: (x) => <><b>{x.name}</b>{x.sub && <small className="muted block">{x.sub}</small>}</> },
        view !== 'student' && { label: 'Active students', num: true, render: (x) => x.students },
        { label: 'Fees charged', num: true, render: (x) => money(x.charged) },
        { label: 'Money received', num: true, render: (x) => money(x.received) },
        view === 'student' && { label: 'Owes now', num: true, render: (x) => (x.owed > 0 ? <b className="neg">{money(x.owed)}</b> : '-') },
      ].filter(Boolean)} />
    </>
  )
}

function Expenses({ r }) {
  return (
    <div className="grid-2">
      <Card title="Fuel & maintenance per bus">
        <DataTable rows={r.perBus} rowKey={(x) => x.bus.id} columns={[
          { label: 'Bus', render: (x) => x.bus.reg_no },
          { label: 'Litres', num: true, render: (x) => x.litres.toFixed(0) },
          { label: 'Fuel', num: true, render: (x) => money(x.fuel) },
          { label: 'Maintenance', num: true, render: (x) => money(x.maintenance) },
          { label: 'Km/L', num: true, render: (x) => fuelEfficiency(x.bus.id)?.kmPerLitre ?? '-' },
        ]} />
        <Button size="sm" variant="secondary" icon={FiDownload} onClick={() => downloadFile(`bus-costs-${todayStr()}.csv`, toCSV(r.perBus, [
          { label: 'Bus', value: (x) => x.bus.reg_no }, { label: 'Litres', value: 'litres' }, { label: 'Fuel', value: 'fuel' }, { label: 'Maintenance', value: 'maintenance' }, { label: 'Other', value: 'other' }, { label: 'Total', value: 'total' },
        ]), 'text/csv')}>CSV</Button>
      </Card>
      <Card title="Maintenance by type"><HBars rows={Object.entries(r.maintByType).map(([label, value]) => ({ label, value }))} /></Card>
      <Card title="Maintenance history" className="span-all">
        <DataTable rows={[...r.maint].sort((a, b) => (a.date < b.date ? 1 : -1))} empty="No maintenance in this period" columns={[
          { label: 'Date', render: (m) => fmtDate(m.date) }, { label: 'Bus', render: (m) => db.get('buses', m.bus_id)?.reg_no }, { label: 'Type', render: (m) => m.type },
          { label: 'Work', render: (m) => m.description }, { label: 'Garage', render: (m) => m.garage }, { label: 'Cost', num: true, render: (m) => money(m.amount) },
          { label: 'Receipt', render: (m) => (m.receipt_url ? <a href={m.receipt_url} target="_blank" rel="noreferrer">View</a> : '-') },
        ]} />
      </Card>
    </div>
  )
}

function Yearly() {
  const [year, setYear] = useState(todayStr().slice(0, 4))
  const years = [...new Set([todayStr().slice(0, 4), ...db.all('payments').map((p) => (p.date || '').slice(0, 4)), ...db.all('fuel_logs').map((x) => (x.date || '').slice(0, 4))].filter(Boolean))].sort().reverse()
  const r = report({ from: `${year}-01-01`, to: `${year}-12-31` })
  const months = Array.from({ length: 12 }, (_, i) => {
    const k = `${year}-${String(i + 1).padStart(2, '0')}`
    const m = r.monthly.find((x) => x.month === k) || { charged: 0, received: 0, fuel: 0, maintenance: 0, other: 0 }
    return { month: k, ...m, exp: m.fuel + m.maintenance + m.other, net: m.received - m.fuel - m.maintenance - m.other }
  })
  return (
    <>
      <div className="toolbar">
        <select value={year} onChange={(e) => setYear(e.target.value)}>{years.map((y) => <option key={y}>{y}</option>)}</select>
        <Button variant="secondary" icon={FiDownload} onClick={() => downloadFile(`year-${year}.csv`, toCSV(months, [
          { label: 'Month', value: (m) => monthLabel(m.month) }, { label: 'Fees charged', value: 'charged' }, { label: 'Received', value: 'received' },
          { label: 'Fuel', value: 'fuel' }, { label: 'Maintenance', value: 'maintenance' }, { label: 'Other', value: 'other' }, { label: 'Net', value: 'net' },
        ]), 'text/csv')}>CSV</Button>
      </div>
      <div className="stats small">
        <Stat label={`Fees charged ${year}`} value={money(r.charged)} /><Stat label="Money received" value={money(r.received)} tone="good" />
        <Stat label="Fuel" value={money(r.fuelTotal)} tone="bad" /><Stat label="Maintenance" value={money(r.maintTotal)} tone="bad" /><Stat label="Net" value={money(r.net)} tone={r.net >= 0 ? 'good' : 'bad'} />
      </div>
      <Card><BarChart data={months.map((m) => ({ label: monthLabel(m.month), short: monthLabel(m.month).slice(0, 3), rec: m.received, exp: m.exp }))} series={[{ key: 'rec', label: 'Received', cls: 'bar-a' }, { key: 'exp', label: 'Expenses', cls: 'bar-b' }]} /></Card>
      <DataTable rows={months} rowKey={(m) => m.month} columns={[
        { label: 'Month', render: (m) => monthLabel(m.month) }, { label: 'Charged', num: true, render: (m) => money(m.charged) }, { label: 'Received', num: true, render: (m) => money(m.received) },
        { label: 'Fuel', num: true, render: (m) => money(m.fuel) }, { label: 'Maintenance', num: true, render: (m) => money(m.maintenance) }, { label: 'Other', num: true, render: (m) => money(m.other) },
        { label: 'Net', num: true, render: (m) => <b className={m.net >= 0 ? 'pos' : 'neg'}>{money(m.net)}</b> },
      ]} />
    </>
  )
}

function Owner() {
  useDB()
  const { user, can, toast } = useApp()
  const [form, setForm] = useState(null)
  const all = report({ from: '', to: '' })
  const drawings = sum(db.all('owner_transactions').filter((o) => o.type === 'drawing'), (o) => o.amount)
  const capital = sum(db.all('owner_transactions').filter((o) => o.type === 'capital'), (o) => o.amount)
  const rows = [...db.all('owner_transactions')].sort((a, b) => (a.date < b.date ? 1 : -1))
  return (
    <>
      <div className="stats">
        <Stat label="Net earned (all time)" value={money(all.net)} sub="Money received − expenses" tone={all.net >= 0 ? 'good' : 'bad'} />
        <Stat label="You have taken out" value={money(drawings)} />
        <Stat label="Kept in the business" value={money(all.net - drawings)} tone={all.net - drawings >= 0 ? 'good' : 'bad'} />
        <Stat label="Capital you put in" value={money(capital)} sub="e.g. buying a bus" />
      </div>
      <Card title="Capital & drawings" actions={can('owner.manage') && <>
        <Button size="sm" variant="secondary" icon={FiPlus} onClick={() => setForm({ type: 'capital' })}>Money I put in</Button>
        <Button size="sm" icon={FiPlus} onClick={() => setForm({ type: 'drawing' })}>Money I took out</Button></>}>
        <DataTable rows={rows} empty="Nothing recorded yet" columns={[
          { label: 'Date', render: (o) => fmtDate(o.date) }, { label: 'Type', render: (o) => (o.type === 'capital' ? 'Capital in' : 'Drawing out') },
          { label: 'Note', render: (o) => o.note }, { label: 'Amount', num: true, render: (o) => <b className={o.type === 'capital' ? 'pos' : 'neg'}>{money(o.amount)}</b> },
        ]} />
      </Card>
      {form && (
        <Modal title={form.type === 'capital' ? 'Money I put into the business' : 'Money I took out for myself'} onClose={() => setForm(null)} footer={<Button type="submit" form="owner-form">Save</Button>}>
          <form id="owner-form" onSubmit={(e) => {
            e.preventDefault()
            const fd = Object.fromEntries(new FormData(e.target))
            if (n(fd.amount) <= 0) return
            const o = db.upsert('owner_transactions', { type: form.type, amount: n(fd.amount), method: fd.method, note: fd.note, date: fd.date, created_by: user.id })
            audit(user, form.type, 'owner', o.id, String(o.amount)); toast('Saved'); setForm(null)
          }}>
            <Field label="Date"><input type="date" name="date" defaultValue={todayStr()} /></Field>
            <Field label="Amount"><input type="number" step="0.01" name="amount" required autoFocus /></Field>
            <Field label="Method"><select name="method">{PAYMENT_METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>
            <Field label="Note"><input name="note" /></Field>
          </form>
        </Modal>
      )}
    </>
  )
}

// Fares children paid on the bus: per day and driver, so cash handed in can be checked
function Fares({ r }) {
  const fares = r.payments.filter((p) => p.payer === 'student' && p.session)
  const groups = new Map()
  for (const p of fares) {
    const k = `${p.date}|${p.created_by}`
    const g = groups.get(k) || { id: k, date: p.date, driver: db.get('profiles', p.created_by)?.name || '-', count: 0, cash: 0, mpesa: 0, ecocash: 0, total: 0 }
    g.count++; g[p.method] = round2((g[p.method] || 0) + n(p.amount)); g.total = round2(g.total + n(p.amount))
    groups.set(k, g)
  }
  const rows = [...groups.values()].sort((a, b) => (a.date < b.date ? 1 : -1))
  return (
    <>
      <div className="stats small">
        <Stat label="Fares paid on the bus" value={money(sum(rows, (g) => g.total))} tone="good" />
        <Stat label="Cash (drivers hand in)" value={money(sum(rows, (g) => g.cash))} />
        <Stat label="M-Pesa" value={money(sum(rows, (g) => g.mpesa))} />
        <Stat label="EcoCash" value={money(sum(rows, (g) => g.ecocash))} />
      </div>
      <div className="toolbar"><Button variant="secondary" icon={FiDownload} onClick={() => downloadFile(`bus-fares-${todayStr()}.csv`, toCSV(rows, [
        { label: 'Date', value: 'date' }, { label: 'Driver', value: 'driver' }, { label: 'Fares', value: 'count' }, { label: 'Cash', value: 'cash' },
        { label: 'M-Pesa', value: 'mpesa' }, { label: 'EcoCash', value: 'ecocash' }, { label: 'Total', value: 'total' },
      ]), 'text/csv')}>CSV</Button></div>
      <DataTable rows={rows} empty="No fares paid on the bus in this period" columns={[
        { label: 'Date', render: (g) => fmtDate(g.date) }, { label: 'Driver', render: (g) => g.driver }, { label: 'Fares', num: true, render: (g) => g.count },
        { label: 'Cash to hand in', num: true, render: (g) => money(g.cash) }, { label: 'M-Pesa', num: true, render: (g) => money(g.mpesa) },
        { label: 'EcoCash', num: true, render: (g) => money(g.ecocash) }, { label: 'Total', num: true, render: (g) => <b>{money(g.total)}</b> },
      ]} />
    </>
  )
}
