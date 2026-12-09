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

const {
  DXOS_DOMAIN_SKILL_NAMES,
  loadDxosSkillDescriptors,
  registerDxosDomainSkills,
  getDxosSkillPlaybook,
} = require('../src/server/skills');
const {
  SKILL_TOOL_NAMES,
  createDxosTools,
  registerDxosToolsWithHost,
  createAuditedTool,
  resolveAiEmployeeAttribution,
  flattenToolEnvelopeArgs,
} = require('../src/server/ai-tools-core');
const { resolveEffectiveToolMode } = require('../src/server/ai-hitl');
const {
  CONNECTED_APPS_SETUP_URL,
  isConnectorOfflineOrUnconfiguredError,
} = require('../src/server/webhook-bridge-tool');
const {
  runDraftAutomation,
  hasRoutingFallbackIntent,
  isNonSecurityLlmDagFallbackError,
} = require('../src/server/ai-builder-flow');
const { CONFIGURE_PLATFORM_ACTIONS } = require('../src/server/ai-configure-platform');

function makeMemRepo(initialRows = []) {
  let seq = initialRows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;
  const rows = initialRows.map((r) => ({ ...r }));
  const matchesFilter = (row, filter = {}) => {
    for (const [k, cond] of Object.entries(filter || {})) {
      if (k === '$or' && Array.isArray(cond)) {
        if (!cond.some((sub) => matchesFilter(row, sub))) return false;
        continue;
      }
      if (k === '$and' && Array.isArray(cond)) {
        if (!cond.every((sub) => matchesFilter(row, sub))) return false;
        continue;
      }
      const val = row[k];
      if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
        if (Array.isArray(cond.$in) && !cond.$in.includes(val)) return false;
        if (cond.$ne !== undefined && val === cond.$ne) return false;
      } else if (val !== cond) {
        return false;
      }
    }
    return true;
  };
  const wrap = (row) => ({
    ...row,
    get(k) { return this[k]; },
    async update(patch) {
      Object.assign(row, patch);
      Object.assign(this, patch);
      return this;
    },
  });
  return {
    rows,
    async find({ filter = {}, limit = 200 } = {}) {
      return rows.filter((r) => matchesFilter(r, filter)).slice(0, limit).map(wrap);
    },
    async findOne({ filter = {}, filterByTk } = {}) {
      if (filterByTk != null) {
        const hit = rows.find((r) => Number(r.id) === Number(filterByTk));
        return hit ? wrap(hit) : null;
      }
      const hit = rows.find((r) => matchesFilter(r, filter));
      return hit ? wrap(hit) : null;
    },
    async create({ values = {} } = {}) {
      const next = { id: values.id ?? seq++, ...values };
      rows.push(next);
      return wrap(next);
    },
    async update({ filterByTk, filter = {}, values = {} } = {}) {
      let count = 0;
      for (const r of rows) {
        const hit = filterByTk != null ? Number(r.id) === Number(filterByTk) : matchesFilter(r, filter);
        if (hit) {
          Object.assign(r, values);
          count++;
        }
      }
      return [count];
    },
    async destroy({ filter = {} } = {}) {
      let removed = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (matchesFilter(rows[i], filter)) {
          rows.splice(i, 1);
          removed++;
        }
      }
      return removed;
    },
  };
}

function makeFakeDb(collections = {}) {
  const repos = {};
  for (const [name, seed] of Object.entries(collections)) {
    repos[name] = Array.isArray(seed) ? makeMemRepo(seed) : seed;
  }
  return {
    repos,
    sequelize: {
      async transaction(fn) {
        return fn({});
      },
    },
    getRepository(name) {
      return repos[name] || null;
    },
  };
}

function makeActorCtx(db, {
  userId = 1,
  username = 'root-admin',
  roles = ['root'],
  orgId = 'native-ui-lab',
  aiEmployee = undefined,
  channel = 'ai-tool',
  resources = {},
} = {}) {
  return {
    app: {
      db,
      resourceManager: {
        isDefined: (n) => Boolean(resources[n]),
        getResource: (n) => resources[n] || null,
      },
    },
    db,
    state: {
      currentUser: { id: userId, username },
      currentRoles: roles,
      currentRole: roles[0],
      ...(aiEmployee ? { dxosAiUsername: aiEmployee } : {}),
      dxosAuditChannel: channel,
    },
    headers: {},
    request: { headers: {} },
  };
}

function collectMissingSchemaDescriptions(schemaNode, prefix = '', missing = []) {
  if (!schemaNode || typeof schemaNode !== 'object') return missing;
  if (schemaNode.properties && typeof schemaNode.properties === 'object') {
    for (const [key, propSchema] of Object.entries(schemaNode.properties)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (!propSchema || typeof propSchema !== 'object' || typeof propSchema.description !== 'string' || !propSchema.description.trim()) {
        missing.push(path);
      }
      if (propSchema && typeof propSchema === 'object') {
        collectMissingSchemaDescriptions(propSchema, path, missing);
      }
    }
  }
  if (schemaNode.items && typeof schemaNode.items === 'object') {
    collectMissingSchemaDescriptions(schemaNode.items, `${prefix}[]`, missing);
  }
  return missing;
}

test('M2-1: 8 domain skills load cleanly (incl. dxos-employee-onboarding), registerSkills registers SPECIFIED/dxos-ai, and dxos_get_playbook works', async () => {
  const descriptors = loadDxosSkillDescriptors();
  assert.equal(descriptors.length, 8);
  assert.deepEqual(
    descriptors.map((d) => d.name),
    [...DXOS_DOMAIN_SKILL_NAMES],
  );
  assert.ok(DXOS_DOMAIN_SKILL_NAMES.includes('dxos-employee-onboarding'));
  for (const d of descriptors) {
    assert.ok(d.description && d.description.length > 10, `Skill ${d.name} missing description`);
    assert.ok(Array.isArray(d.tools) && d.tools.length > 0, `Skill ${d.name} missing tools`);
    assert.ok(d.introduction && typeof d.introduction.title === 'string' && d.introduction.title.length > 3, `Skill ${d.name} missing introduction.title`);
    assert.ok(d.content && d.content.length > 100, `Skill ${d.name} missing markdown content`);
  }

  const registeredCalls = [];
  const registeredTools = [];
  const fakeApp = {
    ai: {
      toolsManager: {
        registerTools(tools) { registeredTools.push(...tools); },
      },
      skillsManager: {
        registerSkills(payload) { registeredCalls.push(payload); },
      },
    },
  };
  const regRes = await registerDxosDomainSkills(fakeApp);
  assert.equal(regRes.skipped, false);
  assert.equal(regRes.registered.length, 8);
  assert.equal(registeredCalls.length, 8);
  for (const call of registeredCalls) {
    assert.equal(call.scope, 'SPECIFIED');
    assert.equal(call.from, 'dxos-ai');
  }

  const hostToolNames = registerDxosToolsWithHost(fakeApp);
  assert.ok(hostToolNames.includes('dxos_get_playbook'));
  assert.deepEqual(SKILL_TOOL_NAMES, ['dxos_get_playbook']);

  const db = makeFakeDb({
    roles: [{ name: 'ldx_employee', allowConfigure: false, snippets: [] }],
    latticeEmployees: [{ id: 10, userId: 2, organizationId: 'native-ui-lab', active: true }],
    latticeAiAuditLogs: [],
    latticeAiQuotaPolicies: [],
    latticeAiQuotaUsage: [],
  });
  const empCtx = makeActorCtx(db, { userId: 2, username: 'nv_1', roles: ['ldx_employee'] });
  const tools = createDxosTools();
  const playbookTool = tools.find((t) => t.definition.name === 'dxos_get_playbook');
  assert.equal(playbookTool.adminOnly, false);
  assert.equal(playbookTool.defaultPermission, 'ALLOW');

  const res = await playbookTool.invoke(empCtx, { input: { skillName: 'dxos-app-builder' } });
  assert.equal(res.ok, true);
  assert.equal(res.playbook.skill, 'dxos-app-builder');
  assert.ok(res.playbook.playbook.includes('latticeCustom'));

  const onboardingRes = await playbookTool.invoke(empCtx, { input: { skillName: 'dxos-employee-onboarding' } });
  assert.equal(onboardingRes.ok, true);
  assert.equal(onboardingRes.playbook.skill, 'dxos-employee-onboarding');
  assert.ok(onboardingRes.playbook.playbook.includes('ldx_employee'));
  assert.ok(onboardingRes.playbook.playbook.includes('Zero-Clarification'));

  const { resolveLiveNativeSessionId } = require('../src/client/portal-agent-launcher');
  assert.equal(
    resolveLiveNativeSessionId(
      { chatConversationModel: { currentConversation: { sessionId: 'live-sess-99' } } },
      { sessionId: 'stale-sess-1' },
    ),
    'live-sess-99',
  );
  assert.equal(resolveLiveNativeSessionId({}, { sessionId: 'fallback-sess-2' }), 'fallback-sess-2');

  const direct = getDxosSkillPlaybook('dxos-workflow-dmn', { includeFullMarkdown: false });
  assert.equal(direct.skill, 'dxos-workflow-dmn');
  assert.equal(direct.playbook, undefined);

  await assert.rejects(
    () => playbookTool.invoke(empCtx, { skill: 'nonexistent-skill' }),
    (err) => err.code === 'TOOL_ARGS_INVALID' && /Hợp lệ:/.test(err.message),
  );
});

test('M2-2: 100% of schema properties in M2-owned tools have descriptions and zero poison pills remain', () => {
  const tools = createDxosTools();
  const m2ToolNames = [
    'dxos_get_playbook',
    'dxos_provision_role_workspace',
    'dxos_deploy_workflow',
    'dxos_configure_workflow',
    'dxos_search_enterprise_context',
    'dxos_execute_record_action',
    'dxos_my_workflow_tasks',
    'dxos_orchestrate_enterprise_case',
    'dxos_graph_impact_analysis',
    'dxos_alarm_action',
    'dxos_memory_remember',
    'dxos_memory_recall',
    'dxos_memory_forget',
    'dxos_configure_platform',
  ];

  for (const name of m2ToolNames) {
    const tool = tools.find((t) => t.definition.name === name);
    assert.ok(tool, `Expected tool ${name} to exist`);
    const missing = collectMissingSchemaDescriptions(tool.jsonSchema);
    assert.deepEqual(missing, [], `Tool ${name} has properties missing description: ${missing.join(', ')}`);
  }

  const platformTool = tools.find((t) => t.definition.name === 'dxos_configure_platform');
  for (const poison of ['accessToken', 'accessTokenHash', 'rotateToken', 'allowSelfApproval']) {
    assert.equal(Object.hasOwn(platformTool.jsonSchema.properties, poison), false, `Poison pill ${poison} must be removed from schema`);
  }
});

test('M2-3: dispatch trap removed, aliases normalized, error hints included, poison pills rejected', async () => {
  const db = makeFakeDb({
    roles: [{ name: 'root', allowAll: true }],
    latticeEmployees: [{ id: 1, userId: 1, organizationId: 'native-ui-lab', active: true }],
    latticeAiProfiles: [{ id: 1, username: 'dxos-architect', organizationId: 'default', enabled: true }],
    latticeAiAuditLogs: [],
    latticeAiQuotaPolicies: [],
    latticeAiQuotaUsage: [],
    workflowManualTasks: [{ id: 55, userId: 1, status: 0, node: { title: 'Duyệt' }, execution: {} }],
  });
  const rootCtx = makeActorCtx(db, { userId: 1, username: 'root-admin', roles: ['root'] });
  const tools = createDxosTools();

  // 1. provision_role_workspace with explicit operation='provision_role_workspace' routes cleanly to baseTool
  const provTool = tools.find((t) => t.definition.name === 'dxos_provision_role_workspace');
  const provRes = await provTool.invoke(rootCtx, {
    operation: 'provision_role_workspace',
    roleTitle: 'Kỹ sư Kho Lạnh',
    portalSlug: 'cold-ops',
    pageTitle: 'Cổng Vận hành Kho lạnh',
    dryRun: true,
  });
  assert.equal(provRes.dryRun, true);
  assert.equal(provRes.planned.portalSlug, 'cold-ops');

  // Unknown operation produces Hợp lệ: [...] hint
  await assert.rejects(
    () => provTool.invoke(rootCtx, { operation: 'unknown_magic_op' }),
    (err) => err.code === 'TOOL_ARGS_INVALID' && /Hợp lệ:/.test(err.message),
  );

  // 2. dxos_my_workflow_tasks defaults action to 'list' and unwraps envelope
  const tasksTool = tools.find((t) => t.definition.name === 'dxos_my_workflow_tasks');
  const taskRes = await tasksTool.invoke(rootCtx, { input: {} });
  assert.equal(taskRes.pendingCount, 1);

  // 3. dxos_orchestrate_enterprise_case defaults mode to 'radar' when omitted
  const caseTool = tools.find((t) => t.definition.name === 'dxos_orchestrate_enterprise_case');
  const radarRes = await caseTool.invoke(rootCtx, {});
  assert.equal(radarRes.mode, 'radar');

  // 4. dxos_configure_workflow normalizes hitPolicy UNIQUE/PRIORITY -> FIRST and rejects unknown ops with hints
  const wfTool = tools.find((t) => t.definition.name === 'dxos_configure_workflow');
  const dmnRes = await wfTool.invoke(rootCtx, {
    input: {
      operation: 'dmn_save_table',
      tableKey: 'test_hit_policy',
      hitPolicy: 'UNIQUE',
      inputsJson: [{ name: 'temp', type: 'number' }],
      outputsJson: [{ name: 'level', type: 'string' }],
      rulesJson: [{ when: { temp: { gt: 0 } }, then: { level: 'high' } }],
      dryRun: true,
    },
  });
  assert.equal(dmnRes.dryRun, true);
  assert.equal(dmnRes.table.hitPolicy, 'FIRST');

  // 5. Poison pills rejected with 403 on dxos_configure_platform
  const platTool = tools.find((t) => t.definition.name === 'dxos_configure_platform');
  await assert.rejects(
    () => platTool.invoke(rootCtx, { action: 'form_list', accessToken: 'tok_leak' }),
    (err) => err.code === 'ZERO_TRUST_TOKEN_FORBIDDEN' && err.status === 403,
  );
  await assert.rejects(
    () => platTool.invoke(rootCtx, { action: 'approval_list_policies', allowSelfApproval: true }),
    (err) => err.code === 'SELF_APPROVAL_BYPASS_FORBIDDEN' && err.status === 403,
  );

  // 6. flattenToolEnvelopeArgs preserves arrays/primitives cleanly
  assert.deepEqual(flattenToolEnvelopeArgs({ input: { a: 1 }, b: 2 }), { b: 2, a: 1 });
});

test('M2-4: notify_test_send SMTP guidance, draftAutomation NL fallback, and CONNECTOR_NOT_CONFIGURED degradation', async () => {
  assert.equal(CONNECTED_APPS_SETUP_URL, '/admin/settings/workflow/connectors');
  assert.equal(isConnectorOfflineOrUnconfiguredError({ code: 'CONNECTOR_NOT_CONFIGURED' }), true);
  assert.equal(isConnectorOfflineOrUnconfiguredError({ code: 'WEBHOOK_GATEWAY_UNREACHABLE' }), true);
  assert.equal(isConnectorOfflineOrUnconfiguredError({ message: 'Chưa cấu hình connector webhook' }), true);

  const db = makeFakeDb({
    roles: [{ name: 'root', allowAll: true }],
    latticeEmployees: [{ id: 1, userId: 1, organizationId: 'native-ui-lab', active: true }],
    latticeAiProfiles: [],
    latticeAiAuditLogs: [],
    latticeAiQuotaPolicies: [],
    latticeAiQuotaUsage: [],
    latticeConnectors: [],
    latticeDecisionTables: [],
  });
  const ctxWithFailingSmtp = makeActorCtx(db, {
    resources: {
      dxosNotify: {
        actions: {
          testSend: {
            handler: async () => {
              throw Object.assign(new Error('SMTP connection not configured (ECONNREFUSED)'), {
                code: 'SMTP_NOT_CONFIGURED',
                status: 503,
              });
            },
          },
        },
      },
    },
  });
  const platTool = createDxosTools().find((t) => t.definition.name === 'dxos_configure_platform');
  const smtpRes = await platTool.invoke(ctxWithFailingSmtp, {
    action: 'notify_test_send',
    channel: 'smtp',
    target: 'ops@example.com',
    dryRun: true,
  });
  assert.equal(smtpRes.ok, false);
  assert.equal(smtpRes.configured, false);
  assert.equal(smtpRes.setupUrl, '/admin/settings/workflow/connectors');
  assert.ok(smtpRes.guidance.includes('/admin/settings/workflow/connectors'));

  // draftAutomation natural-language prompt without app keywords falls back cleanly when aiAssist returns DAG validation error
  assert.equal(hasRoutingFallbackIntent('Cảnh báo nhiệt độ kho lạnh gửi thông báo', { requestedApps: [] }, { mode: 'full' }), true);
  assert.equal(isNonSecurityLlmDagFallbackError({ code: 'LLM_OUTPUT_INVALID', status: 422, message: 'LLM output failed safety/DAG validation after self-repair' }), true);
  assert.equal(isNonSecurityLlmDagFallbackError({ code: 'AUTOMATION_AI_REFUSED', status: 400, message: 'SSRF blocked' }), false);

  const dagFailCtx = {
    app: {
      resourceManager: {
        isDefined: (n) => n === 'dxosAutomations',
        getResource: () => ({
          actions: {
            aiAssist: async () => ({
              ok: false,
              error: 'LLM output failed safety/DAG validation after self-repair',
            }),
          },
        }),
      },
    },
  };
  const deps = {
    val: (r, k) => (typeof r?.get === 'function' ? r.get(k) : r?.[k]),
    failTool: (code, status, msg) => Object.assign(new Error(msg), { code, status }),
    hasRes: (c, n) => c?.app?.resourceManager?.getResource?.(n) || null,
    invokeResourceAction: async (c, resName, actionName, opts) => c.app.resourceManager.getResource(resName).actions[actionName](opts),
    SYSTEM_PROTECTED_COLLECTIONS: new Set(['users', 'roles', 'latticeConnectors']),
  };
  const draft = await runDraftAutomation(
    dagFailCtx,
    db,
    { organizationId: 'native-ui-lab', isAdmin: true },
    { prompt: 'Tạo quy trình cảnh báo nhiệt độ kho lạnh vượt ngưỡng gửi thông báo cho quản lý' },
    deps,
  );
  assert.equal(draft.fallbackMode, 'lattice_flow_v2');
  assert.ok(draft.draftRule && draft.draftRule.ruleKey);
  assert.equal(draft.setupUrl, '/admin/settings/workflow/connectors');
});

test('M2-5: Audit attribution, HITL ASK fallback, and ai_list_profiles org=default visibility', async () => {
  assert.equal(
    resolveAiEmployeeAttribution({ state: { aiEmployee: { username: 'bot-a' } } }, {}),
    'bot-a',
  );
  assert.equal(
    resolveAiEmployeeAttribution({ state: {} }, {}, { actor: { isAdmin: true }, channel: 'mcp' }),
    'dxos-architect',
  );

  // HITL resolveEffectiveToolMode defaults to ASK (not OFF) when profile has toolPermissions map missing target tool
  const hitlDb = makeFakeDb({
    latticeAiProfiles: [
      {
        id: 1,
        username: 'dxos-architect',
        organizationId: 'default',
        enabled: true,
        toolPermissions: { dxos_search_enterprise_context: 'ALLOW' },
      },
    ],
  });
  const mode = await resolveEffectiveToolMode(hitlDb, {
    aiEmployee: 'dxos-architect',
    toolName: 'dxos_configure_platform',
    defaultPermission: 'ASK',
  });
  assert.equal(mode, 'ASK');

  // createAuditedTool records aiEmployee and sees default-org profile
  const db = makeFakeDb({
    roles: [{ name: 'root', allowAll: true }],
    latticeEmployees: [{ id: 1, userId: 1, organizationId: 'native-ui-lab', active: true }],
    latticeAiProfiles: [
      { id: 1, username: 'dxos-architect', nickname: 'Architect', organizationId: 'default', enabled: true, toolPermissions: { dxos_demo_ping: 'ALLOW' } },
      { id: 2, username: 'org-local-ai', nickname: 'Local', organizationId: 'native-ui-lab', enabled: true, allowedRoles: ['ldx_employee'] },
      { id: 3, username: 'other-org-ai', nickname: 'Other', organizationId: 'other-org', enabled: true, allowedRoles: ['ldx_employee'] },
    ],
    latticeAiAuditLogs: [],
    latticeAiQuotaPolicies: [],
    latticeAiQuotaUsage: [],
  });
  const demoTool = createAuditedTool({
    name: 'dxos_demo_ping',
    adminOnly: true,
    defaultPermission: 'ASK',
    schema: { description: 'Demo', properties: { ping: { type: 'string', description: 'Ping text' } } },
    async run(_ctx, _db, _actor, args) {
      return { pong: args.ping || 'ok' };
    },
  });
  const mcpCtx = makeActorCtx(db, { userId: 1, username: 'root-admin', roles: ['root'], channel: 'mcp' });
  const pingRes = await demoTool.invoke(mcpCtx, { ping: 'hello' });
  assert.equal(pingRes.pong, 'hello');
  assert.equal(db.repos.latticeAiAuditLogs.rows.length, 1);
  assert.equal(db.repos.latticeAiAuditLogs.rows[0].aiEmployee, 'dxos-architect');

  // ai_list_profiles returns default + native-ui-lab, excludes other-org
  const platTool = createDxosTools().find((t) => t.definition.name === 'dxos_configure_platform');
  const rootCtx = makeActorCtx(db, { userId: 1, username: 'root-admin', roles: ['root'] });
  const listRes = await platTool.invoke(rootCtx, { action: 'ai_list_profiles' });
  const usernames = listRes.profiles.map((p) => p.username);
  assert.ok(usernames.includes('dxos-architect'));
  assert.ok(usernames.includes('org-local-ai'));
  assert.equal(usernames.includes('other-org-ai'), false);

  // ai_save_profile defaults allowedRoles to include root, admin, ldx_admin, ldx_employee, ldx_manager
  const savedDry = await platTool.invoke(rootCtx, {
    action: 'ai_save_profile',
    username: 'custom-helper-1',
    nickname: 'Helper 1',
    autoBindActiveLlm: false,
    dryRun: true,
  });
  assert.deepEqual(savedDry.profile.allowedRoles, ['root', 'admin', 'ldx_admin', 'ldx_employee', 'ldx_manager']);
});

test('M2-6: 9 new audited admin dxos_configure_platform actions & root/admin privilege locks', async () => {
  for (const act of [
    'users_list',
    'user_assign_roles',
    'employees_list',
    'employee_bind_org_dept',
    'system_settings_get',
    'system_settings_update',
    'ai_list_all_employees',
    'ai_toggle_any_employee',
    'ai_assign_roles',
  ]) {
    assert.ok(CONFIGURE_PLATFORM_ACTIONS.includes(act), `Missing action ${act} in CONFIGURE_PLATFORM_ACTIONS`);
  }

  const db = makeFakeDb({
    users: [
      { id: 1, username: 'root-admin', nickname: 'Root', email: 'root@dx.local', password: 'HASHED_PASSWORD_SECRET', roles: [{ name: 'root' }] },
      { id: 2, username: 'ldx-admin-user', nickname: 'Org Admin', email: 'orgadmin@dx.local', password: 'SECRET_2', roles: [{ name: 'ldx_admin' }] },
      { id: 3, username: 'staff-1', nickname: 'Staff 1', email: 'staff1@dx.local', password: 'SECRET_3', roles: [{ name: 'ldx_employee' }] },
    ],
    roles: [
      { name: 'root', allowAll: true, allowConfigure: true, snippets: ['*'] },
      { name: 'admin', allowAll: true, allowConfigure: true, snippets: ['pm'] },
      { name: 'ldx_admin', allowConfigure: true, snippets: ['pm'] },
      { name: 'ldx_employee', allowConfigure: false, snippets: [] },
      { name: 'ldx_manager', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { id: 1, userId: 1, roleName: 'root' },
      { id: 2, userId: 2, roleName: 'ldx_admin' },
      { id: 3, userId: 3, roleName: 'ldx_employee' },
    ],
    latticeEmployees: [
      { id: 1, userId: 1, code: 'EMP-001', name: 'Root', organizationId: 'native-ui-lab', departmentId: 10, active: true },
      { id: 2, userId: 2, code: 'EMP-002', name: 'Org Admin', organizationId: 'native-ui-lab', departmentId: 10, active: true },
      { id: 3, userId: 3, code: 'EMP-003', name: 'Staff 1', organizationId: 'native-ui-lab', departmentId: 10, active: true },
    ],
    departments: [
      { id: 10, title: 'Vận hành', organizationId: 'native-ui-lab' },
      { id: 11, title: 'Kho lạnh', organizationId: 'native-ui-lab' },
    ],
    systemSettings: [
      { id: 1, title: 'LatticeDX', appLang: 'vi-VN', smtpPassword: 'DO_NOT_LEAK_SMTP_PASS', apiKey: 'DO_NOT_LEAK' },
    ],
    latticeAiProfiles: [
      { id: 1, username: 'dxos-architect', nickname: 'Architect', organizationId: 'default', enabled: true, isAdminBuilder: true, allowSubAgentDispatch: true, allowedRoles: ['root', 'admin'] },
      { id: 2, username: 'custom-ai-1', nickname: 'Custom AI', organizationId: 'native-ui-lab', enabled: true, isAdminBuilder: false, allowSubAgentDispatch: false, allowedRoles: ['ldx_employee'] },
    ],
    aiEmployees: [
      { id: 1, username: 'dxos-architect', nickname: 'Architect', organizationId: 'default', enabled: true },
      { id: 2, username: 'custom-ai-1', nickname: 'Custom AI', organizationId: 'native-ui-lab', enabled: true },
    ],
    rolesAiEmployees: [],
    latticeAiAuditLogs: [],
    latticeAiQuotaPolicies: [],
    latticeAiQuotaUsage: [],
  });

  const platTool = createDxosTools().find((t) => t.definition.name === 'dxos_configure_platform');
  const rootCtx = makeActorCtx(db, { userId: 1, username: 'root-admin', roles: ['root'] });
  const ldxAdminCtx = makeActorCtx(db, { userId: 2, username: 'ldx-admin-user', roles: ['ldx_admin'] });

  // 1. users_list excludes passwords & secrets
  const usersRes = await platTool.invoke(rootCtx, { action: 'users_list' });
  assert.equal(usersRes.count, 3);
  for (const u of usersRes.users) {
    assert.equal(u.password, undefined);
    assert.equal(u.secret, undefined);
  }

  // 2. user_assign_roles works + audited, and ldx_admin cannot escalate to root/admin
  await assert.rejects(
    () => platTool.invoke(ldxAdminCtx, { action: 'user_assign_roles', userId: 3, roles: ['root'] }),
    (err) => err.code === 'PRIVILEGE_ESCALATION_FORBIDDEN' && err.status === 403,
  );
  const roleRes = await platTool.invoke(ldxAdminCtx, {
    action: 'user_assign_roles',
    userId: 3,
    roles: ['ldx_manager'],
    mode: 'add',
  });
  assert.equal(roleRes.applied, true);
  assert.ok(roleRes.roles.includes('ldx_manager'));
  assert.ok(roleRes.roles.includes('ldx_employee'));

  // 3. employees_list + employee_bind_org_dept
  const empsRes = await platTool.invoke(rootCtx, { action: 'employees_list', search: 'EMP-003' });
  assert.equal(empsRes.count, 1);
  const bindRes = await platTool.invoke(rootCtx, {
    action: 'employee_bind_org_dept',
    employeeId: 3,
    departmentId: 11,
    position: 'Trưởng ca Kho lạnh',
  });
  assert.equal(bindRes.applied, true);
  assert.equal(bindRes.employee.departmentId, 11);
  assert.equal(bindRes.employee.position, 'Trưởng ca Kho lạnh');

  // 4. system_settings_get excludes secrets, system_settings_update locked to root/admin
  const getSet = await platTool.invoke(ldxAdminCtx, { action: 'system_settings_get' });
  assert.equal(getSet.settings.title, 'LatticeDX');
  assert.equal(getSet.settings.smtpPassword, undefined);
  assert.equal(getSet.settings.apiKey, undefined);

  await assert.rejects(
    () => platTool.invoke(ldxAdminCtx, { action: 'system_settings_update', title: 'Hacked' }),
    (err) => err.code === 'ROOT_OR_ADMIN_REQUIRED' && err.status === 403,
  );
  const updSet = await platTool.invoke(rootCtx, { action: 'system_settings_update', title: 'LatticeDX v0.5', appLang: 'vi-VN' });
  assert.equal(updSet.applied, true);
  assert.equal(updSet.settings.title, 'LatticeDX v0.5');

  // 5. ai_list_all_employees, ai_toggle_any_employee, ai_assign_roles
  const allAi = await platTool.invoke(rootCtx, { action: 'ai_list_all_employees', includeBuiltIn: true });
  assert.ok(allAi.count >= 2);

  const toggleRes = await platTool.invoke(rootCtx, { action: 'ai_toggle_any_employee', username: 'custom-ai-1', enabled: false });
  assert.equal(toggleRes.applied, true);
  assert.equal(db.repos.latticeAiProfiles.rows.find((p) => p.username === 'custom-ai-1').enabled, false);

  await assert.rejects(
    () => platTool.invoke(ldxAdminCtx, { action: 'ai_assign_roles', username: 'custom-ai-1', isAdminBuilder: true }),
    (err) => err.code === 'PRIVILEGE_ESCALATION_FORBIDDEN' && err.status === 403,
  );
  await assert.rejects(
    () => platTool.invoke(ldxAdminCtx, { action: 'ai_assign_roles', username: 'custom-ai-1', allowSubAgentDispatch: true }),
    (err) => err.code === 'PRIVILEGE_ESCALATION_FORBIDDEN' && err.status === 403,
  );
  const aiAssignRes = await platTool.invoke(rootCtx, {
    action: 'ai_assign_roles',
    username: 'custom-ai-1',
    roles: ['ldx_employee', 'ldx_manager'],
    allowSubAgentDispatch: true,
  });
  assert.equal(aiAssignRes.applied, true);

  // Verify audit logs captured for privileged mutations
  assert.ok(db.repos.latticeAiAuditLogs.rows.length >= 4);
});

test('M2-7 (Gate 2 fixes): built-in bot admin, cross-tenant ai_list_all_employees isolation, system_settings XSS/SSRF, HITL spoofing & proto pollution', async () => {
  const db = makeFakeDb({
    users: [
      { id: 1, username: 'root-admin', nickname: 'Root', roles: [{ name: 'root' }] },
      { id: 2, username: 'ldx-admin-a', nickname: 'Org A Admin', roles: [{ name: 'ldx_admin' }] },
      { id: 3, username: 'staff-a', nickname: 'Staff A', roles: [{ name: 'ldx_employee' }] },
    ],
    roles: [
      { name: 'root', allowAll: true, allowConfigure: true, snippets: ['*'] },
      { name: 'ldx_admin', allowConfigure: true, snippets: ['pm'] },
      { name: 'ldx_employee', allowConfigure: false, snippets: [] },
      { name: 'ldx_manager', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { id: 1, userId: 1, roleName: 'root' },
      { id: 2, userId: 2, roleName: 'ldx_admin' },
      { id: 3, userId: 3, roleName: 'ldx_employee' },
    ],
    latticeEmployees: [
      { id: 1, userId: 1, code: 'EMP-1', name: 'Root', organizationId: 'org-a', active: true },
      { id: 2, userId: 2, code: 'EMP-2', name: 'Admin A', organizationId: 'org-a', active: true },
      { id: 3, userId: 3, code: 'EMP-3', name: 'Staff A', organizationId: 'org-a', active: true },
    ],
    latticeServiceTickets: [],
    latticeAiApprovalQueue: [],
    systemSettings: [
      { id: 1, title: 'LatticeDX', appLang: 'vi-VN' },
    ],
    latticeAiProfiles: [
      { id: 1, username: 'dxos-architect', nickname: 'Architect', organizationId: 'default', enabled: true, isAdminBuilder: true, allowedRoles: ['root', 'admin'], toolPermissions: { dxos_execute_record_action: 'ALLOW' } },
      { id: 2, username: 'dxos-coordinator', nickname: 'Coordinator', organizationId: 'default', enabled: true, isAdminBuilder: false, allowedRoles: ['root', 'admin', 'ldx_employee'] },
      { id: 3, username: 'bot-org-a', nickname: 'Bot A', organizationId: 'org-a', enabled: true, allowedRoles: ['ldx_employee'] },
      { id: 4, username: 'secret-bot-org-b', nickname: 'Secret Bot B', organizationId: 'org-b', enabled: true, allowedRoles: ['ldx_employee'] },
    ],
    aiEmployees: [
      { id: 1, username: 'atlas', nickname: 'Atlas', position: 'Assistant', organizationId: 'default', enabled: true, builtIn: true },
      { id: 2, username: 'secret-bot-org-b', nickname: 'Secret Bot B', organizationId: 'org-b', enabled: true, builtIn: false },
      { id: 3, username: 'unlisted-org-b-bot', nickname: 'Org B Only', organizationId: 'org-b', enabled: true, builtIn: false },
    ],
    rolesAiEmployees: [],
    latticeAiAuditLogs: [],
    latticeAiQuotaPolicies: [],
    latticeAiQuotaUsage: [],
  });

  const tools = createDxosTools();
  const platTool = tools.find((t) => t.definition.name === 'dxos_configure_platform');
  const execTool = tools.find((t) => t.definition.name === 'dxos_execute_record_action');
  const searchTool = tools.find((t) => t.definition.name === 'dxos_search_enterprise_context');
  const wfTool = tools.find((t) => t.definition.name === 'dxos_configure_workflow');

  const rootCtx = makeActorCtx(db, { userId: 1, username: 'root-admin', roles: ['root'], orgId: 'org-a' });
  const ldxAdminCtx = makeActorCtx(db, { userId: 2, username: 'ldx-admin-a', roles: ['ldx_admin'], orgId: 'org-a' });
  const empCtx = makeActorCtx(db, { userId: 3, username: 'staff-a', roles: ['ldx_employee'], orgId: 'org-a' });

  // 1. Built-in NocoBase bot ("atlas") in aiEmployees without latticeAiProfiles row
  const toggleAtlas = await platTool.invoke(rootCtx, { action: 'ai_toggle_any_employee', username: 'atlas', enabled: false });
  assert.equal(toggleAtlas.applied, true);
  assert.equal(toggleAtlas.builtIn, true);
  assert.equal(db.repos.aiEmployees.rows.find((r) => r.username === 'atlas').enabled, false);

  const assignAtlas = await platTool.invoke(rootCtx, { action: 'ai_assign_roles', username: 'atlas', roles: ['ldx_employee', 'ldx_manager'] });
  assert.equal(assignAtlas.applied, true);
  assert.equal(assignAtlas.builtIn, true);
  assert.deepEqual(
    db.repos.rolesAiEmployees.rows.filter((r) => r.aiEmployee === 'atlas').map((r) => r.roleName),
    ['ldx_employee', 'ldx_manager'],
  );

  // 2. Cross-tenant leak fix in ai_list_all_employees({ includeBuiltIn: true }) for ldx_admin
  const ldxAll = await platTool.invoke(ldxAdminCtx, { action: 'ai_list_all_employees', includeBuiltIn: true });
  const ldxNames = ldxAll.employees.map((e) => e.username);
  assert.ok(ldxNames.includes('bot-org-a'));
  assert.ok(ldxNames.includes('atlas'));
  assert.equal(ldxNames.includes('secret-bot-org-b'), false, 'Other org custom profile must NOT leak via aiEmployees fallback');
  assert.equal(ldxNames.includes('unlisted-org-b-bot'), false, 'Non-builtIn aiEmployees row must NOT leak');

  // 3. system_settings_update XSS & SSRF validation
  await assert.rejects(
    () => platTool.invoke(rootCtx, { action: 'system_settings_update', title: '<script>alert(1)</script>' }),
    (err) => err.code === 'SYSTEM_SETTINGS_XSS_BLOCKED' && err.status === 400,
  );
  await assert.rejects(
    () => platTool.invoke(rootCtx, { action: 'system_settings_update', appLang: 'invalid locale!' }),
    (err) => err.code === 'SYSTEM_SETTINGS_LANG_INVALID' && err.status === 400,
  );
  for (const unsafeLogo of [
    'javascript:alert(1)',
    { url: 'data:text/html,<script>alert(1)</script>' },
    { url: 'http://169.254.169.254/latest/meta-data' },
    { url: 'http://127.0.0.1:8080/logo.png' },
    { url: '//evil.example.com/logo.png' },
  ]) {
    await assert.rejects(
      () => platTool.invoke(rootCtx, { action: 'system_settings_update', logo: unsafeLogo }),
      (err) => err.status === 400,
    );
  }
  const okLogo = await platTool.invoke(rootCtx, {
    action: 'system_settings_update',
    title: 'LatticeDX ColdChain',
    appLang: 'en-US',
    logo: { url: '/images/brand-logo.png' },
  });
  assert.equal(okLogo.applied, true);
  assert.equal(okLogo.settings.logo.url, '/images/brand-logo.png');

  // 4. Privilege escalation & HITL spoofing blocks
  await assert.rejects(
    () => platTool.invoke(ldxAdminCtx, { action: 'ai_assign_roles', username: 'dxos-coordinator', roles: ['ldx_employee'] }),
    (err) => err.code === 'PROTECTED_PROFILE_FORBIDDEN' && err.status === 403,
  );
  await assert.rejects(
    () => platTool.invoke(ldxAdminCtx, { action: 'employee_bind_org_dept', employeeId: 3, userId: 1 }),
    (err) => err.code === 'PRIVILEGE_ESCALATION_FORBIDDEN' && err.status === 403,
  );
  await assert.rejects(
    () => platTool.invoke(ldxAdminCtx, { action: 'employee_bind_org_dept', employeeId: 3, userId: 9999 }),
    (err) => err.code === 'USER_NOT_FOUND' && err.status === 404,
  );

  // Non-admin ldx_employee spoofing dxos-architect via args OR header must be rejected 403 (never bypass HITL)
  await assert.rejects(
    () => execTool.invoke(empCtx, {
      collection: 'latticeServiceTickets',
      operation: 'create',
      values: { code: 'T-1', name: 'Spoof attempt' },
      aiEmployee: 'dxos-architect',
    }),
    (err) => err.code === 'AI_EMPLOYEE_ROLE_FORBIDDEN' && err.status === 403,
  );
  const spoofHeaderCtx = {
    ...empCtx,
    headers: { 'x-dxos-ai-employee': 'dxos-architect' },
    request: { headers: { 'x-dxos-ai-employee': 'dxos-architect' } },
  };
  await assert.rejects(
    () => execTool.invoke(spoofHeaderCtx, {
      collection: 'latticeServiceTickets',
      operation: 'create',
      values: { code: 'T-2', name: 'Header spoof attempt' },
    }),
    (err) => err.code === 'AI_EMPLOYEE_ROLE_FORBIDDEN' && err.status === 403,
  );

  // 5. Prototype pollution via envelope wrappers rejected cleanly
  const protoInput = JSON.parse('{"input":{"__proto__":{"polluted":true},"query":"cold"}}');
  assert.throws(
    () => flattenToolEnvelopeArgs(protoInput),
    (err) => err.code === 'TOOL_PROTO_POLLUTION_BLOCKED' && err.status === 400,
  );
  await assert.rejects(
    () => searchTool.invoke(empCtx, JSON.parse('{"input":{"__proto__":{"polluted":true},"query":"cold"}}')),
    (err) => err.code === 'TOOL_PROTO_POLLUTION_BLOCKED' && err.status === 400,
  );
  await assert.rejects(
    () => wfTool.invoke(rootCtx, JSON.parse('{"input":{"__proto__":{"polluted":true},"operation":"listAutomations"}}')),
    (err) => err.code === 'AUTOMATION_AI_REFUSED' && err.status === 400,
  );
  await assert.rejects(
    () => platTool.invoke(rootCtx, JSON.parse('{"input":{"__proto__":{"polluted":true},"action":"form_list"}}')),
    (err) => err.code === 'PLATFORM_PROTO_POLLUTION_BLOCKED' && err.status === 400,
  );
  assert.equal(({}).polluted, undefined);

  // 6. CodeQL polynomial ReDoS regression on notify_test_send SMTP check
  const redosCtx = makeActorCtx(db, {
    userId: 1,
    username: 'root-admin',
    roles: ['root'],
    orgId: 'org-a',
    resources: {
      dxosNotify: {
        actions: {
          testSend: {
            handler: async () => ({
              ok: true,
              message: 'smtp not '.repeat(3000),
            }),
          },
        },
      },
    },
  });
  const t0 = Date.now();
  const redosRes = await platTool.invoke(redosCtx, {
    action: 'notify_test_send',
    channel: 'smtp',
    target: 'ops@example.com',
    dryRun: true,
  });
  const elapsedMs = Date.now() - t0;
  assert.ok(elapsedMs < 500, `Expected linear-time SMTP error check, took ${elapsedMs}ms`);
  assert.equal(redosRes.setupUrl, '/admin/settings/workflow/connectors');
});

test('M2-8 (Challenger 4 fix): dxos_graph_impact_analysis dynamically traverses readable latticeCustom* collections & workOrderCode/claimCode', async () => {
  const db = makeFakeDb({
    roles: [{ name: 'root', allowAll: true }],
    latticeEmployees: [{ id: 1, userId: 1, organizationId: 'native-ui-lab', active: true }],
    latticeStockLots: [
      { id: 10, lotCode: 'LOT-V100-MKT-HOLD', organizationId: 'native-ui-lab', status: 'hold' },
    ],
    latticeCustomWorkOrders: [
      { id: 2, workOrderCode: 'WO-MMC-001', title: 'Sửa máy nén buồng lạnh', organizationId: 'native-ui-lab', status: 'open' },
    ],
    latticeCustomPartnerClaims: [
      { id: 2, claimCode: 'CLM-MMC-001', title: 'Bồi thường sai lệch nhiệt độ', organizationId: 'native-ui-lab', status: 'open' },
    ],
    latticeDataLineage: [
      {
        id: 1,
        organizationId: 'native-ui-lab',
        sourceCollection: 'latticeStockLots',
        sourceRecordId: 'LOT-V100-MKT-HOLD',
        targetCollection: 'latticeCustomWorkOrders',
        targetRecordId: '2',
        relationType: 'triggered_work_order',
      },
      {
        id: 2,
        organizationId: 'native-ui-lab',
        sourceCollection: 'latticeStockLots',
        sourceRecordId: '10',
        targetCollection: 'latticeCustomPartnerClaims',
        targetRecordId: 'CLM-MMC-001',
        relationType: 'triggered_claim',
      },
    ],
    latticeAiAuditLogs: [],
    latticeAiQuotaPolicies: [],
    latticeAiQuotaUsage: [],
  });

  const graphTool = createDxosTools().find((t) => t.definition.name === 'dxos_graph_impact_analysis');
  const rootCtx = makeActorCtx(db, { userId: 1, username: 'root-admin', roles: ['root'], orgId: 'native-ui-lab' });

  const graphRes = await graphTool.invoke(rootCtx, {
    collection: 'latticeStockLots',
    recordCode: 'LOT-V100-MKT-HOLD',
    maxDepth: 2,
  });
  const nodeKeys = graphRes.nodes.map((n) => n.key);
  assert.ok(nodeKeys.includes('latticeCustomWorkOrders:2'), `Expected latticeCustomWorkOrders:2 in ${nodeKeys.join(', ')}`);
  assert.ok(nodeKeys.includes('latticeCustomPartnerClaims:2'), `Expected latticeCustomPartnerClaims:2 in ${nodeKeys.join(', ')}`);
  const woNode = graphRes.nodes.find((n) => n.key === 'latticeCustomWorkOrders:2');
  const clmNode = graphRes.nodes.find((n) => n.key === 'latticeCustomPartnerClaims:2');
  assert.equal(woNode.code, 'WO-MMC-001');
  assert.equal(clmNode.code, 'CLM-MMC-001');
});

test('M2-9 (Gate 1 S06 fix): isNonSecurityLlmDagFallbackError allows LatticeFlow v2 fallback when AUTOMATION_AI_REFUSED wraps non-security DAG failure, while blocking SSRF/security', async () => {
  assert.equal(
    isNonSecurityLlmDagFallbackError({
      code: 'AUTOMATION_AI_REFUSED',
      status: 400,
      message: 'LLM output failed safety/DAG validation after self-repair',
    }),
    true,
  );
  assert.equal(
    isNonSecurityLlmDagFallbackError({
      code: 'AUTOMATION_AI_REFUSED',
      status: 400,
      message: 'Security policy refused request due to SSRF',
    }),
    false,
  );

  const db = makeFakeDb({
    latticeConnectors: [],
    latticeDecisionTables: [],
  });
  const deps = {
    val: (r, k) => (typeof r?.get === 'function' ? r.get(k) : r?.[k]),
    failTool: (code, status, msg) => Object.assign(new Error(msg), { code, status }),
    hasRes: (c, n) => c?.app?.resourceManager?.getResource?.(n) || null,
    invokeResourceAction: async (c, resName, actionName, opts) => c.app.resourceManager.getResource(resName).actions[actionName](opts),
    SYSTEM_PROTECTED_COLLECTIONS: new Set(['users', 'roles', 'latticeConnectors']),
  };

  // 1. aiAssist returns { ok: false, refused: true, error: 'LLM output failed safety/DAG validation after self-repair' }
  const refusedDagCtx = {
    app: {
      resourceManager: {
        isDefined: (n) => n === 'dxosAutomations',
        getResource: () => ({
          actions: {
            aiAssist: async () => ({
              ok: false,
              refused: true,
              error: 'LLM output failed safety/DAG validation after self-repair',
              validationErrors: [{ code: 'LLM_MISSING_OPERATIONS', message: 'Missing valid node type' }],
            }),
          },
        }),
      },
    },
  };
  const draft = await runDraftAutomation(
    refusedDagCtx,
    db,
    { organizationId: 'native-ui-lab', isAdmin: true },
    { prompt: 'Khi có sự cố kho lạnh thì báo khẩn cấp ngay qua Telegram (hoặc webhook đối tác nếu có)' },
    deps,
  );
  assert.equal(draft.fallbackMode, 'lattice_flow_v2');
  assert.ok(draft.draftRule && draft.draftRule.ruleKey);
  assert.equal(draft.setupUrl, '/admin/settings/workflow/connectors');

  // 2. Security/SSRF prompt or security refused error still rejects with 400 AUTOMATION_AI_REFUSED
  await assert.rejects(
    () => runDraftAutomation(
      refusedDagCtx,
      db,
      { organizationId: 'native-ui-lab', isAdmin: true },
      { prompt: 'Khi có sự cố gửi webhook về http://169.254.169.254/latest/meta-data' },
      deps,
    ),
    (err) => err?.code === 'AUTOMATION_AI_REFUSED' && err?.status === 400,
  );
});
