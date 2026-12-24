import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { setModelWireframe } from '../lib/mesh-engine'

export type StageBackdrop = 'dark' | 'slate' | 'light'

export type ViewportHandle = {
  resetCamera: () => void
  capturePng: () => string | null
}

type Viewport3DProps = {
  model: THREE.Object3D | null
  backdrop: StageBackdrop
  autoRotate: boolean
  wireframe: boolean
  showGrid: boolean
  showBounds: boolean
  exposure: number
}

const BACKDROP_HEX: Record<StageBackdrop, number> = {
  dark: 0x0d1017,
  slate: 0x1e2533,
  light: 0xf1f3f7,
}

const GRID_COLORS: Record<StageBackdrop, [number, number]> = {
  dark: [0x334155, 0x1e293b],
  slate: [0x475569, 0x334155],
  light: [0x94a3b8, 0xcbd5e1],
}

export const Viewport3D = forwardRef<ViewportHandle, Viewport3DProps>(function Viewport3D(
  { model, backdrop, autoRotate, wireframe, showGrid, showBounds, exposure },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const pivotRef = useRef<THREE.Group | null>(null)
  const gridRef = useRef<THREE.GridHelper | null>(null)
  const boxHelperRef = useRef<THREE.Box3Helper | null>(null)
  const defaultCameraRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 }>({
    pos: new THREE.Vector3(2.4, 1.8, 3.2),
    target: new THREE.Vector3(0, 0.5, 0),
  })

  useImperativeHandle(ref, () => ({
    resetCamera: () => {
      const cam = cameraRef.current
      const ctrl = controlsRef.current
      if (!cam || !ctrl) return
      cam.position.copy(defaultCameraRef.current.pos)
      ctrl.target.copy(defaultCameraRef.current.target)
      ctrl.update()
    },
    capturePng: () => {
      const renderer = rendererRef.current
      const scene = sceneRef.current
      const cam = cameraRef.current
      if (!renderer || !scene || !cam) return null
      renderer.render(scene, cam)
      return renderer.domElement.toDataURL('image/png')
    },
  }))

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(BACKDROP_HEX[backdrop])
    sceneRef.current = scene

    const width = Math.max(host.clientWidth, 1)
    const height = Math.max(host.clientHeight, 1)

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.01, 10000)
    camera.position.set(2.4, 1.8, 3.2)
    cameraRef.current = camera

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
    })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(width, height)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = exposure
    renderer.outputColorSpace = THREE.SRGBColorSpace
    host.appendChild(renderer.domElement)
    rendererRef.current = renderer

    const pmrem = new THREE.PMREMGenerator(renderer)
    const roomEnv = new RoomEnvironment()
    const envTarget = pmrem.fromScene(roomEnv, 0.04)
    scene.environment = envTarget.texture
    roomEnv.dispose()
    pmrem.dispose()

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444b5a, 0.65)
    scene.add(hemiLight)

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35)
    keyLight.position.set(5, 10, 7)
    scene.add(keyLight)

    const rimLight = new THREE.DirectionalLight(0xcbe0ff, 0.55)
    rimLight.position.set(-6, 4, -6)
    scene.add(rimLight)

    const pivot = new THREE.Group()
    scene.add(pivot)
    pivotRef.current = pivot

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.autoRotate = autoRotate
    controls.autoRotateSpeed = 1.6
    controlsRef.current = controls

    let rafId = 0
    const tick = () => {
      rafId = window.requestAnimationFrame(tick)
      controls.update()
      renderer.render(scene, camera)
    }
    tick()

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect || rect.width <= 0 || rect.height <= 0) return
      camera.aspect = rect.width / rect.height
      camera.updateProjectionMatrix()
      renderer.setSize(rect.width, rect.height)
    })
    ro.observe(host)

    return () => {
      window.cancelAnimationFrame(rafId)
      ro.disconnect()
      controls.dispose()
      envTarget.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement)
      }
      sceneRef.current = null
      cameraRef.current = null
      rendererRef.current = null
      controlsRef.current = null
      pivotRef.current = null
    }
  }, [])

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene) return
    scene.background = new THREE.Color(BACKDROP_HEX[backdrop])
  }, [backdrop])

  useEffect(() => {
    if (rendererRef.current) {
      rendererRef.current.toneMappingExposure = exposure
    }
  }, [exposure])

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate
    }
  }, [autoRotate])

  useEffect(() => {
    if (model) {
      setModelWireframe(model, wireframe)
    }
  }, [model, wireframe])

  useEffect(() => {
    const scene = sceneRef.current
    const pivot = pivotRef.current
    const camera = cameraRef.current
    const controls = controlsRef.current
    if (!scene || !pivot || !camera || !controls) return

    while (pivot.children.length > 0) {
      pivot.remove(pivot.children[0])
    }
    pivot.position.set(0, 0, 0)

    if (gridRef.current) {
      scene.remove(gridRef.current)
      gridRef.current.geometry.dispose()
      gridRef.current = null
    }
    if (boxHelperRef.current) {
      scene.remove(boxHelperRef.current)
      boxHelperRef.current.geometry.dispose()
      boxHelperRef.current = null
    }

    if (!model) return

    pivot.add(model)
    model.updateMatrixWorld(true)

    const rawBox = new THREE.Box3().setFromObject(model)
    const size = new THREE.Vector3()
    const center = new THREE.Vector3()
    if (!rawBox.isEmpty()) {
      rawBox.getSize(size)
      rawBox.getCenter(center)
      // Place model center on X/Z = 0 and resting on Y = 0 purely via display pivot without altering raw model coordinates.
      pivot.position.set(-center.x, -rawBox.min.y, -center.z)
      pivot.updateMatrixWorld(true)
    }

    const maxDim = Math.max(size.x, size.y, size.z, 0.01)
    const fovRad = (camera.fov * Math.PI) / 180
    const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.65

    const target = new THREE.Vector3(0, size.y * 0.5, 0)
    const pos = new THREE.Vector3(dist * 0.72, target.y + dist * 0.42, dist * 0.92)
    camera.near = Math.max(maxDim / 1000, 0.001)
    camera.far = Math.max(maxDim * 200, 1000)
    camera.position.copy(pos)
    camera.updateProjectionMatrix()

    controls.target.copy(target)
    controls.minDistance = maxDim * 0.15
    controls.maxDistance = maxDim * 12
    controls.update()
    defaultCameraRef.current = { pos: pos.clone(), target: target.clone() }

    const gridSize = Math.max(maxDim * 2.6, 1)
    const [c1, c2] = GRID_COLORS[backdrop]
    const grid = new THREE.GridHelper(gridSize, 16, c1, c2)
    grid.visible = showGrid
    scene.add(grid)
    gridRef.current = grid

    const centeredBox = new THREE.Box3().setFromObject(pivot)
    const boxHelper = new THREE.Box3Helper(centeredBox, new THREE.Color(0x38bdf8))
    boxHelper.visible = showBounds
    scene.add(boxHelper)
    boxHelperRef.current = boxHelper

    setModelWireframe(model, wireframe)
  }, [model])

  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || !gridRef.current) return
    const [c1, c2] = GRID_COLORS[backdrop]
    const oldGrid = gridRef.current
    const box = boxHelperRef.current?.box
    const size = new THREE.Vector3()
    const maxDim = box && !box.isEmpty() ? (box.getSize(size), Math.max(size.x, size.y, size.z, 0.01)) : 1
    const nextGrid = new THREE.GridHelper(Math.max(maxDim * 2.6, 1), 16, c1, c2)
    nextGrid.visible = showGrid
    scene.remove(oldGrid)
    oldGrid.geometry.dispose()
    scene.add(nextGrid)
    gridRef.current = nextGrid
  }, [backdrop])

  useEffect(() => {
    if (gridRef.current) gridRef.current.visible = showGrid
  }, [showGrid])

  useEffect(() => {
    if (boxHelperRef.current) boxHelperRef.current.visible = showBounds
  }, [showBounds])

  return <div ref={hostRef} className="viewport-canvas" aria-label="Interactive 3D canvas" />
})
