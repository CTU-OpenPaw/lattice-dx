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
const Module = require('node:module');
const path = require('node:path');

const origLoad = Module._load;
Module._load = function mockedNocobaseLoad(req, parent, isMain) {
  if (req === '@nocobase/server') return { Plugin: class {}, Migration: class {} };
  if (req === '@nocobase/database') return { defineCollection: (def) => def };
  return origLoad.call(this, req, parent, isMain);
};

let schemaMod;
let validatorMod;
let registryMod;
let executorMod;
let automationMod;
let conditionMod;
let controlMod;
let vaultMod;

try {
  schemaMod = require('../src/server/flow/schema');
  validatorMod = require('../src/server/flow/validator');
  registryMod = require('../src/server/flow/registry');
  executorMod = require('../src/server/flow/executor');
  automationMod = require('../src/server/automation-engine');
  conditionMod = require('../src/server/flow/condition');
  controlMod = require('../src/server/flow/nodes/control');
  vaultMod = require('../../plugin-lattice-foundation/src/server/connector-vault');
} finally {
  Module._load = origLoad;
}

function makeInMemoryDb(seed = {}) {
  const store = {};
  const seq = {};
  for (const [col, rows] of Object.entries(seed)) {
    store[col] = rows.map((r, i) => ({ id: r.id ?? i + 1, ...structuredClone(r) }));
    seq[col] = store[col].length + 1;
  }
  const matchRow = (row, filter = {}) => Object.entries(filter).every(([k, v]) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if ('$in' in v) return Array.isArray(v.$in) && v.$in.includes(row[k]);
      if ('$ne' in v) return row[k] !== v.$ne;
    }
    return row[k] === v;
  });
  return {
    store,
    sequelize: { getDialect: () => 'sqlite', transaction: async (fn) => fn({ id: 'tx-r3' }) },
    getRepository(name) {
      if (!store[name]) {
        store[name] = [];
        seq[name] = 1;
      }
      return {
        find: async ({ filter = {}, limit = 200, offset = 0 } = {}) => store[name].filter((r) => matchRow(r, filter)).slice(offset, offset + limit).map((r) => ({ ...r })),
        findOne: async ({ filter = {}, filterByTk } = {}) => {
          const eff = filterByTk !== undefined ? { id: filterByTk, ...filter } : filter;
          const hit = store[name].find((r) => matchRow(r, eff));
          return hit ? { ...hit } : null;
        },
        count: async ({ filter = {} } = {}) => store[name].filter((r) => matchRow(r, filter)).length,
        create: async ({ values }) => {
          const row = { id: values.id ?? seq[name]++, createdAt: new Date(), updatedAt: new Date(), ...structuredClone(values) };
          store[name].push(row);
          return { ...row };
        },
        update: async ({ filter = {}, filterByTk, values }) => {
          const eff = filterByTk !== undefined ? { id: filterByTk, ...filter } : filter;
          let count = 0;
          for (const row of store[name]) {
            if (matchRow(row, eff)) {
              Object.assign(row, structuredClone(values), { updatedAt: new Date() });
              count += 1;
            }
          }
          return [count];
        },
      };
    },
  };
}

function makeCtx(userId, role, params = {}) {
  return {
    method: 'POST',
    state: { currentUser: { id: userId, username: `user-${userId}` }, currentRole: role, currentRoles: [role] },
    action: { params },
  };
}

test('R3 control.if: canonicalizes { left, operator, right } and {{...}} wrappers across schema, validator, and control.if', async () => {
  const reg = registryMod.createDefaultRegistry();
  const ifNode = reg.getNodeType('control.if');

  // Exact Scenario (g) failure shape
  const rawCondition = { left: '{{data.status}}', operator: 'notEquals', right: 'cancelled' };
  const canon = conditionMod.canonicalizeCondition(rawCondition);
  assert.deepEqual(canon, { field: 'data.status', op: 'ne', value: 'cancelled' });

  const openRes = await ifNode.execute({
    config: { condition: rawCondition },
    context: { data: { status: 'open' } },
  });
  assert.equal(openRes.nextPort, 'true');
  assert.equal(openRes.output.matched, true);

  const cancelledRes = await ifNode.execute({
    config: { condition: rawCondition },
    context: { data: { status: 'cancelled' } },
  });
  assert.equal(cancelledRes.nextPort, 'false');
  assert.equal(cancelledRes.output.matched, false);

  // normalizeGraph canonicalizes control.if condition
  const normGraph = schemaMod.normalizeGraph({
    nodes: [
      { id: 't1', type: 'trigger.event', config: { eventType: 'order.updated' } },
      { id: 'if_1', type: 'control.if', config: { condition: rawCondition } },
    ],
    edges: [{ id: 'e1', source: 't1', sourceHandle: 'main', target: 'if_1', targetHandle: 'in' }],
  });
  assert.deepEqual(normGraph.nodes[1].config.condition, { field: 'data.status', op: 'ne', value: 'cancelled' });

  // Comprehensive operator alias matrix + interpolated RHS + nested $and/$or
  const aliasCases = [
    [{ left: '{{ data.status }}', operator: 'equals', right: 'approved' }, { status: 'approved' }, 'true', 'eq'],
    [{ left: 'data.status', operator: '===', right: 'approved' }, { status: 'approved' }, 'true', 'eq'],
    [{ left: '{{data.status}}', operator: '!==', right: 'cancelled' }, { status: 'open' }, 'true', 'ne'],
    [{ left: '{{data.amount}}', operator: 'greaterThan', right: 100 }, { amount: 150 }, 'true', 'gt'],
    [{ left: '{{data.amount}}', operator: 'greaterThanOrEqual', right: 150 }, { amount: 150 }, 'true', 'gte'],
    [{ left: '{{data.amount}}', operator: 'lessThan', right: 200 }, { amount: 150 }, 'true', 'lt'],
    [{ left: '{{data.amount}}', operator: 'lessThanOrEqual', right: 150 }, { amount: 150 }, 'true', 'lte'],
    [{ left: '{{data.tag}}', operator: 'not_in', right: ['spam', 'test'] }, { tag: 'prod' }, 'true', 'nin'],
    [{ left: '{{data.note}}', operator: 'includes', right: 'urgent' }, { note: 'urgent shipment' }, 'true', 'contains'],
    [{ left: '{{data.ref}}', operator: 'isDefined' }, { ref: 'ORD-1' }, 'true', 'exists'],
    [{ left: '{{data.status}}', operator: 'notEquals', right: '{{data.blocked}}' }, { status: 'open', blocked: 'cancelled' }, 'true', 'ne'],
  ];
  for (const [cond, data, expectedPort, expectedOp] of aliasCases) {
    assert.equal(conditionMod.canonicalizeCondition(cond).op, expectedOp);
    const res = await ifNode.execute({ config: { condition: cond }, context: { data } });
    assert.equal(res.nextPort, expectedPort, `Expected ${expectedPort} for ${JSON.stringify(cond)}`);
  }

  const nestedRes = await ifNode.execute({
    config: {
      condition: {
        $and: [
          { left: '{{data.status}}', operator: 'notEquals', right: 'cancelled' },
          { $or: [{ left: '{{data.priority}}', operator: 'equals', right: 'high' }, { left: '{{data.amount}}', operator: 'greater_than', right: 500 }] },
        ],
      },
    },
    context: { data: { status: 'open', priority: 'normal', amount: 800 } },
  });
  assert.equal(nestedRes.nextPort, 'true');
});

test('R3 control.if: rejects unknown operators and unsafe templates explicitly instead of silently returning false', async () => {
  const reg = registryMod.createDefaultRegistry();
  const ifNode = reg.getNodeType('control.if');

  for (const badCond of [
    { left: '{{data.status}}', operator: 'bogusOp', right: 'x' },
    { field: 'data.status', op: 'regexMatch', value: '^open' },
    { field: 'data.status', op: '', value: 'open' },
    { 'data.status': { $startsWith: 'open' } },
  ]) {
    const fRes = validatorMod.validateFilterStructure(badCond, 'condition');
    assert.equal(fRes.ok, false, `Expected validateFilterStructure failure for ${JSON.stringify(badCond)}`);
    assert.equal(fRes.code, 'INVALID_FILTER_OPERATOR');

    const gRes = validatorMod.validateFlowGraph({
      nodes: [
        { id: 't1', type: 'trigger.manual', config: {} },
        { id: 'if_1', type: 'control.if', config: { condition: badCond } },
      ],
      edges: [{ id: 'e1', source: 't1', sourceHandle: 'main', target: 'if_1', targetHandle: 'in' }],
    }, { nodeRegistry: reg });
    assert.equal(gRes.ok, false);
    assert.ok(gRes.errors.some((e) => e.code === 'INVALID_FILTER_OPERATOR'));

    await assert.rejects(
      () => ifNode.execute({ config: { condition: badCond }, context: { data: { status: 'open' } } }),
      (err) => err.code === 'INVALID_FILTER_OPERATOR' && err.status === 400,
    );
  }

  // Unsafe template expression in left still rejected with UNSAFE_TEMPLATE_EXPRESSION
  const unsafeRes = validatorMod.validateFilterStructure({ left: '{{1+1}}', operator: 'equals', right: 2 }, 'condition');
  assert.equal(unsafeRes.ok, false);
  assert.equal(unsafeRes.code, 'UNSAFE_TEMPLATE_EXPRESSION');
});

test('R3 end-to-end dxosAutomations: nodeRegistry -> saveDraft -> testRule (sampleEvent/payload) -> publishRule -> runNow with control.if + integration.http', async () => {
  const prevMaster = process.env.DX_VAULT_MASTER_KEY;
  process.env.DX_VAULT_MASTER_KEY = 'r3-flow-control-if-test-master-key-32b!';
  try {
    const db = makeInMemoryDb({
      latticeEmployees: [{ id: 10, userId: 20, organizationId: 'org-a', active: true }],
      rolesUsers: [{ userId: 20, roleName: 'ldx_admin' }],
      latticeConnectors: [
        {
          id: 1,
          organizationId: 'org-a',
          connectorKey: 'partner-hook',
          name: 'Partner Hook',
          connectorType: 'http_api',
          baseUrl: 'https://partner.example.com/api',
          authType: 'bearer',
          secretsEncrypted: vaultMod.encryptVaultSecrets({ token: 'tok-secret-r3' }),
          active: true,
        },
      ],
    });

    const fetchCalls = [];
    const actions = automationMod.createDxosAutomationsActions(db, {
      connectorVault: vaultMod,
      fetchImpl: async (url, init) => {
        fetchCalls.push({ url, method: init.method, body: JSON.parse(init.body) });
        return { ok: true, status: 200, text: async () => JSON.stringify({ accepted: true }) };
      },
      lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
    });

    // 1. nodeRegistry exposes control.if and integration.http
    const regCtx = makeCtx(20, 'ldx_admin', {});
    await actions.nodeRegistry(regCtx, async () => {});
    const nodeTypes = regCtx.body.nodeTypes.map((n) => n.type);
    assert.ok(nodeTypes.includes('control.if'));
    assert.ok(nodeTypes.includes('integration.http'));

    // 2. saveDraft rejects unknown operator explicitly
    await assert.rejects(
      () => actions.saveDraft(makeCtx(20, 'ldx_admin', {
        ruleKey: 'bottest_bad_op',
        draftGraphJson: {
          nodes: [
            { id: 't1', type: 'trigger.event', config: { eventType: 'order.updated' } },
            { id: 'if_1', type: 'control.if', config: { condition: { left: '{{data.status}}', operator: 'notLike', right: 'cancelled' } } },
          ],
          edges: [{ id: 'e1', source: 't1', sourceHandle: 'main', target: 'if_1', targetHandle: 'in' }],
        },
      }), async () => {}),
      (err) => err.code === 'INVALID_FILTER_OPERATOR' && err.status === 400,
    );

    // 3. saveDraft with { left, operator: 'notEquals', right } canonicalizes and saves cleanly
    const draftCtx = makeCtx(20, 'ldx_admin', {
      ruleKey: 'bottest_flow_iter',
      name: 'Order Status Check Flow',
      draftGraphJson: {
        nodes: [
          { id: 't1', type: 'trigger.event', config: { eventType: 'order.updated' } },
          { id: 'if_1', type: 'control.if', config: { condition: { left: '{{data.status}}', operator: 'notEquals', right: 'cancelled' } } },
          { id: 'http_1', type: 'integration.http', config: { connectorKey: 'partner-hook', method: 'POST', path: '/events', body: { orderId: '{{data.id}}', status: '{{data.status}}' } } },
        ],
        edges: [
          { id: 'e1', source: 't1', sourceHandle: 'main', target: 'if_1', targetHandle: 'in' },
          { id: 'e2', source: 'if_1', sourceHandle: 'true', target: 'http_1', targetHandle: 'in' },
        ],
      },
    });
    await actions.saveDraft(draftCtx, async () => {});
    assert.deepEqual(draftCtx.body.rule.draftGraphJson.nodes[1].config.condition, { field: 'data.status', op: 'ne', value: 'cancelled' });

    // 4. testRule works on unpublished draft with flat sampleEvent (including id!) AND with payload
    const simOpenCtx = makeCtx(20, 'ldx_admin', {
      ruleKey: 'bottest_flow_iter',
      sampleEvent: { id: 101, status: 'open' },
    });
    await actions.testRule(simOpenCtx, async () => {});
    assert.equal(simOpenCtx.body.simulation.status, 'completed');
    assert.equal(simOpenCtx.body.simulation.nodeStatesJson.if_1.nextPort, 'true');
    assert.equal(simOpenCtx.body.simulation.nodeStatesJson.http_1.status, 'completed');
    assert.equal(simOpenCtx.body.simulation.nodeStatesJson.http_1.output.simulated, true);
    assert.equal(fetchCalls.length, 0, 'dryRun testRule must not perform live fetch');

    const simCancelCtx = makeCtx(20, 'ldx_admin', {
      ruleKey: 'bottest_flow_iter',
      payload: { status: 'cancelled' },
    });
    await actions.testRule(simCancelCtx, async () => {});
    assert.equal(simCancelCtx.body.simulation.nodeStatesJson.if_1.nextPort, 'false');
    assert.equal(simCancelCtx.body.simulation.nodeStatesJson.http_1.status, 'skipped');

    // 5. publishRule + runNow executes live integration.http only when status !== cancelled
    await actions.publishRule(makeCtx(20, 'ldx_admin', { ruleKey: 'bottest_flow_iter' }), async () => {});
    const runCtx = makeCtx(20, 'ldx_admin', {
      ruleKey: 'bottest_flow_iter',
      sampleEvent: { id: 202, status: 'approved' },
    });
    await actions.runNow(runCtx, async () => {});
    assert.equal(runCtx.body.run.status, 'completed');
    assert.equal(runCtx.body.run.nodeStatesJson.if_1.nextPort, 'true');
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, 'https://partner.example.com/api/events');
    assert.deepEqual(fetchCalls[0].body, { orderId: 202, status: 'approved' });
  } finally {
    if (prevMaster === undefined) delete process.env.DX_VAULT_MASTER_KEY;
    else process.env.DX_VAULT_MASTER_KEY = prevMaster;
  }
});

test('R3 Gate 2 Challenger regressions: nested/dotted __proto__, unsafe globals & RHS templates, null/empty numeric coercion, and non-$ ops / empty compound arrays', async () => {
  const { validateAndCanonicalizeCondition } = conditionMod;
  const { hasUnsafeTemplateSyntax, validateFilterStructure } = validatorMod;
  const reg = registryMod.createDefaultRegistry();
  const ifNode = reg.getNodeType('control.if');

  // Bug 1: Nested & dotted __proto__ / constructor / prototype keys
  const protoPayload = JSON.parse('{"__proto__":{"polluted":true}}');
  for (const badProto of [
    { status: protoPayload },
    { field: 'data.status', op: 'eq', value: protoPayload },
    { field: 'data.status', op: 'in', value: [protoPayload] },
    { 'data.__proto__.x': 1 },
    { 'data.constructor.prototype': 1 },
  ]) {
    const cRes = validateAndCanonicalizeCondition(badProto, 'condition');
    assert.equal(cRes.ok, false, `Expected condition rejection for ${JSON.stringify(badProto)}`);
    assert.equal(cRes.code, 'UNSAFE_TEMPLATE_EXPRESSION');
    const vRes = validateFilterStructure(badProto, 'filterJson');
    assert.equal(vRes.ok, false);
    assert.equal(vRes.code, 'UNSAFE_TEMPLATE_EXPRESSION');
  }

  // Bug 2: Unsafe runtime globals & unchecked RHS templates
  for (const unsafeStr of ['{{process.env.SECRET}}', '{{globalThis.process.env}}', '{{global.process}}', "{{require('fs')}}", '{{Buffer.from}}']) {
    assert.equal(hasUnsafeTemplateSyntax(unsafeStr), true, `Expected hasUnsafeTemplateSyntax=true for ${unsafeStr}`);
  }
  for (const badTplCond of [
    { left: '{{process.env.SECRET}}', operator: 'eq', right: '1' },
    { left: '{{globalThis.process.env}}', operator: 'eq', right: '1' },
    { left: '{{data.x}}', operator: 'eq', right: "{{require('fs')}}" },
    { left: '{{data.x}}', operator: 'eq', right: '{{process.env.SECRET}}' },
  ]) {
    const cRes = validateAndCanonicalizeCondition(badTplCond, 'condition');
    assert.equal(cRes.ok, false, `Expected template rejection for ${JSON.stringify(badTplCond)}`);
    assert.equal(cRes.code, 'UNSAFE_TEMPLATE_EXPRESSION');
  }
  assert.throws(
    () => automationMod.validateRulePayload({
      ruleKey: 'r3_test_tpl',
      name: 'Test Rule',
      triggerEventType: 'iot.alert',
      actionsJson: [{ type: 'call_connector', connectorKey: 'c', path: '/p', body: { secret: '{{process.env.SECRET}}' } }],
      conditionJson: { left: '{{process.env.SECRET}}', operator: 'eq', right: '1' },
    }),
    (err) => err.code === 'UNSAFE_TEMPLATE_EXPRESSION' && err.status === 400,
  );
  assert.throws(
    () => automationMod.validateRulePayload({
      ruleKey: 'r3_test_cond_only',
      name: 'Test Rule',
      triggerEventType: 'iot.alert',
      actionsJson: [],
      conditionJson: { left: '{{data.x}}', operator: 'eq', right: "{{require('fs')}}" },
    }),
    (err) => err.code === 'UNSAFE_TEMPLATE_EXPRESSION' && err.status === 400,
  );

  // Bug 3: null / '' / boolean / object RHS must NOT coerce to 0 in gt/gte/lt/lte
  for (const [cond, ctx] of [
    [{ amount: { $gt: null } }, { amount: 5 }],
    [{ amount: { $gt: '' } }, { amount: 5 }],
    [{ amount: { $gt: '   ' } }, { amount: 5 }],
    [{ amount: { $lt: null } }, { amount: -1 }],
    [{ amount: { $gte: null } }, { amount: 0 }],
    [{ amount: { $lte: '' } }, { amount: 0 }],
    [{ amount: { $gt: false } }, { amount: 1 }],
    [{ field: 'data.amount', op: 'gt', value: null }, { data: { amount: 5 } }],
    [{ field: 'data.amount', op: 'gte', value: '' }, { data: { amount: 0 } }],
  ]) {
    assert.equal(controlMod.matchesFilter(cond, ctx), false, `control.matchesFilter must be false for ${JSON.stringify(cond)}`);
    assert.equal(automationMod.matchesFilter(cond, ctx), false, `automationEngine.matchesFilter must be false for ${JSON.stringify(cond)}`);
    const ifRes = await ifNode.execute({ config: { condition: cond }, context: ctx });
    assert.equal(ifRes.nextPort, 'false', `control.if must take false for ${JSON.stringify(cond)}`);
  }
  assert.equal(controlMod.matchesFilter({ amount: { $gt: 0 } }, { amount: 5 }), true);
  assert.equal(automationMod.matchesFilter({ amount: { $gt: 0 } }, { amount: 5 }), true);

  // Bug 4: Non-$ shorthand operator objects & empty $and/$or arrays rejected explicitly & consistent
  for (const badClause of [
    { 'data.status': { gt: 10 } },
    { 'data.status': { bogus: 1 } },
    { $and: [] },
    { $or: [] },
    { and: [] },
    { or: [] },
  ]) {
    const cRes = validateAndCanonicalizeCondition(badClause, 'condition');
    assert.equal(cRes.ok, false, `Expected rejection for ${JSON.stringify(badClause)}`);
    const vRes = validateFilterStructure(badClause, 'filterJson');
    assert.equal(vRes.ok, false);
    assert.equal(controlMod.matchesFilter(badClause, { data: { status: 20 } }), false);
    assert.equal(automationMod.matchesFilter(badClause, { data: { status: 20 } }), false);
    await assert.rejects(
      () => ifNode.execute({ config: { condition: badClause }, context: { data: { status: 20 } } }),
      (err) => err.status === 400,
    );
  }
});

test('R3 hygiene: flow/condition.js and flow/schema.js satisfy <= 350 line limit, SPDX header, and domain neutrality', async () => {
  const { addSourceHeader } = await import('../../../../scripts/source-headers.mjs');
  const forbiddenRe = new RegExp(`\\b(?:cold-?chain|vaccine|vắc-xin|cmms|freezer|tủ đông|mkt|${['co', 'pilot'].join('')})\\b|\\beval\\s*\\(|new\\s+Function`, 'i');
  for (const rel of ['src/server/flow/condition.js', 'src/server/flow/schema.js', 'src/server/flow/validator.js', 'src/server/flow/nodes/control.js']) {
    const full = path.resolve(__dirname, '..', rel);
    const raw = fs.readFileSync(full, 'utf8');
    const lines = raw.split(/\r?\n/).length;
    assert.ok(lines <= 350, `${rel} has ${lines} lines (> 350)`);
    assert.equal(forbiddenRe.test(raw), false, `${rel} contains forbidden term`);
    const hdr = addSourceHeader(raw, full);
    assert.equal(hdr.status, 'present', `Missing SPDX header in ${rel}`);
  }
});
