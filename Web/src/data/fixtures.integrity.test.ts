/**
 * GATE-P2 fixture integrity suite (post Codex re-verify remediation).
 * Exact geometry + floor/z semantics + §4.6 content contracts.
 */
import { describe, expect, it } from 'vitest'
import buildingsRaw from '../../public/data/buildings.json'
import camerasRaw from '../../public/data/camera-presets.json'
import campusRaw from '../../public/data/campus.json'
import devicesRaw from '../../public/data/devices.json'
import routesRaw from '../../public/data/routes.json'
import scenarioRaw from '../../public/data/scenario.json'
import alarmsRaw from '../../public/data/alarms.json'
import vehiclesRaw from '../../public/data/vehicles.json'
import energyRaw from '../../public/data/energy.json'
import {
  parseAlarmsFileOrThrow,
  parseBuildingsFileOrThrow,
  parseCameraPresetsFileOrThrow,
  parseCampusOrThrow,
  parseDevicesFileOrThrow,
  parseRoutesFileOrThrow,
  parseScenarioOrThrow,
  safeParseWithPath,
} from './parse'
import {
  AlarmsFileSchema,
  BuildingSchema,
  BuildingsFileSchema,
  CONTENT_SCALE_TARGETS,
  CameraPresetsFileSchema,
  CampusSchema,
  DEVICE_SCALE_TARGETS,
  DeviceSchema,
  DeviceTypeSchema,
  DevicesFileSchema,
  EnergyFileSchema,
  ROUTE_BUILDING_CLEARANCE_M,
  ROUTE_MAX_TURN_EXTERIOR_DEG,
  RoutesFileSchema,
  ScenarioSchema,
  VehiclesFileSchema,
  type BuildingsFile,
  type CameraPresetsFile,
  type Campus,
  type DevicesFile,
  type RoutesFile,
  type Scenario,
} from './schemas'
import {
  CAMERA_COMPOSITION_MIN_FILL,
  CAMERA_COVERAGE_MIN_CORNERS,
  CAMERA_COVERAGE_NDC_MARGIN,
  aabbsAreaOverlap2,
  aabbsOverlap2,
  aabbNdcExtents,
  buildingAabb2,
  buildingAabb3,
  buildingCoveredByCamera,
  campusBox3,
  countAabbCornersInFrustum,
  distancePointToPolyline2,
  floorZBand,
  minDistancePolylineToAabb2,
  pointInAabb2,
  pointInBuildingFootprint,
  polylineLengthInsideAabb2,
  polylineSweptCollidesAabb2,
  routeSelfIntersections,
  segmentIntersectsExpandedAabb2,
  sharedCorridorLength,
  sweptOverlapLengthAabb2,
  turnExteriorDeg,
  uncoveredLengthInside,
  zBelongsToFloor,
} from './geometry'
import {
  COORD_ADAPTER_ID,
  campusToThree,
  isCampusConvertedToThree,
  threeFrameFromCampusCamera,
} from './coordinates'
import { CAMERA_COVERAGE } from './schemas'
import { FROZEN_BUILDING_TWIN_IDS, FROZEN_ZONE_TWIN_IDS } from './twinId'
import { parseOrThrow } from './parse'

const campus: Campus = parseCampusOrThrow(campusRaw)
const buildingsFile: BuildingsFile = parseBuildingsFileOrThrow(buildingsRaw)
const devicesFile: DevicesFile = parseDevicesFileOrThrow(devicesRaw)
const routesFile: RoutesFile = parseRoutesFileOrThrow(routesRaw)
const camerasFile: CameraPresetsFile = parseCameraPresetsFileOrThrow(camerasRaw)
const scenario: Scenario = parseScenarioOrThrow(scenarioRaw)
const alarmsFile = parseAlarmsFileOrThrow(alarmsRaw)
const vehiclesFile = parseOrThrow(VehiclesFileSchema, vehiclesRaw, 'vehicles.json')
const energyFile = parseOrThrow(EnergyFileSchema, energyRaw, 'energy.json')

const buildings = buildingsFile.buildings
const devices = devicesFile.devices
const routes = routesFile.routes
const presets = camerasFile.presets
const aspect = camerasFile.aspect ?? 16 / 9

const aabbs = buildings.map((b) => buildingAabb2(b.id, b.center, b.size))
const buildingById = Object.fromEntries(buildings.map((b) => [String(b.id), b]))
const buildingIdSet = new Set(buildings.map((b) => String(b.id)))
const zoneIdSet = new Set(campus.zones.map((z) => String(z.id)))
const presetIdSet = new Set(presets.map((p) => p.id))
const deviceIdSet = new Set(devices.map((d) => String(d.id)))
const routeIdSet = new Set(routes.map((r) => String(r.id)))
const vehicleIdSet = new Set(vehiclesFile.vehicles.map((v) => String(v.id)))
const alarmIdSet = new Set(alarmsFile.alarms.map((a) => String(a.id)))
const gateIdSet = new Set(campus.gates.map((g) => String(g.id)))

// ---------------------------------------------------------------------------
// Happy path Zod
// ---------------------------------------------------------------------------

describe('GATE-P2 fixtures: happy-path Zod parse', () => {
  it('parses campus.json', () => {
    const r = safeParseWithPath(CampusSchema, campusRaw, 'campus.json')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.data.fictional).toBe(true)
      expect(r.data.bounds.widthM).toBe(1200)
      expect(r.data.zoneSemantics).toBe('exclusive_admin')
      expect(r.data.siteFeatures?.length).toBeGreaterThanOrEqual(8)
    }
  })

  it('parses buildings.json with baseCenter semantics', () => {
    const r = safeParseWithPath(BuildingsFileSchema, buildingsRaw, 'buildings.json')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.data.buildings).toHaveLength(11)
      expect(r.data.centerSemantics).toBe('baseCenter')
      for (const b of r.data.buildings) {
        expect(b.center[2]).toBe(0)
      }
    }
  })

  it('parses devices.json', () => {
    const r = safeParseWithPath(DevicesFileSchema, devicesRaw, 'devices.json')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.data.devices).toHaveLength(160)
  })

  it('parses routes / cameras / scenario', () => {
    expect(safeParseWithPath(RoutesFileSchema, routesRaw).ok).toBe(true)
    expect(safeParseWithPath(CameraPresetsFileSchema, camerasRaw).ok).toBe(true)
    expect(safeParseWithPath(ScenarioSchema, scenarioRaw).ok).toBe(true)
  })

  it('parses alarms / vehicles / energy (§4.6 content)', () => {
    expect(safeParseWithPath(AlarmsFileSchema, alarmsRaw).ok).toBe(true)
    expect(safeParseWithPath(VehiclesFileSchema, vehiclesRaw).ok).toBe(true)
    expect(safeParseWithPath(EnergyFileSchema, energyRaw).ok).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Negative cases
// ---------------------------------------------------------------------------

describe('GATE-P2 fixtures: negative Zod cases', () => {
  it('rejects missing building fields', () => {
    const r = BuildingSchema.safeParse({ id: 'BLD-OPS-01' })
    expect(r.success).toBe(false)
  })

  it('rejects duplicate building ids via set check pattern', () => {
    const ids = buildings.map((b) => b.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('rejects orphan device.buildingId', () => {
    expect(buildingIdSet.has('BLD-DOES-NOT-EXIST')).toBe(false)
  })

  it('rejects invalid device type enum', () => {
    expect(DeviceTypeSchema.safeParse('elevator').success).toBe(false)
    const r = DeviceSchema.safeParse({
      id: 'DEV-BAD-001',
      buildingId: 'BLD-OPS-01',
      type: 'elevator',
      status: 'online',
      position: [1, 2, 3],
    })
    expect(r.success).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Referential integrity
// ---------------------------------------------------------------------------

describe('GATE-P2 fixtures: referential integrity', () => {
  it('freezes exactly the 11 building twinIds', () => {
    expect([...buildings.map((b) => b.id)].sort()).toEqual([...FROZEN_BUILDING_TWIN_IDS].sort())
  })

  it('every building.zoneId exists in campus zones', () => {
    expect(buildings.filter((b) => !zoneIdSet.has(b.zoneId))).toEqual([])
  })

  it('campus zones include all five frozen zone ids', () => {
    for (const z of FROZEN_ZONE_TWIN_IDS) expect(zoneIdSet.has(z)).toBe(true)
    expect(campus.zones).toHaveLength(5)
  })

  it('every building.cameraPresetId exists', () => {
    expect(buildings.filter((b) => !presetIdSet.has(b.cameraPresetId))).toEqual([])
  })

  it('every device.buildingId exists', () => {
    expect(devices.filter((d) => !buildingIdSet.has(d.buildingId))).toEqual([])
  })

  it('device ids unique', () => {
    expect(deviceIdSet.size).toBe(devices.length)
  })

  it('scenario targetTwinIds exist in buildings or devices', () => {
    const known = new Set([...buildingIdSet, ...deviceIdSet])
    const orphans: string[] = []
    for (const e of scenario.events) {
      if (e.targetTwinId && !known.has(e.targetTwinId)) {
        orphans.push(`${e.at}:${e.type}:${e.targetTwinId}`)
      }
    }
    expect(orphans).toEqual([])
  })

  it('scenario payload twin refs resolve', () => {
    const bad: string[] = []
    const has = (set: Set<string>, id: unknown) => set.has(String(id))
    for (const e of scenario.events) {
      const p = e.payload
      if (p.routeId && !has(routeIdSet, p.routeId)) bad.push(`routeId ${p.routeId}`)
      if (p.presetId && !presetIdSet.has(String(p.presetId))) bad.push(`presetId ${p.presetId}`)
      if (p.deviceId && !has(deviceIdSet, p.deviceId)) bad.push(`deviceId ${p.deviceId}`)
      if (p.alarmId && !has(alarmIdSet, p.alarmId)) bad.push(`alarmId ${p.alarmId}`)
      if (p.buildingId && !has(buildingIdSet, p.buildingId)) bad.push(`buildingId ${p.buildingId}`)
      if (p.vehicleId && !has(vehicleIdSet, p.vehicleId)) bad.push(`vehicleId ${p.vehicleId}`)
      if (p.fromGate && !has(gateIdSet, p.fromGate)) bad.push(`fromGate ${p.fromGate}`)
      if (p.toBuilding && !has(buildingIdSet, p.toBuilding)) bad.push(`toBuilding ${p.toBuilding}`)
      if (Array.isArray(p.landmarks)) {
        for (const id of p.landmarks) {
          if (!has(buildingIdSet, id)) bad.push(`landmark ${id}`)
        }
      }
      if (Array.isArray(p.linkedDevices)) {
        for (const id of p.linkedDevices) {
          if (!has(deviceIdSet, id)) bad.push(`linkedDevice ${id}`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('vehicle routeIds resolve', () => {
    const bad = vehiclesFile.vehicles.filter(
      (v) => v.routeId && !routeIdSet.has(String(v.routeId)),
    )
    expect(bad).toEqual([])
  })

  it('alarm sourceTwinIds resolve to buildings or devices', () => {
    const known = new Set<string>([...buildingIdSet, ...deviceIdSet].map(String))
    const bad = alarmsFile.alarms.filter((a) => !known.has(String(a.sourceTwinId)))
    expect(bad).toEqual([])
  })

  it('gate connectedRouteIds resolve and touch gate position', () => {
    for (const g of campus.gates) {
      if (!g.connectedRouteId) continue
      expect(routeIdSet.has(String(g.connectedRouteId))).toBe(true)
      const r = routes.find((x) => x.id === g.connectedRouteId)!
      const near = r.controlPoints.some(
        (p) => Math.hypot(p[0] - g.position[0], p[1] - g.position[1]) <= 25,
      )
      expect(near, `${g.id} not near ${g.connectedRouteId}`).toBe(true)
    }
  })

  it('required camera presets present', () => {
    for (const id of [
      'CAM_OVERVIEW',
      'CAM_MAIN_GATE',
      'CAM_RESEARCH',
      'CAM_ENERGY',
      'CAM_LOGISTICS',
      'CAM_ECOLOGY',
      'CAM_PUBLIC',
    ]) {
      expect(presetIdSet.has(id)).toBe(true)
    }
  })
})

// ---------------------------------------------------------------------------
// Spatial + route geometry (exact)
// ---------------------------------------------------------------------------

describe('GATE-P2 fixtures: spatial contracts', () => {
  const { min, max } = campus.bounds

  it('building AABBs non-overlapping', () => {
    const overlaps: string[] = []
    for (let i = 0; i < aabbs.length; i++) {
      for (let j = i + 1; j < aabbs.length; j++) {
        if (aabbsOverlap2(aabbs[i], aabbs[j])) overlaps.push(`${aabbs[i].id}∩${aabbs[j].id}`)
      }
    }
    expect(overlaps).toEqual([])
  })

  it('zones exclusive_admin: no positive-area overlap', () => {
    const zoneBoxes = campus.zones.map((z) => ({
      id: z.id,
      minX: z.bounds.min[0],
      maxX: z.bounds.max[0],
      minY: z.bounds.min[1],
      maxY: z.bounds.max[1],
    }))
    const overlaps: string[] = []
    for (let i = 0; i < zoneBoxes.length; i++) {
      for (let j = i + 1; j < zoneBoxes.length; j++) {
        if (aabbsAreaOverlap2(zoneBoxes[i], zoneBoxes[j])) {
          overlaps.push(`${zoneBoxes[i].id}∩${zoneBoxes[j].id}`)
        }
      }
    }
    expect(overlaps).toEqual([])
  })

  it('buildings centers inside campus and host zone', () => {
    for (const b of buildings) {
      const [x, y] = b.center
      expect(x).toBeGreaterThanOrEqual(min[0])
      expect(x).toBeLessThanOrEqual(max[0])
      expect(y).toBeGreaterThanOrEqual(min[1])
      expect(y).toBeLessThanOrEqual(max[1])
      const z = campus.zones.find((zz) => zz.id === b.zoneId)!
      expect(x).toBeGreaterThanOrEqual(z.bounds.min[0])
      expect(x).toBeLessThanOrEqual(z.bounds.max[0])
      expect(y).toBeGreaterThanOrEqual(z.bounds.min[1])
      expect(y).toBeLessThanOrEqual(z.bounds.max[1])
    }
  })

  it('route points stay strictly inside campus bounds', () => {
    const oob: string[] = []
    for (const r of routes) {
      for (const p of r.controlPoints) {
        if (p[0] < min[0] || p[0] > max[0] || p[1] < min[1] || p[1] > max[1]) {
          oob.push(`${r.id}@[${p[0]},${p[1]}]`)
        }
      }
    }
    expect(oob).toEqual([])
  })

  it('no route centerline+halfWidth+clearance intersects building footprint', () => {
    const cuts: string[] = []
    for (const r of routes) {
      const half = r.widthM / 2 + ROUTE_BUILDING_CLEARANCE_M
      for (let i = 0; i < r.controlPoints.length - 1; i++) {
        const p1 = r.controlPoints[i]
        const p2 = r.controlPoints[i + 1]
        for (const a of aabbs) {
          if (segmentIntersectsExpandedAabb2(p1, p2, a, half)) {
            cuts.push(`${r.id}~${a.id}@seg${i}`)
          }
        }
      }
    }
    expect(cuts).toEqual([])
  })

  it('no sharp U-turn (exterior turn > max)', () => {
    const sharp: string[] = []
    for (const r of routes) {
      const pts = r.controlPoints
      for (let i = 1; i < pts.length - 1; i++) {
        const deg = turnExteriorDeg(pts[i - 1], pts[i], pts[i + 1])
        if (deg > ROUTE_MAX_TURN_EXTERIOR_DEG) {
          sharp.push(`${r.id}@v${i}:${deg.toFixed(1)}°`)
        }
      }
    }
    expect(sharp).toEqual([])
  })

  it('no non-adjacent route self-intersection (RC-RTE-002)', () => {
    const bad: string[] = []
    for (const r of routes) {
      const hits = routeSelfIntersections(r.controlPoints)
      for (const h of hits) {
        bad.push(`${r.id}:seg${h.segI}×seg${h.segJ}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('fire loop is closed continuous ring', () => {
    const fire = routes.find((r) => r.id === 'RTE-FIRE-LOOP')!
    const a = fire.controlPoints[0]
    const b = fire.controlPoints[fire.controlPoints.length - 1]
    expect(a[0]).toBe(b[0])
    expect(a[1]).toBe(b[1])
  })

  it('GEO-001 fire ring north is inset (not collinear with main for dual-width independence)', () => {
    const main = routes.find((r) => r.id === 'RTE-MAIN-LOOP')!
    const fire = routes.find((r) => r.id === 'RTE-FIRE-LOOP')!
    const mainNorthY = Math.max(...main.controlPoints.map((p) => p[1]))
    const fireNorthY = Math.max(...fire.controlPoints.map((p) => p[1]))
    // Independent 8 m fire width vs 12 m main requires nonzero north inset
    // (must clear main halfWidth 6 so dual widths are independently realizable).
    expect(fireNorthY).toBeLessThan(mainNorthY - (main.widthM / 2 + fire.widthM / 2))
    // No long collinear share on the main north edge y
    const fireOnMainNorth = fire.controlPoints.filter(
      (p) => Math.abs(p[1] - mainNorthY) < 0.5,
    )
    expect(fireOnMainNorth.length).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Floor / Z semantics
// ---------------------------------------------------------------------------

describe('GATE-P2 fixtures: floor, placement, XY semantics', () => {
  it('building centers are baseCenter (z=0)', () => {
    for (const b of buildings) expect(b.center[2]).toBe(0)
  })

  it('required semantics tags present', () => {
    expect(buildingsFile.centerSemantics).toBe('baseCenter')
    expect(devicesFile.positionSemantics).toBe('campusLocalMeters')
    expect(campus.zoneSemantics).toBe('exclusive_admin')
    expect(campus.siteFeatures.length).toBeGreaterThanOrEqual(8)
  })

  it('device floor within building floors (no implicit roof floors+1)', () => {
    const bad: string[] = []
    for (const d of devices) {
      const b = buildingById[d.buildingId]
      if (!b) continue
      if (d.placement === 'indoor' && (d.floor < 1 || d.floor > b.floors)) {
        bad.push(`${d.id} indoor floor ${d.floor} not in 1..${b.floors}`)
      }
      if (d.placement === 'outdoor' && d.floor !== 0) {
        bad.push(`${d.id} outdoor floor ${d.floor}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('indoor devices XY strictly inside host footprint', () => {
    const bad: string[] = []
    for (const d of devices) {
      if (d.placement !== 'indoor') continue
      const b = buildingById[d.buildingId]
      if (!pointInBuildingFootprint(d.position, b.center, b.size, 0)) {
        bad.push(`${d.id} outside ${b.id}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('outdoor devices XY outside host footprint', () => {
    const bad: string[] = []
    for (const d of devices) {
      if (d.placement !== 'outdoor') continue
      const b = buildingById[d.buildingId]
      if (pointInBuildingFootprint(d.position, b.center, b.size, 0.1)) {
        bad.push(`${d.id} still inside ${b.id}`)
      }
    }
    expect(bad).toEqual([])
  })

  it('device absolute Z matches declared floor band', () => {
    const bad: string[] = []
    for (const d of devices) {
      const b = buildingById[d.buildingId]
      if (!b) continue
      if (d.placement === 'outdoor' || d.floor === 0) {
        if (d.position[2] < 0 || d.position[2] > 4) bad.push(`${d.id} outdoor z=${d.position[2]}`)
        continue
      }
      if (!zBelongsToFloor(d.position[2], b.floors, b.size[2], d.floor, 0.5)) {
        bad.push(`${d.id} z=${d.position[2]} floor=${d.floor}`)
      }
    }
    expect(bad).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Camera frustum coverage (DEC-006: 8/8 + 5% NDC margin)
// ---------------------------------------------------------------------------

describe('GATE-P2 fixtures: camera frustum coverage', () => {
  const presetById = Object.fromEntries(presets.map((p) => [p.id, p]))
  const minC = CAMERA_COVERAGE.minCorners
  const margin = CAMERA_COVERAGE.ndcMargin

  it(`each building has ${minC}/8 corners in mapped preset with ${margin} NDC margin`, () => {
    const fails: string[] = []
    for (const b of buildings) {
      const cam = presetById[b.cameraPresetId]
      if (!cam) {
        fails.push(`${b.id}: missing preset`)
        continue
      }
      const box = buildingAabb3(b.id, b.center, b.size)
      const r = countAabbCornersInFrustum(cam, box, aspect, margin)
      if (r.inside < minC) {
        fails.push(`${b.id}→${cam.id}: ${r.inside}/8`)
      }
    }
    expect(fails).toEqual([])
  })

  it('CAM_OVERVIEW covers campus box with 8/8 + margin', () => {
    const cam = presetById['CAM_OVERVIEW']
    const box = campusBox3(campus.bounds.min, campus.bounds.max)
    const mid = { ...box, maxZ: 40 }
    const r = countAabbCornersInFrustum(cam, mid, aspect, margin)
    expect(r.inside, `overview ${r.inside}/8`).toBe(8)
  })

  it('buildingCoveredByCamera helper uses DEC-006 defaults', () => {
    expect(CAMERA_COVERAGE_MIN_CORNERS).toBe(8)
    expect(CAMERA_COVERAGE_NDC_MARGIN).toBe(0.05)
    for (const b of buildings) {
      const cam = presetById[b.cameraPresetId]
      expect(buildingCoveredByCamera(cam, b, minC, aspect, margin)).toBe(true)
    }
  })

  it('CAM_ECOLOGY covers ZON-E AABB 8/8 + 5% NDC (RC-CAM-001)', () => {
    const cam = presetById['CAM_ECOLOGY']
    const zone = campus.zones.find((z) => z.id === 'ZON-E')!
    const box = campusBox3(zone.bounds.min, zone.bounds.max, 'ZON-E')
    const r = countAabbCornersInFrustum(cam, box, aspect, margin)
    expect(r.inside, `CAM_ECOLOGY×ZON-E ${r.inside}/8`).toBe(8)
  })

  it('building→preset composition fillScore ≥ min band (RC-CAM-002)', () => {
    const weak: string[] = []
    for (const b of buildings) {
      const cam = presetById[b.cameraPresetId]
      const box = buildingAabb3(b.id, b.center, b.size)
      const e = aabbNdcExtents(cam, box, aspect, margin)
      if (e.inside < 8 || e.fillScore < CAMERA_COMPOSITION_MIN_FILL) {
        weak.push(
          `${b.id}→${cam.id}: inside=${e.inside} fill=${e.fillScore.toFixed(3)} (span ${e.spanX.toFixed(3)}×${e.spanY.toFixed(3)})`,
        )
      }
    }
    expect(weak).toEqual([])
  })

  it('fixture cameras convert through shared adapter (RC-COORD-003)', () => {
    expect(COORD_ADAPTER_ID).toBe('campusZUp_to_threeYUp_v1')
    const top = presetById['CAM_TOP']
    const frame = threeFrameFromCampusCamera(top)
    expect(frame.position[1]).toBe(top.position[2]) // eye height on Three Y
    expect(isCampusConvertedToThree(top.position, frame.position)).toBe(true)
    expect(isCampusConvertedToThree(top.position, top.position)).toBe(false)
    // RT2-COORD-001: CAM_TOP must export non-parallel Three up
    expect(frame.up).toBeDefined()
    expect(Math.abs(frame.up[1])).toBeLessThanOrEqual(0.5)
    // OPS known anchor
    const ops = buildings.find((b) => b.id === 'BLD-OPS-01')!
    expect(campusToThree(ops.center)).toEqual([420, 0, -200])
  })
})

// ---------------------------------------------------------------------------
// Vehicles on routes
// ---------------------------------------------------------------------------

describe('GATE-P2 fixtures: vehicle route placement', () => {
  const routeMap = Object.fromEntries(routes.map((r) => [r.id, r]))

  it('moving/dispatched vehicles lie on assigned route within half-width', () => {
    const bad: string[] = []
    for (const v of vehiclesFile.vehicles) {
      if (v.status !== 'moving' && v.status !== 'dispatched') continue
      const r = routeMap[String(v.routeId)]
      if (!r) {
        bad.push(`${v.id} missing route`)
        continue
      }
      const half = r.widthM / 2 + 0.5
      const d = distancePointToPolyline2(v.position, r.controlPoints)
      if (d > half) bad.push(`${v.id} dist=${d.toFixed(2)} > ${half}`)
    }
    expect(bad).toEqual([])
  })

  it('all vehicles (incl idle) are near their route (half-width + 2m slack)', () => {
    const bad: string[] = []
    for (const v of vehiclesFile.vehicles) {
      const r = routeMap[String(v.routeId)]
      if (!r) continue
      const max = r.widthM / 2 + 2
      const d = distancePointToPolyline2(v.position, r.controlPoints)
      if (d > max) bad.push(`${v.id} dist=${d.toFixed(2)}`)
    }
    expect(bad).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// Site feature compatibility
// ---------------------------------------------------------------------------

describe('GATE-P2 fixtures: site features + route co-location', () => {
  function featBox(f: { bounds?: { min: number[]; max: number[] }; id: string }) {
    if (!f.bounds) return null
    return {
      id: f.id,
      minX: f.bounds.min[0],
      maxX: f.bounds.max[0],
      minY: f.bounds.min[1],
      maxY: f.bounds.max[1],
    }
  }

  const allowPairs = new Set(
    (campus.siteCompatibility ?? []).map((c) => [c.a, c.b].sort().join('|')),
  )

  it('no undocumented positive-area siteFeature overlaps', () => {
    const feats = campus.siteFeatures
    const overlaps: string[] = []
    for (let i = 0; i < feats.length; i++) {
      for (let j = i + 1; j < feats.length; j++) {
        const A = featBox(feats[i])
        const B = featBox(feats[j])
        if (!A || !B) continue
        if (!aabbsAreaOverlap2(A, B)) continue
        const key = [A.id, B.id].sort().join('|')
        if (allowPairs.has(key)) continue
        overlaps.push(key)
      }
    }
    expect(overlaps).toEqual([])
  })

  it('route centerline×siteFeature intersections are listed in siteCompatibility', () => {
    // kinds that must not be crossed unless allowed
    const hardKinds = new Set([
      'surface_parking',
      'charging',
      'pv_canopy',
      'water',
      'sunken_court',
      'loading_dock',
    ])
    const softKinds = new Set(['plaza']) // paved driveable — must still be listed
    const bad: string[] = []
    for (const r of routes) {
      for (const f of campus.siteFeatures) {
        const box = featBox(f)
        if (!box) continue
        if (!hardKinds.has(f.kind) && !softKinds.has(f.kind)) continue
        const len = polylineLengthInsideAabb2(r.controlPoints, box)
        if (len < 0.5) continue
        const key = [r.id, f.id].sort().join('|')
        if (!allowPairs.has(key)) {
          bad.push(`${r.id}∩${f.id} len=${len.toFixed(1)}`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('hard sites use swept halfWidth collision, not centerline alone (RC-RTE-004)', () => {
    const hardKinds = new Set([
      'surface_parking',
      'charging',
      'pv_canopy',
      'water',
      'sunken_court',
      'loading_dock',
    ])
    const bad: string[] = []
    for (const r of routes) {
      const half = r.widthM / 2
      for (const f of campus.siteFeatures) {
        if (!hardKinds.has(f.kind)) continue
        const box = featBox(f)
        if (!box) continue
        if (!polylineSweptCollidesAabb2(r.controlPoints, box, half)) continue
        const key = [r.id, f.id].sort().join('|')
        if (!allowPairs.has(key)) {
          const d = minDistancePolylineToAabb2(r.controlPoints, box)
          bad.push(`${r.id}∩${f.id} swept d=${d.toFixed(2)} half=${half}`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('siteCompatibility entries describe real nonzero co-location when relation is crosses/over', () => {
    const bad: string[] = []
    for (const c of campus.siteCompatibility ?? []) {
      if (c.relation !== 'crosses' && c.relation !== 'over' && c.relation !== 'contains') {
        continue
      }
      const route = routes.find((r) => r.id === c.a || r.id === c.b)
      const feat = campus.siteFeatures.find((f) => f.id === c.a || f.id === c.b)
      if (route && feat?.bounds) {
        const box = featBox(feat)!
        const half = route.widthM / 2
        // Prefer swept measure; fall back to centerline length
        const swept = sweptOverlapLengthAabb2(route.controlPoints, box, half)
        const len = polylineLengthInsideAabb2(route.controlPoints, box)
        if (swept < 0.5 && len < 0.5) {
          bad.push(`${c.a}|${c.b} relation=${c.relation} swept=${swept.toFixed(2)} len=${len.toFixed(2)}`)
        }
      }
    }
    expect(bad).toEqual([])
  })

  it('no route centerline wades uncovered water (boardwalk must cover full water span)', () => {
    const water = campus.siteFeatures.find((f) => f.kind === 'water')
    const covers = campus.siteFeatures.filter(
      (f) =>
        f.id.includes('BOARDWALK') ||
        (f.kind === 'bridge' && f.meta && String(f.meta.over ?? '').includes('WATER')),
    )
    if (!water?.bounds) return
    const waterBox = featBox(water)!
    const coverBoxes = covers.map((c) => featBox(c)!).filter(Boolean)
    const bad: string[] = []
    for (const r of routes) {
      const inside = polylineLengthInsideAabb2(r.controlPoints, waterBox)
      if (inside <= 0.5) continue
      if (coverBoxes.length === 0) {
        bad.push(`${r.id} enters water without boardwalk len=${inside.toFixed(1)}`)
        continue
      }
      // require every water sample to fall in some boardwalk cover
      let uncovered = inside
      for (const cov of coverBoxes) {
        const u = uncoveredLengthInside(r.controlPoints, waterBox, cov)
        uncovered = Math.min(uncovered, u.uncovered)
      }
      if (uncovered > 0.5) {
        bad.push(`${r.id} waterInside=${inside.toFixed(1)} uncovered=${uncovered.toFixed(1)}`)
      }
    }
    // Current design: RTE-SLOW diverted west of water (zero entry)
    const slow = routes.find((r) => r.id === 'RTE-SLOW')!
    const slowInWater = polylineLengthInsideAabb2(slow.controlPoints, waterBox)
    expect(slowInWater, `RTE-SLOW in water ${slowInWater}`).toBeLessThan(0.5)
    expect(bad).toEqual([])
  })

  it('all charger devices lie inside SIT-CHARGE-01', () => {
    const site = campus.siteFeatures.find((f) => f.id === 'SIT-CHARGE-01')!
    const box = featBox(site)!
    const chargers = devices.filter((d) => d.type === 'charger')
    expect(chargers).toHaveLength(12)
    const outside = chargers.filter((d) => !pointInAabb2(d.position, box))
    expect(outside.map((d) => d.id)).toEqual([])
    expect(site.meta?.stalls).toBe(24)
    expect(site.meta?.chargerDeviceCount).toBe(12)
  })
})

describe('GATE-P2 fixtures: scenario route direction', () => {
  it('fire and people use physically separate corridors (not reverse collinear)', () => {
    const ingress = routes.find((r) => r.id === 'RTE-FIRE-INGRESS')!
    const evac = routes.find((r) => r.id === 'RTE-EVAC-ENE')!
    const half = (ingress.widthM + evac.widthM) / 2 + 2
    const shared = sharedCorridorLength(
      ingress.controlPoints,
      evac.controlPoints,
      half,
    )
    // allow brief terminal meet near energy/gate, not long reverse co-use
    expect(shared, `shared corridor ${shared}m`).toBeLessThan(40)
  })

  it('RT3 emergency story: acknowledge, broadcast, linked camera on ENE, severity end-state', () => {
    const types = scenario.events.map((e) => e.type)
    expect(types).toContain('alarm.acknowledge')
    expect(types.some((t) => t.startsWith('broadcast'))).toBe(true)
    const ack = scenario.events.find((e) => e.type === 'alarm.acknowledge')!
    expect(ack.at).toBeGreaterThanOrEqual(160)
    expect(ack.at).toBeLessThan(200)
    expect(ack.payload.alarmId).toBe('ALM-ENE-SMOKE-01')
    const broadcast = scenario.events.find((e) => e.type.startsWith('broadcast'))!
    expect(broadcast.at).toBeGreaterThanOrEqual(200)
    expect(broadcast.at).toBeLessThanOrEqual(260)
    const summary = scenario.events.find((e) => e.type === 'summary.ready')!
    const linked = summary.payload.linkedDevices as string[]
    expect(linked).toContain('DEV-CAM-008')
    expect(linked).not.toContain('DEV-CAM-001')
    const cam = devices.find((d) => d.id === 'DEV-CAM-008')!
    expect(cam.buildingId).toBe('BLD-ENE-01')
    // Replay severity for smoke alarm → final severity matches fixture
    let sev = 0
    for (const e of scenario.events) {
      if (
        (e.type === 'alarm.raise' || e.type === 'alarm.downgrade') &&
        e.payload.alarmId === 'ALM-ENE-SMOKE-01' &&
        typeof e.payload.severity === 'number'
      ) {
        sev = e.payload.severity
      }
    }
    const smoke = alarmsFile.alarms.find((a) => a.id === 'ALM-ENE-SMOKE-01')!
    expect(smoke.severity).toBe(sev)
    expect(smoke.status).toBe('resolved')
  })

  it('fire dispatch uses ingress; VEH-007 starts idle until event', () => {
    const dispatch = scenario.events.find((e) => e.type === 'vehicle.dispatch')
    expect(dispatch).toBeTruthy()
    expect(dispatch!.at).toBe(210)
    expect(dispatch!.payload.routeId).toBe('RTE-FIRE-INGRESS')
    expect(dispatch!.payload.direction).toBe('forward')
    expect(dispatch!.payload.startAtRouteEnd).toBe('start')
    expect(dispatch!.payload.fromGate).toBe('GAT-MAIN-01')
    expect(dispatch!.payload.toBuilding).toBe('BLD-ENE-01')
    expect(dispatch!.payload.vehicleId).toBe('VEH-007')

    const ingress = routes.find((r) => r.id === 'RTE-FIRE-INGRESS')!
    const evac = routes.find((r) => r.id === 'RTE-EVAC-ENE')!
    expect(ingress.oneWay).toBe(true)
    expect(evac.oneWay).toBe(true)

    const gate = campus.gates.find((g) => g.id === 'GAT-MAIN-01')!
    const ene = buildingById['BLD-ENE-01']
    const start = ingress.controlPoints[0]
    const end = ingress.controlPoints[ingress.controlPoints.length - 1]
    expect(Math.hypot(start[0] - gate.position[0], start[1] - gate.position[1])).toBeLessThan(5)
    expect(Math.hypot(end[0] - ene.center[0], end[1] - ene.center[1])).toBeLessThan(80)

    const eStart = evac.controlPoints[0]
    const eEnd = evac.controlPoints[evac.controlPoints.length - 1]
    expect(Math.hypot(eStart[0] - ene.center[0], eStart[1] - ene.center[1])).toBeLessThan(80)
    expect(Math.hypot(eEnd[0] - gate.position[0], eEnd[1] - gate.position[1])).toBeLessThan(30)

    const veh = vehiclesFile.vehicles.find((v) => v.id === 'VEH-007')!
    expect(veh.routeId).toBe('RTE-FIRE-INGRESS')
    expect(veh.status).toBe('idle') // staged; dispatch only at t=210
    expect(Math.hypot(veh.position[0] - start[0], veh.position[1] - start[1])).toBeLessThan(2)
  })

  it('visitor route reaches visitor parking; logistics reaches dock', () => {
    const visitors = vehiclesFile.vehicles.filter((v) => v.kind === 'visitor')
    expect(visitors.length).toBe(8)
    for (const v of visitors) {
      expect(v.routeId).toBe('RTE-VISITOR-PARK')
    }
    const park = campus.siteFeatures.find((f) => f.id === 'SIT-PARK-01')!
    const visRoute = routes.find((r) => r.id === 'RTE-VISITOR-PARK')!
    const end = visRoute.controlPoints[visRoute.controlPoints.length - 1]
    expect(
      pointInAabb2(end, {
        minX: park.bounds!.min[0],
        maxX: park.bounds!.max[0],
        minY: park.bounds!.min[1],
        maxY: park.bounds!.max[1],
      }),
    ).toBe(true)

    const dock = campus.siteFeatures.find((f) => f.id === 'SIT-DOCK-LOG-01')!
    const logRoute = routes.find((r) => r.id === 'RTE-LOGISTICS')!
    const lend = logRoute.controlPoints[logRoute.controlPoints.length - 1]
    expect(
      pointInAabb2(lend, {
        minX: dock.bounds!.min[0],
        maxX: dock.bounds!.max[0],
        minY: dock.bounds!.min[1],
        maxY: dock.bounds!.max[1],
      }),
    ).toBe(true)

    const ped = routes.filter((r) => r.kind === 'pedestrian')
    expect(ped.length).toBeGreaterThanOrEqual(2)
  })
})

describe('GATE-P2 fixtures: area semantics + floor helper contract', () => {
  it('areaSemantics footprint: areaM2 = footprint, GFA = footprint×floors', () => {
    expect(buildingsFile.areaSemantics).toBe('footprint')
    for (const b of buildings) {
      expect(b.areaM2).toBe(b.footprintAreaM2)
      expect(Math.abs(b.footprintAreaM2 - b.size[0] * b.size[1])).toBeLessThan(1)
      expect(Math.abs(b.grossFloorAreaM2 - b.footprintAreaM2 * b.floors)).toBeLessThan(1)
    }
  })

  it('floorZBand rejects floors+1 (no implicit roof)', () => {
    expect(() => floorZBand(2, 16, 3)).toThrow(/invalid/)
    expect(floorZBand(2, 16, 1).minZ).toBe(0)
    expect(floorZBand(2, 16, 2).maxZ).toBe(16)
  })
})

// ---------------------------------------------------------------------------
// Device scale + content scale
// ---------------------------------------------------------------------------

describe('GATE-P2 fixtures: device scale §4.6', () => {
  const byType = devices.reduce<Record<string, number>>((acc, d) => {
    acc[d.type] = (acc[d.type] ?? 0) + 1
    return acc
  }, {})

  it('total devices = 160', () => {
    expect(devices.length).toBe(DEVICE_SCALE_TARGETS.total)
  })
  it('camera = 48', () => expect(byType.camera).toBe(48))
  it('access = 28', () => expect(byType.access).toBe(28))
  it('hvac + power = 24', () => {
    expect((byType.hvac ?? 0) + (byType.power ?? 0)).toBe(24)
  })
  it('fire = 20', () => expect(byType.fire).toBe(20))
  it('env = 18', () => expect(byType.env).toBe(18))
  it('charger = 12', () => expect(byType.charger).toBe(12))
  it('water = 10', () => expect(byType.water).toBe(10))
})

describe('GATE-P2 fixtures: content scale §4.6', () => {
  it('24 vehicles', () => {
    expect(vehiclesFile.vehicles).toHaveLength(CONTENT_SCALE_TARGETS.vehicles)
  })
  it('≥12 routine alarms', () => {
    const routine = alarmsFile.alarms.filter((a) => a.routine === true)
    expect(routine.length).toBeGreaterThanOrEqual(CONTENT_SCALE_TARGETS.routineAlarmsMin)
  })
  it('energy series today/7d/30d sample counts + historical semantics', () => {
    const byG = Object.fromEntries(energyFile.series.map((s) => [s.granularity, s]))
    expect(byG['5min'].samples.length).toBe(CONTENT_SCALE_TARGETS.energyTodaySamples)
    expect(byG['1h'].samples.length).toBe(CONTENT_SCALE_TARGETS.energy7dSamples)
    expect(byG['1d'].samples.length).toBe(CONTENT_SCALE_TARGETS.energy30dSamples)
    for (const s of energyFile.series) {
      expect(s.samples.length).toBe(s.sampleCount)
      expect(s.referenceIso).toBeTruthy()
      expect(s.window).toBeTruthy()
      expect(s.timeDirection).toBeTruthy()
      // uniform step
      if (s.samples.length >= 2) {
        const step = s.samples[1].tMin - s.samples[0].tMin
        expect(step).toBeGreaterThan(0)
        for (let i = 1; i < s.samples.length; i++) {
          expect(s.samples[i].tMin - s.samples[i - 1].tMin).toBe(step)
        }
      }
    }
    // historical windows look back from reference (origin before reference for 7d/30d)
    expect(byG['1h'].timeDirection).toBe('historical')
    expect(byG['1d'].timeDirection).toBe('historical')
    expect(byG['1h'].originIso < byG['1h'].referenceIso).toBe(true)
    expect(byG['1d'].originIso < byG['1d'].referenceIso).toBe(true)
    // 30d daily PV must not be all-zero midnight trap
    const pvNonzero = byG['1d'].samples.filter((s) => s.pvKw > 0).length
    expect(pvNonzero).toBe(byG['1d'].samples.length)
    expect(byG['1d'].samples.some((s) => s.pvKw > 30)).toBe(true)
  })

  it('RT3-BS-004 PV is zero outside daylight hours for 5min/1h series', () => {
    for (const s of energyFile.series) {
      if (s.granularity === '1d') continue
      const night = s.samples.filter((sample) => {
        const hour = (sample.tMin / 60) % 24
        return (hour < 6 || hour >= 18) && sample.pvKw > 0
      })
      expect(night, `${s.id} night PV samples`).toHaveLength(0)
    }
  })

  it('site features include plaza water bridges parking charge pv', () => {
    const kinds = new Set((campus.siteFeatures ?? []).map((s) => s.kind))
    for (const k of [
      'plaza',
      'sunken_court',
      'bridge',
      'water',
      'surface_parking',
      'charging',
      'pv_canopy',
    ] as const) {
      expect(kinds.has(k)).toBe(true)
    }
    const bridges = (campus.siteFeatures ?? []).filter((s) => s.kind === 'bridge')
    expect(bridges.length).toBeGreaterThanOrEqual(2)
  })
})
