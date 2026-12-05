/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { initializeRouter, validateImage, runtimeConfig, checkRouter } from '../9router.mjs';

const digest = 'decolua/9router@sha256:' + 'a'.repeat(64);
async function fixture(t, image = null) {
  const directory = await mkdtemp(join(tmpdir(), 'lattice-router-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'infra/config/9router'), { recursive: true });
  await writeFile(join(directory, 'infra/config/9router/image.lock.json'), JSON.stringify({ schemaVersion: 1, image }));
  return directory;
}
test('runtime rejects floating tags, other repositories and shell-like image input', () => {
  for (const image of ['decolua/9router:latest', 'evil/9router@sha256:' + 'a'.repeat(64),
    'decolua/9router:latest;echo secret', '-v', null]) assert.throws(() => validateImage(image));
  assert.equal(validateImage(digest), digest);
});
test('first init resolves the pulled image digest, saves no credential in lock and refuses a repeat', async t => {
  const directory = await fixture(t); const calls = [];
  const run = async args => {
    calls.push(args);
    return args[0] === 'pull' ? '' : JSON.stringify([{ RepoDigests: [digest], Config: { Labels: { 'org.opencontainers.image.version': 'fixture' } } }]);
  };
  const result = await initializeRouter({ directory, image: 'decolua/9router:latest', run });
  assert.deepEqual(calls, [['pull', 'decolua/9router:latest'], ['image', 'inspect', 'decolua/9router:latest']]);
  const lock = JSON.parse(await readFile(join(directory, 'infra/config/9router/image.lock.json'), 'utf8'));
  const before = await readFile(join(directory, '.env.9router'), 'utf8');
  const values = parseEnv(before);
  assert.equal(lock.image, digest);
  assert.equal(values.DX_9ROUTER_IMAGE, digest);
  for (const key of ['JWT_SECRET', 'INITIAL_PASSWORD', 'API_KEY_SECRET', 'MACHINE_ID_SALT']) {
    assert.match(values['DX_9ROUTER_' + key], /^[a-f0-9]{64}$/);
    assert.ok(!JSON.stringify(lock).includes(values['DX_9ROUTER_' + key]));
    assert.ok(!JSON.stringify(result).includes(values['DX_9ROUTER_' + key]));
  }
  await assert.rejects(initializeRouter({ directory, run }), /NO_OVERWRITE/);
  assert.equal(await readFile(join(directory, '.env.9router'), 'utf8'), before);
});
test('new clone uses committed digest without resolving latest; environment mismatch is rejected', async t => {
  const directory = await fixture(t, digest);
  await initializeRouter({ directory, run: () => assert.fail('No bootstrap pull needed') });
  assert.equal((await runtimeConfig(directory)).DX_9ROUTER_IMAGE, digest);
  const envPath = join(directory, '.env.9router');
  await writeFile(envPath, (await readFile(envPath, 'utf8')).replace(digest, 'decolua/9router:latest'));
  await assert.rejects(runtimeConfig(directory), /ENV_IMAGE_DIFFERS_FROM_LOCK/);
});
test('existing router data cannot be silently paired with regenerated credentials', async t => {
  const directory = await fixture(t, digest);
  const data = join(directory, 'output/9router/data'); await mkdir(data, { recursive: true });
  await writeFile(join(data, 'keep.sqlite'), 'fixture');
  await assert.rejects(initializeRouter({ directory }), /ROUTER_DATA_EXISTS/);
  assert.equal(await readFile(join(data, 'keep.sqlite'), 'utf8'), 'fixture');
});
test('unverified digest cannot be written as a lock', async t => {
  const directory = await fixture(t);
  await assert.rejects(initializeRouter({ directory, image: 'decolua/9router:latest',
    run: async args => args[0] === 'pull' ? '' : '[{"RepoDigests":[]}]' }), /IMAGE_DIGEST_NOT_VERIFIED/);
});
test('health + combo readiness uses fixed endpoints, no redirects and no chat call', async () => {
  const paths = [];
  const result = await checkRouter({ apiKey: 'fixture-endpoint-key', fetchImpl: async (url, options) => {
    paths.push(url); assert.equal(options.redirect, 'error');
    if (url.endsWith('/api/health')) { assert.equal(options.headers, undefined); return Response.json({ ok: true }); }
    assert.equal(options.headers.Authorization, 'Bearer fixture-endpoint-key');
    return Response.json({ data: [{ id: 'combo' }] });
  } });
  assert.equal(result.liveCompletionTested, false);
  assert.deepEqual(paths, ['http://127.0.0.1:20128/api/health', 'http://127.0.0.1:20128/v1/models']);
});
test('missing combo and invalid endpoint keys fail before any paid model call', async () => {
  await assert.rejects(checkRouter({ apiKey: 'REPLACE_WITH_KEY', fetchImpl: () => assert.fail() }), /SET_REAL_ROUTER_ENDPOINT_KEY/);
  await assert.rejects(checkRouter({ apiKey: 'fixture', fetchImpl: async url => Response.json(
    url.endsWith('/api/health') ? { ok: true } : { data: [{ id: 'other' }] }) }), /COMBO_NOT_LISTED/);
});
test('HTTP, malformed JSON, oversized and transport errors hide raw response content', async () => {
  const secret = 'DO_NOT_SURFACE_PROVIDER_SECRET';
  for (const [response, code] of [
    [() => new Response(secret, { status: 401 }), 'ROUTER_HTTP_401'],
    [() => new Response(secret), 'ROUTER_INVALID_RESPONSE'],
    [() => new Response('x'.repeat(1024 * 1024 + 1)), 'ROUTER_RESPONSE_LIMIT'],
    [() => { throw new Error(secret); }, 'ROUTER_TRANSPORT_FAILED'],
  ]) {
    await assert.rejects(checkRouter({ apiKey: 'fixture', fetchImpl: async () => response() }),
      error => error.message === code && !error.message.includes(secret));
  }
});
