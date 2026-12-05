/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 *
 * Regression tests for R3 Builder, Surface, Workflow & Custom AI Employee upgrades.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..');

function makeRichSurfaceDbHarness({ dialect = 'mock', pgColsByTable = {} } = {}) {
  const store = {
    collections: [],
    fields: [],
    uiLayouts: [],
    desktopRoutes: [],
    desktopRoutesUiLayouts: [],
    flowModels: [],
    latticeUiSnapshots: [],
    roles: [
      { id: 1, name: 'ldx_manager', title: 'Quản lý' },
      { id: 2, name: 'ldx_warehouse', title: 'Kho' },
      { id: 3, name: 'ldx_employee', title: 'Nhân viên' },
    ],
    dataSourcesRoles: [],
    dataSourcesRolesResources: [],
    rolesDesktopRoutes: [],
    latticeBuiltApps: [],
    latticeAutomationRules: [],
    latticeAutomationRuns: [],
    latticeDecisionTables: [],
    latticeConnectors: [],
    workflows: [],
    flow_nodes: [],
    latticeAiProfiles: [],
    latticeAiAuditLogs: [],
    latticeCustomProbe: [],
    applicationPlugins: [
      { id: 1, packageName: '@latticedx/plugin-lattice-foundation', name: '@latticedx/plugin-lattice-foundation', options: { portals: {} } },
    ],
  };
  let seq = 100;
  const flowSurfaceCalls = [];
  const loadCalls = [];
  const syncCalls = [];
  const memCols = new Map();

  const matches = (row, filter = {}) => {
    if (!filter || typeof filter !== 'object') return true;
    for (const [k, v] of Object.entries(filter)) {
      if (k === '$or' && Array.isArray(v)) {
        if (!v.some((sub) => matches(row, sub))) return false;
        continue;
      }
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (Array.isArray(v.$in) && !v.$in.includes(row?.[k])) return false;
        continue;
      }
      if (row?.[k] !== v) return false;
    }
    return true;
  };

  const makeRepo = (name) => {
    const arr = store[name];
    return {
      async find(opts = {}) {
        const list = (arr || []).filter((r) => matches(r, opts.filter));
        const sliced = opts.limit ? list.slice(0, opts.limit) : list;
        return sliced.map((r) => wrapRow(name, r));
      },
      async findOne(opts = {}) {
        if (opts.filterByTk !== undefined) {
          if (name === 'flow_nodes' && typeof opts.filterByTk !== 'number') {
            throw new Error(`invalid input syntax for type bigint: "${opts.filterByTk}"`);
          }
          const hit = (arr || []).find((r) => r.id === opts.filterByTk || r.uid === opts.filterByTk);
          return hit ? wrapRow(name, hit) : null;
        }
        const hit = (arr || []).find((r) => matches(r, opts.filter));
        return hit ? wrapRow(name, hit) : null;
      },
      async findModelById(uid) {
        if (name !== 'flowModels') return null;
        const m = store.flowModels.find((x) => x.uid === uid);
        if (!m) return null;
        if (m.use === 'BlockGridModel') {
          const items = store.flowModels.filter((c) => c.parentId === m.uid);
          return { ...m, subModels: { items } };
        }
        return { ...m };
      },
      async findModelByParentId(parentId, opts = {}) {
        if (name !== 'flowModels') return null;
        const m = store.flowModels.find((x) => x.parentId === parentId && (!opts.subKey || x.subKey === opts.subKey));
        if (!m) return null;
        if (m.use === 'BlockGridModel') {
          const items = store.flowModels.filter((c) => c.parentId === m.uid);
          return { ...m, subModels: { items } };
        }
        return { ...m };
      },
      async create({ values }) {
        const row = { id: ++seq, ...values };
        if (name === 'collections' && !row.fields) row.fields = [];
        if (name === 'fields') {
          row.collectionName = row.collectionName || values.collectionName;
        }
        arr.push(row);
        if (name === 'collections' && Array.isArray(values.fields)) {
          for (const f of values.fields) {
            store.fields.push({ id: ++seq, collectionName: row.name, ...f });
          }
        }
        return wrapRow(name, row);
      },
      async update({ filter, filterByTk, values }) {
        const targets = filterByTk !== undefined
          ? (arr || []).filter((r) => r.id === filterByTk || r.uid === filterByTk)
          : (arr || []).filter((r) => matches(r, filter));
        targets.forEach((t) => Object.assign(t, values));
        return targets.map((t) => wrapRow(name, t));
      },
      async destroy({ filter }) {
        const keep = [];
        let removed = 0;
        for (const r of (arr || [])) {
          if (matches(r, filter)) removed += 1;
          else keep.push(r);
        }
        arr.length = 0;
        arr.push(...keep);
        return removed;
      },
      async count(opts = {}) {
        return (arr || []).filter((r) => matches(r, opts.filter)).length;
      },
      async upsertModel(doc) {
        const idx = store.flowModels.findIndex((m) => m.uid === doc.uid);
        const rec = { ...doc };
        if (idx >= 0) store.flowModels[idx] = { ...store.flowModels[idx], ...rec };
        else store.flowModels.push(rec);
        return rec;
      },
      async updateSingleNode(doc) {
        const idx = store.flowModels.findIndex((m) => m.uid === doc.uid);
        if (idx >= 0) {
          store.flowModels[idx] = { ...store.flowModels[idx], ...doc };
          return store.flowModels[idx];
        }
        return null;
      },
      async remove(uid) {
        store.flowModels = store.flowModels.filter((m) => m.uid !== uid);
      },
    };
  };

  function wrapRow(repoName, row) {
    if (!row) return null;
    const obj = {
      ...row,
      get(k) {
        if (repoName === 'collections' && k === 'fields') return row.fields;
        return row[k];
      },
      set(k, v) { row[k] = v; },
      toJSON() { return { ...row }; },
      async update(patch) {
        Object.assign(row, patch);
        Object.assign(obj, patch);
        return obj;
      },
      async destroy() {
        const arr = store[repoName];
        const idx = arr.indexOf(row);
        if (idx >= 0) arr.splice(idx, 1);
      },
    };
    if (repoName === 'collections') {
      obj.fields = store.fields.filter((f) => f.collectionName === row.name);
      row.fields = obj.fields;
      obj.load = async (opts = {}) => {
        loadCalls.push({ collectionName: row.name, fieldsCount: (row.fields || []).length, opts });
        // Simulate NocoBase CollectionModel.loadFields caching behavior:
        // uses row.fields if non-empty, only queries store.fields if empty!
        const loadedFields = (row.fields && row.fields.length)
          ? row.fields
          : store.fields.filter((f) => f.collectionName === row.name);
        const fMap = new Map(loadedFields.map((f) => [f.name, { ...f, options: { ...(f.options || {}) } }]));
        memCols.set(row.name, {
          name: row.name,
          fields: fMap,
          hasField: (fn) => fMap.has(fn),
          getField: (fn) => fMap.get(fn),
          setField: (fn, fOpts) => fMap.set(fn, { name: fn, ...fOpts, options: { ...(fOpts.options || {}) } }),
          sync: async () => {
            syncCalls.push({ collectionName: row.name, syncedFields: [...fMap.keys()] });
            if (!pgColsByTable[row.name]) pgColsByTable[row.name] = ['id', 'createdAt', 'updatedAt'];
            for (const [fn, fObj] of fMap.entries()) {
              if (!['belongsToMany', 'hasMany', 'hasOne'].includes(fObj.type)) {
                const phys = fObj.type === 'belongsTo' ? (fObj.foreignKey || `${fn}Id`) : fn;
                if (!pgColsByTable[row.name].includes(phys)) pgColsByTable[row.name].push(phys);
              }
            }
          },
        });
        return memCols.get(row.name);
      };
    }
    return obj;
  }

  const db = {
    getRepository: (n) => (Object.hasOwn(store, n) ? makeRepo(n) : null),
    hasCollection: (n) => memCols.has(n) || store.collections.some((c) => c.name === n),
    getCollection: (n) => memCols.get(n) || null,
    _registerMemCollection(name, fieldEntries) {
      const fMap = new Map(fieldEntries.map((f) => [f.name, f]));
      memCols.set(name, {
        name,
        fields: fMap,
        hasField: (fn) => fMap.has(fn),
        getField: (fn) => fMap.get(fn),
        setField: (fn, fOpts) => fMap.set(fn, fOpts),
        sync: async () => { syncCalls.push({ collectionName: name, syncedFields: [...fMap.keys()] }); },
      });
    },
    sequelize: {
      getDialect: () => dialect,
      async query(sql, opts = {}) {
        if (/information_schema\.columns/i.test(sql)) {
          const tbl = opts?.replacements?.tableName;
          const cols = pgColsByTable[tbl] || [];
          return [cols.map((c) => ({ column_name: c }))];
        }
        if (/pg_class/i.test(sql)) {
          return [[{ relname: opts?.replacements?.tableName, relrowsecurity: true, relforcerowsecurity: true }]];
        }
        if (/pg_policies/i.test(sql)) {
          return [[{ policyname: 'lattice_tenant_isolation' }]];
        }
        return [[]];
      },
      async transaction(fn) { return fn({}); },
    },
  };

  const flowSurfaceActions = new Map([
    ['applyBlueprint', {
      handler: async (subCtx) => {
        const vals = subCtx.action.params.values;
        flowSurfaceCalls.push({ actionName: 'applyBlueprint', values: vals });
        const slug = String(vals.navigation?.layoutUid || 'ldx-portal-services').replace(/^ldx-portal-/, '');
        const layoutUid = `ldx-portal-${slug}`;
        if (!store.uiLayouts.some((l) => l.uid === layoutUid)) {
          store.uiLayouts.push({ uid: layoutUid, title: vals.navigation?.group?.title || slug, routePath: `/p/${slug}` });
        }
        const grp = { id: ++seq, title: vals.navigation?.group?.title || 'AI', type: 'group', parentId: null };
        const page = { id: ++seq, title: vals.page?.title || vals.navigation?.item?.title, type: 'flowPage', parentId: grp.id };
        const tabUid = `tab-${slug}-${++seq}`;
        const tab = { id: ++seq, title: page.title, type: 'tabs', parentId: page.id, schemaUid: tabUid };
        store.desktopRoutes.push(grp, page, tab);
        store.desktopRoutesUiLayouts.push(
          { desktopRouteId: grp.id, uiLayoutUid: layoutUid },
          { desktopRouteId: page.id, uiLayoutUid: layoutUid },
          { desktopRouteId: tab.id, uiLayoutUid: layoutUid },
        );
        const gridUid = `grid-${tabUid}`;
        const blk = vals.tabs?.[0]?.blocks?.[0];
        const rowUids = [];
        if (blk) {
          const blkUid = `bp-blk-${++seq}`;
          rowUids.push(blkUid);
          store.flowModels.push({
            uid: blkUid,
            use: blk.type === 'table' ? 'TableBlockModel' : 'CreateFormModel',
            parentId: gridUid,
            subKey: 'items',
            props: {},
            stepParams: {
              resourceSettings: { init: { dataSourceKey: 'main', collectionName: blk.collection } },
              cardSettings: { titleDescription: { title: blk.title } },
            },
          });
        }
        const rows = rowUids.length ? { row_1: [rowUids] } : {};
        const sizes = rowUids.length ? { row_1: [24] } : {};
        const rowOrder = rowUids.length ? ['row_1'] : [];
        store.flowModels.push({
          uid: gridUid,
          use: 'BlockGridModel',
          parentId: tabUid,
          subKey: 'grid',
          props: { rows, sizes, rowOrder },
          stepParams: { gridSettings: { grid: { rows, sizes, rowOrder } } },
        });
        subCtx.body = { data: { gridUid, tabUid } };
      },
    }],
    ['addBlock', {
      handler: async (subCtx) => {
        const vals = subCtx.action.params.values;
        flowSurfaceCalls.push({ actionName: 'addBlock', values: vals });
        const colName = vals.resourceInit?.collectionName;
        if (colName === 'latticeOrders') {
          const groups = vals.defaults?.collections?.latticeOrders?.fieldGroups || [];
          const covered = new Set(groups.flatMap((g) => (g.fields || []).map((f) => f.field)));
          if (!covered.has('organizationId')) {
            throw new Error('flowSurfaces authoring $.defaults.collections.latticeOrders.fieldGroups does not cover required generated popup fields: organizationId');
          }
        }
        const uid = `fs-blk-${++seq}`;
        // Reproduce NocoBase flowSurfaces:addBlock stripping single-block title!
        store.flowModels.push({
          uid,
          use: vals.type === 'table' ? 'TableBlockModel' : 'CreateFormModel',
          parentId: vals.target?.uid,
          subKey: 'items',
          props: {},
          stepParams: { resourceSettings: { init: vals.resourceInit || { dataSourceKey: 'main', collectionName: colName } } },
        });
        const grid = store.flowModels.find((m) => m.uid === vals.target?.uid);
        if (grid) {
          const rk = `row_${++seq}`;
          grid.props.rows = { ...(grid.props.rows || {}), [rk]: [[uid]] };
          grid.props.sizes = { ...(grid.props.sizes || {}), [rk]: [24] };
          grid.props.rowOrder = [...(grid.props.rowOrder || []), rk];
          grid.stepParams = { gridSettings: { grid: { rows: grid.props.rows, sizes: grid.props.sizes, rowOrder: grid.props.rowOrder } } };
        }
        subCtx.body = { data: { uid } };
      },
    }],
    ['updateSettings', {
      handler: async (subCtx) => {
        const vals = subCtx.action.params.values;
        flowSurfaceCalls.push({ actionName: 'updateSettings', values: vals });
        const m = store.flowModels.find((x) => x.uid === vals.target?.uid);
        if (m) {
          m.stepParams = { ...(m.stepParams || {}), ...(vals.stepParams || {}) };
        }
        subCtx.body = { data: m };
      },
    }],
    ['setLayout', {
      handler: async (subCtx) => {
        const vals = subCtx.action.params.values;
        flowSurfaceCalls.push({ actionName: 'setLayout', values: vals });
        const g = store.flowModels.find((x) => x.uid === vals.target?.uid);
        if (g) {
          // Reproduce NocoBase flowSurfaces:setLayout leaving stale props.layout v2 intact!
          g.props = { ...(g.props || {}), rows: vals.rows, sizes: vals.sizes, rowOrder: vals.rowOrder };
          g.stepParams = { ...(g.stepParams || {}), gridSettings: { grid: { rows: vals.rows, sizes: vals.sizes, rowOrder: vals.rowOrder } } };
        }
        subCtx.body = { data: { uid: vals.target?.uid } };
      },
    }],
  ]);

  const ctx = {
    db,
    state: { currentUser: { id: 1, username: 'admin' } },
    app: {
      acl: { can: () => ({}), set: () => {} },
      dataSourceManager: { dataSources: new Map() },
      resourceManager: {
        getResource: (resName) => (resName === 'flowSurfaces' ? { actions: flowSurfaceActions } : null),
      },
    },
  };
  const actor = { userId: 1, username: 'admin', organizationId: 'org-r3', isAdmin: true, isRoot: true, roleNames: ['root', 'admin'] };

  const { createSchemaBuilderTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-builder-schema.js'));
  const { createSurfaceAndCreativeTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-surface-creative-tools.js'));
  const { createFlowBuilderTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-builder-flow.js'));
  const { createConfigurePlatformTool } = require(path.join(PLUGIN_ROOT, 'src/server/ai-configure-platform.js'));
  const { createBuiltInMemoryTools } = (() => {
    const tools = new Map();
    const register = (arr) => {
      for (const t of arr) {
        tools.set(t.name, {
          ...t,
          invoke: (args) => t.run(ctx, db, actor, t.prepareArgs ? t.prepareArgs(args) : args),
        });
      }
    };
    const deps = {
      val: (row, k) => (typeof row?.get === 'function' ? row.get(k) : row?.[k]),
      failTool: (code, status, msg) => Object.assign(new Error(msg), { code, status }),
      SLUG_RE: /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/,
      hasRes: (c, name) => c?.app?.resourceManager?.getResource?.(name) || null,
      invokeResourceAction: async (c, resName, actionName, params) => {
        const res = c?.app?.resourceManager?.getResource?.(resName);
        const act = res?.actions?.get?.(actionName);
        if (!act) throw new Error(`Missing ${resName}:${actionName}`);
        const subCtx = { action: { params }, body: null };
        await act.handler(subCtx, async () => {});
        return subCtx.body?.data ?? subCtx.body;
      },
      dryRunPreview: (p) => ({ dryRun: true, applied: false, ...p }),
      resolveCallerRoleNames: (a) => a.roleNames || [],
      isStudioAdmin: (a) => Boolean(a.isAdmin || a.isRoot),
      SYSTEM_PROTECTED_COLLECTIONS: new Set(['users', 'roles']),
      ALLOWED_BLOCK_MODELS: [
        'TableBlockModel', 'CreateFormModel', 'EditFormModel', 'DetailsBlockModel', 'FilterFormModel',
        'KanbanBlockModel', 'ChartBlockModel', 'DxosKpiMetricBlockModel', 'DxosPortalHeroBlockModel',
        'DxosCreativeStudioBlockModel', 'DxosBiChartBlockModel', 'DxosRecordWorkbenchBlockModel',
      ],
      ALLOWED_WORKFLOW_NODE_TYPES: ['query', 'create', 'update', 'condition'],
      validateAiProfilePayload: require(path.join(PLUGIN_ROOT, 'src/server/ai-schemas.js')).validateAiProfilePayload,
      enforceProfileRoleLock: require(path.join(PLUGIN_ROOT, 'src/server/ai-profile-service.js')).enforceProfileRoleLock,
      RESERVED_AI_USERNAMES: new Set(['root', 'admin', 'system']),
      ADMIN_BUILDER_TOOL_NAMES: [
        'dxos_inspect_architecture', 'dxos_recommend_page_blueprint', 'dxos_design_creative_block',
        'dxos_compose_page_blocks', 'dxos_snapshot_or_rollback_page', 'dxos_provision_role_workspace',
        'dxos_manage_portal_and_acl', 'dxos_extend_collection_schema', 'dxos_manage_rbac_permissions',
        'dxos_deploy_workflow', 'dxos_configure_workflow', 'dxos_configure_platform',
      ],
    };
    deps.createAuditedTool = (def) => ({
      ...def,
      run: (c, d, a, args) => def.run(c, d, a, args),
    });
    register(createSchemaBuilderTools(deps));
    register(createSurfaceAndCreativeTools(deps));
    register(createFlowBuilderTools(deps));
    register([createConfigurePlatformTool(deps)]);
    return { createBuiltInMemoryTools: () => tools };
  })();

  const byName = createBuiltInMemoryTools();
  return { store, db, ctx, actor, byName, flowSurfaceCalls, loadCalls, syncCalls };
}

test('R3 #1a: buildBlueprintCollectionDefaults & addBlock(TableBlockModel, latticeOrders) cover top-level interface organizationId and honor title/fields', async () => {
  const { store, db, byName, flowSurfaceCalls } = makeRichSurfaceDbHarness();
  // Simulate live NocoBase Field model where .get('interface') reads options.interface (undefined),
  // while DB `fields` repo row has top-level interface: 'input' and hidden: false!
  db._registerMemCollection('latticeOrders', [
    { name: 'id', get: () => undefined, options: {} },
    { name: 'organizationId', get: (k) => ({ options: {} }[k]), options: {} },
    { name: 'orderNo', get: (k) => (k === 'interface' ? 'input' : undefined), options: { interface: 'input' } },
    { name: 'status', get: (k) => (k === 'interface' ? 'select' : undefined), options: { interface: 'select' } },
  ]);
  store.fields.push(
    { collectionName: 'latticeOrders', name: 'organizationId', type: 'string', interface: 'input', options: {} },
    { collectionName: 'latticeOrders', name: 'orderNo', type: 'string', interface: 'input', options: {} },
    { collectionName: 'latticeOrders', name: 'status', type: 'string', interface: 'select', options: {} },
  );

  // Existing page in portal
  store.uiLayouts.push({ uid: 'ldx-portal-logistics', title: 'Logistics', routePath: '/p/logistics' });
  store.desktopRoutes.push(
    { id: 10, title: 'Kho vận', type: 'flowPage', parentId: null },
    { id: 11, title: 'Kho vận', type: 'tabs', parentId: 10, schemaUid: 'tab-log-1' },
  );
  store.desktopRoutesUiLayouts.push(
    { desktopRouteId: 10, uiLayoutUid: 'ldx-portal-logistics' },
    { desktopRouteId: 11, uiLayoutUid: 'ldx-portal-logistics' },
  );
  store.flowModels.push({
    uid: 'grid-tab-log-1',
    use: 'BlockGridModel',
    parentId: 'tab-log-1',
    subKey: 'grid',
    props: { rows: {}, sizes: {}, rowOrder: [] },
    stepParams: {},
  });

  const composeTool = byName.get('dxos_compose_page_blocks');
  const addRes = await composeTool.invoke({
    action: 'addBlock',
    portalSlug: 'logistics',
    pageTitle: 'Kho vận',
    blockUse: 'TableBlockModel',
    title: 'Đơn hàng Vận tải',
    collection: 'latticeOrders',
    fields: ['orderNo', 'status'],
  });
  assert.equal(addRes.applied, true);
  assert.equal(addRes.title, 'Đơn hàng Vận tải');
  assert.deepEqual(addRes.fields, ['orderNo', 'status']);

  // Verify updateSettings applied title after flowSurfaces:addBlock stripped it!
  const listRes = await composeTool.invoke({ action: 'listBlocks', portalSlug: 'logistics', pageTitle: 'Kho vận' });
  const tbl = listRes.blocks.find((b) => b.uid === addRes.blockUid);
  assert.equal(tbl?.title, 'Đơn hàng Vận tải');
  assert.ok(flowSurfaceCalls.some((c) => c.actionName === 'updateSettings' && c.values.stepParams?.cardSettings?.titleDescription?.title === 'Đơn hàng Vận tải'));
});

test('R3 #1b: composePageBlueprint honors pageTitle, renamePage updates route title, and addBlock handles empty availablePages / createIfMissing', async () => {
  const { store, byName } = makeRichSurfaceDbHarness();
  const composeTool = byName.get('dxos_compose_page_blocks');

  // Empty portal -> addBlock without createIfMissing gives clear error with availablePages: []
  await assert.rejects(
    () => composeTool.invoke({
      action: 'addBlock',
      portalSlug: 'ops-lab',
      pageTitle: 'Operations Lab',
      blockUse: 'DxosPortalHeroBlockModel',
      title: 'Hero Lab',
    }),
    (err) => err.code === 'PAGE_NOT_FOUND' && Array.isArray(err.availablePages) && err.availablePages.length === 0,
  );

  // composePageBlueprint with explicit pageTitle must NOT silently rename to 'Trang Nghiệp vụ AI'
  const bpRes = await composeTool.invoke({
    action: 'composePageBlueprint',
    portalSlug: 'ops-lab',
    pageTitle: 'Operations Composition Lab',
    title: 'Bảng Điều hành Lab',
    collection: 'latticeServiceTickets',
  });
  assert.equal(bpRes.pageTitle, 'Operations Composition Lab');
  assert.ok(store.desktopRoutes.some((r) => r.type === 'flowPage' && r.title === 'Operations Composition Lab'));
  assert.equal(store.desktopRoutes.some((r) => r.title === 'Trang Nghiệp vụ AI'), false);

  // renamePage updates both flowPage and child tab route cleanly
  const renRes = await composeTool.invoke({
    action: 'renamePage',
    portalSlug: 'ops-lab',
    pageTitle: 'Operations Composition Lab',
    newPageTitle: 'Trung tâm Điều phối Lab',
  });
  assert.equal(renRes.applied, true);
  assert.equal(renRes.oldPageTitle, 'Operations Composition Lab');
  assert.equal(renRes.newPageTitle, 'Trung tâm Điều phối Lab');
  assert.ok(store.desktopRoutes.some((r) => r.type === 'flowPage' && r.title === 'Trung tâm Điều phối Lab'));

  // addBlock with createIfMissing creates missing page
  const createdMissing = await composeTool.invoke({
    action: 'addBlock',
    portalSlug: 'ops-lab',
    pageTitle: 'Trang Mới Tự Tạo',
    createIfMissing: true,
    blockUse: 'TableBlockModel',
    title: 'Bảng Mới',
    collection: 'latticeServiceTickets',
  });
  assert.equal(createdMissing.applied, true);
  assert.equal(createdMissing.pageTitle, 'Trang Mới Tự Tạo');
});

test('R3 #1c: setGridLayout persists [12, 12] spans even when props.layout v2 is stale, updateBlock preserves grid rows, and snapshot rollback is lossless', async () => {
  const { store, byName } = makeRichSurfaceDbHarness();
  store.uiLayouts.push({ uid: 'ldx-portal-gridlab', title: 'Grid Lab', routePath: '/p/gridlab' });
  store.desktopRoutes.push(
    { id: 20, title: 'Grid Page', type: 'flowPage', parentId: null },
    { id: 21, title: 'Grid Page', type: 'tabs', parentId: 20, schemaUid: 'tab-gl-1' },
  );
  store.desktopRoutesUiLayouts.push(
    { desktopRouteId: 20, uiLayoutUid: 'ldx-portal-gridlab' },
    { desktopRouteId: 21, uiLayoutUid: 'ldx-portal-gridlab' },
  );
  store.flowModels.push(
    {
      uid: 'blk-rw-1',
      use: 'DxosRecordWorkbenchBlockModel',
      parentId: 'grid-gl-1',
      subKey: 'items',
      subType: 'array',
      props: { title: 'Hồ sơ Chứng từ', collection: 'latticeOrders', customFlag: 'deep-keep' },
      stepParams: { dxosBlockSettings: { config: { title: 'Hồ sơ Chứng từ', customFlag: 'deep-keep' } } },
    },
    {
      uid: 'blk-kpi-2',
      use: 'DxosKpiMetricBlockModel',
      parentId: 'grid-gl-1',
      subKey: 'items',
      subType: 'array',
      props: { title: 'Chỉ số KPI' },
      stepParams: { dxosBlockSettings: { config: { title: 'Chỉ số KPI' } } },
    },
    {
      uid: 'grid-gl-1',
      use: 'BlockGridModel',
      parentId: 'tab-gl-1',
      subKey: 'grid',
      props: {
        rows: { r1: [['blk-rw-1']], r2: [['blk-kpi-2']] },
        sizes: { r1: [24], r2: [24] },
        rowOrder: ['r1', 'r2'],
        layout: {
          version: 2,
          rows: [
            { key: 'r1', cols: [{ uid: 'blk-rw-1', span: 24 }] },
            { key: 'r2', cols: [{ uid: 'blk-kpi-2', span: 24 }] },
          ],
        },
      },
      stepParams: {
        gridSettings: {
          grid: {
            rows: { r1: [['blk-rw-1']], r2: [['blk-kpi-2']] },
            sizes: { r1: [24], r2: [24] },
            rowOrder: ['r1', 'r2'],
          },
        },
      },
    },
  );

  const composeTool = byName.get('dxos_compose_page_blocks');
  const snapTool = byName.get('dxos_snapshot_or_rollback_page');

  // Snapshot before layout change
  const snapRes = await snapTool.invoke({ action: 'snapshot', portalSlug: 'gridlab', pageTitle: 'Grid Page', note: 'Before 12-12' });
  assert.ok(snapRes.snapshot?.snapshotUid);

  // setGridLayout -> [12, 12]
  const layoutRes = await composeTool.invoke({
    action: 'setGridLayout',
    portalSlug: 'gridlab',
    pageTitle: 'Grid Page',
    rowsLayout: [{ cols: [{ uid: 'blk-rw-1', span: 12 }, { uid: 'blk-kpi-2', span: 12 }] }],
  });
  assert.equal(layoutRes.applied, true);

  const afterLayoutList = await composeTool.invoke({ action: 'listBlocks', portalSlug: 'gridlab', pageTitle: 'Grid Page' });
  assert.deepEqual(Object.values(afterLayoutList.sizes)[0], [12, 12]);

  // updateBlock on blk-kpi-2 must preserve [12, 12] grid spans!
  await composeTool.invoke({
    action: 'updateBlock',
    portalSlug: 'gridlab',
    pageTitle: 'Grid Page',
    blockUid: 'blk-kpi-2',
    title: 'Chỉ số KPI (Mới)',
  });
  const afterUpdateList = await composeTool.invoke({ action: 'listBlocks', portalSlug: 'gridlab', pageTitle: 'Grid Page' });
  assert.deepEqual(Object.values(afterUpdateList.sizes)[0], [12, 12]);

  // Add extra block, then rollback -> restores exact deep DxosRecordWorkbenchBlockModel & [24], [24] layout
  await composeTool.invoke({
    action: 'addBlock',
    portalSlug: 'gridlab',
    pageTitle: 'Grid Page',
    blockUse: 'DxosPortalHeroBlockModel',
    title: 'Temp Hero',
  });
  const rbRes = await snapTool.invoke({
    action: 'rollback',
    portalSlug: 'gridlab',
    pageTitle: 'Grid Page',
    snapshotUid: snapRes.snapshot.snapshotUid,
  });
  assert.equal(rbRes.rolledBack, true);
  assert.equal(rbRes.restoredCount, 2);
  assert.equal(rbRes.removedBlocks.length, 1);
  assert.equal(rbRes.restoredBlocks.length, 2);
  assert.equal(rbRes.layoutDiff.changed, true);

  const afterRbList = await composeTool.invoke({ action: 'listBlocks', portalSlug: 'gridlab', pageTitle: 'Grid Page' });
  assert.equal(afterRbList.blocks.length, 2);
  assert.equal(afterRbList.blocks[0].props.customFlag, 'deep-keep');
  assert.deepEqual(afterRbList.rowOrder, ['r1', 'r2']);
  assert.deepEqual(afterRbList.sizes.r1, [24]);
});

test('R3 #1d: recommend_page_blueprint works on greenfield pages and RBAC tools report scopeMode & available ldx_* roles', async () => {
  const { store, byName } = makeRichSurfaceDbHarness();
  store.collections.push({ name: 'latticeStockLots', title: 'Lô hàng Kho' });
  store.fields.push(
    { collectionName: 'latticeStockLots', name: 'lotCode', type: 'string', interface: 'input' },
    { collectionName: 'latticeStockLots', name: 'qtyOnHand', type: 'float', interface: 'number' },
    { collectionName: 'latticeStockLots', name: 'status', type: 'string', interface: 'select', uiSchema: { enum: ['active', 'quarantine'] } },
  );
  store.uiLayouts.push({ uid: 'ldx-portal-cold-qa', title: 'Cold QA', routePath: '/p/cold-qa' });

  const recTool = byName.get('dxos_recommend_page_blueprint');
  const recRes = await recTool.invoke({ portalSlug: 'cold-qa', pageTitle: 'Giám sát Kho Lạnh' });
  assert.equal(recRes.pageNotFound, true);
  assert.equal(recRes.existingPageTitle, null);
  assert.equal(recRes.collectionName, 'latticeStockLots');
  assert.ok(recRes.recommendedCreativeBlock?.blueprint);
  assert.ok(Array.isArray(recRes.recommendedStandardBlocks) && recRes.recommendedStandardBlocks.length > 0);
  assert.ok(Array.isArray(recRes.missingRecommendedBlocks) && recRes.missingRecommendedBlocks.length > 0);

  // RBAC: missing roleNames lists available ldx_* roles
  const portalAclTool = byName.get('dxos_manage_portal_and_acl');
  await assert.rejects(
    () => portalAclTool.invoke({ operation: 'grant', slug: 'cold-qa', roleNames: [] }),
    (err) => err.code === 'ROLE_NAMES_REQUIRED' && err.message.includes('ldx_manager') && err.availableRoles.includes('ldx_warehouse'),
  );

  // RBAC: scopeMode 'all_in_org' honestly reports scopeApplied: false + mechanism
  const rbacTool = byName.get('dxos_manage_rbac_permissions');
  const grantRes = await rbacTool.invoke({
    operation: 'grantResource',
    roleName: 'ldx_warehouse',
    collectionName: 'latticeStockLots',
    actions: ['view'],
    scopeMode: 'all_in_org',
  });
  assert.equal(grantRes.scopeMode, 'all_in_org');
  assert.equal(grantRes.scopeApplied, false);
  assert.equal(grantRes.actions[0].scopeApplied, false);
});

test('R3 #2: App Builder syncs PG columns across patch + rollback, keeps TableBlockModel titles & KPI enums & block order, and verifyEnterpriseApp detects SQL/UI drift', async () => {
  const pgColsByTable = {};
  const { store, db, ctx, actor } = makeRichSurfaceDbHarness({ dialect: 'postgres', pgColsByTable });
  const {
    orchestrateEnterpriseAppBuild,
    patchEnterpriseApp,
    rollbackEnterpriseApp,
    verifyEnterpriseApp,
  } = require(path.join(PLUGIN_ROOT, 'src/server/app-builder-orchestrator.js'));

  const built = await orchestrateEnterpriseAppBuild(ctx, db, actor, {
    appKey: 'r3-fleet-sync',
    name: 'Fleet Sync R3',
    collectionName: 'latticeCustomR3Vehicle',
    collectionTitle: 'Phương tiện R3',
    fields: [
      { name: 'plateNumber', type: 'string', title: 'Biển số xe', required: true },
      { name: 'status', type: 'select', title: 'Trạng thái', enum: ['Sẵn sàng', 'Đang chạy', 'Ngừng hoạt động'] },
    ],
    roles: [{ roleName: 'ldx_r3_fleet', roleTitle: 'Đội xe R3' }],
    portals: [{
      portalSlug: 'r3-fleet',
      pageTitle: 'Đội xe R3',
      roleName: 'ldx_r3_fleet',
      blocks: [
        { blockUse: 'DxosPortalHeroBlockModel', title: 'Hero Đội xe' },
        { blockUse: 'DxosKpiMetricBlockModel', title: 'Chỉ số Đội xe', collection: 'latticeCustomR3Vehicle' },
        { blockUse: 'DxosRecordWorkbenchBlockModel', title: 'Hồ sơ Đội xe', collection: 'latticeCustomR3Vehicle' },
      ],
    }],
  });
  assert.equal(built.ok, true, JSON.stringify(built.verification?.failedChecks));

  // Verify declared block order + non-null TableBlockModel title + KPI enum filter values
  const grid = store.flowModels.find((m) => m.use === 'BlockGridModel');
  const rowOrder = grid.props.rowOrder;
  const uidsInGrid = rowOrder.flatMap((rk) => grid.props.rows[rk].flat());
  const usesInGrid = uidsInGrid.map((u) => store.flowModels.find((m) => m.uid === u)?.use);
  assert.deepEqual(usesInGrid, ['TableBlockModel', 'DxosPortalHeroBlockModel', 'DxosKpiMetricBlockModel', 'DxosRecordWorkbenchBlockModel']);
  const tblModel = store.flowModels.find((m) => m.use === 'TableBlockModel');
  assert.ok(tblModel.stepParams?.cardSettings?.titleDescription?.title);
  const kpiModel = store.flowModels.find((m) => m.use === 'DxosKpiMetricBlockModel');
  const kpiParsed = JSON.parse(kpiModel.props.metricsJson);
  assert.equal(kpiParsed[1].filter.status, 'Sẵn sàng');
  assert.ok(built.builtApp.artifactRefsJson.portals[0].blockUids.includes(tblModel.uid));

  // Patch with top-level nested addFields -> MUST create fuelLevel & mileage columns in PG!
  const patched = await patchEnterpriseApp(ctx, db, actor, {
    appKey: 'r3-fleet-sync',
    addFields: [
      { collectionName: 'latticeCustomR3Vehicle', field: { name: 'fuelLevel', type: 'float', title: 'Nhiên liệu' } },
      { collectionName: 'latticeCustomR3Vehicle', name: 'mileage', type: 'float', title: 'Số km' },
    ],
  });
  assert.equal(patched.patched, true);
  assert.ok(pgColsByTable.latticeCustomR3Vehicle.includes('fuelLevel'), 'PG column fuelLevel must be synced!');
  assert.ok(pgColsByTable.latticeCustomR3Vehicle.includes('mileage'), 'PG column mileage must be synced!');

  // Malformed addFields gives exact field-path error
  await assert.rejects(
    () => patchEnterpriseApp(ctx, db, actor, { appKey: 'r3-fleet-sync', addFields: [{ collectionName: 'latticeCustomR3Vehicle' }] }),
    (err) => err.code === 'PATCH_FIELD_INVALID' && err.message.includes('addFields[0].name'),
  );

  // Rollback -> keeps PG parity clean
  const rolled = await rollbackEnterpriseApp(ctx, db, actor, { appKey: 'r3-fleet-sync', targetVersion: 1 });
  assert.equal(rolled.rolledBack, true);
  assert.equal(rolled.verification.ok, true);

  // Verify catches PG column drift if a metadata field lacks a physical column
  store.fields.push({ collectionName: 'latticeCustomR3Vehicle', name: 'phantomDriftCol', type: 'string' });
  const badVerify = await verifyEnterpriseApp(ctx, db, actor, {
    collectionName: 'latticeCustomR3Vehicle',
    portalSlug: 'r3-fleet',
    pageTitle: 'Đội xe R3',
  });
  assert.equal(badVerify.ok, false);
  assert.equal(badVerify.checks.find((c) => c.id === 'pg_column_parity')?.ok, false);
});

test('R3 #3: Workflow configurator aligns saveAutomation, string nodeKey updateNodeConfig, patchAutomation no-op guard, sampleEvent forwarding & compact listAutomations', async () => {
  const { store, byName } = makeRichSurfaceDbHarness();
  const wfTool = byName.get('dxos_configure_workflow');

  // saveAutomation with top-level name + ruleKey + graphJson (no nested rule wrapper)
  const saved = await wfTool.invoke({
    operation: 'saveAutomation',
    ruleKey: 'r3_temp_alert',
    name: 'Cảnh báo Nhiệt độ R3',
    triggerEventType: 'telemetry.reading',
    graphJson: {
      version: 2,
      nodes: [
        { id: 'trg_1', type: 'trigger.event', label: 'Trigger', config: { eventType: 'telemetry.reading' } },
        { id: 'checkThreshold', type: 'control.if', label: 'Kiểm tra ngưỡng', config: { condition: { field: 'data.tempC', op: 'gt', value: 8 } } },
        { id: 'notify_1', type: 'notify.send', label: 'Báo QA', config: { roleNames: ['ldx_warehouse'], title: 'Nhiệt độ {{ data.tempC }}°C' } },
      ],
      edges: [
        { id: 'e1', source: 'trg_1', sourceHandle: 'main', target: 'checkThreshold', targetHandle: 'in' },
        { id: 'e2', source: 'checkThreshold', sourceHandle: 'true', target: 'notify_1', targetHandle: 'in' },
      ],
    },
  });
  assert.equal(saved.applied, true);
  assert.equal(saved.rule.name, 'Cảnh báo Nhiệt độ R3');

  // listAutomations omits graphJson by default, includes when includeGraph: true or ruleKey is provided
  const compactList = await wfTool.invoke({ operation: 'listAutomations' });
  assert.equal(compactList.items.length, 1);
  assert.equal(compactList.items[0].graphJson, undefined);
  assert.equal(compactList.items[0].actionsJson, undefined);

  const detailedList = await wfTool.invoke({ operation: 'listAutomations', ruleKey: 'r3_temp_alert' });
  assert.ok(detailedList.items[0].graphJson);

  // updateNodeConfig with string nodeKey does NOT throw bigint SQL error!
  store.flow_nodes.push({ id: 77, workflowId: 5, key: 'legacyStep', title: 'Old', config: { a: 1 } });
  const updLegacy = await wfTool.invoke({
    operation: 'updateNodeConfig',
    workflowId: '5',
    nodeId: 'legacyStep',
    configPatch: { b: 2 },
  });
  assert.equal(updLegacy.applied, true);
  assert.equal(updLegacy.config.b, 2);

  // updateNodeConfig also works against Graph v2 nodeId string
  const updV2 = await wfTool.invoke({
    operation: 'updateNodeConfig',
    ruleKey: 'r3_temp_alert',
    nodeId: 'checkThreshold',
    configPatch: { value: 12 },
  });
  assert.equal(updV2.applied, true);
  assert.equal(updV2.config.value, 12);

  // patchAutomation no-op guard returns applied: false, noOp: true
  const noOpRes = await wfTool.invoke({
    operation: 'patchAutomation',
    ruleKey: 'r3_temp_alert',
    nodeId: 'checkThreshold',
    configPatch: { value: 12 },
    apply: true,
  });
  assert.equal(noOpRes.applied, false);
  assert.equal(noOpRes.noOp, true);

  // testAutomation forwards flat sampleEvent fields alongside type into data!
  const testRes = await wfTool.invoke({
    operation: 'testAutomation',
    ruleKey: 'r3_temp_alert',
    sampleEvent: { type: 'telemetry.reading', tempC: 15 },
  });
  assert.equal(testRes.matched, true);
  assert.equal(testRes.status, 'completed');

  // listConnectors surfaces authReady
  store.latticeConnectors.push({ id: 1, organizationId: 'org-r3', connectorKey: 'partner-settlement-webhook', connectorType: 'webhook', authType: 'api_key', encryptedSecretsJson: 'enc', active: true });
  const connRes = await wfTool.invoke({ operation: 'listConnectors' });
  assert.equal(connRes.items[0].authReady, true);
});

test('R3 #4: Custom AI Employee ergonomics (ai_get_profile < 1KB, ai_list_profiles search & compact, ai_save_profile preset + defaults + inline verify)', async () => {
  const { store, byName } = makeRichSurfaceDbHarness();
  const cfgTool = byName.get('dxos_configure_platform');

  // Seed unrelated profile to verify collateralUnchanged
  store.latticeAiProfiles.push({
    id: 1,
    username: 'other-bot',
    nickname: 'Other Bot',
    organizationId: 'org-r3',
    systemPrompt: 'X'.repeat(2000),
    toolPermissions: { dxos_query_records: 'ALLOW' },
    updatedAt: '2026-01-01T00:00:00.000Z',
  });

  // ai_save_profile with preset & omitted systemPrompt/greeting generates rich defaults + inline verification
  const saved = await cfgTool.invoke({
    action: 'ai_save_profile',
    username: 'coldchain-qa-bot',
    nickname: 'Chuyên viên QA Kho Lạnh',
    position: 'Kiểm soát Nhiệt độ',
    toolPermissionsPreset: 'qa',
    allowedRoles: ['ldx_manager', 'ldx_employee'],
    mode: 'create',
  });
  assert.equal(saved.applied, true);
  assert.equal(saved.created, true);
  assert.equal(saved.readBackOk, true);
  assert.equal(saved.collateralUnchanged, true);
  assert.ok(Array.isArray(saved.rolesResolved));

  const row = store.latticeAiProfiles.find((p) => p.username === 'coldchain-qa-bot');
  assert.ok(row.systemPrompt.length > 20, 'Non-hollow default systemPrompt must be generated');
  assert.ok(row.greeting.length > 10, 'Non-hollow default greeting must be generated');
  assert.equal(row.toolPermissions.dxos_search_enterprise_context, 'ALLOW');
  assert.equal(row.toolPermissions.dxos_execute_record_action, 'ASK');
  assert.equal(row.toolPermissions.dxos_query_records, undefined, 'Must not contain phantom dxos_query_records');
  assert.equal(row.isAdminBuilder, false, 'Non-admin preset must not escalate isAdminBuilder');
  assert.ok(row.allowedRoles.includes('ldx_employee'), 'Non-admin preset must preserve ldx_employee role');

  // Partial update WITHOUT toolPermissions or toolPermissionsPreset MUST preserve existing toolPermissions!
  const partialUpd = await cfgTool.invoke({
    action: 'ai_save_profile',
    username: 'coldchain-qa-bot',
    bio: 'Đã cập nhật mô tả chuyên môn QA',
    mode: 'update',
  });
  assert.equal(partialUpd.applied, true);
  assert.equal(row.bio, 'Đã cập nhật mô tả chuyên môn QA');
  assert.equal(row.toolPermissions.dxos_search_enterprise_context, 'ALLOW');
  assert.equal(row.toolPermissions.dxos_execute_record_action, 'ASK');

  // SKILLS.md alias preset: readonly_ops preserves non-admin roles and uses only real tools
  const roSaved = await cfgTool.invoke({
    action: 'ai_save_profile',
    username: 'ro-ops-bot',
    toolPermissionsPreset: 'readonly_ops',
    allowedRoles: ['ldx_employee', 'ldx_warehouse'],
    mode: 'create',
  });
  assert.equal(roSaved.applied, true);
  const roRow = store.latticeAiProfiles.find((p) => p.username === 'ro-ops-bot');
  assert.equal(roRow.isAdminBuilder, false);
  assert.ok(roRow.allowedRoles.includes('ldx_employee'));
  assert.equal(roRow.toolPermissions.dxos_search_enterprise_context, 'ALLOW');
  assert.equal(roRow.toolPermissions.dxos_my_workflow_tasks, 'ALLOW');

  // mode: 'create' fails 409 if profile already exists
  await assert.rejects(
    () => cfgTool.invoke({ action: 'ai_save_profile', username: 'coldchain-qa-bot', mode: 'create' }),
    (err) => err.code === 'AI_PROFILE_ALREADY_EXISTS' && err.status === 409,
  );

  // ai_get_profile returns compact < 1 KB projection by default
  const gotCompact = await cfgTool.invoke({ action: 'ai_get_profile', username: 'coldchain-qa-bot' });
  assert.equal(gotCompact.profile.systemPrompt, undefined);
  assert.equal(gotCompact.profile.toolPermissions, undefined);
  assert.ok(Buffer.byteLength(JSON.stringify(gotCompact), 'utf8') < 1024, 'Compact ai_get_profile must be < 1 KB');

  // ai_list_profiles filters server-side by search and omits systemPrompt unless includeDetails: true
  const listSearch = await cfgTool.invoke({ action: 'ai_list_profiles', search: 'kho lạnh' });
  assert.equal(listSearch.count, 1);
  assert.equal(listSearch.profiles[0].username, 'coldchain-qa-bot');
  assert.equal(listSearch.profiles[0].systemPrompt, undefined);
});

test('R3.1 Polish: latticeOrders popup fieldGroups without interface, rolesDesktopRoutes portal ACL inheritance, mode="node" without prompt & /api/api path dedup', async () => {
  const { store, db, byName } = makeRichSurfaceDbHarness();
  // 1. latticeOrders with organizationId missing top-level interface (only name/type, not hidden)
  db._registerMemCollection('latticeOrders', [
    { name: 'id', get: () => undefined, options: {} },
    { name: 'organizationId', get: () => undefined, options: {} },
    { name: 'code', get: () => 'input', options: { interface: 'input' } },
  ]);
  store.fields.push(
    { collectionName: 'latticeOrders', name: 'organizationId', type: 'string', options: {} },
    { collectionName: 'latticeOrders', name: 'code', type: 'string', interface: 'input', options: {} },
  );

  const portalAclTool = byName.get('dxos_manage_portal_and_acl');
  const composeTool = byName.get('dxos_compose_page_blocks');
  const wfTool = byName.get('dxos_configure_workflow');

  // Grant ldx_warehouse BEFORE composePageBlueprint creates pages!
  await portalAclTool.invoke({
    operation: 'grant',
    slug: 'r31-portal',
    title: 'R3.1 Portal',
    roleNames: ['ldx_warehouse'],
  });

  // composePageBlueprint creates page -> must inherit ldx_warehouse onto rolesDesktopRoutes!
  const bp = await composeTool.invoke({
    action: 'composePageBlueprint',
    portalSlug: 'r31-portal',
    pageTitle: 'Trang Đơn Vận Chuyển',
    collection: 'latticeOrders',
  });
  assert.equal(bp.applied, true);
  const pageRoute = store.desktopRoutes.find((r) => r.type === 'flowPage' && r.title === 'Trang Đơn Vận Chuyển');
  assert.ok(pageRoute);
  assert.ok(
    store.rolesDesktopRoutes.some((gr) => gr.roleName === 'ldx_warehouse' && gr.desktopRouteId === pageRoute.id),
    'rolesDesktopRoutes must inherit pre-granted portal role ldx_warehouse on new page',
  );

  // addBlock(TableBlockModel, latticeOrders) on that page must succeed on 1st call!
  const addTbl = await composeTool.invoke({
    action: 'addBlock',
    portalSlug: 'r31-portal',
    pageTitle: 'Trang Đơn Vận Chuyển',
    blockUse: 'TableBlockModel',
    title: 'Bảng Đơn R3.1',
    collection: 'latticeOrders',
    fields: ['code'],
  });
  assert.equal(addTbl.applied, true);

  // addBlock with createIfMissing: true also inherits ldx_warehouse onto rolesDesktopRoutes!
  const addMissing = await composeTool.invoke({
    action: 'addBlock',
    portalSlug: 'r31-portal',
    pageTitle: 'Trang Mới Inherit',
    createIfMissing: true,
    blockUse: 'TableBlockModel',
    title: 'Bảng Mới Inherit',
    collection: 'latticeOrders',
    fields: ['code'],
  });
  assert.equal(addMissing.applied, true);
  const newPageRoute = store.desktopRoutes.find((r) => r.type === 'flowPage' && r.title === 'Trang Mới Inherit');
  assert.ok(store.rolesDesktopRoutes.some((gr) => gr.roleName === 'ldx_warehouse' && gr.desktopRouteId === newPageRoute.id));

  // 3a & 3b: integration.http /api/api dedup when connector baseUrl ends with /api, plus patchAutomation mode='node' without prompt!
  store.latticeConnectors.push({
    id: 55,
    organizationId: 'org-r3',
    connectorKey: 'erp-api',
    connectorType: 'http_api',
    baseUrl: 'https://erp.example.com/api',
    authType: 'api_key',
    encryptedSecretsJson: 'enc',
    active: true,
  });
  const savedHttp = await wfTool.invoke({
    operation: 'saveAutomation',
    ruleKey: 'r31_http_dedup',
    name: 'Sync ERP',
    triggerEventType: 'order.created',
    graphJson: {
      version: 2,
      nodes: [
        { id: 'trg_1', type: 'trigger.event', label: 'Trigger', config: { eventType: 'order.created' } },
        { id: 'http_sync', type: 'integration.http', label: 'Sync', config: { connectorKey: 'erp-api', method: 'POST', path: '/api/v1/orders' } },
      ],
      edges: [{ id: 'e1', source: 'trg_1', sourceHandle: 'main', target: 'http_sync', targetHandle: 'in' }],
    },
  });
  const httpNode = savedHttp.rule.graphJson.nodes.find((n) => n.id === 'http_sync');
  assert.equal(httpNode.config.path, '/v1/orders', 'Leading /api must be stripped when connector baseUrl already ends with /api');

  // patchAutomation mode: 'node' without prompt must NOT throw "Prompt is required"
  const patchedNoPrompt = await wfTool.invoke({
    operation: 'patchAutomation',
    ruleKey: 'r31_http_dedup',
    mode: 'node',
    nodeId: 'http_sync',
    configPatch: { timeoutMs: 8000 },
    apply: true,
  });
  assert.equal(patchedNoPrompt.applied, true);
  assert.equal(patchedNoPrompt.rule.graphJson.nodes.find((n) => n.id === 'http_sync').config.timeoutMs, 8000);
});

test('Gate 2 Challenger regressions (Bugs 3, 5, 6, 7, 8)', async () => {
  const { matchesFilterLocal } = require(path.join(PLUGIN_ROOT, 'src/server/ai-builder-security.js'));
  const { buildBlueprintCollectionDefaults } = require(path.join(PLUGIN_ROOT, 'src/server/ai-surface-creative-tools.js'));

  // Bug 3: matchesFilterLocal must guard null / undefined / '' expected values before numeric coercion
  assert.equal(matchesFilterLocal({ amount: { $gt: null } }, { amount: 5 }), false);
  assert.equal(matchesFilterLocal({ amount: { $gt: '' } }, { amount: 5 }), false);
  assert.equal(matchesFilterLocal({ amount: { $lt: null } }, { amount: -1 }), false);
  assert.equal(matchesFilterLocal({ amount: { $gte: null } }, { amount: 0 }), false);
  assert.equal(matchesFilterLocal({ amount: { $lte: '' } }, { amount: 0 }), false);
  assert.equal(matchesFilterLocal({ amount: { $gt: 0 } }, { amount: null }), false);
  assert.equal(matchesFilterLocal({ amount: { $gt: 3 } }, { amount: 5 }), true);

  // Bug 8: buildBlueprintCollectionDefaults includes non-hidden DB organizationId even without interface
  const sensorDb = {
    getRepository(name) {
      if (name === 'fields') {
        return {
          async find({ filter } = {}) {
            if (filter?.collectionName === 'latticeCustomSensors') {
              return [
                { collectionName: 'latticeCustomSensors', name: 'code', type: 'string', interface: 'input', uiSchema: { title: 'Code' } },
                { collectionName: 'latticeCustomSensors', name: 'organizationId', type: 'bigInt', uiSchema: { title: 'Org' } },
              ];
            }
            return [];
          },
        };
      }
      return { async find() { return []; } };
    },
  };
  const sensorDefaults = await buildBlueprintCollectionDefaults(['latticeCustomSensors'], sensorDb);
  const sensorGroups = sensorDefaults.collections?.latticeCustomSensors?.fieldGroups || [];
  assert.ok(sensorGroups.some((g) => Array.isArray(g.fields) && g.fields.some((f) => f === 'organizationId' || f?.field === 'organizationId')));

  const { store, byName } = makeRichSurfaceDbHarness();
  store.latticeConnectors.push({
    id: 55,
    organizationId: 'org-r3',
    connectorKey: 'erp-api',
    connectorType: 'http_api',
    baseUrl: 'https://erp.example.com/api',
    authType: 'api_key',
    encryptedSecretsJson: 'enc',
    active: true,
  });
  const wfTool = byName.get('dxos_configure_workflow');

  // Bug 5: /api/api dedup across relative paths, query suffixes, bare /api, and full config.url
  const savedEdgePaths = await wfTool.invoke({
    operation: 'saveAutomation',
    ruleKey: 'r3_challenger_http',
    name: 'Challenger HTTP Paths',
    triggerEventType: 'order.created',
    graphJson: {
      version: 2,
      nodes: [
        { id: 'trg_1', type: 'trigger.event', label: 'Trigger', config: { eventType: 'order.created' } },
        { id: 'http_rel', type: 'integration.http', label: 'Rel', config: { connectorKey: 'erp-api', method: 'GET', path: 'api/v1/orders' } },
        { id: 'http_qry', type: 'integration.http', label: 'Query', config: { connectorKey: 'erp-api', method: 'GET', path: '/api/api?foo=1' } },
        { id: 'http_bare', type: 'integration.http', label: 'Bare', config: { connectorKey: 'erp-api', method: 'GET', path: '/api' } },
        { id: 'http_url', type: 'integration.http', label: 'FullUrl', config: { connectorKey: 'erp-api', method: 'POST', url: 'https://erp.example.com/api/api/v1/orders/' } },
      ],
      edges: [
        { id: 'e1', source: 'trg_1', sourceHandle: 'main', target: 'http_rel', targetHandle: 'in' },
        { id: 'e2', source: 'http_rel', sourceHandle: 'main', target: 'http_qry', targetHandle: 'in' },
        { id: 'e3', source: 'http_qry', sourceHandle: 'main', target: 'http_bare', targetHandle: 'in' },
        { id: 'e4', source: 'http_bare', sourceHandle: 'main', target: 'http_url', targetHandle: 'in' },
      ],
    },
  });
  const nodesById = new Map(savedEdgePaths.rule.graphJson.nodes.map((n) => [n.id, n]));
  assert.equal(nodesById.get('http_rel').config.path, '/v1/orders');
  assert.equal(nodesById.get('http_qry').config.path, '/?foo=1');
  assert.equal(nodesById.get('http_bare').config.path, '/');
  assert.equal(nodesById.get('http_url').config.url, 'https://erp.example.com/api/v1/orders/');

  // Also check full URL /api/api?foo=1 standalone normalization
  const savedFullQuery = await wfTool.invoke({
    operation: 'saveAutomation',
    ruleKey: 'r3_challenger_http_qry',
    name: 'Challenger Full Query',
    triggerEventType: 'order.created',
    graphJson: {
      version: 2,
      nodes: [
        { id: 'trg_1', type: 'trigger.event', label: 'Trigger', config: { eventType: 'order.created' } },
        { id: 'http_full_qry', type: 'integration.http', label: 'FullQry', config: { connectorKey: 'erp-api', method: 'GET', url: 'https://erp.example.com/api/api?foo=1' } },
      ],
      edges: [{ id: 'e1', source: 'trg_1', sourceHandle: 'main', target: 'http_full_qry', targetHandle: 'in' }],
    },
  });
  assert.equal(savedFullQuery.rule.graphJson.nodes[1].config.url, 'https://erp.example.com/api?foo=1');

  // Bug 7: patchAutomation targetNode "step:0" on Graph v2 rule syncs both actionsJson[0] and graphJson.nodes
  const patchedStep0 = await wfTool.invoke({
    operation: 'patchAutomation',
    ruleKey: 'r3_challenger_http',
    targetNode: 'step:0',
    configPatch: { method: 'PUT' },
    apply: false,
  });
  assert.equal(patchedStep0.draftRule.actionsJson[0].method, 'PUT');
  assert.equal(patchedStep0.draftRule.graphJson.nodes.find((n) => n.id === 'http_rel').config.method, 'PUT');

  // Bug 6: workflowId/nodeId bigint safety & ruleKey fallback in updateNodeConfig/addNode/toggleWorkflow
  const updatedByKey = await wfTool.invoke({
    operation: 'updateNodeConfig',
    workflowId: 'r3_challenger_http',
    nodeId: 'http_rel',
    configPatch: { timeoutMs: 4500 },
  });
  assert.equal(updatedByKey.applied, true);
  assert.equal(updatedByKey.config.timeoutMs, 4500);
  const reloadedRule = store.latticeAutomationRules.find((r) => r.ruleKey === 'r3_challenger_http');
  assert.equal(reloadedRule.graphJson.nodes.find((n) => n.id === 'http_rel').config.timeoutMs, 4500);

  await assert.rejects(
    () => wfTool.invoke({ operation: 'updateNodeConfig', workflowId: '5; DROP TABLE users;--', nodeId: "1' OR '1'='1", config: { a: 1 } }),
    (err) => err?.status === 400 && /INVALID|REQUIRED/i.test(String(err?.code || '')),
  );
  await assert.rejects(
    () => wfTool.invoke({ operation: 'updateNodeConfig', workflowId: '5', nodeId: '99999999999999999999999999', config: { a: 1 } }),
    (err) => err?.status === 400 && /INVALID/i.test(String(err?.code || '')),
  );
  await assert.rejects(
    () => wfTool.invoke({ operation: 'addNode', workflowId: '5; DROP TABLE users;--', nodeType: 'create', config: { collection: 'orders' } }),
    (err) => err?.status === 400 && /INVALID|REQUIRED/i.test(String(err?.code || '')),
  );
  await assert.rejects(
    () => wfTool.invoke({ operation: 'toggleWorkflow', workflowId: '5; DROP TABLE users;--', enabled: false }),
    (err) => err?.status === 400 && /INVALID|REQUIRED/i.test(String(err?.code || '')),
  );
});

