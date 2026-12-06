#!/usr/bin/env node
/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ORIGIN = 'http://127.0.0.1:13000';
const DEFAULT_BLUEPRINT_URL = new URL('./fixtures/cuulong-schema-portals-blueprint.json', import.meta.url);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);
const ALL_PHASES = Object.freeze(['tenants', 'schema', 'rbac', 'portals']);
const CUSTOM_COLLECTION_RE = /^latticeCustom[A-Z][A-Za-z0-9]{1,40}$/;
const CURRENT_USER_EXPR = '{{ ctx.state.currentUser.id }}';

// Matches plugins/nocobase/plugin-dxos-studio/src/server/flow/schema.js ALLOWLISTED_BUSINESS_COLLECTIONS
export const DXOS_DOMAIN_ALLOWLISTED_TARGETS = Object.freeze(new Set([
  'latticeRequests',
  'latticeOrders',
  'latticeOrderLines',
  'latticeServiceTickets',
  'latticeParaDocuments',
  'latticeIncidentCases',
  'latticeLocations',
  'latticeAssets',
  'latticeAgentProposals',
]));

// Matches plugins/nocobase/plugin-dxos-blocks/src/client/block-models.js
export const REGISTERED_DXOS_BLOCK_MODELS = Object.freeze(new Set([
  'DxosPortalHeroBlockModel',
  'DxosKpiMetricBlockModel',
  'DxosContextTelemetryBlockModel',
  'DxosAiProposalBlockModel',
  'DxosWorkflowTasksBlockModel',
  'DxosParaVaultBlockModel',
  'DxosCreativeStudioBlockModel',
  'DxosRecordWorkbenchBlockModel',
  'DxosWebGisBlockModel',
  'DxosKanbanScheduleBlockModel',
  'DxosWmsOpsBlockModel',
  'DxosBiChartBlockModel',
]));

const IMMUTABLE_WRITE_FIELDS = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'createdById',
  'updatedById',
  'organizationId',
  'userId',
  'identitySubject',
]);

const BLUEPRINT_EXCLUDED_SYSTEM_FIELDS = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'createdBy',
  'createdById',
  'updatedBy',
  'updatedById',
  'deletedAt',
]);

export function assertLoopbackOrigin(rawOrigin) {
  if (typeof rawOrigin !== 'string' || !rawOrigin.trim()) {
    throw new Error('Missing NOCOBASE_URL / --origin');
  }
  let parsed;
  try {
    parsed = new URL(rawOrigin.trim());
  } catch {
    throw new Error(`Invalid origin URL: "${rawOrigin}"`);
  }
  if (parsed.protocol !== 'http:') {
    throw new Error(`Unsafe protocol "${parsed.protocol}": only http:// loopback origins are allowed`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Origin URL must not embed credentials');
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Unsafe non-loopback host "${parsed.hostname}": only localhost or 127.0.0.1 is allowed`);
  }
  const port = parsed.port ? Number(parsed.port) : 80;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port in origin "${rawOrigin}"`);
  }
  return parsed.origin;
}

function parseBoolFlag(raw, flagName) {
  const clean = String(raw ?? '').trim().toLowerCase();
  if (clean === 'true' || clean === '1' || clean === 'yes') return true;
  if (clean === 'false' || clean === '0' || clean === 'no') return false;
  throw new Error(`Invalid boolean value "${raw}" for ${flagName}`);
}

export function parseProvisionArgs(argv, env = process.env) {
  let origin = env.NOCOBASE_URL || DEFAULT_ORIGIN;
  let adminEmail = env.NOCOBASE_ADMIN_EMAIL || 'admin@nocobase.com';
  let adminPassword = env.NOCOBASE_ADMIN_PASSWORD || env.DX_LAB_ADMIN_PASSWORD || 'admin123';
  let token = env.NOCOBASE_TOKEN || '';
  let replaceDemoPortals = true;
  let rebuildPortals = false;
  let dryRun = false;
  let only = [...ALL_PHASES];
  let blueprintPath = fileURLToPath(DEFAULT_BLUEPRINT_URL);

  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') {
      return { help: true };
    }
    if (arg.startsWith('--origin=')) {
      origin = arg.slice('--origin='.length);
    } else if (arg.startsWith('--admin-email=')) {
      adminEmail = arg.slice('--admin-email='.length).trim();
    } else if (arg.startsWith('--admin-password=')) {
      adminPassword = arg.slice('--admin-password='.length);
    } else if (arg.startsWith('--token=')) {
      token = arg.slice('--token='.length);
    } else if (arg === '--replace-demo-portals') {
      replaceDemoPortals = true;
    } else if (arg === '--no-replace-demo-portals') {
      replaceDemoPortals = false;
    } else if (arg.startsWith('--replace-demo-portals=')) {
      replaceDemoPortals = parseBoolFlag(arg.slice('--replace-demo-portals='.length), '--replace-demo-portals');
    } else if (arg === '--rebuild-portals') {
      rebuildPortals = true;
    } else if (arg.startsWith('--rebuild-portals=')) {
      rebuildPortals = parseBoolFlag(arg.slice('--rebuild-portals='.length), '--rebuild-portals');
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--dry-run=')) {
      dryRun = parseBoolFlag(arg.slice('--dry-run='.length), '--dry-run');
    } else if (arg.startsWith('--only=')) {
      const requested = arg
        .slice('--only='.length)
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (!requested.length) {
        throw new Error('--only requires at least one phase from tenants,schema,rbac,portals');
      }
      for (const phase of requested) {
        if (!ALL_PHASES.includes(phase)) {
          throw new Error(`Unknown phase "${phase}" in --only (allowed: ${ALL_PHASES.join(',')})`);
        }
      }
      const reqSet = new Set(requested);
      only = ALL_PHASES.filter((p) => reqSet.has(p));
    } else if (arg.startsWith('--blueprint=')) {
      blueprintPath = resolve(arg.slice('--blueprint='.length).trim());
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return {
    help: false,
    origin: assertLoopbackOrigin(origin),
    adminEmail,
    adminPassword,
    token: String(token || '').trim(),
    replaceDemoPortals,
    rebuildPortals,
    dryRun,
    only,
    blueprintPath,
  };
}

function unwrapList(res) {
  if (Array.isArray(res)) return res;
  if (Array.isArray(res?.rows)) return res.rows;
  if (Array.isArray(res?.items)) return res.items;
  if (Array.isArray(res?.data)) return res.data;
  if (Array.isArray(res?.entries)) return res.entries;
  return [];
}

function canonicalJson(value) {
  return JSON.stringify(value, (_, entry) => (
    entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)))
      : entry
  ));
}

function stableBlockUid(portalSlug, pageKey, uidSuffix) {
  const clean = `dxos-cl-${portalSlug}-${pageKey}-${uidSuffix}`
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (clean.length <= 60) return clean;
  const hash = createHash('sha256').update(clean).digest('hex').slice(0, 10);
  return `${clean.slice(0, 49)}-${hash}`;
}

export function validateBlueprint(blueprint) {
  assert.ok(blueprint && typeof blueprint === 'object', 'Blueprint must be an object');
  assert.ok(Array.isArray(blueprint.tenants) && blueprint.tenants.length === 2, 'Blueprint must define 2 tenants');
  for (const t of blueprint.tenants) {
    assert.match(String(t.organizationId || ''), /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,62}$/, `Invalid tenant id ${t.organizationId}`);
    assert.ok(Array.isArray(t.departments) && t.departments.length === 8, `Tenant ${t.organizationId} must define 8 departments`);
  }

  assert.ok(Array.isArray(blueprint.collections) && blueprint.collections.length === 34, 'Blueprint must define 34 custom collections');
  const seenCols = new Set();
  for (const col of blueprint.collections) {
    assert.match(String(col.collectionName || ''), CUSTOM_COLLECTION_RE, `Invalid custom collection name "${col.collectionName}"`);
    assert.ok(!seenCols.has(col.collectionName), `Duplicate collection "${col.collectionName}"`);
    assert.ok(Array.isArray(col.fields) && col.fields.length > 0, `Collection ${col.collectionName} must have fields`);
    for (const f of col.fields) {
      if (f.type === 'belongsTo' && String(f.target || '').startsWith('latticeCustom')) {
        assert.ok(
          seenCols.has(f.target),
          `Topological FK violation: ${col.collectionName}.${f.name} references ${f.target} before it is created`,
        );
      }
    }
    if (col.isEss) {
      const reqField = col.fields.find((f) => f.name === 'requester' && f.type === 'belongsTo' && f.target === 'latticeEmployees' && f.foreignKey === 'requesterId');
      const assField = col.fields.find((f) => f.name === 'assignee' && f.type === 'belongsTo' && f.target === 'latticeEmployees' && f.foreignKey === 'assigneeId');
      assert.ok(reqField, `ESS collection ${col.collectionName} missing requester belongsTo latticeEmployees (requesterId)`);
      assert.ok(assField, `ESS collection ${col.collectionName} missing assignee belongsTo latticeEmployees (assigneeId)`);
    }
    seenCols.add(col.collectionName);
  }

  const essCols = blueprint.collections.filter((c) => c.isEss);
  assert.equal(essCols.length, 9, 'Blueprint must define 9 ESS collections');

  assert.ok(Array.isArray(blueprint.roles) && blueprint.roles.length === 18, 'Blueprint must define 18 ldx_* roles');
  for (const role of blueprint.roles) {
    assert.match(String(role.name || ''), /^ldx_[a-z][a-z0-9_]{1,40}$/, `Invalid role name "${role.name}"`);
    assert.equal(role.allowConfigure, false, `Role ${role.name} must keep allowConfigure: false`);
  }

  assert.ok(Array.isArray(blueprint.portals) && blueprint.portals.length === 12, 'Blueprint must define 12 portals');
  let pageCount = 0;
  for (const portal of blueprint.portals) {
    assert.ok(Array.isArray(portal.pages) && portal.pages.length > 0, `Portal ${portal.slug} must define pages`);
    pageCount += portal.pages.length;
    for (const page of portal.pages) {
      assert.equal(page.tableBlock?.type, 'table', `Page ${portal.slug}/${page.key} must use dense table block (no thin createForm duplicates)`);
      assert.ok(Array.isArray(page.dxosBlocks) && page.dxosBlocks.length > 0, `Page ${portal.slug}/${page.key} must not have empty dxosBlocks`);
      for (const blk of page.dxosBlocks) {
        assert.ok(REGISTERED_DXOS_BLOCK_MODELS.has(blk.use), `Unregistered DX-OS block model "${blk.use}" on ${portal.slug}/${page.key}`);
      }
      if (Array.isArray(page.tabs)) {
        for (const tab of page.tabs) {
          for (const blk of tab.blocks || []) {
            if (blk.type === 'kanban') {
              assert.ok(Array.isArray(blk.fields) && blk.fields.length <= 2, `Kanban ${blk.key} must have fields.length <= 2`);
              assert.equal(Object.hasOwn(blk, 'fieldsLayout'), false, `Kanban ${blk.key} must not define fieldsLayout`);
              assert.equal(Object.hasOwn(blk, 'recordActions'), false, `Kanban ${blk.key} must not define recordActions`);
            } else if (blk.type === 'calendar') {
              assert.equal(Object.hasOwn(blk, 'fields'), false, `Calendar ${blk.key} must not define fields`);
              assert.equal(Object.hasOwn(blk, 'fieldGroups'), false, `Calendar ${blk.key} must not define fieldGroups`);
              assert.equal(Object.hasOwn(blk, 'recordActions'), false, `Calendar ${blk.key} must not define recordActions`);
              assert.ok(blk.settings?.startField && blk.settings?.endField && blk.settings?.titleField, `Calendar ${blk.key} missing settings`);
            }
          }
        }
      }
    }
  }
  assert.equal(pageCount, 184, `Blueprint must define 184 portal pages (found ${pageCount})`);
  return {
    tenants: blueprint.tenants.length,
    collections: blueprint.collections.length,
    essCollections: essCols.length,
    roles: blueprint.roles.length,
    portals: blueprint.portals.length,
    pages: pageCount,
  };
}

export async function loadBlueprint(blueprintPath = fileURLToPath(DEFAULT_BLUEPRINT_URL)) {
  const raw = await readFile(blueprintPath, 'utf8');
  const parsed = JSON.parse(raw);
  validateBlueprint(parsed);
  return parsed;
}

export async function createProvisionClient(
  { origin, token = '', adminEmail = 'admin@nocobase.com', adminPassword = '' },
  fetchImpl = fetch,
) {
  const safeOrigin = assertLoopbackOrigin(origin);
  let activeToken = String(token || '').trim();

  async function request(path, { method = 'GET', values, raw = false, headers: extraHeaders = {} } = {}) {
    const res = await fetchImpl(new URL(path.startsWith('/') ? path : `/api/${path}`, safeOrigin), {
      method,
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        ...(activeToken ? { authorization: `Bearer ${activeToken}`, 'X-Role': 'root' } : {}),
        ...extraHeaders,
      },
      ...(values !== undefined ? { body: JSON.stringify(values) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    let payload;
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      payload = { errors: [{ message: text.slice(0, 300) || 'Non-JSON response' }] };
    }
    if (!res.ok) {
      const err = payload?.errors?.[0] || payload?.error;
      const msg = [err?.code, err?.message].filter(Boolean).join(': ') || `HTTP ${res.status}`;
      const error = new Error(`${path.split('?')[0]} HTTP ${res.status}: ${msg}`);
      error.status = res.status;
      error.code = err?.code || null;
      throw error;
    }
    if (raw) return payload;
    return payload.data !== undefined ? payload.data : payload;
  }

  if (!activeToken) {
    if (!adminPassword) {
      throw new Error('Authentication required: provide --token=..., --admin-password=..., or NOCOBASE_ADMIN_PASSWORD');
    }
    const auth = await request('auth:signIn', {
      method: 'POST',
      values: { email: adminEmail, password: adminPassword },
    });
    if (!auth?.token) {
      throw new Error('auth:signIn did not return a bearer token');
    }
    activeToken = auth.token;
  }

  return request;
}

export async function ensureAdminRootDefaultRole(api, adminEmail = 'admin@nocobase.com') {
  await api('users:setDefaultRole', {
    method: 'POST',
    values: { roleName: 'root' },
  });
  let verifiedRootMembership = false;
  try {
    const filter = encodeURIComponent(JSON.stringify({ email: adminEmail }));
    const users = unwrapList(await api(`users:list?filter=${filter}&appends[]=roles&pageSize=5`));
    const admin = users[0] || null;
    if (admin) {
      const roles = Array.isArray(admin.roles) ? admin.roles.map((r) => r?.name).filter(Boolean) : [];
      verifiedRootMembership = roles.includes('root');
      if (roles.length > 0 && !verifiedRootMembership) {
        throw new Error(`Admin account ${adminEmail} is missing root role (roles: ${roles.join(', ')})`);
      }
    }
  } catch (err) {
    if (/missing root role/i.test(String(err?.message || ''))) throw err;
  }
  return { email: adminEmail, defaultRole: 'root', verifiedRootMembership };
}

// ── Phase 1: Provision Tenants & Departments ───────────────────────────────

export async function provisionTenants(api, blueprint) {
  const tenantResults = [];
  for (const tenant of blueprint.tenants) {
    const prov = await api('dxosBuilder:provisionTenant', {
      method: 'POST',
      values: {
        organizationId: tenant.organizationId,
        name: tenant.name,
        region: tenant.region || 'VN',
      },
    });
    let deptsCreated = 0;
    let deptsUpdated = 0;
    let deptsReused = 0;
    for (const dept of tenant.departments) {
      const orgHeaders = { 'X-Organization-Id': tenant.organizationId };
      const filter = encodeURIComponent(JSON.stringify({ organizationId: tenant.organizationId, code: dept.code }));
      const existing = unwrapList(
        await api(`latticeDepartments:list?filter=${filter}&pageSize=5`, { headers: orgHeaders }),
      )[0] || null;
      if (!existing) {
        await api('latticeDepartments:create', {
          method: 'POST',
          headers: orgHeaders,
          values: {
            organizationId: tenant.organizationId,
            code: dept.code,
            name: dept.name,
            active: true,
          },
        });
        deptsCreated += 1;
      } else if (existing.name !== dept.name || existing.active !== true) {
        await api(`latticeDepartments:update?filterByTk=${encodeURIComponent(existing.id)}`, {
          method: 'POST',
          headers: orgHeaders,
          values: { name: dept.name, active: true },
        });
        deptsUpdated += 1;
      } else {
        deptsReused += 1;
      }
    }
    tenantResults.push({
      organizationId: tenant.organizationId,
      name: tenant.name,
      provisioned: Boolean(prov?.provisioned ?? true),
      pkiKeyId: prov?.pkiKey?.keyId || null,
      departments: {
        total: tenant.departments.length,
        created: deptsCreated,
        updated: deptsUpdated,
        reused: deptsReused,
      },
    });
  }
  return { tenants: tenantResults };
}

// ── Phase 2: Provision 23 latticeCustom* Collections (Strict Topological) ──

export function isDomainAllowlistedRelationTarget(target) {
  const clean = String(target || '').trim();
  return CUSTOM_COLLECTION_RE.test(clean) || DXOS_DOMAIN_ALLOWLISTED_TARGETS.has(clean);
}

export const TITLE_FIELD_BY_COLLECTION = Object.freeze({
  latticeCustomAnnouncements: 'title',
  latticeCustomResourceBookings: 'title',
  latticeCustomItAssets: 'assetName',
  latticeCustomCrmLeads: 'leadName',
  latticeCustomSalesQuotes: 'quoteTitle',
  latticeCustomCorporateContracts: 'contractTitle',
  latticeCustomComplianceLicenses: 'licenseName',
  latticeCustomRecruitmentOpenings: 'positionTitle',
  latticeCustomDepartmentBudgets: 'budgetTitle',
  latticeCustomProjects: 'projectName',
  latticeCustomProjectTasks: 'taskTitle',
  latticeCustomExportContracts: 'contractCode',
  latticeCustomHarvestBatches: 'batchCode',
  latticeCustomFarmerSettlements: 'settlementCode',
  latticeCustomColdEnergyLogs: 'logCode',
  latticeCustomWorkOrders: 'workOrderCode',
  latticeCustomProductionRuns: 'runCode',
  latticeCustomLabInspections: 'inspectionCode',
  latticeCustomQaDeviations: 'capaCode',
  latticeCustomCustomsDocs: 'docCode',
  latticeCustomPartnerClaims: 'claimCode',
  latticeCustomInvoices: 'invoiceCode',
  latticeCustomExpenseClaims: 'claimCode',
  latticeCustomPayslips: 'payslipCode',
  latticeCustomInsuranceBenefits: 'benefitCode',
  latticeCustomAttendanceShifts: 'shiftCode',
  latticeCustomLeaveRequests: 'leaveCode',
  latticeCustomWorkerSupport: 'ticketCode',
  latticeCustomTrainingHse: 'certCode',
  latticeCustomPersonalTrackers: 'trackerCode',
  latticeParaDocuments: 'title',
  latticeStockLots: 'lotCode',
  latticeEpodRecords: 'epodUid',
  latticeOrderLines: 'orderCode',
});

export function buildNocoBaseFieldPayload(field) {
  const type = String(field.type || 'string').trim();
  const name = String(field.name || '').trim();
  const title = String(field.title || name).trim();
  const required = Boolean(field.required);

  if (type === 'belongsTo') {
    const target = String(field.target || '').trim();
    const foreignKey = String(field.foreignKey || `${name}Id`).trim();
    const labelField = TITLE_FIELD_BY_COLLECTION[target] || 'name';
    return {
      name,
      type: 'belongsTo',
      interface: 'obo',
      target,
      foreignKey,
      targetKey: 'id',
      uiSchema: {
        type: 'object',
        title,
        'x-component': 'AssociationField',
        'x-component-props': {
          multiple: false,
          fieldNames: { label: labelField, value: 'id' },
        },
      },
    };
  }

  const base = {
    name,
    type,
    allowNull: !required,
    interface: 'input',
    ...(field.indexed ? { index: true } : {}),
    uiSchema: {
      title,
      type: 'string',
      'x-component': 'Input',
    },
  };

  if (type === 'text') {
    base.interface = 'textarea';
    base.uiSchema['x-component'] = 'Input.TextArea';
  } else if (type === 'integer') {
    base.interface = 'integer';
    base.uiSchema.type = 'number';
    base.uiSchema['x-component'] = 'InputNumber';
  } else if (type === 'float') {
    base.interface = 'number';
    base.uiSchema.type = 'number';
    base.uiSchema['x-component'] = 'InputNumber';
  } else if (type === 'boolean') {
    base.interface = 'checkbox';
    base.uiSchema.type = 'boolean';
    base.uiSchema['x-component'] = 'Checkbox';
  } else if (type === 'date') {
    base.interface = 'date';
    base.uiSchema['x-component'] = 'DatePicker';
  } else if (type === 'datetime') {
    base.interface = 'datetime';
    base.uiSchema['x-component'] = 'DatePicker';
    base.uiSchema['x-component-props'] = { showTime: true };
  } else if (type === 'json') {
    base.type = 'jsonb';
    base.interface = 'json';
    base.uiSchema.type = 'object';
    base.uiSchema['x-component'] = 'Input.JSON';
  } else if (Array.isArray(field.enumOptions) && field.enumOptions.length > 0) {
    base.interface = 'select';
    base.uiSchema['x-component'] = 'Select';
    base.uiSchema.enum = field.enumOptions.map((o) => ({
      value: String(o.value),
      label: String(o.label ?? o.value),
      ...(o.color ? { color: String(o.color) } : {}),
    }));
  } else if (Array.isArray(field.enumValues) && field.enumValues.length > 0) {
    base.interface = 'select';
    base.uiSchema['x-component'] = 'Select';
    base.uiSchema.enum = field.enumValues.map((v) => ({ value: String(v), label: String(v) }));
  }

  return base;
}

export async function provisionSchema(api, blueprint) {
  const existingDomains = unwrapList(await api('dxosBuilder:listDomains').catch(() => []));
  const domainMap = new Map(existingDomains.map((d) => [d?.collectionName, d]));

  const summary = [];
  let createdCount = 0;
  let updatedCount = 0;
  let reusedCount = 0;
  let extendedRelationsCreated = 0;
  let enumColorsUpdated = 0;

  for (const col of blueprint.collections) {
    const domainFields = [];
    const extendedRelationFields = [];
    for (const f of col.fields) {
      if (f.type === 'belongsTo') {
        extendedRelationFields.push(f);
      } else {
        domainFields.push(f);
      }
    }

    const existsInDomains = domainMap.has(col.collectionName);
    let existingFields = [];
    if (existsInDomains) {
      existingFields = unwrapList(
        await api(`collections/${encodeURIComponent(col.collectionName)}/fields:list?paginate=false`).catch(() => []),
      );
      if (!existingFields.length && Array.isArray(domainMap.get(col.collectionName)?.fields)) {
        existingFields = domainMap.get(col.collectionName).fields;
      }
    }
    const existingFieldsByName = new Map(
      existingFields.filter((f) => f?.name).map((f) => [String(f.name).trim(), f]),
    );
    const existingFieldNames = new Set(existingFieldsByName.keys());

    const missingDomainFields = domainFields.filter((f) => !existingFieldNames.has(f.name));
    const missingExtendedFields = extendedRelationFields.filter((f) => !existingFieldNames.has(f.name));
    const hasExistingExtended = extendedRelationFields.some((f) => existingFieldNames.has(f.name));

    let action = 'reused';
    let rlsVerified = Boolean(domainMap.get(col.collectionName)?.rlsProtected);
    let addedFields = [];

    if (!existsInDomains) {
      const res = await api('dxosBuilder:createDomain', {
        method: 'POST',
        values: {
          collectionName: col.collectionName,
          title: col.title,
          description: col.description,
          fields: domainFields,
          roles: ['ldx_admin'],
        },
      });
      const domainOut = res?.domain || res || {};
      rlsVerified = Boolean(domainOut?.rls?.attached !== false && domainOut?.rls?.verified !== false);
      action = 'created';
      createdCount += 1;
      addedFields.push(...domainFields.map((f) => f.name));
    } else if (missingDomainFields.length > 0) {
      if (!hasExistingExtended) {
        const res = await api('dxosBuilder:createDomain', {
          method: 'POST',
          values: {
            collectionName: col.collectionName,
            title: col.title,
            description: col.description,
            fields: domainFields,
            roles: ['ldx_admin'],
          },
        });
        const domainOut = res?.domain || res || {};
        rlsVerified = Boolean(domainOut?.rls?.attached !== false && domainOut?.rls?.verified !== false);
      } else {
        for (const mf of missingDomainFields) {
          await api(`collections/${encodeURIComponent(col.collectionName)}/fields:create`, {
            method: 'POST',
            values: buildNocoBaseFieldPayload(mf),
          });
        }
      }
      action = 'updated';
      addedFields.push(...missingDomainFields.map((f) => f.name));
    }

    // Persist colored select enum options via native fields:update since dxosBuilder:createDomain strips color
    for (const f of domainFields) {
      if (!Array.isArray(f.enumOptions) || f.enumOptions.length === 0) continue;
      const desiredPayload = buildNocoBaseFieldPayload(f);
      const desiredEnum = desiredPayload.uiSchema.enum;
      const existingField = existingFieldsByName.get(f.name);
      const currentEnum = existingField?.uiSchema?.enum || existingField?.options?.uiSchema?.enum || null;
      const wasCreatedByDomain = !existsInDomains || (missingDomainFields.length > 0 && !hasExistingExtended);
      const needsUpdate = wasCreatedByDomain
        || !Array.isArray(currentEnum)
        || canonicalJson(currentEnum) !== canonicalJson(desiredEnum);
      if (!needsUpdate) continue;

      await api(`collections/${encodeURIComponent(col.collectionName)}/fields:update?filterByTk=${encodeURIComponent(f.name)}`, {
        method: 'POST',
        values: {
          uiSchema: {
            ...(existingField?.uiSchema && typeof existingField.uiSchema === 'object' ? existingField.uiSchema : {}),
            ...desiredPayload.uiSchema,
            enum: desiredEnum,
          },
        },
      });
      enumColorsUpdated += 1;
      if (action === 'reused') action = 'updated';
    }

    for (const rel of missingExtendedFields) {
      await api(`collections/${encodeURIComponent(col.collectionName)}/fields:create`, {
        method: 'POST',
        values: buildNocoBaseFieldPayload(rel),
      });
      extendedRelationsCreated += 1;
      addedFields.push(rel.name);
      if (action === 'reused') action = 'updated';
    }

    if (action === 'updated') updatedCount += 1;
    if (action === 'reused') reusedCount += 1;

    summary.push({
      collectionName: col.collectionName,
      tier: col.tier,
      isEss: Boolean(col.isEss),
      action,
      rlsVerified,
      addedFields,
      extendedRelations: extendedRelationFields.map((f) => `${f.name}->${f.target}(${f.foreignKey})`),
    });
  }

  return {
    totalCollections: blueprint.collections.length,
    createdCount,
    updatedCount,
    reusedCount,
    extendedRelationsCreated,
    enumColorsUpdated,
    collections: summary,
  };
}

// ── Phase 3: Provision 15 ldx_* Roles & Granular RBAC Matrix ───────────────

export function buildGrantActionsSpec(grant, existingActions = []) {
  const collectionName = grant.collectionName;
  const actions = Array.isArray(grant.actions) && grant.actions.length ? grant.actions : ['view'];
  const lockSet = new Set(grant.lockedFields || []);
  const hideLockedFromView = Boolean(grant.hideLockedFromView);
  const scopeMode = grant.scopeMode || 'all_in_org';

  let viewFields = Array.isArray(grant.readableFields) && grant.readableFields.length
    ? [...new Set(grant.readableFields)]
    : undefined;
  if (viewFields && hideLockedFromView && lockSet.size > 0) {
    viewFields = viewFields.filter((f) => !lockSet.has(f));
  }

  const hasExplicitWritable = Array.isArray(grant.writableFields);
  const rawWrite = hasExplicitWritable ? grant.writableFields : (viewFields || []);
  const safeWriteFields = [...new Set(rawWrite)].filter(
    (f) => !IMMUTABLE_WRITE_FIELDS.has(f) && !lockSet.has(f),
  );
  const hasWriteConstraints = hasExplicitWritable || Boolean(viewFields) || lockSet.size > 0;

  const existingByName = new Map(
    (Array.isArray(existingActions) ? existingActions : []).map((a) => [a?.name, a]),
  );

  const buildScope = (mode, actionName) => {
    if (!mode || mode === 'all_in_org') return undefined;
    const scopeFilter = mode === 'own_draft'
      ? { 'requester.userId': CURRENT_USER_EXPR, status: 'draft' }
      : { $or: [{ 'requester.userId': CURRENT_USER_EXPR }, { 'assignee.userId': CURRENT_USER_EXPR }] };
    const existingAct = existingByName.get(actionName);
    if (
      existingAct?.scopeId != null
      && existingAct?.scope?.scope
      && canonicalJson(existingAct.scope.scope) === canonicalJson(scopeFilter)
    ) {
      return { scopeId: existingAct.scopeId };
    }
    const label = mode === 'own_draft' ? 'Nháp của tôi' : 'Hồ sơ liên quan';
    return {
      scope: {
        name: `Lattice — ${label} (${collectionName})`,
        resourceName: collectionName,
        dataSourceKey: 'main',
        scope: scopeFilter,
      },
    };
  };

  const out = [];
  const viewScopeMode = grant.viewScopeMode || scopeMode;
  for (const act of actions) {
    if (act === 'view') {
      const sc = viewScopeMode === 'own' ? buildScope('own', 'view') : undefined;
      out.push({
        name: 'view',
        ...(viewFields ? { fields: viewFields } : {}),
        ...(sc || {}),
      });
    } else if (act === 'create') {
      if (safeWriteFields.length === 0 && hasWriteConstraints) continue;
      out.push({
        name: 'create',
        ...(safeWriteFields.length ? { fields: safeWriteFields } : {}),
      });
    } else if (act === 'update') {
      if (safeWriteFields.length === 0 && hasWriteConstraints) continue;
      const sc = buildScope(scopeMode, 'update');
      out.push({
        name: 'update',
        ...(safeWriteFields.length ? { fields: safeWriteFields } : {}),
        ...(sc || {}),
      });
    } else if (act === 'destroy' || act === 'export') {
      const sc = act === 'destroy' ? buildScope(scopeMode, 'destroy') : undefined;
      out.push({
        name: act,
        ...(sc || {}),
      });
    }
  }
  return out;
}

function projectActionsForCompare(rawActions) {
  return (Array.isArray(rawActions) ? rawActions : [])
    .map((a) => ({
      name: a?.name || '',
      fields: Array.isArray(a?.fields) ? [...new Set(a.fields)].sort() : [],
      scope: a?.scope?.scope ?? null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function provisionRbac(api, blueprint) {
  const existingRoles = unwrapList(await api('roles:list?paginate=false'));
  const roleMap = new Map(existingRoles.map((r) => [r?.name, r]));

  let rolesCreated = 0;
  let rolesReused = 0;
  let grantsCreated = 0;
  let grantsUpdated = 0;
  let grantsReused = 0;
  const roleReports = [];

  for (const role of blueprint.roles) {
    if (!roleMap.has(role.name)) {
      await api('roles:create', {
        method: 'POST',
        values: {
          name: role.name,
          title: role.title,
          allowConfigure: false,
          allowNewMenu: false,
          allowNewAiEmployee: false,
          strategy: { actions: [] },
          snippets: [],
        },
      });
      rolesCreated += 1;
    } else {
      rolesReused += 1;
    }

    const existingResources = unwrapList(
      await api(`roles/${encodeURIComponent(role.name)}/resources:list?paginate=false&appends[]=actions&appends[]=actions.scope`),
    );
    const resByCol = new Map(
      existingResources
        .filter((r) => !r?.dataSourceKey || r.dataSourceKey === 'main')
        .map((r) => [r.name, r]),
    );

    let roleCreated = 0;
    let roleUpdated = 0;
    let roleReused = 0;

    for (const grant of role.grants) {
      const existing = resByCol.get(grant.collectionName) || null;
      const existingActions = Array.isArray(existing?.actions) ? existing.actions : [];
      const desiredActions = buildGrantActionsSpec(grant, existingActions);

      // 2-step redaction assertion before persisting
      if (Array.isArray(grant.lockedFields) && grant.lockedFields.length > 0) {
        const lockSet = new Set(grant.lockedFields);
        for (const act of desiredActions) {
          if (['create', 'update'].includes(act.name) || (grant.hideLockedFromView && act.name === 'view')) {
            for (const f of act.fields || []) {
              assert.ok(!lockSet.has(f), `Redaction safety violation: ${role.name} ${grant.collectionName}:${act.name} still contains locked field ${f}`);
            }
          }
        }
      }

      const desiredProjection = projectActionsForCompare(
        desiredActions.map((a) => {
          if (a.scopeId != null && !a.scope) {
            const matched = existingActions.find((ea) => ea?.name === a.name);
            return { ...a, scope: matched?.scope || null };
          }
          return a;
        }),
      );
      const currentProjection = projectActionsForCompare(existingActions);

      if (
        existing
        && existing.usingActionsConfig === true
        && canonicalJson(currentProjection) === canonicalJson(desiredProjection)
      ) {
        roleReused += 1;
        grantsReused += 1;
        continue;
      }

      if (!existing) {
        await api(`roles/${encodeURIComponent(role.name)}/resources:create`, {
          method: 'POST',
          values: {
            name: grant.collectionName,
            dataSourceKey: 'main',
            usingActionsConfig: true,
            actions: desiredActions,
          },
        });
        roleCreated += 1;
        grantsCreated += 1;
      } else {
        await api(`roles/${encodeURIComponent(role.name)}/resources:update?filterByTk=${encodeURIComponent(existing.id)}`, {
          method: 'POST',
          values: {
            name: grant.collectionName,
            dataSourceKey: 'main',
            usingActionsConfig: true,
            actions: desiredActions,
          },
        });
        roleUpdated += 1;
        grantsUpdated += 1;
      }
    }

    roleReports.push({
      roleName: role.name,
      grantsTotal: role.grants.length,
      created: roleCreated,
      updated: roleUpdated,
      reused: roleReused,
    });
  }

  return {
    rolesTotal: blueprint.roles.length,
    rolesCreated,
    rolesReused,
    grantsCreated,
    grantsUpdated,
    grantsReused,
    roles: roleReports,
  };
}

// ── Phase 4: Provision 9 Enterprise Portals, 52 Pages & Multi-Block Cockpits ──

function collectLayoutRoutes(allRoutes, layoutUid) {
  const byId = new Map();
  for (const route of allRoutes) {
    if (route?.id != null) byId.set(String(route.id), route);
  }
  const isDirect = (route) => (
    route?.uiLayoutUid === layoutUid
    || route?.layoutUid === layoutUid
    || (Array.isArray(route?.uiLayouts) && route.uiLayouts.some((l) => l?.uid === layoutUid))
  );
  const inLayout = new Set();
  for (const route of allRoutes) {
    if (route?.id != null && isDirect(route)) inLayout.add(String(route.id));
  }
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const route of allRoutes) {
      if (route?.id == null || inLayout.has(String(route.id))) continue;
      if (route.parentId != null && inLayout.has(String(route.parentId))) {
        inLayout.add(String(route.id));
        expanded = true;
      }
    }
  }
  return {
    byId,
    routes: allRoutes.filter((r) => r?.id != null && inLayout.has(String(r.id))),
  };
}

function findPortalPageRoute(layoutRoutes, byId, page) {
  return layoutRoutes.find((route) => {
    if (!['page', 'flowPage'].includes(route.type) || route.title !== page.title) return false;
    if (!page.groupTitle) return route.parentId == null;
    const parent = route.parentId != null ? byId.get(String(route.parentId)) : null;
    return parent?.type === 'group' && parent.title === page.groupTitle;
  }) || null;
}

function buildGridLayoutV2({ rows = {}, sizes = {}, rowOrder = [] } = {}) {
  const order = Array.isArray(rowOrder) && rowOrder.length ? rowOrder : Object.keys(rows);
  const v2Rows = [];
  for (let rIdx = 0; rIdx < order.length; rIdx += 1) {
    const rk = String(order[rIdx] || `dxos_row_${rIdx}`);
    const cols = Array.isArray(rows[rk]) ? rows[rk] : [];
    if (!cols.length) continue;
    const rowSizes = Array.isArray(sizes[rk]) ? sizes[rk] : [];
    const defaultSpan = Math.max(1, Math.floor(24 / cols.length));
    v2Rows.push({
      id: rk,
      cells: cols.map((col, cIdx) => ({
        id: `${rk}:cell:${cIdx}`,
        items: (Array.isArray(col) ? col : [col]).filter(Boolean),
      })),
      sizes: cols.map((_, cIdx) => {
        const s = Number(rowSizes[cIdx]);
        return Number.isFinite(s) && s > 0 ? s : defaultSpan;
      }),
    });
  }
  return { version: 2, rows: v2Rows };
}

export function buildMergedCockpitGridLayout(existingGrid, dxosEntries) {
  const curProps = existingGrid?.props || {};
  const curGs = existingGrid?.stepParams?.gridSettings?.grid || {};
  const baseRows = (curGs.rows && Object.keys(curGs.rows).length ? curGs.rows : curProps.rows) || {};
  const baseSizes = (curGs.sizes && Object.keys(curGs.sizes).length ? curGs.sizes : curProps.sizes) || {};
  const baseOrder = Array.isArray(curGs.rowOrder) && curGs.rowOrder.length
    ? curGs.rowOrder
    : (Array.isArray(curProps.rowOrder) && curProps.rowOrder.length ? curProps.rowOrder : Object.keys(baseRows));

  const dxosUidSet = new Set(dxosEntries.map((e) => e.uid));
  const groupedByRow = new Map();
  for (const entry of dxosEntries) {
    const rowIdx = Number.isInteger(entry.row) ? entry.row : groupedByRow.size;
    if (!groupedByRow.has(rowIdx)) groupedByRow.set(rowIdx, []);
    groupedByRow.get(rowIdx).push(entry);
  }

  const rows = {};
  const sizes = {};
  const rowOrder = [];

  const sortedRowNums = [...groupedByRow.keys()].sort((a, b) => a - b);
  sortedRowNums.forEach((rowNum, idx) => {
    const entries = groupedByRow.get(rowNum);
    const rk = `dxos_row_${idx}`;
    rows[rk] = entries.map((e) => [e.uid]);
    const defaultSpan = Math.max(1, Math.floor(24 / entries.length));
    sizes[rk] = entries.map((e) => (Number.isFinite(Number(e.span)) && Number(e.span) > 0 ? Number(e.span) : defaultSpan));
    rowOrder.push(rk);
  });

  // Preserve all non-DX-OS existing rows (e.g. TableBlockModel from applyBlueprint) below cockpit rows
  const preservedUids = new Set();
  for (const rk of baseOrder) {
    const cols = Array.isArray(baseRows[rk]) ? baseRows[rk] : [];
    const colSizes = Array.isArray(baseSizes[rk]) ? baseSizes[rk] : [];
    const keptCols = [];
    const keptSizes = [];
    cols.forEach((col, cIdx) => {
      const uids = (Array.isArray(col) ? col : [col]).filter((u) => u && !dxosUidSet.has(u));
      if (uids.length) {
        uids.forEach((u) => preservedUids.add(u));
        keptCols.push(uids);
        keptSizes.push(Number.isFinite(Number(colSizes[cIdx])) ? Number(colSizes[cIdx]) : 24);
      }
    });
    if (keptCols.length) {
      const targetKey = Object.hasOwn(rows, rk) ? `nb_${rk}` : rk;
      rows[targetKey] = keptCols;
      sizes[targetKey] = keptSizes;
      rowOrder.push(targetKey);
    }
  }

  // Fallback: ensure any existing subModel item not in baseRows is still placed at bottom
  const subItems = Array.isArray(existingGrid?.subModels?.items) ? existingGrid.subModels.items : [];
  for (const item of subItems) {
    const uid = item?.uid;
    if (uid && !dxosUidSet.has(uid) && !preservedUids.has(uid)) {
      const rk = `nb_item_${rowOrder.length}`;
      rows[rk] = [[uid]];
      sizes[rk] = [24];
      rowOrder.push(rk);
      preservedUids.add(uid);
    }
  }

  const layout = buildGridLayoutV2({ rows, sizes, rowOrder });
  return { rows, sizes, rowOrder, layout };
}

function buildFieldGroupsFromNames(fieldNames, { confidentialFields = [] } = {}) {
  const confSet = new Set(Array.isArray(confidentialFields) ? confidentialFields : []);
  const regular = fieldNames.filter((n) => !confSet.has(n));
  const confidential = fieldNames.filter((n) => confSet.has(n));
  const groups = [];
  for (let i = 0; i < regular.length; i += 8) {
    groups.push({
      title: i === 0 ? 'Thông tin chính' : `Chi tiết ${Math.floor(i / 8) + 1}`,
      fields: regular.slice(i, i + 8),
    });
  }
  for (let i = 0; i < confidential.length; i += 8) {
    groups.push({
      title: i === 0
        ? 'Dữ liệu Tài chính / Bảo mật (Theo Phân quyền)'
        : `Dữ liệu Tài chính / Bảo mật ${Math.floor(i / 8) + 1}`,
      fields: confidential.slice(i, i + 8),
    });
  }
  return groups.length ? groups : null;
}

function buildBlueprintFieldGroupsForCollection(blueprint, colName, { omitFormFields = [], liveFields = null } = {}) {
  if (!colName) return null;
  const liveUiNames = Array.isArray(liveFields) && liveFields.length > 0
    ? liveFields
      .filter((f) => f?.name && f?.interface && f?.type !== 'hasMany' && !f?.primaryKey)
      .map((f) => String(f.name).trim())
    : null;
  const liveUiSet = liveUiNames ? new Set(liveUiNames) : null;

  const customCol = blueprint.collections.find((c) => c.collectionName === colName);
  const relationBackingFks = new Set();
  for (const f of customCol?.fields || []) {
    if (f?.type === 'belongsTo') {
      relationBackingFks.add(String(f.foreignKey || `${f.name}Id`).trim());
    }
  }
  for (const f of Array.isArray(liveFields) ? liveFields : []) {
    if (f?.type === 'belongsTo') {
      const fk = f.foreignKey || (f.name ? `${f.name}Id` : '');
      if (fk) relationBackingFks.add(String(fk).trim());
    }
  }

  // Note: NocoBase 2.2.50 flowSurfaces authoring validation requires defaults.collections.*.fieldGroups
  // (when present on collections > 10 fields) to cover ALL non-hidden UI fields, including
  // audit timestamps (for view popups) and confidential fields (enforced at runtime via ACL),
  // while relation-backing FK scalar columns (*Id) are excluded so only belongsTo pickers render.
  const omitSet = new Set([
    ...BLUEPRINT_EXCLUDED_SYSTEM_FIELDS,
    ...relationBackingFks,
  ]);
  for (const dynField of ['organizationId', 'createdAt', 'updatedAt']) {
    if (liveUiSet && liveUiSet.has(dynField)) {
      omitSet.delete(dynField);
    } else if (dynField === 'organizationId') {
      omitSet.add(dynField);
    }
  }

  let fieldNames = [];
  if (customCol) {
    fieldNames = customCol.fields.map((f) => f.name).filter((n) => n && !omitSet.has(n));
  } else if (Array.isArray(blueprint.coreCollections?.[colName])) {
    fieldNames = blueprint.coreCollections[colName].filter((n) => n && !omitSet.has(n));
  }
  if (liveUiSet && liveUiSet.size > 0) {
    const filtered = fieldNames.filter((n) => liveUiSet.has(n));
    for (const liveName of liveUiNames) {
      if (!omitSet.has(liveName) && !filtered.includes(liveName)) {
        filtered.push(liveName);
      }
    }
    fieldNames = filtered;
  }
  if (fieldNames.length <= 8) {
    return null;
  }
  return buildFieldGroupsFromNames(fieldNames, { confidentialFields: omitFormFields });
}

function buildBlueprintFieldGroupsForPage(blueprint, page, liveFields = null) {
  return buildBlueprintFieldGroupsForCollection(blueprint, page.tableBlock?.collection, {
    omitFormFields: page.omitFormFields || [],
    liveFields,
  });
}

async function ensurePortalSwitcherModel(api) {
  const parentId = 'admin-layout-model';
  const uid = `${parentId}-app-switcher-actions`;
  const existing = await api(`flowModels:findOne?uid=${encodeURIComponent(uid)}`).catch(() => null);
  if (existing?.uid === uid) return { created: false, uid };
  await api('flowModels:save', {
    method: 'POST',
    values: {
      uid,
      use: 'AppSwitcherActionPanelModel',
      parentId,
      subKey: 'appSwitcher',
      subType: 'object',
    },
  });
  return { created: true, uid };
}

function resolveDxosBlockConfigPaths(rawConfig, portalSlug, pageKeyToSchemaPath) {
  const config = { ...(rawConfig || {}) };
  if (!pageKeyToSchemaPath || pageKeyToSchemaPath.size === 0 || !portalSlug) {
    return config;
  }
  const rewritePath = (val) => (typeof val === 'string' && pageKeyToSchemaPath.has(val) ? pageKeyToSchemaPath.get(val) : val);
  if (typeof config.actionsJson === 'string') {
    try {
      const actions = JSON.parse(config.actionsJson);
      if (Array.isArray(actions)) {
        config.actionsJson = JSON.stringify(actions.map((a) => (
          a && typeof a === 'object' && a.path ? { ...a, path: rewritePath(a.path) } : a
        )));
      }
    } catch {}
  }
  if (typeof config.metricsJson === 'string') {
    try {
      const metrics = JSON.parse(config.metricsJson);
      if (Array.isArray(metrics)) {
        config.metricsJson = JSON.stringify(metrics.map((m) => (
          m && typeof m === 'object' && m.targetPath ? { ...m, targetPath: rewritePath(m.targetPath) } : m
        )));
      }
    } catch {}
  }
  if (typeof config.blueprintJson === 'string') {
    try {
      const bp = JSON.parse(config.blueprintJson);
      if (bp && Array.isArray(bp.widgets)) {
        bp.widgets = bp.widgets.map((w) => {
          if (w?.type === 'quick-actions' && Array.isArray(w.buttons)) {
            return {
              ...w,
              buttons: w.buttons.map((b) => (
                b && typeof b === 'object' && b.targetPath ? { ...b, targetPath: rewritePath(b.targetPath) } : b
              )),
            };
          }
          return w;
        });
        config.blueprintJson = JSON.stringify(bp);
      }
    } catch {}
  }
  return config;
}

async function attachDxosBlocksToPage(api, portalSlug, page, tabSchemaUid, pageKeyToSchemaPath = null) {
  if (!tabSchemaUid || !Array.isArray(page.dxosBlocks) || page.dxosBlocks.length === 0) {
    return { blocksSaved: 0, blocksReused: 0, gridUpdated: false };
  }
  const tabModel = await api(`flowModels:findOne?uid=${encodeURIComponent(tabSchemaUid)}&includeAsyncNode=true`).catch(() => null);
  const rawGrid = tabModel?.subModels?.grid;
  let grid = Array.isArray(rawGrid) ? rawGrid[0] : rawGrid;
  if (!grid?.uid) {
    const gridFilter = encodeURIComponent(JSON.stringify({ parentId: tabSchemaUid, subKey: 'grid' }));
    const gridRows = unwrapList(await api(`flowModels:list?filter=${gridFilter}&pageSize=5`).catch(() => []));
    grid = gridRows[0] || null;
  }
  if (!grid?.uid) {
    return { blocksSaved: 0, blocksReused: 0, gridUpdated: false, skippedReason: 'missing_grid' };
  }

  let gridSubItems = Array.isArray(grid.subModels?.items) ? grid.subModels.items : [];
  if (!gridSubItems.length) {
    const itemFilter = encodeURIComponent(JSON.stringify({ parentId: grid.uid, subKey: 'items' }));
    gridSubItems = unwrapList(await api(`flowModels:list?filter=${itemFilter}&paginate=false`).catch(() => []));
    if (gridSubItems.length) {
      grid = { ...grid, subModels: { ...(grid.subModels || {}), items: gridSubItems } };
    }
  }

  const existingItems = new Map(
    gridSubItems
      .filter((m) => m?.uid)
      .map((m) => [m.uid, m]),
  );

  let blocksSaved = 0;
  let blocksReused = 0;
  const dxosEntries = [];

  for (const blk of page.dxosBlocks) {
    const uid = stableBlockUid(portalSlug, page.key, blk.uidSuffix);
    dxosEntries.push({ uid, row: blk.row, span: blk.span });

    let existing = existingItems.get(uid) || null;
    if (!existing) {
      const fetched = await api(`flowModels:findOne?uid=${encodeURIComponent(uid)}`).catch(() => null);
      if (fetched?.uid === uid) existing = fetched;
    }

    const desiredConfig = resolveDxosBlockConfigPaths(blk.config, portalSlug, pageKeyToSchemaPath);
    const existingCfg = existing?.stepParams?.dxosBlockSettings?.config || existing?.props || null;
    if (
      existing
      && existing.use === blk.use
      && existing.parentId === grid.uid
      && existingCfg
      && canonicalJson(existingCfg) === canonicalJson(desiredConfig)
    ) {
      blocksReused += 1;
      continue;
    }

    await api('flowModels:save', {
      method: 'POST',
      values: {
        uid,
        use: blk.use,
        parentId: grid.uid,
        subKey: 'items',
        subType: 'array',
        props: desiredConfig,
        stepParams: {
          dxosBlockSettings: {
            config: desiredConfig,
          },
        },
      },
    });
    blocksSaved += 1;
  }

  const nextLayout = buildMergedCockpitGridLayout(grid, dxosEntries);
  const curGsGrid = grid.stepParams?.gridSettings?.grid || {};
  const layoutChanged = (
    canonicalJson(curGsGrid.rows || {}) !== canonicalJson(nextLayout.rows)
    || canonicalJson(curGsGrid.sizes || {}) !== canonicalJson(nextLayout.sizes)
    || canonicalJson(curGsGrid.rowOrder || []) !== canonicalJson(nextLayout.rowOrder)
    || canonicalJson(curGsGrid.layout || null) !== canonicalJson(nextLayout.layout)
    || canonicalJson(grid.props?.rowOrder || []) !== canonicalJson(nextLayout.rowOrder)
  );

  let gridUpdated = false;
  if (layoutChanged) {
    await api('flowModels:save', {
      method: 'POST',
      values: {
        uid: grid.uid,
        use: grid.use || 'BlockGridModel',
        parentId: grid.parentId || tabSchemaUid,
        subKey: grid.subKey || 'grid',
        subType: grid.subType || 'object',
        props: { ...(grid.props || {}), ...nextLayout },
        stepParams: {
          ...(grid.stepParams || {}),
          gridSettings: {
            ...(grid.stepParams?.gridSettings || {}),
            grid: nextLayout,
          },
        },
      },
    });
    gridUpdated = true;
  }

  return { blocksSaved, blocksReused, gridUpdated };
}

async function preflightAiEmployees(api, blueprint) {
  const requiredUsernames = new Set();
  for (const portal of blueprint.portals || []) {
    for (const page of portal.pages || []) {
      const blocks = [
        page.tableBlock,
        ...((Array.isArray(page.tabs) ? page.tabs : []).flatMap((t) => t.blocks || [])),
      ].filter(Boolean);
      for (const blk of blocks) {
        for (const ra of blk.recordActions || []) {
          if (ra && typeof ra === 'object' && ra.type === 'aiEmployee' && ra.settings?.username) {
            requiredUsernames.add(String(ra.settings.username).trim());
          }
        }
      }
    }
  }
  if (requiredUsernames.size === 0) {
    return { checked: 0, usernames: [] };
  }

  let employees = [];
  try {
    employees = unwrapList(await api('aiEmployees:list?paginate=false'));
  } catch (err) {
    if (err?.status === 404) {
      const fallback = await api('dxosAi:listProfiles?organizationId=all').catch(() => null);
      employees = Array.isArray(fallback?.profiles) ? fallback.profiles : unwrapList(fallback);
    } else {
      throw err;
    }
  }

  const enabledSet = new Set(
    employees
      .filter((e) => e && e.enabled !== false && e.username)
      .map((e) => String(e.username).trim()),
  );
  const missing = [...requiredUsernames].filter((u) => !enabledSet.has(u));
  if (missing.length > 0) {
    throw new Error(
      `AI employee preflight failed: missing or disabled [${missing.join(', ')}]. Run provision-cuulong-ai-workflows.mjs before provisioning portals.`,
    );
  }
  return { checked: requiredUsernames.size, usernames: [...requiredUsernames] };
}

function sortByDepthDesc(items, getId, getParentId) {
  const byId = new Map(items.map((item) => [String(getId(item)), item]));
  const depthMemo = new Map();
  const computeDepth = (item, stack = new Set()) => {
    const id = String(getId(item));
    if (depthMemo.has(id)) return depthMemo.get(id);
    if (stack.has(id)) return 0;
    const pid = getParentId(item);
    if (pid == null || !byId.has(String(pid))) {
      depthMemo.set(id, 0);
      return 0;
    }
    stack.add(id);
    const d = 1 + computeDepth(byId.get(String(pid)), stack);
    stack.delete(id);
    depthMemo.set(id, d);
    return d;
  };
  return [...items].sort((a, b) => computeDepth(b) - computeDepth(a));
}

async function rebuildPortalLayout(api, portal, allRoutes, allFlowModels) {
  const layoutUid = portal.uid || `ldx-portal-${portal.slug}`;
  if (layoutUid === 'admin-layout-model' || layoutUid === 'mobile-layout-model') {
    throw new Error(`Refusing to rebuild protected system layout "${layoutUid}"`);
  }
  const { routes: oldRoutes } = collectLayoutRoutes(allRoutes, layoutUid);
  const schemaUidSet = new Set(oldRoutes.map((r) => r?.schemaUid).filter(Boolean));
  const prefixA = `dxos-cl-${portal.slug}-`.toLowerCase();
  const prefixB = `dxos-ov-${portal.slug}-`.toLowerCase();

  const targetModelUids = new Set(schemaUidSet);
  for (const fm of allFlowModels) {
    const uid = String(fm?.uid || '').trim();
    if (!uid) continue;
    const lower = uid.toLowerCase();
    if (lower.startsWith(prefixA) || lower.startsWith(prefixB)) {
      targetModelUids.add(uid);
    }
  }
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const fm of allFlowModels) {
      const uid = String(fm?.uid || '').trim();
      const pid = fm?.parentId ? String(fm.parentId).trim() : '';
      if (uid && pid && targetModelUids.has(pid) && !targetModelUids.has(uid)) {
        targetModelUids.add(uid);
        expanded = true;
      }
    }
  }

  const modelsToDelete = sortByDepthDesc(
    allFlowModels.filter((fm) => fm?.uid && targetModelUids.has(String(fm.uid))),
    (fm) => fm.uid,
    (fm) => fm.parentId,
  );
  let flowModelsDeleted = 0;
  for (const fm of modelsToDelete) {
    try {
      await api(`flowModels:destroy?filterByTk=${encodeURIComponent(fm.uid)}`, { method: 'POST' });
      flowModelsDeleted += 1;
    } catch (err) {
      if (err?.status !== 404) throw err;
    }
  }

  const routesToDelete = sortByDepthDesc(
    oldRoutes.filter((r) => r?.id != null),
    (r) => r.id,
    (r) => r.parentId,
  );
  let routesDeleted = 0;
  for (const r of routesToDelete) {
    try {
      await api(`desktopRoutes:destroy?filterByTk=${encodeURIComponent(r.id)}`, { method: 'POST' });
      routesDeleted += 1;
    } catch (err) {
      if (err?.status !== 404) throw err;
    }
  }

  return { routesDeleted, flowModelsDeleted };
}

async function purgeBlueprintPopupTemplates(api, blueprint, allRoutes, allFlowModels) {
  const templates = unwrapList(await api('flowModelTemplates:list?paginate=false').catch(() => []));
  if (!templates.length) {
    return { templatesDeleted: 0, templateModelsDeleted: 0 };
  }
  const usages = unwrapList(await api('flowModelTemplateUsages:list?paginate=false').catch(() => []));

  const protectedRoots = new Set([
    ...collectLayoutRoutes(allRoutes, 'admin-layout-model').routes.map((r) => r?.schemaUid).filter(Boolean).map(String),
    ...collectLayoutRoutes(allRoutes, 'mobile-layout-model').routes.map((r) => r?.schemaUid).filter(Boolean).map(String),
  ]);
  for (const fm of allFlowModels) {
    if (fm?.parentId === 'admin-layout-model' || fm?.parentId === 'mobile-layout-model') {
      if (fm?.uid) protectedRoots.add(String(fm.uid));
    }
  }
  const protectedModelUids = new Set(protectedRoots);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const fm of allFlowModels) {
      const uid = String(fm?.uid || '').trim();
      const pid = fm?.parentId ? String(fm.parentId).trim() : '';
      if (uid && pid && protectedModelUids.has(pid) && !protectedModelUids.has(uid)) {
        protectedModelUids.add(uid);
        expanded = true;
      }
    }
  }

  const blueprintCols = new Set([
    ...(blueprint.collections || []).map((c) => c.collectionName),
    ...Object.keys(blueprint.coreCollections || {}),
    ...(blueprint.portals || []).flatMap((p) => (p.pages || []).map((pg) => pg.tableBlock?.collection).filter(Boolean)),
  ]);

  const usagesByTemplate = new Map();
  for (const u of usages) {
    const tUid = u?.templateUid ? String(u.templateUid) : '';
    if (!tUid) continue;
    if (!usagesByTemplate.has(tUid)) usagesByTemplate.set(tUid, []);
    usagesByTemplate.get(tUid).push(u);
  }

  const targetTemplates = templates.filter(
    (t) => t?.uid && t?.type === 'popup' && blueprintCols.has(t.collectionName) && !protectedModelUids.has(String(t.targetUid || '')),
  );

  let templatesDeleted = 0;
  const hostUids = new Set();
  for (const tpl of targetTemplates) {
    const tplUsages = usagesByTemplate.get(String(tpl.uid)) || [];
    if (tplUsages.some((u) => u?.modelUid && protectedModelUids.has(String(u.modelUid)))) {
      continue; // Never delete a template referenced by admin/mobile layouts
    }
    if (tpl.targetUid) hostUids.add(String(tpl.targetUid));
    for (const u of tplUsages) {
      if (!u?.uid) continue;
      await api(`flowModelTemplateUsages:destroy?filterByTk=${encodeURIComponent(u.uid)}`, { method: 'POST' }).catch((err) => {
        if (err?.status !== 404) throw err;
      });
    }
    try {
      await api(`flowModelTemplates:destroy?filterByTk=${encodeURIComponent(tpl.uid)}`, { method: 'POST' });
      templatesDeleted += 1;
    } catch (err) {
      if (err?.status !== 404 && err?.status !== 400) throw err;
    }
  }

  // Also remove orphaned host flowModels subtrees previously backing deleted popup templates
  const subtreeUids = new Set(hostUids);
  let walkMore = true;
  while (walkMore) {
    walkMore = false;
    for (const fm of allFlowModels) {
      const uid = String(fm?.uid || '').trim();
      const pid = fm?.parentId ? String(fm.parentId).trim() : '';
      if (uid && pid && subtreeUids.has(pid) && !subtreeUids.has(uid) && !protectedModelUids.has(uid)) {
        subtreeUids.add(uid);
        walkMore = true;
      }
    }
  }
  const modelsToDelete = sortByDepthDesc(
    allFlowModels.filter((fm) => fm?.uid && subtreeUids.has(String(fm.uid)) && !protectedModelUids.has(String(fm.uid))),
    (fm) => fm.uid,
    (fm) => fm.parentId,
  );
  let templateModelsDeleted = 0;
  for (const fm of modelsToDelete) {
    try {
      await api(`flowModels:destroy?filterByTk=${encodeURIComponent(fm.uid)}`, { method: 'POST' });
      templateModelsDeleted += 1;
    } catch (err) {
      if (err?.status !== 404) throw err;
    }
  }

  return { templatesDeleted, templateModelsDeleted };
}

async function hardenPortalFlowModels(api, blueprint, allRoutes) {
  const allFlowModels = unwrapList(await api('flowModels:list?paginate=false').catch(() => []));
  if (!allFlowModels.length) {
    return { readOnlyActionsRemoved: 0, associationPopupsDisabled: 0 };
  }

  // Never modify admin-layout-model or mobile-layout-model nodes or their descendants
  const protectedModelUids = new Set([
    ...collectLayoutRoutes(allRoutes, 'admin-layout-model').routes.map((r) => r?.schemaUid).filter(Boolean).map(String),
    ...collectLayoutRoutes(allRoutes, 'mobile-layout-model').routes.map((r) => r?.schemaUid).filter(Boolean).map(String),
  ]);
  for (const fm of allFlowModels) {
    if (fm?.parentId === 'admin-layout-model' || fm?.parentId === 'mobile-layout-model') {
      if (fm?.uid) protectedModelUids.add(String(fm.uid));
    }
  }
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const fm of allFlowModels) {
      const uid = String(fm?.uid || '').trim();
      const pid = fm?.parentId ? String(fm.parentId).trim() : '';
      if (uid && pid && protectedModelUids.has(pid) && !protectedModelUids.has(uid)) {
        protectedModelUids.add(uid);
        expanded = true;
      }
    }
  }

  // 1. Strip auto-injected AddNew/BulkDelete/Edit/Delete action models on readOnly/restricted portal blocks
  const blockPolicies = new Map();
  for (const portal of blueprint.portals || []) {
    for (const page of portal.pages || []) {
      const blocks = [
        page.tableBlock,
        ...((Array.isArray(page.tabs) ? page.tabs : []).flatMap((t) => t.blocks || [])),
      ].filter(Boolean);
      for (const blk of blocks) {
        if (!blk?.key) continue;
        const actions = new Set(blk.actions || []);
        const recActions = new Set((blk.recordActions || []).map((a) => (typeof a === 'string' ? a : a?.key)));
        blockPolicies.set(String(blk.key), {
          allowAddNew: actions.has('addNew'),
          allowBulkDelete: actions.has('addNew') || actions.has('bulkDelete'),
          allowEdit: recActions.has('edit'),
          allowDelete: recActions.has('delete'),
        });
      }
    }
  }

  const blockKeyByUid = new Map();
  for (const fm of allFlowModels) {
    const uid = String(fm?.uid || '').trim();
    const dk = String(fm?.stepParams?.__flowSurfaceMeta?.declaredKey || '').trim();
    if (!uid || !dk) continue;
    const parts = dk.split('.');
    if (parts.length >= 2 && blockPolicies.has(parts[1])) {
      if (parts.length === 2 || (parts.length === 3 && parts[2] === 'actionsColumn')) {
        blockKeyByUid.set(uid, parts[1]);
      }
    }
  }

  const actionUidsToDelete = new Set();
  for (const fm of allFlowModels) {
    const uid = String(fm?.uid || '').trim();
    if (!uid || protectedModelUids.has(uid)) continue;
    const dk = String(fm?.stepParams?.__flowSurfaceMeta?.declaredKey || '').trim();
    const parts = dk ? dk.split('.') : [];
    const blockKey = (parts.length >= 3 && blockPolicies.has(parts[1]) ? parts[1] : null)
      || (fm?.parentId ? blockKeyByUid.get(String(fm.parentId)) : null);
    if (!blockKey) continue;
    const policy = blockPolicies.get(blockKey);
    if (!policy) continue;

    const use = String(fm?.use || '');
    const forbidden = (
      (!policy.allowAddNew && use === 'AddNewActionModel')
      || (!policy.allowBulkDelete && (use === 'BulkDeleteActionModel' || use === 'BulkDestroyActionModel'))
      || (!policy.allowEdit && use === 'EditActionModel')
      || (!policy.allowDelete && use === 'DeleteActionModel')
    );
    if (forbidden) {
      actionUidsToDelete.add(uid);
    }
  }

  // Expand to descendants of removed action nodes before deleting deepest-first
  let walkChildren = actionUidsToDelete.size > 0;
  while (walkChildren) {
    walkChildren = false;
    for (const fm of allFlowModels) {
      const uid = String(fm?.uid || '').trim();
      const pid = fm?.parentId ? String(fm.parentId).trim() : '';
      if (uid && pid && actionUidsToDelete.has(pid) && !actionUidsToDelete.has(uid) && !protectedModelUids.has(uid)) {
        actionUidsToDelete.add(uid);
        walkChildren = true;
      }
    }
  }

  const actionModelsToDelete = sortByDepthDesc(
    allFlowModels.filter((fm) => fm?.uid && actionUidsToDelete.has(String(fm.uid))),
    (fm) => fm.uid,
    (fm) => fm.parentId,
  );
  let readOnlyActionsRemoved = 0;
  for (const fm of actionModelsToDelete) {
    try {
      await api(`flowModels:destroy?filterByTk=${encodeURIComponent(fm.uid)}`, { method: 'POST' });
      readOnlyActionsRemoved += 1;
    } catch (err) {
      if (err?.status !== 404) throw err;
    }
  }

  // 2. Remove field items targeting unpermitted system collections (e.g. latticeEmployees.user -> users causing ?appends[]=user 403)
  //    and disable clickToOpen / popupSettings.openView on any remaining unpermitted association fields.
  const roleViewMap = new Map(
    (blueprint.roles || []).map((r) => [
      r.name,
      new Set((r.grants || []).filter((g) => (g.actions || []).includes('view')).map((g) => g.collectionName)),
    ]),
  );
  const collectionPortalRoles = new Map();
  for (const portal of blueprint.portals || []) {
    for (const page of portal.pages || []) {
      const col = page.tableBlock?.collection;
      if (!col) continue;
      if (!collectionPortalRoles.has(col)) collectionPortalRoles.set(col, new Set());
      const roleSet = collectionPortalRoles.get(col);
      for (const rn of portal.roles || []) roleSet.add(rn);
    }
  }

  // Known belongsTo map from blueprint + core system user relation
  const unpermittedRelationFields = new Set(['latticeEmployees.user']);
  for (const colDef of blueprint.collections || []) {
    for (const f of colDef.fields || []) {
      if ((f.type === 'belongsTo' || f.type === 'hasOne') && f.target) {
        const rolesToCheck = collectionPortalRoles.has(colDef.collectionName)
          ? [...collectionPortalRoles.get(colDef.collectionName)]
          : (blueprint.roles || []).map((r) => r.name);
        if (rolesToCheck.length > 0 && !rolesToCheck.every((rn) => roleViewMap.get(rn)?.has(f.target))) {
          unpermittedRelationFields.add(`${colDef.collectionName}.${f.name}`);
        }
      }
    }
  }

  const badFieldUids = new Set();
  for (const fm of allFlowModels) {
    const uid = String(fm?.uid || '').trim();
    if (!uid || protectedModelUids.has(uid) || actionUidsToDelete.has(uid)) continue;
    const initCfg = fm?.stepParams?.fieldSettings?.init;
    if (initCfg?.collectionName && initCfg?.fieldPath) {
      const relKey = `${initCfg.collectionName}.${initCfg.fieldPath}`;
      if (unpermittedRelationFields.has(relKey)) {
        badFieldUids.add(uid);
        continue;
      }
    }
    const openView = fm?.stepParams?.popupSettings?.openView;
    const targetCol = openView?.collectionName ? String(openView.collectionName).trim() : '';
    const assocName = openView?.associationName ? String(openView.associationName).trim() : '';
    if (targetCol === 'users' || (assocName && unpermittedRelationFields.has(assocName))) {
      badFieldUids.add(uid);
      if (fm?.parentId && !protectedModelUids.has(String(fm.parentId))) {
        const parentFm = allFlowModels.find((p) => String(p?.uid) === String(fm.parentId));
        if (parentFm && ['DetailsItemModel', 'FormItemModel', 'TableColumnModel'].includes(String(parentFm.use))) {
          badFieldUids.add(String(parentFm.uid));
        }
      }
    }
  }

  let walkBadChildren = badFieldUids.size > 0;
  while (walkBadChildren) {
    walkBadChildren = false;
    for (const fm of allFlowModels) {
      const uid = String(fm?.uid || '').trim();
      const pid = fm?.parentId ? String(fm.parentId).trim() : '';
      if (uid && pid && badFieldUids.has(pid) && !badFieldUids.has(uid) && !protectedModelUids.has(uid)) {
        badFieldUids.add(uid);
        walkBadChildren = true;
      }
    }
  }

  const pruneGridLayout = (gridLayout) => {
    if (!gridLayout || typeof gridLayout !== 'object' || !gridLayout.rows || Array.isArray(gridLayout.rows)) {
      return { changed: false, next: gridLayout };
    }
    let changed = false;
    const nextRows = {};
    const nextSizes = {};
    const nextRowOrder = [];
    const order = Array.isArray(gridLayout.rowOrder) ? gridLayout.rowOrder : Object.keys(gridLayout.rows);
    for (const rk of order) {
      const cols = Array.isArray(gridLayout.rows[rk]) ? gridLayout.rows[rk] : [];
      const rowSizes = Array.isArray(gridLayout.sizes?.[rk]) ? gridLayout.sizes[rk] : [];
      const keptCols = [];
      const keptSizes = [];
      cols.forEach((cell, idx) => {
        if (Array.isArray(cell)) {
          const filtered = cell.filter((itemUid) => !badFieldUids.has(String(itemUid)));
          if (filtered.length !== cell.length) changed = true;
          if (filtered.length > 0) {
            keptCols.push(filtered);
            keptSizes.push(rowSizes[idx] ?? 12);
          }
        } else if (!badFieldUids.has(String(cell))) {
          keptCols.push(cell);
          keptSizes.push(rowSizes[idx] ?? 12);
        } else {
          changed = true;
        }
      });
      if (keptCols.length > 0) {
        nextRows[rk] = keptCols;
        nextSizes[rk] = keptCols.length === 1 ? [24] : keptSizes;
        nextRowOrder.push(rk);
      } else if (cols.length > 0) {
        changed = true;
      }
    }
    if (!changed) return { changed: false, next: gridLayout };
    return {
      changed: true,
      next: {
        ...gridLayout,
        rows: nextRows,
        sizes: nextSizes,
        rowOrder: nextRowOrder,
      },
    };
  };

  let relationFieldsRemoved = 0;
  if (badFieldUids.size > 0) {
    for (const fm of allFlowModels) {
      const uid = String(fm?.uid || '').trim();
      if (!uid || protectedModelUids.has(uid) || actionUidsToDelete.has(uid) || badFieldUids.has(uid)) continue;
      const g1 = pruneGridLayout(fm?.stepParams?.gridSettings?.grid);
      const g2 = pruneGridLayout(fm?.props);
      if (g1.changed || g2.changed) {
        const nextFm = structuredClone(fm);
        if (g1.changed) {
          nextFm.stepParams = {
            ...(nextFm.stepParams || {}),
            gridSettings: {
              ...(nextFm.stepParams?.gridSettings || {}),
              grid: g1.next,
            },
          };
        }
        if (g2.changed) {
          nextFm.props = g2.next;
        }
        await api('flowModels:save', { method: 'POST', values: nextFm });
      }
    }
    const badModelsToDelete = sortByDepthDesc(
      allFlowModels.filter((fm) => fm?.uid && badFieldUids.has(String(fm.uid))),
      (fm) => fm.uid,
      (fm) => fm.parentId,
    );
    for (const fm of badModelsToDelete) {
      try {
        await api(`flowModels:destroy?filterByTk=${encodeURIComponent(fm.uid)}`, { method: 'POST' });
        relationFieldsRemoved += 1;
      } catch (err) {
        if (err?.status !== 404) throw err;
      }
    }
  }

  let associationPopupsDisabled = 0;
  for (const fm of allFlowModels) {
    const uid = String(fm?.uid || '').trim();
    if (!uid || protectedModelUids.has(uid) || actionUidsToDelete.has(uid) || badFieldUids.has(uid)) continue;
    const clickToOpen = fm?.stepParams?.displayFieldSettings?.clickToOpen?.clickToOpen;
    const openView = fm?.stepParams?.popupSettings?.openView;
    const targetCol = openView?.collectionName ? String(openView.collectionName).trim() : '';
    if (clickToOpen !== true || !targetCol) continue;

    const assocName = openView?.associationName ? String(openView.associationName).trim() : '';
    const sourceCol = assocName.includes('.') ? assocName.split('.')[0] : '';
    const rolesToCheck = sourceCol && collectionPortalRoles.has(sourceCol)
      ? [...collectionPortalRoles.get(sourceCol)]
      : (blueprint.roles || []).map((r) => r.name);
    const allRolesCanViewTarget = rolesToCheck.length > 0
      && rolesToCheck.every((rn) => roleViewMap.get(rn)?.has(targetCol));
    if (allRolesCanViewTarget) continue;

    const nextPopupSettings = { ...(fm.stepParams?.popupSettings || {}) };
    delete nextPopupSettings.openView;
    const nextStepParams = {
      ...(fm.stepParams || {}),
      displayFieldSettings: {
        ...(fm.stepParams?.displayFieldSettings || {}),
        clickToOpen: {
          ...(fm.stepParams?.displayFieldSettings?.clickToOpen || {}),
          clickToOpen: false,
        },
      },
      popupSettings: nextPopupSettings,
    };
    await api('flowModels:save', {
      method: 'POST',
      values: {
        ...fm,
        stepParams: nextStepParams,
      },
    });
    associationPopupsDisabled += 1;
  }

  return { readOnlyActionsRemoved, relationFieldsRemoved, associationPopupsDisabled };
}

export async function provisionPortals(
  api,
  blueprint,
  { replaceDemoPortals = true, rebuildPortals = false } = {},
) {
  const aiPreflight = await preflightAiEmployees(api, blueprint);
  const switcher = await ensurePortalSwitcherModel(api);

  // Disable legacy non-Cuu-Long demo portals while keeping admin-layout-model untouched
  const disabledDemoPortals = [];
  if (replaceDemoPortals) {
    const existingPortals = unwrapList(await api('latticePortals:list').catch(() => []));
    const legacySlugSet = new Set(blueprint.legacyDemoPortalSlugs || []);
    for (const layout of existingPortals) {
      const uid = String(layout?.uid || '').trim();
      if (!uid || uid === 'admin-layout-model' || uid === 'mobile-layout-model') continue;
      const slug = String(layout?.slug || (uid.startsWith('ldx-portal-') ? uid.slice(11) : '')).trim();
      if (!legacySlugSet.has(slug)) continue;
      if (layout.enabled === false) continue;
      await api('latticePortals:save', {
        method: 'POST',
        values: {
          uid,
          slug,
          title: layout.title || slug,
          layoutType: layout.layoutType || 'desktop',
          enabled: false,
        },
      });
      disabledDemoPortals.push(uid);
    }
  }

  const portalSummaries = [];
  let totalPagesCreated = 0;
  let totalPagesReused = 0;
  let totalDxosBlocksSaved = 0;
  let totalDxosBlocksReused = 0;
  let totalRouteGrantsAdded = 0;
  let totalRebuiltRoutesDeleted = 0;
  let totalRebuiltFlowModelsDeleted = 0;

  let purgedPopupTemplates = { templatesDeleted: 0, templateModelsDeleted: 0 };
  if (rebuildPortals) {
    const preRebuildRoutes = unwrapList(await api('desktopRoutes:list?paginate=false&appends[]=uiLayouts').catch(() => []));
    const preRebuildModels = unwrapList(await api('flowModels:list?paginate=false').catch(() => []));
    for (const portal of blueprint.portals) {
      const cleanup = await rebuildPortalLayout(api, portal, preRebuildRoutes, preRebuildModels);
      totalRebuiltRoutesDeleted += cleanup.routesDeleted;
      totalRebuiltFlowModelsDeleted += cleanup.flowModelsDeleted;
    }
    const postRebuildModels = unwrapList(await api('flowModels:list?paginate=false').catch(() => []));
    purgedPopupTemplates = await purgeBlueprintPopupTemplates(api, blueprint, preRebuildRoutes, postRebuildModels);
  }

  // Cache each role's existing desktopRoutes to keep desktopRoutes:add strictly idempotent
  const roleRoutesCache = new Map();
  const getRoleRouteIds = async (roleName) => {
    if (roleRoutesCache.has(roleName)) return roleRoutesCache.get(roleName);
    const rows = unwrapList(await api(`roles/${encodeURIComponent(roleName)}/desktopRoutes:list?paginate=false`).catch(() => []));
    const set = new Set(rows.map((r) => String(r?.id)).filter(Boolean));
    roleRoutesCache.set(roleName, set);
    return set;
  };

  // Cache each collection's live field metadata so flowSurfaces:applyBlueprint fieldGroups cover
  // both the main collection and every belongsTo associated collection without citing unknown FKs.
  const liveCollectionFieldsCache = new Map();
  const getLiveCollectionFields = async (collectionName) => {
    if (!collectionName) return [];
    if (liveCollectionFieldsCache.has(collectionName)) return liveCollectionFieldsCache.get(collectionName);
    const rows = unwrapList(
      await api(`collections/${encodeURIComponent(collectionName)}/fields:list?paginate=false`).catch(() => []),
    );
    liveCollectionFieldsCache.set(collectionName, rows);
    return rows;
  };

  for (const portal of blueprint.portals) {
    const layoutUid = portal.uid || `ldx-portal-${portal.slug}`;
    const portalValues = {
      uid: layoutUid,
      slug: portal.slug,
      title: portal.title,
      icon: portal.icon,
      color: portal.color,
      description: portal.description,
      layoutType: 'desktop',
      isDefault: Boolean(portal.isDefault),
      sort: Number(portal.sort) || 0,
      enabled: true,
      roles: [...portal.roles],
    };

    await api('latticePortals:save', { method: 'POST', values: portalValues });

    let allRoutes = unwrapList(await api('desktopRoutes:list?paginate=false&appends[]=uiLayouts'));
    let { byId, routes: layoutRoutes } = collectLayoutRoutes(allRoutes, layoutUid);

    let portalPagesCreated = 0;
    let portalPagesReused = 0;
    let portalBlocksSaved = 0;
    let portalBlocksReused = 0;

    const desiredGroupSortByTitle = new Map();
    for (const pg of portal.pages) {
      if (!desiredGroupSortByTitle.has(pg.groupTitle)) {
        const explicitGroupSort = Number(pg.groupSort);
        desiredGroupSortByTitle.set(
          pg.groupTitle,
          Number.isFinite(explicitGroupSort) && explicitGroupSort > 0
            ? explicitGroupSort
            : desiredGroupSortByTitle.size + 1,
        );
      }
    }

    const preparedPages = [];
    const pageKeyToSchemaPath = new Map();

    for (const page of portal.pages) {
      let pageRoute = findPortalPageRoute(layoutRoutes, byId, page);
      let tabSchemaUid = null;

      if (!pageRoute) {
        const mainCol = page.tableBlock?.collection;
        const mainLiveFields = await getLiveCollectionFields(mainCol);
        const defaultsCollections = {};
        const mainGroups = buildBlueprintFieldGroupsForPage(blueprint, page, mainLiveFields);
        if (mainGroups) {
          defaultsCollections[mainCol] = { fieldGroups: mainGroups };
        }
        // Cover all belongsTo target collections (1-hop) so generated association popups pass authoring validation
        const assocTargets = new Set();
        const customColDef = blueprint.collections.find((c) => c.collectionName === mainCol);
        for (const f of customColDef?.fields || []) {
          if (f.type === 'belongsTo' && f.target) assocTargets.add(f.target);
        }
        for (const f of mainLiveFields) {
          if ((f.type === 'belongsTo' || f.type === 'hasOne') && f.target) assocTargets.add(f.target);
        }
        for (const targetCol of assocTargets) {
          if (!targetCol || targetCol === mainCol) continue;
          const targetLiveFields = await getLiveCollectionFields(targetCol);
          const targetGroups = buildBlueprintFieldGroupsForCollection(blueprint, targetCol, {
            omitFormFields: page.omitFormFields || [],
            liveFields: targetLiveFields,
          });
          if (targetGroups) {
            defaultsCollections[targetCol] = { fieldGroups: targetGroups };
          }
        }
        const hasDefaults = Object.keys(defaultsCollections).length > 0;
        const tabsSpec = Array.isArray(page.tabs) && page.tabs.length > 0
          ? page.tabs
          : [{ title: page.title, blocks: [page.tableBlock] }];
        const enableTabs = tabsSpec.length > 1;
        const bpRes = await api('flowSurfaces:applyBlueprint', {
          method: 'POST',
          values: {
            version: '1',
            mode: 'create',
            navigation: {
              layoutUid,
              group: { title: page.groupTitle, icon: page.groupIcon },
              item: { title: page.title, icon: page.icon },
            },
            page: { title: page.title, displayTitle: true, enableTabs },
            tabs: tabsSpec,
            ...(hasDefaults ? { defaults: { collections: defaultsCollections } } : {}),
          },
        });
        tabSchemaUid = bpRes?.target?.tabSchemaUid || null;
        portalPagesCreated += 1;
        totalPagesCreated += 1;

        allRoutes = unwrapList(await api('desktopRoutes:list?paginate=false&appends[]=uiLayouts'));
        ({ byId, routes: layoutRoutes } = collectLayoutRoutes(allRoutes, layoutUid));
        const createdRouteId = bpRes?.target?.routeId ?? bpRes?.surface?.tree?.props?.routeId ?? null;
        pageRoute = findPortalPageRoute(layoutRoutes, byId, page)
          || (createdRouteId != null ? allRoutes.find((r) => String(r?.id) === String(createdRouteId)) : null);
      } else {
        portalPagesReused += 1;
        totalPagesReused += 1;
      }

      if (pageRoute) {
        const desiredSort = Number(page.sort) || (page.isCockpit ? 1 : 10);
        if (Number(pageRoute.sort) !== desiredSort) {
          await api(`desktopRoutes:update?filterByTk=${encodeURIComponent(pageRoute.id)}`, {
            method: 'POST',
            values: { sort: desiredSort },
          });
          pageRoute.sort = desiredSort;
        }
        if (pageRoute.parentId != null) {
          const parentGroup = byId.get(String(pageRoute.parentId));
          const desiredGroupSort = desiredGroupSortByTitle.get(page.groupTitle) ?? (page.isCockpit ? 1 : 10);
          if (parentGroup && parentGroup.type === 'group' && Number(parentGroup.sort) !== desiredGroupSort) {
            await api(`desktopRoutes:update?filterByTk=${encodeURIComponent(parentGroup.id)}`, {
              method: 'POST',
              values: { sort: desiredGroupSort },
            });
            parentGroup.sort = desiredGroupSort;
          }
        }
        const tabRoutesRaw = (layoutRoutes.length ? layoutRoutes : allRoutes)
          .filter((r) => String(r?.parentId) === String(pageRoute.id) && r?.type === 'tabs');
        const effectiveTabRoutes = (tabRoutesRaw.length
          ? tabRoutesRaw
          : allRoutes.filter((r) => String(r?.parentId) === String(pageRoute.id) && r?.type === 'tabs'));
        const desiredTabOrder = Array.isArray(page.tabs)
          ? new Map(page.tabs.map((t, idx) => [String(t?.title || '').trim(), idx]))
          : null;
        const tabRoutes = [...effectiveTabRoutes].sort((a, b) => {
          if (desiredTabOrder) {
            const ia = desiredTabOrder.has(String(a?.title || '').trim()) ? desiredTabOrder.get(String(a?.title || '').trim()) : 999;
            const ib = desiredTabOrder.has(String(b?.title || '').trim()) ? desiredTabOrder.get(String(b?.title || '').trim()) : 999;
            if (ia !== ib) return ia - ib;
          }
          return (Number(a?.sort ?? 0) - Number(b?.sort ?? 0)) || (Number(a?.id ?? 0) - Number(b?.id ?? 0));
        });
        for (let tIdx = 0; tIdx < tabRoutes.length; tIdx += 1) {
          const tr = tabRoutes[tIdx];
          const desiredTabSort = tIdx + 1;
          if (Number(tr?.sort) !== desiredTabSort) {
            await api(`desktopRoutes:update?filterByTk=${encodeURIComponent(tr.id)}`, {
              method: 'POST',
              values: { sort: desiredTabSort },
            });
            tr.sort = desiredTabSort;
          }
        }
        if (!tabSchemaUid) {
          tabSchemaUid = tabRoutes[0]?.schemaUid || null;
        }
        if (pageRoute.schemaUid) {
          pageKeyToSchemaPath.set(`/p/${portal.slug}/${page.key}`, `/p/${portal.slug}/${pageRoute.schemaUid}`);
        }
      }

      preparedPages.push({ page, tabSchemaUid });
    }

    for (const { page, tabSchemaUid } of preparedPages) {
      const attachRes = await attachDxosBlocksToPage(api, portal.slug, page, tabSchemaUid, pageKeyToSchemaPath);
      portalBlocksSaved += attachRes.blocksSaved;
      portalBlocksReused += attachRes.blocksReused;
      totalDxosBlocksSaved += attachRes.blocksSaved;
      totalDxosBlocksReused += attachRes.blocksReused;
    }

    // Re-sync portal metadata & linked routes via latticePortals:save
    await api('latticePortals:save', { method: 'POST', values: portalValues });

    // Explicitly grant EVERY group + page + tab route ID to every authorized portal role
    allRoutes = unwrapList(await api('desktopRoutes:list?paginate=false&appends[]=uiLayouts'));
    ({ routes: layoutRoutes } = collectLayoutRoutes(allRoutes, layoutUid));
    for (const grp of layoutRoutes.filter((r) => r?.type === 'group')) {
      const desiredGroupSort = desiredGroupSortByTitle.get(grp.title);
      if (desiredGroupSort != null && Number(grp.sort) !== desiredGroupSort) {
        await api(`desktopRoutes:update?filterByTk=${encodeURIComponent(grp.id)}`, {
          method: 'POST',
          values: { sort: desiredGroupSort },
        });
        grp.sort = desiredGroupSort;
      }
    }
    const portalRouteIds = [...new Set(layoutRoutes.map((r) => r?.id).filter((id) => id != null))];

    let portalRouteGrantsAdded = 0;
    if (portalRouteIds.length > 0) {
      for (const roleName of portal.roles) {
        const existingSet = await getRoleRouteIds(roleName);
        const missingIds = portalRouteIds.filter((id) => !existingSet.has(String(id)));
        if (missingIds.length > 0) {
          await api(`roles/${encodeURIComponent(roleName)}/desktopRoutes:add`, {
            method: 'POST',
            values: { tk: missingIds },
          });
          missingIds.forEach((id) => existingSet.add(String(id)));
          portalRouteGrantsAdded += missingIds.length;
          totalRouteGrantsAdded += missingIds.length;
        }
      }
    }

    portalSummaries.push({
      slug: portal.slug,
      layoutUid,
      title: portal.title,
      rolesCount: portal.roles.length,
      pagesTotal: portal.pages.length,
      pagesCreated: portalPagesCreated,
      pagesReused: portalPagesReused,
      dxosBlocksSaved: portalBlocksSaved,
      dxosBlocksReused: portalBlocksReused,
      routeIdsGranted: portalRouteIds.length,
      routeGrantsAdded: portalRouteGrantsAdded,
    });
  }

  const postRoutes = unwrapList(await api('desktopRoutes:list?paginate=false&appends[]=uiLayouts').catch(() => []));
  const flowModelHardening = await hardenPortalFlowModels(api, blueprint, postRoutes);

  return {
    switcher,
    aiPreflight,
    replaceDemoPortals,
    rebuildPortals,
    rebuiltRoutesDeleted: totalRebuiltRoutesDeleted,
    rebuiltFlowModelsDeleted: totalRebuiltFlowModelsDeleted,
    rebuiltPopupTemplatesDeleted: purgedPopupTemplates.templatesDeleted,
    readOnlyActionsRemoved: flowModelHardening.readOnlyActionsRemoved,
    relationFieldsRemoved: flowModelHardening.relationFieldsRemoved,
    associationPopupsDisabled: flowModelHardening.associationPopupsDisabled,
    disabledDemoPortals,
    portalsTotal: blueprint.portals.length,
    totalPagesCreated,
    totalPagesReused,
    totalDxosBlocksSaved,
    totalDxosBlocksReused,
    totalRouteGrantsAdded,
    portals: portalSummaries,
  };
}

// ── Top-Level Orchestrator ─────────────────────────────────────────────────

export async function provisionCuulongCore(options, { api: injectedApi = null, fetchImpl = fetch } = {}) {
  const safeOrigin = assertLoopbackOrigin(options.origin || DEFAULT_ORIGIN);
  const only = Array.isArray(options.only) && options.only.length ? options.only : [...ALL_PHASES];
  const replaceDemoPortals = options.replaceDemoPortals !== false;
  const rebuildPortals = Boolean(options.rebuildPortals);
  const dryRun = Boolean(options.dryRun);
  const adminEmail = options.adminEmail || 'admin@nocobase.com';

  const blueprint = options.blueprint || await loadBlueprint(options.blueprintPath);
  const blueprintStats = validateBlueprint(blueprint);

  if (dryRun) {
    return {
      result: 'DRY_RUN',
      dryRun: true,
      origin: safeOrigin,
      only,
      replaceDemoPortals,
      rebuildPortals,
      planned: {
        ...blueprintStats,
        legacyDemoPortalsToDisable: replaceDemoPortals ? [...(blueprint.legacyDemoPortalSlugs || [])] : [],
        adminRootPreserved: adminEmail,
      },
    };
  }

  const api = injectedApi || await createProvisionClient(
    {
      origin: safeOrigin,
      token: options.token || '',
      adminEmail,
      adminPassword: options.adminPassword || '',
    },
    fetchImpl,
  );

  // Preserve root default role for admin@nocobase.com before and after provisioning
  const rootBefore = await ensureAdminRootDefaultRole(api, adminEmail);

  const phases = {};
  if (only.includes('tenants')) {
    phases.tenants = await provisionTenants(api, blueprint);
  }
  if (only.includes('schema')) {
    phases.schema = await provisionSchema(api, blueprint);
  }
  if (only.includes('rbac')) {
    phases.rbac = await provisionRbac(api, blueprint);
  }
  if (only.includes('portals')) {
    phases.portals = await provisionPortals(api, blueprint, { replaceDemoPortals, rebuildPortals });
  }

  const rootAfter = await ensureAdminRootDefaultRole(api, adminEmail);

  return {
    result: 'PASS',
    dryRun: false,
    origin: safeOrigin,
    only,
    replaceDemoPortals,
    rebuildPortals,
    adminRoot: {
      before: rootBefore,
      after: rootAfter,
    },
    phases,
  };
}

function printHelp() {
  console.log(`Usage: node scripts/provision-cuulong-core.mjs [options]

Provision Mekong AquaAgro Group (Part A Track 1 / Mega Enterprise OS):
  2 RLS tenants x 8 departments, 34 latticeCustom* collections (strict topological FK + PG FORCE RLS),
  18 ldx_* roles & granular RBAC matrix, and 12 Enterprise Portals (184 interactive pages with multi-block Cockpits).

Options:
  --origin=http://127.0.0.1:13000    Loopback NocoBase origin (localhost / 127.0.0.1 only)
  --admin-email=admin@nocobase.com   Root admin email
  --admin-password=...               Root admin password (or env NOCOBASE_ADMIN_PASSWORD)
  --token=...                        Pre-authenticated root bearer token
  --replace-demo-portals=true|false  Disable legacy demo portals (default: true; admin-layout-model untouched)
  --rebuild-portals[=true|false]     Cleanly rebuild routes & flowModels under the 12 Cuu Long layouts
  --dry-run                          Validate blueprint and print planned operations without HTTP writes
  --only=tenants,schema,rbac,portals Comma-separated phases to execute
  --blueprint=<path>                 Override blueprint JSON path
  --help, -h                         Show this help message
`);
}

async function main() {
  const args = parseProvisionArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }
  const report = await provisionCuulongCore(args);
  console.log(JSON.stringify(report, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err?.stack || err?.message || String(err));
    process.exitCode = 1;
  });
}
