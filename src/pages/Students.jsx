import { useState } from 'react'
import { FiPlus, FiDownload, FiKey, FiMessageCircle, FiDollarSign } from 'react-icons/fi'
import { db, useDB, api } from '../lib/db'
import { useApp, PageHeader, Tabs, DataTable, Badge, Modal, Button, Field, SearchBox, Stat, Pick, Empty, CallButton } from '../components/ui'
import { ParentStatement } from '../components/Receipt'
import { RecordPayment } from './Billing'
import {
  audit, studentAccount, parentAccount, PLANS, planLabel, TRIP_TYPES, STUDENT_STATUS, chargeDue, chargePaid, methodLabel, addCharge,
} from '../lib/logic'
import { money, n, fmtDate, todayStr, toCSV, downloadFile, whatsappLink, noNull } from '../lib/utils'

const statusOf = (s) => STUDENT_STATUS.find((x) => x.id === (s.status || 'active')) || STUDENT_STATUS[0]

export default function Students() {
  useDB()
  const { can } = useApp()
  const [tab, setTab] = useState('students')
  return (
    <div className="page">
      <PageHeader title="Students & Parents" subtitle="Who uses the transport, where they are picked up, and who pays" />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'students', label: 'Students', count: db.all('students').filter((s) => (s.status || 'active') === 'active').length },
        { id: 'parents', label: 'Parents', count: db.all('parents').length },
      ]} />
      {tab === 'students' ? <StudentList /> : <ParentList />}
    </div>
  )
}

// ------------------------------------------------------------------ students
function StudentList() {
  const { can } = useApp()
  const [q, setQ] = useState('')
  const [f, setF] = useState({ status: 'active' })
  const [edit, setEdit] = useState(null)
  const [open, setOpen] = useState(null)
  const seeMoney = can('billing.view')
  const rows = db.all('students')
    .filter((s) => !f.status || (s.status || 'active') === f.status)
    .filter((s) => (!f.school_id || s.school_id === f.school_id) && (!f.route_id || s.route_id === f.route_id))
    .filter((s) => !q || `${s.name} ${db.get('parents', s.parent_id)?.name || ''} ${db.get('parents', s.parent_id)?.phone || ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name))

  const exportCSV = () => downloadFile(`students-${todayStr()}.csv`, toCSV(rows, [
    { label: 'Student', value: 'name' }, { label: 'Grade', value: 'grade' },
    { label: 'School', value: (s) => db.get('schools', s.school_id)?.name }, { label: 'Route', value: (s) => db.get('routes', s.route_id)?.name },
    { label: 'Pickup point', value: (s) => db.get('stops', s.stop_id)?.name }, { label: 'Trips', value: (s) => TRIP_TYPES.find((t) => t.id === s.trip_type)?.label },
    { label: 'Parent', value: (s) => db.get('parents', s.parent_id)?.name }, { label: 'Parent phone', value: (s) => db.get('parents', s.parent_id)?.phone },
    { label: 'Plan', value: (s) => planLabel(s.plan) }, { label: 'Fee', value: 'fee' }, { label: 'Status', value: 'status' },
    ...(seeMoney ? [{ label: 'Charged', value: (s) => studentAccount(s.id).charged }, { label: 'Paid', value: (s) => studentAccount(s.id).paid }, { label: 'Owed', value: (s) => studentAccount(s.id).owed }] : []),
  ]), 'text/csv')

  return (
    <>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Student, parent or phone" />
        <Pick table="schools" value={f.school_id} onChange={(v) => setF({ ...f, school_id: v })} placeholder="All schools" />
        <Pick table="routes" value={f.route_id} onChange={(v) => setF({ ...f, route_id: v })} placeholder="All routes" />
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="">All</option>
          {STUDENT_STATUS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <Button variant="secondary" icon={FiDownload} onClick={exportCSV}>CSV</Button>
        {can('students.manage') && <Button icon={FiPlus} onClick={() => setEdit({})}>Add student</Button>}
      </div>
      <DataTable rows={rows} onRow={setOpen} empty="No students yet - add the first one" columns={[
        { label: 'Student', render: (s) => <><b>{s.name}</b><small className="muted block">{s.grade}</small></> },
        { label: 'School', render: (s) => db.get('schools', s.school_id)?.name || '-' },
        { label: 'Route / pickup', render: (s) => <>{db.get('routes', s.route_id)?.name || '-'}<small className="muted block">{db.get('stops', s.stop_id)?.name}</small></> },
        { label: 'Parent', render: (s) => <>{db.get('parents', s.parent_id)?.name || '-'}<small className="muted block">{db.get('parents', s.parent_id)?.phone}</small></> },
        { label: 'Fee', num: true, render: (s) => <>{money(s.fee)}<small className="muted block">{planLabel(s.plan)}</small></> },
        seeMoney && { label: 'Owes', num: true, render: (s) => { const o = studentAccount(s.id).owed; return o > 0 ? <Badge color="orange">{money(o)}</Badge> : <Badge color="green">Paid up</Badge> } },
        { label: 'Status', render: (s) => <Badge color={statusOf(s).color}>{statusOf(s).label}</Badge> },
      ].filter(Boolean)} />
      {edit && <StudentForm student={edit} onClose={() => setEdit(null)} />}
      {open && <StudentDetail id={open.id} onClose={() => setOpen(null)} onEdit={() => { setEdit(db.get('students', open.id)); setOpen(null) }} />}
    </>
  )
}

export function StudentForm({ student, onClose, parentId }) {
  const { user, toast } = useApp()
  const isNew = !student.id
  const [f, setF] = useState({
    name: '', grade: '', school_id: '', parent_id: parentId || '', route_id: '', stop_id: '', trip_type: 'both', plan: 'monthly', fee: '',
    start_date: todayStr(), end_date: '', status: 'active', medical_notes: '', notes: '', ...noNull(student),
  })
  const [newParent, setNewParent] = useState(null)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const route = db.get('routes', f.route_id)
  const stop = db.get('stops', f.stop_id)
  const suggested = n(stop?.fee) || n(route?.monthly_fee)

  function save(e) {
    e.preventDefault()
    if (!f.name.trim()) return setErr('Enter the student name')
    let parent_id = f.parent_id
    if (newParent) {
      if (!newParent.name.trim() || !newParent.phone.trim()) return setErr('Enter the parent name and phone')
      parent_id = db.upsert('parents', { name: newParent.name.trim(), phone: newParent.phone.trim(), active: true }).id
    }
    if (!parent_id) return setErr('Choose the parent / guardian who pays')
    const row = db.upsert('students', {
      ...(isNew ? {} : { id: student.id }), name: f.name.trim(), grade: f.grade, school_id: f.school_id || null, parent_id,
      route_id: f.route_id || null, stop_id: f.stop_id || null, trip_type: f.trip_type, plan: f.plan,
      fee: n(f.fee) || suggested, start_date: f.start_date || null, end_date: f.end_date || null, status: f.status,
      medical_notes: f.medical_notes, notes: f.notes,
    })
    audit(user, isNew ? 'create' : 'update', 'student', row.id, row.name)
    toast(`${row.name} saved`)
    onClose(row)
  }

  return (
    <Modal title={isNew ? 'Add a student' : `Edit ${student.name}`} size="lg" onClose={() => onClose()} footer={<Button type="submit" form="student-form">Save student</Button>}>
      <form id="student-form" onSubmit={save} className="grid2">
        <Field label="Student full name"><input value={f.name} onChange={set('name')} autoFocus /></Field>
        <Field label="Grade / class"><input value={f.grade} onChange={set('grade')} placeholder="e.g. Grade 4" /></Field>
        <Field label="School"><Pick table="schools" value={f.school_id} onChange={(v) => setF({ ...f, school_id: v })} placeholder="Choose school…" /></Field>
        <Field label="Parent / guardian who pays">
          {newParent ? (
            <div className="inline-form">
              <input placeholder="Parent name" value={newParent.name} onChange={(e) => setNewParent({ ...newParent, name: e.target.value })} />
              <input placeholder="Phone e.g. 58123456" inputMode="tel" value={newParent.phone} onChange={(e) => setNewParent({ ...newParent, phone: e.target.value })} />
              <button type="button" className="link" onClick={() => setNewParent(null)}>Choose existing</button>
            </div>
          ) : (
            <div className="row-gap">
              <Pick table="parents" value={f.parent_id} onChange={(v) => setF({ ...f, parent_id: v })} label={(p) => `${p.name}${p.phone ? ` (${p.phone})` : ''}`} placeholder="Choose parent…" />
              <Button type="button" size="sm" variant="secondary" onClick={() => setNewParent({ name: '', phone: '' })}>+ New</Button>
            </div>
          )}
        </Field>
        <Field label="Route"><Pick table="routes" value={f.route_id} onChange={(v) => setF({ ...f, route_id: v, stop_id: '' })} filter={(r) => r.active !== false} placeholder="Choose route…" /></Field>
        <Field label="Pickup / drop-off point">
          <Pick table="stops" value={f.stop_id} onChange={(v) => setF({ ...f, stop_id: v })} filter={(s) => s.route_id === f.route_id} sort={false}
            label={(s) => `${s.name}${s.pickup_time ? ` · ${s.pickup_time}` : ''}`} placeholder={f.route_id ? 'Choose stop…' : 'Choose a route first'} disabled={!f.route_id} />
        </Field>
        <Field label="Uses transport">
          <select value={f.trip_type} onChange={set('trip_type')}>{TRIP_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
        </Field>
        <Field label="Pays">
          <select value={f.plan} onChange={set('plan')}>{PLANS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
        </Field>
        <Field label={f.plan === 'daily' ? 'Fare per trip' : `Agreed fee per ${f.plan === 'monthly' ? 'month' : f.plan === 'termly' ? 'term' : 'year'}`}
          hint={f.plan === 'daily' ? 'The student pays the driver each trip (cash, M-Pesa or EcoCash)' : suggested ? `Route fee: ${money(suggested)} per month` : null}>
          <input type="number" step="0.01" inputMode="decimal" value={f.fee} placeholder={f.plan === 'daily' ? String(n(db.get('settings', 'main')?.default_fare) || 15) : suggested ? String(suggested) : ''} onChange={set('fee')} />
        </Field>
        <Field label="Status">
          <select value={f.status} onChange={set('status')}>{STUDENT_STATUS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
        </Field>
        <Field label="Started on"><input type="date" value={f.start_date || ''} onChange={set('start_date')} /></Field>
        <Field label="Leaves on (optional)"><input type="date" value={f.end_date || ''} onChange={set('end_date')} /></Field>
        <Field label="Student's own phone (optional)" hint="For older students who pay for themselves"><input value={f.phone || ''} onChange={set('phone')} inputMode="tel" /></Field>
        <Field label="Medical notes / allergies" className="span2"><input value={f.medical_notes} onChange={set('medical_notes')} placeholder="Shown to the driver" /></Field>
        <Field label="Other notes" className="span2"><input value={f.notes} onChange={set('notes')} /></Field>
        {err && <p className="error span2">{err}</p>}
      </form>
    </Modal>
  )
}

function StudentDetail({ id, onClose, onEdit }) {
  useDB()
  const { user, can, toast } = useApp()
  const s = db.get('students', id)
  const [tab, setTab] = useState('info')
  const [extra, setExtra] = useState(null)
  if (!s) return null
  const acc = studentAccount(id)
  const parent = db.get('parents', s.parent_id)
  const charges = db.all('charges').filter((c) => c.student_id === id && c.status !== 'void').sort((a, b) => ((a.period_start || '') < (b.period_start || '') ? 1 : -1))
  const att = db.all('attendance').filter((a) => a.student_id === id).sort((a, b) => ((a.at || '') < (b.at || '') ? 1 : -1)).slice(0, 40)
  return (
    <Modal title={s.name} size="lg" onClose={onClose} footer={can('students.manage') && <Button variant="secondary" onClick={onEdit}>Edit student</Button>}>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'info', label: 'Details' }, can('billing.view') && { id: 'fees', label: `Fees (${money(acc.owed)} owed)` }, { id: 'att', label: 'Trips' }]} />
      {tab === 'info' && (
        <div className="grid2">
          <div>
            <p><b>School:</b> {db.get('schools', s.school_id)?.name || '-'} · {s.grade}</p>
            <p><b>Route:</b> {db.get('routes', s.route_id)?.name || '-'}</p>
            <p><b>Pickup point:</b> {db.get('stops', s.stop_id)?.name || '-'} {db.get('stops', s.stop_id)?.pickup_time && `(pickup ${db.get('stops', s.stop_id).pickup_time}, drop-off ${db.get('stops', s.stop_id).dropoff_time || '-'})`}</p>
            <p><b>Uses:</b> {TRIP_TYPES.find((t) => t.id === s.trip_type)?.label}</p>
            {s.medical_notes && <p className="notice"><b>Medical:</b> {s.medical_notes}</p>}
          </div>
          <div>
            <p className="row-gap"><b>Parent:</b> {parent?.name || '-'} {parent?.phone && <span className="muted">{parent.phone}</span>} <CallButton phone={parent?.phone} name={parent?.name} /></p>
            {s.phone && <p className="row-gap"><b>Student's phone:</b> <span className="muted">{s.phone}</span> <CallButton phone={s.phone} name={s.name} /></p>}
            <p><b>Plan:</b> {planLabel(s.plan)} · {money(s.fee)}{s.plan === 'daily' && ' per trip'}</p>
            <p><b>Status:</b> <Badge color={statusOf(s).color}>{statusOf(s).label}</Badge> since {fmtDate(s.start_date)}</p>
          </div>
        </div>
      )}
      {tab === 'fees' && (
        <>
          <div className="stats small">
            <Stat label="Charged" value={money(acc.charged)} /><Stat label="Paid" value={money(acc.paid)} tone="good" /><Stat label="Owed" value={money(acc.owed)} tone={acc.owed > 0 ? 'warn' : ''} />
          </div>
          <DataTable rows={charges} empty="No fees charged yet" columns={[
            { label: 'Period', render: (c) => c.period_label },
            { label: 'Due', render: (c) => fmtDate(c.due_date) },
            { label: 'Fee', num: true, render: (c) => money(c.amount) },
            { label: 'Paid', num: true, render: (c) => money(chargePaid(c)) },
            { label: 'Owed', num: true, render: (c) => chargeDue(c) > 0 ? <b className="neg">{money(chargeDue(c))}</b> : <Badge color="green">Paid</Badge> },
          ]} />
          {can('billing.manage') && <Button size="sm" variant="secondary" icon={FiPlus} onClick={() => setExtra({ label: '', amount: '' })}>Add once-off charge (e.g. trip, late fee)</Button>}
          {extra && (
            <div className="inline-form">
              <input placeholder="What for" value={extra.label} onChange={(e) => setExtra({ ...extra, label: e.target.value })} />
              <input type="number" placeholder="Amount" value={extra.amount} onChange={(e) => setExtra({ ...extra, amount: e.target.value })} />
              <Button size="sm" onClick={() => { if (!extra.label || n(extra.amount) <= 0) return; addCharge(user, s, { label: extra.label, amount: n(extra.amount) }); setExtra(null); toast('Charge added') }}>Add</Button>
            </div>
          )}
        </>
      )}
      {tab === 'att' && (
        <DataTable rows={att} empty="No trips recorded yet" columns={[
          { label: 'Date', render: (a) => fmtDate(a.date) },
          { label: 'Trip', render: (a) => (a.session === 'morning' ? 'Morning' : 'Afternoon') },
          { label: 'Status', render: (a) => <Badge color={a.status === 'absent' ? 'red' : 'green'}>{a.status === 'boarded' ? 'Picked up' : a.status === 'dropped' ? 'Dropped off' : 'Absent'}</Badge> },
          { label: 'Time', render: (a) => (a.at ? new Date(a.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '') },
        ]} />
      )}
    </Modal>
  )
}

// ------------------------------------------------------------------ parents
function ParentList() {
  const { can } = useApp()
  const [q, setQ] = useState('')
  const [only, setOnly] = useState(false)
  const [edit, setEdit] = useState(null)
  const [open, setOpen] = useState(null)
  const seeMoney = can('billing.view')
  const rows = db.all('parents')
    .filter((p) => !q || `${p.name} ${p.phone} ${p.phone2 || ''}`.toLowerCase().includes(q.toLowerCase()))
    .filter((p) => !only || parentAccount(p.id).owed > 0)
    .sort((a, b) => a.name.localeCompare(b.name))
  return (
    <>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Name or phone" />
        {seeMoney && <label className="check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Only parents who owe</label>}
        {can('students.manage') && <Button icon={FiPlus} onClick={() => setEdit({})}>Add parent</Button>}
      </div>
      <DataTable rows={rows} onRow={setOpen} empty="No parents yet" columns={[
        { label: 'Parent', render: (p) => <b>{p.name}</b> },
        { label: 'Phone', render: (p) => <>{p.phone}{p.phone2 && <small className="muted block">{p.phone2}</small>}</> },
        { label: 'Children', render: (p) => db.all('students').filter((s) => s.parent_id === p.id).map((s) => s.name.split(' ')[0]).join(', ') || '-' },
        seeMoney && { label: 'Owes', num: true, render: (p) => { const a = parentAccount(p.id); return a.owed > 0 ? <Badge color="orange">{money(a.owed)}</Badge> : a.credit > 0 ? <Badge color="green">Credit {money(a.credit)}</Badge> : <Badge color="green">Paid up</Badge> } },
        { label: 'Portal', render: (p) => (p.portal_enabled ? <Badge color="blue">Has access</Badge> : '-') },
      ].filter(Boolean)} />
      {edit && <ParentForm parent={edit} onClose={() => setEdit(null)} />}
      {open && <ParentDetail id={open.id} onClose={() => setOpen(null)} onEdit={() => { setEdit(db.get('parents', open.id)); setOpen(null) }} />}
    </>
  )
}

function ParentForm({ parent, onClose }) {
  const { user } = useApp()
  return (
    <Modal title={parent.id ? 'Edit parent' : 'New parent / guardian'} onClose={onClose} footer={<Button type="submit" form="parent-form">Save</Button>}>
      <form id="parent-form" onSubmit={(e) => {
        e.preventDefault()
        const fd = Object.fromEntries(new FormData(e.target))
        if (!fd.name.trim() || !fd.phone.trim()) return
        const p = db.upsert('parents', { ...(parent.id ? { id: parent.id } : { active: true }), ...fd })
        audit(user, parent.id ? 'update' : 'create', 'parent', p.id, p.name)
        onClose()
      }}>
        <Field label="Full name"><input name="name" defaultValue={parent.name} required autoFocus /></Field>
        <div className="grid2">
          <Field label="Phone (WhatsApp)"><input name="phone" defaultValue={parent.phone} inputMode="tel" required /></Field>
          <Field label="Second phone"><input name="phone2" defaultValue={parent.phone2} inputMode="tel" /></Field>
        </div>
        <Field label="Email"><input name="email" type="email" defaultValue={parent.email} /></Field>
        <Field label="Home address"><input name="address" defaultValue={parent.address} /></Field>
        <Field label="Notes"><input name="notes" defaultValue={parent.notes} /></Field>
      </form>
    </Modal>
  )
}

function ParentDetail({ id, onClose, onEdit }) {
  useDB()
  const { user, can, toast } = useApp()
  const p = db.get('parents', id)
  const [tab, setTab] = useState('children')
  const [pay, setPay] = useState(false)
  const [addKid, setAddKid] = useState(false)
  const [pin, setPin] = useState('')
  if (!p) return null
  const kids = db.all('students').filter((s) => s.parent_id === id)
  const acc = parentAccount(id)
  const pays = db.all('payments').filter((x) => x.parent_id === id).sort((a, b) => ((a.date || '') < (b.date || '') ? 1 : -1))
  const portalLink = `${location.origin}/#/parent`

  async function setPortalPin() {
    if (!/^\d{4,6}$/.test(pin)) return toast('PIN must be 4 to 6 digits', 'warn')
    try {
      await api(`/api/parents/${p.id}/pin`, { method: 'POST', body: { pin } })
      db.local('parents', { ...p, portal_enabled: true })
      toast('Portal PIN saved - now send the invite on WhatsApp')
    } catch (e) { toast(e.message, 'error') }
  }
  const invite = `Hello ${p.name.split(' ')[0]}, you can now follow your child's school transport online - fees, payments, receipts and daily pick-up/drop-off.\n\nOpen: ${portalLink}\nPhone: ${p.phone}\nPIN: ${pin || '(the PIN we gave you)'}\n\n${db.get('settings', 'main')?.business_name || ''}`

  return (
    <Modal title={p.name} size="lg" onClose={onClose} footer={can('students.manage') && <Button variant="secondary" onClick={onEdit}>Edit parent</Button>}>
      <p className="muted row-gap">{p.phone} <CallButton phone={p.phone} name={p.name} />{p.phone2 && <> · {p.phone2} <CallButton phone={p.phone2} name={p.name} /></>}{p.email && ` · ${p.email}`}{p.address && ` · ${p.address}`}</p>
      {can('billing.view') && (
        <div className="stats small">
          <Stat label="Fees charged" value={money(acc.charged)} />
          <Stat label="Paid" value={money(acc.received)} tone="good" />
          <Stat label="Owes" value={money(acc.owed)} tone={acc.owed > 0 ? 'warn' : ''} />
          {acc.credit > 0 && <Stat label="Credit (paid ahead)" value={money(acc.credit)} tone="good" />}
        </div>
      )}
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'children', label: `Children (${kids.length})` },
        can('billing.view') && { id: 'payments', label: `Payments (${pays.filter((x) => x.status !== 'void').length})` },
        can('billing.view') && { id: 'statement', label: 'Statement picture' },
        can('parents.portal') && { id: 'portal', label: 'Parent portal' },
      ]} />
      {tab === 'children' && (
        <>
          <DataTable rows={kids} empty="No children linked yet" columns={[
            { label: 'Student', render: (s) => <b>{s.name}</b> },
            { label: 'School', render: (s) => db.get('schools', s.school_id)?.name || '-' },
            { label: 'Route', render: (s) => db.get('routes', s.route_id)?.name || '-' },
            can('billing.view') && { label: 'Owes', num: true, render: (s) => money(studentAccount(s.id).owed) },
          ].filter(Boolean)} />
          {can('students.manage') && <Button size="sm" variant="secondary" icon={FiPlus} onClick={() => setAddKid(true)}>Add a child</Button>}
        </>
      )}
      {tab === 'payments' && (
        <>
          {can('payments.record') && <Button icon={FiDollarSign} onClick={() => setPay(true)}>Record a payment</Button>}
          <DataTable rows={pays} empty="No payments yet" columns={[
            { label: 'Receipt', render: (x) => <b className={x.status === 'void' ? 'muted' : ''}>{x.receipt_no}</b> },
            { label: 'Date', render: (x) => fmtDate(x.date) },
            { label: 'Method', render: (x) => methodLabel(x.method, x.method_other, x.provider) },
            { label: 'Amount', num: true, render: (x) => (x.status === 'void' ? <Badge color="red">Cancelled</Badge> : money(x.amount)) },
          ]} />
        </>
      )}
      {tab === 'statement' && <ParentStatement parent={p} />}
      {tab === 'portal' && (
        <div>
          <p>The parent portal lets {p.name.split(' ')[0]} see their children's fees, payments, receipts and today's pick-up / drop-off on their own phone.</p>
          <p>Status: {p.portal_enabled ? <Badge color="blue">Has access</Badge> : <Badge>No access yet</Badge>}</p>
          <div className="inline-form">
            <Field label="Set a PIN (4-6 digits)"><input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" placeholder="e.g. 4821" /></Field>
            <Button icon={FiKey} onClick={setPortalPin}>Save PIN</Button>
            <Button variant="secondary" icon={FiMessageCircle} onClick={() => window.open(whatsappLink(p.phone, invite), '_blank')}>Send invite on WhatsApp</Button>
          </div>
          <p className="muted small">Portal link: <b>{portalLink}</b> · The parent logs in with their phone number and this PIN. Saving a new PIN replaces the old one.</p>
          {p.portal_enabled && (
            <Button size="sm" variant="ghost" onClick={() => { db.upsert('parents', { id: p.id, portal_enabled: false }); audit(user, 'portal_off', 'parent', p.id, p.name); toast('Portal access switched off') }}>Switch off portal access</Button>
          )}
        </div>
      )}
      {pay && <RecordPayment parentId={p.id} onClose={() => setPay(false)} />}
      {addKid && <StudentForm student={{}} parentId={p.id} onClose={() => setAddKid(false)} />}
    </Modal>
  )
}
