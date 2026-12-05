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

function loadCrossModule(pkgName, dirSlug, relPath) {
  const inDist = __dirname.includes(`${path.sep}dist${path.sep}`);
  const cands = inDist
    ? [`${pkgName}/dist/server/${relPath}`, `${pkgName}/src/server/${relPath}`, `../../../${dirSlug}/dist/server/${relPath}`, `../../../${dirSlug}/src/server/${relPath}`]
    : [`${pkgName}/src/server/${relPath}`, `../../../${dirSlug}/src/server/${relPath}`, `${pkgName}/dist/server/${relPath}`, `../../../${dirSlug}/dist/server/${relPath}`];
  for (const modPath of cands) {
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

const getVaultMod = () => loadCrossModule('@latticedx/plugin-lattice-foundation', 'plugin-lattice-foundation', 'connector-vault');
const getPgRlsMod = () => loadCrossModule('@latticedx/plugin-lattice-foundation', 'plugin-lattice-foundation', 'pg-rls');
const getIntMod = () => loadCrossModule('@latticedx/plugin-dxos-studio', 'plugin-dxos-studio', 'flow/nodes/integrations');
const getSecMod = () => loadCrossModule('@latticedx/plugin-dxos-studio', 'plugin-dxos-studio', 'flow/security-helpers');
const getN8nApiClientMod = () => loadCrossModule('@latticedx/plugin-dxos-studio', 'plugin-dxos-studio', 'n8n-api-client');

async function withOptionalTenantRls(db, organizationId, fn) {
  const pgRls = getPgRlsMod();
  if (
    pgRls
    && typeof pgRls.canUsePgRlsSession === 'function'
    && pgRls.canUsePgRlsSession(db)
    && !pgRls.getActiveRlsContext?.()?.transaction
    && organizationId
    && typeof pgRls.withTenantRlsContext === 'function'
  ) {
    return pgRls.withTenantRlsContext(db, organizationId, fn);
  }
  return fn(null);
}

const CONNECTED_APPS_SETUP_URL = '/admin/settings/workflow/connectors';

const EXTRA_OAUTH2_APP_ENTRIES = Object.freeze([
  {
    appType: 'google_drive_oauth2',
    name: 'Google Drive (OAuth2 PKCE)',
    category: 'storage',
    connectorType: 'http_api',
    defaultAuthType: 'oauth2',
    capabilities: ['uploadFile', 'listFiles', 'createFolder', 'shareLink'],
    n8nCredentialType: 'googleDriveOAuth2Api',
  },
  {
    appType: 'zalo_oa_oauth2',
    name: 'Zalo OA (OAuth2 PKCE)',
    category: 'messaging',
    connectorType: 'http_api',
    defaultAuthType: 'oauth2',
    capabilities: ['sendMessage', 'sendTemplateZns', 'getProfile'],
    n8nCredentialType: 'zaloOaOAuth2Api',
  },
]);

const APP_PRESET_MAP = Object.freeze({
  telegram: { actionPreset: 'telegram.sendMessage', label: 'Gửi Telegram Bot', presetParams: { text: '{{data.message}}', parseMode: 'HTML' } },
  gmail_oauth2: { actionPreset: 'gmail.send', label: 'Gửi Email qua Gmail OAuth2', presetParams: { to: '{{data.recipientEmail}}', subject: 'Cảnh báo DX-OS: {{data.deviceKey}}', body: '{{data.message}}' } },
  google_sheets_oauth2: { actionPreset: 'google_sheets.appendRow', label: 'Ghi dòng Google Sheets', presetParams: { spreadsheetId: '{{data.spreadsheetId}}', range: 'Sheet1!A:D', values: ['{{data.deviceKey}}', '{{data.severity}}', '{{data.message}}'] } },
  google_drive_oauth2: { actionPreset: 'google_drive.listFiles', label: 'Đồng bộ Google Drive', presetParams: { q: "trashed = false" } },
  slack: { actionPreset: 'slack.postMessage', label: 'Gửi thông báo Slack', presetParams: { text: '{{data.message}}' } },
  zalo_oa_oauth2: { actionPreset: 'zalo_oa.sendMessage', label: 'Gửi tin Zalo OA', presetParams: { userId: '{{data.zaloUserId}}', text: '{{data.message}}' } },
});

function buildLatticeFlowV2FallbackDraft({
  organizationId = 'default',
  goal = '',
  ruleKey = 'auto_lattice_flow_v2',
  triggerMode = 'event',
  cron = '0 8 * * *',
  timezone = 'Asia/Ho_Chi_Minh',
  appType = 'telegram',
  connectorKey = '',
  severity = 'high',
} = {}) {
  const cleanKey = String(ruleKey || 'auto_lattice_flow_v2').replace(/[^a-z0-9_-]/gi, '_').slice(0, 60) || 'auto_lattice_flow_v2';
  const isSchedule = triggerMode === 'schedule';
  const trigNode = isSchedule
    ? {
        id: 'trig_1',
        type: 'trigger.schedule',
        label: `Lịch định kỳ (${timezone})`,
        position: { x: 80, y: 160 },
        config: { cron: cron || '0 8 * * *', timezone: timezone || 'Asia/Ho_Chi_Minh' },
      }
    : {
        id: 'trig_1',
        type: 'trigger.event',
        label: 'Kích hoạt Sự cố / Cảnh báo',
        position: { x: 80, y: 160 },
        config: { eventType: 'alarm.triggered,incident.created,device.offline' },
      };

  const nodes = [trigNode];
  const edges = [];
  let tailId = trigNode.id;
  let tailPort = 'main';

  if (isSchedule) {
    const queryNode = {
      id: 'query_1',
      type: 'data.query',
      label: 'Truy vấn Tổng hợp Dữ liệu',
      position: { x: 340, y: 160 },
      config: { collection: 'latticeIncidentCases', filter: { active: true }, limit: 20 },
    };
    nodes.push(queryNode);
    edges.push({ id: 'e_1', source: tailId, sourceHandle: tailPort, target: queryNode.id, targetHandle: 'in' });
    tailId = queryNode.id;
  } else {
    const ifNode = {
      id: 'if_1',
      type: 'control.if',
      label: 'Kiểm tra Ngưỡng / Mức độ',
      position: { x: 340, y: 160 },
      config: { condition: { field: 'data.severity', op: 'in', value: ['critical', 'high', 'warning'] } },
    };
    nodes.push(ifNode);
    edges.push({ id: 'e_1', source: tailId, sourceHandle: tailPort, target: ifNode.id, targetHandle: 'in' });
    tailId = ifNode.id;
    tailPort = 'true';
  }

  const preset = APP_PRESET_MAP[appType] || APP_PRESET_MAP.telegram;
  const notifyNode = {
    id: 'notify_1',
    type: 'notify.send',
    label: 'Thông báo Nội bộ & Đa kênh',
    position: { x: 620, y: 160 },
    config: {
      roleNames: ['ldx_manager', 'ldx_operator'],
      severity: severity || 'warning',
      title: isSchedule ? 'Báo cáo định kỳ DX-OS' : 'Cảnh báo khẩn cấp DX-OS: {{data.deviceKey}}',
      body: String(goal || 'Tự động hóa vận hành qua LatticeFlow v2 + DMN + dxosVault.').slice(0, 300),
      notifyChannels: ['in_app', ...(connectorKey && appType === 'telegram' ? ['telegram'] : [])],
    },
  };
  nodes.push(notifyNode);
  edges.push({ id: 'e_2', source: tailId, sourceHandle: tailPort, target: notifyNode.id, targetHandle: 'in', ...(tailPort === 'true' ? { label: 'true' } : {}) });

  if (connectorKey) {
    const httpNode = {
      id: 'http_1',
      type: 'integration.http',
      label: preset.label,
      position: { x: 900, y: 160 },
      config: {
        connectorKey,
        actionPreset: preset.actionPreset,
        presetParams: preset.presetParams,
        method: 'POST',
      },
    };
    nodes.push(httpNode);
    edges.push({ id: 'e_3', source: notifyNode.id, sourceHandle: 'main', target: httpNode.id, targetHandle: 'in' });
  }

  const draftGraph = {
    version: 2,
    nodes,
    edges,
    settings: { errorPolicy: 'stop', cooldownSec: isSchedule ? 0 : 60, maxDepth: 8 },
  };
  const draftRule = {
    ruleKey: cleanKey,
    name: goal ? `LatticeFlow v2: ${String(goal).slice(0, 72)}` : 'LatticeFlow v2 Fallback Draft',
    description: goal || 'Bản nháp tự động hóa gốc trên LatticeFlow v2 + DMN + dxosVault',
    organizationId,
    triggerEventType: isSchedule ? 'schedule.cron' : 'alarm.triggered,incident.created,device.offline',
    schemaVersion: 2,
    graphJson: draftGraph,
    actionsJson: [],
    cooldownSec: isSchedule ? 0 : 60,
    maxDepth: 8,
    active: true,
  };
  return { draftRule, draftGraph };
}

function isN8nOfflineOrUnconfiguredError(err, { explicitConnectorKey = false } = {}) {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '');
  if (['AUTOMATION_AI_REFUSED', 'CONNECTOR_URL_OVERRIDE_FORBIDDEN', 'CONNECTOR_PROTOCOL_UNSUPPORTED', 'CONNECTOR_KEY_INVALID', 'N8N_WORKFLOW_ID_REQUIRED', 'N8N_WORKFLOW_INVALID', 'N8N_EXECUTION_ID_REQUIRED'].includes(code)) {
    return false;
  }
  if (
    code === 'N8N_CONNECTOR_NOT_CONFIGURED'
    || code === 'N8N_API_UNREACHABLE'
    || code === 'N8N_API_REQUEST_FAILED'
    || code === 'N8N_API_KEY_MISSING'
    || code === 'N8N_API_KEY_UNCONFIGURED'
    || code === 'CONNECTOR_HTTP_FAILED'
    || code === 'N8N_API_CLIENT_UNAVAILABLE'
  ) {
    return true;
  }
  if (!explicitConnectorKey && code === 'CONNECTOR_NOT_FOUND') {
    return true;
  }
  if (err.status === 502 || err.status === 503 || err.status === 504) {
    return true;
  }
  return /ECONNREFUSED|ENOTFOUND|ECONNRESET|ETIMEDOUT|fetch failed|chưa cấu hình connector n8n|N8N_API_KEY_MISSING|N8N_API_KEY_UNCONFIGURED|X-N8N-API-KEY/i.test(`${code} ${msg}`);
}

function buildOfflineN8nGuidance({ organizationId, operation, err, missingConnectors = ['n8n_api'], goal = '' } = {}) {
  const fb = buildLatticeFlowV2FallbackDraft({
    organizationId,
    goal: goal || `Tự động hóa dự phòng cho thao tác ${operation}`,
    ruleKey: `auto_fallback_${String(operation || 'flow').replace(/[^a-z0-9_]/gi, '_').toLowerCase()}`.slice(0, 56),
  });
  const friendlyMessage = `n8n hiện chưa được kết nối hoặc đang ngoại tuyến (${err?.code || 'N8N_OFFLINE'}). Bạn có thể thiết lập kết nối tại Trung tâm Ứng dụng (${CONNECTED_APPS_SETUP_URL}) hoặc sử dụng ngay bản nháp LatticeFlow v2 + DMN + dxosVault dự phòng bên dưới.`;
  return {
    ok: false,
    degraded: true,
    connected: false,
    operation,
    organizationId,
    code: err?.code || 'N8N_OFFLINE_OR_UNCONFIGURED',
    fallbackMode: 'lattice_flow_v2',
    setupUrl: CONNECTED_APPS_SETUP_URL,
    missingConnectors,
    guidance: friendlyMessage,
    friendlyMessage,
    draftRule: fb.draftRule,
    draftGraph: fb.draftGraph,
  };
}

async function inspectConnectedAppsState(ctx, db, actor, deps = {}) {
  const val = deps.val || ((row, key) => (typeof row?.get === 'function' ? row.get(key) : row?.[key]));
  const orgId = actor?.organizationId || '';
  const activeByAppType = {};
  const allActive = [];
  const activeN8nKeys = [];

  const repo = db?.getRepository?.('latticeConnectors');
  if (repo && typeof repo.find === 'function' && orgId) {
    try {
      const rows = (await withOptionalTenantRls(db, orgId, (transaction) => (
        repo.find({ filter: { organizationId: orgId }, sort: ['id'], limit: 200, ...(transaction ? { transaction } : {}) })
      ))) || [];
      for (const r of rows) {
        if (val(r, 'organizationId') !== orgId) continue;
        if (val(r, 'active') === false) continue;
        const cKey = String(val(r, 'connectorKey') || '').trim();
        const cType = String(val(r, 'connectorType') || '').trim().toLowerCase();
        const aType = String(val(r, 'appType') || '').trim().toLowerCase();
        if (!cKey) continue;
        allActive.push({
          connectorKey: cKey,
          connectorType: cType,
          appType: aType || cType,
          name: String(val(r, 'name') || cKey),
          lastTestStatus: val(r, 'lastTestStatus') || null,
        });
        const bucketKey = aType || cType;
        if (bucketKey) {
          if (!Array.isArray(activeByAppType[bucketKey])) activeByAppType[bucketKey] = [];
          activeByAppType[bucketKey].push(cKey);
        }
        if (cType === 'n8n' || cType === 'n8n_api' || aType === 'n8n_api') {
          activeN8nKeys.push(cKey);
        }
      }
    } catch {
      // Non-fatal in minimal mock harnesses
    }
  } else if (typeof deps?.hasRes === 'function' && deps.hasRes(ctx, 'dxosN8n') && typeof deps?.invokeResourceAction === 'function') {
    try {
      const res = await deps.invokeResourceAction(ctx, 'dxosN8n', 'appCatalog', { method: 'GET', organizationId: orgId });
      for (const item of Array.isArray(res?.items) ? res.items : []) {
        const keys = Array.isArray(item.activeConnectorKeys) ? item.activeConnectorKeys : (Array.isArray(item.connectorKeys) ? item.connectorKeys : []);
        if (keys.length) {
          activeByAppType[item.appType] = [...keys];
          if (item.appType === 'n8n_api' || item.connectorType === 'n8n') {
            activeN8nKeys.push(...keys);
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }

  return {
    organizationId: orgId,
    activeByAppType,
    allActive,
    hasActiveN8n: activeN8nKeys.length > 0,
    activeN8nKey: activeN8nKeys[0] || null,
    setupUrl: CONNECTED_APPS_SETUP_URL,
  };
}

function sanitizeKey(raw) {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return /^[a-z0-9](?:[a-z0-9_-]{0,62}[a-z0-9])?$/.test(clean) ? clean : '';
}

function scrubUrlForOutput(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    return `${u.origin}${u.pathname}`;
  } catch {
    return String(rawUrl || '');
  }
}

async function resolveTargetConnector(db, organizationId, rawKey, failTool) {
  const repo = db?.getRepository?.('latticeConnectors');
  if (!repo || typeof repo.find !== 'function') {
    throw failTool('VAULT_UNAVAILABLE', 503, 'Repository latticeConnectors chưa sẵn sàng.');
  }
  let key = sanitizeKey(rawKey);
  if (!key) {
    if (typeof rawKey === 'string' && rawKey.trim()) {
      throw failTool('CONNECTOR_KEY_INVALID', 400, 'connectorKey không hợp lệ.');
    }
    const rows = (await withOptionalTenantRls(db, organizationId, (transaction) => (
      repo.find({ filter: { organizationId, active: true }, sort: ['id'], limit: 50, ...(transaction ? { transaction } : {}) })
    ))) || [];
    const n8nRow = rows.find((r) => String(r?.connectorType || r?.get?.('connectorType') || '').toLowerCase() === 'n8n');
    key = sanitizeKey(n8nRow?.connectorKey || n8nRow?.get?.('connectorKey') || '');
    if (!key) throw failTool('CONNECTOR_NOT_FOUND', 404, 'Chưa tìm thấy connector n8n nào đang kích hoạt trong tổ chức.');
  }
  return key;
}

/** Lists tenant-scoped non-secret connectors (n8n, webhook, mqtt, orion_ld, http_api). */
async function runListConnectors(ctx, db, actor, args, deps) {
  const { val, failTool, hasRes, invokeResourceAction } = deps;
  const connType = typeof args.connectorType === 'string' && args.connectorType.trim()
    ? args.connectorType.trim().toLowerCase()
    : '';
  if (hasRes(ctx, 'dxosVault')) {
    const res = await invokeResourceAction(ctx, 'dxosVault', 'list', {
      method: 'GET',
      organizationId: actor.organizationId,
      ...(connType ? { connectorType: connType } : {}),
      values: { organizationId: actor.organizationId, ...(connType ? { connectorType: connType } : {}) },
    });
    return { operation: 'listConnectors', organizationId: actor.organizationId, ...(res || {}) };
  }
  const repo = db?.getRepository?.('latticeConnectors');
  if (!repo || typeof repo.find !== 'function') {
    throw failTool('VAULT_UNAVAILABLE', 503, 'Repository latticeConnectors chưa sẵn sàng.');
  }
  const vaultMod = getVaultMod();
  const rows = (await withOptionalTenantRls(db, actor.organizationId, (transaction) => (
    repo.find({ filter: { organizationId: actor.organizationId }, sort: ['id'], limit: 100, ...(transaction ? { transaction } : {}) })
  ))) || [];
  const items = rows
    .filter((r) => val(r, 'organizationId') === actor.organizationId && (!connType || String(val(r, 'connectorType') || '').toLowerCase() === connType))
    .map((r) => (typeof vaultMod?.serializeConnector === 'function' ? vaultMod.serializeConnector(r) : {
      id: val(r, 'id') ?? null,
      organizationId: val(r, 'organizationId'),
      connectorKey: val(r, 'connectorKey'),
      name: val(r, 'name'),
      connectorType: val(r, 'connectorType'),
      baseUrl: val(r, 'baseUrl') || null,
      authType: val(r, 'authType') || 'none',
      hasSecrets: Boolean(val(r, 'encryptedSecretsJson')),
      lastTestStatus: val(r, 'lastTestStatus') || null,
      active: val(r, 'active') !== false,
    }));
  return { operation: 'listConnectors', organizationId: actor.organizationId, count: items.length, items };
}

/** Tests connectivity (/healthz for n8n) for a tenant-scoped Vault connector. */
async function runTestConnector(ctx, db, actor, args, deps) {
  const { val, failTool, hasRes, invokeResourceAction } = deps;
  const connectorKey = await resolveTargetConnector(db, actor.organizationId, args.connectorKey, failTool);
  if (hasRes(ctx, 'dxosVault')) {
    const res = await invokeResourceAction(ctx, 'dxosVault', 'testConnection', {
      method: 'POST',
      organizationId: actor.organizationId,
      connectorKey,
      values: { organizationId: actor.organizationId, connectorKey },
    });
    return { operation: 'testConnector', organizationId: actor.organizationId, connectorKey, ...(res || {}) };
  }
  const vaultMod = getVaultMod();
  if (!vaultMod?.resolveConnectorSecrets || !vaultMod?.probeConnectorEndpoint) {
    throw failTool('VAULT_UNAVAILABLE', 503, 'Connector Vault module unavailable.');
  }
  const { connector, secrets } = await vaultMod.resolveConnectorSecrets(db, actor.organizationId, connectorKey, { env: deps.env || process.env });
  const env = deps.env || process.env;
  const allowInternal = vaultMod.resolveAllowInternalConnectorHosts?.({ isRoot: Boolean(actor?.isRoot || actor?.isAdmin), env }) ?? true;
  const probe = await vaultMod.probeConnectorEndpoint(
    { connectorType: connector.connectorType, baseUrl: connector.baseUrl, authType: connector.authType, secrets },
    { env, fetchImpl: deps.fetchImpl, tcpProbeImpl: deps.tcpProbeImpl, lookupImpl: deps.lookupImpl, allowInternal },
  );
  return { operation: 'testConnector', organizationId: actor.organizationId, connectorKey: val(connector, 'connectorKey') || connectorKey, connectorType: connector.connectorType, ...probe };
}

/** Invokes an HTTP / n8n webhook connector directly with HMAC signing, SSRF lock, and secret scrubbing. */
async function runInvokeN8n(ctx, db, actor, args, deps) {
  const { failTool, hasForbiddenProtoKeys, sanitizeAutomationValue } = deps;
  const isPlainObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  if (
    hasForbiddenProtoKeys(args.payload)
    || hasForbiddenProtoKeys(args.data)
    || hasForbiddenProtoKeys(args.body)
    || hasForbiddenProtoKeys(args.context)
  ) {
    throw failTool('AUTOMATION_AI_REFUSED', 400, 'Payload chứa khóa prototype bị cấm.');
  }
  const rawPayload = isPlainObj(args.payload)
    ? args.payload
    : (isPlainObj(args.data)
      ? args.data
      : (isPlainObj(args.body)
        ? args.body
        : (isPlainObj(args.context) ? args.context : null)));
  const rawPath = args.webhookPath != null ? String(args.webhookPath).trim() : '/webhook/latticedx/v1/enterprise-compliance-orchestrator';
  if (/^\/\//.test(rawPath) || /\\/.test(rawPath) || /[\u0000-\u001f\u007f]/.test(rawPath)) {
    throw failTool('CONNECTOR_URL_OVERRIDE_FORBIDDEN', 400, 'webhookPath không hợp lệ.');
  }
  const explicitConnectorKey = Boolean(typeof args.connectorKey === 'string' && args.connectorKey.trim());
  try {
    const connectorKey = await resolveTargetConnector(db, actor.organizationId, args.connectorKey, failTool);
    const vaultApi = ctx?.app?.latticeVault || getVaultMod();
    const intMod = getIntMod();
    const secMod = getSecMod();
    if (!vaultApi?.resolveConnectorSecrets) {
      throw failTool('VAULT_UNAVAILABLE', 503, 'Connector Vault module unavailable.');
    }
    const env = deps.env || process.env;
    const { connector, secrets } = await vaultApi.resolveConnectorSecrets(db, actor.organizationId, connectorKey, { env });
    if (connector.connectorType === 'mqtt' || connector.connectorType === 'smtp_notify') {
      throw failTool('CONNECTOR_PROTOCOL_UNSUPPORTED', 400, `Connector "${connectorKey}" (${connector.connectorType}) không hỗ trợ HTTP webhook.`);
    }
    const targetUrl = intMod?.buildConnectorUrl
      ? intMod.buildConnectorUrl(connector.baseUrl, rawPath)
      : (() => {
          const b = new URL(String(connector.baseUrl));
          const cand = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawPath) ? rawPath : `${b.origin}${rawPath.startsWith('/') ? rawPath : `/${rawPath}`}`;
          const u = new URL(cand);
          if (u.origin !== b.origin) throw failTool('CONNECTOR_URL_OVERRIDE_FORBIDDEN', 400, 'Origin override forbidden.');
          return u.toString();
        })();
    const fetchFn = deps.fetchImpl || globalThis.fetch;
    const isMockFetch = typeof deps.fetchImpl === 'function' && deps.fetchImpl !== globalThis.fetch;
    const ssrfOpts = { connectorType: connector.connectorType || 'n8n', env, ...(typeof deps.lookupImpl === 'function' ? { lookupImpl: deps.lookupImpl } : {}), skipDnsCheck: isMockFetch && typeof deps.lookupImpl !== 'function' };
    if (typeof vaultApi.assertSafeConnectorUrl === 'function') vaultApi.assertSafeConnectorUrl(targetUrl, ssrfOpts);
    if (typeof vaultApi.assertSafeConnectorUrlAsync === 'function') await vaultApi.assertSafeConnectorUrlAsync(targetUrl, ssrfOpts);

    const safePathUrl = scrubUrlForOutput(targetUrl);
    const bodyObj = sanitizeAutomationValue({ ...(rawPayload || {}), organizationId: actor.organizationId });
    if (args.dryRun === true) {
      return {
        operation: 'invokeN8n',
        dryRun: true,
        applied: false,
        notAppliedWarning: 'Chế độ xem trước (dryRun=true) — chưa gửi webhook tới n8n.',
        organizationId: actor.organizationId,
        connectorKey,
        method: 'POST',
        url: safePathUrl,
        authType: connector.authType,
        payloadPreview: bodyObj,
      };
    }
    if (typeof fetchFn !== 'function') throw failTool('FETCH_UNAVAILABLE', 503, 'fetch implementation unavailable');

    const bodyStr = JSON.stringify(bodyObj);
    const authHeaders = typeof vaultApi.buildConnectorAuthHeaders === 'function'
      ? vaultApi.buildConnectorAuthHeaders(connector.authType, secrets)
      : (intMod?.buildFallbackAuthHeaders?.(connector.authType, secrets) || {});
    const hmacHeaders = connector.authType === 'hmac' && typeof intMod?.buildHmacHeaders === 'function'
      ? intMod.buildHmacHeaders(bodyStr, secrets)
      : {};
    const headers = { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders, ...hmacHeaders };
    const t0 = Date.now();
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(15000) : undefined;
    let response;
    try {
      response = await fetchFn(targetUrl, { method: 'POST', headers, body: bodyStr, redirect: 'error', ...(signal ? { signal } : {}) });
    } catch (err) {
      const msg = typeof intMod?.scrubSecrets === 'function' ? intMod.scrubSecrets(err?.message || 'n8n call failed', secrets) : 'n8n call failed';
      throw failTool('CONNECTOR_HTTP_FAILED', 502, msg);
    }
    const txt = typeof response?.text === 'function' ? await response.text().catch(() => '') : '';
    let parsed = null;
    if (txt.trim()) { try { parsed = JSON.parse(txt); } catch { parsed = txt; } }
    else if (typeof response?.json === 'function') parsed = await response.json().catch(() => null);
    const cleanBody = typeof secMod?.scrubAndCapHttpBody === 'function' ? secMod.scrubAndCapHttpBody(parsed, secrets) : parsed;
    if (!response?.ok) {
      throw failTool('CONNECTOR_HTTP_ERROR', 502, `Connector ${connectorKey} responded with HTTP ${response?.status}`);
    }
    return {
      operation: 'invokeN8n',
      ok: true,
      organizationId: actor.organizationId,
      connectorKey,
      url: safePathUrl,
      status: response.status,
      durationMs: Math.max(0, Date.now() - t0),
      sentPayload: bodyObj,
      payloadKeys: Object.keys(bodyObj),
      response: cleanBody,
    };
  } catch (err) {
    if (args.throwOnError !== true && isN8nOfflineOrUnconfiguredError(err, { explicitConnectorKey })) {
      return buildOfflineN8nGuidance({
        organizationId: actor.organizationId,
        operation: 'invokeN8n',
        err,
        goal: args.goal || args.prompt || `Gọi webhook ${rawPath}`,
      });
    }
    throw err;
  }
}

async function resolveOrgN8nApiClient(ctx, db, actor, args, deps) {
  const { val, failTool } = deps;
  if (deps.n8nClient && typeof deps.n8nClient === 'object') {
    return { client: deps.n8nClient, connectorKey: args.n8nConnectorKey || args.connectorKey || 'injected-n8n' };
  }
  const n8nApiMod = getN8nApiClientMod();
  if (!n8nApiMod || typeof n8nApiMod.createN8nApiClient !== 'function') {
    throw failTool('N8N_API_CLIENT_UNAVAILABLE', 503, 'Module n8n-api-client chưa sẵn sàng.');
  }
  const vaultMod = ctx?.app?.latticeVault || getVaultMod();
  const env = deps.env || process.env;
  const repo = db?.getRepository?.('latticeConnectors');
  let connectorKey = sanitizeKey(args.n8nConnectorKey || args.connectorKey);
  let baseUrl = '';
  let apiKey = '';

  if (args.n8nConnectorKey && !connectorKey) {
    throw failTool('CONNECTOR_KEY_INVALID', 400, 'n8nConnectorKey không hợp lệ.');
  }

  if (repo && typeof repo.find === 'function') {
    const rows = (await withOptionalTenantRls(db, actor.organizationId, (transaction) => (
      repo.find({ filter: { organizationId: actor.organizationId, active: true }, sort: ['id'], limit: 100, ...(transaction ? { transaction } : {}) })
    ))) || [];
    const n8nRows = rows.filter((r) => {
      if (val(r, 'organizationId') !== actor.organizationId) return false;
      const cType = String(val(r, 'connectorType') || '').toLowerCase();
      const aType = String(val(r, 'appType') || '').toLowerCase();
      return cType === 'n8n' || cType === 'n8n_api' || aType === 'n8n_api';
    });
    const picked = connectorKey
      ? n8nRows.find((r) => String(val(r, 'connectorKey') || '').toLowerCase() === connectorKey)
      : (n8nRows.find((r) => String(val(r, 'appType') || '').toLowerCase() === 'n8n_api') || n8nRows[0]);
    if (connectorKey && !picked) {
      throw failTool('CONNECTOR_NOT_FOUND', 404, `Không tìm thấy connector n8n "${connectorKey}" trong phạm vi tổ chức.`);
    }
    if (picked && typeof vaultMod?.resolveConnectorSecrets === 'function') {
      const resolved = await vaultMod.resolveConnectorSecrets(db, actor.organizationId, val(picked, 'connectorKey'), { env });
      baseUrl = resolved.connector.baseUrl || '';
      apiKey = String(resolved.secrets.apiKey || resolved.secrets.token || resolved.secrets.key || '').trim();
      connectorKey = resolved.connector.connectorKey;
    }
  }

  if (!baseUrl && env?.DX_N8N_API_URL) baseUrl = String(env.DX_N8N_API_URL).trim();
  if (!apiKey && env?.DX_N8N_API_KEY) apiKey = String(env.DX_N8N_API_KEY).trim();
  if (!baseUrl) {
    throw failTool('N8N_CONNECTOR_NOT_CONFIGURED', 404, 'Chưa cấu hình connector n8n API cho tổ chức.');
  }

  const allowInternal = vaultMod?.resolveAllowInternalConnectorHosts?.({ isRoot: Boolean(actor?.isRoot || actor?.isAdmin), env }) ?? true;
  const client = n8nApiMod.createN8nApiClient({
    baseUrl,
    apiKey,
    fetchFn: deps.fetchImpl || globalThis.fetch,
    env,
    lookupImpl: deps.lookupImpl,
    allowInternal,
    connectorVault: vaultMod,
  });
  return { client, connectorKey: connectorKey || null };
}

function shouldPreferDxosN8nResource(ctx, deps) {
  const hasMockTransport = Boolean(deps?.n8nClient || (typeof deps?.fetchImpl === 'function' && deps.fetchImpl !== globalThis.fetch));
  if (hasMockTransport) return false;
  return Boolean(deps?.hasRes?.(ctx, 'dxosN8n'));
}

async function withN8nOfflineFallback(operation, actor, args, fn) {
  const explicitConnectorKey = Boolean((args?.connectorKey && String(args.connectorKey).trim()) || (args?.n8nConnectorKey && String(args.n8nConnectorKey).trim()));
  try {
    return await fn();
  } catch (err) {
    if (args?.throwOnError !== true && isN8nOfflineOrUnconfiguredError(err, { explicitConnectorKey })) {
      return buildOfflineN8nGuidance({
        organizationId: actor.organizationId,
        operation,
        err,
        goal: args?.goal || args?.prompt || args?.workflow?.name || '',
      });
    }
    throw err;
  }
}

async function runListN8nWorkflows(ctx, db, actor, args, deps) {
  return withN8nOfflineFallback('list_n8n_workflows', actor, args, async () => {
    if (shouldPreferDxosN8nResource(ctx, deps)) {
      const res = await deps.invokeResourceAction(ctx, 'dxosN8n', 'workflows', {
        method: 'GET',
        organizationId: actor.organizationId,
        ...(args.connectorKey ? { connectorKey: args.connectorKey } : {}),
        ...(args.active !== undefined ? { active: args.active } : {}),
        ...(args.tags ? { tags: args.tags } : {}),
        ...(args.name || args.title ? { name: args.name || args.title } : {}),
        ...(args.limit ? { limit: args.limit } : {}),
        ...(args.cursor ? { cursor: args.cursor } : {}),
      });
      return { operation: 'list_n8n_workflows', organizationId: actor.organizationId, ...(res || {}) };
    }
    const { client, connectorKey } = await resolveOrgN8nApiClient(ctx, db, actor, args, deps);
    const res = await client.listWorkflows({
      active: args.active,
      tags: args.tags,
      name: args.name || args.title,
      limit: args.limit,
      cursor: args.cursor,
    });
    return { operation: 'list_n8n_workflows', organizationId: actor.organizationId, connectorKey, ...(res || {}) };
  });
}

async function runCreateN8nWorkflow(ctx, db, actor, args, deps) {
  const { failTool, hasForbiddenProtoKeys, sanitizeAutomationValue } = deps;
  const rawWorkflow = args.workflow && typeof args.workflow === 'object' ? args.workflow : args.payload;
  if (!rawWorkflow || typeof rawWorkflow !== 'object' || Array.isArray(rawWorkflow)) {
    throw failTool('N8N_WORKFLOW_INVALID', 400, 'Cần đối tượng workflow (workflow/payload) để tạo workflow trên n8n.');
  }
  if (hasForbiddenProtoKeys?.(rawWorkflow)) {
    throw failTool('AUTOMATION_AI_REFUSED', 400, 'Workflow payload chứa khóa prototype bị cấm.');
  }
  const cleanWorkflow = typeof sanitizeAutomationValue === 'function' ? sanitizeAutomationValue(rawWorkflow) : rawWorkflow;
  if (args.dryRun === true) {
    return { operation: 'create_n8n_workflow', dryRun: true, organizationId: actor.organizationId, workflow: cleanWorkflow };
  }
  return withN8nOfflineFallback('create_n8n_workflow', actor, args, async () => {
    if (shouldPreferDxosN8nResource(ctx, deps)) {
      const res = await deps.invokeResourceAction(ctx, 'dxosN8n', 'createWorkflow', {
        method: 'POST',
        organizationId: actor.organizationId,
        ...(args.connectorKey ? { connectorKey: args.connectorKey } : {}),
        workflow: cleanWorkflow,
        ...(args.idempotencyKey ? { idempotencyKey: args.idempotencyKey } : {}),
        values: { organizationId: actor.organizationId, workflow: cleanWorkflow },
      });
      return { operation: 'create_n8n_workflow', organizationId: actor.organizationId, ...(res || {}) };
    }
    const { client, connectorKey } = await resolveOrgN8nApiClient(ctx, db, actor, args, deps);
    const res = await client.createWorkflow(cleanWorkflow, { idempotencyKey: args.idempotencyKey });
    return { operation: 'create_n8n_workflow', organizationId: actor.organizationId, connectorKey, ...(res || {}) };
  });
}

async function runUpdateN8nWorkflow(ctx, db, actor, args, deps) {
  const { failTool, hasForbiddenProtoKeys, sanitizeAutomationValue } = deps;
  const workflowId = String(args.workflowId ?? args.workflow?.id ?? '').trim();
  if (!workflowId) throw failTool('N8N_WORKFLOW_ID_REQUIRED', 400, 'Cần workflowId để cập nhật workflow trên n8n.');
  const rawWorkflow = args.workflow && typeof args.workflow === 'object' ? args.workflow : args.payload;
  if (!rawWorkflow || typeof rawWorkflow !== 'object' || Array.isArray(rawWorkflow)) {
    throw failTool('N8N_WORKFLOW_INVALID', 400, 'Cần đối tượng workflow (workflow/payload) để cập nhật trên n8n.');
  }
  if (hasForbiddenProtoKeys?.(rawWorkflow)) {
    throw failTool('AUTOMATION_AI_REFUSED', 400, 'Workflow payload chứa khóa prototype bị cấm.');
  }
  const cleanWorkflow = typeof sanitizeAutomationValue === 'function' ? sanitizeAutomationValue(rawWorkflow) : rawWorkflow;
  if (args.dryRun === true) {
    return { operation: 'update_n8n_workflow', dryRun: true, organizationId: actor.organizationId, workflowId, workflow: cleanWorkflow };
  }
  return withN8nOfflineFallback('update_n8n_workflow', actor, args, async () => {
    if (shouldPreferDxosN8nResource(ctx, deps)) {
      const res = await deps.invokeResourceAction(ctx, 'dxosN8n', 'updateWorkflow', {
        method: 'POST',
        organizationId: actor.organizationId,
        workflowId,
        ...(args.connectorKey ? { connectorKey: args.connectorKey } : {}),
        workflow: cleanWorkflow,
        ...(args.idempotencyKey ? { idempotencyKey: args.idempotencyKey } : {}),
        values: { organizationId: actor.organizationId, workflowId, workflow: cleanWorkflow },
      });
      return { operation: 'update_n8n_workflow', organizationId: actor.organizationId, ...(res || {}) };
    }
    const { client, connectorKey } = await resolveOrgN8nApiClient(ctx, db, actor, args, deps);
    const res = await client.updateWorkflow(workflowId, cleanWorkflow, { idempotencyKey: args.idempotencyKey });
    return { operation: 'update_n8n_workflow', organizationId: actor.organizationId, connectorKey, ...(res || {}) };
  });
}

async function runActivateN8nWorkflow(ctx, db, actor, args, deps) {
  const { failTool } = deps;
  const workflowId = String(args.workflowId ?? '').trim();
  if (!workflowId) throw failTool('N8N_WORKFLOW_ID_REQUIRED', 400, 'Cần workflowId để bật/tắt workflow trên n8n.');
  const active = args.active === undefined ? true : Boolean(args.active);
  if (args.dryRun === true) {
    return { operation: 'activate_n8n_workflow', dryRun: true, organizationId: actor.organizationId, workflowId, active };
  }
  return withN8nOfflineFallback('activate_n8n_workflow', actor, args, async () => {
    if (shouldPreferDxosN8nResource(ctx, deps)) {
      const res = await deps.invokeResourceAction(ctx, 'dxosN8n', 'activateWorkflow', {
        method: 'POST',
        organizationId: actor.organizationId,
        workflowId,
        active,
        ...(args.connectorKey ? { connectorKey: args.connectorKey } : {}),
        ...(args.idempotencyKey ? { idempotencyKey: args.idempotencyKey } : {}),
        values: { organizationId: actor.organizationId, workflowId, active },
      });
      return { operation: 'activate_n8n_workflow', organizationId: actor.organizationId, ...(res || {}) };
    }
    const { client, connectorKey } = await resolveOrgN8nApiClient(ctx, db, actor, args, deps);
    const res = await client.activateWorkflow(workflowId, active, { idempotencyKey: args.idempotencyKey });
    return { operation: 'activate_n8n_workflow', organizationId: actor.organizationId, connectorKey, ...(res || {}) };
  });
}

async function runListN8nExecutions(ctx, db, actor, args, deps) {
  return withN8nOfflineFallback('list_n8n_executions', actor, args, async () => {
    if (shouldPreferDxosN8nResource(ctx, deps)) {
      const res = await deps.invokeResourceAction(ctx, 'dxosN8n', 'executions', {
        method: 'GET',
        organizationId: actor.organizationId,
        ...(args.workflowId != null ? { workflowId: String(args.workflowId) } : {}),
        ...(args.status ? { status: args.status } : {}),
        ...(args.includeData !== undefined ? { includeData: Boolean(args.includeData) } : {}),
        ...(args.limit ? { limit: args.limit } : {}),
        ...(args.cursor ? { cursor: args.cursor } : {}),
      });
      return { operation: 'list_n8n_executions', organizationId: actor.organizationId, ...(res || {}) };
    }
    const { client, connectorKey } = await resolveOrgN8nApiClient(ctx, db, actor, args, deps);
    const res = await client.listExecutions({
      workflowId: args.workflowId,
      status: args.status,
      includeData: Boolean(args.includeData),
      limit: args.limit,
      cursor: args.cursor,
    });
    return { operation: 'list_n8n_executions', organizationId: actor.organizationId, connectorKey, ...(res || {}) };
  });
}

async function runRetryN8nExecution(ctx, db, actor, args, deps) {
  const { failTool } = deps;
  const executionId = String(args.executionId ?? '').trim();
  if (!executionId) throw failTool('N8N_EXECUTION_ID_REQUIRED', 400, 'Cần executionId để chạy lại execution trên n8n.');
  if (args.dryRun === true) {
    return { operation: 'retry_n8n_execution', dryRun: true, organizationId: actor.organizationId, executionId };
  }
  return withN8nOfflineFallback('retry_n8n_execution', actor, args, async () => {
    if (shouldPreferDxosN8nResource(ctx, deps)) {
      const res = await deps.invokeResourceAction(ctx, 'dxosN8n', 'retryExecution', {
        method: 'POST',
        organizationId: actor.organizationId,
        executionId,
        ...(args.connectorKey ? { connectorKey: args.connectorKey } : {}),
        ...(args.idempotencyKey ? { idempotencyKey: args.idempotencyKey } : {}),
        values: { organizationId: actor.organizationId, executionId },
      });
      return { operation: 'retry_n8n_execution', organizationId: actor.organizationId, ...(res || {}) };
    }
    const { client, connectorKey } = await resolveOrgN8nApiClient(ctx, db, actor, args, deps);
    const res = await client.retryExecution(executionId, { loadWorkflow: true, idempotencyKey: args.idempotencyKey });
    return { operation: 'retry_n8n_execution', organizationId: actor.organizationId, connectorKey, ...(res || {}) };
  });
}

async function runSyncN8nCredential(ctx, db, actor, args, deps) {
  const { failTool } = deps;
  const targetKey = sanitizeKey(args.connectorKey);
  if (!targetKey) throw failTool('CONNECTOR_KEY_INVALID', 400, 'Cần connectorKey hợp lệ để đồng bộ credential sang n8n.');
  if (args.dryRun === true) {
    return { operation: 'sync_n8n_credential', dryRun: true, organizationId: actor.organizationId, connectorKey: targetKey };
  }
  return withN8nOfflineFallback('sync_n8n_credential', actor, args, async () => {
    if (shouldPreferDxosN8nResource(ctx, deps)) {
      const res = await deps.invokeResourceAction(ctx, 'dxosN8n', 'syncCredential', {
        method: 'POST',
        organizationId: actor.organizationId,
        connectorKey: targetKey,
        ...(args.n8nConnectorKey ? { n8nConnectorKey: args.n8nConnectorKey } : {}),
        ...(args.n8nCredentialType ? { n8nCredentialType: args.n8nCredentialType } : {}),
        ...(args.credentialName ? { credentialName: args.credentialName } : {}),
        ...(args.idempotencyKey ? { idempotencyKey: args.idempotencyKey } : {}),
        values: {
          organizationId: actor.organizationId,
          connectorKey: targetKey,
          ...(args.n8nConnectorKey ? { n8nConnectorKey: args.n8nConnectorKey } : {}),
          ...(args.n8nCredentialType ? { n8nCredentialType: args.n8nCredentialType } : {}),
          ...(args.credentialName ? { credentialName: args.credentialName } : {}),
        },
      });
      return { operation: 'sync_n8n_credential', organizationId: actor.organizationId, ...(res || {}) };
    }

    const vaultMod = ctx?.app?.latticeVault || getVaultMod();
    if (typeof vaultMod?.resolveConnectorSecrets !== 'function') {
      throw failTool('VAULT_UNAVAILABLE', 503, 'Connector Vault module unavailable.');
    }
    const env = deps.env || process.env;
    const { connector, secrets } = await vaultMod.resolveConnectorSecrets(db, actor.organizationId, targetKey, { env });
    let accessToken = null;
    if (connector.authType === 'oauth2' && typeof (vaultMod?.ensureFreshOAuthToken || vaultMod?.getFreshConnectorToken) === 'function') {
      const refreshFn = vaultMod.ensureFreshOAuthToken || vaultMod.getFreshConnectorToken;
      const fresh = await refreshFn(db, connector.id ?? connector.connectorKey, {
        organizationId: actor.organizationId,
        env,
        fetchImpl: deps.fetchImpl,
        lookupImpl: deps.lookupImpl,
      });
      accessToken = fresh.accessToken;
    }

    const { client } = await resolveOrgN8nApiClient(ctx, db, actor, { n8nConnectorKey: args.n8nConnectorKey }, deps);
    const syncResult = await client.syncConnectorCredentialToN8n({
      connector,
      secrets,
      accessToken,
      n8nCredentialType: args.n8nCredentialType,
      credentialName: args.credentialName,
      idempotencyKey: args.idempotencyKey,
    });

    const repo = db?.getRepository?.('latticeConnectors');
    if (syncResult.n8nCredentialId && repo) {
      const pgRls = getPgRlsMod();
      const persistCredId = async (transaction) => {
        const txOpt = transaction ? { transaction } : {};
        await repo.update({
          filterByTk: connector.id,
          filter: { organizationId: actor.organizationId },
          values: { n8nCredentialId: syncResult.n8nCredentialId },
          ...txOpt,
        });
      };
      if (typeof pgRls?.canUsePgRlsSession === 'function' && pgRls.canUsePgRlsSession(db)) {
        await pgRls.withTenantRlsContext(db, actor.organizationId, persistCredId);
      } else {
        await persistCredId(undefined);
      }
    }
    return { operation: 'sync_n8n_credential', organizationId: actor.organizationId, ...syncResult };
  });
}

async function runListConnectedApps(ctx, db, actor, _args, deps) {
  const { val, failTool } = deps;
  if (shouldPreferDxosN8nResource(ctx, deps)) {
    const res = await deps.invokeResourceAction(ctx, 'dxosN8n', 'appCatalog', {
      method: 'GET',
      organizationId: actor.organizationId,
    });
    return {
      operation: 'list_connected_apps',
      organizationId: actor.organizationId,
      setupUrl: CONNECTED_APPS_SETUP_URL,
      ...(res || {}),
    };
  }
  const vaultMod = ctx?.app?.latticeVault || getVaultMod();
  const baseCatalog = Array.isArray(vaultMod?.APP_CONNECTOR_CATALOG) ? [...vaultMod.APP_CONNECTOR_CATALOG] : [];
  if (!baseCatalog.length) {
    throw failTool('VAULT_UNAVAILABLE', 503, 'App connector catalog unavailable.');
  }
  for (const extra of EXTRA_OAUTH2_APP_ENTRIES) {
    if (!baseCatalog.some((c) => c.appType === extra.appType)) {
      baseCatalog.push(extra);
    }
  }
  const repo = db?.getRepository?.('latticeConnectors');
  const rows = repo && typeof repo.find === 'function'
    ? (await withOptionalTenantRls(db, actor.organizationId, (transaction) => (
        repo.find({ filter: { organizationId: actor.organizationId }, sort: ['id'], limit: 200, ...(transaction ? { transaction } : {}) })
      ))) || []
    : [];
  const configuredMap = new Map();
  const activeMap = new Map();
  for (const r of rows) {
    if (val(r, 'organizationId') !== actor.organizationId) continue;
    const appType = String(val(r, 'appType') || '').trim().toLowerCase();
    if (!appType) continue;
    const cKey = String(val(r, 'connectorKey') || '');
    const list = configuredMap.get(appType) || [];
    list.push(cKey);
    configuredMap.set(appType, list);
    if (val(r, 'active') !== false) {
      const aList = activeMap.get(appType) || [];
      aList.push(cKey);
      activeMap.set(appType, aList);
    }
  }
  return {
    operation: 'list_connected_apps',
    organizationId: actor.organizationId,
    setupUrl: CONNECTED_APPS_SETUP_URL,
    items: baseCatalog.map((item) => {
      const keys = configuredMap.get(item.appType) || [];
      const activeKeys = activeMap.get(item.appType) || [];
      return {
        appType: item.appType,
        name: item.name,
        category: item.category,
        connectorType: item.connectorType,
        defaultAuthType: item.defaultAuthType,
        capabilities: item.capabilities,
        n8nCredentialType: item.n8nCredentialType,
        configuredCount: keys.length,
        activeCount: activeKeys.length,
        connectorKeys: keys,
        activeConnectorKeys: activeKeys,
      };
    }),
  };
}

module.exports = {
  CONNECTED_APPS_SETUP_URL,
  APP_PRESET_MAP,
  loadCrossPluginModule: loadCrossModule,
  inspectConnectedAppsState,
  buildLatticeFlowV2FallbackDraft,
  buildOfflineN8nGuidance,
  isN8nOfflineOrUnconfiguredError,
  runListConnectors,
  runTestConnector,
  runInvokeN8n,
  runListN8nWorkflows,
  runCreateN8nWorkflow,
  runUpdateN8nWorkflow,
  runActivateN8nWorkflow,
  runListN8nExecutions,
  runRetryN8nExecution,
  runSyncN8nCredential,
  runListConnectedApps,
};
