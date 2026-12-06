/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { randomBytes } = require('node:crypto');
const { validateAiProfilePayload, recordAiAuditLog, resolveDefaultOrganizationId } = require('./ai-schemas');
const { enforceProfileRoleLock, syncProfileToNocobaseAi } = require('./ai-sync');
const { publishSurfaceUpdate } = require('./surface-events');

const LDX_ROLE_RE = /^ldx_[a-z][a-z0-9_]{1,40}$/;
const BUSINESS_ROLE_RE = /^[a-z][a-z0-9_]{1,40}$/;
const RESERVED_SYSTEM_ROLES = new Set(['root', 'admin', 'anonymous', 'member', 'ldx_sysadmin', 'ldx_connector']);
const BUILTIN_LAYOUT_UIDS = new Set(['admin-layout-model', 'mobile-layout-model']);
const SHARED_CORE_PORTAL_SLUGS = new Set(['services', 'logistics', 'incidents', 'procurement']);
function isBusinessRoleName(roleName) {
  if (typeof roleName !== 'string') return false;
  const clean = roleName.trim();
  if (!BUSINESS_ROLE_RE.test(clean) && !LDX_ROLE_RE.test(clean)) return false;
  if (clean.startsWith('r_')) return false;
  return !RESERVED_SYSTEM_ROLES.has(clean);
}
const IMMUTABLE_WRITE_FIELDS = new Set(['id', 'createdAt', 'updatedAt', 'organizationId', 'identitySubject', 'userId']);
const VALID_CREATIVE_THEMES = new Set(['industrial-cockpit', 'emerald-ops', 'amber-alert', 'royal-indigo', 'clean-light']);
const VALID_QUERY_KINDS = new Set(['collection', 'telemetry', 'tasks', 'timeseries']);
const VALID_WIDGET_TYPES = new Set([
  'gauge', 'thermometer', 'timeseries-line', 'stage-pipeline', 'distribution-bars',
  'rule-callout', 'status-matrix', 'quick-actions', 'chatter', 'export-bar', 'voucher-actions',
]);
const SAFE_COL_RE = /^[a-zA-Z0-9_]{1,64}$/;
const NATIVE_SURFACE_ACTIONS = [
  'addField', 'addAction', 'addRecordAction',
  'updateSettings', 'setFieldLinkageRules', 'setFieldValueRules',
];

const MAX_SURFACE_CACHE_ENTRIES = 500;
const SURFACE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const surfaceRevisionStore = new Map();
const syncedSnapshotDbs = new WeakSet();

function setSurfaceRevisionEntry(key, value) {
  const now = Date.now();
  const tagged = { ...value, _cachedAtMs: now };
  if (surfaceRevisionStore.has(key)) surfaceRevisionStore.delete(key);
  surfaceRevisionStore.set(key, tagged);
  for (const [k, entry] of surfaceRevisionStore.entries()) {
    if (now - Number(entry?._cachedAtMs || 0) > SURFACE_CACHE_TTL_MS) {
      surfaceRevisionStore.delete(k);
    }
  }
  while (surfaceRevisionStore.size > MAX_SURFACE_CACHE_ENTRIES) {
    const oldestKey = surfaceRevisionStore.keys().next().value;
    if (oldestKey === undefined) break;
    surfaceRevisionStore.delete(oldestKey);
  }
}

function isSafeLocalPath(rawPath) {
  if (typeof rawPath !== 'string') return false;
  const trimmed = rawPath.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) return false;
  return !/[\r\n\0\\]/.test(trimmed) && !trimmed.includes('..');
}

function surfaceKey(portalSlug, pageTitle, organizationId = '') {
  const s = String(portalSlug || '').trim().toLowerCase();
  const p = String(pageTitle || '').trim().toLowerCase();
  const o = String(organizationId || '').trim();
  const base = p ? `${s}::${p}` : s;
  return o ? `${o}::${base}` : base;
}

const VALID_TYPED_SURFACE_SCOPES = new Set(['flowModels', 'collections', 'routes', 'portals', 'aiEmployees', 'workspace']);
const DEFAULT_BLUEPRINT_EXCLUDED_FIELDS = new Set([
  'id', 'createdAt', 'updatedAt', 'createdById', 'updatedById', 'deletedAt', 'identitySubject', 'createdBy', 'updatedBy',
]);
const DEFAULT_CORE_BUSINESS_COLLECTIONS = Object.freeze([
  'latticeStockLots', 'latticeOrders', 'latticeOrderLines', 'latticeEpodRecords',
  'latticeRequests', 'latticeServiceTickets', 'latticeIncidentCases', 'latticeParaDocuments',
  'latticeAssets', 'latticeEmployees', 'latticeDepartments', 'latticeLocations',
]);

const DEFAULT_INTERFACE_BY_TYPE = Object.freeze({
  string: { interface: 'input', component: 'Input', schemaType: 'string' },
  uid: { interface: 'input', component: 'Input', schemaType: 'string' },
  text: { interface: 'textarea', component: 'Input.TextArea', schemaType: 'string' },
  integer: { interface: 'integer', component: 'InputNumber', schemaType: 'number' },
  bigInt: { interface: 'integer', component: 'InputNumber', schemaType: 'number' },
  float: { interface: 'number', component: 'InputNumber', schemaType: 'number' },
  double: { interface: 'number', component: 'InputNumber', schemaType: 'number' },
  decimal: { interface: 'number', component: 'InputNumber', schemaType: 'number' },
  boolean: { interface: 'checkbox', component: 'Checkbox', schemaType: 'boolean' },
  date: { interface: 'datetime', component: 'DatePicker', schemaType: 'string' },
  dateOnly: { interface: 'datetime', component: 'DatePicker', schemaType: 'string' },
  datetime: { interface: 'datetime', component: 'DatePicker', schemaType: 'string' },
  json: { interface: 'json', component: 'Input.JSON', schemaType: 'object' },
  jsonb: { interface: 'json', component: 'Input.JSON', schemaType: 'object' },
  belongsTo: { interface: 'm2o', component: 'AssociationField', schemaType: 'object' },
  hasMany: { interface: 'o2m', component: 'AssociationField', schemaType: 'array' },
  hasOne: { interface: 'o2o', component: 'AssociationField', schemaType: 'object' },
  belongsToMany: { interface: 'm2m', component: 'AssociationField', schemaType: 'array' },
});

function inferCanonicalInterfaceSpec(fieldType, rawHintInterface = '', fieldName = '', hasEnum = false) {
  const hint = String(rawHintInterface || '').trim().toLowerCase();
  const baseSpec = DEFAULT_INTERFACE_BY_TYPE[String(fieldType || '').trim()] || {
    interface: 'input',
    component: 'Input',
    schemaType: 'string',
  };
  if (hint === 'date' || hint === 'datetime') return { interface: 'datetime', component: 'DatePicker', schemaType: 'string' };
  if (hint === 'boolean' || hint === 'checkbox') return { interface: 'checkbox', component: 'Checkbox', schemaType: 'boolean' };
  if (hint === 'textarea') return { interface: 'textarea', component: 'Input.TextArea', schemaType: 'string' };
  if (hint === 'integer') return { interface: 'integer', component: 'InputNumber', schemaType: 'number' };
  if (hint === 'number') return { interface: 'number', component: 'InputNumber', schemaType: 'number' };
  if (hint === 'select' || (hasEnum && String(fieldType || '') === 'string')) {
    return { interface: 'select', component: 'Select', schemaType: 'string' };
  }
  if (hint === 'json') return { interface: 'json', component: 'Input.JSON', schemaType: 'object' };
  if (hint === 'input') return { interface: 'input', component: 'Input', schemaType: 'string' };
  if (fieldName === 'status' && hasEnum) return { interface: 'select', component: 'Select', schemaType: 'string' };
  return baseSpec;
}

async function ensureCollectionFieldInterfaces(db, collectionNames = DEFAULT_CORE_BUSINESS_COLLECTIONS, valFn = readModelField) {
  if (!db || typeof db.getRepository !== 'function') return { updatedCount: 0, collections: [] };
  const readVal = typeof valFn === 'function' ? valFn : readModelField;
  let fieldsRepo = null;
  let colsRepo = null;
  try {
    fieldsRepo = db.getRepository('fields');
    colsRepo = db.getRepository('collections');
  } catch {
    return { updatedCount: 0, collections: [] };
  }
  if (!fieldsRepo || typeof fieldsRepo.find !== 'function') {
    return { updatedCount: 0, collections: [] };
  }

  const targets = Array.isArray(collectionNames)
    ? [...new Set(collectionNames.map((c) => String(c || '').trim()).filter((c) => SAFE_COL_RE.test(c)))]
    : [String(collectionNames || '').trim()].filter((c) => SAFE_COL_RE.test(c));
  if (!targets.length) return { updatedCount: 0, collections: [] };

  let updatedCount = 0;
  const touchedCollections = [];

  for (const colName of targets) {
    let fieldRows = [];
    try {
      fieldRows = (await fieldsRepo.find({ filter: { collectionName: colName }, limit: 200 })) || [];
    } catch {
      fieldRows = [];
    }
    let colUpdated = 0;
    for (const fRow of fieldRows) {
      const fName = String(readVal(fRow, 'name') || fRow?.name || '').trim();
      if (!fName || DEFAULT_BLUEPRINT_EXCLUDED_FIELDS.has(fName) || fName === 'organizationId') continue;
      const prevOpts = readVal(fRow, 'options') && typeof readVal(fRow, 'options') === 'object'
        ? { ...readVal(fRow, 'options') }
        : {};
      const topInterface = String(readVal(fRow, 'interface') || fRow?.interface || '').trim();
      const optInterface = String(prevOpts.interface || '').trim();
      const uiSchema = (readVal(fRow, 'uiSchema') && typeof readVal(fRow, 'uiSchema') === 'object'
        ? { ...readVal(fRow, 'uiSchema') }
        : (prevOpts.uiSchema && typeof prevOpts.uiSchema === 'object' ? { ...prevOpts.uiSchema } : {}));
      if (topInterface && uiSchema['x-component']) continue;

      const fType = String(readVal(fRow, 'type') || fRow?.type || 'string').trim();
      const hasEnum = Boolean((Array.isArray(readVal(fRow, 'enum')) && readVal(fRow, 'enum').length) || (Array.isArray(prevOpts.enum) && prevOpts.enum.length) || (Array.isArray(uiSchema.enum) && uiSchema.enum.length));
      const spec = inferCanonicalInterfaceSpec(fType, topInterface || optInterface || uiSchema.interface, fName, hasEnum);
      const nextInterface = topInterface || optInterface || spec.interface;
      const nextUiSchema = {
        ...uiSchema,
        type: uiSchema.type || spec.schemaType,
        title: uiSchema.title || readVal(fRow, 'title') || fName,
        'x-component': uiSchema['x-component'] || spec.component,
      };
      const patch = {
        interface: nextInterface,
        uiSchema: nextUiSchema,
        options: {
          ...prevOpts,
          interface: nextInterface,
          uiSchema: nextUiSchema,
        },
      };
      try {
        if (typeof fRow.update === 'function') {
          await fRow.update(patch);
        } else if (typeof fieldsRepo.update === 'function') {
          await fieldsRepo.update({ filter: { collectionName: colName, name: fName }, values: patch });
        } else {
          Object.assign(fRow, patch);
        }
        colUpdated += 1;
        updatedCount += 1;
      } catch {
        // Non-fatal in minimal test mocks
      }
    }
    if (colUpdated > 0) {
      touchedCollections.push(colName);
      try {
        const colRow = colsRepo && typeof colsRepo.findOne === 'function'
          ? await colsRepo.findOne({ filter: { name: colName }, appends: ['fields'] })
          : null;
        if (typeof colRow?.load === 'function') {
          await colRow.load({ resetFields: true });
        } else {
          const liveCol = db.getCollection?.(colName);
          if (typeof liveCol?.refresh === 'function') await liveCol.refresh();
        }
      } catch {
        // Non-fatal in mock harnesses
      }
    }
  }
  return { updatedCount, collections: touchedCollections };
}

let cachedComposerFieldGroups = undefined;
function getStudioComposerFieldGroups() {
  if (cachedComposerFieldGroups !== undefined) return cachedComposerFieldGroups;
  try {
    const mod = require('../../../plugin-dxos-studio/src/server/portal-composer.js');
    cachedComposerFieldGroups = mod?.COLLECTION_FIELD_GROUPS || null;
  } catch {
    cachedComposerFieldGroups = null;
  }
  return cachedComposerFieldGroups;
}

async function buildBlueprintCollectionDefaults(collectionsInput, db = null, valFn = readModelField) {
  const readVal = typeof valFn === 'function' ? valFn : readModelField;
  const entries = [];
  if (typeof collectionsInput === 'string') {
    if (collectionsInput.trim()) entries.push({ collectionName: collectionsInput.trim(), fields: [] });
  } else if (Array.isArray(collectionsInput)) {
    for (const item of collectionsInput) {
      if (typeof item === 'string') {
        if (item.trim()) entries.push({ collectionName: item.trim(), fields: [] });
      } else if (item && typeof item === 'object') {
        const colName = String(item.collectionName || item.name || '').trim();
        const rawFields = Array.isArray(item.fields)
          ? item.fields
          : (Array.isArray(item.normalizedFields) ? item.normalizedFields : []);
        if (colName) entries.push({ collectionName: colName, fields: rawFields });
      }
    }
  } else if (collectionsInput && typeof collectionsInput === 'object') {
    for (const [colName, rawFields] of Object.entries(collectionsInput)) {
      const cleanName = String(colName || '').trim();
      if (cleanName) entries.push({ collectionName: cleanName, fields: Array.isArray(rawFields) ? rawFields : [] });
    }
  }

  const mergedByCol = new Map();
  for (const entry of entries) {
    if (!SAFE_COL_RE.test(entry.collectionName)) continue;
    if (!mergedByCol.has(entry.collectionName)) {
      mergedByCol.set(entry.collectionName, []);
    }
    if (entry.fields.length) {
      mergedByCol.get(entry.collectionName).push(...entry.fields);
    }
  }

  const collections = {};
  for (const [colName, explicitFields] of mergedByCol.entries()) {
    let liveDbFields = [];
    const repoMetaByName = new Map();
    if (db) {
      if (typeof db.getRepository === 'function') {
        try {
          const fieldsRepoDirect = db.getRepository('fields');
          let directRows = fieldsRepoDirect && typeof fieldsRepoDirect.find === 'function'
            ? ((await fieldsRepoDirect.find({ filter: { collectionName: colName }, limit: 500 })) || [])
            : [];
          if (!directRows.length) {
            const meta = await loadCollectionFieldsMeta(db, colName, readVal);
            directRows = meta.fieldList || [];
          }
          for (const rf of directRows) {
            const rfName = String(readVal(rf, 'name') || rf?.name || '').trim();
            if (rfName) repoMetaByName.set(rfName, rf);
          }
          liveDbFields = directRows;
        } catch {
          // Non-fatal in minimal test mocks
        }
      }
      const liveCol = db.getCollection?.(colName);
      if (liveCol?.fields) {
        const memFields = liveCol.fields instanceof Map
          ? [...liveCol.fields.values()]
          : (Array.isArray(liveCol.fields) ? liveCol.fields : []);
        if (memFields.length) {
          const mergedMem = [];
          const seenMem = new Set();
          for (const mf of memFields) {
            const mName = String(readVal(mf, 'name') || mf?.name || '').trim();
            if (!mName) continue;
            seenMem.add(mName);
            const rf = repoMetaByName.get(mName);
            if (rf && typeof mf === 'object' && mf !== null) {
              const memOpts = readVal(mf, 'options') || mf?.options || {};
              const rfOpts = readVal(rf, 'options') || rf?.options || {};
              const memUi = readVal(mf, 'uiSchema') || mf?.uiSchema || {};
              const rfUi = readVal(rf, 'uiSchema') || rf?.uiSchema || {};
              const mergedIface = String(
                readVal(mf, 'interface') || mf?.interface || memOpts?.interface
                || readVal(rf, 'interface') || rf?.interface || rfOpts?.interface || '',
              ).trim();
              const mergedHidden = Boolean(
                readVal(mf, 'hidden') === true || mf?.hidden === true || memOpts?.hidden === true
                || readVal(rf, 'hidden') === true || rf?.hidden === true || rfOpts?.hidden === true,
              );
              mergedMem.push({
                name: mName,
                type: String(readVal(mf, 'type') || mf?.type || readVal(rf, 'type') || rf?.type || '').trim(),
                interface: mergedIface,
                hidden: mergedHidden,
                deprecated: Boolean(
                  readVal(mf, 'deprecated') === true || mf?.deprecated === true
                  || readVal(rf, 'deprecated') === true || rf?.deprecated === true,
                ),
                uiSchema: { ...rfUi, ...memUi },
                options: { ...rfOpts, ...memOpts },
              });
            } else {
              mergedMem.push(mf);
            }
          }
          for (const [rfName, rf] of repoMetaByName.entries()) {
            if (!seenMem.has(rfName)) mergedMem.push(rf);
          }
          liveDbFields = mergedMem;
        }
      }
    }

    const explicitNames = new Set();
    const combinedFields = [];
    for (const ef of explicitFields) {
      const eName = typeof ef === 'string'
        ? ef.trim()
        : String(readVal(ef, 'name') || ef?.name || '').trim();
      if (eName) explicitNames.add(eName);
      combinedFields.push({ src: ef, fromDb: false });
    }
    for (const df of liveDbFields) {
      combinedFields.push({ src: df, fromDb: true });
    }

    const fieldNames = [];
    const seen = new Set();
    let includeOrgInMetaGroup = false;

    for (const item of combinedFields) {
      const f = item.src;
      const fname = typeof f === 'string'
        ? f.trim()
        : String(readVal(f, 'name') || f?.name || '').trim();
      if (!fname || DEFAULT_BLUEPRINT_EXCLUDED_FIELDS.has(fname)) continue;
      if (!/^[a-zA-Z0-9_]{1,64}$/.test(fname)) continue;

      const isObj = typeof f === 'object' && f !== null;
      const uiSchema = isObj ? (readVal(f, 'uiSchema') || f?.uiSchema || {}) : {};
      const opts = isObj ? (readVal(f, 'options') || f?.options || {}) : {};
      const fInterface = isObj
        ? String(readVal(f, 'interface') || f?.interface || opts?.interface || '').trim()
        : '';
      const fType = isObj ? String(readVal(f, 'type') || f?.type || '').trim() : '';
      const isHidden = Boolean(isObj && (readVal(f, 'hidden') === true || f?.hidden === true || opts?.hidden === true));
      const isDeprecated = Boolean(
        isObj && (
          readVal(f, 'deprecated') === true
          || f?.deprecated === true
          || uiSchema?.deprecated === true
          || uiSchema?.['x-hidden'] === true
          || opts?.deprecated === true
        ),
      );
      if (isDeprecated || fType === 'sort' || fInterface === 'sort') continue;

      // Tenant column: include in a separate metadata group when present in DB & not hidden/deprecated
      if (fname === 'organizationId') {
        if (item.fromDb && !isHidden) {
          includeOrgInMetaGroup = true;
        }
        continue;
      }

      if (item.fromDb) {
        if (isHidden) continue;
        // Skip DB fields without UI interface unless explicitly requested by caller
        if (liveDbFields.length && !fInterface && !explicitNames.has(fname)) {
          const isExplicitObjHasInterface = Boolean(fInterface);
          if (!isExplicitObjHasInterface) continue;
        }
      }

      if (!seen.has(fname)) {
        seen.add(fname);
        fieldNames.push(fname);
      }
    }

    const finalFields = fieldNames.length ? fieldNames : ['code', 'name', 'status'];
    const safeKey = colName.replace(/[^a-zA-Z0-9_-]/g, '-');
    const fieldGroups = [
      {
        key: `fg-${safeKey}-main`,
        title: 'Thông tin chính',
        fields: finalFields.map((field) => ({ field })),
      },
    ];
    if (includeOrgInMetaGroup && !seen.has('organizationId')) {
      fieldGroups.push({
        key: `fg-${safeKey}-meta`,
        title: 'Thông tin hệ thống & bổ sung',
        fields: [{ field: 'organizationId' }],
      });
    }
    collections[colName] = { fieldGroups };
  }

  return { collections };
}

function normalizeSurfaceScopes(portalSlug, rawScopes) {
  const cleanSlug = String(portalSlug || '').trim().toLowerCase();
  const base = Array.isArray(rawScopes)
    ? rawScopes.map((s) => String(s || '').trim()).filter((s) => VALID_TYPED_SURFACE_SCOPES.has(s))
    : [];
  const scopes = base.length ? [...new Set(base)] : ['flowModels'];
  if (cleanSlug === 'workspace' && !scopes.includes('workspace')) {
    scopes.push('workspace');
  }
  return scopes;
}

function bumpSurfaceRevision(portalSlug, { organizationId = '', pageTitle = '', blockCount, layoutSignature, lastMutatedUid = null, gridUid = null, tabUid = null, message = 'AI Architect vừa cập nhật giao diện trực tiếp', scopes = null } = {}) {
  const org = String(organizationId || '').trim();
  const normalizedScopes = normalizeSurfaceScopes(portalSlug, scopes);
  const keys = [surfaceKey(portalSlug, '', org), ...(pageTitle ? [surfaceKey(portalSlug, pageTitle, org)] : [])];
  let nextState = null;
  for (const key of keys) {
    const prev = surfaceRevisionStore.get(key) || { revision: 1 };
    nextState = {
      ...(org ? { organizationId: org } : {}),
      portalSlug,
      pageTitle: pageTitle || prev.pageTitle || null,
      revision: Number(prev.revision || 1) + 1,
      blockCount: blockCount ?? prev.blockCount ?? 0,
      layoutSignature: layoutSignature ?? prev.layoutSignature ?? '',
      lastMutatedUid: lastMutatedUid || prev.lastMutatedUid || null,
      ...(gridUid ? { gridUid } : {}),
      ...(tabUid ? { tabUid } : {}),
      scopes: normalizedScopes,
      message,
      updatedAt: new Date().toISOString(),
    };
    setSurfaceRevisionEntry(key, nextState);
  }
  if (nextState) publishSurfaceUpdate(portalSlug, nextState);
  return nextState;
}

async function ensureUiSnapshotsReady(db) {
  if (!db || syncedSnapshotDbs.has(db)) return;
  syncedSnapshotDbs.add(db);
  try {
    const col = db.getCollection?.('latticeUiSnapshots');
    if (col && typeof col.sync === 'function') await col.sync({ force: false });
    const colRepo = db.getRepository?.('collections');
    if (colRepo && typeof colRepo.db2cm === 'function' && !(await colRepo.findOne({ filter: { name: 'latticeUiSnapshots' } }))) {
      await colRepo.db2cm('latticeUiSnapshots');
    }
  } catch {
    // Non-fatal in mock test harnesses without Sequelize sync
  }
}

async function collectPortalRouteSet(db, portalSlug) {
  const layoutUid = `ldx-portal-${portalSlug}`;
  const routesRepo = db?.getRepository?.('desktopRoutes');
  const linksRepo = db?.getRepository?.('desktopRoutesUiLayouts');
  const links = linksRepo ? ((await linksRepo.find({ filter: { uiLayoutUid: layoutUid }, limit: 5000 })) || []) : [];
  let routes = [];
  if (routesRepo) {
    try { routes = (await routesRepo.find({ appends: ['uiLayouts'], limit: 5000 })) || []; }
    catch { routes = (await routesRepo.find({ limit: 5000 })) || []; }
    // Defense-in-depth: ensure every route linked to this portal layout (and its children) is present even past any repo row cap
    const linkedIds = links.map((l) => (typeof l?.get === 'function' ? l.get('desktopRouteId') : l?.desktopRouteId)).filter((id) => id != null);
    if (linkedIds.length) {
      const seen = new Set(routes.map((r) => String(typeof r?.get === 'function' ? r.get('id') : r?.id)));
      const missingIds = linkedIds.filter((id) => !seen.has(String(id)));
      if (missingIds.length) {
        let extra = [];
        try { extra = (await routesRepo.find({ filter: { id: { $in: missingIds } }, appends: ['uiLayouts'], limit: missingIds.length + 50 })) || []; }
        catch {
          try { extra = (await routesRepo.find({ filter: { id: { $in: missingIds } }, limit: missingIds.length + 50 })) || []; }
          catch { extra = []; }
        }
        for (const r of extra) {
          const rid = String(typeof r?.get === 'function' ? r.get('id') : r?.id);
          if (!seen.has(rid)) {
            routes.push(r);
            seen.add(rid);
          }
        }
        let childExtra = [];
        try { childExtra = (await routesRepo.find({ filter: { parentId: { $in: linkedIds } }, limit: 1000 })) || []; }
        catch { childExtra = []; }
        for (const r of childExtra) {
          const rid = String(typeof r?.get === 'function' ? r.get('id') : r?.id);
          if (!seen.has(rid)) {
            routes.push(r);
            seen.add(rid);
          }
        }
      }
    }
  }
  return { layoutUid, routes, links };
}

function resolvePortalRoutes(routes, links, layoutUid, val) {
  const directIds = new Set(links.filter((l) => val(l, 'uiLayoutUid') === layoutUid).map((l) => String(val(l, 'desktopRouteId'))));
  const inPortal = [];
  const inPortalIds = new Set();

  for (const r of routes) {
    const rid = String(val(r, 'id'));
    const layouts = val(r, 'uiLayouts');
    const matchesDirect = val(r, 'uiLayoutUid') === layoutUid
      || val(r, 'layoutUid') === layoutUid
      || directIds.has(rid)
      || (Array.isArray(layouts) && layouts.some((l) => val(l, 'uid') === layoutUid));
    if (matchesDirect) {
      inPortal.push(r);
      inPortalIds.add(rid);
    }
  }

  let grew = true;
  while (grew) {
    grew = false;
    for (const r of routes) {
      const rid = String(val(r, 'id'));
      const pid = val(r, 'parentId');
      if (!inPortalIds.has(rid) && pid != null && inPortalIds.has(String(pid))) {
        inPortal.push(r);
        inPortalIds.add(rid);
        grew = true;
      }
    }
  }
  return inPortal;
}

function normalizePageTitle(input) {
  return stripVietnameseDiacritics(String(input || ''))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function findPortalTargetPageWithMeta(portalRoutes, routes, pageTitle, val) {
  const tabsPageIds = new Set(
    (Array.isArray(routes) ? routes : [])
      .filter((r) => val(r, 'type') === 'tabs' && val(r, 'parentId') != null)
      .map((r) => String(val(r, 'parentId'))),
  );
  const pages = portalRoutes.filter((r) => ['flowPage', 'page'].includes(val(r, 'type')));
  const readSortOrder = (r) => {
    const rawSort = val(r, 'sort');
    if (rawSort === null || rawSort === undefined || rawSort === '') return Number.MAX_SAFE_INTEGER;
    const num = Number(rawSort);
    return Number.isFinite(num) ? num : Number.MAX_SAFE_INTEGER;
  };
  const rankedPages = pages.slice().sort((a, b) => {
    const sortDiff = readSortOrder(a) - readSortOrder(b);
    if (sortDiff !== 0) return sortDiff;
    const aHasTabs = tabsPageIds.has(String(val(a, 'id'))) ? 0 : 1;
    const bHasTabs = tabsPageIds.has(String(val(b, 'id'))) ? 0 : 1;
    if (aHasTabs !== bHasTabs) return aHasTabs - bHasTabs;
    const aId = Number(val(a, 'id')) || 0;
    const bId = Number(val(b, 'id')) || 0;
    return aId - bId;
  });
  const availablePages = rankedPages.map((p) => ({
    id: val(p, 'id'),
    title: val(p, 'title') || null,
    schemaUid: val(p, 'schemaUid') || null,
    sort: val(p, 'sort') ?? null,
    hasTabs: tabsPageIds.has(String(val(p, 'id'))),
  }));

  const cleanRequested = pageTitle ? String(pageTitle).trim() : '';
  if (cleanRequested) {
    const q = normalizePageTitle(cleanRequested);
    const exactMatch = rankedPages.find((p) => normalizePageTitle(val(p, 'title')) === q);
    if (exactMatch) {
      return { pageRoute: exactMatch, requestedPageTitle: cleanRequested, matchedRequestedTitle: true, availablePages, tabsPageIds };
    }
    const subMatch = rankedPages.find((p) => normalizePageTitle(val(p, 'title')).includes(q));
    if (subMatch) {
      return { pageRoute: subMatch, requestedPageTitle: cleanRequested, matchedRequestedTitle: true, availablePages, tabsPageIds };
    }
  }

  const landingPage = rankedPages[0];
  if (landingPage) {
    return { pageRoute: landingPage, requestedPageTitle: cleanRequested || null, matchedRequestedTitle: !cleanRequested, availablePages, tabsPageIds };
  }
  for (const r of portalRoutes) {
    const children = val(r, 'children');
    if (Array.isArray(children)) {
      const childPage = children.find((c) => ['flowPage', 'page'].includes(val(c, 'type')));
      if (childPage) {
        return { pageRoute: childPage, requestedPageTitle: cleanRequested || null, matchedRequestedTitle: !cleanRequested, availablePages, tabsPageIds };
      }
    }
  }
  const parentFallback = routes.find((r) => ['flowPage', 'page'].includes(val(r, 'type')) && portalRoutes.some((p) => String(val(p, 'id')) === String(val(r, 'parentId')))) || null;
  return { pageRoute: parentFallback, requestedPageTitle: cleanRequested || null, matchedRequestedTitle: !cleanRequested && Boolean(parentFallback), availablePages, tabsPageIds };
}

function findPortalTargetPage(portalRoutes, routes, pageTitle, val) {
  return findPortalTargetPageWithMeta(portalRoutes, routes, pageTitle, val).pageRoute;
}

function buildGridLayoutV2({ rows = {}, sizes = {}, rowOrder = [] } = {}) {
  const safeRows = rows && typeof rows === 'object' ? rows : {};
  const safeSizes = sizes && typeof sizes === 'object' ? sizes : {};
  const order = Array.isArray(rowOrder) && rowOrder.length ? rowOrder : Object.keys(safeRows);
  const v2Rows = [];
  for (let rIdx = 0; rIdx < order.length; rIdx += 1) {
    const rk = String(order[rIdx] || `dxos_row_${rIdx}`);
    const cols = Array.isArray(safeRows[rk]) ? safeRows[rk] : [];
    if (!cols.length) continue;
    const rowSizes = Array.isArray(safeSizes[rk]) ? safeSizes[rk] : [];
    const defaultSpan = Math.max(1, Math.floor(24 / cols.length));
    const cells = cols.map((col, cIdx) => {
      const items = (Array.isArray(col) ? col : [col]).filter(Boolean);
      return {
        id: `${rk}:cell:${cIdx}`,
        items,
      };
    });
    const cellSizes = cols.map((_, cIdx) => {
      const raw = Number(rowSizes[cIdx]);
      return Number.isFinite(raw) && raw > 0 ? raw : defaultSpan;
    });
    v2Rows.push({
      id: rk,
      cells,
      sizes: cellSizes,
    });
  }
  return { version: 2, rows: v2Rows };
}

function deriveLegacyFromV2Layout(v2Layout) {
  if (!v2Layout || v2Layout.version !== 2 || !Array.isArray(v2Layout.rows)) return null;
  const rows = {};
  const sizes = {};
  const rowOrder = [];
  v2Layout.rows.forEach((rowObj, idx) => {
    if (!rowObj || typeof rowObj !== 'object') return;
    const rk = String(rowObj.id || `dxos_row_${idx}`);
    const cells = Array.isArray(rowObj.cells) ? rowObj.cells : [];
    if (!cells.length) return;
    const cols = cells.map((cell) => (Array.isArray(cell?.items) ? cell.items.filter(Boolean) : []));
    const defaultSpan = Math.max(1, Math.floor(24 / cols.length));
    const rawSizes = Array.isArray(rowObj.sizes) ? rowObj.sizes : [];
    const spans = cols.map((_, cIdx) => {
      const s = Number(rawSizes[cIdx]);
      return Number.isFinite(s) && s > 0 ? s : defaultSpan;
    });
    rows[rk] = cols;
    sizes[rk] = spans;
    rowOrder.push(rk);
  });
  return rowOrder.length ? { rows, sizes, rowOrder, layout: v2Layout } : null;
}

function extractGridBlockUids(grid) {
  const rawStepParams = readModelField(grid, 'stepParams');
  const stepParams = rawStepParams && typeof rawStepParams === 'object' ? rawStepParams : {};
  const rawProps = readModelField(grid, 'props');
  const props = rawProps && typeof rawProps === 'object' ? rawProps : {};
  const rawSubModels = readModelField(grid, 'subModels');
  const gsLayout = stepParams?.gridSettings?.grid;
  const hasGsLegacy = Boolean(
    gsLayout
    && typeof gsLayout === 'object'
    && (
      (Array.isArray(gsLayout.rowOrder) && gsLayout.rowOrder.length > 0)
      || (gsLayout.rows && typeof gsLayout.rows === 'object' && Object.keys(gsLayout.rows).length > 0)
    ),
  );
  const hasGsV2 = Boolean(gsLayout?.layout?.version === 2 && Array.isArray(gsLayout.layout.rows) && gsLayout.layout.rows.length > 0);
  const rawLayout = (hasGsLegacy || hasGsV2) ? gsLayout : props;
  const v2Source = (hasGsLegacy || hasGsV2) ? gsLayout?.layout : props?.layout;
  const v2Derived = (v2Source?.version === 2 && Array.isArray(v2Source.rows))
    ? deriveLegacyFromV2Layout(v2Source)
    : null;
  const hasRawLegacy = Boolean(
    rawLayout
    && typeof rawLayout === 'object'
    && (
      (Array.isArray(rawLayout.rowOrder) && rawLayout.rowOrder.length > 0)
      || (rawLayout.rows && typeof rawLayout.rows === 'object' && Object.keys(rawLayout.rows).length > 0)
    ),
  );
  const countLayoutUids = (lay) => {
    if (!lay || typeof lay !== 'object') return 0;
    const order = Array.isArray(lay.rowOrder) && lay.rowOrder.length ? lay.rowOrder : Object.keys(lay.rows || {});
    let count = 0;
    for (const rk of order) {
      const cols = lay.rows?.[rk];
      if (!Array.isArray(cols)) continue;
      for (const col of cols) {
        for (const uid of Array.isArray(col) ? col : []) {
          if (uid) count += 1;
        }
      }
    }
    return count;
  };
  const legacyCount = hasRawLegacy ? countLayoutUids(rawLayout) : 0;
  const v2Count = v2Derived ? countLayoutUids(v2Derived) : 0;
  const layout = (v2Derived && (!hasRawLegacy || v2Count > legacyCount))
    ? v2Derived
    : (rawLayout && typeof rawLayout === 'object' ? rawLayout : {});
  const rowOrder = Array.isArray(layout.rowOrder) && layout.rowOrder.length
    ? layout.rowOrder
    : Object.keys(layout.rows || {});
  const ordered = [];
  const seen = new Set();
  for (const rowKey of rowOrder) {
    const cols = layout.rows?.[rowKey];
    if (!Array.isArray(cols)) continue;
    for (const col of cols) {
      for (const uid of Array.isArray(col) ? col : []) {
        if (uid && !seen.has(uid)) {
          seen.add(uid);
          ordered.push(uid);
        }
      }
    }
  }
  for (const item of Array.isArray(rawSubModels?.items) ? rawSubModels.items : []) {
    const itemUid = readModelField(item, 'uid');
    if (itemUid && !seen.has(itemUid)) {
      seen.add(itemUid);
      ordered.push(itemUid);
    }
  }
  return { ordered, layout };
}

function computeLayoutSignature(grid) {
  if (!grid) return '';
  const { ordered, layout } = extractGridBlockUids(grid);
  const rowOrder = Array.isArray(layout.rowOrder) ? layout.rowOrder : Object.keys(layout.rows || {});
  const rowParts = rowOrder.map((rk) => {
    const cols = Array.isArray(layout.rows?.[rk]) ? layout.rows[rk] : [];
    const spans = Array.isArray(layout.sizes?.[rk]) ? layout.sizes[rk] : [];
    return cols.map((col, idx) => `${(Array.isArray(col) ? col : []).join('+')}@${spans[idx] || 24}`).join('|');
  });
  return `${ordered.length}:${rowParts.join(';')}`;
}

function normalizeGridState(_grid, blockUids) {
  const rows = {};
  const sizes = {};
  const rowOrder = [];
  blockUids.forEach((uid, idx) => {
    const key = `dxos_row_${idx}`;
    rows[key] = [[uid]];
    sizes[key] = [24];
    rowOrder.push(key);
  });
  return { rows, sizes, rowOrder };
}

function computeMultiColumnGrid(rowsLayout, failTool) {
  if (!Array.isArray(rowsLayout) || !rowsLayout.length) {
    throw failTool('ROWS_LAYOUT_INVALID', 400, 'Cần rowsLayout là mảng các hàng không rỗng.');
  }
  const rows = {};
  const sizes = {};
  const rowOrder = [];
  rowsLayout.forEach((rowItems, idx) => {
    const rawList = Array.isArray(rowItems)
      ? rowItems
      : Array.isArray(rowItems?.columns)
        ? rowItems.columns
        : Array.isArray(rowItems?.cols)
          ? rowItems.cols
          : [rowItems];
    const colsRaw = rawList;
    if (!colsRaw.length) return;
    const key = `dxos_row_${idx}`;
    const colEntries = [];
    let assignedSum = 0;
    let unsizedCount = 0;
    for (const item of colsRaw) {
      let colUids = [];
      let spanVal = null;
      if (Array.isArray(item)) {
        colUids = item.map((u) => String(u || '').trim()).filter(Boolean);
      } else if (item && typeof item === 'object' && (Array.isArray(item.uids) || Array.isArray(item.blockUids))) {
        const srcUids = Array.isArray(item.uids) ? item.uids : item.blockUids;
        colUids = srcUids.map((u) => String(u || '').trim()).filter(Boolean);
        spanVal = item.span != null ? Number(item.span) : null;
      } else {
        const uid = typeof item === 'string' ? item.trim() : String(item?.uid || item?.blockUid || '').trim();
        if (uid) colUids = [uid];
        spanVal = typeof item === 'object' && item?.span != null ? Number(item.span) : null;
      }
      if (!colUids.length) throw failTool('ROW_UID_INVALID', 400, 'Mỗi cột trong rowsLayout phải có uid hợp lệ.');
      if (spanVal != null) {
        if (!Number.isFinite(spanVal) || spanVal <= 0 || spanVal > 24) {
          throw failTool('ROW_SPAN_INVALID', 400, `Span "${spanVal}" phải trong khoảng 1..24.`);
        }
        assignedSum += Math.round(spanVal);
      } else {
        unsizedCount += 1;
      }
      colEntries.push({ uids: colUids, span: spanVal != null ? Math.round(spanVal) : null });
    }
    if (assignedSum > 24) throw failTool('ROW_SPAN_OVERFLOW', 400, 'Tổng span trên 1 hàng không được vượt quá 24.');
    const remaining = Math.max(unsizedCount, 24 - assignedSum);
    const defaultSpan = unsizedCount > 0 ? Math.max(1, Math.floor(remaining / unsizedCount)) : 0;
    let used = assignedSum;
    let remIdx = 0;
    rows[key] = colEntries.map((c) => c.uids);
    sizes[key] = colEntries.map((c) => {
      if (c.span != null) return c.span;
      remIdx += 1;
      if (remIdx === unsizedCount) return Math.max(1, 24 - used);
      used += defaultSpan;
      return defaultSpan;
    });
    rowOrder.push(key);
  });
  return { rows, sizes, rowOrder };
}

async function resolveWorkspaceHomeGrid(db, pageTitle, val) {
  const flowModelsRepo = db?.getRepository?.('flowModels');
  const routesRepo = db?.getRepository?.('desktopRoutes');
  let routes = [];
  if (routesRepo && typeof routesRepo.find === 'function') {
    try { routes = (await routesRepo.find({ limit: 5000 })) || []; }
    catch { routes = []; }
  }
  let pageRoute = routes.find((r) => (
    val(r, 'schemaUid') === 'ldx-workspace-home-page'
    || val(r, 'schemaUid') === 'lattice-workspace'
    || val(r, 'path') === '/admin/lattice-workspace'
  )) || null;
  let tabRoute = pageRoute
    ? (routes.find((r) => String(val(r, 'parentId')) === String(val(pageRoute, 'id')) && val(r, 'type') === 'tabs') || null)
    : null;
  if (!tabRoute) {
    tabRoute = routes.find((r) => val(r, 'schemaUid') === 'ldx-workspace-home-tab') || null;
  }
  const tabSchemaUid = val(tabRoute, 'schemaUid') || 'ldx-workspace-home-tab';

  let grid = null;
  if (flowModelsRepo) {
    if (typeof flowModelsRepo.findModelById === 'function') {
      grid = await flowModelsRepo.findModelById('ldx-workspace-home-grid');
    }
    if (!grid && typeof flowModelsRepo.findOne === 'function') {
      grid = await flowModelsRepo.findOne({ filter: { uid: 'ldx-workspace-home-grid' } });
    }
    if (!grid && tabSchemaUid && typeof flowModelsRepo.findModelByParentId === 'function') {
      grid = await flowModelsRepo.findModelByParentId(tabSchemaUid, { subKey: 'grid' });
    }
    if (grid && !readModelField(grid, 'subModels') && typeof flowModelsRepo.find === 'function') {
      const gridUid = readModelField(grid, 'uid') || 'ldx-workspace-home-grid';
      const children = (await flowModelsRepo.find({ filter: { parentId: gridUid }, limit: 200 })) || [];
      if (typeof grid.set === 'function') {
        grid.set('subModels', { items: children });
      } else {
        grid = { ...grid, subModels: { items: children } };
      }
    }
  }

  if (!pageRoute && (grid || tabRoute)) {
    pageRoute = {
      id: null,
      title: 'Công việc của tôi',
      type: 'flowPage',
      schemaUid: 'ldx-workspace-home-page',
    };
  }

  const homeTitle = val(pageRoute, 'title') || 'Công việc của tôi';
  const availablePages = pageRoute ? [{
    id: val(pageRoute, 'id') ?? null,
    title: homeTitle,
    schemaUid: val(pageRoute, 'schemaUid') || 'ldx-workspace-home-page',
    sort: val(pageRoute, 'sort') ?? null,
    hasTabs: Boolean(tabRoute || tabSchemaUid),
  }] : [];

  const cleanRequested = pageTitle ? String(pageTitle).trim() : '';
  let matchedRequestedTitle = true;
  if (cleanRequested) {
    const q = normalizePageTitle(cleanRequested);
    const aliases = [normalizePageTitle(homeTitle), 'cong viec cua toi', 'trang chu', 'workspace', 'home'].filter(Boolean);
    matchedRequestedTitle = Boolean(pageRoute) && aliases.some((a) => a === q || (q.length >= 3 && (a.includes(q) || q.includes(a))));
  }

  return {
    flowModelsRepo,
    layoutUid: 'ldx-portal-workspace',
    portalRoutes: [pageRoute, tabRoute].filter(Boolean),
    pageRoute: matchedRequestedTitle ? pageRoute : null,
    tabRoute: matchedRequestedTitle ? tabRoute : null,
    tabSchemaUid: matchedRequestedTitle ? tabSchemaUid : null,
    grid: matchedRequestedTitle ? grid : null,
    requestedPageTitle: cleanRequested || null,
    matchedRequestedTitle,
    availablePages,
  };
}

async function resolvePageGrid(db, portalSlug, pageTitle, val) {
  if (String(portalSlug || '').trim().toLowerCase() === 'workspace') {
    return resolveWorkspaceHomeGrid(db, pageTitle, val);
  }
  const flowModelsRepo = db?.getRepository?.('flowModels');
  const { layoutUid, routes, links } = await collectPortalRouteSet(db, portalSlug);
  const portalRoutes = resolvePortalRoutes(routes, links, layoutUid, val);
  const pageMatch = findPortalTargetPageWithMeta(portalRoutes, routes, pageTitle, val);
  const pageRoute = pageMatch.pageRoute;
  if (!flowModelsRepo || !pageRoute) {
    return {
      flowModelsRepo,
      layoutUid,
      portalRoutes,
      pageRoute,
      tabRoute: null,
      tabSchemaUid: null,
      grid: null,
      requestedPageTitle: pageMatch.requestedPageTitle,
      matchedRequestedTitle: pageMatch.matchedRequestedTitle,
      availablePages: pageMatch.availablePages,
    };
  }
  const pageId = String(val(pageRoute, 'id'));
  const tabRoute = routes.find((r) => String(val(r, 'parentId')) === pageId && val(r, 'type') === 'tabs') || null;
  const tabSchemaUid = val(tabRoute, 'schemaUid') || val(pageRoute, 'schemaUid') || val(pageRoute, 'pageUid') || null;
  const grid = tabSchemaUid && typeof flowModelsRepo.findModelByParentId === 'function'
    ? await flowModelsRepo.findModelByParentId(tabSchemaUid, { subKey: 'grid' })
    : null;
  return {
    flowModelsRepo,
    layoutUid,
    portalRoutes,
    pageRoute,
    tabRoute,
    tabSchemaUid,
    grid,
    requestedPageTitle: pageMatch.requestedPageTitle,
    matchedRequestedTitle: pageMatch.matchedRequestedTitle,
    availablePages: pageMatch.availablePages,
  };
}

async function hydrateFlowModel(flowModelsRepo, uid, subItemsMap) {
  if (typeof flowModelsRepo?.findModelById === 'function') {
    const m = await flowModelsRepo.findModelById(uid);
    if (m) return m;
  }
  if (typeof flowModelsRepo?.findOne === 'function') {
    const row = await flowModelsRepo.findOne({ filter: { uid } });
    if (row) return row;
  }
  return subItemsMap?.get?.(uid) || null;
}

function readModelField(model, key) {
  if (!model || typeof model !== 'object') return undefined;
  return typeof model.get === 'function' ? model.get(key) : model[key];
}

function readFlowModelMeta(model, uid) {
  const rawOpts = readModelField(model, 'options');
  const opts = rawOpts && typeof rawOpts === 'object' ? rawOpts : {};
  const rawProps = readModelField(model, 'props');
  const props = (rawProps && typeof rawProps === 'object' ? rawProps : null) || opts.props || {};
  const rawStepParams = readModelField(model, 'stepParams');
  const stepParams = (rawStepParams && typeof rawStepParams === 'object' ? rawStepParams : null) || opts.stepParams || {};
  const rawDecoratorProps = readModelField(model, 'decoratorProps');
  const decoratorProps = (rawDecoratorProps && typeof rawDecoratorProps === 'object' ? rawDecoratorProps : null) || opts.decoratorProps || null;
  const resourceInit = stepParams?.resourceSettings?.init || {};
  const useName = readModelField(model, 'use') || opts.use || 'UnknownModel';
  const isDxosBlock = String(useName).startsWith('Dxos');
  const title = isDxosBlock
    ? (props?.title
      || stepParams?.dxosBlockSettings?.config?.title
      || stepParams?.cardSettings?.titleDescription?.title
      || stepParams?.cardSettings?.title?.title
      || decoratorProps?.title
      || null)
    : (stepParams?.cardSettings?.titleDescription?.title
      || stepParams?.cardSettings?.title?.title
      || props?.title
      || stepParams?.dxosBlockSettings?.config?.title
      || decoratorProps?.title
      || null);
  return {
    uid: readModelField(model, 'uid') || uid,
    use: useName,
    title,
    collection: resourceInit.collectionName
      || props?.collection
      || stepParams?.dxosBlockSettings?.config?.collection
      || stepParams?.dxosBlockSettings?.config?.targetCollection
      || null,
    dataSourceKey: resourceInit.dataSourceKey || null,
    props,
    stepParams,
    ...(decoratorProps ? { decoratorProps } : {}),
  };
}

async function updateGridLayout(flowModelsRepo, grid, nextLayout) {
  const gridUid = readModelField(grid, 'uid');
  if (!gridUid || typeof flowModelsRepo?.updateSingleNode !== 'function') return;
  const curProps = readModelField(grid, 'props') || {};
  const curStepParams = readModelField(grid, 'stepParams') || {};
  const v2Layout = buildGridLayoutV2(nextLayout);
  const mergedLayout = { ...nextLayout, layout: v2Layout };
  await flowModelsRepo.updateSingleNode({
    uid: gridUid,
    props: { ...curProps, ...mergedLayout },
    stepParams: {
      ...curStepParams,
      gridSettings: { ...(curStepParams.gridSettings || {}), grid: mergedLayout },
    },
  });
}

function buildRowItemsWithSpans(curRows, curSizes, rowOrder, excludeUid) {
  const rowsLayout = [];
  const seenInRows = new Set();
  for (const rk of rowOrder) {
    const cols = Array.isArray(curRows[rk]) ? curRows[rk] : [];
    const spans = Array.isArray(curSizes[rk]) ? curSizes[rk] : [];
    const rowItems = [];
    cols.forEach((col, cIdx) => {
      const colUids = (Array.isArray(col) ? col : []).filter((u) => u && u !== excludeUid);
      if (!colUids.length) return;
      for (const u of colUids) seenInRows.add(u);
      const span = Number.isFinite(Number(spans[cIdx])) ? Number(spans[cIdx]) : null;
      if (colUids.length === 1) {
        rowItems.push(span != null ? { uid: colUids[0], span } : colUids[0]);
      } else {
        rowItems.push(span != null ? { uids: colUids, span } : colUids);
      }
    });
    if (rowItems.length) rowsLayout.push(rowItems);
  }
  return { rowsLayout, seenInRows };
}

async function placeBesideOrInsertBlock(flowModelsRepo, grid, newUid, placeBesideBlockUid, failTool, options = {}) {
  const current = extractGridBlockUids(grid);
  const rowOrder = Array.isArray(current.layout?.rowOrder) && current.layout.rowOrder.length
    ? current.layout.rowOrder
    : Object.keys(current.layout?.rows || {});
  const curRows = current.layout?.rows || {};
  const curSizes = current.layout?.sizes || {};
  const existingUids = current.ordered;

  if (placeBesideBlockUid && existingUids.includes(placeBesideBlockUid)) {
    const rowsLayout = [];
    let matchedInRows = false;
    for (const rk of rowOrder) {
      const cols = Array.isArray(curRows[rk]) ? curRows[rk] : [];
      const rowUids = cols.flat().filter((u) => u && u !== newUid);
      if (!rowUids.length) continue;
      if (rowUids.includes(placeBesideBlockUid)) {
        matchedInRows = true;
        rowsLayout.push([placeBesideBlockUid, newUid, ...rowUids.filter((u) => u !== placeBesideBlockUid)]);
      } else {
        rowsLayout.push(rowUids);
      }
    }
    if (!matchedInRows) {
      for (const uid of existingUids) {
        if (uid === newUid) continue;
        if (uid === placeBesideBlockUid) rowsLayout.push([placeBesideBlockUid, newUid]);
        else rowsLayout.push([uid]);
      }
    }
    const nextLayout = computeMultiColumnGrid(rowsLayout, failTool);
    await updateGridLayout(flowModelsRepo, grid, nextLayout);
    return { nextLayout, sideBySideWith: placeBesideBlockUid };
  }

  const { rowsLayout, seenInRows } = buildRowItemsWithSpans(curRows, curSizes, rowOrder, newUid);
  for (const uid of existingUids) {
    if (uid && uid !== newUid && !seenInRows.has(uid)) {
      rowsLayout.push([uid]);
    }
  }

  const rowHasUid = (row, targetUid) => row.some((item) => {
    if (typeof item === 'string') return item === targetUid;
    if (Array.isArray(item)) return item.includes(targetUid);
    if (Array.isArray(item?.uids)) return item.uids.includes(targetUid);
    return item?.uid === targetUid;
  });
  const afterUid = options?.placeAfterBlockUid && existingUids.includes(options.placeAfterBlockUid) ? options.placeAfterBlockUid : null;
  if (afterUid) {
    const idx = rowsLayout.findIndex((r) => rowHasUid(r, afterUid));
    if (idx >= 0) rowsLayout.splice(idx + 1, 0, [newUid]);
    else rowsLayout.push([newUid]);
  } else if (options?.position === 'bottom') {
    rowsLayout.push([newUid]);
  } else if (options?.position === 'top') {
    rowsLayout.unshift([newUid]);
  } else {
    const firstRowHero = rowsLayout[0]?.length === 1
      && String(typeof rowsLayout[0][0] === 'string' ? rowsLayout[0][0] : rowsLayout[0][0]?.uid || '').includes('hero');
    if (firstRowHero) rowsLayout.splice(1, 0, [newUid]);
    else rowsLayout.unshift([newUid]);
  }

  const nextLayout = computeMultiColumnGrid(rowsLayout, failTool);
  await updateGridLayout(flowModelsRepo, grid, nextLayout);
  return { nextLayout, sideBySideWith: null };
}

const dbPortalOrgMap = new WeakMap();

function recordPortalOrgOnDb(db, layoutUid, organizationId) {
  if (!db || typeof db !== 'object' || !layoutUid || !organizationId) return;
  let orgMap = dbPortalOrgMap.get(db);
  if (!orgMap) {
    orgMap = new Map();
    dbPortalOrgMap.set(db, orgMap);
  }
  orgMap.set(String(layoutUid), String(organizationId).trim());
}

async function resolvePortalOwnerOrgFromDb(db, layoutUid, val) {
  const slug = layoutUid.startsWith('ldx-portal-') ? layoutUid.slice(11) : '';
  const appPluginsRepo = db?.getRepository?.('applicationPlugins');
  if (appPluginsRepo) {
    const row = await appPluginsRepo.findOne({
      filter: { $or: [{ packageName: '@latticedx/plugin-lattice-foundation' }, { name: '@latticedx/plugin-lattice-foundation' }] },
    });
    const portalsMeta = val(row, 'options')?.portals || {};
    const org = String(portalsMeta?.[layoutUid]?.organizationId || '').trim();
    if (org) return org;
  }
  if (slug && SHARED_CORE_PORTAL_SLUGS.has(slug)) return null;
  const builtRepo = db?.getRepository?.('latticeBuiltApps');
  if (builtRepo) {
    const apps = (await builtRepo.find({ limit: 200 })) || [];
    const owners = new Set();
    for (const appRow of apps) {
      if (val(appRow, 'status') === 'torndown') continue;
      const appOrg = String(val(appRow, 'organizationId') || '').trim();
      if (!appOrg) continue;
      const refs = val(appRow, 'artifactRefsJson') || {};
      const portals = Array.isArray(refs.portals) ? refs.portals : [];
      if (portals.some((p) => p?.layoutUid === layoutUid || (slug && p?.portalSlug === slug))) {
        owners.add(appOrg);
      }
    }
    if (owners.size === 1) return [...owners][0];
  }
  const fallbackOrg = db && typeof db === 'object' ? dbPortalOrgMap.get(db)?.get(String(layoutUid)) : null;
  if (fallbackOrg) return fallbackOrg;
  return null;
}

async function filterNonAdminBusinessRoles(db, candidateRoles, val) {
  const unique = [...new Set((candidateRoles || []).filter((r) => isBusinessRoleName(r)))];
  if (!unique.length) return [];
  const rolesRepo = db?.getRepository?.('roles');
  if (!rolesRepo) return unique;
  const rows = (await rolesRepo.find({ filter: { name: { $in: unique } }, limit: 200 })) || [];
  const forbidden = new Set();
  for (const row of rows) {
    const name = String(val(row, 'name') || '').trim();
    if (!name) continue;
    const snippets = val(row, 'snippets');
    const isAdminRole = val(row, 'allowConfigure') === true
      || (Array.isArray(snippets) && (snippets.includes('pm') || snippets.includes('pm.*')));
    if (isAdminRole) forbidden.add(name);
  }
  return unique.filter((r) => !forbidden.has(r));
}

async function propagatePortalRolesToRoutes(db, layoutUid, routeIds, explicitRoles, val, opts = {}) {
  if (BUILTIN_LAYOUT_UIDS.has(layoutUid)) {
    throw Object.assign(new Error(`Không được phép phân quyền route trực tiếp cho layout hệ thống "${layoutUid}".`), {
      code: 'PORTAL_BUILTIN_PROTECTED',
      status: 403,
    });
  }
  if (opts?.organizationId && !opts?.isRoot) {
    const ownerOrg = await resolvePortalOwnerOrgFromDb(db, layoutUid, val);
    if (ownerOrg && ownerOrg !== String(opts.organizationId).trim()) {
      throw Object.assign(new Error('Không được phép phân quyền route của portal thuộc tổ chức khác.'), {
        code: 'DXOS_ORG_MISMATCH',
        status: 403,
      });
    }
  }

  const rolesRoutesRepo = db?.getRepository?.('rolesDesktopRoutes');
  const linksRepo = db?.getRepository?.('desktopRoutesUiLayouts');
  if (!rolesRoutesRepo || !Array.isArray(routeIds) || !routeIds.length) return [];

  let targetRoles;
  if (Array.isArray(explicitRoles)) {
    targetRoles = await filterNonAdminBusinessRoles(db, explicitRoles, val);
  } else {
    const collected = [];
    if (linksRepo) {
      const existingLinks = (await linksRepo.find({ filter: { uiLayoutUid: layoutUid }, limit: 5000 })) || [];
      const existingRouteIds = existingLinks.map((l) => val(l, 'desktopRouteId')).filter((id) => id != null);
      if (existingRouteIds.length) {
        const existingGrants = (await rolesRoutesRepo.find({ filter: { desktopRouteId: { $in: existingRouteIds } }, limit: 5000 })) || [];
        collected.push(...existingGrants.map((g) => val(g, 'roleName')));
      }
    }
    const appPluginsRepo = db?.getRepository?.('applicationPlugins');
    if (appPluginsRepo && typeof appPluginsRepo.findOne === 'function') {
      try {
        const pluginRow = await appPluginsRepo.findOne({
          filter: { $or: [{ packageName: '@latticedx/plugin-lattice-foundation' }, { name: '@latticedx/plugin-lattice-foundation' }] },
        });
        const portalMeta = pluginRow ? (val(pluginRow, 'options')?.portals?.[layoutUid]) : null;
        if (Array.isArray(portalMeta?.roles)) {
          collected.push(...portalMeta.roles);
        }
      } catch {
        // Non-fatal in mock harnesses
      }
    }
    if (!collected.length && typeof layoutUid === 'string' && layoutUid.startsWith('ldx-portal-')) {
      const portalSlugGuess = layoutUid.slice('ldx-portal-'.length).replace(/-/g, '_');
      const candidateRole = `ldx_${portalSlugGuess}`;
      const rolesRepo = db?.getRepository?.('roles');
      if (rolesRepo && typeof rolesRepo.findOne === 'function') {
        const matchedRole = await rolesRepo.findOne({ filter: { name: candidateRole } }).catch(() => null);
        if (matchedRole) collected.push(candidateRole);
      }
    }
    targetRoles = await filterNonAdminBusinessRoles(db, collected, val);
  }
  if (!targetRoles.length) return [];

  let allowedRouteIds = routeIds;
  if (linksRepo) {
    const routeLinks = (await linksRepo.find({ filter: { desktopRouteId: { $in: routeIds } }, limit: 5000 })) || [];
    const layoutsByRoute = new Map();
    for (const link of routeLinks) {
      const rid = val(link, 'desktopRouteId');
      const lUid = val(link, 'uiLayoutUid');
      if (rid == null || !lUid) continue;
      if (!layoutsByRoute.has(String(rid))) layoutsByRoute.set(String(rid), new Set());
      layoutsByRoute.get(String(rid)).add(lUid);
    }
    allowedRouteIds = routeIds.filter((rid) => {
      const set = layoutsByRoute.get(String(rid));
      if (!set || set.size === 0) return true;
      if (set.has('admin-layout-model')) return false;
      return set.has(layoutUid);
    });
  }

  for (const desktopRouteId of allowedRouteIds) {
    for (const roleName of targetRoles) {
      if (!(await rolesRoutesRepo.findOne({ filter: { roleName, desktopRouteId } }))) {
        await rolesRoutesRepo.create({ values: { roleName, desktopRouteId } });
      }
    }
  }
  return targetRoles;
}

function buildRbacActionsSpec({ actions, readableFields, writableFields, lockedFields, scopeMode, collectionName, db }) {
  const lockSet = new Set(lockedFields || []);
  const viewFields = Array.isArray(readableFields) && readableFields.length ? [...new Set(readableFields)] : undefined;
  const hasExplicitWritable = Array.isArray(writableFields);
  const rawWrite = hasExplicitWritable ? writableFields : (viewFields || []);
  const safeWriteFields = [...new Set(rawWrite)].filter((f) => !IMMUTABLE_WRITE_FIELDS.has(f) && !lockSet.has(f));
  const hasWriteConstraints = hasExplicitWritable || Boolean(viewFields) || lockSet.size > 0;

  const currentUserExpr = '{{ ctx.state.currentUser.id }}';
  const col = db?.getCollection?.(collectionName);
  const hasRequesterAssoc = ['latticeRequests', 'latticeOrders', 'latticeServiceTickets'].includes(collectionName)
    || Boolean(col?.hasField?.('requester'));

  const buildScope = (mode) => {
    if (!mode || mode === 'all_in_org') return undefined;
    if (mode === 'own_draft' && hasRequesterAssoc) {
      return { name: `Lattice — Nháp của tôi (${collectionName})`, resourceName: collectionName, dataSourceKey: 'main', scope: { 'requester.userId': currentUserExpr, status: 'draft' } };
    }
    if (hasRequesterAssoc) {
      return { name: `Lattice — Hồ sơ liên quan (${collectionName})`, resourceName: collectionName, dataSourceKey: 'main', scope: { $or: [{ 'requester.userId': currentUserExpr }, { 'assignee.userId': currentUserExpr }] } };
    }
    return { name: `Lattice — Bản ghi của tôi (${collectionName})`, resourceName: collectionName, dataSourceKey: 'main', scope: { createdById: currentUserExpr } };
  };

  const out = [];
  for (const act of actions) {
    if (act === 'view') {
      out.push({ name: 'view', ...(viewFields ? { fields: viewFields } : {}), ...(scopeMode === 'own' ? { scope: buildScope('own') } : {}) });
    } else if (act === 'create') {
      if (safeWriteFields.length === 0 && hasWriteConstraints) continue;
      out.push({ name: 'create', ...(safeWriteFields.length ? { fields: safeWriteFields } : {}) });
    } else if (act === 'update') {
      if (safeWriteFields.length === 0 && hasWriteConstraints) continue;
      const sc = buildScope(scopeMode);
      out.push({ name: 'update', ...(safeWriteFields.length ? { fields: safeWriteFields } : {}), ...(sc ? { scope: sc } : {}) });
    } else if (act === 'destroy' || act === 'export') {
      const sc = act === 'destroy' ? buildScope(scopeMode) : undefined;
      out.push({ name: act, ...(sc ? { scope: sc } : {}) });
    }
  }
  return out;
}

function sanitizeCreativeBlueprintPayload(raw = {}) {
  let obj = raw;
  if (typeof obj === 'string') {
    try { obj = JSON.parse(obj); } catch { obj = {}; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) obj = {};

  const theme = VALID_CREATIVE_THEMES.has(obj.theme) ? obj.theme : 'industrial-cockpit';
  const columns = Math.max(1, Math.min(4, Number(obj.columns) || 2));
  const queries = [];
  for (const q of Array.isArray(obj.queries) ? obj.queries : []) {
    if (!q || typeof q !== 'object') continue;
    const id = String(q.id || `q_${queries.length + 1}`).trim().slice(0, 40);
    const kind = VALID_QUERY_KINDS.has(q.kind) ? q.kind : 'collection';
    const collection = String(q.collection || '').trim();
    if (kind === 'collection' && !SAFE_COL_RE.test(collection)) continue;
    const filter = q.filter && typeof q.filter === 'object' && !Array.isArray(q.filter) ? q.filter : {};
    queries.push({
      id,
      kind,
      collection,
      filter,
      limit: Math.max(1, Math.min(kind === 'timeseries' ? 200 : 50, Number(q.limit) || 20)),
      ...(q.assetEntityId ? { assetEntityId: String(q.assetEntityId).trim().slice(0, 120) } : {}),
      ...(q.assetId != null ? { assetId: q.assetId } : {}),
      ...(q.attribute ? { attribute: String(q.attribute).trim().slice(0, 60) } : {}),
    });
    if (queries.length >= 6) break;
  }

  const widgets = [];
  for (const w of Array.isArray(obj.widgets) ? obj.widgets : []) {
    if (!w || typeof w !== 'object' || !VALID_WIDGET_TYPES.has(w.type)) continue;
    const item = { ...w, title: String(w.title || w.type).trim().slice(0, 80) };
    if (w.type === 'quick-actions') {
      item.buttons = (Array.isArray(w.buttons) ? w.buttons : []).filter((b) => {
        if (!b || typeof b !== 'object' || !b.label) return false;
        if ((b.kind || 'navigate') === 'navigate') return isSafeLocalPath(b.targetPath);
        if (b.kind === 'createRecord') return SAFE_COL_RE.test(String(b.collection || ''));
        return true;
      }).slice(0, 6);
    } else if (w.type === 'chatter' || w.type === 'export-bar' || w.type === 'voucher-actions') {
      if (w.collection && SAFE_COL_RE.test(String(w.collection).trim())) {
        item.collection = String(w.collection).trim();
      } else {
        delete item.collection;
      }
    }
    widgets.push(item);
    if (widgets.length >= 12) break;
  }

  return {
    title: String(obj.title || 'Buồng Điều hành Sáng tạo [AI]').trim().slice(0, 120),
    subtitle: obj.subtitle ? String(obj.subtitle).trim().slice(0, 260) : '',
    badge: obj.badge ? String(obj.badge).trim().slice(0, 48) : 'CREATIVE STUDIO · GUARDRAILED DSL',
    theme,
    columns,
    queries,
    widgets,
  };
}

async function capturePageSnapshot(db, { portalSlug, pageTitle = '', note = '', createdByUsername = 'admin', organizationId = null, allowMissingPage = false }, val) {
  await ensureUiSnapshotsReady(db);
  const resolved = await resolvePageGrid(db, portalSlug, pageTitle, val);
  if (!allowMissingPage && pageTitle && String(pageTitle).trim() && !resolved.matchedRequestedTitle) {
    const availTitles = (resolved.availablePages || []).map((p) => p.title).filter(Boolean);
    throw Object.assign(
      new Error(`Không tìm thấy trang "${pageTitle}" trên portal "${portalSlug}". Các trang hiện có: ${availTitles.join(', ') || 'không có'}.`),
      { code: 'PAGE_NOT_FOUND', status: 404, availablePages: resolved.availablePages || [] },
    );
  }
  const { flowModelsRepo, pageRoute, tabSchemaUid, grid } = resolved;
  if (!grid || !flowModelsRepo) return null;
  const { ordered, layout } = extractGridBlockUids(grid);
  const subMap = new Map((Array.isArray(grid?.subModels?.items) ? grid.subModels.items : []).map((m) => [m.uid, m]));
  const blocks = [];
  for (const uid of ordered) {
    const model = await hydrateFlowModel(flowModelsRepo, uid, subMap);
    const meta = readFlowModelMeta(model, uid);
    const rawDecorator = readModelField(model, 'decoratorProps');
    const rawSortIndex = readModelField(model, 'sortIndex');
    const rawFlowRegistry = readModelField(model, 'flowRegistry');
    blocks.push({
      uid: meta.uid,
      use: meta.use,
      props: JSON.parse(JSON.stringify(meta.props || {})),
      stepParams: JSON.parse(JSON.stringify(meta.stepParams || {})),
      ...(rawDecorator !== undefined ? { decoratorProps: JSON.parse(JSON.stringify(rawDecorator)) } : {}),
      ...(rawSortIndex !== undefined ? { sortIndex: rawSortIndex } : {}),
      ...(rawFlowRegistry !== undefined ? { flowRegistry: JSON.parse(JSON.stringify(rawFlowRegistry)) } : {}),
    });
  }
  const snapshotUid = `snap-${portalSlug}-${Date.now().toString(36)}-${randomBytes(2).toString('hex')}`;
  const cleanOrg = organizationId ? String(organizationId).trim() : null;
  const values = {
    ...(cleanOrg ? { organizationId: cleanOrg } : {}),
    snapshotUid,
    portalSlug,
    pageTitle: val(pageRoute, 'title') || pageTitle || null,
    tabSchemaUid: tabSchemaUid || null,
    gridUid: grid.uid,
    note: String(note || 'Auto pre-mutation snapshot').slice(0, 200),
    createdByUsername,
    layoutState: JSON.parse(JSON.stringify({ rows: layout.rows || {}, sizes: layout.sizes || {}, rowOrder: layout.rowOrder || [] })),
    blocks,
  };
  const snapRepo = db?.getRepository?.('latticeUiSnapshots');
  if (snapRepo) await snapRepo.create({ values });
  return values;
}

async function restorePageSnapshot(db, { portalSlug, pageTitle = '', snapshotUid = '', organizationId = null, allowCrossOrg = true, scopedBlockUids = null }, val) {
  await ensureUiSnapshotsReady(db);
  const cleanRequestedPageTitle = pageTitle ? String(pageTitle).trim() : '';
  let preResolvedForTitle = null;
  if (cleanRequestedPageTitle) {
    preResolvedForTitle = await resolvePageGrid(db, portalSlug, cleanRequestedPageTitle, val);
    if (!preResolvedForTitle.matchedRequestedTitle) {
      const availTitles = (preResolvedForTitle.availablePages || []).map((p) => p.title).filter(Boolean);
      throw Object.assign(
        new Error(`Không tìm thấy trang "${cleanRequestedPageTitle}" trên portal "${portalSlug}". Các trang hiện có: ${availTitles.join(', ') || 'không có'}.`),
        { code: 'PAGE_NOT_FOUND', status: 404, availablePages: preResolvedForTitle.availablePages || [] },
      );
    }
  }
  const snapRepo = db?.getRepository?.('latticeUiSnapshots');
  if (!snapRepo) return { rolledBack: false, reason: 'latticeUiSnapshots repository unavailable' };
  const cleanOrg = organizationId ? String(organizationId).trim() : '';
  if (!allowCrossOrg && !cleanOrg) {
    return { rolledBack: false, code: 'DXOS_ORG_MISMATCH', reason: 'Yêu cầu organizationId hợp lệ để hoàn tác snapshot.' };
  }
  let targetSnap = null;
  if (snapshotUid) {
    targetSnap = await snapRepo.findOne({ filter: { snapshotUid } });
    if (targetSnap && !allowCrossOrg) {
      const snapOrg = String(val(targetSnap, 'organizationId') || '').trim();
      if (!snapOrg || snapOrg !== cleanOrg) {
        return { rolledBack: false, code: 'DXOS_ORG_MISMATCH', reason: 'Không được phép hoàn tác snapshot của tổ chức khác.' };
      }
    }
  } else {
    const orgFilter = !allowCrossOrg ? { organizationId: cleanOrg } : {};
    if (cleanRequestedPageTitle) {
      targetSnap = (await snapRepo.find({ filter: { portalSlug, pageTitle: cleanRequestedPageTitle, ...orgFilter }, sort: ['-id'], limit: 1 }))?.[0] || null;
    }
    if (!targetSnap) {
      targetSnap = (await snapRepo.find({ filter: { portalSlug, ...orgFilter }, sort: ['-id'], limit: 1 }))?.[0] || null;
    }
  }
  if (!targetSnap) return { rolledBack: false, reason: `Không tìm thấy snapshot cho portal "${portalSlug}".` };

  const snapPageTitle = cleanRequestedPageTitle || val(targetSnap, 'pageTitle') || '';
  const resolved = preResolvedForTitle || await resolvePageGrid(db, portalSlug, snapPageTitle, val);
  const { flowModelsRepo, grid } = resolved;
  if (!grid || !flowModelsRepo) return { rolledBack: false, reason: `Không tìm thấy grid của portal "${portalSlug}".` };

  const hasScopedFilter = Array.isArray(scopedBlockUids) || scopedBlockUids instanceof Set;
  const scopedSet = hasScopedFilter ? new Set([...scopedBlockUids].filter(Boolean)) : null;
  const rawBlocks = Array.isArray(val(targetSnap, 'blocks')) ? val(targetSnap, 'blocks') : [];
  const blocks = scopedSet ? rawBlocks.filter((b) => scopedSet.has(b?.uid)) : rawBlocks;
  const keepUids = new Set(blocks.map((b) => b.uid));
  const beforeGridInfo = extractGridBlockUids(grid);
  const currentUids = beforeGridInfo.ordered;
  const removedBlocks = [];

  for (const uid of currentUids) {
    if (scopedSet && !scopedSet.has(uid)) continue;
    if (!keepUids.has(uid)) {
      removedBlocks.push(uid);
      if (typeof flowModelsRepo.remove === 'function') await flowModelsRepo.remove(uid);
      else if (typeof flowModelsRepo.destroy === 'function') await flowModelsRepo.destroy({ filter: { uid } });
    }
  }
  const restoredBlocks = [];
  for (const blk of blocks) {
    const clonedProps = JSON.parse(JSON.stringify(blk.props || {}));
    const clonedStepParams = JSON.parse(JSON.stringify(blk.stepParams || {}));
    await flowModelsRepo.upsertModel({
      uid: blk.uid,
      use: blk.use,
      parentId: grid.uid,
      subKey: 'items',
      subType: 'array',
      props: clonedProps,
      stepParams: clonedStepParams,
      ...(blk.decoratorProps !== undefined ? { decoratorProps: JSON.parse(JSON.stringify(blk.decoratorProps)) } : {}),
      ...(blk.sortIndex !== undefined ? { sortIndex: blk.sortIndex } : {}),
      ...(blk.flowRegistry !== undefined ? { flowRegistry: JSON.parse(JSON.stringify(blk.flowRegistry)) } : {}),
    });
    const blkMeta = readFlowModelMeta({ uid: blk.uid, use: blk.use, props: clonedProps, stepParams: clonedStepParams }, blk.uid);
    restoredBlocks.push({ uid: blk.uid, use: blk.use, title: blkMeta.title || null });
  }
  const snapLayout = val(targetSnap, 'layoutState');
  let layoutState;
  if (scopedSet) {
    const foreignUids = currentUids.filter((u) => !scopedSet.has(u));
    const foreignSet = new Set(foreignUids);
    const restoredUids = blocks.map((b) => b.uid).filter(Boolean);
    if (snapLayout && snapLayout.rows && typeof snapLayout.rows === 'object') {
      const nextRows = {};
      const nextSizes = {};
      const nextOrder = [];
      const placedUids = new Set();
      const snapOrder = Array.isArray(snapLayout.rowOrder) && snapLayout.rowOrder.length
        ? snapLayout.rowOrder
        : Object.keys(snapLayout.rows);
      for (const rk of snapOrder) {
        const cols = Array.isArray(snapLayout.rows[rk]) ? snapLayout.rows[rk] : [];
        const rawRowSizes = Array.isArray(snapLayout.sizes?.[rk]) ? snapLayout.sizes[rk] : [];
        const keptCols = [];
        const keptSizes = [];
        cols.forEach((col, cIdx) => {
          const filteredCol = (Array.isArray(col) ? col : []).filter((u) => keepUids.has(u) || foreignSet.has(u));
          if (filteredCol.length) {
            keptCols.push(filteredCol);
            keptSizes.push(rawRowSizes[cIdx] || 24);
            filteredCol.forEach((u) => placedUids.add(u));
          }
        });
        if (keptCols.length) {
          nextRows[rk] = keptCols;
          nextSizes[rk] = keptSizes.length === keptCols.length
            ? keptSizes
            : keptCols.map(() => Math.max(1, Math.floor(24 / keptCols.length)));
          nextOrder.push(rk);
        }
      }
      for (const u of [...foreignUids, ...restoredUids]) {
        if (placedUids.has(u)) continue;
        const rk = `row-restore-${nextOrder.length + 1}`;
        nextRows[rk] = [[u]];
        nextSizes[rk] = [24];
        nextOrder.push(rk);
        placedUids.add(u);
      }
      layoutState = { rows: nextRows, sizes: nextSizes, rowOrder: nextOrder };
    } else {
      layoutState = normalizeGridState(grid, [...new Set([...foreignUids, ...restoredUids])]);
    }
  } else {
    layoutState = snapLayout && typeof snapLayout === 'object'
      ? JSON.parse(JSON.stringify({ rows: snapLayout.rows || {}, sizes: snapLayout.sizes || {}, rowOrder: snapLayout.rowOrder || [] }))
      : normalizeGridState(grid, [...keepUids]);
  }
  await updateGridLayout(flowModelsRepo, grid, layoutState);
  const beforeOrder = Array.isArray(beforeGridInfo.layout?.rowOrder) ? beforeGridInfo.layout.rowOrder : Object.keys(beforeGridInfo.layout?.rows || {});
  const afterOrder = Array.isArray(layoutState?.rowOrder) ? layoutState.rowOrder : Object.keys(layoutState?.rows || {});
  const layoutDiff = {
    beforeRowOrder: beforeOrder,
    afterRowOrder: afterOrder,
    beforeSizes: beforeGridInfo.layout?.sizes || {},
    afterSizes: layoutState?.sizes || {},
    beforeBlockCount: currentUids.length,
    afterBlockCount: extractGridBlockUids({ props: layoutState }).ordered.length,
    changed: JSON.stringify(beforeGridInfo.layout?.rows || {}) !== JSON.stringify(layoutState?.rows || {})
      || JSON.stringify(beforeGridInfo.layout?.sizes || {}) !== JSON.stringify(layoutState?.sizes || {})
      || JSON.stringify(beforeOrder) !== JSON.stringify(afterOrder),
  };
  const effectiveOrg = cleanOrg || String(val(targetSnap, 'organizationId') || '').trim();
  bumpSurfaceRevision(portalSlug, {
    organizationId: effectiveOrg,
    pageTitle: snapPageTitle,
    blockCount: layoutDiff.afterBlockCount,
    layoutSignature: computeLayoutSignature({ props: layoutState, stepParams: { gridSettings: { grid: layoutState } }, subModels: { items: blocks } }),
    gridUid: grid?.uid || null,
    tabUid: val(grid, 'parentId') || null,
    scopes: ['flowModels'],
    message: `Đã hoàn tác bố cục về snapshot ${val(targetSnap, 'snapshotUid')}`,
  });
  return {
    rolledBack: true,
    snapshotUid: val(targetSnap, 'snapshotUid'),
    portalSlug,
    pageTitle: snapPageTitle,
    restoredCount: blocks.length,
    removedBlocks,
    restoredBlocks,
    layoutDiff,
  };
}

async function getSurfaceRevisionState(db, portalSlug, pageTitle, val, organizationId = '') {
  const org = String(organizationId || '').trim();
  const key = surfaceKey(portalSlug, pageTitle, org);
  const baseKey = surfaceKey(portalSlug, '', org);
  const stored = surfaceRevisionStore.get(key) || surfaceRevisionStore.get(baseKey);
  const { grid } = await resolvePageGrid(db, portalSlug, pageTitle, val);
  const liveSig = grid ? computeLayoutSignature(grid) : (stored?.layoutSignature || '');
  const liveCount = grid ? extractGridBlockUids(grid).ordered.length : (stored?.blockCount ?? 0);
  if (!stored) {
    const initial = { ...(org ? { organizationId: org } : {}), portalSlug, pageTitle: pageTitle || null, revision: 1, blockCount: liveCount, layoutSignature: liveSig, lastMutatedUid: null, message: '' };
    setSurfaceRevisionEntry(key, initial);
    return initial;
  }
  return { ...stored, ...(org ? { organizationId: org } : {}), blockCount: liveCount, layoutSignature: liveSig || stored.layoutSignature };
}

function trimEdgeChars(input, charStr, trimWhitespace = false) {
  let s = String(input ?? '');
  if (trimWhitespace) s = s.trim();
  if (!s) return '';
  const chars = new Set(String(charStr || '').split(''));
  let start = 0;
  let end = s.length;
  while (start < end && (chars.has(s[start]) || (trimWhitespace && /\s/.test(s[start])))) start += 1;
  while (end > start && (chars.has(s[end - 1]) || (trimWhitespace && /\s/.test(s[end - 1])))) end -= 1;
  return s.slice(start, end);
}

function stripVietnameseDiacritics(input) {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function slugifyVietnameseToLdxRole(title) {
  const clean = trimEdgeChars(
    stripVietnameseDiacritics(title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_'),
    '_',
  );
  if (!clean) return 'ldx_custom_role';
  let slug = clean.startsWith('ldx_') ? clean : `ldx_${clean}`;
  if (!/^ldx_[a-z]/.test(slug)) slug = `ldx_role_${trimEdgeChars(clean, '_') || 'custom'}`;
  return trimEdgeChars(slug.slice(0, 42), '_');
}

function normalizeAiUsername(rawUsername, effectiveRoleName) {
  const fallback = `dxos-${String(effectiveRoleName || 'assistant').replace(/^ldx_/, '').replace(/_/g, '-')}`;
  const raw = String(rawUsername || '').trim();
  if (!raw) return fallback;
  const cleaned = trimEdgeChars(
    stripVietnameseDiacritics(raw)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-+/g, '-'),
    '-',
  ).slice(0, 56);
  return /^[a-z0-9]/.test(cleaned) && cleaned.length >= 2 ? cleaned : fallback;
}

async function loadCollectionFieldsMeta(db, collectionName, val) {
  const colRepo = db?.getRepository?.('collections');
  const col = colRepo && collectionName
    ? await colRepo.findOne({ filter: { name: collectionName }, appends: ['fields'] }).catch(() => colRepo.findOne({ filter: { name: collectionName } }))
    : null;
  let fields = [];
  if (col && typeof col.getFields === 'function') fields = await col.getFields();
  else if (Array.isArray(col?.fields) && col.fields.length) fields = col.fields;
  if (!fields.length && collectionName && typeof db?.getRepository === 'function') {
    const fRepo = db.getRepository('fields');
    if (fRepo && typeof fRepo.find === 'function') {
      fields = (await fRepo.find({ filter: { collectionName }, limit: 500 }).catch(() => [])) || [];
    }
  }
  const fieldList = fields.map((f) => ({
    name: val(f, 'name'),
    type: val(f, 'type'),
    interface: val(f, 'interface'),
    title: val(f, 'uiSchema')?.title || val(f, 'title') || val(f, 'name'),
    uiSchema: val(f, 'uiSchema') || {},
  }));
  return { col, fieldList };
}

async function inferPortalPrimaryCollection(db, portalSlug, pageTitle, val) {
  const { flowModelsRepo, grid } = await resolvePageGrid(db, portalSlug, pageTitle, val);
  if (grid && flowModelsRepo) {
    const ordered = extractGridBlockUids(grid).ordered;
    const subMap = new Map((Array.isArray(grid?.subModels?.items) ? grid.subModels.items : []).map((m) => [m.uid, m]));
    for (const uid of ordered) {
      const m = await hydrateFlowModel(flowModelsRepo, uid, subMap);
      const colName = m?.stepParams?.resourceSettings?.init?.collectionName
        || m?.options?.stepParams?.resourceSettings?.init?.collectionName;
      if (colName && SAFE_COL_RE.test(colName)) return colName;
    }
    for (const uid of ordered) {
      const m = await hydrateFlowModel(flowModelsRepo, uid, subMap);
      const meta = readFlowModelMeta(m, uid);
      const metricsRaw = meta.props?.metricsJson || meta.stepParams?.dxosBlockSettings?.config?.metricsJson;
      if (typeof metricsRaw === 'string') {
        try {
          const parsed = JSON.parse(metricsRaw);
          if (Array.isArray(parsed) && parsed[0]?.collection && SAFE_COL_RE.test(parsed[0].collection)) {
            return parsed[0].collection;
          }
        } catch {}
      }
    }
  }
  const hintText = stripVietnameseDiacritics(`${portalSlug || ''} ${pageTitle || ''}`).toLowerCase();
  const domainKeywords = [
    [/\b(kho|ton kho|lo hang|stock|lot|warehouse|cold|nhiet)\b/, 'latticeStockLots'],
    [/\b(don hang|van tai|logistics|giao hang|order|shipment|van hanh)\b/, 'latticeOrders'],
    [/\b(su co|canh bao|incident|alert)\b/, 'latticeIncidentCases'],
    [/\b(yeu cau|ticket|request|ho tro)\b/, 'latticeRequests'],
    [/\b(tai san|thiet bi|asset|phuong tien|vehicle)\b/, 'latticeAssets'],
    [/\b(nhan su|nhan vien|employee)\b/, 'latticeEmployees'],
  ];
  const colsRepo = db?.getRepository?.('collections');
  const colNames = new Set();
  if (colsRepo && typeof colsRepo.find === 'function') {
    const cols = (await colsRepo.find({ limit: 80 })) || [];
    for (const c of cols) {
      const n = val(c, 'name');
      if (n) colNames.add(String(n));
    }
  }
  for (const [re, candidate] of domainKeywords) {
    if (re.test(hintText) && (colNames.has(candidate) || db?.getCollection?.(candidate))) {
      return candidate;
    }
  }
  const custom = [...colNames].find((n) => /^latticeCustom/.test(n));
  if (custom) return custom;
  return 'latticeServiceTickets';
}

const FORBIDDEN_HINT_KEYS = new Set(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf']);

async function resolveBlockUidByHint(flowModelsRepo, grid, hint) {
  const cleanHint = String(hint || '').trim();
  if (!grid || !flowModelsRepo || !cleanHint || FORBIDDEN_HINT_KEYS.has(cleanHint)) return null;
  const ordered = extractGridBlockUids(grid).ordered;
  if (!ordered.length) return null;
  if (ordered.includes(cleanHint)) return cleanHint;
  const rawSubModels = readModelField(grid, 'subModels');
  const subMap = new Map(
    (Array.isArray(rawSubModels?.items) ? rawSubModels.items : [])
      .map((m) => [readModelField(m, 'uid'), m])
      .filter(([k]) => Boolean(k)),
  );
  const q = normalizePageTitle(cleanHint);
  const candidates = [];
  for (const uid of ordered) {
    const model = await hydrateFlowModel(flowModelsRepo, uid, subMap);
    const meta = readFlowModelMeta(model, uid);
    candidates.push({
      uid,
      normTitle: normalizePageTitle(meta.title || ''),
      useLower: String(meta.use || '').toLowerCase(),
    });
  }

  // Pass 1: exact normalized title match
  const exactTitle = candidates.find((c) => c.normTitle && c.normTitle === q);
  if (exactTitle) return exactTitle.uid;

  // Pass 2: substring normalized title match (require >= 3 chars when matching block title inside hint)
  const subTitle = candidates.find((c) => c.normTitle && (c.normTitle.includes(q) || (c.normTitle.length >= 3 && q.length >= 3 && q.includes(c.normTitle))));
  if (subTitle) return subTitle.uid;

  // Pass 3: extended block model hints
  if (q === 'cuoi' || q === 'last' || q.includes('cuoi trang') || q.includes('duoi cung')) {
    return ordered[ordered.length - 1];
  }
  const useChecks = [
    [q.includes('kpi') || q.includes('chi so'), (u) => u.includes('kpi')],
    [q.includes('hero'), (u) => u.includes('hero')],
    [q.includes('webgis') || q.includes('ban do') || q === 'map', (u) => u.includes('webgis') || u.includes('map')],
    [q.includes('kanban'), (u) => u.includes('kanban')],
    [q.includes('workbench') || q.includes('ban lam viec'), (u) => u.includes('workbench')],
    [q.includes('creative') || q.includes('sang tao') || q.includes('buong dieu hanh'), (u) => u.includes('creativestudio')],
    [q.includes('bichart') || q.includes('bieu do') || q.includes('chart') || q === 'bi', (u) => u.includes('bichart') || u.includes('chart')],
    [q.includes('editform') || q.includes('chinh sua'), (u) => u.includes('editform')],
    [q.includes('details') || q.includes('chi tiet'), (u) => u.includes('details')],
    [q.includes('filter') || q.includes('bo loc'), (u) => u.includes('filterform')],
    [q.includes('markdown') || q.includes('van ban'), (u) => u.includes('markdown')],
    [q.includes('bang') || q.includes('table') || q.includes('danh sach'), (u) => u.includes('table')],
    [q.includes('bieu mau') || q.includes('form') || q.includes('tao moi'), (u) => u.includes('createform') || u.includes('form')],
  ];
  for (const [cond, matcher] of useChecks) {
    if (!cond) continue;
    const hit = candidates.find((c) => matcher(c.useLower));
    if (hit) return hit.uid;
  }
  return null;
}

function resolveFieldNamesByNaturalLabels(fieldList, rawLabels) {
  const items = Array.isArray(rawLabels) ? rawLabels : [];
  const exactSet = new Set(fieldList.map((f) => f.name).filter(Boolean));
  const out = [];
  for (const raw of items) {
    const text = String(raw || '').trim();
    if (!text) continue;
    if (exactSet.has(text)) {
      out.push(text);
      continue;
    }
    const q = stripVietnameseDiacritics(text).toLowerCase();
    const matched = fieldList.find((f) => {
      const nName = stripVietnameseDiacritics(f.name || '').toLowerCase();
      const nTitle = stripVietnameseDiacritics(f.title || '').toLowerCase();
      return nTitle === q || nName === q || (nTitle && (nTitle.includes(q) || q.includes(nTitle)));
    });
    out.push(matched ? matched.name : text);
  }
  return [...new Set(out)];
}

function wantsPipelineWidget(normGoal) {
  return /(?:pipeline|quy trinh|tien trinh|tham dinh|giai doan|cac buoc|4 buoc|tung buoc)/.test(normGoal);
}

function wantsQuickActionsWidget(normGoal) {
  return /(?:nut|quick[- ]?action|thao tac nhanh|dieu huong|mo kho|mo trang|mo cong|mo tai lieu|mo su co|mo logistics|mo van tai|mo mua sam|mo dich vu)/.test(normGoal);
}

function wantsDistributionWidget(normGoal) {
  return /(?:phan bo|phan loai|trang thai|bieu do cot|bar|theo nhom|ty le|thong ke|distribution)/.test(normGoal);
}

function wantsTimeseriesWidget(normGoal) {
  return /(?:bieu do duong|lich su|xu huong|24h|timeseries|theo thoi gian)/.test(normGoal);
}

function synthesizeNaturalCreativeBlueprint({ collectionName, fieldList, title, subtitle, theme, goal }) {
  const normGoal = stripVietnameseDiacritics(goal || title || '').toLowerCase();
  const numField = fieldList.find((f) => ['float', 'integer', 'double', 'decimal', 'number'].includes(f.type) && /temp|nhiet/i.test(`${f.name} ${f.title}`))
    || fieldList.find((f) => ['float', 'integer', 'double', 'decimal', 'number'].includes(f.type));
  const isTemp = Boolean(normGoal.includes('nhiet') || /temp|nhiet/i.test(`${numField?.name || ''} ${numField?.title || ''}`));
  const metricField = numField?.name || (isTemp ? 'temperatureC' : 'id');
  const unit = isTemp ? '°C' : '';

  let threshold = isTemp ? -15 : 80;
  const negMatch = normGoal.match(/(?:^|\s)(?:am\s+|-)(\d+(?:\.\d+)?)\b/);
  if (negMatch) {
    threshold = -Number(negMatch[1]);
  } else {
    const cmpMatch = normGoal.match(/(?:>|vuot|cao hon|lon hon|<|thap hon|duoi)\s*(\d+(?:\.\d+)?)/);
    if (cmpMatch) threshold = Number(cmpMatch[1]);
  }
  const operator = /(?:<|nho hon|thap hon|duoi)/.test(normGoal) ? 'lt' : 'gt';

  const wantsAlert = normGoal.includes('canh bao') || normGoal.includes('nguong') || normGoal.includes('bao do') || normGoal.includes('alert') || Boolean(negMatch);
  const wantsDist = wantsDistributionWidget(normGoal);
  const wantsSeries = wantsTimeseriesWidget(normGoal);
  const wantsPipe = wantsPipelineWidget(normGoal);
  const wantsActions = wantsQuickActionsWidget(normGoal);

  const widgets = [];
  widgets.push({
    type: isTemp ? 'thermometer' : 'gauge',
    title: isTemp ? 'Nhiệt độ đo gần nhất' : (numField?.title || 'Chỉ số chính'),
    queryId: 'primary',
    metric: numField ? 'latest' : 'count',
    field: metricField,
    min: isTemp ? -30 : 0,
    max: isTemp ? 10 : 100,
    warningThreshold: threshold,
    criticalThreshold: isTemp ? threshold + 3 : threshold + 10,
    unit,
  });

  if (wantsAlert) {
    widgets.push({
      type: 'rule-callout',
      title: isTemp ? 'Cảnh báo Ngưỡng Lạnh' : 'Cảnh báo Ngưỡng Vận hành',
      queryId: 'primary',
      metric: 'latest',
      field: metricField,
      operator,
      threshold,
      messageWhenTrue: `CẢNH BÁO ĐỎ: Vượt ngưỡng ${threshold}${unit}!`,
      messageWhenFalse: 'Đạt chuẩn vận hành',
    });
  }

  if (wantsDist || (!wantsAlert && !wantsSeries && !wantsPipe && !wantsActions)) {
    const selectField = fieldList.find((f) => f.interface === 'select' || (f.uiSchema?.enum?.length > 0)) || fieldList.find((f) => f.name === 'status');
    widgets.push({
      type: 'distribution-bars',
      title: `Phân bổ theo ${selectField?.title || selectField?.name || 'trạng thái'}`,
      queryId: 'primary',
      field: selectField?.name || 'status',
    });
  }

  if (wantsSeries) {
    widgets.push({
      type: 'timeseries-line',
      title: isTemp ? 'Diễn biến nhiệt độ theo thời gian' : 'Xu hướng chỉ số theo thời gian',
      queryId: 'primary',
      field: metricField,
      warningThreshold: threshold,
      unit,
    });
  }

  if (wantsPipe) {
    widgets.push({
      type: 'stage-pipeline',
      title: 'Quy trình Thẩm định QA',
      stages: ['Tiếp nhận', 'Kiểm định', 'Phê duyệt', 'Hoàn tất'],
      activeIndex: 2,
    });
  }

  if (wantsActions) {
    const targetPath = normGoal.includes('su co') ? '/p/incidents'
      : normGoal.includes('van tai') || normGoal.includes('logistics') ? '/p/logistics'
        : '/p/services';
    const btnLabel = targetPath === '/p/incidents' ? 'Xem Sự cố' : targetPath === '/p/logistics' ? 'Mở Logistics' : 'Mở Kho Tài liệu';
    widgets.push({
      type: 'quick-actions',
      title: 'Thao tác nhanh',
      buttons: [{ label: btnLabel, kind: 'navigate', targetPath, primary: true }],
    });
  }

  const exactTitle = typeof title === 'string' && title.trim() ? title.trim().slice(0, 120) : `Buồng Điều hành ${collectionName}`;
  return sanitizeCreativeBlueprintPayload({
    title: exactTitle,
    subtitle: subtitle || '',
    theme: theme || 'industrial-cockpit',
    columns: 2,
    queries: [{ id: 'primary', collection: collectionName, limit: 50 }],
    widgets,
  });
}

function mapBlockUseToLayoutTag(useName) {
  const u = String(useName || '');
  if (u === 'TableBlockModel') return 'table';
  if (u === 'CreateFormModel') return 'createForm';
  if (u === 'EditFormModel') return 'editForm';
  if (u === 'DetailsBlockModel') return 'details';
  if (u === 'FilterFormModel') return 'filterForm';
  if (u === 'KanbanBlockModel' || u === 'DxosKanbanScheduleBlockModel') return 'kanban';
  if (u === 'ChartBlockModel' || u === 'DxosBiChartBlockModel') return 'chart';
  if (u === 'DxosCreativeStudioBlockModel') return 'creative';
  if (u === 'DxosPortalHeroBlockModel') return 'hero';
  if (u === 'DxosKpiMetricBlockModel') return 'kpi';
  if (u === 'DxosWebGisBlockModel') return 'webgis';
  return u || 'block';
}

function buildRecommendedBlueprintFromFields(collectionName, fields, targetRole = 'ldx_employee', goal = '', existingBlocks = null) {
  const normGoal = stripVietnameseDiacritics(goal || '').toLowerCase();
  const numField = fields.find((f) => ['float', 'integer', 'double', 'decimal', 'number'].includes(f.type) && /temp|nhiet/i.test(`${f.name} ${f.title}`))
    || fields.find((f) => ['float', 'integer', 'double', 'decimal', 'number'].includes(f.type));
  const selectField = fields.find((f) => f.interface === 'select' || (f.uiSchema?.enum?.length > 0)) || fields.find((f) => f.name === 'status');
  const textFields = fields.filter((f) => ['string', 'text'].includes(f.type)).map((f) => f.name).slice(0, 5);
  const widgets = [];
  if (numField) {
    widgets.push({
      type: numField.name.toLowerCase().includes('temp') ? 'thermometer' : 'gauge',
      title: numField.title || numField.name,
      queryId: 'primary',
      metric: 'latest',
      field: numField.name,
      min: numField.name.toLowerCase().includes('temp') ? -30 : 0,
      max: numField.name.toLowerCase().includes('temp') ? 10 : 100,
      warningThreshold: numField.name.toLowerCase().includes('temp') ? -15 : 80,
      unit: numField.name.toLowerCase().includes('temp') ? '°C' : '',
    });
  }
  widgets.push({
    type: 'distribution-bars',
    title: `Phân bổ theo ${selectField?.title || selectField?.name || 'trạng thái'}`,
    queryId: 'primary',
    field: selectField?.name || 'status',
  });
  if (wantsPipelineWidget(normGoal)) {
    widgets.push({
      type: 'stage-pipeline',
      title: `Luồng xử lý (${targetRole})`,
      stages: ['Tiếp nhận', 'Kiểm tra', targetRole.includes('manager') ? 'Phê duyệt' : 'Theo dõi', 'Hoàn tất'],
      activeIndex: 1,
    });
  }
  if (wantsQuickActionsWidget(normGoal)) {
    widgets.push({
      type: 'quick-actions',
      title: 'Thao tác nhanh',
      buttons: [
        { label: 'Kho tri thức P.A.R.A.', kind: 'navigate', targetPath: '/p/services', primary: true },
        { label: 'Danh sách Sự cố', kind: 'navigate', targetPath: '/p/incidents' },
      ],
    });
  }

  const liveList = Array.isArray(existingBlocks) ? existingBlocks : [];
  const hasBlockForType = (bType) => {
    const allowedUses = bType === 'table'
      ? new Set(['TableBlockModel'])
      : bType === 'createForm'
        ? new Set(['CreateFormModel', 'FormBlockModel'])
        : new Set(['KanbanBlockModel', 'DxosKanbanScheduleBlockModel']);
    return liveList.some((blk) => allowedUses.has(blk?.use) && (!blk.collection || !collectionName || blk.collection === collectionName));
  };

  const standardBlocks = [
    { type: 'table', title: `Danh sách ${collectionName}`, collection: collectionName, fields: [...new Set(['code', 'name', ...textFields, numField?.name, 'status'].filter(Boolean))] },
    { type: 'createForm', title: `Tạo mới ${collectionName}`, collection: collectionName, fields: [...new Set(['code', 'name', ...textFields, numField?.name].filter((f) => f && f !== 'status'))] },
    ...(selectField ? [{ type: 'kanban', title: `Bảng trạng thái ${collectionName}`, collection: collectionName }] : []),
  ].map((b) => ({
    ...b,
    alreadyOnPage: hasBlockForType(b.type),
  }));

  const missingRecommendedBlocks = standardBlocks.filter((b) => !b.alreadyOnPage);
  const hasCreativeOnPage = liveList.some((blk) => blk?.use === 'DxosCreativeStudioBlockModel');
  const recommendedGridLayout = [];
  if (liveList.length > 0) {
    recommendedGridLayout.push(liveList.map((blk) => mapBlockUseToLayoutTag(blk.use)));
    if (!hasCreativeOnPage) recommendedGridLayout.push(['creative']);
    if (missingRecommendedBlocks.length) {
      recommendedGridLayout.push(missingRecommendedBlocks.map((b) => b.type));
    }
  } else {
    recommendedGridLayout.push(['creative'], standardBlocks.map((b) => b.type));
  }

  return {
    collectionName,
    targetRole,
    goal: goal || null,
    recommendedCreativeBlock: {
      blockUse: 'DxosCreativeStudioBlockModel',
      blueprint: {
        title: `Bảng Điều hành ${collectionName} [AI Gợi ý]`,
        theme: targetRole.includes('manager') ? 'royal-indigo' : 'industrial-cockpit',
        columns: 2,
        queries: [{ id: 'primary', collection: collectionName, limit: 50 }],
        widgets,
      },
    },
    recommendedStandardBlocks: standardBlocks,
    missingRecommendedBlocks,
    recommendedGridLayout,
  };
}

function createSurfaceAndCreativeTools(deps) {
  const { val, failTool, safeGetResource, invokeResourceAction, createAuditedTool, SLUG_RE, CUSTOM_COLLECTION_RE } = deps;
  const hasRes = (ctx, name) => (typeof safeGetResource === 'function' ? safeGetResource(ctx, name) : null);

  return [
    createAuditedTool({
      name: 'dxos_recommend_page_blueprint',
      adminOnly: true,
      defaultPermission: 'ALLOW',
      introduction: { title: 'Gợi ý Kiến trúc Trang & Block AI', about: 'Đọc schema của collection (hoặc tự dò trên trang hiện tại) và đề xuất Creative Block + Native Blocks + bố cục nhiều cột.' },
      description: 'Inspect live page blocks & target collection (or infer collection from portalSlug) and recommend missing Creative + Native blocks tailored to role & goal without fabricating absent blocks (Admin only).',
      schema: {
        description: 'Blueprint recommendation request.',
        properties: {
          collectionName: { type: 'string', maxLength: 64, description: 'Optional collection name; auto-inferred from portalSlug page when omitted.' },
          portalSlug: { type: 'string', maxLength: 40, description: 'Target portal slug (e.g., services, cold-qa, workspace) to inspect live page layout.' },
          pageTitle: { type: 'string', maxLength: 100, description: 'Optional page title within the portal to inspect before recommending blocks.' },
          targetRole: { type: 'string', default: 'ldx_employee', maxLength: 48, description: 'Target role name (e.g., ldx_employee, ldx_manager) used to tailor recommended widgets and actions.' },
          goal: { type: 'string', maxLength: 240, description: 'Business goal or scenario description guiding block and widget recommendations.' },
        },
      },
      async run(_ctx, db, _actor, args) {
        let existingPageTitle = null;
        let matchedRequestedTitle = true;
        let availablePages = [];
        const existingBlocks = [];
        const existingGridLayout = [];

        let pageNotFound = false;
        let requestedPageTitle = null;
        if (args.portalSlug) {
          const resolved = await resolvePageGrid(db, args.portalSlug, args.pageTitle, val);
          availablePages = resolved.availablePages || [];
          if (args.pageTitle && !resolved.matchedRequestedTitle) {
            pageNotFound = true;
            requestedPageTitle = resolved.requestedPageTitle || String(args.pageTitle).trim();
            existingPageTitle = null;
            matchedRequestedTitle = false;
          } else {
            existingPageTitle = val(resolved.pageRoute, 'title') || null;
            matchedRequestedTitle = resolved.matchedRequestedTitle;
            if (resolved.grid && resolved.flowModelsRepo) {
              const { ordered, layout } = extractGridBlockUids(resolved.grid);
              const rawSubModels = readModelField(resolved.grid, 'subModels');
              const subMap = new Map((Array.isArray(rawSubModels?.items) ? rawSubModels.items : []).map((m) => [readModelField(m, 'uid'), m]));
              const metaByUid = new Map();
              for (const uid of ordered) {
                const model = await hydrateFlowModel(resolved.flowModelsRepo, uid, subMap);
                const meta = readFlowModelMeta(model, uid);
                const summary = {
                  uid: meta.uid,
                  use: meta.use,
                  title: meta.title,
                  collection: meta.collection,
                  dataSourceKey: meta.dataSourceKey,
                };
                existingBlocks.push(summary);
                metaByUid.set(uid, summary);
              }
              const rowOrder = Array.isArray(layout?.rowOrder) && layout.rowOrder.length
                ? layout.rowOrder
                : Object.keys(layout?.rows || {});
              for (const rk of rowOrder) {
                const cols = Array.isArray(layout?.rows?.[rk]) ? layout.rows[rk] : [];
                const rowEntries = cols.flat().filter(Boolean).map((uid) => metaByUid.get(uid) || { uid });
                if (rowEntries.length) existingGridLayout.push(rowEntries);
              }
            }
          }
        }

        const effectiveColName = args.collectionName
          || existingBlocks.find((b) => b.collection && SAFE_COL_RE.test(b.collection))?.collection
          || await inferPortalPrimaryCollection(db, args.portalSlug || '', `${args.pageTitle || ''} ${args.goal || ''}`, val);
        await ensureCollectionFieldInterfaces(db, [effectiveColName], val);
        const { col, fieldList } = await loadCollectionFieldsMeta(db, effectiveColName, val);
        return {
          portalSlug: args.portalSlug || null,
          ...(requestedPageTitle ? { requestedPageTitle } : {}),
          ...(pageNotFound ? { pageNotFound: true } : {}),
          existingPageTitle,
          matchedRequestedTitle,
          availablePages,
          existingBlocks,
          existingGridLayout,
          collectionFound: Boolean(col),
          inspectedFieldsCount: fieldList.length,
          ...buildRecommendedBlueprintFromFields(effectiveColName, fieldList, args.targetRole || 'ldx_employee', args.goal || '', existingBlocks),
        };
      },
    }),

    createAuditedTool({
      name: 'dxos_design_creative_block',
      adminOnly: true,
      defaultPermission: 'ASK',
      introduction: { title: 'Sáng tạo Block Mới (Creative DSL)', about: 'Thiết kế & gắn block tùy biến mới (Gauge, Nhiệt kế, Pipeline, Rule Callout, Quick Actions) an toàn lên Portal từ mô tả tiếng Việt hoặc blueprint.' },
      description: 'Create or update a guardrailed creative DxosCreativeStudioBlockModel on an existing portal page, optionally side-by-side (12:12) next to an existing block or natural block title (Admin only; supports dryRun).',
      schema: {
        description: 'Creative block authoring input (accepts explicit blueprint or natural title/theme/goal).',
        properties: {
          portalSlug: { type: 'string', required: true, maxLength: 40, description: 'Target portal slug (e.g., services, cold-qa, workspace) where the creative block resides.' },
          pageTitle: { type: 'string', maxLength: 100, description: 'Optional target page title within the portal; defaults to the primary landing page when omitted.' },
          blockUid: { type: 'string', maxLength: 80, description: 'Existing Creative block UID when editing.' },
          placeBesideBlockUid: { type: 'string', maxLength: 80, description: 'Optional existing block UID (or Vietnamese title) to share a [12, 12] 2-column row.' },
          placeBesideTitle: { type: 'string', maxLength: 100, description: 'Natural Vietnamese block title or hint to place side-by-side (e.g., "Chỉ số" or "KPI").' },
          placeAfterBlockUid: { type: 'string', maxLength: 80, description: 'Optional existing block UID to insert directly below.' },
          placeBelowTitle: { type: 'string', maxLength: 100, description: 'Optional Vietnamese block title to insert directly below.' },
          position: { type: 'string', enum: ['top', 'bottom'], description: 'Optional vertical position when inserting without placeBeside.' },
          collectionName: { type: 'string', maxLength: 64, description: 'Primary collection name bound to queries inside the creative block.' },
          title: { type: 'string', maxLength: 120, description: 'Exact title for the creative block; MUST preserve user-requested words verbatim (including words like "thử").' },
          subtitle: { type: 'string', maxLength: 240, description: 'Optional concise subtitle shown below the creative block header.' },
          theme: { type: 'string', enum: ['industrial-cockpit', 'emerald-ops', 'amber-alert', 'royal-indigo', 'clean-light'], description: 'Visual color theme preset for the creative block.' },
          goal: { type: 'string', maxLength: 600, description: 'Natural language description of metrics, thresholds, alerts, pipeline, and navigation buttons.' },
          blueprint: { type: 'object', description: 'Optional Creative DSL { title, subtitle, badge, theme, columns, queries, widgets }.' },
          blueprintJson: { type: 'string', maxLength: 8000, description: 'Optional JSON string version of blueprint.' },
          dryRun: { type: 'boolean', default: false, description: 'When true, previews the generated creative blueprint without persisting changes.' },
        },
      },
      async run(_ctx, db, actor, args) {
        if (!SLUG_RE.test(args.portalSlug)) throw failTool('PORTAL_SLUG_INVALID', 400, 'Slug portal không hợp lệ.');
        const resolved = await resolvePageGrid(db, args.portalSlug, args.pageTitle, val);
        if (args.pageTitle && !resolved.matchedRequestedTitle) {
          const availTitles = (resolved.availablePages || []).map((p) => p.title).filter(Boolean);
          throw Object.assign(
            failTool('PAGE_NOT_FOUND', 404, `Không tìm thấy trang "${args.pageTitle}" trên portal "${args.portalSlug}". Các trang hiện có: ${availTitles.join(', ') || 'không có'}.`),
            { availablePages: resolved.availablePages || [] },
          );
        }
        const { flowModelsRepo, pageRoute, grid } = resolved;
        const explicitCandidate = args.blueprintJson || args.blueprint;
        const parsedExplicit = explicitCandidate ? sanitizeCreativeBlueprintPayload(explicitCandidate) : null;
        let cleanBp = parsedExplicit && parsedExplicit.widgets.length ? parsedExplicit : null;
        if (cleanBp) {
          if (typeof args.title === 'string' && args.title.trim()) {
            cleanBp.title = args.title.trim().slice(0, 120);
          }
          if (typeof args.subtitle === 'string' && args.subtitle.trim()) {
            cleanBp.subtitle = args.subtitle.trim().slice(0, 260);
          }
          if (args.theme && VALID_CREATIVE_THEMES.has(args.theme)) {
            cleanBp.theme = args.theme;
          }
        } else {
          const inferredCol = args.collectionName || await inferPortalPrimaryCollection(db, args.portalSlug, args.pageTitle, val);
          const { fieldList } = await loadCollectionFieldsMeta(db, inferredCol, val);
          cleanBp = synthesizeNaturalCreativeBlueprint({
            collectionName: inferredCol,
            fieldList,
            title: args.title || parsedExplicit?.title,
            subtitle: args.subtitle || parsedExplicit?.subtitle,
            theme: args.theme || parsedExplicit?.theme || 'industrial-cockpit',
            goal: args.goal || args.title || '',
          });
        }
        const besideHint = args.placeBesideBlockUid || args.placeBesideTitle;
        const resolvedBesideUid = besideHint ? await resolveBlockUidByHint(flowModelsRepo, grid, besideHint) : null;
        const afterHint = args.placeAfterBlockUid || args.placeBelowTitle;
        const resolvedAfterUid = afterHint ? await resolveBlockUidByHint(flowModelsRepo, grid, afterHint) : null;
        const warnings = [];
        if (besideHint && !resolvedBesideUid) {
          warnings.push(`Không tìm thấy khối "${besideHint}" để đặt ngang cạnh; đã chèn khối theo vị trí mặc định.`);
        }
        if (afterHint && !resolvedAfterUid) {
          warnings.push(`Không tìm thấy khối "${afterHint}" để chèn phía dưới.`);
        }
        const placementWarning = warnings.length ? warnings.join(' ') : null;

        if (args.dryRun) {
          return {
            dryRun: true,
            applied: false,
            notAppliedWarning: 'Đây chỉ là bản xem trước (dryRun); block sáng tạo CHƯA được gắn lên portal.',
            portalSlug: args.portalSlug,
            blockUse: 'DxosCreativeStudioBlockModel',
            placeBesideBlockUid: resolvedBesideUid,
            ...(placementWarning ? { placementWarning } : {}),
            blueprint: cleanBp,
          };
        }
        if (!grid || !flowModelsRepo) throw failTool('PAGE_GRID_NOT_FOUND', 404, `Không tìm thấy trang/grid trên portal "${args.portalSlug}".`);

        await capturePageSnapshot(db, { portalSlug: args.portalSlug, pageTitle: val(pageRoute, 'title') || args.pageTitle, note: `Before creative block: ${cleanBp.title}`, createdByUsername: actor.username, organizationId: actor.organizationId }, val);

        const uid = args.blockUid || `dxos-cr-${args.portalSlug}-${Date.now().toString(36)}`;
        const cfg = { title: cleanBp.title, blueprintJson: JSON.stringify(cleanBp) };
        await flowModelsRepo.upsertModel({
          uid,
          use: 'DxosCreativeStudioBlockModel',
          parentId: grid.uid,
          subKey: 'items',
          subType: 'array',
          props: cfg,
          stepParams: { dxosBlockSettings: { config: cfg } },
        });

        let sideBySideWith = null;
        let nextLayout = null;
        if (!args.blockUid) {
          const placed = await placeBesideOrInsertBlock(flowModelsRepo, grid, uid, resolvedBesideUid, failTool, {
            position: args.position,
            placeAfterBlockUid: resolvedAfterUid,
          });
          nextLayout = placed.nextLayout;
          sideBySideWith = placed.sideBySideWith;
        }
        const blockCount = nextLayout ? Object.values(nextLayout.rows || {}).flat(2).length : extractGridBlockUids(grid).ordered.length;
        bumpSurfaceRevision(args.portalSlug, {
          organizationId: actor.organizationId,
          pageTitle: val(pageRoute, 'title') || args.pageTitle,
          blockCount,
          layoutSignature: computeLayoutSignature({ props: nextLayout || grid.props }),
          lastMutatedUid: uid,
          gridUid: grid?.uid || null,
          tabUid: val(grid, 'parentId') || null,
          scopes: ['flowModels'],
          message: `AI đã sáng tạo & gắn block "${cleanBp.title}"`,
        });

        return {
          applied: true,
          portalSlug: args.portalSlug,
          pageTitle: val(pageRoute, 'title') || args.pageTitle || null,
          blockUid: uid,
          blockUse: 'DxosCreativeStudioBlockModel',
          theme: cleanBp.theme,
          widgetCount: cleanBp.widgets.length,
          sideBySideWith,
          ...(placementWarning ? { placementWarning } : {}),
          blueprint: cleanBp,
        };
      },
    }),

    createAuditedTool({
      name: 'dxos_snapshot_or_rollback_page',
      adminOnly: true,
      defaultPermission: 'ASK',
      introduction: { title: 'Snapshot & Rollback Bố cục (Time-Machine)', about: 'Lưu, xem lịch sử và khôi phục nguyên trạng bố cục trang chỉ với 1 bước.' },
      description: 'Capture, list, or restore page block & grid layout snapshots stored in latticeUiSnapshots (Admin only).',
      schema: {
        description: 'Page Time-Machine snapshot operation.',
        properties: {
          action: { type: 'string', required: true, enum: ['snapshot', 'listSnapshots', 'rollback'], description: 'Time-Machine operation: snapshot current layout, listSnapshots, or rollback to a saved snapshot.' },
          portalSlug: { type: 'string', required: true, maxLength: 40, description: 'Target portal slug whose page snapshot is captured, listed, or restored.' },
          pageTitle: { type: 'string', maxLength: 100, description: 'Optional page title within the portal; throws 404 PAGE_NOT_FOUND if specified and not found.' },
          snapshotUid: { type: 'string', maxLength: 80, description: 'Target snapshot UID to restore when action is rollback; defaults to latest when omitted.' },
          note: { type: 'string', maxLength: 160, description: 'Optional descriptive label saved with a manual layout snapshot.' },
        },
      },
      async run(_ctx, db, actor, args) {
        if (!SLUG_RE.test(args.portalSlug)) throw failTool('PORTAL_SLUG_INVALID', 400, 'Slug portal không hợp lệ.');
        await ensureUiSnapshotsReady(db);
        if (args.action === 'snapshot') {
          const snap = await capturePageSnapshot(db, { portalSlug: args.portalSlug, pageTitle: args.pageTitle, note: args.note || 'Manual snapshot', createdByUsername: actor.username, organizationId: actor.organizationId }, val);
          return { saved: Boolean(snap), snapshot: snap };
        }
        if (args.action === 'listSnapshots') {
          const snapRepo = db?.getRepository?.('latticeUiSnapshots');
          const snapFilter = {
            portalSlug: args.portalSlug,
            ...(!actor.isRoot && actor.organizationId ? { organizationId: actor.organizationId } : {}),
          };
          const rows = snapRepo ? (await snapRepo.find({ filter: snapFilter, sort: ['-id'], limit: 15 })) || [] : [];
          return {
            portalSlug: args.portalSlug,
            snapshots: rows.map((r) => ({
              snapshotUid: val(r, 'snapshotUid'),
              organizationId: val(r, 'organizationId') || null,
              pageTitle: val(r, 'pageTitle'),
              note: val(r, 'note'),
              blockCount: Array.isArray(val(r, 'blocks')) ? val(r, 'blocks').length : 0,
              createdByUsername: val(r, 'createdByUsername'),
            })),
          };
        }
        return restorePageSnapshot(db, { portalSlug: args.portalSlug, pageTitle: args.pageTitle, snapshotUid: args.snapshotUid, organizationId: actor.organizationId, allowCrossOrg: Boolean(actor.isRoot) }, val);
      },
    }),

    createAuditedTool({
      name: 'dxos_provision_role_workspace',
      adminOnly: true,
      defaultPermission: 'ASK',
      introduction: { title: 'Dựng Trọn Gói Phân hệ theo Vai trò Mới', about: 'Tạo Role ldx_* mới → RBAC cấp trường → Trang mới + Creative Block → Trợ lý AI riêng.' },
      description: 'End-to-end workspace architect: create custom ldx_* role (auto-slugified from roleTitle if omitted), set field-level RBAC (supports Vietnamese field titles), create dedicated portal page with Creative + Table blocks, and provision a dedicated non-admin AI assistant.',
      schema: {
        description: 'Role-to-Workspace & AI provision request.',
        properties: {
          roleName: { type: 'string', maxLength: 42, description: 'Optional ldx_* role slug; auto-generated from roleTitle when omitted.' },
          roleTitle: { type: 'string', maxLength: 100 },
          portalSlug: { type: 'string', required: true, maxLength: 40 },
          pageTitle: { type: 'string', required: true, maxLength: 100 },
          collectionName: { type: 'string', maxLength: 64, description: 'Optional collection name; auto-inferred from portal when omitted.' },
          lockedFields: { type: 'array', items: { type: 'string' }, description: 'Field names or Vietnamese field titles to lock from edits.' },
          creativeTheme: { type: 'string', enum: ['industrial-cockpit', 'emerald-ops', 'amber-alert', 'royal-indigo', 'clean-light'], default: 'amber-alert' },
          aiUsername: { type: 'string', maxLength: 60 },
          aiNickname: { type: 'string', maxLength: 120 },
          dryRun: { type: 'boolean', default: false },
        },
      },
      async run(ctx, db, actor, args) {
        let effectiveRoleName = args.roleName
          ? String(args.roleName).trim()
          : (args.roleTitle ? slugifyVietnameseToLdxRole(args.roleTitle) : '');
        if (!isBusinessRoleName(effectiveRoleName)) {
          throw failTool('ROLE_FORBIDDEN', 403, 'Tên vai trò phải theo mẫu [a-z][a-z0-9_]+ và không thuộc nhóm vai trò hệ thống bị cấm.');
        }
        if (!SLUG_RE.test(args.portalSlug || '')) throw failTool('PORTAL_SLUG_INVALID', 400, 'Slug portal không hợp lệ.');
        const effectiveColName = args.collectionName || await inferPortalPrimaryCollection(db, args.portalSlug, null, val);
        const { fieldList } = await loadCollectionFieldsMeta(db, effectiveColName, val);
        const effectiveLocked = resolveFieldNamesByNaturalLabels(fieldList, args.lockedFields || []);
        if (args.dryRun) {
          return {
            dryRun: true,
            applied: false,
            notAppliedWarning: 'Đây chỉ là bản xem trước (dryRun); vai trò, phân quyền và trang làm việc CHƯA được tạo.',
            planned: {
              roleName: effectiveRoleName,
              portalSlug: args.portalSlug,
              pageTitle: args.pageTitle,
              collectionName: effectiveColName,
              lockedFields: effectiveLocked,
              creativeTheme: args.creativeTheme || 'amber-alert',
              aiUsername: normalizeAiUsername(args.aiUsername, effectiveRoleName),
            },
          };
        }

        // 1. Ensure custom role (handling roles_title_key uniqueness) + dataSource RBAC + locked fields
        const rolesRepo = db?.getRepository?.('roles');
        let desiredTitle = String(args.roleTitle || `Lattice — ${effectiveRoleName}`).trim();
        if (rolesRepo) {
          let role = await rolesRepo.findOne({ filter: { name: effectiveRoleName } });
          const byTitle = desiredTitle ? await rolesRepo.findOne({ filter: { title: desiredTitle } }) : null;
          const byTitleName = val(byTitle, 'name');
          if (!role && byTitle && byTitleName) {
            if (LDX_ROLE_RE.test(byTitleName)) {
              effectiveRoleName = byTitleName;
              role = byTitle;
            } else {
              desiredTitle = `${desiredTitle} (${effectiveRoleName})`;
            }
          } else if (role && byTitle && byTitleName && byTitleName !== effectiveRoleName) {
            desiredTitle = `${desiredTitle} (${effectiveRoleName})`;
          }
          const rVals = { name: effectiveRoleName, title: desiredTitle, allowConfigure: false, allowNewMenu: false, allowNewAiEmployee: false, strategy: { actions: [] }, snippets: [] };
          if (role && typeof role.update === 'function') await role.update({ title: rVals.title });
          else if (!role) await rolesRepo.create({ values: rVals });
        }
        const effectiveAiUsername = normalizeAiUsername(args.aiUsername, effectiveRoleName);
        const dsRolesRepo = db?.getRepository?.('dataSourcesRoles');
        if (dsRolesRepo && !(await dsRolesRepo.findOne({ filter: { roleName: effectiveRoleName, dataSourceKey: 'main' } }))) {
          await dsRolesRepo.create({ values: { roleName: effectiveRoleName, dataSourceKey: 'main' } });
        }
        const fieldNames = fieldList.map((f) => f.name).filter(Boolean);
        const actionsSpec = buildRbacActionsSpec({
          actions: ['view', 'create'],
          readableFields: fieldNames.length ? fieldNames : ['id', 'code', 'name', 'status'],
          writableFields: fieldNames.length ? fieldNames : ['code', 'name'],
          lockedFields: effectiveLocked,
          collectionName: effectiveColName,
          db,
        });
        const resRepo = db?.getRepository?.('dataSourcesRolesResources');
        if (resRepo) {
          const exRes = await resRepo.findOne({ filter: { roleName: effectiveRoleName, dataSourceKey: 'main', name: effectiveColName } });
          const exId = exRes ? val(exRes, 'id') : null;
          let savedModel = null;
          if (exRes && typeof resRepo.update === 'function') {
            const updated = await resRepo.update({
              filter: { roleName: effectiveRoleName, dataSourceKey: 'main', name: effectiveColName },
              values: { usingActionsConfig: true, actions: actionsSpec },
              updateAssociationValues: ['actions'],
            });
            const cand = Array.isArray(updated) ? updated[0] : updated;
            savedModel = cand && typeof cand === 'object' ? cand : null;
          } else if (exRes && typeof exRes.update === 'function') {
            const upd = await exRes.update({ usingActionsConfig: true, actions: actionsSpec });
            savedModel = upd && typeof upd === 'object' ? upd : null;
          } else {
            savedModel = await resRepo.create({ values: { roleName: effectiveRoleName, dataSourceKey: 'main', name: effectiveColName, usingActionsConfig: true, actions: actionsSpec } });
          }

          const acls = [];
          const dsAcl = ctx?.app?.dataSourceManager?.dataSources?.get?.('main')?.acl;
          const appAcl = ctx?.app?.acl;
          if (dsAcl) acls.push(dsAcl);
          if (appAcl && appAcl !== dsAcl) acls.push(appAcl);
          if (acls.length) {
            let targetModel = savedModel && typeof savedModel === 'object' ? savedModel : null;
            if (!targetModel || typeof targetModel.writeToACL !== 'function') {
              try {
                let refetched = exId != null
                  ? await resRepo.findOne({ filter: { id: exId }, appends: ['actions', 'actions.scope'] })
                  : null;
                if (!refetched) {
                  refetched = await resRepo.findOne({
                    filter: { roleName: effectiveRoleName, dataSourceKey: 'main', name: effectiveColName },
                    appends: ['actions', 'actions.scope'],
                  });
                }
                if (refetched && typeof refetched.writeToACL === 'function') targetModel = refetched;
              } catch {
                // Non-fatal in minimal mock harnesses
              }
            }
            for (const acl of acls) {
              if (typeof acl.getRole === 'function' && !acl.getRole(effectiveRoleName) && typeof acl.define === 'function') {
                acl.define({ role: effectiveRoleName });
              }
              if (typeof targetModel?.writeToACL === 'function') {
                await targetModel.writeToACL({ acl });
              } else {
                const roleObj = acl.getRole?.(effectiveRoleName);
                if (!roleObj) continue;
                if (typeof roleObj.writeToACL === 'function') {
                  await roleObj.writeToACL({ resourceName: effectiveColName, usingActionsConfig: true, actions: actionsSpec });
                } else {
                  roleObj.revokeResource?.(effectiveColName);
                  for (const act of actionsSpec) {
                    roleObj.grantAction?.(`${effectiveColName}:${act.name}`, {
                      ...(Array.isArray(act.fields) ? { fields: act.fields } : {}),
                      ...(act.scope ? { scope: act.scope } : {}),
                    });
                  }
                }
              }
            }
          }
        }

        // 2. Grant Portal visibility + compose new Page (idempotent) + attach Creative Block + propagate role
        const layoutUid = `ldx-portal-${args.portalSlug}`;
        const portalSet = await collectPortalRouteSet(db, args.portalSlug);
        const existingPortalRoutes = resolvePortalRoutes(portalSet.routes, portalSet.links, layoutUid, val);
        const existingRouteIds = existingPortalRoutes.map((r) => val(r, 'id')).filter((id) => id != null);

        if (hasRes(ctx, 'latticePortals')) {
          const portalsRepo = db?.getRepository?.('uiLayouts');
          const curPortal = portalsRepo ? await portalsRepo.findOne({ filter: { uid: layoutUid } }) : null;
          const rolesRoutesRepo = db?.getRepository?.('rolesDesktopRoutes');
          let existingRoles = [];
          if (rolesRoutesRepo && existingRouteIds.length) {
            const grants = (await rolesRoutesRepo.find({ filter: { desktopRouteId: { $in: existingRouteIds } }, limit: 400 })) || [];
            existingRoles = grants.map((g) => val(g, 'roleName')).filter((r) => isBusinessRoleName(r));
          }
          const mergedRoles = [...new Set([...existingRoles, effectiveRoleName])];
          await invokeResourceAction(ctx, 'latticePortals', 'save', {
            values: {
              ...(curPortal ? { uid: layoutUid } : {}),
              slug: args.portalSlug,
              title: val(curPortal, 'title') || `Portal ${args.portalSlug}`,
              layoutType: 'desktop',
              enabled: true,
              roles: mergedRoles,
            },
          });
        }
        const routeScopeOpts = { organizationId: actor?.organizationId, isRoot: Boolean(actor?.isRoot) };
        await propagatePortalRolesToRoutes(db, layoutUid, existingRouteIds, [effectiveRoleName], val, routeScopeOpts);

        const targetPageTitleNorm = String(args.pageTitle || '').trim().toLowerCase();
        const existingExactPage = existingPortalRoutes.some(
          (r) => ['flowPage', 'page'].includes(val(r, 'type')) && String(val(r, 'title') || '').trim().toLowerCase() === targetPageTitleNorm,
        );
        const tableFields = (fieldNames.length ? fieldNames : ['code', 'name', 'status']).slice(0, 7);
        await ensureCollectionFieldInterfaces(db, [effectiveColName], val);
        const { fieldList: hydratedFieldList } = await loadCollectionFieldsMeta(db, effectiveColName, val);
        const bpDefaults = await buildBlueprintCollectionDefaults([{ collectionName: effectiveColName, fields: hydratedFieldList.length ? hydratedFieldList : fieldList }], db, val);
        const bp = {
          version: '1',
          mode: 'create',
          defaults: bpDefaults,
          navigation: { layoutUid, group: { title: args.roleTitle || args.pageTitle, icon: 'SafetyCertificateOutlined' }, item: { title: args.pageTitle, icon: 'DashboardOutlined' } },
          page: { title: args.pageTitle, displayTitle: true, enableTabs: false },
          tabs: [{ title: args.pageTitle, blocks: [{ key: `role-tbl-${Date.now().toString(36)}`, type: 'table', title: `Dữ liệu · ${args.pageTitle}`, collection: effectiveColName, fields: tableFields, actions: ['filter', 'refresh'] }] }],
        };
        if (hasRes(ctx, 'flowSurfaces') && !existingExactPage) {
          await invokeResourceAction(ctx, 'flowSurfaces', 'applyBlueprint', { values: bp });
        }

        const resolved = await resolvePageGrid(db, args.portalSlug, args.pageTitle, val);
        const createdRouteIds = resolved.pageRoute
          ? [val(resolved.pageRoute, 'parentId'), val(resolved.pageRoute, 'id'), ...resolved.portalRoutes.filter((r) => String(val(r, 'parentId')) === String(val(resolved.pageRoute, 'id'))).map((r) => val(r, 'id'))].filter((id) => id != null)
          : [];
        await propagatePortalRolesToRoutes(db, resolved.layoutUid, createdRouteIds, [effectiveRoleName], val, routeScopeOpts);

        let creativeUid = null;
        if (resolved.grid?.uid && resolved.flowModelsRepo?.upsertModel) {
          const recBp = buildRecommendedBlueprintFromFields(effectiveColName, fieldList, effectiveRoleName, args.pageTitle).recommendedCreativeBlock.blueprint;
          const cleanBp = sanitizeCreativeBlueprintPayload({ ...recBp, title: `Trạm ${args.roleTitle || effectiveRoleName} [AI Creative]`, theme: args.creativeTheme || 'amber-alert' });
          creativeUid = `dxos-cr-role-${args.portalSlug}-${Date.now().toString(36)}`;
          const cfg = { title: cleanBp.title, blueprintJson: JSON.stringify(cleanBp) };
          await resolved.flowModelsRepo.upsertModel({
            uid: creativeUid,
            use: 'DxosCreativeStudioBlockModel',
            parentId: resolved.grid.uid,
            subKey: 'items',
            subType: 'array',
            props: cfg,
            stepParams: { dxosBlockSettings: { config: cfg } },
          });
          await placeBesideOrInsertBlock(resolved.flowModelsRepo, resolved.grid, creativeUid, null, failTool);
        }

        // 3. Provision non-admin AI Assistant scoped to the new role & portal
        const aiUsername = effectiveAiUsername;
        const aiNickname = String(args.aiNickname || `Trợ lý ${args.roleTitle || effectiveRoleName} AI`).trim();
        const adminToolList = Array.isArray(deps.ADMIN_BUILDER_TOOL_NAMES) ? deps.ADMIN_BUILDER_TOOL_NAMES : [];
        const resolvedOrgId = await resolveDefaultOrganizationId(db, { actor, ctx, fallback: 'default' });
        const rawProfile = {
          username: aiUsername,
          nickname: aiNickname,
          position: `Trợ lý Chuyên trách ${args.roleTitle || effectiveRoleName}`,
          departmentScope: effectiveRoleName,
          organizationId: resolvedOrgId,
          isAdminBuilder: false,
          allowedRoles: Array.from(new Set(['root', 'admin', 'ldx_admin', effectiveRoleName])),
          portalBindings: [args.portalSlug],
          toolPermissions: {
            dxos_search_enterprise_context: 'ALLOW',
            dxos_my_workflow_tasks: 'ALLOW',
            dxos_execute_record_action: 'ASK',
            dxos_orchestrate_enterprise_case: 'ASK',
          },
          quickPrompts: [{ label: `Tóm tắt ${args.pageTitle}`, prompt: `Kiểm tra dữ liệu mới nhất trên trang ${args.pageTitle}.` }],
          systemPrompt: `Bạn là ${aiNickname} hỗ trợ vai trò ${args.roleTitle || effectiveRoleName} tại không gian /p/${args.portalSlug} (${args.pageTitle}). Tuyệt đối tuân thủ các trường bị khóa phân quyền: ${effectiveLocked.join(', ') || 'không có'}. Giao tiếp tự nhiên bằng tiếng Việt.`,
        };
        const validatedProfile = enforceProfileRoleLock(validateAiProfilePayload(rawProfile, { adminToolNames: adminToolList }), adminToolList);
        const profRepo = db?.getRepository?.('latticeAiProfiles');
        if (profRepo) {
          const exProf = await profRepo.findOne({ filter: { username: validatedProfile.username } });
          if (exProf && typeof exProf.update === 'function') await exProf.update(validatedProfile);
          else await profRepo.create({ values: validatedProfile });
        }
        await syncProfileToNocobaseAi(db, validatedProfile, { adminToolNames: adminToolList });
        await recordAiAuditLog(db, {
          actorUserId: actor.userId,
          actorUsername: actor.username,
          organizationId: actor.organizationId,
          channel: 'studio-sync',
          aiEmployee: validatedProfile.username,
          toolName: 'dxos_provision_role_workspace',
          argsSummary: { roleName: effectiveRoleName, portalSlug: args.portalSlug, pageTitle: args.pageTitle },
          status: 'allowed',
          resultSummary: `Provisioned role ${effectiveRoleName}, page ${args.pageTitle}, AI ${validatedProfile.username}`,
        });
        bumpSurfaceRevision(args.portalSlug, {
          organizationId: actor.organizationId,
          pageTitle: args.pageTitle,
          lastMutatedUid: creativeUid,
          gridUid: resolved?.grid?.uid || null,
          tabUid: val(resolved?.grid, 'parentId') || resolved?.tabSchemaUid || null,
          scopes: ['flowModels', 'routes', 'portals'],
          message: `Đã dựng trọn gói cho vai trò ${effectiveRoleName}`,
        });

        return {
          provisioned: true,
          roleName: effectiveRoleName,
          portalSlug: args.portalSlug,
          pageTitle: args.pageTitle,
          collectionName: effectiveColName,
          creativeBlockUid: creativeUid,
          aiEmployee: validatedProfile.username,
          lockedFields: effectiveLocked,
        };
      },
    }),
  ];
}

module.exports = {
  LDX_ROLE_RE,
  BUSINESS_ROLE_RE,
  RESERVED_SYSTEM_ROLES,
  BUILTIN_LAYOUT_UIDS,
  SHARED_CORE_PORTAL_SLUGS,
  isBusinessRoleName,
  IMMUTABLE_WRITE_FIELDS,
  NATIVE_SURFACE_ACTIONS,
  VALID_WIDGET_TYPES,
  stripVietnameseDiacritics,
  normalizePageTitle,
  slugifyVietnameseToLdxRole,
  normalizeAiUsername,
  inferPortalPrimaryCollection,
  resolveBlockUidByHint,
  resolveFieldNamesByNaturalLabels,
  synthesizeNaturalCreativeBlueprint,
  collectPortalRouteSet,
  resolvePortalRoutes,
  findPortalTargetPage,
  findPortalTargetPageWithMeta,
  extractGridBlockUids,
  buildGridLayoutV2,
  computeLayoutSignature,
  normalizeGridState,
  computeMultiColumnGrid,
  resolvePageGrid,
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
  DEFAULT_CORE_BUSINESS_COLLECTIONS,
  inferCanonicalInterfaceSpec,
  ensureCollectionFieldInterfaces,
  sanitizeCreativeBlueprintPayload,
  ensureUiSnapshotsReady,
  capturePageSnapshot,
  restorePageSnapshot,
  surfaceRevisionStore,
  bumpSurfaceRevision,
  getSurfaceRevisionState,
  buildRecommendedBlueprintFromFields,
  createSurfaceAndCreativeTools,
};
