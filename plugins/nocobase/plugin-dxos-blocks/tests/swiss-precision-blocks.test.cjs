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

function createMiniHooks() {
  const depsChanged = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));
  const states = [];
  const effects = [];
  const memos = [];
  const callbacks = [];
  const refs = [];
  let si = 0;
  let ei = 0;
  let mi = 0;
  let ci = 0;
  let ri = 0;
  let dirty = false;

  const React = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({
      type,
      props: props || {},
      children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false),
    }),
    useState(init) {
      const idx = si++;
      if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
      return [
        states[idx],
        (updater) => {
          states[idx] = typeof updater === 'function' ? updater(states[idx]) : updater;
          dirty = true;
        },
      ];
    },
    useEffect(fn, deps) {
      const idx = ei++;
      const prev = effects[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        effects[idx] = { fn, deps, cleanup: prev?.cleanup, pending: true };
      }
    },
    useMemo(fn, deps) {
      const idx = mi++;
      const prev = memos[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        memos[idx] = { value: fn(), deps };
      }
      return memos[idx].value;
    },
    useCallback(fn, deps) {
      const idx = ci++;
      const prev = callbacks[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        callbacks[idx] = { fn, deps };
      }
      return callbacks[idx].fn;
    },
    useRef(init) {
      const idx = ri++;
      if (!(idx in refs)) refs[idx] = { current: init };
      return refs[idx];
    },
  };

  const render = (Comp, props) => {
    let tree;
    for (let pass = 0; pass < 6; pass += 1) {
      si = 0;
      ei = 0;
      mi = 0;
      ci = 0;
      ri = 0;
      dirty = false;
      tree = Comp(props);
      for (const ef of effects) {
        if (ef && ef.pending) {
          ef.pending = false;
          if (typeof ef.cleanup === 'function') ef.cleanup();
          ef.cleanup = ef.fn();
        }
      }
      if (!dirty) break;
    }
    return tree;
  };

  const unmount = () => {
    for (const ef of effects) {
      if (ef && typeof ef.cleanup === 'function') {
        ef.cleanup();
        ef.cleanup = undefined;
      }
    }
  };

  return { React, render, unmount };
}

function resolveTree(node) {
  if (!node || typeof node !== 'object') return node;
  if (typeof node.type === 'function') return resolveTree(node.type(node.props));
  return {
    ...node,
    children: Array.isArray(node.children) ? node.children.flat(Infinity).map(resolveTree) : node.children,
  };
}

function collectNodes(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  out.push(node);
  if (Array.isArray(node.children)) {
    for (const c of node.children.flat(Infinity)) collectNodes(c, out);
  }
  return out;
}

function findByTestId(node, id) {
  return collectNodes(node).find((n) => n.props?.['data-testid'] === id) || null;
}

function textOf(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object') return '';
  return (Array.isArray(node.children) ? node.children.flat(Infinity) : []).map(textOf).join(' ');
}

function makeMockBlockModel() {
  return class MockBlockModel {
    constructor(opts = {}) {
      this.props = opts.props || {};
      this.stepParams = opts.stepParams || {};
    }
    setProps(next) { this.props = { ...this.props, ...next }; }
    getStepParams(f, s) { return this.stepParams?.[f]?.[s]; }
    static define(meta) { this.meta = meta; }
    static registerFlow(flow) { this.flows = [...(this.flows || []), flow]; }
  };
}

test('Swiss Command Strip Hero renders compact white strip with #1677ff pill/CTA and zero purple gradient', () => {
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));
  const { React, render } = createMiniHooks();
  const navigated = [];

  const models = registerDxosBlockModels(
    { useAPIClient: () => null, useUIConfigurationPermissions: () => ({ allowAll: true }) },
    React,
    {},
    { BlockModel: makeMockBlockModel() },
    { registerModels() {} },
    { router: { navigate: (p) => navigated.push(p) } },
  );

  const hero = new models.DxosPortalHeroBlockModel({
    props: {
      title: 'Cổng Điều hành Chuỗi lạnh [D]',
      subtitle: 'Giám sát thời gian thực',
      badge: 'LIVE',
      accentColor: '#6366f1',
    },
  });
  const el = hero.renderComponent();
  const tree = resolveTree(render(el.type, el.props));
  const section = findByTestId(tree, 'dxos-portal-hero-block');
  assert.ok(section);
  assert.equal(section.props.style.background, '#ffffff');
  assert.equal(section.props.style.border, '1px solid #e2e8f0');
  assert.equal(section.props.style.borderRadius, 10);
  assert.equal(section.props.style.padding, '14px 20px');
  assert.equal(section.props.style.display, 'flex');
  assert.equal(section.props.style.justifyContent, 'space-between');
  assert.equal(section.props.style.alignItems, 'center');
  assert.equal(section.props.style.gap, 16);

  const dump = JSON.stringify(section);
  assert.equal(dump.includes('linear-gradient'), false, 'Hero must not render oversized gradient box');
  assert.equal(dump.includes('#6366f1'), false, 'Hero must not render purple accent');
  assert.equal(textOf(section).includes('[D]'), false, 'Hero title must strip dev bracket tags');
  assert.ok(textOf(section).includes('Cổng Điều hành Chuỗi lạnh'));

  const buttons = collectNodes(section).filter((n) => n.type === 'button');
  assert.equal(buttons.length, 2);
  assert.equal(buttons[0].props.style.background, '#1677ff');
  assert.equal(buttons[0].props.style.color, '#ffffff');
  assert.equal(buttons[1].props.style.background, '#ffffff');
  assert.equal(buttons[1].props.style.border, '1px solid #e2e8f0');

  buttons[0].props.onClick();
  assert.deepEqual(navigated, ['/admin/lattice-workspace']);
});

test('Paper & Instruments KPI renders clean hairline cards without thick left bar, with tabular-nums and note pill', async () => {
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));
  const { React, render, unmount } = createMiniHooks();
  const navigated = [];

  const api = {
    async request(req) {
      if (req.url === 'latticeRequests:list') {
        return { data: { meta: { count: 128 }, data: [] } };
      }
      const err = new Error('Forbidden');
      err.response = { status: 403 };
      throw err;
    },
  };

  const models = registerDxosBlockModels(
    { useAPIClient: () => api, useUIConfigurationPermissions: () => ({ allowAll: true }) },
    React,
    {},
    { BlockModel: makeMockBlockModel() },
    { registerModels() {} },
    { router: { navigate: (p) => navigated.push(p) } },
  );

  const kpi = new models.DxosKpiMetricBlockModel({
    props: {
      title: 'Chỉ số Vận hành [D]',
      metricsJson: JSON.stringify([
        { label: 'Yêu cầu mua sắm', collection: 'latticeRequests', color: '#6366f1', targetPath: '/p/procurement' },
        { label: 'Đơn Logistics', collection: 'latticeOrders', color: '#10b981', targetPath: '/p/logistics' },
      ]),
    },
  });
  const el = kpi.renderComponent();
  let tree = resolveTree(render(el.type, el.props));
  await new Promise((r) => setTimeout(r, 20));
  tree = resolveTree(render(el.type, el.props));

  const root = findByTestId(tree, 'dxos-kpi-metric-block');
  assert.ok(root);
  assert.equal(textOf(root).includes('[D]'), false);

  const cards = collectNodes(root).filter((n) => n.type === 'div' && n.props?.style?.borderRadius === 10 && n.props?.style?.background === '#ffffff');
  assert.equal(cards.length, 2);
  for (const card of cards) {
    assert.equal(card.props.style.border, '1px solid #e2e8f0');
    assert.equal(card.props.style.borderLeft, undefined, 'KPI card must NOT have thick 4px borderLeft');
  }

  const countNode = collectNodes(cards[0]).find((n) => n.props?.style?.fontSize === 26);
  assert.ok(countNode, 'KPI count must render at 26px');
  assert.equal(countNode.props.style.fontVariantNumeric, 'tabular-nums');
  assert.equal(countNode.props.style.color, '#0f172a');
  assert.equal(textOf(countNode).trim(), '128');

  const labelNode = collectNodes(cards[0]).find((n) => n.props?.style?.fontSize === 12 && n.props?.style?.color === '#64748b');
  assert.ok(labelNode);

  // Soft-tint note pill on 403 card
  const notePill = collectNodes(cards[1]).find((n) => n.props?.style?.borderRadius === 999);
  assert.ok(notePill);
  assert.ok(textOf(notePill).includes('Không đủ quyền'));

  cards[0].props.onClick();
  assert.deepEqual(navigated, ['/p/procurement']);
  unmount();
});

test('Workbench & Chatter strip raw (lattice*) DB names in visible labels while keeping option.value intact', async () => {
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));
  const { createRecordChatterView, createVoucherLifecycleBar } = require(path.join(PLUGIN_ROOT, 'src/client/chatter-panel.js'));
  const { React, render, unmount } = createMiniHooks();

  const models = registerDxosBlockModels(
    { useAPIClient: () => null, useUIConfigurationPermissions: () => ({ allowAll: true }) },
    React,
    {},
    { BlockModel: makeMockBlockModel() },
    { registerModels() {} },
    {},
  );

  const wb = new models.DxosRecordWorkbenchBlockModel({
    props: { collection: 'latticeOrders', recordId: '15', showExport: true, showVoucherActions: true, showChatter: true },
  });
  const el = wb.renderComponent();
  const tree = resolveTree(render(el.type, el.props));

  const controls = findByTestId(tree, 'dxos-workbench-controls');
  assert.ok(controls);
  const refreshBtn = findByTestId(tree, 'dxos-workbench-refresh-btn');
  assert.ok(refreshBtn);
  assert.equal(refreshBtn.props['aria-label'], 'Làm mới');
  assert.equal(textOf(refreshBtn).trim(), '↻');
  assert.equal(refreshBtn.props.style.background, '#ffffff');
  assert.equal(refreshBtn.props.style.borderRadius, 8);

  const colSelect = collectNodes(controls).find((n) => n.type === 'select' && n.props['aria-label'] === 'Lọc phân hệ nghiệp vụ');
  assert.ok(colSelect);
  const options = collectNodes(colSelect).filter((n) => n.type === 'option');
  const values = options.map((o) => o.props.value);
  assert.deepEqual(values, [
    'latticeRequests',
    'latticeOrders',
    'latticeServiceTickets',
    'latticeAssets',
    'latticeIncidentCases',
    'latticeParaDocuments',
  ]);
  for (const opt of options) {
    const label = textOf(opt);
    assert.equal(/\blattice[A-Z]/.test(label), false, `Visible <option> label leaked raw DB name: ${label}`);
  }

  const chatter = findByTestId(tree, 'dxos-record-chatter');
  assert.ok(chatter);
  const chatterText = textOf(chatter);
  assert.equal(/\blatticeOrders\b/.test(chatterText), false, `Chatter header leaked raw latticeOrders: ${chatterText}`);
  assert.ok(chatterText.includes('Đơn Logistics #15'));

  const voucherBar = findByTestId(tree, 'dxos-voucher-lifecycle-bar');
  assert.ok(voucherBar);
  const voucherText = textOf(voucherBar);
  assert.equal(/\blatticeOrders\b/.test(voucherText), false, `Voucher bar header leaked raw latticeOrders: ${voucherText}`);
  assert.ok(voucherText.includes('Đơn Logistics #15'));

  // Verify standalone Chatter & Voucher bar also strip raw collection name
  const Chatter = createRecordChatterView({ useAPIClient: () => null }, React, {});
  const Bar = createVoucherLifecycleBar({ useAPIClient: () => null }, React, {});
  const cTree = resolveTree(Chatter({ targetCollection: 'latticeServiceTickets', targetRecordId: 9 }));
  assert.equal(/\blatticeServiceTickets\b/.test(textOf(cTree)), false);
  assert.ok(textOf(cTree).includes('Phiếu dịch vụ nội bộ #9'));
  const bTree = resolveTree(Bar({ targetCollection: 'latticeRequests', targetRecordId: 4 }));
  assert.equal(/\blatticeRequests\b/.test(textOf(bTree)), false);
  assert.ok(textOf(bTree).includes('Yêu cầu mua sắm #4'));
  unmount();
});

test('All block modules unify primary buttons on #1677ff, apply tabular-nums & stripDevBracketTags, and preserve 12 BlockModel contracts', async () => {
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));
  const { createWmsOpsBlockView } = require(path.join(PLUGIN_ROOT, 'src/client/wms-ops-block.js'));
  const { createBiChartBlockView } = require(path.join(PLUGIN_ROOT, 'src/client/bi-chart-block.js'));
  const { createKanbanScheduleBlockView } = require(path.join(PLUGIN_ROOT, 'src/client/kanban-schedule-block.js'));
  const { createCommandPaletteProvider } = require(path.join(PLUGIN_ROOT, 'src/client/command-palette.js'));

  const { React, render, unmount } = createMiniHooks();
  const models = registerDxosBlockModels(
    { useAPIClient: () => null, useUIConfigurationPermissions: () => ({ allowAll: true }) },
    React,
    {},
    { BlockModel: makeMockBlockModel() },
    { registerModels() {} },
    {},
  );

  // Verify all 12 BlockModel names & stepParams contracts intact
  const expectedModels = [
    'DxosPortalHeroBlockModel',
    'DxosKpiMetricBlockModel',
    'DxosContextTelemetryBlockModel',
    'DxosAiProposalBlockModel',
    'DxosWorkflowTasksBlockModel',
    'DxosParaVaultBlockModel',
    'DxosCreativeStudioBlockModel',
    'DxosRecordWorkbenchBlockModel',
    'DxosWebGisBlockModel',
    'DxosKanbanScheduleBlockModel',
    'DxosWmsOpsBlockModel',
    'DxosBiChartBlockModel',
  ];
  assert.deepEqual(Object.keys(models).sort(), expectedModels.slice().sort());

  // 1. DxosWorkflowTasksBlockModel & DxosParaVaultBlockModel
  const wfHooks = createMiniHooks();
  const wfModels = registerDxosBlockModels(
    { useAPIClient: () => null, useUIConfigurationPermissions: () => ({ allowAll: true }) },
    wfHooks.React,
    {},
    { BlockModel: makeMockBlockModel() },
    { registerModels() {} },
    {},
  );
  const wfEl = new wfModels.DxosWorkflowTasksBlockModel({ props: { title: 'Hộp việc [P]' } }).renderComponent();
  const wfTree = resolveTree(wfHooks.render(wfEl.type, wfEl.props));
  assert.equal(textOf(wfTree).includes('[P]'), false);
  assert.equal(findByTestId(wfTree, 'dxos-workflow-tasks-block').props.style.fontVariantNumeric, 'tabular-nums');
  wfHooks.unmount();

  const paraHooks = createMiniHooks();
  const paraModels = registerDxosBlockModels(
    { useAPIClient: () => null, useUIConfigurationPermissions: () => ({ allowAll: true }) },
    paraHooks.React,
    {},
    { BlockModel: makeMockBlockModel() },
    { registerModels() {} },
    {},
  );
  const paraEl = new paraModels.DxosParaVaultBlockModel({ props: { title: 'Kho P.A.R.A. [H]' } }).renderComponent();
  const paraTree = resolveTree(paraHooks.render(paraEl.type, paraEl.props));
  assert.equal(textOf(paraTree).includes('[H]'), false);
  assert.equal(JSON.stringify(paraTree).includes('#0f766e'), false, 'ParaVault must not use legacy teal #0f766e');
  const addDocBtn = collectNodes(paraTree).find((n) => n.type === 'button' && n.props?.type === 'submit');
  assert.equal(addDocBtn.props.style.background, '#1677ff');
  paraHooks.unmount();

  // 2. AiProposal with one proposed item
  const propHooks = createMiniHooks();
  const propApi = {
    async request(req) {
      if (req.url === 'dxosBlocks:proposals') {
        return { data: { data: { items: [{ id: 7, targetRecordId: 22, state: 'proposed', recommendation: 'Kiểm tra van lạnh' }] } } };
      }
      return { data: { data: {} } };
    },
  };
  const propModels = registerDxosBlockModels(
    { useAPIClient: () => propApi, useUIConfigurationPermissions: () => ({ allowAll: true }) },
    propHooks.React,
    {},
    { BlockModel: makeMockBlockModel() },
    { registerModels() {} },
    {},
  );
  const propEl = new propModels.DxosAiProposalBlockModel({ props: { title: 'Đề xuất AI [I]', targetCollection: 'latticeIncidentCases' } }).renderComponent();
  let propTree = resolveTree(propHooks.render(propEl.type, propEl.props));
  await new Promise((r) => setTimeout(r, 20));
  propTree = resolveTree(propHooks.render(propEl.type, propEl.props));
  assert.equal(textOf(propTree).includes('[I]'), false);
  assert.equal(textOf(propTree).includes('latticeIncidentCases'), false);
  assert.ok(textOf(propTree).includes('Sự cố IoT'));
  const approveBtn = findByTestId(propTree, 'dxos-proposal-approve-7');
  assert.equal(approveBtn.props.style.background, '#1677ff');
  assert.equal(JSON.stringify(propTree).includes('#0284c7'), false);
  propHooks.unmount();

  // 3. WmsOps, BiChart, KanbanSchedule
  const wmsHooks = createMiniHooks();
  const WmsView = createWmsOpsBlockView({ useAPIClient: () => null }, wmsHooks.React, {}, {});
  const wmsTree = resolveTree(wmsHooks.render(WmsView, { model: { props: { title: 'Kho FEFO [W]' } } }));
  const wmsDump = JSON.stringify(wmsTree);
  assert.equal(textOf(wmsTree).includes('[W]'), false);
  assert.equal(wmsDump.includes('#0284c7'), false);
  assert.equal(findByTestId(wmsTree, 'dxos-wms-ops-tab-fefo').props.style.background, '#1677ff');
  wmsHooks.unmount();

  const biHooks = createMiniHooks();
  const BiView = createBiChartBlockView({ useAPIClient: () => null }, biHooks.React, {}, {});
  const biTree = resolveTree(biHooks.render(BiView, { model: { props: { title: 'BI Phân tích [BI]', chartType: 'bar' } } }));
  assert.equal(textOf(biTree).includes('[BI]'), false);
  assert.equal(findByTestId(biTree, 'dxos-bi-mode-bar').props.style.background, '#1677ff');
  assert.equal(findByTestId(biTree, 'dxos-bi-chart-block').props.style.fontVariantNumeric, 'tabular-nums');
  biHooks.unmount();

  const kbHooks = createMiniHooks();
  const KbView = createKanbanScheduleBlockView({ useAPIClient: () => null }, kbHooks.React, {}, {});
  const kbTree = resolveTree(kbHooks.render(KbView, { model: { props: { title: 'Kanban [H]', collection: 'latticeOrders' } } }));
  assert.equal(textOf(kbTree).includes('[H]'), false);
  assert.equal(findByTestId(kbTree, 'dxos-view-mode-kanban').props.style.background, '#1677ff');
  const kbSelect = collectNodes(kbTree).find((n) => n.type === 'select' && n.props['aria-label'] === 'Chọn phân hệ Kanban');
  for (const opt of collectNodes(kbSelect).filter((n) => n.type === 'option')) {
    assert.equal(/\blattice[A-Z]/.test(textOf(opt)), false, `Kanban option leaked raw DB name: ${textOf(opt)}`);
  }
  kbHooks.unmount();

  // 4. CommandPalette active highlight #1677ff & border #e2e8f0
  const cpReact = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (init) => {
      const v = typeof init === 'function' ? init() : init;
      if (v === false) return [true, () => {}];
      return [v, () => {}];
    },
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
  };
  const Palette = createCommandPaletteProvider({ useAPIClient: () => null, useCurrentUserContext: () => null }, cpReact, {}, {});
  const cpTree = resolveTree(Palette({ children: null }));
  const cpDialog = findByTestId(cpTree, 'dxos-command-palette');
  assert.ok(cpDialog);
  const cpActiveOpt = collectNodes(cpDialog).find((n) => n.props?.role === 'option' && n.props?.['aria-selected'] === true);
  assert.ok(cpActiveOpt);
  assert.equal(cpActiveOpt.props.style.color, '#1677ff');
  // 5. CreativeStudioBlock unifies primary button on #1677ff & strips bracket tags
  const csHooks = createMiniHooks();
  const csModels = registerDxosBlockModels(
    { useAPIClient: () => null, useUIConfigurationPermissions: () => ({ allowAll: true }) },
    csHooks.React,
    {},
    { BlockModel: makeMockBlockModel() },
    { registerModels() {} },
    {},
  );
  const csEl = new csModels.DxosCreativeStudioBlockModel({
    props: {
      title: 'Buồng Điều hành [AI]',
      blueprintJson: JSON.stringify({
        theme: 'industrial-cockpit',
        columns: 2,
        queries: [],
        widgets: [
          { type: 'quick-actions', title: 'Tác vụ nhanh', buttons: [{ label: 'Mở kho', kind: 'navigate', targetPath: '/p/logistics', primary: true }] },
        ],
      }),
    },
  }).renderComponent();
  const csTree = resolveTree(csHooks.render(csEl.type, csEl.props));
  assert.equal(textOf(csTree).includes('[AI]'), false);
  const csPrimaryBtn = collectNodes(csTree).find((n) => n.type === 'button' && textOf(n).includes('Mở kho'));
  assert.equal(csPrimaryBtn.props.style.background, '#1677ff');
  csHooks.unmount();

  unmount();
});

test('Obsidian Dark Telemetry styling applies to ContextTelemetryBlock and WebGisBlock while preserving all testids', async () => {
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));
  const { createWebGisBlockView } = require(path.join(PLUGIN_ROOT, 'src/client/webgis-block.js'));

  // 1. DxosContextTelemetryBlockModel
  const ctxHooks = createMiniHooks();
  const ctxApi = {
    async request(req) {
      if (req.url === 'dxosBlocks:contextTelemetry') {
        return {
          data: {
            data: {
              brokerStatus: 'online',
              asset: { id: 1, code: 'COLD-01', name: 'Kho Cần Thơ', entityId: 'urn:ngsi-ld:Asset:org-a:native:1' },
              telemetry: { temperatureC: { value: -18.4 }, humidityPct: { value: 85 } },
              syncSummary: { delivered: 12, pending: 0, failed: 0 },
            },
          },
        };
      }
      return { data: { data: {} } };
    },
  };
  const models = registerDxosBlockModels(
    { useAPIClient: () => ctxApi, useUIConfigurationPermissions: () => ({ allowAll: true }) },
    ctxHooks.React,
    {},
    { BlockModel: makeMockBlockModel() },
    { registerModels() {} },
    {},
  );
  const ctxEl = new models.DxosContextTelemetryBlockModel({
    props: { title: 'Ngữ cảnh Cảm biến [D]', warningThreshold: '80' },
  }).renderComponent();
  let ctxTree = resolveTree(ctxHooks.render(ctxEl.type, ctxEl.props));
  await new Promise((r) => setTimeout(r, 20));
  ctxTree = resolveTree(ctxHooks.render(ctxEl.type, ctxEl.props));

  const ctxRoot = findByTestId(ctxTree, 'dxos-context-telemetry-block');
  assert.ok(ctxRoot);
  assert.equal(ctxRoot.props.className, 'ldx-obsidian-panel');
  assert.equal(ctxRoot.props.style.background, '#0b1120');
  assert.equal(ctxRoot.props.style.border, '1px solid #1e293b');
  assert.equal(ctxRoot.props.style.borderRadius, 12);
  assert.equal(ctxRoot.props.style.color, '#f8fafc');
  assert.equal(textOf(ctxRoot).includes('[D]'), false);

  const ctxDump = JSON.stringify(ctxRoot);
  assert.ok(ctxDump.includes('#111827'), 'ContextTelemetry must render dark sub-cards #111827');
  assert.ok(ctxDump.includes('#38bdf8'), 'Normal sensor readout must use cyan #38bdf8');
  assert.ok(ctxDump.includes('#fbbf24'), 'Warning sensor readout (>80) must use amber #fbbf24');
  assert.ok(ctxDump.includes('tabular-nums'));
  ctxHooks.unmount();

  // 2. DxosWebGisBlockView
  const gisHooks = createMiniHooks();
  const gisApi = {
    async request(req) {
      if (req.url === 'latticeAssets:list') {
        return { data: { data: [{ id: 12, code: 'COLD-CT-01', name: 'Kho lạnh Cần Thơ', kind: 'cold_room', status: 'active', organizationId: 'org-a', temperatureC: -18.2, targetTempC: -18 }] } };
      }
      if (req.url === 'latticeLocations:list' || req.url === 'latticeIncidentCases:list') {
        return { data: { data: [] } };
      }
      if (req.url === 'dxosBlocks:twinShadow') {
        return { data: { data: { shadow: { assetId: 12, commandStatus: 'synced', desiredJson: { targetTempC: -18 }, reportedJson: { targetTempC: -18.2 } } } } };
      }
      return { data: { data: {} } };
    },
  };
  const GisView = createWebGisBlockView({ useAPIClient: () => gisApi }, gisHooks.React, {}, {});
  let gisTree = resolveTree(gisHooks.render(GisView, { model: { props: { title: 'Bản đồ WebGIS [D]', showTwinOverlay: true } } }));
  await new Promise((r) => setTimeout(r, 20));
  gisTree = resolveTree(gisHooks.render(GisView, { model: { props: { title: 'Bản đồ WebGIS [D]', showTwinOverlay: true } } }));

  const gisRoot = findByTestId(gisTree, 'dxos-webgis-block');
  assert.ok(gisRoot);
  assert.equal(gisRoot.props.className, 'ldx-obsidian-panel');
  assert.equal(gisRoot.props.style.background, '#0b1120');
  assert.equal(gisRoot.props.style.border, '1px solid #1e293b');
  assert.equal(gisRoot.props.style.color, '#f8fafc');
  assert.equal(gisRoot.props.style.paddingBottom, 56);
  assert.equal(textOf(gisRoot).includes('[D]'), false);

  assert.ok(findByTestId(gisRoot, 'dxos-webgis-svg-fallback'));
  const detailPanel = findByTestId(gisRoot, 'dxos-webgis-detail-panel');
  assert.ok(detailPanel);
  assert.equal(detailPanel.props.style.background, '#111827');
  assert.equal(detailPanel.props.style.border, '1px solid #1e293b');
  assert.equal(findByTestId(gisRoot, 'dxos-webgis-filter-all').props.style.background, '#1677ff');
  assert.equal(findByTestId(gisRoot, 'dxos-webgis-open-twin-drawer-btn').props.style.background, '#1677ff');
  gisHooks.unmount();
});

test('M4: Hero omits redundant "Xem tất cả ứng dụng", secondary refresh uses compact ↻, and Workbench consolidates export menu', async () => {
  const { registerDxosBlockModels } = require(path.join(PLUGIN_ROOT, 'src/client/block-models.js'));
  const { createKanbanScheduleBlockView } = require(path.join(PLUGIN_ROOT, 'src/client/kanban-schedule-block.js'));

  // 1. Hero omits "Xem tất cả ứng dụng" when Topbar Portal Switcher is present, keeps "Báo cáo điều hành"
  const origDoc = global.document;
  try {
    global.document = {
      querySelector: (sel) => (String(sel).includes('.nb-portal-switcher') ? { tagName: 'BUTTON' } : null),
    };
    const heroHooks = createMiniHooks();
    const models = registerDxosBlockModels(
      { useAPIClient: () => null, useUIConfigurationPermissions: () => ({ allowAll: true }) },
      heroHooks.React,
      {},
      { BlockModel: makeMockBlockModel() },
      { registerModels() {} },
      {},
    );
    const hero = new models.DxosPortalHeroBlockModel({
      props: {
        title: 'Cổng Logistics',
        actionsJson: JSON.stringify([
          { label: 'Xem tất cả ứng dụng', path: '/admin/lattice-workspace?view=apps' },
          { label: 'Báo cáo điều hành', path: '/p/logistics/reports', primary: true },
          { label: 'Điều phối kho lạnh', path: '/p/logistics/cold' },
        ]),
      },
    });
    const el = hero.renderComponent();
    const tree = resolveTree(heroHooks.render(el.type, el.props));
    const btns = collectNodes(tree).filter((n) => n.type === 'button');
    assert.deepEqual(btns.map((b) => textOf(b).trim()), ['Báo cáo điều hành', 'Điều phối kho lạnh']);
    heroHooks.unmount();
  } finally {
    global.document = origDoc;
  }

  // 2. KanbanScheduleBlock renders compact icon-only refresh button (↻, aria-label="Làm mới")
  const kbHooks = createMiniHooks();
  const KbView = createKanbanScheduleBlockView({ useAPIClient: () => null }, kbHooks.React, {}, {});
  const kbTree = resolveTree(kbHooks.render(KbView, { model: { props: { title: 'Kanban' } } }));
  const kbRefresh = findByTestId(kbTree, 'dxos-kanban-refresh-btn');
  assert.ok(kbRefresh);
  assert.equal(kbRefresh.props['aria-label'], 'Làm mới');
  assert.equal(kbRefresh.props.title, 'Làm mới');
  assert.equal(textOf(kbRefresh).trim(), '↻');
  kbHooks.unmount();

  // 3. RecordWorkbench consolidates 3 export buttons into "Xuất báo cáo ▾" popover
  const exportCalls = [];
  const wbHooks = createMiniHooks();
  const wbApi = {
    async request(req) {
      if (req.url === 'dxosBlocks:exportReport') {
        exportCalls.push(req.data);
        return { data: { data: { filename: `orders.${req.data.format}`, rowCount: 2, contentBase64: '' } } };
      }
      return { data: { data: [] } };
    },
  };
  const wbModels = registerDxosBlockModels(
    { useAPIClient: () => wbApi, useUIConfigurationPermissions: () => ({ allowAll: true }) },
    wbHooks.React,
    {},
    { BlockModel: makeMockBlockModel() },
    { registerModels() {} },
    {},
  );
  const wb = new wbModels.DxosRecordWorkbenchBlockModel({
    props: { collection: 'latticeOrders', recordId: '5', showExport: true },
  });
  const wbEl = wb.renderComponent();
  let wbTree = resolveTree(wbHooks.render(wbEl.type, wbEl.props));
  const exportBarClosed = findByTestId(wbTree, 'dxos-workbench-export-bar');
  assert.ok(exportBarClosed);
  const closedBtns = collectNodes(exportBarClosed).filter((n) => n.type === 'button');
  assert.equal(closedBtns.length, 1);
  assert.equal(closedBtns[0].props['data-testid'], 'dxos-workbench-export-menu-btn');
  assert.ok(textOf(closedBtns[0]).includes('Xuất báo cáo'));
  assert.equal(findByTestId(wbTree, 'dxos-workbench-export-menu'), null);

  // Open menu -> shows Xu?t CSV, Xu?t XLSX, Xu?t PDF
  closedBtns[0].props.onClick();
  wbTree = resolveTree(wbHooks.render(wbEl.type, wbEl.props));
  const menu = findByTestId(wbTree, 'dxos-workbench-export-menu');
  assert.ok(menu);
  const menuItems = collectNodes(menu).filter((n) => n.type === 'button');
  assert.deepEqual(menuItems.map((b) => textOf(b).trim()), ['Xuất CSV', 'Xuất XLSX', 'Xuất PDF']);
  await menuItems[1].props.onClick();
  assert.equal(exportCalls.length, 1);
  assert.equal(exportCalls[0].format, 'xlsx');
  wbHooks.unmount();
});
