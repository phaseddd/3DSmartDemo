import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber'
import { OrbitControls, PerspectiveCamera } from '@react-three/drei'
import { Box3, type Material, type Mesh, type Object3D, Vector3 } from 'three'
import { createGltfLoader, ensureMeshoptReady } from './loaders/createGltfLoader'
import { P1_SPIKE_MODEL_URL, P1_TEST_TWIN_ID } from './loaders/decoderPaths'
import {
  applyHighlight,
  type EmissiveSnapshot,
} from './systems/highlight'
import { buildTwinIdMap, resolveTwinId } from './systems/twinId'
import {
  COORD_ADAPTER_ID,
  threeFrameFromCampusCamera,
} from '../data/coordinates'

export type LoadState =
  | { status: 'idle' | 'loading'; progress: number }
  | { status: 'ready'; progress: 1 }
  | { status: 'error'; progress: number; message: string }

type SelectionState = {
  twinId: string
  object: Object3D
} | null

type FrameState = {
  position: [number, number, number]
  target: [number, number, number]
  /** Three world up; required from fixture adapter (RT2-COORD-001). */
  up?: [number, number, number]
  near: number
  far: number
}

/**
 * RC-COORD-003: fixture cameras (campus Z-up) enter R3F only via shared adapter.
 * Spike DEFAULT_FRAME stays Three-native (GLB bbox). Adapter smoke: CAM_TOP eye height → Y.
 * RT2-COORD-001: adapter must supply non-parallel `up` for CAM_TOP top-down.
 */
const FIXTURE_TOP_FRAME = threeFrameFromCampusCamera({
  position: [600, 400, 1100],
  lookAt: [600, 400, 0],
  near: 1,
  far: 5000,
})
if (
  FIXTURE_TOP_FRAME.position[1] !== 1100 ||
  COORD_ADAPTER_ID !== 'campusZUp_to_threeYUp_v1' ||
  !FIXTURE_TOP_FRAME.up ||
  Math.abs(FIXTURE_TOP_FRAME.up[1]) > 0.5
) {
  throw new Error('CampusCanvas: coordinate adapter wiring failed (RC-COORD-003 / RT2-COORD-001)')
}

/** Three-native default for P1 spike model (not campus fixture space). */
const DEFAULT_FRAME: FrameState = {
  position: [40, 30, 40],
  target: [0, 4, 0],
  up: [0, 1, 0],
  near: 0.1,
  far: 2000,
}

function disposeObject(root: Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as Mesh
    if (mesh.isMesh) {
      mesh.geometry?.dispose()
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const m of mats) {
        ;(m as Material | undefined)?.dispose?.()
      }
    }
  })
}

function computeFrame(root: Object3D): FrameState {
  const box = new Box3().setFromObject(root)
  const center = box.getCenter(new Vector3())
  const size = box.getSize(new Vector3())
  const maxDim = Math.max(size.x, size.y, size.z, 1)
  return {
    position: [center.x + maxDim * 1.2, center.y + maxDim * 0.9, center.z + maxDim * 1.2],
    target: [center.x, center.y, center.z],
    near: Math.max(0.1, maxDim / 100),
    far: maxDim * 50,
  }
}

type SpikeModelProps = {
  url: string
  onLoadState: (state: LoadState) => void
  onSceneReady: (root: Object3D | null, frame: FrameState | null) => void
  selectedTwinId: string | null
  onSelectTwinId: (twinId: string | null, object: Object3D | null) => void
}

/**
 * Loads GLB once per mount. Parent remounts with key={loadKey} for retry.
 */
function SpikeModel({
  url,
  onLoadState,
  onSceneReady,
  selectedTwinId,
  onSelectTwinId,
}: SpikeModelProps) {
  const sceneRef = useRef<Object3D | null>(null)
  /** material.uuid → original emissive color + intensity */
  const originalsRef = useRef(new Map<string, EmissiveSnapshot>())
  const { gl } = useThree()
  const [scene, setScene] = useState<Object3D | null>(null)

  useEffect(() => {
    let cancelled = false
    let disposeLoader: (() => void) | undefined
    let loadedRoot: Object3D | null = null
    const originals = originalsRef.current

    // Progress/error only — avoid synchronous setState on scene here (remount via key).
    queueMicrotask(() => {
      if (!cancelled) onLoadState({ status: 'loading', progress: 0 })
    })

    void (async () => {
      try {
        await ensureMeshoptReady()
        if (cancelled) return

        const { loader, dispose } = createGltfLoader(gl)
        disposeLoader = dispose

        const gltf = await new Promise<Awaited<ReturnType<typeof loader.loadAsync>>>(
          (resolve, reject) => {
            loader.load(
              url,
              resolve,
              (event) => {
                if (cancelled) return
                const total = event.total || 0
                const progress = total > 0 ? Math.min(1, event.loaded / total) : 0.15
                onLoadState({ status: 'loading', progress })
              },
              reject,
            )
          },
        )

        if (cancelled) {
          disposeObject(gltf.scene)
          return
        }

        loadedRoot = gltf.scene
        sceneRef.current = gltf.scene
        setScene(gltf.scene)
        onSceneReady(gltf.scene, computeFrame(gltf.scene))
        onLoadState({ status: 'ready', progress: 1 })

        const map = buildTwinIdMap(gltf.scene)
        if (!map.has(P1_TEST_TWIN_ID)) {
          console.warn(
            `[CampusCanvas] twinId ${P1_TEST_TWIN_ID} not found after load. Found:`,
            [...map.keys()],
          )
        }
      } catch (err) {
        if (cancelled) return
        const message = err instanceof Error ? err.message : String(err)
        console.error('[CampusCanvas] GLB load failed', err)
        onLoadState({ status: 'error', progress: 0, message })
        onSceneReady(null, null)
      }
    })()

    return () => {
      cancelled = true
      disposeLoader?.()
      if (loadedRoot) {
        disposeObject(loadedRoot)
      }
      sceneRef.current = null
      originals.clear()
    }
  }, [url, gl, onLoadState, onSceneReady])

  useEffect(() => {
    const root = sceneRef.current
    if (!root) return
    const originals = originalsRef.current
    applyHighlight(root, false, originals)
    if (!selectedTwinId) return
    const target = buildTwinIdMap(root).get(selectedTwinId)
    if (target) applyHighlight(target, true, originals)
  }, [selectedTwinId, scene])

  const handlePointerDown = useCallback(
    (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation()
      const twinId = resolveTwinId(event.object)
      if (twinId) {
        onSelectTwinId(twinId, event.object)
      }
    },
    [onSelectTwinId],
  )

  if (!scene) return null

  return (
    <group onPointerDown={handlePointerDown}>
      <primitive object={scene} />
    </group>
  )
}

function SceneContent({
  url,
  loadKey,
  onLoadState,
  onSceneReady,
  selectedTwinId,
  onSelectTwinId,
  onClearSelection,
  frame,
}: SpikeModelProps & {
  loadKey: number
  onClearSelection: () => void
  frame: FrameState
}) {
  return (
    <>
      <color attach="background" args={['#0b0f14']} />
      <PerspectiveCamera
        makeDefault
        position={frame.position}
        up={frame.up ?? [0, 1, 0]}
        near={frame.near}
        far={frame.far}
        fov={45}
      />
      <ambientLight intensity={0.55} />
      <directionalLight position={[40, 60, 30]} intensity={1.15} castShadow={false} />
      <hemisphereLight args={['#b1e1ff', '#334155', 0.35]} />
      <SpikeModel
        key={loadKey}
        url={url}
        onLoadState={onLoadState}
        onSceneReady={onSceneReady}
        selectedTwinId={selectedTwinId}
        onSelectTwinId={onSelectTwinId}
      />
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.02, 0]}
        onPointerDown={(e) => {
          e.stopPropagation()
          onClearSelection()
        }}
        visible={false}
      >
        <planeGeometry args={[500, 500]} />
        <meshBasicMaterial />
      </mesh>
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        maxPolarAngle={Math.PI * 0.49}
        target={frame.target}
      />
    </>
  )
}

function LoadingOverlay({ state, onRetry }: { state: LoadState; onRetry: () => void }): ReactNode {
  if (state.status === 'ready') return null
  const pct = Math.round((state.progress || 0) * 100)
  return (
    <div className="spike-overlay" role="status" aria-live="polite">
      {state.status === 'error' ? (
        <div className="spike-overlay-card">
          <h2>Model load failed</h2>
          <p>{state.message}</p>
          <button type="button" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : (
        <div className="spike-overlay-card">
          <h2>Loading campus spike…</h2>
          <div className="spike-progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className="spike-progress-bar" style={{ width: `${pct}%` }} />
          </div>
          <p>{pct}%</p>
        </div>
      )}
    </div>
  )
}

function DetailPanel({
  selection,
  onClear,
}: {
  selection: SelectionState
  onClear: () => void
}): ReactNode {
  if (!selection) return null
  const extras = selection.object.userData ?? {}
  return (
    <aside className="spike-detail" aria-label="Selection detail">
      <header className="spike-detail-header">
        <h2>Selection</h2>
        <button type="button" onClick={onClear}>
          Clear / overview
        </button>
      </header>
      <dl className="spike-detail-list">
        <div>
          <dt>twinId</dt>
          <dd>
            <code>{selection.twinId}</code>
          </dd>
        </div>
        <div>
          <dt>name</dt>
          <dd>{selection.object.name || '—'}</dd>
        </div>
        <div>
          <dt>category</dt>
          <dd>{typeof extras.category === 'string' ? extras.category : '—'}</dd>
        </div>
        <div>
          <dt>zoneId</dt>
          <dd>{typeof extras.zoneId === 'string' ? extras.zoneId : '—'}</dd>
        </div>
      </dl>
      {selection.twinId === P1_TEST_TWIN_ID ? (
        <p className="spike-detail-ok">P1 target matched ({P1_TEST_TWIN_ID})</p>
      ) : null}
    </aside>
  )
}

/**
 * Unique persistent R3F Canvas for GATE-P1 compatibility spike.
 * Loads meshopt GLB with offline Meshopt + KTX2 decoder paths; click twinId select.
 */
export function CampusCanvas() {
  const [loadKey, setLoadKey] = useState(0)
  const [loadState, setLoadState] = useState<LoadState>({ status: 'idle', progress: 0 })
  const [selection, setSelection] = useState<SelectionState>(null)
  const [sceneRoot, setSceneRoot] = useState<Object3D | null>(null)
  const [frame, setFrame] = useState<FrameState>(DEFAULT_FRAME)

  const selectedTwinId = selection?.twinId ?? null

  const handleSelect = useCallback((twinId: string | null, object: Object3D | null) => {
    if (!twinId || !object) {
      setSelection(null)
      return
    }
    let owner: Object3D = object
    while (owner.parent && owner.userData?.twinId !== twinId) {
      owner = owner.parent
    }
    setSelection({ twinId, object: owner.userData?.twinId === twinId ? owner : object })
  }, [])

  const clearSelection = useCallback(() => {
    setSelection(null)
  }, [])

  const handleSceneReady = useCallback((root: Object3D | null, nextFrame: FrameState | null) => {
    setSceneRoot(root)
    if (nextFrame) setFrame(nextFrame)
  }, [])

  const retry = useCallback(() => {
    setSelection(null)
    setSceneRoot(null)
    setFrame(DEFAULT_FRAME)
    setLoadState({ status: 'loading', progress: 0 })
    setLoadKey((k) => k + 1)
  }, [])

  const modelUrl = useMemo(() => P1_SPIKE_MODEL_URL, [])

  return (
    <div className="campus-canvas-root" data-testid="campus-canvas-root">
      <Canvas
        className="campus-canvas"
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
        onPointerMissed={clearSelection}
        data-testid="campus-canvas"
      >
        <Suspense fallback={null}>
          <SceneContent
            url={modelUrl}
            loadKey={loadKey}
            onLoadState={setLoadState}
            onSceneReady={handleSceneReady}
            selectedTwinId={selectedTwinId}
            onSelectTwinId={handleSelect}
            onClearSelection={clearSelection}
            frame={frame}
          />
        </Suspense>
      </Canvas>
      <LoadingOverlay state={loadState} onRetry={retry} />
      <DetailPanel selection={selection} onClear={clearSelection} />
      <div className="spike-hud" aria-hidden={loadState.status !== 'ready'}>
        <span>
          {loadState.status === 'ready'
            ? sceneRoot
              ? `Loaded · click building (${P1_TEST_TWIN_ID})`
              : 'Ready'
            : '…'}
        </span>
      </div>
    </div>
  )
}

export default CampusCanvas
