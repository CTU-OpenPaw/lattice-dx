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
  rolePresets,
  installIncidentManagerActionGrants,
  installWmsStockLotGrants,
  installWmsOrderGrants,
  installDecisionTableGrants,
  installBaselineRbacGrants,
} = require('../src/server/native-roles');

function makeRbacDb({ roles = [], resources = [], dsRoles = [] } = {}) {
  let seq = 100;
  let updateCalls = 0;
  let createCalls = 0;
  const store = {
    roles: roles.map((name) => ({ name })),
    dataSourcesRoles: dsRoles.map((r) => ({ ...r })),
    dataSourcesRolesResources: resources.map((r) => ({ ...r })),
  };

  const match = (row, filter = {}) => Object.entries(filter).every(([k, v]) => row[k] === v);

  return {
    store,
    get counts() {
      return { updateCalls, createCalls };
    },
    sequelize: {
      getDialect: () => 'postgres',
      query: async () => [[]],
      transaction: async (cb) => cb({ id: 'tx-r3' }),
    },
    getRepository(name) {
      if (!(name in store)) return null;
      return {
        findOne: async ({ filter } = {}) => store[name].find((r) => match(r, filter)) || null,
        create: async ({ values }) => {
          createCalls += 1;
          const row = { id: ++seq, ...structuredClone(values) };
          store[name].push(row);
          return row;
        },
        update: async ({ filter, values }) => {
          updateCalls += 1;
          const idx = store[name].findIndex((r) => match(r, filter));
          if (idx >= 0) {
            store[name][idx] = { ...store[name][idx], ...structuredClone(values) };
            return [store[name][idx]];
          }
          return [];
        },
      };
    },
  };
}

test('R3 RBAC: rolePresets grants ldx_warehouse unscoped org view on latticeOrders with all readable fields', () => {
  const presets = rolePresets();
  const wh = presets.find((p) => p.name === 'ldx_warehouse');
  assert.ok(wh);
  const orders = wh.resources.find((r) => r.name === 'latticeOrders');
  assert.ok(orders);
  const view = orders.actions.find((a) => a.name === 'view');
  assert.ok(view);
  assert.equal(view.scope, undefined, 'ldx_warehouse must view all org latticeOrders for fulfillment');
  for (const required of ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'name', 'status', 'customer']) {
    assert.ok(view.fields.includes(required), `Missing ${required} in ldx_warehouse latticeOrders view fields`);
  }
  const empOrders = presets.find((p) => p.name === 'ldx_employee').resources.find((r) => r.name === 'latticeOrders');
  assert.ok(empOrders.actions.find((a) => a.name === 'view').scope, 'ldx_employee latticeOrders view stays own-scoped');
});

test('R3 RBAC: installBaselineRbacGrants repairs 0f and incomplete ldx_warehouse grants while preserving scopes and field locks', async () => {
  const db = makeRbacDb({
    roles: ['ldx_warehouse', 'ldx_manager', 'ldx_director', 'ldx_admin', 'ldx_dispatcher', 'ldx_operator', 'ldx_employee'],
    resources: [
      // Baseline 0f bug on latticeOrders
      {
        id: 1,
        roleName: 'ldx_warehouse',
        name: 'latticeOrders',
        dataSourceKey: 'main',
        usingActionsConfig: true,
        actions: [
          { name: 'view', fields: [] },
          { name: 'create', fields: [] },
          { name: 'update', fields: [], scopeId: 9001 },
        ],
      },
      // Partial fields bug missing id, createdAt, updatedAt, organizationId on latticeStockLots
      {
        id: 2,
        roleName: 'ldx_warehouse',
        name: 'latticeStockLots',
        dataSourceKey: 'main',
        usingActionsConfig: true,
        actions: [
          { name: 'view', fields: ['lotCode', 'sku', 'productName'] },
          { name: 'create', fields: ['lotCode', 'sku', 'productName'] },
          { name: 'update', fields: ['qtyOnHand'] },
        ],
      },
      // Existing ldx_manager grant with custom scopeId on update should remain untouched
      {
        id: 3,
        roleName: 'ldx_manager',
        name: 'latticeOrders',
        dataSourceKey: 'main',
        usingActionsConfig: true,
        actions: [
          { name: 'view', fields: ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'name', 'status', 'customer', 'origin', 'destination', 'quantity', 'active'] },
          { name: 'create', fields: ['code', 'name'] },
          { name: 'update', fields: ['name'], scopeId: 401361034870813 },
        ],
      },
    ],
  });

  await installBaselineRbacGrants(db);

  const whOrders = db.store.dataSourcesRolesResources.find((r) => r.roleName === 'ldx_warehouse' && r.name === 'latticeOrders');
  const whOrdersView = whOrders.actions.find((a) => a.name === 'view');
  const whOrdersCreate = whOrders.actions.find((a) => a.name === 'create');
  const whOrdersUpdate = whOrders.actions.find((a) => a.name === 'update');
  assert.ok(whOrdersView.fields.length >= 20);
  for (const col of ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'name', 'status']) {
    assert.ok(whOrdersView.fields.includes(col), `Expected ${col} in repaired latticeOrders view`);
  }
  assert.ok(whOrdersCreate.fields.length > 0 && !whOrdersCreate.fields.includes('organizationId'));
  assert.ok(whOrdersUpdate.fields.length > 0 && whOrdersUpdate.scopeId === 9001, 'Must preserve existing scopeId');

  const whLots = db.store.dataSourcesRolesResources.find((r) => r.roleName === 'ldx_warehouse' && r.name === 'latticeStockLots');
  const whLotsView = whLots.actions.find((a) => a.name === 'view');
  for (const col of ['id', 'createdAt', 'updatedAt', 'organizationId', 'lotCode', 'sku', 'productName', 'qtyOnHand', 'status']) {
    assert.ok(whLotsView.fields.includes(col), `Expected ${col} in repaired latticeStockLots view`);
  }
  assert.deepEqual(whLots.actions.find((a) => a.name === 'update').fields, ['qtyOnHand'], 'Non-empty write field locks must be preserved');

  // ldx_manager existing latticeOrders grant kept intact
  const mgrOrders = db.store.dataSourcesRolesResources.find((r) => r.roleName === 'ldx_manager' && r.name === 'latticeOrders');
  assert.equal(mgrOrders.actions.find((a) => a.name === 'update').scopeId, 401361034870813);
  assert.deepEqual(mgrOrders.actions.find((a) => a.name === 'create').fields, ['code', 'name']);

  // ldx_manager and ldx_director get read-only view grants on latticeDecisionTables; ldx_admin gets view/create/update; employee/warehouse do not
  for (const roleName of ['ldx_manager', 'ldx_director']) {
    const dmn = db.store.dataSourcesRolesResources.find((r) => r.roleName === roleName && r.name === 'latticeDecisionTables');
    assert.ok(dmn, `Expected latticeDecisionTables grant for ${roleName}`);
    assert.deepEqual(dmn.actions.map((a) => a.name), ['view']);
    for (const col of ['id', 'createdAt', 'updatedAt', 'organizationId', 'tableKey', 'name', 'hitPolicy', 'inputsJson', 'outputsJson', 'rulesJson', 'active']) {
      assert.ok(dmn.actions[0].fields.includes(col), `Missing ${col} on ${roleName} latticeDecisionTables view`);
    }
  }
  const admDmn = db.store.dataSourcesRolesResources.find((r) => r.roleName === 'ldx_admin' && r.name === 'latticeDecisionTables');
  assert.deepEqual(admDmn.actions.map((a) => a.name), ['view', 'create', 'update']);
  assert.equal(admDmn.actions.find((a) => a.name === 'create').fields.includes('organizationId'), false);
  assert.equal(db.store.dataSourcesRolesResources.find((r) => r.roleName === 'ldx_warehouse' && r.name === 'latticeDecisionTables'), undefined);
  assert.equal(db.store.dataSourcesRolesResources.find((r) => r.roleName === 'ldx_employee' && r.name === 'latticeDecisionTables'), undefined);

  // Idempotency check: second invocation performs zero creates/updates
  const beforeCounts = db.counts;
  await installWmsStockLotGrants(db);
  await installWmsOrderGrants(db);
  await installDecisionTableGrants(db);
  await installBaselineRbacGrants(db);
  assert.deepEqual(db.counts, beforeCounts, 'Second run must be completely idempotent with zero DB writes');

  await installIncidentManagerActionGrants(db);
  const afterIncidentFirst = db.counts;
  await installIncidentManagerActionGrants(db);
  assert.deepEqual(db.counts, afterIncidentFirst, 'Second installIncidentManagerActionGrants run must be idempotent');
});

test('R3 RBAC: LatticeFoundationPlugin boot lifecycle (start & afterStart) repairs grants idempotently', async () => {
  const origLoad = Module._load;
  class MockPlugin {
    constructor(app, options = {}) {
      this.app = app;
      this.db = app?.db;
      this.options = options;
    }
  }
  const Gateway = { registerRequestHandler() {}, unregisterRequestHandler() {} };
  Module._load = function mockedLoad(req, parent, isMain) {
    if (req === '@nocobase/server') return { Plugin: MockPlugin, Gateway };
    if (req === '@nocobase/database') return { defineCollection: (def) => def };
    return origLoad.call(this, req, parent, isMain);
  };
  try {
    delete require.cache[require.resolve('../src/server/index')];
    const PluginCls = require('../src/server/index');
    const mockDb = makeRbacDb({
      roles: ['ldx_warehouse', 'ldx_manager', 'ldx_director', 'ldx_admin'],
      resources: [
        { id: 1, roleName: 'ldx_warehouse', name: 'latticeOrders', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view', fields: [] }] },
        { id: 2, roleName: 'ldx_warehouse', name: 'latticeStockLots', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view', fields: [] }] },
      ],
    });
    mockDb.on = () => {};
    const listeners = {};
    const mockApp = {
      db: mockDb,
      once(evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); },
      resourceManager: { define() {}, use() {} },
      acl: { allow() {}, use() {}, registerSnippet() {} },
      pubSubManager: { subscribe() {}, publish() {} },
    };
    const plugin = new PluginCls(mockApp, {});
    await plugin.load();
    await plugin.start();

    const whOrdersView = mockDb.store.dataSourcesRolesResources.find((r) => r.roleName === 'ldx_warehouse' && r.name === 'latticeOrders').actions.find((a) => a.name === 'view');
    const whLotsView = mockDb.store.dataSourcesRolesResources.find((r) => r.roleName === 'ldx_warehouse' && r.name === 'latticeStockLots').actions.find((a) => a.name === 'view');
    const dirDmn = mockDb.store.dataSourcesRolesResources.find((r) => r.roleName === 'ldx_director' && r.name === 'latticeDecisionTables');
    assert.ok(whOrdersView.fields.includes('organizationId') && whOrdersView.fields.length >= 20);
    assert.ok(whLotsView.fields.includes('organizationId') && whLotsView.fields.length >= 20);
    assert.deepEqual(dirDmn.actions.map((a) => a.name), ['view']);

    const afterStartCountBefore = mockDb.counts;
    for (const fn of listeners.afterStart || []) fn();
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(mockDb.counts, afterStartCountBefore, 'afterStart after start() must be a no-op');
    await plugin.unload();
  } finally {
    Module._load = origLoad;
  }
});
