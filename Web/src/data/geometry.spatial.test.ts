import { describe, expect, it } from 'vitest'
import {
  CAMERA_COMPOSITION_MIN_FILL,
  aabbNdcExtents,
  buildingAabb3,
  distancePointToAabb2,
  distanceSegmentToAabb2,
  minDistancePolylineToAabb2,
  polylineSweptCollidesAabb2,
  routeSelfIntersections,
  segmentsIntersect2,
  sweptOverlapLengthAabb2,
} from './geometry'

describe('RC-RTE-002 segmentsIntersect2 + routeSelfIntersections', () => {
  it('detects proper X crossing', () => {
    expect(
      segmentsIntersect2([0, 0], [10, 10], [0, 10], [10, 0]),
    ).toBe(true)
  })

  it('adjacent collinear share does not count as proper cross for disjoint segs', () => {
    // T-junction interior
    expect(segmentsIntersect2([0, 0], [10, 0], [5, -1], [5, 1])).toBe(true)
  })

  it('non-intersecting parallel segments', () => {
    expect(segmentsIntersect2([0, 0], [10, 0], [0, 1], [10, 1])).toBe(false)
  })

  it('synthetic self-crossing polyline is flagged; simple ring is not', () => {
    const cross: Array<[number, number, number]> = [
      [0, 0, 0],
      [10, 0, 0],
      [10, 10, 0],
      [0, 10, 0],
      [0, -1, 0], // non-adjacent will not cross simple
      [5, 5, 0], // crosses first segment? 0,-1 → 5,5 vs others
      [0, 0, 0],
    ]
    // Classic bowtie / hourglass
    const bowtie: Array<[number, number, number]> = [
      [0, 0, 0],
      [10, 10, 0],
      [10, 0, 0],
      [0, 10, 0],
      [0, 0, 0],
    ]
    expect(routeSelfIntersections(bowtie).length).toBeGreaterThan(0)

    const ring: Array<[number, number, number]> = [
      [0, 0, 0],
      [10, 0, 0],
      [10, 10, 0],
      [0, 10, 0],
      [0, 0, 0],
    ]
    expect(routeSelfIntersections(ring)).toEqual([])

    // Pre-fix RTE-SLOW geometry (must stay detected if reintroduced)
    const preFixSlow: Array<[number, number, number]> = [
      [480, 280, 0],
      [500, 320, 0],
      [500, 400, 0],
      [500, 480, 0],
      [540, 500, 0],
      [560, 480, 0],
      [540, 440, 0],
      [510, 380, 0],
      [490, 320, 0],
      [480, 280, 0],
    ]
    const hits = routeSelfIntersections(preFixSlow)
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.some((h) => h.segI === 1 && h.segJ === 7)).toBe(true)

    void cross
  })
})

describe('RC-RTE-004 swept width vs AABB', () => {
  const park = { minX: 360, maxX: 450, minY: 22, maxY: 48 }

  it('distancePointToAabb2 is 0 inside and edge distance outside', () => {
    expect(distancePointToAabb2([400, 30], park)).toBe(0)
    expect(distancePointToAabb2([450, 50], park)).toBeCloseTo(2, 6)
  })

  it('pre-fix tour@(450,50) halfWidth=3 collides park', () => {
    const pts: Array<[number, number, number]> = [
      [350, 80, 0],
      [450, 50, 0],
      [500, 20, 0],
    ]
    expect(minDistancePolylineToAabb2(pts, park)).toBeLessThan(3)
    expect(polylineSweptCollidesAabb2(pts, park, 3)).toBe(true)
  })

  it('cleared tour path with halfWidth=3 does not collide park', () => {
    const pts: Array<[number, number, number]> = [
      [350, 80, 0],
      [470, 58, 0],
      [500, 20, 0],
    ]
    expect(minDistancePolylineToAabb2(pts, park)).toBeGreaterThanOrEqual(3)
    expect(polylineSweptCollidesAabb2(pts, park, 3)).toBe(false)
  })

  it('sweptOverlapLengthAabb2 is nonzero when ribbon overlaps', () => {
    const pts: Array<[number, number, number]> = [
      [400, 40, 0],
      [400, 10, 0],
    ]
    expect(sweptOverlapLengthAabb2(pts, park, 1)).toBeGreaterThan(0.5)
  })

  it('distanceSegmentToAabb2 matches point when far', () => {
    expect(distanceSegmentToAabb2([0, 0], [10, 0], park)).toBeGreaterThan(20)
  })
})

describe('RC-CAM composition helpers', () => {
  it('CAMERA_COMPOSITION_MIN_FILL is 0.18', () => {
    expect(CAMERA_COMPOSITION_MIN_FILL).toBe(0.18)
  })

  it('aabbNdcExtents reports fillScore from projected corners', () => {
    const cam = {
      id: 't',
      position: [0, -100, 50] as const,
      lookAt: [0, 0, 10] as const,
      fov: 50,
      near: 0.5,
      far: 5000,
    }
    const box = buildingAabb3('B', [0, 0, 0], [40, 20, 20])
    const e = aabbNdcExtents(cam, box, 16 / 9, 0.05)
    expect(e.inside).toBeGreaterThan(0)
    expect(e.fillScore).toBeGreaterThan(0)
    expect(e.spanX).toBeGreaterThanOrEqual(0)
    expect(e.spanY).toBeGreaterThanOrEqual(0)
  })
})
