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
const Module = require('node:module');
const path = require('node:path');

const {
  SWISS_THEME_STYLE_ID,
  SWISS_THEME_CSS,
  ensureSwissPrecisionTheme,
} = require('../src/client/dxos-swiss-theme');
const { createNativePortalManager } = require('../src/client/native-portal-manager');
const { createNativeWorkspace, WORKSPACE_PATH } = require('../src/client/native-workspace');
const { createTopbarNotificationBell } = require('../src/client/notification-bell');

function find(node, predicate) {
  if (!node || typeof node !== 'object') return null;
  if (predicate(node)) return node;
  if (typeof node.type === 'function') return find(node.type(node.props), predicate);
  const children = Array.isArray(node.children) ? node.children.flat(Infinity) : [];
  for (const child of children) {
    const hit = find(child, predicate);
    if (hit) return hit;
  }
  return null;
}

function makeFakeDocument() {
  const appended = [];
  const byId = new Map();
  const byAttr = new Map();
  return {
    appended,
    head: {
      appendChild(el) {
        appended.push(el);
        if (el.id) byId.set(el.id, el);
        const attrVal = el.attributes?.['data-ldx-style'];
        if (attrVal) byAttr.set(attrVal, el);
        return el;
      },
    },
    getElementById(id) {
      return byId.get(id) || null;
    },
    querySelector(selector) {
      const m = /^style\[data-ldx-style="([^"]+)"\]$/.exec(String(selector || ''));
      if (m) return byAttr.get(m[1]) || null;
      return null;
    },
    createElement(tag) {
      const el = {
        tagName: tag.toUpperCase(),
        id: '',
        textContent: '',
        attributes: {},
        setAttribute(k, v) { this.attributes[k] = v; },
      };
      return el;
    },
  };
}

test('ensureSwissPrecisionTheme is idempotent and injects Swiss Precision CSS tokens and rules', () => {
  assert.equal(ensureSwissPrecisionTheme(null), null);

  const doc = makeFakeDocument();
  const first = ensureSwissPrecisionTheme(doc);
  assert.ok(first, 'First call must create and append style element');
  assert.equal(first.id, SWISS_THEME_STYLE_ID);
  assert.equal(first.attributes['data-ldx-style'], SWISS_THEME_STYLE_ID);
  assert.equal(doc.appended.length, 1);

  const second = ensureSwissPrecisionTheme(doc);
  assert.equal(second, null, 'Second call must be idempotent via getElementById');
  assert.equal(doc.appended.length, 1);

  const docQueryOnly = makeFakeDocument();
  docQueryOnly.head.appendChild({
    id: '',
    attributes: { 'data-ldx-style': SWISS_THEME_STYLE_ID },
  });
  assert.equal(ensureSwissPrecisionTheme(docQueryOnly), null, 'Idempotent check must also match querySelector');

  for (const token of [
    '--ldx-bg: #f8fafc',
    '--ldx-surface: #ffffff',
    '--ldx-surface-muted: #f8fafc',
    '--ldx-border: #e2e8f0',
    '--ldx-ink: #0f172a',
    '--ldx-muted: #475569',
    '--ldx-primary: #1677ff',
    '--ldx-obsidian-bg: #0b1120',
    '--ldx-obsidian-surface: #111827',
    '--ldx-obsidian-border: #1e293b',
    '--ldx-radius: 10px',
    'height: 48px !important',
    '.ant-layout-header:has(.nb-portal-switcher) [data-testid="app-switcher-button"]',
    '.ant-layout-sider',
    '#fbfbfd',
    '.ldx-obsidian-panel',
    '.ldx-clause52-attribution',
    'tabular-nums',
    ':focus-visible',
  ]) {
    assert.ok(SWISS_THEME_CSS.includes(token), `SWISS_THEME_CSS missing ${token}`);
  }
});

test('client/index.js exports ensureSwissPrecisionTheme and wires it safely on load without DOM', async () => {
  const indexPath = path.resolve(__dirname, '../src/client/index.js');
  const origLoad = Module._load;
  const mockClient = {
    Plugin: class Plugin { constructor(app) { this.app = app; } },
    SchemaComponentOptions: 'SchemaComponentOptions',
    useAPIClient: () => ({}),
    useAllAccessDesktopRoutes: () => ({ allAccessRoutes: [], refresh: async () => {} }),
    useUIConfigurationPermissions: () => ({ allowConfigUI: false }),
    useDesignable: () => ({}),
    AdminProvider: 'AdminProvider',
  };
  const mockClientV2 = {
    BlockModel: class BlockModel { static define() {} static registerFlow() {} },
    AdminLayoutModel: class AdminLayoutModel { render() { return null; } },
    TopbarActionModel: class TopbarActionModel {},
    AppSwitcherActionPanelModel: class AppSwitcherActionPanelModel {},
    getAdminLayoutModel: () => ({}),
  };
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === '@nocobase/client') return mockClient;
    if (request === '@nocobase/client-v2') return mockClientV2;
    if (request === 'react') {
      return { Fragment: 'Fragment', createElement: (t, p, ...c) => ({ type: t, props: p || {}, children: c }), useEffect: () => {}, useMemo: (fn) => fn(), useState: (i) => [i, () => {}], useCallback: (fn) => fn };
    }
    if (request === 'antd') return {};
    if (request === 'react-router-dom') return { Link: 'Link', Outlet: 'Outlet', useLocation: () => ({ pathname: '/admin', search: '' }), useNavigate: () => () => {} };
    if (request === '@nocobase/flow-engine') return { FlowModelRenderer: 'FlowModelRenderer' };
    if (request === '@ant-design/icons') return {};
    return origLoad.apply(this, arguments);
  };
  try {
    delete require.cache[indexPath];
    const pkg = require(indexPath);
    assert.equal(typeof pkg.ensureSwissPrecisionTheme, 'function');
    const fakeApp = {
      addComponents() {},
      addScopes() {},
      use() {},
      router: { add() {}, get() { return null; } },
      schemaInitializerManager: { get() { return null; } },
      pluginSettingsManager: { add() {}, get() { return null; } },
      layoutManager: { hasLayout: () => false, registerLayout() {}, listLayouts: () => [] },
      flowEngine: { getModelClass: () => mockClientV2.AdminLayoutModel, registerModels() {} },
    };
    const origSession = global.sessionStorage;
    global.sessionStorage = { getItem: () => null, removeItem() {} };
    try {
      const instance = new pkg.default(fakeApp);
      instance.flowEngine = fakeApp.flowEngine;
      await instance.load();
    } finally {
      global.sessionStorage = origSession;
      delete require.cache[indexPath];
    }
  } finally {
    Module._load = origLoad;
  }
});

test('PortalBar topbar uses Swiss Light pill styling while keeping PortalSwitcherTopbarActionModel and AppSwitcherActionPanelModel intact', () => {
  const React = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (i) => [typeof i === 'function' ? i() : i, () => {}],
    useEffect() {},
  };
  const registeredModels = {};
  class AdminBase {}
  class TopbarBase {}
  class AppSwitcherPanel {}
  const app = {
    layoutManager: { hasLayout: () => false, registerLayout() {}, listLayouts: () => [] },
    pluginSettingsManager: { add() {} },
    flowEngine: {
      getModelClass: (name) => (name === 'TopbarActionModel' ? TopbarBase : AdminBase),
      registerModels: (map) => Object.assign(registeredModels, map),
    },
    apiClient: { auth: { role: 'ldx_employee' }, request: async () => ({ data: { data: [] } }) },
  };
  const manager = createNativePortalManager(
    { useAPIClient: () => app.apiClient, useUIConfigurationPermissions: () => ({ allowConfigUI: false }) },
    React,
    { Dropdown: 'Dropdown' },
    app,
    { Link: 'Link', useLocation: () => ({ pathname: '/p/ops/home' }), useNavigate: () => () => {} },
    null,
    { clientV2: { TopbarActionModel: TopbarBase, AdminLayoutModel: AdminBase, AppSwitcherActionPanelModel: AppSwitcherPanel } },
  );

  assert.equal(registeredModels.AppSwitcherActionPanelModel, AppSwitcherPanel);
  assert.equal(typeof registeredModels.PortalSwitcherTopbarActionModel, 'function');

  const bar = manager.PortalBar({
    portals: [{ uid: 'ldx-portal-ops', title: 'Điều hành', routePath: '/p/ops', firstPagePath: '/p/ops/home', enabled: true }],
    pathname: '/p/ops/home',
    allowConfigUI: false,
    variant: 'topbar',
  });
  const btn = find(bar, (n) => n.type === 'button' && n.props['data-testid'] === 'portal-switcher-button');
  assert.ok(btn, 'portal-switcher-button must render');
  assert.equal(btn.props.style.background, '#f8fafc');
  assert.equal(btn.props.style.border, '1px solid #e2e8f0');
  assert.equal(btn.props.style.color, '#0f172a');
  assert.equal(btn.props.style.borderRadius, 8);
  assert.equal(btn.props.style.height, 32);
  assert.equal(btn.props.style.padding, '0 10px');
});

test('native-workspace provides inbox source filter (Tất cả / Quy trình / Đề xuất AI) and collapses legacy WorkflowTodo when inbox has items', async () => {
  function makeWorkspaceHarness(inboxItems) {
    let cursor = 0;
    const state = [];
    const effects = [];
    const routes = new Map();
    const React = {
      Fragment: 'Fragment',
      createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
      useState(initial) {
        const idx = cursor++;
        if (!(idx in state)) state[idx] = typeof initial === 'function' ? initial() : initial;
        return [state[idx], (v) => { state[idx] = typeof v === 'function' ? v(state[idx]) : v; }];
      },
      useRef(initial) {
        const idx = cursor++;
        return state[idx] ?? (state[idx] = { current: initial });
      },
      useEffect(fn, deps) {
        const idx = cursor++;
        const prev = state[idx];
        if (!prev || deps.some((d, i) => d !== prev.deps[i])) {
          state[idx] = { deps };
          effects.push(fn);
        }
      },
    };
    const api = {
      auth: { role: 'ldx_employee' },
      request: async (req) => {
        if (req.url === 'latticePortals:listAccessible') return { data: { data: [] } };
        if (req.url === 'dxosApprovals:listInbox') return { data: { data: { items: inboxItems } } };
        return { data: { data: {} } };
      },
    };
    const client = {
      SchemaComponent: 'NativeSchema',
      PagePopups: 'NativePopups',
      useAPIClient: () => api,
      useAllAccessDesktopRoutes: () => ({ refresh: async () => {}, allAccessRoutes: [] }),
    };
    const router = {
      Link: 'Link',
      Outlet: 'Outlet',
      useLocation: () => ({ pathname: WORKSPACE_PATH, search: '' }),
      useNavigate: () => () => {},
    };
    const antd = Object.fromEntries(['Button', 'Input', 'Alert', 'Empty', 'Tabs', 'ConfigProvider'].map((n) => [n, n]));
    createNativeWorkspace(client, React, antd, { router: { add: (name, r) => routes.set(name, r) } }, router);
    return {
      render() {
        cursor = 0;
        const ui = routes.get('admin.lattice-workspace').Component();
        while (effects.length) effects.shift()();
        return ui;
      },
    };
  }

  // Case A: Non-empty inbox -> source filter works & legacy WorkflowTodo is collapsed inside <details>
  const setupWithItems = makeWorkspaceHarness([
    { source: 'business', itemKey: 'biz:101', id: 101, title: 'Duyệt đơn xuất kho #101', status: 'pending', canAct: true },
    { source: 'flow', itemKey: 'flow:102', id: 102, title: 'Quy trình bảo trì kho lạnh', status: 'pending', canAct: true },
    { source: 'ai_hitl', itemKey: 'ai:201', id: 201, title: 'AI đề xuất điều phối xe #201', status: 'pending', canAct: true },
    { source: 'proposals', itemKey: 'prop:202', id: 202, title: 'Đề xuất AI tối ưu tuyến #202', status: 'pending', canAct: true },
  ]);
  setupWithItems.render();
  await new Promise((r) => setImmediate(r));
  let ui = setupWithItems.render();

  const inbox = find(ui, (n) => n.props?.['data-testid'] === 'ldx-workspace-dxos-inbox');
  assert.ok(inbox);
  const filterGroup = find(inbox, (n) => n.props?.['data-testid'] === 'ldx-inbox-source-filter');
  assert.ok(filterGroup, 'Source filter group must be rendered inside ldx-workspace-dxos-inbox');
  const allBtn = find(filterGroup, (n) => n.props?.['data-testid'] === 'ldx-inbox-filter-all');
  const wfBtn = find(filterGroup, (n) => n.props?.['data-testid'] === 'ldx-inbox-filter-workflow');
  const aiBtn = find(filterGroup, (n) => n.props?.['data-testid'] === 'ldx-inbox-filter-ai');
  assert.equal(allBtn.children[0], 'Tất cả');
  assert.equal(wfBtn.children[0], 'Quy trình');
  assert.equal(aiBtn.children[0], 'Đề xuất AI');
  assert.equal(allBtn.props['aria-pressed'], true);

  // Filter to Quy trình -> shows only business + flow
  wfBtn.props.onClick();
  ui = setupWithItems.render();
  assert.ok(find(ui, (n) => n.props?.['data-testid'] === 'ldx-inbox-item-biz:101'));
  assert.ok(find(ui, (n) => n.props?.['data-testid'] === 'ldx-inbox-item-flow:102'));
  assert.equal(find(ui, (n) => n.props?.['data-testid'] === 'ldx-inbox-item-ai:201'), null);
  assert.equal(find(ui, (n) => n.props?.['data-testid'] === 'ldx-inbox-item-prop:202'), null);

  // Filter to Đề xuất AI -> shows only ai_hitl + proposals
  find(ui, (n) => n.props?.['data-testid'] === 'ldx-inbox-filter-ai').props.onClick();
  ui = setupWithItems.render();
  assert.equal(find(ui, (n) => n.props?.['data-testid'] === 'ldx-inbox-item-biz:101'), null);
  assert.equal(find(ui, (n) => n.props?.['data-testid'] === 'ldx-inbox-item-flow:102'), null);
  assert.ok(find(ui, (n) => n.props?.['data-testid'] === 'ldx-inbox-item-ai:201'));
  assert.ok(find(ui, (n) => n.props?.['data-testid'] === 'ldx-inbox-item-prop:202'));

  // Legacy WorkflowTodo must be wrapped in collapsed <details> when inbox has items
  const details = find(ui, (n) => n.type === 'details' && n.props?.['data-testid'] === 'ldx-legacy-workflow-todo-details');
  assert.ok(details, 'Legacy WorkflowTodo must be inside <details> wrapper when inbox has items');
  assert.ok(!details.props.open, 'Legacy WorkflowTodo <details> must be collapsed by default');
  assert.equal(find(details, (n) => n.type === 'summary')?.children?.[0], 'Tác vụ NocoBase gốc');
  assert.ok(find(details, (n) => n.type === 'NativeSchema' && n.props.components), 'SchemaComponent must remain mounted inside details');

  // Case B: Empty inbox -> legacy WorkflowTodo mounts directly without <details> wrapper
  const setupEmpty = makeWorkspaceHarness([]);
  setupEmpty.render();
  await new Promise((r) => setImmediate(r));
  const emptyUi = setupEmpty.render();
  assert.equal(find(emptyUi, (n) => n.type === 'details' && n.props?.['data-testid'] === 'ldx-legacy-workflow-todo-details'), null);
  assert.ok(find(emptyUi, (n) => n.type === 'NativeSchema' && n.props.components));
});

test('SWISS_THEME_CSS enforces Option B logo lockup, Option A topbar declutter, workspace dedup, and select ellipsis', () => {
  for (const fragment of [
    'width: 30px !important',
    'height: 30px !important',
    'margin-left: -16px !important',
    'width: 200px !important',
    'border-right: 1px solid #e2e8f0 !important',
    '.ldx-brand-lockup-title',
    'body[data-ldx-route-kind="workspace"]',
    '@media (max-width: 991px)',
    '[data-testid="plugin-settings-button"]',
    '[data-testid="help-button"]',
    'body[data-ldx-route-kind="settings"]',
    '[data-testid="ui-editor-button"]',
    '.ant-pro-global-header-header-actions > div > div > div:empty',
    '.ant-pro-global-header-header-actions .ant-divider-vertical',
    '.ant-pro-global-header-header-actions [data-testid="user-center-button"]',
    '.ant-pro-global-header-header-actions .ant-dropdown-trigger:has([data-testid="user-center-button"])',
    'vertical-align: middle !important',
    '[data-testid="ldx-workspace-ui-editor-toggle"]',
    '[data-testid="ldx-workspace-command-strip"]',
    '[data-testid="dxos-portal-hero-block"]',
    'text-overflow: ellipsis',
    'body[data-ldx-route-kind="settings"] .ant-layout-sider .ant-menu-root',
    'flex-direction: column !important',
    '[data-menu-id$="-plugin-manager"]',
    'order: 90 !important',
    '[data-menu-id$="-plugin-manager"] + .ant-menu-item-divider',
    'body[data-ldx-route-kind="portal"] .ant-layout-content',
    'body[data-ldx-route-kind="workspace"] .ant-layout-content',
    'padding-bottom: 84px !important',
    'body[data-ldx-route-kind="portal"] .ant-card-body',
    'body[data-ldx-route-kind="portal"] [data-testid="dxos-portal-hero-block"]',
    'body[data-ldx-route-kind="portal"] [data-testid="dxos-kanban-schedule-block"]',
    'padding: 8px 20px 84px !important',
    'body[data-ldx-route-kind="portal"] [data-testid="dxos-kpi-metric-block"]',
    'body[data-ldx-route-kind="portal"] [data-testid="dxos-record-workbench-block"]',
    'body[data-ldx-route-kind="portal"] [data-testid="dxos-chatter-panel"]',
    '[data-testid="dxos-portal-ai-float-btn"]',
    'bottom: 42px !important',
    'right: -8px !important',
    'border-radius: 31px 0 0 31px !important',
    'background: #ffffff !important',
    'body[data-ldx-route-kind="portal"] [data-testid="dxos-kanban-search-input"]',
    'max-width: 760px !important',
  ]) {
    assert.ok(SWISS_THEME_CSS.includes(fragment), `SWISS_THEME_CSS missing ${fragment}`);
  }
  assert.equal(
    /body\[data-ldx-route-kind="settings"\]\s*\[aria-label="Open AI chat"\](?::not\([^)]+\))?\s*\{\s*[^}]*display:\s*none/i.test(SWISS_THEME_CSS),
    false,
    'Settings routes must NOT hide the native AI chat launcher button itself',
  );
  assert.ok(
    /body\[data-ldx-route-kind="settings"\]\s*\[aria-label="Open AI chat"\](?::not\([^)]+\))?\s*\{[^}]*display:\s*inline-flex\s*!important/i.test(SWISS_THEME_CSS),
    'Settings native AI chat button must remain visible as inline-flex Swiss pill',
  );
  assert.ok(
    SWISS_THEME_CSS.includes('linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)'),
    'Settings native AI chat button should render classic purple sparkle gradient square',
  );
  assert.ok(
    SWISS_THEME_CSS.includes('border-radius: 31px 0 0 31px !important'),
    'Settings native AI chat button should render as right-docked rounded tab',
  );
  assert.equal(
    SWISS_THEME_CSS.includes('.ant-pro-global-header-header-actions div:has(> [data-testid="plugin-settings-button"]),'),
    false,
    'Must not hide shared settings wrapper holding portal switcher & notification bell',
  );
});

test('R1: SWISS_THEME_CSS locks top horizontal nav tab geometry/font-weight across states and renders colored filled pill on active tab', () => {
  for (const fragment of [
    '.ant-layout-header .ant-pro-top-nav-header-menu',
    '.ant-layout-header .ant-menu-horizontal > .ant-menu-item-selected',
    '.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-selected > .ant-menu-submenu-title',
    'font-weight: 500 !important;',
    'padding: 0 12px !important;',
    'box-sizing: border-box !important;',
    'border: 1px solid transparent !important;',
    'white-space: nowrap !important;',
    'flex-shrink: 0 !important;',
    'background: #eff6ff !important;',
    'color: #1d4ed8 !important;',
    'border: 1px solid #bfdbfe !important;',
    'border-radius: 8px !important;',
    'box-shadow: inset 0 -2px 0 0 #1677ff !important;',
    '.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-selected > .ant-menu-submenu-title .ant-menu-title-content',
  ]) {
    assert.ok(SWISS_THEME_CSS.includes(fragment), `SWISS_THEME_CSS missing R1 rule: ${fragment}`);
  }

  // Must suppress AntD bottom ::after underline shift on horizontal menu items & submenus
  assert.ok(
    /\.ant-layout-header\s+\.ant-menu-horizontal\s*>\s*\.ant-menu-item::after[\s\S]*?display:\s*none\s*!important;\s*border-bottom:\s*none\s*!important;\s*content:\s*none\s*!important;/i.test(SWISS_THEME_CSS),
    'Must suppress ::after bottom border on horizontal top-nav tabs',
  );

  // Selected / active / hover horizontal nav rules must NOT change font-weight away from 500 or animate padding/width
  const topNavBlock = SWISS_THEME_CSS.slice(
    SWISS_THEME_CSS.indexOf('.ant-layout-header .ant-pro-top-nav-header-menu'),
    SWISS_THEME_CSS.indexOf('.ant-layout-header [data-testid="portal-switcher-button"]:hover'),
  );
  const weightMatches = [...topNavBlock.matchAll(/font-weight:\s*([^;!]+?)\s*(?:!important)?\s*;/g)].map((m) => m[1].trim());
  assert.ok(weightMatches.length >= 3, 'Expected explicit font-weight rules on horizontal top-nav tabs');
  assert.ok(weightMatches.every((w) => w === '500'), `All top-nav font-weights must stay 500 to prevent width shift, got: ${weightMatches.join(', ')}`);
  assert.equal(/transition:[^;]*\b(?:padding|width|margin|font-weight|all)\b/i.test(topNavBlock), false, 'Top-nav transitions must not animate layout geometry');
});

test('TopbarNotificationBell renders compact 32x32 icon-only button without label span and positions corner unread badge', async (t) => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  globalThis.window = {
    location: { pathname: '/p/logistics/ops' },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  globalThis.document = { visibilityState: 'visible', head: { appendChild() {} } };
  t.after(() => {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  });

  let cursor = 0;
  const state = [];
  const effects = [];
  const React = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(init) {
      const idx = cursor++;
      if (!(idx in state)) state[idx] = typeof init === 'function' ? init() : init;
      return [state[idx], (v) => { state[idx] = typeof v === 'function' ? v(state[idx]) : v; }];
    },
    useRef(init) {
      const idx = cursor++;
      return state[idx] ?? (state[idx] = { current: init });
    },
    useCallback: (fn) => fn,
    useEffect(fn) { effects.push(fn); },
  };
  const api = {
    auth: { role: 'root', getToken: () => 'tok-test' },
    request: async (req) => (req.url === 'latticeNotifications:unreadCount' ? { data: { data: { unreadCount: 5 } } } : { data: { data: { items: [] } } }),
  };
  const Bell = createTopbarNotificationBell({ useAPIClient: () => api }, React, {}, {});
  cursor = 0;
  Bell({ pathname: '/p/logistics/ops' });
  while (effects.length) effects.shift()();
  await new Promise((r) => setImmediate(r));
  cursor = 0;
  const tree = Bell({ pathname: '/p/logistics/ops' });
  const btn = find(tree, (n) => n.props?.['data-testid'] === 'ldx-notification-bell-btn');
  assert.ok(btn, 'Topbar bell button must render');
  assert.equal(btn.props['aria-label'], 'Thông báo');
  assert.equal(btn.props.style.width, 32);
  assert.equal(btn.props.style.height, 32);
  assert.equal(btn.props.style.padding, 0);
  assert.equal(btn.props.style.justifyContent, 'center');
  assert.equal(find(btn, (n) => n.type === 'span' && n.children?.[0] === 'Thông báo'), null, 'Topbar bell must omit visible text span');
  const badge = find(btn, (n) => n.props?.['data-testid'] === 'ldx-notification-badge');
  assert.ok(badge, 'Unread badge must render');
  assert.equal(badge.children[0], '5');
  assert.equal(badge.props.style.position, 'absolute');
  assert.equal(badge.props.style.top, -4);
  assert.equal(badge.props.style.right, -4);
});
