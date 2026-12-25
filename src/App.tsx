import { ChangeEvent, DragEvent, useEffect, useRef, useState } from 'react'
import { StageBackdrop, Viewport3D, ViewportHandle } from './components/Viewport3D'
import {
  conversionNote,
  defaultTargetFor,
  EXPORT_FORMAT_ORDER,
  ExportFormatId,
  FORMATS,
  IMPORT_ACCEPT,
} from './lib/formats'
import {
  createOfflineDemoModel,
  exportObject3D,
  LoadedModel,
  loadModelFiles,
  triggerBlobDownload,
} from './lib/mesh-engine'

const MODEL_HANDOFF_KEY = 'pending_model_handoff'
const MAX_HANDOFF_AGE_MS = 5 * 60 * 1000
const MAX_HANDOFF_BYTES = 150 * 1024 * 1024

type ExtensionChromeStorage = {
  storage?: {
    session?: {
      get: (key: string) => Promise<Record<string, unknown>>
      remove: (key: string) => Promise<void>
    }
  }
}

function isAllowedHandoffUrl(rawUrl: string): boolean {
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export default function App() {
  const [loaded, setLoaded] = useState<LoadedModel | null>(null)
  const [loading, setLoading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [targetFormat, setTargetFormat] = useState<ExportFormatId>('stl')
  const [exporting, setExporting] = useState<ExportFormatId | ''>('')
  const [statusMessage, setStatusMessage] = useState('')
  const [error, setError] = useState('')

  const [backdrop, setBackdrop] = useState<StageBackdrop>('dark')
  const [autoRotate, setAutoRotate] = useState(true)
  const [wireframe, setWireframe] = useState(false)
  const [showGrid, setShowGrid] = useState(true)
  const [showBounds, setShowBounds] = useState(false)
  const [exposure, setExposure] = useState(1.1)

  const loadedRef = useRef<LoadedModel | null>(null)
  const loadSeqRef = useRef(0)
  const dragDepthRef = useRef(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const viewportRef = useRef<ViewportHandle | null>(null)

  useEffect(() => {
    loadedRef.current = loaded
  }, [loaded])

  useEffect(() => {
    return () => {
      loadSeqRef.current += 1
      loadedRef.current?.dispose()
      loadedRef.current = null
    }
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const handoffId = params.get('handoff')
    if (!handoffId) return
    const extChrome = (globalThis as { chrome?: ExtensionChromeStorage }).chrome
    const sessionStore = extChrome?.storage?.session
    if (!sessionStore) return

    let cancelled = false
    window.history.replaceState({}, '', window.location.pathname)

    const loadFromPic2Figure = async () => {
      const seq = ++loadSeqRef.current
      setLoading(true)
      setError('')
      setStatusMessage('Loading 3D model from Pic2Figure…')
      try {
        const stored = await sessionStore.get(MODEL_HANDOFF_KEY)
        const entry = stored?.[MODEL_HANDOFF_KEY] as
          | { id?: string; url?: string; filename?: string; createdAt?: number }
          | undefined
        if (!entry || entry.id !== handoffId) {
          throw new Error('Model handoff expired. Click "Inspect in Extension" on Pic2Figure again.')
        }
        await sessionStore.remove(MODEL_HANDOFF_KEY)
        if (Date.now() - Number(entry.createdAt || 0) > MAX_HANDOFF_AGE_MS) {
          throw new Error('Model handoff expired. Click "Inspect in Extension" on Pic2Figure again.')
        }
        if (!entry.url || !isAllowedHandoffUrl(entry.url)) {
          throw new Error('Blocked unsupported model source URL.')
        }
        const resp = await fetch(entry.url)
        if (!resp.ok) throw new Error(`Could not fetch 3D model (${resp.status}).`)
        const blob = await resp.blob()
        if (!blob.size || blob.size > MAX_HANDOFF_BYTES) {
          throw new Error('Model file size is outside the supported local inspector limit.')
        }
        if (cancelled || seq !== loadSeqRef.current) return
        const filename = entry.filename || 'pic2figure-model.glb'
        const file = new File([blob], filename, { type: blob.type || 'model/gltf-binary' })
        const next = await loadModelFiles([file])
        if (cancelled || seq !== loadSeqRef.current) {
          next.dispose()
          return
        }
        loadedRef.current?.dispose()
        loadedRef.current = next
        setLoaded(next)
        setTargetFormat(defaultTargetFor(next.sourceFormat))
        setWireframe(false)
        setStatusMessage('Loaded from Pic2Figure — inspect wireframe, bounds, or convert locally.')
      } catch (cause) {
        if (!cancelled && seq === loadSeqRef.current) {
          setStatusMessage('')
          setError(cause instanceof Error ? cause.message : 'Could not load 3D model from Pic2Figure.')
        }
      } finally {
        if (!cancelled && seq === loadSeqRef.current) {
          setLoading(false)
        }
      }
    }

    void loadFromPic2Figure()
    return () => {
      cancelled = true
    }
  }, [])

  async function handleFiles(fileList: FileList | File[]) {
    if (exporting) return
    const files = Array.from(fileList)
    if (files.length === 0) return

    const seq = ++loadSeqRef.current
    setLoading(true)
    setError('')
    setStatusMessage('')
    try {
      const next = await loadModelFiles(files)
      if (seq !== loadSeqRef.current) {
        next.dispose()
        return
      }
      loadedRef.current?.dispose()
      loadedRef.current = next
      setLoaded(next)
      setTargetFormat(defaultTargetFor(next.sourceFormat))
      setWireframe(false)
    } catch (cause) {
      if (seq !== loadSeqRef.current) return
      setError(cause instanceof Error ? cause.message : 'Could not open this 3D file.')
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false)
      }
    }
  }

  function loadDemo() {
    if (loading || exporting) return
    loadSeqRef.current += 1
    setError('')
    setStatusMessage('')
    const demo = createOfflineDemoModel()
    loadedRef.current?.dispose()
    loadedRef.current = demo
    setLoaded(demo)
    setTargetFormat('stl')
    setWireframe(false)
  }

  function clearModel() {
    if (exporting) return
    loadSeqRef.current += 1
    loadedRef.current?.dispose()
    loadedRef.current = null
    setLoaded(null)
    setError('')
    setStatusMessage('')
    if (inputRef.current) inputRef.current.value = ''
  }

  async function handleExport(format: ExportFormatId = targetFormat) {
    if (!loaded || loading || exporting) return
    const seq = loadSeqRef.current
    const active = loaded
    setExporting(format)
    setError('')
    setStatusMessage('')
    try {
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined)))
      if (seq !== loadSeqRef.current) return
      const blob = await exportObject3D(active.root, format)
      if (seq !== loadSeqRef.current) return
      triggerBlobDownload(blob, active.sourceName, format)
      setStatusMessage(`Exported ${FORMATS[format].label} (${formatBytes(blob.size)}) locally.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not export to ${format.toUpperCase()}.`)
    } finally {
      setExporting('')
    }
  }

  function handleSnapshot() {
    if (!loaded || !viewportRef.current) return
    const dataUrl = viewportRef.current.capturePng()
    if (!dataUrl) return
    const link = document.createElement('a')
    link.href = dataUrl
    const stem = loaded.sourceName.replace(/\.[^.]+$/, '') || 'model'
    link.download = `${stem}-preview.png`
    link.click()
    setStatusMessage('Saved PNG snapshot.')
  }

  function onFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) void handleFiles(event.target.files)
    event.target.value = ''
  }

  function onDragEnter(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    dragDepthRef.current += 1
    setDragging(true)
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setDragging(false)
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    dragDepthRef.current = 0
    setDragging(false)
    if (event.dataTransfer.files) void handleFiles(event.dataTransfer.files)
  }

  return (
    <div
      className="studio-shell"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <header className="studio-header">
        <div className="brand-group">
          <img src="./icons/icon-32.png" alt="Pic2Figure" className="brand-icon" width={24} height={24} />
          <div className="brand-text">
            <h1>Pic2Figure 3D Viewer &amp; Converter</h1>
            <span className="brand-sub">100% Local Offline · Zero Uploads</span>
          </div>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={loading || Boolean(exporting)}
            onClick={() => inputRef.current?.click()}
          >
            Open 3D File
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={loading || Boolean(exporting)}
            onClick={loadDemo}
          >
            Load Demo
          </button>
          {loaded && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={Boolean(exporting)}
              onClick={clearModel}
            >
              Clear
            </button>
          )}
          <a
            href="https://pic2figure.com/?utm_source=chrome_ext&utm_medium=header"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-link-pill"
          >
            Image to 3D AI ↗
          </a>
        </div>
      </header>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept={IMPORT_ACCEPT}
        onChange={onFileInputChange}
        hidden
      />

      <main className="studio-workspace">
        <section className="stage-column" aria-label="3D model viewport">
          <div className="viewport-toolbar">
            <div className="toolbar-group">
              <button
                type="button"
                className={`tool-pill ${autoRotate ? 'is-active' : ''}`}
                disabled={!loaded}
                onClick={() => setAutoRotate((v) => !v)}
              >
                Auto-rotate
              </button>
              <button
                type="button"
                className={`tool-pill ${wireframe ? 'is-active' : ''}`}
                disabled={!loaded}
                onClick={() => setWireframe((v) => !v)}
              >
                Wireframe
              </button>
              <button
                type="button"
                className={`tool-pill ${showGrid ? 'is-active' : ''}`}
                disabled={!loaded}
                onClick={() => setShowGrid((v) => !v)}
              >
                Grid
              </button>
              <button
                type="button"
                className={`tool-pill ${showBounds ? 'is-active' : ''}`}
                disabled={!loaded}
                onClick={() => setShowBounds((v) => !v)}
              >
                Bounds
              </button>
              <button
                type="button"
                className="tool-pill"
                disabled={!loaded}
                onClick={() => viewportRef.current?.resetCamera()}
              >
                Reset View
              </button>
              <button
                type="button"
                className="tool-pill"
                disabled={!loaded}
                onClick={handleSnapshot}
              >
                Snapshot PNG
              </button>
            </div>

            <div className="toolbar-group toolbar-right">
              <div className="segmented-control" role="group" aria-label="Backdrop">
                {(['dark', 'slate', 'light'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`seg-btn ${backdrop === mode ? 'is-active' : ''}`}
                    onClick={() => setBackdrop(mode)}
                  >
                    {mode[0].toUpperCase() + mode.slice(1)}
                  </button>
                ))}
              </div>
              <label className="exposure-control">
                <span>Exp {exposure.toFixed(1)}</span>
                <input
                  type="range"
                  min="0.5"
                  max="2.0"
                  step="0.1"
                  value={exposure}
                  onChange={(e) => setExposure(Number(e.target.value))}
                  disabled={!loaded}
                />
              </label>
            </div>
          </div>

          <div className={`stage-container backdrop-${backdrop}`}>
            <Viewport3D
              ref={viewportRef}
              model={loaded?.root ?? null}
              backdrop={backdrop}
              autoRotate={autoRotate}
              wireframe={wireframe}
              showGrid={showGrid}
              showBounds={showBounds}
              exposure={exposure}
            />

            {!loaded && (
              <div className="empty-overlay">
                <div className="empty-card">
                  <div className="empty-icon" aria-hidden="true">◇</div>
                  <h2>{loading ? 'Parsing 3D model locally…' : 'Drop any 3D model to inspect & convert'}</h2>
                  <p>
                    Supports GLB, GLTF (+ .bin), STL, OBJ (+ MTL &amp; textures), FBX, 3MF, PLY, DAE, and USDZ.
                    Everything runs offline inside your browser — files never leave your device.
                  </p>
                  <div className="empty-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={loading}
                      onClick={() => inputRef.current?.click()}
                    >
                      Choose 3D Files
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={loading}
                      onClick={loadDemo}
                    >
                      Try Built-in Demo Model
                    </button>
                  </div>
                </div>
              </div>
            )}

            {dragging && (
              <div className="drag-overlay">
                <div className="drag-badge">Release to load 3D model locally</div>
              </div>
            )}
          </div>
        </section>

        <aside className="inspector-column" aria-label="Model inspector and converter">
          <section className="inspector-card">
            <h2 className="card-label">Model Details</h2>
            {loaded ? (
              <>
                <div className="file-title-row">
                  <strong className="file-name" title={loaded.sourceName}>
                    {loaded.sourceName}
                  </strong>
                  <span className="format-badge">{loaded.sourceFormat.toUpperCase()}</span>
                </div>
                <dl className="stats-grid">
                  <div>
                    <dt>File Size</dt>
                    <dd>{formatBytes(loaded.sourceBytes)}</dd>
                  </div>
                  <div>
                    <dt>Triangles</dt>
                    <dd>{loaded.stats.triangles.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt>Vertices</dt>
                    <dd>{loaded.stats.vertices.toLocaleString()}</dd>
                  </div>
                  <div>
                    <dt>Meshes / Mats</dt>
                    <dd>
                      {loaded.stats.meshes} / {loaded.stats.materials}
                    </dd>
                  </div>
                  <div className="stats-span-2">
                    <dt>Bounding Box (W × H × D)</dt>
                    <dd>
                      {loaded.stats.width} × {loaded.stats.height} × {loaded.stats.depth} units
                    </dd>
                  </div>
                </dl>
              </>
            ) : (
              <p className="muted-copy">
                Load a 3D file to inspect triangle count, vertex count, materials, and bounding-box dimensions.
              </p>
            )}
          </section>

          <section className="inspector-card">
            <h2 className="card-label">Convert &amp; Export (Local)</h2>
            <div className="format-grid" role="radiogroup" aria-label="Target export format">
              {EXPORT_FORMAT_ORDER.map((fmtId) => {
                const spec = FORMATS[fmtId]
                const selected = targetFormat === fmtId
                return (
                  <button
                    key={fmtId}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`format-option ${selected ? 'is-selected' : ''}`}
                    onClick={() => setTargetFormat(fmtId)}
                    disabled={Boolean(exporting)}
                  >
                    <strong>.{spec.label}</strong>
                    <span>{fmtId === 'stl' ? '3D Print' : fmtId === 'usdz' ? 'Apple AR' : fmtId === 'glb' ? 'Web / PBR' : fmtId === 'obj' ? 'DCC / Mesh' : fmtId === 'ply' ? '3D Scan' : 'JSON glTF'}</span>
                  </button>
                )
              })}
            </div>

            <p className="conversion-note">
              {conversionNote(loaded?.sourceFormat ?? null, targetFormat)}
            </p>

            <button
              type="button"
              className="btn btn-primary btn-full"
              disabled={!loaded || loading || Boolean(exporting)}
              onClick={() => void handleExport(targetFormat)}
            >
              {exporting
                ? `Converting to ${exporting.toUpperCase()}…`
                : `Convert & Download .${targetFormat.toUpperCase()}`}
            </button>

            {statusMessage && <p className="status-text" role="status">{statusMessage}</p>}
            {error && <p className="error-text" role="alert">{error}</p>}
          </section>

          <section className="inspector-card ecosystem-card">
            <h2 className="card-label">Turn Photos into 3D Models</h2>
            <p className="muted-copy">
              Need to create a 3D figure from a single photo or multi-view sheet? Generate private GLB and printable STL models in minutes on Pic2Figure (2 free figures on sign-up).
            </p>
            <a
              href="https://pic2figure.com/image-to-stl?utm_source=chrome_ext&utm_medium=sidebar"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary btn-full"
            >
              Try Pic2Figure Image-to-3D ↗
            </a>
            <div className="footer-links">
              <a
                href="https://pic2figure.com/convert?utm_source=chrome_ext&utm_medium=footer"
                target="_blank"
                rel="noopener noreferrer"
              >
                Web Converter
              </a>
              <span>·</span>
              <a
                href="https://pic2figure.com/blog/image-to-3d-model-benchmark?utm_source=chrome_ext&utm_medium=footer"
                target="_blank"
                rel="noopener noreferrer"
              >
                12-Model Benchmark
              </a>
            </div>
          </section>
        </aside>
      </main>
    </div>
  )
}
