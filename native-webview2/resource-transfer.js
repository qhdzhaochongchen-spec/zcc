// Evaluated in an isolated world in the selected top-level document.
// Thumbnails only use decoded elements or already-loaded image bytes.
({ url, kind, preview, cached, limit }) => {
  const clean = value => (value || '').split('#')[0]
  const matches = player => clean(player.currentSrc) === url || clean(player.src) === url ||
    Array.from(player.querySelectorAll('source')).some(s => clean(s.src) === url)
  const allowed = () => document.visibilityState === 'visible' &&
    !Array.from(document.querySelectorAll('input[type=password]')).some(i => i.getClientRects().length &&
      (!i.checkVisibility || i.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))) &&
    !Array.from(document.querySelectorAll('video')).some(v =>
      (v.mediaKeys || v.srcObject || v.controlsList.contains('nodownload')) && (matches(v) || clean(v.poster) === url))
  if (preview) return (async () => {
    if (!allowed()) return ''
    let bitmap
    try {
      let source
      if (cached) {
        const bin = atob(cached)
        const a = new Uint8Array(bin.length)
        for (let i = 0; i < a.length; i++) a[i] = bin.charCodeAt(i)
        bitmap = await createImageBitmap(new Blob([a]))
        source = bitmap
      } else {
        source = kind === 'image'
          ? Array.from(document.images).find(img => img.complete && clean(img.currentSrc || img.src) === url)
          : Array.from(document.querySelectorAll('video')).find(v => matches(v) && v.readyState >= 2)
      }
      if (!source) return ''
      const w = source.naturalWidth || source.videoWidth || source.width
      const h = source.naturalHeight || source.videoHeight || source.height
      if (!w || !h) return ''
      const scale = Math.min(1, 420 / w, 380 / h)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(w * scale))
      canvas.height = Math.max(1, Math.round(h * scale))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL('image/jpeg', 0.84)
    } catch { return '' }
    finally { bitmap?.close() }
  })()

  const controller = new AbortController()
  async function* read() {
    try {
      if (!allowed()) return { error: 'restricted' }
      const response = await fetch(url, {
        signal: controller.signal, mode: 'cors', credentials: 'same-origin', redirect: 'error',
        referrerPolicy: 'no-referrer'
      })
      if (response.status !== 200 || !response.body) return { error: 'network' }
      const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
      if (mime && mime !== 'application/octet-stream' && !mime.startsWith(kind + '/'))
        return { error: 'format' }
      const expected = response.headers.get('content-encoding') ? 0 : +response.headers.get('content-length')
      if (expected > limit) return { error: 'size' }
      const reader = response.body.getReader()
      const buf = new Uint8Array(256 * 1024)
      let used = 0, size = 0
      const packet = data => new Promise((resolve, reject) => {
        const file = new FileReader()
        file.onload = () => resolve({ chunk: file.result.split(',')[1], expected })
        file.onerror = reject
        file.readAsDataURL(new Blob([data]))
      })
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.length
        if (size > limit) return { error: 'size' }
        for (let offset = 0; offset < value.length;) {
          const n = Math.min(buf.length - used, value.length - offset)
          buf.set(value.subarray(offset, offset + n), used)
          offset += n
          used += n
          if (used === buf.length) {
            yield await packet(buf)
            used = 0
          }
        }
      }
      if (used) yield await packet(buf.subarray(0, used))
      if (!allowed()) return { error: 'restricted' }
      return size && (!expected || expected === size) ? { size } : { error: 'short' }
    } catch { return { error: 'network' } }
    finally { controller.abort() }
  }
  const iter = read()
  return { next: async () => (await iter.next()).value, stop: () => controller.abort() }
}
