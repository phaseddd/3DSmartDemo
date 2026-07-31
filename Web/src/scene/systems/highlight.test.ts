import { describe, expect, it } from 'vitest'
import { Color, Mesh, MeshStandardMaterial, Object3D } from 'three'
import {
  HIGHLIGHT_EMISSIVE,
  HIGHLIGHT_INTENSITY,
  applyHighlight,
  captureEmissiveSnapshots,
  restoreEmissive,
  type EmissiveSnapshot,
} from './highlight'

function makeMat(emissiveHex: string, intensity: number): MeshStandardMaterial {
  const m = new MeshStandardMaterial()
  m.emissive = new Color(emissiveHex)
  m.emissiveIntensity = intensity
  return m
}

describe('highlight emissive restore', () => {
  it('captures color and intensity per material uuid', () => {
    const root = new Object3D()
    const a = makeMat('#112233', 0.25)
    const b = makeMat('#abcdef', 1.75)
    const mesh = new Mesh()
    mesh.material = [a, b]
    root.add(mesh)

    const snaps = captureEmissiveSnapshots(root)
    expect(snaps.size).toBe(2)
    expect(snaps.get(a.uuid)?.intensity).toBe(0.25)
    expect(snaps.get(a.uuid)?.color.getHexString()).toBe('112233')
    expect(snaps.get(b.uuid)?.intensity).toBe(1.75)
    expect(snaps.get(b.uuid)?.color.getHexString()).toBe('abcdef')
  })

  it('restores original intensity (not hardcoded 1) on clear', () => {
    const root = new Object3D()
    const mat = makeMat('#404040', 0.33)
    const mesh = new Mesh()
    mesh.material = mat
    root.add(mesh)

    const originals = new Map<string, EmissiveSnapshot>()
    applyHighlight(root, true, originals)
    expect(mat.emissive.getHexString()).toBe(HIGHLIGHT_EMISSIVE.getHexString())
    expect(mat.emissiveIntensity).toBe(HIGHLIGHT_INTENSITY)
    expect(originals.get(mat.uuid)?.intensity).toBe(0.33)

    applyHighlight(root, false, originals)
    expect(mat.emissive.getHexString()).toBe('404040')
    expect(mat.emissiveIntensity).toBe(0.33)
    expect(originals.size).toBe(0)
  })

  it('restores multi-material mesh independently', () => {
    const root = new Object3D()
    const cool = makeMat('#101010', 0.1)
    const warm = makeMat('#202020', 2.5)
    const mesh = new Mesh()
    mesh.material = [cool, warm]
    root.add(mesh)

    const originals = new Map<string, EmissiveSnapshot>()
    applyHighlight(root, true, originals)
    expect(cool.emissiveIntensity).toBe(HIGHLIGHT_INTENSITY)
    expect(warm.emissiveIntensity).toBe(HIGHLIGHT_INTENSITY)

    applyHighlight(root, false, originals)
    expect(cool.emissiveIntensity).toBe(0.1)
    expect(warm.emissiveIntensity).toBe(2.5)
    expect(cool.emissive.getHexString()).toBe('101010')
    expect(warm.emissive.getHexString()).toBe('202020')
  })

  it('restoreEmissive helper sets both fields', () => {
    const mat = makeMat('#ffffff', 9)
    const snap: EmissiveSnapshot = {
      color: new Color('#010203'),
      intensity: 0.42,
    }
    restoreEmissive(mat, snap)
    expect(mat.emissive.getHexString()).toBe('010203')
    expect(mat.emissiveIntensity).toBe(0.42)
  })
})
