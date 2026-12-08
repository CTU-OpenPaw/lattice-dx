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
  installRlsTransactionBridge,
  getActiveRlsContext,
  canUsePgRlsSession,
  isValidOrganizationId,
  setContextRlsTransaction,
  setTransactionRlsOrg,
  setTransactionRlsBypass,
  withTenantRlsContext,
  withSystemRlsBypass,
  runInRlsSavepoint,
} = require('./pg-rls');

function failure(code, status = 403, message = code) {
  return Object.assign(new Error(message), {code, status});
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
const value = (row, key) => typeof row?.get === 'function' ? row.get(key) : row?.[key];
async function resolveNativeActor(db, user, options = {}) {
  const id = value(user, 'id');
  if (id == null || !/^[1-9]\d*$/.test(String(id))) throw failure('NATIVE_LOGIN_REQUIRED', 401);
  const findEmployee = (findOptions) => db.getRepository('latticeEmployees').find({ ...findOptions, filter: { userId: id }, limit: 2 });
  let rows;
  if (!options.transaction && !getActiveRlsContext()?.transaction && canUsePgRlsSession(db)) {
    rows = await withSystemRlsBypass(db, (transaction) => findEmployee({ ...options, transaction }));
  } else if (options.transaction && !getActiveRlsContext()?.transaction && canUsePgRlsSession(db)) {
    const prevRaw = await db.sequelize.query("SELECT current_setting('app.rls_bypass', true) AS prev", {
      transaction: options.transaction,
    });
    const prevBypass = prevRaw?.[0]?.[0]?.prev ?? '';
    if (prevBypass !== 'on') {
      await setTransactionRlsBypass(db, options.transaction);
    }
    try {
      rows = await findEmployee(options);
    } finally {
      if (prevBypass !== 'on') {
        await db.sequelize.query("SELECT set_config('app.rls_bypass', :prev, true)", {
          replacements: { prev: prevBypass },
          transaction: options.transaction,
        }).catch(() => {});
      }
    }
  } else {
    rows = await findEmployee(options);
  }
  if (rows.length > 1) throw failure('NATIVE_MEMBERSHIP_AMBIGUOUS');
  const employee = rows[0];
  if (!employee || value(employee,'active') !== true) throw failure('NATIVE_MEMBERSHIP_REQUIRED');
  const organizationId = value(employee,'organizationId');
  if (typeof organizationId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(organizationId)) throw failure('NATIVE_MEMBERSHIP_INVALID');
  return {userId:String(id),employeeId:value(employee,'id'),organizationId,departmentId:value(employee,'departmentId')};
}
function validOrgId(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'all') return null;
  return isValidOrganizationId(trimmed) ? trimmed : null;
}
async function resolveRootDefaultOrgAndActor(db, ctx, transaction = null) {
  const headerOrg = validOrgId(typeof ctx?.get === 'function' ? ctx.get('X-Organization-Id') : null)
    || validOrgId(ctx?.state?.defaultOrgId);
  if (headerOrg) {
    return { organizationId: headerOrg, employeeId: null, departmentId: null };
  }

  const execQuery = async (fn) => {
    if (transaction && getActiveRlsContext()?.transaction) {
      return runInRlsSavepoint(db, (spTx) => fn(spTx || transaction));
    }
    return fn(transaction || null);
  };

  const userId = value(ctx?.state?.currentUser, 'id');
  if (userId != null && /^[1-9]\d*$/.test(String(userId))) {
    try {
      const empRepo = db?.getRepository?.('latticeEmployees');
      if (empRepo && (typeof empRepo.find === 'function' || typeof empRepo.findOne === 'function')) {
        const rows = await execQuery(async (tx) => {
          const txOpt = tx ? { transaction: tx } : {};
          if (typeof empRepo.find === 'function') {
            return empRepo.find({ ...txOpt, filter: { userId }, limit: 2 });
          }
          const one = await empRepo.findOne({ ...txOpt, filter: { userId } });
          return one ? [one] : [];
        });
        if (Array.isArray(rows)) {
          const activeEmp = rows.find((row) => row && value(row, 'active') === true && validOrgId(value(row, 'organizationId')));
          if (activeEmp) {
            return {
              organizationId: validOrgId(value(activeEmp, 'organizationId')),
              employeeId: value(activeEmp, 'id') ?? null,
              departmentId: value(activeEmp, 'departmentId') ?? null,
            };
          }
        }
      }
    } catch {}
  }

  const envOrg = validOrgId(process.env.DX_DEFAULT_ORGANIZATION_ID)
    || validOrgId(process.env.LATTICE_DEFAULT_ORGANIZATION_ID);
  if (envOrg) {
    return { organizationId: envOrg, employeeId: null, departmentId: null };
  }

  const findFirstOrgFromRepo = async (repoName, filters, extractOrg) => {
    let repo;
    try {
      repo = db?.getRepository?.(repoName);
    } catch {
      return null;
    }
    if (!repo || (typeof repo.find !== 'function' && typeof repo.findOne !== 'function')) return null;
    for (const filter of filters) {
      try {
        const rows = await execQuery(async (tx) => {
          const txOpt = tx ? { transaction: tx } : {};
          if (typeof repo.find === 'function') {
            return repo.find({ ...txOpt, filter, sort: ['id'], limit: 1 });
          }
          const one = await repo.findOne({ ...txOpt, filter, sort: ['id'] });
          return one ? [one] : [];
        });
        const row = Array.isArray(rows) ? rows[0] : null;
        if (row) {
          const orgId = validOrgId(extractOrg(row));
          if (orgId) return orgId;
        }
      } catch {}
    }
    return null;
  };

  const orgFromOrgs = await findFirstOrgFromRepo(
    'latticeOrganizations',
    [{ active: true }, {}],
    (row) => value(row, 'organizationId') || value(row, 'code'),
  );
  if (orgFromOrgs) {
    return { organizationId: orgFromOrgs, employeeId: null, departmentId: null };
  }

  const orgFromEmp = await findFirstOrgFromRepo(
    'latticeEmployees',
    [{ active: true }],
    (row) => value(row, 'organizationId'),
  );
  if (orgFromEmp) {
    return { organizationId: orgFromEmp, employeeId: null, departmentId: null };
  }

  const orgFromDept = await findFirstOrgFromRepo(
    'latticeDepartments',
    [{ active: true }],
    (row) => value(row, 'organizationId'),
  );
  if (orgFromDept) {
    return { organizationId: orgFromDept, employeeId: null, departmentId: null };
  }

  return { organizationId: null, employeeId: null, departmentId: null };
}
const CUSTOM_COLLECTION_RE = /^latticeCustom[A-Z][A-Za-z0-9]{1,40}$/;
const IMMUTABLE_VOUCHER_STATUSES = new Set(['submitted', 'approved', 'completed', 'cancelled']);
const SENSITIVE_FILTER_KEY_RE = /password|secret|token|apikey|api_key|identitySubject|privateKey|salt|(?:password|secret|pin|auth|session|key|token)_?hash|^hash$/i;
const ESS_OWN_SCOPED_COLLECTIONS = new Set([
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
const ESS_PRIVILEGED_ROLES = new Set(['ldx_hr', 'ldx_director', 'ldx_admin', 'admin', 'root']);
const ESS_IT_ASSETS_READ_ROLES = new Set([
  'ldx_it_admin',
  'ldx_hr',
  'ldx_finance',
  'ldx_director',
  'ldx_auditor',
  'ldx_admin',
  'admin',
  'root',
]);
const ESS_IT_ASSETS_WRITE_ROLES = new Set(['ldx_it_admin', 'ldx_admin', 'admin', 'root']);
const SELF_ACTOR_ADMIN_OVERRIDES = Object.freeze({
  latticeCustomResourceBookings: new Set(['ldx_it_admin', 'ldx_admin', 'admin', 'root']),
  latticeCustomProjectTasks: new Set(['ldx_pmo_lead', 'ldx_admin', 'admin', 'root']),
});
const SALARY_BAND_READ_ROLES = new Set(['ldx_hr', 'ldx_finance', 'ldx_director', 'ldx_auditor', 'ldx_admin', 'admin', 'root']);
const COST_MARGIN_READ_ROLES = new Set(['ldx_finance', 'ldx_director', 'ldx_auditor', 'ldx_admin', 'ldx_qa_manager', 'admin', 'root']);
const SENSITIVE_SCOPED_COLLECTIONS = new Set([
  'latticeRecordChatter',
  'latticeContextOutbox',
  'latticeIntegrationInbox',
  'latticeAgentProposals',
  'latticeAiAuditLogs',
  'latticeAiQuotaUsage',
  'latticeUiSnapshots',
  'latticeAiProfiles',
  'latticeAiApprovalQueue',
  'latticeAiTraces',
  'latticeAiMemory',
  'latticeA2aTasks',
  'latticeNotificationDeliveries',
  'latticeApprovalPolicies',
  'latticeApprovalRequests',
  'latticePublicForms',
  'latticePublicFormSubmissions',
]);
const SENSITIVE_CHART_COLLECTIONS = new Set([
  'users', 'roles', 'dataSourcesRoles', 'dataSourcesRolesResources',
  'authenticators', 'applicationTokens', 'apiKeys', 'sessions',
  ...SENSITIVE_SCOPED_COLLECTIONS,
]);
const BANNED_APPEND_TARGETS = new Set([
  'aiEmployees',
  ...SENSITIVE_CHART_COLLECTIONS,
]);
function getCallerRolesLower(ctx) {
  const roles = [];
  const primary = String(ctx?.state?.currentRole || '').trim().toLowerCase();
  if (primary) roles.push(primary);
  if (Array.isArray(ctx?.state?.currentRoles)) {
    for (const r of ctx.state.currentRoles) {
      const clean = String(r || '').trim().toLowerCase();
      if (clean && !roles.includes(clean)) roles.push(clean);
    }
  }
  return roles;
}
function callerHasAnyRole(ctx, allowedSet) {
  return getCallerRolesLower(ctx).some((r) => allowedSet.has(r));
}
function isEssReadPrivileged(ctx, collectionName) {
  if (collectionName === 'latticeCustomItAssets') {
    return callerHasAnyRole(ctx, ESS_IT_ASSETS_READ_ROLES);
  }
  return callerHasAnyRole(ctx, ESS_PRIVILEGED_ROLES);
}
function isSelfActorWritePrivileged(ctx, collectionName) {
  if (collectionName === 'latticeCustomItAssets') {
    return callerHasAnyRole(ctx, ESS_IT_ASSETS_WRITE_ROLES);
  }
  if (Object.hasOwn(SELF_ACTOR_ADMIN_OVERRIDES, collectionName)) {
    return callerHasAnyRole(ctx, SELF_ACTOR_ADMIN_OVERRIDES[collectionName]);
  }
  if (ESS_OWN_SCOPED_COLLECTIONS.has(collectionName)) {
    return callerHasAnyRole(ctx, ESS_PRIVILEGED_ROLES);
  }
  return true;
}
function isSelfEmployeeIdEquality(entry, employeeId) {
  if (employeeId == null) return false;
  const expected = String(employeeId);
  if (typeof entry === 'string' || typeof entry === 'number') {
    return String(entry) === expected;
  }
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  const keys = Object.keys(entry);
  if (keys.length !== 1 || !Object.hasOwn(entry, '$eq')) return false;
  const val = entry.$eq;
  return (typeof val === 'string' || typeof val === 'number') && String(val) === expected;
}
function filterHasSelfActorConstraint(node, employeeId, depth = 0) {
  if (!node || typeof node !== 'object' || Array.isArray(node) || depth > 20) return false;
  if (Object.hasOwn(node, 'requesterId') && isSelfEmployeeIdEquality(node.requesterId, employeeId)) {
    return true;
  }
  if (Object.hasOwn(node, 'assigneeId') && isSelfEmployeeIdEquality(node.assigneeId, employeeId)) {
    return true;
  }
  if (Array.isArray(node.$and) && node.$and.some((sub) => filterHasSelfActorConstraint(sub, employeeId, depth + 1))) {
    return true;
  }
  if (Array.isArray(node.$or) && node.$or.length > 0 && node.$or.every((sub) => filterHasSelfActorConstraint(sub, employeeId, depth + 1))) {
    return true;
  }
  return false;
}
function enforceOwnScopeFilter(filter, employeeId) {
  if (employeeId == null) throw failure('NATIVE_MEMBERSHIP_REQUIRED');
  if (filterHasSelfActorConstraint(filter, employeeId)) return filter;
  const ownClause = { requesterId: employeeId };
  if (!filter || (typeof filter === 'object' && !Array.isArray(filter) && Object.keys(filter).length === 0)) {
    return ownClause;
  }
  return { $and: [ownClause, filter] };
}
function normalizeFieldDef(raw, fallbackName = null) {
  if (!raw || typeof raw !== 'object') return null;
  const opts = raw.options && typeof raw.options === 'object' ? raw.options : {};
  const name = raw.name || opts.name || fallbackName;
  if (!name || typeof name !== 'string') return null;
  const type = raw.type || opts.type || null;
  const target = raw.target || opts.target || null;
  const foreignKey = raw.foreignKey || opts.foreignKey || (type === 'belongsTo' ? `${name}Id` : null);
  return { name, type, target, foreignKey };
}
function addFieldsFromCollectionSource(byName, rawFields) {
  if (!rawFields) return;
  if (rawFields instanceof Map) {
    for (const [key, item] of rawFields.entries()) {
      const norm = normalizeFieldDef(item, typeof key === 'string' ? key : null);
      if (!norm) continue;
      const prev = byName.get(norm.name);
      byName.set(norm.name, prev ? {
        name: norm.name,
        type: norm.type || prev.type,
        target: norm.target || prev.target,
        foreignKey: norm.foreignKey || prev.foreignKey,
      } : norm);
    }
    return;
  }
  if (Array.isArray(rawFields)) {
    for (const item of rawFields) {
      const norm = normalizeFieldDef(item);
      if (!norm) continue;
      const prev = byName.get(norm.name);
      byName.set(norm.name, prev ? {
        name: norm.name,
        type: norm.type || prev.type,
        target: norm.target || prev.target,
        foreignKey: norm.foreignKey || prev.foreignKey,
      } : norm);
    }
    return;
  }
  if (typeof rawFields === 'object') {
    for (const [key, item] of Object.entries(rawFields)) {
      const norm = normalizeFieldDef(item, key);
      if (!norm) continue;
      const prev = byName.get(norm.name);
      byName.set(norm.name, prev ? {
        name: norm.name,
        type: norm.type || prev.type,
        target: norm.target || prev.target,
        foreignKey: norm.foreignKey || prev.foreignKey,
      } : norm);
    }
  }
}
function getEffectiveFieldDefs(db, schemas, collectionName) {
  const byName = new Map();
  if (!collectionName) return byName;
  const schemaDef = schemas?.get?.(collectionName) || null;
  if (schemaDef?.fields) {
    addFieldsFromCollectionSource(byName, schemaDef.fields);
  }
  const colMeta = typeof db?.getCollection === 'function' ? db.getCollection(collectionName) : null;
  if (colMeta) {
    if (colMeta.fields) addFieldsFromCollectionSource(byName, colMeta.fields);
    if (typeof colMeta.getFields === 'function') {
      addFieldsFromCollectionSource(byName, colMeta.getFields());
    }
  }
  return byName;
}
function getEffectiveField(db, schemas, collectionName, fieldName, fieldDefs = null) {
  if (!fieldName || typeof fieldName !== 'string') return null;
  const map = fieldDefs || getEffectiveFieldDefs(db, schemas, collectionName);
  if (map.has(fieldName)) return map.get(fieldName);
  const colMeta = typeof db?.getCollection === 'function' ? db.getCollection(collectionName) : null;
  if (colMeta && typeof colMeta.getField === 'function') {
    return normalizeFieldDef(colMeta.getField(fieldName), fieldName);
  }
  return null;
}
function normalizeSingleHopBelongsToValues(values, fieldDefs, options = {}) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    return { values, normalizedForeignKeys: [], snapshotVerifications: [] };
  }
  const byName = new Map();
  addFieldsFromCollectionSource(byName, fieldDefs);
  const colMeta = options.colMeta || null;
  const lookupField = (name) => {
    if (byName.has(name)) return byName.get(name);
    if (colMeta && typeof colMeta.getField === 'function') {
      return normalizeFieldDef(colMeta.getField(name), name);
    }
    return null;
  };
  const nextValues = { ...values };
  const normalizedForeignKeys = [];
  const snapshotVerifications = [];
  for (const [key, entry] of Object.entries(values)) {
    const field = lookupField(key);
    if (!field || field.type !== 'belongsTo') continue;
    if (field.target && BANNED_APPEND_TARGETS.has(field.target)) continue;
    const fk = field.foreignKey || `${key}Id`;
    if (entry === null) {
      if (Object.hasOwn(nextValues, fk) && nextValues[fk] !== undefined && nextValues[fk] !== null) {
        throw failure('NATIVE_PROTECTED_FIELD', 403, `Conflicting values for ${key} and ${fk}.`);
      }
      nextValues[fk] = null;
      delete nextValues[key];
      normalizedForeignKeys.push(fk);
      continue;
    }
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const keys = Object.keys(entry);
      if (
        keys.length >= 1
        && !Object.hasOwn(entry, '__proto__')
        && !Object.hasOwn(entry, 'constructor')
        && !Object.hasOwn(entry, 'prototype')
      ) {
        const idVal = entry.id;
        const isScalar = (typeof idVal === 'number' && Number.isFinite(idVal))
          || (typeof idVal === 'string' && idVal.trim() !== '');
        if (isScalar) {
          if (Object.hasOwn(nextValues, fk) && nextValues[fk] !== undefined && String(nextValues[fk]) !== String(idVal)) {
            throw failure('NATIVE_PROTECTED_FIELD', 403, `Conflicting values for ${key} and ${fk}.`);
          }
          nextValues[fk] = idVal;
          delete nextValues[key];
          normalizedForeignKeys.push(fk);
          if (!(keys.length === 1 && keys[0] === 'id')) {
            snapshotVerifications.push({ key, fk, target: field.target, snapshot: entry });
          }
        }
      }
    }
  }
  return { values: nextValues, normalizedForeignKeys, snapshotVerifications };
}
function verifyRecordSnapshot(reference, snapshot) {
  if (!reference || !snapshot || typeof snapshot !== 'object') {
    throw failure('NATIVE_PROTECTED_FIELD');
  }
  if (snapshot.id == null || String(value(reference, 'id')) !== String(snapshot.id)) {
    throw failure('NATIVE_PROTECTED_FIELD');
  }
  for (const [k, snapVal] of Object.entries(snapshot)) {
    if (k === 'id') continue;
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
      throw failure('NATIVE_PROTECTED_FIELD');
    }
    const refVal = value(reference, k);
    if (snapVal !== null && typeof snapVal === 'object' && !Array.isArray(snapVal) && !(snapVal instanceof Date)) {
      if (snapVal.id == null) {
        throw failure('NATIVE_PROTECTED_FIELD');
      }
      const refFkVal = value(reference, `${k}Id`);
      const matchesFk = refFkVal != null && String(snapVal.id) === String(refFkVal);
      const matchesNestedObj = refVal != null && typeof refVal === 'object'
        && value(refVal, 'id') != null && String(snapVal.id) === String(value(refVal, 'id'));
      if (!matchesFk && !matchesNestedObj) {
        throw failure('NATIVE_PROTECTED_FIELD');
      }
      continue;
    }
    if (refVal === undefined) {
      throw failure('NATIVE_PROTECTED_FIELD');
    }
    if (
      snapVal instanceof Date
      || refVal instanceof Date
      || ((k === 'createdAt' || k === 'updatedAt' || k.endsWith('At') || k.endsWith('Date')) && snapVal != null && refVal != null)
    ) {
      const snapTime = new Date(snapVal).getTime();
      const refTime = new Date(refVal).getTime();
      const dateOk = !Number.isNaN(snapTime) && !Number.isNaN(refTime) ? snapTime === refTime : snapVal === refVal;
      if (!dateOk) {
        throw failure('NATIVE_PROTECTED_FIELD');
      }
      continue;
    }
    const scalarOk = snapVal === refVal
      || (snapVal != null && refVal != null && (typeof snapVal === 'number' || typeof refVal === 'number') && String(snapVal) === String(refVal));
    if (!scalarOk) {
      throw failure('NATIVE_PROTECTED_FIELD');
    }
  }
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
    return ['view', 'list'].some((act) => Boolean(ctx.dataSource.acl.can({
      roles,
      role: primary || roles[0],
      resource: target,
      action: act,
    })));
  }
  if (typeof ctx?.can === 'function') {
    return ['view', 'list'].some((act) => Boolean(ctx.can({ resource: target, action: act })));
  }
  if (typeof ctx?.app?.acl?.can === 'function') {
    return ['view', 'list'].some((act) => Boolean(ctx.app.acl.can({
      roles,
      role: primary || roles[0],
      resource: target,
      action: act,
    })));
  }
  const dsrRepo = db?.getRepository?.('dataSourcesRolesResources');
  if (!dsrRepo || typeof dsrRepo.findOne !== 'function') {
    return true;
  }
  if (!roles.length) return false;
  const rolesRepo = db?.getRepository?.('roles');
  for (const roleName of roles) {
    if (rolesRepo && typeof rolesRepo.findOne === 'function') {
      const role = await rolesRepo.findOne({ filter: { name: roleName } });
      if (value(role, 'allowAll') === true) return true;
      const res = await dsrRepo.findOne({ filter: { roleName, name: target, dataSourceKey: 'main' } });
      if (res) {
        if (value(res, 'usingActionsConfig') === false) return true;
        const actions = value(res, 'actions') || [];
        if (actions.some((a) => ['view', 'list'].includes(a?.name || a))) return true;
      }
      const strategyActions = value(role, 'strategy')?.actions || [];
      if (Array.isArray(strategyActions) && strategyActions.some((a) => ['view', 'list'].includes(a) || a === '*:*')) {
        return true;
      }
    } else {
      const res = await dsrRepo.findOne({ filter: { roleName, name: target, dataSourceKey: 'main' } });
      if (res) {
        if (value(res, 'usingActionsConfig') === false) return true;
        const actions = value(res, 'actions') || [];
        if (actions.some((a) => ['view', 'list'].includes(a?.name || a))) return true;
      }
    }
  }
  return false;
}
function isRoleSensitiveFieldBlocked(fieldName, ctx) {
  if (/^salaryBandVnd$/i.test(fieldName) && !callerHasAnyRole(ctx, SALARY_BAND_READ_ROLES)) return true;
  if (/^(?:unitCost|grossMargin)$/i.test(fieldName) && !callerHasAnyRole(ctx, COST_MARGIN_READ_ROLES)) return true;
  return false;
}
function sanitizeExpandedObjectFields(obj, ctx, actor) {
  if (!obj || typeof obj !== 'object') return obj;
  const targetObj = obj.dataValues && typeof obj.dataValues === 'object' ? obj.dataValues : obj;
  if (Object.hasOwn(targetObj, 'organizationId') && targetObj.organizationId !== actor.organizationId) {
    return null;
  }
  for (const key of Object.keys(targetObj)) {
    if (SENSITIVE_FILTER_KEY_RE.test(key) || isRoleSensitiveFieldBlocked(key, ctx)) {
      delete targetObj[key];
      if (obj !== targetObj && Object.hasOwn(obj, key)) delete obj[key];
    }
  }
  return obj;
}
function sanitizeBodyAppends(body, appendRels, ctx, actor) {
  if (!body || !appendRels.length) return;
  const rows = Array.isArray(body)
    ? body
    : (Array.isArray(body?.data) ? body.data : (body?.data && typeof body.data === 'object' ? [body.data] : [body]));
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const holder = row.dataValues && typeof row.dataValues === 'object' ? row.dataValues : row;
    for (const rel of appendRels) {
      if (Object.hasOwn(holder, rel) && holder[rel] && typeof holder[rel] === 'object') {
        const cleaned = sanitizeExpandedObjectFields(holder[rel], ctx, actor);
        if (cleaned === null) {
          holder[rel] = null;
          if (row !== holder) row[rel] = null;
        }
      } else if (row !== holder && Object.hasOwn(row, rel) && row[rel] && typeof row[rel] === 'object') {
        const cleaned = sanitizeExpandedObjectFields(row[rel], ctx, actor);
        if (cleaned === null) row[rel] = null;
      }
    }
  }
}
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
  'requester.userId': 'requesterId',
  'assignee.userId': 'assigneeId',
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
  const val = entry.$eq;
  return (typeof val === 'string' || typeof val === 'number') && String(val) === expected;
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
  const allowRequester = Boolean(options.allowSelfActorFilters || options.allowSelfRequesterUserId);
  const allowAssignee = Boolean(options.allowSelfActorFilters || options.allowSelfAssigneeUserId);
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
      const selfFieldAllowed = (mappedField === 'requesterId' && allowRequester)
        || (mappedField === 'assigneeId' && allowAssignee);
      if (
        selfFieldAllowed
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
function scopeNativeRead(params, actor) {
  if (!actor?.organizationId) throw failure('NATIVE_MEMBERSHIP_REQUIRED');
  const next = {...params, filter: {$and:[{organizationId:actor.organizationId},params?.filter ?? {}]}};
  if (next.pageSize != null) next.pageSize = clampPageLimit(next.pageSize);
  if (next.limit != null) next.limit = clampPageLimit(next.limit);
  return next;
}
function scopeNativeValues(values, actor, { allowPlainJson = false } = {}) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw failure('NATIVE_VALUES_INVALID', 400);
  if (!actor?.organizationId) throw failure('NATIVE_MEMBERSHIP_REQUIRED');
  for (const [key, entry] of Object.entries(values)) {
    if (['id', 'userId', 'identitySubject', '__proto__', 'constructor', 'prototype'].includes(key)) {
      throw failure('NATIVE_PROTECTED_FIELD');
    }
    if (!allowPlainJson && entry !== null && typeof entry === 'object') {
      throw failure('NATIVE_PROTECTED_FIELD');
    }
  }
  if (values.organizationId !== undefined && values.organizationId !== actor.organizationId) throw failure('NATIVE_ORGANIZATION_MISMATCH');
  return { ...values, organizationId: actor.organizationId };
}
async function recordChatterSafe(db, ctx, actor, id, beforeSnapshot, updatedSnapshot) {
  if (!beforeSnapshot || !updatedSnapshot) return;
  try {
    const chatterRepo = db?.getRepository?.('latticeRecordChatter');
    if (!chatterRepo || typeof chatterRepo.create !== 'function') return;
    const { ALLOWED_CHATTER_COLLECTIONS, computeRecordFieldDiff, recordFieldDiffChatter } = require('./record-chatter');
    const targetCollection = ctx?.action?.resourceName;
    if (!ALLOWED_CHATTER_COLLECTIONS.has(targetCollection)) return;
    if (!computeRecordFieldDiff(beforeSnapshot, updatedSnapshot).length) return;
    const payload = {
      organizationId: actor.organizationId,
      targetCollection,
      targetRecordId: Number(id),
      before: beforeSnapshot,
      after: updatedSnapshot,
      actor: {
        ...actor,
        username: value(ctx.state?.currentUser, 'username') || (actor.employeeId ? `employee-${actor.employeeId}` : 'operator'),
      },
    };
    const activeTx = getActiveRlsContext()?.transaction || null;
    if (canUsePgRlsSession(db) && !activeTx && actor?.organizationId) {
      await withTenantRlsContext(db, actor.organizationId, (transaction) => recordFieldDiffChatter(db, payload, { transaction }));
    } else if (activeTx) {
      await runInRlsSavepoint(db, (transaction) => recordFieldDiffChatter(db, payload, { transaction }));
    } else {
      await recordFieldDiffChatter(db, payload);
    }
  } catch {}
}

async function updateScopedDocument(db, ctx, actor, options = {}) {
  const params = ctx.action.params, id = params.filterByTk;
  if (!/^[1-9]\d*$/.test(String(id))) throw failure('NATIVE_DOCUMENT_ID_REQUIRED', 400);
  const expectedVersion = ctx.state?.latticeExpectedVersion ?? extractExpectedVersion(ctx, params);
  let beforeSnapshot = null;
  let updatedSnapshot = null;

  const applyInTx = async (transaction) => {
    const row = await db.getModel(ctx.action.resourceName).findOne({
      where: { id, organizationId: actor.organizationId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!row) throw failure('NATIVE_DOCUMENT_NOT_FOUND', 404);
    const currentStatus = String(value(row, 'status') || 'draft').toLowerCase();
    if (IMMUTABLE_VOUCHER_STATUSES.has(currentStatus)) {
      throw failure('VOUCHER_IMMUTABLE', 409, 'Chứng từ đã trình duyệt, hoàn tất hoặc đã hủy là bất biến. Vui lòng Hủy (Cancel) và Lập bản điều chỉnh (Amend).');
    }
    beforeSnapshot = typeof row.toJSON === 'function' ? row.toJSON() : { ...row };
    const currentVersion = Number(value(row, 'version')) || 1;
    if (expectedVersion !== null && currentVersion !== expectedVersion) {
      throw failure('VERSION_CONFLICT', 409, 'Bản ghi đã được người khác cập nhật (xung đột phiên bản). Vui lòng tải lại.');
    }
    const nextValues = { ...(params.values || {}), version: currentVersion + 1 };
    const nextWhitelist = Array.isArray(params.whitelist) && !params.whitelist.includes('version')
      ? [...params.whitelist, 'version']
      : params.whitelist;
    // Keep the post-ACL filter and field guards; repository hooks still run.
    ctx.body = await db.getRepository(ctx.action.resourceName).update({
      filterByTk: id,
      filter: params.filter,
      values: nextValues,
      whitelist: nextWhitelist,
      blacklist: params.blacklist,
      transaction,
      context: ctx,
    });
    if (Array.isArray(ctx.body) && !ctx.body.length) throw failure('NATIVE_DOCUMENT_UPDATE_DENIED', 403);
    const updatedRow = Array.isArray(ctx.body) ? ctx.body[0] : ctx.body;
    updatedSnapshot = typeof updatedRow?.toJSON === 'function' ? updatedRow.toJSON() : { ...beforeSnapshot, ...nextValues };
    ctx.status = 200;
  };

  if (options.transaction) {
    await applyInTx(options.transaction);
  } else {
    await db.sequelize.transaction(async (transaction) => {
      if (process.env.DX_PG_RLS_SESSION === 'true') {
        await setTransactionRlsOrg(db, actor.organizationId, transaction);
      }
      await applyInTx(transaction);
    });
  }

  if (options.deferChatter) {
    return () => recordChatterSafe(db, ctx, actor, id, beforeSnapshot, updatedSnapshot);
  }
  await recordChatterSafe(db, ctx, actor, id, beforeSnapshot, updatedSnapshot);
  return undefined;
}
const directoryReferenceErrors = new Map([
  ['lattice_assets_department_org', 'Phòng ban phải thuộc cùng tổ chức với tài sản.'],
  ['lattice_assets_custodian_org', 'Người phụ trách phải thuộc cùng tổ chức với tài sản.'],
  ['lattice_employees_department_org', 'Phòng ban phải thuộc cùng tổ chức với nhân viên.'],
]);

async function writeDirectoryRecord(ctx, next) {
  try {
    return await next();
  } catch (error) {
    const message = directoryReferenceErrors.get(error.original?.constraint);
    if (message) ctx.throw(409, message);
    throw error;
  }
}
function mergeWhitelistArray(existing, fields) {
  if (!Array.isArray(existing)) return existing;
  const next = [...existing];
  for (const field of fields) {
    if (field && !next.includes(field)) next.push(field);
  }
  return next;
}
function ensureWhitelistFields(ctxOrParams, fields) {
  if (!Array.isArray(fields) || fields.length === 0) return;
  const isCtx = Boolean(ctxOrParams && typeof ctxOrParams === 'object' && ctxOrParams.action);
  const params = isCtx ? ctxOrParams.action?.params : ctxOrParams;
  if (params && Array.isArray(params.whitelist)) {
    params.whitelist = mergeWhitelistArray(params.whitelist, fields);
  }
  if (isCtx && Array.isArray(ctxOrParams.permission?.can?.params?.whitelist)) {
    const prevCan = ctxOrParams.permission.can;
    const prevCanParams = prevCan.params;
    const nextAclWhitelist = mergeWhitelistArray(prevCanParams.whitelist, fields);
    ctxOrParams.permission = {
      ...ctxOrParams.permission,
      can: {
        ...prevCan,
        params: {
          ...prevCanParams,
          whitelist: nextAclWhitelist,
        },
      },
    };
  }
}
function collectionHasSelfActorField(colMeta, schemaDef, fkName, relName) {
  if (colMeta) {
    if (typeof colMeta.getField === 'function') {
      if (colMeta.getField(fkName)) return true;
      const rel = colMeta.getField(relName);
      if (rel && (rel.foreignKey === fkName || rel.options?.foreignKey === fkName)) return true;
    } else if (typeof colMeta.hasField === 'function') {
      if (colMeta.hasField(fkName)) return true;
    } else if (colMeta.fields instanceof Map) {
      if (colMeta.fields.has(fkName)) return true;
      const rel = colMeta.fields.get(relName);
      if (rel && (rel.foreignKey === fkName || rel.options?.foreignKey === fkName)) return true;
    } else if (Array.isArray(colMeta.fields)) {
      if (colMeta.fields.some((f) => f?.name === fkName || (f?.name === relName && (f?.foreignKey === fkName || f?.options?.foreignKey === fkName)))) {
        return true;
      }
    }
  }
  if (schemaDef && Array.isArray(schemaDef.fields)) {
    return schemaDef.fields.some(
      (f) => f?.name === fkName || (f?.name === relName && f?.foreignKey === fkName),
    );
  }
  return false;
}
function resolveSelfActorFilterOptions(db, schemas, collectionName) {
  if (collectionName === 'latticeRequests' || collectionName === 'latticeOrders') {
    return { allowSelfActorFilters: true, allowSelfRequesterUserId: true, allowSelfAssigneeUserId: true };
  }
  const colMeta = typeof db?.getCollection === 'function' ? db.getCollection(collectionName) : null;
  const schemaDef = schemas?.get?.(collectionName) || null;
  const allowSelfRequesterUserId = collectionHasSelfActorField(colMeta, schemaDef, 'requesterId', 'requester');
  const allowSelfAssigneeUserId = collectionHasSelfActorField(colMeta, schemaDef, 'assigneeId', 'assignee');
  return {
    allowSelfActorFilters: allowSelfRequesterUserId && allowSelfAssigneeUserId,
    allowSelfRequesterUserId,
    allowSelfAssigneeUserId,
  };
}
function isSafeScalarFieldToken(raw) {
  if (typeof raw !== 'string') return false;
  const clean = raw.trim();
  if (!clean || clean.includes('.') || SENSITIVE_FILTER_KEY_RE.test(clean)) return false;
  if (clean === '__proto__' || clean === 'constructor' || clean === 'prototype') return false;
  return true;
}
function assertSafeExportColumnsBag(rawColumns) {
  if (rawColumns == null) return;
  let columns = rawColumns;
  if (typeof columns === 'string') {
    try {
      columns = JSON.parse(columns);
    } catch {
      throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
    }
  }
  if (!Array.isArray(columns)) {
    throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
  }
  for (const col of columns) {
    if (typeof col === 'string') {
      if (!isSafeScalarFieldToken(col)) throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      continue;
    }
    if (!col || typeof col !== 'object' || Array.isArray(col)) {
      throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
    }
    if (Object.hasOwn(col, '__proto__') || Object.hasOwn(col, 'constructor') || Object.hasOwn(col, 'prototype')) {
      throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
    }
    const targetField = col.dataIndex !== undefined ? col.dataIndex : (col.field !== undefined ? col.field : col.name);
    if (Array.isArray(targetField)) {
      if (targetField.length !== 1 || !isSafeScalarFieldToken(targetField[0])) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      continue;
    }
    if (!isSafeScalarFieldToken(targetField)) {
      throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
    }
  }
}
function createNativeScopeMiddleware(db, definitions) {
  installRlsTransactionBridge(db);
  const schemas = new Map(Object.values(definitions).map(schema=>[schema.name,schema]));
  const read = new Set(['list','get','count','export']);
  const write = new Set(['create','update','destroy']);
  const isScopedCollection = (name) => schemas.has(name) || SENSITIVE_SCOPED_COLLECTIONS.has(name) || CUSTOM_COLLECTION_RE.test(String(name || ''));
  return async function nativeScope(ctx,next) {
    const {resourceName,actionName,params} = ctx.action;
    // The host chart action reads the repository directly. Keep its ACL and
    // add the same organization restriction as the collection actions.
    if (resourceName === 'charts' && actionName === 'queryData') {
      const values = params.values || {};
      const col = String(values.collection || '');
      if (ctx.state.currentRole === 'root') {
        if (canUsePgRlsSession(db) && (values.mode === 'sql' || isScopedCollection(col) || col.startsWith('lattice'))) {
          return withSystemRlsBypass(db, (transaction) => {
            setContextRlsTransaction(ctx, transaction);
            return next();
          });
        }
        return next();
      }
      if (values.mode !== 'builder') throw failure('NATIVE_CHART_MODE_UNSUPPORTED');
      if (!col || SENSITIVE_CHART_COLLECTIONS.has(col) || (!isScopedCollection(col) && !col.startsWith('lattice') && col !== 'workflowManualTasks')) {
        throw failure('NATIVE_CHART_COLLECTION_FORBIDDEN');
      }
      if (isScopedCollection(col)) {
        const actor = await resolveNativeActor(db, ctx.state.currentUser);
        const selfFilterOpts = resolveSelfActorFilterOptions(db, schemas, col);
        let sanitizedFilter = values.filter !== undefined
          ? sanitizeSafeFilter(values.filter, { ...selfFilterOpts, actor })
          : values.filter;
        if (ESS_OWN_SCOPED_COLLECTIONS.has(col) && !isEssReadPrivileged(ctx, col)) {
          sanitizedFilter = enforceOwnScopeFilter(sanitizedFilter, actor.employeeId);
        }
        const nextValues = sanitizedFilter !== undefined
          ? { ...values, filter: sanitizedFilter }
          : values;
        assertSafeSort(values.sort);
        ctx.state = ctx.state || {};
        ctx.state.latticeRlsOrg = actor.organizationId;
        params.values = scopeNativeRead(nextValues, actor);
        if (canUsePgRlsSession(db)) {
          return withTenantRlsContext(db, actor.organizationId, (transaction) => {
            setContextRlsTransaction(ctx, transaction);
            return next();
          });
        }
      } else {
        if (values.filter !== undefined) values.filter = sanitizeSafeFilter(values.filter);
        assertSafeSort(values.sort);
        if (values.pageSize != null) values.pageSize = clampPageLimit(values.pageSize);
        if (values.limit != null) values.limit = clampPageLimit(values.limit);
      }
      return next();
    }
    const collectionName = resourceName?.split('.')[0];
    if (!isScopedCollection(collectionName)) {
      if (
        ctx.state?.currentRole === 'root'
        && /^lattice[A-Z]/.test(String(collectionName || ''))
        && canUsePgRlsSession(db)
        && !getActiveRlsContext()?.transaction
      ) {
        return withSystemRlsBypass(db, (transaction) => {
          setContextRlsTransaction(ctx, transaction);
          return next();
        });
      }
      return next();
    }
    const proceed = ['latticeAssets', 'latticeEmployees', 'latticeDepartments'].includes(resourceName) && write.has(actionName)
      ? () => writeDirectoryRecord(ctx, next)
      : next;
    // Root is the verified host configuration role, not a body/header flag.
    if (ctx.state.currentRole === 'root') {
      const runRoot = async (transaction) => {
        if (transaction) setContextRlsTransaction(ctx, transaction);
        if (
          actionName === 'create'
          && resourceName === collectionName
          && params?.values
          && typeof params.values === 'object'
          && !Array.isArray(params.values)
        ) {
          const currentOrg = params.values.organizationId;
          const orgMissing = currentOrg === undefined || currentOrg === null || String(currentOrg).trim() === '';
          if (orgMissing) {
            const resolved = await resolveRootDefaultOrgAndActor(db, ctx, transaction);
            if (resolved?.organizationId) {
              const nextValues = { ...params.values, organizationId: resolved.organizationId };
              const injectedRootFields = ['organizationId'];
              const isDocument = collectionName === 'latticeRequests' || collectionName === 'latticeOrders';
              if (isDocument) {
                const currentStatus = nextValues.status;
                if (currentStatus === undefined || currentStatus === null || String(currentStatus).trim() === '') {
                  nextValues.status = 'draft';
                  injectedRootFields.push('status');
                }
                if (nextValues.version === undefined || nextValues.version === null) {
                  nextValues.version = 1;
                  injectedRootFields.push('version');
                }
                if (nextValues.requesterId == null && resolved.employeeId != null) {
                  nextValues.requesterId = resolved.employeeId;
                  injectedRootFields.push('requesterId');
                }
                if (nextValues.departmentId == null && resolved.departmentId != null) {
                  nextValues.departmentId = resolved.departmentId;
                  injectedRootFields.push('departmentId');
                }
              }
              params.values = nextValues;
              ensureWhitelistFields(ctx, injectedRootFields);
            }
          }
        }
        return proceed();
      };
      if (canUsePgRlsSession(db)) {
        return withSystemRlsBypass(db, (transaction) => runRoot(transaction));
      }
      return runRoot(null);
    }
    const actor = await resolveNativeActor(db,ctx.state.currentUser);
    if (resourceName !== collectionName) throw failure('NATIVE_ASSOCIATION_ACTION_UNSUPPORTED');
    if (!read.has(actionName) && !write.has(actionName)) throw failure('NATIVE_ACTION_UNSUPPORTED');
    const effectiveFieldDefs = getEffectiveFieldDefs(db, schemas, collectionName);
    const colMeta = typeof db?.getCollection === 'function' ? db.getCollection(collectionName) : null;
    const expanded = params.appends;
    const allowSingleHopRelations = read.has(actionName) && actionName !== 'export';
    const validateSingleHopBelongsToRelation = async (relName) => {
      if (typeof relName !== 'string') throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      const clean = relName.trim();
      if (!clean || clean.includes('.') || SENSITIVE_FILTER_KEY_RE.test(clean)) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      if (clean === '__proto__' || clean === 'constructor' || clean === 'prototype') {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      const field = getEffectiveField(db, schemas, collectionName, clean, effectiveFieldDefs);
      if (!field || field.type !== 'belongsTo' || !field.target) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      const target = field.target;
      if (BANNED_APPEND_TARGETS.has(target)) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      const targetFieldDefs = getEffectiveFieldDefs(db, schemas, target);
      const targetColMeta = typeof db?.getCollection === 'function' ? db.getCollection(target) : null;
      const isTargetTenantScoped = schemas.has(target)
        || CUSTOM_COLLECTION_RE.test(target)
        || targetFieldDefs.has('organizationId')
        || Boolean(targetColMeta?.getField?.('organizationId'));
      if (!isTargetTenantScoped) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      if (ESS_OWN_SCOPED_COLLECTIONS.has(target) && !isEssReadPrivileged(ctx, target)) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      if (!(await hasTargetViewAcl(db, ctx, target))) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      return clean;
    };
    const allowedAppends = [];
    if (params.targetCollection) {
      throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
    }
    if (actionName === 'export' && params.values?.appends && (!Array.isArray(params.values.appends) || params.values.appends.length)) {
      throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
    }
    if (expanded != null) {
      if (!Array.isArray(expanded)) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      if (expanded.length) {
        if (!allowSingleHopRelations) {
          throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
        }
        for (const relName of expanded) {
          const validated = await validateSingleHopBelongsToRelation(relName);
          if (!allowedAppends.includes(validated)) allowedAppends.push(validated);
        }
      }
    }
    const rawQueryAppends = [];
    const seenRawQueryAppends = new Set();
    const pushRawAppendValue = (rawVal) => {
      if (rawVal === undefined || rawVal === null) return;
      if (typeof rawVal === 'string') {
        for (const part of rawVal.split(',')) {
          const clean = part.trim();
          if (clean && !seenRawQueryAppends.has(clean)) {
            seenRawQueryAppends.add(clean);
            rawQueryAppends.push(clean);
          }
        }
        return;
      }
      if (Array.isArray(rawVal)) {
        for (const item of rawVal) {
          if (typeof item !== 'string') {
            throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
          }
          for (const part of item.split(',')) {
            const clean = part.trim();
            if (!clean) throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
            if (!seenRawQueryAppends.has(clean)) {
              seenRawQueryAppends.add(clean);
              rawQueryAppends.push(clean);
            }
          }
        }
        return;
      }
      throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
    };
    const APPENDS_QUERY_KEY_RE = /^appends(?:\[[^\]]*\])?$/;
    for (const queryBag of [ctx?.request?.query, ctx?.query]) {
      if (!queryBag || typeof queryBag !== 'object') continue;
      for (const [qKey, qVal] of Object.entries(queryBag)) {
        if (APPENDS_QUERY_KEY_RE.test(qKey)) {
          pushRawAppendValue(qVal);
        }
      }
    }
    const rawUrl = ctx?.request?.url || ctx?.originalUrl || ctx?.url;
    if (typeof rawUrl === 'string' && rawUrl.includes('?')) {
      try {
        const sp = new URL(rawUrl, 'http://localhost').searchParams;
        for (const [qKey, qVal] of sp.entries()) {
          if (APPENDS_QUERY_KEY_RE.test(qKey)) {
            pushRawAppendValue(qVal);
          }
        }
      } catch {
        if (/appends/i.test(rawUrl)) {
          throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
        }
      }
    }
    if (rawQueryAppends.length) {
      if (!allowSingleHopRelations) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      for (const relName of rawQueryAppends) {
        const validated = await validateSingleHopBelongsToRelation(relName);
        if (!allowedAppends.includes(validated)) allowedAppends.push(validated);
      }
    }
    const validateFieldsList = async (rawFields, allowSingleHopDot) => {
      if (rawFields == null) return;
      const list = Array.isArray(rawFields)
        ? rawFields
        : (typeof rawFields === 'string' ? rawFields.split(',') : null);
      if (!Array.isArray(list)) {
        throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
      }
      for (const field of list) {
        if (Array.isArray(field)) {
          if (field.length !== 1 || !isSafeScalarFieldToken(field[0])) {
            throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
          }
          continue;
        }
        if (typeof field !== 'string') {
          throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
        }
        const trimmed = field.trim();
        if (!trimmed) continue;
        if (trimmed.includes('.')) {
          if (!allowSingleHopDot) {
            throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
          }
          const parts = trimmed.split('.');
          if (parts.length !== 2 || !isSafeScalarFieldToken(parts[1]) || isRoleSensitiveFieldBlocked(parts[1], ctx)) {
            throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
          }
          await validateSingleHopBelongsToRelation(parts[0]);
          continue;
        }
        if (!isSafeScalarFieldToken(trimmed)) {
          throw failure('NATIVE_RELATION_EXPANSION_UNSUPPORTED');
        }
      }
    };
    await validateFieldsList(params.fields, allowSingleHopRelations);
    if (read.has(actionName)) {
      await validateFieldsList(params.values?.fields, allowSingleHopRelations);
    }
    if (actionName === 'export' || params.columns !== undefined || params.values?.columns !== undefined) {
      assertSafeExportColumnsBag(params.columns);
      assertSafeExportColumnsBag(params.values?.columns);
    }
    const document=['latticeRequests','latticeOrders'].includes(collectionName);
    const selfFilterOpts = resolveSelfActorFilterOptions(db, schemas, collectionName);
    if (params.filter !== undefined) {
      params.filter = sanitizeSafeFilter(params.filter, { ...selfFilterOpts, actor });
    }
    if (ESS_OWN_SCOPED_COLLECTIONS.has(collectionName)) {
      const checkReadOwn = read.has(actionName) && !isEssReadPrivileged(ctx, collectionName);
      const checkDestroyOwn = actionName === 'destroy' && !isSelfActorWritePrivileged(ctx, collectionName);
      if (checkReadOwn || checkDestroyOwn) {
        params.filter = enforceOwnScopeFilter(params.filter, actor.employeeId);
      }
    }
    assertSafeSort(params.sort);
    if (write.has(actionName) && collectionName === 'latticeEmployees') throw failure('NATIVE_IDENTITY_ADMIN_REQUIRED');
    if (write.has(actionName) && collectionName === 'latticeIncidentCases') throw failure('NATIVE_INCIDENT_WORKFLOW_REQUIRED');
    const scopedRead = scopeNativeRead(params,actor);
    params.filter = scopedRead.filter;
    if (scopedRead.pageSize != null) params.pageSize = scopedRead.pageSize;
    if (scopedRead.limit != null) params.limit = scopedRead.limit;
    if(document) {
      if(actionName==='destroy')throw failure('NATIVE_DOCUMENT_DELETE_UNSUPPORTED');
    }
    let expectedVersion = null;
    let snapshotVerifications = [];
    if (actionName === 'create' || actionName === 'update') {
      expectedVersion = actionName === 'update' ? extractExpectedVersion(ctx, params) : null;
      ctx.state = ctx.state || {};
      ctx.state.latticeExpectedVersion = expectedVersion;
      const normalized = normalizeSingleHopBelongsToValues(params.values, effectiveFieldDefs, { colMeta });
      snapshotVerifications = normalized.snapshotVerifications || [];
      ensureWhitelistFields(ctx, normalized.normalizedForeignKeys);
      params.values = scopeNativeValues(normalized.values, actor, {
        allowPlainJson: SENSITIVE_SCOPED_COLLECTIONS.has(collectionName),
      });
      ensureWhitelistFields(ctx, ['organizationId']);
      if (ESS_OWN_SCOPED_COLLECTIONS.has(collectionName) || Object.hasOwn(SELF_ACTOR_ADMIN_OVERRIDES, collectionName)) {
        const isWritePriv = isSelfActorWritePrivileged(ctx, collectionName);
        if (
          !isWritePriv
          && Object.hasOwn(params.values, 'requesterId')
          && (actor.employeeId == null || params.values.requesterId == null || String(params.values.requesterId) !== String(actor.employeeId))
        ) {
          throw failure('NATIVE_PROTECTED_FIELD', 403, 'Cannot set requesterId to another employee.');
        }
        if (actionName === 'update' && !isWritePriv && ESS_OWN_SCOPED_COLLECTIONS.has(collectionName)) {
          params.filter = scopeNativeRead({
            filter: enforceOwnScopeFilter(params.filter, actor.employeeId),
          }, actor).filter;
        }
      }
      if (
        actionName === 'create'
        && CUSTOM_COLLECTION_RE.test(collectionName)
        && params.values.requesterId == null
        && actor.employeeId != null
        && collectionHasSelfActorField(
          typeof db?.getCollection === 'function' ? db.getCollection(collectionName) : null,
          schemas.get(collectionName),
          'requesterId',
          'requester',
        )
      ) {
        params.values = { ...params.values, requesterId: actor.employeeId };
        ensureWhitelistFields(ctx, ['requesterId']);
      }
      if (document) {
        if (['status','version','requesterId','assigneeId','decisionReason','submittedAt','submittedBy','cancelledAt','cancelledBy','cancelReason','amendedFromId','amendmentNo'].some(field => Object.hasOwn(params.values, field))) {
          throw failure('NATIVE_DOCUMENT_PROTECTED_FIELD');
        }
        if (actionName === 'create') {
          if (typeof params.values.name !== 'string' || !params.values.name.trim() || params.values.name.length > 200) throw failure('NATIVE_DOCUMENT_NAME_REQUIRED', 400);
          params.values = { ...params.values, name: params.values.name.trim(), status: 'draft', version: 1, requesterId: actor.employeeId };
          const injectedDocFields = ['status', 'version', 'requesterId'];
          if (params.values.departmentId == null && actor.departmentId != null) {
            params.values.departmentId = actor.departmentId;
            injectedDocFields.push('departmentId');
          }
          ensureWhitelistFields(ctx, injectedDocFields);
        }
      }
    }

    const executeScoped = async (transaction) => {
      if (actionName === 'create' || actionName === 'update') {
        const txOpt = transaction ? { transaction } : {};
        if (actionName === 'update' && collectionName === 'latticeAssets' && params.filterByTk != null) {
          const assetRepo = db.getRepository?.('latticeAssets');
          if (assetRepo?.findOne) {
            const current = await assetRepo.findOne({ filter: { id: params.filterByTk, organizationId: actor.organizationId }, ...txOpt });
            if (!current) throw failure('NATIVE_DOCUMENT_NOT_FOUND', 404);
            const currentVersion = Number(value(current, 'version')) || 1;
            if (expectedVersion !== null && currentVersion !== expectedVersion) {
              throw failure('VERSION_CONFLICT', 409, 'Bản ghi đã được người khác cập nhật (xung đột phiên bản). Vui lòng tải lại.');
            }
            params.values = { ...params.values, version: currentVersion + 1 };
            ensureWhitelistFields(ctx, ['version']);
          }
        }
        const belongsToFields = [...effectiveFieldDefs.values()].filter((f) => f.type === 'belongsTo');
        const seenFks = new Set();
        for (const f of belongsToFields) {
          if (f.foreignKey) seenFks.add(f.foreignKey);
        }
        if (colMeta && typeof colMeta.getField === 'function') {
          for (const key of Object.keys(params.values || {})) {
            if (key.endsWith('Id') && key.length > 2 && !seenFks.has(key)) {
              const rel = getEffectiveField(db, schemas, collectionName, key.slice(0, -2), effectiveFieldDefs);
              if (rel && rel.type === 'belongsTo' && (rel.foreignKey || key) === key) {
                belongsToFields.push({ ...rel, foreignKey: key });
                seenFks.add(key);
              }
            }
          }
        }
        for (const snapItem of snapshotVerifications) {
          if (snapItem.fk && !seenFks.has(snapItem.fk)) {
            const rel = getEffectiveField(db, schemas, collectionName, snapItem.key, effectiveFieldDefs);
            if (rel && rel.type === 'belongsTo') {
              belongsToFields.push({ ...rel, foreignKey: snapItem.fk });
              seenFks.add(snapItem.fk);
            }
          }
        }
        const verifiedReferencesByFk = new Map();
        for (const field of belongsToFields) {
          if (!field.target || !field.foreignKey) continue;
          if (BANNED_APPEND_TARGETS.has(field.target)) continue;
          const targetFieldDefs = getEffectiveFieldDefs(db, schemas, field.target);
          const targetColMeta = typeof db?.getCollection === 'function' ? db.getCollection(field.target) : null;
          const isTargetTenantScoped = schemas.has(field.target)
            || CUSTOM_COLLECTION_RE.test(field.target)
            || targetFieldDefs.has('organizationId')
            || Boolean(targetColMeta?.getField?.('organizationId'));
          if (!isTargetTenantScoped) continue;
          const id = params.values[field.foreignKey];
          if (id == null) continue;
          if (!/^[1-9]\d*$/.test(String(id))) throw failure('NATIVE_REFERENCE_INVALID', 400);
          const targetHasActive = targetFieldDefs.has('active')
            || Boolean(targetColMeta?.getField?.('active'));
          const refFilter = {
            id,
            organizationId: actor.organizationId,
            ...(targetHasActive ? { active: true } : {}),
          };
          const targetRepo = db.getRepository?.(field.target);
          let reference = null;
          if (targetRepo && typeof targetRepo.findOne === 'function') {
            reference = await targetRepo.findOne({ filter: refFilter, ...txOpt });
          } else if (targetRepo && typeof targetRepo.find === 'function') {
            const rows = await targetRepo.find({ filter: refFilter, limit: 1, ...txOpt });
            reference = Array.isArray(rows) ? rows[0] || null : null;
          }
          if (!reference) throw failure('NATIVE_REFERENCE_UNAVAILABLE');
          verifiedReferencesByFk.set(field.foreignKey, reference);
        }
        for (const snapItem of snapshotVerifications) {
          const reference = verifiedReferencesByFk.get(snapItem.fk);
          if (!reference) {
            throw failure('NATIVE_PROTECTED_FIELD');
          }
          verifyRecordSnapshot(reference, snapItem.snapshot);
        }
      }
      ctx.state = ctx.state || {};
      ctx.state.latticeNativeActor = actor;
      ctx.state.latticeRlsOrg = actor.organizationId;
      if (transaction) setContextRlsTransaction(ctx, transaction);
      if (document && actionName === 'update') {
        return updateScopedDocument(db, ctx, actor, transaction ? { transaction, deferChatter: true } : {});
      }
      const res = await proceed();
      if (allowedAppends.length) {
        sanitizeBodyAppends(ctx.body, allowedAppends, ctx, actor);
      }
      return res;
    };

    if (canUsePgRlsSession(db)) {
      const result = await withTenantRlsContext(db, actor.organizationId, (transaction) => executeScoped(transaction));
      if (typeof result === 'function') {
        try {
          await withTenantRlsContext(db, actor.organizationId, () => result());
        } catch {}
      }
      return result;
    }
    return executeScoped(null);
  };
}
module.exports = {
  resolveNativeActor,
  resolveRootDefaultOrgAndActor,
  scopeNativeRead,
  scopeNativeValues,
  createNativeScopeMiddleware,
  updateScopedDocument,
  extractExpectedVersion,
  getEffectiveFieldDefs,
  normalizeSingleHopBelongsToValues,
};
