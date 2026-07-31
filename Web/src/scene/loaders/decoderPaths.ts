/**
 * Local offline decoder paths under Web/public/decoders.
 * Must never default to CDN (jsdelivr / unpkg / threejs.org).
 */

/** Public base for all decoders (Vite serves from /public). */
export const DECODER_BASE = '/decoders/'

/**
 * Meshopt decoder module copy (also imported from three package for bundling).
 * Hosted at public for static offline parity and audit.
 */
export const MESHOPT_DECODER_URL = `${DECODER_BASE}meshopt_decoder.module.js`

/**
 * KTX2/Basis transcoder directory — trailing slash required by KTX2Loader.
 * Loads basis_transcoder.js + basis_transcoder.wasm from this path only.
 */
export const KTX2_TRANSCODER_PATH = `${DECODER_BASE}basis/`

/**
 * P1 spike model URL — MUST match Web/tools/optimize-models.mjs publish target:
 *   public/models/p1/test_building.glb
 * Do not rename without updating both sides.
 */
export const P1_SPIKE_MODEL_URL = '/models/p1/test_building.glb'

/** twinId under GATE-P1 test. */
export const P1_TEST_TWIN_ID = 'TEST-BLD-01'
