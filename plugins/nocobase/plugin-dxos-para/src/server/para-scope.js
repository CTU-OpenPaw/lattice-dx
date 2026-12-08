/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const path = require('node:path');

function loadPgRls() {
  const inDist = __dirname.includes(`${path.sep}dist${path.sep}`);
  const candidates = inDist
    ? [
        '@latticedx/plugin-lattice-foundation/dist/server/pg-rls',
        '@latticedx/plugin-lattice-foundation/src/server/pg-rls',
        '../../../plugin-lattice-foundation/dist/server/pg-rls',
        '../../../plugin-lattice-foundation/src/server/pg-rls',
      ]
    : [
        '@latticedx/plugin-lattice-foundation/src/server/pg-rls',
        '../../../plugin-lattice-foundation/src/server/pg-rls',
        '@latticedx/plugin-lattice-foundation/dist/server/pg-rls',
        '../../../plugin-lattice-foundation/dist/server/pg-rls',
      ];
  for (const modPath of candidates) {
    try {
      const mod = require(modPath);
      if (mod && typeof mod.withTenantRlsContext === 'function') return mod;
    } catch (err) {
      const isDirectMissing = err?.code === 'MODULE_NOT_FOUND'
        && (!Array.isArray(err.requireStack) || err.requireStack.length === 0 || err.requireStack[0] === __filename);
      if (!isDirectMissing) throw err;
    }
  }
  return null;
}

const pgRls = loadPgRls();
const withTenantRlsContext = pgRls?.withTenantRlsContext || null;
const withSystemRlsBypass = pgRls?.withSystemRlsBypass || null;
const canUsePgRlsSession = pgRls?.canUsePgRlsSession || null;
const getActiveRlsContext = pgRls?.getActiveRlsContext || null;
const setTransactionRlsBypass = pgRls?.setTransactionRlsBypass || null;
const runInRlsSavepoint = pgRls?.runInRlsSavepoint || null;
const installRlsTransactionBridge = pgRls?.installRlsTransactionBridge || null;
const setContextRlsTransaction = pgRls?.setContextRlsTransaction || ((ctx, transaction) => {
  if (!ctx || !transaction) return;
  ctx.state = ctx.state || {};
  Object.defineProperty(ctx.state, 'latticeRlsTransaction', {
    value: transaction,
    writable: true,
    configurable: true,
    enumerable: false,
  });
});

function shouldUseParaPgRls(db) {
  if (typeof canUsePgRlsSession === 'function') {
    return canUsePgRlsSession(db);
  }
  return process.env.DX_PG_RLS_SESSION === 'true' && typeof db?.sequelize?.transaction === 'function';
}

async function runParaRlsOp(db, organizationId, fn) {
  if (typeof fn !== 'function') {
    throw new TypeError('runParaRlsOp requires a callback function.');
  }
  if (!shouldUseParaPgRls(db)) {
    return fn(undefined);
  }
  const active = typeof getActiveRlsContext === 'function' ? getActiveRlsContext() : null;
  if (active?.transaction && active.sequelize === db?.sequelize) {
    if (active.systemRlsBypass === true || (organizationId && active.organizationId === organizationId)) {
      return fn(active.transaction);
    }
  }
  if (organizationId && typeof withTenantRlsContext === 'function') {
    return withTenantRlsContext(db, String(organizationId), (transaction) => fn(transaction));
  }
  if (typeof withSystemRlsBypass === 'function') {
    return withSystemRlsBypass(db, (transaction) => fn(transaction));
  }
  return fn(undefined);
}

async function runParaSavepoint(db, fn) {
  if (typeof runInRlsSavepoint === 'function') {
    return runInRlsSavepoint(db, fn);
  }
  const active = typeof getActiveRlsContext === 'function' ? getActiveRlsContext() : null;
  return fn(active?.transaction || null);
}

function failure(code, status = 403, message = code) {
  return Object.assign(new Error(message), { code, status });
}

function extractExpectedVersion(ctx, params) {
  let raw;
  if (params?.values && typeof params.values === 'object' && !Array.isArray(params.values) && Object.hasOwn(params.values, 'expectedVersion')) {
    raw = params.values.expectedVersion;
    delete params.values.expectedVersion;
  } else {
    const ifMatch = typeof ctx?.get === 'function' ? (ctx.get('If-Match') || ctx.get('X-Expected-Version')) : '';
    if (ifMatch) raw = String(ifMatch).replace(/^W\//i, '').replace(/^"+|"+$/g, '').trim();
    else if (ctx?.query?.expectedVersion !== undefined) raw = ctx.query.expectedVersion;
  }
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const trimmed = String(raw).trim();
  if (!/^[1-9]\d{0,9}$/.test(trimmed)) {
    throw failure('INVALID_EXPECTED_VERSION', 400, 'Phiên bản expectedVersion không hợp lệ.');
  }
  return Number(trimmed);
}

const val = (row, key) => (typeof row?.get === 'function' ? row.get(key) : row?.[key]);

const PARA_RESPONSE_REDACT_ACTIONS = new Set(['get', 'list', 'create', 'update']);

function getRedactParaPiiFn() {
  // Lazy-require to avoid circular dependency with para-hybrid-search.js (which imports runParaRlsOp from para-scope.js)
  return require('./para-hybrid-search').redactParaPii;
}

function redactParaRecordSummary(record, redactFn) {
  if (!record || typeof record !== 'object') return record;
  const rawSummary = typeof record.get === 'function' ? record.get('summary') : record.summary;
  if (typeof rawSummary !== 'string') return record;
  const redacted = redactFn(rawSummary);
  if (redacted === rawSummary) return record;
  if (typeof record.setDataValue === 'function') {
    record.setDataValue('summary', redacted);
    if (typeof record.get !== 'function' || record.get('summary') === redacted) return record;
  }
  if (typeof record.set === 'function') {
    record.set('summary', redacted);
    if (typeof record.get !== 'function' || record.get('summary') === redacted) return record;
  }
  if (typeof record.toJSON === 'function') {
    const plain = record.toJSON();
    if (plain && typeof plain === 'object') {
      plain.summary = redacted;
      return plain;
    }
  }
  record.summary = redacted;
  return record;
}

function redactParaDocumentBody(ctx) {
  const body = ctx?.body;
  if (!body || typeof body !== 'object') return;
  const redactFn = getRedactParaPiiFn();
  if (typeof redactFn !== 'function') return;

  if (Array.isArray(body)) {
    for (let i = 0; i < body.length; i += 1) {
      body[i] = redactParaRecordSummary(body[i], redactFn);
    }
    return;
  }
  if (Array.isArray(body.rows)) {
    for (let i = 0; i < body.rows.length; i += 1) {
      body.rows[i] = redactParaRecordSummary(body.rows[i], redactFn);
    }
    return;
  }
  if (Array.isArray(body.items)) {
    for (let i = 0; i < body.items.length; i += 1) {
      body.items[i] = redactParaRecordSummary(body.items[i], redactFn);
    }
    return;
  }
  if (body.data !== undefined && body.data !== null && typeof body.data === 'object') {
    if (Array.isArray(body.data)) {
      for (let i = 0; i < body.data.length; i += 1) {
        body.data[i] = redactParaRecordSummary(body.data[i], redactFn);
      }
      return;
    }
    if (Array.isArray(body.data.rows)) {
      for (let i = 0; i < body.data.rows.length; i += 1) {
        body.data.rows[i] = redactParaRecordSummary(body.data.rows[i], redactFn);
      }
      return;
    }
    body.data = redactParaRecordSummary(body.data, redactFn);
    return;
  }
  ctx.body = redactParaRecordSummary(body, redactFn);
}

const SENSITIVE_FILTER_KEY_RE = /password|secret|token|apikey|api_key|identitySubject|privateKey|hash|salt/i;
const SENSITIVE_EXPANDED_KEY_RE = /password|secret|token|apikey|api_key|identitySubject|privateKey|salt|(?:password|secret|pin|auth|session|key|token)_?hash|^hash$|^salaryBandVnd$|^unitCost$|^grossMargin$/i;
const BANNED_APPEND_TARGETS = new Set([
  'users', 'roles', 'aiEmployees', 'dataSourcesRoles', 'dataSourcesRolesResources',
  'authenticators', 'applicationTokens', 'apiKeys', 'sessions',
  'latticeRecordChatter', 'latticeContextOutbox', 'latticeIntegrationInbox',
  'latticeAgentProposals', 'latticeAiAuditLogs', 'latticeAiQuotaUsage',
  'latticeUiSnapshots', 'latticeAiProfiles', 'latticeAiApprovalQueue',
  'latticeAiTraces', 'latticeAiMemory', 'latticeA2aTasks',
  'latticeNotificationDeliveries', 'latticeApprovalPolicies',
  'latticeApprovalRequests', 'latticePublicForms', 'latticePublicFormSubmissions',
]);
const TENANT_SCOPED_APPEND_TARGETS = new Set(['latticeEmployees', 'latticeDepartments']);
let cachedParaBelongsToMap = null;
function getParaBelongsToMap() {
  if (!cachedParaBelongsToMap) {
    // Lazy-require to avoid circular dependency with schema.js -> para-hybrid-search.js -> para-scope.js
    const { paraDocuments } = require('./schema');
    cachedParaBelongsToMap = new Map(
      (paraDocuments?.fields || [])
        .filter((f) => f && f.type === 'belongsTo' && f.name && f.target)
        .map((f) => [f.name, { name: f.name, type: f.type, target: f.target, foreignKey: f.foreignKey || `${f.name}Id` }]),
    );
  }
  return cachedParaBelongsToMap;
}

function getParaRelationField(db, relName) {
  if (!relName || typeof relName !== 'string') return null;
  const map = getParaBelongsToMap();
  if (map.has(relName)) return map.get(relName);
  const colMeta = typeof db?.getCollection === 'function' ? db.getCollection('latticeParaDocuments') : null;
  const raw = typeof colMeta?.getField === 'function' ? colMeta.getField(relName) : null;
  if (!raw || typeof raw !== 'object') return null;
  const opts = raw.options && typeof raw.options === 'object' ? raw.options : {};
  const type = raw.type || opts.type || null;
  const target = raw.target || opts.target || null;
  if (!type || !target) return null;
  return { name: relName, type, target, foreignKey: raw.foreignKey || opts.foreignKey || `${relName}Id` };
}

async function hasTargetViewAcl(db, ctx, target) {
  const roles = [];
  const primary = String(ctx?.state?.currentRole || '').trim();
  if (primary) roles.push(primary);
  if (Array.isArray(ctx?.state?.currentRoles)) {
    for (const r of ctx.state.currentRoles) {
      const clean = String(r || '').trim();
      if (clean && !roles.includes(clean)) roles.push(clean);
    }
  }
  if (typeof ctx?.dataSource?.acl?.can === 'function') {
    return ['view', 'list'].some((act) => Boolean(ctx.dataSource.acl.can({ roles, role: primary || roles[0], resource: target, action: act })));
  }
  if (typeof ctx?.can === 'function') {
    return ['view', 'list'].some((act) => Boolean(ctx.can({ resource: target, action: act })));
  }
  if (typeof ctx?.app?.acl?.can === 'function') {
    return ['view', 'list'].some((act) => Boolean(ctx.app.acl.can({ roles, role: primary || roles[0], resource: target, action: act })));
  }
  const dsrRepo = db?.getRepository?.('dataSourcesRolesResources');
  if (!dsrRepo || typeof dsrRepo.findOne !== 'function') return true;
  if (!roles.length) return false;
  const rolesRepo = db?.getRepository?.('roles');
  for (const roleName of roles) {
    if (rolesRepo && typeof rolesRepo.findOne === 'function') {
      const role = await rolesRepo.findOne({ filter: { name: roleName } });
      if (val(role, 'allowAll') === true) return true;
    }
    const res = await dsrRepo.findOne({ filter: { roleName, name: target, dataSourceKey: 'main' } });
    if (res) {
      if (val(res, 'usingActionsConfig') === false) return true;
      const actions = val(res, 'actions') || [];
      if (actions.some((a) => ['view', 'list'].includes(a?.name || a))) return true;
    }
    if (rolesRepo && typeof rolesRepo.findOne === 'function') {
      const role = await rolesRepo.findOne({ filter: { name: roleName } });
      const strategyActions = val(role, 'strategy')?.actions || [];
      if (Array.isArray(strategyActions) && strategyActions.some((a) => ['view', 'list'].includes(a) || a === '*:*')) return true;
    }
  }
  return false;
}

function isSafeScalarFieldToken(raw) {
  if (typeof raw !== 'string') return false;
  const clean = raw.trim();
  if (!clean || clean.includes('.') || SENSITIVE_FILTER_KEY_RE.test(clean)) return false;
  if (clean === '__proto__' || clean === 'constructor' || clean === 'prototype') return false;
  return true;
}

function sanitizeExpandedObjectFields(obj, actor) {
  if (!obj || typeof obj !== 'object') return obj;
  const targetObj = obj.dataValues && typeof obj.dataValues === 'object' ? obj.dataValues : obj;
  const orgId = Object.hasOwn(targetObj, 'organizationId')
    ? targetObj.organizationId
    : (typeof obj.get === 'function' ? obj.get('organizationId') : undefined);
  if (orgId !== undefined && orgId !== actor.organizationId) {
    return null;
  }
  for (const key of Object.keys(targetObj)) {
    if (SENSITIVE_EXPANDED_KEY_RE.test(key)) {
      delete targetObj[key];
      if (obj !== targetObj && Object.hasOwn(obj, key)) delete obj[key];
    }
  }
  return obj;
}

function sanitizeBodyAppends(body, appendRels, actor) {
  if (!body || !appendRels.length) return;
  const rows = Array.isArray(body)
    ? body
    : (Array.isArray(body?.data)
      ? body.data
      : (Array.isArray(body?.rows)
        ? body.rows
        : (Array.isArray(body?.items)
          ? body.items
          : (Array.isArray(body?.data?.rows)
            ? body.data.rows
            : (body?.data && typeof body.data === 'object' ? [body.data] : [body])))));
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const holder = row.dataValues && typeof row.dataValues === 'object' ? row.dataValues : row;
    for (const rel of appendRels) {
      for (const container of (row !== holder ? [holder, row] : [holder])) {
        if (Object.hasOwn(container, rel) && container[rel] && typeof container[rel] === 'object') {
          const cleaned = Array.isArray(container[rel]) ? null : sanitizeExpandedObjectFields(container[rel], actor);
          if (cleaned === null) container[rel] = null;
        }
      }
    }
  }
}

const MANAGER_OR_ADMIN_ROLES = new Set(['root', 'ldx_admin', 'ldx_manager']);

function clampPageLimit(limit) {
  const n = Number(limit);
  if (!Number.isFinite(n) || n < 1) return 20;
  return Math.min(200, Math.floor(n));
}

function assertSafeSort(sort) {
  if (sort == null) return;
  const items = Array.isArray(sort) ? sort : String(sort).split(',');
  for (const item of items) {
    const clean = String(item || '').trim().replace(/^-/, '');
    if (!clean) continue;
    if (clean.includes('.') || SENSITIVE_FILTER_KEY_RE.test(clean)) {
      throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
    }
  }
}

const SELF_ACTOR_FILTER_FIELDS = Object.freeze({
  'owner.userId': 'ownerId',
});

function appendConflictSafeFilter(out, fieldName, filterValue) {
  if (!Object.hasOwn(out, fieldName)) {
    out[fieldName] = filterValue;
    return;
  }
  if (out.$and !== undefined && !Array.isArray(out.$and)) {
    throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
  }
  out.$and = Array.isArray(out.$and)
    ? [...out.$and, { [fieldName]: filterValue }]
    : [{ [fieldName]: filterValue }];
}

function isSelfUserIdEquality(entry, actorUserId) {
  if (actorUserId == null) return false;
  const expected = String(actorUserId);
  if (typeof entry === 'string' || typeof entry === 'number') {
    return String(entry) === expected;
  }
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  const keys = Object.keys(entry);
  if (keys.length !== 1 || !Object.hasOwn(entry, '$eq')) return false;
  const value = entry.$eq;
  return (typeof value === 'string' || typeof value === 'number') && String(value) === expected;
}

function sanitizeSafeFilter(node, options = {}, depth = 0) {
  if (node == null) return node;
  if (depth > 20) throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
  let target = node;
  if (typeof target === 'string') {
    const trimmed = target.trim();
    if (!trimmed) return node;
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try { target = JSON.parse(trimmed); } catch { throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED'); }
    } else {
      return node;
    }
  }
  if (Array.isArray(target)) {
    return target.map((item) => sanitizeSafeFilter(item, options, depth + 1));
  }
  if (typeof target !== 'object') return target;
  const out = {};
  const allowOwner = Boolean(options.allowSelfOwnerUserId || options.allowSelfActorFilters);
  const rewrittenFields = [];
  for (const [key, entry] of Object.entries(target)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
    }
    if (key === '$where' || key === '$raw' || key === '$sql') {
      throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
    }
    if (!key.startsWith('$')) {
      const mappedField = SELF_ACTOR_FILTER_FIELDS[key];
      if (
        mappedField
        && allowOwner
        && options.actor?.userId != null
        && options.actor?.employeeId != null
        && isSelfUserIdEquality(entry, options.actor.userId)
      ) {
        rewrittenFields.push(mappedField);
        continue;
      }
      if (key.includes('.') || SENSITIVE_FILTER_KEY_RE.test(key)) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
    }
    out[key] = sanitizeSafeFilter(entry, options, depth + 1);
  }
  for (const fieldName of rewrittenFields) {
    appendConflictSafeFilter(out, fieldName, { $eq: options.actor.employeeId });
  }
  return out;
}

async function resolveParaActor(db, user, options = {}) {
  const id = val(user, 'id');
  if (id == null || !/^[1-9]\d*$/.test(String(id))) throw failure('NATIVE_LOGIN_REQUIRED', 401);
  const empRepo = db?.getRepository?.('latticeEmployees');
  if (!empRepo || typeof empRepo.find !== 'function') throw failure('NATIVE_MEMBERSHIP_REQUIRED');
  const findEmployee = (findOptions) => empRepo.find({ ...findOptions, filter: { userId: id }, limit: 2 });
  const useRls = shouldUseParaPgRls(db);
  const activeCtx = typeof getActiveRlsContext === 'function' ? getActiveRlsContext() : null;
  let rows;
  if (!options.transaction && (!activeCtx?.transaction || activeCtx.systemRlsBypass !== true) && useRls && typeof withSystemRlsBypass === 'function') {
    rows = (await withSystemRlsBypass(db, (transaction) => findEmployee({ ...options, transaction }))) || [];
  } else if (options.transaction && !activeCtx?.transaction && useRls && typeof setTransactionRlsBypass === 'function') {
    const prevRaw = await db.sequelize.query("SELECT current_setting('app.rls_bypass', true) AS prev", {
      transaction: options.transaction,
    });
    const prevBypass = prevRaw?.[0]?.[0]?.prev ?? '';
    if (prevBypass !== 'on') {
      await setTransactionRlsBypass(db, options.transaction);
    }
    try {
      rows = (await findEmployee(options)) || [];
    } finally {
      if (prevBypass !== 'on') {
        await db.sequelize.query("SELECT set_config('app.rls_bypass', :prev, true)", {
          replacements: { prev: prevBypass },
          transaction: options.transaction,
        }).catch(() => {});
      }
    }
  } else if (!options.transaction && activeCtx?.transaction && activeCtx.systemRlsBypass === true) {
    rows = (await findEmployee({ ...options, transaction: activeCtx.transaction })) || [];
  } else {
    rows = (await findEmployee(options)) || [];
  }
  if (rows.length > 1) throw failure('NATIVE_MEMBERSHIP_AMBIGUOUS');
  const employee = rows[0];
  if (!employee || val(employee, 'active') !== true) throw failure('NATIVE_MEMBERSHIP_REQUIRED');
  const organizationId = val(employee, 'organizationId');
  if (typeof organizationId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(organizationId)) {
    throw failure('NATIVE_MEMBERSHIP_INVALID');
  }
  return {
    userId: String(id),
    employeeId: val(employee, 'id'),
    organizationId,
    departmentId: val(employee, 'departmentId'),
  };
}

function createParaScopeMiddleware(db) {
  if (typeof installRlsTransactionBridge === 'function') {
    installRlsTransactionBridge(db);
  }
  const readActions = new Set(['list', 'get', 'count']);
  const writeActions = new Set(['create', 'update', 'destroy']);

  return async function paraScopeMiddleware(ctx, next) {
    const { resourceName, actionName } = ctx.action || {};
    const params = ctx.action?.params || (ctx.action ? (ctx.action.params = {}) : {});
    if (resourceName === 'charts' && actionName === 'queryData' && ctx.state?.currentRole !== 'root') {
      if (params?.values?.collection === 'latticeParaChunks') {
        throw failure('PARA_CHUNKS_READ_ONLY', 403);
      }
      if (params?.values?.collection === 'latticeParaDocuments') {
        if (params.values.mode !== 'builder') throw failure('NATIVE_CHART_MODE_UNSUPPORTED');
        const actor = await resolveParaActor(db, ctx.state?.currentUser);
        const sanitizedFilter = params.values.filter !== undefined
          ? sanitizeSafeFilter(params.values.filter, { allowSelfOwnerUserId: true, actor })
          : params.values.filter;
        assertSafeSort(params.values.sort);
        params.values = { ...params.values, filter: { $and: [{ organizationId: actor.organizationId }, sanitizedFilter ?? {}] } };
        if (params.values.pageSize != null) params.values.pageSize = clampPageLimit(params.values.pageSize);
        if (params.values.limit != null) params.values.limit = clampPageLimit(params.values.limit);
        ctx.state = ctx.state || {};
        ctx.state.latticeNativeActor = actor;
        ctx.state.latticeRlsOrg = actor.organizationId;
        if (process.env.DX_PG_RLS_SESSION === 'true' && typeof db?.sequelize?.transaction === 'function' && typeof withTenantRlsContext === 'function') {
          return withTenantRlsContext(db, actor.organizationId, (transaction) => {
            setContextRlsTransaction(ctx, transaction);
            return next();
          });
        }
        return next();
      }
    }
    const collectionName = resourceName?.split('.')[0];
    if (collectionName === 'latticeParaChunks') {
      if (ctx.state?.currentRole === 'root') {
        if (shouldUseParaPgRls(db) && typeof withSystemRlsBypass === 'function') {
          return withSystemRlsBypass(db, (transaction) => {
            setContextRlsTransaction(ctx, transaction);
            return next();
          });
        }
        return next();
      }
      throw failure('PARA_CHUNKS_READ_ONLY', 403);
    }
    if (collectionName !== 'latticeParaDocuments') return next();
    if (ctx.state?.currentRole === 'root') {
      const execRoot = async () => {
        const res = await next();
        if (PARA_RESPONSE_REDACT_ACTIONS.has(actionName)) {
          redactParaDocumentBody(ctx);
        }
        return res;
      };
      if (shouldUseParaPgRls(db) && typeof withSystemRlsBypass === 'function') {
        return withSystemRlsBypass(db, (transaction) => {
          setContextRlsTransaction(ctx, transaction);
          return execRoot();
        });
      }
      return execRoot();
    }

    const actor = await resolveParaActor(db, ctx.state?.currentUser);
    if (resourceName !== 'latticeParaDocuments') throw failure('NATIVE_ASSOCIATION_ACTION_UNSUPPORTED');
    if (!readActions.has(actionName) && !writeActions.has(actionName)) throw failure('NATIVE_ACTION_UNSUPPORTED');

    const allowSingleHopRelations = readActions.has(actionName);
    const validateSingleHopBelongsToRelation = async (relName) => {
      if (typeof relName !== 'string') throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      const clean = relName.trim();
      if (!clean || clean.includes('.') || SENSITIVE_FILTER_KEY_RE.test(clean)) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      if (clean === '__proto__' || clean === 'constructor' || clean === 'prototype') {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      const field = getParaRelationField(db, clean);
      if (!field || field.type !== 'belongsTo' || !field.target) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      const target = field.target;
      if (BANNED_APPEND_TARGETS.has(target)) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      const targetColMeta = typeof db?.getCollection === 'function' ? db.getCollection(target) : null;
      const isTargetTenantScoped = TENANT_SCOPED_APPEND_TARGETS.has(target) || Boolean(targetColMeta?.getField?.('organizationId'));
      if (!isTargetTenantScoped) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      if (!(await hasTargetViewAcl(db, ctx, target))) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      return clean;
    };

    if (params?.targetCollection) {
      throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
    }
    const allowedAppends = [];
    if (params?.appends != null) {
      if (!Array.isArray(params.appends)) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      if (params.appends.length) {
        if (!allowSingleHopRelations) {
          throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
        }
        for (const relName of params.appends) {
          const validated = await validateSingleHopBelongsToRelation(relName);
          if (!allowedAppends.includes(validated)) allowedAppends.push(validated);
        }
      }
    }
    const rawQueryAppends = [];
    const seenQueryAppends = new Set();
    const pushQueryAppend = (rawVal) => {
      if (rawVal === undefined || rawVal === null) return;
      if (typeof rawVal === 'string') {
        for (const part of rawVal.split(',')) {
          const clean = part.trim();
          if (clean && !seenQueryAppends.has(clean)) {
            seenQueryAppends.add(clean);
            rawQueryAppends.push(clean);
          }
        }
        return;
      }
      if (Array.isArray(rawVal)) {
        for (const item of rawVal) {
          if (typeof item !== 'string') throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
          for (const part of item.split(',')) {
            const clean = part.trim();
            if (!clean) throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
            if (!seenQueryAppends.has(clean)) {
              seenQueryAppends.add(clean);
              rawQueryAppends.push(clean);
            }
          }
        }
        return;
      }
      throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
    };
    const APPENDS_QUERY_KEY_RE = /^appends(?:\[[^\]]*\])*$/;
    for (const queryBag of [ctx?.request?.query, ctx?.query]) {
      if (!queryBag || typeof queryBag !== 'object') continue;
      for (const [qKey, qVal] of Object.entries(queryBag)) {
        if (APPENDS_QUERY_KEY_RE.test(qKey)) pushQueryAppend(qVal);
      }
    }
    const rawUrl = ctx?.request?.url || ctx?.originalUrl || ctx?.url;
    if (typeof rawUrl === 'string' && rawUrl.includes('?')) {
      try {
        const sp = new URL(rawUrl, 'http://localhost').searchParams;
        for (const [qKey, qVal] of sp.entries()) {
          if (APPENDS_QUERY_KEY_RE.test(qKey)) pushQueryAppend(qVal);
        }
      } catch {
        if (/appends/i.test(rawUrl)) throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
    }
    if (rawQueryAppends.length) {
      if (!allowSingleHopRelations) throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      for (const relName of rawQueryAppends) {
        const validated = await validateSingleHopBelongsToRelation(relName);
        if (!allowedAppends.includes(validated)) allowedAppends.push(validated);
      }
    }

    const validateFieldsList = async (rawFields) => {
      if (rawFields == null) return;
      const list = Array.isArray(rawFields) ? rawFields : (typeof rawFields === 'string' ? rawFields.split(',') : null);
      if (!Array.isArray(list)) throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      for (const field of list) {
        if (typeof field !== 'string') throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
        const trimmed = field.trim();
        if (!trimmed) continue;
        if (trimmed.includes('.')) {
          if (!allowSingleHopRelations) throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
          const parts = trimmed.split('.');
          if (parts.length !== 2 || !isSafeScalarFieldToken(parts[1]) || SENSITIVE_EXPANDED_KEY_RE.test(parts[1])) {
            throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
          }
          await validateSingleHopBelongsToRelation(parts[0]);
          continue;
        }
        if (!isSafeScalarFieldToken(trimmed)) throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
    };
    await validateFieldsList(params?.fields);
    if (readActions.has(actionName)) {
      await validateFieldsList(params?.values?.fields);
    }
    const sanitizedFilter = params?.filter !== undefined
      ? sanitizeSafeFilter(params.filter, { allowSelfOwnerUserId: true, actor })
      : params?.filter;
    assertSafeSort(params?.sort);

    const activeRole = ctx.state?.currentRole || '';
    const isOwnerOnlyRole = !MANAGER_OR_ADMIN_ROLES.has(activeRole);
    const expectedVersion = actionName === 'update' ? extractExpectedVersion(ctx, params) : null;
    const scopeFilters = [{ organizationId: actor.organizationId }];
    if ((actionName === 'update' || actionName === 'destroy') && isOwnerOnlyRole) {
      scopeFilters.push({ ownerId: actor.employeeId });
    }
    params.filter = { $and: [...scopeFilters, sanitizedFilter ?? {}] };
    if (params?.pageSize != null) params.pageSize = clampPageLimit(params.pageSize);
    if (params?.limit != null) params.limit = clampPageLimit(params.limit);

    const executeScoped = async (transaction) => {
      const txOpt = transaction ? { transaction } : {};
      let bumpedVersion = null;
      if ((actionName === 'update' || actionName === 'destroy') && params?.filterByTk != null) {
        const docRepo = db.getRepository('latticeParaDocuments');
        if (docRepo?.findOne) {
          const existing = await docRepo.findOne({ filter: { id: params.filterByTk, organizationId: actor.organizationId }, ...txOpt });
          if (!existing) throw failure('PARA_DOCUMENT_NOT_FOUND', 404);
          if (isOwnerOnlyRole && Number(val(existing, 'ownerId')) !== Number(actor.employeeId)) {
            throw failure('PARA_OWNER_REQUIRED', 403);
          }
          if (actionName === 'update') {
            const currentVersion = Number(val(existing, 'version')) || 1;
            if (expectedVersion !== null && currentVersion !== expectedVersion) {
              throw failure('VERSION_CONFLICT', 409, 'Tài liệu P.A.R.A. đã được người khác cập nhật (xung đột phiên bản). Vui lòng tải lại.');
            }
            bumpedVersion = currentVersion + 1;
          }
        }
      }

      if (actionName === 'create' || actionName === 'update') {
        const values = params?.values;
        if (!values || typeof values !== 'object' || Array.isArray(values)) throw failure('NATIVE_VALUES_INVALID', 400);
        for (const [k, v] of Object.entries(values)) {
          if (['id', 'userId', 'ownerId', 'identitySubject'].includes(k) || (v !== null && typeof v === 'object')) {
            throw failure('NATIVE_PROTECTED_FIELD');
          }
        }
        if (values.organizationId !== undefined && values.organizationId !== actor.organizationId) {
          throw failure('NATIVE_ORGANIZATION_MISMATCH');
        }
        const nextValues = { ...values, organizationId: actor.organizationId };
        if (actionName === 'update' && bumpedVersion !== null) {
          nextValues.version = bumpedVersion;
          if (Array.isArray(params.whitelist) && !params.whitelist.includes('version')) {
            params.whitelist = [...params.whitelist, 'version'];
          }
        }
        if (actionName === 'create') {
          nextValues.ownerId = actor.employeeId;
          if (nextValues.departmentId == null && actor.departmentId != null) {
            nextValues.departmentId = actor.departmentId;
          }
        }
        if (nextValues.departmentId != null) {
          if (!/^[1-9]\d*$/.test(String(nextValues.departmentId))) throw failure('NATIVE_REFERENCE_INVALID', 400);
          const dept = await db.getRepository('latticeDepartments')?.findOne({
            filter: { id: nextValues.departmentId, organizationId: actor.organizationId, active: true },
            ...txOpt,
          });
          if (!dept) throw failure('NATIVE_REFERENCE_UNAVAILABLE');
        }
        params.values = nextValues;
      }

      ctx.state = ctx.state || {};
      ctx.state.latticeNativeActor = actor;
      ctx.state.latticeRlsOrg = actor.organizationId;
      if (transaction) setContextRlsTransaction(ctx, transaction);
      const res = await next();
      if (PARA_RESPONSE_REDACT_ACTIONS.has(actionName)) {
        redactParaDocumentBody(ctx);
      }
      if (allowedAppends.length) {
        sanitizeBodyAppends(ctx.body, allowedAppends, actor);
      }
      return res;
    };

    if (process.env.DX_PG_RLS_SESSION === 'true' && typeof db?.sequelize?.transaction === 'function' && typeof withTenantRlsContext === 'function') {
      return withTenantRlsContext(db, actor.organizationId, (transaction) => executeScoped(transaction));
    }
    return executeScoped(null);
  };
}

module.exports = {
  resolveParaActor,
  createParaScopeMiddleware,
  shouldUseParaPgRls,
  runParaRlsOp,
  runParaSavepoint,
};
