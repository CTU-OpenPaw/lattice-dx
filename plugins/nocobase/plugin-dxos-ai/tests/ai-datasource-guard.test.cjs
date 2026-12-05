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

test('M1B: ESS_OWN_COLLECTIONS includes 9 collections (with latticeCustomItAssets) and SALARY_BAND_AUTHORIZED_ROLES is exact', () => {
  const {
    ESS_OWN_COLLECTIONS,
    SALARY_BAND_AUTHORIZED_ROLES,
    isFieldBlockedForRole,
    filterReferencesBlockedField,
  } = require(path.join(PLUGIN_ROOT, 'src/server/ai-datasource-guard.js'));

  assert.equal(ESS_OWN_COLLECTIONS.size, 9);
  for (const col of [
    'latticeCustomExpenseClaims',
    'latticeCustomPayslips',
    'latticeCustomInsuranceBenefits',
    'latticeCustomAttendanceShifts',
    'latticeCustomLeaveRequests',
    'latticeCustomWorkerSupport',
    'latticeCustomTrainingHse',
    'latticeCustomPersonalTrackers',
    'latticeCustomItAssets',
  ]) {
    assert.equal(ESS_OWN_COLLECTIONS.has(col), true, `Expected ${col} in ESS_OWN_COLLECTIONS`);
  }

  assert.deepEqual(
    [...SALARY_BAND_AUTHORIZED_ROLES].sort(),
    ['admin', 'ldx_admin', 'ldx_auditor', 'ldx_director', 'ldx_finance', 'ldx_hr', 'root'].sort(),
  );

  // Signature backwards compatibility + allowSalaryBand gating
  assert.equal(isFieldBlockedForRole('salaryBandVnd'), true);
  assert.equal(isFieldBlockedForRole('salaryBandVnd', { allowSalaryBand: false }), true);
  assert.equal(isFieldBlockedForRole('salaryBandVnd', { allowSalaryBand: true }), false);
  assert.equal(isFieldBlockedForRole('opening.salaryBandVnd', { allowSalaryBand: false }), true);
  assert.equal(isFieldBlockedForRole('opening.salaryBandVnd', { allowSalaryBand: true }), false);
  assert.equal(isFieldBlockedForRole('salaryBandVnd', { isRoot: true }), false);

  // Cost/margin fields remain independent from allowSalaryBand
  assert.equal(isFieldBlockedForRole('unitCost', { allowSalaryBand: true }), true);
  assert.equal(isFieldBlockedForRole('unitCost', { allowCostMargin: true }), false);

  // Filter oracle propagation
  assert.equal(filterReferencesBlockedField({ salaryBandVnd: { $gt: 15000000 } }, { allowSalaryBand: false }), true);
  assert.equal(filterReferencesBlockedField({ salaryBandVnd: { $gt: 15000000 } }, { allowSalaryBand: true }), false);
  assert.equal(
    filterReferencesBlockedField({ $and: [{ status: 'open' }, { 'opening.salaryBandVnd': { $eq: 30000000 } }] }, { allowSalaryBand: false }),
    true,
  );
  assert.equal(
    filterReferencesBlockedField({ $and: [{ status: 'open' }, { 'opening.salaryBandVnd': { $eq: 30000000 } }] }, { allowSalaryBand: true }),
    false,
  );
});

test('M1B: wrapInnerQuery gates salaryBandVnd by role and enforces ldx_it_admin split org-wide vs ESS own-only scopes', async () => {
  const {
    createAiConversationScopeMiddleware,
    patchAiContextDatasourceManager,
  } = require(path.join(PLUGIN_ROOT, 'src/server/ai-datasource-guard.js'));

  const store = {
    roles: [
      { name: 'root', allowConfigure: true, snippets: ['*'] },
      { name: 'ldx_admin', allowConfigure: false, snippets: [] },
      { name: 'ldx_hr', allowConfigure: false, snippets: [] },
      { name: 'ldx_finance', allowConfigure: false, snippets: [] },
      { name: 'ldx_director', allowConfigure: false, snippets: [] },
      { name: 'ldx_auditor', allowConfigure: false, snippets: [] },
      { name: 'ldx_it_admin', allowConfigure: false, snippets: [] },
      { name: 'ldx_pmo_lead', allowConfigure: false, snippets: [] },
      { name: 'ldx_plant_ops', allowConfigure: false, snippets: [] },
      { name: 'ldx_driver', allowConfigure: false, snippets: [] },
      { name: 'ldx_sourcing', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { userId: 1, roleName: 'ldx_admin' },
      { userId: 2, roleName: 'ldx_hr' },
      { userId: 3, roleName: 'ldx_finance' },
      { userId: 4, roleName: 'ldx_director' },
      { userId: 5, roleName: 'ldx_auditor' },
      { userId: 6, roleName: 'ldx_it_admin' },
      { userId: 7, roleName: 'ldx_pmo_lead' },
      { userId: 8, roleName: 'ldx_plant_ops' },
      { userId: 9, roleName: 'ldx_driver' },
      { userId: 10, roleName: 'ldx_sourcing' },
    ],
    latticeEmployees: [
      { id: 101, userId: 1, organizationId: 'cuulong-aqua', active: true },
      { id: 102, userId: 2, organizationId: 'cuulong-aqua', active: true },
      { id: 103, userId: 3, organizationId: 'cuulong-aqua', active: true },
      { id: 104, userId: 4, organizationId: 'cuulong-aqua', active: true },
      { id: 105, userId: 5, organizationId: 'cuulong-aqua', active: true },
      { id: 106, userId: 6, organizationId: 'cuulong-aqua', active: true },
      { id: 107, userId: 7, organizationId: 'cuulong-aqua', active: true },
      { id: 108, userId: 8, organizationId: 'cuulong-aqua', active: true },
      { id: 109, userId: 9, organizationId: 'cuulong-aqua', active: true },
      { id: 110, userId: 10, organizationId: 'cuulong-aqua', active: true },
    ],
    latticeCustomRecruitmentOpenings: [
      { id: 1, organizationId: 'cuulong-aqua', code: 'REC-CL-01', positionTitle: 'Kỹ sư Nuôi trồng', salaryBandVnd: 25000000 },
      { id: 2, organizationId: 'cuulong-agro', code: 'REC-AG-01', positionTitle: 'Kỹ sư Nông học', salaryBandVnd: 24000000 },
    ],
    latticeCustomItAssets: [
      { id: 1, organizationId: 'cuulong-aqua', code: 'AST-IT-01', assetName: 'Laptop IT', requesterId: 106, assigneeId: 106 },
      { id: 2, organizationId: 'cuulong-aqua', code: 'AST-DRV-01', assetName: 'GPS Xe tải', requesterId: 109, assigneeId: 106 },
      { id: 3, organizationId: 'cuulong-aqua', code: 'AST-SRC-01', assetName: 'Tablet Thu mua', requesterId: 110, assigneeId: 106 },
      { id: 4, organizationId: 'cuulong-agro', code: 'AST-AG-01', assetName: 'Laptop Agro', requesterId: 106, assigneeId: 106 },
    ],
    latticeCustomResourceBookings: [
      { id: 1, organizationId: 'cuulong-aqua', code: 'BK-01', title: 'Họp Giao ban', requesterId: 109, assigneeId: 106 },
      { id: 2, organizationId: 'cuulong-aqua', code: 'BK-02', title: 'Xe công tác', requesterId: 110, assigneeId: 102 },
      { id: 3, organizationId: 'cuulong-agro', code: 'BK-AG', title: 'Xe Agro', requesterId: 106, assigneeId: 106 },
    ],
    latticeServiceTickets: [
      { id: 1, organizationId: 'cuulong-aqua', code: 'SRV-01', name: 'Sửa máy in', requesterId: 109, assigneeId: 102 },
      { id: 2, organizationId: 'cuulong-aqua', code: 'SRV-02', name: 'Cấp VPN', requesterId: 110, assigneeId: 106 },
      { id: 3, organizationId: 'cuulong-agro', code: 'SRV-AG', name: 'Sửa mạng Agro', requesterId: 106, assigneeId: 106 },
    ],
    latticeCustomPayslips: [
      { id: 1, organizationId: 'cuulong-aqua', code: 'PAY-IT', requesterId: 106, netPayVnd: 22000000 },
      { id: 2, organizationId: 'cuulong-aqua', code: 'PAY-DRV', requesterId: 109, netPayVnd: 15000000 },
    ],
    latticeCustomInsuranceBenefits: [
      { id: 1, organizationId: 'cuulong-aqua', code: 'INS-IT', requesterId: 106, policyNo: 'BH-106' },
      { id: 2, organizationId: 'cuulong-aqua', code: 'INS-DRV', requesterId: 109, policyNo: 'BH-109' },
    ],
    dataSourcesRolesResources: [
      { roleName: 'ldx_it_admin', name: 'latticeServiceTickets', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_driver', name: 'latticeServiceTickets', dataSourceKey: 'main', actions: [{ name: 'view' }] },
      { roleName: 'ldx_it_admin', name: 'latticeCustomResourceBookings', dataSourceKey: 'main', actions: [{ name: 'view' }] },
    ],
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
    ['latticeCustomRecruitmentOpenings', makeCollectionDef('latticeCustomRecruitmentOpenings', ['id', 'organizationId', 'code', 'positionTitle', 'salaryBandVnd'])],
    ['latticeCustomItAssets', makeCollectionDef('latticeCustomItAssets', ['id', 'organizationId', 'code', 'assetName', 'requesterId', 'assigneeId'])],
    ['latticeCustomResourceBookings', makeCollectionDef('latticeCustomResourceBookings', ['id', 'organizationId', 'code', 'title', 'requesterId', 'assigneeId'])],
    ['latticeServiceTickets', makeCollectionDef('latticeServiceTickets', ['id', 'organizationId', 'code', 'name', 'requesterId', 'assigneeId'])],
    ['latticeCustomPayslips', makeCollectionDef('latticeCustomPayslips', ['id', 'organizationId', 'code', 'requesterId', 'netPayVnd'])],
    ['latticeCustomInsuranceBenefits', makeCollectionDef('latticeCustomInsuranceBenefits', ['id', 'organizationId', 'code', 'requesterId', 'policyNo'])],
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
  const scopeMw = createAiConversationScopeMiddleware(db);

  const runAs = async (userId, roleName, fn) => {
    const ctx = {
      path: '/api/aiConversations:sendMessages',
      db,
      headers: {},
      request: { headers: {} },
      state: { currentUser: { id: userId, username: `${roleName}.aqua` }, currentRoles: [roleName], currentRole: roleName },
      action: { resourceName: 'aiConversations', actionName: 'sendMessages', params: {} },
    };
    return scopeMw(ctx, () => fn(mgr));
  };

  // 1. Unauthorized roles cannot read or filter salaryBandVnd
  for (const [uid, role] of [[6, 'ldx_it_admin'], [7, 'ldx_pmo_lead'], [8, 'ldx_plant_ops']]) {
    const res = await runAs(uid, role, (m) => m.innerQuery({ db, state: {} }, {
      datasource: 'main',
      collectionName: 'latticeCustomRecruitmentOpenings',
    }));
    assert.equal(res.total, 1, `${role} sees only cuulong-aqua record`);
    assert.equal(res.records[0].some((c) => c.name === 'salaryBandVnd'), false, `${role} must have salaryBandVnd stripped`);

    const oracle = await runAs(uid, role, (m) => m.innerQuery({ db, state: {} }, {
      datasource: 'main',
      collectionName: 'latticeCustomRecruitmentOpenings',
      filter: { salaryBandVnd: { $gt: 1000000 } },
    }));
    assert.equal(oracle.total, 0, `${role} filter oracle on salaryBandVnd must return 0`);
  }

  // 2. Authorized roles can read and filter salaryBandVnd within cuulong-aqua
  for (const [uid, role] of [[2, 'ldx_hr'], [3, 'ldx_finance'], [4, 'ldx_director'], [5, 'ldx_auditor'], [1, 'ldx_admin']]) {
    const res = await runAs(uid, role, (m) => m.innerQuery({ db, state: {} }, {
      datasource: 'main',
      collectionName: 'latticeCustomRecruitmentOpenings',
      filter: { salaryBandVnd: { $gt: 1000000 } },
    }));
    assert.equal(res.total, 1, `${role} sees cuulong-aqua opening with salaryBandVnd filter`);
    assert.equal(res.records[0].find((c) => c.name === 'salaryBandVnd')?.value, 25000000);
  }

  // 3. latticeCustomItAssets ESS own scope vs ldx_it_admin & ldx_finance org-wide read
  const drvAssets = await runAs(9, 'ldx_driver', (m) => m.innerQuery({ db, state: {} }, {
    datasource: 'main',
    collectionName: 'latticeCustomItAssets',
  }));
  assert.deepEqual(
    drvAssets.records.map((r) => r.find((c) => c.name === 'code')?.value),
    ['AST-DRV-01'],
  );

  const srcAssets = await runAs(10, 'ldx_sourcing', (m) => m.innerQuery({ db, state: {} }, {
    datasource: 'main',
    collectionName: 'latticeCustomItAssets',
  }));
  assert.deepEqual(
    srcAssets.records.map((r) => r.find((c) => c.name === 'code')?.value),
    ['AST-SRC-01'],
  );

  for (const [uid, role] of [[6, 'ldx_it_admin'], [3, 'ldx_finance'], [2, 'ldx_hr']]) {
    const orgAssets = await runAs(uid, role, (m) => m.innerQuery({ db, state: {} }, {
      datasource: 'main',
      collectionName: 'latticeCustomItAssets',
    }));
    assert.equal(orgAssets.total, 3, `${role} must see all 3 cuulong-aqua IT assets`);
  }

  // 4. ldx_it_admin gets org-wide read on ResourceBookings & ServiceTickets, while ldx_driver stays own on ServiceTickets
  const itBookings = await runAs(6, 'ldx_it_admin', (m) => m.innerQuery({ db, state: {} }, {
    datasource: 'main',
    collectionName: 'latticeCustomResourceBookings',
  }));
  assert.equal(itBookings.total, 2);

  const itTickets = await runAs(6, 'ldx_it_admin', (m) => m.innerQuery({ db, state: {} }, {
    datasource: 'main',
    collectionName: 'latticeServiceTickets',
  }));
  assert.equal(itTickets.total, 2, 'ldx_it_admin must read all cuulong-aqua ServiceTickets');

  const drvTickets = await runAs(9, 'ldx_driver', (m) => m.innerQuery({ db, state: {} }, {
    datasource: 'main',
    collectionName: 'latticeServiceTickets',
  }));
  assert.equal(drvTickets.total, 1, 'ldx_driver must remain own-scoped on ServiceTickets');

  // 5. ldx_it_admin stays strictly own-only on Payslips & InsuranceBenefits
  const itPayslips = await runAs(6, 'ldx_it_admin', (m) => m.innerQuery({ db, state: {} }, {
    datasource: 'main',
    collectionName: 'latticeCustomPayslips',
  }));
  assert.deepEqual(
    itPayslips.records.map((r) => r.find((c) => c.name === 'code')?.value),
    ['PAY-IT'],
  );

  const itBenefits = await runAs(6, 'ldx_it_admin', (m) => m.innerQuery({ db, state: {} }, {
    datasource: 'main',
    collectionName: 'latticeCustomInsuranceBenefits',
  }));
  assert.deepEqual(
    itBenefits.records.map((r) => r.find((c) => c.name === 'code')?.value),
    ['INS-IT'],
  );
});
