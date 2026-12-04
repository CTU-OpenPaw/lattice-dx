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
const net = require('node:net');
const {
  OPTIONAL_STARTER_USERNAMES,
  validateAiProfilePayload,
  resolveDefaultOrganizationId,
} = require('./ai-schemas');
const {
  val,
  enforceProfileRoleLock,
} = require('./ai-sync');
const getProfileService = () => require('./ai-profile-service');
const { runWithTenantRls, runWithSystemRlsBypass } = require('./ai-rls');

const CONFIGURE_PLATFORM_ACTIONS = Object.freeze([
  // Group 1: Public Forms
  'form_list',
  'form_get',
  'form_save',
  'form_toggle',
  'form_delete',
  'form_list_submissions',
  // Group 2: M-of-N Approval Policies & Role Delegations
  'approval_list_policies',
  'approval_save_policy',
  'approval_delete_policy',
  'approval_evaluate_sla',
  'delegation_list',
  'delegation_create',
  'delegation_revoke',
  // Group 3: IIoT Broker & FIWARE Orion-LD
  'broker_list_devices',
  'broker_provision_device',
  'broker_revoke_device',
  'broker_list_orion_subscriptions',
  'broker_create_orion_subscription',
  'broker_toggle_orion_subscription',
  'broker_delete_orion_subscription',
  // Group 4: Business Packs, Event Subscriptions, Omnichannel Notify, Cold Snapshots
  'pack_list',
  'pack_install',
  'event_list_subscriptions',
  'event_save_subscription',
  'event_toggle_subscription',
  'event_delete_subscription',
  'event_replay_dlq',
  'notify_list_channels',
  'notify_test_send',
  'snapshot_freeze',
  'snapshot_list',
  // Group 5: Custom Personalized AI Employees
  'ai_list_profiles',
  'ai_save_profile',
  'ai_toggle_profile',
  'ai_delete_profile',
]);

const PROTO_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ORG_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const PROTECTED_CORE_AI_USERNAMES = new Set(['dxos-architect', 'dxos-coordinator']);
const RESERVED_AI_USERNAMES = new Set(['root', 'admin', 'system', 'anonymous', 'public']);
const FORBIDDEN_DELEGATION_ROLES = new Set(['root', 'admin', 'ldx_admin', 'ldx_sysadmin', 'anonymous', 'public']);

const ZERO_TRUST_SYSTEM_COLLECTIONS = new Set([
  'users',
  'roles',
  'permissions',
  'rolesUsers',
  'apiKeys',
  'applicationTokens',
  'applicationPlugins',
  'sessions',
  'authenticators',
  'migrations',
  'latticeConnectors',
  'latticeApiKeys',
  'latticePkiKeys',
  'latticeCryptoLedger',
  'latticeAiAuditLogs',
  'latticeAiApprovalQueue',
  'latticeAiMemory',
  'latticeAiProfiles',
  'latticeAiQuotaPolicies',
  'latticeAiQuotaUsage',
  'latticeUiSnapshots',
  'latticePublicForms',
  'latticePublicFormSubmissions',
  'latticeApprovalPolicies',
  'latticeApprovalRequests',
  'latticeDelegations',
  'latticeWebhookSubscriptions',
  'latticeWebhookDeliveries',
  'latticeNotificationDeliveries',
  'latticeFrozenSnapshots',
]);
const ZERO_TRUST_SYSTEM_COLLECTIONS_LOWER = new Set(
  [...ZERO_TRUST_SYSTEM_COLLECTIONS].map((c) => c.toLowerCase()),
);

const SENSITIVE_OUTPUT_KEY_RE = /^(?:mqttPassword|password|secret|secrets|encryptedSecretsJson|secretsEncrypted|encryptedSigningSecret|signingSecret|apiKey|api_key|botToken|accessToken|refreshToken|clientSecret|webhookSecret|privateKey|privateKeyPem|encryptedPrivateKey|accessTokenHash|statusTokenHash|token)$/i;

const SSRF_BLOCKED_IP_RE = /^(?:0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|\[?::1\]?|\[?::\]?|\[?::ffff:.*|fe80:.*|fc00:.*|fd00:.*)$/i;
const SSRF_BLOCKED_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  '0.0.0.0',
  '169.254.169.254',
  '100.100.100.200',
  'metadata.google.internal',
  'metadata.azure.com',
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertNoProtoKeys(node, failTool, depth = 0) {
  if (node == null || typeof node !== 'object') return;
  if (depth > 20) {
    throw failTool('PLATFORM_PAYLOAD_TOO_DEEP', 400, 'Dữ liệu cấu hình vượt quá độ sâu cho phép.');
  }
  if (Array.isArray(node)) {
    for (const item of node) assertNoProtoKeys(item, failTool, depth + 1);
    return;
  }
  for (const key of Object.getOwnPropertyNames(node)) {
    if (PROTO_POLLUTION_KEYS.has(key)) {
      throw failTool('PLATFORM_PROTO_POLLUTION_BLOCKED', 400, `Phát hiện khóa đối tượng bị cấm: "${key}".`);
    }
    assertNoProtoKeys(node[key], failTool, depth + 1);
  }
}

function cloneCleanPlain(node, depth = 0) {
  if (depth > 20 || node == null) return node;
  if (node instanceof Date) return node.toISOString();
  if (typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map((item) => cloneCleanPlain(item, depth + 1));
  const out = {};
  for (const key of Object.keys(node)) {
    if (PROTO_POLLUTION_KEYS.has(key)) continue;
    out[key] = cloneCleanPlain(node[key], depth + 1);
  }
  return out;
}

function stripSensitiveFields(node, depth = 0) {
  if (depth > 16 || node == null) return node;
  if (node instanceof Date) return node.toISOString();
  if (typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map((item) => stripSensitiveFields(item, depth + 1));
  const out = {};
  for (const [key, entry] of Object.entries(node)) {
    if (PROTO_POLLUTION_KEYS.has(key)) continue;
    if (SENSITIVE_OUTPUT_KEY_RE.test(key)) continue;
    out[key] = stripSensitiveFields(entry, depth + 1);
  }
  return out;
}

function isZeroTrustForbiddenCollection(name) {
  const clean = String(name || '').trim();
  if (!clean) return true;
  return ZERO_TRUST_SYSTEM_COLLECTIONS.has(clean) || ZERO_TRUST_SYSTEM_COLLECTIONS_LOWER.has(clean.toLowerCase());
}

function assertSafeTargetCollection(collectionName, failTool, { allowCustomOnly = false, allowlistSet = null } = {}) {
  const clean = String(collectionName || '').trim();
  if (!clean || isZeroTrustForbiddenCollection(clean)) {
    throw failTool(
      'ZERO_TRUST_COLLECTION_FORBIDDEN',
      403,
      `Bảng hệ thống/bảo mật "${clean || '(empty)'}" bị cấm truy cập qua dxos_configure_platform.`,
    );
  }
  const isCustom = /^latticeCustom[A-Z][A-Za-z0-9]{1,40}$/.test(clean);
  if (allowCustomOnly && !isCustom) {
    throw failTool('COLLECTION_FORBIDDEN', 403, `Chỉ cho phép collection tùy chỉnh latticeCustom* (nhận được "${clean}").`);
  }
  if (allowlistSet && !allowlistSet.has(clean) && !isCustom) {
    throw failTool('COLLECTION_NOT_ALLOWLISTED', 403, `Bảng "${clean}" không nằm trong danh sách được phép cho thao tác này.`);
  }
  return clean;
}

function isBlockedIpv4(host) {
  const parts = String(host || '').split('.');
  if (parts.length !== 4 || !parts.every((p) => /^(?:0|[1-9]\d{0,2})$/.test(p))) return false;
  const octets = parts.map(Number);
  if (octets.some((n) => n < 0 || n > 255)) return true;
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function parseIpv6Hextets(rawAddr) {
  let addr = String(rawAddr || '').toLowerCase().replace(/^\[|\]$/g, '');
  const zoneIdx = addr.indexOf('%');
  if (zoneIdx >= 0) addr = addr.slice(0, zoneIdx);
  if (!addr || !addr.includes(':')) return null;

  const doubleColonParts = addr.split('::');
  if (doubleColonParts.length > 2) return null;

  const expandSide = (side, isRight) => {
    if (!side) return [];
    const tokens = side.split(':');
    const out = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i];
      if (tok.includes('.')) {
        if (i !== tokens.length - 1 || (doubleColonParts.length === 2 && !isRight)) return null;
        const octs = tok.split('.');
        if (octs.length !== 4 || !octs.every((o) => /^(?:0|[1-9]\d{0,2})$/.test(o) && Number(o) <= 255)) return null;
        const [a, b, c, d] = octs.map(Number);
        out.push(((a << 8) | b) & 0xffff, ((c << 8) | d) & 0xffff);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        out.push(parseInt(tok, 16));
      }
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = expandSide(doubleColonParts[0], true);
    return groups && groups.length === 8 ? groups : null;
  }
  const left = expandSide(doubleColonParts[0], false);
  const right = expandSide(doubleColonParts[1], true);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array(missing).fill(0), ...right];
}

function hextetsToIpv4(hi, lo) {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function isBlockedIpv6(rawHost) {
  const bareHost = String(rawHost || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!bareHost.includes(':')) return false;
  if (bareHost.includes('%')) return true;
  const h = parseIpv6Hextets(bareHost);
  if (!h) return true;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = h;
  const isAllZeroPrefix5 = h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0;
  if (isAllZeroPrefix5 && h5 === 0 && h6 === 0 && (h7 === 0 || h7 === 1)) return true;
  if (isAllZeroPrefix5 && h5 === 0xffff) return true;
  if (isAllZeroPrefix5 && h5 === 0 && isBlockedIpv4(hextetsToIpv4(h6, h7))) return true;
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0xffff && h5 === 0) return true;
  if (h0 === 0x0064 && h1 === 0xff9b && (h2 === 0 || h2 === 1)) return true;
  if (h0 === 0x2002 && (h1 === 0 || isBlockedIpv4(hextetsToIpv4(h1, h2)))) return true;
  if ((h0 & 0xffc0) === 0xfe80) return true;
  if ((h0 & 0xfe00) === 0xfc00) return true;
  if ((h0 & 0xff00) === 0xff00) return true;
  if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) return true;
  if (h0 === 0x2001 && h1 === 0x0db8) return true;
  return false;
}

function assertSafeHttpEndpointUrl(rawUrl, failTool, { allowInternalStack = false } = {}) {
  const str = String(rawUrl || '').trim();
  if (!str || str.length > 2048 || /[\u0000-\u001f\u007f\s]/.test(str)) {
    throw failTool('CONNECTOR_URL_UNSAFE', 400, 'URL callback/endpoint không hợp lệ.');
  }
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    throw failTool('CONNECTOR_URL_UNSAFE', 400, 'Định dạng URL không hợp lệ.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw failTool('CONNECTOR_URL_UNSAFE', 400, 'Chỉ cho phép giao thức http:// hoặc https://.');
  }
  if (parsed.username || parsed.password) {
    throw failTool('CONNECTOR_URL_UNSAFE', 400, 'Không được nhúng thông tin xác thực trong URL.');
  }
  const authMatch = str.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#]+)/);
  const rawAuthority = authMatch ? authMatch[1] : '';
  const rawHost = rawAuthority.startsWith('[')
    ? rawAuthority.slice(0, rawAuthority.indexOf(']') + 1)
    : rawAuthority.split(':')[0];
  const rawBare = String(rawHost || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host || !rawBare || /^(?:\d+|0x[0-9a-f]+)$/i.test(rawBare) || /(?:^|\.)0\d+/.test(rawBare)) {
    throw failTool('CONNECTOR_URL_UNSAFE', 400, 'Chặn hostname dạng số, hex hoặc octal (SSRF).');
  }
  const stackHosts = new Set(['n8n', 'orion-ld', 'nocobase', 'lattice-dx-n8n', 'lattice-dx-orion-ld']);
  if (allowInternalStack && stackHosts.has(host)) {
    return parsed.toString();
  }
  if (
    SSRF_BLOCKED_HOSTS.has(host)
    || SSRF_BLOCKED_HOSTS.has(rawBare)
    || SSRF_BLOCKED_IP_RE.test(host)
    || (!host.includes('.') && !host.includes(':'))
    || (net.isIPv4(host) && isBlockedIpv4(host))
    || (net.isIPv4(rawBare) && isBlockedIpv4(rawBare))
    || ((host.includes(':') || net.isIPv6(host)) && isBlockedIpv6(host))
    || ((rawBare.includes(':') || net.isIPv6(rawBare)) && isBlockedIpv6(rawBare))
    || host.endsWith('.localhost')
    || host.endsWith('.local')
    || host.endsWith('.internal')
  ) {
    throw failTool('CONNECTOR_URL_UNSAFE', 400, `Chặn địa chỉ nội bộ/metadata/loopback "${host}" theo chính sách SSRF.`);
  }
  return parsed.toString();
}

function loadCrossPluginModule(pluginDir, serverSubpath) {
  const inDist = __dirname.includes(`${path.sep}dist${path.sep}`);
  const pkgName = `@latticedx/${pluginDir}`;
  const candidates = inDist
    ? [
        `${pkgName}/dist/server/${serverSubpath}`,
        `${pkgName}/src/server/${serverSubpath}`,
        `../../../${pluginDir}/dist/server/${serverSubpath}`,
        `../../../${pluginDir}/src/server/${serverSubpath}`,
      ]
    : [
        `${pkgName}/src/server/${serverSubpath}`,
        `../../../${pluginDir}/src/server/${serverSubpath}`,
        `../../../${pluginDir}/dist/server/${serverSubpath}`,
      ];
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

function buildSubCtx(ctx, db, actor, orgId, method, params) {
  const roles = Array.isArray(actor?.roleNames) && actor.roleNames.length
    ? [...actor.roleNames]
    : (actor?.isRoot ? ['root'] : ['admin']);
  return {
    method,
    ...(method === 'GET' ? { query: { ...params, organizationId: orgId } } : {}),
    app: ctx?.app,
    db,
    dataSource: ctx?.dataSource || ctx?.app?.mainDataSource,
    state: {
      ...(ctx?.state || {}),
      currentUser: ctx?.state?.currentUser || ctx?.auth?.user || { id: actor.userId, username: actor.username },
      currentRoles: roles,
      currentRole: actor.isRoot ? 'root' : (roles[0] || 'admin'),
    },
    auth: ctx?.auth,
    action: {
      actionName: 'configurePlatform',
      params: {
        organizationId: orgId,
        ...params,
        ...(method === 'POST' ? { values: { organizationId: orgId, ...params } } : {}),
      },
      mergeParams(patch) {
        if (patch && typeof patch === 'object') Object.assign(this.params, patch);
      },
    },
    request: {
      headers: ctx?.headers || ctx?.request?.headers || {},
      body: method === 'POST' ? { organizationId: orgId, ...params, values: { organizationId: orgId, ...params } } : {},
    },
    headers: ctx?.headers || ctx?.request?.headers || {},
    body: null,
    throw(status, msg) {
      throw Object.assign(new Error(msg || 'Action failed'), { status, code: 'HOST_ACTION_ERROR' });
    },
  };
}

async function callResourceOrHandler(ctx, db, actor, orgId, {
  resourceName,
  actionName,
  method = 'POST',
  params = {},
  fallbackHandler = null,
  invokeResourceAction,
  safeGetResource,
  failTool,
}) {
  const res = typeof safeGetResource === 'function' ? safeGetResource(ctx, resourceName) : null;
  const hasAction = Boolean(res?.actions?.get?.(actionName)?.handler || res?.actions?.[actionName]);
  if (hasAction && typeof invokeResourceAction === 'function') {
    const delegatedCtx = {
      ...ctx,
      state: {
        ...(ctx?.state || {}),
        currentRoles: Array.isArray(actor?.roleNames) && actor.roleNames.length ? actor.roleNames : (actor.isRoot ? ['root'] : ['admin']),
        currentRole: actor.isRoot ? 'root' : (actor?.roleNames?.[0] || 'admin'),
      },
    };
    return invokeResourceAction(delegatedCtx, resourceName, actionName, {
      method,
      organizationId: orgId,
      ...params,
      ...(method === 'POST' ? { values: { organizationId: orgId, ...params } } : {}),
    });
  }
  if (typeof fallbackHandler === 'function') {
    const subCtx = buildSubCtx(ctx, db, actor, orgId, method, params);
    await fallbackHandler(subCtx, async () => {});
    if (subCtx.status && subCtx.status >= 400) {
      throw failTool('PLATFORM_ACTION_ERROR', subCtx.status, subCtx.body?.errors?.[0]?.message || `${resourceName}:${actionName} failed`);
    }
    return subCtx.body?.data || subCtx.body || {};
  }
  throw failTool('PLATFORM_SERVICE_UNAVAILABLE', 503, `Dịch vụ ${resourceName}:${actionName} chưa sẵn sàng.`);
}

function buildFormsFallbackActions(db) {
  const mod = loadCrossPluginModule('plugin-lattice-foundation', 'public-forms');
  return mod?.createDxosFormsActions ? mod.createDxosFormsActions(db) : null;
}

function buildApprovalsModule() {
  return loadCrossPluginModule('plugin-lattice-foundation', 'approval-engine');
}

function buildDelegationsFallbackActions(db) {
  const mod = loadCrossPluginModule('plugin-dxos-studio', 'delegation-engine');
  return mod?.createDxosDelegationsActions ? mod.createDxosDelegationsActions(db) : null;
}

function buildBrokerFallbackActions(db) {
  const mod = loadCrossPluginModule('plugin-dxos-blocks', 'broker-control');
  return mod?.createDxosBrokerActions ? mod.createDxosBrokerActions(db) : null;
}

function buildDomainPacksModule() {
  return loadCrossPluginModule('plugin-dxos-studio', 'domain-packs');
}

function buildEventBusModule() {
  return loadCrossPluginModule('plugin-lattice-foundation', 'event-bus');
}

function buildNotifyModule() {
  return loadCrossPluginModule('plugin-lattice-foundation', 'omnichannel-notify');
}

function buildDataGovModule() {
  return loadCrossPluginModule('plugin-lattice-foundation', 'data-governance');
}

const DEFAULT_ORION_NOTIFICATION_ENDPOINT = 'http://nocobase/api/dxosBroker:orionNotify';

const FORM_FIELD_TYPE_ALIASES = Object.freeze({
  textarea: 'text',
  longtext: 'text',
  richtext: 'text',
  bool: 'boolean',
  int: 'integer',
});

function normalizePublicFormFields(rawFields) {
  if (!Array.isArray(rawFields)) return [];
  return rawFields.map((field) => {
    if (!isPlainObject(field)) return field;
    const out = { ...field };
    if (typeof out.type === 'string') {
      const mapped = FORM_FIELD_TYPE_ALIASES[out.type.trim().toLowerCase()];
      if (mapped) out.type = mapped;
    }
    if (typeof out.fieldType === 'string') {
      const mapped = FORM_FIELD_TYPE_ALIASES[out.fieldType.trim().toLowerCase()];
      if (mapped) out.fieldType = mapped;
    }
    return out;
  });
}

function buildFormSavePayload(args, failTool) {
  const formsMod = loadCrossPluginModule('plugin-lattice-foundation', 'public-forms');
  const allowlist = formsMod?.PUBLIC_FORM_ALLOWLIST_COLLECTIONS || new Set([
    'latticeRequests',
    'latticeOrders',
    'latticeServiceTickets',
    'latticeParaDocuments',
    'latticeIncidentCases',
    'latticeLocations',
    'latticeAssets',
    'latticeAgentProposals',
  ]);
  if (args.accessToken !== undefined || args.accessTokenHash !== undefined || args.rotateToken !== undefined) {
    throw failTool('ZERO_TRUST_TOKEN_FORBIDDEN', 403, 'dxos_configure_platform không được phép đọc, tạo hoặc xoay access token thô của Public Form.');
  }
  const targetCollection = assertSafeTargetCollection(args.targetCollection, failTool, { allowlistSet: allowlist });
  const rawFields = args.allowedFieldsJson ?? args.fieldsJson ?? args.fields;
  const rawDefaults = args.defaultValuesJson ?? args.defaults;
  const active = args.active !== undefined ? Boolean(args.active) : (args.enabled !== undefined ? Boolean(args.enabled) : true);
  const requireAccessToken = args.requireAccessToken !== undefined
    ? Boolean(args.requireAccessToken)
    : (args.requireToken !== undefined ? Boolean(args.requireToken) : false);

  return {
    ...(args.id != null ? { id: Number(args.id) } : {}),
    slug: String(args.slug || args.formKey || '').trim().toLowerCase(),
    title: String(args.title || args.name || '').trim(),
    description: typeof args.description === 'string' ? args.description : '',
    targetCollection,
    allowedFieldsJson: normalizePublicFormFields(rawFields),
    ...(rawDefaults !== undefined ? { defaultValuesJson: rawDefaults } : {}),
    requireAccessToken,
    ...(args.honeypotField ? { honeypotField: String(args.honeypotField).trim() } : {}),
    ...(args.rateLimitPerMinute != null ? { rateLimitPerMinute: Number(args.rateLimitPerMinute) } : {}),
    ...(args.workflowRuleKey !== undefined ? { workflowRuleKey: args.workflowRuleKey } : {}),
    active,
  };
}

function buildApprovalPolicyPayload(args, failTool) {
  if (args.allowSelfApproval === true) {
    throw failTool('SELF_APPROVAL_BYPASS_FORBIDDEN', 403, 'Chính sách Zero-Trust nghiêm cấm bật allowSelfApproval=true.');
  }
  const targetCollection = assertSafeTargetCollection(args.targetCollection, failTool);

  let slaMinutes = 1440;
  if (args.slaMinutes !== undefined && args.slaMinutes !== null) {
    slaMinutes = Number(args.slaMinutes);
  } else if (args.slaHours !== undefined && args.slaHours !== null) {
    slaMinutes = Math.round(Number(args.slaHours) * 60);
  }
  if (!Number.isInteger(slaMinutes) || slaMinutes < 1 || slaMinutes > 43200) {
    throw failTool('APPROVAL_SLA_INVALID', 400, 'slaMinutes phải là số nguyên từ 1 đến 43200 (hoặc slaHours hợp lệ).');
  }

  const defaultEscalateRole = String(args.escalateToRole || 'ldx_director').trim() || 'ldx_director';
  if (FORBIDDEN_DELEGATION_ROLES.has(defaultEscalateRole.toLowerCase())) {
    throw failTool('APPROVAL_ROLE_INVALID', 400, `Không được đặt escalateToRole là vai trò đặc quyền "${defaultEscalateRole}".`);
  }

  const normalizeMode = (rawMode) => {
    const m = String(rawMode || 'sequential').trim().toLowerCase();
    if (m === 'parallel_m_of_n' || m === 'parallel' || m === 'm_of_n') return 'parallel';
    return 'sequential';
  };

  let stagesJson = null;
  const rawStages = args.stagesJson ?? args.stages ?? args.tiers;
  if (Array.isArray(rawStages) && rawStages.length > 0) {
    stagesJson = rawStages.map((tier, idx) => {
      const mode = normalizeMode(tier.mode ?? tier.approvalMode ?? args.approvalMode);
      const approverRoles = Array.isArray(tier.approverRoles) ? tier.approverRoles.map((r) => String(r || '').trim()).filter(Boolean) : [];
      const approverUserIds = Array.isArray(tier.approverUserIds) ? tier.approverUserIds.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
      if (!approverRoles.length && !approverUserIds.length) {
        throw failTool('APPROVAL_STAGES_INVALID', 400, `Tầng duyệt #${idx + 1} cần ít nhất 1 approverRoles hoặc approverUserIds.`);
      }
      for (const rn of approverRoles) {
        if (rn === 'anonymous' || rn === 'public') {
          throw failTool('APPROVAL_ROLE_INVALID', 400, `Vai trò "${rn}" không hợp lệ trong quy trình duyệt.`);
        }
      }
      const reqCount = tier.requiredApprovals !== undefined ? Number(tier.requiredApprovals) : (mode === 'sequential' ? 1 : 1);
      const totalApprovers = approverRoles.length || approverUserIds.length;
      if (!Number.isInteger(reqCount) || reqCount < 1 || (totalApprovers > 0 && reqCount > totalApprovers)) {
        throw failTool('APPROVAL_QUORUM_INVALID', 400, `requiredApprovals (${reqCount}) phải thỏa 1 <= M <= số lượng vai trò/người duyệt (${totalApprovers}).`);
      }
      const tierSla = tier.slaMinutes != null
        ? Number(tier.slaMinutes)
        : (tier.slaHours != null ? Math.round(Number(tier.slaHours) * 60) : slaMinutes);
      if (!Number.isInteger(tierSla) || tierSla < 1 || tierSla > 43200) {
        throw failTool('APPROVAL_SLA_INVALID', 400, `Tầng duyệt #${idx + 1}: slaMinutes phải là số nguyên từ 1 đến 43200.`);
      }
      const tierEscalateRole = String(tier.escalateToRole || defaultEscalateRole).trim() || defaultEscalateRole;
      if (FORBIDDEN_DELEGATION_ROLES.has(tierEscalateRole.toLowerCase())) {
        throw failTool('APPROVAL_ROLE_INVALID', 400, `Tầng duyệt #${idx + 1}: không được đặt escalateToRole là vai trò đặc quyền "${tierEscalateRole}".`);
      }
      return {
        name: String(tier.name || `Tầng duyệt ${idx + 1}`).trim(),
        mode,
        requiredApprovals: mode === 'sequential' ? 1 : reqCount,
        approverRoles,
        ...(approverUserIds.length ? { approverUserIds } : {}),
        slaMinutes: tierSla,
        escalateToRole: tierEscalateRole,
        allowDelegation: tier.allowDelegation !== false,
      };
    });
  } else {
    const mode = normalizeMode(args.approvalMode);
    const approverRoles = Array.isArray(args.approverRoles)
      ? args.approverRoles.map((r) => String(r || '').trim()).filter(Boolean)
      : [];
    if (!approverRoles.length) {
      throw failTool('APPROVAL_STAGES_INVALID', 400, 'Cần cung cấp approverRoles hoặc tiers/stagesJson cho chính sách phê duyệt.');
    }
    for (const rn of approverRoles) {
      if (rn === 'anonymous' || rn === 'public') {
        throw failTool('APPROVAL_ROLE_INVALID', 400, `Vai trò "${rn}" không hợp lệ.`);
      }
    }
    const reqCount = args.requiredApprovals !== undefined ? Number(args.requiredApprovals) : 1;
    if (!Number.isInteger(reqCount) || reqCount < 1 || reqCount > approverRoles.length) {
      throw failTool('APPROVAL_QUORUM_INVALID', 400, `requiredApprovals (${reqCount}) phải nằm trong [1, ${approverRoles.length}].`);
    }
    stagesJson = [{
      name: String(args.stageName || args.name || 'Phê duyệt chính').trim(),
      mode,
      requiredApprovals: mode === 'sequential' ? 1 : reqCount,
      approverRoles,
      slaMinutes,
      escalateToRole: defaultEscalateRole,
      allowDelegation: args.allowDelegation !== false,
    }];
  }

  return {
    policyKey: String(args.policyKey || '').trim().toLowerCase(),
    name: String(args.name || args.title || args.policyKey || '').trim(),
    ...(args.description !== undefined ? { description: args.description } : {}),
    targetCollection,
    triggerOperation: String(args.triggerOperation || 'submit').trim().toLowerCase(),
    stagesJson,
    allowSelfApproval: false,
    slaMinutes,
    escalateToRole: defaultEscalateRole,
    ...(Array.isArray(args.notifyChannels) ? { notifyChannels: args.notifyChannels } : {}),
    ...(isPlainObject(args.conditionJson) ? { conditionJson: args.conditionJson } : {}),
    ...(args.priority != null ? { priority: Number(args.priority) } : {}),
    active: args.active !== undefined ? Boolean(args.active) : (args.enabled !== undefined ? Boolean(args.enabled) : true),
  };
}

async function resolveDelegateUserId(db, organizationId, args, failTool) {
  if (args.delegateUserId != null && Number.isInteger(Number(args.delegateUserId)) && Number(args.delegateUserId) > 0) {
    return Number(args.delegateUserId);
  }
  const username = String(args.delegateUsername || '').trim();
  if (!username) {
    throw failTool('DELEGATION_USER_REQUIRED', 400, 'Cần delegateUserId hoặc delegateUsername để tạo ủy quyền.');
  }
  const usersRepo = db?.getRepository?.('users');
  if (usersRepo && typeof usersRepo.findOne === 'function') {
    const userRow = await usersRepo.findOne({ filter: { username } }).catch(() => null);
    const uid = val(userRow, 'id');
    if (uid != null && Number(uid) > 0) return Number(uid);
  }
  const empRepo = db?.getRepository?.('latticeEmployees');
  if (empRepo && typeof empRepo.find === 'function') {
    const emps = (await empRepo.find({ filter: { organizationId, active: true }, appends: ['user'], limit: 200 }).catch(() => [])) || [];
    const hit = emps.find((e) => {
      const u = val(e, 'user');
      return String(val(u, 'username') || '').toLowerCase() === username.toLowerCase()
        || String(val(e, 'code') || '').toLowerCase() === username.toLowerCase()
        || String(val(e, 'email') || '').toLowerCase() === username.toLowerCase();
    });
    const uid = val(hit, 'userId') ?? val(val(hit, 'user'), 'id');
    if (uid != null && Number(uid) > 0) return Number(uid);
  }
  throw failTool('DELEGATE_USER_NOT_FOUND', 404, `Không tìm thấy người dùng "${username}" trong tổ chức.`);
}

async function assertSafeDelegationRole(db, roleName, failTool) {
  const clean = String(roleName || '').trim();
  if (!clean || FORBIDDEN_DELEGATION_ROLES.has(clean.toLowerCase())) {
    throw failTool('DELEGATION_ESCALATION_FORBIDDEN', 403, `Không được ủy quyền vai trò quản trị/đặc quyền "${clean}".`);
  }
  const rolesRepo = db?.getRepository?.('roles');
  if (rolesRepo && typeof rolesRepo.findOne === 'function') {
    const row = await rolesRepo.findOne({ filter: { name: clean } }).catch(() => null);
    if (row) {
      const snippets = val(row, 'snippets');
      const elevated = val(row, 'allowAll') === true
        || val(row, 'allowConfigure') === true
        || (Array.isArray(snippets) && snippets.some((s) => /^(?:pm|acl|app|ui|\*)(?:[.:]|$)/.test(String(s || '').toLowerCase())));
      if (elevated) {
        throw failTool('DELEGATION_ESCALATION_FORBIDDEN', 403, `Không được ủy quyền vai trò có đặc quyền hệ thống "${clean}".`);
      }
    }
  }
  return clean;
}

async function lookupNonSecretConnectorMeta(db, organizationId, connectorKey, failTool) {
  const key = String(connectorKey || '').trim().toLowerCase();
  if (!key) return null;
  const connRepo = db?.getRepository?.('latticeConnectors');
  if (!connRepo) {
    throw failTool('VAULT_UNAVAILABLE', 503, 'Repository latticeConnectors chưa sẵn sàng.');
  }
  const row = typeof connRepo.findOne === 'function'
    ? await connRepo.findOne({ filter: { organizationId, connectorKey: key } }).catch(() => null)
    : (((await connRepo.find?.({ filter: { organizationId, connectorKey: key }, limit: 1 })) || [])[0] || null);
  if (!row || val(row, 'organizationId') !== organizationId) {
    throw failTool('CONNECTOR_NOT_FOUND', 404, `Không tìm thấy connector "${key}" trong tổ chức.`);
  }
  return {
    id: Number(val(row, 'id')),
    connectorKey: String(val(row, 'connectorKey') || key),
    connectorType: String(val(row, 'connectorType') || ''),
    appType: String(val(row, 'appType') || ''),
    baseUrl: String(val(row, 'baseUrl') || '').trim(),
    active: val(row, 'active') !== false,
  };
}

function createConfigurePlatformTool(deps) {
  const {
    failTool,
    safeGetResource,
    invokeResourceAction,
    createAuditedTool,
    ADMIN_BUILDER_TOOL_NAMES,
  } = deps;

  return createAuditedTool({
    name: 'dxos_configure_platform',
    adminOnly: true,
    defaultPermission: 'ASK',
    introduction: {
      title: 'Cấu hình Hệ thống Toàn diện DX-OS (Zero-Trust)',
      about: 'Quản trị Public Forms (/v/form/:slug), Chính sách Phê duyệt M-of-N & Ủy quyền vai trò, IIoT Broker & FIWARE Orion-LD, Business Packs, Event Webhooks, Omnichannel Notify, Cold Snapshots và Nhân sự AI Cá nhân hóa.',
    },
    description: 'Zero-Trust Admin Platform Configurator covering 5 subsystems: Public Forms (form_list/get/save/toggle/delete/list_submissions), Approval Policies & Role Delegations (approval_*, delegation_*), IIoT Broker & Orion-LD (broker_*), Business Packs / Event Webhooks / Omnichannel Notify / Cold Snapshots (pack_*, event_*, notify_*, snapshot_*), and Custom Personalized AI Employees (ai_list_profiles, ai_save_profile, ai_toggle_profile, ai_delete_profile). Never reads or exposes raw Vault secrets or PKI private keys.',
    schema: {
      description: 'Unified Zero-Trust Platform Configuration command.',
      properties: {
        action: {
          type: 'string',
          required: true,
          enum: CONFIGURE_PLATFORM_ACTIONS,
        },
        organizationId: { type: 'string', maxLength: 80 },
        dryRun: { type: 'boolean', default: false },
        id: { type: 'integer' },
        goal: { type: 'string', maxLength: 1000 },
        publicRoute: { type: 'string', maxLength: 120 },
        portalSlug: { type: 'string', maxLength: 80 },
        // Public Forms
        slug: { type: 'string', maxLength: 80 },
        formKey: { type: 'string', maxLength: 80 },
        title: { type: 'string', maxLength: 180 },
        name: { type: 'string', maxLength: 180 },
        description: { type: 'string', maxLength: 2000 },
        targetCollection: { type: 'string', maxLength: 80 },
        allowedFieldsJson: { type: 'array', items: { type: 'object' } },
        fields: { type: 'array', items: { type: 'object' } },
        fieldsJson: { type: 'array', items: { type: 'object' } },
        defaultValuesJson: { type: 'object' },
        defaults: { type: 'object' },
        requireAccessToken: { type: 'boolean' },
        requireToken: { type: 'boolean' },
        accessToken: { type: 'string', maxLength: 128 },
        accessTokenHash: { type: 'string', maxLength: 128 },
        rotateToken: { type: 'boolean' },
        honeypotField: { type: 'string', maxLength: 64 },
        rateLimitPerMinute: { type: 'integer' },
        workflowRuleKey: { type: 'string', maxLength: 128 },
        formId: { type: 'integer' },
        status: { type: 'string', maxLength: 64 },
        search: { type: 'string', maxLength: 120 },
        page: { type: 'integer' },
        pageSize: { type: 'integer' },
        limit: { type: 'integer' },
        // Approval Policies & Delegations
        policyKey: { type: 'string', maxLength: 64 },
        policyId: { type: 'integer' },
        triggerOperation: { type: 'string', maxLength: 32 },
        stageName: { type: 'string', maxLength: 120 },
        allowDelegation: { type: 'boolean' },
        approvalMode: { type: 'string', enum: ['sequential', 'parallel', 'parallel_m_of_n'] },
        requiredApprovals: { type: 'integer' },
        approverRoles: { type: 'array', items: { type: 'string' } },
        tiers: { type: 'array', items: { type: 'object' } },
        stagesJson: { type: 'array', items: { type: 'object' } },
        stages: { type: 'array', items: { type: 'object' } },
        slaMinutes: { type: 'integer' },
        slaHours: { type: 'number' },
        escalateToRole: { type: 'string', maxLength: 64 },
        allowSelfApproval: { type: 'boolean' },
        conditionJson: { type: 'object' },
        notifyChannels: { type: 'array', items: { type: 'string' } },
        priority: { type: 'integer' },
        delegationUid: { type: 'string', maxLength: 64 },
        delegateUserId: { type: 'integer' },
        delegateUsername: { type: 'string', maxLength: 80 },
        delegatorUserId: { type: 'integer' },
        roleName: { type: 'string', maxLength: 64 },
        scopeCollection: { type: 'string', maxLength: 80 },
        reason: { type: 'string', maxLength: 500 },
        startsAt: { type: 'string', maxLength: 64 },
        endsAt: { type: 'string', maxLength: 64 },
        durationHours: { type: 'number' },
        durationDays: { type: 'number' },
        // IIoT Broker & Orion-LD
        deviceKey: { type: 'string', maxLength: 64 },
        assetId: { type: 'integer' },
        assetEntityId: { type: 'string', maxLength: 200 },
        mqttClientId: { type: 'string', maxLength: 128 },
        metadataJson: { type: 'object' },
        subscriptionKey: { type: 'string', maxLength: 64 },
        entityType: { type: 'string', maxLength: 80 },
        entityTypes: { type: 'array', items: { type: 'string' } },
        watchedAttributes: { type: 'array', items: { type: 'string' } },
        watchedAttrs: { type: 'array', items: { type: 'string' } },
        notificationUrl: { type: 'string', maxLength: 512, description: `Webhook/HTTP callback URL (defaults to "${DEFAULT_ORION_NOTIFICATION_ENDPOINT}" when omitted on broker_create_orion_subscription).` },
        callbackUrl: { type: 'string', maxLength: 512, description: `Alias of notificationUrl (defaults to "${DEFAULT_ORION_NOTIFICATION_ENDPOINT}" when omitted on broker_create_orion_subscription).` },
        notificationEndpoint: { type: 'string', maxLength: 512, description: `Orion-LD notification endpoint URL (defaults to "${DEFAULT_ORION_NOTIFICATION_ENDPOINT}" when omitted).` },
        throttling: { type: 'integer' },
        throttlingSec: { type: 'integer' },
        // Business Packs, Events, Notify, Cold Snapshots
        packKey: { type: 'string', enum: ['cmms-maintenance', 'coldchain-partner-settlement'] },
        options: { type: 'object' },
        connectorKey: { type: 'string', maxLength: 64 },
        connectorId: { type: 'integer' },
        targetUrl: { type: 'string', maxLength: 512 },
        path: { type: 'string', maxLength: 200 },
        eventType: { type: 'string', maxLength: 255 },
        eventPattern: { type: 'string', maxLength: 255 },
        subscriptionId: { type: 'integer' },
        eventId: { type: 'string', maxLength: 128 },
        deliveryIds: { type: 'array', items: { type: 'integer' } },
        channel: { type: 'string', maxLength: 40 },
        channels: { type: 'array', items: { type: 'string' } },
        target: { type: 'string', maxLength: 255 },
        body: { type: 'string', maxLength: 4000 },
        collectionName: { type: 'string', maxLength: 80 },
        sourceCollection: { type: 'string', maxLength: 80 },
        collection: { type: 'string', maxLength: 80 },
        recordId: { type: 'integer' },
        tag: { type: 'string', maxLength: 120 },
        tier: { type: 'string', enum: ['cold', 'warm'] },
        retentionDays: { type: 'integer' },
        filter: { type: 'object' },
        coldStorageUri: { type: 'string', maxLength: 512 },
        // Custom Personalized AI Employees
        username: { type: 'string', maxLength: 64 },
        nickname: { type: 'string', maxLength: 120 },
        bio: { type: 'string', maxLength: 1000 },
        position: { type: 'string', maxLength: 120 },
        departmentScope: { type: 'string', maxLength: 80 },
        avatar: { type: 'string', maxLength: 80 },
        greeting: { type: 'string', maxLength: 1000 },
        systemPrompt: { type: 'string', maxLength: 8000 },
        allowedRoles: { type: 'array', items: { type: 'string' } },
        portalBindings: { type: 'array', items: { type: 'string' } },
        toolPermissions: { type: 'object' },
        quickPrompts: { type: 'array', items: { type: 'object' } },
        mcpServers: { type: 'array', items: { type: 'object' } },
        llmService: { type: 'string', maxLength: 80 },
        modelService: { type: 'string', maxLength: 80 },
        modelName: { type: 'string', maxLength: 120 },
        autoBindActiveLlm: { type: 'boolean', default: true },
        active: { type: 'boolean' },
        enabled: { type: 'boolean' },
      },
      additionalProperties: false,
    },
    async run(ctx, db, actor, args) {
      assertNoProtoKeys(args, failTool);

      const requestedOrg = args.organizationId != null ? String(args.organizationId).trim() : '';
      if (requestedOrg) {
        if (!ORG_ID_RE.test(requestedOrg) || requestedOrg.toLowerCase() === 'all') {
          throw failTool('AI_ORG_INVALID', 400, 'organizationId không hợp lệ.');
        }
        if (!actor.isRoot && requestedOrg !== actor.organizationId) {
          throw failTool('DXOS_ORG_MISMATCH', 403, 'Không được phép cấu hình tài nguyên thuộc tổ chức khác.');
        }
      }
      const orgId = (actor.isRoot && requestedOrg) ? requestedOrg : actor.organizationId;
      const effectiveActor = orgId === actor.organizationId ? actor : { ...actor, organizationId: orgId };
      const dryRun = args.dryRun === true;
      const action = String(args.action || '').trim();
      const callDeps = { invokeResourceAction, safeGetResource, failTool };

      // ─── Group 1: Public Forms ──────────────────────────────────────────
      if (action === 'form_list') {
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosForms',
          actionName: 'list',
          method: 'GET',
          params: { limit: args.limit || 50 },
          fallbackHandler: buildFormsFallbackActions(db)?.list,
          ...callDeps,
        });
        return stripSensitiveFields({ action, organizationId: orgId, ...res });
      }

      if (action === 'form_get') {
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosForms',
          actionName: 'get',
          method: 'GET',
          params: {
            ...(args.id != null ? { id: Number(args.id) } : {}),
            ...(args.slug ? { slug: String(args.slug).trim().toLowerCase() } : {}),
          },
          fallbackHandler: buildFormsFallbackActions(db)?.get,
          ...callDeps,
        });
        return stripSensitiveFields({ action, organizationId: orgId, form: res });
      }

      if (action === 'form_save') {
        const formPayload = buildFormSavePayload(args, failTool);
        if (dryRun) {
          return {
            dryRun: true,
            applied: false,
            action,
            organizationId: orgId,
            publicUrl: `/v/form/${formPayload.slug}`,
            preview: formPayload,
          };
        }
        const saved = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosForms',
          actionName: 'save',
          method: 'POST',
          params: formPayload,
          fallbackHandler: buildFormsFallbackActions(db)?.save,
          ...callDeps,
        });
        return stripSensitiveFields({
          action,
          applied: true,
          organizationId: orgId,
          publicUrl: `/v/form/${saved?.slug || formPayload.slug}`,
          form: saved,
        });
      }

      if (action === 'form_toggle') {
        const existing = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosForms',
          actionName: 'get',
          method: 'GET',
          params: {
            ...(args.id != null ? { id: Number(args.id) } : {}),
            ...(args.slug ? { slug: String(args.slug).trim().toLowerCase() } : {}),
          },
          fallbackHandler: buildFormsFallbackActions(db)?.get,
          ...callDeps,
        });
        const nextActive = args.active !== undefined
          ? Boolean(args.active)
          : (args.enabled !== undefined ? Boolean(args.enabled) : !(existing?.active !== false));
        const patch = {
          id: existing.id,
          slug: existing.slug,
          title: existing.title,
          description: existing.description || '',
          targetCollection: existing.targetCollection,
          allowedFieldsJson: existing.allowedFieldsJson || [],
          ...(existing.defaultValuesJson ? { defaultValuesJson: existing.defaultValuesJson } : {}),
          requireAccessToken: Boolean(existing.requireAccessToken),
          honeypotField: existing.honeypotField || '_hp_website',
          rateLimitPerMinute: Number(existing.rateLimitPerMinute) || 20,
          workflowRuleKey: existing.workflowRuleKey || null,
          active: nextActive,
        };
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, slug: existing.slug, active: nextActive };
        }
        const saved = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosForms',
          actionName: 'save',
          method: 'POST',
          params: patch,
          fallbackHandler: buildFormsFallbackActions(db)?.save,
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, form: saved });
      }

      if (action === 'form_delete') {
        let targetId = args.id != null ? Number(args.id) : null;
        if (!targetId && args.slug) {
          const found = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
            resourceName: 'dxosForms',
            actionName: 'get',
            method: 'GET',
            params: { slug: String(args.slug).trim().toLowerCase() },
            fallbackHandler: buildFormsFallbackActions(db)?.get,
            ...callDeps,
          });
          targetId = Number(found?.id);
        }
        if (!Number.isInteger(targetId) || targetId <= 0) {
          throw failTool('FORM_ID_REQUIRED', 400, 'Cần id hoặc slug hợp lệ để xóa Public Form.');
        }
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, id: targetId };
        }
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosForms',
          actionName: 'delete',
          method: 'POST',
          params: { id: targetId },
          fallbackHandler: buildFormsFallbackActions(db)?.delete,
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, ...res });
      }

      if (action === 'form_list_submissions') {
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosForms',
          actionName: 'listSubmissions',
          method: 'GET',
          params: {
            ...(args.formId != null ? { formId: Number(args.formId) } : {}),
            ...(args.slug ? { slug: String(args.slug).trim().toLowerCase() } : {}),
            ...(args.status ? { status: String(args.status).trim() } : {}),
            ...(args.search ? { search: String(args.search).trim() } : {}),
            ...(args.page != null ? { page: Number(args.page) } : {}),
            ...(args.pageSize != null || args.limit != null ? { pageSize: Number(args.pageSize || args.limit) } : {}),
          },
          fallbackHandler: buildFormsFallbackActions(db)?.listSubmissions,
          ...callDeps,
        });
        return stripSensitiveFields({ action, organizationId: orgId, ...res });
      }

      // ─── Group 2: Approval Policies & Role Delegations ──────────────────
      if (action === 'approval_list_policies') {
        const appMod = buildApprovalsModule();
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosApprovals',
          actionName: 'listPolicies',
          method: 'GET',
          params: {
            ...(args.targetCollection ? { targetCollection: String(args.targetCollection).trim() } : {}),
            ...(args.active !== undefined ? { activeOnly: Boolean(args.active) } : {}),
          },
          fallbackHandler: appMod?.createDxosApprovalsActions ? appMod.createDxosApprovalsActions(db).listPolicies : null,
          ...callDeps,
        });
        return stripSensitiveFields({ action, organizationId: orgId, ...res });
      }

      if (action === 'approval_save_policy') {
        const policyPayload = buildApprovalPolicyPayload(args, failTool);
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, preview: policyPayload };
        }
        const appMod = buildApprovalsModule();
        const saved = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosApprovals',
          actionName: 'savePolicy',
          method: 'POST',
          params: policyPayload,
          fallbackHandler: appMod?.createDxosApprovalsActions ? appMod.createDxosApprovalsActions(db).savePolicy : null,
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, policy: saved });
      }

      if (action === 'approval_delete_policy') {
        const policyIdOrKey = args.policyId ?? args.id ?? args.policyKey;
        if (!policyIdOrKey) {
          throw failTool('APPROVAL_POLICY_ID_REQUIRED', 400, 'Cần policyKey hoặc policyId để xóa chính sách phê duyệt.');
        }
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, policyIdOrKey };
        }
        const appMod = buildApprovalsModule();
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosApprovals',
          actionName: 'deletePolicy',
          method: 'POST',
          params: { policyId: args.policyId ?? args.id, policyKey: args.policyKey },
          fallbackHandler: appMod?.createDxosApprovalsActions ? appMod.createDxosApprovalsActions(db).deletePolicy : null,
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, ...res });
      }

      if (action === 'approval_evaluate_sla') {
        const appMod = buildApprovalsModule();
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosApprovals',
          actionName: 'evaluateSlaNow',
          method: 'POST',
          params: { dryRun },
          fallbackHandler: appMod?.createDxosApprovalsActions ? appMod.createDxosApprovalsActions(db).evaluateSlaNow : null,
          ...callDeps,
        });
        return stripSensitiveFields({ action, organizationId: orgId, dryRun, ...res });
      }

      if (action === 'delegation_list') {
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosDelegations',
          actionName: 'list',
          method: 'GET',
          params: {
            ...(args.status ? { status: String(args.status).trim() } : {}),
            ...(args.limit != null ? { limit: Number(args.limit) } : {}),
          },
          fallbackHandler: buildDelegationsFallbackActions(db)?.list,
          ...callDeps,
        });
        return stripSensitiveFields({ action, organizationId: orgId, ...res });
      }

      if (action === 'delegation_create') {
        const roleName = await assertSafeDelegationRole(db, args.roleName, failTool);
        const delegateUserId = await resolveDelegateUserId(db, orgId, args, failTool);
        const startsAt = args.startsAt ? new Date(args.startsAt) : new Date();
        if (!Number.isFinite(startsAt.getTime())) {
          throw failTool('DELEGATION_WINDOW_INVALID', 400, 'startsAt không hợp lệ.');
        }
        let endsAt = args.endsAt ? new Date(args.endsAt) : null;
        if (!endsAt) {
          const hrs = args.durationHours != null
            ? Number(args.durationHours)
            : (args.durationDays != null ? Number(args.durationDays) * 24 : null);
          if (hrs != null && Number.isFinite(hrs) && hrs > 0) {
            endsAt = new Date(startsAt.getTime() + hrs * 3600_000);
          }
        }
        if (!endsAt || !Number.isFinite(endsAt.getTime()) || endsAt.getTime() <= startsAt.getTime()) {
          throw failTool('DELEGATION_WINDOW_INVALID', 400, 'Cần endsAt hợp lệ (lớn hơn startsAt) hoặc durationHours/durationDays.');
        }
        if (args.scopeCollection) {
          assertSafeTargetCollection(args.scopeCollection, failTool);
        }
        const delegationPayload = {
          delegateUserId,
          ...(args.delegatorUserId != null ? { delegatorUserId: Number(args.delegatorUserId) } : {}),
          roleName,
          ...(args.scopeCollection ? { scopeCollection: String(args.scopeCollection).trim() } : {}),
          ...(args.reason ? { reason: String(args.reason).trim() } : {}),
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
        };
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, preview: delegationPayload };
        }
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosDelegations',
          actionName: 'create',
          method: 'POST',
          params: delegationPayload,
          fallbackHandler: buildDelegationsFallbackActions(db)?.create,
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, ...res });
      }

      if (action === 'delegation_revoke') {
        if (args.id == null && !args.delegationUid) {
          throw failTool('DELEGATION_ID_REQUIRED', 400, 'Cần id hoặc delegationUid để thu hồi ủy quyền.');
        }
        if (dryRun) {
          return {
            dryRun: true,
            applied: false,
            action,
            organizationId: orgId,
            ...(args.id != null ? { id: Number(args.id) } : {}),
            ...(args.delegationUid ? { delegationUid: String(args.delegationUid).trim() } : {}),
          };
        }
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosDelegations',
          actionName: 'revoke',
          method: 'POST',
          params: {
            ...(args.id != null ? { id: Number(args.id) } : {}),
            ...(args.delegationUid ? { delegationUid: String(args.delegationUid).trim() } : {}),
          },
          fallbackHandler: buildDelegationsFallbackActions(db)?.revoke,
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, ...res });
      }

      // ─── Group 3: IIoT Broker & FIWARE Orion-LD ─────────────────────────
      if (action === 'broker_list_devices') {
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosBroker',
          actionName: 'listDevices',
          method: 'GET',
          params: {
            ...(args.status ? { status: String(args.status).trim() } : {}),
            ...(args.limit != null ? { limit: Number(args.limit) } : {}),
          },
          fallbackHandler: buildBrokerFallbackActions(db)?.listDevices,
          ...callDeps,
        });
        return stripSensitiveFields({ action, organizationId: orgId, ...res });
      }

      if (action === 'broker_provision_device') {
        const provisionPayload = {
          deviceKey: String(args.deviceKey || '').trim(),
          name: String(args.name || args.title || args.deviceKey || '').trim(),
          ...(args.assetId != null ? { assetId: Number(args.assetId) } : {}),
          ...(args.assetEntityId ? { assetEntityId: String(args.assetEntityId).trim() } : {}),
          ...(args.mqttClientId ? { mqttClientId: String(args.mqttClientId).trim() } : {}),
          ...(isPlainObject(args.metadataJson) ? { metadataJson: cloneCleanPlain(args.metadataJson) } : {}),
        };
        if (dryRun) {
          return {
            dryRun: true,
            applied: false,
            action,
            organizationId: orgId,
            credentialsRedacted: true,
            preview: provisionPayload,
          };
        }
        const rawRes = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosBroker',
          actionName: 'provisionDevice',
          method: 'POST',
          params: provisionPayload,
          fallbackHandler: buildBrokerFallbackActions(db)?.provisionDevice,
          ...callDeps,
        });
        const clean = stripSensitiveFields(rawRes);
        if (clean && typeof clean === 'object') {
          delete clean.mqttPassword;
        }
        return {
          action,
          applied: true,
          organizationId: orgId,
          credentialsRedacted: true,
          ...clean,
        };
      }

      if (action === 'broker_revoke_device') {
        const payload = {
          ...(args.id != null ? { id: Number(args.id) } : {}),
          ...(args.deviceKey ? { deviceKey: String(args.deviceKey).trim() } : {}),
          ...(args.reason ? { reason: String(args.reason).trim() } : {}),
        };
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, preview: payload };
        }
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosBroker',
          actionName: 'revokeDevice',
          method: 'POST',
          params: payload,
          fallbackHandler: buildBrokerFallbackActions(db)?.revokeDevice,
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, ...res });
      }

      if (action === 'broker_list_orion_subscriptions') {
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosBroker',
          actionName: 'orionListSubscriptions',
          method: 'GET',
          params: {},
          fallbackHandler: buildBrokerFallbackActions(db)?.orionListSubscriptions,
          ...callDeps,
        });
        return stripSensitiveFields({ action, organizationId: orgId, ...res });
      }

      if (action === 'broker_create_orion_subscription') {
        const explicitCallback = String(args.notificationUrl ?? args.callbackUrl ?? args.notificationEndpoint ?? '').trim();
        if (explicitCallback) {
          assertSafeHttpEndpointUrl(explicitCallback, failTool, { allowInternalStack: true });
        }
        const resolvedCallback = explicitCallback || DEFAULT_ORION_NOTIFICATION_ENDPOINT;
        const entityTypes = Array.isArray(args.entityTypes) && args.entityTypes.length
          ? args.entityTypes.map((e) => String(e || '').trim()).filter(Boolean)
          : (args.entityType ? [String(args.entityType).trim()] : ['Asset']);
        const watchedAttrs = Array.isArray(args.watchedAttrs)
          ? args.watchedAttrs
          : (Array.isArray(args.watchedAttributes) ? args.watchedAttributes : []);
        const throttling = args.throttling ?? args.throttlingSec ?? 5;
        const active = args.active !== undefined ? Boolean(args.active) : (args.enabled !== undefined ? Boolean(args.enabled) : true);
        const subPayload = {
          ...(args.subscriptionKey ? { subscriptionKey: String(args.subscriptionKey).trim() } : {}),
          entityType: entityTypes[0] || 'Asset',
          entityTypes,
          watchedAttributes: watchedAttrs,
          watchedAttrs,
          notificationEndpoint: resolvedCallback,
          throttlingSec: Number(throttling),
          active,
        };
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, preview: subPayload };
        }
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosBroker',
          actionName: 'orionCreateSubscription',
          method: 'POST',
          params: subPayload,
          fallbackHandler: buildBrokerFallbackActions(db)?.orionCreateSubscription,
          ...callDeps,
        });
        return stripSensitiveFields({
          action,
          applied: true,
          organizationId: orgId,
          entityTypes,
          watchedAttrs,
          notificationEndpoint: resolvedCallback,
          ...res,
        });
      }

      if (action === 'broker_toggle_orion_subscription') {
        const nextActive = args.active !== undefined
          ? Boolean(args.active)
          : (args.enabled !== undefined ? Boolean(args.enabled) : undefined);
        const payload = {
          ...(args.id != null ? { id: Number(args.id) } : {}),
          ...(args.subscriptionKey ? { subscriptionKey: String(args.subscriptionKey).trim() } : {}),
          ...(nextActive !== undefined ? { active: nextActive } : {}),
        };
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, preview: payload };
        }
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosBroker',
          actionName: 'orionToggleSubscription',
          method: 'POST',
          params: payload,
          fallbackHandler: buildBrokerFallbackActions(db)?.orionToggleSubscription,
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, ...res });
      }

      if (action === 'broker_delete_orion_subscription') {
        const payload = {
          ...(args.id != null ? { id: Number(args.id) } : {}),
          ...(args.subscriptionKey ? { subscriptionKey: String(args.subscriptionKey).trim() } : {}),
        };
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, preview: payload };
        }
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosBroker',
          actionName: 'orionDeleteSubscription',
          method: 'POST',
          params: payload,
          fallbackHandler: buildBrokerFallbackActions(db)?.orionDeleteSubscription,
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, ...res });
      }

      // ─── Group 4: Business Packs, Event Subscriptions, Notify, Cold Snapshots ─
      if (action === 'pack_list') {
        const packsMod = buildDomainPacksModule();
        const builderRes = safeGetResource?.(ctx, 'dxosBuilder');
        const studioRes = safeGetResource?.(ctx, 'dxosStudio');
        const packResourceName = (builderRes?.actions?.get?.('listBusinessPacks') || builderRes?.actions?.listBusinessPacks)
          ? 'dxosBuilder'
          : ((studioRes?.actions?.get?.('listBusinessPacks') || studioRes?.actions?.listBusinessPacks) ? 'dxosStudio' : null);
        const res = packResourceName
          ? await invokeResourceAction(ctx, packResourceName, 'listBusinessPacks', { method: 'GET', organizationId: orgId })
          : { items: packsMod?.BUSINESS_PACK_CATALOG || [] };
        return stripSensitiveFields({ action, organizationId: orgId, ...res });
      }

      if (action === 'pack_install') {
        const packKey = String(args.packKey || '').trim();
        if (!['cmms-maintenance', 'coldchain-partner-settlement'].includes(packKey)) {
          throw failTool('UNKNOWN_BUSINESS_PACK', 400, `Business Pack không hợp lệ: "${packKey || '(empty)'}".`);
        }
        if (!effectiveActor.isRoot) {
          throw failTool('ROOT_REQUIRED', 403, 'Chỉ tài khoản Root mới được phép cài đặt Business Pack mới.');
        }
        const packsMod = buildDomainPacksModule();
        const packMeta = packsMod?.BUSINESS_PACK_CATALOG?.find((p) => p.packKey === packKey) || { packKey };
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, packKey, preview: packMeta };
        }
        const builderRes = safeGetResource?.(ctx, 'dxosBuilder');
        const hasBuilderPack = Boolean(builderRes?.actions?.get?.('installBusinessPack') || builderRes?.actions?.installBusinessPack);
        const studioRes = safeGetResource?.(ctx, 'dxosStudio');
        const hasStudioPack = Boolean(studioRes?.actions?.get?.('installBusinessPack') || studioRes?.actions?.installBusinessPack);
        const packResourceName = hasBuilderPack ? 'dxosBuilder' : (hasStudioPack ? 'dxosStudio' : 'dxosBuilder');
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: packResourceName,
          actionName: 'installBusinessPack',
          method: 'POST',
          params: { packKey, ...(isPlainObject(args.options) ? args.options : {}) },
          fallbackHandler: packsMod?.installBusinessPackAction
            ? (subCtx, next) => packsMod.installBusinessPackAction(db, subCtx, next, {
                foundation: loadCrossPluginModule('plugin-lattice-foundation', 'pg-rls'),
                requireBuilderAdmin: async () => ({ organizationId: orgId, actor: effectiveActor }),
              })
            : null,
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, ...res });
      }

      if (action === 'event_list_subscriptions') {
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosEvents',
          actionName: 'listSubscriptions',
          method: 'GET',
          params: {
            ...(args.active !== undefined ? { active: Boolean(args.active) } : {}),
            ...(args.limit != null ? { limit: Number(args.limit) } : {}),
          },
          fallbackHandler: async (subCtx) => {
            const subRepo = db?.getRepository?.('latticeWebhookSubscriptions');
            const rows = subRepo && typeof subRepo.find === 'function'
              ? ((await subRepo.find({ filter: { organizationId: orgId }, limit: 100 })) || [])
              : [];
            subCtx.body = {
              organizationId: orgId,
              items: rows.filter((r) => val(r, 'organizationId') === orgId).map((r) => stripSensitiveFields(typeof r.toJSON === 'function' ? r.toJSON() : r)),
            };
          },
          ...callDeps,
        });
        return stripSensitiveFields({ action, organizationId: orgId, ...res });
      }

      if (action === 'event_save_subscription') {
        let connectorId = args.connectorId != null ? Number(args.connectorId) : null;
        let targetUrl = args.targetUrl ? String(args.targetUrl).trim() : '';
        if (args.connectorKey) {
          const connMeta = await lookupNonSecretConnectorMeta(db, orgId, args.connectorKey, failTool);
          connectorId = connMeta.id;
          if (!targetUrl && connMeta.baseUrl) {
            const relPath = args.path ? String(args.path).trim() : '';
            targetUrl = relPath
              ? `${connMeta.baseUrl.replace(/\/+$/, '')}${relPath.startsWith('/') ? relPath : `/${relPath}`}`
              : connMeta.baseUrl;
          }
        }
        assertSafeHttpEndpointUrl(targetUrl, failTool, { allowInternalStack: effectiveActor.isRoot });
        const subscriptionKey = String(args.subscriptionKey || '').trim().toLowerCase();
        const eventPattern = String(args.eventPattern || args.eventType || '*').trim();
        const active = args.active !== undefined ? Boolean(args.active) : (args.enabled !== undefined ? Boolean(args.enabled) : true);
        const subPayload = {
          ...(args.id != null ? { id: Number(args.id) } : {}),
          subscriptionKey,
          name: String(args.name || args.title || subscriptionKey).trim(),
          targetUrl,
          eventPattern,
          ...(connectorId != null ? { connectorId } : {}),
          active,
        };
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, preview: subPayload };
        }
        const evMod = buildEventBusModule();
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosEvents',
          actionName: 'saveSubscription',
          method: 'POST',
          params: subPayload,
          fallbackHandler: async (subCtx) => {
            const subRepo = db?.getRepository?.('latticeWebhookSubscriptions');
            if (!subRepo) throw failTool('EVENTS_REPO_UNAVAILABLE', 503, 'latticeWebhookSubscriptions repository unavailable.');
            const existing = typeof subRepo.findOne === 'function'
              ? await subRepo.findOne({ filter: { organizationId: orgId, subscriptionKey } })
              : null;
            const values = { ...subPayload, organizationId: orgId };
            const saved = existing && typeof existing.update === 'function'
              ? await existing.update(values)
              : await subRepo.create({ values });
            subCtx.body = stripSensitiveFields(typeof saved?.toJSON === 'function' ? saved.toJSON() : saved);
          },
          ...callDeps,
        });
        if (!evMod && !res) {
          throw failTool('EVENTS_ENGINE_UNAVAILABLE', 503, 'Event Bus chưa sẵn sàng.');
        }
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, subscription: res });
      }

      if (action === 'event_toggle_subscription') {
        const nextActive = args.active !== undefined
          ? Boolean(args.active)
          : (args.enabled !== undefined ? Boolean(args.enabled) : undefined);
        const payload = {
          ...(args.id != null ? { id: Number(args.id) } : {}),
          ...(args.subscriptionKey ? { subscriptionKey: String(args.subscriptionKey).trim().toLowerCase() } : {}),
          ...(nextActive !== undefined ? { active: nextActive } : {}),
        };
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, preview: payload };
        }
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosEvents',
          actionName: 'toggleSubscription',
          method: 'POST',
          params: payload,
          fallbackHandler: async (subCtx) => {
            const subRepo = db?.getRepository?.('latticeWebhookSubscriptions');
            if (!subRepo) throw failTool('EVENTS_REPO_UNAVAILABLE', 503, 'latticeWebhookSubscriptions repository unavailable.');
            const filter = payload.id != null ? { id: payload.id, organizationId: orgId } : { subscriptionKey: payload.subscriptionKey, organizationId: orgId };
            const row = await subRepo.findOne({ filter });
            if (!row || val(row, 'organizationId') !== orgId) throw failTool('SUBSCRIPTION_NOT_FOUND', 404, 'Không tìm thấy webhook subscription.');
            const valActive = nextActive !== undefined ? nextActive : !(val(row, 'active') !== false);
            const updated = typeof row.update === 'function' ? await row.update({ active: valActive }) : row;
            subCtx.body = stripSensitiveFields(typeof updated?.toJSON === 'function' ? updated.toJSON() : updated);
          },
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, subscription: res });
      }

      if (action === 'event_delete_subscription') {
        const payload = {
          ...(args.id != null ? { id: Number(args.id) } : {}),
          ...(args.subscriptionKey ? { subscriptionKey: String(args.subscriptionKey).trim().toLowerCase() } : {}),
        };
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, preview: payload };
        }
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosEvents',
          actionName: 'deleteSubscription',
          method: 'POST',
          params: payload,
          fallbackHandler: async (subCtx) => {
            const subRepo = db?.getRepository?.('latticeWebhookSubscriptions');
            if (!subRepo) throw failTool('EVENTS_REPO_UNAVAILABLE', 503, 'latticeWebhookSubscriptions repository unavailable.');
            const filter = payload.id != null ? { id: payload.id, organizationId: orgId } : { subscriptionKey: payload.subscriptionKey, organizationId: orgId };
            const row = await subRepo.findOne({ filter });
            if (!row || val(row, 'organizationId') !== orgId) throw failTool('SUBSCRIPTION_NOT_FOUND', 404, 'Không tìm thấy webhook subscription.');
            if (typeof subRepo.destroy === 'function') await subRepo.destroy({ filter: { id: val(row, 'id'), organizationId: orgId } });
            subCtx.body = { deleted: true, id: val(row, 'id'), subscriptionKey: val(row, 'subscriptionKey') };
          },
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, ...res });
      }

      if (action === 'event_replay_dlq') {
        const payload = {
          ...(args.subscriptionId != null ? { subscriptionId: Number(args.subscriptionId) } : {}),
          ...(args.eventId ? { eventId: String(args.eventId).trim() } : {}),
          ...(Array.isArray(args.deliveryIds) ? { deliveryIds: args.deliveryIds } : {}),
          ...(args.limit != null ? { limit: Number(args.limit) } : {}),
        };
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, preview: payload };
        }
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosEvents',
          actionName: 'replayDlq',
          method: 'POST',
          params: payload,
          fallbackHandler: async (subCtx) => {
            const delRepo = db?.getRepository?.('latticeWebhookDeliveries');
            if (!delRepo) {
              subCtx.body = { organizationId: orgId, replayedCount: 0, deliveryIds: [] };
              return;
            }
            const rows = (await delRepo.find({ filter: { organizationId: orgId, status: 'dlq' }, limit: payload.limit || 50 })) || [];
            const ids = [];
            for (const row of rows) {
              if (typeof row.update === 'function') await row.update({ status: 'pending', attempt: 0, lastError: null });
              ids.push(val(row, 'id'));
            }
            subCtx.body = { organizationId: orgId, replayedCount: ids.length, deliveryIds: ids };
          },
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, ...res });
      }

      if (action === 'notify_list_channels') {
        const notifyMod = buildNotifyModule();
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosNotify',
          actionName: 'channels',
          method: 'GET',
          params: {},
          fallbackHandler: async (subCtx) => {
            const connRepo = db?.getRepository?.('latticeConnectors');
            const rows = connRepo && typeof connRepo.find === 'function'
              ? ((await connRepo.find({ filter: { organizationId: orgId, active: true }, limit: 100 })) || [])
              : [];
            subCtx.body = {
              organizationId: orgId,
              supportedChannels: notifyMod?.SUPPORTED_CHANNELS || ['smtp', 'telegram', 'slack', 'webhook'],
              items: rows
                .filter((r) => val(r, 'organizationId') === orgId && val(r, 'active') !== false)
                .map((r) => ({
                  connectorKey: val(r, 'connectorKey'),
                  name: val(r, 'name'),
                  connectorType: val(r, 'connectorType'),
                  appType: val(r, 'appType') || null,
                  authType: val(r, 'authType') || 'none',
                  active: true,
                })),
            };
          },
          ...callDeps,
        });
        return stripSensitiveFields({ action, organizationId: orgId, ...res });
      }

      if (action === 'notify_test_send') {
        const targetStr = args.target ? String(args.target).trim() : '';
        const rawUrl = args.targetUrl
          || args.notificationUrl
          || args.callbackUrl
          || (/^https?:\/\//i.test(targetStr) ? targetStr : '');
        if (rawUrl) {
          assertSafeHttpEndpointUrl(rawUrl, failTool, { allowInternalStack: effectiveActor.isRoot });
        }
        const channel = String(args.channel || (Array.isArray(args.channels) ? args.channels[0] : '') || '').trim().toLowerCase();
        if (!channel) {
          throw failTool('NOTIFY_CHANNEL_REQUIRED', 400, 'Cần chỉ định channel (telegram, slack, email_smtp, webhook).');
        }
        const sendPayload = {
          channel,
          ...(args.connectorKey ? { connectorKey: String(args.connectorKey).trim().toLowerCase() } : {}),
          ...(targetStr ? { target: targetStr } : {}),
          ...(rawUrl ? { url: String(rawUrl).trim() } : {}),
          title: String(args.title || 'Kiểm tra kênh thông báo DX-OS').trim(),
          body: String(args.body || 'Kiểm tra kết nối thông báo đa kênh từ dxos_configure_platform.').trim(),
          dryRun,
        };
        if (args.connectorKey) {
          await lookupNonSecretConnectorMeta(db, orgId, args.connectorKey, failTool);
        }
        const notifyMod = buildNotifyModule();
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosNotify',
          actionName: 'testSend',
          method: 'POST',
          params: sendPayload,
          fallbackHandler: notifyMod?.dispatchChannelNotification
            ? async (subCtx) => {
                subCtx.body = await notifyMod.dispatchChannelNotification(db, { ...sendPayload, organizationId: orgId }, { env: process.env });
              }
            : null,
          ...callDeps,
        });
        return stripSensitiveFields({ action, organizationId: orgId, dryRun, ...res });
      }

      if (action === 'snapshot_freeze') {
        const rawCollection = args.sourceCollection || args.collectionName || args.collection || '';
        const govMod = buildDataGovModule();
        const freezable = govMod?.FREEZABLE_COLLECTIONS || new Set([
          'latticeRequests',
          'latticeOrders',
          'latticeAssets',
          'latticeIncidentCases',
          'latticeTelemetryPoints',
          'latticeServiceTickets',
          'latticeParaDocuments',
        ]);
        const sourceCollection = assertSafeTargetCollection(rawCollection, failTool, { allowlistSet: freezable });
        if (args.coldStorageUri && /^(?:javascript|data|vbscript|file):/i.test(String(args.coldStorageUri).trim())) {
          throw failTool('DATA_GOV_URI_INVALID', 400, 'coldStorageUri không an toàn.');
        }
        const snapPayload = {
          sourceCollection,
          tier: args.tier || 'cold',
          retentionDays: args.retentionDays != null ? Number(args.retentionDays) : 1825,
          ...(isPlainObject(args.filter) ? { filter: args.filter } : (args.recordId != null ? { filter: { id: Number(args.recordId) } } : {})),
          ...(args.limit != null ? { limit: Number(args.limit) } : {}),
          ...(args.coldStorageUri ? { coldStorageUri: String(args.coldStorageUri).trim() } : {}),
          ...(args.tag ? { tag: String(args.tag).trim() } : {}),
          ...(args.reason ? { reason: String(args.reason).trim() } : {}),
        };
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, preview: snapPayload };
        }
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosDataGov',
          actionName: 'freezeSnapshot',
          method: 'POST',
          params: snapPayload,
          fallbackHandler: async (subCtx) => {
            const snapRepo = db?.getRepository?.('latticeFrozenSnapshots');
            if (!snapRepo) throw failTool('DATA_GOV_SNAPSHOT_REPO_UNAVAILABLE', 503, 'latticeFrozenSnapshots repository unavailable.');
            const targetRepo = db?.getRepository?.(sourceCollection);
            const rows = targetRepo && typeof targetRepo.find === 'function'
              ? ((await targetRepo.find({ filter: { organizationId: orgId, ...(snapPayload.filter || {}) }, limit: snapPayload.limit || 500 })) || [])
              : [];
            const scoped = rows.filter((r) => val(r, 'organizationId') === orgId);
            const snapshotUid = `SNP-${Date.now().toString(36).toUpperCase()}`;
            const created = await snapRepo.create({
              values: {
                organizationId: orgId,
                snapshotUid,
                tier: snapPayload.tier,
                sourceCollection,
                recordCount: scoped.length,
                status: 'sealed',
                frozenBy: effectiveActor.username,
                frozenAt: new Date(),
                retentionDays: snapPayload.retentionDays,
                active: true,
              },
            });
            subCtx.body = stripSensitiveFields(typeof created?.toJSON === 'function' ? created.toJSON() : created);
          },
          ...callDeps,
        });
        return stripSensitiveFields({ action, applied: true, organizationId: orgId, snapshot: res });
      }

      if (action === 'snapshot_list') {
        const srcCol = args.sourceCollection || args.collectionName || args.collection;
        if (srcCol) assertSafeTargetCollection(srcCol, failTool);
        const res = await callResourceOrHandler(ctx, db, effectiveActor, orgId, {
          resourceName: 'dxosDataGov',
          actionName: 'listSnapshots',
          method: 'GET',
          params: {
            ...(srcCol ? { sourceCollection: String(srcCol).trim() } : {}),
            ...(args.tier ? { tier: String(args.tier).trim() } : {}),
            ...(args.page != null ? { page: Number(args.page) } : {}),
            ...(args.pageSize != null || args.limit != null ? { pageSize: Number(args.pageSize || args.limit) } : {}),
          },
          fallbackHandler: async (subCtx) => {
            const snapRepo = db?.getRepository?.('latticeFrozenSnapshots');
            const rows = snapRepo && typeof snapRepo.find === 'function'
              ? ((await snapRepo.find({ filter: { organizationId: orgId }, limit: Number(args.pageSize || args.limit || 20) })) || [])
              : [];
            subCtx.body = {
              organizationId: orgId,
              total: rows.length,
              items: rows.filter((r) => val(r, 'organizationId') === orgId).map((r) => stripSensitiveFields(typeof r.toJSON === 'function' ? r.toJSON() : r)),
            };
          },
          ...callDeps,
        });
        return stripSensitiveFields({ action, organizationId: orgId, ...res });
      }

      // ─── Group 5: Custom Personalized AI Employees ──────────────────────
      if (action === 'ai_list_profiles') {
        const { serializeProfile, resolveActiveLlmForProfile } = getProfileService();
        const profRepo = db?.getRepository?.('latticeAiProfiles');
        const rows = profRepo && typeof profRepo.find === 'function'
          ? ((await runWithTenantRls(db, orgId, () => profRepo.find({ sort: ['username'], limit: 200 }))) || [])
          : [];
        const scoped = rows
          .filter((r) => !val(r, 'organizationId') || val(r, 'organizationId') === orgId)
          .map((r) => serializeProfile(r, orgId));
        const activeLlm = await resolveActiveLlmForProfile(db, process.env);
        return {
          action,
          organizationId: orgId,
          count: scoped.length,
          activeLlm,
          profiles: scoped,
        };
      }

      if (action === 'ai_save_profile') {
        const username = String(args.username || '').trim().toLowerCase();
        if (!username) {
          throw failTool('AI_USERNAME_REQUIRED', 400, 'Cần username hợp lệ để lưu nhân sự AI.');
        }
        if (RESERVED_AI_USERNAMES.has(username)) {
          throw failTool('AI_USERNAME_FORBIDDEN', 403, `Tên người dùng "${username}" thuộc hệ thống, không thể tạo/ghi đè thành AI Employee.`);
        }
        const rawInput = {
          username,
          nickname: args.nickname || args.name || username,
          bio: args.bio ?? args.description ?? '',
          position: args.position || 'Trợ lý AI Cá nhân hóa',
          departmentScope: args.departmentScope || 'custom-personalized',
          organizationId: orgId,
          avatar: args.avatar || 'nocobase-015-male',
          greeting: args.greeting || '',
          systemPrompt: args.systemPrompt || '',
          allowedRoles: Array.isArray(args.allowedRoles) ? args.allowedRoles : ['ldx_employee', 'ldx_manager'],
          portalBindings: Array.isArray(args.portalBindings) ? args.portalBindings : ['*'],
          toolPermissions: isPlainObject(args.toolPermissions) ? args.toolPermissions : {},
          quickPrompts: Array.isArray(args.quickPrompts) ? args.quickPrompts : [],
          mcpServers: Array.isArray(args.mcpServers) ? args.mcpServers : [],
          ...(args.llmService || args.modelService ? { llmService: args.llmService || args.modelService } : {}),
          ...(args.modelName ? { modelName: args.modelName } : {}),
          enabled: args.enabled !== undefined ? Boolean(args.enabled) : (args.active !== undefined ? Boolean(args.active) : true),
          autoBindActiveLlm: args.autoBindActiveLlm !== false,
        };

        if (username === 'dxos-coordinator') {
          const adminSet = new Set(ADMIN_BUILDER_TOOL_NAMES);
          const grantsAdmin = Object.entries(rawInput.toolPermissions).some(([k, m]) => adminSet.has(k) && String(m).toUpperCase() !== 'OFF');
          if (grantsAdmin) {
            throw failTool('COORDINATOR_ROLE_LOCKED', 403, 'dxos-coordinator không được phép gán công cụ Admin Builder.');
          }
        }

        const profRepo = db?.getRepository?.('latticeAiProfiles');
        if (profRepo && typeof profRepo.findOne === 'function' && !actor.isRoot) {
          const existing = await runWithSystemRlsBypass(db, () => profRepo.findOne({ filter: { username } }).catch(() => null));
          const existingOrg = String(val(existing, 'organizationId') || '').trim();
          if (existing && existingOrg && existingOrg !== orgId) {
            throw failTool('DXOS_ORG_MISMATCH', 403, 'Không được phép ghi đè nhân sự AI của tổ chức khác.');
          }
        }

        const { resolveActiveLlmForProfile, upsertAndSyncProfile } = getProfileService();
        const resolvedLlm = (!rawInput.llmService && rawInput.autoBindActiveLlm !== false)
          ? await resolveActiveLlmForProfile(db, process.env)
          : null;
        const payloadWithLlm = {
          ...rawInput,
          ...(resolvedLlm?.llmService ? { llmService: resolvedLlm.llmService } : {}),
          ...(!rawInput.modelName && resolvedLlm?.modelName ? { modelName: resolvedLlm.modelName } : {}),
        };
        const validated = validateAiProfilePayload(payloadWithLlm, {
          adminToolNames: ADMIN_BUILDER_TOOL_NAMES,
          defaultOrganizationId: orgId,
        });
        const locked = enforceProfileRoleLock(validated, ADMIN_BUILDER_TOOL_NAMES);

        if (dryRun) {
          return {
            dryRun: true,
            applied: false,
            action,
            organizationId: orgId,
            profile: locked,
          };
        }

        const actorUser = ctx?.state?.currentUser || ctx?.auth?.user || { id: actor.userId, username: actor.username };
        const saved = await upsertAndSyncProfile(db, payloadWithLlm, {
          actorUser,
          defaultOrigin: process.env.NOCOBASE_INTERNAL_URL || '',
          defaultOrganizationId: orgId,
          auditToolName: null,
          starterOptIn: OPTIONAL_STARTER_USERNAMES.has(username) ? locked.enabled !== false : undefined,
        });
        return {
          action,
          applied: true,
          organizationId: orgId,
          ...saved,
        };
      }

      if (action === 'ai_toggle_profile') {
        const username = String(args.username || '').trim().toLowerCase();
        if (!username) {
          throw failTool('AI_USERNAME_REQUIRED', 400, 'Cần username để bật/tắt AI Employee.');
        }
        const profRepo = db?.getRepository?.('latticeAiProfiles');
        if (!profRepo || typeof profRepo.findOne !== 'function') {
          throw failTool('AI_PROFILE_REPO_UNAVAILABLE', 503, 'latticeAiProfiles repository chưa sẵn sàng.');
        }
        const existing = await runWithSystemRlsBypass(db, () => profRepo.findOne({ filter: { username } }).catch(() => null));
        if (!existing) {
          throw failTool('AI_PROFILE_NOT_FOUND', 404, `Không tìm thấy hồ sơ AI "${username}".`);
        }
        const existingOrg = String(val(existing, 'organizationId') || '').trim();
        if (!actor.isRoot && existingOrg && existingOrg !== orgId) {
          throw failTool('DXOS_ORG_MISMATCH', 403, 'Không được phép bật/tắt nhân sự AI của tổ chức khác.');
        }
        const { serializeProfile, upsertAndSyncProfile } = getProfileService();
        const serialized = serializeProfile(existing, existingOrg || orgId);
        const nextEnabled = args.enabled !== undefined
          ? Boolean(args.enabled)
          : (args.active !== undefined ? Boolean(args.active) : !serialized.enabled);
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, username, enabled: nextEnabled };
        }
        const actorUser = ctx?.state?.currentUser || ctx?.auth?.user || { id: actor.userId, username: actor.username };
        const res = await upsertAndSyncProfile(db, {
          ...serialized,
          organizationId: existingOrg || orgId,
          enabled: nextEnabled,
          autoBindActiveLlm: false,
        }, {
          actorUser,
          defaultOrigin: process.env.NOCOBASE_INTERNAL_URL || '',
          defaultOrganizationId: existingOrg || orgId,
          auditToolName: null,
          starterOptIn: OPTIONAL_STARTER_USERNAMES.has(username) ? nextEnabled : undefined,
        });
        return { action, applied: true, organizationId: orgId, ...res };
      }

      if (action === 'ai_delete_profile') {
        const username = String(args.username || '').trim().toLowerCase();
        if (!username) {
          throw failTool('AI_USERNAME_REQUIRED', 400, 'Cần username để xóa AI Employee.');
        }
        if (PROTECTED_CORE_AI_USERNAMES.has(username)) {
          throw failTool(
            'PROTECTED_PROFILE_DELETE_FORBIDDEN',
            403,
            `Không được phép xóa nhân sự AI cốt lõi "${username}".`,
          );
        }
        const profRepo = db?.getRepository?.('latticeAiProfiles');
        if (profRepo && typeof profRepo.findOne === 'function') {
          const existing = await runWithSystemRlsBypass(db, () => profRepo.findOne({ filter: { username } }).catch(() => null));
          const existingOrg = String(val(existing, 'organizationId') || '').trim();
          if (existing && !actor.isRoot && existingOrg && existingOrg !== orgId) {
            throw failTool('DXOS_ORG_MISMATCH', 403, 'Không được phép xóa nhân sự AI của tổ chức khác.');
          }
        }
        if (dryRun) {
          return { dryRun: true, applied: false, action, organizationId: orgId, username };
        }
        await runWithSystemRlsBypass(db, async () => {
          const profileFilter = !actor.isRoot && orgId ? { username, organizationId: orgId } : { username };
          for (const [repoName, filter] of [
            ['latticeAiProfiles', profileFilter],
            ['aiEmployees', { username }],
            ['rolesAiEmployees', { aiEmployee: username }],
          ]) {
            const repo = db?.getRepository?.(repoName);
            if (repo && typeof repo.destroy === 'function') {
              await repo.destroy({ filter });
            }
          }
        });
        return { action, applied: true, deleted: true, organizationId: orgId, username };
      }

      throw failTool('PLATFORM_ACTION_UNSUPPORTED', 400, `Hành động "${action}" không được hỗ trợ.`);
    },
  });
}

module.exports = {
  CONFIGURE_PLATFORM_ACTIONS,
  ZERO_TRUST_SYSTEM_COLLECTIONS,
  PROTECTED_CORE_AI_USERNAMES,
  FORBIDDEN_DELEGATION_ROLES,
  assertNoProtoKeys,
  isZeroTrustForbiddenCollection,
  stripSensitiveFields,
  createConfigurePlatformTool,
};
