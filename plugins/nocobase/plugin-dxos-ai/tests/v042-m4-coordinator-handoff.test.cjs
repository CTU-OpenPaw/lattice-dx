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
const Module = require('node:module');
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..');
const { createA2aMiddleware } = require(path.join(PLUGIN_ROOT, 'src/server/a2a-gateway.js'));
const { STARTER_AI_BLUEPRINTS } = require(path.join(PLUGIN_ROOT, 'src/server/ai-schemas.js'));
const aiSync = require(path.join(PLUGIN_ROOT, 'src/server/ai-sync.js'));

function makeRow(initial) {
  const data = { ...initial };
  return {
    ...data,
    get(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : undefined; },
    async update(patch) { Object.assign(data, patch || {}); Object.assign(this, data); return this; },
    toJSON() { return { ...data }; },
  };
}

function makeA2aDb(seed = {}) {
  const store = {
    latticeA2aTasks: (seed.latticeA2aTasks || []).map(makeRow),
    latticeAiAuditLogs: (seed.latticeAiAuditLogs || []).map(makeRow),
    latticeAiProfiles: (seed.latticeAiProfiles || []).map(makeRow),
    latticeEmployees: (seed.latticeEmployees || []).map(makeRow),
    aiEmployees: (seed.aiEmployees || []).map(makeRow),
    rolesAiEmployees: (seed.rolesAiEmployees || []).map(makeRow),
    aiMcpClients: [],
  };

  const matchFilter = (row, filter = {}) => {
    for (const [k, v] of Object.entries(filter || {})) {
      if (v === undefined) continue;
      const cur = row.get ? row.get(k) : row[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if (Array.isArray(v.$in) && !v.$in.includes(cur)) return false;
      } else if (cur !== v) {
        return false;
      }
    }
    return true;
  };

  const getRepository = (name) => {
    if (!Object.prototype.hasOwnProperty.call(store, name)) return null;
    const arr = store[name];
    return {
      find: async ({ filter = {} } = {}) => arr.filter((r) => matchFilter(r, filter)),
      findOne: async ({ filter = {} } = {}) => arr.find((r) => matchFilter(r, filter)) || null,
      create: async ({ values }) => {
        const row = makeRow({ id: arr.length + 1, ...values });
        arr.push(row);
        return row;
      },
      update: async ({ filter = {}, values = {} } = {}) => {
        const hits = arr.filter((r) => matchFilter(r, filter));
        for (const h of hits) await h.update(values);
        return hits;
      },
      destroy: async ({ filter = {} } = {}) => {
        let n = 0;
        for (let i = arr.length - 1; i >= 0; i -= 1) {
          if (matchFilter(arr[i], filter)) { arr.splice(i, 1); n += 1; }
        }
        return n;
      },
    };
  };

  return { store, getRepository };
}

async function callA2aRpc(mw, { token, body }) {
  const ctx = {
    path: '/api/dxos-a2a',
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}` } : {},
    request: { body },
    status: 200,
    body: null,
    set() {},
  };
  await mw(ctx, async () => {});
  return ctx;
}

const makeAuth = () => async (token) => {
  if (token === 'tok-admin') {
    return { currentUser: { id: 1, username: 'admin', organizationId: 'native-ui-lab' }, currentRoles: ['admin'], organizationId: 'native-ui-lab' };
  }
  if (token === 'tok-emp') {
    return { currentUser: { id: 2, username: 'emp1', organizationId: 'native-ui-lab' }, currentRoles: ['ldx_employee'], organizationId: 'native-ui-lab' };
  }
  return null;
};

test('RED Defect #11a: A2A Coordinator delegates Architect requests for Admin, creates child latticeA2aTasks & latticeAiAuditLogs, and never returns governed-handoff-receipt', async () => {
  const db = makeA2aDb({
    latticeEmployees: [
      { id: 1, userId: 1, organizationId: 'native-ui-lab', active: true },
      { id: 2, userId: 2, organizationId: 'native-ui-lab', active: true },
    ],
  });

  const llmCalls = [];
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (String(request).includes('flow/llm-client')) {
      return {
        resolveActiveLlmService: async () => ({ configured: true, name: 'local-9router', modelName: 'combo' }),
        callConfiguredLlm: async (opts) => {
          llmCalls.push(opts);
          return { ok: true, model: opts.model || 'combo', content: 'Architect đã kiểm tra portal Bảo hành: bảng và KPI hợp lệ.' };
        },
      };
    }
    return origLoad.call(this, request, parent, isMain);
  };

  try {
    const mw = createA2aMiddleware({ db, authResolver: makeAuth() });

    // 1) Admin sends task to dxos-coordinator asking Architect to inspect portal/KPI
    const adminRes = await callA2aRpc(mw, {
      token: 'tok-admin',
      body: {
        jsonrpc: '2.0',
        id: 11,
        method: 'tasks/send',
        params: {
          id: 'ai12-coordinator-read',
          targetAgentId: 'dxos-coordinator',
          prompt: 'Nhờ Architect kiểm tra cấu trúc portal Bảo hành và KPI hiện tại',
        },
      },
    });
    assert.equal(adminRes.status, 200);
    const taskRes = adminRes.body.result;
    assert.equal(taskRes.status.state, 'completed');
    assert.equal(taskRes.artifacts[0].name, 'sub-agent-delegation', 'Coordinator delegation must emit sub-agent-delegation artifact instead of governed-handoff-receipt');
    assert.equal(taskRes.artifacts[0].parts[0].data.delegatedBy, 'dxos-coordinator');
    assert.equal(taskRes.artifacts[0].parts[0].data.delegatedTo, 'dxos-architect');
    const childTaskId = taskRes.artifacts[0].parts[0].data.childTaskId;
    assert.ok(childTaskId);

    const childRow = db.store.latticeA2aTasks.find((t) => t.get('taskId') === childTaskId);
    assert.ok(childRow, 'Child A2A task for Coordinator -> Architect must be persisted in latticeA2aTasks');
    assert.equal(childRow.get('sourceAgentId'), 'dxos-coordinator');
    assert.equal(childRow.get('targetAgentId'), 'dxos-architect');
    assert.equal(childRow.get('organizationId'), 'native-ui-lab');
    assert.equal(childRow.get('status'), 'completed');
    assert.equal(childRow.get('metadataJson')?.parentTaskId, 'ai12-coordinator-read');

    const delegateAudit = db.store.latticeAiAuditLogs.find(
      (l) => l.get('toolName') === 'a2a:delegate:dxos-architect' && l.get('status') === 'allowed',
    );
    assert.ok(delegateAudit, 'Audit log must record Coordinator -> Architect delegation');
    assert.equal(delegateAudit.get('aiEmployee'), 'dxos-architect');
    assert.equal(delegateAudit.get('argsSummary')?.sourceAgentId, 'dxos-coordinator');
    assert.equal(delegateAudit.get('argsSummary')?.parentTaskId, 'ai12-coordinator-read');
    assert.equal(llmCalls.some((c) => String(c.messages?.[0]?.content || '').includes('Kiến trúc') || String(c.messages?.[0]?.content || '').includes('Architect')), true);

    // 2) Non-admin ldx_employee requesting Architect via Coordinator MUST fail-closed (no Architect execution)
    const beforeTaskCount = db.store.latticeA2aTasks.length;
    const empRes = await callA2aRpc(mw, {
      token: 'tok-emp',
      body: {
        jsonrpc: '2.0',
        id: 12,
        method: 'tasks/send',
        params: {
          id: 'ai12-emp-denied',
          targetAgentId: 'dxos-coordinator',
          prompt: 'Nhờ Architect dựng portal và sửa schema bảng',
        },
      },
    });
    assert.equal(empRes.status, 200);
    assert.equal(empRes.body.result.status.state, 'failed');
    assert.equal(empRes.body.result.error?.code, 'A2A_ROLE_FORBIDDEN');
    assert.equal(db.store.latticeA2aTasks.filter((t) => t.get('targetAgentId') === 'dxos-architect' && t.get('status') === 'completed').length, 1);
    assert.equal(db.store.latticeA2aTasks.length, beforeTaskCount + 1, 'Only outer denied coordinator task created, zero executed architect child task');
    const deniedAudit = db.store.latticeAiAuditLogs.find(
      (l) => l.get('toolName') === 'a2a:delegate:dxos-architect' && l.get('status') === 'denied',
    );
    assert.ok(deniedAudit, 'Denied Coordinator -> Architect delegation must be audited');
  } finally {
    Module._load = origLoad;
  }
});

test('RED Defect #11b: executeDefaultLocalAgent retries active llmService default model (combo) when profile modelName fails', async () => {
  const db = makeA2aDb({
    latticeEmployees: [{ id: 1, userId: 1, organizationId: 'native-ui-lab', active: true }],
    latticeAiProfiles: [{ id: 1, username: 'dxos-architect', organizationId: 'native-ui-lab', enabled: true, modelName: 'ag/gemini-3.8-flash', allowedRoles: ['admin'] }],
  });

  const attemptedModels = [];
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (String(request).includes('flow/llm-client')) {
      return {
        resolveActiveLlmService: async () => ({ configured: true, name: 'local-9router', modelName: 'combo' }),
        callConfiguredLlm: async (opts) => {
          attemptedModels.push(opts.model);
          if (opts.model === 'ag/gemini-3.8-flash') {
            return { ok: false, error: 'Model quota exhausted' };
          }
          return { ok: true, model: opts.model, content: 'Fallback combo model succeeded.' };
        },
      };
    }
    return origLoad.call(this, request, parent, isMain);
  };

  try {
    const mw = createA2aMiddleware({ db, authResolver: makeAuth() });
    const res = await callA2aRpc(mw, {
      token: 'tok-admin',
      body: {
        jsonrpc: '2.0',
        id: 13,
        method: 'tasks/send',
        params: {
          id: 'ai12-model-fallback',
          targetAgentId: 'dxos-architect',
          prompt: 'Tóm tắt tình trạng hệ thống',
        },
      },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(attemptedModels, ['ag/gemini-3.8-flash', 'combo']);
    assert.equal(res.body.result.artifacts[0].name, 'agent-response');
    assert.equal(res.body.result.artifacts[0].parts[0].data.mode, 'llm');
    assert.equal(res.body.result.artifacts[0].parts[0].data.model, 'combo');
  } finally {
    Module._load = origLoad;
  }
});

test('RED Defect #11c: dxos-coordinator prompt documents dispatch-sub-agent-task & recordSubAgentDispatchAudit records Coordinator -> Architect handoff', async () => {
  const coord = STARTER_AI_BLUEPRINTS.find((b) => b.username === 'dxos-coordinator');
  assert.ok(coord);
  assert.match(coord.systemPrompt, /dispatch-sub-agent-task/);
  assert.match(coord.systemPrompt, /list-ai-employees/);
  assert.match(coord.systemPrompt, /get-ai-employee/);
  assert.match(coord.systemPrompt, /dxos-architect/);

  assert.equal(typeof aiSync.recordSubAgentDispatchAudit, 'function', 'ai-sync.js must export recordSubAgentDispatchAudit');
  const db = makeA2aDb();
  const res = await aiSync.recordSubAgentDispatchAudit(db, {
    actor: { userId: 1, username: 'admin', organizationId: 'native-ui-lab' },
    sourceAgentId: 'dxos-coordinator',
    targetAgentId: 'dxos-architect',
    question: 'Kiểm tra portal Bảo hành',
    subSessionId: 'sub_sess_88',
    status: 'allowed',
  });
  assert.equal(res.recorded, true);
  assert.equal(db.store.latticeAiAuditLogs.length, 1);
  assert.equal(db.store.latticeAiAuditLogs[0].get('aiEmployee'), 'dxos-architect');
  assert.equal(db.store.latticeAiAuditLogs[0].get('toolName'), 'dispatch-sub-agent-task');
  assert.equal(db.store.latticeA2aTasks.length, 1);
  assert.equal(db.store.latticeA2aTasks[0].get('sourceAgentId'), 'dxos-coordinator');
  assert.equal(db.store.latticeA2aTasks[0].get('targetAgentId'), 'dxos-architect');
});
