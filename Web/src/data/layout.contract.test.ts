/**
 * Image / generator contract regressions for campus_layout.png (RC-LAY-*).
 * Asserts generator source contracts + on-disk PNG geometry — not pixel ML.
 *
 * Node APIs are intentional (layout is a design deliverable on disk). App tsconfig
 * only lists vite/client; triple-slash pulls @types/node for this file only.
 * Paths resolve from Web package cwd (`npm test` / vitest run from Web/).
 */
/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/** Workspace root when tests run with cwd = Web/. */
const root = join(process.cwd(), '..')
const scriptPath = join(root, 'Blender/scripts/render_campus_layout.py')
const pngPath = join(root, 'Blender/references/campus_layout.png')
const tempPrefix = 'horizon-p2-layout-'
const tempRoot = mkdtempSync(join(tmpdir(), tempPrefix))
const renderA = join(tempRoot, 'campus-layout-a.png')
const renderB = join(tempRoot, 'campus-layout-b.png')
const reportAPath = join(tempRoot, 'render-report-a.json')
const reportBPath = join(tempRoot, 'render-report-b.json')

type RenderReport = {
  width: number
  height: number
  pngSha256: string
  calloutBoxes: Record<string, [number, number, number, number]>
  calloutOutsideFrame: Record<string, [number, number, number, number]>
  calloutOverlaps: Array<{ left: string; right: string }>
  originMark: string
  oneWayArrowRouteIds: string[]
  boardwalkStyle: string
}

function render(out: string, report: string): void {
  execFileSync('python', [scriptPath, '--out', out, '--report-json', report], {
    cwd: root,
    encoding: 'utf8',
  })
}

function removeVerifiedTempRoot(): void {
  const resolvedTmp = resolve(realpathSync(tmpdir()))
  const resolvedRoot = resolve(realpathSync(tempRoot))
  const isDirectChild = resolve(resolvedRoot, '..') === resolvedTmp
  if (!isDirectChild || !basename(resolvedRoot).startsWith(tempPrefix)) {
    throw new Error(`Refusing to remove unverified layout temp root: ${resolvedRoot}`)
  }
  rmSync(resolvedRoot, { recursive: true, force: true })
}

let reportA: RenderReport
let reportB: RenderReport

beforeAll(() => {
  render(renderA, reportAPath)
  render(renderB, reportBPath)
  reportA = JSON.parse(readFileSync(reportAPath, 'utf8')) as RenderReport
  reportB = JSON.parse(readFileSync(reportBPath, 'utf8')) as RenderReport
})

afterAll(removeVerifiedTempRoot)

describe('RC-LAY layout generator + PNG contract', () => {
  it('render_campus_layout.py includes pedestrian in kind_order', () => {
    const src = readFileSync(scriptPath, 'utf8')
    expect(src).toMatch(/kind_order\s*=\s*\[[\s\S]*?"pedestrian"/)
    expect(src).toContain('ROUTE_ID_LABELS')
    expect(src).toContain('EMERGENCY_ROUTE_STYLES')
    // ROUTE_ID_LABELS must be used on draw path, not only defined
    expect(src).toMatch(/rid in ROUTE_ID_LABELS|ROUTE_ID_LABELS\.get/)
  })

  it('F-DES-HIER-001 draws fire after tour/patrol/pedestrian (emergency on top)', () => {
    const src = readFileSync(scriptPath, 'utf8')
    expect(src).toContain('kind_order_draw')
    const m = src.match(/kind_order_draw\s*=\s*\[([\s\S]*?)\]/)
    expect(m).toBeTruthy()
    const body = m![1]
    const fireIdx = body.indexOf('"fire"')
    const tourIdx = body.indexOf('"tour"')
    const patrolIdx = body.indexOf('"patrol"')
    const pedIdx = body.indexOf('"pedestrian"')
    expect(fireIdx).toBeGreaterThan(tourIdx)
    expect(fireIdx).toBeGreaterThan(patrolIdx)
    expect(fireIdx).toBeGreaterThan(pedIdx)
  })

  it('F-DES-002 legend documents white residual as ROW/landscape', () => {
    const src = readFileSync(scriptPath, 'utf8')
    expect(src).toMatch(/ROW\/landscape|unzonedLandSemantics/)
    expect(src).toContain('white = ROW/landscape')
  })

  it('F-DES-001 clamps route/gate labels inside map (not legend)', () => {
    const src = readFileSync(scriptPath, 'utf8')
    expect(src).toContain('clamp_label_xy')
    expect(src).toContain('map_right')
  })

  it('generator has loading_dock fill + site legend entry', () => {
    const src = readFileSync(scriptPath, 'utf8')
    expect(src).toMatch(/"loading_dock"\s*:/)
    expect(src).toMatch(/\("loading_dock".*loading dock/)
  })

  it('legend uses widthM-proportional stroke (not fixed 2–5 only)', () => {
    const src = readFileSync(scriptPath, 'utf8')
    expect(src).toMatch(/size_px\(float\(style\.get\("width"/)
    expect(src).toContain('stroke ∝ widthM')
  })

  it('emergency styles distinguish fire ring / ingress / evac / EMG', () => {
    const src = readFileSync(scriptPath, 'utf8')
    for (const id of [
      'RTE-FIRE-LOOP',
      'RTE-FIRE-INGRESS',
      'RTE-EVAC-ENE',
      'RTE-EMG-EAST',
      'RTE-EMG-WEST',
    ]) {
      expect(src).toContain(id)
    }
    expect(src).toContain('dash')
  })

  it('campus_layout.png exists with expected dimensions payload', () => {
    expect(existsSync(pngPath), pngPath).toBe(true)
    const st = statSync(pngPath)
    expect(st.size).toBeGreaterThan(50_000)
    // PNG IHDR: width/height big-endian at bytes 16–23 after 8-byte signature + 8-byte chunk header
    const buf = readFileSync(pngPath)
    expect(buf[0]).toBe(0x89)
    expect(buf[1]).toBe(0x50) // P
    expect(buf[2]).toBe(0x4e) // N
    expect(buf[3]).toBe(0x47) // G
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    expect(width).toBe(1600)
    expect(height).toBe(1100)
  })

  it('executes the renderer twice and reproduces the approved PNG byte-for-byte', () => {
    expect(readFileSync(renderA)).toEqual(readFileSync(renderB))
    expect(readFileSync(renderA)).toEqual(readFileSync(pngPath))
    expect(reportA.pngSha256).toBe(reportB.pngSha256)
    expect(reportA.width).toBe(1600)
    expect(reportA.height).toBe(1100)
  })

  it('actual rendered key callouts stay inside the map and do not mutually collide', () => {
    expect(Object.keys(reportA.calloutBoxes)).toEqual(
      expect.arrayContaining([
        'GAT-MAIN-01',
        'GAT-LOG-01',
        'GAT-EMG-01',
        'GAT-EMG-02',
        'RTE-FIRE-LOOP',
        'RTE-FIRE-INGRESS',
        'RTE-EMG-EAST',
        'RTE-EMG-WEST',
      ]),
    )
    expect(reportA.calloutOutsideFrame).toEqual({})
    expect(reportA.calloutOverlaps).toEqual([])
    expect(reportA.calloutBoxes).not.toHaveProperty('RTE-EVAC-ENE')
  })

  it('renders the coordinate origin, all one-way directions, and a distinct boardwalk style', () => {
    expect(reportA.originMark).toBe('[0,0] SW')
    expect(reportA.oneWayArrowRouteIds).toEqual([
      'RTE-EVAC-ENE',
      'RTE-FIRE-INGRESS',
      'RTE-PATROL',
      'RTE-TOUR',
      'RTE-VISITOR-PARK',
    ])
    expect(reportA.boardwalkStyle).toBe('timber_hatch')
  })

  it('does not silently default widthM in stroke path', () => {
    const src = readFileSync(scriptPath, 'utf8')
    expect(src).not.toMatch(/widthM\)\s*or\s*6/)
    expect(src).not.toMatch(/get\("widthM"\)\s*or\s*6/)
    expect(src).toContain('missing required widthM')
  })
})
