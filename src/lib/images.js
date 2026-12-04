// Product pictures
// ---------------------------------------------------------------
// 1. Every picture is resized (max 600px) and compressed to WebP on the
//    device before saving, so it loads fast and uses little data.
// 2. A copy is kept on the phone (IndexedDB) so the POS shows it offline.
// 3. The file is uploaded to the School Bus Manager server and stored in PostgreSQL
//    (table image_files). The product keeps its link: /api/images/<id>.
//    If you are offline it is uploaded automatically when internet returns.
// ---------------------------------------------------------------
import { useEffect, useState } from 'react'
import { db, api } from './db'
import { uid } from './utils'

export const ACCEPTED = 'image/jpeg,image/png,image/webp'
const API_BASE = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '')

// ---------- IndexedDB (picture files on this device)
let dbp = null
function idb() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open('schoolbus_images', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('images')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return dbp
}
async function idbDo(mode, fn) {
  const d = await idb()
  return new Promise((resolve, reject) => {
    const tx = d.transaction('images', mode)
    const req = fn(tx.objectStore('images'))
    tx.oncomplete = () => resolve(req?.result)
    tx.onerror = () => reject(tx.error)
  })
}
const idbPut = (id, blob) => idbDo('readwrite', (s) => s.put(blob, id))
const idbGet = (id) => idbDo('readonly', (s) => s.get(id))
const idbDel = (id) => idbDo('readwrite', (s) => s.delete(id))
const idbKeys = () => idbDo('readonly', (s) => s.getAllKeys())

// ---------- compression
export async function compressImage(file, max = 600, quality = 0.78) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use a JPG, PNG or WebP picture')
  const bmp = await loadBitmap(file)
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const w = Math.round(bmp.width * scale)
  const h = Math.round(bmp.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bmp, 0, 0, w, h)
  let blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', quality))
  if (!blob || blob.type !== 'image/webp') blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality))
  return blob
}
function loadBitmap(file) {
  if (window.createImageBitmap) return createImageBitmap(file)
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not read this picture'))
    img.src = URL.createObjectURL(file)
  })
}

// ---------- display: turn "idb:<id>" into something <img> can show
const urlCache = new Map()
export async function resolveImage(url) {
  if (!url) return null
  if (!url.startsWith('idb:')) {
    // Prefer the copy on this phone (works offline), else load from the server
    const id = url.split('/').pop()
    if (urlCache.has(url)) return urlCache.get(url)
    const local = await idbGet(id).catch(() => null)
    const outUrl = local ? URL.createObjectURL(local) : url.startsWith('/api/') ? API_BASE + url : url
    urlCache.set(url, outUrl)
    return outUrl
  }
  if (urlCache.has(url)) return urlCache.get(url)
  const blob = await idbGet(url.slice(4)).catch(() => null)
  const out = blob ? URL.createObjectURL(blob) : null
  urlCache.set(url, out)
  return out
}
export function useImageSrc(url) {
  const [src, setSrc] = useState(() => urlCache.get(url) || null)
  useEffect(() => {
    let live = true
    resolveImage(url).then((s) => live && setSrc(s))
    return () => { live = false }
  }, [url])
  return src
}

export const productImages = (productId) =>
  db.all('product_images').filter((i) => i.product_id === productId).sort((a, b) => (b.is_primary ? 1 : 0) - (a.is_primary ? 1 : 0) || a.display_order - b.display_order)

function syncPrimary(productId) {
  const imgs = productImages(productId)
  const main = imgs.find((i) => i.is_primary) || imgs[0]
  db.upsert('products', { id: productId, image_url: main?.image_url || null, image_path: main?.image_path || null, image_alt_text: main?.alt_text || null })
}

const toBase64 = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(String(f.result).split(',')[1]); f.readAsDataURL(blob) })

async function upload(id, blob) {
  const { url } = await api('/api/images', { method: 'POST', body: { id, mime: blob.type, data: await toBase64(blob) } })
  return { url, path: `db:${id}` }
}

export async function addProductImage(productId, file, { primary = false, alt = '' } = {}) {
  const blob = await compressImage(file)
  const id = uid()
  const existing = productImages(productId)
  let image_url = `idb:${id}`
  let image_path = 'pending-upload'
  await idbPut(id, blob) // always keep a copy on the phone (offline POS)
  if (navigator.onLine) {
    try {
      const up = await upload(id, blob)
      image_url = up.url
      image_path = up.path
    } catch (e) {
      console.warn('Image upload failed, will retry', e)
    }
  }
  db.batch(() => {
    const isPrimary = primary || existing.length === 0
    if (isPrimary) for (const i of existing) if (i.is_primary) db.upsert('product_images', { id: i.id, is_primary: false })
    db.upsert('product_images', {
      id, product_id: productId, image_url, image_path, alt_text: alt || db.get('products', productId)?.name || '',
      is_primary: isPrimary, display_order: existing.length,
    })
    syncPrimary(productId)
  })
}

export function setPrimaryImage(img) {
  db.batch(() => {
    for (const i of productImages(img.product_id)) db.upsert('product_images', { id: i.id, is_primary: i.id === img.id })
    syncPrimary(img.product_id)
  })
}

export async function removeProductImage(img) {
  db.batch(() => {
    db.remove('product_images', img.id)
    const rest = productImages(img.product_id)
    if (img.is_primary && rest[0]) db.upsert('product_images', { id: rest[0].id, is_primary: true })
    syncPrimary(img.product_id)
  })
  await idbDel(img.id).catch(() => {})
}

// Upload pictures that were added while offline.
let uploading = false
export async function uploadPendingImages() {
  if (uploading || !navigator.onLine) return
  uploading = true
  try {
    for (const img of db.all('product_images').filter((i) => i.image_path === 'pending-upload')) {
      const blob = await idbGet(img.id).catch(() => null)
      if (!blob) continue
      try {
        const up = await upload(img.id, blob)
        db.upsert('product_images', { id: img.id, image_url: up.url, image_path: up.path })
        syncPrimary(img.product_id)
      } catch { break }
    }
  } finally {
    uploading = false
  }
}


// Business logo for slips and the app (needs internet: it is stored on the server)
export async function uploadLogo(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use a JPG, PNG or WebP picture')
  const blob = await compressImage(file, 900, 0.9)
  const id = uid()
  await idbPut(id, blob)
  const { url } = await upload(id, blob)
  return url
}

// Receipts / documents for fuel, maintenance and expenses (photo or PDF). Needs internet.
export async function uploadDocument(file) {
  const id = uid()
  let blob = file
  if (/^image\/(jpeg|png|webp)$/.test(file.type)) blob = await compressImage(file, 1400, 0.82)
  else if (file.type !== 'application/pdf') throw new Error('Use a photo (JPG/PNG) or a PDF')
  if (blob.size > 5 * 1024 * 1024) throw new Error('File is larger than 5 MB')
  const { url } = await upload(id, blob)
  return url
}
