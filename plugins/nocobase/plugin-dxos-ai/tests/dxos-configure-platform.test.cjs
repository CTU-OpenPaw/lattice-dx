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
const Module = require('node:module');

const {
  ADMIN_BUILDER_TOOL_NAMES,
  OPERATIONAL_TOOL_NAMES,
  createDxosTools,
} = require('../src/server/ai-tools-core');
const { MEMORY_TOOL_NAMES } = require('../src/server/ai-memory');
const { STARTER_AI_BLUEPRINTS } = require('../src/server/ai-schemas');
const VALID_MODES = new Set(['ALLOW', 'ASK', 'OFF']);
const { syncProfileToNocobaseAi } = require('../src/server/ai-sync');
const { createDxosAiActions, ensureDefaultAiWorkforce } = require('../src/server/ai-resource');
const { createMcpGatewayMiddleware } = require('../src/server/mcp-gateway');
const { pickDefaultPortalEmployee } = require('../src/client/portal-agent-launcher');

function makePlatformDb() {
  let seq = 100;
  const stores = {
    users: [
      { id: 1, username: 'root-admin', active: true },
      { id: 2, username: 'emp-a', active: true },
      { id: 3, username: 'mgr-a', active: true },
      { id: 4, username: 'adm-b', active: true },
    ],
    roles: [
      { name: 'root', allowConfigure: true, snippets: ['*'] },
      { name: 'admin', allowConfigure: true, snippets: ['pm', 'pm.*'] },
      { name: 'ldx_admin', allowConfigure: true, snippets: ['ui.*'] },
      { name: 'ldx_manager', allowConfigure: false, snippets: [] },
      { name: 'ldx_employee', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 1, roleName: 'root' },
      { userId: 2, roleName: 'ldx_employee' },
      { userId: 3, roleName: 'ldx_manager' },
      { userId: 4, roleName: 'ldx_admin' },
    ],
    latticeEmployees: [
      { id: 10, userId: 1, organizationId: 'org-a', active: true, code: 'ROOT-A', name: 'Root A' },
      { id: 20, userId: 2, organizationId: 'org-a', active: true, code: 'EMP-A', name: 'Emp A' },
      { id: 30, userId: 3, organizationId: 'org-a', active: true, code: 'MGR-A', name: 'Mgr A' },
      { id: 40, userId: 4, organizationId: 'org-b', active: true, code: 'ADM-B', name: 'Adm B' },
    ],
    latticeOrganizations: [
      { id: 1, organizationId: 'org-a', name: 'Org A', active: true, status: 'active' },
      { id: 2, organizationId: 'org-b', name: 'Org B', active: true, status: 'active' },
    ],
    llmServices: [
      {
        id: 1,
        name: 'quick-deepseek',
        provider: 'deepseek',
        enabled: true,
        options: { baseURL: 'https://api.deepseek.com/v1', apiKey: 'sk-test-masked-0001' },
        enabledModels: { models: [{ value: 'deepseek-flash' }] },
      },
    ],
    latticeAiProfiles: [],
    latticeAiAuditLogs: [],
    aiEmployees: [],
    rolesAiEmployees: [],
    aiMcpClients: [],
    latticePublicForms: [],
    latticeApprovalPolicies: [],
    latticeDelegations: [],
    latticeMqttDevices: [],
    latticeOrionSubscriptions: [],
    latticeConnectors: [
      {
        id: 50,
        organizationId: 'org-a',
        connectorKey: 'tg-ops',
        name: 'Telegram Ops',
        connectorType: 'http_api',
        appType: 'telegram',
        authType: 'api_key',
        baseUrl: 'https://api.telegram.org',
        active: true,
        encryptedSecretsJson: 'ENCRYPTED_SECRET_NEVER_EXPOSE',
      },
    ],
    latticeWebhookSubscriptions: [],
    latticeFrozenSnapshots: [],
    latticePkiKeys: [
      { id: 1, organizationId: 'org-a', keyId: 'pki-1', privateKeyPem: `${['-----BEGIN', 'PRIVATE', 'KEY-----'].join(' ')}SUPERSECRET` },
    ],
    latticeAutomationRules: [],
    latticeAutomationRuleVersions: [],
  };

  const match = (row, filter = {}) => Object.entries(filter || {}).every(([k, cond]) => {
    if (k === '$and' && Array.isArray(cond)) return cond.every((s) => match(row, s));
    if (k === '$or' && Array.isArray(cond)) return cond.some((s) => match(row, s));
    if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
      if (Array.isArray(cond.$in)) return cond.$in.includes(row[k]);
      if (Object.hasOwn(cond, '$ne')) return row[k] !== cond.$ne;
      if (Object.hasOwn(cond, '$eq')) return row[k] === cond.$eq;
    }
    return row[k] === cond;
  });

  const wrap = (row) => (row ? {
    ...row,
    get: (k) => row[k],
    toJSON: () => ({ ...row }),
    update: async (patch) => { Object.assign(row, patch, { updatedAt: new Date().toISOString() }); return wrap(row); },
    destroy: async () => 1,
  } : null);

  const sqlCalls = [];
  const fakeTx = { id: 'tx-platform-test', LOCK: { UPDATE: 'UPDATE' } };

  const db = {
    stores,
    sqlCalls,
    sequelize: {
      getDialect: () => 'postgres',
      transaction: async (cb) => cb(fakeTx),
      query: async (sql, opts) => { sqlCalls.push({ sql, opts }); return [[]]; },
    },
    getRepository(name) {
      if (!stores[name]) return null;
      const list = stores[name];
      return {
        find: async ({ filter = {}, limit = 100, offset = 0 } = {}) => list.filter((r) => match(r, filter)).slice(offset, offset + limit).map(wrap),
        findOne: async ({ filter = {}, filterByTk } = {}) => {
          if (filterByTk != null) return wrap(list.find((r) => Number(r.id) === Number(filterByTk)));
          return wrap(list.find((r) => match(r, filter)) || null);
        },
        count: async ({ filter = {} } = {}) => list.filter((r) => match(r, filter)).length,
        create: async ({ values }) => {
          const row = { id: ++seq, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...structuredClone(values) };
          list.push(row);
          return wrap(row);
        },
        update: async ({ filterByTk, filter, values } = {}) => {
          const rows = list.filter((r) => (filterByTk != null ? Number(r.id) === Number(filterByTk) : true) && match(r, filter));
          for (const r of rows) Object.assign(r, structuredClone(values), { updatedAt: new Date().toISOString() });
          return rows.map(wrap);
        },
        destroy: async ({ filter = {} } = {}) => {
          let removed = 0;
          for (let i = list.length - 1; i >= 0; i -= 1) {
            if (match(list[i], filter)) { list.splice(i, 1); removed += 1; }
          }
          return removed;
        },
      };
    },
  };

  return db;
}

function makeResourceCtx(db, { userId = 1, username = 'root-admin', role = 'root', orgId = 'org-a', params = {}, body = {}, resources = {} } = {}) {
  return {
    db,
    method: 'POST',
    headers: { 'x-dx-organization': orgId },
    state: {
      currentUser: { id: userId, username, organizationId: orgId },
      currentRole: role,
      defaultOrgId: orgId,
    },
    action: { params },
    request: { body },
    app: {
      db,
      resourceManager: {
        getResource: (name) => resources[name] || null,
      },
    },
  };
}

function makeMockPlatformResources(db) {
  const mkRes = (handlers) => {
    const map = new Map();
    for (const [k, fn] of Object.entries(handlers)) {
      map.set(k, {
        handler: async (ctx, next) => {
          ctx.body = await fn(ctx);
          if (typeof next === 'function') await next();
        },
      });
    }
    return { actions: map };
  };
  return {
    dxosForms: mkRes({
      list: async (ctx) => ({ items: await db.getRepository('latticePublicForms').find({ filter: { organizationId: ctx.action.params.organizationId || 'org-a' } }) }),
      get: async (ctx) => ({ item: await db.getRepository('latticePublicForms').findOne({ filter: { slug: ctx.action.params.slug } }) }),
      save: async (ctx) => {
        const vals = ctx.action.params.values || {};
        const repo = db.getRepository('latticePublicForms');
        const existing = await repo.findOne({ filter: { slug: vals.slug, organizationId: vals.organizationId || 'org-a' } });
        if (existing) return existing.update(vals);
        return repo.create({ values: { active: true, ...vals } });
      },
      delete: async (ctx) => {
        await db.getRepository('latticePublicForms').destroy({ filter: { slug: ctx.action.params.slug } });
        return { deleted: true };
      },
      listSubmissions: async () => ({ items: [] }),
    }),
    dxosApprovals: mkRes({
      listPolicies: async (ctx) => ({ items: await db.getRepository('latticeApprovalPolicies').find({ filter: { organizationId: ctx.action.params.organizationId || 'org-a' } }) }),
      savePolicy: async (ctx) => {
        const vals = ctx.action.params.values || {};
        return db.getRepository('latticeApprovalPolicies').create({ values: vals });
      },
      deletePolicy: async (ctx) => {
        await db.getRepository('latticeApprovalPolicies').destroy({ filter: { policyKey: ctx.action.params.policyKey } });
        return { deleted: true };
      },
      evaluateSlaNow: async () => ({ checked: 0, escalated: 0 }),
    }),
    dxosDelegations: mkRes({
      list: async (ctx) => ({ items: await db.getRepository('latticeDelegations').find({ filter: { organizationId: ctx.action.params.organizationId || 'org-a' } }) }),
      create: async (ctx) => {
        const vals = ctx.action.params.values || {};
        return db.getRepository('latticeDelegations').create({ values: { status: 'active', ...vals } });
      },
      revoke: async (ctx) => {
        await db.getRepository('latticeDelegations').update({ filterByTk: ctx.action.params.id, values: { status: 'revoked' } });
        return { revoked: true };
      },
    }),
    dxosBroker: mkRes({
      listDevices: async () => ({ items: await db.getRepository('latticeMqttDevices').find() }),
      provisionDevice: async (ctx) => {
        const vals = ctx.action.params.values || {};
        const row = await db.getRepository('latticeMqttDevices').create({ values: vals });
        return { device: row, mqttPassword: 'RAW_MQTT_SECRET_PASSWORD_123', credentials: { mqttPassword: 'RAW_MQTT_SECRET_PASSWORD_123' } };
      },
      revokeDevice: async () => ({ revoked: true }),
      orionListSubscriptions: async () => ({ items: await db.getRepository('latticeOrionSubscriptions').find() }),
      orionCreateSubscription: async (ctx) => db.getRepository('latticeOrionSubscriptions').create({ values: ctx.action.params.values || {} }),
      orionToggleSubscription: async (ctx) => ({ toggled: true, active: Boolean(ctx.action.params.values?.active) }),
      orionDeleteSubscription: async () => ({ deleted: true }),
    }),
    dxosEvents: mkRes({
      listSubscriptions: async () => ({ items: await db.getRepository('latticeWebhookSubscriptions').find() }),
      saveSubscription: async (ctx) => db.getRepository('latticeWebhookSubscriptions').create({ values: ctx.action.params.values || {} }),
      toggleSubscription: async (ctx) => ({ toggled: true, active: Boolean(ctx.action.params.values?.active) }),
      deleteSubscription: async () => ({ deleted: true }),
      replayDlq: async () => ({ replayed: 0 }),
    }),
    dxosNotify: mkRes({
      channels: async () => ({ supportedChannels: ['smtp', 'telegram', 'slack', 'webhook', 'zalo_oa'], items: [] }),
      testSend: async (ctx) => ({ ok: true, dryRun: Boolean(ctx.action.params.values?.dryRun), channel: ctx.action.params.values?.channel || 'telegram' }),
    }),
    dxosDataGov: mkRes({
      freezeSnapshot: async (ctx) => db.getRepository('latticeFrozenSnapshots').create({ values: ctx.action.params.values || {} }),
      listSnapshots: async () => ({ items: await db.getRepository('latticeFrozenSnapshots').find() }),
    }),
    dxosStudio: mkRes({
      listBusinessPacks: async () => ({ items: [{ packKey: 'cmms-maintenance' }, { packKey: 'coldchain-partner-settlement' }] }),
      installBusinessPack: async (ctx) => {
        if (ctx.state?.currentRole !== 'root') {
          throw Object.assign(new Error('Root required'), { status: 403, code: 'DXOS_ROOT_REQUIRED' });
        }
        return { installed: true, packKey: ctx.action.params.values?.packKey };
      },
    }),
  };
}

test('R1 Unified Tools (23) and dxos-architect / dxos-coordinator Starter Profile Contracts', async () => {
  assert.equal(ADMIN_BUILDER_TOOL_NAMES.length, 12, 'ADMIN_BUILDER_TOOL_NAMES must have 12 tools');
  assert.ok(ADMIN_BUILDER_TOOL_NAMES.includes('dxos_configure_platform'));
  assert.equal(OPERATIONAL_TOOL_NAMES.length, 7);
  assert.equal(MEMORY_TOOL_NAMES.length, 3);

  const tools = createDxosTools();
  assert.equal(tools.length, 23, 'createDxosTools must export 23 Unified Tools (incl. dxos_get_playbook & dxos_export_report)');
  const configTool = tools.find((t) => t.definition.name === 'dxos_configure_platform');
  assert.ok(configTool, 'dxos_configure_platform must be registered');
  assert.equal(configTool.adminOnly, true);

  assert.equal(STARTER_AI_BLUEPRINTS.length, 7, 'All 7 STARTER_AI_BLUEPRINTS must be preserved');

  const architect = STARTER_AI_BLUEPRINTS.find((b) => b.username === 'dxos-architect');
  assert.ok(architect);
  assert.equal(architect.nickname, 'Trợ lý DX-OS · All-in-One');
  assert.deepEqual(architect.portalBindings, ['*']);
  assert.deepEqual(architect.allowedRoles, ['root', 'admin', 'ldx_admin']);
  for (const tool of tools) {
    const toolName = tool.definition.name;
    const mode = architect.toolPermissions?.[toolName];
    assert.ok(VALID_MODES.has(mode) && mode !== 'OFF', `dxos-architect must enable ${toolName} with ALLOW/ASK (got ${mode})`);
    assert.notEqual(mode, 'AUTO', 'Mode must never be AUTO');
  }

  const coordinator = STARTER_AI_BLUEPRINTS.find((b) => b.username === 'dxos-coordinator');
  assert.ok(coordinator);
  assert.equal(coordinator.toolPermissions?.dxos_get_playbook, 'ALLOW');
  assert.equal(coordinator.toolPermissions?.dxos_export_report, 'ALLOW');
  const coordToolCount = Object.values(coordinator.toolPermissions || {}).filter((m) => m === 'ALLOW' || m === 'ASK').length;
  assert.equal(coordToolCount, 11, 'dxos-coordinator must have 11 operational + memory + playbook tools');
  for (const adminTool of ADMIN_BUILDER_TOOL_NAMES) {
    assert.equal(coordinator.toolPermissions?.[adminTool], undefined, `dxos-coordinator must NOT have ${adminTool}`);
  }

  const optionalStarters = STARTER_AI_BLUEPRINTS.filter((b) => b.isStarterOptional === true);
  assert.equal(optionalStarters.length, 5, 'The 5 departmental starter personas must be tagged isStarterOptional: true');

  // Negative RBAC: non-admin invoking dxos_configure_platform -> 403
  const db = makePlatformDb();
  const empCtx = makeResourceCtx(db, { userId: 2, username: 'emp-a', role: 'ldx_employee', orgId: 'org-a' });
  await assert.rejects(
    () => configTool.invoke(empCtx, { action: 'form_list' }),
    (err) => err?.status === 403,
  );

  // MCP Gateway also returns 403 for authenticated non-admin calling dxos_configure_platform
  const mcp = createMcpGatewayMiddleware({
    db,
    tools,
    itOtTools: [],
    authResolver: async (token) => {
      if (token === 'emp-token') return { currentUser: { id: 2, username: 'emp-a', organizationId: 'org-a' }, currentRoles: ['ldx_employee'] };
      return null;
    },
  });
  let statusCode = 200;
  let bodyPayload = null;
  const mcpCtx = {
    method: 'POST',
    path: '/api/dxos-mcp',
    headers: { authorization: 'Bearer emp-token', 'x-dx-organization': 'org-a' },
    state: { currentUser: { id: 2, username: 'emp-a', organizationId: 'org-a' }, currentRole: 'ldx_employee' },
    request: {
      path: '/api/dxos-mcp',
      headers: { authorization: 'Bearer emp-token', 'x-dx-organization': 'org-a' },
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'dxos_configure_platform', arguments: { action: 'form_list' } } },
    },
    set status(v) { statusCode = v; },
    get status() { return statusCode; },
    set body(v) { bodyPayload = v; },
    get body() { return bodyPayload; },
  };
  await mcp(mcpCtx, async () => {});
  assert.equal(statusCode, 200);
  assert.equal(bodyPayload?.error?.code, -32003, `Expected JSON-RPC -32003 forbidden on MCP dxos_configure_platform for non-admin, got ${JSON.stringify(bodyPayload)}`);
});

test('R1 Default Picker, aiEmployees:listByUser Filtering, and ?includeStarterPersonas=true', async () => {
  const db = makePlatformDb();
  await ensureDefaultAiWorkforce(db, { defaultOrganizationId: 'org-a', forceUpdate: true });

  // Create a custom personalized non-admin agent
  const actions = createDxosAiActions(db);
  const saveCtx = makeResourceCtx(db, {
    userId: 1,
    username: 'root-admin',
    role: 'root',
    orgId: 'org-a',
    body: {
      values: {
        username: 'thu-ky-rieng',
        nickname: 'Trợ lý Thư ký riêng',
        allowedRoles: ['ldx_employee', 'ldx_manager'],
        portalBindings: ['*'],
        toolPermissions: { dxos_my_workflow_tasks: 'ALLOW', dxos_search_enterprise_context: 'ALLOW' },
        enabled: true,
      },
    },
  });
  await actions.saveProfile(saveCtx);

  // 1. Admin default portalAgents -> dxos-architect + thu-ky-rieng ONLY (no coordinator, no 5 optional starters)
  const adminAgentsCtx = makeResourceCtx(db, { userId: 1, username: 'root-admin', role: 'root', orgId: 'org-a', params: { portalSlug: 'services' } });
  await actions.portalAgents(adminAgentsCtx);
  const adminNames = (adminAgentsCtx.body?.employees || []).map((e) => e.username);
  assert.ok(adminNames.includes('dxos-architect'), 'Admin default picker must include dxos-architect');
  assert.ok(adminNames.includes('thu-ky-rieng'), 'Admin default picker must include custom enabled agent');
  assert.equal(adminNames.includes('dxos-coordinator'), false, 'Admin default picker must hide dxos-coordinator');
  for (const opt of ['dxos-ops', 'dxos-logistics', 'dxos-workspace', 'dxos-operator', 'dxos-analyst']) {
    assert.equal(adminNames.includes(opt), false, `Admin default picker must hide optional starter ${opt}`);
  }

  // 2. Employee default portalAgents -> dxos-coordinator + thu-ky-rieng ONLY (no architect, no 5 optional starters)
  const empAgentsCtx = makeResourceCtx(db, { userId: 2, username: 'emp-a', role: 'ldx_employee', orgId: 'org-a', params: { portalSlug: 'services' } });
  await actions.portalAgents(empAgentsCtx);
  const empNames = (empAgentsCtx.body?.employees || []).map((e) => e.username);
  assert.ok(empNames.includes('dxos-coordinator'), 'Employee default picker must include dxos-coordinator');
  assert.ok(empNames.includes('thu-ky-rieng'), 'Employee default picker must include permitted custom agent');
  assert.equal(empNames.includes('dxos-architect'), false, 'Employee default picker must hide dxos-architect');
  for (const opt of ['dxos-ops', 'dxos-logistics', 'dxos-workspace', 'dxos-operator', 'dxos-analyst']) {
    assert.equal(empNames.includes(opt), false, `Employee default picker must hide optional starter ${opt}`);
  }

  // 3. ?includeStarterPersonas=true exposes optional starters (without portalSlug filter so ops & analyst are both returned)
  const optCtx = makeResourceCtx(db, { userId: 1, username: 'root-admin', role: 'root', orgId: 'org-a', params: { includeStarterPersonas: 'true' } });
  await actions.portalAgents(optCtx);
  const allNames = (optCtx.body?.employees || []).map((e) => e.username);
  assert.ok(allNames.includes('dxos-ops') && allNames.includes('dxos-analyst'), 'includeStarterPersonas=true must reveal starter personas');

  // 4. NocoBase aiEmployees native sync hides optional starters & excludes root/admin from coordinator
  const opsEmp = db.stores.aiEmployees.find((e) => e.username === 'dxos-ops');
  assert.equal(opsEmp?.enabled, false, 'Optional starter aiEmployees record should default to enabled: false');
  const coordRoles = db.stores.rolesAiEmployees.filter((r) => r.aiEmployee === 'dxos-coordinator').map((r) => r.roleName);
  assert.equal(coordRoles.includes('root') || coordRoles.includes('admin'), false, 'dxos-coordinator native role bindings must exclude root/admin');

  // 5. pickDefaultPortalEmployee frontend helper
  const adminPicked = pickDefaultPortalEmployee(
    [{ username: 'thu-ky-rieng' }, { username: 'dxos-architect' }],
    { isAdmin: true, portalSlug: 'logistics' },
  );
  assert.equal(adminPicked?.username, 'dxos-architect');
  const empPicked = pickDefaultPortalEmployee(
    [{ username: 'dxos-architect' }, { username: 'thu-ky-rieng' }, { username: 'dxos-coordinator' }],
    { isAdmin: false, portalSlug: 'logistics' },
  );
  assert.equal(empPicked?.username, 'dxos-coordinator');

  // 6. Native aiEmployees:listByUser middleware in index.js
  const origLoad = Module._load;
  let capturedUse = [];
  class MockPlugin {
    constructor(app) { this.app = app; this.db = app?.db; }
  }
  Module._load = function (req, parent, isMain) {
    if (req === '@nocobase/server') {
      return { Plugin: MockPlugin, Gateway: { registerRequestHandler() {}, unregisterRequestHandler() {} } };
    }
    if (req === '@nocobase/database') return { defineCollection: (d) => d };
    return origLoad.call(this, req, parent, isMain);
  };
  try {
    delete require.cache[require.resolve('../src/server/index.js')];
    const DxosAiPlugin = require('../src/server/index.js');
    const mockApp = {
      db,
      use() {},
      acl: { allow() {}, registerSnippet() {} },
      resourceManager: {
        use(mw) { capturedUse.push(mw); },
        define() {},
      },
      aiTools: { register() {} },
    };
    const plugin = new DxosAiPlugin(mockApp);
    await plugin.load();
    assert.ok(capturedUse.length >= 1, 'DxosAiPlugin must register resourceManager middleware for aiEmployees:listByUser');

    const nativeListCtx = {
      db,
      action: { resourceName: 'aiEmployees', actionName: 'listByUser', params: {} },
      request: { query: {} },
      state: { currentUser: { id: 1, username: 'root-admin', organizationId: 'org-a' }, currentRole: 'root' },
      body: [
        { username: 'dxos-coordinator', enabled: true },
        { username: 'dxos-ops', enabled: true },
        { username: 'dxos-architect', enabled: true },
        { username: 'thu-ky-rieng', enabled: true },
      ],
    };
    for (const mw of capturedUse) {
      await mw(nativeListCtx, async () => {});
    }
    const filteredList = (Array.isArray(nativeListCtx.body) ? nativeListCtx.body : nativeListCtx.body?.rows || []).map((r) => r.username);
    assert.deepEqual(filteredList, ['dxos-architect', 'thu-ky-rieng']);
  } finally {
    Module._load = origLoad;
  }
});

test('R2 dxos_configure_platform covers all 5 subsystem groups with Zero-Trust, dryRun, RLS, and Role Lock', async () => {
  const db = makePlatformDb();
  const resources = makeMockPlatformResources(db);
  const tools = createDxosTools();
  const configTool = tools.find((t) => t.definition.name === 'dxos_configure_platform');
  const rootCtx = makeResourceCtx(db, { userId: 1, username: 'root-admin', role: 'root', orgId: 'org-a', resources });

  // dryRun does not mutate DB
  const dryRes = await configTool.invoke(rootCtx, {
    action: 'form_save',
    dryRun: true,
    slug: 'dry-form-1',
    title: 'Dry Form',
    targetCollection: 'latticeServiceTickets',
    fields: ['title', 'description'],
  });
  assert.equal(dryRes.dryRun, true);
  assert.equal(db.stores.latticePublicForms.length, 0, 'dryRun must not persist to DB');

  // Group 1: Public Form save + toggle + protected collection block
  const formRes = await configTool.invoke(rootCtx, {
    action: 'form_save',
    slug: 'khieu-nai-nhanh',
    title: 'Phiếu Khiếu nại',
    targetCollection: 'latticeServiceTickets',
    fields: ['title', 'priority'],
    defaults: { priority: 'high' },
    enabled: true,
    requireToken: false,
  });
  assert.ok(formRes);
  assert.equal(db.stores.latticePublicForms.length, 1);
  assert.deepEqual(db.stores.latticePublicForms[0].allowedFieldsJson, ['title', 'priority']);
  assert.equal(db.stores.latticePublicForms[0].active, true);

  await assert.rejects(
    () => configTool.invoke(rootCtx, { action: 'form_save', slug: 'bad-form', title: 'Bad', targetCollection: 'users', fields: ['password'] }),
    (err) => err?.status === 403,
  );

  // Group 2: M-of-N Approval Policy + Role Delegation (latticeDelegations)
  const appRes = await configTool.invoke(rootCtx, {
    action: 'approval_save_policy',
    policyKey: 'cold-2-of-3',
    name: 'Duyệt xuất kho 2-of-3',
    targetCollection: 'latticeOrders',
    approvalMode: 'parallel_m_of_n',
    requiredApprovals: 2,
    approverRoles: ['ldx_manager', 'ldx_admin', 'ldx_director'],
    slaHours: 4,
  });
  assert.ok(appRes);
  assert.equal(db.stores.latticeApprovalPolicies[0].slaMinutes, 240);

  await assert.rejects(
    () => configTool.invoke(rootCtx, {
      action: 'approval_save_policy',
      policyKey: 'bad-self',
      targetCollection: 'latticeOrders',
      approvalMode: 'parallel_m_of_n',
      requiredApprovals: 1,
      approverRoles: ['ldx_manager'],
      allowSelfApproval: true,
    }),
    (err) => err?.status === 400 || err?.status === 403,
  );

  const delRes = await configTool.invoke(rootCtx, {
    action: 'delegation_create',
    delegateUsername: 'mgr-a',
    roleName: 'ldx_manager',
    endsAt: new Date(Date.now() + 86400_000).toISOString(),
    reason: 'Nghỉ phép',
  });
  assert.ok(delRes);
  assert.equal(db.stores.latticeDelegations[0].delegateUserId, 3);

  await assert.rejects(
    () => configTool.invoke(rootCtx, {
      action: 'delegation_create',
      delegateUsername: 'mgr-a',
      roleName: 'root',
      endsAt: new Date(Date.now() + 86400_000).toISOString(),
    }),
    (err) => err?.status === 403 || err?.status === 400,
  );

  // Group 3: IIoT Broker Device (MUST strip mqttPassword) & Orion-LD Subscription + SSRF block
  const brokerRes = await configTool.invoke(rootCtx, {
    action: 'broker_provision_device',
    deviceKey: 'sensor-zone-a1',
    mqttClientId: 'mqtt-zone-a1',
  });
  assert.equal(brokerRes.credentialsRedacted, true);
  assert.equal(JSON.stringify(brokerRes).includes('RAW_MQTT_SECRET_PASSWORD_123'), false, 'mqttPassword must be stripped from tool output');
  const brokerAudit = JSON.stringify(db.stores.latticeAiAuditLogs);
  assert.equal(brokerAudit.includes('RAW_MQTT_SECRET_PASSWORD_123'), false, 'mqttPassword must never be logged to audit');

  await assert.rejects(
    () => configTool.invoke(rootCtx, {
      action: 'broker_create_orion_subscription',
      subscriptionKey: 'ssrf-sub',
      entityType: 'ColdChamber',
      callbackUrl: 'http://169.254.169.254/latest/meta-data',
    }),
    (err) => err?.status === 400 || err?.status === 403,
  );

  // Group 4: Business Packs, Event Subscriptions (resolves connectorKey without reading secret), Notify, Cold Snapshots
  const packRes = await configTool.invoke(rootCtx, { action: 'pack_install', packKey: 'cmms-maintenance' });
  assert.equal(packRes.installed, true);

  const nonRootAdminCtx = makeResourceCtx(db, { userId: 4, username: 'adm-b', role: 'ldx_admin', orgId: 'org-b', resources });
  await assert.rejects(
    () => configTool.invoke(nonRootAdminCtx, { action: 'pack_install', packKey: 'cmms-maintenance' }),
    (err) => err?.status === 403,
  );

  const subRes = await configTool.invoke(rootCtx, {
    action: 'event_save_subscription',
    subscriptionKey: 'sub-tg-alarm',
    connectorKey: 'tg-ops',
    eventType: 'alarm.triggered',
    enabled: true,
  });
  assert.ok(subRes);
  assert.equal(JSON.stringify(subRes).includes('ENCRYPTED_SECRET_NEVER_EXPOSE'), false);

  const snapRes = await configTool.invoke(rootCtx, {
    action: 'snapshot_freeze',
    collectionName: 'latticeOrders',
    reason: 'Chốt sổ cuối ngày',
  });
  assert.ok(snapRes);

  // Group 5: Custom Personalized AI Employee + auto-bind quick-deepseek + enforceProfileRoleLock + protected delete 403
  const aiSaveRes = await configTool.invoke(rootCtx, {
    action: 'ai_save_profile',
    username: 'tro-ly-thu-ky',
    nickname: 'Trợ lý Thư ký riêng',
    description: 'Quản lý lịch họp, tác vụ và ghi chú P.A.R.A.',
    allowedRoles: ['ldx_employee'],
    toolPermissions: { dxos_my_workflow_tasks: 'ALLOW', dxos_search_enterprise_context: 'ALLOW' },
  });
  const savedProfile = aiSaveRes.profile || db.stores.latticeAiProfiles.find((p) => p.username === 'tro-ly-thu-ky');
  assert.ok(savedProfile);
  assert.equal(savedProfile.llmService, 'quick-deepseek', 'Auto-bind must override local-9router with active quick-deepseek');
  assert.equal(savedProfile.bio, 'Quản lý lịch họp, tác vụ và ghi chú P.A.R.A.');

  // enforceProfileRoleLock if admin tool is granted
  const lockedSave = await configTool.invoke(rootCtx, {
    action: 'ai_save_profile',
    username: 'custom-admin-helper',
    nickname: 'Helper',
    allowedRoles: ['ldx_employee'],
    toolPermissions: { dxos_configure_platform: 'ASK' },
  });
  const lockedRow = lockedSave.profile || db.stores.latticeAiProfiles.find((p) => p.username === 'custom-admin-helper');
  assert.equal(lockedRow.isAdminBuilder, true);
  assert.deepEqual(lockedRow.allowedRoles, ['root', 'admin', 'ldx_admin']);

  // Protected profile delete -> 403
  await assert.rejects(
    () => configTool.invoke(rootCtx, { action: 'ai_delete_profile', username: 'dxos-architect' }),
    (err) => err?.status === 403,
  );
  await assert.rejects(
    () => configTool.invoke(rootCtx, { action: 'ai_delete_profile', username: 'dxos-coordinator' }),
    (err) => err?.status === 403,
  );

  // Cross-org 403 for non-root
  await assert.rejects(
    () => configTool.invoke(nonRootAdminCtx, { action: 'form_list', organizationId: 'org-a' }),
    (err) => err?.status === 403,
  );

  // Zero-Trust: prototype pollution blocked & PKI private keys never returned
  await assert.rejects(
    () => configTool.invoke(rootCtx, JSON.parse('{"action":"form_save","__proto__":{"polluted":true}}')),
    (err) => err?.status === 400 || err?.status === 403,
  );
  assert.equal(JSON.stringify(db.stores.latticeAiAuditLogs).includes('SUPERSECRET'), false);
});

test('R3 Automation Routing defaults to LatticeFlow v2 and returns friendly Vietnamese setupUrl + draftGraph when connector is offline or unconfigured', async () => {
  const { runDraftAutomation } = require('../src/server/ai-builder-flow');
  const db = makePlatformDb();
  // Remove connectors so Telegram & Google Sheets are unconfigured
  db.stores.latticeConnectors.length = 0;

  const ctx = makeResourceCtx(db, { userId: 1, username: 'root-admin', role: 'root', orgId: 'org-a' });
  const deps = {
    val: (r, k) => (typeof r?.get === 'function' ? r.get(k) : r?.[k]),
    failTool: (code, status, msg) => Object.assign(new Error(msg), { code, status }),
    hasRes: () => false,
    invokeResourceAction: async () => null,
  };

  // 1. Scheduled daily Telegram prompt with no telegram connector -> LatticeFlow v2 draft + setupUrl guidance
  const tgDraft = await runDraftAutomation(
    ctx,
    db,
    { organizationId: 'org-a', isAdmin: true },
    { prompt: 'Đúng 8h sáng mỗi ngày gửi thông báo nội bộ lên Telegram' },
    deps,
  );
  assert.equal(tgDraft.setupUrl, '/admin/settings/workflow/connectors');
  assert.equal(tgDraft.fallbackMode, 'lattice_flow_v2');
  assert.ok(Array.isArray(tgDraft.missingConnectors) && tgDraft.missingConnectors.includes('telegram'));
  assert.ok(String(tgDraft.guidance || tgDraft.friendlyMessage || '').includes('/admin/settings/workflow/connectors'));
  assert.ok(tgDraft.draftRule || tgDraft.draftGraph, 'Must provide LatticeFlow v2 draft fallback');
  const graph = tgDraft.draftGraph || tgDraft.draftRule?.graphJson;
  assert.ok(graph && Array.isArray(graph.nodes) && graph.nodes.length >= 2);
  const cronNode = graph.nodes.find((n) => n.type === 'trigger.schedule');
  assert.ok(cronNode, 'Daily 8am prompt must synthesize trigger.schedule');
  assert.equal(cronNode.config?.timezone, 'Asia/Ho_Chi_Minh');

  // 2. Unconfigured Google Sheets connector -> structured guidance + LatticeFlow v2 fallback (not raw ECONNREFUSED/404 crash)
  const sheetsOfflineDraft = await runDraftAutomation(
    ctx,
    db,
    { organizationId: 'org-a', isAdmin: true },
    { prompt: 'Đồng bộ sự cố kho lạnh lên Google Sheets' },
    deps,
  );
  assert.equal(sheetsOfflineDraft.setupUrl, '/admin/settings/workflow/connectors');
  assert.equal(sheetsOfflineDraft.fallbackMode, 'lattice_flow_v2');
  assert.ok(Array.isArray(sheetsOfflineDraft.missingConnectors) && sheetsOfflineDraft.missingConnectors.includes('google_sheets_oauth2'));
  assert.ok(sheetsOfflineDraft.draftRule || sheetsOfflineDraft.draftGraph);

  // 3. End-to-end tool schema validation & invocation via dxos_configure_workflow.invoke(ctx, ...)
  const tools = createDxosTools();
  const wfTool = tools.find((t) => t.definition.name === 'dxos_configure_workflow');
  assert.ok(wfTool, 'dxos_configure_workflow must be registered');
  const toolDraftRes = await wfTool.invoke(ctx, {
    operation: 'draftAutomation',
    prompt: 'Khi có sự cố kho lạnh thì báo khẩn cấp ngay qua Telegram',
  });
  assert.equal(toolDraftRes.setupUrl, '/admin/settings/workflow/connectors');
  assert.equal(toolDraftRes.fallbackMode, 'lattice_flow_v2');
  assert.ok(Array.isArray(toolDraftRes.missingConnectors) && toolDraftRes.missingConnectors.includes('telegram'));
  assert.ok(toolDraftRes.draftRule || toolDraftRes.draftGraph, 'dxos_configure_workflow.invoke must return draft fallback');
});

test('Regression: dxos_configure_platform blocks IPv6 ULA/NAT64/6to4 & 0.0.0.0/8 SSRF URLs on Orion & Event subscriptions', async () => {
  const db = makePlatformDb();
  const resources = makeMockPlatformResources(db);
  const tools = createDxosTools();
  const configTool = tools.find((t) => t.definition.name === 'dxos_configure_platform');
  const rootCtx = makeResourceCtx(db, { userId: 1, username: 'root-admin', role: 'root', orgId: 'org-a', resources });

  const ssrfVectors = [
    'http://[fd12:3456:789a::1]/hook',
    'http://[fc01::1]/hook',
    'http://[64:ff9b::127.0.0.1]/hook',
    'http://[2002:7f00:0001::1]/hook',
    'http://0.1.2.3/hook',
  ];
  for (const badUrl of ssrfVectors) {
    await assert.rejects(
      () => configTool.invoke(rootCtx, {
        action: 'broker_create_orion_subscription',
        subscriptionKey: 'ssrf-v6',
        entityType: 'Asset',
        notificationUrl: badUrl,
        dryRun: true,
      }),
      (err) => err?.code === 'CONNECTOR_URL_UNSAFE' && err?.status === 400,
      `broker_create_orion_subscription must block SSRF vector ${badUrl}`,
    );
    await assert.rejects(
      () => configTool.invoke(rootCtx, {
        action: 'event_save_subscription',
        subscriptionKey: 'evt-ssrf-v6',
        targetUrl: badUrl,
        dryRun: true,
      }),
      (err) => err?.code === 'CONNECTOR_URL_UNSAFE' && err?.status === 400,
      `event_save_subscription must block SSRF vector ${badUrl}`,
    );
  }
});

test('Regression: approval_save_policy validates per-tier escalateToRole and slaMinutes bounds', async () => {
  const db = makePlatformDb();
  const resources = makeMockPlatformResources(db);
  const tools = createDxosTools();
  const configTool = tools.find((t) => t.definition.name === 'dxos_configure_platform');
  const rootCtx = makeResourceCtx(db, { userId: 1, username: 'root-admin', role: 'root', orgId: 'org-a', resources });

  await assert.rejects(
    () => configTool.invoke(rootCtx, {
      action: 'approval_save_policy',
      policyKey: 'tier-escalate-root',
      targetCollection: 'latticeOrders',
      tiers: [{ approverRoles: ['ldx_manager'], escalateToRole: 'root' }],
      dryRun: true,
    }),
    (err) => err?.status === 400 || err?.status === 403,
    'tiers[].escalateToRole=root must be rejected',
  );

  await assert.rejects(
    () => configTool.invoke(rootCtx, {
      action: 'approval_save_policy',
      policyKey: 'tier-negative-sla',
      targetCollection: 'latticeOrders',
      tiers: [{ approverRoles: ['ldx_manager'], slaMinutes: -10 }],
      dryRun: true,
    }),
    (err) => err?.status === 400,
    'tiers[].slaMinutes=-10 must be rejected',
  );
});

test('Regression: filterPortalEmployees hides optional starter personas for non-admin even when isStarterOptional flag is omitted', () => {
  const { filterPortalEmployees } = require('../src/client/portal-agent-launcher');
  const nativeRows = [
    { username: 'dxos-architect', enabled: true },
    { username: 'dxos-coordinator', enabled: true },
    { username: 'dxos-ops', enabled: true },
    { username: 'dxos-logistics', enabled: true },
    { username: 'dxos-workspace', enabled: true },
    { username: 'dxos-operator', enabled: true },
    { username: 'dxos-analyst', enabled: true },
    { username: 'thu-ky-rieng', enabled: true },
  ];
  const visible = filterPortalEmployees(nativeRows, { isAdmin: false, includeStarterPersonas: false }).map((e) => e.username);
  assert.deepEqual(visible, ['dxos-coordinator', 'thu-ky-rieng']);
});

test('Regression: NL router args for dxos_configure_platform and 2-tier dxos_configure_workflow pass tool.validateArgs', () => {
  const { parseVietnameseNaturalIntent } = require('../src/server/ai-nl-router');
  const tools = createDxosTools();
  const byName = new Map(tools.map((t) => [t.definition.name, t]));

  const prompts = [
    'Tạo biểu mẫu công khai public form tiếp nhận sự cố trên /v/form/bao-cao-su-co',
    'Thiết lập quy trình phê duyệt đa cấp song song M-of-N cần 2 trên 3 quản lý duyệt',
    'Tạo subscription FIWARE Orion-LD theo dõi nhiệt độ phòng lạnh gửi về https://telemetry.example.com/hook',
    'Tạo trợ lý Thư ký riêng chỉ đọc lịch họp, việc cần làm và gửi thông báo Telegram',
    'Đúng 8h sáng mỗi ngày gửi thông báo nội bộ lên Telegram',
    'Khi có sự cố kho lạnh thì báo khẩn cấp ngay qua Telegram',
    'Dựng luồng tự động đồng bộ đơn hàng sang Google Drive và Zalo OA qua LatticeFlow v2',
  ];

  for (const prompt of prompts) {
    const intent = parseVietnameseNaturalIntent(prompt, { isAdmin: true, portalSlug: 'incidents' });
    assert.equal(intent.refused, false, `Expected non-refused intent for: ${prompt}`);
    const tool = byName.get(intent.toolName);
    assert.ok(tool, `Missing tool ${intent.toolName}`);
    const checked = tool.validateArgs(intent.args);
    assert.equal(checked.ok, true, `validateArgs failed for "${prompt}" (${intent.toolName}): ${checked.error}`);
  }
});

test('Regression: runDraftAutomation preserves AUTOMATION_AI_REFUSED on security validationErrors and rejects SSRF prompts instead of falling back', async () => {
  const { runDraftAutomation } = require('../src/server/ai-builder-flow');
  const db = makePlatformDb();
  const deps = {
    val: (r, k) => (typeof r?.get === 'function' ? r.get(k) : r?.[k]),
    failTool: (code, status, msg) => Object.assign(new Error(msg), { code, status }),
    hasRes: (ctx, name) => ctx?.app?.resourceManager?.getResource?.(name) || null,
    invokeResourceAction: async (ctx, resName, actionName, opts) => ctx.app.resourceManager.getResource(resName).actions[actionName](opts),
    SYSTEM_PROTECTED_COLLECTIONS: new Set(['users', 'roles', 'latticeConnectors', 'latticePkiKeys']),
  };

  // 1. dxosAutomations:aiAssist returns security validationErrors alongside 'LLM output failed DAG validation'
  const secCtx = {
    app: {
      resourceManager: {
        isDefined: (n) => n === 'dxosAutomations',
        getResource: () => ({
          actions: {
            aiAssist: async () => ({
              ok: false,
              code: 'LLM_OUTPUT_INVALID',
              error: 'LLM output failed DAG validation',
              validationErrors: [{ code: 'SSRF_BLOCKED', message: '169.254.169.254' }],
            }),
          },
        }),
      },
    },
  };
  await assert.rejects(
    () => runDraftAutomation(
      secCtx,
      db,
      { organizationId: 'org-a', isAdmin: true },
      { prompt: 'Đúng 8h sáng mỗi ngày gửi thông báo lên Telegram' },
      deps,
    ),
    (err) => err?.code === 'AUTOMATION_AI_REFUSED' && err?.status === 400,
    'Security validationErrors from aiAssist must throw AUTOMATION_AI_REFUSED (400) and never fall back to LatticeFlow v2',
  );

  // 2. Direct SSRF URL in prompt must be rejected with AUTOMATION_AI_REFUSED (400) before fallback
  await assert.rejects(
    () => runDraftAutomation(
      makeResourceCtx(db, { userId: 1, username: 'root-admin', role: 'root', orgId: 'org-a' }),
      db,
      { organizationId: 'org-a', isAdmin: true },
      { prompt: 'Khi có sự cố gửi webhook về http://169.254.169.254/latest/meta-data' },
      deps,
    ),
    (err) => err?.code === 'AUTOMATION_AI_REFUSED' && err?.status === 400,
    'SSRF URL inside runDraftAutomation prompt must throw AUTOMATION_AI_REFUSED (400)',
  );
});

test('Regression: dxos_configure_platform blocks non-allowlisted single-label internal hosts while allowing default nocobase Orion callback', async () => {
  const db = makePlatformDb();
  const resources = makeMockPlatformResources(db);
  const tools = createDxosTools();
  const configTool = tools.find((t) => t.definition.name === 'dxos_configure_platform');
  const rootCtx = makeResourceCtx(db, { userId: 1, username: 'root-admin', role: 'root', orgId: 'org-a', resources });

  for (const internalUrl of [
    'http://redis:6379/hook',
    'http://valkey:6379/hook',
    'http://postgres:5432/hook',
  ]) {
    await assert.rejects(
      () => configTool.invoke(rootCtx, {
        action: 'broker_create_orion_subscription',
        subscriptionKey: 'orion-internal-block',
        entityType: 'Asset',
        notificationUrl: internalUrl,
        dryRun: true,
      }),
      (err) => err?.code === 'CONNECTOR_URL_UNSAFE' && err?.status === 400,
      `broker_create_orion_subscription must reject non-allowlisted single-label host ${internalUrl}`,
    );
    await assert.rejects(
      () => configTool.invoke(rootCtx, {
        action: 'event_save_subscription',
        subscriptionKey: 'evt-internal-block',
        targetUrl: internalUrl,
        dryRun: true,
      }),
      (err) => err?.code === 'CONNECTOR_URL_UNSAFE' && err?.status === 400,
      `event_save_subscription must reject non-allowlisted single-label host ${internalUrl}`,
    );
  }

  // Omitted callback defaults safely to http://nocobase/api/dxosBroker:orionNotify, and explicit nocobase callback succeeds
  const defaultRes = await configTool.invoke(rootCtx, {
    action: 'broker_create_orion_subscription',
    subscriptionKey: 'orion-default-nocobase',
    entityType: 'ColdChamber',
    dryRun: true,
  });
  assert.equal(defaultRes?.preview?.notificationEndpoint, 'http://nocobase/api/dxosBroker:orionNotify');

  const explicitNocobaseRes = await configTool.invoke(rootCtx, {
    action: 'broker_create_orion_subscription',
    subscriptionKey: 'orion-explicit-nocobase',
    entityType: 'ColdChamber',
    notificationUrl: 'http://nocobase/api/dxosBroker:orionNotify',
    dryRun: true,
  });
  assert.equal(explicitNocobaseRes?.preview?.notificationEndpoint, 'http://nocobase/api/dxosBroker:orionNotify');
});
