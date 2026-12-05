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
const { createDxosTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-tools-core.js'));
const getWfTool = () => createDxosTools().find((t) => t.definition?.name === 'dxos_configure_workflow');

function wrapMockResource(actionMap = {}) {
  return {
    actions: {
      get: (actionName) => {
        const fn = actionMap[actionName];
        if (typeof fn !== 'function') return null;
        return {
          handler: async (subCtx) => {
            subCtx.body = await fn(subCtx);
          },
        };
      },
    },
  };
}

function makeMockRow(initial) {
  const data = { ...initial };
  return {
    ...data,
    get(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : undefined;
    },
    async update(patch) {
      Object.assign(data, patch || {});
      Object.assign(this, data);
      return this;
    },
    toJSON() {
      return { ...data };
    },
  };
}

function makeFlowTestEnv({ rules = [], runs = [], workflows = [], flowNodes = [], resources = {} } = {}) {
  const ruleRows = rules.map(makeMockRow);
  const runRows = runs.map(makeMockRow);
  const wfRows = workflows.map(makeMockRow);
  const nodeRows = flowNodes.map(makeMockRow);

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

  const repos = {
    latticeAutomationRules: {
      find: async ({ filter = {} } = {}) => ruleRows.filter((r) => matchFilter(r, filter)),
      findOne: async ({ filter = {}, filterByTk } = {}) => {
        if (filterByTk != null) return ruleRows.find((r) => r.get('id') === filterByTk) || null;
        return ruleRows.find((r) => matchFilter(r, filter)) || null;
      },
      create: async ({ values }) => {
        const row = makeMockRow({ id: ruleRows.length + 100, ...values });
        ruleRows.push(row);
        return row;
      },
      update: async ({ filter, values }) => {
        const hit = ruleRows.find((r) => matchFilter(r, filter));
        if (hit) await hit.update(values);
        return hit ? [hit] : [];
      },
    },
    latticeAutomationRuns: {
      find: async ({ filter = {} } = {}) => runRows.filter((r) => matchFilter(r, filter)),
      findOne: async ({ filter = {} } = {}) => runRows.find((r) => matchFilter(r, filter)) || null,
    },
    workflows: {
      find: async ({ filter = {} } = {}) => wfRows.filter((r) => matchFilter(r, filter)),
      findOne: async ({ filter = {}, filterByTk } = {}) => {
        if (filterByTk != null) return wfRows.find((r) => r.get('id') === filterByTk) || null;
        return wfRows.find((r) => matchFilter(r, filter)) || null;
      },
    },
    flow_nodes: {
      find: async ({ filter = {} } = {}) => nodeRows.filter((r) => matchFilter(r, filter)),
    },
    latticeAiAuditLogs: {
      create: async ({ values }) => makeMockRow({ id: 1, ...values }),
    },
    roles: {
      findOne: async ({ filter = {} } = {}) => (filter.name === 'admin' ? makeMockRow({ name: 'admin', allowConfigure: true, snippets: ['pm', 'pm.*'] }) : null),
      find: async () => [makeMockRow({ name: 'admin', allowConfigure: true, snippets: ['pm', 'pm.*'] })],
    },
    rolesUsers: {
      find: async () => [makeMockRow({ userId: 1, roleName: 'admin' })],
    },
    latticeEmployees: {
      find: async () => [],
      findOne: async () => makeMockRow({ id: 1, userId: 1, organizationId: 'native-ui-lab', active: true }),
    },
  };

  const db = {
    getRepository: (name) => repos[name] || null,
  };
  const wrappedResources = Object.fromEntries(
    Object.entries(resources).map(([k, v]) => [k, v?.actions?.get ? v : wrapMockResource(v?.actions || v || {})]),
  );
  const ctx = {
    state: {
      currentUser: { id: 1, username: 'admin', organizationId: 'native-ui-lab' },
      currentRole: 'admin',
      currentRoles: ['admin'],
      organizationId: 'native-ui-lab',
    },
    db,
    app: {
      db,
      resourceManager: {
        getResource: (name) => wrappedResources[name] || null,
      },
    },
  };
  return { ctx, db, ruleRows, runRows };
}

test('RED Defect #3a: callFlowArchitectIfAvailable forwards ruleKey & draftAutomation pins explicit args.ruleKey over auto_flow_v2', async () => {
  const wfTool = getWfTool();
  assert.ok(wfTool, 'dxos_configure_workflow tool exists');
  const ruleKeyDesc = String(wfTool.jsonSchema?.properties?.ruleKey?.description || wfTool.definition?.schema?.properties?.ruleKey?.description || '');
  assert.match(ruleKeyDesc, /ruleKey|verbatim|yêu cầu|chỉ định/i, 'ruleKey schema description instructs preserving requested ruleKey');

  const receivedCalls = [];
  const sampleGraph = {
    version: 2,
    nodes: [
      { id: 'trig_1', type: 'trigger.event', label: 'Trigger', position: { x: 80, y: 120 }, config: { eventType: 'alarm.triggered' } },
      { id: 'n_1', type: 'notify.send', label: 'Notify', position: { x: 320, y: 120 }, config: { roleNames: ['ldx_manager'], title: 'Alert' } },
    ],
    edges: [{ id: 'e_1', source: 'trig_1', sourceHandle: 'main', target: 'n_1', targetHandle: 'in' }],
  };

  // 1) Module flow/architect path (without dxosAutomations resource)
  const { ctx: noResCtx } = makeFlowTestEnv();
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (String(request).includes('flow/architect')) {
      return {
        runFlowArchitect: async (opts) => {
          receivedCalls.push(opts);
          return {
            ok: true,
            refused: false,
            mode: opts.mode || 'full',
            modeUsed: 'llm',
            draftGraph: sampleGraph,
            draftRule: {
              schemaVersion: 2,
              ruleKey: 'auto_flow_v2',
              name: 'Hung AI Workflow',
              triggerEventType: 'alarm.triggered',
              graphJson: sampleGraph,
              actionsJson: [{ type: 'notify_role', role: 'ldx_manager', title: 'Alert' }],
            },
          };
        },
      };
    }
    if (String(request).includes('flow/schema') || String(request).includes('flow/executor') || String(request).includes('automation-engine')) {
      const err = new Error(`Cannot find module '${request}'`);
      err.code = 'MODULE_NOT_FOUND';
      throw err;
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const res = await wfTool.invoke(noResCtx, {
      operation: 'draftAutomation',
      ruleKey: 'hung_ai_workflow',
      goal: 'Tạo workflow hung_ai_workflow rẽ nhánh high/low',
      apply: true,
    });
    assert.equal(receivedCalls.length, 1);
    assert.equal(receivedCalls[0].ruleKey, 'hung_ai_workflow', 'runFlowArchitect must receive ruleKey');
    assert.equal(res.draftRule.ruleKey, 'hung_ai_workflow', 'draftRule.ruleKey must pin explicit args.ruleKey');
    assert.equal(res.rule.ruleKey, 'hung_ai_workflow', 'saved rule.ruleKey must preserve hung_ai_workflow');
    assert.equal(res.simulation.persisted, false);
    assert.equal(res.simulation.isDryRun, true);
    assert.equal(res.simulation.visibleInRunHistory, false);
    assert.match(String(res.runHistoryNote || ''), /runAutomation/i);
  } finally {
    Module._load = origLoad;
  }

  // 2) Delegated dxosAutomations:aiAssist path where aiAssist returns auto_flow_v2 despite args.rule.ruleKey
  const { ctx: resCtx, ruleRows } = makeFlowTestEnv({
    resources: {
      dxosAutomations: {
        actions: {
          aiAssist: async () => ({
            ok: true,
            applied: true,
            saved: true,
            draftGraph: sampleGraph,
            draftRule: {
              schemaVersion: 2,
              ruleKey: 'auto_flow_v2',
              name: 'AI Assist Draft',
              triggerEventType: 'alarm.triggered',
              graphJson: sampleGraph,
              actionsJson: [{ type: 'notify_role', role: 'ldx_manager', title: 'Alert' }],
            },
            savedRule: {
              id: 77,
              organizationId: 'native-ui-lab',
              schemaVersion: 2,
              ruleKey: 'auto_flow_v2',
              name: 'AI Assist Draft',
              triggerEventType: 'alarm.triggered',
              graphJson: sampleGraph,
              actionsJson: [{ type: 'notify_role', role: 'ldx_manager', title: 'Alert' }],
            },
          }),
          testRule: async () => ({ status: 'completed', matched: true, runUid: 'dryrun_high_1', stepTracesJson: [] }),
          saveRule: async (actionCtx) => {
            const r = actionCtx?.action?.params?.rule || actionCtx?.action?.params?.values?.rule;
            return { rule: { id: 78, organizationId: 'native-ui-lab', ...r } };
          },
        },
      },
    },
  });
  const res2 = await wfTool.invoke(resCtx, {
    operation: 'draftAutomation',
    rule: { ruleKey: 'hung_ai_workflow' },
    goal: 'Tạo workflow theo yêu cầu',
    apply: true,
  });
  assert.equal(res2.draftRule.ruleKey, 'hung_ai_workflow', 'draftRule must pin rule.ruleKey over aiAssist auto_flow_v2');
  assert.equal(res2.rule.ruleKey, 'hung_ai_workflow', 'persisted rule must use hung_ai_workflow instead of auto_flow_v2');
  assert.equal(ruleRows.length >= 0, true);
});

test('RED Defect #3b: testAutomation flags dry-run non-persistence and runAutomation surfaces persisted runId & runUid', async () => {
  const wfTool = getWfTool();
  const rule = {
    id: 12,
    organizationId: 'native-ui-lab',
    ruleKey: 'hung_ai_workflow',
    name: 'Hung AI Workflow',
    schemaVersion: 2,
    triggerEventType: 'alarm.triggered',
    actionsJson: [{ type: 'notify_role', role: 'ldx_manager', title: 'High' }],
    graphJson: {
      version: 2,
      nodes: [
        { id: 'trig_1', type: 'trigger.event', label: 'Trigger', position: { x: 80, y: 120 }, config: { eventType: 'alarm.triggered' } },
        { id: 'n_1', type: 'notify.send', label: 'Notify', position: { x: 320, y: 120 }, config: { roleNames: ['ldx_manager'], title: 'High' } },
      ],
      edges: [{ id: 'e_1', source: 'trig_1', sourceHandle: 'main', target: 'n_1', targetHandle: 'in' }],
    },
    active: true,
  };
  const { ctx } = makeFlowTestEnv({
    rules: [rule],
    resources: {
      dxosAutomations: {
        actions: {
          testRule: async () => ({ status: 'completed', matched: true, runUid: 'dryrun_999', stepTracesJson: [] }),
          runNow: async () => ({
            run: { id: 501, runUid: 'run_high_real_501', ruleKey: 'hung_ai_workflow', status: 'completed' },
          }),
        },
      },
    },
  });

  const testRes = await wfTool.invoke(ctx, {
    operation: 'testAutomation',
    ruleKey: 'hung_ai_workflow',
    sampleEvent: { amount: 90000000 },
  });
  assert.equal(testRes.dryRun, true);
  assert.equal(testRes.simulation.persisted, false);
  assert.equal(testRes.simulation.isDryRun, true);
  assert.equal(testRes.simulation.visibleInRunHistory, false);
  assert.match(String(testRes.runHistoryNote || ''), /runAutomation/i);

  const runRes = await wfTool.invoke(ctx, {
    operation: 'runAutomation',
    ruleKey: 'hung_ai_workflow',
    sampleEvent: { amount: 90000000 },
  });
  assert.equal(runRes.persisted, true);
  assert.equal(runRes.runId, 501);
  assert.equal(runRes.runUid, 'run_high_real_501');
  assert.equal(runRes.run.runUid, 'run_high_real_501');
});

test('RED Defect #9: inspectWorkflow resolves LatticeFlow v2 rules by ruleKey, non-numeric workflowId, titleQuery & numeric id with org isolation', async () => {
  const wfTool = getWfTool();
  const graphJson = {
    version: 2,
    nodes: [
      { id: 'trig_1', type: 'trigger.event', label: 'Trigger', position: { x: 80, y: 120 }, config: { eventType: 'order.created' } },
      { id: 'if_1', type: 'control.if', label: 'Branch', position: { x: 240, y: 120 }, config: { field: 'amount', op: 'gt', value: 100 } },
      { id: 'n_high', type: 'notify.send', label: 'High', position: { x: 460, y: 60 }, config: { roleNames: ['ldx_manager'], title: 'High' } },
      { id: 'n_low', type: 'transform.set', label: 'Low', position: { x: 460, y: 200 }, config: { set: { ok: true } } },
    ],
    edges: [
      { id: 'e_1', source: 'trig_1', sourceHandle: 'main', target: 'if_1', targetHandle: 'in' },
      { id: 'e_2', source: 'if_1', sourceHandle: 'true', target: 'n_high', targetHandle: 'in' },
      { id: 'e_3', source: 'if_1', sourceHandle: 'false', target: 'n_low', targetHandle: 'in' },
    ],
  };

  const { ctx } = makeFlowTestEnv({
    rules: [
      {
        id: 21,
        organizationId: 'native-ui-lab',
        ruleKey: 'auto_flow_v2',
        name: 'Auto Flow V2',
        schemaVersion: 2,
        active: true,
        triggerEventType: 'order.created',
        graphJson,
        draftGraphJson: graphJson,
        actionsJson: [],
      },
      {
        id: 99,
        organizationId: 'other-org',
        ruleKey: 'secret_other_flow',
        name: 'Other Org Flow',
        schemaVersion: 2,
        active: true,
        triggerEventType: 'order.created',
        graphJson,
        actionsJson: [],
      },
    ],
    runs: [
      { id: 301, organizationId: 'native-ui-lab', ruleKey: 'auto_flow_v2', status: 'completed', finishedAt: '2026-11-29T05:00:00Z' },
    ],
  });

  // 1) Lookup by ruleKey
  const byKey = await wfTool.invoke(ctx, { operation: 'inspectWorkflow', ruleKey: 'auto_flow_v2' });
  assert.equal(byKey.source, 'latticeAutomationRules');
  assert.equal(byKey.ruleKey, 'auto_flow_v2');
  assert.equal(byKey.nodes.length, 4);
  assert.equal(byKey.edges.length, 3);
  assert.equal(byKey.recentRuns?.totalRuns, 1);

  // 2) Lookup by non-numeric workflowId='auto_flow_v2'
  const byStringId = await wfTool.invoke(ctx, { operation: 'inspectWorkflow', workflowId: 'auto_flow_v2' });
  assert.equal(byStringId.ruleKey, 'auto_flow_v2');

  // 3) Lookup by titleQuery
  const byTitle = await wfTool.invoke(ctx, { operation: 'inspectWorkflow', titleQuery: 'auto_flow_v2' });
  assert.equal(byTitle.ruleKey, 'auto_flow_v2');

  // 4) Lookup by numeric workflowId
  const byNumId = await wfTool.invoke(ctx, { operation: 'inspectWorkflow', workflowId: 21 });
  assert.equal(byNumId.ruleKey, 'auto_flow_v2');

  // 5) Cross-org rule must fail 404
  await assert.rejects(
    () => wfTool.invoke(ctx, { operation: 'inspectWorkflow', ruleKey: 'secret_other_flow' }),
    (err) => err.status === 404 && err.code === 'WORKFLOW_NOT_FOUND',
  );
});

test('RED Defect #10a: dxos_configure_workflow payload schema mentions invokeWebhook & runInvokeWebhook preserves user keys / fallback aliases / dryRun warning', async () => {
  const { runInvokeWebhook } = require(path.join(PLUGIN_ROOT, 'src/server/webhook-bridge-tool.js'));
  const wfTool = getWfTool();
  const payloadDesc = String(wfTool.jsonSchema?.properties?.payload?.description || '');
  assert.match(payloadDesc, /invokeWebhook/i, 'payload description must explicitly document invokeWebhook');
  assert.match(payloadDesc, /test|key|preserve|nguyên văn/i, 'payload description must mention preserving user-requested keys');

  const sentBodies = [];
  const db = {
    getRepository: (name) => {
      if (name === 'latticeConnectors') {
        return {
          find: async () => [],
        };
      }
      return null;
    },
  };
  const ctx = {
    app: {
      latticeVault: {
        resolveConnectorSecrets: async () => ({
          connector: { connectorKey: 'partner-webhook-main', connectorType: 'webhook', baseUrl: 'https://partner.example.org', authType: 'none' },
          secrets: {},
        }),
        assertSafeConnectorUrl: () => {},
        assertSafeConnectorUrlAsync: async () => {},
        buildConnectorAuthHeaders: () => ({}),
      },
    },
  };
  const actor = { organizationId: 'native-ui-lab', isAdmin: true };
  const deps = {
    val: (r, k) => r?.[k],
    failTool: (code, status, msg) => Object.assign(new Error(msg), { code, status }),
    hasForbiddenProtoKeys: (v) => Boolean(v && typeof v === 'object' && Object.getOwnPropertyNames(v).includes('__proto__')),
    sanitizeAutomationValue: (x) => x,
    lookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async (_url, init) => {
      sentBodies.push(JSON.parse(init.body));
      return { ok: true, status: 200, text: async () => '{"result":"ai14-ok"}' };
    },
  };

  // 1) Reject __proto__ even when sent via data/body/context
  await assert.rejects(
    () => runInvokeWebhook(ctx, db, actor, { connectorKey: 'partner-webhook-main', data: JSON.parse('{"__proto__":{"x":1}}') }, deps),
    (err) => err.code === 'AUTOMATION_AI_REFUSED',
  );

  // 2) Dry-run returns applied: false + notAppliedWarning + payloadPreview
  const dryRes = await runInvokeWebhook(ctx, db, actor, { connectorKey: 'partner-webhook-main', payload: { test: true }, dryRun: true }, deps);
  assert.equal(dryRes.dryRun, true);
  assert.equal(dryRes.applied, false);
  assert.ok(String(dryRes.notAppliedWarning || '').length > 0);
  assert.deepEqual(dryRes.payloadPreview, { test: true, organizationId: 'native-ui-lab' });

  // 3) Live call via args.payload preserves { test: true } and surfaces sentPayload & payloadKeys
  const live1 = await runInvokeWebhook(ctx, db, actor, { connectorKey: 'partner-webhook-main', payload: { test: true } }, deps);
  assert.deepEqual(sentBodies[0], { test: true, organizationId: 'native-ui-lab' });
  assert.deepEqual(live1.sentPayload, { test: true, organizationId: 'native-ui-lab' });
  assert.equal(live1.payloadKeys.includes('test'), true);

  // 4) Fallback when LLM puts keys in args.data instead of args.payload
  const live2 = await runInvokeWebhook(ctx, db, actor, { connectorKey: 'partner-webhook-main', data: { test: 'ai14-fallback' } }, deps);
  assert.deepEqual(sentBodies[1], { test: 'ai14-fallback', organizationId: 'native-ui-lab' });
  assert.equal(live2.sentPayload.test, 'ai14-fallback');
});

test('RED Defect #10b & R3 Chat History: thinking watchdog never raises OK·HTTP 200 error, native chat resumes without wiping history, and fallback drawer reuses convId across navigation', async () => {
  const launcherMod = require(path.join(PLUGIN_ROOT, 'src/client/portal-agent-launcher.js'));
  const {
    evaluateThinkingWatchdogHealth,
    readPersistedPortalChatState,
    writePersistedPortalChatState,
    openNativePortalChat,
    createPortalAgentLauncher,
  } = launcherMod;

  // 1) evaluateThinkingWatchdogHealth contract: OK/200 must NEVER produce an error banner
  assert.equal(typeof evaluateThinkingWatchdogHealth, 'function', 'evaluateThinkingWatchdogHealth must be exported');
  assert.equal(evaluateThinkingWatchdogHealth({ ok: true, code: 'OK', status: 200 }), null);
  assert.equal(evaluateThinkingWatchdogHealth({ code: 'OK', status: 200 }), null);
  const unhealthy = evaluateThinkingWatchdogHealth({ ok: false, code: 'LLM_UNAVAILABLE', status: 503, message: '9Router offline' });
  assert.equal(unhealthy.code, 'LLM_UNAVAILABLE');
  assert.equal(unhealthy.status, 503);
  const timedOut = evaluateThinkingWatchdogHealth(null);
  assert.equal(timedOut.code, 'LLM_TIMEOUT');
  assert.equal(timedOut.status, 504);

  // 2) sessionStorage persistence helpers
  assert.equal(typeof readPersistedPortalChatState, 'function', 'readPersistedPortalChatState must be exported');
  assert.equal(typeof writePersistedPortalChatState, 'function', 'writePersistedPortalChatState must be exported');
  const memStore = new Map();
  const mockStorage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => { memStore.set(k, String(v)); },
  };
  writePersistedPortalChatState(mockStorage, {
    sessionId: 'sess-existing-1',
    employeeUsername: 'dxos-architect',
    portalSlug: 'warranty',
    drawerOpen: true,
    fallbackConvId: 'conv-fb-1',
    fallbackMessages: [{ role: 'user', text: 'Xin chào' }, { role: 'assistant', text: 'Chào bạn' }],
  });
  const loadedState = readPersistedPortalChatState(mockStorage);
  assert.equal(loadedState.sessionId, 'sess-existing-1');
  assert.equal(loadedState.fallbackConvId, 'conv-fb-1');
  assert.equal(loadedState.fallbackMessages.length, 2);

  // 3) openNativePortalChat resumes existing session when chatBoxRuntime + persisted sessionId exist, WITHOUT calling triggerTask
  const triggered = [];
  const resumedSessions = [];
  const setOpenCalls = [];
  const mockAppResume = {
    flowEngine: {
      context: {
        ai: {
          chatBoxRuntime: {
            chatConversationModel: {
              setCurrentConversation: async (sid) => { resumedSessions.push(sid); },
            },
            chatBoxModel: {
              setOpen: (open) => { setOpenCalls.push(open); },
            },
          },
          async triggerTask(p) { triggered.push(p); },
        },
      },
    },
  };
  const origSessionStorage = global.sessionStorage;
  global.sessionStorage = mockStorage;
  try {
    const resumeRes = await openNativePortalChat(mockAppResume, {
      employee: { username: 'dxos-architect' },
      portalSlug: 'warranty',
      pageTitle: 'Bảo hành',
      pathname: '/p/warranty',
    });
    assert.equal(resumeRes.opened, true);
    assert.equal(resumeRes.resumed, true);
    assert.deepEqual(resumedSessions[0], { sessionId: 'sess-existing-1', aiEmployee: 'dxos-architect' });
    assert.equal(setOpenCalls[0], true);
    assert.equal(triggered.length, 0, 'Resuming existing conversation must NOT call triggerTask (which wipes history)');

    // forceNew: true still triggers a fresh task when explicitly asked
    const freshRes = await openNativePortalChat(mockAppResume, {
      employee: { username: 'dxos-architect' },
      portalSlug: 'warranty',
      forceNew: true,
    });
    assert.equal(freshRes.opened, true);
    assert.equal(triggered.length, 1);

    // 4) Fallback drawer reuses fallbackConvId across 2 consecutive prompts (calls aiConversations:create ONLY once)
    const apiCalls = [];
    const stateSlots = [];
    let sIdx = 0;
    const FakeReact = {
      Fragment: 'Fragment',
      createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
      useState: (init) => {
        const i = sIdx++;
        if (!(i in stateSlots)) stateSlots[i] = typeof init === 'function' ? init() : init;
        return [stateSlots[i], (v) => { stateSlots[i] = typeof v === 'function' ? v(stateSlots[i]) : v; }];
      },
      useEffect: () => {},
    };
    const origWin = global.window;
    const origDoc = global.document;
    global.window = { location: { pathname: '/p/warranty' }, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
    global.document = { visibilityState: 'visible', title: 'Bảo hành', querySelector: () => null, activeElement: null, addEventListener() {}, removeEventListener() {} };
    try {
      // Seed clean storage with no convId so first prompt creates conv-new-1 and second prompt reuses it
      memStore.clear();
      const apiMock = {
        auth: { getToken: () => 'tok-1' },
        request: async (req) => {
          apiCalls.push(req);
          if (req.url === 'dxosAi:checkLlmHealth') return { data: { data: { ok: true, code: 'OK', status: 200 } } };
          if (req.url === 'aiConversations:create') return { data: { data: { id: 'conv-new-1' } } };
          if (req.url === 'aiConversations:sendMessages') return { data: { data: { content: 'Đã xử lý' } } };
          return { data: { data: {} } };
        },
      };
      const Launcher = createPortalAgentLauncher({ useAPIClient: () => apiMock }, FakeReact, {}, {});
      const renderTree = () => {
        sIdx = 0;
        return Launcher({ children: 'body' });
      };
      // Set employees=[{username:'dxos-architect'}], isAdmin=true, fallbackDrawerOpen=true via initial render then state mutation
      renderTree();
      stateSlots[1] = [{ username: 'dxos-architect', nickname: 'Architect' }];
      stateSlots[2] = true;
      stateSlots[8] = true;
      const walkFind = (n, testId) => {
        if (!n || typeof n !== 'object') return null;
        if (n.props?.['data-testid'] === testId) return n;
        const kids = Array.isArray(n.children) ? n.children.flat(Infinity) : [];
        for (const k of kids) {
          const hit = walkFind(k, testId);
          if (hit) return hit;
        }
        return null;
      };
      const tree1 = renderTree();
      const form1 = walkFind(tree1, 'dxos-portal-ai-fallback-input')?.props ? tree1 : null;
      assert.ok(form1);
      const findForm = (n) => {
        if (!n || typeof n !== 'object') return null;
        if (n.type === 'form' && typeof n.props?.onSubmit === 'function') return n;
        const kids = Array.isArray(n.children) ? n.children.flat(Infinity) : [];
        for (const k of kids) {
          const hit = findForm(k);
          if (hit) return hit;
        }
        return null;
      };
      stateSlots[10] = 'Câu hỏi 1';
      await findForm(renderTree()).props.onSubmit({ preventDefault() {} });
      stateSlots[10] = 'Câu hỏi 2';
      await findForm(renderTree()).props.onSubmit({ preventDefault() {} });
      const createCalls = apiCalls.filter((c) => c.url === 'aiConversations:create');
      const sendCalls = apiCalls.filter((c) => c.url === 'aiConversations:sendMessages');
      assert.equal(createCalls.length, 1, 'Fallback drawer must reuse convId across turns instead of calling aiConversations:create every message');
      assert.equal(sendCalls.length, 2);
      assert.equal(sendCalls[0].params.filterByTk, 'conv-new-1');
      assert.equal(sendCalls[1].params.filterByTk, 'conv-new-1');
      const persistedAfter = readPersistedPortalChatState(mockStorage);
      assert.equal(persistedAfter.fallbackConvId, 'conv-new-1');
      assert.ok(persistedAfter.fallbackMessages.length >= 2);
    } finally {
      global.window = origWin;
      global.document = origDoc;
    }
  } finally {
    global.sessionStorage = origSessionStorage;
  }
});
