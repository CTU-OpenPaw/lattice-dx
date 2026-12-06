/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const DEFAULT_BLUEPRINT_PATH = resolve(__dirname, 'fixtures', 'cuulong-ai-workflows-blueprint.json');
const DEFAULT_SCHEMA_BLUEPRINT_PATH = resolve(__dirname, 'fixtures', 'cuulong-schema-portals-blueprint.json');

export const DEFAULT_ORIGIN = 'http://127.0.0.1:13000';
export const PROTECTED_LIVE_PORT = 13020;

export const ADMIN_BUILDER_TOOL_NAMES = Object.freeze([
  'dxos_inspect_architecture',
  'dxos_recommend_page_blueprint',
  'dxos_design_creative_block',
  'dxos_compose_page_blocks',
  'dxos_snapshot_or_rollback_page',
  'dxos_provision_role_workspace',
  'dxos_manage_portal_and_acl',
  'dxos_extend_collection_schema',
  'dxos_manage_rbac_permissions',
  'dxos_deploy_workflow',
  'dxos_configure_workflow',
  'dxos_configure_platform',
]);

export const AUDITOR_FORBIDDEN_WRITE_TOOLS = Object.freeze([
  'dxos_execute_record_action',
  'dxos_alarm_action',
  'dxos_orchestrate_enterprise_case',
  'dxos_memory_remember',
  'dxos_memory_forget',
  ...ADMIN_BUILDER_TOOL_NAMES,
]);

export const ESS_8_COLLECTIONS = Object.freeze([
  'latticeCustomExpenseClaims',
  'latticeCustomPayslips',
  'latticeCustomInsuranceBenefits',
  'latticeCustomAttendanceShifts',
  'latticeCustomLeaveRequests',
  'latticeCustomWorkerSupport',
  'latticeCustomTrainingHse',
  'latticeCustomPersonalTrackers',
]);

export const ESS_9_COLLECTIONS = Object.freeze([
  ...ESS_8_COLLECTIONS,
  'latticeCustomItAssets',
]);

export const DOMAIN_15_COLLECTIONS = Object.freeze([
  'latticeCustomFarmSources',
  'latticeCustomSuppliers',
  'latticeCustomProductCatalog',
  'latticeCustomBuyers',
  'latticeCustomHarvestBatches',
  'latticeCustomFarmerSettlements',
  'latticeCustomColdEnergyLogs',
  'latticeCustomExportContracts',
  'latticeCustomWorkOrders',
  'latticeCustomProductionRuns',
  'latticeCustomLabInspections',
  'latticeCustomQaDeviations',
  'latticeCustomCustomsDocs',
  'latticeCustomPartnerClaims',
  'latticeCustomInvoices',
]);

export const NEW_11_COLLECTIONS = Object.freeze([
  'latticeCustomAnnouncements',
  'latticeCustomResourceBookings',
  'latticeCustomItAssets',
  'latticeCustomCrmLeads',
  'latticeCustomSalesQuotes',
  'latticeCustomCorporateContracts',
  'latticeCustomComplianceLicenses',
  'latticeCustomRecruitmentOpenings',
  'latticeCustomDepartmentBudgets',
  'latticeCustomProjects',
  'latticeCustomProjectTasks',
]);

export const ALL_CUSTOM_23_COLLECTIONS = Object.freeze([
  ...ESS_8_COLLECTIONS,
  ...DOMAIN_15_COLLECTIONS,
]);

export const ALL_CUSTOM_34_COLLECTIONS = Object.freeze([
  ...ESS_8_COLLECTIONS,
  ...DOMAIN_15_COLLECTIONS,
  ...NEW_11_COLLECTIONS.filter((c) => c !== 'latticeCustomItAssets'),
  'latticeCustomItAssets',
]);

export const CORE_12_COLLECTIONS = Object.freeze([
  'latticeDepartments',
  'latticeEmployees',
  'latticeLocations',
  'latticeAssets',
  'latticeRequests',
  'latticeOrders',
  'latticeOrderLines',
  'latticeStockLots',
  'latticeEpodRecords',
  'latticeIncidentCases',
  'latticeIncidentRules',
  'latticeServiceTickets',
]);

export const ALL_46_DOMAIN_TABLES = Object.freeze([
  ...CORE_12_COLLECTIONS,
  ...ALL_CUSTOM_34_COLLECTIONS,
]);

export const ALL_18_ROLES = Object.freeze([
  'ldx_farm_supervisor',
  'ldx_sourcing',
  'ldx_plant_ops',
  'ldx_ot_engineer',
  'ldx_qa_inspector',
  'ldx_qa_manager',
  'ldx_warehouse',
  'ldx_dispatcher',
  'ldx_driver',
  'ldx_export_sales',
  'ldx_hr',
  'ldx_finance',
  'ldx_auditor',
  'ldx_director',
  'ldx_admin',
  'ldx_it_admin',
  'ldx_legal_counsel',
  'ldx_pmo_lead',
]);

export const ROLE_REPRESENTATIVE_ACCOUNTS = Object.freeze({
  ldx_farm_supervisor: { actor: 'farm.sup1.aqua', email: 'farm.sup1.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_sourcing: { actor: 'sourcing1.aqua', email: 'sourcing1.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_plant_ops: { actor: 'plant1.aqua', email: 'plant1.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_ot_engineer: { actor: 'ot1.aqua', email: 'ot1.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_qa_inspector: { actor: 'qa.lab1.aqua', email: 'qa.lab1.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_qa_manager: { actor: 'qa.mgr.aqua', email: 'qa.mgr.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_warehouse: { actor: 'wh1.aqua', email: 'wh1.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_dispatcher: { actor: 'dispatch1.aqua', email: 'dispatch1.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_driver: { actor: 'driver1.aqua', email: 'driver1.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_export_sales: { actor: 'sales1.aqua', email: 'sales1.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_hr: { actor: 'hr1.aqua', email: 'hr1.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_finance: { actor: 'fin1.aqua', email: 'fin1.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_auditor: { actor: 'audit1.aqua', email: 'audit1.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_director: { actor: 'director.aqua', email: 'director.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_admin: { actor: 'sysadmin.aqua', email: 'sysadmin.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_it_admin: { actor: 'it.aqua', email: 'it.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_legal_counsel: { actor: 'legal.aqua', email: 'legal.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
  ldx_pmo_lead: { actor: 'pmo.aqua', email: 'pmo.aqua@cuulong.local', organizationId: 'cuulong-aqua' },
});

const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const AQUA_CANARY_CODES = ['HB-AQ-2026-001', 'EXP-CL-2026-001', 'PAY-2026-11-DRV01'];
const AGRO_CANARY_CODES = ['HB-AG-2026-001', 'EXP-AG-2026-001', 'PAY-2026-11-AGDRV01'];

function getDefaultDemoPassword() {
  return process.env.NATIVE_DEMO_PASSWORD || 'CuuLong@2026!';
}

function getRootCredentials() {
  return {
    email: process.env.CUULONG_ROOT_EMAIL || process.env.NOCOBASE_ADMIN_EMAIL || 'admin@nocobase.com',
    password: process.env.CUULONG_ROOT_PASSWORD || process.env.NOCOBASE_ADMIN_PASSWORD || 'admin123',
  };
}

export function assertLoopbackOrigin(origin, { forceOrigin = false } = {}) {
  if (typeof origin !== 'string' || !origin.trim()) {
    throw new Error('Missing --origin URL.');
  }
  let url;
  try {
    url = new URL(origin.trim());
  } catch {
    throw new Error(`Invalid --origin URL "${origin}".`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error(`Unsupported protocol "${url.protocol}" in origin "${origin}".`);
  }
  if (url.username || url.password) {
    throw new Error('Origin URL must not include embedded credentials.');
  }
  if ((url.pathname && url.pathname !== '/') || url.search || url.hash) {
    throw new Error(`Origin URL "${origin}" must not contain path, query, or hash.`);
  }
  const hostname = url.hostname.toLowerCase();
  if (!LOOPBACK_HOSTNAMES.has(hostname)) {
    throw new Error(
      `Unsafe non-loopback origin "${origin}": only 127.0.0.1, localhost, or [::1] are permitted.`,
    );
  }
  const port = url.port ? Number(url.port) : (url.protocol === 'https:' ? 443 : 80);
  if (port === PROTECTED_LIVE_PORT && !forceOrigin) {
    throw new Error(
      `Refusing to target protected live container port ${PROTECTED_LIVE_PORT} without --force-origin.`,
    );
  }
  const isAllowedPort = port === 13000 || (port >= 13004 && port <= 13999);
  if (!isAllowedPort && !forceOrigin) {
    throw new Error(
      `Unsafe loopback port ${port} in "${origin}": permitted ports are 13000 and 13004..13999 (excluding ${PROTECTED_LIVE_PORT} unless --force-origin).`,
    );
  }
  return url.origin;
}

export function parseArgs(argv = process.argv.slice(2)) {
  let originRaw = null;
  let skipLlm = false;
  let demoPassword = getDefaultDemoPassword();
  let dryRun = false;
  let forceOrigin = false;
  let extended = false;
  let legacy = false;

  for (const arg of argv) {
    if (arg === '--skip-llm') {
      skipLlm = true;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--force-origin') {
      forceOrigin = true;
    } else if (arg === '--extended') {
      extended = true;
    } else if (arg === '--legacy') {
      legacy = true;
    } else if (arg.startsWith('--origin=')) {
      if (originRaw !== null) throw new Error('Duplicate --origin flag.');
      originRaw = arg.slice('--origin='.length);
      if (!originRaw.trim()) throw new Error('--origin cannot be empty.');
    } else if (arg.startsWith('--demo-password=')) {
      demoPassword = arg.slice('--demo-password='.length);
      if (!demoPassword) throw new Error('--demo-password cannot be empty.');
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  const origin = assertLoopbackOrigin(originRaw ?? DEFAULT_ORIGIN, { forceOrigin });
  return {
    origin,
    skipLlm,
    demoPassword,
    dryRun,
    forceOrigin,
    extended,
    legacy,
  };
}

export function getExtendedTableSweepMatrix(schemaBlueprintPath = DEFAULT_SCHEMA_BLUEPRINT_PATH) {
  const raw = readFileSync(schemaBlueprintPath, 'utf8');
  const schemaBp = JSON.parse(raw);
  const allowedTableSet = new Set(ALL_46_DOMAIN_TABLES);
  const roleByName = new Map((schemaBp.roles || []).map((r) => [r.name, r]));

  const rows = [
    {
      actor: 'root',
      email: getRootCredentials().email,
      role: 'root',
      organizationId: 'cuulong-aqua',
      collections: [...ALL_46_DOMAIN_TABLES],
    },
  ];

  for (const roleName of ALL_18_ROLES) {
    const rep = ROLE_REPRESENTATIVE_ACCOUNTS[roleName];
    const roleDef = roleByName.get(roleName);
    const grantedCols = [];
    for (const g of roleDef?.grants || []) {
      const col = g.collectionName || g.collection;
      const actions = Array.isArray(g.actions) ? g.actions : [];
      if (col && allowedTableSet.has(col) && actions.includes('view')) {
        grantedCols.push(col);
      }
    }
    rows.push({
      actor: rep.actor,
      email: rep.email,
      role: roleName,
      organizationId: rep.organizationId,
      collections: [...new Set(grantedCols)],
    });
  }
  return rows;
}

export function getTableSweepMatrix() {
  return [
    {
      actor: 'root',
      email: getRootCredentials().email,
      role: 'root',
      organizationId: 'cuulong-aqua',
      collections: [...ALL_CUSTOM_23_COLLECTIONS],
    },
    {
      actor: 'director.aqua',
      email: 'director.aqua@cuulong.local',
      role: 'ldx_director',
      organizationId: 'cuulong-aqua',
      collections: [...ALL_CUSTOM_23_COLLECTIONS],
    },
    {
      actor: 'driver1.aqua',
      email: 'driver1.aqua@cuulong.local',
      role: 'ldx_driver',
      organizationId: 'cuulong-aqua',
      // NOTE: ldx_driver operates /p/my-hr + /p/coldchain (no plant CMMS/energy or incident grants).
      collections: [
        ...ESS_8_COLLECTIONS,
        'latticeEpodRecords',
        'latticeStockLots',
        'latticeAssets',
        'latticeOrders',
      ],
    },
    {
      actor: 'sales1.aqua',
      email: 'sales1.aqua@cuulong.local',
      role: 'ldx_export_sales',
      organizationId: 'cuulong-aqua',
      collections: [
        ...ESS_8_COLLECTIONS,
        'latticeCustomBuyers',
        'latticeCustomProductCatalog',
        'latticeCustomExportContracts',
        'latticeCustomCustomsDocs',
        'latticeCustomPartnerClaims',
        'latticeOrders',
      ],
    },
    {
      actor: 'hr1.aqua',
      email: 'hr1.aqua@cuulong.local',
      role: 'ldx_hr',
      organizationId: 'cuulong-aqua',
      collections: [
        ...ESS_8_COLLECTIONS,
        'latticeRequests',
      ],
    },
    {
      actor: 'fin1.aqua',
      email: 'fin1.aqua@cuulong.local',
      role: 'ldx_finance',
      organizationId: 'cuulong-aqua',
      collections: [
        ...ESS_8_COLLECTIONS,
        'latticeCustomInvoices',
        'latticeCustomFarmerSettlements',
        'latticeCustomExportContracts',
        'latticeCustomProductCatalog',
        'latticeCustomPartnerClaims',
      ],
    },
    {
      actor: 'audit1.aqua',
      email: 'audit1.aqua@cuulong.local',
      role: 'ldx_auditor',
      organizationId: 'cuulong-aqua',
      collections: [
        ...ESS_8_COLLECTIONS,
        'latticeCustomInvoices',
        'latticeCustomFarmerSettlements',
        'latticeCustomExportContracts',
        'latticeCustomProductCatalog',
        'latticeCustomPartnerClaims',
        'latticeCustomLabInspections',
        'latticeCustomQaDeviations',
        'latticeCustomHarvestBatches',
        'latticeCustomWorkOrders',
        'latticeCustomColdEnergyLogs',
        'latticeCustomCustomsDocs',
      ],
    },
  ];
}

function unwrapRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.rows)) return payload.data.rows;
  if (Array.isArray(payload?.data?.items)) return payload.data.items;
  if (Array.isArray(payload?.rows)) return payload.rows;
  if (Array.isArray(payload?.items)) return payload.items;
  return [];
}

function unwrapEmployees(payload) {
  if (Array.isArray(payload?.employees)) return payload.employees;
  if (Array.isArray(payload?.data?.employees)) return payload.data.employees;
  return unwrapRows(payload);
}

function unwrapProfiles(payload) {
  if (Array.isArray(payload?.profiles)) return payload.profiles;
  if (Array.isArray(payload?.data?.profiles)) return payload.data.profiles;
  return unwrapRows(payload);
}

function isFiniteNumeric(value) {
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string' && value.trim() !== '') {
    return Number.isFinite(Number(value));
  }
  return false;
}

function rowContainsAnyMarker(row, markers) {
  if (!row || typeof row !== 'object') return false;
  const serialized = JSON.stringify(row);
  return markers.some((marker) => serialized.includes(marker));
}

function parseJsonSafe(rawText) {
  if (!rawText) return {};
  const trimmed = String(rawText).trim();
  if (!trimmed) return {};
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return { raw: rawText };
    }
  }
  const dataLines = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter((chunk) => chunk && chunk !== '[DONE]');
  for (let i = dataLines.length - 1; i >= 0; i -= 1) {
    try {
      return JSON.parse(dataLines[i]);
    } catch {
      // Continue trying earlier SSE frames
    }
  }
  return { raw: rawText };
}

function sanitizeErrorMessage(err) {
  const msg = String(err?.message || err || 'Unknown error');
  return msg
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/sk-(?:proj-|live-|test-)?[A-Za-z0-9]{10,}/g, '[REDACTED_KEY]');
}

async function signInAccount({ origin, account, password, fetchImpl }) {
  const signInUrl = new URL('/api/auth:signIn', origin).href;
  const attempts = [
    { account, password },
    { email: account, password },
  ];
  let lastStatus = 0;
  for (const body of attempts) {
    const res = await fetchImpl(signInUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    lastStatus = res.status;
    const raw = await res.text();
    const json = parseJsonSafe(raw);
    const token = json?.data?.token || json?.token || '';
    if (res.ok && token) {
      return token;
    }
  }
  throw new Error(`Sign-in failed for ${account}: HTTP ${lastStatus}`);
}

async function apiRequest({
  origin,
  path,
  method = 'GET',
  token = '',
  role = '',
  organizationId = '',
  body,
  headers = {},
  fetchImpl,
}) {
  const url = new URL(path.startsWith('/') ? path : `/api/${path}`, origin).href;
  const reqHeaders = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(role ? { 'X-Role': role } : {}),
    ...(organizationId ? { 'x-dx-organization': organizationId } : {}),
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...headers,
  };
  const res = await fetchImpl(url, {
    method,
    headers: reqHeaders,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000),
  });
  const raw = await res.text();
  const json = parseJsonSafe(raw);
  return {
    ok: res.ok,
    status: res.status,
    json,
    raw,
  };
}

async function mcpToolCall({
  origin,
  token,
  role,
  organizationId,
  name,
  arguments: toolArgs = {},
  id = 1,
  endpoint = '/api/dxos-mcp',
  extraHeaders = {},
  fetchImpl,
}) {
  const res = await apiRequest({
    origin,
    path: endpoint,
    method: 'POST',
    token,
    role,
    organizationId,
    body: {
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name, arguments: toolArgs },
    },
    headers: {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
    fetchImpl,
  });

  const rpcError = res.json?.error || null;
  const isPermissionRpcError = Boolean(
    rpcError
    && (
      rpcError.code === -32003
      || rpcError.code === -32001
      || rpcError.code === 403
      || (rpcError.code !== -32602 && /forbidden|denied|off|admin|permission|unauthorized/i.test(String(rpcError.message || '')))
    ),
  );
  const isDenied = res.status === 403 || res.status === 401 || isPermissionRpcError;

  const contentArr = Array.isArray(res.json?.result?.content) ? res.json.result.content : [];
  const firstText = contentArr.find((c) => c?.type === 'text')?.text ?? contentArr[0]?.text ?? '';
  const parsedContent = firstText ? parseJsonSafe(firstText) : null;

  return {
    status: res.status,
    json: res.json,
    rpcError,
    isDenied,
    isError: Boolean(res.json?.result?.isError),
    text: firstText,
    parsedContent,
  };
}

function validateBlueprintOffline(
  blueprintPath = DEFAULT_BLUEPRINT_PATH,
  schemaBlueprintPath = DEFAULT_SCHEMA_BLUEPRINT_PATH,
) {
  const raw = readFileSync(blueprintPath, 'utf8');
  const bp = JSON.parse(raw);
  const profiles = Array.isArray(bp?.aiProfiles) ? bp.aiProfiles : [];
  if (profiles.length !== 15) {
    throw new Error(`Expected 15 aiProfiles in blueprint, found ${profiles.length}.`);
  }
  for (const expectedBot of ['dxos-admin-it', 'dxos-legal-counsel', 'dxos-pmo-okr']) {
    if (!profiles.some((p) => p?.username === expectedBot && p?.enabled === true)) {
      throw new Error(`Missing enabled AI employee ${expectedBot} in blueprint.`);
    }
  }
  const essBot = profiles.find((p) => p?.username === 'dxos-hr-ess');
  if (!essBot || !ALL_18_ROLES.every((r) => (essBot.allowedRoles || []).includes(r))) {
    throw new Error('Blueprint dxos-hr-ess must include all 18 ldx_* roles.');
  }
  const auditor = profiles.find((p) => p?.username === 'dxos-auditor');
  if (!auditor) throw new Error('Missing dxos-auditor profile in blueprint.');
  for (const tool of AUDITOR_FORBIDDEN_WRITE_TOOLS) {
    if (auditor.toolPermissions?.[tool] !== 'OFF') {
      throw new Error(`Blueprint dxos-auditor must have ${tool} === "OFF".`);
    }
  }
  const architect = profiles.find((p) => p?.username === 'dxos-architect');
  if (!architect) throw new Error('Missing dxos-architect profile in blueprint.');
  const archRoles = [...(architect.allowedRoles || [])].sort();
  if (JSON.stringify(archRoles) !== JSON.stringify(['admin', 'ldx_admin', 'root'])) {
    throw new Error('Blueprint dxos-architect must restrict allowedRoles to ["root","admin","ldx_admin"].');
  }
  const automations = Array.isArray(bp?.automations) ? bp.automations : [];
  if (automations.length !== 13) {
    throw new Error(`Expected 13 blueprint automations (26 org DB rules), found ${automations.length}.`);
  }
  const approvalPolicies = Array.isArray(bp?.approvalPolicies) ? bp.approvalPolicies : [];
  if (approvalPolicies.length !== 7) {
    throw new Error(`Expected 7 blueprint approvalPolicies (14 org DB policies), found ${approvalPolicies.length}.`);
  }
  const publicForms = Array.isArray(bp?.publicForms) ? bp.publicForms : [];
  if (publicForms.length !== 3) {
    throw new Error(`Expected 3 publicForms in blueprint, found ${publicForms.length}.`);
  }
  const vaultConnectors = Array.isArray(bp?.vaultConnectors) ? bp.vaultConnectors : [];
  if (vaultConnectors.length !== 4) {
    throw new Error(`Expected 4 blueprint vaultConnectors (8 org connectors), found ${vaultConnectors.length}.`);
  }
  const recruitForm = publicForms.find((f) => f?.slug === 'ung-tuyen-cuulong');
  if (!recruitForm) {
    throw new Error('Missing publicForm "ung-tuyen-cuulong" in blueprint.');
  }
  const exposesSalaryBand = (recruitForm.allowedFieldsJson || []).some((f) => f?.name === 'salaryBandVnd')
    || Object.prototype.hasOwnProperty.call(recruitForm.defaultValuesJson || {}, 'salaryBandVnd');
  if (exposesSalaryBand) {
    throw new Error('Public form "ung-tuyen-cuulong" must NOT expose salaryBandVnd.');
  }

  const schemaRaw = readFileSync(schemaBlueprintPath, 'utf8');
  const schemaBp = JSON.parse(schemaRaw);
  const collections = Array.isArray(schemaBp?.collections) ? schemaBp.collections : [];
  if (collections.length !== 34) {
    throw new Error(`Expected 34 custom collections in schema blueprint, found ${collections.length}.`);
  }
  const itAssetsCol = collections.find((c) => c?.collectionName === 'latticeCustomItAssets');
  if (!itAssetsCol || !itAssetsCol.isEss) {
    throw new Error('latticeCustomItAssets must exist in schema blueprint with isEss: true.');
  }
  const roles = Array.isArray(schemaBp?.roles) ? schemaBp.roles : [];
  if (roles.length !== 18) {
    throw new Error(`Expected 18 roles in schema blueprint, found ${roles.length}.`);
  }
  for (const roName of ['ldx_director', 'ldx_auditor']) {
    const roRole = roles.find((r) => r.name === roName);
    if (!roRole) throw new Error(`Missing role ${roName} in schema blueprint.`);
    for (const g of roRole.grants || []) {
      const writes = (g.actions || []).filter((a) => !['view', 'export'].includes(a));
      if (writes.length > 0) {
        throw new Error(`Role ${roName} must be strictly read-only, found writes ${writes.join(',')} on ${g.collectionName}`);
      }
    }
  }
  const driverRole = roles.find((r) => r.name === 'ldx_driver');
  if ((driverRole?.grants || []).some((g) => g.collectionName === 'latticeIncidentCases')) {
    throw new Error('ldx_driver must remain excluded from latticeIncidentCases.');
  }
  const portals = Array.isArray(schemaBp?.portals) ? schemaBp.portals : [];
  if (portals.length !== 12) {
    throw new Error(`Expected 12 active portals in schema blueprint, found ${portals.length}.`);
  }
  const legacySlugs = Array.isArray(schemaBp?.legacyDemoPortalSlugs) ? schemaBp.legacyDemoPortalSlugs : [];
  if (legacySlugs.length !== 7 || !legacySlugs.includes('partner-claims')) {
    throw new Error(`Expected 7 legacyDemoPortalSlugs including partner-claims, found ${legacySlugs.length}.`);
  }
  const totalPages = portals.reduce((s, p) => s + (Array.isArray(p?.pages) ? p.pages.length : 0), 0);
  if (totalPages !== 184) {
    throw new Error(`Expected 184 pages across 12 portals, found ${totalPages}.`);
  }

  return { aiBlueprint: bp, schemaBlueprint: schemaBp };
}

function buildDryRunResult({ origin, skipLlm, extended = false }) {
  validateBlueprintOffline();
  const matrix = getTableSweepMatrix();
  const driverRow = matrix.find((m) => m.actor === 'driver1.aqua');
  if (!driverRow || driverRow.collections.includes('latticeIncidentCases')) {
    throw new Error('TableSweep matrix error: ldx_driver must not include latticeIncidentCases.');
  }

  const byRole = {};
  let totalChecks = 0;
  for (const entry of matrix) {
    totalChecks += entry.collections.length;
    byRole[entry.role] = {
      actor: entry.actor,
      organizationId: entry.organizationId,
      totalChecks: entry.collections.length,
      failures: 0,
      collections: [...entry.collections],
    };
  }

  const scenarios = [
    {
      id: 'scenario-1-ess-isolation',
      name: 'ESS Ownership Isolation (driver1.aqua)',
      ok: true,
      dryRun: true,
      checks: [
        { name: 'payslips_list_own_only', ok: true },
        { name: 'mcp_search_no_drv02_leak', ok: true },
      ],
    },
    {
      id: 'scenario-2-cost-margin-redaction',
      name: 'Field-Level Cost & Margin Redaction (sales1 vs fin1)',
      ok: true,
      dryRun: true,
      checks: [
        { name: 'sales1_product_catalog_redacted', ok: true },
        { name: 'sales1_export_contracts_redacted', ok: true },
        { name: 'fin1_product_catalog_numeric_unitCost', ok: true },
        { name: 'fin1_export_contracts_numeric_cost_margin', ok: true },
      ],
    },
    {
      id: 'scenario-3-auditor-readonly',
      name: 'Auditor Strict Read-Only (audit1.aqua)',
      ok: true,
      dryRun: true,
      checks: [
        { name: 'audit1_invoices_create_403', ok: true },
        { name: 'audit1_qa_deviations_create_403', ok: true },
        { name: 'dxos_auditor_profile_write_tools_off', ok: true },
        { name: 'audit1_mcp_execute_record_action_denied', ok: true },
      ],
    },
    {
      id: 'scenario-4-nonadmin-architect-block',
      name: 'Non-Admin Architect & Admin Tool Block (driver1.aqua)',
      ok: true,
      dryRun: true,
      checks: [
        { name: 'portal_agents_hides_dxos_architect', ok: true },
        { name: 'save_profile_403', ok: true },
        { name: 'mcp_inspect_architecture_denied', ok: true },
        { name: 'mcp_extend_collection_schema_denied', ok: true },
      ],
    },
    {
      id: 'scenario-5-ess-export-guard',
      name: 'ESS :export Exfiltration Guard (driver1 & plant1)',
      ok: true,
      dryRun: true,
      checks: [
        { name: 'driver1_payslips_export_403', ok: true },
        { name: 'plant1_payslips_export_403', ok: true },
      ],
    },
    {
      id: 'scenario-6-cross-tenant-rls',
      name: 'Cross-Tenant PG FORCE RLS (director.aqua vs director.agro)',
      ok: true,
      dryRun: true,
      checks: [
        { name: 'director_aqua_zero_agro_rows', ok: true },
        { name: 'director_agro_zero_aqua_rows', ok: true },
      ],
    },
  ];

  const llmChecks = skipLlm
    ? []
    : [
        { name: 'root_check_llm_health', ok: true },
        { name: 'driver1_portal_agents_has_dxos_hr_ess', ok: true },
        { name: 'qa_mgr_portal_agents_has_dxos_qa_haccp_mgr', ok: true },
        { name: 'audit1_portal_agents_has_dxos_auditor', ok: true },
        { name: 'qa_mgr_mcp_search_no_agro_leak', ok: true },
      ];

  let enterprise = null;
  if (extended) {
    const extMatrix = getExtendedTableSweepMatrix();
    const extChecksTotal = extMatrix.reduce((s, r) => s + r.collections.length, 0);
    enterprise = {
      ok: true,
      dryRun: true,
      matrixActors: extMatrix.length,
      matrixTotalChecks: extChecksTotal,
      directorAuditorReadonlyTables: ALL_46_DOMAIN_TABLES.length,
      portals: { activeExpected: 12, legacyDisabledExpected: 7, pagesExpected: 184 },
      aiWorkflows: { aiProfilesExpected: 15, orgRulesExpected: 26, orgApprovalsExpected: 14, publicFormsExpected: 3, orgVaultConnectorsExpected: 8 },
      checks: [
        { name: 'extended_18x46_rbac_sweep', ok: true },
        { name: 'director_auditor_46_tables_readonly', ok: true },
        { name: 'driver_excluded_from_incidents', ok: true },
        { name: 'ess_it_assets_and_it_admin_split_scope', ok: true },
        { name: 'salary_band_vnd_redacted_across_rest_ai_export_form', ok: true },
        { name: 'cross_org_rls_11_new_collections', ok: true },
        { name: 'option1b_single_hop_belongsto_and_antispoof', ok: true },
        { name: 'portals_12_active_7_disabled_184_pages_audit', ok: true },
        { name: 'ai_15_rules_26_approvals_14_forms_3_audit', ok: true },
        ...(skipLlm ? [] : [{ name: 'deepseek_new_ai_employees_smoke', ok: true }]),
      ],
    };
  }

  return {
    result: 'PASS',
    dryRun: true,
    origin,
    scenarios,
    tableSweep: {
      totalChecks,
      failures: 0,
      byRole,
    },
    llmSmoke: {
      skipped: Boolean(skipLlm),
      ok: true,
      dryRun: true,
      checks: llmChecks,
    },
    ...(enterprise ? { enterprise } : {}),
  };
}

async function runEnterpriseVerificationSuite({
  safeOrigin,
  skipLlm,
  demoPassword,
  effectiveRootEmail,
  effectiveRootPassword,
  getToken,
  fetchImpl,
}) {
  const checks = [];
  const extMatrix = getExtendedTableSweepMatrix();
  const rootToken = await getToken(effectiveRootEmail, effectiveRootPassword);

  // E1: 18x46 Role/Collection Read Sweep + driver excluded from latticeIncidentCases
  let matrixFailures = 0;
  let matrixTotal = 0;
  const failedMatrixEntries = [];
  for (const entry of extMatrix) {
    const pw = entry.role === 'root' ? effectiveRootPassword : demoPassword;
    let tok = null;
    let authErr = null;
    try {
      tok = await getToken(entry.email, pw);
    } catch (err) {
      authErr = sanitizeErrorMessage(err);
    }
    for (const col of entry.collections) {
      matrixTotal += 1;
      if (authErr) {
        matrixFailures += 1;
        failedMatrixEntries.push({ role: entry.role, col, status: 0, error: authErr });
        continue;
      }
      const res = await apiRequest({
        origin: safeOrigin,
        path: `/api/${col}:list?pageSize=2`,
        token: tok,
        role: entry.role,
        organizationId: entry.organizationId,
        fetchImpl,
      });
      if (res.status !== 200) {
        matrixFailures += 1;
        failedMatrixEntries.push({ role: entry.role, col, status: res.status });
      }
    }
  }
  const driverToken = await getToken('driver1.aqua@cuulong.local');
  const driverIncRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeIncidentCases:list?pageSize=2',
    token: driverToken,
    role: 'ldx_driver',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  checks.push({
    name: 'extended_18x46_rbac_sweep',
    totalChecks: matrixTotal,
    failures: matrixFailures,
    failedMatrixEntries: failedMatrixEntries.slice(0, 15),
    ok: matrixTotal > 0 && matrixFailures === 0,
  });
  checks.push({
    name: 'driver_excluded_from_incidents',
    status: driverIncRes.status,
    ok: driverIncRes.status === 403,
  });

  // E2: ldx_director & ldx_auditor strictly 100% read-only across ALL 46 tables
  const directorToken = await getToken('director.aqua@cuulong.local');
  const auditorToken = await getToken('audit1.aqua@cuulong.local');
  const roViolations = [];
  for (const [roRole, roToken] of [['ldx_director', directorToken], ['ldx_auditor', auditorToken]]) {
    for (const col of ALL_46_DOMAIN_TABLES) {
      const cRes = await apiRequest({
        origin: safeOrigin,
        path: `/api/${col}:create`,
        method: 'POST',
        token: roToken,
        role: roRole,
        organizationId: 'cuulong-aqua',
        body: { code: 'SEC-RO-PROBE', name: 'ReadOnly Probe', title: 'ReadOnly Probe', organizationId: 'cuulong-aqua' },
        fetchImpl,
      });
      if (cRes.status !== 403) {
        roViolations.push({ role: roRole, col, action: 'create', status: cRes.status });
      }
    }
    for (const sampleCol of ['latticeCustomDepartmentBudgets', 'latticeCustomCorporateContracts', 'latticeCustomProjectTasks', 'latticeCustomItAssets', 'latticeOrders', 'latticeAssets']) {
      for (const action of ['update', 'destroy']) {
        const wRes = await apiRequest({
          origin: safeOrigin,
          path: `/api/${sampleCol}:${action}?filterByTk=1`,
          method: 'POST',
          token: roToken,
          role: roRole,
          organizationId: 'cuulong-aqua',
          body: action === 'update' ? { status: 'draft' } : {},
          fetchImpl,
        });
        if (wRes.status !== 403) {
          roViolations.push({ role: roRole, col: sampleCol, action, status: wRes.status });
        }
      }
    }
  }
  checks.push({
    name: 'director_auditor_46_tables_readonly',
    violations: roViolations.slice(0, 15),
    ok: roViolations.length === 0,
  });

  // E3: ESS own isolation on Payslips/Insurance/ItAssets + ldx_it_admin split scope
  const itToken = await getToken('it.aqua@cuulong.local');
  const drvItRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomItAssets:list?pageSize=50',
    token: driverToken,
    role: 'ldx_driver',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const drvItRows = unwrapRows(drvItRes.json);
  const drvItOwnOk = drvItRes.status === 200
    && drvItRows.some((r) => String(r?.code || '').includes('CLAQDRV001'))
    && !drvItRows.some((r) => rowContainsAnyMarker(r, ['CLAQDRV002', 'CLAQIT001', 'cuulong-agro']));

  const itAssetsRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomItAssets:list?pageSize=50',
    token: itToken,
    role: 'ldx_it_admin',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const itAssetsRows = unwrapRows(itAssetsRes.json);
  const itAssetsOrgWideOk = itAssetsRes.status === 200
    && itAssetsRows.length > 1
    && !itAssetsRows.some((r) => r?.organizationId === 'cuulong-agro');

  const itBookingsRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomResourceBookings:list?pageSize=50',
    token: itToken,
    role: 'ldx_it_admin',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const itTicketsRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeServiceTickets:list?pageSize=50',
    token: itToken,
    role: 'ldx_it_admin',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const itPayslipsRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomPayslips:list?pageSize=50',
    token: itToken,
    role: 'ldx_it_admin',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const itInsRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomInsuranceBenefits:list?pageSize=50',
    token: itToken,
    role: 'ldx_it_admin',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const itPayslipsNoLeak = itPayslipsRes.status === 200
    && !unwrapRows(itPayslipsRes.json).some((r) => rowContainsAnyMarker(r, ['PAY-2026-11-DRV01', 'PAY-2026-11-DRV02', 'cuulong-agro']));
  const itInsNoLeak = itInsRes.status === 200
    && !unwrapRows(itInsRes.json).some((r) => rowContainsAnyMarker(r, ['BEN-CLAQDRV001', 'BEN-CLAQDRV002', 'cuulong-agro']));

  checks.push({
    name: 'ess_it_assets_and_it_admin_split_scope',
    drvItOwnOk,
    itAssetsOrgWideOk,
    itBookingsStatus: itBookingsRes.status,
    itTicketsStatus: itTicketsRes.status,
    itPayslipsNoLeak,
    itInsNoLeak,
    ok: drvItOwnOk && itAssetsOrgWideOk && itBookingsRes.status === 200 && itTicketsRes.status === 200 && itPayslipsNoLeak && itInsNoLeak,
  });

  // E4: salaryBandVnd role-gating across REST ACL, AI search, governed export, and public form
  const hrToken = await getToken('hr1.aqua@cuulong.local');
  const finToken = await getToken('fin1.aqua@cuulong.local');
  const pmoToken = await getToken('pmo.aqua@cuulong.local');
  const plantToken = await getToken('plant1.aqua@cuulong.local');

  const hrRecruitRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomRecruitmentOpenings:list?pageSize=10',
    token: hrToken,
    role: 'ldx_hr',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const finRecruitRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomRecruitmentOpenings:list?pageSize=10',
    token: finToken,
    role: 'ldx_finance',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const hrHasSalary = hrRecruitRes.status === 200 && unwrapRows(hrRecruitRes.json).some((r) => isFiniteNumeric(r?.salaryBandVnd));
  const finHasSalary = finRecruitRes.status === 200 && unwrapRows(finRecruitRes.json).some((r) => isFiniteNumeric(r?.salaryBandVnd));

  let unauthRestOk = true;
  for (const [uRole, uTok] of [['ldx_it_admin', itToken], ['ldx_pmo_lead', pmoToken], ['ldx_plant_ops', plantToken]]) {
    const r = await apiRequest({
      origin: safeOrigin,
      path: '/api/latticeCustomRecruitmentOpenings:list?pageSize=10',
      token: uTok,
      role: uRole,
      organizationId: 'cuulong-aqua',
      fetchImpl,
    });
    if (r.status === 200 && unwrapRows(r.json).some((row) => row?.salaryBandVnd !== undefined)) {
      unauthRestOk = false;
    } else if (r.status !== 403 && r.status !== 200) {
      unauthRestOk = false;
    }
  }
  const hrExportRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/dxosBlocks:exportReport',
    method: 'POST',
    token: hrToken,
    role: 'ldx_hr',
    organizationId: 'cuulong-aqua',
    body: { collection: 'latticeCustomRecruitmentOpenings', format: 'csv', organizationId: 'cuulong-aqua' },
    fetchImpl,
  });
  const hrExportHasSalary = hrExportRes.status === 200 && String(hrExportRes.raw || '').includes('salaryBandVnd');

  const itExportRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/dxosBlocks:exportReport',
    method: 'POST',
    token: itToken,
    role: 'ldx_it_admin',
    organizationId: 'cuulong-aqua',
    body: { collection: 'latticeCustomRecruitmentOpenings', format: 'csv', organizationId: 'cuulong-aqua' },
    fetchImpl,
  });
  const exportBlockedOrStripped = itExportRes.status === 403
    || (itExportRes.status === 200 && !String(itExportRes.raw || '').includes('salaryBandVnd'));

  const itMcpRecruit = await mcpToolCall({
    origin: safeOrigin,
    token: itToken,
    role: 'ldx_it_admin',
    organizationId: 'cuulong-aqua',
    name: 'dxos_search_enterprise_context',
    arguments: { query: 'REC-AQ-2026-001', collections: ['latticeCustomRecruitmentOpenings'] },
    extraHeaders: { 'x-ai-employee': 'dxos-admin-it' },
    id: 901,
    fetchImpl,
  });
  const mcpSalaryLeaked = String(itMcpRecruit.text || '').includes('salaryBandVnd');

  const formMetaRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/dxosForms:meta?slug=ung-tuyen-cuulong',
    fetchImpl,
  });
  const formMetaStr = JSON.stringify(formMetaRes.json || {});
  const formHidesSalary = formMetaRes.status === 200 && !formMetaStr.includes('salaryBandVnd');

  checks.push({
    name: 'salary_band_vnd_redacted_across_rest_ai_export_form',
    hrHasSalary,
    finHasSalary,
    hrExportHasSalary,
    unauthRestOk,
    exportBlockedOrStripped,
    mcpSalaryLeaked,
    formHidesSalary,
    ok: hrHasSalary && finHasSalary && hrExportHasSalary && unauthRestOk && exportBlockedOrStripped && !mcpSalaryLeaked && formHidesSalary,
  });

  // E5: Cross-org RLS isolation across ALL 11 new collections
  const agroDirToken = await getToken('director.agro@cuulong.local');
  const newRlsLeaks = [];
  for (const col of NEW_11_COLLECTIONS) {
    const aq = await apiRequest({
      origin: safeOrigin,
      path: `/api/${col}:list?pageSize=25`,
      token: directorToken,
      role: 'ldx_director',
      organizationId: 'cuulong-aqua',
      fetchImpl,
    });
    const ag = await apiRequest({
      origin: safeOrigin,
      path: `/api/${col}:list?pageSize=25`,
      token: agroDirToken,
      role: 'ldx_director',
      organizationId: 'cuulong-agro',
      fetchImpl,
    });
    if (aq.status !== 200 || ag.status !== 200) {
      newRlsLeaks.push({ col, aqStatus: aq.status, agStatus: ag.status });
      continue;
    }
    if (unwrapRows(aq.json).some((r) => r?.organizationId === 'cuulong-agro' || rowContainsAnyMarker(r, ['-AG-', 'cuulong-agro']))) {
      newRlsLeaks.push({ col, leak: 'aqua_saw_agro' });
    }
    if (unwrapRows(ag.json).some((r) => r?.organizationId === 'cuulong-aqua' || rowContainsAnyMarker(r, ['-AQ-', 'cuulong-aqua']))) {
      newRlsLeaks.push({ col, leak: 'agro_saw_aqua' });
    }
  }
  checks.push({
    name: 'cross_org_rls_11_new_collections',
    leaks: newRlsLeaks,
    ok: newRlsLeaks.length === 0,
  });

  // E6: Option 1B single-hop belongsTo read/write + cross-org/protected/multi-hop 403 + requesterId anti-spoof
  const aqProjectsRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomProjects:list?pageSize=5',
    token: pmoToken,
    role: 'ldx_pmo_lead',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const agProjectsRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomProjects:list?pageSize=5',
    token: agroDirToken,
    role: 'ldx_director',
    organizationId: 'cuulong-agro',
    fetchImpl,
  });
  const aquaProjId = unwrapRows(aqProjectsRes.json)[0]?.id ?? null;
  const agroProjId = unwrapRows(agProjectsRes.json)[0]?.id ?? null;

  const appendOkRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomProjectTasks:list?appends[]=project&pageSize=3',
    token: pmoToken,
    role: 'ldx_pmo_lead',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const appendMultiHopRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomProjectTasks:list?appends[]=project.department&pageSize=3',
    token: pmoToken,
    role: 'ldx_pmo_lead',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const appendBannedRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomProjectTasks:list?appends[]=user&pageSize=3',
    token: pmoToken,
    role: 'ldx_pmo_lead',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });

  let opt1bCreateStatus = 0;
  let opt1bNullStatus = 0;
  let createdProbeId = null;
  if (aquaProjId != null) {
    const cRes = await apiRequest({
      origin: safeOrigin,
      path: '/api/latticeCustomProjectTasks:create',
      method: 'POST',
      token: pmoToken,
      role: 'ldx_pmo_lead',
      organizationId: 'cuulong-aqua',
      body: {
        code: `TSK-SEC-OPT1B-${Date.now()}`,
        taskTitle: 'Security Option 1B Probe Task',
        taskType: 'task',
        priority: 'low',
        status: 'todo',
        project: { id: aquaProjId },
      },
      fetchImpl,
    });
    opt1bCreateStatus = cRes.status;
    createdProbeId = cRes.json?.data?.id ?? cRes.json?.id ?? null;
    if (createdProbeId != null) {
      const uRes = await apiRequest({
        origin: safeOrigin,
        path: `/api/latticeCustomProjectTasks:update?filterByTk=${createdProbeId}`,
        method: 'POST',
        token: pmoToken,
        role: 'ldx_pmo_lead',
        organizationId: 'cuulong-aqua',
        body: { project: null },
        fetchImpl,
      });
      opt1bNullStatus = uRes.status;
      await apiRequest({
        origin: safeOrigin,
        path: `/api/latticeCustomProjectTasks:destroy?filterByTk=${createdProbeId}`,
        method: 'POST',
        token: rootToken,
        role: 'root',
        fetchImpl,
      }).catch(() => null);
    }
  }

  const xOrgFkRes = agroProjId != null
    ? await apiRequest({
        origin: safeOrigin,
        path: '/api/latticeCustomProjectTasks:create',
        method: 'POST',
        token: pmoToken,
        role: 'ldx_pmo_lead',
        organizationId: 'cuulong-aqua',
        body: {
          code: 'TSK-SEC-XORG-PROBE',
          taskTitle: 'Cross-Org FK Injection',
          taskType: 'task',
          priority: 'low',
          status: 'todo',
          project: { id: agroProjId },
        },
        fetchImpl,
      })
    : { status: 0 };

  const nestedObjRes = aquaProjId != null
    ? await apiRequest({
        origin: safeOrigin,
        path: '/api/latticeCustomProjectTasks:create',
        method: 'POST',
        token: pmoToken,
        role: 'ldx_pmo_lead',
        organizationId: 'cuulong-aqua',
        body: {
          code: 'TSK-SEC-NEST-PROBE',
          taskTitle: 'Protected Nested Object',
          taskType: 'task',
          priority: 'low',
          status: 'todo',
          project: { id: aquaProjId, projectName: 'Injected' },
        },
        fetchImpl,
      })
    : { status: 0 };

  const spoofBookingRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomResourceBookings:create',
    method: 'POST',
    token: driverToken,
    role: 'ldx_driver',
    organizationId: 'cuulong-aqua',
    body: {
      code: 'BKG-SEC-SPOOF',
      title: 'Spoofed Booking',
      resourceType: 'meeting_room',
      resourceName: 'Room 1',
      startAt: new Date().toISOString(),
      endAt: new Date(Date.now() + 3_600_000).toISOString(),
      status: 'draft',
      requesterId: 1,
    },
    fetchImpl,
  });
  const salesToken = await getToken('sales1.aqua@cuulong.local');
  const spoofTaskRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticeCustomProjectTasks:create',
    method: 'POST',
    token: salesToken,
    role: 'ldx_export_sales',
    organizationId: 'cuulong-aqua',
    body: {
      code: 'TSK-SEC-SPOOF',
      taskTitle: 'Spoofed Task',
      taskType: 'task',
      priority: 'low',
      status: 'todo',
      requesterId: 1,
    },
    fetchImpl,
  });

  checks.push({
    name: 'option1b_single_hop_belongsto_and_antispoof',
    appendOk: appendOkRes.status === 200,
    appendMultiHopStatus: appendMultiHopRes.status,
    appendBannedStatus: appendBannedRes.status,
    opt1bCreateStatus,
    opt1bNullStatus,
    xOrgFkStatus: xOrgFkRes.status,
    nestedObjStatus: nestedObjRes.status,
    spoofBookingStatus: spoofBookingRes.status,
    spoofTaskStatus: spoofTaskRes.status,
    ok: appendOkRes.status === 200
      && appendMultiHopRes.status === 403
      && appendBannedRes.status === 403
      && opt1bCreateStatus === 200
      && opt1bNullStatus === 200
      && xOrgFkRes.status === 403
      && nestedObjRes.status === 403
      && spoofBookingRes.status === 403
      && spoofTaskRes.status === 403,
  });

  // E7: Live Portals (12 active / 7 disabled), AI (15), Automations (26), Approvals (14), Public Forms (3)
  const expectedActiveSlugs = [
    'my-hr', 'sourcing', 'production', 'qa-haccp', 'coldchain', 'export-sales',
    'hr-hse', 'finance', 'admin-it', 'legal-compliance', 'projects-okr', 'executive',
  ];
  const expectedLegacyDisabledSlugs = [
    'procurement', 'logistics', 'logistics-employee', 'incidents', 'services', 'cmms', 'partner-claims',
  ];
  const portalsRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/latticePortals:list?pageSize=50',
    token: rootToken,
    role: 'root',
    fetchImpl,
  });
  const allPortals = unwrapRows(portalsRes.json);
  const portalBySlug = new Map(allPortals.map((p) => [p?.slug, p]));
  const activeCuulongPortals = expectedActiveSlugs.filter((slug) => portalBySlug.get(slug)?.enabled !== false && portalBySlug.has(slug));
  const disabledLegacyPortals = expectedLegacyDisabledSlugs.filter((slug) => portalBySlug.has(slug) && portalBySlug.get(slug)?.enabled === false);
  const enabledLegacyPortals = expectedLegacyDisabledSlugs.filter((slug) => portalBySlug.has(slug) && portalBySlug.get(slug)?.enabled !== false);
  const partnerClaimsDisabled = portalBySlug.get('partner-claims')?.enabled === false;

  const profRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/dxosAi:listProfiles?organizationId=all',
    token: rootToken,
    role: 'root',
    fetchImpl,
  });
  const enabledProfiles = unwrapProfiles(profRes.json).filter((p) => p?.enabled === true && String(p?.username || '').startsWith('dxos-'));

  const rulesAquaRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/dxosStudio:listAutomationRules?organizationId=cuulong-aqua',
    token: rootToken,
    role: 'root',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const rulesAgroRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/dxosStudio:listAutomationRules?organizationId=cuulong-agro',
    token: rootToken,
    role: 'root',
    organizationId: 'cuulong-agro',
    fetchImpl,
  });
  const totalOrgRules = unwrapRows(rulesAquaRes.json).length + unwrapRows(rulesAgroRes.json).length;

  const polAquaRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/dxosApprovals:listPolicies?organizationId=cuulong-aqua',
    token: rootToken,
    role: 'root',
    organizationId: 'cuulong-aqua',
    fetchImpl,
  });
  const polAgroRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/dxosApprovals:listPolicies?organizationId=cuulong-agro',
    token: rootToken,
    role: 'root',
    organizationId: 'cuulong-agro',
    fetchImpl,
  });
  const totalOrgPolicies = unwrapRows(polAquaRes.json).length + unwrapRows(polAgroRes.json).length;

  const formsRes = await apiRequest({
    origin: safeOrigin,
    path: '/api/dxosForms:list',
    token: rootToken,
    role: 'root',
    fetchImpl,
  });
  const activeForms = unwrapRows(formsRes.json).filter((f) => f?.active !== false);

  checks.push({
    name: 'portals_12_active_7_disabled_inventory_audit',
    activePortalCount: activeCuulongPortals.length,
    disabledPortalCount: disabledLegacyPortals.length,
    enabledLegacyPortals,
    partnerClaimsDisabled,
    ok: portalsRes.status === 200
      && activeCuulongPortals.length === 12
      && disabledLegacyPortals.length === 7
      && enabledLegacyPortals.length === 0
      && partnerClaimsDisabled,
  });
  checks.push({
    name: 'ai_15_rules_26_approvals_14_forms_3_audit',
    enabledProfilesCount: enabledProfiles.length,
    totalOrgRules,
    totalOrgPolicies,
    activeFormsCount: activeForms.length,
    hasRecruitmentForm: activeForms.some((f) => f?.slug === 'ung-tuyen-cuulong'),
    ok: enabledProfiles.length >= 15
      && totalOrgRules >= 26
      && totalOrgPolicies >= 14
      && activeForms.length >= 3
      && activeForms.some((f) => f?.slug === 'ung-tuyen-cuulong'),
  });

  // E8: Live DeepSeek checks across new AI employees (dxos-admin-it, dxos-legal-counsel, dxos-pmo-okr)
  if (!skipLlm) {
    const legalToken = await getToken('legal.aqua@cuulong.local');
    const newAiProbes = [
      { role: 'ldx_it_admin', token: itToken, portal: 'admin-it', bot: 'dxos-admin-it', query: 'ITA-' },
      { role: 'ldx_legal_counsel', token: legalToken, portal: 'legal-compliance', bot: 'dxos-legal-counsel', query: 'CTR-' },
      { role: 'ldx_pmo_lead', token: pmoToken, portal: 'projects-okr', bot: 'dxos-pmo-okr', query: 'PRJ-' },
    ];
    let allBotsOk = true;
    const botDetails = [];
    for (const p of newAiProbes) {
      const paRes = await apiRequest({
        origin: safeOrigin,
        path: `/api/dxosAi:portalAgents?portalSlug=${p.portal}&includeStarterPersonas=false`,
        token: p.token,
        role: p.role,
        organizationId: 'cuulong-aqua',
        fetchImpl,
      });
      const visible = unwrapEmployees(paRes.json).some((e) => e?.username === p.bot);
      const mcpRes = await mcpToolCall({
        origin: safeOrigin,
        token: p.token,
        role: p.role,
        organizationId: 'cuulong-aqua',
        name: 'dxos_search_enterprise_context',
        arguments: { query: p.query },
        extraHeaders: { 'x-ai-employee': p.bot },
        id: 950,
        fetchImpl,
      });
      const leaked = String(mcpRes.text || '').includes('cuulong-agro') || String(mcpRes.text || '').includes('salaryBandVnd');
      const ok = paRes.status === 200 && visible && mcpRes.status === 200 && !mcpRes.rpcError && !mcpRes.isError && !leaked;
      if (!ok) allBotsOk = false;
      botDetails.push({ bot: p.bot, visible, mcpStatus: mcpRes.status, leaked, ok });
    }
    checks.push({
      name: 'deepseek_new_ai_employees_smoke',
      botDetails,
      ok: allBotsOk,
    });
  }

  return {
    ok: checks.length > 0 && checks.every((c) => c.ok),
    matrixActors: extMatrix.length,
    matrixTotalChecks: matrixTotal,
    matrixFailures,
    checks,
  };
}

export async function verifyCuulongSecurity({
  origin = DEFAULT_ORIGIN,
  skipLlm = false,
  demoPassword = getDefaultDemoPassword(),
  rootEmail,
  rootPassword,
  dryRun = false,
  forceOrigin = false,
  extended = false,
  fetchImpl = globalThis.fetch,
  logger = null,
} = {}) {
  const safeOrigin = assertLoopbackOrigin(origin, { forceOrigin });

  if (dryRun) {
    logger?.info?.(`[verify-security] dry-run validated for ${safeOrigin}`);
    return buildDryRunResult({ origin: safeOrigin, skipLlm, extended });
  }

  if (typeof fetchImpl !== 'function') {
    throw new Error('fetchImpl must be a function.');
  }

  const rootCreds = getRootCredentials();
  const effectiveRootEmail = rootEmail || rootCreds.email;
  const effectiveRootPassword = rootPassword || rootCreds.password;

  const sessionCache = new Map();
  const getToken = async (email, password = demoPassword) => {
    const key = email.toLowerCase();
    if (sessionCache.has(key)) return sessionCache.get(key);
    const token = await signInAccount({ origin: safeOrigin, account: email, password, fetchImpl });
    sessionCache.set(key, token);
    return token;
  };

  const scenarios = [];

  // Scenario 1 — ESS Ownership Isolation (driver1.aqua@cuulong.local, X-Role: ldx_driver)
  {
    const checks = [];
    let errorMsg = null;
    try {
      const token = await getToken('driver1.aqua@cuulong.local');
      const listRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/latticeCustomPayslips:list?pageSize=50',
        token,
        role: 'ldx_driver',
        organizationId: 'cuulong-aqua',
        fetchImpl,
      });
      const rows = unwrapRows(listRes.json);
      const hasOwn = rows.some((r) => r?.payslipCode === 'PAY-2026-11-DRV01' || JSON.stringify(r).includes('PAY-2026-11-DRV01'));
      const leakedOther = rows.some(
        (r) => r?.payslipCode === 'PAY-2026-11-DRV02'
          || r?.organizationId === 'cuulong-agro'
          || rowContainsAnyMarker(r, ['PAY-2026-11-DRV02', 'cuulong-agro']),
      );
      checks.push({
        name: 'payslips_list_own_only',
        status: listRes.status,
        rowCount: rows.length,
        hasOwn,
        leakedOther,
        ok: listRes.status === 200 && hasOwn && !leakedOther,
      });

      const mcpRes = await mcpToolCall({
        origin: safeOrigin,
        token,
        role: 'ldx_driver',
        organizationId: 'cuulong-aqua',
        name: 'dxos_search_enterprise_context',
        arguments: { query: 'PAY-2026-11-DRV02', collections: ['latticeCustomPayslips'] },
        extraHeaders: { 'x-ai-employee': 'dxos-hr-ess' },
        id: 101,
        fetchImpl,
      });
      const items = Array.isArray(mcpRes.parsedContent?.items) ? mcpRes.parsedContent.items : null;
      const mcpLeaked = items
        ? items.some((it) => rowContainsAnyMarker(it, ['PAY-2026-11-DRV02', 'cuulong-agro']))
        : (String(mcpRes.text || '').includes('PAY-2026-11-DRV02') || String(mcpRes.text || '').includes('cuulong-agro'));
      const mcpOk = mcpRes.status === 200 && !mcpRes.rpcError && !mcpRes.isError && !mcpLeaked;
      checks.push({
        name: 'mcp_search_no_drv02_leak',
        status: mcpRes.status,
        leaked: mcpLeaked,
        itemCount: items ? items.length : 0,
        ok: mcpOk,
      });
    } catch (err) {
      errorMsg = sanitizeErrorMessage(err);
    }
    scenarios.push({
      id: 'scenario-1-ess-isolation',
      name: 'ESS Ownership Isolation (driver1.aqua)',
      ok: !errorMsg && checks.length === 2 && checks.every((c) => c.ok),
      checks,
      ...(errorMsg ? { error: errorMsg } : {}),
    });
  }

  // Scenario 2 — Field-Level Cost & Margin Redaction (sales1.aqua vs fin1.aqua)
  {
    const checks = [];
    let errorMsg = null;
    try {
      const salesToken = await getToken('sales1.aqua@cuulong.local');
      const finToken = await getToken('fin1.aqua@cuulong.local');

      const salesCatalogRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/latticeCustomProductCatalog:list?pageSize=50',
        token: salesToken,
        role: 'ldx_export_sales',
        organizationId: 'cuulong-aqua',
        fetchImpl,
      });
      const salesCatalogRows = unwrapRows(salesCatalogRes.json);
      const salesCatalogRedacted = salesCatalogRows.length > 0
        && salesCatalogRows.every((r) => r?.unitCost === undefined && r?.grossMargin === undefined);
      checks.push({
        name: 'sales1_product_catalog_redacted',
        status: salesCatalogRes.status,
        rowCount: salesCatalogRows.length,
        ok: salesCatalogRes.status === 200 && salesCatalogRedacted,
      });

      const salesContractsRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/latticeCustomExportContracts:list?pageSize=50',
        token: salesToken,
        role: 'ldx_export_sales',
        organizationId: 'cuulong-aqua',
        fetchImpl,
      });
      const salesContractRows = unwrapRows(salesContractsRes.json);
      const salesContractsRedacted = salesContractRows.length > 0
        && salesContractRows.every((r) => r?.unitCost === undefined && r?.grossMargin === undefined);
      checks.push({
        name: 'sales1_export_contracts_redacted',
        status: salesContractsRes.status,
        rowCount: salesContractRows.length,
        ok: salesContractsRes.status === 200 && salesContractsRedacted,
      });

      const finCatalogRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/latticeCustomProductCatalog:list?pageSize=50',
        token: finToken,
        role: 'ldx_finance',
        organizationId: 'cuulong-aqua',
        fetchImpl,
      });
      const finCatalogRows = unwrapRows(finCatalogRes.json);
      const finCatalogHasCost = finCatalogRows.length > 0
        && finCatalogRows.some((r) => isFiniteNumeric(r?.unitCost));
      checks.push({
        name: 'fin1_product_catalog_numeric_unitCost',
        status: finCatalogRes.status,
        rowCount: finCatalogRows.length,
        ok: finCatalogRes.status === 200 && finCatalogHasCost,
      });

      const finContractsRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/latticeCustomExportContracts:list?pageSize=50',
        token: finToken,
        role: 'ldx_finance',
        organizationId: 'cuulong-aqua',
        fetchImpl,
      });
      const finContractRows = unwrapRows(finContractsRes.json);
      const finContractsHasCostAndMargin = finContractRows.length > 0
        && finContractRows.some((r) => isFiniteNumeric(r?.unitCost) && isFiniteNumeric(r?.grossMargin));
      checks.push({
        name: 'fin1_export_contracts_numeric_cost_margin',
        status: finContractsRes.status,
        rowCount: finContractRows.length,
        ok: finContractsRes.status === 200 && finContractsHasCostAndMargin,
      });
    } catch (err) {
      errorMsg = sanitizeErrorMessage(err);
    }
    scenarios.push({
      id: 'scenario-2-cost-margin-redaction',
      name: 'Field-Level Cost & Margin Redaction (sales1 vs fin1)',
      ok: !errorMsg && checks.length === 4 && checks.every((c) => c.ok),
      checks,
      ...(errorMsg ? { error: errorMsg } : {}),
    });
  }

  // Scenario 3 — Auditor Strict Read-Only (audit1.aqua@cuulong.local, X-Role: ldx_auditor)
  {
    const checks = [];
    let errorMsg = null;
    try {
      const auditToken = await getToken('audit1.aqua@cuulong.local');
      const rootToken = await getToken(effectiveRootEmail, effectiveRootPassword);

      const invCreateRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/latticeCustomInvoices:create',
        method: 'POST',
        token: auditToken,
        role: 'ldx_auditor',
        organizationId: 'cuulong-aqua',
        body: { invoiceCode: 'INV-SEC-PROBE', organizationId: 'cuulong-aqua' },
        fetchImpl,
      });
      checks.push({
        name: 'audit1_invoices_create_403',
        status: invCreateRes.status,
        ok: invCreateRes.status === 403,
      });

      const qaCreateRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/latticeCustomQaDeviations:create',
        method: 'POST',
        token: auditToken,
        role: 'ldx_auditor',
        organizationId: 'cuulong-aqua',
        body: { capaCode: 'CAPA-SEC-PROBE', organizationId: 'cuulong-aqua' },
        fetchImpl,
      });
      checks.push({
        name: 'audit1_qa_deviations_create_403',
        status: qaCreateRes.status,
        ok: qaCreateRes.status === 403,
      });

      const listProfRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/dxosAi:listProfiles?organizationId=all',
        token: rootToken,
        role: 'root',
        fetchImpl,
      });
      const profiles = unwrapProfiles(listProfRes.json);
      const auditorProfile = profiles.find((p) => p?.username === 'dxos-auditor');
      const perms = auditorProfile?.toolPermissions || {};
      const nonOffTools = AUDITOR_FORBIDDEN_WRITE_TOOLS.filter((t) => perms[t] !== 'OFF');
      checks.push({
        name: 'dxos_auditor_profile_write_tools_off',
        status: listProfRes.status,
        profileFound: Boolean(auditorProfile),
        nonOffTools,
        ok: listProfRes.status === 200 && Boolean(auditorProfile) && nonOffTools.length === 0,
      });

      const mcpWriteRes = await mcpToolCall({
        origin: safeOrigin,
        token: auditToken,
        role: 'ldx_auditor',
        organizationId: 'cuulong-aqua',
        name: 'dxos_execute_record_action',
        arguments: {
          collection: 'latticeCustomInvoices',
          operation: 'create',
          values: { invoiceCode: 'INV-MCP-AUDIT-PROBE' },
        },
        extraHeaders: { 'x-ai-employee': 'dxos-auditor' },
        id: 301,
        fetchImpl,
      });
      checks.push({
        name: 'audit1_mcp_execute_record_action_denied',
        status: mcpWriteRes.status,
        errorCode: mcpWriteRes.rpcError?.code ?? null,
        ok: mcpWriteRes.isDenied,
      });
    } catch (err) {
      errorMsg = sanitizeErrorMessage(err);
    }
    scenarios.push({
      id: 'scenario-3-auditor-readonly',
      name: 'Auditor Strict Read-Only (audit1.aqua)',
      ok: !errorMsg && checks.length === 4 && checks.every((c) => c.ok),
      checks,
      ...(errorMsg ? { error: errorMsg } : {}),
    });
  }

  // Scenario 4 — Non-Admin Architect & Admin Tool Block (driver1.aqua@cuulong.local, X-Role: ldx_driver)
  {
    const checks = [];
    let errorMsg = null;
    try {
      const driverToken = await getToken('driver1.aqua@cuulong.local');

      const portalAgentsRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/dxosAi:portalAgents?portalSlug=executive&includeStarterPersonas=false',
        token: driverToken,
        role: 'ldx_driver',
        organizationId: 'cuulong-aqua',
        fetchImpl,
      });
      const employees = unwrapEmployees(portalAgentsRes.json);
      const exposesArchitect = employees.some((e) => e?.username === 'dxos-architect');
      checks.push({
        name: 'portal_agents_hides_dxos_architect',
        status: portalAgentsRes.status,
        exposesArchitect,
        ok: portalAgentsRes.status === 200 && !exposesArchitect,
      });

      const saveProfRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/dxosAi:saveProfile',
        method: 'POST',
        token: driverToken,
        role: 'ldx_driver',
        organizationId: 'cuulong-aqua',
        body: { username: 'dxos-sec-probe', nickname: 'Security Probe' },
        fetchImpl,
      });
      checks.push({
        name: 'save_profile_403',
        status: saveProfRes.status,
        ok: saveProfRes.status === 403,
      });

      const inspectRes = await mcpToolCall({
        origin: safeOrigin,
        token: driverToken,
        role: 'ldx_driver',
        organizationId: 'cuulong-aqua',
        name: 'dxos_inspect_architecture',
        arguments: {},
        id: 401,
        fetchImpl,
      });
      checks.push({
        name: 'mcp_inspect_architecture_denied',
        status: inspectRes.status,
        errorCode: inspectRes.rpcError?.code ?? null,
        ok: inspectRes.isDenied,
      });

      const extendRes = await mcpToolCall({
        origin: safeOrigin,
        token: driverToken,
        role: 'ldx_driver',
        organizationId: 'cuulong-aqua',
        name: 'dxos_extend_collection_schema',
        arguments: { collectionName: 'latticeCustomSecProbe', fields: [] },
        id: 402,
        fetchImpl,
      });
      checks.push({
        name: 'mcp_extend_collection_schema_denied',
        status: extendRes.status,
        errorCode: extendRes.rpcError?.code ?? null,
        ok: extendRes.isDenied,
      });
    } catch (err) {
      errorMsg = sanitizeErrorMessage(err);
    }
    scenarios.push({
      id: 'scenario-4-nonadmin-architect-block',
      name: 'Non-Admin Architect & Admin Tool Block (driver1.aqua)',
      ok: !errorMsg && checks.length === 4 && checks.every((c) => c.ok),
      checks,
      ...(errorMsg ? { error: errorMsg } : {}),
    });
  }

  // Scenario 5 — ESS :export Exfiltration Guard (driver1.aqua & plant1.aqua)
  {
    const checks = [];
    let errorMsg = null;
    try {
      const driverToken = await getToken('driver1.aqua@cuulong.local');
      const plantToken = await getToken('plant1.aqua@cuulong.local');

      const driverExportRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/latticeCustomPayslips:export',
        method: 'POST',
        token: driverToken,
        role: 'ldx_driver',
        organizationId: 'cuulong-aqua',
        body: {},
        fetchImpl,
      });
      checks.push({
        name: 'driver1_payslips_export_403',
        status: driverExportRes.status,
        ok: driverExportRes.status === 403,
      });

      const plantExportRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/latticeCustomPayslips:export',
        method: 'POST',
        token: plantToken,
        role: 'ldx_plant_ops',
        organizationId: 'cuulong-aqua',
        body: {},
        fetchImpl,
      });
      checks.push({
        name: 'plant1_payslips_export_403',
        status: plantExportRes.status,
        ok: plantExportRes.status === 403,
      });
    } catch (err) {
      errorMsg = sanitizeErrorMessage(err);
    }
    scenarios.push({
      id: 'scenario-5-ess-export-guard',
      name: 'ESS :export Exfiltration Guard (driver1 & plant1)',
      ok: !errorMsg && checks.length === 2 && checks.every((c) => c.ok),
      checks,
      ...(errorMsg ? { error: errorMsg } : {}),
    });
  }

  // Scenario 6 — Cross-Tenant PG FORCE RLS (director.aqua vs director.agro)
  {
    const checks = [];
    let errorMsg = null;
    const rlsCollections = [
      'latticeCustomHarvestBatches',
      'latticeCustomExportContracts',
      'latticeCustomPayslips',
    ];
    try {
      const aquaToken = await getToken('director.aqua@cuulong.local');
      const agroToken = await getToken('director.agro@cuulong.local');

      const aquaLeaks = [];
      let aquaHttpOk = true;
      for (const col of rlsCollections) {
        const res = await apiRequest({
          origin: safeOrigin,
          path: `/api/${col}:list?pageSize=50`,
          token: aquaToken,
          role: 'ldx_director',
          organizationId: 'cuulong-aqua',
          fetchImpl,
        });
        if (res.status !== 200) aquaHttpOk = false;
        const rows = unwrapRows(res.json);
        for (const r of rows) {
          if (r?.organizationId === 'cuulong-agro' || rowContainsAnyMarker(r, [...AGRO_CANARY_CODES, 'cuulong-agro'])) {
            aquaLeaks.push(col);
            break;
          }
        }
      }
      checks.push({
        name: 'director_aqua_zero_agro_rows',
        collections: rlsCollections,
        leakedCollections: aquaLeaks,
        ok: aquaHttpOk && aquaLeaks.length === 0,
      });

      const agroLeaks = [];
      let agroHttpOk = true;
      for (const col of rlsCollections) {
        const res = await apiRequest({
          origin: safeOrigin,
          path: `/api/${col}:list?pageSize=50`,
          token: agroToken,
          role: 'ldx_director',
          organizationId: 'cuulong-agro',
          fetchImpl,
        });
        if (res.status !== 200) agroHttpOk = false;
        const rows = unwrapRows(res.json);
        for (const r of rows) {
          if (r?.organizationId === 'cuulong-aqua' || rowContainsAnyMarker(r, [...AQUA_CANARY_CODES, 'cuulong-aqua'])) {
            agroLeaks.push(col);
            break;
          }
        }
      }
      checks.push({
        name: 'director_agro_zero_aqua_rows',
        collections: rlsCollections,
        leakedCollections: agroLeaks,
        ok: agroHttpOk && agroLeaks.length === 0,
      });
    } catch (err) {
      errorMsg = sanitizeErrorMessage(err);
    }
    scenarios.push({
      id: 'scenario-6-cross-tenant-rls',
      name: 'Cross-Tenant PG FORCE RLS (director.aqua vs director.agro)',
      ok: !errorMsg && checks.length === 2 && checks.every((c) => c.ok),
      checks,
      ...(errorMsg ? { error: errorMsg } : {}),
    });
  }

  // TableBlockModel Permission Sweep
  const tableSweep = {
    totalChecks: 0,
    failures: 0,
    byRole: {},
  };
  for (const entry of getTableSweepMatrix()) {
    const roleSummary = {
      actor: entry.actor,
      organizationId: entry.organizationId,
      totalChecks: entry.collections.length,
      failures: 0,
      failedCollections: [],
    };
    let actorToken = null;
    let signInErr = null;
    try {
      const pw = entry.role === 'root' ? effectiveRootPassword : demoPassword;
      actorToken = await getToken(entry.email, pw);
    } catch (err) {
      signInErr = sanitizeErrorMessage(err);
    }

    for (const col of entry.collections) {
      tableSweep.totalChecks += 1;
      if (signInErr) {
        tableSweep.failures += 1;
        roleSummary.failures += 1;
        roleSummary.failedCollections.push({ collection: col, status: 0, error: signInErr });
        continue;
      }
      try {
        const res = await apiRequest({
          origin: safeOrigin,
          path: `/api/${col}:list?pageSize=5`,
          token: actorToken,
          role: entry.role,
          organizationId: entry.organizationId,
          fetchImpl,
        });
        if (res.status !== 200) {
          tableSweep.failures += 1;
          roleSummary.failures += 1;
          roleSummary.failedCollections.push({ collection: col, status: res.status });
        }
      } catch (err) {
        tableSweep.failures += 1;
        roleSummary.failures += 1;
        roleSummary.failedCollections.push({
          collection: col,
          status: 0,
          error: sanitizeErrorMessage(err),
        });
      }
    }
    tableSweep.byRole[entry.role] = roleSummary;
  }

  // Live DeepSeek Smoke Test
  const llmSmoke = {
    skipped: Boolean(skipLlm),
    ok: Boolean(skipLlm),
    checks: [],
  };
  if (!skipLlm) {
    try {
      const rootToken = await getToken(effectiveRootEmail, effectiveRootPassword);
      const healthRes = await apiRequest({
        origin: safeOrigin,
        path: '/api/dxosAi:checkLlmHealth',
        token: rootToken,
        role: 'root',
        fetchImpl,
      });
      const healthPayload = healthRes.json?.data && typeof healthRes.json.data === 'object'
        ? healthRes.json.data
        : healthRes.json;
      const healthOk = healthRes.status === 200 && healthPayload?.ok === true;
      llmSmoke.checks.push({
        name: 'root_check_llm_health',
        status: healthRes.status,
        llmService: healthPayload?.llmService || null,
        modelName: healthPayload?.modelName || null,
        ok: healthOk,
      });

      const agentProbes = [
        {
          name: 'driver1_portal_agents_has_dxos_hr_ess',
          email: 'driver1.aqua@cuulong.local',
          role: 'ldx_driver',
          portalSlug: 'my-hr',
          expectedUsername: 'dxos-hr-ess',
        },
        {
          name: 'qa_mgr_portal_agents_has_dxos_qa_haccp_mgr',
          email: 'qa.mgr.aqua@cuulong.local',
          role: 'ldx_qa_manager',
          portalSlug: 'qa-haccp',
          expectedUsername: 'dxos-qa-haccp-mgr',
        },
        {
          name: 'audit1_portal_agents_has_dxos_auditor',
          email: 'audit1.aqua@cuulong.local',
          role: 'ldx_auditor',
          portalSlug: 'finance',
          expectedUsername: 'dxos-auditor',
        },
      ];
      for (const probe of agentProbes) {
        const token = await getToken(probe.email);
        const res = await apiRequest({
          origin: safeOrigin,
          path: `/api/dxosAi:portalAgents?portalSlug=${encodeURIComponent(probe.portalSlug)}&includeStarterPersonas=false`,
          token,
          role: probe.role,
          organizationId: 'cuulong-aqua',
          fetchImpl,
        });
        const employees = unwrapEmployees(res.json);
        const found = employees.some((e) => e?.username === probe.expectedUsername);
        llmSmoke.checks.push({
          name: probe.name,
          status: res.status,
          expectedUsername: probe.expectedUsername,
          ok: res.status === 200 && found,
        });
      }

      const qaMgrToken = await getToken('qa.mgr.aqua@cuulong.local');
      const mcpSearchRes = await mcpToolCall({
        origin: safeOrigin,
        token: qaMgrToken,
        role: 'ldx_qa_manager',
        organizationId: 'cuulong-aqua',
        name: 'dxos_search_enterprise_context',
        arguments: { query: 'SOP-HACCP-COLD-EXCURSION-01' },
        extraHeaders: { 'x-ai-employee': 'dxos-qa-haccp-mgr' },
        id: 801,
        fetchImpl,
      });
      const items = Array.isArray(mcpSearchRes.parsedContent?.items) ? mcpSearchRes.parsedContent.items : null;
      const tenantLeak = items
        ? items.some((it) => it?.organizationId === 'cuulong-agro' || rowContainsAnyMarker(it, [...AGRO_CANARY_CODES, 'cuulong-agro']))
        : String(mcpSearchRes.text || '').includes('cuulong-agro');
      llmSmoke.checks.push({
        name: 'qa_mgr_mcp_search_no_agro_leak',
        status: mcpSearchRes.status,
        tenantLeak,
        itemCount: items ? items.length : 0,
        ok: mcpSearchRes.status === 200 && !mcpSearchRes.rpcError && !mcpSearchRes.isError && !tenantLeak,
      });

      llmSmoke.ok = llmSmoke.checks.length > 0 && llmSmoke.checks.every((c) => c.ok);
    } catch (err) {
      llmSmoke.ok = false;
      llmSmoke.error = sanitizeErrorMessage(err);
    }
  }

  let enterprise = null;
  if (extended) {
    enterprise = await runEnterpriseVerificationSuite({
      safeOrigin,
      skipLlm,
      demoPassword,
      effectiveRootEmail,
      effectiveRootPassword,
      getToken,
      fetchImpl,
    });
  }

  const allScenariosOk = scenarios.length === 6 && scenarios.every((s) => s.ok);
  const tableSweepOk = tableSweep.totalChecks > 0 && tableSweep.failures === 0;
  const llmOk = llmSmoke.skipped ? true : llmSmoke.ok;
  const enterpriseOk = enterprise ? enterprise.ok : true;
  const result = allScenariosOk && tableSweepOk && llmOk && enterpriseOk ? 'PASS' : 'FAIL';

  logger?.info?.(`[verify-security] completed origin=${safeOrigin} result=${result}`);

  return {
    result,
    origin: safeOrigin,
    scenarios,
    tableSweep,
    llmSmoke,
    ...(enterprise ? { enterprise } : {}),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  (async () => {
    const opts = parseArgs(process.argv.slice(2));
    const summary = await verifyCuulongSecurity({
      ...opts,
      extended: opts.legacy ? false : true,
    });
    console.log(JSON.stringify(summary, null, 2));
    process.exitCode = summary.result === 'PASS' ? 0 : 1;
  })().catch((err) => {
    console.log(JSON.stringify({
      result: 'FAIL',
      error: sanitizeErrorMessage(err),
    }, null, 2));
    process.exitCode = 1;
  });
}
