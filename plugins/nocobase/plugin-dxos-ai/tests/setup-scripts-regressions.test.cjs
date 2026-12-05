/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const SEED_SCRIPT_PATH = path.join(REPO_ROOT, 'scripts', 'seed-mekong-medcold-v050.mjs');
const WORKFORCE_SCRIPT_PATH = path.join(REPO_ROOT, 'scripts', 'setup-dxos-ai-workforce.mjs');

test('submitVoucherIdempotent re-fetches already-submitted REQ-MMC-002 on 409 VOUCHER_SUBMIT_INVALID_STATE', async () => {
  const mod = await import(pathToFileURL(SEED_SCRIPT_PATH).href);
  assert.equal(typeof mod.submitVoucherIdempotent, 'function');

  const calls = [];
  const api = async (endpoint, opts) => {
    calls.push({ endpoint, opts });
    if (endpoint === 'latticeVoucher:submit') {
      throw new Error(
        'latticeVoucher:submit HTTP 409: VOUCHER_SUBMIT_INVALID_STATE: Chỉ chứng từ ở trạng thái nháp (draft) mới được trình duyệt.',
      );
    }
    if (endpoint.startsWith('latticeRequests:list?')) {
      return [
        {
          id: 202,
          code: 'REQ-MMC-002',
          organizationId: 'native-ui-lab',
          status: 'submitted',
          version: 3,
        },
      ];
    }
    throw new Error(`Unexpected endpoint: ${endpoint}`);
  };

  const result = await mod.submitVoucherIdempotent(
    api,
    'latticeRequests',
    { id: 202, code: 'REQ-MMC-002', status: 'draft', version: 1 },
    'native-ui-lab',
  );

  assert.equal(result.id, 202);
  assert.equal(result.status, 'submitted');
  assert.equal(result.version, 3);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].endpoint, 'latticeVoucher:submit');
  assert.equal(calls[0].opts.values.expectedVersion, 1);
  assert.match(calls[1].endpoint, /^latticeRequests:list\?filter=/);
});

test('submitVoucherIdempotent retries once with fresh version on 409 VOUCHER_VERSION_CONFLICT when still draft', async () => {
  const mod = await import(pathToFileURL(SEED_SCRIPT_PATH).href);

  const calls = [];
  const api = async (endpoint, opts) => {
    calls.push({ endpoint, opts });
    if (endpoint === 'latticeVoucher:submit') {
      if (opts.values.expectedVersion === 1) {
        const err = new Error('latticeVoucher:submit HTTP 409: VOUCHER_VERSION_CONFLICT');
        err.status = 409;
        err.code = 'VOUCHER_VERSION_CONFLICT';
        throw err;
      }
      return {
        id: opts.values.id,
        code: 'REQ-MMC-WH-01',
        status: 'submitted',
        version: 3,
      };
    }
    if (endpoint.startsWith('latticeRequests:list?')) {
      return [
        {
          id: 205,
          code: 'REQ-MMC-WH-01',
          organizationId: 'native-ui-lab',
          status: 'draft',
          version: 2,
        },
      ];
    }
    throw new Error(`Unexpected endpoint: ${endpoint}`);
  };

  const result = await mod.submitVoucherIdempotent(
    api,
    'latticeRequests',
    { id: 205, code: 'REQ-MMC-WH-01', status: 'draft', version: 1 },
    'native-ui-lab',
  );

  assert.equal(result.status, 'submitted');
  assert.equal(result.version, 3);
  assert.deepEqual(
    calls.map((c) => c.endpoint.split('?')[0]),
    ['latticeVoucher:submit', 'latticeRequests:list', 'latticeVoucher:submit'],
  );
  assert.equal(calls[2].opts.values.expectedVersion, 2);
});

test('submitVoucherIdempotent rethrows unrelated 500 and 403 errors', async () => {
  const mod = await import(pathToFileURL(SEED_SCRIPT_PATH).href);

  const api500 = async () => {
    const err = new Error('latticeVoucher:submit HTTP 500: Internal Server Error');
    err.status = 500;
    throw err;
  };
  await assert.rejects(
    () =>
      mod.submitVoucherIdempotent(
        api500,
        'latticeRequests',
        { id: 1, code: 'REQ-MMC-002', status: 'draft', version: 1 },
        'native-ui-lab',
      ),
    /HTTP 500/,
  );

  const api403 = async () => {
    const err = new Error('latticeVoucher:submit HTTP 403: FORBIDDEN');
    err.status = 403;
    throw err;
  };
  await assert.rejects(
    () =>
      mod.submitVoucherIdempotent(
        api403,
        'latticeRequests',
        { id: 1, code: 'REQ-MMC-002', status: 'draft', version: 1 },
        'native-ui-lab',
      ),
    /HTTP 403/,
  );
});

test('cancelVoucherIdempotent recovers cleanly on 409 version conflict and returns fresh cancelled record', async () => {
  const mod = await import(pathToFileURL(SEED_SCRIPT_PATH).href);
  assert.equal(typeof mod.cancelVoucherIdempotent, 'function');

  const calls = [];
  const api = async (endpoint, opts) => {
    calls.push({ endpoint, opts });
    if (endpoint === 'latticeVoucher:cancel') {
      if (opts.values.expectedVersion === 2) {
        const err = new Error('latticeVoucher:cancel HTTP 409: VERSION_CONFLICT');
        err.status = 409;
        err.code = 'VERSION_CONFLICT';
        throw err;
      }
      return {
        id: opts.values.id,
        code: 'REQ-MMC-003',
        status: 'cancelled',
        version: 4,
        cancelReason: opts.values.cancelReason,
      };
    }
    if (endpoint.startsWith('latticeRequests:list?')) {
      return [
        {
          id: 303,
          code: 'REQ-MMC-003',
          organizationId: 'native-ui-lab',
          status: 'approved',
          version: 3,
        },
      ];
    }
    throw new Error(`Unexpected endpoint: ${endpoint}`);
  };

  const result = await mod.cancelVoucherIdempotent(
    api,
    'latticeRequests',
    { id: 303, code: 'REQ-MMC-003', status: 'submitted', version: 2 },
    'native-ui-lab',
    'Điều chỉnh thông số kỹ thuật chuẩn v0.5.0',
  );

  assert.equal(result.status, 'cancelled');
  assert.equal(result.version, 4);
  assert.deepEqual(
    calls.map((c) => c.endpoint.split('?')[0]),
    ['latticeVoucher:cancel', 'latticeRequests:list', 'latticeVoucher:cancel'],
  );
  assert.equal(calls[2].opts.values.expectedVersion, 3);

  const alreadyCancelled = await mod.cancelVoucherIdempotent(
    async () => {
      throw new Error('Should not call API when already cancelled');
    },
    'latticeRequests',
    { id: 303, code: 'REQ-MMC-003', status: 'cancelled', version: 4 },
    'native-ui-lab',
    'Reason',
  );
  assert.equal(alreadyCancelled.status, 'cancelled');
  assert.equal(alreadyCancelled.version, 4);
});

test('setup-dxos-ai-workforce.mjs expects admin, ldx_admin, root and passes syntax & workforce check', async () => {
  const source = readFileSync(WORKFORCE_SCRIPT_PATH, 'utf8');
  assert.ok(
    source.includes("['admin', 'ldx_admin', 'root']"),
    "Expected setup-dxos-ai-workforce.mjs to check ['admin', 'ldx_admin', 'root']",
  );

  execFileSync(process.execPath, ['--check', WORKFORCE_SCRIPT_PATH], { stdio: 'pipe' });
  execFileSync(process.execPath, ['--check', SEED_SCRIPT_PATH], { stdio: 'pipe' });

  const mod = await import(pathToFileURL(WORKFORCE_SCRIPT_PATH).href);
  const out = await mod.setupDxosAiWorkforce(async (endpoint) => {
    if (endpoint === 'dxosAi:bootstrapDefaults') {
      return { bootstrappedCount: 5, llm: { skipped: true, configured: false } };
    }
    if (endpoint === 'dxosAi:listProfiles') {
      return {
        profiles: [
          { username: 'dxos-architect', isAdminBuilder: true, allowedRoles: ['admin', 'root', 'ldx_admin'] },
          { username: 'dxos-ops' },
          { username: 'dxos-wms' },
          { username: 'dxos-cs' },
          { username: 'dxos-analyst' },
        ],
      };
    }
    if (endpoint.startsWith('aiMcpClients:list')) {
      return [{ name: 'dxos-it-ot-mcp', transport: 'http', useUserContext: true }];
    }
    throw new Error(`Unexpected endpoint: ${endpoint}`);
  });

  assert.equal(out.result, 'PASS');
  assert.equal(out.itOtMcpSynced, true);
});
