import { useState } from 'react'
import { FiPlus, FiDownload, FiXCircle, FiDollarSign, FiCheckCircle } from 'react-icons/fi'
import { db, useDB } from '../lib/db'
import { useApp, PageHeader, Tabs, DataTable, Badge, Modal, Button, Field, SearchBox, Stat, Pick, RangePicker, useRange, HBars, Card, Attach } from '../components/ui'
import { PaymentReceipt, ParentStatement } from '../components/Receipt'
import {
  PAYMENT_METHODS, CURRENCIES, methodLabel, payerLabel, recordPayment, voidPayment, voidCharge, generateCharges, periodFor,
  parentAccount, parentsOwing, chargeDue, chargePaid, PLANS, planLabel, activeStudents, zarRate, toLSL, settings, monthLabel,
} from '../lib/logic'
import { money, n, fmtDate, todayStr, inRange, sum, toCSV, downloadFile } from '../lib/utils'

export default function Billing() {
  useDB()
  const { can } = useApp()
  const [tab, setTab] = useState('owing')
  const [pay, setPay] = useState(false)
  const owing = parentsOwing()
  return (
    <div className="page">
      <PageHeader title="Fees & Payments" subtitle="Fees charged are what parents must pay. Payments are money actually received."
        actions={can('payments.record') && <Button icon={FiDollarSign} onClick={() => setPay(true)}>Record payment</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'owing', label: 'Who owes', count: owing.length },
        { id: 'payments', label: 'Payments received' },
        { id: 'charges', label: 'Fees charged' },
        can('billing.manage') && { id: 'run', label: 'Create monthly / term fees' },
      ]} />
      {tab === 'owing' && <Owing owing={owing} />}
      {tab === 'payments' && <Payments />}
      {tab === 'charges' && <Charges />}
      {tab === 'run' && <RunBilling />}
      {pay && <RecordPayment onClose={() => setPay(false)} />}
    </div>
  )
}

// ------------------------------------------------------------------ who owes
function Owing({ owing }) {
  const [open, setOpen] = useState(null)
  const [q, setQ] = useState('')
  const rows = owing.filter((x) => !q || `${x.parent.name} ${x.parent.phone}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <div className="stats small">
        <Stat label="Parents who owe" value={owing.length} />
        <Stat label="Total outstanding" value={money(sum(owing, (x) => x.owed))} tone="warn" />
      </div>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Parent or phone" />
        <Button variant="secondary" icon={FiDownload} onClick={() => downloadFile(`outstanding-${todayStr()}.csv`, toCSV(rows, [
          { label: 'Parent', value: (x) => x.parent.name }, { label: 'Phone', value: (x) => x.parent.phone },
          { label: 'Children', value: (x) => db.all('students').filter((s) => s.parent_id === x.parent.id).map((s) => s.name).join('; ') },
          { label: 'Charged', value: 'charged' }, { label: 'Received', value: 'received' }, { label: 'Owed', value: 'owed' },
        ]), 'text/csv')}>CSV</Button>
      </div>
      <DataTable rows={rows} rowKey={(x) => x.parent.id} onRow={(x) => setOpen(x.parent)} empty="Nobody owes anything - well done!" columns={[
        { label: 'Parent', render: (x) => <><b>{x.parent.name}</b><small className="muted block">{x.parent.phone}</small></> },
        { label: 'Children', render: (x) => db.all('students').filter((s) => s.parent_id === x.parent.id).map((s) => s.name.split(' ')[0]).join(', ') },
        { label: 'Oldest unpaid', render: (x) => { const c = db.all('charges').filter((c2) => c2.parent_id === x.parent.id && chargeDue(c2) > 0).sort((a, b) => ((a.period_start || '') > (b.period_start || '') ? 1 : -1))[0]; return c ? c.period_label : '-' } },
        { label: 'Owes', num: true, render: (x) => <b className="neg">{money(x.owed)}</b> },
      ]} />
      {open && (
        <Modal title={`Statement - ${open.name}`} onClose={() => setOpen(null)}>
          <p className="muted small">Send this statement picture to the parent as a friendly reminder.</p>
          <ParentStatement parent={open} />
        </Modal>
      )}
    </>
  )
}

// ------------------------------------------------------------------ payments list
function Payments() {
  const { user, can, toast } = useApp()
  const range = useRange('month')
  const [method, setMethod] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null)
  const rows = db.all('payments').filter((p) => inRange(p.date, range.from, range.to) && (!method || p.method === method))
    .filter((p) => !q || `${p.receipt_no} ${payerLabel(p)} ${db.get('students', p.student_id)?.name || ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => ((a.date || '') + a.created_at < (b.date || '') + b.created_at ? 1 : -1))
  const ok = rows.filter((p) => p.status !== 'void')
  const byMethod = {}
  for (const p of ok) { const k = methodLabel(p.method, p.method_other, ''); byMethod[k] = (byMethod[k] || 0) + n(p.amount) }

  return (
    <>
      <div className="toolbar">
        <RangePicker range={range} />
        <select value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="">All methods</option>
          {PAYMENT_METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <SearchBox value={q} onChange={setQ} placeholder="Receipt no., parent or student" />
        <Button variant="secondary" icon={FiDownload} onClick={() => downloadFile(`payments-${todayStr()}.csv`, toCSV(rows, [
          { label: 'Receipt', value: 'receipt_no' }, { label: 'Date', value: 'date' }, { label: 'Paid by', value: (p) => payerLabel(p) }, { label: 'Where', value: (p) => (p.session ? `On the bus (${p.session})` : 'Office') },
          { label: 'Method', value: (p) => methodLabel(p.method, p.method_other, p.provider) }, { label: 'Reference', value: 'reference' },
          { label: 'Amount', value: 'amount' }, { label: 'Status', value: (p) => p.status || 'ok' }, { label: 'Recorded by', value: (p) => db.get('profiles', p.created_by)?.name },
        ]), 'text/csv')}>CSV</Button>
      </div>
      <div className="grid-2">
        <div>
          <div className="stats small">
            <Stat label="Payments" value={ok.length} />
            <Stat label="Money received" value={money(sum(ok, (p) => p.amount))} tone="good" />
          </div>
          <DataTable rows={rows} onRow={setOpen} empty="No payments in this period" columns={[
            { label: 'Receipt', render: (p) => <b>{p.receipt_no}</b> },
            { label: 'Date', render: (p) => fmtDate(p.date) },
            { label: 'Paid by', render: (p) => <>{payerLabel(p)}{p.session && <small className="muted block">On the bus · {p.session}</small>}</> },
            { label: 'Method', render: (p) => methodLabel(p.method, p.method_other, p.provider) },
            { label: 'Amount', num: true, render: (p) => (p.status === 'void' ? <Badge color="red">Cancelled</Badge> : money(p.amount)) },
          ]} />
        </div>
        <Card title="Received by payment method">
          <HBars rows={Object.entries(byMethod).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }))} />
        </Card>
      </div>
      {open && (
        <Modal title={`Receipt ${open.receipt_no}`} onClose={() => setOpen(null)} footer={can('payments.void') && open.status !== 'void' && (
          <Button variant="danger" icon={FiXCircle} onClick={() => {
            const reason = prompt('Why is this payment being cancelled? (e.g. recorded twice)')
            if (!reason) return
            voidPayment(user, open, reason); toast('Payment cancelled'); setOpen(null)
          }}>Cancel payment</Button>
        )}>
          {open.status === 'void' && <p className="error">Cancelled: {open.void_reason}</p>}
          <PaymentReceipt payment={db.get('payments', open.id)} />
        </Modal>
      )}
    </>
  )
}

// ------------------------------------------------------------------ record payment
export function RecordPayment({ parentId, onClose }) {
  const { user, toast } = useApp()
  const [f, setF] = useState({ payer: 'parent', parent_id: parentId || '', student_id: '', amount: '', method: 'cash', provider: '', method_other: '', reference: '', date: todayStr(), currency: 'LSL', notes: '', proof_url: null })
  const [done, setDone] = useState(null)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const self = f.payer === 'student'
  const stu = self ? db.get('students', f.student_id) : null
  const acc = self ? (stu ? (stu.parent_id ? parentAccount(stu.parent_id) : null) : null) : f.parent_id ? parentAccount(f.parent_id) : null
  const kids = db.all('students').filter((s) => s.parent_id === f.parent_id)
  const ready = (self ? !!f.student_id : !!f.parent_id) && n(f.amount) > 0

  function save() {
    setErr('')
    try {
      const p = recordPayment(user, { ...f, amount: n(f.amount), parent_id: self ? '' : f.parent_id })
      setDone(p)
      toast(`Payment ${p.receipt_no} saved`)
    } catch (e) { setErr(e.message) }
  }

  if (done) {
    return (
      <Modal title="Payment recorded" onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
        <div className="success-banner"><FiCheckCircle /> Receipt {done.receipt_no} - send it on WhatsApp:</div>
        <PaymentReceipt payment={db.get('payments', done.id)} />
      </Modal>
    )
  }
  return (
    <Modal title="Record a payment" onClose={onClose} footer={<Button onClick={save} disabled={!ready}>Save payment</Button>}>
      <span className="field-label">Who paid?</span>
      <div className="chips">
        <button type="button" className={`chip ${!self ? 'active' : ''}`} onClick={() => setF({ ...f, payer: 'parent', student_id: '' })}>Parent / guardian</button>
        <button type="button" className={`chip ${self ? 'active' : ''}`} onClick={() => setF({ ...f, payer: 'student', parent_id: '', student_id: '' })}>The student paid for themself</button>
      </div>
      {self ? (
        <Field label="Student who paid">
          <Pick table="students" value={f.student_id} onChange={(v) => setF({ ...f, student_id: v })} filter={(s) => s.status !== 'left'} label={(s) => `${s.name}${s.grade ? ` (${s.grade})` : ''}`} placeholder="Choose student…" />
        </Field>
      ) : (
        <Field label="Parent who paid">
          <Pick table="parents" value={f.parent_id} onChange={(v) => setF({ ...f, parent_id: v, student_id: '' })} label={(p) => `${p.name}${p.phone ? ` (${p.phone})` : ''}`} placeholder="Choose parent…" />
        </Field>
      )}
      {acc && (
        <p className="muted small">Owes <b className={acc.owed > 0 ? 'neg' : ''}>{money(acc.owed)}</b>{acc.credit > 0 && <> · already has credit {money(acc.credit)}</>}
          {acc.owed > 0 && <> · <button type="button" className="link" onClick={() => setF({ ...f, amount: String(acc.owed) })}>pay full balance</button></>}</p>
      )}
      {!self && kids.length > 1 && (
        <Field label="For which child?" hint="Leave on 'All children' to pay the oldest fees first">
          <select value={f.student_id} onChange={set('student_id')}>
            <option value="">All children (oldest fees first)</option>
            {kids.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
      )}
      <div className="method-buttons">
        {PAYMENT_METHODS.map((m) => <button key={m.id} type="button" className={`chip ${f.method === m.id ? 'active' : ''}`} onClick={() => setF({ ...f, method: m.id })}>{m.label}</button>)}
      </div>
      <div className="grid2">
        <Field label={`Amount received (${f.currency === 'ZAR' ? 'R' : 'M'})`} hint={f.currency === 'ZAR' ? `= ${money(toLSL(f.amount, 'ZAR'))} at 1 ZAR = ${zarRate()} LSL` : 'Part payments are fine'}>
          <input type="number" step="0.01" inputMode="decimal" value={f.amount} onChange={set('amount')} autoFocus />
        </Field>
        <Field label="Currency"><select value={f.currency} onChange={set('currency')}>{CURRENCIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select></Field>
        {f.method === 'other' && <Field label="Which method?"><input value={f.method_other} onChange={set('method_other')} placeholder="e.g. Cheque, Employer deduction" /></Field>}
        {f.method !== 'cash' && <Field label="Reference / transaction ID"><input value={f.reference} onChange={set('reference')} placeholder={f.method === 'mpesa' ? 'M-Pesa code from the SMS' : f.method === 'ecocash' ? 'EcoCash reference from the SMS' : 'e.g. bank reference'} /></Field>}
        <Field label="Date received"><input type="date" value={f.date} onChange={set('date')} /></Field>
        <Field label="Note" className="span2"><input value={f.notes} onChange={set('notes')} /></Field>
      </div>
      {f.method !== 'cash' && <Attach label="Proof of payment (optional): SMS screenshot or deposit slip" value={f.proof_url} onChange={(v) => setF({ ...f, proof_url: v })} />}
      {err && <p className="error">{err}</p>}
    </Modal>
  )
}

// ------------------------------------------------------------------ charges list
function Charges() {
  const { user, can, toast } = useApp()
  const range = useRange('month')
  const [f, setF] = useState({ status: '' })
  const rows = db.all('charges').filter((c) => c.status !== 'void' || f.status === 'void')
    .filter((c) => inRange(c.period_start || c.created_at, range.from, range.to))
    .filter((c) => (!f.school_id || c.school_id === f.school_id) && (!f.route_id || c.route_id === f.route_id))
    .filter((c) => !f.status || (f.status === 'unpaid' ? chargeDue(c) > 0 : f.status === 'paid' ? chargeDue(c) <= 0 && c.status !== 'void' : c.status === 'void'))
    .sort((a, b) => (db.get('students', a.student_id)?.name || '').localeCompare(db.get('students', b.student_id)?.name || ''))
  const live = rows.filter((c) => c.status !== 'void')
  return (
    <>
      <div className="toolbar">
        <RangePicker range={range} />
        <Pick table="schools" value={f.school_id} onChange={(v) => setF({ ...f, school_id: v })} placeholder="All schools" />
        <Pick table="routes" value={f.route_id} onChange={(v) => setF({ ...f, route_id: v })} placeholder="All routes" />
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="">All</option><option value="unpaid">Not fully paid</option><option value="paid">Paid</option><option value="void">Cancelled</option>
        </select>
        <Button variant="secondary" icon={FiDownload} onClick={() => downloadFile(`fees-${todayStr()}.csv`, toCSV(rows, [
          { label: 'Student', value: (c) => db.get('students', c.student_id)?.name }, { label: 'Parent', value: (c) => db.get('parents', c.parent_id)?.name },
          { label: 'School', value: (c) => db.get('schools', c.school_id)?.name }, { label: 'Route', value: (c) => db.get('routes', c.route_id)?.name },
          { label: 'Period', value: 'period_label' }, { label: 'Due', value: 'due_date' }, { label: 'Fee', value: 'amount' },
          { label: 'Paid', value: (c) => chargePaid(c) }, { label: 'Owed', value: (c) => chargeDue(c) }, { label: 'Status', value: 'status' },
        ]), 'text/csv')}>CSV</Button>
      </div>
      <div className="stats small">
        <Stat label="Fees charged" value={money(sum(live, (c) => c.amount))} />
        <Stat label="Paid so far" value={money(sum(live, chargePaid))} tone="good" />
        <Stat label="Still owed" value={money(sum(live, chargeDue))} tone="warn" />
      </div>
      <DataTable rows={rows} empty="No fees in this period. Use 'Create monthly / term fees'." columns={[
        { label: 'Student', render: (c) => <><b>{db.get('students', c.student_id)?.name}</b><small className="muted block">{db.get('parents', c.parent_id)?.name}</small></> },
        { label: 'Period', render: (c) => <>{c.period_label}<small className="muted block">{c.description}</small></> },
        { label: 'Due', render: (c) => fmtDate(c.due_date) },
        { label: 'Fee', num: true, render: (c) => money(c.amount) },
        { label: 'Status', render: (c) => c.status === 'void' ? <Badge color="red">Cancelled</Badge> : chargeDue(c) <= 0 ? <Badge color="green">Paid</Badge> : chargePaid(c) > 0 ? <Badge color="orange">Part paid · owes {money(chargeDue(c))}</Badge> : <Badge color="orange">Owes {money(chargeDue(c))}</Badge> },
        can('billing.manage') && { label: '', render: (c) => c.status !== 'void' && <button className="link" onClick={() => {
          const reason = prompt(`Cancel the ${c.period_label} fee for ${db.get('students', c.student_id)?.name}? Type the reason:`)
          if (!reason) return
          voidCharge(user, c, reason); toast('Fee cancelled - any payment on it becomes credit')
        }}>Cancel</button> },
      ].filter(Boolean)} />
    </>
  )
}

// ------------------------------------------------------------------ billing run
function RunBilling() {
  const { user, toast } = useApp()
  const today = todayStr()
  const nextMonth = (() => { const d = new Date(+today.slice(0, 4), +today.slice(5, 7), 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` })()
  const [plan, setPlan] = useState('monthly')
  const [month, setMonth] = useState(today.slice(0, 7))
  const [term, setTerm] = useState({ label: '', start: '', end: '' })
  const [year, setYear] = useState(today.slice(0, 4))
  const dueDay = String(n(settings().due_day) || 7).padStart(2, '0')
  const [due, setDue] = useState(`${today.slice(0, 7)}-${dueDay}`)
  const [result, setResult] = useState(null)

  const ok = plan !== 'termly' || (term.label.trim() && term.start && term.end)
  const period = ok ? periodFor(plan, { month, termLabel: term.label, termStart: term.start, termEnd: term.end, year }) : null
  const students = activeStudents().filter((s) => (s.plan || 'monthly') === plan)
  const already = period ? new Set(db.all('charges').filter((c) => c.status !== 'void' && c.period_key === period.key).map((c) => c.student_id)) : new Set()
  const todo = students.filter((s) => !already.has(s.id) && n(s.fee) > 0)

  return (
    <div className="grid-2">
      <Card title="Create fees for a period">
        <p className="muted">This adds the agreed fee of every <b>active</b> student on the chosen plan. Students already charged for that period are skipped, so it is safe to run again (e.g. after adding new students).</p>
        <Field label="Plan">
          <select value={plan} onChange={(e) => { setPlan(e.target.value); setResult(null) }}>{PLANS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
        </Field>
        {plan === 'monthly' && (
          <Field label="Month">
            <div className="row-gap"><input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setDue(`${e.target.value}-${dueDay}`); setResult(null) }} />
              <button type="button" className="link" onClick={() => { setMonth(nextMonth); setDue(`${nextMonth}-${dueDay}`) }}>Next month</button></div>
          </Field>
        )}
        {plan === 'termly' && (
          <div className="grid2">
            <Field label="Term name" className="span2"><input value={term.label} onChange={(e) => setTerm({ ...term, label: e.target.value })} placeholder="e.g. Term 1 2027" /></Field>
            <Field label="Term starts"><input type="date" value={term.start} onChange={(e) => { setTerm({ ...term, start: e.target.value }); setDue(e.target.value) }} /></Field>
            <Field label="Term ends"><input type="date" value={term.end} onChange={(e) => setTerm({ ...term, end: e.target.value })} /></Field>
          </div>
        )}
        {plan === 'annual' && <Field label="Year"><input type="number" value={year} onChange={(e) => { setYear(e.target.value); setDue(`${e.target.value}-01-${dueDay}`) }} /></Field>}
        <Field label="Due date"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <Button disabled={!ok || !todo.length} onClick={() => {
          const r = generateCharges(user, plan, period, due)
          setResult(r); toast(`${r.created} fees created for ${period.label}`)
        }}>Create {todo.length} fee{todo.length === 1 ? '' : 's'}{period ? ` for ${period.label}` : ''}</Button>
        {result && <p className="success-banner"><FiCheckCircle /> {result.created} fees created. Parents who had credit were paid off automatically.</p>}
      </Card>
      <Card title={period ? `Students on ${planLabel(plan).toLowerCase()} plan - ${period.label}` : 'Students'}>
        <DataTable rows={students} empty="No active students on this plan" columns={[
          { label: 'Student', render: (s) => s.name },
          { label: 'Fee', num: true, render: (s) => money(s.fee) },
          { label: '', render: (s) => (already.has(s.id) ? <Badge color="green">Already charged</Badge> : n(s.fee) > 0 ? <Badge color="blue">Will be charged</Badge> : <Badge color="red">No fee set</Badge>) },
        ]} />
      </Card>
    </div>
  )
}
