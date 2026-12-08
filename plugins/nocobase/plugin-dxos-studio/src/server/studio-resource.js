/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { listWorkflowTemplates, buildWorkflowTemplate } = require('./workflow-templates');
const { createDxosAutomationsActions } = require('./automation-engine');
const { seedBusinessPackSamples } = require('./domain-packs');
const { composePortals } = require('./portal-composer');
const { resolveServiceActor } = require('./service-scope');
const { ORG_ID_RE, defaultFoundation, runWithOptionalRls, runWithSystemRlsBypass } = require('./wms-dmn-shared');
const {
  exportSolutionBundle,
  diffSolutionBundle,
  importSolutionBundle,
  validateSolutionBundle,
  rollbackLastSolutionBundle,
} = require('./solution-bundle');

const DXOS_PLUGINS_CATALOG = [
  { packageName: '@latticedx/plugin-action-bridge', title: 'Action Bridge', spaces: ['[P]', '[H]'] },
  { packageName: '@latticedx/plugin-lattice-foundation', title: 'LatticeDX Foundation & Multi-Portal', spaces: ['[H]', '[P]', '[D]', '[I]'] },
  { packageName: '@latticedx/plugin-enterprise-auth', title: 'Enterprise SSO (Keycloak OIDC)', spaces: ['[H]'] },
  { packageName: '@latticedx/plugin-dxos-para', title: 'P.A.R.A. Knowledge Vault', spaces: ['[H]'] },
  { packageName: '@latticedx/plugin-dxos-blocks', title: 'DX-OS Configurable Native Blocks', spaces: ['[H]', '[P]', '[D]', '[I]'] },
  { packageName: '@latticedx/plugin-dxos-studio', title: 'DX-OS Admin Control Studio', spaces: ['[P]', '[H]', '[D]'] },
  { packageName: '@latticedx/plugin-dxos-ai', title: 'AI Workforce & 2-Way Enterprise MCP', spaces: ['[I]', '[P]', '[D]', '[H]'] },
];

const val = (row, key) => (typeof row?.get === 'function' ? row.get(key) : row?.[key]);

function cleanVersionString(value) {
  if (typeof value !== 'string') return '';
  const cleaned = value.trim().replace(/^v/i, '');
  if (!cleaned || /^\[object\b/i.test(cleaned)) return '';
  return cleaned;
}

async function readVersionCandidate(candidate) {
  if (candidate == null) return '';
  if (typeof candidate === 'string') return cleanVersionString(candidate);
  if (typeof candidate === 'object') {
    if (typeof candidate.get === 'function') {
      try {
        const resolved = cleanVersionString(await candidate.get());
        if (resolved) return resolved;
      } catch {}
    }
    for (const key of ['version', 'current', 'value']) {
      const resolved = cleanVersionString(candidate[key]);
      if (resolved) return resolved;
    }
  }
  return '';
}

async function resolveHostVersion(env, ...candidates) {
  const envVer = cleanVersionString(env?.NOCOBASE_VERSION);
  if (envVer) return envVer;
  for (const candidate of candidates) {
    const resolved = await readVersionCandidate(candidate);
    if (resolved) return resolved;
  }
  return '2.2.50';
}

function fail(code, status = 403, message = code) {
  return Object.assign(new Error(message), { code, status });
}

function readParams(ctx) {
  const p = ctx.action?.params || {};
  const v = p.values && typeof p.values === 'object' && !Array.isArray(p.values) ? p.values : {};
  return { ...p, ...v };
}

function readHeaderRole(ctx) {
  if (typeof ctx?.get === 'function') {
    const h = ctx.get('X-Role') || ctx.get('x-role');
    if (h != null && String(h).trim()) return String(h).trim();
  }
  const raw = ctx?.headers?.['x-role']
    ?? ctx?.headers?.['X-Role']
    ?? ctx?.request?.headers?.['x-role']
    ?? ctx?.request?.headers?.['X-Role'];
  return raw != null ? String(raw).trim() : '';
}

function extractClaimedStudioRoles(ctx) {
  const activeRole = ctx?.state?.currentRole != null ? String(ctx.state.currentRole).trim() : '';
  if (activeRole) return [activeRole];
  const headerRole = readHeaderRole(ctx);
  if (headerRole) return [headerRole];
  if (Array.isArray(ctx?.state?.currentRoles) && ctx.state.currentRoles.length) {
    return ctx.state.currentRoles.map((r) => String(r || '').trim()).filter(Boolean);
  }
  return [];
}

async function resolveStudioCallerRoles(ctx, db) {
  if (!ctx?.state?.currentUser) return [];
  const claimed = extractClaimedStudioRoles(ctx);
  const userId = val(ctx.state.currentUser, 'id');
  const ruRepo = db?.getRepository?.('rolesUsers');
  if (ruRepo && typeof ruRepo.find === 'function') {
    if (userId == null || !/^[1-9]\d*$/.test(String(userId))) return [];
    const bindings = (await ruRepo.find({ filter: { userId: Number(userId) } })) || [];
    const assigned = new Set(
      bindings
        .filter((r) => val(r, 'userId') == null || Number(val(r, 'userId')) === Number(userId))
        .map((r) => String(val(r, 'roleName') || '').trim())
        .filter(Boolean),
    );
    if (assigned.size === 0) return [];
    return claimed.length > 0 ? claimed.filter((r) => assigned.has(r)) : [...assigned];
  }
  return claimed;
}

async function isRootCaller(ctx, db) {
  const roleNames = await resolveStudioCallerRoles(ctx, db);
  return roleNames.includes('root');
}

async function isStudioAdmin(ctx, db) {
  const roleNames = await resolveStudioCallerRoles(ctx, db);
  if (!roleNames.length) return false;
  if (roleNames.includes('root')) return true;
  const rolesRepo = db?.getRepository?.('roles');
  if (!rolesRepo) return false;
  let matched = [];
  if (typeof rolesRepo.find === 'function') {
    matched = (await rolesRepo.find({ filter: { name: { $in: roleNames } } })) || [];
  } else if (typeof rolesRepo.findOne === 'function') {
    for (const rName of roleNames) {
      const row = await rolesRepo.findOne({ filter: { name: rName } });
      if (row) matched.push(row);
    }
  }
  return matched.some((r) => {
    const rName = String(val(r, 'name') || '').trim();
    if (!rName || !roleNames.includes(rName)) return false;
    if (val(r, 'allowAll') === true || val(r, 'allowConfigure') === true) return true;
    const snippets = val(r, 'snippets');
    return Array.isArray(snippets) && (snippets.includes('pm') || snippets.includes('pm.*') || snippets.includes('*'));
  });
}

function createDefaultApplyBlueprint(ctx) {
  return async (doc) => {
    const flowSurfaces = ctx?.app?.resourceManager?.getResource?.('flowSurfaces');
    const handler = flowSurfaces?.actions?.get?.('applyBlueprint')?.handler || flowSurfaces?.actions?.applyBlueprint;
    if (typeof handler !== 'function') {
      throw fail('FLOW_SURFACES_UNAVAILABLE', 503, 'Dịch vụ flowSurfaces:applyBlueprint chưa sẵn sàng.');
    }
    const subCtx = {
      app: ctx.app,
      db: ctx.db,
      state: {
        currentUser: ctx.state?.currentUser,
        currentRole: ctx.state?.currentRole,
        currentRoles: ctx.state?.currentRoles || [ctx.state?.currentRole || 'root'],
      },
      getCurrentLocale: ctx.getCurrentLocale?.bind(ctx),
      i18n: ctx.i18n,
      action: { actionName: 'applyBlueprint', params: { values: doc } },
      request: { headers: {} },
      body: null,
      throw: (s, m) => { throw fail('BLUEPRINT_ERROR', s, m); },
    };
    await handler(subCtx, async () => {});
    if ((subCtx.status && subCtx.status >= 400) || (Array.isArray(subCtx.body?.errors) && subCtx.body.errors.length)) {
      const msg = subCtx.body?.errors?.[0]?.message || `flowSurfaces:applyBlueprint failed (${subCtx.status || 400})`;
      throw fail('BLUEPRINT_ERROR', subCtx.status || 400, msg);
    }
    return subCtx.body?.data || subCtx.body || {};
  };
}

function buildPluginStatusList(rows) {
  const map = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const pkg = val(row, 'packageName') || val(row, 'name');
    if (pkg) map.set(pkg, row);
  }
  return DXOS_PLUGINS_CATALOG.map((item) => {
    const row = map.get(item.packageName);
    return {
      ...item,
      license: 'Apache-2.0',
      sdkProvidedByHost: true,
      installed: Boolean(row),
      enabled: val(row, 'enabled') === true,
      version: val(row, 'version') || '0.4.3',
    };
  });
}

function createDxosStudioActions(db, { applyBlueprint } = {}) {
  async function requireAdmin(ctx) {
    if (!ctx?.state?.currentUser) throw fail('NATIVE_LOGIN_REQUIRED', 401);
    if (!(await isStudioAdmin(ctx, db))) throw fail('DXOS_ADMIN_REQUIRED', 403, 'Chỉ quản trị viên mới truy cập được DX-OS Studio.');
  }

  function parseIncomingBundle(raw) {
    try {
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      throw fail('INVALID_SOLUTION_BUNDLE', 400, 'Invalid Solution Bundle JSON');
    }
  }

  async function resolveSolutionBundleScope(ctx, params, incomingBundle = null, { allowAllString = false } = {}) {
    const requestedOrg = params.organizationId != null ? String(params.organizationId).trim() : '';
    if (await isRootCaller(ctx, db)) {
      const metaOrg = incomingBundle?.metadata?.organizationId != null
        ? String(incomingBundle.metadata.organizationId).trim()
        : '';
      const resolved = requestedOrg || (metaOrg && metaOrg !== 'all' ? metaOrg : '');
      if (!allowAllString && resolved === 'all') {
        return { isRoot: true, organizationId: null };
      }
      return { isRoot: true, organizationId: resolved || null };
    }

    const actor = await runWithSystemRlsBypass(db, (transaction) => resolveServiceActor(db, ctx.state?.currentUser, { transaction }));
    if (requestedOrg && requestedOrg !== actor.organizationId) {
      throw fail(
        'DXOS_ORG_MISMATCH',
        403,
        'Chỉ tài khoản root mới được thao tác gói giải pháp toàn hệ thống hoặc tổ chức khác.',
      );
    }
    if (incomingBundle && typeof incomingBundle === 'object') {
      const metaOrg = incomingBundle.metadata?.organizationId != null
        ? String(incomingBundle.metadata.organizationId).trim()
        : '';
      if (metaOrg && metaOrg !== actor.organizationId) {
        throw fail(
          'DXOS_ORG_MISMATCH',
          403,
          'Gói giải pháp thuộc tổ chức khác hoặc phạm vi toàn hệ thống (all), vượt quá phạm vi tổ chức của bạn.',
        );
      }
      const gov = incomingBundle.governance;
      if (gov && typeof gov === 'object' && !Array.isArray(gov)) {
        for (const key of ['decisionTables', 'slaPolicies', 'incidentRules', 'automationRules', 'webhookSubscriptions']) {
          const items = Array.isArray(gov[key]) ? gov[key] : [];
          for (const item of items) {
            const itemOrg = item?.organizationId != null ? String(item.organizationId).trim() : '';
            if (itemOrg && itemOrg !== actor.organizationId) {
              throw fail(
                'DXOS_ORG_MISMATCH',
                403,
                `Bản ghi governance (${key}) thuộc tổ chức "${itemOrg}", vượt quá phạm vi "${actor.organizationId}".`,
              );
            }
          }
        }
      }
    }
    return { isRoot: false, organizationId: actor.organizationId };
  }

  return {
    listTemplates: async (ctx, next) => {
      if ((ctx.method || 'GET') !== 'GET') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      ctx.body = { items: listWorkflowTemplates() };
      return next();
    },

    listEmployees: async (ctx, next) => {
      if ((ctx.method || 'GET') !== 'GET') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const input = readParams(ctx);
      const filter = { active: true, ...(input.organizationId ? { organizationId: String(input.organizationId).trim() } : {}) };
      const empRepo = db.getRepository('latticeEmployees');
      const rows = empRepo
        ? await runWithSystemRlsBypass(
          db,
          (transaction) => empRepo.find({
            filter,
            appends: ['user', 'user.roles'],
            limit: 200,
            sort: ['id'],
            ...(transaction ? { transaction } : {}),
          }),
          defaultFoundation,
        )
        : [];
      const items = (Array.isArray(rows) ? rows : []).map((row) => {
        const user = val(row, 'user');
        const roles = Array.isArray(val(user, 'roles')) ? val(user, 'roles').map((r) => val(r, 'name')).filter(Boolean) : [];
        return {
          id: val(row, 'id'),
          code: val(row, 'code'),
          name: val(row, 'name'),
          email: val(row, 'email'),
          organizationId: val(row, 'organizationId'),
          userId: val(row, 'userId'),
          roles,
        };
      });
      const counts = {};
      for (const item of items) {
        if (item.organizationId) counts[item.organizationId] = (counts[item.organizationId] || 0) + 1;
      }
      const organizations = Object.keys(counts).sort((a, b) => (counts[b] - counts[a]) || a.localeCompare(b));
      ctx.body = { items, organizations, organizationCounts: counts };
      return next();
    },

    installWorkflow: async (ctx, next) => {
      if ((ctx.method || 'POST') !== 'POST') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const input = readParams(ctx);
      const templateKey = String(input.templateKey || '').trim();
      const built = buildWorkflowTemplate(templateKey, input);
      const organizationId = built.workflow.options.dxosOrganizationId;

      // Validate referenced employees belong to the same organization and are active.
      const tmplSpec = listWorkflowTemplates().find((t) => t.key === templateKey);
      const empRepo = db.getRepository('latticeEmployees');
      if (empRepo && tmplSpec) {
        const emps = await runWithSystemRlsBypass(
          db,
          (transaction) => empRepo.find({
            filter: { organizationId, active: true },
            appends: ['user', 'user.roles'],
            limit: 200,
            ...(transaction ? { transaction } : {}),
          }),
          defaultFoundation,
        );
        const byId = new Map((Array.isArray(emps) ? emps : []).map((e) => [String(val(e, 'id')), e]));
        for (const binding of tmplSpec.requiredBindings) {
          const id = String(input[binding.field] ?? '');
          const emp = byId.get(id);
          if (!emp) throw fail('DXOS_EMPLOYEE_INVALID', 400, `Nhân sự ${binding.label} (#${id}) không thuộc tổ chức ${organizationId} hoặc chưa kích hoạt.`);
          const user = val(emp, 'user');
          const roles = Array.isArray(val(user, 'roles')) ? val(user, 'roles').map((r) => val(r, 'name')) : [];
          if (roles.length && !roles.some((r) => binding.allowedRoles.includes(r))) {
            throw fail('DXOS_EMPLOYEE_ROLE_MISMATCH', 400, `Nhân sự #${id} thiếu vai trò phù hợp (${binding.allowedRoles.join(', ')}).`);
          }
        }
      }

      const wfRepo = db.getRepository('workflows');
      const nodeRepo = db.getRepository('flow_nodes');
      if (!wfRepo || !nodeRepo) throw fail('WORKFLOW_ENGINE_UNAVAILABLE', 503);

      const existing = await wfRepo.findOne({
        filter: { 'options.dxosTemplateKey': templateKey, 'options.dxosOrganizationId': organizationId, current: true },
      });
      if (existing && !input.replace) {
        const wfId = val(existing, 'id');
        ctx.body = {
          alreadyExists: true,
          workflowId: wfId,
          key: val(existing, 'key'),
          title: val(existing, 'title'),
          enabled: val(existing, 'enabled'),
          designerUrl: `/admin/settings/workflow/workflows/${wfId}`,
        };
        return next();
      }

      const enableOnCreate = input.enabled === true;
      const result = await db.sequelize.transaction(async (transaction) => {
        const workflow = await wfRepo.create({
          values: { ...built.workflow, enabled: enableOnCreate },
          transaction,
        });
        const workflowId = val(workflow, 'id');
        const createdMap = new Map();
        for (const { upstreamKey, ...nodeSpec } of built.nodes) {
          const upstreamNode = upstreamKey ? createdMap.get(upstreamKey) : null;
          const upstreamId = upstreamNode ? val(upstreamNode, 'id') : null;
          const created = await nodeRepo.create({
            values: {
              ...nodeSpec,
              workflowId,
              ...(upstreamId ? { upstreamId } : {}),
            },
            transaction,
          });
          if (upstreamNode && nodeSpec.branchIndex == null && typeof upstreamNode.update === 'function') {
            await upstreamNode.update({ downstreamId: val(created, 'id') }, { transaction });
          }
          createdMap.set(nodeSpec.key, created);
        }
        return {
          alreadyExists: false,
          workflowId,
          key: val(workflow, 'key'),
          title: val(workflow, 'title'),
          enabled: enableOnCreate,
          nodeCount: createdMap.size,
          designerUrl: `/admin/settings/workflow/workflows/${workflowId}`,
        };
      });

      ctx.body = result;
      return next();
    },

    composePortals: async (ctx, next) => {
      if ((ctx.method || 'POST') !== 'POST') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const bp = applyBlueprint || createDefaultApplyBlueprint(ctx);
      ctx.body = await composePortals(db, { applyBlueprint: bp });
      return next();
    },

    pluginStatus: async (ctx, next) => {
      if ((ctx.method || 'GET') !== 'GET') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const rows = (await db.getRepository('applicationPlugins')?.find({})) || [];
      ctx.body = { items: buildPluginStatusList(rows) };
      return next();
    },

    readiness: async (ctx, next) => {
      if ((ctx.method || 'GET') !== 'GET') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const safeCount = async (repoName, filter = {}) => {
        if (typeof db.hasCollection === 'function' && !db.hasCollection(repoName)) return 0;
        const repo = db.getRepository(repoName);
        if (!repo || typeof repo.count !== 'function') return 0;
        try { return await repo.count({ filter }); } catch { return 0; }
      };
      const pluginRows = (await db.getRepository('applicationPlugins')?.find({})) || [];
      const portalRows = (await db.getRepository('uiLayouts')?.find({})) || [];
      const customPortals = portalRows.filter((p) => String(val(p, 'uid') || '').startsWith('ldx-portal-'));
      const hostVersion = await resolveHostVersion(process.env, db?.app?.version, ctx?.app?.version);
      ctx.body = {
        portalCount: customPortals.length,
        workflowCount: await safeCount('workflows', { current: true }),
        paraDocumentCount: await safeCount('latticeParaDocuments', {}),
        serviceTicketCount: await safeCount('latticeServiceTickets', {}),
        aiProfileCount: await safeCount('latticeAiProfiles', { enabled: true }),
        aiAuditCount: await safeCount('latticeAiAuditLogs', {}),
        clause52Attribution: `Powered by NocoBase (v${hostVersion} preserved)`,
        plugins: buildPluginStatusList(pluginRows),
      };
      return next();
    },

    outboxDlqList: async (ctx, next) => {
      if ((ctx.method || 'GET') !== 'GET') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const params = readParams(ctx);
      const rawState = params.state ? String(params.state).trim().toLowerCase() : 'failed';
      const stateFilter = rawState === 'all' ? '' : rawState;
      const orgFilter = params.organizationId ? String(params.organizationId).trim() : '';
      const page = Math.max(1, Number(params.page) || 1);
      const pageSize = Math.max(1, Math.min(100, Number(params.pageSize) || 50));
      const repo = db.getRepository?.('latticeContextOutbox');
      if (!repo) {
        ctx.body = { items: [], total: 0, page, pageSize, summary: { pending: 0, retry: 0, processing: 0, failed: 0, delivered: 0 } };
        return next();
      }
      const filter = {
        ...(stateFilter ? { state: stateFilter } : {}),
        ...(orgFilter ? { organizationId: orgFilter } : {}),
      };
      let rows = [];
      let total = 0;
      if (typeof repo.findAndCount === 'function') {
        const res = await repo.findAndCount({ filter, sort: ['-id'], offset: (page - 1) * pageSize, limit: pageSize });
        rows = Array.isArray(res?.[0]) ? res[0] : [];
        total = Number(res?.[1] ?? rows.length);
      } else if (typeof repo.find === 'function') {
        rows = (await repo.find({ filter, sort: ['-id'], offset: (page - 1) * pageSize, limit: pageSize })) || [];
        total = typeof repo.count === 'function' ? await repo.count({ filter }) : rows.length;
      }
      const summary = { pending: 0, retry: 0, processing: 0, failed: 0, delivered: 0 };
      if (typeof repo.count === 'function') {
        for (const s of Object.keys(summary)) {
          summary[s] = await repo.count({ filter: { state: s, ...(orgFilter ? { organizationId: orgFilter } : {}) } });
        }
      } else if (typeof repo.find === 'function') {
        const all = (await repo.find({ filter: orgFilter ? { organizationId: orgFilter } : {}, limit: 1000 })) || [];
        for (const r of all) {
          const st = val(r, 'state');
          if (Object.prototype.hasOwnProperty.call(summary, st)) summary[st] += 1;
        }
      }
      ctx.body = {
        items: rows.map((r) => {
          const candidatePayload = val(r, 'payloadJson') ?? val(r, 'payload') ?? null;
          let rawPayload = candidatePayload;
          if (typeof candidatePayload === 'string') {
            try {
              rawPayload = JSON.parse(candidatePayload);
            } catch {
              rawPayload = candidatePayload;
            }
          }
          return {
            id: val(r, 'id'),
            eventId: val(r, 'eventId'),
            entityId: val(r, 'entityId'),
            organizationId: val(r, 'organizationId'),
            collectionName: val(r, 'collectionName'),
            recordId: val(r, 'recordId'),
            state: val(r, 'state'),
            attempts: val(r, 'attempts'),
            errorCode: val(r, 'errorCode'),
            lastError: val(r, 'lastError') ?? val(r, 'errorMessage') ?? null,
            payloadJson: rawPayload,
            payload: rawPayload,
            nextAttemptAt: val(r, 'nextAttemptAt'),
            lockedAt: val(r, 'lockedAt'),
            updatedAt: val(r, 'updatedAt'),
          };
        }),
        total,
        page,
        pageSize,
        summary,
      };
      return next();
    },

    outboxDlqPurge: async (ctx, next) => {
      if ((ctx.method || 'POST') !== 'POST') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const params = readParams(ctx);
      const orgFilter = params.organizationId ? String(params.organizationId).trim() : '';
      const rawState = params.state ? String(params.state).trim().toLowerCase() : 'failed';
      const allowedPurgeStates = new Set(['failed', 'delivered', 'retry', 'all']);
      if (!allowedPurgeStates.has(rawState)) {
        throw fail('OUTBOX_PURGE_STATE_INVALID', 400, 'Chỉ được dọn dẹp trạng thái failed, delivered, retry hoặc all.');
      }
      const rawIds = Array.isArray(params.eventIds) ? params.eventIds : params.eventId ? [params.eventId] : [];
      const eventIds = rawIds.map((x) => String(x || '').trim()).filter(Boolean);
      const limit = Math.max(1, Math.min(500, Number(params.limit) || 500));
      const repo = db.getRepository?.('latticeContextOutbox');
      if (!repo) {
        ctx.body = { purgedCount: 0, state: rawState };
        return next();
      }
      const filter = {
        ...(rawState !== 'all' ? { state: rawState } : {}),
        ...(orgFilter ? { organizationId: orgFilter } : {}),
        ...(eventIds.length ? { eventId: { $in: eventIds } } : {}),
      };
      let purgedCount = 0;
      if (typeof repo.find === 'function') {
        const matched = (await repo.find({ filter, limit })) || [];
        const matchedIds = matched.map((r) => val(r, 'id')).filter((id) => id != null);
        if (matched.length > 0) {
          if (typeof repo.destroy === 'function' && matchedIds.length > 0) {
            await repo.destroy({ filter: { id: { $in: matchedIds } } });
            purgedCount = matched.length;
          } else {
            for (const row of matched) {
              if (typeof row.destroy === 'function') {
                await row.destroy();
                purgedCount += 1;
              }
            }
          }
        }
      }
      ctx.body = { purgedCount, state: rawState };
      return next();
    },

    outboxDlqReplay: async (ctx, next) => {
      if ((ctx.method || 'POST') !== 'POST') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const params = readParams(ctx);
      const orgFilter = params.organizationId ? String(params.organizationId).trim() : '';
      const rawIds = Array.isArray(params.eventIds) ? params.eventIds : params.eventId ? [params.eventId] : [];
      const eventIds = rawIds.map((x) => String(x || '').trim()).filter(Boolean);
      const limit = Math.max(1, Math.min(500, Number(params.limit) || 100));
      const model = db.getModel?.('latticeContextOutbox');
      const repo = db.getRepository?.('latticeContextOutbox');
      const where = { state: 'failed' };
      if (orgFilter) where.organizationId = orgFilter;
      if (eventIds.length) where.eventId = eventIds;
      let rows = [];
      if (model && typeof model.findAll === 'function') {
        rows = (await model.findAll({ where, limit })) || [];
      } else if (repo && typeof repo.find === 'function') {
        const filter = { state: 'failed', ...(orgFilter ? { organizationId: orgFilter } : {}), ...(eventIds.length ? { eventId: { $in: eventIds } } : {}) };
        rows = (await repo.find({ filter, limit })) || [];
      }
      const replayedIds = [];
      for (const row of rows) {
        const eid = val(row, 'eventId');
        if (typeof row.update === 'function') {
          await row.update({ state: 'pending', attempts: 0, errorCode: null, nextAttemptAt: null, lockedAt: null });
        } else if (repo && typeof repo.update === 'function' && eid) {
          await repo.update({ filter: { eventId: eid }, values: { state: 'pending', attempts: 0, errorCode: null, nextAttemptAt: null, lockedAt: null } });
        }
        if (eid) replayedIds.push(eid);
      }
      ctx.body = { replayedCount: replayedIds.length, eventIds: replayedIds };
      return next();
    },

    solutionBundleExport: async (ctx, next) => {
      if (!['GET', 'POST'].includes(ctx.method || 'GET')) throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const params = readParams(ctx);
      const { organizationId } = await resolveSolutionBundleScope(ctx, params, null, { allowAllString: true });
      ctx.body = await exportSolutionBundle(db, { organizationId, platformVersion: '0.4.3' });
      return next();
    },

    solutionBundleDiff: async (ctx, next) => {
      if ((ctx.method || 'POST') !== 'POST') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const params = readParams(ctx);
      await resolveSolutionBundleScope(ctx, params, null);
      const incoming = parseIncomingBundle(params.bundle);
      const { organizationId } = await resolveSolutionBundleScope(ctx, params, incoming);
      const validation = validateSolutionBundle(incoming);
      if (!validation.valid) throw fail('INVALID_SOLUTION_BUNDLE', 400, validation.errors.join('; '));
      const current = await exportSolutionBundle(db, { organizationId });
      ctx.body = diffSolutionBundle(current, incoming);
      return next();
    },

    solutionBundleImport: async (ctx, next) => {
      if ((ctx.method || 'POST') !== 'POST') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const params = readParams(ctx);
      await resolveSolutionBundleScope(ctx, params, null);
      const incoming = parseIncomingBundle(params.bundle);
      const { organizationId } = await resolveSolutionBundleScope(ctx, params, incoming);
      const dryRun = params.dryRun === false ? false : true;
      const enableWorkflows = typeof params.enableWorkflows === 'string'
        ? params.enableWorkflows === 'true'
        : Boolean(params.enableWorkflows);
      ctx.body = await importSolutionBundle(db, incoming, { dryRun, organizationId, enableWorkflows });
      return next();
    },

    solutionBundleRollback: async (ctx, next) => {
      if ((ctx.method || 'POST') !== 'POST') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const params = readParams(ctx);
      const { organizationId } = await resolveSolutionBundleScope(ctx, params, null, { allowAllString: true });
      const snapshotUid = params.snapshotUid ? String(params.snapshotUid).trim() : '';
      const enableWorkflows = params.enableWorkflows === undefined
        ? true
        : (typeof params.enableWorkflows === 'string' ? params.enableWorkflows === 'true' : Boolean(params.enableWorkflows));
      ctx.body = await rollbackLastSolutionBundle(db, { organizationId, snapshotUid, enableWorkflows });
      return next();
    },

    listAutomationRules: async (ctx, next) => createDxosAutomationsActions(db).listRules(ctx, next),

    seedShowcaseData: async (ctx, next) => {
      if ((ctx.method || 'POST') !== 'POST') throw fail('METHOD_NOT_ALLOWED', 405);
      await requireAdmin(ctx);
      const params = readParams(ctx);
      const rawOrg = params.organizationId != null ? String(params.organizationId).trim() : '';
      const isValidOrg = (org) => Boolean(org && ORG_ID_RE.test(org) && !['all', '__proto__', 'constructor', 'prototype'].includes(org.toLowerCase()));
      if (rawOrg && !isValidOrg(rawOrg)) {
        throw fail('DXOS_ORG_INVALID', 400, 'organizationId không hợp lệ.');
      }
      const scope = await resolveSolutionBundleScope(ctx, params, null);
      const organizationId = scope.organizationId || (scope.isRoot ? 'org-a' : '');
      if (!isValidOrg(organizationId)) {
        throw fail('DXOS_ORG_INVALID', 400, 'organizationId không hợp lệ.');
      }
      let paraDocsSeeded = 0;
      const packSeeds = await runWithOptionalRls(db, organizationId, async (transaction) => {
        const txOpt = transaction ? { transaction } : {};
        const paraRepo = db.getRepository?.('latticeParaDocuments');
        if (paraRepo && typeof paraRepo.findOne === 'function' && typeof paraRepo.create === 'function') {
          const paraSamples = [
            {
              organizationId,
              code: `PARA-${organizationId}-PROJ-01`,
              title: 'Dự án Chuẩn hóa Kho lạnh GSP 2026',
              paraSpace: 'projects',
              tags: 'gsp,cold-chain,2026',
              status: 'active',
              summary: 'Kế hoạch nâng cấp cảm biến IoT và quy trình cảnh báo tự động toàn hệ thống.',
              contentMarkdown: '# Dự án Kho lạnh GSP 2026\n- Tích hợp Orion-LD & LatticeFlow v2\n- Đáp ứng SLA phản hồi < 15 phút.',
            },
            {
              organizationId,
              code: `PARA-${organizationId}-AREA-01`,
              title: 'Quy chuẩn Vận hành & Bảo trì Thiết bị (Areas)',
              paraSpace: 'areas',
              tags: 'cmms,sop,maintenance',
              status: 'active',
              summary: 'Trách nhiệm kiểm tra định kỳ máy nén, đầu dò nhiệt độ và nguồn dự phòng.',
              contentMarkdown: '# Vùng Trách nhiệm CMMS\n- Kiểm tra hằng ngày lúc 08:00 (+07:00)\n- Phê duyệt HITL khi vượt ngưỡng chi phí.',
            },
            {
              organizationId,
              code: `PARA-${organizationId}-RES-01`,
              title: 'Tài nguyên Hướng dẫn Đối soát Bồi thường & PKI (Resources)',
              paraSpace: 'resources',
              tags: 'settlement,pki,webhook',
              status: 'active',
              summary: 'Bảng tra cứu chính sách bồi thường đối tác và mẫu chữ ký số Ed25519.',
              contentMarkdown: '# Tài nguyên Đối soát\n- Mức 85% áp dụng khi rủi ro >= 75 hoặc quá nhiệt nghiêm trọng.',
            },
            {
              organizationId,
              code: `PARA-${organizationId}-ARCH-01`,
              title: 'Hồ sơ Lưu trữ Kiểm toán Chuỗi lạnh Q1-2026 (Archives)',
              paraSpace: 'archives',
              tags: 'audit,archive,q1',
              status: 'archived',
              summary: 'Biên bản kiểm toán định kỳ và nhật ký bằng chứng đã niêm phong Merkle.',
              contentMarkdown: '# Lưu trữ Q1-2026\n- Đã đối chiếu sổ cái mật mã toàn vẹn 100%.',
            },
          ];
          for (const doc of paraSamples) {
            const exists = await paraRepo.findOne({ filter: { organizationId, code: doc.code }, ...txOpt });
            if (!exists) {
              await paraRepo.create({ values: doc, ...txOpt });
              paraDocsSeeded += 1;
            }
          }
        }
        return seedBusinessPackSamples(db, { organizationId, packKey: 'all', transaction, foundation: defaultFoundation });
      }, defaultFoundation);
      ctx.body = { ok: true, organizationId, paraDocsSeeded, ...packSeeds };
      return next();
    },
  };
}

module.exports = {
  DXOS_PLUGINS_CATALOG,
  isStudioAdmin,
  isRootCaller,
  resolveStudioCallerRoles,
  createDefaultApplyBlueprint,
  createDxosStudioActions,
};
