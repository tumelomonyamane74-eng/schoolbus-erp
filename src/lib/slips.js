// Picture slips (receipts, repair job cards, customer statements)
// ---------------------------------------------------------------
// Every slip is DRAWN as a picture (PNG) with the business logo.
// The SAME picture is used for WhatsApp, download and printing,
// so what the customer receives on WhatsApp looks exactly like the
// printed slip.
// ---------------------------------------------------------------
import { db } from './db'
import { fmtDateTime, fmtDate, n, round2 } from './utils'
import { methodLabel, parentAccount, studentAccount, openCharges, chargePaid, chargeDue } from './logic'
import { resolveImage } from './images'

const FONT = "'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
const C = {
  navy: '#1E293B', blue: '#2563EB', cyan: '#F5B700', text: '#1B2433', muted: '#5B6676', line: '#D5DEE6',
  green: '#127A47', greenBg: '#E7F6EE', red: '#B3261E', redBg: '#FDECEA', amber: '#9A5B00', amberBg: '#FFF4DE', soft: '#F3F6FC',
}
const WIDTH = 440 // logical width of the slip (about 80 mm receipt paper)
const SCALE = 2.2 // picture is drawn at 2.2x for sharp text on phones and printers
const PAD = 22

function loadImg(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null)
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

// ------------------------------------------------------------------ renderer
// A slip is a list of blocks. The renderer runs twice: once to measure the
// height, once to draw on a canvas of exactly the right size.
function render(blocks, assets) {
  const measure = document.createElement('canvas').getContext('2d')
  const h = layout(measure, blocks, assets, false)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(WIDTH * SCALE)
  canvas.height = Math.round(h * SCALE)
  const ctx = canvas.getContext('2d')
  ctx.scale(SCALE, SCALE)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, WIDTH, h)
  layout(ctx, blocks, assets, true)
  return canvas
}

function setFont(ctx, size, weight = 400, italic = false) {
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${FONT}`
}

function wrapLines(ctx, text, maxW) {
  const out = []
  for (const para of String(text ?? '').split('\n')) {
    const words = para.split(/\s+/).filter(Boolean)
    if (!words.length) { out.push(''); continue }
    let line = ''
    for (const w of words) {
      const test = line ? `${line} ${w}` : w
      if (ctx.measureText(test).width <= maxW || !line) line = test
      else { out.push(line); line = w }
      // very long single words (IMEI, links): hard-break
      while (ctx.measureText(line).width > maxW && line.length > 1) {
        let cut = line.length - 1
        while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > maxW) cut--
        out.push(line.slice(0, cut)); line = line.slice(cut)
      }
    }
    out.push(line)
  }
  return out
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function layout(ctx, blocks, assets, draw) {
  let y = 0
  const inner = WIDTH - PAD * 2
  ctx.textBaseline = 'top'

  for (const b of blocks) {
    switch (b.t) {
      case 'band': { // coloured strip at the very top
        if (draw) {
          const g = ctx.createLinearGradient(0, 0, WIDTH, 0)
          g.addColorStop(0, C.navy); g.addColorStop(0.6, C.blue); g.addColorStop(1, C.cyan)
          ctx.fillStyle = g
          ctx.fillRect(0, y, WIDTH, 8)
        }
        y += 8
        break
      }
      case 'logo': {
        const img = assets.logo
        y += 14
        if (img) {
          const maxW = inner * 0.86, maxH = 120
          const s = Math.min(maxW / img.width, maxH / img.height)
          const w = img.width * s, h = img.height * s
          if (draw) ctx.drawImage(img, (WIDTH - w) / 2, y, w, h)
          y += h + 6
        }
        break
      }
      case 'center': {
        setFont(ctx, b.size || 12, b.weight || 400, b.italic)
        for (const line of wrapLines(ctx, b.text, inner)) {
          if (draw) { ctx.fillStyle = b.color || C.text; ctx.textAlign = 'center'; ctx.fillText(line, WIDTH / 2, y) }
          y += (b.size || 12) * 1.35
        }
        ctx.textAlign = 'left'
        break
      }
      case 'title': { // dark bar with white title + document number
        y += 10
        const h = b.sub ? 50 : 34
        if (draw) {
          ctx.fillStyle = C.navy
          roundRect(ctx, PAD, y, inner, h, 8); ctx.fill()
          ctx.fillStyle = '#fff'; ctx.textAlign = 'center'
          setFont(ctx, 14, 800); ctx.fillText(b.text, WIDTH / 2, y + 9)
          if (b.sub) { setFont(ctx, 15, 700); ctx.fillStyle = '#FCD34D'; ctx.fillText(b.sub, WIDTH / 2, y + 28) }
          ctx.textAlign = 'left'
        }
        y += h + 10
        break
      }
      case 'kv': { // label on the left, value wrapped on the right
        const labelW = 118
        setFont(ctx, 12, 400)
        const lines = wrapLines(ctx, b.v ?? '', inner - labelW)
        if (draw) {
          setFont(ctx, 12, 400); ctx.fillStyle = C.muted; ctx.fillText(b.k, PAD, y)
          setFont(ctx, 12, b.bold ? 700 : 600); ctx.fillStyle = C.text
          lines.forEach((l, i) => ctx.fillText(l, PAD + labelW, y + i * 16))
        }
        y += Math.max(1, lines.length) * 16 + 3
        break
      }
      case 'hr': {
        y += 6
        if (draw) {
          ctx.strokeStyle = C.line; ctx.lineWidth = 1
          ctx.setLineDash(b.solid ? [] : [4, 3])
          ctx.beginPath(); ctx.moveTo(PAD, y + 0.5); ctx.lineTo(WIDTH - PAD, y + 0.5); ctx.stroke()
          ctx.setLineDash([])
        }
        y += 8
        break
      }
      case 'head': { // small section heading
        y += 4
        setFont(ctx, 11, 800)
        if (draw) { ctx.fillStyle = C.blue; ctx.fillText(b.text.toUpperCase(), PAD, y) }
        y += 18
        break
      }
      case 'item': { // product line: name, then qty x price ...... amount
        setFont(ctx, 12.5, 600)
        const lines = wrapLines(ctx, b.name, inner - 90)
        if (draw) {
          ctx.fillStyle = C.text
          lines.forEach((l, i) => ctx.fillText(l, PAD, y + i * 16))
          ctx.textAlign = 'right'; setFont(ctx, 12.5, 700); ctx.fillText(b.amount, WIDTH - PAD, y); ctx.textAlign = 'left'
        }
        y += lines.length * 16
        if (b.detail) {
          setFont(ctx, 11, 400)
          if (draw) { ctx.fillStyle = C.muted; ctx.fillText(b.detail, PAD, y) }
          y += 15
        }
        y += 5
        break
      }
      case 'sum': { // totals line
        const size = b.big ? 17 : 12.5
        setFont(ctx, size, b.big ? 800 : b.bold ? 700 : 400)
        if (b.big) {
          y += 4
          if (draw) { ctx.fillStyle = C.soft; roundRect(ctx, PAD - 6, y - 6, inner + 12, size + 14, 6); ctx.fill() }
        }
        if (draw) {
          ctx.fillStyle = b.color || (b.big ? C.navy : C.text)
          ctx.fillText(b.k, PAD, y)
          ctx.textAlign = 'right'; ctx.fillText(b.v, WIDTH - PAD, y); ctx.textAlign = 'left'
        }
        y += size * 1.4 + (b.big ? 8 : 2)
        break
      }
      case 'stamp': { // PAID / BALANCE DUE / REFUNDED / status
        y += 8
        const colors = { green: [C.green, C.greenBg], red: [C.red, C.redBg], amber: [C.amber, C.amberBg], blue: [C.blue, '#E8F0FE'] }[b.color || 'green']
        setFont(ctx, 15, 800)
        const w = Math.min(inner, ctx.measureText(b.text).width + 40)
        if (draw) {
          ctx.fillStyle = colors[1]; roundRect(ctx, (WIDTH - w) / 2, y, w, 32, 16); ctx.fill()
          ctx.strokeStyle = colors[0]; ctx.lineWidth = 2; roundRect(ctx, (WIDTH - w) / 2, y, w, 32, 16); ctx.stroke()
          ctx.fillStyle = colors[0]; ctx.textAlign = 'center'; ctx.fillText(b.text, WIDTH / 2, y + 8); ctx.textAlign = 'left'
        }
        y += 42
        break
      }
      case 'para': {
        setFont(ctx, b.size || 10.5, b.weight || 400, b.italic)
        for (const line of wrapLines(ctx, b.text, inner)) {
          if (draw) { ctx.fillStyle = b.color || C.muted; ctx.textAlign = b.align || 'left'; ctx.fillText(line, b.align === 'center' ? WIDTH / 2 : PAD, y) }
          y += (b.size || 10.5) * 1.45
        }
        ctx.textAlign = 'left'
        break
      }
      case 'sign': { // signature lines for printed job cards
        y += 26
        if (draw) {
          ctx.strokeStyle = C.text; ctx.lineWidth = 0.8
          const half = (inner - 20) / 2
          ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(PAD + half, y); ctx.moveTo(PAD + half + 20, y); ctx.lineTo(WIDTH - PAD, y); ctx.stroke()
          setFont(ctx, 10, 400); ctx.fillStyle = C.muted
          ctx.fillText('Customer signature', PAD, y + 4); ctx.fillText('Received by', PAD + half + 20, y + 4)
        }
        y += 20
        break
      }
      case 'gap': y += b.h || 8; break
      default: break
    }
  }
  return y + 18
}

// ------------------------------------------------------------------ shared parts
function header(blocks, biz) {
  blocks.push({ t: 'band' }, { t: 'logo' })
  blocks.push({ t: 'center', text: biz.business_name || 'School Transport Services', size: 17, weight: 800, color: C.navy })
  if (biz.slogan) blocks.push({ t: 'center', text: biz.slogan, size: 11, italic: true, color: C.muted })
  const contact = [biz.phone && `Tel ${biz.phone}`, biz.whatsapp && `WhatsApp ${biz.whatsapp}`].filter(Boolean).join('  ·  ')
  if (contact) blocks.push({ t: 'center', text: contact, size: 11, color: C.text })
  if (biz.address) blocks.push({ t: 'center', text: biz.address, size: 11, color: C.muted })
  if (biz.email) blocks.push({ t: 'center', text: biz.email, size: 11, color: C.muted })
}
function footer(blocks, biz, text) {
  blocks.push({ t: 'hr' })
  if (text) blocks.push({ t: 'para', text, size: 11.5, weight: 600, color: C.navy, align: 'center' })
  blocks.push({ t: 'gap', h: 4 }, { t: 'para', text: `${biz.business_name || ''}${biz.slogan ? ` · ${biz.slogan}` : ''}`, size: 9.5, color: C.muted, align: 'center', italic: true })
  blocks.push({ t: 'para', text: `Printed ${fmtDateTime(new Date().toISOString())} · School Bus Manager`, size: 9, color: '#9AA4B2', align: 'center' })
}
const M = (biz, v) => `${biz.currency || 'M'} ${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

async function assets(biz) {
  const src = biz.logo_url ? await resolveImage(biz.logo_url) : '/brand/logo-mark.png'
  return { logo: (await loadImg(src)) || (await loadImg('/brand/logo-mark.png')) }
}

// ------------------------------------------------------------------ slip data (from the phone's copy)
export function receiptData(paymentId) {
  const p = db.get('payments', paymentId)
  const parent = db.get('parents', p.parent_id)
  const lines = db.all('allocations').filter((a) => a.payment_id === p.id).map((a) => {
    const c = db.get('charges', a.charge_id)
    return { label: `${db.get('students', a.student_id)?.name || 'Student'} - ${c?.period_label || ''}`, amount: n(a.amount) }
  })
  const student = db.get('students', p.student_id)
  const self = p.payer === 'student'
  const acc = self || !p.parent_id ? studentAccount(p.student_id) : parentAccount(p.parent_id)
  const who = self ? { name: `${student?.name || 'Student'} (paid for self)`, phone: student?.phone || parent?.phone } : { name: parent?.name, phone: parent?.phone }
  return {
    business: db.get('settings', 'main') || {}, receipt_no: p.receipt_no, date: p.date, created_at: p.created_at, status: p.status, void_reason: p.void_reason,
    parent: who, self, parent_phone: parent?.phone, on_bus: p.session ? `${p.session === 'morning' ? 'Morning' : 'Afternoon'} trip, paid on the bus` : '',
    method: methodLabel(p.method, p.method_other, p.provider), reference: p.reference,
    currency: p.currency, original_amount: p.original_amount, exchange_rate: p.exchange_rate, amount: n(p.amount), lines,
    credit: round2(n(p.amount) - lines.reduce((x, l) => x + l.amount, 0)), owed_after: acc.owed, credit_total: acc.credit,
    received_by: db.get('profiles', p.created_by)?.name, notes: p.notes,
  }
}

export function statementData(parentId) {
  const parent = db.get('parents', parentId)
  const kids = db.all('students').filter((s) => s.parent_id === parentId)
  const open = openCharges((c) => c.parent_id === parentId).map((c) => ({
    label: `${db.get('students', c.student_id)?.name || ''} - ${c.period_label}`, due_date: c.due_date, amount: n(c.amount), paid: chargePaid(c), due: chargeDue(c),
  }))
  const recent = db.all('payments').filter((p) => p.parent_id === parentId && p.status !== 'void').sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5)
    .map((p) => ({ receipt_no: p.receipt_no, date: p.date, amount: n(p.amount), method: methodLabel(p.method, p.method_other, p.provider) }))
  return {
    business: db.get('settings', 'main') || {}, parent: { name: parent?.name, phone: parent?.phone },
    students: kids.map((s) => ({ name: s.name, school: db.get('schools', s.school_id)?.name, route: db.get('routes', s.route_id)?.name, ...studentAccount(s.id) })),
    open, recent, totals: parentAccount(parentId),
  }
}

// ------------------------------------------------------------------ the two slips
export function receiptBlocks(d) {
  const biz = d.business
  const b = []
  header(b, biz)
  b.push({ t: 'title', text: 'PAYMENT RECEIPT', sub: d.receipt_no })
  b.push({ t: 'kv', k: 'Date', v: fmtDate(d.date) })
  b.push({ t: 'kv', k: 'Received from', v: d.parent.name, bold: true })
  if (d.parent.phone) b.push({ t: 'kv', k: 'Phone', v: d.parent.phone })
  b.push({ t: 'kv', k: 'Paid by', v: d.method })
  if (d.on_bus) b.push({ t: 'kv', k: 'Where', v: d.on_bus })
  if (d.reference) b.push({ t: 'kv', k: 'Reference', v: d.reference })
  if (d.currency === 'ZAR') b.push({ t: 'kv', k: 'Currency', v: `R ${n(d.original_amount).toFixed(2)} @ ${d.exchange_rate}` })
  if (d.received_by) b.push({ t: 'kv', k: 'Received by', v: d.received_by })
  b.push({ t: 'hr', solid: true }, { t: 'head', text: 'Payment for' })
  for (const l of d.lines) b.push({ t: 'item', name: l.label, amount: M(biz, l.amount) })
  if (d.credit > 0.004) b.push({ t: 'item', name: 'Paid in advance (credit)', amount: M(biz, d.credit) })
  if (!d.lines.length && !(d.credit > 0)) b.push({ t: 'para', text: 'General payment', size: 11 })
  b.push({ t: 'hr' })
  b.push({ t: 'sum', k: 'AMOUNT PAID', v: M(biz, d.amount), big: true })
  if (d.status === 'void') b.push({ t: 'stamp', text: 'CANCELLED', color: 'red' })
  else if (d.owed_after > 0.004) {
    b.push({ t: 'sum', k: d.self ? 'Balance still owing' : 'Balance still owing (all children)', v: M(biz, d.owed_after), bold: true, color: C.red })
    b.push({ t: 'stamp', text: `BALANCE ${M(biz, d.owed_after)}`, color: 'amber' })
  } else {
    if (d.credit_total > 0.004) b.push({ t: 'sum', k: 'Credit for next fees', v: M(biz, d.credit_total), bold: true, color: C.green })
    b.push({ t: 'stamp', text: 'ACCOUNT UP TO DATE', color: 'green' })
  }
  if (d.notes) b.push({ t: 'para', text: d.notes, size: 10.5 })
  footer(b, biz, biz.receipt_footer || 'Thank you for your payment!')
  return b
}

export function statementBlocks(d) {
  const biz = d.business
  const b = []
  header(b, biz)
  b.push({ t: 'title', text: 'FEES STATEMENT', sub: fmtDate(new Date().toISOString()) })
  b.push({ t: 'kv', k: 'Parent', v: d.parent.name, bold: true })
  if (d.parent.phone) b.push({ t: 'kv', k: 'Phone', v: d.parent.phone })
  b.push({ t: 'hr', solid: true }, { t: 'head', text: 'Children' })
  for (const s of d.students) b.push({ t: 'item', name: s.name, detail: [s.school, s.route].filter(Boolean).join(' · '), amount: s.owed > 0 ? `owes ${M(biz, s.owed)}` : 'paid up' })
  b.push({ t: 'head', text: 'Unpaid fees' })
  if (!d.open.length) b.push({ t: 'para', text: 'Nothing owed - thank you!', size: 12, color: C.green, align: 'center' })
  for (const o of d.open) b.push({ t: 'item', name: o.label, detail: `Due ${fmtDate(o.due_date)} · fee ${M(biz, o.amount)}${o.paid ? ` · paid ${M(biz, o.paid)}` : ''}`, amount: M(biz, o.due) })
  if (d.recent.length) {
    b.push({ t: 'head', text: 'Recent payments' })
    for (const r of d.recent) b.push({ t: 'item', name: `${fmtDate(r.date)} · ${r.method}`, detail: r.receipt_no, amount: M(biz, r.amount) })
  }
  b.push({ t: 'hr' })
  b.push({ t: 'sum', k: 'TOTAL OWED', v: M(biz, d.totals.owed), big: true, color: d.totals.owed > 0 ? C.red : C.green })
  if (d.totals.credit > 0.004) b.push({ t: 'sum', k: 'Credit (paid in advance)', v: M(biz, d.totals.credit), color: C.green, bold: true })
  b.push({ t: 'stamp', text: d.totals.owed > 0 ? 'PLEASE PAY THE BALANCE' : 'ALL PAID - THANK YOU', color: d.totals.owed > 0 ? 'amber' : 'green' })
  footer(b, biz, 'Pay by cash, Mobile Money or bank transfer. Please use your child\'s name as reference.')
  return b
}

// ------------------------------------------------------------------ public helpers
export async function slipFromData(kind, data) {
  const a = await assets(data.business || {})
  if (kind === 'receipt') return { canvas: render(receiptBlocks(data), a), filename: `Receipt-${data.receipt_no}.png`, phone: data.parent.phone }
  return { canvas: render(statementBlocks(data), a), filename: `Statement-${(data.parent.name || 'parent').replace(/\W+/g, '_')}.png`, phone: data.parent.phone }
}
export async function makeSlip(kind, id) {
  return slipFromData(kind, kind === 'receipt' ? receiptData(id) : statementData(id))
}

export const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
export function canShareFiles() {
  try {
    const f = new File([new Blob(['x'], { type: 'image/png' })], 'x.png', { type: 'image/png' })
    return !!(navigator.canShare && navigator.canShare({ files: [f] }))
  } catch { return false }
}
export const canCopyImage = () => typeof window !== 'undefined' && 'ClipboardItem' in window && !!navigator.clipboard?.write

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export async function copyImage(blob) {
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
}

// Print the same picture. paper: '80mm' (receipt printer) or 'a5' / 'a4'
export function printSlip(dataUrl, paper = '80mm') {
  const width = paper === '80mm' ? '72mm' : paper === '58mm' ? '50mm' : '120mm'
  const w = window.open('', '_blank', 'width=480,height=720')
  if (!w) return false
  w.document.write(`<!doctype html><html><head><title>Print</title><style>
    @page { margin: ${paper === '80mm' || paper === '58mm' ? '2mm' : '12mm'}; }
    body { margin: 0; display: flex; justify-content: center; }
    img { width: ${width}; height: auto; }
  </style></head><body><img src="${dataUrl}" onload="setTimeout(function(){window.print();window.close()},200)"></body></html>`)
  w.document.close()
  return true
}
