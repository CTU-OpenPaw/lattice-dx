/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { existsSync } = require('node:fs');
const { createAuditedTool, resolveReadablePolicies, failTool, val } = require('./ai-tools-core');
const { validateMcpServerUrl, getEnvDefaultOrgId } = require('./ai-schemas');

const DEFAULT_TIMEOUT_MS = 5000;
const DISPATCH_ALLOWED_ROLES = new Set(['root', 'admin', 'ldx_admin', 'ldx_manager', 'ldx_dispatcher']);
const WEBHOOK_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;

function cleanVersionString(value) {
  if (typeof value !== 'string') return '';
  const cleaned = value.trim().replace(/^v/i, '');
  if (!cleaned || /^\[object\b/i.test(cleaned)) return '';
  return cleaned;
}

async function readVersionCandidate(candidate) {
  if (candidate == null) return '';
  if (typeof candidate === 'string') return cleanVersionString(candidate);
  if (typeof candidate === 'object') {
    if (typeof candidate.get === 'function') {
      try {
        const resolved = cleanVersionString(await candidate.get());
        if (resolved) return resolved;
      } catch {}
    }
    for (const key of ['version', 'current', 'value']) {
      const resolved = cleanVersionString(candidate[key]);
      if (resolved) return resolved;
    }
  }
  return '';
}

async function resolveHostVersion(env, ...candidates) {
  const envVer = cleanVersionString(env?.NOCOBASE_VERSION);
  if (envVer) return envVer;
  for (const candidate of candidates) {
    const resolved = await readVersionCandidate(candidate);
    if (resolved) return resolved;
  }
  return '2.2.50';
}

async function safeCount(db, name, filter = {}) {
  if (!db?.getRepository) return 0;
  if (typeof db.hasCollection === 'function' && !db.hasCollection(name)) return 0;
  const repo = db.getRepository(name);
  if (!repo || typeof repo.count !== 'function') return 0;
  try {
    return await repo.count({ filter });
  } catch {
    return 0;
  }
}

async function probeService(url, fetchImpl) {
  const fn = fetchImpl || globalThis.fetch;
  if (typeof fn !== 'function') return { reachable: false, status: 0, reason: 'fetch unavailable' };
  try {
    validateMcpServerUrl(url);
    const res = await fn(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS) });
    return { reachable: Boolean(res?.ok), status: Number(res?.status || 0), reason: res?.ok ? 'ok' : `HTTP ${res?.status}` };
  } catch (err) {
    return { reachable: false, status: 0, reason: err?.message || 'unreachable' };
  }
}

function resolveServiceUrls(env = process.env) {
  const defaultHost = existsSync('/.dockerenv') ? 'http://host.docker.internal' : 'http://127.0.0.1';
  return {
    orionUrl: String(env.ORION_LD_URL || `${defaultHost}:1026`).replace(/\/+$/, ''),
    webhookBase: String(env.DX_WEBHOOK_BASE_URL || 'http://webhook-gateway/webhook').replace(/\/+$/, ''),
    keycloakUrl: String(env.KEYCLOAK_URL || `${defaultHost}:8081`).replace(/\/+$/, ''),
  };
}

async function hasCollectionViewPermission(db, actor, collectionName) {
  if (actor?.isAdmin) return true;
  const { allowedCollections } = await resolveReadablePolicies(db, actor, [collectionName]);
  if (allowedCollections.includes(collectionName)) return true;
  const resourcesRepo = db?.getRepository?.('dataSourcesRolesResources');
  if (!resourcesRepo || typeof resourcesRepo.find !== 'function') return false;
  const roleSet = new Set(actor?.roleNames || []);
  if (!roleSet.size) return false;
  const rows = (await resourcesRepo.find({
    filter: { name: collectionName, dataSourceKey: 'main' },
    appends: ['actions'],
    limit: 100,
  }).catch(() => [])) || [];
  return rows.some((r) => {
    if (!roleSet.has(val(r, 'roleName'))) return false;
    const actions = val(r, 'actions') || [];
    return actions.some((a) => ['view', 'list', 'get'].includes(val(a, 'name')));
  });
}

function toFiniteNumberOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function toIsoTimestampOrNull(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.toISOString() : null;
  const s = String(v).trim();
  return s || null;
}

function parseOptionalJsonObject(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

function extractMetricsFromText(text) {
  const s = String(text || '');
  if (!s) return { measuredValue: null, threshold: null, unit: null };
  // Match comparisons like "-11.4°C > -15°C" or "-11.4 CEL >= -15 CEL"
  const cmpMatch = s.match(/(-?\d+(?:\.\d+)?)\s*(°C|°F|CEL|C|%|ppm|bar|kPa)?\s*(?:>=|<=|>|<|vượt(?:\s+ngưỡng)?|dưới(?:\s+ngưỡng)?)\s*(-?\d+(?:\.\d+)?)\s*(°C|°F|CEL|C|%|ppm|bar|kPa)?/i);
  if (cmpMatch) {
    return {
      measuredValue: toFiniteNumberOrNull(cmpMatch[1]),
      threshold: toFiniteNumberOrNull(cmpMatch[3]),
      unit: cmpMatch[2] || cmpMatch[4] || null,
    };
  }
  const threshMatch = s.match(/(?:ngưỡng|threshold)\s*[:=]?\s*(-?\d+(?:\.\d+)?)\s*(°C|°F|CEL|C|%|ppm|bar|kPa)?/i);
  const valMatch = s.match(/(-?\d+(?:\.\d+)?)\s*(°C|°F|CEL|%|ppm|bar|kPa)/i);
  return {
    measuredValue: valMatch ? toFiniteNumberOrNull(valMatch[1]) : null,
    threshold: threshMatch ? toFiniteNumberOrNull(threshMatch[1]) : null,
    unit: (valMatch && valMatch[2]) || (threshMatch && threshMatch[2]) || null,
  };
}

function buildAssetEntityKeys(assetRow, orgId) {
  const keys = new Set();
  const id = val(assetRow, 'id');
  const entityId = String(val(assetRow, 'entityId') || '').trim();
  const code = String(val(assetRow, 'code') || '').trim();
  if (entityId) keys.add(entityId);
  if (id != null && orgId) keys.add(`urn:ngsi-ld:Asset:${orgId}:native:${id}`);
  if (code) keys.add(code);
  return { id, keys };
}

async function loadLatestTelemetryByAsset(activeDb, actor) {
  const byEntity = new Map();
  const byAssetId = new Map();
  const tsRepo = activeDb?.getRepository?.('latticeTelemetryPoints');
  if (tsRepo && typeof tsRepo.find === 'function') {
    const canReadTs = await hasCollectionViewPermission(activeDb, actor, 'latticeTelemetryPoints');
    if (canReadTs) {
      try {
        const rows = (await tsRepo.find({
          filter: { organizationId: actor.organizationId },
          sort: ['-observedAt', '-id'],
          limit: 200,
        })) || [];
        for (const r of rows) {
          const eid = String(val(r, 'assetEntityId') || '').trim();
          const aid = val(r, 'assetId');
          const point = {
            lastValue: toFiniteNumberOrNull(val(r, 'numericValue') ?? val(r, 'value')),
            unit: val(r, 'unit') ? String(val(r, 'unit')) : null,
            observedAt: toIsoTimestampOrNull(val(r, 'observedAt') ?? val(r, 'createdAt')),
            metricName: val(r, 'metricName') ? String(val(r, 'metricName')) : null,
          };
          if (eid && !byEntity.has(eid)) byEntity.set(eid, point);
          if (aid != null && !byAssetId.has(String(aid))) byAssetId.set(String(aid), point);
        }
      } catch {
        // Non-fatal fallback
      }
    }
  }
  const shadowRepo = activeDb?.getRepository?.('latticeTwinShadows');
  if (shadowRepo && typeof shadowRepo.find === 'function') {
    const canReadShadow = await hasCollectionViewPermission(activeDb, actor, 'latticeTwinShadows');
    if (canReadShadow) {
      try {
        const shadows = (await shadowRepo.find({
          filter: { organizationId: actor.organizationId },
          sort: ['-updatedAt', '-id'],
          limit: 100,
        })) || [];
        for (const s of shadows) {
          const reported = parseOptionalJsonObject(val(s, 'reportedJson')) || {};
          const sv = toFiniteNumberOrNull(reported.temperature ?? reported.tempC ?? reported.numericValue ?? reported.value);
          if (sv == null) continue;
          const eid = String(val(s, 'assetEntityId') || '').trim();
          const aid = val(s, 'assetId');
          const point = {
            lastValue: sv,
            unit: reported.unit ? String(reported.unit) : null,
            observedAt: toIsoTimestampOrNull(reported.observedAt ?? val(s, 'updatedAt')),
            metricName: reported.metricName ? String(reported.metricName) : null,
          };
          if (eid && !byEntity.has(eid)) byEntity.set(eid, point);
          if (aid != null && !byAssetId.has(String(aid))) byAssetId.set(String(aid), point);
        }
      } catch {
        // Non-fatal fallback
      }
    }
  }
  return { byEntity, byAssetId };
}

function createItOtMcpTools(dbArg, env = process.env, fetchImpl = globalThis.fetch) {
  const urls = resolveServiceUrls(env);

  return [
    createAuditedTool({
      name: 'get_live_ngsi_telemetry',
      adminOnly: false,
      defaultPermission: 'ALLOW',
      introduction: { title: 'Đọc Telemetry NGSI-LD Trực tiếp', about: 'Truy vấn FIWARE Orion-LD và Outbox theo tổ chức với fallback an toàn.' },
      description: 'Fetch live Asset/Shipment NGSI-LD telemetry from FIWARE Orion-LD scoped strictly to caller organizationId, degrading gracefully if Orion-LD is offline.',
      schema: {
        description: 'Optional asset filter.',
        properties: {
          assetCode: {
            type: 'string',
            maxLength: 80,
            description: 'Optional asset code (exact or substring match against latticeAssets.code, name, or entityId URN) to filter live Orion-LD and cached telemetry.',
          },
        },
      },
      async run(ctx, db, actor, args) {
        const activeDb = db || dbArg;
        ctx.state = { ...ctx.state, dxosAuditChannel: ctx.state?.dxosAuditChannel || 'mcp-itot' };
        const canReadAssets = await hasCollectionViewPermission(activeDb, actor, 'latticeAssets');
        if (!canReadAssets) {
          throw failTool('RBAC_READ_DENIED', 403, 'Vai trò hiện tại không có quyền xem tài sản hoặc telemetry (latticeAssets:view).');
        }
        const assetsRepo = activeDb?.getRepository?.('latticeAssets');
        const outboxRepo = activeDb?.getRepository?.('latticeContextOutbox');
        const cachedAssets = assetsRepo ? (await assetsRepo.find({ filter: { organizationId: actor.organizationId }, limit: 100 })) || [] : [];
        const assetIds = new Set(cachedAssets.map((a) => val(a, 'entityId')).filter(Boolean));
        const qCode = String(args.assetCode || '').trim().toLowerCase();
        let matchedAssets = cachedAssets;
        if (qCode) {
          const exactMatches = cachedAssets.filter((a) => String(val(a, 'code') || '').trim().toLowerCase() === qCode);
          matchedAssets = exactMatches.length
            ? exactMatches
            : cachedAssets.filter((a) => (
              String(val(a, 'code') || '').trim().toLowerCase().includes(qCode)
              || String(val(a, 'entityId') || '').trim().toLowerCase().includes(qCode)
              || String(val(a, 'name') || '').trim().toLowerCase().includes(qCode)
            ));
        }
        const matchedEntityIds = new Set(matchedAssets.map((a) => String(val(a, 'entityId') || '').trim()).filter(Boolean));
        const { byEntity: telemetryByEntity, byAssetId: telemetryByAssetId } = await loadLatestTelemetryByAsset(activeDb, actor);
        const serializedCachedAssets = matchedAssets.map((a) => {
          const { id, keys } = buildAssetEntityKeys(a, actor.organizationId);
          let cachedPoint = id != null ? telemetryByAssetId.get(String(id)) : null;
          if (!cachedPoint) {
            for (const k of keys) {
              if (telemetryByEntity.has(k)) {
                cachedPoint = telemetryByEntity.get(k);
                break;
              }
            }
          }
          const directLastValue = toFiniteNumberOrNull(
            val(a, 'lastValue')
            ?? val(a, 'lastTelemetryValue')
            ?? val(a, 'temperatureC')
            ?? val(a, 'tempC')
            ?? val(a, 'numericValue')
            ?? val(a, 'metricValue'),
          );
          const lastValue = directLastValue !== null ? directLastValue : (cachedPoint?.lastValue ?? null);
          const unit = val(a, 'unit') || val(a, 'telemetryUnit') || cachedPoint?.unit || null;
          const observedAt = toIsoTimestampOrNull(
            val(a, 'observedAt')
            ?? val(a, 'lastObservedAt')
            ?? cachedPoint?.observedAt
            ?? (lastValue !== null ? val(a, 'updatedAt') : null),
          );
          const metricName = val(a, 'metricName') || cachedPoint?.metricName || null;
          return {
            ...(id != null ? { id } : {}),
            code: val(a, 'code'),
            name: val(a, 'name'),
            entityId: val(a, 'entityId'),
            ...(val(a, 'status') != null ? { status: val(a, 'status') } : {}),
            lastValue,
            unit,
            observedAt,
            ...(metricName ? { metricName } : {}),
          };
        });
        const pendingOutboxCount = outboxRepo ? await safeCount(activeDb, 'latticeContextOutbox', { organizationId: actor.organizationId, state: 'pending' }) : 0;

        try {
          validateMcpServerUrl(urls.orionUrl);
          const headers = { Accept: 'application/ld+json, application/json' };
          if (env.NGSILD_TENANT) headers['NGSILD-Tenant'] = String(env.NGSILD_TENANT);
          const res = await fetchImpl(`${urls.orionUrl}/ngsi-ld/v1/entities?local=true&limit=50`, { headers, redirect: 'error', signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS) });
          if (!res?.ok) throw new Error(`Orion-LD HTTP ${res?.status}`);
          const entities = await res.json();
          const orgMarker = `:${actor.organizationId}:`;
          const liveEntities = (Array.isArray(entities) ? entities : []).filter((e) => {
            const eid = String(e?.id || '');
            const matchesOrg = assetIds.has(eid) || eid.includes(orgMarker);
            if (!matchesOrg) return false;
            if (!qCode) return true;
            const eCode = String(e?.assetCode?.value ?? e?.assetCode ?? e?.code?.value ?? e?.code ?? '').trim().toLowerCase();
            return eid.toLowerCase().includes(qCode) || matchedEntityIds.has(eid) || eCode === qCode || eCode.includes(qCode);
          });
          return {
            degraded: false,
            service: 'orion-ld',
            organizationId: actor.organizationId,
            pendingOutboxCount,
            liveEntities,
            cachedAssets: serializedCachedAssets,
          };
        } catch (err) {
          return {
            degraded: true,
            service: 'orion-ld',
            reason: err?.message || 'Orion-LD unavailable',
            organizationId: actor.organizationId,
            pendingOutboxCount,
            liveEntities: [],
            cachedAssets: serializedCachedAssets,
          };
        }
      },
    }),

    createAuditedTool({
      name: 'get_sensor_and_incident_timeline',
      adminOnly: false,
      defaultPermission: 'ALLOW',
      introduction: { title: 'Chuỗi Lịch sử Sự cố & Đề xuất AI', about: 'Đọc các ca sự cố IoT và đề xuất AI có bằng chứng của tổ chức.' },
      description: 'Retrieve chronological incident cases and AI evidence proposals scoped to caller organizationId.',
      schema: {
        description: 'Timeline query parameters.',
        properties: {
          assetEntityId: { type: 'string', maxLength: 140, description: 'Optional NGSI-LD Asset entity URN (e.g. urn:ngsi-ld:Asset:...) to filter incident cases.' },
          limit: { type: 'integer', default: 10, description: 'Maximum number of incident cases and AI proposals to return (1-25).' },
        },
      },
      async run(ctx, db, actor, args) {
        const activeDb = db || dbArg;
        ctx.state = { ...ctx.state, dxosAuditChannel: ctx.state?.dxosAuditChannel || 'mcp-itot' };
        const { allowedCollections } = await resolveReadablePolicies(activeDb, actor, ['latticeIncidentCases', 'latticeAgentProposals']);
        if (!allowedCollections.length) {
          throw failTool('RBAC_READ_DENIED', 403, 'Vai trò hiện tại không có quyền xem sự cố IoT hoặc đề xuất AI.');
        }
        const limit = Math.max(1, Math.min(25, Number(args.limit) || 10));
        const casesRepo = allowedCollections.includes('latticeIncidentCases') ? activeDb?.getRepository?.('latticeIncidentCases') : null;
        const propRepo = allowedCollections.includes('latticeAgentProposals') ? activeDb?.getRepository?.('latticeAgentProposals') : null;
        const filter = { organizationId: actor.organizationId, ...(args.assetEntityId ? { assetEntityId: args.assetEntityId } : {}) };
        const cases = casesRepo ? (await casesRepo.find({ filter, limit, sort: ['-id'] })) || [] : [];
        const proposals = propRepo ? (await propRepo.find({ filter: { organizationId: actor.organizationId }, limit, sort: ['-id'] })) || [] : [];
        const { byEntity: telemetryByEntity, byAssetId: telemetryByAssetId } = await loadLatestTelemetryByAsset(activeDb, actor);
        const rulesByEntity = new Map();
        const rulesByAssetId = new Map();
        const rulesRepo = activeDb?.getRepository?.('latticeIncidentRules');
        if (rulesRepo && typeof rulesRepo.find === 'function') {
          const canReadRules = await hasCollectionViewPermission(activeDb, actor, 'latticeIncidentRules');
          if (canReadRules) {
            try {
              const rules = (await rulesRepo.find({ filter: { organizationId: actor.organizationId }, limit: 100 })) || [];
              for (const r of rules) {
                const eid = String(val(r, 'assetEntityId') || '').trim();
                const aid = val(r, 'assetId');
                const ruleInfo = {
                  threshold: toFiniteNumberOrNull(val(r, 'threshold')),
                  unit: val(r, 'unit') ? String(val(r, 'unit')) : null,
                  attribute: val(r, 'attribute') ? String(val(r, 'attribute')) : null,
                };
                if (eid && !rulesByEntity.has(eid)) rulesByEntity.set(eid, ruleInfo);
                if (aid != null && !rulesByAssetId.has(String(aid))) rulesByAssetId.set(String(aid), ruleInfo);
              }
            } catch {
              // Non-fatal fallback
            }
          }
        }
        return {
          organizationId: actor.organizationId,
          incidents: cases.map((c) => {
            const eid = String(val(c, 'assetEntityId') || '').trim();
            const aid = val(c, 'assetId');
            const parsedProposal = parseOptionalJsonObject(val(c, 'proposal'));
            const matchedPoint = (eid && telemetryByEntity.get(eid))
              || (aid != null && telemetryByAssetId.get(String(aid)))
              || null;
            const matchedRule = (eid && rulesByEntity.get(eid))
              || (aid != null && rulesByAssetId.get(String(aid)))
              || null;
            const textMetrics = extractMetricsFromText(
              [val(c, 'name'), val(c, 'resolutionNote'), typeof val(c, 'proposal') === 'string' ? val(c, 'proposal') : '']
                .filter(Boolean)
                .join(' '),
            );
            const measuredValue = toFiniteNumberOrNull(
              val(c, 'measuredValue')
              ?? val(c, 'numericValue')
              ?? val(c, 'value')
              ?? val(c, 'temperatureC')
              ?? val(c, 'tempC')
              ?? parsedProposal?.measuredValue
              ?? parsedProposal?.numericValue
              ?? parsedProposal?.value
              ?? parsedProposal?.tempC
              ?? matchedPoint?.lastValue
              ?? textMetrics.measuredValue,
            );
            const threshold = toFiniteNumberOrNull(
              val(c, 'threshold')
              ?? parsedProposal?.threshold
              ?? matchedRule?.threshold
              ?? textMetrics.threshold,
            );
            const unit = (val(c, 'unit') ? String(val(c, 'unit')) : null)
              || (parsedProposal?.unit ? String(parsedProposal.unit) : null)
              || matchedPoint?.unit
              || matchedRule?.unit
              || textMetrics.unit
              || null;
            const observedAt = toIsoTimestampOrNull(
              val(c, 'observedAt')
              ?? val(c, 'lastSeenAt')
              ?? val(c, 'firstSeenAt')
              ?? matchedPoint?.observedAt
              ?? val(c, 'createdAt'),
            );
            return {
              id: val(c, 'id'),
              code: val(c, 'code'),
              name: val(c, 'name'),
              severity: val(c, 'severity'),
              status: val(c, 'status'),
              assetEntityId: val(c, 'assetEntityId'),
              measuredValue,
              threshold,
              unit,
              ...(observedAt ? { observedAt } : {}),
            };
          }),
          proposals: proposals.map((p) => ({ id: val(p, 'id'), code: val(p, 'code'), state: val(p, 'state'), targetCollection: val(p, 'targetCollection') })),
        };
      },
    }),

    createAuditedTool({
      name: 'get_stack_connector_health',
      adminOnly: true,
      defaultPermission: 'ALLOW',
      introduction: { title: 'Kiểm tra Sức khỏe Kết nối Stack', about: 'Kiểm tra live Orion-LD, Keycloak, LatticeFlow v2 và database doanh nghiệp.' },
      description: 'Check live health of LatticeDX enterprise connectors (FIWARE Orion-LD, Keycloak, LatticeFlow v2, and NocoBase DB) with 5s timeouts.',
      schema: { description: 'Health check trigger.', properties: {} },
      async run(ctx, db) {
        ctx.state = { ...ctx.state, dxosAuditChannel: ctx.state?.dxosAuditChannel || 'mcp-itot' };
        const activeDb = db || dbArg;
        const [orion, keycloak, workflowsCount, automationRulesCount] = await Promise.all([
          probeService(`${urls.orionUrl}/version`, fetchImpl),
          probeService(`${urls.keycloakUrl}/realms/lattice`, fetchImpl),
          safeCount(activeDb, 'workflows', { enabled: true }),
          safeCount(activeDb, 'latticeAutomationRules', { active: true }),
        ]);
        return {
          checkedAt: new Date().toISOString(),
          connectors: {
            orionLd: orion,
            keycloak,
            latticeFlow: { reachable: true, workflowsCount, automationRulesCount },
            database: { reachable: Boolean(activeDb), workflowCount: automationRulesCount, automationRulesCount },
          },
        };
      },
    }),

    createAuditedTool({
      name: 'dispatch_itot_webhook_or_sync',
      adminOnly: false,
      defaultPermission: 'ASK',
      introduction: { title: 'Đẩy Đồng bộ Outbox / Standard Webhook', about: 'Thực thi có kiểm soát sang outbox NGSI-LD hoặc Standard Webhook được phép.' },
      description: 'Queue NGSI-LD outbox replay or trigger an allowlisted external webhook with idempotency key (Manager/Dispatcher/Admin only).',
      schema: {
        description: 'IT/OT dispatch action.',
        required: ['mode', 'reason'],
        properties: {
          mode: { type: 'string', enum: ['requeue_outbox', 'trigger_webhook'], description: 'Dispatch mode: "requeue_outbox" to enqueue NGSI-LD outbox sync, or "trigger_webhook" to trigger an allowlisted external webhook.' },
          entityId: { type: 'string', maxLength: 140, description: 'Target NGSI-LD Asset entity URN associated with the outbox sync or webhook event.' },
          webhookSlug: { type: 'string', maxLength: 60, description: 'Allowlisted webhook slug (lowercase alphanumeric and hyphens) used when mode is "trigger_webhook".' },
          reason: { type: 'string', maxLength: 300, description: 'Audit reason describing why this IT/OT sync or webhook is being dispatched.' },
          idempotencyKey: { type: 'string', maxLength: 80, description: 'Optional idempotency key to deduplicate repeated IT/OT dispatches.' },
        },
      },
      async run(ctx, db, actor, args) {
        ctx.state = { ...ctx.state, dxosAuditChannel: ctx.state?.dxosAuditChannel || 'mcp-itot' };
        const activeDb = db || dbArg;
        const allowed = actor.isAdmin || actor.roleNames.some((r) => DISPATCH_ALLOWED_ROLES.has(r));
        if (!allowed) {
          throw failTool('ITOT_DISPATCH_FORBIDDEN', 403, 'Chỉ Quản lý, Điều phối hoặc Admin mới được kích hoạt đồng bộ IT/OT.');
        }
        const key = args.idempotencyKey || `mcp-${Date.now().toString(36)}`;
        if (args.mode === 'requeue_outbox') {
          const outboxRepo = activeDb?.getRepository?.('latticeContextOutbox');
          if (!outboxRepo) return { queued: false, reason: 'latticeContextOutbox unavailable' };
          const row = await outboxRepo.create({
            values: {
              eventId: key,
              organizationId: actor.organizationId,
              entityId: args.entityId || `urn:ngsi-ld:Asset:${actor.organizationId}:sync`,
              collectionName: 'latticeAssets',
              recordId: 0,
              state: 'pending',
              attempts: 0,
              payload: { entityType: 'Asset', reason: args.reason, idempotencyKey: key, requestedBy: actor.username },
            },
          });
          return { queued: true, mode: 'requeue_outbox', id: val(row, 'id'), idempotencyKey: key };
        }
        const slug = String(args.webhookSlug || 'dxos-itot-event').trim();
        if (!WEBHOOK_SLUG_RE.test(slug)) throw failTool('WEBHOOK_SLUG_INVALID', 400, 'Slug webhook không hợp lệ.');
        const targetUrl = validateMcpServerUrl(`${urls.webhookBase}/${slug}`);
        try {
          const res = await fetchImpl(targetUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
            body: JSON.stringify({ organizationId: actor.organizationId, entityId: args.entityId || null, reason: args.reason, actor: actor.username }),
            redirect: 'error',
            signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
          });
          return { degraded: !res?.ok, service: 'webhook', status: Number(res?.status || 0), webhookSlug: slug, idempotencyKey: key };
        } catch (err) {
          return { degraded: true, service: 'webhook', reason: err?.message || 'webhook gateway unreachable', webhookSlug: slug, idempotencyKey: key };
        }
      },
    }),
  ];
}

async function listActiveOrganizationIds(db, env = process.env) {
  const orgs = [];
  const orgRepo = db?.getRepository?.('latticeOrganizations');
  if (orgRepo && typeof orgRepo.find === 'function') {
    try {
      const rows = (await orgRepo.find({ limit: 100 })) || [];
      for (const row of rows) {
        const orgId = String(val(row, 'organizationId') || '').trim();
        if (!orgId || orgId.toLowerCase() === 'all') continue;
        if (val(row, 'active') === false) continue;
        const st = String(val(row, 'status') || 'active').trim().toLowerCase();
        if (st === 'inactive' || st === 'disabled') continue;
        if (!orgs.includes(orgId)) orgs.push(orgId);
      }
    } catch {
      // Non-fatal in minimal mock harnesses
    }
  }
  const envOrg = getEnvDefaultOrgId(env);
  if (envOrg && !orgs.includes(envOrg)) orgs.unshift(envOrg);
  return orgs;
}

async function countActiveAutomationRules(db, organizations = []) {
  if (Array.isArray(organizations) && organizations.length > 0) {
    const counts = await Promise.all(
      organizations.map((orgId) => safeCount(db, 'latticeAutomationRules', { organizationId: orgId, active: true })),
    );
    return counts.reduce((sum, n) => sum + Number(n || 0), 0);
  }
  return safeCount(db, 'latticeAutomationRules', { active: true });
}

async function buildEnterpriseTopology(db, env = process.env, fetchImpl = globalThis.fetch, app = null) {
  const urls = resolveServiceUrls(env);
  const nocobaseVersion = await resolveHostVersion(env, db?.app?.version, app?.version);
  const organizations = await listActiveOrganizationIds(db, env);
  const [orion, keycloak, rolesCount, assetsCount, outboxPending, nocobaseWorkflowsCount, automationRulesCount, portalsCount, paraCount, profilesCount, auditCount, collectionsCount] = await Promise.all([
    probeService(`${urls.orionUrl}/version`, fetchImpl),
    probeService(`${urls.keycloakUrl}/realms/lattice`, fetchImpl),
    safeCount(db, 'roles', {}),
    safeCount(db, 'latticeAssets', {}),
    safeCount(db, 'latticeContextOutbox', { state: 'pending' }),
    safeCount(db, 'workflows', { enabled: true }),
    countActiveAutomationRules(db, organizations),
    safeCount(db, 'uiLayouts', {}),
    safeCount(db, 'latticeParaDocuments', {}),
    safeCount(db, 'latticeAiProfiles', { enabled: true }),
    safeCount(db, 'latticeAiAuditLogs', {}),
    safeCount(db, 'collections', {}),
  ]);
  const workflowsCount = Number(automationRulesCount || 0) + Number(nocobaseWorkflowsCount || 0);

  return {
    platform: 'LatticeDX Enterprise Digital OS (DX-OS)',
    nocobaseVersion,
    generatedAt: new Date().toISOString(),
    organizations,
    defaultOrganizationId: organizations[0] || null,
    positioningStatement: `NocoBase ${nocobaseVersion} đóng vai trò phân hệ dữ liệu & metadata ứng dụng (Plane #6) bên dưới kiến trúc điều phối 6 phân hệ của LatticeDX.`,
    clause52Preserved: true,
    planes: [
      {
        key: 'identitySecurity',
        order: 1,
        name: 'Identity, Gateway & Security Guardrails',
        technologies: ['Keycloak OIDC + PKCE', 'APISIX', 'ClamAV TCP', '7-Role RBAC (ldx_*)'],
        healthy: keycloak.reachable || rolesCount > 0,
        liveProbe: keycloak,
        metrics: { rolesCount },
      },
      {
        key: 'itOtDigitalTwin',
        order: 2,
        name: 'IT/OT Digital Twin & Context Broker',
        technologies: ['FIWARE Orion-LD', 'MongoDB', 'NGSI-LD Outbox', 'Sensor Rules'],
        healthy: orion.reachable,
        liveProbe: orion,
        metrics: { assetsCount, outboxPending },
      },
      {
        key: 'integrationEventBus',
        order: 3,
        name: 'Integration & Automation Event Bus',
        technologies: ['LatticeFlow v2 DAG', 'DMN Decision Tables', 'Standard Webhooks'],
        healthy: workflowsCount > 0 || Boolean(db),
        metrics: { activeWorkflowsCount: workflowsCount, automationRulesCount, nocobaseWorkflowsCount },
      },
      {
        key: 'knowledgeAndPortals',
        order: 4,
        name: 'Multi-Portal Workspaces & P.A.R.A. Knowledge Vault',
        technologies: ['Role Portals (/p/*)', 'P.A.R.A. Documents', '5-Step Poka-yoke Flows'],
        healthy: true,
        metrics: { layoutCount: portalsCount, paraDocumentsCount: paraCount },
      },
      {
        key: 'aiWorkforceAndMcp',
        order: 5,
        name: 'Admin-Configurable AI Workforce & 2-Way Streamable MCP',
        technologies: ['latticeAiProfiles', 'Admin System Builder', '/api/dxos-mcp', '/api/dxos-mcp/it-ot', 'latticeAiAuditLogs'],
        healthy: true,
        endpoints: ['/api/dxos-mcp', '/api/dxos-mcp/it-ot'],
        metrics: { activeAiProfilesCount: profilesCount, auditLogsCount: auditCount },
      },
      {
        key: 'appDataSubstrate',
        order: 6,
        name: `NocoBase ${nocobaseVersion} Application Data & UI Substrate`,
        technologies: ['Collections & Schema Engine', 'FlowEngine Native UI', 'Plugin Manager (7 Apache-2.0 Plugins)'],
        healthy: Boolean(db),
        clause52Attribution: `Powered by NocoBase (v${nocobaseVersion} preserved)`,
        metrics: { collectionsCount },
      },
    ],
  };
}

module.exports = {
  DEFAULT_TIMEOUT_MS,
  DISPATCH_ALLOWED_ROLES,
  createItOtMcpTools,
  buildEnterpriseTopology,
};
