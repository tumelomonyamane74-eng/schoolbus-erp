// Parent portal - open at  https://your-link/#/parent
// Parents log in with their phone number + the PIN the office gave them.
// They only ever see THEIR OWN children (the server checks this).
import { useEffect, useState } from 'react'
import { FiLogOut, FiRefreshCw, FiCheckCircle, FiXCircle, FiClock } from 'react-icons/fi'
import { FaWhatsapp } from 'react-icons/fa'
import { Button, Field, Modal, Badge, Tabs, Empty, CallButton } from '../components/ui'
import { Slip } from '../components/Receipt'
import { methodLabel } from '../lib/logic'
import { fmtDate, todayStr, whatsappLink } from '../lib/utils'

const TOKEN = 'schoolbus_parent_token'
const CACHE = 'schoolbus_parent_cache'
const API = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '')

async function call(path, opts = {}) {
  const t = localStorage.getItem(TOKEN)
  let res
  try {
    res = await fetch(API + path, { ...opts, headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) } })
  } catch { throw Object.assign(new Error('No internet - showing the last saved information'), { offline: true }) }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong'), { status: res.status })
  return data
}

export default function ParentPortal() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN))
  if (!token) return <ParentLogin onDone={() => setToken(localStorage.getItem(TOKEN))} />
  return <ParentHome onLogout={() => { localStorage.removeItem(TOKEN); localStorage.removeItem(CACHE); setToken(null) }} />
}

function ParentLogin({ onDone }) {
  const [phone, setPhone] = useState('')
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr('')
        try {
          const r = await call('/api/parent/login', { method: 'POST', body: JSON.stringify({ phone, pin }) })
          localStorage.setItem(TOKEN, r.token); onDone()
        } catch (e2) { setErr(e2.message) } finally { setBusy(false) }
      }}>
        <div className="brand-logo"><img src="/brand/logo-mark.png" alt="" /><strong>Parent Portal</strong><span>School Bus Manager</span></div>
        <p className="muted center">See your children's transport fees, receipts and daily pick-up / drop-off.</p>
        <Field label="Your phone number"><input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="e.g. 58123456" required autoFocus /></Field>
        <Field label="PIN (from the transport office)"><input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} type="password" inputMode="numeric" required /></Field>
        {err && <p className="error">{err}</p>}
        <Button type="submit" className="full" disabled={busy}>{busy ? 'Checking…' : 'Log in'}</Button>
        <p className="muted small center">No PIN yet? Ask the transport office to give you portal access.</p>
      </form>
    </div>
  )
}

function ParentHome({ onLogout }) {
  const [data, setData] = useState(() => { try { return JSON.parse(localStorage.getItem(CACHE)) } catch { return null } })
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState('today')
  const [slip, setSlip] = useState(null)

  async function load() {
    setBusy(true); setNote('')
    try {
      const d = await call('/api/parent/me')
      setData(d); localStorage.setItem(CACHE, JSON.stringify(d))
    } catch (e) {
      if (e.status === 401) return onLogout()
      setNote(e.message)
    } finally { setBusy(false) }
  }
  useEffect(() => { load(); const t = setInterval(load, 60_000); return () => clearInterval(t) }, [])
  if (!data) return <div className="splash"><p>{note || 'Loading…'}</p></div>

  const biz = data.business || {}
  const cur = (v) => `${biz.currency || 'M'} ${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const today = todayStr()
  const status = (sid, session) => data.attendance.find((a) => a.student_id === sid && a.date === today && a.session === session)
  const paidOf = (c) => Number(c.paid || 0)
  const open = data.charges.filter((c) => Number(c.amount) - paidOf(c) > 0.004)
  const studentName = (id) => data.students.find((s) => s.id === id)?.name || ''

  function receiptData(p) {
    const lines = data.allocations.filter((a) => a.payment_id === p.id).map((a) => {
      const c = data.charges.find((x) => x.id === a.charge_id)
      return { label: `${studentName(a.student_id)} - ${c?.period_label || ''}`, amount: Number(a.amount) }
    })
    const who = p.payer === 'student' ? { name: `${studentName(p.student_id)} (paid for self)`, phone: data.parent.phone } : data.parent
    return { business: biz, receipt_no: p.receipt_no, date: p.date, status: 'ok', parent: who, on_bus: p.session ? `${p.session === 'morning' ? 'Morning' : 'Afternoon'} trip, paid on the bus` : '', method: methodLabel(p.method, p.method_other, p.provider), reference: p.reference,
      currency: p.currency, original_amount: p.original_amount, exchange_rate: p.exchange_rate, amount: Number(p.amount), lines,
      credit: Number(p.amount) - lines.reduce((x, l) => x + l.amount, 0), self: p.payer === 'student',
      owed_after: p.payer === 'student' ? data.charges.filter((c) => c.student_id === p.student_id).reduce((x, c) => x + Math.max(0, Number(c.amount) - paidOf(c)), 0) : data.totals.owed,
      credit_total: p.payer === 'student' ? 0 : data.totals.credit }
  }
  function statementData() {
    return {
      business: biz, parent: data.parent,
      students: data.students.map((s) => {
        const ch = data.charges.filter((c) => c.student_id === s.id)
        const charged = ch.reduce((x, c) => x + Number(c.amount), 0), paid = ch.reduce((x, c) => x + paidOf(c), 0)
        return { name: s.name, school: s.school, route: s.route, charged, paid, owed: Math.max(0, charged - paid) }
      }),
      open: open.map((c) => ({ label: `${studentName(c.student_id)} - ${c.period_label}`, due_date: c.due_date, amount: Number(c.amount), paid: paidOf(c), due: Number(c.amount) - paidOf(c) })),
      recent: data.payments.slice(0, 5).map((p) => ({ receipt_no: p.receipt_no, date: p.date, amount: Number(p.amount), method: methodLabel(p.method, p.method_other, p.provider) })),
      totals: data.totals,
    }
  }

  return (
    <div className="portal">
      <header className="portal-head">
        <img src="/brand/logo-mark.png" alt="" />
        <div><strong>{biz.business_name}</strong><small>Parent portal · {data.parent.name}</small></div>
        <button className="icon-btn" onClick={load} aria-label="Refresh"><FiRefreshCw className={busy ? 'spin' : ''} /></button>
        <button className="icon-btn" onClick={onLogout} aria-label="Log out"><FiLogOut /></button>
      </header>
      <main className="portal-body">
        {note && <p className="notice">{note}</p>}
        <div className={`portal-balance ${data.totals.owed > 0 ? 'owes' : 'ok'}`}>
          <span>{data.totals.owed > 0 ? 'Amount to pay' : 'Your account is up to date'}</span>
          <strong>{cur(data.totals.owed)}</strong>
          {data.totals.credit > 0 && <small>Credit (paid in advance): {cur(data.totals.credit)}</small>}
        </div>
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'today', label: 'Today' }, { id: 'fees', label: 'Fees' }, { id: 'payments', label: 'Receipts' }]} />

        {tab === 'today' && data.students.map((s) => {
          const m = status(s.id, 'morning'), a = status(s.id, 'afternoon')
          const show = (x, ok) => (!x ? <Badge><FiClock /> Not yet</Badge> : x.status === 'absent' ? <Badge color="red"><FiXCircle /> Absent</Badge>
            : <Badge color="green"><FiCheckCircle /> {ok} {new Date(x.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</Badge>)
          return (
            <div key={s.id} className="card">
              <div className="row-between"><b>{s.name}</b><span className="muted small">{s.grade}</span></div>
              <p className="muted small">{s.school} · {s.route}{s.stop && ` · ${s.stop}`}</p>
              {s.trip_type !== 'afternoon' && <div className="r-line"><span>Morning pick-up {s.pickup_time && `(${s.pickup_time})`}</span>{show(m, 'Picked up')}</div>}
              {s.trip_type !== 'morning' && <div className="r-line"><span>Afternoon drop-off {s.dropoff_time && `(${s.dropoff_time})`}</span>{show(a, 'Dropped off')}</div>}
              {data.payments.filter((p) => p.payer === 'student' && p.student_id === s.id && p.date === todayStr()).map((p) => (
                <p key={p.id} className="fare-paid">✓ {s.name.split(' ')[0]} paid {cur(p.amount)} {methodLabel(p.method)}{p.session ? ` on the bus (${p.session})` : ''}</p>
              ))}
              {(s.bus || s.driver) && <p className="small">{s.bus && `Bus ${s.bus}`}{s.driver && ` · Driver ${s.driver}`} {s.driver_phone && <CallButton phone={s.driver_phone} name={`Driver ${s.driver}`} className="link" compact={false} label="Call driver" />}</p>}
            </div>
          )
        })}
        {tab === 'today' && !data.students.length && <Empty title="No children linked yet" />}

        {tab === 'fees' && (
          <>
            {data.charges.length ? data.charges.slice().reverse().map((c) => {
              const due = Number(c.amount) - paidOf(c)
              return (
                <div key={c.id} className="r-line portal-row">
                  <span><b>{studentName(c.student_id)}</b> · {c.period_label}<small className="muted block">Due {fmtDate(c.due_date)} · fee {cur(c.amount)}</small></span>
                  {due > 0.004 ? <Badge color="orange">Owes {cur(due)}</Badge> : <Badge color="green">Paid</Badge>}
                </div>
              )
            }) : <Empty title="No fees yet" />}
            <Button variant="secondary" className="full" onClick={() => setSlip({ kind: 'statement', data: statementData() })}>View statement picture</Button>
          </>
        )}

        {tab === 'payments' && (data.payments.length ? data.payments.map((p) => (
          <button key={p.id} className="r-line portal-row as-button" onClick={() => setSlip({ kind: 'receipt', data: receiptData(p) })}>
            <span><b>{cur(p.amount)}</b> · {fmtDate(p.date)}<small className="muted block">{p.receipt_no} · {methodLabel(p.method, p.method_other, p.provider)}{p.payer === 'student' && ` · paid by ${studentName(p.student_id).split(' ')[0]}${p.session ? ' on the bus' : ''}`}</small></span>
            <span className="link">Receipt</span>
          </button>
        )) : <Empty title="No payments yet" />)}

        <div className="portal-contact">
          {biz.whatsapp && <Button className="wa" icon={FaWhatsapp} onClick={() => window.open(whatsappLink(biz.whatsapp, `Hello, I am ${data.parent.name}, parent of ${data.students.map((s) => s.name).join(', ')}.`), '_blank')}>WhatsApp the office</Button>}
          {biz.phone && <CallButton phone={biz.phone} name={biz.business_name || 'the office'} className="btn btn-secondary" compact={false} label="Call the office" />}
        </div>
      </main>
      {slip && <Modal title={slip.kind === 'receipt' ? `Receipt ${slip.data.receipt_no}` : 'Fees statement'} onClose={() => setSlip(null)}><Slip kind={slip.kind} data={slip.data} /></Modal>}
    </div>
  )
}
