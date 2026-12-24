import * as THREE from 'three'
import { detectImportFormat, ExportFormatId, FORMATS, ImportFormatId } from './formats'

export type MeshStats = {
  meshes: number
  triangles: number
  vertices: number
  materials: number
  width: number
  height: number
  depth: number
}

export type LoadedModel = {
  root: THREE.Object3D
  sourceName: string
  sourceFormat: ImportFormatId
  sourceBytes: number
  stats: MeshStats
  dispose: () => void
}

const MAIN_MODEL_EXTS = new Set<string>(['glb', 'gltf', 'stl', 'obj', 'ply', 'usdz', 'fbx', '3mf', 'dae'])
const MAX_LOCAL_FILES = 64
const MAX_SINGLE_FILE_BYTES = 150 * 1024 * 1024
const MAX_TOTAL_BYTES = 200 * 1024 * 1024

// 1x1 transparent PNG and 1x1 transparent uncompressed TGA prevent untrusted 3D files from issuing network requests.
const BLOCKED_EXTERNAL_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
const BLOCKED_TGA_URI = 'data:application/octet-stream;base64,AAACAAAAAAAAAAAAAQABACAgAAAAAA=='
const GENUINE_BLOB_URL_RE =
  /^blob:[^/]+\/\/[^/]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function baseName(filename: string): string {
  return filename.replace(/\.[^.]+$/, '') || 'model'
}

export function pickPrimaryModelFile(files: File[]): { primary: File; format: ImportFormatId } | null {
  for (const file of files) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (MAIN_MODEL_EXTS.has(ext)) {
      const format = detectImportFormat(file.name)
      if (format) return { primary: file, format }
    }
  }
  return null
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (mesh.geometry) {
      mesh.geometry.dispose()
    }
    const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
    for (const mat of materials) {
      for (const value of Object.values(mat)) {
        if (
          value &&
          typeof value === 'object' &&
          'isTexture' in value &&
          typeof (value as THREE.Texture).dispose === 'function'
        ) {
          ;(value as THREE.Texture).dispose()
        }
      }
      mat.dispose()
    }
  })
}

export function setModelWireframe(root: THREE.Object3D, enabled: boolean): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh || !mesh.material) return
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of materials) {
      if ('wireframe' in mat) {
        const m = mat as THREE.MeshStandardMaterial
        if (m.userData.__origWireframe === undefined) {
          m.userData.__origWireframe = Boolean(m.wireframe)
        }
        m.wireframe = enabled ? true : Boolean(m.userData.__origWireframe)
      }
    }
  })
}

export function computeMeshStats(root: THREE.Object3D): MeshStats {
  root.updateMatrixWorld(true)
  let meshes = 0
  let triangles = 0
  let vertices = 0
  const materialSet = new Set<THREE.Material>()

  root.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    meshes += 1
    const geom = mesh.geometry
    const pos = geom.getAttribute('position')
    if (pos) {
      vertices += pos.count
      if (geom.index) {
        triangles += Math.floor(geom.index.count / 3)
      } else {
        triangles += Math.floor(pos.count / 3)
      }
    }
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
    mats.forEach((m) => materialSet.add(m))
  })

  const box = new THREE.Box3().setFromObject(root)
  const size = new THREE.Vector3()
  if (!box.isEmpty()) {
    box.getSize(size)
  }

  return {
    meshes,
    triangles,
    vertices,
    materials: materialSet.size,
    width: Number(size.x.toFixed(2)),
    height: Number(size.y.toFixed(2)),
    depth: Number(size.z.toFixed(2)),
  }
}

export async function exportObject3D(root: THREE.Object3D, target: ExportFormatId): Promise<Blob> {
  // Temporarily detach from any display centering pivot and suspend wireframe preview so exported coordinates & materials stay 100% faithful.
  const prevParent = root.parent
  if (prevParent) {
    prevParent.remove(root)
  }
  const prevWireframes = new Map<THREE.Material, boolean>()
  root.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh || !mesh.material) return
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of materials) {
      if ('wireframe' in mat) {
        const m = mat as THREE.MeshStandardMaterial
        prevWireframes.set(mat, Boolean(m.wireframe))
        if (m.userData.__origWireframe !== undefined) {
          m.wireframe = Boolean(m.userData.__origWireframe)
        }
      }
    }
  })

  try {
    root.updateMatrixWorld(true)

    if (target === 'glb' || target === 'gltf') {
      const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
      const exporter = new GLTFExporter()
      const binary = target === 'glb'
      const output = await new Promise<ArrayBuffer | Record<string, unknown>>((resolve, reject) => {
        exporter.parse(
          root,
          (result) => resolve(result as ArrayBuffer | Record<string, unknown>),
          (error) => reject(error instanceof Error ? error : new Error('Failed to export glTF model.')),
          { binary },
        )
      })
      if (binary && output instanceof ArrayBuffer) {
        return new Blob([output], { type: FORMATS.glb.mime })
      }
      return new Blob([JSON.stringify(output, null, 2)], { type: FORMATS.gltf.mime })
    }

    if (target === 'stl') {
      const { STLExporter } = await import('three/examples/jsm/exporters/STLExporter.js')
      const exporter = new STLExporter()
      const result = exporter.parse(root, { binary: true })
      if (result instanceof DataView) {
        const copy = new Uint8Array(result.byteLength)
        copy.set(new Uint8Array(result.buffer, result.byteOffset, result.byteLength))
        return new Blob([copy], { type: FORMATS.stl.mime })
      }
      return new Blob([result], { type: FORMATS.stl.mime })
    }

    if (target === 'obj') {
      const { OBJExporter } = await import('three/examples/jsm/exporters/OBJExporter.js')
      const exporter = new OBJExporter()
      const text = exporter.parse(root)
      return new Blob([text], { type: FORMATS.obj.mime })
    }

    if (target === 'ply') {
      const { PLYExporter } = await import('three/examples/jsm/exporters/PLYExporter.js')
      const exporter = new PLYExporter()
      const result = await new Promise<ArrayBuffer | string | null>((resolve, reject) => {
        try {
          exporter.parse(root, (data) => resolve(data), { binary: true })
        } catch (cause) {
          reject(cause instanceof Error ? cause : new Error('Failed to export PLY model.'))
        }
      })
      if (!result) throw new Error('No mesh geometry found to export as PLY.')
      return new Blob([result], { type: FORMATS.ply.mime })
    }

    if (target === 'usdz') {
      const { USDZExporter } = await import('three/examples/jsm/exporters/USDZExporter.js')
      const exporter = new USDZExporter()
      const bytes = await exporter.parseAsync(root)
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      return new Blob([copy], { type: FORMATS.usdz.mime })
    }

    throw new Error(`Unsupported target format: ${target}`)
  } finally {
    prevWireframes.forEach((wasWireframe, mat) => {
      ;(mat as THREE.MeshStandardMaterial).wireframe = wasWireframe
    })
    if (prevParent) {
      prevParent.add(root)
      prevParent.updateMatrixWorld(true)
    }
  }
}

export async function loadModelFiles(files: File[]): Promise<LoadedModel> {
  if (files.length > MAX_LOCAL_FILES) {
    throw new Error(`Please select at most ${MAX_LOCAL_FILES} files at once.`)
  }
  let totalBytes = 0
  for (const f of files) {
    if (f.size > MAX_SINGLE_FILE_BYTES) {
      throw new Error(`"${f.name}" exceeds the 150 MB browser-local file size limit.`)
    }
    totalBytes += f.size
    if (totalBytes > MAX_TOTAL_BYTES) {
      throw new Error('Selected files exceed the 200 MB browser-local total size limit.')
    }
  }

  const picked = pickPrimaryModelFile(files)
  if (!picked) {
    throw new Error('Drop a supported 3D file (GLB, GLTF, STL, OBJ, FBX, 3MF, PLY, DAE, or USDZ).')
  }

  const { primary, format } = picked

  const tempUrls: string[] = []
  const tempUrlSet = new Set<string>()
  const fileMap = new Map<string, string>()
  for (const f of files) {
    const url = URL.createObjectURL(f)
    tempUrls.push(url)
    tempUrlSet.add(url)
    fileMap.set(f.name.toLowerCase(), url)
  }

  const manager = new THREE.LoadingManager()
  let pendingItems = 0
  const waiters: (() => void)[] = []
  const notifyIdle = () => {
    if (pendingItems <= 0) {
      pendingItems = 0
      while (waiters.length > 0) waiters.shift()?.()
    }
  }
  const origStart = manager.itemStart.bind(manager)
  const origEnd = manager.itemEnd.bind(manager)
  manager.itemStart = (url: string) => {
    pendingItems += 1
    origStart(url)
  }
  manager.itemEnd = (url: string) => {
    origEnd(url)
    pendingItems = Math.max(0, pendingItems - 1)
    notifyIdle()
  }
  const waitForManager = (timeoutMs = 5000) => {
    if (pendingItems <= 0) return Promise.resolve()
    return new Promise<void>((resolve) => {
      const done = () => {
        globalThis.clearTimeout(timer)
        resolve()
      }
      const timer = globalThis.setTimeout(done, timeoutMs)
      waiters.push(done)
    })
  }

  manager.setURLModifier((url) => {
    if (url.startsWith('data:') || tempUrlSet.has(url) || GENUINE_BLOB_URL_RE.test(url)) {
      return url
    }
    const rawName = url.split('?')[0].split('#')[0].split(/[/\\]/).pop() ?? ''
    let clean = rawName
    try {
      clean = decodeURIComponent(rawName)
    } catch {
      clean = rawName
    }
    const matched = fileMap.get(clean.toLowerCase())
    if (matched) return matched
    if (/\.tga$/i.test(clean)) return BLOCKED_TGA_URI
    if (/\.(png|jpe?g|webp|gif|bmp|ktx2|dds|avif|svg)$/i.test(clean)) return BLOCKED_EXTERNAL_URI
    throw new Error(
      clean
        ? `Missing companion file "${clean}". Drop it together with your ${format.toUpperCase()} file.`
        : 'External resource references are blocked in offline local mode.',
    )
  })

  try {
    let root: THREE.Object3D
    const primaryUrl = fileMap.get(primary.name.toLowerCase())!

    if (format === 'glb' || format === 'gltf') {
      const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
      const loader = new GLTFLoader(manager)
      loader.setResourcePath('./')
      const gltf = await loader.loadAsync(primaryUrl)
      root = gltf.scene
    } else if (format === 'stl') {
      const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js')
      const loader = new STLLoader(manager)
      const geometry = loader.parse(await primary.arrayBuffer())
      geometry.computeVertexNormals()
      const material = new THREE.MeshStandardMaterial({ color: 0xd9dde6, roughness: 0.42, metalness: 0.08 })
      root = new THREE.Mesh(geometry, material)
    } else if (format === 'ply') {
      const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js')
      const loader = new PLYLoader(manager)
      const geometry = loader.parse(await primary.arrayBuffer())
      if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
      const hasVertexColors = Boolean(geometry.getAttribute('color'))
      const material = new THREE.MeshStandardMaterial({
        color: hasVertexColors ? 0xffffff : 0xd9dde6,
        vertexColors: hasVertexColors,
        roughness: 0.48,
        metalness: 0.06,
      })
      root = new THREE.Mesh(geometry, material)
    } else if (format === 'obj') {
      const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
      const loader = new OBJLoader(manager)
      const mtlFile = files.find((f) => f.name.toLowerCase().endsWith('.mtl'))
      if (mtlFile) {
        const { MTLLoader } = await import('three/examples/jsm/loaders/MTLLoader.js')
        const mtlLoader = new MTLLoader(manager)
        const materials = mtlLoader.parse(await mtlFile.text(), '')
        materials.preload()
        loader.setMaterials(materials)
      }
      root = loader.parse(await primary.text())
      root.traverse((node) => {
        const mesh = node as THREE.Mesh
        if (mesh.isMesh && !mesh.material) {
          mesh.material = new THREE.MeshStandardMaterial({ color: 0xd9dde6, roughness: 0.42, metalness: 0.08 })
        }
      })
    } else if (format === 'fbx') {
      const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js')
      const loader = new FBXLoader(manager)
      loader.setResourcePath('./')
      root = await loader.loadAsync(primaryUrl)
    } else if (format === '3mf') {
      const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js')
      const loader = new ThreeMFLoader(manager)
      root = loader.parse(await primary.arrayBuffer())
    } else if (format === 'dae') {
      const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js')
      const loader = new ColladaLoader(manager)
      loader.setResourcePath('./')
      const collada = await loader.loadAsync(primaryUrl)
      if (!collada?.scene) throw new Error('Could not parse COLLADA (.dae) scene.')
      root = collada.scene
    } else if (format === 'usdz') {
      const { USDZLoader } = await import('three/examples/jsm/loaders/USDZLoader.js')
      const loader = new USDZLoader(manager)
      root = await loader.loadAsync(primaryUrl)
    } else {
      throw new Error(`Unsupported input format: ${format}`)
    }

    await waitForManager()

    try {
      const stats = computeMeshStats(root)
      if (stats.meshes === 0 || stats.vertices === 0) {
        throw new Error('No 3D mesh geometry was found in this file.')
      }

      return {
        root,
        sourceName: primary.name,
        sourceFormat: format,
        sourceBytes: primary.size,
        stats,
        dispose: () => disposeObject3D(root),
      }
    } catch (err) {
      disposeObject3D(root)
      throw err
    }
  } finally {
    tempUrls.forEach((url) => URL.revokeObjectURL(url))
  }
}

export function createOfflineDemoModel(): LoadedModel {
  const group = new THREE.Group()
  group.name = 'Pic2FigureDemoSculpture'

  const baseGeo = new THREE.CylinderGeometry(32, 36, 10, 48)
  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x2a3140,
    roughness: 0.35,
    metalness: 0.45,
  })
  const baseMesh = new THREE.Mesh(baseGeo, baseMat)
  baseMesh.position.y = 5
  group.add(baseMesh)

  const knotGeo = new THREE.TorusKnotGeometry(18, 5.2, 180, 28)
  const knotMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    roughness: 0.22,
    metalness: 0.65,
  })
  const knotMesh = new THREE.Mesh(knotGeo, knotMat)
  knotMesh.position.y = 38
  group.add(knotMesh)

  const stats = computeMeshStats(group)
  return {
    root: group,
    sourceName: 'studio-sculpture-demo.glb',
    sourceFormat: 'glb',
    sourceBytes: stats.triangles * 48,
    stats,
    dispose: () => disposeObject3D(group),
  }
}

export function triggerBlobDownload(blob: Blob, sourceName: string, target: ExportFormatId): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${baseName(sourceName)}${FORMATS[target].ext}`
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
