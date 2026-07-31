/**
 * Single shared campus Z-up ↔ Three.js / glTF Y-up coordinate adapter (RC-COORD-001).
 *
 * Source fixtures: campus-local meters, SW origin, +X east, +Y north, +Z up
 *   vec = [x, northY, upZ]
 *
 * Blender glTF export with export_yup=True and Three.js / R3F runtime are Y-up:
 *   three = (x, y_up, z) with y_up = campus upZ, z = -campus northY
 *   i.e. campus [x, y, z] → three (x, z, -y)
 *
 * Inverse: three (x, y, z) → campus [x, -z, y]
 *
 * Never resolve axis conversion by prose alone — import these functions.
 */

export type Vec3 = readonly [number, number, number]

/** Frozen adapter identity — unit tests and loaders must use this module. */
export const COORD_ADAPTER_ID = 'campusZUp_to_threeYUp_v1' as const

/**
 * Canonical map used by Blender `export_yup` and Three runtime placement.
 * campus [x, northY, upZ] → three (x, upZ, -northY)
 */
export function campusToThree(v: Vec3): [number, number, number] {
  const x = v[0]
  const northY = v[1]
  const upZ = v[2]
  return [x, upZ, -northY]
}

/** three (x, y_up, z) → campus [x, northY, upZ] with northY = -z, upZ = y_up */
export function threeToCampus(v: Vec3): [number, number, number] {
  const x = v[0]
  const yUp = v[1]
  const z = v[2]
  return [x, -z, yUp]
}

/** Round-trip residual in meters (max component absolute error). */
export function campusRoundTripResidual(v: Vec3): number {
  const back = threeToCampus(campusToThree(v))
  return Math.max(
    Math.abs(back[0] - v[0]),
    Math.abs(back[1] - v[1]),
    Math.abs(back[2] - v[2]),
  )
}

/**
 * Known anchors frozen for GATE-P2 (DEC-007 / RC-COORD-002).
 * BLD-OPS-01 baseCenter [420, 200, 0] → Three (420, 0, -200)
 * Roof sample: campus height 36 m on Z lands on Three Y.
 */
export const KNOWN_ANCHORS = {
  'BLD-OPS-01': {
    campusBase: [420, 200, 0] as Vec3,
    threeBase: [420, 0, -200] as [number, number, number],
    campusRoof: [420, 200, 36] as Vec3,
    threeRoof: [420, 36, -200] as [number, number, number],
  },
  CAM_TOP: {
    campusEye: [600, 400, 1100] as Vec3,
    threeEye: [600, 1100, -400] as [number, number, number],
    campusLookAt: [600, 400, 0] as Vec3,
    threeLookAt: [600, 0, -400] as [number, number, number],
  },
} as const

export type CampusCameraLike = {
  position: Vec3
  lookAt: Vec3
  near?: number
  far?: number
  fov?: number
}

/**
 * Convert a fixture camera (campus Z-up) into Three/R3F frame vectors.
 * Unconverted campus vectors must not be used as Three position/target.
 *
 * RT2-COORD-001: always supplies a Three `up` that is not parallel to the
 * look direction (CAM_TOP looks pure −Y under Y-up; default up(0,1,0) degenerates).
 * Prefer campus +Z → Three +Y; when nearly parallel to view, use campus +Y (north)
 * → Three (0,0,−1) so lookAt remains well-defined.
 */
export function threeFrameFromCampusCamera(cam: CampusCameraLike): {
  position: [number, number, number]
  target: [number, number, number]
  up: [number, number, number]
  near: number
  far: number
} {
  const position = campusToThree(cam.position)
  const target = campusToThree(cam.lookAt)
  const fx = target[0] - position[0]
  const fy = target[1] - position[1]
  const fz = target[2] - position[2]
  const flen = Math.hypot(fx, fy, fz) || 1
  const forward: [number, number, number] = [fx / flen, fy / flen, fz / flen]
  // campus +Z up → three (0, 1, 0)
  let up = campusToThree([0, 0, 1]) as [number, number, number]
  const dotUp =
    forward[0] * up[0] + forward[1] * up[1] + forward[2] * up[2]
  if (Math.abs(dotUp) > 0.95) {
    // campus +Y (north) → three (0, 0, −1) — non-parallel for top-down
    up = campusToThree([0, 1, 0]) as [number, number, number]
  }
  return {
    position,
    target,
    up,
    near: cam.near ?? 0.1,
    far: cam.far ?? 2000,
  }
}

/** True if `three` equals campusToThree(campus) within eps. */
export function isCampusConvertedToThree(
  campus: Vec3,
  three: Vec3,
  eps = 1e-9,
): boolean {
  const expected = campusToThree(campus)
  return (
    Math.abs(expected[0] - three[0]) <= eps &&
    Math.abs(expected[1] - three[1]) <= eps &&
    Math.abs(expected[2] - three[2]) <= eps
  )
}
