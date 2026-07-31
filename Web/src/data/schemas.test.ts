import { describe, expect, it } from 'vitest'
import {
  BuildingSchema,
  BuildingsFileSchema,
  CampusSchema,
  CameraPresetSchema,
  CameraPresetsFileSchema,
  DEVICE_SCALE_TARGETS,
  DeviceSchema,
  DevicesAgainstBuildingsSchema,
  DevicesFileSchema,
  EnergyFileSchema,
  EnergySeriesSchema,
  RouteSchema,
  ScenarioEventSchema,
  ScenarioSchema,
} from './schemas'
import { parseBuilding, parseCampus, parseOrThrow, parseScenario } from './parse'
import {
  FROZEN_BUILDING_TWIN_IDS,
  FROZEN_ZONE_TWIN_IDS,
  TwinIdSchema,
  isTwinId,
} from './twinId'

describe('TwinIdSchema', () => {
  it('accepts non-empty string and rejects empty', () => {
    expect(TwinIdSchema.safeParse('BLD-OPS-01').success).toBe(true)
    expect(TwinIdSchema.safeParse('').success).toBe(false)
    expect(isTwinId('ZON-A')).toBe(true)
    expect(isTwinId('')).toBe(false)
  })

  it('exports frozen building and zone id lists at expected size', () => {
    expect(FROZEN_BUILDING_TWIN_IDS).toHaveLength(11)
    expect(FROZEN_ZONE_TWIN_IDS).toHaveLength(5)
    expect(FROZEN_BUILDING_TWIN_IDS).toContain('BLD-OPS-01')
    expect(FROZEN_ZONE_TWIN_IDS).toContain('ZON-E')
  })
})

describe('BuildingSchema (center + size layout)', () => {
  const sample = {
    id: 'BLD-OPS-01',
    name: '数字运营中心',
    zoneId: 'ZON-A',
    purpose: 'operations',
    floors: 8,
    areaM2: 4032,
    footprintAreaM2: 4032,
    grossFloorAreaM2: 32256,
    cameraPresetId: 'CAM_HERO_MAIN',
    center: [120, 80, 0] as [number, number, number],
    size: [96, 42, 36] as [number, number, number],
    footprint: [
      [72, 59],
      [168, 59],
      [168, 101],
      [72, 101],
    ] as [number, number][],
  }

  it('parses valid building', () => {
    const r = parseBuilding(sample)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.data.id).toBe('BLD-OPS-01')
      expect(r.data.size[0]).toBe(96)
    }
  })

  it('reports path-friendly errors for missing fields', () => {
    const r = parseBuilding({ id: 'BLD-OPS-01' }, 'buildings[0]')
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.errors.length).toBeGreaterThan(0)
      expect(r.errors.some((e) => e.message.includes('buildings[0]'))).toBe(true)
    }
  })

  it('rejects non-triple position vectors', () => {
    expect(BuildingSchema.safeParse({ ...sample, center: [1, 2] }).success).toBe(false)
  })

  it('rejects missing footprint (required ring)', () => {
    const noFp = { ...sample }
    delete (noFp as { footprint?: unknown }).footprint
    expect(BuildingSchema.safeParse(noFp).success).toBe(false)
  })

  it('MUT-BLD-001 rejects non-positive size (esp. heightZ)', () => {
    expect(BuildingSchema.safeParse({ ...sample, size: [10, 10, -36] }).success).toBe(false)
    expect(BuildingSchema.safeParse({ ...sample, size: [10, 0, 36] }).success).toBe(false)
    expect(BuildingSchema.safeParse({ ...sample, size: [-1, 10, 36] }).success).toBe(false)
  })

  it('MUT-BLD-002 rejects center.z !== 0 (baseCenter ground)', () => {
    expect(BuildingSchema.safeParse({ ...sample, center: [100, 100, 18] }).success).toBe(false)
    expect(BuildingSchema.safeParse({ ...sample, center: [120, 80, 0] }).success).toBe(true)
  })

  it('RC-BLD-001 rejects divergent footprint ring vs center+size', () => {
    const r = BuildingSchema.safeParse({
      ...sample,
      footprint: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(r.error.issues.some((i) => i.path.includes('footprint'))).toBe(true)
    }
  })

  it('RC-BLD-001 accepts ring AABB matching center±size/2', () => {
    expect(BuildingSchema.safeParse(sample).success).toBe(true)
  })
})

describe('BuildingsFileSchema frozen 11 twinIds (MUT-BLD-003)', () => {
  it('rejects single non-frozen or incomplete inventory', () => {
    const baseBuilding = {
      id: 'BLD-FAKE-99',
      name: 'fake',
      zoneId: 'ZON-A',
      purpose: 'ops',
      floors: 1,
      areaM2: 100,
      footprintAreaM2: 100,
      grossFloorAreaM2: 100,
      cameraPresetId: 'CAM_HERO_MAIN',
      center: [50, 50, 0] as [number, number, number],
      size: [10, 10, 10] as [number, number, number],
      footprint: [
        [45, 45],
        [55, 45],
        [55, 55],
        [45, 55],
      ] as [number, number][],
    }
    const r = BuildingsFileSchema.safeParse({
      fictional: true,
      centerSemantics: 'baseCenter',
      areaSemantics: 'footprint',
      buildings: [baseBuilding],
    })
    expect(r.success).toBe(false)
  })
})

describe('DeviceSchema', () => {
  it('accepts known types and statuses', () => {
    const r = DeviceSchema.safeParse({
      id: 'DEV-CAM-001',
      buildingId: 'BLD-OPS-01',
      floor: 1,
      placement: 'indoor',
      type: 'camera',
      status: 'online',
      position: [10, 20, 3],
    })
    expect(r.success).toBe(true)
  })

  it('documents device scale targets totaling 160', () => {
    const {
      camera,
      access,
      hvacPowerCombined,
      fire,
      env,
      charger,
      water,
      total,
    } = DEVICE_SCALE_TARGETS
    expect(camera + access + hvacPowerCombined + fire + env + charger + water).toBe(total)
    expect(total).toBe(160)
  })

  it('rejects outdoor with floor !== 0 and indoor with floor < 1', () => {
    expect(
      DeviceSchema.safeParse({
        id: 'DEV-X',
        buildingId: 'BLD-OPS-01',
        floor: 2,
        placement: 'outdoor',
        type: 'camera',
        status: 'online',
        position: [1, 2, 0],
      }).success,
    ).toBe(false)
    expect(
      DeviceSchema.safeParse({
        id: 'DEV-Y',
        buildingId: 'BLD-OPS-01',
        floor: 0,
        placement: 'indoor',
        type: 'camera',
        status: 'online',
        position: [1, 2, 3],
      }).success,
    ).toBe(false)
  })
})

describe('DevicesAgainstBuildingsSchema indoor floor upper bound (RC-DEV-001)', () => {
  // MUT-BLD-003: BuildingsFileSchema requires the exact frozen 11 twinIds.
  const buildingsFile = {
    fictional: true as const,
    centerSemantics: 'baseCenter' as const,
    areaSemantics: 'footprint' as const,
    buildings: FROZEN_BUILDING_TWIN_IDS.map((id, i) => {
      const floors = id === 'BLD-OPS-01' ? 5 : 3
      const cx = 50 + i * 30
      const cy = 50
      return {
        id,
        name: id,
        zoneId: 'ZON-A',
        purpose: 'operations',
        floors,
        areaM2: 100,
        footprintAreaM2: 100,
        grossFloorAreaM2: 100 * floors,
        cameraPresetId: 'CAM_X',
        center: [cx, cy, 0] as [number, number, number],
        size: [10, 10, 20] as [number, number, number],
        footprint: [
          [cx - 5, cy - 5],
          [cx + 5, cy - 5],
          [cx + 5, cy + 5],
          [cx - 5, cy + 5],
        ] as [number, number][],
      }
    }),
  }

  function devicesFile(floor: number) {
    return {
      fictional: true as const,
      positionSemantics: 'campusLocalMeters' as const,
      devices: [
        {
          id: 'DEV-CAM-001',
          buildingId: 'BLD-OPS-01',
          floor,
          placement: 'indoor' as const,
          type: 'camera' as const,
          status: 'online' as const,
          position: [50, 50, 2] as [number, number, number],
        },
      ],
    }
  }

  it('accepts indoor floor in 1..host.floors', () => {
    expect(
      DevicesAgainstBuildingsSchema.safeParse({
        devicesFile: devicesFile(1),
        buildingsFile,
      }).success,
    ).toBe(true)
    expect(
      DevicesAgainstBuildingsSchema.safeParse({
        devicesFile: devicesFile(5),
        buildingsFile,
      }).success,
    ).toBe(true)
  })

  it('rejects indoor floor > host.floors and floors+1', () => {
    const r99 = DevicesAgainstBuildingsSchema.safeParse({
      devicesFile: devicesFile(99),
      buildingsFile,
    })
    expect(r99.success).toBe(false)
    const rPlus = DevicesAgainstBuildingsSchema.safeParse({
      devicesFile: devicesFile(6), // floors+1
      buildingsFile,
    })
    expect(rPlus.success).toBe(false)
    // DevicesFileSchema alone still allows floor=99 (join is the gate)
    expect(DevicesFileSchema.safeParse(devicesFile(99)).success).toBe(true)
  })
})

describe('CampusSchema', () => {
  const campus = {
    id: 'CMP-HORIZON-01',
    name: '华辰智造智慧园区',
    nameEn: 'Horizon Smart Industry Campus',
    bounds: {
      widthM: 1200,
      depthM: 800,
      min: [0, 0, 0] as [number, number, number],
      max: [1200, 800, 80] as [number, number, number],
    },
    origin: [0, 0, 0] as [number, number, number],
    northDirection: 0,
    zones: [
      {
        id: 'ZON-A',
        name: '行政展示区',
        bounds: {
          min: [0, 0, 0] as [number, number, number],
          max: [600, 400, 40] as [number, number, number],
        },
      },
      {
        id: 'ZON-B',
        name: '研发创新区',
        bounds: {
          min: [600, 0, 0] as [number, number, number],
          max: [1200, 400, 40] as [number, number, number],
        },
      },
    ],
    gates: [
      {
        id: 'GAT-MAIN-01',
        kind: 'main' as const,
        name: '主入口',
        position: [600, 0, 0] as [number, number, number],
      },
    ],
    zoneSemantics: 'exclusive_admin' as const,
    unzonedLandSemantics: 'public_row_and_landscape' as const,
    siteFeatures: [
      {
        id: 'SIT-PLAZA-01',
        kind: 'plaza' as const,
        name: '礼仪广场',
        bounds: {
          min: [0, 0, 0] as [number, number, number],
          max: [10, 10, 1] as [number, number, number],
        },
      },
      {
        id: 'SIT-WATER-01',
        kind: 'water' as const,
        name: '水',
        bounds: {
          min: [20, 20, 0] as [number, number, number],
          max: [30, 30, 1] as [number, number, number],
        },
      },
      {
        id: 'SIT-B1',
        kind: 'bridge' as const,
        name: 'b1',
        bounds: {
          min: [40, 40, 0] as [number, number, number],
          max: [50, 50, 1] as [number, number, number],
        },
      },
      {
        id: 'SIT-B2',
        kind: 'bridge' as const,
        name: 'b2',
        bounds: {
          min: [60, 60, 0] as [number, number, number],
          max: [70, 70, 1] as [number, number, number],
        },
      },
      {
        id: 'SIT-P1',
        kind: 'surface_parking' as const,
        name: 'p1',
        bounds: {
          min: [80, 80, 0] as [number, number, number],
          max: [90, 90, 1] as [number, number, number],
        },
      },
      {
        id: 'SIT-P2',
        kind: 'surface_parking' as const,
        name: 'p2',
        bounds: {
          min: [100, 100, 0] as [number, number, number],
          max: [110, 110, 1] as [number, number, number],
        },
      },
      {
        id: 'SIT-C1',
        kind: 'charging' as const,
        name: 'c1',
        bounds: {
          min: [120, 120, 0] as [number, number, number],
          max: [130, 130, 1] as [number, number, number],
        },
      },
      {
        id: 'SIT-PV1',
        kind: 'pv_canopy' as const,
        name: 'pv',
        bounds: {
          min: [140, 140, 0] as [number, number, number],
          max: [150, 150, 1] as [number, number, number],
        },
      },
    ],
    scaleNotes: '1 unit = 1 meter; campus ~1200 x 800 m; local meters Z-up in Blender notes.',
    fictional: true as const,
  }

  it('requires fictional: true', () => {
    expect(CampusSchema.safeParse(campus).success).toBe(true)
    expect(CampusSchema.safeParse({ ...campus, fictional: false }).success).toBe(false)
    const r = parseCampus({ ...campus, fictional: false })
    expect(r.ok).toBe(false)
  })

  it('MUT-CMP-001 rejects inverted AABB and widthM/depthM decoupled from min/max', () => {
    const inv = {
      ...campus,
      bounds: {
        widthM: 1,
        depthM: 1,
        min: [1200, 800, 80] as [number, number, number],
        max: [0, 0, 0] as [number, number, number],
      },
    }
    expect(CampusSchema.safeParse(inv).success).toBe(false)
    const decoupled = {
      ...campus,
      bounds: {
        widthM: 999,
        depthM: 999,
        min: [0, 0, 0] as [number, number, number],
        max: [1200, 800, 80] as [number, number, number],
      },
    }
    expect(CampusSchema.safeParse(decoupled).success).toBe(false)
  })

  it('MUT-SIT-001 rejects site feature with neither bounds nor position', () => {
    const bad = {
      ...campus,
      siteFeatures: campus.siteFeatures.map((f, i) =>
        i === 0 ? { id: f.id, kind: f.kind, name: f.name } : f,
      ),
    }
    expect(CampusSchema.safeParse(bad).success).toBe(false)
  })
})

describe('CameraPresetsFileSchema (RC-SCHEMA-005 clean far/near negatives)', () => {
  const fullRequired = {
    id: 'CAM_TOP',
    name: 'Top',
    position: [600, 400, 900] as [number, number, number],
    lookAt: [600, 400, 0] as [number, number, number],
    fov: 45,
    near: 5,
    far: 10,
    minDistance: 1,
    maxDistance: 100,
  }

  it('rejects far <= near when all required fields including min/maxDistance are present', () => {
    const r = CameraPresetsFileSchema.safeParse({
      fictional: true,
      presets: [{ ...fullRequired, near: 10, far: 5 }],
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(r.error.issues.some((i) => i.path.join('.') === 'presets.0.far')).toBe(true)
    }
  })

  it('rejects maxDistance < minDistance with full required fields', () => {
    const r = CameraPresetsFileSchema.safeParse({
      fictional: true,
      presets: [{ ...fullRequired, minDistance: 50, maxDistance: 10 }],
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(
        r.error.issues.some((i) => i.path.join('.') === 'presets.0.maxDistance'),
      ).toBe(true)
    }
  })

  it('rejects missing minDistance / maxDistance (required)', () => {
    expect(CameraPresetSchema.safeParse({
      id: 'CAM_X',
      name: 'x',
      position: [0, 0, 10],
      lookAt: [0, 0, 0],
      fov: 45,
      near: 1,
      far: 1000,
    }).success).toBe(false)
  })
})

describe('RouteSchema illegal contracts (RC-SCHEMA-001)', () => {
  const base = {
    id: 'RTE-PROBE-01',
    kind: 'main_loop' as const,
    controlPoints: [
      [0, 0, 0],
      [10, 0, 0],
    ] as [number, number, number][],
  }

  it('rejects missing widthM', () => {
    const r = RouteSchema.safeParse({ ...base, oneWay: false })
    expect(r.success).toBe(false)
  })

  it('rejects missing oneWay', () => {
    const r = RouteSchema.safeParse({ ...base, widthM: 6 })
    expect(r.success).toBe(false)
  })

  it('accepts complete route with widthM + oneWay', () => {
    const r = RouteSchema.safeParse({ ...base, widthM: 6, oneWay: false })
    expect(r.success).toBe(true)
  })

  it('rejects non-positive widthM', () => {
    expect(RouteSchema.safeParse({ ...base, widthM: 0, oneWay: true }).success).toBe(false)
    expect(RouteSchema.safeParse({ ...base, widthM: -1, oneWay: true }).success).toBe(false)
  })
})

describe('ScenarioEventSchema vehicle.dispatch (RC-SCHEMA-002)', () => {
  it('rejects empty vehicle.dispatch payload {}', () => {
    const r = ScenarioEventSchema.safeParse({
      at: 210,
      type: 'vehicle.dispatch',
      payload: {},
    })
    expect(r.success).toBe(false)
  })

  it('rejects incomplete vehicle.dispatch missing routeId/direction/startAtRouteEnd', () => {
    const r = ScenarioEventSchema.safeParse({
      at: 210,
      type: 'vehicle.dispatch',
      payload: { vehicleId: 'VEH-007' },
    })
    expect(r.success).toBe(false)
  })

  it.each(['vehicleId', 'routeId', 'direction', 'startAtRouteEnd'] as const)(
    'rejects vehicle.dispatch missing %s',
    (omit) => {
      const full = {
        vehicleId: 'VEH-007',
        routeId: 'RTE-FIRE-INGRESS',
        direction: 'forward' as const,
        startAtRouteEnd: 'start' as const,
      }
      const payload = { ...full }
      delete (payload as Record<string, unknown>)[omit]
      const r = ScenarioEventSchema.safeParse({
        at: 210,
        type: 'vehicle.dispatch',
        payload,
      })
      expect(r.success).toBe(false)
    },
  )

  it('accepts complete vehicle.dispatch payload (shipped fire shape)', () => {
    const r = ScenarioEventSchema.safeParse({
      at: 210,
      type: 'vehicle.dispatch',
      payload: {
        vehicleId: 'VEH-007',
        vehicleKind: 'fire_truck',
        fromGate: 'GAT-MAIN-01',
        toBuilding: 'BLD-ENE-01',
        routeId: 'RTE-FIRE-INGRESS',
        direction: 'forward',
        startAtRouteEnd: 'start',
      },
    })
    expect(r.success).toBe(true)
  })

  it('still accepts flexible empty payload on non-dispatch events', () => {
    const r = ScenarioEventSchema.safeParse({
      at: 0,
      type: 'scenario.start',
      payload: {},
    })
    expect(r.success).toBe(true)
  })

  it('RT3-BS-005 rejects alarm.raise without alarmId', () => {
    const r = ScenarioEventSchema.safeParse({
      at: 160,
      type: 'alarm.raise',
      payload: {},
    })
    expect(r.success).toBe(false)
  })

  it('RT3-BS-005 rejects device.warning without deviceId', () => {
    const r = ScenarioEventSchema.safeParse({
      at: 120,
      type: 'device.warning',
      payload: {},
    })
    expect(r.success).toBe(false)
  })

  it('RT3-BS-005 rejects severity not in {1,2,3}', () => {
    const r = ScenarioEventSchema.safeParse({
      at: 160,
      type: 'alarm.raise',
      payload: { alarmId: 'ALM-X', severity: 9 },
    })
    expect(r.success).toBe(false)
  })

  it('RT3-BS-005 accepts alarm.raise with alarmId + severity', () => {
    const r = ScenarioEventSchema.safeParse({
      at: 160,
      type: 'alarm.raise',
      payload: { alarmId: 'ALM-ENE-SMOKE-01', severity: 1 },
    })
    expect(r.success).toBe(true)
  })
})

describe('EnergySeriesSchema / EnergyFileSchema (RC-SCHEMA-003)', () => {
  function makeSamples(n: number) {
    return Array.from({ length: n }, (_, i) => ({
      tMin: i,
      loadKw: 100,
      pvKw: 10,
      soc: 0.5,
    }))
  }

  const valid5min = {
    id: 'energy-today-5min',
    granularity: '5min' as const,
    sampleCount: 288,
    originIso: '2026-07-27T00:00:00+08:00',
    referenceIso: '2026-07-27T00:00:00+08:00',
    timeDirection: 'forward_from_origin' as const,
    window: 'today' as const,
    fixedSeed: 1,
    samples: makeSamples(288),
  }
  const valid1h = {
    id: 'energy-7d-1h',
    granularity: '1h' as const,
    sampleCount: 168,
    originIso: '2026-07-20T00:00:00+08:00',
    referenceIso: '2026-07-27T00:00:00+08:00',
    timeDirection: 'historical' as const,
    window: 'rolling_7d' as const,
    fixedSeed: 1,
    samples: makeSamples(168),
  }
  const valid1d = {
    id: 'energy-30d-1d',
    granularity: '1d' as const,
    sampleCount: 30,
    originIso: '2026-06-27T00:00:00+08:00',
    referenceIso: '2026-07-27T00:00:00+08:00',
    timeDirection: 'historical' as const,
    window: 'rolling_30d' as const,
    fixedSeed: 1,
    samples: makeSamples(30),
  }

  it('rejects non-ISO originIso / referenceIso', () => {
    const r = EnergySeriesSchema.safeParse({
      ...valid5min,
      originIso: 'not-a-date',
      referenceIso: 'also-not-a-date',
      samples: makeSamples(288),
    })
    expect(r.success).toBe(false)
  })

  it('rejects sampleCount !== samples.length', () => {
    const r = EnergySeriesSchema.safeParse({
      ...valid1d,
      sampleCount: 30,
      samples: makeSamples(1),
    })
    expect(r.success).toBe(false)
  })

  it('rejects 1d with mismatched window/timeDirection aggregation', () => {
    const r = EnergySeriesSchema.safeParse({
      ...valid1d,
      timeDirection: 'forward_from_origin',
      window: 'today',
    })
    expect(r.success).toBe(false)
  })

  it('rejects energy file missing 1d series (only 5min+1h or three non-1d)', () => {
    // two series only — also fails min(3), but still expected reject
    const twoOnly = EnergyFileSchema.safeParse({
      fictional: true,
      fixedSeed: 1,
      series: [valid5min, valid1h],
    })
    expect(twoOnly.success).toBe(false)

    // three series but no 1d granularity
    const threeNo1d = EnergyFileSchema.safeParse({
      fictional: true,
      fixedSeed: 1,
      series: [
        valid5min,
        valid1h,
        {
          ...valid5min,
          id: 'dup-5min',
          // still 5min contract fields — second 5min, no 1d
        },
      ],
    })
    expect(threeNo1d.success).toBe(false)
  })

  it('accepts valid frozen 5min/1h/1d trio', () => {
    const r = EnergyFileSchema.safeParse({
      fictional: true,
      fixedSeed: 1,
      series: [valid5min, valid1h, valid1d],
    })
    expect(r.success).toBe(true)
  })
})

describe('ScenarioSchema', () => {
  it('accepts fixedSeed + durationSec 360 + events', () => {
    const r = parseScenario({
      fixedSeed: 42,
      durationSec: 360,
      fictional: true,
      events: [
        {
          at: 0,
          type: 'scenario.start',
          payload: {},
        },
        {
          at: 120,
          type: 'alarm.raise',
          targetTwinId: 'BLD-ENE-01',
          payload: { alarmId: 'ALM-ENE-CHILLER-01', severity: 2 },
        },
      ],
    })
    expect(r.ok).toBe(true)
  })

  it('parseOrThrow surfaces multi-line path errors', () => {
    expect(() =>
      parseOrThrow(ScenarioSchema, { fixedSeed: 1, durationSec: 360, events: [] }, 'scenario.json'),
    ).toThrow(/scenario\.json/)
  })

  it('rejects scenario containing empty vehicle.dispatch event', () => {
    const r = ScenarioSchema.safeParse({
      fixedSeed: 1,
      durationSec: 360,
      fictional: true,
      events: [
        {
          at: 210,
          type: 'vehicle.dispatch',
          payload: {},
        },
      ],
    })
    expect(r.success).toBe(false)
  })
})
