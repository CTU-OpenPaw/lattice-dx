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

const PLUGIN_ROOT = path.resolve(__dirname, '..');

function makeStatefulHarness() {
  const stateSlots = [];
  const refSlots = [];
  const effectSlots = [];
  const memoSlots = [];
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
      if (!(i in stateSlots)) stateSlots[i] = typeof init === 'function' ? init() : init;
      return [stateSlots[i], (v) => { stateSlots[i] = typeof v === 'function' ? v(stateSlots[i]) : v; }];
    },
    useRef: (init) => {
      const i = rIdx++;
      if (!(i in refSlots)) refSlots[i] = { current: init };
      return refSlots[i];
    },
    useEffect: (fn, deps) => {
      const i = eIdx++;
      effectSlots[i] = { fn, deps, changed: depsChanged(effectSlots[i]?.deps, deps) };
    },
    useMemo: (fn, deps) => {
      const i = mIdx++;
      if (!memoSlots[i] || depsChanged(memoSlots[i].deps, deps)) {
        memoSlots[i] = { value: fn(), deps };
      }
      return memoSlots[i].value;
    },
    useCallback: (fn, deps) => {
      const i = mIdx++;
      if (!memoSlots[i] || depsChanged(memoSlots[i].deps, deps)) {
        memoSlots[i] = { value: fn, deps };
      }
      return memoSlots[i].value;
    },
  };

  const render = (Comp, props = { children: 'body' }) => {
    sIdx = 0;
    rIdx = 0;
    eIdx = 0;
    mIdx = 0;
    const tree = Comp(props);
    for (const ef of effectSlots) {
      if (ef.changed) {
        ef.changed = false;
        const cln = ef.fn();
        if (typeof cln === 'function') cleanups.push(cln);
      }
    }
    return tree;
  };

  return {
    React,
    render,
    cleanup: () => {
      while (cleanups.length) {
        try { cleanups.pop()(); } catch {}
      }
    },
  };
}

function findNode(node, pred) {
  if (!node || typeof node !== 'object') return null;
  if (pred(node)) return node;
  const kids = Array.isArray(node.children) ? node.children.flat(Infinity) : [];
  for (const k of kids) {
    const hit = findNode(k, pred);
    if (hit) return hit;
  }
  return null;
}

function findAll(node, pred, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (pred(node)) acc.push(node);
  const kids = Array.isArray(node.children) ? node.children.flat(Infinity) : [];
  for (const k of kids) findAll(k, pred, acc);
  return acc;
}

test('PortalAgentLauncher Swiss Precision pill float button, Swiss Light switcher/drawer/error card, and intact chat + SSE behavior', async () => {
  const { createPortalAgentLauncher } = require(path.join(PLUGIN_ROOT, 'src/client/portal-agent-launcher.js'));
  const origWin = global.window;
  const origDoc = global.document;
  const origFetch = global.fetch;
  const origStorage = global.sessionStorage;

  try {
    const mem = new Map();
    global.sessionStorage = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => { mem.set(k, String(v)); },
    };
    const sseListeners = [];
    global.window = {
      location: { pathname: '/p/services', href: 'http://localhost/p/services' },
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent(ev) { sseListeners.push(ev); },
    };
    global.document = {
      visibilityState: 'visible',
      title: 'Dịch vụ Nội bộ',
      querySelector: () => null,
      activeElement: null,
      addEventListener() {},
      removeEventListener() {},
    };

    const encoder = new TextEncoder();
    const ssePayloads = [
      'event: snapshot\ndata: {"portalSlug":"services","revision":1,"blockCount":2,"layoutSignature":"a,b"}\n\n',
      'event: update\ndata: {"portalSlug":"services","revision":2,"blockCount":3,"layoutSignature":"a,b,c","message":"Bố cục mới"}\n\n',
    ];
    let sseFetchCount = 0;
    let sseIdx = 0;
    global.fetch = async (url) => {
      if (String(url).includes('dxosAi:surfaceEvents')) {
        sseFetchCount += 1;
        return {
          ok: true,
          body: {
            getReader: () => ({
              read: async () => (sseIdx < ssePayloads.length
                ? { done: false, value: encoder.encode(ssePayloads[sseIdx++]) }
                : { done: true }),
              cancel: async () => {},
            }),
          },
        };
      }
      return { ok: true, json: async () => ({}) };
    };

    let failNextHealth = false;
    const apiCalls = [];
    const mockApi = {
      auth: { getToken: () => 'tok-swiss' },
      getBaseURL: () => '/api/',
      request: async (req) => {
        apiCalls.push(req);
        if (req.url === 'latticePortals:listAccessible') {
          return { data: { data: [{ slug: 'services', routePath: '/p/services' }] } };
        }
        if (req.url === 'dxosAi:portalAgents') {
          return {
            data: {
              data: {
                isAdmin: false,
                employees: [
                  { username: 'dxos-coordinator', nickname: 'Điều phối viên DX-OS' },
                  { username: 'dxos-ops', nickname: 'Trợ lý Vận hành' },
                ],
              },
            },
          };
        }
        if (req.url === 'dxosAi:checkLlmHealth') {
          if (failNextHealth) {
            return { data: { data: { ok: false, status: 503, code: 'LLM_UNAVAILABLE', message: 'LLM offline' } } };
          }
          return { data: { data: { ok: true, status: 200, code: 'OK' } } };
        }
        if (req.url === 'aiConversations:create') {
          return { data: { data: { sessionId: 'sess-swiss-1' } } };
        }
        if (req.url === 'aiConversations:sendMessages') {
          return { data: { data: { content: 'Đã kiểm tra dịch vụ.' } } };
        }
        return { data: { data: {} } };
      },
    };

    // 1) Float button Swiss Precision pill + SSE intact
    const h1 = makeStatefulHarness();
    const Launcher = createPortalAgentLauncher({ useAPIClient: () => mockApi }, h1.React, {}, {});
    let tree = h1.render(Launcher);
    await new Promise((r) => setTimeout(r, 30));
    tree = h1.render(Launcher);

    assert.equal(sseFetchCount, 1, 'SSE hub must establish exactly 1 stream');
    assert.ok(sseListeners.some((e) => e.type === 'latticedx:surface-updated'), 'SSE update event must still dispatch');
    assert.ok(findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-surface-update-banner'), 'Update banner must still appear');

    const floatBtn = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-float-btn');
    assert.ok(floatBtn, 'Float button must render');
    assert.equal(floatBtn.props['aria-label'], 'Open AI chat');
    assert.equal(floatBtn.props.style.background, '#ffffff');
    assert.equal(floatBtn.props.style.borderRadius, '31px 0 0 31px');
    assert.equal(floatBtn.props.style.bottom, 42);
    assert.equal(floatBtn.props.style.insetInlineEnd, -8);
    assert.ok(
      JSON.stringify(floatBtn).includes('linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)'),
      'Float launcher must render the classic purple-indigo sparkle emblem',
    );

    const styleNode = findNode(tree, (n) => n.type === 'style');
    const styleCss = String(styleNode?.children?.join('') || '');
    assert.ok(styleCss.includes('translateX(-8px)'), 'Float tab hover must slide left with translateX(-8px)');
    assert.ok(styleCss.includes('[aria-label="Open AI chat"]:not([data-testid="dxos-portal-ai-float-btn"]){display:none!important;pointer-events:none!important;}'));

    // 2) Fallback drawer & error card Swiss Light tokens + chat sending intact
    failNextHealth = true;
    await floatBtn.props.onClick({ stopPropagation() {} });
    tree = h1.render(Launcher);

    const drawer = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-fallback-drawer');
    assert.ok(drawer, 'Fallback drawer opens when native triggerTask is unavailable');
    assert.equal(drawer.props.style.background, '#ffffff');
    assert.equal(drawer.props.style.borderLeft, '1px solid #e2e8f0');
    assert.equal(drawer.props.style.color, '#0f172a');
    assert.equal(drawer.props.style.fontVariantNumeric, 'tabular-nums');

    const sendBtn = findNode(drawer, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-fallback-send-btn');
    assert.equal(sendBtn.props.style.background, '#1677ff');
    assert.equal(sendBtn.props.style.color, '#ffffff');

    const errCard = findNode(drawer, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-error-card');
    assert.ok(errCard, 'Error card must appear on 503');
    assert.equal(errCard.props.style.background, '#ffffff');
    assert.equal(errCard.props.style.border, '1px solid #e2e8f0');
    assert.equal(errCard.props.style.color, '#0f172a');
    assert.ok(JSON.stringify(errCard).includes('#dc2626'), 'Error card must use #dc2626 semantic alert');

    // Send a prompt & verify chat sending + user message bubble uses #1677ff
    failNextHealth = false;
    const input = findNode(drawer, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-fallback-input');
    input.props.onChange({ target: { value: 'Kiểm tra trạng thái' } });
    tree = h1.render(Launcher);
    await findNode(tree, (n) => n.type === 'form').props.onSubmit({ preventDefault() {} });
    tree = h1.render(Launcher);
    assert.ok(apiCalls.some((c) => c.url === 'aiConversations:create'));
    assert.ok(apiCalls.some((c) => c.url === 'aiConversations:sendMessages'));
    const drawerDump = JSON.stringify(findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-fallback-drawer'));
    assert.ok(drawerDump.includes('Đã kiểm tra dịch vụ.'));
    assert.ok(drawerDump.includes('#1677ff'));
    h1.cleanup();

    // 3) Native switcher bar Swiss Light tokens
    mem.clear();
    const triggered = [];
    const nativeApp = {
      flowEngine: { context: { ai: { async triggerTask(p) { triggered.push(p); } } } },
    };
    const h2 = makeStatefulHarness();
    const NativeLauncher = createPortalAgentLauncher({ useAPIClient: () => mockApi }, h2.React, {}, nativeApp);
    let nTree = h2.render(NativeLauncher);
    await new Promise((r) => setTimeout(r, 20));
    nTree = h2.render(NativeLauncher);
    const nFloat = findNode(nTree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-float-btn');
    await nFloat.props.onClick({ stopPropagation() {} });
    nTree = h2.render(NativeLauncher);

    const switcherBar = findNode(nTree, (n) => n.props?.['data-testid'] === 'dxos-portal-ai-native-switcher-bar');
    assert.ok(switcherBar, 'Native switcher bar must render');
    assert.equal(switcherBar.props.style.background, '#ffffff');
    assert.equal(switcherBar.props.style.border, '1px solid #e2e8f0');
    assert.equal(switcherBar.props.style.color, '#0f172a');
    assert.equal(switcherBar.props.style.fontVariantNumeric, 'tabular-nums');
    assert.equal(triggered.length, 1);
    h2.cleanup();
  } finally {
    global.window = origWin;
    global.document = origDoc;
    global.fetch = origFetch;
    global.sessionStorage = origStorage;
  }
});

test('AI Studio, Trace Waterfall, Eval Lab, and ER Graph panels use Swiss Light precision tokens (#f8fafc, #ffffff, #e2e8f0, #1677ff, tabular-nums)', async () => {
  const { createDxosAiStudioPage } = require(path.join(PLUGIN_ROOT, 'src/client/ai-studio-page.js'));
  const { renderTraceWaterfallPanel, renderEvalLabPanel } = require(path.join(PLUGIN_ROOT, 'src/client/ai-trace-eval-panel.js'));
  const { renderErGraphPanel } = require(path.join(PLUGIN_ROOT, 'src/client/er-graph-panel.js'));

  const h = makeStatefulHarness();
  const mockApi = {
    request: async (req) => {
      if (req.url === 'dxosAi:listProfiles') {
        return { data: { data: { profiles: [], defaultOrganizationId: 'org-swiss', organizations: ['org-swiss'], catalog: { availableTools: ['dxos_search_enterprise_context'], roleOptions: ['admin'] } } } };
      }
      if (req.url === 'dxosAi:enterpriseTopology') {
        return {
          data: {
            data: {
              defaultOrganizationId: 'org-swiss',
              organizations: ['org-swiss'],
              planes: [{ key: 'aiWorkforceAndMcp', order: 5, name: 'AI Workforce', technologies: ['MCP'], healthy: true, metrics: { activeAiProfilesCount: 4 } }],
            },
          },
        };
      }
      if (req.url === 'dxosAi:quotaSummary') {
        return {
          data: {
            data: {
              organizationId: 'org-swiss',
              day: '2026-12-05',
              dayUsage: { calls: 12, tokens: 3400, costUsd: 0.012, piiRedacted: 1, activeUsers: 2 },
              limits: { orgDailyCalls: 5000, userDailyCalls: 500, orgDailyTokens: 5000000, orgDailyUsd: 50 },
              allTimeTotals: { records: 50, promptTokens: 2000, completionTokens: 1400, estimatedCostUsd: 0.02, piiRedactedCount: 3 },
            },
          },
        };
      }
      return { data: { data: { items: [], apps: [] } } };
    },
  };

  const Page = createDxosAiStudioPage({ useAPIClient: () => mockApi }, h.React, {}, { defaultOrganizationId: 'org-swiss' });
  let tree = h.render(Page, {});
  await new Promise((r) => setTimeout(r, 20));
  tree = h.render(Page, {});

  assert.equal(tree.props['data-testid'], 'dxos-ai-studio-page');
  assert.equal(tree.props.style.background, '#f8fafc');
  assert.equal(tree.props.style.fontVariantNumeric, 'tabular-nums');

  // Verify horizontal Swiss pill tab bar & all 9 tab keys preserved
  const expectedTabs = ['topology', 'workforce', 'mcp', 'audit', 'quota', 'hitl', 'built-apps', 'traces', 'eval-lab'];
  const tabBar = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-sidebar');
  assert.ok(tabBar, 'Tab bar dxos-studio-sidebar must be present');
  const styleTag = findNode(tree, (n) => n.type === 'style');
  const styleCss = String(styleTag?.children?.join('') || '');
  assert.ok(styleCss.includes('.dxos-studio-sidebar{display:flex;flex-wrap:wrap;'));
  assert.ok(styleCss.includes('.dxos-studio-tab-group{display:flex;flex-direction:column;'));

  const headerHeading = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-ai-studio-heading');
  assert.ok(headerHeading, 'Compact header heading dxos-ai-studio-heading must exist');
  assert.equal(headerHeading.children.join(''), 'DX-OS AI Studio');
  assert.equal(headerHeading.children.join('').includes('Trợ lý AI & MCP'), false, 'Heading must not duplicate sidebar label');
  const headerSubtitle = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-ai-studio-subtitle');
  assert.ok(headerSubtitle && headerSubtitle.children.join('').includes('Powered by NocoBase'), 'Header must retain Powered by NocoBase attribution');
  assert.ok(findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-refresh-btn'), 'Refresh button dxos-studio-refresh-btn must exist');

  const tabGroups = findAll(tabBar, (n) => n.props?.className === 'dxos-studio-tab-group');
  assert.equal(tabGroups.length, 3, 'Must render 3 grouped tab clusters evenly in dxos-studio-sidebar');

  for (const key of expectedTabs) {
    const btn = findNode(tree, (n) => n.props?.['data-testid'] === `dxos-tab-${key}`);
    assert.ok(btn, `Tab dxos-tab-${key} must exist`);
    if (key === 'topology') {
      assert.equal(btn.props.style.background, '#1677ff');
      assert.equal(btn.props.style.color, '#ffffff');
      assert.equal(btn.props.style.borderRadius, 999);
    } else {
      assert.equal(btn.props.style.background, '#ffffff');
      assert.equal(btn.props.style.border, '1px solid #e2e8f0');
    }
  }

  // Quick-Connect LLM card Swiss light styling & hairline inputs
  const qcCard = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-quick-connect-llm-card');
  assert.equal(qcCard.props.style.background, '#ffffff');
  assert.equal(qcCard.props.style.border, '1px solid #e2e8f0');
  assert.equal(qcCard.props.style.borderRadius, 10);
  const qcSubmit = findNode(qcCard, (n) => n.props?.['data-testid'] === 'dxos-qc-submit-btn');
  assert.equal(qcSubmit.props.style.background, '#1677ff');
  const qcSelect = findNode(qcCard, (n) => n.props?.['data-testid'] === 'dxos-qc-provider-select');
  assert.equal(qcSelect.props.style.border, '1px solid #e2e8f0');

  // Switch to Quota tab -> verify tabular-nums & #ffffff cards
  findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-tab-quota').props.onClick();
  tree = h.render(Page, {});
  await new Promise((r) => setTimeout(r, 20));
  tree = h.render(Page, {});
  const quotaTab = findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-ai-quota-tab');
  assert.equal(quotaTab.props.style.background, '#ffffff');
  assert.equal(quotaTab.props.style.borderRadius, 10);
  assert.equal(quotaTab.props.style.fontVariantNumeric, 'tabular-nums');

  // Trace Waterfall & Eval Lab Swiss tokens
  const traceTree = renderTraceWaterfallPanel(h.React, {
    organizationId: 'org-swiss',
    traces: [{ traceId: 't-1', rootSpanName: 'invoke_agent', agentName: 'dxos-ops', status: 'ok', durationMs: 120, totalTokens: 50, spanCount: 1 }],
  });
  assert.equal(traceTree.props.style.borderRadius, 10);
  assert.equal(traceTree.props.style.background, '#ffffff');
  assert.equal(traceTree.props.style.fontVariantNumeric, 'tabular-nums');
  assert.equal(findNode(traceTree, (n) => n.props?.['data-testid'] === 'dxos-trace-refresh-btn').props.style.background, '#1677ff');

  const evalTree = renderEvalLabPanel(h.React, { organizationId: 'org-swiss' });
  assert.equal(evalTree.props.style.borderRadius, 10);
  assert.equal(evalTree.props.style.background, '#ffffff');
  assert.equal(evalTree.props.style.fontVariantNumeric, 'tabular-nums');
  assert.equal(findNode(evalTree, (n) => n.props?.['data-testid'] === 'dxos-eval-run-btn').props.style.background, '#1677ff');

  // ER Graph Swiss tokens
  const erTree = renderErGraphPanel(h.React, {
    erGraph: {
      nodes: [{ id: 'orders', kind: 'entity', fields: [{ name: 'id', type: 'bigInt' }] }],
      edges: [],
    },
  });
  assert.equal(erTree.props.style.borderRadius, 10);
  assert.equal(erTree.props.style.background, '#ffffff');
  assert.ok(JSON.stringify(erTree).includes('#1677ff'));

  h.cleanup();
});

test('DxosAiClientPlugin pins dxos-ai at sort: 20 with Vietnamese title Trợ lý AI & MCP and Clause 5.2 attribution', async () => {
  const Module = require('node:module');
  const { readFileSync } = require('node:fs');
  const clientIndexPath = path.join(PLUGIN_ROOT, 'src/client/index.js');
  const src = readFileSync(clientIndexPath, 'utf8');
  assert.match(src, /@copyright \(C\) 2026 CTU-OpenPaw/);
  assert.match(src, /SPDX-License-Identifier: Apache-2\.0/);
  assert.match(src, /'use strict';/);

  const origLoad = Module._load;
  const h = makeStatefulHarness();
  try {
    Module._load = function (request, parent, isMain) {
      if (request === '@nocobase/client') {
        return {
          Plugin: class MockPlugin {
            constructor(app) { this.app = app; }
          },
          useAPIClient: () => ({ request: async () => ({ data: {} }) }),
        };
      }
      if (request === 'react') return h.React;
      if (request === 'antd') return {};
      return origLoad.apply(this, arguments);
    };

    delete require.cache[require.resolve(clientIndexPath)];
    const clientMod = require(clientIndexPath);
    const DxosAiClientPlugin = clientMod.default || clientMod;
    assert.match(String(clientMod.CLAUSE_52_ATTRIBUTION || ''), /Powered by NocoBase/);

    const addedSettings = [];
    const usedPlugins = [];
    const mockApp = {
      pluginSettingsManager: {
        add(key, opts) { addedSettings.push({ key, opts }); },
      },
      use(pluginComp) { usedPlugins.push(pluginComp); },
      apiClient: { request: async () => ({ data: {} }) },
    };

    const inst = new DxosAiClientPlugin(mockApp);
    await inst.load();

    const aiSetting = addedSettings.find((s) => s.key === 'dxos-ai');
    assert.ok(aiSetting, 'DxosAiClientPlugin must register dxos-ai');
    assert.equal(aiSetting.opts.title, 'Trợ lý AI & MCP');
    assert.equal(aiSetting.opts.icon, 'RobotOutlined');
    assert.equal(aiSetting.opts.aclSnippet, 'pm');
    assert.equal(aiSetting.opts.isPinned, true);
    assert.equal(aiSetting.opts.sort, 20);
    assert.equal(typeof aiSetting.opts.Component, 'function');
    assert.equal(usedPlugins.length, 1, 'PortalAgentLauncher must remain registered via app.use');
  } finally {
    Module._load = origLoad;
    h.cleanup();
  }
});

test('mergeDynamicRoleOptions and mergeDynamicPortalOptions dynamically merge live roles/portals with clean ordering, filtering, and fallbacks', () => {
  const {
    DEFAULT_ROLE_OPTIONS,
    DEFAULT_PORTALS,
    mergeDynamicRoleOptions,
    mergeDynamicPortalOptions,
  } = require(path.join(PLUGIN_ROOT, 'src/client/ai-studio-page.js'));

  assert.equal(typeof mergeDynamicRoleOptions, 'function', 'mergeDynamicRoleOptions must be exported');
  assert.equal(typeof mergeDynamicPortalOptions, 'function', 'mergeDynamicPortalOptions must be exported');
  assert.ok(Array.isArray(DEFAULT_PORTALS) && DEFAULT_PORTALS.includes('admin-studio'), 'DEFAULT_PORTALS must be exported');

  // 1) Role merging: keeps DEFAULT_ROLE_OPTIONS + root/admin/ldx_* from roles:list + profile allowedRoles; drops member/anonymous/guest
  const mekongApiRoles = [
    { name: 'root', hidden: true },
    { name: 'admin' },
    { name: 'member' },
    { name: 'anonymous' },
    { name: 'guest' },
    { name: 'ldx_admin' },
    { name: 'ldx_executive' },
    { name: 'ldx_director' },
    { name: 'ldx_manager' },
    { name: 'ldx_sourcing' },
    { name: 'ldx_production' },
    { name: 'ldx_qa_haccp' },
    { name: 'ldx_coldchain' },
    { name: 'ldx_export_sales' },
    { name: 'ldx_hr_hse' },
    { name: 'ldx_finance' },
    { name: 'ldx_warehouse' },
    { name: 'ldx_dispatcher' },
    { name: 'ldx_driver' },
    { name: 'ldx_employee' },
  ];
  const mergedRoles = mergeDynamicRoleOptions(
    DEFAULT_ROLE_OPTIONS,
    mekongApiRoles,
    [{ allowedRoles: ['ldx_qa_haccp', 'custom_auditor', ''] }],
  );
  for (const expectedRole of [
    'root', 'admin', 'ldx_admin', 'ldx_executive', 'ldx_director', 'ldx_manager',
    'ldx_sourcing', 'ldx_production', 'ldx_qa_haccp', 'ldx_coldchain', 'ldx_export_sales',
    'ldx_hr_hse', 'ldx_finance', 'ldx_warehouse', 'ldx_dispatcher', 'ldx_driver',
    'ldx_employee', 'ldx_operator', 'custom_auditor',
  ]) {
    assert.ok(mergedRoles.includes(expectedRole), `Expected role ${expectedRole} in merged roles`);
  }
  assert.equal(mergedRoles.includes('member'), false, 'member role must be excluded');
  assert.equal(mergedRoles.includes('anonymous'), false, 'anonymous role must be excluded');
  assert.equal(mergedRoles.includes('guest'), false, 'guest role must be excluded');
  assert.equal(new Set(mergedRoles).size, mergedRoles.length, 'Merged roles must be deduplicated');
  assert.equal(mergedRoles[0], 'root');
  assert.equal(mergedRoles[1], 'admin');

  // Role fallback when API/profiles are empty
  assert.deepEqual(mergeDynamicRoleOptions(undefined, null, null), DEFAULT_ROLE_OPTIONS);

  // 2) Portal merging: Mekong AquaAgro 9 live enabled custom portals + admin-studio + profile bindings (no stale defaults, no disabled/builtin/*)
  const mekongApiPortals = [
    { uid: 'admin-layout-model', slug: 'admin', routePath: '/admin', enabled: true, builtin: true },
    { uid: 'mobile-layout-model', slug: 'mobile', routePath: '/m', layoutType: 'mobile', enabled: true, builtin: true },
    { uid: 'ldx-portal-my-hr', slug: 'my-hr', routePath: '/p/my-hr', enabled: true, builtin: false },
    { uid: 'ldx-portal-sourcing', slug: 'sourcing', routePath: '/p/sourcing', enabled: true, builtin: false },
    { uid: 'ldx-portal-production', slug: 'production', routePath: '/p/production', enabled: true, builtin: false },
    { uid: 'ldx-portal-qa-haccp', slug: 'qa-haccp', routePath: '/p/qa-haccp', enabled: true, builtin: false },
    { uid: 'ldx-portal-coldchain', slug: 'coldchain', routePath: '/p/coldchain', enabled: true, builtin: false },
    { uid: 'ldx-portal-export-sales', slug: 'export-sales', routePath: '/p/export-sales', enabled: true, builtin: false },
    { uid: 'ldx-portal-hr-hse', slug: 'hr-hse', routePath: '/p/hr-hse', enabled: true, builtin: false },
    { uid: 'ldx-portal-finance', slug: 'finance', routePath: '/p/finance', enabled: true, builtin: false },
    { uid: 'ldx-portal-executive', slug: 'executive', routePath: '/p/executive', enabled: true, builtin: false },
    { uid: 'ldx-portal-archived', slug: 'archived-ops', routePath: '/p/archived-ops', enabled: false, builtin: false },
  ];
  const mergedPortals = mergeDynamicPortalOptions(
    DEFAULT_PORTALS,
    mekongApiPortals,
    [{ portalBindings: ['*', 'qa-haccp', 'fleet-telemetry'] }],
  );
  assert.deepEqual(mergedPortals, [
    'my-hr',
    'sourcing',
    'production',
    'qa-haccp',
    'coldchain',
    'export-sales',
    'hr-hse',
    'finance',
    'executive',
    'fleet-telemetry',
    'admin-studio',
  ]);

  // Portal fallback to DEFAULT_PORTALS when no live custom portals exist (empty or builtin-only)
  assert.deepEqual(mergeDynamicPortalOptions(DEFAULT_PORTALS, [], []), DEFAULT_PORTALS);
  assert.deepEqual(
    mergeDynamicPortalOptions(DEFAULT_PORTALS, [{ uid: 'admin-layout-model', slug: 'admin', enabled: true, builtin: true }], []),
    DEFAULT_PORTALS,
  );
});

test('createDxosAiStudioPage Tab 2 dynamically loads roles:list and latticePortals:listAccessible chips and fails soft on errors', async () => {
  const { createDxosAiStudioPage, DEFAULT_ROLE_OPTIONS, DEFAULT_PORTALS } = require(path.join(PLUGIN_ROOT, 'src/client/ai-studio-page.js'));

  const mekongRoles = [
    { name: 'root', hidden: true },
    { name: 'admin' },
    { name: 'member' },
    { name: 'anonymous' },
    { name: 'ldx_admin' },
    { name: 'ldx_executive' },
    { name: 'ldx_director' },
    { name: 'ldx_manager' },
    { name: 'ldx_sourcing' },
    { name: 'ldx_production' },
    { name: 'ldx_qa_haccp' },
    { name: 'ldx_coldchain' },
    { name: 'ldx_export_sales' },
    { name: 'ldx_hr_hse' },
    { name: 'ldx_finance' },
    { name: 'ldx_warehouse' },
    { name: 'ldx_dispatcher' },
    { name: 'ldx_driver' },
    { name: 'ldx_employee' },
  ];
  const mekongPortals = [
    { uid: 'admin-layout-model', slug: 'admin', routePath: '/admin', enabled: true, builtin: true },
    { uid: 'ldx-portal-my-hr', slug: 'my-hr', routePath: '/p/my-hr', enabled: true, builtin: false },
    { uid: 'ldx-portal-sourcing', slug: 'sourcing', routePath: '/p/sourcing', enabled: true, builtin: false },
    { uid: 'ldx-portal-production', slug: 'production', routePath: '/p/production', enabled: true, builtin: false },
    { uid: 'ldx-portal-qa-haccp', slug: 'qa-haccp', routePath: '/p/qa-haccp', enabled: true, builtin: false },
    { uid: 'ldx-portal-coldchain', slug: 'coldchain', routePath: '/p/coldchain', enabled: true, builtin: false },
    { uid: 'ldx-portal-export-sales', slug: 'export-sales', routePath: '/p/export-sales', enabled: true, builtin: false },
    { uid: 'ldx-portal-hr-hse', slug: 'hr-hse', routePath: '/p/hr-hse', enabled: true, builtin: false },
    { uid: 'ldx-portal-finance', slug: 'finance', routePath: '/p/finance', enabled: true, builtin: false },
    { uid: 'ldx-portal-executive', slug: 'executive', routePath: '/p/executive', enabled: true, builtin: false },
    { uid: 'ldx-portal-hidden', slug: 'disabled-zone', routePath: '/p/disabled-zone', enabled: false, builtin: false },
  ];

  // 1) Happy path with live Mekong AquaAgro roles + portals
  const apiCalls = [];
  const h1 = makeStatefulHarness();
  const mockApi = {
    request: async (req) => {
      apiCalls.push(req);
      if (req.url === 'dxosAi:listProfiles') {
        return {
          data: {
            data: {
              profiles: [
                {
                  username: 'mekong-qa-ai',
                  nickname: 'Trợ lý QA HACCP',
                  organizationId: 'mekong-aqua',
                  allowedRoles: ['ldx_qa_haccp', 'ldx_coldchain', 'lab_specialist'],
                  portalBindings: ['qa-haccp', 'coldchain'],
                },
                {
                  username: 'dxos-architect',
                  nickname: 'Architect',
                  organizationId: 'mekong-aqua',
                  allowedRoles: ['root', 'admin', 'ldx_admin'],
                  portalBindings: ['*'],
                },
              ],
              defaultOrganizationId: 'mekong-aqua',
              organizations: ['mekong-aqua'],
              catalog: { availableTools: ['dxos_search_enterprise_context'], roleOptions: DEFAULT_ROLE_OPTIONS },
            },
          },
        };
      }
      if (req.url === 'dxosAi:enterpriseTopology') {
        return { data: { data: { defaultOrganizationId: 'mekong-aqua', organizations: ['mekong-aqua'], planes: [] } } };
      }
      if (req.url === 'dxosAi:auditLogs') {
        return { data: { data: { items: [], total: 0 } } };
      }
      if (req.url === 'roles:list') {
        return { data: { data: mekongRoles } };
      }
      if (req.url === 'latticePortals:listAccessible') {
        return { data: { data: mekongPortals } };
      }
      return { data: { data: {} } };
    },
  };

  const Page = createDxosAiStudioPage({ useAPIClient: () => mockApi }, h1.React, {}, {});
  let tree = h1.render(Page, {});
  await new Promise((r) => setTimeout(r, 25));
  tree = h1.render(Page, {});

  assert.ok(
    apiCalls.some((c) => c.url === 'roles:list' && Number(c.params?.pageSize) === 100),
    'Studio loadAll must fetch roles:list with pageSize=100',
  );
  assert.ok(
    apiCalls.some((c) => c.url === 'latticePortals:listAccessible'),
    'Studio loadAll must fetch latticePortals:listAccessible',
  );

  // Switch to Tab 2 (workforce)
  findNode(tree, (n) => n.props?.['data-testid'] === 'dxos-tab-workforce').props.onClick();
  tree = h1.render(Page, {});

  const buttons = findAll(tree, (n) => n.type === 'button');
  const buttonLabels = buttons.map((b) => (Array.isArray(b.children) ? b.children.join('') : ''));

  for (const role of ['ldx_sourcing', 'ldx_production', 'ldx_qa_haccp', 'ldx_coldchain', 'ldx_export_sales', 'ldx_hr_hse', 'ldx_finance', 'ldx_executive', 'lab_specialist']) {
    assert.ok(buttonLabels.includes(role), `Tab 2 must render dynamic role chip "${role}"`);
  }
  assert.equal(buttonLabels.includes('member'), false, 'Tab 2 must not render system member role chip');
  assert.equal(buttonLabels.includes('anonymous'), false, 'Tab 2 must not render system anonymous role chip');

  for (const slug of ['my-hr', 'sourcing', 'production', 'qa-haccp', 'coldchain', 'export-sales', 'hr-hse', 'finance', 'executive', 'admin-studio']) {
    assert.ok(buttonLabels.includes(`/p/${slug}`), `Tab 2 must render dynamic portal chip "/p/${slug}"`);
  }
  assert.equal(buttonLabels.includes('/p/disabled-zone'), false, 'Disabled portal must not render as a chip');
  assert.equal(buttonLabels.includes('/p/admin'), false, 'Builtin admin layout must not render as /p/admin chip');
  assert.equal(buttonLabels.includes('/p/*'), false, 'Wildcard * must not render as /p/* chip');
  assert.equal(buttonLabels.includes('/p/procurement'), false, 'Legacy default portal procurement must not appear when live custom portals exist');

  // Clicking a dynamic role chip and a dynamic portal chip toggles selection state (primary #1677ff)
  const qaRoleBtn = buttons.find((b) => Array.isArray(b.children) && b.children.join('') === 'ldx_qa_haccp');
  assert.equal(qaRoleBtn.props.style.background, '#ffffff');
  qaRoleBtn.props.onClick();
  const coldPortalBtn = buttons.find((b) => Array.isArray(b.children) && b.children.join('') === '/p/coldchain');
  assert.equal(coldPortalBtn.props.style.background, '#ffffff');
  coldPortalBtn.props.onClick();
  tree = h1.render(Page, {});
  const updatedButtons = findAll(tree, (n) => n.type === 'button');
  assert.equal(
    updatedButtons.find((b) => Array.isArray(b.children) && b.children.join('') === 'ldx_qa_haccp').props.style.background,
    '#1677ff',
    'Clicking dynamic role chip must toggle it active',
  );
  assert.equal(
    updatedButtons.find((b) => Array.isArray(b.children) && b.children.join('') === '/p/coldchain').props.style.background,
    '#1677ff',
    'Clicking dynamic portal chip must toggle it active',
  );
  h1.cleanup();

  // 2) Fail-soft path: roles:list and latticePortals:listAccessible reject -> no error banner, clean fallback to defaults
  const h2 = makeStatefulHarness();
  const failingApi = {
    request: async (req) => {
      if (req.url === 'dxosAi:listProfiles') {
        return { data: { data: { profiles: [], defaultOrganizationId: 'org-fallback', catalog: { availableTools: [] } } } };
      }
      if (req.url === 'dxosAi:enterpriseTopology') {
        return { data: { data: { defaultOrganizationId: 'org-fallback', planes: [] } } };
      }
      if (req.url === 'dxosAi:auditLogs') {
        return { data: { data: { items: [], total: 0 } } };
      }
      if (req.url === 'roles:list' || req.url === 'latticePortals:listAccessible') {
        throw new Error('Network unavailable');
      }
      return { data: { data: {} } };
    },
  };
  const FallbackPage = createDxosAiStudioPage({ useAPIClient: () => failingApi }, h2.React, {}, {});
  let fbTree = h2.render(FallbackPage, {});
  await new Promise((r) => setTimeout(r, 25));
  fbTree = h2.render(FallbackPage, {});
  findNode(fbTree, (n) => n.props?.['data-testid'] === 'dxos-tab-workforce').props.onClick();
  fbTree = h2.render(FallbackPage, {});

  assert.equal(JSON.stringify(fbTree).includes('Network unavailable'), false, 'Fail-soft role/portal fetch must not surface error notice');
  const fbLabels = findAll(fbTree, (n) => n.type === 'button').map((b) => (Array.isArray(b.children) ? b.children.join('') : ''));
  for (const r of DEFAULT_ROLE_OPTIONS) {
    assert.ok(fbLabels.includes(r), `Fallback Tab 2 must render default role "${r}"`);
  }
  for (const slug of DEFAULT_PORTALS) {
    assert.ok(fbLabels.includes(`/p/${slug}`), `Fallback Tab 2 must render default portal "/p/${slug}"`);
  }
  h2.cleanup();
});
