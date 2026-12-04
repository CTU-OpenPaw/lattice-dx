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

// Faithful in-memory model of NocoBase @nocobase/acl (acl.ts:144):
// grantAction without `fields` leaves params.whitelist unrestricted (undefined);
// grantAction with `fields` sets params.whitelist = fields.
function createMockAcl() {
  const roles = new Map();
  return {
    define({ role }) {
      const actions = new Map();
      const roleObj = {
        role,
        revokeResource(resourceName) {
          for (const key of [...actions.keys()]) {
            if (key.startsWith(`${resourceName}:`)) actions.delete(key);
          }
        },
        grantAction(actionPath, params = {}) {
          const next = { ...params };
          if (Array.isArray(params.fields)) next.whitelist = [...params.fields];
          actions.set(actionPath, next);
        },
        getActionParams(actionPath) {
          return actions.get(actionPath) || null;
        },
      };
      roles.set(role, roleObj);
      return roleObj;
    },
    getRole(role) {
      return roles.get(role) || null;
    },
    can({ role, resource, action }) {
      const r = roles.get(role);
      if (!r) return null;
      const p = r.getActionParams(`${resource}:${action}`);
      return p ? { role, resource, action, params: p } : null;
    },
  };
}

const {
  createDxosTools,
  val,
  failTool,
  resolveCallerRoleNames,
  isStudioAdmin,
  resolveActorScope,
  safeGetResource,
  invokeResourceAction,
  createAuditedTool,
  SYSTEM_PROTECTED_COLLECTIONS,
  CUSTOM_COLLECTION_RE,
  FIELD_NAME_RE,
  SLUG_RE,
  ALLOWED_BLOCK_MODELS,
} = require('../src/server/ai-tools-core');
const { createBuilderTools } = require('../src/server/ai-builder-tools');
const { createDxosAiActions } = require('../src/server/ai-resource');
const { STARTER_AI_BLUEPRINTS } = require('../src/server/ai-schemas');
const {
  readFlowModelMeta,
  extractGridBlockUids,
  findPortalTargetPage,
  resolvePageGrid,
  resolveBlockUidByHint,
  synthesizeNaturalCreativeBlueprint,
  buildRecommendedBlueprintFromFields,
  buildRbacActionsSpec,
  propagatePortalRolesToRoutes,
} = require('../src/server/ai-surface-creative-tools');

function makeM2Harness(seed = {}) {
  const flowModels = seed.flowModels ? seed.flowModels.map((r) => ({ ...r })) : [];
  const uiLayouts = seed.uiLayouts ? seed.uiLayouts.map((r) => ({ ...r })) : [];
  const desktopRoutes = seed.desktopRoutes ? seed.desktopRoutes.map((r) => ({ ...r })) : [];
  const desktopRoutesUiLayouts = seed.desktopRoutesUiLayouts ? seed.desktopRoutesUiLayouts.map((r) => ({ ...r })) : [];
  const rolesDesktopRoutes = seed.rolesDesktopRoutes ? seed.rolesDesktopRoutes.map((r) => ({ ...r })) : [];
  const collections = seed.collections ? seed.collections.map((r) => ({ ...r })) : [];
  const fields = seed.fields ? seed.fields.map((r) => ({ ...r })) : [];
  const roles = seed.roles ? seed.roles.map((r) => ({ ...r })) : [
    { name: 'root', title: 'Root', allowConfigure: true },
    { name: 'admin', title: 'Admin', allowConfigure: true },
    { name: 'ldx_admin', title: 'Org Admin', allowConfigure: true, snippets: ['pm'] },
    { name: 'ldx_employee', title: 'Nhân viên', allowConfigure: false, snippets: [] },
    { name: 'ldx_manager', title: 'Quản lý', allowConfigure: false, snippets: [] },
    { name: 'ui_builder', title: 'UI Builder', allowConfigure: true, snippets: ['pm'] },
  ];
  const dataSourcesRoles = seed.dataSourcesRoles ? seed.dataSourcesRoles.map((r) => ({ ...r })) : [];
  const dataSourcesRolesResources = seed.dataSourcesRolesResources ? seed.dataSourcesRolesResources.map((r) => ({ ...r })) : [];
  const latticeEmployees = seed.latticeEmployees ? seed.latticeEmployees.map((r) => ({ ...r })) : [];
  const latticeBuiltApps = seed.latticeBuiltApps ? seed.latticeBuiltApps.map((r) => ({ ...r })) : [];
  const applicationPlugins = seed.applicationPlugins ? seed.applicationPlugins.map((r) => ({ ...r })) : [
    { name: '@latticedx/plugin-lattice-foundation', packageName: '@latticedx/plugin-lattice-foundation', options: { portals: {} } },
  ];
  const latticeUiSnapshots = [];
  const latticeAiAuditLogs = [];
  const latticeAiProfiles = [];

  const store = {
    flowModels,
    uiLayouts,
    desktopRoutes,
    desktopRoutesUiLayouts,
    rolesDesktopRoutes,
    collections,
    fields,
    roles,
    dataSourcesRoles,
    dataSourcesRolesResources,
    latticeEmployees,
    latticeBuiltApps,
    applicationPlugins,
    latticeUiSnapshots,
    latticeAiAuditLogs,
    latticeAiProfiles,
  };

  const matchFilter = (row, filter = {}) => Object.entries(filter).every(([k, v]) => {
    if (k === '$or' && Array.isArray(v)) return v.some((sub) => matchFilter(row, sub));
    if (v && typeof v === 'object' && '$in' in v) return v.$in.includes(row[k]);
    return row[k] === v;
  });

  const wrap = (arr, row, extra = {}) => ({
    ...row,
    ...extra,
    get: (k) => (k === 'fields' && row.fields ? row.fields : row[k]),
    toJSON: () => ({ ...row }),
    update: async (u) => {
      Object.assign(row, u);
      return wrap(arr, row, extra);
    },
  });

  let nextId = 1000;
  const db = {
    store,
    sequelize: { transaction: async (fn) => fn({}) },
    sync: async () => {},
    hasCollection: (n) => collections.some((c) => c.name === n),
    getCollection: (n) => collections.find((c) => c.name === n) || null,
    getRepository(name) {
      const arr = store[name];
      if (!arr) return null;
      const base = {
        find: async ({ filter = {}, limit = 200 } = {}) => arr.filter((r) => matchFilter(r, filter)).slice(0, limit).map((r) => wrap(arr, r)),
        findOne: async ({ filter = {}, filterByTk } = {}) => {
          const hit = filterByTk != null
            ? arr.find((r) => String(r.id ?? r.uid ?? r.name) === String(filterByTk))
            : arr.find((r) => matchFilter(r, filter));
          if (!hit) return null;
          if (name === 'collections') {
            return wrap(arr, hit, {
              load: async () => {},
              getFields: async () => hit.fields || [],
            });
          }
          if (name === 'dataSourcesRolesResources') {
            return wrap(arr, hit, {
              writeToACL: async ({ acl }) => {
                if (!acl) return;
                const role = acl.getRole(hit.roleName);
                if (!role) return;
                role.revokeResource(hit.name);
                for (const act of hit.actions || []) {
                  role.grantAction(`${hit.name}:${act.name}`, {
                    ...(act.fields ? { fields: act.fields } : {}),
                    ...(act.scope ? { scope: act.scope } : {}),
                  });
                }
              },
            });
          }
          return wrap(arr, hit);
        },
        count: async ({ filter = {} } = {}) => arr.filter((r) => matchFilter(r, filter)).length,
        create: async ({ values }) => {
          const id = values.id ?? ++nextId;
          const row = { id, ...values };
          arr.push(row);
          if (name === 'dataSourcesRolesResources') {
            return wrap(arr, row, {
              writeToACL: async ({ acl }) => {
                if (!acl) return;
                const role = acl.getRole(row.roleName);
                if (!role) return;
                role.revokeResource(row.name);
                for (const act of row.actions || []) {
                  role.grantAction(`${row.name}:${act.name}`, {
                    ...(act.fields ? { fields: act.fields } : {}),
                    ...(act.scope ? { scope: act.scope } : {}),
                  });
                }
              },
            });
          }
          return wrap(arr, row);
        },
        update: async ({ filter = {}, values }) => {
          const hits = arr.filter((r) => matchFilter(r, filter));
          for (const h of hits) Object.assign(h, values);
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
          if (idx >= 0) arr[idx] = { ...arr[idx], ...model };
          else arr.push({ ...model });
          return model.uid;
        };
        // Mimic NocoBase repository.ts:1733-1760: top-level keys (props, decoratorProps, stepParams) replace existing keys
        base.updateSingleNode = async (node) => {
          const hit = arr.find((m) => m.uid === node.uid);
          if (!hit) return false;
          Object.assign(hit, node);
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

  const flowSurfaceCalls = [];
  const portalSaveCalls = [];
  const acl = seed.acl || createMockAcl();
  const distinctActions = seed.distinctFlowSurfaces
    ? new Map([
        ['updateSettings', {
          handler: async (subCtx) => {
            const v = subCtx.action.params.values;
            flowSurfaceCalls.push({ actionName: 'updateSettings', values: v });
            const hit = flowModels.find((m) => m.uid === v.target?.uid);
            if (hit) {
              hit.stepParams = { ...(hit.stepParams || {}), ...(v.stepParams || {}) };
              if (hit.props) {
                delete hit.props.title;
                delete hit.props.displayTitle;
              }
              if (hit.decoratorProps) {
                delete hit.decoratorProps.title;
                delete hit.decoratorProps.description;
              }
            }
            subCtx.body = { ok: true };
          },
        }],
      ])
    : null;

  const ctx = {
    db,
    state: seed.state || { currentUser: { id: 1, username: 'root' }, currentRoles: ['root'], currentRole: 'root' },
    app: {
      acl,
      dataSourceManager: { dataSources: new Map([['main', { acl }]]) },
      resourceManager: {
        isDefined: (resName) => (resName === 'flowSurfaces' ? Boolean(distinctActions) : resName === 'latticePortals'),
        getResource: (resName) => {
          if (resName === 'flowSurfaces' && distinctActions) {
            return { actions: distinctActions };
          }
          if (resName === 'latticePortals') {
            return {
              actions: new Map([
                ['save', {
                  handler: async (subCtx) => {
                    const v = subCtx.action.params.values;
                    const uid = v.uid || `ldx-portal-${v.slug}`;
                    const nextPortal = { ...v, uid };
                    portalSaveCalls.push(nextPortal);
                    const exist = uiLayouts.find((l) => l.uid === uid);
                    if (exist) Object.assign(exist, nextPortal);
                    else uiLayouts.push({ ...nextPortal, routePath: `/p/${v.slug}` });
                    const pluginRow = applicationPlugins[0];
                    if (pluginRow) {
                      pluginRow.options = pluginRow.options || {};
                      pluginRow.options.portals = pluginRow.options.portals || {};
                      pluginRow.options.portals[uid] = {
                        ...(pluginRow.options.portals[uid] || {}),
                        roles: v.roles || [],
                        ...(v.organizationId ? { organizationId: v.organizationId } : {}),
                      };
                    }
                    subCtx.body = { ...nextPortal, routePath: `/p/${v.slug}` };
                  },
                }],
              ]),
            };
          }
          return null;
        },
      },
    },
  };

  const tools = createBuilderTools({
    val,
    failTool,
    resolveCallerRoleNames,
    isStudioAdmin,
    resolveActorScope,
    safeGetResource,
    invokeResourceAction,
    createAuditedTool,
    SYSTEM_PROTECTED_COLLECTIONS,
    CUSTOM_COLLECTION_RE,
    FIELD_NAME_RE,
    SLUG_RE,
    ALLOWED_BLOCK_MODELS,
  });
  const allTools = createDxosTools();
  const byName = new Map([...allTools, ...tools].map((t) => [t.definition.name, t]));
  return { db, ctx, store, byName, acl, flowSurfaceCalls, portalSaveCalls };
}

// =============================================================================
// DEFECT #4: Layout Inventory Accuracy
// =============================================================================

test('RED Defect #4a: readFlowModelMeta reads Sequelize .get(), cardSettings.titleDescription.title, collection & dataSourceKey, and extractGridBlockUids falls back from empty gridSettings.grid', () => {
  const seqModel = {
    get: (k) => ({
      uid: 'tbl-warranty-1',
      use: 'TableBlockModel',
      props: {},
      stepParams: {
        cardSettings: { titleDescription: { title: 'Danh sách Bảo hành', description: 'Theo dõi' } },
        resourceSettings: { init: { dataSourceKey: 'main', collectionName: 'latticeCustomWarranties' } },
      },
    }[k]),
  };
  const meta = readFlowModelMeta(seqModel, 'tbl-warranty-1');
  assert.equal(meta.title, 'Danh sách Bảo hành');
  assert.equal(meta.collection, 'latticeCustomWarranties');
  assert.equal(meta.dataSourceKey, 'main');

  const gridWithEmptySettings = {
    uid: 'grid-1',
    props: { rows: { r0: [['tbl-1'], ['frm-1']] }, rowOrder: ['r0'] },
    stepParams: { gridSettings: { grid: {} } },
  };
  const extracted = extractGridBlockUids(gridWithEmptySettings);
  assert.deepEqual(extracted.ordered, ['tbl-1', 'frm-1']);
});

test('RED Defect #4b: findPortalTargetPage prefers exact diacritic-insensitive match & tabs-backed page; listBlocks returns pageNotFound instead of silent wrong page', async () => {
  const { db, ctx, byName } = makeM2Harness({
    uiLayouts: [{ uid: 'ldx-portal-warranty', title: 'Bảo hành', routePath: '/p/warranty' }],
    desktopRoutes: [
      { id: 1, title: 'Nhóm chính', type: 'group', parentId: null },
      { id: 2, title: 'Tổng quan Bảo hành Mở rộng', type: 'flowPage', parentId: 1, schemaUid: 'pg-sub' },
      { id: 3, title: 'Bảo hành', type: 'flowPage', parentId: 1, schemaUid: 'pg-exact-notabs' },
      { id: 4, title: 'Bảo hành', type: 'flowPage', parentId: 1, schemaUid: 'pg-exact-tabs' },
      { id: 5, title: 'Tabs Bảo hành', type: 'tabs', parentId: 4, schemaUid: 'tab-exact' },
    ],
    desktopRoutesUiLayouts: [
      { desktopRouteId: 1, uiLayoutUid: 'ldx-portal-warranty' },
      { desktopRouteId: 2, uiLayoutUid: 'ldx-portal-warranty' },
      { desktopRouteId: 3, uiLayoutUid: 'ldx-portal-warranty' },
      { desktopRouteId: 4, uiLayoutUid: 'ldx-portal-warranty' },
      { desktopRouteId: 5, uiLayoutUid: 'ldx-portal-warranty' },
    ],
    flowModels: [
      {
        uid: 'grid-exact',
        use: 'BlockGridModel',
        parentId: 'tab-exact',
        subKey: 'grid',
        props: { rows: { r0: [['tbl-w']] }, rowOrder: ['r0'] },
        stepParams: {},
      },
      {
        uid: 'tbl-w',
        use: 'TableBlockModel',
        parentId: 'grid-exact',
        props: {},
        stepParams: {
          cardSettings: { titleDescription: { title: 'Phiếu Bảo hành' } },
          resourceSettings: { init: { dataSourceKey: 'main', collectionName: 'latticeCustomWarranties' } },
        },
      },
    ],
  });

  const resolved = await resolvePageGrid(db, 'warranty', 'bao hanh', val);
  assert.equal(val(resolved.pageRoute, 'id'), 4, 'Must pick exact normalized match with tabs child');
  assert.equal(resolved.matchedRequestedTitle, true);
  assert.ok(Array.isArray(resolved.availablePages) && resolved.availablePages.length === 3);

  const compose = byName.get('dxos_compose_page_blocks');
  const missingPageRes = await compose.invoke(ctx, { action: 'listBlocks', portalSlug: 'warranty', pageTitle: 'Trang Khong Ton Tai' });
  assert.deepEqual(missingPageRes.blocks, []);
  assert.equal(missingPageRes.pageNotFound, true);
  assert.equal(missingPageRes.matchedRequestedTitle, false);
  assert.ok(Array.isArray(missingPageRes.availablePages) && missingPageRes.availablePages.length === 3);
});

test('RED Defect #4c: dxos_recommend_page_blueprint & dxos_inspect_architecture inspect live 2-table + 1-form grid without fabricating Hero/KPI', async () => {
  const { ctx, byName } = makeM2Harness({
    uiLayouts: [{ uid: 'ldx-portal-hung-warranty', title: 'Bảo hành Hưng', routePath: '/p/hung-warranty' }],
    desktopRoutes: [
      { id: 10, title: 'Nghiệp vụ', type: 'group', parentId: null },
      { id: 11, title: 'Phiếu Bảo hành', type: 'flowPage', parentId: 10, schemaUid: 'pg-hw' },
      { id: 12, title: 'Tabs', type: 'tabs', parentId: 11, schemaUid: 'tab-hw' },
    ],
    desktopRoutesUiLayouts: [
      { desktopRouteId: 10, uiLayoutUid: 'ldx-portal-hung-warranty' },
      { desktopRouteId: 11, uiLayoutUid: 'ldx-portal-hung-warranty' },
      { desktopRouteId: 12, uiLayoutUid: 'ldx-portal-hung-warranty' },
    ],
    collections: [
      { name: 'latticeCustomWarranties', title: 'Bảo hành', fields: [{ name: 'code', type: 'string' }, { name: 'status', type: 'string', interface: 'select', uiSchema: { enum: ['open', 'closed'] } }] },
    ],
    flowModels: [
      {
        uid: 'grid-hw',
        use: 'BlockGridModel',
        parentId: 'tab-hw',
        subKey: 'grid',
        props: { rows: { r0: [['tbl-1'], ['tbl-2']], r1: [['frm-1']] }, sizes: { r0: [12, 12], r1: [24] }, rowOrder: ['r0', 'r1'] },
        stepParams: {},
      },
      {
        uid: 'tbl-1',
        use: 'TableBlockModel',
        parentId: 'grid-hw',
        props: {},
        stepParams: { cardSettings: { titleDescription: { title: 'Bảng Yêu cầu' } }, resourceSettings: { init: { dataSourceKey: 'main', collectionName: 'latticeCustomWarranties' } } },
      },
      {
        uid: 'tbl-2',
        use: 'TableBlockModel',
        parentId: 'grid-hw',
        props: {},
        stepParams: { cardSettings: { titleDescription: { title: 'Bảng Lịch sử' } }, resourceSettings: { init: { dataSourceKey: 'main', collectionName: 'latticeCustomWarranties' } } },
      },
      {
        uid: 'frm-1',
        use: 'CreateFormModel',
        parentId: 'grid-hw',
        props: {},
        stepParams: { cardSettings: { titleDescription: { title: 'Tạo phiếu mới' } }, resourceSettings: { init: { dataSourceKey: 'main', collectionName: 'latticeCustomWarranties' } } },
      },
    ],
  });

  const inspectTool = byName.get('dxos_inspect_architecture');
  const inspected = await inspectTool.invoke(ctx, { portalSlug: 'hung-warranty', pageTitle: 'Phiếu Bảo hành' });
  assert.ok(Array.isArray(inspected.blocks) && inspected.blocks.length === 3);
  assert.equal(inspected.blocks[0].title, 'Bảng Yêu cầu');
  assert.equal(inspected.blocks[2].use, 'CreateFormModel');
  assert.equal(inspected.blocks[2].collection, 'latticeCustomWarranties');

  const recTool = byName.get('dxos_recommend_page_blueprint');
  const rec = await recTool.invoke(ctx, { portalSlug: 'hung-warranty', pageTitle: 'Phiếu Bảo hành' });
  assert.equal(rec.existingPageTitle, 'Phiếu Bảo hành');
  assert.equal(rec.existingBlocks.length, 3);
  assert.equal(rec.recommendedStandardBlocks.find((b) => b.type === 'table')?.alreadyOnPage, true);
  assert.equal(rec.recommendedStandardBlocks.find((b) => b.type === 'createForm')?.alreadyOnPage, true);
  assert.equal(rec.missingRecommendedBlocks.some((b) => b.type === 'table' || b.type === 'createForm'), false);
  const flatLayout = rec.recommendedGridLayout.flat(2);
  assert.equal(flatLayout.includes('hero'), false, 'Must not fabricate hero when live grid has none');
  assert.equal(flatLayout.includes('kpi'), false, 'Must not fabricate kpi when live grid has none');
});

// =============================================================================
// DEFECT #5: Table Title Update Persistence
// =============================================================================

test('RED Defect #5a: updateBlock on TableBlockModel calls flowSurfaces:updateSettings preserving description', async () => {
  const { db, ctx, byName, flowSurfaceCalls } = makeM2Harness({
    distinctFlowSurfaces: true,
    flowModels: [
      {
        uid: 'tbl-native-1',
        use: 'TableBlockModel',
        props: { title: 'Old Legacy Prop Title', displayTitle: true },
        decoratorProps: { title: 'Old Decorator Title', description: 'Keep me' },
        stepParams: {
          cardSettings: { titleDescription: { title: 'Bảng cũ', description: 'Mô tả gốc' } },
          resourceSettings: { init: { dataSourceKey: 'main', collectionName: 'latticeOrders' } },
        },
      },
    ],
  });

  const compose = byName.get('dxos_compose_page_blocks');
  const res = await compose.invoke(ctx, {
    action: 'updateBlock',
    portalSlug: 'services',
    blockUid: 'tbl-native-1',
    title: 'Bảng Đơn hàng Mới',
  });
  assert.equal(res.applied, true);
  assert.equal(res.updated, true);
  assert.equal(flowSurfaceCalls.length, 1);
  assert.equal(flowSurfaceCalls[0].actionName, 'updateSettings');
  assert.deepEqual(flowSurfaceCalls[0].values, {
    target: { uid: 'tbl-native-1' },
    stepParams: {
      cardSettings: {
        titleDescription: { title: 'Bảng Đơn hàng Mới', description: 'Mô tả gốc' },
      },
    },
  });
  const saved = db.store.flowModels.find((m) => m.uid === 'tbl-native-1');
  assert.equal(saved.stepParams.cardSettings.titleDescription.title, 'Bảng Đơn hàng Mới');
  assert.equal(saved.stepParams.cardSettings.titleDescription.description, 'Mô tả gốc');
  assert.equal(saved.props.title, undefined);
});

test('RED Defect #5b: updateBlock fallback without flowSurfaces:updateSettings persists cardSettings.titleDescription and strips legacy chrome', async () => {
  const { db, ctx, byName } = makeM2Harness({
    distinctFlowSurfaces: false,
    flowModels: [
      {
        uid: 'tbl-native-2',
        use: 'TableBlockModel',
        props: { title: 'Legacy Prop Title', displayTitle: true, pageSize: 20 },
        decoratorProps: { title: 'Legacy Dec Title', description: 'Legacy Dec Desc', bordered: true },
        stepParams: {
          cardSettings: { titleDescription: { title: 'Cũ', description: 'Mô tả cũ' } },
        },
      },
    ],
  });

  const compose = byName.get('dxos_compose_page_blocks');
  const res = await compose.invoke(ctx, {
    action: 'updateBlock',
    portalSlug: 'services',
    blockUid: 'tbl-native-2',
    title: 'Tiêu đề Mới Chuẩn v2',
  });
  assert.equal(res.updated, true);
  const saved = db.store.flowModels.find((m) => m.uid === 'tbl-native-2');
  assert.equal(saved.stepParams.cardSettings.titleDescription.title, 'Tiêu đề Mới Chuẩn v2');
  assert.equal(saved.stepParams.cardSettings.titleDescription.description, 'Mô tả cũ');
  assert.equal(saved.props.title, undefined);
  assert.equal(saved.props.displayTitle, undefined);
  assert.equal(saved.props.pageSize, 20);
  assert.equal(saved.decoratorProps.title, undefined);
  assert.equal(saved.decoratorProps.description, undefined);
  assert.equal(saved.decoratorProps.bordered, true);
});

// =============================================================================
// DEFECT #6: Creative Studio Config, Row Cap, Placement & "thử"
// =============================================================================

test('RED Defect #6a: synthesizeNaturalCreativeBlueprint & buildRecommendedBlueprintFromFields omit unrequested stage-pipeline/quick-actions, default limit=50, and preserve "thử"', () => {
  const fields = [
    { name: 'code', type: 'string', title: 'Mã' },
    { name: 'status', type: 'string', interface: 'select', title: 'Trạng thái', uiSchema: { enum: ['open', 'closed'] } },
    { name: 'temperatureC', type: 'float', title: 'Nhiệt độ' },
  ];

  const bp = synthesizeNaturalCreativeBlueprint({
    collectionName: 'latticeCustomWarranties',
    fieldList: fields,
    title: 'Phân bổ bảo hành thử',
    goal: 'Theo dõi phân bổ theo trạng thái và cảnh báo nhiệt độ vượt -15 độ',
  });
  assert.equal(bp.title, 'Phân bổ bảo hành thử');
  assert.equal(bp.queries[0].limit, 50);
  assert.equal(bp.widgets.some((w) => w.type === 'distribution-bars'), true, 'Must include distribution-bars even alongside alert');
  assert.equal(bp.widgets.some((w) => w.type === 'stage-pipeline'), false, 'Must NOT inject unrequested stage-pipeline');
  assert.equal(bp.widgets.some((w) => w.type === 'quick-actions'), false, 'Must NOT inject unrequested quick-actions');

  const rec = buildRecommendedBlueprintFromFields('latticeCustomWarranties', fields, 'ldx_employee', 'Theo dõi trạng thái');
  assert.equal(rec.recommendedCreativeBlock.blueprint.widgets.some((w) => w.type === 'stage-pipeline'), false);
  assert.equal(rec.recommendedCreativeBlock.blueprint.widgets.some((w) => w.type === 'quick-actions'), false);
});

test('RED Defect #6b: dxos_design_creative_block applies explicit args.title (incl. "thử") even with explicit blueprint and emits placementWarning when hint misses', async () => {
  const { ctx, byName } = makeM2Harness({
    uiLayouts: [{ uid: 'ldx-portal-services', title: 'Dịch vụ', routePath: '/p/services' }],
    desktopRoutes: [
      { id: 1, title: 'G', type: 'group', parentId: null },
      { id: 2, title: 'Tổng quan', type: 'flowPage', parentId: 1, schemaUid: 'pg-1' },
      { id: 3, title: 'Tabs', type: 'tabs', parentId: 2, schemaUid: 'tab-1' },
    ],
    desktopRoutesUiLayouts: [
      { desktopRouteId: 1, uiLayoutUid: 'ldx-portal-services' },
      { desktopRouteId: 2, uiLayoutUid: 'ldx-portal-services' },
      { desktopRouteId: 3, uiLayoutUid: 'ldx-portal-services' },
    ],
    flowModels: [
      { uid: 'grid-1', use: 'BlockGridModel', parentId: 'tab-1', subKey: 'grid', props: { rows: { r0: [['tbl-1']] }, rowOrder: ['r0'] }, stepParams: {} },
      { uid: 'tbl-1', use: 'TableBlockModel', parentId: 'grid-1', props: {}, stepParams: { cardSettings: { titleDescription: { title: 'Đơn hàng' } } } },
    ],
  });

  const creative = byName.get('dxos_design_creative_block');
  const res = await creative.invoke(ctx, {
    portalSlug: 'services',
    title: 'Phân bổ trạng thái thử',
    placeBesideTitle: 'Khối Không Tồn Tại',
    blueprint: {
      title: 'Generic Override Me',
      theme: 'clean-light',
      queries: [{ id: 'q1', collection: 'latticeOrders', limit: 20 }],
      widgets: [{ type: 'distribution-bars', title: 'Trạng thái', queryId: 'q1', field: 'status' }],
    },
  });
  assert.equal(res.applied, true);
  assert.equal(res.blueprint.title, 'Phân bổ trạng thái thử');
  assert.ok(typeof res.placementWarning === 'string' && res.placementWarning.length > 0);
});

test('RED Defect #6c: resolveBlockUidByHint ranks exact normalized title above earlier substring match and supports BI Chart / Kanban / WebGIS hints', async () => {
  const grid = {
    uid: 'grid-rank',
    props: { rows: { r0: [['chart-1'], ['tbl-1'], ['gis-1']] }, rowOrder: ['r0'] },
    subModels: {
      items: [
        { uid: 'chart-1', use: 'DxosBiChartBlockModel', props: { title: 'Biểu đồ Đơn hàng' }, stepParams: {} },
        { uid: 'tbl-1', use: 'TableBlockModel', props: {}, stepParams: { cardSettings: { titleDescription: { title: 'Đơn hàng' } } } },
        { uid: 'gis-1', use: 'DxosWebGisBlockModel', props: { title: 'Bản đồ Kho' }, stepParams: {} },
      ],
    },
  };
  const fakeRepo = { findModelById: async (uid) => grid.subModels.items.find((i) => i.uid === uid) || null };

  assert.equal(await resolveBlockUidByHint(fakeRepo, grid, 'Đơn hàng'), 'tbl-1');
  assert.equal(await resolveBlockUidByHint(fakeRepo, grid, 'webgis'), 'gis-1');
  assert.equal(await resolveBlockUidByHint(fakeRepo, grid, 'cuối'), 'gis-1');
});

// =============================================================================
// DEFECT #7 & R3 ACL / ORG-SCOPING
// =============================================================================

test('RED Defect #7a: all dryRun: true branches return applied: false and non-empty notAppliedWarning', async () => {
  const { ctx, byName } = makeM2Harness({
    uiLayouts: [{ uid: 'ldx-portal-services', title: 'Services', routePath: '/p/services' }],
    desktopRoutes: [
      { id: 1, title: 'G', type: 'group', parentId: null },
      { id: 2, title: 'Tổng quan', type: 'flowPage', parentId: 1, schemaUid: 'pg-1' },
      { id: 3, title: 'Tabs', type: 'tabs', parentId: 2, schemaUid: 'tab-1' },
    ],
    desktopRoutesUiLayouts: [
      { desktopRouteId: 1, uiLayoutUid: 'ldx-portal-services' },
      { desktopRouteId: 2, uiLayoutUid: 'ldx-portal-services' },
      { desktopRouteId: 3, uiLayoutUid: 'ldx-portal-services' },
    ],
    collections: [
      { name: 'latticeCustomWarranties', title: 'Warranties', fields: [{ name: 'warrantyNote', type: 'string' }] },
    ],
    flowModels: [
      { uid: 'grid-1', use: 'BlockGridModel', parentId: 'tab-1', subKey: 'grid', props: { rows: { r0: [['blk-1']] }, sizes: { r0: [24] }, rowOrder: ['r0'] }, stepParams: {} },
      { uid: 'blk-1', use: 'TableBlockModel', parentId: 'grid-1', props: {}, stepParams: { cardSettings: { titleDescription: { title: 'B1' } } } },
    ],
  });

  const compose = byName.get('dxos_compose_page_blocks');
  const portal = byName.get('dxos_manage_portal_and_acl');
  const schema = byName.get('dxos_extend_collection_schema');
  const rbac = byName.get('dxos_manage_rbac_permissions');
  const creative = byName.get('dxos_design_creative_block');
  const provision = byName.get('dxos_provision_role_workspace');

  const dryResponses = [
    await compose.invoke(ctx, { action: 'updateBlock', portalSlug: 'services', blockUid: 'blk-1', title: 'Preview', dryRun: true }),
    await compose.invoke(ctx, { action: 'setGridLayout', portalSlug: 'services', rowsLayout: [['blk-1']], dryRun: true }),
    await compose.invoke(ctx, { action: 'configureNativeBlock', portalSlug: 'services', blockUid: 'blk-1', surfaceAction: 'addField', dryRun: true }),
    await compose.invoke(ctx, { action: 'reorderBlocks', portalSlug: 'services', orderedBlockUids: ['blk-1'], dryRun: true }),
    await compose.invoke(ctx, { action: 'composePageBlueprint', portalSlug: 'services', title: 'Preview Page', dryRun: true }),
    await compose.invoke(ctx, { action: 'addBlock', portalSlug: 'services', blockUse: 'table', title: 'Preview Table', dryRun: true }),
    await portal.invoke(ctx, { operation: 'grant', slug: 'services', roleNames: ['ldx_employee'], dryRun: true }),
    await schema.invoke(ctx, { operation: 'updateFieldMeta', collectionName: 'latticeCustomWarranties', fieldName: 'warrantyNote', title: 'Note', dryRun: true }),
    await schema.invoke(ctx, { operation: 'createCollection', collectionName: 'latticeCustomDryOnly', fields: [{ name: 'code', type: 'string' }], dryRun: true }),
    await rbac.invoke(ctx, { operation: 'grantResource', roleName: 'ldx_employee', collectionName: 'latticeCustomWarranties', actions: ['view'], dryRun: true }),
    await creative.invoke(ctx, { portalSlug: 'services', title: 'Preview Creative', dryRun: true }),
    await provision.invoke(ctx, { roleName: 'ldx_preview_role', portalSlug: 'services', pageTitle: 'Preview WS', collectionName: 'latticeCustomWarranties', dryRun: true }),
  ];

  for (const res of dryResponses) {
    assert.equal(res.dryRun, true);
    assert.equal(res.applied, false, `Expected applied: false on dryRun response: ${JSON.stringify(res)}`);
    assert.ok(typeof res.notAppliedWarning === 'string' && res.notAppliedWarning.length > 0, `Expected notAppliedWarning on dryRun response: ${JSON.stringify(res)}`);
  }
});

test('RED Defect #7b: dxos-architect systemPrompt enforces route-vs-data, no unsolicited destroy, writableFields: [], and dryRun guardrails', () => {
  const architect = STARTER_AI_BLUEPRINTS.find((b) => b.username === 'dxos-architect');
  assert.ok(architect);
  assert.match(architect.systemPrompt, /dxos_manage_portal_and_acl/);
  assert.match(architect.systemPrompt, /destroy/);
  assert.match(architect.systemPrompt, /writableFields:\s*\[\]/);
  assert.match(architect.systemPrompt, /dryRun|applied:\s*false|notAppliedWarning/);
});

test('RED Defect #7c: dxos_manage_portal_and_acl requires explicit non-admin roleNames and enforces org-scoping across non-shared portals', async () => {
  const { db, ctx, byName } = makeM2Harness({
    latticeEmployees: [
      { id: 1, userId: 101, organizationId: 'org-a', active: true },
      { id: 2, userId: 202, organizationId: 'org-b', active: true },
    ],
    uiLayouts: [
      { uid: 'ldx-portal-org-a-priv', title: 'Org A Private', routePath: '/p/org-a-priv' },
    ],
    applicationPlugins: [
      {
        name: '@latticedx/plugin-lattice-foundation',
        packageName: '@latticedx/plugin-lattice-foundation',
        options: { portals: { 'ldx-portal-org-a-priv': { organizationId: 'org-a', roles: ['ldx_employee'] } } },
      },
    ],
  });

  const portalTool = byName.get('dxos_manage_portal_and_acl');
  const orgBAdminCtx = {
    ...ctx,
    state: { currentUser: { id: 202, username: 'admin-b' }, currentRoles: ['ldx_admin'], currentRole: 'ldx_admin' },
  };
  const orgAAdminCtx = {
    ...ctx,
    state: { currentUser: { id: 101, username: 'admin-a' }, currentRoles: ['ldx_admin'], currentRole: 'ldx_admin' },
  };

  // Must reject omitted/empty roleNames on grant instead of silently defaulting to ldx_employee + ldx_manager
  await assert.rejects(
    () => portalTool.invoke(orgAAdminCtx, { operation: 'grant', slug: 'org-a-priv' }),
    (err) => err.status === 400 && err.code === 'ROLE_NAMES_REQUIRED',
  );

  // Must reject admin/builder roles
  await assert.rejects(
    () => portalTool.invoke(orgAAdminCtx, { operation: 'grant', slug: 'org-a-priv', roleNames: ['ui_builder'] }),
    (err) => err.status === 403 && err.code === 'ROLE_FORBIDDEN',
  );

  // Cross-org org-b admin must be blocked from mutating org-a private portal
  await assert.rejects(
    () => portalTool.invoke(orgBAdminCtx, { operation: 'grant', slug: 'org-a-priv', roleNames: ['ldx_employee'] }),
    (err) => err.status === 403 && err.code === 'DXOS_ORG_MISMATCH',
  );

  // Org A admin creates new portal -> records organizationId in portal metadata
  const created = await portalTool.invoke(orgAAdminCtx, {
    operation: 'grant',
    slug: 'org-a-new',
    title: 'Org A New',
    roleNames: ['ldx_employee'],
  });
  assert.equal(created.applied, true);
  assert.equal(db.store.applicationPlugins[0].options.portals['ldx-portal-org-a-new'].organizationId, 'org-a');
});

test('RED R3 ACL: buildRbacActionsSpec + dxos_manage_rbac_permissions enforce writableFields: [] read-only and single-field warrantyNote writeToACL', async () => {
  const readOnlySpec = buildRbacActionsSpec({
    actions: ['view', 'create', 'update'],
    readableFields: ['id', 'code', 'warrantyNote', 'status'],
    writableFields: [],
    collectionName: 'latticeCustomWarranties',
  });
  assert.deepEqual(readOnlySpec.map((a) => a.name), ['view']);

  const allLockedSpec = buildRbacActionsSpec({
    actions: ['view', 'update'],
    readableFields: ['id', 'warrantyNote'],
    writableFields: ['warrantyNote'],
    lockedFields: ['warrantyNote'],
    collectionName: 'latticeCustomWarranties',
  });
  assert.deepEqual(allLockedSpec.map((a) => a.name), ['view']);

  const { ctx, byName, acl } = makeM2Harness({
    collections: [{ name: 'latticeCustomWarranties', title: 'Warranties', fields: [{ name: 'code', type: 'string' }, { name: 'warrantyNote', type: 'string' }] }],
  });
  // Intentionally do NOT pre-define ldx_employee / ldx_manager on acl to verify writeToACL sync defines missing roles!
  const rbacTool = byName.get('dxos_manage_rbac_permissions');

  await rbacTool.invoke(ctx, {
    operation: 'grantResource',
    roleName: 'ldx_employee',
    collectionName: 'latticeCustomWarranties',
    actions: ['view', 'create', 'update'],
    readableFields: ['id', 'code', 'warrantyNote', 'status'],
    writableFields: [],
  });
  assert.ok(acl.can({ role: 'ldx_employee', resource: 'latticeCustomWarranties', action: 'view' }));
  assert.equal(acl.can({ role: 'ldx_employee', resource: 'latticeCustomWarranties', action: 'update' }), null);

  await rbacTool.invoke(ctx, {
    operation: 'grantResource',
    roleName: 'ldx_manager',
    collectionName: 'latticeCustomWarranties',
    actions: ['view', 'update'],
    readableFields: ['id', 'code', 'warrantyNote', 'status'],
    writableFields: ['warrantyNote'],
  });
  const mgrUpdate = acl.can({ role: 'ldx_manager', resource: 'latticeCustomWarranties', action: 'update' });
  assert.ok(mgrUpdate);
  assert.deepEqual(mgrUpdate.params.whitelist, ['warrantyNote']);
});

test('RED R3 Route Isolation: propagatePortalRolesToRoutes rejects admin-layout-model and skips routes belonging to other layouts', async () => {
  const { db } = makeM2Harness({
    desktopRoutes: [
      { id: 101, type: 'flowPage', title: 'Portal A Page' },
      { id: 202, type: 'flowPage', title: 'Foreign Portal Page' },
    ],
    desktopRoutesUiLayouts: [
      { desktopRouteId: 101, uiLayoutUid: 'ldx-portal-alpha' },
      { desktopRouteId: 202, uiLayoutUid: 'ldx-portal-beta' },
    ],
  });

  await assert.rejects(
    () => propagatePortalRolesToRoutes(db, 'admin-layout-model', [101], ['ldx_employee'], val),
    (err) => err.status === 403,
  );

  const granted = await propagatePortalRolesToRoutes(db, 'ldx-portal-alpha', [101, 202], ['ldx_employee'], val);
  assert.deepEqual(granted, ['ldx_employee']);
  assert.equal(db.store.rolesDesktopRoutes.some((g) => g.desktopRouteId === 101 && g.roleName === 'ldx_employee'), true);
  assert.equal(db.store.rolesDesktopRoutes.some((g) => g.desktopRouteId === 202), false, 'Must skip route 202 linked only to ldx-portal-beta');
});

test('M2 Edge Cases: placeBesideOrInsertBlock preserves multi-column rows on bottom/after insert, stripDevBracketTags preserves "thử", and lockFields drops empty update', async () => {
  const { stripDevBracketTags } = require('../../plugin-dxos-blocks/src/client/blocks-helpers');
  assert.equal(stripDevBracketTags('Phân bổ thử [AI]'), 'Phân bổ thử');

  const { db, ctx, byName, acl } = makeM2Harness({
    uiLayouts: [{ uid: 'ldx-portal-services', title: 'Services', routePath: '/p/services' }],
    desktopRoutes: [
      { id: 1, title: 'G', type: 'group', parentId: null },
      { id: 2, title: 'Tổng quan', type: 'flowPage', parentId: 1, schemaUid: 'pg-1' },
      { id: 3, title: 'Tabs', type: 'tabs', parentId: 2, schemaUid: 'tab-1' },
    ],
    desktopRoutesUiLayouts: [
      { desktopRouteId: 1, uiLayoutUid: 'ldx-portal-services' },
      { desktopRouteId: 2, uiLayoutUid: 'ldx-portal-services' },
      { desktopRouteId: 3, uiLayoutUid: 'ldx-portal-services' },
    ],
    collections: [
      { name: 'latticeCustomWarranties', title: 'Warranties', fields: [{ name: 'warrantyNote', type: 'string' }] },
    ],
    flowModels: [
      {
        uid: 'grid-1',
        use: 'BlockGridModel',
        parentId: 'tab-1',
        subKey: 'grid',
        props: { rows: { r0: [['blk-a'], ['blk-b']] }, sizes: { r0: [12, 12] }, rowOrder: ['r0'] },
        stepParams: {},
      },
      { uid: 'blk-a', use: 'TableBlockModel', parentId: 'grid-1', props: {}, stepParams: { cardSettings: { titleDescription: { title: 'Bảng A' } } } },
      { uid: 'blk-b', use: 'CreateFormModel', parentId: 'grid-1', props: {}, stepParams: { cardSettings: { titleDescription: { title: 'Form B' } } } },
    ],
  });

  const creative = byName.get('dxos_design_creative_block');
  const inserted = await creative.invoke(ctx, {
    portalSlug: 'services',
    title: 'Biểu đồ thử',
    position: 'bottom',
    blueprint: {
      title: 'Ignored',
      theme: 'clean-light',
      queries: [{ id: 'q1', collection: 'latticeCustomWarranties', limit: 20 }],
      widgets: [{ type: 'distribution-bars', title: 'Trạng thái', queryId: 'q1', field: 'status' }],
    },
  });
  assert.equal(inserted.applied, true);
  const grid = db.store.flowModels.find((m) => m.uid === 'grid-1');
  assert.equal(grid.props.rowOrder.length, 2);
  assert.deepEqual(grid.props.rows[grid.props.rowOrder[0]], [['blk-a'], ['blk-b']], 'Existing 2-column row must remain intact');
  assert.deepEqual(grid.props.sizes[grid.props.rowOrder[0]], [12, 12]);
  assert.deepEqual(grid.props.rows[grid.props.rowOrder[1]], [[inserted.blockUid]], 'New block inserted at bottom');

  const rbac = byName.get('dxos_manage_rbac_permissions');
  await rbac.invoke(ctx, {
    operation: 'grantResource',
    roleName: 'ldx_manager',
    collectionName: 'latticeCustomWarranties',
    actions: ['view', 'update'],
    readableFields: ['id', 'warrantyNote'],
    writableFields: ['warrantyNote'],
  });
  const locked = await rbac.invoke(ctx, {
    operation: 'lockFields',
    roleName: 'ldx_manager',
    collectionName: 'latticeCustomWarranties',
    lockedFields: ['warrantyNote'],
  });
  assert.deepEqual(locked.remainingActions, ['view']);
  assert.equal(acl.can({ role: 'ldx_manager', resource: 'latticeCustomWarranties', action: 'update' }), null);
});

// =============================================================================
// ITERATION 2 REGRESSION TESTS (CHALLENGER REPRODUCED EDGE-CASE DEFECTS)
// =============================================================================

test('RED D7.5b: dxos_manage_rbac_permissions syncs updated ACL when resourcesRepo.update returns [1] (affected count)', async () => {
  const { db, ctx, byName, acl } = makeM2Harness({
    collections: [{ name: 'latticeCustomWarranties', title: 'Warranties', fields: [{ name: 'code', type: 'string' }, { name: 'warrantyNote', type: 'string' }] }],
  });
  // Override dataSourcesRolesResources.update to mimic Sequelize returning [1] affected count
  const origGetRepo = db.getRepository.bind(db);
  const resArr = db.store.dataSourcesRolesResources;
  const makeWriteable = (row) => {
    const frozenActions = (row.actions || []).map((a) => ({ ...a, ...(a.fields ? { fields: [...a.fields] } : {}) }));
    return {
      id: row.id,
      roleName: row.roleName,
      name: row.name,
      actions: frozenActions,
      get: (k) => (k === 'actions' ? frozenActions : row[k]),
      writeToACL: async ({ acl: targetAcl }) => {
        const role = targetAcl.getRole(row.roleName);
        if (!role) return;
        role.revokeResource(row.name);
        for (const act of frozenActions) {
          role.grantAction(`${row.name}:${act.name}`, {
            ...(act.fields ? { fields: act.fields } : {}),
            ...(act.scope ? { scope: act.scope } : {}),
          });
        }
      },
    };
  };
  db.getRepository = (name) => {
    if (name !== 'dataSourcesRolesResources') return origGetRepo(name);
    const base = origGetRepo(name);
    return {
      ...base,
      findOne: async ({ filter = {} } = {}) => {
        const hit = resArr.find((r) => Object.entries(filter).every(([k, v]) => r[k] === v));
        return hit ? makeWriteable(hit) : null;
      },
      create: async ({ values }) => {
        const row = { id: resArr.length + 1, ...values };
        resArr.push(row);
        return makeWriteable(row);
      },
      update: async ({ filter = {}, values }) => {
        let count = 0;
        for (const r of resArr) {
          if (Object.entries(filter).every(([k, v]) => r[k] === v)) {
            Object.assign(r, values);
            count += 1;
          }
        }
        return [count];
      },
    };
  };

  const rbac = byName.get('dxos_manage_rbac_permissions');
  // 1. Grant view + update(['warrantyNote'])
  await rbac.invoke(ctx, {
    operation: 'grantResource',
    roleName: 'ldx_employee',
    collectionName: 'latticeCustomWarranties',
    actions: ['view', 'update'],
    readableFields: ['id', 'code', 'warrantyNote'],
    writableFields: ['warrantyNote'],
  });
  assert.deepEqual(acl.can({ role: 'ldx_employee', resource: 'latticeCustomWarranties', action: 'update' })?.params?.whitelist, ['warrantyNote']);

  // 2. Downgrade via grantResource with writableFields: [] while update() returns [1]
  await rbac.invoke(ctx, {
    operation: 'grantResource',
    roleName: 'ldx_employee',
    collectionName: 'latticeCustomWarranties',
    actions: ['view', 'update'],
    readableFields: ['id', 'code', 'warrantyNote'],
    writableFields: [],
  });
  assert.equal(acl.can({ role: 'ldx_employee', resource: 'latticeCustomWarranties', action: 'update' }), null, 'Downgraded update must NOT stay in ACL when update() returns [1]');

  // 3. Grant update(['code', 'warrantyNote']) then lockFields(['code', 'warrantyNote']) when update() returns [1] and findOne returns plain object
  await rbac.invoke(ctx, {
    operation: 'grantResource',
    roleName: 'ldx_manager',
    collectionName: 'latticeCustomWarranties',
    actions: ['view', 'update'],
    readableFields: ['id', 'code', 'warrantyNote'],
    writableFields: ['code', 'warrantyNote'],
  });
  // Even if findOne after update returns plain data without writeToACL, ACLRole fallback must apply new actionsSpec
  const origRepo2 = db.getRepository('dataSourcesRolesResources');
  let plainAfterUpdate = false;
  db.getRepository = (name) => {
    if (name !== 'dataSourcesRolesResources') return origGetRepo(name);
    return {
      ...origRepo2,
      findOne: async (opts) => {
        const res = await origRepo2.findOne(opts);
        if (plainAfterUpdate && res) return { id: res.id, roleName: res.roleName, name: res.name, actions: res.actions };
        return res;
      },
      update: async (opts) => {
        plainAfterUpdate = true;
        return origRepo2.update(opts);
      },
    };
  };
  await rbac.invoke(ctx, {
    operation: 'lockFields',
    roleName: 'ldx_manager',
    collectionName: 'latticeCustomWarranties',
    lockedFields: ['code', 'warrantyNote'],
  });
  assert.equal(acl.can({ role: 'ldx_manager', resource: 'latticeCustomWarranties', action: 'update' }), null, 'lockFields must revoke update in ACL via ACLRole fallback even when update() returns [1]');
});

test('RED D7.5c: lockFields on unrestricted update (no fields array) restricts to non-locked collection fields or drops update', async () => {
  const { ctx, byName, acl, store } = makeM2Harness({
    collections: [{
      name: 'latticeCustomPayroll',
      title: 'Payroll',
      fields: [{ name: 'id', type: 'integer' }, { name: 'employeeName', type: 'string' }, { name: 'salary', type: 'float' }, { name: 'note', type: 'string' }],
    }],
    dataSourcesRolesResources: [
      {
        id: 50,
        roleName: 'ldx_manager',
        dataSourceKey: 'main',
        name: 'latticeCustomPayroll',
        usingActionsConfig: true,
        actions: [{ name: 'view' }, { name: 'update' }],
      },
    ],
  });

  const rbac = byName.get('dxos_manage_rbac_permissions');
  await rbac.invoke(ctx, {
    operation: 'lockFields',
    roleName: 'ldx_manager',
    collectionName: 'latticeCustomPayroll',
    lockedFields: ['salary'],
  });
  const mgrUpdate = acl.can({ role: 'ldx_manager', resource: 'latticeCustomPayroll', action: 'update' });
  assert.ok(mgrUpdate, 'Remaining writable fields exist so update may stay');
  assert.ok(Array.isArray(mgrUpdate.params.whitelist), 'update must NEVER stay unrestricted (whitelist === undefined) after lockFields');
  assert.equal(mgrUpdate.params.whitelist.includes('salary'), false);
  assert.equal(mgrUpdate.params.whitelist.includes('id'), false);
  assert.deepEqual([...mgrUpdate.params.whitelist].sort(), ['employeeName', 'note']);

  // If collection fields cannot be resolved at all, locking must omit unrestricted update rather than leaving it open
  store.collections.length = 0;
  store.dataSourcesRolesResources[0].actions = [{ name: 'view' }, { name: 'update' }];
  await rbac.invoke(ctx, {
    operation: 'lockFields',
    roleName: 'ldx_manager',
    collectionName: 'latticeCustomPayroll',
    lockedFields: ['salary'],
  });
  assert.equal(acl.can({ role: 'ldx_manager', resource: 'latticeCustomPayroll', action: 'update' }), null, 'Must drop unrestricted update when collection fields cannot be resolved');
});

test('RED D5.3 & D5.4 & D5.5: updateBlock preserves legacy title on description-only edit, readFlowModelMeta prioritizes cardSettings for native blocks, and upsertModel handles Sequelize .get() models', async () => {
  // D5.3: Legacy props.title preserved when updating ONLY description
  const h1 = makeM2Harness({
    distinctFlowSurfaces: false,
    flowModels: [
      {
        uid: 'tbl-legacy-only',
        use: 'TableBlockModel',
        props: { title: 'Bảng Cũ Legacy' },
        stepParams: {},
      },
    ],
  });
  const compose1 = h1.byName.get('dxos_compose_page_blocks');
  const res1 = await compose1.invoke(h1.ctx, {
    action: 'updateBlock',
    portalSlug: 'services',
    blockUid: 'tbl-legacy-only',
    description: 'Mô tả mới bổ sung',
  });
  assert.equal(res1.title, 'Bảng Cũ Legacy');
  assert.equal(res1.description, 'Mô tả mới bổ sung');
  const saved1 = h1.db.store.flowModels.find((m) => m.uid === 'tbl-legacy-only');
  assert.equal(saved1.stepParams.cardSettings.titleDescription.title, 'Bảng Cũ Legacy');
  assert.equal(saved1.stepParams.cardSettings.titleDescription.description, 'Mô tả mới bổ sung');

  // D5.4: readFlowModelMeta prioritizes cardSettings.titleDescription.title over stale props.title on native v2 blocks, while keeping props.title priority for Dxos* blocks
  const nativeWithStaleProp = {
    uid: 'tbl-stale-prop',
    use: 'TableBlockModel',
    props: { title: 'Legacy Prop Title' },
    stepParams: { cardSettings: { titleDescription: { title: 'Updated Card Title' } } },
  };
  assert.equal(readFlowModelMeta(nativeWithStaleProp, 'tbl-stale-prop').title, 'Updated Card Title');
  const dxosBlock = {
    uid: 'dxos-kpi-1',
    use: 'DxosKpiMetricBlockModel',
    props: { title: 'DXOS Primary Title' },
    stepParams: { cardSettings: { titleDescription: { title: 'Secondary Card Title' } } },
  };
  assert.equal(readFlowModelMeta(dxosBlock, 'dxos-kpi-1').title, 'DXOS Primary Title');

  // D5.5: updateBlock fallback (!updateSingleNode -> upsertModel) with Sequelize .get() instance
  const seqStore = [
    {
      uid: 'tbl-seq-upsert',
      use: 'TableBlockModel',
      parentId: 'grid-1',
      subKey: 'items',
      subType: 'array',
      props: { pageSize: 15 },
      stepParams: { cardSettings: { titleDescription: { title: 'Tiêu đề Ban đầu' } } },
    },
  ];
  const makeSeqInstance = (raw) => ({
    // No direct enumerable uid/use/parentId to expose { ...model } bug
    get: (k) => raw[k],
    toJSON: () => ({ ...raw }),
  });
  const h2 = makeM2Harness({ distinctFlowSurfaces: false });
  const origRepo = h2.db.getRepository('flowModels');
  h2.db.getRepository = (name) => {
    if (name !== 'flowModels') return h2.db.store[name] ? { find: async () => h2.db.store[name], findOne: async () => null, create: async ({ values }) => values } : null;
    return {
      findModelById: async (uid) => {
        const hit = seqStore.find((m) => m.uid === uid);
        return hit ? makeSeqInstance(hit) : null;
      },
      findOne: async () => null,
      upsertModel: async (payload) => {
        const idx = seqStore.findIndex((m) => m.uid === payload.uid);
        if (idx >= 0) seqStore[idx] = { ...seqStore[idx], ...payload };
        return payload.uid;
      },
      // Intentionally omit updateSingleNode!
      findModelByParentId: origRepo.findModelByParentId,
    };
  };
  const compose2 = h2.byName.get('dxos_compose_page_blocks');
  await compose2.invoke(h2.ctx, {
    action: 'updateBlock',
    portalSlug: 'services',
    blockUid: 'tbl-seq-upsert',
    title: 'Tiêu đề Sau Upsert',
  });
  assert.equal(seqStore[0].stepParams.cardSettings.titleDescription.title, 'Tiêu đề Sau Upsert');
  assert.equal(seqStore[0].parentId, 'grid-1');
  assert.equal(seqStore[0].use, 'TableBlockModel');
});

test('RED D7.2b & D7.2c: dxos_manage_portal_and_acl syncs revoke metadata and creates missing applicationPlugins row for org ownership', async () => {
  // D7.2b: revoke removes role from applicationPlugins.options.portals[layoutUid].roles
  const h1 = makeM2Harness({
    latticeEmployees: [{ id: 1, userId: 101, organizationId: 'org-a', active: true }],
    uiLayouts: [{ uid: 'ldx-portal-org-a-priv', title: 'Org A', routePath: '/p/org-a-priv' }],
    desktopRoutes: [{ id: 10, type: 'group', title: 'G' }],
    desktopRoutesUiLayouts: [{ desktopRouteId: 10, uiLayoutUid: 'ldx-portal-org-a-priv' }],
    rolesDesktopRoutes: [{ desktopRouteId: 10, roleName: 'ldx_employee' }, { desktopRouteId: 10, roleName: 'ldx_manager' }],
    applicationPlugins: [
      {
        name: '@latticedx/plugin-lattice-foundation',
        packageName: '@latticedx/plugin-lattice-foundation',
        options: { portals: { 'ldx-portal-org-a-priv': { organizationId: 'org-a', roles: ['ldx_employee', 'ldx_manager'] } } },
      },
    ],
  });
  const portalTool1 = h1.byName.get('dxos_manage_portal_and_acl');
  const orgAAdmin1 = { ...h1.ctx, state: { currentUser: { id: 101, username: 'admin-a' }, currentRoles: ['ldx_admin'], currentRole: 'ldx_admin' } };
  await portalTool1.invoke(orgAAdmin1, { operation: 'revoke', slug: 'org-a-priv', roleNames: ['ldx_employee'] });
  assert.deepEqual(h1.db.store.applicationPlugins[0].options.portals['ldx-portal-org-a-priv'].roles, ['ldx_manager']);

  // D7.2c: no latticePortals resource AND no pre-existing applicationPlugins row -> records organizationId so org-b cannot hijack
  const h2 = makeM2Harness({
    latticeEmployees: [
      { id: 1, userId: 101, organizationId: 'org-a', active: true },
      { id: 2, userId: 202, organizationId: 'org-b', active: true },
    ],
    applicationPlugins: [],
  });
  h2.ctx.app.resourceManager.isDefined = () => false;
  h2.ctx.app.resourceManager.getResource = () => null;
  const portalTool2 = h2.byName.get('dxos_manage_portal_and_acl');
  const orgAAdmin2 = { ...h2.ctx, state: { currentUser: { id: 101, username: 'admin-a' }, currentRoles: ['ldx_admin'], currentRole: 'ldx_admin' } };
  const orgBAdmin2 = { ...h2.ctx, state: { currentUser: { id: 202, username: 'admin-b' }, currentRoles: ['ldx_admin'], currentRole: 'ldx_admin' } };
  await portalTool2.invoke(orgAAdmin2, { operation: 'grant', slug: 'org-a-noplugin', title: 'Org A No Plugin', roleNames: ['ldx_employee'] });
  await assert.rejects(
    () => portalTool2.invoke(orgBAdmin2, { operation: 'grant', slug: 'org-a-noplugin', roleNames: ['ldx_employee'] }),
    (err) => err.status === 403 && err.code === 'DXOS_ORG_MISMATCH',
  );
});

test('RED D4.1 & D4.2 & D4.3: extractGridBlockUids handles Sequelize .get() grids, and unmatched pageTitle fails closed on recommend & mutations', async () => {
  // D4.1: Sequelize .get() grid
  const seqGrid = {
    get: (k) => ({
      uid: 'grid-seq',
      props: { rows: { r0: [['blk-1'], ['blk-2']] }, rowOrder: ['r0'] },
      stepParams: {},
      subModels: { items: [{ get: (sk) => ({ uid: 'blk-3' }[sk]) }] },
    }[k]),
  };
  assert.deepEqual(extractGridBlockUids(seqGrid).ordered, ['blk-1', 'blk-2', 'blk-3']);

  const { ctx, byName, db } = makeM2Harness({
    uiLayouts: [{ uid: 'ldx-portal-warranty', title: 'Bảo hành', routePath: '/p/warranty' }],
    desktopRoutes: [
      { id: 1, title: 'G', type: 'group', parentId: null },
      { id: 2, title: 'Tổng quan', type: 'flowPage', parentId: 1, schemaUid: 'pg-ov' },
      { id: 3, title: 'Tabs', type: 'tabs', parentId: 2, schemaUid: 'tab-ov' },
    ],
    desktopRoutesUiLayouts: [
      { desktopRouteId: 1, uiLayoutUid: 'ldx-portal-warranty' },
      { desktopRouteId: 2, uiLayoutUid: 'ldx-portal-warranty' },
      { desktopRouteId: 3, uiLayoutUid: 'ldx-portal-warranty' },
    ],
    flowModels: [
      { uid: 'grid-ov', use: 'BlockGridModel', parentId: 'tab-ov', subKey: 'grid', props: { rows: { r0: [['tbl-ov']] }, rowOrder: ['r0'] }, stepParams: {} },
      { uid: 'tbl-ov', use: 'TableBlockModel', parentId: 'grid-ov', props: {}, stepParams: { cardSettings: { titleDescription: { title: 'Bảng Tổng quan' } } } },
    ],
  });

  // D4.2: dxos_recommend_page_blueprint with unmatched pageTitle must NOT return Overview title/blocks
  const recTool = byName.get('dxos_recommend_page_blueprint');
  const rec = await recTool.invoke(ctx, { portalSlug: 'warranty', pageTitle: 'Trang Ma 404' });
  assert.equal(rec.pageNotFound, true);
  assert.equal(rec.matchedRequestedTitle, false);
  assert.equal(rec.existingPageTitle, null);
  assert.deepEqual(rec.existingBlocks, []);
  assert.deepEqual(rec.existingGridLayout, []);
  assert.equal(rec.availablePages.length, 1);

  // D4.3: Mutations with unmatched pageTitle must fail closed 404 PAGE_NOT_FOUND instead of mutating Overview
  const creative = byName.get('dxos_design_creative_block');
  const compose = byName.get('dxos_compose_page_blocks');
  await assert.rejects(
    () => creative.invoke(ctx, { portalSlug: 'warranty', pageTitle: 'Trang Ma 404', title: 'Should Fail' }),
    (err) => err.status === 404 && err.code === 'PAGE_NOT_FOUND',
  );
  for (const args of [
    { action: 'addBlock', portalSlug: 'warranty', pageTitle: 'Trang Ma 404', blockUse: 'table', title: 'Should Fail' },
    { action: 'setGridLayout', portalSlug: 'warranty', pageTitle: 'Trang Ma 404', rowsLayout: [['tbl-ov']] },
    { action: 'reorderBlocks', portalSlug: 'warranty', pageTitle: 'Trang Ma 404', orderedBlockUids: ['tbl-ov'] },
    { action: 'removeBlock', portalSlug: 'warranty', pageTitle: 'Trang Ma 404', blockUid: 'tbl-ov' },
  ]) {
    await assert.rejects(
      () => compose.invoke(ctx, args),
      (err) => err.status === 404 && err.code === 'PAGE_NOT_FOUND',
    );
  }
  assert.equal(db.store.flowModels.length, 2, 'Overview flowModels must remain untouched');
});

test('RED D6.2, D6.3, D6.3b, D6.3c & D8 parity: hyphenated code negMatch, prototype hint guard, 2-char title guard, stacked columns preserved, and dxos_provision_role_workspace ACL sync', async () => {
  // D6.2: "Theo dõi mã A-1" must NOT trigger wantsAlert / rule-callout
  const bpCode = synthesizeNaturalCreativeBlueprint({
    collectionName: 'latticeOrders',
    fieldList: [{ name: 'code', type: 'string' }, { name: 'status', type: 'string', interface: 'select', uiSchema: { enum: ['open'] } }],
    title: 'Theo dõi đơn',
    goal: 'Theo dõi mã A-1',
  });
  assert.equal(bpCode.widgets.some((w) => w.type === 'rule-callout'), false, 'Hyphenated code A-1 must NOT trigger rule-callout');

  // D6.3: null grid and prototype-pollution hints must return null
  assert.equal(await resolveBlockUidByHint({}, null, '__proto__'), null);
  assert.equal(await resolveBlockUidByHint({}, { props: { rows: { r0: [['blk-1']] }, rowOrder: ['r0'] } }, 'constructor'), null);
  assert.equal(await resolveBlockUidByHint({}, { props: { rows: {}, rowOrder: [] } }, 'toString'), null);

  // D6.3b: 2-char title "An" must NOT falsely match "Phiếu bảo hành"
  const grid2Char = {
    uid: 'grid-2c',
    props: { rows: { r0: [['blk-an']] }, rowOrder: ['r0'] },
    subModels: { items: [{ uid: 'blk-an', use: 'TableBlockModel', props: {}, stepParams: { cardSettings: { titleDescription: { title: 'An' } } } }] },
  };
  const fakeRepo2c = { findModelById: async (uid) => grid2Char.subModels.items.find((i) => i.uid === uid) || null };
  assert.equal(await resolveBlockUidByHint(fakeRepo2c, grid2Char, 'Phiếu bảo hành'), null);

  // D6.3c: Stacked blocks within a column [['blk-a', 'blk-b'], ['blk-c']] with [12, 12] spans must stay stacked
  const { db, ctx, byName, acl } = makeM2Harness({
    uiLayouts: [{ uid: 'ldx-portal-services', title: 'Services', routePath: '/p/services' }],
    desktopRoutes: [
      { id: 1, title: 'G', type: 'group', parentId: null },
      { id: 2, title: 'Tổng quan', type: 'flowPage', parentId: 1, schemaUid: 'pg-1' },
      { id: 3, title: 'Tabs', type: 'tabs', parentId: 2, schemaUid: 'tab-1' },
    ],
    desktopRoutesUiLayouts: [
      { desktopRouteId: 1, uiLayoutUid: 'ldx-portal-services' },
      { desktopRouteId: 2, uiLayoutUid: 'ldx-portal-services' },
      { desktopRouteId: 3, uiLayoutUid: 'ldx-portal-services' },
    ],
    collections: [
      { name: 'latticeCustomWarranties', title: 'Warranties', fields: [{ name: 'code', type: 'string' }, { name: 'status', type: 'string' }] },
    ],
    flowModels: [
      {
        uid: 'grid-stack',
        use: 'BlockGridModel',
        parentId: 'tab-1',
        subKey: 'grid',
        props: { rows: { r0: [['blk-a', 'blk-b'], ['blk-c']] }, sizes: { r0: [12, 12] }, rowOrder: ['r0'] },
        stepParams: {},
      },
      { uid: 'blk-a', use: 'TableBlockModel', parentId: 'grid-stack', props: {}, stepParams: { cardSettings: { titleDescription: { title: 'Bảng A' } } } },
      { uid: 'blk-b', use: 'DetailsBlockModel', parentId: 'grid-stack', props: {}, stepParams: { cardSettings: { titleDescription: { title: 'Chi tiết B' } } } },
      { uid: 'blk-c', use: 'CreateFormModel', parentId: 'grid-stack', props: {}, stepParams: { cardSettings: { titleDescription: { title: 'Form C' } } } },
    ],
  });
  const creative = byName.get('dxos_design_creative_block');
  await creative.invoke(ctx, {
    portalSlug: 'services',
    title: 'Khối mới dưới cùng',
    position: 'bottom',
    blueprint: {
      title: 'Khối mới dưới cùng',
      queries: [{ id: 'q1', collection: 'latticeCustomWarranties', limit: 20 }],
      widgets: [{ type: 'gauge', title: 'Đếm', queryId: 'q1', metric: 'count' }],
    },
  });
  const savedGrid = db.store.flowModels.find((m) => m.uid === 'grid-stack');
  assert.deepEqual(savedGrid.props.rows[savedGrid.props.rowOrder[0]], [['blk-a', 'blk-b'], ['blk-c']], 'Stacked column must remain stacked');
  assert.deepEqual(savedGrid.props.sizes[savedGrid.props.rowOrder[0]], [12, 12], 'Column spans [12, 12] must be preserved');

  // Item 8: dxos_provision_role_workspace defines missing role on dsAcl and syncs ACL
  const provision = byName.get('dxos_provision_role_workspace');
  await provision.invoke(ctx, {
    roleName: 'ldx_qa_inspector',
    roleTitle: 'Kiểm định QA',
    portalSlug: 'services',
    pageTitle: 'Không gian QA',
    collectionName: 'latticeCustomWarranties',
    lockedFields: ['status'],
  });
  const viewPerm = acl.can({ role: 'ldx_qa_inspector', resource: 'latticeCustomWarranties', action: 'view' });
  const createPerm = acl.can({ role: 'ldx_qa_inspector', resource: 'latticeCustomWarranties', action: 'create' });
  assert.ok(viewPerm, 'dxos_provision_role_workspace must define missing role on ACL and sync view');
  assert.ok(createPerm, 'dxos_provision_role_workspace must sync create permission');
  assert.equal(createPerm.params.whitelist.includes('status'), false);
});

