// Slips (receipt, job card, statement) shown like in Devstech: the slip + [WhatsApp] [Print].
// The WhatsApp button sends the slip as a PICTURE (no text message):
//   Phone:  opens the share menu with the picture -> WhatsApp -> customer -> Send
//   Laptop: copies the picture and opens the customer's WhatsApp chat -> Ctrl+V -> Enter
// Browsers only allow this on a secure address: the https link (Render) or http://localhost.
import { useEffect, useState } from 'react'
import { FiPrinter, FiMessageCircle, FiDownload } from 'react-icons/fi'
import { db, useDB } from '../lib/db'
import { waNumber } from '../lib/utils'
import { makeSlip, slipFromData, toBlob, canShareFiles, canCopyImage, downloadBlob, copyImage, printSlip } from '../lib/slips'
import { Button, useToast } from './ui'

export const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)

// Laptop setting (My Account): open the WhatsApp app (default) or WhatsApp Web
const WA_KEY = 'schoolbus_wa_mode'
export const getWaMode = () => localStorage.getItem(WA_KEY) || 'app'
export const setWaMode = (m) => localStorage.setItem(WA_KEY, m)

export function openCustomerChat(phone) {
  const num = waNumber(phone)
  if (getWaMode() === 'web') {
    window.open(num ? `https://web.whatsapp.com/send?phone=${num}` : 'https://web.whatsapp.com/', 'whatsapp_web')
  } else {
    const a = document.createElement('a')
    a.href = num ? `whatsapp://send?phone=${num}` : 'whatsapp://'
    document.body.appendChild(a); a.click(); a.remove()
  }
  window.__lastWhatsApp = num || 'none' // (used by tests)
}

// Makes the slip picture and sends it. Returns a note to show ({type, text}) or null.
export async function prepareSlip(kind, id) {
  const s = await makeSlip(kind, id)
  const blob = await toBlob(s.canvas)
  return { blob, file: new File([blob], s.filename, { type: 'image/png' }), phone: s.phone, filename: s.filename, dataUrl: s.canvas.toDataURL('image/png') }
}
export async function sendPicture(slip) {
  if (!window.isSecureContext) {
    return { type: 'warn', text: `Sending the picture is blocked on this "Not secure" address (${location.host}). Open School Bus Manager with your https link (e.g. https://schoolbus-erp.onrender.com), or on this laptop use http://localhost:5173.` }
  }
  if (isPhone() && canShareFiles()) {
    try { await navigator.share({ files: [slip.file] }) } catch (e) { if (e.name !== 'AbortError') return { type: 'error', text: 'Could not share - try again' } }
    return null
  }
  if (!canCopyImage()) return { type: 'warn', text: 'This browser cannot copy pictures. Use Google Chrome or Microsoft Edge (or the installed School Bus Manager app).' }
  try { await copyImage(slip.blob) } catch { return { type: 'warn', text: 'The browser did not allow copying the picture. Click WhatsApp again.' } }
  openCustomerChat(slip.phone)
  return { type: 'ok', text: slip.phone
    ? `Picture copied. In ${slip.phone}'s WhatsApp chat press Ctrl + V, then Enter.`
    : "Picture copied. Open the customer's chat in WhatsApp, press Ctrl + V, then Enter." }
}

export function Slip({ kind, id, data }) {
  useDB()
  const toast = useToast()
  const [slip, setSlip] = useState(null)
  const [note, setNote] = useState(null) // { type, text }
  const v = db.version()

  useEffect(() => {
    let live = true
    let url
    const timer = setTimeout(async () => {
      try {
        const s = data ? await slipFromData(kind, data) : await makeSlip(kind, id)
        const blob = await toBlob(s.canvas)
        url = URL.createObjectURL(blob)
        const file = new File([blob], s.filename, { type: 'image/png' })
        if (live) setSlip({ url, blob, file, phone: s.phone, filename: s.filename, dataUrl: s.canvas.toDataURL('image/png') })
      } catch (e) {
        console.error(e)
        if (live) setNote({ type: 'error', text: 'Could not create the slip picture' })
      }
    }, 120)
    return () => { live = false; clearTimeout(timer); if (url) setTimeout(() => URL.revokeObjectURL(url), 5000) }
  }, [kind, id, data, data ? 0 : v])

  async function whatsapp() {
    if (!slip) return
    setNote(null)
    setNote(await sendPicture(slip))
  }

  return (
    <div>
      <div className="slip-frame">
        {slip ? <img src={slip.url} alt="Slip" /> : <div className="slip-loading">Preparing slip…</div>}
      </div>
      <div className="row-gap no-print" style={{ marginTop: 12 }}>
        <Button variant="secondary" icon={FiMessageCircle} onClick={whatsapp} disabled={!slip}>WhatsApp</Button>
        <Button variant="secondary" icon={FiPrinter} disabled={!slip} onClick={() => printSlip(slip.dataUrl, db.get('settings', 'main')?.slip_paper || '80mm') || toast('Allow pop-ups to print', 'warn')}>Print</Button>
        <Button variant="ghost" icon={FiDownload} disabled={!slip} onClick={() => downloadBlob(slip.blob, slip.filename)} title="Save the picture on this device">Save</Button>
      </div>
      {note && <p className={note.type === 'ok' ? 'success-banner' : note.type === 'error' ? 'error' : 'notice'} style={{ marginTop: 10 }}>{note.text}</p>}
    </div>
  )
}

export const PaymentReceipt = ({ payment }) => <Slip kind="receipt" id={payment.id} />
export const ParentStatement = ({ parent }) => <Slip kind="statement" id={parent.id} />
