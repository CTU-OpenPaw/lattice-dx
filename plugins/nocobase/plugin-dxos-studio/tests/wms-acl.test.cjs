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

function makeWmsAclHarness({
  organizations = [],
  employees = [],
  roles = [],
  rolesUsers = [],
  resources = [],
  orders = [],
  orderLines = [],
  stockLots = [],
  epodRecords = [],
} = {}) {
  let seq = 500;
  const matchOne = (row, filter = {}) => {
    for (const [k, cond] of Object.entries(filter || {})) {
      if (k === '$and' && Array.isArray(cond)) {
        if (!cond.every((sub) => matchOne(row, sub))) return false;
        continue;
      }
      if (k === '$or' && Array.isArray(cond)) {
        if (!cond.some((sub) => matchOne(row, sub))) return false;
        continue;
      }
      const actual = row?.[k];
      if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
        if (Object.hasOwn(cond, '$eq') && actual !== cond.$eq) return false;
        if (Object.hasOwn(cond, '$ne') && actual === cond.$ne) return false;
        if (Object.hasOwn(cond, '$in') && !cond.$in.includes(actual)) return false;
      } else if (actual !== cond) {
        return false;
      }
    }
    return true;
  };

  const attachUpdate = (row) => {
    if (row && typeof row === 'object' && !Object.hasOwn(row, 'update')) {
      Object.defineProperty(row, 'update', {
        value: async (patch) => Object.assign(row, patch),
        enumerable: false,
        configurable: true,
      });
    }
    return row;
  };

  const makeRepo = (arr) => ({
    find: async ({ filter = {}, limit = 200 } = {}) => arr.filter((r) => matchOne(r, filter)).slice(0, limit).map(attachUpdate),
    findOne: async ({ filter = {} } = {}) => {
      const hit = arr.find((r) => matchOne(r, filter)) || null;
      return hit ? attachUpdate(hit) : null;
    },
    count: async ({ filter = {} } = {}) => arr.filter((r) => matchOne(r, filter)).length,
    create: async ({ values = {} } = {}) => {
      const row = attachUpdate({ id: ++seq, createdAt: new Date(), updatedAt: new Date(), ...values });
      arr.push(row);
      return row;
    },
    update: async ({ filter = {}, filterByTk, values = {} } = {}) => {
      const merged = filterByTk != null ? { ...filter, id: Number(filterByTk) } : filter;
      const hits = [];
      for (const row of arr) {
        if (matchOne(row, merged)) {
          Object.assign(row, values, { updatedAt: new Date() });
          hits.push(attachUpdate(row));
        }
      }
      return hits;
    },
  });

  const repos = {
    latticeOrganizations: makeRepo(organizations),
    latticeEmployees: makeRepo(employees),
    roles: makeRepo(roles),
    rolesUsers: makeRepo(rolesUsers),
    dataSourcesRolesResources: makeRepo(resources),
    latticeOrders: makeRepo(orders),
    latticeOrderLines: makeRepo(orderLines),
    latticeStockLots: makeRepo(stockLots),
    latticeEpodRecords: makeRepo(epodRecords),
    latticeCryptoLedger: makeRepo([]),
    latticeDataLineage: makeRepo([]),
    latticeDataQuarantine: makeRepo([]),
  };

  const db = {
    sequelize: {
      getDialect: () => 'sqlite',
      transaction: async (fn) => fn({ id: `tx-${++seq}` }),
    },
    hasCollection: (n) => Object.hasOwn(repos, n),
    getRepository: (n) => repos[n] || null,
  };

  return { db, repos };
}

test('WMS ACL: resolveTenantActor returns verified roleNames and falls back to active latticeOrganizations (preferring native-ui-lab) for root', async () => {
  const { resolveTenantActor } = require(path.join(PLUGIN_ROOT, 'src/server/wms-dmn-shared.js'));

  // 1. Prefers native-ui-lab over demo-organization-01 when root has no latticeEmployees row
  const h1 = makeWmsAclHarness({
    organizations: [
      { id: 1, organizationId: 'demo-organization-01', active: true, status: 'active' },
      { id: 2, organizationId: 'native-ui-lab', active: true, status: 'active' },
    ],
  });
  const rootActor1 = await resolveTenantActor(h1.db, {
    state: { currentUser: { id: 1, username: 'admin' }, currentRole: 'root' },
  });
  assert.equal(rootActor1.isRoot, true);
  assert.equal(rootActor1.organizationId, 'native-ui-lab');
  assert.ok(rootActor1.roleNames.includes('root'));

  // 2. Falls back to non-demo active org when native-ui-lab is absent
  const h2 = makeWmsAclHarness({
    organizations: [
      { id: 1, organizationId: 'demo-organization-01', active: true, status: 'active' },
      { id: 2, organizationId: 'acme-cold', active: true, status: 'active' },
    ],
  });
  const rootActor2 = await resolveTenantActor(h2.db, {
    state: { currentUser: { id: 1, username: 'admin' }, currentRole: 'root' },
  });
  assert.equal(rootActor2.organizationId, 'acme-cold');

  // 3. Throws 400 WMS_ORG_REQUIRED only when requireOrg=true and no active organizations exist
  const hEmpty = makeWmsAclHarness({ organizations: [] });
  await assert.rejects(
    () => resolveTenantActor(hEmpty.db, { state: { currentUser: { id: 1, username: 'admin' }, currentRole: 'root' } }, { requireOrg: true }),
    (err) => err.status === 400 && err.code === 'WMS_ORG_REQUIRED',
  );
});

test('WMS ACL: 7-role RBAC blocks unauthorized roles on stock mutations and lots, and scopes orderLines to owned orders for employee & driver', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));

  const allRoles = [
    { name: 'root', allowAll: true, snippets: ['*'] },
    { name: 'admin', allowConfigure: true, snippets: ['pm'] },
    { name: 'ldx_admin', allowConfigure: true, snippets: ['pm'] },
    { name: 'ldx_director', allowConfigure: false, snippets: [] },
    { name: 'ldx_manager', allowConfigure: false, snippets: [] },
    { name: 'ldx_warehouse', allowConfigure: false, snippets: [] },
    { name: 'ldx_dispatcher', allowConfigure: false, snippets: [] },
    { name: 'ldx_operator', allowConfigure: false, snippets: [] },
    { name: 'ldx_employee', allowConfigure: false, snippets: [] },
    { name: 'ldx_driver', allowConfigure: false, snippets: [] },
  ];

  // Give employee & driver latticeOrders + latticeAssets grants (NO latticeStockLots grant!) to verify they cannot bypass via cols.some
  const resources = [
    { roleName: 'ldx_employee', dataSourceKey: 'main', name: 'latticeOrders', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'create' }, { name: 'update' }] },
    { roleName: 'ldx_employee', dataSourceKey: 'main', name: 'latticeAssets', usingActionsConfig: true, actions: [{ name: 'view' }] },
    { roleName: 'ldx_driver', dataSourceKey: 'main', name: 'latticeOrders', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'create' }, { name: 'update' }] },
    { roleName: 'ldx_driver', dataSourceKey: 'main', name: 'latticeAssets', usingActionsConfig: true, actions: [{ name: 'view' }] },
    { roleName: 'ldx_director', dataSourceKey: 'main', name: 'latticeStockLots', usingActionsConfig: true, actions: [{ name: 'view' }] },
    { roleName: 'ldx_dispatcher', dataSourceKey: 'main', name: 'latticeStockLots', usingActionsConfig: true, actions: [{ name: 'view' }] },
    { roleName: 'ldx_operator', dataSourceKey: 'main', name: 'latticeStockLots', usingActionsConfig: true, actions: [{ name: 'view' }] },
    { roleName: 'ldx_warehouse', dataSourceKey: 'main', name: 'latticeStockLots', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'create' }, { name: 'update' }] },
    { roleName: 'ldx_manager', dataSourceKey: 'main', name: 'latticeStockLots', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'create' }, { name: 'update' }] },
    { roleName: 'ldx_manager', dataSourceKey: 'main', name: 'latticeOrders', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'create' }, { name: 'update' }] },
    { roleName: 'ldx_director', dataSourceKey: 'main', name: 'latticeOrders', usingActionsConfig: true, actions: [{ name: 'view' }] },
    { roleName: 'ldx_dispatcher', dataSourceKey: 'main', name: 'latticeOrders', usingActionsConfig: true, actions: [{ name: 'view' }] },
    { roleName: 'ldx_warehouse', dataSourceKey: 'main', name: 'latticeOrders', usingActionsConfig: true, actions: [{ name: 'view' }] },
    { roleName: 'ldx_operator', dataSourceKey: 'main', name: 'latticeOrders', usingActionsConfig: true, actions: [{ name: 'view' }] },
  ];

  const h = makeWmsAclHarness({
    organizations: [{ id: 1, organizationId: 'native-ui-lab', active: true, status: 'active' }],
    roles: allRoles,
    resources,
    rolesUsers: [
      { userId: 10, roleName: 'ldx_warehouse' },
      { userId: 11, roleName: 'ldx_manager' },
      { userId: 12, roleName: 'ldx_director' },
      { userId: 13, roleName: 'ldx_dispatcher' },
      { userId: 14, roleName: 'ldx_operator' },
      { userId: 15, roleName: 'ldx_employee' },
      { userId: 16, roleName: 'ldx_employee' },
      { userId: 17, roleName: 'ldx_driver' },
    ],
    employees: [
      { id: 100, userId: 10, organizationId: 'native-ui-lab', active: true },
      { id: 101, userId: 11, organizationId: 'native-ui-lab', active: true },
      { id: 102, userId: 12, organizationId: 'native-ui-lab', active: true },
      { id: 103, userId: 13, organizationId: 'native-ui-lab', active: true },
      { id: 104, userId: 14, organizationId: 'native-ui-lab', active: true },
      { id: 105, userId: 15, organizationId: 'native-ui-lab', active: true },
      { id: 106, userId: 16, organizationId: 'native-ui-lab', active: true },
      { id: 107, userId: 17, organizationId: 'native-ui-lab', active: true },
    ],
    orders: [
      { id: 701, code: 'ORD-EMP1', organizationId: 'native-ui-lab', requesterId: 105, assigneeId: 107, status: 'approved' },
      { id: 702, code: 'ORD-EMP2', organizationId: 'native-ui-lab', requesterId: 106, assigneeId: 101, status: 'approved' },
      { id: 703, code: 'ORD-ORGB', organizationId: 'org-b', requesterId: 999, status: 'approved' },
    ],
    orderLines: [
      { id: 801, organizationId: 'native-ui-lab', orderId: 701, orderCode: 'ORD-EMP1', lineNo: 1, sku: 'VAC-A', productName: 'Vaccine A', requestedQty: 10, allocatedQty: 10, status: 'allocated' },
      { id: 802, organizationId: 'native-ui-lab', orderId: 702, orderCode: 'ORD-EMP2', lineNo: 1, sku: 'VAC-B', productName: 'Vaccine B', requestedQty: 20, allocatedQty: 0, status: 'pending' },
      { id: 803, organizationId: 'org-b', orderId: 703, orderCode: 'ORD-ORGB', lineNo: 1, sku: 'VAC-Z', productName: 'Org B Vac', requestedQty: 5, allocatedQty: 0, status: 'pending' },
    ],
    stockLots: [
      { id: 901, organizationId: 'native-ui-lab', lotCode: 'LOT-QA-1', sku: 'VAC-A', productName: 'Vaccine A', qtyOnHand: 50, qtyReserved: 0, expiryDate: '2027-06-01', status: 'available', active: true },
      { id: 902, organizationId: 'native-ui-lab', lotCode: 'LOT-HOLD-1', sku: 'VAC-A', productName: 'Vaccine A', qtyOnHand: 20, qtyReserved: 0, expiryDate: '2027-06-01', status: 'hold_mkt', active: true },
    ],
  });

  const wms = createDxosWmsActions(h.db);
  const ctxFor = (userId, roleName, method, params = {}) => ({
    method,
    state: { currentUser: { id: userId, username: `u-${roleName}-${userId}` }, currentRole: roleName, currentRoles: [roleName] },
    action: { params: method === 'POST' ? { values: params } : params },
  });

  // 1. Stock mutations restricted strictly to root/admin/ldx_admin/ldx_manager/ldx_warehouse
  for (const [uid, role] of [[12, 'ldx_director'], [13, 'ldx_dispatcher'], [14, 'ldx_operator'], [15, 'ldx_employee'], [17, 'ldx_driver']]) {
    await assert.rejects(
      () => wms.receiveStock(ctxFor(uid, role, 'POST', { lotCode: 'LOT-X', sku: 'VAC-A', productName: 'Vac', qtyOnHand: 5, expiryDate: '2027-01-01' }), async () => {}),
      (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
      `${role} must be denied receiveStock`,
    );
    await assert.rejects(
      () => wms.allocateFefo(ctxFor(uid, role, 'POST', { sku: 'VAC-A', quantity: 1 }), async () => {}),
      (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
      `${role} must be denied allocateFefo`,
    );
    await assert.rejects(
      () => wms.issueStock(ctxFor(uid, role, 'POST', { lotId: 901, quantity: 1 }), async () => {}),
      (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
      `${role} must be denied issueStock`,
    );
    await assert.rejects(
      () => wms.holdLotByMkt(ctxFor(uid, role, 'POST', { lotId: 901, samplesC: [20, 21] }), async () => {}),
      (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
      `${role} must be denied holdLotByMkt`,
    );
    await assert.rejects(
      () => wms.releaseLotByQa(ctxFor(uid, role, 'POST', { lotId: 902 }), async () => {}),
      (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
      `${role} must be denied releaseLotByQa`,
    );
  }

  // Warehouse and Manager succeed on stock mutations
  const whRecCtx = ctxFor(10, 'ldx_warehouse', 'POST', { lotCode: 'LOT-WH-NEW', sku: 'VAC-A', productName: 'Vac', qtyOnHand: 10, expiryDate: '2027-08-01' });
  await wms.receiveStock(whRecCtx, async () => {});
  assert.equal(whRecCtx.body.lot.lotCode, 'LOT-WH-NEW');

  const mgrRelCtx = ctxFor(11, 'ldx_manager', 'POST', { lotId: 902, releaseReason: 'QA ok' });
  await wms.releaseLotByQa(mgrRelCtx, async () => {});
  assert.equal(mgrRelCtx.body.lot.status, 'available');

  // 2. lots: employee and driver denied 403; director/dispatcher/operator/warehouse/manager allowed
  for (const [uid, role] of [[15, 'ldx_employee'], [17, 'ldx_driver']]) {
    await assert.rejects(
      () => wms.lots(ctxFor(uid, role, 'GET'), async () => {}),
      (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
      `${role} must be denied lots`,
    );
  }
  for (const [uid, role] of [[12, 'ldx_director'], [13, 'ldx_dispatcher'], [14, 'ldx_operator'], [10, 'ldx_warehouse'], [11, 'ldx_manager']]) {
    const c = ctxFor(uid, role, 'GET');
    await wms.lots(c, async () => {});
    assert.ok(c.body.items.length >= 2, `${role} should read lots`);
  }

  // 3. orderLines: employee 15 sees only ORD-EMP1 (id 701); driver 17 sees only ORD-EMP1 (assigned); manager 11 sees both org orders (701 & 702)
  const emp1Ctx = ctxFor(15, 'ldx_employee', 'GET');
  await wms.orderLines(emp1Ctx, async () => {});
  assert.deepEqual(emp1Ctx.body.items.map((i) => i.orderCode), ['ORD-EMP1']);

  const emp1OtherOrderCtx = ctxFor(15, 'ldx_employee', 'GET', { orderId: 702, orderCode: 'ORD-EMP2' });
  await wms.orderLines(emp1OtherOrderCtx, async () => {});
  assert.deepEqual(emp1OtherOrderCtx.body.items, [], 'Employee must not see another employee order lines by ID/code');

  const drvCtx = ctxFor(17, 'ldx_driver', 'GET');
  await wms.orderLines(drvCtx, async () => {});
  assert.deepEqual(drvCtx.body.items.map((i) => i.orderCode), ['ORD-EMP1']);

  const mgrCtx = ctxFor(11, 'ldx_manager', 'GET');
  await wms.orderLines(mgrCtx, async () => {});
  assert.deepEqual(mgrCtx.body.items.map((i) => i.orderCode).sort(), ['ORD-EMP1', 'ORD-EMP2']);
});

test('WMS ACL Gate 2: epodCapture, saveOrderLine, and printVoucher enforce role & ownership/draft bounds', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));

  const allRoles = [
    { name: 'root', allowAll: true, snippets: ['*'] },
    { name: 'admin', allowConfigure: true, snippets: ['pm'] },
    { name: 'ldx_admin', allowConfigure: true, snippets: ['pm'] },
    { name: 'ldx_director', allowConfigure: false, snippets: [] },
    { name: 'ldx_manager', allowConfigure: false, snippets: [] },
    { name: 'ldx_warehouse', allowConfigure: false, snippets: [] },
    { name: 'ldx_dispatcher', allowConfigure: false, snippets: [] },
    { name: 'ldx_operator', allowConfigure: false, snippets: [] },
    { name: 'ldx_employee', allowConfigure: false, snippets: [] },
    { name: 'ldx_driver', allowConfigure: false, snippets: [] },
  ];

  // Give all tested roles collection permissions so role-level and ownership checks inside wms-engine are directly exercised
  const resources = [];
  for (const roleName of ['ldx_director', 'ldx_manager', 'ldx_warehouse', 'ldx_dispatcher', 'ldx_operator', 'ldx_employee', 'ldx_driver']) {
    for (const colName of ['latticeOrders', 'latticeOrderLines', 'latticeEpodRecords']) {
      resources.push({
        roleName,
        dataSourceKey: 'main',
        name: colName,
        usingActionsConfig: true,
        actions: [{ name: 'view' }, { name: 'create' }, { name: 'update' }],
      });
    }
  }

  const h = makeWmsAclHarness({
    organizations: [{ id: 1, organizationId: 'native-ui-lab', active: true, status: 'active' }],
    roles: allRoles,
    resources,
    rolesUsers: [
      { userId: 10, roleName: 'ldx_warehouse' },
      { userId: 12, roleName: 'ldx_director' },
      { userId: 15, roleName: 'ldx_employee' },
      { userId: 16, roleName: 'ldx_employee' },
      { userId: 17, roleName: 'ldx_driver' },
    ],
    employees: [
      { id: 100, userId: 10, organizationId: 'native-ui-lab', active: true },
      { id: 102, userId: 12, organizationId: 'native-ui-lab', active: true },
      { id: 105, userId: 15, organizationId: 'native-ui-lab', active: true },
      { id: 106, userId: 16, organizationId: 'native-ui-lab', active: true },
      { id: 107, userId: 17, organizationId: 'native-ui-lab', active: true },
    ],
    orders: [
      { id: 701, code: 'ORD-EMP1', organizationId: 'native-ui-lab', requesterId: 105, assigneeId: 107, status: 'in_transit' },
      { id: 702, code: 'ORD-EMP2', organizationId: 'native-ui-lab', requesterId: 106, assigneeId: 100, status: 'approved' },
      { id: 704, code: 'ORD-DRV-DRAFT', organizationId: 'native-ui-lab', requesterId: 106, assigneeId: 107, status: 'draft' },
      { id: 705, code: 'ORD-EMP1-DRAFT', organizationId: 'native-ui-lab', requesterId: 105, assigneeId: 100, status: 'draft' },
    ],
  });

  const wms = createDxosWmsActions(h.db);
  const ctxFor = (userId, roleName, method, params = {}) => ({
    method,
    state: { currentUser: { id: userId, username: `u-${roleName}-${userId}` }, currentRole: roleName, currentRoles: [roleName] },
    action: { params: method === 'POST' ? { values: params } : params },
  });

  const epodBody = (orderId) => ({
    orderId,
    recipientName: 'Người Nhận',
    deliveredQty: 2,
    gpsLat: 10.04,
    gpsLng: 105.74,
    signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
  });

  // 1) epodCapture: ldx_employee & ldx_director denied 403; ldx_driver denied 403 on unassigned order; ldx_driver succeeds on assigned order
  for (const [uid, role] of [[15, 'ldx_employee'], [12, 'ldx_director']]) {
    await assert.rejects(
      () => wms.epodCapture(ctxFor(uid, role, 'POST', epodBody(701)), async () => {}),
      (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
      `${role} must be denied epodCapture`,
    );
  }
  await assert.rejects(
    () => wms.epodCapture(ctxFor(17, 'ldx_driver', 'POST', epodBody(702)), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
    'ldx_driver must be denied epodCapture on unassigned order',
  );
  const drvEpodCtx = ctxFor(17, 'ldx_driver', 'POST', epodBody(701));
  await wms.epodCapture(drvEpodCtx, async () => {});
  assert.equal(drvEpodCtx.body.epod.orderId, 701);

  // 2) saveOrderLine: ldx_director denied 403; employee/driver denied on non-owned or non-draft order; allowed on owned draft order; warehouse allowed on non-draft
  await assert.rejects(
    () => wms.saveOrderLine(ctxFor(12, 'ldx_director', 'POST', { orderId: 705, lineNo: 1, sku: 'VAC-1', productName: 'Vac', requestedQty: 5 }), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
    'ldx_director must be denied saveOrderLine',
  );
  await assert.rejects(
    () => wms.saveOrderLine(ctxFor(15, 'ldx_employee', 'POST', { orderId: 702, lineNo: 1, sku: 'VAC-1', productName: 'Vac', requestedQty: 5 }), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
    'ldx_employee must be denied saveOrderLine on unowned order',
  );
  await assert.rejects(
    () => wms.saveOrderLine(ctxFor(15, 'ldx_employee', 'POST', { orderId: 701, lineNo: 1, sku: 'VAC-1', productName: 'Vac', requestedQty: 5 }), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
    'ldx_employee must be denied saveOrderLine on non-draft owned order',
  );
  await assert.rejects(
    () => wms.saveOrderLine(ctxFor(17, 'ldx_driver', 'POST', { orderId: 702, lineNo: 1, sku: 'VAC-1', productName: 'Vac', requestedQty: 5 }), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
    'ldx_driver must be denied saveOrderLine on unowned order',
  );
  const empDraftLineCtx = ctxFor(15, 'ldx_employee', 'POST', { orderId: 705, lineNo: 1, sku: 'VAC-D1', productName: 'Draft Vac', requestedQty: 3 });
  await wms.saveOrderLine(empDraftLineCtx, async () => {});
  assert.equal(empDraftLineCtx.body.orderLine.orderId, 705);

  const drvDraftLineCtx = ctxFor(17, 'ldx_driver', 'POST', { orderId: 704, lineNo: 1, sku: 'VAC-D2', productName: 'Driver Draft Vac', requestedQty: 4 });
  await wms.saveOrderLine(drvDraftLineCtx, async () => {});
  assert.equal(drvDraftLineCtx.body.orderLine.orderId, 704);

  const whLineCtx = ctxFor(10, 'ldx_warehouse', 'POST', { orderId: 702, lineNo: 1, sku: 'VAC-WH', productName: 'WH Vac', requestedQty: 8 });
  await wms.saveOrderLine(whLineCtx, async () => {});
  assert.equal(whLineCtx.body.orderLine.orderId, 702);

  // 3) printVoucher: employee/driver denied 403 on unowned order; allowed on owned order; director allowed on all org orders
  for (const [uid, role] of [[15, 'ldx_employee'], [17, 'ldx_driver']]) {
    await assert.rejects(
      () => wms.printVoucher(ctxFor(uid, role, 'GET', { documentType: 'order', orderId: 702 }), async () => {}),
      (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
      `${role} must be denied printVoucher on unowned order`,
    );
    const okCtx = ctxFor(uid, role, 'GET', { documentType: 'order', orderId: 701 });
    await wms.printVoucher(okCtx, async () => {});
    assert.ok(okCtx.body.html.includes('ORD-EMP1'));
  }
  const dirPrintCtx = ctxFor(12, 'ldx_director', 'GET', { documentType: 'order', orderId: 702 });
  await wms.printVoucher(dirPrintCtx, async () => {});
  assert.ok(dirPrintCtx.body.html.includes('ORD-EMP2'));
});

test('WMS ACL regression: ldx_qa_manager can releaseLotByQa (least-privilege), and ldx_export_sales / coldchain roles can view dxosWms:lots', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));

  const allRoles = [
    { name: 'ldx_qa_manager', allowConfigure: false, snippets: [] },
    { name: 'ldx_export_sales', allowConfigure: false, snippets: [] },
    { name: 'ldx_ot_engineer', allowConfigure: false, snippets: [] },
    { name: 'ldx_auditor', allowConfigure: false, snippets: [] },
    { name: 'ldx_driver', allowConfigure: false, snippets: [] },
  ];

  const resources = [
    { roleName: 'ldx_qa_manager', dataSourceKey: 'main', name: 'latticeStockLots', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'create' }, { name: 'update' }] },
    { roleName: 'ldx_export_sales', dataSourceKey: 'main', name: 'latticeStockLots', usingActionsConfig: true, actions: [{ name: 'view' }] },
    { roleName: 'ldx_ot_engineer', dataSourceKey: 'main', name: 'latticeStockLots', usingActionsConfig: true, actions: [{ name: 'view' }] },
    { roleName: 'ldx_auditor', dataSourceKey: 'main', name: 'latticeStockLots', usingActionsConfig: true, actions: [{ name: 'view' }] },
    { roleName: 'ldx_driver', dataSourceKey: 'main', name: 'latticeStockLots', usingActionsConfig: true, actions: [{ name: 'view' }] },
  ];

  const h = makeWmsAclHarness({
    organizations: [{ id: 1, organizationId: 'cuulong-aqua', active: true, status: 'active' }],
    roles: allRoles,
    resources,
    rolesUsers: [
      { userId: 21, roleName: 'ldx_qa_manager' },
      { userId: 22, roleName: 'ldx_export_sales' },
      { userId: 23, roleName: 'ldx_ot_engineer' },
      { userId: 24, roleName: 'ldx_auditor' },
      { userId: 25, roleName: 'ldx_driver' },
    ],
    employees: [
      { id: 201, userId: 21, organizationId: 'cuulong-aqua', active: true },
      { id: 202, userId: 22, organizationId: 'cuulong-aqua', active: true },
      { id: 203, userId: 23, organizationId: 'cuulong-aqua', active: true },
      { userId: 204, userId: 24, organizationId: 'cuulong-aqua', active: true },
      { id: 205, userId: 25, organizationId: 'cuulong-aqua', active: true },
    ],
    stockLots: [
      { id: 951, organizationId: 'cuulong-aqua', lotCode: 'LOT-AQ-HOLD', sku: 'SKU-PANGA', productName: 'Pangasius Fillet', qtyOnHand: 100, qtyReserved: 0, expiryDate: '2027-09-01', status: 'hold_mkt', holdReason: 'MKT spike', active: true },
      { id: 952, organizationId: 'cuulong-aqua', lotCode: 'LOT-AQ-OK', sku: 'SKU-PANGA', productName: 'Pangasius Fillet', qtyOnHand: 200, qtyReserved: 0, expiryDate: '2027-10-01', status: 'available', active: true },
      { id: 953, organizationId: 'cuulong-agro', lotCode: 'LOT-AG-FOREIGN', sku: 'SKU-DURIAN', productName: 'Durian', qtyOnHand: 50, qtyReserved: 0, expiryDate: '2027-10-01', status: 'available', active: true },
    ],
  });

  const wms = createDxosWmsActions(h.db);
  const ctxFor = (userId, roleName, method, params = {}) => ({
    method,
    state: { currentUser: { id: userId, username: `u-${roleName}` }, currentRole: roleName, currentRoles: [roleName] },
    action: { params: method === 'POST' ? { values: params } : params },
  });

  // 1. ldx_export_sales, ldx_qa_manager, ldx_ot_engineer, ldx_auditor can read lots in their org; ldx_driver remains 403
  for (const [uid, role] of [[21, 'ldx_qa_manager'], [22, 'ldx_export_sales'], [23, 'ldx_ot_engineer'], [24, 'ldx_auditor']]) {
    const c = ctxFor(uid, role, 'GET');
    await wms.lots(c, async () => {});
    assert.equal(c.body.organizationId, 'cuulong-aqua');
    assert.deepEqual(c.body.items.map((l) => l.lotCode), ['LOT-AQ-HOLD', 'LOT-AQ-OK']);
  }
  await assert.rejects(
    () => wms.lots(ctxFor(25, 'ldx_driver', 'GET'), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
  );

  // 2. ldx_qa_manager can releaseLotByQa on hold_mkt lot, but stays blocked 403 on warehouse stock movements
  const relCtx = ctxFor(21, 'ldx_qa_manager', 'POST', { lotId: 951, releaseReason: 'HACCP micro pass' });
  await wms.releaseLotByQa(relCtx, async () => {});
  assert.equal(relCtx.body.released, true);
  assert.equal(relCtx.body.lot.status, 'available');
  assert.equal(relCtx.body.lot.holdReason, null);

  await assert.rejects(
    () => wms.receiveStock(ctxFor(21, 'ldx_qa_manager', 'POST', { lotCode: 'LOT-QA-DENY', sku: 'SKU-PANGA', productName: 'Panga', qtyOnHand: 5, expiryDate: '2027-01-01' }), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
  );
  await assert.rejects(
    () => wms.allocateFefo(ctxFor(21, 'ldx_qa_manager', 'POST', { sku: 'SKU-PANGA', quantity: 5 }), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
  );
  await assert.rejects(
    () => wms.issueStock(ctxFor(21, 'ldx_qa_manager', 'POST', { lotId: 952, quantity: 5 }), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
  );
});
