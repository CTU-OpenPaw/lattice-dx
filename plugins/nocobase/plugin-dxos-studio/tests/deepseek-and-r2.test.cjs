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
const crypto = require('node:crypto');
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..');

function makeMultiRepoDb({ llmServices = [], latticeAiProfiles = [], aiEmployees = [], findOneOnly = false } = {}) {
  const map = { llmServices, latticeAiProfiles, aiEmployees };
  return {
    getRepository(name) {
      const rows = map[name];
      if (!rows) return null;
      const repo = {
        async findOne({ filter = {} } = {}) {
          if (filter.name) return rows.find((r) => r.name === filter.name) || null;
          if (filter.username) return rows.find((r) => r.username === filter.username) || null;
          return rows[0] || null;
        },
      };
      if (!findOneOnly) {
        repo.find = async () => rows;
      }
      return repo;
    },
  };
}

test('R1 Upgrade 1 & 4: PROVIDER_DEFAULTS.deepseek defaults to deepseek-flash and resolveActiveLlmService honors dxos-architect + quick-deepseek priority', async () => {
  const { resolveActiveLlmService, callConfiguredLlm } = require(path.join(PLUGIN_ROOT, 'src/server/flow/llm-client.js'));

  // 1. Default model for deepseek when enabledModels omitted -> deepseek-flash
  const dsOnlyDb = makeMultiRepoDb({
    llmServices: [
      { id: 1, name: 'quick-deepseek', provider: 'deepseek', enabled: true, options: { apiKey: 'sk-test-ds-only' } },
    ],
  });
  const dsOnlyRes = await resolveActiveLlmService(dsOnlyDb, {});
  assert.equal(dsOnlyRes.configured, true);
  assert.equal(dsOnlyRes.baseURL, 'https://api.deepseek.com/v1');
  assert.equal(dsOnlyRes.modelName, 'deepseek-flash');

  // 2. dxos-architect bound service & architectModelName win over local-9router and service first-model
  const dualDb = makeMultiRepoDb({
    llmServices: [
      {
        id: 1,
        name: 'local-9router',
        provider: 'openai-completions',
        enabled: true,
        options: { baseURL: 'http://127.0.0.1:20128/v1', apiKey: 'sk-test-9r' },
        enabledModels: { models: [{ value: 'ag/gemini-3.8-flash' }] },
      },
      {
        id: 2,
        name: 'quick-deepseek',
        provider: 'deepseek',
        enabled: true,
        options: { baseURL: 'https://api.deepseek.com/v1', apiKey: 'sk-test-ds' },
        enabledModels: { models: [{ value: 'deepseek-flash' }, { value: 'deepseek-v4-pro' }] },
      },
    ],
    latticeAiProfiles: [
      { username: 'dxos-architect', llmService: 'quick-deepseek', modelName: 'deepseek-v4-pro' },
    ],
  });
  const archResolved = await resolveActiveLlmService(dualDb, {});
  assert.equal(archResolved.serviceName, 'quick-deepseek');
  assert.equal(archResolved.provider, 'deepseek');
  assert.equal(archResolved.modelName, 'deepseek-v4-pro');

  // Explicit options.model or options.modelName overrides architectModelName
  const explicitModelRes = await resolveActiveLlmService(dualDb, {}, { modelName: 'deepseek-flash' });
  assert.equal(explicitModelRes.serviceName, 'quick-deepseek');
  assert.equal(explicitModelRes.modelName, 'deepseek-flash');

  // Explicit options.serviceName overrides dxos-architect bound service
  const explicitSvcRes = await resolveActiveLlmService(dualDb, {}, { serviceName: 'local-9router' });
  assert.equal(explicitSvcRes.serviceName, 'local-9router');

  // 3. Fallback to aiEmployees when latticeAiProfiles has no dxos-architect row
  const empFallbackDb = makeMultiRepoDb({
    llmServices: dualDb.getRepository('llmServices') ? [
      {
        id: 1,
        name: 'local-9router',
        provider: 'openai-completions',
        enabled: true,
        options: { baseURL: 'http://127.0.0.1:20128/v1', apiKey: 'sk-test-9r' },
      },
      {
        id: 2,
        name: 'quick-deepseek',
        provider: 'deepseek',
        enabled: true,
        options: { baseURL: 'https://api.deepseek.com/v1', apiKey: 'sk-test-ds' },
      },
    ] : [],
    aiEmployees: [
      { username: 'dxos-architect', modelSettings: { enabled: true, models: [{ llmService: 'quick-deepseek', model: 'deepseek-v4-pro' }] } },
    ],
  });
  const empResolved = await resolveActiveLlmService(empFallbackDb, {});
  assert.equal(empResolved.serviceName, 'quick-deepseek');
  assert.equal(empResolved.modelName, 'deepseek-v4-pro');

  // 4. Unbound quick-deepseek beats local-9router in parsedRows priority
  const unboundDualDb = makeMultiRepoDb({
    llmServices: [
      { id: 1, name: 'local-9router', provider: 'openai-completions', enabled: true, options: { baseURL: 'http://127.0.0.1:20128/v1', apiKey: 'sk-test-9r' } },
      { id: 2, name: 'quick-deepseek', provider: 'deepseek', enabled: true, options: { apiKey: 'sk-test-ds' } },
    ],
  });
  const unboundRes = await resolveActiveLlmService(unboundDualDb, {});
  assert.equal(unboundRes.serviceName, 'quick-deepseek');
  assert.equal(unboundRes.modelName, 'deepseek-flash');

  // 5. findOne-only mock repo queries reqSvc -> architectServiceName -> quick-deepseek -> local-9router -> {}
  const queries = [];
  const findOneOnlyDb = {
    getRepository(name) {
      if (name === 'latticeAiProfiles') {
        return { findOne: async () => ({ username: 'dxos-architect', llmService: 'quick-deepseek', modelName: 'deepseek-v4-pro' }) };
      }
      if (name === 'llmServices') {
        return {
          findOne: async ({ filter = {} } = {}) => {
            queries.push(filter.name || '*');
            if (filter.name === 'quick-deepseek') {
              return { name: 'quick-deepseek', provider: 'deepseek', enabled: true, options: { apiKey: 'sk-test-findone' } };
            }
            return null;
          },
        };
      }
      return null;
    },
  };
  const findOneRes = await resolveActiveLlmService(findOneOnlyDb, {});
  assert.equal(findOneRes.serviceName, 'quick-deepseek');
  assert.equal(findOneRes.modelName, 'deepseek-v4-pro');
  assert.equal(queries[0], 'quick-deepseek');

  // 6. Fail-soft when latticeAiProfiles/aiEmployees reject
  const throwingProfileDb = {
    getRepository(name) {
      if (name === 'latticeAiProfiles') return { findOne: async () => { throw new Error('table missing'); } };
      if (name === 'llmServices') {
        return {
          find: async () => [{ name: 'quick-deepseek', provider: 'deepseek', enabled: true, options: { apiKey: 'sk-test-safe' } }],
        };
      }
      return null;
    },
  };
  const safeRes = await resolveActiveLlmService(throwingProfileDb, {});
  assert.equal(safeRes.configured, true);
  assert.equal(safeRes.serviceName, 'quick-deepseek');

  // 7. Env fallback: DEEPSEEK_API_KEY + extractExplicitLocalHost
  const emptyDb = makeMultiRepoDb();
  const dsEnvRes = await resolveActiveLlmService(emptyDb, {
    DEEPSEEK_API_KEY: 'sk-test-env-ds',
    DEEPSEEK_BASE_URL: 'https://api.deepseek.com/v1',
    DEEPSEEK_MODEL: 'deepseek-flash',
  });
  assert.equal(dsEnvRes.configured, true);
  assert.equal(dsEnvRes.source, 'env');
  assert.equal(dsEnvRes.serviceName, 'quick-deepseek');
  assert.equal(dsEnvRes.provider, 'deepseek');
  assert.equal(dsEnvRes.modelName, 'deepseek-flash');
  assert.equal(dsEnvRes.allowExplicitHost, null);

  const dsLocalEnvRes = await resolveActiveLlmService(emptyDb, {
    DEEPSEEK_API_KEY: 'sk-test-env-ds',
    DEEPSEEK_BASE_URL: 'http://127.0.0.1:20128/v1',
  });
  assert.equal(dsLocalEnvRes.allowExplicitHost, '127.0.0.1');

  // AGENT_API_KEY fallback remains exact 9Router behavior
  const nineEnvRes = await resolveActiveLlmService(emptyDb, {
    AGENT_API_KEY: 'sk-test-env-9r',
  });
  assert.equal(nineEnvRes.serviceName, 'env');
  assert.equal(nineEnvRes.provider, 'openai-completions');
  assert.equal(nineEnvRes.baseURL, 'http://host.docker.internal:20128/v1');
  assert.equal(nineEnvRes.modelName, 'ag/gemini-3.8-flash');

  // Unconfigured when neither set
  const noneEnvRes = await resolveActiveLlmService(emptyDb, {});
  assert.equal(noneEnvRes.configured, false);

  // Explicit deepseek-chat / deepseek-reasoner alias compatibility in callConfiguredLlm
  let sentModel = '';
  const aliasRes = await callConfiguredLlm({
    db: dsOnlyDb,
    env: {},
    modelName: 'deepseek-chat',
    messages: [{ role: 'user', content: 'ping' }],
    fetchImpl: async (_url, init) => {
      sentModel = JSON.parse(init.body).model;
      return {
        ok: true,
        status: 200,
        json: async () => ({ model: 'deepseek-flash', choices: [{ message: { content: 'pong' } }] }),
      };
    },
  });
  assert.equal(aliasRes.ok, true);
  assert.equal(sentModel, 'deepseek-chat');
});

test('R2 #87: wms-dmn-shared sha256Hex preserves deterministic content digests while webhook bearer/HMAC auth succeeds cleanly', async () => {
  const { sha256Hex } = require(path.join(PLUGIN_ROOT, 'src/server/wms-dmn-shared.js'));
  const { dispatchWebhookIngress } = require(path.join(PLUGIN_ROOT, 'src/server/flow/executor.js'));

  // 1. Deterministic SHA-256 hex digest invariant (used by ePOD/ledger/content hashes)
  assert.equal(
    sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
  assert.equal(sha256Hex('abc'), crypto.createHash('sha256').update('abc', 'utf8').digest('hex'));

  // 2. Bearer webhook ingress validates token without breaking auth on secret/token comparison
  const runs = [];
  const bearerRule = {
    id: 1,
    organizationId: 'org-a',
    ruleKey: 'bearer_hook',
    active: true,
    schemaVersion: 2,
    webhookSecret: 'wh-bearer-secret-xyz',
    graphJson: {
      nodes: [
        { id: 'n1', type: 'trigger.webhook', config: { webhookPath: '/hook', authMode: 'bearer' } },
        { id: 'n2', type: 'logic.end', config: {} },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2' }],
    },
  };
  const db = {
    getRepository(name) {
      if (name === 'latticeAutomationRules') {
        return { findOne: async () => bearerRule };
      }
      if (name === 'latticeAutomationRuns') {
        return {
          create: async ({ values }) => {
            const row = { id: runs.length + 1, ...values, update: async (p) => Object.assign(row, p) };
            runs.push(row);
            return row;
          },
          find: async () => [],
        };
      }
      if (name === 'latticeConnectors') return { findOne: async () => null };
      return null;
    },
  };

  await assert.rejects(
    () => dispatchWebhookIngress(db, {
      organizationId: 'org-a',
      ruleKey: 'bearer_hook',
      headers: { authorization: 'Bearer wrong-token' },
      rawBody: '{"ok":true}',
    }),
    (err) => err.code === 'WEBHOOK_SIGNATURE_INVALID' && err.status === 401,
  );

  const okRun = await dispatchWebhookIngress(db, {
    organizationId: 'org-a',
    ruleKey: 'bearer_hook',
    headers: { authorization: 'Bearer wh-bearer-secret-xyz' },
    rawBody: '{"ok":true}',
  });
  assert.ok(okRun.runUid);
});
