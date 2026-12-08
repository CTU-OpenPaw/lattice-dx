/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { resolveServiceActor } = require('./service-scope');
const {
  SENSITIVE_FILTER_KEY_RE,
  defaultFoundation,
  val,
  fail,
  runWithOptionalRls,
  runWithSystemRlsBypass,
  clampPageLimit,
  sanitizeDirectFilter,
  assertSafeDirectSort,
} = require('./wms-dmn-shared');

const SENSITIVE_EXPANDED_KEY_RE = /password|secret|token|apikey|api_key|identitySubject|privateKey|salt|(?:password|secret|pin|auth|session|key|token)_?hash|^hash$|^salaryBandVnd$|^unitCost$|^grossMargin$|^trackingTokenHash$|^signatureDataUrl$|^recipientPhoneMasked$|^gpsLat$|^gpsLng$/i;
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
const TENANT_SCOPED_APPEND_TARGETS = new Set([
  'latticeOrders', 'latticeOrderLines', 'latticeStockLots', 'latticeEpodRecords',
  'latticeDecisionTables', 'latticeDelegations', 'latticeEmployees', 'latticeDepartments',
  'latticeAssets', 'latticeLocations', 'latticeServiceTickets', 'latticeRequests',
  'latticeIncidentCases', 'latticeParaDocuments',
]);
const CUSTOM_COLLECTION_RE = /^latticeCustom[A-Z][A-Za-z0-9]{1,40}$/;
const COLLECTION_SCHEMA_FILES = Object.freeze({
  latticeOrderLines: './collections/order-lines',
  latticeStockLots: './collections/stock-lots',
  latticeEpodRecords: './collections/epod-records',
  latticeDecisionTables: './collections/decision-tables',
  latticeDelegations: './collections/delegations',
});

function loadFallbackSchemaFields(collectionName) {
  const relPath = COLLECTION_SCHEMA_FILES[collectionName];
  if (!relPath) return [];
  try {
    const def = require(relPath);
    const fields = def?.fields || def?.options?.fields;
    return Array.isArray(fields) ? fields : [];
  } catch {
    return [];
  }
}

function normalizeRelationField(raw, fallbackName = null) {
  if (!raw || typeof raw !== 'object') return null;
  const opts = raw.options && typeof raw.options === 'object' ? raw.options : {};
  const name = raw.name || opts.name || fallbackName;
  const type = raw.type || opts.type || null;
  const target = raw.target || opts.target || null;
  if (!name || !type || !target) return null;
  return { name, type, target, foreignKey: raw.foreignKey || opts.foreignKey || `${name}Id` };
}

function getCollectionRelationField(db, collectionName, relName) {
  if (!collectionName || !relName || typeof relName !== 'string') return null;
  const colMeta = typeof db?.getCollection === 'function' ? db.getCollection(collectionName) : null;
  if (colMeta) {
    if (typeof colMeta.getField === 'function') {
      const norm = normalizeRelationField(colMeta.getField(relName), relName);
      if (norm) return norm;
    }
    if (colMeta.fields instanceof Map && colMeta.fields.has(relName)) {
      const norm = normalizeRelationField(colMeta.fields.get(relName), relName);
      if (norm) return norm;
    }
    if (Array.isArray(colMeta.fields)) {
      const found = colMeta.fields.find((f) => (f?.name || f?.options?.name) === relName);
      const norm = normalizeRelationField(found, relName);
      if (norm) return norm;
    }
  }
  const fallback = loadFallbackSchemaFields(collectionName).find((f) => f?.name === relName);
  return normalizeRelationField(fallback, relName);
}

function isTargetTenantScopedCollection(db, target) {
  if (!target || typeof target !== 'string') return false;
  if (TENANT_SCOPED_APPEND_TARGETS.has(target) || CUSTOM_COLLECTION_RE.test(target)) return true;
  const colMeta = typeof db?.getCollection === 'function' ? db.getCollection(target) : null;
  if (!colMeta) return false;
  if (typeof colMeta.getField === 'function' && colMeta.getField('organizationId')) return true;
  if (typeof colMeta.hasField === 'function' && colMeta.hasField('organizationId')) return true;
  if (colMeta.fields instanceof Map && colMeta.fields.has('organizationId')) return true;
  if (Array.isArray(colMeta.fields) && colMeta.fields.some((f) => (f?.name || f?.options?.name) === 'organizationId')) return true;
  return false;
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
      const res = await dsrRepo.findOne({ filter: { roleName, name: target, dataSourceKey: 'main' } });
      if (res) {
        if (val(res, 'usingActionsConfig') === false) return true;
        const actions = val(res, 'actions') || [];
        if (actions.some((a) => ['view', 'list'].includes(a?.name || a))) return true;
      }
      const strategyActions = val(role, 'strategy')?.actions || [];
      if (Array.isArray(strategyActions) && strategyActions.some((a) => ['view', 'list'].includes(a) || a === '*:*')) return true;
    } else {
      const res = await dsrRepo.findOne({ filter: { roleName, name: target, dataSourceKey: 'main' } });
      if (res) {
        if (val(res, 'usingActionsConfig') === false) return true;
        const actions = val(res, 'actions') || [];
        if (actions.some((a) => ['view', 'list'].includes(a?.name || a))) return true;
      }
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
  if (Object.hasOwn(targetObj, 'organizationId') && targetObj.organizationId !== actor.organizationId) {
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
    : (Array.isArray(body?.data) ? body.data
      : (Array.isArray(body?.rows) ? body.rows
        : (Array.isArray(body?.items) ? body.items
          : (body?.data && typeof body.data === 'object' ? [body.data] : [body]))));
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

function attachRlsTxNonEnumerable(ctx, transaction, foundation) {
  if (!ctx || !transaction) return;
  if (typeof foundation?.pgRls?.setContextRlsTransaction === 'function') {
    foundation.pgRls.setContextRlsTransaction(ctx, transaction);
    return;
  }
  ctx.state = ctx.state || {};
  Object.defineProperty(ctx.state, 'latticeRlsTransaction', {
    value: transaction,
    writable: true,
    configurable: true,
    enumerable: false,
  });
}

const WMS_DMN_COLLECTIONS = new Set([
  'latticeOrderLines',
  'latticeStockLots',
  'latticeEpodRecords',
  'latticeDecisionTables',
  'latticeDelegations',
]);

const DIRECT_WRITE_LOCKED_COLLECTIONS = new Set([
  'latticeEpodRecords',
  'latticeDecisionTables',
  'latticeDelegations',
]);

const LOT_PROTECTED_DIRECT_FIELDS = new Set([
  'qtyOnHand',
  'qtyReserved',
  'status',
  'mktCelsius',
  'holdReason',
  'heldAt',
  'heldBy',
]);

const ORDER_LINE_PROTECTED_DIRECT_FIELDS = new Set([
  'status',
  'allocatedQty',
  'lotId',
  'lotCode',
]);

const EPOD_SENSITIVE_CHART_FIELDS = Object.freeze([
  'trackingTokenHash',
  'signatureDataUrl',
  'recipientPhoneMasked',
  'gpsLat',
  'gpsLng',
]);

const EPOD_SENSITIVE_CHART_FIELDS_LOWER = new Set(
  EPOD_SENSITIVE_CHART_FIELDS.map((field) => field.toLowerCase()),
);

function scrubEpodRow(row) {
  if (!row || typeof row !== 'object') return row;
  if (row.dataValues && typeof row.dataValues === 'object') {
    delete row.dataValues.trackingTokenHash;
  }
  delete row.trackingTokenHash;
  if (typeof row.toJSON === 'function') {
    const plain = row.toJSON();
    if (plain && typeof plain === 'object') {
      delete plain.trackingTokenHash;
      return plain;
    }
  }
  return row;
}

function stripEpodSecretsFromBody(ctx) {
  if (!ctx) return;
  const scrubNode = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 4) return node;
    if (Array.isArray(node)) return node.map((item) => scrubNode(item, depth + 1));
    const scrubbed = scrubEpodRow(node);
    if (Array.isArray(scrubbed.rows)) scrubbed.rows = scrubbed.rows.map((item) => scrubNode(item, depth + 1));
    if (Array.isArray(scrubbed.items)) scrubbed.items = scrubbed.items.map((item) => scrubNode(item, depth + 1));
    if (Array.isArray(scrubbed.data)) scrubbed.data = scrubbed.data.map((item) => scrubNode(item, depth + 1));
    else if (scrubbed.data && typeof scrubbed.data === 'object') scrubbed.data = scrubNode(scrubbed.data, depth + 1);
    return scrubbed;
  };
  if (ctx.body && typeof ctx.body === 'object') {
    ctx.body = scrubNode(ctx.body);
  }
}

function extractChartFieldCandidates(item, depth = 0) {
  if (depth > 8 || item === null || item === undefined) return [];
  if (typeof item === 'string') return [item];
  if (Array.isArray(item)) return item.flatMap((el) => extractChartFieldCandidates(el, depth + 1));
  if (typeof item !== 'object') return [];
  const candidates = [];
  for (const key of ['field', 'fieldName', 'name', 'column', 'key', 'dataIndex']) {
    if (item[key] !== undefined) {
      candidates.push(...extractChartFieldCandidates(item[key], depth + 1));
    }
  }
  return candidates;
}

function assertSafeEpodChartQuery(values) {
  for (const listKey of ['measures', 'dimensions', 'orders']) {
    let raw = values?.[listKey];
    if (raw === undefined || raw === null) continue;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        try {
          raw = JSON.parse(trimmed);
        } catch {
          throw fail('NATIVE_PROTECTED_FIELD', 403);
        }
      }
    }
    const entries = Array.isArray(raw) ? raw : [raw];
    for (const entry of entries) {
      for (const candidate of extractChartFieldCandidates(entry)) {
        const clean = String(candidate || '').trim();
        if (!clean) continue;
        const segments = clean.split('.');
        if (
          segments.some((seg) => EPOD_SENSITIVE_CHART_FIELDS_LOWER.has(seg.toLowerCase()))
          || SENSITIVE_FILTER_KEY_RE.test(clean)
        ) {
          throw fail('NATIVE_PROTECTED_FIELD', 403, `Không được truy vấn trường nhạy cảm (${clean}) trên latticeEpodRecords.`);
        }
      }
    }
  }
}

function createWmsDmnDirectGuardMiddleware(db, foundation = defaultFoundation) {
  if (typeof foundation?.pgRls?.installRlsTransactionBridge === 'function') {
    foundation.pgRls.installRlsTransactionBridge(db);
  }
  const readActions = new Set(['list', 'get', 'count']);
  const writeActions = new Set(['create', 'update', 'destroy']);

  return async function wmsDmnDirectGuardMiddleware(ctx, next) {
    const { resourceName, actionName } = ctx.action || {};
    const params = ctx.action?.params || (ctx.action ? (ctx.action.params = {}) : {});
    const isWmsChart = resourceName === 'charts' && actionName === 'queryData' && WMS_DMN_COLLECTIONS.has(String(params?.values?.collection || ''));
    const rootCollectionName = String(resourceName || '').split('.')[0];
    if (ctx.state?.currentRole === 'root') {
      if (isWmsChart || WMS_DMN_COLLECTIONS.has(rootCollectionName)) {
        return runWithSystemRlsBypass(db, (transaction) => {
          attachRlsTxNonEnumerable(ctx, transaction, foundation);
          return next();
        }, foundation);
      }
      return next();
    }

    if (resourceName === 'charts' && actionName === 'queryData' && WMS_DMN_COLLECTIONS.has(String(params?.values?.collection || ''))) {
      if (params.values.mode !== 'builder') throw fail('NATIVE_CHART_MODE_UNSUPPORTED', 403);
      const actor = await resolveServiceActor(db, ctx.state?.currentUser);
      const chartCollection = String(params.values.collection || '');
      const isEpodChart = chartCollection === 'latticeEpodRecords';
      if (isEpodChart) assertSafeEpodChartQuery(params.values);
      const blockedFields = isEpodChart ? EPOD_SENSITIVE_CHART_FIELDS_LOWER : null;
      const sanitizedFilter = params.values.filter !== undefined
        ? sanitizeDirectFilter(params.values.filter, { blockedFields })
        : params.values.filter;
      assertSafeDirectSort(params.values.sort, blockedFields);
      params.values = { ...params.values, filter: { $and: [{ organizationId: actor.organizationId }, sanitizedFilter ?? {}] } };
      if (params.values.pageSize != null) params.values.pageSize = clampPageLimit(params.values.pageSize);
      if (params.values.limit != null) params.values.limit = clampPageLimit(params.values.limit);
      ctx.state = ctx.state || {};
      ctx.state.latticeNativeActor = actor;
      ctx.state.latticeRlsOrg = actor.organizationId;
      return runWithOptionalRls(db, actor.organizationId, async (transaction) => {
        attachRlsTxNonEnumerable(ctx, transaction, foundation);
        await next();
        if (isEpodChart) stripEpodSecretsFromBody(ctx);
      }, foundation);
    }

    const collectionName = String(resourceName || '').split('.')[0];
    if (!WMS_DMN_COLLECTIONS.has(collectionName)) return next();

    const actor = await resolveServiceActor(db, ctx.state?.currentUser);
    if (resourceName !== collectionName) throw fail('NATIVE_ASSOCIATION_ACTION_UNSUPPORTED', 403);
    if (!readActions.has(actionName) && !writeActions.has(actionName)) throw fail('NATIVE_ACTION_UNSUPPORTED', 403);

    if (writeActions.has(actionName)) {
      if (DIRECT_WRITE_LOCKED_COLLECTIONS.has(collectionName)) {
        throw fail('DXOS_DIRECT_WRITE_FORBIDDEN', 403, `Không được ghi trực tiếp vào ${collectionName}; hãy dùng API nghiệp vụ chuyên biệt.`);
      }
      if (actionName === 'destroy') {
        throw fail('NATIVE_DOCUMENT_DELETE_UNSUPPORTED', 403);
      }
    }

    const allowSingleHopRelations = readActions.has(actionName);
    const validateSingleHopBelongsToRelation = async (relName) => {
      if (typeof relName !== 'string') throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
      const clean = relName.trim();
      if (!clean || clean.includes('.') || SENSITIVE_FILTER_KEY_RE.test(clean)) {
        throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
      }
      if (clean === '__proto__' || clean === 'constructor' || clean === 'prototype') {
        throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
      }
      const field = getCollectionRelationField(db, collectionName, clean);
      if (!field || field.type !== 'belongsTo' || !field.target) {
        throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
      }
      const target = field.target;
      if (BANNED_APPEND_TARGETS.has(target) || !isTargetTenantScopedCollection(db, target)) {
        throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
      }
      if (!(await hasTargetViewAcl(db, ctx, target))) {
        throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
      }
      return clean;
    };

    if (params?.targetCollection) {
      throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
    }
    const allowedAppends = [];
    if (params?.appends != null) {
      if (!Array.isArray(params.appends)) {
        throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
      }
      if (params.appends.length) {
        if (!allowSingleHopRelations) throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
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
          if (typeof item !== 'string') throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
          for (const part of item.split(',')) {
            const clean = part.trim();
            if (!clean) throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
            if (!seenQueryAppends.has(clean)) {
              seenQueryAppends.add(clean);
              rawQueryAppends.push(clean);
            }
          }
        }
        return;
      }
      throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
    };
    const APPENDS_QUERY_KEY_RE = /^appends(?:\[[^\]]*\])?$/;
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
        if (/appends/i.test(rawUrl)) throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
      }
    }
    if (rawQueryAppends.length) {
      if (!allowSingleHopRelations) throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
      for (const relName of rawQueryAppends) {
        const validated = await validateSingleHopBelongsToRelation(relName);
        if (!allowedAppends.includes(validated)) allowedAppends.push(validated);
      }
    }

    const validateFieldsList = async (rawFields) => {
      if (rawFields == null) return;
      const list = Array.isArray(rawFields) ? rawFields : (typeof rawFields === 'string' ? rawFields.split(',') : null);
      if (!Array.isArray(list)) throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
      for (const field of list) {
        if (Array.isArray(field)) {
          if (field.length !== 1 || !isSafeScalarFieldToken(field[0])) {
            throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
          }
          continue;
        }
        if (typeof field !== 'string') throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
        const trimmed = field.trim();
        if (!trimmed) continue;
        if (trimmed.includes('.')) {
          if (!allowSingleHopRelations) throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
          const parts = trimmed.split('.');
          if (parts.length !== 2 || !isSafeScalarFieldToken(parts[1]) || SENSITIVE_EXPANDED_KEY_RE.test(parts[1])) {
            throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
          }
          await validateSingleHopBelongsToRelation(parts[0]);
          continue;
        }
        if (!isSafeScalarFieldToken(trimmed)) throw fail('NATIVE_RELATION_EXPANSION_UNSUPPORTED', 403);
      }
    };
    await validateFieldsList(params?.fields);
    if (readActions.has(actionName)) {
      await validateFieldsList(params?.values?.fields);
    }
    const sanitizedFilter = params?.filter !== undefined ? sanitizeDirectFilter(params.filter) : params?.filter;
    assertSafeDirectSort(params?.sort);
    params.filter = { $and: [{ organizationId: actor.organizationId }, sanitizedFilter ?? {}] };
    if (params?.pageSize != null) params.pageSize = clampPageLimit(params.pageSize);
    if (params?.limit != null) params.limit = clampPageLimit(params.limit);

    if (actionName === 'create' || actionName === 'update') {
      const values = params?.values;
      if (!values || typeof values !== 'object' || Array.isArray(values)) throw fail('NATIVE_VALUES_INVALID', 400);
      const protectedSet = collectionName === 'latticeStockLots' ? LOT_PROTECTED_DIRECT_FIELDS : ORDER_LINE_PROTECTED_DIRECT_FIELDS;
      for (const [k, v] of Object.entries(values)) {
        if (['id', 'userId', 'identitySubject'].includes(k) || (v !== null && typeof v === 'object')) {
          throw fail('NATIVE_PROTECTED_FIELD', 403);
        }
        if (protectedSet.has(k)) throw fail('NATIVE_DOCUMENT_PROTECTED_FIELD', 403);
      }
      if (values.organizationId !== undefined && values.organizationId !== actor.organizationId) {
        throw fail('NATIVE_ORGANIZATION_MISMATCH', 403);
      }
      params.values = { ...values, organizationId: actor.organizationId };
    }

    ctx.state = ctx.state || {};
    ctx.state.latticeNativeActor = actor;
    ctx.state.latticeRlsOrg = actor.organizationId;

    return runWithOptionalRls(db, actor.organizationId, async (transaction) => {
      attachRlsTxNonEnumerable(ctx, transaction, foundation);
      await next();
      if (allowedAppends.length) sanitizeBodyAppends(ctx.body, allowedAppends, actor);
      if (collectionName === 'latticeEpodRecords') stripEpodSecretsFromBody(ctx);
    }, foundation);
  };
}

function validateTenantCollectionRecord(model, options = {}) {
  const actor = options.context?.state?.latticeNativeActor;
  if (!actor || !actor.organizationId) return;
  if (typeof model?.set === 'function') model.set('organizationId', actor.organizationId);
  else if (model && typeof model === 'object') model.organizationId = actor.organizationId;
  if (Array.isArray(options?.fields) && !options.fields.includes('organizationId')) {
    options.fields.push('organizationId');
  }
}

module.exports = {
  WMS_DMN_COLLECTIONS,
  DIRECT_WRITE_LOCKED_COLLECTIONS,
  LOT_PROTECTED_DIRECT_FIELDS,
  ORDER_LINE_PROTECTED_DIRECT_FIELDS,
  EPOD_SENSITIVE_CHART_FIELDS,
  stripEpodSecretsFromBody,
  assertSafeEpodChartQuery,
  createWmsDmnDirectGuardMiddleware,
  validateTenantCollectionRecord,
};
