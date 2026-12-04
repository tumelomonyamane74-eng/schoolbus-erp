import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { FiX, FiSearch, FiCamera, FiImage, FiPhone } from 'react-icons/fi'
import { FaWhatsapp } from 'react-icons/fa'
import { db } from '../lib/db'
import { can as canDo } from '../lib/access'
import { addDays, todayStr, money, n, waNumber } from '../lib/utils'

// ------------------------------------------------------------ app context
export const AppCtx = createContext(null)
export function useApp() {
  const ctx = useContext(AppCtx)
  return { ...ctx, can: (p) => canDo(ctx.user, p) }
}

// ------------------------------------------------------------ basics
export function Button({ variant = 'primary', size, icon: Icon, children, className = '', ...rest }) {
  return (
    <button className={`btn btn-${variant} ${size ? 'btn-' + size : ''} ${className}`} {...rest}>
      {Icon && <Icon />}
      {children && <span>{children}</span>}
    </button>
  )
}

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`field ${className}`}>
      {label && <span className="field-label">{label}</span>}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}

export function Modal({ open = true, title, onClose, children, footer, size = 'md' }) {
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  if (!open) return null
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal modal-${size}`} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><FiX /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  )
}

export function Stat({ label, value, sub, tone, icon: Icon, onClick }) {
  return (
    <div className={`stat ${tone ? 'stat-' + tone : ''} ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {Icon && <Icon className="stat-icon" />}
      </div>
      <div className="stat-value">{value}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  )
}

export const Badge = ({ color = 'gray', children }) => <span className={`badge badge-${color}`}>{children}</span>

export const Empty = ({ icon: Icon, title, children }) => (
  <div className="empty">
    {Icon && <Icon className="empty-icon" />}
    <strong>{title}</strong>
    {children && <div className="muted">{children}</div>}
  </div>
)

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.filter(Boolean).map((t) => (
        <button key={t.id} role="tab" className={`tab ${value === t.id ? 'active' : ''}`} onClick={() => onChange(t.id)}>
          {t.label}
          {t.count != null && <span className="tab-count">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder = 'Search…', autoFocus, onEnter, inputRef }) {
  return (
    <div className="search">
      <FiSearch />
      <input
        ref={inputRef}
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onEnter?.(e.target.value)}
      />
      {value && <button className="icon-btn sm" onClick={() => onChange('')} aria-label="Clear"><FiX /></button>}
    </div>
  )
}

export function Card({ title, actions, children, className = '' }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <div className="card-head">
          {title && <h3>{title}</h3>}
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

// ------------------------------------------------------------ date range
export function rangeFor(preset) {
  const t = todayStr()
  const d = new Date()
  const ym = t.slice(0, 7)
  switch (preset) {
    case 'today': return [t, t]
    case 'yesterday': { const y = addDays(t, -1); return [y, y] }
    case 'week': { const dow = (d.getDay() + 6) % 7; return [addDays(t, -dow), t] }
    case 'month': return [ym + '-01', t]
    case 'last_month': {
      const first = new Date(d.getFullYear(), d.getMonth() - 1, 1)
      const last = new Date(d.getFullYear(), d.getMonth(), 0)
      const f = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
      return [f(first), f(last)]
    }
    case 'year': return [t.slice(0, 4) + '-01-01', t]
    case 'all': return ['', '']
    default: return [t, t]
  }
}
const PRESETS = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'],
  ['last_month', 'Last month'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom'],
]
export function useRange(initial = 'month') {
  const [preset, setPreset] = useState(initial)
  const [custom, setCustom] = useState(rangeFor('month'))
  const [from, to] = preset === 'custom' ? custom : rangeFor(preset)
  return { preset, setPreset, from, to, custom, setCustom }
}
export function RangePicker({ range }) {
  return (
    <div className="range">
      <select value={range.preset} onChange={(e) => range.setPreset(e.target.value)}>
        {PRESETS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
      </select>
      {range.preset === 'custom' && (
        <>
          <input type="date" value={range.custom[0]} onChange={(e) => range.setCustom([e.target.value, range.custom[1]])} />
          <input type="date" value={range.custom[1]} onChange={(e) => range.setCustom([range.custom[0], e.target.value])} />
        </>
      )}
    </div>
  )
}

// ------------------------------------------------------------ charts
export function BarChart({ data, height = 160, format = money, series = [{ key: 'value', label: 'Value', cls: 'bar-a' }] }) {
  const max = Math.max(1, ...data.flatMap((d) => series.map((s) => n(d[s.key]))))
  const w = 100 / Math.max(data.length, 1)
  const bw = (w * 0.78) / series.length
  return (
    <div className="chart">
      <svg viewBox={`0 0 100 ${height / 3}`} preserveAspectRatio="none" style={{ height }}>
        {data.map((d, i) =>
          series.map((s, j) => {
            const v = Math.max(0, n(d[s.key]))
            const h = (v / max) * (height / 3 - 1)
            return (
              <rect key={s.key + i} className={s.cls} x={i * w + w * 0.11 + j * bw} y={height / 3 - h} width={bw} height={h} rx="0.6">
                <title>{`${d.label} - ${s.label}: ${format(v)}`}</title>
              </rect>
            )
          })
        )}
      </svg>
      <div className="chart-labels">
        {data.map((d, i) => <span key={i} style={{ width: `${w}%` }}>{d.short ?? d.label}</span>)}
      </div>
      {series.length > 1 && (
        <div className="legend">
          {series.map((s) => <span key={s.key}><i className={s.cls} />{s.label}</span>)}
        </div>
      )}
    </div>
  )
}

export function HBars({ rows, format = money }) {
  const max = Math.max(1, ...rows.map((r) => n(r.value)))
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div className="hbar" key={r.label}>
          <div className="hbar-top"><span>{r.label}</span><strong>{format(r.value)}</strong></div>
          <div className="hbar-track"><div className="hbar-fill" style={{ width: `${(n(r.value) / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  )
}

// ------------------------------------------------------------ toast
export const ToastCtx = createContext(() => {})
export function ToastHost({ children }) {
  const [items, setItems] = useState([])
  const push = (msg, type = 'ok') => {
    const id = Math.random()
    setItems((x) => [...x, { id, msg, type }])
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 3500)
  }
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts">
        {items.map((t) => <div key={t.id} className={`toast toast-${t.type}`}>{t.msg}</div>)}
      </div>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

// ------------------------------------------------------------ barcode camera scanner
export const canScan = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices
export function ScanButton({ onCode }) {
  const [open, setOpen] = useState(false)
  if (!canScan()) return null
  return (
    <>
      <Button type="button" variant="secondary" icon={FiCamera} onClick={() => setOpen(true)} title="Scan barcode" />
      {open && <Scanner onClose={() => setOpen(false)} onCode={(c) => { setOpen(false); onCode(c) }} />}
    </>
  )
}
function Scanner({ onClose, onCode }) {
  const video = useRef(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let stream, timer, stopped = false
    ;(async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        video.current.srcObject = stream
        await video.current.play()
        const det = new window.BarcodeDetector()
        const tick = async () => {
          if (stopped) return
          try {
            const codes = await det.detect(video.current)
            if (codes.length) return onCode(codes[0].rawValue)
          } catch {}
          timer = setTimeout(tick, 250)
        }
        tick()
      } catch (e) {
        setErr('Could not open the camera. Allow camera access and try again.')
      }
    })()
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()) }
  }, [])
  return (
    <Modal title="Scan barcode" onClose={onClose}>
      {err ? <p className="error">{err}</p> : <video ref={video} className="scanner-video" playsInline muted />}
      <p className="muted center">Point the camera at the product barcode.</p>
    </Modal>
  )
}

export function DataTable({ columns, rows, onRow, empty = 'Nothing here yet', rowKey = (r) => r.id }) {
  if (!rows.length) return <Empty title={empty} />
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>{columns.map((c) => <th key={c.label} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)} onClick={onRow ? () => onRow(r) : undefined} className={onRow ? 'clickable' : ''}>
              {columns.map((c) => (
                <td key={c.label} className={c.num ? 'num' : ''} data-label={c.label}>
                  {c.render ? c.render(r) : r[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ------------------------------------------------------------ simple select from a table
export function Pick({ table, value, onChange, label = (r) => r.name, filter, placeholder = '-', sort = true, disabled }) {
  let rows = db.all(table).filter((r) => !filter || filter(r))
  if (sort) rows = [...rows].sort((a, b) => String(label(a)).localeCompare(String(label(b))))
  return (
    <select value={value || ''} onChange={(e) => onChange(e.target.value || null)} disabled={disabled}>
      <option value="">{placeholder}</option>
      {rows.map((r) => <option key={r.id} value={r.id}>{label(r)}</option>)}
    </select>
  )
}

// Filter bar used by the dashboard and reports
export function FilterBar({ range, f, setF, show = ['school', 'route', 'bus'] }) {
  return (
    <div className="toolbar">
      {range && <RangePicker range={range} />}
      {show.includes('school') && <Pick table="schools" value={f.school_id} onChange={(v) => setF({ ...f, school_id: v })} placeholder="All schools" />}
      {show.includes('route') && <Pick table="routes" value={f.route_id} onChange={(v) => setF({ ...f, route_id: v })} placeholder="All routes" />}
      {show.includes('bus') && <Pick table="buses" value={f.bus_id} onChange={(v) => setF({ ...f, bus_id: v })} label={(b) => `${b.reg_no}${b.name ? ' - ' + b.name : ''}`} placeholder="All buses" />}
    </div>
  )
}

// Attach a photo or PDF of a receipt / document (stored in PostgreSQL)
// Attach a receipt / slip: take a photo with the camera (phone or laptop webcam),
// or choose a picture / PDF already on the device.
export function Attach({ value, onChange, label = 'Receipt / slip' }) {
  const fileRef = useRef(null)
  const camRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [camera, setCamera] = useState(false)
  const API = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '')
  const send = async (file) => {
    if (!file) return
    setBusy(true); setErr('')
    try {
      const { uploadDocument } = await import('../lib/images')
      onChange(await uploadDocument(file))
    } catch (er) { setErr(er.message === 'Failed to fetch' ? 'Needs internet to upload the picture. Try again when online.' : er.message) } finally { setBusy(false) }
  }
  const openCamera = () => {
    // Live camera inside the app (works on phones and laptop webcams); otherwise the phone's camera app
    if (navigator.mediaDevices?.getUserMedia && window.isSecureContext) setCamera(true)
    else camRef.current.click()
  }
  const isImg = value && !/\.pdf($|\?)/i.test(value)
  return (
    <div className="attach">
      <span className="field-label">{label}</span>
      {value ? (
        <div className="attach-done">
          {isImg && <a href={API + value} target="_blank" rel="noreferrer"><img src={API + value} alt="Attached slip" className="attach-thumb" /></a>}
          <div className="row-gap wrap">
            <a className="btn btn-secondary btn-sm" href={API + value} target="_blank" rel="noreferrer">View</a>
            <button type="button" className="link" onClick={() => onChange(null)}>Remove</button>
          </div>
        </div>
      ) : (
        <div className="row-gap wrap">
          <Button type="button" size="sm" icon={FiCamera} disabled={busy} onClick={openCamera}>{busy ? 'Uploading…' : 'Take photo'}</Button>
          <Button type="button" size="sm" variant="secondary" icon={FiImage} disabled={busy} onClick={() => fileRef.current.click()}>Choose from device</Button>
        </div>
      )}
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { send(e.target.files[0]); e.target.value = '' }} />
      <input ref={fileRef} type="file" accept="image/*,application/pdf" hidden onChange={(e) => { send(e.target.files[0]); e.target.value = '' }} />
      {err && <span className="error small">{err}</span>}
      {camera && <CameraModal onClose={() => setCamera(false)} onPhoto={(f) => { setCamera(false); send(f) }} onFallback={() => { setCamera(false); camRef.current.click() }} />}
    </div>
  )
}

function CameraModal({ onClose, onPhoto, onFallback }) {
  const video = useRef(null)
  const stream = useRef(null)
  const [facing, setFacing] = useState('environment')
  const [ready, setReady] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    let stop = false
    setReady(false)
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then((s) => {
        if (stop) { s.getTracks().forEach((t) => t.stop()); return }
        stream.current = s
        video.current.srcObject = s
        video.current.play().then(() => setReady(true)).catch(() => setReady(true))
      })
      .catch(() => setErr('The camera could not be opened. Allow camera access for this site, or use your phone\'s camera instead.'))
    return () => { stop = true; stream.current?.getTracks().forEach((t) => t.stop()) }
  }, [facing])
  const snap = () => {
    const v = video.current
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d').drawImage(v, 0, 0)
    c.toBlob((b) => onPhoto(new File([b], `slip-${Date.now()}.jpg`, { type: 'image/jpeg' })), 'image/jpeg', 0.9)
  }
  return (
    <Modal title="Take a photo of the slip" onClose={onClose} footer={err
      ? <Button onClick={onFallback}>Use the phone camera app</Button>
      : <>
          <Button variant="secondary" onClick={() => setFacing(facing === 'environment' ? 'user' : 'environment')}>Switch camera</Button>
          <Button icon={FiCamera} disabled={!ready} onClick={snap}>Take photo</Button>
        </>}>
      {err ? <p className="notice">{err}</p> : <video ref={video} className="camera-view" playsInline muted />}
      {!err && <p className="muted small">Hold the slip flat in good light so the amounts can be read.</p>}
    </Modal>
  )
}

// Call someone: choose a normal phone call or WhatsApp
export function CallButton({ phone, name, label, className = 'icon-btn', compact = true }) {
  const [open, setOpen] = useState(false)
  if (!phone) return null
  const wa = waNumber(phone)
  return (
    <>
      <button type="button" className={className} aria-label={`Call ${name || ''}`} onClick={(e) => { e.stopPropagation(); setOpen(true) }}>
        <FiPhone />{!compact && <span>{label || 'Call'}</span>}
      </button>
      {open && (
        <Modal title={`Contact ${name || phone}`} onClose={() => setOpen(false)}>
          <p className="muted">{phone}</p>
          <div className="call-options">
            <a className="call-opt" href={`tel:${String(phone).replace(/[^\d+]/g, '')}`} onClick={() => setOpen(false)}>
              <span className="call-ic phone"><FiPhone /></span><span><b>Phone call</b><small className="block muted">Normal call using airtime</small></span>
            </a>
            <a className="call-opt" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>
              <span className="call-ic wa"><FaWhatsapp /></span><span><b>WhatsApp call</b><small className="block muted">Opens their WhatsApp chat - tap the phone icon to call (uses data)</small></span>
            </a>
          </div>
        </Modal>
      )}
    </>
  )
}
