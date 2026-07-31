/**
 * GATE-P2 fixture integrity validator.
 * RC-SCHEMA-004: product Zod schemas from Web/src/data/schemas.ts are the SSOT.
 * Procedural geometry checks remain here but cannot be the only field gate.
 *
 * Run: npx vite-node scripts/validate-p2-fixtures.mts
 * (or node scripts/validate-p2-fixtures.mjs shim)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename, join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AlarmsFileSchema,
  BuildingsFileSchema,
  CameraPresetsFileSchema,
  CampusSchema,
  DevicesAgainstBuildingsSchema,
  DevicesFileSchema,
  EnergyFileSchema,
  RoutesFileSchema,
  ScenarioSchema,
  VehiclesFileSchema,
} from '../src/data/schemas.ts'
import {
  minDistancePolylineToAabb2,
  polylineSweptCollidesAabb2,
  routeSelfIntersections,
} from '../src/data/geometry.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
const dataDir = join(__dirname, '../public/data')
/**
 * Validation output belongs to the external run store, never to the product tree.
 * A coordinator can point THREEDSMART_RUN_ROOT at a per-run directory; the default
 * is the sibling local support root used by this workspace.
 */
const workspaceRoot = resolve(__dirname, '../..')
const runRoot = process.env.THREEDSMART_RUN_ROOT
  ? resolve(process.env.THREEDSMART_RUN_ROOT)
  : resolve(workspaceRoot, '..', `${basename(workspaceRoot)}.local`, 'runs')
const evidenceDir = join(runRoot, 'current', 'p2-validation')
/** Optional explicit report copy for callers that need a separate external path. */
const extraReportPath = process.env.P2_VALIDATE_REPORT || ''

const FROZEN_BUILDINGS = [
  'BLD-OPS-01',
  'BLD-HQ-01',
  'BLD-EXH-01',
  'BLD-RND-01',
  'BLD-RND-02',
  'BLD-LAB-01',
  'BLD-DC-01',
  'BLD-ENE-01',
  'BLD-LOG-01',
  'BLD-SVC-01',
  'BLD-PKG-01',
]

function load(name: string) {
  return JSON.parse(readFileSync(join(dataDir, name), 'utf8'))
}

// --- geometry (mirror of src/data/geometry.ts) ---
function aabb(b: { id: string; size: number[]; center: number[] }) {
  const [L, W] = b.size
  const [cx, cy] = b.center
  return {
    id: b.id,
    minX: cx - L / 2,
    maxX: cx + L / 2,
    minY: cy - W / 2,
    maxY: cy + W / 2,
  }
}

function expand(a: ReturnType<typeof aabb>, m: number) {
  return {
    id: a.id,
    minX: a.minX - m,
    maxX: a.maxX + m,
    minY: a.minY - m,
    maxY: a.maxY + m,
  }
}

function segmentHitsAabb(
  p1: number[],
  p2: number[],
  box: { minX: number; maxX: number; minY: number; maxY: number },
) {
  let t0 = 0
  let t1 = 1
  const x0 = p1[0]
  const y0 = p1[1]
  const dx = p2[0] - x0
  const dy = p2[1] - y0
  const clip = (p: number, q: number) => {
    if (Math.abs(p) < 1e-12) return q >= 0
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

function turnExteriorDeg(a: number[], b: number[], c: number[]) {
  const v1x = b[0] - a[0]
  const v1y = b[1] - a[1]
  const v2x = c[0] - b[0]
  const v2y = c[1] - b[1]
  const n1 = Math.hypot(v1x, v1y)
  const n2 = Math.hypot(v2x, v2y)
  if (n1 < 1e-9 || n2 < 1e-9) return 0
  const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (n1 * n2)))
  return (Math.acos(dot) * 180) / Math.PI
}

function areaOverlap(
  a: { minX: number; maxX: number; minY: number; maxY: number },
  b: { minX: number; maxX: number; minY: number; maxY: number },
) {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)
  const oy = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY)
  return ox > 1e-6 && oy > 1e-6
}

function floorBand(floors: number, H: number, floor: number) {
  const h = H / floors
  if (floor === 0) return { minZ: 0, maxZ: Math.max(3, h * 0.5) }
  if (!Number.isInteger(floor) || floor < 1 || floor > floors) {
    throw new Error(`floorBand: invalid floor ${floor} for ${floors} floors`)
  }
  return { minZ: (floor - 1) * h, maxZ: floor * h }
}

const campusRaw = load('campus.json')
const buildingsRaw = load('buildings.json')
const devicesRaw = load('devices.json')
const routesRaw = load('routes.json')
const camerasRaw = load('camera-presets.json')
const scenarioRaw = load('scenario.json')
const alarmsRaw = load('alarms.json')
const vehiclesRaw = load('vehicles.json')
const energyRaw = load('energy.json')

const checks: { name: string; ok: boolean; detail: string }[] = []
function check(name: string, ok: boolean, detail = '') {
  checks.push({ name, ok, detail })
  console.log(ok ? 'PASS' : 'FAIL', name, detail)
}

function zodOk(label: string, schema: { safeParse: (d: unknown) => { success: boolean; error?: { issues: unknown[] } } }, data: unknown) {
  const r = schema.safeParse(data)
  check(
    label,
    r.success,
    r.success ? '' : JSON.stringify((r.error?.issues ?? []).slice(0, 4)),
  )
  return r.success
}

// --- Product Zod SSOT (RC-SCHEMA-004) ---
zodOk('campus zod', CampusSchema, campusRaw)
zodOk('buildings zod', BuildingsFileSchema, buildingsRaw)
zodOk('devices zod', DevicesFileSchema, devicesRaw)
zodOk('devices×buildings floor join', DevicesAgainstBuildingsSchema, {
  devicesFile: devicesRaw,
  buildingsFile: buildingsRaw,
})
zodOk('routes zod', RoutesFileSchema, routesRaw)
zodOk('cameras zod', CameraPresetsFileSchema, camerasRaw)
zodOk('scenario zod', ScenarioSchema, scenarioRaw)
zodOk('alarms zod', AlarmsFileSchema, alarmsRaw)
zodOk('vehicles zod', VehiclesFileSchema, vehiclesRaw)
zodOk('energy zod', EnergyFileSchema, energyRaw)

// Adversarial suite: illegal contracts must fail product Zod (RC-SCHEMA-004 acceptance)
{
  const routeNoWidth = {
    fictional: true,
    routes: [
      {
        id: 'RTE-ADV-01',
        kind: 'main_loop',
        controlPoints: [
          [0, 0, 0],
          [10, 0, 0],
        ],
        oneWay: false,
      },
    ],
  }
  const r = RoutesFileSchema.safeParse(routeNoWidth)
  check('adversarial reject route missing widthM', !r.success)

  const dispatchEmpty = {
    fixedSeed: 1,
    durationSec: 360,
    fictional: true,
    events: [{ at: 210, type: 'vehicle.dispatch', payload: {} }],
  }
  check(
    'adversarial reject empty vehicle.dispatch',
    !ScenarioSchema.safeParse(dispatchEmpty).success,
  )

  const energyBadIso = {
    fictional: true,
    fixedSeed: 1,
    series: [
      {
        id: 'bad',
        granularity: '5min',
        sampleCount: 1,
        originIso: 'not-a-date',
        referenceIso: '2026-07-27T00:00:00+08:00',
        timeDirection: 'forward_from_origin',
        window: 'today',
        fixedSeed: 1,
        samples: [{ tMin: 0, loadKw: 1, pvKw: 0, soc: 0.5 }],
      },
    ],
  }
  check(
    'adversarial reject energy non-ISO originIso',
    !EnergyFileSchema.safeParse(energyBadIso).success,
  )

  const camNoZoom = {
    fictional: true,
    presets: [
      {
        id: 'CAM_X',
        name: 'x',
        position: [0, 0, 10],
        lookAt: [0, 0, 0],
        fov: 45,
        near: 1,
        far: 1000,
      },
    ],
  }
  check(
    'adversarial reject camera missing minDistance',
    !CameraPresetsFileSchema.safeParse(camNoZoom).success,
  )

  const bldNoFp = {
    fictional: true,
    centerSemantics: 'baseCenter',
    areaSemantics: 'footprint',
    buildings: [
      {
        id: 'BLD-OPS-01',
        name: 'x',
        zoneId: 'ZON-A',
        purpose: 'ops',
        floors: 8,
        areaM2: 100,
        footprintAreaM2: 100,
        grossFloorAreaM2: 800,
        cameraPresetId: 'CAM',
        center: [0, 0, 0],
        size: [10, 10, 10],
      },
    ],
  }
  check(
    'adversarial reject building missing footprint',
    !BuildingsFileSchema.safeParse(bldNoFp).success,
  )

  const badSiteKind = {
    ...campusRaw,
    siteFeatures: [
      ...(campusRaw.siteFeatures || []).slice(0, 7),
      {
        id: 'SIT-BAD',
        kind: 'not_a_real_kind',
        name: 'bad',
        bounds: { min: [0, 0, 0], max: [1, 1, 1] },
      },
    ],
  }
  check(
    'adversarial reject illegal site kind',
    !CampusSchema.safeParse(badSiteKind).success,
  )
}

// Parse once for procedural checks (shipped fixtures must pass Zod above)
const campus = CampusSchema.parse(campusRaw)
const buildingsFile = BuildingsFileSchema.parse(buildingsRaw)
const devicesFile = DevicesFileSchema.parse(devicesRaw)
const routesFile = RoutesFileSchema.parse(routesRaw)
const camerasFile = CameraPresetsFileSchema.parse(camerasRaw)
const scenario = ScenarioSchema.parse(scenarioRaw)
const alarmsFile = AlarmsFileSchema.parse(alarmsRaw)
const vehiclesFile = VehiclesFileSchema.parse(vehiclesRaw)
const energyFile = EnergyFileSchema.parse(energyRaw)

const buildings = buildingsFile.buildings
const devices = devicesFile.devices
const routes = routesFile.routes
const presets = camerasFile.presets
const aspect = camerasFile.aspect ?? 16 / 9

const ids = buildings.map((b) => b.id).sort()
check(
  '11 frozen buildings',
  ids.length === 11 && ids.every((id, i) => id === [...FROZEN_BUILDINGS].sort()[i]),
  ids.join(','),
)

const aabbs = buildings.map(aabb)
let overlap = false
for (let i = 0; i < aabbs.length; i++) {
  for (let j = i + 1; j < aabbs.length; j++) {
    const a = aabbs[i]
    const b = aabbs[j]
    if (a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY) {
      overlap = true
      console.log('overlap', a.id, b.id)
    }
  }
}
check('building AABB no overlap', !overlap)

const zoneBoxes = campus.zones.map((z) => ({
  id: z.id,
  minX: z.bounds.min[0],
  maxX: z.bounds.max[0],
  minY: z.bounds.min[1],
  maxY: z.bounds.max[1],
}))
const zoneOv: string[] = []
for (let i = 0; i < zoneBoxes.length; i++) {
  for (let j = i + 1; j < zoneBoxes.length; j++) {
    if (areaOverlap(zoneBoxes[i], zoneBoxes[j])) {
      zoneOv.push(`${zoneBoxes[i].id}∩${zoneBoxes[j].id}`)
    }
  }
}
check('zones exclusive no area overlap', zoneOv.length === 0, zoneOv.join(','))

// route cuts — required widthM (RC-INT-001: no ?? 6)
const cuts: string[] = []
for (const r of routes) {
  const half = r.widthM / 2 + 1.5
  for (let i = 0; i < r.controlPoints.length - 1; i++) {
    for (const a of aabbs) {
      if (segmentHitsAabb(r.controlPoints[i], r.controlPoints[i + 1], expand(a, half))) {
        cuts.push(`${r.id}~${a.id}@${i}`)
      }
    }
  }
}
check('route no building cut (halfWidth+1.5m)', cuts.length === 0, cuts.slice(0, 8).join(','))

const sharp: string[] = []
for (const r of routes) {
  const pts = r.controlPoints
  for (let i = 1; i < pts.length - 1; i++) {
    const deg = turnExteriorDeg(pts[i - 1], pts[i], pts[i + 1])
    if (deg > 150) sharp.push(`${r.id}@${i}:${deg.toFixed(1)}`)
  }
}
check('route no U-turn >150°', sharp.length === 0, sharp.join(','))

// RC-RTE-002 / RC-RTE-004: import product geometry SSOT (no local reimplementation drift)
const selfHits: string[] = []
for (const r of routes) {
  for (const h of routeSelfIntersections(r.controlPoints)) {
    selfHits.push(`${r.id}:${h.segI}×${h.segJ}`)
  }
}
check('route no non-adjacent self-intersection', selfHits.length === 0, selfHits.slice(0, 8).join(','))

const hardSiteKinds = new Set([
  'surface_parking',
  'charging',
  'pv_canopy',
  'water',
  'sunken_court',
  'loading_dock',
])
const allowPairs = new Set(
  (campus.siteCompatibility ?? []).map((c: { a: string; b: string }) =>
    [c.a, c.b].sort().join('|'),
  ),
)
const sweptBad: string[] = []
for (const r of routes) {
  const half = r.widthM / 2
  for (const f of campus.siteFeatures ?? []) {
    if (!hardSiteKinds.has(f.kind) || !f.bounds) continue
    const box = {
      minX: f.bounds.min[0],
      maxX: f.bounds.max[0],
      minY: f.bounds.min[1],
      maxY: f.bounds.max[1],
    }
    if (!polylineSweptCollidesAabb2(r.controlPoints, box, half)) continue
    const key = [r.id, f.id].sort().join('|')
    if (!allowPairs.has(key)) {
      const d = minDistancePolylineToAabb2(r.controlPoints, box)
      sweptBad.push(`${r.id}∩${f.id} d=${d.toFixed(2)}`)
    }
  }
}
check('route swept×hard site documented', sweptBad.length === 0, sweptBad.slice(0, 8).join(','))

const fire = routes.find((r) => r.id === 'RTE-FIRE-LOOP')
const closed =
  fire &&
  fire.controlPoints[0][0] === fire.controlPoints.at(-1)![0] &&
  fire.controlPoints[0][1] === fire.controlPoints.at(-1)![1]
check('fire loop closed', !!closed)

const routeIds = new Set(routes.map((r) => r.id))
let gateOk = true
for (const g of campus.gates) {
  if (!g.connectedRouteId) continue
  if (!routeIds.has(g.connectedRouteId)) {
    gateOk = false
    console.log('missing route', g.connectedRouteId)
    continue
  }
  const r = routes.find((x) => x.id === g.connectedRouteId)!
  const near = r.controlPoints.some(
    (p) => Math.hypot(p[0] - g.position[0], p[1] - g.position[1]) <= 25,
  )
  if (!near) {
    gateOk = false
    console.log('gate far', g.id, g.connectedRouteId)
  }
}
check('gates connected to route stubs', gateOk)

const bmap = Object.fromEntries(buildings.map((b) => [b.id, b]))
let floorBad = 0
let xyBad = 0
for (const d of devices) {
  const b = bmap[d.buildingId]
  if (!b) {
    floorBad++
    continue
  }
  const [L, W] = b.size
  const [cx, cy] = b.center
  const inFp =
    d.position[0] >= cx - L / 2 &&
    d.position[0] <= cx + L / 2 &&
    d.position[1] >= cy - W / 2 &&
    d.position[1] <= cy + W / 2
  if (d.placement === 'indoor') {
    if (d.floor < 1 || d.floor > b.floors) floorBad++
    if (!inFp) xyBad++
    const band = floorBand(b.floors, b.size[2], d.floor)
    if (d.position[2] < band.minZ - 0.5 || d.position[2] > band.maxZ + 0.5) floorBad++
  } else {
    if (d.floor !== 0) floorBad++
    if (inFp) xyBad++
    if (d.position[2] < 0 || d.position[2] > 4) floorBad++
  }
}
check('device floor/z bands', floorBad === 0, `bad=${floorBad}`)
check('device indoor XY in footprint', xyBad === 0, `bad=${xyBad}`)

check(
  'building baseCenter z=0',
  buildings.every((b) => b.center[2] === 0),
)
check('centerSemantics required', buildingsFile.centerSemantics === 'baseCenter')
check('positionSemantics required', devicesFile.positionSemantics === 'campusLocalMeters')
check('zoneSemantics required', campus.zoneSemantics === 'exclusive_admin')

function cornersInFrustumMargin(
  cam: {
    position: number[]
    lookAt: number[]
    fov: number
    near: number
    far: number
  },
  box: {
    minX: number
    maxX: number
    minY: number
    maxY: number
    minZ: number
    maxZ: number
  },
  aspectRatio = 16 / 9,
  margin = 0.05,
) {
  const eye = cam.position
  const tgt = cam.lookAt
  let fx = tgt[0] - eye[0]
  let fy = tgt[1] - eye[1]
  let fz = tgt[2] - eye[2]
  let n = Math.hypot(fx, fy, fz) || 1
  fx /= n
  fy /= n
  fz /= n
  let ux = 0
  let uy = 0
  let uz = 1
  if (Math.abs(fx * ux + fy * uy + fz * uz) > 0.95) {
    ux = 0
    uy = 1
    uz = 0
  }
  let rx = fy * uz - fz * uy
  let ry = fz * ux - fx * uz
  let rz = fx * uy - fy * ux
  n = Math.hypot(rx, ry, rz) || 1
  rx /= n
  ry /= n
  rz /= n
  ux = ry * fz - rz * fy
  uy = rz * fx - rx * fz
  uz = rx * fy - ry * fx
  n = Math.hypot(ux, uy, uz) || 1
  ux /= n
  uy /= n
  uz /= n
  const vFov = (cam.fov * Math.PI) / 180
  const tanV = Math.tan(vFov / 2)
  const tanH = tanV * aspectRatio
  const limit = 1 - margin
  const corners = [
    [box.minX, box.minY, box.minZ],
    [box.maxX, box.minY, box.minZ],
    [box.minX, box.maxY, box.minZ],
    [box.maxX, box.maxY, box.minZ],
    [box.minX, box.minY, box.maxZ],
    [box.maxX, box.minY, box.maxZ],
    [box.minX, box.maxY, box.maxZ],
    [box.maxX, box.maxY, box.maxZ],
  ]
  let inside = 0
  for (const c of corners) {
    const vx = c[0] - eye[0]
    const vy = c[1] - eye[1]
    const vz = c[2] - eye[2]
    const zCam = vx * fx + vy * fy + vz * fz
    if (zCam < cam.near || zCam > cam.far) continue
    const xCam = vx * rx + vy * ry + vz * rz
    const yCam = vx * ux + vy * uy + vz * uz
    const nx = xCam / (tanH * zCam)
    const ny = yCam / (tanV * zCam)
    if (Math.abs(nx) <= limit && Math.abs(ny) <= limit) inside++
  }
  return inside
}

const presetById = Object.fromEntries(presets.map((p) => [p.id, p]))
const frustumFails: string[] = []
for (const b of buildings) {
  const cam = presetById[b.cameraPresetId]
  if (!cam) {
    frustumFails.push(`${b.id}:no cam`)
    continue
  }
  const [L, W, H] = b.size
  const [cx, cy] = b.center
  const box = {
    minX: cx - L / 2,
    maxX: cx + L / 2,
    minY: cy - W / 2,
    maxY: cy + W / 2,
    minZ: 0,
    maxZ: H,
  }
  const n = cornersInFrustumMargin(cam, box, aspect, 0.05)
  if (n < 8) frustumFails.push(`${b.id}→${cam.id}:${n}/8`)
}
check('building frustum 8/8+5% margin', frustumFails.length === 0, frustumFails.join(','))

const ov = presetById.CAM_OVERVIEW
const campusBox = {
  minX: campus.bounds.min[0],
  maxX: campus.bounds.max[0],
  minY: campus.bounds.min[1],
  maxY: campus.bounds.max[1],
  minZ: 0,
  maxZ: 40,
}
const ovN = ov ? cornersInFrustumMargin(ov, campusBox, aspect, 0.05) : 0
check('CAM_OVERVIEW campus 8/8+5%', ovN === 8, `${ovN}/8`)

const eco = presetById.CAM_ECOLOGY
const zonE = campus.zones.find((z: { id: string }) => z.id === 'ZON-E')
const ecoBox = zonE
  ? {
      minX: zonE.bounds.min[0],
      maxX: zonE.bounds.max[0],
      minY: zonE.bounds.min[1],
      maxY: zonE.bounds.max[1],
      minZ: zonE.bounds.min[2] ?? 0,
      maxZ: zonE.bounds.max[2] ?? 30,
    }
  : null
const ecoN =
  eco && ecoBox ? cornersInFrustumMargin(eco, ecoBox, aspect, 0.05) : 0
check('CAM_ECOLOGY ZON-E 8/8+5%', ecoN === 8, `${ecoN}/8`)

function distToRoute(p: number[], pts: number[][]) {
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
    best = Math.min(best, Math.hypot(p[0] - (ax + abx * t), p[1] - (ay + aby * t)))
  }
  return best
}
const rmap = Object.fromEntries(routes.map((r) => [r.id, r]))
let vehBad = 0
for (const v of vehiclesFile.vehicles) {
  if (v.status !== 'moving' && v.status !== 'dispatched') continue
  const r = rmap[v.routeId ?? '']
  if (!r) {
    vehBad++
    continue
  }
  const half = r.widthM / 2 + 0.5
  if (distToRoute(v.position, r.controlPoints as number[][]) > half) vehBad++
}
check('active vehicles on route', vehBad === 0, `bad=${vehBad}`)

const charge = campus.siteFeatures.find((f) => f.id === 'SIT-CHARGE-01')
let chgBad = 0
if (charge?.bounds) {
  const box = {
    minX: charge.bounds.min[0],
    maxX: charge.bounds.max[0],
    minY: charge.bounds.min[1],
    maxY: charge.bounds.max[1],
  }
  for (const d of devices.filter((x) => x.type === 'charger')) {
    if (
      d.position[0] < box.minX ||
      d.position[0] > box.maxX ||
      d.position[1] < box.minY ||
      d.position[1] > box.maxY
    ) {
      chgBad++
    }
  }
} else chgBad = 99
check('chargers in SIT-CHARGE-01', chgBad === 0, `bad=${chgBad}`)

let areaOk = buildingsFile.areaSemantics === 'footprint'
for (const b of buildings) {
  if (Math.abs(b.areaM2 - b.footprintAreaM2) > 1e-6) areaOk = false
  if (Math.abs(b.footprintAreaM2 - b.size[0] * b.size[1]) > 1) areaOk = false
  if (Math.abs(b.grossFloorAreaM2 - b.footprintAreaM2 * b.floors) > 1) areaOk = false
}
check('areaSemantics footprint/GFA', areaOk)

const ingress = routes.find((r) => r.id === 'RTE-FIRE-INGRESS')
const evac = routes.find((r) => r.id === 'RTE-EVAC-ENE')
const fireEvt = scenario.events.find((e) => e.type === 'vehicle.dispatch')
check(
  'fire uses FIRE-INGRESS not EVAC',
  !!(fireEvt && fireEvt.payload?.routeId === 'RTE-FIRE-INGRESS' && ingress && evac),
)

const water = campus.siteFeatures.find((f) => f.kind === 'water')
const slow = routes.find((r) => r.id === 'RTE-SLOW')
let slowWater = 0
if (water?.bounds && slow) {
  const box = {
    minX: water.bounds.min[0],
    maxX: water.bounds.max[0],
    minY: water.bounds.min[1],
    maxY: water.bounds.max[1],
  }
  for (let i = 0; i < slow.controlPoints.length - 1; i++) {
    const a = slow.controlPoints[i]
    const b = slow.controlPoints[i + 1]
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1])
    for (let s = 0; s < 40; s++) {
      const t = (s + 0.5) / 40
      const x = a[0] + (b[0] - a[0]) * t
      const y = a[1] + (b[1] - a[1]) * t
      if (x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY) {
        slowWater += seg / 40
      }
    }
  }
}
check('RTE-SLOW not in water', slowWater < 0.5, `len=${slowWater.toFixed(2)}`)

function dpoly(p: number[], pts: number[][]) {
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
    best = Math.min(best, Math.hypot(p[0] - (ax + abx * t), p[1] - (ay + aby * t)))
  }
  return best
}
let shared = 0
if (ingress && evac) {
  const buf = (ingress.widthM + evac.widthM) / 2 + 2
  for (let i = 0; i < ingress.controlPoints.length - 1; i++) {
    const a = ingress.controlPoints[i]
    const b = ingress.controlPoints[i + 1]
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1])
    for (let s = 0; s < 40; s++) {
      const t = (s + 0.5) / 40
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
      if (dpoly(p, evac.controlPoints as number[][]) <= buf) shared += seg / 40
    }
  }
}
check('fire/evac shared corridor <40m', shared < 40, `shared=${shared.toFixed(1)}`)

const fireVeh = vehiclesFile.vehicles.find((v) => v.id === 'VEH-007')
check('VEH-007 idle until dispatch', !!(fireVeh && fireVeh.status === 'idle'))

const pedN = routes.filter((r) => r.kind === 'pedestrian').length
check('pedestrian routes >=2', pedN >= 2, String(pedN))

const visRoute = routes.find((r) => r.id === 'RTE-VISITOR-PARK')
const park = campus.siteFeatures.find((f) => f.id === 'SIT-PARK-01')
let visOk = false
if (visRoute && park?.bounds) {
  const e = visRoute.controlPoints.at(-1)!
  visOk =
    e[0] >= park.bounds.min[0] &&
    e[0] <= park.bounds.max[0] &&
    e[1] >= park.bounds.min[1] &&
    e[1] <= park.bounds.max[1]
}
check('visitor route ends in park', visOk)

const dock = campus.siteFeatures.find((f) => f.id === 'SIT-DOCK-LOG-01')
const logR = routes.find((r) => r.id === 'RTE-LOGISTICS')
let dockOk = false
if (logR && dock?.bounds) {
  const e = logR.controlPoints.at(-1)!
  dockOk =
    e[0] >= dock.bounds.min[0] &&
    e[0] <= dock.bounds.max[0] &&
    e[1] >= dock.bounds.min[1] &&
    e[1] <= dock.bounds.max[1]
}
check('logistics ends at dock', dockOk)

const d30 = energyFile.series.find((s) => s.granularity === '1d')
const pvOk =
  d30 &&
  d30.timeDirection === 'historical' &&
  d30.samples.every((s) => s.pvKw > 0) &&
  d30.originIso &&
  d30.referenceIso &&
  d30.originIso < d30.referenceIso
check('energy 30d historical PV nonzero', !!pvOk)

check('unzonedLandSemantics', campus.unzonedLandSemantics === 'public_row_and_landscape')
check(
  'camera zoom required',
  presets.every((p) => p.minDistance > 0 && p.maxDistance >= p.minDistance),
)

const byType: Record<string, number> = {}
for (const d of devices) byType[d.type] = (byType[d.type] || 0) + 1
check('devices 160', devices.length === 160)
check('camera 48', byType.camera === 48)
check('access 28', byType.access === 28)
check('hvac+power 24', (byType.hvac || 0) + (byType.power || 0) === 24)
check('fire 20', byType.fire === 20)
check('env 18', byType.env === 18)
check('charger 12', byType.charger === 12)
check('water 10', byType.water === 10)

const routine = alarmsFile.alarms.filter((a) => a.routine === true)
check('routine alarms ≥12', routine.length >= 12, String(routine.length))
check('vehicles 24', vehiclesFile.vehicles.length === 24)
const series = energyFile.series
const g5 = series.find((s) => s.granularity === '5min')
const g1h = series.find((s) => s.granularity === '1h')
const g1d = series.find((s) => s.granularity === '1d')
check('energy 5min 288', !!(g5 && g5.samples.length === 288))
check('energy 1h 168', !!(g1h && g1h.samples.length === 168))
check('energy 1d 30', !!(g1d && g1d.samples.length === 30))

const siteKinds = new Set(campus.siteFeatures.map((s) => s.kind))
for (const k of [
  'plaza',
  'water',
  'bridge',
  'surface_parking',
  'charging',
  'pv_canopy',
  'sunken_court',
] as const) {
  check(`site ${k}`, siteKinds.has(k))
}

const deviceIds = new Set(devices.map((d) => d.id))
const buildingIds = new Set(buildings.map((b) => b.id))
const alarmIds = new Set(alarmsFile.alarms.map((a) => a.id))
const vehicleIds = new Set(vehiclesFile.vehicles.map((v) => v.id))
const payloadBad: string[] = []
for (const e of scenario.events) {
  const p = e.payload || {}
  if (p.routeId && !routeIds.has(p.routeId)) payloadBad.push(`route ${p.routeId}`)
  if (p.deviceId && !deviceIds.has(p.deviceId)) payloadBad.push(`device ${p.deviceId}`)
  if (p.alarmId && !alarmIds.has(p.alarmId)) payloadBad.push(`alarm ${p.alarmId}`)
  if (p.vehicleId && !vehicleIds.has(p.vehicleId)) payloadBad.push(`vehicle ${p.vehicleId}`)
  if (p.buildingId && !buildingIds.has(p.buildingId)) payloadBad.push(`bld ${p.buildingId}`)
  if (Array.isArray(p.linkedDevices)) {
    for (const id of p.linkedDevices) {
      if (!deviceIds.has(id)) payloadBad.push(`linked ${id}`)
    }
  }
}
check('scenario payload refs', payloadBad.length === 0, payloadBad.join(','))

const failCount = checks.filter((c) => !c.ok).length
const report = {
  ok: failCount === 0,
  failCount,
  passCount: checks.filter((c) => c.ok).length,
  checks,
  remediation:
    '2026-07-27 P2 integration: product schemas.ts + geometry.ts SSOT for Zod and spatial gates',
  schemaSource: 'Web/src/data/schemas.ts',
  geometrySource: 'Web/src/data/geometry.ts',
}
mkdirSync(evidenceDir, { recursive: true })
const reportJson = JSON.stringify(report, null, 2) + '\n'
writeFileSync(join(evidenceDir, 'validate-report.json'), reportJson)
// Optional non-historical extra path only (env); never rewrite wave1.* artifacts.
if (extraReportPath) {
  mkdirSync(dirname(extraReportPath), { recursive: true })
  writeFileSync(extraReportPath, reportJson)
}
console.log('SUMMARY fails', failCount, 'passes', report.passCount)
process.exit(failCount === 0 ? 0 : 1)
