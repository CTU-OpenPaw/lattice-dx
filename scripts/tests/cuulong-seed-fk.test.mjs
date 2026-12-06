/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  backfillOrganizationForeignKeys,
  makeFkPatchPostCheck,
  planOrganizationFkBackfills,
} from '../seed-cuulong-aquaagro-enterprise.mjs';

const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)));
const TEST_FILE_PATH = fileURLToPath(import.meta.url);
const SEEDER_PATH = resolve(__dirname, '..', 'seed-cuulong-aquaagro-enterprise.mjs');

function makeRichCrossTenantSnapshot() {
  return {
    departments: [
      { id: 10, organizationId: 'cuulong-aqua', code: 'DEPT-COLD', name: 'Kho lạnh & Vận tải', active: true },
      { id: 11, organizationId: 'cuulong-aqua', code: 'DEPT-PLANT', name: 'Nhà máy & Cơ điện OT', active: true },
      { id: 12, organizationId: 'cuulong-aqua', code: 'DEPT-QA', name: 'Phòng QA/HACCP', active: true },
      { id: 90, organizationId: 'cuulong-agro', code: 'DEPT-AGRO', name: 'Nông sản Agro', active: true },
    ],
    employees: [
      { id: 20, organizationId: 'cuulong-aqua', code: 'CLAQ-DRV-001', email: 'driver1.aqua@cuulong.local', name: 'Tài xế 1', userId: 120, departmentId: 10, active: true },
      { id: 21, organizationId: 'cuulong-aqua', code: 'CLAQ-SLS-001', email: 'sales1.aqua@cuulong.local', name: 'Sales 1', userId: 121, departmentId: 10, active: true },
      { id: 22, organizationId: 'cuulong-aqua', code: 'CLAQ-OTE-001', email: 'ot1.aqua@cuulong.local', name: 'OT 1', userId: 122, departmentId: 11, active: true },
      { id: 23, organizationId: 'cuulong-aqua', code: 'CLAQ-QAM-001', email: 'qa.mgr.aqua@cuulong.local', name: 'QA Mgr', userId: 123, departmentId: 12, active: true },
      { id: 24, organizationId: 'cuulong-aqua', code: 'CLAQ-FIN-001', email: 'fin1.aqua@cuulong.local', name: 'Fin 1', userId: 124, departmentId: null, active: true },
      { id: 25, organizationId: 'cuulong-aqua', code: 'CLAQ-DIR-001', email: 'director.aqua@cuulong.local', name: 'Director', userId: 125, departmentId: 12, active: true },
      { id: 91, organizationId: 'cuulong-agro', code: 'CLAG-DRV-001', email: 'driver1.agro@cuulong.local', name: 'Agro Driver', userId: 191, departmentId: 90, active: true },
    ],
    locations: [
      { id: 30, organizationId: 'cuulong-aqua', code: 'LOC-AQ-CT-PLANT', name: 'Kho lạnh Trà Nóc CT', kind: 'warehouse', departmentId: null },
      { id: 92, organizationId: 'cuulong-agro', code: 'LOC-AG-TG-PLANT', name: 'Kho Mỹ Tho', kind: 'warehouse', departmentId: 90 },
    ],
    assets: [
      { id: 40, organizationId: 'cuulong-aqua', code: 'CHILLER-CT-IQF-02', name: 'Máy nén IQF-02', kind: 'cold-chiller', locationId: null, departmentId: null, custodianId: null },
      { id: 93, organizationId: 'cuulong-agro', code: 'CHILLER-AG-MT-01', name: 'Máy nén Agro', kind: 'cold-chiller', locationId: 92, departmentId: 90, custodianId: 91 },
    ],
    iotDevices: [
      { id: 50, organizationId: 'cuulong-aqua', deviceKey: 'dev-aq-01', assetId: null, assetEntityId: null },
      { id: 94, organizationId: 'cuulong-agro', deviceKey: 'dev-ag-01', assetId: null, assetEntityId: null },
    ],
    stockLots: [
      // Hold lot MUST be skipped when linking order lines!
      { id: 60, organizationId: 'cuulong-aqua', lotCode: 'LOT-HOLD', sku: 'SKU-AQ-1', status: 'hold_mkt', active: true, expiryDate: '2027-01-01T00:00:00Z', warehouseLocationId: null, assetEntityId: null },
      { id: 61, organizationId: 'cuulong-aqua', lotCode: 'LOT-AVAIL-1', sku: 'SKU-AQ-1', status: 'available', active: true, expiryDate: '2027-06-01T00:00:00Z', warehouseLocationId: 30, assetEntityId: 'urn:ngsi-ld:Asset:cuulong-aqua:native:40' },
      { id: 95, organizationId: 'cuulong-agro', lotCode: 'LOT-AGRO-1', sku: 'SKU-AQ-1', status: 'available', active: true, expiryDate: '2027-01-01T00:00:00Z', warehouseLocationId: 92, assetEntityId: 'urn:ngsi-ld:Asset:cuulong-agro:native:93' },
    ],
    orders: [
      { id: 70, organizationId: 'cuulong-aqua', code: 'ORD-AQ-1', requesterId: null, assigneeId: null, departmentId: null },
    ],
    orderLines: [
      { id: 80, organizationId: 'cuulong-aqua', orderId: null, orderCode: 'ORD-AQ-1', lineNo: 1, sku: 'SKU-AQ-1', requestedQty: 50, allocatedQty: 0, status: 'delivered', lotId: null, lotCode: null },
      { id: 81, organizationId: 'cuulong-aqua', orderId: 70, orderCode: 'ORD-AQ-1', lineNo: 2, sku: 'SKU-UNKNOWN', requestedQty: 10, allocatedQty: 0, status: 'pending', lotId: null, lotCode: null },
    ],
    epods: [
      { id: 100, organizationId: 'cuulong-aqua', orderId: null, orderCode: 'ORD-AQ-1', driverUserId: 1, driverEmployeeId: null },
    ],
    chatter: [
      { id: 110, organizationId: 'cuulong-aqua', targetCollection: 'latticeOrders', targetRecordId: 70, authorUserId: 1, authorEmployeeId: null, authorName: 'nocobase', body: '[Thread 1 — Sales -> QA & Kho] check' },
    ],
    approvalRequests: [
      { id: 120, organizationId: 'cuulong-aqua', status: 'pending', targetCollection: 'latticeCustomPartnerClaims', targetRecordId: 150, requesterUserId: 1, requesterEmployeeId: null, finalDecisionByUserId: null },
      { id: 121, organizationId: 'cuulong-aqua', status: 'approved', targetCollection: 'latticeCustomPartnerClaims', targetRecordId: 150, requesterUserId: 1, requesterEmployeeId: null, finalDecisionByUserId: null, stagesStateJson: [{ decisions: [{ decidedByUserId: 125, decidedByUsername: 'director.aqua' }] }] },
    ],
    incidentCases: [
      { id: 130, organizationId: 'cuulong-aqua', code: 'INC-AQ-001', assetId: null, assetEntityId: 'lot:LOT-HOLD', notificationId: null },
    ],
    requests: [
      { id: 140, organizationId: 'cuulong-aqua', code: 'REQ-AQ-001', requesterId: null, assigneeId: null, departmentId: null },
    ],
    serviceTickets: [
      { id: 141, organizationId: 'cuulong-aqua', code: 'SRV-AQ-001', requesterId: 20, assigneeId: null, departmentId: null },
    ],
    suppliers: [
      { id: 145, organizationId: 'cuulong-aqua', code: 'SUP-COLD-01', supplierType: 'cold_parts_vendor' },
    ],
    buyers: [
      { id: 146, organizationId: 'cuulong-aqua', code: 'BUY-EU-01', contactEmail: 'buyer@eu.invalid' },
    ],
    exportContracts: [
      { id: 147, organizationId: 'cuulong-aqua', contractCode: 'EXP-AQ-001', buyerId: 146 },
    ],
    workOrders: [
      { id: 148, organizationId: 'cuulong-aqua', workOrderCode: 'WO-AQ-001', deviceKey: 'CHILLER-CT-IQF-02', assetId: null, assigneeId: null, supplierId: null },
    ],
    partnerClaims: [
      { id: 150, organizationId: 'cuulong-aqua', claimCode: 'CLM-AQ-001', partnerCode: 'BUY-EU-01', lotCode: 'LOT-HOLD', assetId: null, orionEntityId: null, sourceRecordId: null, sourceCollection: null, buyerId: null, exportContractId: null, externalExecutionId: null },
    ],
    invoices: [
      { id: 160, organizationId: 'cuulong-aqua', invoiceCode: 'INV-AR-1', invoiceType: 'AR_EXPORT', exportContractId: null, workOrderId: null, supplierId: null, ownerId: null },
      { id: 161, organizationId: 'cuulong-aqua', invoiceCode: 'INV-AP-1', invoiceType: 'AP_CMMS', exportContractId: null, workOrderId: null, supplierId: null, ownerId: null },
      { id: 162, organizationId: 'cuulong-aqua', invoiceCode: 'INV-AP-2', invoiceType: 'AP_FARMER', exportContractId: null, workOrderId: null, supplierId: null, ownerId: null },
    ],
    paraDocuments: [
      { id: 170, organizationId: 'cuulong-aqua', code: 'SOP-HACCP-COLD-EXCURSION-01', tags: 'haccp,excursion', departmentId: null, ownerId: null, relatedCollection: null, relatedRecordId: null },
    ],
    notifications: [
      { id: 180, organizationId: 'cuulong-aqua', category: 'alarm', title: 'Alert INC-AQ-001', body: 'Excursion' },
    ],
  };
}

test('planOrganizationFkBackfills resolves all missing FKs strictly within the target organizationId', () => {
  const snapshot = makeRichCrossTenantSnapshot();
  const patches = planOrganizationFkBackfills('cuulong-aqua', snapshot);

  const byColAndId = new Map(patches.map((p) => [`${p.collection}:${p.id}`, p.values]));

  // Verify zero cross-org IDs leaked into cuulong-aqua patches
  const agroIds = new Set([90, 91, 92, 93, 94, 95, 191]);
  for (const p of patches) {
    assert.equal(p.organizationId, 'cuulong-aqua');
    for (const [k, v] of Object.entries(p.values)) {
      if (k.endsWith('Id') && typeof v === 'number') {
        assert.equal(agroIds.has(v), false, `Cross-tenant leak detected on ${p.collection}#${p.id}.${k}=${v}`);
      }
      if (typeof v === 'string' && v.includes('urn:ngsi-ld:Asset:')) {
        assert.ok(v.includes(':cuulong-aqua:'), `Cross-tenant URN leak on ${p.collection}#${p.id}.${k}=${v}`);
      }
    }
  }

  // Employees, Locations, Assets, IoT Devices, StockLots
  assert.equal(byColAndId.get('latticeEmployees:24')?.departmentId, 10);
  assert.equal(byColAndId.get('latticeLocations:30')?.departmentId, 10);
  assert.deepEqual(byColAndId.get('latticeAssets:40'), { locationId: 30, departmentId: 10, custodianId: 22 });
  assert.deepEqual(byColAndId.get('latticeIotDevices:50'), { assetId: 40, assetEntityId: 'urn:ngsi-ld:Asset:cuulong-aqua:native:40' });
  assert.deepEqual(byColAndId.get('latticeStockLots:60'), {
    warehouseLocationId: 30,
    warehouseCode: 'LOC-AQ-CT-PLANT',
    assetEntityId: 'urn:ngsi-ld:Asset:cuulong-aqua:native:40',
  });

  // OrderLines MUST skip hold_mkt LOT-HOLD (id=60) and pick LOT-AVAIL-1 (id=61)
  assert.deepEqual(byColAndId.get('latticeOrderLines:80'), {
    orderId: 70,
    lotId: 61,
    lotCode: 'LOT-AVAIL-1',
    allocatedQty: 50,
  });
  assert.deepEqual(byColAndId.get('latticeOrderLines:81'), {
    lotId: 61,
    lotCode: 'LOT-AVAIL-1',
  });

  // ePODs, Chatter, ApprovalRequests (pending keeps finalDecisionByUserId null; approved fills it!)
  const epodPatch = byColAndId.get('latticeEpodRecords:100');
  assert.equal(epodPatch?.orderId, 70);
  assert.equal(epodPatch?.driverEmployeeId, 20);
  assert.equal(epodPatch?.driverUserId, 120);

  const chatterPatch = byColAndId.get('latticeRecordChatter:110');
  assert.equal(chatterPatch?.authorEmployeeId, 21);
  assert.equal(chatterPatch?.authorUserId, 121);

  const pendingApr = byColAndId.get('latticeApprovalRequests:120');
  assert.equal(pendingApr?.requesterEmployeeId, 23);
  assert.equal(pendingApr?.requesterUserId, 123);
  assert.equal(pendingApr?.finalDecisionByUserId, undefined, 'Pending approval must NOT populate finalDecisionByUserId');

  const approvedApr = byColAndId.get('latticeApprovalRequests:121');
  assert.equal(approvedApr?.requesterEmployeeId, 23);
  assert.equal(approvedApr?.finalDecisionByUserId, 125);

  // IncidentCases, Requests, ServiceTickets, WorkOrders, PartnerClaims
  assert.deepEqual(byColAndId.get('latticeIncidentCases:130'), { assetId: 40, notificationId: '180' });
  assert.ok(byColAndId.get('latticeRequests:140')?.requesterId && byColAndId.get('latticeRequests:140')?.assigneeId && byColAndId.get('latticeRequests:140')?.departmentId);
  assert.ok(byColAndId.get('latticeServiceTickets:141')?.assigneeId && byColAndId.get('latticeServiceTickets:141')?.departmentId);
  assert.deepEqual(byColAndId.get('latticeCustomWorkOrders:148'), { assetId: 40, assigneeId: 22, supplierId: 145 });
  assert.deepEqual(byColAndId.get('latticeCustomPartnerClaims:150'), {
    sourceRecordId: 130,
    sourceCollection: 'latticeIncidentCases',
    assetId: 40,
    orionEntityId: 'urn:ngsi-ld:Asset:cuulong-aqua:native:40',
    buyerId: 146,
    exportContractId: 147,
    externalExecutionId: 'exec-cuulong-aqua-clm-aq-001',
  });

  // Polymorphic Invoices preserve subtype exclusivity
  assert.deepEqual(byColAndId.get('latticeCustomInvoices:160'), { ownerId: 24, exportContractId: 147 });
  assert.deepEqual(byColAndId.get('latticeCustomInvoices:161'), { ownerId: 24, workOrderId: 148, supplierId: 145 });
  assert.deepEqual(byColAndId.get('latticeCustomInvoices:162'), { ownerId: 24, supplierId: 145 });

  // P.A.R.A. Documents
  assert.deepEqual(byColAndId.get('latticeParaDocuments:170'), {
    departmentId: 10,
    ownerId: 23,
    relatedCollection: 'latticeIncidentCases',
    relatedRecordId: '130',
  });
});

test('backfillOrganizationForeignKeys executes updates via API and is 100% idempotent on second pass', async () => {
  const snapshot = makeRichCrossTenantSnapshot();
  const tableMap = new Map([
    ['latticeDepartments', snapshot.departments],
    ['latticeEmployees', snapshot.employees],
    ['latticeLocations', snapshot.locations],
    ['latticeAssets', snapshot.assets],
    ['latticeIotDevices', snapshot.iotDevices],
    ['latticeStockLots', snapshot.stockLots],
    ['latticeOrders', snapshot.orders],
    ['latticeOrderLines', snapshot.orderLines],
    ['latticeEpodRecords', snapshot.epods],
    ['latticeRecordChatter', snapshot.chatter],
    ['latticeApprovalRequests', snapshot.approvalRequests],
    ['latticeIncidentCases', snapshot.incidentCases],
    ['latticeRequests', snapshot.requests],
    ['latticeServiceTickets', snapshot.serviceTickets],
    ['latticeCustomWorkOrders', snapshot.workOrders],
    ['latticeCustomPartnerClaims', snapshot.partnerClaims],
    ['latticeCustomInvoices', snapshot.invoices],
    ['latticeCustomSuppliers', snapshot.suppliers],
    ['latticeCustomBuyers', snapshot.buyers],
    ['latticeCustomExportContracts', snapshot.exportContracts],
    ['latticeParaDocuments', snapshot.paraDocuments],
    ['latticeNotifications', snapshot.notifications],
  ]);

  let updateCalls = 0;
  const mockApi = async (path, opts = {}) => {
    const [resourceAndAction, queryString = ''] = path.split('?');
    const [col, action] = resourceAndAction.split(':');
    const qs = new URLSearchParams(queryString);
    const rows = tableMap.get(col) || [];
    if (action === 'list') {
      const filter = JSON.parse(qs.get('filter') || '{}');
      return rows.filter((r) => !filter.organizationId || r.organizationId === filter.organizationId);
    }
    if (action === 'update') {
      const tk = Number(qs.get('filterByTk'));
      const row = rows.find((r) => Number(r.id) === tk);
      assert.ok(row, `Update target ${col}#${tk} not found`);
      Object.assign(row, opts.values);
      updateCalls += 1;
      return row;
    }
    throw new Error(`Unexpected API call: ${path}`);
  };

  // Pass 1: populates all missing FKs
  const res1 = await backfillOrganizationForeignKeys(mockApi, 'cuulong-aqua', { concurrency: 4 });
  assert.equal(res1.skippedMock, 0);
  assert.ok(res1.totalPatched >= 15, `Expected >= 15 patched records, got ${res1.totalPatched}`);
  assert.equal(updateCalls, res1.totalPatched);

  // Pass 2: strictly 0 updates!
  updateCalls = 0;
  const res2 = await backfillOrganizationForeignKeys(mockApi, 'cuulong-aqua', { concurrency: 4 });
  assert.equal(res2.plannedPatches, 0);
  assert.equal(res2.totalPatched, 0);
  assert.equal(updateCalls, 0);
});

test('makeFkPatchPostCheck patches only missing FK fields and is idempotent', async () => {
  const calls = [];
  const mockApi = async (path, opts) => {
    calls.push({ path, opts });
    return { id: 42, ...opts.values };
  };
  const postCheck = makeFkPatchPostCheck(mockApi, 'latticeAssets', ['locationId', 'departmentId', 'custodianId']);

  // Existing row missing locationId & custodianId
  const patched = await postCheck(
    { id: 42, locationId: null, departmentId: 11, custodianId: undefined },
    { locationId: 30, departmentId: 11, custodianId: 22 },
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].opts.values, { locationId: 30, custodianId: 22 });
  assert.equal(patched.locationId, 30);
  assert.equal(patched.custodianId, 22);

  // Already-complete row -> 0 calls
  const sameRow = { id: 42, locationId: 30, departmentId: 11, custodianId: 22 };
  const untouched = await postCheck(sameRow, { locationId: 30, departmentId: 11, custodianId: 22 });
  assert.equal(untouched, sameRow);
  assert.equal(calls.length, 1);
});

test('owned files preserve Apache-2.0 header and zero banned automation strings', () => {
  const forbidden = ['n', '8', 'n'].join('');
  for (const p of [SEEDER_PATH, TEST_FILE_PATH]) {
    const content = readFileSync(p, 'utf8');
    assert.ok(content.includes('SPDX-License-Identifier: Apache-2.0'), `Missing Apache-2.0 header in ${p}`);
    assert.ok(content.includes('CTU-OpenPaw'), `Missing CTU-OpenPaw attribution in ${p}`);
    assert.equal(content.toLowerCase().includes(forbidden), false, `Forbidden string found in ${p}`);
  }
});
