/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const path = require('node:path');

const FOUNDATION_ROOT = path.resolve(__dirname, '..');
const DXOS_AI_ROOT = path.resolve(FOUNDATION_ROOT, '../plugin-dxos-ai');
const DXOS_BLOCKS_ROOT = path.resolve(FOUNDATION_ROOT, '../plugin-dxos-blocks');

function findNode(node, predicate) {
  if (!node || typeof node !== 'object') return null;
  if (predicate(node)) return node;
  if (typeof node.type === 'function') return findNode(node.type(node.props), predicate);
  const children = Array.isArray(node.children) ? node.children.flat(Infinity) : [];
  for (const child of children) {
    const hit = findNode(child, predicate);
    if (hit) return hit;
  }
  return null;
}

function makeStatefulHarness() {
  const slots = [];
  const refs = [];
  const effects = [];
  const memos = [];
  const cleanups = [];
  let sIdx = 0;
  let rIdx = 0;
  let eIdx = 0;
  let mIdx = 0;

  const depsChanged = (prev, next) => !prev || !next || prev.length !== next.length || next.some((d, i) => d !== prev[i]);

  const React = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (init) => {
      const i = sIdx++;
      if (!(i in slots)) slots[i] = typeof init === 'function' ? init() : init;
      return [slots[i], (v) => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }];
    },
    useRef: (init) => {
      const i = rIdx++;
      if (!(i in refs)) refs[i] = { current: init };
      return refs[i];
    },
    useEffect: (fn, deps) => {
      const i = eIdx++;
      effects[i] = {
        fn,
        deps,
        prevCleanup: effects[i]?.prevCleanup,
        changed: !effects[i] || depsChanged(effects[i].deps, deps),
      };
    },
    useMemo: (fn, deps) => {
      const i = mIdx++;
      if (!memos[i] || depsChanged(memos[i].deps, deps)) {
        memos[i] = { value: fn(), deps };
      }
      return memos[i].value;
    },
    useCallback: (fn, deps) => {
      const i = mIdx++;
      if (!memos[i] || depsChanged(memos[i].deps, deps)) {
        memos[i] = { value: fn, deps };
      }
      return memos[i].value;
    },
  };

  const render = (Comp, props = {}) => {
    sIdx = 0;
    rIdx = 0;
    eIdx = 0;
    mIdx = 0;
    const tree = Comp(props);
    for (const ef of effects) {
      if (ef && ef.changed) {
        ef.changed = false;
        if (typeof ef.prevCleanup === 'function') {
          try { ef.prevCleanup(); } catch {}
          ef.prevCleanup = null;
        }
        const cln = ef.fn();
        if (typeof cln === 'function') {
          ef.prevCleanup = cln;
          cleanups.push(cln);
        }
      }
    }
    return tree;
  };

  const cleanup = () => {
    while (cleanups.length) {
      try { cleanups.pop()(); } catch {}
    }
  };

  return { React, render, cleanup, slots };
}

test('M4.1 migration 20261210000100 seeds latticeOrganizations + editable workspace flowModels idempotently', async () => {
  const MigrationCls = require(path.join(
    FOUNDATION_ROOT,
    'src/server/migrations/20261210000100-editable-workspace-home-and-orgs.js',
  ));

  const store = {
    latticeOrganizations: [],
    desktopRoutes: [],
    roles: [{ name: 'root' }, { name: 'admin' }, { name: 'member' }, { name: 'ldx_operator' }],
    rolesDesktopRoutes: [],
    flowModels: [],
    flowModelTreePath: [],
  };
  let nextRouteId = 100;
  let createCalls = 0;

  const makeRepo = (name) => ({
    async find({ filter = {} } = {}) {
      return store[name].filter((row) => Object.entries(filter).every(([k, v]) => row[k] === v));
    },
    async findOne({ filter = {} } = {}) {
      return store[name].find((row) => Object.entries(filter).every(([k, v]) => row[k] === v)) || null;
    },
    async create({ values }) {
      createCalls += 1;
      const row = { ...values };
      if (name === 'desktopRoutes' && row.id == null) row.id = nextRouteId++;
      store[name].push(row);
      return row;
    },
    async destroy({ filter = {} } = {}) {
      const matches = (row) => Object.entries(filter).every(([k, cond]) => (cond && typeof cond === 'object' && '$in' in cond ? cond.$in.includes(row[k]) : row[k] === cond));
      store[name] = store[name].filter((r) => !matches(r));
    },
  });

  const mockDb = {
    getRepository: (name) => (store[name] ? makeRepo(name) : null),
  };

  const migration = new MigrationCls();
  migration.context = { db: mockDb };

  await migration.up();
  const firstCreates = createCalls;
  assert.ok(firstCreates > 0);

  // Verify latticeOrganizations seed
  assert.equal(store.latticeOrganizations.length, 1);
  assert.deepEqual(store.latticeOrganizations[0].organizationId, 'native-ui-lab');
  assert.equal(store.latticeOrganizations[0].name, 'Công ty Chuỗi lạnh Y tế Mekong MedCold');
  assert.equal(store.latticeOrganizations[0].region, 'VN');
  assert.equal(store.latticeOrganizations[0].status, 'active');
  assert.equal(store.latticeOrganizations[0].active, true);

  // Verify desktopRoutes & flowModels hierarchy & tree paths
  const pageRoute = store.desktopRoutes.find((r) => r.schemaUid === 'ldx-workspace-home-page');
  const tabRoute = store.desktopRoutes.find((r) => r.schemaUid === 'ldx-workspace-home-tab');
  assert.equal(pageRoute?.type, 'flowPage');
  assert.equal(tabRoute?.type, 'tabs');
  assert.equal(tabRoute?.parentId, pageRoute.id);
  assert.equal(store.rolesDesktopRoutes.length, 4);

  const grid = store.flowModels.find((m) => m.uid === 'ldx-workspace-home-grid');
  assert.ok(grid);
  assert.equal(grid.name, 'ldx-workspace-home-grid');
  assert.deepEqual(Object.keys(grid).sort(), ['name', 'options', 'uid']);
  assert.equal(grid.options.use, 'BlockGridModel');
  assert.equal(grid.options.parentId, 'ldx-workspace-home-tab');
  assert.ok(store.flowModels.some((m) => m.options.use === 'RootPageModel' && m.options.parentId === 'ldx-workspace-home-page'));
  assert.ok(store.flowModels.some((m) => m.options.use === 'PageTabModel' && m.uid === 'ldx-workspace-home-tab'));
  const heroModel = store.flowModels.find((m) => m.uid === 'ldx-ws-home-hero');
  const kpiModel = store.flowModels.find((m) => m.uid === 'ldx-ws-home-kpi');
  const proposalModel = store.flowModels.find((m) => m.uid === 'ldx-ws-home-approvals');
  const tasksModel = store.flowModels.find((m) => m.uid === 'ldx-ws-home-tasks');
  assert.ok(heroModel?.options?.props?.actionsJson, 'ldx-ws-home-hero must use actionsJson');
  assert.equal(kpiModel?.options?.props?.collection, 'latticeOrders', 'ldx-ws-home-kpi must use latticeOrders');
  assert.equal(kpiModel?.options?.props?.metric, 'count');
  assert.equal(proposalModel?.options?.use, 'DxosAiProposalBlockModel', 'Must use DxosAiProposalBlockModel instead of DxosProposalListBlockModel');
  assert.equal(proposalModel?.options?.props?.state, 'proposed');
  assert.equal(proposalModel?.options?.props?.pageSize, 10);
  assert.equal(proposalModel?.options?.props?.showEvidence, true);
  assert.equal(tasksModel?.options?.use, 'DxosWorkflowTasksBlockModel');
  assert.equal(tasksModel?.options?.props?.pageSize, 15);
  assert.ok(store.flowModelTreePath.some((p) => p.ancestor === 'ldx-workspace-home-page' && p.descendant === 'ldx-workspace-home-grid' && p.depth === 2));
  assert.ok(store.flowModelTreePath.some((p) => p.ancestor === 'ldx-workspace-home-grid' && p.descendant === 'ldx-ws-home-approvals' && p.depth === 1));

  // Simulate admin customizing grid -> second run MUST NOT overwrite or duplicate
  grid.options.props.customMarker = 'kept';
  await migration.up();
  assert.equal(createCalls, firstCreates, 'Second migration run must be 100% idempotent');
  assert.equal(store.flowModels.find((m) => m.uid === 'ldx-workspace-home-grid').options.props.customMarker, 'kept');

  // Verify upsertModel path + repair of legacy broken seeds & reversible down()
  const upsertCalls = [];
  const legacyStore = {
    latticeOrganizations: [{ organizationId: 'native-ui-lab', name: 'Mekong' }],
    desktopRoutes: [{ id: 1, schemaUid: 'ldx-workspace-home-page', type: 'flowPage' }, { id: 2, parentId: 1, schemaUid: 'ldx-workspace-home-tab', type: 'tabs' }],
    roles: [],
    rolesDesktopRoutes: [],
    flowModels: [
      { uid: 'ldx-ws-home-approvals', name: 'ldx-ws-home-approvals', options: { use: 'DxosProposalListBlockModel', props: {} } },
      { uid: 'ldx-ws-home-kpi', name: 'ldx-ws-home-kpi', options: { use: 'DxosKpiMetricBlockModel', props: { collection: 'latticeWorkOrders' } } },
    ],
    flowModelTreePath: [],
  };
  const migrationUpsert = new MigrationCls();
  migrationUpsert.context = {
    db: {
      getRepository: (name) => {
        if (name === 'flowModels') {
          return {
            async findOne({ filter = {} } = {}) { return legacyStore.flowModels.find((r) => r.uid === filter.uid) || null; },
            async upsertModel(spec) {
              upsertCalls.push(spec);
              const idx = legacyStore.flowModels.findIndex((r) => r.uid === spec.uid);
              const row = { uid: spec.uid, name: spec.uid, options: spec };
              if (idx >= 0) legacyStore.flowModels[idx] = row;
              else legacyStore.flowModels.push(row);
            },
            async destroy({ filter = {} } = {}) {
              const uids = filter?.uid?.$in || [];
              legacyStore.flowModels = legacyStore.flowModels.filter((r) => !uids.includes(r.uid));
            },
          };
        }
        return {
          async find({ filter = {} } = {}) { return (legacyStore[name] || []).filter((r) => Object.entries(filter).every(([k, v]) => r[k] === v)); },
          async findOne({ filter = {} } = {}) { return (legacyStore[name] || []).find((r) => Object.entries(filter).every(([k, v]) => r[k] === v)) || null; },
          async create({ values }) { (legacyStore[name] ||= []).push({ ...values }); return values; },
          async destroy() {},
        };
      },
    },
  };
  await migrationUpsert.up();
  assert.ok(upsertCalls.some((c) => c.uid === 'ldx-ws-home-approvals' && c.use === 'DxosAiProposalBlockModel' && c.props?.state === 'proposed'), 'Must repair legacy DxosProposalListBlockModel via upsertModel');
  assert.ok(upsertCalls.some((c) => c.uid === 'ldx-ws-home-kpi' && c.props?.collection === 'latticeOrders'), 'Must repair legacy latticeWorkOrders via upsertModel');

  // Verify repair when state was previously seeded as invalid 'pending'
  upsertCalls.length = 0;
  legacyStore.flowModels[0] = { uid: 'ldx-ws-home-approvals', name: 'ldx-ws-home-approvals', options: { use: 'DxosAiProposalBlockModel', props: { state: 'pending' } } };
  await migrationUpsert.up();
  assert.ok(upsertCalls.some((c) => c.uid === 'ldx-ws-home-approvals' && c.props?.state === 'proposed'), 'Must repair legacy state=pending to state=proposed');

  await migration.down();
  assert.equal(store.flowModels.length, 0);
  assert.equal(store.flowModelTreePath.length, 0);
});

test('M4.2 native-workspace renders editable BlockGridModel, removes Lối tắt ứng dụng, unlocks Visual UI Editor for Admins, and connects workspace SSE', async () => {
  const { createNativeWorkspace, WORKSPACE_PATH } = require(path.join(FOUNDATION_ROOT, 'src/client/native-workspace.js'));
  const origWin = globalThis.window;
  const origDoc = globalThis.document;
  const origFetch = globalThis.fetch;

  try {
    const winListeners = new Map();
    const mockWin = {
      location: { pathname: WORKSPACE_PATH, search: '' },
      addEventListener: (ev, fn) => {
        if (!winListeners.has(ev)) winListeners.set(ev, new Set());
        winListeners.get(ev).add(fn);
      },
      removeEventListener: (ev, fn) => winListeners.get(ev)?.delete(fn),
      dispatchEvent: (ev) => {
        const list = winListeners.get(ev?.type);
        if (list) for (const fn of [...list]) fn(ev);
      },
    };
    globalThis.window = mockWin;
    globalThis.document = { title: '', visibilityState: 'visible' };

    const sseUrls = [];
    globalThis.fetch = async function strictFetch(url) {
      if (this !== globalThis) {
        throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      }
      sseUrls.push(url);
      return {
        ok: true,
        status: 200,
        body: {
          getReader: () => ({
            read: () => new Promise(() => {}),
            cancel: async () => {},
          }),
        },
      };
    };

    const hAdmin = makeStatefulHarness();
    const routes = new Map();
    let enabledCalls = 0;
    let disabledCalls = 0;
    const designableCalls = [];
    const loadedCalls = [];
    const contextDefines = [];
    const fakeGridModel = {
      uid: 'ldx-workspace-home-grid',
      props: { rows: {} },
      context: {
        defineProperty: (key, desc) => { contextDefines.push({ key, value: desc?.value }); },
      },
    };
    const FakeFlowModelRenderer = ({ model, showFlowSettings }) => hAdmin.React.createElement(
      'div',
      { 'data-testid': 'rendered-flow-model', 'data-uid': model.uid, 'data-show-flow-settings': String(Boolean(showFlowSettings)) },
      'Editable Grid',
    );

    const antd = Object.fromEntries(['Button', 'Input', 'Alert', 'Empty', 'Tabs', 'ConfigProvider'].map((n) => [n, n]));
    const router = {
      Link: 'Link',
      Outlet: 'Outlet',
      useLocation: () => ({ pathname: WORKSPACE_PATH, search: '' }),
      useNavigate: () => () => {},
    };

    createNativeWorkspace(
      {
        useAPIClient: () => ({
          auth: { role: 'admin', getToken: () => 'tok-admin' },
          getBaseURL: () => '/api/',
          request: async () => ({ data: { data: { items: [] } } }),
        }),
        useAllAccessDesktopRoutes: () => ({ refresh: async () => {}, allAccessRoutes: [] }),
        useUIConfigurationPermissions: () => ({ allowConfigUI: true }),
        useDesignable: () => ({ setDesignable: (v) => designableCalls.push(v) }),
        FlowModelRenderer: FakeFlowModelRenderer,
        SchemaComponent: 'NativeSchema',
        PagePopups: 'NativePopups',
      },
      hAdmin.React,
      antd,
      {
        router: { add: (name, route) => routes.set(name, route) },
        flowEngine: {
          flowSettings: {
            enabled: false,
            enable: () => { enabledCalls += 1; },
            disable: () => { disabledCalls += 1; },
          },
          loadModel: async (arg) => {
            assert.ok(arg && typeof arg === 'object' && typeof arg.uid === 'string', 'flowEngine.loadModel must receive { uid } object matching NocoBase 2.2.50 FlowEngine.loadModel');
            loadedCalls.push(arg);
            return fakeGridModel;
          },
        },
      },
      router,
    );

    const Landing = routes.get('admin.lattice-workspace').Component;
    let tree = hAdmin.render(Landing);
    await new Promise((r) => setTimeout(r, 15));
    tree = hAdmin.render(Landing);

    assert.ok(loadedCalls.some((c) => c.uid === 'ldx-workspace-home-grid'));
    assert.ok(findNode(tree, (n) => n.props?.['data-testid'] === 'ldx-workspace-editable-grid'));
    assert.ok(findNode(tree, (n) => n.props?.['data-testid'] === 'rendered-flow-model' && n.props?.['data-uid'] === 'ldx-workspace-home-grid'));

    const serialized = JSON.stringify(tree);
    assert.equal(serialized.includes('Lối tắt ứng dụng'), false, 'Hardcoded Lối tắt ứng dụng must be removed');
    assert.equal(serialized.includes('Xem tất cả ứng dụng →'), false, 'Hardcoded Xem tất cả ứng dụng link must be removed');
    assert.ok(sseUrls.some((u) => u.includes('dxosAi:surfaceEvents?portalSlug=workspace')), 'Must open workspace SSE');

    const toggleBtn = findNode(tree, (n) => n.props?.['data-testid'] === 'ldx-workspace-ui-editor-toggle');
    assert.ok(toggleBtn, 'Admin must see Visual UI Editor toggle on /admin/lattice-workspace');
    toggleBtn.props.onClick();
    assert.equal(enabledCalls, 1, 'Clicking Visual UI Editor toggle unlocks flowSettings.enable()');
    assert.ok(designableCalls.includes(true), 'Clicking toggle must sync useDesignable().setDesignable(true)');
    tree = hAdmin.render(Landing);
    const toggleOffBtn = findNode(tree, (n) => n.props?.['data-testid'] === 'ldx-workspace-ui-editor-toggle');
    toggleOffBtn.props.onClick();
    assert.equal(disabledCalls, 1);
    assert.ok(designableCalls.includes(false), 'Clicking toggle off must sync useDesignable().setDesignable(false)');
    hAdmin.cleanup();

    // Non-admin does NOT get UI Editor toggle
    const hEmp = makeStatefulHarness();
    const empRoutes = new Map();
    createNativeWorkspace(
      {
        useAPIClient: () => ({
          auth: { role: 'ldx_employee', getToken: () => 'tok-emp' },
          request: async () => ({ data: { data: { items: [] } } }),
        }),
        useAllAccessDesktopRoutes: () => ({ refresh: async () => {}, allAccessRoutes: [] }),
        useUIConfigurationPermissions: () => ({ allowConfigUI: false }),
        SchemaComponent: 'NativeSchema',
        PagePopups: 'NativePopups',
      },
      hEmp.React,
      antd,
      { router: { add: (name, route) => empRoutes.set(name, route) } },
      router,
    );
    const empTree = hEmp.render(empRoutes.get('admin.lattice-workspace').Component);
    assert.equal(findNode(empTree, (n) => n.props?.['data-testid'] === 'ldx-workspace-ui-editor-toggle'), null);
    assert.equal(JSON.stringify(empTree).includes('Lối tắt ứng dụng'), false);
    hEmp.cleanup();
  } finally {
    globalThis.window = origWin;
    globalThis.document = origDoc;
    globalThis.fetch = origFetch;
  }
});

test('P0 RBAC: native-workspace skips flowEngine.loadModel(ldx-workspace-home-grid) for ldx_* roles without flowModels/UI configure permission', async () => {
  const { createNativeWorkspace, WORKSPACE_PATH } = require(path.join(FOUNDATION_ROOT, 'src/client/native-workspace.js'));
  const origWin = globalThis.window;
  const origDoc = globalThis.document;
  globalThis.window = { location: { pathname: WORKSPACE_PATH, search: '' }, addEventListener() {}, removeEventListener() {} };
  globalThis.document = { title: '', visibilityState: 'visible' };
  const antd = Object.fromEntries(['Button', 'Input', 'Alert', 'Empty', 'Tabs', 'ConfigProvider'].map((n) => [n, n]));
  const router = {
    Link: 'Link',
    Outlet: 'Outlet',
    useLocation: () => ({ pathname: WORKSPACE_PATH, search: '' }),
    useNavigate: () => () => {},
  };

  try {
  for (const role of ['ldx_driver', 'ldx_director', 'ldx_admin', 'ldx_employee']) {
    // Case A: allowConfigUI === false (live NocoBase state for all 18 ldx_* roles)
    const hDenied = makeStatefulHarness();
    const deniedRoutes = new Map();
    const loadCallsDenied = [];
    createNativeWorkspace(
      {
        useAPIClient: () => ({
          auth: { role, getToken: () => 'tok-ldx' },
          request: async () => ({ data: { data: { items: [] } } }),
        }),
        useAllAccessDesktopRoutes: () => ({ refresh: async () => {}, allAccessRoutes: [] }),
        useUIConfigurationPermissions: () => ({ allowConfigUI: false }),
        FlowModelRenderer: () => hDenied.React.createElement('div', { 'data-testid': 'unexpected-flow-grid' }),
        SchemaComponent: 'NativeSchema',
        PagePopups: 'NativePopups',
      },
      hDenied.React,
      antd,
      {
        router: { add: (name, route) => deniedRoutes.set(name, route) },
        flowEngine: {
          getModel: () => ({ uid: 'ldx-workspace-home-grid' }),
          loadModel: async (arg) => {
            loadCallsDenied.push(arg);
            throw Object.assign(new Error('No permissions'), { status: 403 });
          },
        },
      },
      router,
    );
    const DeniedLanding = deniedRoutes.get('admin.lattice-workspace').Component;
    hDenied.render(DeniedLanding);
    await new Promise((r) => setTimeout(r, 15));
    const deniedTree = hDenied.render(DeniedLanding);
    assert.equal(loadCallsDenied.length, 0, `${role} with allowConfigUI=false must NEVER call loadModel`);
    assert.equal(findNode(deniedTree, (n) => n.props?.['data-testid'] === 'ldx-workspace-editable-grid'), null);
    assert.ok(findNode(deniedTree, (n) => n.type === 'Tabs'), `${role} must fall back cleanly to native workspace home view`);
    hDenied.cleanup();

    // Case B: useUIConfigurationPermissions unavailable -> ldx_* roles (incl. ldx_admin) still do not call loadModel without roles:check allowConfigure/allowAll/ui.*
    const hNoHook = makeStatefulHarness();
    const noHookRoutes = new Map();
    const loadCallsNoHook = [];
    createNativeWorkspace(
      {
        useAPIClient: () => ({
          auth: { role, getToken: () => 'tok-ldx' },
          request: async (req) => (req.url === 'roles:check' ? { data: { data: { allowAll: false, allowConfigure: false, snippets: [] } } } : { data: { data: { items: [] } } }),
        }),
        useAllAccessDesktopRoutes: () => ({ refresh: async () => {}, allAccessRoutes: [] }),
        SchemaComponent: 'NativeSchema',
        PagePopups: 'NativePopups',
      },
      hNoHook.React,
      antd,
      {
        router: { add: (name, route) => noHookRoutes.set(name, route) },
        flowEngine: {
          loadModel: async (arg) => {
            loadCallsNoHook.push(arg);
            return { uid: 'ldx-workspace-home-grid' };
          },
        },
      },
      router,
    );
    const NoHookLanding = noHookRoutes.get('admin.lattice-workspace').Component;
    hNoHook.render(NoHookLanding);
    await new Promise((r) => setTimeout(r, 15));
    const noHookTree = hNoHook.render(NoHookLanding);
    assert.equal(loadCallsNoHook.length, 0, `${role} without allowConfigUI/allowConfigure must NEVER call loadModel`);
    assert.equal(findNode(noHookTree, (n) => n.props?.['data-testid'] === 'ldx-workspace-editable-grid'), null);
    hNoHook.cleanup();
  }

  // Case C: root without useUIConfigurationPermissions hook still loads ldx-workspace-home-grid
  const hRoot = makeStatefulHarness();
  const rootRoutes = new Map();
  const loadCallsRoot = [];
  createNativeWorkspace(
    {
      useAPIClient: () => ({
        auth: { role: 'root', getToken: () => 'tok-root' },
        request: async () => ({ data: { data: { items: [] } } }),
      }),
      useAllAccessDesktopRoutes: () => ({ refresh: async () => {}, allAccessRoutes: [] }),
      FlowModelRenderer: ({ model }) => hRoot.React.createElement('div', { 'data-testid': 'root-flow-grid', 'data-uid': model?.uid }),
      SchemaComponent: 'NativeSchema',
      PagePopups: 'NativePopups',
    },
    hRoot.React,
    antd,
    {
      router: { add: (name, route) => rootRoutes.set(name, route) },
      flowEngine: {
        loadModel: async (arg) => {
          loadCallsRoot.push(arg);
          return { uid: arg.uid };
        },
      },
    },
    router,
  );
  const RootLanding = rootRoutes.get('admin.lattice-workspace').Component;
  hRoot.render(RootLanding);
  await new Promise((r) => setTimeout(r, 15));
  const rootTree = hRoot.render(RootLanding);
  assert.ok(loadCallsRoot.some((c) => c.uid === 'ldx-workspace-home-grid'), 'root must load ldx-workspace-home-grid');
  assert.ok(findNode(rootTree, (n) => n.props?.['data-testid'] === 'root-flow-grid'));
  hRoot.cleanup();
  } finally {
    globalThis.window = origWin;
    globalThis.document = origDoc;
  }
});

test('M4.3 surface-events supports portalSlug=workspace for authenticated users and emits typed scopes', async () => {
  const {
    SURFACE_SCOPES,
    createSurfaceEventsHandler,
    publishSurfaceUpdate,
    subscribeSurfaceEvents,
  } = require(path.join(DXOS_AI_ROOT, 'src/server/surface-events.js'));

  assert.deepEqual(
    [...SURFACE_SCOPES],
    ['flowModels', 'collections', 'routes', 'portals', 'aiEmployees', 'workspace'],
  );

  const localReceived = [];
  const offLocal = subscribeSurfaceEvents('workspace', (ev) => localReceived.push(ev));
  publishSurfaceUpdate('workspace', { revision: 9 });
  assert.equal(localReceived.length, 1);
  assert.deepEqual(localReceived[0].scopes, ['flowModels', 'workspace']);

  publishSurfaceUpdate('workspace', { revision: 10, scopes: ['collections', 'flowModels', 'invalidScope'] });
  assert.equal(localReceived.length, 2);
  assert.deepEqual(localReceived[1].scopes, ['collections', 'flowModels']);
  offLocal();

  // Authenticated non-admin user on portalSlug=workspace
  const writes = [];
  const req = new EventEmitter();
  const res = new EventEmitter();
  res.writeHead = (s) => { res.statusCode = s; };
  res.write = (chunk) => { writes.push(String(chunk)); return true; };
  res.flushHeaders = () => {};

  const sseStore = {
    roles: [{ name: 'ldx_employee', allowConfigure: false, snippets: [] }],
    rolesUsers: [{ userId: 77, roleName: 'ldx_employee' }],
    latticeEmployees: [{ id: 10, userId: 77, organizationId: 'native-ui-lab', active: true }],
    latticeOrganizations: [{ id: 1, organizationId: 'native-ui-lab', active: true, status: 'active' }],
  };
  const handler = createSurfaceEventsHandler({
    db: {
      getRepository: (name) => {
        const arr = sseStore[name];
        if (!arr) return null;
        const matchRow = (row, filter = {}) => Object.entries(filter || {}).every(([k, cond]) => {
          if (cond && typeof cond === 'object' && '$in' in cond) return cond.$in.includes(row[k]);
          return String(row[k]) === String(cond);
        });
        return {
          find: async ({ filter = {} } = {}) => arr.filter((r) => matchRow(r, filter)),
          findOne: async ({ filter = {} } = {}) => arr.find((r) => matchRow(r, filter)) || null,
        };
      },
    },
  });
  await handler({
    state: { currentUser: { id: 77, organizationId: 'native-ui-lab' } },
    action: { params: { portalSlug: 'workspace' } },
    query: {},
    req,
    res,
    respond: true,
  });
  assert.equal(res.statusCode, 200);
  assert.ok(writes.some((w) => w.includes('event: snapshot') && w.includes('"portalSlug":"workspace"') && w.includes('"scopes":["flowModels","workspace"]')));
  publishSurfaceUpdate('workspace', { revision: 11, scopes: ['workspace', 'routes'], organizationId: 'native-ui-lab' });
  assert.ok(writes.some((w) => w.includes('event: update') && w.includes('"routes"')));
  req.emit('close');
});

test('M4.4 sse-hub enforces <= 1 active EventSource/stream, dispatches latticedx:surface-update, and runs ZeroF5SyncCoordinator + toast', async () => {
  const {
    ZeroF5SyncCoordinator,
    getOrCreateSseHub,
    subscribeSurfaceEvents,
  } = require(path.join(FOUNDATION_ROOT, 'src/client/sse-hub.js'));

  const listeners = new Map();
  const dispatched = [];
  const mockWin = {
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev).add(fn);
    },
    removeEventListener: (ev, fn) => listeners.get(ev)?.delete(fn),
    dispatchEvent: (ev) => {
      dispatched.push(ev);
      const list = listeners.get(ev?.type);
      if (list) for (const fn of [...list]) fn(ev);
    },
  };

  // Mock EventSource tracking active open instances
  const openEventSources = new Set();
  const createdUrls = [];
  class FakeEventSource {
    constructor(url) {
      this.url = url;
      this.handlers = new Map();
      openEventSources.add(this);
      createdUrls.push(url);
    }
    addEventListener(name, fn) {
      if (!this.handlers.has(name)) this.handlers.set(name, new Set());
      this.handlers.get(name).add(fn);
    }
    emit(name, payload) {
      for (const fn of this.handlers.get(name) || []) {
        fn({ data: JSON.stringify(payload) });
      }
    }
    close() {
      openEventSources.delete(this);
    }
  }

  const hub = getOrCreateSseHub(mockWin);
  const reloadedModels = [];
  const reconciled = [];
  const mountedParents = [];
  let gridRerendered = 0;
  let dsReloads = 0;
  let routeReloads = 0;
  const toasts = [];

  const mockGridInstance = {
    uid: 'cold-grid-1',
    constructor: { name: 'BlockGridModel' },
    subKey: 'grid',
    parent: { rerender: () => { gridRerendered += 1; } },
    reconcile: async () => { reconciled.push('reconcile:cold-grid-1'); },
    rerender: () => { gridRerendered += 1; },
  };
  const modelInstances = new Map([['cold-grid-1', mockGridInstance]]);

  hub.configureCoordinator({
    app: {
      flowEngine: {
        _modelInstances: modelInstances,
        _loadedPageCache: {
          mountModelToParent: (loaded, force) => { mountedParents.push({ uid: loaded?.uid, force }); },
        },
        getModel: (uid) => ({
          uid,
          reconcile: async () => { reconciled.push(`reconcile:${uid}`); },
          reinit: async () => { reconciled.push(`reinit:${uid}`); },
        }),
        loadModel: async (arg) => {
          assert.ok(arg && typeof arg === 'object' && typeof arg.uid === 'string' && arg.refresh === true, 'ZeroF5SyncCoordinator must call flowEngine.loadModel({ uid, refresh: true })');
          reloadedModels.push(arg);
          return {
            uid: arg.uid,
            subKey: 'grid',
            rerender: () => { gridRerendered += 1; },
          };
        },
      },
      dataSourceManager: {
        dataSources: new Map([['main', { reload: async () => { dsReloads += 1; } }]]),
      },
      refreshRoutes: async () => { routeReloads += 1; },
    },
    antd: {
      message: {
        open: (opts) => { toasts.push(opts.content); },
      },
    },
  });

  // Subscribe twice across workspace & coldchain -> MUST never exceed 1 active EventSource!
  const recvA = [];
  const recvB = [];
  const unsubA = subscribeSurfaceEvents({
    portalSlug: 'workspace',
    sseUrl: '/api/dxosAi:surfaceEvents?portalSlug=workspace',
    EventSourceCtor: FakeEventSource,
    useEventSource: true,
    win: mockWin,
    onEvent: (ev, data) => recvA.push({ ev, data }),
  });
  assert.equal(openEventSources.size, 1);
  assert.equal(hub.getActiveConnectionCount(), 1);

  const unsubB = subscribeSurfaceEvents({
    portalSlug: 'coldchain',
    sseUrl: '/api/dxosAi:surfaceEvents?portalSlug=coldchain',
    EventSourceCtor: FakeEventSource,
    useEventSource: true,
    win: mockWin,
    onEvent: (ev, data) => recvB.push({ ev, data }),
  });
  assert.equal(openEventSources.size, 1, 'Hub must close previous stream before opening portal stream (at most 1 active)');
  assert.equal(hub.getActiveConnectionCount(), 1);
  assert.equal(hub.getActivePortalSlug(), 'coldchain');

  const activeEs = [...openEventSources][0];
  activeEs.emit('update', {
    portalSlug: 'coldchain',
    uid: 'cold-grid-1',
    gridUid: 'cold-grid-1',
    tabUid: 'm10y9v2aah0',
    pageUid: 'p-root-1',
    scopes: ['flowModels', 'collections', 'routes'],
    revision: 5,
  });
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(recvA.length, 1);
  assert.equal(recvB.length, 1);
  assert.ok(dispatched.some((e) => e.type === 'latticedx:surface-update' && e.detail.uid === 'cold-grid-1'));
  assert.ok(reloadedModels.some((m) => m.uid === 'cold-grid-1' && m.refresh === true));
  assert.equal(reloadedModels.some((m) => m.uid === 'm10y9v2aah0' || m.uid === 'p-root-1'), false, 'ZeroF5SyncCoordinator must NEVER reload tabUid/pageUid RouteModel when gridUid/BlockGridModel exists');
  assert.ok(mountedParents.some((m) => m.uid === 'cold-grid-1' && m.force === true));
  assert.ok(gridRerendered >= 1);
  assert.ok(reconciled.includes('reconcile:cold-grid-1'));
  assert.equal(dsReloads, 1);
  assert.equal(routeReloads, 1);
  assert.ok(toasts.includes('Đã cập nhật trực tiếp'));

  // Verify RouteModel (use: undefined) is skipped even if passed via modelUids
  reloadedModels.length = 0;
  modelInstances.set('m10y9v2aah0', { uid: 'm10y9v2aah0', constructor: { name: 'RouteModel' }, use: undefined });
  await hub.syncSurface({
    portalSlug: 'services',
    gridUid: 'cold-grid-1',
    tabUid: 'm10y9v2aah0',
    modelUids: ['m10y9v2aah0', 'cold-grid-1'],
    scopes: ['flowModels'],
  });
  assert.equal(reloadedModels.some((m) => m.uid === 'm10y9v2aah0'), false, 'Must NEVER reload RouteModel shell');
  assert.ok(reloadedModels.some((m) => m.uid === 'cold-grid-1' && m.refresh === true));

  // Verify child page engine at app.flowEngine.nextEngine is discovered & reloaded (NocoBase 2.2.50 FlowPage pattern)
  const childGridReloaded = [];
  const childParentRerenders = [];
  const childGridRerenders = [];
  const childMounted = [];
  const childSubModels = [];
  const childParent = {
    rerender: () => childParentRerenders.push(true),
    setSubModel: (k, m) => childSubModels.push({ k, uid: m?.uid }),
  };
  const childGridInst = {
    uid: 'flsxf5ampa1',
    constructor: { name: 'BlockGridModel' },
    use: 'BlockGridModel',
    subKey: 'grid',
    parent: childParent,
    rerender: () => childGridRerenders.push(true),
  };
  const childPageEngine = {
    _modelInstances: new Map([['flsxf5ampa1', childGridInst]]),
    _loadedPageCache: {
      mountModelToParent: (m, force) => childMounted.push({ uid: m?.uid, force }),
    },
    getModel: (uid) => (uid === 'flsxf5ampa1' ? childGridInst : null),
    loadModel: async (arg) => {
      childGridReloaded.push(arg);
      return {
        uid: arg.uid,
        rerender: () => childGridRerenders.push(true),
      };
    },
  };
  const rootMenuEngine = {
    _modelInstances: new Map([['topbar-menu-1', { uid: 'topbar-menu-1', constructor: { name: 'TopbarModel' } }]]),
    nextEngine: childPageEngine,
    getModel: () => null,
    loadModel: async () => { throw new Error('Should not call loadModel on rootMenuEngine for child grid'); },
  };
  childPageEngine.previousEngine = rootMenuEngine;

  await hub.syncSurface(
    { portalSlug: 'services', gridUid: 'flsxf5ampa1', tabUid: 'm10y9v2aah0', lastMutatedUid: 'new-block-99', scopes: ['flowModels'] },
    { app: { flowEngine: rootMenuEngine } },
  );
  assert.equal(childGridReloaded.length, 2);
  assert.deepEqual(childGridReloaded[0], { uid: 'flsxf5ampa1', refresh: true });
  assert.deepEqual(childGridReloaded[1], { uid: 'new-block-99', refresh: true });
  assert.ok(childMounted.some((m) => m.uid === 'flsxf5ampa1' && m.force === true));
  assert.ok(childMounted.some((m) => m.uid === 'new-block-99' && m.force === true));
  assert.ok(childSubModels.some((s) => s.k === 'grid' && s.uid === 'flsxf5ampa1'));
  assert.ok(childGridRerenders.length >= 1 && childParentRerenders.length >= 1);

  // Verify live MobX-style BlockGridModel reconciliation IN-PLACE (keeps mounted grid alive, does NOT destroy via loadModel)
  const addedItems = [];
  const removedChildUids = [];
  const updatedProps = {};
  const updatedStepParams = {};
  let inPlaceRerenders = 0;
  let existingChildRerenders = 0;
  let destructiveLoadCalls = 0;
  const staleChild = { uid: 'removed-child-1' };
  const keptChild = {
    uid: 'kept-child-1',
    props: { title: 'Old' },
    setProps: (k, v) => { keptChild.props[k] = v; },
    rerender: async () => { existingChildRerenders += 1; },
  };
  const liveMountedGrid = {
    uid: 'flsxf5ampa1',
    constructor: { name: 'BlockGridModel' },
    use: 'BlockGridModel',
    subKey: 'grid',
    subModels: { items: [staleChild, keptChild] },
    addSubModel: (key, item) => {
      addedItems.push({ key, item });
      liveMountedGrid.subModels.items.push(item);
    },
    setProps: (k, v) => { updatedProps[k] = v; },
    setStepParams: (k, v) => { updatedStepParams[k] = v; },
    rerender: async () => { inPlaceRerenders += 1; },
  };
  const livePageEngine = {
    _modelInstances: new Map([['flsxf5ampa1', liveMountedGrid]]),
    _modelRepository: {
      findOne: async ({ uid }) => (uid === 'flsxf5ampa1' ? {
        uid: 'flsxf5ampa1',
        props: {
          layout: { rows: [['kept-child-1', 'probe-kpi-1']] },
          rows: { r1: [['kept-child-1', 'probe-kpi-1']] },
          sizes: { r1: [6, 6] },
          rowOrder: ['r1'],
        },
        stepParams: { gridSettings: { gap: 16 } },
        subModels: {
          items: [
            { uid: 'kept-child-1', props: { title: 'Updated' } },
            { uid: 'probe-kpi-1', use: 'DxosKpiMetricBlockModel', props: { title: 'Probe InPlace Live' } },
          ],
        },
      } : null),
    },
    getModel: (uid) => (uid === 'flsxf5ampa1' ? liveMountedGrid : null),
    removeModelWithSubModels: (uid) => { removedChildUids.push(uid); },
    loadModel: async () => { destructiveLoadCalls += 1; },
  };
  await hub.syncSurface(
    { portalSlug: 'services', gridUid: 'flsxf5ampa1', lastMutatedUid: 'probe-kpi-1', scopes: ['flowModels'] },
    { app: { flowEngine: { nextEngine: livePageEngine } } },
  );
  assert.equal(destructiveLoadCalls, 0, 'In-place grid reconciliation must NOT call loadModel(refresh:true) which destroys live BlockGridModel');
  assert.deepEqual(removedChildUids, ['removed-child-1']);
  assert.equal(addedItems.length, 1);
  assert.equal(addedItems[0].key, 'items');
  assert.equal(addedItems[0].item.uid, 'probe-kpi-1');
  assert.equal(keptChild.props.title, 'Updated');
  assert.equal(existingChildRerenders, 1);
  assert.deepEqual(updatedProps.layout, { rows: [['kept-child-1', 'probe-kpi-1']] });
  assert.deepEqual(updatedProps.rowOrder, ['r1']);
  assert.deepEqual(updatedStepParams.gridSettings, { gap: 16 });
  assert.equal(inPlaceRerenders, 1);

  // Verify fetch-based SSE stream binds strict window.fetch without Illegal invocation
  unsubB();
  unsubA();
  const origGlobalFetch = globalThis.fetch;
  let boundFetchCalls = 0;
  try {
    globalThis.fetch = async function strictGlobalFetch() {
      if (this !== globalThis) {
        throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      }
      boundFetchCalls += 1;
      return {
        ok: true,
        status: 200,
        body: { getReader: () => ({ read: () => new Promise(() => {}), cancel: async () => {} }) },
      };
    };
    const unsubFetch = subscribeSurfaceEvents({
      portalSlug: 'workspace',
      sseUrl: '/api/dxosAi:surfaceEvents?portalSlug=workspace',
      token: 'tok-test',
      fetchFn: globalThis.fetch,
      win: mockWin,
      onEvent: () => {},
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(boundFetchCalls, 1, 'subscribeSurfaceEvents must bind globalThis.fetch so Illegal invocation never occurs');
    unsubFetch();
  } finally {
    globalThis.fetch = origGlobalFetch;
  }

  assert.equal(openEventSources.size, 0);
  assert.equal(hub.getActiveConnectionCount(), 0);
  assert.ok(ZeroF5SyncCoordinator);
});

test('M4.5 creative-studio-block broadens useMemo deps and refreshes flowModels:get?filterByTk=... (with findOne fallback) + runQueries', async () => {
  const { createCreativeStudioView } = require(path.join(DXOS_BLOCKS_ROOT, 'src/client/creative-studio-block.js'));
  const origWin = globalThis.window;

  try {
    const winListeners = new Map();
    globalThis.window = {
      location: { pathname: '/p/coldchain' },
      addEventListener: (ev, fn) => {
        if (!winListeners.has(ev)) winListeners.set(ev, new Set());
        winListeners.get(ev).add(fn);
      },
      removeEventListener: (ev, fn) => winListeners.get(ev)?.delete(fn),
    };

    let modelConfig = {
      title: 'Cold Chain Cockpit',
      theme: 'industrial-cockpit',
      subtitle: 'V1',
      columns: 1,
      queries: [{ id: 'q1', kind: 'collection', collection: 'latticeRequests' }],
      widgets: [{ type: 'gauge', title: 'Tổng', queryId: 'q1', metric: 'count' }],
    };
    let reqCount = 0;
    const flowModelGetCalls = [];
    const flowModelFindOneCalls = [];
    let returnEmptyGet = false;
    const api = {
      request: async (req) => {
        if (req.url === 'flowModels:get') {
          flowModelGetCalls.push(req.params);
          if (returnEmptyGet) return { data: { data: {} } };
          return { data: { data: { options: { props: { ...modelConfig } } } } };
        }
        if (req.url === 'flowModels:findOne') {
          flowModelFindOneCalls.push(req.params);
          return { data: { data: { options: { props: { ...modelConfig } } } } };
        }
        reqCount += 1;
        return { data: { data: [{ id: 1 }], meta: { count: reqCount } } };
      },
    };
    const model = { uid: 'cs-1', props: { ...modelConfig } };

    const h = makeStatefulHarness();
    const View = createCreativeStudioView({ useAPIClient: () => api }, h.React, {}, {});
    let tree = h.render(View, { model });
    await new Promise((r) => setTimeout(r, 15));
    tree = h.render(View, { model });
    assert.ok(JSON.stringify(tree).includes('V1'));

    // Mutate subtitle + columns while keeping title & theme identical -> useMemo MUST recompute!
    modelConfig.subtitle = 'V2-Updated';
    modelConfig.columns = 3;
    const prevReqCount = reqCount;
    for (const fn of winListeners.get('latticedx:surface-update') || []) {
      fn({ detail: { portalSlug: 'coldchain', scopes: ['flowModels'], uid: 'cs-1' } });
    }
    await new Promise((r) => setTimeout(r, 20));
    tree = h.render(View, { model });

    assert.equal(flowModelGetCalls.length, 1);
    assert.equal(flowModelGetCalls[0]?.filterByTk, 'cs-1', 'Must call flowModels:get with filterByTk=model.uid first');
    assert.equal(flowModelFindOneCalls.length, 0, 'Should not call flowModels:findOne when flowModels:get succeeds');
    assert.ok(reqCount > prevReqCount, 'runQueries must re-run in-place on surface-update');
    assert.ok(JSON.stringify(tree).includes('V2-Updated'), 'Broadened useMemo deps must reflect updated subtitle/columns');

    // Verify fallback to flowModels:findOne if flowModels:get returns {}
    returnEmptyGet = true;
    modelConfig.subtitle = 'V3-Fallback';
    for (const fn of winListeners.get('latticedx:surface-update') || []) {
      fn({ detail: { portalSlug: 'coldchain', scopes: ['flowModels'], uid: 'cs-1' } });
    }
    await new Promise((r) => setTimeout(r, 20));
    tree = h.render(View, { model });
    assert.equal(flowModelFindOneCalls.length, 1);
    assert.equal(flowModelFindOneCalls[0]?.filterByTk, 'cs-1');
    assert.ok(JSON.stringify(tree).includes('V3-Fallback'));
    h.cleanup();
  } finally {
    globalThis.window = origWin;
  }
});

test('M4.6 block-models live-refresh all Dxos* blocks (incl. WebGIS/Kanban/WmsOps/BiChart) via flowModels:get?filterByTk and unstretch Làm mới button', async () => {
  const { registerDxosBlockModels } = require(path.join(DXOS_BLOCKS_ROOT, 'src/client/block-models.js'));
  const origWin = globalThis.window;

  try {
    const winListeners = new Map();
    globalThis.window = {
      location: { pathname: '/p/services', search: '' },
      addEventListener: (ev, fn) => {
        if (!winListeners.has(ev)) winListeners.set(ev, new Set());
        winListeners.get(ev).add(fn);
      },
      removeEventListener: (ev, fn) => winListeners.get(ev)?.delete(fn),
    };

    const h = makeStatefulHarness();
    class BaseBlockModel {
      constructor(opts = {}) {
        this.uid = opts.uid || 'wb-1';
        this.props = opts.props || {};
        this.stepParams = opts.stepParams || {};
      }
      getStepParams(a, b) { return this.stepParams?.[a]?.[b]; }
      static define() {}
      static registerFlow() {}
    }

    let workbenchListCalls = 0;
    const flowModelGetCalls = [];
    const api = {
      auth: { role: 'admin', getToken: () => 'tok' },
      request: async (req) => {
        if (req.url === 'flowModels:get') {
          flowModelGetCalls.push(req.params);
          const uid = req.params?.filterByTk;
          if (uid === 'bi-1') {
            return { data: { data: { options: { props: { title: 'BI Live Updated', collection: 'latticeOrders' } } } } };
          }
          return { data: { data: { options: { props: { title: 'Workbench Live Updated', collection: 'latticeRequests' } } } } };
        }
        if (req.url === 'latticeRequests:list') {
          workbenchListCalls += 1;
          return { data: { data: [{ id: 1, code: 'REQ-1', name: 'Test' }] } };
        }
        return { data: { data: [] } };
      },
    };

    const models = registerDxosBlockModels(
      { useAPIClient: () => api },
      h.React,
      {},
      { BlockModel: BaseBlockModel },
      { registerModels: () => {} },
      {},
    );

    const wb = new models.DxosRecordWorkbenchBlockModel({ uid: 'wb-1', props: { title: 'Workbench Initial', collection: 'latticeRequests' } });
    const initialEl = wb.renderComponent();
    const ViewComp = initialEl.type;
    let tree = h.render(ViewComp, initialEl.props);
    await new Promise((r) => setTimeout(r, 15));
    tree = h.render(ViewComp, initialEl.props);

    const controls = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-workbench-controls');
    const refreshBtn = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-workbench-refresh-btn');
    assert.ok(controls && refreshBtn);
    assert.equal(controls.props.style.display, 'flex');
    assert.equal(controls.props.style.flexWrap, 'wrap');
    assert.equal(refreshBtn.props.style.flex, '0 0 auto');
    assert.equal(refreshBtn.props.style.width, 30);
    assert.equal(refreshBtn.props['aria-label'], 'Làm mới');

    const prevListCalls = workbenchListCalls;
    for (const fn of winListeners.get('latticedx:surface-update') || []) {
      fn({ detail: { portalSlug: 'services', scopes: ['flowModels', 'collections'], uid: 'wb-1' } });
    }
    await new Promise((r) => setTimeout(r, 20));
    tree = h.render(ViewComp, initialEl.props);

    assert.equal(flowModelGetCalls.length, 1);
    assert.equal(flowModelGetCalls[0]?.filterByTk, 'wb-1');
    assert.ok(workbenchListCalls > prevListCalls, 'DxosRecordWorkbenchView must reload records in-place on live surface-update');
    assert.ok(JSON.stringify(tree).includes('Workbench Live Updated'));
    h.cleanup();

    // Verify DxosBiChartBlockModel / DxosWebGis / DxosKanban / DxosWmsOps are wrapped with live sync
    const hBi = makeStatefulHarness();
    const biModels = registerDxosBlockModels(
      { useAPIClient: () => api },
      hBi.React,
      {},
      { BlockModel: BaseBlockModel },
      { registerModels: () => {} },
      {},
    );
    const biModel = new biModels.DxosBiChartBlockModel({ uid: 'bi-1', props: { title: 'BI Initial', collection: 'latticeOrders' } });
    const biEl = biModel.renderComponent();
    hBi.render(biEl.type, biEl.props);
    const prevBiGets = flowModelGetCalls.length;
    for (const fn of winListeners.get('latticedx:surface-update') || []) {
      fn({ detail: { portalSlug: 'services', scopes: ['flowModels'], uid: 'bi-1' } });
    }
    await new Promise((r) => setTimeout(r, 20));
    const biTree = hBi.render(biEl.type, biEl.props);
    assert.equal(flowModelGetCalls.length, prevBiGets + 1, 'DxosBiChartView wrapper must refresh via flowModels:get?filterByTk on surface-update');
    assert.equal(flowModelGetCalls[prevBiGets]?.filterByTk, 'bi-1');
    assert.equal(biTree.props.liveConfig.title, 'BI Live Updated');
    hBi.cleanup();
  } finally {
    globalThis.window = origWin;
  }
});

test('M4.7 portal-agent-launcher reuses __LATTICEDX_SSE_HUB__, always syncs page context, fixes aiConversations payload, and removes blocking verifyCompletion probe', async () => {
  const {
    inferPortalSlug,
    openNativePortalChat,
    createPortalAgentLauncher,
  } = require(path.join(DXOS_AI_ROOT, 'src/client/portal-agent-launcher.js'));
  const { getOrCreateSseHub } = require(path.join(FOUNDATION_ROOT, 'src/client/sse-hub.js'));

  assert.equal(inferPortalSlug('/admin/lattice-workspace'), 'workspace');
  assert.equal(inferPortalSlug('/admin/settings/dxos-ai'), '');
  assert.equal(inferPortalSlug('/p/coldchain/page1'), 'coldchain');

  // 1. openNativePortalChat injects updated context even when resuming an existing session
  const apiCalls = [];
  const systemMsgs = [];
  const fakeApi = {
    request: async (req) => {
      apiCalls.push(req);
      return { data: { data: {} } };
    },
  };
  const resumedConvArgs = [];
  const fakeApp = {
    flowEngine: {
      context: {
        ai: {
          chatBoxRuntime: {
            chatConversationModel: { setCurrentConversation: async (arg) => { resumedConvArgs.push(arg); } },
            chatBoxModel: { setOpen: () => {}, setReadonly: () => {}, setCurrentEmployee: () => {} },
            chatMessageModel: { setSystemMessage: (msg) => { systemMsgs.push(msg); } },
          },
        },
      },
    },
  };

  // Seed persisted sessionId in sessionStorage
  const origStorage = globalThis.sessionStorage;
  const origWin = globalThis.window;
  const origDoc = globalThis.document;
  const origFetch = globalThis.fetch;

  const mem = new Map();
  globalThis.sessionStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
  };

  try {
    mem.set('dxos_portal_ai_chat_state_v1', JSON.stringify({
      sessionId: 'sess-existing-99',
      employeeUsername: 'dxos-architect',
      portalSlug: 'coldchain',
    }));

    const resumed = await openNativePortalChat(fakeApp, {
      employee: { username: 'dxos-architect', nickname: 'Architect' },
      portalSlug: 'coldchain',
      pageTitle: 'Giám sát Kho lạnh',
      pathname: '/p/coldchain/temps',
      url: 'http://localhost:13000/p/coldchain/temps?zone=A',
      selectedBlockUid: 'block-temp-42',
      api: fakeApi,
    });
    assert.equal(resumed.resumed, true);
    assert.equal(typeof resumedConvArgs[0], 'object', 'setCurrentConversation must receive conversation object');
    assert.equal(resumedConvArgs[0]?.sessionId, 'sess-existing-99');
    assert.ok(systemMsgs.length === 1 && systemMsgs[0].includes('coldchain') && systemMsgs[0].includes('block-temp-42'));
    const updateOptCall = apiCalls.find((c) => c.url === 'aiConversations:updateOptions');
    assert.ok(updateOptCall);
    assert.equal(updateOptCall.params.filterByTk, 'sess-existing-99');
    assert.ok(updateOptCall.data.systemMessage.includes('Giám sát Kho lạnh'));
    assert.ok(updateOptCall.data.systemMessage.includes('block-temp-42'));

    // 2. Full launcher mounting BEFORE sse-hub.js: single SSE stream invariant holds across both!
    mem.clear();
    const mockWin = {
      location: { pathname: '/admin/lattice-workspace', href: 'http://localhost:13000/admin/lattice-workspace' },
      __LATTICEDX_SELECTED_BLOCK_UID__: 'ldx-ws-home-kpi',
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
    };
    globalThis.window = mockWin;
    globalThis.document = {
      visibilityState: 'visible',
      title: 'Công việc của tôi',
      querySelector: () => null,
      addEventListener() {},
      removeEventListener() {},
    };
    let fetchCalls = 0;
    globalThis.fetch = async function strictFetchLauncher() {
      if (this !== globalThis) {
        throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      }
      fetchCalls += 1;
      return {
        ok: true,
        status: 200,
        body: { getReader: () => ({ read: () => new Promise(() => {}), cancel: async () => {} }) },
      };
    };

    const launcherCalls = [];
    const launcherApi = {
      auth: { getToken: () => 'tok-ws' },
      getBaseURL: () => '/api/',
      request: async (req) => {
        launcherCalls.push(req);
        if (req.url === 'dxosAi:portalAgents') {
          return {
            data: {
              data: {
                isAdmin: true,
                employees: [
                  { username: 'dxos-architect', nickname: 'Architect' },
                  { username: 'custom-analyst-agent', nickname: 'Analyst AI' },
                ],
              },
            },
          };
        }
        if (req.url === 'dxosAi:checkLlmHealth') {
          return { data: { data: { ok: true, status: 200 } } };
        }
        if (req.url === 'aiConversations:create') {
          return { data: { data: { sessionId: 'sess-ws-1', id: 7 } } };
        }
        if (req.url === 'aiConversations:sendMessages') {
          return { data: { data: { messages: [{ type: 'ai', content: 'Đã kiểm tra KPI workspace.' }] } } };
        }
        return { data: { data: {} } };
      },
    };

    // Mount launcher FIRST (before sse-hub initializes), then subscribe via sse-hub.js
    const h = makeStatefulHarness();
    const Launcher = createPortalAgentLauncher({ useAPIClient: () => launcherApi }, h.React, {}, {});
    let tree = h.render(Launcher);
    await new Promise((r) => setTimeout(r, 20));
    tree = h.render(Launcher);

    const { subscribeSurfaceEvents } = require(path.join(FOUNDATION_ROOT, 'src/client/sse-hub.js'));
    const hub = getOrCreateSseHub(mockWin);
    const unsubBell = subscribeSurfaceEvents({
      portalSlug: 'workspace',
      sseUrl: '/api/dxosAi:surfaceEvents?portalSlug=workspace',
      token: 'tok-ws',
      fetchFn: globalThis.fetch,
      win: mockWin,
      onEvent: () => {},
    });
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(fetchCalls, 1, 'Mounting launcher BEFORE sse-hub.js must still keep strictly 1 SSE stream');
    assert.equal(hub.getActiveConnectionCount(), 1);
    assert.equal(hub.getActivePortalSlug(), 'workspace');

    const floatBtn = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-float-btn');
    assert.ok(floatBtn, 'Floating AI Launcher must appear on /admin/lattice-workspace');
    assert.ok(Number(floatBtn.props?.style?.zIndex) >= 1060, 'Float button must have zIndex >= 1060 above NocoBase duplicate');
    const styleNode = findNode(tree, (n) => n.type === 'style');
    assert.ok(String(styleNode?.children?.[0] || styleNode?.props?.children || '').includes('[aria-label="Open AI chat"]:not([data-testid="dxos-portal-ai-float-btn"]){display:none!important;pointer-events:none!important;}'));
    await floatBtn.props.onClick({ stopPropagation() {} });
    tree = h.render(Launcher);

    const healthCall = launcherCalls.find((c) => c.url === 'dxosAi:checkLlmHealth');
    assert.equal(healthCall?.params?.verifyCompletion, undefined, 'Drawer click must NOT run blocking verifyCompletion=true probe');

    const drawer = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-fallback-drawer');
    assert.ok(drawer);
    assert.ok(findNode(drawer, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-agent-switcher'), 'agentSwitcher must appear in drawer header');

    const input = findNode(drawer, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-fallback-input');
    input.props.onChange({ target: { value: 'Tóm tắt công việc hôm nay' } });
    tree = h.render(Launcher);
    await findNode(tree, (n) => n.type === 'form').props.onSubmit({ preventDefault() {} });
    tree = h.render(Launcher);

    const createCall = launcherCalls.find((c) => c.url === 'aiConversations:create');
    assert.deepEqual(createCall.data.aiEmployee, { username: 'dxos-architect', nickname: 'Architect' });
    assert.ok(createCall.data.systemMessage.includes('workspace') && createCall.data.systemMessage.includes('ldx-ws-home-kpi'), 'aiConversations:create must receive systemMessage directly');
    const firstUpdateOpt = launcherCalls.find((c) => c.url === 'aiConversations:updateOptions');
    assert.ok(firstUpdateOpt?.data?.options?.systemMessage?.includes('workspace'), 'aiConversations:updateOptions must sync options.systemMessage even on Turn 1');
    const sendCall = launcherCalls.find((c) => c.url === 'aiConversations:sendMessages');
    assert.equal(sendCall.data.sessionId, 'sess-ws-1');
    assert.equal(sendCall.data.aiEmployee, 'dxos-architect');
    assert.equal(sendCall.data.stream, false);
    assert.deepEqual(sendCall.data.messages, [{ role: 'user', content: { type: 'text', content: 'Tóm tắt công việc hôm nay' } }]);
    assert.ok(sendCall.data.system.includes('workspace') && sendCall.data.system.includes('ldx-ws-home-kpi'));
    assert.ok(JSON.stringify(tree).includes('Đã kiểm tra KPI workspace.'));

    // Switching agents resets fallbackMessages cleanly
    const switcher = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-agent-switcher');
    switcher.props.onChange({ target: { value: 'custom-analyst-agent' } });
    tree = h.render(Launcher);
    assert.equal(JSON.stringify(tree).includes('Đã kiểm tra KPI workspace.'), false, 'agentSwitcher must clear previous agent messages');

    unsubBell();
    h.cleanup();

    // 3. Native mode: clicking float btn opens native drawer WITHOUT rendering redundant dxos-portal-ai-native-switcher-bar
    mem.clear();
    const triggeredNative = [];
    const nativeApp = {
      flowEngine: {
        context: {
          ai: {
            async triggerTask(payload) { triggeredNative.push(payload); },
          },
        },
      },
    };
    const hNative = makeStatefulHarness();
    const NativeLauncher = createPortalAgentLauncher({ useAPIClient: () => launcherApi }, hNative.React, {}, nativeApp);
    let nativeTree = hNative.render(NativeLauncher);
    await new Promise((r) => setTimeout(r, 20));
    nativeTree = hNative.render(NativeLauncher);

    const nativeFloatBtn = findNode(nativeTree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-float-btn');
    assert.ok(nativeFloatBtn);
    await nativeFloatBtn.props.onClick({ stopPropagation() {} });
    nativeTree = hNative.render(NativeLauncher);

    assert.equal(triggeredNative.length, 1);
    assert.equal(findNode(nativeTree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-fallback-drawer'), null, 'Must open native drawer, not fallback');
    assert.equal(findNode(nativeTree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-native-switcher-bar'), null, 'Must NOT render redundant native switcher bar when native AI drawer opens');
    hNative.cleanup();

    // 4. openNativePortalChat always calls setReadonly(false) + setCurrentEmployee(emp), passes conversation object (never bare string), and ignores cross-portal resume
    const readonlyCalls = [];
    const employeeCalls = [];
    const convCalls = [];
    let openCalls = 0;
    const runtimeMock = {
      chatBoxModel: {
        setReadonly: (v) => readonlyCalls.push(v),
        setCurrentEmployee: (emp) => employeeCalls.push(emp),
        setOpen: () => { openCalls += 1; },
      },
      chatConversationModel: {
        setCurrentConversation: async (arg) => { convCalls.push(arg); },
      },
    };
    const runtimeTriggered = [];
    const runtimeApp = {
      flowEngine: {
        context: {
          ai: {
            chatBoxRuntime: runtimeMock,
            async triggerTask(p) { runtimeTriggered.push(p); },
          },
        },
      },
    };
    const runtimeApi = {
      request: async (req) => {
        if (req.url === 'aiConversations:list') {
          return { data: { data: [{ sessionId: 'sess-existing-99', aiEmployee: 'dxos-architect', title: 'Workspace' }] } };
        }
        return { data: { data: {} } };
      },
    };

    // Matching portalSlug & employeeUsername -> resumes with object (never bare string)
    mem.set('dxos_portal_ai_chat_state_v1', JSON.stringify({
      sessionId: 'sess-existing-99',
      portalSlug: 'workspace',
      employeeUsername: 'dxos-architect',
    }));
    const resMatch = await openNativePortalChat(runtimeApp, {
      employee: { username: 'dxos-architect', nickname: 'Architect' },
      portalSlug: 'workspace',
      pathname: '/admin/lattice-workspace',
      api: runtimeApi,
    });
    assert.equal(resMatch.opened, true);
    assert.equal(resMatch.resumed, true);
    assert.ok(readonlyCalls.includes(false));
    assert.equal(employeeCalls[0]?.username, 'dxos-architect');
    assert.equal(typeof convCalls[0], 'object', 'setCurrentConversation must NEVER receive a bare string');
    assert.equal(convCalls[0]?.sessionId, 'sess-existing-99');
    assert.equal(openCalls, 1);

    // Mismatched portalSlug -> must NOT resume old session; falls through to triggerTask
    convCalls.length = 0;
    mem.set('dxos_portal_ai_chat_state_v1', JSON.stringify({
      sessionId: 'sess-coldchain-only',
      portalSlug: 'coldchain',
      employeeUsername: 'dxos-architect',
    }));
    const resMismatch = await openNativePortalChat(runtimeApp, {
      employee: { username: 'dxos-architect', nickname: 'Architect' },
      portalSlug: 'workspace',
      pathname: '/admin/lattice-workspace',
      api: runtimeApi,
    });
    assert.equal(resMismatch.opened, true);
    assert.equal(convCalls.length, 0, 'Must NOT resume session from another portalSlug');
    assert.equal(runtimeTriggered.length, 1);

    // 5. Native dialog (.ant-sender) must NOT render redundant dxos-portal-ai-native-switcher-bar even after reload
    globalThis.document.querySelector = (sel) => (String(sel).includes('.ant-sender') ? { tagName: 'DIV' } : null);
    const hReload = makeStatefulHarness();
    const ReloadLauncher = createPortalAgentLauncher({ useAPIClient: () => launcherApi }, hReload.React, {}, nativeApp);
    let reloadTree = hReload.render(ReloadLauncher);
    await new Promise((r) => setTimeout(r, 25));
    reloadTree = hReload.render(ReloadLauncher);
    assert.equal(findNode(reloadTree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-native-switcher-bar'), null, 'Must NOT render redundant native switcher bar when native .ant-sender dialog is open');
    hReload.cleanup();
  } finally {
    globalThis.sessionStorage = origStorage;
    globalThis.window = origWin;
    globalThis.document = origDoc;
    globalThis.fetch = origFetch;
  }
});

test('M4.8 DxosWmsOpsView & DxosKanbanScheduleBlockView skip dxosWms:lots for ldx_driver and ldx_employee with calm RBAC notice', async () => {
  const { createWmsOpsBlockView } = require(path.join(DXOS_BLOCKS_ROOT, 'src/client/wms-ops-block.js'));
  const { createKanbanScheduleBlockView } = require(path.join(DXOS_BLOCKS_ROOT, 'src/client/kanban-schedule-block.js'));

  for (const role of ['ldx_driver', 'ldx_employee']) {
    const wmsUrls = [];
    const hWms = makeStatefulHarness();
    const WmsView = createWmsOpsBlockView(
      {
        useAPIClient: () => ({
          auth: { role },
          request: async (req) => {
            wmsUrls.push(req.url);
            return { data: { data: {} } };
          },
        }),
        useCurrentUserContext: () => ({ data: { currentRole: role } }),
      },
      hWms.React,
      {},
      {},
    );
    let wmsTree = hWms.render(WmsView, { model: { props: {} } });
    await new Promise((r) => setTimeout(r, 15));
    wmsTree = hWms.render(WmsView, { model: { props: {} } });

    assert.equal(wmsUrls.includes('dxosWms:lots'), false, `${role} must NOT fire dxosWms:lots on DxosWmsOpsView mount`);
    const fb = findNode(wmsTree, (n) => n.props?.['data-testid'] === 'dxos-wms-ops-feedback');
    assert.ok(fb, `Expected calm RBAC notice for ${role}`);
    assert.equal(fb.props.role, 'status');
    assert.ok(JSON.stringify(fb).includes('Vai trò hiện tại không có quyền truy cập lô tồn kho (WMS Lots).'));
    hWms.cleanup();

    // Kanban fallback on latticeStockLots must also skip dxosWms:lots for ldx_driver / ldx_employee
    const kbUrls = [];
    const hKb = makeStatefulHarness();
    const KbView = createKanbanScheduleBlockView(
      {
        useAPIClient: () => ({
          auth: { role },
          request: async (req) => {
            kbUrls.push(req.url);
            if (req.url === 'latticeStockLots:list') {
              const err = new Error('Forbidden');
              err.response = { status: 403 };
              throw err;
            }
            return { data: { data: [] } };
          },
        }),
        useCurrentUserContext: () => ({ data: { currentRole: role } }),
      },
      hKb.React,
      {},
      {},
    );
    let kbTree = hKb.render(KbView, { model: { props: { collection: 'latticeStockLots', viewMode: 'kanban' } } });
    await new Promise((r) => setTimeout(r, 15));
    kbTree = hKb.render(KbView, { model: { props: { collection: 'latticeStockLots', viewMode: 'kanban' } } });
    assert.equal(kbUrls.includes('dxosWms:lots'), false, `${role} must NOT fallback to dxosWms:lots in Kanban`);
    assert.ok(JSON.stringify(kbTree).includes('Vai trò hiện tại không có quyền truy cập lô tồn kho (WMS Lots).'));
    hKb.cleanup();
  }
});

test('M4.9 DxosAiProposalView skips dxosBlocks:proposals for ldx_employee/ldx_driver and roles without view/list access', async () => {
  const { registerDxosBlockModels } = require(path.join(DXOS_BLOCKS_ROOT, 'src/client/block-models.js'));

  class BaseBlockModel {
    constructor(opts = {}) {
      this.uid = opts.uid || 'prop-1';
      this.props = opts.props || {};
      this.stepParams = opts.stepParams || {};
    }
    getStepParams(a, b) { return this.stepParams?.[a]?.[b]; }
    static define() {}
    static registerFlow() {}
  }

  for (const role of ['ldx_employee', 'ldx_driver']) {
    const calls = [];
    const hProp = makeStatefulHarness();
    const models = registerDxosBlockModels(
      {
        useAPIClient: () => ({
          auth: { role },
          request: async (req) => {
            calls.push(req.url);
            return { data: { data: { items: [] } } };
          },
        }),
        useCurrentUserContext: () => ({ data: { currentRole: role } }),
      },
      hProp.React,
      {},
      { BlockModel: BaseBlockModel },
      { registerModels: () => {} },
      {},
    );
    const propModel = new models.DxosAiProposalBlockModel({ uid: 'prop-1', props: { targetCollection: 'latticeIncidentCases', state: 'proposed' } });
    const el = propModel.renderComponent();
    let tree = hProp.render(el.type, el.props);
    await new Promise((r) => setTimeout(r, 15));
    tree = hProp.render(el.type, el.props);

    assert.equal(calls.includes('dxosBlocks:proposals'), false, `${role} must NOT fire dxosBlocks:proposals on latticeIncidentCases`);
    const note = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-ai-proposal-restricted');
    assert.ok(note, `Expected calm RBAC notice for ${role}`);
    hProp.cleanup();
  }

  // Non-admin role checked via roles:check lacking latticeOrders:view / list
  const customCalls = [];
  const hCustom = makeStatefulHarness();
  const customModels = registerDxosBlockModels(
    {
      useAPIClient: () => ({
        auth: { role: 'ldx_viewer' },
        request: async (req) => {
          customCalls.push(req.url);
          if (req.url === 'roles:check') return { data: { data: { allowAll: false, actions: { 'latticeRequests:list': true } } } };
          return { data: { data: { items: [] } } };
        },
      }),
      useCurrentUserContext: () => ({ data: { currentRole: 'ldx_viewer' } }),
    },
    hCustom.React,
    {},
    { BlockModel: BaseBlockModel },
    { registerModels: () => {} },
    {},
  );
  const customModel = new customModels.DxosAiProposalBlockModel({ uid: 'prop-2', props: { targetCollection: 'latticeOrders', state: 'proposed' } });
  const customEl = customModel.renderComponent();
  let customTree = hCustom.render(customEl.type, customEl.props);
  await new Promise((r) => setTimeout(r, 15));
  customTree = hCustom.render(customEl.type, customEl.props);
  assert.ok(customCalls.includes('roles:check'));
  assert.equal(customCalls.includes('dxosBlocks:proposals'), false, 'Role without latticeOrders:view/list must skip dxosBlocks:proposals');
  assert.ok(findNode(customTree, (n) => n.props?.['data-testid'] === 'dxos-ai-proposal-restricted'));
  hCustom.cleanup();

  // Verify index.js wires getOrCreateSseHub().configureCoordinator({ app: this.app, antd, win }) in LatticeFoundationClient.load()
  const fsSync = require('node:fs');
  const indexSrc = fsSync.readFileSync(path.join(FOUNDATION_ROOT, 'src/client/index.js'), 'utf8');
  assert.ok(indexSrc.includes('getOrCreateSseHub') && indexSrc.includes('configureCoordinator'), 'LatticeFoundationClient.load() must configure SSE hub coordinator for /p/* portals');
});
