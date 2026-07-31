import { describe, expect, it } from 'vitest'
import {
  COORD_ADAPTER_ID,
  KNOWN_ANCHORS,
  campusRoundTripResidual,
  campusToThree,
  isCampusConvertedToThree,
  threeFrameFromCampusCamera,
  threeToCampus,
} from './coordinates'
// Public surface must re-export adapter (regression: no silent dual-convention).
import {
  COORD_ADAPTER_ID as publicAdapterId,
  campusToThree as publicCampusToThree,
  threeToCampus as publicThreeToCampus,
} from './index'

describe('RC-COORD-001 single named source-to-render adapter', () => {
  it('exports stable adapter id', () => {
    expect(COORD_ADAPTER_ID).toBe('campusZUp_to_threeYUp_v1')
    expect(publicAdapterId).toBe(COORD_ADAPTER_ID)
  })

  it('maps campus [x, northY, upZ] → three (x, upZ, -northY)', () => {
    expect(campusToThree([100, 200, 30])).toEqual([100, 30, -200])
    expect(publicCampusToThree([1, 2, 3])).toEqual([1, 3, -2])
  })

  it('inverse three → campus is exact', () => {
    expect(threeToCampus([100, 30, -200])).toEqual([100, 200, 30])
    expect(publicThreeToCampus([1, 3, -2])).toEqual([1, 2, 3])
  })

  it('round-trip residual ≤ 1e-9 for random campus samples', () => {
    const samples: Array<[number, number, number]> = [
      [0, 0, 0],
      [600, 400, 0],
      [1200, 800, 80],
      [420.5, 199.25, 12.75],
      [-0, 1e-6, 36],
    ]
    for (const s of samples) {
      expect(campusRoundTripResidual(s)).toBeLessThanOrEqual(1e-9)
    }
  })
})

describe('RC-COORD-002 known-anchor Blender/Three proof', () => {
  it('BLD-OPS-01 base center campus→three→campus residual ≤ 1e-6', () => {
    const a = KNOWN_ANCHORS['BLD-OPS-01']
    expect(campusToThree(a.campusBase)).toEqual(a.threeBase)
    expect(threeToCampus(a.threeBase)).toEqual([...a.campusBase])
    expect(campusRoundTripResidual(a.campusBase)).toBeLessThanOrEqual(1e-6)
  })

  it('campus height on Z lands on Three Y (roof)', () => {
    const a = KNOWN_ANCHORS['BLD-OPS-01']
    const three = campusToThree(a.campusRoof)
    expect(three[1]).toBe(36) // height on Y
    expect(three).toEqual(a.threeRoof)
    expect(campusRoundTripResidual(a.campusRoof)).toBeLessThanOrEqual(1e-6)
  })

  it('CAM_TOP eye height 1100 on campus Z becomes Three Y', () => {
    const a = KNOWN_ANCHORS.CAM_TOP
    const three = campusToThree(a.campusEye)
    expect(three).toEqual(a.threeEye)
    expect(three[1]).toBe(1100)
    expect(isCampusConvertedToThree(a.campusEye, three)).toBe(true)
    // Unconverted campus vector must NOT equal Three placement
    expect(isCampusConvertedToThree(a.campusEye, a.campusEye)).toBe(false)
  })
})

describe('RC-COORD-003 fixture camera → R3F frame uses adapter', () => {
  it('threeFrameFromCampusCamera converts position and lookAt', () => {
    const frame = threeFrameFromCampusCamera({
      position: KNOWN_ANCHORS.CAM_TOP.campusEye,
      lookAt: KNOWN_ANCHORS.CAM_TOP.campusLookAt,
      near: 1,
      far: 5000,
    })
    expect(frame.position).toEqual(KNOWN_ANCHORS.CAM_TOP.threeEye)
    expect(frame.target).toEqual(KNOWN_ANCHORS.CAM_TOP.threeLookAt)
    expect(frame.near).toBe(1)
    expect(frame.far).toBe(5000)
  })

  it('RT2-COORD-001 supplies non-parallel Three up for CAM_TOP', () => {
    const frame = threeFrameFromCampusCamera({
      position: KNOWN_ANCHORS.CAM_TOP.campusEye,
      lookAt: KNOWN_ANCHORS.CAM_TOP.campusLookAt,
      near: 1,
      far: 5000,
    })
    expect(frame.up).toBeDefined()
    // Pure −Y look: default up (0,1,0) is parallel; adapter must use campus north → (0,0,−1)
    expect(frame.up).toEqual([0, 0, -1])
    const fx = frame.target[0] - frame.position[0]
    const fy = frame.target[1] - frame.position[1]
    const fz = frame.target[2] - frame.position[2]
    const flen = Math.hypot(fx, fy, fz) || 1
    const forward = [fx / flen, fy / flen, fz / flen]
    const dot =
      forward[0] * frame.up[0] + forward[1] * frame.up[1] + forward[2] * frame.up[2]
    expect(Math.abs(dot)).toBeLessThanOrEqual(0.95)
  })

  it('rejects silent dual-convention equality', () => {
    const campus = [600, 400, 1100] as const
    const unconverted = campus
    const converted = campusToThree(campus)
    expect(unconverted[1]).not.toBe(converted[1])
    expect(unconverted).not.toEqual(converted)
  })
})
