/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { createHash } = require('node:crypto');
const path = require('node:path');
const {
  isBusinessRoleName,
  IMMUTABLE_WRITE_FIELDS,
  SHARED_CORE_PORTAL_SLUGS,
  NATIVE_SURFACE_ACTIONS,
  collectPortalRouteSet,
  resolvePortalRoutes,
  extractGridBlockUids,
  computeLayoutSignature,
  normalizeGridState,
  computeMultiColumnGrid,
  resolvePageGrid,
  resolveBlockUidByHint,
  hydrateFlowModel,
  readModelField,
  readFlowModelMeta,
  loadCollectionFieldsMeta,
  updateGridLayout,
  placeBesideOrInsertBlock,
  recordPortalOrgOnDb,
  resolvePortalOwnerOrgFromDb,
  filterNonAdminBusinessRoles,
  propagatePortalRolesToRoutes,
  buildRbacActionsSpec,
  buildBlueprintCollectionDefaults,
  ensureCollectionFieldInterfaces,
  inferCanonicalInterfaceSpec,
  capturePageSnapshot,
  bumpSurfaceRevision,
} = require('./ai-surface-creative-tools');

const CANONICAL_BLOCK_HEADER_USES = new Set([
  'TableBlockModel',
  'CalendarBlockModel',
  'TreeBlockModel',
  'KanbanBlockModel',
  'FormBlockModel',
  'CreateFormModel',
  'EditFormModel',
  'DetailsBlockModel',
  'ListBlockModel',
  'GridCardBlockModel',
  'MarkdownBlockModel',
  'IframeBlockModel',
  'ChartBlockModel',
  'ActionPanelBlockModel',
  'MapBlockModel',
  'CommentsBlockModel',
  'RecordHistoryBlockModel',
]);

function dryRunPreview(payload, warning = 'Đây chỉ là bản xem trước (dryRun); thay đổi CHƯA được áp dụng vào hệ thống.') {
  return {
    ...payload,
    dryRun: true,
    applied: false,
    notAppliedWarning: warning,
  };
}
const { assertNoPrototypePollution } = require('./app-builder-planner');

const FIELD_INTERFACE_MAP = {
  text: { interface: 'textarea', uiType: 'string' },
  integer: { interface: 'integer', uiType: 'number' },
  float: { interface: 'number', uiType: 'number' },
  boolean: { interface: 'checkbox', uiType: 'boolean' },
  date: { interface: 'datetime', uiType: 'string' },
  datetime: { interface: 'datetime', uiType: 'string', component: 'DatePicker', componentProps: { showTime: true } },
  select: { interface: 'select', uiType: 'string' },
  enum: { interface: 'select', uiType: 'string' },
  json: { interface: 'json', uiType: 'object' },
  jsonb: { interface: 'json', uiType: 'object' },
  string: { interface: 'input', uiType: 'string' },
};

const TOOL_CUSTOM_COLLECTION_RE = /^latticeCustom[A-Z][A-Za-z0-9]{1,40}$/;
const TOOL_FORBIDDEN_FIELD_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
const TOOL_FALLBACK_ALLOWLISTED_BUSINESS_COLLECTIONS = new Set([
  'latticeRequests',
  'latticeOrders',
  'latticeOrderLines',
  'latticeServiceTickets',
  'latticeParaDocuments',
  'latticeIncidentCases',
  'latticeLocations',
  'latticeAssets',
  'latticeAgentProposals',
]);

const NATIVE_BLOCK_ALIASES = new Map([
  ['NativeTableBlock', 'table'],
  ['NativeFormBlock', 'createForm'],
  ['NativeDetailsBlock', 'details'],
  ['TableBlockModel', 'table'],
  ['CreateFormModel', 'createForm'],
  ['EditFormModel', 'editForm'],
  ['DetailsBlockModel', 'details'],
  ['FilterFormModel', 'filterForm'],
  ['KanbanBlockModel', 'kanban'],
  ['ChartBlockModel', 'chart'],
  ['CalendarBlockModel', 'calendar'],
  ['ListBlockModel', 'list'],
  ['GridCardBlockModel', 'gridCard'],
  ['MarkdownBlockModel', 'markdown'],
  ['ActionPanelBlockModel', 'actionPanel'],
  ['ActionPanelModel', 'actionPanel'],
]);

const SURFACE_TYPE_TO_MODEL = new Map([
  ['table', 'TableBlockModel'],
  ['createForm', 'CreateFormModel'],
  ['editForm', 'EditFormModel'],
  ['details', 'DetailsBlockModel'],
  ['filterForm', 'FilterFormModel'],
  ['kanban', 'KanbanBlockModel'],
  ['chart', 'ChartBlockModel'],
  ['calendar', 'CalendarBlockModel'],
  ['list', 'ListBlockModel'],
  ['gridCard', 'GridCardBlockModel'],
  ['markdown', 'MarkdownBlockModel'],
  ['actionPanel', 'ActionPanelBlockModel'],
]);

const RESOURCE_REQUIRED_SURFACE_TYPES = new Set([
  'table', 'createForm', 'editForm', 'details', 'filterForm', 'kanban', 'chart', 'calendar', 'list', 'gridCard',
]);

const SAFE_KPI_COLLECTION_RE = /^[a-zA-Z0-9_]{1,64}$/;

function firstNonBlank(...vals) {
  for (const v of vals) {
    if (v === null || v === undefined) continue;
    const s = String(v).trim();
    if (s) return s;
  }
  return '';
}

function isValidKpiMetricItem(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const label = typeof item.label === 'string' ? item.label.trim() : '';
  const col = typeof item.collection === 'string' ? item.collection.trim() : String(item.collection || '').trim();
  return Boolean(label) && SAFE_KPI_COLLECTION_RE.test(col);
}

function hasExplicitKpiMetrics(raw) {
  if (raw === undefined || raw === null) return false;
  let parsed = raw;
  if (!Array.isArray(parsed)) {
    if (typeof raw !== 'string') return false;
    const trimmed = raw.trim();
    if (!trimmed) return false;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return false;
    }
  }
  return Array.isArray(parsed) && parsed.some(isValidKpiMetricItem);
}

function resolveBlockSurfaceInfo(rawUse) {
  const clean = String(rawUse || '').trim();
  if (!clean || clean.startsWith('Dxos')) return null;
  const serviceType = NATIVE_BLOCK_ALIASES.get(clean) || (SURFACE_TYPE_TO_MODEL.has(clean) ? clean : null);
  if (!serviceType) return null;
  return {
    serviceType,
    modelUse: SURFACE_TYPE_TO_MODEL.get(serviceType),
    requiresResource: RESOURCE_REQUIRED_SURFACE_TYPES.has(serviceType),
  };
}

function buildCollectionKpiMetricsJson(collectionName, title = '') {
  const cleanCol = String(collectionName || '').trim();
  if (!cleanCol || !SAFE_KPI_COLLECTION_RE.test(cleanCol)) return null;
  const cleanTitle = String(title || '').replace(/\s*\[[A-Z]+\]\s*$/, '').trim() || cleanCol;
  return JSON.stringify([
    { label: `Tổng ${cleanTitle}`, collection: cleanCol, color: '#1677ff' },
    { label: 'Bản ghi Nháp', collection: cleanCol, filter: { status: 'draft' }, color: '#6366f1' },
    { label: 'Đang xử lý', collection: cleanCol, filter: { status: { $ne: 'closed' } }, color: '#10b981' },
  ]);
}

function isNonJoiValidationObj(v) {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v) && typeof v.type !== 'string');
}

function cleanInMemoryFieldValidations(db, collectionName) {
  const colInst = db?.getCollection?.(collectionName);
  if (colInst?.fields && typeof colInst.fields.values === 'function') {
    for (const memField of colInst.fields.values()) {
      if (isNonJoiValidationObj(memField?.options?.validation)) {
        delete memField.options.validation;
      }
    }
  }
}

function loadCrossPluginForTools(pkgName, dirSlug, relPath) {
  const inDist = __dirname.includes(`${path.sep}dist${path.sep}`);
  const candidates = inDist
    ? [`${pkgName}/dist/server/${relPath}`, `${pkgName}/src/server/${relPath}`, `../../../${dirSlug}/dist/server/${relPath}`, `../../../${dirSlug}/src/server/${relPath}`]
    : [`${pkgName}/src/server/${relPath}`, `../../../${dirSlug}/src/server/${relPath}`, `${pkgName}/dist/server/${relPath}`, `../../../${dirSlug}/dist/server/${relPath}`];
  for (const modPath of candidates) {
    try {
      return require(modPath);
    } catch (err) {
      const direct = err?.code === 'MODULE_NOT_FOUND'
        && (!Array.isArray(err.requireStack) || err.requireStack.length === 0 || err.requireStack[0] === __filename);
      if (!direct) throw err;
    }
  }
  return null;
}

function loadRichSchemaForTools() {
  return loadCrossPluginForTools('@latticedx/plugin-dxos-studio', 'plugin-dxos-studio', 'rich-schema');
}

function loadPgRlsForTools() {
  return loadCrossPluginForTools('@latticedx/plugin-lattice-foundation', 'plugin-lattice-foundation', 'pg-rls');
}

async function withOptionalSystemRls(db, pgRls, fn) {
  if (
    pgRls
    && typeof pgRls.canUsePgRlsSession === 'function'
    && pgRls.canUsePgRlsSession(db)
    && !pgRls.getActiveRlsContext?.()?.transaction
    && typeof pgRls.withSystemRlsBypass === 'function'
  ) {
    return pgRls.withSystemRlsBypass(db, fn);
  }
  return fn(null);
}

async function attachSchemaCollectionRls(db, collectionName) {
  let attached = false;
  if (typeof db?.attachLatticeRlsPolicy === 'function') {
    try {
      const res = await db.attachLatticeRlsPolicy(collectionName);
      if (res?.applied !== false) attached = true;
    } catch {
      // Fallback to pg-rls below
    }
  }
  if (!attached) {
    const pgRls = loadPgRlsForTools();
    if (typeof pgRls?.attachRlsPolicyToTable === 'function' && db?.sequelize) {
      try {
        const rlsRes = await withOptionalSystemRls(db, pgRls, (transaction) => (
          pgRls.attachRlsPolicyToTable(db, collectionName, { ...(transaction ? { transaction } : {}) })
        ));
        if (rlsRes?.applied) attached = true;
      } catch {
        // Non-fatal in mock test harnesses without physical SQL tables
      }
    }
  }
  return attached;
}

function buildSafePgIndexName(colLower, suffix) {
  const raw = `idx_${colLower}_${suffix}`;
  if (raw.length <= 63) return raw;
  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 8);
  const maxBase = Math.max(8, 63 - 4 - suffix.length - 1 - 8 - 1);
  return `idx_${colLower.slice(0, maxBase)}_${hash}_${suffix}`;
}

function hasProtectedCollectionMatch(protectedCollections, name) {
  if (!protectedCollections) return false;
  if (typeof protectedCollections === 'function') return Boolean(protectedCollections(name));
  const raw = String(name || '').trim();
  if (!raw) return false;
  if (protectedCollections.has?.(raw)) return true;
  const low = raw.toLowerCase();
  for (const item of protectedCollections) {
    if (String(item).toLowerCase() === low) return true;
  }
  return false;
}

function buildFieldDefinition(rawField, failTool, FIELD_NAME_RE, protectedCollections = null, sourceCollection = null) {
  assertNoPrototypePollution(rawField, 'field');
  const fname = String(rawField?.name || '').trim();
  if (!FIELD_NAME_RE.test(fname) || TOOL_FORBIDDEN_FIELD_NAMES.has(fname)) {
    throw failTool('FIELD_NAME_INVALID', 400, `Tên trường "${fname}" không hợp lệ.`);
  }
  const richSchema = loadRichSchemaForTools();
  const allowlisted = richSchema?.DEFAULT_ALLOWLISTED_BUSINESS_COLLECTIONS instanceof Set
    ? new Set([...TOOL_FALLBACK_ALLOWLISTED_BUSINESS_COLLECTIONS, ...richSchema.DEFAULT_ALLOWLISTED_BUSINESS_COLLECTIONS])
    : TOOL_FALLBACK_ALLOWLISTED_BUSINESS_COLLECTIONS;
  const rawType = String(rawField?.type || 'string').trim();
  const titleStr = String(rawField?.title || rawField?.label || fname).trim();

  if (rawType === 'belongsTo') {
    const target = String(rawField?.target || rawField?.targetCollection || '').trim();
    if (hasProtectedCollectionMatch(protectedCollections, target)) {
      throw failTool('SYSTEM_COLLECTION_FORBIDDEN', 403, `Không được phép trỏ quan hệ belongsTo vào bảng hệ thống "${target}".`);
    }
    if (!target || !/^[a-zA-Z][a-zA-Z0-9_]{1,60}$/.test(target)) {
      throw failTool('RELATION_TARGET_FORBIDDEN', 403, `Bảng đích quan hệ belongsTo "${target || '(empty)'}" không hợp lệ hoặc bị bảo vệ.`);
    }
    const foreignKey = String(rawField?.foreignKey || `${fname}Id`).trim();
    const targetKey = String(rawField?.targetKey || 'id').trim();
    if (!FIELD_NAME_RE.test(foreignKey) || !FIELD_NAME_RE.test(targetKey)) {
      throw failTool('FIELD_NAME_INVALID', 400, `foreignKey/targetKey không hợp lệ cho trường "${fname}".`);
    }
    const hasValidationInput = (rawField?.validation !== undefined && rawField.validation !== null)
      || rawField?.required === true
      || rawField?.unique === true;
    let validation;
    if (hasValidationInput) {
      if (typeof richSchema?.sanitizeFieldValidation !== 'function') {
        throw failTool('RICH_SCHEMA_UNAVAILABLE', 503, 'Module rich-schema chưa sẵn sàng.');
      }
      validation = richSchema.sanitizeFieldValidation({ ...rawField, name: fname, type: 'belongsTo' });
    }
    return {
      name: fname,
      type: 'belongsTo',
      interface: 'obo',
      target,
      foreignKey,
      targetKey,
      ...(validation?.required ? { allowNull: false, required: true } : {}),
      uiSchema: {
        type: 'object',
        title: titleStr,
        'x-component': 'AssociationField',
        ...(validation ? { 'x-validation': validation } : {}),
      },
    };
  }

  if (rawType === 'hasMany' || rawType === 'hasOne') {
    const target = String(rawField?.target || rawField?.targetCollection || '').trim();
    if (hasProtectedCollectionMatch(protectedCollections, target)) {
      throw failTool('SYSTEM_COLLECTION_FORBIDDEN', 403, `Không được phép trỏ quan hệ ${rawType} vào bảng hệ thống "${target}".`);
    }
    if (rawType === 'hasOne') {
      if (!target || (!TOOL_CUSTOM_COLLECTION_RE.test(target) && !allowlisted.has(target))) {
        throw failTool('RELATION_TARGET_FORBIDDEN', 403, `Bảng đích quan hệ hasOne "${target || '(empty)'}" không hợp lệ hoặc bị bảo vệ.`);
      }
    } else if (!target || !/^[a-zA-Z][a-zA-Z0-9_]{1,60}$/.test(target)) {
      throw failTool('RELATION_TARGET_FORBIDDEN', 403, `Bảng đích quan hệ hasMany "${target || '(empty)'}" không hợp lệ hoặc bị bảo vệ.`);
    }
    const foreignKey = String(rawField?.foreignKey || `${fname}Id`).trim();
    const sourceKey = String(rawField?.sourceKey || 'id').trim();
    if (!FIELD_NAME_RE.test(foreignKey) || !FIELD_NAME_RE.test(sourceKey)) {
      throw failTool('FIELD_NAME_INVALID', 400, `foreignKey/sourceKey không hợp lệ cho trường "${fname}".`);
    }
    return {
      name: fname,
      type: rawType,
      interface: rawType === 'hasOne' ? 'oho' : 'o2m',
      target,
      foreignKey,
      sourceKey,
      uiSchema: {
        type: rawType === 'hasOne' ? 'object' : 'array',
        title: titleStr,
        'x-component': 'AssociationField',
      },
    };
  }

  if (rawType === 'belongsToMany') {
    const target = String(rawField?.target || rawField?.targetCollection || '').trim();
    if (hasProtectedCollectionMatch(protectedCollections, target)) {
      throw failTool('SYSTEM_COLLECTION_FORBIDDEN', 403, `Không được phép trỏ quan hệ belongsToMany vào bảng hệ thống "${target}".`);
    }
    if (!target || (!TOOL_CUSTOM_COLLECTION_RE.test(target) && !allowlisted.has(target))) {
      throw failTool('RELATION_TARGET_FORBIDDEN', 403, `Bảng đích quan hệ belongsToMany "${target || '(empty)'}" không hợp lệ hoặc bị bảo vệ.`);
    }
    if (typeof richSchema?.resolveThroughCollectionName !== 'function') {
      throw failTool('RICH_SCHEMA_UNAVAILABLE', 503, 'Module rich-schema chưa sẵn sàng.');
    }
    const { through, foreignKey, otherKey } = richSchema.resolveThroughCollectionName(
      sourceCollection || 'latticeCustomEntity',
      { ...rawField, name: fname, target },
      { isProtectedCollection: (n) => hasProtectedCollectionMatch(protectedCollections, n) },
    );
    const sourceKey = String(rawField?.sourceKey || 'id').trim();
    const targetKey = String(rawField?.targetKey || 'id').trim();
    if (!FIELD_NAME_RE.test(sourceKey) || !FIELD_NAME_RE.test(targetKey)) {
      throw failTool('FIELD_NAME_INVALID', 400, `sourceKey/targetKey không hợp lệ cho trường "${fname}".`);
    }
    return {
      name: fname,
      type: 'belongsToMany',
      interface: 'm2m',
      target,
      through,
      foreignKey,
      otherKey,
      sourceKey,
      targetKey,
      uiSchema: {
        type: 'array',
        title: titleStr,
        'x-component': 'AssociationField',
      },
    };
  }

  if (rawType === 'formula') {
    if (typeof richSchema?.validateFormulaExpression !== 'function' || typeof richSchema?.sanitizeFieldValidation !== 'function') {
      throw failTool('FORMULA_ENGINE_UNAVAILABLE', 503, 'Bộ phân tích công thức Rich Schema chưa sẵn sàng (fail-closed).');
    }
    const rawExpr = rawField?.formulaExpression ?? rawField?.formula ?? rawField?.options?.formulaExpression ?? rawField?.options?.formula;
    const expr = typeof rawExpr === 'string' ? rawExpr.trim() : '';
    const check = richSchema.validateFormulaExpression(expr, { selfFieldName: fname, throwOnError: true });
    const allowedReturns = richSchema.ALLOWED_FORMULA_RETURN_TYPES || new Set(['float', 'integer', 'string', 'boolean']);
    const requestedReturn = rawField?.formulaReturnType ? String(rawField.formulaReturnType).trim() : '';
    if (requestedReturn && !allowedReturns.has(requestedReturn)) {
      throw failTool('INVALID_FORMULA_RETURN_TYPE', 400, `formulaReturnType "${requestedReturn}" không hợp lệ.`);
    }
    const formulaReturnType = requestedReturn || (allowedReturns.has(check?.inferredReturnType) ? check.inferredReturnType : 'float');
    const validation = richSchema.sanitizeFieldValidation({ ...rawField, name: fname, type: 'formula', formulaReturnType });
    const uiType = formulaReturnType === 'boolean' ? 'boolean' : (formulaReturnType === 'string' ? 'string' : 'number');
    const comp = formulaReturnType === 'boolean' ? 'Checkbox' : (formulaReturnType === 'string' ? 'Input' : 'InputNumber');
    return {
      name: fname,
      type: formulaReturnType,
      interface: 'formula',
      readOnly: true,
      formula: expr,
      formulaExpression: expr,
      formulaReturnType,
      options: {
        formula: expr,
        formulaExpression: expr,
        formulaReturnType,
        readOnly: true,
      },
      uiSchema: {
        type: uiType,
        title: titleStr,
        'x-component': comp,
        'x-read-pretty': true,
        readOnly: true,
        'x-formula': expr,
        ...(validation ? { 'x-validation': validation } : {}),
      },
    };
  }

  const ftype = Object.prototype.hasOwnProperty.call(FIELD_INTERFACE_MAP, rawType) ? rawType : 'string';
  const meta = FIELD_INTERFACE_MAP[ftype];
  const rawEnumList = Array.isArray(rawField?.enumValues)
    ? rawField.enumValues
    : (Array.isArray(rawField?.enum) ? rawField.enum : []);
  const enumValues = rawEnumList
    .map((v) => (v && typeof v === 'object' ? String(v.value ?? v.label ?? '').trim() : String(v ?? '').trim()))
    .filter(Boolean);
  const resolvedType = (ftype === 'select' || ftype === 'enum') ? 'string' : (ftype === 'jsonb' ? 'json' : ftype);

  let validation;
  const hasValidationInput = (rawField?.validation !== undefined && rawField.validation !== null)
    || rawField?.required === true
    || rawField?.unique === true;
  if (hasValidationInput) {
    if (rawField?.validation?.pattern != null && typeof richSchema?.validateSafeRegexPattern !== 'function') {
      throw failTool('REGEX_ENGINE_UNAVAILABLE', 503, 'Bộ kiểm tra regex Thompson NFA chưa sẵn sàng (fail-closed).');
    }
    if (typeof richSchema?.sanitizeFieldValidation !== 'function') {
      throw failTool('RICH_SCHEMA_UNAVAILABLE', 503, 'Module rich-schema chưa sẵn sàng.');
    }
    validation = richSchema.sanitizeFieldValidation({
      ...rawField,
      name: fname,
      type: resolvedType,
      ...(enumValues.length ? { enumValues } : {}),
    });
  }
  const finalEnums = enumValues.length ? enumValues : (Array.isArray(validation?.enum) ? validation.enum.map(String) : []);
  const opts = {
    ...(rawField?.indexed ? { index: true } : {}),
  };

  return {
    name: fname,
    type: resolvedType,
    interface: (ftype === 'select' || ftype === 'enum' || (!enumValues.length && validation?.enum?.length)) ? 'select' : meta.interface,
    ...(rawField?.defaultValue !== undefined ? { defaultValue: rawField.defaultValue } : {}),
    ...(validation?.required ? { allowNull: false, required: true } : {}),
    ...(rawField?.indexed ? { index: true } : {}),
    ...(finalEnums.length ? { enum: finalEnums } : {}),
    ...(Object.keys(opts).length ? { options: opts } : {}),
    uiSchema: {
      type: meta.uiType,
      title: titleStr,
      ...(meta.component ? { 'x-component': meta.component } : {}),
      ...(meta.componentProps ? { 'x-component-props': meta.componentProps } : {}),
      ...(validation ? { 'x-validation': validation } : {}),
      ...((ftype === 'select' || ftype === 'enum' || (!enumValues.length && validation?.enum?.length)) && finalEnums.length
        ? { enum: finalEnums.map((v) => ({ value: v, label: v })) }
        : {}),
    },
  };
}

function createSchemaBuilderTools(deps) {
  const {
    val, failTool, safeGetResource, invokeResourceAction, createAuditedTool,
    SYSTEM_PROTECTED_COLLECTIONS, isProtectedCollection, CUSTOM_COLLECTION_RE, FIELD_NAME_RE, SLUG_RE, ALLOWED_BLOCK_MODELS,
  } = deps;
  const isProtected = (name) => (typeof isProtectedCollection === 'function'
    ? isProtectedCollection(name)
    : hasProtectedCollectionMatch(SYSTEM_PROTECTED_COLLECTIONS, name));
  const hasRes = (ctx, name) => (typeof safeGetResource === 'function' ? safeGetResource(ctx, name) : null);
  const hasDistinctFlowSurfaceAction = (ctx, actionName) => {
    const rawRes = hasRes(ctx, 'flowSurfaces');
    const res = (rawRes && typeof rawRes === 'object')
      ? rawRes
      : ctx?.app?.resourceManager?.getResource?.('flowSurfaces');
    const actions = res?.actions;
    if (!actions) return false;
    if (actions instanceof Map || typeof actions.has === 'function') {
      try {
        return Boolean(actions.has(actionName) && typeof actions.get(actionName)?.handler === 'function');
      } catch {
        return false;
      }
    }
    if (typeof actions[actionName] === 'function') return true;
    if (typeof actions.get === 'function') {
      try {
        const probe = actions.get('__dxos_probe_nonexistent__');
        if (probe != null) return false;
        return typeof actions.get(actionName)?.handler === 'function';
      } catch {
        return false;
      }
    }
    return false;
  };

  return [
    createAuditedTool({
      name: 'dxos_inspect_architecture',
      adminOnly: true,
      defaultPermission: 'ALLOW',
      introduction: { title: 'Inspect Kiến trúc LatticeDX', about: 'Đọc portals, pages, blocks, collections, workflows, roles và AI profiles đang chạy.' },
      description: 'Inspect live LatticeDX portals, desktop pages, collections, active workflows, roles, and customizable AI employee profiles (Admin only).',
      schema: {
        description: 'Optional portal filter for detailed layout inspection.',
        properties: {
          portalSlug: { type: 'string', description: 'Optional portal slug such as services or logistics.', maxLength: 40 },
          pageTitle: { type: 'string', description: 'Optional page title within the focused portal.', maxLength: 100 },
        },
      },
      async run(_ctx, db, actor, args) {
        const safeFind = async (repoName, filter = {}, limit = 100) => {
          const repo = db?.getRepository?.(repoName);
          return repo ? (await repo.find({ filter, limit })) || [] : [];
        };
        const [layouts, routes, cols, wfs, roles, profiles] = await Promise.all([
          safeFind('uiLayouts', {}, 200),
          safeFind('desktopRoutes', {}, 5000),
          safeFind('collections', {}, 500),
          safeFind('workflows', { current: true }, 200),
          safeFind('roles', {}, 200),
          safeFind('latticeAiProfiles', {}, 200),
        ]);
        const portals = layouts.filter((l) => String(val(l, 'uid') || '').startsWith('ldx-portal-')).map((l) => ({
          uid: val(l, 'uid'), title: val(l, 'title') || val(l, 'name'), routePath: val(l, 'routePath') || null,
        }));
        let focused = {};
        if (args.portalSlug && SLUG_RE.test(args.portalSlug)) {
          const resolved = await resolvePageGrid(db, args.portalSlug, args.pageTitle || null, val);
          const pageMissed = Boolean(args.pageTitle && !resolved.matchedRequestedTitle);
          const gridUids = !pageMissed && resolved.grid ? extractGridBlockUids(resolved.grid).ordered : [];
          const gridSubModels = readModelField(resolved.grid, 'subModels');
          const subMap = new Map((Array.isArray(gridSubModels?.items) ? gridSubModels.items : []).map((m) => [readModelField(m, 'uid'), m]));
          const blocks = [];
          if (!pageMissed && resolved.flowModelsRepo) {
            for (const uid of gridUids) {
              const model = await hydrateFlowModel(resolved.flowModelsRepo, uid, subMap);
              const meta = readFlowModelMeta(model, uid);
              blocks.push({
                uid: meta.uid,
                use: meta.use,
                title: meta.title,
                collection: meta.collection,
                dataSourceKey: meta.dataSourceKey,
              });
            }
          }
          focused = {
            focusedPortal: args.portalSlug,
            targetPageTitle: pageMissed ? null : (val(resolved.pageRoute, 'title') || null),
            requestedPageTitle: resolved.requestedPageTitle || null,
            matchedRequestedTitle: resolved.matchedRequestedTitle,
            ...(pageMissed ? { pageNotFound: true } : {}),
            availablePages: resolved.availablePages || [],
            tabSchemaUid: pageMissed ? null : resolved.tabSchemaUid,
            gridUid: pageMissed ? null : (readModelField(resolved.grid, 'uid') || null),
            blockUids: gridUids,
            blocks,
          };
        }
        return {
          inspectedBy: actor.username,
          portalCount: portals.length,
          portals,
          pageCount: routes.filter((r) => ['page', 'flowPage'].includes(val(r, 'type'))).length,
          businessCollections: cols.map((c) => val(c, 'name')).filter((n) => String(n || '').startsWith('lattice')),
          activeWorkflows: wfs.map((w) => ({ id: val(w, 'id'), title: val(w, 'title'), type: val(w, 'type'), enabled: val(w, 'enabled') })),
          roleNames: roles.map((r) => val(r, 'name')),
          aiProfileCount: profiles.length,
          ...focused,
        };
      },
    }),

    createAuditedTool({
      name: 'dxos_compose_page_blocks',
      adminOnly: true,
      defaultPermission: 'ASK',
      introduction: { title: 'Dựng & Chỉnh Sâu Block DX-OS + Native', about: 'Inspect, dựng trang đa block, chèn block chuẩn/DX-OS vào trang đang mở, chia lưới nhiều cột, cấu hình cột/nút/luật liên kết và gỡ block.' },
      description: 'Inspect, build multi-block portal pages, add inline DX-OS or native flowSurfaces blocks onto existing page grids, set multi-column grid layouts, configure deep block fields/actions/rules, reorder, or remove blocks (Admin only; supports dryRun).',
      schema: {
        description: 'Full lifecycle page & block builder command (v3 with deep flowSurfaces + multi-column grid).',
        properties: {
          action: { type: 'string', default: 'addBlock', enum: ['addBlock', 'listBlocks', 'composePageBlueprint', 'renamePage', 'updateBlock', 'reorderBlocks', 'setGridLayout', 'configureNativeBlock', 'removeBlock'], description: 'Operation to inspect, compose, rename, add, update, reorder, configure, or remove blocks/pages on a portal.' },
          portalSlug: { type: 'string', required: true, maxLength: 40, description: 'Target portal slug (e.g., services, cold-qa).' },
          pageTitle: { type: 'string', maxLength: 100, description: 'Target page title (for listBlocks, addBlock, composePageBlueprint, renamePage, setGridLayout).' },
          newPageTitle: { type: 'string', maxLength: 100, description: 'New page title when action is renamePage (falls back to title).' },
          createIfMissing: { type: 'boolean', default: false, description: 'When true on addBlock with pageTitle, creates the page if it does not yet exist.' },
          groupTitle: { type: 'string', maxLength: 80, description: 'Menu group title for composePageBlueprint.' },
          blockUid: { type: 'string', maxLength: 80, description: 'Target block UID for updateBlock, configureNativeBlock, or removeBlock.' },
          blockUse: { type: 'string', enum: ALLOWED_BLOCK_MODELS, description: 'Block model class or formal flowSurfaces block key (table, kanban, chart, filterForm, etc.) for addBlock.' },
          title: { type: 'string', maxLength: 100, description: 'Block or page title.' },
          description: { type: 'string', maxLength: 500, description: 'Optional card description for updateBlock on native v2 blocks.' },
          collection: { type: 'string', maxLength: 60, description: 'Collection name for native table/form/kanban/chart blocks.' },
          fields: { type: 'array', items: { type: 'string' }, description: 'Field names for inline addBlock.' },
          tableFields: { type: 'array', items: { type: 'string' }, description: 'Field names for TableBlockModel in composePageBlueprint.' },
          includeTable: { type: 'boolean', default: true, description: 'Include a native TableBlockModel in composePageBlueprint (set false to build a pure DX-OS block page without creating a dummy table).' },
          includeCreateForm: { type: 'boolean', default: false, description: 'Include Native createForm block in composePageBlueprint.' },
          dxosBlocks: { type: 'array', items: { type: 'object' }, description: 'Array of { blockUse, title, config } DX-OS blocks to attach in composePageBlueprint.' },
          orderedBlockUids: { type: 'array', items: { type: 'string' }, description: 'Ordered array of block UIDs for reorderBlocks.' },
          placeBesideBlockUid: { type: 'string', maxLength: 80, description: 'Optional existing block UID (or title hint) to share a [12, 12] 2-column row on addBlock.' },
          placeBesideTitle: { type: 'string', maxLength: 100, description: 'Optional block title hint to place side-by-side on addBlock.' },
          placeAfterBlockUid: { type: 'string', maxLength: 80, description: 'Optional existing block UID to insert directly below on addBlock.' },
          placeBelowTitle: { type: 'string', maxLength: 100, description: 'Optional block title hint to insert directly below on addBlock.' },
          position: { type: 'string', enum: ['top', 'bottom'], description: 'Optional vertical insertion position on addBlock.' },
          rowsLayout: { type: 'array', items: { type: 'object' }, description: 'Multi-column row layout array for setGridLayout, e.g. [{ cols: [{ uid: "blockUidA", span: 12 }, { uid: "blockUidB", span: 12 }] }] (24-col grid; also accepts [[uidA, uidB]] or { uids, span }).' },
          surfaceAction: { type: 'string', enum: NATIVE_SURFACE_ACTIONS, description: 'Deep flowSurfaces action for configureNativeBlock.' },
          surfacePayload: { type: 'object', description: 'Payload for flowSurfaces action on configureNativeBlock.' },
          config: { type: 'object', description: 'Object overriding block config props.' },
          configJson: { type: 'string', maxLength: 4000, description: 'Optional JSON string overriding block config props.' },
          roleNames: { type: 'array', items: { type: 'string' }, description: 'Optional ldx_* roles to grant onto created page routes.' },
          dryRun: { type: 'boolean', default: false, description: 'When true, previews the block/page mutation without persisting changes.' },
        },
      },
      async run(ctx, db, actor, args) {
        if (!SLUG_RE.test(args.portalSlug)) throw failTool('PORTAL_SLUG_INVALID', 400, 'Slug portal không hợp lệ.');
        const action = args.action || 'addBlock';
        let parsedConfig = args.config && typeof args.config === 'object' ? { ...args.config } : {};
        if (args.configJson) {
          try { parsedConfig = { ...parsedConfig, ...JSON.parse(args.configJson) }; }
          catch { throw failTool('CONFIG_JSON_INVALID', 400, 'configJson không phải JSON hợp lệ.'); }
        }

        if (action === 'listBlocks') {
          const { flowModelsRepo, pageRoute, tabSchemaUid, grid, requestedPageTitle, matchedRequestedTitle, availablePages } = await resolvePageGrid(db, args.portalSlug, args.pageTitle, val);
          if (args.pageTitle && !matchedRequestedTitle) {
            return {
              portalSlug: args.portalSlug,
              pageTitle: null,
              requestedPageTitle: requestedPageTitle || String(args.pageTitle).trim(),
              matchedRequestedTitle: false,
              pageNotFound: true,
              availablePages: availablePages || [],
              blocks: [],
            };
          }
          if (!grid) {
            return {
              portalSlug: args.portalSlug,
              pageTitle: val(pageRoute, 'title') || null,
              matchedRequestedTitle,
              availablePages: availablePages || [],
              blocks: [],
            };
          }
          const { ordered, layout } = extractGridBlockUids(grid);
          const gridSubModels = readModelField(grid, 'subModels');
          const subMap = new Map((Array.isArray(gridSubModels?.items) ? gridSubModels.items : []).map((m) => [readModelField(m, 'uid'), m]));
          const blocks = [];
          for (const uid of ordered) {
            const model = await hydrateFlowModel(flowModelsRepo, uid, subMap);
            blocks.push(readFlowModelMeta(model, uid));
          }
          return {
            portalSlug: args.portalSlug,
            pageTitle: val(pageRoute, 'title') || null,
            matchedRequestedTitle,
            availablePages: availablePages || [],
            tabSchemaUid,
            gridUid: readModelField(grid, 'uid'),
            rows: layout.rows || {},
            sizes: layout.sizes || {},
            rowOrder: layout.rowOrder || [],
            blocks,
          };
        }

        if (action === 'renamePage') {
          const targetNewTitle = firstNonBlank(args.newPageTitle, args.title);
          if (!targetNewTitle) throw failTool('NEW_PAGE_TITLE_REQUIRED', 400, 'Cần newPageTitle hoặc title mới để đổi tên trang.');
          const resolved = await resolvePageGrid(db, args.portalSlug, args.pageTitle, val);
          if (args.pageTitle && !resolved.matchedRequestedTitle) {
            const availTitles = (resolved.availablePages || []).map((p) => p.title).filter(Boolean);
            throw Object.assign(
              failTool('PAGE_NOT_FOUND', 404, `Không tìm thấy trang "${args.pageTitle}" trên portal "${args.portalSlug}". Các trang hiện có: ${availTitles.join(', ') || 'không có'}.`),
              { availablePages: resolved.availablePages || [] },
            );
          }
          if (!resolved.pageRoute) {
            throw Object.assign(
              failTool('PAGE_NOT_FOUND', 404, `Portal "${args.portalSlug}" chưa có trang nào để đổi tên.`),
              { availablePages: resolved.availablePages || [] },
            );
          }
          const oldPageTitle = val(resolved.pageRoute, 'title') || null;
          const pageRouteId = val(resolved.pageRoute, 'id');
          if (args.dryRun) {
            return dryRunPreview({ action, portalSlug: args.portalSlug, routeId: pageRouteId, oldPageTitle, newPageTitle: targetNewTitle });
          }
          const routesRepo = db?.getRepository?.('desktopRoutes');
          if (typeof resolved.pageRoute.update === 'function') {
            await resolved.pageRoute.update({ title: targetNewTitle });
          } else if (routesRepo && pageRouteId != null && typeof routesRepo.update === 'function') {
            await routesRepo.update({ filter: { id: pageRouteId }, values: { title: targetNewTitle } });
          }
          const childTabs = (resolved.portalRoutes || []).filter(
            (r) => String(val(r, 'parentId')) === String(pageRouteId) && val(r, 'type') === 'tabs',
          );
          if (childTabs.length === 1) {
            const tabRoute = childTabs[0];
            const tabTitle = val(tabRoute, 'title');
            if (!tabTitle || tabTitle === oldPageTitle) {
              if (typeof tabRoute.update === 'function') {
                await tabRoute.update({ title: targetNewTitle });
              } else if (routesRepo && val(tabRoute, 'id') != null && typeof routesRepo.update === 'function') {
                await routesRepo.update({ filter: { id: val(tabRoute, 'id') }, values: { title: targetNewTitle } });
              }
            }
          }
          bumpSurfaceRevision(args.portalSlug, {
            organizationId: actor.organizationId,
            pageTitle: targetNewTitle,
            gridUid: resolved.grid?.uid || null,
            tabUid: resolved.tabSchemaUid || null,
            scopes: ['routes', 'portals'],
            message: `AI đã đổi tên trang "${oldPageTitle || ''}" thành "${targetNewTitle}"`,
          });
          return {
            applied: true,
            action,
            portalSlug: args.portalSlug,
            routeId: pageRouteId ?? null,
            oldPageTitle,
            newPageTitle: targetNewTitle,
          };
        }

        if (action === 'updateBlock') {
          if (!args.blockUid) throw failTool('BLOCK_UID_REQUIRED', 400, 'Cần blockUid để cập nhật block.');
          const flowModelsRepo = db?.getRepository?.('flowModels');
          const model = await hydrateFlowModel(flowModelsRepo, args.blockUid, new Map());
          if (!model) throw failTool('BLOCK_NOT_FOUND', 404, `Không tìm thấy block "${args.blockUid}".`);
          const meta = readFlowModelMeta(model, args.blockUid);
          const parentGridUid = readModelField(model, 'parentId') || null;
          let preservedGridBefore = null;
          let parentGridModel = null;
          if (parentGridUid && flowModelsRepo) {
            parentGridModel = await hydrateFlowModel(flowModelsRepo, parentGridUid, new Map()).catch(() => null);
            if (parentGridModel) {
              const infoBefore = extractGridBlockUids(parentGridModel);
              if (infoBefore.ordered.length) {
                preservedGridBefore = {
                  rows: JSON.parse(JSON.stringify(infoBefore.layout?.rows || {})),
                  sizes: JSON.parse(JSON.stringify(infoBefore.layout?.sizes || {})),
                  rowOrder: [...(infoBefore.layout?.rowOrder || [])],
                };
              }
            }
          }
          const ensureParentGridPreserved = async () => {
            if (!preservedGridBefore || !parentGridUid || !flowModelsRepo) return;
            const afterGrid = await hydrateFlowModel(flowModelsRepo, parentGridUid, new Map()).catch(() => null);
            if (!afterGrid) return;
            const afterInfo = extractGridBlockUids(afterGrid);
            const changed = JSON.stringify(afterInfo.layout?.rows || {}) !== JSON.stringify(preservedGridBefore.rows)
              || JSON.stringify(afterInfo.layout?.sizes || {}) !== JSON.stringify(preservedGridBefore.sizes)
              || JSON.stringify(afterInfo.layout?.rowOrder || []) !== JSON.stringify(preservedGridBefore.rowOrder);
            if (changed) {
              await updateGridLayout(flowModelsRepo, afterGrid, preservedGridBefore);
            }
          };
          const isCanonicalNativeBlock = CANONICAL_BLOCK_HEADER_USES.has(meta.use)
            || (!String(meta.use || '').startsWith('Dxos') && Boolean(resolveBlockSurfaceInfo(meta.use)));

          if (isCanonicalNativeBlock) {
            const prevTitleDesc = meta.stepParams?.cardSettings?.titleDescription && typeof meta.stepParams.cardSettings.titleDescription === 'object'
              ? meta.stepParams.cardSettings.titleDescription
              : {};
            const reqTitle = firstNonBlank(args.title, parsedConfig.title);
            const existingTitle = firstNonBlank(
              prevTitleDesc.title,
              meta.title,
              meta.props?.title,
              meta.decoratorProps?.title,
            );
            const cfgTitle = firstNonBlank(parsedConfig.cardSettings?.titleDescription?.title);
            const resolvedTitle = reqTitle || cfgTitle || existingTitle;
            const hasDescArg = args.description !== undefined;
            const hasDescCfg = parsedConfig.description !== undefined;
            const nextTitleDescription = {
              ...prevTitleDesc,
              ...(parsedConfig.cardSettings?.titleDescription && typeof parsedConfig.cardSettings.titleDescription === 'object'
                ? parsedConfig.cardSettings.titleDescription
                : {}),
              ...(resolvedTitle ? { title: resolvedTitle } : {}),
              ...(hasDescArg ? { description: String(args.description) } : (hasDescCfg ? { description: String(parsedConfig.description) } : {})),
            };
            const nextCardSettings = {
              ...(meta.stepParams?.cardSettings || {}),
              ...(parsedConfig.cardSettings && typeof parsedConfig.cardSettings === 'object' ? parsedConfig.cardSettings : {}),
              titleDescription: nextTitleDescription,
            };
            const cleanProps = { ...meta.props, ...parsedConfig };
            delete cleanProps.title;
            delete cleanProps.displayTitle;
            delete cleanProps.description;
            delete cleanProps.cardSettings;
            let cleanDecoratorProps;
            if (meta.decoratorProps && typeof meta.decoratorProps === 'object') {
              cleanDecoratorProps = { ...meta.decoratorProps };
              delete cleanDecoratorProps.title;
              delete cleanDecoratorProps.description;
            }
            const nextStepParams = {
              ...meta.stepParams,
              cardSettings: nextCardSettings,
            };
            const buildPlainUpsertRecord = (extraFields) => {
              const rec = {
                uid: readModelField(model, 'uid') || args.blockUid,
                use: readModelField(model, 'use') || meta.use,
                ...extraFields,
              };
              for (const k of ['parentId', 'subKey', 'subType', 'sortIndex', 'flowRegistry']) {
                const v = readModelField(model, k);
                if (v !== undefined) rec[k] = v;
              }
              return rec;
            };

            if (args.dryRun) {
              return dryRunPreview({
                action,
                blockUid: args.blockUid,
                use: meta.use,
                beforeTitle: meta.title,
                afterTitle: nextTitleDescription.title || null,
                beforeProps: meta.props,
                afterProps: cleanProps,
                stepParams: nextStepParams,
              });
            }
            await capturePageSnapshot(db, { portalSlug: args.portalSlug, pageTitle: args.pageTitle, note: `Before updateBlock ${args.blockUid}`, createdByUsername: actor.username, organizationId: actor.organizationId }, val);
            if (hasDistinctFlowSurfaceAction(ctx, 'updateSettings')) {
              await invokeResourceAction(ctx, 'flowSurfaces', 'updateSettings', {
                values: {
                  target: { uid: args.blockUid },
                  stepParams: { cardSettings: nextCardSettings },
                },
              });
            } else if (typeof flowModelsRepo.updateSingleNode === 'function') {
              await flowModelsRepo.updateSingleNode({
                uid: args.blockUid,
                props: cleanProps,
                ...(cleanDecoratorProps ? { decoratorProps: cleanDecoratorProps } : {}),
                stepParams: nextStepParams,
              });
            } else if (typeof flowModelsRepo.upsertModel === 'function') {
              await flowModelsRepo.upsertModel(buildPlainUpsertRecord({
                props: cleanProps,
                ...(cleanDecoratorProps ? { decoratorProps: cleanDecoratorProps } : {}),
                stepParams: nextStepParams,
              }));
            }
            await ensureParentGridPreserved();
            bumpSurfaceRevision(args.portalSlug, {
              organizationId: actor.organizationId,
              pageTitle: args.pageTitle,
              lastMutatedUid: args.blockUid,
              gridUid: readModelField(model, 'parentId') || null,
              scopes: ['flowModels'],
              message: `AI đã cập nhật block ${nextTitleDescription.title || meta.title || args.blockUid}`,
            });
            return {
              applied: true,
              updated: true,
              blockUid: args.blockUid,
              use: meta.use,
              title: nextTitleDescription.title || null,
              description: nextTitleDescription.description ?? null,
              cardSettings: nextCardSettings,
              afterProps: cleanProps,
            };
          }

          const nextConfig = { ...meta.props, ...(args.title ? { title: args.title } : {}), ...parsedConfig };
          if (args.dryRun) {
            return dryRunPreview({ action, blockUid: args.blockUid, use: meta.use, beforeProps: meta.props, afterProps: nextConfig });
          }
          await capturePageSnapshot(db, { portalSlug: args.portalSlug, pageTitle: args.pageTitle, note: `Before updateBlock ${args.blockUid}`, createdByUsername: actor.username, organizationId: actor.organizationId }, val);
          if (typeof flowModelsRepo.updateSingleNode === 'function') {
            await flowModelsRepo.updateSingleNode({
              uid: args.blockUid,
              props: nextConfig,
              stepParams: { ...meta.stepParams, dxosBlockSettings: { ...(meta.stepParams?.dxosBlockSettings || {}), config: nextConfig } },
            });
          } else if (typeof flowModelsRepo.upsertModel === 'function') {
            const dxosRec = {
              uid: readModelField(model, 'uid') || args.blockUid,
              use: readModelField(model, 'use') || meta.use,
              props: nextConfig,
              stepParams: { ...meta.stepParams, dxosBlockSettings: { ...(meta.stepParams?.dxosBlockSettings || {}), config: nextConfig } },
            };
            for (const k of ['parentId', 'subKey', 'subType', 'sortIndex', 'flowRegistry']) {
              const v = readModelField(model, k);
              if (v !== undefined) dxosRec[k] = v;
            }
            await flowModelsRepo.upsertModel(dxosRec);
          }
          await ensureParentGridPreserved();
          bumpSurfaceRevision(args.portalSlug, {
            organizationId: actor.organizationId,
            pageTitle: args.pageTitle,
            lastMutatedUid: args.blockUid,
            gridUid: readModelField(model, 'parentId') || null,
            scopes: ['flowModels'],
            message: `AI đã cập nhật block ${meta.title || args.blockUid}`,
          });
          return { applied: true, updated: true, blockUid: args.blockUid, afterProps: nextConfig };
        }

        if (action === 'setGridLayout') {
          const resolved = await resolvePageGrid(db, args.portalSlug, args.pageTitle, val);
          if (args.pageTitle && !resolved.matchedRequestedTitle) {
            const availTitles = (resolved.availablePages || []).map((p) => p.title).filter(Boolean);
            throw Object.assign(
              failTool('PAGE_NOT_FOUND', 404, `Không tìm thấy trang "${args.pageTitle}" trên portal "${args.portalSlug}". Các trang hiện có: ${availTitles.join(', ') || 'không có'}.`),
              { availablePages: resolved.availablePages || [] },
            );
          }
          const { flowModelsRepo, pageRoute, grid } = resolved;
          if (!grid || !flowModelsRepo) throw failTool('PAGE_GRID_NOT_FOUND', 404, `Không tìm thấy grid trên portal "${args.portalSlug}".`);
          const nextLayout = computeMultiColumnGrid(args.rowsLayout, failTool);
          if (args.dryRun) return dryRunPreview({ action, portalSlug: args.portalSlug, nextLayout });
          await capturePageSnapshot(db, { portalSlug: args.portalSlug, pageTitle: val(pageRoute, 'title') || args.pageTitle, note: 'Before setGridLayout', createdByUsername: actor.username, organizationId: actor.organizationId }, val);
          if (hasRes(ctx, 'flowSurfaces')) {
            try {
              await invokeResourceAction(ctx, 'flowSurfaces', 'setLayout', { values: { target: { uid: readModelField(grid, 'uid') }, ...nextLayout } });
            } catch {
              // Fallback handled unconditionally by updateGridLayout below
            }
          }
          const refreshedGridAfterLayout = (await resolvePageGrid(db, args.portalSlug, args.pageTitle, val).catch(() => null))?.grid || grid;
          await updateGridLayout(flowModelsRepo, refreshedGridAfterLayout, nextLayout);
          bumpSurfaceRevision(args.portalSlug, {
            organizationId: actor.organizationId,
            pageTitle: val(pageRoute, 'title') || args.pageTitle,
            layoutSignature: computeLayoutSignature({ props: nextLayout }),
            gridUid: readModelField(grid, 'uid') || grid?.uid || null,
            tabUid: val(grid, 'parentId') || null,
            scopes: ['flowModels'],
            message: 'AI đã sắp xếp lại bố cục đa cột trên trang',
          });
          return { applied: true, action, portalSlug: args.portalSlug, layout: nextLayout };
        }

        if (action === 'configureNativeBlock') {
          if (!args.blockUid) throw failTool('BLOCK_UID_REQUIRED', 400, 'Cần blockUid để cấu hình block.');
          if (!args.surfaceAction || !NATIVE_SURFACE_ACTIONS.includes(args.surfaceAction)) {
            throw failTool('SURFACE_ACTION_INVALID', 400, `Cần surfaceAction hợp lệ trong: ${NATIVE_SURFACE_ACTIONS.join(', ')}.`);
          }
          const payload = args.surfacePayload && typeof args.surfacePayload === 'object' ? args.surfacePayload : {};
          if (args.dryRun) return dryRunPreview({ action, blockUid: args.blockUid, surfaceAction: args.surfaceAction, surfacePayload: payload });
          await capturePageSnapshot(db, { portalSlug: args.portalSlug, pageTitle: args.pageTitle, note: `Before ${args.surfaceAction} on ${args.blockUid}`, createdByUsername: actor.username, organizationId: actor.organizationId }, val);
          const result = await invokeResourceAction(ctx, 'flowSurfaces', args.surfaceAction, {
            values: { target: { uid: args.blockUid }, ...payload },
          });
          const cfgFlowRepo = db?.getRepository?.('flowModels');
          const cfgModel = cfgFlowRepo ? await hydrateFlowModel(cfgFlowRepo, args.blockUid, new Map()).catch(() => null) : null;
          bumpSurfaceRevision(args.portalSlug, {
            organizationId: actor.organizationId,
            pageTitle: args.pageTitle,
            lastMutatedUid: args.blockUid,
            gridUid: readModelField(cfgModel, 'parentId') || null,
            scopes: ['flowModels'],
            message: `AI đã cấu hình sâu block (${args.surfaceAction})`,
          });
          return { applied: true, action, blockUid: args.blockUid, surfaceAction: args.surfaceAction, result };
        }

        if (action === 'reorderBlocks' || action === 'removeBlock') {
          const resolved = await resolvePageGrid(db, args.portalSlug, args.pageTitle, val);
          if (args.pageTitle && !resolved.matchedRequestedTitle) {
            const availTitles = (resolved.availablePages || []).map((p) => p.title).filter(Boolean);
            throw Object.assign(
              failTool('PAGE_NOT_FOUND', 404, `Không tìm thấy trang "${args.pageTitle}" trên portal "${args.portalSlug}". Các trang hiện có: ${availTitles.join(', ') || 'không có'}.`),
              { availablePages: resolved.availablePages || [] },
            );
          }
          const { flowModelsRepo, pageRoute, grid } = resolved;
          if (!grid || !flowModelsRepo) throw failTool('PAGE_GRID_NOT_FOUND', 404, `Không tìm thấy grid trên portal "${args.portalSlug}".`);
          const { ordered } = extractGridBlockUids(grid);
          let nextOrder;
          if (action === 'reorderBlocks') {
            const req = Array.isArray(args.orderedBlockUids) ? args.orderedBlockUids : [];
            nextOrder = [...req.filter((u) => ordered.includes(u)), ...ordered.filter((u) => !req.includes(u))];
          } else {
            if (!args.blockUid) throw failTool('BLOCK_UID_REQUIRED', 400, 'Cần blockUid để gỡ block.');
            nextOrder = ordered.filter((u) => u !== args.blockUid);
          }
          if (args.dryRun) return dryRunPreview({ action, portalSlug: args.portalSlug, beforeOrder: ordered, afterOrder: nextOrder });
          await capturePageSnapshot(db, { portalSlug: args.portalSlug, pageTitle: val(pageRoute, 'title') || args.pageTitle, note: `Before ${action}`, createdByUsername: actor.username, organizationId: actor.organizationId }, val);
          const nextLayout = normalizeGridState(grid, nextOrder);
          await updateGridLayout(flowModelsRepo, grid, nextLayout);
          if (action === 'removeBlock') {
            if (hasRes(ctx, 'flowSurfaces')) {
              try { await invokeResourceAction(ctx, 'flowSurfaces', 'removeNode', { values: { target: { uid: args.blockUid } } }); }
              catch {
                if (typeof flowModelsRepo.remove === 'function') await flowModelsRepo.remove(args.blockUid);
              }
            } else if (typeof flowModelsRepo.remove === 'function') {
              await flowModelsRepo.remove(args.blockUid);
            } else if (typeof flowModelsRepo.destroy === 'function') {
              await flowModelsRepo.destroy({ filter: { uid: args.blockUid } });
            }
          }
          bumpSurfaceRevision(args.portalSlug, {
            organizationId: actor.organizationId,
            pageTitle: val(pageRoute, 'title') || args.pageTitle,
            blockCount: nextOrder.length,
            gridUid: readModelField(grid, 'uid') || grid?.uid || null,
            tabUid: val(grid, 'parentId') || null,
            scopes: ['flowModels'],
            message: action === 'removeBlock' ? `AI đã gỡ block ${args.blockUid}` : 'AI đã sắp xếp lại thứ tự block',
          });
          return { applied: true, ...(action === 'reorderBlocks' ? { reordered: true } : { removed: true, blockUid: args.blockUid }), order: nextOrder };
        }

        if (action === 'composePageBlueprint') {
          const title = firstNonBlank(args.pageTitle, args.title, 'Trang Nghiệp vụ AI');
          const blockTitle = firstNonBlank(args.title, title);
          const dxosSpecs = Array.isArray(args.dxosBlocks) ? args.dxosBlocks : [];
          const hasExplicitCol = Boolean(firstNonBlank(args.collection));
          const includeTable = args.includeTable !== false && (hasExplicitCol || dxosSpecs.length === 0);
          const collection = firstNonBlank(args.collection, dxosSpecs[0]?.collection, dxosSpecs[0]?.config?.collection, dxosSpecs[0]?.config?.targetCollection, 'latticeServiceTickets');
          if (isProtected(collection)) {
            throw failTool('SYSTEM_COLLECTION_FORBIDDEN', 403, `Không được phép gắn block vào bảng hệ thống "${collection}".`);
          }
          for (const spec of dxosSpecs) {
            for (const candCol of [spec?.collection, spec?.config?.collection, spec?.config?.targetCollection]) {
              const cleanCand = firstNonBlank(candCol);
              if (cleanCand && isProtected(cleanCand)) {
                throw failTool('SYSTEM_COLLECTION_FORBIDDEN', 403, `Không được phép gắn block vào bảng hệ thống "${cleanCand}".`);
              }
            }
          }
          let fields = Array.isArray(args.tableFields) && args.tableFields.length
            ? args.tableFields
            : (Array.isArray(args.fields) && args.fields.length ? args.fields : null);
          if (!fields) {
            const { fieldList: colFieldList } = await loadCollectionFieldsMeta(db, collection, val).catch(() => ({ fieldList: [] }));
            const inferredFields = colFieldList
              .filter((f) => f?.name && !['id', 'organizationId', 'createdAt', 'updatedAt', 'createdById', 'updatedById', 'deletedAt', 'deletedById'].includes(f.name) && !f.hidden && !f.deprecated && f.type !== 'sort')
              .map((f) => f.name)
              .slice(0, 8);
            fields = inferredFields.length ? inferredFields : ['code', 'name', 'status'];
          }
          const nativeBlocks = includeTable
            ? [{
                key: `ai-tbl-${args.portalSlug}-${Date.now().toString(36)}`,
                type: 'table',
                title: blockTitle,
                collection,
                fields,
                settings: { pageSize: 10 },
                actions: ['filter', 'refresh'],
              }]
            : [];
          if (args.includeCreateForm) {
            nativeBlocks.push({
              key: `ai-frm-${args.portalSlug}-${Date.now().toString(36)}`,
              type: 'createForm',
              title: `Tạo mới — ${blockTitle}`,
              collection,
              fields: fields.filter((f) => f !== 'id' && f !== 'status'),
            });
          }
          const bpCollectionRefs = includeTable || args.includeCreateForm ? [{ collectionName: collection, fields }] : [];
          for (const spec of dxosSpecs) {
            const cName = firstNonBlank(spec?.collection, spec?.config?.collection, spec?.config?.targetCollection);
            if (cName && SAFE_KPI_COLLECTION_RE.test(cName)) {
              bpCollectionRefs.push({ collectionName: cName, fields: [] });
            }
          }
          const refColNames = [...new Set(bpCollectionRefs.map((r) => r.collectionName).filter(Boolean))];
          if (!args.dryRun && (includeTable || args.includeCreateForm)) {
            await ensureCollectionFieldInterfaces(db, refColNames, val);
          }
          const missingInterfaceWarnings = [];
          if (args.dryRun && (includeTable || args.includeCreateForm)) {
            for (const colRef of refColNames) {
              const { fieldList } = await loadCollectionFieldsMeta(db, colRef, val);
              const missing = fieldList
                .filter((f) => f.name && f.name !== 'organizationId' && !['id', 'createdAt', 'updatedAt', 'createdById', 'updatedById', 'deletedAt'].includes(f.name) && !f.interface)
                .map((f) => f.name);
              if (missing.length) {
                missingInterfaceWarnings.push(`${colRef}: ${missing.length} trường chưa có interface (${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ', ...' : ''}) — sẽ tự đồng bộ khi áp dụng thật (dryRun=false).`);
              }
            }
          }
          const bpDefaults = await buildBlueprintCollectionDefaults(bpCollectionRefs, db, val);
          const blueprint = {
            version: '1',
            mode: 'create',
            defaults: bpDefaults,
            navigation: {
              layoutUid: `ldx-portal-${args.portalSlug}`,
              group: { title: args.groupTitle || title, icon: 'AppstoreAddOutlined' },
              item: { title, icon: 'DashboardOutlined' },
            },
            page: { title, displayTitle: true, enableTabs: false },
            tabs: [{ title, blocks: nativeBlocks }],
          };
          if (args.dryRun) {
            return dryRunPreview({
              action,
              portalSlug: args.portalSlug,
              includeTable,
              previewBlueprint: blueprint,
              dxosBlocks: dxosSpecs,
              ...(missingInterfaceWarnings.length ? { interfacePrecheckWarnings: missingInterfaceWarnings } : {}),
            });
          }
          const ensureEmptyPortalPage = async (slug, pageTitleIn, groupTitleIn) => {
            const layoutUidNew = `ldx-portal-${slug}`;
            const layoutsRepo = db?.getRepository?.('uiLayouts');
            if (layoutsRepo) {
              const existingLayout = await layoutsRepo.findOne({ filter: { uid: layoutUidNew } }).catch(() => null);
              if (!existingLayout) {
                await layoutsRepo.create({
                  values: {
                    uid: layoutUidNew,
                    title: groupTitleIn || pageTitleIn,
                    layoutType: 'desktop',
                    routeName: `p_${slug.replace(/-/g, '_')}`,
                    routePath: `/p/${slug}`,
                    authCheck: true,
                    enabled: true,
                  },
                });
              } else if (val(existingLayout, 'enabled') === false) {
                if (typeof existingLayout.update === 'function') await existingLayout.update({ enabled: true });
                else if (typeof layoutsRepo.update === 'function') await layoutsRepo.update({ filter: { uid: layoutUidNew }, values: { enabled: true } });
              }
            }
            const portalSet0 = await collectPortalRouteSet(db, slug);
            const existingRoutes0 = resolvePortalRoutes(portalSet0.routes, portalSet0.links, layoutUidNew, val);
            const hasPage0 = existingRoutes0.some(
              (r) => ['flowPage', 'page'].includes(val(r, 'type')) && String(val(r, 'title') || '').trim().toLowerCase() === pageTitleIn.toLowerCase(),
            );
            if (!hasPage0) {
              const routesRepo = db?.getRepository?.('desktopRoutes');
              const linksRepo = db?.getRepository?.('desktopRoutesUiLayouts');
              const flowModelsRepo0 = db?.getRepository?.('flowModels');
              if (routesRepo && flowModelsRepo0) {
                const stamp = Date.now().toString(36);
                const pageSchemaUid0 = `pg-${slug}-${stamp}`;
                const tabUid0 = `tab-${slug}-${stamp}`;
                const group0 = await routesRepo.create({ values: { title: groupTitleIn || pageTitleIn, type: 'group', parentId: null, sort: 1 } });
                const page0 = await routesRepo.create({ values: { title: pageTitleIn, type: 'flowPage', parentId: val(group0, 'id'), schemaUid: pageSchemaUid0, sort: 1 } });
                const tab0 = await routesRepo.create({ values: { title: pageTitleIn, type: 'tabs', parentId: val(page0, 'id'), schemaUid: tabUid0, sort: 1 } });
                if (linksRepo) {
                  for (const rid of [val(group0, 'id'), val(page0, 'id'), val(tab0, 'id')].filter((id) => id != null)) {
                    await linksRepo.create({ values: { desktopRouteId: rid, uiLayoutUid: layoutUidNew } });
                  }
                }
                const emptyGrid = { rows: {}, sizes: {}, rowOrder: [] };
                await flowModelsRepo0.upsertModel?.({
                  uid: `root-${pageSchemaUid0}`,
                  use: 'RootPageModel',
                  parentId: pageSchemaUid0,
                  subKey: 'page',
                  subType: 'object',
                  props: { routeId: val(page0, 'id'), title: pageTitleIn, enableTabs: false, displayTitle: true, enableHeader: false },
                  stepParams: {},
                });
                await flowModelsRepo0.upsertModel?.({
                  uid: `grid-${tabUid0}`,
                  use: 'BlockGridModel',
                  parentId: tabUid0,
                  subKey: 'grid',
                  subType: 'object',
                  props: emptyGrid,
                  stepParams: { gridSettings: { grid: emptyGrid } },
                });
              }
            }
          };

          let bpRes = null;
          if (nativeBlocks.length > 0 || !hasRes(ctx, 'flowSurfaces')) {
            if (nativeBlocks.length > 0) {
              const layoutsRepoEnable = db?.getRepository?.('uiLayouts');
              const existingL = layoutsRepoEnable ? await layoutsRepoEnable.findOne({ filter: { uid: `ldx-portal-${args.portalSlug}` } }).catch(() => null) : null;
              if (existingL && val(existingL, 'enabled') === false) {
                if (typeof existingL.update === 'function') await existingL.update({ enabled: true });
                else if (typeof layoutsRepoEnable.update === 'function') await layoutsRepoEnable.update({ filter: { uid: `ldx-portal-${args.portalSlug}` }, values: { enabled: true } });
              }
            }
            bpRes = nativeBlocks.length > 0
              ? await invokeResourceAction(ctx, 'flowSurfaces', 'applyBlueprint', { values: blueprint })
              : null;
          }
          if (nativeBlocks.length === 0) {
            await ensureEmptyPortalPage(args.portalSlug, title, args.groupTitle || title);
          }
          const { flowModelsRepo, layoutUid, portalRoutes, pageRoute, tabSchemaUid, grid } = await resolvePageGrid(db, args.portalSlug, title, val);
          const createdRouteIds = [
            val(pageRoute, 'parentId'),
            val(pageRoute, 'id'),
            ...portalRoutes.filter((r) => String(val(r, 'parentId')) === String(val(pageRoute, 'id'))).map((r) => val(r, 'id')),
          ].filter((id) => id != null);
          await propagatePortalRolesToRoutes(db, layoutUid, createdRouteIds, args.roleNames, val, {
            organizationId: actor?.organizationId,
            isRoot: Boolean(actor?.isRoot),
          });

          const attachedDxosBlocks = [];
          if (grid?.uid && flowModelsRepo?.upsertModel && dxosSpecs.length) {
            const prefix = `dxos-bp-${args.portalSlug}-${Date.now().toString(36)}`;
            const existingOrder = extractGridBlockUids(grid).ordered;
            const prepended = [];
            for (let i = 0; i < dxosSpecs.length; i++) {
              const spec = dxosSpecs[i];
              const rawUse = String(spec?.blockUse || '').trim();
              const nativeInfo = resolveBlockSurfaceInfo(rawUse);
              const useName = nativeInfo
                ? nativeInfo.modelUse
                : (rawUse.startsWith('Dxos') && ALLOWED_BLOCK_MODELS.includes(rawUse) ? rawUse : 'DxosKpiMetricBlockModel');
              const uid = `${prefix}-${i}`;
              const specCfg = spec?.config && typeof spec.config === 'object' ? { ...spec.config } : {};
              if (specCfg.collection !== undefined && !firstNonBlank(specCfg.collection)) delete specCfg.collection;
              if (specCfg.targetCollection !== undefined && !firstNonBlank(specCfg.targetCollection)) delete specCfg.targetCollection;
              const cfg = { title: firstNonBlank(spec?.title, title), ...specCfg };
              if (nativeInfo) {
                const targetCol = firstNonBlank(cfg.collection, cfg.targetCollection, collection);
                const mdContent = useName === 'MarkdownBlockModel' && typeof cfg.content === 'string' ? cfg.content : null;
                await flowModelsRepo.upsertModel({
                  uid,
                  use: useName,
                  parentId: grid.uid,
                  subKey: 'items',
                  subType: 'array',
                  props: mdContent != null ? { content: mdContent } : {},
                  stepParams: {
                    ...(nativeInfo.requiresResource && targetCol
                      ? { resourceSettings: { init: { dataSourceKey: 'main', collectionName: targetCol } } }
                      : {}),
                    ...(mdContent != null ? { markdownSettings: { editMarkdown: { content: mdContent } } } : {}),
                    ...(cfg.title ? { cardSettings: { titleDescription: { title: cfg.title } } } : {}),
                  },
                });
              } else {
                if (useName === 'DxosKpiMetricBlockModel' && !hasExplicitKpiMetrics(cfg.metricsJson)) {
                  const targetCol = firstNonBlank(cfg.collection, cfg.targetCollection, collection);
                  if (targetCol) {
                    if (!firstNonBlank(cfg.collection)) cfg.collection = targetCol;
                    const synth = buildCollectionKpiMetricsJson(targetCol, cfg.title);
                    if (synth) cfg.metricsJson = synth;
                  }
                }
                await flowModelsRepo.upsertModel({
                  uid,
                  use: useName,
                  parentId: grid.uid,
                  subKey: 'items',
                  subType: 'array',
                  props: cfg,
                  stepParams: { dxosBlockSettings: { config: cfg } },
                });
              }
              prepended.push(uid);
              attachedDxosBlocks.push({ uid, use: useName, title: cfg.title });
            }
            await updateGridLayout(flowModelsRepo, grid, normalizeGridState(grid, [...prepended, ...existingOrder]));
          }
          bumpSurfaceRevision(args.portalSlug, {
            organizationId: actor.organizationId,
            pageTitle: title,
            gridUid: grid?.uid || null,
            tabUid: val(grid, 'parentId') || tabSchemaUid || null,
            scopes: ['flowModels', 'routes', 'portals'],
            message: `AI đã dựng trang đa block "${title}"`,
          });
          return {
            applied: true,
            action,
            portalSlug: args.portalSlug,
            pageTitle: title,
            tabSchemaUid,
            attachedDxosBlocks,
            result: bpRes,
          };
        }

        // Default addBlock: inline onto EXISTING page grid for both DX-OS and NocoBase formal blocks
        if (!args.blockUse) throw failTool('BLOCK_USE_REQUIRED', 400, 'Cần blockUse để gắn block mới.');
        const title = firstNonBlank(args.title, args.blockUse);
        const collection = firstNonBlank(args.collection, parsedConfig.collection, parsedConfig.targetCollection, 'latticeServiceTickets');
        for (const candCol of [args.collection, parsedConfig.collection, parsedConfig.targetCollection]) {
          const cleanCand = firstNonBlank(candCol);
          if (cleanCand && isProtected(cleanCand)) {
            throw failTool('SYSTEM_COLLECTION_FORBIDDEN', 403, `Không được phép gắn block vào bảng hệ thống "${cleanCand}".`);
          }
        }
        const blockInfo = resolveBlockSurfaceInfo(args.blockUse);
        const nativeType = blockInfo ? blockInfo.serviceType : args.blockUse;
        let resolved = await resolvePageGrid(db, args.portalSlug, args.pageTitle, val);
        let pageMissing = Boolean(args.pageTitle && !resolved.matchedRequestedTitle);
        if (pageMissing && !args.createIfMissing) {
          const availTitles = (resolved.availablePages || []).map((p) => p.title).filter(Boolean);
          const hint = availTitles.length
            ? `Các trang hiện có: ${availTitles.join(', ')}.`
            : `Portal "${args.portalSlug}" chưa có trang nào (truyền createIfMissing: true hoặc gọi composePageBlueprint trước).`;
          throw Object.assign(
            failTool('PAGE_NOT_FOUND', 404, `Không tìm thấy trang "${args.pageTitle}" trên portal "${args.portalSlug}". ${hint}`),
            { availablePages: resolved.availablePages || [] },
          );
        }
        let inlineFields = Array.isArray(args.fields) && args.fields.length
          ? args.fields
          : (Array.isArray(args.tableFields) && args.tableFields.length ? args.tableFields : null);
        if (!inlineFields) {
          const { fieldList: colFieldList } = await loadCollectionFieldsMeta(db, collection, val).catch(() => ({ fieldList: [] }));
          const inferred = colFieldList
            .filter((f) => f?.name && !['id', 'organizationId', 'createdAt', 'updatedAt', 'createdById', 'updatedById', 'deletedAt', 'deletedById'].includes(f.name) && !f.hidden && !f.deprecated && f.type !== 'sort')
            .map((f) => f.name)
            .slice(0, 8);
          inlineFields = inferred.length ? inferred : ['code', 'name', 'status'];
        }
        const addBlockDefaults = await buildBlueprintCollectionDefaults([{ collectionName: collection, fields: inlineFields }], db, val);
        const targetPageTitle = firstNonBlank(args.pageTitle, title);
        const blueprint = {
          version: '1',
          mode: 'create',
          defaults: addBlockDefaults,
          navigation: { layoutUid: `ldx-portal-${args.portalSlug}`, group: { title: args.groupTitle || 'AI Mở rộng', icon: 'AppstoreAddOutlined' }, item: { title: targetPageTitle, icon: 'RobotOutlined' } },
          page: { title: targetPageTitle, displayTitle: true, enableTabs: false },
          tabs: [{ title: targetPageTitle, blocks: [{ key: `ai-${args.portalSlug}-${Date.now().toString(36)}`, type: nativeType.startsWith('Dxos') ? 'table' : nativeType, title, collection, fields: inlineFields }] }],
        };
        const besideHint = args.placeBesideBlockUid || args.placeBesideTitle;
        const resolvedBesideUid = besideHint && resolved.grid && resolved.flowModelsRepo
          ? await resolveBlockUidByHint(resolved.flowModelsRepo, resolved.grid, besideHint)
          : (args.placeBesideBlockUid || null);
        const afterHint = args.placeAfterBlockUid || args.placeBelowTitle;
        const resolvedAfterUid = afterHint && resolved.grid && resolved.flowModelsRepo
          ? await resolveBlockUidByHint(resolved.flowModelsRepo, resolved.grid, afterHint)
          : null;
        const placeWarnings = [];
        if (besideHint && resolved.grid && !resolvedBesideUid) {
          placeWarnings.push(`Không tìm thấy khối "${besideHint}" để đặt ngang cạnh; đã chèn khối theo vị trí mặc định.`);
        }
        if (afterHint && resolved.grid && !resolvedAfterUid) {
          placeWarnings.push(`Không tìm thấy khối "${afterHint}" để chèn phía dưới.`);
        }
        const placementWarning = placeWarnings.length ? placeWarnings.join(' ') : null;
        const placeOpts = { position: args.position, placeAfterBlockUid: resolvedAfterUid };

        if (args.dryRun) {
          return dryRunPreview({
            portalSlug: args.portalSlug,
            blockUse: args.blockUse,
            nativeType,
            title,
            fields: inlineFields,
            collection,
            targetGridUid: pageMissing ? null : (resolved.grid?.uid || null),
            placeBesideBlockUid: resolvedBesideUid,
            ...(placementWarning ? { placementWarning } : {}),
            previewBlueprint: blueprint,
          });
        }
        const needsDirectEmptyPage = (pageMissing || !resolved.grid?.uid)
          && (args.createIfMissing || !args.pageTitle)
          && (args.blockUse.startsWith('Dxos') || (blockInfo && !blockInfo.requiresResource));
        if (needsDirectEmptyPage && !args.dryRun) {
          const layoutUidNew = `ldx-portal-${args.portalSlug}`;
          const layoutsRepo = db?.getRepository?.('uiLayouts');
          if (layoutsRepo) {
            const existingLayout = await layoutsRepo.findOne({ filter: { uid: layoutUidNew } }).catch(() => null);
            if (!existingLayout) {
              await layoutsRepo.create({
                values: {
                  uid: layoutUidNew,
                  title: args.groupTitle || targetPageTitle,
                  layoutType: 'desktop',
                  routeName: `p_${args.portalSlug.replace(/-/g, '_')}`,
                  routePath: `/p/${args.portalSlug}`,
                  authCheck: true,
                  enabled: true,
                },
              });
            } else if (val(existingLayout, 'enabled') === false) {
              if (typeof existingLayout.update === 'function') await existingLayout.update({ enabled: true });
              else if (typeof layoutsRepo.update === 'function') await layoutsRepo.update({ filter: { uid: layoutUidNew }, values: { enabled: true } });
            }
          }
          const routesRepo = db?.getRepository?.('desktopRoutes');
          const linksRepo = db?.getRepository?.('desktopRoutesUiLayouts');
          const flowModelsRepo0 = db?.getRepository?.('flowModels');
          if (routesRepo && flowModelsRepo0) {
            const stamp = Date.now().toString(36);
            const pageSchemaUid0 = `pg-${args.portalSlug}-${stamp}`;
            const tabUid0 = `tab-${args.portalSlug}-${stamp}`;
            const group0 = await routesRepo.create({ values: { title: args.groupTitle || targetPageTitle, type: 'group', parentId: null, sort: 1 } });
            const page0 = await routesRepo.create({ values: { title: targetPageTitle, type: 'flowPage', parentId: val(group0, 'id'), schemaUid: pageSchemaUid0, sort: 1 } });
            const tab0 = await routesRepo.create({ values: { title: targetPageTitle, type: 'tabs', parentId: val(page0, 'id'), schemaUid: tabUid0, sort: 1 } });
            if (linksRepo) {
              for (const rid of [val(group0, 'id'), val(page0, 'id'), val(tab0, 'id')].filter((id) => id != null)) {
                await linksRepo.create({ values: { desktopRouteId: rid, uiLayoutUid: layoutUidNew } });
              }
            }
            const emptyGrid = { rows: {}, sizes: {}, rowOrder: [] };
            await flowModelsRepo0.upsertModel?.({
              uid: `root-${pageSchemaUid0}`,
              use: 'RootPageModel',
              parentId: pageSchemaUid0,
              subKey: 'page',
              subType: 'object',
              props: { routeId: val(page0, 'id'), title: targetPageTitle, enableTabs: false, displayTitle: true, enableHeader: false },
              stepParams: {},
            });
            await flowModelsRepo0.upsertModel?.({
              uid: `grid-${tabUid0}`,
              use: 'BlockGridModel',
              parentId: tabUid0,
              subKey: 'grid',
              subType: 'object',
              props: emptyGrid,
              stepParams: { gridSettings: { grid: emptyGrid } },
            });
            const createdRouteIds = [val(group0, 'id'), val(page0, 'id'), val(tab0, 'id')].filter((id) => id != null);
            await propagatePortalRolesToRoutes(db, layoutUidNew, createdRouteIds, args.roleNames, val, {
              organizationId: actor?.organizationId,
              isRoot: Boolean(actor?.isRoot),
            }).catch(() => []);
            resolved = await resolvePageGrid(db, args.portalSlug, targetPageTitle, val);
            pageMissing = false;
          }
        }
        if (!pageMissing && resolved.grid?.uid) {
          await capturePageSnapshot(db, { portalSlug: args.portalSlug, pageTitle: val(resolved.pageRoute, 'title') || args.pageTitle, note: `Before addBlock ${args.blockUse}`, createdByUsername: actor.username, organizationId: actor.organizationId }, val);
          if (args.blockUse.startsWith('Dxos') && resolved.flowModelsRepo?.upsertModel) {
            const blockUid = `dxos-ai-${args.portalSlug}-${Date.now().toString(36)}`;
            const cleanArgsCol = firstNonBlank(args.collection);
            const cleanParsedCol = firstNonBlank(parsedConfig.collection);
            const cfg = {
              title,
              ...parsedConfig,
              ...(cleanParsedCol ? { collection: cleanParsedCol } : (cleanArgsCol ? { collection: cleanArgsCol } : {})),
            };
            if (cfg.collection !== undefined && !firstNonBlank(cfg.collection)) delete cfg.collection;
            if (cfg.targetCollection !== undefined && !firstNonBlank(cfg.targetCollection)) delete cfg.targetCollection;
            if (args.blockUse === 'DxosKpiMetricBlockModel' && !hasExplicitKpiMetrics(cfg.metricsJson)) {
              const kpiCol = firstNonBlank(cfg.collection, cfg.targetCollection);
              if (kpiCol) {
                if (!firstNonBlank(cfg.collection)) cfg.collection = kpiCol;
                const synth = buildCollectionKpiMetricsJson(kpiCol, cfg.title);
                if (synth) cfg.metricsJson = synth;
              }
            }
            await resolved.flowModelsRepo.upsertModel({
              uid: blockUid,
              use: args.blockUse,
              parentId: resolved.grid.uid,
              subKey: 'items',
              subType: 'array',
              props: cfg,
              stepParams: { dxosBlockSettings: { config: cfg } },
            });
            const placed = await placeBesideOrInsertBlock(resolved.flowModelsRepo, resolved.grid, blockUid, resolvedBesideUid, failTool, placeOpts);
            bumpSurfaceRevision(args.portalSlug, {
              organizationId: actor.organizationId,
              pageTitle: val(resolved.pageRoute, 'title') || args.pageTitle,
              lastMutatedUid: blockUid,
              gridUid: resolved.grid?.uid || null,
              tabUid: val(resolved.grid, 'parentId') || resolved.tabSchemaUid || null,
              scopes: ['flowModels'],
              message: `AI đã gắn block "${title}"`,
            });
            return { dryRun: false, applied: true, mode: 'flowModel', portalSlug: args.portalSlug, blockUid, blockUse: args.blockUse, title, fields: inlineFields, sideBySideWith: placed.sideBySideWith, ...(placementWarning ? { placementWarning } : {}) };
          }
          if (hasDistinctFlowSurfaceAction(ctx, 'addBlock')) {
            const needsResource = blockInfo ? blockInfo.requiresResource : RESOURCE_REQUIRED_SURFACE_TYPES.has(nativeType);
            if (needsResource && collection) {
              await ensureCollectionFieldInterfaces(db, [collection], val);
            }
            const refreshedDefaults = needsResource && collection
              ? await buildBlueprintCollectionDefaults([{ collectionName: collection, fields: inlineFields }], db, val)
              : addBlockDefaults;
            if (needsResource && collection && refreshedDefaults?.collections?.[collection]?.fieldGroups) {
              const fgList = refreshedDefaults.collections[collection].fieldGroups;
              const coveredFields = new Set(fgList.flatMap((g) => (Array.isArray(g?.fields) ? g.fields.map((f) => (typeof f === 'string' ? f : f?.field)) : [])).filter(Boolean));
              if (!coveredFields.has('organizationId')) {
                let hasVisibleOrg = false;
                const fRepoOrg = db?.getRepository?.('fields');
                if (fRepoOrg && typeof fRepoOrg.findOne === 'function') {
                  const orgRow = await fRepoOrg.findOne({ filter: { collectionName: collection, name: 'organizationId' } }).catch(() => null);
                  if (orgRow && val(orgRow, 'hidden') !== true && val(orgRow, 'options')?.hidden !== true && val(orgRow, 'uiSchema')?.['x-hidden'] !== true) {
                    hasVisibleOrg = true;
                  }
                }
                if (!hasVisibleOrg && db?.getCollection?.(collection)?.hasField?.('organizationId')) {
                  const memOrg = db.getCollection(collection).getField?.('organizationId');
                  if (memOrg && memOrg.hidden !== true && memOrg.options?.hidden !== true && memOrg.uiSchema?.['x-hidden'] !== true) {
                    hasVisibleOrg = true;
                  }
                }
                if (hasVisibleOrg) {
                  fgList.push({
                    key: `fg-${collection.replace(/[^a-zA-Z0-9_-]/g, '-')}-meta`,
                    title: 'Thông tin hệ thống & bổ sung',
                    fields: [{ field: 'organizationId' }],
                  });
                }
              }
            }
            const fsPayload = {
              target: { uid: resolved.grid.uid },
              type: nativeType,
              title,
              ...(needsResource ? { defaults: refreshedDefaults, resourceInit: { dataSourceKey: 'main', collectionName: collection }, fields: inlineFields } : {}),
              ...(Object.keys(parsedConfig).length ? { settings: parsedConfig } : {}),
            };
            const fsRes = await invokeResourceAction(ctx, 'flowSurfaces', 'addBlock', { values: fsPayload });
            const newUid = fsRes?.uid || fsRes?.data?.uid || null;
            if (newUid && title) {
              try {
                if (hasDistinctFlowSurfaceAction(ctx, 'updateSettings')) {
                  await invokeResourceAction(ctx, 'flowSurfaces', 'updateSettings', {
                    values: {
                      target: { uid: newUid },
                      stepParams: { cardSettings: { titleDescription: { title } } },
                    },
                  });
                } else if (resolved.flowModelsRepo) {
                  const createdModel = await hydrateFlowModel(resolved.flowModelsRepo, newUid, new Map()).catch(() => null);
                  const curStep = (createdModel && readModelField(createdModel, 'stepParams')) || {};
                  if (typeof resolved.flowModelsRepo.updateSingleNode === 'function') {
                    await resolved.flowModelsRepo.updateSingleNode({
                      uid: newUid,
                      stepParams: {
                        ...curStep,
                        cardSettings: {
                          ...(curStep.cardSettings || {}),
                          titleDescription: { ...(curStep.cardSettings?.titleDescription || {}), title },
                        },
                      },
                    });
                  }
                }
              } catch {
                // Non-fatal if block model doesn't use cardSettings
              }
            }
            if (newUid && (resolvedBesideUid || args.position || resolvedAfterUid)) {
              const refreshed = await resolvePageGrid(db, args.portalSlug, args.pageTitle, val);
              if (refreshed.grid) await placeBesideOrInsertBlock(resolved.flowModelsRepo, refreshed.grid, newUid, resolvedBesideUid, failTool, placeOpts);
            }
            bumpSurfaceRevision(args.portalSlug, {
              organizationId: actor.organizationId,
              pageTitle: val(resolved.pageRoute, 'title') || args.pageTitle,
              lastMutatedUid: newUid,
              gridUid: resolved.grid?.uid || null,
              tabUid: val(resolved.grid, 'parentId') || resolved.tabSchemaUid || null,
              scopes: ['flowModels'],
              message: `AI đã gắn block chuẩn "${title}" (${nativeType})`,
            });
            return { dryRun: false, applied: true, mode: 'flowSurfaces:addBlock', portalSlug: args.portalSlug, blockUid: newUid, blockUse: nativeType, title, collection, fields: inlineFields, ...(placementWarning ? { placementWarning } : {}), result: fsRes };
          }
          if (blockInfo && resolved.flowModelsRepo?.upsertModel) {
            const blockUid = `nb-ai-${args.portalSlug}-${Date.now().toString(36)}`;
            const mdContent = blockInfo.modelUse === 'MarkdownBlockModel' && typeof parsedConfig.content === 'string' ? parsedConfig.content : null;
            await resolved.flowModelsRepo.upsertModel({
              uid: blockUid,
              use: blockInfo.modelUse,
              parentId: resolved.grid.uid,
              subKey: 'items',
              subType: 'array',
              props: mdContent != null ? { content: mdContent } : {},
              stepParams: {
                ...(blockInfo.requiresResource && collection
                  ? { resourceSettings: { init: { dataSourceKey: 'main', collectionName: collection } } }
                  : {}),
                ...(mdContent != null ? { markdownSettings: { editMarkdown: { content: mdContent } } } : {}),
                ...(title ? { cardSettings: { titleDescription: { title } } } : {}),
              },
            });
            const placed = await placeBesideOrInsertBlock(resolved.flowModelsRepo, resolved.grid, blockUid, resolvedBesideUid, failTool, placeOpts);
            bumpSurfaceRevision(args.portalSlug, {
              organizationId: actor.organizationId,
              pageTitle: val(resolved.pageRoute, 'title') || args.pageTitle,
              lastMutatedUid: blockUid,
              gridUid: resolved.grid?.uid || null,
              tabUid: val(resolved.grid, 'parentId') || resolved.tabSchemaUid || null,
              scopes: ['flowModels'],
              message: `AI đã gắn block chuẩn "${title}" (${blockInfo.modelUse})`,
            });
            return { dryRun: false, applied: true, mode: 'flowModel', portalSlug: args.portalSlug, blockUid, blockUse: blockInfo.modelUse, title, collection, fields: inlineFields, sideBySideWith: placed.sideBySideWith, ...(placementWarning ? { placementWarning } : {}) };
          }
        }
        {
          const layoutsRepoEnable = db?.getRepository?.('uiLayouts');
          const existingL = layoutsRepoEnable ? await layoutsRepoEnable.findOne({ filter: { uid: `ldx-portal-${args.portalSlug}` } }).catch(() => null) : null;
          if (existingL && val(existingL, 'enabled') === false) {
            if (typeof existingL.update === 'function') await existingL.update({ enabled: true });
            else if (typeof layoutsRepoEnable.update === 'function') await layoutsRepoEnable.update({ filter: { uid: `ldx-portal-${args.portalSlug}` }, values: { enabled: true } });
          }
        }
        const bpResult = await invokeResourceAction(ctx, 'flowSurfaces', 'applyBlueprint', { values: blueprint });
        const bpResolved = await resolvePageGrid(db, args.portalSlug, targetPageTitle, val).catch(() => null);
        if (bpResolved?.pageRoute) {
          const createdRouteIds = [
            val(bpResolved.pageRoute, 'parentId'),
            val(bpResolved.pageRoute, 'id'),
            ...(bpResolved.portalRoutes || []).filter((r) => String(val(r, 'parentId')) === String(val(bpResolved.pageRoute, 'id'))).map((r) => val(r, 'id')),
          ].filter((id) => id != null);
          await propagatePortalRolesToRoutes(db, bpResolved.layoutUid || `ldx-portal-${args.portalSlug}`, createdRouteIds, args.roleNames, val, {
            organizationId: actor?.organizationId,
            isRoot: Boolean(actor?.isRoot),
          }).catch(() => []);
        }
        bumpSurfaceRevision(args.portalSlug, {
          organizationId: actor.organizationId,
          pageTitle: targetPageTitle,
          gridUid: bpResult?.data?.gridUid || bpResult?.gridUid || bpResolved?.grid?.uid || null,
          tabUid: bpResult?.data?.tabUid || bpResult?.tabUid || val(bpResolved?.grid, 'parentId') || bpResolved?.tabSchemaUid || null,
          scopes: ['flowModels', 'routes', 'portals'],
          message: `AI đã tạo trang block "${targetPageTitle}"`,
        });
        return { dryRun: false, applied: true, mode: 'applyBlueprint', portalSlug: args.portalSlug, pageTitle: targetPageTitle, title, collection, fields: inlineFields, blockUse: args.blockUse, result: bpResult };
      },
    }),

    createAuditedTool({
      name: 'dxos_manage_portal_and_acl',
      adminOnly: true,
      defaultPermission: 'ASK',
      introduction: { title: 'Quản trị Portal & Phân quyền Menu', about: 'Tạo/cập nhật Portal /p/* và thêm hoặc thu hồi quyền menu cho các vai trò ldx_*.' },
      description: 'Create/update a LatticeDX multi-portal layout (/p/<slug>) and grant or revoke desktop route visibility for ldx_* roles (Admin only).',
      schema: {
        description: 'Portal metadata & role binding input.',
        properties: {
          operation: { type: 'string', default: 'grant', enum: ['grant', 'revoke'], description: 'Whether to grant or revoke portal and desktop route visibility for the listed roles.' },
          slug: { type: 'string', required: true, maxLength: 40, description: 'Target portal slug (/p/<slug>) to create, update, or modify role access for.' },
          title: { type: 'string', maxLength: 100, description: 'Display title for the portal layout when creating or updating.' },
          roleNames: { type: 'array', items: { type: 'string' }, description: 'Target ldx_* role names.' },
          dryRun: { type: 'boolean', default: false, description: 'When true, returns a preview of portal ACL changes without persisting them.' },
        },
      },
      async run(ctx, db, actor, args) {
        if (!SLUG_RE.test(args.slug)) throw failTool('PORTAL_SLUG_INVALID', 400, 'Slug portal không hợp lệ.');
        if (!actor?.isRoot && !actor?.organizationId) {
          throw failTool('ORG_MEMBERSHIP_REQUIRED', 403, 'Tài khoản quản trị cần gắn với tổ chức hợp lệ.');
        }
        const operation = args.operation || 'grant';
        const layoutUid = `ldx-portal-${args.slug}`;
        const rawRoles = Array.isArray(args.roleNames) ? args.roleNames : [];
        const listAvailableLdxRolesPortal = async () => {
          const rolesRepo = db?.getRepository?.('roles');
          if (!rolesRepo || typeof rolesRepo.find !== 'function') return [];
          const rows = (await rolesRepo.find({ limit: 100 }).catch(() => [])) || [];
          return rows.map((r) => val(r, 'name')).filter((n) => typeof n === 'string' && n.startsWith('ldx_'));
        };
        if (operation === 'grant' && rawRoles.length === 0) {
          const availableRoles = await listAvailableLdxRolesPortal();
          throw Object.assign(
            failTool('ROLE_NAMES_REQUIRED', 400, `Cần chỉ định rõ danh sách roleNames được cấp quyền portal. Các vai trò ldx_* hiện có: ${availableRoles.join(', ') || 'không có'}.`),
            { availableRoles },
          );
        }
        const safeRoles = await filterNonAdminBusinessRoles(db, rawRoles, val);
        if (rawRoles.length > 0 && safeRoles.length === 0) {
          const availableRoles = await listAvailableLdxRolesPortal();
          throw Object.assign(
            failTool('ROLE_FORBIDDEN', 403, `Không có vai trò nghiệp vụ hợp lệ nào được phép gán quyền portal. Các vai trò ldx_* hiện có: ${availableRoles.join(', ') || 'không có'}.`),
            { availableRoles },
          );
        }

        const isSharedCorePortal = SHARED_CORE_PORTAL_SLUGS.has(args.slug);
        const ownerOrg = isSharedCorePortal ? null : await resolvePortalOwnerOrgFromDb(db, layoutUid, val);
        if (ownerOrg && !actor?.isRoot && ownerOrg !== actor?.organizationId) {
          throw failTool('DXOS_ORG_MISMATCH', 403, 'Không được phép chỉnh sửa phân quyền portal thuộc tổ chức khác.');
        }

        const title = String(args.title || `Portal ${args.slug}`).replace(/&amp;/g, '&').trim() || `Portal ${args.slug}`;
        if (args.dryRun) {
          return dryRunPreview({
            operation,
            layoutUid,
            path: `/p/${args.slug}`,
            title,
            roleNames: safeRoles,
            organizationId: isSharedCorePortal ? null : (ownerOrg || actor?.organizationId || null),
          });
        }

        const layoutsRepo = db.getRepository('uiLayouts');
        const existed = layoutsRepo ? await layoutsRepo.findOne({ filter: { uid: layoutUid } }) : null;
        const { routes, links } = await collectPortalRouteSet(db, args.slug);
        const portalRoutes = resolvePortalRoutes(routes, links, layoutUid, val);
        const portalRouteIds = portalRoutes.map((r) => val(r, 'id')).filter((id) => id != null);

        const rolesRoutesRepo = db.getRepository('rolesDesktopRoutes');
        if (operation === 'revoke') {
          if (rolesRoutesRepo && portalRouteIds.length && safeRoles.length) {
            await rolesRoutesRepo.destroy({ filter: { desktopRouteId: { $in: portalRouteIds }, roleName: { $in: safeRoles } } });
          }
          const appPluginsRepo = db?.getRepository?.('applicationPlugins');
          if (appPluginsRepo && safeRoles.length) {
            const pluginFilter = { $or: [{ packageName: '@latticedx/plugin-lattice-foundation' }, { name: '@latticedx/plugin-lattice-foundation' }] };
            const pluginRow = await appPluginsRepo.findOne({ filter: pluginFilter });
            if (pluginRow) {
              const prevOpts = val(pluginRow, 'options') || {};
              const prevPortals = prevOpts.portals && typeof prevOpts.portals === 'object' ? prevOpts.portals : {};
              const curPortalMeta = prevPortals[layoutUid];
              if (curPortalMeta && Array.isArray(curPortalMeta.roles)) {
                const revokeSet = new Set(safeRoles);
                const nextRoles = curPortalMeta.roles.filter((r) => !revokeSet.has(r));
                const nextPortals = {
                  ...prevPortals,
                  [layoutUid]: {
                    ...curPortalMeta,
                    roles: nextRoles,
                  },
                };
                await appPluginsRepo.update({ filter: pluginFilter, values: { options: { ...prevOpts, portals: nextPortals } } });
              }
            }
          }
          bumpSurfaceRevision(args.slug, {
            organizationId: ownerOrg || actor?.organizationId || '',
            scopes: ['portals', 'routes'],
            message: `Thu hồi quyền portal /p/${args.slug}`,
          });
          return { applied: true, operation: 'revoke', layoutUid, path: `/p/${args.slug}`, revokedRoles: safeRoles, routeCount: portalRouteIds.length };
        }

        const portalOrg = isSharedCorePortal ? undefined : (ownerOrg || actor?.organizationId || undefined);
        const routeScopeOpts = { organizationId: actor?.organizationId, isRoot: Boolean(actor?.isRoot) };
        const latticePortalsRes = hasRes(ctx, 'latticePortals');
        if (latticePortalsRes) {
          let existingRoles = [];
          if (rolesRoutesRepo && portalRouteIds.length) {
            const grants = (await rolesRoutesRepo.find({ filter: { desktopRouteId: { $in: portalRouteIds } }, limit: 400 })) || [];
            existingRoles = await filterNonAdminBusinessRoles(db, grants.map((g) => val(g, 'roleName')), val);
          }
          const mergedRoles = [...new Set([...existingRoles, ...safeRoles])];
          const saved = await invokeResourceAction(ctx, 'latticePortals', 'save', {
            values: {
              ...(existed ? { uid: layoutUid } : {}),
              slug: args.slug,
              title,
              layoutType: 'desktop',
              enabled: true,
              roles: mergedRoles,
              ...(portalOrg ? { organizationId: portalOrg } : {}),
            },
          });
          await propagatePortalRolesToRoutes(db, layoutUid, portalRouteIds, mergedRoles, val, routeScopeOpts);
          bumpSurfaceRevision(args.slug, {
            organizationId: portalOrg || actor?.organizationId || '',
            scopes: ['portals', 'routes'],
            message: `Cập nhật phân quyền portal /p/${args.slug}`,
          });
          return { applied: true, operation: 'grant', layoutUid, path: `/p/${args.slug}`, assignedRoles: mergedRoles, portal: saved };
        }

        if (layoutsRepo) {
          if (existed && typeof existed.update === 'function') await existed.update({ title });
          else await layoutsRepo.create({ values: { uid: layoutUid, title, layoutType: 'desktop', routeName: `p_${args.slug.replace(/-/g, '_')}`, routePath: `/p/${args.slug}`, authCheck: true, enabled: true } });
        }
        if (portalOrg) {
          recordPortalOrgOnDb(db, layoutUid, portalOrg);
          const appPluginsRepo = db?.getRepository?.('applicationPlugins');
          if (appPluginsRepo) {
            const pluginFilter = { $or: [{ packageName: '@latticedx/plugin-lattice-foundation' }, { name: '@latticedx/plugin-lattice-foundation' }] };
            const pluginRow = await appPluginsRepo.findOne({ filter: pluginFilter });
            if (pluginRow) {
              const prevOpts = val(pluginRow, 'options') || {};
              const prevPortals = prevOpts.portals && typeof prevOpts.portals === 'object' ? prevOpts.portals : {};
              const nextPortals = {
                ...prevPortals,
                [layoutUid]: {
                  ...(prevPortals[layoutUid] || {}),
                  organizationId: portalOrg,
                  roles: [...new Set([...(prevPortals[layoutUid]?.roles || []), ...safeRoles])],
                },
              };
              await appPluginsRepo.update({ filter: pluginFilter, values: { options: { ...prevOpts, portals: nextPortals } } });
            } else if (typeof appPluginsRepo.create === 'function') {
              await appPluginsRepo.create({
                values: {
                  name: '@latticedx/plugin-lattice-foundation',
                  packageName: '@latticedx/plugin-lattice-foundation',
                  enabled: true,
                  options: {
                    portals: {
                      [layoutUid]: {
                        organizationId: portalOrg,
                        roles: [...safeRoles],
                      },
                    },
                  },
                },
              });
            }
          }
        }
        const routesRepo = db.getRepository('desktopRoutes');
        const linksRepo = db.getRepository('desktopRoutesUiLayouts');
        if (routesRepo && !portalRouteIds.length) {
          const groupRoute = await routesRepo.create({ values: { title, type: 'group', hideInMenu: false } });
          const gid = val(groupRoute, 'id');
          if (gid != null) {
            portalRouteIds.push(gid);
            if (linksRepo) await linksRepo.create({ values: { desktopRouteId: gid, uiLayoutUid: layoutUid } });
          }
        }
        await propagatePortalRolesToRoutes(db, layoutUid, portalRouteIds, safeRoles, val, routeScopeOpts);
        bumpSurfaceRevision(args.slug, {
          organizationId: portalOrg || actor?.organizationId || '',
          scopes: ['portals', 'routes'],
          message: `Cập nhật phân quyền portal /p/${args.slug}`,
        });
        return { applied: true, operation: 'grant', layoutUid, path: `/p/${args.slug}`, assignedRoles: safeRoles };
      },
    }),

    createAuditedTool({
      name: 'dxos_extend_collection_schema',
      adminOnly: true,
      defaultPermission: 'ASK',
      introduction: { title: 'Mở rộng Bảng & Trường Dữ liệu', about: 'Inspect, tạo mới collection nghiệp vụ latticeCustom*, thêm trường, cập nhật metadata hoặc ngừng sử dụng trường an toàn.' },
      description: 'Inspect or create custom collection (latticeCustom*), add typed/select fields, update field metadata (updateFieldMeta), or safely deprecate a field without dropping columns (deprecateField).',
      schema: {
        description: 'Schema extension definition.',
        properties: {
          operation: { type: 'string', enum: ['createCollection', 'addFields', 'inspectCollection', 'updateFieldMeta', 'deprecateField'], required: true, description: 'Schema operation: createCollection, addFields, inspectCollection, updateFieldMeta, or non-destructive deprecateField.' },
          collectionName: { type: 'string', required: true, maxLength: 60, description: 'Target collection name (new collections must match latticeCustom<PascalCase>).' },
          title: { type: 'string', maxLength: 100, description: 'Display title for the collection or target field.' },
          fieldName: { type: 'string', maxLength: 60, description: 'Target field name for updateFieldMeta or deprecateField.' },
          interface: { type: 'string', maxLength: 40, description: 'Optional top-level UI interface for updateFieldMeta (e.g., input, textarea, number, integer, select, checkbox, datetime, json).' },
          uiSchema: { type: 'object', description: 'UI schema metadata patch (e.g., title, x-validation, enum) for updateFieldMeta.' },
          enumValues: { type: 'array', items: { type: 'string' }, description: 'Allowed enum option values when updating a select/status field via updateFieldMeta.' },
          reason: { type: 'string', maxLength: 200, description: 'Optional deprecation reason stored on field metadata for deprecateField.' },
          fields: { type: 'array', items: { type: 'object' }, description: 'Field definitions ({ name, type, title, enumValues, target, through, foreignKey, otherKey, formulaExpression, formulaReturnType, validation, required, unique }).' },
          dryRun: { type: 'boolean', default: false, description: 'When true, validates and previews the schema change without modifying the database.' },
        },
      },
      async run(_ctx, db, actor, args) {
        assertNoPrototypePollution(args, 'dxos_extend_collection_schema');
        if (isProtected(args.collectionName)) {
          throw failTool('SYSTEM_COLLECTION_FORBIDDEN', 403, `Không được phép sửa bảng hệ thống "${args.collectionName}".`);
        }
        const colsRepo = db.getRepository('collections');
        if (args.operation === 'inspectCollection') {
          const existing = colsRepo ? await colsRepo.findOne({ filter: { name: args.collectionName }, appends: ['fields'] }) : null;
          const liveCol = db.getCollection?.(args.collectionName);
          const dbFields = Array.isArray(val(existing, 'fields')) ? val(existing, 'fields').map((f) => ({ name: val(f, 'name'), type: val(f, 'type') })) : [];
          return {
            collectionName: args.collectionName,
            exists: Boolean(existing || liveCol),
            title: val(existing, 'title') || liveCol?.options?.title || args.collectionName,
            fields: dbFields,
          };
        }
        if (args.operation === 'updateFieldMeta' || args.operation === 'deprecateField') {
          const targetFieldName = String(args.fieldName || args.fields?.[0]?.name || '').trim();
          if (!FIELD_NAME_RE.test(targetFieldName)) {
            throw failTool('FIELD_NAME_INVALID', 400, `Tên trường "${targetFieldName}" không hợp lệ.`);
          }
          if (args.operation === 'deprecateField' && ['id', 'organizationId', 'createdAt', 'updatedAt'].includes(targetFieldName)) {
            throw failTool('PROTECTED_FIELD_FORBIDDEN', 403, `Không được phép ngừng sử dụng trường lõi "${targetFieldName}".`);
          }
          if (args.dryRun) {
            return dryRunPreview({ operation: args.operation, collectionName: args.collectionName, fieldName: targetFieldName });
          }
          const fieldsRepo = db.getRepository?.('fields');
          let existingField = fieldsRepo
            ? await fieldsRepo.findOne({ filter: { collectionName: args.collectionName, name: targetFieldName } })
            : null;
          if (!existingField && colsRepo) {
            const colRow = await colsRepo.findOne({ filter: { name: args.collectionName }, appends: ['fields'] });
            const colFields = Array.isArray(val(colRow, 'fields')) ? val(colRow, 'fields') : [];
            existingField = colFields.find((f) => val(f, 'name') === targetFieldName) || null;
          }
          if (!existingField) {
            throw failTool('FIELD_NOT_FOUND', 404, `Không tìm thấy trường "${targetFieldName}" trong "${args.collectionName}".`);
          }
          const prevUiSchema = val(existingField, 'uiSchema') && typeof val(existingField, 'uiSchema') === 'object'
            ? { ...val(existingField, 'uiSchema') }
            : {};
          if (args.operation === 'updateFieldMeta') {
            if (args.uiSchema !== undefined && args.uiSchema !== null) {
              assertNoPrototypePollution(args.uiSchema, 'uiSchema');
            }
            const nextUiSchema = {
              ...prevUiSchema,
              ...(args.uiSchema && typeof args.uiSchema === 'object' ? args.uiSchema : {}),
              ...(args.title ? { title: String(args.title).trim() } : {}),
            };
            const rawPrevOptions = val(existingField, 'options');
            const prevOptions = rawPrevOptions && typeof rawPrevOptions === 'object' ? { ...rawPrevOptions } : {};
            const legacyTopVal = val(existingField, 'validation');
            const legacyOptVal = prevOptions.validation;
            const hasLegacyNonJoi = isNonJoiValidationObj(legacyTopVal) || isNonJoiValidationObj(legacyOptVal);
            if (!nextUiSchema['x-validation'] && (isNonJoiValidationObj(legacyOptVal) || isNonJoiValidationObj(legacyTopVal))) {
              nextUiSchema['x-validation'] = isNonJoiValidationObj(legacyOptVal) ? { ...legacyOptVal } : { ...legacyTopVal };
            }
            if (isNonJoiValidationObj(nextUiSchema['x-validation'])) {
              const richSchema = loadRichSchemaForTools();
              if (typeof richSchema?.sanitizeFieldValidation === 'function') {
                const sanitizedVal = richSchema.sanitizeFieldValidation({
                  name: targetFieldName,
                  type: val(existingField, 'type') || 'string',
                  validation: nextUiSchema['x-validation'],
                });
                if (sanitizedVal) nextUiSchema['x-validation'] = sanitizedVal;
                else delete nextUiSchema['x-validation'];
              }
            }
            if (hasLegacyNonJoi) {
              delete prevOptions.validation;
            }
            let nextEnums = null;
            if (Array.isArray(args.enumValues)) {
              nextEnums = args.enumValues.map((v) => String(v || '').trim()).filter(Boolean);
              nextUiSchema.enum = nextEnums.map((v) => ({ value: v, label: v }));
            }
            const rawReqInterface = firstNonBlank(args.interface, nextUiSchema.interface, val(existingField, 'interface'), prevOptions.interface);
            const inferredSpec = inferCanonicalInterfaceSpec(
              val(existingField, 'type') || 'string',
              rawReqInterface,
              targetFieldName,
              Boolean(nextEnums?.length || nextUiSchema?.enum?.length),
            );
            const resolvedInterface = firstNonBlank(args.interface, nextUiSchema.interface)
              ? inferredSpec.interface
              : (val(existingField, 'interface') || inferredSpec.interface);
            if (!nextUiSchema['x-component']) nextUiSchema['x-component'] = inferredSpec.component;
            if (!nextUiSchema.type) nextUiSchema.type = inferredSpec.schemaType;
            const nextOptions = {
              ...prevOptions,
              interface: resolvedInterface,
              uiSchema: nextUiSchema,
            };
            const patch = {
              interface: resolvedInterface,
              uiSchema: nextUiSchema,
              options: nextOptions,
              ...(hasLegacyNonJoi ? { validation: null } : {}),
              ...(nextEnums ? { enum: nextEnums } : {}),
            };
            if (typeof existingField.update === 'function') {
              await existingField.update(patch);
            } else if (fieldsRepo && typeof fieldsRepo.update === 'function') {
              await fieldsRepo.update({ filter: { collectionName: args.collectionName, name: targetFieldName }, values: patch });
            } else {
              Object.assign(existingField, patch);
            }
            cleanInMemoryFieldValidations(db, args.collectionName);
            const parentCol = colsRepo ? await colsRepo.findOne({ filter: { name: args.collectionName }, appends: ['fields'] }) : null;
            if (typeof parentCol?.load === 'function') await parentCol.load({ resetFields: true });
            bumpSurfaceRevision('*', {
              organizationId: actor?.organizationId || '',
              scopes: ['collections'],
              message: `Cập nhật metadata trường ${targetFieldName} trên ${args.collectionName}`,
            });
            return {
              updated: true,
              operation: 'updateFieldMeta',
              collectionName: args.collectionName,
              fieldName: targetFieldName,
              interface: resolvedInterface,
              uiSchema: nextUiSchema,
            };
          }

          // deprecateField: non-destructive metadata deprecation (never drops DB column)
          const deprecatedAt = new Date().toISOString();
          const nextUiSchema = {
            ...prevUiSchema,
            deprecated: true,
            deprecatedAt,
            ...(args.reason ? { deprecatedReason: String(args.reason).trim() } : {}),
            'x-hidden': true,
            readOnly: true,
          };
          const prevOptions = val(existingField, 'options') && typeof val(existingField, 'options') === 'object'
            ? { ...val(existingField, 'options') }
            : {};
          const patch = {
            uiSchema: nextUiSchema,
            options: { ...prevOptions, deprecated: true, deprecatedAt },
          };
          if (typeof existingField.update === 'function') {
            await existingField.update(patch);
          } else if (fieldsRepo && typeof fieldsRepo.update === 'function') {
            await fieldsRepo.update({ filter: { collectionName: args.collectionName, name: targetFieldName }, values: patch });
          } else {
            Object.assign(existingField, patch);
          }
          const parentCol = colsRepo ? await colsRepo.findOne({ filter: { name: args.collectionName }, appends: ['fields'] }) : null;
          if (typeof parentCol?.load === 'function') await parentCol.load({ resetFields: true });
          bumpSurfaceRevision('*', {
            organizationId: actor?.organizationId || '',
            scopes: ['collections'],
            message: `Ngừng sử dụng trường ${targetFieldName} trên ${args.collectionName}`,
          });
          return {
            deprecated: true,
            nonDestructive: true,
            operation: 'deprecateField',
            collectionName: args.collectionName,
            fieldName: targetFieldName,
            uiSchema: nextUiSchema,
          };
        }
        if (args.operation === 'createCollection' && !CUSTOM_COLLECTION_RE.test(args.collectionName)) {
          throw failTool('COLLECTION_NAME_INVALID', 400, 'Collection mới phải theo mẫu latticeCustom<TenVietHoa>.');
        }
        const rawFields = Array.isArray(args.fields) ? args.fields : [];
        if (!rawFields.length) throw failTool('FIELDS_REQUIRED', 400, 'Cần ít nhất 1 trường dữ liệu trong fields.');
        const normalizedFields = rawFields.map((f) => buildFieldDefinition(f, failTool, FIELD_NAME_RE, SYSTEM_PROTECTED_COLLECTIONS, args.collectionName));
        if (args.operation === 'createCollection') {
          const has = (n) => normalizedFields.some((f) => f.name === n);
          if (!has('status')) normalizedFields.unshift({ name: 'status', type: 'string', interface: 'input', defaultValue: 'draft', uiSchema: { type: 'string', title: 'Trạng thái' } });
          if (!has('name')) normalizedFields.unshift({ name: 'name', type: 'string', interface: 'input', uiSchema: { type: 'string', title: 'Tên hồ sơ' } });
          if (!has('code')) normalizedFields.unshift({ name: 'code', type: 'string', interface: 'input', uiSchema: { type: 'string', title: 'Mã hồ sơ' } });
          if (!has('organizationId')) {
            normalizedFields.unshift({ name: 'organizationId', type: 'string', interface: 'input', allowNull: false, defaultValue: actor.organizationId, uiSchema: { type: 'string', title: 'Mã tổ chức' } });
          }
        }
        if (args.dryRun) return dryRunPreview({ operation: args.operation, collectionName: args.collectionName, fields: normalizedFields });
        if (!colsRepo) throw failTool('SCHEMA_REPO_UNAVAILABLE', 503, 'Repository collections chưa sẵn sàng.');

        const provisionJoinTablesForFields = async (targetFields) => {
          const joinCols = [];
          const fieldsRepoLocal = db.getRepository('fields');
          for (const jf of targetFields) {
            if (jf.type !== 'belongsToMany' || !jf.through) continue;
            const joinName = jf.through;
            const fk = jf.foreignKey;
            const ok = jf.otherKey;
            const joinFieldsSpec = [
              { name: 'organizationId', type: 'string', interface: 'input', allowNull: false, defaultValue: actor.organizationId, index: true },
              { name: fk, type: 'bigInt', interface: 'integer', allowNull: false, index: true },
              { name: ok, type: 'bigInt', interface: 'integer', allowNull: false, index: true },
            ];
            const exJoin = await colsRepo.findOne({ filter: { name: joinName }, appends: ['fields'] });
            if (!exJoin) {
              const cj = await colsRepo.create({
                values: { name: joinName, title: `${args.collectionName} -> ${jf.target} Join`, autoGenId: true, createdAt: true, updatedAt: true, options: { uiManageable: true }, fields: joinFieldsSpec },
              });
              if (typeof cj?.load === 'function') await cj.load({ resetFields: true });
            } else if (fieldsRepoLocal) {
              const exNames = new Set((val(exJoin, 'fields') || []).map((x) => val(x, 'name')).filter(Boolean));
              for (const jfs of joinFieldsSpec) {
                if (!exNames.has(jfs.name)) {
                  const cf = await fieldsRepoLocal.create({ values: { ...jfs, collectionName: joinName } });
                  if (typeof cf?.load === 'function') await cf.load();
                }
              }
            }
            const jInst = db.getCollection?.(joinName);
            if (jInst && typeof jInst.sync === 'function') await jInst.sync({ force: false, alter: { drop: false } });
            else if (typeof db.sync === 'function') await db.sync();
            if (typeof db?.sequelize?.query === 'function') {
              const jl = joinName.toLowerCase();
              for (const [suf, colsSql, uq] of [['org', '"organizationId"', false], ['fk', `"${fk}"`, false], ['ok', `"${ok}"`, false], ['uq', `"organizationId", "${fk}", "${ok}"`, true]]) {
                const idxN = buildSafePgIndexName(jl, suf);
                try { await db.sequelize.query(`CREATE ${uq ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS "${idxN}" ON "${joinName}" (${colsSql});`); } catch {}
              }
            }
            await attachSchemaCollectionRls(db, joinName);
            joinCols.push(joinName);
          }
          return joinCols;
        };

        const richSchema = loadRichSchemaForTools();

        if (args.operation === 'createCollection') {
          const existing = await colsRepo.findOne({ filter: { name: args.collectionName }, appends: ['fields'] });
          if (existing) {
            if (typeof existing.load === 'function') await existing.load({ resetFields: true });
            return { created: false, alreadyExists: true, collectionName: args.collectionName };
          }
          await provisionJoinTablesForFields(normalizedFields);
          const created = await colsRepo.create({
            values: {
              name: args.collectionName,
              title: args.title || args.collectionName,
              autoGenId: true,
              createdAt: true,
              updatedAt: true,
              options: { titleField: 'name', uiManageable: true },
              fields: normalizedFields,
            },
          });
          if (typeof created?.load === 'function') await created.load({ resetFields: true });
          cleanInMemoryFieldValidations(db, args.collectionName);
          const colInst = db.getCollection?.(args.collectionName);
          if (colInst && typeof colInst.sync === 'function') await colInst.sync({ force: false, alter: { drop: false } });
          else if (typeof db.sync === 'function') await db.sync();
          const createdIndexes = [];
          if (typeof db?.sequelize?.query === 'function' && CUSTOM_COLLECTION_RE.test(args.collectionName)) {
            const colLower = args.collectionName.toLowerCase();
            const idxOrg = buildSafePgIndexName(colLower, 'org');
            const idxOrgStatus = buildSafePgIndexName(colLower, 'org_status');
            try {
              await db.sequelize.query(`CREATE INDEX IF NOT EXISTS "${idxOrg}" ON "${args.collectionName}" ("organizationId");`);
              createdIndexes.push(idxOrg);
              await db.sequelize.query(`CREATE INDEX IF NOT EXISTS "${idxOrgStatus}" ON "${args.collectionName}" ("organizationId", "status");`);
              createdIndexes.push(idxOrgStatus);
            } catch {
              // Non-fatal in mock test harnesses without physical SQL tables
            }
          }
          if (CUSTOM_COLLECTION_RE.test(args.collectionName)) {
            await attachSchemaCollectionRls(db, args.collectionName);
          }
          if (typeof richSchema?.attachRichSchemaHooksForCollection === 'function') {
            richSchema.attachRichSchemaHooksForCollection(db, args.collectionName, normalizedFields);
          }
          bumpSurfaceRevision('*', {
            organizationId: actor?.organizationId || '',
            scopes: ['collections'],
            message: `Đã tạo bảng ${args.collectionName}`,
          });
          return { created: true, collectionName: args.collectionName, fieldCount: normalizedFields.length, fields: normalizedFields.map((f) => f.name), indexes: createdIndexes };
        }

        const fieldsRepo = db.getRepository('fields');
        if (!fieldsRepo) throw failTool('FIELDS_REPO_UNAVAILABLE', 503, 'Repository fields chưa sẵn sàng.');
        await provisionJoinTablesForFields(normalizedFields);
        for (const f of normalizedFields) {
          const cf = await fieldsRepo.create({ values: { ...f, collectionName: args.collectionName } });
          if (typeof cf?.load === 'function') await cf.load();
        }
        const parentCol = await colsRepo.findOne({ filter: { name: args.collectionName }, appends: ['fields'] });
        if (typeof parentCol?.load === 'function') await parentCol.load({ resetFields: true });
        cleanInMemoryFieldValidations(db, args.collectionName);
        const colInst = db.getCollection?.(args.collectionName);
        if (colInst && typeof colInst.sync === 'function') await colInst.sync({ force: false, alter: { drop: false } });
        else if (typeof db.sync === 'function') await db.sync();
        if (
          CUSTOM_COLLECTION_RE.test(args.collectionName) &&
          normalizedFields.some((f) => f.name === 'organizationId')
        ) {
          await attachSchemaCollectionRls(db, args.collectionName);
        }
        if (typeof richSchema?.attachRichSchemaHooksForCollection === 'function') {
          const allColFields = Array.isArray(val(parentCol, 'fields')) && val(parentCol, 'fields').length
            ? val(parentCol, 'fields').map((r) => (typeof r?.toJSON === 'function' ? r.toJSON() : { ...r }))
            : normalizedFields;
          richSchema.attachRichSchemaHooksForCollection(db, args.collectionName, allColFields);
        }
        bumpSurfaceRevision('*', {
          organizationId: actor?.organizationId || '',
          scopes: ['collections'],
          message: `Đã bổ sung ${normalizedFields.length} trường vào ${args.collectionName}`,
        });
        return { updated: true, collectionName: args.collectionName, addedFields: normalizedFields.map((f) => f.name) };
      },
    }),

    createAuditedTool({
      name: 'dxos_manage_rbac_permissions',
      adminOnly: true,
      defaultPermission: 'ASK',
      introduction: { title: 'Quản trị Ma trận Phân quyền RBAC', about: 'Thêm/sửa/thu hồi quyền bảng, hành động, scope dữ liệu và khóa từng trường cho vai trò ldx_*.' },
      description: 'Inspect/create ldx_* roles and grant, field-lock, or revoke granular collection/action/scope RBAC rules via dataSourcesRolesResources (Admin only; root/admin & system tables forbidden).',
      schema: {
        description: 'Granular RBAC permission operation.',
        properties: {
          operation: { type: 'string', required: true, enum: ['inspectRole', 'ensureCustomRole', 'grantResource', 'lockFields', 'revokeResource'], description: 'RBAC operation to inspect, create custom ldx_* role, grant/revoke collection permissions, or lock fields.' },
          roleName: { type: 'string', maxLength: 50, description: 'Must match ^ldx_[a-z][a-z0-9_]{1,40}$. Required unless roleNames is provided.' },
          roleNames: { type: 'array', items: { type: 'string' }, description: 'Optional list of ldx_* role names when targeting one or more roles.' },
          title: { type: 'string', maxLength: 100, description: 'Display title for ensureCustomRole.' },
          cloneFromRole: { type: 'string', maxLength: 50, description: 'Optional source ldx_* role when cloning.' },
          collectionName: { type: 'string', maxLength: 60, description: 'Target collection name for grantResource, lockFields, or revokeResource.' },
          actions: { type: 'array', items: { type: 'string' }, description: 'Actions among view, create, update, destroy, export.' },
          readableFields: { type: 'array', items: { type: 'string' }, description: 'Fields allowed for view action.' },
          writableFields: { type: 'array', items: { type: 'string' }, description: 'Fields allowed for create/update before lockedFields filtering.' },
          lockedFields: { type: 'array', items: { type: 'string' }, description: 'Fields strictly stripped from create/update actions.' },
          hideLockedFromView: { type: 'boolean', default: false, description: 'When true, also hides lockedFields from readable view fields.' },
          scopeMode: { type: 'string', default: 'all_in_org', enum: ['all_in_org', 'own', 'own_draft'], description: 'Row-level data scope applied to granted actions (all_in_org, own, or own_draft).' },
          dryRun: { type: 'boolean', default: false, description: 'When true, previews the RBAC permission diff without writing to the database.' },
        },
      },
      async run(ctx, db, _actor, args) {
        const rolesRepo = db.getRepository('roles');
        const listAvailableLdxRoles = async () => {
          if (!rolesRepo || typeof rolesRepo.find !== 'function') return [];
          const rows = (await rolesRepo.find({ limit: 100 }).catch(() => [])) || [];
          return rows.map((r) => val(r, 'name')).filter((n) => typeof n === 'string' && n.startsWith('ldx_'));
        };
        const resolvedRoleName = String(
          args.roleName || (Array.isArray(args.roleNames) && args.roleNames.length === 1 ? args.roleNames[0] : ''),
        ).trim();
        if (!resolvedRoleName && (!Array.isArray(args.roleNames) || args.roleNames.length === 0)) {
          const availableRoles = await listAvailableLdxRoles();
          throw Object.assign(
            failTool('ROLE_NAME_REQUIRED', 400, `Cần roleName hợp lệ (bắt đầu bằng ldx_). Các vai trò ldx_* hiện có: ${availableRoles.join(', ') || 'không có'}.`),
            { availableRoles },
          );
        }
        const effectiveRoleName = resolvedRoleName || String(args.roleNames?.[0] || '').trim();
        if (!isBusinessRoleName(effectiveRoleName)) {
          const availableRoles = await listAvailableLdxRoles();
          throw Object.assign(
            failTool('ROLE_TARGET_FORBIDDEN', 403, `Không được phép cấu hình vai trò hệ thống hoặc tên vai trò không hợp lệ "${effectiveRoleName}". Các vai trò ldx_* hiện có: ${availableRoles.join(', ') || 'không có'}.`),
            { availableRoles },
          );
        }
        args = { ...args, roleName: effectiveRoleName };
        if (args.collectionName && isProtected(args.collectionName)) {
          throw failTool('SYSTEM_COLLECTION_FORBIDDEN', 403, `Không được thay đổi phân quyền bảng hệ thống "${args.collectionName}".`);
        }

        const dsRolesRepo = db.getRepository('dataSourcesRoles');
        const resourcesRepo = db.getRepository('dataSourcesRolesResources');
        const rolesRoutesRepo = db.getRepository('rolesDesktopRoutes');

        if (args.operation === 'inspectRole') {
          const role = rolesRepo ? await rolesRepo.findOne({ filter: { name: args.roleName } }) : null;
          const resList = resourcesRepo ? ((await resourcesRepo.find({ filter: { roleName: args.roleName, dataSourceKey: 'main' }, appends: ['actions'], limit: 100 })) || []) : [];
          const routeCount = rolesRoutesRepo && typeof rolesRoutesRepo.count === 'function' ? await rolesRoutesRepo.count({ filter: { roleName: args.roleName } }) : 0;
          return {
            roleName: args.roleName,
            exists: Boolean(role),
            title: val(role, 'title') || null,
            routeCount,
            resources: resList.map((r) => ({
              collectionName: val(r, 'name'),
              usingActionsConfig: val(r, 'usingActionsConfig'),
              actions: (val(r, 'actions') || []).map((a) => ({ name: val(a, 'name'), fields: val(a, 'fields') || [], hasScope: Boolean(val(a, 'scope') || val(a, 'scopeId')) })),
            })),
          };
        }

        if (args.dryRun) {
          return dryRunPreview({ operation: args.operation, roleName: args.roleName, collectionName: args.collectionName || null, actions: args.actions || null, lockedFields: args.lockedFields || [] });
        }

        const syncResourceModelToAcl = async (savedCandidate, fallbackActions, existingId = null) => {
          const acls = [];
          const dsAcl = ctx?.app?.dataSourceManager?.dataSources?.get?.('main')?.acl;
          const appAcl = ctx?.app?.acl;
          if (dsAcl) acls.push(dsAcl);
          if (appAcl && appAcl !== dsAcl) acls.push(appAcl);
          if (!acls.length) return;

          let targetModel = savedCandidate && typeof savedCandidate === 'object' ? savedCandidate : null;
          if (!targetModel || typeof targetModel.writeToACL !== 'function') {
            try {
              let refetched = existingId != null
                ? await resourcesRepo.findOne({
                    filter: { id: existingId },
                    appends: ['actions', 'actions.scope'],
                  })
                : null;
              if (!refetched) {
                refetched = await resourcesRepo.findOne({
                  filter: { roleName: args.roleName, dataSourceKey: 'main', name: args.collectionName },
                  appends: ['actions', 'actions.scope'],
                });
              }
              if (refetched && typeof refetched.writeToACL === 'function') {
                targetModel = refetched;
              } else {
                targetModel = null;
              }
            } catch {
              targetModel = null;
            }
          }

          for (const acl of acls) {
            if (typeof acl.getRole === 'function' && !acl.getRole(args.roleName) && typeof acl.define === 'function') {
              acl.define({ role: args.roleName });
            }
            if (typeof targetModel?.writeToACL === 'function') {
              await targetModel.writeToACL({ acl });
            } else {
              const roleObj = acl.getRole?.(args.roleName);
              if (!roleObj) continue;
              if (typeof roleObj.writeToACL === 'function') {
                await roleObj.writeToACL({ resourceName: args.collectionName, usingActionsConfig: true, actions: fallbackActions || [] });
              } else {
                roleObj.revokeResource?.(args.collectionName);
                for (const act of fallbackActions || []) {
                  roleObj.grantAction?.(`${args.collectionName}:${act.name}`, {
                    ...(Array.isArray(act.fields) ? { fields: act.fields } : {}),
                    ...(act.scope ? { scope: act.scope } : {}),
                  });
                }
              }
            }
          }
        };

        if (args.operation === 'ensureCustomRole') {
          let role = rolesRepo ? await rolesRepo.findOne({ filter: { name: args.roleName } }) : null;
          const values = {
            name: args.roleName,
            title: args.title || `Lattice — ${args.roleName}`,
            allowConfigure: false,
            allowNewMenu: false,
            allowNewAiEmployee: false,
            strategy: { actions: [] },
            snippets: [],
          };
          if (rolesRepo) {
            if (role && typeof role.update === 'function') await role.update({ title: values.title });
            else role = await rolesRepo.create({ values });
          }
          if (args.cloneFromRole && isBusinessRoleName(args.cloneFromRole)) {
            if (resourcesRepo) {
              const srcRes = (await resourcesRepo.find({ filter: { roleName: args.cloneFromRole, dataSourceKey: 'main' }, appends: ['actions'], limit: 100 })) || [];
              if (dsRolesRepo && !(await dsRolesRepo.findOne({ filter: { roleName: args.roleName, dataSourceKey: 'main' } }))) {
                await dsRolesRepo.create({ values: { roleName: args.roleName, dataSourceKey: 'main' } });
              }
              for (const sr of srcRes) {
                const cname = val(sr, 'name');
                if (cname && !(await resourcesRepo.findOne({ filter: { roleName: args.roleName, dataSourceKey: 'main', name: cname } }))) {
                  const clonedActions = (val(sr, 'actions') || []).map((a) => ({
                    name: val(a, 'name'),
                    ...(val(a, 'fields') ? { fields: [...val(a, 'fields')] } : {}),
                    ...(val(a, 'scope') ? { scope: val(a, 'scope') } : {}),
                    ...(val(a, 'scopeId') != null ? { scopeId: val(a, 'scopeId') } : {}),
                  }));
                  await resourcesRepo.create({ values: { roleName: args.roleName, dataSourceKey: 'main', name: cname, usingActionsConfig: true, actions: clonedActions } });
                }
              }
            }
            if (rolesRoutesRepo) {
              const srcRoutes = (await rolesRoutesRepo.find({ filter: { roleName: args.cloneFromRole }, limit: 200 })) || [];
              for (const sr of srcRoutes) {
                const rid = val(sr, 'desktopRouteId');
                if (rid != null && !(await rolesRoutesRepo.findOne({ filter: { roleName: args.roleName, desktopRouteId: rid } }))) {
                  await rolesRoutesRepo.create({ values: { roleName: args.roleName, desktopRouteId: rid } });
                }
              }
            }
          }
          return { applied: true, ensured: true, roleName: args.roleName, title: values.title, clonedFrom: args.cloneFromRole || null };
        }

        if (!args.collectionName) throw failTool('COLLECTION_NAME_REQUIRED', 400, 'Cần collectionName để cấu hình quyền bảng.');
        if (!resourcesRepo) throw failTool('RBAC_REPO_UNAVAILABLE', 503, 'Repository dataSourcesRolesResources chưa sẵn sàng.');

        if (args.operation === 'revokeResource') {
          const existing = await resourcesRepo.findOne({ filter: { roleName: args.roleName, dataSourceKey: 'main', name: args.collectionName }, appends: ['actions'] });
          if (!existing) return { applied: true, revoked: false, reason: 'Không tồn tại bản ghi quyền để thu hồi.' };
          const toRevoke = Array.isArray(args.actions) && args.actions.length ? new Set(args.actions) : null;
          if (!toRevoke) {
            await resourcesRepo.destroy({ filter: { roleName: args.roleName, dataSourceKey: 'main', name: args.collectionName } });
            ctx?.app?.dataSourceManager?.dataSources?.get?.('main')?.acl?.getRole?.(args.roleName)?.revokeResource?.(args.collectionName);
            ctx?.app?.acl?.getRole?.(args.roleName)?.revokeResource?.(args.collectionName);
            return { applied: true, revoked: true, revokedAll: true, roleName: args.roleName, collectionName: args.collectionName };
          }
          const remainingActions = (val(existing, 'actions') || []).map((a) => ({
            name: val(a, 'name'),
            ...(val(a, 'fields') ? { fields: [...val(a, 'fields')] } : {}),
            ...(val(a, 'scope') ? { scope: val(a, 'scope') } : {}),
            ...(val(a, 'scopeId') != null ? { scopeId: val(a, 'scopeId') } : {}),
          })).filter((a) => !toRevoke.has(a.name));
          let savedModel = null;
          const existingId = val(existing, 'id') ?? null;
          if (typeof resourcesRepo.update === 'function') {
            const updated = await resourcesRepo.update({
              filter: { roleName: args.roleName, dataSourceKey: 'main', name: args.collectionName },
              values: { usingActionsConfig: true, actions: remainingActions },
              updateAssociationValues: ['actions'],
            });
            const cand = Array.isArray(updated) ? updated[0] : updated;
            savedModel = cand && typeof cand === 'object' ? cand : null;
          } else {
            const upd = await existing.update({ actions: remainingActions });
            savedModel = upd && typeof upd === 'object' ? upd : null;
          }
          await syncResourceModelToAcl(savedModel, remainingActions, existingId);
          return { applied: true, revoked: true, revokedActions: [...toRevoke], remainingActions: remainingActions.map((a) => a.name) };
        }

        if (args.operation === 'lockFields') {
          const existing = await resourcesRepo.findOne({ filter: { roleName: args.roleName, dataSourceKey: 'main', name: args.collectionName }, appends: ['actions'] });
          if (!existing) throw failTool('RBAC_GRANT_NOT_FOUND', 404, `Vai trò ${args.roleName} chưa có quyền trên ${args.collectionName}.`);
          const locks = new Set(args.lockedFields || []);
          let resolvedColFieldNames = null;
          const getColFieldNames = async () => {
            if (resolvedColFieldNames !== null) return resolvedColFieldNames;
            const collected = new Set();
            const fieldsRepo = db?.getRepository?.('fields');
            if (fieldsRepo && typeof fieldsRepo.find === 'function') {
              try {
                const fRows = (await fieldsRepo.find({ filter: { collectionName: args.collectionName }, limit: 200 })) || [];
                for (const fr of fRows) {
                  const fname = val(fr, 'name');
                  if (fname) collected.add(fname);
                }
              } catch {
                // Non-fatal in minimal mocks
              }
            }
            const { fieldList } = await loadCollectionFieldsMeta(db, args.collectionName, val);
            for (const f of fieldList || []) {
              if (f?.name) collected.add(f.name);
            }
            const colObj = db?.getCollection?.(args.collectionName);
            if (colObj) {
              const rawFields = typeof colObj.getFields === 'function' ? await colObj.getFields() : colObj.fields;
              if (Array.isArray(rawFields)) {
                for (const rf of rawFields) {
                  const fname = val(rf, 'name');
                  if (fname) collected.add(fname);
                }
              } else if (rawFields instanceof Map) {
                for (const k of rawFields.keys()) {
                  if (k) collected.add(String(k));
                }
              }
            }
            resolvedColFieldNames = [...collected];
            return resolvedColFieldNames;
          };

          const existingActionsList = val(existing, 'actions') || [];
          const nextActions = [];
          for (const a of existingActionsList) {
            const actName = val(a, 'name');
            const origFields = Array.isArray(val(a, 'fields')) ? [...val(a, 'fields')] : null;
            const isWriteAct = ['create', 'update'].includes(actName);
            const shouldFilter = isWriteAct || (args.hideLockedFromView && actName === 'view');
            let filtered = origFields && shouldFilter ? origFields.filter((f) => !locks.has(f)) : origFields;
            if (isWriteAct && origFields === null && locks.size > 0) {
              const colFieldNames = await getColFieldNames();
              const candidateFields = colFieldNames.filter((f) => !locks.has(f) && !IMMUTABLE_WRITE_FIELDS.has(f));
              if (!candidateFields.length) continue;
              filtered = candidateFields;
            } else if (args.hideLockedFromView && actName === 'view' && origFields === null && locks.size > 0) {
              const colFieldNames = await getColFieldNames();
              const candidateViewFields = colFieldNames.filter((f) => !locks.has(f));
              if (candidateViewFields.length) filtered = candidateViewFields;
            }
            if (isWriteAct && Array.isArray(filtered) && filtered.length === 0) {
              continue;
            }
            const scope = val(a, 'scope');
            const scopeId = val(a, 'scopeId');
            nextActions.push({
              name: actName,
              ...(filtered ? { fields: filtered } : {}),
              ...(scope ? { scope } : {}),
              ...(scopeId != null ? { scopeId } : {}),
            });
          }
          let savedModel = null;
          const existingId = val(existing, 'id') ?? null;
          if (typeof resourcesRepo.update === 'function') {
            const updated = await resourcesRepo.update({
              filter: { roleName: args.roleName, dataSourceKey: 'main', name: args.collectionName },
              values: { usingActionsConfig: true, actions: nextActions },
              updateAssociationValues: ['actions'],
            });
            const cand = Array.isArray(updated) ? updated[0] : updated;
            savedModel = cand && typeof cand === 'object' ? cand : null;
          } else {
            const upd = await existing.update({ actions: nextActions });
            savedModel = upd && typeof upd === 'object' ? upd : null;
          }
          await syncResourceModelToAcl(savedModel, nextActions, existingId);
          return { applied: true, locked: true, roleName: args.roleName, collectionName: args.collectionName, lockedFields: [...locks], remainingActions: nextActions.map((a) => a.name) };
        }

        // grantResource
        const actionsList = Array.isArray(args.actions) && args.actions.length ? args.actions : ['view'];
        const actionsSpec = buildRbacActionsSpec({
          actions: actionsList,
          readableFields: args.readableFields,
          writableFields: args.writableFields,
          lockedFields: args.lockedFields,
          scopeMode: args.scopeMode || 'all_in_org',
          collectionName: args.collectionName,
          db,
        });
        if (dsRolesRepo && !(await dsRolesRepo.findOne({ filter: { roleName: args.roleName, dataSourceKey: 'main' } }))) {
          await dsRolesRepo.create({ values: { roleName: args.roleName, dataSourceKey: 'main' } });
        }
        const existingGrant = await resourcesRepo.findOne({ filter: { roleName: args.roleName, dataSourceKey: 'main', name: args.collectionName } });
        const existingGrantId = existingGrant ? (val(existingGrant, 'id') ?? null) : null;
        let savedModel = null;
        if (existingGrant && typeof resourcesRepo.update === 'function') {
          const updated = await resourcesRepo.update({
            filter: { roleName: args.roleName, dataSourceKey: 'main', name: args.collectionName },
            values: { usingActionsConfig: true, actions: actionsSpec },
            updateAssociationValues: ['actions'],
          });
          const cand = Array.isArray(updated) ? updated[0] : updated;
          savedModel = cand && typeof cand === 'object' ? cand : null;
        } else if (existingGrant) {
          const upd = await existingGrant.update({ usingActionsConfig: true, actions: actionsSpec });
          savedModel = upd && typeof upd === 'object' ? upd : null;
        } else {
          savedModel = await resourcesRepo.create({
            values: { roleName: args.roleName, dataSourceKey: 'main', name: args.collectionName, usingActionsConfig: true, actions: actionsSpec },
          });
        }
        await syncResourceModelToAcl(savedModel, actionsSpec, existingGrantId);
        const effectiveScopeMode = args.scopeMode || 'all_in_org';
        const scopeApplied = actionsSpec.some((a) => Boolean(a.scope || a.scopeId != null));
        const targetColInst = db?.getCollection?.(args.collectionName);
        const hasOrgIsolation = Boolean(targetColInst?.hasField?.('organizationId'));
        const scopeMechanism = scopeApplied
          ? 'acl_row_scope'
          : (effectiveScopeMode === 'all_in_org'
            ? (hasOrgIsolation ? 'postgres_rls_org_isolation' : 'unfiltered_collection_read')
            : 'none');
        return {
          applied: true,
          roleName: args.roleName,
          collectionName: args.collectionName,
          scopeMode: effectiveScopeMode,
          scopeApplied,
          orgIsolationEnforced: hasOrgIsolation,
          scopeMechanism,
          ...(effectiveScopeMode === 'all_in_org' && !scopeApplied
            ? {
                scopeNote: hasOrgIsolation
                  ? 'scopeMode="all_in_org" sử dụng PostgreSQL RLS (organizationId) cho toàn bộ bản ghi trong tổ chức nên không gắn row-level scopeId trên NocoBase ACL (dùng "own" hoặc "own_draft" nếu muốn giới hạn theo người dùng).'
                  : 'scopeMode="all_in_org" không gắn ACL scopeId riêng.',
              }
            : {}),
          actions: actionsSpec.map((a) => ({
            name: a.name,
            fields: a.fields || [],
            scopeApplied: Boolean(a.scope || a.scopeId != null),
            scopeName: a.scope?.name || null,
          })),
        };
      },
    }),
  ];
}

module.exports = {
  createSchemaBuilderTools,
  buildFieldDefinition,
  buildSafePgIndexName,
  hasProtectedCollectionMatch,
  attachSchemaCollectionRls,
  resolveBlockSurfaceInfo,
  buildCollectionKpiMetricsJson,
  buildBlueprintCollectionDefaults,
};
