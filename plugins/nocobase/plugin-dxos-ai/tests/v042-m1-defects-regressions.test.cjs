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

function makeM1Harness({ distinctFlowSurfaceAddBlock = false } = {}) {
  const emitter = new EventEmitter();
  const store = {
    collections: [],
    fields: [],
    roles: [],
    dataSourcesRoles: [],
    dataSourcesRolesResources: [],
    uiLayouts: [],
    desktopRoutes: [],
    desktopRoutesUiLayouts: [],
    rolesDesktopRoutes: [],
    flowModels: [],
    latticeAiProfiles: [],
    latticeAiAuditLogs: [],
    latticeDecisionTables: [],
    latticeAutomationRules: [],
    latticeUiSnapshots: [],
    latticeBuiltApps: [],
  };
  let seq = 100;
  const flowSurfaceCalls = [];
  const memFieldsByCol = new Map();
  const inMemoryCols = new Map();

  const matchFilter = (row, filter = {}) => {
    for (const [k, v] of Object.entries(filter || {})) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if ('$in' in v && !v.$in.includes(row[k])) return false;
        if ('$ne' in v && row[k] === v.$ne) return false;
      } else if (row[k] !== v) {
        return false;
      }
    }
    return true;
  };

  const makeRepo = (name) => {
    if (!Object.hasOwn(store, name)) store[name] = [];
    const list = store[name];
    return {
      find: async ({ filter = {}, limit = 200 } = {}) => list.filter((r) => matchFilter(r, filter)).slice(0, limit).map((r) => ({ ...r })),
      findOne: async ({ filter = {} } = {}) => {
        const hit = list.find((r) => matchFilter(r, filter));
        if (!hit) return null;
        const out = { ...hit };
        if (name === 'collections') {
          out.fields = store.fields.filter((f) => f.collectionName === hit.name).map((f) => ({ ...f }));
          out.load = async () => {};
        }
        return out;
      },
      count: async ({ filter = {} } = {}) => list.filter((r) => matchFilter(r, filter)).length,
      create: async ({ values }) => {
        const row = { id: ++seq, ...structuredClone(values) };
        if (name === 'collections' && Array.isArray(values?.fields)) {
          for (const f of values.fields) {
            store.fields.push({ id: ++seq, collectionName: row.name, ...structuredClone(f) });
          }
          const memMap = new Map();
          for (const f of values.fields) {
            memMap.set(f.name, { name: f.name, type: f.type, options: f.options ? structuredClone(f.options) : {} });
          }
          memFieldsByCol.set(row.name, memMap);
        }
        if (name === 'fields') {
          let memMap = memFieldsByCol.get(row.collectionName);
          if (!memMap) {
            memMap = new Map();
            memFieldsByCol.set(row.collectionName, memMap);
          }
          memMap.set(row.name, { name: row.name, type: row.type, options: row.options ? structuredClone(row.options) : {} });
        }
        list.push(row);
        if (name === 'collections') {
          return { ...row, load: async () => {} };
        }
        return { ...row };
      },
      update: async ({ filter = {}, filterByTk, values }) => {
        const eff = filterByTk !== undefined ? { id: filterByTk, ...filter } : filter;
        for (const row of list) {
          if (matchFilter(row, eff)) {
            Object.assign(row, structuredClone(values));
            if (name === 'fields' && values.validation === null && row.options) {
              delete row.options.validation;
            }
          }
        }
        return [1];
      },
      destroy: async ({ filter = {} } = {}) => {
        for (let i = list.length - 1; i >= 0; i -= 1) {
          if (matchFilter(list[i], filter)) list.splice(i, 1);
        }
      },
      findModelById: async (uid) => {
        const hit = store.flowModels.find((m) => m.uid === uid);
        return hit ? structuredClone(hit) : null;
      },
      findModelByParentId: async (parentId, opts = {}) => {
        const hit = store.flowModels.find((m) => m.parentId === parentId && (!opts?.subKey || m.subKey === opts.subKey));
        return hit ? structuredClone(hit) : null;
      },
      updateSingleNode: async ({ uid, props, stepParams }) => {
        const hit = store.flowModels.find((m) => m.uid === uid);
        if (hit) {
          if (props) hit.props = structuredClone(props);
          if (stepParams) hit.stepParams = structuredClone(stepParams);
        }
        return hit ? structuredClone(hit) : null;
      },
      upsertModel: async (model) => {
        const idx = store.flowModels.findIndex((m) => m.uid === model.uid);
        if (idx >= 0) store.flowModels[idx] = structuredClone(model);
        else store.flowModels.push(structuredClone(model));
        return structuredClone(model);
      },
    };
  };

  const db = {
    store,
    memFieldsByCol,
    rlsAttachedTables: new Set(),
    sequelize: {
      getDialect: () => 'sqlite',
      transaction: async (fn) => fn({ id: 'tx-m1' }),
      query: async () => [[], []],
    },
    on(evt, fn) { emitter.on(evt, fn); },
    off(evt, fn) { emitter.off(evt, fn); },
    async emitAsync(evt, ...args) {
      for (const fn of emitter.listeners(evt)) await fn(...args);
    },
    hasCollection: (n) => store.collections.some((c) => c.name === n) || inMemoryCols.has(n),
    getCollection: (n) => {
      if (!store.collections.some((c) => c.name === n) && !inMemoryCols.has(n)) return null;
      return {
        name: n,
        fields: memFieldsByCol.get(n) || new Map(),
        sync: async () => {},
      };
    },
    attachLatticeRlsPolicy: async (n) => {
      db.rlsAttachedTables.add(n);
      return { applied: true };
    },
    getRepository: (name) => makeRepo(name),
  };

  const flowSurfaceActionsMap = new Map();
  flowSurfaceActionsMap.set('applyBlueprint', {
    handler: async (subCtx) => {
      const bp = subCtx.action.params.values;
      flowSurfaceCalls.push({ actionName: 'applyBlueprint', values: structuredClone(bp) });
      const group = { id: ++seq, title: bp.navigation.group.title, type: 'group', parentId: null };
      const pageUid = `pg-${seq}`;
      const page = { id: ++seq, title: bp.navigation.item.title, type: 'flowPage', parentId: group.id, schemaUid: pageUid };
      const tabUid = `tab-${seq}`;
      const tab = { id: ++seq, title: bp.tabs[0].title, type: 'tabs', parentId: page.id, schemaUid: tabUid };
      store.desktopRoutes.push(group, page, tab);
      for (const rid of [group.id, page.id, tab.id]) {
        store.desktopRoutesUiLayouts.push({ desktopRouteId: rid, uiLayoutUid: bp.navigation.layoutUid });
      }
      const gridUid = `grid-${pageUid}`;
      const tblBlock = bp.tabs?.[0]?.blocks?.[0];
      const tblUid = `tbl-${pageUid}`;
      store.flowModels.push({
        uid: gridUid,
        use: 'BlockGridModel',
        parentId: tabUid,
        subKey: 'grid',
        props: { rows: { row1: [[tblUid]] }, sizes: { row1: [24] }, rowOrder: ['row1'] },
        stepParams: {},
      });
      store.flowModels.push({
        uid: tblUid,
        use: 'TableBlockModel',
        parentId: gridUid,
        subKey: 'items',
        subType: 'array',
        props: {},
        stepParams: {
          resourceSettings: {
            init: {
              dataSourceKey: 'main',
              collectionName: tblBlock?.collection || 'latticeServiceTickets',
            },
          },
          cardSettings: {
            titleDescription: { title: tblBlock?.title || bp.page?.title || 'Table' },
          },
        },
      });
      subCtx.body = { data: { pageId: pageUid } };
    },
  });

  if (distinctFlowSurfaceAddBlock) {
    flowSurfaceActionsMap.set('addBlock', {
      handler: async (subCtx) => {
        const values = subCtx.action.params.values;
        flowSurfaceCalls.push({ actionName: 'addBlock', values: structuredClone(values) });
        const typeToModel = {
          table: 'TableBlockModel',
          createForm: 'CreateFormModel',
          editForm: 'EditFormModel',
          details: 'DetailsBlockModel',
          filterForm: 'FilterFormModel',
          kanban: 'KanbanBlockModel',
          chart: 'ChartBlockModel',
          calendar: 'CalendarBlockModel',
          list: 'ListBlockModel',
          gridCard: 'GridCardBlockModel',
          markdown: 'MarkdownBlockModel',
          actionPanel: 'ActionPanelBlockModel',
        };
        const modelUse = typeToModel[values.type] || values.type;
        const newUid = `fs-blk-${++seq}`;
        store.flowModels.push({
          uid: newUid,
          use: modelUse,
          parentId: values.target?.uid,
          subKey: 'items',
          subType: 'array',
          props: {},
          stepParams: {
            ...(values.resource ? { resourceSettings: { init: { dataSourceKey: values.resource.dataSourceKey, collectionName: values.resource.collectionName } } } : {}),
            ...(values.title ? { cardSettings: { titleDescription: { title: values.title } } } : {}),
          },
        });
        const grid = store.flowModels.find((m) => m.uid === values.target?.uid);
        if (grid) {
          const rk = `r_${seq}`;
          grid.props.rows = { ...(grid.props.rows || {}), [rk]: [[newUid]] };
          grid.props.sizes = { ...(grid.props.sizes || {}), [rk]: [24] };
          grid.props.rowOrder = [...(grid.props.rowOrder || []), rk];
        }
        subCtx.body = { data: { uid: newUid } };
      },
    });
  }

  const flowSurfacesRes = distinctFlowSurfaceAddBlock
    ? { actions: flowSurfaceActionsMap }
    : {
        actions: {
          get: () => ({
            handler: flowSurfaceActionsMap.get('applyBlueprint').handler,
          }),
        },
      };

  const latticePortalsRes = {
    actions: {
      get: () => ({
        handler: async (subCtx) => {
          const v = subCtx.action.params.values;
          const uid = v.uid || `ldx-portal-${v.slug}`;
          if (!store.uiLayouts.some((l) => l.uid === uid)) {
            store.uiLayouts.push({ uid, title: v.title, routePath: `/p/${v.slug}`, enabled: true });
          }
          subCtx.body = { data: { uid } };
        },
      }),
    },
  };

  const resources = new Map([
    ['flowSurfaces', flowSurfacesRes],
    ['latticePortals', latticePortalsRes],
  ]);

  const ctx = {
    db,
    state: { currentUser: { id: 1, username: 'admin' }, currentRole: 'root', currentRoles: ['root'] },
    auth: { user: { id: 1, username: 'admin' } },
    app: {
      db,
      resourceManager: {
        isDefined: (n) => resources.has(n),
        getResource: (n) => resources.get(n) || null,
      },
    },
  };

  const actor = { userId: 1, username: 'admin', organizationId: 'org-m1', isAdmin: true, isRoot: true, roleNames: ['root'] };
  return { db, ctx, store, actor, flowSurfaceCalls };
}

test('RED Defect #1A: ORCHESTRATOR_ALLOWED_BLOCKS & ALLOWED_BLOCK_MODELS reject unregistered aliases and accept NocoBase v2.2.50 FlowModels', () => {
  const { ORCHESTRATOR_ALLOWED_BLOCKS } = require('../src/server/app-builder-orchestrator');
  const { ALLOWED_BLOCK_MODELS } = require('../src/server/ai-tools-core');

  const invalidClasses = ['NativeFormBlock', 'NativeTableBlock', 'NativeDetailsBlock', 'ActionPanelModel'];
  const rawSurfaceKeys = ['table', 'createForm', 'editForm', 'details', 'filterForm', 'kanban', 'chart', 'calendar', 'list', 'gridCard', 'markdown', 'actionPanel'];
  const validNocoBaseModels = [
    'TableBlockModel', 'CreateFormModel', 'EditFormModel', 'DetailsBlockModel',
    'FilterFormModel', 'KanbanBlockModel', 'ChartBlockModel', 'CalendarBlockModel',
    'ListBlockModel', 'GridCardBlockModel', 'MarkdownBlockModel', 'ActionPanelBlockModel',
  ];

  for (const bad of [...invalidClasses, ...rawSurfaceKeys]) {
    assert.equal(ORCHESTRATOR_ALLOWED_BLOCKS.has(bad), false, `ORCHESTRATOR_ALLOWED_BLOCKS must reject "${bad}"`);
  }
  for (const good of validNocoBaseModels) {
    assert.equal(ORCHESTRATOR_ALLOWED_BLOCKS.has(good), true, `ORCHESTRATOR_ALLOWED_BLOCKS must accept "${good}"`);
    assert.equal(ALLOWED_BLOCK_MODELS.includes(good), true, `ALLOWED_BLOCK_MODELS must include "${good}"`);
  }
  for (const legacy of ['NativeFormBlock', 'NativeTableBlock', 'NativeDetailsBlock']) {
    assert.equal(ALLOWED_BLOCK_MODELS.includes(legacy), false, `ALLOWED_BLOCK_MODELS must not expose "${legacy}"`);
  }
  for (const key of rawSurfaceKeys) {
    assert.equal(ALLOWED_BLOCK_MODELS.includes(key), true, `ALLOWED_BLOCK_MODELS must keep flowSurfaces key "${key}"`);
  }
});

test('RED Defect #1B: verifyEnterpriseApp rejects NativeFormBlock, raw surface keys, and collection FlowModels missing resourceSettings.init', async () => {
  const { orchestrateEnterpriseAppBuild, verifyEnterpriseApp } = require('../src/server/app-builder-orchestrator');
  const { db, ctx, store, actor } = makeM1Harness();

  await orchestrateEnterpriseAppBuild(ctx, db, actor, {
    portalSlug: 'warranty-check',
    pageTitle: 'Bảo hành',
    roleName: 'ldx_warranty_mgr',
    collectionName: 'latticeCustomWarranties',
    fields: [{ name: 'serialNo', type: 'string', title: 'Số serial' }],
  });

  const grid = store.flowModels.find((m) => m.use === 'BlockGridModel');
  assert.ok(grid);
  const injectGridBlock = (uid) => {
    grid.props.rows.row2 = [[uid]];
    if (!grid.props.rowOrder.includes('row2')) grid.props.rowOrder.push('row2');
    if (grid.stepParams?.gridSettings?.grid) {
      grid.stepParams.gridSettings.grid.rows.row2 = [[uid]];
      if (!grid.stepParams.gridSettings.grid.rowOrder.includes('row2')) grid.stepParams.gridSettings.grid.rowOrder.push('row2');
    }
  };

  // Case 1: NativeFormBlock
  store.flowModels.push({ uid: 'bad-native-form', use: 'NativeFormBlock', parentId: grid.uid, props: {}, stepParams: {} });
  injectGridBlock('bad-native-form');
  let ver = await verifyEnterpriseApp(ctx, db, actor, { portalSlug: 'warranty-check', pageTitle: 'Bảo hành' });
  assert.equal(ver.checks.find((c) => c.id === 'portal_ui_routes')?.ok, false, 'Must fail on NativeFormBlock');

  // Case 2: raw 'table' key
  store.flowModels = store.flowModels.filter((m) => m.uid !== 'bad-native-form');
  store.flowModels.push({ uid: 'bad-raw-table', use: 'table', parentId: grid.uid, props: {}, stepParams: {} });
  injectGridBlock('bad-raw-table');
  ver = await verifyEnterpriseApp(ctx, db, actor, { portalSlug: 'warranty-check', pageTitle: 'Bảo hành' });
  assert.equal(ver.checks.find((c) => c.id === 'portal_ui_routes')?.ok, false, 'Must fail on raw "table" use');

  // Case 3: TableBlockModel missing stepParams.resourceSettings.init
  store.flowModels = store.flowModels.filter((m) => m.uid !== 'bad-raw-table');
  store.flowModels.push({ uid: 'bad-no-res-tbl', use: 'TableBlockModel', parentId: grid.uid, props: {}, stepParams: {} });
  injectGridBlock('bad-no-res-tbl');
  ver = await verifyEnterpriseApp(ctx, db, actor, { portalSlug: 'warranty-check', pageTitle: 'Bảo hành' });
  const portalCheck = ver.checks.find((c) => c.id === 'portal_ui_routes');
  assert.equal(portalCheck?.ok, false, 'Must fail when TableBlockModel lacks resourceSettings.init');
  assert.match(String(portalCheck?.detail || ''), /resourceSettings|collectionName|dataSourceKey/i);
});

test('RED Defect #1C: ensurePortalAndBlocks, addBlock & composePageBlueprint emit registered FlowModels with resourceSettings.init (both flowSurfaces:addBlock and fallback upsertModel)', async () => {
  const { orchestrateEnterpriseAppBuild } = require('../src/server/app-builder-orchestrator');
  const { createDxosTools } = require('../src/server/ai-tools-core');

  // Part 1: distinct flowSurfaces:addBlock handler available
  const h1 = makeM1Harness({ distinctFlowSurfaceAddBlock: true });
  await orchestrateEnterpriseAppBuild(h1.ctx, h1.db, h1.actor, {
    portalSlug: 'ricewine-fs',
    pageTitle: 'Rượu nếp',
    roleName: 'ldx_ricewine_ops',
    collectionName: 'latticeCustomRiceWine',
    fields: [{ name: 'batchCode', type: 'string', title: 'Mã mẻ' }],
    blocks: [
      { blockUse: 'CreateFormModel', title: 'Tạo mẻ mới' },
      { blockUse: 'table', title: 'Danh sách mẻ' },
    ],
  });
  assert.ok(h1.flowSurfaceCalls.some((c) => c.actionName === 'addBlock' && c.values.type === 'createForm' && c.values.resourceInit?.collectionName === 'latticeCustomRiceWine' && !c.values.resource?.binding));
  assert.equal(h1.store.flowModels.some((m) => ['NativeFormBlock', 'createForm', 'table', 'ActionPanelModel'].includes(m.use)), false);

  // Part 2: fallback upsertModel when flowSurfaces lacks addBlock
  const h2 = makeM1Harness({ distinctFlowSurfaceAddBlock: false });
  await orchestrateEnterpriseAppBuild(h2.ctx, h2.db, h2.actor, {
    portalSlug: 'ricewine-fb',
    pageTitle: 'Rượu nếp Fallback',
    roleName: 'ldx_ricewine_fb',
    collectionName: 'latticeCustomRiceWineFb',
    fields: [{ name: 'batchCode', type: 'string', title: 'Mã mẻ' }],
    blocks: [
      { blockUse: 'CreateFormModel', title: 'Tạo mẻ Fallback' },
      { blockUse: 'ActionPanelBlockModel', title: 'Thanh tác vụ' },
    ],
  });
  const formModel = h2.store.flowModels.find((m) => m.use === 'CreateFormModel');
  assert.ok(formModel, 'Must persist canonical CreateFormModel on fallback');
  assert.deepEqual(formModel.stepParams?.resourceSettings?.init, { dataSourceKey: 'main', collectionName: 'latticeCustomRiceWineFb' });
  assert.equal(formModel.stepParams?.cardSettings?.titleDescription?.title, 'Tạo mẻ Fallback');
  assert.ok(h2.store.flowModels.some((m) => m.use === 'ActionPanelBlockModel'));

  // Part 3: addBlock & composePageBlueprint via dxos_compose_page_blocks
  const tools = createDxosTools();
  const composeTool = tools.find((t) => t.definition.name === 'dxos_compose_page_blocks');
  await composeTool.invoke({ ...h1.ctx, db: h1.db }, {
    action: 'addBlock',
    portalSlug: 'ricewine-fs',
    pageTitle: 'Rượu nếp',
    blockUse: 'TableBlockModel',
    collection: 'latticeCustomRiceWine',
    title: 'Bảng Mẻ Rượu',
  });
  assert.ok(h1.flowSurfaceCalls.some((c) => c.actionName === 'addBlock' && c.values.type === 'table' && c.values.resourceInit?.collectionName === 'latticeCustomRiceWine' && !c.values.resource?.binding));

  await composeTool.invoke({ ...h2.ctx, db: h2.db }, {
    action: 'composePageBlueprint',
    portalSlug: 'ricewine-fb',
    title: 'Trang Tạo Bảo Hành',
    collection: 'latticeCustomRiceWineFb',
    dxosBlocks: [
      { blockUse: 'CreateFormModel', title: 'Form Bảo hành Mới', config: { collection: 'latticeCustomRiceWineFb' } },
    ],
  });
  const bpForm = h2.store.flowModels.find((m) => m.use === 'CreateFormModel' && m.stepParams?.cardSettings?.titleDescription?.title === 'Form Bảo hành Mới');
  assert.ok(bpForm, 'composePageBlueprint must emit canonical CreateFormModel with cardSettings & resourceSettings.init');
  assert.deepEqual(bpForm.stepParams?.resourceSettings?.init, { dataSourceKey: 'main', collectionName: 'latticeCustomRiceWineFb' });
});

test('RED Defect #2: All AI Builder, Extend Schema & Planner/ER Graph paths store validation ONLY in uiSchema[x-validation] and clear legacy non-Joi validation', async () => {
  const { orchestrateEnterpriseAppBuild, planEnterpriseApp } = require('../src/server/app-builder-orchestrator');
  const { createDxosTools } = require('../src/server/ai-tools-core');
  const { buildErGraph } = require('../src/server/app-builder-planner');
  const { deriveErGraphFromSpec } = require('../src/client/er-graph-panel');
  const { db, ctx, store, actor } = makeM1Harness();

  // Seed legacy field with non-Joi options.validation on an existing collection
  store.collections.push({ id: 1, name: 'latticeCustomVendors', title: 'Vendors' });
  store.fields.push({
    id: 2,
    collectionName: 'latticeCustomVendors',
    name: 'vendorCode',
    type: 'string',
    validation: { required: true },
    options: { validation: { required: true } },
    uiSchema: { type: 'string', title: 'Mã NCC' },
  });
  db.memFieldsByCol.set('latticeCustomVendors', new Map([
    ['vendorCode', { name: 'vendorCode', type: 'string', options: { validation: { required: true } } }],
  ]));

  await orchestrateEnterpriseAppBuild(ctx, db, actor, {
    portalSlug: 'joi-safe-portal',
    pageTitle: 'Joi Safe',
    roleName: 'ldx_joi_safe',
    collections: [
      {
        collectionName: 'latticeCustomVendors',
        collectionTitle: 'Vendors',
        fields: [
          { name: 'vendorCode', type: 'string', required: true, validation: { required: true, pattern: '^V-[0-9]{3}$' } },
        ],
      },
      {
        collectionName: 'latticeCustomInvoices',
        collectionTitle: 'Invoices',
        fields: [
          { name: 'qty', type: 'integer', validation: { required: true, min: 1, max: 500 } },
          { name: 'unitPrice', type: 'float' },
          { name: 'total', type: 'formula', formulaExpression: 'qty * unitPrice', formulaReturnType: 'float', validation: { min: 1 } },
          { name: 'vendor', type: 'belongsTo', target: 'latticeCustomVendors', required: true },
        ],
      },
    ],
  });

  // Verify NO non-Joi validation in stored fields or options.validation
  for (const f of store.fields) {
    if (f.validation != null && typeof f.validation === 'object') {
      assert.equal(typeof f.validation.type, 'string', `Field ${f.collectionName}.${f.name} must not persist non-Joi f.validation`);
    }
    if (f.options?.validation != null && typeof f.options.validation === 'object') {
      assert.equal(typeof f.options.validation.type, 'string', `Field ${f.collectionName}.${f.name} must not persist non-Joi f.options.validation`);
    }
  }
  const qtyField = store.fields.find((f) => f.collectionName === 'latticeCustomInvoices' && f.name === 'qty');
  assert.deepEqual(qtyField.uiSchema['x-validation'], { required: true, min: 1, max: 500 });
  const totalField = store.fields.find((f) => f.collectionName === 'latticeCustomInvoices' && f.name === 'total');
  assert.deepEqual(totalField.uiSchema['x-validation'], { min: 1 });
  const vendorRelField = store.fields.find((f) => f.collectionName === 'latticeCustomInvoices' && f.name === 'vendor');
  assert.deepEqual(vendorRelField.uiSchema['x-validation'], { required: true });

  // Legacy in-memory options.validation must be cleaned
  const memVendorCode = db.memFieldsByCol.get('latticeCustomVendors')?.get('vendorCode');
  assert.equal(memVendorCode?.options?.validation, undefined);
  const storedVendorCode = store.fields.find((f) => f.collectionName === 'latticeCustomVendors' && f.name === 'vendorCode');
  assert.equal(storedVendorCode.validation == null, true);
  assert.equal(storedVendorCode.options?.validation, undefined);
  assert.deepEqual(storedVendorCode.uiSchema['x-validation'], { required: true, pattern: '^V-[0-9]{3}$' });

  // dxos_extend_collection_schema createCollection, addFields, updateFieldMeta
  const tools = createDxosTools();
  const extendTool = tools.find((t) => t.definition.name === 'dxos_extend_collection_schema');
  await extendTool.invoke({ ...ctx, db }, {
    operation: 'createCollection',
    collectionName: 'latticeCustomWarrantyClaims',
    title: 'Warranty Claims',
    fields: [
      { name: 'claimCode', type: 'string', required: true, validation: { required: true, pattern: '^WC-[0-9]+$' } },
    ],
  });
  await extendTool.invoke({ ...ctx, db }, {
    operation: 'addFields',
    collectionName: 'latticeCustomWarrantyClaims',
    fields: [
      { name: 'severityScore', type: 'integer', validation: { min: 1, max: 10 } },
    ],
  });
  for (const f of store.fields.filter((x) => x.collectionName === 'latticeCustomWarrantyClaims')) {
    assert.equal(f.validation, undefined, `extend_schema field ${f.name} must not set f.validation`);
    assert.equal(f.options?.validation, undefined, `extend_schema field ${f.name} must not set f.options.validation`);
  }
  const sevField = store.fields.find((f) => f.collectionName === 'latticeCustomWarrantyClaims' && f.name === 'severityScore');
  assert.deepEqual(sevField.uiSchema['x-validation'], { min: 1, max: 10 });

  // Planner / ER Graph fallback to uiSchema['x-validation']
  const plan = await planEnterpriseApp(ctx, db, actor, {
    collectionName: 'latticeCustomPlanTest',
    fields: [{ name: 'amount', type: 'float', validation: { required: true, min: 10 } }],
  });
  assert.deepEqual(plan.plan.collections[0].fields[0].validation, { required: true, min: 10 });
  const erDirect = buildErGraph([{
    collectionName: 'latticeCustomErDirect',
    collectionTitle: 'ER Direct',
    normalizedFields: [{ name: 'score', type: 'integer', uiSchema: { title: 'Score', 'x-validation': { required: true, unique: true, min: 1 } } }],
  }]);
  assert.equal(erDirect.nodes[0].fields[0].required, true);
  assert.equal(erDirect.nodes[0].fields[0].unique, true);
  assert.deepEqual(erDirect.nodes[0].fields[0].validation, { required: true, unique: true, min: 1 });

  const erClient = deriveErGraphFromSpec({
    collectionName: 'latticeCustomErClient',
    fields: [{ name: 'score', type: 'integer', uiSchema: { title: 'Score', 'x-validation': { required: true, unique: true, min: 1 } } }],
  });
  assert.equal(erClient.nodes[0].fields[0].required, true);
  assert.equal(erClient.nodes[0].fields[0].unique, true);
  assert.deepEqual(erClient.nodes[0].fields[0].validation, { required: true, unique: true, min: 1 });
});

test('RED Defect #8 (Server): addBlock, composePageBlueprint & ensurePortalAndBlocks synthesize collection-targeted metricsJson when DxosKpiMetricBlockModel omits metricsJson', async () => {
  const { orchestrateEnterpriseAppBuild } = require('../src/server/app-builder-orchestrator');
  const { createDxosTools } = require('../src/server/ai-tools-core');
  const { db, ctx, store, actor } = makeM1Harness();

  await orchestrateEnterpriseAppBuild(ctx, db, actor, {
    portalSlug: 'kpi-server-test',
    pageTitle: 'KPI Server Test',
    roleName: 'ldx_kpi_tester',
    collectionName: 'latticeCustomWarranty',
    fields: [{ name: 'serial', type: 'string' }],
    blocks: [
      { blockUse: 'DxosKpiMetricBlockModel', title: 'KPI Bảo hành', collection: 'latticeCustomWarranty' },
    ],
  });

  const orchKpi = store.flowModels.find((m) => m.use === 'DxosKpiMetricBlockModel');
  assert.ok(orchKpi);
  const orchMetrics = JSON.parse(orchKpi.props.metricsJson || '[]');
  assert.ok(orchMetrics.length >= 1, 'Orchestrator must synthesize metricsJson for collection');
  assert.ok(orchMetrics.every((m) => m.collection === 'latticeCustomWarranty'), 'All synthesized KPI metrics must target latticeCustomWarranty');

  const tools = createDxosTools();
  const composeTool = tools.find((t) => t.definition.name === 'dxos_compose_page_blocks');

  const added = await composeTool.invoke({ ...ctx, db }, {
    action: 'addBlock',
    portalSlug: 'kpi-server-test',
    pageTitle: 'KPI Server Test',
    blockUse: 'DxosKpiMetricBlockModel',
    collection: 'latticeCustomRiceWine',
    title: 'KPI Rượu nếp',
  });
  const addKpi = store.flowModels.find((m) => m.uid === added.blockUid);
  const addMetrics = JSON.parse(addKpi.props.metricsJson || '[]');
  assert.ok(addMetrics.length >= 1);
  assert.ok(addMetrics.every((m) => m.collection === 'latticeCustomRiceWine'));

  const composed = await composeTool.invoke({ ...ctx, db }, {
    action: 'composePageBlueprint',
    portalSlug: 'kpi-server-test',
    title: 'Trang KPI Blueprint',
    collection: 'latticeCustomOrders',
    dxosBlocks: [
      { blockUse: 'DxosKpiMetricBlockModel', title: 'KPI Đơn hàng', config: { columns: 3 } },
    ],
  });
  const bpKpi = store.flowModels.find((m) => m.uid === composed.attachedDxosBlocks[0].uid);
  const bpMetrics = JSON.parse(bpKpi.props.metricsJson || '[]');
  assert.ok(bpMetrics.length >= 1);
  assert.ok(bpMetrics.every((m) => m.collection === 'latticeCustomOrders'));
});

test('RED R3 Sample Record & Verification Readiness: orchestrateEnterpriseAppBuild idempotently seeds valid sample records and verifyEnterpriseApp checks sample_record_readiness & Joi safety', async () => {
  const { orchestrateEnterpriseAppBuild, verifyEnterpriseApp } = require('../src/server/app-builder-orchestrator');
  const { db, ctx, store, actor } = makeM1Harness();

  const built = await orchestrateEnterpriseAppBuild(ctx, db, actor, {
    portalSlug: 'sample-ready',
    pageTitle: 'Sample Ready',
    roleName: 'ldx_sample_mgr',
    requireSampleRecord: true,
    collections: [
      {
        collectionName: 'latticeCustomSampleParents',
        collectionTitle: 'Parents',
        fields: [
          { name: 'parentCode', type: 'string', validation: { required: true } },
        ],
      },
      {
        collectionName: 'latticeCustomSampleOrders',
        collectionTitle: 'Sample Orders',
        fields: [
          { name: 'parent', type: 'belongsTo', target: 'latticeCustomSampleParents', required: true },
          { name: 'qty', type: 'integer', validation: { required: true, min: 5, max: 20 } },
          { name: 'grade', type: 'enum', enumValues: ['A', 'B'] },
          { name: 'sku', type: 'string', validation: { pattern: '^SKU-[0-9]{4}$' } },
        ],
      },
    ],
  });

  assert.equal(built.ok, true, `Build must succeed with sample record readiness, got ${JSON.stringify(built.verification?.failedChecks)}`);
  assert.ok(built.sampleData?.seededCount >= 1);
  assert.equal(store.latticeCustomSampleParents.length, 1);
  assert.equal(store.latticeCustomSampleOrders.length, 1);
  const row = store.latticeCustomSampleOrders[0];
  assert.equal(row.organizationId, 'org-m1');
  assert.ok(row.qty >= 5 && row.qty <= 20, `qty=${row.qty} must satisfy x-validation min/max`);
  assert.ok(['A', 'B'].includes(row.grade));
  assert.equal(row.parentId, store.latticeCustomSampleParents[0].id);

  // Idempotency: re-running build does not duplicate records
  await orchestrateEnterpriseAppBuild(ctx, db, actor, {
    portalSlug: 'sample-ready',
    pageTitle: 'Sample Ready',
    roleName: 'ldx_sample_mgr',
    collections: [
      { collectionName: 'latticeCustomSampleParents', fields: [{ name: 'parentCode', type: 'string' }] },
      { collectionName: 'latticeCustomSampleOrders', fields: [{ name: 'qty', type: 'integer', validation: { min: 5, max: 20 } }] },
    ],
  });
  assert.equal(store.latticeCustomSampleOrders.length, 1, 'Re-build must not duplicate existing sample record');

  // Empty collection fails verifyEnterpriseApp when requireSampleRecord: true, and non-Joi field validation fails readiness
  store.latticeCustomSampleOrders.length = 0;
  let ver = await verifyEnterpriseApp(ctx, db, actor, {
    collectionName: 'latticeCustomSampleOrders',
    portalSlug: 'sample-ready',
    pageTitle: 'Sample Ready',
    requireSampleRecord: true,
  });
  const sampleCheck = ver.checks.find((c) => c.id === 'sample_record_readiness');
  assert.equal(sampleCheck?.ok, false);
  assert.equal(sampleCheck?.repairAction, 'seed_sample_record');

  // Inject legacy non-Joi validation on a stored field -> verification must fail
  store.latticeCustomSampleOrders.push({ id: 99, organizationId: 'org-m1', code: 'S-1', name: 'Sample', status: 'draft' });
  store.fields.push({ id: 999, collectionName: 'latticeCustomSampleOrders', name: 'badLegacy', type: 'string', options: { validation: { required: true } } });
  ver = await verifyEnterpriseApp(ctx, db, actor, {
    collectionName: 'latticeCustomSampleOrders',
    portalSlug: 'sample-ready',
    pageTitle: 'Sample Ready',
  });
  assert.equal(ver.checks.find((c) => c.id === 'sample_record_readiness')?.ok, false, 'Must detect non-Joi field.options.validation');
});

test('RED M1 Iter2 (1 & 10): synthesizeStringFromSimplePattern fails closed without richSchema and handles negated [^...] char classes', async () => {
  const orch = require('../src/server/app-builder-orchestrator');
  const richSchema = require('../../plugin-dxos-studio/src/server/rich-schema');
  assert.equal(typeof orch.synthesizeStringFromSimplePattern, 'function');

  // Item 1: fail closed when richSchema / validateSafeRegexPattern is absent (no raw new RegExp fallback)
  assert.equal(orch.synthesizeStringFromSimplePattern('^SKU-[0-9]{4}$', null), null);
  assert.equal(orch.synthesizeStringFromSimplePattern(`${'a+'.repeat(26)}Z`, null), null);

  // Item 10: negated character classes [^...]
  const noUpper = orch.synthesizeStringFromSimplePattern('^[^A-Z]{3}$', richSchema);
  assert.ok(noUpper && /^[^A-Z]{3}$/.test(noUpper), `Expected 3 non-uppercase chars, got ${noUpper}`);

  const noDigits = orch.synthesizeStringFromSimplePattern('^[^0-9]{2}$', richSchema);
  assert.ok(noDigits && /^[^0-9]{2}$/.test(noDigits), `Expected 2 non-digit chars, got ${noDigits}`);

  const noLower = orch.synthesizeStringFromSimplePattern('^[^a-z]{2}$', richSchema);
  assert.ok(noLower && /^[^a-z]{2}$/.test(noLower), `Expected 2 non-lowercase chars, got ${noLower}`);

  // End-to-end with rich-schema validation hooks active
  const { db, ctx, store, actor } = makeM1Harness();
  const baseGetRepo = db.getRepository.bind(db);
  db.getRepository = (repoName) => {
    const repo = baseGetRepo(repoName);
    if (!repoName.startsWith('latticeCustom')) return repo;
    const origCreate = repo.create.bind(repo);
    return {
      ...repo,
      create: async (opts) => {
        const vals = structuredClone(opts?.values || {});
        const hookOpts = { context: {} };
        await db.emitAsync(`${repoName}.beforeValidate`, vals, hookOpts);
        await db.emitAsync(`${repoName}.beforeSave`, vals, hookOpts);
        return origCreate({ ...opts, values: vals });
      },
    };
  };

  const built = await orch.orchestrateEnterpriseAppBuild(ctx, db, actor, {
    portalSlug: 'neg-pat-ready',
    pageTitle: 'Neg Pat',
    roleName: 'ldx_negpat_mgr',
    requireSampleRecord: true,
    collections: [
      {
        collectionName: 'latticeCustomNegPat',
        collectionTitle: 'Neg Pattern',
        fields: [
          { name: 'noUpper', type: 'string', validation: { required: true, pattern: '^[^A-Z]{3}$' } },
        ],
      },
    ],
  });
  assert.equal(built.ok, true, `Expected build with ^[^A-Z]{3}$ to succeed, got ${JSON.stringify(built.verification?.failedChecks)}`);
  assert.equal(store.latticeCustomNegPat.length, 1);
  assert.match(store.latticeCustomNegPat[0].noUpper, /^[^A-Z]{3}$/);
});

test('RED M1 Iter2 (2): resolveBlockSurfaceInfo ignores prototype keys (toString, constructor, __proto__)', () => {
  const { resolveBlockSurfaceInfo } = require('../src/server/ai-builder-schema');
  assert.equal(typeof resolveBlockSurfaceInfo, 'function');
  assert.equal(resolveBlockSurfaceInfo('toString'), null);
  assert.equal(resolveBlockSurfaceInfo('constructor'), null);
  assert.equal(resolveBlockSurfaceInfo('__proto__'), null);
  assert.equal(resolveBlockSurfaceInfo('valueOf'), null);
  assert.deepEqual(resolveBlockSurfaceInfo('TableBlockModel'), {
    serviceType: 'table',
    modelUse: 'TableBlockModel',
    requiresResource: true,
  });
});

test('RED M1 Iter2 (3): repair_portal_ui / ensurePortalAndBlocks upgrades non-collection legacy aliases (ActionPanelModel, markdown)', async () => {
  const { ensurePortalAndBlocks, verifyEnterpriseApp } = require('../src/server/app-builder-orchestrator');
  const { db, ctx, store, actor } = makeM1Harness();

  await ensurePortalAndBlocks(ctx, db, actor, {
    portalSlug: 'noncol-heal',
    pageTitle: 'NonCol Heal',
    roleName: 'ldx_noncol_mgr',
    collectionName: 'latticeCustomNonColHeal',
    blocks: [{ blockUse: 'TableBlockModel', title: 'Main Table' }],
  });

  const grid = store.flowModels.find((m) => m.use === 'BlockGridModel');
  store.flowModels.push(
    { uid: 'legacy-act-1', use: 'ActionPanelModel', parentId: grid.uid, subKey: 'items', subType: 'array', props: {}, stepParams: {} },
    { uid: 'legacy-md-1', use: 'markdown', parentId: grid.uid, subKey: 'items', subType: 'array', props: {}, stepParams: {} },
  );
  grid.props.rows.r_leg = [['legacy-act-1'], ['legacy-md-1']];
  grid.props.sizes.r_leg = [12, 12];
  grid.props.rowOrder.push('r_leg');

  let ver = await verifyEnterpriseApp(ctx, db, actor, {
    portalSlug: 'noncol-heal',
    pageTitle: 'NonCol Heal',
    collectionName: 'latticeCustomNonColHeal',
    roleName: 'ldx_noncol_mgr',
  });
  assert.equal(ver.checks.find((c) => c.id === 'portal_ui_routes')?.ok, false);

  await ensurePortalAndBlocks(ctx, db, actor, {
    portalSlug: 'noncol-heal',
    pageTitle: 'NonCol Heal',
    roleName: 'ldx_noncol_mgr',
    collectionName: 'latticeCustomNonColHeal',
    blocks: [{ blockUse: 'TableBlockModel', title: 'Main Table' }],
  });

  assert.equal(store.flowModels.find((m) => m.uid === 'legacy-act-1')?.use, 'ActionPanelBlockModel');
  assert.equal(store.flowModels.find((m) => m.uid === 'legacy-md-1')?.use, 'MarkdownBlockModel');
  ver = await verifyEnterpriseApp(ctx, db, actor, {
    portalSlug: 'noncol-heal',
    pageTitle: 'NonCol Heal',
    collectionName: 'latticeCustomNonColHeal',
    roleName: 'ldx_noncol_mgr',
  });
  assert.equal(ver.checks.find((c) => c.id === 'portal_ui_routes')?.ok, true);
});

test('RED M1 Iter2 (4): whitespace collection/collectionName never short-circuits fallbacks or persists blank resourceSettings.init', async () => {
  const { ensurePortalAndBlocks } = require('../src/server/app-builder-orchestrator');
  const { createDxosTools } = require('../src/server/ai-tools-core');
  const { db, ctx, store, actor } = makeM1Harness();

  await ensurePortalAndBlocks(ctx, db, actor, {
    portalSlug: 'ws-col',
    pageTitle: 'WS Col',
    roleName: 'ldx_wscol_mgr',
    collectionName: 'latticeCustomWsMain',
    blocks: [
      { blockUse: 'TableBlockModel', title: 'Table WS', config: { collection: '   ' } },
    ],
  });

  const tables = store.flowModels.filter((m) => m.use === 'TableBlockModel');
  assert.ok(tables.length >= 1);
  for (const t of tables) {
    assert.equal(t.stepParams?.resourceSettings?.init?.collectionName, 'latticeCustomWsMain');
  }

  // Corrupt existing table block with whitespace collectionName -> ensurePortalAndBlocks heals without duplicating
  tables[0].stepParams.resourceSettings.init.collectionName = '   ';
  const countBefore = store.flowModels.filter((m) => m.use === 'TableBlockModel').length;
  await ensurePortalAndBlocks(ctx, db, actor, {
    portalSlug: 'ws-col',
    pageTitle: 'WS Col',
    roleName: 'ldx_wscol_mgr',
    collectionName: 'latticeCustomWsMain',
    blocks: [{ blockUse: 'TableBlockModel', title: 'Table WS' }],
  });
  const tablesAfter = store.flowModels.filter((m) => m.use === 'TableBlockModel');
  assert.equal(tablesAfter.length, countBefore, 'Heal must not duplicate broken TableBlockModel');
  assert.equal(tablesAfter[0].stepParams?.resourceSettings?.init?.collectionName, 'latticeCustomWsMain');

  // Tool addBlock & composePageBlueprint with whitespace collection
  const tools = createDxosTools();
  const composeTool = tools.find((t) => t.definition.name === 'dxos_compose_page_blocks');

  const added = await composeTool.invoke({ ...ctx, db }, {
    action: 'addBlock',
    portalSlug: 'ws-col',
    pageTitle: 'WS Col',
    blockUse: 'DetailsBlockModel',
    collection: '   ',
    title: 'Chi tiết WS',
  });
  const addedModel = store.flowModels.find((m) => m.uid === added.blockUid);
  assert.equal(addedModel?.stepParams?.resourceSettings?.init?.collectionName, 'latticeServiceTickets');

  const composed = await composeTool.invoke({ ...ctx, db }, {
    action: 'composePageBlueprint',
    portalSlug: 'ws-col',
    title: 'Trang WS BP',
    collection: '   ',
    dxosBlocks: [{ blockUse: 'CreateFormModel', title: 'Form WS' }],
  });
  const bpForm = store.flowModels.find((m) => m.uid === composed.attachedDxosBlocks[0].uid);
  assert.equal(bpForm?.stepParams?.resourceSettings?.init?.collectionName, 'latticeServiceTickets');
});

test('RED M1 Iter2 (5): hasDistinctFlowSurfaceAction catches throwing actions.get safely in orchestrator and schema tools', async () => {
  const { ensurePortalAndBlocks } = require('../src/server/app-builder-orchestrator');
  const { createDxosTools } = require('../src/server/ai-tools-core');
  const { db, ctx, store, actor } = makeM1Harness();

  const throwingFlowSurfaces = {
    actions: {
      get: (actionName) => {
        if (actionName === '__dxos_probe_nonexistent__') {
          throw new Error('Unknown action lookup threw!');
        }
        if (actionName === 'applyBlueprint') {
          return ctx.app.resourceManager.getResource('flowSurfaces').actions.get('applyBlueprint');
        }
        return undefined;
      },
    },
  };
  const throwingCtx = {
    ...ctx,
    app: {
      ...ctx.app,
      resourceManager: {
        isDefined: (n) => n === 'flowSurfaces' || n === 'latticePortals',
        getResource: (n) => (n === 'flowSurfaces' ? throwingFlowSurfaces : ctx.app.resourceManager.getResource(n)),
      },
    },
  };

  const built = await ensurePortalAndBlocks(throwingCtx, db, actor, {
    portalSlug: 'throw-probe',
    pageTitle: 'Throw Probe',
    roleName: 'ldx_throw_mgr',
    collectionName: 'latticeCustomThrowProbe',
    blocks: [{ blockUse: 'CreateFormModel', title: 'Form Safe' }],
  });
  assert.ok(built.attachedBlocks.some((b) => b.use === 'CreateFormModel'));

  const tools = createDxosTools();
  const composeTool = tools.find((t) => t.definition.name === 'dxos_compose_page_blocks');
  const added = await composeTool.invoke({ ...throwingCtx, db }, {
    action: 'addBlock',
    portalSlug: 'throw-probe',
    pageTitle: 'Throw Probe',
    blockUse: 'EditFormModel',
    collection: 'latticeCustomThrowProbe',
    title: 'Edit Safe',
  });
  assert.equal(added.applied, true);
  assert.ok(store.flowModels.some((m) => m.uid === added.blockUid && m.use === 'EditFormModel'));
});

test('RED M1 Iter2 (6): buildFieldDefinition applies Joi-safe x-validation & allowNull/required on belongsTo fields', () => {
  const { buildFieldDefinition } = require('../src/server/ai-builder-schema');
  const failTool = (code, status, msg) => Object.assign(new Error(msg), { code, status });
  const def = buildFieldDefinition(
    { name: 'parent', type: 'belongsTo', target: 'latticeCustomParents', required: true },
    failTool,
    /^[a-z][a-zA-Z0-9_]{1,48}$/,
    new Set(['users']),
  );
  assert.equal(def.allowNull, false);
  assert.equal(def.required, true);
  assert.deepEqual(def.uiSchema['x-validation'], { required: true });
  assert.equal(def.validation, undefined);
  assert.equal(def.options?.validation, undefined);
});

test('RED M1 Iter2 (8): server KPI synthesis handles metricsJson="[]" / blank, addBlock targetCollection, and SAFE_COLLECTION_RE', async () => {
  const { ensurePortalAndBlocks, buildCollectionKpiMetricsJson: orchBuildKpi } = require('../src/server/app-builder-orchestrator');
  const { buildCollectionKpiMetricsJson: schemaBuildKpi } = require('../src/server/ai-builder-schema');
  const { createDxosTools } = require('../src/server/ai-tools-core');
  const { db, ctx, store, actor } = makeM1Harness();

  if (typeof orchBuildKpi === 'function') {
    assert.equal(orchBuildKpi('bad-col!; DROP TABLE', 'Bad'), null);
  }
  if (typeof schemaBuildKpi === 'function') {
    assert.equal(schemaBuildKpi('bad-col!; DROP TABLE', 'Bad'), null);
  }

  await ensurePortalAndBlocks(ctx, db, actor, {
    portalSlug: 'kpi-empty-json',
    pageTitle: 'KPI Empty JSON',
    roleName: 'ldx_kpi_empty_mgr',
    collectionName: 'latticeCustomKpiEmpty',
    blocks: [
      { blockUse: 'DxosKpiMetricBlockModel', title: 'KPI Rỗng', config: { metricsJson: '[]' } },
      { blockUse: 'DxosKpiMetricBlockModel', title: 'KPI Trắng', allowDuplicate: true, config: { metricsJson: '   ' } },
    ],
  });
  const orchKpis = store.flowModels.filter((m) => m.use === 'DxosKpiMetricBlockModel');
  assert.equal(orchKpis.length, 2);
  for (const k of orchKpis) {
    const parsed = JSON.parse(k.props.metricsJson || '[]');
    assert.ok(parsed.length >= 1 && parsed.every((m) => m.collection === 'latticeCustomKpiEmpty'));
  }

  const tools = createDxosTools();
  const composeTool = tools.find((t) => t.definition.name === 'dxos_compose_page_blocks');

  const added = await composeTool.invoke({ ...ctx, db }, {
    action: 'addBlock',
    portalSlug: 'kpi-empty-json',
    pageTitle: 'KPI Empty JSON',
    blockUse: 'DxosKpiMetricBlockModel',
    title: 'KPI TargetCol',
    config: { targetCollection: 'latticeCustomRiceWine', metricsJson: '[]' },
  });
  const addKpi = store.flowModels.find((m) => m.uid === added.blockUid);
  const addMetrics = JSON.parse(addKpi.props.metricsJson || '[]');
  assert.ok(addMetrics.length >= 1 && addMetrics.every((m) => m.collection === 'latticeCustomRiceWine'));

  const composed = await composeTool.invoke({ ...ctx, db }, {
    action: 'composePageBlueprint',
    portalSlug: 'kpi-empty-json',
    title: 'BP KPI Empty',
    collection: 'latticeCustomOrders',
    dxosBlocks: [
      { blockUse: 'DxosKpiMetricBlockModel', title: 'KPI BP Rỗng', config: { metricsJson: '[]' } },
    ],
  });
  const bpKpi = store.flowModels.find((m) => m.uid === composed.attachedDxosBlocks[0].uid);
  const bpMetrics = JSON.parse(bpKpi.props.metricsJson || '[]');
  assert.ok(bpMetrics.length >= 1 && bpMetrics.every((m) => m.collection === 'latticeCustomOrders'));
});

test('RED M1 Iter2 (9): synthesizeSampleRecord respects max < 4 without triggering VALIDATION_MAX', async () => {
  const orch = require('../src/server/app-builder-orchestrator');
  assert.equal(typeof orch.synthesizeSampleRecord, 'function');

  const sample = orch.synthesizeSampleRecord(
    {
      collectionName: 'latticeCustomShortMax',
      collectionTitle: 'Short Max',
      normalizedFields: [
        { name: 'shortCode', type: 'string', uiSchema: { 'x-validation': { required: true, max: 2 } } },
        { name: 'tinyTag', type: 'string', uiSchema: { 'x-validation': { min: 1, max: 3 } } },
      ],
    },
    'org-m1',
    new Map(),
    1,
  );
  assert.ok(sample.shortCode.length >= 1 && sample.shortCode.length <= 2, `shortCode="${sample.shortCode}" must satisfy max=2`);
  assert.ok(sample.tinyTag.length >= 1 && sample.tinyTag.length <= 3, `tinyTag="${sample.tinyTag}" must satisfy 1<=len<=3`);

  const { db, ctx, store, actor } = makeM1Harness();
  const baseGetRepo = db.getRepository.bind(db);
  db.getRepository = (repoName) => {
    const repo = baseGetRepo(repoName);
    if (!repoName.startsWith('latticeCustom')) return repo;
    const origCreate = repo.create.bind(repo);
    return {
      ...repo,
      create: async (opts) => {
        const vals = structuredClone(opts?.values || {});
        const hookOpts = { context: {} };
        await db.emitAsync(`${repoName}.beforeValidate`, vals, hookOpts);
        await db.emitAsync(`${repoName}.beforeSave`, vals, hookOpts);
        return origCreate({ ...opts, values: vals });
      },
    };
  };

  const built = await orch.orchestrateEnterpriseAppBuild(ctx, db, actor, {
    portalSlug: 'short-max-ready',
    pageTitle: 'Short Max',
    roleName: 'ldx_shortmax_mgr',
    requireSampleRecord: true,
    collections: [
      {
        collectionName: 'latticeCustomShortMax',
        collectionTitle: 'Short Max',
        fields: [
          { name: 'shortCode', type: 'string', validation: { required: true, max: 2 } },
        ],
      },
    ],
  });
  assert.equal(built.ok, true, `Expected build with max=2 to succeed, got ${JSON.stringify(built.verification?.failedChecks)}`);
  assert.equal(store.latticeCustomShortMax.length, 1);
  assert.ok(store.latticeCustomShortMax[0].shortCode.length <= 2);
});

test('RED M1 Iter3 (1): addBlock & composePageBlueprint enforce isProtected on native FlowModels and dxosBlocks', async () => {
  const { ensurePortalAndBlocks } = require('../src/server/app-builder-orchestrator');
  const { createDxosTools } = require('../src/server/ai-tools-core');
  const { db, ctx, actor } = makeM1Harness({ distinctFlowSurfaceAddBlock: true });

  await ensurePortalAndBlocks(ctx, db, actor, {
    portalSlug: 'prot-guard',
    pageTitle: 'Prot Guard',
    roleName: 'ldx_prot_mgr',
    collectionName: 'latticeCustomProtGuard',
  });

  const tools = createDxosTools();
  const composeTool = tools.find((t) => t.definition.name === 'dxos_compose_page_blocks');

  // Native FlowModel addBlock against protected collection ('users', 'roles')
  await assert.rejects(
    () => composeTool.invoke({ ...ctx, db }, {
      action: 'addBlock',
      portalSlug: 'prot-guard',
      pageTitle: 'Prot Guard',
      blockUse: 'TableBlockModel',
      collection: 'users',
      title: 'Protected Users Table',
    }),
    (err) => err.code === 'SYSTEM_COLLECTION_FORBIDDEN' && err.status === 403,
  );

  await assert.rejects(
    () => composeTool.invoke({ ...ctx, db }, {
      action: 'addBlock',
      portalSlug: 'prot-guard',
      pageTitle: 'Prot Guard',
      blockUse: 'CreateFormModel',
      config: { targetCollection: 'roles' },
      title: 'Protected Roles Form',
    }),
    (err) => err.code === 'SYSTEM_COLLECTION_FORBIDDEN' && err.status === 403,
  );

  await assert.rejects(
    () => composeTool.invoke({ ...ctx, db }, {
      action: 'addBlock',
      portalSlug: 'prot-guard',
      pageTitle: 'Prot Guard',
      blockUse: 'TableBlockModel',
      collection: 'users',
      dryRun: true,
    }),
    (err) => err.code === 'SYSTEM_COLLECTION_FORBIDDEN' && err.status === 403,
  );

  // composePageBlueprint against protected collection or dxosBlocks targeting protected collection
  await assert.rejects(
    () => composeTool.invoke({ ...ctx, db }, {
      action: 'composePageBlueprint',
      portalSlug: 'prot-guard',
      title: 'Users Blueprint',
      collection: 'users',
    }),
    (err) => err.code === 'SYSTEM_COLLECTION_FORBIDDEN' && err.status === 403,
  );

  await assert.rejects(
    () => composeTool.invoke({ ...ctx, db }, {
      action: 'composePageBlueprint',
      portalSlug: 'prot-guard',
      title: 'Mixed Blueprint',
      collection: 'latticeCustomProtGuard',
      dxosBlocks: [
        { blockUse: 'TableBlockModel', title: 'Hidden Routes', config: { targetCollection: 'desktopRoutes' } },
      ],
    }),
    (err) => err.code === 'SYSTEM_COLLECTION_FORBIDDEN' && err.status === 403,
  );
});

test('RED M1 Iter3 (2): synthesizeSampleRecord respects pattern (+/*) with min/max and built-in code/name/status bounds', async () => {
  const orch = require('../src/server/app-builder-orchestrator');
  const richSchema = require('../../plugin-dxos-studio/src/server/rich-schema');

  const plusMax1 = orch.synthesizeStringFromSimplePattern('^[^A-Z]+$', richSchema, { maxLen: 1 });
  assert.ok(plusMax1 && plusMax1.length === 1 && /^[^A-Z]+$/.test(plusMax1), `Expected 1-char match, got ${plusMax1}`);

  const plusMin5 = orch.synthesizeStringFromSimplePattern('^[^A-Z]+$', richSchema, { minLen: 5 });
  assert.ok(plusMin5 && plusMin5.length >= 5 && /^[^A-Z]+$/.test(plusMin5), `Expected >=5-char match, got ${plusMin5}`);

  const starBounded = orch.synthesizeStringFromSimplePattern('^A[0-9]*$', richSchema, { minLen: 4, maxLen: 6 });
  assert.ok(starBounded && starBounded.length >= 4 && starBounded.length <= 6 && /^A[0-9]*$/.test(starBounded), `Expected 4..6-char match, got ${starBounded}`);

  const { db, ctx, store, actor } = makeM1Harness();
  const baseGetRepo = db.getRepository.bind(db);
  db.getRepository = (repoName) => {
    const repo = baseGetRepo(repoName);
    if (!repoName.startsWith('latticeCustom')) return repo;
    const origCreate = repo.create.bind(repo);
    return {
      ...repo,
      create: async (opts) => {
        const vals = structuredClone(opts?.values || {});
        const hookOpts = { context: {} };
        await db.emitAsync(`${repoName}.beforeValidate`, vals, hookOpts);
        await db.emitAsync(`${repoName}.beforeSave`, vals, hookOpts);
        return origCreate({ ...opts, values: vals });
      },
    };
  };

  const built = await orch.orchestrateEnterpriseAppBuild(ctx, db, actor, {
    portalSlug: 'pat-minmax-ready',
    pageTitle: 'Pat MinMax',
    roleName: 'ldx_patmm_mgr',
    requireSampleRecord: true,
    collections: [
      {
        collectionName: 'latticeCustomPatMinMax',
        collectionTitle: 'Pattern MinMax',
        fields: [
          { name: 'shortFlag', type: 'string', validation: { required: true, pattern: '^[^A-Z]+$', max: 1 } },
          { name: 'longFlag', type: 'string', validation: { required: true, pattern: '^[^A-Z]+$', min: 5 } },
          { name: 'code', type: 'string', validation: { required: true, max: 4 } },
          { name: 'name', type: 'string', validation: { required: true, max: 6 } },
          { name: 'status', type: 'string', validation: { required: true, max: 3 } },
        ],
      },
    ],
  });

  assert.equal(built.ok, true, `Expected build to succeed, got ${JSON.stringify(built.verification?.failedChecks)} / skipped=${JSON.stringify(built.sampleData?.skipped)}`);
  assert.equal(store.latticeCustomPatMinMax.length, 1);
  const row = store.latticeCustomPatMinMax[0];
  assert.ok(row.shortFlag.length === 1 && /^[^A-Z]+$/.test(row.shortFlag));
  assert.ok(row.longFlag.length >= 5 && /^[^A-Z]+$/.test(row.longFlag));
  assert.ok(row.code.length >= 1 && row.code.length <= 4, `code="${row.code}" must satisfy max=4`);
  assert.ok(row.name.length >= 1 && row.name.length <= 6, `name="${row.name}" must satisfy max=6`);
  assert.ok(row.status.length >= 1 && row.status.length <= 3, `status="${row.status}" must satisfy max=3`);
});

test('RED M1 Iter3 (3): pickCharOutsideNegatedClass scans printable ASCII 33..126 when all 14 preferred candidates are excluded', async () => {
  const orch = require('../src/server/app-builder-orchestrator');
  const richSchema = require('../../plugin-dxos-studio/src/server/rich-schema');

  const pat = '^[^aA1bB2_\\-x0Zz@#]{2}$';
  const matched = orch.synthesizeStringFromSimplePattern(pat, richSchema);
  assert.ok(matched && /^[^aA1bB2_\-x0Zz@#]{2}$/.test(matched), `Expected 2-char printable ASCII outside excluded 14 chars, got ${matched}`);

  const { db, ctx, store, actor } = makeM1Harness();
  const baseGetRepo = db.getRepository.bind(db);
  db.getRepository = (repoName) => {
    const repo = baseGetRepo(repoName);
    if (!repoName.startsWith('latticeCustom')) return repo;
    const origCreate = repo.create.bind(repo);
    return {
      ...repo,
      create: async (opts) => {
        const vals = structuredClone(opts?.values || {});
        const hookOpts = { context: {} };
        await db.emitAsync(`${repoName}.beforeValidate`, vals, hookOpts);
        await db.emitAsync(`${repoName}.beforeSave`, vals, hookOpts);
        return origCreate({ ...opts, values: vals });
      },
    };
  };

  const built = await orch.orchestrateEnterpriseAppBuild(ctx, db, actor, {
    portalSlug: 'ascii-fallback',
    pageTitle: 'ASCII Fallback',
    roleName: 'ldx_ascii_mgr',
    requireSampleRecord: true,
    collections: [
      {
        collectionName: 'latticeCustomAsciiFallback',
        collectionTitle: 'ASCII Fallback',
        fields: [
          { name: 'exotic', type: 'string', validation: { required: true, pattern: pat } },
        ],
      },
    ],
  });
  assert.equal(built.ok, true, `Expected build to succeed, got ${JSON.stringify(built.sampleData?.skipped)}`);
  assert.equal(store.latticeCustomAsciiFallback.length, 1);
  assert.match(store.latticeCustomAsciiFallback[0].exotic, /^[^aA1bB2_\-x0Zz@#]{2}$/);
});

test('RED M1 Iter3 (4): hasExplicitKpiMetrics rejects [{}] and unsafe collection items across orchestrator and schema tools', async () => {
  const { ensurePortalAndBlocks } = require('../src/server/app-builder-orchestrator');
  const { createDxosTools } = require('../src/server/ai-tools-core');
  const { db, ctx, store, actor } = makeM1Harness();

  await ensurePortalAndBlocks(ctx, db, actor, {
    portalSlug: 'kpi-sanitize',
    pageTitle: 'KPI Sanitize',
    roleName: 'ldx_kpisan_mgr',
    collectionName: 'latticeCustomKpiSanitize',
    blocks: [
      { blockUse: 'DxosKpiMetricBlockModel', title: 'KPI EmptyObj', config: { metricsJson: '[{}]' } },
      { blockUse: 'DxosKpiMetricBlockModel', title: 'KPI BadCol', allowDuplicate: true, config: { metricsJson: '[{"label":"X","collection":"; DROP TABLE"}]' } },
    ],
  });

  const orchKpis = store.flowModels.filter((m) => m.use === 'DxosKpiMetricBlockModel');
  assert.equal(orchKpis.length, 2);
  for (const k of orchKpis) {
    const parsed = JSON.parse(k.props.metricsJson || '[]');
    assert.ok(parsed.length >= 1 && parsed.every((m) => m.collection === 'latticeCustomKpiSanitize'), `Expected synthesized metrics, got ${k.props.metricsJson}`);
  }

  const tools = createDxosTools();
  const composeTool = tools.find((t) => t.definition.name === 'dxos_compose_page_blocks');

  const added1 = await composeTool.invoke({ ...ctx, db }, {
    action: 'addBlock',
    portalSlug: 'kpi-sanitize',
    pageTitle: 'KPI Sanitize',
    blockUse: 'DxosKpiMetricBlockModel',
    collection: 'latticeCustomKpiAdd',
    title: 'KPI Add EmptyObj',
    config: { metricsJson: '[{}]' },
  });
  const addKpi1 = store.flowModels.find((m) => m.uid === added1.blockUid);
  const addMetrics1 = JSON.parse(addKpi1.props.metricsJson || '[]');
  assert.ok(addMetrics1.length >= 1 && addMetrics1.every((m) => m.collection === 'latticeCustomKpiAdd'));

  const added2 = await composeTool.invoke({ ...ctx, db }, {
    action: 'addBlock',
    portalSlug: 'kpi-sanitize',
    pageTitle: 'KPI Sanitize',
    blockUse: 'DxosKpiMetricBlockModel',
    collection: 'latticeCustomKpiAdd2',
    title: 'KPI Add BadCol',
    config: { metricsJson: '[{"label":"X","collection":"; DROP TABLE"}]' },
  });
  const addKpi2 = store.flowModels.find((m) => m.uid === added2.blockUid);
  const addMetrics2 = JSON.parse(addKpi2.props.metricsJson || '[]');
  assert.ok(addMetrics2.length >= 1 && addMetrics2.every((m) => m.collection === 'latticeCustomKpiAdd2'));

  const composed = await composeTool.invoke({ ...ctx, db }, {
    action: 'composePageBlueprint',
    portalSlug: 'kpi-sanitize',
    title: 'BP KPI Sanitize',
    collection: 'latticeCustomKpiBp',
    dxosBlocks: [
      { blockUse: 'DxosKpiMetricBlockModel', title: 'KPI BP BadCol', config: { metricsJson: '[{"label":"X","collection":"; DROP TABLE"}]' } },
    ],
  });
  const bpKpi = store.flowModels.find((m) => m.uid === composed.attachedDxosBlocks[0].uid);
  const bpMetrics = JSON.parse(bpKpi.props.metricsJson || '[]');
  assert.ok(bpMetrics.length >= 1 && bpMetrics.every((m) => m.collection === 'latticeCustomKpiBp'));
});

test('RED M1 Iter4 (T2.4b): synthesizeStringFromSimplePattern & requireSampleRecord handle zero-minRep patterns (*, ?, {0,N}) without minLen', async () => {
  const orch = require('../src/server/app-builder-orchestrator');
  const richSchema = require('../../plugin-dxos-studio/src/server/rich-schema');

  const starMax4 = orch.synthesizeStringFromSimplePattern('^[0-9]*$', richSchema, { maxLen: 4 });
  assert.ok(starMax4 && starMax4.length >= 1 && starMax4.length <= 4 && /^[0-9]*$/.test(starMax4), `Expected 1..4 digits, got ${starMax4}`);

  const braceZeroMax3 = orch.synthesizeStringFromSimplePattern('^a{0,5}$', richSchema, { maxLen: 3 });
  assert.ok(braceZeroMax3 && braceZeroMax3.length >= 1 && braceZeroMax3.length <= 3 && /^a{0,5}$/.test(braceZeroMax3), `Expected 1..3 'a' chars, got ${braceZeroMax3}`);

  const qMarkMax1 = orch.synthesizeStringFromSimplePattern('^[0-9]?$', richSchema, { maxLen: 1 });
  assert.ok(qMarkMax1 && qMarkMax1.length === 1 && /^[0-9]?$/.test(qMarkMax1), `Expected 1 digit, got ${qMarkMax1}`);

  const twoStars = orch.synthesizeStringFromSimplePattern('^[A-Z]*[0-9]*$', richSchema);
  assert.ok(twoStars && twoStars.length >= 1 && /^[A-Z]*[0-9]*$/.test(twoStars), `Expected non-empty match for ^[A-Z]*[0-9]*$, got ${twoStars}`);

  assert.equal(orch.synthesizeStringFromSimplePattern('^a*$', richSchema, { minLen: 0, maxLen: 0 }), null);

  const { db, ctx, store, actor } = makeM1Harness();
  const baseGetRepo = db.getRepository.bind(db);
  db.getRepository = (repoName) => {
    const repo = baseGetRepo(repoName);
    if (!repoName.startsWith('latticeCustom')) return repo;
    const origCreate = repo.create.bind(repo);
    return {
      ...repo,
      create: async (opts) => {
        const vals = structuredClone(opts?.values || {});
        const hookOpts = { context: {} };
        await db.emitAsync(`${repoName}.beforeValidate`, vals, hookOpts);
        await db.emitAsync(`${repoName}.beforeSave`, vals, hookOpts);
        return origCreate({ ...opts, values: vals });
      },
    };
  };

  const built = await orch.orchestrateEnterpriseAppBuild(ctx, db, actor, {
    portalSlug: 'zero-minrep-ready',
    pageTitle: 'Zero MinRep',
    roleName: 'ldx_zerominrep_mgr',
    requireSampleRecord: true,
    collections: [
      {
        collectionName: 'latticeCustomZeroMinRep',
        collectionTitle: 'Zero MinRep',
        fields: [
          { name: 'digits', type: 'string', validation: { required: true, pattern: '^[0-9]*$', max: 4 } },
        ],
      },
    ],
  });
  assert.equal(built.ok, true, `Expected build to succeed, got skipped=${JSON.stringify(built.sampleData?.skipped)}`);
  assert.equal(store.latticeCustomZeroMinRep.length, 1);
  const seeded = store.latticeCustomZeroMinRep[0];
  assert.ok(typeof seeded.digits === 'string' && seeded.digits.length >= 1 && seeded.digits.length <= 4);
  assert.match(seeded.digits, /^[0-9]*$/);
});

