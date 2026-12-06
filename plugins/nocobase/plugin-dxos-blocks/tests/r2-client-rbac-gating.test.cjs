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

const PLUGIN_ROOT = path.join(__dirname, '..');

function createMiniHooks() {
  let states = [];
  let refs = [];
  let effects = [];
  let memos = [];
  let stateCursor = 0;
  let refCursor = 0;
  let effectCursor = 0;
  let memoCursor = 0;
  let cleanups = [];

  const React = {
    createElement(type, props, ...children) {
      return { type, props: { ...(props || {}), children } };
    },
    useState(initial) {
      const idx = stateCursor++;
      if (!(idx in states)) {
        states[idx] = typeof initial === 'function' ? initial() : initial;
      }
      const setState = (val) => {
        states[idx] = typeof val === 'function' ? val(states[idx]) : val;
      };
      return [states[idx], setState];
    },
    useRef(initial) {
      const idx = refCursor++;
      if (!(idx in refs)) refs[idx] = { current: initial };
      return refs[idx];
    },
    useEffect(fn, deps) {
      const idx = effectCursor++;
      const prev = effects[idx];
      const changed = !prev || !deps || deps.length !== prev.deps?.length || deps.some((d, i) => d !== prev.deps[i]);
      if (changed) effects[idx] = { fn, deps, run: true };
    },
    useMemo(fn, deps) {
      const idx = memoCursor++;
      const prev = memos[idx];
      const changed = !prev || !deps || deps.length !== prev.deps?.length || deps.some((d, i) => d !== prev.deps[i]);
      if (changed) memos[idx] = { value: fn(), deps };
      return memos[idx].value;
    },
    useCallback(fn, deps) {
      return React.useMemo(() => fn, deps);
    },
    Fragment: Symbol('Fragment'),
  };

  function flushEffects() {
    for (let i = 0; i < effects.length; i += 1) {
      if (effects[i] && effects[i].run) {
        effects[i].run = false;
        if (typeof cleanups[i] === 'function') cleanups[i]();
        cleanups[i] = effects[i].fn();
      }
    }
  }

  function render(Component, props) {
    stateCursor = 0;
    refCursor = 0;
    effectCursor = 0;
    memoCursor = 0;
    const out = resolveTree(Component(props || {}));
    flushEffects();
    return out;
  }

  function unmount() {
    for (const c of cleanups) {
      if (typeof c === 'function') c();
    }
    cleanups = [];
    states = [];
    refs = [];
    effects = [];
    memos = [];
  }

  return { React, render, unmount };
}

function resolveTree(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(resolveTree);
  if (typeof node.type === 'function') {
    return resolveTree(node.type(node.props || {}));
  }
  const kids = (node.props?.children || []).flat(Infinity).map(resolveTree);
  return { ...node, props: { ...(node.props || {}), children: kids } };
}

function collectNodes(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, out);
    return out;
  }
  out.push(node);
  const children = node.props?.children;
  if (Array.isArray(children)) {
    for (const c of children) collectNodes(c, out);
  }
  return out;
}

function findByTestId(node, id) {
  return collectNodes(node).find((n) => n?.props?.['data-testid'] === id) || null;
}

function textOf(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (typeof node === 'object') return textOf(node.props?.children);
  return '';
}

async function settleAsync(ms = 25) {
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, ms));
}

function makeRoleClient(hooks, { role = '', actions = {}, allowAll = false, routes = null, api }) {
  return {
    useAPIClient: () => api,
    useCurrentUserContext: () => ({ data: { currentRole: role } }),
    useUIConfigurationPermissions: () => ({ allowAll, actions }),
    useACL: () => ({ allowAll, actions }),
    ...(routes ? { useAllAccessDesktopRoutes: () => ({ allAccessRoutes: routes }) } : {}),
  };
}

class MockBlockModel {
  static define() {}
  static registerFlow() {}
  constructor(opts = {}) { Object.assign(this, opts); }
  renderComponent() { return null; }
}

test('R2-1: filterHeroActions & DxosPortalHeroView gate admin links, inaccessible portals, and requiredRole/requiredAction', async () => {
  const { filterHeroActions } = require(path.join(PLUGIN_ROOT, 'src/client/blocks-helpers.js'));
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));

  const sampleActions = [
    { label: 'Không gian việc', path: '/admin/lattice-workspace' },
    { label: 'Chuỗi lạnh', path: '/p/coldchain' },
    { label: 'Nhân sự', path: '/p/my-hr-cockpit' },
    { label: 'Tạo đơn', path: '/p/sales-crm/new', requiredAction: 'latticeOrders:create' },
  ];

  // Director with access only to board-cockpit & my-hr-cockpit cannot see /admin or /p/coldchain or /p/sales-crm
  const dirVisible = filterHeroActions(
    sampleActions,
    { allowAll: false, actions: { 'latticeOrders:view': true } },
    { role: 'ldx_director', accessiblePortals: ['board-cockpit', 'my-hr-cockpit'] },
  );
  assert.deepEqual(dirVisible.map((a) => a.path), ['/p/my-hr-cockpit']);

  // Admin sees all including /admin/lattice-workspace
  const adminVisible = filterHeroActions(
    sampleActions,
    { allowAll: true, actions: {} },
    { role: 'ldx_admin', accessiblePortals: ['coldchain', 'my-hr-cockpit', 'sales-crm'] },
  );
  assert.equal(adminVisible.length, 4);

  // DxosPortalHeroView live render for ldx_auditor
  const hooks = createMiniHooks();
  const api = {
    auth: { role: 'ldx_auditor', getToken: () => 'tok' },
    async request({ url }) {
      if (url === 'roles:check') return { data: { data: { allowAll: false, actions: { 'latticeOrders:view': true } } } };
      if (url === 'latticePortals:listAccessible') return { data: { data: [{ slug: 'my-hr-cockpit' }] } };
      return { data: { data: [] } };
    },
  };
  const client = makeRoleClient(hooks, { role: 'ldx_auditor', actions: { 'latticeOrders:view': true }, api });
  const models = registerDxosBlockModels(
    client,
    hooks.React,
    {},
    { BlockModel: MockBlockModel },
    { registerModels() {} },
    { router: { navigate() {} }, apiClient: api },
  );
  const hero = new models.DxosPortalHeroBlockModel({
    props: {
      title: 'Cổng Kiểm toán',
      actionsJson: JSON.stringify([
        { label: 'Mở Workspace', path: '/admin/lattice-workspace' },
        { label: 'Hồ sơ của tôi', path: '/p/my-hr-cockpit' },
        { label: 'Bí mật Sản xuất', path: '/p/production' },
      ]),
    },
  });
  let el = hero.renderComponent();
  hooks.render(el.type, el.props);
  await settleAsync();
  el = hero.renderComponent();
  const tree = resolveTree(hooks.render(el.type, el.props));
  const buttons = collectNodes(tree).filter((n) => n.type === 'button');
  assert.deepEqual(buttons.map((b) => textOf(b).trim()), ['Hồ sơ của tôi']);
  hooks.unmount();
});

test('R2-2: DxosKpiMetricView skips unpermitted :list calls and disables non-accessible targetPath clicks', async () => {
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));
  const hooks = createMiniHooks();
  const requestedUrls = [];
  const navigated = [];

  const api = {
    auth: { role: 'ldx_employee', getToken: () => 'tok' },
    async request({ url }) {
      requestedUrls.push(url);
      if (url === 'roles:check') {
        return { data: { data: { allowAll: false, actions: { 'latticeServiceTickets:view': true } } } };
      }
      if (url === 'latticePortals:listAccessible') {
        return { data: { data: [{ slug: 'my-hr-cockpit' }] } };
      }
      if (url === 'latticeServiceTickets:list') {
        return { data: { data: [], meta: { count: 4 } } };
      }
      return { data: { data: [] } };
    },
  };
  const client = makeRoleClient(hooks, { role: 'ldx_employee', actions: { 'latticeServiceTickets:view': true }, api });
  const models = registerDxosBlockModels(
    client,
    hooks.React,
    {},
    { BlockModel: MockBlockModel },
    { registerModels() {} },
    { router: { navigate: (p) => navigated.push(p) }, apiClient: api },
  );
  const kpi = new models.DxosKpiMetricBlockModel({
    props: {
      title: 'KPI Cá nhân',
      metricsJson: JSON.stringify([
        { label: 'Sự cố mật', collection: 'latticeIncidentCases', targetPath: '/p/production' },
        { label: 'Phiếu của tôi', collection: 'latticeServiceTickets', targetPath: '/p/my-hr-cockpit' },
        { label: 'Quản trị', collection: 'latticeServiceTickets', targetPath: '/admin/lattice-workspace' },
      ]),
    },
  });
  let el = kpi.renderComponent();
  hooks.render(el.type, el.props);
  await settleAsync();
  el = kpi.renderComponent();
  const tree = resolveTree(hooks.render(el.type, el.props));

  // Must NOT fire latticeIncidentCases:list when roles:check lacks latticeIncidentCases:view
  assert.equal(requestedUrls.includes('latticeIncidentCases:list'), false);

  const cards = collectNodes(tree).filter((n) => typeof n.props?.style?.padding === 'number' && n.props.style.padding === 16);
  assert.equal(cards.length, 3);
  assert.equal(cards[0].props.onClick, undefined);
  assert.equal(cards[0].props.style.cursor, 'default');
  assert.ok(typeof cards[1].props.onClick === 'function');
  assert.equal(cards[1].props.style.cursor, 'pointer');
  assert.equal(cards[2].props.onClick, undefined);
  assert.equal(cards[2].props.style.cursor, 'default');

  cards[1].props.onClick();
  assert.deepEqual(navigated, ['/p/my-hr-cockpit']);
  hooks.unmount();
});

test('R2-3: CreativeStudio quick-actions, export-bar, voucher-actions, and alarm controls enforce RBAC & AI access', async () => {
  const { createCreativeStudioView, filterQuickButtons } = require(path.join(PLUGIN_ROOT, 'src/client/creative-studio-block.js'));

  const buttonsInput = [
    { label: 'Tạo đơn', kind: 'createRecord', collection: 'latticeOrders', primary: true },
    { label: 'Hỏi Trợ lý Kho', kind: 'askAi', aiEmployee: 'cuulong-coldchain-agent', prompt: 'Kiểm tra kho' },
    { label: 'Mở Chuỗi lạnh', kind: 'navigate', targetPath: '/p/coldchain' },
    { label: 'Mở Workspace', kind: 'navigate', targetPath: '/admin/lattice-workspace' },
  ];

  // ldx_director cannot see createRecord, inaccessible portal, /admin, or unavailable AI employee
  const dirBtns = filterQuickButtons(buttonsInput, {
    role: 'ldx_director',
    hasAuthoritativeAcl: true,
    permissions: { allowAll: false, actions: { 'latticeOrders:view': true } },
    accessiblePortals: ['board-cockpit', 'my-hr-cockpit'],
    portalAgents: { loaded: true, hasEmployeesField: true, allowedUsernames: new Set(['cuulong-board-agent']) },
  });
  assert.deepEqual(dirBtns, []);

  // Staff with :create + coldchain portal + allowed AI employee sees permitted buttons only
  const opsBtns = filterQuickButtons(buttonsInput, {
    role: 'ldx_warehouse',
    hasAuthoritativeAcl: true,
    permissions: { allowAll: false, actions: { 'latticeOrders:create': true } },
    accessiblePortals: ['coldchain'],
    portalAgents: { loaded: true, hasEmployeesField: true, allowedUsernames: new Set(['cuulong-coldchain-agent']) },
  });
  assert.deepEqual(opsBtns.map((b) => b.label), ['Tạo đơn', 'Hỏi Trợ lý Kho', 'Mở Chuỗi lạnh']);

  // Live render for ldx_auditor hides quick-actions card, export-bar, and alarm Ack/Clear
  const hooks = createMiniHooks();
  const api = {
    auth: { role: 'ldx_auditor', getToken: () => 'tok' },
    async request({ url }) {
      if (url === 'roles:check') return { data: { data: { allowAll: false, actions: { 'latticeOrders:view': true } } } };
      if (url === 'latticePortals:listAccessible') return { data: { data: [{ slug: 'my-hr-cockpit' }] } };
      if (url === 'dxosAi:portalAgents') return { data: { data: { employees: [] } } };
      if (url === 'dxosBlocks:telemetrySeries') {
        return {
          data: {
            data: {
              points: [{ ts: '2026-12-06T01:00:00Z', value: -18 }],
              activeAlarms: [{ id: 5, code: 'ALM-5', severity: 'high', status: 'open', occurrenceCount: 2 }],
            },
          },
        };
      }
      return { data: { data: [] } };
    },
  };
  const client = makeRoleClient(hooks, { role: 'ldx_auditor', actions: { 'latticeOrders:view': true }, api });
  const StudioView = createCreativeStudioView(client, hooks.React, {
    flowEngine: { context: { ai: { async triggerTask() {} } } },
    router: { navigate() {} },
    apiClient: api,
  });
  const blueprintJson = JSON.stringify({
    title: 'Bảng Điều khiển',
    theme: 'swiss-paper',
    columns: 2,
    queries: [{ id: 'temp', kind: 'timeseries', assetId: 1 }],
    widgets: [
      { type: 'timeseries-line', title: 'Nhiệt độ', queryId: 'temp' },
      { type: 'export-bar', title: 'Xuất dữ liệu', collection: 'latticeOrders' },
      { type: 'quick-actions', title: 'Thao tác nhanh', buttons: buttonsInput },
    ],
  });
  hooks.render(StudioView, { model: { props: { blueprintJson } } });
  await settleAsync();
  const tree = resolveTree(hooks.render(StudioView, { model: { props: { blueprintJson } } }));
  const dump = textOf(tree);
  assert.ok(dump.includes('ALM-5'), 'Active alarms must still load & render read-only badge');
  assert.equal(dump.includes('Tạo đơn'), false);
  assert.equal(dump.includes('Xuất CSV'), false);
  assert.equal(dump.includes('Xác nhận (Ack)'), false);
  assert.equal(dump.includes('Đóng (Clear)'), false);
  assert.equal(dump.includes('Thao tác nhanh'), false);
  hooks.unmount();

  // Positive control: OT engineer with latticeTelemetryAlarms:update sees Ack/Clear buttons on the same loaded alarm
  {
    const engHooks = createMiniHooks();
    const engApi = {
      auth: { role: 'ldx_ot_engineer', getToken: () => 'tok' },
      async request({ url }) {
        if (url === 'roles:check') return { data: { data: { allowAll: false, actions: { 'latticeTelemetryAlarms:update': true } } } };
        if (url === 'latticePortals:listAccessible') return { data: { data: [{ slug: 'coldchain' }] } };
        if (url === 'dxosAi:portalAgents') return { data: { data: { employees: [] } } };
        if (url === 'dxosBlocks:telemetrySeries') {
          return {
            data: {
              data: {
                points: [{ ts: '2026-12-06T01:00:00Z', value: -18 }],
                activeAlarms: [{ id: 5, code: 'ALM-5', severity: 'high', status: 'open', occurrenceCount: 2 }],
              },
            },
          };
        }
        return { data: { data: [] } };
      },
    };
    const engClient = makeRoleClient(engHooks, { role: 'ldx_ot_engineer', actions: { 'latticeTelemetryAlarms:update': true }, api: engApi });
    const EngStudioView = createCreativeStudioView(engClient, engHooks.React, { router: { navigate() {} }, apiClient: engApi });
    engHooks.render(EngStudioView, { model: { props: { blueprintJson } } });
    await settleAsync();
    const engTree = resolveTree(engHooks.render(EngStudioView, { model: { props: { blueprintJson } } }));
    const engDump = textOf(engTree);
    assert.ok(engDump.includes('ALM-5'));
    assert.ok(engDump.includes('Xác nhận (Ack)'));
    assert.ok(engDump.includes('Đóng (Clear)'));
    engHooks.unmount();
  }
});

test('R2-4: DxosParaVaultView gates Quick Create form for ldx_director, ldx_auditor, and missing latticeParaDocuments:create', async () => {
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));

  for (const roleCase of [
    { role: 'ldx_director', actions: { 'latticeParaDocuments:view': true }, expectForm: false },
    { role: 'ldx_auditor', actions: { 'latticeParaDocuments:view': true, 'latticeParaDocuments:create': true }, expectForm: false },
    { role: 'ldx_employee', actions: { 'latticeParaDocuments:view': true }, expectForm: false },
    { role: 'ldx_employee', actions: { 'latticeParaDocuments:view': true, 'latticeParaDocuments:create': true }, expectForm: true },
  ]) {
    const hooks = createMiniHooks();
    const api = {
      auth: { role: roleCase.role, getToken: () => 'tok' },
      async request({ url }) {
        if (url === 'roles:check') return { data: { data: { allowAll: false, actions: roleCase.actions } } };
        if (url === 'dxosPara:summary' || url === 'latticePara:summary') return { data: { data: { organizationId: 'cuulong', organizations: ['cuulong'] } } };
        if (url === 'latticeParaDocuments:list') {
          return {
            data: {
              data: [{ id: 1, code: 'SOP-1', title: 'Quy trình chuẩn', paraSpace: 'areas', status: 'published' }],
              meta: { count: 1 },
            },
          };
        }
        return { data: { data: [] } };
      },
    };
    const client = makeRoleClient(hooks, { role: roleCase.role, actions: roleCase.actions, api });
    const models = registerDxosBlockModels(
      client,
      hooks.React,
      {},
      { BlockModel: MockBlockModel },
      { registerModels() {} },
      { apiClient: api },
    );
    const block = new models.DxosParaVaultBlockModel({ props: { title: 'Kho P.A.R.A.', enableQuickCreate: true } });
    let el = block.renderComponent();
    hooks.render(el.type, el.props);
    await settleAsync();
    el = block.renderComponent();
    const tree = resolveTree(hooks.render(el.type, el.props));
    const hasQuickForm = collectNodes(tree).some((n) => n.type === 'form');
    assert.equal(hasQuickForm, roleCase.expectForm, `Quick Create form expectation failed for ${roleCase.role}`);
    assert.ok(textOf(tree).includes('Quy trình chuẩn'));
    hooks.unmount();
  }
});

test('R2-5: DxosRecordWorkbenchView & chatter-panel gate Export, VoucherActions (while preserving PKI/Lineage), Chatter post form, and collections', async () => {
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));

  // Case A: ldx_director on latticeRequests sees PKI/Lineage & read-only Chatter feed, NO export bar (without :export), NO voucher submit, NO chatter form
  {
    const hooks = createMiniHooks();
    const api = {
      auth: { role: 'ldx_director', getToken: () => 'tok' },
      async request({ url }) {
        if (url === 'roles:check') return { data: { data: { allowAll: false, actions: { 'latticeRequests:view': true } } } };
        if (url === 'dxosBlocks:collectionsMeta') {
          return {
            data: {
              data: {
                collections: [
                  { name: 'latticeRequests', title: 'Yêu cầu' },
                  { name: 'latticeIncidentCases', title: 'Sự cố' },
                ],
              },
            },
          };
        }
        if (url === 'latticeRequests:list') return { data: { data: [{ id: 10, code: 'REQ-10', status: 'draft', organizationId: 'cuulong' }] } };
        if (url === 'latticeVoucher:lineage') return { data: { data: { items: [{ id: 10, status: 'draft', organizationId: 'cuulong' }] } } };
        if (url === 'dxosLedger:entries') return { data: { data: { items: [], total: 0 } } };
        if (url === 'latticeChatter:list') return { data: { data: { items: [{ id: 1, entryType: 'comment', authorName: 'staff', body: 'Báo cáo tuần', createdAt: '2026-12-01T10:00:00Z' }] } } };
        return { data: { data: [] } };
      },
    };
    const client = makeRoleClient(hooks, { role: 'ldx_director', actions: { 'latticeRequests:view': true }, api });
    const models = registerDxosBlockModels(
      client,
      hooks.React,
      {},
      { BlockModel: MockBlockModel },
      { registerModels() {} },
      { apiClient: api },
    );
    const wb = new models.DxosRecordWorkbenchBlockModel({
      props: { collection: 'latticeRequests', recordId: '10', showExport: true, showVoucherActions: true, showChatter: true },
    });
    let el = wb.renderComponent();
    hooks.render(el.type, el.props);
    await settleAsync();
    el = wb.renderComponent();
    const tree = resolveTree(hooks.render(el.type, el.props));

    assert.equal(findByTestId(tree, 'dxos-workbench-export-bar'), null);
    assert.equal(findByTestId(tree, 'dxos-voucher-actions'), null);
    assert.ok(findByTestId(tree, 'dxos-workbench-pki-badge'), 'PKI badge must stay visible for read-only roles');
    assert.ok(findByTestId(tree, 'dxos-workbench-lineage-btn'), 'Lineage must stay visible for read-only roles');
    assert.ok(findByTestId(tree, 'dxos-record-chatter'));
    assert.ok(textOf(tree).includes('Báo cáo tuần'));
    assert.equal(collectNodes(findByTestId(tree, 'dxos-record-chatter')).some((n) => n.type === 'form'), false);

    // Collection selector must filter out latticeIncidentCases when driver/director lacks :view
    const colOptions = collectNodes(tree)
      .filter((n) => n.type === 'option')
      .map((n) => n.props?.value)
      .filter(Boolean);
    assert.equal(colOptions.includes('latticeIncidentCases'), false);
    hooks.unmount();
  }

  // Case B: Staff on latticeCustomPayslips (read-only table) hides Export, VoucherActions, and Chatter
  {
    const hooks = createMiniHooks();
    const api = {
      auth: { role: 'ldx_employee', getToken: () => 'tok' },
      async request({ url }) {
        if (url === 'roles:check') return { data: { data: { allowAll: false, actions: { 'latticeCustomPayslips:view': true } } } };
        if (url === 'dxosBlocks:collectionsMeta') return { data: { data: { collections: [{ name: 'latticeCustomPayslips', title: 'Phiếu lương' }] } } };
        if (url === 'latticeCustomPayslips:list') return { data: { data: [{ id: 1, code: 'PAY-1', organizationId: 'cuulong' }] } };
        if (url === 'dxosLedger:entries') return { data: { data: { items: [], total: 0 } } };
        return { data: { data: [] } };
      },
    };
    const client = makeRoleClient(hooks, { role: 'ldx_employee', actions: { 'latticeCustomPayslips:view': true }, api });
    const models = registerDxosBlockModels(
      client,
      hooks.React,
      {},
      { BlockModel: MockBlockModel },
      { registerModels() {} },
      { apiClient: api },
    );
    const wb = new models.DxosRecordWorkbenchBlockModel({
      props: { collection: 'latticeCustomPayslips', recordId: '1', showExport: true, showVoucherActions: true, showChatter: true },
    });
    let el = wb.renderComponent();
    hooks.render(el.type, el.props);
    await settleAsync();
    el = wb.renderComponent();
    const tree = resolveTree(hooks.render(el.type, el.props));
    assert.equal(findByTestId(tree, 'dxos-workbench-export-bar'), null);
    assert.equal(findByTestId(tree, 'dxos-voucher-actions'), null);
    assert.equal(findByTestId(tree, 'dxos-record-chatter'), null);
    hooks.unmount();
  }

  // Case C: Staff on latticeOrders WITH :export and :submit sees Export bar, VoucherActions, and Chatter comment form
  {
    const hooks = createMiniHooks();
    const api = {
      auth: { role: 'ldx_warehouse', getToken: () => 'tok' },
      async request({ url }) {
        if (url === 'roles:check') {
          return { data: { data: { allowAll: false, actions: { 'latticeOrders:view': true, 'latticeOrders:export': true, 'latticeOrders:update': true } } } };
        }
        if (url === 'dxosBlocks:collectionsMeta') return { data: { data: { collections: [{ name: 'latticeOrders', title: 'Đơn hàng' }] } } };
        if (url === 'latticeOrders:list') return { data: { data: [{ id: 2, code: 'ORD-2', status: 'draft', organizationId: 'cuulong' }] } };
        if (url === 'latticeVoucher:lineage') return { data: { data: { items: [{ id: 2, status: 'draft', organizationId: 'cuulong' }] } } };
        if (url === 'dxosLedger:entries') return { data: { data: { items: [], total: 0 } } };
        if (url === 'latticeChatter:list') return { data: { data: { items: [] } } };
        return { data: { data: [] } };
      },
    };
    const client = makeRoleClient(hooks, { role: 'ldx_warehouse', actions: { 'latticeOrders:view': true, 'latticeOrders:export': true, 'latticeOrders:update': true }, api });
    const models = registerDxosBlockModels(
      client,
      hooks.React,
      {},
      { BlockModel: MockBlockModel },
      { registerModels() {} },
      { apiClient: api },
    );
    const wb = new models.DxosRecordWorkbenchBlockModel({
      props: { collection: 'latticeOrders', recordId: '2', showExport: true, showVoucherActions: true, showChatter: true },
    });
    let el = wb.renderComponent();
    hooks.render(el.type, el.props);
    await settleAsync();
    el = wb.renderComponent();
    const tree = resolveTree(hooks.render(el.type, el.props));
    assert.ok(findByTestId(tree, 'dxos-workbench-export-bar'));
    assert.ok(findByTestId(tree, 'dxos-voucher-submit-btn'));
    assert.ok(collectNodes(findByTestId(tree, 'dxos-record-chatter')).some((n) => n.type === 'form'));
    hooks.unmount();
  }
});

test('R2-6: WebGIS resolves incidents CTA via /p/production|/p/qa-haccp, gates out ldx_driver incidents, and hides Digital Twin controls for read-only roles', async () => {
  const { createWebGisBlockView } = require(path.join(PLUGIN_ROOT, 'src/client/webgis-block.js'));
  {
    const hooks = createMiniHooks();
    const navigated = [];
    const api = {
      auth: { role: 'ldx_director', getToken: () => 'tok' },
      async request({ url }) {
        if (url === 'roles:check') return { data: { data: { allowAll: false, actions: { 'latticeAssets:view': true, 'latticeIncidentCases:view': true } } } };
        if (url === 'latticePortals:listAccessible') return { data: { data: [{ slug: 'coldchain' }, { slug: 'production' }, { slug: 'board-cockpit' }] } };
        if (url === 'latticeAssets:list') {
          return {
            data: {
              data: [{
                id: 99,
                organizationId: 'cuulong',
                code: 'CHILL-99',
                name: 'Kho lạnh Cần Thơ',
                lat: 10.04,
                lng: 105.78,
                temperatureC: 12.5,
                targetTempC: 2.0,
                status: 'alarm',
              }],
            },
          };
        }
        if (url === 'latticeIncidentCases:list') {
          return { data: { data: [{ id: 5, assetId: 99, status: 'open', severity: 'critical', title: 'Quá ngưỡng nhiệt' }] } };
        }
        if (url === 'dxosBlocks:twinShadow') {
          return {
            data: {
              data: {
                shadow: {
                  assetId: 99,
                  code: 'CHILL-99',
                  name: 'Kho lạnh Cần Thơ',
                  temperatureC: 12.5,
                  targetTempC: 2.0,
                  level: 'critical',
                  alarmCount: 2,
                  latestAlarm: 'Quá ngưỡng nhiệt',
                },
              },
            },
          };
        }
        return { data: { data: [] } };
      },
    };
    const client = makeRoleClient(hooks, { role: 'ldx_director', actions: { 'latticeAssets:view': true, 'latticeIncidentCases:view': true }, api });
    const View = createWebGisBlockView(client, hooks.React, {}, { router: { navigate: (p) => navigated.push(p) }, apiClient: api });
    hooks.render(View, { model: { props: { showTwinOverlay: true } } });
    await settleAsync();
    const tree = resolveTree(hooks.render(View, { model: { props: { showTwinOverlay: true } } }));

    // Digital Twin mutation button MUST be hidden for ldx_director, status badge stays visible
    assert.equal(findByTestId(tree, 'dxos-webgis-open-twin-drawer-btn'), null);
    assert.ok(findByTestId(tree, 'dxos-webgis-twin-status-badge'));

    // Incident CTA resolves to /p/production (skipping disabled /p/incidents & incidentless /p/coldchain)
    const incidentBtn = collectNodes(tree).find((n) => n.type === 'button' && textOf(n).includes('Mở trang Xử lý Sự cố'));
    assert.ok(incidentBtn);
    incidentBtn.props.onClick();
    assert.deepEqual(navigated, ['/p/production']);
    hooks.unmount();
  }

  // ldx_driver (denied latticeIncidentCases) must NEVER see 'Mở trang Xử lý Sự cố' even when alarm marker is critical
  {
    const hooks = createMiniHooks();
    const api = {
      auth: { role: 'ldx_driver', getToken: () => 'tok' },
      async request({ url }) {
        if (url === 'roles:check') return { data: { data: { allowAll: false, actions: { 'latticeAssets:view': true } } } };
        if (url === 'latticePortals:listAccessible') return { data: { data: [{ slug: 'coldchain' }, { slug: 'production' }] } };
        if (url === 'latticeAssets:list') {
          return {
            data: {
              data: [{
                id: 99,
                organizationId: 'cuulong',
                code: 'CHILL-99',
                name: 'Xe lạnh 01',
                lat: 10.04,
                lng: 105.78,
                temperatureC: 12.5,
                targetTempC: 2.0,
                status: 'alarm',
              }],
            },
          };
        }
        return { data: { data: [] } };
      },
    };
    const client = makeRoleClient(hooks, { role: 'ldx_driver', actions: { 'latticeAssets:view': true }, api });
    const View = createWebGisBlockView(client, hooks.React, {}, { router: { navigate() {} }, apiClient: api });
    hooks.render(View, { model: { props: { showTwinOverlay: true } } });
    await settleAsync();
    const tree = resolveTree(hooks.render(View, { model: { props: { showTwinOverlay: true } } }));
    assert.equal(collectNodes(tree).some((n) => n.type === 'button' && textOf(n).includes('Mở trang Xử lý Sự cố')), false);
    hooks.unmount();
  }
});

test('R2-7: DxosAiProposalView gates decision buttons by latticeAgentProposals:update & excludes read-only roles', async () => {
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));

  for (const roleCase of [
    { role: 'ldx_plant_ops', actions: { 'latticeIncidentCases:view': true, 'latticeAgentProposals:view': true }, expectButtons: false },
    { role: 'ldx_director', actions: { 'latticeIncidentCases:view': true, 'latticeAgentProposals:view': true }, expectButtons: false },
    { role: 'ldx_auditor', actions: { 'latticeIncidentCases:view': true, 'latticeAgentProposals:view': true, 'latticeAgentProposals:update': true }, expectButtons: false },
    { role: 'ldx_admin', actions: { 'latticeIncidentCases:view': true, 'latticeAgentProposals:update': true }, expectButtons: true },
  ]) {
    const hooks = createMiniHooks();
    const api = {
      auth: { role: roleCase.role, getToken: () => 'tok' },
      async request({ url }) {
        if (url === 'roles:check') return { data: { data: { allowAll: false, actions: roleCase.actions } } };
        if (url === 'dxosBlocks:proposals') {
          return {
            data: {
              data: {
                items: [{
                  id: 42,
                  targetCollection: 'latticeIncidentCases',
                  targetRecordId: 7,
                  state: 'proposed',
                  agentName: 'AI Ops',
                  recommendation: 'Kiểm tra van lạnh',
                }],
              },
            },
          };
        }
        return { data: { data: [] } };
      },
    };
    const client = makeRoleClient(hooks, { role: roleCase.role, actions: roleCase.actions, api });
    const models = registerDxosBlockModels(
      client,
      hooks.React,
      {},
      { BlockModel: MockBlockModel },
      { registerModels() {} },
      { apiClient: api },
    );
    const propBlock = new models.DxosAiProposalBlockModel({ props: { targetCollection: 'latticeIncidentCases' } });
    let el = propBlock.renderComponent();
    hooks.render(el.type, el.props);
    await settleAsync();
    el = propBlock.renderComponent();
    const tree = resolveTree(hooks.render(el.type, el.props));
    assert.equal(Boolean(findByTestId(tree, 'dxos-proposal-approve-42')), roleCase.expectButtons, `Proposal buttons mismatch for ${roleCase.role}`);
    assert.equal(Boolean(findByTestId(tree, 'dxos-proposal-reject-toggle-42')), roleCase.expectButtons);
    assert.ok(textOf(tree).includes('Kiểm tra van lạnh'));
    hooks.unmount();
  }
});

test('R2-8: Kanban, WMS Ops, and WorkflowTasks hide mutation controls & inaccessible admin CTAs for read-only roles', async () => {
  const { createKanbanScheduleBlockView } = require(path.join(PLUGIN_ROOT, 'src/client/kanban-schedule-block.js'));
  const { createWmsOpsBlockView } = require(path.join(PLUGIN_ROOT, 'src/client/wms-ops-block.js'));
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));

  // 1) Kanban for ldx_auditor
  {
    const hooks = createMiniHooks();
    const api = {
      auth: { role: 'ldx_auditor', getToken: () => 'tok' },
      async request({ url }) {
        if (url === 'roles:check') return { data: { data: { allowAll: false, actions: { 'latticeOrders:view': true } } } };
        if (url === 'latticePortals:listAccessible') return { data: { data: [{ slug: 'my-hr-cockpit' }] } };
        if (url === 'latticeOrders:list') return { data: { data: [{ id: 15, code: 'ORD-15', name: 'Đơn A', status: 'draft' }] } };
        return { data: { data: [] } };
      },
    };
    const client = makeRoleClient(hooks, { role: 'ldx_auditor', actions: { 'latticeOrders:view': true }, api });
    const KanbanView = createKanbanScheduleBlockView(client, hooks.React, {}, { router: { navigate() {} }, apiClient: api });
    hooks.render(KanbanView, { model: { props: { collection: 'latticeOrders', viewMode: 'kanban' } } });
    await settleAsync();
    const tree = resolveTree(hooks.render(KanbanView, { model: { props: { collection: 'latticeOrders', viewMode: 'kanban' } } }));
    const card = findByTestId(tree, 'dxos-kanban-card-15');
    assert.ok(card);
    assert.equal(card.props.draggable, false);
    assert.equal(findByTestId(tree, 'dxos-kanban-submit-15'), null);
    assert.equal(findByTestId(tree, 'dxos-kanban-cancel-15'), null);
    hooks.unmount();
  }

  // 2) WMS Ops for ldx_director
  {
    const hooks = createMiniHooks();
    const api = {
      auth: { role: 'ldx_director', getToken: () => 'tok' },
      async request({ url }) {
        if (url === 'roles:check') return { data: { data: { allowAll: false, actions: { 'latticeStockLots:view': true } } } };
        if (url === 'dxosWms:lots' || url === 'latticeStockLots:list') {
          return { data: { data: { items: [{ id: 3, lotCode: 'LOT-03', sku: 'VAC-1', qtyAvailable: 50, status: 'hold_mkt' }] } } };
        }
        return { data: { data: [] } };
      },
    };
    const client = makeRoleClient(hooks, { role: 'ldx_director', actions: { 'latticeStockLots:view': true }, api });
    const WmsView = createWmsOpsBlockView(client, hooks.React, {}, { apiClient: api });
    hooks.render(WmsView, { model: { props: { showBulkImport: true } } });
    await settleAsync();
    const tree = resolveTree(hooks.render(WmsView, { model: { props: { showBulkImport: true } } }));
    assert.ok(textOf(tree).includes('LOT-03'));
    assert.equal(findByTestId(tree, 'dxos-wms-ops-fefo-form'), null);
    assert.equal(findByTestId(tree, 'dxos-wms-ops-issue-form'), null);
    assert.equal(findByTestId(tree, 'dxos-wms-ops-mkt-form'), null);
    assert.equal(findByTestId(tree, 'dxos-wms-release-lot-LOT-03'), null);
    assert.equal(findByTestId(tree, 'dxos-wms-ops-tab-import'), null);
    hooks.unmount();
  }

  // 2b) WMS Ops for ldx_qa_manager (has latticeStockLots:update): sees Mở khóa QA only, NOT FEFO/Issue/MKT/Bulk Import
  {
    const hooks = createMiniHooks();
    const api = {
      auth: { role: 'ldx_qa_manager', getToken: () => 'tok' },
      async request({ url }) {
        if (url === 'roles:check') return { data: { data: { allowAll: false, actions: { 'latticeStockLots:view': true, 'latticeStockLots:update': true } } } };
        if (url === 'dxosWms:lots' || url === 'latticeStockLots:list') {
          return { data: { data: { items: [{ id: 3, lotCode: 'LOT-03', sku: 'VAC-1', qtyAvailable: 50, status: 'hold_mkt' }] } } };
        }
        return { data: { data: [] } };
      },
    };
    const client = makeRoleClient(hooks, { role: 'ldx_qa_manager', actions: { 'latticeStockLots:view': true, 'latticeStockLots:update': true }, api });
    const WmsView = createWmsOpsBlockView(client, hooks.React, {}, { apiClient: api });
    hooks.render(WmsView, { model: { props: { showBulkImport: true } } });
    await settleAsync();
    const tree = resolveTree(hooks.render(WmsView, { model: { props: { showBulkImport: true } } }));
    assert.ok(textOf(tree).includes('LOT-03'));
    assert.ok(findByTestId(tree, 'dxos-wms-release-lot-LOT-03'), 'ldx_qa_manager must see Mở khóa QA button on held lot');
    assert.equal(findByTestId(tree, 'dxos-wms-select-lot-LOT-03'), null);
    assert.equal(findByTestId(tree, 'dxos-wms-ops-fefo-form'), null);
    assert.equal(findByTestId(tree, 'dxos-wms-ops-issue-form'), null);
    assert.equal(findByTestId(tree, 'dxos-wms-ops-mkt-form'), null);
    assert.equal(findByTestId(tree, 'dxos-wms-ops-tab-import'), null);
    hooks.unmount();
  }

  // 3) WorkflowTasks for ldx_auditor hides Mở tất cả (/admin/lattice-workspace) and task submit buttons
  {
    const hooks = createMiniHooks();
    const api = {
      auth: { role: 'ldx_auditor', getToken: () => 'tok' },
      async request({ url }) {
        if (url === 'roles:check') return { data: { data: { allowAll: false, actions: {} } } };
        if (url === 'latticePortals:listAccessible') return { data: { data: [{ slug: 'my-hr-cockpit' }] } };
        if (url === 'workflowManualTasks:listMine' || url === 'workflowManualTasks:list') {
          return {
            data: {
              data: [{
                id: 88,
                status: 0,
                node: { title: 'Duyệt chứng từ', config: { forms: { f1: { actions: [{ key: 'approve', title: 'Duyệt' }] } } } },
              }],
            },
          };
        }
        return { data: { data: [] } };
      },
    };
    const client = makeRoleClient(hooks, { role: 'ldx_auditor', actions: {}, api });
    const models = registerDxosBlockModels(
      client,
      hooks.React,
      {},
      { BlockModel: MockBlockModel },
      { registerModels() {} },
      { apiClient: api },
    );
    const tasksBlock = new models.DxosWorkflowTasksBlockModel({ props: {} });
    let el = tasksBlock.renderComponent();
    hooks.render(el.type, el.props);
    await settleAsync();
    el = tasksBlock.renderComponent();
    const tree = resolveTree(hooks.render(el.type, el.props));
    assert.ok(textOf(tree).includes('Duyệt chứng từ'), 'Task #88 must render read-only in WorkflowTasks');
    assert.equal(textOf(tree).includes('Mở tất cả'), false);
    assert.equal(findByTestId(tree, 'dxos-workflow-task-action-88-approve'), null);
    hooks.unmount();
  }
});

test('R2-9: useDxosAccessContext & DxosKpiMetricView keep stable permissions/return identity across fresh useACL wrappers (no :list infinite loop)', async () => {
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));
  const { useDxosAccessContext } = require(path.join(PLUGIN_ROOT, 'src/client/blocks-helpers.js'));

  const hooks = createMiniHooks();
  let listCalls = 0;
  let aclBuildCount = 0;
  const api = {
    auth: { role: 'ldx_manager', getToken: () => 'tok' },
    async request({ url }) {
      if (url === 'roles:check') {
        return { data: { data: { allowAll: false, actions: { 'latticeOrders:view': true } } } };
      }
      if (url === 'latticePortals:listAccessible') {
        return { data: { data: [{ slug: 'coldchain' }] } };
      }
      if (url === 'latticeOrders:list') {
        listCalls += 1;
        return { data: { data: [], meta: { count: 12 } } };
      }
      return { data: { data: [] } };
    },
  };

  // Fresh objects returned on EVERY render (simulating unmemoized NocoBase useACL/useUIConfigurationPermissions wrappers)
  const unstableClient = {
    useAPIClient: () => api,
    useCurrentUserContext: () => ({ data: { currentRole: 'ldx_manager' } }),
    useUIConfigurationPermissions: () => {
      aclBuildCount += 1;
      return { allowAll: false, actions: { 'latticeOrders:view': true } };
    },
    useACL: () => ({
      allowAll: false,
      actions: { 'latticeOrders:view': true },
      can: () => true,
    }),
    useAllAccessDesktopRoutes: () => ({ allAccessRoutes: [{ path: '/p/coldchain', type: 'portal' }] }),
  };

  // 1) Verify hook identity stability directly across 4 re-renders
  const hookResults = [];
  function Probe() {
    hookResults.push(useDxosAccessContext(unstableClient, hooks.React, api, {}));
    return null;
  }
  hooks.render(Probe, {});
  await settleAsync();
  hooks.render(Probe, {});
  hooks.render(Probe, {});
  hooks.render(Probe, {});
  assert.ok(aclBuildCount >= 4);
  assert.equal(hookResults[1], hookResults[2], 'accessCtx identity must remain stable when grants are unchanged');
  assert.equal(hookResults[2], hookResults[3], 'accessCtx identity must remain stable on subsequent renders');
  assert.equal(hookResults[1].permissions, hookResults[2].permissions, 'permissions ref must remain stable');
  hooks.unmount();

  // 2) Verify DxosKpiMetricView triggers latticeOrders:list only ONCE across repeated re-renders
  const kpiHooks = createMiniHooks();
  const models = registerDxosBlockModels(
    unstableClient,
    kpiHooks.React,
    {},
    { BlockModel: MockBlockModel },
    { registerModels() {} },
    { router: { navigate() {} }, apiClient: api },
  );
  const kpi = new models.DxosKpiMetricBlockModel({
    props: {
      title: 'KPI Ổn định',
      metricsJson: JSON.stringify([{ label: 'Đơn hàng', collection: 'latticeOrders', targetPath: '/p/coldchain' }]),
    },
  });
  for (let i = 0; i < 6; i += 1) {
    const el = kpi.renderComponent();
    kpiHooks.render(el.type, el.props);
    await settleAsync(10);
  }
  assert.equal(listCalls, 1, `Expected latticeOrders:list exactly once across 6 re-renders, got ${listCalls}`);
  kpiHooks.unmount();
});
