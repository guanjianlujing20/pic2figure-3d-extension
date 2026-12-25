const WORKSPACE_PATH = 'app.html'
const SITE_ORIGIN = 'https://pic2figure.com'
const IMAGE_TO_3D_BASE = `${SITE_ORIGIN}/?utm_source=chrome_ext&utm_medium=context_menu`
const MODEL_HANDOFF_KEY = 'pending_model_handoff'
const IMAGE_HANDOFF_KEY = 'pending_image_handoff'
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const HANDOFF_TTL_MS = 5 * 60 * 1000
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])

function isTrustedSender(sender) {
  const url = sender?.url || sender?.origin || ''
  try {
    const parsed = new URL(url)
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'pic2figure.com' || parsed.hostname === 'www.pic2figure.com')
    )
  } catch {
    return false
  }
}

function isAllowedModelUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl || rawUrl.length > 4096) return false
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:') return false
    if (parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) return false
    if (parsed.hostname === 'pic2figure.com' || parsed.hostname === 'www.pic2figure.com') return true
    if (parsed.hostname.endsWith('.supabase.co') && parsed.pathname.startsWith('/storage/v1/object/')) {
      return true
    }
    return false
  } catch {
    return false
  }
}

function sanitizeFilename(raw, fallback) {
  const base = String(raw || '').split('/').pop()?.split('?')[0]?.trim() || ''
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 96)
  return cleaned || fallback
}

function inferImageFilename(srcUrl, mime) {
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg'
  try {
    const parsed = new URL(srcUrl)
    const leaf = parsed.pathname.split('/').pop() || ''
    if (/\.(png|jpe?g|webp)$/i.test(leaf)) {
      return sanitizeFilename(leaf, `reference.${ext}`)
    }
  } catch {
    // Ignore invalid or data URLs
  }
  return `web-reference.${ext}`
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

async function tryFetchImageDataUrl(srcUrl) {
  if (typeof srcUrl !== 'string' || !srcUrl) return null
  if (/^data:image\/(png|jpeg|webp);base64,/i.test(srcUrl)) {
    if (srcUrl.length <= Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 128) {
      const mimeMatch = srcUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,/i)
      return { dataUrl: srcUrl, mime: (mimeMatch?.[1] || 'image/png').toLowerCase() }
    }
    return null
  }
  if (!/^https?:\/\//i.test(srcUrl)) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4500)
  try {
    const resp = await fetch(srcUrl, { signal: controller.signal, credentials: 'omit' })
    if (!resp.ok) return null
    const rawType = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    const mime = rawType === 'image/jpg' ? 'image/jpeg' : rawType
    if (!ALLOWED_IMAGE_TYPES.has(mime)) return null
    const buf = await resp.arrayBuffer()
    if (!buf.byteLength || buf.byteLength > MAX_IMAGE_BYTES) return null
    return {
      dataUrl: `data:${mime};base64,${arrayBufferToBase64(buf)}`,
      mime,
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function openWorkspace(query = '') {
  const url = chrome.runtime.getURL(`${WORKSPACE_PATH}${query}`)
  chrome.tabs.create({ url })
}

chrome.action.onClicked.addListener(() => {
  openWorkspace()
})

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'pic2figure-open-viewer',
      title: 'Open 3D Model Viewer & Converter (Local)',
      contexts: ['page', 'action'],
    })
    chrome.contextMenus.create({
      id: 'pic2figure-image-to-3d',
      title: 'Turn image into 3D model on Pic2Figure',
      contexts: ['image'],
    })
  })
})

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId === 'pic2figure-open-viewer') {
    openWorkspace()
    return
  }
  if (info.menuItemId === 'pic2figure-image-to-3d') {
    const srcUrl = typeof info.srcUrl === 'string' ? info.srcUrl : ''
    if (!srcUrl) {
      chrome.tabs.create({ url: IMAGE_TO_3D_BASE })
      return
    }
    const handoffId = crypto.randomUUID()
    const fetched = await tryFetchImageDataUrl(srcUrl)
    const filename = inferImageFilename(srcUrl, fetched?.mime || 'image/png')
    try {
      await chrome.storage.session.set({
        [IMAGE_HANDOFF_KEY]: {
          id: handoffId,
          srcUrl: /^https?:\/\//i.test(srcUrl) ? srcUrl : '',
          dataUrl: fetched?.dataUrl || '',
          filename,
          pageUrl: typeof info.pageUrl === 'string' ? info.pageUrl : '',
          createdAt: Date.now(),
        },
      })
      chrome.tabs.create({
        url: `${IMAGE_TO_3D_BASE}&ext_image=${encodeURIComponent(handoffId)}`,
      })
    } catch {
      chrome.tabs.create({ url: IMAGE_TO_3D_BASE })
    }
  }
})

chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
  if (!isTrustedSender(sender) || !message || typeof message !== 'object') {
    sendResponse({ ok: false, error: 'unauthorized' })
    return false
  }

  if (message.type === 'PIC2FIGURE_PING') {
    sendResponse({
      ok: true,
      installed: true,
      version: chrome.runtime.getManifest().version,
      capabilities: ['open_workspace', 'open_model_url', 'context_image_handoff'],
    })
    return false
  }

  if (message.type === 'PIC2FIGURE_OPEN_WORKSPACE') {
    openWorkspace()
    sendResponse({ ok: true })
    return false
  }

  if (message.type === 'PIC2FIGURE_OPEN_MODEL') {
    const url = message.url
    if (!isAllowedModelUrl(url)) {
      sendResponse({ ok: false, error: 'invalid_model_url' })
      return false
    }
    const handoffId = crypto.randomUUID()
    const filename = sanitizeFilename(message.filename, 'pic2figure-model.glb')
    const safeFilename = /\.(glb|gltf|stl|obj|fbx|3mf|ply|dae|usdz)$/i.test(filename)
      ? filename
      : `${filename}.glb`
    chrome.storage.session
      .set({
        [MODEL_HANDOFF_KEY]: {
          id: handoffId,
          url,
          filename: safeFilename,
          createdAt: Date.now(),
        },
      })
      .then(() => {
        openWorkspace(`?handoff=${encodeURIComponent(handoffId)}`)
        sendResponse({ ok: true, handoffId })
      })
      .catch(() => {
        sendResponse({ ok: false, error: 'storage_unavailable' })
      })
    return true
  }

  if (message.type === 'PIC2FIGURE_TAKE_IMAGE_HANDOFF') {
    const requestedId = typeof message.handoffId === 'string' ? message.handoffId : ''
    if (!requestedId) {
      sendResponse({ ok: false, error: 'missing_handoff_id' })
      return false
    }
    chrome.storage.session
      .get(IMAGE_HANDOFF_KEY)
      .then(async (items) => {
        const entry = items?.[IMAGE_HANDOFF_KEY]
        if (!entry || entry.id !== requestedId) {
          sendResponse({ ok: false, error: 'not_found' })
          return
        }
        await chrome.storage.session.remove(IMAGE_HANDOFF_KEY)
        if (Date.now() - Number(entry.createdAt || 0) > HANDOFF_TTL_MS) {
          sendResponse({ ok: false, error: 'expired' })
          return
        }
        sendResponse({
          ok: true,
          srcUrl: entry.srcUrl || '',
          dataUrl: entry.dataUrl || '',
          filename: entry.filename || 'web-reference.png',
          pageUrl: entry.pageUrl || '',
        })
      })
      .catch(() => {
        sendResponse({ ok: false, error: 'storage_unavailable' })
      })
    return true
  }

  sendResponse({ ok: false, error: 'unknown_message' })
  return false
})
