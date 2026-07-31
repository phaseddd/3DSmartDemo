/**
 * Regenerate devices / vehicles / alarms / energy fixtures.
 * GATE-P2 third-pass: indoor XY in footprint; vehicles on routes.
 *
 * Usage:
 *   node Web/scripts/generate-p2-content.mjs
 *   node Web/scripts/generate-p2-content.mjs --data-dir <isolated-data-directory>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const dataDirFlag = process.argv.indexOf('--data-dir')
if (dataDirFlag !== -1 && !process.argv[dataDirFlag + 1]) {
  throw new Error('--data-dir requires a directory path')
}
const dataDir =
  dataDirFlag === -1 ? join(__dirname, '../public/data') : resolve(process.argv[dataDirFlag + 1])

const buildings = JSON.parse(readFileSync(join(dataDir, 'buildings.json'), 'utf8')).buildings
const routesFile = JSON.parse(readFileSync(join(dataDir, 'routes.json'), 'utf8'))
const byId = Object.fromEntries(buildings.map((b) => [b.id, b]))
const routeById = Object.fromEntries(routesFile.routes.map((r) => [r.id, r]))

const STATUSES = ['online', 'online', 'online', 'online', 'warning', 'offline', 'alarm']
function statusAt(i) {
  return STATUSES[i % STATUSES.length]
}

function floorHeight(b) {
  return b.size[2] / b.floors
}

/** Unit fraction in [0, 1) — never use signed % on negative JS remainders. */
function unitFrac(seed) {
  const x = Math.sin(seed) * 43758.5453123
  return x - Math.floor(x)
}

function round(n) {
  return Math.round(n * 10) / 10
}

/**
 * Indoor placement strictly inside footprint AABB.
 * Uses 60% of L×W around baseCenter so rounded coords stay inside.
 */
function placeInBuilding(b, floor, i, salt = 0) {
  const [L, W] = b.size
  const [cx, cy] = b.center
  const h = floorHeight(b)
  const f = Math.max(1, Math.min(Math.floor(floor), b.floors))
  // map [0,1) → [-0.5, 0.5) then * 0.6 → ±60% of half-extent
  const jx = (unitFrac(i * 12.9898 + salt * 1.7) - 0.5) * 0.6
  const jy = (unitFrac(i * 78.233 + salt * 3.1) - 0.5) * 0.6
  const x = cx + jx * L
  const y = cy + jy * W
  const z = (f - 1) * h + h * 0.55
  // clamp hard to footprint (safety for rounding)
  const minX = cx - L / 2 + 0.5
  const maxX = cx + L / 2 - 0.5
  const minY = cy - W / 2 + 0.5
  const maxY = cy + W / 2 - 0.5
  return {
    floor: f,
    placement: 'indoor',
    position: [
      round(Math.min(maxX, Math.max(minX, x))),
      round(Math.min(maxY, Math.max(minY, y))),
      round(z),
    ],
  }
}

/** Outdoor near building façade, explicitly outside footprint. */
function placeOutdoorNear(b, i, salt = 0) {
  const [L, W] = b.size
  const [cx, cy] = b.center
  const side = i % 4
  const off = 6 + (i % 5) * 0.7
  let x = cx
  let y = cy
  if (side === 0) y = cy - W / 2 - off
  if (side === 1) y = cy + W / 2 + off
  if (side === 2) x = cx - L / 2 - off
  if (side === 3) x = cx + L / 2 + off
  const j = (unitFrac(i * 17.3 + salt) - 0.5) * 4
  return {
    floor: 0,
    placement: 'outdoor',
    position: [round(x + j), round(y + j * 0.3), 1.2],
  }
}

function pointOnRoute(route, t) {
  // t in [0, 1] along polyline by segment length
  const pts = route.controlPoints
  if (pts.length < 2) return [...pts[0]]
  let total = 0
  const seglen = []
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
    seglen.push(d)
    total += d
  }
  if (total < 1e-9) return [...pts[0]]
  let dist = Math.min(1, Math.max(0, t)) * total
  for (let i = 0; i < seglen.length; i++) {
    if (dist <= seglen[i] || i === seglen.length - 1) {
      const u = seglen[i] < 1e-9 ? 0 : dist / seglen[i]
      const x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u
      const y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u
      const z = pts[i][2] + (pts[i + 1][2] - pts[i][2]) * u
      return [round(x), round(y), round(z)]
    }
    dist -= seglen[i]
  }
  return [...pts[pts.length - 1]]
}

const BLD_ORDER = buildings.map((b) => b.id)
function takeBuilding(i) {
  return byId[BLD_ORDER[i % BLD_ORDER.length]]
}

const devices = []
let n = 0

function pushDevice(type, builder) {
  n++
  const idNum = String(devices.filter((d) => d.type === type).length + 1).padStart(3, '0')
  const prefix = {
    camera: 'DEV-CAM',
    access: 'DEV-ACS',
    hvac: 'DEV-HVAC',
    power: 'DEV-PWR',
    water: 'DEV-WTR',
    fire: 'DEV-FIRE',
    env: 'DEV-ENV',
    charger: 'DEV-CHG',
  }[type] || 'DEV'
  const b = builder()
  devices.push({
    id: `${prefix}-${idNum}`,
    buildingId: b.buildingId,
    floor: b.floor,
    placement: b.placement,
    type,
    status: statusAt(n),
    position: b.position,
  })
}

for (let i = 0; i < 48; i++) {
  const b = takeBuilding(i)
  const floor = 1 + (i % b.floors)
  const p = placeInBuilding(b, floor, i, 1)
  pushDevice('camera', () => ({ buildingId: b.id, ...p }))
}
for (let i = 0; i < 28; i++) {
  const b = takeBuilding(i + 3)
  const floor = i % 5 === 0 ? Math.min(2, b.floors) : 1
  const p = placeInBuilding(b, floor, i, 2)
  pushDevice('access', () => ({ buildingId: b.id, ...p }))
}
for (let i = 0; i < 14; i++) {
  const b = takeBuilding(i + 1)
  const floor = Math.max(1, b.floors - (i % 2))
  const p = placeInBuilding(b, floor, i, 3)
  pushDevice('hvac', () => ({ buildingId: b.id, ...p }))
}
for (let i = 0; i < 10; i++) {
  const b = takeBuilding(i + 2)
  const floor = 1 + (i % Math.min(2, b.floors))
  const p = placeInBuilding(b, floor, i, 4)
  pushDevice('power', () => ({ buildingId: b.id, ...p }))
}
for (let i = 0; i < 20; i++) {
  const b = takeBuilding(i + 4)
  const floor = 1 + (i % b.floors)
  const p = placeInBuilding(b, floor, i, 5)
  pushDevice('fire', () => ({ buildingId: b.id, ...p }))
}
for (let i = 0; i < 18; i++) {
  const b = takeBuilding(i + 5)
  if (i % 3 === 0) {
    const p = placeOutdoorNear(b, i, 6)
    pushDevice('env', () => ({ buildingId: b.id, ...p }))
  } else {
    const floor = 1 + (i % b.floors)
    const p = placeInBuilding(b, floor, i, 6)
    pushDevice('env', () => ({ buildingId: b.id, ...p }))
  }
}
// All 12 chargers inside SIT-CHARGE-01 (24 stalls = dual-gun); host BLD-PKG-01 nearest zone D
// Charge pad y∈[110,132] — south of PKG footprint (minY≈137), north of fire loop buffer
const chargeSite = { minX: 960, maxX: 1040, minY: 110, maxY: 132 }
for (let i = 0; i < 12; i++) {
  const col = i % 4
  const row = Math.floor(i / 4)
  const x = chargeSite.minX + 10 + col * 18
  const y = chargeSite.minY + 4 + row * 6
  pushDevice('charger', () => ({
    buildingId: 'BLD-PKG-01',
    floor: 0,
    placement: 'outdoor',
    position: [round(x), round(y), 1.2],
  }))
}
for (let i = 0; i < 10; i++) {
  const b = takeBuilding(i + 6)
  const p = placeInBuilding(b, 1, i, 8)
  pushDevice('water', () => ({ buildingId: b.id, ...p }))
}

function forceOnEnergy(type, id, floor) {
  const b = byId['BLD-ENE-01']
  const p = placeInBuilding(b, floor, 99, type.length)
  const idx = devices.findIndex((d) => d.id === id)
  const row = {
    id,
    buildingId: 'BLD-ENE-01',
    floor,
    placement: 'indoor',
    type,
    status: 'online',
    position: p.position,
  }
  if (idx >= 0) devices[idx] = row
  else devices.push(row)
}
forceOnEnergy('hvac', 'DEV-HVAC-001', 1)
forceOnEnergy('fire', 'DEV-FIRE-001', 1)

// Verify indoor in footprint
let outCount = 0
for (const d of devices) {
  if (d.placement !== 'indoor') continue
  const b = byId[d.buildingId]
  const [L, W] = b.size
  const [cx, cy] = b.center
  const x = d.position[0]
  const y = d.position[1]
  if (x < cx - L / 2 || x > cx + L / 2 || y < cy - W / 2 || y > cy + W / 2) {
    outCount++
    console.error('OUT', d.id, d.position, b.id)
  }
}
if (outCount > 0) {
  console.error('indoor outside footprint', outCount)
  process.exit(1)
}

writeFileSync(
  join(dataDir, 'devices.json'),
  JSON.stringify(
    {
      fictional: true,
      positionSemantics: 'campusLocalMeters',
      devices,
    },
    null,
    2,
  ) + '\n',
)
console.log(
  'devices',
  devices.length,
  'indoor',
  devices.filter((d) => d.placement === 'indoor').length,
  'outdoor',
  devices.filter((d) => d.placement === 'outdoor').length,
)

// --- vehicles 24: position on assigned route ---
const kinds = [
  ...Array(4).fill('logistics'),
  ...Array(2).fill('patrol'),
  ...Array(1).fill('fire_truck'),
  ...Array(8).fill('visitor'),
  ...Array(6).fill('service'),
  ...Array(3).fill('bus'),
]
const routeByKind = {
  logistics: 'RTE-LOGISTICS',
  patrol: 'RTE-PATROL',
  fire_truck: 'RTE-FIRE-INGRESS',
  visitor: 'RTE-VISITOR-PARK',
  service: 'RTE-MAIN-LOOP',
  bus: 'RTE-MAIN-LOOP',
}
const vehicles = []
for (let i = 0; i < 24; i++) {
  const kind = kinds[i]
  const routeId = routeByKind[kind]
  const route = routeById[routeId]
  if (!route) throw new Error('missing route ' + routeId)
  // VEH-007 fire truck: staged idle at gate until scenario t=210 dispatch
  const isFire = kind === 'fire_truck'
  const isVisitor = kind === 'visitor'
  const isLogistics = kind === 'logistics'
  let t = ((i * 0.0417) % 0.98) + 0.01
  if (isFire) t = 0
  if (isVisitor) t = 0.85 + (i % 8) * 0.02 // near park end
  if (isLogistics) t = 0.9 // near dock end
  const status = isFire ? 'idle' : i % 4 === 0 ? 'moving' : 'idle'
  vehicles.push({
    id: `VEH-${String(i + 1).padStart(3, '0')}`,
    kind,
    routeId,
    position: pointOnRoute(route, t),
    status,
    label: `Fictional ${kind} ${i + 1}`,
  })
}
writeFileSync(
  join(dataDir, 'vehicles.json'),
  JSON.stringify({ fictional: true, vehicles }, null, 2) + '\n',
)
console.log('vehicles', vehicles.length, 'on routes')

// --- alarms (same as before) ---
const alarms = [
  { id: 'ALM-RTN-001', sourceTwinId: 'BLD-OPS-01', severity: 3, category: 'hvac', startAt: -3600, status: 'acknowledged', routine: true, message: '运营中心机房温湿度轻度偏离（虚构）' },
  { id: 'ALM-RTN-002', sourceTwinId: 'BLD-HQ-01', severity: 3, category: 'power', startAt: -7200, status: 'processing', routine: true, message: '总部配电支路负载偏高（虚构）' },
  { id: 'ALM-RTN-003', sourceTwinId: 'BLD-DC-01', severity: 2, category: 'env', startAt: -1800, status: 'new', routine: true, message: '数据中心新风滤网压差预警（虚构）' },
  { id: 'ALM-RTN-004', sourceTwinId: 'BLD-LOG-01', severity: 3, category: 'access', startAt: -900, status: 'resolved', endAt: -100, routine: true, message: '物流门禁短时离线已恢复（虚构）' },
  { id: 'ALM-RTN-005', sourceTwinId: 'BLD-RND-01', severity: 3, category: 'water', startAt: -5400, status: 'acknowledged', routine: true, message: '研发楼 A 给水压力波动（虚构）' },
  { id: 'ALM-RTN-006', sourceTwinId: 'BLD-RND-02', severity: 3, category: 'hvac', startAt: -4000, status: 'new', routine: true, message: '研发楼 B 空调末端故障票（虚构）' },
  { id: 'ALM-RTN-007', sourceTwinId: 'BLD-LAB-01', severity: 2, category: 'fire', startAt: -1200, status: 'acknowledged', routine: true, message: '实验中心烟感探头脏污维护（虚构）' },
  { id: 'ALM-RTN-008', sourceTwinId: 'BLD-SVC-01', severity: 3, category: 'env', startAt: -600, status: 'new', routine: true, message: '公共服务中心 CO2 短时升高（虚构）' },
  { id: 'ALM-RTN-009', sourceTwinId: 'BLD-PKG-01', severity: 3, category: 'charger', startAt: -3000, status: 'processing', routine: true, message: '停车楼充电桩通讯中断（虚构）' },
  { id: 'ALM-RTN-010', sourceTwinId: 'BLD-EXH-01', severity: 3, category: 'camera', startAt: -2400, status: 'resolved', endAt: -200, routine: true, message: '展示中心摄像头离线已恢复（虚构）' },
  { id: 'ALM-RTN-011', sourceTwinId: 'BLD-ENE-01', severity: 2, category: 'power', startAt: -8000, status: 'acknowledged', routine: true, message: '能源站变压器油温趋势偏高（虚构）' },
  { id: 'ALM-RTN-012', sourceTwinId: 'BLD-OPS-01', severity: 3, category: 'access', startAt: -150, status: 'new', routine: true, message: '运营中心访客通道尾随提醒（虚构）' },
  { id: 'ALM-ENE-CHILLER-01', sourceTwinId: 'BLD-ENE-01', severity: 2, category: 'hvac', startAt: 140, status: 'resolved', endAt: 340, routine: false, message: '综合能源站冷机出水温度偏高' },
  { id: 'ALM-ENE-SMOKE-01', sourceTwinId: 'BLD-ENE-01', severity: 2, category: 'fire', startAt: 160, status: 'resolved', endAt: 330, routine: false, message: '综合能源站烟感告警' },
]
writeFileSync(join(dataDir, 'alarms.json'), JSON.stringify({ fictional: true, alarms }, null, 2) + '\n')

const SEED = 20260727
const REF_ISO = '2026-07-27T00:00:00+08:00'
function mulberry32(a) {
  return function () {
    let t = (a += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = mulberry32(SEED)

/** Solar production shape by hour-of-day (0..23); daily series uses representative daylight hour 12. */
function hourProfile(hour) {
  return Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI))
}

/**
 * Historical series ending at REF_ISO.
 * originIso = reference - (count * stepMin) minutes.
 * For 1d aggregation, each sample is a daily total derived from daytime PV profile (not midnight-only).
 */
function makeSeries(id, granularity, count, stepMin, window) {
  const samples = []
  let soc = 0.62
  const spanMin = count * stepMin
  // origin is span before reference (historical window)
  const originDate = new Date('2026-07-27T00:00:00+08:00')
  originDate.setUTCMinutes(originDate.getUTCMinutes() - spanMin)
  // simpler: hardcode origins
  const originByWindow = {
    today: '2026-07-27T00:00:00+08:00',
    rolling_7d: '2026-07-20T00:00:00+08:00',
    rolling_30d: '2026-06-27T00:00:00+08:00',
  }
  for (let i = 0; i < count; i++) {
    let hour
    if (granularity === '1d') {
      // daily energy: use effective mid-day solar (hour 12) with mild day-to-day variation
      hour = 12
    } else {
      hour = ((i * stepMin) / 60) % 24
    }
    const dayFactor = 0.85 + 0.15 * Math.sin((i / Math.max(1, count)) * Math.PI * 2)
    const base = 1800 + Math.sin((hour / 24) * Math.PI * 2) * 400
    let loadKw = base + (rand() - 0.5) * 120
    // RT3-BS-004: PV is solar — force zero outside daylight [6, 18); no night noise.
    const solar = hourProfile(hour)
    let pvKw = solar * 900 * dayFactor
    // Consume PV noise only while the sun profile is active. This keeps the
    // generated value and the derived SOC on the same physical sample: night
    // PV is exactly zero and cannot influence storage state through a hidden
    // pre-clamp value.
    if (solar > 0) {
      pvKw += (rand() - 0.5) * 40
    }
    if (granularity === '1d') {
      // integrate rough daily: scale load to daily average kW, PV as daily peak-equivalent average
      loadKw = 1600 + (rand() - 0.5) * 80 + Math.sin((i / 30) * Math.PI * 2) * 100
      // nonzero daily PV average (kW-average over 24h equivalent of ~5 peak sun hours)
      pvKw = Math.max(40, 180 * dayFactor + (rand() - 0.5) * 20)
    } else if (hour < 6 || hour >= 18) {
      pvKw = 0
    }
    loadKw = round(loadKw)
    pvKw = round(Math.max(0, pvKw))
    soc = Math.min(0.95, Math.max(0.15, soc + (pvKw - loadKw * 0.05) * 0.0002 + (rand() - 0.5) * 0.01))
    samples.push({
      tMin: i * stepMin,
      loadKw,
      pvKw,
      soc: round(soc * 1000) / 1000,
      carbonT: round(loadKw * 0.0004 * (stepMin / 60) * 1000) / 1000,
    })
  }
  return {
    id,
    granularity,
    sampleCount: count,
    originIso: originByWindow[window],
    referenceIso: REF_ISO,
    timeDirection: window === 'today' ? 'forward_from_origin' : 'historical',
    window,
    fixedSeed: SEED,
    samples,
  }
}
const energy = {
  fictional: true,
  fixedSeed: SEED,
  series: [
    makeSeries('energy-today-5min', '5min', 288, 5, 'today'),
    makeSeries('energy-7d-1h', '1h', 168, 60, 'rolling_7d'),
    makeSeries('energy-30d-1d', '1d', 30, 1440, 'rolling_30d'),
  ],
}
writeFileSync(join(dataDir, 'energy.json'), JSON.stringify(energy, null, 2) + '\n')
console.log(
  'energy 30d pvNonzero',
  energy.series[2].samples.filter((s) => s.pvKw > 0).length,
  'origin',
  energy.series[2].originIso,
)
console.log('done')
