export type ImportFormatId = 'glb' | 'gltf' | 'stl' | 'obj' | 'ply' | 'usdz' | 'fbx' | '3mf' | 'dae'
export type ExportFormatId = 'stl' | 'glb' | 'gltf' | 'obj' | 'ply' | 'usdz'

export type FormatInfo = {
  id: ImportFormatId
  label: string
  name: string
  ext: string
  mime: string
  canExport: boolean
  hint: string
}

export const FORMATS: Record<ImportFormatId, FormatInfo> = {
  stl: {
    id: 'stl',
    label: 'STL',
    name: 'Binary STL (.stl)',
    ext: '.stl',
    mime: 'model/stl',
    canExport: true,
    hint: '3D printing slicers (Bambu Studio, OrcaSlicer, PrusaSlicer, Cura)',
  },
  glb: {
    id: 'glb',
    label: 'GLB',
    name: 'glTF Binary (.glb)',
    ext: '.glb',
    mime: 'model/gltf-binary',
    canExport: true,
    hint: 'Web 3D, Three.js, Blender, Unity, Unreal Engine (keeps PBR textures)',
  },
  gltf: {
    id: 'gltf',
    label: 'GLTF',
    name: 'glTF JSON (.gltf)',
    ext: '.gltf',
    mime: 'model/gltf+json',
    canExport: true,
    hint: 'Human-readable glTF 2.0 JSON with inline buffers & materials',
  },
  obj: {
    id: 'obj',
    label: 'OBJ',
    name: 'Wavefront OBJ (.obj)',
    ext: '.obj',
    mime: 'model/obj',
    canExport: true,
    hint: 'Blender, ZBrush, Maya, Cinema 4D (geometry, normals & UVs)',
  },
  ply: {
    id: 'ply',
    label: 'PLY',
    name: 'Binary PLY (.ply)',
    ext: '.ply',
    mime: 'application/octet-stream',
    canExport: true,
    hint: '3D scanning, MeshLab, CloudCompare (keeps per-vertex colors)',
  },
  usdz: {
    id: 'usdz',
    label: 'USDZ',
    name: 'Apple USDZ (.usdz)',
    ext: '.usdz',
    mime: 'model/vnd.usdz+zip',
    canExport: true,
    hint: 'iPhone / iPad AR Quick Look & Apple Vision Pro',
  },
  fbx: {
    id: 'fbx',
    label: 'FBX',
    name: 'Autodesk FBX (.fbx)',
    ext: '.fbx',
    mime: 'application/octet-stream',
    canExport: false,
    hint: 'Import binary FBX 7.x assets from Unity, Maya, or Unreal',
  },
  '3mf': {
    id: '3mf',
    label: '3MF',
    name: '3D Manufacturing (.3mf)',
    ext: '.3mf',
    mime: 'model/3mf',
    canExport: false,
    hint: 'Import 3MF print models from Bambu Studio / MakerWorld / PrusaSlicer',
  },
  dae: {
    id: 'dae',
    label: 'DAE',
    name: 'COLLADA (.dae)',
    ext: '.dae',
    mime: 'model/vnd.collada+xml',
    canExport: false,
    hint: 'Import XML scenes from SketchUp, ROS/Gazebo, or legacy 3D tools',
  },
}

export const EXPORT_FORMAT_ORDER: ExportFormatId[] = ['stl', 'glb', 'obj', 'usdz', 'gltf', 'ply']

export const IMPORT_ACCEPT =
  '.glb,.gltf,.stl,.obj,.ply,.usdz,.fbx,.3mf,.dae,.mtl,.bin,.png,.jpg,.jpeg,.webp'

export function detectImportFormat(filename: string): ImportFormatId | null {
  const ext = filename.split('.').pop()?.toLowerCase() ?? ''
  if (ext in FORMATS) return ext as ImportFormatId
  return null
}

export function defaultTargetFor(source: ImportFormatId): ExportFormatId {
  if (source === 'stl') return 'glb'
  return 'stl'
}

export function conversionNote(from: ImportFormatId | null, to: ExportFormatId): string {
  if (to === 'stl') {
    return 'Exports compact binary STL geometry only (surface colors and PBR textures are not part of STL).'
  }
  if (to === 'obj') {
    return 'Exports polygon geometry, normals, and UVs as a single .obj file without embedded image textures.'
  }
  if (to === 'ply') {
    return 'Exports compact binary PLY geometry and per-vertex colors.'
  }
  if (to === 'usdz') {
    return 'Packages static geometry and standard PBR textures for Apple AR Quick Look.'
  }
  if (from === 'stl') {
    return 'STL has no color data — a clean neutral PBR studio material is applied for web and 3D software.'
  }
  return 'Exports a single glTF 2.0 file preserving geometry, normals, and supported PBR materials.'
}
