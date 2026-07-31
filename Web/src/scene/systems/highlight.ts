import { Color, type Mesh, type MeshStandardMaterial, type Object3D } from 'three'

export const HIGHLIGHT_EMISSIVE = new Color('#00c2b8')
export const HIGHLIGHT_INTENSITY = 0.55

/** Per-material snapshot so multi-material meshes restore correctly. */
export type EmissiveSnapshot = {
  color: Color
  intensity: number
}

export function collectMeshes(root: Object3D): Mesh[] {
  const meshes: Mesh[] = []
  root.traverse((obj) => {
    const mesh = obj as Mesh
    if (mesh.isMesh) meshes.push(mesh)
  })
  return meshes
}

function asStandard(mat: unknown): MeshStandardMaterial | null {
  if (!mat || typeof mat !== 'object') return null
  const m = mat as MeshStandardMaterial
  // MeshStandardMaterial / MeshPhysicalMaterial expose emissive
  if (!('emissive' in m) || m.emissive == null) return null
  return m
}

/**
 * Capture original emissive color + intensity for each material under root.
 * Keyed by material.uuid (not mesh) so multi-material meshes work.
 */
export function captureEmissiveSnapshots(root: Object3D): Map<string, EmissiveSnapshot> {
  const map = new Map<string, EmissiveSnapshot>()
  for (const mesh of collectMeshes(root)) {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of materials) {
      const std = asStandard(mat)
      if (!std) continue
      if (map.has(std.uuid)) continue
      map.set(std.uuid, {
        color: std.emissive.clone(),
        intensity: typeof std.emissiveIntensity === 'number' ? std.emissiveIntensity : 1,
      })
    }
  }
  return map
}

/**
 * Apply or clear selection highlight.
 * - on=true: store originals (if missing) then set highlight emissive/intensity
 * - on=false: restore every snapshot's color AND intensity, then clear map
 */
export function applyHighlight(
  root: Object3D,
  on: boolean,
  originals: Map<string, EmissiveSnapshot>,
): void {
  for (const mesh of collectMeshes(root)) {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of materials) {
      const std = asStandard(mat)
      if (!std) continue

      if (on) {
        if (!originals.has(std.uuid)) {
          originals.set(std.uuid, {
            color: std.emissive.clone(),
            intensity: typeof std.emissiveIntensity === 'number' ? std.emissiveIntensity : 1,
          })
        }
        std.emissive.copy(HIGHLIGHT_EMISSIVE)
        std.emissiveIntensity = HIGHLIGHT_INTENSITY
        std.needsUpdate = true
      } else {
        const orig = originals.get(std.uuid)
        if (orig) {
          std.emissive.copy(orig.color)
          std.emissiveIntensity = orig.intensity
          std.needsUpdate = true
        }
      }
    }
  }
  if (!on) originals.clear()
}

/**
 * Restore a single material from a snapshot (unit-test helper).
 */
export function restoreEmissive(
  mat: MeshStandardMaterial,
  snapshot: EmissiveSnapshot,
): void {
  mat.emissive.copy(snapshot.color)
  mat.emissiveIntensity = snapshot.intensity
  mat.needsUpdate = true
}
