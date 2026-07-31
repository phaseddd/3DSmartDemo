/**
 * Shim: run the SSOT validator (TypeScript + product Zod) via vite-node.
 * Prefer: npx vite-node scripts/validate-p2-fixtures.mts
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const webRoot = join(dir, '..')
const mts = join(dir, 'validate-p2-fixtures.mts')

const r = spawnSync(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['vite-node', mts],
  {
    cwd: webRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: process.env,
  },
)

process.exit(r.status === null ? 1 : r.status)
