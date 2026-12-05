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
const EventEmitter = require('node:events');
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..');

function makeV2Harness({
  seedOrganizations = [{ id: 1, organizationId: 'native-ui-lab', name: 'Mekong MedCold', active: true, status: 'active' }],
  preExistingCollections = [],
  preExistingPortals = [],
  failOnFlowSurfaceAction = null,
  failOnDmn = false,
  failOnFlowV2 = false,
} = {}) {
  const emitter = new EventEmitter();
  const store = {
    latticeOrganizations: [...seedOrganizations],
    uiLayouts: [
      { uid: 'ldx-portal-services', title: 'Services', layoutType: 'desktop', routeName: 'p_services', routePath: '/p/services' },
      ...preExistingPortals,
    ],
    desktopRoutes: [],
    desktopRoutesUiLayouts: [],
    rolesDesktopRoutes: [],
    flowModels: [],
    collections: [...preExistingCollections],
    fields: [],
    roles: [
      { name: 'root', title: 'Root', allowConfigure: true, snippets: ['*'] },
      { name: 'admin', title: 'Admin', allowConfigure: true, snippets: ['pm', 'pm.*'] },
      { name: 'ldx_admin', title: 'Lattice Admin', allowConfigure: true, snippets: ['pm'] },
      { name: 'ldx_employee', title: 'Employee', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { id: 1, userId: 1, roleName: 'root' },
      { id: 2, userId: 2, roleName: 'ldx_employee' },
    ],
    latticeEmployees: [
      { id: 1, userId: 1, code: 'EMP-1', name: 'Root', organizationId: 'native-ui-lab', active: true },
      { id: 2, userId: 2, code: 'EMP-2', name: 'Emp', organizationId: 'native-ui-lab', active: true },
    ],
    dataSourcesRoles: [],
    dataSourcesRolesResources: [],
    rolesCollections: [],
    latticeAiProfiles: [],
    latticeAiAuditLogs: [],
    latticeAiQuotaUsage: [],
    latticeAiQuotaPolicies: [],
    latticeUiSnapshots: [],
    latticeDecisionTables: [],
    latticeAutomationRules: [],
    latticeAutomationRuns: [],
    latticeConnectors: [],
    latticeBuiltApps: [],
    aiEmployees: [],
    rolesAiEmployees: [],
    aiMcpClients: [],
  };

  let seq = 200;
  const sqlCalls = [];
  const droppedTables = [];
  const removedCollections = [];
  const rlsAttachedTables = new Set();
  const flowSurfaceCalls = [];

  const matchFilter = (row, filter = {}) => Object.entries(filter || {}).every(([k, v]) => {
    if (k === '$or' && Array.isArray(v)) return v.some((sub) => matchFilter(row, sub));
    if (k === '$and' && Array.isArray(v)) return v.every((sub) => matchFilter(row, sub));
    if (v && typeof v === 'object' && !Array.isArray(v) && '$in' in v) return v.$in.includes(row[k]);
    return row[k] === v;
  });

  const wrap = (arr, row, extra = {}) => ({
    ...row,
    ...extra,
    get: (k) => (k === 'fields' && row.fields ? row.fields : row[k]),
    set: (k, v) => { row[k] = v; },
    toJSON: () => ({ ...row }),
    update: async (u) => { Object.assign(row, u); return wrap(arr, row, extra); },
  });

  const db = {
    store,
    sqlCalls,
    droppedTables,
    removedCollections,
    rlsAttachedTables,
    on: emitter.on.bind(emitter),
    off: emitter.off.bind(emitter),
    removeListener: emitter.removeListener.bind(emitter),
    emitAsync: async (eventName, ...args) => {
      for (const fn of emitter.listeners(eventName)) await fn(...args);
    },
    hasCollection: (n) => Boolean(store[n]) || store.collections.some((c) => c.name === n),
    getCollection: (n) => {
      const hit = store.collections.find((c) => c.name === n);
      if (!hit) return null;
      return {
        name: hit.name,
        options: { title: hit.title, ...(hit.options || {}) },
        fields: hit.fields || [],
        hasField: (fn) => (hit.fields || []).some((f) => f.name === fn),
        sync: async () => {},
      };
    },
    removeCollection: async (n) => {
      removedCollections.push(n);
      const idx = store.collections.findIndex((c) => c.name === n);
      if (idx >= 0) store.collections.splice(idx, 1);
    },
    attachLatticeRlsPolicy: async (tableName) => {
      rlsAttachedTables.add(tableName);
      return { applied: true, tableName };
    },
    sequelize: {
      getDialect: () => 'postgres',
      transaction: async (fn) => fn({ id: 'tx-v2' }),
      query: async (sql, opts = {}) => {
        sqlCalls.push({ sql: String(sql), opts });
        const dropMatch = String(sql).match(/DROP TABLE IF EXISTS "([^"]+)"/i);
        if (dropMatch) droppedTables.push(dropMatch[1]);
        if (/FROM\s+pg_class/i.test(sql)) {
          const tbl = opts?.replacements?.tableName || '';
          return [[{ relname: tbl, relrowsecurity: rlsAttachedTables.has(tbl), relforcerowsecurity: rlsAttachedTables.has(tbl) }]];
        }
        if (/FROM\s+pg_policies/i.test(sql)) {
          const tbl = opts?.replacements?.tableName || '';
          return rlsAttachedTables.has(tbl) ? [[{ policyname: 'lattice_tenant_isolation' }]] : [[]];
        }
        return [[], { rowCount: 1 }];
      },
    },
    sync: async () => {},
    getRepository(name) {
      if (!Object.prototype.hasOwnProperty.call(store, name)) store[name] = [];
      const arr = store[name];
      const base = {
        find: async ({ filter = {}, sort, limit = 500 } = {}) => {
          let rows = arr.filter((r) => matchFilter(r, filter));
          if (Array.isArray(sort) && sort.includes('-id')) {
            rows = [...rows].sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
          }
          return rows.slice(0, limit).map((r) => {
            if (name === 'collections') {
              r.fields = store.fields.filter((f) => f.collectionName === r.name);
            }
            return wrap(arr, r);
          });
        },
        findOne: async ({ filter = {}, filterByTk } = {}) => {
          const hit = filterByTk != null
            ? arr.find((r) => String(r.id ?? r.uid ?? r.name ?? r.username) === String(filterByTk))
            : arr.find((r) => matchFilter(r, filter));
          if (!hit) return null;
          if (name === 'collections') {
            hit.fields = store.fields.filter((f) => f.collectionName === hit.name);
            return wrap(arr, hit, {
              load: async () => { hit.fields = store.fields.filter((f) => f.collectionName === hit.name); },
              getFields: async () => hit.fields || [],
            });
          }
          return wrap(arr, hit);
        },
        count: async ({ filter = {} } = {}) => arr.filter((r) => matchFilter(r, filter)).length,
        create: async ({ values = {} }) => {
          if (name === 'latticeDecisionTables' && failOnDmn) {
            throw Object.assign(new Error('Injected DMN persistence failure'), { code: 'DMN_INJECTED_FAIL', status: 500 });
          }
          if (name === 'latticeAutomationRules' && failOnFlowV2) {
            throw Object.assign(new Error('Injected Flow persistence failure'), { code: 'FLOW_INJECTED_FAIL', status: 500 });
          }
          const id = values.id ?? ++seq;
          const row = { id, ...structuredClone(values) };
          arr.push(row);
          if (name === 'collections' && Array.isArray(values.fields)) {
            for (const f of values.fields) {
              store.fields.push({ id: ++seq, collectionName: row.name, ...structuredClone(f) });
            }
            row.fields = store.fields.filter((f) => f.collectionName === row.name);
            return wrap(arr, row, {
              load: async () => { row.fields = store.fields.filter((f) => f.collectionName === row.name); },
              getFields: async () => row.fields || [],
            });
          }
          return wrap(arr, row);
        },
        update: async ({ filter = {}, filterByTk, values = {} }) => {
          const hits = arr.filter((r) => (filterByTk != null ? String(r.id ?? r.uid ?? r.name) === String(filterByTk) : matchFilter(r, filter)));
          for (const h of hits) Object.assign(h, structuredClone(values));
          return hits.map((h) => wrap(arr, h));
        },
        destroy: async ({ filter = {} } = {}) => {
          let removed = 0;
          for (let i = arr.length - 1; i >= 0; i -= 1) {
            if (matchFilter(arr[i], filter)) {
              arr.splice(i, 1);
              removed += 1;
            }
          }
          return removed;
        },
      };
      if (name === 'flowModels') {
        base.findModelByParentId = async (parentUid, { subKey } = {}) => {
          const hit = arr.find((m) => m.parentId === parentUid && (!subKey || m.subKey === subKey));
          return hit ? { ...hit, subModels: { items: arr.filter((c) => c.parentId === hit.uid) } } : null;
        };
        base.findModelById = async (uid) => arr.find((m) => m.uid === uid) || null;
        base.upsertModel = async (model) => {
          const idx = arr.findIndex((m) => m.uid === model.uid);
          if (idx >= 0) Object.assign(arr[idx], structuredClone(model));
          else arr.push(structuredClone(model));
          return model.uid;
        };
        base.updateSingleNode = async (node) => {
          const hit = arr.find((m) => m.uid === node.uid);
          if (!hit) return false;
          Object.assign(hit, {
            ...node,
            props: { ...(hit.props || {}), ...(node.props || {}) },
            stepParams: { ...(hit.stepParams || {}), ...(node.stepParams || {}) },
          });
          return true;
        };
        base.remove = async (uid) => {
          const idx = arr.findIndex((m) => m.uid === uid);
          if (idx >= 0) arr.splice(idx, 1);
        };
      }
      return base;
    },
  };

  const fsActions = new Map([
    ['applyBlueprint', {
      handler: async (subCtx) => {
        const bp = structuredClone(subCtx.action.params.values);
        flowSurfaceCalls.push({ actionName: 'applyBlueprint', values: bp });
        if (failOnFlowSurfaceAction === 'applyBlueprint') {
          throw new Error('Injected applyBlueprint failure');
        }
        const groupId = ++seq;
        const pageId = ++seq;
        const tabId = ++seq;
        const tabUid = `tab-${pageId}`;
        const gridUid = `grid-${pageId}`;
        store.desktopRoutes.push({ id: groupId, title: bp.navigation.group.title, type: 'group', parentId: null });
        store.desktopRoutes.push({ id: pageId, title: bp.navigation.item.title, type: 'flowPage', parentId: groupId, schemaUid: `pg-${pageId}` });
        store.desktopRoutes.push({ id: tabId, title: bp.tabs[0].title, type: 'tabs', parentId: pageId, schemaUid: tabUid });
        store.desktopRoutesUiLayouts.push(
          { desktopRouteId: groupId, uiLayoutUid: bp.navigation.layoutUid },
          { desktopRouteId: pageId, uiLayoutUid: bp.navigation.layoutUid },
          { desktopRouteId: tabId, uiLayoutUid: bp.navigation.layoutUid },
        );
        store.flowModels.push({ uid: gridUid, use: 'BlockGridModel', parentId: tabUid, subKey: 'grid', props: { rows: {}, sizes: {}, rowOrder: [] }, stepParams: {} });
        subCtx.body = { data: { pageUid: `pg-${pageId}`, tabUid, groupId, pageId, tabId } };
      },
    }],
    ['addBlock', {
      handler: async (subCtx) => {
        const vals = structuredClone(subCtx.action.params.values);
        flowSurfaceCalls.push({ actionName: 'addBlock', values: vals });
        const uid = `fs-blk-${++seq}`;
        store.flowModels.push({ uid, use: 'TableBlockModel', parentId: vals.target?.uid, subKey: 'items', props: {}, stepParams: { cardSettings: { titleDescription: { title: vals.title } } } });
        subCtx.body = { data: { uid } };
      },
    }],
  ]);

  const portalActions = new Map([
    ['save', {
      handler: async (subCtx) => {
        const v = subCtx.action.params.values;
        const uid = `ldx-portal-${v.slug}`;
        const ex = store.uiLayouts.find((l) => l.uid === uid);
        if (ex) Object.assign(ex, v);
        else store.uiLayouts.push({ uid, ...v });
        subCtx.body = { data: { uid } };
      },
    }],
  ]);

  const ctx = {
    db,
    state: { currentUser: { id: 1, username: 'root' }, currentRoles: ['root'], currentRole: 'root' },
    app: {
      db,
      acl: { getRole: () => ({ revokeResource: () => {}, grantAction: () => {}, writeToACL: async () => {} }) },
      dataSourceManager: { dataSources: new Map() },
      resourceManager: {
        isDefined: (n) => n === 'flowSurfaces' || n === 'latticePortals',
        getResource: (n) => (n === 'flowSurfaces' ? { actions: fsActions } : (n === 'latticePortals' ? { actions: portalActions } : null)),
      },
    },
  };

  const actor = {
    userId: 1,
    username: 'root',
    organizationId: 'native-ui-lab',
    isAdmin: true,
    isRoot: true,
    roleNames: ['root'],
  };

  return { db, ctx, store, actor, flowSurfaceCalls, droppedTables, removedCollections };
}

test('M1-1: buildBlueprintCollectionDefaults builds NocoBase 2.2.50 defaults.collections.<Col>.fieldGroups and attaches to all applyBlueprint calls', async () => {
  const {
    buildBlueprintCollectionDefaults,
    orchestrateEnterpriseAppBuild,
  } = require(path.join(PLUGIN_ROOT, 'src/server/app-builder-orchestrator.js'));
  const { createDxosTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-tools-core.js'));

  // Unit check: excludes system/audit/tenant/deprecated fields
  const defaults = await buildBlueprintCollectionDefaults([
    {
      collectionName: 'latticeCustomVisits',
      fields: [
        { name: 'id', type: 'bigInt' },
        { name: 'organizationId', type: 'string' },
        { name: 'createdAt', type: 'date' },
        { name: 'updatedAt', type: 'date' },
        { name: 'visitCode', type: 'string' },
        { name: 'patientName', type: 'string' },
        { name: 'legacyCol', type: 'string', deprecated: true },
        { name: 'status', type: 'string' },
      ],
    },
  ]);
  assert.ok(defaults.collections.latticeCustomVisits);
  const fg = defaults.collections.latticeCustomVisits.fieldGroups[0];
  assert.equal(fg.key, 'fg-latticeCustomVisits-main');
  assert.equal(fg.title, 'Thông tin chính');
  assert.deepEqual(fg.fields, [{ field: 'visitCode' }, { field: 'patientName' }, { field: 'status' }]);

  // 1) orchestrateEnterpriseAppBuild -> ensurePortalAndBlocks attaches defaults
  const h1 = makeV2Harness();
  await orchestrateEnterpriseAppBuild(h1.ctx, h1.db, h1.actor, {
    appKey: 'fg-orch-app',
    collectionName: 'latticeCustomFieldGroups',
    collectionTitle: 'Kiểm thử FieldGroups',
    portalSlug: 'fg-orch-portal',
    pageTitle: 'Trang FieldGroups',
    roleName: 'ldx_fg_tester',
    fields: [
      { name: 'ticketCode', type: 'string', title: 'Mã phiếu' },
      { name: 'priority', type: 'string', title: 'Ưu tiên' },
    ],
  });
  const orchBp = h1.flowSurfaceCalls.find((c) => c.actionName === 'applyBlueprint')?.values;
  assert.ok(orchBp?.defaults?.collections?.latticeCustomFieldGroups?.fieldGroups?.length >= 1);
  const orchFgFields = orchBp.defaults.collections.latticeCustomFieldGroups.fieldGroups[0].fields.map((f) => f.field);
  assert.ok(orchFgFields.includes('ticketCode'));
  assert.equal(orchFgFields.includes('organizationId'), false);

  // 2) ai-builder-schema.js: composePageBlueprint & addBlock fallback attach defaults
  const tools = new Map(createDxosTools().map((t) => [t.definition.name, t]));
  const composeTool = tools.get('dxos_compose_page_blocks');
  const h2 = makeV2Harness({
    preExistingCollections: [
      { name: 'latticeCustomOrdersX', title: 'Orders X', fields: [{ name: 'orderNo', type: 'string' }, { name: 'totalVnd', type: 'float' }] },
    ],
  });
  await composeTool.invoke(h2.ctx, {
    action: 'composePageBlueprint',
    portalSlug: 'services',
    title: 'Trang Mới Compose',
    collection: 'latticeCustomOrdersX',
    tableFields: ['orderNo', 'totalVnd'],
  });
  const composeBp = h2.flowSurfaceCalls.find((c) => c.actionName === 'applyBlueprint')?.values;
  assert.ok(composeBp?.defaults?.collections?.latticeCustomOrdersX?.fieldGroups?.length >= 1);

  const addBlockFallbackDry = await composeTool.invoke(h2.ctx, {
    action: 'addBlock',
    portalSlug: 'brand-new-empty-portal',
    blockUse: 'table',
    title: 'Bảng Fallback',
    collection: 'latticeCustomOrdersX',
    fields: ['orderNo', 'totalVnd'],
    dryRun: true,
  });
  assert.ok(addBlockFallbackDry.previewBlueprint?.defaults?.collections?.latticeCustomOrdersX?.fieldGroups?.length >= 1);

  // 3) ai-surface-creative-tools.js: dxos_provision_role_workspace attaches defaults
  const provTool = tools.get('dxos_provision_role_workspace');
  await provTool.invoke(h2.ctx, {
    roleName: 'ldx_prov_fg',
    roleTitle: 'Kiểm thử Provision',
    portalSlug: 'services',
    pageTitle: 'Trang Provision FG',
    collectionName: 'latticeCustomOrdersX',
  });
  const provBp = h2.flowSurfaceCalls.filter((c) => c.actionName === 'applyBlueprint').pop()?.values;
  assert.ok(provBp?.defaults?.collections?.latticeCustomOrdersX?.fieldGroups?.length >= 1);
});

test('M1-2: orchestrateEnterpriseAppBuild executes LIFO compensating rollbackStack on failure leaving zero orphaned tables/roles/portals/AI/DMN/flows', async () => {
  const { orchestrateEnterpriseAppBuild } = require(path.join(PLUGIN_ROOT, 'src/server/app-builder-orchestrator.js'));

  const h = makeV2Harness({
    preExistingCollections: [
      { name: 'latticeCustomPreExisting', title: 'PreExisting', fields: [{ name: 'code', type: 'string' }] },
    ],
    failOnFlowV2: true,
  });

  await assert.rejects(
    () => orchestrateEnterpriseAppBuild(h.ctx, h.db, h.actor, {
      appKey: 'atomic-rollback-test',
      portalSlug: 'rollback-portal',
      pageTitle: 'Trang Rollback',
      roles: [{ roleName: 'ldx_rollback_role', roleTitle: 'Vai trò Rollback', aiUsername: 'dxos-rollback-bot' }],
      collections: [
        {
          collectionName: 'latticeCustomRbParent',
          collectionTitle: 'Parent RB',
          fields: [{ name: 'title', type: 'string' }],
        },
        {
          collectionName: 'latticeCustomRbChild',
          collectionTitle: 'Child RB',
          fields: [
            { name: 'parent', type: 'belongsTo', target: 'latticeCustomRbParent' },
            { name: 'tags', type: 'belongsToMany', target: 'latticeCustomRbParent', through: 'latticeCustomRbParentTags' },
          ],
        },
      ],
      dmnTables: [{
        tableKey: 'dmn_rollback_v1',
        name: 'DMN Rollback',
        hitPolicy: 'FIRST',
        inputsJson: [{ name: 'x', type: 'number' }],
        outputsJson: [{ name: 'y', type: 'string' }],
        rulesJson: [{ when: { x: { op: 'gt', value: 0 } }, then: { y: 'ok' } }],
      }],
      flowGraphs: [{
        ruleKey: 'flow_rollback_v1',
        name: 'Flow Rollback',
        graphJson: {
          version: 2,
          nodes: [
            { id: 't1', type: 'trigger.manual', config: {} },
            { id: 'a1', type: 'notify.send', config: { title: 'Hi', body: 'Test' } },
          ],
          edges: [{ id: 'e1', source: 't1', target: 'a1' }],
        },
      }],
    }),
    (err) => err.code === 'FLOW_INJECTED_FAIL' && err.rolledBack === true,
  );

  // Zero orphaned custom tables, fields, roles, portals, AI profiles/employees, DMN, or builtApps
  assert.equal(h.store.collections.some((c) => c.name.startsWith('latticeCustomRb')), false);
  assert.equal(h.store.collections.some((c) => c.name === 'latticeCustomPreExisting'), true, 'Pre-existing collection must remain untouched');
  assert.ok(h.droppedTables.includes('latticeCustomRbParent'));
  assert.ok(h.droppedTables.includes('latticeCustomRbChild'));
  assert.ok(h.droppedTables.includes('latticeCustomRbParentTags'));
  assert.equal(h.store.roles.some((r) => r.name === 'ldx_rollback_role'), false);
  assert.equal(h.store.dataSourcesRolesResources.some((r) => r.roleName === 'ldx_rollback_role'), false);
  assert.equal(h.store.uiLayouts.some((l) => l.uid === 'ldx-portal-rollback-portal'), false);
  assert.equal(h.store.uiLayouts.some((l) => l.uid === 'ldx-portal-services'), true, 'Pre-existing portal must remain untouched');
  assert.equal(h.store.desktopRoutes.length, 0);
  assert.equal(h.store.flowModels.length, 0);
  assert.equal(h.store.latticeAiProfiles.some((p) => p.username === 'dxos-rollback-bot'), false);
  assert.equal(h.store.aiEmployees.some((e) => e.username === 'dxos-rollback-bot'), false);
  assert.equal(h.store.latticeDecisionTables.some((d) => d.tableKey === 'dmn_rollback_v1'), false);
  assert.equal(h.store.latticeAutomationRules.some((r) => r.ruleKey === 'flow_rollback_v1'), false);
  assert.equal(h.store.latticeBuiltApps.length, 0);
});

test('M1-3: planEnterpriseApp greenfield appKey+prompt, targetSpec/spec/plan unwrapping, patchEnterpriseApp NL deprecateFields/removeBlocks, rebuildEnterpriseApp applySpecPatch, and ensureAiAssistant', async () => {
  const {
    planEnterpriseApp,
    orchestrateEnterpriseAppBuild,
    patchEnterpriseApp,
    rebuildEnterpriseApp,
  } = require(path.join(PLUGIN_ROOT, 'src/server/app-builder-orchestrator.js'));
  const { parseNaturalAppPlanOrPatch } = require(path.join(PLUGIN_ROOT, 'src/server/app-builder-planner.js'));

  const h = makeV2Harness();

  // 1) Greenfield appKey + prompt in planEnterpriseApp must NOT 404
  const greenPlan = await planEnterpriseApp(h.ctx, h.db, h.actor, {
    appKey: 'clinic-greenfield-v1',
    name: 'Phòng khám Greenfield',
    prompt: 'Dựng ứng dụng quản lý phòng khám bệnh nhân và đơn thuốc',
  });
  assert.equal(greenPlan.ok, true);
  assert.equal(greenPlan.appKey, 'clinic-greenfield-v1');
  assert.equal(greenPlan.plan.appName, 'Phòng khám Greenfield');
  assert.ok(greenPlan.candidateSpec.collections.length >= 2);

  // 2) Handoff: pass { targetSpec } / { spec } / { plan } directly into orchestrateEnterpriseAppBuild
  const built = await orchestrateEnterpriseAppBuild(h.ctx, h.db, h.actor, {
    targetSpec: {
      ...greenPlan.candidateSpec,
      collections: [
        {
          collectionName: 'latticeCustomPatchTarget',
          collectionTitle: 'Hồ sơ Kiểm định',
          fields: [
            { name: 'code', type: 'string', title: 'Mã' },
            { name: 'name', type: 'string', title: 'Tên' },
            { name: 'legacyNote', type: 'text', title: 'Ghi chú cũ' },
            { name: 'status', type: 'string', title: 'Trạng thái' },
          ],
        },
      ],
      roles: [{ roleName: 'ldx_clinic_qa', roleTitle: 'QA Phòng khám' }],
      portals: [{
        portalSlug: 'clinic-qa',
        pageTitle: 'Kiểm định Phòng khám',
        roleName: 'ldx_clinic_qa',
        collectionName: 'latticeCustomPatchTarget',
        blocks: [
          { blockUse: 'DxosPortalHeroBlockModel', title: 'Hero Kiểm định' },
          { blockUse: 'DxosBiChartBlockModel', title: 'Phân tích BI', collection: 'latticeCustomPatchTarget', chartType: 'bar', groupBy: 'status', metricOp: 'count' },
        ],
      }],
    },
    appKey: 'patch-rebuild-v1',
    name: 'Kiểm định Phòng khám v1',
  });
  assert.equal(built.built, true);
  assert.equal(built.appKey, 'patch-rebuild-v1');

  // Verify ensureAiAssistant: dxos_configure_platform in adminTools (not toolPermissions), isAdminBuilder: false, allowedRoles includes root/admin/ldx_admin/roleName
  const aiProf = h.store.latticeAiProfiles.find((p) => p.username === built.aiEmployee);
  assert.ok(aiProf);
  assert.equal(aiProf.isAdminBuilder, false);
  assert.equal(aiProf.toolPermissions?.dxos_configure_platform, undefined);
  assert.ok(aiProf.allowedRoles.includes('root'));
  assert.ok(aiProf.allowedRoles.includes('admin'));
  assert.ok(aiProf.allowedRoles.includes('ldx_admin'));
  assert.ok(aiProf.allowedRoles.includes('ldx_clinic_qa'));

  // 3) NL parse + patchEnterpriseApp preserves deprecateFields & removeBlocks
  const nlParsed = parseNaturalAppPlanOrPatch('Ngừng sử dụng trường legacyNote và xóa khối "Phân tích BI"', built.builtApp.sourceSpecJson);
  assert.deepEqual(nlParsed.deprecateFields, ['legacyNote']);
  assert.deepEqual(nlParsed.removeBlocks, ['Phân tích BI']);

  const patched = await patchEnterpriseApp(h.ctx, h.db, h.actor, {
    appKey: 'patch-rebuild-v1',
    prompt: 'Ngừng sử dụng trường legacyNote và xóa khối "Phân tích BI"',
  });
  assert.equal(patched.patched, true);
  const depFieldRow = h.store.fields.find((f) => f.collectionName === 'latticeCustomPatchTarget' && f.name === 'legacyNote');
  assert.equal(depFieldRow?.uiSchema?.deprecated, true);
  assert.equal(depFieldRow?.uiSchema?.['x-hidden'], true);
  const remainingBlocks = patched.builtApp.artifactRefsJson.portals[0].blockUids;
  assert.equal(
    h.store.flowModels.some((m) => remainingBlocks.includes(m.uid) && m.use === 'DxosBiChartBlockModel'),
    false,
    'Removed block DxosBiChartBlockModel must not remain in portal grid',
  );

  // 4) rebuildEnterpriseApp merges specPatch via applySpecPatch instead of shallow overwrite
  const rebuilt = await rebuildEnterpriseApp(h.ctx, h.db, h.actor, {
    appKey: 'patch-rebuild-v1',
    specPatch: {
      creativeTheme: 'emerald-ops',
      addFields: [{ collectionName: 'latticeCustomPatchTarget', name: 'verifiedScore', type: 'integer', title: 'Điểm kiểm định' }],
    },
  });
  assert.equal(rebuilt.rebuilt, true);
  assert.ok(rebuilt.fields.includes('verifiedScore'));
  assert.ok(rebuilt.fields.includes('legacyNote'), 'Existing collection fields must be preserved across rebuild');
  assert.equal(rebuilt.builtApp.sourceSpecJson.creativeTheme, 'emerald-ops');
});

test('M1-4: resolvePageGrid supports workspace, findPortalTargetPageWithMeta sorts by sort ASC + id ASC, snapshots throw 404 PAGE_NOT_FOUND, and bumpSurfaceRevision emits typed scopes', async () => {
  const {
    findPortalTargetPageWithMeta,
    resolvePageGrid,
    capturePageSnapshot,
    restorePageSnapshot,
    bumpSurfaceRevision,
    surfaceRevisionStore,
  } = require(path.join(PLUGIN_ROOT, 'src/server/ai-surface-creative-tools.js'));
  const { subscribeSurfaceEvents } = require(path.join(PLUGIN_ROOT, 'src/server/surface-events.js'));
  const { createDxosTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-tools-core.js'));

  const val = (r, k) => (typeof r?.get === 'function' ? r.get(k) : r?.[k]);

  // 1) findPortalTargetPageWithMeta sorts deterministically by sort ASC, id ASC (not jumping to secondary 'Tổng quan' page)
  const routes = [
    { id: 1, title: 'Group', type: 'group', parentId: null },
    { id: 30, title: 'Tổng quan Báo cáo', type: 'flowPage', parentId: 1, sort: 5, schemaUid: 'pg-overview' },
    { id: 31, title: 'Tabs Overview', type: 'tabs', parentId: 30, schemaUid: 'tab-overview' },
    { id: 20, title: 'Đơn hàng Vận tải', type: 'flowPage', parentId: 1, sort: 1, schemaUid: 'pg-landing' },
    { id: 21, title: 'Tabs Landing', type: 'tabs', parentId: 20, schemaUid: 'tab-landing' },
    { id: 25, title: 'Tạo đơn nhanh', type: 'flowPage', parentId: 1, sort: 1, schemaUid: 'pg-second' },
    { id: 26, title: 'Tabs Second', type: 'tabs', parentId: 25, schemaUid: 'tab-second' },
  ];
  const target = findPortalTargetPageWithMeta(routes, routes, null, val);
  assert.equal(target.pageRoute.id, 20, 'Must pick lowest sort (1) and lowest id (20) landing page');

  // 2) resolvePageGrid('workspace') targets ldx-workspace-home-grid + emits 'workspace' scope
  const h = makeV2Harness();
  h.store.desktopRoutes.push(
    { id: 901, title: 'Công việc của tôi', type: 'flowPage', path: '/admin/lattice-workspace', schemaUid: 'ldx-workspace-home-page' },
    { id: 902, title: 'Trang chủ', type: 'tabs', parentId: 901, schemaUid: 'ldx-workspace-home-tab' },
  );
  h.store.flowModels.push(
    {
      uid: 'ldx-workspace-home-grid',
      use: 'BlockGridModel',
      parentId: 'ldx-workspace-home-tab',
      subKey: 'grid',
      props: { rows: { r0: [['ws-hero']] }, sizes: { r0: [24] }, rowOrder: ['r0'] },
      stepParams: { gridSettings: { grid: { rows: { r0: [['ws-hero']] }, sizes: { r0: [24] }, rowOrder: ['r0'] } } },
    },
    {
      uid: 'ws-hero',
      use: 'DxosPortalHeroBlockModel',
      parentId: 'ldx-workspace-home-grid',
      subKey: 'items',
      props: { title: 'Chào mừng Workspace' },
      stepParams: { dxosBlockSettings: { config: { title: 'Chào mừng Workspace' } } },
    },
  );

  const wsResolved = await resolvePageGrid(h.db, 'workspace', null, val);
  assert.equal(wsResolved.grid?.uid, 'ldx-workspace-home-grid');
  assert.equal(wsResolved.tabSchemaUid, 'ldx-workspace-home-tab');
  assert.equal(wsResolved.matchedRequestedTitle, true);

  const events = [];
  const unsub = subscribeSurfaceEvents('workspace', (ev) => events.push(ev), { organizationId: 'native-ui-lab' });
  try {
    const tools = new Map(createDxosTools().map((t) => [t.definition.name, t]));
    const compose = tools.get('dxos_compose_page_blocks');
    const added = await compose.invoke(h.ctx, {
      action: 'addBlock',
      portalSlug: 'workspace',
      blockUse: 'DxosKpiMetricBlockModel',
      title: 'KPI Công việc',
      collection: 'latticeOrders',
    });
    assert.equal(added.applied, true);
    assert.ok(events.some((e) => Array.isArray(e.scopes) && e.scopes.includes('flowModels') && e.scopes.includes('workspace') && e.gridUid === 'ldx-workspace-home-grid' && e.tabUid === 'ldx-workspace-home-tab'));

    const creative = tools.get('dxos_design_creative_block');
    const crRes = await creative.invoke(h.ctx, {
      portalSlug: 'workspace',
      title: 'Khối Creative Grid',
      collectionName: 'latticeOrders',
    });
    assert.equal(crRes.applied, true);
    assert.ok(events.some((e) => e.lastMutatedUid === crRes.blockUid && e.gridUid === 'ldx-workspace-home-grid' && e.tabUid === 'ldx-workspace-home-tab'));
  } finally {
    unsub();
  }

  // 3) capturePageSnapshot & restorePageSnapshot throw 404 PAGE_NOT_FOUND with availablePages when pageTitle doesn't match
  await assert.rejects(
    () => capturePageSnapshot(h.db, { portalSlug: 'workspace', pageTitle: 'Trang Không Tồn Tại', organizationId: 'native-ui-lab' }, val),
    (err) => err.code === 'PAGE_NOT_FOUND' && err.status === 404 && Array.isArray(err.availablePages) && err.availablePages.length === 1,
  );
  await assert.rejects(
    () => restorePageSnapshot(h.db, { portalSlug: 'workspace', pageTitle: 'Trang Không Tồn Tại', organizationId: 'native-ui-lab' }, val),
    (err) => err.code === 'PAGE_NOT_FOUND' && err.status === 404 && Array.isArray(err.availablePages) && err.availablePages.length === 1,
  );

  // 4) bumpSurfaceRevision preserves explicit typed scopes + gridUid/tabUid
  const state = bumpSurfaceRevision('services', {
    organizationId: 'native-ui-lab',
    gridUid: 'flsxf5ampa1',
    tabUid: 'tab-services-1',
    scopes: ['flowModels', 'collections', 'routes', 'portals'],
    message: 'Full rebuild',
  });
  assert.deepEqual(state.scopes, ['flowModels', 'collections', 'routes', 'portals']);
  assert.equal(state.gridUid, 'flsxf5ampa1');
  assert.equal(state.tabUid, 'tab-services-1');
  assert.ok(surfaceRevisionStore.size >= 1);

  // 5) NocoBase 2.2.50 BlockGridModel layout v2 sync: updateGridLayout & extractGridBlockUids keep props.layout & stepParams.gridSettings.grid.layout in sync
  const { buildGridLayoutV2, extractGridBlockUids, placeBesideOrInsertBlock } = require(path.join(PLUGIN_ROOT, 'src/server/ai-surface-creative-tools.js'));
  const hV2Grid = makeV2Harness();
  const initialV2Layout = buildGridLayoutV2({
    rows: { dxos_row_0: [['blk-1']], dxos_row_1: [['blk-2']] },
    sizes: { dxos_row_0: [24], dxos_row_1: [24] },
    rowOrder: ['dxos_row_0', 'dxos_row_1'],
  });
  const v2Grid = {
    uid: 'flsxf5ampa1',
    use: 'BlockGridModel',
    parentId: 'tab-services-1',
    subKey: 'grid',
    props: {
      rows: { stale_row_0: [['blk-1']] },
      sizes: { stale_row_0: [24] },
      rowOrder: ['stale_row_0'],
      layout: initialV2Layout,
    },
    stepParams: {
      gridSettings: {
        grid: {
          rows: { stale_row_0: [['blk-1']] },
          sizes: { stale_row_0: [24] },
          rowOrder: ['stale_row_0'],
          layout: initialV2Layout,
        },
      },
    },
  };
  hV2Grid.store.flowModels.push(v2Grid);
  const extractedV2 = extractGridBlockUids(v2Grid);
  assert.deepEqual(extractedV2.ordered, ['blk-1', 'blk-2'], 'extractGridBlockUids must derive from layout v2 when present');

  const fmRepo = hV2Grid.db.getRepository('flowModels');
  await placeBesideOrInsertBlock(fmRepo, v2Grid, 'blk-3', null, (c, s, m) => new Error(m), { position: 'bottom' });
  const updatedGrid = hV2Grid.store.flowModels.find((m) => m.uid === 'flsxf5ampa1');
  assert.equal(updatedGrid.props.layout.version, 2);
  assert.equal(updatedGrid.props.layout.rows.length, 3);
  assert.deepEqual(updatedGrid.props.layout.rows[2], {
    id: updatedGrid.props.rowOrder[2],
    cells: [{ id: `${updatedGrid.props.rowOrder[2]}:cell:0`, items: ['blk-3'] }],
    sizes: [24],
  });
  assert.equal(updatedGrid.stepParams.gridSettings.grid.layout.version, 2);
  assert.equal(updatedGrid.stepParams.gridSettings.grid.layout.rows.length, 3);
  assert.deepEqual(updatedGrid.stepParams.gridSettings.grid.layout, updatedGrid.props.layout);
});

test('Gate 2 fixes: 100% tool descriptions, dxos_provision_role_workspace allowedRoles, patchEnterpriseApp top-level deprecateFields, mid-step rollback, standalone SSE scopes, and ReDoS safety', async () => {
  const { createDxosTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-tools-core.js'));
  const { subscribeSurfaceEvents } = require(path.join(PLUGIN_ROOT, 'src/server/surface-events.js'));
  const { parseNaturalAppPlanOrPatch } = require(path.join(PLUGIN_ROOT, 'src/server/app-builder-planner.js'));
  const {
    orchestrateEnterpriseAppBuild,
    patchEnterpriseApp,
    teardownBuiltApp,
  } = require(path.join(PLUGIN_ROOT, 'src/server/app-builder-orchestrator.js'));

  // 1) All 7 target tools have non-empty description on every top-level & nested schema property
  const tools = new Map(createDxosTools().map((t) => [t.definition?.name, t]));
  const walkMissing = (node, pfx, out) => {
    if (!node || typeof node !== 'object') return;
    if (node.properties && typeof node.properties === 'object') {
      for (const [k, v] of Object.entries(node.properties)) {
        const p = pfx ? `${pfx}.${k}` : k;
        if (!v || typeof v.description !== 'string' || !v.description.trim()) out.push(p);
        walkMissing(v, p, out);
      }
    }
    if (node.items && typeof node.items === 'object') walkMissing(node.items, `${pfx}[]`, out);
  };
  for (const toolName of [
    'dxos_compose_page_blocks',
    'dxos_manage_portal_and_acl',
    'dxos_extend_collection_schema',
    'dxos_manage_rbac_permissions',
    'dxos_recommend_page_blueprint',
    'dxos_design_creative_block',
    'dxos_snapshot_or_rollback_page',
  ]) {
    const tool = tools.get(toolName);
    assert.ok(tool, `Expected tool ${toolName}`);
    const missing = [];
    walkMissing(tool.jsonSchema || tool.definition?.parameters, '', missing);
    assert.deepEqual(missing, [], `${toolName} has properties missing description: ${missing.join(', ')}`);
  }

  // 2) Linear outer-quote stripping (ReDoS safety on large repeated quote prefix)
  const longQuoted = `${'"'.repeat(4000)}Biểu đồ Tồn kho`;
  const parsedLong = parseNaturalAppPlanOrPatch(`xóa khối ${longQuoted}`, {});
  assert.deepEqual(parsedLong.removeBlocks, ['Biểu đồ Tồn kho']);

  // 3) dxos_provision_role_workspace includes ['root', 'admin', 'ldx_admin', roleName] in allowedRoles
  const hProv = makeV2Harness();
  hProv.store.collections.push({ name: 'latticeOrders', title: 'Đơn hàng', fields: [{ name: 'code', type: 'string' }] });
  const provTool = tools.get('dxos_provision_role_workspace');
  const provRes = await provTool.invoke(hProv.ctx, {
    roleName: 'ldx_gate2_auditor',
    roleTitle: 'Kiểm toán Gate 2',
    portalSlug: 'gate2-audit',
    pageTitle: 'Kiểm toán',
    collectionName: 'latticeOrders',
  });
  assert.equal(provRes.provisioned, true);
  const provAi = hProv.store.latticeAiProfiles.find((p) => p.username === provRes.aiEmployee);
  assert.ok(provAi);
  assert.ok(provAi.allowedRoles.includes('root'));
  assert.ok(provAi.allowedRoles.includes('admin'));
  assert.ok(provAi.allowedRoles.includes('ldx_admin'));
  assert.ok(provAi.allowedRoles.includes('ldx_gate2_auditor'));

  // 4) patchEnterpriseApp merges top-level deprecateFields & removeBlocks BEFORE applySpecPatch
  const hPatch = makeV2Harness();
  await orchestrateEnterpriseAppBuild(hPatch.ctx, hPatch.db, hPatch.actor, {
    appKey: 'gate2-top-patch',
    name: 'Gate 2 Patch Test',
    collections: [{
      collectionName: 'latticeCustomGateTwo',
      collectionTitle: 'Hồ sơ Gate 2',
      fields: [
        { name: 'code', type: 'string', title: 'Mã' },
        { name: 'name', type: 'string', title: 'Tên' },
        { name: 'legacyNote', type: 'text', title: 'Ghi chú cũ' },
      ],
    }],
    roles: [{ roleName: 'ldx_gate2_ops', roleTitle: 'Vận hành Gate 2' }],
    portals: [{
      portalSlug: 'gate2-ops',
      pageTitle: 'Trang Gate 2',
      roleName: 'ldx_gate2_ops',
      collectionName: 'latticeCustomGateTwo',
      blocks: [
        { blockUse: 'DxosPortalHeroBlockModel', title: 'Hero Gate 2' },
        { blockUse: 'DxosBiChartBlockModel', title: 'Phân tích Gate 2', collection: 'latticeCustomGateTwo', chartType: 'bar', groupBy: 'status', metricOp: 'count' },
      ],
    }],
  });
  const topPatched = await patchEnterpriseApp(hPatch.ctx, hPatch.db, hPatch.actor, {
    appKey: 'gate2-top-patch',
    deprecateFields: ['legacyNote'],
    removeBlocks: ['Phân tích Gate 2'],
  });
  assert.equal(topPatched.patched, true);
  const depRow = hPatch.store.fields.find((f) => f.collectionName === 'latticeCustomGateTwo' && f.name === 'legacyNote');
  assert.equal(depRow?.uiSchema?.deprecated, true);
  assert.equal(depRow?.uiSchema?.['x-hidden'], true);
  assert.equal(depRow?.uiSchema?.readOnly, true);
  assert.equal(
    hPatch.store.flowModels.some((m) => topPatched.builtApp.artifactRefsJson.portals[0].blockUids.includes(m.uid) && m.use === 'DxosBiChartBlockModel'),
    false,
  );

  // 5) Mid-step rollback: partial collection failure rolls back created joinCollection; partial role RBAC failure rolls back created ldx_* role
  const hMidCol = makeV2Harness();
  hMidCol.store.collections.push({ name: 'latticeOrders', title: 'Orders', fields: [] });
  const origGetRepoCol = hMidCol.db.getRepository.bind(hMidCol.db);
  let colCreates = 0;
  hMidCol.db.getRepository = (name) => {
    const repo = origGetRepoCol(name);
    if (name !== 'collections' || !repo) return repo;
    const origCreate = repo.create;
    return {
      ...repo,
      create: async (opts) => {
        colCreates += 1;
        if (colCreates === 2) throw new Error('Injected failure right after joinCollection creation');
        return origCreate(opts);
      },
    };
  };
  await assert.rejects(() => orchestrateEnterpriseAppBuild(hMidCol.ctx, hMidCol.db, hMidCol.actor, {
    appKey: 'mid-col-fail',
    name: 'Mid Col Fail',
    collections: [{
      collectionName: 'latticeCustomMidJoin',
      collectionTitle: 'Mid Join',
      fields: [
        { name: 'code', type: 'string', title: 'Mã' },
        { name: 'orders', type: 'belongsToMany', target: 'latticeOrders', through: 'latticeCustomMidJoinOrders', foreignKey: 'midId', otherKey: 'orderId', title: 'Đơn hàng' },
      ],
    }],
    roles: [{ roleName: 'ldx_mid_col', roleTitle: 'Mid Col Role' }],
    portals: [{ portalSlug: 'mid-col', pageTitle: 'Mid Col', roleName: 'ldx_mid_col', collectionName: 'latticeCustomMidJoin', blocks: [{ blockUse: 'DxosPortalHeroBlockModel', title: 'Hero' }] }],
  }));
  assert.equal(hMidCol.store.collections.some((c) => c.name === 'latticeCustomMidJoinOrders'), false, 'Join collection must be rolled back mid-step');
  assert.ok(hMidCol.droppedTables.includes('latticeCustomMidJoinOrders'));

  const hMidRole = makeV2Harness();
  const origGetRepoRole = hMidRole.db.getRepository.bind(hMidRole.db);
  let resCreates = 0;
  hMidRole.db.getRepository = (name) => {
    const repo = origGetRepoRole(name);
    if (name !== 'dataSourcesRolesResources' || !repo) return repo;
    const origCreate = repo.create;
    return {
      ...repo,
      create: async (opts) => {
        resCreates += 1;
        if (resCreates === 2) throw new Error('Injected failure on 2nd collection RBAC grant');
        return origCreate(opts);
      },
    };
  };
  await assert.rejects(() => orchestrateEnterpriseAppBuild(hMidRole.ctx, hMidRole.db, hMidRole.actor, {
    appKey: 'mid-role-fail',
    name: 'Mid Role Fail',
    collections: [
      { collectionName: 'latticeCustomMidA', collectionTitle: 'Mid A', fields: [{ name: 'code', type: 'string', title: 'Mã' }] },
      { collectionName: 'latticeCustomMidB', collectionTitle: 'Mid B', fields: [{ name: 'code', type: 'string', title: 'Mã' }] },
    ],
    roles: [{ roleName: 'ldx_mid_role', roleTitle: 'Mid Role', collections: ['latticeCustomMidA', 'latticeCustomMidB'] }],
    portals: [{ portalSlug: 'mid-role', pageTitle: 'Mid Role', roleName: 'ldx_mid_role', collectionName: 'latticeCustomMidA', blocks: [{ blockUse: 'DxosPortalHeroBlockModel', title: 'Hero' }] }],
  }));
  assert.equal(hMidRole.store.roles.some((r) => r.name === 'ldx_mid_role'), false, 'New ldx_* role must be rolled back when RBAC loop fails mid-step');
  assert.equal((hMidRole.store.dataSourcesRolesResources || []).some((r) => r.roleName === 'ldx_mid_role'), false, 'First RBAC grant must be rolled back when 2nd fails');

  // 6) Standalone schema, portal ACL, and teardown emit typed SSE scopes
  const starEvents = [];
  const portalEvents = [];
  const unsubStar = subscribeSurfaceEvents('*', (ev) => starEvents.push(ev), { organizationId: 'native-ui-lab' });
  const unsubPortal = subscribeSurfaceEvents('gate2-ops', (ev) => portalEvents.push(ev), { organizationId: 'native-ui-lab' });
  try {
    const extTool = tools.get('dxos_extend_collection_schema');
    await extTool.invoke(hPatch.ctx, {
      operation: 'addFields',
      collectionName: 'latticeCustomGateTwo',
      fields: [{ name: 'auditTag', type: 'string', title: 'Thẻ kiểm toán' }],
    });
    assert.ok(starEvents.some((e) => Array.isArray(e.scopes) && e.scopes.includes('collections')), 'dxos_extend_collection_schema must emit collections scope');

    const aclTool = tools.get('dxos_manage_portal_and_acl');
    await aclTool.invoke(hPatch.ctx, {
      operation: 'grant',
      slug: 'gate2-ops',
      roleNames: ['ldx_gate2_ops'],
    });
    assert.ok(portalEvents.some((e) => Array.isArray(e.scopes) && e.scopes.includes('portals') && e.scopes.includes('routes')), 'dxos_manage_portal_and_acl must emit portals + routes scopes');

    portalEvents.length = 0;
    await teardownBuiltApp(hPatch.ctx, hPatch.db, hPatch.actor, { appKey: 'gate2-top-patch', keepData: false });
    assert.ok(
      portalEvents.some((e) => Array.isArray(e.scopes) && e.scopes.includes('portals') && e.scopes.includes('routes') && e.scopes.includes('collections')),
      'teardownBuiltApp must emit portals, routes & collections scopes',
    );
  } finally {
    unsubStar();
    unsubPortal();
  }
});

test('Challenger 4: mid-step rollback cleans up orphaned portal/route/flowModel/AI rows when applyBlueprint, upsertModel, or syncProfileToNocobaseAi fails mid-call', async () => {
  const { orchestrateEnterpriseAppBuild } = require(path.join(PLUGIN_ROOT, 'src/server/app-builder-orchestrator.js'));

  const makeMidSpec = (suffix) => ({
    appKey: `mid-portal-${suffix}`,
    name: `Mid Portal ${suffix}`,
    collections: [{
      collectionName: `latticeCustomMidPortal${suffix}`,
      collectionTitle: `Mid Portal ${suffix}`,
      fields: [{ name: 'code', type: 'string', title: 'Mã' }, { name: 'status', type: 'string', title: 'Trạng thái' }],
    }],
    roles: [{ roleName: `ldx_mid_p_${suffix.toLowerCase()}`, roleTitle: `Role ${suffix}` }],
    portals: [{
      portalSlug: `mid-portal-${suffix.toLowerCase()}`,
      pageTitle: `Page ${suffix}`,
      roleName: `ldx_mid_p_${suffix.toLowerCase()}`,
      collectionName: `latticeCustomMidPortal${suffix}`,
      blocks: [
        { blockUse: 'DxosPortalHeroBlockModel', title: 'Hero Block' },
        { blockUse: 'DxosKpiMetricBlockModel', title: 'KPI Block', collection: `latticeCustomMidPortal${suffix}` },
      ],
    }],
  });

  // 1) flowSurfaces:applyBlueprint creates routes/links/grid partially and THEN throws mid-ensurePortalAndBlocks
  const hBpFail = makeV2Harness();
  const origGetFs = hBpFail.ctx.app.resourceManager.getResource.bind(hBpFail.ctx.app.resourceManager);
  hBpFail.ctx.app.resourceManager.getResource = (n) => {
    const res = origGetFs(n);
    if (n !== 'flowSurfaces' || !res) return res;
    const origApply = res.actions.get('applyBlueprint').handler;
    const clonedActions = new Map(res.actions);
    clonedActions.set('applyBlueprint', {
      handler: async (subCtx) => {
        await origApply(subCtx);
        throw new Error('Injected partial failure inside flowSurfaces:applyBlueprint');
      },
    });
    return { ...res, actions: clonedActions };
  };
  await assert.rejects(
    () => orchestrateEnterpriseAppBuild(hBpFail.ctx, hBpFail.db, hBpFail.actor, makeMidSpec('A')),
    /Injected partial failure inside flowSurfaces:applyBlueprint/,
  );
  assert.equal(hBpFail.store.uiLayouts.some((l) => l.uid === 'ldx-portal-mid-portal-a'), false, 'uiLayouts must have 0 orphaned portals after mid-applyBlueprint fail');
  assert.equal(hBpFail.store.uiLayouts.length, 1);
  assert.equal(hBpFail.store.desktopRoutes.length, 0, 'desktopRoutes must have 0 orphaned routes after mid-applyBlueprint fail');
  assert.equal(hBpFail.store.desktopRoutesUiLayouts.length, 0, 'desktopRoutesUiLayouts must have 0 orphaned links');
  assert.equal(hBpFail.store.flowModels.length, 0, 'flowModels must have 0 orphaned grids/blocks');
  assert.equal(hBpFail.store.latticeAiProfiles.length, 0, 'latticeAiProfiles must be rolled back');
  assert.equal(hBpFail.store.aiEmployees.length, 0, 'aiEmployees must be rolled back');
  assert.equal(hBpFail.store.roles.some((r) => r.name === 'ldx_mid_p_a'), false);
  assert.equal(hBpFail.store.collections.some((c) => c.name === 'latticeCustomMidPortalA'), false);

  // 2) flowModels.upsertModel throws mid-block-attach (on 2nd block upsert) after applyBlueprint + 1st block succeeded
  const hUpsertFail = makeV2Harness();
  const origGetRepoUpsert = hUpsertFail.db.getRepository.bind(hUpsertFail.db);
  let blockUpserts = 0;
  hUpsertFail.db.getRepository = (name) => {
    const repo = origGetRepoUpsert(name);
    if (name !== 'flowModels' || !repo) return repo;
    const origUpsert = repo.upsertModel;
    return {
      ...repo,
      upsertModel: async (model) => {
        if (model?.use === 'DxosKpiMetricBlockModel' || (++blockUpserts > 2 && model?.subKey === 'items')) {
          throw new Error('Injected failure inside flowModels.upsertModel mid-block-attach');
        }
        return origUpsert(model);
      },
    };
  };
  await assert.rejects(
    () => orchestrateEnterpriseAppBuild(hUpsertFail.ctx, hUpsertFail.db, hUpsertFail.actor, makeMidSpec('B')),
    /Injected failure inside flowModels\.upsertModel/,
  );
  assert.equal(hUpsertFail.store.uiLayouts.some((l) => l.uid === 'ldx-portal-mid-portal-b'), false, 'uiLayouts must have 0 orphaned portals after mid-upsertModel fail');
  assert.equal(hUpsertFail.store.uiLayouts.length, 1);
  assert.equal(hUpsertFail.store.desktopRoutes.length, 0, 'desktopRoutes must have 0 orphaned routes after mid-upsertModel fail');
  assert.equal(hUpsertFail.store.desktopRoutesUiLayouts.length, 0, 'desktopRoutesUiLayouts must have 0 orphaned links');
  assert.equal(hUpsertFail.store.flowModels.length, 0, 'flowModels must have 0 orphaned grids/blocks after mid-upsertModel fail');
  assert.equal(hUpsertFail.store.latticeAiProfiles.length, 0);
  assert.equal(hUpsertFail.store.aiEmployees.length, 0);
  assert.equal(hUpsertFail.store.roles.some((r) => r.name === 'ldx_mid_p_b'), false);
  assert.equal(hUpsertFail.store.collections.some((c) => c.name === 'latticeCustomMidPortalB'), false);

  // 3) syncProfileToNocobaseAi throws mid-ensureAiAssistant after latticeAiProfiles & aiEmployees were created
  const hAiFail = makeV2Harness();
  const origGetRepoAi = hAiFail.db.getRepository.bind(hAiFail.db);
  hAiFail.db.getRepository = (name) => {
    const repo = origGetRepoAi(name);
    if (name !== 'rolesAiEmployees' || !repo) return repo;
    return {
      ...repo,
      create: async () => {
        throw new Error('Injected failure in rolesAiEmployees mid-syncProfileToNocobaseAi');
      },
    };
  };
  await assert.rejects(
    () => orchestrateEnterpriseAppBuild(hAiFail.ctx, hAiFail.db, hAiFail.actor, makeMidSpec('C')),
    /Injected failure in rolesAiEmployees mid-syncProfileToNocobaseAi/,
  );
  assert.equal(hAiFail.store.latticeAiProfiles.length, 0, 'latticeAiProfiles must be rolled back on mid-ensureAiAssistant fail');
  assert.equal(hAiFail.store.aiEmployees.length, 0, 'aiEmployees must be rolled back on mid-ensureAiAssistant fail');
  assert.equal(hAiFail.store.roles.some((r) => r.name === 'ldx_mid_p_c'), false);
  assert.equal(hAiFail.store.collections.some((c) => c.name === 'latticeCustomMidPortalC'), false);
});

test('Warehouse incident regressions: defaults merges live DB & visible organizationId, ensureCollectionFieldInterfaces backfills, addBlock uses resourceInit, updateFieldMeta persists top-level interface, and includeTable=false avoids anchor tables', async () => {
  const {
    buildBlueprintCollectionDefaults,
    ensureCollectionFieldInterfaces,
  } = require(path.join(PLUGIN_ROOT, 'src/server/ai-surface-creative-tools.js'));
  const { createDxosTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-tools-core.js'));
  const tools = new Map(createDxosTools().map((t) => [t.definition.name, t]));

  // 1) buildBlueprintCollectionDefaults: merges live DB fields with subset tableFields AND includes visible !hidden organizationId in fieldGroups[1]
  const h = makeV2Harness({
    preExistingCollections: [
      {
        name: 'latticeOrders',
        title: 'Orders',
        fields: [
          { name: 'id', type: 'bigInt', interface: 'integer' },
          { name: 'organizationId', type: 'string', interface: 'input', uiSchema: { title: 'Org', 'x-component': 'Input' } },
          { name: 'orderCode', type: 'string', interface: 'input' },
          { name: 'customerName', type: 'string', interface: 'input' },
          { name: 'priority', type: 'string', interface: 'select' },
          { name: 'totalAmount', type: 'float', interface: 'number' },
          { name: 'createdAt', type: 'date', interface: 'createdAt' },
        ],
      },
      {
        name: 'latticeStockLots',
        title: 'Stock Lots',
        fields: [
          { name: 'id', type: 'bigInt' },
          { name: 'organizationId', type: 'string', interface: 'input' },
          { name: 'lotCode', type: 'string' },
          { name: 'qtyOnHand', type: 'integer' },
          { name: 'expiryDate', type: 'date' },
          { name: 'status', type: 'string' },
          { name: 'createdBy', type: 'bigInt' },
        ],
      },
    ],
  });
  let fSeq = 900;
  for (const col of h.store.collections) {
    if (Array.isArray(col.fields)) {
      for (const f of col.fields) {
        h.store.fields.push({ id: ++fSeq, collectionName: col.name, ...f });
      }
    }
  }

  const mergedDefaults = await buildBlueprintCollectionDefaults([
    { collectionName: 'latticeOrders', fields: [{ name: 'orderCode' }, { name: 'customerName' }] },
  ], h.db);
  const orderGroups = mergedDefaults.collections.latticeOrders.fieldGroups;
  assert.ok(orderGroups.length >= 2, 'Must create secondary group for uncovered live DB popup fields');
  const mainFields = orderGroups[0].fields.map((f) => f.field);
  const extraFields = orderGroups[1].fields.map((f) => f.field);
  assert.deepEqual(mainFields.slice(0, 2), ['orderCode', 'customerName']);
  assert.ok(mainFields.includes('priority'), 'Uncovered live DB business field must be merged into defaults');
  assert.ok(mainFields.includes('totalAmount'), 'Uncovered live DB numeric field must be merged into defaults');
  assert.equal(mainFields.includes('organizationId'), false, 'Primary group stays focused on business fields');
  assert.ok(extraFields.includes('organizationId'), 'Visible !hidden organizationId must be included in secondary fieldGroup for NocoBase popup coverage');

  // 2) ensureCollectionFieldInterfaces backfills missing top-level interface + options.interface (skipping id/organizationId/createdBy)
  let loadCalls = 0;
  const origGetRepo = h.db.getRepository.bind(h.db);
  h.db.getRepository = (name) => {
    const repo = origGetRepo(name);
    if (name !== 'collections') return repo;
    return {
      ...repo,
      findOne: async (opts) => {
        const row = await repo.findOne(opts);
        if (!row) return null;
        const origLoad = row.load;
        row.load = async (arg) => {
          loadCalls += 1;
          return origLoad ? origLoad(arg) : undefined;
        };
        return row;
      },
    };
  };
  const bfRes = await ensureCollectionFieldInterfaces(h.db, ['latticeStockLots']);
  assert.ok(bfRes.updatedCount >= 4, `Expected >= 4 backfilled fields on latticeStockLots, got ${bfRes.updatedCount}`);
  assert.ok(loadCalls >= 1, 'ensureCollectionFieldInterfaces must reload collection fields metadata');
  const lotFields = h.store.fields.filter((f) => f.collectionName === 'latticeStockLots');
  const lotCodeRow = lotFields.find((f) => f.name === 'lotCode');
  const qtyRow = lotFields.find((f) => f.name === 'qtyOnHand');
  const expiryRow = lotFields.find((f) => f.name === 'expiryDate');
  const orgRow = lotFields.find((f) => f.name === 'organizationId');
  assert.equal(lotCodeRow.interface, 'input');
  assert.equal(lotCodeRow.options?.interface, 'input');
  assert.equal(qtyRow.interface, 'integer');
  assert.equal(expiryRow.interface, 'datetime');
  assert.equal(orgRow.interface, 'input', 'Existing organizationId should remain untouched');

  // 3) dxos_extend_collection_schema(updateFieldMeta) persists top-level interface + options.interface + uiSchema
  const extendTool = tools.get('dxos_extend_collection_schema');
  const updMeta = await extendTool.invoke({ ...h.ctx, db: h.db }, {
    operation: 'updateFieldMeta',
    collectionName: 'latticeStockLots',
    fieldName: 'status',
    interface: 'select',
    title: 'Trạng thái lô',
  });
  assert.equal(updMeta.updated, true);
  const statusRow = h.store.fields.find((f) => f.collectionName === 'latticeStockLots' && f.name === 'status');
  assert.equal(statusRow.interface, 'select');
  assert.equal(statusRow.options?.interface, 'select');
  assert.equal(statusRow.uiSchema?.title, 'Trạng thái lô');

  // 4) dxos_compose_page_blocks(composePageBlueprint, includeTable: false) creates portal page + DX-OS blocks WITHOUT native table or dummy anchor table
  const composeTool = tools.get('dxos_compose_page_blocks');
  const noTableRes = await composeTool.invoke({ ...h.ctx, db: h.db }, {
    action: 'composePageBlueprint',
    portalSlug: 'warehouse-no-table',
    title: 'Điều hành Kho',
    collection: 'latticeStockLots',
    includeTable: false,
    dxosBlocks: [
      { blockUse: 'DxosPortalHeroBlockModel', title: 'Tổng quan Kho' },
      { blockUse: 'DxosRecordWorkbenchBlockModel', title: 'Bàn làm việc Lô hàng', collection: 'latticeStockLots' },
      { blockUse: 'DxosBiChartBlockModel', title: 'Phân tích Tồn kho', collection: 'latticeOrders' },
    ],
  });
  assert.equal(noTableRes.applied, true);
  const noTableBp = h.flowSurfaceCalls.find((c) => c.actionName === 'applyBlueprint' && c.values.navigation?.layoutUid === 'ldx-portal-warehouse-no-table')?.values;
  assert.equal(noTableBp, undefined, 'composePageBlueprint(includeTable=false) skips native applyBlueprint when 0 native blocks');
  assert.ok(h.store.uiLayouts.some((l) => l.uid === 'ldx-portal-warehouse-no-table'), 'Must create uiLayout for warehouse-no-table');
  assert.ok(h.store.desktopRoutes.some((r) => r.type === 'flowPage' && r.title === 'Điều hành Kho'), 'Must create flowPage route');
  assert.ok(h.store.flowModels.some((m) => m.use === 'BlockGridModel'), 'Must create BlockGridModel');
  assert.equal(h.store.collections.some((c) => /Custom.*Board/i.test(c.name)), false, 'Must NEVER create dummy anchor tables');
  assert.ok(h.store.flowModels.some((m) => m.use === 'DxosRecordWorkbenchBlockModel' && (m.stepParams?.dxosBlockSettings?.config?.title === 'Bàn làm việc Lô hàng' || m.props?.title === 'Bàn làm việc Lô hàng')));

  // 5) dxos_compose_page_blocks(addBlock) on existing page uses defaults + resourceInit (NOT resource.binding)
  const addTblRes = await composeTool.invoke({ ...h.ctx, db: h.db }, {
    action: 'addBlock',
    portalSlug: 'warehouse-no-table',
    pageTitle: 'Điều hành Kho',
    blockUse: 'TableBlockModel',
    title: 'Danh sách Đơn hàng',
    collection: 'latticeOrders',
    fields: ['orderCode', 'customerName'],
  });
  assert.equal(addTblRes.applied, true);
  const addCall = h.flowSurfaceCalls.find((c) => c.actionName === 'addBlock' && c.values.title === 'Danh sách Đơn hàng');
  assert.ok(addCall, 'Must invoke flowSurfaces:addBlock');
  assert.equal(addCall.values.resourceInit?.collectionName, 'latticeOrders');
  assert.equal(addCall.values.resourceInit?.dataSourceKey, 'main');
  assert.equal(addCall.values.resource?.binding, undefined, 'Must NOT pass resource.binding on non-popup addBlock');
  assert.ok(addCall.values.defaults?.collections?.latticeOrders?.fieldGroups?.length >= 2, 'Must attach defaults covering visible organizationId');
});
