import { useEffect, useState } from 'react'
import { renderReceipt } from '../lib/renderReceipt.js'
import { PRINT, SAMPLE_RECEIPT } from '../data/templates.js'

/*
 * Pratinjau template, digambar langsung dengan renderer cetak (pasti sama
 * dengan hasil print, termasuk ukurannya). Foto diganti siluet abu-abu.
 */
const previewCache = new Map()
let placeholder

function placeholderPhoto() {
  if (placeholder) return placeholder
  const c = document.createElement('canvas')
  c.width = 400
  c.height = 300
  const x = c.getContext('2d')
  x.fillStyle = '#e6e6e6'
  x.fillRect(0, 0, 400, 300)
  x.fillStyle = 'rgba(0,0,0,0.13)'
  for (let i = 0; i < 400; i += 12)
    for (let j = 0; j < 300; j += 12) {
      x.beginPath()
      x.arc(i + 6, j + 6, 1.8, 0, Math.PI * 2)
      x.fill()
    }
  x.fillStyle = '#9b9b9b'
  x.beginPath()
  x.arc(200, 150, 42, 0, Math.PI * 2)
  x.fill()
  x.beginPath()
  x.ellipse(200, 300, 88, 92, 0, Math.PI, 0)
  x.fill()
  placeholder = c.toDataURL()
  return placeholder
}

export default function TemplatePreview({ template: t }) {
  const [src, setSrc] = useState(() => previewCache.get(t.id) || null)
  useEffect(() => {
    if (src) return
    let alive = true
    const photos = Array(PRINT.photosPerStrip).fill(placeholderPhoto())
    renderReceipt({ template: t, photos, meta: SAMPLE_RECEIPT })
      .then((c) => {
        const url = c.toDataURL('image/png')
        previewCache.set(t.id, url)
        if (alive) setSrc(url)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [t, src])
  return (
    <div className="tpl">
      <div className="tpl__paper tpl__paper--img">
        {src ? (
          <img src={src} alt="" />
        ) : (
          <div className="tpl__placeholder" style={{ aspectRatio: `${PRINT.widthDots} / ${PRINT.heightDots}` }} />
        )}
      </div>
    </div>
  )
}
