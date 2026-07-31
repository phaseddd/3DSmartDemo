import type { Object3D } from 'three'

/**
 * Walk object → parents until userData.twinId is found.
 * Blender extras.twinId lands on GLTF node userData after GLTFLoader.
 */
export function resolveTwinId(object: Object3D | null | undefined): string | null {
  let current: Object3D | null | undefined = object
  while (current) {
    const twinId = current.userData?.twinId
    if (typeof twinId === 'string' && twinId.length > 0) {
      return twinId
    }
    current = current.parent
  }
  return null
}

/**
 * Depth-first find of the first Object3D with matching userData.twinId.
 */
export function findObjectByTwinId(root: Object3D, twinId: string): Object3D | null {
  let found: Object3D | null = null
  root.traverse((obj) => {
    if (found) return
    if (obj.userData?.twinId === twinId) {
      found = obj
    }
  })
  return found
}

/**
 * Map every twinId under root to its root-most object (first encounter).
 * Useful for load-time inventory / unit tests.
 */
export function buildTwinIdMap(root: Object3D): Map<string, Object3D> {
  const map = new Map<string, Object3D>()
  root.traverse((obj) => {
    const twinId = obj.userData?.twinId
    if (typeof twinId === 'string' && twinId.length > 0 && !map.has(twinId)) {
      map.set(twinId, obj)
    }
  })
  return map
}
