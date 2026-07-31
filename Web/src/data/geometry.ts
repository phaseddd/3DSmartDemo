/**
 * P2 spatial / camera geometry helpers (campus-local meters, Z-up).
 * Used by integrity tests — algorithms must be exact enough to catch
 * Codex-class false negatives (sampling + inward-shrunk AABB).
 */

export type Vec2 = readonly [number, number]
export type Vec3 = readonly [number, number, number]

export type Aabb2 = {
  id: string
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export type Aabb3 = Aabb2 & { minZ: number; maxZ: number }

/** Building footprint AABB from baseCenter (z ground) + size [L,W,H]. */
export function buildingAabb2(
  id: string,
  center: Vec3,
  size: Vec3,
): Aabb2 {
  const [L, W] = size
  const [cx, cy] = center
  return {
    id,
    minX: cx - L / 2,
    maxX: cx + L / 2,
    minY: cy - W / 2,
    maxY: cy + W / 2,
  }
}

/** Full 3D building volume: base at z=0, top at size[2]. */
export function buildingAabb3(id: string, center: Vec3, size: Vec3): Aabb3 {
  const a = buildingAabb2(id, center, size)
  return { ...a, minZ: 0, maxZ: size[2] }
}

/** Expand AABB outward by margin (meters). */
export function expandAabb2(a: Aabb2, margin: number): Aabb2 {
  return {
    id: a.id,
    minX: a.minX - margin,
    maxX: a.maxX + margin,
    minY: a.minY - margin,
    maxY: a.maxY + margin,
  }
}

export function aabbsOverlap2(a: Aabb2, b: Aabb2): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY
}

/** True if axis-aligned rectangles have positive area overlap (not just edge touch). */
export function aabbsAreaOverlap2(a: Aabb2, b: Aabb2, eps = 1e-6): boolean {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)
  const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY)
  return ox > eps && oy > eps
}

/**
 * Exact segment vs expanded AABB intersection in XY.
 * Segment from p1→p2; box expanded by halfWidth + clearance (road half-width + safety).
 */
export function segmentIntersectsExpandedAabb2(
  p1: Vec3 | Vec2,
  p2: Vec3 | Vec2,
  box: Aabb2,
  halfWidthPlusClearance: number,
): boolean {
  const exp = expandAabb2(box, halfWidthPlusClearance)
  return segmentIntersectsAabb2(p1, p2, exp)
}

/** Liang–Barsky / clipping-style segment–AABB test in 2D. */
export function segmentIntersectsAabb2(
  p1: Vec3 | Vec2,
  p2: Vec3 | Vec2,
  box: Aabb2,
): boolean {
  const x0 = p1[0]
  const y0 = p1[1]
  const x1 = p2[0]
  const y1 = p2[1]
  const dx = x1 - x0
  const dy = y1 - y0
  let t0 = 0
  let t1 = 1

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) {
      return q >= 0
    }
    const r = q / p
    if (p < 0) {
      if (r > t1) return false
      if (r > t0) t0 = r
    } else {
      if (r < t0) return false
      if (r < t1) t1 = r
    }
    return true
  }

  if (!clip(-dx, x0 - box.minX)) return false
  if (!clip(dx, box.maxX - x0)) return false
  if (!clip(-dy, y0 - box.minY)) return false
  if (!clip(dy, box.maxY - y0)) return false
  return t0 <= t1
}

/**
 * Direction change at vertex b of polyline a→b→c.
 * Returns exterior turn angle in degrees in [0, 180]:
 * 0 = continue straight, 180 = full U-turn reverse.
 */
export function turnExteriorDeg(a: Vec3, b: Vec3, c: Vec3): number {
  const v1x = b[0] - a[0]
  const v1y = b[1] - a[1]
  const v2x = c[0] - b[0]
  const v2y = c[1] - b[1]
  const n1 = Math.hypot(v1x, v1y)
  const n2 = Math.hypot(v2x, v2y)
  if (n1 < 1e-9 || n2 < 1e-9) return 0
  const dot = (v1x * v2x + v1y * v2y) / (n1 * n2)
  const clamped = Math.max(-1, Math.min(1, dot))
  // angle between directions; 0° collinear same dir, 180° reverse
  return (Math.acos(clamped) * 180) / Math.PI
}

/** Typical floor-to-floor height from total height / floors. */
export function floorHeightM(sizeH: number, floors: number): number {
  return sizeH / floors
}

/**
 * Absolute Z band for floor index.
 * - floor === 0: outdoor / ground band
 * - floor in 1..floors: storey band [(n-1)*h, n*h)
 * - floor > floors or floor < 0: throws (no implicit roof floors+1; use placement:outdoor)
 */
export function floorZBand(
  floors: number,
  sizeH: number,
  floor: number,
): { minZ: number; maxZ: number } {
  const h = floorHeightM(sizeH, floors)
  if (floor === 0) {
    return { minZ: 0, maxZ: Math.max(3, h * 0.5) }
  }
  if (!Number.isInteger(floor) || floor < 1 || floor > floors) {
    throw new Error(
      `floorZBand: floor ${floor} invalid for building with ${floors} floors (no implicit roof; use outdoor placement)`,
    )
  }
  return { minZ: (floor - 1) * h, maxZ: floor * h }
}

export function zBelongsToFloor(
  z: number,
  floors: number,
  sizeH: number,
  floor: number,
  slack = 0.35,
): boolean {
  const band = floorZBand(floors, sizeH, floor)
  return z >= band.minZ - slack && z <= band.maxZ + slack
}

// ---------------------------------------------------------------------------
// Camera frustum (Z-up, vertical FOV degrees, aspect width/height)
// ---------------------------------------------------------------------------

export type CameraPresetLike = {
  id: string
  position: Vec3
  lookAt: Vec3
  fov: number
  near: number
  far: number
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const n = Math.hypot(x, y, z) || 1
  return [x / n, y / n, z / n]
}

function cross(
  a: [number, number, number],
  b: [number, number, number],
): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
}

function dot3(a: [number, number, number], b: [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/**
 * Count how many of 8 AABB corners lie inside the perspective frustum.
 * Convention: Z-up world; camera looks from position toward lookAt;
 * camera "up" preference is world +Z, with fallback if nearly parallel to view.
 *
 * @param ndcMargin shrink the accepted NDC box by this fraction on each side
 *   (0.05 = 5% safety inset so a corner on the raw edge fails). DEC-006.
 */
export function countAabbCornersInFrustum(
  cam: CameraPresetLike,
  box: Aabb3,
  aspect = 16 / 9,
  ndcMargin = 0,
): { inside: number; total: 8; corners: boolean[]; ndc: Array<{ x: number; y: number } | null> } {
  const eye = cam.position
  const target = cam.lookAt
  const forward = normalize3(
    target[0] - eye[0],
    target[1] - eye[1],
    target[2] - eye[2],
  )
  // Prefer world Z as up
  let worldUp: [number, number, number] = [0, 0, 1]
  if (Math.abs(dot3(forward, worldUp)) > 0.95) {
    worldUp = [0, 1, 0]
  }
  const right = normalize3(...cross(forward, worldUp))
  // re-orthogonalize up
  const up = normalize3(...cross(right, forward))

  const vFov = (cam.fov * Math.PI) / 180
  const tanHalfV = Math.tan(vFov / 2)
  const tanHalfH = tanHalfV * aspect
  const limit = Math.max(0, 1 - ndcMargin)

  const corners: Vec3[] = [
    [box.minX, box.minY, box.minZ],
    [box.maxX, box.minY, box.minZ],
    [box.minX, box.maxY, box.minZ],
    [box.maxX, box.maxY, box.minZ],
    [box.minX, box.minY, box.maxZ],
    [box.maxX, box.minY, box.maxZ],
    [box.minX, box.maxY, box.maxZ],
    [box.maxX, box.maxY, box.maxZ],
  ]

  const flags: boolean[] = []
  const ndc: Array<{ x: number; y: number } | null> = []
  let inside = 0
  for (const c of corners) {
    const vx = c[0] - eye[0]
    const vy = c[1] - eye[1]
    const vz = c[2] - eye[2]
    const zCam = vx * forward[0] + vy * forward[1] + vz * forward[2]
    if (zCam < cam.near || zCam > cam.far) {
      flags.push(false)
      ndc.push(null)
      continue
    }
    const xCam = vx * right[0] + vy * right[1] + vz * right[2]
    const yCam = vx * up[0] + vy * up[1] + vz * up[2]
    const halfH = tanHalfH * zCam
    const halfV = tanHalfV * zCam
    const nx = xCam / halfH
    const ny = yCam / halfV
    ndc.push({ x: nx, y: ny })
    const ok = Math.abs(nx) <= limit && Math.abs(ny) <= limit
    flags.push(ok)
    if (ok) inside++
  }
  return { inside, total: 8, corners: flags, ndc }
}

/** DEC-006 default: all 8 corners + 5% NDC margin. */
export const CAMERA_COVERAGE_MIN_CORNERS = 8
export const CAMERA_COVERAGE_NDC_MARGIN = 0.05

/**
 * Building covered only if minCorners (default 8/8) lie inside frustum with margin.
 */
export function buildingCoveredByCamera(
  cam: CameraPresetLike,
  building: { id: string; center: Vec3; size: Vec3 },
  minCorners = CAMERA_COVERAGE_MIN_CORNERS,
  aspect = 16 / 9,
  ndcMargin = CAMERA_COVERAGE_NDC_MARGIN,
): boolean {
  const box = buildingAabb3(building.id, building.center, building.size)
  const r = countAabbCornersInFrustum(cam, box, aspect, ndcMargin)
  return r.inside >= minCorners
}

/** Point-to-polyline (XY) distance in meters. */
export function distancePointToPolyline2(
  p: Vec2 | Vec3,
  pts: ReadonlyArray<Vec3>,
): number {
  let best = Infinity
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0]
    const ay = pts[i][1]
    const bx = pts[i + 1][0]
    const by = pts[i + 1][1]
    const abx = bx - ax
    const aby = by - ay
    const apx = p[0] - ax
    const apy = p[1] - ay
    const ab2 = abx * abx + aby * aby
    let t = ab2 < 1e-12 ? 0 : (apx * abx + apy * aby) / ab2
    t = Math.max(0, Math.min(1, t))
    const qx = ax + abx * t
    const qy = ay + aby * t
    best = Math.min(best, Math.hypot(p[0] - qx, p[1] - qy))
  }
  return best
}

/** True if XY is strictly inside building footprint AABB (optional inset). */
export function pointInBuildingFootprint(
  p: Vec2 | Vec3,
  center: Vec3,
  size: Vec3,
  inset = 0,
): boolean {
  const [L, W] = size
  const [cx, cy] = center
  return (
    p[0] >= cx - L / 2 + inset &&
    p[0] <= cx + L / 2 - inset &&
    p[1] >= cy - W / 2 + inset &&
    p[1] <= cy + W / 2 - inset
  )
}

export function pointInAabb2(
  p: Vec2 | Vec3,
  box: { minX: number; maxX: number; minY: number; maxY: number },
): boolean {
  return p[0] >= box.minX && p[0] <= box.maxX && p[1] >= box.minY && p[1] <= box.maxY
}

/**
 * Approximate length of polyline centerline that lies inside AABB
 * (dense sampling — used for water/boardwalk coverage contracts).
 */
export function polylineLengthInsideAabb2(
  pts: ReadonlyArray<Vec3>,
  box: { minX: number; maxX: number; minY: number; maxY: number },
  samplesPerSegment = 40,
): number {
  let len = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (segLen < 1e-9) continue
    for (let s = 0; s < samplesPerSegment; s++) {
      const t0 = s / samplesPerSegment
      const t1 = (s + 1) / samplesPerSegment
      const x0 = a[0] + (b[0] - a[0]) * t0
      const y0 = a[1] + (b[1] - a[1]) * t0
      const x1 = a[0] + (b[0] - a[0]) * t1
      const y1 = a[1] + (b[1] - a[1]) * t1
      const midX = (x0 + x1) / 2
      const midY = (y0 + y1) / 2
      if (pointInAabb2([midX, midY], box)) {
        len += segLen / samplesPerSegment
      }
    }
  }
  return len
}

/**
 * Length of route centerline inside `inner` that is NOT covered by `cover`
 * (e.g. water length not on boardwalk).
 */
/**
 * Length of route A centerline that lies within `bufferM` of route B polyline.
 * Used to detect long shared reverse corridors (fire vs evac).
 */
export function sharedCorridorLength(
  ptsA: ReadonlyArray<Vec3>,
  ptsB: ReadonlyArray<Vec3>,
  bufferM: number,
  samplesPerSegment = 40,
): number {
  let shared = 0
  for (let i = 0; i < ptsA.length - 1; i++) {
    const a = ptsA[i]
    const b = ptsA[i + 1]
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (segLen < 1e-9) continue
    for (let s = 0; s < samplesPerSegment; s++) {
      const t = (s + 0.5) / samplesPerSegment
      const p: Vec3 = [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
      ]
      if (distancePointToPolyline2(p, ptsB) <= bufferM) {
        shared += segLen / samplesPerSegment
      }
    }
  }
  return shared
}

export function uncoveredLengthInside(
  pts: ReadonlyArray<Vec3>,
  inner: { minX: number; maxX: number; minY: number; maxY: number },
  cover: { minX: number; maxX: number; minY: number; maxY: number },
  samplesPerSegment = 40,
): { inside: number; uncovered: number } {
  let inside = 0
  let uncovered = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (segLen < 1e-9) continue
    for (let s = 0; s < samplesPerSegment; s++) {
      const t0 = s / samplesPerSegment
      const t1 = (s + 1) / samplesPerSegment
      const midX = a[0] + (b[0] - a[0]) * ((t0 + t1) / 2)
      const midY = a[1] + (b[1] - a[1]) * ((t0 + t1) / 2)
      const step = segLen / samplesPerSegment
      if (pointInAabb2([midX, midY], inner)) {
        inside += step
        if (!pointInAabb2([midX, midY], cover)) uncovered += step
      }
    }
  }
  return { inside, uncovered }
}

/** Campus bounds as AABB3 for overview coverage. */
export function campusBox3(
  min: Vec3,
  max: Vec3,
  id = 'CAMPUS',
): Aabb3 {
  return {
    id,
    minX: min[0],
    maxX: max[0],
    minY: min[1],
    maxY: max[1],
    minZ: min[2],
    maxZ: max[2],
  }
}

// ---------------------------------------------------------------------------
// Robust 2D polyline / segment geometry (RC-RTE-002 / RC-RTE-004)
// ---------------------------------------------------------------------------

function orient2(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): number {
  return (by - ay) * (cx - bx) - (bx - ax) * (cy - by)
}

function onSegmentInclusive2(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  eps = 1e-9,
): boolean {
  return (
    Math.min(ax, bx) - eps <= cx &&
    cx <= Math.max(ax, bx) + eps &&
    Math.min(ay, by) - eps <= cy &&
    cy <= Math.max(ay, by) + eps
  )
}

/**
 * True if closed segments AB and CD properly intersect (including collinear overlap).
 * Endpoint-only touch of non-collinear segments counts as intersection.
 */
export function segmentsIntersect2(
  a: Vec2 | Vec3,
  b: Vec2 | Vec3,
  c: Vec2 | Vec3,
  d: Vec2 | Vec3,
  eps = 1e-9,
): boolean {
  const ax = a[0]
  const ay = a[1]
  const bx = b[0]
  const by = b[1]
  const cx = c[0]
  const cy = c[1]
  const dx = d[0]
  const dy = d[1]
  const o1 = orient2(ax, ay, bx, by, cx, cy)
  const o2 = orient2(ax, ay, bx, by, dx, dy)
  const o3 = orient2(cx, cy, dx, dy, ax, ay)
  const o4 = orient2(cx, cy, dx, dy, bx, by)

  if (Math.abs(o1) <= eps && onSegmentInclusive2(ax, ay, bx, by, cx, cy, eps)) return true
  if (Math.abs(o2) <= eps && onSegmentInclusive2(ax, ay, bx, by, dx, dy, eps)) return true
  if (Math.abs(o3) <= eps && onSegmentInclusive2(cx, cy, dx, dy, ax, ay, eps)) return true
  if (Math.abs(o4) <= eps && onSegmentInclusive2(cx, cy, dx, dy, bx, by, eps)) return true

  // Proper crossing: orientations strictly opposite on both pairs
  return (
    ((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) &&
    ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))
  )
}

export type RouteSelfIntersection = {
  segI: number
  segJ: number
}

/**
 * Non-adjacent segment self-intersections of a polyline.
 * Closed loops (first≈last) skip the first/last segment pair (shared endpoint only).
 */
export function routeSelfIntersections(
  pts: ReadonlyArray<Vec3 | Vec2>,
  closedEps = 1e-6,
): RouteSelfIntersection[] {
  if (pts.length < 4) return []
  const nSeg = pts.length - 1
  const closed =
    Math.hypot(pts[0][0] - pts[nSeg][0], pts[0][1] - pts[nSeg][1]) <= closedEps
  const hits: RouteSelfIntersection[] = []
  for (let i = 0; i < nSeg; i++) {
    for (let j = i + 1; j < nSeg; j++) {
      if (j === i + 1) continue // adjacent share a vertex
      if (closed && i === 0 && j === nSeg - 1) continue // closed loop endpoint identity
      if (segmentsIntersect2(pts[i], pts[i + 1], pts[j], pts[j + 1])) {
        hits.push({ segI: i, segJ: j })
      }
    }
  }
  return hits
}

/** Euclidean distance from point to axis-aligned rectangle (0 if inside/on edge). */
export function distancePointToAabb2(
  p: Vec2 | Vec3,
  box: { minX: number; maxX: number; minY: number; maxY: number },
): number {
  const cx = Math.max(box.minX, Math.min(p[0], box.maxX))
  const cy = Math.max(box.minY, Math.min(p[1], box.maxY))
  if (
    p[0] >= box.minX &&
    p[0] <= box.maxX &&
    p[1] >= box.minY &&
    p[1] <= box.maxY
  ) {
    return 0
  }
  return Math.hypot(p[0] - cx, p[1] - cy)
}

/**
 * Exact min distance from segment AB to AABB (XY).
 * Uses clamped projection + edge-to-edge samples via corner distances when outside.
 */
export function distanceSegmentToAabb2(
  p1: Vec2 | Vec3,
  p2: Vec2 | Vec3,
  box: { minX: number; maxX: number; minY: number; maxY: number },
): number {
  // If segment intersects expanded box at 0 margin, distance is 0
  if (segmentIntersectsAabb2(p1, p2, box as Aabb2)) return 0

  // Sample densely along segment (exact enough for meter-scale fixtures; endpoints + dense)
  let best = Math.min(distancePointToAabb2(p1, box), distancePointToAabb2(p2, box))
  const samples = 64
  for (let s = 1; s < samples; s++) {
    const t = s / samples
    const x = p1[0] + (p2[0] - p1[0]) * t
    const y = p1[1] + (p2[1] - p1[1]) * t
    best = Math.min(best, distancePointToAabb2([x, y], box))
  }
  // Also compare AABB corners to segment (covers near-miss cases)
  const corners: Vec2[] = [
    [box.minX, box.minY],
    [box.maxX, box.minY],
    [box.minX, box.maxY],
    [box.maxX, box.maxY],
  ]
  for (const c of corners) {
    best = Math.min(best, distancePointToPolyline2(c, [p1 as Vec3, p2 as Vec3]))
  }
  return best
}

/** Min distance from polyline centerline to AABB. */
export function minDistancePolylineToAabb2(
  pts: ReadonlyArray<Vec3>,
  box: { minX: number; maxX: number; minY: number; maxY: number },
): number {
  let best = Infinity
  for (let i = 0; i < pts.length - 1; i++) {
    best = Math.min(best, distanceSegmentToAabb2(pts[i], pts[i + 1], box))
  }
  return best
}

/**
 * Swept physical collision: route of half-width `halfWidthM` collides AABB if
 * min centerline distance ≤ halfWidthM (positive footprint / nonzero measure).
 */
export function polylineSweptCollidesAabb2(
  pts: ReadonlyArray<Vec3>,
  box: { minX: number; maxX: number; minY: number; maxY: number },
  halfWidthM: number,
  eps = 1e-6,
): boolean {
  return minDistancePolylineToAabb2(pts, box) <= halfWidthM + eps
}

/**
 * Approximate length of swept ribbon (half-width) that overlaps AABB —
 * samples centerline; counts step length when point-to-AABB ≤ halfWidth.
 * Used to prove siteCompatibility rows represent real nonzero geometry.
 */
export function sweptOverlapLengthAabb2(
  pts: ReadonlyArray<Vec3>,
  box: { minX: number; maxX: number; minY: number; maxY: number },
  halfWidthM: number,
  samplesPerSegment = 40,
): number {
  let len = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (segLen < 1e-9) continue
    for (let s = 0; s < samplesPerSegment; s++) {
      const t = (s + 0.5) / samplesPerSegment
      const p: Vec2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
      if (distancePointToAabb2(p, box) <= halfWidthM) {
        len += segLen / samplesPerSegment
      }
    }
  }
  return len
}

// ---------------------------------------------------------------------------
// Camera composition (NDC fill of target AABB)
// ---------------------------------------------------------------------------

export type AabbNdcExtents = {
  inside: number
  spanX: number
  spanY: number
  maxAbsNx: number
  maxAbsNy: number
  /** max(spanX, spanY) — primary composition score */
  fillScore: number
}

/**
 * NDC axis extents of the 8 AABB corners that project (ignoring null out-of-near/far).
 * Used for "visually useful composition" — target should occupy a meaningful band of the frame.
 */
export function aabbNdcExtents(
  cam: CameraPresetLike,
  box: Aabb3,
  aspect = 16 / 9,
  ndcMargin = 0,
): AabbNdcExtents {
  const r = countAabbCornersInFrustum(cam, box, aspect, ndcMargin)
  const xs = r.ndc.filter((n): n is { x: number; y: number } => n != null).map((n) => n.x)
  const ys = r.ndc.filter((n): n is { x: number; y: number } => n != null).map((n) => n.y)
  if (xs.length === 0) {
    return { inside: 0, spanX: 0, spanY: 0, maxAbsNx: 0, maxAbsNy: 0, fillScore: 0 }
  }
  const spanX = Math.max(...xs) - Math.min(...xs)
  const spanY = Math.max(...ys) - Math.min(...ys)
  const maxAbsNx = Math.max(...xs.map(Math.abs))
  const maxAbsNy = Math.max(...ys.map(Math.abs))
  return {
    inside: r.inside,
    spanX,
    spanY,
    maxAbsNx,
    maxAbsNy,
    fillScore: Math.max(spanX, spanY),
  }
}

/** Min NDC fill score for building→preset hero composition (RC-CAM-002). */
export const CAMERA_COMPOSITION_MIN_FILL = 0.18
