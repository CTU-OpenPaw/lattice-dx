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

const {
  SEARCHABLE_COLLECTIONS,
  createDxosTools,
} = require('../src/server/ai-tools-core');
const { STARTER_AI_BLUEPRINTS } = require('../src/server/ai-schemas');
const { createItOtMcpTools } = require('../src/server/mcp-itot-tools');
const {
  loadDxosSkillDescriptors,
  getDxosSkillPlaybook,
} = require('../src/server/skills');

function makeMemRepo(initialRows = []) {
  let seq = initialRows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;
  const rows = initialRows.map((r) => ({ ...r }));
  const matchesFilter = (row, filter = {}) => {
    for (const [k, cond] of Object.entries(filter || {})) {
      if (k === '$or' && Array.isArray(cond)) {
        if (!cond.some((sub) => matchesFilter(row, sub))) return false;
        continue;
      }
      if (k === '$and' && Array.isArray(cond)) {
        if (!cond.every((sub) => matchesFilter(row, sub))) return false;
        continue;
      }
      const val = row[k];
      if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
        if (Array.isArray(cond.$in) && !cond.$in.includes(val)) return false;
        if (cond.$ne !== undefined && val === cond.$ne) return false;
      } else if (val !== cond) {
        return false;
      }
    }
    return true;
  };
  const wrap = (row) => ({
    ...row,
    get(k) { return this[k]; },
    toJSON() { return { ...row }; },
    async update(patch) {
      Object.assign(row, patch);
      Object.assign(this, patch);
      return this;
    },
  });
  return {
    rows,
    async find({ filter = {}, sort, limit = 200 } = {}) {
      let out = rows.filter((r) => matchesFilter(r, filter));
      if (Array.isArray(sort) && sort.includes('-id')) {
        out = [...out].sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
      }
      return out.slice(0, limit).map(wrap);
    },
    async findOne({ filter = {}, filterByTk } = {}) {
      if (filterByTk != null) {
        const hit = rows.find((r) => String(r.id ?? r.uid ?? r.name ?? r.username) === String(filterByTk));
        return hit ? wrap(hit) : null;
      }
      const hit = rows.find((r) => matchesFilter(r, filter));
      return hit ? wrap(hit) : null;
    },
    async count({ filter = {} } = {}) {
      return rows.filter((r) => matchesFilter(r, filter)).length;
    },
    async create({ values = {} } = {}) {
      const next = { id: values.id ?? seq++, ...values };
      rows.push(next);
      return wrap(next);
    },
  };
}

function makeR3Harness() {
  const store = {
    roles: [
      { name: 'root', allowConfigure: true, snippets: ['*'] },
      { name: 'ldx_warehouse', allowConfigure: false, snippets: [] },
      { name: 'ldx_manager', allowConfigure: false, snippets: [] },
      { name: 'ldx_driver', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 1, roleName: 'root' },
      { userId: 36, roleName: 'ldx_warehouse' },
      { userId: 34, roleName: 'ldx_manager' },
      { userId: 38, roleName: 'ldx_driver' },
    ],
    latticeEmployees: [
      { id: 1, userId: 1, code: 'EMP-1', organizationId: 'native-ui-lab', active: true },
      { id: 36, userId: 36, code: 'WH-36', organizationId: 'native-ui-lab', active: true },
      { id: 34, userId: 34, code: 'MGR-34', organizationId: 'native-ui-lab', active: true },
      { id: 38, userId: 38, code: 'DRV-38', organizationId: 'native-ui-lab', active: true },
    ],
    dataSourcesRolesResources: [
      { roleName: 'ldx_warehouse', name: 'latticeStockLots', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_warehouse', name: 'latticeOrders', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_warehouse', name: 'latticeOrderLines', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_warehouse', name: 'latticeAssets', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_warehouse', name: 'latticeParaDocuments', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_warehouse', name: 'latticeTelemetryPoints', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_warehouse', name: 'latticeIncidentCases', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_warehouse', name: 'latticeIncidentRules', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_warehouse', name: 'latticeDataLineage', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_manager', name: 'latticeDecisionTables', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_manager', name: 'latticeEpodRecords', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_manager', name: 'latticeStockLots', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_manager', name: 'latticeOrderLines', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_manager', name: 'latticeOrders', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_manager', name: 'latticeParaDocuments', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_manager', name: 'latticeDataLineage', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_driver', name: 'latticeEpodRecords', dataSourceKey: 'main', actions: [{ name: 'view' }] },
    ],
    latticeStockLots: [
      {
        id: 101,
        organizationId: 'native-ui-lab',
        lotCode: 'LOT-VAC-2026-01',
        sku: 'VAC-MEN-01',
        productName: 'Vaccine Viêm màng não Lô 01',
        warehouseCode: 'COLD-ROOM-A1',
        assetEntityId: 'urn:ngsi-ld:Asset:native-ui-lab:native:21',
        qtyOnHand: 420,
        qtyReserved: 60,
        unit: 'DOSE',
        expiryDate: '2027-06-30T00:00:00.000Z',
        holdReason: 'MKT vượt ngưỡng -15C tại kho lạnh A1',
        heldAt: '2026-12-01T08:15:00.000Z',
        mktCelsius: -12.4,
        targetTempMaxC: -15,
        status: 'hold_mkt',
        active: true,
      },
      {
        id: 102,
        organizationId: 'native-ui-lab',
        lotCode: 'LOT-INS-2026-02',
        sku: 'INS-REG-02',
        productName: 'Insulin Chuỗi lạnh Lô 02',
        warehouseCode: 'COLD-ROOM-B2',
        assetEntityId: 'urn:ngsi-ld:Asset:native-ui-lab:native:22',
        qtyOnHand: 300,
        qtyReserved: 20,
        unit: 'VIAL',
        expiryDate: '2027-09-15T00:00:00.000Z',
        status: 'available',
        active: true,
      },
      {
        id: 199,
        organizationId: 'other-org',
        lotCode: 'LOT-FOREIGN-99',
        sku: 'FOREIGN-SKU',
        productName: 'Lô tổ chức khác',
        qtyOnHand: 999,
        status: 'available',
        active: true,
      },
    ],
    latticeDecisionTables: [
      {
        id: 1,
        organizationId: 'native-ui-lab',
        tableKey: 'cold_chain_approval_v1',
        name: 'Chính sách Phê duyệt Chuỗi lạnh & Giữ lô MKT',
        description: 'Đánh giá ngưỡng nhiệt độ MKT và giá trị đơn hàng chuỗi lạnh',
        hitPolicy: 'FIRST',
        inputsJson: [{ name: 'mktCelsius', type: 'number' }],
        outputsJson: [{ name: 'action', type: 'string' }],
        rulesJson: [{ when: { mktCelsius: { gt: -15 } }, then: { action: 'hold_lot' } }],
        published: true,
        active: true,
      },
    ],
    latticeOrderLines: [
      {
        id: 201,
        organizationId: 'native-ui-lab',
        orderId: 301,
        orderCode: 'ORD-MEKONG-301',
        lineNo: 1,
        sku: 'VAC-MEN-01',
        productName: 'Vaccine Viêm màng não Lô 01',
        lotId: 101,
        lotCode: 'LOT-VAC-2026-01',
        requestedQty: 60,
        allocatedQty: 60,
        status: 'allocated',
      },
      {
        id: 202,
        organizationId: 'native-ui-lab',
        orderId: 99999,
        orderCode: 'ORD-MISSING-99999',
        lineNo: 1,
        sku: 'INS-REG-02',
        productName: 'Insulin Chuỗi lạnh Lô 02',
        lotId: 102,
        lotCode: 'LOT-INS-2026-02',
        requestedQty: 20,
        allocatedQty: 20,
        status: 'allocated',
      },
    ],
    latticeOrders: [
      {
        id: 301,
        organizationId: 'native-ui-lab',
        code: 'ORD-MEKONG-301',
        name: 'Đơn xuất Bệnh viện Đa khoa Cần Thơ',
        status: 'submitted',
        requesterId: 36,
      },
    ],
    latticeEpodRecords: [
      {
        id: 401,
        organizationId: 'native-ui-lab',
        epodUid: 'EPOD-MEKONG-401',
        trackingCode: 'TRK-MK-401',
        orderId: 301,
        orderCode: 'ORD-MEKONG-301',
        recipientName: 'Kho Dược Cần Thơ',
        status: 'delivered',
        deliveredAt: '2026-12-02T10:00:00.000Z',
      },
    ],
    latticeAssets: [
      {
        id: 21,
        organizationId: 'native-ui-lab',
        code: 'COLD-ROOM-A1',
        name: 'Kho lạnh A1 Cần Thơ',
        entityId: 'urn:ngsi-ld:Asset:native-ui-lab:native:21',
        status: 'warning',
        updatedAt: '2026-12-05T03:00:00.000Z',
      },
      {
        id: 22,
        organizationId: 'native-ui-lab',
        code: 'COLD-ROOM-B2',
        name: 'Kho lạnh B2 Vĩnh Long',
        entityId: 'urn:ngsi-ld:Asset:native-ui-lab:native:22',
        lastValue: -18.6,
        unit: 'CEL',
        observedAt: '2026-12-05T02:55:00.000Z',
        status: 'normal',
      },
    ],
    latticeTelemetryPoints: [
      {
        id: 501,
        organizationId: 'native-ui-lab',
        assetId: 21,
        assetEntityId: 'urn:ngsi-ld:Asset:native-ui-lab:native:21',
        metricName: 'temperature',
        numericValue: -11.4,
        unit: 'CEL',
        quality: 'good',
        observedAt: '2026-12-05T03:05:00.000Z',
      },
    ],
    latticeIncidentRules: [
      {
        id: 601,
        organizationId: 'native-ui-lab',
        code: 'RULE-TEMP-A1',
        name: 'Cảnh báo quá nhiệt kho lạnh A1',
        assetId: 21,
        assetEntityId: 'urn:ngsi-ld:Asset:native-ui-lab:native:21',
        attribute: 'temperature',
        operator: '>',
        threshold: '-15',
        unit: 'CEL',
        severity: 'critical',
      },
    ],
    latticeIncidentCases: [
      {
        id: 701,
        organizationId: 'native-ui-lab',
        code: 'INC-A1-701',
        name: 'Quá nhiệt buồng A1 Cần Thơ (-11.4°C > -15°C)',
        assetId: 21,
        assetEntityId: 'urn:ngsi-ld:Asset:native-ui-lab:native:21',
        severity: 'critical',
        status: 'open',
        firstSeenAt: '2026-12-05T03:05:00.000Z',
      },
      {
        id: 702,
        organizationId: 'native-ui-lab',
        code: 'INC-TXT-702',
        name: 'Nhiệt độ buồng C3 đạt -13.2°C vượt ngưỡng -16°C',
        assetEntityId: 'urn:ngsi-ld:Asset:native-ui-lab:native:99',
        severity: 'high',
        status: 'open',
      },
    ],
    latticeAgentProposals: [
      { id: 801, organizationId: 'native-ui-lab', code: 'PROP-801', state: 'proposed', targetCollection: 'latticeIncidentCases' },
    ],
    latticeParaDocuments: [
      {
        id: 901,
        organizationId: 'native-ui-lab',
        code: 'SOP-COLD-HOLD',
        title: 'SOP Cách ly Lô Vaccine Chuỗi lạnh',
        paraSpace: 'resources',
        summary: 'Hướng dẫn giữ lô MKT vượt ngưỡng -15C và kiểm tra máy nén.',
        active: true,
        status: 'active',
      },
    ],
    latticeParaChunks: [
      {
        id: 951,
        documentId: 901,
        organizationId: 'native-ui-lab',
        code: 'SOP-COLD-HOLD',
        title: 'SOP Cách ly Lô Vaccine Chuỗi lạnh',
        paraSpace: 'resources',
        chunkIndex: 0,
        sectionTitle: 'Bước 1 Giữ lô',
        pageNumber: 1,
        content: 'Cách ly lô vaccine ngay khi nhiệt độ vượt -15C và lập biên bản.',
        active: true,
      },
      {
        id: 952,
        documentId: 901,
        organizationId: 'native-ui-lab',
        code: 'SOP-COLD-HOLD',
        title: 'SOP Cách ly Lô Vaccine Chuỗi lạnh',
        paraSpace: 'resources',
        chunkIndex: 1,
        sectionTitle: 'Bước 2 Kiểm tra máy nén',
        pageNumber: 2,
        content: 'Kiểm tra máy nén và cách ly lô vaccine dự phòng.',
        active: true,
      },
    ],
    latticeDataLineage: [
      {
        id: 980,
        organizationId: 'native-ui-lab',
        sourceCollection: 'latticeStockLots',
        sourceRecordId: '101',
        targetCollection: 'latticeParaDocuments',
        targetRecordId: '999999',
        relationType: 'governed_by_sop',
      },
    ],
    latticeContextOutbox: [],
    latticeAiProfiles: [
      { id: 1, username: 'dxos-coordinator', enabled: true, toolPermissions: { dxos_search_enterprise_context: 'ALLOW', dxos_graph_impact_analysis: 'ALLOW' } },
    ],
    latticeAiAuditLogs: [],
    latticeAiQuotaPolicies: [],
    latticeAiQuotaUsage: [],
    collections: [],
  };

  const repos = {};
  for (const [k, v] of Object.entries(store)) {
    repos[k] = makeMemRepo(v);
  }
  const db = {
    store,
    hasCollection: (n) => Object.prototype.hasOwnProperty.call(store, n),
    sequelize: {
      getDialect: () => 'sqlite',
      transaction: async (fn) => fn({}),
    },
    getRepository: (n) => repos[n] || null,
  };
  const makeCtx = (userId, username, roles) => ({
    db,
    state: { currentUser: { id: userId, username }, currentRoles: roles, currentRole: roles[0] },
    app: { resourceManager: { getResource: () => null } },
  });
  return {
    db,
    whCtx: makeCtx(36, 'demo.warehouse', ['ldx_warehouse']),
    mgrCtx: makeCtx(34, 'demo.manager', ['ldx_manager']),
    drvCtx: makeCtx(38, 'demo.driver', ['ldx_driver']),
    rootCtx: makeCtx(1, 'nocobase', ['root']),
  };
}

test('R3-1: SEARCHABLE_COLLECTIONS includes stock lots, DMN tables, order lines, ePOD; search reports skippedCollections/permissionDenied & excludeChunks', async () => {
  for (const col of ['latticeStockLots', 'latticeDecisionTables', 'latticeOrderLines', 'latticeEpodRecords']) {
    assert.equal(SEARCHABLE_COLLECTIONS.includes(col), true, `${col} must be in SEARCHABLE_COLLECTIONS`);
  }

  const tools = createDxosTools();
  const searchTool = tools.find((t) => t.definition.name === 'dxos_search_enterprise_context');
  const graphTool = tools.find((t) => t.definition.name === 'dxos_graph_impact_analysis');

  // Ensure new schema properties have descriptions
  for (const prop of ['excludeChunks', 'granularity']) {
    assert.ok(searchTool.jsonSchema.properties[prop]?.description, `dxos_search_enterprise_context.${prop} needs description`);
  }
  assert.ok(graphTool.jsonSchema.properties.recordIds?.description, 'dxos_graph_impact_analysis.recordIds needs description');

  const { whCtx, mgrCtx, drvCtx } = makeR3Harness();

  // 1. ldx_warehouse searches latticeStockLots & latticeOrderLines
  const lotRes = await searchTool.invoke(whCtx, {
    collections: ['latticeStockLots'],
    query: 'VAC-MEN-01',
  });
  assert.equal(lotRes.permissionDenied, false);
  assert.equal(lotRes.count, 1);
  assert.equal(lotRes.items[0].collection, 'latticeStockLots');
  assert.equal(lotRes.items[0].lotCode, 'LOT-VAC-2026-01');
  assert.equal(lotRes.items[0].qtyOnHand, 420);
  assert.equal(lotRes.items[0].warehouseCode, 'COLD-ROOM-A1');
  assert.equal(lotRes.items.some((i) => i.lotCode === 'LOT-FOREIGN-99'), false);

  // 2. ldx_manager searches latticeDecisionTables
  const dmnRes = await searchTool.invoke(mgrCtx, {
    collections: ['latticeDecisionTables'],
    query: 'cold_chain_approval_v1',
  });
  assert.equal(dmnRes.permissionDenied, false);
  assert.equal(dmnRes.count, 1);
  assert.equal(dmnRes.items[0].tableKey, 'cold_chain_approval_v1');
  assert.equal(dmnRes.items[0].hitPolicy, 'FIRST');

  // 3. Unknown/unsearchable + RBAC-denied collections return explicit skippedCollections & permissionDenied
  const skippedRes = await searchTool.invoke(drvCtx, {
    collections: ['latticeStockLots', 'users', 'nonExistentTable'],
    query: 'vaccine',
  });
  assert.equal(skippedRes.permissionDenied, true);
  assert.ok(skippedRes.deniedCollections.includes('latticeStockLots'));
  assert.ok(skippedRes.skippedCollections.some((s) => s.name === 'latticeStockLots' && s.reason === 'rbac_permission_denied'));
  assert.ok(skippedRes.skippedCollections.some((s) => s.name === 'users' && s.reason === 'protected_or_unsearchable'));
  assert.ok(skippedRes.skippedCollections.some((s) => s.name === 'nonExistentTable' && s.reason === 'unknown_or_unsearchable'));

  // 4. excludeChunks / granularity='document' keeps latticeParaDocuments without chunk crowding
  const docOnlyRes = await searchTool.invoke(whCtx, {
    collections: ['latticeParaDocuments'],
    query: 'cach ly lo vaccine',
    granularity: 'document',
  });
  assert.equal(docOnlyRes.searchedCollections.includes('latticeParaChunks'), false);
  assert.equal(docOnlyRes.items.some((i) => i.collection === 'latticeParaChunks'), false);
  assert.equal(docOnlyRes.items.some((i) => i.collection === 'latticeParaDocuments' && i.code === 'SOP-COLD-HOLD'), true);

  const exclChunksRes = await searchTool.invoke(whCtx, {
    collections: ['latticeParaDocuments', 'latticeParaChunks'],
    query: 'cach ly lo vaccine',
    excludeChunks: true,
  });
  assert.equal(exclChunksRes.items.some((i) => i.collection === 'latticeParaChunks'), false);
  assert.ok(exclChunksRes.skippedCollections.some((s) => s.name === 'latticeParaChunks' && s.reason === 'excluded_by_granularity'));
});

test('R3-2: dxos_graph_impact_analysis expands latticeStockLots fields, supports batch recordIds[], and reports unresolvedRefs[]', async () => {
  const { whCtx, mgrCtx } = makeR3Harness();
  const graphTool = createDxosTools().find((t) => t.definition.name === 'dxos_graph_impact_analysis');

  const batchRes = await graphTool.invoke(whCtx, {
    collection: 'latticeStockLots',
    recordIds: ['101', '102', '9999'],
    maxDepth: 2,
  });

  assert.equal(Array.isArray(batchRes.roots), true);
  assert.equal(batchRes.roots.length, 2);

  const lot101 = batchRes.nodes.find((n) => n.collection === 'latticeStockLots' && n.id === 101);
  assert.ok(lot101);
  assert.equal(lot101.lotCode, 'LOT-VAC-2026-01');
  assert.equal(lot101.productName, 'Vaccine Viêm màng não Lô 01');
  assert.equal(lot101.sku, 'VAC-MEN-01');
  assert.equal(lot101.qtyOnHand, 420);
  assert.equal(lot101.qtyReserved, 60);
  assert.equal(lot101.expiryDate, '2027-06-30T00:00:00.000Z');
  assert.equal(lot101.holdReason, 'MKT vượt ngưỡng -15C tại kho lạnh A1');
  assert.equal(lot101.heldAt, '2026-12-01T08:15:00.000Z');
  assert.equal(lot101.warehouseCode, 'COLD-ROOM-A1');

  // Batch includes lot 102 and order 301
  assert.equal(batchRes.nodes.some((n) => n.collection === 'latticeStockLots' && n.lotCode === 'LOT-INS-2026-02'), true);
  assert.equal(batchRes.nodes.some((n) => n.collection === 'latticeOrders' && n.code === 'ORD-MEKONG-301'), true);

  // Unresolved refs captured for missing batch root 9999 and dangling lineage doc 999999
  assert.equal(Array.isArray(batchRes.unresolvedRefs), true);
  assert.equal(batchRes.unresolvedRefs.some((r) => r.collection === 'latticeStockLots' && r.ref === '9999' && r.relationType === 'root'), true);
  assert.equal(batchRes.unresolvedRefs.some((r) => r.collection === 'latticeParaDocuments' && r.ref === '999999'), true);

  // Org-wide manager also sees unresolved parent order ORD-MISSING-99999 on line 202
  const mgrBatchRes = await graphTool.invoke(mgrCtx, {
    collection: 'latticeStockLots',
    recordIds: ['101', '102'],
    maxDepth: 2,
  });
  assert.equal(mgrBatchRes.unresolvedRefs.some((r) => r.collection === 'latticeOrders' && r.ref === 'ORD-MISSING-99999'), true);
});

test('R3-3: mcp-itot-tools enriches degraded telemetry fallback and returns structured incident metrics', async () => {
  const { db, whCtx } = makeR3Harness();
  const offlineFetch = async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:1026'); };
  const itotTools = createItOtMcpTools(db, { ORION_LD_URL: 'http://127.0.0.1:1026' }, offlineFetch);
  const byName = new Map(itotTools.map((t) => [t.definition.name, t]));

  const telRes = await byName.get('get_live_ngsi_telemetry').invoke(whCtx, {});
  assert.equal(telRes.degraded, true);
  const asset21 = telRes.cachedAssets.find((a) => a.code === 'COLD-ROOM-A1');
  const asset22 = telRes.cachedAssets.find((a) => a.code === 'COLD-ROOM-B2');
  assert.equal(asset21.lastValue, -11.4);
  assert.equal(asset21.unit, 'CEL');
  assert.equal(asset21.observedAt, '2026-12-05T03:05:00.000Z');
  assert.equal(asset22.lastValue, -18.6);
  assert.equal(asset22.unit, 'CEL');
  assert.equal(asset22.observedAt, '2026-12-05T02:55:00.000Z');

  const timelineRes = await byName.get('get_sensor_and_incident_timeline').invoke(whCtx, { limit: 10 });
  const inc701 = timelineRes.incidents.find((i) => i.code === 'INC-A1-701');
  const inc702 = timelineRes.incidents.find((i) => i.code === 'INC-TXT-702');
  assert.equal(inc701.measuredValue, -11.4);
  assert.equal(inc701.threshold, -15);
  assert.equal(inc701.unit, 'CEL');
  assert.equal(inc702.measuredValue, -13.2);
  assert.equal(inc702.threshold, -16);
  assert.equal(inc702.unit, '°C');
});

test('R3-4: ai-schemas prompts & modular SKILLS.md reflect 22-tool Architect fast-paths, direct Coordinator + zero-tool security refusal, and updated playbooks', () => {
  const architect = STARTER_AI_BLUEPRINTS.find((b) => b.username === 'dxos-architect');
  const coordinator = STARTER_AI_BLUEPRINTS.find((b) => b.username === 'dxos-coordinator');

  assert.match(architect.bio, /22 công cụ hợp nhất/);
  assert.match(architect.systemPrompt, /22 công cụ hợp nhất/);
  assert.match(architect.systemPrompt, /dxos_get_playbook/);
  assert.match(architect.systemPrompt, /suggestions/);
  assert.match(architect.systemPrompt, /listBlocks/);

  // Coordinator must NOT instruct dispatching to disabled starter sub-agents
  for (const disabledBot of ['dxos-ops', 'dxos-logistics', 'dxos-workspace', 'dxos-analyst']) {
    assert.equal(coordinator.systemPrompt.includes(disabledBot), false, `Coordinator prompt must not route to disabled ${disabledBot}`);
  }
  assert.match(coordinator.systemPrompt, /dispatch-sub-agent-task/);
  assert.match(coordinator.systemPrompt, /dxos-architect/);
  assert.match(coordinator.systemPrompt, /latticeStockLots/);
  assert.match(coordinator.systemPrompt, /latticeDecisionTables/);
  assert.match(coordinator.systemPrompt, /dxos_orchestrate_enterprise_case/);
  assert.match(coordinator.systemPrompt, /suggestions/);
  assert.match(coordinator.systemPrompt, /KPI/);
  assert.match(coordinator.systemPrompt, /ASK/);
  assert.match(coordinator.systemPrompt, /ZERO-TOOL|KHÔNG gọi bất kỳ công cụ nào/i);

  const descriptors = loadDxosSkillDescriptors({ refresh: true });
  assert.equal(descriptors.length, 7);

  const wf = getDxosSkillPlaybook('dxos-workflow-dmn-n8n').playbook;
  assert.match(wf, /control\.if/);
  assert.match(wf, /"field": "data\./);
  assert.match(wf, /saveAutomation/);
  assert.match(wf, /"id": "n_trigger"/);
  assert.match(wf, /"eventType": "telemetry\.recorded"/);
  assert.equal(wf.includes('"trigger": { "type": "trigger.event"'), false);
  assert.equal(wf.includes('"op": "updateNodeConfig"'), false);
  assert.match(wf, /integration\.http/);
  assert.match(wf, /patchAutomation/);
  assert.match(wf, /"mode": "node"/);
  assert.match(wf, /"configPatch"/);
  assert.match(wf, /"apply": true/);
  assert.match(wf, /testAutomation/);
  assert.match(wf, /latticeDecisionTables/);

  const ui = getDxosSkillPlaybook('dxos-ui-composer').playbook;
  assert.match(ui, /composePageBlueprint/);
  assert.match(ui, /setGridLayout/);
  assert.match(ui, /rowsLayout/);
  assert.match(ui, /renamePage/);
  assert.match(ui, /DxosRecordWorkbenchBlockModel/);
  assert.match(ui, /TableBlockModel/);

  const app = getDxosSkillPlaybook('dxos-app-builder').playbook;
  for (const op of ['plan_enterprise_app', 'build_enterprise_app', 'patch_enterprise_app', 'addFields', 'verify_app', 'rollback_enterprise_app', 'teardown_built_app']) {
    assert.ok(app.includes(op), `dxos-app-builder/SKILLS.md missing ${op}`);
  }

  const ag = getDxosSkillPlaybook('dxos-agent-lifecycle').playbook;
  for (const tok of ['ai_save_profile', 'toolPermissionsPreset', '"qa"', 'dxos_search_enterprise_context', 'ai_get_profile', 'ai_list_profiles', 'search']) {
    assert.ok(ag.includes(tok), `dxos-agent-lifecycle/SKILLS.md missing ${tok}`);
  }
  assert.equal(ag.includes('readonly_ops'), false);

  const ops = getDxosSkillPlaybook('dxos-ops-rag-analyst').playbook;
  for (const tok of ['latticeStockLots', 'latticeDecisionTables', 'recordIds', 'unresolvedRefs', 'excludeChunks', 'ASK']) {
    assert.ok(ops.includes(tok), `dxos-ops-rag-analyst/SKILLS.md missing ${tok}`);
  }

  const itot = getDxosSkillPlaybook('dxos-itot-telemetry').playbook;
  for (const tok of ['lastValue', 'measuredValue', 'threshold', 'latticeStockLots', 'latticeDecisionTables', 'recordIds', 'ASK']) {
    assert.ok(itot.includes(tok), `dxos-itot-telemetry/SKILLS.md missing ${tok}`);
  }
});
