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

function makeTestDb(store, collectionSchemas = {}) {
  let seq = 1000;
  return {
    hasCollection: (n) => Object.prototype.hasOwnProperty.call(store, n),
    getCollection: (n) => {
      const fields = collectionSchemas[n];
      if (!fields) return null;
      return {
        name: n,
        fields: new Map(fields.map((f) => [f.name, f])),
        getField: (fname) => fields.find((f) => f.name === fname) || null,
        getFields: () => fields,
      };
    },
    sequelize: { transaction: async (fn) => fn({}) },
    getRepository: (name) => {
      const arr = store[name];
      if (!arr) return null;
      return {
        find: async ({ filter = {}, limit = 50, offset = 0 } = {}) =>
          arr.filter((r) => matchFilter(r, filter)).slice(offset, offset + limit).map(makeRow),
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
      };
    },
  };
}

test('ai-export-store enforces opaque token binding, 403/404, TTL expiry, LRU maxEntries, maxBytes, and safe markdown preview', () => {
  const {
    storeExportArtifact,
    getExportArtifact,
    buildMarkdownPreview,
    resetExportStoreForTest,
  } = require(path.join(PLUGIN_ROOT, 'src/server/ai-export-store'));

  resetExportStoreForTest();

  // 1. Valid store & retrieval
  const csvBuf = Buffer.from('\uFEFF"id","code"\r\n"1","ORD-001"\r\n', 'utf8');
  const { token, expiresAt } = storeExportArtifact({
    buffer: csvBuf,
    filename: 'latticeOrders-cuulong-aqua.csv',
    mimeType: 'text/csv; charset=utf-8',
    sha256: 'abc123',
    userId: 10,
    organizationId: 'cuulong-aqua',
  });
  assert.ok(typeof token === 'string' && token.length >= 32);
  assert.ok(expiresAt);

  const fetched = getExportArtifact(token, { currentUserId: 10 });
  assert.equal(fetched.filename, 'latticeOrders-cuulong-aqua.csv');
  assert.equal(Buffer.compare(fetched.buffer, csvBuf), 0);

  // 2. Cross-user retrieval -> 403 EXPORT_TOKEN_FORBIDDEN
  assert.throws(
    () => getExportArtifact(token, { currentUserId: 99 }),
    (err) => err.status === 403 && err.code === 'EXPORT_TOKEN_FORBIDDEN',
  );

  // 3. Unknown / expired token -> 404 EXPORT_TOKEN_NOT_FOUND
  assert.throws(
    () => getExportArtifact('non-existent-token', { currentUserId: 10 }),
    (err) => err.status === 404 && err.code === 'EXPORT_TOKEN_NOT_FOUND',
  );

  const { token: shortToken } = storeExportArtifact(
    {
      buffer: Buffer.from('a'),
      filename: 'short.csv',
      mimeType: 'text/csv',
      sha256: 's',
      userId: 10,
      organizationId: 'cuulong-aqua',
    },
    { ttlMs: 50, now: 1000 },
  );
  assert.throws(
    () => getExportArtifact(shortToken, { currentUserId: 10, now: 1060 }),
    (err) => err.status === 404 && err.code === 'EXPORT_TOKEN_NOT_FOUND',
  );

  // 4. LRU eviction beyond maxEntries
  resetExportStoreForTest();
  const t1 = storeExportArtifact({ buffer: Buffer.from('1'), filename: '1.csv', mimeType: 'text/csv', sha256: '1', userId: 1, organizationId: 'org' }, { maxEntries: 3 }).token;
  const t2 = storeExportArtifact({ buffer: Buffer.from('2'), filename: '2.csv', mimeType: 'text/csv', sha256: '2', userId: 1, organizationId: 'org' }, { maxEntries: 3 }).token;
  const t3 = storeExportArtifact({ buffer: Buffer.from('3'), filename: '3.csv', mimeType: 'text/csv', sha256: '3', userId: 1, organizationId: 'org' }, { maxEntries: 3 }).token;
  // Touch t1 so t2 becomes least-recently-used
  getExportArtifact(t1, { currentUserId: 1 });
  const t4 = storeExportArtifact({ buffer: Buffer.from('4'), filename: '4.csv', mimeType: 'text/csv', sha256: '4', userId: 1, organizationId: 'org' }, { maxEntries: 3 }).token;
  assert.ok(getExportArtifact(t1, { currentUserId: 1 }));
  assert.ok(getExportArtifact(t3, { currentUserId: 1 }));
  assert.ok(getExportArtifact(t4, { currentUserId: 1 }));
  assert.throws(
    () => getExportArtifact(t2, { currentUserId: 1 }),
    (err) => err.status === 404 && err.code === 'EXPORT_TOKEN_NOT_FOUND',
  );

  // 5. maxBytes cap
  assert.throws(
    () => storeExportArtifact(
      { buffer: Buffer.alloc(1024), filename: 'big.csv', mimeType: 'text/csv', sha256: 'big', userId: 1, organizationId: 'org' },
      { maxBytes: 512 },
    ),
    (err) => err.code === 'EXPORT_ARTIFACT_TOO_LARGE' && (err.status === 413 || err.status === 400),
  );

  // 6. buildMarkdownPreview (max 5 rows, pipe-escaped)
  const preview = buildMarkdownPreview(
    ['code', 'note'],
    [
      { code: 'A1', note: 'hello | world\nline2' },
      { code: 'A2', note: '2' },
      { code: 'A3', note: '3' },
      { code: 'A4', note: '4' },
      { code: 'A5', note: '5' },
      { code: 'A6', note: 'should not appear' },
    ],
  );
  assert.ok(preview.includes('| code | note |'));
  assert.ok(preview.includes('hello \\| world line2'));
  assert.equal(preview.includes('A6'), false);
  assert.equal(preview.includes('should not appear'), false);
});

test('dxos_export_report exports csv/xlsx/pdf, enforces RBAC/RLS/ESS/redaction/filter-oracle, and streams via dxosAi:downloadExport', async () => {
  const { resetExportStoreForTest } = require(path.join(PLUGIN_ROOT, 'src/server/ai-export-store'));
  const { OPERATIONAL_TOOL_NAMES, createDxosTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-tools-core'));
  const { createDxosAiActions } = require(path.join(PLUGIN_ROOT, 'src/server/ai-resource'));

  resetExportStoreForTest();
  assert.ok(OPERATIONAL_TOOL_NAMES.includes('dxos_export_report'));

  const store = {
    roles: [
      { name: 'ldx_export_sales', allowConfigure: false, snippets: [] },
      { name: 'ldx_finance', allowConfigure: false, snippets: [] },
      { name: 'ldx_driver', allowConfigure: false, snippets: [] },
      { name: 'ldx_hr', allowConfigure: false, snippets: [] },
      { name: 'ldx_director', allowConfigure: false, snippets: [] },
      { name: 'ldx_auditor', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 10, roleName: 'ldx_export_sales' },
      { userId: 11, roleName: 'ldx_finance' },
      { userId: 12, roleName: 'ldx_driver' },
      { userId: 13, roleName: 'ldx_hr' },
      { userId: 14, roleName: 'ldx_director' },
      { userId: 15, roleName: 'ldx_auditor' },
    ],
    latticeEmployees: [
      { id: 101, userId: 10, organizationId: 'cuulong-aqua', active: true },
      { id: 102, userId: 11, organizationId: 'cuulong-aqua', active: true },
      { id: 103, userId: 12, organizationId: 'cuulong-aqua', active: true },
      { id: 104, userId: 13, organizationId: 'cuulong-aqua', active: true },
      { id: 105, userId: 14, organizationId: 'cuulong-aqua', active: true },
      { id: 106, userId: 15, organizationId: 'cuulong-aqua', active: true },
    ],
    latticeAiProfiles: [
      { id: 1, username: 'dxos-export-sales', organizationId: 'default', enabled: true, allowedRoles: ['ldx_export_sales'], toolPermissions: { dxos_export_report: 'ALLOW' } },
      { id: 2, username: 'dxos-hr-ess', organizationId: 'default', enabled: true, allowedRoles: ['ldx_driver', 'ldx_hr'], toolPermissions: { dxos_export_report: 'ALLOW' } },
      { id: 3, username: 'dxos-auditor', organizationId: 'default', enabled: true, allowedRoles: ['ldx_auditor', 'ldx_director'], toolPermissions: { dxos_export_report: 'ALLOW' } },
      { id: 4, username: 'dxos-finance', organizationId: 'default', enabled: true, allowedRoles: ['ldx_finance'], toolPermissions: { dxos_export_report: 'ALLOW' } },
    ],
    dataSourcesRolesResources: [
      { roleName: 'ldx_export_sales', name: 'latticeCustomExportContracts', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'export' }] },
      { roleName: 'ldx_export_sales', name: 'latticeCustomRecruitmentOpenings', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }] },
      { roleName: 'ldx_finance', name: 'latticeCustomExportContracts', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'export' }] },
      { roleName: 'ldx_driver', name: 'latticeCustomPayslips', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'export' }] },
      { roleName: 'ldx_director', name: 'latticeCustomExportContracts', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'export' }] },
      { roleName: 'ldx_auditor', name: 'latticeCustomExportContracts', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'export' }] },
    ],
    latticeCustomExportContracts: [
      { id: 1, organizationId: 'cuulong-aqua', code: 'EXP-CL-001', customer: 'Tokyo Seafood', unitCost: 4.5, grossMargin: 0.28 },
      { id: 2, organizationId: 'cuulong-agro', code: 'EXP-AG-001', customer: 'Other Org', unitCost: 3.1, grossMargin: 0.35 },
    ],
    latticeCustomRecruitmentOpenings: [
      { id: 1, organizationId: 'cuulong-aqua', code: 'JOB-01', title: 'QA Lead', salaryBandVnd: 35000000 },
    ],
    latticeCustomPayslips: [
      { id: 1, organizationId: 'cuulong-aqua', requesterId: 103, payslipCode: 'PAY-DRV-01', netPayVnd: 15000000 },
      { id: 2, organizationId: 'cuulong-aqua', requesterId: 999, payslipCode: 'PAY-OTHER-02', netPayVnd: 22000000 },
      { id: 3, organizationId: 'cuulong-agro', requesterId: 103, payslipCode: 'PAY-AGRO-03', netPayVnd: 18000000 },
    ],
    latticeIncidentCases: [
      { id: 1, organizationId: 'cuulong-aqua', code: 'INC-01', name: 'Cold alarm' },
    ],
    latticeAiAuditLogs: [],
    latticeAiQuotaUsage: [],
  };

  const schemas = {
    latticeCustomExportContracts: [
      { name: 'id', type: 'integer' },
      { name: 'organizationId', type: 'string' },
      { name: 'code', type: 'string' },
      { name: 'customer', type: 'string' },
      { name: 'unitCost', type: 'float' },
      { name: 'grossMargin', type: 'float' },
    ],
    latticeCustomRecruitmentOpenings: [
      { name: 'id', type: 'integer' },
      { name: 'organizationId', type: 'string' },
      { name: 'code', type: 'string' },
      { name: 'title', type: 'string' },
      { name: 'salaryBandVnd', type: 'integer' },
    ],
    latticeCustomPayslips: [
      { name: 'id', type: 'integer' },
      { name: 'organizationId', type: 'string' },
      { name: 'requesterId', type: 'integer' },
      { name: 'payslipCode', type: 'string' },
      { name: 'netPayVnd', type: 'integer' },
    ],
  };

  const db = makeTestDb(store, schemas);
  const exportTool = createDxosTools().find((t) => t.definition.name === 'dxos_export_report');
  assert.ok(exportTool, 'dxos_export_report must be registered in createDxosTools()');
  assert.equal(exportTool.defaultPermission, 'ALLOW');
  const actions = createDxosAiActions(db);

  const salesCtx = {
    db,
    state: { currentUser: { id: 10, username: 'sales1.aqua' }, currentRoles: ['ldx_export_sales'], currentRole: 'ldx_export_sales', dxosAiUsername: 'dxos-export-sales' },
  };
  const finCtx = {
    db,
    state: { currentUser: { id: 11, username: 'fin1.aqua' }, currentRoles: ['ldx_finance'], currentRole: 'ldx_finance', dxosAiUsername: 'dxos-finance' },
  };
  const drvCtx = {
    db,
    state: { currentUser: { id: 12, username: 'driver1.aqua' }, currentRoles: ['ldx_driver'], currentRole: 'ldx_driver', dxosAiUsername: 'dxos-hr-ess' },
  };
  const dirCtx = {
    db,
    state: { currentUser: { id: 14, username: 'director.aqua' }, currentRoles: ['ldx_director'], currentRole: 'ldx_director', dxosAiUsername: 'dxos-auditor' },
  };
  const audCtx = {
    db,
    state: { currentUser: { id: 15, username: 'auditor.aqua' }, currentRoles: ['ldx_auditor'], currentRole: 'ldx_auditor', dxosAiUsername: 'dxos-auditor' },
  };

  // 1. CSV export for sales: strips unitCost & grossMargin, keeps only cuulong-aqua rows
  const csvRes = await exportTool.invoke(salesCtx, { collection: 'latticeCustomExportContracts', format: 'csv' });
  assert.equal(csvRes.ok, true);
  assert.equal(csvRes.format, 'csv');
  assert.equal(csvRes.rowCount, 1);
  assert.equal(csvRes.columns.includes('unitCost'), false);
  assert.equal(csvRes.columns.includes('grossMargin'), false);
  assert.ok(csvRes.omittedColumns.includes('unitCost'));
  assert.ok(csvRes.omittedColumns.includes('grossMargin'));
  assert.match(csvRes.downloadUrl, /^\/api\/dxosAi:downloadExport\?token=/);
  assert.ok(csvRes.previewMarkdown.includes('EXP-CL-001'));
  assert.equal(csvRes.previewMarkdown.includes('EXP-AG-001'), false);

  const token = new URL(`http://localhost${csvRes.downloadUrl}`).searchParams.get('token');
  const dlHeaders = {};
  const dlCtx = {
    db,
    method: 'GET',
    query: { token },
    state: { currentUser: { id: 10, username: 'sales1.aqua' }, currentRoles: ['ldx_export_sales'] },
    set: (k, v) => { dlHeaders[k.toLowerCase()] = v; },
  };
  await actions.downloadExport(dlCtx, async () => {});
  assert.equal(Buffer.isBuffer(dlCtx.body), true);
  const csvText = dlCtx.body.toString('utf8');
  assert.ok(csvText.includes('EXP-CL-001'));
  assert.equal(csvText.includes('unitCost'), false);
  assert.equal(dlHeaders['cache-control'], 'private, no-store');
  assert.equal(dlHeaders['x-content-type-options'], 'nosniff');
  assert.match(dlHeaders['content-disposition'], /^attachment; filename="/);

  // Cross-user download blocked with 403
  await assert.rejects(
    () => actions.downloadExport({
      db,
      method: 'GET',
      query: { token },
      state: { currentUser: { id: 12, username: 'driver1.aqua' }, currentRoles: ['ldx_driver'] },
      set() {},
    }),
    (err) => err.status === 403 && err.code === 'EXPORT_TOKEN_FORBIDDEN',
  );

  // 2. XLSX & PDF formats
  const xlsxRes = await exportTool.invoke(finCtx, { collection: 'latticeCustomExportContracts', format: 'xlsx' });
  assert.equal(xlsxRes.ok, true);
  assert.equal(xlsxRes.format, 'xlsx');
  assert.ok(xlsxRes.columns.includes('unitCost'));
  assert.ok(xlsxRes.columns.includes('grossMargin'));
  const xlsxTok = new URL(`http://localhost${xlsxRes.downloadUrl}`).searchParams.get('token');
  const xlsxDl = { db, method: 'GET', query: { token: xlsxTok }, state: { currentUser: { id: 11 } }, set() {} };
  await actions.downloadExport(xlsxDl, async () => {});
  assert.equal(xlsxDl.body.subarray(0, 2).toString('latin1'), 'PK');

  const pdfRes = await exportTool.invoke(finCtx, { collection: 'latticeCustomExportContracts', format: 'pdf', title: 'Báo cáo Hợp đồng' });
  assert.equal(pdfRes.ok, true);
  assert.equal(pdfRes.format, 'pdf');
  assert.ok(pdfRes.previewMarkdown.includes('EXP-CL-001'));
  const pdfTok = new URL(`http://localhost${pdfRes.downloadUrl}`).searchParams.get('token');
  const pdfDl = { db, method: 'GET', query: { token: pdfTok }, state: { currentUser: { id: 11 } }, set() {} };
  await actions.downloadExport(pdfDl, async () => {});
  assert.equal(pdfDl.body.subarray(0, 4).toString('latin1'), '%PDF');

  // 3. Unauthorized collection (ldx_driver on latticeIncidentCases) -> 403
  await assert.rejects(
    () => exportTool.invoke(drvCtx, { collection: 'latticeIncidentCases', format: 'csv' }),
    (err) => err.status === 403,
  );

  // 4. Filter-oracle on salaryBandVnd for non-HR role -> 403
  await assert.rejects(
    () => exportTool.invoke(salesCtx, { collection: 'latticeCustomRecruitmentOpenings', format: 'csv', filter: { salaryBandVnd: { $gt: 1 } } }),
    (err) => err.status === 403,
  );

  // Filter-oracle on unitCost for ldx_export_sales -> 403
  await assert.rejects(
    () => exportTool.invoke(salesCtx, { collection: 'latticeCustomExportContracts', format: 'csv', filter: { unitCost: { $gt: 1 } } }),
    (err) => err.status === 403,
  );

  // 5. ESS own-scope on latticeCustomPayslips for ldx_driver
  const essRes = await exportTool.invoke(drvCtx, { collection: 'latticeCustomPayslips', format: 'csv' });
  assert.equal(essRes.rowCount, 1);
  assert.ok(essRes.previewMarkdown.includes('PAY-DRV-01'));
  assert.equal(essRes.previewMarkdown.includes('PAY-OTHER-02'), false);
  assert.equal(essRes.previewMarkdown.includes('PAY-AGRO-03'), false);

  // 6. Read-only roles ldx_director & ldx_auditor allowed to export authorized collections
  const dirExport = await exportTool.invoke(dirCtx, { collection: 'latticeCustomExportContracts', format: 'csv' });
  assert.equal(dirExport.ok, true);
  assert.equal(dirExport.rowCount, 1);
  const audExport = await exportTool.invoke(audCtx, { collection: 'latticeCustomExportContracts', format: 'csv' });
  assert.equal(audExport.ok, true);
  assert.equal(audExport.rowCount, 1);

  // 7. Audit log recorded for dxos_export_report
  assert.ok(store.latticeAiAuditLogs.some((l) => l.toolName === 'dxos_export_report' && l.status === 'allowed'));
});

test('dxos_execute_record_action supports submit/cancel via HITL, blocks ldx_director & ldx_auditor with 403, and handles vouchers + custom collections', async () => {
  const { createDxosTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-tools-core'));
  const { createDxosAiActions } = require(path.join(PLUGIN_ROOT, 'src/server/ai-resource'));

  const store = {
    roles: [
      { name: 'ldx_employee', allowConfigure: false, snippets: [] },
      { name: 'ldx_manager', allowConfigure: false, snippets: [] },
      { name: 'ldx_director', allowConfigure: false, snippets: [] },
      { name: 'ldx_auditor', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 10, roleName: 'ldx_employee' },
      { userId: 20, roleName: 'ldx_manager' },
      { userId: 30, roleName: 'ldx_director' },
      { userId: 40, roleName: 'ldx_auditor' },
    ],
    latticeEmployees: [
      { id: 101, userId: 10, organizationId: 'cuulong-aqua', active: true },
      { id: 102, userId: 20, organizationId: 'cuulong-aqua', active: true },
      { id: 103, userId: 30, organizationId: 'cuulong-aqua', active: true },
      { id: 104, userId: 40, organizationId: 'cuulong-aqua', active: true },
    ],
    latticeAiProfiles: [
      { id: 1, username: 'dxos-procurement', organizationId: 'default', enabled: true, allowedRoles: ['ldx_employee', 'ldx_manager'], toolPermissions: { dxos_execute_record_action: 'ASK' } },
      { id: 2, username: 'dxos-auditor', organizationId: 'default', enabled: true, allowedRoles: ['ldx_director', 'ldx_auditor'], toolPermissions: { dxos_execute_record_action: 'ASK' } },
    ],
    dataSourcesRolesResources: [
      { roleName: 'ldx_employee', name: 'latticeRequests', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'create' }, { name: 'update' }] },
      { roleName: 'ldx_employee', name: 'latticeCustomLeaveRequests', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'create' }, { name: 'update' }] },
      // Even if ACL had view/update, ldx_director & ldx_auditor MUST be blocked with 403
      { roleName: 'ldx_director', name: 'latticeRequests', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }, { name: 'update' }] },
      { roleName: 'ldx_auditor', name: 'latticeRequests', dataSourceKey: 'main', usingActionsConfig: true, actions: [{ name: 'view' }] },
    ],
    latticeRequests: [
      { id: 1, organizationId: 'cuulong-aqua', code: 'REQ-001', name: 'Mua vật tư', requesterId: 101, status: 'draft', version: 1 },
    ],
    latticeCustomLeaveRequests: [
      { id: 5, organizationId: 'cuulong-aqua', code: 'LEV-005', reason: 'Nghỉ phép', requesterId: 101, status: 'draft', version: 1 },
    ],
    latticeAiApprovalQueue: [],
    latticeNotifications: [],
    latticeRecordChatter: [],
    latticeCryptoLedger: [],
    latticeEventBus: [],
    latticeAiAuditLogs: [],
    latticeAiQuotaUsage: [],
  };

  const db = makeTestDb(store);
  const execTool = createDxosTools().find((t) => t.definition.name === 'dxos_execute_record_action');
  const actions = createDxosAiActions(db);

  const empCtx = { db, state: { currentUser: { id: 10, username: 'emp1' }, currentRoles: ['ldx_employee'], currentRole: 'ldx_employee', dxosAiUsername: 'dxos-procurement' } };
  const dirCtx = { db, state: { currentUser: { id: 30, username: 'dir1' }, currentRoles: ['ldx_director'], currentRole: 'ldx_director', dxosAiUsername: 'dxos-auditor' } };
  const audCtx = { db, state: { currentUser: { id: 40, username: 'aud1' }, currentRoles: ['ldx_auditor'], currentRole: 'ldx_auditor', dxosAiUsername: 'dxos-auditor' } };

  // 1. ldx_director and ldx_auditor blocked with 403 BEFORE enqueueing or executing
  await assert.rejects(
    () => execTool.invoke(dirCtx, { collection: 'latticeRequests', operation: 'submit', recordId: 1 }),
    (err) => err.status === 403,
  );
  await assert.rejects(
    () => execTool.invoke(audCtx, { collection: 'latticeRequests', operation: 'cancel', recordId: 1, cancelReason: 'Test' }),
    (err) => err.status === 403,
  );
  assert.equal(store.latticeAiApprovalQueue.length, 0);

  // 2. recordId required for submit/cancel
  await assert.rejects(
    () => execTool.invoke(empCtx, { collection: 'latticeRequests', operation: 'submit' }),
    (err) => err.status === 400 && err.code === 'RECORD_ID_REQUIRED',
  );

  // 3. Employee submits voucher -> ASK HITL queued -> Manager approves -> submitVoucher transitions draft -> submitted
  const submitPending = await execTool.invoke(empCtx, {
    collection: 'latticeRequests',
    operation: 'submit',
    recordId: 1,
  });
  assert.equal(submitPending.status, 'pending_approval');
  assert.equal(store.latticeRequests[0].status, 'draft');

  const mgrApprove1 = {
    db,
    method: 'POST',
    state: { currentUser: { id: 20, username: 'mgr1' }, currentRoles: ['ldx_manager'], currentRole: 'ldx_manager' },
    action: { params: { values: { approvalId: submitPending.approvalId, note: 'OK trình duyệt' } } },
  };
  await actions.approveAction(mgrApprove1, async () => {});
  assert.equal(mgrApprove1.body.status, 'executed');
  assert.equal(store.latticeRequests[0].status, 'submitted');

  // 4. Employee cancels submitted voucher (without explicit cancelReason -> uses safe default) -> HITL -> cancelVoucher transitions submitted -> cancelled
  const cancelPending = await execTool.invoke(empCtx, {
    collection: 'latticeRequests',
    operation: 'cancel',
    recordId: 1,
  });
  assert.equal(cancelPending.status, 'pending_approval');
  assert.equal(store.latticeRequests[0].status, 'submitted');

  const mgrApprove2 = {
    db,
    method: 'POST',
    state: { currentUser: { id: 20, username: 'mgr1' }, currentRoles: ['ldx_manager'], currentRole: 'ldx_manager' },
    action: { params: { values: { approvalId: cancelPending.approvalId, note: 'Đồng ý hủy' } } },
  };
  await actions.approveAction(mgrApprove2, async () => {});
  assert.equal(mgrApprove2.body.status, 'executed');
  assert.equal(store.latticeRequests[0].status, 'cancelled');

  // 5. Custom collection submit & cancel via HITL
  const customSubmitPending = await execTool.invoke(empCtx, {
    collection: 'latticeCustomLeaveRequests',
    operation: 'submit',
    recordId: 5,
  });
  assert.equal(customSubmitPending.status, 'pending_approval');
  await actions.approveAction({
    db,
    method: 'POST',
    state: { currentUser: { id: 20, username: 'mgr1' }, currentRoles: ['ldx_manager'], currentRole: 'ldx_manager' },
    action: { params: { values: { approvalId: customSubmitPending.approvalId, note: 'OK' } } },
  }, async () => {});
  assert.equal(store.latticeCustomLeaveRequests[0].status, 'submitted');

  const customCancelPending = await execTool.invoke(empCtx, {
    collection: 'latticeCustomLeaveRequests',
    operation: 'cancel',
    recordId: 5,
    cancelReason: 'Thay đổi kế hoạch nghỉ',
  });
  await actions.approveAction({
    db,
    method: 'POST',
    state: { currentUser: { id: 20, username: 'mgr1' }, currentRoles: ['ldx_manager'], currentRole: 'ldx_manager' },
    action: { params: { values: { approvalId: customCancelPending.approvalId, note: 'OK cancel' } } },
  }, async () => {});
  assert.equal(store.latticeCustomLeaveRequests[0].status, 'cancelled');
  assert.equal(store.latticeCustomLeaveRequests[0].cancelReason, 'Thay đổi kế hoạch nghỉ');
});

test('R3 Floating Switcher Pill Removal: PortalAgentLauncher never renders dxos-portal-ai-native-switcher-bar while keeping native drawer and fallback drawer functional', async () => {
  const { createPortalAgentLauncher } = require(path.join(PLUGIN_ROOT, 'src/client/portal-agent-launcher.js'));
  const origWin = global.window;
  const origDoc = global.document;
  const origFetch = global.fetch;

  const findNode = (node, pred) => {
    if (!node || typeof node !== 'object') return null;
    if (pred(node)) return node;
    const kids = Array.isArray(node.children) ? node.children.flat(Infinity) : [];
    for (const k of kids) {
      const hit = findNode(k, pred);
      if (hit) return hit;
    }
    return null;
  };

  try {
    global.window = { location: { pathname: '/p/services', href: 'http://localhost/p/services' }, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
    global.document = { visibilityState: 'visible', title: 'Services', querySelector: () => null, activeElement: null, addEventListener() {}, removeEventListener() {} };
    global.fetch = async () => ({ ok: true, json: async () => ({}) });

    const slots = [];
    let idx = 0;
    const React = {
      Fragment: 'Fragment',
      createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
      useState: (init) => {
        const i = idx++;
        if (!(i in slots)) slots[i] = typeof init === 'function' ? init() : init;
        return [slots[i], (v) => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }];
      },
      useEffect: (fn) => { fn?.(); },
      useRef: (init) => {
        const i = idx++;
        if (!(i in slots)) slots[i] = { current: init };
        return slots[i];
      },
      useMemo: (fn) => fn(),
      useCallback: (fn) => fn,
    };

    const triggered = [];
    const requestedUrls = [];
    const nativeApp = {
      flowEngine: { context: { ai: { async triggerTask(p) { triggered.push(p); } } } },
    };
    const mockApi = {
      auth: { getToken: () => 'tok-test' },
      getBaseURL: () => '/api/',
      request: async (req) => {
        requestedUrls.push({ url: req.url, params: req.params || null });
        if (req.url === 'dxosAi:portalAgents') {
          assert.ok(req.params?.portalSlug, 'portalSlug passed to dxosAi:portalAgents must never be empty');
          return {
            data: {
              data: {
                isAdmin: false,
                employees: [
                  { username: 'dxos-coordinator', nickname: 'Điều phối viên' },
                  { username: 'dxos-ops', nickname: 'Kho lạnh AI' },
                ],
              },
            },
          };
        }
        if (req.url === 'dxosAi:checkLlmHealth') return { data: { data: { ok: true, status: 200 } } };
        return { data: { data: {} } };
      },
    };

    const Launcher = createPortalAgentLauncher({ useAPIClient: () => mockApi }, React, {}, nativeApp);
    const renderTree = () => { idx = 0; return Launcher({}); };

    let tree = renderTree();
    await new Promise((r) => setTimeout(r, 15));
    tree = renderTree();

    const floatBtn = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-float-btn');
    assert.ok(floatBtn);
    await floatBtn.props.onClick({ stopPropagation() {} });
    tree = renderTree();

    assert.equal(triggered.length, 1, 'Native AI chat drawer must still be triggered');
    assert.equal(
      requestedUrls.some((r) => String(r.url || '').includes('aiEmployees')),
      false,
      'PortalAgentLauncher must never call /api/aiEmployees:list',
    );
    assert.equal(
      requestedUrls.some((r) => r.url === 'dxosAi:portalAgents' && r.params?.portalSlug === 'services'),
      true,
      'PortalAgentLauncher must fetch agents via dxosAi:portalAgents with non-empty portalSlug',
    );
    assert.equal(
      findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-native-switcher-bar'),
      null,
      'Floating native switcher pill must NOT be rendered',
    );

    // Also verify non-portal route does NOT fire dxosAi:portalAgents with empty portalSlug
    requestedUrls.length = 0;
    global.window.location.pathname = '/admin/settings/users-permissions';
    const slots2 = [];
    let idx2 = 0;
    const React2 = {
      ...React,
      useState: (init) => {
        const i = idx2++;
        if (!(i in slots2)) slots2[i] = typeof init === 'function' ? init() : init;
        return [slots2[i], (v) => { slots2[i] = typeof v === 'function' ? v(slots2[i]) : v; }];
      },
      useRef: (init) => {
        const i = idx2++;
        if (!(i in slots2)) slots2[i] = { current: init };
        return slots2[i];
      },
    };
    const NonPortalLauncher = createPortalAgentLauncher({ useAPIClient: () => mockApi }, React2, {}, nativeApp);
    idx2 = 0;
    NonPortalLauncher({});
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(requestedUrls.length, 0, 'Non-portal route must not call dxosAi:portalAgents with empty portalSlug');
  } finally {
    global.window = origWin;
    global.document = origDoc;
    global.fetch = origFetch;
  }
});
