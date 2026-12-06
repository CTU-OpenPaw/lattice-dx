/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { defineToolSchema } = require('./schema-helper');
const { recordAiAuditLog, redactAuditText, normalizeToolPermissionsMap, resolveDefaultOrganizationId } = require('./ai-schemas');
const { runWithTenantRls, runWithSystemRlsBypass } = require('./ai-rls');
const { resolveEffectiveToolMode, buildDiffPreview, enqueueAiApproval } = require('./ai-hitl');
const {
  redactPiiText,
  redactPiiDeep,
  estimateTokens,
  normalizeTokenUsage,
  estimateCostUsd,
  checkAndConsumeAiQuotaPersistent,
  recordQuotaUsagePersistent,
} = require('./ai-governance');
const { createBuilderTools } = require('./ai-builder-tools');
const { createOperationalTools } = require('./ai-operational-tools');
const { createSurfaceAndCreativeTools } = require('./ai-surface-creative-tools');
const {
  MEMORY_TOOL_NAMES,
  MEMORY_TOOL_DEFINITIONS,
  recallMemories,
  buildMemoryContextPrompt,
  executeMemoryTool,
} = require('./ai-memory');
const {
  DXOS_DOMAIN_SKILL_NAMES,
  getDxosSkillPlaybook,
  registerDxosDomainSkills,
} = require('./skills');
const {
  orchestrateEnterpriseAppBuild,
  verifyEnterpriseApp,
  listBuiltApps,
  rebuildEnterpriseApp,
  exportAppBundle,
  teardownBuiltApp,
  planEnterpriseApp,
  patchEnterpriseApp,
  rollbackEnterpriseApp,
} = require('./app-builder-orchestrator');

const ORCHESTRATOR_OPS = new Set([
  'build_enterprise_app',
  'verify_app',
  'list_built_apps',
  'rebuild_enterprise_app',
  'export_app_bundle',
  'teardown_built_app',
  'plan_enterprise_app',
  'patch_enterprise_app',
  'rollback_enterprise_app',
]);

const ADMIN_BUILDER_TOOL_NAMES = [
  'dxos_inspect_architecture',
  'dxos_recommend_page_blueprint',
  'dxos_design_creative_block',
  'dxos_compose_page_blocks',
  'dxos_snapshot_or_rollback_page',
  'dxos_provision_role_workspace',
  'dxos_manage_portal_and_acl',
  'dxos_extend_collection_schema',
  'dxos_manage_rbac_permissions',
  'dxos_deploy_workflow',
  'dxos_configure_workflow',
  'dxos_configure_platform',
];

const OPERATIONAL_TOOL_NAMES = [
  'dxos_search_enterprise_context',
  'dxos_execute_record_action',
  'dxos_my_workflow_tasks',
  'dxos_orchestrate_enterprise_case',
  'dxos_graph_impact_analysis',
  'dxos_alarm_action',
  'dxos_export_report',
];

const SKILL_TOOL_NAMES = [
  'dxos_get_playbook',
];

const WRITABLE_BUSINESS_COLLECTIONS = new Set([
  'latticeServiceTickets',
  'latticeOrders',
  'latticeRequests',
  'latticeParaDocuments',
]);

const PROTECTED_SERVER_FIELDS = new Set([
  'id', 'createdAt', 'updatedAt', 'organizationId', 'status', 'version',
  'requesterId', 'assigneeId', 'ownerId', 'decisionReason', 'resolutionNote', 'handlerId',
]);

const SYSTEM_PROTECTED_COLLECTIONS = new Set([
  'users', 'roles', 'rolesUsers', 'apiKeys', 'authenticators', 'migrations',
  'applicationPlugins', 'applicationTokens', 'sessions',
  'aiSettings', 'aiEmployees', 'aiMcpClients', 'rolesAiEmployees',
  'latticeAiAuditLogs', 'latticeAiProfiles', 'latticeAiQuotaUsage', 'latticeAiQuotaPolicies', 'latticeUiSnapshots',
  'dataSourcesRoles', 'dataSourcesRolesResources', 'dataSourcesRolesResourcesActions',
  'dataSourcesRolesResourcesScopes',
  'llmServices', 'rolesDesktopRoutes', 'desktopRoutes', 'uiLayouts',
  'workflows', 'flow_nodes', 'collections', 'fields',
  'latticeNotifications', 'latticeSlaPolicies', 'latticeAiApprovalQueue', 'latticeParaChunks',
  'latticeBuiltApps',
  'latticeAiMemory',
  'latticeAiTraces',
  'latticeAutomationRuleVersions',
  'latticeA2aTasks',
  'latticeApprovalPolicies',
  'latticeApprovalRequests',
  'latticeNotificationDeliveries',
  'latticePublicForms',
]);
const SYSTEM_PROTECTED_COLLECTIONS_LOWER = new Set(
  [...SYSTEM_PROTECTED_COLLECTIONS].map((c) => c.toLowerCase()),
);

function isProtectedCollection(name) {
  const s = String(name || '').trim();
  return SYSTEM_PROTECTED_COLLECTIONS.has(s) || SYSTEM_PROTECTED_COLLECTIONS_LOWER.has(s.toLowerCase());
}

const CUSTOM_COLLECTION_RE = /^latticeCustom[A-Z][A-Za-z0-9]{1,40}$/;
const FIELD_NAME_RE = /^[a-z][a-zA-Z0-9_]{1,48}$/;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const ALLOWED_BLOCK_MODELS = [
  'DxosPortalHeroBlockModel', 'DxosKpiMetricBlockModel', 'DxosContextTelemetryBlockModel',
  'DxosAiProposalBlockModel', 'DxosWorkflowTasksBlockModel', 'DxosParaVaultBlockModel',
  'DxosCreativeStudioBlockModel', 'DxosRecordWorkbenchBlockModel',
  'DxosWebGisBlockModel', 'DxosKanbanScheduleBlockModel', 'DxosWmsOpsBlockModel', 'DxosBiChartBlockModel',
  'TableBlockModel', 'CreateFormModel', 'EditFormModel', 'DetailsBlockModel',
  'FilterFormModel', 'KanbanBlockModel', 'ChartBlockModel', 'CalendarBlockModel',
  'ListBlockModel', 'GridCardBlockModel', 'MarkdownBlockModel', 'ActionPanelBlockModel',
  'table', 'createForm', 'editForm', 'details', 'filterForm', 'kanban', 'chart', 'calendar', 'list', 'gridCard', 'markdown', 'actionPanel',
];
const SEARCHABLE_COLLECTIONS = [
  'latticeOrders', 'latticeRequests', 'latticeServiceTickets',
  'latticeIncidentCases', 'latticeAssets', 'latticeParaDocuments',
  'latticeStockLots', 'latticeDecisionTables', 'latticeOrderLines', 'latticeEpodRecords',
];

const val = (row, key) => (typeof row?.get === 'function' ? row.get(key) : row?.[key]);

function failTool(code, status, message) {
  return Object.assign(new Error(message || code), { code, status });
}

const FORBIDDEN_PROTO_KEYS_CORE = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainObjectCore(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function assertNoProtoKeysCore(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 10) return;
  if (Array.isArray(obj)) {
    for (const item of obj) assertNoProtoKeysCore(item, depth + 1);
    return;
  }
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_PROTO_KEYS_CORE.has(key)) {
      throw failTool('TOOL_PROTO_POLLUTION_BLOCKED', 400, `Phát hiện khóa đối tượng bị cấm "${key}".`);
    }
    assertNoProtoKeysCore(obj[key], depth + 1);
  }
}

function flattenToolEnvelopeArgs(rawArgs, { preserveKeys = [] } = {}) {
  if (!isPlainObjectCore(rawArgs)) return rawArgs;
  assertNoProtoKeysCore(rawArgs);
  const preserve = new Set(preserveKeys);
  const next = {};
  for (const [k, v] of Object.entries(rawArgs)) {
    if (FORBIDDEN_PROTO_KEYS_CORE.has(k)) continue;
    next[k] = v;
  }
  for (const wrapperKey of ['input', 'context', 'payload']) {
    if (preserve.has(wrapperKey)) continue;
    const inner = next[wrapperKey];
    if (isPlainObjectCore(inner)) {
      for (const [k, v] of Object.entries(inner)) {
        if (FORBIDDEN_PROTO_KEYS_CORE.has(k)) continue;
        if (!Object.hasOwn(next, k) || next[k] === undefined) {
          next[k] = v;
        }
      }
      delete next[wrapperKey];
    }
  }
  return next;
}

function parseAllowedRolesValue(rawRoles) {
  if (Array.isArray(rawRoles)) {
    return rawRoles.map((r) => String(r || '').trim()).filter(Boolean);
  }
  if (typeof rawRoles === 'string' && rawRoles.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(rawRoles);
      if (Array.isArray(parsed)) return parsed.map((r) => String(r || '').trim()).filter(Boolean);
    } catch {}
  }
  return [];
}

function hasExplicitAiEmployeeCandidate(ctx, rawArgs = {}) {
  const candidates = [
    ctx?.state?.dxosAiUsername,
    typeof ctx?.state?.aiEmployee === 'string' ? ctx.state.aiEmployee : ctx?.state?.aiEmployee?.username,
    ctx?.state?.agentId,
    typeof ctx?.state?.currentAiEmployee === 'string' ? ctx.state.currentAiEmployee : ctx?.state?.currentAiEmployee?.username,
    ctx?.action?.params?.aiEmployee,
    ctx?.headers?.['x-dxos-ai-employee'],
    ctx?.request?.headers?.['x-dxos-ai-employee'],
    isPlainObjectCore(rawArgs) ? rawArgs.aiEmployee : null,
  ];
  return candidates.some((c) => Boolean(String(c || '').trim()));
}

async function verifyAuthorizedAiEmployeeProfile(db, actor, candidateUsername, spec = null, { explicit = true } = {}) {
  const aiEmployeeName = String(candidateUsername || '').trim().toLowerCase();
  if (!aiEmployeeName) return null;
  const actorRoles = new Set((Array.isArray(actor?.roleNames) ? actor.roleNames : []).map((r) => String(r || '').trim()).filter(Boolean));
  const isAdminCaller = Boolean(
    actor?.isRoot
    || actor?.isAdmin
    || actorRoles.has('root')
    || actorRoles.has('admin')
    || actorRoles.has('ldx_admin'),
  );
  if (aiEmployeeName === 'dxos-architect' && !isAdminCaller) {
    if (explicit) {
      throw failTool('AI_EMPLOYEE_ROLE_FORBIDDEN', 403, 'Vai trò hiện tại không được phép sử dụng nhân sự AI quản trị "dxos-architect".');
    }
    return null;
  }
  const profRepo = db?.getRepository?.('latticeAiProfiles');
  if (profRepo && typeof profRepo.findOne === 'function') {
    const profile = await runWithSystemRlsBypass(db, () => profRepo.findOne({ filter: { username: aiEmployeeName } }));
    const matchedUsername = String(val(profile, 'username') || '').trim().toLowerCase();
    if (profile && (!matchedUsername || matchedUsername === aiEmployeeName)) {
      const profileOrg = String(val(profile, 'organizationId') || '').trim();
      if (profileOrg && profileOrg !== 'default' && profileOrg !== actor?.organizationId && !actor?.isRoot) {
        if (explicit) {
          throw failTool('DXOS_ORG_MISMATCH', 403, `Hồ sơ AI "${aiEmployeeName}" không thuộc phạm vi tổ chức hiện tại.`);
        }
        return null;
      }
      if (val(profile, 'isAdminBuilder') === true && !isAdminCaller) {
        if (explicit) {
          throw failTool('AI_EMPLOYEE_ROLE_FORBIDDEN', 403, `Vai trò hiện tại không được phép sử dụng nhân sự AI quản trị "${aiEmployeeName}".`);
        }
        return null;
      }
      const allowedRoles = parseAllowedRolesValue(val(profile, 'allowedRoles') ?? val(profile, 'allowedRolesJson'));
      if (allowedRoles.length > 0 && !actor?.isRoot && !allowedRoles.some((r) => actorRoles.has(r))) {
        if (explicit) {
          throw failTool('AI_EMPLOYEE_ROLE_FORBIDDEN', 403, `Vai trò hiện tại không có quyền sử dụng hồ sơ AI "${aiEmployeeName}".`);
        }
        return null;
      }
      if (val(profile, 'enabled') === false) {
        throw failTool('TOOL_PERMISSION_OFF', 403, `Hồ sơ AI "${aiEmployeeName}" đang bị vô hiệu hóa.`);
      }
      const rawPerms = val(profile, 'toolPermissions') ?? val(profile, 'toolPermissionsJson');
      if (spec?.name && rawPerms && (typeof rawPerms === 'object' || typeof rawPerms === 'string')) {
        const perms = normalizeToolPermissionsMap(rawPerms);
        if (Object.prototype.hasOwnProperty.call(perms, spec.name) && String(perms[spec.name] || '').trim().toUpperCase() === 'OFF') {
          throw failTool('TOOL_PERMISSION_OFF', 403, `Công cụ ${spec.name} đang tắt trên hồ sơ AI này.`);
        }
      }
    }
  }
  return aiEmployeeName;
}

function resolveAiEmployeeAttribution(ctx, rawArgs = {}, { actor = null, spec = null, channel = '' } = {}) {
  const candidates = [
    ctx?.state?.dxosAiUsername,
    typeof ctx?.state?.aiEmployee === 'string' ? ctx.state.aiEmployee : ctx?.state?.aiEmployee?.username,
    ctx?.state?.agentId,
    typeof ctx?.state?.currentAiEmployee === 'string' ? ctx.state.currentAiEmployee : ctx?.state?.currentAiEmployee?.username,
    ctx?.action?.params?.aiEmployee,
    ctx?.headers?.['x-dxos-ai-employee'],
    ctx?.request?.headers?.['x-dxos-ai-employee'],
    isPlainObjectCore(rawArgs) ? rawArgs.aiEmployee : null,
  ];
  for (const cand of candidates) {
    const clean = String(cand || '').trim();
    if (clean) return clean;
  }
  const roleSet = new Set([
    ...(Array.isArray(actor?.roleNames) ? actor.roleNames : []),
    ...(Array.isArray(ctx?.state?.currentRoles) ? ctx.state.currentRoles : []),
    ...(ctx?.state?.currentRole ? [ctx.state.currentRole] : []),
  ].map((r) => String(r || '').trim()).filter(Boolean));
  const isAdminCtx = Boolean(
    actor?.isAdmin
    || actor?.isRoot
    || spec?.adminOnly
    || roleSet.has('root')
    || roleSet.has('admin')
    || roleSet.has('ldx_admin'),
  );
  if (isAdminCtx) return 'dxos-architect';
  if (channel === 'mcp-enterprise' || channel === 'mcp-itot') return 'dxos-coordinator';
  return null;
}

function formatSchemaValidationErrorWithHint(spec, baseError) {
  const msg = String(baseError || 'Invalid tool arguments');
  const props = spec?.schema?.properties || {};
  const m = msg.match(/"([^"]+)"/);
  const argName = m ? m[1] : '';
  const propDef = argName && Object.hasOwn(props, argName) ? props[argName] : null;
  if (propDef && Array.isArray(propDef.enum) && propDef.enum.length > 0 && !msg.includes('Hợp lệ:')) {
    return `${msg}. Hợp lệ: [${propDef.enum.join(', ')}]`;
  }
  if (/^Unexpected argument/.test(msg)) {
    const allowedKeys = Object.keys(props);
    if (allowedKeys.length > 0 && !msg.includes('Hợp lệ:')) {
      return `${msg}. Hợp lệ: [${allowedKeys.join(', ')}]`;
    }
  }
  return msg;
}

async function resolveCallerRoleNames(ctx, db, userId) {
  const headerRole = String(ctx?.headers?.['x-role'] || ctx?.request?.headers?.['x-role'] || '').trim();
  const stateRole = String(ctx?.state?.currentRole || '').trim();
  const stateRoles = Array.isArray(ctx?.state?.currentRoles)
    ? [...new Set(ctx.state.currentRoles.map((r) => String(r || '').trim()).filter(Boolean))]
    : [];

  let dbRoles = [];
  if (userId) {
    const rolesUsersRepo = db?.getRepository?.('rolesUsers');
    if (rolesUsersRepo && typeof rolesUsersRepo.find === 'function') {
      const rows = (await rolesUsersRepo.find({ filter: { userId } })) || [];
      dbRoles = [...new Set(rows.map((r) => val(r, 'roleName')).filter(Boolean))];
    }
  }

  const knownRoles = stateRoles.length ? stateRoles : dbRoles;
  const activeRole = headerRole || stateRole;
  if (activeRole) {
    if (knownRoles.length) {
      if (knownRoles.includes(activeRole)) return [activeRole];
      return knownRoles;
    }
    if (!headerRole) return [activeRole];
  }
  if (knownRoles.length) return knownRoles;
  return stateRole ? [stateRole] : [];
}

async function isStudioAdmin(ctx, db) {
  const user = ctx?.state?.currentUser || ctx?.auth?.user;
  const userId = val(user, 'id');
  if (!user) return false;
  const roleNames = await resolveCallerRoleNames(ctx, db, userId);
  if (roleNames.includes('root') || roleNames.includes('admin') || roleNames.includes('ldx_admin')) return true;
  const rolesRepo = db?.getRepository?.('roles');
  if (!rolesRepo || !roleNames.length) return false;
  const matched = (await rolesRepo.find({ filter: { name: { $in: roleNames } } })) || [];
  return matched.some((r) => {
    if (val(r, 'allowConfigure') === true) return true;
    const snippets = val(r, 'snippets');
    return Array.isArray(snippets) && (snippets.includes('pm') || snippets.includes('pm.*'));
  });
}

async function resolveActorScope(ctx, db, { defaultFallback = 'native-ui-lab' } = {}) {
  const user = ctx?.state?.currentUser || ctx?.auth?.user;
  const userId = val(user, 'id');
  if (!userId) throw failTool('NATIVE_LOGIN_REQUIRED', 401, 'Yêu cầu đăng nhập để thực thi công cụ.');
  const targetDb = db || ctx.db;
  const roleNames = await resolveCallerRoleNames(ctx, targetDb, userId);
  const isAdmin = await isStudioAdmin(ctx, targetDb);
  const isRoot = roleNames.includes('root');
  const empRepo = targetDb?.getRepository?.('latticeEmployees');
  let employee = null;
  if (empRepo) {
    const rows = (await runWithSystemRlsBypass(targetDb, () => empRepo.find({ filter: { userId, active: true }, limit: 1 }))) || [];
    employee = rows[0] || null;
  }
  if (!isAdmin && (!employee || !val(employee, 'organizationId'))) {
    throw failTool('ORG_MEMBERSHIP_REQUIRED', 403, 'Tài khoản chưa gắn nhân sự đang hoạt động trong tổ chức.');
  }
  const targetOrgOverride = isRoot && ctx?.state?.dxosTargetOrganizationId
    ? String(ctx.state.dxosTargetOrganizationId).trim()
    : '';
  const empOrg = val(employee, 'organizationId') || '';
  const organizationId = targetOrgOverride
    || empOrg
    || (await resolveDefaultOrganizationId(targetDb, { ctx, fallback: defaultFallback }));
  const employeeId = (targetOrgOverride && empOrg && empOrg !== targetOrgOverride)
    ? null
    : (val(employee, 'id') || null);
  return {
    userId,
    username: val(user, 'username') || val(user, 'nickname') || `user-${userId}`,
    roleNames,
    isAdmin,
    isRoot,
    employeeId,
    organizationId,
  };
}

function safeGetResource(ctx, resourceName) {
  const rms = [ctx?.app?.resourceManager, ctx?.app?.mainDataSource?.resourceManager, ctx?.app?.resourcer];
  for (const rm of rms) {
    if (!rm) continue;
    try {
      if (typeof rm.isDefined === 'function' && !rm.isDefined(resourceName)) continue;
      const res = rm.getResource?.(resourceName);
      if (res) return res;
    } catch {}
  }
  return null;
}

async function invokeResourceAction(ctx, resourceName, actionName, options = {}) {
  const { filterByTk, values, method, ...extraParams } = options && typeof options === 'object' ? options : {};
  const resource = safeGetResource(ctx, resourceName);
  const handler = resource?.actions?.get?.(actionName)?.handler || resource?.actions?.[actionName];
  if (typeof handler !== 'function') {
    throw failTool('HOST_ACTION_UNAVAILABLE', 503, `Dịch vụ ${resourceName}:${actionName} chưa sẵn sàng.`);
  }
  const params = {
    resourceName,
    actionName,
    ...extraParams,
    ...(filterByTk != null ? { filterByTk } : {}),
    ...(values ? { values } : {}),
  };
  const subCtx = {
    ...(method ? { method } : {}),
    ...(method === 'GET' ? { query: { ...extraParams } } : {}),
    app: ctx.app,
    db: ctx.db,
    dataSource: ctx.dataSource || ctx.app?.mainDataSource,
    state: { ...ctx.state },
    auth: ctx.auth,
    getCurrentLocale: ctx.getCurrentLocale?.bind(ctx),
    i18n: ctx.i18n,
    action: {
      actionName,
      resourceName,
      params,
      mergeParams: (patch) => {
        if (patch && typeof patch === 'object') Object.assign(params, patch);
      },
    },
    request: { headers: {} },
    body: null,
    throw: (s, m) => { throw failTool('HOST_ACTION_ERROR', s, m); },
  };
  await handler(subCtx, async () => {});
  if (subCtx.status && subCtx.status >= 400) {
    throw failTool('HOST_ACTION_ERROR', subCtx.status, subCtx.body?.errors?.[0]?.message || `${resourceName}:${actionName} failed`);
  }
  return subCtx.body?.data || subCtx.body || {};
}

function createAuditedTool(spec) {
  const schemaHelper = defineToolSchema(spec.schema);
  return {
    scope: 'CUSTOM',
    from: 'loader',
    execution: 'backend',
    defaultPermission: spec.defaultPermission || 'ASK',
    silence: false,
    introduction: spec.introduction,
    definition: {
      name: spec.name,
      description: spec.description,
      schema: schemaHelper.zodSchema || schemaHelper.jsonSchema,
    },
    jsonSchema: schemaHelper.jsonSchema,
    adminOnly: Boolean(spec.adminOnly),
    validateArgs: schemaHelper.validate,
    async invoke(ctx, rawArgs = {}) {
      const started = Date.now();
      const db = ctx?.db || ctx?.app?.db;
      const channel = ctx?.state?.dxosAuditChannel || 'ai-tool';
      let aiEmployee = resolveAiEmployeeAttribution(ctx, rawArgs, { spec, channel });
      let actor = null;
      const promptTokens = estimateTokens(rawArgs);
      try {
        actor = await resolveActorScope(ctx, db);
        aiEmployee = resolveAiEmployeeAttribution(ctx, rawArgs, { actor, spec, channel });
        if (spec.adminOnly && !actor.isAdmin) {
          throw failTool('DXOS_ADMIN_REQUIRED', 403, `Công cụ "${spec.name}" chỉ dành cho Quản trị viên.`);
        }
        const isHitlApprovedReplay = Boolean(ctx?.state?.dxosApprovedQueueId);
        const explicitAiEmployee = hasExplicitAiEmployeeCandidate(ctx, rawArgs);
        if (aiEmployee && !isHitlApprovedReplay) {
          await verifyAuthorizedAiEmployeeProfile(db, actor, aiEmployee, spec, { explicit: explicitAiEmployee });
        }
        if (!isHitlApprovedReplay) {
          await checkAndConsumeAiQuotaPersistent(db, actor, { estimatedPromptTokens: promptTokens, env: process.env });
        }
        let normalizedRawArgs = rawArgs;
        if (typeof normalizedRawArgs === 'string' && normalizedRawArgs.trim().startsWith('{')) {
          try {
            normalizedRawArgs = JSON.parse(normalizedRawArgs);
          } catch {
            // Preserve malformed JSON string so schemaHelper.validate reports the validation error
          }
        }
        const preparedArgs = typeof spec.prepareArgs === 'function' ? spec.prepareArgs(normalizedRawArgs) : normalizedRawArgs;
        const checked = schemaHelper.validate(preparedArgs);
        if (!checked.ok) {
          throw failTool(checked.code || 'TOOL_ARGS_INVALID', 400, formatSchemaValidationErrorWithHint(spec, checked.error));
        }
        const skipOuterTx = spec.name === 'dxos_provision_role_workspace'
          && ORCHESTRATOR_OPS.has(checked.value?.operation);
        const result = skipOuterTx
          ? await spec.run(ctx, db, actor, checked.value)
          : await runWithTenantRls(db, actor.organizationId, () => spec.run(ctx, db, actor, checked.value));
        const estCompletion = estimateTokens(result);
        const providerUsage = result?.usage || result?._llmUsage || ctx?.state?.dxosLlmUsage || null;
        const usageInfo = normalizeTokenUsage(
          providerUsage
            ? { usage: providerUsage }
            : { promptTokens, completionTokens: estCompletion, tokenSource: 'estimated' },
          promptTokens,
          estCompletion,
        );
        const modelName = ctx?.state?.dxosModelName || ctx?.state?.modelName || '';
        const estimatedCostUsd = isHitlApprovedReplay
          ? 0
          : estimateCostUsd(usageInfo.promptTokens, usageInfo.completionTokens, modelName, process.env);
        const redactedArgs = redactPiiDeep(checked.value);
        const redactedRes = redactPiiText(redactAuditText(JSON.stringify(result).slice(0, 600)));
        const piiRedactedCount = redactedArgs.count + redactedRes.count;
        const usagePayload = {
          promptTokens: usageInfo.promptTokens,
          completionTokens: usageInfo.completionTokens,
          totalTokens: usageInfo.totalTokens,
        };
        if (!isHitlApprovedReplay) {
          await recordQuotaUsagePersistent(db, actor, {
            promptTokens: usageInfo.promptTokens,
            completionTokens: usageInfo.completionTokens,
            totalTokens: usageInfo.totalTokens,
            usage: providerUsage || usagePayload,
            tokenSource: usageInfo.tokenSource,
            costUsd: estimatedCostUsd,
            piiRedactedCount,
          });
        }
        await recordAiAuditLog(db, {
          actorUserId: actor.userId,
          actorUsername: actor.username,
          organizationId: actor.organizationId,
          channel,
          aiEmployee,
          toolName: spec.name,
          argsSummary: redactedArgs.value,
          status: result?.degraded ? 'degraded' : 'allowed',
          durationMs: Date.now() - started,
          promptTokens: usageInfo.promptTokens,
          completionTokens: usageInfo.completionTokens,
          totalTokens: usageInfo.totalTokens,
          usage: providerUsage || usagePayload,
          tokenSource: usageInfo.tokenSource,
          estimatedCostUsd,
          piiRedactedCount,
          resultSummary: redactedRes.text,
        });
        return result;
      } catch (err) {
        const redactedArgs = redactPiiDeep(rawArgs);
        const redactedErr = redactPiiText(redactAuditText(err?.message || 'Tool execution failed'));
        await recordAiAuditLog(db, {
          actorUserId: actor?.userId ?? ctx?.state?.currentUser?.id ?? null,
          actorUsername: actor?.username ?? ctx?.state?.currentUser?.username ?? null,
          organizationId: actor?.organizationId ?? null,
          channel,
          aiEmployee,
          toolName: spec.name,
          argsSummary: redactedArgs.value,
          status: err?.status === 403 || err?.status === 401 || err?.status === 429 ? 'denied' : 'error',
          durationMs: Date.now() - started,
          promptTokens,
          completionTokens: 0,
          totalTokens: promptTokens,
          tokenSource: 'estimated',
          estimatedCostUsd: estimateCostUsd(promptTokens, 0, '', process.env),
          piiRedactedCount: redactedArgs.count + redactedErr.count,
          errorCode: err?.code || 'TOOL_ERROR',
          resultSummary: redactedErr.text,
        });
        throw err;
      }
    },
  };
}

function createDxosTools() {
  const shared = {
    val,
    failTool,
    resolveCallerRoleNames,
    isStudioAdmin,
    resolveActorScope,
    resolveReadablePolicies,
    isRowVisibleToActor,
    safeGetResource,
    invokeResourceAction,
    createAuditedTool,
    isPlainObjectCore,
    flattenToolEnvelopeArgs,
    resolveAiEmployeeAttribution,
    hasExplicitAiEmployeeCandidate,
    verifyAuthorizedAiEmployeeProfile,
    redactPiiText,
    redactPiiDeep,
    ADMIN_BUILDER_TOOL_NAMES,
    WRITABLE_BUSINESS_COLLECTIONS,
    PROTECTED_SERVER_FIELDS,
    SYSTEM_PROTECTED_COLLECTIONS,
    isProtectedCollection,
    CUSTOM_COLLECTION_RE,
    FIELD_NAME_RE,
    SLUG_RE,
    ALLOWED_BLOCK_MODELS,
    SEARCHABLE_COLLECTIONS,
  };
  const surfaceTools = createSurfaceAndCreativeTools(shared).map((tool) => {
    if (tool?.definition?.name !== 'dxos_provision_role_workspace') return tool;
    const orchestratorTool = createAuditedTool({
      name: 'dxos_provision_role_workspace',
      adminOnly: true,
      defaultPermission: 'ASK',
      introduction: {
        title: 'Kiến trúc sư Ứng dụng Doanh nghiệp & Phân hệ Mới',
        about: 'Dựng trọn gói phân hệ (Snapshot + Rich Schema/Relations/RLS/OpenAPI + RBAC + Portal 12 BlockModels + DMN + LatticeFlow v2 + Verifier & 2-round Self-Healing), lập kế hoạch dry-run (plan_enterprise_app), vá nâng cấp (patch_enterprise_app), hoàn tác (rollback_enterprise_app) hoặc kiểm chứng ứng dụng.',
      },
      description: 'End-to-end Multi-Entity Enterprise App Builder & Workspace Architect: provision role/workspace/AI (default), plan_enterprise_app (dry-run ER & diff), build_enterprise_app, patch_enterprise_app, rollback_enterprise_app, verify_app, list_built_apps, rebuild_enterprise_app, export_app_bundle (v3), or teardown_built_app.',
      prepareArgs(raw) {
        const flat = flattenToolEnvelopeArgs(raw);
        if (!isPlainObjectCore(flat)) return flat;
        const next = { ...flat };
        if (next.targetSpec === undefined && isPlainObjectCore(next.spec)) next.targetSpec = next.spec;
        if (next.targetSpec === undefined && isPlainObjectCore(next.plan)) next.targetSpec = next.plan;
        if (next.name === undefined && typeof next.appName === 'string') next.name = next.appName;
        if (next.prompt === undefined && typeof next.description === 'string') next.prompt = next.description;
        if (next.prompt === undefined && typeof next.goal === 'string') next.prompt = next.goal;
        delete next.spec;
        delete next.plan;
        delete next.appName;
        delete next.description;
        delete next.goal;
        const normalizeHitPolicy = (v) => {
          const upper = String(v || '').trim().toUpperCase();
          if (upper === 'UNIQUE' || upper === 'PRIORITY' || upper === 'FIRST') return 'FIRST';
          if (upper === 'COLLECT') return 'COLLECT';
          return v;
        };
        if (Array.isArray(next.dmnTables)) {
          next.dmnTables = next.dmnTables.map((tbl) => (
            isPlainObjectCore(tbl) && tbl.hitPolicy !== undefined
              ? { ...tbl, hitPolicy: normalizeHitPolicy(tbl.hitPolicy) }
              : tbl
          ));
        }
        if (isPlainObjectCore(next.dmnTable) && next.dmnTable.hitPolicy !== undefined) {
          next.dmnTable = { ...next.dmnTable, hitPolicy: normalizeHitPolicy(next.dmnTable.hitPolicy) };
        }
        return next;
      },
      schema: {
        description: 'Role-to-Workspace & Full-Stack Multi-Entity Enterprise App Builder request.',
        properties: {
          operation: {
            type: 'string',
            default: 'provision_role_workspace',
            description: 'Hành động cần thực thi: provision_role_workspace (mặc định dựng role+portal+AI), plan_enterprise_app, build_enterprise_app, patch_enterprise_app, rollback_enterprise_app, verify_app, list_built_apps, rebuild_enterprise_app, export_app_bundle, hoặc teardown_built_app.',
            enum: [
              'provision_role_workspace',
              'plan_enterprise_app',
              'build_enterprise_app',
              'patch_enterprise_app',
              'rollback_enterprise_app',
              'verify_app',
              'list_built_apps',
              'rebuild_enterprise_app',
              'export_app_bundle',
              'teardown_built_app',
            ],
          },
          appKey: { type: 'string', maxLength: 120, description: 'Mã định danh duy nhất của ứng dụng doanh nghiệp (slug/appKey).' },
          name: { type: 'string', maxLength: 160, description: 'Tên hiển thị của ứng dụng doanh nghiệp (cũng nhận bí danh appName).' },
          status: { type: 'string', maxLength: 32, description: 'Bộ lọc trạng thái khi liệt kê ứng dụng (active, archived, v.v.).' },
          keepData: { type: 'boolean', default: true, description: 'Giữ lại dữ liệu bảng tùy biến khi gỡ bỏ ứng dụng (teardown_built_app).' },
          specPatch: { type: 'object', description: 'Partial spec update for rebuild_enterprise_app (collections, portals, roles, dmnTables, flowGraphs).' },
          patch: { type: 'object', description: 'Incremental patch spec for plan_enterprise_app / patch_enterprise_app (addCollections, addFields, updateFields, deprecateFields, addRelations, addBlocks, removeBlocks, addRoles, addFlows, addDmnTables).' },
          targetSpec: { type: 'object', description: 'Optional full candidate spec for plan_enterprise_app / patch_enterprise_app (also accepts spec/plan).' },
          prompt: { type: 'string', maxLength: 2000, description: 'Natural-language instruction for plan_enterprise_app / patch_enterprise_app (also accepts description/goal).' },
          editPrompt: { type: 'string', maxLength: 2000, description: 'Chỉ thị chỉnh sửa tự nhiên bổ sung khi vá ứng dụng.' },
          targetVersion: { type: 'integer', description: 'Target version number for rollback_enterprise_app.' },
          summary: { type: 'string', maxLength: 300, description: 'Tóm tắt thay đổi của phiên bản triển khai.' },
          collections: {
            type: 'array',
            description: 'Multi-Entity custom collections (latticeCustom<Name>), auto topologically sorted (belongsTo/hasMany/hasOne). Never target system tables.',
            items: {
              type: 'object',
              properties: {
                collectionName: { type: 'string', description: 'Custom collection name matching ^latticeCustom[A-Z][A-Za-z0-9]{1,40}$.' },
                collectionTitle: { type: 'string', description: 'Human-readable Vietnamese collection title.' },
                fields: {
                  type: 'array',
                  description: 'Danh sách trường dữ liệu và quan hệ của collection.',
                  items: {
                    type: 'object',
                    properties: {
                      name: { type: 'string', description: 'Field name matching ^[a-z][a-zA-Z0-9_]{1,48}$.' },
                      title: { type: 'string', description: 'Nhãn hiển thị tiếng Việt của trường.' },
                      label: { type: 'string', description: 'Nhãn hiển thị thay thế (alias của title).' },
                      type: { type: 'string', description: 'Kiểu trường dữ liệu hoặc quan hệ (string, text, integer, float, boolean, date, datetime, select, enum, json, jsonb, belongsTo, hasMany, hasOne, belongsToMany, formula).', enum: ['string', 'text', 'integer', 'float', 'boolean', 'date', 'datetime', 'select', 'enum', 'json', 'jsonb', 'belongsTo', 'hasMany', 'hasOne', 'belongsToMany', 'formula'] },
                      target: { type: 'string', description: 'Target latticeCustom* or allowlisted business collection when type is belongsTo, hasMany, hasOne, or belongsToMany.' },
                      through: { type: 'string', description: 'Optional latticeCustom* join collection name for belongsToMany.' },
                      foreignKey: { type: 'string', description: 'Tên cột khóa ngoại khi khai báo quan hệ belongsTo/hasMany/hasOne.' },
                      otherKey: { type: 'string', description: 'Tên cột khóa ngoại phía bảng đích cho quan hệ belongsToMany.' },
                      sourceKey: { type: 'string', description: 'Tên cột khóa nguồn của quan hệ.' },
                      targetKey: { type: 'string', description: 'Tên cột khóa đích của quan hệ.' },
                      formulaExpression: { type: 'string', description: 'Biểu thức công thức tính toán cho trường kiểu formula.' },
                      formula: { type: 'string', description: 'Bí danh biểu thức công thức cho trường kiểu formula.' },
                      formulaReturnType: { type: 'string', description: 'Kiểu dữ liệu trả về của trường công thức (float, integer, string, boolean).', enum: ['float', 'integer', 'string', 'boolean'] },
                      validation: { type: 'object', description: 'Quy tắc kiểm tra hợp lệ dữ liệu trường (min, max, regex, v.v.).' },
                      required: { type: 'boolean', description: 'Bắt buộc nhập giá trị trường.' },
                      unique: { type: 'boolean', description: 'Ràng buộc duy nhất cho giá trị trường.' },
                      indexed: { type: 'boolean', description: 'Tạo chỉ mục CSDL cho trường.' },
                      enum: { type: 'array', description: 'Danh sách giá trị hợp lệ cho trường select/enum.', items: { type: 'string', description: 'Giá trị tùy chọn.' } },
                      enumValues: { type: 'array', description: 'Bí danh danh sách giá trị enum cho trường select/enum.', items: { type: 'string', description: 'Giá trị tùy chọn.' } },
                      defaultValue: { type: 'string', description: 'Giá trị mặc định của trường.' },
                    },
                  },
                },
                sampleRecords: { type: 'array', items: { type: 'object' }, description: 'Optional sample records for idempotent seeding.' },
              },
            },
          },
          roles: {
            type: 'array',
            description: 'Scoped ldx_* roles provisioned for this app.',
            items: {
              type: 'object',
              properties: {
                roleName: { type: 'string', description: 'Role name starting with ldx_.' },
                roleTitle: { type: 'string', description: 'Tên hiển thị tiếng Việt của vai trò.' },
                lockedFields: { type: 'array', description: 'Danh sách trường bị khóa quyền sửa trên vai trò này.', items: { type: 'string', description: 'Tên trường bị khóa.' } },
                collections: { type: 'array', description: 'Danh sách collection được cấp quyền cho vai trò.', items: { type: 'string', description: 'Tên collection.' } },
                aiUsername: { type: 'string', description: 'Username nhân viên AI đồng hành gắn với vai trò.' },
                aiNickname: { type: 'string', description: 'Tên hiển thị của nhân viên AI đồng hành.' },
              },
            },
          },
          portals: {
            type: 'array',
            description: 'Portal pages & blocks attached to /p/<portalSlug>.',
            items: {
              type: 'object',
              properties: {
                portalSlug: { type: 'string', description: 'Lowercase portal slug (e.g. services, cold-assets, clinic).' },
                pageTitle: { type: 'string', description: 'Tiêu đề trang Portal hiển thị trên thanh điều hướng.' },
                roleName: { type: 'string', description: 'Tên vai trò gắn với trang Portal (ldx_*).' },
                roleTitle: { type: 'string', description: 'Tên hiển thị của vai trò Portal.' },
                collectionName: { type: 'string', description: 'Primary latticeCustom* collection bound to this portal page.' },
                creativeTheme: { type: 'string', description: 'Bảng màu giao diện sáng tạo cho trang Portal.', enum: ['industrial-cockpit', 'emerald-ops', 'amber-alert', 'royal-indigo', 'clean-light'] },
                blocks: {
                  type: 'array',
                  description: 'Danh sách BlockModels hiển thị trên trang Portal.',
                  items: {
                    type: 'object',
                    properties: {
                      blockUse: { type: 'string', description: 'Allowed BlockModel name (12 Native v2 BlockModels incl. DxosPortalHeroBlockModel, DxosCreativeStudioBlockModel, DxosRecordWorkbenchBlockModel, DxosKanbanScheduleBlockModel, DxosWebGisBlockModel, DxosWmsOpsBlockModel, DxosBiChartBlockModel, TableBlockModel, etc.).' },
                      title: { type: 'string', description: 'Tiêu đề khối giao diện.' },
                      collection: { type: 'string', description: 'Target latticeCustom* collection for Kanban/WebGIS/RecordWorkbench/BiChart.' },
                      statusField: { type: 'string', description: 'Tên trường trạng thái dùng cho Kanban hoặc thẻ trạng thái.' },
                      dateField: { type: 'string', description: 'Tên trường ngày giờ dùng cho lịch biểu hoặc dòng thời gian.' },
                      titleField: { type: 'string', description: 'Tên trường tiêu đề bản ghi.' },
                      latField: { type: 'string', description: 'Tên trường vĩ độ (latitude) cho DxosWebGisBlockModel.' },
                      lngField: { type: 'string', description: 'Tên trường kinh độ (longitude) cho DxosWebGisBlockModel.' },
                      labelField: { type: 'string', description: 'Tên trường nhãn điểm bản đồ hoặc trục biểu đồ.' },
                      chartType: { type: 'string', description: 'Loại biểu đồ BI (bar, line, pie, kpi, pivot).', enum: ['bar', 'line', 'pie', 'kpi', 'pivot'] },
                      groupBy: { type: 'string', description: 'Trường gom nhóm chính cho biểu đồ BI.' },
                      secondaryGroupBy: { type: 'string', description: 'Trường gom nhóm phụ cho bảng pivot hoặc biểu đồ nhiều chuỗi.' },
                      metricOp: { type: 'string', description: 'Phép tổng hợp chỉ số BI (count, sum, avg, min, max).', enum: ['count', 'sum', 'avg', 'min', 'max'] },
                      metricField: { type: 'string', description: 'Trường số dùng để tính sum/avg/min/max.' },
                      limit: { type: 'integer', description: 'Số lượng phần tử/bản ghi tối đa hiển thị trong block.' },
                      filterJson: { type: 'string', description: 'Chuỗi JSON bộ lọc dữ liệu mặc định cho block.' },
                      config: { type: 'object', description: 'Cấu hình mở rộng riêng cho từng loại BlockModel.' },
                    },
                  },
                },
              },
            },
          },
          dmnTables: {
            type: 'array',
            description: 'Danh sách bảng quyết định DMN (Decision Model & Notation) đi kèm ứng dụng.',
            items: {
              type: 'object',
              properties: {
                tableKey: { type: 'string', description: 'Khóa định danh bảng DMN (lowercase_underscore).' },
                name: { type: 'string', description: 'Tên bảng quyết định DMN.' },
                hitPolicy: { type: 'string', description: 'Chính sách khớp luật DMN (FIRST hoặc COLLECT; bí danh UNIQUE/PRIORITY tự quy về FIRST).' },
                inputsJson: { type: 'array', description: 'Danh sách cột đầu vào của bảng DMN.', items: { type: 'object' } },
                outputsJson: { type: 'array', description: 'Danh sách cột đầu ra của bảng DMN.', items: { type: 'object' } },
                rulesJson: { type: 'array', description: 'Danh sách các dòng luật (when/then) của bảng DMN.', items: { type: 'object' } },
              },
            },
          },
          flowGraphs: {
            type: 'array',
            description: 'Danh sách đồ thị quy tắc tự động hóa LatticeFlow v2 đi kèm ứng dụng.',
            items: {
              type: 'object',
              properties: {
                ruleKey: { type: 'string', description: 'Khóa định danh quy tắc LatticeFlow v2.' },
                name: { type: 'string', description: 'Tên quy tắc tự động hóa.' },
                description: { type: 'string', description: 'Mô tả chức năng của quy tắc tự động hóa.' },
                cooldownSec: { type: 'integer', description: 'Thời gian chờ tối thiểu giữa hai lần kích hoạt (giây).' },
                graphJson: { type: 'object', description: 'Đồ thị DAG gồm trigger, nodes và edges cho LatticeFlow v2.' },
              },
            },
          },
          roleName: { type: 'string', maxLength: 42, description: 'Tên vai trò chính (bắt đầu bằng ldx_) cho provision_role_workspace hoặc verify_app.' },
          roleTitle: { type: 'string', maxLength: 100, description: 'Tên hiển thị tiếng Việt của vai trò mới.' },
          portalSlug: { type: 'string', maxLength: 40, description: 'Đường dẫn slug của Portal (/p/<portalSlug>).' },
          pageTitle: { type: 'string', maxLength: 100, description: 'Tiêu đề trang Portal.' },
          collectionName: { type: 'string', maxLength: 64, description: 'Tên collection tùy biến chính (latticeCustom*).' },
          collectionTitle: { type: 'string', maxLength: 100, description: 'Tên hiển thị của collection chính.' },
          fields: { type: 'array', description: 'Danh sách trường của collection đơn lẻ khi dùng chế độ nhanh.', items: { type: 'object' } },
          lockedFields: { type: 'array', description: 'Danh sách trường khóa chỉnh sửa đối với vai trò.', items: { type: 'string', description: 'Tên trường bị khóa.' } },
          creativeTheme: { type: 'string', description: 'Chủ đề giao diện Portal mặc định.', enum: ['industrial-cockpit', 'emerald-ops', 'amber-alert', 'royal-indigo', 'clean-light'], default: 'amber-alert' },
          blocks: { type: 'array', description: 'Danh sách BlockModels dựng trên trang Portal.', items: { type: 'object' } },
          dmnTable: { type: 'object', description: 'Định nghĩa bảng quyết định DMN đơn lẻ (tùy chọn).' },
          dmnTableKey: { type: 'string', maxLength: 80, description: 'Khóa bảng DMN dùng khi kiểm chứng verify_app.' },
          flowGraph: { type: 'object', description: 'Định nghĩa đồ thị LatticeFlow v2 đơn lẻ (tùy chọn).' },
          flowRuleKey: { type: 'string', maxLength: 80, description: 'Khóa quy tắc LatticeFlow dùng khi kiểm chứng verify_app.' },
          maxHealRounds: { type: 'integer', default: 2, description: 'Số vòng tự sửa tối đa của verifier (mặc định 2).' },
          seedSampleRecord: { type: 'boolean', default: true, description: 'Tự động tạo bản ghi mẫu ban đầu để Portal có dữ liệu kiểm chứng.' },
          requireSampleRecord: { type: 'boolean', default: false, description: 'Bắt buộc verifier thất bại nếu chưa tạo được bản ghi mẫu.' },
          sampleRecords: { type: 'array', description: 'Danh sách bản ghi mẫu truyền tường minh cho bảng chính.', items: { type: 'object' } },
          target: { type: 'object', description: 'Đối tượng mô tả mục tiêu cần kiểm chứng trong verify_app.' },
          aiUsername: { type: 'string', maxLength: 60, description: 'Username nhân viên AI đồng hành gắn với workspace mới.' },
          aiNickname: { type: 'string', maxLength: 120, description: 'Tên hiển thị tiếng Việt của nhân viên AI đồng hành.' },
          dryRun: { type: 'boolean', default: false, description: 'Chạy thử nghiệm kiểm tra tính hợp lệ mà không ghi thay đổi vào hệ thống.' },
        },
      },
      async run(ctx, db, actor, args) {
        if (args.operation === 'plan_enterprise_app') {
          return planEnterpriseApp(ctx, db, actor, args);
        }
        if (args.operation === 'patch_enterprise_app') {
          return patchEnterpriseApp(ctx, db, actor, args);
        }
        if (args.operation === 'rollback_enterprise_app') {
          return rollbackEnterpriseApp(ctx, db, actor, {
            appKey: args.appKey,
            targetVersion: args.targetVersion,
          });
        }
        if (args.operation === 'verify_app') {
          const target = args.target && typeof args.target === 'object' ? { ...args.target } : {};
          return verifyEnterpriseApp(ctx, db, actor, {
            ...target,
            ...(args.collectionName ? { collectionName: args.collectionName } : {}),
            ...(args.portalSlug ? { portalSlug: args.portalSlug } : {}),
            ...(args.pageTitle ? { pageTitle: args.pageTitle } : {}),
            ...(args.roleName ? { roleName: args.roleName } : {}),
            ...(args.lockedFields ? { lockedFields: args.lockedFields } : {}),
            ...(args.dmnTableKey ? { dmnTableKey: args.dmnTableKey } : {}),
            ...(args.flowRuleKey ? { flowRuleKey: args.flowRuleKey } : {}),
          });
        }
        if (args.operation === 'list_built_apps') {
          return listBuiltApps(db, actor, { status: args.status });
        }
        if (args.operation === 'rebuild_enterprise_app') {
          return rebuildEnterpriseApp(ctx, db, actor, {
            appKey: args.appKey,
            specPatch: args.specPatch,
            maxHealRounds: args.maxHealRounds,
          });
        }
        if (args.operation === 'export_app_bundle') {
          return exportAppBundle(db, actor, { appKey: args.appKey });
        }
        if (args.operation === 'teardown_built_app') {
          return teardownBuiltApp(ctx, db, actor, {
            appKey: args.appKey,
            keepData: args.keepData !== false,
          });
        }
        return orchestrateEnterpriseAppBuild(ctx, db, actor, args);
      },
    });
    return {
      ...orchestratorTool,
      async invoke(ctx, rawArgs = {}) {
        let parsedArgs = rawArgs;
        if (typeof parsedArgs === 'string' && parsedArgs.trim().startsWith('{')) {
          try { parsedArgs = JSON.parse(parsedArgs); } catch {}
        }
        const normalizedArgs = isPlainObjectCore(parsedArgs)
          ? flattenToolEnvelopeArgs(parsedArgs)
          : parsedArgs;
        const op = isPlainObjectCore(normalizedArgs) ? normalizedArgs.operation : undefined;
        if (ORCHESTRATOR_OPS.has(op)) {
          return orchestratorTool.invoke(ctx, normalizedArgs);
        }
        if (op === 'provision_role_workspace') {
          const { operation: _ignoredOp, ...baseArgs } = normalizedArgs;
          return tool.invoke(ctx, baseArgs);
        }
        if (typeof op === 'string' && op.trim() !== '') {
          return orchestratorTool.invoke(ctx, normalizedArgs);
        }
        if (
          isPlainObjectCore(normalizedArgs)
          && !normalizedArgs.roleTitle
          && !normalizedArgs.portalSlug
          && (
            normalizedArgs.appKey
            || normalizedArgs.targetSpec
            || normalizedArgs.spec
            || normalizedArgs.plan
            || Array.isArray(normalizedArgs.collections)
            || normalizedArgs.patch
            || normalizedArgs.specPatch
            || normalizedArgs.targetVersion != null
          )
        ) {
          const inferredOp = (normalizedArgs.patch || normalizedArgs.targetSpec || normalizedArgs.spec || normalizedArgs.plan)
            ? 'plan_enterprise_app'
            : 'build_enterprise_app';
          return orchestratorTool.invoke(ctx, { operation: inferredOp, ...normalizedArgs });
        }
        return tool.invoke(ctx, normalizedArgs);
      },
    };
  });
  const { createConfigurePlatformTool } = require('./ai-configure-platform');
  return [
    ...createBuilderTools(shared),
    ...surfaceTools,
    createConfigurePlatformTool(shared),
    ...createOperationalTools(shared),
    ...createMemoryTools(),
    ...createSkillTools(),
  ];
}

function createSkillTools() {
  return [
    createAuditedTool({
      name: 'dxos_get_playbook',
      adminOnly: false,
      defaultPermission: 'ALLOW',
      introduction: {
        title: 'Tra cứu Playbook Kỹ năng Miền DX-OS',
        about: 'Trả về hướng dẫn thao tác chuẩn, tham số bắt buộc và ví dụ mẫu theo từng miền nghiệp vụ (App Builder, UI Composer, Workflow/DMN/Webhooks, Agent Lifecycle, Governance, Ops/RAG, IT/OT).',
      },
      description: `Load on-demand DX-OS domain skill playbook (${DXOS_DOMAIN_SKILL_NAMES.join(', ')}) with canonical schemas, rules, and examples.`,
      prepareArgs(raw) {
        const flat = flattenToolEnvelopeArgs(raw);
        if (!isPlainObjectCore(flat)) return flat;
        const next = { ...flat };
        if (next.skill === undefined) {
          const alias = next.skillName ?? next.domain ?? next.name;
          if (typeof alias === 'string' && alias.trim()) next.skill = alias.trim();
        }
        delete next.skillName;
        delete next.domain;
        delete next.name;
        return next;
      },
      schema: {
        description: 'Tra cứu playbook chi tiết cho một kỹ năng miền DX-OS.',
        required: ['skill'],
        properties: {
          skill: {
            type: 'string',
            enum: DXOS_DOMAIN_SKILL_NAMES,
            description: `Tên kỹ năng miền cần tra cứu (Hợp lệ: ${DXOS_DOMAIN_SKILL_NAMES.join(', ')}).`,
          },
          topic: {
            type: 'string',
            maxLength: 120,
            description: 'Từ khóa lọc mục cụ thể trong playbook (tùy chọn).',
          },
          includeFullMarkdown: {
            type: 'boolean',
            default: true,
            description: 'Trả về toàn bộ nội dung markdown của SKILLS.md (mặc định true).',
          },
        },
      },
      async run(_ctx, _db, _actor, args) {
        const playbook = getDxosSkillPlaybook(args.skill, {
          topic: args.topic,
          includeFullMarkdown: args.includeFullMarkdown !== false,
        });
        if (!playbook) {
          throw failTool(
            'SKILL_NOT_FOUND',
            404,
            `Không tìm thấy playbook "${args.skill}". Hợp lệ: [${DXOS_DOMAIN_SKILL_NAMES.join(', ')}].`,
          );
        }
        return { ok: true, playbook };
      },
    }),
  ];
}

function createMemoryTools() {
  return MEMORY_TOOL_DEFINITIONS.map((def) => createAuditedTool({
    name: def.name,
    adminOnly: Boolean(def.adminOnly),
    defaultPermission: def.defaultPermission || 'ALLOW',
    introduction: def.introduction,
    description: def.description,
    schema: def.schema,
    async run(ctx, db, actor, args) {
      const rawSingleScope = args?.scope != null && String(args.scope).trim() !== ''
        ? String(args.scope).trim().toLowerCase()
        : '';
      let parsedScopes = args?.scopes;
      if (typeof parsedScopes === 'string' && parsedScopes.trim().startsWith('[')) {
        try { parsedScopes = JSON.parse(parsedScopes); } catch {}
      }
      const scopesArr = Array.isArray(parsedScopes)
        ? parsedScopes.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean)
        : [];
      const combinedScopes = [
        ...(rawSingleScope ? [rawSingleScope] : []),
        ...scopesArr,
      ];
      const scopeList = combinedScopes.length > 0 ? [...new Set(combinedScopes)] : ['org'];
      const isMutation = def.name === 'dxos_memory_remember' || def.name === 'dxos_memory_forget';
      for (const targetScope of scopeList) {
        if (isMutation && targetScope === 'org' && !actor.isAdmin) {
          throw failTool('MEMORY_ORG_WRITE_FORBIDDEN', 403, 'Chỉ Quản trị viên mới được ghi hoặc xóa bộ nhớ dùng chung phạm vi tổ chức (org).');
        }
        if (targetScope === 'agent' && !actor.isAdmin) {
          throw failTool('MEMORY_AGENT_FORBIDDEN', 403, 'Chỉ Quản trị viên mới được truy cập bộ nhớ nội bộ phạm vi agent.');
        }
      }

      const agentId = ctx?.state?.dxosAiUsername || actor?.aiEmployee || actor?.username || null;
      const sessionId = ctx?.state?.dxosSessionId || ctx?.state?.sessionId || null;

      if (def.name === 'dxos_memory_forget') {
        const argOrg = args?.organizationId ? String(args.organizationId).trim() : '';
        if (actor?.organizationId && argOrg && argOrg !== actor.organizationId) {
          throw failTool('MEMORY_ORG_MISMATCH', 403, 'Cross-organization memory access is forbidden.');
        }
        const trustedUserId = actor?.userId != null ? String(actor.userId).trim() : '';
        const argUserId = args?.userId != null ? String(args.userId).trim() : '';
        const argCreatedById = args?.createdById != null ? String(args.createdById).trim() : '';
        if (!actor.isAdmin && trustedUserId && ((argUserId && argUserId !== trustedUserId) || (argCreatedById && argCreatedById !== trustedUserId))) {
          throw failTool('MEMORY_USER_MISMATCH', 403, 'Cross-user memory access is forbidden.');
        }
        const argAgentId = args?.agentId ? String(args.agentId).trim() : '';
        if (!actor.isAdmin && argAgentId && argAgentId !== String(agentId || '').trim()) {
          throw failTool('MEMORY_AGENT_FORBIDDEN', 403, 'Cross-agent memory access or agentId spoofing is forbidden.');
        }
        if (!actor.isAdmin && args?.id != null) {
          const memRepo = db?.getRepository?.('latticeAiMemory');
          if (memRepo && typeof memRepo.findOne === 'function') {
            const targetMem = await memRepo.findOne({ filter: { id: args.id, organizationId: actor.organizationId } }).catch(() => null);
            if (targetMem) {
              const ownerId = String(val(targetMem, 'userId') ?? val(targetMem, 'createdById') ?? '').trim();
              if (trustedUserId && ownerId && ownerId !== trustedUserId) {
                throw failTool('MEMORY_USER_MISMATCH', 403, 'Cross-user memory access is forbidden.');
              }
            }
          }
        }
        const approvedQueueId = ctx?.state?.dxosApprovedQueueId || null;
        if (!approvedQueueId) {
          const aiEmployee = resolveAiEmployeeAttribution(ctx, args, {
            actor,
            spec: def,
            channel: ctx?.state?.dxosAuditChannel || 'ai-tool',
          });
          const effectiveMode = await resolveEffectiveToolMode(db, {
            aiEmployee,
            toolName: 'dxos_memory_forget',
            defaultPermission: def.defaultPermission || 'ASK',
          });
          if (effectiveMode === 'OFF') {
            throw failTool('TOOL_PERMISSION_OFF', 403, 'Công cụ dxos_memory_forget đang tắt trên hồ sơ AI này.');
          }
          if (args?.requireApproval === true || effectiveMode === 'ASK') {
            const safeArgs = { ...args };
            delete safeArgs.requireApproval;
            const targetRecordId = args?.id != null && /^[1-9]\d*$/.test(String(args.id)) ? Number(args.id) : null;
            const diffPreview = buildDiffPreview({
              collection: 'latticeAiMemory',
              operation: 'destroy',
              recordId: targetRecordId,
              values: safeArgs,
            });
            const queued = await enqueueAiApproval(db, {
              actor,
              aiEmployee,
              toolName: 'dxos_memory_forget',
              targetCollection: 'latticeAiMemory',
              targetRecordId,
              operation: 'destroy',
              proposedArgs: safeArgs,
              diffPreview,
              riskLevel: 'medium',
            });
            return {
              status: 'pending_approval',
              approvalId: queued.id,
              message: 'Yêu cầu xóa bộ nhớ AI đã vào hàng chờ phê duyệt con người (HITL).',
              diffPreview: queued.diffPreview,
            };
          }
        }
      }

      return executeMemoryTool(db, def.name, args, {
        actor,
        agentId,
        sessionId,
      });
    },
  }));
}

async function buildAgentMemoryContext(db, actor = {}, options = {}) {
  if (!db?.getRepository || !db.getRepository('latticeAiMemory')) return '';
  const organizationId = String(options.organizationId || actor?.organizationId || '').trim();
  if (!organizationId || organizationId.toLowerCase() === 'all') return '';
  const scopes = Array.isArray(options.scopes) && options.scopes.length
    ? options.scopes
    : ['org', ...(options.agentId || actor?.aiEmployee ? ['agent'] : [])];
  try {
    const recalled = await recallMemories(db, {
      organizationId,
      scopes,
      agentId: options.agentId || actor?.aiEmployee || actor?.username || undefined,
      userId: actor?.userId != null ? String(actor.userId) : undefined,
      sessionId: options.sessionId || undefined,
      query: String(options.query || ''),
      limit: options.limit || 6,
      touchAccess: options.touchAccess === true,
    });
    return buildMemoryContextPrompt(recalled.memories || [], {
      maxChars: options.maxChars || 2400,
      maxItems: options.maxItems || 8,
    });
  } catch {
    return '';
  }
}

const OWN_SCOPED_COLLECTIONS = new Set(['latticeRequests', 'latticeOrders', 'latticeServiceTickets']);
const ORG_WIDE_READ_ROLES = new Set(['root', 'admin', 'ldx_admin', 'ldx_director', 'ldx_manager', 'ldx_dispatcher']);

async function resolveReadablePolicies(db, actor, collections) {
  const uniqueCols = [...new Set((collections || []).filter(Boolean))];
  if (actor?.isAdmin) return { allowedCollections: uniqueCols, ownOnlySet: new Set() };
  const resourcesRepo = db?.getRepository?.('dataSourcesRolesResources');
  if (!resourcesRepo || !uniqueCols.length) return { allowedCollections: [], ownOnlySet: new Set() };
  const rows = (await resourcesRepo.find({ filter: { name: { $in: uniqueCols }, dataSourceKey: 'main' }, appends: ['actions'], limit: 250 })) || [];
  const roleSet = new Set(actor?.roleNames || []);
  const hasOrgWideRole = (actor?.roleNames || []).some((r) => ORG_WIDE_READ_ROLES.has(r));
  const allowedCollections = [];
  const ownOnlySet = new Set();

  for (const col of uniqueCols) {
    const colRows = rows.filter((r) => val(r, 'name') === col && roleSet.has(val(r, 'roleName')));
    const viewActions = [];
    for (const r of colRows) {
      for (const act of val(r, 'actions') || []) {
        if (['view', 'list', 'get'].includes(val(act, 'name'))) viewActions.push(act);
      }
    }
    if (!viewActions.length) continue;
    allowedCollections.push(col);
    const allHaveScope = viewActions.every((a) => Boolean(val(a, 'scope') || val(a, 'scopeId') != null));
    if (allHaveScope || (OWN_SCOPED_COLLECTIONS.has(col) && !hasOrgWideRole)) {
      ownOnlySet.add(col);
    }
  }
  return { allowedCollections, ownOnlySet };
}

function isRowVisibleToActor(row, actor, isOwnOnly) {
  if (!isOwnOnly || actor?.isAdmin) return true;
  const empId = actor?.employeeId;
  const userId = actor?.userId;
  const checks = [
    [val(row, 'requesterId'), empId],
    [val(row, 'assigneeId'), empId],
    [val(row, 'driverId'), empId],
    [val(row, 'ownerId'), empId],
    [val(row, 'createdById'), userId],
  ];
  return checks.some(([rowVal, actorVal]) => rowVal != null && actorVal != null && Number(rowVal) === Number(actorVal));
}

function registerDxosToolsWithHost(appOrPlugin) {
  const tools = createDxosTools();
  const candidates = [
    appOrPlugin?.ai?.toolsManager,
    appOrPlugin?.app?.aiManager?.toolsManager,
    appOrPlugin?.app?.pm?.get?.('ai')?.ai?.toolsManager,
    appOrPlugin?.toolsManager,
  ];
  const seen = new Set();
  let registered = false;
  for (const tm of candidates) {
    if (tm && !seen.has(tm) && typeof tm.registerTools === 'function') {
      seen.add(tm);
      tm.registerTools(tools);
      registered = true;
    }
  }
  Promise.resolve(registerDxosDomainSkills(appOrPlugin)).catch(() => {});
  return registered ? tools.map((t) => t.definition.name) : [];
}

module.exports = {
  ADMIN_BUILDER_TOOL_NAMES,
  OPERATIONAL_TOOL_NAMES,
  MEMORY_TOOL_NAMES,
  SKILL_TOOL_NAMES,
  WRITABLE_BUSINESS_COLLECTIONS,
  PROTECTED_SERVER_FIELDS,
  SYSTEM_PROTECTED_COLLECTIONS,
  isProtectedCollection,
  CUSTOM_COLLECTION_RE,
  FIELD_NAME_RE,
  SLUG_RE,
  ALLOWED_BLOCK_MODELS,
  SEARCHABLE_COLLECTIONS,
  val,
  failTool,
  isPlainObjectCore,
  flattenToolEnvelopeArgs,
  resolveAiEmployeeAttribution,
  hasExplicitAiEmployeeCandidate,
  verifyAuthorizedAiEmployeeProfile,
  formatSchemaValidationErrorWithHint,
  resolveCallerRoleNames,
  isStudioAdmin,
  resolveActorScope,
  resolveReadablePolicies,
  isRowVisibleToActor,
  safeGetResource,
  invokeResourceAction,
  normalizeToolPermissionsMap,
  createAuditedTool,
  createMemoryTools,
  createSkillTools,
  buildMemoryContextPrompt,
  recallMemories,
  buildAgentMemoryContext,
  createDxosTools,
  registerDxosToolsWithHost,
  registerDxosDomainSkills,
};
