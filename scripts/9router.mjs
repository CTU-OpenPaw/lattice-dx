/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const lockPath = 'infra/config/9router/image.lock.json';
const keys = ['DX_9ROUTER_JWT_SECRET', 'DX_9ROUTER_INITIAL_PASSWORD',
  'DX_9ROUTER_API_KEY_SECRET', 'DX_9ROUTER_MACHINE_ID_SALT'];
const pinned = /^decolua\/9router@sha256:[a-f0-9]{64}$/;
const selectable = /^decolua\/9router(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}|@sha256:[a-f0-9]{64})$/;
const fail = code => { throw new Error(code); };
async function exists(path) { try { await access(path); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } }

export function validateImage(image, immutable = true) {
  if (typeof image !== 'string' || !(immutable ? pinned : selectable).test(image)) fail('INVALID_ROUTER_IMAGE');
  return image;
}

export function dockerRun(args, { cwd = root, env = process.env } = {}) {
  return new Promise((accept, reject) => {
    const child = spawn('docker', ['--context', 'desktop-linux', ...args], {
      cwd, env, shell: false, windowsHide: true, timeout: 600000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks = []; let size = 0;
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > 4 * 1024 * 1024) { child.kill(); reject(new Error('DOCKER_OUTPUT_LIMIT')); }
      else chunks.push(chunk);
    });
    child.stderr.on('data', () => {});
    child.on('error', () => reject(new Error('DOCKER_UNAVAILABLE')));
    child.on('close', (code, signal) => code === 0 && !signal
      ? accept(Buffer.concat(chunks).toString('utf8')) : reject(new Error('DOCKER_COMMAND_FAILED')));
  });
}

export async function initializeRouter({ directory = root, image, dataDirectory, run = dockerRun } = {}) {
  const envPath = join(directory, '.env.9router');
  if (await exists(envPath)) fail('ROUTER_ENV_EXISTS_NO_OVERWRITE');
  const file = join(directory, lockPath);
  const lock = JSON.parse(await readFile(file, 'utf8'));
  if (lock.schemaVersion !== 1) fail('INVALID_IMAGE_LOCK');
  const data = resolve(directory, dataDirectory ?? 'output/9router/data').replaceAll('\\', '/');
  if (/[\r\n\u0000$"`]/.test(data)) fail('INVALID_ROUTER_DATA_PATH');
  if (await exists(data) && (await readdir(data)).length) fail('ROUTER_DATA_EXISTS_RESTORE_ORIGINAL_ENV');
  if (lock.image && image) fail('IMAGE_ALREADY_LOCKED');
  if (!lock.image) {
    validateImage(image, false);
    console.log('Pulling the selected upstream image and resolving its digest...');
    await run(['pull', image], { cwd: directory });
    const inspected = JSON.parse(await run(['image', 'inspect', image], { cwd: directory }));
    const digests = inspected[0]?.RepoDigests ?? [];
    const digest = image.includes('@sha256:') ? image : digests.find(value => pinned.test(value));
    if (!digest || !digests.includes(digest)) fail('IMAGE_DIGEST_NOT_VERIFIED');
    validateImage(digest);
    lock.image = digest;
    lock.applicationVersion = inspected[0]?.Config?.Labels?.['org.opencontainers.image.version'] ?? null;
    delete lock.note;
    await writeFile(file, JSON.stringify(lock, null, 2) + '\n');
  }
  validateImage(lock.image);
  await mkdir(data, { recursive: true });
  const values = { DX_9ROUTER_IMAGE: lock.image, DX_9ROUTER_DATA_DIR: data,
    ...Object.fromEntries(keys.map(key => [key, randomBytes(32).toString('hex')])) };
  await writeFile(envPath, Object.entries(values).map(([key, value]) => `${key}="${value}"`).join('\n') + '\n',
    { flag: 'wx', mode: 0o600 });
  return { result: 'INITIALIZED', image: lock.image, applicationVersion: lock.applicationVersion,
    dataDirectory: data, credentialsFile: '.env.9router', providerConfigured: false };
}

export async function runtimeConfig(directory = root) {
  const lock = JSON.parse(await readFile(join(directory, lockPath), 'utf8'));
  if (lock.schemaVersion !== 1) fail('INVALID_IMAGE_LOCK');
  validateImage(lock.image);
  const config = parseEnv(await readFile(join(directory, '.env.9router'), 'utf8'));
  if (config.DX_9ROUTER_IMAGE !== lock.image) fail('ENV_IMAGE_DIFFERS_FROM_LOCK');
  if (keys.some(key => !/^[a-f0-9]{64}$/.test(config[key] ?? ''))) fail('INVALID_ROUTER_SECRETS');
  if (!config.DX_9ROUTER_DATA_DIR || !/^(?:[A-Za-z]:\/|\/)/.test(config.DX_9ROUTER_DATA_DIR) ||
      /[\r\n\u0000$"`]/.test(config.DX_9ROUTER_DATA_DIR)) fail('INVALID_ROUTER_DATA_PATH');
  // Explicit file values override inherited variables; no accidental image/secret override.
  return { ...process.env, ...config };
}

async function boundedJson(response) {
  if (!response.ok) { await response.body?.cancel(); fail('ROUTER_HTTP_' + response.status); }
  if (!response.body) fail('ROUTER_INVALID_RESPONSE');
  const reader = response.body.getReader(); const chunks = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > 1024 * 1024) { await reader.cancel(); fail('ROUTER_RESPONSE_LIMIT'); }
      chunks.push(value);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { fail('ROUTER_INVALID_RESPONSE'); }
  } finally { reader.releaseLock(); }
}

export async function checkRouter({ apiKey, fetchImpl = fetch } = {}) {
  if (typeof apiKey !== 'string' || !apiKey || /[\s\u0000-\u001f\u007f]/.test(apiKey) ||
      apiKey.length > 8192 || /REPLACE|PLACEHOLDER/.test(apiKey)) fail('SET_REAL_ROUTER_ENDPOINT_KEY');
  const get = async path => {
    try { return await boundedJson(await fetchImpl('http://127.0.0.1:20128' + path, {
      redirect: 'error', signal: AbortSignal.timeout(20000),
      ...(path === '/v1/models' ? { headers: { Authorization: 'Bearer ' + apiKey } } : {}),
    })); } catch (error) {
      if (/^ROUTER_(HTTP_\d+|INVALID_RESPONSE|RESPONSE_LIMIT)$/.test(error.message)) throw error;
      fail('ROUTER_TRANSPORT_FAILED');
    }
  };
  if ((await get('/api/health')).ok !== true) fail('ROUTER_NOT_READY');
  const models = await get('/v1/models');
  if (!Array.isArray(models.data) || !models.data.some(model => model?.id === 'combo')) fail('COMBO_NOT_LISTED');
  return { result: 'PASS', routerHealth: true, comboListed: true, liveCompletionTested: false };
}

export async function main(args = process.argv.slice(2)) {
  if (Number(process.versions.node.split('.')[0]) !== 24) fail('USE_NODE_24');
  const [action, ...options] = args;
  if (action === 'init') {
    const parsed = {};
    for (const option of options) {
      const match = /^--(image|data-dir)=(.+)$/.exec(option);
      if (!match || parsed[match[1]] !== undefined) fail('INVALID_INIT_OPTIONS');
      parsed[match[1]] = match[2];
    }
    console.log(JSON.stringify(await initializeRouter({ image: parsed.image, dataDirectory: parsed['data-dir'] }), null, 2));
  } else if (['up', 'stop', 'status'].includes(action) && options.length === 0) {
    const env = await runtimeConfig();
    const operations = { up: ['up', '-d', '--wait', '--wait-timeout', '180', 'model-router'],
      stop: ['stop', 'model-router'], status: ['ps', '-a'] };
    console.log(await dockerRun(['compose', '--env-file', join(root, '.env.9router'),
      '-p', 'lattice-dx-ai', '-f', join(root, 'infra/compose/9router.yml'), ...operations[action]], { env }));
    if (action === 'up') console.log('Dashboard: http://localhost:20128/dashboard');
  } else if (action === 'check' && options.length === 0) {
    let values = {};
    if (await exists(join(root, '.env.agent'))) values = parseEnv(await readFile(join(root, '.env.agent'), 'utf8'));
    console.log(JSON.stringify(await checkRouter({ apiKey: process.env.AGENT_API_KEY ?? values.AGENT_API_KEY })));
  } else fail('USE_init_up_stop_status_OR_check');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    // Only controlled operational codes; never print raw Docker/provider output or credentials.
    const code = /^[A-Z][A-Z0-9_]+$/.test(error.message) ? error.message : 'ROUTER_SETUP_FAILED';
    console.error(JSON.stringify({ result: 'FAIL', code })); process.exitCode = 1;
  });
}
