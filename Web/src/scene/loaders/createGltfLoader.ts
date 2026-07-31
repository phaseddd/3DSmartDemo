import type { WebGLRenderer } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { KTX2_TRANSCODER_PATH } from './decoderPaths'

export type GltfLoaderBundle = {
  loader: GLTFLoader
  ktx2Loader: KTX2Loader
  dispose: () => void
}

/**
 * Build a GLTFLoader wired to offline Meshopt + KTX2/Basis decoders.
 * - MeshoptDecoder: bundled from three.js libs (WASM embedded; no CDN).
 * - KTX2Loader: transcoder JS/WASM served from /decoders/basis/ only.
 */
export function createGltfLoader(renderer: WebGLRenderer): GltfLoaderBundle {
  const ktx2Loader = new KTX2Loader()
  // Explicit local path — never rely on three.js example CDN defaults.
  ktx2Loader.setTranscoderPath(KTX2_TRANSCODER_PATH)
  ktx2Loader.detectSupport(renderer)

  const loader = new GLTFLoader()
  loader.setKTX2Loader(ktx2Loader)
  loader.setMeshoptDecoder(MeshoptDecoder)

  return {
    loader,
    ktx2Loader,
    dispose: () => {
      ktx2Loader.dispose()
    },
  }
}

/** Wait until Meshopt WASM is ready before decoding meshopt GLBs. */
export async function ensureMeshoptReady(): Promise<void> {
  const ready = (MeshoptDecoder as { ready?: Promise<unknown> }).ready
  if (ready) {
    await ready
  }
}
