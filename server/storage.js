/*
 * Penyimpanan softfile. Satu antarmuka, dua driver:
 *
 *  - supabase : Supabase Storage (production), bucket private.
 *  - local    : folder .data/uploads (development tanpa akun Supabase).
 *
 * Tablet & HP TIDAK pernah menghubungi supabase.co langsung: upload dan unduh
 * lewat server kita sendiri (/api/files/…, URL bertanda tangan HMAC). Beberapa
 * jaringan/ISP memblokir supabase.co, dan saat itu upload diam-diam gagal.
 *
 * Struktur file: sessions/<id>/<nama>  (nama: foto-1.jpg … struk.jpg)
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { config } from './config.js'

// Wajib ada sebelum sesi ditandai siap.
export const SESSION_FILES = ['foto-1.jpg', 'foto-2.jpg', 'struk.jpg']
// Semua nama yang dikenal. foto-3 berasal dari versi 3 foto: sesi lama masih
// harus bisa diunduh & dihapus, dan tablet yang belum di-reload masih mengirimnya.
export const KNOWN_FILES = ['foto-1.jpg', 'foto-2.jpg', 'foto-3.jpg', 'struk.jpg']
export const MAX_FILE_BYTES = 3 * 1024 * 1024
const UPLOAD_TTL_S = 2 * 60 * 60 // URL upload berlaku 2 jam
const DOWNLOAD_TTL_S = 60 * 60

const pathOf = (id, name) => `sessions/${id}/${name}`

/* ------------------------------------------------------------------ */
/* URL bertanda tangan untuk /api/files                                */
/* ------------------------------------------------------------------ */
// Harus sama di semua instance Vercel: diturunkan dari kunci Supabase.
const secret =
  process.env.FILE_URL_SECRET ||
  (config.supabaseKey
    ? createHmac('sha256', config.supabaseKey).update('softfile-file-urls').digest('hex')
    : randomBytes(32).toString('hex'))

function sign(op, id, name, exp) {
  return createHmac('sha256', secret).update(`${op}:${id}:${name}:${exp}`).digest('base64url')
}

export function verifyFileSignature(op, id, name, exp, sig) {
  if (!sig || Number(exp) < Date.now() / 1000) return false
  const a = Buffer.from(sign(op, id, name, exp))
  const b = Buffer.from(String(sig))
  return a.length === b.length && timingSafeEqual(a, b)
}

function fileUrl(op, id, name, ttl) {
  const exp = Math.floor(Date.now() / 1000) + ttl
  return `/api/files/${op}/${id}/${name}?exp=${exp}&sig=${sign(op, id, name, exp)}`
}

function uploadTargets(id, names) {
  const files = {}
  for (const n of names) files[n] = { url: fileUrl('upload', id, n, UPLOAD_TTL_S), method: 'PUT', headers: {} }
  return { files, expiresAt: Date.now() + UPLOAD_TTL_S * 1000 }
}

async function downloadUrls(driver, id, names) {
  const have = new Set(await driver.listNames(id))
  const out = {}
  for (const n of names) if (have.has(n)) out[n] = fileUrl('file', id, n, DOWNLOAD_TTL_S)
  return out
}

/* ------------------------------------------------------------------ */
/* Supabase                                                            */
/* ------------------------------------------------------------------ */
function supabaseDriver() {
  let bucketPromise = null
  const bucket = () =>
    (bucketPromise ??= import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(config.supabaseUrl, config.supabaseKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      }).storage.from(config.bucket),
    ))

  return {
    kind: 'supabase',

    async uploadTargets(id, names) {
      return uploadTargets(id, names)
    },

    async write(id, name, buf) {
      const b = await bucket()
      const { error } = await b.upload(pathOf(id, name), buf, { upsert: true, contentType: 'image/jpeg' })
      if (error) throw new Error(`upload ${name}: ${error.message}`)
    },

    async read(id, name) {
      const b = await bucket()
      const { data, error } = await b.download(pathOf(id, name))
      if (error || !data) return null
      return Buffer.from(await data.arrayBuffer())
    },

    async listNames(id) {
      const b = await bucket()
      const { data, error } = await b.list(`sessions/${id}`, { limit: 20 })
      if (error) throw new Error(`list: ${error.message}`)
      return data.filter((f) => f.id !== null).map((f) => f.name)
    },

    async downloadUrls(id, names) {
      return downloadUrls(this, id, names)
    },

    async removeSession(id) {
      const b = await bucket()
      const { error } = await b.remove(KNOWN_FILES.map((n) => pathOf(id, n)))
      if (error) throw new Error(`remove: ${error.message}`)
    },
  }
}

/* ------------------------------------------------------------------ */
/* Lokal (development)                                                 */
/* ------------------------------------------------------------------ */
export const localFilePath = (id, name) => join(config.localUploadDir, 'sessions', id, name)

export async function writeLocalFile(id, name, buf) {
  await mkdir(join(config.localUploadDir, 'sessions', id), { recursive: true })
  await writeFile(localFilePath(id, name), buf)
}

function localDriver() {
  return {
    kind: 'local',
    async uploadTargets(id, names) {
      return uploadTargets(id, names)
    },
    write: writeLocalFile,
    async read(id, name) {
      try {
        return await readFile(localFilePath(id, name))
      } catch {
        return null
      }
    },
    async listNames(id) {
      try {
        return await readdir(join(config.localUploadDir, 'sessions', id))
      } catch {
        return []
      }
    },
    async downloadUrls(id, names) {
      return downloadUrls(this, id, names)
    },
    async removeSession(id) {
      await rm(join(config.localUploadDir, 'sessions', id), { recursive: true, force: true })
    },
  }
}

let driver = null
export function getStorage() {
  if (!driver) {
    if (config.supabaseUrl && config.supabaseKey) driver = supabaseDriver()
    else if (config.isVercel) throw new Error('SUPABASE_URL / SUPABASE_SECRET_KEY belum diisi')
    else driver = localDriver()
  }
  return driver
}
