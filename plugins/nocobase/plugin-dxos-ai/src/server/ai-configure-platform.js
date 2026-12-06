/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const net = require('node:net');
const {
  OPTIONAL_STARTER_USERNAMES,
  validateAiProfilePayload,
  resolveDefaultOrganizationId,
  recordAiAuditLog,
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
  'ai_get_profile',
  'ai_save_profile',
  'ai_toggle_profile',
  'ai_delete_profile',
  // Group 6: Zero-Trust Platform Users, Employees, System Settings & Global AI Admin
  'users_list',
  'user_create',
  'user_assign_roles',
  'employees_list',
  'employee_bind_org_dept',
  'system_settings_get',
  'system_settings_update',
  'ai_list_all_employees',
  'ai_toggle_any_employee',
  'ai_assign_roles',
]);

const DEFAULT_CUSTOM_AI_ALLOWED_ROLES = Object.freeze([
  'root',
  'admin',
  'ldx_admin',
  'ldx_employee',
  'ldx_manager',
]);
const READONLY_OPS_PRESET = Object.freeze({
  dxos_search_enterprise_context: 'ALLOW',
  dxos_my_workflow_tasks: 'ALLOW',
  dxos_graph_impact_analysis: 'ALLOW',
  dxos_export_report: 'ALLOW',
  dxos_get_playbook: 'ALLOW',
  dxos_memory_recall: 'ALLOW',
});
const OPS_HITL_PRESET = Object.freeze({
  ...READONLY_OPS_PRESET,
  dxos_memory_remember: 'ALLOW',
  dxos_execute_record_action: 'ASK',
  dxos_alarm_action: 'ASK',
  dxos_orchestrate_enterprise_case: 'ASK',
});
const AI_PROFILE_TOOL_PERMISSION_PRESETS = Object.freeze({
  readonly: READONLY_OPS_PRESET,
  readonly_ops: READONLY_OPS_PRESET,
  analyst: Object.freeze({
    ...READONLY_OPS_PRESET,
    dxos_memory_remember: 'ALLOW',
  }),
  qa: Object.freeze({
    ...READONLY_OPS_PRESET,
    dxos_memory_remember: 'ALLOW',
    dxos_execute_record_action: 'ASK',
    dxos_alarm_action: 'ASK',
  }),
  ops: OPS_HITL_PRESET,
  ops_with_hitl: OPS_HITL_PRESET,
  admin_builder: Object.freeze({
    dxos_inspect_architecture: 'ALLOW',
    dxos_recommend_page_blueprint: 'ALLOW',
    dxos_compose_page_blocks: 'ASK',
    dxos_configure_workflow: 'ASK',
    dxos_search_enterprise_context: 'ALLOW',
    dxos_export_report: 'ALLOW',
    dxos_get_playbook: 'ALLOW',
  }),
});

function projectCompactAiProfile(profile) {
  if (!profile || typeof profile !== 'object') return profile;
  const toolPerms = profile.toolPermissions && typeof profile.toolPermissions === 'object'
    ? profile.toolPermissions
    : {};
  const promptStr = typeof profile.systemPrompt === 'string' ? profile.systemPrompt.trim() : '';
  return {
    username: profile.username || null,
    nickname: profile.nickname || null,
    position: profile.position || null,
    departmentScope: profile.departmentScope || null,
    organizationId: profile.organizationId || null,
    bio: typeof profile.bio === 'string' ? profile.bio.slice(0, 160) : '',
    greeting: typeof profile.greeting === 'string' ? profile.greeting.slice(0, 180) : '',
    allowedRoles: Array.isArray(profile.allowedRoles) ? profile.allowedRoles : [],
    portalBindings: Array.isArray(profile.portalBindings) ? profile.portalBindings : [],
    enabled: profile.enabled !== false,
    isAdminBuilder: Boolean(profile.isAdminBuilder),
    llmService: profile.llmService || null,
    modelName: profile.modelName || null,
    hasSystemPrompt: Boolean(promptStr),
    toolPermissionCount: Object.keys(toolPerms).length,
  };
}
const WORKFLOW_CONNECTORS_SETUP_URL = '/admin/settings/workflow/connectors';
const POISON_PILL_TOKEN_KEYS = new Set(['accessToken', 'accessTokenHash', 'rotateToken']);
const ALLOWED_SYSTEM_SETTINGS_WRITE_KEYS = new Set(['title', 'appLang', 'logo', 'allowSignUp', 'enabledLanguages']);
const PRIVILEGED_SYSTEM_ROLE_NAMES = new Set(['root', 'admin', 'ldx_sysadmin']);

function isStrictRootOrAdmin(actor) {
  if (!actor) return false;
  if (actor.isRoot) return true;
  return Array.isArray(actor.roleNames) && actor.roleNames.some((r) => r === 'root' || r === 'admin');
}

const USER_CREATE_USERNAME_RE = /^[a-z][a-z0-9._-]{2,49}$/;
const USER_CREATE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESERVED_USER_CREATE_NAMES = new Set(['root', 'admin', 'system', 'superuser', 'administrator']);

function generateStrongTempPassword(length = 16) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_+=';
  const all = upper + lower + digits + symbols;
  const targetLen = Math.max(12, Number(length) || 16);
  const chars = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];
  while (chars.length < targetLen) {
    chars.push(all[crypto.randomInt(all.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

async function assertStrictSuperAdminRoot(ctx, db, actor, failFn) {
  const deniedMsg = 'Chỉ Super Admin (root) mới được phép nhờ Agent tạo tài khoản người dùng mới.';
  if (!actor || !actor.isRoot) {
    throw failFn('SUPER_ADMIN_REQUIRED', 403, deniedMsg);
  }
  const uid = Number(actor.userId);
  if (!Number.isFinite(uid) || uid <= 0) {
    throw failFn('SUPER_ADMIN_REQUIRED', 403, deniedMsg);
  }
  const rawHeaderRole = typeof ctx?.get === 'function'
    ? ctx.get('X-Role')
    : (ctx?.request?.headers?.['x-role'] || ctx?.headers?.['x-role']);
  if (rawHeaderRole != null && String(rawHeaderRole).trim() !== '' && String(rawHeaderRole).trim().toLowerCase() !== 'root') {
    throw failFn('SUPER_ADMIN_REQUIRED', 403, deniedMsg);
  }

  let confirmedInDb = false;
  const rolesUsersRepo = db?.getRepository?.('rolesUsers');
  if (rolesUsersRepo && typeof rolesUsersRepo.find === 'function') {
    const bindings = (await runWithSystemRlsBypass(db, () => rolesUsersRepo.find({ filter: { userId: uid }, limit: 100 }))) || [];
    if (bindings.some((b) => String(val(b, 'roleName') || '').trim() === 'root')) {
      confirmedInDb = true;
    }
  }
  if (!confirmedInDb) {
    const usersRepo = db?.getRepository?.('users');
    if (usersRepo && typeof usersRepo.findOne === 'function') {
      const userRow = await runWithSystemRlsBypass(db, () =>
        usersRepo.findOne({ filter: { id: uid }, appends: ['roles'] }).catch(() => usersRepo.findOne({ filter: { id: uid } })));
      const dbRoles = Array.isArray(val(userRow, 'roles'))
        ? val(userRow, 'roles').map((r) => (typeof r === 'string' ? r : val(r, 'name')))
        : [];
      if (dbRoles.some((r) => String(r || '').trim() === 'root')) {
        confirmedInDb = true;
      }
    }
  }
  if (!confirmedInDb) {
    throw failFn('SUPER_ADMIN_REQUIRED', 403, deniedMsg);
  }
}

function projectSafeUserRecord(u, valFn, rolesList = null) {
  const rawRoles = Array.isArray(rolesList)
    ? rolesList
    : (Array.isArray(valFn(u, 'roles')) ? valFn(u, 'roles') : []);
  const roleNames = [...new Set(rawRoles.map((r) => (typeof r === 'string' ? r : valFn(r, 'name'))).filter(Boolean))];
  return {
    id: valFn(u, 'id') ?? null,
    username: valFn(u, 'username') || null,
    nickname: valFn(u, 'nickname') || null,
    email: valFn(u, 'email') || null,
    phone: valFn(u, 'phone') || null,
    status: valFn(u, 'status') ?? null,
    roles: roleNames,
    createdAt: valFn(u, 'createdAt') || null,
    updatedAt: valFn(u, 'updatedAt') || null,
  };
}

function projectSafeEmployeeRecord(emp, valFn) {
  const userObj = valFn(emp, 'user');
  const userRoles = Array.isArray(valFn(userObj, 'roles'))
    ? valFn(userObj, 'roles').map((r) => (typeof r === 'string' ? r : valFn(r, 'name'))).filter(Boolean)
    : undefined;
  return {
    id: valFn(emp, 'id') ?? null,
    code: valFn(emp, 'code') || null,
    name: valFn(emp, 'name') || null,
    email: valFn(emp, 'email') || null,
    phone: valFn(emp, 'phone') || null,
    position: valFn(emp, 'position') || null,
    active: valFn(emp, 'active') !== false,
    organizationId: valFn(emp, 'organizationId') || null,
    departmentId: valFn(emp, 'departmentId') ?? null,
    userId: valFn(emp, 'userId') ?? valFn(userObj, 'id') ?? null,
    ...(userObj ? { username: valFn(userObj, 'username') || null } : {}),
    ...(userRoles ? { roles: userRoles } : {}),
  };
}

function projectSafeSystemSettings(row, valFn) {
  if (!row) return null;
  return stripSensitiveFields({
    id: valFn(row, 'id') ?? null,
    title: valFn(row, 'title') || null,
    appLang: valFn(row, 'appLang') || null,
    logo: valFn(row, 'logo') || null,
    allowSignUp: valFn(row, 'allowSignUp') ?? null,
    enabledLanguages: valFn(row, 'enabledLanguages') || null,
    smsEnabled: valFn(row, 'smsEnabled') ?? null,
    createdAt: valFn(row, 'createdAt') || null,
    updatedAt: valFn(row, 'updatedAt') || null,
  });
}

async function emitPlatformAuditLog(db, ctx, actor, orgId, action, argsSummary, resultSummary, status = 'ok') {
  try {
    await recordAiAuditLog(db, {
      actorUserId: actor?.userId ?? null,
      actorUsername: actor?.username ?? null,
      organizationId: orgId || actor?.organizationId || null,
      channel: ctx?.state?.dxosAuditChannel || 'ai-tool',
      aiEmployee: ctx?.state?.dxosAiUsername || (actor?.isAdmin ? 'dxos-architect' : null),
      toolName: 'dxos_configure_platform',
      argsSummary: stripSensitiveFields({ action, ...cloneCleanPlain(argsSummary || {}) }),
      status,
      resultSummary: typeof resultSummary === 'string' ? resultSummary : JSON.stringify(stripSensitiveFields(resultSummary || {})).slice(0, 300),
    });
  } catch {
    // Best-effort audit when minimal test DB omits latticeAiAuditLogs
  }
}

const PROTO_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ORG_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;
const PROTECTED_CORE_AI_USERNAMES = new Set(['dxos-architect', 'dxos-coordinator']);
const BUILTIN_NOCOBASE_BOT_USERNAMES = new Set(['atlas', 'dara', 'dex', 'ellis', 'lexi', 'nathan', 'vera', 'viz']);
const RESERVED_AI_USERNAMES = new Set(['root', 'admin', 'system', 'anonymous', 'public']);
const FORBIDDEN_DELEGATION_ROLES = new Set(['root', 'admin', 'ldx_admin', 'ldx_sysadmin', 'anonymous', 'public']);
const SAFE_LOCALE_RE = /^[a-z]{2,3}(-[A-Z0-9]{2,4})?$/;
const XSS_OR_CONTROL_RE = /(?:<[^>]*>|javascript:|vbscript:|data:text\/html|on\w+\s*=|[\u0000-\u001f\u007f])/i;

function assertSafeLogoField(rawLogo, failTool) {
  let urlCandidate = '';
  let cleanObj = null;
  if (typeof rawLogo === 'string') {
    urlCandidate = rawLogo.trim();
    cleanObj = { url: urlCandidate };
  } else if (isPlainObject(rawLogo)) {
    const allowedLogoKeys = new Set(['id', 'url', 'title', 'filename', 'extname', 'mimetype', 'size']);
    cleanObj = {};
    for (const [k, v] of Object.entries(rawLogo)) {
      if (PROTO_POLLUTION_KEYS.has(k) || !allowedLogoKeys.has(k)) continue;
      if (typeof v === 'string' && k !== 'url' && (XSS_OR_CONTROL_RE.test(v) || v.includes('<') || v.includes('>'))) {
        throw failTool('SYSTEM_SETTINGS_XSS_BLOCKED', 400, `Trường logo.${k} chứa ký tự/biểu thức HTML không an toàn.`);
      }
      cleanObj[k] = typeof v === 'string' ? v.trim() : v;
    }
    urlCandidate = typeof cleanObj.url === 'string' ? cleanObj.url.trim() : '';
  } else {
    throw failTool('SYSTEM_SETTINGS_LOGO_INVALID', 400, 'logo phải là đường dẫn URL hoặc đối tượng { url }.');
  }
  if (!urlCandidate) {
    if (cleanObj.id != null) return cleanObj;
    throw failTool('SYSTEM_SETTINGS_LOGO_INVALID', 400, 'logo phải chứa url hợp lệ.');
  }
  if (
    urlCandidate.length > 2048
    || /[\u0000-\u001f\u007f\s<>\\]/.test(urlCandidate)
    || /^(?:javascript|vbscript|data):/i.test(urlCandidate)
  ) {
    throw failTool('SYSTEM_SETTINGS_LOGO_UNSAFE', 400, 'URL logo chứa giao thức hoặc ký tự không an toàn (chặn XSS/SSRF).');
  }
  if (urlCandidate.startsWith('/')) {
    if (urlCandidate.startsWith('//') || /(?:^|\/)\.\.(?:\/|$)/.test(urlCandidate)) {
      throw failTool('SYSTEM_SETTINGS_LOGO_UNSAFE', 400, 'Đường dẫn logo tương đối không được chứa "//" hoặc "..".');
    }
    cleanObj.url = urlCandidate;
    return cleanObj;
  }
  cleanObj.url = assertSafeHttpEndpointUrl(urlCandidate, failTool, { allowInternalStack: false });
  return cleanObj;
}

function validateSystemSettingsPatch(args, failTool) {
  const patch = {};
  if (args.title !== undefined) {
    if (typeof args.title !== 'string') {
      throw failTool('SYSTEM_SETTINGS_TITLE_INVALID', 400, 'title phải là chuỗi ký tự.');
    }
    const cleanTitle = args.title.trim();
    if (!cleanTitle || cleanTitle.length > 120) {
      throw failTool('SYSTEM_SETTINGS_TITLE_INVALID', 400, 'title phải có độ dài 1..120 ký tự.');
    }
    if (XSS_OR_CONTROL_RE.test(cleanTitle) || cleanTitle.includes('<') || cleanTitle.includes('>')) {
      throw failTool('SYSTEM_SETTINGS_XSS_BLOCKED', 400, 'title không được chứa thẻ HTML, <script> hoặc ký tự điều khiển.');
    }
    patch.title = cleanTitle;
  }
  if (args.appLang !== undefined) {
    const cleanLang = typeof args.appLang === 'string' ? args.appLang.trim() : '';
    if (!SAFE_LOCALE_RE.test(cleanLang)) {
      throw failTool('SYSTEM_SETTINGS_LANG_INVALID', 400, 'appLang không hợp lệ (ví dụ hợp lệ: vi-VN, en-US, vi, en).');
    }
    patch.appLang = cleanLang;
  }
  if (args.allowSignUp !== undefined) {
    patch.allowSignUp = Boolean(args.allowSignUp);
  }
  if (args.enabledLanguages !== undefined) {
    if (!Array.isArray(args.enabledLanguages)) {
      throw failTool('SYSTEM_SETTINGS_LANG_INVALID', 400, 'enabledLanguages phải là mảng mã ngôn ngữ.');
    }
    patch.enabledLanguages = args.enabledLanguages.map((item) => {
      const clean = String(item || '').trim();
      if (!SAFE_LOCALE_RE.test(clean)) {
        throw failTool('SYSTEM_SETTINGS_LANG_INVALID', 400, `Mã ngôn ngữ "${clean}" không hợp lệ.`);
      }
      return clean;
    });
  }
  if (args.logo !== undefined) {
    patch.logo = assertSafeLogoField(args.logo, failTool);
  }
  return patch;
}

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
  const stackHosts = new Set(['orion-ld', 'nocobase', 'lattice-dx-orion-ld']);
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
    description: 'Zero-Trust Admin Platform Configurator covering 6 subsystems: Public Forms (form_list/get/save/toggle/delete/list_submissions), Approval Policies & Role Delegations (approval_*, delegation_*), IIoT Broker & Orion-LD (broker_*), Business Packs / Event Webhooks / Omnichannel Notify / Cold Snapshots (pack_*, event_*, notify_*, snapshot_*), Custom Personalized AI Employees (ai_list_profiles, ai_get_profile, ai_save_profile, ai_toggle_profile, ai_delete_profile), and Zero-Trust Platform Users, Employees, System Settings & Global AI Admin (users_list, user_create [Super Admin root only], user_assign_roles, employees_list, employee_bind_org_dept, system_settings_get, system_settings_update, ai_list_all_employees, ai_toggle_any_employee, ai_assign_roles). Never reads or exposes raw Vault secrets or PKI private keys.',
    prepareArgs(raw) {
      assertNoProtoKeys(raw, failTool);
      if (!isPlainObject(raw)) return raw;
      const assertNoPoisonPills = (obj) => {
        if (!isPlainObject(obj)) return;
        for (const k of POISON_PILL_TOKEN_KEYS) {
          if (Object.hasOwn(obj, k) && obj[k] !== undefined) {
            throw failTool(
              'ZERO_TRUST_TOKEN_FORBIDDEN',
              403,
              `Không được phép truyền trường nhạy cảm "${k}" qua dxos_configure_platform theo chính sách Zero-Trust.`,
            );
          }
        }
        if (Object.hasOwn(obj, 'allowSelfApproval') && obj.allowSelfApproval !== undefined) {
          throw failTool(
            'SELF_APPROVAL_BYPASS_FORBIDDEN',
            403,
            'Không được phép truyền "allowSelfApproval" qua dxos_configure_platform để tránh tự phê duyệt vượt kiểm soát.',
          );
        }
      };
      assertNoPoisonPills(raw);
      const next = {};
      for (const [k, v] of Object.entries(raw)) {
        if (PROTO_POLLUTION_KEYS.has(k)) continue;
        next[k] = v;
      }
      for (const wrapperKey of ['input', 'context', 'payload']) {
        if (isPlainObject(next[wrapperKey])) {
          assertNoPoisonPills(next[wrapperKey]);
          for (const [ik, iv] of Object.entries(next[wrapperKey])) {
            if (PROTO_POLLUTION_KEYS.has(ik)) continue;
            if (!Object.hasOwn(next, ik) || next[ik] === undefined) next[ik] = iv;
          }
          delete next[wrapperKey];
        }
      }
      if (next.action === undefined && typeof next.operation === 'string' && next.operation.trim()) {
        next.action = next.operation.trim();
        delete next.operation;
      }
      if (typeof next.logo === 'string') {
        next.logo = { url: next.logo };
      }
      return next;
    },
    schema: {
      description: 'Unified Zero-Trust Platform Configuration command.',
      properties: {
        action: {
          type: 'string',
          required: true,
          description: `Hành động cấu hình nền tảng cần thực thi (Hợp lệ: ${CONFIGURE_PLATFORM_ACTIONS.join(', ')}).`,
          enum: CONFIGURE_PLATFORM_ACTIONS,
        },
        organizationId: { type: 'string', maxLength: 80, description: 'Mã tổ chức mục tiêu (chỉ root được phép chỉ định tổ chức khác).' },
        dryRun: { type: 'boolean', default: false, description: 'Chạy thử nghiệm kiểm tra quyền và dữ liệu mà không ghi thay đổi vào CSDL.' },
        id: { type: 'integer', description: 'ID bản ghi mục tiêu khi xem/cập nhật/xóa.' },
        goal: { type: 'string', maxLength: 1000, description: 'Mô tả mục tiêu nghiệp vụ bằng ngôn ngữ tự nhiên.' },
        publicRoute: { type: 'string', maxLength: 120, description: 'Đường dẫn công khai (/v/form/:slug) của Public Form.' },
        portalSlug: { type: 'string', maxLength: 80, description: 'Slug của Portal liên kết với biểu mẫu hoặc AI.' },
        // Public Forms
        slug: { type: 'string', maxLength: 80, description: 'Slug định danh duy nhất của Public Form (/v/form/:slug).' },
        formKey: { type: 'string', maxLength: 80, description: 'Khóa biểu mẫu (alias của slug).' },
        title: { type: 'string', maxLength: 180, description: 'Tiêu đề biểu mẫu, thông báo kiểm thử hoặc tên ứng dụng trong systemSettings.' },
        name: { type: 'string', maxLength: 180, description: 'Tên hiển thị của chính sách, gói giải pháp hoặc AI Employee.' },
        description: { type: 'string', maxLength: 2000, description: 'Mô tả chi tiết biểu mẫu, chính sách phê duyệt hoặc hồ sơ.' },
        targetCollection: { type: 'string', maxLength: 80, description: 'Collection đích nhận dữ liệu từ Public Form hoặc chính sách phê duyệt.' },
        allowedFieldsJson: { type: 'array', description: 'Danh sách tên trường được phép ghi từ Public Form.', items: { type: 'object' } },
        fields: { type: 'array', description: 'Danh sách cấu hình trường hiển thị trên Public Form.', items: { type: 'object' } },
        fieldsJson: { type: 'array', description: 'Bí danh danh sách cấu hình trường của Public Form.', items: { type: 'object' } },
        defaultValuesJson: { type: 'object', description: 'Giá trị mặc định gán tự động cho bản ghi tạo từ Public Form.' },
        defaults: { type: 'object', description: 'Bí danh của defaultValuesJson.' },
        requireAccessToken: { type: 'boolean', description: 'Bắt buộc có token truy cập (hệ thống tự sinh phía server, không truyền token qua tool).' },
        requireToken: { type: 'boolean', description: 'Bí danh của requireAccessToken.' },
        honeypotField: { type: 'string', maxLength: 64, description: 'Tên trường ẩn chống bot spam trên Public Form.' },
        rateLimitPerMinute: { type: 'integer', description: 'Giới hạn số lượt gửi biểu mẫu mỗi phút.' },
        workflowRuleKey: { type: 'string', maxLength: 128, description: 'Mã quy tắc LatticeFlow kích hoạt khi biểu mẫu được gửi.' },
        formId: { type: 'integer', description: 'ID của Public Form.' },
        status: { type: 'string', maxLength: 64, description: 'Bộ lọc trạng thái bản ghi (active, pending, delivered, failed, v.v.).' },
        search: { type: 'string', maxLength: 120, description: 'Từ khóa tìm kiếm theo tên, username, email hoặc mã.' },
        page: { type: 'integer', description: 'Số trang phân trang (bắt đầu từ 1).' },
        pageSize: { type: 'integer', description: 'Số lượng bản ghi mỗi trang.' },
        limit: { type: 'integer', description: 'Số lượng bản ghi tối đa trả về.' },
        // Approval Policies & Delegations
        policyKey: { type: 'string', maxLength: 64, description: 'Khóa định danh chính sách phê duyệt M-of-N.' },
        policyId: { type: 'integer', description: 'ID chính sách phê duyệt.' },
        triggerOperation: { type: 'string', maxLength: 32, description: 'Thao tác kích hoạt phê duyệt (create, update, delete, custom).' },
        stageName: { type: 'string', maxLength: 120, description: 'Tên bước phê duyệt mặc định.' },
        allowDelegation: { type: 'boolean', description: 'Cho phép người phê duyệt ủy quyền tạm thời cho người khác.' },
        approvalMode: { type: 'string', description: 'Cơ chế biểu quyết phê duyệt (sequential, parallel, parallel_m_of_n).', enum: ['sequential', 'parallel', 'parallel_m_of_n'] },
        requiredApprovals: { type: 'integer', description: 'Số phiếu thuận M tối thiểu trong chế độ parallel_m_of_n.' },
        approverRoles: { type: 'array', description: 'Danh sách vai trò có quyền phê duyệt.', items: { type: 'string', description: 'Tên vai trò.' } },
        tiers: { type: 'array', description: 'Danh sách tầng/cấp phê duyệt.', items: { type: 'object' } },
        stagesJson: { type: 'array', description: 'Cấu trúc các bước phê duyệt tuần tự/song song.', items: { type: 'object' } },
        stages: { type: 'array', description: 'Bí danh của stagesJson.', items: { type: 'object' } },
        slaMinutes: { type: 'integer', description: 'Thời hạn SLA xử lý tính bằng phút.' },
        slaHours: { type: 'number', description: 'Thời hạn SLA xử lý tính bằng giờ.' },
        escalateToRole: { type: 'string', maxLength: 64, description: 'Vai trò nhận leo thang khi quá hạn SLA.' },
        conditionJson: { type: 'object', description: 'Điều kiện áp dụng chính sách phê duyệt.' },
        notifyChannels: { type: 'array', description: 'Các kênh thông báo khi có yêu cầu phê duyệt mới.', items: { type: 'string', description: 'Tên kênh thông báo.' } },
        priority: { type: 'integer', description: 'Độ ưu tiên áp dụng chính sách.' },
        delegationUid: { type: 'string', maxLength: 64, description: 'Mã UID của bản ghi ủy quyền cần thu hồi.' },
        delegateUserId: { type: 'integer', description: 'ID người dùng được ủy quyền.' },
        delegateUsername: { type: 'string', maxLength: 80, description: 'Username của người dùng được ủy quyền.' },
        delegatorUserId: { type: 'integer', description: 'ID người dùng thực hiện ủy quyền.' },
        roleName: { type: 'string', maxLength: 64, description: 'Tên vai trò được ủy quyền (không bao gồm root/admin).' },
        scopeCollection: { type: 'string', maxLength: 80, description: 'Collection giới hạn phạm vi ủy quyền.' },
        reason: { type: 'string', maxLength: 500, description: 'Lý do tạo hoặc thu hồi ủy quyền.' },
        startsAt: { type: 'string', maxLength: 64, description: 'Thời điểm bắt đầu hiệu lực ủy quyền (ISO 8601).' },
        endsAt: { type: 'string', maxLength: 64, description: 'Thời điểm hết hạn ủy quyền (ISO 8601).' },
        durationHours: { type: 'number', description: 'Thời lượng ủy quyền tính bằng giờ.' },
        durationDays: { type: 'number', description: 'Thời lượng ủy quyền tính bằng ngày.' },
        // IIoT Broker & Orion-LD
        deviceKey: { type: 'string', maxLength: 64, description: 'Mã khóa thiết bị IIoT trên Broker.' },
        assetId: { type: 'integer', description: 'ID tài sản liên kết với thiết bị IIoT.' },
        assetEntityId: { type: 'string', maxLength: 200, description: 'URN NGSI-LD của thực thể tài sản.' },
        mqttClientId: { type: 'string', maxLength: 128, description: 'Client ID MQTT khi cấp phát thiết bị.' },
        metadataJson: { type: 'object', description: 'Siêu dữ liệu mở rộng gắn với thiết bị hoặc subscription.' },
        subscriptionKey: { type: 'string', maxLength: 64, description: 'Khóa định danh Orion-LD subscription.' },
        entityType: { type: 'string', maxLength: 80, description: 'Loại thực thể NGSI-LD theo dõi (ví dụ Asset, ColdRoom).' },
        entityTypes: { type: 'array', description: 'Danh sách loại thực thể NGSI-LD theo dõi.', items: { type: 'string', description: 'Loại thực thể NGSI-LD.' } },
        watchedAttributes: { type: 'array', description: 'Danh sách thuộc tính theo dõi biến động.', items: { type: 'string', description: 'Tên thuộc tính.' } },
        watchedAttrs: { type: 'array', description: 'Bí danh của watchedAttributes.', items: { type: 'string', description: 'Tên thuộc tính.' } },
        notificationUrl: { type: 'string', maxLength: 512, description: `Webhook/HTTP callback URL (defaults to "${DEFAULT_ORION_NOTIFICATION_ENDPOINT}" when omitted on broker_create_orion_subscription).` },
        callbackUrl: { type: 'string', maxLength: 512, description: `Alias of notificationUrl (defaults to "${DEFAULT_ORION_NOTIFICATION_ENDPOINT}" when omitted on broker_create_orion_subscription).` },
        notificationEndpoint: { type: 'string', maxLength: 512, description: `Orion-LD notification endpoint URL (defaults to "${DEFAULT_ORION_NOTIFICATION_ENDPOINT}" when omitted).` },
        throttling: { type: 'integer', description: 'Khoảng giãn cách tối thiểu giữa các thông báo Orion-LD (giây).' },
        throttlingSec: { type: 'integer', description: 'Bí danh của throttling (giây).' },
        // Business Packs, Events, Notify, Cold Snapshots
        packKey: { type: 'string', description: 'Khóa gói giải pháp nghiệp vụ cài đặt sẵn (cmms-maintenance hoặc coldchain-partner-settlement).', enum: ['cmms-maintenance', 'coldchain-partner-settlement'] },
        options: { type: 'object', description: 'Tùy chọn bổ sung khi cài đặt Business Pack.' },
        connectorKey: { type: 'string', maxLength: 64, description: 'Khóa định danh connector trong dxosVault.' },
        connectorId: { type: 'integer', description: 'ID connector trong bảng latticeConnectors.' },
        targetUrl: { type: 'string', maxLength: 512, description: 'URL endpoint đích cho webhook subscription hoặc kiểm thử thông báo.' },
        path: { type: 'string', maxLength: 200, description: 'Đường dẫn tương đối gắn sau baseUrl của connector.' },
        eventType: { type: 'string', maxLength: 255, description: 'Loại sự kiện nghiệp vụ đăng ký nhận webhook.' },
        eventPattern: { type: 'string', maxLength: 255, description: 'Mẫu khớp sự kiện (wildcard) khi đăng ký webhook.' },
        subscriptionId: { type: 'integer', description: 'ID bản ghi webhook/event subscription.' },
        eventId: { type: 'string', maxLength: 128, description: 'ID sự kiện cần phát lại từ Dead-Letter Queue (DLQ).' },
        deliveryIds: { type: 'array', description: 'Danh sách ID bản ghi gửi thất bại cần phát lại.', items: { type: 'integer', description: 'ID bản ghi delivery.' } },
        channel: { type: 'string', maxLength: 40, description: 'Kênh thông báo kiểm thử (telegram, slack, email_smtp, smtp, webhook).' },
        channels: { type: 'array', description: 'Danh sách kênh thông báo.', items: { type: 'string', description: 'Tên kênh thông báo.' } },
        target: { type: 'string', maxLength: 255, description: 'Địa chỉ người nhận (email, chatId hoặc webhook URL).' },
        body: { type: 'string', maxLength: 4000, description: 'Nội dung tin nhắn kiểm thử thông báo.' },
        collectionName: { type: 'string', maxLength: 80, description: 'Tên collection cần đóng băng snapshot lạnh.' },
        sourceCollection: { type: 'string', maxLength: 80, description: 'Bí danh tên collection nguồn cho snapshot lạnh.' },
        collection: { type: 'string', maxLength: 80, description: 'Bí danh tên collection.' },
        recordId: { type: 'integer', description: 'ID bản ghi đơn lẻ cần đóng băng snapshot.' },
        tag: { type: 'string', maxLength: 120, description: 'Nhãn đánh dấu bản snapshot lạnh.' },
        tier: { type: 'string', description: 'Tầng lưu trữ snapshot (cold hoặc warm).', enum: ['cold', 'warm'] },
        retentionDays: { type: 'integer', description: 'Số ngày lưu trữ bản snapshot.' },
        filter: { type: 'object', description: 'Bộ lọc bản ghi khi tạo snapshot lạnh.' },
        coldStorageUri: { type: 'string', maxLength: 512, description: 'URI kho lưu trữ lạnh đích (ví dụ s3://...).' },
        // Custom Personalized AI Employees & Global AI Admin
        username: { type: 'string', maxLength: 64, description: 'Username của AI Employee hoặc người dùng mục tiêu.' },
        targetUsername: { type: 'string', maxLength: 64, description: 'Bí danh username mục tiêu cho thao tác quản trị user hoặc AI Employee.' },
        nickname: { type: 'string', maxLength: 120, description: 'Tên hiển thị của AI Employee.' },
        bio: { type: 'string', maxLength: 1000, description: 'Mô tả vai trò chuyên môn của AI Employee.' },
        position: { type: 'string', maxLength: 120, description: 'Chức danh nhân sự hoặc AI Employee.' },
        departmentScope: { type: 'string', maxLength: 80, description: 'Phạm vi phòng ban phụ trách của AI Employee.' },
        avatar: { type: 'string', maxLength: 80, description: 'Mã avatar của AI Employee.' },
        greeting: { type: 'string', maxLength: 1000, description: 'Lời chào mở đầu phiên chat của AI Employee.' },
        systemPrompt: { type: 'string', maxLength: 8000, description: 'System prompt định hướng hành vi cho AI Employee.' },
        allowedRoles: { type: 'array', description: 'Danh sách vai trò được phép gọi AI Employee này.', items: { type: 'string', description: 'Tên vai trò.' } },
        portalBindings: { type: 'array', description: 'Danh sách slug Portal gắn AI Employee này.', items: { type: 'string', description: 'Slug Portal hoặc *.' } },
        toolPermissions: { type: 'object', description: 'Bản đồ quyền từng công cụ (ALLOW, ASK, OFF).' },
        toolPermissionsPreset: { type: 'string', enum: ['ops', 'qa', 'readonly', 'analyst', 'readonly_ops', 'ops_with_hitl', 'admin_builder'], description: 'Preset bộ quyền công cụ cho ai_save_profile (ops, ops_with_hitl, qa, readonly, readonly_ops, analyst, admin_builder).' },
        includeDetails: { type: 'boolean', default: false, description: 'Khi true, ai_list_profiles / ai_get_profile trả về đầy đủ systemPrompt và toolPermissions.' },
        quickPrompts: { type: 'array', description: 'Danh sách câu gợi ý nhanh cho người dùng.', items: { type: 'object' } },
        mcpServers: { type: 'array', description: 'Danh sách kết nối MCP bên ngoài cho AI Employee.', items: { type: 'object' } },
        llmService: { type: 'string', maxLength: 80, description: 'Mã dịch vụ LLM gán cho AI Employee.' },
        modelService: { type: 'string', maxLength: 80, description: 'Bí danh mã dịch vụ LLM.' },
        modelName: { type: 'string', maxLength: 120, description: 'Tên mô hình LLM sử dụng (ví dụ deepseek-chat).' },
        autoBindActiveLlm: { type: 'boolean', default: true, description: 'Tự động gắn LLM đang kích hoạt nếu chưa chỉ định.' },
        active: { type: 'boolean', description: 'Trạng thái kích hoạt (true/false).' },
        enabled: { type: 'boolean', description: 'Bật hoặc tắt trạng thái hoạt động.' },
        includeBuiltIn: { type: 'boolean', description: 'Bao gồm các AI Employees mặc định khi gọi ai_list_all_employees.' },
        isAdminBuilder: { type: 'boolean', description: 'Cấp quyền AI Admin Builder (chỉ root/admin thực thụ được phép sửa).' },
        allowSubAgentDispatch: { type: 'boolean', description: 'Cho phép điều phối sub-agent (chỉ root/admin thực thụ được phép sửa).' },
        // Platform Users, Employees & System Settings
        userId: { type: 'integer', description: 'ID người dùng trong bảng users.' },
        fullName: { type: 'string', maxLength: 120, description: 'Họ và tên đầy đủ của người dùng / nhân sự mới (dùng cho user_create).' },
        password: { type: 'string', maxLength: 128, description: 'Mật khẩu khởi tạo cho user_create (tối thiểu 8 ký tự; bỏ trống để tự sinh mật khẩu tạm an toàn 16 ký tự).' },
        createEmployee: { type: 'boolean', description: 'Tự động tạo hồ sơ nhân sự trong latticeEmployees khi chạy user_create (mặc định true).' },
        roles: { type: 'array', description: 'Danh sách tên vai trò cần gán cho người dùng hoặc AI Employee.', items: { type: 'string', description: 'Tên vai trò.' } },
        roleNames: { type: 'array', description: 'Bí danh danh sách tên vai trò.', items: { type: 'string', description: 'Tên vai trò.' } },
        mode: { type: 'string', description: 'Chế độ cập nhật vai trò (set, add, remove) hoặc chế độ lưu profile AI (create, update).', enum: ['set', 'add', 'remove', 'create', 'update'] },
        employeeId: { type: 'integer', description: 'ID bản ghi nhân sự trong latticeEmployees.' },
        employeeCode: { type: 'string', maxLength: 64, description: 'Mã nhân sự (code) trong latticeEmployees.' },
        departmentId: { type: 'integer', description: 'ID phòng ban trong bảng departments khi gắn nhân sự.' },
        email: { type: 'string', maxLength: 160, description: 'Email nhân sự hoặc bộ lọc.' },
        phone: { type: 'string', maxLength: 40, description: 'Số điện thoại nhân sự.' },
        appLang: { type: 'string', maxLength: 20, description: 'Ngôn ngữ giao diện mặc định trong systemSettings (ví dụ vi-VN, en-US).' },
        logo: { type: 'object', description: 'Cấu hình logo hiển thị trong systemSettings.' },
        allowSignUp: { type: 'boolean', description: 'Cho phép tự đăng ký tài khoản trong systemSettings.' },
        enabledLanguages: { type: 'array', description: 'Danh sách mã ngôn ngữ được bật trên toàn hệ thống.', items: { type: 'string', description: 'Mã ngôn ngữ (vi-VN, en-US).' } },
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
        const isSmtpChannel = channel === 'smtp' || channel === 'email_smtp' || channel === 'email';
        const notifyMod = buildNotifyModule();
        try {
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
          const msgText = res ? `${res.code || ''} ${res.errorCode || ''} ${res.error || ''} ${res.message || ''}` : '';
          const lowerMsg = msgText.toLowerCase();
          const isSmtpUnconfiguredMsg = (lowerMsg.includes('smtp') && (lowerMsg.includes('chưa') || lowerMsg.includes('not')) && lowerMsg.includes('config'))
            || /smtp_not_configured|econnrefused|enotfound|etimedout/i.test(msgText);
          if (isSmtpChannel && res && (res.ok === false || res.errorCode === 'SMTP_NOT_CONFIGURED' || isSmtpUnconfiguredMsg)) {
            return stripSensitiveFields({
              action,
              organizationId: orgId,
              dryRun,
              channel,
              ok: false,
              configured: false,
              errorCode: 'SMTP_NOT_CONFIGURED',
              setupUrl: WORKFLOW_CONNECTORS_SETUP_URL,
              guidance: `Kênh gửi email SMTP chưa được cấu hình hoặc máy chủ thư không phản hồi. Hãy thiết lập kết nối tại ${WORKFLOW_CONNECTORS_SETUP_URL}.`,
              ...res,
            });
          }
          return stripSensitiveFields({
            action,
            organizationId: orgId,
            dryRun,
            setupUrl: WORKFLOW_CONNECTORS_SETUP_URL,
            ...res,
          });
        } catch (notifyErr) {
          const errMsg = String(notifyErr?.message || '');
          const errCode = String(notifyErr?.code || '');
          if (
            isSmtpChannel
            && (
              errCode === 'SMTP_NOT_CONFIGURED'
              || errCode === 'CONNECTOR_NOT_FOUND'
              || notifyErr?.status === 503
              || /smtp|econnrefused|enotfound|etimedout|not configured|chưa cấu hình|chưa sẵn sàng/i.test(`${errCode} ${errMsg}`)
            )
          ) {
            return {
              action,
              organizationId: orgId,
              dryRun,
              channel,
              ok: false,
              configured: false,
              errorCode: errCode || 'SMTP_NOT_CONFIGURED',
              setupUrl: WORKFLOW_CONNECTORS_SETUP_URL,
              guidance: `Kênh gửi email SMTP chưa được cấu hình hoặc chưa sẵn sàng. Vui lòng thiết lập connector email tại ${WORKFLOW_CONNECTORS_SETUP_URL}.`,
            };
          }
          throw notifyErr;
        }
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
          ? ((await runWithSystemRlsBypass(db, () => profRepo.find({ sort: ['username'], limit: 200 }))) || [])
          : [];
        const searchQ = String(args.search || '').trim().toLowerCase();
        const includeDetails = args.includeDetails === true;
        const scopedFull = rows
          .filter((r) => {
            const pOrg = String(val(r, 'organizationId') || '').trim();
            return !pOrg || pOrg === 'default' || pOrg === orgId;
          })
          .map((r) => serializeProfile(r, orgId))
          .filter((p) => {
            if (!searchQ) return true;
            const hay = `${p.username || ''} ${p.nickname || ''} ${p.position || ''} ${p.departmentScope || ''} ${p.bio || ''}`.toLowerCase();
            return hay.includes(searchQ);
          });
        const profiles = includeDetails ? scopedFull : scopedFull.map((p) => projectCompactAiProfile(p));
        const activeLlm = await resolveActiveLlmForProfile(db, process.env);
        return {
          action,
          organizationId: orgId,
          includeDetails,
          count: profiles.length,
          activeLlm,
          profiles,
        };
      }

      if (action === 'ai_get_profile') {
        const username = String(args.username || args.targetUsername || '').trim().toLowerCase();
        if (!username) {
          throw failTool('AI_USERNAME_REQUIRED', 400, 'Cần username để tra cứu hồ sơ nhân sự AI.');
        }
        const { serializeProfile } = getProfileService();
        const profRepo = db?.getRepository?.('latticeAiProfiles');
        if (!profRepo || typeof profRepo.findOne !== 'function') {
          throw failTool('AI_PROFILE_REPO_UNAVAILABLE', 503, 'Repository latticeAiProfiles chưa sẵn sàng.');
        }
        const row = await runWithSystemRlsBypass(db, () => profRepo.findOne({ filter: { username } }).catch(() => null));
        if (!row) {
          throw failTool('AI_PROFILE_NOT_FOUND', 404, `Không tìm thấy nhân sự AI "${username}".`);
        }
        const pOrg = String(val(row, 'organizationId') || '').trim();
        if (pOrg && pOrg !== 'default' && pOrg !== orgId && !effectiveActor.isRoot) {
          throw failTool('DXOS_ORG_MISMATCH', 403, 'Không được phép xem nhân sự AI thuộc tổ chức khác.');
        }
        const fullProfile = serializeProfile(row, orgId);
        const includeDetails = args.includeDetails === true;
        return {
          action,
          organizationId: orgId,
          includeDetails,
          profile: includeDetails ? fullProfile : projectCompactAiProfile(fullProfile),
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
        if (!isStrictRootOrAdmin(effectiveActor) && (args.isAdminBuilder !== undefined || args.allowSubAgentDispatch !== undefined)) {
          throw failTool(
            'PRIVILEGE_ESCALATION_FORBIDDEN',
            403,
            'Chỉ tài khoản root hoặc admin hệ thống mới được phép thay đổi cờ isAdminBuilder hoặc allowSubAgentDispatch.',
          );
        }

        const profRepo = db?.getRepository?.('latticeAiProfiles');
        const existing = profRepo && typeof profRepo.findOne === 'function'
          ? await runWithSystemRlsBypass(db, () => profRepo.findOne({ filter: { username } }).catch(() => null))
          : null;
        if (existing && !actor.isRoot) {
          const existingOrg = String(val(existing, 'organizationId') || '').trim();
          if (existingOrg && existingOrg !== orgId) {
            throw failTool('DXOS_ORG_MISMATCH', 403, 'Không được phép ghi đè nhân sự AI của tổ chức khác.');
          }
        }
        const saveMode = args.mode ? String(args.mode).trim().toLowerCase() : null;
        if (saveMode && !['create', 'update'].includes(saveMode)) {
          throw failTool('INVALID_PROFILE_SAVE_MODE', 400, 'mode cho ai_save_profile phải là "create" hoặc "update".');
        }
        if (saveMode === 'create' && existing) {
          throw failTool('AI_PROFILE_ALREADY_EXISTS', 409, `Nhân sự AI "${username}" đã tồn tại (mode="create").`);
        }
        if (saveMode === 'update' && !existing) {
          throw failTool('AI_PROFILE_NOT_FOUND', 404, `Không tìm thấy nhân sự AI "${username}" để cập nhật (mode="update").`);
        }

        const presetKey = typeof args.toolPermissionsPreset === 'string'
          ? args.toolPermissionsPreset.trim().toLowerCase()
          : '';
        if (presetKey && !Object.hasOwn(AI_PROFILE_TOOL_PERMISSION_PRESETS, presetKey)) {
          throw failTool('INVALID_TOOL_PERMISSIONS_PRESET', 400, `toolPermissionsPreset "${presetKey}" không hợp lệ. Hợp lệ: [${Object.keys(AI_PROFILE_TOOL_PERMISSION_PRESETS).join(', ')}].`);
        }
        const presetPerms = presetKey
          ? { ...AI_PROFILE_TOOL_PERMISSION_PRESETS[presetKey] }
          : {};
        const hasExplicitToolPerms = isPlainObject(args.toolPermissions);
        const existingToolPerms = existing && isPlainObject(val(existing, 'toolPermissions'))
          ? { ...val(existing, 'toolPermissions') }
          : {};
        const mergedToolPermissions = (hasExplicitToolPerms || Boolean(presetKey))
          ? {
              ...presetPerms,
              ...(hasExplicitToolPerms ? args.toolPermissions : {}),
            }
          : existingToolPerms;
        const resolvedNickname = String(args.nickname || args.name || (existing ? val(existing, 'nickname') : '') || username).trim();
        const resolvedPosition = String(args.position || (existing ? val(existing, 'position') : '') || 'Trợ lý AI Cá nhân hóa').trim();
        const resolvedDept = String(args.departmentScope || (existing ? val(existing, 'departmentScope') : '') || 'custom-personalized').trim();
        const resolvedBio = String(args.bio ?? args.description ?? (existing ? val(existing, 'bio') : '') ?? '').trim();
        const existingGreeting = existing ? String(val(existing, 'greeting') || '').trim() : '';
        const existingSystemPrompt = existing ? String(val(existing, 'systemPrompt') || '').trim() : '';
        const defaultGreeting = `Xin chào! Tôi là ${resolvedNickname} (${resolvedPosition}) phụ trách ${resolvedDept}. Tôi sẵn sàng hỗ trợ bạn.`;
        const defaultSystemPrompt = `Bạn là ${resolvedNickname}, đảm nhiệm vai trò ${resolvedPosition} thuộc phạm vi ${resolvedDept} của tổ chức ${orgId}.${resolvedBio ? ` Chuyên môn: ${resolvedBio}.` : ''} Luôn trả lời bằng tiếng Việt rõ ràng, chính xác, tuân thủ phân quyền dữ liệu theo vai trò và xác nhận trước khi thực hiện thao tác ghi quan trọng.`;
        const resolvedGreeting = String(args.greeting || '').trim() || existingGreeting || defaultGreeting;
        const resolvedSystemPrompt = String(args.systemPrompt || '').trim() || existingSystemPrompt || defaultSystemPrompt;

        const rawInput = {
          username,
          nickname: resolvedNickname,
          bio: resolvedBio,
          position: resolvedPosition,
          departmentScope: resolvedDept,
          organizationId: orgId,
          avatar: args.avatar || (existing ? val(existing, 'avatar') : '') || 'nocobase-015-male',
          greeting: resolvedGreeting,
          systemPrompt: resolvedSystemPrompt,
          allowedRoles: Array.isArray(args.allowedRoles) ? args.allowedRoles : (existing && Array.isArray(val(existing, 'allowedRoles')) ? val(existing, 'allowedRoles') : [...DEFAULT_CUSTOM_AI_ALLOWED_ROLES]),
          portalBindings: Array.isArray(args.portalBindings) ? args.portalBindings : (existing && Array.isArray(val(existing, 'portalBindings')) ? val(existing, 'portalBindings') : ['*']),
          toolPermissions: mergedToolPermissions,
          quickPrompts: Array.isArray(args.quickPrompts) ? args.quickPrompts : (existing && Array.isArray(val(existing, 'quickPrompts')) ? val(existing, 'quickPrompts') : []),
          mcpServers: Array.isArray(args.mcpServers) ? args.mcpServers : (existing && Array.isArray(val(existing, 'mcpServers')) ? val(existing, 'mcpServers') : []),
          ...(isStrictRootOrAdmin(effectiveActor) && args.isAdminBuilder !== undefined ? { isAdminBuilder: Boolean(args.isAdminBuilder) } : {}),
          ...(isStrictRootOrAdmin(effectiveActor) && args.allowSubAgentDispatch !== undefined ? { allowSubAgentDispatch: Boolean(args.allowSubAgentDispatch) } : {}),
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
            created: !existing,
            profile: locked,
          };
        }

        const otherProfilesBefore = profRepo && typeof profRepo.find === 'function'
          ? ((await runWithSystemRlsBypass(db, () => profRepo.find({ limit: 200 }).catch(() => []))) || [])
              .filter((r) => val(r, 'username') !== username)
              .map((r) => `${val(r, 'username')}:${val(r, 'updatedAt') || ''}`)
          : null;

        const actorUser = ctx?.state?.currentUser || ctx?.auth?.user || { id: actor.userId, username: actor.username };
        const saved = await upsertAndSyncProfile(db, payloadWithLlm, {
          actorUser,
          defaultOrigin: process.env.NOCOBASE_INTERNAL_URL || '',
          defaultOrganizationId: orgId,
          auditToolName: null,
          starterOptIn: OPTIONAL_STARTER_USERNAMES.has(username) ? locked.enabled !== false : undefined,
        });

        let readBackOk = Boolean(saved?.profile || saved?.username);
        if (profRepo && typeof profRepo.findOne === 'function') {
          const readBackRow = await runWithSystemRlsBypass(db, () => profRepo.findOne({ filter: { username } }).catch(() => null));
          readBackOk = Boolean(readBackRow && val(readBackRow, 'username') === username);
        }
        const rolesRepo = db?.getRepository?.('roles');
        let rolesResolved = locked.allowedRoles;
        if (rolesRepo && typeof rolesRepo.find === 'function') {
          const roleRows = (await runWithSystemRlsBypass(db, () => rolesRepo.find({ filter: { name: { $in: locked.allowedRoles } }, limit: 100 }).catch(() => []))) || [];
          const foundNames = new Set(roleRows.map((rr) => val(rr, 'name')).filter(Boolean));
          if (foundNames.size > 0) {
            rolesResolved = locked.allowedRoles.filter((rn) => foundNames.has(rn));
          }
        }
        let collateralUnchanged = true;
        if (otherProfilesBefore && profRepo && typeof profRepo.find === 'function') {
          const otherProfilesAfter = ((await runWithSystemRlsBypass(db, () => profRepo.find({ limit: 200 }).catch(() => []))) || [])
            .filter((r) => val(r, 'username') !== username)
            .map((r) => `${val(r, 'username')}:${val(r, 'updatedAt') || ''}`);
          collateralUnchanged = otherProfilesBefore.length === otherProfilesAfter.length
            && otherProfilesBefore.every((sig, idx) => sig === otherProfilesAfter[idx]);
        }

        return {
          action,
          applied: true,
          organizationId: orgId,
          created: !existing,
          readBackOk,
          rolesResolved,
          collateralUnchanged,
          ...(presetKey ? { toolPermissionsPreset: presetKey } : {}),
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

      // ─── Group 6: Zero-Trust Platform Users, Employees, System Settings & Global AI Admin ──
      if (action === 'users_list') {
        const usersRepo = db?.getRepository?.('users');
        if (!usersRepo || typeof usersRepo.find !== 'function') {
          throw failTool('USERS_REPO_UNAVAILABLE', 503, 'Repository users chưa sẵn sàng.');
        }
        const limit = Math.max(1, Math.min(200, Number(args.limit || args.pageSize) || 50));
        const search = String(args.search || '').trim().toLowerCase();
        const roleFilter = String(args.roleName || '').trim();
        const allUsers = (await runWithSystemRlsBypass(db, () => usersRepo.find({ appends: ['roles'], sort: ['id'], limit: 500 }).catch(() => usersRepo.find({ sort: ['id'], limit: 500 })))) || [];
        const rolesUsersRepo = db?.getRepository?.('rolesUsers');
        const empRepo = db?.getRepository?.('latticeEmployees');
        let allowedUserIdsByOrg = null;
        if (!isStrictRootOrAdmin(effectiveActor) || requestedOrg) {
          const emps = empRepo && typeof empRepo.find === 'function'
            ? ((await runWithSystemRlsBypass(db, () => empRepo.find({ filter: { organizationId: orgId }, limit: 1000 }))) || [])
            : [];
          allowedUserIdsByOrg = new Set(emps.map((e) => Number(val(e, 'userId'))).filter((id) => Number.isFinite(id) && id > 0));
        }
        const allRoleBindings = rolesUsersRepo && typeof rolesUsersRepo.find === 'function'
          ? ((await runWithSystemRlsBypass(db, () => rolesUsersRepo.find({ limit: 2000 }))) || [])
          : [];
        const rolesByUser = new Map();
        for (const rb of allRoleBindings) {
          const uid = Number(val(rb, 'userId'));
          const rn = val(rb, 'roleName');
          if (!Number.isFinite(uid) || !rn) continue;
          if (!rolesByUser.has(uid)) rolesByUser.set(uid, []);
          rolesByUser.get(uid).push(rn);
        }
        const filtered = allUsers
          .map((u) => {
            const uid = Number(val(u, 'id'));
            const boundRoles = rolesByUser.get(uid);
            return projectSafeUserRecord(u, val, boundRoles?.length ? boundRoles : null);
          })
          .filter((u) => {
            if (allowedUserIdsByOrg && !allowedUserIdsByOrg.has(Number(u.id))) return false;
            if (roleFilter && !u.roles.includes(roleFilter)) return false;
            if (search) {
              const hay = `${u.username || ''} ${u.nickname || ''} ${u.email || ''}`.toLowerCase();
              if (!hay.includes(search)) return false;
            }
            return true;
          })
          .slice(0, limit);
        return {
          action,
          organizationId: orgId,
          count: filtered.length,
          users: filtered,
        };
      }

      if (action === 'user_create') {
        await assertStrictSuperAdminRoot(ctx, db, effectiveActor, failTool);
        const usersRepo = db?.getRepository?.('users');
        if (!usersRepo || typeof usersRepo.create !== 'function') {
          throw failTool('USERS_REPO_UNAVAILABLE', 503, 'Repository users chưa sẵn sàng.');
        }
        const rolesRepo = db?.getRepository?.('roles');
        const rolesUsersRepo = db?.getRepository?.('rolesUsers');
        const empRepo = db?.getRepository?.('latticeEmployees');
        const deptRepo = db?.getRepository?.('latticeDepartments') || db?.getRepository?.('departments');

        const username = String(args.username || args.targetUsername || '').trim().toLowerCase();
        if (!username || !USER_CREATE_USERNAME_RE.test(username) || XSS_OR_CONTROL_RE.test(username)) {
          throw failTool('USER_USERNAME_INVALID', 400, 'username không hợp lệ (3-50 ký tự chữ thường, số, ., _, - và bắt đầu bằng chữ cái).');
        }
        if (RESERVED_USER_CREATE_NAMES.has(username) || RESERVED_AI_USERNAMES.has(username)) {
          throw failTool('USER_USERNAME_RESERVED', 400, `Tên đăng nhập "${username}" thuộc danh sách bảo lưu của hệ thống.`);
        }

        const nickname = String(args.nickname || args.fullName || username).trim();
        const fullName = String(args.fullName || args.nickname || username).trim();
        if (XSS_OR_CONTROL_RE.test(nickname) || XSS_OR_CONTROL_RE.test(fullName)) {
          throw failTool('USER_NAME_INVALID', 400, 'Tên hiển thị hoặc họ tên chứa ký tự không hợp lệ.');
        }

        const email = args.email != null ? String(args.email).trim().toLowerCase() : '';
        if (email && (!USER_CREATE_EMAIL_RE.test(email) || email.length > 160 || XSS_OR_CONTROL_RE.test(email))) {
          throw failTool('USER_EMAIL_INVALID', 400, 'Địa chỉ email không hợp lệ.');
        }

        const phone = args.phone != null ? String(args.phone).trim() : '';
        if (phone && (phone.length > 40 || XSS_OR_CONTROL_RE.test(phone))) {
          throw failTool('USER_PHONE_INVALID', 400, 'Số điện thoại không hợp lệ.');
        }

        const position = args.position != null ? String(args.position).trim() : '';
        if (position && (position.length > 120 || XSS_OR_CONTROL_RE.test(position))) {
          throw failTool('USER_POSITION_INVALID', 400, 'Chức danh chứa ký tự không hợp lệ.');
        }

        const rawInputRoles = args.roles || args.roleNames || (args.roleName ? [args.roleName] : ['ldx_employee']);
        const targetRoles = [...new Set((Array.isArray(rawInputRoles) ? rawInputRoles : [rawInputRoles]).map((r) => String(r || '').trim()).filter(Boolean))];
        if (targetRoles.length === 0) {
          throw failTool('ROLES_REQUIRED', 400, 'Phải chỉ định ít nhất một vai trò hợp lệ cho tài khoản mới.');
        }

        for (const rName of targetRoles) {
          if (PRIVILEGED_SYSTEM_ROLE_NAMES.has(rName.toLowerCase())) {
            throw failTool('PRIVILEGE_ESCALATION_FORBIDDEN', 403, `Không được phép tạo tài khoản có vai trò đặc quyền "${rName}" qua AI.`);
          }
        }
        if (rolesRepo && typeof rolesRepo.find === 'function') {
          const allDbRoles = (await runWithSystemRlsBypass(db, () => rolesRepo.find({ limit: 500 }))) || [];
          if (allDbRoles.length > 0) {
            const roleMap = new Map(allDbRoles.map((r) => [String(val(r, 'name') || ''), r]));
            for (const rName of targetRoles) {
              const rRow = roleMap.get(rName);
              if (!rRow) {
                throw failTool('ROLE_NOT_FOUND', 404, `Không tìm thấy vai trò "${rName}". Hợp lệ: [${[...roleMap.keys()].filter((k) => !PRIVILEGED_SYSTEM_ROLE_NAMES.has(k.toLowerCase())).join(', ')}].`);
              }
              if (val(rRow, 'allowAll') === true) {
                throw failTool('PRIVILEGE_ESCALATION_FORBIDDEN', 403, `Không được phép gán vai trò toàn quyền (allowAll) "${rName}" qua AI.`);
              }
            }
          }
        }

        let passwordMode = 'generated';
        let explicitPassword = '';
        if (args.password != null && String(args.password).length > 0) {
          explicitPassword = String(args.password);
          if (explicitPassword.trim().length < 8 || explicitPassword.length > 128 || /[\u0000-\u001f\u007f]/.test(explicitPassword)) {
            throw failTool('USER_PASSWORD_INVALID', 400, 'Mật khẩu khởi tạo phải từ 8 đến 128 ký tự và không chứa ký tự điều khiển.');
          }
          passwordMode = 'explicit';
        }

        const existingByUsername = await runWithSystemRlsBypass(db, () => usersRepo.findOne({ filter: { username } }));
        if (existingByUsername) {
          throw failTool('USER_ALREADY_EXISTS', 409, `Tên đăng nhập "${username}" đã tồn tại.`);
        }
        if (email) {
          const existingByEmail = await runWithSystemRlsBypass(db, () => usersRepo.findOne({ filter: { email } }));
          if (existingByEmail) {
            throw failTool('EMAIL_ALREADY_EXISTS', 409, `Email "${email}" đã được sử dụng.`);
          }
        }

        let departmentId = null;
        if (args.departmentId != null) {
          const deptNum = Number(args.departmentId);
          if (!Number.isFinite(deptNum) || deptNum <= 0) {
            throw failTool('DEPARTMENT_INVALID', 400, 'departmentId không hợp lệ.');
          }
          if (deptRepo && typeof deptRepo.findOne === 'function') {
            const deptRow = await runWithSystemRlsBypass(db, () => deptRepo.findOne({ filter: { id: deptNum } }));
            if (!deptRow) {
              throw failTool('DEPARTMENT_NOT_FOUND', 404, `Không tìm thấy phòng ban #${deptNum}.`);
            }
            const deptOrg = val(deptRow, 'organizationId');
            if (deptOrg && String(deptOrg) !== orgId) {
              throw failTool('DXOS_ORG_MISMATCH', 403, 'Phòng ban thuộc tổ chức khác.');
            }
          }
          departmentId = deptNum;
        }

        const shouldCreateEmployee = args.createEmployee !== false;
        const explicitEmpCode = args.employeeCode != null ? String(args.employeeCode).trim() : '';
        if (explicitEmpCode && (explicitEmpCode.length > 64 || XSS_OR_CONTROL_RE.test(explicitEmpCode))) {
          throw failTool('EMPLOYEE_CODE_INVALID', 400, 'Mã nhân sự không hợp lệ.');
        }
        if (shouldCreateEmployee && explicitEmpCode && empRepo && typeof empRepo.findOne === 'function') {
          const existingEmp = await runWithSystemRlsBypass(db, () => empRepo.findOne({ filter: { code: explicitEmpCode } }));
          if (existingEmp) {
            throw failTool('EMPLOYEE_CODE_EXISTS', 409, `Mã nhân sự "${explicitEmpCode}" đã tồn tại.`);
          }
        }

        if (dryRun) {
          return {
            action,
            dryRun: true,
            applied: false,
            organizationId: orgId,
            preview: {
              username,
              nickname,
              fullName,
              ...(email ? { email } : {}),
              ...(phone ? { phone } : {}),
              ...(position ? { position } : {}),
              roles: targetRoles,
              createEmployee: shouldCreateEmployee,
              ...(explicitEmpCode ? { employeeCode: explicitEmpCode } : {}),
              ...(departmentId != null ? { departmentId } : {}),
              passwordMode: passwordMode === 'explicit' ? 'explicit (provided, redacted)' : 'auto-generated on apply',
            },
          };
        }

        const resolvedPassword = passwordMode === 'explicit' ? explicitPassword : generateStrongTempPassword(16);
        let createdUser = null;
        let createdEmp = null;
        let createdUserId = null;

        await runWithSystemRlsBypass(db, async () => {
          createdUser = await usersRepo.create({
            values: {
              username,
              nickname,
              ...(email ? { email } : {}),
              ...(phone ? { phone } : {}),
              password: resolvedPassword,
              roles: targetRoles,
              status: 'active',
            },
          });
          createdUserId = Number(val(createdUser, 'id'));
          if (rolesUsersRepo && typeof rolesUsersRepo.create === 'function' && Number.isFinite(createdUserId) && createdUserId > 0) {
            const existingBindings = typeof rolesUsersRepo.find === 'function'
              ? ((await rolesUsersRepo.find({ filter: { userId: createdUserId }, limit: 100 })) || [])
              : [];
            const boundSet = new Set(existingBindings.map((b) => String(val(b, 'roleName') || '')).filter(Boolean));
            for (const roleName of targetRoles) {
              if (!boundSet.has(roleName)) {
                await rolesUsersRepo.create({ values: { userId: createdUserId, roleName } });
              }
            }
          }
          if (shouldCreateEmployee && empRepo && typeof empRepo.create === 'function' && Number.isFinite(createdUserId) && createdUserId > 0) {
            const empCode = explicitEmpCode || `EMP-${String(createdUserId).padStart(4, '0')}`;
            createdEmp = await empRepo.create({
              values: {
                userId: createdUserId,
                code: empCode,
                name: fullName,
                ...(email ? { email } : {}),
                ...(phone ? { phone } : {}),
                ...(position ? { position } : {}),
                organizationId: orgId,
                ...(departmentId != null ? { departmentId } : {}),
                active: true,
              },
            });
          }
        });

        await emitPlatformAuditLog(
          db,
          ctx,
          effectiveActor,
          orgId,
          'user_create',
          {
            username,
            ...(email ? { email } : {}),
            roles: targetRoles,
            createEmployee: shouldCreateEmployee,
            organizationId: orgId,
            passwordMode,
          },
          {
            applied: true,
            userId: createdUserId,
            employeeId: createdEmp ? (val(createdEmp, 'id') ?? null) : null,
            username,
            roles: targetRoles,
          },
        );

        return {
          action,
          applied: true,
          organizationId: orgId,
          user: projectSafeUserRecord(createdUser, val, targetRoles),
          roles: targetRoles,
          employee: createdEmp ? projectSafeEmployeeRecord(createdEmp, val) : null,
          passwordMode,
          ...(passwordMode === 'generated' ? { temporaryPassword: resolvedPassword } : {}),
          message: passwordMode === 'generated'
            ? `Đã tạo tài khoản "${username}" với mật khẩu tạm thời (chỉ hiển thị 1 lần, không lưu vào nhật ký audit).`
            : `Đã tạo tài khoản "${username}" thành công.`,
        };
      }

      if (action === 'user_assign_roles') {
        const usersRepo = db?.getRepository?.('users');
        if (!usersRepo) throw failTool('USERS_REPO_UNAVAILABLE', 503, 'Repository users chưa sẵn sàng.');
        const rolesRepo = db?.getRepository?.('roles');
        const rolesUsersRepo = db?.getRepository?.('rolesUsers');
        const empRepo = db?.getRepository?.('latticeEmployees');
        const targetUsername = String(args.targetUsername || args.username || '').trim();
        let targetUser = null;
        if (args.userId != null) {
          targetUser = await runWithSystemRlsBypass(db, () => usersRepo.findOne({ filter: { id: Number(args.userId) }, appends: ['roles'] }).catch(() => usersRepo.findOne({ filter: { id: Number(args.userId) } })));
        } else if (targetUsername) {
          targetUser = await runWithSystemRlsBypass(db, () => usersRepo.findOne({ filter: { username: targetUsername }, appends: ['roles'] }).catch(() => usersRepo.findOne({ filter: { username: targetUsername } })));
        } else {
          throw failTool('USER_ID_REQUIRED', 400, 'Cần userId hoặc targetUsername để gán vai trò.');
        }
        if (!targetUser) {
          throw failTool('USER_NOT_FOUND', 404, 'Không tìm thấy người dùng mục tiêu.');
        }
        const targetUserId = Number(val(targetUser, 'id'));
        const rawInputRoles = args.roles || args.roleNames || (args.roleName ? [args.roleName] : null);
        if (!Array.isArray(rawInputRoles) || rawInputRoles.length === 0) {
          throw failTool('ROLES_REQUIRED', 400, 'Cần mảng roles (hoặc roleNames) khác rỗng.');
        }
        const requestedRoles = [...new Set(rawInputRoles.map((r) => String(r || '').trim()).filter(Boolean))];
        const mode = ['set', 'add', 'remove'].includes(String(args.mode || 'set').trim()) ? String(args.mode || 'set').trim() : 'set';
        const callerIsRootOrAdmin = isStrictRootOrAdmin(effectiveActor);

        if (rolesRepo && typeof rolesRepo.find === 'function') {
          const allDbRoles = (await runWithSystemRlsBypass(db, () => rolesRepo.find({ limit: 500 }))) || [];
          if (allDbRoles.length > 0) {
            const roleMap = new Map(allDbRoles.map((r) => [String(val(r, 'name') || ''), r]));
            for (const rName of requestedRoles) {
              const rRow = roleMap.get(rName);
              if (!rRow) {
                throw failTool('ROLE_NOT_FOUND', 404, `Không tìm thấy vai trò "${rName}". Hợp lệ: [${[...roleMap.keys()].join(', ')}].`);
              }
              if (!callerIsRootOrAdmin) {
                const snippets = val(rRow, 'snippets');
                const isElevated = PRIVILEGED_SYSTEM_ROLE_NAMES.has(rName.toLowerCase())
                  || val(rRow, 'allowAll') === true
                  || val(rRow, 'allowConfigure') === true
                  || (Array.isArray(snippets) && snippets.some((s) => /^(?:pm|acl|\*)(?:[.:]|$)/.test(String(s || '').toLowerCase())));
                if (isElevated) {
                  throw failTool('PRIVILEGE_ESCALATION_FORBIDDEN', 403, `Chỉ root/admin hệ thống mới được gán vai trò đặc quyền "${rName}".`);
                }
              }
            }
          }
        }
        if (!callerIsRootOrAdmin) {
          for (const rName of requestedRoles) {
            if (PRIVILEGED_SYSTEM_ROLE_NAMES.has(rName.toLowerCase())) {
              throw failTool('PRIVILEGE_ESCALATION_FORBIDDEN', 403, `Chỉ root/admin hệ thống mới được gán vai trò "${rName}".`);
            }
          }
          if (empRepo && typeof empRepo.find === 'function') {
            const empRows = (await runWithSystemRlsBypass(db, () => empRepo.find({ filter: { userId: targetUserId }, limit: 10 }))) || [];
            const inOrg = empRows.some((e) => String(val(e, 'organizationId') || '') === orgId);
            if (!inOrg) {
              throw failTool('DXOS_ORG_MISMATCH', 403, 'Không được phép gán vai trò cho người dùng ngoài phạm vi tổ chức.');
            }
          }
        }

        const existingBindings = rolesUsersRepo && typeof rolesUsersRepo.find === 'function'
          ? ((await runWithSystemRlsBypass(db, () => rolesUsersRepo.find({ filter: { userId: targetUserId }, limit: 100 }))) || [])
          : [];
        const existingRoleNames = existingBindings.length > 0
          ? existingBindings.map((b) => String(val(b, 'roleName') || '')).filter(Boolean)
          : (Array.isArray(val(targetUser, 'roles')) ? val(targetUser, 'roles').map((r) => (typeof r === 'string' ? r : val(r, 'name'))).filter(Boolean) : []);
        if (!callerIsRootOrAdmin && existingRoleNames.some((r) => PRIVILEGED_SYSTEM_ROLE_NAMES.has(String(r).toLowerCase()))) {
          throw failTool('PRIVILEGE_ESCALATION_FORBIDDEN', 403, 'Không được phép chỉnh sửa vai trò của tài khoản root/admin hệ thống.');
        }

        let nextRoles;
        if (mode === 'add') {
          nextRoles = [...new Set([...existingRoleNames, ...requestedRoles])];
        } else if (mode === 'remove') {
          const removeSet = new Set(requestedRoles);
          nextRoles = existingRoleNames.filter((r) => !removeSet.has(r));
        } else {
          nextRoles = requestedRoles;
        }
        if (nextRoles.length === 0) {
          throw failTool('USER_ROLES_EMPTY', 400, 'Người dùng phải có ít nhất một vai trò.');
        }
        if (dryRun) {
          return {
            action,
            dryRun: true,
            applied: false,
            organizationId: orgId,
            userId: targetUserId,
            previousRoles: existingRoleNames,
            nextRoles,
            mode,
          };
        }
        await runWithSystemRlsBypass(db, async () => {
          if (typeof usersRepo.update === 'function') {
            await usersRepo.update({ filterByTk: targetUserId, values: { roles: nextRoles } }).catch(() => null);
          }
          if (rolesUsersRepo && typeof rolesUsersRepo.find === 'function') {
            const afterBindings = (await rolesUsersRepo.find({ filter: { userId: targetUserId }, limit: 100 })) || [];
            const afterNames = new Set(afterBindings.map((b) => String(val(b, 'roleName') || '')).filter(Boolean));
            const targetSet = new Set(nextRoles);
            const toRemove = [...afterNames].filter((r) => !targetSet.has(r));
            const toAdd = nextRoles.filter((r) => !afterNames.has(r));
            if (toRemove.length > 0 && typeof rolesUsersRepo.destroy === 'function') {
              await rolesUsersRepo.destroy({ filter: { userId: targetUserId, roleName: { $in: toRemove } } });
            }
            if (toAdd.length > 0 && typeof rolesUsersRepo.create === 'function') {
              for (const roleName of toAdd) {
                await rolesUsersRepo.create({ values: { userId: targetUserId, roleName } });
              }
            }
          }
        });
        await emitPlatformAuditLog(db, ctx, effectiveActor, orgId, action, { userId: targetUserId, mode, roles: nextRoles }, { applied: true, userId: targetUserId, roles: nextRoles });
        return {
          action,
          applied: true,
          organizationId: orgId,
          userId: targetUserId,
          username: val(targetUser, 'username') || null,
          previousRoles: existingRoleNames,
          roles: nextRoles,
          mode,
        };
      }

      if (action === 'employees_list') {
        const empRepo = db?.getRepository?.('latticeEmployees');
        if (!empRepo || typeof empRepo.find !== 'function') {
          throw failTool('EMPLOYEES_REPO_UNAVAILABLE', 503, 'Repository latticeEmployees chưa sẵn sàng.');
        }
        const limit = Math.max(1, Math.min(250, Number(args.limit || args.pageSize) || 100));
        const search = String(args.search || '').trim().toLowerCase();
        const filter = {};
        if (!effectiveActor.isRoot || requestedOrg) {
          filter.organizationId = orgId;
        }
        if (args.departmentId != null) {
          filter.departmentId = Number(args.departmentId);
        }
        if (args.active !== undefined) {
          filter.active = Boolean(args.active);
        }
        const rows = (await runWithSystemRlsBypass(db, () => empRepo.find({ filter, appends: ['user', 'user.roles'], sort: ['id'], limit: 500 }).catch(() => empRepo.find({ filter, sort: ['id'], limit: 500 })))) || [];
        const employees = rows
          .map((e) => projectSafeEmployeeRecord(e, val))
          .filter((e) => {
            if (!effectiveActor.isRoot && e.organizationId && e.organizationId !== orgId) return false;
            if (search) {
              const hay = `${e.code || ''} ${e.name || ''} ${e.email || ''} ${e.position || ''}`.toLowerCase();
              if (!hay.includes(search)) return false;
            }
            return true;
          })
          .slice(0, limit);
        return {
          action,
          organizationId: orgId,
          count: employees.length,
          employees,
        };
      }

      if (action === 'employee_bind_org_dept') {
        const empRepo = db?.getRepository?.('latticeEmployees');
        if (!empRepo) throw failTool('EMPLOYEES_REPO_UNAVAILABLE', 503, 'Repository latticeEmployees chưa sẵn sàng.');
        const empCode = String(args.employeeCode || '').trim();
        let emp = null;
        if (args.employeeId != null) {
          emp = await runWithSystemRlsBypass(db, () => empRepo.findOne({ filter: { id: Number(args.employeeId) } }));
        } else if (empCode) {
          emp = await runWithSystemRlsBypass(db, () => empRepo.findOne({ filter: { code: empCode } }));
        } else if (args.userId != null) {
          emp = await runWithSystemRlsBypass(db, () => empRepo.findOne({ filter: { userId: Number(args.userId) } }));
        } else {
          throw failTool('EMPLOYEE_IDENTIFIER_REQUIRED', 400, 'Cần employeeId, employeeCode hoặc userId để gắn tổ chức/phòng ban.');
        }
        if (!emp) {
          throw failTool('EMPLOYEE_NOT_FOUND', 404, 'Không tìm thấy hồ sơ nhân sự mục tiêu.');
        }
        const existingOrg = String(val(emp, 'organizationId') || '').trim();
        if (!effectiveActor.isRoot && existingOrg && existingOrg !== orgId) {
          throw failTool('DXOS_ORG_MISMATCH', 403, 'Không được phép chỉnh sửa nhân sự thuộc tổ chức khác.');
        }
        const targetOrg = requestedOrg || existingOrg || orgId;
        if (args.userId != null) {
          const targetUserId = Number(args.userId);
          const usersRepo = db?.getRepository?.('users');
          if (usersRepo && typeof usersRepo.findOne === 'function') {
            const targetUser = await runWithSystemRlsBypass(db, () => usersRepo.findOne({ filter: { id: targetUserId }, appends: ['roles'] }).catch(() => usersRepo.findOne({ filter: { id: targetUserId } })));
            if (!targetUser) {
              throw failTool('USER_NOT_FOUND', 404, `Không tìm thấy người dùng #${targetUserId}.`);
            }
            if (!isStrictRootOrAdmin(effectiveActor)) {
              const rolesUsersRepo = db?.getRepository?.('rolesUsers');
              const ruRows = rolesUsersRepo && typeof rolesUsersRepo.find === 'function'
                ? ((await runWithSystemRlsBypass(db, () => rolesUsersRepo.find({ filter: { userId: targetUserId }, limit: 100 }))) || [])
                : [];
              const targetRoleNames = ruRows.length > 0
                ? ruRows.map((r) => String(val(r, 'roleName') || '')).filter(Boolean)
                : (Array.isArray(val(targetUser, 'roles')) ? val(targetUser, 'roles').map((r) => (typeof r === 'string' ? r : val(r, 'name'))).filter(Boolean) : []);
              if (targetRoleNames.some((r) => PRIVILEGED_SYSTEM_ROLE_NAMES.has(r.toLowerCase()))) {
                throw failTool('PRIVILEGE_ESCALATION_FORBIDDEN', 403, 'Chỉ root/admin hệ thống mới được gắn lại nhân sự cho tài khoản root/admin.');
              }
              const otherEmps = (await runWithSystemRlsBypass(db, () => empRepo.find({ filter: { userId: targetUserId }, limit: 20 }))) || [];
              const empIdCurrent = Number(val(emp, 'id'));
              if (otherEmps.some((oe) => Number(val(oe, 'id')) !== empIdCurrent && val(oe, 'organizationId') && String(val(oe, 'organizationId')) !== targetOrg)) {
                throw failTool('DXOS_ORG_MISMATCH', 403, 'Tài khoản người dùng đích đang gắn với nhân sự thuộc tổ chức khác.');
              }
            }
          }
        }
        if (args.departmentId != null) {
          const deptRepo = db?.getRepository?.('departments');
          if (deptRepo && typeof deptRepo.findOne === 'function') {
            const dept = await runWithSystemRlsBypass(db, () => deptRepo.findOne({ filter: { id: Number(args.departmentId) } }).catch(() => null));
            if (!dept) {
              throw failTool('DEPARTMENT_NOT_FOUND', 404, `Không tìm thấy phòng ban #${args.departmentId}.`);
            }
            const deptOrg = String(val(dept, 'organizationId') || '').trim();
            if (deptOrg && deptOrg !== targetOrg && !effectiveActor.isRoot) {
              throw failTool('DEPT_ORG_MISMATCH', 403, 'Phòng ban đích không thuộc tổ chức mục tiêu.');
            }
          }
        }
        const patch = {
          organizationId: targetOrg,
          ...(args.departmentId !== undefined ? { departmentId: args.departmentId != null ? Number(args.departmentId) : null } : {}),
          ...(args.position !== undefined ? { position: String(args.position).trim().slice(0, 120) } : {}),
          ...(args.active !== undefined ? { active: Boolean(args.active) } : {}),
          ...(args.userId !== undefined ? { userId: args.userId != null ? Number(args.userId) : null } : {}),
        };
        const empId = Number(val(emp, 'id'));
        if (dryRun) {
          return {
            action,
            dryRun: true,
            applied: false,
            employeeId: empId,
            before: projectSafeEmployeeRecord(emp, val),
            patch,
          };
        }
        await runWithSystemRlsBypass(db, async () => {
          if (typeof emp.update === 'function') {
            await emp.update(patch);
          } else if (typeof empRepo.update === 'function') {
            await empRepo.update({ filterByTk: empId, values: patch });
          }
        });
        const updated = await runWithSystemRlsBypass(db, () => empRepo.findOne({ filter: { id: empId } }).catch(() => null));
        const safeEmp = updated ? projectSafeEmployeeRecord(updated, val) : { ...projectSafeEmployeeRecord(emp, val), ...patch };
        await emitPlatformAuditLog(db, ctx, effectiveActor, targetOrg, action, { employeeId: empId, ...patch }, { applied: true, employee: safeEmp });
        return {
          action,
          applied: true,
          organizationId: targetOrg,
          employee: safeEmp,
        };
      }

      if (action === 'system_settings_get') {
        const settingsRepo = db?.getRepository?.('systemSettings');
        if (!settingsRepo || typeof settingsRepo.findOne !== 'function') {
          throw failTool('SYSTEM_SETTINGS_UNAVAILABLE', 503, 'Repository systemSettings chưa sẵn sàng.');
        }
        const row = await runWithSystemRlsBypass(db, () => settingsRepo.findOne({ sort: ['id'] }).catch(() => settingsRepo.findOne({})));
        return {
          action,
          settings: projectSafeSystemSettings(row, val),
        };
      }

      if (action === 'system_settings_update') {
        if (!isStrictRootOrAdmin(effectiveActor)) {
          throw failTool('ROOT_OR_ADMIN_REQUIRED', 403, 'Chỉ tài khoản root hoặc admin hệ thống mới được phép cập nhật systemSettings.');
        }
        const settingsRepo = db?.getRepository?.('systemSettings');
        if (!settingsRepo) {
          throw failTool('SYSTEM_SETTINGS_UNAVAILABLE', 503, 'Repository systemSettings chưa sẵn sàng.');
        }
        const patch = validateSystemSettingsPatch(args, failTool);
        if (Object.keys(patch).length === 0) {
          throw failTool(
            'SYSTEM_SETTINGS_PATCH_EMPTY',
            400,
            `Cần ít nhất một trường cài đặt hợp lệ. Hợp lệ: [${[...ALLOWED_SYSTEM_SETTINGS_WRITE_KEYS].join(', ')}].`,
          );
        }
        const row = await runWithSystemRlsBypass(db, () => settingsRepo.findOne({ sort: ['id'] }).catch(() => settingsRepo.findOne({})));
        if (!row) {
          throw failTool('SYSTEM_SETTINGS_NOT_FOUND', 404, 'Không tìm thấy bản ghi systemSettings.');
        }
        if (dryRun) {
          return {
            action,
            dryRun: true,
            applied: false,
            before: projectSafeSystemSettings(row, val),
            patch: stripSensitiveFields(patch),
          };
        }
        const rowId = val(row, 'id') ?? 1;
        await runWithSystemRlsBypass(db, async () => {
          if (typeof row.update === 'function') {
            await row.update(patch);
          } else if (typeof settingsRepo.update === 'function') {
            await settingsRepo.update({ filterByTk: rowId, values: patch });
          }
        });
        const updated = await runWithSystemRlsBypass(db, () => settingsRepo.findOne({ filterByTk: rowId }).catch(() => settingsRepo.findOne({})));
        const safeSettings = projectSafeSystemSettings(updated || row, val);
        await emitPlatformAuditLog(db, ctx, effectiveActor, orgId, action, patch, { applied: true, settings: safeSettings });
        return {
          action,
          applied: true,
          settings: safeSettings,
        };
      }

      if (action === 'ai_list_all_employees') {
        const { serializeProfile } = getProfileService();
        const profRepo = db?.getRepository?.('latticeAiProfiles');
        const rows = profRepo && typeof profRepo.find === 'function'
          ? ((await runWithSystemRlsBypass(db, () => profRepo.find({ sort: ['username'], limit: 500 }))) || [])
          : [];
        const callerIsRootOrAdmin = isStrictRootOrAdmin(effectiveActor);
        const search = String(args.search || '').trim().toLowerCase();
        const allProfileUsernames = new Set(
          rows.map((r) => String(val(r, 'username') || '').trim().toLowerCase()).filter(Boolean),
        );
        const list = [];
        const seen = new Set();
        for (const r of rows) {
          const pOrg = String(val(r, 'organizationId') || '').trim();
          if (!callerIsRootOrAdmin || requestedOrg) {
            if (pOrg && pOrg !== 'default' && pOrg !== orgId) continue;
          }
          const serialized = serializeProfile(r, pOrg || orgId);
          seen.add(serialized.username);
          if (search && !`${serialized.username} ${serialized.nickname} ${serialized.position}`.toLowerCase().includes(search)) {
            continue;
          }
          list.push(serialized);
        }
        if (args.includeBuiltIn) {
          const aiEmpRepo = db?.getRepository?.('aiEmployees');
          const builtIns = aiEmpRepo && typeof aiEmpRepo.find === 'function'
            ? ((await runWithSystemRlsBypass(db, () => aiEmpRepo.find({ sort: ['username'], limit: 200 }))) || [])
            : [];
          for (const emp of builtIns) {
            const uname = String(val(emp, 'username') || '').trim().toLowerCase();
            if (!uname || allProfileUsernames.has(uname) || seen.has(uname)) continue;
            const isKnownBuiltIn = val(emp, 'builtIn') === true || BUILTIN_NOCOBASE_BOT_USERNAMES.has(uname);
            if (!isKnownBuiltIn) continue;
            seen.add(uname);
            const entry = {
              username: uname,
              nickname: val(emp, 'nickname') || uname,
              position: val(emp, 'position') || null,
              enabled: val(emp, 'enabled') !== false,
              organizationId: val(emp, 'organizationId') || 'default',
              isAdminBuilder: Boolean(val(emp, 'isAdminBuilder')),
              allowSubAgentDispatch: Boolean(val(emp, 'allowSubAgentDispatch')),
              builtIn: true,
            };
            if (search && !`${entry.username} ${entry.nickname} ${entry.position || ''}`.toLowerCase().includes(search)) {
              continue;
            }
            list.push(entry);
          }
        }
        return {
          action,
          organizationId: requestedOrg || (callerIsRootOrAdmin ? 'all' : orgId),
          count: list.length,
          employees: list,
        };
      }

      if (action === 'ai_toggle_any_employee') {
        const username = String(args.username || args.targetUsername || '').trim().toLowerCase();
        if (!username) {
          throw failTool('AI_USERNAME_REQUIRED', 400, 'Cần username hoặc targetUsername để bật/tắt AI Employee.');
        }
        const callerIsRootOrAdmin = isStrictRootOrAdmin(effectiveActor);
        if (!callerIsRootOrAdmin && PROTECTED_CORE_AI_USERNAMES.has(username)) {
          throw failTool('PROTECTED_PROFILE_FORBIDDEN', 403, `Chỉ root/admin hệ thống mới được thay đổi trạng thái của "${username}".`);
        }
        const profRepo = db?.getRepository?.('latticeAiProfiles');
        const aiEmpRepo = db?.getRepository?.('aiEmployees');
        if (!profRepo && !aiEmpRepo) {
          throw failTool('AI_PROFILE_REPO_UNAVAILABLE', 503, 'Repository latticeAiProfiles/aiEmployees chưa sẵn sàng.');
        }
        const existing = profRepo && typeof profRepo.findOne === 'function'
          ? await runWithSystemRlsBypass(db, () => profRepo.findOne({ filter: { username } }).catch(() => null))
          : null;
        const existingBot = aiEmpRepo && typeof aiEmpRepo.findOne === 'function'
          ? await runWithSystemRlsBypass(db, () => aiEmpRepo.findOne({ filter: { username } }).catch(() => null))
          : null;
        if (!existing && !existingBot) {
          throw failTool('AI_PROFILE_NOT_FOUND', 404, `Không tìm thấy hồ sơ AI "${username}".`);
        }
        if (existing) {
          const existingOrg = String(val(existing, 'organizationId') || '').trim();
          if (!callerIsRootOrAdmin && existingOrg === 'default') {
            throw failTool('PROTECTED_PROFILE_FORBIDDEN', 403, `Chỉ root/admin hệ thống mới được thay đổi hồ sơ toàn cục "${username}".`);
          }
          if (!callerIsRootOrAdmin && existingOrg && existingOrg !== orgId) {
            throw failTool('DXOS_ORG_MISMATCH', 403, 'Không được phép bật/tắt nhân sự AI của tổ chức khác.');
          }
          const { serializeProfile, upsertAndSyncProfile } = getProfileService();
          const serialized = serializeProfile(existing, existingOrg || orgId);
          const nextEnabled = args.enabled !== undefined
            ? Boolean(args.enabled)
            : (args.active !== undefined ? Boolean(args.active) : !serialized.enabled);
          if (dryRun) {
            return { action, dryRun: true, applied: false, username, organizationId: existingOrg || orgId, enabled: nextEnabled };
          }
          const actorUser = ctx?.state?.currentUser || ctx?.auth?.user || { id: actor.userId, username: actor.username };
          const res = await runWithSystemRlsBypass(db, () => upsertAndSyncProfile(db, {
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
          }));
          if (existingBot) {
            await runWithSystemRlsBypass(db, async () => {
              if (typeof existingBot.update === 'function') await existingBot.update({ enabled: nextEnabled });
              else if (typeof aiEmpRepo.update === 'function') await aiEmpRepo.update({ filter: { username }, values: { enabled: nextEnabled } });
            }).catch(() => {});
          }
          await emitPlatformAuditLog(db, ctx, effectiveActor, existingOrg || orgId, action, { username, enabled: nextEnabled }, { applied: true, username, enabled: nextEnabled });
          return { action, applied: true, organizationId: existingOrg || orgId, ...res };
        }
        const botOrg = String(val(existingBot, 'organizationId') || '').trim();
        const isBotBuiltIn = val(existingBot, 'builtIn') === true || BUILTIN_NOCOBASE_BOT_USERNAMES.has(username);
        if (!callerIsRootOrAdmin && (isBotBuiltIn || botOrg === 'default' || (botOrg && botOrg !== orgId))) {
          throw failTool('PROTECTED_PROFILE_FORBIDDEN', 403, `Chỉ root/admin hệ thống mới được bật/tắt AI Employee "${username}".`);
        }
        const nextEnabled = args.enabled !== undefined
          ? Boolean(args.enabled)
          : (args.active !== undefined ? Boolean(args.active) : !(val(existingBot, 'enabled') !== false));
        if (dryRun) {
          return { action, dryRun: true, applied: false, builtIn: isBotBuiltIn, username, organizationId: botOrg || 'default', enabled: nextEnabled };
        }
        await runWithSystemRlsBypass(db, async () => {
          if (typeof existingBot.update === 'function') {
            await existingBot.update({ enabled: nextEnabled });
          } else if (typeof aiEmpRepo.update === 'function') {
            await aiEmpRepo.update({ filter: { username }, values: { enabled: nextEnabled } });
          }
        });
        await emitPlatformAuditLog(db, ctx, effectiveActor, botOrg || 'default', action, { username, enabled: nextEnabled, builtIn: isBotBuiltIn }, { applied: true, username, enabled: nextEnabled });
        return {
          action,
          applied: true,
          builtIn: isBotBuiltIn,
          organizationId: botOrg || 'default',
          employee: {
            username,
            nickname: val(existingBot, 'nickname') || username,
            enabled: nextEnabled,
            builtIn: isBotBuiltIn,
          },
        };
      }

      if (action === 'ai_assign_roles') {
        const username = String(args.username || args.targetUsername || '').trim().toLowerCase();
        if (!username) {
          throw failTool('AI_USERNAME_REQUIRED', 400, 'Cần username hoặc targetUsername để gán vai trò cho AI Employee.');
        }
        const callerIsRootOrAdmin = isStrictRootOrAdmin(effectiveActor);
        if (!callerIsRootOrAdmin && PROTECTED_CORE_AI_USERNAMES.has(username)) {
          throw failTool('PROTECTED_PROFILE_FORBIDDEN', 403, `Chỉ root/admin hệ thống mới được phân quyền cho "${username}".`);
        }
        if (!callerIsRootOrAdmin && (args.isAdminBuilder !== undefined || args.allowSubAgentDispatch !== undefined)) {
          throw failTool(
            'PRIVILEGE_ESCALATION_FORBIDDEN',
            403,
            'Chỉ tài khoản root hoặc admin hệ thống mới được phép thay đổi cờ isAdminBuilder hoặc allowSubAgentDispatch.',
          );
        }
        const profRepo = db?.getRepository?.('latticeAiProfiles');
        const aiEmpRepo = db?.getRepository?.('aiEmployees');
        if (!profRepo && !aiEmpRepo) {
          throw failTool('AI_PROFILE_REPO_UNAVAILABLE', 503, 'Repository latticeAiProfiles/aiEmployees chưa sẵn sàng.');
        }
        const existing = profRepo && typeof profRepo.findOne === 'function'
          ? await runWithSystemRlsBypass(db, () => profRepo.findOne({ filter: { username } }).catch(() => null))
          : null;
        const existingBot = aiEmpRepo && typeof aiEmpRepo.findOne === 'function'
          ? await runWithSystemRlsBypass(db, () => aiEmpRepo.findOne({ filter: { username } }).catch(() => null))
          : null;
        if (!existing && !existingBot) {
          throw failTool('AI_PROFILE_NOT_FOUND', 404, `Không tìm thấy hồ sơ AI "${username}".`);
        }
        const requestedRoles = args.allowedRoles || args.roles || args.roleNames;
        if (requestedRoles !== undefined && (!Array.isArray(requestedRoles) || requestedRoles.length === 0)) {
          throw failTool('AI_ROLES_REQUIRED', 400, 'allowedRoles/roles phải là mảng vai trò không rỗng.');
        }
        const cleanRoles = Array.isArray(requestedRoles)
          ? [...new Set(requestedRoles.map((r) => String(r || '').trim()).filter(Boolean))]
          : undefined;
        if (!callerIsRootOrAdmin && cleanRoles && cleanRoles.some((r) => PRIVILEGED_SYSTEM_ROLE_NAMES.has(r.toLowerCase()))) {
          throw failTool('PRIVILEGE_ESCALATION_FORBIDDEN', 403, 'Chỉ root/admin hệ thống mới được phép gán vai trò root/admin cho AI Employee.');
        }
        if (existing) {
          const existingOrg = String(val(existing, 'organizationId') || '').trim();
          if (!callerIsRootOrAdmin && existingOrg === 'default') {
            throw failTool('PROTECTED_PROFILE_FORBIDDEN', 403, `Chỉ root/admin hệ thống mới được thay đổi vai trò hồ sơ toàn cục "${username}".`);
          }
          if (!callerIsRootOrAdmin && existingOrg && existingOrg !== orgId) {
            throw failTool('DXOS_ORG_MISMATCH', 403, 'Không được phép gán vai trò cho AI Employee thuộc tổ chức khác.');
          }
          const { serializeProfile, upsertAndSyncProfile } = getProfileService();
          const serialized = serializeProfile(existing, existingOrg || orgId);
          const nextPayload = {
            ...serialized,
            organizationId: existingOrg || orgId,
            ...(cleanRoles ? { allowedRoles: cleanRoles } : {}),
            ...(callerIsRootOrAdmin && args.isAdminBuilder !== undefined ? { isAdminBuilder: Boolean(args.isAdminBuilder) } : {}),
            ...(callerIsRootOrAdmin && args.allowSubAgentDispatch !== undefined ? { allowSubAgentDispatch: Boolean(args.allowSubAgentDispatch) } : {}),
            autoBindActiveLlm: false,
          };
          const validated = validateAiProfilePayload(nextPayload, {
            adminToolNames: ADMIN_BUILDER_TOOL_NAMES,
            defaultOrganizationId: existingOrg || orgId,
          });
          const locked = enforceProfileRoleLock(validated, ADMIN_BUILDER_TOOL_NAMES);
          if (dryRun) {
            return { action, dryRun: true, applied: false, organizationId: existingOrg || orgId, profile: locked };
          }
          const actorUser = ctx?.state?.currentUser || ctx?.auth?.user || { id: actor.userId, username: actor.username };
          const res = await runWithSystemRlsBypass(db, () => upsertAndSyncProfile(db, nextPayload, {
            actorUser,
            defaultOrigin: process.env.NOCOBASE_INTERNAL_URL || '',
            defaultOrganizationId: existingOrg || orgId,
            auditToolName: null,
            starterOptIn: OPTIONAL_STARTER_USERNAMES.has(username) ? locked.enabled !== false : undefined,
          }));
          await emitPlatformAuditLog(db, ctx, effectiveActor, existingOrg || orgId, action, {
            username,
            allowedRoles: locked.allowedRoles,
            isAdminBuilder: locked.isAdminBuilder,
            allowSubAgentDispatch: locked.allowSubAgentDispatch,
          }, { applied: true, username });
          return { action, applied: true, organizationId: existingOrg || orgId, ...res };
        }
        const botOrg = String(val(existingBot, 'organizationId') || '').trim();
        const isBotBuiltIn = val(existingBot, 'builtIn') === true || BUILTIN_NOCOBASE_BOT_USERNAMES.has(username);
        if (!callerIsRootOrAdmin && (isBotBuiltIn || botOrg === 'default' || (botOrg && botOrg !== orgId))) {
          throw failTool('PROTECTED_PROFILE_FORBIDDEN', 403, `Chỉ root/admin hệ thống mới được gán vai trò cho AI Employee "${username}".`);
        }
        const nextIsAdminBuilder = callerIsRootOrAdmin && args.isAdminBuilder !== undefined
          ? Boolean(args.isAdminBuilder)
          : Boolean(val(existingBot, 'isAdminBuilder'));
        const nextAllowSub = callerIsRootOrAdmin && args.allowSubAgentDispatch !== undefined
          ? Boolean(args.allowSubAgentDispatch)
          : Boolean(val(existingBot, 'allowSubAgentDispatch'));
        if (dryRun) {
          return {
            action,
            dryRun: true,
            applied: false,
            builtIn: isBotBuiltIn,
            organizationId: botOrg || 'default',
            username,
            allowedRoles: cleanRoles || [],
            isAdminBuilder: nextIsAdminBuilder,
            allowSubAgentDispatch: nextAllowSub,
          };
        }
        await runWithSystemRlsBypass(db, async () => {
          const rolesAiRepo = db?.getRepository?.('rolesAiEmployees');
          if (cleanRoles && rolesAiRepo) {
            if (typeof rolesAiRepo.destroy === 'function') {
              await rolesAiRepo.destroy({ filter: { aiEmployee: username } });
            }
            if (typeof rolesAiRepo.create === 'function') {
              for (const roleName of cleanRoles) {
                await rolesAiRepo.create({ values: { aiEmployee: username, roleName } });
              }
            }
          }
          const botPatch = {
            ...(callerIsRootOrAdmin && args.isAdminBuilder !== undefined ? { isAdminBuilder: nextIsAdminBuilder } : {}),
            ...(callerIsRootOrAdmin && args.allowSubAgentDispatch !== undefined ? { allowSubAgentDispatch: nextAllowSub } : {}),
          };
          if (Object.keys(botPatch).length > 0) {
            if (typeof existingBot.update === 'function') await existingBot.update(botPatch);
            else if (typeof aiEmpRepo.update === 'function') await aiEmpRepo.update({ filter: { username }, values: botPatch });
          }
        });
        await emitPlatformAuditLog(db, ctx, effectiveActor, botOrg || 'default', action, {
          username,
          builtIn: isBotBuiltIn,
          allowedRoles: cleanRoles || [],
          isAdminBuilder: nextIsAdminBuilder,
          allowSubAgentDispatch: nextAllowSub,
        }, { applied: true, username });
        return {
          action,
          applied: true,
          builtIn: isBotBuiltIn,
          organizationId: botOrg || 'default',
          username,
          allowedRoles: cleanRoles || [],
          isAdminBuilder: nextIsAdminBuilder,
          allowSubAgentDispatch: nextAllowSub,
        };
      }

      throw failTool(
        'PLATFORM_ACTION_UNSUPPORTED',
        400,
        `Hành động "${action}" không được hỗ trợ. Hợp lệ: [${CONFIGURE_PLATFORM_ACTIONS.join(', ')}].`,
      );
    },
  });
}

module.exports = {
  CONFIGURE_PLATFORM_ACTIONS,
  ZERO_TRUST_SYSTEM_COLLECTIONS,
  PROTECTED_CORE_AI_USERNAMES,
  FORBIDDEN_DELEGATION_ROLES,
  assertNoProtoKeys,
  assertStrictSuperAdminRoot,
  isZeroTrustForbiddenCollection,
  stripSensitiveFields,
  createConfigurePlatformTool,
};
