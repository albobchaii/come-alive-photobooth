/*
 * Upload & unduh file softfile lewat server kita sendiri:
 *   PUT /api/files/upload/:id/:name  (tablet)
 *   GET /api/files/file/:id/:name    (HP pengunjung)
 * URL bertanda tangan HMAC dari storage.js. Tablet/HP tidak perlu menjangkau
 * supabase.co (diblokir di sebagian jaringan).
 */
import express from 'express'
import { MAX_FILE_BYTES, KNOWN_FILES, getStorage, verifyFileSignature } from '../storage.js'
import { ID_RE } from './sessions.js'

export function filesRouter() {
  const r = express.Router()
  const valid = (op, req) =>
    ID_RE.test(req.params.id) &&
    KNOWN_FILES.includes(req.params.name) &&
    verifyFileSignature(op, req.params.id, req.params.name, req.query.exp, req.query.sig)

  r.put(
    '/files/upload/:id/:name',
    express.raw({ type: ['image/jpeg'], limit: MAX_FILE_BYTES }),
    async (req, res, next) => {
      try {
        if (!valid('upload', req)) return res.status(403).json({ error: 'invalid_signature' })
        if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(415).json({ error: 'jpeg_required' })
        await getStorage().write(req.params.id, req.params.name, req.body)
        res.json({ ok: true })
      } catch (err) {
        next(err)
      }
    },
  )

  r.get('/files/file/:id/:name', async (req, res, next) => {
    try {
      if (!valid('file', req)) return res.status(403).end()
      const buf = await getStorage().read(req.params.id, req.params.name)
      if (!buf) return res.status(404).end()
      if (typeof req.query.download === 'string') res.attachment(req.query.download)
      res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600' }).send(buf)
    } catch (err) {
      next(err)
    }
  })

  return r
}
