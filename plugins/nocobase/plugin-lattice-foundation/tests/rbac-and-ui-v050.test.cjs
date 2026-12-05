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
const fs = require('node:fs');
const path = require('node:path');

const WORKTREE_ROOT = path.resolve(__dirname, '../../../..');
const FOUNDATION_DIR = path.join(WORKTREE_ROOT, 'plugins/nocobase/plugin-lattice-foundation');
const STUDIO_DIR = path.join(WORKTREE_ROOT, 'plugins/nocobase/plugin-dxos-studio');
const PARA_DIR = path.join(WORKTREE_ROOT, 'plugins/nocobase/plugin-dxos-para');
const BLOCKS_DIR = path.join(WORKTREE_ROOT, 'plugins/nocobase/plugin-dxos-blocks');

function withMockedNocobase(fn) {
  const origLoad = Module._load;
  class MockMigration { constructor(context = {}) { this.context = context; } }
  class MockPlugin {
    constructor(app, options = {}) {
      this.app = app;
      this.db = app?.db;
      this.options = options;
    }
  }
  Module._load = function mockedLoad(request, parent, isMain) {
    if (request === '@nocobase/server') return { Migration: MockMigration, Plugin: MockPlugin };
    if (request === '@nocobase/database') return { defineCollection: (def) => def };
    return origLoad.call(this, request, parent, isMain);
  };
  return Promise.resolve().then(() => fn()).finally(() => {
    Module._load = origLoad;
  });
}

function createReactHarness() {
  let state = [];
  let cursor = 0;
  let effects = [];
  let cleanups = [];
  const React = {
    Fragment: Symbol.for('react.fragment'),
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false) };
    },
    useState(init) {
      const idx = cursor++;
      if (!(idx in state)) state[idx] = typeof init === 'function' ? init() : init;
      const setState = (val) => {
        state[idx] = typeof val === 'function' ? val(state[idx]) : val;
      };
      return [state[idx], setState];
    },
    useRef(init) {
      const idx = cursor++;
      if (!(idx in state)) state[idx] = { current: init };
      return state[idx];
    },
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useEffect(fn, deps) {
      const idx = cursor++;
      const prev = state[idx];
      if (!prev || !deps || deps.some((d, i) => !Object.is(d, prev.deps?.[i]))) {
        state[idx] = { deps };
        effects.push({ idx, fn });
      }
    },
  };
  const render = (Comp, props = {}) => {
    cursor = 0;
    const node = Comp(props);
    return resolveNodes(node);
  };
  const resolveNodes = (node) => {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(resolveNodes);
    if (typeof node.type === 'function') return resolveNodes(node.type(node.props));
    if (Array.isArray(node.children)) {
      return { ...node, children: node.children.map(resolveNodes) };
    }
    return node;
  };
  const flushEffects = async () => {
    let guard = 0;
    while (effects.length && guard++ < 15) {
      const batch = effects.splice(0, effects.length);
      for (const eff of batch) {
        const ret = await eff.fn();
        if (typeof ret === 'function') cleanups.push(ret);
      }
      await new Promise((r) => setTimeout(r, 5));
    }
  };
  const mountAndFlush = async (Comp, props = {}) => {
    let tree = render(Comp, props);
    await flushEffects();
    tree = render(Comp, props);
    await flushEffects();
    tree = render(Comp, props);
    return tree;
  };
  const unmount = () => {
    while (cleanups.length) {
      try { cleanups.pop()(); } catch {}
    }
    state = [];
    effects = [];
  };
  return { React, render, flushEffects, mountAndFlush, unmount };
}

function collectNodes(node, pred, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, pred, acc);
    return acc;
  }
  if (pred(node)) acc.push(node);
  if (Array.isArray(node.children)) collectNodes(node.children, pred, acc);
  return acc;
}

function textOf(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object' && Array.isArray(node.children)) return textOf(node.children);
  return '';
}

function makeRbacFixtureDb() {
  const users = [
    { id: 1, username: 'root', active: true },
    { id: 2, username: 'admin_a', active: true },
    { id: 3, username: 'director_a', active: true },
    { id: 4, username: 'manager_a', active: true },
    { id: 5, username: 'employee_a', active: true },
    { id: 6, username: 'driver_a', active: true },
    { id: 7, username: 'warehouse_a', active: true },
    { id: 8, username: 'operator_a', active: true },
    { id: 9, username: 'dispatcher_a', active: true },
    { id: 10, username: 'employee_2', active: true },
  ];
  const roles = [
    { name: 'root', allowConfigure: true, snippets: ['*'] },
    { name: 'admin', allowConfigure: true, snippets: ['pm'] },
    { name: 'ldx_admin', allowConfigure: true, snippets: ['pm.*'] },
    { name: 'ldx_director', allowConfigure: false, snippets: [] },
    { name: 'ldx_manager', allowConfigure: false, snippets: [] },
    { name: 'ldx_employee', allowConfigure: false, snippets: [] },
    { name: 'ldx_driver', allowConfigure: false, snippets: [] },
    { name: 'ldx_warehouse', allowConfigure: false, snippets: [] },
    { name: 'ldx_operator', allowConfigure: false, snippets: [] },
    { name: 'ldx_dispatcher', allowConfigure: false, snippets: [] },
  ];
  const rolesUsers = [
    { userId: 1, roleName: 'root' },
    { userId: 2, roleName: 'ldx_admin' },
    { userId: 3, roleName: 'ldx_director' },
    { userId: 4, roleName: 'ldx_manager' },
    { userId: 5, roleName: 'ldx_employee' },
    { userId: 6, roleName: 'ldx_driver' },
    { userId: 7, roleName: 'ldx_warehouse' },
    { userId: 8, roleName: 'ldx_operator' },
    { userId: 9, roleName: 'ldx_dispatcher' },
    { userId: 10, roleName: 'ldx_employee' },
  ];
  const latticeOrganizations = [
    { id: 1, organizationId: 'demo-org', code: 'demo-org', name: 'Demo', status: 'active', isDemo: true, active: true },
    { id: 2, organizationId: 'native-ui-lab', code: 'native-ui-lab', name: 'Mekong MedCold', status: 'active', active: true },
  ];
  const latticeEmployees = users.slice(1).map((u, idx) => ({
    id: 100 + idx,
    userId: u.id,
    organizationId: 'native-ui-lab',
    departmentId: 1,
    active: true,
    code: `EMP-${u.id}`,
    name: u.username,
  }));
  const tables = {
    users,
    roles,
    rolesUsers,
    latticeOrganizations,
    latticeEmployees,
    latticePkiKeys: [],
    latticeCryptoLedger: [],
    latticeApiKeys: [],
    latticeConnectors: [],
    latticeNotificationDeliveries: [],
    latticeSlaPolicies: [],
    latticeDelegations: [],
    latticeOrders: [],
    latticeRequests: [],
    latticeServiceTickets: [],
    latticeFrozenSnapshots: [],
    latticeParaDocuments: [],
    latticeParaChunks: [],
    latticeAuditLogs: [],
  };
  const match = (row, filter = {}) => Object.entries(filter || {}).every(([k, v]) => {
    if (k === '$or' && Array.isArray(v)) return v.some((sub) => match(row, sub));
    if (v && typeof v === 'object' && '$in' in v) return v.$in.includes(row[k]);
    if (v && typeof v === 'object' && '$ne' in v) return row[k] !== v.$ne;
    return row[k] === v;
  });
  let seq = 1;
  const db = {
    sequelize: {
      getDialect: () => 'sqlite',
      transaction: async (cb) => cb({ id: 'tx-1' }),
    },
    getRepository(name) {
      if (!(name in tables)) return null;
      return {
        find: async ({ filter, sort, offset = 0, limit = 100 } = {}) => {
          let rows = tables[name].filter((r) => match(r, filter));
          if (Array.isArray(sort) && sort.length) {
            const first = String(sort[0]);
            const desc = first.startsWith('-');
            const key = desc ? first.slice(1) : first;
            rows = [...rows].sort((a, b) => (a[key] === b[key] ? 0 : (a[key] > b[key] ? 1 : -1) * (desc ? -1 : 1)));
          }
          return rows.slice(offset, offset + limit);
        },
        findOne: async ({ filter } = {}) => tables[name].find((r) => match(r, filter)) || null,
        count: async ({ filter } = {}) => tables[name].filter((r) => match(r, filter)).length,
        create: async ({ values }) => {
          const row = { id: seq++, createdAt: new Date().toISOString(), ...values };
          tables[name].push(row);
          return row;
        },
        update: async ({ filter, filterByTk, values }) => {
          let count = 0;
          for (const row of tables[name]) {
            if ((filterByTk != null && row.id === filterByTk) || (filter && match(row, filter))) {
              Object.assign(row, values);
              count += 1;
            }
          }
          return count;
        },
        destroy: async ({ filter }) => {
          const before = tables[name].length;
          tables[name] = tables[name].filter((r) => !match(r, filter));
          return before - tables[name].length;
        },
      };
    },
  };
  return { db, tables };
}

function makeHttpCtx(user, role, { method = 'GET', params = {}, values = {} } = {}) {
  return {
    method,
    query: method === 'GET' ? params : {},
    request: { body: method !== 'GET' ? values : {} },
    state: {
      currentUser: user,
      currentRole: role,
      currentRoles: [role],
    },
    action: { params: { ...params, values } },
    throw(status, message, extra = {}) {
      throw Object.assign(new Error(message || `HTTP ${status}`), { status, ...extra });
    },
  };
}

test('M5-1: PKI Ledger RBAC, director read-only block, Admin-only rotateKey, and root native-ui-lab org fallback', async () => {
  const prevMaster = process.env.DX_PKI_MASTER_KEY;
  process.env.DX_PKI_MASTER_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  try {
    const { registerPkiLedger } = require(path.join(FOUNDATION_DIR, 'src/server/pki-ledger.js'));
    const { db, tables } = makeRbacFixtureDb();
    let ledgerDef = null;
    registerPkiLedger({
      db,
      resourceManager: { define: (def) => { ledgerDef = def; } },
      acl: { allow() {} },
    });
    const actions = ledgerDef.actions;

    // root without organizationId falls back to native-ui-lab
    const rootCtx = makeHttpCtx(tables.users[0], 'root');
    await actions.status(rootCtx, async () => {});
    assert.equal(rootCtx.body.organizationId, 'native-ui-lab');

    // Allowed read roles: root, ldx_admin, ldx_director, ldx_manager
    for (const [uid, role] of [[1, 'root'], [2, 'ldx_admin'], [3, 'ldx_director'], [4, 'ldx_manager']]) {
      const user = tables.users.find((u) => u.id === uid);
      for (const act of ['publicKey', 'entries', 'status', 'verify', 'exportProof']) {
        const ctx = makeHttpCtx(user, role, { method: 'GET' });
        await actions[act](ctx, async () => {});
        assert.equal(ctx.body.organizationId || tables.latticePkiKeys[0].organizationId, 'native-ui-lab');
      }
    }

    // Operational roles must get 403 on all dxosLedger read endpoints
    for (const [uid, role] of [
      [5, 'ldx_employee'],
      [6, 'ldx_driver'],
      [7, 'ldx_warehouse'],
      [8, 'ldx_operator'],
      [9, 'ldx_dispatcher'],
    ]) {
      const user = tables.users.find((u) => u.id === uid);
      for (const act of ['publicKey', 'entries', 'status', 'verify', 'exportProof']) {
        await assert.rejects(
          () => actions[act](makeHttpCtx(user, role), async () => {}),
          (err) => err.status === 403,
          `${role} must get 403 on dxosLedger:${act}`,
        );
      }
      await assert.rejects(
        () => actions.verifySignature(makeHttpCtx(user, role, {
          method: 'POST',
          values: { payload: { hello: 1 }, signatureBase64: 'abc' },
        }), async () => {}),
        (err) => err.status === 403,
      );
    }

    // ldx_director blocked from signDocument and rotateKey (403)
    const directorUser = tables.users.find((u) => u.id === 3);
    tables.latticeOrders.push({ id: 77, organizationId: 'native-ui-lab', code: 'ORD-77', status: 'completed', requesterId: 103 });
    await assert.rejects(
      () => actions.signDocument(makeHttpCtx(directorUser, 'ldx_director', {
        method: 'POST',
        values: { targetCollection: 'latticeOrders', targetRecordId: 77 },
      }), async () => {}),
      (err) => err.status === 403,
    );
    await assert.rejects(
      () => actions.rotateKey(makeHttpCtx(directorUser, 'ldx_director', { method: 'POST' }), async () => {}),
      (err) => err.status === 403,
    );

    // rotateKey strictly Admin-only (manager denied, admin allowed)
    const managerUser = tables.users.find((u) => u.id === 4);
    const adminUser = tables.users.find((u) => u.id === 2);
    await assert.rejects(
      () => actions.rotateKey(makeHttpCtx(managerUser, 'ldx_manager', { method: 'POST' }), async () => {}),
      (err) => err.status === 403,
    );
    const rotCtx = makeHttpCtx(adminUser, 'ldx_admin', { method: 'POST' });
    await actions.rotateKey(rotCtx, async () => {});
    assert.ok(rotCtx.body.newKeyId);
  } finally {
    if (prevMaster === undefined) delete process.env.DX_PKI_MASTER_KEY;
    else process.env.DX_PKI_MASTER_KEY = prevMaster;
  }
});

test('M5-2: Governance, Notify, API Keys, Delegations, SLA & P.A.R.A. 7-Role RBAC + dryRun zero DB write + SMTP error normalization', async () => {
  const { registerDataGovernance } = require(path.join(FOUNDATION_DIR, 'src/server/data-governance.js'));
  const { registerOmnichannelNotify, dispatchChannelNotification } = require(path.join(FOUNDATION_DIR, 'src/server/omnichannel-notify.js'));
  const { registerPaasApiKeys } = require(path.join(FOUNDATION_DIR, 'src/server/paas-api-keys.js'));
  const { registerSlaEngine } = require(path.join(FOUNDATION_DIR, 'src/server/sla-engine.js'));
  const { createDxosDelegationsActions } = require(path.join(STUDIO_DIR, 'src/server/delegation-engine.js'));
  const { createParaActions } = require(path.join(PARA_DIR, 'src/server/para-resource.js'));

  const { db, tables } = makeRbacFixtureDb();
  const resources = {};
  const mockApp = {
    db,
    resourceManager: { define: (def) => { resources[def.name] = def.actions; } },
    acl: { allow() {} },
  };
  registerDataGovernance(mockApp);
  registerOmnichannelNotify(mockApp);
  registerPaasApiKeys(mockApp);
  registerSlaEngine(mockApp);
  const dlgActions = createDxosDelegationsActions(db);
  const paraActions = createParaActions(db);

  // 1. dxosDataGov:tierSummary & latticeSla:policies & latticePara:indexHealth: allow director/manager/admin/root, 403 others
  const rootDefaultGovCtx = makeHttpCtx(tables.users[0], 'root');
  await resources.dxosDataGov.tierSummary(rootDefaultGovCtx, async () => {});
  assert.equal(rootDefaultGovCtx.body.organizationId, 'native-ui-lab', 'root without organizationId must resolve native-ui-lab on dxosDataGov');
  await assert.rejects(
    () => resources.dxosDataGov.tierSummary(makeHttpCtx(tables.users[0], 'root', { params: { organizationId: 'bad org!' } }), async () => {}),
    { status: 400, code: 'DATA_GOV_ORG_REQUIRED' },
  );
  for (const [uid, role] of [[1, 'root'], [2, 'ldx_admin'], [3, 'ldx_director'], [4, 'ldx_manager']]) {
    const u = tables.users.find((x) => x.id === uid);
    const rootParams = role === 'root' ? { params: { organizationId: 'native-ui-lab' } } : {};
    await resources.dxosDataGov.tierSummary(makeHttpCtx(u, role, rootParams), async () => {});
    await resources.latticeSla.policies(makeHttpCtx(u, role, rootParams), async () => {});
    await paraActions.indexHealth(makeHttpCtx(u, role, rootParams), async () => {});
  }
  for (const [uid, role] of [
    [5, 'ldx_employee'],
    [6, 'ldx_driver'],
    [7, 'ldx_warehouse'],
    [8, 'ldx_operator'],
    [9, 'ldx_dispatcher'],
  ]) {
    const u = tables.users.find((x) => x.id === uid);
    await assert.rejects(() => resources.dxosDataGov.tierSummary(makeHttpCtx(u, role), async () => {}), { status: 403 });
    await assert.rejects(() => resources.latticeSla.policies(makeHttpCtx(u, role), async () => {}), { status: 403 });
    await assert.rejects(() => paraActions.indexHealth(makeHttpCtx(u, role), async () => {}), { status: 403 });
  }

  // 2. dxosNotify:channels requires operator/admin
  for (const [uid, role] of [[1, 'root'], [2, 'ldx_admin'], [8, 'ldx_operator']]) {
    const u = tables.users.find((x) => x.id === uid);
    const rootParams = role === 'root' ? { params: { organizationId: 'native-ui-lab' } } : {};
    await resources.dxosNotify.channels(makeHttpCtx(u, role, rootParams), async () => {});
  }
  for (const [uid, role] of [[3, 'ldx_director'], [4, 'ldx_manager'], [5, 'ldx_employee'], [6, 'ldx_driver'], [7, 'ldx_warehouse'], [9, 'ldx_dispatcher']]) {
    const u = tables.users.find((x) => x.id === uid);
    await assert.rejects(() => resources.dxosNotify.channels(makeHttpCtx(u, role), async () => {}), { status: 403 });
  }

  // 3. omnichannel dryRun: true does NOT call persistDeliveryAudit (zero DB writes) & SMTP error normalized
  const prevMaster = process.env.DX_VAULT_MASTER_KEY;
  process.env.DX_VAULT_MASTER_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  try {
    const { encryptVaultSecrets } = require(path.join(FOUNDATION_DIR, 'src/server/connector-vault.js'));
    tables.latticeConnectors.push({
      id: 1,
      organizationId: 'native-ui-lab',
      connectorKey: 'smtp-lab',
      connectorType: 'smtp_notify',
      appType: 'email_smtp',
      baseUrl: 'smtp://smtp.partner.example:587',
      secretsEncrypted: encryptVaultSecrets({
        host: 'smtp.partner.example',
        port: 587,
        username: 'mailer',
        password: 'super_secret_smtp_password',
        fromEmail: 'noreply@partner.example',
      }),
      active: true,
    });
    const beforeCount = tables.latticeNotificationDeliveries.length;
    const dryRes = await dispatchChannelNotification(
      db,
      { organizationId: 'native-ui-lab', channel: 'smtp', to: 'ops@partner.example', title: 'Test', body: 'Hello', dryRun: true },
      { env: { DX_VAULT_MASTER_KEY: process.env.DX_VAULT_MASTER_KEY }, skipDnsCheck: true },
    );
    assert.equal(dryRes.ok, true);
    assert.equal(dryRes.dryRun, true);
    assert.equal(tables.latticeNotificationDeliveries.length, beforeCount, 'dryRun: true must NEVER persist audit row');

    const failRes = await dispatchChannelNotification(
      db,
      { organizationId: 'native-ui-lab', channel: 'smtp', from: 'noreply@partner.example', to: 'ops@partner.example', title: 'Fail', body: 'Hello', dryRun: false },
      {
        env: { DX_VAULT_MASTER_KEY: process.env.DX_VAULT_MASTER_KEY },
        skipDnsCheck: true,
        netConnectImpl: () => {
          const EventEmitter = require('node:events');
          const sock = new EventEmitter();
          sock.setTimeout = () => {};
          sock.destroy = () => {};
          process.nextTick(() => sock.emit('error', new Error('connect ECONNREFUSED 203.0.113.10:587')));
          return sock;
        },
      },
    );
    assert.equal(failRes.ok, false);
    assert.match(String(failRes.errorMessage || ''), /SMTP connection refused/);
    assert.equal(failRes.errorMessage.includes('super_secret_smtp_password'), false);
  } finally {
    if (prevMaster === undefined) delete process.env.DX_VAULT_MASTER_KEY;
    else process.env.DX_VAULT_MASTER_KEY = prevMaster;
  }

  // 4. dxosApiKeys:issue strictly Admin-only (403 for ldx_director, ldx_manager, ldx_employee)
  for (const [uid, role] of [[3, 'ldx_director'], [4, 'ldx_manager'], [5, 'ldx_employee']]) {
    const u = tables.users.find((x) => x.id === uid);
    await assert.rejects(
      () => resources.dxosApiKeys.issue(makeHttpCtx(u, role, { method: 'POST', values: { name: 'key-1', scopes: ['read'] } }), async () => {}),
      { status: 403 },
    );
  }
  const issuedCtx = makeHttpCtx(tables.users[1], 'ldx_admin', {
    method: 'POST',
    values: { name: 'admin-key', scopes: ['read'], targetUserId: 5 },
  });
  await resources.dxosApiKeys.issue(issuedCtx, async () => {});
  assert.ok(issuedCtx.body.token);

  // 5. dxosDelegations:create strictly ['root', 'admin', 'ldx_admin', 'ldx_manager']
  const futureEnd = new Date(Date.now() + 86_400_000).toISOString();
  for (const [uid, role] of [[3, 'ldx_director'], [5, 'ldx_employee']]) {
    const u = tables.users.find((x) => x.id === uid);
    await assert.rejects(
      () => dlgActions.create(makeHttpCtx(u, role, {
        method: 'POST',
        values: { delegateUserId: 10, roleName: 'ldx_employee', endsAt: futureEnd },
      }), async () => {}),
      { status: 403 },
    );
  }
  const mgrDlgCtx = makeHttpCtx(tables.users.find((u) => u.id === 4), 'ldx_manager', {
    method: 'POST',
    values: { delegateUserId: 10, roleName: 'ldx_manager', endsAt: futureEnd },
  });
  await dlgActions.create(mgrDlgCtx, async () => {});
  assert.equal(mgrDlgCtx.body.delegation.roleName, 'ldx_manager');
});

test('M5-3: uiLayouts:listAccessible filters by rolesDesktopRoutes + org, ldx_director stays read-only, OTEL disabled keeps recordedSpans=0', async () => {
  const { createPortalOrgScopeMiddleware } = require(path.join(FOUNDATION_DIR, 'src/server/native-portals.js'));
  const { rolePresets } = require(path.join(FOUNDATION_DIR, 'src/server/native-roles.js'));
  const { createOtelExporter } = require(path.join(FOUNDATION_DIR, 'src/server/otel-exporter.js'));

  const tables = {
    uiLayouts: [
      { uid: 'admin-layout-model', title: 'Admin', routePath: '/admin', enabled: true },
      { uid: 'ldx-portal-logistics', title: 'Logistics', routePath: '/p/logistics', enabled: true },
      { uid: 'ldx-portal-procurement', title: 'Procurement', routePath: '/p/procurement', enabled: true },
    ],
    desktopRoutes: [
      { id: 1, type: 'flowPage', schemaUid: 'orders_page', title: 'Orders' },
      { id: 2, type: 'flowPage', schemaUid: 'proc_page', title: 'Proc' },
    ],
    desktopRoutesUiLayouts: [
      { desktopRouteId: 1, uiLayoutUid: 'ldx-portal-logistics' },
      { desktopRouteId: 2, uiLayoutUid: 'ldx-portal-procurement' },
    ],
    rolesDesktopRoutes: [
      { desktopRouteId: 1, roleName: 'ldx_driver' },
    ],
    roles: [
      { name: 'ldx_driver', allowConfigure: false, snippets: [] },
    ],
    latticeEmployees: [
      { id: 1, userId: 6, organizationId: 'native-ui-lab', active: true },
    ],
    applicationPlugins: [],
  };
  const portalDb = {
    getRepository: (name) => (name in tables ? {
      find: async ({ filter } = {}) => tables[name].filter((r) => !filter || Object.entries(filter).every(([k, v]) => r[k] === v)),
      findOne: async ({ filter } = {}) => tables[name].find((r) => !filter || Object.entries(filter).every(([k, v]) => r[k] === v)) || null,
    } : null),
  };
  const mw = createPortalOrgScopeMiddleware(portalDb);
  const ctx = {
    state: { currentUser: { id: 6 }, currentRole: 'ldx_driver', currentRoles: ['ldx_driver'] },
    action: { resourceName: 'uiLayouts', actionName: 'listAccessible', params: {} },
  };
  await mw(ctx, async () => {
    ctx.body = { data: [...tables.uiLayouts] };
  });
  assert.deepEqual(ctx.body.data.map((l) => l.uid), ['ldx-portal-logistics']);

  const directorPreset = rolePresets().find((p) => p.name === 'ldx_director');
  assert.equal(directorPreset.allowConfigure, false);
  assert.ok(directorPreset.resources.every((r) => r.actions.every((a) => a.name === 'view')));

  const exporter = createOtelExporter({ serviceName: 'test', endpoint: '', flushIntervalMs: 0 });
  const traceMw = exporter.traceMiddleware();
  await traceMw({ method: 'GET', path: '/api/app:getLang', headers: {}, state: {}, set() {} }, async () => {});
  const stats = exporter.getOtelStats();
  assert.equal(stats.recordedSpans, 0);
  assert.equal(stats.queuedSpans, 0);
  assert.equal(stats.droppedSpans, 0);
});

test('M5-4: OpenPaw branding SVG/PNG, single Notification Bell, non-overlapping Footer & Mobile PWA title/AI cleanup', async () => {
  const { BRAND_LOGO_PATH, OPENPAW_LOGO_PNG_PATH, LATTICE_BRAND_SVG, createPublicBrandingGatewayHandler } = require(path.join(FOUNDATION_DIR, 'src/server/public-branding.js'));
  const { createTopbarNotificationBell, createNotificationBellProvider } = require(path.join(FOUNDATION_DIR, 'src/client/notification-bell.js'));
  const { createNativeBuilderNavigation } = require(path.join(FOUNDATION_DIR, 'src/client/native-builder-navigation.js'));
  const { injectMobilePwaHead } = require(path.join(FOUNDATION_DIR, 'src/server/mobile-pwa.js'));
  const { createMobileFieldPwa } = require(path.join(FOUNDATION_DIR, 'src/client-v2/mobile-field-pwa.js'));

  // 1. OpenPaw branding
  assert.equal(BRAND_LOGO_PATH, '/v/lattice-brand.svg');
  assert.equal(OPENPAW_LOGO_PNG_PATH, '/v/openpaw-logo.png');
  assert.ok(!LATTICE_BRAND_SVG.includes('#0284c7'), 'Must not contain old blue checkmark placeholder');
  assert.ok(LATTICE_BRAND_SVG.includes('data:image/png;base64,'), 'Must embed OpenPaw PNG logo');
  const handler = createPublicBrandingGatewayHandler();
  let pngBytes = null;
  let pngType = '';
  const handled = await handler({ method: 'GET', url: '/v/openpaw-logo.png' }, {
    writeHead(_status, h) { pngType = h['Content-Type']; },
    end(buf) { pngBytes = buf; },
  });
  assert.equal(handled, true);
  assert.equal(pngType, 'image/png');
  assert.ok(Buffer.isBuffer(pngBytes) && pngBytes.length > 10000);

  // 2. Single notification bell across simultaneous Topbar + Floating renders
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  try {
    globalThis.window = {
      location: { pathname: '/p/incidents', search: '' },
      addEventListener() {},
      removeEventListener() {},
    };
    const headChildren = [];
    globalThis.document = {
      visibilityState: 'hidden',
      querySelectorAll: () => [],
      getElementById: () => null,
      createElement: (tag) => ({ tagName: tag, id: '', textContent: '' }),
      head: { appendChild: (el) => headChildren.push(el) },
    };
    const registeredComps = {};
    const bellApp = { addComponents: (m) => Object.assign(registeredComps, m) };
    const api = { auth: { token: 'tok-1', role: 'ldx_manager' }, request: async () => ({ data: { data: { unreadCount: 0, items: [] } } }) };
    const h1 = createReactHarness();
    const h2 = createReactHarness();
    const BellA = createTopbarNotificationBell({ useAPIClient: () => api }, h1.React, {}, bellApp);
    const BellB = createTopbarNotificationBell({ useAPIClient: () => api }, h2.React, {}, bellApp);
    assert.equal(typeof registeredComps.Inbox, 'function');
    assert.equal(registeredComps.Inbox(), null, 'Built-in NocoBase Inbox bell must be suppressed');
    const treeA = await h1.mountAndFlush(BellA, { variant: 'topbar', pathname: '/p/incidents' });
    assert.ok(headChildren.some((el) => el.id === 'ldx-suppress-builtin-inbox-bell'));
    const treeB = h2.render(BellB, { variant: 'topbar', pathname: '/p/incidents' });
    assert.ok(collectNodes(treeA, (n) => n.props?.['data-testid'] === 'ldx-notification-bell-wrap').length === 1);
    assert.equal(treeB, null, 'Second Topbar bell in same render commit must self-suppress');

    const hFloat = createReactHarness();
    const FloatBell = createNotificationBellProvider({ useAPIClient: () => api }, hFloat.React, {}, {}, { hasTopbar: false });
    const floatTree = hFloat.render(FloatBell, { pathname: '/v/mobile', children: hFloat.React.createElement('div', null, 'm') });
    assert.equal(collectNodes(floatTree, (n) => n.props?.['data-testid'] === 'ldx-notification-bell-wrap').length, 0, 'Floating bell must suppress when Topbar bell owns active slot');
    h1.unmount();
    h2.unmount();
    hFloat.unmount();
  } finally {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }

  // 3. Footer no longer fixed overlapping bottom-center
  const hNav = createReactHarness();
  const { createNativePortalManager } = require(path.join(FOUNDATION_DIR, 'src/client/native-portal-manager.js'));
  class NativeModel { render() { return 'native runtime shell'; } }
  let navModel;
  class V2AdminModel { render() { return hNav.React.createElement('div', null, 'v2'); } }
  class V2MenuItem {}
  const navApp = {
    flowEngine: {
      getModelClass: () => NativeModel,
      registerModels: () => {},
      flowSettings: { enabled: false, async enable() {}, async disable() {} },
    },
    layoutManager: { hasLayout: () => false, registerLayout: () => {} },
    pluginSettingsManager: { add() {} },
    router: { add: () => {} },
  };
  const navClient = {
    AdminProvider: 'AdminProvider',
    PinnedPluginList: 'NativeTools',
    SchemaComponent: 'Schema',
    PagePopups: 'Popups',
    useAllAccessDesktopRoutes: () => ({ allAccessRoutes: [], refresh: async () => {} }),
    useUIConfigurationPermissions: () => ({ allowConfigUI: false }),
    useDesignable: () => ({ designable: false }),
    useAPIClient: () => ({ auth: { role: 'ldx_employee' }, request: async () => ({ data: { data: [] } }) }),
  };
  const navRouter = { Link: 'Link', Outlet: 'Outlet', useLocation: () => ({ pathname: '/p/logistics', search: '' }), useNavigate: () => () => {} };
  const antdStub = Object.fromEntries(['Input', 'Button', 'Alert', 'Select', 'Space', 'Card', 'Dropdown'].map((k) => [k, k]));
  const navPm = createNativePortalManager(navClient, hNav.React, antdStub, navApp, navRouter);
  const AdminLayout = createNativeBuilderNavigation(navClient, hNav.React, antdStub, navApp, {
    clientV2: { AdminLayoutModel: V2AdminModel, AdminLayoutMenuItemModel: V2MenuItem, getAdminLayoutModel(_e, opts) { navModel = new opts.use(); return navModel; } },
    router: navRouter,
    flow: { FlowModelRenderer: 'FlowModelRenderer' },
    portalManager: navPm,
  });
  AdminLayout({});
  const navTree = hNav.render(() => navModel.render().children[0]);
  const footer = collectNodes(navTree, (n) => n.type === 'footer' && n.props?.className === 'ldx-clause52-attribution')[0];
  assert.ok(footer);
  assert.notEqual(footer.props.style.position, 'fixed');
  assert.equal(footer.props.style.bottom, undefined);
  hNav.unmount();

  // 3b. BuilderShell on /admin/lattice-workspace (workspaceMode) must NOT force-disable Visual UI Editor when allowConfigUI is true
  const prevWinWs = globalThis.window;
  try {
    globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
    const hWs = createReactHarness();
    let wsModel;
    const flowCalls = [];
    const wsRoutes = [];
    const wsApp = {
      flowEngine: {
        getModelClass: () => NativeModel,
        getModel: () => null,
        loadModel: async (arg) => ({ uid: typeof arg === 'string' ? arg : arg?.uid }),
        registerModels: () => {},
        flowSettings: { enabled: false, async enable() { this.enabled = true; flowCalls.push('enable'); }, async disable() { this.enabled = false; flowCalls.push('disable'); } },
      },
      layoutManager: { hasLayout: () => false, registerLayout: () => {} },
      pluginSettingsManager: { add() {} },
      router: { add: (name, cfg) => wsRoutes.push({ name, cfg }) },
    };
    const wsClient = {
      ...navClient,
      useUIConfigurationPermissions: () => ({ allowConfigUI: true }),
      useDesignable: () => ({ designable: true }),
      useAPIClient: () => ({
        auth: { role: 'ldx_admin' },
        request: async () => ({ data: { data: [] } }),
      }),
    };
    const wsRouter = { Link: 'Link', Outlet: 'Outlet', useLocation: () => ({ pathname: '/admin/lattice-workspace', search: '' }), useNavigate: () => () => {} };
    const wsAntd = { ...antdStub, Tabs: 'Tabs', Empty: 'Empty', ConfigProvider: 'ConfigProvider' };
    const wsPm = createNativePortalManager(wsClient, hWs.React, wsAntd, wsApp, wsRouter);
    const WsLayout = createNativeBuilderNavigation(wsClient, hWs.React, wsAntd, wsApp, {
      clientV2: { AdminLayoutModel: V2AdminModel, AdminLayoutMenuItemModel: V2MenuItem, getAdminLayoutModel(_e, opts) { wsModel = new opts.use(); return wsModel; } },
      router: wsRouter,
      flow: { FlowModelRenderer: ({ model: fm }) => hWs.React.createElement('div', { 'data-testid': 'mock-flow-renderer', 'data-uid': fm?.uid }) },
      portalManager: wsPm,
    });
    WsLayout({});
    hWs.render(() => wsModel.render().children[0]);
    await hWs.flushEffects();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(wsApp.flowEngine.flowSettings.enabled, true, 'workspaceMode must allow Visual UI Editor when allowConfigUI is true');
    assert.equal(flowCalls.includes('disable'), false);
    hWs.unmount();

    const hWsPage = createReactHarness();
    const wsPageRoutes = [];
    const wsPageApp = {
      ...wsApp,
      router: { add: (name, cfg) => wsPageRoutes.push({ name, cfg }) },
    };
    const wsPagePm = createNativePortalManager(wsClient, hWsPage.React, wsAntd, wsPageApp, wsRouter);
    createNativeBuilderNavigation(wsClient, hWsPage.React, wsAntd, wsPageApp, {
      clientV2: { AdminLayoutModel: V2AdminModel, AdminLayoutMenuItemModel: V2MenuItem, getAdminLayoutModel(_e, opts) { return new opts.use(); } },
      router: wsRouter,
      flow: { FlowModelRenderer: ({ model: fm }) => hWsPage.React.createElement('div', { 'data-testid': 'mock-flow-renderer', 'data-uid': fm?.uid }) },
      portalManager: wsPagePm,
    });
    const wsRoute = wsPageRoutes.find((r) => r.cfg?.path === '/admin/lattice-workspace');
    assert.ok(typeof wsRoute?.cfg?.Component === 'function', 'admin.lattice-workspace route must be registered');
    hWsPage.render(wsRoute.cfg.Component);
    await hWsPage.flushEffects();
    await new Promise((r) => setTimeout(r, 20));
    const wsPageTree = hWsPage.render(wsRoute.cfg.Component);
    try {
      assert.ok(collectNodes(wsPageTree, (n) => n.props?.['data-testid'] === 'ldx-workspace-editable-grid').length === 1, 'native-builder-navigation must forward { flow, clientV2 } so ldx-workspace-editable-grid mounts');
      assert.ok(collectNodes(wsPageTree, (n) => n.props?.['data-testid'] === 'mock-flow-renderer' && n.props?.['data-uid'] === 'ldx-workspace-home-grid').length === 1, 'FlowModelRenderer from options.flow must render ldx-workspace-home-grid');
    } finally {
      hWsPage.unmount();
    }
  } finally {
    if (prevWinWs === undefined) delete globalThis.window; else globalThis.window = prevWinWs;
  }

  // 4. Mobile PWA title & no dxosAi:agentChat 404 fallback + public-form-html OpenPaw favicon & VN serviceType labels
  const injected = injectMobilePwaHead('<!doctype html><html><head><title>NocoBase</title></head><body></body></html>', { precacheAssets: [] });
  assert.ok(injected.includes('<title>LatticeDX Field PWA</title>'));
  assert.ok(!fs.readFileSync(path.join(FOUNDATION_DIR, 'src/client-v2/mobile-field-pwa.js'), 'utf8').includes('dxosAi:agentChat'));
  void createMobileFieldPwa;

  const { renderPublicFormHtml } = require(path.join(FOUNDATION_DIR, 'src/server/public-form-html.js'));
  const ssrHtml = renderPublicFormHtml({
    slug: 'it-intake',
    nonce: 'nonce-12345678',
    formMeta: {
      slug: 'it-intake',
      title: 'IT Support',
      fields: [{ name: 'serviceType', label: 'Loại dịch vụ', type: 'select', options: ['it_support', 'facilities', 'hr_request', 'leave'], required: true }],
      honeypotField: '_hp',
      active: true,
    },
  });
  const iconTag = /<link rel="icon"[^>]+>/.exec(ssrHtml)?.[0] || '';
  assert.ok(iconTag && !iconTag.includes('0284c7'), 'public-form-html favicon must not contain old blue checkmark');
  assert.ok(iconTag.includes('data:image/svg+xml,') && iconTag.includes('data%3Aimage%2Fpng%3Bbase64%2C'));
  assert.ok(ssrHtml.includes('H\\u1ed7 tr\\u1ee3 CNTT') || ssrHtml.includes('Hỗ trợ CNTT'));

  const { createPublicFormBuilderPanel } = require(path.join(STUDIO_DIR, 'src/client/public-form-builder.js'));
  const hPfb = createReactHarness();
  const PfbComp = createPublicFormBuilderPanel(
    { useAPIClient: () => ({ request: async () => ({ data: { data: { items: [{ id: 1, slug: 'svc', title: 'Svc', targetCollection: 'latticeServiceTickets', allowedFieldsJson: [{ name: 'serviceType', label: 'Loại', type: 'select', options: [{ value: 'it_support', label: 'Hỗ trợ CNTT' }] }] }] } } }) }) },
    hPfb.React,
    {},
    {},
  );
  const pfbTree = await hPfb.mountAndFlush(PfbComp, { selectedOrg: 'native-ui-lab' });
  const editBtn = collectNodes(pfbTree, (n) => n.type === 'button' && textOf(n) === 'Sửa')[0];
  editBtn.props.onClick();
  const pfbEditTree = hPfb.render(PfbComp, { selectedOrg: 'native-ui-lab' });
  const enumInp = collectNodes(pfbEditTree, (n) => n.type === 'input' && typeof n.props?.value === 'string' && n.props.value.includes('it_support'))[0];
  assert.ok(enumInp && !enumInp.props.value.includes('[object Object]'));
  hPfb.unmount();
});

test('M5-5: Studio Settings reactive query, deduplicated nav & links, ConnectedApps dxosVault:appCatalog, Portal Settings, Public Forms VN labels & WebGIS legend', async () => {
  const { createDxosStudioSettingsPage } = require(path.join(STUDIO_DIR, 'src/client/studio-settings.js'));
  const { createConnectedAppsPanel } = require(path.join(STUDIO_DIR, 'src/client/flow/connected-apps-panel.js'));
  const { createMultiPortalSettingsPage } = require(path.join(FOUNDATION_DIR, 'src/client/native-portal-settings.js'));
  const { validatePublicFormDefinition, sanitizeSubmissionPayload } = require(path.join(FOUNDATION_DIR, 'src/server/public-forms.js'));
  const { createPublicFormPage } = require(path.join(FOUNDATION_DIR, 'src/client-v2/public-form-page.js'));
  const { createWebGisBlockView } = require(path.join(BLOCKS_DIR, 'src/client/webgis-block.js'));

  const prevWin = globalThis.window;
  try {
    // 1. Studio Settings: reactive query + links + no duplicate buttons
    const subscribers = [];
    const openedRoutes = [];
    globalThis.window = {
      location: { origin: 'http://localhost:13000', search: '?tab=workflows' },
      addEventListener() {},
      removeEventListener() {},
    };
    const hStudio = createReactHarness();
    const api = {
      request: async ({ url }) => {
        if (url === 'dxosStudio:listTemplates') return { data: { data: { items: [{ key: 'logistics-5step', title: 'Logistics', collection: 'latticeOrders', requiredBindings: [{ field: 'requester', label: 'Requester' }] }] } } };
        if (url === 'dxosStudio:listEmployees') return { data: { data: { items: [], organizations: ['native-ui-lab'], organizationCounts: { 'native-ui-lab': 0 } } } };
        if (url === 'dxosStudio:readiness') return { data: { data: { plugins: [], summary: {} } } };
        return { data: { data: {} } };
      },
    };
    const Page = createDxosStudioSettingsPage(
      { useAPIClient: () => api, useUIConfigurationPermissions: () => ({ allowConfigUI: true }) },
      hStudio.React,
      {},
      { router: { subscribe: (fn) => { subscribers.push(fn); return () => {}; }, navigate: (p) => openedRoutes.push(p) } },
    );
    let tree = await hStudio.mountAndFlush(Page);
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-open-connected-apps-btn').length, 0);
    collectNodes(tree, (n) => n.type === 'button' && textOf(n) === 'Mở danh sách Workflow native')[0].props.onClick();
    collectNodes(tree, (n) => n.type === 'button' && textOf(n) === 'Mở Danh bạ Nhân viên')[0].props.onClick();
    assert.deepEqual(openedRoutes, ['/admin/settings/workflow/workflows', '/admin/settings/users']);
    const installBtn = collectNodes(tree, (n) => n.type === 'button' && textOf(n).includes('Cài đặt quy trình'))[0];
    assert.equal(installBtn.props.disabled, false);
    assert.equal(installBtn.props.style.background, '#1d4ed8');
    assert.equal(installBtn.props.style.color, '#ffffff');

    // React to ?tab=portals search change
    globalThis.window.location.search = '?tab=portals';
    for (const fn of subscribers) fn();
    hStudio.render(Page);
    await hStudio.flushEffects();
    tree = hStudio.render(Page);
    assert.ok(collectNodes(tree, (n) => n.type === 'button' && textOf(n) === 'Mở Cổng Sự cố & Kho lạnh').length === 1);
    hStudio.unmount();

    // 2. ConnectedAppsPanel queries dxosVault:appCatalog and dxosVault:list cleanly
    globalThis.window = { location: { origin: 'http://localhost:13000', search: '' } };
    const calledUrls = [];
    const hConn = createReactHarness();
    const ConnPanel = createConnectedAppsPanel(
      {
        useAPIClient: () => ({
          request: async (req) => {
            calledUrls.push(req.url);
            if (req.url === 'dxosVault:list') {
              return {
                data: {
                  data: {
                    items: [
                      { id: 1, connectorKey: 'tg-1', appType: 'telegram', active: true },
                      { id: 2, connectorKey: 'partner-webhook-hmac', connectorType: 'webhook', appType: 'partner_webhook', authType: 'hmac', active: true },
                    ],
                  },
                },
              };
            }
            if (req.url === 'dxosVault:appCatalog') return { data: { data: { items: [] } } };
            throw new Error(`Unexpected call ${req.url}`);
          },
        }),
      },
      hConn.React,
      {},
      {},
    );
    await hConn.mountAndFlush(ConnPanel, { selectedOrg: 'native-ui-lab' });
    assert.deepEqual([...new Set(calledUrls)].sort(), ['dxosVault:appCatalog', 'dxosVault:list']);
    hConn.unmount();

    // 3. Portal settings menu deduplicated (no separate duplicate 'roles' item)
    const hPs = createReactHarness();
    const stubComp = (tag) => (props) => hPs.React.createElement(tag, props, props?.children);
    const PsComp = createMultiPortalSettingsPage(
      {
        useAPIClient: () => ({ request: async () => ({ data: { data: [{ uid: 'ldx-portal-ops', slug: 'ops', title: 'Ops', roles: ['ldx_manager'], routeCount: 1 }] } }) }),
        useUIConfigurationPermissions: () => ({ allowConfigUI: true }),
      },
      hPs.React,
      {
        Space: stubComp('div'),
        Button: stubComp('button'),
        Alert: stubComp('div'),
        Tag: stubComp('span'),
        Popconfirm: stubComp('div'),
        Dropdown: ({ menu, children }) => hPs.React.createElement('div', { 'data-menu-keys': menu?.items?.map((i) => i.key).join(',') }, children),
      },
      {},
      {},
      { renderTile: () => hPs.React.createElement('span', null, 'tile'), requestBuilderMode: () => {} },
    );
    const psTree = await hPs.mountAndFlush(PsComp);
    const dd = collectNodes(psTree, (n) => typeof n.props?.['data-menu-keys'] === 'string')[0];
    assert.ok(dd && !dd.props['data-menu-keys'].split(',').includes('roles'));
    hPs.unmount();

    // 4. Public forms preserve valid serviceType & render VN labels
    const validatedDef = validatePublicFormDefinition({
      slug: 'it-helpdesk',
      title: 'Yêu cầu Hỗ trợ',
      targetCollection: 'latticeServiceTickets',
      allowedFieldsJson: [
        { name: 'serviceType', label: 'Loại dịch vụ', type: 'select', options: ['it_support', 'facilities', 'hr_request', 'leave'], required: true },
      ],
    });
    const normalizedFields = validatedDef.allowedFieldsJson;
    assert.deepEqual(normalizedFields[0].options, ['it_support', 'facilities', 'hr_request', 'leave']);
    const cleanSubmit = sanitizeSubmissionPayload(
      { allowedFieldsJson: [{ name: 'serviceType', label: 'Loại dịch vụ', type: 'select', options: [{ value: 'it_support', label: 'Hỗ trợ CNTT' }], required: true }] },
      { serviceType: 'it_support' },
    );
    assert.equal(cleanSubmit.serviceType, 'it_support');
    const hForm = createReactHarness();
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        slug: 'it-helpdesk',
        title: 'Yêu cầu Hỗ trợ',
        fields: normalizedFields,
        honeypotField: '_hp',
        active: true,
      }),
    });
    const FormPage = createPublicFormPage(null, hForm.React, null);
    const formTree = await hForm.mountAndFlush(FormPage, { slug: 'it-helpdesk' });
    const opts = collectNodes(formTree, (n) => n.type === 'option' && n.props?.value);
    assert.deepEqual(
      opts.map((o) => [o.props.value, textOf(o)]),
      [
        ['it_support', 'Hỗ trợ CNTT'],
        ['facilities', 'Cơ sở vật chất / Thiết bị'],
        ['hr_request', 'Hành chính Nhân sự'],
        ['leave', 'Nghỉ phép / Công tác'],
      ],
    );
    hForm.unmount();

    // 5. WebGIS legend has no raw hex codes
    const hGis = createReactHarness();
    const WebGis = createWebGisBlockView({ useAPIClient: () => ({ request: async () => ({ data: { data: [] } }) }) }, hGis.React, {});
    const gisTree = hGis.render(WebGis, { title: 'Cold Map' });
    const gisText = textOf(gisTree);
    assert.ok(gisText.includes('Ổn định'));
    assert.ok(!gisText.includes('(#059669)') && !gisText.includes('(#d97706)') && !gisText.includes('(#dc2626)'));
    hGis.unmount();
  } finally {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
});

test('M5-6: installWmsStockLotGrants provisions latticeStockLots ACL for logistics/management roles only', async () => {
  const { installWmsStockLotGrants } = require(path.join(FOUNDATION_DIR, 'src/server/native-roles.js'));
  const roles = ['ldx_manager', 'ldx_warehouse', 'ldx_admin', 'ldx_director', 'ldx_dispatcher', 'ldx_operator', 'ldx_employee', 'ldx_driver'];
  const resources = [
    { name: 'latticeStockLots', roleName: 'ldx_manager', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view', fields: ['id', 'lotCode'] }] },
  ];
  const db = {
    sequelize: { transaction: (cb) => cb({}) },
    getRepository(name) {
      if (name === 'roles') {
        return { findOne: async ({ filter }) => (roles.includes(filter.name) ? { name: filter.name } : null) };
      }
      if (name === 'dataSourcesRolesResources') {
        return {
          findOne: async ({ filter }) => resources.find((row) => Object.entries(filter).every(([k, v]) => row[k] === v)) || null,
          create: async ({ values }) => { resources.push(values); return values; },
          update: async ({ filter, values }) => {
            const idx = resources.findIndex((row) => Object.entries(filter).every(([k, v]) => row[k] === v));
            if (idx >= 0) resources[idx] = { ...resources[idx], ...values };
            return [resources[idx]];
          },
        };
      }
      return null;
    },
  };

  await installWmsStockLotGrants(db);
  await installWmsStockLotGrants(db);

  const byRole = new Map(resources.filter((r) => r.name === 'latticeStockLots').map((r) => [r.roleName, r]));
  assert.equal(byRole.size, 6);
  for (const writeRole of ['ldx_warehouse', 'ldx_manager', 'ldx_admin']) {
    const res = byRole.get(writeRole);
    assert.ok(res, `Expected latticeStockLots grant for ${writeRole}`);
    assert.deepEqual(res.actions.map((a) => a.name), ['view', 'create', 'update']);
    assert.equal(res.actions.find((a) => a.name === 'create').fields.includes('organizationId'), false);
  }
  for (const readRole of ['ldx_director', 'ldx_dispatcher', 'ldx_operator']) {
    const res = byRole.get(readRole);
    assert.ok(res, `Expected latticeStockLots read grant for ${readRole}`);
    assert.deepEqual(res.actions.map((a) => a.name), ['view']);
  }
  assert.equal(byRole.get('ldx_employee'), undefined);
  assert.equal(byRole.get('ldx_driver'), undefined);
});
