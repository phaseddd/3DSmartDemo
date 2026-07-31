/**
 * Horizon Park — glTF interactive-partition optimizer (GATE-P1 / P5 baseline).
 *
 * Config (interactive partitions — preserve hierarchy, names, extras):
 *   --compress meshopt
 *   --texture-compress ktx2   (requires Khronos KTX-Software **`ktx`** on PATH)
 *   --flatten false --join false --palette false --instance true
 * No implicit texture resize is applied; asset-specific resizing requires an
 * explicit, measured work package and visual review.
 *
 * Readiness: glTF-Transform's KTX2 path invokes the `ktx` CLI (not legacy `toktx`).
 * Check `ktx --version` only — do not treat toktx alone as sufficient.
 *
 * Default: FAIL if ktx is missing or ktx2 optimize fails (no silent meshopt-only).
 * Escape hatch for offline debugging only: --meshopt-only
 *
 * Usage (from Web/):
 *   node tools/optimize-models.mjs
 *   node tools/optimize-models.mjs --publish
 *
 * Publish path is FIXED to match the frontend URL:
 *   Web/public/models/p1/test_building.glb  ↔  /models/p1/test_building.glb
 *
 * Requires: @gltf-transform/cli@4.4.2 (devDependency).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');
const workspaceRoot = path.resolve(webRoot, '..');
const runStore = process.env.THREEDSMART_RUN_ROOT
  ? path.resolve(process.env.THREEDSMART_RUN_ROOT)
  : path.resolve(
      workspaceRoot,
      '..',
      `${path.basename(workspaceRoot)}.local`,
      'runs',
    );

const DEFAULT_INPUT = path.join(
  runStore,
  'p1-compatibility',
  'exports',
  'raw',
  'p1_test_building.glb',
);
const DEFAULT_OUTPUT = path.join(
  runStore,
  'p1-compatibility',
  'exports',
  'optimized',
  'p1_test_building.glb',
);

/** Single canonical publish path — must match P1_SPIKE_MODEL_URL. */
export const P1_PUBLISH_REL = 'public/models/p1/test_building.glb';
const DEFAULT_PUBLISH = path.join(webRoot, 'public', 'models', 'p1', 'test_building.glb');
export const P1_MODEL_URL = '/models/p1/test_building.glb';

/** Interactive partition flags — MUST keep twinId / node names / extras. */
const INTERACTIVE_FLAGS = [
  '--compress',
  'meshopt',
  '--flatten',
  'false',
  '--join',
  'false',
  '--palette',
  'false',
  '--instance',
  'true',
];

function parseArgs(argv) {
  const out = {
    input: DEFAULT_INPUT,
    output: DEFAULT_OUTPUT,
    meshoptOnly: false,
    publish: false,
    skipValidate: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input' && argv[i + 1]) out.input = path.resolve(argv[++i]);
    else if (a === '--output' && argv[i + 1]) out.output = path.resolve(argv[++i]);
    else if (a === '--meshopt-only') out.meshoptOnly = true;
    else if (a === '--publish') out.publish = true;
    else if (a === '--skip-validate') out.skipValidate = true;
    else if (a === '--help' || a === '-h') {
      console.log(`Usage: node tools/optimize-models.mjs [options]
  --input <glb>       raw GLB path
  --output <glb>      optimized GLB path
  --meshopt-only      EXPLICIT escape hatch: skip KTX2 (fails Gate KTX2 criteria)
  --publish            copy optimized GLB to ${P1_PUBLISH_REL} (${P1_MODEL_URL})
  --skip-validate      skip validate/inspect after optimize`);
      process.exit(0);
    }
  }
  return out;
}

function runGltfTransform(args) {
  const localCli = path.join(
    webRoot,
    'node_modules',
    '@gltf-transform',
    'cli',
    'bin',
    'cli.js',
  );
  let cmd;
  let full;
  if (fs.existsSync(localCli)) {
    cmd = process.execPath;
    full = [localCli, ...args];
  } else {
    cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    full = ['--yes', '@gltf-transform/cli@4.4.2', ...args];
  }
  console.log(`[optimize-models] ${cmd} ${full.join(' ')}`);
  const r = spawnSync(cmd, full, {
    cwd: webRoot,
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (r.error) {
    console.error(`[optimize-models] spawn error: ${r.error.message}`);
    return { code: 1, stdout: '', stderr: String(r.error) };
  }
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  return { code: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '' };
}

function ensureParentDir(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

/**
 * Readiness for KTX2 texture compress: **must** be the `ktx` CLI (v4.3+).
 * Do NOT accept toktx alone — glTF-Transform shells out to `ktx`.
 */
function requireKtxCli() {
  const which = process.platform === 'win32' ? 'where.exe' : 'which';
  const locate = spawnSync(which, ['ktx'], {
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  if ((locate.status ?? 1) !== 0 || !(locate.stdout || '').trim()) {
    return { ok: false, version: '', error: 'ktx not found on PATH' };
  }
  const ver = spawnSync('ktx', ['--version'], {
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
  });
  const text = `${ver.stdout || ''}${ver.stderr || ''}`.trim();
  if ((ver.status ?? 1) !== 0) {
    return { ok: false, version: text, error: `ktx --version failed exit=${ver.status}` };
  }
  return { ok: true, version: text, path: (locate.stdout || '').trim().split(/\r?\n/)[0] };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (!fs.existsSync(opts.input)) {
    console.error(`[optimize-models] input missing: ${opts.input}`);
    process.exit(1);
  }

  ensureParentDir(opts.output);

  let usedKtx2 = false;
  let exitCode = 1;
  let ktxInfo = null;

  if (opts.meshoptOnly) {
    console.warn(
      '[optimize-models] WARN: --meshopt-only set; KTX2 will NOT run (Gate ktx2_verified=false)',
    );
    const r = runGltfTransform([
      'optimize',
      opts.input,
      opts.output,
      ...INTERACTIVE_FLAGS,
      '--texture-compress',
      'false',
    ]);
    exitCode = r.code;
  } else {
    ktxInfo = requireKtxCli();
    if (!ktxInfo.ok) {
      console.error(
        `[optimize-models] FATAL: ${ktxInfo.error}. Install KTX-Software 4.3+ and ensure \`ktx\` is on PATH. ` +
          'Do not use toktx alone. Refusing silent meshopt-only fallback.',
      );
      process.exit(1);
    }
    console.log(`[optimize-models] ktx ready: ${ktxInfo.version} @ ${ktxInfo.path}`);
    const r = runGltfTransform([
      'optimize',
      opts.input,
      opts.output,
      ...INTERACTIVE_FLAGS,
      '--texture-compress',
      'ktx2',
    ]);
    exitCode = r.code;
    if (exitCode !== 0) {
      console.error(
        `[optimize-models] FATAL: ktx2 optimize failed exit=${exitCode}. No meshopt-only fallback.`,
      );
      process.exit(exitCode);
    }
    usedKtx2 = true;
  }

  if (exitCode !== 0) {
    console.error(`[optimize-models] optimize failed exit=${exitCode}`);
    process.exit(exitCode);
  }

  if (!opts.skipValidate) {
    const v = runGltfTransform(['validate', opts.output]);
    if (v.code !== 0) {
      console.error(`[optimize-models] validate failed exit=${v.code}`);
      process.exit(v.code);
    }
    runGltfTransform(['inspect', opts.output]);
  }

  let published = null;
  if (opts.publish) {
    ensureParentDir(DEFAULT_PUBLISH);
    fs.copyFileSync(opts.output, DEFAULT_PUBLISH);
    published = {
      path: path.relative(workspaceRoot, DEFAULT_PUBLISH).replace(/\\/g, '/'),
      url: P1_MODEL_URL,
      bytes: fs.statSync(DEFAULT_PUBLISH).size,
    };
    console.log(`[optimize-models] published → ${DEFAULT_PUBLISH} (url ${P1_MODEL_URL})`);
  }

  const st = fs.statSync(opts.output);
  console.log(
    JSON.stringify(
      {
        ok: true,
        input: path.relative(workspaceRoot, opts.input).replace(/\\/g, '/'),
        output: path.relative(workspaceRoot, opts.output).replace(/\\/g, '/'),
        bytes: st.size,
        textureCompress: usedKtx2 ? 'ktx2' : 'none (meshopt-only explicit)',
        compress: 'meshopt',
        flatten: false,
        join: false,
        palette: false,
        instance: true,
        ktx: ktxInfo,
        publish: published,
        modelUrl: P1_MODEL_URL,
      },
      null,
      2,
    ),
  );
}

main();
