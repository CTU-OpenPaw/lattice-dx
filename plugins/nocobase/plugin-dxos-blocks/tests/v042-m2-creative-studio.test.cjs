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
  let si = 0;
  let ei = 0;
  let mi = 0;
  let ci = 0;

  const React = {
    Fragment: 'Fragment',
    createElement(type, props, ...children) {
      return {
        type,
        props: props || {},
        children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false),
      };
    },
    useState(init) {
      const idx = si++;
      if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
      const setState = (val) => {
        states[idx] = typeof val === 'function' ? val(states[idx]) : val;
      };
      return [states[idx], setState];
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
  };

  function render(Comp, props) {
    si = 0; ei = 0; mi = 0; ci = 0;
    const out = Comp(props);
    for (const eff of effects) {
      if (eff && eff.pending) {
        eff.pending = false;
        if (typeof eff.cleanup === 'function') eff.cleanup();
        eff.cleanup = eff.fn();
      }
    }
    return out;
  }

  return { React, render };
}

function textOf(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object') return '';
  if (typeof node.type === 'function') return textOf(node.type({ ...(node.props || {}), children: node.children }));
  return (node.children || []).map(textOf).join(' ');
}

test('RED Defect #6 (Client): CreativeStudio distribution-bars queries dxosBlocks:aggregateQuery for full-collection counts (>50) and falls back cleanly on error', async () => {
  const { createCreativeStudioView } = require(path.join(PLUGIN_ROOT, 'src/client/creative-studio-block.js'));
  const hooks = createMiniHooks();
  const calls = [];
  let failAgg = false;

  const api = {
    async request(req) {
      calls.push(req);
      if (req.url === 'latticeCustomWarranties:list') {
        const rows = Array.from({ length: 15 }, (_, i) => ({ id: i + 1, status: 'open' }));
        return { data: { data: rows, meta: { count: 120 } } };
      }
      if (req.url === 'dxosBlocks:aggregateQuery') {
        if (failAgg) throw new Error('Aggregate unavailable');
        return {
          data: {
            data: {
              ok: true,
              series: [
                { key: 'open', label: 'open', count: 75, value: 75 },
                { key: 'closed', label: 'closed', count: 45, value: 45 },
              ],
            },
          },
        };
      }
      return { data: { data: [] } };
    },
  };

  const View = createCreativeStudioView({ useAPIClient: () => api }, hooks.React, {}, {});
  const blueprintJson = JSON.stringify({
    title: 'Phân bổ bảo hành thử',
    queries: [{ id: 'primary', collection: 'latticeCustomWarranties', limit: 15 }],
    widgets: [
      { type: 'distribution-bars', title: 'Phân bổ theo trạng thái', queryId: 'primary', field: 'status' },
    ],
  });

  hooks.render(View, { model: { props: { blueprintJson } } });
  await new Promise((r) => setTimeout(r, 25));
  const tree = hooks.render(View, { model: { props: { blueprintJson } } });
  const dump = textOf(tree);

  assert.equal(calls.some((c) => c.url === 'dxosBlocks:aggregateQuery' && c.data?.collection === 'latticeCustomWarranties' && c.data?.groupBy === 'status'), true);
  assert.ok(dump.includes('75'), `Expected full-collection count 75 from aggregateQuery, got: ${dump}`);
  assert.ok(dump.includes('45'), `Expected full-collection count 45 from aggregateQuery, got: ${dump}`);
  assert.ok(dump.includes('Phân bổ bảo hành thử'), `Expected verbatim title with "thử", got: ${dump}`);

  // Fallback path when aggregateQuery rejects: no crash and no query error banner
  failAgg = true;
  const hooksFallback = createMiniHooks();
  const ViewFallback = createCreativeStudioView({ useAPIClient: () => api }, hooksFallback.React, {}, {});
  hooksFallback.render(ViewFallback, { model: { props: { blueprintJson } } });
  await new Promise((r) => setTimeout(r, 25));
  const fallbackTree = hooksFallback.render(ViewFallback, { model: { props: { blueprintJson } } });
  const fallbackDump = textOf(fallbackTree);
  assert.ok(fallbackDump.includes('15'), `Expected evaluateQueryStats fallback count 15, got: ${fallbackDump}`);
  assert.equal(fallbackDump.includes('Lỗi truy vấn nguồn dữ liệu'), false);
});

test('RED D6.4 (Client): CreativeStudio isolates query.id = "toString" and "__proto__" without Object.prototype collision', async () => {
  const { createCreativeStudioView } = require(path.join(PLUGIN_ROOT, 'src/client/creative-studio-block.js'));
  const hooks = createMiniHooks();
  const api = {
    async request(req) {
      if (req.url === 'latticeOrders:list') {
        return { data: { data: [{ id: 1, status: 'open' }], meta: { count: 7 } } };
      }
      return { data: { data: [] } };
    },
  };
  const View = createCreativeStudioView({ useAPIClient: () => api }, hooks.React, {}, {});
  const blueprintJson = JSON.stringify({
    title: 'An toàn Prototype',
    queries: [
      { id: 'toString', collection: 'latticeOrders', limit: 10 },
      { id: '__proto__', collection: 'latticeOrders', limit: 10 },
    ],
    widgets: [
      { type: 'gauge', title: 'Đếm toString', queryId: 'toString', metric: 'count' },
      { type: 'gauge', title: 'Đếm __proto__', queryId: '__proto__', metric: 'count' },
    ],
  });

  hooks.render(View, { model: { props: { blueprintJson } } });
  await new Promise((r) => setTimeout(r, 25));
  const tree = hooks.render(View, { model: { props: { blueprintJson } } });
  const dump = textOf(tree);
  assert.equal(dump.includes('Lỗi nguồn'), false, 'toString / __proto__ query.id must NOT collide with Object.prototype');
  assert.ok(dump.includes('7'), `Expected count 7 rendered safely, got: ${dump}`);
});
