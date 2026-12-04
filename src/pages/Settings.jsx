import { useState, useRef } from 'react'
import { FiDownload, FiUpload, FiRefreshCw, FiPlus } from 'react-icons/fi'
import { db, useDB, pull, syncStatus } from '../lib/db'
import { useApp, PageHeader, Card, Field, Button, DataTable, Modal, Badge } from '../components/ui'
import { audit } from '../lib/logic'
import { uploadLogo, useImageSrc } from '../lib/images'
import { downloadFile, todayStr, fmtDateTime, n, nowISO } from '../lib/utils'

export default function Settings() {
  useDB()
  const { user, toast } = useApp()
  const s = db.get('settings', 'main') || { id: 'main' }
  const fileRef = useRef(null)

  function saveBusiness(e) {
    e.preventDefault()
    const fd = Object.fromEntries(new FormData(e.target))
    const patch = { id: 'main', ...fd, due_day: parseInt(fd.due_day || 7, 10), alert_days: parseInt(fd.alert_days || 30, 10), service_km_interval: parseInt(fd.service_km_interval || 10000, 10), default_fare: n(fd.default_fare), zar_rate: n(fd.zar_rate) || 1 }
    if (n(fd.zar_rate) !== n(s.zar_rate)) patch.zar_rate_updated_at = nowISO()
    db.upsert('settings', patch)
    audit(user, 'update', 'settings', 'main', `ZAR rate ${patch.zar_rate}`)
    toast('Settings saved')
  }

  return (
    <div className="page">
      <PageHeader title="Settings" />
      <div className="grid-2">
        <Card title="Business details (shown on receipts)">
          <form onSubmit={saveBusiness}>
            <Field label="Business name"><input name="business_name" defaultValue={s.business_name} /></Field>
            <Field label="Slogan"><input name="slogan" defaultValue={s.slogan} /></Field>
            <div className="grid2">
              <Field label="Phone"><input name="phone" defaultValue={s.phone} /></Field>
              <Field label="WhatsApp number" hint="Shown on receipts and the parent portal"><input name="whatsapp" defaultValue={s.whatsapp} inputMode="tel" /></Field>
            </div>
            <Field label="Email"><input name="email" defaultValue={s.email} /></Field>
            <Field label="Address"><input name="address" defaultValue={s.address} /></Field>
            <Field label="Receipt footer"><input name="receipt_footer" defaultValue={s.receipt_footer} /></Field>
            <Field label="Printer paper for slips">
              <select name="slip_paper" defaultValue={s.slip_paper || '80mm'}>
                <option value="80mm">80 mm receipt printer</option>
                <option value="58mm">58 mm small receipt printer</option>
                <option value="a4">A4 / A5 office printer</option>
              </select>
            </Field>
            <div className="grid2">
              <Field label="Currency symbol"><input name="currency" defaultValue={s.currency || 'M'} /></Field>
              <Field label="Fees due on day" hint="Day of the month monthly fees are due"><input name="due_day" type="number" min="1" max="28" defaultValue={s.due_day ?? 7} /></Field>
              <Field label="Usual bus fare per trip (M)" hint="For students who pay for themselves on the bus"><input name="default_fare" type="number" step="0.5" defaultValue={s.default_fare ?? 15} /></Field>
              <Field label="Warn before documents expire (days)"><input name="alert_days" type="number" defaultValue={s.alert_days ?? 30} /></Field>
              <Field label="Service every (km)" hint="Used to suggest the next service"><input name="service_km_interval" type="number" defaultValue={s.service_km_interval ?? 10000} /></Field>
              <Field label="Exchange rate: 1 ZAR = ? LSL" hint={s.zar_rate_updated_at ? `Last changed ${fmtDateTime(s.zar_rate_updated_at)}` : 'Usually 1.00 (parity) - set it yourself'}>
                <input name="zar_rate" type="number" step="0.0001" defaultValue={s.zar_rate ?? 1} />
              </Field>
            </div>
            <Button type="submit">Save</Button>
          </form>
        </Card>

        <LogoCard />

        <Card title="Data & sync">
          <p><Badge color="green">Server: PostgreSQL</Badge> Every change is saved on this phone first, then uploaded to the School Bus Manager database.</p>
          <p>Last sync: <b>{db.lastSync() ? fmtDateTime(db.lastSync()) : 'never'}</b> · Waiting to upload: <b>{db.pending()}</b>{syncStatus.error && <span className="muted"> · {syncStatus.error}</span>}</p>
          <Button variant="secondary" icon={FiRefreshCw} onClick={() => pull(true)}>Full sync now</Button>
          {db.failed().length > 0 && (
            <div className="notice">
              <b>{db.failed().length} change(s) were refused by the server</b>
              <ul>{db.failed().slice(-5).map((f, i) => <li key={i}>{f.table}: {f.error}</li>)}</ul>
              <Button size="sm" variant="ghost" onClick={() => db.clearFailed()}>Dismiss</Button>
            </div>
          )}
          <hr />
          <div className="row-gap wrap">
            <Button variant="secondary" icon={FiDownload} onClick={() => {
              downloadFile(`schoolbus-backup-${todayStr()}.json`, db.exportAll(), 'application/json')
              audit(user, 'backup', 'data', 'all')
            }}>Download backup</Button>
            <Button variant="secondary" icon={FiUpload} onClick={() => fileRef.current.click()}>Restore backup</Button>
            <input ref={fileRef} type="file" accept="application/json" hidden onChange={async (e) => {
              const file = e.target.files[0]
              if (!file) return
              if (!confirm('Upload the records in this backup to the database? Existing records with the same ID are updated.')) return
              try {
                db.importAll(JSON.parse(await file.text()))
                toast('Backup is being uploaded')
              } catch (err) { toast(err.message, 'error') }
              e.target.value = ''
            }} />
          </div>
          <p className="muted small">The real backup is your PostgreSQL database: in pgAdmin 4 right-click the schoolbus database → Backup… (or Supabase does daily backups).</p>
        </Card>

        <Card title="About">
          <p><b>School Bus Manager</b> v1.0 - business system for School Transport Services</p>
          <p className="muted">Students & parents · Monthly/term/annual fees · Payments & picture receipts · Parent portal · Trips & attendance · Buses & document alerts · Fuel & maintenance · Owner dashboard & reports · Users & roles · Works offline · PostgreSQL</p>
        </Card>
      </div>

    </div>
  )
}

function LogoCard() {
  const { user, toast } = useApp()
  const s = db.get('settings', 'main') || {}
  const src = useImageSrc(s.logo_url || null)
  const [busy, setBusy] = useState(false)
  const ref = useRef(null)
  return (
    <Card title="Logo on receipts & app">
      <div className="logo-preview"><img src={src || '/brand/logo-full.png'} alt="Logo" /></div>
      <p className="muted small">{s.logo_url ? 'Your uploaded logo is used on receipts, job cards and statements.' : 'Using the built-in School Transport Services logo.'} Best: a wide PNG with a white or transparent background.</p>
      <div className="row-gap wrap">
        <Button variant="secondary" disabled={busy} onClick={() => ref.current.click()}>{busy ? 'Uploading…' : 'Upload a different logo'}</Button>
        {s.logo_url && <Button variant="ghost" onClick={() => { db.upsert('settings', { id: 'main', logo_url: null }); audit(user, 'update', 'settings', 'main', 'logo removed') }}>Use built-in logo</Button>}
      </div>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={async (e) => {
        const f = e.target.files[0]
        if (!f) return
        setBusy(true)
        try {
          const url = await uploadLogo(f)
          db.upsert('settings', { id: 'main', logo_url: url })
          audit(user, 'update', 'settings', 'main', 'logo changed')
          toast('Logo saved')
        } catch (err) { toast(err.message, 'error') } finally { setBusy(false); e.target.value = '' }
      }} />
    </Card>
  )
}
