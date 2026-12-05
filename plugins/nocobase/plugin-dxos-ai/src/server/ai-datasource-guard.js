/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');
const {
  val,
  resolveCallerRoleNames,
  resolveActorScope,
  resolveReadablePolicies,
  isProtectedCollection,
} = require('./ai-tools-core');
const { runWithTenantRls, runWithSystemRlsBypass } = require('./ai-rls');

const aiConversationContextAls = new AsyncLocalStorage();
const DXOS_DATASOURCE_PATCHED = Symbol.for('latticedx.aiContextDatasourceManager.innerQuery.patched');

const ESS_OWN_COLLECTIONS = new Set([
  'latticeCustomExpenseClaims',
  'latticeCustomPayslips',
  'latticeCustomInsuranceBenefits',
  'latticeCustomAttendanceShifts',
  'latticeCustomLeaveRequests',
  'latticeCustomWorkerSupport',
  'latticeCustomTrainingHse',
  'latticeCustomPersonalTrackers',
  'latticeCustomItAssets',
]);

const ESS_ORG_WIDE_ROLES = new Set([
  'root',
  'admin',
  'ldx_admin',
  'ldx_hr',
  'ldx_director',
  'ldx_auditor',
]);

const IT_ASSETS_ORG_WIDE_ROLES = new Set([
  ...ESS_ORG_WIDE_ROLES,
  'ldx_it_admin',
  'ldx_finance',
]);

const IT_ADMIN_ORG_WIDE_COLLECTIONS = new Set([
  'latticeCustomItAssets',
  'latticeCustomResourceBookings',
  'latticeServiceTickets',
]);

const COST_MARGIN_AUTHORIZED_ROLES = new Set([
  'root',
  'admin',
  'ldx_admin',
  'ldx_director',
  'ldx_finance',
  'ldx_auditor',
  'ldx_qa_manager',
]);

const SALARY_BAND_AUTHORIZED_ROLES = new Set([
  'root',
  'admin',
  'ldx_admin',
  'ldx_hr',
  'ldx_finance',
  'ldx_director',
  'ldx_auditor',
]);

const EXTRA_BLOCKED_DATASOURCE_COLLECTIONS = new Set([
  'latticeconnectors',
  'latticeconnectorsecrets',
  'latticevaultsecrets',
  'latticeapikeys',
  'latticepkikeys',
  'latticeencryptionkeys',
]);

const SENSITIVE_DATA_QUERY_FIELD_RE = /(?:password|passwordHash|salt|secret|token|apikey|api_key|identitySubject|privateKey|botToken|accessToken|refreshToken|mqttPassword|clientSecret|webhookSecret|encryptionKey)/i;
const COST_MARGIN_FIELD_RE = /^(?:unitCost|grossMargin|costPrice|marginPercent|profitMargin)$/i;
const SALARY_BAND_FIELD_RE = /^salaryBandVnd$/i;
const FORBIDDEN_FILTER_KEYS = new Set(['__proto__', 'constructor', 'prototype', '$where', '$raw', '$sql']);

function isSensitiveDatasourceCollection(collectionName) {
  const clean = String(collectionName || '').trim();
  if (!clean) return true;
  if (isProtectedCollection(clean)) return true;
  return EXTRA_BLOCKED_DATASOURCE_COLLECTIONS.has(clean.toLowerCase());
}

function isFieldBlockedForRole(fieldName, { isRoot = false, allowCostMargin = false, allowSalaryBand = false } = {}) {
  if (isRoot) return false;
  const raw = String(fieldName || '').trim();
  if (!raw) return false;
  const segments = raw.split('.').map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    if (SENSITIVE_DATA_QUERY_FIELD_RE.test(seg)) return true;
    if (!allowCostMargin && COST_MARGIN_FIELD_RE.test(seg)) return true;
    if (!allowSalaryBand && SALARY_BAND_FIELD_RE.test(seg)) return true;
  }
  return false;
}

function filterReferencesBlockedField(node, { isRoot = false, allowCostMargin = false, allowSalaryBand = false } = {}, depth = 0) {
  if (depth > 20) return true;
  if (node == null) return false;
  if (Array.isArray(node)) {
    return node.some((item) => filterReferencesBlockedField(item, { isRoot, allowCostMargin, allowSalaryBand }, depth + 1));
  }
  if (typeof node !== 'object') return false;
  for (const key of Object.getOwnPropertyNames(node)) {
    if (FORBIDDEN_FILTER_KEYS.has(key)) return true;
    if (!key.startsWith('$') && isFieldBlockedForRole(key, { isRoot, allowCostMargin, allowSalaryBand })) return true;
    if (filterReferencesBlockedField(node[key], { isRoot, allowCostMargin, allowSalaryBand }, depth + 1)) return true;
  }
  return false;
}

function sanitizeDatasourceFilterInput(node, depth = 0) {
  if (depth > 20) {
    const err = new Error('Datasource filter nesting depth exceeded.');
    err.code = 'DATASOURCE_FILTER_TOO_DEEP';
    err.status = 400;
    throw err;
  }
  if (node == null) return node;
  if (Array.isArray(node)) {
    return node.map((item) => sanitizeDatasourceFilterInput(item, depth + 1));
  }
  if (typeof node !== 'object') return node;
  const out = {};
  for (const key of Object.getOwnPropertyNames(node)) {
    if (FORBIDDEN_FILTER_KEYS.has(key)) continue;
    if (!key.startsWith('$') && SENSITIVE_DATA_QUERY_FIELD_RE.test(key)) continue;
    out[key] = sanitizeDatasourceFilterInput(node[key], depth + 1);
  }
  return out;
}

function ensureDefaultTimezoneHeader(ctx, defaultTz = '+07:00') {
  if (!ctx || typeof ctx !== 'object') return;
  const raw = (typeof ctx.get === 'function' ? ctx.get('x-timezone') : '')
    || ctx.request?.headers?.['x-timezone']
    || ctx.request?.header?.['x-timezone']
    || ctx.headers?.['x-timezone']
    || ctx.req?.headers?.['x-timezone'];
  const clean = Array.isArray(raw) ? String(raw[0] || '').trim() : String(raw || '').trim();
  if (clean) return;
  if (ctx.request && typeof ctx.request === 'object') {
    if (!ctx.request.headers || typeof ctx.request.headers !== 'object') ctx.request.headers = {};
    ctx.request.headers['x-timezone'] = defaultTz;
    if (ctx.request.header && typeof ctx.request.header === 'object') {
      ctx.request.header['x-timezone'] = defaultTz;
    }
  }
  if (ctx.headers && typeof ctx.headers === 'object') {
    ctx.headers['x-timezone'] = defaultTz;
  }
  if (ctx.req?.headers && typeof ctx.req.headers === 'object') {
    ctx.req.headers['x-timezone'] = defaultTz;
  }
}

function isAiConversationPath(rawPath) {
  const clean = String(rawPath || '').trim().toLowerCase();
  return clean.startsWith('/api/aiconversations') || clean.startsWith('/api/aicontextdatasources');
}

function isAiConversationResource(resourceName) {
  const clean = String(resourceName || '').trim().toLowerCase();
  return clean === 'aiconversations'
    || clean === 'aiconversations.messages'
    || clean === 'aicontextdatasources';
}

function createAiConversationTimezoneMiddleware() {
  return async function dxosAiConversationTimezone(ctx, next) {
    if (isAiConversationPath(ctx?.path || ctx?.request?.path)) {
      ensureDefaultTimezoneHeader(ctx);
    }
    return next();
  };
}

function createAiConversationScopeMiddleware(db) {
  return async function dxosAiConversationScope(ctx, next) {
    const resourceName = String(ctx?.action?.resourceName || '').trim();
    const matchesResource = isAiConversationResource(resourceName);
    const matchesPath = isAiConversationPath(ctx?.path || ctx?.request?.path);
    if (!matchesResource && !matchesPath) {
      return next();
    }

    ensureDefaultTimezoneHeader(ctx);
    const activeDb = db || ctx?.db || ctx?.app?.db;
    const user = ctx?.state?.currentUser || ctx?.auth?.user;
    const userId = val(user, 'id');

    let roleNames = [];
    if (userId != null) {
      roleNames = await resolveCallerRoleNames(ctx, activeDb, userId).catch(() => []);
    }
    const isRoot = roleNames.includes('root') || ctx?.state?.currentRole === 'root';

    if (resourceName.toLowerCase() === 'aiconversations.messages' && !isRoot) {
      if (!userId) {
        const err = new Error('Authentication required.');
        err.status = 401;
        err.code = 'NATIVE_LOGIN_REQUIRED';
        throw err;
      }
      const sessionId = String(
        ctx?.action?.params?.associatedIndex
        || ctx?.action?.params?.sessionId
        || '',
      ).trim();
      const convRepo = activeDb?.getRepository?.('aiConversations');
      if (!sessionId || !convRepo || typeof convRepo.findOne !== 'function') {
        const err = new Error('Không tìm thấy hội thoại AI hợp lệ.');
        err.status = 403;
        err.code = 'DXOS_CONVERSATION_FORBIDDEN';
        throw err;
      }
      const conv = await runWithSystemRlsBypass(activeDb, () => convRepo.findOne({
        filter: { sessionId },
      })).catch(() => null);
      if (!conv || Number(val(conv, 'userId')) !== Number(userId)) {
        const err = new Error('Không được phép truy cập tin nhắn hội thoại của người dùng khác.');
        err.status = 403;
        err.code = 'DXOS_CONVERSATION_FORBIDDEN';
        throw err;
      }
    }

    let actorStore = {
      userId: userId ?? null,
      username: val(user, 'username') || null,
      roleName: String(ctx?.state?.currentRole || roleNames[0] || '').trim(),
      roleNames,
      employeeId: null,
      organizationId: null,
      isRoot,
      isAdmin: isRoot || roleNames.includes('admin') || roleNames.includes('ldx_admin'),
    };

    if (userId != null && activeDb) {
      const resolved = await resolveActorScope(ctx, activeDb, { defaultFallback: '' }).catch(() => null);
      if (resolved) {
        actorStore = {
          userId: resolved.userId,
          username: resolved.username,
          roleName: String(ctx?.state?.currentRole || resolved.roleNames?.[0] || '').trim(),
          roleNames: resolved.roleNames || roleNames,
          employeeId: resolved.employeeId ?? null,
          organizationId: resolved.organizationId || null,
          isRoot: Boolean(resolved.isRoot),
          isAdmin: Boolean(resolved.isAdmin),
        };
      }
    }

    return aiConversationContextAls.run(actorStore, next);
  };
}

async function resolveDatasourceQueryActor(ctx, db) {
  const alsActor = aiConversationContextAls.getStore();
  if (alsActor && (alsActor.isRoot || alsActor.organizationId || alsActor.userId != null)) {
    return alsActor;
  }
  const user = ctx?.state?.currentUser || ctx?.auth?.user;
  const userId = val(user, 'id');
  if (!userId && ctx?.state?.currentRole !== 'root') {
    return null;
  }
  const activeDb = db || ctx?.db || ctx?.app?.db;
  const roleNames = await resolveCallerRoleNames(ctx, activeDb, userId).catch(() => []);
  const isRoot = roleNames.includes('root') || ctx?.state?.currentRole === 'root';
  if (!activeDb) {
    return {
      userId: userId ?? null,
      roleName: String(ctx?.state?.currentRole || roleNames[0] || '').trim(),
      roleNames,
      employeeId: null,
      organizationId: null,
      isRoot,
      isAdmin: isRoot || roleNames.includes('admin') || roleNames.includes('ldx_admin'),
    };
  }
  const resolved = await resolveActorScope(ctx, activeDb, { defaultFallback: '' }).catch(() => null);
  if (resolved) {
    return {
      userId: resolved.userId,
      username: resolved.username,
      roleName: String(ctx?.state?.currentRole || resolved.roleNames?.[0] || '').trim(),
      roleNames: resolved.roleNames || roleNames,
      employeeId: resolved.employeeId ?? null,
      organizationId: resolved.organizationId || null,
      isRoot: Boolean(resolved.isRoot),
      isAdmin: Boolean(resolved.isAdmin),
    };
  }
  return {
    userId: userId ?? null,
    roleName: String(ctx?.state?.currentRole || roleNames[0] || '').trim(),
    roleNames,
    employeeId: null,
    organizationId: null,
    isRoot,
    isAdmin: isRoot || roleNames.includes('admin') || roleNames.includes('ldx_admin'),
  };
}

function mergeAndFilter(existingFilter, clause) {
  if (!clause) return existingFilter ?? null;
  if (!existingFilter || (typeof existingFilter === 'object' && Object.keys(existingFilter).length === 0)) {
    return clause;
  }
  return { $and: [clause, existingFilter] };
}

function resolveCollectionMeta(plugin, ctx, options = {}) {
  const dsName = options.datasource || 'main';
  const colName = String(options.collectionName || '').trim();
  const ds = plugin?.app?.dataSourceManager?.get?.(dsName);
  const collection = ds?.collectionManager?.getCollection?.(colName)
    || ctx?.db?.getCollection?.(colName)
    || plugin?.app?.db?.getCollection?.(colName)
    || null;
  return { ds, collection, colName };
}

function hasCollectionField(collection, fieldName) {
  if (!collection) return false;
  if (typeof collection.getField === 'function') {
    return Boolean(collection.getField(fieldName));
  }
  if (typeof collection.hasField === 'function') {
    return Boolean(collection.hasField(fieldName));
  }
  return false;
}

function wrapInnerQuery(ManagerClass, fallbackDb = null) {
  if (!ManagerClass || !ManagerClass.prototype || typeof ManagerClass.prototype.innerQuery !== 'function') {
    return false;
  }
  if (ManagerClass.prototype.innerQuery[DXOS_DATASOURCE_PATCHED]) {
    return true;
  }
  const origInnerQuery = ManagerClass.prototype.innerQuery;

  const guardedInnerQuery = async function dxosGuardedInnerQuery(ctx, options = {}) {
    ensureDefaultTimezoneHeader(ctx);
    const activeDb = ctx?.db || this?.plugin?.app?.db || fallbackDb;
    const actor = await resolveDatasourceQueryActor(ctx, activeDb);
    const safeOptions = options && typeof options === 'object' ? { ...options } : {};
    const { collection, colName } = resolveCollectionMeta(this?.plugin, ctx, safeOptions);

    const isRoot = Boolean(actor?.isRoot);
    if (!actor || (!isRoot && !actor.organizationId)) {
      return { options: safeOptions, total: 0, records: [] };
    }

    if (!isRoot) {
      if (isSensitiveDatasourceCollection(colName)) {
        return { options: safeOptions, total: 0, records: [] };
      }

      const roleList = Array.isArray(actor.roleNames) ? actor.roleNames : (actor.roleName ? [actor.roleName] : []);
      const allowCostMargin = roleList.some((r) => COST_MARGIN_AUTHORIZED_ROLES.has(r));
      const allowSalaryBand = roleList.some((r) => SALARY_BAND_AUTHORIZED_ROLES.has(r));
      const fieldGuardOpts = { isRoot: false, allowCostMargin, allowSalaryBand };

      if (safeOptions.filter !== undefined && safeOptions.filter !== null) {
        if (filterReferencesBlockedField(safeOptions.filter, fieldGuardOpts)) {
          return { options: safeOptions, total: 0, records: [] };
        }
        safeOptions.filter = sanitizeDatasourceFilterInput(safeOptions.filter);
      }

      const hasOrgField = collection
        ? hasCollectionField(collection, 'organizationId')
        : colName.startsWith('lattice');
      if (hasOrgField) {
        safeOptions.filter = mergeAndFilter(safeOptions.filter, {
          organizationId: { $eq: actor.organizationId },
        });
      }

      const hasOrgWideItAdminOverride = roleList.includes('ldx_it_admin')
        && IT_ADMIN_ORG_WIDE_COLLECTIONS.has(colName);
      const hasOrgWideEssRole = colName === 'latticeCustomItAssets'
        ? roleList.some((r) => IT_ASSETS_ORG_WIDE_ROLES.has(r))
        : roleList.some((r) => ESS_ORG_WIDE_ROLES.has(r));
      let mustScopeOwn = ESS_OWN_COLLECTIONS.has(colName) && !hasOrgWideEssRole;

      if (!mustScopeOwn && !hasOrgWideItAdminOverride && activeDb?.getRepository && colName) {
        const policyRes = await resolveReadablePolicies(activeDb, actor, [colName]).catch(() => ({
          allowedCollections: [],
          ownOnlySet: new Set(),
        }));
        if (policyRes?.ownOnlySet?.has(colName)) {
          mustScopeOwn = true;
        }
      }

      if (mustScopeOwn) {
        if (actor.employeeId == null) {
          return { options: safeOptions, total: 0, records: [] };
        }
        const hasReq = collection ? hasCollectionField(collection, 'requesterId') : true;
        const hasAssignee = collection ? hasCollectionField(collection, 'assigneeId') : false;
        const ownClauses = [];
        if (hasReq) ownClauses.push({ requesterId: { $eq: actor.employeeId } });
        if (hasAssignee) ownClauses.push({ assigneeId: { $eq: actor.employeeId } });
        if (!ownClauses.length) {
          return { options: safeOptions, total: 0, records: [] };
        }
        const ownFilter = ownClauses.length === 1 ? ownClauses[0] : { $or: ownClauses };
        safeOptions.filter = mergeAndFilter(safeOptions.filter, ownFilter);
      }

      if (Array.isArray(safeOptions.fields) && safeOptions.fields.length > 0) {
        safeOptions.fields = safeOptions.fields.filter((f) => !isFieldBlockedForRole(f, fieldGuardOpts));
      } else if (collection && typeof collection.getFields === 'function') {
        const nonRelFields = collection
          .getFields()
          .filter((x) => typeof x?.isRelationField !== 'function' || !x.isRelationField())
          .map((x) => x?.options?.name || x?.name)
          .filter((name) => name && !isFieldBlockedForRole(name, fieldGuardOpts));
        if (nonRelFields.length > 0) {
          safeOptions.fields = nonRelFields;
        }
      }

      if (Array.isArray(safeOptions.sort)) {
        safeOptions.sort = safeOptions.sort.filter((s) => {
          const clean = String(s || '').trim().replace(/^-/, '');
          return clean && !isFieldBlockedForRole(clean, fieldGuardOpts);
        });
      }

      const execOriginal = () => origInnerQuery.call(this, ctx, safeOptions);
      const result = activeDb
        ? await runWithTenantRls(activeDb, actor.organizationId, execOriginal)
        : await execOriginal();

      if (result && Array.isArray(result.records)) {
        result.records = result.records.map((rec) => (
          Array.isArray(rec)
            ? rec.filter((cell) => !isFieldBlockedForRole(cell?.name, fieldGuardOpts))
            : rec
        ));
      }
      if (result?.options && Array.isArray(result.options.fields)) {
        result.options.fields = result.options.fields.filter((f) => !isFieldBlockedForRole(f, fieldGuardOpts));
      }
      return result;
    }

    return origInnerQuery.call(this, ctx, safeOptions);
  };

  guardedInnerQuery[DXOS_DATASOURCE_PATCHED] = true;
  ManagerClass.prototype.innerQuery = guardedInnerQuery;
  return true;
}

function patchAiContextDatasourceManager({ app = null, db = null, ManagerClass = null } = {}) {
  let patched = false;
  if (ManagerClass) {
    patched = wrapInnerQuery(ManagerClass, db) || patched;
  }
  const aiPlugin = app?.pm?.get?.('ai');
  const instance = aiPlugin?.aiContextDatasourceManager;
  if (instance && typeof instance.innerQuery === 'function') {
    const proto = Object.getPrototypeOf(instance);
    if (proto?.constructor) {
      patched = wrapInnerQuery(proto.constructor, db) || patched;
    }
  }
  try {
    const mod = require('@nocobase/plugin-ai/dist/server/manager/ai-context-datasource-manager');
    if (mod?.AIContextDatasourceManager) {
      patched = wrapInnerQuery(mod.AIContextDatasourceManager, db) || patched;
    }
  } catch {
    // @nocobase/plugin-ai is unavailable in isolated unit tests
  }
  return patched;
}

module.exports = {
  aiConversationContextAls,
  ESS_OWN_COLLECTIONS,
  ESS_ORG_WIDE_ROLES,
  IT_ASSETS_ORG_WIDE_ROLES,
  IT_ADMIN_ORG_WIDE_COLLECTIONS,
  COST_MARGIN_AUTHORIZED_ROLES,
  SALARY_BAND_AUTHORIZED_ROLES,
  SALARY_BAND_FIELD_RE,
  isSensitiveDatasourceCollection,
  isFieldBlockedForRole,
  filterReferencesBlockedField,
  sanitizeDatasourceFilterInput,
  ensureDefaultTimezoneHeader,
  createAiConversationTimezoneMiddleware,
  createAiConversationScopeMiddleware,
  resolveDatasourceQueryActor,
  patchAiContextDatasourceManager,
};
