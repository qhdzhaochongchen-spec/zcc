(() => {
  // Inspect only media already rendered in the current visible document.
  if (!document.body || document.readyState === 'loading' || document.visibilityState !== 'visible')
    return { error: 'loading' }
  const visible = el => el.getClientRects().length && (el.checkVisibility
    ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    : getComputedStyle(el).visibility === 'visible')
  for (const input of document.querySelectorAll('input[type=password]'))
    if (visible(input)) return { error: 'login' }

  const items = [], seen = new Set(), excluded = new Set()
  const picture = /\.(?:jpe?g|png|gif|webp|avif|bmp)$/i
  const movie = /\.(?:mp4|webm|mov)$/i
  const unsupported = /\.(?:m3u8?|mpd|m4s|ts|cmfv|cmfa|ism|ismc|flv|svgz?|ico|html?|js|css)(?:$|[/?&#])/i
  let limited = false, full = false, budget = 900000

  function address(raw) {
    if (typeof raw !== 'string' || raw.length > 4096 || !raw.trim() || raw.trimStart().startsWith('#')) return
    try {
      const u = new URL(raw, document.baseURI)
      if (u.protocol !== 'https:' && u.protocol !== 'http:' &&
          !(u.protocol === 'blob:' && u.origin === location.origin && u.origin !== 'null')) return
      u.hash = ''
      if (u.username || u.password || u.href.length > 4096 || unsupported.test(u.pathname + u.search)) return
      return u
    } catch {}
  }

  function add(u, kind, label, width = 0, height = 0, poster) {
    if (!u || !kind || seen.has(u.href)) return
    if (kind === 'image' && movie.test(u.pathname) || kind === 'video' && picture.test(u.pathname)) return
    const cost = u.href.length + (poster?.length || 0)
    if (items.length >= 200 || budget < cost) {
      full = limited = true
      return
    }
    let name = typeof label === 'string' ? label.slice(0, 120) : ''
    if (!name.trim() || /(?:https?:|blob:|data:|[?&#])/i.test(name)) {
      name = u.protocol === 'blob:' ? '' : u.pathname.split('/').pop()
      try { name = decodeURIComponent(name) } catch {}
    }
    name = name.split(/[?#&]/)[0].replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069<>:"/\\|*]/g, ' ')
      .replace(/\s+/g, ' ').trim().slice(0, 64).replace(/[\ud800-\udbff]$/, '')
    if (!name || /^[. ]+$/.test(name)) name = (kind === 'image' ? '图片' : '视频') + (items.length + 1)
    seen.add(u.href)
    budget -= cost
    items.push({ url: u.href, kind, name, width, height, ...(poster ? { poster } : {}) })
  }

  const videos = document.querySelectorAll('video')
  const locked = video => video.mediaKeys || video.srcObject || video.controlsList?.contains('nodownload')
  for (const video of videos) {
    if (locked(video)) continue
    const cover = address(video.getAttribute('poster'))
    const poster = cover ? cover.href : ''
    const label = video.title || video.getAttribute('aria-label')
    const source = address(video.currentSrc || video.getAttribute('src'))
    add(source, 'video', label, video.videoWidth, video.videoHeight, poster)
    for (const child of video.querySelectorAll('source[src]')) {
      const u = address(child.getAttribute('src'))
      if (u && (movie.test(u.pathname) || /^video\/(?:mp4|webm|quicktime)\b/i.test(child.type)))
        add(u, 'video', label, 0, 0, poster)
    }
    add(cover, 'image', label && label + ' 封面')
    if (full) break
  }

  let count = 0
  for (const img of document.images) {
    if (full || ++count > 3000) { limited = true; break }
    const u = address(img.currentSrc || img.getAttribute('src'))
    if (!u) continue
    const w = img.naturalWidth, h = img.naturalHeight
    if (img.complete && (!w || !h) || w && h && (Math.min(w, h) < 8 || Math.max(w, h) < 32) ||
        !visible(img) || img.width <= 1 || img.height <= 1) {
      excluded.add(u.href)
      continue
    }
    add(u, 'image', img.alt || img.title, w, h)
  }

  const byFile = u => picture.test(u.pathname) ? 'image' : movie.test(u.pathname) ? 'video' : ''
  count = 0
  for (const a of document.links) {
    if (full || ++count > 3000) { limited = true; break }
    const u = address(a.getAttribute('href'))
    if (!u) continue
    const kind = byFile(u) || (/^image\/(?:jpeg|png|gif|webp|avif|bmp)$/i.test(a.type) ? 'image' :
      /^video\/(?:mp4|webm|quicktime)$/i.test(a.type) ? 'video' : '')
    if (kind && visible(a)) add(u, kind, a.getAttribute('download') || a.title)
  }

  const walk = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT)
  count = 0
  for (let el = walk.currentNode; el && !full; el = walk.nextNode()) {
    if (++count > 5000) { limited = true; break }
    if (/^(INPUT|TEXTAREA|SELECT|OPTION|SCRIPT|STYLE|IFRAME|OBJECT|EMBED)$/.test(el.tagName)) continue
    const css = getComputedStyle(el).backgroundImage
    if (!css || css === 'none' || css.length > 16384 || !visible(el)) continue
    const box = el.getBoundingClientRect()
    if (Math.min(box.width, box.height) < 8 || Math.max(box.width, box.height) < 32) continue
    for (const match of css.matchAll(/url\("([^"]+)"\)/g)) add(address(match[1]), 'image', el.title)
  }

  const fileOnly = !videos.length
  if (!full) for (const entry of performance.getEntriesByType('resource').slice(-1000)) {
    if (!['fetch', 'xmlhttprequest', 'link'].includes(entry.initiatorType) ||
        entry.responseStatus && entry.responseStatus !== 200 && entry.responseStatus !== 304) continue
    const u = address(entry.name)
    if (!u || excluded.has(u.href)) continue
    const kind = byFile(u)
    if (kind === 'image' || kind === 'video' && fileOnly && entry.responseStatus === 200)
      add(u, kind)
    if (full) break
  }
  return { items, limited }
})()
