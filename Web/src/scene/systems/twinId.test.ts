import { Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import { buildTwinIdMap, findObjectByTwinId, resolveTwinId } from './twinId'

function makeTree(): { root: Object3D; body: Object3D; roof: Object3D; building: Object3D } {
  const root = new Object3D()
  root.name = 'Scene'

  const ground = new Object3D()
  ground.name = 'SPIKE_Ground_100m'
  root.add(ground)

  const building = new Object3D()
  building.name = 'TEST-BLD-01'
  building.userData = { twinId: 'TEST-BLD-01', category: 'building', zoneId: 'ZON-SPIKE' }
  root.add(building)

  const body = new Object3D()
  body.name = 'TEST-BLD-01_Body'
  building.add(body)

  const roof = new Object3D()
  roof.name = 'TEST-BLD-01_Roof'
  building.add(roof)

  return { root, body, roof, building }
}

describe('resolveTwinId', () => {
  it('walks parents to find twinId on building node', () => {
    const { body, building } = makeTree()
    expect(resolveTwinId(body)).toBe('TEST-BLD-01')
    expect(resolveTwinId(building)).toBe('TEST-BLD-01')
  })

  it('returns null when no twinId in ancestry', () => {
    const { root } = makeTree()
    const ground = root.children.find((c) => c.name === 'SPIKE_Ground_100m')
    expect(resolveTwinId(ground)).toBeNull()
    expect(resolveTwinId(null)).toBeNull()
  })
})

describe('findObjectByTwinId / buildTwinIdMap', () => {
  it('locates TEST-BLD-01 and maps twinIds', () => {
    const { root, building } = makeTree()
    expect(findObjectByTwinId(root, 'TEST-BLD-01')).toBe(building)
    expect(findObjectByTwinId(root, 'MISSING')).toBeNull()

    const map = buildTwinIdMap(root)
    expect(map.size).toBe(1)
    expect(map.get('TEST-BLD-01')).toBe(building)
  })
})
