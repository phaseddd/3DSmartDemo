/**
 * GATE-P2 Zod 4 entity schemas for Horizon Park / 华辰智造智慧园区.
 *
 * Product intent: Plan/PRODUCT.md. Runtime semantics: this file plus P2 fixtures,
 * Plan/ARCHITECTURE.md and the durable decisions in Plan/DECISIONS.md.
 *
 * Coordinate contract (frozen):
 * - Campus-local meters; 1 unit = 1 m.
 * - Origin SW [0,0,0]; +X east, +Y north, +Z up (Blender).
 * - Building.center is **baseCenter** (footprint centroid on ground); center.z = 0.
 * - Building.size = [lengthX, widthY, heightZ] meters.
 * - Device.position is full campus-local XYZ (not floor-local).
 * - Device.floor is 1-based storey when indoor; z must fall in that storey band
 *   (height/floors). floor omitted or 0 = outdoor/ground-level.
 *
 * Module boundary: data/ only — no R3F, Blender, or view UI imports.
 */
import { z } from 'zod'
import { FrozenBuildingTwinIdSchema, FrozenZoneTwinIdSchema, TwinIdSchema } from './twinId'

// ---------------------------------------------------------------------------
// Shared primitives
// ---------------------------------------------------------------------------

/** Local meters Vec3: [x, y, z]. */
export const Vec3Schema = z.tuple([z.number(), z.number(), z.number()])
export type Vec3 = z.infer<typeof Vec3Schema>

/** Ground-plane point [x, y] in local meters (footprint rings). */
export const Vec2Schema = z.tuple([z.number(), z.number()])
export type Vec2 = z.infer<typeof Vec2Schema>

/** Every fixture root must declare the product's fictional-data boundary. */
export const FictionalFlagSchema = z.literal(true)

// ---------------------------------------------------------------------------
// Building (GATE-P2 runtime and layout contract)
// ---------------------------------------------------------------------------

/** Max allowed |ring AABB − center±size/2| mismatch (m). */
const FOOTPRINT_AABB_EPS_M = 0.5

/**
 * Building twin entity.
 * Layout: baseCenter + size (L×W×H m). Required footprint ring.
 * MUT-BLD-001/002 / RC-BLD-001: positive extents, ground center.z=0, ring↔AABB.
 */
export const BuildingSchema = z
  .object({
    id: TwinIdSchema,
    name: z.string().min(1),
    zoneId: TwinIdSchema,
    purpose: z.string().min(1),
    floors: z.number().int().positive(),
    /**
     * Alias of footprintAreaM2 when areaSemantics is "footprint".
     * Do NOT treat as gross floor area for multi-storey buildings.
     */
    areaM2: z.number().positive(),
    /** Ground footprint L×W (m²). */
    footprintAreaM2: z.number().positive(),
    /** Approximate GFA = footprintAreaM2 × floors (fictional demo scale). */
    grossFloorAreaM2: z.number().positive(),
    cameraPresetId: z.string().min(1),
    /**
     * **baseCenter** — footprint centroid on ground plane.
     * z MUST be ground elevation (normally 0). NOT geometric volume centroid
     * (which would bury half the mesh if used as object origin in P3).
     */
    center: Vec3Schema,
    /**
     * Footprint extents: [length along X, width along Y, total height Z] meters.
     * Aligned to §2.3 reference dimensions (tolerance ±10%). All components > 0.
     */
    size: Vec3Schema,
    /**
     * Required ground polygon [x,y][] (CCW preferred). Layout renderer and
     * blockout scripts depend on this field.
     */
    footprint: z.array(Vec2Schema).min(4),
    /** Interaction tier for UI (optional contract extension). */
    interaction: z.enum(['hero', 'selectable', 'hotspot']).optional(),
  })
  .superRefine((b, ctx) => {
    // MUT-BLD-001: physical extents must be positive (esp. heightZ).
    for (let i = 0; i < 3; i++) {
      if (!(b.size[i] > 0)) {
        ctx.addIssue({
          code: 'custom',
          message: `size[${i}] must be positive (got ${b.size[i]})`,
          path: ['size', i],
        })
      }
    }
    // MUT-BLD-002: baseCenter z must be ground elevation 0.
    if (b.center[2] !== 0) {
      ctx.addIssue({
        code: 'custom',
        message: `center.z must be 0 (baseCenter on ground); got ${b.center[2]}`,
        path: ['center', 2],
      })
    }
    // RC-BLD-001: footprint ring AABB must match center ± size/2.
    if (b.footprint.length >= 4 && b.size[0] > 0 && b.size[1] > 0) {
      let rMinX = Infinity
      let rMaxX = -Infinity
      let rMinY = Infinity
      let rMaxY = -Infinity
      for (const [x, y] of b.footprint) {
        if (x < rMinX) rMinX = x
        if (x > rMaxX) rMaxX = x
        if (y < rMinY) rMinY = y
        if (y > rMaxY) rMaxY = y
      }
      const eMinX = b.center[0] - b.size[0] / 2
      const eMaxX = b.center[0] + b.size[0] / 2
      const eMinY = b.center[1] - b.size[1] / 2
      const eMaxY = b.center[1] + b.size[1] / 2
      const drift =
        Math.abs(rMinX - eMinX) > FOOTPRINT_AABB_EPS_M ||
        Math.abs(rMaxX - eMaxX) > FOOTPRINT_AABB_EPS_M ||
        Math.abs(rMinY - eMinY) > FOOTPRINT_AABB_EPS_M ||
        Math.abs(rMaxY - eMaxY) > FOOTPRINT_AABB_EPS_M
      if (drift) {
        ctx.addIssue({
          code: 'custom',
          message: `footprint ring AABB disagrees with center±size/2 beyond ${FOOTPRINT_AABB_EPS_M}m (ring=[${rMinX},${rMinY}]–[${rMaxX},${rMaxY}] vs expected=[${eMinX},${eMinY}]–[${eMaxX},${eMaxY}])`,
          path: ['footprint'],
        })
      }
    }
  })
export type Building = z.infer<typeof BuildingSchema>

export const BuildingsFileSchema = z
  .object({
    fictional: FictionalFlagSchema,
    /** GATE-P2 freezes center as baseCenter only. */
    centerSemantics: z.literal('baseCenter'),
    /**
     * areaM2 meaning freeze. Currently only "footprint" is allowed:
     * areaM2 === footprintAreaM2 === size[0]*size[1]; GFA is separate.
     */
    areaSemantics: z.literal('footprint'),
    buildings: z.array(BuildingSchema).min(1),
  })
  .superRefine((file, ctx) => {
    for (let i = 0; i < file.buildings.length; i++) {
      const b = file.buildings[i]
      const expectedFp = b.size[0] * b.size[1]
      if (Math.abs(b.footprintAreaM2 - expectedFp) > 1) {
        ctx.addIssue({
          code: 'custom',
          message: `footprintAreaM2 ${b.footprintAreaM2} != L×W ${expectedFp}`,
          path: ['buildings', i, 'footprintAreaM2'],
        })
      }
      if (Math.abs(b.areaM2 - b.footprintAreaM2) > 1e-6) {
        ctx.addIssue({
          code: 'custom',
          message: 'areaM2 must equal footprintAreaM2 when areaSemantics=footprint',
          path: ['buildings', i, 'areaM2'],
        })
      }
      const expectedGfa = b.footprintAreaM2 * b.floors
      if (Math.abs(b.grossFloorAreaM2 - expectedGfa) > 1) {
        ctx.addIssue({
          code: 'custom',
          message: `grossFloorAreaM2 ${b.grossFloorAreaM2} != footprint×floors ${expectedGfa}`,
          path: ['buildings', i, 'grossFloorAreaM2'],
        })
      }
    }
    // MUT-BLD-003: inventory must be exactly the 11 frozen building twinIds.
    const frozenIds = FrozenBuildingTwinIdSchema.options
    const frozenCount = frozenIds.length
    const ids = file.buildings.map((b) => String(b.id))
    const idSet = new Set(ids)
    if (ids.length !== frozenCount || idSet.size !== frozenCount) {
      ctx.addIssue({
        code: 'custom',
        message: `buildings must be exactly ${frozenCount} unique frozen twinIds (got ${ids.length} entries, ${idSet.size} unique)`,
        path: ['buildings'],
      })
    }
    for (const id of ids) {
      if (!FrozenBuildingTwinIdSchema.safeParse(id).success) {
        ctx.addIssue({
          code: 'custom',
          message: `building id ${id} is not in the frozen 11 twinId set`,
          path: ['buildings'],
        })
      }
    }
    for (const frozen of frozenIds) {
      if (!idSet.has(frozen)) {
        ctx.addIssue({
          code: 'custom',
          message: `missing frozen building twinId ${frozen}`,
          path: ['buildings'],
        })
      }
    }
  })
export type BuildingsFile = z.infer<typeof BuildingsFileSchema>

// ---------------------------------------------------------------------------
// Device (GATE-P2 runtime contract and frozen fixture scale)
// ---------------------------------------------------------------------------

export const DeviceTypeSchema = z.enum([
  'camera',
  'access',
  'hvac',
  'power',
  'water',
  'fire',
  'env',
  'charger',
])
export type DeviceType = z.infer<typeof DeviceTypeSchema>

export const DeviceStatusSchema = z.enum(['online', 'warning', 'alarm', 'offline'])
export type DeviceStatus = z.infer<typeof DeviceStatusSchema>

/**
 * Frozen P2 device counts: 160 total —
 * 48 camera, 28 access, 24 hvac+power (split in fixtures), 20 fire,
 * 18 env, 12 charger, 10 water.
 */
export const DEVICE_SCALE_TARGETS = {
  total: 160,
  camera: 48,
  access: 28,
  /** hvac + power combined count = 24; split deterministically in fixtures. */
  hvacPowerCombined: 24,
  fire: 20,
  env: 18,
  charger: 12,
  water: 10,
} as const

export const DevicePlacementSchema = z.enum(['indoor', 'outdoor'])
export type DevicePlacement = z.infer<typeof DevicePlacementSchema>

/**
 * Device twin. placement is required by the P2 spatial contract:
 * - indoor: floor in 1..building.floors; XY inside host footprint
 * - outdoor: floor === 0; XY outside footprint (near host)
 * Roof equipment requires placement:'outdoor' on roof coords or a future
 * explicit roof kind — floors+1 is NOT allowed as an implicit roof band.
 */
export const DeviceSchema = z
  .object({
    id: TwinIdSchema,
    buildingId: TwinIdSchema,
    /** 1-based storey for indoor; 0 for outdoor. */
    floor: z.number().int().nonnegative(),
    placement: DevicePlacementSchema,
    type: DeviceTypeSchema,
    status: DeviceStatusSchema,
    /** Full campus-local XYZ meters (not floor-local). */
    position: Vec3Schema,
  })
  .superRefine((d, ctx) => {
    if (d.placement === 'outdoor' && d.floor !== 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'outdoor devices must use floor=0',
        path: ['floor'],
      })
    }
    if (d.placement === 'indoor' && d.floor < 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'indoor devices must use floor >= 1',
        path: ['floor'],
      })
    }
  })
export type Device = z.infer<typeof DeviceSchema>

export const DevicesFileSchema = z.object({
  fictional: FictionalFlagSchema,
  positionSemantics: z.literal('campusLocalMeters'),
  devices: z.array(DeviceSchema).min(1),
})
export type DevicesFile = z.infer<typeof DevicesFileSchema>

/**
 * Cross-file join: indoor device floor must be in 1..host.floors.
 * Outdoor remains floor===0 (enforced on DeviceSchema).
 * RC-DEV-001 — schema-level gate; integrity suite also enforces on shipped fixtures.
 */
export const DevicesAgainstBuildingsSchema = z
  .object({
    devicesFile: DevicesFileSchema,
    buildingsFile: BuildingsFileSchema,
  })
  .superRefine((data, ctx) => {
    const floorsById = new Map(
      data.buildingsFile.buildings.map((b) => [String(b.id), b.floors] as const),
    )
    for (let i = 0; i < data.devicesFile.devices.length; i++) {
      const d = data.devicesFile.devices[i]
      const hostFloors = floorsById.get(String(d.buildingId))
      if (hostFloors === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `unknown host building ${d.buildingId}`,
          path: ['devicesFile', 'devices', i, 'buildingId'],
        })
        continue
      }
      if (d.placement === 'indoor' && (d.floor < 1 || d.floor > hostFloors)) {
        ctx.addIssue({
          code: 'custom',
          message: `indoor floor ${d.floor} not in 1..${hostFloors} for host ${d.buildingId}`,
          path: ['devicesFile', 'devices', i, 'floor'],
        })
      }
    }
  })
export type DevicesAgainstBuildings = z.infer<typeof DevicesAgainstBuildingsSchema>

// ---------------------------------------------------------------------------
// Alarm (GATE-P2 runtime contract, including routine fixtures)
// ---------------------------------------------------------------------------

export const AlarmSeveritySchema = z.union([z.literal(1), z.literal(2), z.literal(3)])
export type AlarmSeverity = z.infer<typeof AlarmSeveritySchema>

export const AlarmStatusSchema = z.enum(['new', 'acknowledged', 'processing', 'resolved'])
export type AlarmStatus = z.infer<typeof AlarmStatusSchema>

export const AlarmSchema = z.object({
  id: z.string().min(1),
  sourceTwinId: TwinIdSchema,
  severity: AlarmSeveritySchema,
  category: z.string().min(1),
  /**
   * Scenario timeline seconds from t=0 for demo coupling, or absolute sim time.
   * Fixture set documents which; routine alarms use negative or large startAt
   * outside the 6-min demo when "standing" state.
   */
  startAt: z.number(),
  endAt: z.number().optional(),
  status: AlarmStatusSchema,
  /** true = standing routine fixture; false/omit = scenario-driven. */
  routine: z.boolean().optional(),
  message: z.string().optional(),
})
export type Alarm = z.infer<typeof AlarmSchema>

export const AlarmsFileSchema = z.object({
  fictional: FictionalFlagSchema,
  alarms: z.array(AlarmSchema).min(12),
})
export type AlarmsFile = z.infer<typeof AlarmsFileSchema>

// ---------------------------------------------------------------------------
// Vehicles (§4.6 — 24 vehicles)
// ---------------------------------------------------------------------------

export const VehicleKindSchema = z.enum([
  'logistics',
  'patrol',
  'fire_truck',
  'visitor',
  'service',
  'bus',
])
export type VehicleKind = z.infer<typeof VehicleKindSchema>

export const VehicleSchema = z.object({
  id: TwinIdSchema,
  kind: VehicleKindSchema,
  /** Default route for idle / tour animation; must exist in routes.json when set. */
  routeId: TwinIdSchema.optional(),
  /** Spawn / home position campus-local meters. */
  position: Vec3Schema,
  status: z.enum(['idle', 'moving', 'docked', 'dispatched']).default('idle'),
  label: z.string().optional(),
})
export type Vehicle = z.infer<typeof VehicleSchema>

export const VehiclesFileSchema = z.object({
  fictional: FictionalFlagSchema,
  vehicles: z.array(VehicleSchema).min(24).max(24),
})
export type VehiclesFile = z.infer<typeof VehiclesFileSchema>

// ---------------------------------------------------------------------------
// Energy series (§4.6 — today 5min / 7d hourly / 30d daily)
// ---------------------------------------------------------------------------

export const EnergySampleSchema = z.object({
  /** Minutes from series origin (deterministic). */
  tMin: z.number(),
  /** Total campus load kW (fictional). */
  loadKw: z.number(),
  /** PV generation kW. */
  pvKw: z.number(),
  /** Storage SOC 0..1. */
  soc: z.number().min(0).max(1),
  /** Carbon estimate tCO2e (fictional scaled). */
  carbonT: z.number().optional(),
})
export type EnergySample = z.infer<typeof EnergySampleSchema>

/**
 * ISO-8601 datetime with required offset (Z or ±hh:mm).
 * Rejects bare strings like "not-a-date" (RC-SCHEMA-003 / REQ-NEG-003).
 */
export const IsoDateTimeOffsetSchema = z.iso.datetime({ offset: true })

/**
 * Per-series P2 time-window freeze:
 * - 5min + today + forward_from_origin → 288 samples
 * - 1h + rolling_7d + historical → 168 samples
 * - 1d + rolling_30d + historical → 30 samples
 */
export const ENERGY_SERIES_CONTRACTS = {
  '5min': {
    window: 'today' as const,
    timeDirection: 'forward_from_origin' as const,
    sampleCount: 288,
  },
  '1h': {
    window: 'rolling_7d' as const,
    timeDirection: 'historical' as const,
    sampleCount: 168,
  },
  '1d': {
    window: 'rolling_30d' as const,
    timeDirection: 'historical' as const,
    sampleCount: 30,
  },
} as const

export const EnergySeriesSchema = z
  .object({
    id: z.string().min(1),
    granularity: z.enum(['5min', '1h', '1d']),
    /** Expected sample count (must equal samples.length). */
    sampleCount: z.number().int().positive(),
    /** First sample absolute time (series window start) — ISO-8601 with offset. */
    originIso: IsoDateTimeOffsetSchema,
    /** Window end / reference instant for historical series — ISO-8601 with offset. */
    referenceIso: IsoDateTimeOffsetSchema,
    /** historical = looking back ending at referenceIso; samples tMin >= 0 from origin. */
    timeDirection: z.enum(['historical', 'forward_from_origin']),
    window: z.enum(['today', 'rolling_7d', 'rolling_30d']),
    fixedSeed: z.number().int(),
    samples: z.array(EnergySampleSchema).min(1),
  })
  .superRefine((s, ctx) => {
    if (s.sampleCount !== s.samples.length) {
      ctx.addIssue({
        code: 'custom',
        message: `sampleCount ${s.sampleCount} !== samples.length ${s.samples.length}`,
        path: ['sampleCount'],
      })
    }
    const contract = ENERGY_SERIES_CONTRACTS[s.granularity]
    if (s.window !== contract.window) {
      ctx.addIssue({
        code: 'custom',
        message: `granularity ${s.granularity} requires window ${contract.window}, got ${s.window}`,
        path: ['window'],
      })
    }
    if (s.timeDirection !== contract.timeDirection) {
      ctx.addIssue({
        code: 'custom',
        message: `granularity ${s.granularity} requires timeDirection ${contract.timeDirection}, got ${s.timeDirection}`,
        path: ['timeDirection'],
      })
    }
    if (s.sampleCount !== contract.sampleCount) {
      ctx.addIssue({
        code: 'custom',
        message: `granularity ${s.granularity} requires sampleCount ${contract.sampleCount}, got ${s.sampleCount}`,
        path: ['sampleCount'],
      })
    }
  })
export type EnergySeries = z.infer<typeof EnergySeriesSchema>

export const EnergyFileSchema = z
  .object({
    fictional: FictionalFlagSchema,
    fixedSeed: z.number().int(),
    series: z.array(EnergySeriesSchema).min(3),
  })
  .superRefine((file, ctx) => {
    // Require one series each of the frozen 5min/1h/1d trio (RC-SCHEMA-003).
    const byG = new Map(file.series.map((s) => [s.granularity, s] as const))
    for (const g of ['5min', '1h', '1d'] as const) {
      if (!byG.has(g)) {
        ctx.addIssue({
          code: 'custom',
          message: `energy file requires a ${g} series (${ENERGY_SERIES_CONTRACTS[g].window}/${ENERGY_SERIES_CONTRACTS[g].timeDirection})`,
          path: ['series'],
        })
      }
    }
  })
export type EnergyFile = z.infer<typeof EnergyFileSchema>

// ---------------------------------------------------------------------------
// Campus (P2 layout contract)
// ---------------------------------------------------------------------------

export const CampusBoundsSchema = z
  .object({
    /** Campus extent X (east-west), meters. Baseline ~1200. */
    widthM: z.number().positive(),
    /** Campus extent Y (north-south / depth), meters. Baseline ~800. */
    depthM: z.number().positive(),
    /** Inclusive min corner [x, y, z] in local meters. */
    min: Vec3Schema,
    /** Inclusive max corner [x, y, z] in local meters. */
    max: Vec3Schema,
  })
  .superRefine((b, ctx) => {
    // MUT-CMP-001: min ≤ max on every axis; widthM/depthM match planar extents.
    for (let i = 0; i < 3; i++) {
      if (b.min[i] > b.max[i]) {
        ctx.addIssue({
          code: 'custom',
          message: `bounds min[${i}]=${b.min[i]} > max[${i}]=${b.max[i]}`,
          path: ['min', i],
        })
      }
    }
    const planarW = b.max[0] - b.min[0]
    const planarD = b.max[1] - b.min[1]
    if (Math.abs(b.widthM - planarW) > 1e-6) {
      ctx.addIssue({
        code: 'custom',
        message: `widthM ${b.widthM} != max[0]-min[0] ${planarW}`,
        path: ['widthM'],
      })
    }
    if (Math.abs(b.depthM - planarD) > 1e-6) {
      ctx.addIssue({
        code: 'custom',
        message: `depthM ${b.depthM} != max[1]-min[1] ${planarD}`,
        path: ['depthM'],
      })
    }
  })
export type CampusBounds = z.infer<typeof CampusBoundsSchema>

/**
 * Administrative zones are **exclusive partitions** (no positive-area overlap).
 * Overlapping "ecology overlay" is not used — ZON-E is a real land parcel.
 */
export const CampusZoneSchema = z.object({
  id: TwinIdSchema,
  name: z.string().min(1),
  /** Exclusive administrative AABB (required for P2 freeze). */
  bounds: z.object({
    min: Vec3Schema,
    max: Vec3Schema,
  }),
})
export type CampusZone = z.infer<typeof CampusZoneSchema>

export const CampusGateSchema = z.object({
  id: TwinIdSchema,
  kind: z.enum(['main', 'logistics', 'emergency', 'service']),
  name: z.string().min(1),
  position: Vec3Schema,
  /** Route that reaches this gate (apron / stub must be in control points). */
  connectedRouteId: TwinIdSchema.optional(),
})
export type CampusGate = z.infer<typeof CampusGateSchema>

export const SiteFeatureKindSchema = z.enum([
  'plaza',
  'sunken_court',
  'bridge',
  'water',
  'surface_parking',
  'loading_dock',
  'charging',
  'pv_canopy',
  'green',
])
export type SiteFeatureKind = z.infer<typeof SiteFeatureKindSchema>

export const SiteFeatureSchema = z
  .object({
    id: TwinIdSchema,
    kind: SiteFeatureKindSchema,
    name: z.string().min(1),
    /** AABB or point+extent for layout freeze. */
    bounds: z
      .object({
        min: Vec3Schema,
        max: Vec3Schema,
      })
      .optional(),
    position: Vec3Schema.optional(),
    /** Free-form dims for bridges etc. */
    meta: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  })
  .superRefine((s, ctx) => {
    // MUT-SIT-001: Site Must features need nonzero spatial geometry.
    if (s.bounds === undefined && s.position === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'site feature requires bounds and/or position for spatial acceptance',
        path: ['bounds'],
      })
    }
  })
export type SiteFeature = z.infer<typeof SiteFeatureSchema>

/**
 * Documented co-location / crossing policies between site features and routes.
 * Positive-area site overlaps without an allow rule fail integrity tests.
 */
export const SiteCompatibilitySchema = z.object({
  a: z.string().min(1),
  b: z.string().min(1),
  relation: z.enum(['crosses', 'adjacent', 'contains', 'under', 'over']),
  reason: z.string().min(1),
})
export type SiteCompatibility = z.infer<typeof SiteCompatibilitySchema>

export const CampusSchema = z.object({
  id: TwinIdSchema,
  name: z.string().min(1),
  /** English subtitle / project codename. */
  nameEn: z.string().optional(),
  bounds: CampusBoundsSchema,
  /** Local origin of the campus frame (usually [0,0,0] or SW corner). */
  origin: Vec3Schema,
  /**
   * Compass heading of +Y in degrees clockwise from true north.
   * 0 = +Y points north.
   */
  northDirection: z.number(),
  /**
   * Zone semantics: exclusive_admin = no positive-area overlap between zones.
   * Required by the P2 zone-overlap contract.
   */
  zoneSemantics: z.literal('exclusive_admin'),
  /**
   * Residual land not inside zone AABBs is frozen public ROW / landscape,
   * not unassigned buildable white space.
   */
  unzonedLandSemantics: z.literal('public_row_and_landscape'),
  unzonedLandNotes: z.string().min(1).optional(),
  zones: z.array(CampusZoneSchema).min(1),
  gates: z.array(CampusGateSchema).min(1),
  /** Site Must features — required freeze for P3. */
  siteFeatures: z.array(SiteFeatureSchema).min(8),
  /** Explicit allow-list for intentional site/route co-locations. */
  siteCompatibility: z.array(SiteCompatibilitySchema).optional(),
  /** Human-readable scale / unit notes for modelers and front-end. */
  scaleNotes: z.string().min(1),
  fictional: FictionalFlagSchema,
})
export type Campus = z.infer<typeof CampusSchema>

// ---------------------------------------------------------------------------
// Route (P2 road / patrol / evac control points)
// ---------------------------------------------------------------------------

export const RouteKindSchema = z.enum([
  'main_loop',
  'research',
  'logistics',
  'fire',
  'slow',
  'pedestrian',
  'patrol',
  'evac',
  'tour',
])
export type RouteKind = z.infer<typeof RouteKindSchema>

/** Max exterior turn angle (degrees) before a vertex is "sharp U-turn". */
export const ROUTE_MAX_TURN_EXTERIOR_DEG = 150

/** Safety clearance beyond road half-width when testing building cuts (m). */
export const ROUTE_BUILDING_CLEARANCE_M = 1.5

export const RouteSchema = z.object({
  id: TwinIdSchema,
  kind: RouteKindSchema,
  /** Polyline control points in local meters; ≥2 points. */
  controlPoints: z.array(Vec3Schema).min(2),
  /** Road / path swept width in meters — required for physical acceptance (RC-SCHEMA-001). */
  widthM: z.number().positive(),
  /** Travel direction constraint — required by RC-SCHEMA-001. */
  oneWay: z.boolean(),
  name: z.string().optional(),
})
export type Route = z.infer<typeof RouteSchema>

export const RoutesFileSchema = z.object({
  fictional: FictionalFlagSchema,
  routes: z.array(RouteSchema).min(1),
})
export type RoutesFile = z.infer<typeof RoutesFileSchema>

// ---------------------------------------------------------------------------
// CameraPreset (P2 six fixed lenses + free-look limits)
// ---------------------------------------------------------------------------

export const CameraPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  position: Vec3Schema,
  lookAt: Vec3Schema,
  /** Vertical FOV in degrees. */
  fov: z.number().positive().max(179),
  near: z.number().positive(),
  far: z.number().positive(),
  /** Required free-look / zoom limits for GATE-P2. */
  minDistance: z.number().positive(),
  maxDistance: z.number().positive(),
})
export type CameraPreset = z.infer<typeof CameraPresetSchema>

export const CameraPresetsFileSchema = z
  .object({
    fictional: FictionalFlagSchema,
    aspect: z.number().positive().optional(),
    presets: z.array(CameraPresetSchema).min(1),
  })
  .superRefine((file, ctx) => {
    for (let i = 0; i < file.presets.length; i++) {
      const p = file.presets[i]
      if (p.far <= p.near) {
        ctx.addIssue({
          code: 'custom',
          message: `far (${p.far}) must be > near (${p.near})`,
          path: ['presets', i, 'far'],
        })
      }
      if (p.maxDistance < p.minDistance) {
        ctx.addIssue({
          code: 'custom',
          message: `maxDistance (${p.maxDistance}) must be >= minDistance (${p.minDistance})`,
          path: ['presets', i, 'maxDistance'],
        })
      }
    }
  })
export type CameraPresetsFile = z.infer<typeof CameraPresetsFileSchema>

// ---------------------------------------------------------------------------
// Scenario / ScenarioEvent (GATE-P2 runtime contract and duration)
// ---------------------------------------------------------------------------

/**
 * Typed payload fields that carry twin references — validated in integrity tests.
 * Zod still allows extra keys for flexible event types; vehicle.dispatch is
 * type-conditionally strict via ScenarioEventSchema.superRefine (RC-SCHEMA-002).
 */
export const ScenarioPayloadSchema = z
  .object({
    routeId: TwinIdSchema.optional(),
    presetId: z.string().min(1).optional(),
    deviceId: TwinIdSchema.optional(),
    alarmId: z.string().min(1).optional(),
    buildingId: TwinIdSchema.optional(),
    vehicleId: TwinIdSchema.optional(),
    fromGate: TwinIdSchema.optional(),
    toBuilding: TwinIdSchema.optional(),
    landmarks: z.array(TwinIdSchema).optional(),
    linkedDevices: z.array(TwinIdSchema).optional(),
    /** Travel direction along oneWay route (required for vehicle.dispatch). */
    direction: z.enum(['forward', 'reverse']).optional(),
    /** Spawn at route polyline start or end. */
    startAtRouteEnd: z.enum(['start', 'end']).optional(),
    purpose: z.string().optional(),
    vehicleKind: z.string().optional(),
    // remaining demo fields allowed (phase labels, metrics, etc.)
    phase: z.string().optional(),
    label: z.string().optional(),
    intensity: z.union([z.string(), z.number()]).optional(),
    severity: AlarmSeveritySchema.optional(),
    category: z.string().optional(),
    message: z.string().optional(),
    metric: z.string().optional(),
    value: z.number().optional(),
    unit: z.string().optional(),
    threshold: z.number().optional(),
    view: z.string().optional(),
    reason: z.string().optional(),
    mode: z.string().optional(),
    pulse: z.string().optional(),
    tour: z.boolean().optional(),
    loadFactor: z.number().optional(),
    buildingLoadKw: z.number().optional(),
    flowScale: z.number().optional(),
    workOrderId: z.string().optional(),
    status: z.string().optional(),
    canReset: z.boolean().optional(),
    durationSec: z.number().optional(),
    responseSec: z.number().optional(),
  })
  .passthrough()

/** Required payload keys for type === 'vehicle.dispatch' (RC-SCHEMA-002). */
export const VEHICLE_DISPATCH_REQUIRED_KEYS = [
  'vehicleId',
  'routeId',
  'direction',
  'startAtRouteEnd',
] as const

/** Story-critical event types that require alarmId (RT3-BS-005). */
export const ALARM_EVENT_TYPES = [
  'alarm.raise',
  'alarm.acknowledge',
  'alarm.downgrade',
  'alarm.resolve',
] as const

/** Device status events that require deviceId (RT3-BS-005). */
export const DEVICE_EVENT_TYPES = ['device.warning', 'device.recover'] as const

export const ScenarioEventSchema = z
  .object({
    /** Seconds from scenario start (0 … durationSec). */
    at: z.number().nonnegative(),
    type: z.string().min(1),
    targetTwinId: TwinIdSchema.optional(),
    payload: ScenarioPayloadSchema,
  })
  .superRefine((ev, ctx) => {
    const p = ev.payload
    if (ev.type === 'vehicle.dispatch') {
      for (const key of VEHICLE_DISPATCH_REQUIRED_KEYS) {
        const v = p[key]
        if (v === undefined || v === null || v === '') {
          ctx.addIssue({
            code: 'custom',
            message: `vehicle.dispatch payload requires ${key}`,
            path: ['payload', key],
          })
        }
      }
    }
    // RT3-BS-005: type-conditional required fields for story-critical events.
    if ((ALARM_EVENT_TYPES as readonly string[]).includes(ev.type)) {
      if (p.alarmId === undefined || p.alarmId === null || p.alarmId === '') {
        ctx.addIssue({
          code: 'custom',
          message: `${ev.type} payload requires alarmId`,
          path: ['payload', 'alarmId'],
        })
      }
      if (ev.type === 'alarm.raise') {
        if (p.severity === undefined || p.severity === null) {
          ctx.addIssue({
            code: 'custom',
            message: 'alarm.raise payload requires severity in {1,2,3}',
            path: ['payload', 'severity'],
          })
        }
      }
    }
    if ((DEVICE_EVENT_TYPES as readonly string[]).includes(ev.type)) {
      if (p.deviceId === undefined || p.deviceId === null || p.deviceId === '') {
        ctx.addIssue({
          code: 'custom',
          message: `${ev.type} payload requires deviceId`,
          path: ['payload', 'deviceId'],
        })
      }
    }
  })
export type ScenarioEvent = z.infer<typeof ScenarioEventSchema>

/**
 * Deterministic demo scenario. durationSec baseline is 360 (6 minutes).
 */
export const ScenarioSchema = z.object({
  id: z.string().min(1).optional(),
  fixedSeed: z.union([z.number().int(), z.string().min(1)]),
  durationSec: z.number().positive(),
  events: z.array(ScenarioEventSchema),
  fictional: FictionalFlagSchema,
})
export type Scenario = z.infer<typeof ScenarioSchema>

// ---------------------------------------------------------------------------
// Reference integrity helpers (for fixture tests; pure data)
// ---------------------------------------------------------------------------

/** Expected frozen building set size. */
export const FROZEN_BUILDING_COUNT = 11

/** Expected frozen zone set size. */
export const FROZEN_ZONE_COUNT = 5

/** §4.6 content scale targets beyond devices. */
export const CONTENT_SCALE_TARGETS = {
  vehicles: 24,
  routineAlarmsMin: 12,
  energySeriesMin: 3,
  energyTodaySamples: 288, // 24h * 12 (5-min)
  energy7dSamples: 168, // 7 * 24
  energy30dSamples: 30,
} as const

/** DEC-006 camera coverage (replaces weaker 4/8 rule). */
export const CAMERA_COVERAGE = {
  minCorners: 8,
  ndcMargin: 0.05,
} as const

/**
 * Lightweight re-export of frozen id schemas for fixture authors.
 * Full lists live in twinId.ts.
 */
export { FrozenBuildingTwinIdSchema, FrozenZoneTwinIdSchema, TwinIdSchema }
