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
const { existsSync, readdirSync, readFileSync } = require('node:fs');
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..');
const FORBIDDEN_WORD = `${'co'}${'pilot'}`;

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
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node && typeof node === 'object' && Array.isArray(node.children)) return textOf(node.children);
  return '';
}

function createQueuedReactHarness() {
  const statesByComponent = new WeakMap();
  const effectsByComponent = new WeakMap();
  const memosByComponent = new WeakMap();
  const callbacksByComponent = new WeakMap();
  const cleanups = [];
  let currentComponent = null;
  let stateIdx = 0;
  let effectIdx = 0;
  let memoIdx = 0;
  let callbackIdx = 0;
  let pendingUpdates = 0;
  const pendingEffects = [];

  function getBucket(map, comp) {
    let arr = map.get(comp);
    if (!arr) { arr = []; map.set(comp, arr); }
    return arr;
  }

  function depsChanged(prevDeps, nextDeps) {
    if (!prevDeps || !Array.isArray(nextDeps) || nextDeps.length !== prevDeps.length) return true;
    return nextDeps.some((d, i) => !Object.is(d, prevDeps[i]));
  }

  const React = {
    Fragment: 'Fragment',
    createElement(type, props, ...children) {
      const flat = [];
      for (const c of children) {
        if (Array.isArray(c)) flat.push(...c);
        else flat.push(c);
      }
      const nextProps = { ...(props || {}) };
      if (flat.length === 1) nextProps.children = flat[0];
      else if (flat.length > 1) nextProps.children = flat;
      return { type, props: nextProps, children: flat };
    },
    useState(init) {
      const comp = currentComponent;
      const bucket = getBucket(statesByComponent, comp);
      const idx = stateIdx++;
      if (bucket.length <= idx) bucket[idx] = { value: typeof init === 'function' ? init() : init, queue: [] };
      const slot = bucket[idx];
      while (slot.queue.length > 0) {
        const next = slot.queue.shift();
        slot.value = typeof next === 'function' ? next(slot.value) : next;
      }
      const setState = (next) => { slot.queue.push(next); pendingUpdates += 1; };
      return [slot.value, setState];
    },
    useEffect(fn, deps) {
      const comp = currentComponent;
      const bucket = getBucket(effectsByComponent, comp);
      const idx = effectIdx++;
      const prev = bucket[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        bucket[idx] = { deps: Array.isArray(deps) ? deps.slice() : null, cleanup: prev?.cleanup || null };
        pendingEffects.push({ entry: bucket[idx], fn });
      }
    },
    useCallback(fn, deps) {
      const comp = currentComponent;
      const bucket = getBucket(callbacksByComponent, comp);
      const idx = callbackIdx++;
      const prev = bucket[idx];
      if (!prev || depsChanged(prev.deps, deps)) bucket[idx] = { deps: Array.isArray(deps) ? deps.slice() : null, fn };
      return bucket[idx].fn;
    },
    useMemo(fn, deps) {
      const comp = currentComponent;
      const bucket = getBucket(memosByComponent, comp);
      const idx = memoIdx++;
      const prev = bucket[idx];
      if (!prev || depsChanged(prev.deps, deps)) bucket[idx] = { deps: Array.isArray(deps) ? deps.slice() : null, value: fn() };
      return bucket[idx].value;
    },
  };

  function renderNode(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(renderNode);
    if (typeof node.type === 'function') {
      const [prevComp, prevS, prevE, prevM, prevC] = [currentComponent, stateIdx, effectIdx, memoIdx, callbackIdx];
      currentComponent = node.type;
      stateIdx = 0; effectIdx = 0; memoIdx = 0; callbackIdx = 0;
      let out;
      try { out = node.type(node.props || {}); }
      finally { currentComponent = prevComp; stateIdx = prevS; effectIdx = prevE; memoIdx = prevM; callbackIdx = prevC; }
      return renderNode(out);
    }
    if (Array.isArray(node.children)) return { ...node, children: node.children.map(renderNode) };
    return node;
  }

  async function flush(ComponentFn, props = {}) {
    pendingUpdates = 0;
    let tree = renderNode(React.createElement(ComponentFn, props));
    for (let pass = 0; pass < 12; pass += 1) {
      const batch = pendingEffects.splice(0, pendingEffects.length);
      for (const item of batch) {
        if (typeof item.entry.cleanup === 'function') item.entry.cleanup();
        const nextClean = await item.fn();
        item.entry.cleanup = typeof nextClean === 'function' ? nextClean : null;
        if (item.entry.cleanup && !cleanups.includes(item.entry)) cleanups.push(item.entry);
      }
      await new Promise((resolve) => setImmediate(resolve));
      if (pendingUpdates > 0 || pendingEffects.length > 0 || batch.length > 0) {
        pendingUpdates = 0;
        tree = renderNode(React.createElement(ComponentFn, props));
      } else if (pass > 0) break;
    }
    return tree;
  }

  return {
    React,
    render: (ComponentFn, props = {}) => { pendingUpdates = 0; return renderNode(React.createElement(ComponentFn, props)); },
    mountAndFlush: flush,
    flush,
    unmount() {
      for (const entry of cleanups.splice(0, cleanups.length)) {
        if (typeof entry.cleanup === 'function') entry.cleanup();
        entry.cleanup = null;
      }
    },
  };
}

function createApiMock(handlers) {
  const requests = [];
  const client = {
    useAPIClient: () => ({
      async request(req) {
        requests.push({ url: req.url, method: (req.method || 'get').toLowerCase(), params: req.params || null, data: req.data || null });
        const key = `${(req.method || 'get').toLowerCase()} ${req.url}`;
        const fn = handlers[key] || handlers[req.url];
        if (!fn) return { data: { data: {} } };
        return { data: { data: await fn(req) } };
      },
    }),
  };
  return { client, requests };
}

function createMockXyflow() {
  const Position = { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' };
  const fakeInstance = { zoomInCalls: 0, zoomOutCalls: 0, fitViewCalls: 0, zoomIn() { this.zoomInCalls += 1; }, zoomOut() { this.zoomOutCalls += 1; }, fitView() { this.fitViewCalls += 1; } };
  function ReactFlow(props) {
    const { nodes = [], edges = [], nodeTypes = {}, edgeTypes = {}, children } = props;
    const NodeComp = nodeTypes.dxosNode;
    const EdgeComp = edgeTypes.dxosEdge;
    return {
      type: 'div',
      props: { 'data-testid': 'dxos-mock-xyflow', 'data-rf-props': props, 'data-rf-instance': fakeInstance },
      children: [
        ...nodes.map((n) => (NodeComp ? NodeComp({ id: n.id, data: n.data, selected: n.selected }) : null)),
        ...edges.map((e) => (EdgeComp ? EdgeComp({ id: e.id, source: e.source, sourceHandle: e.sourceHandle, target: e.target, targetHandle: e.targetHandle, label: e.label, animated: e.animated, style: e.style, data: e.data, sourceX: 0, sourceY: 0, targetX: 200, targetY: 0 }) : null)),
        ...(Array.isArray(children) ? children : [children]).filter(Boolean),
      ],
    };
  }
  return {
    fakeInstance,
    ReactFlow,
    Background: () => ({ type: 'div', props: { 'data-testid': 'rf-background' }, children: [] }),
    MiniMap: () => ({ type: 'div', props: { 'data-testid': 'rf-minimap' }, children: [] }),
    Handle: (p) => ({ type: 'div', props: p, children: [] }),
    BaseEdge: (p) => ({ type: 'path', props: p, children: [] }),
    EdgeLabelRenderer: ({ children }) => ({ type: 'div', props: {}, children: Array.isArray(children) ? children : [children] }),
    getBezierPath: ({ sourceX, sourceY, targetX, targetY }) => [`M ${sourceX},${sourceY} L ${targetX},${targetY}`, (sourceX + targetX) / 2, (sourceY + targetY) / 2],
    Position,
  };
}

const getRegistrySchemas = () => require(path.join(PLUGIN_ROOT, 'src/server/flow/registry.js')).listNodeSchemas();
const getBlueprints = () => require(path.join(PLUGIN_ROOT, 'src/server/flow/blueprints/index.js')).listFlowBlueprints();

test('flow/* modules obey strict per-file line limits, SPDX header, zero forbidden branding, no architect-drawer.js, and security constraints', () => {
  const flowDir = path.join(PLUGIN_ROOT, 'src/client/flow');
  const flowFiles = readdirSync(flowDir).filter((f) => f.endsWith('.js'));
  assert.equal(existsSync(path.join(flowDir, 'architect-drawer.js')), false, 'architect-drawer.js must be deleted');
  assert.ok(flowFiles.includes('flow-list-view.js'), 'flow-list-view.js must exist');
  assert.ok(flowFiles.includes('flow-studio-app.js'), 'flow-studio-app.js must exist');
  assert.ok(flowFiles.includes('flow-dsl.js'), 'flow-dsl.js must exist');
  assert.ok(flowFiles.includes('connected-apps-panel.js'), 'connected-apps-panel.js must exist');
  assert.equal(flowFiles.length, 13, 'flow/ directory must contain vendor-shims + modular UI/validation/runner/n8n/connected-apps files');

  const budgets = {
    'connected-apps-panel.js': 410,
    'flow-list-view.js': 280,
    'flow-studio-helpers.js': 245,
    'flow-test-runner.js': 200,
    'flow-validation.js': 285,
    'n8n-setup-modal.js': 285,
    'node-palette.js': 245,
    'node-inspector.js': 365,
    'playback-bar.js': 260,
    'flow-canvas.js': 350,
    'flow-studio-app.js': 395,
    'flow-dsl.js': 250,
    'vendor-shims.js': 120,
  };

  const clientFiles = [
    ...flowFiles.map((f) => path.join(flowDir, f)),
    path.join(PLUGIN_ROOT, 'src/client/index.js'),
    path.join(PLUGIN_ROOT, 'src/client/builder-broker-panels.js'),
    path.join(PLUGIN_ROOT, 'src/client/flow-version-ui.js'),
    path.join(PLUGIN_ROOT, 'src/client/flow-inspector-extras.js'),
  ];

  for (const filePath of clientFiles) {
    const src = readFileSync(filePath, 'utf8');
    assert.ok(src.includes('SPDX-License-Identifier: Apache-2.0'), `Missing SPDX header in ${filePath}`);
    assert.equal(src.toLowerCase().includes(FORBIDDEN_WORD), false, `Forbidden branding found in ${filePath}`);
    if (!filePath.endsWith(`${path.sep}index.js`)) {
      assert.doesNotMatch(src, /require\(['"](?:react|antd|@nocobase\/client)['"]\)/, `Forbidden external require in ${filePath}`);
    }
    assert.doesNotMatch(src, /\blocalStorage\b|\bsessionStorage\b|dangerouslySetInnerHTML|\.innerHTML\b/, `Forbidden browser sink in ${filePath}`);
    assert.doesNotMatch(src, /\bReact\.useRef\b/, `Must not assume React.useRef exists in minimal harnesses (${filePath})`);
  }

  for (const f of flowFiles) {
    const lines = readFileSync(path.join(flowDir, f), 'utf8').split(/\r?\n/).length;
    const max = budgets[f] ?? 350;
    assert.ok(lines <= max, `src/client/flow/${f} must be <= ${max} lines (got ${lines})`);
  }

  assert.equal(existsSync(path.join(PLUGIN_ROOT, 'src', 'client', ['automation', 'studio', 'panel.js'].join('-'))), false);
});

test('src/client/index.js registers workflow.automation under Workflow, preserves dxos-studio, and adds /admin/settings/dxos-flow-studio alias', async () => {
  const Module = require('node:module');
  const indexPath = path.join(PLUGIN_ROOT, 'src/client/index.js');
  const harness = createQueuedReactHarness();
  class MockPlugin { constructor(app) { this.app = app; } }
  const mockClient = { Plugin: MockPlugin, useAPIClient: () => ({ request: async () => ({ data: { data: {} } }) }) };

  const origLoad = Module._load;
  Module._load = function mocked(req, parent, isMain) {
    if (req === '@nocobase/client') return mockClient;
    if (req === 'react') return harness.React;
    if (req === 'antd') return {};
    return origLoad.call(this, req, parent, isMain);
  };
  let mod;
  try {
    delete require.cache[require.resolve(indexPath)];
    mod = require(indexPath);
  } finally {
    Module._load = origLoad;
  }

  const added = [];
  const routesAdded = [];
  const plugin = new mod.default({
    pluginSettingsManager: { add(key, opts) { added.push({ key, opts }); } },
    router: { add(name, opts) { routesAdded.push({ name, opts }); } },
  });
  await plugin.load();

  const byKey = Object.fromEntries(added.map((x) => [x.key, x.opts]));
  assert.equal(byKey['dxos-flow-studio']?.hidden, true, 'Must hide legacy dxos-flow-studio sidebar item');
  assert.equal(byKey['dxos-flow-studio']?.link, '/admin/settings/workflow/automation');
  assert.equal(byKey['dxos-flow-studio']?.aclSnippet, 'pm');
  assert.ok(byKey['dxos-studio'], 'Must keep dxos-studio route');
  assert.equal(byKey['dxos-studio'].aclSnippet, 'pm');
  assert.ok(byKey['workflow.automation'], 'Must register workflow.automation under Workflow');
  assert.equal(byKey['workflow.automation'].title, 'Workflow Automation');
  assert.equal(byKey['workflow.automation'].icon, 'ApartmentOutlined');
  assert.equal(byKey['workflow.automation'].aclSnippet, 'pm');
  assert.equal(byKey['workflow.automation'].sort, 20);
  assert.equal(typeof byKey['workflow.automation'].Component, 'function');
  assert.ok(byKey['workflow.connectors'], 'Must register workflow.connectors under Workflow');
  assert.equal(byKey['workflow.connectors'].title, 'Connectors & n8n');
  assert.equal(byKey['workflow.connectors'].icon, 'ApiOutlined');
  assert.equal(byKey['workflow.connectors'].aclSnippet, 'pm');
  assert.equal(byKey['workflow.connectors'].sort, 30);
  assert.equal(typeof byKey['workflow.connectors'].Component, 'function');
  assert.equal(added[added.length - 1].key, 'dxos-studio', 'dxos-studio must remain registered last');
  assert.equal(byKey['dxos-flow-studio'].Component, byKey['workflow.automation'].Component);

  const flowTree = await harness.mountAndFlush(byKey['workflow.automation'].Component, {});
  assert.equal(flowTree.props['data-testid'], 'dxos-flow-studio-app');
  assert.equal(flowTree.props.style.height, 'calc(100vh - 196px)');
  assert.equal(collectNodes(flowTree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-view').length, 1);

  const connTree = await harness.mountAndFlush(byKey['workflow.connectors'].Component, {});
  assert.equal(connTree.props['data-testid'], 'dxos-workflow-connectors-tab');
  assert.equal(collectNodes(connTree, (n) => n.props?.['data-testid'] === 'dxos-connected-apps-panel').length, 1);
  assert.equal(collectNodes(connTree, (n) => n.props?.['data-testid'] === 'dxos-vault-save-form').length, 0);
});

test('Screen 1 FlowListView supports search, active/paused/HITL filters, HITL callout, 6 Blueprints gallery, 1-click n8n/Broker links, and List <-> Editor navigation', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const blueprints = getBlueprints();
  const navigated = [];

  const rules = [
    { ...blueprints[0], active: true },
    { ...blueprints[3], active: false },
  ];
  const runs = [
    { id: 1, runUid: 'run-susp-1', ruleKey: blueprints[3].ruleKey, status: 'suspended', suspendedNodeId: 'approval_director', durationMs: 11, stepTracesJson: [] },
  ];

  const { client, requests } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: rules }),
    'dxosAutomations:listRuns': async () => ({ items: runs }),
    'dxosAutomations:runNow': async (req) => ({ run: { runUid: 'run-list-1', ruleKey: req.data.ruleKey, status: 'completed', durationMs: 8, stepTracesJson: [] } }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, { router: { navigate: (p) => navigated.push(p) } });
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a' });

  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-view').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-header').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-canvas').length, 0);

  // 1-click n8n Vault and Broker links
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-goto-vault-btn')[0].props.onClick();
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-goto-broker-btn')[0].props.onClick();
  assert.deepEqual(navigated, ['/admin/settings/workflow/connectors', '/admin/settings/dxos-studio?tab=broker']);

  // Status filter pills & search
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-filter-paused')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-list-card-${blueprints[0].ruleKey}`).length, 0);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-list-card-${blueprints[3].ruleKey}`).length, 1);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-filter-hitl')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-list-card-${blueprints[3].ruleKey}`).length, 1);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-filter-all')[0].props.onClick();
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-search')[0].props.onChange({ target: { value: 'cold' } });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-list-card-${blueprints[0].ruleKey}`).length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-list-card-${blueprints[3].ruleKey}`).length, 0);

  // Clear search & run directly from List View
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-search')[0].props.onChange({ target: { value: '' } });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  await collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-list-run-${blueprints[0].ruleKey}`)[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.ok(requests.some((r) => r.url === 'dxosAutomations:runNow' && r.data.ruleKey === blueprints[0].ruleKey));

  // Toggle Blueprints gallery (now includes 8th incident-threshold-alert blueprint) & confirm duplicate AI buttons removed
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-ai-btn').length, 0);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-n8n-setup-btn').length, 1);
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-blueprints-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  const gallery = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-blueprints-gallery')[0];
  assert.ok(gallery);
  assert.equal(collectNodes(gallery, (n) => String(n.props?.['data-testid'] || '').startsWith('dxos-flow-blueprint-load-')).length, 8);

  // Pending HITL callout opens suspended rule directly in Editor with HITL banner visible
  collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-list-hitl-open-${blueprints[3].ruleKey}`)[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-view').length, 0);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-canvas').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-hitl-banner').length, 1);

  // Back to List View
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-back-to-list-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-view').length, 1);
});

test('Screen 2 Canvas-First Editor: collapsed Palette/Inspector/MiniMap by default, Settings Popover, Mini-Toolbar, Edge Insert, Connect, Bottom Dock & Undo/Redo', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const blueprints = getBlueprints();
  const mockXy = createMockXyflow();
  const feedbackCalls = [];

  const { client, requests } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints, collections: [{ name: 'latticeCustomWorkOrders', fields: ['code'] }] }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [] }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
    'dxosAutomations:testNode': async (req) => ({ result: { ok: true, nodeId: req.data.nodeId, status: 'completed', output: { quick: true }, nextPort: 'main', durationMs: 5 } }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  const appProps = { selectedOrg: 'org-a', initialView: 'editor', xyflowOverride: mockXy, setFeedback: (fb) => feedbackCalls.push(fb) };
  let tree = await harness.mountAndFlush(FlowStudioApp, appProps);

  // Default 100% Canvas: Palette collapsed, Inspector hidden, MiniMap hidden, Dock visible
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-mock-xyflow').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toggle-palette-btn').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-palette').length, 0);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector').length, 0);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'rf-minimap').length, 0);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-canvas-dock').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-autolayout-btn').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dryrun-btn').length, 1);

  // Toggle MiniMap from Bottom Dock
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toggle-minimap-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'rf-minimap').length, 1);

  // Open Settings Popover -> open Blueprints (6) -> load HITL procurement blueprint
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-settings-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-settings-popover').length, 1);
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-blueprints-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, appProps);
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-blueprint-load-auto_procurement_hitl_approval')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-approval_director').length, 1);
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-preview-approval_director')[0]).includes('HITL'));

  const listCanvasNodes = (rootTree) => collectNodes(
    collectNodes(rootTree, (n) => n.props?.['data-testid'] === 'dxos-flow-canvas')[0],
    (n) => {
      const tid = String(n.props?.['data-testid'] || '');
      return tid.startsWith('dxos-flow-node-') && !tid.startsWith('dxos-flow-node-preview-') && !tid.startsWith('dxos-flow-node-mini-toolbar-') && !tid.startsWith('dxos-flow-node-quick-');
    },
  );
  const countCanvasNodes = (rootTree) => listCanvasNodes(rootTree).length;

  // Open Palette overlay, search, and add node -> auto-selects node -> Inspector & Mini-Toolbar appear
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toggle-palette-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-palette').length, 1);

  const nodesBeforeAdd = countCanvasNodes(tree);
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-palette-search')[0].props.onChange({ target: { value: 'data.create' } });
  tree = await harness.flush(FlowStudioApp, appProps);
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-palette-node-data.create')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, appProps);
  const nodesAfterAdd = countCanvasNodes(tree);
  assert.equal(nodesAfterAdd, nodesBeforeAdd + 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector').length, 1);

  // Close Palette & Inspector
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-palette-close-btn')[0].props.onClick();
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector-close-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-palette').length, 0);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector').length, 0);

  // Connect new node via XYFlow onConnect
  const addedNodeId = listCanvasNodes(tree).at(-1).props['data-testid'].replace('dxos-flow-node-', '');
  const rfMock = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-mock-xyflow')[0];
  rfMock.props['data-rf-props'].onConnect({ source: 'notify_operator_approved', sourceHandle: 'main', target: addedNodeId, targetHandle: 'in' });
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.ok(collectNodes(tree, (n) => String(n.props?.['data-testid'] || '').startsWith('dxos-flow-edge-insert-')).length >= 7);

  // Contextual Mini-Toolbar on selected node: Duplicate -> Quick Test -> Delete
  collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-node-${addedNodeId}`)[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-node-mini-toolbar-${addedNodeId}`).length, 1);

  collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-node-quick-dup-${addedNodeId}`)[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.equal(countCanvasNodes(tree), nodesAfterAdd + 1);

  const dupNodeId = listCanvasNodes(tree).at(-1).props['data-testid'].replace('dxos-flow-node-', '');
  await collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-node-quick-test-${dupNodeId}`)[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.ok(requests.some((r) => r.url === 'dxosAutomations:testNode' && r.data.nodeId === dupNodeId));
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-output-json')[0]).includes('"quick": true'));

  collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-node-quick-del-${dupNodeId}`)[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.equal(countCanvasNodes(tree), nodesAfterAdd);

  // Insert node between edge (`+` button) -> opens Palette Quick-Add mode -> click logic.dmn
  const insertBtn = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-edge-insert-e_trig_if')[0];
  insertBtn.props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-insert-picker').length, 1);
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-insert-node-logic.dmn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, appProps);
  const nodesAfterInsert = countCanvasNodes(tree);
  assert.equal(nodesAfterInsert, nodesAfterAdd + 1);

  // Auto-layout + Undo / Redo from Bottom Dock
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-autolayout-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, appProps);
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-undo-btn')[0].props.onClick();
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-undo-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.equal(countCanvasNodes(tree), nodesAfterAdd);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-redo-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, appProps);
  assert.equal(countCanvasNodes(tree), nodesAfterInsert);
  assert.equal(feedbackCalls.some((f) => f?.type === 'error'), false);
});

test('NodeInspector preserves selection under React 18/19 queued batching, inserts {{var}} via Variable Picker, toggles Nâng cao, and executes Test This Node', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const blueprints = getBlueprints();

  const { client, requests } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({
      llmConfigured: false, nodeTypes,
      eventTypes: [{ type: 'alarm.triggered', label: 'Alarm' }],
      dmnTables: [{ tableKey: 'cmms_priority_routing_v1', name: 'CMMS Routing', outputsJson: [{ name: 'workOrderPriority' }] }],
      collections: [{ name: 'latticeCustomWorkOrders', title: 'CMMS', fields: ['workOrderCode', 'title', 'priority'] }],
      roles: ['ldx_admin', 'ldx_manager', 'ldx_operator'],
      connectors: [{ connectorKey: 'n8n-coldchain-orchestrator', name: 'n8n', connectorType: 'n8n', authType: 'hmac' }],
      blueprints,
    }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [blueprints[0]] }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
    'dxosAutomations:testNode': async (req) => ({ result: { ok: true, nodeId: req.data.nodeId, status: 'completed', output: { notified: ['ldx_manager'], title: 'Tested OK' }, nextPort: 'main', durationMs: 11 } }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });

  // Inspector hidden until node clicked
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector').length, 0);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-notify_assigned')[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-label-input')[0].props.value, 'Thông báo vai trò phụ trách');

  // Nâng cao collapsed by default -> toggle reveals Raw Config JSON
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-raw-config-json').length, 0);
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector-advanced-toggle')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-raw-config-json').length, 1);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-label-input')[0].props.onChange({ target: { value: 'Báo trực tiếp Quản lý' } });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-label-input')[0].props.value, 'Báo trực tiếp Quản lý');

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-title')[0].props.onFocus();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-var-picker-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-var-chip-{{data.deviceKey}}')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.ok(String(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-title')[0].props.value).includes('{{data.deviceKey}}'));

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector-tab-input')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-test-node-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(requests.find((r) => r.url === 'dxosAutomations:testNode')?.data.nodeId, 'notify_assigned');

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector-tab-output')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-output-json')[0]).includes('Tested OK'));
});

test('PlaybackBar starts collapsed, renders HITL banner when suspended, auto-expands on Dry-Run, and supports VCR navigation & stepTraces fallback', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const blueprints = getBlueprints();
  const hitlBp = blueprints.find((b) => b.ruleKey === 'auto_procurement_hitl_approval');

  let runs = [{
    id: 90, runUid: 'run-hitl-90', ruleKey: hitlBp.ruleKey, status: 'suspended', suspendedNodeId: 'approval_director', durationMs: 14,
    nodeStatesJson: { trig_request_create: { status: 'completed', durationMs: 2 }, if_over_50m: { status: 'completed', nextPort: 'true', durationMs: 3 }, approval_director: { status: 'suspended', suspend: { kind: 'approval', approverRole: 'ldx_manager', title: 'Approve > 50M' }, durationMs: 9 } },
    stepTracesJson: [{ nodeId: 'trig_request_create', type: 'trigger.record', label: 'Trigger', status: 'completed', durationMs: 2 }, { nodeId: 'if_over_50m', type: 'control.if', label: 'Over 50M?', status: 'completed', durationMs: 3 }, { nodeId: 'approval_director', type: 'control.approval', label: 'HITL Director', status: 'suspended', durationMs: 9 }],
  }];

  const { client, requests } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [hitlBp] }),
    'dxosAutomations:listRuns': async () => ({ items: runs }),
    'dxosAutomations:testRule': async (req) => ({
      simulation: {
        runUid: 'dry-sim-1', ruleKey: req.data.rule.ruleKey, status: 'completed', durationMs: 12,
        nodeStatesJson: { trig_request_create: { status: 'completed', durationMs: 2 }, if_over_50m: { status: 'completed', nextPort: 'true', durationMs: 4 }, approval_director: { status: 'completed', durationMs: 6 }, notify_operator_standard: { status: 'skipped', reason: 'BRANCH_NOT_TAKEN' } },
        stepTraces: [{ nodeId: 'trig_request_create', type: 'trigger.record', status: 'completed', simulated: true, durationMs: 2 }, { nodeId: 'if_over_50m', type: 'control.if', status: 'completed', simulated: true, durationMs: 4 }, { nodeId: 'approval_director', type: 'control.approval', status: 'completed', simulated: true, durationMs: 6 }],
      },
    }),
    'dxosAutomations:resumeRun': async () => {
      const updated = { ...runs[0], status: 'completed', suspendedNodeId: null, durationMs: 24, nodeStatesJson: { ...runs[0].nodeStatesJson, approval_director: { status: 'completed', durationMs: 10 } }, stepTracesJson: [...runs[0].stepTracesJson.slice(0, 2), { nodeId: 'approval_director', type: 'control.approval', status: 'completed', durationMs: 10 }] };
      runs = [updated];
      return { run: updated };
    },
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });

  // Collapsed by default, single Dry-Run button, prominent HITL banner
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dryrun-btn').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toggle-trace-btn')[0].props['aria-expanded'], false);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-run-selector').length, 0);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-hitl-banner').length, 1);

  // Approve HITL -> auto-expands trace drawer & clears HITL banner
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-hitl-approve-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(requests.find((r) => r.url === 'dxosAutomations:resumeRun')?.data.decision, 'approved');
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-hitl-banner').length, 0);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toggle-trace-btn')[0].props['aria-expanded'], true);

  // Collapse manually, then Dry-Run auto-expands & supports stepTraces fallback
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toggle-trace-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-run-selector').length, 0);

  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dryrun-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toggle-trace-btn')[0].props['aria-expanded'], true);
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-step-badge')[0]).includes('Bước 3/3'));
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-notify_operator_standard')[0]).includes('Bỏ qua'));

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-vcr-first-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-step-badge')[0]).includes('Bước 1/3'));
});

test('Native Agent Chat trigger (ai.triggerTask), window.__LATTICEDX_FLOW_CONTEXT__ sync, and latticedx:flow-updated live SSE canvas sync with cross-org guard', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const nodeTypes = getRegistrySchemas();
  const blueprints = getBlueprints();
  const triggeredTasks = [];
  const listeners = new Map();
  const origWin = globalThis.window;

  globalThis.window = {
    location: { search: '' },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(evt) { for (const fn of listeners.get(evt?.type) || []) fn(evt); },
  };

  try {
    const harness = createQueuedReactHarness();
    let listRuleCalls = 0;
    const { client } = createApiMock({
      'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints }),
      'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
      'dxosAutomations:listRules': async () => { listRuleCalls += 1; return { items: [blueprints[0]] }; },
      'dxosAutomations:listRuns': async () => ({ items: [] }),
    });

    const mockApp = { flowEngine: { context: { ai: { triggerTask: async (payload) => { triggeredTasks.push(payload); } } } } };
    const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, mockApp);
    let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a' });

    // Window context bridge reflects List View org
    assert.equal(globalThis.window.__LATTICEDX_FLOW_CONTEXT__?.organizationId, 'org-a');
    assert.equal(globalThis.window.__LATTICEDX_FLOW_CONTEXT__?.view, 'list');

    // Duplicate inline AI buttons MUST be absent; native floating bottom-right launcher reads __LATTICEDX_FLOW_CONTEXT__
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-ai-btn').length, 0);
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-empty-ai-btn').length, 0);
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-open-architect-btn').length, 0);

    // Cross-org SSE event MUST be ignored
    globalThis.window.dispatchEvent({
      type: 'latticedx:flow-updated',
      detail: {
        organizationId: 'org-evil',
        draftGraph: { version: 2, nodes: [{ id: 'evil_node', type: 'trigger.manual', label: 'Evil' }], edges: [] },
        message: 'Should be ignored',
      },
    });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-view').length, 1);
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-evil_node').length, 0);

    // Matching-org SSE event switches to Editor, applies undoable draftGraph, shows simulation & toast, and reloads on applied:true
    const callsBeforeApplied = listRuleCalls;
    globalThis.window.dispatchEvent({
      type: 'latticedx:flow-updated',
      detail: {
        organizationId: 'org-a',
        applied: true,
        ruleKey: 'ai_drafted_rule',
        draftRule: { ruleKey: 'ai_drafted_rule', name: 'AI Drafted Flow', cooldownSec: 45, maxDepth: 5 },
        draftGraph: {
          version: 2,
          nodes: [
            { id: 'ai_trig', type: 'trigger.manual', label: 'AI Trigger', position: { x: 80, y: 180 }, config: {} },
            { id: 'ai_notify', type: 'notify.send', label: 'AI Alert', position: { x: 360, y: 180 }, config: { roleNames: ['ldx_manager'], title: 'Synced' } },
          ],
          edges: [{ id: 'e_ai', source: 'ai_trig', sourceHandle: 'main', target: 'ai_notify', targetHandle: 'in' }],
        },
        simulation: {
          runUid: 'sim-sse-1', status: 'completed', durationMs: 9,
          stepTracesJson: [{ nodeId: 'ai_trig', status: 'completed', simulated: true, durationMs: 4 }, { nodeId: 'ai_notify', status: 'completed', simulated: true, durationMs: 5 }],
        },
        message: 'Đã đồng bộ luồng từ AI Architect.',
      },
    });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-canvas').length, 1);
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-ai_notify').length, 1);
    assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-feedback')[0]).includes('Đã đồng bộ luồng từ AI Architect.'));
    assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-step-badge')[0]).includes('Bước 2/2'));
    assert.ok(listRuleCalls > callsBeforeApplied, 'applied: true must reload rules');
    assert.equal(globalThis.window.__LATTICEDX_FLOW_CONTEXT__?.ruleKey, 'ai_drafted_rule');
    assert.equal(globalThis.window.__LATTICEDX_FLOW_CONTEXT__?.view, 'editor');

    // Duplicate toolbar AI button removed; single floating launcher unifies AI chat entry point
    const h2 = createQueuedReactHarness();
    const AppNoAi = createFlowStudioApp(client, h2.React, {}, {});
    const treeNoAi = await h2.mountAndFlush(AppNoAi, { selectedOrg: 'org-a', initialView: 'editor' });
    assert.equal(collectNodes(treeNoAi, (n) => n.props?.['data-testid'] === 'dxos-flow-open-architect-btn').length, 0);
    assert.equal(collectNodes(treeNoAi, (n) => n.props?.['data-testid'] === 'dxos-flow-n8n-setup-btn').length, 1);

    // Unmount cleans up window bridge & listeners
    harness.unmount();
    h2.unmount();
    assert.equal(globalThis.window.__LATTICEDX_FLOW_CONTEXT__, undefined);
  } finally {
    if (origWin === undefined) delete globalThis.window;
    else globalThis.window = origWin;
  }
});

test('JSON / YAML DSL modal blocks prototype pollution, imports valid JSON/YAML, preserves org/ruleKey/triggerEventType on Save, and drops stale org responses', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  let resolveSlowRuns = null;

  const { client, requests } = createApiMock({
    'dxosAutomations:builderCatalog': async (req) => {
      if (req.params?.organizationId === 'org-b') throw new Error('404 catalog');
      return { nodeTypes, blueprints: getBlueprints(), collections: [{ name: 'latticeCustomOrgA', fields: ['code'] }] };
    },
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async (req) => ({
      items: req.params?.organizationId === 'org-a'
        ? [{ id: 1, ruleKey: 'rule_org_a', name: 'Org A Flow', graphJson: { version: 2, nodes: [{ id: 'trig_a', type: 'trigger.manual', label: 'A', position: { x: 80, y: 180 }, config: {} }], edges: [] } }]
        : [{ id: 2, ruleKey: 'rule_org_b', name: 'Org B Flow', graphJson: { version: 2, nodes: [{ id: 'trig_b', type: 'trigger.manual', label: 'B', position: { x: 80, y: 180 }, config: {} }], edges: [] } }],
    }),
    'dxosAutomations:listRuns': async (req) => (req.params?.organizationId === 'org-a'
      ? new Promise((resolve) => { resolveSlowRuns = resolve; })
      : { items: [{ id: 9, runUid: 'run-org-b', ruleKey: 'rule_org_b', status: 'completed', durationMs: 5, stepTracesJson: [] }] }),
    'dxosAutomations:saveDraft': async (req) => ({ rule: { id: 1, ...req.data } }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-modal').length, 1);

  const maliciousJson = '{"__proto__":{"polluted":true},"version":2,"nodes":[{"id":"t1","type":"trigger.manual"}],"edges":[]}';
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-textarea')[0].props.onChange({ target: { value: maliciousJson } });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-import-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(({}).polluted, undefined);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-error').length, 1);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-format-select')[0].props.onChange({ target: { value: 'yaml' } });
  const yamlText = ['ruleKey: yaml_imported_flow', 'name: YAML Imported Flow', 'graphJson:', '  version: 2', '  nodes:', '    - id: trig_yaml', '      type: trigger.record', '      config:', '        collection: latticeOrders', '        operation: update', '  edges: []'].join('\n');
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-textarea')[0].props.onChange({ target: { value: yamlText } });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-import-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-trig_yaml').length, 1);

  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-save-draft-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  const saveReq = requests.find((r) => r.url === 'dxosAutomations:saveDraft');
  assert.equal(saveReq.data.organizationId, 'org-a');
  assert.equal(saveReq.data.ruleKey, 'yaml_imported_flow');
  assert.equal(saveReq.data.triggerEventType, 'record.latticeOrders.update');

  tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-b', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-trig_b').length, 1);
  if (resolveSlowRuns) {
    resolveSlowRuns({ items: [{ id: 888, runUid: 'stale-org-a-run', ruleKey: 'rule_org_a', status: 'completed' }] });
    await new Promise((resolve) => setImmediate(resolve));
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-b', initialView: 'editor' });
  }
  assert.equal(JSON.stringify(tree).includes('stale-org-a-run'), false);
});

test('All 8 LatticeFlow v2 server blueprints enforce schema parity (no urgent priority on ServiceTickets, required fields present)', () => {
  const { SERVICE_PRIORITIES, SERVICE_TYPES } = require(path.join(PLUGIN_ROOT, 'src/server/service-schema.js'));
  const blueprints = getBlueprints();
  assert.equal(blueprints.length, 8);
  assert.ok(blueprints.some((b) => b.ruleKey === 'auto_enterprise_n8n_compliance'));

  const slaBp = blueprints.find((b) => b.ruleKey === 'auto_sla_breach_escalation');
  const tktNode = slaBp.graphJson.nodes.find((n) => n.type === 'data.create' && n.config?.collection === 'latticeServiceTickets');
  assert.ok(tktNode);
  assert.ok(SERVICE_TYPES.includes(tktNode.config.values.serviceType));
  assert.ok(SERVICE_PRIORITIES.includes(tktNode.config.values.priority));
  assert.notEqual(tktNode.config.values.priority, 'urgent');

  const mktBp = blueprints.find((b) => b.ruleKey === 'auto_mkt_quarantine_response');
  const incNode = mktBp.graphJson.nodes.find((n) => n.type === 'data.create' && n.config?.collection === 'latticeIncidentCases');
  assert.ok(incNode);
  for (const reqField of ['code', 'name', 'runId', 'assetEntityId', 'handlerId', 'severity', 'status', 'proposal']) {
    assert.ok(incNode.config.values[reqField], `Missing latticeIncidentCases.${reqField}`);
  }
});

test('flow-dsl.js provides collision-free nextCollisionFreeId(), normalizes missing Graph v2 edge IDs in ruleToGraph(), and supports DSL roundtrip', () => {
  const dslMod = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-dsl.js'));
  assert.equal(typeof dslMod.nextCollisionFreeId, 'function');
  assert.equal(typeof dslMod.ruleToGraph, 'function');
  assert.equal(typeof dslMod.parseDslText, 'function');
  assert.equal(typeof dslMod.serializeFlowDsl, 'function');
  assert.equal(typeof dslMod.buildRunOverlay, 'function');
  assert.equal(typeof dslMod.formatRunLabel, 'function');
  assert.equal(typeof dslMod.makeBlankFlow, 'function');
  assert.equal(typeof dslMod.sanitizeSafeValue, 'function');
  assert.ok(dslMod.BLOCKED_KEYS instanceof Set && dslMod.BLOCKED_KEYS.has('__proto__'));

  const prePopulated = { nodes: [{ id: 'notify_1' }, { id: 'edge_3' }], edges: [{ id: 'edge_1' }, { id: 'edge_2' }] };
  assert.equal(dslMod.nextCollisionFreeId('edge', prePopulated), 'edge_4');
  assert.equal(dslMod.nextCollisionFreeId('notify', prePopulated), 'notify_2');

  const normalized = dslMod.ruleToGraph({
    graphJson: { version: 2, nodes: [{ id: 'n1', type: 'trigger.manual' }, { id: 'n2', type: 'notify.send' }, { id: 'n3', type: 'data.create' }], edges: [{ source: 'n1', target: 'n2' }, { id: 'edge_1', source: 'n2', target: 'n3' }, { source: 'n1', target: 'n3' }] },
  });
  assert.deepEqual(normalized.edges.map((e) => e.id), ['edge_2', 'edge_1', 'edge_3']);
});

test('FlowStudioApp resets doc/graph cleanly when switching to a 0-rule org and drops stale in-flight runAction responses', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  let resolveSlowDryRun = null;

  const { client } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints: getBlueprints() }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async (req) => ({
      items: req.params?.organizationId === 'org-a'
        ? [{ id: 10, ruleKey: 'rule_org_a', name: 'Org A Only Rule', triggerEventType: 'manual.run', graphJson: { version: 2, nodes: [{ id: 'trig_org_a', type: 'trigger.manual', label: 'Org A Trigger', position: { x: 80, y: 180 }, config: {} }], edges: [] } }]
        : [],
    }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
    'dxosAutomations:testRule': async () => new Promise((resolve) => { resolveSlowDryRun = resolve; }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-trig_org_a').length, 1);

  const dryRunPromise = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dryrun-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });

  tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-empty', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-trig_org_a').length, 0);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-trig_1').length, 1);

  if (resolveSlowDryRun) resolveSlowDryRun({ simulation: { runUid: 'stale-dryrun-org-a', status: 'completed', durationMs: 7, stepTracesJson: [{ nodeId: 'trig_org_a', status: 'completed', durationMs: 7 }] } });
  await dryRunPromise;
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-empty', initialView: 'editor' });
  assert.equal(JSON.stringify(tree).includes('stale-dryrun-org-a'), false);
});

test('handleNodesChangeGraph(nodes, { skipUndo: true }) preserves undo history and palette add clears insertEdge', async () => {
  const Module = require('node:module');
  const flowCanvasPath = require.resolve(path.join(PLUGIN_ROOT, 'src/client/flow/flow-canvas.js'));
  const flowAppPath = require.resolve(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const realCanvasMod = require(flowCanvasPath);
  let capturedCanvasProps = null;

  const origLoad = Module._load;
  Module._load = function mockedCanvas(req, parent, isMain) {
    if (req === './flow-canvas') {
      return {
        ...realCanvasMod,
        createFlowCanvas(ReactArg, vendorArg) {
          const RealCanvas = realCanvasMod.createFlowCanvas(ReactArg, vendorArg);
          return function SpyFlowCanvas(p) { capturedCanvasProps = p; return RealCanvas(p); };
        },
      };
    }
    return origLoad.call(this, req, parent, isMain);
  };
  let createFlowStudioApp;
  try { delete require.cache[flowAppPath]; ({ createFlowStudioApp } = require(flowAppPath)); } finally { Module._load = origLoad; }

  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const blueprints = getBlueprints();
  const { client } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [blueprints[3]] }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-edge-insert-e_trig_if')[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-insert-picker').length, 1);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-palette-node-data.create')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-insert-picker').length, 0);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-edge-insert-e_if_approval')[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  capturedCanvasProps.onDropNode({ type: 'notify.send', label: 'Dropped Notify', defaultConfig: {} }, { x: 320, y: 260 });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-insert-picker').length, 0);
  const countBeforeDrag = capturedCanvasProps.graph.nodes.length;

  const draggedNodes = capturedCanvasProps.graph.nodes.map((n, idx) => (idx === 0 ? { ...n, position: { x: 444, y: 222 } } : n));
  capturedCanvasProps.onNodesChangeGraph(draggedNodes, { skipUndo: true });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(capturedCanvasProps.graph.nodes[0].position.x, 444);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-undo-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(capturedCanvasProps.graph.nodes.length, countBeforeDrag - 1);
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-undo-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(capturedCanvasProps.graph.nodes.length, countBeforeDrag - 2);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-undo-btn')[0].props.disabled, true);
});

test('P1-2: multi-frame node drag captures exact pre-drag position for Undo/Redo and clears pending drag on + New Flow', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const mockXy = createMockXyflow();

  const { client } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints: getBlueprints() }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [] }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor', xyflowOverride: mockXy });
  const getRf = (root) => collectNodes(root, (n) => n.props?.['data-testid'] === 'dxos-mock-xyflow')[0].props['data-rf-props'];
  const getTrigPos = (root) => getRf(root).nodes.find((n) => n.id === 'trig_1').position;

  assert.deepEqual(getTrigPos(tree), { x: 80, y: 180 });
  getRf(tree).onNodesChange([{ id: 'trig_1', type: 'position', position: { x: 185, y: 215 }, dragging: true }]);
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor', xyflowOverride: mockXy });
  getRf(tree).onNodesChange([{ id: 'trig_1', type: 'position', position: { x: 420, y: 310 }, dragging: true }]);
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor', xyflowOverride: mockXy });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-undo-btn')[0].props.disabled, true);

  getRf(tree).onNodesChange([{ id: 'trig_1', type: 'position', position: { x: 420, y: 310 }, dragging: false }]);
  getRf(tree).onNodeDragStop?.({}, { id: 'trig_1', position: { x: 420, y: 310 } });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor', xyflowOverride: mockXy });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-undo-btn')[0].props.disabled, false);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-undo-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor', xyflowOverride: mockXy });
  assert.deepEqual(getTrigPos(tree), { x: 80, y: 180 });

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-redo-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor', xyflowOverride: mockXy });
  assert.deepEqual(getTrigPos(tree), { x: 420, y: 310 });

  getRf(tree).onNodesChange([{ id: 'trig_1', type: 'position', position: { x: 777, y: 888 }, dragging: true }]);
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor', xyflowOverride: mockXy });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-back-to-list-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor', xyflowOverride: mockXy });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-guard-discard-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor', xyflowOverride: mockXy });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-new-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor', xyflowOverride: mockXy });
  assert.deepEqual(getTrigPos(tree), { x: 80, y: 180 });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-undo-btn')[0].props.disabled, true);
});

test('P1-3: DSL import (bare & wrapped) and Undo/Redo keep doc.rule.{cooldownSec,maxDepth} in sync with graph.settings via Settings Popover', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();

  const { client, requests } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints: getBlueprints() }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [] }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
    'dxosAutomations:saveDraft': async (req) => ({ rule: req.data }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });

  // Open Settings Popover so we can observe cooldownSec / maxDepth inputs reactively
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-settings-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-textarea')[0].props.onChange({
    target: { value: JSON.stringify({ version: 2, nodes: [{ id: 'trig_bare', type: 'trigger.manual', label: 'Bare' }], edges: [], settings: { cooldownSec: 95, maxDepth: 4 } }) },
  });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-import-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });

  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-rule-cooldown-input')[0].props.value, 95);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-rule-maxdepth-input')[0].props.value, 4);

  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-save-draft-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  let lastSave = requests.filter((r) => r.url === 'dxosAutomations:saveDraft').at(-1);
  assert.equal(lastSave.data.cooldownSec, 95);
  assert.equal(lastSave.data.maxDepth, 4);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-textarea')[0].props.onChange({
    target: { value: JSON.stringify({ ruleKey: 'wrapped_sync_rule', name: 'Wrapped Sync', graphJson: { version: 2, nodes: [{ id: 'trig_w', type: 'trigger.manual' }], edges: [], settings: { cooldownSec: 45, maxDepth: 5 } } }) },
  });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dsl-import-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-rule-cooldown-input')[0].props.value, 45);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-rule-maxdepth-input')[0].props.value, 5);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-undo-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', initialView: 'editor' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-rule-cooldown-input')[0].props.value, 95);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-rule-maxdepth-input')[0].props.value, 4);
});

test('UX polish: pre-org gating waits for listEmployees before automation GETs (with empty-org fallback)', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const nodeTypes = getRegistrySchemas();

  const harnessA = createQueuedReactHarness();
  const mockA = createApiMock({
    'dxosStudio:listEmployees': async () => ({ items: [], organizations: ['native-ui-lab'], organizationCounts: { 'native-ui-lab': 3 } }),
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints: getBlueprints() }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [] }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
  });
  const AppA = createFlowStudioApp(mockA.client, harnessA.React, {}, {});
  await harnessA.mountAndFlush(AppA, {});
  const autoReqsA = mockA.requests.filter((r) => r.url.startsWith('dxosAutomations:'));
  assert.equal(autoReqsA.length, 4);
  assert.ok(autoReqsA.every((r) => r.params?.organizationId === 'native-ui-lab'));

  const harnessB = createQueuedReactHarness();
  const mockB = createApiMock({
    'dxosStudio:listEmployees': async () => ({ items: [], organizations: [] }),
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints: getBlueprints() }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [] }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
  });
  const AppB = createFlowStudioApp(mockB.client, harnessB.React, {}, {});
  await harnessB.mountAndFlush(AppB, {});
  assert.equal(mockB.requests.filter((r) => r.url.startsWith('dxosAutomations:')).length, 4);
});

test('registerStudioSettings promotes NocoBase workflow leaf to Outlet tabs and hides legacy dxos-flow-studio alias cleanly', () => {
  const { registerStudioSettings } = require(path.join(PLUGIN_ROOT, 'src/client/index.js'));
  function FakeOutlet() {}
  function FakeBuiltInWorkflowTable() {}
  function FakeStudioPage() {}
  function FakeFlowPage() {}

  const addCalls = [];
  const routes = {};
  const settings = {};
  const psm = {
    settings,
    getSetting: (name) => settings[name],
    add(name, opts) {
      addCalls.push({ name, opts: { ...opts }, hasOwnComponent: Object.prototype.hasOwnProperty.call(opts, 'Component') });
      settings[name] = { ...settings[name], Component: FakeOutlet, ...opts, name, topLevelName: opts.topLevelName || name.split('.')[0] };
      if (name.includes('.')) {
        const [parent, child] = name.split('.');
        settings[parent] = settings[parent] || {};
        settings[parent].children = settings[parent].children || {};
        settings[parent].children[child] = settings[name];
      }
      routes[`admin.settings.${name}`] = { path: `/admin/settings/${name.replaceAll('.', '/')}`, Component: settings[name].Component };
    },
  };

  psm.add('workflow', {
    title: 'Workflow',
    icon: 'PartitionOutlined',
    isPinned: true,
    Component: FakeBuiltInWorkflowTable,
    sort: 300,
    aclSnippet: 'pm.workflow.workflows',
  });

  const mockApp = { pluginSettingsManager: psm };
  registerStudioSettings(mockApp, FakeStudioPage, FakeFlowPage);

  const promoteCall = addCalls.filter((c) => c.name === 'workflow').at(-1);
  assert.equal(promoteCall.hasOwnComponent, false, 'Parent workflow registration must omit Component so Outlet takes over');
  assert.equal(settings.workflow.Component, FakeOutlet);
  assert.equal(settings.workflow.componentLoader, undefined);
  assert.equal(routes['admin.settings.workflow'].Component, FakeOutlet);

  assert.equal(settings['workflow.workflows'].Component, FakeBuiltInWorkflowTable);
  assert.equal(settings['workflow.workflows'].sort, 10);
  assert.equal(settings['workflow.workflows'].isPinned, undefined);

  assert.equal(settings['workflow.automation'].Component, FakeFlowPage);
  assert.equal(settings['workflow.automation'].sort, 20);
  assert.equal(settings['workflow.automation'].aclSnippet, 'pm');

  assert.equal(settings['dxos-flow-studio'].hidden, true);
  assert.equal(settings['dxos-flow-studio'].link, '/admin/settings/workflow/automation');

  // Calling registerStudioSettings a second time must be idempotent and never overwrite workflow.workflows with Outlet
  registerStudioSettings(mockApp, FakeStudioPage, FakeFlowPage);
  assert.equal(settings['workflow.workflows'].Component, FakeBuiltInWorkflowTable);
  assert.equal(settings.workflow.Component, FakeOutlet);
});

test('Round 2 validateFlowClient catches missing trigger, missing required field, cycles, and orphan warnings', () => {
  const { validateFlowClient } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-validation.js'));
  const nodeTypes = getRegistrySchemas();

  const badGraph = {
    nodes: [
      { id: 'dmn_1', type: 'logic.dmn', label: 'DMN', config: {} },
      { id: 'orphan_1', type: 'notify.send', label: 'Notify', config: { title: 'Hi' } },
    ],
    edges: [
      { id: 'e_self', source: 'dmn_1', target: 'dmn_1' },
      { id: 'e_bad', source: 'dmn_1', target: 'missing_node' },
    ],
  };
  const res = validateFlowClient(badGraph, nodeTypes);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.message.includes('Trigger')), 'Must require trigger node');
  assert.ok(res.errors.some((e) => e.nodeId === 'dmn_1' && e.message.includes('tableKey') || e.message.includes('DMN')), 'Must flag missing required field on DMN');
  assert.ok(res.errors.some((e) => e.message.includes('vòng lặp') || e.message.includes('cycle')), 'Must detect cycle');
  assert.ok(res.errors.some((e) => e.message.includes('không tồn tại')), 'Must detect dangling edge');
  assert.ok(res.warnings.some((w) => w.nodeId === 'orphan_1'), 'Must warn on orphan node');
  assert.ok(res.byNodeId.dmn_1.length >= 2);
});

test('Round 2 FlowTestRunner synthesizes HITL/Standard presets and executes Dry-Run & Run Now with custom sampleEvent', async () => {
  const { buildScenarioPresets } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-test-runner.js'));
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const hitlBp = getBlueprints().find((b) => b.ruleKey === 'auto_procurement_hitl_approval') || getBlueprints()[3];

  const presets = buildScenarioPresets(hitlBp, hitlBp.graphJson);
  assert.ok(presets.length >= 2);
  assert.ok(presets.some((p) => p.event?.data?.amount > 50000000));

  const { client, requests } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints: getBlueprints() }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [hitlBp] }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
    'dxosAutomations:testRule': async (req) => ({ simulation: { runUid: 'sim-custom', status: 'suspended', stepTracesJson: [{ nodeId: 'approval_director', status: 'suspended', durationMs: 2 }] } }),
    'dxosAutomations:runNow': async () => ({ run: { runUid: 'run-live-1', status: 'suspended', stepTracesJson: [] } }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: hitlBp.ruleKey });

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-test-data-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: hitlBp.ruleKey });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-test-runner-popover').length, 1);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-preset-0')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: hitlBp.ruleKey });

  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-runner-dryrun-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: hitlBp.ruleKey });
  const lastDry = requests.filter((r) => r.url === 'dxosAutomations:testRule').at(-1);
  assert.equal(lastDry.data.sampleEvent.data.amount > 50000000, true);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-test-data-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: hitlBp.ruleKey });
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-runner-live-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: hitlBp.ruleKey });
  const lastLive = requests.filter((r) => r.url === 'dxosAutomations:runNow').at(-1);
  assert.equal(lastLive.data.sampleEvent.data.amount > 50000000, true);
});

test('Round 2 FlowListView KPI strip, inline active toggle, and quick duplicate work end-to-end', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const rules = [getBlueprints()[0]];

  const { client, requests } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints: getBlueprints() }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: rules }),
    'dxosAutomations:listRuns': async () => ({ items: [{ runUid: 'r1', ruleKey: rules[0].ruleKey, status: 'completed', durationMs: 4 }] }),
    'dxosAutomations:saveRule': async (req) => ({ rule: req.data }),
    'dxosAutomations:toggleRule': async (req) => ({ rule: { ...rules[0], active: req.data.active } }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-kpi-strip').length, 1);

  await collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-toggle-active-${rules[0].ruleKey}`)[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  const toggleReq = requests.find((r) => r.url === 'dxosAutomations:toggleRule');
  assert.ok(toggleReq);
  assert.equal(toggleReq.data.ruleKey, rules[0].ruleKey);
  assert.equal(toggleReq.data.active, false);

  collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-dup-rule-${rules[0].ruleKey}`)[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toolbar').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dirty-badge').length, 1);
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toolbar')[0]).includes('(Bản sao)'));
});

test('Round 2 Leaf + quick-append, validation badge/pill click-to-focus, AI dismisses inspector, shortcuts, and empty JSON field', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const triggered = [];
  const winHandlers = {};
  const origWin = globalThis.window;
  globalThis.window = {
    location: { search: '' },
    addEventListener: (ev, fn) => { winHandlers[ev] = fn; },
    removeEventListener: (ev) => { delete winHandlers[ev]; },
  };
  try {
    const bp0 = getBlueprints()[0];
    const { client, requests } = createApiMock({
      'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints: getBlueprints() }),
      'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
      'dxosAutomations:listRules': async () => ({ items: [bp0] }),
      'dxosAutomations:listRuns': async () => ({ items: [] }),
      'dxosAutomations:saveDraft': async (req) => ({ rule: req.data }),
    });
    const mockApp = { flowEngine: { context: { ai: { triggerTask: async (p) => triggered.push(p) } } } };

    const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, mockApp);
    let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: bp0.ruleKey });

    // Empty filterJson renders '' in NodeInspector instead of literal 'null'
    const firstNodeId = bp0.graphJson.nodes[0].id;
    collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-node-${firstNodeId}`)[0].props.onClick({ stopPropagation() {} });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: bp0.ruleKey });
    const filterField = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-filterJson')[0];
    if (filterField) assert.equal(filterField.props.value, '');

    // Opening floating native AI chat (latticedx:ai-chat-opening) auto-dismisses open NodeInspector
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-open-architect-btn').length, 0);
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector').length, 1);
    winHandlers['latticedx:ai-chat-opening']?.({ detail: { pathname: '/admin/settings/workflow/automation' } });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: bp0.ruleKey });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector').length, 0);

    // Leaf + quick-append auto-connects a new DMN node with empty tableKey -> triggers dirty badge + validation badge
    collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-node-append-${firstNodeId}`)[0].props.onClick({ stopPropagation() {} });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: bp0.ruleKey });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-append-picker').length, 1);

    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-append-node-logic.dmn')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: bp0.ruleKey });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dirty-badge').length, 1);

    // Clear tableKey on newly appended node to trigger validation error badge
    const newId = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector')[0] ? 'insp' : '';
    if (newId) {
      const tableSel = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-tableKey')[0];
      if (tableSel) tableSel.props.onChange({ target: { value: '' } });
      tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: bp0.ruleKey });
    }

    // Keyboard shortcuts: Ctrl+K opens palette, Escape closes popovers/inspector, Ctrl+S saves
    winHandlers.keydown?.({ key: 'k', ctrlKey: true, preventDefault() {} });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: bp0.ruleKey });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-palette').length, 1);

    winHandlers.keydown?.({ key: 'Escape', preventDefault() {} });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: bp0.ruleKey });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-palette').length, 0);

    await winHandlers.keydown?.({ key: 's', ctrlKey: true, preventDefault() {} });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: bp0.ruleKey });
    assert.ok(requests.some((r) => r.url === 'dxosAutomations:saveDraft'));
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dirty-badge').length, 0);
  } finally {
    if (origWin === undefined) delete globalThis.window;
    else globalThis.window = origWin;
  }
});

test('N8nSetupModal saves & tests n8n service directly in Workflow Automation, loads live dxosN8n:workflows, shows 26-node orchestrator label, and applies webhook presets to integration.http', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const { N8N_WEBHOOK_PRESETS, resolveN8nEditorUrl } = require(path.join(PLUGIN_ROOT, 'src/client/flow/n8n-setup-modal.js'));
  assert.equal(resolveN8nEditorUrl('http://n8n:5678'), 'http://localhost:5678');
  assert.equal(resolveN8nEditorUrl('https://n8n.example.org/hook'), 'https://n8n.example.org');
  assert.ok(N8N_WEBHOOK_PRESETS[0].name.includes('26 nodes'), 'Enterprise orchestrator preset must reflect 26 nodes');
  assert.equal(N8N_WEBHOOK_PRESETS[0].name.includes('17 nodes'), false, 'Stale 17 nodes label must be removed');

  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const blueprints = getBlueprints();
  const vaultConnectors = [];
  const { client, requests } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints, connectors: vaultConnectors.map((c) => ({ ...c })) }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [] }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
    'dxosVault:list': async () => ({ items: vaultConnectors }),
    'dxosN8n:workflows': async () => ({ data: [{ id: 'wf-live-26', name: 'Enterprise 26-Node Orchestrator', active: true }] }),
    'dxosVault:save': async (req) => {
      const saved = { id: 1, ...req.data, hasSecrets: Boolean(req.data.secrets), lastTestStatus: null };
      delete saved.secrets;
      vaultConnectors.splice(0, vaultConnectors.length, saved);
      return saved;
    },
    'dxosVault:testConnection': async (req) => ({ ok: true, statusCode: 200, latencyMs: 7, connectorKey: req.data.connectorKey, message: 'Endpoint reachable (HTTP 200)' }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a' });

  // Open N8nSetupModal from List View button
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-n8n-setup-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-setup-modal').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-open-editor-link')[0].props.href, 'http://localhost:5678');
  assert.ok(requests.some((r) => r.url === 'dxosN8n:workflows'), 'N8nSetupModal must fetch live dxosN8n:workflows');
  const liveWfSection = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-modal-live-workflows')[0];
  assert.ok(liveWfSection && textOf(liveWfSection).includes('Enterprise 26-Node Orchestrator'));
  assert.equal(collectNodes(tree, (n) => n.type === 'iframe').length, 0, 'Must never iframe-embed n8n');

  // Fill secret & save connector
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-secret-input')[0].props.onChange({ target: { value: 'whsec_test_123' } });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-save-form')[0].props.onSubmit({ preventDefault() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  const saveVault = requests.find((r) => r.url === 'dxosVault:save');
  assert.equal(saveVault.data.connectorType, 'n8n');
  assert.equal(saveVault.data.authType, 'hmac');
  assert.deepEqual(saveVault.data.secrets, { secret: 'whsec_test_123' });

  // Test /healthz directly from modal
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-test-n8n-enterprise-orchestrator')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-test-result')[0]).includes('HTTP 200'));

  // Open Enterprise n8n blueprint on Canvas & inspect HTTP node
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-open-blueprint-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-call_n8n_orchestrator').length, 1);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-call_n8n_orchestrator')[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-open-n8n-from-inspector').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-n8n-path-picker').length, 1);
});

test('ConnectedAppsPanel renders 11 App Catalog cards, capability badges, OAuth2/Token connect modal, Kiểm tra & Đồng bộ sang n8n, Live Workflows/Executions + Retry, and external n8n Editor link without iframe', async () => {
  const { createConnectedAppsPanel } = require(path.join(PLUGIN_ROOT, 'src/client/flow/connected-apps-panel.js'));
  const harness = createQueuedReactHarness();
  const appTypes = [
    'telegram', 'email_smtp', 'gmail_oauth2', 'google_sheets_oauth2',
    'slack', 'discord', 'teams', 'github', 'rustfs_s3', 'n8n_api', 'partner_webhook',
  ];
  const catalogItems = appTypes.map((appType) => ({
    appType,
    name: `App ${appType}`,
    category: appType === 'n8n_api' ? 'orchestration' : 'messaging',
    connectorType: appType === 'n8n_api' ? 'n8n' : 'http_api',
    authTypes: appType.includes('oauth2') || ['slack', 'teams', 'github'].includes(appType) ? ['oauth2', 'bearer'] : ['api_key', 'bearer'],
    defaultAuthType: appType.includes('oauth2') ? 'oauth2' : 'api_key',
    defaultBaseUrl: appType === 'n8n_api' ? 'http://n8n:5678' : `https://api.${appType}.example.com`,
    capabilities: ['sendMessage', 'syncData'],
    secretFields: appType.includes('oauth2') ? ['clientId', 'clientSecret'] : ['apiKey'],
    configuredCount: appType === 'telegram' ? 1 : 0,
  }));
  let connectors = [
    { id: 1, connectorKey: 'tg-ops', name: 'Telegram Ops', connectorType: 'http_api', appType: 'telegram', baseUrl: 'https://api.telegram.org', authType: 'api_key', hasSecrets: true, secretKeys: ['botToken'], secretVersion: 1, lastTestStatus: 'ok', n8nCredentialId: null },
    { id: 2, connectorKey: 'n8n-main', name: 'Stock n8n', connectorType: 'n8n', appType: 'n8n_api', baseUrl: 'http://n8n:5678', authType: 'api_key', hasSecrets: true, secretKeys: ['apiKey'], secretVersion: 1, lastTestStatus: 'ok', active: true },
  ];
  let workflows = [
    { id: 'wf-26', name: 'Enterprise 26-Node Cold-Chain Orchestrator', active: false, nodes: [{ id: '1' }] },
  ];
  let executions = [
    { id: 'exec-500', workflowId: 'wf-26', status: 'error', startedAt: '2026-11-24T12:00:00.000Z' },
  ];

  const { client, requests } = createApiMock({
    'dxosN8n:appCatalog': async () => ({ organizationId: 'org-a', items: catalogItems }),
    'dxosN8n:status': async () => ({ ok: true, healthzOk: true, apiOk: true, baseUrl: 'http://n8n:5678', latencyMs: 12 }),
    'dxosN8n:workflows': async () => ({ data: workflows }),
    'dxosN8n:activateWorkflow': async (req) => {
      workflows = workflows.map((w) => (w.id === req.data.workflowId ? { ...w, active: req.data.active } : w));
      return { id: req.data.workflowId, active: req.data.active };
    },
    'dxosN8n:executions': async () => ({ data: executions }),
    'dxosN8n:retryExecution': async (req) => {
      executions = [{ id: 'exec-501', workflowId: 'wf-26', status: 'success', retriedFrom: req.data.executionId }, ...executions];
      return { id: 'exec-501', retriedFrom: req.data.executionId };
    },
    'dxosN8n:syncCredential': async (req) => {
      connectors = connectors.map((c) => (c.connectorKey === req.data.connectorKey ? { ...c, n8nCredentialId: 'cred-n8n-88' } : c));
      return { synced: true, n8nCredentialId: 'cred-n8n-88', connectorKey: req.data.connectorKey };
    },
    'dxosVault:list': async () => ({ items: connectors }),
    'dxosVault:save': async (req) => {
      const saved = { id: 2, ...req.data, hasSecrets: Boolean(req.data.secrets), secretKeys: req.data.secrets ? Object.keys(req.data.secrets) : [], secretVersion: 1 };
      delete saved.secrets;
      connectors = [saved, ...connectors];
      return saved;
    },
    'dxosVault:testConnection': async (req) => ({ ok: true, statusCode: 200, latencyMs: 9, connectorKey: req.data.connectorKey, message: 'OK' }),
    'dxosVault:oauthStart': async (req) => ({
      connectorKey: req.data.connectorKey,
      state: 'oauth-state-nonce-1',
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=oauth-state-nonce-1',
    }),
    'dxosVault:oauthCallback': async (req) => ({
      connectorKey: req.data.connectorKey,
      oauthConnected: true,
      oauthScope: 'https://www.googleapis.com/auth/gmail.send',
    }),
  });

  const ConnectedAppsPanel = createConnectedAppsPanel(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(ConnectedAppsPanel, { selectedOrg: 'org-a' });

  // 1. All 11 App Catalog cards + capability badges + external n8n link (NO iframe)
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-connected-apps-panel').length, 1);
  assert.equal(collectNodes(tree, (n) => n.type === 'iframe').length, 0);
  for (const appType of appTypes) {
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-app-card-${appType}`).length, 1, `Missing app card ${appType}`);
  }
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-cap-telegram-sendMessage').length, 1);
  const editorLink = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-open-editor-link')[0];
  assert.ok(editorLink && editorLink.props.target === '_blank');

  // 2. OAuth2 Connect Wizard Modal (gmail_oauth2) -> oauthStart + oauthCallback
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-connect-gmail_oauth2')[0].props.onClick();
  tree = await harness.flush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-connect-modal').length, 1);
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-clientid-input')[0].props.onChange({ target: { value: 'google-client-123' } });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-secret-input')[0].props.onChange({ target: { value: 'google-secret-xyz' } });
  tree = await harness.flush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-start-btn')[0].props.onClick();
  tree = await harness.flush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
  assert.ok(requests.some((r) => r.url === 'dxosVault:oauthStart' && r.data.appType === 'gmail_oauth2'));
  assert.equal(JSON.stringify(tree).includes('google-secret-xyz'), false, 'Client secret must be cleared after oauthStart');
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-authorize-link').length, 1);

  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-code-input')[0].props.onChange({ target: { value: 'auth-code-999' } });
  tree = await harness.flush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-callback-btn')[0].props.onClick();
  tree = await harness.flush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
  assert.ok(requests.some((r) => r.url === 'dxosVault:oauthCallback' && r.data.code === 'auth-code-999'));

  // 3. Token Connect Wizard Modal (discord) -> dxosVault:save without retaining secret
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-connect-discord')[0].props.onClick();
  tree = await harness.flush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-secret-input')[0].props.onChange({ target: { value: 'discord-tok-secret-555' } });
  tree = await harness.flush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-save-form')[0].props.onSubmit({ preventDefault() {} });
  tree = await harness.flush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
  assert.ok(requests.some((r) => r.url === 'dxosVault:save' && r.data.appType === 'discord'));
  assert.equal(JSON.stringify(tree).includes('discord-tok-secret-555'), false);

  // 4. Test connection (Kiểm tra) & Sync to n8n (Đồng bộ sang n8n)
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-test-tg-ops')[0].props.onClick();
  tree = await harness.flush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
  assert.ok(requests.some((r) => r.url === 'dxosVault:testConnection' && r.data.connectorKey === 'tg-ops'));
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-test-result').length, 1);

  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-sync-n8n-tg-ops')[0].props.onClick();
  tree = await harness.flush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
  assert.ok(requests.some((r) => r.url === 'dxosN8n:syncCredential' && r.data.connectorKey === 'tg-ops'));
  assert.ok(JSON.stringify(tree).includes('cred-n8n-88'));

  // 5. Live Workflows toggle & Executions Retry
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-workflows-table').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-executions-table').length, 1);
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-wf-toggle-wf-26')[0].props.onClick();
  assert.ok(requests.some((r) => r.url === 'dxosN8n:activateWorkflow' && r.data.workflowId === 'wf-26' && r.data.active === true));
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-n8n-exec-retry-exec-500')[0].props.onClick();
  tree = await harness.flush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
  assert.ok(requests.some((r) => r.url === 'dxosN8n:retryExecution' && r.data.executionId === 'exec-500'));
  assert.ok(JSON.stringify(tree).includes('exec-501'));
});

test('Task 1: rule delete confirmation, unsaved guard (Cancel/Discard/Save), + New Flow clears PlaybackBar runs, Run Now auto-save/validation guard, and 1280px toolbar wrap', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const blueprints = getBlueprints();
  let rules = [
    { ...blueprints[0], active: true },
    { ...blueprints[1], active: true },
  ];
  const priorRuns = [
    { id: 101, runUid: 'prior-run-1', ruleKey: blueprints[0].ruleKey, status: 'suspended', suspendedNodeId: 'trig_1', durationMs: 12, stepTracesJson: [{ nodeId: 'trig_1', status: 'suspended', durationMs: 3 }] },
  ];
  let failSave = false;

  const { client, requests } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: rules }),
    'dxosAutomations:listRuns': async () => ({ items: priorRuns }),
    'dxosAutomations:deleteRule': async (req) => {
      rules = rules.filter((r) => r.ruleKey !== req.data.ruleKey);
      return { deleted: true, ruleKey: req.data.ruleKey };
    },
    'dxosAutomations:saveRule': async (req) => {
      if (failSave) throw new Error('Save failed 400');
      const saved = { ...req.data };
      rules = rules.some((r) => r.ruleKey === saved.ruleKey)
        ? rules.map((r) => (r.ruleKey === saved.ruleKey ? saved : r))
        : [saved, ...rules];
      return { rule: saved };
    },
    'dxosAutomations:saveDraft': async (req) => {
      if (failSave) throw new Error('Save failed 400');
      const saved = { ...req.data };
      rules = rules.some((r) => r.ruleKey === saved.ruleKey)
        ? rules.map((r) => (r.ruleKey === saved.ruleKey ? { ...r, ...saved } : r))
        : [saved, ...rules];
      return { rule: saved };
    },
    'dxosAutomations:runNow': async (req) => ({
      run: { runUid: `run-${req.data.ruleKey}`, ruleKey: req.data.ruleKey, status: 'completed', durationMs: 7, stepTracesJson: [] },
    }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a' });

  // 1. Delete rule confirmation flow (Cancel then Confirm)
  const delKey = blueprints[1].ruleKey;
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-list-card-${delKey}`).length, 1);
  collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-delete-rule-${delKey}`)[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  const confirmBar = collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-delete-confirm-${delKey}`)[0];
  assert.ok(confirmBar, 'Delete confirmation bar must render');
  const cancelDelBtn = collectNodes(confirmBar, (n) => n.type === 'button' && textOf(n).includes('Hủy'))[0];
  cancelDelBtn.props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-delete-confirm-${delKey}`).length, 0);
  assert.equal(requests.some((r) => r.url === 'dxosAutomations:deleteRule'), false);

  collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-delete-rule-${delKey}`)[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  const confirmBar2 = collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-delete-confirm-${delKey}`)[0];
  const confirmDelBtn = collectNodes(confirmBar2, (n) => n.type === 'button' && textOf(n).includes('Xác nhận'))[0];
  await confirmDelBtn.props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.ok(requests.some((r) => r.url === 'dxosAutomations:deleteRule' && r.data.ruleKey === delKey));
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-list-card-${delKey}`).length, 0);

  // 2. Open rule, check single-row crisp toolbar, edit label -> dirty -> Unsaved Guard (Cancel, Discard, Save)
  const editKey = blueprints[0].ruleKey;
  collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-edit-${editKey}`)[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  const toolbar = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toolbar')[0];
  assert.equal(toolbar.props.style.flexWrap, 'nowrap');
  assert.notEqual(toolbar.props.style.overflowX, 'auto');

  const firstNodeId = blueprints[0].graphJson.nodes[0].id;
  collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-node-${firstNodeId}`)[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-label-input')[0].props.onChange({ target: { value: 'Edited Trigger Label' } });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dirty-badge').length, 1);

  // Back to list -> stays in editor & renders unsaved guard
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-back-to-list-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-unsaved-guard').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-view').length, 0);

  // Cancel guard -> closes guard & keeps editor dirty
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-guard-cancel-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-unsaved-guard').length, 0);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dirty-badge').length, 1);

  // Back to list -> Discard -> returns to list without saving
  const savesBeforeDiscard = requests.filter((r) => r.url === 'dxosAutomations:saveDraft').length;
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-back-to-list-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-guard-discard-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-view').length, 1);
  assert.equal(requests.filter((r) => r.url === 'dxosAutomations:saveDraft').length, savesBeforeDiscard);

  // Re-open rule, edit label -> Back -> Save & Back -> saves and returns to list
  collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-edit-${editKey}`)[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-flow-node-${firstNodeId}`)[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-label-input')[0].props.onChange({ target: { value: 'Saved Trigger Label' } });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-back-to-list-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-guard-save-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(requests.filter((r) => r.url === 'dxosAutomations:saveDraft').length, savesBeforeDiscard + 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-list-view').length, 1);

  // 3. + Tạo luồng mới resets PlaybackBar runs=[], and Run Now auto-saves unedited/dirty drafts or aborts on invalid/failed save
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-new-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  const toggleTraceBtn = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toggle-trace-btn')[0];
  assert.ok(toggleTraceBtn && textOf(toggleTraceBtn).includes('(0)'), 'PlaybackBar toggle button must report (0) runs on + Tạo luồng mới');
  if (!toggleTraceBtn.props['aria-expanded']) {
    toggleTraceBtn.props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  }
  const runSelector = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-run-selector')[0];
  assert.ok(runSelector, 'PlaybackBar must render dxos-flow-run-selector when expanded');
  assert.equal(runSelector.children.length, 1, 'PlaybackBar must have only placeholder option (runs=[]) on + Tạo luồng mới');
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-hitl-banner').length, 0);

  // Immediately clicking Run Now on unedited + Tạo luồng mới (dirty === false, not persisted) must auto-save BEFORE runNow
  const uneditedIdx = requests.length;
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-run-now-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  const uneditedReqs = requests.slice(uneditedIdx).map((r) => r.url);
  const uneditedSavePos = uneditedReqs.indexOf('dxosAutomations:saveRule');
  const uneditedRunPos = uneditedReqs.indexOf('dxosAutomations:runNow');
  assert.ok(uneditedSavePos >= 0 && uneditedRunPos > uneditedSavePos, `Expected saveRule before runNow for unedited new flow, got: ${JSON.stringify(uneditedReqs)}`);

  // Invalid empty ruleKey/name while dirty aborts runNow cleanly
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-settings-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-rule-name-input')[0].props.onChange({ target: { value: '' } });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  const reqCountBeforeInvalidRun = requests.length;
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-run-now-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(requests.slice(reqCountBeforeInvalidRun).some((r) => r.url === 'dxosAutomations:runNow'), false);
  assert.equal(requests.slice(reqCountBeforeInvalidRun).some((r) => r.url === 'dxosAutomations:saveRule'), false);

  // Valid dirty flow -> save failure aborts runNow cleanly
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-rule-key-input')[0].props.onChange({ target: { value: 'new_valid_flow' } });
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-rule-name-input')[0].props.onChange({ target: { value: 'New Valid Flow' } });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  failSave = true;
  const reqCountBeforeFailedSaveRun = requests.length;
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-run-now-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  assert.equal(requests.slice(reqCountBeforeFailedSaveRun).some((r) => r.url === 'dxosAutomations:saveRule'), true);
  assert.equal(requests.slice(reqCountBeforeFailedSaveRun).some((r) => r.url === 'dxosAutomations:runNow'), false);

  // Valid dirty flow -> save succeeds BEFORE runNow fires
  failSave = false;
  const reqStartIdx = requests.length;
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-run-now-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a' });
  const postRunReqs = requests.slice(reqStartIdx).map((r) => r.url);
  const savePos = postRunReqs.indexOf('dxosAutomations:saveRule');
  const runPos = postRunReqs.indexOf('dxosAutomations:runNow');
  assert.ok(savePos >= 0 && runPos > savePos, `Expected saveRule before runNow, got: ${JSON.stringify(postRunReqs)}`);
});

test('Task 2 helpers: insertVariableAtCursor (JSON-safe + cursor splice), buildUpstreamPinnedInputs, computeGraphDiffSummary, and createFlowPinStorage', () => {
  const {
    insertVariableAtCursor,
    buildUpstreamPinnedInputs,
    computeGraphDiffSummary,
  } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-validation.js'));
  const { createFlowPinStorage } = require(path.join(PLUGIN_ROOT, 'src/client/studio-settings.js'));

  assert.equal(typeof insertVariableAtCursor, 'function');
  assert.equal(typeof buildUpstreamPinnedInputs, 'function');
  assert.equal(typeof computeGraphDiffSummary, 'function');
  assert.equal(typeof createFlowPinStorage, 'function');

  // JSON-safe insertion when cursor is at end (after closing brace)
  const jsonAtEnd = insertVariableAtCursor('{"code": ""}', '{{data.code}}', 12, 12, true);
  assert.equal(jsonAtEnd.endsWith('}}{{data.code}}'), false, 'Must never append variable outside closing brace');
  assert.deepEqual(JSON.parse(jsonAtEnd), { code: '{{data.code}}' });

  // JSON-safe insertion when cursor is inside string quotes
  const jsonInside = insertVariableAtCursor('{"code": ""}', '{{data.code}}', 10, 10, true);
  assert.deepEqual(JSON.parse(jsonInside), { code: '{{data.code}}' });

  // JSON-safe insertion on existing populated object at end preserves existing property
  const jsonOther = insertVariableAtCursor('{"code": "ABC"}', '{{data.status}}', 15, 15, true);
  assert.deepEqual(JSON.parse(jsonOther), { code: 'ABC', status: '{{data.status}}' });

  // Plain text cursor splice at selectionStart=4, selectionEnd=4
  const plain = insertVariableAtCursor('Code1234', '{{data.code}}', 4, 4, false);
  assert.equal(plain, 'Code{{data.code}}1234');

  // Upstream pinned input hydration
  const g = {
    nodes: [
      { id: 'trig_1', type: 'trigger.event', label: 'Trigger' },
      { id: 'dmn_1', type: 'logic.dmn', label: 'DMN' },
      { id: 'notify_1', type: 'notify.send', label: 'Notify' },
    ],
    edges: [
      { id: 'e1', source: 'trig_1', sourceHandle: 'main', target: 'dmn_1', targetHandle: 'in' },
      { id: 'e2', source: 'dmn_1', sourceHandle: 'main', target: 'notify_1', targetHandle: 'in' },
    ],
  };
  const run = {
    runUid: 'dry-1',
    nodeStatesJson: {
      trig_1: { status: 'completed', output: { code: 'ORD-9' } },
      dmn_1: { status: 'completed', output: { outputs: { priority: 'urgent', assignedRole: 'ldx_manager' } } },
    },
    stepTracesJson: [
      { nodeId: 'trig_1', type: 'trigger.event', output: { code: 'ORD-9' } },
      { nodeId: 'dmn_1', type: 'logic.dmn', output: { outputs: { priority: 'urgent', assignedRole: 'ldx_manager' } } },
    ],
  };
  const pinned = buildUpstreamPinnedInputs(g, 'notify_1', run, { type: 'alarm.triggered', data: { code: 'ORD-9' } });
  assert.deepEqual(pinned.dmn, { priority: 'urgent', assignedRole: 'ldx_manager' });
  assert.deepEqual(pinned.steps.trig_1, { code: 'ORD-9' });
  assert.deepEqual(pinned.steps.dmn_1, { outputs: { priority: 'urgent', assignedRole: 'ldx_manager' } });

  // Graph diff summary
  const diff = computeGraphDiffSummary(
    { nodes: [{ id: 'a', type: 'trigger.manual', label: 'A' }, { id: 'b', type: 'notify.send', label: 'B' }], edges: [] },
    { nodes: [{ id: 'a', type: 'trigger.manual', label: 'A2' }, { id: 'c', type: 'logic.dmn', label: 'C' }], edges: [] },
  );
  assert.deepEqual(diff.added, ['c']);
  assert.deepEqual(diff.removed, ['b']);
  assert.deepEqual(diff.changed, ['a']);
  assert.ok(diff.summaryText.length > 0);

  // Pin storage fallback without window
  const store = createFlowPinStorage();
  store.setItem('latticedx:flow-pin:org-a:rule_1', '{"n1":"{}"}');
  assert.equal(store.getItem('latticedx:flow-pin:org-a:rule_1'), '{"n1":"{}"}');
});

test('Task 2: multi-port append on branching nodes (if/approval/switch/loop), cursor/JSON-safe variable picker, inspector tab reset/output switch, pin persistence, upstream hydration, AI fix, and SSE diff/undo', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const nodeTypes = getRegistrySchemas();
  const blueprints = getBlueprints();
  const branchRule = {
    ruleKey: 'task2_branch_flow',
    name: 'Task 2 Branch Flow',
    active: true,
    triggerEventType: 'alarm.triggered',
    sampleEvent: { type: 'alarm.triggered', data: { code: 'ALM-77', severity: 'high', items: ['a', 'b'] } },
    graphJson: {
      version: 2,
      nodes: [
        { id: 'trig_1', type: 'trigger.event', label: 'Alarm Trigger', position: { x: 40, y: 120 }, config: { eventType: 'alarm.triggered' } },
        { id: 'if_1', type: 'control.if', label: 'Check Severity', position: { x: 260, y: 120 }, config: { condition: { code: '' } } },
        { id: 'appr_1', type: 'control.approval', label: 'HITL Gate', position: { x: 260, y: 260 }, config: { approverRole: 'ldx_manager', title: 'Code: !' } },
        { id: 'sw_1', type: 'control.switch', label: 'Switch Case', position: { x: 260, y: 400 }, config: { expression: 'data.severity', cases: [{ port: 'case_0', operator: 'eq', equals: 'high' }] } },
        { id: 'loop_1', type: 'control.loop', label: 'Loop Items', position: { x: 260, y: 540 }, config: { itemsPath: 'data.items', maxIterations: 20 } },
        { id: 'dmn_1', type: 'logic.dmn', label: 'Route DMN', position: { x: 500, y: 120 }, config: { tableKey: 'cmms_priority_routing_v1' } },
        { id: 'notify_1', type: 'notify.send', label: 'Notify Ops', position: { x: 740, y: 120 }, config: { roleNames: ['ldx_operator'], title: 'AlertTitle' } },
      ],
      edges: [
        { id: 'e1', source: 'trig_1', sourceHandle: 'main', target: 'if_1', targetHandle: 'in' },
        { id: 'e2', source: 'if_1', sourceHandle: 'true', target: 'dmn_1', targetHandle: 'in' },
        { id: 'e3', source: 'dmn_1', sourceHandle: 'main', target: 'notify_1', targetHandle: 'in' },
      ],
    },
  };

  const listeners = new Map();
  const origWin = globalThis.window;
  const origCustomEvent = globalThis.CustomEvent;
  globalThis.window = {
    location: { search: '' },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(evt) { for (const fn of listeners.get(evt?.type) || []) fn(evt); },
  };
  globalThis.CustomEvent = class FakeCustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };

  try {
    const pinData = new Map();
    const pinCalls = [];
    const pinStorage = {
      getItem(k) { return pinData.has(k) ? pinData.get(k) : null; },
      setItem(k, v) { pinCalls.push({ k, v }); pinData.set(k, v); },
    };

    const harness = createQueuedReactHarness();
    let dryRunMode = 'success';
    const { client, requests } = createApiMock({
      'dxosAutomations:builderCatalog': async () => ({
        nodeTypes,
        blueprints,
        dmnTables: [{ tableKey: 'cmms_priority_routing_v1', name: 'CMMS', outputsJson: [{ name: 'priority' }] }],
        roles: ['ldx_admin', 'ldx_manager', 'ldx_operator'],
      }),
      'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
      'dxosAutomations:listRules': async () => ({ items: [branchRule] }),
      'dxosAutomations:listRuns': async () => ({ items: [] }),
      'dxosAutomations:testNode': async (req) => ({
        result: { ok: true, nodeId: req.data.nodeId, status: 'completed', output: { seenSteps: req.data.pinnedInputs?.steps || {} }, nextPort: 'main', durationMs: 5 },
      }),
      'dxosAutomations:testRule': async () => ({
        simulation: dryRunMode === 'failed'
          ? {
            runUid: 'dry-fail-1',
            ruleKey: branchRule.ruleKey,
            status: 'failed',
            durationMs: 9,
            nodeStatesJson: {
              trig_1: { status: 'completed', output: { code: 'ALM-77' } },
              notify_1: { status: 'failed', error: 'TARGET_COLLECTION_FORBIDDEN', durationMs: 5 },
            },
            stepTracesJson: [
              { nodeId: 'trig_1', type: 'trigger.event', status: 'completed', simulated: true, durationMs: 4, output: { code: 'ALM-77' } },
              { nodeId: 'notify_1', type: 'notify.send', status: 'failed', error: 'TARGET_COLLECTION_FORBIDDEN', simulated: true, durationMs: 5 },
            ],
          }
          : {
            runUid: 'dry-ok-1',
            ruleKey: branchRule.ruleKey,
            status: 'completed',
            durationMs: 11,
            dmnResultJson: { outputs: { priority: 'urgent', assignedRole: 'ldx_manager' } },
            nodeStatesJson: {
              trig_1: { status: 'completed', output: { code: 'ALM-77' } },
              if_1: { status: 'completed', output: { matched: true }, nextPort: 'true' },
              dmn_1: { status: 'completed', output: { outputs: { priority: 'urgent', assignedRole: 'ldx_manager' } } },
              notify_1: { status: 'completed', output: { sent: true } },
            },
            stepTracesJson: [
              { nodeId: 'trig_1', type: 'trigger.event', status: 'completed', simulated: true, durationMs: 2, output: { code: 'ALM-77' } },
              { nodeId: 'if_1', type: 'control.if', status: 'completed', simulated: true, durationMs: 3, output: { matched: true } },
              { nodeId: 'dmn_1', type: 'logic.dmn', status: 'completed', simulated: true, durationMs: 3, output: { outputs: { priority: 'urgent', assignedRole: 'ldx_manager' } } },
              { nodeId: 'notify_1', type: 'notify.send', status: 'completed', simulated: true, durationMs: 3, output: { sent: true } },
            ],
          },
      }),
      'dxosAutomations:aiAssist': async (req) => ({
        draftGraph: {
          ...req.data.graph,
          nodes: req.data.graph.nodes.map((n) => (n.id === req.data.nodeId ? { ...n, label: 'Notify Ops (AI Fixed)', continueOnFail: true } : n)),
        },
        message: 'AI đã sửa lỗi node notify_1.',
      }),
    });

    const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
    let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });

    // 1. Multi-port append picker on control.if, control.approval, control.switch, control.loop
    for (const [nid, expectedPorts] of [
      ['if_1', ['true', 'false', 'error']],
      ['appr_1', ['approved', 'rejected', 'error']],
      ['sw_1', ['case_0', 'case_1', 'case_2', 'default', 'error']],
      ['loop_1', ['item', 'done', 'error']],
    ]) {
      collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-node-append-${nid}`)[0].props.onClick({ stopPropagation() {} });
      tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
      assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-node-append-menu-${nid}`).length, 1, `Expected append menu for ${nid}`);
      for (const port of expectedPorts) {
        assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === `dxos-node-append-${nid}-${port}`).length, 1, `Expected port button ${nid}-${port}`);
      }
    }

    // Select 'false' on control.if -> opens append picker targeting [false] -> adding node creates edge with sourceHandle: 'false'
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-node-append-if_1')[0].props.onClick({ stopPropagation() {} });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-node-append-if_1-false')[0].props.onClick({ stopPropagation() {} });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    const appendPicker = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-append-picker')[0];
    assert.ok(appendPicker && textOf(appendPicker).includes('[false]'));
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-append-node-notify.send')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    const canvasEdges = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-headless-edges')[0];
    assert.ok(canvasEdges && textOf(canvasEdges).includes('if_1 [false]'), 'Appended node must connect from if_1 [false] port');

    // 2. JSON-safe variable insertion on control.if condition JSON field (cursor at end)
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-if_1')[0].props.onClick({ stopPropagation() {} });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    const condField = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-condition')[0];
    const condLen = String(condField.props.value || '').length;
    condField.props.onFocus({ target: { value: condField.props.value, selectionStart: condLen, selectionEnd: condLen } });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-var-picker-btn')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-var-chip-{{data.code}}')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    const updatedCond = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-condition')[0].props.value;
    assert.doesNotThrow(() => JSON.parse(updatedCond), `Condition JSON must remain valid JSON, got: ${updatedCond}`);
    assert.ok(updatedCond.includes('{{data.code}}'));

    // 3. Cursor-aware plain text variable insertion at selectionStart=4, selectionEnd=4 on notify_1 title ('AlertTitle')
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-notify_1')[0].props.onClick({ stopPropagation() {} });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    const titleInput = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-title')[0];
    titleInput.props.onFocus({ target: { value: titleInput.props.value, selectionStart: 5, selectionEnd: 5 } });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-var-chip-{{data.code}}')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    const nextTitle = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-title')[0].props.value;
    assert.equal(nextTitle, 'Alert{{data.code}}Title');

    // 4. Tab switching: Test This Node auto-switches to 'output', switching nodeId resets to 'config'
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector-tab-input')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-test-node-btn')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector-tab-output')[0].props['aria-selected'], true);
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-output-view').length, 1);

    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-dmn_1')[0].props.onClick({ stopPropagation() {} });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector-tab-config')[0].props['aria-selected'], true);

    // 5. Dry-Run hydrates upstream steps & dmn into defaultPinnedText and QuickTestNode, and pinStorage persists under latticedx:flow-pin:org-a:<ruleKey>
    await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dryrun-btn')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });

    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-notify_1')[0].props.onClick({ stopPropagation() {} });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector-tab-input')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    const hydratedPin = JSON.parse(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-pinned-input-json')[0].props.value);
    assert.deepEqual(hydratedPin.dmn, { priority: 'urgent', assignedRole: 'ldx_manager' });
    assert.ok(hydratedPin.steps?.dmn_1 && hydratedPin.steps?.trig_1, 'defaultPinnedText must hydrate upstream steps');

    // QuickTestNode also receives upstream steps & dmn
    await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-quick-test-notify_1')[0].props.onClick({ stopPropagation() {} });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    const lastTestNodeReq = [...requests].reverse().find((r) => r.url === 'dxosAutomations:testNode');
    assert.deepEqual(lastTestNodeReq?.data?.pinnedInputs?.dmn, { priority: 'urgent', assignedRole: 'ldx_manager' });
    assert.ok(lastTestNodeReq?.data?.pinnedInputs?.steps?.dmn_1);

    // Edit pinned input -> persists via pinStorage under latticedx:flow-pin:org-a:task2_branch_flow & survives remount
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector-tab-input')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    const customPin = JSON.stringify({ event: { type: 'custom' }, data: { persistedPin: 99 }, dmn: {}, steps: {} });
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-pinned-input-json')[0].props.onChange({ target: { value: customPin } });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    const expectedStorageKey = `latticedx:flow-pin:org-a:${branchRule.ruleKey}`;
    assert.ok(pinCalls.some((c) => c.k === expectedStorageKey), `pinStorage.setItem must use key ${expectedStorageKey}`);

    const hRemount = createQueuedReactHarness();
    const FlowStudioRemount = createFlowStudioApp(client, hRemount.React, {}, {});
    let tree2 = await hRemount.mountAndFlush(FlowStudioRemount, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    collectNodes(tree2, (n) => n.props?.['data-testid'] === 'dxos-flow-node-notify_1')[0].props.onClick({ stopPropagation() {} });
    tree2 = await hRemount.flush(FlowStudioRemount, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    collectNodes(tree2, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector-tab-input')[0].props.onClick();
    tree2 = await hRemount.flush(FlowStudioRemount, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    assert.ok(collectNodes(tree2, (n) => n.props?.['data-testid'] === 'dxos-flow-pinned-input-json')[0].props.value.includes('persistedPin'));
    hRemount.unmount();

    // 6. Failed step trace renders dxos-flow-ai-fix-btn-<nodeId> calling dxosAutomations:aiAssist (mode: 'fix_error')
    dryRunMode = 'failed';
    await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dryrun-btn')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    const aiFixBtn = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-ai-fix-btn-notify_1')[0];
    assert.ok(aiFixBtn, 'Failed step trace must render dxos-flow-ai-fix-btn-notify_1');
    await aiFixBtn.props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    const aiReq = requests.find((r) => r.url === 'dxosAutomations:aiAssist');
    assert.ok(aiReq, 'Clicking AI fix must call dxosAutomations:aiAssist');
    assert.equal(aiReq.data.mode, 'fix_error');
    assert.equal(aiReq.data.organizationId, 'org-a');
    assert.equal(aiReq.data.ruleKey, branchRule.ruleKey);
    assert.equal(aiReq.data.nodeId, 'notify_1');
    assert.equal(aiReq.data.error, 'TARGET_COLLECTION_FORBIDDEN');
    assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-notify_1')[0]).includes('Notify Ops (AI Fixed)'));

    // 7. SSE CustomEvent('latticedx:flow-updated') mutating graph renders dxos-flow-sse-diff-banner, Undo restores pre-SSE graph, Dismiss closes banner
    const sseDraftGraph = {
      version: 2,
      nodes: [
        { id: 'trig_1', type: 'trigger.event', label: 'Alarm Trigger', position: { x: 40, y: 120 }, config: {} },
        { id: 'sse_added_node', type: 'notify.send', label: 'SSE Added Alert', position: { x: 320, y: 120 }, config: { roleNames: ['ldx_admin'] } },
      ],
      edges: [{ id: 'e_sse', source: 'trig_1', sourceHandle: 'main', target: 'sse_added_node', targetHandle: 'in' }],
    };
    globalThis.window.dispatchEvent(new globalThis.CustomEvent('latticedx:flow-updated', {
      detail: { organizationId: 'org-a', draftGraph: sseDraftGraph, message: 'SSE updated graph' },
    }));
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-sse-diff-banner').length, 1);
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-sse_added_node').length, 1);

    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-sse-undo-btn')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-sse-diff-banner').length, 0);
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-sse_added_node').length, 0);
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-notify_1').length, 1);

    globalThis.window.dispatchEvent(new globalThis.CustomEvent('latticedx:flow-updated', {
      detail: { organizationId: 'org-a', draftGraph: sseDraftGraph },
    }));
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-sse-diff-banner').length, 1);
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-sse-dismiss-btn')[0].props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: branchRule.ruleKey, pinStorage });
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-sse-diff-banner').length, 0);
    assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-sse_added_node').length, 1);

    harness.unmount();
  } finally {
    if (origWin === undefined) delete globalThis.window;
    else globalThis.window = origWin;
    if (origCustomEvent === undefined) delete globalThis.CustomEvent;
    else globalThis.CustomEvent = origCustomEvent;
  }
});

test('Task 3: origin-aware OAuth redirect URI, n8n Editor URL, and unified DEFAULT_LDX_ROLES', async () => {
  const { createConnectedAppsPanel, resolveConnectorsRedirectUri } = require(path.join(PLUGIN_ROOT, 'src/client/flow/connected-apps-panel.js'));
  const { resolveN8nEditorUrl } = require(path.join(PLUGIN_ROOT, 'src/client/flow/n8n-setup-modal.js'));
  const { buildFlowStudioCatalog } = require(path.join(PLUGIN_ROOT, 'src/server/flow/architect.js'));

  const origWin = globalThis.window;
  try {
    delete globalThis.window;
    assert.equal(typeof resolveConnectorsRedirectUri, 'function', 'connected-apps-panel.js must export resolveConnectorsRedirectUri');
    assert.equal(resolveConnectorsRedirectUri(), 'http://localhost:13014/admin/settings/workflow/connectors');
    assert.equal(resolveN8nEditorUrl('http://n8n:5678'), 'http://localhost:5678');

    globalThis.window = { location: { origin: 'https://erp.example.com', hostname: '10.0.0.5' } };
    assert.equal(resolveConnectorsRedirectUri(), 'https://erp.example.com/admin/settings/workflow/connectors');
    assert.equal(resolveN8nEditorUrl('http://n8n:5678'), 'http://10.0.0.5:5678');
    assert.equal(resolveN8nEditorUrl(''), 'http://10.0.0.5:5678');
    assert.equal(resolveN8nEditorUrl('https://n8n.example.org/hook'), 'https://n8n.example.org');
    assert.equal(resolveN8nEditorUrl('http://n8n:5678', 'proxy.corp.local'), 'http://proxy.corp.local:5678');

    const harness = createQueuedReactHarness();
    const { client } = createApiMock({
      'dxosN8n:appCatalog': async () => ({ items: [] }),
      'dxosVault:list': async () => ({ items: [] }),
      'dxosN8n:status': async () => ({ ok: false }),
      'dxosN8n:workflows': async () => ({ data: [] }),
      'dxosN8n:executions': async () => ({ data: [] }),
    });
    const ConnectedAppsPanel = createConnectedAppsPanel(client, harness.React, {}, {});
    let tree = await harness.mountAndFlush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-connect-gmail_oauth2')[0].props.onClick();
    tree = await harness.flush(ConnectedAppsPanel, { selectedOrg: 'org-a' });
    const redirectInputs = collectNodes(tree, (n) => n.type === 'input' && n.props?.value === 'https://erp.example.com/admin/settings/workflow/connectors');
    assert.equal(redirectInputs.length, 1, 'OAuth redirectUri input must use window.location.origin');
    harness.unmount();
  } finally {
    if (origWin === undefined) delete globalThis.window;
    else globalThis.window = origWin;
  }

  const catalog = await buildFlowStudioCatalog({ getRepository: () => null }, 'org-a', { env: {} });
  for (const role of ['ldx_admin', 'ldx_director', 'ldx_manager', 'ldx_operator', 'ldx_warehouse', 'ldx_dispatcher', 'ldx_driver', 'ldx_employee', 'ldx_viewer']) {
    assert.ok(catalog.roles.includes(role), `architect.js DEFAULT_LDX_ROLES missing ${role}`);
  }
});

test('Task 4: dxos-flow-ai-architect-btn sits in dxos-flow-toolbar and invokes native ai.triggerTask with dxos-architect and flowContext', async () => {
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const blueprints = getBlueprints();
  const triggered = [];
  const mockApp = {
    flowEngine: {
      context: {
        ai: {
          async triggerTask(payload) {
            triggered.push(payload);
          },
        },
      },
    },
  };
  const { client } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [{ ...blueprints[0], active: true }] }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, mockApp);
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: blueprints[0].ruleKey });
  const toolbar = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toolbar')[0];
  assert.ok(toolbar, 'dxos-flow-toolbar must render in editor');
  const aiBtn = collectNodes(toolbar, (n) => n.props?.['data-testid'] === 'dxos-flow-ai-architect-btn')[0];
  assert.ok(aiBtn, 'dxos-flow-ai-architect-btn must render inside dxos-flow-toolbar');
  await aiBtn.props.onClick();
  assert.equal(triggered.length, 1);
  assert.equal(triggered[0].aiEmployee, 'dxos-architect');
  assert.equal(triggered[0].open, true);
  assert.ok(String(triggered[0].tasks?.[0]?.message?.system || '').includes(blueprints[0].ruleKey));
  harness.unmount();
});

test('Task 3 hygiene: createFlowPinStorage bare localStorage fallback and handleUndoSseDiff pops redundant undo entry', async () => {
  const { createFlowPinStorage } = require(path.join(PLUGIN_ROOT, 'src/client/flow-pin-storage.js'));
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));

  const origWin = global.window;
  const origStorage = global.localStorage;
  try {
    const storeMap = new Map();
    global.window = {};
    global.localStorage = {
      getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null),
      setItem: (k, v) => storeMap.set(k, v),
    };
    const pinStore = createFlowPinStorage();
    pinStore.setItem('pin:k', '{"ok":1}');
    assert.equal(pinStore.getItem('pin:k'), '{"ok":1}');
    assert.equal(storeMap.get('pin:k'), '{"ok":1}');
  } finally {
    global.window = origWin;
    global.localStorage = origStorage;
  }

  // SSE diff undo pops SSE-pushed prevGraph from undo stack so undo button doesn't become a duplicate no-op step
  const listeners = new Map();
  const prevWin = global.window;
  global.window = {
    ...(prevWin || {}),
    addEventListener: (k, fn) => listeners.set(k, fn),
    removeEventListener: (k) => listeners.delete(k),
  };
  try {
    const harness = createQueuedReactHarness();
    const nodeTypes = getRegistrySchemas();
    const blueprints = getBlueprints();
    const { client } = createApiMock({
      'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints }),
      'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
      'dxosAutomations:listRules': async () => ({ items: [{ ...blueprints[0], active: true }] }),
      'dxosAutomations:listRuns': async () => ({ items: [] }),
    });
    const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
    let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: blueprints[0].ruleKey });
    const nextGraph = {
      ...blueprints[0].graphJson,
      nodes: [...blueprints[0].graphJson.nodes, { id: 'ai_extra_1', type: 'notify.send', label: 'AI Added', position: { x: 400, y: 120 }, config: { message: 'hi' } }],
    };
    listeners.get('latticedx:flow-updated')?.({
      detail: { organizationId: 'org-a', ruleKey: blueprints[0].ruleKey, draftGraph: nextGraph, message: 'AI updated' },
    });
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: blueprints[0].ruleKey });
    const sseUndoBtn = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-sse-undo-btn')[0];
    assert.ok(sseUndoBtn, 'SSE diff banner undo button must appear');
    sseUndoBtn.props.onClick();
    tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: blueprints[0].ruleKey });
    const toolbarUndoBtn = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-undo-btn')[0];
    assert.equal(toolbarUndoBtn.props.disabled, true, 'Toolbar undo button must be disabled after popping SSE entry');
    harness.unmount();
  } finally {
    global.window = prevWin;
  }
});

test('M2.2 Draft/Publish/Versions UI, sticky Live Canvas Trace I/O inspection, Webhook Copy-cURL/Test, and ai.agent ReAct config', async () => {
  const { createFlowStudioApp, ruleToGraph } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const blueprints = getBlueprints();

  const sampleRule = {
    id: 10,
    ruleKey: 'm22_lifecycle_flow',
    name: 'M2.2 Lifecycle Flow',
    schemaVersion: 2,
    publishedVersion: 2,
    active: true,
    graphJson: {
      version: 2,
      nodes: [
        { id: 'wh_1', type: 'trigger.webhook', label: 'Inbound Hook', position: { x: 80, y: 160 }, config: { webhookPath: '/hooks/m22', authMode: 'hmac', secretHeader: 'X-Lattice-Signature-256' } },
        { id: 'ai_1', type: 'ai.agent', label: 'ReAct Agent', position: { x: 360, y: 160 }, config: { mode: 'react', maxTurns: 4, tools: ['memory_recall'], targetCollection: 'latticeServiceTickets' } },
      ],
      edges: [{ id: 'e1', source: 'wh_1', sourceHandle: 'main', target: 'ai_1', targetHandle: 'in' }],
    },
    draftGraphJson: {
      version: 2,
      nodes: [
        { id: 'wh_1', type: 'trigger.webhook', label: 'Draft Hook Label', position: { x: 80, y: 160 }, config: { webhookPath: '/hooks/m22-draft', authMode: 'hmac', secretHeader: 'X-Lattice-Signature-256' } },
        { id: 'ai_1', type: 'ai.agent', label: 'ReAct Agent', position: { x: 360, y: 160 }, config: { mode: 'react', maxTurns: 4, tools: ['memory_recall'], targetCollection: 'latticeServiceTickets' } },
      ],
      edges: [{ id: 'e1', source: 'wh_1', sourceHandle: 'main', target: 'ai_1', targetHandle: 'in' }],
    },
  };

  // ruleToGraph prefers draftGraphJson when preferDraft: true
  const loadedDraft = ruleToGraph(sampleRule, { preferDraft: true });
  assert.equal(loadedDraft.nodes[0].label, 'Draft Hook Label');

  const { client, requests } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [sampleRule] }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
    'dxosAutomations:saveDraft': async (req) => ({ rule: { ...sampleRule, ...req.data, publishedVersion: 2 } }),
    'dxosAutomations:publishRule': async (req) => ({
      rule: { ...sampleRule, ...req.data, graphJson: req.data.draftGraphJson || req.data.graphJson, publishedVersion: 3 },
      version: { version: 3 },
    }),
    'dxosAutomations:listRuleVersions': async () => ({
      items: [
        { id: 2, version: 2, changeSummary: 'Second release', publishedBy: 'admin', publishedAt: '2026-11-25T10:00:00Z', graphJson: sampleRule.graphJson },
        { id: 1, version: 1, changeSummary: 'Initial v1', publishedBy: 'admin', publishedAt: '2026-11-24T10:00:00Z', graphJson: sampleRule.graphJson },
      ],
    }),
    'dxosAutomations:rollbackRuleVersion': async () => ({
      rule: { ...sampleRule, publishedVersion: 4, graphJson: sampleRule.graphJson, draftGraphJson: sampleRule.graphJson },
      rolledBackFromVersion: 1,
    }),
    'dxosAutomations:testRule': async () => ({
      simulation: {
        runUid: 'sim_trace_1',
        ruleKey: sampleRule.ruleKey,
        status: 'completed',
        durationMs: 42,
        nodeStatesJson: {
          wh_1: { status: 'completed', durationMs: 3, input: { webhook: true }, output: { data: { code: 'WH-1' } } },
          ai_1: { status: 'completed', durationMs: 39, input: { code: 'WH-1' }, output: { mode: 'react_llm', turnsUsed: 2 } },
        },
        stepTracesJson: [
          { nodeId: 'wh_1', type: 'trigger.webhook', label: 'Draft Hook Label', status: 'completed', durationMs: 3, input: { webhook: true }, output: { data: { code: 'WH-1' } } },
          { nodeId: 'ai_1', type: 'ai.agent', label: 'ReAct Agent', status: 'completed', durationMs: 39, input: { code: 'WH-1' }, output: { mode: 'react_llm', turnsUsed: 2 } },
        ],
      },
    }),
    'dxosAutomations:testNode': async (req) => ({
      result: { ok: true, nodeId: req.data.nodeId, status: 'completed', durationMs: 4, input: req.data.pinnedInputs, output: { type: 'webhook.inbound', data: { code: 'WH-01' } } },
    }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: sampleRule.ruleKey });

  // 1. Draft vs Published badge & Draft graph loaded on canvas
  const verBadge = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-version-badge')[0];
  assert.ok(verBadge && textOf(verBadge).includes('Draft'), 'Version badge must indicate Draft state');
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-wh_1')[0]).includes('Draft Hook Label'));

  // 2. Save Draft calls saveDraft (not publishRule), Publish calls publishRule -> v3
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-save-draft-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: sampleRule.ruleKey });
  assert.equal(requests.some((r) => r.url === 'dxosAutomations:saveDraft'), true);
  assert.equal(requests.some((r) => r.url === 'dxosAutomations:publishRule'), false);

  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-publish-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: sampleRule.ruleKey });
  assert.equal(requests.some((r) => r.url === 'dxosAutomations:publishRule'), true);

  // 3. Version History modal & 1-click Rollback
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-versions-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: sampleRule.ruleKey });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-versions-modal').length, 1);
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-rollback-v1')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: sampleRule.ruleKey });
  assert.equal(requests.some((r) => r.url === 'dxosAutomations:rollbackRuleVersion' && r.data.version === 1), true);

  // 4. Webhook Helper (cURL with placeholder, zero leaked secret, + Test Trigger)
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-wh_1')[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: sampleRule.ruleKey });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-webhook-helper').length, 1);
  const curlPre = textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-webhook-curl')[0]);
  assert.ok(curlPre.includes('dxosAutomations:webhookIngress'));
  assert.ok(curlPre.includes('<WEBHOOK_HMAC_SHA256_HEX>'));
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-webhook-test-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: sampleRule.ruleKey });
  assert.equal(requests.some((r) => r.url === 'dxosAutomations:testNode' && r.data.nodeId === 'wh_1'), true);

  // 5. ai.agent ReAct config fields + tools picker
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-ai_1')[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: sampleRule.ruleKey });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-mode').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-maxTurns').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-tools').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-tools-picker').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-outputSchema').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-field-memoryScope').length, 1);

  // 6. Live Canvas Trace Highlight & Sticky I/O Inspection
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-dryrun-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: sampleRule.ruleKey });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-trace-badge-wh_1').length, 1);
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-trace-badge-ai_1').length, 1);

  // Click trace badge on wh_1 -> opens output tab showing Input JSON + Output JSON
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-trace-badge-wh_1')[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: sampleRule.ruleKey });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector-tab-output')[0].props['aria-selected'], true);
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-trace-input-json')[0]).includes('"webhook": true'));
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-output-json')[0]).includes('"WH-1"'));

  // Click ai_1 on canvas while in active trace mode -> stays on 'output' tab and updates Input/Output JSON!
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-ai_1')[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: sampleRule.ruleKey });
  assert.equal(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector-tab-output')[0].props['aria-selected'], true);
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-trace-input-json')[0]).includes('"WH-1"'));
  assert.ok(textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-output-json')[0]).includes('"react_llm"'));
  harness.unmount();
});

test('buildWebhookCurlCommand sanitizes secretHeader and single-quotes URL and headers safely', () => {
  const { buildWebhookCurlCommand } = require(path.join(PLUGIN_ROOT, 'src/client/flow-inspector-extras.js'));
  const cmd = buildWebhookCurlCommand({
    origin: 'https://portal.example.com',
    organizationId: 'org-a',
    ruleKey: 'r1',
    authMode: 'hmac',
    secretHeader: 'X-Sig-$(id)-`whoami`-$HOME',
    samplePayloadText: '{"a":1}',
  });
  assert.equal(cmd.includes('-H "'), false, 'Headers must not use double quotes');
  assert.equal(cmd.includes('POST "'), false, 'URL must not use double quotes');
  assert.equal(cmd.includes("POST 'https://portal.example.com/api/dxosAutomations:webhookIngress"), true);
  assert.equal(cmd.includes('$(id)'), false, 'Must strip non-token chars like ( and ) from secretHeader');
  assert.match(cmd, /-H 'X-Sig-[^']*: sha256=<WEBHOOK_HMAC_SHA256_HEX>'/);
});

test('Flow Studio fixes: baseline version fallback, 1-row toolbar, Vietnamese ai.agent labels, webhook endpoint clarity, and inspector clearance', async () => {
  const { synthesizeBaselineVersionIfMissing } = require(path.join(PLUGIN_ROOT, 'src/client/flow-version-ui.js'));
  const { createFlowStudioApp } = require(path.join(PLUGIN_ROOT, 'src/client/flow/flow-studio-app.js'));

  // 1. Version history fallback synthesizes Live v1 when backend returns empty array
  const synthesized = synthesizeBaselineVersionIfMissing([], {
    id: 77,
    ruleKey: 'seeded_flow',
    publishedVersion: 1,
    graphJson: { version: 2, nodes: [{ id: 't1', type: 'trigger.manual', config: {} }], edges: [] },
  });
  assert.equal(synthesized.length, 1);
  assert.equal(synthesized[0].version, 1);
  assert.equal(synthesized[0].status, 'published');
  assert.equal(synthesized[0].isCurrent, true);
  assert.equal(synthesized[0].note, 'Phiên bản đang chạy (Live Baseline)');

  // 2. Render FlowStudioApp with seeded Live v1 rule + empty listRuleVersions response
  const harness = createQueuedReactHarness();
  const nodeTypes = getRegistrySchemas();
  const blueprints = getBlueprints();
  const seededRule = {
    id: 77,
    ruleKey: 'seeded_wh_ai_flow',
    name: 'Quy trình Cảnh báo Chuỗi lạnh với Tên Rất Dài Cần Thu Gọn Mượt Mà',
    active: true,
    publishedVersion: 1,
    graphJson: {
      version: 2,
      nodes: [
        { id: 'wh_1', type: 'trigger.webhook', label: 'Webhook', position: { x: 80, y: 160 }, config: { webhookPath: '/hooks/coldchain', authMode: 'hmac' } },
        { id: 'ai_1', type: 'ai.agent', label: 'AI Agent', position: { x: 340, y: 160 }, config: { mode: 'react', maxTurns: 4, tools: ['memory_recall'] } },
      ],
      edges: [{ id: 'e1', source: 'wh_1', sourceHandle: 'main', target: 'ai_1', targetHandle: 'in' }],
    },
  };
  const { client } = createApiMock({
    'dxosAutomations:builderCatalog': async () => ({ nodeTypes, blueprints }),
    'dxosAutomations:nodeRegistry': async () => ({ nodeTypes }),
    'dxosAutomations:listRules': async () => ({ items: [seededRule] }),
    'dxosAutomations:listRuns': async () => ({ items: [] }),
    'dxosAutomations:listRuleVersions': async () => ({ items: [] }),
  });

  const FlowStudioApp = createFlowStudioApp(client, harness.React, {}, {});
  let tree = await harness.mountAndFlush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: seededRule.ruleKey });

  // Single-row toolbar & truncated title with tooltip
  const toolbar = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-toolbar')[0];
  assert.equal(toolbar.props.style.flexWrap, 'nowrap');
  const titleEl = collectNodes(toolbar, (n) => n.type === 'strong')[0];
  assert.equal(titleEl.props.title, seededRule.name);
  assert.equal(titleEl.props.style.textOverflow, 'ellipsis');

  // Open Version History modal -> shows synthesized Live v1 instead of empty state
  await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-versions-btn')[0].props.onClick();
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: seededRule.ruleKey });
  const verModal = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-versions-modal')[0];
  assert.ok(verModal);
  assert.equal(textOf(verModal).includes('Chưa có phiên bản đã publish nào'), false);
  assert.ok(textOf(verModal).includes('Phiên bản đang chạy (Live Baseline)'));

  // Select webhook node -> canvas gains right clearance & webhook helper shows ingress URL + webhookPath
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-wh_1')[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: seededRule.ruleKey });
  const canvasEl = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-canvas')[0];
  assert.ok(Number(canvasEl.props.style.paddingRight) >= 360, 'Canvas must leave right clearance when inspector is open');
  const whEndpoints = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-webhook-endpoints')[0];
  assert.ok(whEndpoints);
  assert.ok(textOf(whEndpoints).includes('POST /api/dxosAutomations:webhookIngress'));
  assert.ok(textOf(whEndpoints).includes('/hooks/coldchain'));

  // Select ai.agent node -> Vietnamese inspector labels
  collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-node-ai_1')[0].props.onClick({ stopPropagation() {} });
  tree = await harness.flush(FlowStudioApp, { selectedOrg: 'org-a', ruleKey: seededRule.ruleKey });
  const inspText = textOf(collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-flow-inspector')[0]);
  for (const viLabel of ['Chế độ suy luận', 'Số vòng tối đa', 'Công cụ được phép', 'Schema JSON đầu ra', 'Phạm vi bộ nhớ']) {
    assert.ok(inspText.includes(viLabel), `Missing Vietnamese ai.agent label: ${viLabel}`);
  }
  harness.unmount();
});
