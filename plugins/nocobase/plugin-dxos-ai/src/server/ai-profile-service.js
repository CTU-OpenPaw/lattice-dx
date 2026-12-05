/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const {
  STARTER_AI_BLUEPRINTS,
  OPTIONAL_STARTER_USERNAMES,
  LEGACY_WORKFLOW_TASKS_TOOL,
  normalizeToolPermissionsMap,
  resolveStarterDefaultLlm,
  validateAiProfilePayload,
  recordAiAuditLog,
  resolveDefaultOrganizationId,
} = require('./ai-schemas');

const BUILTIN_NOCOBASE_AI_USERNAMES = Object.freeze([
  'atlas',
  'dara',
  'dex',
  'ellis',
  'lexi',
  'nathan',
  'vera',
  'viz',
]);
const BUILTIN_NOCOBASE_AI_SET = new Set(BUILTIN_NOCOBASE_AI_USERNAMES);

function isBuiltinNocobaseBot(rowOrUsername) {
  if (!rowOrUsername) return false;
  if (typeof rowOrUsername === 'string') {
    return BUILTIN_NOCOBASE_AI_SET.has(rowOrUsername.trim().toLowerCase());
  }
  if (val(rowOrUsername, 'builtIn') === true) return true;
  const uname = String(val(rowOrUsername, 'username') || '').trim().toLowerCase();
  return Boolean(uname && BUILTIN_NOCOBASE_AI_SET.has(uname));
}

async function disableBuiltinNocobaseAiBots(db, { transaction } = {}) {
  const empRepo = db?.getRepository?.('aiEmployees');
  if (!empRepo) return { disabled: [] };
  const disabled = [];
  await runWithSystemRlsBypass(db, async (rlsTx) => {
    const tx = transaction || rlsTx;
    const txOpt = tx ? { transaction: tx } : {};
    let rows = [];
    if (typeof empRepo.find === 'function') {
      rows = (await empRepo.find({ limit: 300, ...txOpt }).catch(() => [])) || [];
    } else if (typeof empRepo.findOne === 'function') {
      for (const uname of BUILTIN_NOCOBASE_AI_USERNAMES) {
        const hit = await empRepo.findOne({ filter: { username: uname }, ...txOpt }).catch(() => null);
        if (hit) rows.push(hit);
      }
    }
    for (const row of rows) {
      if (!isBuiltinNocobaseBot(row)) continue;
      if (val(row, 'enabled') === false) continue;
      const rawUname = String(val(row, 'username') || '').trim();
      if (typeof row.update === 'function') {
        await row.update({ enabled: false }, txOpt);
      } else if (rawUname && typeof empRepo.update === 'function') {
        await empRepo.update({ filter: { username: rawUname }, values: { enabled: false }, ...txOpt });
      }
      if (rawUname) disabled.push(rawUname.toLowerCase());
    }
  });
  return { disabled };
}
const {
  ALL_LDX_ROLES,
  DEFAULT_ADMIN_ROLES,
  val,
  enforceProfileRoleLock,
  syncProfileToNocobaseAi,
} = require('./ai-sync');
const { ADMIN_BUILDER_TOOL_NAMES, OPERATIONAL_TOOL_NAMES, MEMORY_TOOL_NAMES } = require('./ai-tools-core');
const { runWithTenantRls, runWithSystemRlsBypass, runInRlsSavepoint } = require('./ai-rls');
const { ensureLocalLlmServiceRecord } = require('./ai-llm-health');

function serializeProfile(row, defaultOrgId = '') {
  if (!row) return null;
  const username = String(val(row, 'username') || '').trim().toLowerCase();
  return {
    id: val(row, 'id') ?? null,
    username: val(row, 'username'),
    nickname: val(row, 'nickname'),
    position: val(row, 'position') || '',
    departmentScope: val(row, 'departmentScope') || 'general',
    organizationId: val(row, 'organizationId') || defaultOrgId || null,
    avatar: val(row, 'avatar') || 'nocobase-015-male',
    bio: val(row, 'bio') || '',
    greeting: val(row, 'greeting') || '',
    systemPrompt: val(row, 'systemPrompt') || '',
    llmService: val(row, 'llmService') || 'local-9router',
    modelName: val(row, 'modelName') || 'ag/gemini-3.8-flash',
    enabled: val(row, 'enabled') !== false,
    isAdminBuilder: Boolean(val(row, 'isAdminBuilder')),
    allowSubAgentDispatch: Boolean(val(row, 'allowSubAgentDispatch')),
    isStarterOptional: Boolean(val(row, 'isStarterOptional') ?? OPTIONAL_STARTER_USERNAMES.has(username)),
    allowedRoles: Array.isArray(val(row, 'allowedRoles')) ? val(row, 'allowedRoles') : [],
    toolPermissions: normalizeToolPermissionsMap(val(row, 'toolPermissions') ?? val(row, 'toolPermissionsJson')),
    mcpServers: Array.isArray(val(row, 'mcpServers')) ? val(row, 'mcpServers') : [],
    portalBindings: Array.isArray(val(row, 'portalBindings')) ? val(row, 'portalBindings') : [],
    quickPrompts: Array.isArray(val(row, 'quickPrompts')) ? val(row, 'quickPrompts') : [],
    version: Number(val(row, 'version')) || 1,
    createdAt: val(row, 'createdAt') || null,
    updatedAt: val(row, 'updatedAt') || null,
  };
}

function serializeAuditLog(row) {
  return {
    id: val(row, 'id'),
    actorUserId: val(row, 'actorUserId'),
    actorUsername: val(row, 'actorUsername'),
    organizationId: val(row, 'organizationId'),
    channel: val(row, 'channel'),
    aiEmployee: val(row, 'aiEmployee'),
    toolName: val(row, 'toolName'),
    argsSummary: val(row, 'argsSummary') || {},
    status: val(row, 'status'),
    durationMs: Number(val(row, 'durationMs')) || 0,
    promptTokens: Number(val(row, 'promptTokens')) || 0,
    completionTokens: Number(val(row, 'completionTokens')) || 0,
    estimatedCostUsd: Number(val(row, 'estimatedCostUsd')) || 0,
    piiRedactedCount: Number(val(row, 'piiRedactedCount')) || 0,
    errorCode: val(row, 'errorCode') || null,
    resultSummary: val(row, 'resultSummary') || null,
    createdAt: val(row, 'createdAt') || null,
  };
}

function buildCatalogMeta(activeLlm = null, env = process.env) {
  const fallbackLlm = resolveStarterDefaultLlm(env);
  return {
    starterCount: STARTER_AI_BLUEPRINTS.length,
    availableTools: [...ADMIN_BUILDER_TOOL_NAMES, ...OPERATIONAL_TOOL_NAMES, ...MEMORY_TOOL_NAMES],
    adminBuilderTools: [...ADMIN_BUILDER_TOOL_NAMES],
    operationalTools: [...OPERATIONAL_TOOL_NAMES],
    memoryTools: [...MEMORY_TOOL_NAMES],
    roleOptions: [...DEFAULT_ADMIN_ROLES, ...ALL_LDX_ROLES],
    defaultLlmService: activeLlm?.llmService || fallbackLlm.llmService,
    defaultModelName: activeLlm?.modelName || fallbackLlm.modelName,
  };
}

function extractFirstModelName(serviceRow, fallbackModel = '') {
  if (!serviceRow) return fallbackModel;
  let enabledModels = val(serviceRow, 'enabledModels');
  if (typeof enabledModels === 'string' && enabledModels.trim().startsWith('{')) {
    try { enabledModels = JSON.parse(enabledModels); } catch { enabledModels = null; }
  }
  const modelList = Array.isArray(enabledModels?.models)
    ? enabledModels.models
    : (Array.isArray(enabledModels) ? enabledModels : []);
  const firstModel = modelList[0];
  const opts = val(serviceRow, 'options');
  const resolved = String(
    (typeof firstModel === 'string' ? firstModel : (firstModel?.value || firstModel?.model || firstModel?.name))
    || (opts && typeof opts === 'object' ? (opts.model || opts.modelName) : '')
    || fallbackModel
    || '',
  ).trim();
  return resolved;
}

async function resolveActiveLlmForProfile(db, env = process.env) {
  const llmRepo = db?.getRepository?.('llmServices');
  if (!llmRepo) return null;
  let rows = [];
  await runWithSystemRlsBypass(db, async () => {
    if (typeof llmRepo.find === 'function') {
      rows = (await llmRepo.find({ limit: 50 }).catch(() => [])) || [];
    } else if (typeof llmRepo.findOne === 'function') {
      for (const candidate of ['quick-deepseek', 'quick-openai', 'quick-google-genai', 'quick-anthropic', 'local-9router']) {
        const hit = await llmRepo.findOne({ filter: { name: candidate } }).catch(() => null);
        if (hit) rows.push(hit);
      }
    }
  });
  const activeRows = rows.filter((r) => val(r, 'enabled') !== false && String(val(r, 'name') || '').trim());
  if (!activeRows.length) return null;
  const preferred = activeRows.find((r) => String(val(r, 'name') || '').trim() === 'quick-deepseek')
    || activeRows.find((r) => String(val(r, 'name') || '').trim() !== 'local-9router')
    || activeRows[0];
  const serviceName = String(val(preferred, 'name') || '').trim();
  if (!serviceName) return null;
  const fallbackModel = serviceName === 'quick-deepseek'
    ? (String(env?.DEEPSEEK_MODEL || 'deepseek-flash').trim() || 'deepseek-flash')
    : 'ag/gemini-3.8-flash';
  const modelName = extractFirstModelName(preferred, fallbackModel) || fallbackModel;
  return { llmService: serviceName, modelName };
}

async function upsertAndSyncProfile(db, input, { actorUser, defaultOrigin, defaultOrganizationId = '', auditToolName = 'dxosAi:saveProfile', starterOptIn, includeStarterPersonas = false, env = process.env } = {}) {
  const resolvedDefaultOrg = defaultOrganizationId || (await resolveDefaultOrganizationId(db, { actor: actorUser, env, fallback: 'default' }));
  const explicitService = String(input?.llmService ?? input?.modelService ?? '').trim();
  const explicitModel = String(input?.modelName ?? '').trim();
  let effectiveInput = input && typeof input === 'object' ? { ...input } : {};
  const shouldOverrideStarterLlm = Boolean(effectiveInput.isStarterBlueprint) && explicitService === 'local-9router';
  if ((!explicitService || shouldOverrideStarterLlm) && effectiveInput.autoBindActiveLlm !== false) {
    const activeLlm = await resolveActiveLlmForProfile(db, env).catch(() => null);
    if (activeLlm?.llmService && (!explicitService || activeLlm.llmService !== 'local-9router')) {
      effectiveInput.llmService = activeLlm.llmService;
      if ((!explicitModel || shouldOverrideStarterLlm) && activeLlm.modelName) {
        effectiveInput.modelName = activeLlm.modelName;
      }
    }
  }
  delete effectiveInput.isStarterBlueprint;
  const validated = validateAiProfilePayload(effectiveInput, {
    adminToolNames: ADMIN_BUILDER_TOOL_NAMES,
    defaultOrganizationId: resolvedDefaultOrg,
  });
  const locked = enforceProfileRoleLock(validated, ADMIN_BUILDER_TOOL_NAMES);
  const profileRepo = db?.getRepository?.('latticeAiProfiles');
  let savedRow = locked;

  if (profileRepo) {
    savedRow = await runWithTenantRls(db, locked.organizationId, async () => {
      const existing = await profileRepo.findOne({ filter: { username: locked.username } });
      const nextVersion = existing ? (Number(val(existing, 'version')) || 1) + 1 : locked.version;
      const recordValues = { ...locked, version: nextVersion };
      if (existing && typeof existing.update === 'function') {
        return existing.update(recordValues);
      }
      return profileRepo.create({ values: recordValues });
    });
  }

  const normalized = serializeProfile(savedRow, resolvedDefaultOrg) || locked;
  const effectiveStarterOptIn = starterOptIn !== undefined
    ? Boolean(starterOptIn)
    : (input?.starterOptIn !== undefined
      ? Boolean(input.starterOptIn)
      : (auditToolName === 'dxosAi:saveProfile' && OPTIONAL_STARTER_USERNAMES.has(normalized.username)
        ? normalized.enabled !== false
        : false));
  const sync = await syncProfileToNocobaseAi(db, normalized, {
    adminToolNames: ADMIN_BUILDER_TOOL_NAMES,
    defaultOrigin,
    includeStarterPersonas,
    starterOptIn: effectiveStarterOptIn,
  });

  if (auditToolName) {
    await recordAiAuditLog(db, {
      actorUserId: val(actorUser, 'id') ?? null,
      actorUsername: val(actorUser, 'username') || null,
      organizationId: normalized.organizationId,
      channel: 'studio-sync',
      aiEmployee: normalized.username,
      toolName: auditToolName,
      argsSummary: {
        username: normalized.username,
        isAdminBuilder: normalized.isAdminBuilder,
        allowedRoles: normalized.allowedRoles,
        portalBindings: normalized.portalBindings,
      },
      status: 'allowed',
      resultSummary: `Synced AI profile ${normalized.username} (v${normalized.version})`,
    });
  }

  return { profile: normalized, sync };
}

async function computeAllTimeAuditTotals(targetDb, organizationId) {
  const empty = { records: 0, promptTokens: 0, completionTokens: 0, estimatedCostUsd: 0, piiRedactedCount: 0 };
  return runWithTenantRls(targetDb, organizationId, async () => {
    if (typeof targetDb?.sequelize?.query === 'function') {
      try {
        const [rows] = await runInRlsSavepoint(targetDb, () => targetDb.sequelize.query(
          `SELECT COUNT(*)::int AS records,
                  COALESCE(SUM("promptTokens"), 0)::bigint AS "promptTokens",
                  COALESCE(SUM("completionTokens"), 0)::bigint AS "completionTokens",
                  COALESCE(SUM("estimatedCostUsd"), 0)::double precision AS "estimatedCostUsd",
                  COALESCE(SUM("piiRedactedCount"), 0)::int AS "piiRedactedCount"
           FROM "latticeAiAuditLogs"
           WHERE "organizationId" = :organizationId;`,
          { replacements: { organizationId } },
        ));
        if (Array.isArray(rows) && rows[0]) {
          const r = rows[0];
          return {
            records: Number(r.records) || 0,
            promptTokens: Number(r.promptTokens) || 0,
            completionTokens: Number(r.completionTokens) || 0,
            estimatedCostUsd: Number((Number(r.estimatedCostUsd) || 0).toFixed(6)),
            piiRedactedCount: Number(r.piiRedactedCount) || 0,
          };
        }
      } catch {
        // Fallback to repository scan in mock harnesses
      }
    }
    const repo = targetDb?.getRepository?.('latticeAiAuditLogs');
    if (!repo || typeof repo.find !== 'function') return empty;
    const rows = (await repo.find({ filter: { organizationId }, sort: ['-id'], limit: 5000 })) || [];
    const totals = { ...empty };
    for (const r of rows) {
      totals.records += 1;
      totals.promptTokens += Number(val(r, 'promptTokens')) || 0;
      totals.completionTokens += Number(val(r, 'completionTokens')) || 0;
      totals.estimatedCostUsd += Number(val(r, 'estimatedCostUsd')) || 0;
      totals.piiRedactedCount += Number(val(r, 'piiRedactedCount')) || 0;
    }
    totals.estimatedCostUsd = Number(totals.estimatedCostUsd.toFixed(6));
    return totals;
  });
}

async function ensureDefaultAiWorkforce(
  db,
  { env = process.env, actorUser = null, defaultOrigin = '', defaultOrganizationId = '', forceUpdate = false } = {},
) {
  const profRepo = db?.getRepository?.('latticeAiProfiles');
  if (!profRepo || typeof profRepo.create !== 'function') {
    return { seeded: [], skipped: true, reason: 'REPOS_NOT_READY' };
  }

  let llm;
  try {
    llm = await runWithSystemRlsBypass(db, () => ensureLocalLlmServiceRecord(db, env));
  } catch (err) {
    if (forceUpdate) throw err;
    llm = { configured: false, skipped: true, reason: err?.message || 'LLM_SERVICE_NOT_READY' };
  }

  const resolvedOrigin = defaultOrigin || env?.NOCOBASE_INTERNAL_URL || '';
  let outcome;
  try {
    outcome = await runWithSystemRlsBypass(db, async () => {
      const resolvedDefaultOrg = defaultOrganizationId
        || (await resolveDefaultOrganizationId(db, { actor: actorUser, env, fallback: 'default' }));
      const seeded = [];
      const existing = [];
      const starterSet = new Set(STARTER_AI_BLUEPRINTS.map((b) => b.username));

      const existingMap = new Map();
      if (!forceUpdate && typeof profRepo.find === 'function') {
        const existingStarterRows = (await profRepo.find({
          filter: { username: { $in: [...starterSet] } },
          limit: 100,
        })) || [];
        for (const row of existingStarterRows) {
          const uname = String(val(row, 'username') || '').trim().toLowerCase();
          if (uname) existingMap.set(uname, row);
        }
      }

      for (const bp of STARTER_AI_BLUEPRINTS) {
        if (!forceUpdate) {
          let already = existingMap.get(bp.username);
          if (!already && typeof profRepo.findOne === 'function') {
            already = await profRepo.findOne({ filter: { username: bp.username } });
          }
          if (already) {
            existing.push(bp.username);
            continue;
          }
        }
        const res = await upsertAndSyncProfile(db, { ...bp, isStarterBlueprint: true, organizationId: bp.organizationId || resolvedDefaultOrg }, {
          actorUser,
          defaultOrigin: resolvedOrigin,
          defaultOrganizationId: resolvedDefaultOrg,
          auditToolName: null,
          starterOptIn: false,
          env,
        });
        seeded.push(res.profile.username);
      }

      if (forceUpdate && typeof profRepo.find === 'function') {
        const existingRows = (await profRepo.find({ limit: 500 })) || [];
        for (const row of existingRows) {
          const uname = String(val(row, 'username') || '').trim().toLowerCase();
          if (!uname || starterSet.has(uname)) continue;
          const rawPerms = val(row, 'toolPermissions') ?? val(row, 'toolPermissionsJson');
          const hasLegacyKey = rawPerms && typeof rawPerms === 'object' && Object.prototype.hasOwnProperty.call(rawPerms, LEGACY_WORKFLOW_TASKS_TOOL);
          const hasLegacyCol = val(row, 'toolPermissionsJson') !== undefined;
          if (hasLegacyKey || hasLegacyCol) {
            await upsertAndSyncProfile(db, serializeProfile(row, resolvedDefaultOrg), {
              actorUser,
              defaultOrigin: resolvedOrigin,
              defaultOrganizationId: resolvedDefaultOrg,
              auditToolName: null,
            });
          }
        }
      }

      await disableBuiltinNocobaseAiBots(db);
      return { seeded, existing };
    });
  } catch (err) {
    const msg = String(err?.message || '');
    const code = err?.original?.code || err?.parent?.code || err?.code || '';
    if (!forceUpdate && (code === '42P01' || /does not exist|no such table/i.test(msg))) {
      return { seeded: [], skipped: true, reason: 'REPOS_NOT_READY' };
    }
    throw err;
  }

  return {
    seeded: outcome.seeded,
    existing: outcome.existing,
    profiles: outcome.seeded,
    skipped: false,
    llm,
  };
}

module.exports = {
  BUILTIN_NOCOBASE_AI_USERNAMES,
  BUILTIN_NOCOBASE_AI_SET,
  isBuiltinNocobaseBot,
  disableBuiltinNocobaseAiBots,
  serializeProfile,
  serializeAuditLog,
  buildCatalogMeta,
  resolveActiveLlmForProfile,
  upsertAndSyncProfile,
  computeAllTimeAuditTotals,
  ensureDefaultAiWorkforce,
};
