/**
 * Formal P2 authoring-source regression.
 *
 * The generator must be deterministic and must reproduce the approved live
 * fixtures byte-for-byte. Generation happens only in isolated system-temp
 * directories; the checked-in public/data directory is never mutated here.
 */
/// <reference types="node" />
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const webRoot = process.cwd()
const liveDataDir = join(webRoot, 'public/data')
const generatorPath = join(webRoot, 'scripts/generate-p2-content.mjs')
const tempPrefix = 'horizon-p2-generator-'
const tempRoots: string[] = []
const generatedFiles = ['devices.json', 'vehicles.json', 'alarms.json', 'energy.json']

function makeIsolatedDataDir(): string {
  const root = mkdtempSync(join(tmpdir(), tempPrefix))
  tempRoots.push(root)
  const dataDir = join(root, 'data')
  mkdirSync(dataDir)
  for (const input of ['buildings.json', 'routes.json']) {
    copyFileSync(join(liveDataDir, input), join(dataDir, input))
  }
  return dataDir
}

function runGenerator(dataDir: string): void {
  execFileSync(process.execPath, [generatorPath, '--data-dir', dataDir], {
    cwd: webRoot,
    encoding: 'utf8',
  })
}

function removeVerifiedTempRoot(root: string): void {
  const resolvedTmp = resolve(realpathSync(tmpdir()))
  const resolvedRoot = resolve(realpathSync(root))
  const isDirectChild = resolve(resolvedRoot, '..') === resolvedTmp
  if (!isDirectChild || !basename(resolvedRoot).startsWith(tempPrefix)) {
    throw new Error(`Refusing to remove unverified generator temp root: ${resolvedRoot}`)
  }
  rmSync(resolvedRoot, { recursive: true, force: true })
}

let generatedA = ''
let generatedB = ''

beforeAll(() => {
  generatedA = makeIsolatedDataDir()
  generatedB = makeIsolatedDataDir()
  runGenerator(generatedA)
  runGenerator(generatedB)
})

afterAll(() => {
  for (const root of tempRoots) removeVerifiedTempRoot(root)
})

describe('GATE-P2 formal fixture generator contract', () => {
  it.each(generatedFiles)('%s is deterministic across isolated runs', (name) => {
    expect(readFileSync(join(generatedA, name))).toEqual(readFileSync(join(generatedB, name)))
  })

  it.each(generatedFiles)('%s reproduces the approved live fixture byte-for-byte', (name) => {
    expect(readFileSync(join(generatedA, name))).toEqual(readFileSync(join(liveDataDir, name)))
  })
})
