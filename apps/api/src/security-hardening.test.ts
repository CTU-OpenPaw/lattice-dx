/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { createApi, createRateLimiter } from './app.js';
import { EntityError, parseSchema } from './entities/policy.js';
import { createFilesystemStore } from './files/filesystem-store.js';
import { validateSteps } from './workflows/block-policy.js';
import { WorkflowError } from './workflows/policy.js';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((fn) => fn()));
  delete process.env.API_RATE_LIMIT_MAX;
});

describe('prototype pollution / remote property injection guards', () => {
  test('parseSchema blocks __proto__, constructor, and prototype without polluting Object.prototype', () => {
    for (const badKey of ['__proto__', 'constructor', 'prototype']) {
      const payload = JSON.parse(
        `{"id":"safe-schema","title":"Safe","fields":{"${badKey}":{"type":"text"}}}`,
      );
      expect(() => parseSchema(payload)).toThrow(EntityError);

      const relPayload = JSON.parse(
        `{"id":"safe-schema","title":"Safe","fields":{"ok":{"type":"text"}},"relations":{"${badKey}":{"targetSchemaId":"safe-schema"}}}`,
      );
      expect(() => parseSchema(relPayload)).toThrow(EntityError);
    }
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
  });

  test('validateSteps blocks __proto__, constructor, and prototype across step ids, projections, and evaluations', () => {
    const empty = new Set<string>();
    for (const badKey of ['__proto__', 'constructor', 'prototype']) {
      const projectStep = JSON.parse(
        `[{"id":"${badKey}","action":"entities.project","input":{"id":{"source":"literal","value":"1"},"fields":["title"]}}]`,
      );
      expect(() => validateSteps(projectStep, empty, empty)).toThrow(WorkflowError);

      const evalStep = JSON.parse(
        `[{"id":"${badKey}","action":"data.evaluate","input":{"values":{"ok":{"op":"literal","value":{"type":"integer","value":1}}}}}]`,
      );
      expect(() => validateSteps(evalStep, empty, empty)).toThrow(WorkflowError);

      const evalFieldStep = JSON.parse(
        `[{"id":"eval1","action":"data.evaluate","input":{"values":{"${badKey}":{"op":"literal","value":{"type":"integer","value":1}}}}}]`,
      );
      expect(() => validateSteps(evalFieldStep, empty, empty)).toThrow(WorkflowError);
    }
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
  });
});

describe('filesystem-store open-first race hardening', () => {
  test('readVerified opens before stat/realpath and rejects directories and symlinks cleanly', async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'dx-fs-hardening-')));
    cleanups.push(() => rm(root, { recursive: true, force: true }));
    const openRoot = process.platform === 'win32'
      ? async (r: string) => ({
          stat: async () => (await import('node:fs/promises')).lstat(r),
          sync: async () => {},
          close: async () => {},
        })
      : undefined;

    const store = await createFilesystemStore(root, openRoot ? { openRoot } : undefined);
    const written = await store.writeVerified(Buffer.from('hardened-content'));
    expect((await store.readVerified({ provider: 'filesystem', ...written })).toString('utf8')).toBe('hardened-content');

    // Replace stored object with a symlink to another file and verify open-first readVerified rejects
    const targetFile = join(root, 'outside-target');
    await writeFile(targetFile, 'hardened-content');
    const objPath = join(root, written.objectKey);
    await rm(objPath);
    let linked = false;
    try {
      await symlink(targetFile, objPath, 'file');
      linked = true;
    } catch (err) {
      if (process.platform === 'win32' && (err as NodeJS.ErrnoException)?.code === 'EPERM') {
        // Windows unprivileged environments may disallow file symlinks
      } else {
        throw err;
      }
    }
    if (linked) {
      await expect(store.readVerified({ provider: 'filesystem', ...written })).rejects.toThrow();
    }
  });
});

describe('API sliding-window per-IP rate limiter', () => {
  test('enforces API_RATE_LIMIT_MAX with X-RateLimit-* headers and returns 429 on excess', async () => {
    process.env.API_RATE_LIMIT_MAX = '3';
    const app = createApi({ workerUrl: 'http://127.0.0.1:1' });
    cleanups.push(() => app.close());

    for (let i = 0; i < 3; i++) {
      const res = await app.inject({ method: 'GET', url: '/health', remoteAddress: '203.0.113.10' });
      expect(res.statusCode).toBe(200);
      expect(res.headers['x-ratelimit-limit']).toBe('3');
      expect(res.headers['x-ratelimit-remaining']).toBe(String(2 - i));
      expect(Number(res.headers['x-ratelimit-reset'])).toBeGreaterThan(0);
    }

    const blocked = await app.inject({ method: 'GET', url: '/health', remoteAddress: '203.0.113.10' });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['x-ratelimit-limit']).toBe('3');
    expect(blocked.headers['x-ratelimit-remaining']).toBe('0');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    // Separate IP remains unaffected
    const otherIp = await app.inject({ method: 'GET', url: '/health', remoteAddress: '203.0.113.11' });
    expect(otherIp.statusCode).toBe(200);
    expect(otherIp.headers['x-ratelimit-remaining']).toBe('2');
  });

  test('sliding window decays previous window weight and caps tracked IPs at 10,000', () => {
    const limiter = createRateLimiter(4, 60_000);
    const t0 = 60_000 * 100; // aligned window start

    for (let i = 0; i < 4; i++) {
      expect(limiter.check('198.51.100.1', t0 + 1000).allowed).toBe(true);
    }
    expect(limiter.check('198.51.100.1', t0 + 2000).allowed).toBe(false);

    // Halfway through the next window (weight 0.5 * 4 = 2), 2 more requests are allowed
    const halfwayNext = t0 + 60_000 + 30_000;
    expect(limiter.check('198.51.100.1', halfwayNext).allowed).toBe(true);
    expect(limiter.check('198.51.100.1', halfwayNext).allowed).toBe(true);
    expect(limiter.check('198.51.100.1', halfwayNext).allowed).toBe(false);

    // Cap at 10,000 keys under high-cardinality IP flood
    for (let i = 0; i < 10_200; i++) {
      limiter.check(`10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`, halfwayNext);
    }
    expect(limiter.size).toBeLessThanOrEqual(10_000);
  });

  test('R2 #106/#107: parseSchema and validateSteps construct safe plain objects for valid inputs without prototype pollution', () => {
    const schema = parseSchema({
      id: 'cold-shipment',
      title: 'Cold Shipment',
      fields: { code: { type: 'text', required: true }, temp: { type: 'integer' } },
      relations: { depot: { targetSchemaId: 'depot-master' } },
    });
    expect(Object.hasOwn(schema.fields, 'code')).toBe(true);
    expect(Object.hasOwn(schema.relations, 'depot')).toBe(true);
    expect(Object.getPrototypeOf(schema.fields)).toBe(Object.prototype);

    const allowedEntities = new Set(['cold-shipment']);
    const allowedWorkflows = new Set<string>();
    expect(() =>
      validateSteps(
        [
          {
            id: 'proj1',
            action: 'entities.project',
            input: { id: { source: 'literal', value: '1' }, fields: ['code', 'temp'] },
          },
          {
            id: 'eval1',
            action: 'data.evaluate',
            input: { values: { ok: { op: 'literal', value: { type: 'boolean', value: true } } } },
          },
        ],
        allowedEntities,
        allowedWorkflows,
      ),
    ).not.toThrow();
  });

  test('R2 rate limiting enforces single-count limit across child routes, preserves security headers on 429, and keeps exact 1000-req default ceiling', async () => {
    // 1. Verify @fastify/rate-limit enforces without double-counting across child/registered routes
    process.env.API_RATE_LIMIT_MAX = '3';
    const limitedApp = createApi({ workerUrl: 'http://127.0.0.1:1' });
    cleanups.push(() => limitedApp.close());

    const routes = ['/health', '/v1/records', '/v1/operations/metrics'];
    for (let i = 0; i < routes.length; i++) {
      const res = await limitedApp.inject({ method: 'GET', url: routes[i], remoteAddress: '203.0.113.55' });
      expect(res.statusCode).not.toBe(429);
      expect(res.headers['x-ratelimit-limit']).toBe('3');
      expect(res.headers['x-ratelimit-remaining']).toBe(String(2 - i));
    }
    const over = await limitedApp.inject({ method: 'GET', url: '/v1/workflows/definitions', remoteAddress: '203.0.113.55' });
    expect(over.statusCode).toBe(429);
    expect(over.headers['x-ratelimit-remaining']).toBe('0');
    expect(Number(over.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(over.headers['x-content-type-options']).toBe('nosniff');
    expect(over.headers['x-frame-options']).toBe('DENY');
    expect(typeof (over.json() as { error?: unknown }).error).toBe('string');

    // 2. Preserve exact 1000-request default ceiling (telemetry.test.ts boundary: 1000 allowed, 1001 -> 429)
    delete process.env.API_RATE_LIMIT_MAX;
    const defaultApp = createApi({ workerUrl: 'http://127.0.0.1:1' });
    cleanups.push(() => defaultApp.close());
    for (let i = 0; i < 1000; i++) {
      const res = await defaultApp.inject({ method: 'GET', url: '/health', remoteAddress: '203.0.113.99' });
      expect(res.statusCode).toBe(200);
    }
    const blocked1001 = await defaultApp.inject({ method: 'GET', url: '/health', remoteAddress: '203.0.113.99' });
    expect(blocked1001.statusCode).toBe(429);
  });

  test('R2 rate limiting uses @fastify/rate-limit in createApi and uc1-sample/server.ts', async () => {
    const apiPkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    expect(apiPkg.dependencies?.['@fastify/rate-limit']).toBeTruthy();

    const appSrc = await readFile(new URL('./app.ts', import.meta.url), 'utf8');
    expect(appSrc).toContain('@fastify/rate-limit');

    const uc1Src = await readFile(new URL('./uc1-sample/server.ts', import.meta.url), 'utf8');
    expect(uc1Src).toContain('@fastify/rate-limit');
    expect(uc1Src).toContain('UC1_RATE_LIMIT_MAX');
  });

  test('Gate 2 regression: child route error handlers preserve HTTP 429 and @fastify/rate-limit headers/payload', async () => {
    process.env.API_RATE_LIMIT_MAX = '1';
    const app = createApi({ workerUrl: 'http://127.0.0.1:1' });
    cleanups.push(() => app.close());

    const childRoutes: Array<{ method: 'GET' | 'POST'; url: string }> = [
      { method: 'GET', url: '/v1/agent-jobs' },
      { method: 'GET', url: '/v1/entity-automations' },
      { method: 'GET', url: '/v1/entities/test-id/context' },
      { method: 'GET', url: '/v1/me/capabilities' },
      { method: 'GET', url: '/v1/systems' },
      { method: 'POST', url: '/v1/integrations/ngsi-ld/notifications' },
    ];

    for (let i = 0; i < childRoutes.length; i++) {
      const { method, url } = childRoutes[i];
      const remoteAddress = `203.0.114.${10 + i}`;

      const first = await app.inject({ method, url, remoteAddress });
      expect(first.statusCode).not.toBe(429);
      expect(first.headers['x-ratelimit-limit']).toBe('1');
      expect(first.headers['x-ratelimit-remaining']).toBe('0');

      const limited = await app.inject({ method, url, remoteAddress });
      expect(limited.statusCode, `${method} ${url} should return 429, got ${limited.statusCode}`).toBe(429);
      expect(limited.headers['x-ratelimit-limit']).toBe('1');
      expect(limited.headers['x-ratelimit-remaining']).toBe('0');
      expect(Number(limited.headers['retry-after'])).toBeGreaterThanOrEqual(1);
      expect(limited.json()).toEqual({ error: 'Rate limit exceeded' });
    }
  });
});
