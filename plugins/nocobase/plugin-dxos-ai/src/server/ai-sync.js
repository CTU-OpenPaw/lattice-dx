/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { STARTER_AI_BLUEPRINTS, OPTIONAL_STARTER_USERNAMES, aiProfiles, validateMcpServerUrl, normalizeToolPermissionsMap, recordAiAuditLog, resolveDefaultOrganizationId } = require('./ai-schemas');
const { runWithSystemRlsBypass, runWithTenantRls } = require('./ai-rls');

const ALL_LDX_ROLES = ['ldx_admin', 'ldx_director', 'ldx_manager', 'ldx_operator', 'ldx_warehouse', 'ldx_dispatcher', 'ldx_driver', 'ldx_employee'];
const DEFAULT_ADMIN_ROLES = ['root', 'admin', 'ldx_admin'];
const DEFAULT_NON_BUILDER_ROLES = ['root', 'admin', 'ldx_admin', 'ldx_employee', 'ldx_manager'];
const BUILTIN_NOCOBASE_BOT_USERNAMES = new Set(['atlas', 'dara', 'dex', 'ellis', 'lexi', 'nathan', 'vera', 'viz']);
const DEFAULT_SKILLS = ['data-metadata', 'data-query'];
const SUB_AGENT_TOOLS = ['dispatch-sub-agent-task', 'list-ai-employees', 'get-ai-employee'];
const activeForwardSyncUsernames = new Set();
const val = (row, key) => (typeof row?.get === 'function' ? row.get(key) : row?.[key]);

function enforceProfileRoleLock(profile = {}, adminToolNames = []) {
  const adminSet = new Set(adminToolNames);
  const rawPerms = profile.toolPermissions !== undefined ? profile.toolPermissions : profile.toolPermissionsJson;
  const perms = normalizeToolPermissionsMap(rawPerms);
  const grantsBuilderTool = Object.entries(perms).some(([name, mode]) => adminSet.has(name) && (mode === 'ALLOW' || mode === 'ASK'));
  const isAdminBuilder = Boolean(profile.isAdminBuilder) || grantsBuilderTool;
  const rawRoles = Array.isArray(profile.allowedRoles) ? profile.allowedRoles.filter(Boolean) : [];
  const next = {
    ...profile,
    ...(rawPerms !== undefined ? { toolPermissions: perms } : {}),
    isAdminBuilder,
    // Fail-closed: host plugin-ai isBuilderAI only locks nathan/orin/dara, so we force admin-only roles whenever Builder tools are enabled.
    allowedRoles: isAdminBuilder ? [...DEFAULT_ADMIN_ROLES] : rawRoles.length ? [...new Set(rawRoles)] : [...DEFAULT_NON_BUILDER_ROLES],
  };
  delete next.toolPermissionsJson;
  return next;
}

function resolveLoopbackOrigin(rawOrigin) {
  try {
    const parsed = new URL(rawOrigin || process.env.NOCOBASE_INTERNAL_URL || 'http://127.0.0.1:13000');
    const host = parsed.hostname.toLowerCase();
    if (['127.0.0.1', 'localhost', '::1', '[::1]', 'host.docker.internal', 'nocobase'].includes(host)) {
      return parsed.origin;
    }
    return 'http://127.0.0.1:13000';
  } catch {
    return 'http://127.0.0.1:13000';
  }
}

async function replaceEmployeeRoleBindings(db, username, allowedRoles, transaction) {
  const joinRepo = db.getRepository('rolesAiEmployees');
  if (joinRepo && typeof joinRepo.destroy === 'function' && typeof joinRepo.create === 'function') {
    await joinRepo.destroy({ filter: { aiEmployee: username }, transaction });
    for (const roleName of allowedRoles) {
      await joinRepo.create({ values: { aiEmployee: username, roleName }, transaction });
    }
    return;
  }
  const rolesAssoc = db.getRepository?.('aiEmployees.roles', username);
  if (rolesAssoc && typeof rolesAssoc.set === 'function') {
    await rolesAssoc.set(allowedRoles, { transaction });
  }
}

async function syncMcpClients(db, servers, { defaultOrigin, transaction } = {}) {
  const mcpRepo = db.getRepository?.('aiMcpClients');
  if (!mcpRepo || !Array.isArray(servers) || !servers.length) return [];
  const origin = resolveLoopbackOrigin(defaultOrigin);
  const synced = [];
  for (const srv of servers) {
    if (!srv?.name) continue;
    let url = String(srv.url || '').trim();
    if (url.startsWith('http://127.0.0.1:13000') && origin !== 'http://127.0.0.1:13000') {
      url = `${origin}${url.slice('http://127.0.0.1:13000'.length)}`;
    }
    validateMcpServerUrl(url);
    const useUserContext = srv.useUserContext !== false;
    const payload = {
      name: srv.name,
      title: srv.title || srv.name,
      description: srv.description || `LatticeDX MCP connector (${srv.name})`,
      enabled: srv.enabled !== false,
      transport: 'http',
      useUserContext,
      url,
      headers: useUserContext ? { Authorization: 'Bearer {{request.token}}' } : {},
      args: [],
      env: {},
      restart: {},
    };
    const existing = await mcpRepo.findOne({ filter: { name: srv.name }, transaction });
    if (existing && typeof existing.update === 'function') await existing.update(payload, { transaction });
    else await mcpRepo.create({ values: payload, transaction });
    synced.push(srv.name);
  }
  return synced;
}

async function syncProfileToNocobaseAi(db, profileInput, { adminToolNames = [], defaultOrigin, includeStarterPersonas = false, starterOptIn = false, suppressSurfaceEvent = false } = {}) {
  if (!db?.getRepository) return { synced: false };
  const profile = enforceProfileRoleLock(profileInput, adminToolNames);
  const isOptionalStarter = Boolean(
    profile.isStarterOptional
    || profileInput?.isStarterOptional
    || OPTIONAL_STARTER_USERNAMES.has(String(profile.username || '').trim().toLowerCase()),
  );
  const isStarterOptedIn = Boolean(starterOptIn || profileInput?.starterOptIn || includeStarterPersonas);
  const nativeEnabled = (profile.enabled !== false) && (!isOptionalStarter || isStarterOptedIn);
  const nativeAllowedRoles = isOptionalStarter && !isStarterOptedIn
    ? []
    : (profile.username === 'dxos-coordinator'
      ? profile.allowedRoles.filter((r) => r !== 'root' && r !== 'admin' && r !== 'ldx_admin')
      : profile.allowedRoles);

  const tools = [];
  const perms = normalizeToolPermissionsMap(profile.toolPermissions !== undefined ? profile.toolPermissions : profile.toolPermissionsJson);
  for (const [name, mode] of Object.entries(perms)) {
    if (mode === 'ALLOW' || mode === 'ASK') {
      tools.push({ name, autoCall: mode === 'ALLOW' });
    }
  }
  if (profile.allowSubAgentDispatch || profile.username === 'dxos-coordinator') {
    for (const subTool of SUB_AGENT_TOOLS) {
      if (!tools.some((t) => t.name === subTool)) tools.push({ name: subTool, autoCall: true });
    }
  }

  const empValues = {
    username: profile.username,
    nickname: profile.nickname,
    position: profile.position,
    avatar: profile.avatar || 'nocobase-015-male',
    bio: profile.bio || '',
    greeting: profile.greeting || '',
    about: profile.systemPrompt || '',
    enabled: nativeEnabled,
    builtIn: false,
    category: 'business',
    deprecated: false,
    modelSettings: {
      enabled: true,
      models: [{ llmService: profile.llmService || 'local-9router', model: profile.modelName || 'ag/gemini-3.8-flash' }],
    },
    skillSettings: {
      skillsVersion: 2,
      toolsVersion: 2,
      skills: profile.isAdminBuilder ? [...DEFAULT_SKILLS, 'dxos-employee-onboarding'] : [...DEFAULT_SKILLS],
      tools,
    },
  };

  const runSync = async (transaction) => {
    const empRepo = db.getRepository('aiEmployees');
    if (empRepo) {
      const existingEmp = typeof empRepo.findOne === 'function'
        ? await empRepo.findOne({ filter: { username: profile.username }, transaction }).catch(() => null)
        : null;
      if (existingEmp && typeof existingEmp.update === 'function') {
        await existingEmp.update(empValues, { transaction });
      } else if (typeof empRepo.create === 'function') {
        await empRepo.create({ values: empValues, transaction });
      }
      await replaceEmployeeRoleBindings(db, profile.username, nativeAllowedRoles, transaction);
    }
    const mcpSynced = await syncMcpClients(db, profile.mcpServers, { defaultOrigin, transaction });
    return { synced: Boolean(empRepo), username: profile.username, allowedRoles: profile.allowedRoles, nativeAllowedRoles, nativeEnabled, mcpSynced };
  };

  const unameKey = String(profile.username || '').trim().toLowerCase();
  let result;
  activeForwardSyncUsernames.add(unameKey);
  try {
    result = db.sequelize?.transaction
      ? await db.sequelize.transaction(runSync)
      : await runSync(undefined);
  } finally {
    activeForwardSyncUsernames.delete(unameKey);
  }

  if (result?.synced && !suppressSurfaceEvent) {
    try {
      const { publishSurfaceUpdate } = require('./surface-events');
      const orgScope = profile.organizationId && profile.organizationId !== 'default' && profile.organizationId !== 'all'
        ? profile.organizationId
        : '';
      publishSurfaceUpdate('*', {
        type: 'ai_employees_synced',
        reason: 'ai_employees_synced',
        scopes: ['aiEmployees'],
        ...(orgScope ? { organizationId: orgScope } : {}),
        username: profile.username,
        enabled: nativeEnabled,
        allowedRoles: nativeAllowedRoles,
        ts: Date.now(),
      });
    } catch {
      // Non-fatal in minimal test mocks
    }
  }
  return result;
}

async function syncAiEmployeeEnabledToProfile(db, employeeInstance, { transaction } = {}) {
  if (!db?.getRepository || !employeeInstance) return { synced: false };
  const username = String(val(employeeInstance, 'username') || '').trim().toLowerCase();
  if (!username || activeForwardSyncUsernames.has(username) || val(employeeInstance, 'builtIn') === true) {
    return { synced: false };
  }
  const enabled = val(employeeInstance, 'enabled') !== false;
  const profRepo = db.getRepository('latticeAiProfiles');
  if (!profRepo) return { synced: false };
  const updated = await runWithSystemRlsBypass(db, async (rlsTx) => {
    const tx = transaction || rlsTx;
    const txOpt = tx ? { transaction: tx } : {};
    const existing = typeof profRepo.findOne === 'function'
      ? await profRepo.findOne({ filter: { username }, ...txOpt }).catch(() => null)
      : null;
    if (!existing) return null;
    const currentEnabled = val(existing, 'enabled') !== false;
    if (currentEnabled === enabled) return { changed: false, organizationId: val(existing, 'organizationId') || '' };
    if (typeof existing.update === 'function') {
      await existing.update({ enabled }, txOpt);
    } else if (typeof profRepo.update === 'function') {
      await profRepo.update({ filter: { username }, values: { enabled }, ...txOpt });
    }
    return { changed: true, organizationId: val(existing, 'organizationId') || '' };
  });
  if (!updated) return { synced: false };
  if (updated.changed) {
    try {
      const { publishSurfaceUpdate } = require('./surface-events');
      const orgScope = updated.organizationId && updated.organizationId !== 'default' && updated.organizationId !== 'all'
        ? updated.organizationId
        : '';
      publishSurfaceUpdate('*', {
        type: 'ai_employees_synced',
        reason: 'ai_employees_synced',
        scopes: ['aiEmployees'],
        ...(orgScope ? { organizationId: orgScope } : {}),
        username,
        enabled,
        ts: Date.now(),
      });
    } catch {
      // Non-fatal
    }
  }
  return { synced: true, changed: Boolean(updated.changed), username, enabled };
}

async function installAiRoleGrants(db) {
  const roles = db?.getRepository?.('roles');
  const resources = db?.getRepository?.('dataSourcesRolesResources');
  if (!roles || !resources) return { granted: [] };
  const fields = ['id', 'createdAt', 'updatedAt', ...aiProfiles.fields.map((f) => f.name)];
  const adminRole = 'ldx_admin';
  const granted = [];
  const run = async (transaction) => {
    if (await roles.findOne({ filter: { name: adminRole }, transaction })) {
      const filter = { name: aiProfiles.name, roleName: adminRole, dataSourceKey: 'main' };
      if (!(await resources.findOne({ filter, transaction }))) {
        await resources.create({
          values: {
            ...filter,
            usingActionsConfig: true,
            actions: [
              { name: 'view', fields },
              { name: 'create', fields: fields.filter((f) => !['id', 'createdAt', 'updatedAt', 'isAdminBuilder', 'allowedRoles'].includes(f)) },
              { name: 'update', fields: fields.filter((f) => !['id', 'createdAt', 'updatedAt', 'isAdminBuilder', 'allowedRoles'].includes(f)) },
              { name: 'destroy' },
            ],
          },
          transaction,
        });
        granted.push(adminRole);
      }
    }
  };
  if (db.sequelize?.transaction) await db.sequelize.transaction(run);
  else await run(undefined);
  return { granted };
}

async function rebindStarterAgentsToService(
  db,
  {
    llmService,
    modelName = '',
    actorUser = null,
    defaultOrigin = '',
    preserveActiveArchitect = false,
    rebindAllAgents = false,
    adminToolNames = [],
  } = {},
) {
  const targetService = String(llmService || '').trim();
  const targetModel = String(modelName || '').trim();
  if (!db?.getRepository || !targetService) {
    return { reboundAgents: [], llmService: targetService, modelName: targetModel || null };
  }

  const starterUsernames = STARTER_AI_BLUEPRINTS.map((b) => b.username);
  return runWithSystemRlsBypass(db, async (transaction) => {
    const txOpt = transaction ? { transaction } : {};
    const llmRepo = db.getRepository('llmServices');
    const activeServices = new Set();
    if (llmRepo && typeof llmRepo.find === 'function') {
      const llmRows = (await llmRepo.find({ limit: 200, ...txOpt })) || [];
      for (const row of llmRows) {
        const name = String(val(row, 'name') || '').trim();
        if (name && val(row, 'enabled') !== false) {
          activeServices.add(name);
        }
      }
    } else if (llmRepo && typeof llmRepo.findOne === 'function') {
      const targetRow = await llmRepo.findOne({ filter: { name: targetService }, ...txOpt }).catch(() => null);
      if (targetRow && val(targetRow, 'enabled') !== false) {
        activeServices.add(targetService);
      }
    }

    const profRepo = db.getRepository('latticeAiProfiles');
    const empRepo = db.getRepository('aiEmployees');
    const profMap = new Map();
    const empMap = new Map();
    const discoveredUsernames = new Map();
    const registerUsername = (rawName) => {
      const original = String(rawName || '').trim();
      const key = original.toLowerCase();
      if (key && !BUILTIN_NOCOBASE_BOT_USERNAMES.has(key) && !discoveredUsernames.has(key)) {
        discoveredUsernames.set(key, original);
      }
    };
    for (const starter of starterUsernames) {
      registerUsername(starter);
    }

    if (profRepo) {
      if (typeof profRepo.find === 'function') {
        const profQuery = rebindAllAgents
          ? { limit: 500, ...txOpt }
          : { filter: { username: { $in: starterUsernames } }, limit: 50, ...txOpt };
        const profRows = (await profRepo.find(profQuery)) || [];
        for (const r of profRows) {
          const rawUname = String(val(r, 'username') || '').trim();
          const uname = rawUname.toLowerCase();
          if (uname) {
            profMap.set(uname, r);
            if (rebindAllAgents) registerUsername(rawUname);
          }
        }
      } else if (typeof profRepo.findOne === 'function') {
        for (const starter of starterUsernames) {
          const r = await profRepo.findOne({ filter: { username: starter }, ...txOpt }).catch(() => null);
          if (r) {
            const rawUname = String(val(r, 'username') || starter).trim();
            profMap.set(rawUname.toLowerCase(), r);
          }
        }
      }
    }
    if (empRepo) {
      if (typeof empRepo.find === 'function') {
        const empQuery = rebindAllAgents
          ? { limit: 500, ...txOpt }
          : { filter: { username: { $in: starterUsernames } }, limit: 50, ...txOpt };
        const empRows = (await empRepo.find(empQuery)) || [];
        for (const r of empRows) {
          const rawUname = String(val(r, 'username') || '').trim();
          const uname = rawUname.toLowerCase();
          if (uname) {
            empMap.set(uname, r);
            if (rebindAllAgents) registerUsername(rawUname);
          }
        }
      } else if (typeof empRepo.findOne === 'function') {
        for (const starter of starterUsernames) {
          const r = await empRepo.findOne({ filter: { username: starter }, ...txOpt }).catch(() => null);
          if (r) {
            const rawUname = String(val(r, 'username') || starter).trim();
            empMap.set(rawUname.toLowerCase(), r);
          }
        }
      }
    }

    const targetList = rebindAllAgents
      ? [...discoveredUsernames.entries()]
      : starterUsernames.map((u) => [u.toLowerCase(), u]);

    const reboundAgents = [];
    for (const [usernameKey, fallbackUsername] of targetList) {
      if (BUILTIN_NOCOBASE_BOT_USERNAMES.has(usernameKey)) continue;
      const profRow = profMap.get(usernameKey) || null;
      const empRow = empMap.get(usernameKey) || null;
      if (!profRow && !empRow) continue;
      if (val(empRow, 'builtIn') === true) continue;

      const originalProfileUsername = String(val(profRow, 'username') || fallbackUsername).trim();
      const originalEmpUsername = String(val(empRow, 'username') || fallbackUsername).trim();
      const canonicalUsername = originalProfileUsername || originalEmpUsername || fallbackUsername;

      const empModels = val(empRow, 'modelSettings')?.models;
      const empFirst = Array.isArray(empModels) ? empModels[0] : null;
      const currentService = String(val(profRow, 'llmService') || empFirst?.llmService || '').trim();
      const currentModel = String(val(profRow, 'modelName') || empFirst?.model || '').trim();

      let hasActiveService = Boolean(currentService) && activeServices.has(currentService);
      if (!hasActiveService && currentService && llmRepo && typeof llmRepo.find !== 'function' && typeof llmRepo.findOne === 'function') {
        const svcRow = await llmRepo.findOne({ filter: { name: currentService }, ...txOpt }).catch(() => null);
        hasActiveService = Boolean(svcRow && val(svcRow, 'enabled') !== false);
      }

      const isArchitect = usernameKey === 'dxos-architect';
      const shouldRebind = rebindAllAgents
        ? (isArchitect ? (!preserveActiveArchitect || !hasActiveService) : true)
        : (isArchitect ? (!preserveActiveArchitect || !hasActiveService) : !hasActiveService);
      if (!shouldRebind) continue;

      const nextModel = targetModel || currentModel || (targetService === 'quick-deepseek' ? 'deepseek-flash' : 'ag/gemini-3.8-flash');
      if (profRow) {
        if (typeof profRow.update === 'function') {
          await profRow.update({ llmService: targetService, modelName: nextModel }, txOpt);
        } else if (typeof profRepo?.update === 'function') {
          await profRepo.update({ filter: { username: originalProfileUsername }, values: { llmService: targetService, modelName: nextModel }, ...txOpt });
        }
      }

      if (empRow) {
        const prevSettings = val(empRow, 'modelSettings');
        const nextSettings = {
          ...(prevSettings && typeof prevSettings === 'object' ? prevSettings : {}),
          enabled: true,
          models: [{ llmService: targetService, model: nextModel }],
        };
        if (typeof empRow.update === 'function') {
          await empRow.update({ modelSettings: nextSettings }, txOpt);
        } else if (typeof empRepo?.update === 'function') {
          await empRepo.update({ filter: { username: originalEmpUsername }, values: { modelSettings: nextSettings }, ...txOpt });
        }
      } else if (profRow && empRepo && typeof empRepo.create === 'function') {
        const blueprint = STARTER_AI_BLUEPRINTS.find((b) => b.username === usernameKey) || {};
        await syncProfileToNocobaseAi(db, {
          ...blueprint,
          username: originalProfileUsername,
          nickname: val(profRow, 'nickname') || blueprint.nickname || originalProfileUsername,
          position: val(profRow, 'position') || blueprint.position,
          bio: val(profRow, 'bio') ?? blueprint.bio,
          greeting: val(profRow, 'greeting') ?? blueprint.greeting,
          systemPrompt: val(profRow, 'systemPrompt') ?? blueprint.systemPrompt,
          enabled: val(profRow, 'enabled') !== false,
          isAdminBuilder: Boolean(val(profRow, 'isAdminBuilder')),
          allowSubAgentDispatch: Boolean(val(profRow, 'allowSubAgentDispatch')),
          isStarterOptional: Boolean(blueprint.isStarterOptional || OPTIONAL_STARTER_USERNAMES.has(usernameKey)),
          allowedRoles: val(profRow, 'allowedRoles') || blueprint.allowedRoles,
          toolPermissions: val(profRow, 'toolPermissions') || blueprint.toolPermissions,
          mcpServers: val(profRow, 'mcpServers') || blueprint.mcpServers,
          llmService: targetService,
          modelName: nextModel,
        }, { adminToolNames, defaultOrigin });
      }
      reboundAgents.push(canonicalUsername);
    }

    return {
      reboundAgents,
      llmService: targetService,
      modelName: targetModel || null,
      actorUsername: val(actorUser, 'username') || null,
    };
  });
}

async function recordSubAgentDispatchAudit(
  db,
  {
    actor = {},
    sourceAgentId = 'dxos-coordinator',
    targetAgentId = '',
    question = '',
    answer = '',
    subSessionId = '',
    status = 'allowed',
    errorCode = null,
  } = {},
) {
  if (!db) return { recorded: false, reason: 'db_unavailable' };
  const target = String(targetAgentId || '').trim().toLowerCase();
  if (!target) return { recorded: false, reason: 'target_missing' };
  const source = String(sourceAgentId || 'dxos-coordinator').trim().toLowerCase();
  let organizationId = String(actor.organizationId || '').trim();
  if (!organizationId) {
    organizationId = await resolveDefaultOrganizationId(db, { fallback: '' }).catch(() => '');
  }
  const cleanStatus = status === 'denied' ? 'denied' : (status === 'error' ? 'error' : 'allowed');
  const cleanSession = String(subSessionId || '').trim().slice(0, 100);
  const taskIdRaw = cleanSession ? `subagent_${cleanSession}` : `subagent_${Date.now().toString(36)}`;
  const taskId = taskIdRaw.replace(/[^a-zA-Z0-9._:-]/g, '_').slice(0, 128);

  await recordAiAuditLog(db, {
    actorUserId: actor.userId ?? null,
    actorUsername: actor.username || null,
    organizationId: organizationId || null,
    channel: 'sub-agent',
    aiEmployee: target,
    toolName: 'dispatch-sub-agent-task',
    argsSummary: {
      sourceAgentId: source,
      targetAgentId: target,
      ...(cleanSession ? { subSessionId: cleanSession } : {}),
      taskId,
    },
    status: cleanStatus,
    errorCode: errorCode || null,
    resultSummary: `${source} -> ${target}${cleanSession ? ` (${cleanSession})` : ''}: ${String(question || '').slice(0, 160)}`,
  });

  const tasksRepo = db?.getRepository?.('latticeA2aTasks');
  if (tasksRepo && typeof tasksRepo.create === 'function' && organizationId) {
    try {
      await runWithTenantRls(db, organizationId, async () => {
        const existing = typeof tasksRepo.findOne === 'function'
          ? await tasksRepo.findOne({ filter: { organizationId, taskId } })
          : null;
        if (!existing) {
          const messages = [];
          if (question) messages.push({ role: 'user', parts: [{ type: 'text', text: String(question).slice(0, 4000) }] });
          if (answer) messages.push({ role: 'agent', parts: [{ type: 'text', text: String(answer).slice(0, 4000) }] });
          await tasksRepo.create({
            values: {
              taskId,
              organizationId,
              sourceAgentId: source,
              targetAgentId: target,
              peerUrl: null,
              status: cleanStatus === 'allowed' ? 'completed' : 'failed',
              messagesJson: messages,
              artifactsJson: [{ name: 'sub-agent-dispatch', parts: [{ type: 'data', data: { sourceAgentId: source, targetAgentId: target, subSessionId: cleanSession || null } }] }],
              metadataJson: { sourceAgentId: source, subSessionId: cleanSession || null, channel: 'sub-agent' },
              errorJson: cleanStatus === 'allowed' ? null : { code: errorCode || 'SUB_AGENT_FAILED' },
              createdById: actor.userId != null ? String(actor.userId) : null,
              idempotencyKey: null,
            },
          });
        }
      });
    } catch {
      // Do not fail audit logging if latticeA2aTasks table is unavailable in minimal mocks
    }
  }

  return { recorded: true, taskId, organizationId: organizationId || null, sourceAgentId: source, targetAgentId: target };
}

module.exports = {
  ALL_LDX_ROLES,
  DEFAULT_ADMIN_ROLES,
  DEFAULT_NON_BUILDER_ROLES,
  val,
  enforceProfileRoleLock,
  syncMcpClients,
  syncProfileToNocobaseAi,
  syncAiEmployeeEnabledToProfile,
  installAiRoleGrants,
  rebindStarterAgentsToService,
  recordSubAgentDispatchAudit,
};
