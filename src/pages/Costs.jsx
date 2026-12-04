import { useState } from 'react'
import { FiPlus, FiDownload, FiPaperclip } from 'react-icons/fi'
import { db, useDB } from '../lib/db'
import { useApp, PageHeader, Tabs, DataTable, Badge, Modal, Button, Field, Stat, Pick, RangePicker, useRange, Attach, HBars, Card } from '../components/ui'
import { audit, PAYMENT_METHODS, methodLabel, MAINT_TYPES, EXPENSE_CATEGORIES, busOdometer, settings } from '../lib/logic'
import { money, n, round2, fmtDate, todayStr, inRange, sum, toCSV, downloadFile, noNull } from '../lib/utils'

const API = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '')
const DocLink = ({ url }) => (url ? <a href={API + url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title="Open receipt"><FiPaperclip /></a> : null)
const busLabel = (b) => `${b.reg_no}${b.name ? ` - ${b.name}` : ''}`

export default function Costs() {
  useDB()
  const { can } = useApp()
  const tabs = [
    can('fuel.record') || can('expenses.view') ? { id: 'fuel', label: 'Fuel' } : null,
    can('maintenance.record') || can('expenses.view') ? { id: 'maint', label: 'Maintenance & repairs' } : null,
    can('expenses.manage') || can('expenses.view') ? { id: 'other', label: 'Other expenses' } : null,
  ].filter(Boolean)
  const [tab, setTab] = useState(tabs[0]?.id)
  return (
    <div className="page">
      <PageHeader title="Fuel & Expenses" subtitle="Every cent spent on the buses - with the receipt attached" />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'fuel' && <Fuel />}
      {tab === 'maint' && <Maintenance />}
      {tab === 'other' && <Other />}
    </div>
  )
}

function useCostList(table, range, busId) {
  const { user, can } = useApp()
  return db.all(table).filter((x) => inRange(x.date, range.from, range.to) && (!busId || x.bus_id === busId))
    .filter((x) => can('expenses.view') || x.created_by === user.id || x.driver_id === user.id)
    .sort((a, b) => ((a.date || '') + a.created_at < (b.date || '') + b.created_at ? 1 : -1))
}

// ------------------------------------------------------------------ fuel
function Fuel() {
  const { user, can } = useApp()
  const range = useRange('month')
  const [busId, setBusId] = useState(null)
  const [edit, setEdit] = useState(null)
  const rows = useCostList('fuel_logs', range, busId)
  const myBus = db.all('buses').find((b) => b.driver_id === user.id) || db.get('buses', db.all('routes').find((r) => r.driver_id === user.id)?.bus_id)
  const perBus = {}
  for (const f of rows) { const k = db.get('buses', f.bus_id)?.reg_no || '-'; perBus[k] = (perBus[k] || 0) + n(f.amount) }
  return (
    <>
      <div className="toolbar">
        <RangePicker range={range} />
        <Pick table="buses" value={busId} onChange={setBusId} label={busLabel} placeholder="All buses" />
        <Button variant="secondary" icon={FiDownload} onClick={() => downloadFile(`fuel-${todayStr()}.csv`, toCSV(rows, [
          { label: 'Date', value: 'date' }, { label: 'Bus', value: (f) => db.get('buses', f.bus_id)?.reg_no }, { label: 'Litres', value: 'litres' },
          { label: 'Price/L', value: 'price_per_litre' }, { label: 'Amount', value: 'amount' }, { label: 'Odometer', value: 'odometer' },
          { label: 'Station', value: 'station' }, { label: 'Paid with', value: (f) => methodLabel(f.method) }, { label: 'By', value: (f) => db.get('profiles', f.created_by)?.name },
        ]), 'text/csv')}>CSV</Button>
        {can('fuel.record') && <Button icon={FiPlus} onClick={() => setEdit({ bus_id: myBus?.id || busId || '', date: todayStr(), method: 'cash', full_tank: true })}>Record fuel</Button>}
      </div>
      <div className="grid-2">
        <div>
          <div className="stats small">
            <Stat label="Fuel spent" value={money(sum(rows, (f) => f.amount))} tone="bad" />
            <Stat label="Litres" value={sum(rows, (f) => f.litres).toFixed(1)} />
            <Stat label="Average price / litre" value={money(sum(rows, (f) => f.litres) ? sum(rows, (f) => f.amount) / sum(rows, (f) => f.litres) : 0)} />
          </div>
          <DataTable rows={rows} onRow={can('fuel.record') ? setEdit : undefined} empty="No fuel recorded in this period" columns={[
            { label: 'Date', render: (f) => fmtDate(f.date) },
            { label: 'Bus', render: (f) => db.get('buses', f.bus_id)?.reg_no },
            { label: 'Litres', num: true, render: (f) => n(f.litres).toFixed(1) },
            { label: 'Amount', num: true, render: (f) => money(f.amount) },
            { label: 'Odometer', num: true, render: (f) => (f.odometer ? n(f.odometer).toLocaleString() : '') },
            { label: 'Station', render: (f) => f.station },
            { label: '', render: (f) => <DocLink url={f.receipt_url} /> },
          ]} />
        </div>
        <Card title="Fuel per bus"><HBars rows={Object.entries(perBus).map(([label, value]) => ({ label, value }))} /></Card>
      </div>
      {edit && <FuelForm row={edit} onClose={() => setEdit(null)} />}
    </>
  )
}

function FuelForm({ row, onClose }) {
  const { user, can, toast } = useApp()
  const [f, setF] = useState({ litres: '', price_per_litre: '', amount: '', odometer: '', station: '', reference: '', notes: '', receipt_url: null, ...noNull(row) })
  const set = (k) => (e) => {
    const v = { ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }
    // fill in the third value automatically
    if (k === 'litres' || k === 'price_per_litre') { if (n(v.litres) && n(v.price_per_litre)) v.amount = String(round2(n(v.litres) * n(v.price_per_litre))) }
    if (k === 'amount' && n(v.litres) && n(v.amount)) v.price_per_litre = String(round2(n(v.amount) / n(v.litres)))
    setF(v)
  }
  const odoNow = f.bus_id ? busOdometer(f.bus_id) : 0
  function save() {
    if (!f.bus_id || !(n(f.amount) > 0)) return toast('Choose the bus and enter the amount', 'warn')
    if (n(f.odometer) && odoNow && n(f.odometer) < odoNow && !row.id && !confirm(`The odometer (${f.odometer}) is lower than the last reading (${odoNow}). Save anyway?`)) return
    const r = db.upsert('fuel_logs', { ...(row.id ? { id: row.id } : {}), bus_id: f.bus_id, driver_id: f.driver_id || user.id, date: f.date, litres: n(f.litres), price_per_litre: n(f.price_per_litre),
      amount: n(f.amount), odometer: n(f.odometer) || null, station: f.station, full_tank: !!f.full_tank, method: f.method, reference: f.reference, receipt_url: f.receipt_url, notes: f.notes })
    audit(user, row.id ? 'update' : 'create', 'fuel', r.id, `${db.get('buses', f.bus_id)?.reg_no} ${f.amount}`)
    toast('Fuel saved'); onClose()
  }
  return (
    <Modal title={row.id ? 'Edit fuel' : 'Record fuel'} onClose={onClose} footer={<>
      {row.id && can('expenses.view') && <Button variant="ghost" onClick={() => { if (confirm('Delete this fuel record?')) { db.remove('fuel_logs', row.id); audit(user, 'delete', 'fuel', row.id, ''); onClose() } }}>Delete</Button>}
      <Button onClick={save}>Save</Button></>}>
      <div className="grid2">
        <Field label="Bus"><Pick table="buses" value={f.bus_id} onChange={(v) => setF({ ...f, bus_id: v })} label={busLabel} placeholder="Choose bus…" /></Field>
        <Field label="Date"><input type="date" value={f.date} onChange={set('date')} /></Field>
        <Field label="Litres"><input type="number" step="0.01" inputMode="decimal" value={f.litres} onChange={set('litres')} /></Field>
        <Field label="Price per litre"><input type="number" step="0.01" inputMode="decimal" value={f.price_per_litre} onChange={set('price_per_litre')} /></Field>
        <Field label="Total paid"><input type="number" step="0.01" inputMode="decimal" value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Odometer (km)" hint={odoNow ? `Last: ${odoNow.toLocaleString()} km` : null}><input type="number" inputMode="numeric" value={f.odometer || ''} onChange={set('odometer')} /></Field>
        <Field label="Filling station"><input value={f.station} onChange={set('station')} /></Field>
        <Field label="Paid with"><select value={f.method} onChange={set('method')}>{PAYMENT_METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}<option value="account">Fuel account / card</option></select></Field>
        <label className="check"><input type="checkbox" checked={!!f.full_tank} onChange={set('full_tank')} /> Filled the tank</label>
        <Attach value={f.receipt_url} onChange={(v) => setF({ ...f, receipt_url: v })} label="Fuel slip (photo)" />
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------ maintenance
function Maintenance() {
  const { can } = useApp()
  const range = useRange('year')
  const [busId, setBusId] = useState(null)
  const [edit, setEdit] = useState(null)
  const rows = useCostList('maintenance', range, busId)
  const byType = {}
  for (const m of rows) byType[m.type || 'Other'] = (byType[m.type || 'Other'] || 0) + n(m.amount)
  return (
    <>
      <div className="toolbar">
        <RangePicker range={range} />
        <Pick table="buses" value={busId} onChange={setBusId} label={busLabel} placeholder="All buses" />
        <Button variant="secondary" icon={FiDownload} onClick={() => downloadFile(`maintenance-${todayStr()}.csv`, toCSV(rows, [
          { label: 'Date', value: 'date' }, { label: 'Bus', value: (m) => db.get('buses', m.bus_id)?.reg_no }, { label: 'Type', value: 'type' },
          { label: 'Work done', value: 'description' }, { label: 'Garage', value: 'garage' }, { label: 'Odometer', value: 'odometer' }, { label: 'Amount', value: 'amount' },
        ]), 'text/csv')}>CSV</Button>
        {can('maintenance.record') && <Button icon={FiPlus} onClick={() => setEdit({ bus_id: busId || '', date: todayStr(), method: 'cash', type: 'Service' })}>Record maintenance</Button>}
      </div>
      <div className="grid-2">
        <div>
          <div className="stats small"><Stat label="Maintenance spent" value={money(sum(rows, (m) => m.amount))} tone="bad" /><Stat label="Jobs" value={rows.length} /></div>
          <DataTable rows={rows} onRow={can('maintenance.record') ? setEdit : undefined} empty="No maintenance in this period" columns={[
            { label: 'Date', render: (m) => fmtDate(m.date) },
            { label: 'Bus', render: (m) => db.get('buses', m.bus_id)?.reg_no },
            { label: 'Type', render: (m) => <Badge color="blue">{m.type}</Badge> },
            { label: 'Work done', render: (m) => <>{m.description}<small className="muted block">{m.garage}</small></> },
            { label: 'Amount', num: true, render: (m) => money(m.amount) },
            { label: '', render: (m) => <DocLink url={m.receipt_url} /> },
          ]} />
        </div>
        <Card title="By type"><HBars rows={Object.entries(byType).map(([label, value]) => ({ label, value }))} /></Card>
      </div>
      {edit && <MaintForm row={edit} onClose={() => setEdit(null)} />}
    </>
  )
}

function MaintForm({ row, onClose }) {
  const { user, can, toast } = useApp()
  const [f, setF] = useState({ description: '', odometer: '', amount: '', garage: '', reference: '', receipt_url: null, next_service_date: '', next_service_km: '', ...noNull(row) })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const interval = n(settings().service_km_interval) || 10000
  function save() {
    if (!f.bus_id || !(n(f.amount) >= 0) || !f.description.trim()) return toast('Choose the bus, describe the work and enter the amount', 'warn')
    db.batch(() => {
      const r = db.upsert('maintenance', { ...(row.id ? { id: row.id } : {}), bus_id: f.bus_id, date: f.date, type: f.type, description: f.description, odometer: n(f.odometer) || null,
        amount: n(f.amount), garage: f.garage, method: f.method, reference: f.reference, receipt_url: f.receipt_url, next_service_date: f.next_service_date || null, next_service_km: n(f.next_service_km) || null })
      // a service sets the bus's next service date / km (needs fleet permission)
      if (can('fleet.manage') && (f.next_service_date || f.next_service_km)) {
        db.upsert('buses', { id: f.bus_id, ...(f.next_service_date ? { next_service_date: f.next_service_date } : {}), ...(n(f.next_service_km) ? { next_service_km: n(f.next_service_km) } : {}) })
      }
      audit(user, row.id ? 'update' : 'create', 'maintenance', r.id, `${db.get('buses', f.bus_id)?.reg_no} ${f.type} ${f.amount}`)
    })
    toast('Maintenance saved'); onClose()
  }
  return (
    <Modal title={row.id ? 'Edit maintenance' : 'Record maintenance / repair'} onClose={onClose} footer={<>
      {row.id && can('expenses.view') && <Button variant="ghost" onClick={() => { if (confirm('Delete this record?')) { db.remove('maintenance', row.id); onClose() } }}>Delete</Button>}
      <Button onClick={save}>Save</Button></>}>
      <div className="grid2">
        <Field label="Bus"><Pick table="buses" value={f.bus_id} onChange={(v) => setF({ ...f, bus_id: v })} label={busLabel} placeholder="Choose bus…" /></Field>
        <Field label="Date"><input type="date" value={f.date} onChange={set('date')} /></Field>
        <Field label="Type"><select value={f.type} onChange={set('type')}>{MAINT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Cost"><input type="number" step="0.01" inputMode="decimal" value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Work done" className="span2"><input value={f.description} onChange={set('description')} placeholder="e.g. Oil & filters, front brake pads" /></Field>
        <Field label="Garage / mechanic"><input value={f.garage} onChange={set('garage')} /></Field>
        <Field label="Odometer (km)"><input type="number" value={f.odometer || ''} onChange={(e) => setF({ ...f, odometer: e.target.value, ...(f.type === 'Service' && !row.id ? { next_service_km: e.target.value ? String(n(e.target.value) + interval) : '' } : {}) })} /></Field>
        <Field label="Paid with"><select value={f.method} onChange={set('method')}>{PAYMENT_METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}<option value="credit">On account (pay later)</option></select></Field>
        <Field label="Invoice / reference"><input value={f.reference} onChange={set('reference')} /></Field>
        {f.type === 'Service' && <Field label="Next service date"><input type="date" value={f.next_service_date || ''} onChange={set('next_service_date')} /></Field>}
        {f.type === 'Service' && <Field label="Next service at (km)"><input type="number" value={f.next_service_km || ''} onChange={set('next_service_km')} /></Field>}
        <Attach value={f.receipt_url} onChange={(v) => setF({ ...f, receipt_url: v })} label="Invoice / receipt (photo or PDF)" />
      </div>
    </Modal>
  )
}

// ------------------------------------------------------------------ other expenses
function Other() {
  const { user, can, toast } = useApp()
  const range = useRange('month')
  const [edit, setEdit] = useState(null)
  const rows = useCostList('expenses', range, null)
  const byCat = {}
  for (const e of rows) byCat[e.category] = (byCat[e.category] || 0) + n(e.amount)
  return (
    <>
      <div className="toolbar">
        <RangePicker range={range} />
        <Button variant="secondary" icon={FiDownload} onClick={() => downloadFile(`expenses-${todayStr()}.csv`, toCSV(rows, [
          { label: 'Date', value: 'date' }, { label: 'Category', value: 'category' }, { label: 'Description', value: 'description' },
          { label: 'Bus', value: (e) => db.get('buses', e.bus_id)?.reg_no }, { label: 'Amount', value: 'amount' }, { label: 'Paid with', value: (e) => methodLabel(e.method) },
        ]), 'text/csv')}>CSV</Button>
        {can('expenses.manage') && <Button icon={FiPlus} onClick={() => setEdit({ date: todayStr(), method: 'cash', category: 'Driver wages' })}>Add expense</Button>}
      </div>
      <div className="grid-2">
        <div>
          <div className="stats small"><Stat label="Other expenses" value={money(sum(rows, (e) => e.amount))} tone="bad" /></div>
          <DataTable rows={rows} onRow={can('expenses.manage') ? setEdit : undefined} empty="No expenses in this period" columns={[
            { label: 'Date', render: (e) => fmtDate(e.date) },
            { label: 'Category', render: (e) => e.category },
            { label: 'Description', render: (e) => e.description },
            { label: 'Bus', render: (e) => db.get('buses', e.bus_id)?.reg_no || '-' },
            { label: 'Amount', num: true, render: (e) => money(e.amount) },
            { label: '', render: (e) => <DocLink url={e.receipt_url} /> },
          ]} />
        </div>
        <Card title="By category"><HBars rows={Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }))} /></Card>
      </div>
      {edit && (
        <ExpenseForm row={edit} onClose={() => setEdit(null)} onSave={(f) => {
          if (!(n(f.amount) > 0)) return toast('Enter the amount', 'warn')
          const r = db.upsert('expenses', { ...(edit.id ? { id: edit.id } : {}), date: f.date, category: f.category, description: f.description, bus_id: f.bus_id || null,
            amount: n(f.amount), method: f.method, reference: f.reference, receipt_url: f.receipt_url })
          audit(user, edit.id ? 'update' : 'create', 'expense', r.id, `${f.category} ${f.amount}`)
          toast('Expense saved'); setEdit(null)
        }} onDelete={edit.id && (() => { db.remove('expenses', edit.id); audit(user, 'delete', 'expense', edit.id, ''); setEdit(null) })} />
      )}
    </>
  )
}

function ExpenseForm({ row, onClose, onSave, onDelete }) {
  const [f, setF] = useState({ description: '', amount: '', reference: '', bus_id: '', receipt_url: null, ...noNull(row) })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  return (
    <Modal title={row.id ? 'Edit expense' : 'New expense'} onClose={onClose} footer={<>{onDelete && <Button variant="ghost" onClick={onDelete}>Delete</Button>}<Button onClick={() => onSave(f)}>Save</Button></>}>
      <div className="grid2">
        <Field label="Date"><input type="date" value={f.date} onChange={set('date')} /></Field>
        <Field label="Amount"><input type="number" step="0.01" inputMode="decimal" value={f.amount} onChange={set('amount')} autoFocus /></Field>
        <Field label="Category"><select value={f.category} onChange={set('category')}>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="For bus (optional)"><Pick table="buses" value={f.bus_id} onChange={(v) => setF({ ...f, bus_id: v })} label={busLabel} placeholder="Whole business" /></Field>
        <Field label="Description" className="span2"><input value={f.description} onChange={set('description')} /></Field>
        <Field label="Paid with"><select value={f.method} onChange={set('method')}>{PAYMENT_METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></Field>
        <Field label="Reference"><input value={f.reference} onChange={set('reference')} /></Field>
        <Attach value={f.receipt_url} onChange={(v) => setF({ ...f, receipt_url: v })} />
      </div>
    </Modal>
  )
}
