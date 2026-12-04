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
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..');

function makeAiMockDb() {
  const stores = {
    latticeAiProfiles: [],
    latticeAiAuditLogs: [],
    aiEmployees: [],
    rolesAiEmployees: [],
    aiMcpClients: [],
    llmServices: [],
    roles: [
      { name: 'root', allowConfigure: true, snippets: ['*'] },
      { name: 'admin', allowConfigure: true, snippets: ['pm', 'pm.*'] },
      { name: 'ldx_admin', allowConfigure: false, snippets: ['ui.*'] },
      { name: 'ldx_employee', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 1, roleName: 'root' },
      { userId: 2, roleName: 'ldx_employee' },
    ],
    latticeEmployees: [{ id: 20, userId: 2, organizationId: 'org-a', active: true }],
  };
  let seq = 100;

  function matchesFilter(row, filter = {}) {
    return Object.entries(filter).every(([k, cond]) => {
      if (cond && typeof cond === 'object' && '$in' in cond) {
        return cond.$in.includes(row[k]);
      }
      return String(row[k]) === String(cond);
    });
  }

  function wrap(row) {
    return {
      ...row,
      get: (k) => row[k],
      set: (k, v) => { row[k] = v; },
      async update(values = {}) { Object.assign(row, values); return this; },
    };
  }

  return {
    stores,
    sequelize: { transaction: async (fn) => fn({}) },
    getRepository(name) {
      const arr = stores[name];
      if (!arr) return null;
      return {
        async find({ filter = {}, sort, limit } = {}) {
          let rows = arr.filter((r) => matchesFilter(r, filter));
          if (Array.isArray(sort) && sort.includes('-id')) {
            rows = [...rows].sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
          }
          if (limit) rows = rows.slice(0, limit);
          return rows.map(wrap);
        },
        async findOne({ filter = {}, filterByTk } = {}) {
          const hit = filterByTk != null
            ? arr.find((r) => String(r.id) === String(filterByTk) || String(r.username) === String(filterByTk) || String(r.name) === String(filterByTk))
            : arr.find((r) => matchesFilter(r, filter));
          return hit ? wrap(hit) : null;
        },
        async create({ values = {} } = {}) {
          const row = { id: ++seq, ...values };
          arr.push(row);
          return wrap(row);
        },
        async update({ filter = {}, values = {} } = {}) {
          const hits = arr.filter((r) => matchesFilter(r, filter));
          for (const h of hits) Object.assign(h, values);
          return hits.map(wrap);
        },
        async destroy({ filter = {} } = {}) {
          let removed = 0;
          for (let i = arr.length - 1; i >= 0; i -= 1) {
            if (matchesFilter(arr[i], filter)) {
              arr.splice(i, 1);
              removed += 1;
            }
          }
          return removed;
        },
        async count({ filter = {} } = {}) {
          return arr.filter((r) => matchesFilter(r, filter)).length;
        },
      };
    },
  };
}

test('R1 Upgrade 1: DeepSeek defaults use deepseek-flash, Studio exposes both live models, and deepseek-chat alias remains compatible', async () => {
  const { QUICK_CONNECT_PROVIDER_PRESETS } = require(path.join(PLUGIN_ROOT, 'src/server/ai-llm-health.js'));
  const { MODEL_PRESETS, QUICK_CONNECT_PROVIDER_DEFAULTS } = require(path.join(PLUGIN_ROOT, 'src/client/ai-studio-page.js'));
  const { createDxosAiActions, ensureDefaultAiWorkforce } = require(path.join(PLUGIN_ROOT, 'src/server/ai-resource.js'));

  assert.equal(QUICK_CONNECT_PROVIDER_PRESETS.deepseek.defaultModelName, 'deepseek-flash');
  assert.equal(QUICK_CONNECT_PROVIDER_PRESETS.deepseek.defaultServiceName, 'quick-deepseek');
  assert.equal(QUICK_CONNECT_PROVIDER_PRESETS.deepseek.defaultBaseURL, 'https://api.deepseek.com/v1');
  assert.equal(QUICK_CONNECT_PROVIDER_DEFAULTS.deepseek.modelName, 'deepseek-flash');
  assert.ok(MODEL_PRESETS.includes('quick-deepseek:deepseek-flash'));
  assert.ok(MODEL_PRESETS.includes('quick-deepseek:deepseek-v4-pro'));
  assert.ok(MODEL_PRESETS.includes('local-9router:ag/gemini-3.8-flash'));

  const db = makeAiMockDb();
  await ensureDefaultAiWorkforce(db, { env: {}, forceUpdate: false });
  const actions = createDxosAiActions(db, {
    env: {},
    fetchImpl: async () => ({ ok: true, status: 200 }),
  });

  // Connect with deepseek default (deepseek-flash) -> seeds both live models in enabledModels.models
  const ctxFlash = {
    method: 'POST',
    state: { currentUser: { id: 1, username: 'root' }, currentRoles: ['root'] },
    action: { params: { values: { provider: 'deepseek', apiKey: 'sk-test-placeholder-ds1', testConnection: true } } },
  };
  await actions.quickConnectLlm(ctxFlash, async () => {});
  assert.equal(ctxFlash.body.service.modelName, 'deepseek-flash');
  const saved = db.stores.llmServices.find((s) => s.name === 'quick-deepseek');
  const modelValues = saved.enabledModels.models.map((m) => m.value);
  assert.equal(modelValues[0], 'deepseek-flash');
  assert.ok(modelValues.includes('deepseek-v4-pro'), 'DeepSeek quick-connect must expose deepseek-v4-pro');

  // Alias compatibility: explicit deepseek-chat and deepseek-reasoner remain accepted
  const ctxAlias = {
    method: 'POST',
    state: { currentUser: { id: 1, username: 'root' }, currentRoles: ['root'] },
    action: { params: { values: { provider: 'deepseek', apiKey: 'sk-test-placeholder-ds2', modelName: 'deepseek-chat', testConnection: false } } },
  };
  await actions.quickConnectLlm(ctxAlias, async () => {});
  assert.equal(ctxAlias.body.service.modelName, 'deepseek-chat');
  const updatedValues = db.stores.llmServices.find((s) => s.name === 'quick-deepseek').enabledModels.models.map((m) => m.value);
  assert.ok(updatedValues.includes('deepseek-chat'));
  assert.ok(updatedValues.includes('deepseek-flash'));
  assert.ok(updatedValues.includes('deepseek-v4-pro'));
});

test('R1 Upgrade 2: rebindStarterAgentsToService with rebindAllAgents=true rebinds 100% of 7 starters + custom agents even when local-9router is enabled', async () => {
  const { STARTER_AI_BLUEPRINTS } = require(path.join(PLUGIN_ROOT, 'src/server/ai-schemas.js'));
  const { rebindStarterAgentsToService } = require(path.join(PLUGIN_ROOT, 'src/server/ai-sync.js'));
  const { createDxosAiActions, ensureDefaultAiWorkforce } = require(path.join(PLUGIN_ROOT, 'src/server/ai-resource.js'));

  const db = makeAiMockDb();
  db.stores.llmServices.push({
    name: 'local-9router',
    provider: 'openai-completions',
    enabled: true,
    options: { baseURL: 'http://127.0.0.1:20128/v1', apiKey: 'sk-test-9router' },
  });
  await ensureDefaultAiWorkforce(db, { env: {}, forceUpdate: false });

  // Add custom AI employee bound to local-9router + case-sensitive username to verify original-case update filter
  db.stores.latticeAiProfiles.push({
    username: 'Custom-ColdChain-AI',
    nickname: 'ColdChain Custom AI',
    enabled: true,
    llmService: 'local-9router',
    modelName: 'ag/gemini-3.8-flash',
    allowedRoles: ['ldx_operator'],
    toolPermissions: { dxos_search_enterprise_context: 'ALLOW' },
  });
  db.stores.aiEmployees.push({
    username: 'Custom-ColdChain-AI',
    nickname: 'ColdChain Custom AI',
    enabled: true,
    modelSettings: { enabled: true, models: [{ llmService: 'local-9router', model: 'ag/gemini-3.8-flash' }] },
  });
  // Also add an aiEmployees-only custom agent + a profile missing aiEmployees row
  db.stores.aiEmployees.push({
    username: 'emp-only-custom',
    nickname: 'Emp Only',
    enabled: true,
    modelSettings: { enabled: true, models: [{ llmService: 'local-9router', model: 'combo' }] },
  });
  db.stores.latticeAiProfiles.push({
    username: 'profile-only-custom',
    nickname: 'Profile Only',
    enabled: true,
    llmService: 'local-9router',
    modelName: 'ag/gemini-3.8-flash',
    allowedRoles: ['ldx_employee'],
    toolPermissions: {},
  });

  // 1. quickConnectLlm rebinds ALL 7 starters + ALL custom agents (100% workforce)
  const actions = createDxosAiActions(db, { env: {}, fetchImpl: async () => ({ ok: true, status: 200 }) });
  const qcCtx = {
    method: 'POST',
    state: { currentUser: { id: 1, username: 'root' }, currentRoles: ['root'] },
    action: { params: { values: { provider: 'deepseek', apiKey: 'sk-test-placeholder', modelName: 'deepseek-flash', testConnection: true } } },
  };
  await actions.quickConnectLlm(qcCtx, async () => {});

  const expectedUsers = [...STARTER_AI_BLUEPRINTS.map((b) => b.username), 'Custom-ColdChain-AI', 'emp-only-custom', 'profile-only-custom'];
  for (const u of expectedUsers) {
    assert.ok(
      qcCtx.body.reboundAgents.some((r) => r.toLowerCase() === u.toLowerCase()),
      `Expected ${u} in reboundAgents, got ${JSON.stringify(qcCtx.body.reboundAgents)}`,
    );
  }
  for (const p of db.stores.latticeAiProfiles) {
    assert.equal(p.llmService, 'quick-deepseek', `Profile ${p.username} must bind to quick-deepseek`);
    assert.equal(p.modelName, 'deepseek-flash', `Profile ${p.username} must bind to deepseek-flash`);
  }
  for (const e of db.stores.aiEmployees) {
    assert.deepEqual(e.modelSettings.models, [{ llmService: 'quick-deepseek', model: 'deepseek-flash' }], `aiEmployee ${e.username} must bind to quick-deepseek`);
  }
  assert.ok(db.stores.aiEmployees.some((e) => e.username === 'profile-only-custom'), 'Missing aiEmployees row for custom profile should be materialized');

  // 2. switchLlmServiceModel switches ALL 7 starters + ALL custom agents to deepseek-v4-pro
  const swCtx = {
    method: 'POST',
    state: { currentUser: { id: 1, username: 'root' }, currentRoles: ['root'] },
    action: { params: { values: { name: 'quick-deepseek', modelName: 'deepseek-v4-pro' } } },
  };
  await actions.switchLlmServiceModel(swCtx, async () => {});
  assert.equal(swCtx.body.switched, true);
  assert.ok(swCtx.body.reboundAgents.length >= expectedUsers.length);
  for (const p of db.stores.latticeAiProfiles) {
    assert.equal(p.modelName, 'deepseek-v4-pro');
  }
  for (const e of db.stores.aiEmployees) {
    assert.deepEqual(e.modelSettings.models, [{ llmService: 'quick-deepseek', model: 'deepseek-v4-pro' }]);
  }

  // 3. Minimal findOne-only mock repo degrades gracefully to STARTER_AI_BLUEPRINTS
  const starterRecords = [{ username: 'dxos-architect', llmService: 'local-9router', modelName: 'combo' }];
  const findOneOnlyDb = {
    getRepository(name) {
      if (name === 'llmServices') return { findOne: async () => ({ name: 'quick-deepseek', enabled: true }) };
      if (name === 'latticeAiProfiles') {
        return {
          findOne: async ({ filter }) => {
            const hit = starterRecords.find((r) => r.username === filter?.username);
            return hit ? { ...hit, get: (k) => hit[k], update: async (v) => Object.assign(hit, v) } : null;
          },
        };
      }
      if (name === 'aiEmployees') return { findOne: async () => null };
      return null;
    },
  };
  const minRes = await rebindStarterAgentsToService(findOneOnlyDb, {
    llmService: 'quick-deepseek',
    modelName: 'deepseek-flash',
    rebindAllAgents: true,
  });
  assert.deepEqual(minRes.reboundAgents, ['dxos-architect']);
  assert.equal(starterRecords[0].llmService, 'quick-deepseek');
});

test('R1 Upgrade 3: ensureLocalLlmServiceRecord auto-bootstraps quick-deepseek, preserves existing quick-deepseek when env unset, and preserves 9Router fallback', async () => {
  const { ensureLocalLlmServiceRecord } = require(path.join(PLUGIN_ROOT, 'src/server/ai-llm-health.js'));
  const { ensureDefaultAiWorkforce } = require(path.join(PLUGIN_ROOT, 'src/server/ai-resource.js'));

  // 1. Neither key nor service -> skipped: true (exact 9Router parity)
  const emptyDb = makeAiMockDb();
  const noneRes = await ensureLocalLlmServiceRecord(emptyDb, {});
  assert.equal(noneRes.configured, false);
  assert.equal(noneRes.skipped, true);

  // 2. DEEPSEEK_API_KEY set -> auto-bootstraps quick-deepseek + rebinds 100% workforce (starters + custom)
  const dsDb = makeAiMockDb();
  dsDb.stores.llmServices.push({
    name: 'local-9router',
    provider: 'openai-completions',
    enabled: true,
    options: { baseURL: 'http://127.0.0.1:20128/v1', apiKey: 'sk-test-old-9router' },
  });
  await ensureDefaultAiWorkforce(dsDb, { env: {}, forceUpdate: false });
  dsDb.stores.latticeAiProfiles.push({
    username: 'custom-ds-agent',
    nickname: 'Custom DS',
    enabled: true,
    llmService: 'local-9router',
    modelName: 'combo',
    allowedRoles: ['ldx_employee'],
  });

  const synthKey = 'sk-test-placeholder-not-real';
  const dsRes = await ensureLocalLlmServiceRecord(dsDb, {
    DEEPSEEK_API_KEY: synthKey,
    DEEPSEEK_BASE_URL: 'https://api.deepseek.com/v1',
    DEEPSEEK_MODEL: 'deepseek-flash',
  });
  assert.equal(dsRes.configured, true);
  assert.equal(dsRes.skipped, false);
  assert.equal(dsRes.serviceName, 'quick-deepseek');
  assert.equal(dsRes.modelName, 'deepseek-flash');
  assert.equal(JSON.stringify(dsRes).includes(synthKey), false, 'Return value must never expose DEEPSEEK_API_KEY');
  const dsRow = dsDb.stores.llmServices.find((s) => s.name === 'quick-deepseek');
  assert.ok(dsRow);
  assert.equal(dsRow.provider, 'deepseek');
  assert.equal(dsRow.options.apiKey, synthKey);
  assert.equal(dsRow.options.baseURL, 'https://api.deepseek.com/v1');
  const dsModels = dsRow.enabledModels.models.map((m) => m.value);
  assert.ok(dsModels.includes('deepseek-flash'));
  assert.ok(dsModels.includes('deepseek-v4-pro'));
  assert.ok(dsModels.includes('deepseek-chat'));
  assert.ok(dsDb.stores.latticeAiProfiles.every((p) => p.llmService === 'quick-deepseek' && p.modelName === 'deepseek-flash'));

  // Unsafe DEEPSEEK_BASE_URL fails closed
  await assert.rejects(
    () => ensureLocalLlmServiceRecord(makeAiMockDb(), {
      DEEPSEEK_API_KEY: synthKey,
      DEEPSEEK_BASE_URL: 'http://169.254.169.254/latest/meta-data',
    }),
    (err) => err.status === 400,
  );

  // 3. Existing quick-deepseek preserved when DEEPSEEK_API_KEY and AGENT_API_KEY are unset (and no local-9router)
  const preserveDb = makeAiMockDb();
  preserveDb.stores.llmServices.push({
    name: 'quick-deepseek',
    provider: 'deepseek',
    enabled: true,
    options: { baseURL: 'https://api.deepseek.com/v1', apiKey: 'sk-test-ui-saved' },
  });
  const preserveRes = await ensureLocalLlmServiceRecord(preserveDb, {});
  assert.equal(preserveRes.configured, true);
  assert.equal(preserveRes.skipped, true);
  assert.equal(preserveRes.serviceName, 'quick-deepseek');
  assert.equal(preserveDb.stores.llmServices.some((s) => s.name === 'local-9router'), false);

  // 4. Both DEEPSEEK_API_KEY and AGENT_API_KEY set -> ensures both services; agents stay on quick-deepseek
  const bothDb = makeAiMockDb();
  await ensureDefaultAiWorkforce(bothDb, { env: {}, forceUpdate: false });
  const bothRes = await ensureLocalLlmServiceRecord(bothDb, {
    DEEPSEEK_API_KEY: synthKey,
    AGENT_API_KEY: 'sk-test-9router-key',
    AGENT_BASE_URL: 'http://127.0.0.1:20128/v1',
  });
  assert.equal(bothRes.serviceName, 'quick-deepseek');
  assert.ok(bothDb.stores.llmServices.some((s) => s.name === 'quick-deepseek'));
  assert.ok(bothDb.stores.llmServices.some((s) => s.name === 'local-9router'));
  assert.ok(bothDb.stores.latticeAiProfiles.every((p) => p.llmService === 'quick-deepseek'));
});

test('R1 Upgrade 5: MODEL_PRICING_USD_PER_1M & resolveModelPricing prioritize DeepSeek over generic flash fallback', () => {
  const {
    MODEL_PRICING_USD_PER_1M,
    resolveModelPricing,
    estimateCostUsd,
  } = require(path.join(PLUGIN_ROOT, 'src/server/ai-governance.js'));

  assert.deepEqual(MODEL_PRICING_USD_PER_1M['deepseek-flash'], { input: 0.27, output: 1.10 });
  assert.deepEqual(MODEL_PRICING_USD_PER_1M['deepseek-chat'], { input: 0.27, output: 1.10 });
  assert.deepEqual(MODEL_PRICING_USD_PER_1M['deepseek-v4-pro'], { input: 0.55, output: 2.19 });
  assert.deepEqual(MODEL_PRICING_USD_PER_1M['deepseek-reasoner'], { input: 0.55, output: 2.19 });

  // Critical ordering fix: service-prefixed 'quick-deepseek:deepseek-flash' must NOT match gemini 'flash' fallback
  assert.deepEqual(resolveModelPricing('quick-deepseek:deepseek-flash', {}), { input: 0.27, output: 1.10 });
  assert.deepEqual(resolveModelPricing('quick-deepseek:deepseek-chat', {}), { input: 0.27, output: 1.10 });
  assert.deepEqual(resolveModelPricing('quick-deepseek:deepseek-v4-pro', {}), { input: 0.55, output: 2.19 });
  assert.deepEqual(resolveModelPricing('quick-deepseek:deepseek-reasoner', {}), { input: 0.55, output: 2.19 });

  assert.equal(estimateCostUsd(1_000_000, 1_000_000, 'quick-deepseek:deepseek-flash', {}), 1.37);
  assert.equal(estimateCostUsd(1_000_000, 1_000_000, 'quick-deepseek:deepseek-v4-pro', {}), 2.74);

  // Gemini flash and env overrides stay intact
  assert.deepEqual(resolveModelPricing('local-9router:gemini-2.5-flash', {}), { input: 0.15, output: 0.60 });
  assert.deepEqual(
    resolveModelPricing('quick-deepseek:deepseek-flash', { DXOS_AI_USD_PER_1M_INPUT: '1.5', DXOS_AI_USD_PER_1M_OUTPUT: '2.5' }),
    { input: 1.5, output: 2.5 },
  );
});

test('R2 #96: buildHiddenPageSystemContext strips quotes from portalSlug, pageTitle, and path to block attribute breakout', () => {
  const { buildHiddenPageSystemContext } = require(path.join(PLUGIN_ROOT, 'src/client/portal-agent-launcher.js'));
  const ctxText = buildHiddenPageSystemContext({
    portalSlug: 'ops" injected="evil',
    pageTitle: `Báo cáo "chỉ thị"\' <script>alert(1)</script>`,
    pathname: `/p/ops" onmouseover="alert(1)'`,
  });
  const headerLine = String(ctxText).split('\n')[0];
  assert.equal(headerLine.includes('injected='), true);
  // The critical check: injected double/single quotes inside user values must NOT survive to break attribute delimiters
  assert.equal(headerLine.includes('ops"'), false, 'portalSlug must strip double quotes');
  assert.equal(headerLine.includes('"chỉ thị"'), false, 'pageTitle must strip double quotes');
  assert.equal(headerLine.includes("'"), false, 'single quotes must be stripped across slug, title, and path');
  assert.equal(headerLine.includes('onmouseover="'), false, 'path must strip double quotes');
  assert.equal(headerLine.includes('<script>'), false);
});
