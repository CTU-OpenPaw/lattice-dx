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
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  DXOS_DOMAIN_ALLOWLISTED_TARGETS,
  REGISTERED_DXOS_BLOCK_MODELS,
  assertLoopbackOrigin,
  buildGrantActionsSpec,
  buildMergedCockpitGridLayout,
  buildNocoBaseFieldPayload,
  loadBlueprint,
  parseProvisionArgs,
  provisionCuulongCore,
  provisionPortals,
  provisionSchema,
  validateBlueprint,
} from '../provision-cuulong-core.mjs';

const BLUEPRINT_PATH = fileURLToPath(new URL('../fixtures/cuulong-schema-portals-blueprint.json', import.meta.url));
const PROVISIONER_PATH = fileURLToPath(new URL('../provision-cuulong-core.mjs', import.meta.url));
const TEST_PATH = fileURLToPath(import.meta.url);
const CUSTOM_COLLECTION_RE = /^latticeCustom[A-Z][A-Za-z0-9]{1,40}$/;

const EXPECTED_TENANT_IDS = ['cuulong-aqua', 'cuulong-agro'];
const EXPECTED_DEPT_CODES = [
  'DEPT-FARM', 'DEPT-PLANT', 'DEPT-QA', 'DEPT-COLD',
  'DEPT-SALES', 'DEPT-HR', 'DEPT-FIN', 'DEPT-AUDIT',
];
const EXPECTED_ESS_COLLECTIONS = [
  'latticeCustomExpenseClaims',
  'latticeCustomPayslips',
  'latticeCustomInsuranceBenefits',
  'latticeCustomAttendanceShifts',
  'latticeCustomLeaveRequests',
  'latticeCustomWorkerSupport',
  'latticeCustomTrainingHse',
  'latticeCustomPersonalTrackers',
];
const EXPECTED_15_ROLES = [
  'ldx_farm_supervisor', 'ldx_sourcing', 'ldx_plant_ops', 'ldx_ot_engineer',
  'ldx_qa_inspector', 'ldx_qa_manager', 'ldx_warehouse', 'ldx_dispatcher',
  'ldx_driver', 'ldx_export_sales', 'ldx_hr', 'ldx_finance',
  'ldx_auditor', 'ldx_director', 'ldx_admin',
];
const EXPECTED_9_PORTALS = [
  ['my-hr', 11],
  ['sourcing', 6],
  ['production', 6],
  ['qa-haccp', 6],
  ['coldchain', 6],
  ['export-sales', 5],
  ['hr-hse', 5],
  ['finance', 4],
  ['executive', 3],
];

// ── 1. Blueprint Structural & Governance Contract Tests ────────────────────

test('blueprint defines 2 RLS tenants x 8 departments and passes full structural validation', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  const stats = validateBlueprint(bp);
  assert.deepEqual(stats, {
    tenants: 2,
    collections: 23,
    essCollections: 8,
    roles: 15,
    portals: 9,
    pages: 52,
  });
  assert.deepEqual(bp.tenants.map((t) => t.organizationId), EXPECTED_TENANT_IDS);
  for (const tenant of bp.tenants) {
    assert.deepEqual(tenant.departments.map((d) => d.code), EXPECTED_DEPT_CODES);
  }
});

test('blueprint 23 latticeCustom* collections match naming regex, strict acyclic topological FK order, and pack compat', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  assert.equal(bp.collections.length, 23);

  const indexByName = new Map();
  bp.collections.forEach((col, idx) => {
    assert.match(col.collectionName, CUSTOM_COLLECTION_RE, `Bad collection name: ${col.collectionName}`);
    assert.ok(!indexByName.has(col.collectionName), `Duplicate collection: ${col.collectionName}`);
    indexByName.set(col.collectionName, idx);
  });

  // Verify strict topological DAG order: every custom belongsTo target appears earlier
  bp.collections.forEach((col, idx) => {
    for (const f of col.fields) {
      if (f.type === 'belongsTo' && f.target.startsWith('latticeCustom')) {
        const targetIdx = indexByName.get(f.target);
        assert.notEqual(targetIdx, undefined, `Unknown custom FK target ${f.target} on ${col.collectionName}.${f.name}`);
        assert.ok(
          targetIdx < idx,
          `FK order violation: ${col.collectionName}[${idx}].${f.name} -> ${f.target}[${targetIdx}]`,
        );
      }
    }
  });

  // Pack-compatible schemas: WorkOrders and PartnerClaims preserve all pack fields + add Cuu Long relations
  const wo = bp.collections.find((c) => c.collectionName === 'latticeCustomWorkOrders');
  const woFieldNames = new Set(wo.fields.map((f) => f.name));
  for (const req of ['workOrderCode', 'title', 'assetId', 'deviceKey', 'priority', 'status', 'faultSummary', 'assignedRole', 'dueAt', 'estimatedCostVnd', 'supplier', 'assignee']) {
    assert.ok(woFieldNames.has(req), `latticeCustomWorkOrders missing field ${req}`);
  }
  const pc = bp.collections.find((c) => c.collectionName === 'latticeCustomPartnerClaims');
  const pcFieldNames = new Set(pc.fields.map((f) => f.name));
  for (const req of ['claimCode', 'partnerCode', 'status', 'settlementStatus', 'settlementTier', 'settlementAmountVnd', 'settlementRatePct', 'claimAmountVnd', 'riskScore', 'severity', 'lotCode', 'assetId', 'merkleRoot', 'orionEntityId', 'buyer', 'exportContract']) {
    assert.ok(pcFieldNames.has(req), `latticeCustomPartnerClaims missing field ${req}`);
  }

  // All 8 ESS collections define requester (requesterId) & assignee (assigneeId) -> latticeEmployees
  const essNames = bp.collections.filter((c) => c.isEss).map((c) => c.collectionName);
  assert.deepEqual(essNames, EXPECTED_ESS_COLLECTIONS);
  for (const essName of EXPECTED_ESS_COLLECTIONS) {
    const col = bp.collections.find((c) => c.collectionName === essName);
    const requester = col.fields.find((f) => f.name === 'requester');
    const assignee = col.fields.find((f) => f.name === 'assignee');
    assert.deepEqual(
      { type: requester?.type, target: requester?.target, foreignKey: requester?.foreignKey },
      { type: 'belongsTo', target: 'latticeEmployees', foreignKey: 'requesterId' },
      `${essName} requester relation mismatch`,
    );
    assert.deepEqual(
      { type: assignee?.type, target: assignee?.target, foreignKey: assignee?.foreignKey },
      { type: 'belongsTo', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      `${essName} assignee relation mismatch`,
    );
  }
});

test('blueprint RBAC enforces ESS own-scope & 0 export for non-HR roles, sales field redaction, and auditor read-only', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  assert.deepEqual(bp.roles.map((r) => r.name), EXPECTED_15_ROLES);

  const nonHrRoles = EXPECTED_15_ROLES.filter((r) => !['ldx_hr', 'ldx_director', 'ldx_auditor', 'ldx_admin'].includes(r));
  for (const roleName of nonHrRoles) {
    const role = bp.roles.find((r) => r.name === roleName);
    for (const essCol of EXPECTED_ESS_COLLECTIONS) {
      const grant = role.grants.find((g) => g.collectionName === essCol);
      assert.ok(grant, `Role ${roleName} missing ESS grant for ${essCol}`);
      assert.equal(grant.scopeMode, 'own', `Role ${roleName} on ${essCol} must use scopeMode='own'`);
      assert.ok(!grant.actions.includes('export'), `Non-HR role ${roleName} must NOT have export on ESS ${essCol}`);
      const builtActions = buildGrantActionsSpec(grant);
      const viewAct = builtActions.find((a) => a.name === 'view');
      assert.deepEqual(viewAct?.scope?.scope, {
        $or: [
          { 'requester.userId': '{{ ctx.state.currentUser.id }}' },
          { 'assignee.userId': '{{ ctx.state.currentUser.id }}' },
        ],
      });
    }
  }

  // ldx_hr gets org-wide ESS management with export
  const hr = bp.roles.find((r) => r.name === 'ldx_hr');
  for (const essCol of EXPECTED_ESS_COLLECTIONS) {
    const grant = hr.grants.find((g) => g.collectionName === essCol);
    assert.equal(grant?.scopeMode, 'all_in_org');
    assert.ok(grant?.actions.includes('export'));
  }

  // ldx_export_sales strictly hides unitCost & grossMargin from BOTH view AND write
  const sales = bp.roles.find((r) => r.name === 'ldx_export_sales');
  for (const restrictedCol of ['latticeCustomProductCatalog', 'latticeCustomExportContracts']) {
    const grant = sales.grants.find((g) => g.collectionName === restrictedCol);
    assert.ok(grant, `ldx_export_sales missing grant on ${restrictedCol}`);
    assert.equal(grant.hideLockedFromView, true);
    assert.ok(grant.lockedFields.includes('unitCost'));
    assert.ok(!grant.readableFields.includes('unitCost'), `ldx_export_sales readableFields leaks unitCost on ${restrictedCol}`);
    assert.ok(!grant.readableFields.includes('grossMargin'), `ldx_export_sales readableFields leaks grossMargin on ${restrictedCol}`);
    const built = buildGrantActionsSpec(grant);
    for (const act of built) {
      assert.ok(!(act.fields || []).includes('unitCost'), `Action ${act.name} leaks unitCost on ${restrictedCol}`);
      assert.ok(!(act.fields || []).includes('grossMargin'), `Action ${act.name} leaks grossMargin on ${restrictedCol}`);
    }
  }

  // ldx_plant_ops also hides unitCost on latticeCustomProductCatalog
  const plantOps = bp.roles.find((r) => r.name === 'ldx_plant_ops');
  const plantCatGrant = plantOps.grants.find((g) => g.collectionName === 'latticeCustomProductCatalog');
  assert.ok(plantCatGrant && !plantCatGrant.readableFields.includes('unitCost'));
  assert.equal(plantCatGrant.hideLockedFromView, true);

  // ldx_auditor is strictly read-only (view only, 0 create/update/destroy/export)
  const auditor = bp.roles.find((r) => r.name === 'ldx_auditor');
  assert.ok(auditor.grants.length >= 23, 'ldx_auditor must cover all 23 custom collections + core');
  for (const grant of auditor.grants) {
    assert.deepEqual(grant.actions, ['view'], `ldx_auditor must be strictly view-only on ${grant.collectionName}`);
  }

  // ldx_director has visibility across all 9 portals
  const director = bp.roles.find((r) => r.name === 'ldx_director');
  assert.equal(director.portalAccess.length, 9);
});

test('blueprint 9 portals & 52 pages have flagship Role Cockpits, valid fields, and ZERO 403 risk', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  assert.deepEqual(
    bp.portals.map((p) => [p.slug, p.pages.length]),
    EXPECTED_9_PORTALS,
  );
  const totalPages = bp.portals.reduce((sum, p) => sum + p.pages.length, 0);
  assert.equal(totalPages, 52);

  // Build lookup of every valid field per collection & every role's granted view collections
  const colFields = new Map();
  for (const [k, list] of Object.entries(bp.coreCollections)) {
    colFields.set(k, new Set(list));
  }
  for (const col of bp.collections) {
    const s = new Set(['id', 'createdAt', 'updatedAt', 'organizationId']);
    for (const f of col.fields) {
      s.add(f.name);
      if (f.type === 'belongsTo') s.add(f.foreignKey || `${f.name}Id`);
    }
    colFields.set(col.collectionName, s);
  }
  const roleGrants = new Map(bp.roles.map((r) => [r.name, new Map(r.grants.map((g) => [g.collectionName, g]))]));

  // Verify flagship block placement across portals
  const blocksByPortal = new Map();
  for (const portal of bp.portals) {
    const landing = portal.pages[0];
    assert.equal(landing.isCockpit, true, `Portal ${portal.slug} first page must be a Role Cockpit`);
    assert.equal(landing.sort, 1, `Portal ${portal.slug} cockpit must have sort: 1`);
    const landingUses = new Set(landing.dxosBlocks.map((b) => b.use));
    assert.ok(landingUses.has('DxosPortalHeroBlockModel'), `${portal.slug} cockpit missing Hero block`);
    assert.ok(landingUses.has('DxosKpiMetricBlockModel'), `${portal.slug} cockpit missing KPI block`);
    assert.ok(landing.dxosBlocks.length >= 4, `${portal.slug} cockpit must combine >= 4 rich blocks`);

    const allPortalUses = new Set();
    for (const page of portal.pages) {
      assert.equal(page.tableBlock.type, 'table', `${portal.slug}/${page.key} must not be a thin createForm duplicate`);
      const usedCollections = new Set([page.tableBlock.collection]);
      const tblFieldSet = colFields.get(page.tableBlock.collection);
      assert.ok(tblFieldSet, `Unknown table collection ${page.tableBlock.collection}`);
      for (const fld of page.tableBlock.fields) {
        assert.ok(tblFieldSet.has(fld), `Invalid table field ${page.tableBlock.collection}.${fld}`);
      }

      for (const blk of page.dxosBlocks) {
        assert.ok(REGISTERED_DXOS_BLOCK_MODELS.has(blk.use), `Unregistered block ${blk.use}`);
        allPortalUses.add(blk.use);
        const cfg = blk.config || {};
        if (cfg.collection) usedCollections.add(cfg.collection);
        if (cfg.targetCollection) usedCollections.add(cfg.targetCollection);
        if (cfg.metricsJson) {
          for (const m of JSON.parse(cfg.metricsJson)) {
            if (m.collection) usedCollections.add(m.collection);
          }
        }
        if (blk.use === 'DxosParaVaultBlockModel') usedCollections.add('latticeParaDocuments');
        if (blk.use === 'DxosAiProposalBlockModel') usedCollections.add('latticeAgentProposals');
        if (blk.use === 'DxosWebGisBlockModel' && !cfg.collection) {
          usedCollections.add('latticeLocations');
          usedCollections.add('latticeAssets');
        }
        if (blk.use === 'DxosWmsOpsBlockModel') {
          usedCollections.add('latticeStockLots');
          usedCollections.add('latticeOrders');
        }
      }

      for (const roleName of portal.roles) {
        const grants = roleGrants.get(roleName);
        assert.ok(grants, `Unknown role ${roleName} on ${portal.slug}`);
        for (const col of usedCollections) {
          const g = grants.get(col);
          assert.ok(g && g.actions.includes('view'), `403 risk: ${roleName} missing view on ${col} (${portal.slug}/${page.key})`);
        }
      }
    }
    blocksByPortal.set(portal.slug, allPortalUses);
  }

  for (const slug of ['sourcing', 'coldchain', 'executive']) {
    assert.ok(blocksByPortal.get(slug).has('DxosWebGisBlockModel'), `${slug} must include DxosWebGisBlockModel`);
  }
  for (const slug of ['production', 'qa-haccp']) {
    assert.ok(blocksByPortal.get(slug).has('DxosContextTelemetryBlockModel'), `${slug} must include DxosContextTelemetryBlockModel`);
  }
  assert.ok(blocksByPortal.get('coldchain').has('DxosWmsOpsBlockModel'));
  assert.ok(blocksByPortal.get('coldchain').has('DxosKanbanScheduleBlockModel'));
  for (const slug of ['finance', 'export-sales', 'executive']) {
    assert.ok(blocksByPortal.get(slug).has('DxosBiChartBlockModel'), `${slug} must include DxosBiChartBlockModel`);
  }
  for (const slug of ['my-hr', 'qa-haccp']) {
    assert.ok(blocksByPortal.get(slug).has('DxosParaVaultBlockModel'), `${slug} must include DxosParaVaultBlockModel`);
  }
  for (const slug of ['qa-haccp', 'executive']) {
    assert.ok(blocksByPortal.get(slug).has('DxosAiProposalBlockModel'), `${slug} must include DxosAiProposalBlockModel`);
  }

  // Export-sales views must never expose redacted columns unitCost / grossMargin
  const exportPortal = bp.portals.find((p) => p.slug === 'export-sales');
  for (const page of exportPortal.pages) {
    assert.ok(!page.tableBlock.fields.includes('unitCost'), `export-sales/${page.key} table leaks unitCost`);
    assert.ok(!page.tableBlock.fields.includes('grossMargin'), `export-sales/${page.key} table leaks grossMargin`);
  }
});

test('owned Part A Track 1 files contain zero forbidden workflow-engine strings', async () => {
  const forbiddenRe = new RegExp(`n${8}n`, 'i');
  for (const filePath of [BLUEPRINT_PATH, PROVISIONER_PATH, TEST_PATH]) {
    const content = await readFile(filePath, 'utf8');
    assert.equal(forbiddenRe.test(content), false, `Forbidden string detected in ${filePath}`);
  }
});

// ── 2. Loopback Guard, CLI Parser & Dry-Run Tests ──────────────────────────

test('loopback guard and CLI argument parser enforce safe origins and valid phases', async () => {
  for (const bad of [
    '',
    'https://127.0.0.1:13000',
    'http://example.com:13000',
    'http://10.0.0.5:13000',
    'http://admin:pass@localhost:13000',
    'http://127.0.0.1:99999',
  ]) {
    assert.throws(() => assertLoopbackOrigin(bad), `Expected loopback guard to reject "${bad}"`);
  }
  assert.equal(assertLoopbackOrigin('http://127.0.0.1:13000/'), 'http://127.0.0.1:13000');
  assert.equal(assertLoopbackOrigin('http://localhost:13015'), 'http://localhost:13015');

  const parsed = parseProvisionArgs([
    '--origin=http://127.0.0.1:13000',
    '--replace-demo-portals=false',
    '--dry-run',
    '--only=portals,tenants',
  ], {});
  assert.equal(parsed.origin, 'http://127.0.0.1:13000');
  assert.equal(parsed.replaceDemoPortals, false);
  assert.equal(parsed.dryRun, true);
  assert.deepEqual(parsed.only, ['tenants', 'portals']);

  assert.throws(() => parseProvisionArgs(['--only=unknown'], {}));
  assert.throws(() => parseProvisionArgs(['--invalid-flag'], {}));

  let fetchCalled = false;
  const dryReport = await provisionCuulongCore(
    { origin: 'http://127.0.0.1:13000', dryRun: true, blueprintPath: BLUEPRINT_PATH },
    { fetchImpl: async () => { fetchCalled = true; throw new Error('Should not fetch in dryRun'); } },
  );
  assert.equal(dryReport.result, 'DRY_RUN');
  assert.equal(dryReport.dryRun, true);
  assert.equal(dryReport.planned.collections, 23);
  assert.equal(dryReport.planned.pages, 52);
  assert.equal(fetchCalled, false);
});

test('buildMergedCockpitGridLayout arranges 2-column rows and preserves existing table block at bottom', () => {
  const layout = buildMergedCockpitGridLayout(
    {
      uid: 'grid-1',
      props: { rows: { row_1: [['tbl-1']] }, sizes: { row_1: [24] }, rowOrder: ['row_1'] },
      subModels: { items: [{ uid: 'tbl-1', use: 'TableBlockModel' }] },
    },
    [
      { uid: 'hero-1', row: 0, span: 24 },
      { uid: 'gis-1', row: 1, span: 12 },
      { uid: 'bi-1', row: 1, span: 12 },
    ],
  );
  assert.deepEqual(layout.rowOrder, ['dxos_row_0', 'dxos_row_1', 'row_1']);
  assert.deepEqual(layout.rows.dxos_row_1, [['gis-1'], ['bi-1']]);
  assert.deepEqual(layout.sizes.dxos_row_1, [12, 12]);
  assert.deepEqual(layout.rows.row_1, [['tbl-1']]);
  assert.equal(layout.layout.version, 2);
  assert.equal(layout.layout.rows.length, 3);
});

// ── 3. Stateful Mock NocoBase 2.2.50 Provisioning & Idempotency Tests ──────

function buildMockCoreCollectionFields() {
  const mk = (name, type, iface, extra = {}) => ({
    name,
    type,
    ...(iface ? { interface: iface } : {}),
    ...extra,
  });
  const sys = () => [
    mk('id', 'bigInt', 'integer', { primaryKey: true }),
    mk('createdAt', 'date', 'createdAt'),
    mk('updatedAt', 'date', 'updatedAt'),
    mk('createdById', 'bigInt', null),
    mk('organizationId', 'string', 'input'),
  ];
  return new Map([
    ['latticeDepartments', [
      ...sys(),
      mk('code', 'string', 'input'),
      mk('name', 'string', 'input'),
      mk('active', 'boolean', 'checkbox'),
    ]],
    ['latticeEmployees', [
      ...sys(),
      mk('code', 'string', 'input'),
      mk('name', 'string', 'input'),
      mk('email', 'string', 'email'),
      mk('phone', 'string', 'input'),
      mk('position', 'string', 'input'),
      mk('status', 'string', 'select'),
      mk('active', 'boolean', 'checkbox'),
      mk('departmentId', 'bigInt', null),
      mk('userId', 'bigInt', null),
      mk('department', 'belongsTo', 'obo', { target: 'latticeDepartments', foreignKey: 'departmentId' }),
      mk('user', 'belongsTo', 'obo', { target: 'users', foreignKey: 'userId' }),
      mk('leaveRequests', 'hasMany', 'o2m', { target: 'latticeCustomLeaveRequests' }),
    ]],
    ['latticeLocations', [
      ...sys(),
      mk('code', 'string', 'input'),
      mk('name', 'string', 'input'),
      mk('kind', 'string', 'select'),
      mk('address', 'string', 'input'),
      mk('province', 'string', 'input'),
      mk('gpsLat', 'float', 'number'),
      mk('gpsLng', 'float', 'number'),
      mk('active', 'boolean', 'checkbox'),
      mk('departmentId', 'bigInt', null),
      mk('department', 'belongsTo', 'obo', { target: 'latticeDepartments', foreignKey: 'departmentId' }),
      mk('assets', 'hasMany', 'o2m', { target: 'latticeAssets' }),
    ]],
    ['latticeAssets', [
      ...sys(),
      mk('code', 'string', 'input'),
      mk('name', 'string', 'input'),
      mk('kind', 'string', 'select'),
      mk('status', 'string', 'select'),
      mk('version', 'integer', 'integer'),
      mk('active', 'boolean', 'checkbox'),
      mk('departmentId', 'bigInt', null),
      mk('locationId', 'bigInt', null),
      mk('custodianId', 'bigInt', null),
      mk('location', 'belongsTo', 'obo', { target: 'latticeLocations', foreignKey: 'locationId' }),
      mk('custodian', 'belongsTo', 'obo', { target: 'latticeEmployees', foreignKey: 'custodianId' }),
      mk('workOrders', 'hasMany', 'o2m', { target: 'latticeCustomWorkOrders' }),
    ]],
    ['latticeRequests', [
      ...sys(),
      mk('code', 'string', 'input'),
      mk('name', 'string', 'input'),
      mk('description', 'text', 'textarea'),
      mk('category', 'string', 'select'),
      mk('status', 'string', 'select'),
      mk('decisionReason', 'text', 'textarea'),
      mk('submittedAt', 'datetime', 'datetime'),
      mk('active', 'boolean', 'checkbox'),
      mk('requesterId', 'bigInt', null),
      mk('assigneeId', 'bigInt', null),
      mk('departmentId', 'bigInt', null),
      mk('requester', 'belongsTo', 'obo', { target: 'latticeEmployees', foreignKey: 'requesterId' }),
      mk('assignee', 'belongsTo', 'obo', { target: 'latticeEmployees', foreignKey: 'assigneeId' }),
    ]],
    ['latticeOrders', [
      ...sys(),
      mk('code', 'string', 'input'),
      mk('name', 'string', 'input'),
      mk('description', 'text', 'textarea'),
      mk('category', 'string', 'select'),
      mk('customer', 'string', 'input'),
      mk('origin', 'string', 'input'),
      mk('destination', 'string', 'input'),
      mk('quantity', 'float', 'number'),
      mk('status', 'string', 'select'),
      mk('decisionReason', 'text', 'textarea'),
      mk('active', 'boolean', 'checkbox'),
      mk('requesterId', 'bigInt', null),
      mk('assigneeId', 'bigInt', null),
      mk('departmentId', 'bigInt', null),
      mk('requester', 'belongsTo', 'obo', { target: 'latticeEmployees', foreignKey: 'requesterId' }),
      mk('assignee', 'belongsTo', 'obo', { target: 'latticeEmployees', foreignKey: 'assigneeId' }),
      mk('department', 'belongsTo', 'obo', { target: 'latticeDepartments', foreignKey: 'departmentId' }),
      mk('orderLines', 'hasMany', 'o2m', { target: 'latticeOrderLines' }),
    ]],
    ['latticeOrderLines', [
      ...sys(),
      mk('orderCode', 'string', 'input'),
      mk('lineNo', 'integer', 'integer'),
      mk('sku', 'string', 'input'),
      mk('productName', 'string', 'input'),
      mk('lotCode', 'string', 'input'),
      mk('requestedQty', 'float', 'number'),
      mk('allocatedQty', 'float', 'number'),
      mk('unit', 'string', 'input'),
      mk('status', 'string', 'select'),
      mk('orderId', 'bigInt', null),
      mk('order', 'belongsTo', 'obo', { target: 'latticeOrders', foreignKey: 'orderId' }),
    ]],
    ['latticeStockLots', [
      ...sys(),
      mk('lotCode', 'string', 'input'),
      mk('sku', 'string', 'input'),
      mk('productName', 'string', 'input'),
      mk('warehouseCode', 'string', 'input'),
      mk('qtyOnHand', 'float', 'number'),
      mk('qtyReserved', 'float', 'number'),
      mk('unit', 'string', 'input'),
      mk('expiryDate', 'date', 'date'),
      mk('mktCelsius', 'float', 'number'),
      mk('status', 'string', 'select'),
      mk('holdReason', 'text', 'textarea'),
      mk('warehouseLocationId', 'bigInt', null),
      mk('warehouseLocation', 'belongsTo', 'obo', { target: 'latticeLocations', foreignKey: 'warehouseLocationId' }),
    ]],
    ['latticeEpodRecords', [
      ...sys(),
      mk('epodUid', 'string', 'input'),
      mk('trackingCode', 'string', 'input'),
      mk('orderCode', 'string', 'input'),
      mk('recipientName', 'string', 'input'),
      mk('deliveredQty', 'float', 'number'),
      mk('deliveredAt', 'datetime', 'datetime'),
      mk('status', 'string', 'select'),
      mk('notes', 'text', 'textarea'),
      mk('orderId', 'bigInt', null),
      mk('driverEmployeeId', 'bigInt', null),
      mk('order', 'belongsTo', 'obo', { target: 'latticeOrders', foreignKey: 'orderId' }),
      mk('driverEmployee', 'belongsTo', 'obo', { target: 'latticeEmployees', foreignKey: 'driverEmployeeId' }),
    ]],
    ['latticeIncidentCases', [
      ...sys(),
      mk('code', 'string', 'input'),
      mk('name', 'string', 'input'),
      mk('assetEntityId', 'string', 'input'),
      mk('severity', 'string', 'select'),
      mk('status', 'string', 'select'),
      mk('proposal', 'text', 'textarea'),
      mk('resolutionNote', 'text', 'textarea'),
      mk('occurrenceCount', 'integer', 'integer'),
      mk('active', 'boolean', 'checkbox'),
      mk('handlerId', 'bigInt', null),
      mk('assetId', 'bigInt', null),
      mk('handler', 'belongsTo', 'obo', { target: 'latticeEmployees', foreignKey: 'handlerId' }),
      mk('asset', 'belongsTo', 'obo', { target: 'latticeAssets', foreignKey: 'assetId' }),
    ]],
    ['latticeIncidentRules', [
      ...sys(),
      mk('code', 'string', 'input'),
      mk('name', 'string', 'input'),
      mk('attribute', 'string', 'input'),
      mk('operator', 'string', 'select'),
      mk('threshold', 'float', 'number'),
      mk('unit', 'string', 'input'),
      mk('severity', 'string', 'select'),
      mk('active', 'boolean', 'checkbox'),
      mk('assetId', 'bigInt', null),
      mk('asset', 'belongsTo', 'obo', { target: 'latticeAssets', foreignKey: 'assetId' }),
    ]],
    ['latticeServiceTickets', [
      ...sys(),
      mk('code', 'string', 'input'),
      mk('name', 'string', 'input'),
      mk('serviceType', 'string', 'select'),
      mk('priority', 'string', 'select'),
      mk('description', 'text', 'textarea'),
      mk('status', 'string', 'select'),
      mk('resolutionNote', 'text', 'textarea'),
      mk('active', 'boolean', 'checkbox'),
      mk('requesterId', 'bigInt', null),
      mk('assigneeId', 'bigInt', null),
      mk('requester', 'belongsTo', 'obo', { target: 'latticeEmployees', foreignKey: 'requesterId' }),
      mk('assignee', 'belongsTo', 'obo', { target: 'latticeEmployees', foreignKey: 'assigneeId' }),
    ]],
    ['latticeParaDocuments', [
      ...sys(),
      mk('code', 'string', 'input'),
      mk('title', 'string', 'input'),
      mk('paraSpace', 'string', 'select'),
      mk('status', 'string', 'select'),
      mk('summary', 'text', 'textarea'),
      mk('contentMarkdown', 'text', 'textarea'),
      mk('relatedCollection', 'string', 'input'),
      mk('active', 'boolean', 'checkbox'),
      mk('ownerId', 'bigInt', null),
      mk('owner', 'belongsTo', 'obo', { target: 'latticeEmployees', foreignKey: 'ownerId' }),
    ]],
  ]);
}

function createMockNocoBaseServer({ seedLegacyPackTables = true } = {}) {
  let seqId = 100;
  let adminDefaultRole = 'member'; // Deliberately start drifted to verify root restoration!
  const calls = [];
  const orgs = new Map();
  const depts = [];
  const domains = new Map();
  const collectionFields = buildMockCoreCollectionFields();
  const roles = new Map([
    ['root', { name: 'root', title: 'Root' }],
    ['member', { name: 'member', title: 'Member' }],
    ['ldx_warehouse', { name: 'ldx_warehouse', title: 'Lattice — Kho', allowConfigure: false }],
    ['ldx_dispatcher', { name: 'ldx_dispatcher', title: 'Lattice — Điều phối', allowConfigure: false }],
    ['ldx_driver', { name: 'ldx_driver', title: 'Lattice — Tài xế', allowConfigure: false }],
    ['ldx_director', { name: 'ldx_director', title: 'Lattice — Giám đốc', allowConfigure: false }],
    ['ldx_admin', { name: 'ldx_admin', title: 'Lattice — Quản trị', allowConfigure: false }],
  ]);
  const roleResources = new Map(); // roleName -> Map(collectionName -> resourceObj)
  const roleRoutes = new Map(); // roleName -> Set(routeId)
  const layouts = new Map([
    ['admin-layout-model', { uid: 'admin-layout-model', slug: 'admin', title: 'Admin', layoutType: 'desktop', enabled: true }],
    ['mobile-layout-model', { uid: 'mobile-layout-model', slug: 'mobile', title: 'Mobile', layoutType: 'mobile', enabled: true }],
  ]);
  for (const legacySlug of ['procurement', 'logistics', 'logistics-employee', 'incidents', 'services', 'cmms', 'partner-claims']) {
    layouts.set(`ldx-portal-${legacySlug}`, {
      uid: `ldx-portal-${legacySlug}`,
      slug: legacySlug,
      title: `Legacy ${legacySlug}`,
      layoutType: 'desktop',
      enabled: true,
    });
  }
  if (seedLegacyPackTables) {
    // Pre-seed legacy pack collections to prove idempotent upgrade without losing pack fields
    domains.set('latticeCustomWorkOrders', { collectionName: 'latticeCustomWorkOrders', rlsProtected: true });
    collectionFields.set('latticeCustomWorkOrders', [
      { name: 'id', type: 'bigInt', interface: 'integer', primaryKey: true },
      { name: 'createdAt', type: 'date', interface: 'createdAt' },
      { name: 'updatedAt', type: 'date', interface: 'updatedAt' },
      { name: 'createdById', type: 'bigInt' },
      { name: 'organizationId', type: 'string', interface: 'input' },
      { name: 'workOrderCode', type: 'string', interface: 'input' },
      { name: 'title', type: 'string', interface: 'input' },
      { name: 'assetId', type: 'integer', interface: 'integer' },
      { name: 'deviceKey', type: 'string', interface: 'input' },
      { name: 'priority', type: 'string', interface: 'select' },
      { name: 'status', type: 'string', interface: 'select' },
      { name: 'faultSummary', type: 'text', interface: 'textarea' },
      { name: 'assignedRole', type: 'string', interface: 'input' },
      { name: 'dueAt', type: 'datetime', interface: 'datetime' },
    ]);
    domains.set('latticeCustomPartnerClaims', { collectionName: 'latticeCustomPartnerClaims', rlsProtected: true });
    collectionFields.set('latticeCustomPartnerClaims', [
      { name: 'id', type: 'bigInt', interface: 'integer', primaryKey: true },
      { name: 'createdAt', type: 'date', interface: 'createdAt' },
      { name: 'updatedAt', type: 'date', interface: 'updatedAt' },
      { name: 'createdById', type: 'bigInt' },
      { name: 'organizationId', type: 'string', interface: 'input' },
      { name: 'claimCode', type: 'string', interface: 'input' },
      { name: 'partnerCode', type: 'string', interface: 'input' },
      { name: 'status', type: 'string', interface: 'select' },
      { name: 'settlementStatus', type: 'string', interface: 'select' },
      { name: 'settlementTier', type: 'string', interface: 'select' },
      { name: 'settlementAmountVnd', type: 'float', interface: 'number' },
      { name: 'settlementRatePct', type: 'float', interface: 'number' },
      { name: 'claimAmountVnd', type: 'float', interface: 'number' },
      { name: 'riskScore', type: 'integer', interface: 'integer' },
      { name: 'severity', type: 'string', interface: 'select' },
      { name: 'partnerEmail', type: 'string', interface: 'input' },
      { name: 'lotCode', type: 'string', interface: 'input' },
      { name: 'assetId', type: 'integer', interface: 'integer' },
      { name: 'sourceCollection', type: 'string', interface: 'input' },
      { name: 'sourceRecordId', type: 'integer', interface: 'integer' },
      { name: 'externalAppSource', type: 'string', interface: 'input' },
      { name: 'partnerReference', type: 'string', interface: 'input' },
      { name: 'partnerDecisionAt', type: 'datetime', interface: 'datetime' },
      { name: 'resolutionNote', type: 'text', interface: 'textarea' },
      { name: 'externalExecutionId', type: 'string', interface: 'input' },
      { name: 'merkleRoot', type: 'string', interface: 'input' },
      { name: 'orionEntityId', type: 'string', interface: 'input' },
    ]);
  }

  const routes = [];
  const flowModels = new Map();
  const domainCreationOrder = [];

  const routeBelongsTo = (route, uid) => {
    if (route.uiLayouts?.some((l) => l.uid === uid)) return true;
    if (route.parentId == null) return false;
    const parent = routes.find((r) => r.id === route.parentId);
    return parent ? routeBelongsTo(parent, uid) : false;
  };

  const jsonRes = (data, status = 200) => new Response(JSON.stringify(status >= 400 ? data : { data }), {
    status,
    headers: { 'content-type': 'application/json' },
  });

  const fetchImpl = async (urlObj, init = {}) => {
    const url = urlObj instanceof URL ? urlObj : new URL(String(urlObj));
    const method = (init.method || 'GET').toUpperCase();
    const apiPath = url.pathname.replace(/^\/api\//, '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, apiPath, search: url.search, headers: init.headers || {}, body });

    if (apiPath === 'auth:signIn' && method === 'POST') {
      return jsonRes({ token: 'mock-root-jwt' });
    }
    assert.equal(init.headers?.authorization, 'Bearer mock-root-jwt');
    assert.equal(init.headers?.['X-Role'], 'root');

    if (apiPath === 'users:setDefaultRole' && method === 'POST') {
      adminDefaultRole = body.roleName;
      return jsonRes({ roleName: adminDefaultRole });
    }
    if (apiPath === 'users:list' && method === 'GET') {
      return jsonRes([{ id: 1, email: 'admin@nocobase.com', username: 'admin', roles: [{ name: 'root' }] }]);
    }

    if (apiPath === 'dxosBuilder:provisionTenant' && method === 'POST') {
      orgs.set(body.organizationId, { organizationId: body.organizationId, name: body.name, region: body.region || 'VN' });
      return jsonRes({
        provisioned: true,
        organization: orgs.get(body.organizationId),
        pkiKey: { keyId: `ed25519-${body.organizationId}`, algorithm: 'Ed25519', active: true },
      });
    }
    if (apiPath === 'latticeDepartments:list' && method === 'GET') {
      const filter = JSON.parse(url.searchParams.get('filter') || '{}');
      return jsonRes(depts.filter((d) => d.organizationId === filter.organizationId && d.code === filter.code));
    }
    if (apiPath === 'latticeDepartments:create' && method === 'POST') {
      const row = { id: ++seqId, ...body };
      depts.push(row);
      return jsonRes(row);
    }
    if (apiPath === 'latticeDepartments:update' && method === 'POST') {
      const tk = Number(url.searchParams.get('filterByTk'));
      const row = depts.find((d) => d.id === tk);
      if (row) Object.assign(row, body);
      return jsonRes(row);
    }

    if (apiPath === 'dxosBuilder:listDomains' && method === 'GET') {
      return jsonRes({
        items: [...domains.values()].map((d) => ({ ...d, fields: collectionFields.get(d.collectionName) || [] })),
      });
    }
    if (apiPath === 'dxosBuilder:createDomain' && method === 'POST') {
      // Strictly mirror live server domain-schema-rls.js belongsTo allowlist enforcement!
      for (const f of body.fields || []) {
        if (f.type === 'belongsTo') {
          const allowed = CUSTOM_COLLECTION_RE.test(f.target) || DXOS_DOMAIN_ALLOWLISTED_TARGETS.has(f.target);
          if (!allowed) {
            return jsonRes({ errors: [{ code: 'INVALID_BELONGS_TO_TARGET', message: `Disallowed belongsTo target "${f.target}"` }] }, 400);
          }
          if (f.target.startsWith('latticeCustom') && !domains.has(f.target)) {
            return jsonRes({ errors: [{ code: 'MISSING_FK_TARGET', message: `Target ${f.target} does not exist yet` }] }, 400);
          }
        }
      }
      if (!domains.has(body.collectionName)) {
        domainCreationOrder.push(body.collectionName);
      }
      domains.set(body.collectionName, { collectionName: body.collectionName, title: body.title, rlsProtected: true });
      const prevFields = collectionFields.get(body.collectionName) || [
        { name: 'id', type: 'bigInt', interface: 'integer', primaryKey: true },
        { name: 'createdAt', type: 'date', interface: 'createdAt' },
        { name: 'updatedAt', type: 'date', interface: 'updatedAt' },
        { name: 'createdById', type: 'bigInt' },
        { name: 'organizationId', type: 'string', interface: 'input' },
      ];
      const byName = new Map(prevFields.map((f) => [f.name, f]));
      for (const f of body.fields || []) byName.set(f.name, buildNocoBaseFieldPayload(f));
      collectionFields.set(body.collectionName, [...byName.values()]);
      return jsonRes({
        domain: {
          collectionName: body.collectionName,
          rls: { attached: true, verified: true },
        },
      });
    }

    const colFieldsListMatch = apiPath.match(/^collections\/([^/]+)\/fields:list$/);
    if (colFieldsListMatch && method === 'GET') {
      const colName = decodeURIComponent(colFieldsListMatch[1]);
      return jsonRes(collectionFields.get(colName) || []);
    }
    const colFieldsCreateMatch = apiPath.match(/^collections\/([^/]+)\/fields:create$/);
    if (colFieldsCreateMatch && method === 'POST') {
      const colName = decodeURIComponent(colFieldsCreateMatch[1]);
      const list = collectionFields.get(colName) || [];
      if (!list.some((f) => f.name === body.name)) list.push(body);
      if (body.type === 'belongsTo' && body.foreignKey && !list.some((f) => f.name === body.foreignKey)) {
        // Mirror NocoBase raw FK column lacking UI interface
        list.push({ name: body.foreignKey, type: 'bigInt' });
      }
      collectionFields.set(colName, list);
      return jsonRes(body);
    }

    if (apiPath === 'roles:list' && method === 'GET') {
      return jsonRes([...roles.values()]);
    }
    if (apiPath === 'roles:create' && method === 'POST') {
      roles.set(body.name, structuredClone(body));
      return jsonRes(body);
    }

    const roleResListMatch = apiPath.match(/^roles\/([^/]+)\/resources:list$/);
    if (roleResListMatch && method === 'GET') {
      const rName = decodeURIComponent(roleResListMatch[1]);
      return jsonRes([...(roleResources.get(rName)?.values() || [])]);
    }
    const roleResCreateMatch = apiPath.match(/^roles\/([^/]+)\/resources:create$/);
    if (roleResCreateMatch && method === 'POST') {
      const rName = decodeURIComponent(roleResCreateMatch[1]);
      if (!roleResources.has(rName)) roleResources.set(rName, new Map());
      const entry = {
        id: ++seqId,
        ...structuredClone(body),
        actions: (body.actions || []).map((a) => ({
          ...a,
          ...(a.scope ? { scopeId: ++seqId } : {}),
        })),
      };
      roleResources.get(rName).set(body.name, entry);
      return jsonRes(entry);
    }
    const roleResUpdateMatch = apiPath.match(/^roles\/([^/]+)\/resources:update$/);
    if (roleResUpdateMatch && method === 'POST') {
      const rName = decodeURIComponent(roleResUpdateMatch[1]);
      const tk = Number(url.searchParams.get('filterByTk'));
      const map = roleResources.get(rName) || new Map();
      const existing = [...map.values()].find((r) => r.id === tk);
      const entry = {
        id: existing?.id || tk,
        ...structuredClone(body),
        actions: (body.actions || []).map((a) => ({
          ...a,
          ...(a.scope ? { scopeId: a.scopeId ?? ++seqId } : {}),
        })),
      };
      map.set(body.name, entry);
      roleResources.set(rName, map);
      return jsonRes(entry);
    }

    const roleRoutesListMatch = apiPath.match(/^roles\/([^/]+)\/desktopRoutes:list$/);
    if (roleRoutesListMatch && method === 'GET') {
      const rName = decodeURIComponent(roleRoutesListMatch[1]);
      const ids = [...(roleRoutes.get(rName) || [])];
      return jsonRes(ids.map((id) => ({ id })));
    }
    const roleRoutesAddMatch = apiPath.match(/^roles\/([^/]+)\/desktopRoutes:add$/);
    if (roleRoutesAddMatch && method === 'POST') {
      const rName = decodeURIComponent(roleRoutesAddMatch[1]);
      if (!roleRoutes.has(rName)) roleRoutes.set(rName, new Set());
      for (const id of body.tk || []) roleRoutes.get(rName).add(id);
      return jsonRes({ ok: true });
    }

    if (apiPath === 'latticePortals:list' && method === 'GET') {
      return jsonRes([...layouts.values()]);
    }
    if (apiPath === 'latticePortals:save' && method === 'POST') {
      const prev = layouts.get(body.uid) || {};
      const next = { ...prev, ...structuredClone(body), enabled: body.enabled !== false };
      layouts.set(body.uid, next);
      if (Array.isArray(body.roles)) {
        const linkedIds = routes.filter((r) => routeBelongsTo(r, body.uid)).map((r) => r.id);
        for (const rName of body.roles) {
          if (!roleRoutes.has(rName)) roleRoutes.set(rName, new Set());
          for (const id of linkedIds) roleRoutes.get(rName).add(id);
        }
      }
      return jsonRes(next);
    }

    if (apiPath === 'desktopRoutes:list' && method === 'GET') {
      return jsonRes(routes.map((r) => ({ ...r, uiLayouts: r.uiLayouts || [] })));
    }
    if (apiPath === 'desktopRoutes:update' && method === 'POST') {
      const tk = Number(url.searchParams.get('filterByTk'));
      const row = routes.find((r) => r.id === tk);
      if (row) Object.assign(row, body);
      return jsonRes(row);
    }

    if (apiPath === 'flowSurfaces:applyBlueprint' && method === 'POST') {
      const { layoutUid, group: groupSpec, item } = body.navigation;
      assert.equal(layouts.get(layoutUid)?.enabled, true, `Layout ${layoutUid} must be enabled before applyBlueprint`);
      let group = routes.find((r) => r.type === 'group' && r.title === groupSpec.title && routeBelongsTo(r, layoutUid));
      if (!group) {
        group = { id: ++seqId, parentId: null, type: 'group', title: groupSpec.title, sort: 10, uiLayouts: [{ uid: layoutUid }] };
        routes.push(group);
      }
      const pageId = ++seqId;
      const pageSchemaUid = `pg_${pageId}`;
      const tabId = ++seqId;
      const tabSchemaUid = `tab_${tabId}`;
      const gridUid = `grid_${tabId}`;
      const tblUid = `tbl_${tabId}`;
      const page = { id: pageId, parentId: group.id, type: 'flowPage', title: item.title, schemaUid: pageSchemaUid, sort: 10 };
      const tab = { id: tabId, parentId: pageId, type: 'tabs', title: body.tabs[0].title, schemaUid: tabSchemaUid };
      routes.push(page, tab);
      flowModels.set(tblUid, {
        uid: tblUid,
        use: 'TableBlockModel',
        parentId: gridUid,
        subKey: 'items',
        subType: 'array',
        props: { collectionName: body.tabs[0].blocks[0].collection },
      });
      flowModels.set(gridUid, {
        uid: gridUid,
        use: 'BlockGridModel',
        parentId: tabSchemaUid,
        subKey: 'grid',
        subType: 'object',
        props: { rows: { row_1: [[tblUid]] }, sizes: { row_1: [24] }, rowOrder: ['row_1'] },
        stepParams: { gridSettings: { grid: { rows: { row_1: [[tblUid]] }, sizes: { row_1: [24] }, rowOrder: ['row_1'] } } },
      });
      flowModels.set(tabSchemaUid, { uid: tabSchemaUid, use: 'PageTabModel', parentId: pageSchemaUid });
      return jsonRes({ target: { routeId: pageId, pageSchemaUid, tabSchemaUid } });
    }

    if (apiPath === 'flowModels:findOne' && method === 'GET') {
      const uid = url.searchParams.get('uid');
      const model = flowModels.get(uid);
      if (!model) return jsonRes({});
      const out = structuredClone(model);
      if (url.searchParams.get('includeAsyncNode') === 'true') {
        const grids = [...flowModels.values()].filter((m) => m.parentId === uid && m.subKey === 'grid');
        if (grids.length) {
          const g = structuredClone(grids[0]);
          g.subModels = {
            items: [...flowModels.values()].filter((m) => m.parentId === g.uid && m.subKey === 'items').map((m) => structuredClone(m)),
          };
          out.subModels = { grid: g };
        }
      }
      return jsonRes(out);
    }
    if (apiPath === 'flowModels:save' && method === 'POST') {
      flowModels.set(body.uid, structuredClone(body));
      return jsonRes(body.uid);
    }

    throw new Error(`Unhandled mock endpoint: ${method} /api/${apiPath}${url.search}`);
  };

  return {
    fetchImpl,
    calls,
    orgs,
    depts,
    domains,
    collectionFields,
    roles,
    roleResources,
    roleRoutes,
    layouts,
    routes,
    flowModels,
    domainCreationOrder,
    getAdminDefaultRole: () => adminDefaultRole,
  };
}

test('provisionCuulongCore provisions full Part A end-to-end, disables legacy portals, preserves root, and is strictly idempotent on rerun', async () => {
  const mock = createMockNocoBaseServer();
  const run1 = await provisionCuulongCore(
    {
      origin: 'http://127.0.0.1:13000',
      adminEmail: 'admin@nocobase.com',
      adminPassword: 'test-password',
      replaceDemoPortals: true,
      blueprintPath: BLUEPRINT_PATH,
    },
    { fetchImpl: mock.fetchImpl },
  );

  assert.equal(run1.result, 'PASS');
  // 1. Admin root default role explicitly restored & preserved (never left on member)
  assert.equal(mock.getAdminDefaultRole(), 'root');
  assert.equal(run1.adminRoot.before.defaultRole, 'root');
  assert.equal(run1.adminRoot.after.defaultRole, 'root');
  assert.ok(mock.calls.filter((c) => c.apiPath === 'users:setDefaultRole' && c.body?.roleName === 'root').length >= 2);

  // 2. 2 RLS tenants x 8 departments = 16 departments
  assert.equal(mock.orgs.size, 2);
  assert.equal(mock.depts.length, 16);

  // 3. All 23 custom collections exist with extended latticeEmployees relations and 0 HTTP 400s
  assert.equal(mock.domains.size, 23);
  assert.equal(run1.phases.schema.createdCount, 21); // 21 brand new + 2 upgraded legacy pack tables
  assert.equal(run1.phases.schema.updatedCount, 2); // WorkOrders & PartnerClaims upgraded idempotently
  assert.ok(run1.phases.schema.extendedRelationsCreated >= 16); // 8 ESS * 2 + domain employee FKs
  for (const essCol of EXPECTED_ESS_COLLECTIONS) {
    const fields = mock.collectionFields.get(essCol) || [];
    assert.ok(fields.some((f) => f.name === 'requester' && f.target === 'latticeEmployees' && f.foreignKey === 'requesterId'));
    assert.ok(fields.some((f) => f.name === 'assignee' && f.target === 'latticeEmployees' && f.foreignKey === 'assigneeId'));
  }

  // 4. All 15 ldx_* roles created/reused with exact RBAC
  for (const rName of EXPECTED_15_ROLES) {
    assert.ok(mock.roles.has(rName), `Missing role ${rName}`);
  }
  const salesCatalogRes = mock.roleResources.get('ldx_export_sales')?.get('latticeCustomProductCatalog');
  assert.ok(salesCatalogRes);
  assert.ok(!salesCatalogRes.actions.find((a) => a.name === 'view').fields.includes('unitCost'));
  const salesContractRes = mock.roleResources.get('ldx_export_sales')?.get('latticeCustomExportContracts');
  for (const act of salesContractRes.actions) {
    assert.ok(!(act.fields || []).includes('unitCost'));
    assert.ok(!(act.fields || []).includes('grossMargin'));
  }
  const auditorMap = mock.roleResources.get('ldx_auditor');
  for (const res of auditorMap.values()) {
    assert.deepEqual(res.actions.map((a) => a.name), ['view']);
  }

  // 5. Legacy demo portals disabled while admin-layout-model remains untouched & enabled
  assert.equal(run1.phases.portals.disabledDemoPortals.length, 7);
  for (const legacySlug of ['procurement', 'logistics', 'logistics-employee', 'incidents', 'services', 'cmms', 'partner-claims']) {
    assert.equal(mock.layouts.get(`ldx-portal-${legacySlug}`)?.enabled, false, `Legacy portal ${legacySlug} should be disabled`);
  }
  assert.equal(mock.layouts.get('admin-layout-model')?.enabled, true, 'admin-layout-model must remain untouched & enabled');

  // 6. All 9 Cuu Long portals, 52 pages, multi-block Role Cockpits, and role desktopRoutes granted
  assert.equal(run1.phases.portals.totalPagesCreated, 52);
  assert.ok(run1.phases.portals.totalDxosBlocksSaved >= 40);
  for (const [slug] of EXPECTED_9_PORTALS) {
    assert.equal(mock.layouts.get(`ldx-portal-${slug}`)?.enabled, true);
  }
  // Verify Role Cockpit sort = 1 on every portal and grid contains DxosPortalHeroBlockModel + TableBlockModel
  const myHrCockpitRoute = mock.routes.find((r) => r.type === 'flowPage' && r.title === 'Không gian Làm việc & Tự phục vụ');
  assert.equal(myHrCockpitRoute?.sort, 1);
  const myHrTab = mock.routes.find((r) => r.parentId === myHrCockpitRoute.id && r.type === 'tabs');
  const myHrGrid = [...mock.flowModels.values()].find((m) => m.parentId === myHrTab.schemaUid && m.subKey === 'grid');
  assert.ok(myHrGrid.props.rowOrder.length >= 4, 'Cockpit grid must hold multi-row DX-OS cockpit + seed table');
  assert.deepEqual(myHrGrid.props.sizes.dxos_row_2, [12, 12], 'Cockpit row 2 must be 2-column [12, 12]');

  // ── Run 2: Strict Idempotency Verification ──
  const callsBeforeRerun = mock.calls.length;
  const run2 = await provisionCuulongCore(
    {
      origin: 'http://127.0.0.1:13000',
      adminEmail: 'admin@nocobase.com',
      adminPassword: 'test-password',
      replaceDemoPortals: true,
      blueprintPath: BLUEPRINT_PATH,
    },
    { fetchImpl: mock.fetchImpl },
  );
  assert.equal(run2.result, 'PASS');
  const rerunCalls = mock.calls.slice(callsBeforeRerun);

  assert.equal(run2.phases.tenants.tenants.every((t) => t.departments.created === 0 && t.departments.reused === 8), true);
  assert.equal(run2.phases.schema.createdCount, 0);
  assert.equal(run2.phases.schema.updatedCount, 0);
  assert.equal(run2.phases.schema.reusedCount, 23);
  assert.equal(run2.phases.rbac.rolesCreated, 0);
  assert.equal(run2.phases.rbac.grantsCreated, 0);
  assert.equal(run2.phases.rbac.grantsUpdated, 0);
  assert.equal(run2.phases.portals.disabledDemoPortals.length, 0);
  assert.equal(run2.phases.portals.totalPagesCreated, 0);
  assert.equal(run2.phases.portals.totalPagesReused, 52);
  assert.equal(run2.phases.portals.totalDxosBlocksSaved, 0);
  assert.equal(run2.phases.portals.totalRouteGrantsAdded, 0);

  assert.equal(rerunCalls.filter((c) => c.apiPath === 'dxosBuilder:createDomain').length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath.endsWith('/fields:create')).length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath === 'flowSurfaces:applyBlueprint').length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath === 'flowModels:save').length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath.endsWith('/desktopRoutes:add')).length, 0);
});

test('provisionCuulongCore respects --only subset and --replace-demo-portals=false', async () => {
  const mock = createMockNocoBaseServer();
  const partial = await provisionCuulongCore(
    {
      origin: 'http://127.0.0.1:13000',
      adminPassword: 'test-password',
      only: ['tenants', 'portals'],
      replaceDemoPortals: false,
      blueprintPath: BLUEPRINT_PATH,
    },
    { fetchImpl: mock.fetchImpl },
  );
  assert.equal(partial.result, 'PASS');
  assert.ok(partial.phases.tenants);
  assert.equal(partial.phases.schema, undefined);
  assert.equal(partial.phases.rbac, undefined);
  assert.ok(partial.phases.portals);
  assert.equal(partial.phases.portals.disabledDemoPortals.length, 0);
  // Legacy demo portals stay enabled when replaceDemoPortals=false
  assert.equal(mock.layouts.get('ldx-portal-procurement')?.enabled, true);
  assert.equal(mock.layouts.get('admin-layout-model')?.enabled, true);
  assert.equal(mock.getAdminDefaultRole(), 'root');
});

// ── 4. Regression Tests for Uncommitted Fixes (§2.1 / §2.2) ────────────────

test('regression: provisionSchema defers ALL belongsTo relations (custom, allowlisted core, ESS) to post-domain fields:create and is idempotent', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  const mock = createMockNocoBaseServer({ seedLegacyPackTables: false });
  const api = async (path, opts = {}) => {
    const res = await mock.fetchImpl(
      new URL(path.startsWith('/') ? path : `/api/${path}`, 'http://127.0.0.1:13000'),
      {
        method: opts.method || 'GET',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer mock-root-jwt',
          'X-Role': 'root',
          ...(opts.headers || {}),
        },
        ...(opts.values !== undefined ? { body: JSON.stringify(opts.values) } : {}),
      },
    );
    const payload = await res.json();
    if (!res.ok) throw new Error(payload?.errors?.[0]?.message || `HTTP ${res.status}`);
    return payload.data !== undefined ? payload.data : payload;
  };

  const expectedTotalBelongsTo = bp.collections.reduce(
    (sum, c) => sum + c.fields.filter((f) => f.type === 'belongsTo').length,
    0,
  );
  assert.equal(expectedTotalBelongsTo, 50);

  const schemaRun1 = await provisionSchema(api, bp);
  assert.equal(schemaRun1.totalCollections, 23);
  assert.equal(schemaRun1.createdCount, 23);
  assert.equal(schemaRun1.extendedRelationsCreated, expectedTotalBelongsTo);

  // Every dxosBuilder:createDomain payload must contain ZERO type === 'belongsTo' fields
  const createDomainCalls = mock.calls
    .map((c, idx) => ({ ...c, idx }))
    .filter((c) => c.apiPath === 'dxosBuilder:createDomain');
  assert.equal(createDomainCalls.length, 23);

  const domainCallIndexByCol = new Map();
  for (const call of createDomainCalls) {
    const colName = call.body.collectionName;
    domainCallIndexByCol.set(colName, call.idx);
    const belongsToInDomain = (call.body.fields || []).filter((f) => f.type === 'belongsTo');
    assert.deepEqual(
      belongsToInDomain,
      [],
      `dxosBuilder:createDomain for ${colName} must NOT include belongsTo fields (found: ${belongsToInDomain.map((f) => f.name).join(', ')})`,
    );
  }

  // Every belongsTo field (custom->custom, custom->allowlisted core, ESS->latticeEmployees) must use fields:create AFTER createDomain
  const fieldsCreateCalls = mock.calls
    .map((c, idx) => ({ ...c, idx }))
    .filter((c) => /^collections\/[^/]+\/fields:create$/.test(c.apiPath));
  assert.equal(fieldsCreateCalls.length, expectedTotalBelongsTo);

  const createdRelKeys = new Set();
  for (const call of fieldsCreateCalls) {
    const colName = decodeURIComponent(call.apiPath.split('/')[1]);
    assert.equal(call.body.type, 'belongsTo');
    assert.equal(call.body.interface, 'obo');
    assert.ok(
      call.idx > domainCallIndexByCol.get(colName),
      `fields:create for ${colName}.${call.body.name} must run AFTER dxosBuilder:createDomain`,
    );
    createdRelKeys.add(`${colName}.${call.body.name}->${call.body.target}`);
  }

  // Verify specific cross-category belongsTo pairs called out in SPEC §2.2
  for (const requiredRel of [
    'latticeCustomFarmSources.location->latticeLocations',
    'latticeCustomFarmSources.supervisor->latticeEmployees',
    'latticeCustomHarvestBatches.farmSource->latticeCustomFarmSources',
    'latticeCustomColdEnergyLogs.asset->latticeAssets',
    'latticeCustomQaDeviations.incidentCase->latticeIncidentCases',
    'latticeCustomCustomsDocs.order->latticeOrders',
    'latticeCustomCustomsDocs.exportContract->latticeCustomExportContracts',
    ...EXPECTED_ESS_COLLECTIONS.flatMap((c) => [
      `${c}.requester->latticeEmployees`,
      `${c}.assignee->latticeEmployees`,
    ]),
  ]) {
    assert.ok(createdRelKeys.has(requiredRel), `Missing deferred belongsTo fields:create for ${requiredRel}`);
  }

  // Re-running provisionSchema must be strictly idempotent with 0 fields:create calls
  const callsBeforeRerun = mock.calls.length;
  const schemaRun2 = await provisionSchema(api, bp);
  const rerunCalls = mock.calls.slice(callsBeforeRerun);
  assert.equal(schemaRun2.createdCount, 0);
  assert.equal(schemaRun2.updatedCount, 0);
  assert.equal(schemaRun2.reusedCount, 23);
  assert.equal(schemaRun2.extendedRelationsCreated, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath === 'dxosBuilder:createDomain').length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath.endsWith('/fields:create')).length, 0);
});

test('regression: flowSurfaces:applyBlueprint defaults.collections includes >8 UI fields and 1-hop targets while filtering primaryKey, hasMany, and non-UI fields', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  const mock = createMockNocoBaseServer();
  const res = await provisionCuulongCore(
    {
      origin: 'http://127.0.0.1:13000',
      adminPassword: 'test-password',
      replaceDemoPortals: true,
      blueprintPath: BLUEPRINT_PATH,
    },
    { fetchImpl: mock.fetchImpl },
  );
  assert.equal(res.result, 'PASS');

  const applyCalls = mock.calls.filter((c) => c.apiPath === 'flowSurfaces:applyBlueprint');
  assert.equal(applyCalls.length, 52);

  // Global invariant: no defaults.collections.*.fieldGroups ever cites a field missing from live fields:list, primaryKey, hasMany, or lacking interface
  const pageByKey = new Map();
  for (const portal of bp.portals) {
    for (const pg of portal.pages) {
      pageByKey.set(pg.tableBlock.key, pg);
    }
  }
  for (const call of applyCalls) {
    const tblKey = call.body?.tabs?.[0]?.blocks?.[0]?.key;
    const matchedPage = pageByKey.get(tblKey);
    const hasOmitFormFields = Array.isArray(matchedPage?.omitFormFields) && matchedPage.omitFormFields.length > 0;
    const defaultsCols = call.body?.defaults?.collections || {};
    for (const [colName, colCfg] of Object.entries(defaultsCols)) {
      const liveFields = mock.collectionFields.get(colName) || [];
      assert.ok(liveFields.length > 0, `Mock missing live fields for ${colName}`);
      const validUiNames = new Set(
        liveFields
          .filter((f) => f?.name && f?.interface && f?.type !== 'hasMany' && !f?.primaryKey)
          .map((f) => f.name),
      );
      const flattened = colCfg.fieldGroups.flatMap((g) => g.fields);
      if (!hasOmitFormFields) {
        assert.ok(flattened.length > 8, `${colName} fieldGroups should only be emitted when > 8 UI fields exist (got ${flattened.length})`);
      } else {
        assert.ok(flattened.length > 0, `${colName} fieldGroups must be non-empty`);
      }
      for (const fld of flattened) {
        assert.ok(validUiNames.has(fld), `applyBlueprint defaults.collections.${colName} referenced invalid/non-UI/missing field "${fld}"`);
        assert.notEqual(fld, 'id', `${colName} fieldGroups must exclude primaryKey id`);
      }
    }
  }

  // Core collection (latticeOrders on coldchain/coldchain-orders): >8 UI fields, retains organizationId, excludes id/hasMany/non-UI FKs, includes 1-hop latticeEmployees
  const ordersCall = applyCalls.find(
    (c) => c.body?.navigation?.layoutUid === 'ldx-portal-coldchain' && c.body?.tabs?.[0]?.blocks?.[0]?.collection === 'latticeOrders',
  );
  assert.ok(ordersCall, 'Missing applyBlueprint call for coldchain/latticeOrders');
  const ordersDefaults = ordersCall.body?.defaults?.collections;
  assert.ok(ordersDefaults?.latticeOrders?.fieldGroups, 'latticeOrders must have defaults.collections.latticeOrders.fieldGroups');
  const ordersFlat = ordersDefaults.latticeOrders.fieldGroups.flatMap((g) => g.fields);
  assert.ok(ordersFlat.includes('organizationId'), 'Core collection fieldGroups must retain organizationId when in live UI fields');
  assert.ok(ordersFlat.includes('requester'), 'latticeOrders fieldGroups must include belongsTo UI field requester');
  assert.ok(!ordersFlat.includes('id'), 'latticeOrders fieldGroups must exclude primaryKey id');
  assert.ok(!ordersFlat.includes('orderLines'), 'latticeOrders fieldGroups must exclude hasMany orderLines');
  assert.ok(!ordersFlat.includes('requesterId'), 'latticeOrders fieldGroups must exclude raw FK requesterId lacking interface');
  assert.ok(!ordersFlat.includes('amendedFromId'), 'latticeOrders fieldGroups must exclude fields absent from live fields:list');

  assert.ok(ordersDefaults?.latticeEmployees?.fieldGroups, 'latticeOrders 1-hop target latticeEmployees (>8 UI fields) must be in defaults.collections');
  const empFlat = ordersDefaults.latticeEmployees.fieldGroups.flatMap((g) => g.fields);
  assert.ok(!empFlat.includes('id'));
  assert.ok(!empFlat.includes('leaveRequests'), 'latticeEmployees fieldGroups must exclude hasMany leaveRequests');
  assert.ok(!empFlat.includes('departmentId'), 'latticeEmployees fieldGroups must exclude raw FK departmentId lacking interface');
  assert.ok(!ordersDefaults?.latticeDepartments, '1-hop target latticeDepartments (<=8 UI fields) must NOT be emitted in defaults.collections');

  // Custom collection (latticeCustomHarvestBatches on sourcing/sourcing-batches): includes 1-hop custom & core targets (>8 UI fields) and excludes raw FKs
  const batchesCall = applyCalls.find(
    (c) => c.body?.navigation?.layoutUid === 'ldx-portal-sourcing' && c.body?.tabs?.[0]?.blocks?.[0]?.key === 'sourcing-batches-tbl',
  );
  assert.ok(batchesCall, 'Missing applyBlueprint call for sourcing-batches');
  const batchesDefaults = batchesCall.body?.defaults?.collections;
  for (const expectedCol of [
    'latticeCustomHarvestBatches',
    'latticeCustomFarmSources',
    'latticeCustomSuppliers',
    'latticeCustomProductCatalog',
    'latticeEmployees',
  ]) {
    assert.ok(batchesDefaults?.[expectedCol]?.fieldGroups, `Expected ${expectedCol} in sourcing-batches defaults.collections`);
  }
  const batchesFlat = batchesDefaults.latticeCustomHarvestBatches.fieldGroups.flatMap((g) => g.fields);
  assert.ok(!batchesFlat.includes('farmSourceId'), 'Custom collection fieldGroups must exclude raw FK farmSourceId');

  // Export contracts (1-hop on export-customs & partner-claims): >8 UI fields included, <=8 (latticeCustomBuyers) excluded
  const claimsCall = applyCalls.find(
    (c) => c.body?.navigation?.layoutUid === 'ldx-portal-finance' && c.body?.tabs?.[0]?.blocks?.[0]?.collection === 'latticeCustomPartnerClaims',
  );
  assert.ok(claimsCall);
  assert.ok(claimsCall.body?.defaults?.collections?.latticeCustomPartnerClaims?.fieldGroups);
  assert.ok(claimsCall.body?.defaults?.collections?.latticeCustomExportContracts?.fieldGroups);
  assert.equal(claimsCall.body?.defaults?.collections?.latticeCustomBuyers, undefined, 'latticeCustomBuyers (<=8 UI fields) should omit fieldGroups');

  // Isolated provisionPortals test: verify liveFields filtering drops custom-injected hasMany, primaryKey, and no-interface fields on a single portal
  const miniMock = createMockNocoBaseServer();
  miniMock.collectionFields.set('latticeOrders', [
    { name: 'id', type: 'bigInt', interface: 'integer', primaryKey: true },
    { name: 'organizationId', type: 'string', interface: 'input' },
    { name: 'code', type: 'string', interface: 'input' },
    { name: 'name', type: 'string', interface: 'input' },
    { name: 'description', type: 'text', interface: 'textarea' },
    { name: 'category', type: 'string', interface: 'select' },
    { name: 'customer', type: 'string', interface: 'input' },
    { name: 'origin', type: 'string', interface: 'input' },
    { name: 'destination', type: 'string', interface: 'input' },
    { name: 'status', type: 'string', interface: 'select' },
    { name: 'secretInternalCol', type: 'string' }, // no interface -> must be excluded
    { name: 'syntheticPk', type: 'string', interface: 'input', primaryKey: true }, // primaryKey -> must be excluded
    { name: 'orderLines', type: 'hasMany', interface: 'o2m', target: 'latticeOrderLines' }, // hasMany -> must be excluded
  ]);
  const miniBp = structuredClone(bp);
  miniBp.portals = [bp.portals.find((p) => p.slug === 'coldchain')];
  const miniApi = async (path, opts = {}) => {
    const r = await miniMock.fetchImpl(
      new URL(path.startsWith('/') ? path : `/api/${path}`, 'http://127.0.0.1:13000'),
      {
        method: opts.method || 'GET',
        headers: { 'content-type': 'application/json', authorization: 'Bearer mock-root-jwt', 'X-Role': 'root' },
        ...(opts.values !== undefined ? { body: JSON.stringify(opts.values) } : {}),
      },
    );
    const p = await r.json();
    return p.data !== undefined ? p.data : p;
  };
  await provisionPortals(miniApi, miniBp, { replaceDemoPortals: false });
  const miniOrdersCall = miniMock.calls.find(
    (c) => c.apiPath === 'flowSurfaces:applyBlueprint' && c.body?.tabs?.[0]?.blocks?.[0]?.collection === 'latticeOrders',
  );
  const miniFlat = miniOrdersCall.body.defaults.collections.latticeOrders.fieldGroups.flatMap((g) => g.fields);
  assert.ok(!miniFlat.includes('secretInternalCol'));
  assert.ok(!miniFlat.includes('syntheticPk'));
  assert.ok(!miniFlat.includes('orderLines'));
  assert.ok(!miniFlat.includes('amendedFromId'));
});

test('regression: executive-governance backs TableBlockModel with latticeCustomPartnerClaims and grants view to director & auditor', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  const execPortal = bp.portals.find((p) => p.slug === 'executive');
  assert.ok(execPortal, 'Missing executive portal');
  const govPage = execPortal.pages.find((pg) => pg.key === 'executive-governance');
  assert.ok(govPage, 'Missing executive-governance page');

  assert.equal(govPage.tableBlock.key, 'exec-audit-claims-tbl');
  assert.equal(govPage.tableBlock.collection, 'latticeCustomPartnerClaims');
  assert.notEqual(govPage.tableBlock.collection, 'latticeDecisionTables');
  for (const reqField of ['claimCode', 'settlementStatus', 'merkleRoot']) {
    assert.ok(
      govPage.tableBlock.fields.includes(reqField),
      `executive-governance tableBlock missing required field ${reqField}`,
    );
  }

  for (const roleName of ['ldx_director', 'ldx_auditor']) {
    const role = bp.roles.find((r) => r.name === roleName);
    const grant = role?.grants?.find((g) => g.collectionName === 'latticeCustomPartnerClaims');
    assert.ok(grant, `${roleName} missing grant on latticeCustomPartnerClaims`);
    assert.ok(grant.actions.includes('view'), `${roleName} must hold view permission on latticeCustomPartnerClaims`);
  }

  // Also verify provisioned applyBlueprint payload targets latticeCustomPartnerClaims
  const mock = createMockNocoBaseServer();
  await provisionCuulongCore(
    {
      origin: 'http://127.0.0.1:13000',
      adminPassword: 'test-password',
      blueprintPath: BLUEPRINT_PATH,
    },
    { fetchImpl: mock.fetchImpl },
  );
  const govApply = mock.calls.find(
    (c) => c.apiPath === 'flowSurfaces:applyBlueprint'
      && c.body?.navigation?.layoutUid === 'ldx-portal-executive'
      && c.body?.tabs?.[0]?.blocks?.[0]?.key === 'exec-audit-claims-tbl',
  );
  assert.ok(govApply, 'Missing applyBlueprint call for executive-governance');
  assert.equal(govApply.body.tabs[0].blocks[0].collection, 'latticeCustomPartnerClaims');
  assert.ok(govApply.body.defaults?.collections?.latticeCustomPartnerClaims?.fieldGroups);
});

test('regression: ldx_sourcing holds latticeAssets:view for IT/OT MCP tools while ldx_admin keeps allowConfigure: false', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  const sourcing = bp.roles.find((r) => r.name === 'ldx_sourcing');
  assert.ok(sourcing, 'Missing ldx_sourcing role');
  const assetsGrant = sourcing.grants.find((g) => g.collectionName === 'latticeAssets');
  assert.ok(assetsGrant, 'ldx_sourcing missing latticeAssets grant');
  assert.deepEqual(assetsGrant.actions, ['view']);
  assert.equal(assetsGrant.scopeMode, 'all_in_org');

  const ldxAdmin = bp.roles.find((r) => r.name === 'ldx_admin');
  assert.ok(ldxAdmin, 'Missing ldx_admin role');
  assert.equal(ldxAdmin.allowConfigure, false);

  const mock = createMockNocoBaseServer();
  const res = await provisionCuulongCore(
    {
      origin: 'http://127.0.0.1:13000',
      adminPassword: 'test-password',
      only: ['rbac'],
      blueprintPath: BLUEPRINT_PATH,
    },
    { fetchImpl: mock.fetchImpl },
  );
  assert.equal(res.result, 'PASS');
  const sourcingAssets = mock.roleResources.get('ldx_sourcing')?.get('latticeAssets');
  assert.ok(sourcingAssets, 'provisionCuulongCore must create latticeAssets grant for ldx_sourcing');
  assert.deepEqual(sourcingAssets.actions.map((a) => a.name), ['view']);
});
