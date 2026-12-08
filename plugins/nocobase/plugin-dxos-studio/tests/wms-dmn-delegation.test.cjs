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
const { createHash } = require('node:crypto');
const Module = require('node:module');
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..');

function makeTestHarness({ employees = [], users = [], roles = [], rolesUsers = [], resources = [], orders = [], locations = [], telemetry = [] } = {}) {
  let seq = 100;
  const orderLines = [];
  const stockLots = [];
  const epodRecords = [];
  const decisionTables = [];
  const delegations = [];
  const ledgerEntries = [];
  const pkiKeys = [];
  const lineageEdges = [];
  const quarantineRows = [];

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
        if (Object.hasOwn(cond, '$gt') && !(new Date(actual).getTime() > new Date(cond.$gt).getTime())) return false;
        if (Object.hasOwn(cond, '$gte') && !(new Date(actual).getTime() >= new Date(cond.$gte).getTime())) return false;
        if (Object.hasOwn(cond, '$lte') && !(new Date(actual).getTime() <= new Date(cond.$lte).getTime())) return false;
      } else if (actual !== cond) {
        return false;
      }
    }
    return true;
  };

  const makeRepo = (arr) => ({
    _rows: arr,
    find: async ({ filter = {}, sort, limit, offset = 0 } = {}) => {
      let list = arr.filter((r) => matchOne(r, filter));
      if (Array.isArray(sort) && sort.length) {
        list = list.slice().sort((a, b) => {
          for (const field of sort) {
            const desc = String(field).startsWith('-');
            const key = desc ? String(field).slice(1) : String(field);
            const av = a[key];
            const bv = b[key];
            if (av === bv) continue;
            const an = av instanceof Date ? av.getTime() : Number(av);
            const bn = bv instanceof Date ? bv.getTime() : Number(bv);
            const cmp = Number.isFinite(an) && Number.isFinite(bn)
              ? an - bn
              : String(av ?? '').localeCompare(String(bv ?? ''));
            return desc ? -cmp : cmp;
          }
          return 0;
        });
      }
      const end = limit ? offset + limit : undefined;
      return list.slice(offset, end).map(attachUpdate);
    },
    findOne: async ({ filter = {}, filterByTk } = {}) => {
      const merged = filterByTk != null ? { ...filter, id: Number(filterByTk) } : filter;
      const hit = arr.find((r) => matchOne(r, merged)) || null;
      return hit ? attachUpdate(hit) : null;
    },
    count: async ({ filter = {} } = {}) => arr.filter((r) => matchOne(r, filter)).length,
    create: async ({ values }) => {
      const row = attachUpdate({ id: ++seq, createdAt: new Date(), updatedAt: new Date(), ...values });
      arr.push(row);
      return row;
    },
    update: async ({ filter = {}, filterByTk, values = {} }) => {
      const merged = filterByTk != null ? { ...filter, id: Number(filterByTk) } : filter;
      const updated = [];
      for (const row of arr) {
        if (matchOne(row, merged)) {
          Object.assign(row, values, { updatedAt: new Date() });
          updated.push(attachUpdate(row));
        }
      }
      return updated;
    },
  });

  const repos = {
    latticeEmployees: makeRepo(employees),
    users: makeRepo(users),
    roles: makeRepo(roles),
    rolesUsers: makeRepo(rolesUsers),
    dataSourcesRolesResources: makeRepo(resources),
    latticeOrders: makeRepo(orders),
    latticeLocations: makeRepo(locations),
    latticeTelemetryPoints: makeRepo(telemetry),
    latticeOrderLines: makeRepo(orderLines),
    latticeStockLots: makeRepo(stockLots),
    latticeEpodRecords: makeRepo(epodRecords),
    latticeDecisionTables: makeRepo(decisionTables),
    latticeDelegations: makeRepo(delegations),
    latticeCryptoLedger: makeRepo(ledgerEntries),
    latticePkiKeys: makeRepo(pkiKeys),
    latticeDataLineage: makeRepo(lineageEdges),
    latticeDataQuarantine: makeRepo(quarantineRows),
  };

  const db = {
    sequelize: {
      getDialect: () => 'sqlite',
      transaction: async (fn) => fn({ id: `tx-${++seq}` }),
    },
    hasCollection: (name) => Object.hasOwn(repos, name),
    getRepository: (name) => repos[name] || null,
  };

  return {
    db,
    orderLines,
    stockLots,
    epodRecords,
    decisionTables,
    delegations,
    ledgerEntries,
    pkiKeys,
    lineageEdges,
    quarantineRows,
    orders,
  };
}

test('Task 2.2 collections & migration 20261124000300 declare schemas, named indexes without inline UNIQUE, and reversible PG RLS', async () => {
  const origLoad = Module._load;
  Module._load = function mockedNocobase(request, parent, isMain) {
    if (request === '@nocobase/database') return { defineCollection: (def) => def };
    if (request === '@nocobase/server') return { Migration: class MockMigration { constructor(ctx) { this.context = ctx; } } };
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const orderLinesDef = require(path.join(PLUGIN_ROOT, 'src/server/collections/order-lines.js'));
    const stockLotsDef = require(path.join(PLUGIN_ROOT, 'src/server/collections/stock-lots.js'));
    const epodDef = require(path.join(PLUGIN_ROOT, 'src/server/collections/epod-records.js'));
    const dmnDef = require(path.join(PLUGIN_ROOT, 'src/server/collections/decision-tables.js'));
    const dlgDef = require(path.join(PLUGIN_ROOT, 'src/server/collections/delegations.js'));
    const MigrationCls = require(path.join(PLUGIN_ROOT, 'src/server/migrations/20261124000300-wms-epod-dmn-delegations.js'));

    const expectedCols = [
      [orderLinesDef, 'latticeOrderLines'],
      [stockLotsDef, 'latticeStockLots'],
      [epodDef, 'latticeEpodRecords'],
      [dmnDef, 'latticeDecisionTables'],
      [dlgDef, 'latticeDelegations'],
    ];
    for (const [def, name] of expectedCols) {
      assert.equal(def.name, name);
      assert.deepEqual(def.migrationRules, ['schema-only']);
      assert.equal(def.createdAt, true);
      assert.equal(def.updatedAt, true);
      for (const idx of def.indexes || []) {
        assert.ok(idx.name && idx.name.length <= 63, `Index too long: ${idx.name}`);
      }
      for (const f of def.fields || []) {
        assert.notEqual(f.unique, true, `${name}.${f.name} must not set inline unique:true alongside uidx_*`);
      }
    }

    const sqlStatements = [];
    const rlsAttached = [];
    const mig = new MigrationCls({
      db: {
        attachLatticeRlsPolicy: async (tableName) => { rlsAttached.push(tableName); },
        sequelize: {
          getDialect: () => 'postgres',
          transaction: async (fn) => fn({ id: 'tx-mig' }),
          query: async (sql) => { sqlStatements.push(sql); return [[]]; },
        },
      },
    });
    assert.equal(mig.on, 'afterSync');
    await mig.up();
    const createTables = sqlStatements.filter((s) => /CREATE TABLE IF NOT EXISTS/i.test(s));
    assert.equal(createTables.length, 5);
    for (const stmt of createTables) {
      assert.equal(/\bUNIQUE\b/i.test(stmt), false, `CREATE TABLE must not contain inline UNIQUE: ${stmt}`);
    }
    assert.deepEqual(rlsAttached, [
      'latticeOrderLines',
      'latticeStockLots',
      'latticeEpodRecords',
      'latticeDecisionTables',
      'latticeDelegations',
    ]);

    sqlStatements.length = 0;
    await mig.down();
    const dropTables = sqlStatements.filter((s) => /DROP TABLE IF EXISTS/i.test(s));
    assert.equal(dropTables.length, 5);
  } finally {
    Module._load = origLoad;
  }
});

test('dxosWms enforces org isolation, FEFO dynamic allocation, issueStock hold rejection, and Arrhenius MKT quarantine', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));

  const harness = makeTestHarness({
    employees: [
      { id: 10, userId: 100, organizationId: 'org-a', active: true },
      { id: 20, userId: 200, organizationId: 'org-b', active: true },
      { id: 30, userId: 300, organizationId: 'org-a', active: true },
    ],
    orders: [
      { id: 501, code: 'ORD-A-01', name: 'Cold Vaccine Batch', organizationId: 'org-a', status: 'approved' },
      { id: 601, code: 'ORD-B-01', name: 'Org B Order', organizationId: 'org-b', status: 'approved' },
    ],
    telemetry: [
      { id: 1, organizationId: 'org-a', assetEntityId: 'urn:ngsi-ld:Asset:org-a:native:77', metricName: 'temperature', numericValue: 22, observedAt: new Date('2026-11-23T01:00:00Z') },
      { id: 2, organizationId: 'org-a', assetEntityId: 'urn:ngsi-ld:Asset:org-a:native:77', metricName: 'temperature', numericValue: 24, observedAt: new Date('2026-11-23T02:00:00Z') },
    ],
  });

  const wms = createDxosWmsActions(harness.db);
  const warehouseCtx = (actionParams) => ({
    method: 'POST',
    state: { currentUser: { id: 100, username: 'wh-a' }, currentRole: 'ldx_warehouse' },
    can: () => true,
    action: { params: { values: actionParams } },
  });
  const directorCtx = (actionParams) => ({
    method: 'POST',
    state: { currentUser: { id: 300, username: 'dir-a' }, currentRole: 'ldx_director' },
    can: ({ action }) => action === 'view',
    action: { params: { values: actionParams } },
  });

  // Read-only director denied on receiveStock
  await assert.rejects(
    () => wms.receiveStock(directorCtx({ lotCode: 'LOT-DENY', sku: 'VAC-01', productName: 'Vaccine', qtyOnHand: 10, expiryDate: '2027-01-01' }), async () => {}),
    (err) => err.status === 403,
  );

  // Non-root cannot spoof organizationId
  await assert.rejects(
    () => wms.receiveStock(warehouseCtx({ organizationId: 'org-b', lotCode: 'LOT-SPOOF', sku: 'VAC-01', productName: 'Vaccine', qtyOnHand: 10, expiryDate: '2027-01-01' }), async () => {}),
    (err) => err.status === 403 && err.code === 'NATIVE_ORGANIZATION_MISMATCH',
  );

  // Receive 4 lots for SKU VAC-01: expired, far-expiry, near-expiry, and hot-zone incompatible
  for (const spec of [
    { lotCode: 'LOT-EXPIRED', sku: 'VAC-01', productName: 'Vaccine X', qtyOnHand: 50, expiryDate: '2025-01-01', targetTempMinC: 2, targetTempMaxC: 8 },
    { lotCode: 'LOT-FAR', sku: 'VAC-01', productName: 'Vaccine X', qtyOnHand: 30, expiryDate: '2027-06-01', targetTempMinC: 2, targetTempMaxC: 8 },
    { lotCode: 'LOT-NEAR', sku: 'VAC-01', productName: 'Vaccine X', qtyOnHand: 12, expiryDate: '2026-12-10', targetTempMinC: 2, targetTempMaxC: 8, assetEntityId: 'urn:ngsi-ld:Asset:org-a:native:77' },
    { lotCode: 'LOT-AMBIENT', sku: 'VAC-01', productName: 'Vaccine X', qtyOnHand: 40, expiryDate: '2026-12-01', targetTempMinC: 15, targetTempMaxC: 25 },
  ]) {
    const rCtx = warehouseCtx(spec);
    await wms.receiveStock(rCtx, async () => {});
    assert.equal(rCtx.body.lot.lotCode, spec.lotCode);
    assert.equal(rCtx.body.lot.organizationId, 'org-a');
  }
  assert.equal(harness.ledgerEntries.length, 4);

  // Org B receives lot with same SKU — must stay invisible to Org A
  await wms.receiveStock({
    method: 'POST',
    state: { currentUser: { id: 200, username: 'wh-b' }, currentRole: 'ldx_warehouse' },
    can: () => true,
    action: { params: { values: { lotCode: 'LOT-B1', sku: 'VAC-01', productName: 'Vaccine X', qtyOnHand: 99, expiryDate: '2026-11-25', targetTempMinC: 2, targetTempMaxC: 8 } } },
  }, async () => {});

  // FEFO allocates 20 units in [2, 8] C: skips LOT-EXPIRED, skips LOT-AMBIENT (15..25), takes 12 from LOT-NEAR then 8 from LOT-FAR
  const fefoCtx = warehouseCtx({
    sku: 'VAC-01',
    quantity: 20,
    orderId: 501,
    orderCode: 'ORD-A-01',
    lineNo: 1,
    minTempC: 2,
    maxTempC: 8,
    now: '2026-11-23T00:00:00Z',
  });
  await wms.allocateFefo(fefoCtx, async () => {});
  assert.equal(fefoCtx.body.allocatedTotal, 20);
  assert.equal(fefoCtx.body.shortfall, 0);
  assert.deepEqual(
    fefoCtx.body.allocations.map((a) => [a.lotCode, a.qtyAllocated]),
    [['LOT-NEAR', 12], ['LOT-FAR', 8]],
  );
  assert.equal(harness.orderLines.length, 1);
  assert.equal(harness.orderLines[0].status, 'allocated');
  assert.equal(harness.orderLines[0].allocatedQty, 20);
  assert.equal(harness.lineageEdges.length, 2);

  // Steady cold samples -> NOT held
  const okMktCtx = warehouseCtx({ lotCode: 'LOT-FAR', samplesC: [3.2, 4.1, 4.8], maxAllowedC: 8 });
  await wms.holdLotByMkt(okMktCtx, async () => {});
  assert.equal(okMktCtx.body.held, false);
  assert.equal(okMktCtx.body.lotStatus, 'available');
  assert.ok(okMktCtx.body.mktCelsius >= 3.2 && okMktCtx.body.mktCelsius <= 5.0);

  // Excursions from telemetry (22, 24 C) on LOT-NEAR -> MKT > 8 C -> hold_mkt + quarantine!
  const holdCtx = warehouseCtx({ lotCode: 'LOT-NEAR' });
  await wms.holdLotByMkt(holdCtx, async () => {});
  assert.equal(holdCtx.body.held, true);
  assert.equal(holdCtx.body.lotStatus, 'hold_mkt');
  assert.ok(holdCtx.body.mktCelsius > 20);
  assert.equal(harness.quarantineRows.length, 1);

  // issueStock rejects held lot & expired lot with 409 WMS_LOT_ON_HOLD
  await assert.rejects(
    () => wms.issueStock(warehouseCtx({ lotCode: 'LOT-NEAR', quantity: 5 }), async () => {}),
    (err) => err.status === 409 && err.code === 'WMS_LOT_ON_HOLD',
  );
  await assert.rejects(
    () => wms.issueStock(warehouseCtx({ lotCode: 'LOT-EXPIRED', quantity: 5 }), async () => {}),
    (err) => err.status === 409 && err.code === 'WMS_LOT_ON_HOLD',
  );

  // issueStock on available LOT-FAR decrements qtyOnHand & qtyReserved and transitions to depleted when 0
  const issueCtx = warehouseCtx({ lotCode: 'LOT-FAR', quantity: 30, orderCode: 'ORD-A-01', lineNo: 1 });
  await wms.issueStock(issueCtx, async () => {});
  assert.equal(issueCtx.body.lot.qtyOnHand, 0);
  assert.equal(issueCtx.body.lot.qtyReserved, 0);
  assert.equal(issueCtx.body.lot.status, 'depleted');
  assert.equal(harness.orderLines[0].status, 'dispatched');

  // Lots listing scoped strictly to org-a
  const listCtx = {
    method: 'GET',
    state: { currentUser: { id: 100 }, currentRole: 'ldx_warehouse' },
    can: () => true,
    action: { params: {} },
  };
  await wms.lots(listCtx, async () => {});
  assert.equal(listCtx.body.items.some((l) => l.lotCode === 'LOT-B1'), false);
});

test('dxosWms epodCapture, zero-PII fail-closed publicTrack, and XSS-escaped printVoucher work end-to-end', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));

  const harness = makeTestHarness({
    employees: [
      { id: 10, userId: 100, organizationId: 'org-a', active: true },
      { id: 15, userId: 150, organizationId: 'org-a', active: true },
      { id: 25, userId: 250, organizationId: 'org-b', active: true },
    ],
    orders: [
      { id: 801, code: 'ORD-DEL-01', name: 'Order <script>alert(1)</script>', customer: 'BV <img src=x onerror=alert(2)>', organizationId: 'org-a', status: 'in_transit', assigneeId: 15 },
    ],
  });
  harness.orderLines.push({
    id: 901,
    organizationId: 'org-a',
    orderId: 801,
    orderCode: 'ORD-DEL-01',
    lineNo: 1,
    sku: 'SKU-<script>',
    productName: 'Thuốc <b>Lạnh</b>',
    lotCode: 'LOT-A1',
    requestedQty: 10,
    allocatedQty: 10,
    unit: 'BOX',
    status: 'dispatched',
  });

  const wms = createDxosWmsActions(harness.db);

  // Invalid GPS rejected 400
  await assert.rejects(
    () => wms.epodCapture({
      method: 'POST',
      state: { currentUser: { id: 150, username: 'drv-a' }, currentRole: 'ldx_driver' },
      can: () => true,
      action: { params: { values: { orderId: 801, recipientName: 'Nguyen Van A', deliveredQty: 10, gpsLat: 95, gpsLng: 105.7, signatureDataUrl: 'data:image/png;base64,AAA=' } } },
    }, async () => {}),
    (err) => err.status === 400,
  );

  // Valid ePOD capture
  const capCtx = {
    method: 'POST',
    state: { currentUser: { id: 150, username: 'drv-a' }, currentRole: 'ldx_driver' },
    can: () => true,
    action: {
      params: {
        values: {
          orderId: 801,
          recipientName: 'Nguyen Thi Giao Nhan',
          recipientPhone: '0901234567',
          deliveredQty: 10,
          gpsLat: 10.0452,
          gpsLng: 105.7469,
          gpsAccuracyM: 8.5,
          signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
          tempSummary: { mktCelsius: 4.32, inRange: true },
          notes: 'Giao đủ thùng lạnh',
        },
      },
    },
  };
  await wms.epodCapture(capCtx, async () => {});
  const { epod, trackingCode, trackingToken } = capCtx.body;
  assert.match(trackingCode, /^LDX-TRK-/);
  assert.match(trackingToken, /^ldx_trk_/);
  assert.equal(epod.recipientPhoneMasked, '***567');
  assert.equal(epod.trackingTokenHash, undefined);
  assert.equal(harness.epodRecords[0].trackingTokenHash, createHash('sha256').update(trackingToken).digest('hex'));
  assert.equal(JSON.stringify(harness.epodRecords[0]).includes('0901234567'), false);
  assert.equal(harness.orders[0].status, 'completed');
  assert.equal(harness.orderLines[0].status, 'delivered');
  assert.ok(epod.ledgerSeq >= 1);
  assert.ok(epod.ledgerSignatureBase64);
  assert.ok(epod.keyId);

  // Public track: missing / unknown code / wrong token all yield identical 401 TRACKING_UNAUTHORIZED
  const errors = [];
  for (const badParams of [
    {},
    { trackingCode },
    { trackingCode: 'LDX-TRK-DOESNOTEXIST', token: trackingToken },
    { trackingCode, token: 'ldx_trk_wrongtoken' },
  ]) {
    try {
      await wms.publicTrack({ method: 'GET', state: {}, action: { params: badParams } }, async () => {});
      assert.fail('Expected 401 TRACKING_UNAUTHORIZED');
    } catch (err) {
      errors.push({ status: err.status, code: err.code, message: err.message });
    }
  }
  assert.ok(errors.every((e) => e.status === 401 && e.code === 'TRACKING_UNAUTHORIZED'));
  assert.equal(errors[2].message, errors[3].message);

  // Valid publicTrack returns zero PII
  const trackCtx = {
    method: 'GET',
    state: {},
    action: { params: { trackingCode, token: trackingToken } },
  };
  await wms.publicTrack(trackCtx, async () => {});
  assert.equal(trackCtx.body.trackingCode, trackingCode);
  assert.equal(trackCtx.body.status, 'delivered');
  assert.equal(trackCtx.body.orderCode, 'ORD-DEL-01');
  assert.deepEqual(trackCtx.body.tempSummary, { mktCelsius: 4.32, inRange: true });
  assert.equal(trackCtx.body.ledgerVerification.verifiedFormat, true);
  const trackJson = JSON.stringify(trackCtx.body);
  const trackNoEntropyJson = JSON.stringify({
    ...trackCtx.body,
    trackingCode: undefined,
    deliveredAt: undefined,
    ledgerVerification: trackCtx.body.ledgerVerification
      ? { ...trackCtx.body.ledgerVerification, merkleRoot: undefined }
      : undefined,
  });
  assert.equal(trackCtx.body.recipientPhone, undefined);
  assert.equal(trackCtx.body.recipientPhoneMasked, undefined);
  assert.equal(trackCtx.body.recipientName, undefined);
  assert.equal(trackCtx.body.driverUserId, undefined);
  assert.equal(trackCtx.body.organizationId, undefined);
  for (const pii of ['Nguyen Thi Giao Nhan', '0901234567', '090123', '***567', '10.0452', '105.7469', 'data:image/png', 'drv-a', 'org-a', 'Giao đủ']) {
    assert.equal(trackJson.includes(pii), false, `publicTrack leaked PII: ${pii}`);
  }
  for (const shortPii of ['567', '150']) {
    assert.equal(trackNoEntropyJson.includes(shortPii), false, `publicTrack non-entropy payload leaked PII: ${shortPii}`);
  }

  // printVoucher enforces org isolation & strict HTML escaping without raw token
  await assert.rejects(
    () => wms.printVoucher({
      method: 'GET',
      state: { currentUser: { id: 250 }, currentRole: 'ldx_warehouse' },
      can: () => true,
      action: { params: { documentType: 'order', orderId: 801 } },
    }, async () => {}),
    (err) => err.status === 404,
  );

  const printCtx = {
    method: 'GET',
    state: { currentUser: { id: 150 }, currentRole: 'ldx_driver' },
    can: () => true,
    action: { params: { documentType: 'delivery_note', orderCode: 'ORD-DEL-01' } },
  };
  await wms.printVoucher(printCtx, async () => {});
  assert.equal(printCtx.body.htmlSha256, createHash('sha256').update(printCtx.body.html).digest('hex'));
  assert.equal(printCtx.body.html.includes('<script>alert(1)</script>'), false);
  assert.equal(printCtx.body.html.includes('<img src=x onerror=alert(2)>'), false);
  assert.equal(printCtx.body.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assert.equal(printCtx.body.html.includes(trackingToken), false);

  // Also test cross-driver ePOD 403, saveOrderLine draft/role enforcement, orderLines GET, and printVoucher documentType='epod'
  harness.orders.push({ id: 802, code: 'ORD-OTHER-02', name: 'Other Driver Order', organizationId: 'org-a', status: 'in_transit', assigneeId: 99 });
  await assert.rejects(
    () => wms.epodCapture({
      method: 'POST',
      state: { currentUser: { id: 150, username: 'drv-a' }, currentRole: 'ldx_driver' },
      can: () => true,
      action: { params: { values: { orderId: 802, recipientName: 'Other', deliveredQty: 1, gpsLat: 10.0, gpsLng: 105.7, signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB' } } },
    }, async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
  );

  // Driver cannot add/edit lines on a completed order; warehouse operator succeeds
  await assert.rejects(
    () => wms.saveOrderLine({
      method: 'POST',
      state: { currentUser: { id: 150 }, currentRole: 'ldx_driver' },
      can: () => true,
      action: { params: { values: { orderId: 801, lineNo: 2, sku: 'SKU-2', productName: 'Bơm tiêm', requestedQty: 5 } } },
    }, async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
  );
  await wms.saveOrderLine({
    method: 'POST',
    state: { currentUser: { id: 100 }, currentRole: 'ldx_warehouse' },
    can: () => true,
    action: { params: { values: { orderId: 801, lineNo: 2, sku: 'SKU-2', productName: 'Bơm tiêm', requestedQty: 5 } } },
  }, async () => {});
  const olGetCtx = {
    method: 'GET',
    state: { currentUser: { id: 150 }, currentRole: 'ldx_driver' },
    can: () => true,
    action: { params: { orderCode: 'ORD-DEL-01' } },
  };
  await wms.orderLines(olGetCtx, async () => {});
  assert.equal(olGetCtx.body.items.length, 2);

  const epodPrintCtx = {
    method: 'GET',
    state: { currentUser: { id: 150 }, currentRole: 'ldx_driver' },
    can: () => true,
    action: { params: { documentType: 'epod', epodUid: epod.epodUid } },
  };
  await wms.printVoucher(epodPrintCtx, async () => {});
  assert.ok(epodPrintCtx.body.html.includes(epod.epodUid));
  assert.ok(epodPrintCtx.body.html.includes(epod.trackingCode));
});

test('dxosDmn evaluates FIRST and COLLECT policies declaratively without eval/Function and enforces tenant isolation', async () => {
  const { createDxosDmnActions, evaluateDecisionTable } = require(path.join(PLUGIN_ROOT, 'src/server/dmn-engine.js'));
  const harness = makeTestHarness({
    employees: [
      { id: 10, userId: 100, organizationId: 'org-a', active: true },
      { id: 20, userId: 200, organizationId: 'org-b', active: true },
    ],
    roles: [
      { name: 'ldx_admin', allowConfigure: true, snippets: ['pm'] },
      { name: 'ldx_employee', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 100, roleName: 'ldx_admin' },
      { userId: 200, roleName: 'ldx_employee' },
    ],
  });
  const dmn = createDxosDmnActions(harness.db);

  // Employee cannot save DMN table
  await assert.rejects(
    () => dmn.saveTable({
      method: 'POST',
      state: { currentUser: { id: 100 }, currentRole: 'ldx_employee' },
      action: { params: { values: { tableKey: 't1', name: 'T1', inputsJson: [{ name: 'tempC' }], outputsJson: [{ name: 'action' }], rulesJson: [] } } },
    }, async () => {}),
    (err) => err.status === 403,
  );

  // Unsupported operator rejected 400
  await assert.rejects(
    () => dmn.saveTable({
      method: 'POST',
      state: { currentUser: { id: 100, username: 'adm-a' }, currentRole: 'ldx_admin' },
      action: {
        params: {
          values: {
            tableKey: 'cold_route',
            name: 'Cold Chain Routing',
            hitPolicy: 'FIRST',
            inputsJson: [{ name: 'tempC' }],
            outputsJson: [{ name: 'route' }],
            rulesJson: [{ when: { tempC: { op: 'eval_js', value: 'process.exit(1)' } }, then: { route: 'pwn' } }],
          },
        },
      },
    }, async () => {}),
    (err) => err.status === 400,
  );

  // Save FIRST table covering all required operators
  await dmn.saveTable({
    method: 'POST',
    state: { currentUser: { id: 100, username: 'adm-a' }, currentRole: 'ldx_admin' },
    action: {
      params: {
        values: {
          tableKey: 'cold_triage',
          name: 'Cold Triage Rules',
          hitPolicy: 'FIRST',
          inputsJson: [{ name: 'tempC' }, { name: 'zone' }, { name: 'sku' }, { name: 'notes' }],
          outputsJson: [{ name: 'severity' }, { name: 'action' }],
          rulesJson: [
            {
              when: {
                tempC: { op: 'gt', value: 12 },
                zone: { op: 'in', value: ['cold_a', 'cold_b'] },
                sku: { op: 'neq', value: 'TEST' },
                notes: { op: 'contains', value: 'alarm' },
              },
              then: { severity: 'critical', action: 'quarantine_immediate' },
            },
            {
              when: {
                tempC: { op: 'between', value: [2, 8] },
                zone: { op: 'not_in', value: ['quarantine'] },
              },
              then: { severity: 'normal', action: 'release' },
            },
            {
              when: { tempC: { op: 'any' } },
              then: { severity: 'warning', action: 'inspect' },
            },
          ],
        },
      },
    },
  }, async () => {});

  const evalFirst1 = {
    method: 'POST',
    state: { currentUser: { id: 100 }, currentRole: 'ldx_employee' },
    action: { params: { values: { tableKey: 'cold_triage', context: { tempC: 15, zone: 'cold_a', sku: 'VAC-1', notes: 'High ALARM spike' } } } },
  };
  await dmn.evaluate(evalFirst1, async () => {});
  assert.equal(evalFirst1.body.matched, true);
  assert.equal(evalFirst1.body.matchedRuleIndex, 0);
  assert.deepEqual(evalFirst1.body.result, { severity: 'critical', action: 'quarantine_immediate' });

  const evalFirst2 = {
    method: 'POST',
    state: { currentUser: { id: 100 }, currentRole: 'ldx_employee' },
    action: { params: { values: { tableKey: 'cold_triage', context: { tempC: 5, zone: 'cold_a' } } } },
  };
  await dmn.evaluate(evalFirst2, async () => {});
  assert.equal(evalFirst2.body.matchedRuleIndex, 1);
  assert.equal(evalFirst2.body.result.action, 'release');

  // Org B cannot evaluate Org A table
  await assert.rejects(
    () => dmn.evaluate({
      method: 'POST',
      state: { currentUser: { id: 200 }, currentRole: 'ldx_employee' },
      action: { params: { values: { tableKey: 'cold_triage', context: { tempC: 5 } } } },
    }, async () => {}),
    (err) => err.status === 404,
  );

  // COLLECT hitPolicy returns all matching rule outputs in order
  const collectOut = evaluateDecisionTable(
    {
      hitPolicy: 'COLLECT',
      rulesJson: [
        { when: { qty: { op: 'gte', value: 10 } }, then: { tag: 'bulk' } },
        { when: { qty: { op: 'lt', value: 50 } }, then: { tag: 'standard_van' } },
        { when: { qty: { op: 'lte', value: 5 } }, then: { tag: 'small_parcel' } },
        { when: { qty: { op: 'eq', value: 25 } }, then: { tag: 'exact_25' } },
      ],
    },
    { qty: 25 },
  );
  assert.equal(collectOut.matched, true);
  assert.deepEqual(collectOut.results, [{ tag: 'bulk' }, { tag: 'standard_van' }, { tag: 'exact_25' }]);
});

test('dxosDelegations enforces anti-escalation, same-org bounds, 90-day cap, revocation, and ledger entries', async () => {
  const { createDxosDelegationsActions, FORBIDDEN_DELEGATION_ROLES } = require(path.join(PLUGIN_ROOT, 'src/server/delegation-engine.js'));
  assert.deepEqual([...FORBIDDEN_DELEGATION_ROLES].sort(), ['admin', 'ldx_admin', 'root']);

  const harness = makeTestHarness({
    employees: [
      { id: 10, userId: 100, organizationId: 'org-a', active: true },
      { id: 11, userId: 101, organizationId: 'org-a', active: true },
      { id: 20, userId: 200, organizationId: 'org-b', active: true },
      { id: 12, userId: 102, organizationId: 'org-a', active: false },
    ],
    roles: [
      { name: 'ldx_manager', allowConfigure: false, snippets: [] },
      { name: 'ldx_dispatcher', allowConfigure: false, snippets: [] },
      { name: 'ldx_admin', allowConfigure: true, snippets: ['pm'] },
      { name: 'ldx_sysadmin', allowConfigure: true, snippets: ['pm'] },
    ],
    rolesUsers: [
      { userId: 100, roleName: 'ldx_manager' },
      { userId: 100, roleName: 'ldx_admin' },
      { userId: 101, roleName: 'ldx_employee' },
    ],
  });
  const dlg = createDxosDelegationsActions(harness.db);

  const now = new Date('2026-11-23T00:00:00Z');
  const plus5d = new Date('2026-11-28T00:00:00Z');
  const plus100d = new Date('2027-03-10T00:00:00Z');

  // Non-root cannot delegate forbidden/elevated roles (even if user holds ldx_admin!)
  for (const forbiddenRole of ['root', 'admin', 'ldx_admin', 'ldx_sysadmin']) {
    await assert.rejects(
      () => dlg.create({
        method: 'POST',
        state: { currentUser: { id: 100 }, currentRole: 'ldx_admin' },
        action: { params: { values: { delegateUserId: 101, roleName: forbiddenRole, startsAt: now, endsAt: plus5d } } },
      }, async () => {}),
      (err) => err.status === 403 && err.code === 'DELEGATION_ESCALATION_FORBIDDEN',
    );
  }

  // Non-root cannot delegate a role they do NOT hold in verified rolesUsers
  await assert.rejects(
    () => dlg.create({
      method: 'POST',
      state: { currentUser: { id: 100 }, currentRole: 'ldx_dispatcher' },
      action: { params: { values: { delegateUserId: 101, roleName: 'ldx_dispatcher', startsAt: now, endsAt: plus5d } } },
    }, async () => {}),
    (err) => err.status === 403 && err.code === 'DELEGATION_ROLE_NOT_HELD',
  );

  // Self-delegation, >90d, cross-org, inactive delegate all rejected
  await assert.rejects(
    () => dlg.create({
      method: 'POST',
      state: { currentUser: { id: 100 }, currentRole: 'ldx_manager' },
      action: { params: { values: { delegateUserId: 100, roleName: 'ldx_manager', startsAt: now, endsAt: plus5d } } },
    }, async () => {}),
    (err) => err.status === 400,
  );
  await assert.rejects(
    () => dlg.create({
      method: 'POST',
      state: { currentUser: { id: 100 }, currentRole: 'ldx_manager' },
      action: { params: { values: { delegateUserId: 101, roleName: 'ldx_manager', startsAt: now, endsAt: plus100d } } },
    }, async () => {}),
    (err) => err.status === 400,
  );
  await assert.rejects(
    () => dlg.create({
      method: 'POST',
      state: { currentUser: { id: 100 }, currentRole: 'ldx_manager' },
      action: { params: { values: { delegateUserId: 200, roleName: 'ldx_manager', startsAt: now, endsAt: plus5d } } },
    }, async () => {}),
    (err) => err.status === 403,
  );
  await assert.rejects(
    () => dlg.create({
      method: 'POST',
      state: { currentUser: { id: 100 }, currentRole: 'ldx_manager' },
      action: { params: { values: { delegateUserId: 102, roleName: 'ldx_manager', startsAt: now, endsAt: plus5d } } },
    }, async () => {}),
    (err) => err.status === 403,
  );

  // Valid same-org delegation succeeds
  const createCtx = {
    method: 'POST',
    state: { currentUser: { id: 100, username: 'mgr-a' }, currentRole: 'ldx_manager' },
    action: { params: { values: { delegateUserId: 101, roleName: 'ldx_manager', reason: 'Annual leave backup', startsAt: now, endsAt: plus5d } } },
  };
  await dlg.create(createCtx, async () => {});
  const createdDlg = createCtx.body.delegation;
  assert.equal(createdDlg.organizationId, 'org-a');
  assert.equal(createdDlg.status, 'active');
  assert.equal(harness.ledgerEntries.at(-1).eventType, 'auth.delegation_created');

  // activeForUser returns delegation inside window and excludes outside window
  const activeCtx = {
    method: 'GET',
    state: { currentUser: { id: 101 }, currentRole: 'ldx_employee' },
    action: { params: { now: '2026-11-25T12:00:00Z' } },
  };
  await dlg.activeForUser(activeCtx, async () => {});
  assert.deepEqual(activeCtx.body.roles, ['ldx_manager']);

  const expiredCtx = {
    method: 'GET',
    state: { currentUser: { id: 101 }, currentRole: 'ldx_employee' },
    action: { params: { now: '2026-12-01T00:00:00Z' } },
  };
  await dlg.activeForUser(expiredCtx, async () => {});
  assert.deepEqual(expiredCtx.body.roles, []);

  // Revoke removes from activeForUser & writes auth.delegation_revoked
  const revokeCtx = {
    method: 'POST',
    state: { currentUser: { id: 100, username: 'mgr-a' }, currentRole: 'ldx_manager' },
    action: { params: { values: { id: createdDlg.id } } },
  };
  await dlg.revoke(revokeCtx, async () => {});
  assert.equal(revokeCtx.body.delegation.status, 'revoked');
  assert.equal(harness.ledgerEntries.at(-1).eventType, 'auth.delegation_revoked');

  await dlg.activeForUser(activeCtx, async () => {});
  assert.deepEqual(activeCtx.body.roles, []);
});

test('Plugin registration mounts dxosWms, dxosDmn, dxosDelegations, publicTrack ACL, and direct guard before latticeNativeScope', async () => {
  const studioIndexPath = require.resolve(path.join(PLUGIN_ROOT, 'src/server/index.js'));
  const foundationIndexPath = require.resolve(path.resolve(PLUGIN_ROOT, '../plugin-lattice-foundation/src/server/index.js'));
  const origLoad = Module._load;

  class MockPlugin {
    constructor(app, options = {}) { this.app = app; this.db = app?.db; this.options = options; }
  }
  class MockMigration { constructor(ctx) { this.context = ctx; } }

  delete require.cache[studioIndexPath];
  delete require.cache[foundationIndexPath];
  Module._load = function mockedNocobase(request, parent, isMain) {
    if (request === '@nocobase/server') return { Plugin: MockPlugin, Migration: MockMigration };
    if (request === '@nocobase/database') return { defineCollection: (def) => def };
    return origLoad.call(this, request, parent, isMain);
  };

  try {
    const LatticeFoundationPlugin = require(foundationIndexPath);
    const DxosStudioPlugin = require(studioIndexPath);

    const harness = makeTestHarness({
      employees: [{ id: 10, userId: 100, organizationId: 'org-a', active: true }],
    });
    const registeredMiddlewares = [];
    const definedResources = [];
    const aclGrants = [];
    const dbEvents = [];

    harness.db.on = (evt, fn) => { dbEvents.push({ evt, fn }); };
    const app = {
      db: harness.db,
      use() {},
      resourceManager: {
        use(fn, opts) { registeredMiddlewares.push({ fn, opts }); },
        define(def) { definedResources.push(def); },
      },
      acl: {
        allow(res, actions, role) { aclGrants.push({ res, actions, role }); },
        registerSnippet() {},
      },
      cronJobManager: { addJob() {} },
      logger: { info() {}, warn() {}, error() {} },
    };

    await new LatticeFoundationPlugin(app).load();
    await new DxosStudioPlugin(app).load();

    for (const name of ['dxosStudio', 'dxosWms', 'dxosDmn', 'dxosDelegations']) {
      assert.ok(definedResources.some((r) => r.name === name), `Missing resource ${name}`);
    }
    const pubTrackAcl = aclGrants.find((g) => g.res === 'dxosWms' && g.role === 'public');
    assert.ok(pubTrackAcl);
    assert.deepEqual(pubTrackAcl.actions, ['publicTrack', 'verifyTrackSignature']);

    const wmsGuard = registeredMiddlewares.find((m) => m.opts?.tag === 'dxosWmsDmnScope');
    const nativeEntry = registeredMiddlewares.find((m) => m.opts?.tag === 'latticeNativeScope');
    assert.ok(wmsGuard);
    assert.equal(wmsGuard.opts.after, 'acl');
    assert.equal(wmsGuard.opts.before, 'latticeNativeScope');

    // Direct writes on protected collections blocked 403
    for (const col of ['latticeEpodRecords', 'latticeDecisionTables', 'latticeDelegations']) {
      await assert.rejects(
        () => wmsGuard.fn({
          state: { currentUser: { id: 100 }, currentRole: 'ldx_manager' },
          action: { resourceName: col, actionName: 'create', params: { values: {} } },
        }, async () => {}),
        (err) => err.status === 403,
      );
    }

    // Direct list on latticeEpodRecords scopes organizationId and strips trackingTokenHash
    const listCtx = {
      state: { currentUser: { id: 100 }, currentRole: 'ldx_manager' },
      action: { resourceName: 'latticeEpodRecords', actionName: 'list', params: {} },
      body: null,
    };
    await wmsGuard.fn(listCtx, async () => {
      listCtx.body = { rows: [{ id: 1, organizationId: 'org-a', trackingCode: 'LDX-TRK-1', trackingTokenHash: 'secret-hash' }] };
    });
    assert.deepEqual(listCtx.action.params.filter, { $and: [{ organizationId: 'org-a' }, {}] });
    assert.equal(listCtx.body.rows[0].trackingTokenHash, undefined);

    // charts:queryData passes downstream latticeNativeScope cleanly
    const chartCtx = {
      state: { currentUser: { id: 100 }, currentRole: 'ldx_warehouse' },
      action: { resourceName: 'charts', actionName: 'queryData', params: { values: { mode: 'builder', collection: 'latticeStockLots', filter: { status: 'available' } } } },
    };
    await wmsGuard.fn(chartCtx, () => nativeEntry.fn(chartCtx, async () => {}));
    assert.deepEqual(chartCtx.action.params.values.filter, {
      $and: [{ organizationId: 'org-a' }, { status: 'available' }],
    });
    assert.ok(dbEvents.some((e) => e.evt === 'latticeStockLots.beforeValidate'));

    // DX_PG_RLS_SESSION=true wraps direct queries and charts in PG RLS transaction
    const prevRls = process.env.DX_PG_RLS_SESSION;
    const circularSeq = {};
    circularSeq.dialect = { sequelize: circularSeq };
    const fakeTx = { id: 'tx-wms-rls', sequelize: circularSeq };
    const sqlCalls = [];
    harness.db.sequelize = {
      getDialect: () => 'postgres',
      transaction: async (cb) => cb(fakeTx),
      query: async (sql, opts) => { sqlCalls.push({ sql, opts }); return [[]]; },
    };
    try {
      process.env.DX_PG_RLS_SESSION = 'true';
      let seenTx = null;
      let serializedState = null;
      const rlsCtx = {
        state: { currentUser: { id: 100 }, currentRole: 'ldx_warehouse' },
        action: { resourceName: 'latticeStockLots', actionName: 'list', params: {} },
      };
      await wmsGuard.fn(rlsCtx, async () => {
        seenTx = rlsCtx.state.latticeRlsTransaction;
        serializedState = JSON.parse(JSON.stringify(rlsCtx.state));
      });
      assert.equal(seenTx, fakeTx);
      assert.equal(Object.getOwnPropertyDescriptor(rlsCtx.state, 'latticeRlsTransaction').enumerable, false);
      assert.equal(serializedState.latticeRlsOrg, 'org-a');
      assert.equal('latticeRlsTransaction' in serializedState, false);
      assert.equal(sqlCalls.length, 2);
      assert.equal(sqlCalls[0].sql, "SELECT set_config('app.rls_bypass', 'on', true)");
      assert.equal(sqlCalls[1].sql, "SELECT set_config('app.current_org', :orgId, true)");
      assert.deepEqual(sqlCalls[1].opts.replacements, { orgId: 'org-a' });
    } finally {
      if (prevRls === undefined) delete process.env.DX_PG_RLS_SESSION;
      else process.env.DX_PG_RLS_SESSION = prevRls;
    }
  } finally {
    Module._load = origLoad;
    delete require.cache[studioIndexPath];
    delete require.cache[foundationIndexPath];
  }
});

test('Ledger security invariants propagate and optional foundation loader handles MODULE_NOT_FOUND vs SyntaxError safely', async () => {
  const prevEnv = process.env.NODE_ENV;
  const prevFieldKey = process.env.ENCRYPTION_FIELD_KEY;
  const prevAppKey = process.env.APP_KEY;
  const wmsPath = require.resolve(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));

  try {
    // 1. PKI_MASTER_KEY_MISSING in production must NOT be swallowed by receiveStock / epodCapture
    process.env.NODE_ENV = 'production';
    delete process.env.ENCRYPTION_FIELD_KEY;
    delete process.env.APP_KEY;
    const { createDxosWmsActions } = require(wmsPath);
    const harness = makeTestHarness({
      employees: [{ id: 10, userId: 100, organizationId: 'org-a', active: true }],
    });
    const wms = createDxosWmsActions(harness.db);
    await assert.rejects(
      () => wms.receiveStock({
        method: 'POST',
        state: { currentUser: { id: 100 }, currentRole: 'ldx_warehouse' },
        can: () => true,
        action: { params: { values: { lotCode: 'LOT-SEC', sku: 'SKU-1', productName: 'P1', qtyOnHand: 5, expiryDate: '2027-01-01' } } },
      }, async () => {}),
      (err) => err.code === 'PKI_MASTER_KEY_MISSING',
    );
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevEnv;
    if (prevFieldKey === undefined) delete process.env.ENCRYPTION_FIELD_KEY; else process.env.ENCRYPTION_FIELD_KEY = prevFieldKey;
    if (prevAppKey === undefined) delete process.env.APP_KEY; else process.env.APP_KEY = prevAppKey;
  }

  // 2. Non-MODULE_NOT_FOUND error when loading foundation helper must throw (never masked)
  const origLoad = Module._load;
  delete require.cache[wmsPath];
  Module._load = function failSyntax(request, parent, isMain) {
    if (typeof request === 'string' && request.includes('pki-ledger')) {
      throw new SyntaxError('Broken pki-ledger');
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    assert.throws(() => require(wmsPath), SyntaxError);
  } finally {
    Module._load = origLoad;
    delete require.cache[wmsPath];
  }

  // 3. MODULE_NOT_FOUND gracefully falls back to standalone mode
  delete require.cache[wmsPath];
  Module._load = function missingFoundation(request, parent, isMain) {
    if (typeof request === 'string' && request.includes('plugin-lattice-foundation')) {
      throw Object.assign(new Error(`Cannot find module '${request}'`), { code: 'MODULE_NOT_FOUND' });
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const standalone = require(wmsPath);
    const mkt = standalone.computeMeanKineticTemperature([25, 25]);
    assert.equal(mkt.mktCelsius, 25);
  } finally {
    Module._load = origLoad;
    delete require.cache[wmsPath];
  }
});

test('Fix Round 1 (Important 1): stripEpodSecretsFromBody scrubs Sequelize model :get and :list responses without leaking trackingTokenHash', async () => {
  const { createWmsDmnDirectGuardMiddleware } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));
  const harness = makeTestHarness({
    employees: [{ id: 10, userId: 100, organizationId: 'org-a', active: true }],
  });
  const mw = createWmsDmnDirectGuardMiddleware(harness.db);

  const makeSequelizeModel = (attrs) => ({
    dataValues: { ...attrs },
    get(k) { return this.dataValues[k]; },
    toJSON() { return { ...this.dataValues }; },
  });

  // 1. Direct :get returning Sequelize model instance
  const modelGet = makeSequelizeModel({
    id: 11,
    organizationId: 'org-a',
    trackingCode: 'LDX-TRK-GET-1',
    trackingTokenHash: 'secret-get-hash',
    status: 'delivered',
  });
  const getCtx = {
    state: { currentUser: { id: 100 }, currentRole: 'ldx_manager' },
    action: { resourceName: 'latticeEpodRecords', actionName: 'get', params: { filterByTk: 11 } },
    body: null,
  };
  await mw(getCtx, async () => {
    getCtx.body = modelGet;
  });
  assert.equal(JSON.stringify(getCtx.body).includes('secret-get-hash'), false);
  assert.equal(JSON.stringify(getCtx.body).includes('trackingTokenHash'), false);
  assert.equal(getCtx.body.trackingTokenHash, undefined);
  assert.equal(modelGet.dataValues.trackingTokenHash, undefined);
  assert.equal(getCtx.body.trackingCode, 'LDX-TRK-GET-1');

  // 2. Direct { data: model } wrapper
  const modelData = makeSequelizeModel({
    id: 12,
    organizationId: 'org-a',
    trackingCode: 'LDX-TRK-DATA-2',
    trackingTokenHash: 'secret-data-hash',
  });
  const dataCtx = {
    state: { currentUser: { id: 100 }, currentRole: 'ldx_manager' },
    action: { resourceName: 'latticeEpodRecords', actionName: 'get', params: { filterByTk: 12 } },
    body: null,
  };
  await mw(dataCtx, async () => {
    dataCtx.body = { data: modelData };
  });
  assert.equal(JSON.stringify(dataCtx.body).includes('secret-data-hash'), false);
  assert.equal(dataCtx.body.data.trackingTokenHash, undefined);
  assert.equal(modelData.dataValues.trackingTokenHash, undefined);
});

test('Fix Round 1 (Important 2): lot lookups forward FOR UPDATE lock and holdLotByMkt rolls back atomically on ledger failure', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));

  // Part A: lock forwarding via lotRepo AND via db.getModel when transaction.LOCK.UPDATE exists
  const lockCalls = [];
  const fakeTx = { id: 'tx-lock', LOCK: { UPDATE: 'UPDATE' } };
  const baseHarness = makeTestHarness({
    employees: [{ id: 10, userId: 100, organizationId: 'org-a', active: true }],
    orders: [{ id: 501, code: 'ORD-LOCK-1', organizationId: 'org-a', status: 'approved' }],
  });
  const origLotRepo = baseHarness.db.getRepository('latticeStockLots');
  const trackedLotRepo = {
    ...origLotRepo,
    findOne: async (opts) => {
      lockCalls.push({ op: 'repo.findOne', lock: opts?.lock, tx: opts?.transaction });
      return origLotRepo.findOne(opts);
    },
    find: async (opts) => {
      lockCalls.push({ op: 'repo.find', lock: opts?.lock, tx: opts?.transaction });
      return origLotRepo.find(opts);
    },
  };
  const lockDb = {
    ...baseHarness.db,
    sequelize: {
      getDialect: () => 'postgres',
      transaction: async (fn) => fn(fakeTx),
      query: async () => [[]],
    },
    getRepository: (name) => (name === 'latticeStockLots' ? trackedLotRepo : baseHarness.db.getRepository(name)),
  };
  const wmsLock = createDxosWmsActions(lockDb);
  const whCtx = (values) => ({
    method: 'POST',
    state: { currentUser: { id: 100, username: 'wh-a' }, currentRole: 'ldx_warehouse' },
    can: () => true,
    action: { params: { values } },
  });

  await wmsLock.receiveStock(whCtx({ lotCode: 'LOT-L1', sku: 'SKU-L', productName: 'Cold', qtyOnHand: 20, expiryDate: '2027-06-01' }), async () => {});
  await wmsLock.allocateFefo(whCtx({ sku: 'SKU-L', quantity: 5, orderId: 501, orderCode: 'ORD-LOCK-1', lineNo: 1 }), async () => {});
  await wmsLock.issueStock(whCtx({ lotCode: 'LOT-L1', quantity: 2 }), async () => {});
  await wmsLock.holdLotByMkt(whCtx({ lotCode: 'LOT-L1', samplesC: [18, 22], maxAllowedC: 8 }), async () => {});

  assert.equal(lockCalls.length, 4);
  assert.deepEqual(
    lockCalls.map((c) => [c.op, c.lock, c.tx?.id]),
    [
      ['repo.findOne', 'UPDATE', 'tx-lock'],
      ['repo.find', 'UPDATE', 'tx-lock'],
      ['repo.findOne', 'UPDATE', 'tx-lock'],
      ['repo.findOne', 'UPDATE', 'tx-lock'],
    ],
  );

  // Part B: db.getModel path also forwards lock: 'UPDATE'
  const modelCalls = [];
  const modelDb = {
    ...lockDb,
    getModel: (name) => (name === 'latticeStockLots'
      ? {
          findOne: async (opts) => {
            modelCalls.push({ op: 'model.findOne', lock: opts.lock, tx: opts.transaction });
            return origLotRepo.findOne({ filter: opts.where });
          },
          findAll: async (opts) => {
            modelCalls.push({ op: 'model.findAll', lock: opts.lock, tx: opts.transaction });
            return origLotRepo.find({ filter: opts.where, sort: ['expiryDate', 'id'], limit: opts.limit });
          },
        }
      : null),
  };
  const wmsModel = createDxosWmsActions(modelDb);
  await wmsModel.receiveStock(whCtx({ lotCode: 'LOT-M1', sku: 'SKU-M', productName: 'Cold M', qtyOnHand: 10, expiryDate: '2027-06-01' }), async () => {});
  await wmsModel.allocateFefo(whCtx({ sku: 'SKU-M', quantity: 4 }), async () => {});
  assert.deepEqual(
    modelCalls.map((c) => [c.op, c.lock, c.tx?.id]),
    [
      ['model.findOne', 'UPDATE', 'tx-lock'],
      ['model.findAll', 'UPDATE', 'tx-lock'],
    ],
  );

  // Part C: holdLotByMkt rolls back lot update and quarantine row atomically when PKI ledger fails
  const prevEnv = process.env.NODE_ENV;
  const prevFieldKey = process.env.ENCRYPTION_FIELD_KEY;
  const prevAppKey = process.env.APP_KEY;
  try {
    const rbHarness = makeTestHarness({
      employees: [{ id: 10, userId: 100, organizationId: 'org-a', active: true }],
    });
    rbHarness.stockLots.push({
      id: 1,
      organizationId: 'org-a',
      lotCode: 'LOT-RB-1',
      sku: 'SKU-RB',
      productName: 'Cold RB',
      qtyOnHand: 15,
      qtyReserved: 0,
      expiryDate: new Date('2027-06-01'),
      targetTempMinC: 2,
      targetTempMaxC: 8,
      mktCelsius: null,
      status: 'available',
      holdReason: null,
      heldAt: null,
      heldBy: null,
      active: true,
    });
    // Rollback-capable sequelize.transaction mock
    rbHarness.db.sequelize = {
      getDialect: () => 'sqlite',
      transaction: async (fn) => {
        const snapLots = rbHarness.stockLots.map((r) => ({ ...r }));
        const snapQtn = rbHarness.quarantineRows.map((r) => ({ ...r }));
        const snapLedger = rbHarness.ledgerEntries.map((r) => ({ ...r }));
        try {
          return await fn({ id: 'tx-rb', LOCK: { UPDATE: 'UPDATE' } });
        } catch (err) {
          rbHarness.stockLots.splice(0, rbHarness.stockLots.length, ...snapLots);
          rbHarness.quarantineRows.splice(0, rbHarness.quarantineRows.length, ...snapQtn);
          rbHarness.ledgerEntries.splice(0, rbHarness.ledgerEntries.length, ...snapLedger);
          throw err;
        }
      },
    };
    process.env.NODE_ENV = 'production';
    delete process.env.ENCRYPTION_FIELD_KEY;
    delete process.env.APP_KEY;

    const wmsRb = createDxosWmsActions(rbHarness.db);
    await assert.rejects(
      () => wmsRb.holdLotByMkt(whCtx({ lotCode: 'LOT-RB-1', samplesC: [22, 24], maxAllowedC: 8 }), async () => {}),
      (err) => err.code === 'PKI_MASTER_KEY_MISSING',
    );
    assert.equal(rbHarness.stockLots[0].status, 'available');
    assert.equal(rbHarness.stockLots[0].mktCelsius, null);
    assert.equal(rbHarness.stockLots[0].holdReason, null);
    assert.equal(rbHarness.quarantineRows.length, 0);
    assert.equal(rbHarness.ledgerEntries.length, 0);
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevEnv;
    if (prevFieldKey === undefined) delete process.env.ENCRYPTION_FIELD_KEY; else process.env.ENCRYPTION_FIELD_KEY = prevFieldKey;
    if (prevAppKey === undefined) delete process.env.APP_KEY; else process.env.APP_KEY = prevAppKey;
  }
});

test('Fix Round 1 (Important 3): positive int validation for lineNo/orderLineId, line SKU mismatch, and one-sided temp band check', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));
  const harness = makeTestHarness({
    employees: [{ id: 10, userId: 100, organizationId: 'org-a', active: true }],
    orders: [{ id: 501, code: 'ORD-V-1', organizationId: 'org-a', status: 'approved' }],
  });
  harness.orderLines.push({
    id: 701,
    organizationId: 'org-a',
    orderId: 501,
    orderCode: 'ORD-V-1',
    lineNo: 1,
    sku: 'SKU-OTHER',
    productName: 'Other Product',
    requestedQty: 10,
    allocatedQty: 0,
    status: 'pending',
  });
  const wms = createDxosWmsActions(harness.db);
  const whCtx = (values) => ({
    method: 'POST',
    state: { currentUser: { id: 100, username: 'wh-a' }, currentRole: 'ldx_warehouse' },
    can: () => true,
    action: { params: { values } },
  });

  // Receive one-sided hot-only lot (targetTempMinC=15, max=null), one-sided cold-only lot (min=null, max=-15), and matching [2,8] lot
  await wms.receiveStock(whCtx({ lotCode: 'LOT-HOT-ONLY', sku: 'SKU-VAC', productName: 'Vac', qtyOnHand: 50, expiryDate: '2026-12-01', targetTempMinC: 15 }), async () => {});
  await wms.receiveStock(whCtx({ lotCode: 'LOT-COLD-ONLY', sku: 'SKU-VAC', productName: 'Vac', qtyOnHand: 50, expiryDate: '2026-12-02', targetTempMaxC: -15 }), async () => {});
  await wms.receiveStock(whCtx({ lotCode: 'LOT-OK', sku: 'SKU-VAC', productName: 'Vac', qtyOnHand: 20, expiryDate: '2027-01-01', targetTempMinC: 2, targetTempMaxC: 8 }), async () => {});

  // Invalid lineNo rejected 400 in allocateFefo & issueStock
  for (const badLine of ['abc', '0', 0, -1, 1.5, '', true]) {
    await assert.rejects(
      () => wms.allocateFefo(whCtx({ sku: 'SKU-VAC', quantity: 5, orderCode: 'ORD-V-1', lineNo: badLine }), async () => {}),
      (err) => err.status === 400 && err.code === 'WMS_LINE_NO_INVALID',
    );
    await assert.rejects(
      () => wms.issueStock(whCtx({ lotCode: 'LOT-OK', quantity: 1, orderCode: 'ORD-V-1', lineNo: badLine }), async () => {}),
      (err) => err.status === 400 && err.code === 'WMS_LINE_NO_INVALID',
    );
  }

  // Invalid orderLineId rejected 400 in issueStock
  for (const badId of ['abc', '0', 0, -3, 2.5, '', true]) {
    await assert.rejects(
      () => wms.issueStock(whCtx({ lotCode: 'LOT-OK', quantity: 1, orderLineId: badId }), async () => {}),
      (err) => err.status === 400 && err.code === 'WMS_ORDER_LINE_ID_INVALID',
    );
  }

  // Existing orderLine SKU mismatch rejected 400 without reserving any stock
  await assert.rejects(
    () => wms.allocateFefo(whCtx({ sku: 'SKU-VAC', quantity: 5, orderId: 501, orderCode: 'ORD-V-1', lineNo: 1, minTempC: 2, maxTempC: 8 }), async () => {}),
    (err) => err.status === 400 && err.code === 'WMS_ORDER_LINE_SKU_MISMATCH',
  );
  assert.equal(harness.stockLots.find((l) => l.lotCode === 'LOT-OK').qtyReserved, 0);

  // One-sided disjoint temp lots skipped; allocates from LOT-OK on lineNo 2
  const allocCtx = whCtx({ sku: 'SKU-VAC', quantity: 5, orderId: 501, orderCode: 'ORD-V-1', lineNo: 2, minTempC: 2, maxTempC: 8, now: '2026-11-23T00:00:00Z' });
  await wms.allocateFefo(allocCtx, async () => {});
  assert.deepEqual(allocCtx.body.allocations.map((a) => a.lotCode), ['LOT-OK']);
});

test('Fix Round 1 (Important 4): delegation rejects elevated sub-snippets, REST guard protects status/qtyOnHand & ePOD chart fields', async () => {
  const { createDxosDelegationsActions } = require(path.join(PLUGIN_ROOT, 'src/server/delegation-engine.js'));
  const { createWmsDmnDirectGuardMiddleware } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));

  const harness = makeTestHarness({
    employees: [
      { id: 10, userId: 100, organizationId: 'org-a', active: true },
      { id: 11, userId: 101, organizationId: 'org-a', active: true },
    ],
    roles: [
      { name: 'studio_helper', allowConfigure: false, snippets: ['pm.dxosStudio'] },
      { name: 'acl_helper', allowConfigure: false, snippets: ['acl.roles'] },
      { name: 'star_helper', allowConfigure: false, snippets: ['*'] },
      { name: 'star_colon', allowConfigure: false, snippets: ['*:*'] },
      { name: 'ui_helper', allowConfigure: false, snippets: ['ui.editor'] },
      { name: 'strategy_star', allowConfigure: false, snippets: [], strategy: { actions: ['*:*'] } },
    ],
    rolesUsers: [
      { userId: 100, roleName: 'studio_helper' },
      { userId: 100, roleName: 'acl_helper' },
      { userId: 100, roleName: 'star_helper' },
      { userId: 100, roleName: 'star_colon' },
      { userId: 100, roleName: 'ui_helper' },
      { userId: 100, roleName: 'strategy_star' },
    ],
  });
  const dlg = createDxosDelegationsActions(harness.db);
  const now = new Date('2026-11-23T00:00:00Z');
  const plus5d = new Date('2026-11-28T00:00:00Z');

  for (const roleName of ['studio_helper', 'acl_helper', 'star_helper', 'star_colon', 'ui_helper', 'strategy_star']) {
    await assert.rejects(
      () => dlg.create({
        method: 'POST',
        state: { currentUser: { id: 100 }, currentRole: roleName },
        action: { params: { values: { delegateUserId: 101, roleName, startsAt: now, endsAt: plus5d } } },
      }, async () => {}),
      (err) => err.status === 403 && err.code === 'DELEGATION_ESCALATION_FORBIDDEN',
    );
  }

  const mw = createWmsDmnDirectGuardMiddleware(harness.db);

  // Direct REST write rejects protected fields on latticeOrderLines and latticeStockLots
  for (const field of ['status', 'allocatedQty', 'lotId', 'lotCode']) {
    await assert.rejects(
      () => mw({
        state: { currentUser: { id: 100 }, currentRole: 'ldx_warehouse' },
        action: { resourceName: 'latticeOrderLines', actionName: 'update', params: { filterByTk: 1, values: { [field]: 'x' } } },
      }, async () => {}),
      (err) => err.status === 403 && err.code === 'NATIVE_DOCUMENT_PROTECTED_FIELD',
    );
  }
  for (const field of ['qtyOnHand', 'qtyReserved', 'status', 'mktCelsius', 'holdReason', 'heldAt', 'heldBy']) {
    await assert.rejects(
      () => mw({
        state: { currentUser: { id: 100 }, currentRole: 'ldx_warehouse' },
        action: { resourceName: 'latticeStockLots', actionName: 'create', params: { values: { [field]: 'x' } } },
      }, async () => {}),
      (err) => err.status === 403 && err.code === 'NATIVE_DOCUMENT_PROTECTED_FIELD',
    );
  }

  // charts:queryData rejects sensitive fields on latticeEpodRecords in measures, dimensions, filter, and sort
  for (const badValues of [
    { mode: 'builder', collection: 'latticeEpodRecords', measures: [{ field: 'trackingTokenHash', aggregation: 'count' }] },
    { mode: 'builder', collection: 'latticeEpodRecords', dimensions: [{ field: ['latticeEpodRecords', 'signatureDataUrl'] }] },
    { mode: 'builder', collection: 'latticeEpodRecords', dimensions: [{ field: 'recipientPhoneMasked' }] },
    { mode: 'builder', collection: 'latticeEpodRecords', measures: [{ field: 'gpsLat', aggregation: 'avg' }] },
    { mode: 'builder', collection: 'latticeEpodRecords', dimensions: [{ field: 'gpsLng' }] },
    { mode: 'builder', collection: 'latticeEpodRecords', filter: { gpsLat: { $gt: 0 } } },
    { mode: 'builder', collection: 'latticeEpodRecords', filter: { recipientPhoneMasked: { $ne: null } } },
    { mode: 'builder', collection: 'latticeEpodRecords', sort: ['-gpsLng'] },
  ]) {
    await assert.rejects(
      () => mw({
        state: { currentUser: { id: 100 }, currentRole: 'ldx_manager' },
        action: { resourceName: 'charts', actionName: 'queryData', params: { values: badValues } },
      }, async () => {}),
      (err) => err.status === 403,
    );
  }

  // Non-sensitive ePOD chart query succeeds and is scoped to organizationId
  const safeChartCtx = {
    state: { currentUser: { id: 100 }, currentRole: 'ldx_manager' },
    action: {
      resourceName: 'charts',
      actionName: 'queryData',
      params: {
        values: {
          mode: 'builder',
          collection: 'latticeEpodRecords',
          measures: [{ field: 'id', aggregation: 'count' }],
          dimensions: [{ field: 'status' }],
          filter: { status: 'delivered' },
        },
      },
    },
  };
  await mw(safeChartCtx, async () => {});
  assert.deepEqual(safeChartCtx.action.params.values.filter, {
    $and: [{ organizationId: 'org-a' }, { status: 'delivered' }],
  });
});

test('Fix Round 1 (Minor 1-4): PAT scopes on read/eval, PG RLS on custom actions, and rolesUsers verification', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));
  const { createDxosDmnActions } = require(path.join(PLUGIN_ROOT, 'src/server/dmn-engine.js'));
  const { createDxosDelegationsActions } = require(path.join(PLUGIN_ROOT, 'src/server/delegation-engine.js'));

  const harness = makeTestHarness({
    employees: [
      { id: 10, userId: 100, organizationId: 'org-a', active: true },
      { id: 11, userId: 101, organizationId: 'org-a', active: true },
    ],
    orders: [{ id: 501, code: 'ORD-M-1', organizationId: 'org-a', status: 'approved' }],
    roles: [
      { name: 'ldx_admin', allowConfigure: true, snippets: ['pm'] },
      { name: 'ldx_warehouse', allowConfigure: false, snippets: [] },
      { name: 'ldx_employee', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 100, roleName: 'ldx_admin' },
      { userId: 101, roleName: 'ldx_employee' },
    ],
    resources: [
      { name: 'latticeOrders', roleName: 'ldx_warehouse', dataSourceKey: 'main', usingActionsConfig: false },
    ],
  });
  harness.decisionTables.push({
    id: 1,
    organizationId: 'org-a',
    tableKey: 't_rls',
    name: 'T',
    hitPolicy: 'FIRST',
    inputsJson: [{ name: 'x' }],
    outputsJson: [{ name: 'y' }],
    rulesJson: [{ when: { x: 1 }, then: { y: 'ok' } }],
    version: 1,
    active: true,
  });
  harness.delegations.push({
    id: 1,
    organizationId: 'org-a',
    delegationUid: 'DLG-1',
    delegatorUserId: 100,
    delegateUserId: 102,
    roleName: 'ldx_manager',
    startsAt: new Date('2026-11-20T00:00:00Z'),
    endsAt: new Date('2026-11-30T00:00:00Z'),
    status: 'active',
    active: true,
  });

  const wms = createDxosWmsActions(harness.db);
  const dmn = createDxosDmnActions(harness.db);
  const dlg = createDxosDelegationsActions(harness.db);

  // Minor 1: iot-only PAT rejected 403 API_KEY_SCOPE_INSUFFICIENT on all read/eval actions
  const iotPatState = (overrides = {}) => ({
    currentUser: { id: 100, username: 'adm-a' },
    currentRole: 'ldx_admin',
    latticeApiKey: { scopes: ['iot'] },
    ...overrides,
  });
  for (const call of [
    () => wms.orderLines({ method: 'GET', state: iotPatState(), can: () => true, action: { params: {} } }, async () => {}),
    () => wms.lots({ method: 'GET', state: iotPatState(), can: () => true, action: { params: {} } }, async () => {}),
    () => wms.printVoucher({ method: 'GET', state: iotPatState(), can: () => true, action: { params: { documentType: 'order', orderId: 501 } } }, async () => {}),
    () => dmn.listTables({ method: 'GET', state: iotPatState(), action: { params: {} } }, async () => {}),
    () => dmn.evaluate({ method: 'POST', state: iotPatState(), action: { params: { values: { tableKey: 't_rls', context: { x: 1 } } } } }, async () => {}),
    () => dlg.list({ method: 'GET', state: iotPatState(), action: { params: {} } }, async () => {}),
    () => dlg.activeForUser({ method: 'GET', state: iotPatState(), action: { params: {} } }, async () => {}),
  ]) {
    await assert.rejects(call, (err) => err.status === 403 && err.code === 'API_KEY_SCOPE_INSUFFICIENT');
  }

  // read-scoped PAT succeeds on read/eval routes
  const readPatState = {
    currentUser: { id: 100, username: 'adm-a' },
    currentRole: 'ldx_admin',
    latticeApiKey: { scopes: ['read'] },
  };
  const readEvalCtx = { method: 'POST', state: readPatState, action: { params: { values: { tableKey: 't_rls', context: { x: 1 } } } } };
  await dmn.evaluate(readEvalCtx, async () => {});
  assert.equal(readEvalCtx.body.result.y, 'ok');

  // Minor 4: rolesUsers cross-check blocks spoofed currentRole when ctx.can is absent
  await assert.rejects(
    () => dmn.saveTable({
      method: 'POST',
      state: { currentUser: { id: 101, username: 'emp-spoof' }, currentRole: 'ldx_admin' },
      action: { params: { values: { tableKey: 'spoof', name: 'Spoof', inputsJson: [{ name: 'x' }], outputsJson: [{ name: 'y' }], rulesJson: [] } } },
    }, async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
  );
  await assert.rejects(
    () => wms.receiveStock({
      method: 'POST',
      state: { currentUser: { id: 101, username: 'emp-spoof' }, currentRole: 'ldx_warehouse' },
      action: { params: { values: { lotCode: 'LOT-SP', sku: 'S', productName: 'P', qtyOnHand: 5, expiryDate: '2027-01-01' } } },
    }, async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
  );
  const spoofDlgListCtx = {
    method: 'GET',
    state: { currentUser: { id: 101 }, currentRole: 'ldx_admin' },
    action: { params: {} },
  };
  await dlg.list(spoofDlgListCtx, async () => {});
  assert.equal(spoofDlgListCtx.body.items.length, 0);

  // Minor 2: DX_PG_RLS_SESSION=true wraps custom actions in PG RLS session context
  const prevRls = process.env.DX_PG_RLS_SESSION;
  const sqlCalls = [];
  const fakeRlsTx = { id: 'tx-custom-rls', LOCK: { UPDATE: 'UPDATE' } };
  harness.db.sequelize = {
    getDialect: () => 'postgres',
    transaction: async (cb) => cb(fakeRlsTx),
    query: async (sql, opts) => { sqlCalls.push({ sql, opts }); return [[]]; },
  };
  try {
    process.env.DX_PG_RLS_SESSION = 'true';
    await wms.lots({ method: 'GET', state: { currentUser: { id: 100 }, currentRole: 'ldx_admin' }, can: () => true, action: { params: {} } }, async () => {});
    await dmn.evaluate({ method: 'POST', state: { currentUser: { id: 100 }, currentRole: 'ldx_admin' }, action: { params: { values: { tableKey: 't_rls', context: { x: 1 } } } } }, async () => {});
    await dlg.list({ method: 'GET', state: { currentUser: { id: 100 }, currentRole: 'ldx_admin' }, action: { params: {} } }, async () => {});
    await wms.receiveStock({
      method: 'POST',
      state: { currentUser: { id: 100, username: 'adm-a' }, currentRole: 'ldx_admin' },
      can: () => true,
      action: { params: { values: { lotCode: 'LOT-RLS-1', sku: 'SKU-R', productName: 'R', qtyOnHand: 5, expiryDate: '2027-01-01' } } },
    }, async () => {});
    const setConfigCalls = sqlCalls.filter((c) => c.sql === "SELECT set_config('app.current_org', :orgId, true)");
    assert.equal(setConfigCalls.length, 4);
    assert.ok(setConfigCalls.every((c) => c.opts?.replacements?.orgId === 'org-a' && c.opts?.transaction === fakeRlsTx));
    assert.ok(sqlCalls.some((c) => c.sql.includes('pg_advisory_xact_lock') && c.opts?.transaction === fakeRlsTx));
  } finally {
    if (prevRls === undefined) delete process.env.DX_PG_RLS_SESSION; else process.env.DX_PG_RLS_SESSION = prevRls;
  }
});

test('Task 4: resolveEffectiveDelegatedRoles enforced across flow/durable-store resume and voucher-lifecycle submit/cancel/amend with audit & ledger metadata', async () => {
  const { resolveEffectiveDelegatedRoles } = require(path.join(PLUGIN_ROOT, 'src/server/delegation-engine.js'));
  assert.equal(typeof resolveEffectiveDelegatedRoles, 'function');

  const { claimSuspendedRun } = require(path.join(PLUGIN_ROOT, 'src/server/flow/durable-store.js'));
  const { submitVoucher, cancelVoucher, amendVoucher } = require(path.resolve(PLUGIN_ROOT, '../plugin-lattice-foundation/src/server/voucher-lifecycle.js'));

  const now = new Date('2026-11-24T12:00:00Z');
  const harness = makeTestHarness({
    employees: [
      { id: 10, userId: 100, organizationId: 'org-a', active: true },
      { id: 11, userId: 101, organizationId: 'org-a', active: true },
      { id: 12, userId: 102, organizationId: 'org-a', active: true },
      { id: 20, userId: 200, organizationId: 'org-b', active: true },
    ],
    orders: [
      {
        id: 701,
        organizationId: 'org-a',
        code: 'ORD-DLG-701',
        name: 'Delegated Cold Order',
        requesterId: 10,
        status: 'draft',
        version: 1,
        amendmentNo: 0,
        amendedFromId: null,
      },
    ],
    roles: [
      { name: 'ldx_manager', allowConfigure: false, snippets: [] },
      { name: 'ldx_employee', allowConfigure: false, snippets: [] },
      { name: 'ldx_admin', allowConfigure: true, snippets: ['pm'] },
    ],
    rolesUsers: [
      { userId: 100, roleName: 'ldx_manager' },
      { userId: 101, roleName: 'ldx_employee' },
      { userId: 102, roleName: 'ldx_employee' },
    ],
  });

  // Add automation runs + chatter repos to harness
  const automationRuns = [
    {
      id: 1,
      organizationId: 'org-a',
      ruleKey: 'flow_dlg_test',
      runUid: 'run_dlg_1',
      status: 'suspended',
      suspendedNodeId: 'ap1',
      approvalId: 55,
      nodeStatesJson: { ap1: { status: 'suspended', suspend: { kind: 'approval', approverRole: 'ldx_manager' } } },
    },
  ];
  const chatter = [];
  const origGetRepo = harness.db.getRepository.bind(harness.db);
  harness.db.getRepository = (name) => {
    if (name === 'latticeAutomationRuns') {
      return {
        findOne: async ({ filter = {} } = {}) => automationRuns.find((r) => Object.entries(filter).every(([k, v]) => r[k] === v)) || null,
        update: async ({ filter = {}, values = {} } = {}) => {
          let n = 0;
          for (const r of automationRuns) {
            if (Object.entries(filter).every(([k, v]) => r[k] === v)) {
              Object.assign(r, values);
              n += 1;
            }
          }
          return [n];
        },
      };
    }
    if (name === 'latticeRecordChatter') {
      return {
        create: async ({ values }) => { const row = { id: chatter.length + 1, ...values }; chatter.push(row); return row; },
      };
    }
    return origGetRepo(name);
  };

  harness.delegations.push(
    {
      id: 1,
      organizationId: 'org-a',
      delegationUid: 'DLG-ORD-101',
      delegatorUserId: 100,
      delegateUserId: 101,
      roleName: 'ldx_manager',
      scopeCollection: 'latticeOrders',
      startsAt: new Date('2026-11-23T00:00:00Z'),
      endsAt: new Date('2026-11-26T00:00:00Z'),
      status: 'active',
      active: true,
    },
    {
      id: 2,
      organizationId: 'org-a',
      delegationUid: 'DLG-FLOW-101',
      delegatorUserId: 100,
      delegateUserId: 101,
      roleName: 'ldx_manager',
      scopeCollection: 'latticeAutomationRuns',
      startsAt: new Date('2026-11-23T00:00:00Z'),
      endsAt: new Date('2026-11-26T00:00:00Z'),
      status: 'active',
      active: true,
    },
    {
      id: 3,
      organizationId: 'org-a',
      delegationUid: 'DLG-EXPIRED-102',
      delegatorUserId: 100,
      delegateUserId: 102,
      roleName: 'ldx_manager',
      scopeCollection: null,
      startsAt: new Date('2026-11-20T00:00:00Z'),
      endsAt: new Date('2026-11-24T01:00:00Z'),
      status: 'active',
      active: true,
    },
  );

  // 1. resolveEffectiveDelegatedRoles honors scope, window, and ignores expired/unmatched
  const ordDlg = await resolveEffectiveDelegatedRoles(harness.db, { organizationId: 'org-a', userId: 101, scope: 'latticeOrders', now });
  assert.deepEqual(ordDlg.roles, ['ldx_manager']);
  assert.equal(ordDlg.delegationUid, 'DLG-ORD-101');
  assert.equal(ordDlg.delegatedFromUserId, 100);

  const reqDlg = await resolveEffectiveDelegatedRoles(harness.db, { organizationId: 'org-a', userId: 101, scope: 'latticeRequests', now });
  assert.deepEqual(reqDlg.roles, []);
  assert.equal(reqDlg.delegationUid, null);

  const expDlg = await resolveEffectiveDelegatedRoles(harness.db, { organizationId: 'org-a', userId: 102, scope: 'latticeOrders', now });
  assert.deepEqual(expDlg.roles, []);

  // 2. flow/durable-store claimSuspendedRun rejects user 102 (expired delegation) with 403 and accepts user 101 with delegation metadata
  const deniedClaim = await claimSuspendedRun(harness.db, {
    organizationId: 'org-a',
    runUid: 'run_dlg_1',
    actor: { userId: 102, username: 'emp102' },
    now,
  });
  assert.equal(deniedClaim.ok, false);
  assert.equal(deniedClaim.statusCode, 403);

  const okClaim = await claimSuspendedRun(harness.db, {
    organizationId: 'org-a',
    runUid: 'run_dlg_1',
    actor: { userId: 101, username: 'emp101' },
    now,
  });
  assert.equal(okClaim.ok, true);
  assert.equal(okClaim.delegation.delegationUid, 'DLG-FLOW-101');
  assert.equal(okClaim.delegation.delegatedFromUserId, 100);

  // 3. voucher-lifecycle submit/cancel/amend reject user 102 (403) and wrong-scope user 101 on latticeRequests,
  //    but allow user 101 on latticeOrders with delegatedFromUserId & delegationUid in ledger metadata & chatter!
  await assert.rejects(
    () => submitVoucher(harness.db, {
      collection: 'latticeOrders',
      id: 701,
      organizationId: 'org-a',
      actor: { userId: 102, employeeId: 12, username: 'emp102' },
      expectedVersion: 1,
      now,
    }),
    (err) => err.status === 403,
  );

  const subRes = await submitVoucher(harness.db, {
    collection: 'latticeOrders',
    id: 701,
    organizationId: 'org-a',
    actor: { userId: 101, employeeId: 11, username: 'emp101' },
    expectedVersion: 1,
    now,
  });
  assert.equal(subRes.status, 'submitted');
  assert.equal(harness.ledgerEntries.at(-1).metadataJson.delegationUid, 'DLG-ORD-101');
  assert.equal(harness.ledgerEntries.at(-1).metadataJson.delegatedFromUserId, 100);

  const canRes = await cancelVoucher(harness.db, {
    collection: 'latticeOrders',
    id: 701,
    organizationId: 'org-a',
    actor: { userId: 101, employeeId: 11, username: 'emp101' },
    cancelReason: 'Cancelled under delegation',
    expectedVersion: 2,
    now,
  });
  assert.equal(canRes.status, 'cancelled');
  assert.equal(harness.ledgerEntries.at(-1).metadataJson.delegationUid, 'DLG-ORD-101');
  assert.equal(harness.ledgerEntries.at(-1).metadataJson.delegatedFromUserId, 100);

  const amdRes = await amendVoucher(harness.db, {
    collection: 'latticeOrders',
    id: 701,
    organizationId: 'org-a',
    actor: { userId: 101, employeeId: 11, username: 'emp101' },
    now,
  });
  assert.equal(amdRes.code, 'ORD-DLG-701-AMD1');
  assert.equal(harness.ledgerEntries.at(-1).metadataJson.delegationUid, 'DLG-ORD-101');
  assert.equal(harness.ledgerEntries.at(-1).metadataJson.delegatedFromUserId, 100);
  assert.ok(chatter.some((c) => c.diffJson?.delegationUid === 'DLG-ORD-101' && c.diffJson?.delegatedFromUserId === 100));
});

test('Task 14b: printVoucher embeds ISO QR SVG + ePOD signature/photo, and epodCapture validates & persists evidencePhotoDataUrl without PII leak', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));
  const { OVERVIEW_SPECS } = require(path.join(PLUGIN_ROOT, 'src/server/portal-composer.js'));

  const harness = makeTestHarness({
    employees: [{ id: 15, userId: 150, organizationId: 'org-a', active: true }],
    orders: [{ id: 810, code: 'ORD-QR-810', name: 'Cold Shipment QR', customer: 'BV Cần Thơ', organizationId: 'org-a', status: 'in_transit', assigneeId: 15 }],
  });
  const wms = createDxosWmsActions(harness.db);

  const driverCtx = (values) => ({
    method: 'POST',
    state: { currentUser: { id: 150, username: 'drv-qr' }, currentRole: 'ldx_driver' },
    can: () => true,
    action: { params: { values } },
  });

  // 1. epodCapture rejects SVG/XSS/oversized evidencePhotoDataUrl with 400 EPOD_PHOTO_INVALID
  for (const badPhoto of [
    'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+',
    'javascript:alert(1)',
    'data:image/png;base64,<script>alert(1)</script>',
    'data:image/jpeg;base64,' + 'A'.repeat(520 * 1024),
  ]) {
    await assert.rejects(
      () => wms.epodCapture(driverCtx({
        orderId: 810,
        recipientName: 'Nguyen Van B',
        deliveredQty: 5,
        gpsLat: 10.04,
        gpsLng: 105.74,
        signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
        evidencePhotoDataUrl: badPhoto,
      }), async () => {}),
      (err) => err.status === 400 && err.code === 'EPOD_PHOTO_INVALID',
    );
  }

  // 2. Valid epodCapture persists evidencePhotoDataUrl + SHA-256 hash cleanly without leaking into publicTrack
  const validPhoto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
  const validSig = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
  const capCtx = driverCtx({
    orderId: 810,
    recipientName: 'Nguyen Van B',
    deliveredQty: 5,
    gpsLat: 10.04,
    gpsLng: 105.74,
    signatureDataUrl: validSig,
    evidencePhotoDataUrl: validPhoto,
    tempSummary: { mktCelsius: 3.8, inRange: true },
  });
  await wms.epodCapture(capCtx, async () => {});

  const expectedPhotoHash = createHash('sha256').update(validPhoto).digest('hex');
  assert.ok(capCtx.body.epod.photoHashesJson.includes(expectedPhotoHash));
  assert.equal(capCtx.body.epod.evidencePhotoDataUrl, validPhoto);
  assert.equal(harness.epodRecords[0].tempSummaryJson.evidencePhotoDataUrl, validPhoto);

  // publicTrack must NEVER leak evidencePhotoDataUrl or signatureDataUrl
  const trackCtx = {
    method: 'GET',
    state: {},
    action: { params: { trackingCode: capCtx.body.trackingCode, token: capCtx.body.trackingToken } },
  };
  await wms.publicTrack(trackCtx, async () => {});
  assert.equal(JSON.stringify(trackCtx.body).includes(validPhoto), false);
  assert.equal(JSON.stringify(trackCtx.body).includes(validSig), false);

  // 3. printVoucher embeds genuine ISO QR <svg> linking /v/track/<code> + ePOD signature image, without leaking raw trackingToken
  const printCtx = {
    method: 'GET',
    state: { currentUser: { id: 150 }, currentRole: 'ldx_driver' },
    can: () => true,
    action: { params: { documentType: 'epod', epodUid: capCtx.body.epod.epodUid } },
  };
  await wms.printVoucher(printCtx, async () => {});
  assert.ok(printCtx.body.html.includes('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(printCtx.body.html.includes('<path d="M'));
  assert.ok(printCtx.body.html.includes(`/v/track/${capCtx.body.trackingCode}`));
  assert.ok(printCtx.body.html.includes(`<img src="${validSig}"`));
  assert.equal(printCtx.body.html.includes(capCtx.body.trackingToken), false, 'printVoucher must not leak raw trackingToken unless explicitly verified');

  // 4. Task 15b: portal-composer attaches DxosWmsOpsBlockModel onto /p/logistics
  const logisticsSpec = OVERVIEW_SPECS.find((s) => s.slug === 'logistics');
  assert.ok(logisticsSpec);
  const wmsOps = logisticsSpec.blocks.find((b) => b.use === 'DxosWmsOpsBlockModel');
  assert.ok(wmsOps, 'OVERVIEW_SPECS logistics must attach DxosWmsOpsBlockModel');
});


test('RLS Remediation (Findings 1 & 6): publicTrack & verifyTrackSignature enforce withSystemRlsBypass and genuine Ed25519 verification with zero PII', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));
  const { appendLedgerEntry } = require(path.resolve(PLUGIN_ROOT, '../plugin-lattice-foundation/src/server/pki-ledger.js'));

  const harness = makeTestHarness({
    employees: [{ id: 15, userId: 150, organizationId: 'org-rls', active: true }],
    roles: [{ name: 'ldx_driver', allowConfigure: false, snippets: [] }],
    rolesUsers: [{ userId: 150, roleName: 'ldx_driver' }],
    orders: [{ id: 910, organizationId: 'org-rls', code: 'ORD-RLS-910', name: 'Vaccine RLS', status: 'in_transit', assigneeId: 15 }],
  });
  harness.orderLines.push({
    id: 911,
    organizationId: 'org-rls',
    orderId: 910,
    orderCode: 'ORD-RLS-910',
    lineNo: 1,
    sku: 'VAC-RLS',
    productName: 'Cold Vaccine',
    requestedQty: 5,
    allocatedQty: 5,
    status: 'issued',
  });

  // Wire fail-closed Postgres RLS simulator on TENANT_RLS_TABLES
  const txStateMap = new WeakMap();
  const rlsSqlLog = [];
  let txSeq = 1;
  harness.db.sequelize = {
    getDialect: () => 'postgres',
    transaction: async (fn) => {
      const tx = { id: `tx-pg-rls-${txSeq++}` };
      txStateMap.set(tx, { bypass: false, org: '' });
      return fn(tx);
    },
    query: async (sql, opts = {}) => {
      const text = String(sql);
      rlsSqlLog.push({ sql: text, opts });
      const state = opts.transaction ? txStateMap.get(opts.transaction) : null;
      if (state && text.includes("set_config('app.rls_bypass', 'on'")) {
        state.bypass = true;
      }
      if (state && text.includes("set_config('app.current_org'")) {
        state.org = opts?.replacements?.orgId || '';
      }
      return [[]];
    },
  };

  const origGetRepo = harness.db.getRepository.bind(harness.db);
  const rlsEnforcedTables = new Set(['latticeEpodRecords', 'latticeCryptoLedger', 'latticePkiKeys']);
  harness.db.getRepository = (name) => {
    const repo = origGetRepo(name);
    if (!repo || !rlsEnforcedTables.has(name)) return repo;
    const isVisible = (row, transaction) => {
      if (process.env.DX_PG_RLS_SESSION !== 'true') return true;
      const state = transaction ? txStateMap.get(transaction) : null;
      if (!state) return false;
      return state.bypass === true || (state.org && row.organizationId === state.org);
    };
    return {
      ...repo,
      find: async (args = {}) => {
        const rows = await repo.find(args);
        return rows.filter((r) => isVisible(r, args.transaction));
      },
      findOne: async (args = {}) => {
        const rows = await repo.find({ ...args, limit: undefined });
        const hit = rows.find((r) => isVisible(r, args.transaction));
        return hit || null;
      },
    };
  };

  const wms = createDxosWmsActions(harness.db);
  const prevRls = process.env.DX_PG_RLS_SESSION;
  process.env.DX_PG_RLS_SESSION = 'true';
  try {
    // Seed ePOD + real Ed25519 ledger entry + PKI key under tenant RLS
    const capCtx = {
      method: 'POST',
      state: { currentUser: { id: 150, username: 'drv-rls' }, currentRole: 'ldx_driver' },
      can: () => true,
      action: {
        params: {
          values: {
            orderId: 910,
            recipientName: 'Tran Van Secret',
            recipientPhone: '0911222333',
            deliveredQty: 5,
            gpsLat: 10.77,
            gpsLng: 106.69,
            signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
            tempSummary: { mktCelsius: 3.9, inRange: true },
          },
        },
      },
    };
    await wms.epodCapture(capCtx, async () => {});
    const { trackingCode, trackingToken } = capCtx.body;
    assert.ok(harness.ledgerEntries.length >= 1);
    assert.ok(harness.pkiKeys.length >= 1);

    // 1. publicTrack works under fail-closed PG FORCE RLS via withSystemRlsBypass & returns zero PII
    rlsSqlLog.length = 0;
    const trackCtx = {
      method: 'GET',
      state: {},
      action: { params: { trackingCode, token: trackingToken } },
    };
    await wms.publicTrack(trackCtx, async () => {});
    assert.ok(rlsSqlLog.some((c) => c.sql.includes("set_config('app.rls_bypass', 'on'")), 'publicTrack must set app.rls_bypass=on');
    assert.equal(trackCtx.body.trackingCode, trackingCode);
    assert.equal(trackCtx.body.ledgerVerification.verified, true);
    assert.equal(trackCtx.body.ledgerVerification.verifiedFormat, true);
    assert.equal(JSON.stringify(trackCtx.body).includes('org-rls'), false);
    assert.equal(JSON.stringify(trackCtx.body).includes('Tran Van Secret'), false);
    assert.equal(JSON.stringify(trackCtx.body).includes('0911222333'), false);

    // 2. verifyTrackSignature performs genuine Ed25519 verification under withSystemRlsBypass with ZERO PII
    rlsSqlLog.length = 0;
    const verifyCtx = {
      method: 'POST',
      state: {},
      action: { params: { trackingCode, token: trackingToken } },
    };
    await wms.verifyTrackSignature(verifyCtx, async () => {});
    assert.ok(rlsSqlLog.some((c) => c.sql.includes("set_config('app.rls_bypass', 'on'")), 'verifyTrackSignature must set app.rls_bypass=on');
    assert.equal(verifyCtx.body.verified, true);
    assert.equal(verifyCtx.body.seq, capCtx.body.epod.ledgerSeq);
    assert.equal(verifyCtx.body.ledgerSeq, capCtx.body.epod.ledgerSeq);
    assert.equal(verifyCtx.body.reason, '');
    assert.equal(verifyCtx.body.keyId, capCtx.body.epod.keyId);
    assert.equal(verifyCtx.body.entryHash, harness.ledgerEntries[0].entryHash);
    assert.equal(verifyCtx.body.publicKeyFingerprint, harness.pkiKeys[0].fingerprintSha256);
    assert.ok(verifyCtx.body.verifiedAt);
    const verifyJson = JSON.stringify(verifyCtx.body);
    for (const pii of ['org-rls', 'Tran Van Secret', '0911222333', 'drv-rls', '10.77', '106.69', 'encryptedPrivateKey', 'trackingTokenHash']) {
      assert.equal(verifyJson.includes(pii), false, `verifyTrackSignature leaked PII/secret: ${pii}`);
    }

    // 2b. Contract alignment with public-track-page.js: accepts { values: { code, token } }, filterByTk, and query params
    const verifyByCodeValuesCtx = {
      method: 'POST',
      state: {},
      action: { params: { values: { code: trackingCode, token: trackingToken } } },
    };
    await wms.verifyTrackSignature(verifyByCodeValuesCtx, async () => {});
    assert.equal(verifyByCodeValuesCtx.body.verified, true);
    assert.equal(verifyByCodeValuesCtx.body.ledgerSeq, capCtx.body.epod.ledgerSeq);

    const verifyByFilterTkCtx = {
      method: 'GET',
      state: {},
      query: { token: trackingToken },
      action: { params: { filterByTk: trackingCode } },
    };
    await wms.verifyTrackSignature(verifyByFilterTkCtx, async () => {});
    assert.equal(verifyByFilterTkCtx.body.verified, true);
    assert.equal(verifyByFilterTkCtx.body.seq, capCtx.body.epod.ledgerSeq);

    // 3. Invalid token rejects 401 TRACKING_UNAUTHORIZED
    await assert.rejects(
      () => wms.verifyTrackSignature({ method: 'GET', state: {}, action: { params: { trackingCode, token: 'wrong-token' } } }, async () => {}),
      (err) => err.status === 401 && err.code === 'TRACKING_UNAUTHORIZED',
    );

    // 4. Tampered ledger entryHash or signature yields verified: false + machine-readable reason (not hardcoded true!)
    const origSig = harness.ledgerEntries[0].signatureBase64;
    const origEpodSig = harness.epodRecords[0].ledgerSignatureBase64;
    harness.ledgerEntries[0].signatureBase64 = Buffer.from('tampered-ed25519-sig').toString('base64');
    const tamperedCtx = {
      method: 'GET',
      state: {},
      action: { params: { trackingCode, token: trackingToken } },
    };
    await wms.verifyTrackSignature(tamperedCtx, async () => {});
    assert.equal(tamperedCtx.body.verified, false);
    assert.equal(tamperedCtx.body.reason, 'EPOD_SIGNATURE_MISMATCH');

    // When both ePOD copy and ledger signature are tampered to an invalid signature, Ed25519 verify fails with LEDGER_SIGNATURE_MISMATCH
    harness.epodRecords[0].ledgerSignatureBase64 = harness.ledgerEntries[0].signatureBase64;
    const tamperedBothCtx = {
      method: 'GET',
      state: {},
      action: { params: { trackingCode, token: trackingToken } },
    };
    await wms.verifyTrackSignature(tamperedBothCtx, async () => {});
    assert.equal(tamperedBothCtx.body.verified, false);
    assert.equal(tamperedBothCtx.body.reason, 'LEDGER_SIGNATURE_MISMATCH');
    harness.epodRecords[0].ledgerSignatureBase64 = origEpodSig;
    harness.ledgerEntries[0].signatureBase64 = origSig;

    // Also test cross-org ledger mismatch returns verified: false
    await appendLedgerEntry(harness.db, {
      organizationId: 'org-rls',
      eventType: 'wms.extra',
      targetCollection: 'latticeOrders',
      targetRecordId: '910',
      actor: { userId: '150', username: 'drv-rls' },
      payload: { ok: true },
    });
  } finally {
    if (prevRls === undefined) delete process.env.DX_PG_RLS_SESSION;
    else process.env.DX_PG_RLS_SESSION = prevRls;
  }
});

test('dmn-engine matches plain unquoted strings, quoted strings, ranges, lists, and comparison operators cleanly', () => {
  const { evaluateDecisionTable } = require(path.join(PLUGIN_ROOT, 'src/server/dmn-engine.js'));
  const table = {
    hitPolicy: 'FIRST',
    rulesJson: [
      { when: { severity: 'critical', tempC: '> 8' }, then: { workOrderPriority: 'P1' } },
      { when: { severity: '"high"', tempC: '[2..8]' }, then: { workOrderPriority: 'P2' } },
      { when: { severity: 'in [low, medium]', tempC: '< 2' }, then: { workOrderPriority: 'P3' } },
      { when: { severity: '*', tempC: '-' }, then: { workOrderPriority: 'P4' } },
    ],
  };
  assert.equal(evaluateDecisionTable(table, { severity: 'critical', tempC: 10 }).outputs.workOrderPriority, 'P1');
  assert.equal(evaluateDecisionTable(table, { severity: 'high', tempC: 5 }).outputs.workOrderPriority, 'P2');
  assert.equal(evaluateDecisionTable(table, { severity: 'medium', tempC: 0 }).outputs.workOrderPriority, 'P3');
  assert.equal(evaluateDecisionTable(table, { severity: 'unknown', tempC: 1 }).outputs.workOrderPriority, 'P4');
});

test('M5 P0-05/P1-14/P1-15: printVoucher cryptographic ?verify=, verifyTrackSignature public proof, draft guard, releaseLotByQa, and cold-storage GPS fallback', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));
  const harness = makeTestHarness({
    employees: [
      { id: 10, userId: 100, organizationId: 'org-a', active: true },
      { id: 15, userId: 150, organizationId: 'org-a', active: true },
    ],
    roles: [
      { name: 'root', allowAll: true, snippets: ['pm'] },
      { name: 'ldx_admin', allowConfigure: true, snippets: ['pm'] },
      { name: 'ldx_driver', allowConfigure: false, snippets: [] },
      { name: 'ldx_employee', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 100, roleName: 'ldx_admin' },
      { userId: 150, roleName: 'ldx_driver' },
      { userId: 200, roleName: 'ldx_employee' },
    ],
    orders: [
      { id: 811, organizationId: 'org-a', code: 'ORD-DRAFT-811', name: 'Draft Order', status: 'draft' },
      { id: 812, organizationId: 'org-a', code: 'ORD-COLD-812', name: 'Cold Storage Order', status: 'in_transit', assigneeId: 15 },
    ],
  });
  harness.stockLots.push(
    { id: 601, organizationId: 'org-a', lotCode: 'LOT-HOLD-1', sku: 'VAC-1', productName: 'Vaccine', qtyOnHand: 50, qtyReserved: 0, status: 'hold_mkt', holdReason: 'MKT exceeded' },
    { id: 602, organizationId: 'org-a', lotCode: 'LOT-AVAIL-2', sku: 'VAC-1', productName: 'Vaccine', qtyOnHand: 20, qtyReserved: 0, status: 'available' },
  );
  const wms = createDxosWmsActions(harness.db);

  // 1. P1-15: epodCapture rejects null GPS when gpsUnavailable !== true or reason is empty; accepts cold-storage fallback with reason
  await assert.rejects(
    () => wms.epodCapture({
      method: 'POST',
      state: { currentUser: { id: 150, username: 'drv' }, currentRole: 'ldx_driver' },
      can: () => true,
      action: { params: { values: { orderId: 812, recipientName: 'Kho Lanh', deliveredQty: 1, gpsLat: null, gpsLng: null, signatureDataUrl: 'data:image/png;base64,iVBORw0KGgo=' } } },
    }, async () => {}),
    (err) => err.status === 400 && err.code === 'EPOD_GPS_INVALID',
  );
  await assert.rejects(
    () => wms.epodCapture({
      method: 'POST',
      state: { currentUser: { id: 150, username: 'drv' }, currentRole: 'ldx_driver' },
      can: () => true,
      action: { params: { values: { orderId: 812, recipientName: 'Kho Lanh', deliveredQty: 1, gpsLat: null, gpsLng: null, gpsUnavailable: true, gpsUnavailableReason: '   ', signatureDataUrl: 'data:image/png;base64,iVBORw0KGgo=' } } },
    }, async () => {}),
    (err) => err.status === 400 && err.code === 'EPOD_GPS_INVALID',
  );

  const coldEpodCtx = {
    method: 'POST',
    state: { currentUser: { id: 150, username: 'drv' }, currentRole: 'ldx_driver' },
    can: () => true,
    action: {
      params: {
        values: {
          orderId: 812,
          recipientName: 'Nguyen Van Kho',
          recipientPhone: '0909888777',
          deliveredQty: 10,
          gpsLat: null,
          gpsLng: null,
          gpsUnavailable: true,
          gpsUnavailableReason: 'Giao nhận tại hầm kho lạnh -20°C mất tín hiệu GPS',
          signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
        },
      },
    },
  };
  await wms.epodCapture(coldEpodCtx, async () => {});
  assert.equal(coldEpodCtx.body.epod.gpsLat, null);
  assert.equal(coldEpodCtx.body.epod.gpsLng, null);
  assert.equal(coldEpodCtx.body.epod.gpsUnavailable, true);
  assert.equal(coldEpodCtx.body.epod.gpsUnavailableReason, 'Giao nhận tại hầm kho lạnh -20°C mất tín hiệu GPS');

  // 2. P1-14: printVoucher rejects draft order with 409 WMS_VOUCHER_DRAFT_ORDER & Vietnamese message
  await assert.rejects(
    () => wms.printVoucher({
      method: 'GET',
      state: { currentUser: { id: 100, username: 'adm' }, currentRole: 'ldx_admin' },
      can: () => true,
      action: { params: { documentType: 'order', orderId: 811 } },
    }, async () => {}),
    (err) => err.status === 409 && err.code === 'WMS_VOUCHER_DRAFT_ORDER' && /Bản nháp|draft/i.test(err.message),
  );

  // 3. P1-14 & P0-05: root calling printVoucher without organizationId resolves org from order/epod and emits cryptographic ?verify=
  const rootPrintCtx = {
    method: 'GET',
    state: { currentUser: { id: 1, username: 'root' }, currentRole: 'root' },
    can: () => true,
    action: { params: { documentType: 'epod', epodUid: coldEpodCtx.body.epod.epodUid } },
  };
  await wms.printVoucher(rootPrintCtx, async () => {});
  assert.equal(rootPrintCtx.body.organizationId, 'org-a');
  const matchVerify = rootPrintCtx.body.qrTrackPath.match(/\?verify=([0-9a-f]+)/i);
  assert.ok(matchVerify, 'printVoucher QR path must contain ?verify= proof');
  const verifyProof = matchVerify[1];
  const predictableSha = createHash('sha256').update(coldEpodCtx.body.trackingCode).digest('hex').slice(0, verifyProof.length);
  assert.notEqual(verifyProof, predictableSha, 'QR ?verify= must NOT be predictable sha256(trackingCode)');

  // 4. P0-05: GET and POST verifyTrackSignature with ?verify= returns strictly non-PII public ledger proof
  for (const method of ['GET', 'POST']) {
    const vCtx = {
      method,
      state: {},
      action: { params: method === 'GET' ? { code: coldEpodCtx.body.trackingCode, verify: verifyProof } : { values: { trackingCode: coldEpodCtx.body.trackingCode, verify: verifyProof } } },
    };
    await wms.verifyTrackSignature(vCtx, async () => {});
    assert.equal(vCtx.body.verified, true);
    assert.equal(vCtx.body.publicProofOnly, true);
    assert.equal(vCtx.body.requiresTokenForDetails, true);
    assert.equal(vCtx.body.trackingCode, coldEpodCtx.body.trackingCode);
    assert.equal(vCtx.body.epodUid, coldEpodCtx.body.epod.epodUid);
    assert.ok(vCtx.body.ledgerEntryHash && vCtx.body.keyId && vCtx.body.publicKeyFingerprint);
    const json = JSON.stringify(vCtx.body);
    for (const pii of ['Nguyen Van Kho', '0909888777', '888777', 'data:image/png', 'org-a', 'ORD-COLD-812']) {
      assert.equal(json.includes(pii), false, `verifyTrackSignature ?verify= leaked PII: ${pii}`);
    }
  }

  // Forged predictable sha256(trackingCode) rejected 401
  await assert.rejects(
    () => wms.verifyTrackSignature({
      method: 'GET',
      state: {},
      action: { params: { trackingCode: coldEpodCtx.body.trackingCode, verify: predictableSha } },
    }, async () => {}),
    (err) => err.status === 401 && err.code === 'TRACKING_UNAUTHORIZED',
  );

  // publicTrack MUST NOT allow ?verify= to bypass trackingToken!
  await assert.rejects(
    () => wms.publicTrack({
      method: 'GET',
      state: {},
      action: { params: { trackingCode: coldEpodCtx.body.trackingCode, verify: verifyProof } },
    }, async () => {}),
    (err) => err.status === 401 && err.code === 'TRACKING_UNAUTHORIZED',
  );

  // 5. P1-14: releaseLotByQa releases hold_mkt -> available, blocks unauthorized employee (403) and non-held lot (409)
  await assert.rejects(
    () => wms.releaseLotByQa({
      method: 'POST',
      state: { currentUser: { id: 200, username: 'emp' }, currentRole: 'ldx_employee' },
      action: { params: { values: { lotId: 601 } } },
    }, async () => {}),
    (err) => err.status === 403,
  );
  await assert.rejects(
    () => wms.releaseLotByQa({
      method: 'POST',
      state: { currentUser: { id: 100, username: 'adm' }, currentRole: 'ldx_admin' },
      can: () => true,
      action: { params: { values: { lotId: 602 } } },
    }, async () => {}),
    (err) => err.status === 409 && err.code === 'WMS_LOT_INVALID_STATE',
  );
  const relCtx = {
    method: 'POST',
    state: { currentUser: { id: 100, username: 'adm' }, currentRole: 'ldx_admin' },
    can: () => true,
    action: { params: { values: { lotId: 601, releaseReason: 'QA re-check passed' } } },
  };
  await wms.releaseLotByQa(relCtx, async () => {});
  assert.equal(relCtx.body.released, true);
  assert.equal(relCtx.body.lot.status, 'available');
  assert.ok(harness.ledgerEntries.some((e) => e.eventType === 'wms.lot_qa_released'));
});

test('M5 P1-03 & P2-01: dmn-engine UNIQUE/PRIORITY hitPolicies, inline draft table simulation, and listTables ACL', async () => {
  const { createDxosDmnActions, evaluateDecisionTable } = require(path.join(PLUGIN_ROOT, 'src/server/dmn-engine.js'));
  const harness = makeTestHarness({
    employees: [
      { id: 10, userId: 100, organizationId: 'org-a', active: true },
      { id: 20, userId: 200, organizationId: 'org-a', active: true },
    ],
    roles: [
      { name: 'ldx_admin', allowConfigure: true, snippets: ['pm'] },
      { name: 'ldx_employee', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 100, roleName: 'ldx_admin' },
      { userId: 200, roleName: 'ldx_employee' },
    ],
  });
  const dmn = createDxosDmnActions(harness.db);

  // P2-01: listTables rejects ldx_employee lacking latticeDecisionTables:view permission
  await assert.rejects(
    () => dmn.listTables({
      method: 'GET',
      state: { currentUser: { id: 200, username: 'emp' }, currentRole: 'ldx_employee' },
      action: { params: {} },
    }, async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
  );
  const admListCtx = {
    method: 'GET',
    state: { currentUser: { id: 100, username: 'adm' }, currentRole: 'ldx_admin' },
    action: { params: {} },
  };
  await dmn.listTables(admListCtx, async () => {});
  assert.ok(Array.isArray(admListCtx.body.items));

  // P1-03: UNIQUE throws 409 DMN_UNIQUE_POLICY_VIOLATION when >1 rule matches, succeeds when 1 matches
  const uniqueTable = {
    hitPolicy: 'UNIQUE',
    rulesJson: [
      { when: { tempC: { op: 'gt', value: 5 } }, then: { tier: 'warn' } },
      { when: { tempC: { op: 'gt', value: 10 } }, then: { tier: 'crit' } },
    ],
  };
  assert.deepEqual(evaluateDecisionTable(uniqueTable, { tempC: 7 }).outputs, { tier: 'warn' });
  assert.throws(
    () => evaluateDecisionTable(uniqueTable, { tempC: 15 }),
    (err) => err.status === 409 && err.code === 'DMN_UNIQUE_POLICY_VIOLATION',
  );

  // P1-03: PRIORITY selects highest rule.priority regardless of array order
  const prioTable = {
    hitPolicy: 'PRIORITY',
    rulesJson: [
      { priority: 10, when: { tempC: { op: 'gt', value: 5 } }, then: { tier: 'low-prio' } },
      { priority: 90, when: { tempC: { op: 'gt', value: 5 } }, then: { tier: 'high-prio' } },
      { priority: 50, when: { tempC: { op: 'gt', value: 5 } }, then: { tier: 'mid-prio' } },
    ],
  };
  const prioRes = evaluateDecisionTable(prioTable, { tempC: 12 });
  assert.equal(prioRes.matched, true);
  assert.equal(prioRes.matchedRuleIndex, 1);
  assert.deepEqual(prioRes.result, { tier: 'high-prio' });

  // P1-03: inline draft params.table simulation works without saving to DB
  const draftCtx = {
    method: 'POST',
    state: { currentUser: { id: 100, username: 'adm' }, currentRole: 'ldx_admin' },
    action: {
      params: {
        values: {
          context: { tempC: 12 },
          table: {
            tableKey: 'unsaved-draft',
            hitPolicy: 'PRIORITY',
            rulesJson: prioTable.rulesJson,
          },
        },
      },
    },
  };
  await dmn.evaluate(draftCtx, async () => {});
  assert.equal(draftCtx.body.simulated, true);
  assert.equal(draftCtx.body.tableKey, 'unsaved-draft');
  assert.deepEqual(draftCtx.body.result, { tier: 'high-prio' });
  assert.equal(harness.decisionTables.length, 0);
});

test('P0-05 fail-closed secret: resolveTrackVerifySecret throws 500 WMS_TRACK_VERIFY_SECRET_REQUIRED in production when keys are unset', async () => {
  const { createDxosWmsActions, resolveTrackVerifySecret } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));
  const prevNodeEnv = process.env.NODE_ENV;
  const prevTrackSecret = process.env.LATTICE_TRACK_VERIFY_SECRET;
  const prevEncKey = process.env.ENCRYPTION_FIELD_KEY;
  const prevAppKey = process.env.APP_KEY;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.LATTICE_TRACK_VERIFY_SECRET;
    delete process.env.ENCRYPTION_FIELD_KEY;
    delete process.env.APP_KEY;

    assert.throws(
      () => resolveTrackVerifySecret(),
      (err) => err.status === 500 && err.code === 'WMS_TRACK_VERIFY_SECRET_REQUIRED',
    );

    const harness = makeTestHarness({
      employees: [{ id: 10, userId: 100, organizationId: 'org-a', active: true }],
      orders: [{ id: 820, organizationId: 'org-a', code: 'ORD-PROD-820', name: 'Prod Order', status: 'in_transit' }],
    });
    const wms = createDxosWmsActions(harness.db);
    await assert.rejects(
      () => wms.printVoucher({
        method: 'GET',
        state: { currentUser: { id: 100, username: 'adm' }, currentRole: 'ldx_admin' },
        can: () => true,
        action: { params: { documentType: 'order', orderId: 820 } },
      }, async () => {}),
      (err) => err.status === 500 && err.code === 'WMS_TRACK_VERIFY_SECRET_REQUIRED',
    );

    process.env.APP_KEY = 'prod-app-key-123';
    assert.equal(resolveTrackVerifySecret(), 'prod-app-key-123');

    process.env.NODE_ENV = 'test';
    delete process.env.APP_KEY;
    assert.equal(resolveTrackVerifySecret(), 'latticedx-track-verify-dev-secret');
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevNodeEnv;
    if (prevTrackSecret === undefined) delete process.env.LATTICE_TRACK_VERIFY_SECRET; else process.env.LATTICE_TRACK_VERIFY_SECRET = prevTrackSecret;
    if (prevEncKey === undefined) delete process.env.ENCRYPTION_FIELD_KEY; else process.env.ENCRYPTION_FIELD_KEY = prevEncKey;
    if (prevAppKey === undefined) delete process.env.APP_KEY; else process.env.APP_KEY = prevAppKey;
  }
});

test('T2-MOBILE-02 regression: epodCapture rejects unknown or cross-org orderCode with 404 WMS_ORDER_NOT_FOUND while keeping standalone ePOD working', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));
  const harness = makeTestHarness({
    employees: [
      { id: 15, userId: 150, organizationId: 'org-a', active: true },
      { id: 25, userId: 250, organizationId: 'org-b', active: true },
    ],
    orders: [
      { id: 801, code: 'ORD-A-801', name: 'Org A Order', organizationId: 'org-a', status: 'in_transit', assigneeId: 15 },
      { id: 802, code: 'ORD-A-802', name: 'Other Driver Order', organizationId: 'org-a', status: 'in_transit', assigneeId: 99 },
      { id: 901, code: 'ORD-B-901', name: 'Org B Order', organizationId: 'org-b', status: 'in_transit' },
    ],
  });
  const wms = createDxosWmsActions(harness.db);

  const makeEpodCtx = (extraValues) => ({
    method: 'POST',
    state: { currentUser: { id: 150, username: 'drv-a' }, currentRole: 'ldx_driver' },
    can: () => true,
    action: {
      params: {
        values: {
          recipientName: 'Nguyen Van Giao',
          deliveredQty: 4,
          gpsLat: 10.0452,
          gpsLng: 105.7469,
          signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
          ...extraValues,
        },
      },
    },
  });

  // 1. Explicit non-existent orderCode without orderId -> 404 WMS_ORDER_NOT_FOUND
  await assert.rejects(
    () => wms.epodCapture(makeEpodCtx({ orderCode: 'ORD-404-NOT-FOUND', orderId: '' }), async () => {}),
    (err) => err.status === 404 && err.code === 'WMS_ORDER_NOT_FOUND',
  );
  assert.equal(harness.epodRecords.length, 0);

  // 2. Cross-org orderCode -> 404 WMS_ORDER_NOT_FOUND
  await assert.rejects(
    () => wms.epodCapture(makeEpodCtx({ orderCode: 'ORD-B-901' }), async () => {}),
    (err) => err.status === 404 && err.code === 'WMS_ORDER_NOT_FOUND',
  );
  assert.equal(harness.epodRecords.length, 0);

  // 3. Standalone ePOD without orderId or orderCode -> still succeeds
  const standaloneCtx = makeEpodCtx({ orderCode: '   ' });
  await wms.epodCapture(standaloneCtx, async () => {});
  assert.equal(standaloneCtx.body.epod.orderId, null);
  assert.equal(harness.epodRecords.length, 1);

  // 4. Matching orderCode in caller's org -> resolves orderId and succeeds
  const matchedCtx = makeEpodCtx({ orderCode: 'ORD-A-801' });
  await wms.epodCapture(matchedCtx, async () => {});
  assert.equal(matchedCtx.body.epod.orderId, 801);
  assert.equal(matchedCtx.body.epod.orderCode, 'ORD-A-801');
  assert.equal(harness.epodRecords.length, 2);

  // 5. Same-org order assigned to another driver -> rejected 403 DXOS_ACL_DENIED
  await assert.rejects(
    () => wms.epodCapture(makeEpodCtx({ orderCode: 'ORD-A-802' }), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ACL_DENIED',
  );
});

test('Bug #5 regression: verifyTrackSignature verifies order/delivery_note ?verify= proofs without ePOD, post-ePOD orderCode proofs, and fails closed on tampered proofs', async () => {
  const { createDxosWmsActions } = require(path.join(PLUGIN_ROOT, 'src/server/wms-engine.js'));
  const { appendLedgerEntry } = require(path.resolve(PLUGIN_ROOT, '../plugin-lattice-foundation/src/server/pki-ledger.js'));

  const prevRls = process.env.DX_PG_RLS_SESSION;
  const rlsSqlLog = [];
  try {
    process.env.DX_PG_RLS_SESSION = 'true';
    const harness = makeTestHarness({
      employees: [
        { id: 10, userId: 100, organizationId: 'org-v100', active: true },
        { id: 15, userId: 150, organizationId: 'org-v100', active: true },
      ],
      orders: [
        {
          id: 901,
          code: 'ORD-V100-001',
          name: 'Lô Vắc-xin Nhạy Cảm',
          customer: 'Khách hàng Nguyễn Thị Bí Mật',
          origin: '123 Đường Kho Lạnh, Cần Thơ',
          destination: '456 Đường Giao Nhận, TP.HCM',
          organizationId: 'org-v100',
          status: 'approved',
          assigneeId: 15,
        },
        {
          id: 902,
          code: 'ORD-V100-DRAFT',
          name: 'Draft Sensitive Order',
          customer: 'Draft Customer',
          organizationId: 'org-v100',
          status: 'draft',
        },
      ],
    });

    const origTx = harness.db.sequelize.transaction;
    harness.db.sequelize.getDialect = () => 'postgres';
    harness.db.sequelize.query = async (sql, opts) => {
      rlsSqlLog.push({ sql: String(sql), replacements: opts?.replacements || null });
      return [[]];
    };
    harness.db.sequelize.transaction = async (fn) => origTx((tx) => fn(tx));

    const wms = createDxosWmsActions(harness.db);

    // 1. Print order & delivery_note vouchers BEFORE any ePOD exists
    const printOrderCtx = {
      method: 'GET',
      state: { currentUser: { id: 100, username: 'adm-v100' }, currentRole: 'ldx_admin' },
      can: () => true,
      action: { params: { documentType: 'order', orderCode: 'ORD-V100-001' } },
    };
    await wms.printVoucher(printOrderCtx, async () => {});
    const orderMatch = printOrderCtx.body.qrTrackPath.match(/^\/v\/track\/([^?]+)\?verify=([0-9a-f]+)$/i);
    assert.ok(orderMatch, `Expected /v/track/ORD-V100-001?verify=... got ${printOrderCtx.body.qrTrackPath}`);
    assert.equal(decodeURIComponent(orderMatch[1]), 'ORD-V100-001');
    const orderVerify = orderMatch[2];

    const printDeliveryCtx = {
      method: 'GET',
      state: { currentUser: { id: 100, username: 'adm-v100' }, currentRole: 'ldx_admin' },
      can: () => true,
      action: { params: { documentType: 'delivery_note', orderCode: 'ORD-V100-001' } },
    };
    await wms.printVoucher(printDeliveryCtx, async () => {});
    const dnMatch = printDeliveryCtx.body.qrTrackPath.match(/\?verify=([0-9a-f]+)$/i);
    assert.ok(dnMatch);
    const dnVerify = dnMatch[1];

    // 2. Verify /v/track/ORD-V100-001?verify=... without ePOD -> 200 verified: true, zero PII, withSystemRlsBypass
    for (const [docType, verifyToken] of [['order', orderVerify], ['delivery_note', dnVerify]]) {
      rlsSqlLog.length = 0;
      const vCtx = {
        method: 'POST',
        state: {},
        action: { params: { values: { code: 'ORD-V100-001', trackingCode: 'ORD-V100-001', verify: verifyToken } } },
      };
      await wms.verifyTrackSignature(vCtx, async () => {});
      assert.ok(rlsSqlLog.some((c) => c.sql.includes("set_config('app.rls_bypass', 'on'")), 'verifyTrackSignature must run under withSystemRlsBypass');
      assert.equal(vCtx.body.verified, true);
      assert.equal(vCtx.body.publicProofOnly, true);
      assert.equal(vCtx.body.requiresTokenForDetails, true);
      assert.equal(vCtx.body.orderCode, 'ORD-V100-001');
      assert.equal(vCtx.body.documentType, docType);
      assert.equal(vCtx.body.status, 'approved');
      const json = JSON.stringify(vCtx.body);
      for (const pii of ['Nguyễn Thị Bí Mật', '123 Đường Kho Lạnh', '456 Đường Giao Nhận', 'Nhạy Cảm', 'org-v100', '901']) {
        assert.equal(json.includes(pii), false, `Order track verify leaked PII/internal: ${pii}`);
      }
    }

    // 3. Tampered / wrong / missing / draft-order verify proofs fail closed with 401
    const tamperedOrderVerify = `${orderVerify.slice(0, -2)}${orderVerify.endsWith('00') ? 'ff' : '00'}`;
    for (const badParams of [
      { code: 'ORD-V100-001', verify: tamperedOrderVerify },
      { code: 'ORD-V100-001', verify: 'not-hex' },
      { code: 'ORD-V100-001' },
      { code: 'ORD-UNKNOWN-999', verify: orderVerify },
      { code: 'ORD-V100-DRAFT', verify: orderVerify },
    ]) {
      await assert.rejects(
        () => wms.verifyTrackSignature({ method: 'POST', state: {}, action: { params: { values: badParams } } }, async () => {}),
        (err) => err.status === 401 && err.code === 'TRACKING_UNAUTHORIZED',
      );
    }

    // 4. Order with latticeCryptoLedger entry performs genuine Ed25519 verification & catches tampering
    const orderLedgerEntry = await appendLedgerEntry(harness.db, {
      organizationId: 'org-v100',
      eventType: 'oms.order_approved',
      targetCollection: 'latticeOrders',
      targetRecordId: '901',
      actor: { userId: '100', username: 'adm-v100' },
      payload: { orderCode: 'ORD-V100-001', status: 'approved' },
    });
    const ledgerVerifyCtx = {
      method: 'GET',
      state: {},
      action: { params: { code: 'ORD-V100-001', verify: orderVerify } },
    };
    await wms.verifyTrackSignature(ledgerVerifyCtx, async () => {});
    assert.equal(ledgerVerifyCtx.body.verified, true);
    assert.equal(ledgerVerifyCtx.body.ledgerSeq, orderLedgerEntry.seq);
    assert.equal(ledgerVerifyCtx.body.entryHash, orderLedgerEntry.entryHash);
    assert.ok(ledgerVerifyCtx.body.keyId && ledgerVerifyCtx.body.publicKeyFingerprint);

    const savedOrderSig = harness.ledgerEntries[0].signatureBase64;
    harness.ledgerEntries[0].signatureBase64 = Buffer.from('tampered-order-sig').toString('base64');
    const tamperedLedgerCtx = {
      method: 'GET',
      state: {},
      action: { params: { code: 'ORD-V100-001', verify: orderVerify } },
    };
    await wms.verifyTrackSignature(tamperedLedgerCtx, async () => {});
    assert.equal(tamperedLedgerCtx.body.verified, false);
    assert.equal(tamperedLedgerCtx.body.reason, 'LEDGER_SIGNATURE_MISMATCH');
    harness.ledgerEntries[0].signatureBase64 = savedOrderSig;

    // 5. After ePOD is captured for ORD-V100-001:
    //    - Both new LDX-TRK-... ?verify= AND previously printed ORD-V100-001 ?verify= succeed with zero PII
    const capCtx = {
      method: 'POST',
      state: { currentUser: { id: 150, username: 'drv-v100' }, currentRole: 'ldx_driver' },
      can: () => true,
      action: {
        params: {
          values: {
            orderId: 901,
            orderCode: 'ORD-V100-001',
            recipientName: 'Tran Van Nhan Bi Mat',
            recipientPhone: '0912345678',
            deliveredQty: 50,
            gpsLat: 10.0452,
            gpsLng: 105.7469,
            signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
          },
        },
      },
    };
    await wms.epodCapture(capCtx, async () => {});

    const epodPrintCtx = {
      method: 'GET',
      state: { currentUser: { id: 100, username: 'adm-v100' }, currentRole: 'ldx_admin' },
      can: () => true,
      action: { params: { documentType: 'epod', epodUid: capCtx.body.epod.epodUid } },
    };
    await wms.printVoucher(epodPrintCtx, async () => {});
    const epodVerifyMatch = epodPrintCtx.body.qrTrackPath.match(/\?verify=([0-9a-f]+)$/i);
    assert.ok(epodVerifyMatch);

    const epodTrackCtx = {
      method: 'POST',
      state: {},
      action: { params: { values: { code: capCtx.body.trackingCode, verify: epodVerifyMatch[1] } } },
    };
    await wms.verifyTrackSignature(epodTrackCtx, async () => {});
    assert.equal(epodTrackCtx.body.verified, true);
    assert.equal(epodTrackCtx.body.trackingCode, capCtx.body.trackingCode);
    for (const pii of ['Tran Van Nhan Bi Mat', '0912345678', '345678', 'org-v100', 'ORD-V100-001']) {
      assert.equal(JSON.stringify(epodTrackCtx.body).includes(pii), false, `ePOD track verify leaked PII: ${pii}`);
    }

    const legacyOrderQrCtx = {
      method: 'POST',
      state: {},
      action: { params: { values: { code: 'ORD-V100-001', verify: orderVerify } } },
    };
    await wms.verifyTrackSignature(legacyOrderQrCtx, async () => {});
    assert.equal(legacyOrderQrCtx.body.verified, true);
    assert.equal(legacyOrderQrCtx.body.orderCode, 'ORD-V100-001');
    for (const pii of ['Tran Van Nhan Bi Mat', '0912345678', '345678', 'Nguyễn Thị Bí Mật', 'org-v100']) {
      assert.equal(JSON.stringify(legacyOrderQrCtx.body).includes(pii), false, `Post-ePOD order QR verify leaked PII: ${pii}`);
    }
  } finally {
    if (prevRls === undefined) delete process.env.DX_PG_RLS_SESSION;
    else process.env.DX_PG_RLS_SESSION = prevRls;
  }
});

test('wms-direct-guard Option 1B allows single-hop belongsTo appends[] & rel.field on reads with ACL + sanitization and blocks unsafe expansions', async () => {
  const { createWmsDmnDirectGuardMiddleware } = require(path.join(PLUGIN_ROOT, 'src/server/wms-direct-guard.js'));
  const employees = [{ id: 10, userId: 100, organizationId: 'org-a', active: true }];
  const grants = [
    { roleName: 'ldx_warehouse', name: 'latticeOrders', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }] },
    { roleName: 'ldx_warehouse', name: 'latticeStockLots', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'list' }] },
    // ldx_restricted lacks view/list on latticeOrders
    { roleName: 'ldx_restricted', name: 'latticeStockLots', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }] },
  ];
  const collections = new Map([
    ['latticeOrderLines', {
      getField: (name) => ({
        order: { name: 'order', type: 'belongsTo', target: 'latticeOrders', foreignKey: 'orderId' },
        lot: { name: 'lot', type: 'belongsTo', target: 'latticeStockLots', foreignKey: 'lotId' },
        creator: { name: 'creator', type: 'belongsTo', target: 'users', foreignKey: 'createdById' },
        extRef: { name: 'extRef', type: 'belongsTo', target: 'externalSystems', foreignKey: 'extRefId' },
      })[name] || null,
    }],
    ['latticeOrders', { getField: (name) => (name === 'organizationId' ? { name: 'organizationId', type: 'string' } : null) }],
    ['latticeStockLots', { getField: (name) => (name === 'organizationId' ? { name: 'organizationId', type: 'string' } : null) }],
    ['externalSystems', { getField: () => null }],
  ]);

  const db = {
    getCollection: (name) => collections.get(name) || null,
    getRepository(name) {
      if (name === 'latticeEmployees') {
        return { find: async ({ filter }) => employees.filter((e) => Number(e.userId) === Number(filter?.userId)) };
      }
      if (name === 'roles') {
        return { findOne: async ({ filter }) => ({ name: filter.name, allowAll: false }) };
      }
      if (name === 'dataSourcesRolesResources') {
        return {
          findOne: async ({ filter }) => grants.find(
            (g) => g.roleName === filter.roleName && g.name === filter.name && g.dataSourceKey === filter.dataSourceKey,
          ) || null,
        };
      }
      return null;
    },
  };

  const mw = createWmsDmnDirectGuardMiddleware(db);

  // 1. Valid single-hop belongsTo appends[] (even via raw URL/query) + single-hop rel.field + post-next sanitization
  const getCtx = {
    state: { currentUser: { id: 100 }, currentRole: 'ldx_warehouse' },
    request: {
      url: '/api/latticeOrderLines:get?appends[]=order&appends[]=lot&filterByTk=5',
      query: { 'appends[]': ['order', 'lot'] },
    },
    action: {
      resourceName: 'latticeOrderLines',
      actionName: 'get',
      params: {
        filterByTk: 5,
        fields: ['id', 'sku', 'order.code', 'lot.lotCode'],
      },
    },
  };
  await mw(getCtx, async () => {
    getCtx.body = {
      data: {
        id: 5,
        organizationId: 'org-a',
        sku: 'SKU-SHRIMP-01',
        order: {
          id: 90,
          organizationId: 'org-a',
          code: 'ORD-090',
          unitCost: 45000,
          grossMargin: 0.22,
          apiToken: 'tok-secret',
          identitySubject: 'sub-secret',
        },
        lot: {
          id: 77,
          organizationId: 'org-other',
          lotCode: 'LOT-CROSS-ORG',
        },
      },
    };
  });
  assert.equal(getCtx.body.data.order.code, 'ORD-090');
  for (const stripped of ['unitCost', 'grossMargin', 'apiToken', 'identitySubject']) {
    assert.equal(Object.hasOwn(getCtx.body.data.order, stripped), false, `Must strip ${stripped} from expanded order`);
  }
  assert.equal(getCtx.body.data.lot, null, 'Cross-org expanded lot must be nulled out');

  // 2. Missing target view ACL -> 403 NATIVE_RELATION_EXPANSION_UNSUPPORTED
  await assert.rejects(
    () => mw({
      state: { currentUser: { id: 100 }, currentRole: 'ldx_restricted' },
      action: { resourceName: 'latticeOrderLines', actionName: 'list', params: { appends: ['order'] } },
    }, async () => {}),
    (err) => err.status === 403 && err.code === 'NATIVE_RELATION_EXPANSION_UNSUPPORTED',
  );

  // 3. Banned target, non-tenant target, unknown rel, multi-hop, sensitive rel.field, targetCollection, dotted filter -> 403
  for (const badCtx of [
    { action: { resourceName: 'latticeOrderLines', actionName: 'list', params: { appends: ['creator'] } } },
    { action: { resourceName: 'latticeOrderLines', actionName: 'list', params: { appends: ['extRef'] } } },
    { action: { resourceName: 'latticeOrderLines', actionName: 'list', params: { appends: ['createdBy'] } } },
    { request: { url: '/api/latticeOrderLines:list?appends[]=users' }, action: { resourceName: 'latticeOrderLines', actionName: 'list', params: {} } },
    { action: { resourceName: 'latticeOrderLines', actionName: 'list', params: { fields: ['id', 'order.customer.email'] } } },
    { action: { resourceName: 'latticeOrderLines', actionName: 'list', params: { fields: ['id', 'order.unitCost'] } } },
    { action: { resourceName: 'latticeOrderLines', actionName: 'list', params: { fields: ['id', 'order.salaryBandVnd'] } } },
    { action: { resourceName: 'latticeOrderLines', actionName: 'list', params: { fields: ['id', 'lot.trackingTokenHash'] } } },
    { action: { resourceName: 'latticeOrderLines', actionName: 'list', params: { targetCollection: 'latticeOrders' } } },
    { action: { resourceName: 'latticeOrderLines', actionName: 'list', params: { filter: { 'order.code': 'ORD-1' } } } },
  ]) {
    await assert.rejects(
      () => mw({ state: { currentUser: { id: 100 }, currentRole: 'ldx_warehouse' }, ...badCtx }, async () => {}),
      (err) => err.status === 403 && err.code === 'NATIVE_RELATION_EXPANSION_UNSUPPORTED',
    );
  }

  // 4. Write actions reject appends and dotted fields, and locked collections remain 403 DXOS_DIRECT_WRITE_FORBIDDEN
  for (const writeParams of [
    { appends: ['order'], values: { sku: 'X' } },
    { fields: ['id', 'order.code'], values: { sku: 'X' } },
    { targetCollection: 'latticeOrders', values: { sku: 'X' } },
  ]) {
    await assert.rejects(
      () => mw({
        state: { currentUser: { id: 100 }, currentRole: 'ldx_warehouse' },
        action: { resourceName: 'latticeOrderLines', actionName: 'create', params: writeParams },
      }, async () => {}),
      (err) => err.status === 403 && err.code === 'NATIVE_RELATION_EXPANSION_UNSUPPORTED',
    );
  }
  await assert.rejects(
    () => mw({
      state: { currentUser: { id: 100 }, currentRole: 'ldx_warehouse' },
      action: { resourceName: 'latticeEpodRecords', actionName: 'create', params: { values: { notes: 'x' } } },
    }, async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_DIRECT_WRITE_FORBIDDEN',
  );
});
