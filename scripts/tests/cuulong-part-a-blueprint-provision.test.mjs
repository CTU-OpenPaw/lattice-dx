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
  TITLE_FIELD_BY_COLLECTION,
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
import { runBlueprintCli } from '../build-cuulong-blueprint.mjs';
import { extractDxosBlockCollections } from '../lib/cuulong-shared-pages.mjs';

const BLUEPRINT_PATH = fileURLToPath(new URL('../fixtures/cuulong-schema-portals-blueprint.json', import.meta.url));
const PROVISIONER_PATH = fileURLToPath(new URL('../provision-cuulong-core.mjs', import.meta.url));
const SHARED_PAGES_PATH = fileURLToPath(new URL('../lib/cuulong-shared-pages.mjs', import.meta.url));
const BUILDER_PATH = fileURLToPath(new URL('../lib/cuulong-blueprint-builder.mjs', import.meta.url));
const CLI_PATH = fileURLToPath(new URL('../build-cuulong-blueprint.mjs', import.meta.url));
const TEST_PATH = fileURLToPath(import.meta.url);
const CUSTOM_COLLECTION_RE = /^latticeCustom[A-Z][A-Za-z0-9]{1,40}$/;

const EXPECTED_TENANT_IDS = ['cuulong-aqua', 'cuulong-agro'];
const EXPECTED_DEPT_CODES = [
  'DEPT-FARM', 'DEPT-PLANT', 'DEPT-QA', 'DEPT-COLD',
  'DEPT-SALES', 'DEPT-HR', 'DEPT-FIN', 'DEPT-AUDIT',
];
const EXPECTED_ESS_8_COLLECTIONS = [
  'latticeCustomExpenseClaims',
  'latticeCustomPayslips',
  'latticeCustomInsuranceBenefits',
  'latticeCustomAttendanceShifts',
  'latticeCustomLeaveRequests',
  'latticeCustomWorkerSupport',
  'latticeCustomTrainingHse',
  'latticeCustomPersonalTrackers',
];
const EXPECTED_ESS_9_COLLECTIONS = [
  ...EXPECTED_ESS_8_COLLECTIONS,
  'latticeCustomItAssets',
];
const EXPECTED_18_ROLES = [
  'ldx_farm_supervisor', 'ldx_sourcing', 'ldx_plant_ops', 'ldx_ot_engineer',
  'ldx_qa_inspector', 'ldx_qa_manager', 'ldx_warehouse', 'ldx_dispatcher',
  'ldx_driver', 'ldx_export_sales', 'ldx_hr', 'ldx_finance',
  'ldx_auditor', 'ldx_director', 'ldx_admin',
  'ldx_it_admin', 'ldx_legal_counsel', 'ldx_pmo_lead',
];
const EXPECTED_12_PORTALS = [
  ['my-hr', 18],
  ['sourcing', 16],
  ['production', 16],
  ['qa-haccp', 15],
  ['coldchain', 15],
  ['export-sales', 16],
  ['hr-hse', 16],
  ['finance', 16],
  ['admin-it', 14],
  ['legal-compliance', 14],
  ['projects-okr', 13],
  ['executive', 15],
];

// ── 1. Blueprint Structural & Governance Contract Tests ────────────────────

test('blueprint defines 2 RLS tenants x 8 departments, 34 custom collections (9 ESS), 18 roles, 12 portals x 184 pages', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  const stats = validateBlueprint(bp);
  assert.deepEqual(stats, {
    tenants: 2,
    collections: 34,
    essCollections: 9,
    roles: 18,
    portals: 12,
    pages: 184,
  });
  assert.deepEqual(bp.tenants.map((t) => t.organizationId), EXPECTED_TENANT_IDS);
  for (const tenant of bp.tenants) {
    assert.deepEqual(tenant.departments.map((d) => d.code), EXPECTED_DEPT_CODES);
  }
});

test('blueprint 34 latticeCustom* collections match naming regex, strict acyclic topological FK order, and pack compat', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  assert.equal(bp.collections.length, 34);

  const indexByName = new Map();
  bp.collections.forEach((col, idx) => {
    assert.match(col.collectionName, CUSTOM_COLLECTION_RE, `Bad collection name: ${col.collectionName}`);
    assert.ok(!indexByName.has(col.collectionName), `Duplicate collection: ${col.collectionName}`);
    indexByName.set(col.collectionName, idx);
  });

  for (const reqNew of [
    'latticeCustomAnnouncements',
    'latticeCustomResourceBookings',
    'latticeCustomItAssets',
    'latticeCustomCrmLeads',
    'latticeCustomSalesQuotes',
    'latticeCustomCorporateContracts',
    'latticeCustomComplianceLicenses',
    'latticeCustomRecruitmentOpenings',
    'latticeCustomDepartmentBudgets',
    'latticeCustomProjects',
    'latticeCustomProjectTasks',
  ]) {
    assert.ok(indexByName.has(reqNew), `Missing new collection ${reqNew}`);
  }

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

  // All 9 ESS collections define requester (requesterId) & assignee (assigneeId) -> latticeEmployees
  const essNames = bp.collections.filter((c) => c.isEss).map((c) => c.collectionName);
  assert.deepEqual(essNames, EXPECTED_ESS_9_COLLECTIONS);
  for (const essName of EXPECTED_ESS_9_COLLECTIONS) {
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

test('blueprint RBAC enforces ESS own-scope, salaryBandVnd & sales redaction, director/auditor 100% read-only, and driver no-incidents', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  assert.deepEqual(bp.roles.map((r) => r.name), EXPECTED_18_ROLES);

  const nonHrRoles = EXPECTED_18_ROLES.filter((r) => !['ldx_hr', 'ldx_director', 'ldx_auditor', 'ldx_admin'].includes(r));
  for (const roleName of nonHrRoles) {
    const role = bp.roles.find((r) => r.name === roleName);
    for (const essCol of EXPECTED_ESS_8_COLLECTIONS) {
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

  // 9th ESS collection latticeCustomItAssets: general roles own-scoped; ldx_it_admin/hr/finance/director/auditor/admin org-wide read
  const itAssetOrgReadRoles = new Set(['ldx_it_admin', 'ldx_hr', 'ldx_finance', 'ldx_director', 'ldx_auditor', 'ldx_admin']);
  for (const role of bp.roles) {
    const grant = role.grants.find((g) => g.collectionName === 'latticeCustomItAssets');
    assert.ok(grant, `Role ${role.name} missing grant for latticeCustomItAssets`);
    if (itAssetOrgReadRoles.has(role.name)) {
      assert.equal(grant.scopeMode, 'all_in_org', `${role.name} must have all_in_org on ItAssets`);
    } else {
      assert.equal(grant.scopeMode, 'own', `${role.name} must have own scope on ItAssets`);
      assert.ok(!grant.actions.includes('export'));
    }
  }

  // ldx_hr gets org-wide ESS management with export on original 8 HR ESS tables
  const hr = bp.roles.find((r) => r.name === 'ldx_hr');
  for (const essCol of EXPECTED_ESS_8_COLLECTIONS) {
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

  // salaryBandVnd strictly gated to HR, Finance, Director, Auditor, Admin
  const salaryAllowed = new Set(['ldx_hr', 'ldx_finance', 'ldx_director', 'ldx_auditor', 'ldx_admin']);
  for (const role of bp.roles) {
    const g = role.grants.find((x) => x.collectionName === 'latticeCustomRecruitmentOpenings');
    if (salaryAllowed.has(role.name)) {
      assert.ok(g && g.readableFields.includes('salaryBandVnd'), `${role.name} should read salaryBandVnd`);
    } else if (g) {
      assert.ok(g.hideLockedFromView && g.lockedFields.includes('salaryBandVnd'));
      assert.ok(!g.readableFields.includes('salaryBandVnd'));
    }
  }

  // ldx_plant_ops also hides unitCost on latticeCustomProductCatalog
  const plantOps = bp.roles.find((r) => r.name === 'ldx_plant_ops');
  const plantCatGrant = plantOps.grants.find((g) => g.collectionName === 'latticeCustomProductCatalog');
  assert.ok(plantCatGrant && !plantCatGrant.readableFields.includes('unitCost'));
  assert.equal(plantCatGrant.hideLockedFromView, true);

  // ldx_auditor & ldx_director are strictly 100% read-only across all 46 tables
  for (const roName of ['ldx_auditor', 'ldx_director']) {
    const roRole = bp.roles.find((r) => r.name === roName);
    assert.ok(roRole.grants.length >= 46, `${roName} must cover all 46 domain tables`);
    for (const grant of roRole.grants) {
      assert.deepEqual(grant.actions, ['view'], `${roName} must be strictly view-only on ${grant.collectionName}`);
    }
    assert.equal(roRole.portalAccess.length, 12);
  }

  // ldx_driver strictly excluded from latticeIncidentCases
  const driver = bp.roles.find((r) => r.name === 'ldx_driver');
  assert.equal(driver.grants.some((g) => g.collectionName === 'latticeIncidentCases'), false);

  // All 18 roles have view on Company Directory (latticeDepartments & latticeEmployees including belongsTo 'department')
  for (const role of bp.roles) {
    assert.ok(role.grants.some((g) => g.collectionName === 'latticeDepartments' && g.actions.includes('view')));
    const empGrant = role.grants.find((g) => g.collectionName === 'latticeEmployees' && g.actions.includes('view'));
    assert.ok(empGrant, `${role.name} missing view on latticeEmployees`);
    assert.ok(empGrant.readableFields.includes('department'), `${role.name} readableFields on latticeEmployees must include belongsTo department`);
  }

  // Bug 2 regression: writableFields & readableFields MUST include belongsTo association field names (for RecordSelectFieldModel pickers)
  const expSales = bp.roles.find((r) => r.name === 'ldx_export_sales');
  const crmGrant = expSales.grants.find((g) => g.collectionName === 'latticeCustomCrmLeads');
  for (const relName of ['assignee', 'requester', 'department']) {
    assert.ok(crmGrant.readableFields.includes(relName), `CrmLeads readableFields missing belongsTo ${relName}`);
    assert.ok(crmGrant.writableFields.includes(relName), `CrmLeads writableFields missing belongsTo ${relName}`);
  }
  const quotesGrant = expSales.grants.find((g) => g.collectionName === 'latticeCustomSalesQuotes');
  for (const relName of ['lead', 'buyer', 'requester', 'assignee']) {
    assert.ok(quotesGrant.readableFields.includes(relName), `SalesQuotes readableFields missing belongsTo ${relName}`);
    assert.ok(quotesGrant.writableFields.includes(relName), `SalesQuotes writableFields missing belongsTo ${relName}`);
  }
  const claimsSalesGrant = expSales.grants.find((g) => g.collectionName === 'latticeCustomPartnerClaims');
  assert.ok(claimsSalesGrant.writableFields.includes('buyer') && claimsSalesGrant.writableFields.includes('exportContract'));

  const pmoLead = bp.roles.find((r) => r.name === 'ldx_pmo_lead');
  const pmoProjGrant = pmoLead.grants.find((g) => g.collectionName === 'latticeCustomProjects');
  assert.ok(pmoProjGrant.writableFields.includes('department') && pmoProjGrant.writableFields.includes('requester') && pmoProjGrant.writableFields.includes('assignee'));
  const pmoTaskGrant = pmoLead.grants.find((g) => g.collectionName === 'latticeCustomProjectTasks');
  for (const relName of ['project', 'department', 'requester', 'assignee']) {
    assert.ok(pmoTaskGrant.readableFields.includes(relName), `ProjectTasks readableFields missing belongsTo ${relName}`);
    assert.ok(pmoTaskGrant.writableFields.includes(relName), `ProjectTasks writableFields missing belongsTo ${relName}`);
  }

  const itAdmin = bp.roles.find((r) => r.name === 'ldx_it_admin');
  const bookingsItGrant = itAdmin.grants.find((g) => g.collectionName === 'latticeCustomResourceBookings');
  for (const relName of ['requester', 'assignee', 'department']) {
    assert.ok(bookingsItGrant.writableFields.includes(relName), `ResourceBookings writableFields missing belongsTo ${relName}`);
  }
  const sourcing = bp.roles.find((r) => r.name === 'ldx_sourcing');
  const batchSourcingGrant = sourcing.grants.find((g) => g.collectionName === 'latticeCustomHarvestBatches');
  for (const relName of ['farmSource', 'supplier', 'sku', 'inspector']) {
    assert.ok(batchSourcingGrant.writableFields.includes(relName), `HarvestBatches writableFields missing belongsTo ${relName}`);
  }
});

test('blueprint 12 portals x 3 tabs x 184 pages have zero dxosBlocks:[], valid kanban/calendar rules, and Zero-403 matrix across all dxosBlocks', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  assert.deepEqual(
    bp.portals.map((p) => [p.slug, p.pages.length]),
    EXPECTED_12_PORTALS,
  );
  const totalPages = bp.portals.reduce((sum, p) => sum + p.pages.length, 0);
  assert.equal(totalPages, 184);

  const colFields = new Map();
  const colFieldDefs = new Map();
  for (const [k, list] of Object.entries(bp.coreCollections)) {
    colFields.set(k, new Set(list));
    colFieldDefs.set(k, new Map(list.map((f) => [f, { name: f, type: f === 'createdAt' || f === 'updatedAt' ? 'datetime' : 'string' }])));
  }
  for (const col of bp.collections) {
    const s = new Set(['id', 'createdAt', 'updatedAt', 'organizationId']);
    const defs = new Map([
      ['id', { name: 'id', type: 'bigInt' }],
      ['createdAt', { name: 'createdAt', type: 'datetime' }],
      ['updatedAt', { name: 'updatedAt', type: 'datetime' }],
      ['organizationId', { name: 'organizationId', type: 'string' }],
    ]);
    for (const f of col.fields) {
      s.add(f.name);
      defs.set(f.name, f);
      if (f.type === 'belongsTo') {
        const fk = f.foreignKey || `${f.name}Id`;
        s.add(fk);
        defs.set(fk, { name: fk, type: 'bigInt' });
      }
    }
    colFields.set(col.collectionName, s);
    colFieldDefs.set(col.collectionName, defs);
  }
  const roleGrants = new Map(bp.roles.map((r) => [r.name, new Map(r.grants.map((g) => [g.collectionName, g]))]));

  const blocksByPortal = new Map();
  for (const portal of bp.portals) {
    const topGroups = [...new Set(portal.pages.map((pg) => pg.groupTitle))];
    assert.equal(topGroups.length, 3, `Portal ${portal.slug} must have 3 top-bar tabs`);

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
      assert.ok(Array.isArray(page.dxosBlocks) && page.dxosBlocks.length > 0, `${portal.slug}/${page.key} must not have empty dxosBlocks`);
      const usedCollections = new Set([page.tableBlock.collection, ...extractDxosBlockCollections(page.dxosBlocks)]);
      const tblFieldSet = colFields.get(page.tableBlock.collection);
      assert.ok(tblFieldSet, `Unknown table collection ${page.tableBlock.collection}`);
      for (const fld of page.tableBlock.fields) {
        assert.ok(tblFieldSet.has(fld), `Invalid table field ${page.tableBlock.collection}.${fld}`);
      }

      for (const blk of page.dxosBlocks) {
        assert.ok(REGISTERED_DXOS_BLOCK_MODELS.has(blk.use), `Unregistered block ${blk.use}`);
        allPortalUses.add(blk.use);
      }

      if (Array.isArray(page.tabs)) {
        for (const tab of page.tabs) {
          for (const blk of tab.blocks || []) {
            if (blk.type === 'kanban') {
              assert.ok(Array.isArray(blk.fields) && blk.fields.length <= 2, `Kanban ${blk.key} must have <= 2 fields`);
              assert.equal(Object.hasOwn(blk, 'fieldsLayout'), false);
              assert.equal(Object.hasOwn(blk, 'recordActions'), false);
              const gf = colFieldDefs.get(blk.collection)?.get(blk.settings?.groupField);
              assert.ok(gf && Array.isArray(gf.enumOptions) && gf.enumOptions.length > 0, `Kanban ${blk.key} groupField missing colored enum`);
            } else if (blk.type === 'calendar') {
              assert.equal(Object.hasOwn(blk, 'fields'), false);
              assert.equal(Object.hasOwn(blk, 'fieldGroups'), false);
              assert.equal(Object.hasOwn(blk, 'recordActions'), false);
              const sf = colFieldDefs.get(blk.collection)?.get(blk.settings?.startField);
              const ef = colFieldDefs.get(blk.collection)?.get(blk.settings?.endField);
              assert.equal(sf?.type, 'datetime', `Calendar ${blk.key} startField must be datetime`);
              assert.equal(ef?.type, 'datetime', `Calendar ${blk.key} endField must be datetime`);
            }
          }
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
  for (const slug of ['my-hr', 'qa-haccp', 'admin-it', 'legal-compliance', 'projects-okr']) {
    assert.ok(blocksByPortal.get(slug).has('DxosParaVaultBlockModel'), `${slug} must include DxosParaVaultBlockModel`);
  }
  for (const slug of ['qa-haccp', 'executive']) {
    assert.ok(blocksByPortal.get(slug).has('DxosAiProposalBlockModel'), `${slug} must include DxosAiProposalBlockModel`);
  }

  // Bug 1 regression: ZERO DxosBiChartBlockModel blocks anywhere in 184 pages may target META_EXCLUDED_COLLECTIONS (esp. latticeEmployees, latticeIncidentRules)
  const META_EXCLUDED_BI_COLLECTIONS = new Set([
    'latticeEmployees', 'latticeIncidentRules', 'latticeNotifications', 'latticeSlaPolicies',
    'latticeParaChunks', 'latticeTelemetryPoints', 'latticeTwinShadows', 'latticeIotDevices',
    'latticeBrokerSubscriptions', 'latticeContextOutbox', 'latticeDataQuarantine',
    'latticeDecisionTables', 'latticeOrganizations', 'latticeApps', 'latticePortals',
    'users', 'roles', 'aiEmployees',
  ]);
  for (const portal of bp.portals) {
    for (const page of portal.pages) {
      for (const blk of page.dxosBlocks) {
        if (blk.use === 'DxosBiChartBlockModel') {
          assert.equal(
            META_EXCLUDED_BI_COLLECTIONS.has(blk.config?.collection),
            false,
            `BI chart on ${portal.slug}/${page.key} targets forbidden collection ${blk.config?.collection}`,
          );
        }
      }
    }
  }

  // Export-sales views must never expose redacted columns unitCost / grossMargin
  const exportPortal = bp.portals.find((p) => p.slug === 'export-sales');
  for (const page of exportPortal.pages) {
    assert.ok(!page.tableBlock.fields.includes('unitCost'), `export-sales/${page.key} table leaks unitCost`);
    assert.ok(!page.tableBlock.fields.includes('grossMargin'), `export-sales/${page.key} table leaks grossMargin`);
  }
});

test('build-cuulong-blueprint.mjs --check verifies byte-identical deterministic JSON & Zero-403 matrix', async () => {
  const report = await runBlueprintCli({ mode: 'check', outPath: BLUEPRINT_PATH });
  assert.equal(report.result, 'PASS');
  assert.equal(report.deterministic, true);
  assert.equal(report.zero403Verified, true);
  assert.equal(report.collections, 34);
  assert.equal(report.essCollections, 9);
  assert.equal(report.roles, 18);
  assert.equal(report.portals, 12);
  assert.equal(report.totalPages, 184);
  assert.equal(report.totalTabs, 36);
});

test('owned Part A Track 1 & M2 files contain zero forbidden workflow-engine strings', async () => {
  const forbiddenRe = new RegExp(`n${8}n`, 'i');
  for (const filePath of [BLUEPRINT_PATH, PROVISIONER_PATH, SHARED_PAGES_PATH, BUILDER_PATH, CLI_PATH, TEST_PATH]) {
    const content = await readFile(filePath, 'utf8');
    assert.equal(forbiddenRe.test(content), false, `Forbidden string detected in ${filePath}`);
  }
});

// ── 2. Loopback Guard, CLI Parser, TitleField & Dry-Run Tests ──────────────

test('loopback guard, CLI argument parser (--rebuild-portals), TITLE_FIELD_BY_COLLECTION, and dry-run work cleanly', async () => {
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
    '--rebuild-portals',
    '--dry-run',
    '--only=portals,tenants',
  ], {});
  assert.equal(parsed.origin, 'http://127.0.0.1:13000');
  assert.equal(parsed.replaceDemoPortals, false);
  assert.equal(parsed.rebuildPortals, true);
  assert.equal(parsed.dryRun, true);
  assert.deepEqual(parsed.only, ['tenants', 'portals']);

  const parsedFalse = parseProvisionArgs(['--rebuild-portals=false'], {});
  assert.equal(parsedFalse.rebuildPortals, false);

  assert.throws(() => parseProvisionArgs(['--only=unknown'], {}));
  assert.throws(() => parseProvisionArgs(['--invalid-flag'], {}));

  // TITLE_FIELD_BY_COLLECTION & colored enumOptions in buildNocoBaseFieldPayload
  const projectTaskField = buildNocoBaseFieldPayload({
    name: 'project',
    type: 'belongsTo',
    title: 'Thuộc dự án',
    target: 'latticeCustomProjects',
    foreignKey: 'projectId',
  });
  assert.equal(projectTaskField.uiSchema['x-component-props'].fieldNames.label, 'projectName');
  assert.equal(TITLE_FIELD_BY_COLLECTION.latticeCustomItAssets, 'assetName');
  assert.equal(TITLE_FIELD_BY_COLLECTION.latticeCustomSalesQuotes, 'quoteTitle');
  assert.equal(TITLE_FIELD_BY_COLLECTION.latticeCustomCorporateContracts, 'contractTitle');

  const coloredSelect = buildNocoBaseFieldPayload({
    name: 'status',
    type: 'string',
    title: 'Trạng thái',
    enumValues: ['open', 'done'],
    enumOptions: [
      { value: 'open', label: 'open', color: 'blue' },
      { value: 'done', label: 'done', color: 'green' },
    ],
  });
  assert.deepEqual(coloredSelect.uiSchema.enum, [
    { value: 'open', label: 'open', color: 'blue' },
    { value: 'done', label: 'done', color: 'green' },
  ]);

  let fetchCalled = false;
  const dryReport = await provisionCuulongCore(
    { origin: 'http://127.0.0.1:13000', dryRun: true, blueprintPath: BLUEPRINT_PATH },
    { fetchImpl: async () => { fetchCalled = true; throw new Error('Should not fetch in dryRun'); } },
  );
  assert.equal(dryReport.result, 'DRY_RUN');
  assert.equal(dryReport.dryRun, true);
  assert.equal(dryReport.planned.collections, 34);
  assert.equal(dryReport.planned.pages, 184);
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

function createMockNocoBaseServer({ seedLegacyPackTables = true, omitAiEmployees = [] } = {}) {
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
  const omitAiSet = new Set(omitAiEmployees);
  const aiEmployees = [
    'dxos-hr-ess',
    'dxos-aqua-sourcing',
    'dxos-production-mes',
    'dxos-qa-inspector',
    'dxos-qa-haccp-mgr',
    'dxos-driver-assistant',
    'dxos-coldchain-ops',
    'dxos-export-sales',
    'dxos-hr-hse',
    'dxos-finance-ap',
    'dxos-auditor',
    'dxos-architect',
    'dxos-admin-it',
    'dxos-legal-counsel',
    'dxos-pmo-okr',
  ]
    .filter((u) => !omitAiSet.has(u))
    .map((username) => ({ username, enabled: true }));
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
  const flowModelTemplates = new Map();
  const flowModelTemplateUsages = [];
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

    if (apiPath === 'aiEmployees:list' && method === 'GET') {
      return jsonRes(aiEmployees);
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
      // Strictly mirror live server domain-schema-rls.js belongsTo allowlist & color-stripping behavior!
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
      for (const f of body.fields || []) {
        const built = buildNocoBaseFieldPayload(f);
        if (Array.isArray(built.uiSchema?.enum)) {
          // Simulate plugin-dxos-studio stripping color during createDomain
          built.uiSchema.enum = built.uiSchema.enum.map((o) => ({ value: o.value, label: o.label }));
        }
        byName.set(f.name, built);
      }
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
    const colFieldsUpdateMatch = apiPath.match(/^collections\/([^/]+)\/fields:update$/);
    if (colFieldsUpdateMatch && method === 'POST') {
      const colName = decodeURIComponent(colFieldsUpdateMatch[1]);
      const fieldName = decodeURIComponent(url.searchParams.get('filterByTk') || '');
      const list = collectionFields.get(colName) || [];
      const target = list.find((f) => f.name === fieldName);
      if (target && body?.uiSchema) {
        target.uiSchema = { ...(target.uiSchema || {}), ...structuredClone(body.uiSchema) };
      }
      collectionFields.set(colName, list);
      return jsonRes(target || {});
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
    if (apiPath === 'desktopRoutes:destroy' && method === 'POST') {
      const tk = Number(url.searchParams.get('filterByTk'));
      const idx = routes.findIndex((r) => r.id === tk);
      if (idx === -1) return jsonRes({ errors: [{ message: 'Route not found' }] }, 404);
      routes.splice(idx, 1);
      for (const set of roleRoutes.values()) set.delete(tk);
      return jsonRes({ ok: true });
    }

    if (apiPath === 'flowSurfaces:applyBlueprint' && method === 'POST') {
      const { layoutUid, group: groupSpec, item } = body.navigation;
      assert.equal(layouts.get(layoutUid)?.enabled, true, `Layout ${layoutUid} must be enabled before applyBlueprint`);
      // Validate NocoBase 2.2.50 flow-surfaces kanban/calendar rules
      for (const tabSpec of body.tabs || []) {
        for (const blk of tabSpec.blocks || []) {
          if (blk.type === 'kanban') {
            assert.ok(Array.isArray(blk.fields) && blk.fields.length <= 2, 'kanban fields.length <= 2');
            assert.equal(Object.hasOwn(blk, 'fieldsLayout'), false);
            assert.equal(Object.hasOwn(blk, 'recordActions'), false);
          } else if (blk.type === 'calendar') {
            assert.equal(Object.hasOwn(blk, 'fields'), false);
            assert.equal(Object.hasOwn(blk, 'fieldGroups'), false);
            assert.equal(Object.hasOwn(blk, 'recordActions'), false);
            assert.ok(blk.settings?.startField && blk.settings?.endField && blk.settings?.titleField);
          }
          for (const ra of blk.recordActions || []) {
            if (ra && typeof ra === 'object' && ra.type === 'aiEmployee') {
              const found = aiEmployees.find((e) => e.username === ra.settings?.username && e.enabled !== false);
              if (!found) {
                return jsonRes({ errors: [{ message: `AI employee ${ra.settings?.username} not enabled` }] }, 400);
              }
            }
          }
        }
      }

      let group = routes.find((r) => r.type === 'group' && r.title === groupSpec.title && routeBelongsTo(r, layoutUid));
      if (!group) {
        group = { id: ++seqId, parentId: null, type: 'group', title: groupSpec.title, sort: 10, uiLayouts: [{ uid: layoutUid }] };
        routes.push(group);
      }
      const pageId = ++seqId;
      const pageSchemaUid = `pg_${pageId}`;
      const page = { id: pageId, parentId: group.id, type: 'flowPage', title: item.title, schemaUid: pageSchemaUid, sort: 10, enableTabs: Boolean(body.page?.enableTabs) };
      routes.push(page);
      flowModels.set(pageSchemaUid, { uid: pageSchemaUid, use: 'PageModel', props: { title: item.title } });

      let firstTabSchemaUid = null;
      (body.tabs || []).forEach((tabSpec, tabIdx) => {
        const tabId = ++seqId;
        const tabSchemaUid = `tab_${tabId}`;
        if (tabIdx === 0) firstTabSchemaUid = tabSchemaUid;
        const gridUid = `grid_${tabId}`;
        const blkUid = `blk_${tabId}`;
        const tab = { id: tabId, parentId: pageId, type: 'tabs', title: tabSpec.title, schemaUid: tabSchemaUid, sort: tabIdx + 1 };
        routes.push(tab);
        flowModels.set(blkUid, {
          uid: blkUid,
          use: tabSpec.blocks[0].type === 'kanban'
            ? 'KanbanBlockModel'
            : (tabSpec.blocks[0].type === 'calendar' ? 'CalendarBlockModel' : 'TableBlockModel'),
          parentId: gridUid,
          subKey: 'items',
          subType: 'array',
          props: { collectionName: tabSpec.blocks[0].collection },
        });
        flowModels.set(gridUid, {
          uid: gridUid,
          use: 'BlockGridModel',
          parentId: tabSchemaUid,
          subKey: 'grid',
          subType: 'object',
          props: { rows: { row_1: [[blkUid]] }, sizes: { row_1: [24] }, rowOrder: ['row_1'] },
          stepParams: { gridSettings: { grid: { rows: { row_1: [[blkUid]] }, sizes: { row_1: [24] }, rowOrder: ['row_1'] } } },
        });
        flowModels.set(tabSchemaUid, { uid: tabSchemaUid, use: 'PageTabModel', parentId: pageSchemaUid });
      });

      return jsonRes({ target: { routeId: pageId, pageSchemaUid, tabSchemaUid: firstTabSchemaUid } });
    }

    if (apiPath === 'flowModelTemplates:list' && method === 'GET') {
      return jsonRes([...flowModelTemplates.values()]);
    }
    if (apiPath === 'flowModelTemplateUsages:list' && method === 'GET') {
      return jsonRes([...flowModelTemplateUsages]);
    }
    if (apiPath === 'flowModelTemplateUsages:destroy' && method === 'POST') {
      const uid = decodeURIComponent(url.searchParams.get('filterByTk') || '');
      const idx = flowModelTemplateUsages.findIndex((u) => u.uid === uid);
      if (idx === -1) return jsonRes({ errors: [{ message: 'Usage not found' }] }, 404);
      flowModelTemplateUsages.splice(idx, 1);
      return jsonRes({ ok: true });
    }
    if (apiPath === 'flowModelTemplates:destroy' && method === 'POST') {
      const uid = decodeURIComponent(url.searchParams.get('filterByTk') || '');
      if (!flowModelTemplates.has(uid)) return jsonRes({ errors: [{ message: 'Template not found' }] }, 404);
      if (flowModelTemplateUsages.some((u) => u.templateUid === uid)) {
        return jsonRes({ errors: [{ code: 'TEMPLATE_IN_USE', message: 'Template is in use and cannot be deleted' }] }, 400);
      }
      flowModelTemplates.delete(uid);
      return jsonRes({ ok: true });
    }
    if (apiPath === 'flowModels:list' && method === 'GET') {
      return jsonRes([...flowModels.values()]);
    }
    if (apiPath === 'flowModels:destroy' && method === 'POST') {
      const uid = decodeURIComponent(url.searchParams.get('filterByTk') || '');
      if (!flowModels.has(uid)) return jsonRes({ errors: [{ message: 'FlowModel not found' }] }, 404);
      flowModels.delete(uid);
      return jsonRes({ ok: true });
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
    flowModelTemplates,
    flowModelTemplateUsages,
    domainCreationOrder,
    getAdminDefaultRole: () => adminDefaultRole,
  };
}

test('provisionCuulongCore provisions full M2 (34 tables, 18 roles, 12 portals x 184 pages), colors select enums, and is strictly idempotent', async () => {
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

  // 3. All 34 custom collections exist with extended latticeEmployees relations & colored enums
  assert.equal(mock.domains.size, 34);
  assert.equal(run1.phases.schema.createdCount, 32); // 32 brand new + 2 upgraded legacy pack tables
  assert.equal(run1.phases.schema.updatedCount, 2); // WorkOrders & PartnerClaims upgraded idempotently
  assert.ok(run1.phases.schema.enumColorsUpdated >= 30, 'Expected select enum colors applied via fields:update');
  assert.ok(run1.phases.schema.extendedRelationsCreated >= 18); // 9 ESS * 2 + domain FKs
  for (const essCol of EXPECTED_ESS_9_COLLECTIONS) {
    const fields = mock.collectionFields.get(essCol) || [];
    assert.ok(fields.some((f) => f.name === 'requester' && f.target === 'latticeEmployees' && f.foreignKey === 'requesterId'));
    assert.ok(fields.some((f) => f.name === 'assignee' && f.target === 'latticeEmployees' && f.foreignKey === 'assigneeId'));
  }
  const crmStage = (mock.collectionFields.get('latticeCustomCrmLeads') || []).find((f) => f.name === 'stage');
  assert.ok(crmStage?.uiSchema?.enum?.every((o) => Boolean(o.color)), 'CrmLeads.stage enum options must persist colors');

  // 4. All 18 ldx_* roles created/reused with exact RBAC
  for (const rName of EXPECTED_18_ROLES) {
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
  for (const roName of ['ldx_auditor', 'ldx_director']) {
    const roMap = mock.roleResources.get(roName);
    for (const res of roMap.values()) {
      assert.deepEqual(res.actions.map((a) => a.name), ['view']);
    }
  }

  // 5. Legacy demo portals disabled while admin-layout-model remains untouched & enabled
  assert.equal(run1.phases.portals.disabledDemoPortals.length, 7);
  for (const legacySlug of ['procurement', 'logistics', 'logistics-employee', 'incidents', 'services', 'cmms', 'partner-claims']) {
    assert.equal(mock.layouts.get(`ldx-portal-${legacySlug}`)?.enabled, false, `Legacy portal ${legacySlug} should be disabled`);
  }
  assert.equal(mock.layouts.get('admin-layout-model')?.enabled, true, 'admin-layout-model must remain untouched & enabled');

  // 6. All 12 Cuu Long portals, 184 pages, multi-tab first-tab dxosBlocks attachment, and role desktopRoutes granted
  assert.equal(run1.phases.portals.totalPagesCreated, 184);
  assert.ok(run1.phases.portals.totalDxosBlocksSaved >= 350);
  for (const [slug] of EXPECTED_12_PORTALS) {
    assert.equal(mock.layouts.get(`ldx-portal-${slug}`)?.enabled, true);
  }
  const myHrCockpitRoute = mock.routes.find((r) => r.type === 'flowPage' && r.title === 'Cockpit Tự phục vụ');
  assert.equal(myHrCockpitRoute?.sort, 1);
  const myHrTab = mock.routes.find((r) => r.parentId === myHrCockpitRoute.id && r.type === 'tabs');
  const myHrGrid = [...mock.flowModels.values()].find((m) => m.parentId === myHrTab.schemaUid && m.subKey === 'grid');
  assert.ok(myHrGrid.props.rowOrder.length >= 4, 'Cockpit grid must hold multi-row DX-OS cockpit + seed table');

  // Verify multi-tab page (pmo-tasks) creates enableTabs: true and attaches dxosBlocks to tabs[0] (first tab)
  const pmoTasksRoute = mock.routes.find((r) => r.type === 'flowPage' && r.title === 'Bảng Công việc & Cột mốc Liên phòng ban');
  assert.equal(pmoTasksRoute?.enableTabs, true);
  const pmoTaskTabs = mock.routes.filter((r) => r.parentId === pmoTasksRoute.id && r.type === 'tabs').sort((a, b) => a.sort - b.sort);
  assert.equal(pmoTaskTabs.length, 3);
  const tab0Grid = [...mock.flowModels.values()].find((m) => m.parentId === pmoTaskTabs[0].schemaUid && m.subKey === 'grid');
  const tab1Grid = [...mock.flowModels.values()].find((m) => m.parentId === pmoTaskTabs[1].schemaUid && m.subKey === 'grid');
  assert.ok(tab0Grid.props.rowOrder.some((r) => r.startsWith('dxos_row_')), 'dxosBlocks must attach to first tab (tabs[0])');
  assert.equal(tab1Grid.props.rowOrder.some((r) => r.startsWith('dxos_row_')), false, 'dxosBlocks must NOT attach to tabs[1]');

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
  assert.equal(run2.phases.schema.enumColorsUpdated, 0);
  assert.equal(run2.phases.schema.reusedCount, 34);
  assert.equal(run2.phases.rbac.rolesCreated, 0);
  assert.equal(run2.phases.rbac.grantsCreated, 0);
  assert.equal(run2.phases.rbac.grantsUpdated, 0);
  assert.equal(run2.phases.portals.disabledDemoPortals.length, 0);
  assert.equal(run2.phases.portals.totalPagesCreated, 0);
  assert.equal(run2.phases.portals.totalPagesReused, 184);
  assert.equal(run2.phases.portals.totalDxosBlocksSaved, 0);
  assert.equal(run2.phases.portals.totalRouteGrantsAdded, 0);

  assert.equal(rerunCalls.filter((c) => c.apiPath === 'dxosBuilder:createDomain').length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath.endsWith('/fields:create')).length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath.endsWith('/fields:update')).length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath === 'flowSurfaces:applyBlueprint').length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath === 'flowModels:save').length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath.endsWith('/desktopRoutes:add')).length, 0);
});

test('provisionPortals --rebuild-portals cleanly replaces Cuu Long portal routes/flowModels while preserving admin/mobile layouts, and preflights aiEmployees', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);
  const mock = createMockNocoBaseServer();

  // Seed admin-layout-model route + stale my-hr route/flowModel
  mock.routes.push(
    { id: 9001, parentId: null, type: 'group', title: 'Admin Group', uiLayouts: [{ uid: 'admin-layout-model' }] },
    { id: 9005, parentId: 9001, type: 'flowPage', title: 'Admin Page', schemaUid: 'admin-page-1' },
    { id: 9002, parentId: null, type: 'group', title: 'Old MyHR Group', uiLayouts: [{ uid: 'ldx-portal-my-hr' }] },
    { id: 9003, parentId: 9002, type: 'flowPage', title: 'Stale Old Page', schemaUid: 'stale-pg-1' },
    { id: 9004, parentId: 9003, type: 'tabs', title: 'Old Tab', schemaUid: 'stale-tab-1' },
  );
  mock.flowModels.set('admin-page-1', { uid: 'admin-page-1', use: 'PageModel' });
  mock.flowModels.set('stale-pg-1', { uid: 'stale-pg-1', use: 'PageModel' });
  mock.flowModels.set('stale-tab-1', { uid: 'stale-tab-1', use: 'PageTabModel', parentId: 'stale-pg-1' });
  mock.flowModels.set('stale-grid-1', { uid: 'stale-grid-1', use: 'BlockGridModel', parentId: 'stale-tab-1' });
  mock.flowModels.set('stale-tpl-host', { uid: 'stale-tpl-host', use: 'AddNewActionModel' });
  mock.flowModels.set('stale-tpl-child', { uid: 'stale-tpl-child', use: 'ChildPageModel', parentId: 'stale-tpl-host' });
  mock.flowModelTemplates.set('tpl-crm-leads', {
    uid: 'tpl-crm-leads',
    type: 'popup',
    collectionName: 'latticeCustomCrmLeads',
    targetUid: 'stale-tpl-host',
  });
  mock.flowModelTemplateUsages.push({ uid: 'usage-1', templateUid: 'tpl-crm-leads', modelUid: 'stale-grid-1' });
  mock.flowModelTemplates.set('tpl-admin-keep', {
    uid: 'tpl-admin-keep',
    type: 'popup',
    collectionName: 'latticeCustomCrmLeads',
    targetUid: 'admin-page-1',
  });
  mock.flowModelTemplateUsages.push({ uid: 'usage-admin', templateUid: 'tpl-admin-keep', modelUid: 'admin-page-1' });

  const res = await provisionCuulongCore(
    {
      origin: 'http://127.0.0.1:13000',
      adminPassword: 'test-password',
      only: ['portals'],
      rebuildPortals: true,
      blueprintPath: BLUEPRINT_PATH,
    },
    { fetchImpl: mock.fetchImpl },
  );
  assert.equal(res.result, 'PASS');
  assert.equal(res.phases.portals.rebuildPortals, true);
  assert.equal(res.phases.portals.rebuiltRoutesDeleted, 3);
  assert.equal(res.phases.portals.rebuiltFlowModelsDeleted, 3);
  assert.equal(res.phases.portals.rebuiltPopupTemplatesDeleted, 1);
  assert.equal(res.phases.portals.totalPagesCreated, 184);
  assert.ok(mock.routes.some((r) => r.id === 9001), 'admin-layout-model route must be preserved');
  assert.ok(mock.flowModels.has('admin-page-1'), 'admin-layout-model flowModel must be preserved');
  assert.ok(mock.flowModelTemplates.has('tpl-admin-keep'), 'admin-layout-model popup template must be preserved');
  assert.equal(mock.flowModelTemplates.has('tpl-crm-leads'), false, 'stale portal popup template must be purged on rebuild');
  assert.equal(mock.flowModels.has('stale-tpl-child'), false, 'stale portal template child model must be purged');
  assert.equal(mock.routes.some((r) => r.id === 9003), false, 'stale portal route must be removed');
  assert.equal(mock.flowModels.has('stale-grid-1'), false, 'stale flowModel must be removed');

  // Verify AI employee preflight fails fast when required AI employee is missing/disabled
  const badMock = createMockNocoBaseServer({ omitAiEmployees: ['dxos-admin-it'] });
  await assert.rejects(
    () => provisionCuulongCore(
      {
        origin: 'http://127.0.0.1:13000',
        adminPassword: 'test-password',
        only: ['portals'],
        blueprintPath: BLUEPRINT_PATH,
      },
      { fetchImpl: badMock.fetchImpl },
    ),
    /dxos-admin-it/,
  );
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
  assert.ok(expectedTotalBelongsTo >= 80);

  const schemaRun1 = await provisionSchema(api, bp);
  assert.equal(schemaRun1.totalCollections, 34);
  assert.equal(schemaRun1.createdCount, 34);
  assert.equal(schemaRun1.extendedRelationsCreated, expectedTotalBelongsTo);

  // Every dxosBuilder:createDomain payload must contain ZERO type === 'belongsTo' fields
  const createDomainCalls = mock.calls
    .map((c, idx) => ({ ...c, idx }))
    .filter((c) => c.apiPath === 'dxosBuilder:createDomain');
  assert.equal(createDomainCalls.length, 34);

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
    assert.equal(
      call.body.uiSchema?.['x-component-props']?.fieldNames?.label,
      TITLE_FIELD_BY_COLLECTION[call.body.target] || 'name',
      `${colName}.${call.body.name} fieldNames.label must resolve via TITLE_FIELD_BY_COLLECTION`,
    );
    assert.ok(
      call.idx > domainCallIndexByCol.get(colName),
      `fields:create for ${colName}.${call.body.name} must run AFTER dxosBuilder:createDomain`,
    );
    createdRelKeys.add(`${colName}.${call.body.name}->${call.body.target}`);
  }

  // Verify specific cross-category belongsTo pairs called out in SPEC §2.1 / §2.2
  for (const requiredRel of [
    'latticeCustomFarmSources.location->latticeLocations',
    'latticeCustomFarmSources.supervisor->latticeEmployees',
    'latticeCustomHarvestBatches.farmSource->latticeCustomFarmSources',
    'latticeCustomColdEnergyLogs.asset->latticeAssets',
    'latticeCustomQaDeviations.incidentCase->latticeIncidentCases',
    'latticeCustomCustomsDocs.order->latticeOrders',
    'latticeCustomCustomsDocs.exportContract->latticeCustomExportContracts',
    'latticeCustomSalesQuotes.lead->latticeCustomCrmLeads',
    'latticeCustomProjectTasks.project->latticeCustomProjects',
    ...EXPECTED_ESS_9_COLLECTIONS.flatMap((c) => [
      `${c}.requester->latticeEmployees`,
      `${c}.assignee->latticeEmployees`,
    ]),
  ]) {
    assert.ok(createdRelKeys.has(requiredRel), `Missing deferred belongsTo fields:create for ${requiredRel}`);
  }

  // Re-running provisionSchema must be strictly idempotent with 0 fields:create & 0 fields:update calls
  const callsBeforeRerun = mock.calls.length;
  const schemaRun2 = await provisionSchema(api, bp);
  const rerunCalls = mock.calls.slice(callsBeforeRerun);
  assert.equal(schemaRun2.createdCount, 0);
  assert.equal(schemaRun2.updatedCount, 0);
  assert.equal(schemaRun2.enumColorsUpdated, 0);
  assert.equal(schemaRun2.reusedCount, 34);
  assert.equal(schemaRun2.extendedRelationsCreated, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath === 'dxosBuilder:createDomain').length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath.endsWith('/fields:create')).length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath.endsWith('/fields:update')).length, 0);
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
  assert.equal(applyCalls.length, 184);

  // Global invariant: no defaults.collections.*.fieldGroups ever cites a field missing from live fields:list, primaryKey, hasMany, or lacking interface;
  // AND whenever fieldGroups is present, it MUST cover all non-system live UI fields (NocoBase 2.2.50 default-field-groups-incomplete rule).
  const systemPopupExcluded = new Set(['id', 'createdBy', 'createdById', 'updatedBy', 'updatedById', 'deletedAt']);
  for (const call of applyCalls) {
    const defaultsCols = call.body?.defaults?.collections || {};
    for (const [colName, colCfg] of Object.entries(defaultsCols)) {
      const liveFields = mock.collectionFields.get(colName) || [];
      assert.ok(liveFields.length > 0, `Mock missing live fields for ${colName}`);
      const relationBackingFks = new Set(
        liveFields
          .filter((f) => f?.type === 'belongsTo' && f?.name)
          .map((f) => String(f.foreignKey || `${f.name}Id`).trim()),
      );
      const validUiNames = new Set(
        liveFields
          .filter((f) => f?.name && f?.interface && f?.type !== 'hasMany' && !f?.primaryKey)
          .map((f) => f.name),
      );
      const flattened = colCfg.fieldGroups.flatMap((g) => g.fields);
      assert.ok(flattened.length > 8, `${colName} fieldGroups should only be emitted when > 8 UI fields exist (got ${flattened.length})`);
      for (const fld of flattened) {
        assert.ok(validUiNames.has(fld), `applyBlueprint defaults.collections.${colName} referenced invalid/non-UI/missing field "${fld}"`);
        assert.notEqual(fld, 'id', `${colName} fieldGroups must exclude primaryKey id`);
        assert.equal(relationBackingFks.has(fld), false, `${colName} fieldGroups must exclude relation-backing FK "${fld}"`);
      }
      const flatSet = new Set(flattened);
      for (const uiName of validUiNames) {
        if (!systemPopupExcluded.has(uiName) && !relationBackingFks.has(uiName)) {
          assert.ok(flatSet.has(uiName), `defaults.collections.${colName}.fieldGroups must cover required popup field "${uiName}"`);
        }
      }
    }
  }

  // Export-sales contracts: unitCost & grossMargin MUST be covered in confidential fieldGroup (never omitted from defaults.collections)
  const exportContractsCall = applyCalls.find(
    (c) => c.body?.navigation?.layoutUid === 'ldx-portal-export-sales' && c.body?.tabs?.[0]?.blocks?.[0]?.key === 'export-contracts-tbl',
  );
  assert.ok(exportContractsCall, 'Missing applyBlueprint call for export-sales/export-contracts');
  const ecGroups = exportContractsCall.body?.defaults?.collections?.latticeCustomExportContracts?.fieldGroups || [];
  const ecFlat = ecGroups.flatMap((g) => g.fields);
  assert.ok(ecFlat.includes('unitCost'), 'latticeCustomExportContracts fieldGroups must cover unitCost for NocoBase 2.2.50 validation');
  assert.ok(ecFlat.includes('grossMargin'), 'latticeCustomExportContracts fieldGroups must cover grossMargin for NocoBase 2.2.50 validation');
  const confGroup = ecGroups.find((g) => g.title.includes('Bảo mật'));
  assert.ok(confGroup && confGroup.fields.includes('unitCost') && confGroup.fields.includes('grossMargin'));

  // Core collection (latticeOrders on coldchain/coldchain-orders): >8 UI fields, retains organizationId, excludes id/hasMany/non-UI FKs, includes 1-hop latticeEmployees
  const ordersCall = applyCalls.find(
    (c) => c.body?.navigation?.layoutUid === 'ldx-portal-coldchain' && c.body?.tabs?.[0]?.blocks?.[0]?.key === 'coldchain-orders-tbl',
  );
  assert.ok(ordersCall, 'Missing applyBlueprint call for coldchain/coldchain-orders');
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
  const buyersFg = claimsCall.body?.defaults?.collections?.latticeCustomBuyers?.fieldGroups;
  assert.ok(buyersFg && buyersFg.flatMap((g) => g.fields).length === 11, 'latticeCustomBuyers has 11 live UI fields in mock (8 business + createdAt/updatedAt/organizationId)');

  // Isolated provisionPortals test: verify liveFields filtering drops custom-injected hasMany, primaryKey, no-interface fields, AND relation-backing FK fields with interface: 'integer'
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
    { name: 'department', type: 'belongsTo', target: 'latticeDepartments', foreignKey: 'departmentId', interface: 'm2o' },
    { name: 'departmentId', type: 'bigInt', interface: 'integer' }, // backing FK WITH interface -> must still be excluded!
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
    (c) => c.apiPath === 'flowSurfaces:applyBlueprint' && c.body?.tabs?.[0]?.blocks?.[0]?.key === 'coldchain-orders-tbl',
  );
  const miniFlat = miniOrdersCall.body.defaults.collections.latticeOrders.fieldGroups.flatMap((g) => g.fields);
  assert.ok(miniFlat.includes('department'));
  assert.ok(!miniFlat.includes('departmentId'), 'Raw relation-backing FK departmentId must be excluded even when live interface is integer');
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

test('R1/R2/R3 regression: deterministic groupSort 1..3, belongsTo target grants w/ unitCost redaction, readOnly action & users relation stripping, and Hero/KPI subpage path resolution', async () => {
  const bp = await loadBlueprint(BLUEPRINT_PATH);

  // 1. Verify all 32 belongsTo view additions + unitCost lock/hide on latticeCustomProductCatalog
  const requiredAdditions = {
    ldx_farm_supervisor: ['latticeCustomProductCatalog'],
    ldx_qa_inspector: ['latticeCustomProductCatalog'],
    ldx_sourcing: ['latticeCustomProductionRuns'],
    ldx_finance: ['latticeCustomProductionRuns'],
    ldx_ot_engineer: ['latticeCustomHarvestBatches', 'latticeCustomProductCatalog'],
    ldx_warehouse: ['latticeCustomHarvestBatches', 'latticeCustomProductCatalog', 'latticeCustomSuppliers', 'latticeCustomFarmSources'],
    ldx_plant_ops: ['latticeCustomSuppliers', 'latticeCustomFarmSources'],
    ldx_legal_counsel: ['latticeCustomBuyers', 'latticeCustomProductCatalog', 'latticeOrders', 'latticeCustomProductionRuns', 'latticeIncidentCases'],
  };
  for (const [roleName, cols] of Object.entries(requiredAdditions)) {
    const role = bp.roles.find((r) => r.name === roleName);
    assert.ok(role, `Missing role ${roleName}`);
    for (const colName of cols) {
      const g = role.grants.find((x) => x.collectionName === colName);
      assert.ok(g && g.actions.includes('view'), `${roleName} missing belongsTo view grant on ${colName}`);
      if (colName === 'latticeCustomProductCatalog') {
        assert.equal(g.hideLockedFromView, true, `${roleName} must hide locked unitCost on latticeCustomProductCatalog`);
        assert.ok((g.lockedFields || []).includes('unitCost'), `${roleName} must lock unitCost on latticeCustomProductCatalog`);
        assert.equal(g.readableFields.includes('unitCost'), false, `${roleName} readableFields must omit unitCost`);
      }
    }
  }

  // 2. Verify pmo-announcements readOnly + delete/addNew RBAC alignment + workbench flags
  const voucherCols = new Set(['latticeRequests', 'latticeOrders', 'latticeServiceTickets']);
  const pmoPortal = bp.portals.find((p) => p.slug === 'projects-okr');
  const pmoAnn = pmoPortal.pages.find((pg) => pg.key === 'pmo-announcements');
  assert.equal(pmoAnn.tableBlock.actions.includes('addNew'), false);
  assert.equal(pmoAnn.tableBlock.recordActions.includes('edit'), false);
  assert.equal(pmoAnn.tableBlock.recordActions.includes('delete'), false);

  const nonExportEssPages = new Set(['my-hr-leaves', 'my-hr-expenses', 'my-hr-support']);
  for (const portal of bp.portals) {
    for (const pg of portal.pages) {
      for (const blk of pg.dxosBlocks || []) {
        if (blk.use === 'DxosRecordWorkbenchBlockModel') {
          assert.equal(
            Boolean(blk.config.showVoucherActions),
            voucherCols.has(blk.config.collection),
            `${portal.slug}/${pg.key} showVoucherActions mismatch for ${blk.config.collection}`,
          );
          if (nonExportEssPages.has(pg.key)) {
            assert.equal(blk.config.showExport, false, `${pg.key} workbench must set showExport: false`);
          }
        }
      }
    }
  }

  // 3. Simulate NocoBase 2.2.50 snowflake group sorts, auto-injected readOnly actions, and latticeEmployees.user field models
  const baseMock = createMockNocoBaseServer();
  const authHeaders = {
    'content-type': 'application/json',
    authorization: 'Bearer mock-root-jwt',
    'X-Role': 'root',
  };
  const snowflakeFetch = async (input, init = {}) => {
    const res = await baseMock.fetchImpl(input, init);
    const reqUrl = input instanceof URL ? input : new URL(typeof input === 'string' ? input : input.url, 'http://127.0.0.1:13000');
    const apiPath = reqUrl.pathname.replace(/^\/api\//, '');
    if (apiPath === 'flowSurfaces:applyBlueprint' && (init.method || 'GET').toUpperCase() === 'POST') {
      const parsed = await res.clone().json();
      const body = init.body ? JSON.parse(init.body) : {};
      const routeListRes = await baseMock.fetchImpl('http://127.0.0.1:13000/api/desktopRoutes:list?paginate=false', { method: 'GET', headers: authHeaders });
      const { data: allRoutes } = await routeListRes.json();
      const pageRoute = allRoutes.find((r) => r.id === parsed?.data?.target?.routeId);
      const groupRoute = allRoutes.find((r) => r.id === pageRoute?.parentId);
      if (groupRoute && groupRoute.sort === 10) {
        await baseMock.fetchImpl(`http://127.0.0.1:13000/api/desktopRoutes:update?filterByTk=${groupRoute.id}`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ sort: 1796495614131588 + groupRoute.id }),
        });
      }
      const firstBlk = body?.tabs?.[0]?.blocks?.[0];
      if (firstBlk?.key === 'my-hr-payslips-tbl' || firstBlk?.key === 'pmo-announcements-tbl') {
        const blkModel = [...baseMock.flowModels.values()].find((m) => m.props?.collectionName === firstBlk.collection && m.parentId?.startsWith('tab_') === false && m.use === 'TableBlockModel');
        const tblUid = `tbl_${firstBlk.key}`;
        const actColUid = `actcol_${firstBlk.key}`;
        await baseMock.fetchImpl('http://127.0.0.1:13000/api/flowModels:save', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            uid: tblUid,
            use: 'TableBlockModel',
            stepParams: { __flowSurfaceMeta: { declaredKey: `Tab.${firstBlk.key}` } },
          }),
        });
        await baseMock.fetchImpl('http://127.0.0.1:13000/api/flowModels:save', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            uid: actColUid,
            use: 'TableActionsColumnModel',
            parentId: null,
            subKey: 'columns',
            stepParams: { __flowSurfaceMeta: { declaredKey: `Tab.${firstBlk.key}.actionsColumn` } },
          }),
        });
        for (const [suffix, use] of [
          ['addNew_default_4', 'AddNewActionModel'],
          ['bulkDelete_default_3', 'BulkDeleteActionModel'],
        ]) {
          await baseMock.fetchImpl('http://127.0.0.1:13000/api/flowModels:save', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              uid: `${firstBlk.key}_${suffix}`,
              use,
              parentId: blkModel?.uid || tblUid,
              subKey: 'actions',
              stepParams: { __flowSurfaceMeta: { declaredKey: `Tab.${firstBlk.key}.${suffix}` } },
            }),
          });
        }
        for (const [suffix, use] of [
          ['edit_default_3', 'EditActionModel'],
          ['delete_default_4', 'DeleteActionModel'],
        ]) {
          await baseMock.fetchImpl('http://127.0.0.1:13000/api/flowModels:save', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              uid: `${firstBlk.key}_${suffix}`,
              use,
              parentId: actColUid,
              subKey: 'actions',
              stepParams: { __flowSurfaceMeta: { declaredKey: `Tab.${firstBlk.key}.${suffix}` } },
            }),
          });
        }
      }
      if (firstBlk?.key === 'my-hr-directory-tbl') {
        await baseMock.fetchImpl('http://127.0.0.1:13000/api/flowModels:save', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            uid: 'emp_det_grid_1',
            use: 'DetailsGridModel',
            props: { rows: { row1: [['emp_item_code'], ['emp_item_user']] }, sizes: { row1: [12, 12] }, rowOrder: ['row1'] },
            stepParams: { gridSettings: { grid: { rows: { row1: [['emp_item_code'], ['emp_item_user']] }, sizes: { row1: [12, 12] }, rowOrder: ['row1'] } } },
          }),
        });
        await baseMock.fetchImpl('http://127.0.0.1:13000/api/flowModels:save', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            uid: 'emp_item_user',
            use: 'DetailsItemModel',
            parentId: 'emp_det_grid_1',
            subKey: 'items',
            stepParams: { fieldSettings: { init: { collectionName: 'latticeEmployees', fieldPath: 'user', dataSourceKey: 'main' } } },
          }),
        });
        await baseMock.fetchImpl('http://127.0.0.1:13000/api/flowModels:save', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            uid: 'emp_field_user',
            use: 'DisplayTextFieldModel',
            parentId: 'emp_item_user',
            subKey: 'field',
            stepParams: {
              fieldSettings: { init: { collectionName: 'latticeEmployees', fieldPath: 'user', dataSourceKey: 'main' } },
              displayFieldSettings: { clickToOpen: { clickToOpen: true } },
              popupSettings: { openView: { collectionName: 'users', associationName: 'latticeEmployees.user' } },
            },
          }),
        });
      }
    }
    return res;
  };

  // Protected admin-layout-model node must remain untouched
  baseMock.flowModels.set('admin_emp_item_user', {
    uid: 'admin_emp_item_user',
    use: 'DetailsItemModel',
    parentId: 'admin-layout-model',
    stepParams: { fieldSettings: { init: { collectionName: 'latticeEmployees', fieldPath: 'user' } } },
  });

  const run1 = await provisionCuulongCore(
    {
      origin: 'http://127.0.0.1:13000',
      adminPassword: 'test-password',
      replaceDemoPortals: true,
      blueprintPath: BLUEPRINT_PATH,
    },
    { fetchImpl: snowflakeFetch },
  );
  assert.equal(run1.result, 'PASS');
  assert.equal(run1.phases.portals.readOnlyActionsRemoved, 8, 'Must strip all 8 readOnly AddNew/BulkDelete/Edit/Delete actions');
  assert.equal(run1.phases.portals.relationFieldsRemoved, 2, 'Must remove latticeEmployees.user DetailsItemModel + DisplayTextFieldModel');

  // Verify admin-layout-model node survived intact
  assert.ok(baseMock.flowModels.has('admin_emp_item_user'), 'Protected admin-layout-model node must never be removed');
  assert.equal(baseMock.flowModels.has('emp_item_user'), false);
  assert.equal(baseMock.flowModels.has('emp_field_user'), false);
  const prunedGrid = baseMock.flowModels.get('emp_det_grid_1');
  assert.deepEqual(prunedGrid.stepParams.gridSettings.grid.rows.row1, [['emp_item_code']]);
  assert.deepEqual(prunedGrid.stepParams.gridSettings.grid.sizes.row1, [24]);

  // Verify every portal has deterministic group sorts [1, 2, 3]
  const routesRes = await baseMock.fetchImpl('http://127.0.0.1:13000/api/desktopRoutes:list?paginate=false', { method: 'GET', headers: authHeaders });
  const { data: allRoutesAfter } = await routesRes.json();
  for (const portal of bp.portals) {
    const layoutUid = portal.uid || `ldx-portal-${portal.slug}`;
    const portalGroups = allRoutesAfter
      .filter((r) => r.type === 'group' && (r.uiLayouts || []).some((l) => l.uid === layoutUid))
      .sort((a, b) => a.sort - b.sort);
    assert.deepEqual(portalGroups.map((g) => g.sort), [1, 2, 3], `Portal ${portal.slug} groups must have sort [1, 2, 3]`);
  }

  // Verify Hero CTA & quick-action subpage path resolution on my-hr-cockpit -> real schemaUid
  const myHrLeavesTitle = bp.portals.find((p) => p.slug === 'my-hr').pages.find((pg) => pg.key === 'my-hr-leaves').title;
  const myHrGroupIds = new Set(
    allRoutesAfter.filter((r) => r.type === 'group' && (r.uiLayouts || []).some((l) => l.uid === 'ldx-portal-my-hr')).map((g) => g.id),
  );
  const leavesRoute = allRoutesAfter.find((r) => r.type === 'flowPage' && r.title === myHrLeavesTitle && myHrGroupIds.has(r.parentId));
  assert.ok(leavesRoute?.schemaUid);
  const myHrQuickUid = 'dxos-cl-my-hr-my-hr-cockpit-quick'.slice(0, 32).replace(/[^a-zA-Z0-9_-]/g, '-');
  const quickModel = [...baseMock.flowModels.values()].find(
    (m) => m.use === 'DxosCreativeStudioBlockModel' && m.stepParams?.dxosBlockSettings?.config?.blueprintJson?.includes('Mở Đơn') === false && m.stepParams?.dxosBlockSettings?.config?.blueprintJson?.includes('Xin nghỉ phép'),
  );
  assert.ok(quickModel, 'Missing my-hr-cockpit creative studio block');
  const quickBp = JSON.parse(quickModel.stepParams.dxosBlockSettings.config.blueprintJson);
  const leaveBtn = quickBp.widgets.find((w) => w.type === 'quick-actions').buttons[0];
  assert.equal(leaveBtn.kind, 'navigate');
  assert.equal(leaveBtn.targetPath, `/p/my-hr/${leavesRoute.schemaUid}`, `Quick action must resolve /p/my-hr/my-hr-leaves to /p/my-hr/${leavesRoute.schemaUid}`);

  // Run 2 must be strictly idempotent (zero updates/destroys/saves)
  const callsBeforeRerun = baseMock.calls.length;
  const run2 = await provisionCuulongCore(
    {
      origin: 'http://127.0.0.1:13000',
      adminPassword: 'test-password',
      replaceDemoPortals: true,
      blueprintPath: BLUEPRINT_PATH,
    },
    { fetchImpl: baseMock.fetchImpl },
  );
  assert.equal(run2.result, 'PASS');
  assert.equal(run2.phases.portals.readOnlyActionsRemoved, 0);
  assert.equal(run2.phases.portals.relationFieldsRemoved, 0);
  const rerunCalls = baseMock.calls.slice(callsBeforeRerun);
  assert.equal(rerunCalls.filter((c) => c.apiPath === 'desktopRoutes:update').length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath === 'flowModels:save').length, 0);
  assert.equal(rerunCalls.filter((c) => c.apiPath === 'flowModels:destroy').length, 0);
});
