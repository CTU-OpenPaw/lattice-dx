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
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..');

function makeRow(obj) {
  return {
    ...obj,
    get: (k) => obj[k],
    set: (k, v) => { obj[k] = v; },
    toJSON: () => ({ ...obj }),
    async update(patch = {}) { Object.assign(obj, patch); return this; },
  };
}

function matchFilter(row, filter = {}) {
  if (!filter || typeof filter !== 'object') return true;
  for (const [k, cond] of Object.entries(filter)) {
    if (k === '$and' && Array.isArray(cond)) {
      if (!cond.every((sub) => matchFilter(row, sub))) return false;
      continue;
    }
    if (k === '$or' && Array.isArray(cond)) {
      if (!cond.some((sub) => matchFilter(row, sub))) return false;
      continue;
    }
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      if ('$eq' in cond && row[k] !== cond.$eq) return false;
      if ('$in' in cond && !cond.$in.includes(row[k])) return false;
      if ('$gt' in cond && !(Number(row[k]) > Number(cond.$gt))) return false;
      continue;
    }
    if (row[k] !== cond) return false;
  }
  return true;
}

test('R3 Fix #1: AIContextDatasourceManager innerQuery enforces tenant isolation, ESS own-scope, sensitive/cost-margin field stripping, X-Timezone default, and aiConversations.messages ownership', async () => {
  const {
    ensureDefaultTimezoneHeader,
    createAiConversationTimezoneMiddleware,
    createAiConversationScopeMiddleware,
    patchAiContextDatasourceManager,
  } = require(path.join(PLUGIN_ROOT, 'src/server/ai-datasource-guard.js'));

  const store = {
    roles: [
      { name: 'root', allowConfigure: true, snippets: ['*'] },
      { name: 'ldx_export_sales', allowConfigure: false, snippets: [] },
      { name: 'ldx_finance', allowConfigure: false, snippets: [] },
      { name: 'ldx_driver', allowConfigure: false, snippets: [] },
      { name: 'ldx_hr', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 10, roleName: 'ldx_export_sales' },
      { userId: 11, roleName: 'ldx_finance' },
      { userId: 12, roleName: 'ldx_driver' },
      { userId: 13, roleName: 'ldx_hr' },
    ],
    latticeEmployees: [
      { id: 101, userId: 10, organizationId: 'cuulong-aqua', active: true },
      { id: 102, userId: 11, organizationId: 'cuulong-aqua', active: true },
      { id: 103, userId: 12, organizationId: 'cuulong-aqua', active: true },
      { id: 104, userId: 13, organizationId: 'cuulong-aqua', active: true },
    ],
    aiConversations: [
      { id: 1, sessionId: 'sess-sales-1', userId: 10 },
    ],
    latticeCustomExportContracts: [
      { id: 1, organizationId: 'cuulong-aqua', code: 'EXP-CL-2026-001', unitCost: 4.5, grossMargin: 0.28, secret: 'raw-secret-1' },
      { id: 2, organizationId: 'cuulong-agro', code: 'EXP-AG-2026-001', unitCost: 3.1, grossMargin: 0.35, secret: 'raw-secret-2' },
    ],
    latticeCustomPayslips: [
      { id: 1, organizationId: 'cuulong-aqua', requesterId: 103, payslipCode: 'PAY-2026-11-DRV01', netPayVnd: 15000000 },
      { id: 2, organizationId: 'cuulong-aqua', requesterId: 999, payslipCode: 'PAY-2026-11-DRV02', netPayVnd: 16500000 },
      { id: 3, organizationId: 'cuulong-agro', requesterId: 103, payslipCode: 'PAY-2026-11-AGDRV01', netPayVnd: 14000000 },
    ],
    users: [
      { id: 10, username: 'sales1.aqua', passwordHash: 'bcrypt-hash' },
    ],
    dataSourcesRolesResources: [],
  };

  const makeCollectionDef = (name, fieldNames) => ({
    name,
    getField: (f) => (fieldNames.includes(f) ? { options: { name: f, type: 'string' }, isRelationField: () => false } : null),
    getFields: () => fieldNames.map((f) => ({ options: { name: f, type: 'string' }, isRelationField: () => false })),
    repository: {
      find: async ({ fields = fieldNames, filter = {} } = {}) => store[name]
        .filter((r) => matchFilter(r, filter))
        .map((r) => {
          const picked = {};
          for (const f of fields) picked[f] = r[f];
          return picked;
        }),
      count: async ({ filter = {} } = {}) => store[name].filter((r) => matchFilter(r, filter)).length,
    },
  });

  const collectionsMap = new Map([
    ['latticeCustomExportContracts', makeCollectionDef('latticeCustomExportContracts', ['id', 'organizationId', 'code', 'unitCost', 'grossMargin', 'secret'])],
    ['latticeCustomPayslips', makeCollectionDef('latticeCustomPayslips', ['id', 'organizationId', 'requesterId', 'payslipCode', 'netPayVnd'])],
    ['users', makeCollectionDef('users', ['id', 'username', 'passwordHash'])],
  ]);

  const db = {
    getCollection: (name) => collectionsMap.get(name) || null,
    getRepository: (name) => {
      const arr = store[name];
      if (!arr) return null;
      return {
        find: async ({ filter = {}, limit = 50 } = {}) => arr.filter((r) => matchFilter(r, filter)).slice(0, limit).map(makeRow),
        findOne: async ({ filter = {} } = {}) => {
          const hit = arr.find((r) => matchFilter(r, filter));
          return hit ? makeRow(hit) : null;
        },
      };
    },
  };

  class FakeAIContextDatasourceManager {
    constructor(plugin) {
      this.plugin = plugin;
    }
    async innerQuery(ctx, options) {
      const col = collectionsMap.get(options.collectionName);
      if (!col) return { options, total: 0, records: [] };
      const fields = options.fields?.length ? options.fields : col.getFields().map((f) => f.options.name);
      const rows = await col.repository.find({ fields, filter: options.filter });
      const total = await col.repository.count({ filter: options.filter });
      return {
        options: { ...options, fields },
        total,
        records: rows.map((r) => fields.map((f) => ({ name: f, type: 'string', value: r[f] }))),
      };
    }
  }

  const fakePlugin = {
    app: {
      db,
      dataSourceManager: {
        get: () => ({
          collectionManager: { getCollection: (n) => collectionsMap.get(n) || null },
        }),
      },
    },
  };
  assert.equal(patchAiContextDatasourceManager({ ManagerClass: FakeAIContextDatasourceManager, db }), true);
  const mgr = new FakeAIContextDatasourceManager(fakePlugin);

  // 1. Timezone middleware defaults blank/missing X-Timezone to '+07:00'
  const tzMw = createAiConversationTimezoneMiddleware();
  const tzCtx = {
    path: '/api/aiConversations:sendMessages',
    headers: {},
    request: { headers: {} },
    get: (h) => tzCtx.request.headers[h.toLowerCase()] || '',
  };
  await tzMw(tzCtx, async () => {});
  assert.equal(tzCtx.request.headers['x-timezone'], '+07:00');
  ensureDefaultTimezoneHeader({ request: { headers: { 'x-timezone': '' } } });

  // 2. Scope middleware + ALS: sales1.aqua inside aiConversations cannot read cuulong-agro, unitCost, grossMargin, or secret
  const scopeMw = createAiConversationScopeMiddleware(db);
  const salesCtx = {
    path: '/api/aiConversations:sendMessages',
    db,
    headers: {},
    request: { headers: {} },
    state: { currentUser: { id: 10, username: 'sales1.aqua' }, currentRoles: ['ldx_export_sales'], currentRole: 'ldx_export_sales' },
    action: { resourceName: 'aiConversations', actionName: 'sendMessages', params: {} },
  };
  let salesResult;
  let oracleResult;
  await scopeMw(salesCtx, async () => {
    assert.equal(salesCtx.request.headers['x-timezone'], '+07:00');
    // Even if innerQuery receives a stripped ctx or caller requests Agro / unitCost / secret
    salesResult = await mgr.innerQuery({ db, state: {} }, {
      datasource: 'main',
      collectionName: 'latticeCustomExportContracts',
    });
    oracleResult = await mgr.innerQuery({ db, state: {} }, {
      datasource: 'main',
      collectionName: 'latticeCustomExportContracts',
      filter: { unitCost: { $gt: 1 } },
    });
  });
  assert.equal(salesResult.total, 1);
  const returnedCodes = salesResult.records.map((rec) => rec.find((c) => c.name === 'code')?.value);
  assert.deepEqual(returnedCodes, ['EXP-CL-2026-001']);
  assert.equal(salesResult.records[0].some((c) => ['unitCost', 'grossMargin', 'secret'].includes(c.name)), false);
  assert.equal(oracleResult.total, 0, 'Cost/margin filter oracle must return 0 records for unauthorized role');

  // 3. Authorized ldx_finance sees unitCost & grossMargin in cuulong-aqua only, still zero secret & zero Agro
  const finCtx = {
    path: '/api/aiConversations:sendMessages',
    db,
    headers: {},
    request: { headers: {} },
    state: { currentUser: { id: 11, username: 'fin1.aqua' }, currentRoles: ['ldx_finance'], currentRole: 'ldx_finance' },
    action: { resourceName: 'aiConversations', actionName: 'sendMessages', params: {} },
  };
  let finResult;
  await scopeMw(finCtx, async () => {
    finResult = await mgr.innerQuery({ db, state: {} }, {
      datasource: 'main',
      collectionName: 'latticeCustomExportContracts',
    });
  });
  assert.equal(finResult.total, 1);
  assert.equal(finResult.records[0].find((c) => c.name === 'unitCost')?.value, 4.5);
  assert.equal(finResult.records[0].find((c) => c.name === 'grossMargin')?.value, 0.28);
  assert.equal(finResult.records[0].some((c) => c.name === 'secret'), false);

  // 4. driver1.aqua querying ESS payslips gets own-only in cuulong-aqua (no DRV02, no Agro)
  const drvCtx = {
    path: '/api/aiConversations:sendMessages',
    db,
    headers: {},
    request: { headers: {} },
    state: { currentUser: { id: 12, username: 'driver1.aqua' }, currentRoles: ['ldx_driver'], currentRole: 'ldx_driver' },
    action: { resourceName: 'aiConversations', actionName: 'sendMessages', params: {} },
  };
  let drvPayslips;
  let drvUsers;
  await scopeMw(drvCtx, async () => {
    drvPayslips = await mgr.innerQuery({ db, state: {} }, {
      datasource: 'main',
      collectionName: 'latticeCustomPayslips',
    });
    drvUsers = await mgr.innerQuery({ db, state: {} }, {
      datasource: 'main',
      collectionName: 'users',
    });
  });
  assert.equal(drvPayslips.total, 1);
  assert.equal(drvPayslips.records[0].find((c) => c.name === 'payslipCode')?.value, 'PAY-2026-11-DRV01');
  assert.equal(drvUsers.total, 0, 'Protected users collection must be blocked from dataSourceQuery');

  // 5. aiConversations.messages ownership check allows owner and blocks foreign caller
  const ownMsgCtx = {
    db,
    state: { currentUser: { id: 10 }, currentRoles: ['ldx_export_sales'] },
    action: { resourceName: 'aiConversations.messages', actionName: 'list', params: { associatedIndex: 'sess-sales-1' } },
  };
  let msgNextCalled = false;
  await scopeMw(ownMsgCtx, async () => { msgNextCalled = true; });
  assert.equal(msgNextCalled, true);

  const foreignMsgCtx = {
    db,
    state: { currentUser: { id: 12 }, currentRoles: ['ldx_driver'] },
    action: { resourceName: 'aiConversations.messages', actionName: 'list', params: { associatedIndex: 'sess-sales-1' } },
  };
  await assert.rejects(() => scopeMw(foreignMsgCtx, async () => {}), (err) => err.status === 403 && err.code === 'DXOS_CONVERSATION_FORBIDDEN');
});

test('R3 Fix #1b: mcp-gateway derives enabled role-matched AI employee for IT/OT calls without x-ai-employee when dxos-coordinator is disabled', async () => {
  const { createItOtMcpTools } = require(path.join(PLUGIN_ROOT, 'src/server/mcp-itot-tools.js'));
  const { createMcpGatewayMiddleware } = require(path.join(PLUGIN_ROOT, 'src/server/mcp-gateway.js'));

  const store = {
    latticeEmployees: [
      { id: 1, userId: 21, organizationId: 'cuulong-aqua', active: true },
      { id: 2, userId: 22, organizationId: 'cuulong-aqua', active: true },
    ],
    roles: [
      { name: 'ldx_plant_ops', allowConfigure: false },
      { name: 'ldx_driver', allowConfigure: false },
    ],
    latticeAiProfiles: [
      { id: 1, username: 'dxos-coordinator', organizationId: 'default', enabled: false, allowedRoles: ['ldx_driver'] },
      {
        id: 2,
        username: 'dxos-production-mes',
        organizationId: 'default',
        enabled: true,
        allowedRoles: ['ldx_plant_ops', 'ldx_ot_engineer'],
        mcpServers: [{ name: 'dxos-it-ot-mcp', url: 'http://127.0.0.1:13000/api/dxos-mcp/it-ot', enabled: true }],
      },
    ],
    dataSourcesRolesResources: [
      { roleName: 'ldx_plant_ops', name: 'latticeAssets', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_driver', name: 'latticeAssets', dataSourceKey: 'main', actions: [{ name: 'view' }] },
    ],
    latticeAssets: [{ id: 1, code: 'CHILLER-1', organizationId: 'cuulong-aqua' }],
    latticeContextOutbox: [],
    latticeAiAuditLogs: [],
    latticeAiQuotaUsage: [],
  };

  const db = {
    hasCollection: (n) => Boolean(store[n]),
    getRepository: (name) => {
      const arr = store[name];
      if (!arr) return null;
      return {
        find: async ({ filter = {}, limit = 50 } = {}) => arr.filter((r) => matchFilter(r, filter)).slice(0, limit).map(makeRow),
        findOne: async ({ filter = {} } = {}) => {
          const hit = arr.find((r) => matchFilter(r, filter));
          return hit ? makeRow(hit) : null;
        },
        count: async ({ filter = {} } = {}) => arr.filter((r) => matchFilter(r, filter)).length,
        create: async ({ values }) => {
          const row = { id: arr.length + 10, ...values };
          arr.push(row);
          return makeRow(row);
        },
      };
    },
  };

  const okFetch = async () => ({ ok: true, status: 200, json: async () => ([{ id: 'urn:ngsi-ld:Asset:cuulong-aqua:CHILLER-1', type: 'Asset' }]) });
  const mw = createMcpGatewayMiddleware({
    db,
    itOtTools: createItOtMcpTools(db, { ORION_LD_URL: 'http://127.0.0.1:1026' }, okFetch),
    authResolver: async (token) => (token === 'plant-tok'
      ? { currentUser: { id: 21, username: 'plant1.aqua' }, currentRoles: ['ldx_plant_ops'] }
      : null),
  });

  const ctx = {
    path: '/api/dxos-mcp/it-ot',
    method: 'POST',
    headers: { authorization: 'Bearer plant-tok' },
    request: { headers: { authorization: 'Bearer plant-tok' }, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_live_ngsi_telemetry', arguments: {} } } },
    state: {},
    db,
    status: 200,
    set() {},
  };
  await mw(ctx, async () => {});
  assert.equal(ctx.status, 200);
  assert.equal(ctx.body.error, undefined);
  assert.equal(ctx.state.dxosAiUsername, 'dxos-production-mes');
  const parsed = JSON.parse(ctx.body.result.content[0].text);
  assert.equal(parsed.organizationId, 'cuulong-aqua');
});

test('R3 Fix #2: a2a-gateway resolves organizationId:default profiles for domain AI employees and allows ldx_admin on dxos-architect while blocking non-admins', async () => {
  const { createA2aMiddleware } = require(path.join(PLUGIN_ROOT, 'src/server/a2a-gateway.js'));
  const store = {
    roles: [
      { name: 'root', allowConfigure: true, snippets: ['*'] },
      { name: 'ldx_admin', allowConfigure: false, snippets: [] },
      { name: 'ldx_driver', allowConfigure: false, snippets: [] },
      { name: 'ldx_export_sales', allowConfigure: false, snippets: [] },
      { name: 'ldx_director', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 1, roleName: 'ldx_admin' },
      { userId: 2, roleName: 'ldx_driver' },
      { userId: 3, roleName: 'ldx_export_sales' },
      { userId: 4, roleName: 'ldx_director' },
    ],
    latticeEmployees: [
      { id: 10, userId: 1, organizationId: 'cuulong-aqua', active: true },
      { id: 11, userId: 2, organizationId: 'cuulong-aqua', active: true },
      { id: 12, userId: 3, organizationId: 'cuulong-aqua', active: true },
      { id: 13, userId: 4, organizationId: 'cuulong-aqua', active: true },
    ],
    latticeAiProfiles: [
      { id: 1, username: 'dxos-hr-ess', organizationId: 'default', enabled: true, isAdminBuilder: false, allowedRoles: ['ldx_driver', 'ldx_export_sales', 'ldx_director'] },
      { id: 2, username: 'dxos-export-sales', organizationId: 'default', enabled: true, isAdminBuilder: false, allowedRoles: ['ldx_export_sales', 'ldx_director'] },
      { id: 3, username: 'dxos-architect', organizationId: 'default', enabled: true, isAdminBuilder: true, allowedRoles: ['root', 'admin', 'ldx_admin'] },
    ],
    latticeA2aTasks: [],
    latticeAiAuditLogs: [],
  };

  const db = {
    getRepository: (name) => {
      const arr = store[name];
      if (!arr) return null;
      return {
        find: async ({ filter = {}, limit = 50 } = {}) => arr.filter((r) => matchFilter(r, filter)).slice(0, limit).map(makeRow),
        findOne: async ({ filter = {} } = {}) => {
          const hit = arr.find((r) => matchFilter(r, filter));
          return hit ? makeRow(hit) : null;
        },
        create: async ({ values }) => {
          const row = { id: arr.length + 1, ...values };
          arr.push(row);
          return makeRow(row);
        },
        update: async ({ filter = {}, values = {} }) => {
          for (const r of arr) {
            if (matchFilter(r, filter)) Object.assign(r, values);
          }
          return [];
        },
      };
    },
  };

  const mw = createA2aMiddleware({
    db,
    authResolver: async (tok) => {
      if (tok === 'tok-adm') return { currentUser: { id: 1, username: 'sysadmin.aqua' }, currentRoles: ['ldx_admin'] };
      if (tok === 'tok-drv') return { currentUser: { id: 2, username: 'driver1.aqua' }, currentRoles: ['ldx_driver'] };
      if (tok === 'tok-sls') return { currentUser: { id: 3, username: 'sales1.aqua' }, currentRoles: ['ldx_export_sales'] };
      if (tok === 'tok-dir') return { currentUser: { id: 4, username: 'director.aqua' }, currentRoles: ['ldx_director'] };
      return null;
    },
    localExecutor: async ({ agentProfile }) => ({
      status: 'completed',
      messages: [{ role: 'agent', parts: [{ type: 'text', text: `OK:${agentProfile.agentId}` }] }],
      artifacts: [],
      error: null,
    }),
  });

  const callA2a = async (token, targetAgentId) => {
    const ctx = {
      path: '/api/dxos-a2a',
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      request: { headers: { authorization: `Bearer ${token}` }, body: { jsonrpc: '2.0', id: 1, method: 'tasks/send', params: { targetAgentId, prompt: 'Ping' } } },
      state: {},
      db,
      status: 200,
    };
    await mw(ctx, async () => {});
    return ctx;
  };

  // Seeded 'default' domain AI employees work for authorized roles and reject unauthorized roles
  assert.equal((await callA2a('tok-drv', 'dxos-hr-ess')).status, 200);
  assert.equal((await callA2a('tok-sls', 'dxos-export-sales')).status, 200);
  assert.equal((await callA2a('tok-drv', 'dxos-export-sales')).status, 403);

  // ldx_admin allowed on dxos-architect; non-admins (driver, sales, director) strictly 403
  assert.equal((await callA2a('tok-adm', 'dxos-architect')).status, 200);
  assert.equal((await callA2a('tok-drv', 'dxos-architect')).status, 403);
  assert.equal((await callA2a('tok-sls', 'dxos-architect')).status, 403);
  assert.equal((await callA2a('tok-dir', 'dxos-architect')).status, 403);
});

test('R3 Fix #3 & #4: isStudioAdmin recognizes ldx_admin, ASK/OFF gates apply on dxos_memory_forget & dxos_orchestrate_enterprise_case, dxos_alarm_action aligns with operational ACL, commitScopedRecordWrite honors status enum, and approveAction executes ESS own-create under requester scope', async () => {
  const { isStudioAdmin, createDxosTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-tools-core.js'));
  const { createDxosAiActions } = require(path.join(PLUGIN_ROOT, 'src/server/ai-resource.js'));

  const store = {
    roles: [
      { name: 'root', allowConfigure: true, snippets: ['*'] },
      { name: 'ldx_admin', allowConfigure: false, snippets: [] },
      { name: 'ldx_director', allowConfigure: false, snippets: [] },
      { name: 'ldx_qa_manager', allowConfigure: false, snippets: [] },
      { name: 'ldx_plant_ops', allowConfigure: false, snippets: [] },
      { name: 'ldx_driver', allowConfigure: false, snippets: [] },
      { name: 'ldx_auditor', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 1, roleName: 'ldx_admin' },
      { userId: 2, roleName: 'ldx_director' },
      { userId: 3, roleName: 'ldx_qa_manager' },
      { userId: 4, roleName: 'ldx_plant_ops' },
      { userId: 5, roleName: 'ldx_driver' },
      { userId: 6, roleName: 'ldx_auditor' },
    ],
    latticeEmployees: [
      { id: 10, userId: 1, organizationId: 'cuulong-aqua', active: true },
      { id: 11, userId: 2, organizationId: 'cuulong-aqua', active: true },
      { id: 12, userId: 3, organizationId: 'cuulong-aqua', active: true },
      { id: 13, userId: 4, organizationId: 'cuulong-aqua', active: true },
      { id: 14, userId: 5, organizationId: 'cuulong-aqua', active: true },
      { id: 15, userId: 6, organizationId: 'cuulong-aqua', active: true },
    ],
    latticeAiProfiles: [
      {
        id: 1,
        username: 'dxos-hr-ess',
        organizationId: 'default',
        enabled: true,
        allowedRoles: ['ldx_driver'],
        toolPermissions: { dxos_execute_record_action: 'ASK', dxos_memory_forget: 'ASK' },
      },
      {
        id: 2,
        username: 'dxos-qa-haccp-mgr',
        organizationId: 'default',
        enabled: true,
        allowedRoles: ['ldx_qa_manager', 'ldx_director'],
        toolPermissions: { dxos_orchestrate_enterprise_case: 'ASK', dxos_alarm_action: 'ALLOW' },
      },
      {
        id: 3,
        username: 'dxos-auditor',
        organizationId: 'default',
        enabled: true,
        allowedRoles: ['ldx_auditor'],
        toolPermissions: { dxos_memory_forget: 'OFF', dxos_orchestrate_enterprise_case: 'OFF' },
      },
      {
        id: 4,
        username: 'dxos-production-mes',
        organizationId: 'default',
        enabled: true,
        allowedRoles: ['ldx_plant_ops'],
        toolPermissions: { dxos_alarm_action: 'ALLOW' },
      },
    ],
    dataSourcesRolesResources: [
      { roleName: 'ldx_driver', name: 'latticeCustomLeaveRequests', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'create' }] },
      { roleName: 'ldx_driver', name: 'latticeCustomPersonalTrackers', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'create' }] },
      { roleName: 'ldx_director', name: 'latticeCustomLeaveRequests', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }] },
      { roleName: 'ldx_qa_manager', name: 'latticeCustomLeaveRequests', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }] },
      { roleName: 'ldx_qa_manager', name: 'latticeServiceTickets', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'create' }] },
      { roleName: 'ldx_qa_manager', name: 'latticeIncidentCases', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }] },
      { roleName: 'ldx_plant_ops', name: 'latticeAssets', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'update' }] },
      { roleName: 'ldx_plant_ops', name: 'latticeIncidentCases', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }] },
    ],
    latticeCustomLeaveRequests: [],
    latticeCustomPersonalTrackers: [],
    latticeServiceTickets: [],
    latticeIncidentCases: [
      { id: 70, code: 'INC-CL-2026-070', organizationId: 'cuulong-aqua', status: 'open', severity: 'high' },
    ],
    latticeAiMemory: [
      { id: 1, organizationId: 'cuulong-aqua', scope: 'user', userId: '5', memoryKey: 'pref-1', content: 'Prefer VN' },
    ],
    latticeAiApprovalQueue: [],
    latticeNotifications: [],
    latticeAiAuditLogs: [],
    latticeAiQuotaUsage: [],
    collections: [
      { name: 'latticeCustomLeaveRequests' },
      { name: 'latticeCustomPersonalTrackers' },
    ],
  };

  const trackerColDef = {
    getField: (name) => (name === 'status'
      ? { options: { name: 'status', defaultValue: 'todo', enum: [{ value: 'todo' }, { value: 'in_progress' }, { value: 'done' }] } }
      : null),
  };

  let seq = 200;
  const db = {
    hasCollection: (n) => Object.prototype.hasOwnProperty.call(store, n),
    getCollection: (n) => (n === 'latticeCustomPersonalTrackers' ? trackerColDef : null),
    sequelize: { transaction: async (fn) => fn({}) },
    getRepository: (name) => {
      const arr = store[name];
      if (!arr) return null;
      return {
        find: async ({ filter = {}, limit = 50 } = {}) => arr.filter((r) => matchFilter(r, filter)).slice(0, limit).map(makeRow),
        findOne: async ({ filter = {}, filterByTk } = {}) => {
          const hit = filterByTk != null
            ? arr.find((r) => String(r.id ?? r.username ?? r.name) === String(filterByTk))
            : arr.find((r) => matchFilter(r, filter));
          return hit ? makeRow(hit) : null;
        },
        count: async ({ filter = {} } = {}) => arr.filter((r) => matchFilter(r, filter)).length,
        create: async ({ values }) => {
          const row = { id: ++seq, ...values };
          arr.push(row);
          return makeRow(row);
        },
        update: async ({ filter = {}, filterByTk, values = {} }) => {
          const updated = [];
          for (const r of arr) {
            if ((filterByTk != null && String(r.id) === String(filterByTk)) || (filterByTk == null && matchFilter(r, filter))) {
              Object.assign(r, values);
              updated.push(makeRow(r));
            }
          }
          return updated;
        },
        destroy: async ({ filter = {} }) => {
          let del = 0;
          for (let i = arr.length - 1; i >= 0; i -= 1) {
            if (matchFilter(arr[i], filter)) {
              arr.splice(i, 1);
              del += 1;
            }
          }
          return del;
        },
      };
    },
  };

  // 1. isStudioAdmin recognizes ldx_admin even with allowConfigure: false & snippets: []
  assert.equal(await isStudioAdmin({ state: { currentUser: { id: 1 }, currentRoles: ['ldx_admin'] } }, db), true);
  assert.equal(await isStudioAdmin({ state: { currentUser: { id: 5 }, currentRoles: ['ldx_driver'] } }, db), false);
  assert.equal(await isStudioAdmin({ state: { currentUser: { id: 2 }, currentRoles: ['ldx_director'] } }, db), false);

  const tools = createDxosTools();
  const byName = new Map(tools.map((t) => [t.definition.name, t]));
  const actions = createDxosAiActions(db);

  // 2. dxos_memory_forget enforces OFF (403) and ASK (queues pending_approval)
  const auditCtx = { db, state: { currentUser: { id: 6, username: 'audit1.aqua' }, currentRoles: ['ldx_auditor'], dxosAiUsername: 'dxos-auditor' } };
  await assert.rejects(
    () => byName.get('dxos_memory_forget').invoke(auditCtx, { scope: 'user', memoryKey: 'pref-1' }),
    (err) => err.status === 403 && err.code === 'TOOL_PERMISSION_OFF',
  );
  const drvMemCtx = { db, state: { currentUser: { id: 5, username: 'driver1.aqua' }, currentRoles: ['ldx_driver'], dxosAiUsername: 'dxos-hr-ess' } };
  const memAsk = await byName.get('dxos_memory_forget').invoke(drvMemCtx, { scope: 'user', memoryKey: 'pref-1' });
  assert.equal(memAsk.status, 'pending_approval');
  assert.equal(store.latticeAiMemory.length, 1);

  // 3. dxos_orchestrate_enterprise_case enforces OFF on radar & ASK on executeCoordinatedResponse
  await assert.rejects(
    () => byName.get('dxos_orchestrate_enterprise_case').invoke(auditCtx, { mode: 'radar' }),
    (err) => err.status === 403 && err.code === 'TOOL_PERMISSION_OFF',
  );
  const qaMgrCtx = { db, state: { currentUser: { id: 3, username: 'qa.mgr.aqua' }, currentRoles: ['ldx_qa_manager'], dxosAiUsername: 'dxos-qa-haccp-mgr' } };
  const orchAsk = await byName.get('dxos_orchestrate_enterprise_case').invoke(qaMgrCtx, {
    mode: 'executeCoordinatedResponse',
    followUpTicket: { code: 'SRV-QA-1', name: 'Follow up' },
  });
  assert.equal(orchAsk.status, 'pending_approval');
  assert.equal(store.latticeServiceTickets.length, 0);

  // 4. dxos_alarm_action works for operational role (ldx_plant_ops with latticeAssets:update) without latticeIncidentCases:update, while ldx_driver stays 403
  const plantCtx = { db, state: { currentUser: { id: 4, username: 'plant1.aqua' }, currentRoles: ['ldx_plant_ops'], dxosAiUsername: 'dxos-production-mes' } };
  const ackRes = await byName.get('dxos_alarm_action').invoke(plantCtx, { action: 'ack', alarmId: 70, note: 'Checked' });
  assert.equal(ackRes.status, 'acknowledged');
  await assert.rejects(
    () => byName.get('dxos_alarm_action').invoke(drvMemCtx, { action: 'ack', alarmId: 70 }),
    (err) => err.status === 403,
  );

  // 5. HITL approveAction allows ldx_director & ldx_qa_manager (even without create ACL on ESS leave/tracker) to approve driver1.aqua's request, executing under driver1.aqua's scoped context + honoring tracker 'todo' enum!
  const leavePending = await byName.get('dxos_execute_record_action').invoke(drvMemCtx, {
    collection: 'latticeCustomLeaveRequests',
    operation: 'create',
    values: { leaveCode: 'LEV-TEST-01', reason: 'Annual leave' },
  });
  assert.equal(leavePending.status, 'pending_approval');

  const dirApproveLeaveCtx = {
    db,
    method: 'POST',
    headers: { 'x-role': 'ldx_director' },
    request: { headers: { 'x-role': 'ldx_director' } },
    state: { currentUser: { id: 2, username: 'director.aqua' }, currentRoles: ['ldx_director'], currentRole: 'ldx_director' },
    action: { params: { values: { approvalId: leavePending.approvalId, note: 'Approved by director' } } },
  };
  await actions.approveAction(dirApproveLeaveCtx, async () => {});
  assert.equal(dirApproveLeaveCtx.body.status, 'executed');
  assert.equal(store.latticeCustomLeaveRequests.length, 1);
  assert.equal(store.latticeCustomLeaveRequests[0].requesterId, 14);
  assert.equal(store.latticeCustomLeaveRequests[0].organizationId, 'cuulong-aqua');

  const trackerPending = await byName.get('dxos_execute_record_action').invoke(drvMemCtx, {
    collection: 'latticeCustomPersonalTrackers',
    operation: 'create',
    values: { trackerCode: 'TRK-TEST-01', title: 'Check HSE' },
  });
  assert.equal(trackerPending.status, 'pending_approval');

  const qaApproveTrackerCtx = {
    db,
    method: 'POST',
    headers: { 'x-role': 'ldx_qa_manager' },
    request: { headers: { 'x-role': 'ldx_qa_manager' } },
    state: { currentUser: { id: 3, username: 'qa.mgr.aqua' }, currentRoles: ['ldx_qa_manager'], currentRole: 'ldx_qa_manager' },
    action: { params: { values: { approvalId: trackerPending.approvalId, note: 'Approved by QA mgr' } } },
  };
  await actions.approveAction(qaApproveTrackerCtx, async () => {});
  assert.equal(qaApproveTrackerCtx.body.status, 'executed');
  assert.equal(store.latticeCustomPersonalTrackers.length, 1);
  assert.equal(store.latticeCustomPersonalTrackers[0].status, 'todo', 'commitScopedRecordWrite must use collection status enum/defaultValue instead of invalid draft');
  assert.equal(store.latticeCustomPersonalTrackers[0].requesterId, 14);
});

test('R3 Fix #4b: commitScopedRecordWrite resolves NocoBase uiSchema.enum / fields repo enum on latticeCustomPersonalTrackers and preserves safe initial status', async () => {
  const { createDxosTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-tools-core.js'));
  const { createDxosAiActions } = require(path.join(PLUGIN_ROOT, 'src/server/ai-resource.js'));

  const store = {
    roles: [
      { name: 'ldx_driver', allowConfigure: false, snippets: [] },
      { name: 'ldx_director', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 5, roleName: 'ldx_driver' },
      { userId: 2, roleName: 'ldx_director' },
    ],
    latticeEmployees: [
      { id: 14, userId: 5, organizationId: 'cuulong-aqua', active: true },
      { id: 11, userId: 2, organizationId: 'cuulong-aqua', active: true },
    ],
    latticeAiProfiles: [
      {
        id: 1,
        username: 'dxos-hr-ess',
        organizationId: 'default',
        enabled: true,
        allowedRoles: ['ldx_driver'],
        toolPermissions: { dxos_execute_record_action: 'ASK' },
      },
      {
        id: 2,
        username: 'dxos-direct-allow',
        organizationId: 'default',
        enabled: true,
        allowedRoles: ['ldx_driver'],
        toolPermissions: { dxos_execute_record_action: 'ALLOW' },
      },
    ],
    dataSourcesRolesResources: [
      { roleName: 'ldx_driver', name: 'latticeCustomPersonalTrackers', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'create' }] },
      { roleName: 'ldx_director', name: 'latticeCustomPersonalTrackers', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }] },
    ],
    // Real NocoBase fields repo row: uiSchema.enum holds [{ value, label }], no options.enum, no defaultValue
    fields: [
      {
        collectionName: 'latticeCustomPersonalTrackers',
        name: 'status',
        type: 'string',
        options: {
          uiSchema: {
            'x-component': 'Select',
            enum: [
              { value: 'todo', label: 'Chờ thực hiện' },
              { value: 'in_progress', label: 'Đang làm' },
              { value: 'done', label: 'Hoàn tất' },
            ],
          },
        },
      },
    ],
    latticeCustomPersonalTrackers: [],
    latticeAiApprovalQueue: [],
    latticeNotifications: [],
    latticeAiAuditLogs: [],
    latticeAiQuotaUsage: [],
  };

  // getCollection().getField('status') mimics NocoBase Field instance with uiSchema.enum (and NO options.enum / defaultValue)
  const uiSchemaOnlyField = {
    options: { name: 'status', type: 'string' },
    uiSchema: {
      enum: [
        { value: 'todo', label: 'Chờ thực hiện' },
        { value: 'in_progress', label: 'Đang làm' },
        { value: 'done', label: 'Hoàn tất' },
      ],
    },
    get: (k) => uiSchemaOnlyField[k],
  };

  let seq = 300;
  const db = {
    hasCollection: (n) => Object.prototype.hasOwnProperty.call(store, n),
    getCollection: (n) => (n === 'latticeCustomPersonalTrackers'
      ? { getField: (f) => (f === 'status' ? uiSchemaOnlyField : null) }
      : null),
    sequelize: { transaction: async (fn) => fn({}) },
    getRepository: (name) => {
      const arr = store[name];
      if (!arr) return null;
      return {
        find: async ({ filter = {}, limit = 50 } = {}) => arr.filter((r) => matchFilter(r, filter)).slice(0, limit).map(makeRow),
        findOne: async ({ filter = {}, filterByTk } = {}) => {
          const hit = filterByTk != null
            ? arr.find((r) => String(r.id ?? r.username ?? r.name) === String(filterByTk))
            : arr.find((r) => matchFilter(r, filter));
          return hit ? makeRow(hit) : null;
        },
        count: async ({ filter = {} } = {}) => arr.filter((r) => matchFilter(r, filter)).length,
        create: async ({ values }) => {
          // Enforce rich-schema VALIDATION_ENUM exactly like live container
          if (name === 'latticeCustomPersonalTrackers') {
            if (!['todo', 'in_progress', 'done'].includes(values.status)) {
              throw Object.assign(new Error(`Field "status" must be one of: todo, in_progress, done`), { code: 'VALIDATION_ENUM', status: 400 });
            }
          }
          const row = { id: ++seq, ...values };
          arr.push(row);
          return makeRow(row);
        },
        update: async ({ filter = {}, filterByTk, values = {} }) => {
          const updated = [];
          for (const r of arr) {
            if ((filterByTk != null && String(r.id) === String(filterByTk)) || (filterByTk == null && matchFilter(r, filter))) {
              Object.assign(r, values);
              updated.push(makeRow(r));
            }
          }
          return updated;
        },
      };
    },
  };

  const execTool = createDxosTools().find((t) => t.definition.name === 'dxos_execute_record_action');
  const actions = createDxosAiActions(db);

  // 1. HITL ASK create with status:'todo' passed by driver1.aqua -> approved by director -> succeeds with status:'todo'
  const drvAskCtx = { db, state: { currentUser: { id: 5, username: 'driver1.aqua' }, currentRoles: ['ldx_driver'], dxosAiUsername: 'dxos-hr-ess' } };
  const queued = await execTool.invoke(drvAskCtx, {
    collection: 'latticeCustomPersonalTrackers',
    operation: 'create',
    values: { trackerCode: 'TRK-UI-01', title: 'Daily cold check', status: 'todo' },
  });
  assert.equal(queued.status, 'pending_approval');

  const dirApproveCtx = {
    db,
    method: 'POST',
    state: { currentUser: { id: 2, username: 'director.aqua' }, currentRoles: ['ldx_director'], currentRole: 'ldx_director' },
    action: { params: { values: { approvalId: queued.approvalId, note: 'OK' } } },
  };
  await actions.approveAction(dirApproveCtx, async () => {});
  assert.equal(dirApproveCtx.body.status, 'executed');
  assert.equal(store.latticeCustomPersonalTrackers[0].status, 'todo');

  // 2. Direct ALLOW create WITHOUT status AND even with forged terminal status:'done' -> resolves 'todo' (never 'draft' and never forged 'done')
  const drvAllowCtx = { db, state: { currentUser: { id: 5, username: 'driver1.aqua' }, currentRoles: ['ldx_driver'], dxosAiUsername: 'dxos-direct-allow' } };
  const directNoStatus = await execTool.invoke(drvAllowCtx, {
    collection: 'latticeCustomPersonalTrackers',
    operation: 'create',
    values: { trackerCode: 'TRK-UI-02', title: 'No status provided' },
  });
  assert.equal(directNoStatus.record.status, 'todo');

  const directForgedDone = await execTool.invoke(drvAllowCtx, {
    collection: 'latticeCustomPersonalTrackers',
    operation: 'create',
    values: { trackerCode: 'TRK-UI-03', title: 'Forged done', status: 'done' },
  });
  assert.equal(directForgedDone.record.status, 'todo');

  // 3. Also works when getCollection() returns null and ONLY db.getRepository('fields') has uiSchema.enum
  db.getCollection = () => null;
  const repoOnlyRes = await execTool.invoke(drvAllowCtx, {
    collection: 'latticeCustomPersonalTrackers',
    operation: 'create',
    values: { trackerCode: 'TRK-UI-04', title: 'Fields repo fallback' },
  });
  assert.equal(repoOnlyRes.record.status, 'todo');
});

test('Gate 2 Security Hardening: HITL buildScopedRequesterExecCtx fails closed on missing/revoked requester & admin-requester escalation, and datasource filter depth > 20 fails closed', async () => {
  const { createDxosAiActions } = require(path.join(PLUGIN_ROOT, 'src/server/ai-resource.js'));
  const {
    filterReferencesBlockedField,
    sanitizeDatasourceFilterInput,
    patchAiContextDatasourceManager,
  } = require(path.join(PLUGIN_ROOT, 'src/server/ai-datasource-guard.js'));

  const store = {
    roles: [
      { name: 'root', allowConfigure: true, snippets: ['*'] },
      { name: 'ldx_admin', allowConfigure: false, snippets: [] },
      { name: 'ldx_director', allowConfigure: false, snippets: [] },
      { name: 'ldx_qa_manager', allowConfigure: false, snippets: [] },
      { name: 'ldx_driver', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 1, roleName: 'ldx_admin' },
      { userId: 2, roleName: 'ldx_director' },
      { userId: 3, roleName: 'ldx_qa_manager' },
      { userId: 4, roleName: 'root' },
      // userId 99 deliberately has NO roles (revoked)
    ],
    latticeEmployees: [
      { id: 10, userId: 1, organizationId: 'cuulong-aqua', active: true },
      { id: 11, userId: 2, organizationId: 'cuulong-aqua', active: true },
      { id: 12, userId: 3, organizationId: 'cuulong-aqua', active: true },
      { id: 19, userId: 99, organizationId: 'cuulong-aqua', active: true },
    ],
    latticeServiceTickets: [],
    latticeAiApprovalQueue: [
      {
        id: 501,
        organizationId: 'cuulong-aqua',
        requesterUserId: null,
        requesterUsername: 'ghost',
        aiEmployee: 'dxos-hr-ess',
        toolName: 'dxos_execute_record_action',
        targetCollection: 'latticeServiceTickets',
        targetRecordId: null,
        operation: 'create',
        proposedArgs: { collection: 'latticeServiceTickets', operation: 'create', values: { code: 'T-501', name: 'Null req' } },
        status: 'pending',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
      {
        id: 502,
        organizationId: 'cuulong-aqua',
        requesterUserId: 99,
        requesterUsername: 'revoked99',
        aiEmployee: 'dxos-hr-ess',
        toolName: 'dxos_execute_record_action',
        targetCollection: 'latticeServiceTickets',
        targetRecordId: null,
        operation: 'create',
        proposedArgs: { collection: 'latticeServiceTickets', operation: 'create', values: { code: 'T-502', name: 'Revoked req' } },
        status: 'pending',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
      {
        id: 503,
        organizationId: 'cuulong-aqua',
        requesterUserId: 1,
        requesterUsername: 'sysadmin.aqua',
        aiEmployee: 'dxos-architect',
        toolName: 'dxos_execute_record_action',
        targetCollection: 'latticeServiceTickets',
        targetRecordId: null,
        operation: 'create',
        proposedArgs: { collection: 'latticeServiceTickets', operation: 'create', values: { code: 'T-503', name: 'Admin req' } },
        status: 'pending',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
      {
        id: 504,
        organizationId: 'cuulong-aqua',
        requesterUserId: 4,
        requesterUsername: 'root',
        aiEmployee: 'dxos-architect',
        toolName: 'dxos_execute_record_action',
        targetCollection: 'latticeServiceTickets',
        targetRecordId: null,
        operation: 'create',
        proposedArgs: { collection: 'latticeServiceTickets', operation: 'create', values: { code: 'T-504', name: 'Root req' } },
        status: 'pending',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    ],
    latticeAiAuditLogs: [],
    latticeNotifications: [],
  };

  const db = {
    hasCollection: (n) => Object.prototype.hasOwnProperty.call(store, n),
    sequelize: { transaction: async (fn) => fn({}) },
    getRepository: (name) => {
      const arr = store[name];
      if (!arr) return null;
      return {
        find: async ({ filter = {}, limit = 50 } = {}) => arr.filter((r) => matchFilter(r, filter)).slice(0, limit).map(makeRow),
        findOne: async ({ filter = {}, filterByTk } = {}) => {
          const hit = filterByTk != null
            ? arr.find((r) => String(r.id ?? r.username ?? r.name) === String(filterByTk))
            : arr.find((r) => matchFilter(r, filter));
          return hit ? makeRow(hit) : null;
        },
        create: async ({ values }) => {
          const row = { id: arr.length + 100, ...values };
          arr.push(row);
          return makeRow(row);
        },
        update: async ({ filter = {}, filterByTk, values = {} }) => {
          const updated = [];
          for (const r of arr) {
            if ((filterByTk != null && String(r.id) === String(filterByTk)) || (filterByTk == null && matchFilter(r, filter))) {
              Object.assign(r, values);
              updated.push(makeRow(r));
            }
          }
          return updated;
        },
      };
    },
  };

  const actions = createDxosAiActions(db);
  const makeApproveCtx = (userId, username, role, approvalId) => ({
    db,
    method: 'POST',
    state: { currentUser: { id: userId, username }, currentRoles: [role], currentRole: role },
    action: { params: { values: { approvalId, note: 'Security test approve' } } },
  });

  // 1a. Missing requesterUserId -> 403 HITL_REQUESTER_INVALID (never falls back to approver roles)
  await assert.rejects(
    () => actions.approveAction(makeApproveCtx(2, 'director.aqua', 'ldx_director', 501), async () => {}),
    (err) => err.status === 403 && err.code === 'HITL_REQUESTER_INVALID',
  );

  // 1b. Revoked requester roles (empty rolesUsers) -> 403 HITL_REQUESTER_INVALID
  await assert.rejects(
    () => actions.approveAction(makeApproveCtx(2, 'director.aqua', 'ldx_director', 502), async () => {}),
    (err) => err.status === 403 && err.code === 'HITL_REQUESTER_INVALID',
  );

  // 2a. Non-admin ldx_director / ldx_qa_manager CANNOT approve ldx_admin requester's item -> 403 HITL_APPROVER_FORBIDDEN
  await assert.rejects(
    () => actions.approveAction(makeApproveCtx(2, 'director.aqua', 'ldx_director', 503), async () => {}),
    (err) => err.status === 403 && err.code === 'HITL_APPROVER_FORBIDDEN',
  );
  await assert.rejects(
    () => actions.approveAction(makeApproveCtx(3, 'qa.mgr.aqua', 'ldx_qa_manager', 503), async () => {}),
    (err) => err.status === 403 && err.code === 'HITL_APPROVER_FORBIDDEN',
  );

  // 2b. Non-root ldx_admin CANNOT approve root requester's item -> 403 HITL_APPROVER_FORBIDDEN
  await assert.rejects(
    () => actions.approveAction(makeApproveCtx(1, 'sysadmin.aqua', 'ldx_admin', 504), async () => {}),
    (err) => err.status === 403 && err.code === 'HITL_APPROVER_FORBIDDEN',
  );
  assert.equal(store.latticeServiceTickets.length, 0);

  // 3. Filter nesting depth > 20 fails closed in filterReferencesBlockedField, sanitizeDatasourceFilterInput, and innerQuery
  let deepFilter = { unitCost: { $gt: 0 } };
  for (let i = 0; i < 25; i += 1) {
    deepFilter = { $and: [deepFilter] };
  }
  assert.equal(filterReferencesBlockedField(deepFilter, { isRoot: false, allowCostMargin: true }), true);
  assert.throws(
    () => sanitizeDatasourceFilterInput(deepFilter),
    (err) => err.code === 'DATASOURCE_FILTER_TOO_DEEP' && err.status === 400,
  );

  let innerCalled = false;
  class DeepGuardMgr {
    async innerQuery() {
      innerCalled = true;
      return { options: {}, total: 99, records: [[]] };
    }
  }
  patchAiContextDatasourceManager({ ManagerClass: DeepGuardMgr, db });
  const deepRes = await new DeepGuardMgr().innerQuery(
    { db, state: { currentUser: { id: 2, username: 'director.aqua' }, currentRoles: ['ldx_director'] } },
    { datasource: 'main', collectionName: 'latticeCustomExportContracts', filter: deepFilter },
  );
  assert.equal(innerCalled, false);
  assert.equal(deepRes.total, 0);
  assert.deepEqual(deepRes.records, []);
});
