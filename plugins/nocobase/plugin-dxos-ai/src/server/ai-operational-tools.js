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
const {
  computeEmbedding,
  executePgVectorParaQuery,
  rankHybridRecords,
  buildParaChunkPoolEntries,
} = require('./ai-hybrid-search');
const {
  resolveEffectiveToolMode,
  buildDiffPreview,
  computeRiskLevel,
  enqueueAiApproval,
} = require('./ai-hitl');
const { redactPiiText: defaultRedactPiiText } = require('./ai-governance');
const { runInRlsSavepoint } = require('./ai-rls');
const { recallMemories, buildMemoryContextPrompt } = require('./ai-memory');
const {
  storeExportArtifact,
  buildMarkdownPreview,
  parseCsvPreviewRows,
  parseXlsxPreviewRows,
} = require('./ai-export-store');

const DEFAULT_SYSTEM_PROTECTED = new Set([
  'users', 'roles', 'rolesUsers', 'apiKeys', 'authenticators', 'migrations',
  'applicationPlugins', 'aiSettings', 'aiEmployees', 'aiMcpClients',
  'rolesAiEmployees', 'latticeAiAuditLogs', 'latticeAiProfiles', 'latticeAiQuotaUsage', 'latticeAiQuotaPolicies', 'latticeAiApprovalQueue', 'latticeUiSnapshots',
  'latticeBuiltApps', 'latticeAiMemory', 'latticeAiTraces', 'latticeAutomationRuleVersions',
  'latticeA2aTasks', 'latticeApprovalPolicies', 'latticeApprovalRequests', 'latticeNotificationDeliveries', 'latticePublicForms',
]);

const MAX_GRAPH_DEPTH = 4;
const MAX_GRAPH_NODES = 60;
const GRAPH_COLLECTIONS = [
  'latticeAssets',
  'latticeIncidentCases',
  'latticeTwinShadows',
  'latticeStockLots',
  'latticeOrderLines',
  'latticeOrders',
  'latticeEpodRecords',
  'latticeParaDocuments',
  'latticeServiceTickets',
  'latticeRequests',
];
const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]{0,80}$/;
const FORBIDDEN_COLLECTION_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const POSITIVE_INT_RE = /^[1-9]\d*$/;
const ASSET_URN_RE = /^urn:ngsi-ld:Asset:([a-zA-Z0-9_-]{1,80}):native:([1-9]\d*)$/;
const SENSITIVE_KEY_RE = /token|secret|password|apikey|api_key|authorization|cookie|credential|jwt|bearer|privatekey|private_key|sessionid|session_id|passphrase|access_key|client_secret/i;
const COLLECTION_CODE_FIELDS = {
  latticeAssets: ['code'],
  latticeIncidentCases: ['code', 'assetEntityId'],
  latticeTwinShadows: ['assetEntityId'],
  latticeStockLots: ['lotCode', 'assetEntityId'],
  latticeOrderLines: ['orderCode', 'lotCode'],
  latticeOrders: ['code'],
  latticeEpodRecords: ['epodUid', 'trackingCode', 'orderCode'],
  latticeParaDocuments: ['code'],
  latticeServiceTickets: ['code'],
  latticeRequests: ['code'],
  latticeCustomWorkOrders: ['workOrderCode', 'code'],
  latticeCustomPartnerClaims: ['claimCode', 'code'],
};

function loadSiblingModule(candidates) {
  for (const modPath of candidates) {
    try {
      return require(modPath);
    } catch (err) {
      const isDirectMissing = err?.code === 'MODULE_NOT_FOUND'
        && (!Array.isArray(err.requireStack) || err.requireStack.length === 0 || err.requireStack[0] === __filename);
      if (!isDirectMissing) throw err;
    }
  }
  return null;
}

function loadParaHybridSearch() {
  const inDist = __dirname.includes(`${path.sep}dist${path.sep}`);
  const candidates = inDist
    ? [
        '@latticedx/plugin-dxos-para/dist/server/para-hybrid-search',
        '@latticedx/plugin-dxos-para/src/server/para-hybrid-search',
        '../../../plugin-dxos-para/dist/server/para-hybrid-search',
        '../../../plugin-dxos-para/src/server/para-hybrid-search',
      ]
    : [
        '@latticedx/plugin-dxos-para/src/server/para-hybrid-search',
        '../../../plugin-dxos-para/src/server/para-hybrid-search',
        '../../../plugin-dxos-para/dist/server/para-hybrid-search',
      ];
  return loadSiblingModule(candidates);
}

function loadGovernedExportModule() {
  const inDist = __dirname.includes(`${path.sep}dist${path.sep}`);
  const candidates = inDist
    ? [
        '@latticedx/plugin-dxos-blocks/dist/server/governed-export',
        '@latticedx/plugin-dxos-blocks/src/server/governed-export',
        '../../../plugin-dxos-blocks/dist/server/governed-export',
        '../../../plugin-dxos-blocks/src/server/governed-export',
      ]
    : [
        '@latticedx/plugin-dxos-blocks/src/server/governed-export',
        '../../../plugin-dxos-blocks/src/server/governed-export',
        '../../../plugin-dxos-blocks/dist/server/governed-export',
      ];
  return loadSiblingModule(candidates);
}

function loadVoucherLifecycleModule() {
  const inDist = __dirname.includes(`${path.sep}dist${path.sep}`);
  const candidates = inDist
    ? [
        '@latticedx/plugin-lattice-foundation/dist/server/voucher-lifecycle',
        '@latticedx/plugin-lattice-foundation/src/server/voucher-lifecycle',
        '../../../plugin-lattice-foundation/dist/server/voucher-lifecycle',
        '../../../plugin-lattice-foundation/src/server/voucher-lifecycle',
      ]
    : [
        '@latticedx/plugin-lattice-foundation/src/server/voucher-lifecycle',
        '../../../plugin-lattice-foundation/src/server/voucher-lifecycle',
        '../../../plugin-lattice-foundation/dist/server/voucher-lifecycle',
      ];
  return loadSiblingModule(candidates);
}

async function resolveSearchableTargets(db, requestedCollections, SEARCHABLE_COLLECTIONS, CUSTOM_COLLECTION_RE, val) {
  const dynamicCustom = [];
  const colsRepo = db?.getRepository?.('collections');
  if (colsRepo) {
    const rows = (await colsRepo.find({ limit: 200 })) || [];
    for (const r of rows) {
      const name = val(r, 'name');
      if (CUSTOM_COLLECTION_RE.test(name) && !dynamicCustom.includes(name)) dynamicCustom.push(name);
    }
  }
  const allAllowed = [...new Set([...SEARCHABLE_COLLECTIONS, ...dynamicCustom])];
  if (Array.isArray(requestedCollections) && requestedCollections.length) {
    return requestedCollections.filter((c) => allAllowed.includes(c));
  }
  return allAllowed;
}

const VOUCHER_COLLECTIONS_FALLBACK = new Set(['latticeRequests', 'latticeOrders', 'latticeServiceTickets']);
const CANCELLABLE_VOUCHER_STATUSES_FALLBACK = new Set(['submitted', 'approved', 'in_progress']);
const READONLY_MUTATION_BLOCKED_ROLES = new Set(['ldx_director', 'ldx_auditor']);

function isReadOnlyMutationBlocked(ctx, actor) {
  if (actor?.isRoot) return false;
  const activeRole = String(ctx?.state?.currentRole || '').trim();
  if (READONLY_MUTATION_BLOCKED_ROLES.has(activeRole)) return true;
  if (actor?.isAdmin) return false;
  const roleNames = Array.isArray(actor?.roleNames) ? actor.roleNames : [];
  return roleNames.some((r) => READONLY_MUTATION_BLOCKED_ROLES.has(String(r || '').trim()));
}

async function enforceCallerRbacOnWrite(db, actor, collection, operation, safeValues, { failTool, val, WRITABLE_BUSINESS_COLLECTIONS, CUSTOM_COLLECTION_RE }) {
  const isCustom = CUSTOM_COLLECTION_RE.test(collection);
  if (!WRITABLE_BUSINESS_COLLECTIONS.has(collection) && !isCustom) {
    throw failTool('COLLECTION_WRITE_FORBIDDEN', 403, `Không được phép ghi vào collection "${collection}".`);
  }
  if ((operation === 'submit' || operation === 'cancel') && collection === 'latticeParaDocuments') {
    throw failTool('COLLECTION_WRITE_FORBIDDEN', 403, `Collection "${collection}" không hỗ trợ thao tác ${operation}.`);
  }
  if (actor.isAdmin) return { matchedActions: [] };

  const resourcesRepo = db?.getRepository?.('dataSourcesRolesResources');
  if (!resourcesRepo) {
    throw failTool('RBAC_POLICY_MISSING', 403, `Chưa có kho cấu hình phân quyền RBAC để kiểm tra ghi vào "${collection}".`);
  }

  const colPolicies = (await resourcesRepo.find({ filter: { name: collection, dataSourceKey: 'main' }, appends: ['actions'], limit: 50 })) || [];
  const roleSet = new Set(actor.roleNames || []);
  const callerPolicies = colPolicies.filter((p) => roleSet.has(val(p, 'roleName')));
  if (!callerPolicies.length) {
    throw failTool('RBAC_ACTION_DENIED', 403, `Vai trò hiện tại không có quyền thao tác trên "${collection}".`);
  }

  const acceptableActions = (operation === 'submit' || operation === 'cancel')
    ? new Set([operation, 'update', '*', '*:*'])
    : new Set([operation, '*', '*:*']);

  let hasActionGrant = false;
  const matchedActions = [];
  const allowedFields = new Set();
  let unrestrictedFields = false;
  for (const policy of callerPolicies) {
    if (val(policy, 'usingActionsConfig') === false) {
      hasActionGrant = true;
      unrestrictedFields = true;
      continue;
    }
    const actions = val(policy, 'actions') || [];
    const matched = actions.find((a) => acceptableActions.has(typeof a === 'string' ? a : val(a, 'name')));
    if (!matched) continue;
    hasActionGrant = true;
    matchedActions.push(matched);
    const fields = val(matched, 'fields');
    if (Array.isArray(fields) && fields.length) {
      for (const f of fields) allowedFields.add(f);
    } else {
      unrestrictedFields = true;
    }
  }
  if (!hasActionGrant) {
    throw failTool('RBAC_ACTION_DENIED', 403, `Vai trò hiện tại không có quyền "${operation}" trên "${collection}".`);
  }
  if (!unrestrictedFields && operation !== 'submit' && operation !== 'cancel') {
    const locked = Object.keys(safeValues).filter((k) => !allowedFields.has(k));
    if (locked.length) {
      throw failTool('RBAC_FIELD_LOCKED', 403, `Trường bị khóa theo phân quyền RBAC trên "${collection}": ${locked.join(', ')}.`);
    }
  }
  return { matchedActions };
}

async function preflightScopedRecordWrite(db, actor, collection, operation, { recordId, values }, deps, ctx = null) {
  const { failTool, val, PROTECTED_SERVER_FIELDS, CUSTOM_COLLECTION_RE } = deps;
  if ((operation === 'submit' || operation === 'cancel') && isReadOnlyMutationBlocked(ctx, actor)) {
    throw failTool('RBAC_ACTION_DENIED', 403, `Vai trò chỉ đọc không được phép thực hiện "${operation}" trên "${collection}".`);
  }
  if ((operation === 'create' || operation === 'update') && (!values || typeof values !== 'object' || Array.isArray(values))) {
    throw failTool('TOOL_ARGS_INVALID', 400, `Cần tham số values (đối tượng JSON) khi operation là "${operation}".`);
  }
  const repo = db?.getRepository?.(collection);
  if (!repo) throw failTool('COLLECTION_NOT_FOUND', 404, `Collection "${collection}" chưa sẵn sàng.`);

  const safeValues = {};
  for (const [k, v] of Object.entries(values || {})) {
    if (!PROTECTED_SERVER_FIELDS.has(k)) safeValues[k] = v;
  }
  await enforceCallerRbacOnWrite(db, actor, collection, operation, safeValues, deps);

  if (operation === 'create') {
    if (!actor.isAdmin && !actor.employeeId) {
      throw failTool('EMPLOYEE_BINDING_REQUIRED', 403, 'Cần hồ sơ latticeEmployees để tạo bản ghi nghiệp vụ.');
    }
    const rawReqStatus = values?.status !== undefined && values?.status !== null ? String(values.status).trim() : '';
    return { repo, safeValues, existing: null, requestedStatus: rawReqStatus || null };
  }

  const numRecordId = Number(recordId);
  if (recordId == null || !Number.isInteger(numRecordId) || numRecordId <= 0) {
    throw failTool('RECORD_ID_REQUIRED', 400, `Cần recordId hợp lệ để thực hiện "${operation}".`);
  }
  const existing = typeof repo.findOne === 'function'
    ? ((await repo.findOne({ filterByTk: numRecordId })) || (await repo.findOne({ filter: { id: numRecordId, organizationId: actor.organizationId } })))
    : null;
  if (!existing || val(existing, 'organizationId') !== actor.organizationId) {
    throw failTool('RECORD_NOT_FOUND_OR_FORBIDDEN', 403, 'Không tìm thấy bản ghi trong phạm vi tổ chức của bạn.');
  }

  if (operation === 'submit' || operation === 'cancel') {
    if (!actor.isAdmin) {
      const isManager = (actor.roleNames || []).some((r) => r === 'ldx_admin' || r === 'ldx_manager');
      const ownerField = val(existing, 'requesterId') ?? val(existing, 'ownerId');
      const assigneeField = val(existing, 'assigneeId');
      const createdBy = val(existing, 'createdById');
      const ownsRow = (actor.employeeId != null && (
        (ownerField != null && Number(ownerField) === Number(actor.employeeId))
        || (assigneeField != null && Number(assigneeField) === Number(actor.employeeId))
      )) || (createdBy != null && actor.userId != null && Number(createdBy) === Number(actor.userId));
      if (!isManager && !ownsRow) {
        throw failTool('RECORD_UPDATE_FORBIDDEN', 403, `Chỉ chủ hồ sơ hoặc quản lý mới được phép ${operation} bản ghi này.`);
      }
    }
    const currentStatus = String(val(existing, 'status') || 'draft').trim().toLowerCase();
    const isVoucher = VOUCHER_COLLECTIONS_FALLBACK.has(collection);
    if (operation === 'submit') {
      if (isVoucher && currentStatus !== 'draft') {
        throw failTool('VOUCHER_SUBMIT_INVALID_STATE', 409, 'Chỉ chứng từ ở trạng thái nháp (draft) mới được trình duyệt.');
      }
      if (!isVoucher && ['submitted', 'approved', 'completed', 'cancelled'].includes(currentStatus)) {
        throw failTool('RECORD_SUBMIT_INVALID_STATE', 409, `Bản ghi đang ở trạng thái "${currentStatus}", không thể trình duyệt lại.`);
      }
    } else if (operation === 'cancel') {
      if (isVoucher && !CANCELLABLE_VOUCHER_STATUSES_FALLBACK.has(currentStatus)) {
        throw failTool('VOUCHER_CANCEL_INVALID_STATE', 409, 'Chỉ được hủy chứng từ đang trình duyệt/đã duyệt/đang xử lý.');
      }
      if (!isVoucher && ['cancelled', 'completed'].includes(currentStatus)) {
        throw failTool('RECORD_CANCEL_INVALID_STATE', 409, `Bản ghi đang ở trạng thái "${currentStatus}", không thể hủy.`);
      }
    }
    return { repo, safeValues, existing };
  }

  if (!actor.isAdmin) {
    const isManagerOrAdmin = (actor.roleNames || []).some((r) => r === 'ldx_admin' || r === 'ldx_director' || r === 'ldx_manager');
    if (!isManagerOrAdmin) {
      if (collection === 'latticeParaDocuments') {
        const ownerId = val(existing, 'ownerId');
        if (!actor.employeeId || (ownerId != null && Number(ownerId) !== Number(actor.employeeId))) {
          throw failTool('RECORD_UPDATE_FORBIDDEN', 403, 'Chỉ người sở hữu hoặc quản lý mới được sửa tài liệu P.A.R.A. này.');
        }
      } else if (['latticeRequests', 'latticeOrders', 'latticeServiceTickets'].includes(collection) || CUSTOM_COLLECTION_RE.test(collection)) {
        const ownerField = val(existing, 'requesterId') ?? val(existing, 'ownerId');
        const createdBy = val(existing, 'createdById');
        const ownsRow = (ownerField != null && actor.employeeId != null && Number(ownerField) === Number(actor.employeeId))
          || (createdBy != null && actor.userId != null && Number(createdBy) === Number(actor.userId));
        const currentStatus = String(val(existing, 'status') || 'draft').toLowerCase();
        if (!ownsRow || currentStatus !== 'draft') {
          throw failTool('RECORD_UPDATE_FORBIDDEN', 403, 'Chỉ được cập nhật bản ghi nháp (draft) do chính bạn khởi tạo.');
        }
      }
    }
  }
  return { repo, safeValues, existing };
}

const SAFE_INITIAL_CREATE_STATUSES = new Set(['draft', 'todo', 'open', 'new', 'pending', 'active']);

function parseJsonObjectSafe(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return null;
}

function normalizeEnumArray(rawEnum) {
  if (!Array.isArray(rawEnum)) return [];
  const out = [];
  for (const item of rawEnum) {
    const valStr = typeof item === 'string'
      ? item.trim()
      : (item && typeof item === 'object' ? String(item.value ?? item.name ?? '').trim() : '');
    if (valStr && !out.includes(valStr)) out.push(valStr);
  }
  return out;
}

function extractStatusFieldMetadata(fieldObj) {
  if (!fieldObj || typeof fieldObj !== 'object') return { enumVals: [], defaultVal: null };
  const readProp = (k) => (typeof fieldObj.get === 'function' ? fieldObj.get(k) : undefined) ?? fieldObj[k];
  const opts = parseJsonObjectSafe(readProp('options')) || {};
  const rawOpts = parseJsonObjectSafe(readProp('rawOptions')) || {};
  const directUi = parseJsonObjectSafe(readProp('uiSchema')) || {};
  const optsUi = parseJsonObjectSafe(opts.uiSchema) || {};
  const rawOptsUi = parseJsonObjectSafe(rawOpts.uiSchema) || {};
  const directVal = parseJsonObjectSafe(readProp('validation')) || {};
  const optsVal = parseJsonObjectSafe(opts.validation) || {};
  const rawOptsVal = parseJsonObjectSafe(rawOpts.validation) || {};

  const enumCandidates = [
    optsVal.enum,
    rawOptsVal.enum,
    directVal.enum,
    opts.enumValues,
    rawOpts.enumValues,
    readProp('enumValues'),
    opts.enum,
    rawOpts.enum,
    readProp('enum'),
    optsUi.enum,
    rawOptsUi.enum,
    directUi.enum,
    optsUi['x-validation']?.enum,
    rawOptsUi['x-validation']?.enum,
    directUi['x-validation']?.enum,
  ];
  let enumVals = [];
  for (const cand of enumCandidates) {
    const normalized = normalizeEnumArray(cand);
    if (normalized.length > 0) {
      enumVals = normalized;
      break;
    }
  }

  const defaultCandidates = [
    opts.defaultValue,
    rawOpts.defaultValue,
    readProp('defaultValue'),
    optsUi.default,
    rawOptsUi.default,
    directUi.default,
  ];
  let defaultVal = null;
  for (const cand of defaultCandidates) {
    if (cand !== undefined && cand !== null && String(cand).trim() !== '') {
      defaultVal = String(cand).trim();
      break;
    }
  }
  return { enumVals, defaultVal };
}

async function resolveInitialStatusForCollection(db, repo, collection, safeValues = {}, requestedStatus = null) {
  const colDef = db?.getCollection?.(collection) || repo?.collection || null;
  const colStatusField = typeof colDef?.getField === 'function'
    ? colDef.getField('status')
    : (typeof colDef?.fields?.get === 'function' ? colDef.fields.get('status') : null);

  let repoStatusField = null;
  const fieldsRepo = db?.getRepository?.('fields');
  if (fieldsRepo && typeof fieldsRepo.findOne === 'function') {
    repoStatusField = await fieldsRepo.findOne({ filter: { collectionName: collection, name: 'status' } }).catch(() => null);
  }

  if (colStatusField || repoStatusField) {
    const colMeta = extractStatusFieldMetadata(colStatusField);
    const repoMeta = extractStatusFieldMetadata(repoStatusField);
    const enumVals = colMeta.enumVals.length > 0 ? colMeta.enumVals : repoMeta.enumVals;
    const defaultVal = colMeta.defaultVal ?? repoMeta.defaultVal;

    const safeProvided = safeValues?.status !== undefined && safeValues?.status !== null && String(safeValues.status).trim() !== ''
      ? String(safeValues.status).trim()
      : null;
    if (safeProvided && (!enumVals.length || enumVals.includes(safeProvided))) {
      return safeProvided;
    }

    const reqClean = requestedStatus ? String(requestedStatus).trim() : '';
    if (
      reqClean
      && SAFE_INITIAL_CREATE_STATUSES.has(reqClean.toLowerCase())
      && enumVals.length > 0
      && enumVals.includes(reqClean)
    ) {
      return reqClean;
    }

    if (defaultVal && (!enumVals.length || enumVals.includes(defaultVal))) {
      return defaultVal;
    }
    if (enumVals.length > 0) {
      return enumVals.includes('draft') ? 'draft' : enumVals[0];
    }
    return 'draft';
  }
  if (colDef && (typeof colDef.getField === 'function' || typeof colDef.fields?.get === 'function')) {
    return safeValues?.status !== undefined && safeValues?.status !== null && String(safeValues.status).trim() !== ''
      ? safeValues.status
      : undefined;
  }
  return safeValues?.status || 'draft';
}

async function commitScopedRecordWrite(
  { repo, safeValues, existing, requestedStatus = null },
  actor,
  collection,
  operation,
  recordId,
  ctx,
  db = null,
  extraArgs = {},
) {
  if (operation === 'create') {
    const effectiveEmployeeId = (ctx?.state?.dxosApprovedQueueId && ctx?.state?.dxosRequesterEmployeeId != null)
      ? ctx.state.dxosRequesterEmployeeId
      : actor.employeeId;
    const resolvedStatus = collection === 'latticeParaDocuments'
      ? (safeValues.status || 'active')
      : await resolveInitialStatusForCollection(db || ctx?.db, repo, collection, safeValues, requestedStatus);
    const created = await repo.create({
      values: {
        ...safeValues,
        organizationId: actor.organizationId,
        ...(collection === 'latticeParaDocuments'
          ? { ...(effectiveEmployeeId ? { ownerId: effectiveEmployeeId } : {}), status: resolvedStatus }
          : {
              ...(effectiveEmployeeId ? { requesterId: effectiveEmployeeId } : {}),
              ...(resolvedStatus !== undefined ? { status: resolvedStatus } : {}),
              version: 1,
            }),
      },
      context: ctx,
    });
    const plain = typeof created?.toJSON === 'function' ? created.toJSON() : created;
    return { operation: 'create', collection, record: plain };
  }

  if (operation === 'submit' || operation === 'cancel') {
    const effectiveEmployeeId = (ctx?.state?.dxosApprovedQueueId && ctx?.state?.dxosRequesterEmployeeId != null)
      ? ctx.state.dxosRequesterEmployeeId
      : actor.employeeId;
    const rawReason = extraArgs?.cancelReason ?? extraArgs?.values?.cancelReason ?? extraArgs?.values?.reason ?? '';
    const resolvedCancelReason = String(rawReason || '').trim() || 'Hủy theo yêu cầu qua Trợ lý AI';
    const voucherMod = loadVoucherLifecycleModule();
    const voucherCols = voucherMod?.VOUCHER_COLLECTIONS || VOUCHER_COLLECTIONS_FALLBACK;
    if (voucherCols.has(collection)) {
      if (!voucherMod || typeof voucherMod.submitVoucher !== 'function' || typeof voucherMod.cancelVoucher !== 'function') {
        throw Object.assign(new Error('Dịch vụ quản lý vòng đời chứng từ chưa sẵn sàng.'), { code: 'VOUCHER_SERVICE_UNAVAILABLE', status: 503 });
      }
      const voucherActor = {
        userId: actor.userId,
        employeeId: effectiveEmployeeId,
        username: actor.username,
        isRoot: Boolean(actor.isRoot),
        isAdmin: Boolean(actor.isAdmin),
        roleNames: Array.isArray(actor.roleNames) ? actor.roleNames : [],
      };
      const updated = operation === 'submit'
        ? await voucherMod.submitVoucher(db || ctx?.db, {
            collection,
            id: recordId,
            organizationId: actor.organizationId,
            actor: voucherActor,
            expectedVersion: extraArgs?.expectedVersion ?? null,
          })
        : await voucherMod.cancelVoucher(db || ctx?.db, {
            collection,
            id: recordId,
            organizationId: actor.organizationId,
            actor: voucherActor,
            cancelReason: resolvedCancelReason.slice(0, 255),
            expectedVersion: extraArgs?.expectedVersion ?? null,
          });
      return {
        operation,
        collection,
        recordId,
        status: updated?.status || (operation === 'submit' ? 'submitted' : 'cancelled'),
        record: updated,
      };
    }

    const nextStatus = operation === 'submit' ? 'submitted' : 'cancelled';
    const targetDb = db || ctx?.db;
    const curVer = Number(typeof existing?.get === 'function' ? existing.get('version') : existing?.version);
    const patch = {
      status: nextStatus,
      ...(Number.isFinite(curVer) && curVer > 0 ? { version: curVer + 1 } : {}),
      ...(operation === 'submit'
        ? { submittedAt: new Date(), submittedBy: String(actor.username || actor.employeeId || 'operator').slice(0, 120) }
        : {
            cancelledAt: new Date(),
            cancelledBy: String(actor.username || actor.employeeId || 'operator').slice(0, 120),
            cancelReason: resolvedCancelReason.slice(0, 255),
          }),
    };
    if (typeof existing?.update === 'function') {
      await existing.update(patch, { context: ctx });
    } else if (typeof repo?.update === 'function') {
      await repo.update({ filterByTk: recordId, filter: { organizationId: actor.organizationId }, values: patch, context: ctx });
    }
    const freshRow = typeof repo?.findOne === 'function'
      ? await repo.findOne({ filterByTk: recordId }).catch(() => existing)
      : existing;
    const plain = typeof freshRow?.toJSON === 'function' ? freshRow.toJSON() : { ...(freshRow || {}), ...patch };
    return { operation, collection, recordId, status: nextStatus, record: plain };
  }

  await existing.update(safeValues, { context: ctx });
  return { operation: 'update', collection, recordId, updatedFields: Object.keys(safeValues) };
}

async function performScopedRecordWrite(db, actor, collection, operation, { recordId, values }, deps, ctx) {
  const preflight = await preflightScopedRecordWrite(db, actor, collection, operation, { recordId, values }, deps, ctx);
  return commitScopedRecordWrite(preflight, actor, collection, operation, recordId, ctx, db, {});
}

function summarizeModuleRows(rows, val) {
  const byStatus = {};
  for (const r of rows) {
    const st = String(val(r, 'status') || 'unknown');
    byStatus[st] = (byStatus[st] || 0) + 1;
  }
  return { total: rows.length, byStatus };
}

function formatGraphDateValue(v, redactTextFn) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.toISOString() : null;
  return redactTextFn(String(v)).text;
}

function summarizeLotOrLineRow(colName, row, val, pgVectorSim = null) {
  const id = val(row, 'id');
  const label = String(
    val(row, 'name')
    || val(row, 'title')
    || val(row, 'productName')
    || val(row, 'lotCode')
    || val(row, 'tableKey')
    || val(row, 'epodUid')
    || val(row, 'code')
    || val(row, 'sku')
    || '',
  );
  const code = String(
    val(row, 'code')
    || val(row, 'lotCode')
    || val(row, 'tableKey')
    || val(row, 'epodUid')
    || val(row, 'orderCode')
    || id
    || '',
  );
  const summary = String(
    val(row, 'summary')
    || val(row, 'description')
    || val(row, 'contentMarkdown')
    || val(row, 'holdReason')
    || val(row, 'notes')
    || '',
  );
  const paraSpace = val(row, 'paraSpace') || null;
  const item = {
    collection: colName,
    id,
    code,
    title: label,
    status: val(row, 'status') || paraSpace || (colName === 'latticeDecisionTables' ? (val(row, 'published') === false ? 'draft' : 'published') : null),
    ...(paraSpace ? { paraSpace, paraCitation: `[${colName}:${code}#${id} · ${paraSpace}]` } : {}),
    citation: `[${colName}:${code}#${id}]`,
  };
  const extraTokens = [];
  if (colName === 'latticeStockLots') {
    item.lotCode = val(row, 'lotCode') ?? null;
    item.sku = val(row, 'sku') ?? null;
    item.productName = val(row, 'productName') ?? null;
    item.warehouseCode = val(row, 'warehouseCode') ?? null;
    item.qtyOnHand = val(row, 'qtyOnHand') ?? null;
    item.qtyReserved = val(row, 'qtyReserved') ?? null;
    item.unit = val(row, 'unit') ?? null;
    item.expiryDate = val(row, 'expiryDate') ?? null;
    item.holdReason = val(row, 'holdReason') ?? null;
    item.heldAt = val(row, 'heldAt') ?? null;
    item.mktCelsius = val(row, 'mktCelsius') ?? null;
    item.targetTempMaxC = val(row, 'targetTempMaxC') ?? null;
    extraTokens.push(item.lotCode, item.sku, item.productName, item.warehouseCode, item.holdReason, val(row, 'assetEntityId'));
  } else if (colName === 'latticeDecisionTables') {
    item.tableKey = val(row, 'tableKey') ?? null;
    item.hitPolicy = val(row, 'hitPolicy') ?? null;
    item.published = val(row, 'published') ?? null;
    const dmnSnippet = [val(row, 'inputsJson'), val(row, 'outputsJson'), val(row, 'rulesJson')]
      .filter((x) => x != null)
      .map((x) => (typeof x === 'string' ? x : JSON.stringify(x)))
      .join(' ')
      .slice(0, 600);
    extraTokens.push(item.tableKey, item.hitPolicy, dmnSnippet);
  } else if (colName === 'latticeOrderLines') {
    item.orderCode = val(row, 'orderCode') ?? null;
    item.lotCode = val(row, 'lotCode') ?? null;
    item.sku = val(row, 'sku') ?? null;
    item.productName = val(row, 'productName') ?? null;
    item.lineNo = val(row, 'lineNo') ?? null;
    item.requestedQty = val(row, 'requestedQty') ?? null;
    item.allocatedQty = val(row, 'allocatedQty') ?? null;
    extraTokens.push(item.orderCode, item.lotCode, item.sku, item.productName);
  } else if (colName === 'latticeEpodRecords') {
    item.epodUid = val(row, 'epodUid') ?? null;
    item.trackingCode = val(row, 'trackingCode') ?? null;
    item.orderCode = val(row, 'orderCode') ?? null;
    item.deliveredAt = val(row, 'deliveredAt') ?? null;
    extraTokens.push(item.epodUid, item.trackingCode, item.orderCode);
  }
  const rawSummary = [label, summary, val(row, 'tags') || '', val(row, 'batchCode') || '', ...extraTokens.slice(0, 4).filter(Boolean)]
    .filter(Boolean)
    .join(' · ');
  return {
    item,
    titleText: `${code} ${label} ${val(row, 'sku') || ''} ${val(row, 'tableKey') || ''}`.trim(),
    hayText: `${label} ${code} ${summary} ${val(row, 'tags') || ''} ${val(row, 'batchCode') || ''} ${val(row, 'searchText') || ''} ${extraTokens.filter(Boolean).join(' ')}`,
    rawSummary,
    embedding: val(row, 'embeddingJson'),
    ...(pgVectorSim != null && Number.isFinite(Number(pgVectorSim)) ? { pgVectorSim: Number(pgVectorSim) } : {}),
  };
}

function buildSearchPoolEntry(colName, row, val, pgVectorSim = null) {
  return summarizeLotOrLineRow(colName, row, val, pgVectorSim);
}

function createOperationalTools(deps) {
  const {
    val, failTool, invokeResourceAction, createAuditedTool,
    resolveReadablePolicies, isRowVisibleToActor,
    isPlainObjectCore, flattenToolEnvelopeArgs, resolveAiEmployeeAttribution,
    hasExplicitAiEmployeeCandidate, verifyAuthorizedAiEmployeeProfile,
    WRITABLE_BUSINESS_COLLECTIONS, SEARCHABLE_COLLECTIONS, CUSTOM_COLLECTION_RE,
  } = deps;
  const FORBIDDEN_PROTO_KEYS_OP = new Set(['__proto__', 'constructor', 'prototype']);
  const isObj = (v) => (typeof isPlainObjectCore === 'function'
    ? isPlainObjectCore(v)
    : Boolean(v) && typeof v === 'object' && !Array.isArray(v));
  const checkNoProtoKeysOp = (obj, depth = 0) => {
    if (!obj || typeof obj !== 'object' || depth > 10) return;
    if (Array.isArray(obj)) {
      for (const item of obj) checkNoProtoKeysOp(item, depth + 1);
      return;
    }
    for (const k of Object.getOwnPropertyNames(obj)) {
      if (FORBIDDEN_PROTO_KEYS_OP.has(k)) {
        throw failTool('TOOL_PROTO_POLLUTION_BLOCKED', 400, `Phát hiện khóa đối tượng bị cấm "${k}".`);
      }
      checkNoProtoKeysOp(obj[k], depth + 1);
    }
  };
  const unwrapEnvelope = (raw) => {
    if (typeof flattenToolEnvelopeArgs === 'function') return flattenToolEnvelopeArgs(raw);
    if (!isObj(raw)) return raw;
    checkNoProtoKeysOp(raw);
    const next = {};
    for (const [k, v] of Object.entries(raw)) {
      if (FORBIDDEN_PROTO_KEYS_OP.has(k)) continue;
      next[k] = v;
    }
    for (const k of ['input', 'context', 'payload']) {
      if (isObj(next[k])) {
        for (const [ik, iv] of Object.entries(next[k])) {
          if (FORBIDDEN_PROTO_KEYS_OP.has(ik)) continue;
          if (!Object.hasOwn(next, ik) || next[ik] === undefined) next[ik] = iv;
        }
        delete next[k];
      }
    }
    return next;
  };
  const resolveOpAiEmployee = async (ctx, db, args, actor, toolName) => {
    const candidate = typeof resolveAiEmployeeAttribution === 'function'
      ? resolveAiEmployeeAttribution(ctx, args, { actor })
      : (
          ctx?.state?.dxosAiUsername
          || (typeof ctx?.state?.aiEmployee === 'string' ? ctx.state.aiEmployee : ctx?.state?.aiEmployee?.username)
          || ctx?.state?.agentId
          || ctx?.headers?.['x-dxos-ai-employee']
          || ctx?.request?.headers?.['x-dxos-ai-employee']
          || args?.aiEmployee
          || (actor?.isAdmin || ctx?.state?.dxosAuditChannel === 'mcp' ? 'dxos-architect' : null)
        );
    if (!candidate) return null;
    const explicit = typeof hasExplicitAiEmployeeCandidate === 'function'
      ? hasExplicitAiEmployeeCandidate(ctx, args)
      : Boolean(
          ctx?.state?.dxosAiUsername
          || ctx?.state?.aiEmployee
          || ctx?.state?.agentId
          || ctx?.headers?.['x-dxos-ai-employee']
          || ctx?.request?.headers?.['x-dxos-ai-employee']
          || args?.aiEmployee,
        );
    if (typeof verifyAuthorizedAiEmployeeProfile === 'function') {
      return verifyAuthorizedAiEmployeeProfile(db, actor, candidate, { name: toolName }, { explicit });
    }
    const uname = String(candidate).trim().toLowerCase();
    const actorRoles = new Set((actor?.roleNames || []).map((r) => String(r || '').trim()).filter(Boolean));
    const isAdminCaller = Boolean(actor?.isRoot || actor?.isAdmin || actorRoles.has('root') || actorRoles.has('admin') || actorRoles.has('ldx_admin'));
    if (uname === 'dxos-architect' && !isAdminCaller) {
      if (explicit) {
        throw failTool('AI_EMPLOYEE_ROLE_FORBIDDEN', 403, 'Vai trò hiện tại không được phép sử dụng nhân sự AI quản trị "dxos-architect".');
      }
      return null;
    }
    return uname;
  };

  return [
    createAuditedTool({
      name: 'dxos_search_enterprise_context',
      adminOnly: false,
      defaultPermission: 'ALLOW',
      introduction: { title: 'Tra cứu Ngữ cảnh Doanh nghiệp', about: 'Tìm kiếm đơn hàng, yêu cầu, sự cố, tài sản, SOP P.A.R.A. và cả phân hệ latticeCustom*.' },
      description: 'Search across organization-scoped business collections and dynamic latticeCustom* modules with record citations.',
      prepareArgs(raw) {
        const next = unwrapEnvelope(raw);
        if (!isObj(next)) return next;
        const out = { ...next };
        if (typeof out.granularity === 'string') {
          out.granularity = out.granularity.trim().toLowerCase();
        }
        return out;
      },
      schema: {
        description: 'Organization-scoped cross-collection search.',
        properties: {
          query: { type: 'string', maxLength: 120, description: 'Optional keyword matched against title, name, or code.' },
          collections: { type: 'array', items: { type: 'string', description: 'Collection name.' }, description: 'Subset of business or latticeCustom* collections.' },
          excludeChunks: { type: 'boolean', default: false, description: 'Khi true, bỏ qua latticeParaChunks để tránh đoạn nhỏ lấn át tài liệu gốc latticeParaDocuments.' },
          granularity: { type: 'string', enum: ['all', 'document', 'chunk'], default: 'all', description: 'Mức độ chi tiết kết quả P.A.R.A. (Hợp lệ: all, document, chunk; chọn document để bỏ qua latticeParaChunks).' },
          scope: { type: 'string', maxLength: 40, description: 'Optional search scope (e.g. "ai_memory" to search persistent latticeAiMemory).' },
          scopes: { type: 'array', items: { type: 'string', description: 'Memory scope (org, agent, user, session).' }, description: 'Optional memory scopes when searching persistent latticeAiMemory.' },
          memoryScope: { type: 'string', description: 'Optional single memory scope filter (org, agent, user, session).' },
          agentId: { type: 'string', maxLength: 128, description: 'Optional agent identifier for admin memory inspection.' },
          includeMemories: { type: 'boolean', description: 'Optional flag to attach advisory recalled memory context.' },
          limit: { type: 'integer', default: 8, description: 'Số lượng kết quả tối đa mỗi truy vấn (1..30, mặc định 8).' },
        },
      },
      async run(ctx, db, actor, args) {
        const limit = Math.max(1, Math.min(30, Number(args.limit) || 8));
        const q = String(args.query || '').trim();
        const granularity = String(args.granularity || 'all').trim().toLowerCase();
        const excludeChunks = Boolean(args.excludeChunks) || granularity === 'document';
        const chunksOnly = !excludeChunks && granularity === 'chunk';
        let rawMemScopes = args?.scopes;
        if (typeof rawMemScopes === 'string' && rawMemScopes.trim().startsWith('[')) {
          try { rawMemScopes = JSON.parse(rawMemScopes); } catch {}
        }
        const rawMemScopeSingle = args?.memoryScope != null && String(args.memoryScope).trim() !== ''
          ? String(args.memoryScope).trim().toLowerCase()
          : '';
        const memScopesArr = Array.isArray(rawMemScopes)
          ? rawMemScopes.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean)
          : [];
        const requestedMemScopes = [...new Set([
          ...(rawMemScopeSingle ? [rawMemScopeSingle] : []),
          ...memScopesArr,
        ])];
        const rawScopeLower = String(args?.scope || '').trim().toLowerCase();
        if (!actor.isAdmin && (rawScopeLower === 'agent' || requestedMemScopes.includes('agent'))) {
          throw failTool('MEMORY_AGENT_FORBIDDEN', 403, 'Chỉ Quản trị viên mới được truy cập bộ nhớ nội bộ phạm vi agent.');
        }
        const trustedAgentId = ctx?.state?.dxosAiUsername || actor?.aiEmployee || actor?.username || null;
        const argAgentId = args?.agentId != null ? String(args.agentId).trim() : '';
        if (!actor.isAdmin && argAgentId && argAgentId !== String(trustedAgentId || '')) {
          throw failTool('MEMORY_AGENT_FORBIDDEN', 403, 'Không được phép giả mạo agentId khi truy cập bộ nhớ.');
        }
        const allowedMemScopes = requestedMemScopes.length > 0
          ? requestedMemScopes.filter((s) => ['org', 'agent', 'user', 'session'].includes(s) && (actor.isAdmin || s !== 'agent'))
          : (actor.isAdmin ? ['org', 'agent', 'user'] : ['org', 'user']);
        const effectiveMemAgentId = actor.isAdmin ? (argAgentId || trustedAgentId || undefined) : (trustedAgentId || undefined);

        if (args.scope === 'ai_memory') {
          let memories = [];
          let memoryContext = '';
          if (db?.getRepository?.('latticeAiMemory')) {
            try {
              const recalled = await recallMemories(db, {
                organizationId: actor.organizationId,
                scopes: allowedMemScopes.length ? allowedMemScopes : (actor.isAdmin ? ['org', 'agent', 'user'] : ['org', 'user']),
                agentId: effectiveMemAgentId,
                userId: actor?.userId != null ? String(actor.userId) : undefined,
                sessionId: ctx?.state?.dxosSessionId || ctx?.state?.sessionId || undefined,
                enforceSessionOwner: !actor.isAdmin,
                query: q,
                limit,
              });
              memories = recalled.memories || [];
              memoryContext = buildMemoryContextPrompt(memories, { maxChars: 2400, maxItems: limit });
            } catch {
              memories = [];
            }
          }
          const memoryItems = memories.map((m) => ({
            collection: 'latticeAiMemory',
            id: m.id,
            code: m.memoryKey,
            title: m.content,
            scope: m.scope,
            score: m.score,
            citation: `[latticeAiMemory:${m.memoryKey}#${m.id ?? 0}]`,
          }));
          return {
            organizationId: actor.organizationId,
            searchedCollections: ['latticeAiMemory'],
            scope: 'ai_memory',
            count: memoryItems.length,
            items: memoryItems,
            memoryContext,
          };
        }
        const hasExplicitCollections = Array.isArray(args.collections) && args.collections.length > 0;
        const requestedList = hasExplicitCollections
          ? [...new Set(args.collections.map((c) => String(c || '').trim()).filter(Boolean))]
          : [];
        const skippedCollections = [];
        const skippedSeen = new Set();
        const addSkipped = (colName, reason) => {
          const clean = String(colName || '').trim();
          if (!clean || skippedSeen.has(clean)) return;
          skippedSeen.add(clean);
          skippedCollections.push({ name: clean, collection: clean, reason });
        };

        const allAllowedTargets = await resolveSearchableTargets(db, null, SEARCHABLE_COLLECTIONS, CUSTOM_COLLECTION_RE, val);
        const allAllowedSet = new Set(allAllowedTargets);
        const candidates = hasExplicitCollections
          ? requestedList.filter((c) => allAllowedSet.has(c))
          : allAllowedTargets;
        if (hasExplicitCollections) {
          for (const reqCol of requestedList) {
            if (reqCol === 'latticeParaChunks') {
              if (excludeChunks) addSkipped('latticeParaChunks', 'excluded_by_granularity');
              continue;
            }
            if (!allAllowedSet.has(reqCol)) {
              const isProt = typeof deps?.isProtectedCollection === 'function'
                ? deps.isProtectedCollection(reqCol)
                : DEFAULT_SYSTEM_PROTECTED.has(reqCol);
              addSkipped(reqCol, isProt ? 'protected_or_unsearchable' : 'unknown_or_unsearchable');
            }
          }
        }
        const requestedParaChunks = hasExplicitCollections && requestedList.includes('latticeParaChunks');
        const policyProbeCols = requestedParaChunks && !excludeChunks && !candidates.includes('latticeParaDocuments')
          ? [...candidates, 'latticeParaDocuments']
          : candidates;
        const { allowedCollections: rawTargets, ownOnlySet } = await resolveReadablePolicies(db, actor, policyProbeCols);
        const rawTargetSet = new Set(rawTargets);
        const rbacDeniedCollections = [];
        for (const cand of candidates) {
          if (!rawTargetSet.has(cand)) {
            rbacDeniedCollections.push(cand);
            if (hasExplicitCollections) addSkipped(cand, 'rbac_permission_denied');
          }
        }
        const canSearchParaChunks = !excludeChunks && rawTargets.includes('latticeParaDocuments');
        if (requestedParaChunks && !excludeChunks && !rawTargets.includes('latticeParaDocuments')) {
          rbacDeniedCollections.push('latticeParaChunks');
          addSkipped('latticeParaChunks', 'rbac_permission_denied');
        }
        if (!hasExplicitCollections && rawTargets.length === 0 && rbacDeniedCollections.length > 0) {
          for (const deniedCol of rbacDeniedCollections) addSkipped(deniedCol, 'rbac_permission_denied');
        }
        let permissionDenied = (hasExplicitCollections && rbacDeniedCollections.length > 0)
          || (rawTargets.length === 0 && candidates.length > 0 && rbacDeniedCollections.length > 0);
        const targets = requestedParaChunks && !candidates.includes('latticeParaDocuments')
          ? rawTargets.filter((c) => c !== 'latticeParaDocuments')
          : rawTargets;
        const pool = [];
        const visibleParaDocMap = new Map();
        const hiddenParaDocIds = new Set();
        const docPoolEntryById = new Map();
        const isParaStatusActive = (row) => {
          const activeFlag = val(row, 'active');
          if (activeFlag === false || activeFlag === 0) return false;
          const st = val(row, 'status');
          if (st == null) return true;
          const clean = String(st).trim().toLowerCase();
          return !clean || clean === 'active';
        };
        const docScanCols = (canSearchParaChunks || (targets.includes('latticeParaDocuments') && !excludeChunks)) && !targets.includes('latticeParaDocuments')
          ? [...targets, 'latticeParaDocuments']
          : targets;
        for (const colName of docScanCols) {
          const repo = db?.getRepository?.(colName);
          if (!repo) {
            if (hasExplicitCollections && targets.includes(colName)) {
              addSkipped(colName, 'collection_unavailable');
            }
            continue;
          }
          const scanLimit = colName === 'latticeParaDocuments' ? 200 : (q ? 60 : 25);
          let rows = [];
          try {
            rows = (await runInRlsSavepoint(db, () => repo.find({ filter: { organizationId: actor.organizationId }, limit: scanLimit, sort: ['-id'] }))) || [];
          } catch (err) {
            const msg = String(err?.message || 'query_failed').slice(0, 120);
            if (err?.status === 403 || /permission|denied|rls/i.test(msg)) {
              permissionDenied = true;
              addSkipped(colName, 'rbac_permission_denied');
            } else {
              addSkipped(colName, msg);
            }
            continue;
          }
          const isOwnOnly = ownOnlySet.has(colName);
          const emitDocItems = targets.includes(colName) && !(chunksOnly && colName === 'latticeParaDocuments');
          for (const row of rows) {
            const id = val(row, 'id');
            if (colName === 'latticeParaDocuments' && (val(row, 'active') === false || !isParaStatusActive(row))) {
              if (id != null) hiddenParaDocIds.add(String(id));
              continue;
            }
            if (!isRowVisibleToActor(row, actor, isOwnOnly)) continue;
            if (colName === 'latticeParaDocuments' && id != null) {
              visibleParaDocMap.set(String(id), row);
            }
            if (!emitDocItems) continue;
            const entry = buildSearchPoolEntry(colName, row, val);
            if (colName === 'latticeParaDocuments' && id != null) {
              docPoolEntryById.set(String(id), entry);
            }
            pool.push(entry);
          }
        }
        let chunkSearched = false;
        let neuralEmbeddingVector = null;
        const canRunParaDocPgVec = !canSearchParaChunks && excludeChunks && targets.includes('latticeParaDocuments') && q;
        if (canRunParaDocPgVec) {
          const pgDocRows = await executePgVectorParaQuery(db, {
            table: 'latticeParaDocuments',
            organizationId: actor.organizationId,
            queryEmbedding: computeEmbedding(q),
            limit: 40,
          });
          const docOwnOnly = ownOnlySet.has('latticeParaDocuments');
          for (const docRow of pgDocRows) {
            if (!docRow || val(docRow, 'organizationId') !== actor.organizationId || val(docRow, 'active') === false) continue;
            if (!isParaStatusActive(docRow)) continue;
            if (!isRowVisibleToActor(docRow, actor, docOwnOnly)) continue;
            const docId = val(docRow, 'id');
            if (docId != null && !visibleParaDocMap.has(String(docId))) {
              visibleParaDocMap.set(String(docId), docRow);
            }
            const simRaw = val(docRow, 'pgVectorSim') ?? val(docRow, '_pgVectorSim');
            const simVal = simRaw != null && Number.isFinite(Number(simRaw)) ? Number(simRaw) : null;
            const existingEntry = docId != null ? docPoolEntryById.get(String(docId)) : null;
            if (existingEntry) {
              if (simVal != null) existingEntry.pgVectorSim = simVal;
            } else {
              const newEntry = buildSearchPoolEntry('latticeParaDocuments', docRow, val, simVal);
              if (docId != null) docPoolEntryById.set(String(docId), newEntry);
              pool.push(newEntry);
            }
          }
        }
        if (canSearchParaChunks) {
          const chunkRepo = db?.getRepository?.('latticeParaChunks');
          const chunkByKey = new Map();
          const addChunkRow = (row) => {
            if (!row || val(row, 'organizationId') !== actor.organizationId || val(row, 'active') === false) return;
            if (!isParaStatusActive(row)) return;
            const docId = val(row, 'documentId');
            if (docId != null && hiddenParaDocIds.has(String(docId))) return;
            const cid = val(row, 'id');
            const key = cid != null ? `id:${cid}` : `doc:${docId}:${val(row, 'chunkIndex') ?? 0}`;
            const prev = chunkByKey.get(key);
            if (!prev) {
              chunkByKey.set(key, typeof row?.toJSON === 'function' ? row.toJSON() : { ...row });
              return;
            }
            const nextSim = val(row, 'pgVectorSim') ?? val(row, '_pgVectorSim');
            if (nextSim != null && Number.isFinite(Number(nextSim))) {
              prev.pgVectorSim = Number(nextSim);
            }
          };
          if (q) {
            const paraHybrid = loadParaHybridSearch();
            const neuralEmbFn = typeof deps?.computeNeuralEmbedding === 'function'
              ? deps.computeNeuralEmbedding
              : paraHybrid?.computeNeuralEmbedding;
            let usedNeuralChunks = false;
            if (typeof neuralEmbFn === 'function') {
              try {
                const embEnv = ctx?.state?.dxosEmbeddingEnv || process.env;
                const embFetch = ctx?.state?.dxosFetchImpl || globalThis.fetch;
                const emb = await neuralEmbFn(q, { env: embEnv, fetchImpl: embFetch });
                if (emb?.engine === 'neural' && Array.isArray(emb.vector) && emb.vector.length >= 8 && emb.vector.length <= 8192) {
                  neuralEmbeddingVector = emb.vector;
                  const pgVecRows = await executePgVectorParaQuery(db, {
                    table: 'latticeParaChunks',
                    organizationId: actor.organizationId,
                    queryEmbedding: emb.vector,
                    embeddingDim: emb.vector.length,
                    limit: 40,
                  });
                  for (const r of pgVecRows) addChunkRow(r);
                  if (pgVecRows.length) chunkSearched = true;
                  usedNeuralChunks = true;
                }
              } catch {
                // Fall back to 256-dim deterministic path when neural provider is unavailable
              }
            }
            if (!usedNeuralChunks) {
              const pgDocRows = await executePgVectorParaQuery(db, {
                table: 'latticeParaDocuments',
                organizationId: actor.organizationId,
                queryEmbedding: computeEmbedding(q),
                limit: 40,
              });
              const docOwnOnly = ownOnlySet.has('latticeParaDocuments');
              for (const docRow of pgDocRows) {
                if (!docRow || val(docRow, 'organizationId') !== actor.organizationId || val(docRow, 'active') === false) continue;
                if (!isParaStatusActive(docRow)) continue;
                if (!isRowVisibleToActor(docRow, actor, docOwnOnly)) continue;
                const docId = val(docRow, 'id');
                if (docId != null && !visibleParaDocMap.has(String(docId))) {
                  visibleParaDocMap.set(String(docId), docRow);
                }
                if (!targets.includes('latticeParaDocuments')) continue;
                const simRaw = val(docRow, 'pgVectorSim') ?? val(docRow, '_pgVectorSim');
                const simVal = simRaw != null && Number.isFinite(Number(simRaw)) ? Number(simRaw) : null;
                const existingEntry = docId != null ? docPoolEntryById.get(String(docId)) : null;
                if (existingEntry) {
                  if (simVal != null) existingEntry.pgVectorSim = simVal;
                } else {
                  const newEntry = buildSearchPoolEntry('latticeParaDocuments', docRow, val, simVal);
                  if (docId != null) docPoolEntryById.set(String(docId), newEntry);
                  pool.push(newEntry);
                }
              }
            }
          }
          if (chunkRepo && typeof chunkRepo.find === 'function') {
            try {
              const chunkRows = (await runInRlsSavepoint(db, () => chunkRepo.find({
                filter: { organizationId: actor.organizationId },
                limit: q ? 120 : 40,
                sort: ['-id'],
              }))) || [];
              for (const r of chunkRows) addChunkRow(r);
              chunkSearched = true;
            } catch {
              // Non-fatal: keep document-level results if chunk scan fails
            }
          }
          const docRepo = db?.getRepository?.('latticeParaDocuments');
          if (chunkByKey.size && docRepo && typeof docRepo.find === 'function') {
            const unresolvedDocIds = [];
            for (const ch of chunkByKey.values()) {
              const docId = val(ch, 'documentId');
              if (docId != null && !visibleParaDocMap.has(String(docId)) && !hiddenParaDocIds.has(String(docId))) {
                unresolvedDocIds.push(docId);
              }
            }
            if (unresolvedDocIds.length) {
              const uniqueIds = [...new Set(unresolvedDocIds)];
              const extraDocs = (await docRepo.find({
                filter: { organizationId: actor.organizationId, id: { $in: uniqueIds } },
                limit: uniqueIds.length + 10,
              }).catch(() => [])) || [];
              const foundById = new Map();
              for (const d of extraDocs) {
                const did = val(d, 'id');
                if (did != null) foundById.set(String(did), d);
              }
              const docOwnOnly = ownOnlySet.has('latticeParaDocuments');
              for (const uid of uniqueIds) {
                const docRow = foundById.get(String(uid));
                if (!docRow || val(docRow, 'active') === false || !isParaStatusActive(docRow) || !isRowVisibleToActor(docRow, actor, docOwnOnly)) {
                  hiddenParaDocIds.add(String(uid));
                } else {
                  visibleParaDocMap.set(String(uid), docRow);
                }
              }
            }
          }
          if (chunkByKey.size) {
            const chunkPool = buildParaChunkPoolEntries([...chunkByKey.values()], {
              organizationId: actor.organizationId,
              visibleDocMap: visibleParaDocMap,
              hiddenDocIds: hiddenParaDocIds,
              ownOnly: ownOnlySet.has('latticeParaDocuments'),
              val,
            });
            pool.push(...chunkPool);
          }
        }
        const searchedCollections = chunkSearched && !targets.includes('latticeParaChunks')
          ? [...(chunksOnly ? targets.filter((c) => c !== 'latticeParaDocuments') : targets), 'latticeParaChunks']
          : (chunksOnly ? targets.filter((c) => c !== 'latticeParaDocuments') : targets);
        const items = rankHybridRecords(q, pool, { limit, neuralEmbedding: neuralEmbeddingVector });
        let memoryContext = '';
        if (args.includeMemories && db?.getRepository?.('latticeAiMemory')) {
          try {
            const recalled = await recallMemories(db, {
              organizationId: actor.organizationId,
              scopes: allowedMemScopes.length ? allowedMemScopes : (actor.isAdmin ? ['org', 'agent', 'user'] : ['org', 'user']),
              agentId: effectiveMemAgentId,
              userId: actor?.userId != null ? String(actor.userId) : undefined,
              sessionId: ctx?.state?.dxosSessionId || ctx?.state?.sessionId || undefined,
              enforceSessionOwner: !actor.isAdmin,
              query: q,
              limit: 5,
            });
            memoryContext = buildMemoryContextPrompt(recalled.memories || [], { maxChars: 1600, maxItems: 5 });
          } catch {
            memoryContext = '';
          }
        }
        return {
          organizationId: actor.organizationId,
          searchedCollections,
          permissionDenied: Boolean(permissionDenied),
          ...(rbacDeniedCollections.length && hasExplicitCollections ? { deniedCollections: [...new Set(rbacDeniedCollections)] } : {}),
          ...(skippedCollections.length ? { skippedCollections } : {}),
          ...(q ? { engine: 'hybrid-rrf' } : {}),
          count: items.length,
          items,
          ...(memoryContext ? { memoryContext } : {}),
        };
      },
    }),

    createAuditedTool({
      name: 'dxos_execute_record_action',
      adminOnly: false,
      defaultPermission: 'ASK',
      introduction: { title: 'Thực thi Hồ sơ Hệ thống', about: 'Tạo/cập nhật/trình duyệt (submit)/hủy (cancel) bản ghi nghiệp vụ & latticeCustom* đúng tổ chức và kiểm soát trường bị khóa RBAC.' },
      description: 'Create, update, submit, or cancel an allowed business or dynamic latticeCustom* record enforcing server organizationId, protected field stripping, voucher lifecycle, and field-level RBAC.',
      prepareArgs(raw) {
        const next = unwrapEnvelope(raw);
        if (!isObj(next)) return next;
        const out = { ...next };
        if (out.operation === undefined && typeof out.action === 'string' && out.action.trim()) {
          out.operation = out.action.trim();
          delete out.action;
        }
        if (out.collection === undefined && typeof out.collectionName === 'string' && out.collectionName.trim()) {
          out.collection = out.collectionName.trim();
          delete out.collectionName;
        }
        if (out.recordId === undefined && out.id != null) {
          out.recordId = out.id;
          delete out.id;
        }
        if (out.values === undefined && isObj(out.data)) {
          out.values = out.data;
          delete out.data;
        }
        if (out.cancelReason === undefined && typeof out.reason === 'string' && out.reason.trim()) {
          out.cancelReason = out.reason.trim();
          delete out.reason;
        }
        return out;
      },
      schema: {
        description: 'Validated business write or voucher lifecycle action.',
        required: ['collection', 'operation'],
        properties: {
          collection: { type: 'string', required: true, maxLength: 60, description: 'Tên collection nghiệp vụ hoặc latticeCustom* cần thao tác.' },
          operation: { type: 'string', required: true, enum: ['create', 'update', 'submit', 'cancel'], description: 'Hành động ghi dữ liệu hoặc vòng đời chứng từ (Hợp lệ: create, update, submit, cancel).' },
          recordId: { type: 'integer', description: 'ID bản ghi cần cập nhật, trình duyệt (submit) hoặc hủy (cancel).' },
          values: { type: 'object', description: 'Đối tượng chứa các cặp trường-giá trị cần tạo hoặc cập nhật (bắt buộc với create/update).' },
          cancelReason: { type: 'string', maxLength: 255, description: 'Lý do hủy chứng từ/bản ghi khi operation là cancel (tùy chọn).' },
          expectedVersion: { type: 'integer', description: 'Phiên bản expectedVersion để kiểm soát xung đột đồng thời (tùy chọn).' },
          requireApproval: { type: 'boolean', default: false, description: 'Bắt buộc đưa qua hàng chờ phê duyệt con người (HITL) trước khi thực thi.' },
        },
      },
      async run(ctx, db, actor, args) {
        const preflight = await preflightScopedRecordWrite(
          db,
          actor,
          args.collection,
          args.operation,
          { recordId: args.recordId, values: args.values },
          deps,
          ctx,
        );
        const { safeValues, existing } = preflight;
        const aiEmployee = await resolveOpAiEmployee(ctx, db, args, actor, 'dxos_execute_record_action');
        const approvedQueueId = ctx?.state?.dxosApprovedQueueId || null;
        if (!approvedQueueId) {
          const effectiveMode = await resolveEffectiveToolMode(db, {
            aiEmployee,
            toolName: 'dxos_execute_record_action',
            defaultPermission: 'ASK',
          });
          if (effectiveMode === 'OFF') {
            throw failTool('TOOL_PERMISSION_OFF', 403, 'Công cụ dxos_execute_record_action đang tắt trên hồ sơ AI này.');
          }
          if (args.requireApproval === true || effectiveMode === 'ASK') {
            const isLifecycleOp = args.operation === 'submit' || args.operation === 'cancel';
            const previewValues = isLifecycleOp
              ? {
                  status: args.operation === 'submit' ? 'submitted' : 'cancelled',
                  ...(args.operation === 'cancel' && args.cancelReason ? { cancelReason: args.cancelReason } : {}),
                }
              : safeValues;
            const diffPreview = buildDiffPreview({
              collection: args.collection,
              operation: isLifecycleOp ? 'update' : args.operation,
              recordId: args.recordId ?? null,
              existing,
              values: previewValues,
            });
            if (isLifecycleOp) diffPreview.operation = args.operation;
            const riskLevel = args.operation === 'cancel'
              ? 'high'
              : computeRiskLevel({
                  operation: args.operation,
                  values: previewValues,
                  requireApproval: args.requireApproval === true,
                  existing,
                });
            const queued = await enqueueAiApproval(db, {
              actor,
              aiEmployee,
              toolName: 'dxos_execute_record_action',
              targetCollection: args.collection,
              targetRecordId: args.recordId ?? null,
              operation: args.operation,
              proposedArgs: {
                collection: args.collection,
                operation: args.operation,
                ...(args.recordId != null ? { recordId: args.recordId } : {}),
                ...(isLifecycleOp ? {} : { values: safeValues }),
                ...(args.cancelReason ? { cancelReason: String(args.cancelReason).trim().slice(0, 255) } : {}),
                ...(args.expectedVersion != null ? { expectedVersion: args.expectedVersion } : {}),
              },
              diffPreview,
              riskLevel,
            });
            return {
              status: 'pending_approval',
              approvalId: queued.id,
              message: 'Yêu cầu đã vào hàng chờ phê duyệt con người (HITL).',
              diffPreview: queued.diffPreview,
            };
          }
        }

        return commitScopedRecordWrite(preflight, actor, args.collection, args.operation, args.recordId, ctx, db, args);
      },
    }),

    createAuditedTool({
      name: 'dxos_my_workflow_tasks',
      adminOnly: false,
      defaultPermission: 'ASK',
      introduction: { title: 'Tác vụ Quy trình Của Tôi', about: 'Đọc các manual task được giao cho chính bạn và hỗ trợ xử lý đúng thẩm quyền.' },
      description: 'List/analyze pending manual workflow tasks assigned to the current caller, or submit their own assigned task (never approves own requests or another user task).',
      prepareArgs(raw) {
        const next = unwrapEnvelope(raw);
        if (!isObj(next)) return { action: 'list' };
        const out = { ...next };
        if (out.action === undefined && typeof out.operation === 'string' && out.operation.trim()) {
          out.action = out.operation.trim();
          delete out.operation;
        }
        if (out.action === undefined || String(out.action).trim() === '') {
          out.action = 'list';
        }
        return out;
      },
      schema: {
        description: 'Personal workflow task agent operation.',
        properties: {
          action: { type: 'string', default: 'list', enum: ['list', 'analyze', 'submit'], description: 'Hành động thao tác tác vụ cá nhân (Hợp lệ: list, analyze, submit; mặc định list).' },
          taskId: { type: 'integer', description: 'ID tác vụ phê duyệt thủ công cần xem hoặc xử lý.' },
          formKey: { type: 'string', maxLength: 60, description: 'Khóa biểu mẫu (form key) của bước phê duyệt thủ công.' },
          decision: { type: 'string', maxLength: 40, description: 'Quyết định gửi khi submit tác vụ (approved, rejected, v.v.).' },
          note: { type: 'string', maxLength: 500, description: 'Ghi chú giải trình đính kèm quyết định xử lý.' },
        },
      },
      async run(ctx, db, actor, args) {
        const taskRepo = db?.getRepository?.('workflowManualTasks');
        if (!taskRepo) throw failTool('WORKFLOW_TASKS_UNAVAILABLE', 503, 'Dịch vụ workflowManualTasks chưa sẵn sàng.');
        if (args.action === 'list' || args.action === 'analyze') {
          const rows = (await taskRepo.find({ filter: { userId: actor.userId, status: 0 }, appends: ['node', 'execution'], limit: 20, sort: ['-id'] })) || [];
          return {
            userId: actor.userId,
            pendingCount: rows.length,
            tasks: rows.map((t) => ({
              taskId: val(t, 'id'),
              nodeTitle: val(val(t, 'node'), 'title') || null,
              recordCode: val(t, 'execution')?.context?.data?.code || null,
              status: val(t, 'status'),
            })),
          };
        }
        if (!args.taskId) throw failTool('TASK_ID_REQUIRED', 400, 'Cần taskId để nộp bước công việc.');
        const task = await taskRepo.findOne({ filterByTk: args.taskId, appends: ['node', 'execution'] });
        if (!task || Number(val(task, 'userId')) !== Number(actor.userId)) {
          throw failTool('TASK_NOT_ASSIGNED_TO_CALLER', 403, 'Chỉ người được giao task mới có quyền xử lý bước này.');
        }
        if (Number(val(task, 'status')) !== 0) {
          throw failTool('TASK_ALREADY_RESOLVED', 409, 'Công việc này đã được xử lý trước đó.');
        }
        const ctxData = val(task, 'execution')?.context?.data || {};
        const isRequesterOwner = (actor.employeeId != null && ctxData.requesterId != null && Number(ctxData.requesterId) === Number(actor.employeeId))
          || (actor.userId != null && (
            (ctxData.createdById != null && Number(ctxData.createdById) === Number(actor.userId))
            || (ctxData.requesterUserId != null && Number(ctxData.requesterUserId) === Number(actor.userId))
          ));
        if (isRequesterOwner) {
          throw failTool('SELF_APPROVAL_FORBIDDEN', 403, 'Không được phép tự phê duyệt hồ sơ do chính mình khởi tạo.');
        }
        const formKey = args.formKey || 'review';
        const submitValues = { result: { [formKey]: args.note ? { note: args.note, deliveryNote: args.note, vehicleNote: args.note } : {}, _: args.decision || 'approve' } };
        await invokeResourceAction(ctx, 'workflowManualTasks', 'submit', { filterByTk: args.taskId, values: submitValues });
        return { submitted: true, taskId: args.taskId, formKey, decision: args.decision || 'approve' };
      },
    }),

    createAuditedTool({
      name: 'dxos_orchestrate_enterprise_case',
      adminOnly: false,
      defaultPermission: 'ASK',
      introduction: { title: 'Điều phối Liên phòng ban 360°', about: 'Radar điểm nghẽn, gom ngữ cảnh đa phân hệ + P.A.R.A. và phối hợp tạo chuỗi hồ sơ liên thông.' },
      description: 'Cross-department enterprise agent: run org-wide operational bottleneck radar, correlate incidents/SOPs/assets/tasks, or execute a coordinated multi-record response enforcing field-level RBAC.',
      prepareArgs(raw) {
        const next = unwrapEnvelope(raw);
        if (!isObj(next)) return { mode: 'radar' };
        const out = { ...next };
        if (out.mode === undefined) {
          const alias = out.action ?? out.operation;
          if (typeof alias === 'string' && alias.trim()) {
            out.mode = alias.trim();
          } else if (out.primaryRecord || out.followUpTicket || out.paraHandoverNote) {
            out.mode = 'executeCoordinatedResponse';
          } else if (typeof out.query === 'string' && out.query.trim()) {
            out.mode = 'correlateCase';
          } else {
            out.mode = 'radar';
          }
          delete out.action;
          delete out.operation;
        }
        return out;
      },
      schema: {
        description: 'Cross-department case orchestration input.',
        properties: {
          mode: { type: 'string', default: 'radar', enum: ['radar', 'correlateCase', 'executeCoordinatedResponse'], description: 'Chế độ điều phối liên phòng ban (Hợp lệ: radar, correlateCase, executeCoordinatedResponse; mặc định radar).' },
          query: { type: 'string', maxLength: 120, description: 'Từ khóa tìm kiếm để liên kết hồ sơ sự cố/tài sản/SOP trong correlateCase.' },
          primaryRecord: { type: 'object', description: 'Optional { collection, values } primary operational or custom record.' },
          followUpTicket: { type: 'object', description: 'Optional latticeServiceTickets payload linked to the case.' },
          paraHandoverNote: { type: 'object', description: 'Optional latticeParaDocuments handover note linked to primaryRecord.' },
          dryRun: { type: 'boolean', default: false, description: 'Chạy thử nghiệm xem trước kế hoạch phối hợp mà không ghi bản ghi.' },
          requireApproval: { type: 'boolean', default: false, description: 'Bắt buộc đưa qua hàng chờ phê duyệt con người (HITL) trước khi ghi.' },
        },
      },
      async run(ctx, db, actor, args) {
        const aiEmployee = await resolveOpAiEmployee(ctx, db, args, actor, 'dxos_orchestrate_enterprise_case');
        const approvedQueueId = ctx?.state?.dxosApprovedQueueId || null;
        const effectiveMode = !approvedQueueId
          ? await resolveEffectiveToolMode(db, {
              aiEmployee,
              toolName: 'dxos_orchestrate_enterprise_case',
              defaultPermission: 'ASK',
            })
          : 'ALLOW';
        if (effectiveMode === 'OFF') {
          throw failTool('TOOL_PERMISSION_OFF', 403, 'Công cụ dxos_orchestrate_enterprise_case đang tắt trên hồ sơ AI này.');
        }

        const candidates = await resolveSearchableTargets(db, null, SEARCHABLE_COLLECTIONS, CUSTOM_COLLECTION_RE, val);
        const { allowedCollections: targets, ownOnlySet } = await resolveReadablePolicies(db, actor, candidates);
        const allowedSet = new Set(targets);

        if (args.mode === 'radar') {
          const modules = {};
          for (const colName of targets) {
            const repo = db?.getRepository?.(colName);
            if (!repo) continue;
            let rows = [];
            try {
              rows = (await runInRlsSavepoint(db, () => repo.find({ filter: { organizationId: actor.organizationId }, limit: 100 }))) || [];
            } catch {
              continue;
            }
            const isOwnOnly = ownOnlySet.has(colName);
            const visibleRows = isOwnOnly ? rows.filter((r) => isRowVisibleToActor(r, actor, true)) : rows;
            modules[colName] = summarizeModuleRows(visibleRows, val);
          }
          const taskRepo = db?.getRepository?.('workflowManualTasks');
          const pendingTasks = taskRepo ? ((await taskRepo.find({ filter: { userId: actor.userId, status: 0 }, limit: 50 })) || []) : [];
          return {
            mode: 'radar',
            organizationId: actor.organizationId,
            moduleCount: Object.keys(modules).length,
            modules,
            pendingManualTasks: pendingTasks.length,
          };
        }

        if (args.mode === 'correlateCase') {
          const q = String(args.query || '').trim().toLowerCase();
          const matchRow = (r, extraTokens = []) => {
            if (!q) return true;
            const hay = [
              val(r, 'code'), val(r, 'name'), val(r, 'title'), val(r, 'summary'),
              val(r, 'description'), val(r, 'assetEntityId'), val(r, 'warehouseZone'),
            ].filter(Boolean).join(' ').toLowerCase();
            if (hay.includes(q)) return true;
            return extraTokens.some((tok) => tok && hay.includes(tok));
          };
          const pick = async (col, extraTokens = []) => {
            if (!allowedSet.has(col)) return [];
            const repo = db?.getRepository?.(col);
            if (!repo) return [];
            let rows = [];
            try {
              rows = (await runInRlsSavepoint(db, () => repo.find({ filter: { organizationId: actor.organizationId }, limit: 25, sort: ['-id'] }))) || [];
            } catch {
              return [];
            }
            const isOwnOnly = ownOnlySet.has(col);
            return rows.filter((r) => {
              if (col === 'latticeParaDocuments') {
                if (val(r, 'active') === false) return false;
                const st = val(r, 'status');
                if (st != null && String(st).trim() !== '' && String(st).trim().toLowerCase() !== 'active') return false;
              }
              return isRowVisibleToActor(r, actor, isOwnOnly) && matchRow(r, extraTokens);
            }).slice(0, 5).map((r) => ({
              id: val(r, 'id'),
              code: val(r, 'code') || String(val(r, 'id')),
              title: val(r, 'name') || val(r, 'title') || val(r, 'code'),
              status: val(r, 'status') || val(r, 'severity') || null,
              assetEntityId: val(r, 'assetEntityId') || null,
              citation: `[${col}:${val(r, 'code') || val(r, 'id')}#${val(r, 'id')}]`,
            }));
          };
          const [assets, sops] = await Promise.all([pick('latticeAssets'), pick('latticeParaDocuments')]);
          const assetTokens = assets.flatMap((a) => {
            const parts = String(a.code || '').toLowerCase().split(/[-_\s]+/).filter((p) => p.length >= 2);
            return [String(a.code || '').toLowerCase(), ...parts];
          });
          const [incidents, tickets] = await Promise.all([
            pick('latticeIncidentCases', assetTokens),
            pick('latticeServiceTickets', assetTokens),
          ]);
          return { mode: 'correlateCase', organizationId: actor.organizationId, query: args.query || '', incidents, sops, assets, tickets };
        }

        // executeCoordinatedResponse
        if (args.dryRun) {
          return {
            dryRun: true,
            mode: 'executeCoordinatedResponse',
            organizationId: actor.organizationId,
            planned: {
              primaryCollection: args.primaryRecord?.collection || null,
              createFollowUpTicket: Boolean(args.followUpTicket),
              createParaHandoverNote: Boolean(args.paraHandoverNote),
            },
          };
        }

        let primaryPreflight = null;
        if (args.primaryRecord?.collection) {
          primaryPreflight = await preflightScopedRecordWrite(
            db,
            actor,
            args.primaryRecord.collection,
            'create',
            { values: args.primaryRecord.values || {} },
            deps,
          );
        }
        let ticketPreflight = null;
        let ticketValues = null;
        if (args.followUpTicket) {
          ticketValues = {
            serviceType: 'facilities',
            priority: 'high',
            ...args.followUpTicket,
          };
          ticketPreflight = await preflightScopedRecordWrite(
            db,
            actor,
            'latticeServiceTickets',
            'create',
            { values: ticketValues },
            deps,
          );
        }
        let paraPreflight = null;
        let noteValues = null;
        if (args.paraHandoverNote) {
          noteValues = {
            paraSpace: 'projects',
            ...args.paraHandoverNote,
          };
          paraPreflight = await preflightScopedRecordWrite(
            db,
            actor,
            'latticeParaDocuments',
            'create',
            { values: noteValues },
            deps,
          );
        }

        if (!approvedQueueId && (args.requireApproval === true || effectiveMode === 'ASK')) {
          const targetCollection = args.primaryRecord?.collection
            || (args.followUpTicket ? 'latticeServiceTickets' : 'latticeParaDocuments');
          const previewValues = {
            mode: 'executeCoordinatedResponse',
            ...(primaryPreflight ? { primaryRecord: { collection: args.primaryRecord.collection, values: primaryPreflight.safeValues } } : {}),
            ...(ticketPreflight ? { followUpTicket: ticketPreflight.safeValues } : {}),
            ...(paraPreflight ? { paraHandoverNote: paraPreflight.safeValues } : {}),
          };
          const diffPreview = buildDiffPreview({
            collection: targetCollection,
            operation: 'create',
            recordId: null,
            values: previewValues,
          });
          const queued = await enqueueAiApproval(db, {
            actor,
            aiEmployee,
            toolName: 'dxos_orchestrate_enterprise_case',
            targetCollection,
            targetRecordId: null,
            operation: 'create',
            proposedArgs: {
              mode: 'executeCoordinatedResponse',
              ...(args.primaryRecord?.collection ? { primaryRecord: { collection: args.primaryRecord.collection, values: primaryPreflight.safeValues } } : {}),
              ...(args.followUpTicket ? { followUpTicket: ticketPreflight.safeValues } : {}),
              ...(args.paraHandoverNote ? { paraHandoverNote: paraPreflight.safeValues } : {}),
            },
            diffPreview,
            riskLevel: 'high',
          });
          return {
            status: 'pending_approval',
            approvalId: queued.id,
            message: 'Yêu cầu điều phối liên phòng ban đã vào hàng chờ phê duyệt con người (HITL).',
            diffPreview: queued.diffPreview,
          };
        }

        const created = {};
        if (primaryPreflight) {
          created.primary = await commitScopedRecordWrite(
            primaryPreflight,
            actor,
            args.primaryRecord.collection,
            'create',
            null,
            ctx,
            db,
          );
        }
        if (ticketPreflight) {
          const primaryCitation = created.primary?.record ? `[${created.primary.collection}:${created.primary.record.code || created.primary.record.id}#${created.primary.record.id}]` : '';
          if (primaryCitation) {
            ticketPreflight.safeValues = {
              ...ticketPreflight.safeValues,
              description: `${args.followUpTicket.description || ''} | Liên kết: ${primaryCitation}`.trim(),
            };
          }
          created.followUpTicket = (await commitScopedRecordWrite(
            ticketPreflight,
            actor,
            'latticeServiceTickets',
            'create',
            null,
            ctx,
            db,
          )).record;
        }
        if (paraPreflight) {
          if (created.primary?.record) {
            paraPreflight.safeValues = {
              ...paraPreflight.safeValues,
              relatedCollection: created.primary.collection,
              relatedRecordId: String(created.primary.record.id),
            };
          }
          created.paraHandoverNote = (await commitScopedRecordWrite(
            paraPreflight,
            actor,
            'latticeParaDocuments',
            'create',
            null,
            ctx,
            db,
          )).record;
        }
        return { executed: true, mode: 'executeCoordinatedResponse', organizationId: actor.organizationId, created };
      },
    }),

    createAuditedTool({
      name: 'dxos_graph_impact_analysis',
      adminOnly: false,
      defaultPermission: 'ALLOW',
      introduction: { title: 'Phân tích Ảnh hưởng GraphRAG', about: 'Truy vết phả hệ latticeDataLineage và quan hệ kho lạnh - lô - đơn hàng - sự cố - ePOD có kiểm soát RBAC.' },
      description: 'Traverse organization-scoped latticeDataLineage edges and structural cold-chain relationships (assets, incidents, twin shadows, stock lots, order lines, orders, ePOD, P.A.R.A.) respecting RBAC and PII redaction.',
      prepareArgs(rawArgs) {
        const flat = unwrapEnvelope(rawArgs);
        if (!flat || typeof flat !== 'object' || Array.isArray(flat)) return flat;
        const next = { ...flat };
        if (typeof next.recordId === 'number' && Number.isInteger(next.recordId)) {
          next.recordId = String(next.recordId);
        }
        if (Array.isArray(next.recordIds)) {
          next.recordIds = next.recordIds
            .map((v) => (v == null ? '' : String(v).trim()))
            .filter(Boolean);
        }
        return next;
      },
      schema: {
        description: 'GraphRAG impact analysis parameters.',
        properties: {
          collection: { type: 'string', required: true, maxLength: 80, description: 'Starting collection name.' },
          recordId: { type: 'string', maxLength: 120, description: 'Record ID (string or integer).' },
          recordIds: {
            type: 'array',
            items: { type: 'string', description: 'Record ID or business code.' },
            description: 'Optional batch list of record IDs or codes in starting collection to analyze together.',
          },
          recordCode: { type: 'string', maxLength: 120, description: 'Optional business code or URN.' },
          maxDepth: { type: 'integer', default: 2, description: 'Traversal depth bounded 1..4.' },
          includeTelemetry: { type: 'boolean', default: false, description: 'Include recent telemetry points if readable.' },
        },
      },
      async run(_ctx, db, actor, args) {
        return analyzeGraphImpact(db, actor, args, deps);
      },
    }),

    createAuditedTool({
      name: 'dxos_alarm_action',
      adminOnly: false,
      defaultPermission: 'ASK',
      introduction: { title: 'Xử lý Cảnh báo IoT/Chuỗi lạnh', about: 'Xác nhận tiếp nhận (ack) hoặc đóng cảnh báo (clear) trong latticeIncidentCases với RBAC và HITL.' },
      description: 'Acknowledge (ack) or clear/close (clear) an active alarm in latticeIncidentCases strictly inside caller organizationId with update RBAC and HITL approval support.',
      prepareArgs(raw) {
        const next = unwrapEnvelope(raw);
        if (!isObj(next)) return next;
        const out = { ...next };
        if (out.action === undefined && typeof out.operation === 'string' && out.operation.trim()) {
          out.action = out.operation.trim();
          delete out.operation;
        }
        return out;
      },
      schema: {
        description: 'Alarm acknowledgement or clearance action.',
        properties: {
          action: { type: 'string', required: true, enum: ['ack', 'clear'], description: 'Hành động xử lý cảnh báo IoT (Hợp lệ: ack, clear).' },
          alarmId: { type: 'integer', description: 'Numeric ID of the alarm in latticeIncidentCases.' },
          alarmCode: { type: 'string', maxLength: 80, description: 'Optional alarm code (INC-... or ALM-...).' },
          assetEntityId: { type: 'string', maxLength: 140, description: 'Optional asset entity URN/ID.' },
          note: { type: 'string', maxLength: 500, description: 'Ack resolution note or closure note (clamped to 255 chars).' },
          requireApproval: { type: 'boolean', default: false, description: 'Bắt buộc đưa yêu cầu xử lý cảnh báo qua hàng chờ phê duyệt con người (HITL).' },
        },
      },
      async run(ctx, db, actor, args) {
        return executeAlarmActionTool(ctx, db, actor, args, { ...deps, resolveOpAiEmployee });
      },
    }),

    createAuditedTool({
      name: 'dxos_export_report',
      adminOnly: false,
      defaultPermission: 'ALLOW',
      introduction: { title: 'Xuất Báo cáo Dữ liệu Có Kiểm soát', about: 'Xuất tệp CSV, Excel (.xlsx) hoặc PDF kèm kiểm soát RBAC, PG RLS, ESS own-scope và che giấu trường nhạy cảm.' },
      description: 'Generate a governed CSV, XLSX, or PDF report for an authorized business or latticeCustom* collection enforcing RBAC, PG RLS, ESS own-scope, and sensitive-field redaction, returning a secure user-bound downloadUrl and Markdown preview.',
      prepareArgs(raw) {
        const next = unwrapEnvelope(raw);
        if (!isObj(next)) return next;
        const out = { ...next };
        if (out.collection === undefined && typeof out.collectionName === 'string' && out.collectionName.trim()) {
          out.collection = out.collectionName.trim();
          delete out.collectionName;
        }
        if (out.columns === undefined && out.fields !== undefined) {
          out.columns = Array.isArray(out.fields)
            ? out.fields
            : (typeof out.fields === 'string' ? out.fields.split(',').map((s) => s.trim()).filter(Boolean) : undefined);
          delete out.fields;
        }
        if (typeof out.format === 'string') {
          out.format = out.format.trim().toLowerCase();
        }
        return out;
      },
      schema: {
        description: 'Governed report export request.',
        required: ['collection'],
        properties: {
          collection: { type: 'string', required: true, maxLength: 80, description: 'Tên collection cần xuất báo cáo (latticeOrders, latticeRequests, latticeIncidentCases, latticeCustom*, ...).' },
          format: { type: 'string', default: 'csv', enum: ['csv', 'xlsx', 'pdf'], description: 'Định dạng xuất (Hợp lệ: csv, xlsx, pdf; mặc định csv).' },
          filter: { type: 'object', description: 'Bộ lọc dữ liệu hợp lệ (không chứa trường bị hạn chế theo vai trò).' },
          columns: { type: 'array', items: { type: 'string', description: 'Tên cột.' }, description: 'Danh sách cột cần xuất (tùy chọn).' },
          limit: { type: 'integer', default: 200, description: 'Số dòng tối đa cần xuất (1..5000, mặc định 200).' },
          title: { type: 'string', maxLength: 160, description: 'Tiêu đề báo cáo (tùy chọn).' },
        },
      },
      async run(ctx, db, actor, args) {
        return executeExportReportTool(ctx, db, actor, args, { ...deps, resolveOpAiEmployee });
      },
    }),
  ];
}

async function canReadLineageCollection(db, actor, val) {
  if (actor?.isAdmin) return true;
  const resourcesRepo = db?.getRepository?.('dataSourcesRolesResources');
  if (!resourcesRepo) return false;
  const rows = (await resourcesRepo.find({ filter: { name: 'latticeDataLineage', dataSourceKey: 'main' }, appends: ['actions'], limit: 50 })) || [];
  const roleSet = new Set(actor?.roleNames || []);
  const callerRows = rows.filter((r) => val(r, 'name') === 'latticeDataLineage' && roleSet.has(val(r, 'roleName')));
  if (!callerRows.length) return false;
  return callerRows.some((r) => val(r, 'usingActionsConfig') === false || (val(r, 'actions') || []).some((a) => ['view', 'list', 'get'].includes(val(a, 'name'))));
}

function redactGraphValue(value, redactTextFn, depth = 0, seen = new WeakSet()) {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    const trimmed = value.length > 2000 ? `${value.slice(0, 2000)}...` : value;
    return redactTextFn(trimmed).text;
  }
  if (depth > 8) return '[TRUNCATED]';
  if (Array.isArray(value)) {
    return value.map((item) => redactGraphValue(item, redactTextFn, depth + 1, seen));
  }
  if (typeof value === 'object') {
    if (seen.has(value)) return '[CIRCULAR]';
    seen.add(value);
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_COLLECTION_NAMES.has(k)) continue;
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactGraphValue(v, redactTextFn, depth + 1, seen);
      }
    }
    seen.delete(value);
    return out;
  }
  return redactTextFn(String(value)).text;
}

function resolveRowCode(row, fallbackId, val) {
  return String(
    val(row, 'code')
    || val(row, 'workOrderCode')
    || val(row, 'claimCode')
    || val(row, 'lotCode')
    || val(row, 'epodUid')
    || val(row, 'orderCode')
    || fallbackId
    || '',
  );
}

function buildSafeGraphNode(colName, row, depth, fallbackId, val, redactTextFn) {
  const rawId = val(row, 'id') ?? fallbackId ?? resolveRowCode(row, '', val);
  const recordId = String(rawId ?? '');
  const code = redactTextFn(resolveRowCode(row, recordId, val)).text;
  const rawTitle = String(val(row, 'name') || val(row, 'title') || val(row, 'productName') || code);
  const cleanTitle = redactTextFn(rawTitle).text;
  const rawStatus = val(row, 'status') || val(row, 'commandStatus') || null;
  const status = rawStatus != null ? redactTextFn(String(rawStatus)).text : null;
  const rawSeverity = val(row, 'severity') || null;
  const severity = rawSeverity != null ? redactTextFn(String(rawSeverity)).text : null;
  const rawAssetEntityId = val(row, 'assetEntityId') || val(row, 'entityId') || null;
  const assetEntityId = rawAssetEntityId != null ? redactTextFn(String(rawAssetEntityId)).text : null;
  const safeCitationId = redactTextFn(recordId).text;
  const node = {
    key: `${colName}:${recordId}`,
    collection: colName,
    id: rawId != null && /^\d+$/.test(String(rawId)) ? Number(rawId) : rawId,
    recordId,
    code,
    title: cleanTitle,
    status,
    ...(severity ? { severity } : {}),
    ...(assetEntityId ? { assetEntityId } : {}),
    depth,
    citation: `[${colName}:${code}#${safeCitationId}]`,
  };
  if (colName === 'latticeStockLots') {
    const rawLotCode = val(row, 'lotCode');
    const rawProductName = val(row, 'productName');
    const rawSku = val(row, 'sku');
    const rawHoldReason = val(row, 'holdReason');
    const rawWarehouseCode = val(row, 'warehouseCode');
    const rawUnit = val(row, 'unit');
    node.lotCode = rawLotCode ? redactTextFn(String(rawLotCode)).text : null;
    node.productName = rawProductName ? redactTextFn(String(rawProductName)).text : null;
    node.sku = rawSku ? redactTextFn(String(rawSku)).text : null;
    node.qtyOnHand = val(row, 'qtyOnHand') ?? null;
    node.qtyReserved = val(row, 'qtyReserved') ?? null;
    node.unit = rawUnit ? redactTextFn(String(rawUnit)).text : null;
    node.expiryDate = formatGraphDateValue(val(row, 'expiryDate'), redactTextFn);
    node.holdReason = rawHoldReason ? redactTextFn(String(rawHoldReason)).text : null;
    node.heldAt = formatGraphDateValue(val(row, 'heldAt'), redactTextFn);
    node.warehouseCode = rawWarehouseCode ? redactTextFn(String(rawWarehouseCode)).text : null;
    node.mktCelsius = val(row, 'mktCelsius') ?? null;
    node.targetTempMaxC = val(row, 'targetTempMaxC') ?? null;
  } else if (colName === 'latticeTwinShadows') {
    const rawCmdStatus = val(row, 'commandStatus');
    node.commandStatus = rawCmdStatus ? redactTextFn(String(rawCmdStatus)).text : null;
    node.lastDeltaJson = redactGraphValue(val(row, 'lastDeltaJson') || {}, redactTextFn);
  }
  return node;
}

function computeAssetMatchKeys(colName, row, orgId, val) {
  const keys = new Set();
  const id = val(row, 'id');
  const code = val(row, 'code');
  const entityId = val(row, 'entityId');
  const assetEntityId = val(row, 'assetEntityId');
  const assetId = val(row, 'assetId');
  if (entityId) keys.add(String(entityId));
  if (assetEntityId) keys.add(String(assetEntityId));
  if (colName === 'latticeAssets') {
    if (id != null) {
      keys.add(`urn:ngsi-ld:Asset:${orgId}:native:${id}`);
    }
    if (code) keys.add(String(code));
  }
  return {
    entityKeys: keys,
    assetId: colName === 'latticeAssets' ? id : assetId,
    warehouseCode: colName === 'latticeAssets' ? code : val(row, 'warehouseCode'),
    locationId: colName === 'latticeAssets' ? val(row, 'locationId') : val(row, 'warehouseLocationId'),
  };
}

function rowMatchesAsset(row, assetInfo, orgId, val) {
  const rowEntity = val(row, 'assetEntityId') || val(row, 'entityId');
  const rowAssetId = val(row, 'assetId');
  const rowWarehouseCode = val(row, 'warehouseCode');
  const rowLocId = val(row, 'warehouseLocationId') ?? val(row, 'locationId');
  if (rowEntity && assetInfo.entityKeys.has(String(rowEntity))) return true;
  if (assetInfo.assetId != null && rowAssetId != null && Number(rowAssetId) === Number(assetInfo.assetId)) return true;
  if (rowEntity && assetInfo.assetId != null && String(rowEntity) === `urn:ngsi-ld:Asset:${orgId}:native:${assetInfo.assetId}`) return true;
  if (assetInfo.warehouseCode && rowWarehouseCode && String(rowWarehouseCode) === String(assetInfo.warehouseCode)) return true;
  if (assetInfo.locationId != null && rowLocId != null && Number(rowLocId) === Number(assetInfo.locationId)) return true;
  return false;
}

async function analyzeGraphImpact(db, actor, args, deps) {
  const { val, failTool, resolveReadablePolicies, isRowVisibleToActor, SYSTEM_PROTECTED_COLLECTIONS, redactPiiText, CUSTOM_COLLECTION_RE } = deps;
  const customColRe = CUSTOM_COLLECTION_RE || /^latticeCustom[A-Z][A-Za-z0-9]{1,40}$/;
  const redactTextFn = typeof redactPiiText === 'function' ? redactPiiText : defaultRedactPiiText;
  const protectedSet = SYSTEM_PROTECTED_COLLECTIONS || DEFAULT_SYSTEM_PROTECTED;
  const collection = String(args.collection || '').trim();
  if (!IDENTIFIER_RE.test(collection) || FORBIDDEN_COLLECTION_NAMES.has(collection)) {
    throw failTool('GRAPH_COLLECTION_INVALID', 400, 'Tên collection không hợp lệ.');
  }
  if (protectedSet.has(collection)) {
    throw failTool('COLLECTION_FORBIDDEN', 403, `Không được phép truy vấn phân tích trên bảng hệ thống "${collection}".`);
  }
  const rawRecordId = args.recordId != null ? String(args.recordId).trim() : '';
  const rawRecordCode = args.recordCode != null ? String(args.recordCode).trim() : '';
  const rawRecordIds = Array.isArray(args.recordIds)
    ? [...new Set(args.recordIds.map((v) => String(v ?? '').trim()).filter(Boolean))].slice(0, 25)
    : [];
  if (!rawRecordId && !rawRecordCode && rawRecordIds.length === 0) {
    throw failTool('GRAPH_TARGET_REQUIRED', 400, 'Cần cung cấp recordId, recordIds hoặc recordCode để phân tích ảnh hưởng.');
  }

  const maxDepth = Math.max(1, Math.min(MAX_GRAPH_DEPTH, Math.floor(Number(args.maxDepth) || 2)));
  const canReadLineage = await canReadLineageCollection(db, actor, val);
  const lineageRepo = canReadLineage ? db?.getRepository?.('latticeDataLineage') : null;
  const orgLineageRows = lineageRepo && typeof lineageRepo.find === 'function'
    ? ((await lineageRepo.find({ filter: { organizationId: actor.organizationId }, limit: 500 })) || []).filter((r) => val(r, 'organizationId') === actor.organizationId)
    : [];

  const discoveredCustomCols = new Set();
  const maybeAddCustomCol = (name) => {
    const clean = String(name || '').trim();
    if (
      clean
      && customColRe.test(clean)
      && !protectedSet.has(clean)
      && !FORBIDDEN_COLLECTION_NAMES.has(clean)
    ) {
      discoveredCustomCols.add(clean);
    }
  };
  for (const edge of orgLineageRows) {
    maybeAddCustomCol(val(edge, 'sourceCollection'));
    maybeAddCustomCol(val(edge, 'targetCollection'));
  }
  try {
    if (typeof db?.getCollections === 'function') {
      const cols = db.getCollections();
      const iter = cols instanceof Map ? cols.keys() : (Array.isArray(cols) ? cols : Object.keys(cols || {}));
      for (const c of iter) {
        maybeAddCustomCol(typeof c === 'string' ? c : (val(c, 'name') || c?.name));
      }
    }
  } catch {}
  try {
    const colsRepo = db?.getRepository?.('collections');
    if (colsRepo && typeof colsRepo.find === 'function') {
      const colRows = (await colsRepo.find({ limit: 250 })) || [];
      for (const row of colRows) maybeAddCustomCol(val(row, 'name'));
    }
  } catch {}

  const probeCols = [...new Set([
    collection,
    ...GRAPH_COLLECTIONS,
    ...discoveredCustomCols,
    ...(args.includeTelemetry ? ['latticeTelemetryPoints'] : []),
  ])];
  const { allowedCollections, ownOnlySet } = await resolveReadablePolicies(db, actor, probeCols);
  const allowedSet = new Set(allowedCollections);
  if (!allowedSet.has(collection)) {
    throw failTool('RBAC_READ_DENIED', 403, `Vai trò hiện tại không có quyền xem "${collection}".`);
  }

  const rowCache = new Map();
  const orderVisibilityCache = new Map();
  const fetchedCache = new Map();

  async function findOneByFilter(repo, filter) {
    if (!repo) return null;
    if (typeof repo.findOne === 'function') {
      return (await repo.findOne({ filter })) || null;
    }
    if (typeof repo.find === 'function') {
      const rows = (await repo.find({ filter, limit: 1 })) || [];
      return rows[0] || null;
    }
    return null;
  }

  async function fetchRawRecord(colName, idStr, codeStr) {
    const repo = db?.getRepository?.(colName);
    if (!repo) return null;

    if (idStr && POSITIVE_INT_RE.test(idStr) && Number.isSafeInteger(Number(idStr))) {
      const numId = Number(idStr);
      const hit = typeof repo.findOne === 'function'
        ? await repo.findOne({ filterByTk: numId })
        : await findOneByFilter(repo, { id: numId, organizationId: actor.organizationId });
      if (hit) return hit;
    }

    if (codeStr) {
      if (colName === 'latticeAssets') {
        const urnMatch = ASSET_URN_RE.exec(codeStr);
        if (urnMatch) {
          if (urnMatch[1] !== actor.organizationId) {
            return { organizationId: urnMatch[1], _crossOrgUrn: true };
          }
          const urnId = Number(urnMatch[2]);
          if (Number.isSafeInteger(urnId) && urnId > 0) {
            const urnHit = typeof repo.findOne === 'function'
              ? await repo.findOne({ filterByTk: urnId })
              : await findOneByFilter(repo, { id: urnId, organizationId: actor.organizationId });
            if (urnHit) return urnHit;
          }
        }
      }
      const codeFields = COLLECTION_CODE_FIELDS[colName] || ['code', 'workOrderCode', 'claimCode'];
      for (const field of codeFields) {
        try {
          const hit = await runInRlsSavepoint(db, () => findOneByFilter(repo, { organizationId: actor.organizationId, [field]: codeStr }));
          if (hit) return hit;
        } catch {
          // Skip field if not present in a custom or mock schema
        }
      }
    }
    return null;
  }

  async function isParentOrderVisibleForLine(lineRow) {
    if (!ownOnlySet.has('latticeOrders')) return true;
    const orderId = val(lineRow, 'orderId');
    const orderCode = val(lineRow, 'orderCode');
    const idKey = orderId != null ? `id:${orderId}` : null;
    const codeKey = orderCode ? `code:${orderCode}` : null;
    if (idKey && orderVisibilityCache.has(idKey)) return orderVisibilityCache.get(idKey);
    if (codeKey && orderVisibilityCache.has(codeKey)) return orderVisibilityCache.get(codeKey);
    if (orderId == null && !orderCode) return false;

    const visibleOrders = await loadOrgRows('latticeOrders');
    const inLoaded = visibleOrders.find((o) => (
      (orderId != null && Number(val(o, 'id')) === Number(orderId))
      || (orderCode && String(val(o, 'code')) === String(orderCode))
    ));
    if (inLoaded) {
      if (idKey) orderVisibilityCache.set(idKey, true);
      if (codeKey) orderVisibilityCache.set(codeKey, true);
      return true;
    }

    const probe = await fetchRawRecord('latticeOrders', orderId != null ? String(orderId) : '', orderCode ? String(orderCode) : '');
    const visible = Boolean(
      probe
      && !probe._crossOrgUrn
      && val(probe, 'organizationId') === actor.organizationId
      && isRowVisibleToActor(probe, actor, true),
    );
    if (idKey) orderVisibilityCache.set(idKey, visible);
    if (codeKey) orderVisibilityCache.set(codeKey, visible);
    return visible;
  }

  async function isRecordVisibleToActor(colName, row) {
    if (!row || row._crossOrgUrn || val(row, 'organizationId') !== actor.organizationId) return false;
    if (!isRowVisibleToActor(row, actor, ownOnlySet.has(colName))) return false;
    if (colName === 'latticeOrderLines' && ownOnlySet.has('latticeOrders')) {
      return isParentOrderVisibleForLine(row);
    }
    return true;
  }

  async function loadOrgRows(colName) {
    if (!allowedSet.has(colName)) return [];
    if (rowCache.has(colName)) return rowCache.get(colName);
    const repo = db?.getRepository?.(colName);
    if (!repo || typeof repo.find !== 'function') {
      rowCache.set(colName, []);
      return [];
    }
    const raw = (await repo.find({ filter: { organizationId: actor.organizationId }, limit: 300, sort: ['-id'] })) || [];
    const isOwn = ownOnlySet.has(colName);
    const prelim = raw.filter((r) => val(r, 'organizationId') === actor.organizationId && isRowVisibleToActor(r, actor, isOwn));
    let visible = prelim;
    if (colName === 'latticeOrderLines' && ownOnlySet.has('latticeOrders')) {
      visible = [];
      for (const line of prelim) {
        if (await isParentOrderVisibleForLine(line)) visible.push(line);
      }
    }
    rowCache.set(colName, visible);
    return visible;
  }

  async function findRowAcrossOrg(colName, recordIdStr, codeStr = '') {
    const rows = await loadOrgRows(colName);
    return rows.find((r) => {
      if (recordIdStr && String(val(r, 'id')) === recordIdStr) return true;
      if (codeStr) {
        if (colName === 'latticeAssets' && val(r, 'id') != null && codeStr === `urn:ngsi-ld:Asset:${actor.organizationId}:native:${val(r, 'id')}`) {
          return true;
        }
        for (const key of ['code', 'lotCode', 'epodUid', 'orderCode', 'entityId', 'assetEntityId']) {
          if (val(r, key) != null && String(val(r, key)) === codeStr) return true;
        }
      }
      return false;
    }) || null;
  }

  async function fetchOrgScopedRecord(colName, rawIdInput, rawCodeInput = '', { throwOnForbidden = false } = {}) {
    if (!allowedSet.has(colName)) return null;
    const idStr = rawIdInput != null ? String(rawIdInput).trim() : '';
    const codeStr = rawCodeInput != null ? String(rawCodeInput).trim() : '';
    const numericId = POSITIVE_INT_RE.test(idStr) && Number.isSafeInteger(Number(idStr)) ? idStr : '';
    const lookupCode = codeStr || (!numericId ? idStr : '');
    if (!numericId && !lookupCode) return null;

    const cacheKey = `${colName}|${numericId}|${lookupCode}`;
    if (!throwOnForbidden && fetchedCache.has(cacheKey)) {
      return fetchedCache.get(cacheKey);
    }

    const probe = await fetchRawRecord(colName, numericId, lookupCode);
    if (!probe) {
      if (!throwOnForbidden) fetchedCache.set(cacheKey, null);
      return null;
    }
    if (probe._crossOrgUrn || val(probe, 'organizationId') !== actor.organizationId) {
      if (throwOnForbidden) {
        throw failTool('RECORD_NOT_FOUND_OR_FORBIDDEN', 403, 'Không được phép phân tích bản ghi thuộc tổ chức khác.');
      }
      fetchedCache.set(cacheKey, null);
      return null;
    }
    if (!(await isRecordVisibleToActor(colName, probe))) {
      if (throwOnForbidden) {
        throw failTool('RECORD_NOT_FOUND_OR_FORBIDDEN', 403, 'Bạn không có quyền truy cập bản ghi này.');
      }
      fetchedCache.set(cacheKey, null);
      return null;
    }
    fetchedCache.set(cacheKey, probe);
    return probe;
  }

  async function findOrFetchOrgRecord(colName, idVal, codeVal = '') {
    const idStr = idVal != null ? String(idVal).trim() : '';
    const codeStr = codeVal != null ? String(codeVal).trim() : '';
    if (!idStr && !codeStr) return null;
    const local = await findRowAcrossOrg(colName, idStr, codeStr);
    if (local) return local;
    return fetchOrgScopedRecord(colName, idStr, codeStr);
  }

  const unresolvedRefs = [];
  const unresolvedSeen = new Set();
  const addUnresolvedRef = (from, targetCol, refVal, relationType, reason = 'not_found_or_inaccessible') => {
    const cleanRef = refVal != null ? redactTextFn(String(refVal)).text : '';
    if (!cleanRef) return;
    const key = `${from}|${targetCol}|${cleanRef}|${relationType}`;
    if (unresolvedSeen.has(key)) return;
    unresolvedSeen.add(key);
    unresolvedRefs.push({
      from,
      collection: targetCol,
      ref: cleanRef,
      relationType,
      reason,
    });
  };

  // Verify root targets strictly inside actor.organizationId (supporting single or batch recordIds[])
  const batchTargetSpecs = [];
  if (rawRecordId || rawRecordCode) {
    batchTargetSpecs.push({ idInput: rawRecordId, codeInput: rawRecordCode });
  }
  for (const rid of rawRecordIds) {
    if (rid !== rawRecordId && rid !== rawRecordCode) {
      batchTargetSpecs.push({ idInput: rid, codeInput: '' });
    }
  }
  const isSingleTargetMode = batchTargetSpecs.length === 1 && rawRecordIds.length === 0;
  const resolvedRootNodes = [];
  const visitedNodes = new Map();
  const edgesMap = new Map();
  const queue = [];
  let forbiddenEncountered = null;

  for (const specTarget of batchTargetSpecs) {
    const effectiveNumericId = POSITIVE_INT_RE.test(specTarget.idInput) && Number.isSafeInteger(Number(specTarget.idInput))
      ? specTarget.idInput
      : '';
    const effectiveCode = specTarget.codeInput || (!effectiveNumericId ? specTarget.idInput : '');
    let candidateRow = await findRowAcrossOrg(collection, specTarget.idInput, effectiveCode);
    if (!candidateRow) {
      try {
        candidateRow = await fetchOrgScopedRecord(collection, effectiveNumericId, effectiveCode, { throwOnForbidden: true });
      } catch (err) {
        if (isSingleTargetMode) throw err;
        forbiddenEncountered = err;
        addUnresolvedRef('root_batch', collection, specTarget.idInput || specTarget.codeInput, 'root', 'forbidden_or_cross_org');
        continue;
      }
    }
    if (!candidateRow) {
      if (isSingleTargetMode) {
        throw failTool('GRAPH_ROOT_NOT_FOUND', 404, `Không tìm thấy bản ghi mục tiêu trong "${collection}" thuộc tổ chức.`);
      }
      addUnresolvedRef('root_batch', collection, specTarget.idInput || specTarget.codeInput, 'root', 'not_found_or_inaccessible');
      continue;
    }
    const rNode = buildSafeGraphNode(collection, candidateRow, 0, specTarget.idInput || specTarget.codeInput, val, redactTextFn);
    if (!visitedNodes.has(rNode.key)) {
      visitedNodes.set(rNode.key, rNode);
      resolvedRootNodes.push(rNode);
      queue.push({ collection, recordId: rNode.recordId, row: candidateRow, depth: 0 });
    }
  }
  if (!resolvedRootNodes.length) {
    if (forbiddenEncountered) throw forbiddenEncountered;
    throw failTool('GRAPH_ROOT_NOT_FOUND', 404, `Không tìm thấy bản ghi mục tiêu trong "${collection}" thuộc tổ chức.`);
  }
  const rootNode = resolvedRootNodes[0];
  let truncated = false;

  const enqueueNeighbor = async (fromKey, targetCol, targetRow, relationType, nextDepth, fallbackId = null) => {
    if (!allowedSet.has(targetCol) || !targetRow) return null;
    if (!(await isRecordVisibleToActor(targetCol, targetRow))) return null;

    const node = buildSafeGraphNode(targetCol, targetRow, nextDepth, fallbackId, val, redactTextFn);
    const edgeKey = `${fromKey}|${node.key}|${relationType}`;
    if (!edgesMap.has(edgeKey)) {
      edgesMap.set(edgeKey, {
        source: fromKey,
        target: node.key,
        relationType,
      });
    }
    if (!visitedNodes.has(node.key)) {
      if (visitedNodes.size >= MAX_GRAPH_NODES) {
        truncated = true;
        return null;
      }
      visitedNodes.set(node.key, node);
      queue.push({ collection: targetCol, recordId: node.recordId, row: targetRow, depth: nextDepth });
    }
    return node;
  };

  while (queue.length > 0 && visitedNodes.size < MAX_GRAPH_NODES) {
    const cur = queue.shift();
    if (cur.depth >= maxDepth) continue;
    const nextDepth = cur.depth + 1;
    const curKey = `${cur.collection}:${cur.recordId}`;
    const curRow = cur.row;
    const curId = val(curRow, 'id') ?? cur.recordId;
    const curCode = resolveRowCode(curRow, cur.recordId, val);
    const curEdgeTokens = new Set([cur.recordId, String(curId), curCode].filter(Boolean));

    // 1. Traverse latticeDataLineage edges strictly inside actor.organizationId & allowedSet (never fabricating stubs)
    for (const edge of orgLineageRows) {
      const srcCol = val(edge, 'sourceCollection');
      const srcId = String(val(edge, 'sourceRecordId') ?? '');
      const tgtCol = val(edge, 'targetCollection');
      const tgtId = String(val(edge, 'targetRecordId') ?? '');
      const relType = String(val(edge, 'relationType') || 'lineage');

      let neighborCol = null;
      let neighborId = null;
      if (srcCol === cur.collection && curEdgeTokens.has(srcId)) {
        neighborCol = tgtCol;
        neighborId = tgtId;
      } else if (tgtCol === cur.collection && curEdgeTokens.has(tgtId)) {
        neighborCol = srcCol;
        neighborId = srcId;
      }
      if (!neighborCol || !neighborId || !allowedSet.has(neighborCol)) continue;

      let neighborRow = await findRowAcrossOrg(neighborCol, neighborId, neighborId);
      if (!neighborRow) {
        neighborRow = await fetchOrgScopedRecord(neighborCol, neighborId, neighborId);
      }
      if (neighborRow) {
        await enqueueNeighbor(curKey, neighborCol, neighborRow, relType, nextDepth, neighborId);
      } else {
        addUnresolvedRef(curKey, neighborCol, neighborId, relType, 'not_found_or_inaccessible');
      }
    }

    // 2. Structural cold-chain relationships inside caller's organizationId
    if (cur.collection === 'latticeAssets' || cur.collection === 'latticeIncidentCases' || cur.collection === 'latticeTwinShadows') {
      const assetInfo = computeAssetMatchKeys(cur.collection, curRow, actor.organizationId, val);
      const [assets, incidents, shadows, lots, paraDocs] = await Promise.all([
        cur.collection === 'latticeAssets' ? Promise.resolve([]) : loadOrgRows('latticeAssets'),
        cur.collection === 'latticeIncidentCases' ? Promise.resolve([]) : loadOrgRows('latticeIncidentCases'),
        cur.collection === 'latticeTwinShadows' ? Promise.resolve([]) : loadOrgRows('latticeTwinShadows'),
        loadOrgRows('latticeStockLots'),
        loadOrgRows('latticeParaDocuments'),
      ]);
      let matchedAsset = false;
      for (const a of assets) {
        const aKeys = computeAssetMatchKeys('latticeAssets', a, actor.organizationId, val);
        const matchesId = assetInfo.assetId != null && Number(val(a, 'id')) === Number(assetInfo.assetId);
        const matchesUrn = [...assetInfo.entityKeys].some((k) => aKeys.entityKeys.has(k));
        if (matchesId || matchesUrn) {
          matchedAsset = true;
          await enqueueNeighbor(curKey, 'latticeAssets', a, 'belongs_to_asset', nextDepth);
        }
      }
      if (!matchedAsset && cur.collection !== 'latticeAssets' && allowedSet.has('latticeAssets')) {
        const refAssetHint = assetInfo.assetId ?? assetInfo.warehouseCode ?? [...assetInfo.entityKeys][0] ?? '';
        const fallbackAsset = await findOrFetchOrgRecord('latticeAssets', assetInfo.assetId, assetInfo.warehouseCode || [...assetInfo.entityKeys][0] || '');
        if (fallbackAsset) await enqueueNeighbor(curKey, 'latticeAssets', fallbackAsset, 'belongs_to_asset', nextDepth);
        else if (refAssetHint !== '') addUnresolvedRef(curKey, 'latticeAssets', refAssetHint, 'belongs_to_asset', 'not_found_or_inaccessible');
      }
      for (const inc of incidents) {
        if (rowMatchesAsset(inc, assetInfo, actor.organizationId, val)) {
          await enqueueNeighbor(curKey, 'latticeIncidentCases', inc, 'has_incident', nextDepth);
        }
      }
      for (const sh of shadows) {
        if (rowMatchesAsset(sh, assetInfo, actor.organizationId, val)) {
          await enqueueNeighbor(curKey, 'latticeTwinShadows', sh, 'has_twin_shadow', nextDepth);
        }
      }
      for (const lot of lots) {
        if (rowMatchesAsset(lot, assetInfo, actor.organizationId, val)) {
          await enqueueNeighbor(curKey, 'latticeStockLots', lot, 'stores_lot', nextDepth);
        }
      }
      for (const doc of paraDocs) {
        if (val(doc, 'relatedCollection') === cur.collection && [String(curId), curCode].includes(String(val(doc, 'relatedRecordId') || ''))) {
          await enqueueNeighbor(curKey, 'latticeParaDocuments', doc, 'documented_by', nextDepth);
        }
      }
    }

    if (cur.collection === 'latticeStockLots') {
      const assetInfo = computeAssetMatchKeys('latticeStockLots', curRow, actor.organizationId, val);
      const [assets, incidents, shadows, lines, orders, paraDocs] = await Promise.all([
        loadOrgRows('latticeAssets'),
        loadOrgRows('latticeIncidentCases'),
        loadOrgRows('latticeTwinShadows'),
        loadOrgRows('latticeOrderLines'),
        loadOrgRows('latticeOrders'),
        loadOrgRows('latticeParaDocuments'),
      ]);
      let matchedAsset = false;
      for (const a of assets) {
        const aKeys = computeAssetMatchKeys('latticeAssets', a, actor.organizationId, val);
        if ([...assetInfo.entityKeys].some((k) => aKeys.entityKeys.has(k))) {
          matchedAsset = true;
          await enqueueNeighbor(curKey, 'latticeAssets', a, 'stored_at_asset', nextDepth);
        }
      }
      if (!matchedAsset && allowedSet.has('latticeAssets')) {
        const refAssetHint = assetInfo.assetId ?? assetInfo.warehouseCode ?? [...assetInfo.entityKeys][0] ?? '';
        const fallbackAsset = await findOrFetchOrgRecord('latticeAssets', assetInfo.assetId, assetInfo.warehouseCode || [...assetInfo.entityKeys][0] || '');
        if (fallbackAsset) await enqueueNeighbor(curKey, 'latticeAssets', fallbackAsset, 'stored_at_asset', nextDepth);
        else if (refAssetHint !== '') addUnresolvedRef(curKey, 'latticeAssets', refAssetHint, 'stored_at_asset', 'not_found_or_inaccessible');
      }
      for (const inc of incidents) {
        if (rowMatchesAsset(inc, assetInfo, actor.organizationId, val)) {
          await enqueueNeighbor(curKey, 'latticeIncidentCases', inc, 'exposed_to_incident', nextDepth);
        }
      }
      for (const sh of shadows) {
        if (rowMatchesAsset(sh, assetInfo, actor.organizationId, val)) {
          await enqueueNeighbor(curKey, 'latticeTwinShadows', sh, 'monitored_by_twin', nextDepth);
        }
      }
      for (const line of lines) {
        const matchId = curId != null && val(line, 'lotId') != null && Number(val(line, 'lotId')) === Number(curId);
        const matchCode = curCode && val(line, 'lotCode') && String(val(line, 'lotCode')) === String(curCode);
        if (!matchId && !matchCode) continue;
        const lineNode = await enqueueNeighbor(curKey, 'latticeOrderLines', line, 'allocated_to_line', nextDepth);
        if (lineNode && allowedSet.has('latticeOrders')) {
          const parentOrd = orders.find((o) => (
            (val(line, 'orderId') != null && Number(val(o, 'id')) === Number(val(line, 'orderId')))
            || (val(line, 'orderCode') && String(val(o, 'code')) === String(val(line, 'orderCode')))
          )) || await findOrFetchOrgRecord('latticeOrders', val(line, 'orderId'), val(line, 'orderCode'));
          if (parentOrd) await enqueueNeighbor(lineNode.key, 'latticeOrders', parentOrd, 'belongs_to_order', nextDepth);
          else if (val(line, 'orderId') != null || val(line, 'orderCode')) {
            addUnresolvedRef(lineNode.key, 'latticeOrders', val(line, 'orderCode') || val(line, 'orderId'), 'belongs_to_order', 'not_found_or_inaccessible');
          }
        }
      }
      for (const doc of paraDocs) {
        if (val(doc, 'relatedCollection') === 'latticeStockLots' && [String(curId), curCode].includes(String(val(doc, 'relatedRecordId') || ''))) {
          await enqueueNeighbor(curKey, 'latticeParaDocuments', doc, 'documented_by', nextDepth);
        }
      }
    }

    if (cur.collection === 'latticeOrderLines') {
      const [orders, lots] = await Promise.all([loadOrgRows('latticeOrders'), loadOrgRows('latticeStockLots')]);
      let matchedOrder = false;
      for (const ord of orders) {
        if ((val(curRow, 'orderId') != null && Number(val(ord, 'id')) === Number(val(curRow, 'orderId')))
          || (val(curRow, 'orderCode') && String(val(ord, 'code')) === String(val(curRow, 'orderCode')))) {
          matchedOrder = true;
          await enqueueNeighbor(curKey, 'latticeOrders', ord, 'belongs_to_order', nextDepth);
        }
      }
      if (!matchedOrder && allowedSet.has('latticeOrders')) {
        const fallbackOrd = await findOrFetchOrgRecord('latticeOrders', val(curRow, 'orderId'), val(curRow, 'orderCode'));
        if (fallbackOrd) await enqueueNeighbor(curKey, 'latticeOrders', fallbackOrd, 'belongs_to_order', nextDepth);
        else if (val(curRow, 'orderId') != null || val(curRow, 'orderCode')) {
          addUnresolvedRef(curKey, 'latticeOrders', val(curRow, 'orderCode') || val(curRow, 'orderId'), 'belongs_to_order', 'not_found_or_inaccessible');
        }
      }
      let matchedLot = false;
      for (const lot of lots) {
        if ((val(curRow, 'lotId') != null && Number(val(lot, 'id')) === Number(val(curRow, 'lotId')))
          || (val(curRow, 'lotCode') && String(val(lot, 'lotCode') || val(lot, 'code')) === String(val(curRow, 'lotCode')))) {
          matchedLot = true;
          await enqueueNeighbor(curKey, 'latticeStockLots', lot, 'consumes_lot', nextDepth);
        }
      }
      if (!matchedLot && allowedSet.has('latticeStockLots')) {
        const fallbackLot = await findOrFetchOrgRecord('latticeStockLots', val(curRow, 'lotId'), val(curRow, 'lotCode'));
        if (fallbackLot) await enqueueNeighbor(curKey, 'latticeStockLots', fallbackLot, 'consumes_lot', nextDepth);
        else if (val(curRow, 'lotId') != null || val(curRow, 'lotCode')) {
          addUnresolvedRef(curKey, 'latticeStockLots', val(curRow, 'lotCode') || val(curRow, 'lotId'), 'consumes_lot', 'not_found_or_inaccessible');
        }
      }
    }

    if (cur.collection === 'latticeOrders') {
      const [lines, lots, epods, paraDocs] = await Promise.all([
        loadOrgRows('latticeOrderLines'),
        loadOrgRows('latticeStockLots'),
        loadOrgRows('latticeEpodRecords'),
        loadOrgRows('latticeParaDocuments'),
      ]);
      for (const line of lines) {
        const matchOrdId = curId != null && val(line, 'orderId') != null && Number(val(line, 'orderId')) === Number(curId);
        const matchOrdCode = curCode && val(line, 'orderCode') && String(val(line, 'orderCode')) === String(curCode);
        if (!matchOrdId && !matchOrdCode) continue;
        const lineNode = await enqueueNeighbor(curKey, 'latticeOrderLines', line, 'has_order_line', nextDepth);
        if (lineNode && allowedSet.has('latticeStockLots')) {
          const lot = lots.find((l) => (
            (val(line, 'lotId') != null && Number(val(l, 'id')) === Number(val(line, 'lotId')))
            || (val(line, 'lotCode') && String(val(l, 'lotCode') || val(l, 'code')) === String(val(line, 'lotCode')))
          )) || await findOrFetchOrgRecord('latticeStockLots', val(line, 'lotId'), val(line, 'lotCode'));
          if (lot) await enqueueNeighbor(lineNode.key, 'latticeStockLots', lot, 'consumes_lot', nextDepth);
          else if (val(line, 'lotId') != null || val(line, 'lotCode')) {
            addUnresolvedRef(lineNode.key, 'latticeStockLots', val(line, 'lotCode') || val(line, 'lotId'), 'consumes_lot', 'not_found_or_inaccessible');
          }
        }
      }
      for (const epod of epods) {
        const matchOrdId = curId != null && val(epod, 'orderId') != null && Number(val(epod, 'orderId')) === Number(curId);
        const matchOrdCode = curCode && val(epod, 'orderCode') && String(val(epod, 'orderCode')) === String(curCode);
        if (matchOrdId || matchOrdCode) await enqueueNeighbor(curKey, 'latticeEpodRecords', epod, 'delivered_by_epod', nextDepth);
      }
      for (const doc of paraDocs) {
        if (val(doc, 'relatedCollection') === 'latticeOrders' && [String(curId), curCode].includes(String(val(doc, 'relatedRecordId') || ''))) {
          await enqueueNeighbor(curKey, 'latticeParaDocuments', doc, 'documented_by', nextDepth);
        }
      }
    }

    if (cur.collection === 'latticeEpodRecords') {
      const orders = await loadOrgRows('latticeOrders');
      let matchedOrder = false;
      for (const ord of orders) {
        const matchId = val(curRow, 'orderId') != null && Number(val(ord, 'id')) === Number(val(curRow, 'orderId'));
        const matchCode = val(curRow, 'orderCode') && String(val(ord, 'code')) === String(val(curRow, 'orderCode'));
        if (matchId || matchCode) {
          matchedOrder = true;
          await enqueueNeighbor(curKey, 'latticeOrders', ord, 'epod_for_order', nextDepth);
        }
      }
      if (!matchedOrder && allowedSet.has('latticeOrders')) {
        const fallbackOrd = await findOrFetchOrgRecord('latticeOrders', val(curRow, 'orderId'), val(curRow, 'orderCode'));
        if (fallbackOrd) await enqueueNeighbor(curKey, 'latticeOrders', fallbackOrd, 'epod_for_order', nextDepth);
        else if (val(curRow, 'orderId') != null || val(curRow, 'orderCode')) {
          addUnresolvedRef(curKey, 'latticeOrders', val(curRow, 'orderCode') || val(curRow, 'orderId'), 'epod_for_order', 'not_found_or_inaccessible');
        }
      }
    }
  }

  const nodes = [...visitedNodes.values()];
  const edges = [...edgesMap.values()];
  const byCollection = {};
  let rawScore = 0;
  let incidentsCount = 0;
  let activeIncidentsCount = 0;
  let lotsCount = 0;
  let ordersCount = 0;
  let epodCount = 0;
  let twinShadowsCount = 0;
  let paraSopsCount = 0;

  for (const n of nodes) {
    byCollection[n.collection] = (byCollection[n.collection] || 0) + 1;
    if (n.collection === 'latticeIncidentCases') {
      incidentsCount += 1;
      const st = String(n.status || 'open').toLowerCase();
      if (!['closed', 'cleared', 'resolved'].includes(st)) {
        activeIncidentsCount += 1;
        const sev = String(n.severity || 'medium').toLowerCase();
        rawScore += sev === 'critical' ? 35 : sev === 'high' ? 25 : sev === 'medium' ? 15 : 8;
      }
    } else if (n.collection === 'latticeStockLots') {
      lotsCount += 1;
      rawScore += 10;
      const st = String(n.status || '').toLowerCase();
      if (['hold_mkt', 'quarantined', 'expired'].includes(st) || (n.mktCelsius != null && n.targetTempMaxC != null && n.mktCelsius > n.targetTempMaxC)) {
        rawScore += 10;
      }
    } else if (n.collection === 'latticeOrders') {
      ordersCount += 1;
      const st = String(n.status || '').toLowerCase();
      if (!['cancelled', 'completed'].includes(st)) rawScore += 12;
    } else if (n.collection === 'latticeTwinShadows') {
      twinShadowsCount += 1;
      if (['pending', 'failed', 'drift'].includes(String(n.commandStatus || '').toLowerCase())) rawScore += 10;
    } else if (n.collection === 'latticeEpodRecords') {
      epodCount += 1;
      rawScore += 5;
    } else if (n.collection === 'latticeParaDocuments') {
      paraSopsCount += 1;
    }
  }

  const impactScore = Math.min(100, rawScore);
  const impactLevel = impactScore >= 75 ? 'critical' : impactScore >= 45 ? 'high' : impactScore >= 20 ? 'medium' : 'low';

  let telemetry = [];
  if (args.includeTelemetry && allowedSet.has('latticeTelemetryPoints')) {
    const assetEntities = new Set(nodes.map((n) => n.assetEntityId).filter(Boolean));
    for (const n of nodes) {
      if (n.collection === 'latticeAssets' && n.id != null) {
        assetEntities.add(`urn:ngsi-ld:Asset:${actor.organizationId}:native:${n.id}`);
      }
    }
    const assetIds = new Set(nodes.filter((n) => n.collection === 'latticeAssets' && n.id != null).map((n) => Number(n.id)));
    const tpRows = (assetEntities.size || assetIds.size) ? await loadOrgRows('latticeTelemetryPoints') : [];
    telemetry = tpRows
      .filter((t) => (
        (val(t, 'assetEntityId') && assetEntities.has(String(val(t, 'assetEntityId'))))
        || (val(t, 'assetId') != null && assetIds.has(Number(val(t, 'assetId'))))
      ))
      .slice(0, 20)
      .map((t) => redactGraphValue({
        id: val(t, 'id'),
        assetId: val(t, 'assetId') ?? null,
        assetEntityId: val(t, 'assetEntityId') || null,
        metricName: val(t, 'metricName') || 'temperature',
        numericValue: val(t, 'numericValue') ?? null,
        unit: val(t, 'unit') || null,
        quality: val(t, 'quality') || 'good',
        observedAt: val(t, 'observedAt') || null,
      }, redactTextFn));
  }

  const summary = redactGraphValue({
    totalAffected: Math.max(0, nodes.length - resolvedRootNodes.length),
    incidentsCount,
    activeIncidentsCount,
    lotsCount,
    ordersCount,
    epodCount,
    twinShadowsCount,
    paraSopsCount,
    byCollection,
  }, redactTextFn);

  return {
    organizationId: actor.organizationId,
    root: rootNode,
    ...(Array.isArray(args.recordIds) || resolvedRootNodes.length > 1 ? { roots: resolvedRootNodes } : {}),
    maxDepth,
    maxNodes: MAX_GRAPH_NODES,
    truncated,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    impactScore,
    impactLevel,
    summary,
    citations: [...new Set(nodes.map((n) => n.citation))],
    nodes,
    edges,
    unresolvedRefs,
    ...(args.includeTelemetry ? { telemetry } : {}),
  };
}

const ALARM_OPERATOR_ROLES = new Set([
  'root',
  'admin',
  'ldx_admin',
  'ldx_director',
  'ldx_qa_manager',
  'ldx_ot_engineer',
  'ldx_warehouse',
  'ldx_dispatcher',
  'ldx_plant_ops',
]);

async function assertIncidentUpdateRbac(db, actor, { val, failTool }) {
  if (actor.isAdmin) return;
  const resourcesRepo = db?.getRepository?.('dataSourcesRolesResources');
  if (!resourcesRepo) {
    throw failTool('RBAC_POLICY_MISSING', 403, 'Chưa có kho cấu hình phân quyền RBAC cho latticeIncidentCases.');
  }
  const policies = (await resourcesRepo.find({
    filter: { name: { $in: ['latticeIncidentCases', 'latticeAssets'] }, dataSourceKey: 'main' },
    appends: ['actions'],
    limit: 100,
  })) || [];
  const roleSet = new Set(actor.roleNames || []);
  const callerPolicies = policies.filter((p) => roleSet.has(val(p, 'roleName')));
  const hasAction = (colName, actionName) => callerPolicies.some((p) => {
    if (val(p, 'name') !== colName) return false;
    if (val(p, 'usingActionsConfig') === false) return true;
    return (val(p, 'actions') || []).some((a) => {
      const act = typeof a === 'string' ? a : val(a, 'name');
      return act === actionName || act === '*' || act === '*:*';
    });
  });
  const canIncidentUpdate = hasAction('latticeIncidentCases', 'update');
  const canAssetUpdate = hasAction('latticeAssets', 'update');
  const isAlarmOperatorWithView = (actor.roleNames || []).some((r) => ALARM_OPERATOR_ROLES.has(r))
    && (hasAction('latticeIncidentCases', 'view') || hasAction('latticeIncidentCases', 'list'));
  if (!canIncidentUpdate && !canAssetUpdate && !isAlarmOperatorWithView) {
    throw failTool('RBAC_ACTION_DENIED', 403, 'Vai trò hiện tại không có quyền thao tác cảnh báo trên latticeIncidentCases hoặc latticeAssets.');
  }
}

async function executeAlarmActionTool(ctx, db, actor, args, deps) {
  const { val, failTool } = deps;
  await assertIncidentUpdateRbac(db, actor, deps);

  const repo = db?.getRepository?.('latticeIncidentCases');
  if (!repo) throw failTool('INCIDENT_REPO_UNAVAILABLE', 503, 'Kho sự cố chưa sẵn sàng.');

  const cleanCode = typeof args.alarmCode === 'string' ? args.alarmCode.trim() : '';
  const cleanEntityId = typeof args.assetEntityId === 'string' ? args.assetEntityId.trim() : '';
  if (args.alarmId == null && !cleanCode && !cleanEntityId) {
    throw failTool('ALARM_TARGET_REQUIRED', 400, 'Cần alarmId, alarmCode hoặc assetEntityId để xác định cảnh báo.');
  }

  let row = null;
  if (args.alarmId != null) {
    if (!Number.isInteger(args.alarmId) || args.alarmId <= 0) {
      throw failTool('ALARM_ID_INVALID', 400, 'alarmId phải là số nguyên dương.');
    }
    row = await repo.findOne({ filterByTk: args.alarmId });
    if (!row || val(row, 'organizationId') !== actor.organizationId) {
      throw failTool('ALARM_NOT_FOUND', 404, 'Không tìm thấy cảnh báo trong phạm vi tổ chức.');
    }
  } else if (cleanCode) {
    const rows = (await repo.find({ filter: { organizationId: actor.organizationId, code: cleanCode }, limit: 5 })) || [];
    row = rows.find((r) => val(r, 'organizationId') === actor.organizationId && val(r, 'code') === cleanCode) || null;
    if (!row) throw failTool('ALARM_NOT_FOUND', 404, 'Không tìm thấy cảnh báo theo mã trong phạm vi tổ chức.');
  } else {
    const rows = (await repo.find({ filter: { organizationId: actor.organizationId, assetEntityId: cleanEntityId }, sort: ['-id'], limit: 20 })) || [];
    const orgRows = rows.filter((r) => val(r, 'organizationId') === actor.organizationId && val(r, 'assetEntityId') === cleanEntityId);
    row = orgRows.find((r) => !['closed', 'cleared'].includes(String(val(r, 'status') || 'open').toLowerCase())) || orgRows[0] || null;
    if (!row) throw failTool('ALARM_NOT_FOUND', 404, 'Không tìm thấy cảnh báo cho thiết bị này trong phạm vi tổ chức.');
  }

  const curStatus = String(val(row, 'status') || 'open').toLowerCase();
  if (curStatus === 'closed' || curStatus === 'cleared') {
    throw failTool('ALARM_ALREADY_CLEARED', 409, 'Cảnh báo này đã được đóng trước đó.');
  }

  const alarmId = val(row, 'id');
  const actorName = String(actor.username || `user-${actor.userId}`).slice(0, 120);
  const rawNote = typeof args.note === 'string' ? args.note.trim() : '';
  const now = new Date();
  const patch = args.action === 'ack'
    ? {
        status: 'acknowledged',
        acknowledgedAt: val(row, 'acknowledgedAt') || now,
        acknowledgedBy: actorName,
        ...(rawNote ? { resolutionNote: rawNote.slice(0, 255) } : {}),
      }
    : {
        status: 'closed',
        clearedAt: now,
        clearedBy: actorName,
        closeNote: (rawNote || `Đã đóng cảnh báo bởi ${actorName}`).slice(0, 255),
      };

  const aiEmployee = typeof deps?.resolveOpAiEmployee === 'function'
    ? await deps.resolveOpAiEmployee(ctx, db, args, actor, 'dxos_alarm_action')
    : (ctx?.state?.dxosAiUsername || null);
  const approvedQueueId = ctx?.state?.dxosApprovedQueueId || null;
  if (!approvedQueueId) {
    const effectiveMode = await resolveEffectiveToolMode(db, {
      aiEmployee,
      toolName: 'dxos_alarm_action',
      defaultPermission: 'ASK',
    });
    if (effectiveMode === 'OFF') {
      throw failTool('TOOL_PERMISSION_OFF', 403, 'Công cụ dxos_alarm_action đang tắt trên hồ sơ AI này.');
    }
    if (args.requireApproval === true || effectiveMode === 'ASK') {
      const diffPreview = buildDiffPreview({
        collection: 'latticeIncidentCases',
        operation: 'update',
        recordId: alarmId,
        existing: row,
        values: patch,
      });
      const queued = await enqueueAiApproval(db, {
        actor,
        aiEmployee,
        toolName: 'dxos_alarm_action',
        targetCollection: 'latticeIncidentCases',
        targetRecordId: alarmId,
        operation: 'update',
        proposedArgs: {
          action: args.action,
          alarmId,
          ...(rawNote ? { note: rawNote.slice(0, 255) } : {}),
        },
        diffPreview,
        riskLevel: args.action === 'clear' ? 'high' : computeRiskLevel({ operation: 'update', values: patch, requireApproval: args.requireApproval === true, existing: row }),
      });
      return {
        status: 'pending_approval',
        approvalId: queued.id,
        message: 'Yêu cầu xử lý cảnh báo đã vào hàng chờ phê duyệt con người (HITL).',
        diffPreview: queued.diffPreview,
      };
    }
  }

  if (typeof row.update === 'function') {
    await row.update(patch, { context: ctx });
  } else if (typeof repo.update === 'function') {
    await repo.update({ filterByTk: alarmId, filter: { organizationId: actor.organizationId }, values: patch });
  }

  return {
    updated: true,
    action: args.action,
    alarmId,
    alarmCode: val(row, 'code') || null,
    organizationId: actor.organizationId,
    status: patch.status,
    acknowledgedBy: patch.acknowledgedBy || val(row, 'acknowledgedBy') || null,
    clearedBy: patch.clearedBy || val(row, 'clearedBy') || null,
    resolutionNote: patch.resolutionNote || val(row, 'resolutionNote') || null,
    closeNote: patch.closeNote || val(row, 'closeNote') || null,
  };
}

async function assertExportCollectionRbac(db, ctx, actor, collection, failTool, val) {
  if (actor?.isRoot || actor?.isAdmin) return true;
  if (typeof ctx?.can === 'function') {
    const allowedByAcl = ['export', 'view', 'list', 'get'].some((act) => Boolean(ctx.can({ resource: collection, action: act })));
    if (!allowedByAcl) {
      throw failTool('RBAC_ACTION_DENIED', 403, `Vai trò hiện tại không có quyền xem hoặc xuất "${collection}".`);
    }
    return true;
  }

  const roleNames = Array.isArray(actor?.roleNames) ? actor.roleNames.map((r) => String(r || '').trim()).filter(Boolean) : [];
  if (!roleNames.length) {
    throw failTool('RBAC_ACTION_DENIED', 403, `Thiếu vai trò hợp lệ để xuất "${collection}".`);
  }
  const rolesRepo = db?.getRepository?.('roles');
  if (rolesRepo) {
    let roleRows = [];
    if (typeof rolesRepo.find === 'function') {
      roleRows = (await rolesRepo.find({ filter: { name: { $in: roleNames } }, limit: 50 }).catch(() => [])) || [];
    } else if (typeof rolesRepo.findOne === 'function') {
      for (const rn of roleNames) {
        const r = await rolesRepo.findOne({ filter: { name: rn } }).catch(() => null);
        if (r) roleRows.push(r);
      }
    }
    for (const roleRow of roleRows) {
      if (val(roleRow, 'allowAll') === true) return true;
      const strategyActions = val(roleRow, 'strategy')?.actions || [];
      if (Array.isArray(strategyActions) && strategyActions.some((a) => ['export', 'view', 'list', '*', '*:*'].includes(a))) {
        return true;
      }
    }
  }

  const resRepo = db?.getRepository?.('dataSourcesRolesResources');
  if (!resRepo) {
    throw failTool('RBAC_POLICY_MISSING', 403, `Chưa có cấu hình phân quyền RBAC để xuất "${collection}".`);
  }
  let resRows = [];
  if (typeof resRepo.find === 'function') {
    resRows = (await resRepo.find({
      filter: { roleName: { $in: roleNames }, name: collection, dataSourceKey: 'main' },
      appends: ['actions'],
      limit: 50,
    }).catch(() => [])) || [];
  } else if (typeof resRepo.findOne === 'function') {
    for (const rn of roleNames) {
      const r = await resRepo.findOne({
        filter: { roleName: rn, name: collection, dataSourceKey: 'main' },
        appends: ['actions'],
      }).catch(() => null);
      if (r) resRows.push(r);
    }
  }
  const roleSet = new Set(roleNames);
  const hasGrant = resRows.some((r) => {
    if (!roleSet.has(val(r, 'roleName')) || val(r, 'name') !== collection) return false;
    if (val(r, 'usingActionsConfig') === false) return true;
    const actions = val(r, 'actions') || [];
    return Array.isArray(actions) && actions.some((a) => {
      const act = typeof a === 'string' ? a : val(a, 'name');
      return ['export', 'view', 'list', 'get', '*', '*:*'].includes(act);
    });
  });
  if (!hasGrant) {
    throw failTool('RBAC_ACTION_DENIED', 403, `Vai trò hiện tại không có quyền xem hoặc xuất "${collection}".`);
  }
  return true;
}

function collectSchemaFieldNames(db, collection, val) {
  const colObj = typeof db?.getCollection === 'function'
    ? db.getCollection(collection)
    : (db?.collections instanceof Map ? db.collections.get(collection) : db?.collections?.[collection]) || null;
  const rawFields = colObj?.fields || (typeof colObj?.getFields === 'function' ? colObj.getFields() : null);
  if (!rawFields) return null;
  const list = rawFields instanceof Map
    ? [...rawFields.entries()].map(([k, f]) => ({ k, f }))
    : Array.isArray(rawFields)
      ? rawFields.map((f) => ({ k: val(f, 'name') || f?.options?.name || (typeof f === 'string' ? f : ''), f }))
      : typeof rawFields === 'object'
        ? Object.entries(rawFields).map(([k, f]) => ({ k, f }))
        : [];
  const names = [];
  for (const { k, f } of list) {
    const name = String(val(f, 'name') || f?.options?.name || k || '').trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names.length ? names : null;
}

async function executeExportReportTool(ctx, db, actor, args, deps) {
  const { val, failTool, isProtectedCollection } = deps;
  const aiEmployee = typeof deps?.resolveOpAiEmployee === 'function'
    ? await deps.resolveOpAiEmployee(ctx, db, args, actor, 'dxos_export_report')
    : (ctx?.state?.dxosAiUsername || null);
  const effectiveMode = await resolveEffectiveToolMode(db, {
    aiEmployee,
    toolName: 'dxos_export_report',
    defaultPermission: 'ALLOW',
  });
  if (effectiveMode === 'OFF') {
    throw failTool('TOOL_PERMISSION_OFF', 403, 'Công cụ dxos_export_report đang tắt trên hồ sơ AI này.');
  }

  const collection = String(args.collection || '').trim();
  if (!collection) {
    throw failTool('EXPORT_COLLECTION_INVALID', 400, 'Cần tên collection hợp lệ để xuất báo cáo.');
  }
  if (typeof isProtectedCollection === 'function' && isProtectedCollection(collection)) {
    throw failTool('EXPORT_COLLECTION_FORBIDDEN', 403, `Không được phép xuất dữ liệu từ bảng hệ thống "${collection}".`);
  }

  const govExport = loadGovernedExportModule();
  if (!govExport || typeof govExport.executeGovernedExport !== 'function') {
    throw failTool('EXPORT_ENGINE_UNAVAILABLE', 503, 'Dịch vụ xuất báo cáo có kiểm soát chưa sẵn sàng.');
  }
  if (typeof govExport.isExportableCollection === 'function' && !govExport.isExportableCollection(collection)) {
    throw failTool('EXPORT_COLLECTION_INVALID', 400, `Collection "${collection}" không nằm trong danh sách được phép xuất báo cáo.`);
  }

  await assertExportCollectionRbac(db, ctx, actor, collection, failTool, val);

  const guardMod = require('./ai-datasource-guard');
  const roleNames = Array.isArray(actor?.roleNames) ? actor.roleNames : [];
  const allowCostMargin = Boolean(
    actor?.isRoot
    || actor?.isAdmin
    || roleNames.some((r) => guardMod.COST_MARGIN_AUTHORIZED_ROLES.has(r)),
  );
  const allowSalaryBand = Boolean(
    actor?.isRoot
    || actor?.isAdmin
    || roleNames.some((r) => guardMod.SALARY_BAND_AUTHORIZED_ROLES.has(r)),
  );

  let parsedFilter = args.filter ?? null;
  if (typeof parsedFilter === 'string') {
    const trimmed = parsedFilter.trim();
    if (!trimmed) parsedFilter = null;
    else {
      try {
        parsedFilter = JSON.parse(trimmed);
      } catch {
        throw failTool('EXPORT_FILTER_FORBIDDEN', 403, 'Bộ lọc JSON không hợp lệ.');
      }
    }
  }
  if (parsedFilter != null && guardMod.filterReferencesBlockedField(parsedFilter, {
    isRoot: Boolean(actor?.isRoot),
    allowCostMargin,
    allowSalaryBand,
  })) {
    throw failTool('EXPORT_FILTER_FORBIDDEN', 403, 'Bộ lọc chứa trường bị hạn chế theo phân quyền hiện tại.');
  }

  const extraOmitted = [];
  const isRoleBlockedExportCol = (colName) => {
    const c = String(colName || '').trim();
    if (!c) return true;
    return guardMod.isFieldBlockedForRole(c, {
      isRoot: Boolean(actor?.isRoot),
      allowCostMargin,
      allowSalaryBand,
    });
  };

  let requestedFields = Array.isArray(args.columns)
    ? args.columns.map((c) => String(c || '').trim()).filter(Boolean)
    : null;
  if (requestedFields && requestedFields.length) {
    const kept = [];
    for (const col of requestedFields) {
      if (isRoleBlockedExportCol(col)) {
        if (!extraOmitted.includes(col)) extraOmitted.push(col);
      } else if (!kept.includes(col)) {
        kept.push(col);
      }
    }
    if (!kept.length) {
      throw failTool('EXPORT_FIELDS_FORBIDDEN', 403, 'Không có cột nào được phép xuất theo phân quyền hiện tại.');
    }
    requestedFields = kept;
  } else {
    const schemaCols = collectSchemaFieldNames(db, collection, val);
    if (schemaCols && schemaCols.some(isRoleBlockedExportCol)) {
      const kept = [];
      for (const col of schemaCols) {
        if (isRoleBlockedExportCol(col)) {
          if (!extraOmitted.includes(col)) extraOmitted.push(col);
        } else {
          kept.push(col);
        }
      }
      if (kept.length) requestedFields = kept;
    }
  }

  const format = String(args.format || 'csv').trim().toLowerCase();
  const limit = Math.max(1, Math.min(5000, Number(args.limit) || 200));
  const currentRole = String(ctx?.state?.currentRole || roleNames[0] || '').trim();
  const exportCtx = {
    ...(ctx || {}),
    db,
    state: {
      ...(ctx?.state || {}),
      currentUser: ctx?.state?.currentUser || { id: actor.userId, username: actor.username },
      currentRoles: roleNames,
      currentRole,
    },
  };
  const exportParams = {
    collection,
    format,
    limit,
    ...(parsedFilter != null ? { filter: parsedFilter } : {}),
    ...(requestedFields ? { fields: requestedFields } : {}),
    ...(args.title ? { title: String(args.title).trim().slice(0, 160) } : {}),
  };

  const exported = await runInRlsSavepoint(db, () =>
    govExport.executeGovernedExport(db, exportCtx, exportParams, {
      isRoot: Boolean(actor?.isRoot),
      actor,
      fetchImpl: ctx?.state?.dxosFetchImpl,
    }),
  );

  const { token, expiresAt } = storeExportArtifact({
    buffer: exported.buffer,
    filename: exported.filename,
    mimeType: exported.mimeType,
    sha256: exported.sha256,
    userId: actor.userId,
    organizationId: exported.organizationId || actor.organizationId,
  });

  let previewRows = [];
  if (exported.rowCount > 0) {
    if (exported.format === 'csv') {
      previewRows = parseCsvPreviewRows(exported.buffer, 5);
    } else if (exported.format === 'xlsx') {
      previewRows = parseXlsxPreviewRows(exported.buffer, exported.columns, 5);
    } else if (exported.format === 'pdf') {
      const csvPreviewRes = await runInRlsSavepoint(db, () =>
        govExport.executeGovernedExport(
          db,
          exportCtx,
          { ...exportParams, format: 'csv', limit: Math.min(5, limit) },
          { isRoot: Boolean(actor?.isRoot), actor },
        ),
      ).catch(() => null);
      if (csvPreviewRes?.buffer) {
        previewRows = parseCsvPreviewRows(csvPreviewRes.buffer, 5);
      }
    }
  }

  const previewMarkdown = buildMarkdownPreview(exported.columns, previewRows, { maxRows: 5 });
  const mergedOmitted = [...new Set([...(exported.omittedColumns || []), ...extraOmitted])];

  return {
    ok: true,
    filename: exported.filename,
    format: exported.format,
    mimeType: exported.mimeType,
    rowCount: exported.rowCount,
    columns: exported.columns,
    omittedColumns: mergedOmitted,
    sha256: exported.sha256,
    expiresAt,
    downloadUrl: `/api/dxosAi:downloadExport?token=${encodeURIComponent(token)}`,
    previewMarkdown,
  };
}

module.exports = { createOperationalTools, analyzeGraphImpact };
