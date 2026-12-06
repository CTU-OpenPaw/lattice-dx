/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BANNED_TECH_RE } from './generate-sbom.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export const DEFAULT_BLUEPRINT_PATH = resolve(__dirname, 'fixtures', 'cuulong-ai-workflows-blueprint.json');
export const DEFAULT_ORIGIN = 'http://127.0.0.1:13000';
export const DEFAULT_ORGS = Object.freeze(['cuulong-aqua', 'cuulong-agro']);
export const VALID_ONLY_SECTIONS = Object.freeze([
  'ai',
  'workflows',
  'dmn',
  'approvals',
  'forms',
  'sla',
  'broker',
  'vault',
]);

const SECRET_TOKEN_RE = /(?:^|[^A-Za-z0-9_-])(sk-(?:proj-|live-|test-)?[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,})|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const INTERNAL_MCP_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1', 'host.docker.internal', 'nocobase']);
const ORG_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const USERNAME_RE = /^[a-z0-9][a-z0-9_-]{1,62}$/;
const RULE_KEY_RE = /^[a-z0-9][a-z0-9_-]{1,62}$/;
const DMN_TABLE_KEY_RE = /^[a-zA-Z0-9_-]{2,80}$/;
const APPROVAL_POLICY_KEY_RE = /^[a-z0-9][a-z0-9_-]{1,62}$/;
const COLLECTION_NAME_RE = /^lattice[A-Z][A-Za-z0-9]{1,64}$/;
const CUSTOM_COLLECTION_RE = /^latticeCustom[A-Z][A-Za-z0-9]{1,40}$/;
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/;
const SUB_KEY_RE = /^[a-zA-Z0-9_.-]{1,64}$/;
const CONNECTOR_KEY_RE = /^[a-z0-9](?:[a-z0-9_-]{0,62}[a-z0-9])?$/;
const CRON_FIELD_RE = /^[0-9*,\/-]+$/;

const ADMIN_BUILDER_TOOL_NAMES = Object.freeze([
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

const OPERATIONAL_TOOL_NAMES = Object.freeze([
  'dxos_search_enterprise_context',
  'dxos_execute_record_action',
  'dxos_my_workflow_tasks',
  'dxos_orchestrate_enterprise_case',
  'dxos_graph_impact_analysis',
  'dxos_alarm_action',
  'dxos_export_report',
]);

const MEMORY_TOOL_NAMES = Object.freeze([
  'dxos_memory_remember',
  'dxos_memory_recall',
  'dxos_memory_forget',
]);

const SKILL_TOOL_NAMES = Object.freeze(['dxos_get_playbook']);

const ALL_VALID_AI_TOOLS = new Set([
  ...ADMIN_BUILDER_TOOL_NAMES,
  ...OPERATIONAL_TOOL_NAMES,
  ...MEMORY_TOOL_NAMES,
  ...SKILL_TOOL_NAMES,
]);

const VALID_TOOL_MODES = new Set(['ALLOW', 'ASK', 'OFF']);
const ADMIN_BUILDER_ROLES_SET = new Set(['root', 'admin', 'ldx_admin']);
const BUILTIN_NOCOBASE_BOTS = new Set(['atlas', 'dara', 'dex', 'ellis', 'lexi', 'nathan', 'vera', 'viz']);

const DMN_HIT_POLICIES = new Set(['FIRST', 'UNIQUE', 'COLLECT', 'PRIORITY']);
const DMN_ALLOWED_OPERATORS = new Set([
  'eq', '==', '===',
  'neq', '!=', '!==',
  'gt', '>',
  'gte', '>=',
  'lt', '<',
  'lte', '<=',
  'between',
  'in',
  'not_in',
  'contains',
  'any', '*',
]);

const FLOW_NODE_PORTS = Object.freeze({
  'trigger.event': { inputs: [], outputs: ['main'] },
  'trigger.record': { inputs: [], outputs: ['main'] },
  'trigger.schedule': { inputs: [], outputs: ['main'] },
  'trigger.webhook': { inputs: [], outputs: ['main'] },
  'trigger.manual': { inputs: [], outputs: ['main'] },
  'control.if': { inputs: ['in'], outputs: ['true', 'false', 'error'] },
  'control.switch': { inputs: ['in'], outputs: ['case_0', 'case_1', 'case_2', 'default', 'error'] },
  'control.parallel': { inputs: ['in'], outputs: ['main', 'error'] },
  'control.merge': { inputs: ['in'], outputs: ['main', 'error'] },
  'control.loop': { inputs: ['in'], outputs: ['item', 'done', 'error'] },
  'control.delay': { inputs: ['in'], outputs: ['main', 'error'] },
  'control.approval': { inputs: ['in'], outputs: ['approved', 'rejected', 'error'] },
  'control.subflow': { inputs: ['in'], outputs: ['main', 'error'] },
  'data.query': { inputs: ['in'], outputs: ['main', 'error'] },
  'data.create': { inputs: ['in'], outputs: ['main', 'error'] },
  'data.update': { inputs: ['in'], outputs: ['main', 'error'] },
  'logic.dmn': { inputs: ['in'], outputs: ['main', 'error'] },
  'logic.transform': { inputs: ['in'], outputs: ['main', 'error'] },
  'ai.llm': { inputs: ['in'], outputs: ['main', 'error'] },
  'ai.agent': { inputs: ['in'], outputs: ['main', 'error'] },
  'integration.http': { inputs: ['in'], outputs: ['main', 'error'] },
  'iot.twin_command': { inputs: ['in'], outputs: ['main', 'error'] },
  'notify.send': { inputs: ['in'], outputs: ['main', 'error'] },
  'event.emit': { inputs: ['in'], outputs: ['main', 'error'] },
});

const ALLOWLISTED_BUSINESS_COLLECTIONS = new Set([
  'latticeRequests', 'latticeOrders', 'latticeOrderLines', 'latticeServiceTickets',
  'latticeParaDocuments', 'latticeIncidentCases', 'latticeLocations', 'latticeAssets', 'latticeAgentProposals',
]);

const PROTECTED_TARGET_COLLECTIONS = new Set([
  'users', 'roles', 'rolesUsers', 'latticeApiKeys', 'latticePkiKeys', 'latticeCryptoLedger',
  'latticeDelegations', 'latticeConnectors', 'latticeWebhookSubscriptions', 'latticeWebhookDeliveries',
  'latticeEventBus', 'latticeAiAuditLogs', 'latticeAiApprovalQueue', 'latticeAiProfiles',
  'latticeAiQuotaUsage', 'latticeAiTraces', 'latticeAiMemory', 'latticeApprovalPolicies',
  'latticeApprovalRequests', 'latticeEmployees', 'latticeOrganizations', 'latticeNotifications',
  'latticeNotificationDeliveries', 'latticeSlaPolicies', 'latticePublicForms', 'latticePublicFormSubmissions',
]);

const APPROVAL_VALID_MODES = new Set(['sequential', 'parallel']);
const APPROVAL_VALID_OPERATIONS = new Set(['submit', 'create', 'update', 'custom']);
const FORBIDDEN_DELEGATION_ROLES = new Set(['root', 'admin', 'ldx_admin']);

const RESERVED_FORM_SLUGS = new Set([
  'admin', 'api', 'signin', 'signup', 'mobile', 'track', 'form', 'v', 'p',
  'static', 'storage', 'files', 'lattice', 'health', 'settings',
]);
const PUBLIC_FORM_ALLOWLIST_COLLECTIONS = new Set([
  'latticeRequests', 'latticeOrders', 'latticeServiceTickets', 'latticeParaDocuments',
  'latticeIncidentCases', 'latticeLocations', 'latticeAssets', 'latticeAgentProposals',
]);
const PUBLIC_FORM_ALLOWED_FIELD_TYPES = new Set([
  'string', 'text', 'number', 'integer', 'boolean', 'date', 'email', 'select', 'file',
]);
export const PUBLIC_FORM_BLOCKED_FIELDS = new Set([
  'id', 'organizationId', 'createdAt', 'updatedAt', 'createdById', 'updatedById', 'status',
  'version', 'amendedFromId', 'amendmentNo', 'requesterId', 'assigneeId', 'submittedBy',
  'cancelledBy', 'cancelReason', 'cancelledAt', 'submittedAt', 'userId', 'identitySubject',
  'password', 'secret', 'token', 'apiKey', 'privateKey', 'accessTokenHash', 'statusTokenHash',
  'salaryBandVnd', '__proto__', 'constructor', 'prototype',
]);

const SLA_COLLECTIONS = new Set(['latticeRequests', 'latticeOrders', 'latticeServiceTickets', 'latticeIncidentCases']);
const SLA_VALID_PRIORITIES = new Set(['critical', 'high', 'normal', 'medium', 'low']);

const VALID_CONNECTOR_TYPES = new Set([
  'webhook', 'mqtt', 'orion_ld', 'http_api', 'smtp_notify', 'telegram', 'email_smtp',
  'gmail_oauth2', 'google_sheets_oauth2', 'google_drive_oauth2', 'zalo_oa_oauth2',
  'slack', 'discord', 'teams', 'github', 'rustfs_s3', 'partner_webhook', 'oauth2', 'app',
]);
const VALID_AUTH_TYPES = new Set(['bearer', 'hmac', 'basic', 'api_key', 'oauth2', 'none']);
const DEFAULT_INTERNAL_SERVICE_HOSTS = new Set(['orion-ld', 'nodered', 'mosquitto']);
const DEFAULT_ORION_CALLBACK_URL = 'http://nocobase/api/dxosBroker:orionNotify';

function isBlockedIpHost(host) {
  if (/^(?:localhost|.*\.localhost|.*\.local|.*\.internal)$/i.test(host)) return true;
  if (/^(?:127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0)/.test(host)) return true;
  if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (/^(?:::1|fe80:|fc00:|fd00:|::ffff:)/i.test(host)) return true;
  return false;
}

export function assertSafeDefaultOrigin(rawOrigin) {
  if (typeof rawOrigin !== 'string' || !rawOrigin.trim()) {
    throw new Error('Invalid --default-origin: non-empty internal origin URL is required');
  }
  let parsed;
  try {
    parsed = new URL(rawOrigin.trim());
  } catch {
    throw new Error(`Invalid --default-origin "${rawOrigin}": must be a valid URL`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid --default-origin "${rawOrigin}": protocol must be http: or https:`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`Invalid --default-origin "${rawOrigin}": credentials in URL are forbidden`);
  }
  if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
    throw new Error(`Invalid --default-origin "${rawOrigin}": origin must not contain path, query, or hash`);
  }
  const host = parsed.hostname.toLowerCase();
  if (!INTERNAL_MCP_HOSTS.has(host)) {
    throw new Error(
      `Unsafe --default-origin "${rawOrigin}": only internal hosts (127.0.0.1, localhost, [::1], host.docker.internal, nocobase) are allowed`,
    );
  }
  return parsed.origin;
}

export function assertLoopbackOrigin(origin, { forceOrigin = false } = {}) {
  if (typeof origin !== 'string' || !origin.trim()) {
    throw new Error('Invalid --origin: non-empty loopback URL is required');
  }
  let parsed;
  try {
    parsed = new URL(origin.trim());
  } catch {
    throw new Error(`Invalid --origin "${origin}": must be a valid URL`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid --origin "${origin}": protocol must be http: or https:`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`Invalid --origin "${origin}": credentials in URL are forbidden`);
  }
  if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
    throw new Error(`Invalid --origin "${origin}": origin must not contain path, query, or hash`);
  }
  const host = parsed.hostname.toLowerCase();
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `Unsafe non-loopback origin "${origin}": only loopback hosts (127.0.0.1, localhost, [::1]) are allowed`,
    );
  }
  const port = parsed.port ? Number(parsed.port) : (parsed.protocol === 'https:' ? 443 : 80);
  if (port === 13020 && !forceOrigin) {
    throw new Error(
      'Refusing to target protected port 13020 (live container). Use --origin=http://127.0.0.1:13000 or pass --force-origin to override.',
    );
  }
  const isStandardPort = port === 13000 || (port >= 13004 && port <= 13999);
  if (!isStandardPort && !forceOrigin) {
    throw new Error(
      `Unsupported loopback port ${port} in "${origin}": permitted ports are 13000 and 13004..13999 (or pass --force-origin)`,
    );
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port in origin "${origin}"`);
  }
  return parsed.origin;
}

export function parseArgs(argv = process.argv.slice(2)) {
  const validSet = new Set(VALID_ONLY_SECTIONS);
  let rawOrigin = DEFAULT_ORIGIN;
  let originSeen = false;
  let rawDefaultOrigin = DEFAULT_ORIGIN;
  let dryRun = false;
  let forceOrigin = false;
  let only = [...VALID_ONLY_SECTIONS];
  let orgs = [...DEFAULT_ORGS];
  let demoPassword = process.env.NATIVE_DEMO_PASSWORD || 'CuuLong@2026!';

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--force-origin') {
      forceOrigin = true;
    } else if (arg.startsWith('--origin=')) {
      if (originSeen) throw new Error('Duplicate --origin flag');
      originSeen = true;
      rawOrigin = arg.slice('--origin='.length).trim();
    } else if (arg.startsWith('--default-origin=')) {
      rawDefaultOrigin = arg.slice('--default-origin='.length).trim();
    } else if (arg.startsWith('--only=')) {
      const rawOnly = arg.slice('--only='.length).trim();
      if (!rawOnly) {
        throw new Error(`Invalid --only="": valid sections are ${VALID_ONLY_SECTIONS.join(',')}`);
      }
      const parsedSections = [];
      for (const item of rawOnly.split(',')) {
        const clean = item.trim().toLowerCase();
        if (!clean) {
          throw new Error(`Empty section name in --only="${rawOnly}"`);
        }
        if (!validSet.has(clean)) {
          throw new Error(
            `Unknown --only section "${clean}". Valid sections: ${VALID_ONLY_SECTIONS.join(', ')}`,
          );
        }
        if (!parsedSections.includes(clean)) parsedSections.push(clean);
      }
      only = parsedSections;
    } else if (arg.startsWith('--orgs=')) {
      const rawOrgs = arg.slice('--orgs='.length).trim();
      if (!rawOrgs) {
        throw new Error('Invalid --orgs="": at least one organizationId is required');
      }
      const parsedOrgs = [];
      for (const item of rawOrgs.split(',')) {
        const clean = item.trim();
        if (!ORG_ID_RE.test(clean)) {
          throw new Error(`Invalid organizationId "${clean}" in --orgs`);
        }
        if (!parsedOrgs.includes(clean)) parsedOrgs.push(clean);
      }
      orgs = parsedOrgs;
    } else if (arg.startsWith('--demo-password=')) {
      const pw = arg.slice('--demo-password='.length);
      if (!pw) {
        throw new Error('Invalid --demo-password: value cannot be empty');
      }
      demoPassword = pw;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  const origin = assertLoopbackOrigin(rawOrigin, { forceOrigin });
  const defaultOrigin = assertSafeDefaultOrigin(rawDefaultOrigin);
  return { origin, defaultOrigin, dryRun, only, orgs, demoPassword, forceOrigin };
}

function isAllowlistedFlowCollection(collectionName) {
  const name = String(collectionName || '').trim();
  if (!name || PROTECTED_TARGET_COLLECTIONS.has(name)) return false;
  return ALLOWLISTED_BUSINESS_COLLECTIONS.has(name) || CUSTOM_COLLECTION_RE.test(name);
}

export function validateBlueprintOffline(blueprint) {
  const errors = [];
  if (!blueprint || typeof blueprint !== 'object' || Array.isArray(blueprint)) {
    throw new Error('Blueprint must be a non-null JSON object');
  }

  const serialized = JSON.stringify(blueprint);
  const bannedMatch = serialized.match(BANNED_TECH_RE);
  if (bannedMatch) {
    errors.push(`Pure-OSI violation: forbidden technology token "${bannedMatch[0]}" found in blueprint`);
  }
  const secretMatch = serialized.match(SECRET_TOKEN_RE);
  if (secretMatch) {
    errors.push('Security violation: potential secret token matched SECRET_TOKEN_RE in blueprint');
  }

  if (!Array.isArray(blueprint.organizations) || blueprint.organizations.length === 0) {
    errors.push('blueprint.organizations must be a non-empty array');
  }

  const qp = blueprint.quotaPolicy;
  if (!qp || typeof qp !== 'object') {
    errors.push('blueprint.quotaPolicy is required');
  } else {
    for (const k of ['orgDailyCalls', 'userDailyCalls', 'orgDailyTokens', 'orgDailyUsd']) {
      if (!Number.isFinite(Number(qp[k])) || Number(qp[k]) <= 0) {
        errors.push(`quotaPolicy.${k} must be a positive number`);
      }
    }
  }

  const profiles = Array.isArray(blueprint.aiProfiles) ? blueprint.aiProfiles : [];
  if (profiles.length === 0) {
    errors.push('blueprint.aiProfiles must be non-empty');
  }
  const seenUsernames = new Set();
  for (const prof of profiles) {
    const uname = String(prof?.username || '').trim();
    if (!USERNAME_RE.test(uname)) {
      errors.push(`Invalid AI profile username "${uname}"`);
      continue;
    }
    if (seenUsernames.has(uname)) errors.push(`Duplicate AI profile username "${uname}"`);
    seenUsernames.add(uname);
    if (!String(prof?.nickname || '').trim()) {
      errors.push(`AI profile "${uname}" missing nickname`);
    }

    const perms = prof?.toolPermissions || {};
    for (const [toolName, mode] of Object.entries(perms)) {
      if (!ALL_VALID_AI_TOOLS.has(toolName)) {
        errors.push(`AI profile "${uname}" has unknown tool "${toolName}"`);
      }
      if (!VALID_TOOL_MODES.has(mode)) {
        errors.push(`AI profile "${uname}" tool "${toolName}" has invalid mode "${mode}"`);
      }
    }

    const roles = Array.isArray(prof?.allowedRoles) ? prof.allowedRoles : [];
    if (uname === 'dxos-architect') {
      if (prof?.isAdminBuilder !== true) {
        errors.push('dxos-architect must have isAdminBuilder: true');
      }
      if (roles.length === 0 || roles.some((r) => !ADMIN_BUILDER_ROLES_SET.has(r))) {
        errors.push('dxos-architect allowedRoles must strictly be within ["root", "admin", "ldx_admin"]');
      }
    } else {
      if (prof?.isAdminBuilder !== false) {
        errors.push(`Non-admin AI profile "${uname}" must have isAdminBuilder: false`);
      }
      for (const adminTool of ADMIN_BUILDER_TOOL_NAMES) {
        if (perms[adminTool] !== 'OFF') {
          errors.push(`Non-admin AI profile "${uname}" must set admin tool "${adminTool}" to "OFF"`);
        }
      }
      if (roles.some((r) => r === 'admin')) {
        errors.push(`Non-admin AI profile "${uname}" must not include admin in allowedRoles`);
      }
      if (uname === 'dxos-auditor') {
        for (const forbiddenAuditorTool of [
          'dxos_execute_record_action',
          'dxos_alarm_action',
          'dxos_orchestrate_enterprise_case',
          'dxos_memory_remember',
          'dxos_memory_forget',
        ]) {
          if (perms[forbiddenAuditorTool] !== 'OFF') {
            errors.push(`dxos-auditor must set "${forbiddenAuditorTool}" to "OFF"`);
          }
        }
      }
    }

    for (const srv of Array.isArray(prof?.mcpServers) ? prof.mcpServers : []) {
      if (!USERNAME_RE.test(String(srv?.name || ''))) {
        errors.push(`AI profile "${uname}" has invalid MCP server name "${srv?.name}"`);
      }
      try {
        const u = new URL(String(srv?.url || ''));
        if (u.protocol !== 'http:' && u.protocol !== 'https:') {
          errors.push(`AI profile "${uname}" MCP URL must be http/https`);
        }
      } catch {
        errors.push(`AI profile "${uname}" has invalid MCP URL "${srv?.url}"`);
      }
    }
  }

  const dmnTables = Array.isArray(blueprint.dmnTables) ? blueprint.dmnTables : [];
  if (dmnTables.length === 0) errors.push('blueprint.dmnTables must be non-empty');
  for (const tbl of dmnTables) {
    if (!DMN_TABLE_KEY_RE.test(String(tbl?.tableKey || ''))) {
      errors.push(`Invalid DMN tableKey "${tbl?.tableKey}"`);
    }
    if (!DMN_HIT_POLICIES.has(tbl?.hitPolicy)) {
      errors.push(`DMN table "${tbl?.tableKey}" has invalid hitPolicy "${tbl?.hitPolicy}"`);
    }
    const rules = Array.isArray(tbl?.rulesJson) ? tbl.rulesJson : [];
    if (rules.length === 0) {
      errors.push(`DMN table "${tbl?.tableKey}" must have at least one rule`);
    }
    for (const r of rules) {
      const when = r?.when && typeof r.when === 'object' ? r.when : {};
      for (const [field, cond] of Object.entries(when)) {
        const op = cond && typeof cond === 'object' ? cond.op : 'eq';
        if (!DMN_ALLOWED_OPERATORS.has(op)) {
          errors.push(`DMN table "${tbl?.tableKey}" rule "${r?.id}" field "${field}" uses unsupported operator "${op}"`);
        }
      }
    }
  }

  const automations = Array.isArray(blueprint.automations) ? blueprint.automations : [];
  if (automations.length === 0) errors.push('blueprint.automations must be non-empty');
  for (const rule of automations) {
    const rk = String(rule?.ruleKey || '');
    if (!RULE_KEY_RE.test(rk)) {
      errors.push(`Invalid automation ruleKey "${rk}"`);
    }
    const graph = rule?.graphJson;
    if (!graph || typeof graph !== 'object') {
      errors.push(`Automation "${rk}" missing graphJson`);
      continue;
    }
    if (graph.version !== 2) {
      errors.push(`Automation "${rk}" graphJson.version must be 2`);
    }
    const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
    const edges = Array.isArray(graph.edges) ? graph.edges : [];
    if (nodes.length === 0 || nodes.length > 50) {
      errors.push(`Automation "${rk}" nodes count must be 1..50 (got ${nodes.length})`);
    }
    const nodeMap = new Map();
    const triggerNodes = [];
    for (const node of nodes) {
      const nid = String(node?.id || '');
      const ntype = String(node?.type || '');
      if (!nid) {
        errors.push(`Automation "${rk}" has node with empty id`);
        continue;
      }
      if (nodeMap.has(nid)) {
        errors.push(`Automation "${rk}" has duplicate node id "${nid}"`);
        continue;
      }
      nodeMap.set(nid, node);
      if (!Object.prototype.hasOwnProperty.call(FLOW_NODE_PORTS, ntype)) {
        errors.push(`Automation "${rk}" node "${nid}" uses unknown type "${ntype}"`);
        continue;
      }
      if (ntype.startsWith('trigger.')) triggerNodes.push(node);
      const cfg = node?.config || {};
      if (ntype === 'control.subflow' && cfg.maxDepth !== undefined) {
        const md = Number(cfg.maxDepth);
        if (!Number.isInteger(md) || md < 1 || md > 8) {
          errors.push(`Automation "${rk}" subflow "${nid}" invalid maxDepth ${cfg.maxDepth}`);
        }
      }
      if (ntype === 'control.loop' && cfg.maxIterations !== undefined) {
        const mi = Number(cfg.maxIterations);
        if (!Number.isInteger(mi) || mi < 1 || mi > 100) {
          errors.push(`Automation "${rk}" loop "${nid}" invalid maxIterations ${cfg.maxIterations}`);
        }
      }
      if (ntype === 'trigger.schedule') {
        const fields = String(cfg.cron || '').trim().split(/\s+/).filter(Boolean);
        if (fields.length !== 5 || !fields.every((f) => CRON_FIELD_RE.test(f))) {
          errors.push(`Automation "${rk}" trigger.schedule "${nid}" invalid 5-field cron "${cfg.cron}"`);
        }
      }
      if (['data.query', 'data.create', 'data.update', 'ai.agent'].includes(ntype)) {
        const col = String(ntype === 'ai.agent' ? (cfg.targetCollection || cfg.collection || '') : (cfg.collection || '')).trim();
        if (col && !col.includes('{{') && !isAllowlistedFlowCollection(col)) {
          errors.push(`Automation "${rk}" node "${nid}" targets non-allowlisted collection "${col}"`);
        }
      }
    }
    if (triggerNodes.length !== 1) {
      errors.push(`Automation "${rk}" must have exactly 1 trigger node (found ${triggerNodes.length})`);
    }
    const inDeg = new Map([...nodeMap.keys()].map((k) => [k, 0]));
    const adj = new Map([...nodeMap.keys()].map((k) => [k, []]));
    for (const edge of edges) {
      const src = nodeMap.get(edge?.source);
      const tgt = nodeMap.get(edge?.target);
      if (!src || !tgt) {
        errors.push(`Automation "${rk}" edge "${edge?.id}" references missing node`);
        continue;
      }
      const srcSpec = FLOW_NODE_PORTS[src.type];
      const tgtSpec = FLOW_NODE_PORTS[tgt.type];
      if (!srcSpec || !tgtSpec) continue;
      const srcOutputs = src.type === 'control.switch' && Array.isArray(src.config?.cases)
        ? [...src.config.cases.map((c, i) => String(c?.port || `case_${i}`)), 'default', 'error']
        : srcSpec.outputs;
      if (!srcOutputs.includes(edge.sourceHandle)) {
        errors.push(`Automation "${rk}" edge "${edge?.id}" invalid sourceHandle "${edge.sourceHandle}" for ${src.type}`);
      }
      if (!tgtSpec.inputs.includes(edge.targetHandle)) {
        errors.push(`Automation "${rk}" edge "${edge?.id}" invalid targetHandle "${edge.targetHandle}" for ${tgt.type}`);
      }
      if (edge.source === edge.target) {
        errors.push(`Automation "${rk}" edge "${edge?.id}" creates self-cycle`);
        continue;
      }
      adj.get(edge.source).push(edge.target);
      inDeg.set(edge.target, inDeg.get(edge.target) + 1);
    }
    const queue = [];
    for (const [nid, deg] of inDeg.entries()) if (deg === 0) queue.push(nid);
    let visited = 0;
    for (let i = 0; i < queue.length; i += 1) {
      visited += 1;
      for (const nxt of adj.get(queue[i]) || []) {
        const d = inDeg.get(nxt) - 1;
        inDeg.set(nxt, d);
        if (d === 0) queue.push(nxt);
      }
    }
    if (visited < nodeMap.size) {
      errors.push(`Automation "${rk}" contains a cycle (not a valid DAG)`);
    }
  }

  const approvalPolicies = Array.isArray(blueprint.approvalPolicies) ? blueprint.approvalPolicies : [];
  if (approvalPolicies.length === 0) errors.push('blueprint.approvalPolicies must be non-empty');
  for (const pol of approvalPolicies) {
    if (!APPROVAL_POLICY_KEY_RE.test(String(pol?.policyKey || ''))) {
      errors.push(`Invalid approval policyKey "${pol?.policyKey}"`);
    }
    const targetCol = String(pol?.targetCollection || '');
    if (!COLLECTION_NAME_RE.test(targetCol) || PROTECTED_TARGET_COLLECTIONS.has(targetCol)) {
      errors.push(`Approval policy "${pol?.policyKey}" invalid targetCollection "${targetCol}"`);
    }
    if (!APPROVAL_VALID_OPERATIONS.has(pol?.triggerOperation)) {
      errors.push(`Approval policy "${pol?.policyKey}" invalid triggerOperation "${pol?.triggerOperation}"`);
    }
    if (pol?.allowSelfApproval !== false) {
      errors.push(`Approval policy "${pol?.policyKey}" must enforce allowSelfApproval: false`);
    }
    const stages = Array.isArray(pol?.stagesJson) ? pol.stagesJson : [];
    if (stages.length === 0 || stages.length > 12) {
      errors.push(`Approval policy "${pol?.policyKey}" stagesJson must have 1..12 stages`);
    }
    for (const st of stages) {
      if (!APPROVAL_VALID_MODES.has(st?.mode)) {
        errors.push(`Approval policy "${pol?.policyKey}" stage "${st?.name}" invalid mode "${st?.mode}"`);
      }
      const reqCount = Number(st?.requiredApprovals);
      if (!Number.isInteger(reqCount) || reqCount < 1 || reqCount > 50 || (st?.mode === 'sequential' && reqCount !== 1)) {
        errors.push(`Approval policy "${pol?.policyKey}" stage "${st?.name}" invalid requiredApprovals ${st?.requiredApprovals}`);
      }
      const roles = Array.isArray(st?.approverRoles) ? st.approverRoles : [];
      const userIds = Array.isArray(st?.approverUserIds) ? st.approverUserIds : [];
      if (roles.length === 0 && userIds.length === 0) {
        errors.push(`Approval policy "${pol?.policyKey}" stage "${st?.name}" must specify approverRoles or approverUserIds`);
      }
    }
  }

  const del = blueprint.delegation;
  if (del) {
    if (!ORG_ID_RE.test(String(del.organizationId || ''))) {
      errors.push('blueprint.delegation.organizationId is invalid');
    }
    if (!del.delegatorEmail || !del.delegateEmail || del.delegatorEmail === del.delegateEmail) {
      errors.push('blueprint.delegation must specify distinct delegatorEmail and delegateEmail');
    }
    if (FORBIDDEN_DELEGATION_ROLES.has(String(del.roleName || '').toLowerCase())) {
      errors.push(`blueprint.delegation forbids privileged role "${del.roleName}"`);
    }
    const days = Number(del.durationDays);
    if (!Number.isFinite(days) || days <= 0 || days > 90) {
      errors.push(`blueprint.delegation durationDays must be 1..90 (got ${del.durationDays})`);
    }
    if (del.scopeCollection && !COLLECTION_NAME_RE.test(String(del.scopeCollection))) {
      errors.push(`blueprint.delegation invalid scopeCollection "${del.scopeCollection}"`);
    }
  }

  const publicForms = Array.isArray(blueprint.publicForms) ? blueprint.publicForms : [];
  for (const form of publicForms) {
    const slug = String(form?.slug || '');
    if (!SLUG_RE.test(slug) || RESERVED_FORM_SLUGS.has(slug)) {
      errors.push(`Public form invalid slug "${slug}"`);
    }
    const col = String(form?.targetCollection || '');
    if (!PUBLIC_FORM_ALLOWLIST_COLLECTIONS.has(col) && !CUSTOM_COLLECTION_RE.test(col)) {
      errors.push(`Public form "${slug}" invalid targetCollection "${col}"`);
    }
    const fields = Array.isArray(form?.allowedFieldsJson) ? form.allowedFieldsJson : [];
    if (fields.length === 0) {
      errors.push(`Public form "${slug}" allowedFieldsJson must be non-empty`);
    }
    for (const f of fields) {
      if (PUBLIC_FORM_BLOCKED_FIELDS.has(f?.name)) {
        errors.push(`Public form "${slug}" field "${f?.name}" is in BLOCKED_TARGET_FIELDS`);
      }
      if (!PUBLIC_FORM_ALLOWED_FIELD_TYPES.has(f?.type)) {
        errors.push(`Public form "${slug}" field "${f?.name}" has invalid type "${f?.type}"`);
      }
    }
    if (form?.defaultValuesJson && typeof form.defaultValuesJson === 'object') {
      for (const k of Object.keys(form.defaultValuesJson)) {
        if (PUBLIC_FORM_BLOCKED_FIELDS.has(k)) {
          errors.push(`Public form "${slug}" defaultValuesJson contains blocked field "${k}"`);
        }
      }
    }
  }

  const slaPolicies = Array.isArray(blueprint.slaPolicies) ? blueprint.slaPolicies : [];
  for (const sla of slaPolicies) {
    if (!SLA_COLLECTIONS.has(sla?.targetCollection)) {
      errors.push(`SLA policy targetCollection "${sla?.targetCollection}" is not in SLA_COLLECTIONS`);
    }
    if (!SLA_VALID_PRIORITIES.has(String(sla?.priority || '').toLowerCase())) {
      errors.push(`SLA policy invalid priority "${sla?.priority}"`);
    }
    const warn = Number(sla?.warnAfterMinutes);
    const breach = Number(sla?.breachAfterMinutes);
    if (!Number.isInteger(warn) || warn < 1 || !Number.isInteger(breach) || breach < warn) {
      errors.push(`SLA policy "${sla?.targetCollection}" invalid warn/breach thresholds`);
    }
  }

  const orionSubs = Array.isArray(blueprint.orionSubscriptions) ? blueprint.orionSubscriptions : [];
  for (const sub of orionSubs) {
    if (!SUB_KEY_RE.test(String(sub?.subscriptionKey || ''))) {
      errors.push(`Invalid Orion subscriptionKey "${sub?.subscriptionKey}"`);
    }
    if (sub?.notificationEndpoint && sub.notificationEndpoint !== DEFAULT_ORION_CALLBACK_URL) {
      errors.push(`Orion subscription "${sub?.subscriptionKey}" notificationEndpoint must be "${DEFAULT_ORION_CALLBACK_URL}"`);
    }
  }

  const vaultConns = Array.isArray(blueprint.vaultConnectors) ? blueprint.vaultConnectors : [];
  for (const conn of vaultConns) {
    if (!CONNECTOR_KEY_RE.test(String(conn?.connectorKey || ''))) {
      errors.push(`Invalid Vault connectorKey "${conn?.connectorKey}"`);
    }
    if (!VALID_CONNECTOR_TYPES.has(conn?.connectorType)) {
      errors.push(`Vault connector "${conn?.connectorKey}" invalid connectorType "${conn?.connectorType}"`);
    }
    if (!VALID_AUTH_TYPES.has(conn?.authType)) {
      errors.push(`Vault connector "${conn?.connectorKey}" invalid authType "${conn?.authType}"`);
    }
    try {
      const u = new URL(String(conn?.baseUrl || ''));
      const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      if (!DEFAULT_INTERNAL_SERVICE_HOSTS.has(host) && isBlockedIpHost(host)) {
        errors.push(`Vault connector "${conn?.connectorKey}" baseUrl host "${host}" blocked by SSRF policy`);
      }
    } catch {
      errors.push(`Vault connector "${conn?.connectorKey}" invalid baseUrl "${conn?.baseUrl}"`);
    }
  }

  if (errors.length > 0) {
    throw new Error(`Blueprint offline validation failed (${errors.length} issue(s)):\n- ${errors.join('\n- ')}`);
  }

  return {
    valid: true,
    issues: [],
    counts: {
      organizations: blueprint.organizations.length,
      aiProfiles: profiles.length,
      starterBotsToDisable: Array.isArray(blueprint.starterBotsToDisable) ? blueprint.starterBotsToDisable.length : 0,
      dmnTables: dmnTables.length,
      automations: automations.length,
      approvalPolicies: approvalPolicies.length,
      delegations: del ? 1 : 0,
      publicForms: publicForms.length,
      slaPolicies: slaPolicies.length,
      orionSubscriptions: orionSubs.length,
      vaultConnectors: vaultConns.length,
    },
  };
}

export function selectPreferredLlm(servicesResponse) {
  const rawList = Array.isArray(servicesResponse)
    ? servicesResponse
    : (Array.isArray(servicesResponse?.services)
      ? servicesResponse.services
      : (Array.isArray(servicesResponse?.data?.services) ? servicesResponse.data.services : []));

  const enabled = rawList.filter((svc) => svc && svc.enabled !== false && String(svc.name || '').trim());
  if (enabled.length === 0) {
    return { llmService: 'quick-deepseek', modelName: 'deepseek-flash', fallback: true };
  }

  const extractModelValues = (svc) => (Array.isArray(svc.models) ? svc.models : [])
    .map((m) => (typeof m === 'string' ? m.trim() : String(m?.value || m?.model || '').trim()))
    .filter(Boolean);

  const quickDeepseek = enabled.find((svc) => String(svc.name).trim() === 'quick-deepseek');
  if (quickDeepseek) {
    const models = extractModelValues(quickDeepseek);
    const defaultModel = String(quickDeepseek.defaultModel || '').trim();
    const modelName = (models.includes('deepseek-flash') || defaultModel === 'deepseek-flash')
      ? 'deepseek-flash'
      : (defaultModel || models[0] || 'deepseek-flash');
    return { llmService: 'quick-deepseek', modelName, fallback: false };
  }

  const nonLocal = enabled.find((svc) => String(svc.name).trim() !== 'local-9router');
  if (nonLocal) {
    const models = extractModelValues(nonLocal);
    const defaultModel = String(nonLocal.defaultModel || '').trim();
    return {
      llmService: String(nonLocal.name).trim(),
      modelName: defaultModel || models[0] || '',
      fallback: false,
    };
  }

  const first = enabled[0];
  const models = extractModelValues(first);
  const defaultModel = String(first.defaultModel || '').trim();
  return {
    llmService: String(first.name).trim(),
    modelName: defaultModel || models[0] || '',
    fallback: false,
  };
}

function unwrapData(payload) {
  if (payload && typeof payload === 'object' && !Array.isArray(payload) && payload.data !== undefined) {
    return payload.data;
  }
  return payload;
}

function unwrapItems(payload) {
  const inner = unwrapData(payload);
  if (Array.isArray(inner)) return inner;
  if (Array.isArray(inner?.items)) return inner.items;
  if (Array.isArray(inner?.rows)) return inner.rows;
  if (Array.isArray(inner?.data)) return inner.data;
  return [];
}

async function createHttpClient(origin, { fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetchImpl must be a function');
  }

  let token = '';

  async function request(path, { method = 'GET', body, headers = {}, allowStatuses = [] } = {}) {
    const url = new URL(path.startsWith('/') ? path : `/api/${path}`, origin).toString();
    const reqHeaders = {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}`, 'X-Role': 'root' } : {}),
      ...headers,
    };
    const response = await fetchImpl(url, {
      method,
      redirect: 'error',
      headers: reqHeaders,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20000),
    });

    const text = await response.text();
    let json = {};
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = { message: text.slice(0, 300) };
      }
    }

    const allowed = response.ok || allowStatuses.includes(response.status);
    if (!allowed) {
      const firstErr = json?.errors?.[0];
      const errCode = firstErr?.code || json?.code || '';
      const errMsg = firstErr?.message || json?.message || `HTTP ${response.status}`;
      const err = new Error(`${method} ${path} failed (${response.status}): ${[errCode, errMsg].filter(Boolean).join(' - ')}`);
      err.status = response.status;
      err.code = errCode;
      err.payload = json;
      throw err;
    }

    return { status: response.status, json, data: unwrapData(json) };
  }

  const rootEmail = process.env.CUULONG_ROOT_EMAIL || process.env.NOCOBASE_ADMIN_EMAIL || 'admin@nocobase.com';
  const rootPassword = process.env.CUULONG_ROOT_PASSWORD || process.env.NOCOBASE_ADMIN_PASSWORD || 'admin123';

  const authRes = await request('/api/auth:signIn', {
    method: 'POST',
    body: { account: rootEmail, email: rootEmail, password: rootPassword },
  });

  const signedInToken = authRes.data?.token ?? authRes.json?.token ?? '';
  if (!signedInToken) {
    throw new Error('Root sign-in succeeded but response did not contain an auth token');
  }
  token = String(signedInToken);

  return { request };
}

function buildDryRunPlan(blueprint, { origin, defaultOrigin, only, orgs, validation }) {
  const onlySet = new Set(only);
  const plan = {};
  if (onlySet.has('ai')) {
    plan.ai = {
      quotaPoliciesPerOrg: orgs.map((o) => ({ organizationId: o, ...blueprint.quotaPolicy })),
      profilesGlobalDefault: blueprint.aiProfiles.map((p) => p.username),
      starterBotsToDisable: blueprint.starterBotsToDisable || [],
      mcpEndpoint: `${defaultOrigin}/api/dxos-mcp/it-ot`,
    };
  }
  if (onlySet.has('dmn')) {
    plan.dmn = {
      organizations: orgs,
      tables: blueprint.dmnTables.map((t) => t.tableKey),
    };
  }
  if (onlySet.has('workflows')) {
    plan.workflows = {
      organizations: orgs,
      rules: blueprint.automations.map((r) => r.ruleKey),
    };
  }
  if (onlySet.has('approvals')) {
    plan.approvals = {
      organizations: orgs,
      policies: blueprint.approvalPolicies.map((p) => p.policyKey),
      delegation: blueprint.delegation && orgs.includes(blueprint.delegation.organizationId)
        ? {
            organizationId: blueprint.delegation.organizationId,
            delegatorEmail: blueprint.delegation.delegatorEmail,
            delegateEmail: blueprint.delegation.delegateEmail,
            roleName: blueprint.delegation.roleName,
            scopeCollection: blueprint.delegation.scopeCollection,
          }
        : null,
    };
  }
  if (onlySet.has('forms')) {
    plan.forms = {
      slugs: (blueprint.publicForms || [])
        .filter((f) => orgs.includes(f.organizationId))
        .map((f) => ({ slug: f.slug, organizationId: f.organizationId })),
    };
  }
  if (onlySet.has('sla')) {
    plan.sla = {
      organizations: orgs,
      collections: blueprint.slaPolicies.map((s) => s.targetCollection),
    };
  }
  if (onlySet.has('broker')) {
    plan.broker = {
      organizations: orgs,
      subscriptions: blueprint.orionSubscriptions.map((s) => s.subscriptionKey),
    };
  }
  if (onlySet.has('vault')) {
    plan.vault = {
      organizations: orgs,
      connectors: blueprint.vaultConnectors.map((c) => c.connectorKey),
    };
  }
  return {
    result: 'DRY_RUN',
    valid: true,
    origin,
    only,
    orgs,
    validation,
    plan,
  };
}

async function resolveEmployeeUserIds(request, organizationId, emails) {
  const emailMap = new Map();
  const normalizeEmail = (val) => String(val || '').trim().toLowerCase();

  try {
    const empRes = await request(`/api/dxosStudio:listEmployees?organizationId=${encodeURIComponent(organizationId)}`);
    for (const item of unwrapItems(empRes.json)) {
      const em = normalizeEmail(item?.email || item?.user?.email);
      const uid = Number(item?.userId ?? item?.user?.id);
      if (em && Number.isInteger(uid) && uid > 0) {
        emailMap.set(em, uid);
      }
    }
  } catch {
    // Fallback to users:list below
  }

  const missing = emails.filter((e) => !emailMap.has(normalizeEmail(e)));
  if (missing.length > 0) {
    try {
      const usersRes = await request('/api/users:list?pageSize=200');
      for (const u of unwrapItems(usersRes.json)) {
        const em = normalizeEmail(u?.email);
        const uid = Number(u?.id);
        if (em && Number.isInteger(uid) && uid > 0 && !emailMap.has(em)) {
          emailMap.set(em, uid);
        }
      }
    } catch {
      // Handled by missing check below
    }
  }

  return emailMap;
}

function isMatchingActiveDelegation(item, { delegatorUserId, delegateUserId, roleName, scopeCollection }) {
  if (!item || typeof item !== 'object') return false;
  if (Number(item.delegatorUserId) !== delegatorUserId) return false;
  if (Number(item.delegateUserId) !== delegateUserId) return false;
  if (String(item.roleName || '').trim() !== roleName) return false;
  if ((item.scopeCollection || null) !== (scopeCollection || null)) return false;
  if (item.active === false || item.revokedAt) return false;
  const status = String(item.status || 'active').trim().toLowerCase();
  if (status !== 'active') return false;
  if (item.endsAt) {
    const endsMs = new Date(item.endsAt).getTime();
    if (!Number.isFinite(endsMs) || endsMs <= Date.now()) return false;
  }
  return true;
}

const BANNED_TECH_GLOBAL_RE = new RegExp(
  BANNED_TECH_RE.source,
  BANNED_TECH_RE.flags.includes('g') ? BANNED_TECH_RE.flags : `${BANNED_TECH_RE.flags}g`,
);
const LEGACY_FLOW_TOKEN = ['n', '8', 'n'].join('');
const LEGACY_FLOW_SUBSTR_RE = new RegExp(LEGACY_FLOW_TOKEN, 'i');
const LEGACY_FLOW_SUBSTR_GLOBAL_RE = new RegExp(LEGACY_FLOW_TOKEN, 'gi');
const LEGACY_EXEC_ID_RE = new RegExp(`${LEGACY_FLOW_TOKEN}ExecutionId`, 'gi');

function containsBannedTechToken(value) {
  const raw = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  if (!raw) return false;
  return BANNED_TECH_RE.test(raw)
    || BANNED_TECH_RE.test(raw.replace(/_/g, ' '))
    || LEGACY_FLOW_SUBSTR_RE.test(raw);
}

function sanitizeBannedTechString(text) {
  return String(text ?? '')
    .replace(LEGACY_EXEC_ID_RE, 'latticeExecutionId')
    .replace(BANNED_TECH_GLOBAL_RE, 'LatticeFlow')
    .replace(/(^|_)([a-z0-9]+)(?=_|$)/gi, (segment, prefix, word) => (
      (BANNED_TECH_RE.test(word) || LEGACY_FLOW_SUBSTR_RE.test(word)) ? `${prefix}flow` : segment
    ))
    .replace(LEGACY_FLOW_SUBSTR_GLOBAL_RE, 'lattice');
}

function sanitizeBannedTechDeep(value) {
  if (typeof value === 'string') return sanitizeBannedTechString(value);
  if (Array.isArray(value)) return value.map((item) => sanitizeBannedTechDeep(item));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const cleanKey = sanitizeBannedTechString(k);
      out[cleanKey] = sanitizeBannedTechDeep(v);
    }
    return out;
  }
  return value;
}

export async function cleanupLegacyBannedAutomationRules(api, { orgs = [], logger = console } = {}) {
  const request = typeof api === 'function'
    ? api
    : (typeof api?.request === 'function' ? api.request : null);
  if (!request) {
    throw new Error('cleanupLegacyBannedAutomationRules requires a request function or { request } client');
  }

  const orgSet = new Set(['native-ui-lab', 'default']);
  for (const orgId of Array.isArray(orgs) ? orgs : []) {
    const clean = String(orgId || '').trim();
    if (clean && ORG_ID_RE.test(clean)) orgSet.add(clean);
  }

  try {
    const tenantsRes = await request('/api/dxosBuilder:listTenants?limit=100', {
      allowStatuses: [400, 403, 404],
    });
    if (tenantsRes.status < 400) {
      for (const t of unwrapItems(tenantsRes.json)) {
        const oid = String(t?.organizationId || '').trim();
        if (oid && ORG_ID_RE.test(oid)) orgSet.add(oid);
      }
    }
  } catch {
    // Non-fatal: fall back to known org list
  }

  const cleanedRules = [];
  const deletedRules = [];
  const deletedConnectors = [];

  for (const orgId of orgSet) {
    let rules = [];
    try {
      const listRes = await request(
        `/api/dxosAutomations:listRules?organizationId=${encodeURIComponent(orgId)}&limit=200`,
        { allowStatuses: [400, 403, 404] },
      );
      if (listRes.status < 400) {
        rules = unwrapItems(listRes.json);
      }
    } catch {
      rules = [];
    }

    for (const rule of rules) {
      if (!rule || typeof rule !== 'object' || !containsBannedTechToken(rule)) continue;
      const ruleKey = String(rule.ruleKey || '').trim();
      if (!ruleKey) continue;

      if (containsBannedTechToken(ruleKey)) {
        await request('/api/dxosAutomations:deleteRule', {
          method: 'POST',
          body: { organizationId: orgId, ruleKey },
          allowStatuses: [404],
        });
        deletedRules.push({ organizationId: orgId, ruleKey });
        logger?.info?.(`[provision-part-b] Deleted legacy rule ${orgId}/${ruleKey}`);
        continue;
      }

      const sanitized = {
        ruleKey,
        name: sanitizeBannedTechString(rule.name || ruleKey).trim() || ruleKey,
        description: rule.description ? sanitizeBannedTechString(rule.description) : 'Legacy rule deactivated',
        triggerEventType: sanitizeBannedTechString(rule.triggerEventType || '*'),
        dmnTableKey: rule.dmnTableKey ? sanitizeBannedTechString(rule.dmnTableKey) : null,
        filterJson: rule.filterJson != null ? sanitizeBannedTechDeep(rule.filterJson) : null,
        ...(rule.conditionJson !== undefined ? { conditionJson: sanitizeBannedTechDeep(rule.conditionJson) } : {}),
        ...(rule.conditionsJson !== undefined ? { conditionsJson: sanitizeBannedTechDeep(rule.conditionsJson) } : {}),
        actionsJson: Array.isArray(rule.actionsJson) ? sanitizeBannedTechDeep(rule.actionsJson) : [],
        maxDepth: Number.isInteger(Number(rule.maxDepth)) ? Number(rule.maxDepth) : 8,
        cooldownSec: Number.isInteger(Number(rule.cooldownSec)) ? Number(rule.cooldownSec) : 0,
        schemaVersion: Number(rule.schemaVersion) === 2 ? 2 : 1,
        ...(rule.graphJson != null ? { graphJson: sanitizeBannedTechDeep(rule.graphJson) } : {}),
        ...(rule.draftGraphJson != null ? { draftGraphJson: sanitizeBannedTechDeep(rule.draftGraphJson) } : {}),
        active: false,
      };

      const saveRes = containsBannedTechToken(sanitized)
        ? { status: 400 }
        : await request('/api/dxosAutomations:saveRule', {
            method: 'POST',
            body: { organizationId: orgId, rule: sanitized },
            allowStatuses: [400, 404],
          });
      if (saveRes.status >= 400) {
        await request('/api/dxosAutomations:deleteRule', {
          method: 'POST',
          body: { organizationId: orgId, ruleKey },
          allowStatuses: [404],
        });
        deletedRules.push({ organizationId: orgId, ruleKey });
        logger?.info?.(`[provision-part-b] Deleted non-migrated legacy rule ${orgId}/${ruleKey}`);
      } else {
        cleanedRules.push({ organizationId: orgId, ruleKey });
        logger?.info?.(`[provision-part-b] Deactivated and sanitized legacy rule ${orgId}/${ruleKey}`);
      }
    }

    let conns = [];
    try {
      const vaultRes = await request(
        `/api/dxosVault:list?organizationId=${encodeURIComponent(orgId)}&limit=200`,
        { allowStatuses: [400, 403, 404] },
      );
      if (vaultRes.status < 400) {
        conns = unwrapItems(vaultRes.json);
      }
    } catch {
      conns = [];
    }

    for (const conn of conns) {
      if (!conn || typeof conn !== 'object' || !containsBannedTechToken(conn)) continue;
      const connectorKey = String(conn.connectorKey || '').trim();
      if (!connectorKey) continue;
      await request('/api/dxosVault:delete', {
        method: 'POST',
        body: {
          organizationId: orgId,
          ...(conn.id != null ? { id: conn.id } : {}),
          connectorKey,
        },
        allowStatuses: [404],
      });
      deletedConnectors.push({ organizationId: orgId, connectorKey });
      logger?.info?.(`[provision-part-b] Deleted legacy connector ${orgId}/${connectorKey}`);
    }
  }

  return {
    scannedOrgs: [...orgSet],
    cleanedRules,
    deletedRules,
    deletedConnectors,
  };
}

export async function provisionVaultConnectors(request, orgIds, vaultConnectors = []) {
  const savedConns = [];
  for (const orgId of orgIds) {
    const existingByKey = new Map();
    try {
      const listRes = await request(
        `/api/dxosVault:list?organizationId=${encodeURIComponent(orgId)}&limit=200`,
        { allowStatuses: [400, 403, 404] },
      );
      if (listRes.status < 400) {
        for (const item of unwrapItems(listRes.json)) {
          const k = String(item?.connectorKey || '').trim().toLowerCase();
          if (k) existingByKey.set(k, item);
        }
      }
    } catch {
      // Proceed with direct upsert if list endpoint is unavailable
    }

    for (const conn of vaultConnectors) {
      const key = String(conn?.connectorKey || '').trim().toLowerCase();
      const existing = existingByKey.get(key) || null;
      const preserveSecrets = Boolean(
        existing && (existing.oauthConnected === true || existing.hasSecrets === true),
      );
      const preserveOauthConfig = Boolean(
        existing && conn.authType === 'oauth2' && existing.oauthConfigJson && Object.keys(existing.oauthConfigJson).length > 0,
      );

      const payload = { ...conn, organizationId: orgId };
      // Never send secrets when updating an existing OAuth2/configured connector (or empty OAuth2 placeholder).
      if (preserveSecrets || conn.authType === 'oauth2') {
        delete payload.secrets;
      }
      if (preserveOauthConfig) {
        delete payload.oauthConfigJson;
      }

      await request('/api/dxosVault:save', {
        method: 'POST',
        body: payload,
      });
      savedConns.push({
        organizationId: orgId,
        connectorKey: conn.connectorKey,
        action: existing ? 'updated' : 'created',
        preservedSecrets: preserveSecrets,
      });
    }
  }
  return savedConns;
}

export async function provisionCuulongPartB({
  origin = DEFAULT_ORIGIN,
  defaultOrigin = DEFAULT_ORIGIN,
  only = [...VALID_ONLY_SECTIONS],
  orgs = [...DEFAULT_ORGS],
  demoPassword = process.env.NATIVE_DEMO_PASSWORD || 'CuuLong@2026!',
  forceOrigin = false,
  dryRun = false,
  blueprint = null,
  blueprintPath = DEFAULT_BLUEPRINT_PATH,
  fetchImpl = globalThis.fetch,
  logger = console,
} = {}) {
  void demoPassword; // Accepted per CLI contract; never logged or serialized.
  const safeOrigin = assertLoopbackOrigin(origin, { forceOrigin });
  const safeDefaultOrigin = assertSafeDefaultOrigin(defaultOrigin);

  const validSet = new Set(VALID_ONLY_SECTIONS);
  const cleanOnly = [...new Set((Array.isArray(only) ? only : [only]).map((s) => String(s).trim().toLowerCase()))];
  if (cleanOnly.length === 0 || cleanOnly.some((s) => !validSet.has(s))) {
    throw new Error(`Invalid section(s) in only: valid sections are ${VALID_ONLY_SECTIONS.join(', ')}`);
  }

  const cleanOrgs = [...new Set((Array.isArray(orgs) ? orgs : [orgs]).map((o) => String(o).trim()))];
  if (cleanOrgs.length === 0 || cleanOrgs.some((o) => !ORG_ID_RE.test(o))) {
    throw new Error('Invalid orgs list: at least one valid organizationId is required');
  }

  const bp = blueprint || JSON.parse(await readFile(blueprintPath, 'utf8'));
  const validation = validateBlueprintOffline(bp);

  if (dryRun) {
    return buildDryRunPlan(bp, { origin: safeOrigin, defaultOrigin: safeDefaultOrigin, only: cleanOnly, orgs: cleanOrgs, validation });
  }

  const { request } = await createHttpClient(safeOrigin, { fetchImpl });
  const onlySet = new Set(cleanOnly);
  const summary = {};
  let selectedLlm = null;

  if (onlySet.has('ai')) {
    const llmRes = await request('/api/dxosAi:listLlmServices');
    selectedLlm = selectPreferredLlm(llmRes.data ?? llmRes.json);
    logger?.info?.(`[provision-part-b] Selected LLM service=${selectedLlm.llmService} model=${selectedLlm.modelName}`);

    const quotaOrgs = [];
    for (const orgId of cleanOrgs) {
      await request('/api/dxosAi:saveQuotaPolicy', {
        method: 'POST',
        body: { organizationId: orgId, ...bp.quotaPolicy },
      });
      quotaOrgs.push(orgId);
    }

    const mcpUrl = `${safeDefaultOrigin}/api/dxos-mcp/it-ot`;
    const partBUsernames = new Set();
    const savedProfiles = [];
    for (const profile of bp.aiProfiles) {
      partBUsernames.add(profile.username);
      const rewrittenMcp = Array.isArray(profile.mcpServers)
        ? profile.mcpServers.map((srv) => ({
            ...srv,
            url: mcpUrl,
          }))
        : [];
      const payload = {
        ...profile,
        organizationId: 'default',
        llmService: selectedLlm.llmService,
        modelName: selectedLlm.modelName,
        mcpServers: rewrittenMcp,
      };
      await request('/api/dxosAi:saveProfile', { method: 'POST', body: payload });
      savedProfiles.push(profile.username);
    }

    const disabledBots = [];
    for (const botUsername of bp.starterBotsToDisable || []) {
      await request('/api/dxosAi:saveProfile', {
        method: 'POST',
        body: {
          organizationId: 'default',
          username: botUsername,
          nickname: botUsername,
          enabled: false,
        },
      });
      disabledBots.push(botUsername);
    }

    const extractProfiles = (res) => (Array.isArray(res?.data?.profiles)
      ? res.data.profiles
      : (Array.isArray(res?.json?.profiles) ? res.json.profiles : []));

    const listedRes = await request('/api/dxosAi:listProfiles?organizationId=all');
    const listedProfiles = extractProfiles(listedRes);

    let disabledExtra = false;
    for (const existing of listedProfiles) {
      const uname = String(existing?.username || '').trim().toLowerCase();
      if (!uname || partBUsernames.has(uname)) continue;
      if (existing.enabled !== false) {
        await request('/api/dxosAi:saveProfile', {
          method: 'POST',
          body: {
            organizationId: existing.organizationId || 'default',
            username: uname,
            nickname: existing.nickname || uname,
            enabled: false,
          },
        });
        if (!disabledBots.includes(uname)) disabledBots.push(uname);
        disabledExtra = true;
      }
    }

    const verifiedProfiles = disabledExtra
      ? extractProfiles(await request('/api/dxosAi:listProfiles?organizationId=all'))
      : listedProfiles;

    const architect = verifiedProfiles.find((p) => String(p?.username || '').trim().toLowerCase() === 'dxos-architect');
    if (architect) {
      if (architect.enabled === false) {
        throw new Error('Verification failed: dxos-architect must remain enabled: true');
      }
      const roles = Array.isArray(architect.allowedRoles) ? [...architect.allowedRoles].sort() : [];
      const expectedRoles = ['admin', 'ldx_admin', 'root'];
      if (roles.length !== expectedRoles.length || roles.some((r, idx) => r !== expectedRoles[idx])) {
        throw new Error(`Verification failed: dxos-architect allowedRoles mismatch (${JSON.stringify(roles)})`);
      }
    }

    const enabledBuiltins = verifiedProfiles.filter(
      (p) => BUILTIN_NOCOBASE_BOTS.has(String(p?.username || '').trim().toLowerCase()) && p.enabled !== false,
    );
    if (enabledBuiltins.length > 0) {
      throw new Error(`Verification failed: built-in bots still enabled: ${enabledBuiltins.map((b) => b.username).join(', ')}`);
    }

    summary.ai = {
      quotaOrganizations: quotaOrgs,
      profilesSaved: savedProfiles,
      disabledBots,
      architectVerified: Boolean(architect),
    };
  }

  if (onlySet.has('dmn')) {
    const savedTables = [];
    for (const orgId of cleanOrgs) {
      for (const table of bp.dmnTables) {
        await request('/api/dxosDmn:saveTable', {
          method: 'POST',
          body: { ...table, organizationId: orgId },
        });
        savedTables.push({ organizationId: orgId, tableKey: table.tableKey });
      }
    }
    summary.dmn = { count: savedTables.length, items: savedTables };
  }

  if (onlySet.has('workflows')) {
    const legacyCleanup = await cleanupLegacyBannedAutomationRules(request, { orgs: cleanOrgs, logger });
    const publishedRules = [];
    for (const orgId of cleanOrgs) {
      for (const rule of bp.automations) {
        await request('/api/dxosAutomations:publishRule', {
          method: 'POST',
          body: {
            organizationId: orgId,
            ruleKey: rule.ruleKey,
            name: rule.name,
            description: rule.description,
            category: rule.category,
            triggerEventType: rule.triggerEventType,
            dmnTableKey: rule.dmnTableKey,
            cooldownSec: rule.cooldownSec,
            maxDepth: rule.maxDepth,
            schemaVersion: rule.schemaVersion ?? 2,
            graphJson: rule.graphJson,
            published: true,
            enabled: true,
            active: rule.active ?? true,
          },
        });
        publishedRules.push({ organizationId: orgId, ruleKey: rule.ruleKey });
      }
    }
    summary.workflows = { count: publishedRules.length, items: publishedRules, legacyCleanup };
  }

  if (onlySet.has('approvals')) {
    const savedPolicies = [];
    for (const orgId of cleanOrgs) {
      for (const policy of bp.approvalPolicies) {
        await request('/api/dxosApprovals:savePolicy', {
          method: 'POST',
          body: { ...policy, organizationId: orgId },
        });
        savedPolicies.push({ organizationId: orgId, policyKey: policy.policyKey });
      }
    }

    let delegationResult = { skipped: true, reason: 'cuulong-aqua not in --orgs' };
    const delSpec = bp.delegation;
    if (delSpec && cleanOrgs.includes(delSpec.organizationId)) {
      const targetOrg = delSpec.organizationId;
      const emailMap = await resolveEmployeeUserIds(request, targetOrg, [
        delSpec.delegatorEmail,
        delSpec.delegateEmail,
      ]);
      const delegatorUserId = emailMap.get(String(delSpec.delegatorEmail).trim().toLowerCase());
      const delegateUserId = emailMap.get(String(delSpec.delegateEmail).trim().toLowerCase());
      if (!delegatorUserId || !delegateUserId) {
        throw new Error(
          `Cannot resolve delegation userIds for ${targetOrg}: ensure Part A demo employees (${delSpec.delegatorEmail}, ${delSpec.delegateEmail}) are provisioned`,
        );
      }

      const existingDelRes = await request(
        `/api/dxosDelegations:list?organizationId=${encodeURIComponent(targetOrg)}`,
      );
      const existingDelegations = unwrapItems(existingDelRes.json);
      const alreadyActive = existingDelegations.find((d) => isMatchingActiveDelegation(d, {
        delegatorUserId,
        delegateUserId,
        roleName: delSpec.roleName,
        scopeCollection: delSpec.scopeCollection,
      }));

      if (alreadyActive) {
        delegationResult = {
          action: 'existing',
          organizationId: targetOrg,
          id: alreadyActive.id ?? null,
          roleName: delSpec.roleName,
          scopeCollection: delSpec.scopeCollection,
        };
      } else {
        const startsAt = new Date();
        const endsAt = new Date(startsAt.getTime() + Number(delSpec.durationDays || 30) * 86_400_000);
        const createdRes = await request('/api/dxosDelegations:create', {
          method: 'POST',
          body: {
            organizationId: targetOrg,
            delegatorUserId,
            delegateUserId,
            roleName: delSpec.roleName,
            scopeCollection: delSpec.scopeCollection,
            startsAt: startsAt.toISOString(),
            endsAt: endsAt.toISOString(),
            reason: delSpec.reason,
          },
        });
        delegationResult = {
          action: 'created',
          organizationId: targetOrg,
          id: createdRes.data?.id ?? createdRes.json?.id ?? null,
          roleName: delSpec.roleName,
          scopeCollection: delSpec.scopeCollection,
        };
      }
    }

    summary.approvals = {
      policiesCount: savedPolicies.length,
      policies: savedPolicies,
      delegation: delegationResult,
    };
  }

  if (onlySet.has('forms')) {
    const matchingForms = (bp.publicForms || []).filter((f) => cleanOrgs.includes(f.organizationId));
    const existingByOrg = new Map();
    const getOrgFormsMap = async (orgId) => {
      if (!existingByOrg.has(orgId)) {
        const listRes = await request(`/api/dxosForms:list?organizationId=${encodeURIComponent(orgId)}`);
        const bySlug = new Map();
        for (const item of unwrapItems(listRes.json)) {
          if (item?.slug && item?.id != null) bySlug.set(String(item.slug).trim().toLowerCase(), item.id);
        }
        existingByOrg.set(orgId, bySlug);
      }
      return existingByOrg.get(orgId);
    };

    const formResults = [];
    for (const form of matchingForms) {
      const slugMap = await getOrgFormsMap(form.organizationId);
      const existingId = slugMap.get(String(form.slug).trim().toLowerCase());
      const payload = {
        ...form,
        ...(existingId != null ? { id: existingId } : {}),
      };
      const saveRes = await request('/api/dxosForms:save', {
        method: 'POST',
        body: payload,
        allowStatuses: [409],
      });
      if (saveRes.status === 409) {
        existingByOrg.delete(form.organizationId);
        const refreshedMap = await getOrgFormsMap(form.organizationId);
        const recoveredId = refreshedMap.get(String(form.slug).trim().toLowerCase());
        if (recoveredId != null) {
          await request('/api/dxosForms:save', {
            method: 'POST',
            body: { ...form, id: recoveredId },
            allowStatuses: [409],
          });
          formResults.push({ organizationId: form.organizationId, slug: form.slug, action: 'updated', id: recoveredId });
        } else {
          formResults.push({ organizationId: form.organizationId, slug: form.slug, action: 'conflict_idempotent_ok' });
        }
      } else {
        formResults.push({
          organizationId: form.organizationId,
          slug: form.slug,
          action: existingId != null ? 'updated' : 'created',
          id: saveRes.data?.id ?? saveRes.json?.id ?? existingId ?? null,
        });
      }
    }
    summary.forms = { count: formResults.length, items: formResults };
  }

  if (onlySet.has('sla')) {
    const savedSlas = [];
    for (const orgId of cleanOrgs) {
      for (const sla of bp.slaPolicies) {
        await request('/api/latticeSla:savePolicy', {
          method: 'POST',
          body: { ...sla, organizationId: orgId },
        });
        savedSlas.push({ organizationId: orgId, targetCollection: sla.targetCollection });
      }
    }
    summary.sla = { count: savedSlas.length, items: savedSlas };
  }

  if (onlySet.has('broker')) {
    const subResults = [];
    for (const orgId of cleanOrgs) {
      const listRes = await request(`/api/dxosBroker:orionListSubscriptions?organizationId=${encodeURIComponent(orgId)}`);
      const existingKeys = new Set(
        unwrapItems(listRes.json)
          .map((item) => String(item?.subscriptionKey || '').trim())
          .filter(Boolean),
      );
      for (const sub of bp.orionSubscriptions) {
        if (existingKeys.has(sub.subscriptionKey)) {
          subResults.push({ organizationId: orgId, subscriptionKey: sub.subscriptionKey, action: 'existing' });
          continue;
        }
        const createRes = await request('/api/dxosBroker:orionCreateSubscription', {
          method: 'POST',
          body: { ...sub, organizationId: orgId },
          allowStatuses: [409],
        });
        subResults.push({
          organizationId: orgId,
          subscriptionKey: sub.subscriptionKey,
          action: createRes.status === 409 ? 'conflict_idempotent_ok' : 'created',
        });
      }
    }
    summary.broker = { count: subResults.length, items: subResults };
  }

  if (onlySet.has('vault')) {
    const savedConns = await provisionVaultConnectors(request, cleanOrgs, bp.vaultConnectors);
    summary.vault = { count: savedConns.length, items: savedConns };
  }

  return {
    result: 'PASS',
    origin: safeOrigin,
    only: cleanOnly,
    orgs: cleanOrgs,
    ...(selectedLlm ? { llm: selectedLlm } : {}),
    summary,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const out = await provisionCuulongPartB(args);
  console.log(JSON.stringify(out, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(JSON.stringify({ result: 'FAIL', error: err?.message || String(err) }));
    process.exitCode = 1;
  });
}
