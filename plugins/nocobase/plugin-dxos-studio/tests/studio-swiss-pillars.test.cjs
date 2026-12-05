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
const { readFileSync } = require('node:fs');
const { pathToFileURL } = require('node:url');

const PLUGIN_ROOT = path.resolve(__dirname, '..');
const HEADER_SCRIPT = path.resolve(PLUGIN_ROOT, '../../../scripts/source-headers.mjs');

function collectNodes(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, pred, out);
    return out;
  }
  if (pred(node)) out.push(node);
  if (Array.isArray(node.children)) collectNodes(node.children, pred, out);
  return out;
}

function textOf(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && Array.isArray(node.children)) return textOf(node.children);
  return '';
}

function createReactHarness() {
  const statesByComponent = new WeakMap();
  const effectsByComponent = new WeakMap();
  const memosByComponent = new WeakMap();
  const callbacksByComponent = new WeakMap();
  let currentComponent = null;
  let stateIdx = 0;
  let effectIdx = 0;
  let memoIdx = 0;
  let callbackIdx = 0;
  const pendingEffects = [];

  function getBucket(map, comp) {
    let arr = map.get(comp);
    if (!arr) {
      arr = [];
      map.set(comp, arr);
    }
    return arr;
  }

  function depsChanged(prev, next) {
    if (!prev || !Array.isArray(next) || next.length !== prev.length) return true;
    return next.some((d, i) => !Object.is(d, prev[i]));
  }

  const React = {
    Fragment: 'Fragment',
    createElement(type, props, ...children) {
      const flat = [];
      for (const c of children) {
        if (Array.isArray(c)) flat.push(...c);
        else flat.push(c);
      }
      return { type, props: props || {}, children: flat };
    },
    useState(init) {
      const comp = currentComponent;
      const bucket = getBucket(statesByComponent, comp);
      const idx = stateIdx++;
      if (bucket.length <= idx) {
        bucket[idx] = typeof init === 'function' ? init() : init;
      }
      return [
        bucket[idx],
        (next) => {
          bucket[idx] = typeof next === 'function' ? next(bucket[idx]) : next;
        },
      ];
    },
    useEffect(fn, deps) {
      const comp = currentComponent;
      const bucket = getBucket(effectsByComponent, comp);
      const idx = effectIdx++;
      const prev = bucket[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        bucket[idx] = { deps: Array.isArray(deps) ? deps.slice() : null };
        pendingEffects.push(fn);
      }
    },
    useCallback(fn, deps) {
      const comp = currentComponent;
      const bucket = getBucket(callbacksByComponent, comp);
      const idx = callbackIdx++;
      const prev = bucket[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        bucket[idx] = { deps: Array.isArray(deps) ? deps.slice() : null, fn };
      }
      return bucket[idx].fn;
    },
    useMemo(fn, deps) {
      const comp = currentComponent;
      const bucket = getBucket(memosByComponent, comp);
      const idx = memoIdx++;
      const prev = bucket[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        bucket[idx] = { deps: Array.isArray(deps) ? deps.slice() : null, value: fn() };
      }
      return bucket[idx].value;
    },
  };

  function renderNode(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(renderNode);
    if (typeof node.type === 'function') {
      const prevComp = currentComponent;
      const prevS = stateIdx;
      const prevE = effectIdx;
      const prevM = memoIdx;
      const prevC = callbackIdx;
      currentComponent = node.type;
      stateIdx = 0;
      effectIdx = 0;
      memoIdx = 0;
      callbackIdx = 0;
      let out;
      try {
        out = node.type(node.props || {});
      } finally {
        currentComponent = prevComp;
        stateIdx = prevS;
        effectIdx = prevE;
        memoIdx = prevM;
        callbackIdx = prevC;
      }
      return renderNode(out);
    }
    if (Array.isArray(node.children)) {
      return { ...node, children: node.children.map(renderNode) };
    }
    return node;
  }

  async function mountAndFlush(ComponentFn, props = {}) {
    let tree = renderNode(React.createElement(ComponentFn, props));
    for (let pass = 0; pass < 6 && pendingEffects.length > 0; pass += 1) {
      const batch = pendingEffects.splice(0, pendingEffects.length);
      for (const eff of batch) await eff();
      await new Promise((resolve) => setImmediate(resolve));
      tree = renderNode(React.createElement(ComponentFn, props));
    }
    return tree;
  }

  return {
    React,
    render: (ComponentFn, props = {}) => renderNode(React.createElement(ComponentFn, props)),
    mountAndFlush,
  };
}

function createMockClient() {
  return {
    useAPIClient: () => ({
      request: async () => ({
        data: {
          data: {
            items: [],
            organizations: ['org-a'],
            organizationCounts: { 'org-a': 1 },
            plugins: [],
            counts: {},
          },
        },
      }),
    }),
  };
}

test('Swiss Precision files carry valid CTU-OpenPaw SPDX headers', async () => {
  const { addSourceHeader } = await import(pathToFileURL(HEADER_SCRIPT).href);
  const targets = [
    path.join(PLUGIN_ROOT, 'src/client/studio-settings.js'),
    path.join(PLUGIN_ROOT, 'src/client/builder-broker-panels.js'),
    path.join(PLUGIN_ROOT, 'src/client/notify-panel.js'),
    path.join(PLUGIN_ROOT, 'src/client/public-form-builder.js'),
    path.join(PLUGIN_ROOT, 'src/client/approval-inbox-panel.js'),
    path.join(PLUGIN_ROOT, 'src/client/flow/connected-apps-panel.js'),
    __filename,
  ];
  for (const fp of targets) {
    const src = readFileSync(fp, 'utf8');
    assert.equal(addSourceHeader(src, fp).status, 'present', `Missing SPDX header in ${fp}`);
  }
});

test('studio-settings renders 3-pillar header strip, switches pillars cleanly, preserves all tabs & governance nav, and renders Clause 5.2 footer', async () => {
  const { createDxosStudioSettingsPage, STUDIO_PILLARS } = require(path.join(PLUGIN_ROOT, 'src/client/studio-settings.js'));
  assert.equal(STUDIO_PILLARS.length, 3);

  const navigated = [];
  const harness = createReactHarness();
  const Page = createDxosStudioSettingsPage(createMockClient(), harness.React, {}, {
    router: { navigate: (p) => navigated.push(p) },
  });

  let tree = await harness.mountAndFlush(Page);

  // Pillar strip sits directly above dxos-studio-shell inside dxos-studio-settings-page
  const rootChildren = tree.children || [];
  const stripIdx = rootChildren.findIndex((c) => c?.props?.['data-testid'] === 'dxos-studio-pillar-strip');
  const shellIdx = rootChildren.findIndex((c) => c?.props?.['data-testid'] === 'dxos-studio-shell');
  const footerIdx = rootChildren.findIndex((c) => c?.props?.['data-testid'] === 'dxos-studio-clause52-footer');
  assert.ok(stripIdx >= 0 && shellIdx > stripIdx && footerIdx > shellIdx, 'Order must be pillar-strip -> shell -> clause52-footer');

  const p1 = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-pillar-1')[0];
  const p2 = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-pillar-2')[0];
  const p3 = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-pillar-3')[0];
  assert.ok(p1 && p2 && p3);
  assert.ok(textOf(p1).includes('1. Không gian & Cổng'));
  assert.ok(textOf(p2).includes('2. Tự động hóa & OAuth2'));
  assert.ok(textOf(p3).includes('3. AI & Tuân thủ'));

  // Default tab 'workflows' activates Pillar 2 (#1677ff border & #eff6ff tint)
  assert.equal(p2.props['aria-pressed'], true);
  assert.equal(p2.props.style.border, '1px solid #1677ff');
  assert.equal(p2.props.style.background, '#eff6ff');
  assert.equal(p1.props['aria-pressed'], false);
  assert.equal(p1.props.style.border, '1px solid #e2e8f0');
  assert.equal(p1.props.style.background, '#ffffff');

  // Swiss horizontal sub-tab bar styling + single-column stacked shell
  const shell = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-shell')[0];
  assert.equal(shell.props.style.flexDirection, 'column');
  const sidebar = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-sidebar')[0];
  assert.equal(sidebar.props.role, 'tablist');
  assert.equal(sidebar.props['aria-orientation'], 'horizontal');
  assert.equal(sidebar.props.style.display, 'flex');
  assert.equal(sidebar.props.style.flexWrap, 'wrap');
  assert.equal(sidebar.props.style.gap, 6);
  assert.equal(sidebar.props.style.flexDirection, undefined);
  assert.equal(sidebar.props.style.background, '#fbfbfd');
  assert.equal(sidebar.props.style.border, '1px solid #e2e8f0');
  assert.equal(sidebar.props.style.width, '100%');
  assert.equal(JSON.stringify(tree).includes('Mở Trung tâm AI Workforce'), false, 'Duplicate AI Workforce jump button must be removed');

  // Default Pillar 2 renders ONLY its 6 horizontal tabs + connectors link (no Pillar 1/3 tabs or governance nav)
  const p2Tablist = collectNodes(tree, (n) => n.props?.role === 'tablist')[0];
  assert.equal(p2Tablist.props['aria-orientation'], 'horizontal');
  assert.deepEqual(
    collectNodes(p2Tablist, (n) => n.props?.role === 'tab').map((t) => t.props['data-testid']),
    [
      'dxos-studio-tab-workflows',
      'dxos-studio-tab-approvals',
      'dxos-studio-tab-automation',
      'dxos-studio-tab-broker',
      'dxos-studio-tab-notify',
      'dxos-studio-tab-outbox',
    ],
  );
  assert.equal(collectNodes(p2Tablist, (n) => n.props?.['data-testid'] === 'dxos-studio-link-connectors').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-governance-nav').length, 0);

  // Switch to Pillar 1 -> highlights Pillar 1, jumps to 'portals', renders ONLY 4 Pillar 1 tabs
  p1.props.onClick();
  tree = await harness.mountAndFlush(Page);
  const p1After = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-pillar-1')[0];
  assert.equal(p1After.props['aria-pressed'], true);
  assert.equal(p1After.props.style.border, '1px solid #1677ff');
  assert.equal(p1After.props.style.background, '#eff6ff');
  const p1Tablist = collectNodes(tree, (n) => n.props?.role === 'tablist')[0];
  assert.deepEqual(
    collectNodes(p1Tablist, (n) => n.props?.role === 'tab').map((t) => t.props['data-testid']),
    [
      'dxos-studio-tab-portals',
      'dxos-studio-tab-builder',
      'dxos-studio-tab-forms',
      'dxos-studio-tab-gitops',
    ],
  );
  const portalsTab = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-tab-portals')[0];
  assert.equal(portalsTab.props['aria-selected'], true);
  assert.equal(portalsTab.props.style.background, '#eff6ff');
  assert.equal(portalsTab.props.style.color, '#1677ff');

  // Switch to Pillar 3 -> highlights Pillar 3, jumps to 'plugins', renders 2 core tabs + 6 governance nav tabs (8 total)
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-pillar-3')[0].props.onClick();
  tree = await harness.mountAndFlush(Page);
  const p3After = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-pillar-3')[0];
  assert.equal(p3After.props['aria-pressed'], true);
  assert.equal(p3After.props.style.border, '1px solid #1677ff');
  assert.equal(p3After.props.style.background, '#eff6ff');
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-tab-plugins')[0].props['aria-selected'], true);

  const tablist = collectNodes(tree, (n) => n.props?.role === 'tablist')[0];
  assert.deepEqual(
    collectNodes(tablist, (n) => n.props?.role === 'tab').map((t) => t.props['data-testid']),
    ['dxos-studio-tab-plugins', 'dxos-studio-tab-pof'],
  );
  const govNav = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-governance-nav')[0];
  assert.ok(govNav);
  for (const govId of ['api-keys', 'ledger', 'data-gov', 'wms-epod', 'dmn', 'delegations']) {
    assert.ok(collectNodes(govNav, (n) => n.props?.['data-testid'] === `dxos-studio-tab-${govId}`).length === 1);
  }
  assert.equal(
    collectNodes(tablist, (n) => n.props?.role === 'tab').length
      + collectNodes(govNav, (n) => n.props?.['data-testid']?.startsWith('dxos-studio-tab-')).length,
    8,
  );

  // Clause 5.2 footer + license link
  const footer = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-clause52-footer')[0];
  assert.ok(footer);
  assert.ok(textOf(footer).includes('Powered by NocoBase · Tuân thủ Giấy phép Clause 5.2'));
  const licenseBtn = collectNodes(footer, (n) => n.props?.['data-testid'] === 'dxos-studio-license-link')[0];
  assert.ok(licenseBtn && textOf(licenseBtn).includes('Quản lý Giấy phép'));
  licenseBtn.props.onClick();
  assert.deepEqual(navigated, ['/admin/settings/license']);
});

test('deep-link ?tab= sets matching activePillar highlight and renders active sub-tab in horizontal strip immediately', async () => {
  const { createDxosStudioSettingsPage } = require(path.join(PLUGIN_ROOT, 'src/client/studio-settings.js'));
  const origWin = globalThis.window;
  try {
    for (const [search, expectedPillar, expectedTabTestId, expectedAttr] of [
      ['?tab=builder', '1', 'dxos-studio-tab-builder', 'aria-selected'],
      ['?tab=notify', '2', 'dxos-studio-tab-notify', 'aria-selected'],
      ['?tab=governance&section=dmn', '3', 'dxos-studio-tab-dmn', 'aria-pressed'],
    ]) {
      globalThis.window = { location: { search } };
      const harness = createReactHarness();
      const Page = createDxosStudioSettingsPage(createMockClient(), harness.React, {}, {});
      const tree = await harness.mountAndFlush(Page);
      const activeCard = collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-studio-pillar-${expectedPillar}`)[0];
      assert.equal(activeCard.props['aria-pressed'], true, `Expected pillar ${expectedPillar} active for ${search}`);
      assert.equal(activeCard.props.style.border, '1px solid #1677ff');
      const activeSubTab = collectNodes(tree, (n) => n.props?.['data-testid'] === expectedTabTestId)[0];
      assert.ok(activeSubTab, `Expected sub-tab ${expectedTabTestId} visible immediately for ${search}`);
      assert.equal(activeSubTab.props[expectedAttr], true, `Expected ${expectedTabTestId} active for ${search}`);
    }
  } finally {
    if (origWin === undefined) delete globalThis.window;
    else globalThis.window = origWin;
  }
});

test('sub-panels apply consistent Swiss Precision Light styling and preserve testids', async () => {
  const { createBuilderBrokerPanels } = require(path.join(PLUGIN_ROOT, 'src/client/builder-broker-panels.js'));
  const { createNotifyPanel } = require(path.join(PLUGIN_ROOT, 'src/client/notify-panel.js'));
  const { createPublicFormBuilderPanel } = require(path.join(PLUGIN_ROOT, 'src/client/public-form-builder.js'));
  const { createApprovalInboxPanel } = require(path.join(PLUGIN_ROOT, 'src/client/approval-inbox-panel.js'));
  const { createConnectedAppsPanel } = require(path.join(PLUGIN_ROOT, 'src/client/flow/connected-apps-panel.js'));

  const harness = createReactHarness();
  const client = createMockClient();
  const { BrokerAndEventsPanel } = createBuilderBrokerPanels(client, harness.React, {}, {});
  const NotifyPanel = createNotifyPanel(client, harness.React, {}, {});
  const PublicFormBuilderPanel = createPublicFormBuilderPanel(client, harness.React, {}, {});
  const ApprovalInboxPanel = createApprovalInboxPanel(client, harness.React, {}, {});
  const ConnectedAppsPanel = createConnectedAppsPanel(client, harness.React, {}, {});

  const cases = [
    [BrokerAndEventsPanel, 'dxos-studio-broker-panel'],
    [NotifyPanel, 'dxos-studio-notify-panel'],
    [PublicFormBuilderPanel, 'dxos-public-form-builder'],
    [ApprovalInboxPanel, 'dxos-approval-inbox'],
    [ConnectedAppsPanel, 'dxos-connected-apps-panel'],
  ];

  for (const [Comp, testId] of cases) {
    const tree = await harness.mountAndFlush(Comp, { selectedOrg: 'org-a', organizations: ['org-a'] });
    assert.equal(tree.props['data-testid'], testId);
    const dump = JSON.stringify(tree);
    assert.ok(dump.includes('#1677ff'), `${testId} should use #1677ff primary accent`);
    assert.ok(dump.includes('tabular-nums'), `${testId} should use tabular-nums`);
    assert.ok(dump.includes('1px solid #e2e8f0'), `${testId} should use 1px solid #e2e8f0 borders`);
  }
});
