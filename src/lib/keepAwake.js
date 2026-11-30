/*
 * Layar tablet tetap menyala selama kiosk tersambung (punya token).
 *
 * Memakai Screen Wake Lock API (butuh HTTPS). Tombol power tetap bisa
 * mematikan layar. Browser melepas kunci tiap kali halaman tidak terlihat
 * (mis. RawBT terbuka saat mencetak) atau saat penghemat baterai aktif, jadi
 * kunci diminta lagi begitu halaman terlihat, layar disentuh, dan berkala.
 */
import { getKiosk, onKioskChange } from './kiosk.js'

const RETRY_MS = 15_000

let sentinel = null
let requesting = false
let started = false
let status = 'off' // off | on | blocked | unsupported
const listeners = new Set()

function setStatus(next) {
  if (next === status) return
  status = next
  listeners.forEach((fn) => fn(status))
}

const wanted = () => Boolean(getKiosk())
const visible = () => document.visibilityState === 'visible'

async function sync() {
  if (!wanted()) {
    const old = sentinel
    sentinel = null
    setStatus('off')
    await old?.release().catch(() => {})
    return
  }
  if (!('wakeLock' in navigator)) return setStatus('unsupported')
  if (sentinel || requesting || !visible()) return

  requesting = true
  try {
    const lock = await navigator.wakeLock.request('screen')
    // Setup dihapus selagi menunggu → jangan tahan layar.
    if (!wanted()) {
      await lock.release().catch(() => {})
      setStatus('off')
      return
    }
    // Sudah dilepas lagi sebelum sempat dipakai: dicoba ulang oleh pemicu lain.
    if (lock.released) return setStatus('blocked')
    sentinel = lock
    setStatus('on')
    lock.addEventListener('release', () => {
      if (sentinel !== lock) return
      sentinel = null
      setStatus(wanted() ? 'blocked' : 'off')
      sync()
    })
  } catch (err) {
    setStatus(wanted() ? 'blocked' : 'off')
    console.warn('[layar] gagal dijaga tetap menyala:', err?.message || err)
  } finally {
    requesting = false
  }
}

/** Dipanggil sekali saat aplikasi dibuka. */
export function startKeepAwake() {
  if (started) return
  started = true
  onKioskChange(sync)
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('pageshow', sync)
  document.addEventListener('pointerdown', sync, { passive: true })
  setInterval(sync, RETRY_MS)
  sync()
}

export const getAwakeStatus = () => status

/** Pantau status. Mengembalikan fungsi untuk berhenti. */
export function watchAwake(fn) {
  listeners.add(fn)
  fn(status)
  return () => listeners.delete(fn)
}
