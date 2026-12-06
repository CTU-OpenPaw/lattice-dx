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
const fs = require('node:fs');
const path = require('node:path');

const { collectPortalRouteSet, resolvePageGrid } = require('../src/server/ai-surface-creative-tools');
const { createDxosTools } = require('../src/server/ai-tools-core');
const { STARTER_AI_BLUEPRINTS } = require('../src/server/ai-schemas');

const val = (row, key) => (typeof row?.get === 'function' ? row.get(key) : row?.[key]);

function makeLargeEnterpriseMockDb(seedRouteCount = 550) {
  let nextRouteId = 1;
  const desktopRoutes = [];
  const desktopRoutesUiLayouts = [];
  const uiLayouts = [
    { uid: 'ldx-portal-executive', title: 'Executive', layoutType: 'desktop', routeName: 'p_executive', routePath: '/p/executive', enabled: true },
    { uid: 'ldx-portal-ketoan-luat', title: 'An Tín — Kế toán và Tư vấn Pháp lý', layoutType: 'desktop', routeName: 'p_ketoan_luat', routePath: '/p/ketoan-luat', enabled: true },
  ];
  const flowModels = new Map();
  const rolesDesktopRoutes = [];
  const roles = [
    { name: 'ldx_admin', title: 'Admin' },
    { name: 'ldx_employee', title: 'Employee' },
    { name: 'ldx_manager', title: 'Manager' },
  ];

  // Seed 550 routes (183 groups/pages/tabs) in executive portal so new routes sit past limit: 400
  for (let i = 0; i < seedRouteCount; i += 3) {
    const gId = nextRouteId++;
    const pId = nextRouteId++;
    const tId = nextRouteId++;
    desktopRoutes.push({ id: gId, parentId: null, title: `Group ${i}`, type: 'group', sort: 1 });
    desktopRoutes.push({ id: pId, parentId: gId, title: `Page ${i}`, type: 'flowPage', schemaUid: `pg-seed-${i}`, sort: 1 });
    desktopRoutes.push({ id: tId, parentId: pId, title: `Page ${i}`, type: 'tabs', schemaUid: `tab-seed-${i}`, sort: 1 });
    desktopRoutesUiLayouts.push(
      { desktopRouteId: gId, uiLayoutUid: 'ldx-portal-executive' },
      { desktopRouteId: pId, uiLayoutUid: 'ldx-portal-executive' },
      { desktopRouteId: tId, uiLayoutUid: 'ldx-portal-executive' },
    );
  }

  const applyFilter = (rows, filter) => {
    if (!filter || typeof filter !== 'object') return rows.slice();
    return rows.filter((row) => {
      for (const [k, cond] of Object.entries(filter)) {
        if (k === '$or' && Array.isArray(cond)) {
          if (!cond.some((sub) => applyFilter([row], sub).length > 0)) return false;
          continue;
        }
        if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
          if (Array.isArray(cond.$in)) {
            if (!cond.$in.map(String).includes(String(row[k]))) return false;
            continue;
          }
        }
        if (String(row[k]) !== String(cond)) return false;
      }
      return true;
    });
  };

  const makeRepo = (store, { idGen } = {}) => ({
    async find({ filter, limit } = {}) {
      const matched = applyFilter(store, filter);
      return typeof limit === 'number' ? matched.slice(0, limit) : matched;
    },
    async findOne({ filter } = {}) {
      return applyFilter(store, filter)[0] || null;
    },
    async create({ values }) {
      const row = { ...(idGen && values.id == null ? { id: idGen() } : {}), ...values };
      store.push(row);
      return row;
    },
    async update({ filter, values }) {
      const matched = applyFilter(store, filter);
      for (const row of matched) Object.assign(row, values);
      return matched;
    },
    async destroy({ filter }) {
      const matched = new Set(applyFilter(store, filter));
      for (let i = store.length - 1; i >= 0; i -= 1) {
        if (matched.has(store[i])) store.splice(i, 1);
      }
    },
  });

  const flowModelsRepo = {
    async upsertModel(model) {
      const prev = flowModels.get(model.uid) || {};
      const next = { ...prev, ...model };
      flowModels.set(model.uid, next);
      return next;
    },
    async save(model) {
      return this.upsertModel(model);
    },
    async updateSingleNode(patch) {
      const prev = flowModels.get(patch.uid) || {};
      const next = { ...prev, ...patch };
      flowModels.set(patch.uid, next);
      return next;
    },
    async findModelById(uid) {
      return flowModels.get(uid) || null;
    },
    async findOne({ filter } = {}) {
      if (filter?.uid) return flowModels.get(filter.uid) || null;
      return Array.from(flowModels.values()).find((m) => applyFilter([m], filter).length > 0) || null;
    },
    async findModelByParentId(parentId, { subKey } = {}) {
      const grid = Array.from(flowModels.values()).find(
        (m) => m.parentId === parentId && (!subKey || m.subKey === subKey),
      ) || null;
      if (!grid) return null;
      const items = Array.from(flowModels.values()).filter((m) => m.parentId === grid.uid && m.subKey === 'items');
      return { ...grid, subModels: { items } };
    },
    async find({ filter, limit } = {}) {
      const matched = applyFilter(Array.from(flowModels.values()), filter);
      return typeof limit === 'number' ? matched.slice(0, limit) : matched;
    },
  };

  const repos = {
    desktopRoutes: makeRepo(desktopRoutes, { idGen: () => nextRouteId++ }),
    desktopRoutesUiLayouts: makeRepo(desktopRoutesUiLayouts),
    uiLayouts: makeRepo(uiLayouts),
    flowModels: flowModelsRepo,
    rolesDesktopRoutes: makeRepo(rolesDesktopRoutes),
    roles: makeRepo(roles),
    collections: makeRepo([]),
    fields: makeRepo([]),
    workflows: makeRepo([]),
    latticeAiProfiles: makeRepo([]),
    latticeUiSnapshots: makeRepo([]),
    latticeAiAuditLogs: makeRepo([]),
  };

  return {
    desktopRoutes,
    desktopRoutesUiLayouts,
    flowModels,
    uiLayouts,
    getRepository(name) {
      return repos[name] || null;
    },
    getCollection() {
      return null;
    },
  };
}

function makeAdminCtx(db, { onApplyBlueprint } = {}) {
  const resources = {
    flowSurfaces: {
      actions: {
        applyBlueprint: {
          handler: async (subCtx) => {
            if (onApplyBlueprint) {
              subCtx.body = await onApplyBlueprint(subCtx.action.params.values);
              return;
            }
            throw new Error('Unexpected applyBlueprint call for pure DX-OS/Markdown block');
          },
        },
      },
    },
  };
  return {
    db,
    app: {
      db,
      resourcer: {
        getResource: (name) => resources[name] || null,
      },
    },
    state: {
      currentUser: { id: 1, username: 'admin', roles: [{ name: 'root' }] },
      currentRole: 'root',
      currentRoles: ['root'],
      defaultOrgId: 'cuulong-holdings',
    },
    headers: {},
  };
}

test('Regression #1: collectPortalRouteSet & resolvePageGrid find routes past row #400 in large enterprise DB (550+ desktopRoutes)', async () => {
  const db = makeLargeEnterpriseMockDb(550);
  const g = await db.getRepository('desktopRoutes').create({ values: { title: 'Trang chủ', type: 'group', parentId: null, sort: 1 } });
  const p = await db.getRepository('desktopRoutes').create({ values: { title: 'Trang chủ', type: 'flowPage', parentId: g.id, schemaUid: 'pg-kl-1', sort: 1 } });
  const t = await db.getRepository('desktopRoutes').create({ values: { title: 'Trang chủ', type: 'tabs', parentId: p.id, schemaUid: 'tab-kl-1', sort: 1 } });
  for (const rid of [g.id, p.id, t.id]) {
    await db.getRepository('desktopRoutesUiLayouts').create({ values: { desktopRouteId: rid, uiLayoutUid: 'ldx-portal-ketoan-luat' } });
  }
  await db.getRepository('flowModels').upsertModel({
    uid: 'grid-tab-kl-1',
    use: 'BlockGridModel',
    parentId: 'tab-kl-1',
    subKey: 'grid',
    subType: 'object',
    props: { rows: {}, sizes: {}, rowOrder: [] },
    stepParams: {},
  });

  const routeSet = await collectPortalRouteSet(db, 'ketoan-luat');
  assert.ok(routeSet.routes.some((r) => r.id === p.id), 'collectPortalRouteSet must include linked portal routes past row #400');

  const resolved = await resolvePageGrid(db, 'ketoan-luat', 'Trang chủ', val);
  assert.ok(resolved.pageRoute, 'resolvePageGrid must resolve newly created page past row #400');
  assert.equal(resolved.matchedRequestedTitle, true);
  assert.equal(resolved.grid?.uid, 'grid-tab-kl-1');
  assert.equal(resolved.availablePages.length, 1);
});

test('Regression #2: composePageBlueprint(includeTable:false) creates RootPageModel + BlockGridModel, attaches Hero/KPI/Markdown (with content) past row #400, and listBlocks sees them', async () => {
  const db = makeLargeEnterpriseMockDb(550);
  const ctx = makeAdminCtx(db);
  const tools = createDxosTools();
  const compose = tools.find((t) => t.definition.name === 'dxos_compose_page_blocks');

  const res = await compose.invoke(ctx, {
    action: 'composePageBlueprint',
    portalSlug: 'ketoan-luat',
    pageTitle: 'Trang chủ',
    includeTable: false,
    includeCreateForm: false,
    dxosBlocks: [
      { blockUse: 'DxosPortalHeroBlockModel', title: 'An Tín — Kế toán và Tư vấn Pháp lý', config: { subtitle: 'Đúng luật — Đúng hạn', theme: 'emerald-ops' } },
      { blockUse: 'DxosKpiMetricBlockModel', title: 'Cam kết dịch vụ', config: { metrics: [{ label: 'SME', value: '400+' }] } },
      { blockUse: 'MarkdownBlockModel', title: 'Dịch vụ của chúng tôi', config: { content: '## Kế toán trọn gói\n- Sổ sách hàng tháng' } },
    ],
  });

  assert.equal(res.applied, true);
  assert.ok(res.tabSchemaUid, 'composePageBlueprint must resolve tabSchemaUid on the new page');
  assert.equal(res.attachedDxosBlocks.length, 3, 'All 3 blocks (Hero, KPI, Markdown) must be attached');

  // Verify RootPageModel was created for the flowPage so NocoBase 2.2.50 renders it cleanly
  const rootPageModel = Array.from(db.flowModels.values()).find((m) => m.use === 'RootPageModel' && m.subKey === 'page');
  assert.ok(rootPageModel, 'Pure DX-OS page must create RootPageModel under page schemaUid');

  // Verify MarkdownBlockModel preserved its markdown content
  const mdBlock = Array.from(db.flowModels.values()).find((m) => m.use === 'MarkdownBlockModel');
  assert.ok(mdBlock, 'MarkdownBlockModel must be persisted');
  assert.equal(mdBlock.props?.content, '## Kế toán trọn gói\n- Sổ sách hàng tháng');

  // Verify listBlocks immediately finds the new page and all 3 blocks
  const listed = await compose.invoke(ctx, {
    action: 'listBlocks',
    portalSlug: 'ketoan-luat',
    pageTitle: 'Trang chủ',
  });
  assert.ok(!listed.pageNotFound, 'listBlocks must find the newly created page');
  assert.equal(listed.blocks.length, 3);
});

test('Regression #3: addBlock(createIfMissing:true) with DxosPortalHeroBlockModel creates clean page + Hero block (never falls back to latticeServiceTickets table)', async () => {
  const db = makeLargeEnterpriseMockDb(550);
  let applyBlueprintCalled = false;
  const ctx = makeAdminCtx(db, {
    onApplyBlueprint: async () => {
      applyBlueprintCalled = true;
      return { ok: true };
    },
  });
  const tools = createDxosTools();
  const compose = tools.find((t) => t.definition.name === 'dxos_compose_page_blocks');

  const res = await compose.invoke(ctx, {
    action: 'addBlock',
    portalSlug: 'ketoan-luat',
    pageTitle: 'Giới thiệu',
    createIfMissing: true,
    blockUse: 'DxosPortalHeroBlockModel',
    title: 'An Tín — Kế toán và Tư vấn Pháp lý',
    config: { badge: 'An Tín · Từ 2012', subtitle: 'Đúng luật — Đúng hạn' },
  });

  assert.equal(res.applied, true);
  assert.equal(applyBlueprintCalled, false, 'addBlock(createIfMissing:true) with Dxos* block must NOT call applyBlueprint to create a dummy table');
  assert.equal(res.blockUse, 'DxosPortalHeroBlockModel');
  const heroModel = Array.from(db.flowModels.values()).find((m) => m.use === 'DxosPortalHeroBlockModel');
  assert.ok(heroModel, 'DxosPortalHeroBlockModel must be created directly on the new page');
  assert.equal(heroModel.props?.subtitle, 'Đúng luật — Đúng hạn');
  assert.equal(Array.from(db.flowModels.values()).some((m) => m.use === 'TableBlockModel'), false, 'Must NOT create an unwanted TableBlockModel');

  const listed = await compose.invoke(ctx, {
    action: 'listBlocks',
    portalSlug: 'ketoan-luat',
    pageTitle: 'Giới thiệu',
  });
  assert.ok(!listed.pageNotFound, 'listBlocks must find the newly created page');
  assert.equal(listed.blocks.length, 1);
  assert.equal(listed.blocks[0].use, 'DxosPortalHeroBlockModel');
});

test('Regression #4: dxos_inspect_architecture does not truncate desktopRoutes at 250 when enterprise has 550+ routes', async () => {
  const db = makeLargeEnterpriseMockDb(550);
  const ctx = makeAdminCtx(db);
  const tools = createDxosTools();
  const inspect = tools.find((t) => t.definition.name === 'dxos_inspect_architecture');

  const res = await inspect.invoke(ctx, {});
  assert.ok(res.pageCount >= 184, `Expected pageCount >= 184 on 550+ routes, got ${res.pageCount}`);
});

test('Regression #5: cuulong-ai-workflows-blueprint.json preserves dxos-architect ALLOW autoCall parity with STARTER_AI_BLUEPRINTS', () => {
  const blueprintPath = path.resolve(__dirname, '../../../../scripts/fixtures/cuulong-ai-workflows-blueprint.json');
  const bp = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));
  const bpArch = (bp.aiProfiles || []).find((p) => p.username === 'dxos-architect');
  const starterArch = STARTER_AI_BLUEPRINTS.find((p) => p.username === 'dxos-architect');
  assert.ok(bpArch, 'dxos-architect must exist in cuulong-ai-workflows-blueprint.json');
  assert.ok(starterArch, 'dxos-architect must exist in STARTER_AI_BLUEPRINTS');

  for (const tool of [
    'dxos_recommend_page_blueprint',
    'dxos_design_creative_block',
    'dxos_compose_page_blocks',
    'dxos_snapshot_or_rollback_page',
    'dxos_provision_role_workspace',
    'dxos_manage_portal_and_acl',
    'dxos_extend_collection_schema',
    'dxos_manage_rbac_permissions',
    'dxos_deploy_workflow',
    'dxos_configure_workflow',
    'dxos_configure_platform',
    'dxos_execute_record_action',
    'dxos_my_workflow_tasks',
    'dxos_orchestrate_enterprise_case',
    'dxos_alarm_action',
  ]) {
    assert.equal(bpArch.toolPermissions?.[tool], 'ALLOW', `dxos-architect.${tool} must be ALLOW (autoCall=true) to avoid constant Allow popups`);
  }
  assert.equal(bpArch.toolPermissions?.dxos_memory_forget, 'ASK');
  assert.doesNotMatch(String(bpArch.systemPrompt || ''), /đều đặt ở chế độ ASK/);
});
