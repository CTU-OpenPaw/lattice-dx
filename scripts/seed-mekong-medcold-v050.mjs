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
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ORIGIN = 'http://localhost:13000';
const DEFAULT_ORG = 'native-ui-lab';
const DEFAULT_ORG_NAME = 'Công ty Chuỗi lạnh Y tế Mekong MedCold';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);

// Minimal valid 1x1 PNG data URI for deterministic ePOD signature fixture
const SAMPLE_EPOD_SIGNATURE_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const CHILLER_TELEMETRY_SERIES_C = [2.4, 2.7, 3.1, 3.8, 4.5, 9.4];
const REEFER_TELEMETRY_SERIES_C = [3.1, 3.4, 3.8, 4.1];
const DANANG_TELEMETRY_SERIES_C = [3.5, 3.9, 4.2];
const CHILLER01_TELEMETRY_SERIES_C = [2.6, 3.0, 3.5, 8.7];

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

export function parseSeedArgs(argv, env = process.env) {
  let origin = env.NOCOBASE_URL || DEFAULT_ORIGIN;
  let organizationId = env.NOCOBASE_ORG_ID || DEFAULT_ORG;
  let adminEmail = env.NOCOBASE_ADMIN_EMAIL || 'admin@nocobase.com';
  let adminPassword = env.NOCOBASE_ADMIN_PASSWORD || env.DX_LAB_ADMIN_PASSWORD || 'admin123';
  let demoPassword = env.NATIVE_DEMO_PASSWORD || 'NativeLab-2026!';
  let token = env.NOCOBASE_TOKEN || '';
  let runWorkflows = true;
  let forceWorkflowRuns = false;

  for (const arg of argv) {
    if (arg.startsWith('--origin=')) {
      origin = arg.slice('--origin='.length);
    } else if (arg.startsWith('--org=')) {
      organizationId = arg.slice('--org='.length).trim();
    } else if (arg.startsWith('--admin-email=')) {
      adminEmail = arg.slice('--admin-email='.length).trim();
    } else if (arg.startsWith('--admin-password=')) {
      adminPassword = arg.slice('--admin-password='.length);
    } else if (arg.startsWith('--demo-password=')) {
      demoPassword = arg.slice('--demo-password='.length);
    } else if (arg.startsWith('--token=')) {
      token = arg.slice('--token='.length);
    } else if (arg === '--skip-workflows') {
      runWorkflows = false;
    } else if (arg === '--run-workflows') {
      runWorkflows = true;
      forceWorkflowRuns = true;
    } else if (arg === '--help' || arg === '-h') {
      return { help: true };
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(organizationId)) {
    throw new Error(`Invalid --org "${organizationId}"`);
  }

  return {
    help: false,
    origin: assertLoopbackOrigin(origin),
    organizationId,
    adminEmail,
    adminPassword,
    demoPassword,
    token: String(token || '').trim(),
    runWorkflows,
    forceWorkflowRuns,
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

function sha256Short(text, len = 24) {
  return createHash('sha256').update(String(text)).digest('hex').slice(0, len);
}

export async function createSeederClient(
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
      signal: AbortSignal.timeout(25_000),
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
      throw new Error(`${path.split('?')[0]} HTTP ${res.status}: ${msg}`);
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

  request.probeSignIn = async ({ account, email, password }) => {
    const res = await fetchImpl(new URL('/api/auth:signIn', safeOrigin), {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        account: account || email,
        email: email || account,
        password,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = await res.json().catch(() => ({}));
    return Boolean(res.ok && json?.data?.token);
  };

  return request;
}

async function findByCode(api, collection, organizationId, code, codeField = 'code') {
  const filter = encodeURIComponent(JSON.stringify({ organizationId, [codeField]: code }));
  const rows = unwrapList(await api(`${collection}:list?filter=${filter}&pageSize=5`));
  return rows[0] || null;
}

const CANCELLABLE_VOUCHER_STATUSES = new Set(['submitted', 'approved', 'in_progress']);

function isVoucherConflictError(err, extraCodes = []) {
  const status = Number(err?.status ?? err?.statusCode ?? 0);
  const code = String(err?.code || '');
  const message = String(err?.message || '');
  if (status === 409 || /\bHTTP\s+409\b/i.test(message)) {
    return true;
  }
  const codes = new Set(['VOUCHER_VERSION_CONFLICT', 'VERSION_CONFLICT', ...extraCodes]);
  if (codes.has(code)) return true;
  for (const c of codes) {
    if (message.includes(c)) return true;
  }
  return false;
}

async function refetchVoucherRecord(api, collection, organizationId, record) {
  if (record?.code) {
    return findByCode(api, collection, organizationId, record.code);
  }
  if (record?.id !== undefined && record?.id !== null) {
    const filter = encodeURIComponent(JSON.stringify({ organizationId, id: record.id }));
    const rows = unwrapList(await api(`${collection}:list?filter=${filter}&pageSize=5`));
    return rows.find((r) => String(r?.id) === String(record.id)) || rows[0] || null;
  }
  const filter = encodeURIComponent(JSON.stringify({ organizationId }));
  const rows = unwrapList(await api(`${collection}:list?filter=${filter}&pageSize=100`));
  return rows[0] || null;
}

export async function submitVoucherIdempotent(api, collection, record, organizationId) {
  if (!record) return record;
  if (String(record?.status || 'draft').toLowerCase() !== 'draft') {
    return record;
  }
  try {
    return await api('latticeVoucher:submit', {
      method: 'POST',
      values: { collection, id: record.id, expectedVersion: record.version },
    });
  } catch (err) {
    if (!isVoucherConflictError(err, ['VOUCHER_SUBMIT_INVALID_STATE'])) {
      throw err;
    }
    const fresh = await refetchVoucherRecord(api, collection, organizationId, record);
    if (!fresh) throw err;
    const freshStatus = String(fresh.status || 'draft').toLowerCase();
    if (freshStatus !== 'draft') {
      return fresh;
    }
    if (fresh.version !== record.version) {
      try {
        return await api('latticeVoucher:submit', {
          method: 'POST',
          values: { collection, id: fresh.id ?? record.id, expectedVersion: fresh.version },
        });
      } catch (retryErr) {
        if (isVoucherConflictError(retryErr, ['VOUCHER_SUBMIT_INVALID_STATE'])) {
          const afterRetry = await refetchVoucherRecord(api, collection, organizationId, fresh);
          if (afterRetry && String(afterRetry.status || 'draft').toLowerCase() !== 'draft') {
            return afterRetry;
          }
        }
        throw retryErr;
      }
    }
    throw err;
  }
}

export async function cancelVoucherIdempotent(api, collection, record, organizationId, cancelReason) {
  if (!record) return record;
  const status = String(record?.status || '').toLowerCase();
  if (status === 'cancelled' || !CANCELLABLE_VOUCHER_STATUSES.has(status)) {
    return record;
  }
  try {
    return await api('latticeVoucher:cancel', {
      method: 'POST',
      values: {
        collection,
        id: record.id,
        expectedVersion: record.version,
        cancelReason,
      },
    });
  } catch (err) {
    if (!isVoucherConflictError(err, ['VOUCHER_CANCEL_INVALID_STATE'])) {
      throw err;
    }
    const fresh = await refetchVoucherRecord(api, collection, organizationId, record);
    if (!fresh) throw err;
    const freshStatus = String(fresh.status || '').toLowerCase();
    if (freshStatus === 'cancelled') {
      return fresh;
    }
    if (CANCELLABLE_VOUCHER_STATUSES.has(freshStatus) && (fresh.version !== record.version || freshStatus !== status)) {
      try {
        return await api('latticeVoucher:cancel', {
          method: 'POST',
          values: {
            collection,
            id: fresh.id ?? record.id,
            expectedVersion: fresh.version,
            cancelReason,
          },
        });
      } catch (retryErr) {
        if (isVoucherConflictError(retryErr, ['VOUCHER_CANCEL_INVALID_STATE'])) {
          const afterRetry = await refetchVoucherRecord(api, collection, organizationId, fresh);
          if (afterRetry && String(afterRetry.status || '').toLowerCase() === 'cancelled') {
            return afterRetry;
          }
        }
        throw retryErr;
      }
    }
    throw err;
  }
}

// ── 1. Organization, Departments & All 7 Role Accounts ─────────────────────

async function ensureOrganization(api, organizationId) {
  const orgName = organizationId === DEFAULT_ORG ? DEFAULT_ORG_NAME : `Mekong MedCold (${organizationId})`;
  const filter = encodeURIComponent(JSON.stringify({ organizationId }));
  const existing = unwrapList(await api(`latticeOrganizations:list?filter=${filter}&pageSize=5`))[0] || null;
  if (!existing) {
    const created = await api('latticeOrganizations:create', {
      method: 'POST',
      values: {
        organizationId,
        name: orgName,
        region: 'VN',
        status: 'active',
        active: true,
        metadataJson: {
          industry: 'medical-cold-chain',
          standard: 'WHO-GSP-GDP',
          showcaseVersion: '0.5.0',
        },
      },
    });
    return { created: true, organizationId, name: created?.name || orgName, id: created?.id ?? null };
  }
  if (existing.name !== orgName || existing.active !== true || existing.status !== 'active') {
    await api(`latticeOrganizations:update?filterByTk=${existing.id}`, {
      method: 'POST',
      values: { name: orgName, status: 'active', active: true },
    });
    return { created: false, updated: true, organizationId, name: orgName, id: existing.id };
  }
  return { created: false, updated: false, organizationId, name: existing.name, id: existing.id };
}

async function ensureDepartments(api, organizationId) {
  const specs = [
    { code: 'KHO-LANH-CT', name: 'Kho Lạnh Trung Tâm Cần Thơ' },
    { code: 'DIEU-PHOI-HCM', name: 'Điều phối & Vận tải TP.HCM' },
    { code: 'BAO-TRI-DN', name: 'Kỹ thuật & Bảo trì Đà Nẵng' },
    { code: 'BAN-GIAM-DOC', name: 'Ban Giám đốc & Đảm bảo Chất lượng QA' },
  ];
  const byCode = {};
  let created = 0;
  let reused = 0;
  for (const spec of specs) {
    let dept = await findByCode(api, 'latticeDepartments', organizationId, spec.code);
    if (!dept) {
      dept = await api('latticeDepartments:create', {
        method: 'POST',
        values: { ...spec, organizationId, active: true },
      });
      created += 1;
    } else {
      reused += 1;
    }
    byCode[spec.code] = dept;
  }
  return { byCode, created, reused };
}

async function ensureRoleAccountsAndEmployees(api, organizationId, deptsByCode, { adminEmail, demoPassword }) {
  const accountSpecs = [
    {
      key: 'admin',
      isRootAccount: true,
      email: adminEmail,
      username: null,
      role: 'root',
      empCode: 'MMC-ADMIN-01',
      empName: 'Quản trị Hệ thống Mekong MedCold',
      deptCode: 'BAN-GIAM-DOC',
    },
    {
      key: 'director',
      email: 'director@latticedx.local',
      username: 'director',
      role: 'ldx_director',
      empCode: 'MMC-DIR-01',
      empName: 'Nguyễn Minh Quân (Giám đốc Điều hành)',
      deptCode: 'BAN-GIAM-DOC',
    },
    {
      key: 'manager',
      email: 'manager@latticedx.local',
      username: 'manager',
      role: 'ldx_manager',
      empCode: 'MMC-MGR-01',
      empName: 'Trần Thu Hà (Quản lý Chất lượng QA)',
      deptCode: 'BAN-GIAM-DOC',
    },
    {
      key: 'employee',
      email: 'employee@latticedx.local',
      username: 'employee',
      role: 'ldx_employee',
      empCode: 'MMC-EMP-01',
      empName: 'Lê Hoàng Nam (Chuyên viên Vận hành)',
      deptCode: 'DIEU-PHOI-HCM',
    },
    {
      key: 'warehouse',
      email: 'warehouse@latticedx.local',
      username: 'warehouse',
      role: 'ldx_warehouse',
      empCode: 'MMC-WH-01',
      empName: 'Phạm Văn Tùng (Thủ kho Lạnh Cần Thơ)',
      deptCode: 'KHO-LANH-CT',
    },
    {
      key: 'dispatcher',
      email: 'dispatcher@latticedx.local',
      username: 'dispatcher',
      role: 'ldx_dispatcher',
      empCode: 'MMC-DSP-01',
      empName: 'Võ Thị Mai (Điều phối Vận tải HCM)',
      deptCode: 'DIEU-PHOI-HCM',
    },
    {
      key: 'driver',
      email: 'driver@latticedx.local',
      username: 'driver',
      role: 'ldx_driver',
      empCode: 'MMC-DRV-01',
      empName: 'Huỳnh Quốc Bảo (Tài xế Xe lạnh 65C-102.88)',
      deptCode: 'DIEU-PHOI-HCM',
    },
  ];

  const crew = {};
  let usersCreated = 0;
  let passwordsReset = 0;
  let employeesCreated = 0;

  for (const spec of accountSpecs) {
    let user = unwrapList(
      await api(`users:list?filter=${encodeURIComponent(JSON.stringify({ email: spec.email }))}&appends[]=roles&pageSize=5`),
    )[0] || null;
    if (!user && spec.username) {
      user = unwrapList(
        await api(`users:list?filter=${encodeURIComponent(JSON.stringify({ username: spec.username }))}&appends[]=roles&pageSize=5`),
      )[0] || null;
    }

    if (!user && !spec.isRootAccount) {
      user = await api('users:create', {
        method: 'POST',
        values: {
          username: spec.username,
          email: spec.email,
          nickname: spec.empName,
          password: demoPassword,
          roles: [spec.role],
        },
      });
      usersCreated += 1;
    } else if (user && !spec.isRootAccount) {
      const existingRoles = Array.isArray(user.roles) ? user.roles.map((r) => r?.name).filter(Boolean) : [];
      if (!existingRoles.includes(spec.role)) {
        await api(`roles/${spec.role}/users:add`, {
          method: 'POST',
          values: { tk: [user.id] },
        }).catch(async () => {
          await api(`users:update?filterByTk=${user.id}`, {
            method: 'POST',
            values: { roles: [...new Set([...existingRoles, spec.role])] },
          });
        });
      }

      if (typeof api.probeSignIn === 'function') {
        const canSignIn = await api.probeSignIn({
          account: spec.email,
          email: spec.email,
          password: demoPassword,
        });
        if (!canSignIn) {
          await api(`users:update?filterByTk=${user.id}`, {
            method: 'POST',
            values: {
              password: demoPassword,
              ...(user.email ? {} : { email: spec.email }),
            },
          });
          const verifiedAfterReset = await api.probeSignIn({
            account: spec.email,
            email: spec.email,
            password: demoPassword,
          });
          assert.ok(verifiedAfterReset, `Password reset failed verification via auth:signIn for ${spec.email}`);
          passwordsReset += 1;
        }
      }
    }

    assert.ok(user?.id, `User account missing for ${spec.email}`);
    const deptId = deptsByCode[spec.deptCode]?.id ?? null;

    // Look up by unique userId first so we never collide with uidx on userId
    let emp = unwrapList(
      await api(`latticeEmployees:list?filter=${encodeURIComponent(JSON.stringify({ userId: user.id }))}&pageSize=5`),
    )[0] || null;

    if (!emp) {
      emp = await findByCode(api, 'latticeEmployees', organizationId, spec.empCode);
      if (emp && !emp.userId) {
        emp = await api(`latticeEmployees:update?filterByTk=${emp.id}`, {
          method: 'POST',
          values: {
            userId: user.id,
            email: spec.email,
            name: spec.empName,
            active: true,
            ...(deptId ? { departmentId: deptId } : {}),
          },
        });
      } else if (!emp) {
        emp = await api('latticeEmployees:create', {
          method: 'POST',
          values: {
            code: spec.empCode,
            name: spec.empName,
            email: spec.email,
            organizationId,
            userId: user.id,
            active: true,
            ...(deptId ? { departmentId: deptId } : {}),
          },
        });
        employeesCreated += 1;
      }
    } else if (emp.organizationId === organizationId && (emp.active !== true || (deptId && !emp.departmentId))) {
      emp = await api(`latticeEmployees:update?filterByTk=${emp.id}`, {
        method: 'POST',
        values: {
          active: true,
          ...(deptId && !emp.departmentId ? { departmentId: deptId } : {}),
        },
      });
    }

    crew[spec.key] = {
      key: spec.key,
      role: spec.role,
      email: spec.email,
      username: user.username || spec.username || spec.key,
      userId: Number(user.id),
      employeeId: emp?.id != null ? Number(emp.id) : null,
      employeeCode: emp?.code || spec.empCode,
      employeeOrgId: emp?.organizationId || organizationId,
      departmentId: emp?.departmentId ?? deptId,
    };
  }

  return { crew, usersCreated, passwordsReset, employeesCreated };
}

// ── 2. Business Packs Prerequisite ─────────────────────────────────────────

async function ensureBusinessPacks(api, organizationId) {
  const packs = unwrapList(
    await api(`dxosBuilder:listBusinessPacks?organizationId=${encodeURIComponent(organizationId)}`),
  );
  const domains = unwrapList(await api('dxosBuilder:listDomains'));

  const ensurePack = async (packKey, expectedCollection, expectedPortalPath) => {
    const packRow = packs.find((p) => p?.packKey === packKey);
    const domainRow = domains.find((d) => d?.collectionName === expectedCollection);
    const hasPortal = Boolean(
      domainRow && Array.isArray(domainRow.portalPages) && domainRow.portalPages.some((p) => p?.path === expectedPortalPath),
    );
    if (packRow?.installed === true && hasPortal) {
      return { packKey, installedNow: false, alreadyInstalled: true, collectionName: expectedCollection };
    }
    const res = await api('dxosBuilder:installBusinessPack', {
      method: 'POST',
      values: { organizationId, packKey },
    });
    if (res?.installed !== true || res?.domain?.collectionName !== expectedCollection) {
      throw new Error(`dxosBuilder:installBusinessPack(${packKey}) failed or returned incomplete state`);
    }
    return { packKey, installedNow: true, alreadyInstalled: false, collectionName: expectedCollection };
  };

  const cmms = await ensurePack('cmms-maintenance', 'latticeCustomWorkOrders', '/p/cmms');
  const settlement = await ensurePack('coldchain-partner-settlement', 'latticeCustomPartnerClaims', '/p/partner-claims');
  return { cmms, settlement };
}

// ── 3. Locations, Assets, Digital Twin Shadows, Telemetry & IoT ────────────

async function ingestSeriesIdempotent(api, organizationId, assetId, seriesC) {
  const assetEntityId = `urn:ngsi-ld:Asset:${organizationId}:native:${assetId}`;
  const existing = await api(
    `dxosBlocks:telemetrySeries?organizationId=${encodeURIComponent(organizationId)}&assetEntityId=${encodeURIComponent(assetEntityId)}&attribute=temperature&windowHours=24&limit=100`,
  ).catch(() => ({ points: [] }));
  const existingPoints = Array.isArray(existing?.points) ? existing.points : [];
  if (existingPoints.length >= seriesC.length) {
    return { assetId, assetEntityId, ingested: 0, skipped: seriesC.length };
  }

  const existingTimestamps = existingPoints
    .map((p) => Date.parse(String(p?.timestamp || p?.observedAt || '')))
    .filter((ts) => Number.isFinite(ts));

  const nowMs = Date.now();
  const intervalMs = 60 * 60 * 1000;
  let ingested = 0;
  let skipped = 0;

  for (let i = 0; i < seriesC.length; i += 1) {
    const slotMs = nowMs - (seriesC.length - 1 - i) * intervalMs;
    if (existingTimestamps.some((ts) => Math.abs(ts - slotMs) <= 25 * 60 * 1000)) {
      skipped += 1;
      continue;
    }
    const numericValue = seriesC[i];
    await api('dxosBlocks:telemetryIngest', {
      method: 'POST',
      values: {
        organizationId,
        assetId,
        assetEntityId,
        metricName: 'temperature',
        numericValue,
        unit: 'Cel',
        quality: numericValue > 8.0 ? 'suspect' : 'good',
        sourceProtocol: 'mqtt-showcase-v050',
        observedAt: new Date(slotMs).toISOString(),
      },
    });
    ingested += 1;
  }

  return { assetId, assetEntityId, ingested, skipped };
}

async function ensureTwinShadowIdempotent(api, organizationId, assetId, desiredPatch) {
  if (!assetId) return { seeded: false };
  const current = await api(
    `dxosBlocks:twinShadow?organizationId=${encodeURIComponent(organizationId)}&assetId=${encodeURIComponent(assetId)}`,
  ).catch(() => ({ shadow: null }));
  const currentTarget = current?.shadow?.desiredJson?.targetTempC;
  if (currentTarget !== undefined && currentTarget !== null) {
    return { seeded: false, assetId, targetTempC: currentTarget };
  }
  const res = await api('dxosBlocks:twinSetDesired', {
    method: 'POST',
    values: { organizationId, assetId, desiredPatch },
  });
  return { seeded: true, assetId, targetTempC: desiredPatch.targetTempC, gatedByHitl: Boolean(res?.gatedByHitl) };
}

async function ensureLocationsAssetsAndTelemetry(api, organizationId, deptsByCode, crew) {
  const locSpecs = [
    {
      code: 'LOC-CT-COLD-01',
      name: 'Kho lạnh Cần Thơ (KCN Trà Nóc II)',
      kind: 'warehouse',
      address: 'Lô B4 KCN Trà Nóc II, Quận Bình Thủy, Cần Thơ',
      departmentId: deptsByCode['KHO-LANH-CT']?.id ?? null,
    },
    {
      code: 'LOC-HCM-HUB-02',
      name: 'Trung tâm Phân phối Lạnh TP.HCM (Thủ Đức)',
      kind: 'depot',
      address: 'Khu Công Nghệ Cao, TP. Thủ Đức, TP.HCM',
      departmentId: deptsByCode['DIEU-PHOI-HCM']?.id ?? null,
    },
    {
      code: 'LOC-DN-HUB-03',
      name: 'Trạm Trung chuyển Lạnh Đà Nẵng (Hòa Khánh)',
      kind: 'hub',
      address: 'KCN Hòa Khánh, Quận Liên Chiểu, Đà Nẵng',
      departmentId: deptsByCode['BAO-TRI-DN']?.id ?? null,
    },
  ];

  const locationsByCode = {};
  for (const spec of locSpecs) {
    let row = await findByCode(api, 'latticeLocations', organizationId, spec.code);
    if (!row) {
      row = await api('latticeLocations:create', {
        method: 'POST',
        values: {
          code: spec.code,
          name: spec.name,
          kind: spec.kind,
          address: spec.address,
          organizationId,
          active: true,
          ...(spec.departmentId ? { departmentId: spec.departmentId } : {}),
        },
      });
    }
    locationsByCode[spec.code] = row;
  }

  const assetSpecs = [
    {
      code: 'COLD-CHILLER-CT-01',
      name: 'Kho lạnh Cần Thơ — Kho Vắc-xin 01',
      kind: 'cold-chiller',
      status: 'active',
      locationId: locationsByCode['LOC-CT-COLD-01']?.id ?? null,
      departmentId: deptsByCode['KHO-LANH-CT']?.id ?? null,
      custodianId: crew.warehouse?.employeeId ?? null,
      series: CHILLER_TELEMETRY_SERIES_C,
      twinDesired: { targetTempC: 4.0, fanMode: 'eco', doorLock: 'locked' },
    },
    {
      code: 'REEFER-TRUCK-HCM-02',
      name: 'Xe tải lạnh 65C-102.88 (Tuyến Cần Thơ - TP.HCM)',
      kind: 'reefer-truck',
      status: 'active',
      locationId: locationsByCode['LOC-HCM-HUB-02']?.id ?? null,
      departmentId: deptsByCode['DIEU-PHOI-HCM']?.id ?? null,
      custodianId: crew.driver?.employeeId ?? null,
      series: REEFER_TELEMETRY_SERIES_C,
      twinDesired: { targetTempC: 3.5, fanMode: 'auto', doorLock: 'locked' },
    },
    {
      code: 'COLD-HUB-DN-03',
      name: 'Buồng lạnh Đà Nẵng — Trạm Miền Trung',
      kind: 'cold-hub',
      status: 'active',
      locationId: locationsByCode['LOC-DN-HUB-03']?.id ?? null,
      departmentId: deptsByCode['BAO-TRI-DN']?.id ?? null,
      custodianId: crew.manager?.employeeId ?? null,
      series: DANANG_TELEMETRY_SERIES_C,
      twinDesired: { targetTempC: 4.0, fanMode: 'low', doorLock: 'locked' },
    },
    {
      code: 'CHILLER-01',
      name: 'Chiller-01 (Cụm Máy nén Kho lạnh Cần Thơ)',
      kind: 'cold-chiller',
      status: 'active',
      locationId: locationsByCode['LOC-CT-COLD-01']?.id ?? null,
      departmentId: deptsByCode['BAO-TRI-DN']?.id ?? null,
      custodianId: crew.warehouse?.employeeId ?? null,
      series: CHILLER01_TELEMETRY_SERIES_C,
      twinDesired: { targetTempC: 4.0, fanMode: 'high', doorLock: 'locked' },
    },
  ];

  const assetsByCode = {};
  const telemetrySummaries = [];
  const twinSummaries = [];

  for (const spec of assetSpecs) {
    let asset = await findByCode(api, 'latticeAssets', organizationId, spec.code);
    if (!asset) {
      asset = await api('latticeAssets:create', {
        method: 'POST',
        values: {
          code: spec.code,
          name: spec.name,
          kind: spec.kind,
          status: spec.status,
          organizationId,
          active: true,
          ...(spec.locationId ? { locationId: spec.locationId } : {}),
          ...(spec.departmentId ? { departmentId: spec.departmentId } : {}),
          ...(spec.custodianId ? { custodianId: spec.custodianId } : {}),
        },
      });
    }
    assetsByCode[spec.code] = asset;
    if (asset?.id) {
      telemetrySummaries.push(await ingestSeriesIdempotent(api, organizationId, asset.id, spec.series));
      twinSummaries.push(await ensureTwinShadowIdempotent(api, organizationId, asset.id, spec.twinDesired));
    }
  }

  // Ensure MQTT sensor device for Xe tải lạnh 65C-102.88
  const deviceKey = 'cold-truck-ct-01';
  const existingDevs = unwrapList(
    await api(`dxosBroker:listDevices?organizationId=${encodeURIComponent(organizationId)}&limit=100`).catch(() => []),
  );
  let mqttDevice = existingDevs.find((d) => d?.deviceKey === deviceKey) || null;
  if (!mqttDevice) {
    const linkedAsset = assetsByCode['REEFER-TRUCK-HCM-02'] || assetsByCode['COLD-CHILLER-CT-01'];
    const prov = await api('dxosBroker:provisionDevice', {
      method: 'POST',
      values: {
        organizationId,
        deviceKey,
        name: 'Cảm biến Nhiệt độ Xe tải lạnh 65C-102.88',
        ...(linkedAsset?.id ? { assetId: linkedAsset.id } : {}),
      },
    });
    mqttDevice = prov?.device || { deviceKey };
  }

  // Ensure incident threshold rule on COLD-CHILLER-CT-01
  const chillerAsset = assetsByCode['COLD-CHILLER-CT-01'];
  if (chillerAsset?.id) {
    const ruleCode = 'RULE-MMC-TEMP-01';
    const existingRule = await findByCode(api, 'latticeIncidentRules', organizationId, ruleCode);
    if (!existingRule) {
      await api('latticeIncidentRules:create', {
        method: 'POST',
        values: {
          code: ruleCode,
          name: 'Cảnh báo Vượt ngưỡng Nhiệt độ Kho lạnh > 8°C',
          organizationId,
          assetId: chillerAsset.id,
          assetEntityId: `urn:ngsi-ld:Asset:${organizationId}:native:${chillerAsset.id}`,
          attribute: 'temperature',
          operator: 'gt',
          threshold: '8',
          unit: 'Cel',
          severity: 'critical',
          handlerId: String(crew.manager?.employeeId || crew.warehouse?.employeeId || 'ldx_manager'),
          active: true,
        },
      });
    }
  }

  return {
    locationsByCode,
    assetsByCode,
    telemetrySummaries,
    twinSummaries,
    mqttDeviceKey: mqttDevice?.deviceKey || deviceKey,
  };
}

// ── 4. WMS Stock Lots, Orders (All 5 States), Order Lines, ePOD & PKI ──────

async function ensureWmsOrdersLotsAndEpod(api, organizationId, deptsByCode, crew, assetsByCode) {
  const chillerAsset = assetsByCode['COLD-CHILLER-CT-01'];
  const chillerUrn = chillerAsset?.id ? `urn:ngsi-ld:Asset:${organizationId}:native:${chillerAsset.id}` : null;
  const ctLocId = null;

  // 4.1 Stock lots including LOT-V100-MKT-HOLD
  const existingLots = unwrapList(
    await api(`dxosWms:lots?organizationId=${encodeURIComponent(organizationId)}`),
  );
  const lotsByCode = new Map(existingLots.map((l) => [l.lotCode, l]));
  const dayMs = 86_400_000;

  const lotSpecs = [
    {
      lotCode: 'LOT-V100-FEFO-A',
      sku: 'SKU-VAX-MKT-28',
      productName: 'Vắc-xin Phối hợp 2-8°C (Lô FEFO Ưu tiên A)',
      warehouseCode: 'LOC-CT-COLD-01',
      ...(chillerUrn ? { assetEntityId: chillerUrn } : {}),
      qtyOnHand: 80,
      expiryDate: new Date(Date.now() + 45 * dayMs).toISOString(),
      targetTempMinC: 2,
      targetTempMaxC: 8,
    },
    {
      lotCode: 'LOT-V100-FEFO-B',
      sku: 'SKU-VAX-MKT-28',
      productName: 'Vắc-xin Phối hợp 2-8°C (Lô Dự trữ B)',
      warehouseCode: 'LOC-CT-COLD-01',
      ...(chillerUrn ? { assetEntityId: chillerUrn } : {}),
      qtyOnHand: 120,
      expiryDate: new Date(Date.now() + 180 * dayMs).toISOString(),
      targetTempMinC: 2,
      targetTempMaxC: 8,
    },
    {
      lotCode: 'LOT-V100-BIO-A',
      sku: 'SKU-BIO-CRYO-15',
      productName: 'Sinh phẩm Huyết thanh Kháng độc 2-8°C',
      warehouseCode: 'LOC-HCM-HUB-02',
      qtyOnHand: 60,
      expiryDate: new Date(Date.now() + 90 * dayMs).toISOString(),
      targetTempMinC: 2,
      targetTempMaxC: 8,
    },
    {
      lotCode: 'LOT-V100-MKT-HOLD',
      sku: 'SKU-VAX-MKT-28',
      productName: 'Vắc-xin Phối hợp 2-8°C (Lô Cách ly MKT >8°C)',
      warehouseCode: 'LOC-CT-COLD-01',
      ...(chillerUrn ? { assetEntityId: chillerUrn } : {}),
      qtyOnHand: 15,
      expiryDate: new Date(Date.now() + 120 * dayMs).toISOString(),
      targetTempMinC: 2,
      targetTempMaxC: 8,
    },
  ];

  for (const spec of lotSpecs) {
    if (!lotsByCode.has(spec.lotCode)) {
      const received = await api('dxosWms:receiveStock', {
        method: 'POST',
        values: { organizationId, ...spec, ...(ctLocId ? { warehouseLocationId: ctLocId } : {}) },
      });
      lotsByCode.set(spec.lotCode, received?.lot || spec);
    }
  }

  const holdLot = lotsByCode.get('LOT-V100-MKT-HOLD');
  if (holdLot && holdLot.status !== 'hold_mkt') {
    await api('dxosWms:holdLotByMkt', {
      method: 'POST',
      values: {
        organizationId,
        lotCode: 'LOT-V100-MKT-HOLD',
        samplesC: [9.4, 10.2, 11.1],
        maxAllowedC: 8,
        reason: 'Nhiệt độ Chiller-01 vượt ngưỡng 8°C (MKT quarantine Mekong MedCold v0.5.0)',
      },
    });
    const refreshedLots = unwrapList(await api(`dxosWms:lots?organizationId=${encodeURIComponent(organizationId)}`));
    const updatedHold = refreshedLots.find((l) => l.lotCode === 'LOT-V100-MKT-HOLD');
    if (updatedHold) lotsByCode.set('LOT-V100-MKT-HOLD', updatedHold);
  }

  // 4.2 Orders spanning draft, submitted, approved, in_transit, completed
  const orderSpecs = [
    {
      code: 'ORD-MMC-DRAFT-01',
      name: 'Đơn Vắc-xin Dự thảo Cần Thơ -> Vĩnh Long',
      status: 'draft',
      customer: 'Trung tâm Y tế TP. Vĩnh Long',
      origin: 'Kho lạnh Cần Thơ',
      destination: 'TTYT TP. Vĩnh Long',
      quantity: 20,
      category: 'cold-chain',
      requesterId: crew.employee.employeeId,
      assigneeId: crew.employee.employeeId,
      departmentId: deptsByCode['DIEU-PHOI-HCM']?.id ?? null,
      description: 'Đơn hàng nháp chờ kiểm tra định mức bảo quản 2-8°C.',
      lines: [
        { lineNo: 1, sku: 'SKU-VAX-MKT-28', productName: 'Vắc-xin Phối hợp 2-8°C (MKT Chuẩn)', requestedQty: 20, targetTempMinC: 2, targetTempMaxC: 8 },
      ],
    },
    {
      code: 'ORD-MMC-SUBMITTED-01',
      name: 'Đơn Vắc-xin Trình duyệt Cần Thơ -> CDC Cần Thơ',
      status: 'submitted',
      customer: 'CDC Thành phố Cần Thơ',
      origin: 'Kho lạnh Cần Thơ',
      destination: 'CDC TP. Cần Thơ',
      quantity: 25,
      category: 'cold-chain',
      requesterId: crew.employee.employeeId,
      assigneeId: crew.manager.employeeId,
      departmentId: deptsByCode['DIEU-PHOI-HCM']?.id ?? null,
      submittedBy: 'employee',
      description: 'Đơn trình Quản lý QA phê duyệt xuất kho chuỗi lạnh.',
      lines: [
        { lineNo: 1, sku: 'SKU-BIO-CRYO-15', productName: 'Sinh phẩm Huyết thanh Kháng độc 2-8°C', requestedQty: 25, targetTempMinC: 2, targetTempMaxC: 8 },
      ],
    },
    {
      code: 'ORD-MMC-APPROVED-01',
      name: 'Đơn Vắc-xin Đã duyệt Cần Thơ -> BV Nhi Đồng TP.HCM',
      status: 'approved',
      customer: 'Bệnh viện Nhi Đồng 1 TP.HCM',
      origin: 'Kho lạnh Cần Thơ',
      destination: 'Trung tâm Phân phối Lạnh TP.HCM',
      quantity: 30,
      category: 'cold-chain',
      requesterId: crew.employee.employeeId,
      assigneeId: crew.warehouse.employeeId,
      departmentId: deptsByCode['KHO-LANH-CT']?.id ?? null,
      submittedBy: 'employee',
      decisionReason: 'Đã duyệt xuất kho FEFO; giao Thủ kho soạn hàng.',
      allocateFefo: true,
      lines: [
        { lineNo: 1, sku: 'SKU-VAX-MKT-28', productName: 'Vắc-xin Phối hợp 2-8°C (MKT Chuẩn)', requestedQty: 30, targetTempMinC: 2, targetTempMaxC: 8 },
      ],
    },
    {
      code: 'ORD-MMC-TRANSIT-01',
      name: 'Đơn Đang vận chuyển TP.HCM -> Đà Nẵng (65C-102.88)',
      status: 'in_transit',
      customer: 'Bệnh viện Ung Bướu Đà Nẵng',
      origin: 'Trung tâm Phân phối Lạnh TP.HCM',
      destination: 'Trạm Trung chuyển Lạnh Đà Nẵng',
      quantity: 20,
      category: 'cold-chain',
      requesterId: crew.dispatcher.employeeId,
      assigneeId: crew.driver.employeeId,
      departmentId: deptsByCode['DIEU-PHOI-HCM']?.id ?? null,
      submittedBy: 'dispatcher',
      decisionReason: 'Xe tải lạnh 65C-102.88 đang vận chuyển tuyến HCM -> Đà Nẵng.',
      lines: [
        { lineNo: 1, sku: 'SKU-BIO-CRYO-15', productName: 'Sinh phẩm Huyết thanh Kháng độc 2-8°C', requestedQty: 20, targetTempMinC: 2, targetTempMaxC: 8 },
      ],
    },
    {
      code: 'ORD-MMC-COMPLETED-01',
      name: 'Đơn Vắc-xin Hoàn tất ePOD + PKI (Cần Thơ -> TP.HCM)',
      status: 'approved',
      customer: 'Hệ thống Tiêm chủng Mekong MedCold',
      origin: 'Kho lạnh Cần Thơ',
      destination: 'Trung tâm Phân phối Lạnh TP.HCM',
      quantity: 40,
      category: 'cold-chain',
      requesterId: crew.employee.employeeId,
      assigneeId: crew.driver.employeeId,
      departmentId: deptsByCode['KHO-LANH-CT']?.id ?? null,
      submittedBy: 'employee',
      decisionReason: 'Đơn chuẩn mực có FEFO, ePOD và sổ cái Ed25519.',
      allocateFefo: true,
      captureEpod: true,
      lines: [
        { lineNo: 1, sku: 'SKU-VAX-MKT-28', productName: 'Vắc-xin Phối hợp 2-8°C (MKT Chuẩn)', requestedQty: 25, targetTempMinC: 2, targetTempMaxC: 8 },
        { lineNo: 2, sku: 'SKU-BIO-CRYO-15', productName: 'Sinh phẩm Huyết thanh Kháng độc 2-8°C', requestedQty: 15, targetTempMinC: 2, targetTempMaxC: 8 },
      ],
    },
  ];

  const ordersByCode = {};
  for (const spec of orderSpecs) {
    let order = await findByCode(api, 'latticeOrders', organizationId, spec.code);
    if (!order) {
      order = await api('latticeOrders:create', {
        method: 'POST',
        values: {
          code: spec.code,
          name: spec.name,
          organizationId,
          status: spec.status,
          customer: spec.customer,
          origin: spec.origin,
          destination: spec.destination,
          quantity: spec.quantity,
          category: spec.category,
          description: spec.description || spec.name,
          active: true,
          ...(spec.requesterId ? { requesterId: spec.requesterId } : {}),
          ...(spec.assigneeId ? { assigneeId: spec.assigneeId } : {}),
          ...(spec.departmentId ? { departmentId: spec.departmentId } : {}),
          ...(spec.submittedBy ? { submittedBy: spec.submittedBy, submittedAt: new Date().toISOString() } : {}),
          ...(spec.decisionReason ? { decisionReason: spec.decisionReason } : {}),
        },
      });
    }
    ordersByCode[spec.code] = order;

    const existingLines = unwrapList(
      await api(`dxosWms:orderLines?organizationId=${encodeURIComponent(organizationId)}&orderCode=${encodeURIComponent(spec.code)}`).catch(() => []),
    );
    const linesByNo = new Map(existingLines.map((l) => [Number(l.lineNo), l]));

    for (const line of spec.lines) {
      if (!linesByNo.has(line.lineNo)) {
        const saved = await api('dxosWms:saveOrderLine', {
          method: 'POST',
          values: {
            organizationId,
            orderId: order.id,
            orderCode: order.code,
            ...line,
          },
        });
        linesByNo.set(line.lineNo, saved?.orderLine || line);
      }
      if (spec.allocateFefo) {
        const curLine = linesByNo.get(line.lineNo);
        const curAlloc = Number(curLine?.allocatedQty || 0);
        if (curAlloc < line.requestedQty) {
          await api('dxosWms:allocateFefo', {
            method: 'POST',
            values: {
              organizationId,
              sku: line.sku,
              quantity: line.requestedQty - curAlloc,
              orderId: order.id,
              orderCode: order.code,
              lineNo: line.lineNo,
              minTempC: line.targetTempMinC,
              maxTempC: line.targetTempMaxC,
            },
          });
        }
      }
    }
  }

  // 4.3 Signed ePOD + Ed25519 PKI ledger proof + printVoucher + publicTrack verification
  const completedOrder = ordersByCode['ORD-MMC-COMPLETED-01'];
  const existingEpod = unwrapList(
    await api(`latticeEpodRecords:list?filter=${encodeURIComponent(JSON.stringify({ organizationId, orderCode: completedOrder.code }))}&pageSize=5`).catch(() => []),
  )[0] || null;

  let epodRecord = existingEpod;
  let epodToken = null;
  let epodCapturedNow = false;

  if (!epodRecord) {
    const captured = await api('dxosWms:epodCapture', {
      method: 'POST',
      values: {
        organizationId,
        orderId: completedOrder.id,
        orderCode: completedOrder.code,
        recipientName: 'BS. Trần Minh Tâm — TTYT Mekong MedCold',
        recipientPhone: '0908123456',
        deliveredQty: 40,
        gpsLat: 10.7769,
        gpsLng: 106.7009,
        gpsAccuracyM: 8.5,
        signatureDataUrl: SAMPLE_EPOD_SIGNATURE_DATA_URL,
        tempSummary: { mktCelsius: 3.4, inRange: true },
        notes: 'Đã bàn giao nguyên seal đạt chuẩn GSP 2-8°C tại TP.HCM.',
      },
    });
    epodRecord = captured?.epod || null;
    epodToken = captured?.trackingToken || null;
    epodCapturedNow = true;
    ordersByCode['ORD-MMC-COMPLETED-01'] = await findByCode(api, 'latticeOrders', organizationId, 'ORD-MMC-COMPLETED-01') || completedOrder;
  }

  // Sign the completed order on Ed25519 PKI ledger idempotently
  const existingOrderLedger = unwrapList(
    await api(`dxosLedger:entries?organizationId=${encodeURIComponent(organizationId)}&targetCollection=latticeOrders&targetRecordId=${encodeURIComponent(String(completedOrder.id))}&pageSize=5`).catch(() => []),
  );
  let signRes = null;
  if (existingOrderLedger.length === 0) {
    signRes = await api('dxosLedger:signDocument', {
      method: 'POST',
      values: {
        organizationId,
        targetCollection: 'latticeOrders',
        targetRecordId: Number(completedOrder.id),
        reason: 'Niêm phong chứng từ vận đơn Vắc-xin Cold-Chain Mekong MedCold v0.5.0',
      },
    });
  }

  // Verify printVoucher & /v/track/<code> + verifyTrackSignature
  const voucher = await api(
    `dxosWms:printVoucher?organizationId=${encodeURIComponent(organizationId)}&documentType=epod&orderCode=${encodeURIComponent(completedOrder.code)}`,
  );
  assert.ok(voucher?.html && voucher?.qrVerificationHash && voucher?.ledgerSeq != null, 'dxosWms:printVoucher must return valid HTML + PKI proof');

  const trackCode = epodRecord?.trackingCode || completedOrder.code;
  const verifySig = await api(
    `dxosWms:verifyTrackSignature?trackingCode=${encodeURIComponent(trackCode)}&verify=${encodeURIComponent(String(voucher.qrVerificationHash).slice(0, 24))}`,
  );
  assert.equal(verifySig?.verified, true, 'dxosWms:verifyTrackSignature must verify true');

  let publicTrackVerified = false;
  if (epodToken && epodRecord?.trackingCode) {
    const tracked = await api(
      `dxosWms:publicTrack?trackingCode=${encodeURIComponent(epodRecord.trackingCode)}&token=${encodeURIComponent(epodToken)}`,
    );
    publicTrackVerified = Boolean(tracked?.epod?.epodUid || tracked?.trackingCode);
  }

  return {
    lots: [...lotsByCode.keys()],
    holdLotId: lotsByCode.get('LOT-V100-MKT-HOLD')?.id ?? null,
    orders: Object.fromEntries(Object.entries(ordersByCode).map(([k, v]) => [k, { id: v?.id, status: v?.status }])),
    epod: {
      epodCapturedNow,
      epodUid: epodRecord?.epodUid || null,
      trackingCode: epodRecord?.trackingCode || null,
      ledgerSeq: voucher.ledgerSeq ?? null,
      keyId: voucher.keyId ?? null,
      qrTrackPath: voucher.qrTrackPath || null,
      verifyTrackSignatureOk: Boolean(verifySig?.verified),
      publicTrackTokenVerified: publicTrackVerified,
      orderSignedNow: Boolean(signRes?.signed),
    },
  };
}

// ── 5. Procurement, Incidents, CMMS, Partner Claims & Data Lineage ─────────

async function ensureProcurementIncidentsCmmsAndLineage(api, organizationId, deptsByCode, crew, assetsByCode, wmsSummary, paraDocsByCode) {
  const empReqId = crew.employee.employeeId;
  const mgrId = crew.manager.employeeId;
  const whId = crew.warehouse.employeeId;
  const drvId = crew.driver.employeeId;
  const deptMaintId = deptsByCode['BAO-TRI-DN']?.id ?? null;
  const deptKhoId = deptsByCode['KHO-LANH-CT']?.id ?? null;

  // 5.1 Procurement requests (including amendment lineage)
  const ensureRequest = async (spec) => {
    let row = await findByCode(api, 'latticeRequests', organizationId, spec.code);
    if (!row) {
      row = await api('latticeRequests:create', {
        method: 'POST',
        values: {
          organizationId,
          active: true,
          status: 'draft',
          ...spec,
        },
      });
    }
    return row;
  };

  const req1 = await ensureRequest({
    code: 'REQ-MMC-001',
    name: 'Đề xuất bổ sung 06 đầu dò nhiệt độ PT100 chuẩn GSP',
    category: 'equipment',
    description: 'Lắp đặt dự phòng cho Kho lạnh Cần Thơ và Buồng lạnh Đà Nẵng.',
    requesterId: empReqId,
    departmentId: deptKhoId,
  });

  let req2 = await ensureRequest({
    code: 'REQ-MMC-002',
    name: 'Đề xuất mua sắm Máy nén Biến tần Chiller-01 (75 triệu VND)',
    category: 'procurement',
    description: 'Thay thế cụm máy nén dự phòng công suất cao cho Kho lạnh Cần Thơ.',
    requesterId: empReqId,
    assigneeId: mgrId,
    departmentId: deptMaintId,
  });
  req2 = await submitVoucherIdempotent(api, 'latticeRequests', req2, organizationId);

  let req3 = await ensureRequest({
    code: 'REQ-MMC-003',
    name: 'Yêu cầu nâng cấp hệ thống giám sát Orion-LD (Bản gốc)',
    category: 'procurement',
    description: 'Đề xuất ban đầu trước khi hiệu chỉnh thông số cảm biến.',
    requesterId: empReqId,
    departmentId: deptMaintId,
  });
  req3 = await submitVoucherIdempotent(api, 'latticeRequests', req3, organizationId);
  req3 = await cancelVoucherIdempotent(
    api,
    'latticeRequests',
    req3,
    organizationId,
    'Điều chỉnh thông số kỹ thuật chuẩn v0.5.0',
  );
  let req3Amd1 = await findByCode(api, 'latticeRequests', organizationId, 'REQ-MMC-003-AMD1');
  if (!req3Amd1 && String(req3.status || '').toLowerCase() === 'cancelled') {
    try {
      const amd = await api('latticeVoucher:amend', {
        method: 'POST',
        values: {
          collection: 'latticeRequests',
          id: req3.id,
          patch: {
            name: 'Yêu cầu nâng cấp hệ thống giám sát Orion-LD (Bản điều chỉnh 1)',
            description: 'Cập nhật cấu hình cảnh báo 2 tầng cho Chiller-01 và Xe tải lạnh 65C-102.88.',
          },
        },
      });
      req3Amd1 = amd?.amended || amd;
    } catch (err) {
      if (isVoucherConflictError(err, ['VOUCHER_ALREADY_AMENDED'])) {
        req3Amd1 = await findByCode(api, 'latticeRequests', organizationId, 'REQ-MMC-003-AMD1');
        if (!req3Amd1) throw err;
      } else {
        throw err;
      }
    }
  }

  // Also ensure warehouse & driver have visible requests
  let reqWh = await ensureRequest({
    code: 'REQ-MMC-WH-01',
    name: 'Yêu cầu cấp thùng bảo ôn & đá gel chuẩn 2-8°C',
    category: 'equipment',
    description: 'Bổ sung 40 thùng bảo ôn chuẩn WHO-PQS cho Kho lạnh Cần Thơ.',
    requesterId: whId,
    assigneeId: mgrId,
    departmentId: deptKhoId,
  });
  reqWh = await submitVoucherIdempotent(api, 'latticeRequests', reqWh, organizationId);

  await ensureRequest({
    code: 'REQ-MMC-DRV-01',
    name: 'Đề xuất kiểm tra gioăng cửa thùng lạnh Xe 65C-102.88',
    category: 'maintenance',
    description: 'Kiểm tra độ kín cửa sau chuyến giao nhận Cần Thơ - TP.HCM.',
    requesterId: drvId,
    departmentId: deptMaintId,
  });

  // 5.2 Incident cases
  const chillerAsset = assetsByCode['COLD-CHILLER-CT-01'];
  const truckAsset = assetsByCode['REEFER-TRUCK-HCM-02'];
  const chillerUrn = `urn:ngsi-ld:Asset:${organizationId}:native:${chillerAsset.id}`;
  const truckUrn = `urn:ngsi-ld:Asset:${organizationId}:native:${truckAsset.id}`;

  let inc1 = await findByCode(api, 'latticeIncidentCases', organizationId, 'INC-MMC-001');
  if (!inc1) {
    inc1 = await api('latticeIncidentCases:create', {
      method: 'POST',
      values: {
        code: 'INC-MMC-001',
        name: 'Cảnh báo Vượt ngưỡng Nhiệt độ >8°C tại Kho lạnh Cần Thơ (9.4°C)',
        organizationId,
        runId: 'run-mmc-incident-001',
        assetId: chillerAsset.id,
        assetEntityId: chillerUrn,
        handlerId: String(mgrId || 'ldx_manager'),
        severity: 'critical',
        status: 'open',
        proposal: 'Cách ly lô LOT-V100-MKT-HOLD (hold_mkt), hạ điểm đặt Chiller-01 xuống 4.0°C và mở lệnh bảo trì WO-MMC-001.',
        firstSeenAt: new Date(Date.now() - 45 * 60_000).toISOString(),
        lastSeenAt: new Date().toISOString(),
        active: true,
      },
    });
  }

  let inc2 = await findByCode(api, 'latticeIncidentCases', organizationId, 'INC-MMC-002');
  if (!inc2) {
    inc2 = await api('latticeIncidentCases:create', {
      method: 'POST',
      values: {
        code: 'INC-MMC-002',
        name: 'Cảnh báo dao động cửa thùng lạnh Xe 65C-102.88',
        organizationId,
        runId: 'run-mmc-incident-002',
        assetId: truckAsset.id,
        assetEntityId: truckUrn,
        handlerId: String(crew.dispatcher.employeeId || mgrId || 'ldx_dispatcher'),
        severity: 'medium',
        status: 'acknowledged',
        proposal: 'Kiểm tra cảm biến cửa thùng lạnh và xác nhận hành trình qua GPS.',
        acknowledgedAt: new Date(Date.now() - 15 * 60_000).toISOString(),
        acknowledgedBy: 'dispatcher',
        firstSeenAt: new Date(Date.now() - 90 * 60_000).toISOString(),
        lastSeenAt: new Date(Date.now() - 20 * 60_000).toISOString(),
        active: true,
      },
    });
  }

  // 5.3 CMMS Work Orders (latticeCustomWorkOrders)
  let wo1 = await findByCode(api, 'latticeCustomWorkOrders', organizationId, 'WO-MMC-001', 'workOrderCode');
  if (!wo1) {
    wo1 = await api('latticeCustomWorkOrders:create', {
      method: 'POST',
      values: {
        organizationId,
        workOrderCode: 'WO-MMC-001',
        title: 'Kiểm tra máy nén Chiller-01 & cảm biến PT100 Cần Thơ',
        assetId: chillerAsset.id,
        deviceKey: 'COLD-CHILLER-CT-01',
        priority: 'critical',
        status: 'open',
        faultSummary: 'Nhiệt độ tăng lên 9.4°C ảnh hưởng lô LOT-V100-MKT-HOLD; cần kiểm tra van tiết lưu và nguồn dự phòng.',
        assignedRole: 'ldx_manager',
      },
    });
  }

  let wo2 = await findByCode(api, 'latticeCustomWorkOrders', organizationId, 'WO-MMC-002', 'workOrderCode');
  if (!wo2) {
    wo2 = await api('latticeCustomWorkOrders:create', {
      method: 'POST',
      values: {
        organizationId,
        workOrderCode: 'WO-MMC-002',
        title: 'Hiệu chuẩn đầu dò IoT Xe tải lạnh 65C-102.88',
        assetId: truckAsset.id,
        deviceKey: 'REEFER-TRUCK-HCM-02',
        priority: 'high',
        status: 'in_progress',
        faultSummary: 'Bảo trì định kỳ và kiểm tra tín hiệu telemetry 2-8°C.',
        assignedRole: 'ldx_operator',
      },
    });
  }

  // 5.4 Partner Claims (latticeCustomPartnerClaims)
  let claim1 = await findByCode(api, 'latticeCustomPartnerClaims', organizationId, 'CLM-MMC-001', 'claimCode');
  if (!claim1) {
    claim1 = await api('latticeCustomPartnerClaims:create', {
      method: 'POST',
      values: {
        organizationId,
        claimCode: 'CLM-MMC-001',
        partnerCode: 'vnpost-cold',
        partnerEmail: 'claims@vnpost-cold.example.invalid',
        lotCode: 'LOT-V100-MKT-HOLD',
        assetId: chillerAsset.id,
        sourceCollection: 'latticeIncidentCases',
        sourceRecordId: inc1.id,
        severity: 'critical',
        riskScore: 92,
        settlementTier: 'critical',
        settlementRatePct: 85,
        claimAmountVnd: 150000000,
        settlementAmountVnd: 127500000,
        status: 'open',
        settlementStatus: 'pending',
        resolutionNote: 'Hồ sơ đối soát bồi thường lô LOT-V100-MKT-HOLD theo chính sách DMN coldchain_settlement_policy_v1.',
      },
    });
  }

  // 5.5 Multi-hop Data Lineage edges linking LOT-V100-MKT-HOLD <-> Incident <-> CMMS <-> Asset <-> Partner Claim <-> P.A.R.A.
  const holdLotId = wmsSummary.holdLotId;
  const paraSopDoc = paraDocsByCode['PARA-MMC-AREA-01'] || null;
  const edgeSpecs = [
    {
      sourceCollection: 'latticeAssets',
      sourceRecordId: String(chillerAsset.id),
      targetCollection: 'latticeIncidentCases',
      targetRecordId: String(inc1.id),
      relationType: 'triggered_incident',
      metadataJson: { assetCode: 'COLD-CHILLER-CT-01', incidentCode: 'INC-MMC-001', temperatureC: 9.4 },
    },
    {
      sourceCollection: 'latticeIncidentCases',
      sourceRecordId: String(inc1.id),
      targetCollection: 'latticeCustomWorkOrders',
      targetRecordId: String(wo1.id),
      relationType: 'spawned_work_order',
      metadataJson: { incidentCode: 'INC-MMC-001', workOrderCode: 'WO-MMC-001' },
    },
    ...(holdLotId ? [
      {
        sourceCollection: 'latticeIncidentCases',
        sourceRecordId: String(inc1.id),
        targetCollection: 'latticeStockLots',
        targetRecordId: String(holdLotId),
        relationType: 'impacted_lot',
        metadataJson: { incidentCode: 'INC-MMC-001', lotCode: 'LOT-V100-MKT-HOLD', status: 'hold_mkt' },
      },
      {
        sourceCollection: 'latticeStockLots',
        sourceRecordId: String(holdLotId),
        targetCollection: 'latticeCustomPartnerClaims',
        targetRecordId: String(claim1.id),
        relationType: 'generated_claim',
        metadataJson: { lotCode: 'LOT-V100-MKT-HOLD', claimCode: 'CLM-MMC-001', settlementRatePct: 85 },
      },
    ] : []),
    ...(holdLotId && paraSopDoc?.id ? [
      {
        sourceCollection: 'latticeParaDocuments',
        sourceRecordId: String(paraSopDoc.id),
        targetCollection: 'latticeStockLots',
        targetRecordId: String(holdLotId),
        relationType: 'governs_lot',
        metadataJson: { docCode: paraSopDoc.code, lotCode: 'LOT-V100-MKT-HOLD' },
      },
    ] : []),
  ];

  const existingLineage = unwrapList(
    await api(`latticeDataLineage:list?filter=${encodeURIComponent(JSON.stringify({ organizationId }))}&pageSize=200`).catch(() => []),
  );
  const existingEdgeUids = new Set(existingLineage.map((e) => e?.edgeUid).filter(Boolean));
  let lineageCreated = 0;

  for (const edge of edgeSpecs) {
    const edgeUid = `edge-${sha256Short([
      organizationId,
      edge.sourceCollection,
      edge.sourceRecordId,
      edge.targetCollection,
      edge.targetRecordId,
      edge.relationType,
    ].join('|'))}`;
    if (existingEdgeUids.has(edgeUid)) continue;
    await api('latticeDataLineage:create', {
      method: 'POST',
      values: {
        organizationId,
        edgeUid,
        ...edge,
        actorName: 'seed-mekong-medcold-v050',
        observedAt: new Date().toISOString(),
      },
    });
    existingEdgeUids.add(edgeUid);
    lineageCreated += 1;
  }

  return {
    requests: {
      draftId: req1?.id ?? null,
      submittedId: req2?.id ?? null,
      cancelledId: req3?.id ?? null,
      amendedId: req3Amd1?.id ?? null,
    },
    incidents: { inc1Id: inc1?.id ?? null, inc2Id: inc2?.id ?? null },
    workOrders: { wo1Id: wo1?.id ?? null, wo2Id: wo2?.id ?? null },
    partnerClaimId: claim1?.id ?? null,
    lineageCreated,
  };
}

// ── 6. Service Tickets, Public Form & Vietnamese P.A.R.A. Knowledge Vault ──

async function ensureParaDocumentsAndReindex(api, organizationId, deptsByCode, crew, holdLotId) {
  const docSpecs = [
    {
      code: 'PARA-MMC-PROJ-01',
      title: 'Dự án Chuẩn hóa Chuỗi lạnh Vắc-xin GSP/GDP Mekong MedCold 2026',
      paraSpace: 'projects',
      tags: 'gsp,gdp,cold-chain,mekong-medcold,2026',
      status: 'active',
      summary: 'Kế hoạch triển khai giám sát nhiệt độ 2-8°C theo thời gian thực tại Cần Thơ, TP.HCM và Đà Nẵng.',
      contentMarkdown: [
        '# Dự án Chuẩn hóa Chuỗi lạnh Vắc-xin GSP/GDP 2026',
        '- Phạm vi: Kho lạnh Cần Thơ (COLD-CHILLER-CT-01), Xe tải lạnh 65C-102.88, Buồng lạnh Đà Nẵng.',
        '- Tích hợp FIWARE Orion-LD, Digital Twin HITL và sổ cái mật mã Ed25519 cho ePOD.',
        '- Đảm bảo thời gian phản hồi cảnh báo vượt ngưỡng nhiệt độ <= 15 phút.',
      ].join('\n'),
      departmentId: deptsByCode['BAN-GIAM-DOC']?.id ?? null,
      ownerId: crew.manager.employeeId,
    },
    {
      code: 'PARA-MMC-AREA-01',
      title: 'Quy trình Vận hành Chuẩn (SOP) Xử lý Vượt ngưỡng Nhiệt độ >8°C & Cách ly MKT',
      paraSpace: 'areas',
      tags: 'sop,mkt,quarantine,excursion,chiller-01',
      status: 'active',
      summary: 'Hướng dẫn tính Nhiệt độ Động học Trung bình (MKT) theo USP <1079>, tạm giữ lô hold_mkt và mở lệnh CMMS.',
      contentMarkdown: [
        '# SOP Xử lý Vượt ngưỡng Nhiệt độ > 8°C & Cách ly MKT',
        '1. Khi cảm biến PT100 tại Kho lạnh Cần Thơ hoặc Chiller-01 ghi nhận nhiệt độ > 8.0°C:',
        '   - Hệ thống tự động mở hồ sơ sự cố (latticeIncidentCases) và tạo lệnh bảo trì khẩn CMMS.',
        '2. Tính toán MKT với năng lượng hoạt hóa deltaH = 83.14472 kJ/mol:',
        '   - Nếu MKT > 8°C, chuyển trạng thái lô vắc-xin (ví dụ LOT-V100-MKT-HOLD) sang hold_mkt.',
        '   - Nghiêm cấm phân bổ FEFO cho đơn hàng đang chờ xuất khi lô ở trạng thái hold_mkt.',
        '3. Quản lý QA đánh giá nguyên nhân gốc và chỉ mở khóa (releaseLotByQa) sau khi có biên bản thẩm định.',
      ].join('\n'),
      relatedCollection: holdLotId ? 'latticeStockLots' : null,
      relatedRecordId: holdLotId ? String(holdLotId) : null,
      departmentId: deptsByCode['KHO-LANH-CT']?.id ?? null,
      ownerId: crew.warehouse.employeeId,
    },
    {
      code: 'PARA-MMC-RES-01',
      title: 'Chính sách SLA Chuỗi lạnh & Hướng dẫn Đối soát Bồi thường Đối tác (DMN)',
      paraSpace: 'resources',
      tags: 'sla,dmn,settlement,coldchain,epod,pki',
      status: 'active',
      summary: 'Bảng quy tắc DMN coldchain_settlement_policy_v1 (85% critical, 40% escalated) và tiêu chuẩn chứng từ ePOD Ed25519.',
      contentMarkdown: [
        '# Chính sách SLA & Đối soát Bồi thường Đối tác',
        '- Sự cố mức critical hoặc riskScore >= 75: tỷ lệ bồi thường 85%, yêu cầu phê duyệt Giám đốc / Quản lý QA.',
        '- Sự cố mức escalated (nhiệt độ > -12°C và giá trị >= 15 triệu VND): tỷ lệ bồi thường 40%.',
        '- Tất cả giao nhận hoàn tất bắt buộc có ePOD chữ ký số Ed25519 và mã QR tra cứu Zero-PII tại /v/track/<code>.',
      ].join('\n'),
      departmentId: deptsByCode['DIEU-PHOI-HCM']?.id ?? null,
      ownerId: crew.dispatcher.employeeId,
    },
    {
      code: 'PARA-MMC-ARCH-01',
      title: 'Hồ sơ Lưu trữ Kiểm toán Kho lạnh Cần Thơ & Sổ cái Ed25519 Q1-2026',
      paraSpace: 'archives',
      tags: 'audit,archive,pki,merkle,q1-2026',
      status: 'archived',
      summary: 'Biên bản kiểm toán định kỳ GSP/GDP Quý 1/2026 và bằng chứng toàn vẹn chuỗi băm Merkle.',
      contentMarkdown: [
        '# Lưu trữ Kiểm toán Q1-2026 — Mekong MedCold',
        '- Đã đối chiếu 100% nhật ký nhiệt độ, ePOD giao nhận và chữ ký Ed25519 trên latticeCryptoLedger.',
        '- Lưu trữ lạnh (Cold-Tier Snapshot) thời hạn 1825 ngày.',
      ].join('\n'),
      departmentId: deptsByCode['BAN-GIAM-DOC']?.id ?? null,
      ownerId: crew.director.employeeId,
    },
  ];

  const docsByCode = {};
  let created = 0;
  for (const spec of docSpecs) {
    let doc = await findByCode(api, 'latticeParaDocuments', organizationId, spec.code);
    if (!doc) {
      doc = await api('latticeParaDocuments:create', {
        method: 'POST',
        values: { ...spec, organizationId, active: true },
      });
      created += 1;
    }
    docsByCode[spec.code] = doc;
  }

  const reindex = await api('latticePara:reindex', {
    method: 'POST',
    values: { organizationId },
  });
  const hybridQuery = 'nhiệt độ MKT LOT-V100-MKT-HOLD';
  const hybridCheck = await api(
    `latticePara:hybridSearch?organizationId=${encodeURIComponent(organizationId)}&query=${encodeURIComponent(hybridQuery)}&limit=5`,
  );
  const hybridItems = unwrapList(hybridCheck);
  assert(
    hybridItems.length > 0,
    `latticePara:hybridSearch returned 0 hits for query "${hybridQuery}" in org "${organizationId}"`,
  );
  const topHybridHit = hybridItems[0];
  assert(
    Number(topHybridHit?.score) > 0
      && Number(topHybridHit?.lexicalScore) > 0
      && Number.isFinite(Number(topHybridHit?.semanticScore)),
    `Expected positive RRF + lexical/semantic scoring from latticePara:hybridSearch, got: ${JSON.stringify(topHybridHit)}`,
  );

  return {
    docsByCode,
    created,
    reindex,
    hybridSearchHits: hybridItems.length,
    hybridSearchTopScore: topHybridHit.score,
    hybridSearchTopLexicalScore: topHybridHit.lexicalScore,
    hybridSearchTopSemanticScore: topHybridHit.semanticScore,
  };
}

async function ensureServiceTicketsAndPublicForm(api, organizationId, deptsByCode, crew) {
  const ticketSpecs = [
    {
      code: 'SRV-MMC-001',
      name: 'Cấp quyền truy cập dashboard giám sát Kho lạnh Cần Thơ',
      serviceType: 'it_support',
      priority: 'high',
      status: 'draft',
      description: 'Cấp quyền xem telemetry PT100 cho nhân sự vận hành ca đêm.',
      requesterId: crew.employee.employeeId,
      departmentId: deptsByCode['DIEU-PHOI-HCM']?.id ?? null,
    },
    {
      code: 'SRV-MMC-002',
      name: 'Kiểm tra nguồn điện dự phòng máy phát Kho lạnh CT-01',
      serviceType: 'facilities',
      priority: 'urgent',
      status: 'submitted',
      description: 'Yêu cầu kiểm tra ATS chuyển mạch máy phát dự phòng trong 30 phút.',
      requesterId: crew.employee.employeeId,
      assigneeId: crew.warehouse.employeeId,
      departmentId: deptsByCode['KHO-LANH-CT']?.id ?? null,
      submittedBy: 'employee',
    },
    {
      code: 'SRV-MMC-WH-01',
      name: 'Bổ sung vật tư đóng gói lạnh & tem niêm phong ePOD',
      serviceType: 'facilities',
      priority: 'medium',
      status: 'draft',
      description: 'Đề nghị cấp 500 tem niêm phong QR cho lô vắc-xin xuất kho tuần tới.',
      requesterId: crew.warehouse.employeeId,
      departmentId: deptsByCode['KHO-LANH-CT']?.id ?? null,
    },
    {
      code: 'SRV-MMC-DSP-01',
      name: 'Đăng ký ca trực điều phối cuối tuần tuyến HCM - Đà Nẵng',
      serviceType: 'hr_request',
      priority: 'normal',
      status: 'draft',
      description: 'Phân công điều phối viên trực tuyến xe lạnh liên tỉnh.',
      requesterId: crew.dispatcher.employeeId,
      departmentId: deptsByCode['DIEU-PHOI-HCM']?.id ?? null,
    },
    {
      code: 'SRV-MMC-DRV-01',
      name: 'Đăng ký lịch nghỉ bù tài xế sau tuyến đường dài',
      serviceType: 'leave',
      priority: 'normal',
      status: 'draft',
      description: 'Nghỉ bù 01 ngày sau khi hoàn tất giao nhận ePOD TP.HCM.',
      requesterId: crew.driver.employeeId,
      departmentId: deptsByCode['DIEU-PHOI-HCM']?.id ?? null,
    },
  ];

  const ticketsByCode = {};
  for (const spec of ticketSpecs) {
    let row = await findByCode(api, 'latticeServiceTickets', organizationId, spec.code);
    if (!row) {
      row = await api('latticeServiceTickets:create', {
        method: 'POST',
        values: {
          ...spec,
          organizationId,
          active: true,
          ...(spec.submittedBy ? { submittedAt: new Date().toISOString() } : {}),
        },
      });
    }
    ticketsByCode[spec.code] = row;
  }

  // Public form slug: yeu-cau-dich-vu-nhanh
  const slug = 'yeu-cau-dich-vu-nhanh';
  const existingForms = unwrapList(
    await api(`dxosForms:list?organizationId=${encodeURIComponent(organizationId)}&limit=100`).catch(() => []),
  );
  let form = existingForms.find((f) => f?.slug === slug) || null;
  if (!form) {
    form = await api('dxosForms:save', {
      method: 'POST',
      values: {
        organizationId,
        slug,
        title: 'Tiếp nhận Yêu cầu Dịch vụ Nhanh — Mekong MedCold',
        description: 'Biểu mẫu công khai tiếp nhận sự cố kho lạnh, hỗ trợ CNTT và yêu cầu nội bộ (Zero-PII).',
        targetCollection: 'latticeServiceTickets',
        allowedFieldsJson: [
          { name: 'name', label: 'Tiêu đề yêu cầu', type: 'string', required: true, maxLength: 180 },
          {
            name: 'serviceType',
            label: 'Loại dịch vụ',
            type: 'select',
            required: true,
            maxLength: 64,
            options: ['it_support', 'facilities', 'hr_request', 'leave'],
          },
          {
            name: 'priority',
            label: 'Mức độ ưu tiên',
            type: 'select',
            required: true,
            maxLength: 32,
            options: ['normal', 'medium', 'high', 'urgent'],
          },
          { name: 'description', label: 'Mô tả chi tiết', type: 'text', required: true, maxLength: 2000 },
        ],
        defaultValuesJson: { serviceType: 'facilities', priority: 'high' },
        requireAccessToken: false,
        honeypotField: '_hp_website',
        rateLimitPerMinute: 20,
        active: true,
      },
    }).catch(() => null);
  }

  return {
    tickets: Object.fromEntries(Object.entries(ticketsByCode).map(([k, v]) => [k, v?.id ?? null])),
    publicFormSlug: form?.slug || slug,
  };
}

// ── 7. Approvals, Chatter, Notifications, Delegations, SLA & AI Memory ─────

async function ensureGovernanceAndMemory(api, organizationId, crew, refs) {
  // 7.1 Approval policies (zero self-approval)
  const existingPolicies = unwrapList(
    await api(`dxosApprovals:listPolicies?organizationId=${encodeURIComponent(organizationId)}`).catch(() => []),
  );
  const policyKeys = new Set(existingPolicies.map((p) => p?.policyKey));

  const policiesToSave = [
    {
      organizationId,
      policyKey: 'mmc_high_value_procurement',
      name: 'Phê duyệt Mua sắm Thiết bị Chuỗi lạnh > 50 triệu VND',
      targetCollection: 'latticeRequests',
      triggerOperation: 'submit',
      stagesJson: [{ name: 'Quản lý Chất lượng & Mua sắm duyệt', approverRoles: ['ldx_manager'], requiredApprovals: 1 }],
      allowSelfApproval: false,
      slaMinutes: 120,
      escalateToRole: 'ldx_manager',
      notifyChannels: ['in_app'],
      active: true,
    },
    {
      organizationId,
      policyKey: 'mmc_coldchain_order_release',
      name: 'Phê duyệt Xuất kho Vắc-xin Chuỗi lạnh 2-8°C',
      targetCollection: 'latticeOrders',
      triggerOperation: 'submit',
      stagesJson: [{ name: 'Quản lý Chuỗi lạnh duyệt', approverRoles: ['ldx_manager'], requiredApprovals: 1 }],
      allowSelfApproval: false,
      slaMinutes: 60,
      escalateToRole: 'ldx_manager',
      notifyChannels: ['in_app'],
      active: true,
    },
  ];
  for (const pol of policiesToSave) {
    if (!policyKeys.has(pol.policyKey)) {
      await api('dxosApprovals:savePolicy', { method: 'POST', values: pol });
    }
  }

  // 7.2 Active pending approval request in Unified Inbox
  const inbox = unwrapList(
    await api(`dxosApprovals:listInbox?organizationId=${encodeURIComponent(organizationId)}&status=pending&limit=20`).catch(() => []),
  );
  let approvalRequestUid = inbox[0]?.requestUid || null;
  if (inbox.length === 0 && refs.requests.submittedId) {
    const reqApp = await api('dxosApprovals:request', {
      method: 'POST',
      values: {
        organizationId,
        policyKey: 'mmc_high_value_procurement',
        targetCollection: 'latticeRequests',
        targetRecordId: Number(refs.requests.submittedId),
        targetCode: 'REQ-MMC-002',
        title: 'Phê duyệt mua sắm Máy nén Biến tần Chiller-01 (REQ-MMC-002)',
        summary: 'Đề xuất mua máy nén dự phòng 75.000.000 VND đảm bảo an toàn Kho lạnh Cần Thơ.',
        riskLevel: 'high',
        slaMinutes: 120,
        escalateToRole: 'ldx_manager',
        notifyChannels: ['in_app'],
      },
    });
    approvalRequestUid = reqApp?.requestUid || reqApp?.approvalRequest?.requestUid || null;
  }

  // 7.3 Record Chatter with @mentions
  const chatterTargets = [
    {
      targetCollection: 'latticeRequests',
      targetRecordId: refs.requests.submittedId,
      body: '[v0.5.0] Hồ sơ thay thế máy nén Chiller-01 đã trình duyệt, nhờ @manager kiểm tra và phê duyệt sớm.',
    },
    {
      targetCollection: 'latticeOrders',
      targetRecordId: refs.orders['ORD-MMC-COMPLETED-01']?.id,
      body: '[v0.5.0] Đã hoàn tất giao nhận nguyên seal 2-8°C cùng @driver và niêm phong sổ cái Ed25519.',
    },
    {
      targetCollection: 'latticeIncidentCases',
      targetRecordId: refs.incidents.inc1Id,
      body: '[v0.5.0] Đã cách ly lô LOT-V100-MKT-HOLD theo SOP và giao @warehouse kiểm tra buồng lạnh.',
    },
  ];
  let chatterPosted = 0;
  for (const item of chatterTargets) {
    if (!item.targetRecordId) continue;
    const existing = unwrapList(
      await api(`latticeChatter:list?targetCollection=${item.targetCollection}&targetRecordId=${item.targetRecordId}&limit=30`).catch(() => []),
    );
    if (existing.some((r) => String(r?.body || '').trim() === item.body)) continue;
    await api('latticeChatter:post', {
      method: 'POST',
      values: item,
    });
    chatterPosted += 1;
  }

  // 7.4 Notifications for all 7 roles (in-app only, idempotent via dedupKey)
  let notificationsCreated = 0;
  for (const member of Object.values(crew)) {
    if (!member?.userId) continue;
    const dedupKey = `mmc-v050-welcome-${member.role}-${member.userId}`;
    const existingNotifs = unwrapList(
      await api(`latticeNotifications:list?filter=${encodeURIComponent(JSON.stringify({ organizationId, recipientUserId: member.userId }))}&pageSize=10`).catch(() => []),
    );
    if (existingNotifs.length > 0) continue;
    await api('latticeNotifications:create', {
      method: 'POST',
      values: {
        organizationId,
        recipientUserId: member.userId,
        ...(member.employeeId ? { recipientEmployeeId: member.employeeId } : {}),
        category: 'system',
        severity: 'info',
        title: `Chào mừng ${member.empCode || member.username} tới Mekong MedCold`,
        body: 'Hệ thống chuỗi lạnh vắc-xin 2-8°C (v0.5.0) đã sẵn sàng với dữ liệu liên kết đầy đủ.',
        targetPath: '/admin/lattice-workspace',
        dedupKey,
        channelsDispatched: ['in_app'],
        active: true,
      },
    });
    notificationsCreated += 1;
  }

  // 7.5 Delegations
  const existingDelegations = unwrapList(
    await api(`dxosDelegations:list?organizationId=${encodeURIComponent(organizationId)}`).catch(() => []),
  );
  let delegationUid = existingDelegations.find((d) => d.status === 'active')?.delegationUid || null;
  if (!delegationUid && crew.manager?.userId && crew.dispatcher?.userId) {
    const createdDel = await api('dxosDelegations:create', {
      method: 'POST',
      values: {
        organizationId,
        delegatorUserId: crew.manager.userId,
        delegateUserId: crew.dispatcher.userId,
        roleName: 'ldx_manager',
        scopeCollection: 'latticeOrders',
        reason: '[v0.5.0] Ủy quyền điều phối xuất kho chuỗi lạnh Cần Thơ - TP.HCM',
        startsAt: new Date().toISOString(),
        endsAt: new Date(Date.now() + 14 * 86_400_000).toISOString(),
      },
    }).catch(() => null);
    delegationUid = createdDel?.delegationUid || createdDel?.delegation?.delegationUid || null;
  }

  // 7.6 SLA Policies (in_app only — never email)
  for (const sla of [
    {
      organizationId,
      targetCollection: 'latticeRequests',
      priority: 'high',
      warnAfterMinutes: 30,
      breachAfterMinutes: 120,
      escalateToRole: 'ldx_manager',
      notifyChannels: ['in_app'],
      active: true,
    },
    {
      organizationId,
      targetCollection: 'latticeIncidentCases',
      priority: 'critical',
      warnAfterMinutes: 15,
      breachAfterMinutes: 45,
      escalateToRole: 'ldx_manager',
      notifyChannels: ['in_app'],
      active: true,
    },
  ]) {
    await api('latticeSla:savePolicy', { method: 'POST', values: sla });
  }

  // 7.7 Cold-tier snapshot
  const snapshots = unwrapList(
    await api(`dxosDataGov:listSnapshots?organizationId=${encodeURIComponent(organizationId)}&sourceCollection=latticeOrders&pageSize=10`).catch(() => []),
  );
  if (snapshots.length === 0) {
    await api('dxosDataGov:freezeSnapshot', {
      method: 'POST',
      values: {
        organizationId,
        sourceCollection: 'latticeOrders',
        tier: 'cold',
        retentionDays: 1825,
      },
    });
  }

  // 7.8 Org-level AI Memory rules
  const memoryRules = [
    {
      memoryKey: 'mmc_coldchain_temp_threshold',
      content: 'Ngưỡng nhiệt độ bảo quản vắc-xin chuẩn tại Mekong MedCold là 2°C đến 8°C; mọi điểm đo > 8°C phải kích hoạt cảnh báo vượt ngưỡng và đánh giá MKT (deltaH = 83.14472 kJ/mol).',
      tags: ['cold-chain', 'mkt', 'threshold', 'gsp'],
      importance: 0.95,
    },
    {
      memoryKey: 'mmc_fefo_quarantine_rule',
      content: 'Lô hàng có MKT > 8°C (như LOT-V100-MKT-HOLD) phải giữ ở trạng thái hold_mkt, mở sự cố CMMS và cấm phân bổ FEFO cho đến khi QA mở khóa.',
      tags: ['fefo', 'hold_mkt', 'qa', 'lot-v100-mkt-hold'],
      importance: 0.95,
    },
    {
      memoryKey: 'mmc_epod_pki_policy',
      content: 'Mọi đơn hàng hoàn tất giao nhận phải có ePOD kèm chữ ký số Ed25519 trên latticeCryptoLedger và liên kết tra cứu Zero-PII tại /v/track/<code>.',
      tags: ['epod', 'pki', 'ed25519', 'tracking'],
      importance: 0.9,
    },
  ];
  for (const mem of memoryRules) {
    await api('dxosAi:rememberFact', {
      method: 'POST',
      values: {
        organizationId,
        scope: 'org',
        source: 'showcase-v050',
        ...mem,
      },
    });
  }

  // 7.9 Evidence-backed AI Agent Proposals (latticeAgentProposals) for /p/incidents & /p/logistics
  const inc1Id = refs.incidents?.inc1Id ?? null;
  const inc2Id = refs.incidents?.inc2Id ?? null;
  const submittedOrderId = refs.orders?.['ORD-MMC-SUBMITTED-01']?.id ?? null;
  const proposalSourceUserId = Number(crew.manager?.userId || crew.admin?.userId);
  const proposalSourceEmployeeId = Number(crew.manager?.employeeId || crew.warehouse?.employeeId || crew.admin?.employeeId);
  assert.ok(proposalSourceUserId && proposalSourceEmployeeId, 'Source user/employee required to seed latticeAgentProposals');

  const proposalSpecs = [
    ...(inc1Id ? [{
      eventId: 'PROP-MMC-INC-001',
      targetCollection: 'latticeIncidentCases',
      targetRecordId: Number(inc1Id),
      recommendation: 'Đề xuất AI (SOP-MKT): Cảm biến Kho lạnh Cần Thơ (COLD-CHILLER-CT-01) ghi nhận 9.4°C vượt ngưỡng 8°C. Giữ nguyên trạng thái cách ly hold_mkt đối với lô LOT-V100-MKT-HOLD, chặn phân bổ FEFO và phê duyệt lệnh bảo trì khẩn CMMS kiểm tra cụm máy nén.',
      evidence: [
        {
          kind: 'iiot-telemetry',
          collection: 'latticeTelemetryPoints',
          assetCode: 'COLD-CHILLER-CT-01',
          temperatureC: 9.4,
          thresholdMaxC: 8.0,
        },
        {
          kind: 'stock-lot-mkt',
          collection: 'latticeStockLots',
          lotCode: 'LOT-V100-MKT-HOLD',
          status: 'hold_mkt',
          mktDeltaHKjMol: 83.14472,
        },
        {
          kind: 'para-sop',
          collection: 'latticeParaDocuments',
          docCode: 'PARA-MMC-AREA-01',
        },
      ],
    }] : []),
    ...(inc2Id ? [{
      eventId: 'PROP-MMC-INC-002',
      targetCollection: 'latticeIncidentCases',
      targetRecordId: Number(inc2Id),
      recommendation: 'Đề xuất AI (Dự phòng Chuỗi lạnh): Chiller-01 (CHILLER-01) đạt 8.7°C tiệm cận ngưỡng cảnh báo; đề xuất chuyển tải dự phòng sang Buồng lạnh Đà Nẵng / Kho lạnh Cần Thơ (COLD-CHILLER-CT-01) và kiểm tra liên đới lô LOT-V100-MKT-HOLD trước khi mở khóa QA.',
      evidence: [
        {
          kind: 'iiot-telemetry',
          collection: 'latticeTelemetryPoints',
          assetCode: 'CHILLER-01',
          backupAssetCode: 'COLD-CHILLER-CT-01',
          temperatureC: 8.7,
        },
        {
          kind: 'data-lineage',
          collection: 'latticeStockLots',
          lotCode: 'LOT-V100-MKT-HOLD',
        },
      ],
    }] : []),
    ...(submittedOrderId ? [{
      eventId: 'PROP-MMC-ORD-001',
      targetCollection: 'latticeOrders',
      targetRecordId: Number(submittedOrderId),
      recommendation: 'Đề xuất AI (FEFO & Kiểm soát Lạnh): Đơn ORD-MMC-SUBMITTED-01 đủ điều kiện xuất 25 liều sinh phẩm từ lô sạch 2-8°C; loại trừ tuyệt đối lô cách ly LOT-V100-MKT-HOLD khỏi danh sách phân bổ và điều xe tải lạnh 65C-102.88 kèm ePOD Ed25519.',
      evidence: [
        {
          kind: 'wms-order',
          collection: 'latticeOrders',
          orderCode: 'ORD-MMC-SUBMITTED-01',
          requestedQty: 25,
        },
        {
          kind: 'fefo-guard',
          collection: 'latticeStockLots',
          excludedLotCode: 'LOT-V100-MKT-HOLD',
          referenceAsset: 'COLD-CHILLER-CT-01',
        },
      ],
    }] : []),
  ];

  let proposalsCreated = 0;
  for (const spec of proposalSpecs) {
    const receiptKey = `prop-${sha256Short(`${organizationId}:${spec.targetCollection}:${spec.eventId}`, 24)}`;
    const existingByTarget = unwrapList(
      await api(
        `latticeAgentProposals:list?filter=${encodeURIComponent(JSON.stringify({
          organizationId,
          targetCollection: spec.targetCollection,
          targetRecordId: spec.targetRecordId,
        }))}&pageSize=5`,
      ).catch(() => []),
    );
    const existingByReceipt = existingByTarget.length > 0
      ? existingByTarget
      : unwrapList(
          await api(
            `latticeAgentProposals:list?filter=${encodeURIComponent(JSON.stringify({ receiptKey }))}&pageSize=5`,
          ).catch(() => []),
        );
    if (existingByReceipt.length > 0) continue;
    await api('latticeAgentProposals:create', {
      method: 'POST',
      values: {
        receiptKey,
        contentHash: sha256Short(JSON.stringify(spec), 32),
        eventId: spec.eventId,
        organizationId,
        sourceUserId: proposalSourceUserId,
        sourceEmployeeId: proposalSourceEmployeeId,
        targetCollection: spec.targetCollection,
        targetRecordId: spec.targetRecordId,
        recordFingerprint: sha256Short(`${organizationId}:${spec.targetCollection}:${spec.targetRecordId}`, 32),
        recommendation: spec.recommendation,
        evidence: spec.evidence,
        state: 'proposed',
      },
    });
    proposalsCreated += 1;
  }

  const incidentProposals = unwrapList(
    await api(`dxosBlocks:proposals?targetCollection=latticeIncidentCases&organizationId=${encodeURIComponent(organizationId)}&pageSize=10`),
  );
  assert(
    incidentProposals.length >= 2,
    `Expected >= 2 latticeAgentProposals for latticeIncidentCases, got ${incidentProposals.length}`,
  );
  const orderProposals = unwrapList(
    await api(`dxosBlocks:proposals?targetCollection=latticeOrders&organizationId=${encodeURIComponent(organizationId)}&pageSize=10`),
  );
  assert(
    orderProposals.length >= 1,
    `Expected >= 1 latticeAgentProposals for latticeOrders, got ${orderProposals.length}`,
  );

  return {
    approvalRequestUid,
    chatterPosted,
    notificationsCreated,
    delegationUid,
    aiMemoryCount: memoryRules.length,
    proposalsCreated,
    incidentProposalsCount: incidentProposals.length,
    orderProposalsCount: orderProposals.length,
  };
}

// ── 8. DMN & 5 Live LatticeFlow v2 DAG Workflows ───────────────────────────

function buildFiveShowcaseWorkflows(organizationId, crew) {
  const defaultHandlerId = String(crew.manager?.employeeId || 'ldx_manager');

  return [
    // 1. Thermal excursion >8°C -> Incident/CMMS/MKT hold/escalation
    {
      ruleKey: 'mmc_v050_thermal_excursion_v2',
      name: '1. Cảnh báo Vượt ngưỡng >8°C -> Sự cố, CMMS & Leo thang',
      description: 'Đánh giá nhiệt độ vượt 8°C, tra bảng DMN cmms_priority_routing_v1, mở sự cố latticeIncidentCases, tạo phiếu CMMS và thông báo in-app tới Quản lý & Thủ kho.',
      triggerEventType: 'alarm.triggered,telemetry.threshold',
      dmnTableKey: 'cmms_priority_routing_v1',
      cooldownSec: 0,
      maxDepth: 8,
      sampleEvent: {
        type: 'telemetry.threshold',
        source: 'iiot:chiller-ct-01',
        subject: 'COLD-CHILLER-CT-01',
        data: {
          severity: 'critical',
          deviceKey: 'COLD-CHILLER-CT-01',
          assetEntityId: `urn:ngsi-ld:Asset:${organizationId}:native:1`,
          temperature: 9.4,
          numericValue: 9.4,
          lotCode: 'LOT-V100-MKT-HOLD',
          message: 'Nhiệt độ Kho lạnh Cần Thơ vượt ngưỡng 8°C (9.4°C)',
        },
      },
      graphJson: {
        version: 2,
        nodes: [
          {
            id: 'trig_thermal',
            type: 'trigger.event',
            label: 'Nhận cảnh báo vượt ngưỡng nhiệt độ',
            position: { x: 60, y: 220 },
            config: { eventType: 'alarm.triggered,telemetry.threshold', filterJson: null },
          },
          {
            id: 'if_over_8c',
            type: 'control.if',
            label: 'Nhiệt độ > 8°C?',
            position: { x: 320, y: 220 },
            config: {
              condition: {
                $or: [
                  { field: 'data.numericValue', op: 'gt', value: 8 },
                  { field: 'data.temperature', op: 'gt', value: 8 },
                ],
              },
            },
          },
          {
            id: 'dmn_cmms_route',
            type: 'logic.dmn',
            label: 'Định tuyến Ưu tiên CMMS (DMN)',
            position: { x: 580, y: 140 },
            config: {
              tableKey: 'cmms_priority_routing_v1',
              facts: { severity: '{{data.severity}}', eventType: 'alarm.triggered' },
            },
          },
          {
            id: 'create_incident_case',
            type: 'data.create',
            label: 'Mở Hồ sơ Sự cố Nhiệt độ',
            position: { x: 840, y: 140 },
            config: {
              collection: 'latticeIncidentCases',
              values: {
                code: 'INC-FLOW-{{event.id}}',
                name: 'Vượt ngưỡng >8°C: {{data.deviceKey}}',
                runId: 'flow-{{event.id}}',
                assetEntityId: '{{data.assetEntityId}}',
                handlerId: defaultHandlerId,
                severity: 'critical',
                status: 'open',
                proposal: 'Cách ly lô MKT và kiểm tra máy nén {{data.deviceKey}} (nhiệt độ {{data.numericValue}}°C).',
              },
            },
          },
          {
            id: 'create_cmms_wo',
            type: 'data.create',
            label: 'Tạo Lệnh Bảo trì CMMS',
            position: { x: 1100, y: 140 },
            config: {
              collection: 'latticeCustomWorkOrders',
              values: {
                workOrderCode: 'WO-FLOW-{{event.id}}',
                title: 'Xử lý vượt ngưỡng >8°C trên {{data.deviceKey}}',
                deviceKey: '{{data.deviceKey}}',
                priority: '{{dmn.workOrderPriority}}',
                status: 'open',
                faultSummary: '{{data.message}}',
                assignedRole: '{{dmn.assignedRole}}',
              },
            },
          },
          {
            id: 'notify_thermal_escalation',
            type: 'notify.send',
            label: 'Leo thang Quản lý & Thủ kho (In-App)',
            position: { x: 1360, y: 140 },
            config: {
              roleNames: ['ldx_manager', 'ldx_warehouse'],
              category: 'alarm',
              severity: 'critical',
              notifyChannels: ['in_app'],
              title: 'Vượt ngưỡng >8°C: {{data.deviceKey}} ({{dmn.workOrderPriority}})',
              body: 'Đã mở sự cố {{steps.create_incident_case.id}} & lệnh CMMS {{steps.create_cmms_wo.id}}.',
              targetCollection: 'latticeIncidentCases',
              targetRecordId: '{{steps.create_incident_case.id}}',
              targetPath: '/p/incidents',
            },
          },
          {
            id: 'notify_thermal_normal',
            type: 'notify.send',
            label: 'Ghi nhận biến động nhẹ',
            position: { x: 580, y: 340 },
            config: {
              roleNames: ['ldx_warehouse'],
              category: 'alarm',
              severity: 'info',
              notifyChannels: ['in_app'],
              title: 'Theo dõi nhiệt độ {{data.deviceKey}}',
              body: '{{data.message}}',
              targetPath: '/p/incidents',
            },
          },
        ],
        edges: [
          { id: 'e_t1', source: 'trig_thermal', sourceHandle: 'main', target: 'if_over_8c', targetHandle: 'in' },
          { id: 'e_t2', source: 'if_over_8c', sourceHandle: 'true', target: 'dmn_cmms_route', targetHandle: 'in', label: '>8°C' },
          { id: 'e_t3', source: 'dmn_cmms_route', sourceHandle: 'main', target: 'create_incident_case', targetHandle: 'in' },
          { id: 'e_t4', source: 'create_incident_case', sourceHandle: 'main', target: 'create_cmms_wo', targetHandle: 'in' },
          { id: 'e_t5', source: 'create_cmms_wo', sourceHandle: 'main', target: 'notify_thermal_escalation', targetHandle: 'in' },
          { id: 'e_t6', source: 'if_over_8c', sourceHandle: 'false', target: 'notify_thermal_normal', targetHandle: 'in', label: '<=8°C' },
        ],
        viewport: { x: 0, y: 0, zoom: 1 },
        settings: { errorPolicy: 'stop', cooldownSec: 0, maxDepth: 8, timeoutMs: 30000 },
      },
    },

    // 2. High-value procurement/order approval
    {
      ruleKey: 'mmc_v050_high_value_approval_v2',
      name: '2. Phê duyệt Mua sắm & Đơn hàng Giá trị cao (HITL)',
      description: 'Kiểm tra giá trị đề xuất mua sắm trên 50 triệu VND: vượt ngưỡng sẽ tạm dừng chờ Quản lý phê duyệt HITL, dưới ngưỡng chuyển thẳng điều phối.',
      triggerEventType: 'record.latticeRequests.create',
      dmnTableKey: null,
      cooldownSec: 0,
      maxDepth: 8,
      sampleEvent: {
        type: 'record.latticeRequests.create',
        source: 'dxos-studio:orm',
        subject: 'REQ-MMC-002',
        data: {
          code: 'REQ-MMC-002',
          name: 'Mua sắm Máy nén Biến tần Chiller-01',
          amount: 75000000,
        },
      },
      graphJson: {
        version: 2,
        nodes: [
          {
            id: 'trig_req',
            type: 'trigger.record',
            label: 'Khởi tạo Yêu cầu Mua sắm',
            position: { x: 60, y: 240 },
            config: { collection: 'latticeRequests', operation: 'create', filterJson: null },
          },
          {
            id: 'if_high_val',
            type: 'control.if',
            label: 'Giá trị > 50 triệu VND?',
            position: { x: 320, y: 240 },
            config: { condition: { field: 'data.amount', op: 'gt', value: 50000000 } },
          },
          {
            id: 'approval_mgr',
            type: 'control.approval',
            label: 'HITL Quản lý Phê duyệt',
            position: { x: 600, y: 120 },
            config: {
              approverRole: 'ldx_manager',
              title: 'Phê duyệt mua sắm giá trị cao: {{data.code}}',
              summary: 'Yêu cầu {{data.name}} trị giá {{data.amount}} VND cần Quản lý duyệt.',
              riskLevel: 'high',
              ttlHours: 24,
            },
          },
          {
            id: 'notify_approved',
            type: 'notify.send',
            label: 'Thông báo Đã duyệt Ngân sách',
            position: { x: 880, y: 60 },
            config: {
              roleNames: ['ldx_employee', 'ldx_warehouse'],
              category: 'approval',
              severity: 'info',
              notifyChannels: ['in_app'],
              title: 'Đã phê duyệt yêu cầu {{data.code}}',
              body: 'Yêu cầu {{data.name}} đã được Quản lý phê duyệt ngân sách.',
              targetPath: '/p/procurement',
            },
          },
          {
            id: 'notify_rejected',
            type: 'notify.send',
            label: 'Thông báo Từ chối Ngân sách',
            position: { x: 880, y: 200 },
            config: {
              roleNames: ['ldx_employee'],
              category: 'approval',
              severity: 'warning',
              notifyChannels: ['in_app'],
              title: 'Yêu cầu {{data.code}} bị từ chối',
              body: 'Vui lòng rà soát lại thông số và lập bản điều chỉnh.',
              targetPath: '/p/procurement',
            },
          },
          {
            id: 'notify_std_limit',
            type: 'notify.send',
            label: 'Thông báo Hạn mức Tiêu chuẩn',
            position: { x: 600, y: 360 },
            config: {
              roleNames: ['ldx_manager'],
              category: 'voucher',
              severity: 'info',
              notifyChannels: ['in_app'],
              title: 'Yêu cầu tiêu chuẩn {{data.code}}',
              body: 'Yêu cầu {{data.name}} nằm trong hạn mức chuẩn ({{data.amount}} VND).',
              targetPath: '/p/procurement',
            },
          },
        ],
        edges: [
          { id: 'e_a1', source: 'trig_req', sourceHandle: 'main', target: 'if_high_val', targetHandle: 'in' },
          { id: 'e_a2', source: 'if_high_val', sourceHandle: 'true', target: 'approval_mgr', targetHandle: 'in', label: '>50M' },
          { id: 'e_a3', source: 'approval_mgr', sourceHandle: 'approved', target: 'notify_approved', targetHandle: 'in', label: 'approved' },
          { id: 'e_a4', source: 'approval_mgr', sourceHandle: 'rejected', target: 'notify_rejected', targetHandle: 'in', label: 'rejected' },
          { id: 'e_a5', source: 'if_high_val', sourceHandle: 'false', target: 'notify_std_limit', targetHandle: 'in', label: '<=50M' },
        ],
        viewport: { x: 0, y: 0, zoom: 1 },
        settings: { errorPolicy: 'stop', cooldownSec: 0, maxDepth: 8, timeoutMs: 30000 },
      },
    },

    // 3. Public form intake -> ticket triage
    {
      ruleKey: 'mmc_v050_public_form_triage_v2',
      name: '3. Tiếp nhận Public Form -> Phân loại AI & Điều phối Phiếu',
      description: 'Tự động phân loại phiếu dịch vụ từ biểu mẫu công khai /v/form/yeu-cau-dich-vu-nhanh: mức khẩn cấp tạo đề xuất AI Triage và báo Quản lý & Điều phối.',
      triggerEventType: 'public_form.submitted,record.latticeServiceTickets.create',
      dmnTableKey: null,
      cooldownSec: 0,
      maxDepth: 8,
      sampleEvent: {
        type: 'public_form.submitted',
        source: 'dxos:public-forms',
        subject: 'yeu-cau-dich-vu-nhanh',
        data: {
          code: 'SRV-MMC-002',
          name: 'Kiểm tra nguồn điện dự phòng Kho lạnh CT-01',
          serviceType: 'facilities',
          priority: 'urgent',
        },
      },
      graphJson: {
        version: 2,
        nodes: [
          {
            id: 'trig_form',
            type: 'trigger.event',
            label: 'Nhận Phiếu từ Public Form / Dịch vụ',
            position: { x: 60, y: 220 },
            config: { eventType: 'public_form.submitted,record.latticeServiceTickets.create', filterJson: null },
          },
          {
            id: 'if_urgent_tkt',
            type: 'control.if',
            label: 'Ưu tiên High / Urgent / Critical?',
            position: { x: 340, y: 220 },
            config: {
              condition: { field: 'data.priority', op: 'in', value: ['high', 'urgent', 'critical'] },
            },
          },
          {
            id: 'ai_triage_ticket',
            type: 'ai.agent',
            label: 'AI Triage Đề xuất Xử lý Phiếu',
            position: { x: 620, y: 120 },
            config: {
              targetCollection: 'latticeServiceTickets',
              targetRecordId: '{{data.ticketId}}',
              severity: 'high',
              recommendation: 'Phiếu khẩn cấp {{data.code}} ({{data.serviceType}}): phân công kỹ thuật kiểm tra trong 30 phút.',
            },
          },
          {
            id: 'notify_urgent_triage',
            type: 'notify.send',
            label: 'Báo Quản lý & Điều phối (In-App)',
            position: { x: 900, y: 120 },
            config: {
              roleNames: ['ldx_manager', 'ldx_dispatcher'],
              category: 'system',
              severity: 'high',
              notifyChannels: ['in_app'],
              title: 'Phiếu khẩn cần xử lý: {{data.code}}',
              body: '{{data.name}} (Ưu tiên: {{data.priority}}) đã được AI Triage phân loại.',
              targetCollection: 'latticeServiceTickets',
              targetPath: '/p/services',
            },
          },
          {
            id: 'notify_std_triage',
            type: 'notify.send',
            label: 'Ghi nhận Phiếu Tiêu chuẩn',
            position: { x: 620, y: 340 },
            config: {
              roleNames: ['ldx_employee'],
              category: 'system',
              severity: 'info',
              notifyChannels: ['in_app'],
              title: 'Đã tiếp nhận phiếu dịch vụ {{data.code}}',
              body: '{{data.name}} đang chờ xử lý theo SLA chuẩn.',
              targetPath: '/p/services',
            },
          },
        ],
        edges: [
          { id: 'e_f1', source: 'trig_form', sourceHandle: 'main', target: 'if_urgent_tkt', targetHandle: 'in' },
          { id: 'e_f2', source: 'if_urgent_tkt', sourceHandle: 'true', target: 'ai_triage_ticket', targetHandle: 'in', label: 'urgent/high' },
          { id: 'e_f3', source: 'ai_triage_ticket', sourceHandle: 'main', target: 'notify_urgent_triage', targetHandle: 'in' },
          { id: 'e_f4', source: 'if_urgent_tkt', sourceHandle: 'false', target: 'notify_std_triage', targetHandle: 'in', label: 'normal/medium' },
        ],
        viewport: { x: 0, y: 0, zoom: 1 },
        settings: { errorPolicy: 'stop', cooldownSec: 0, maxDepth: 8, timeoutMs: 30000 },
      },
    },

    // 4. Daily Asia/Ho_Chi_Minh FEFO/SLA digest (cronExpression)
    {
      ruleKey: 'mmc_v050_daily_fefo_sla_digest_v2',
      name: '4. Báo cáo FEFO & SLA Chuỗi lạnh Hằng ngày (08:00 Asia/Ho_Chi_Minh)',
      description: 'Chạy định kỳ theo lịch 08:00 Thứ 2-Thứ 6 (Asia/Ho_Chi_Minh): truy vấn sự cố mở, tổng hợp báo cáo AI và gửi thông báo in-app tới Quản lý & Thủ kho.',
      triggerEventType: 'schedule.cron',
      cronExpression: '0 8 * * 1-5',
      dmnTableKey: null,
      cooldownSec: 0,
      maxDepth: 8,
      sampleEvent: {
        type: 'schedule.cron',
        source: 'dxos-studio:scheduler',
        subject: 'daily-fefo-sla-digest',
        data: { cron: '0 8 * * 1-5', timezone: 'Asia/Ho_Chi_Minh' },
      },
      graphJson: {
        version: 2,
        nodes: [
          {
            id: 'trig_cron',
            type: 'trigger.schedule',
            label: 'Lịch 08:00 Asia/Ho_Chi_Minh',
            position: { x: 60, y: 220 },
            config: { cron: '0 8 * * 1-5', timezone: 'Asia/Ho_Chi_Minh' },
          },
          {
            id: 'query_incidents',
            type: 'data.query',
            label: 'Truy vấn Sự cố Đang mở',
            position: { x: 320, y: 220 },
            config: { collection: 'latticeIncidentCases', filter: { status: 'open' }, limit: 20, sort: ['-createdAt', '-id'] },
          },
          {
            id: 'transform_fefo',
            type: 'logic.transform',
            label: 'Tổng hợp Chỉ số FEFO & SLA',
            position: { x: 580, y: 220 },
            config: {
              operations: [
                { op: 'coerceNumber', target: 'openCount', source: 'steps.query_incidents.count', fallback: 0 },
                { op: 'set', target: 'items', source: 'steps.query_incidents.items' },
                { op: 'template', target: 'digestSummaryText', expr: 'Báo cáo FEFO/SLA 08:00 (+07:00) — Sự cố mở: {{steps.query_incidents.count}}' },
              ],
            },
          },
          {
            id: 'llm_fefo_digest',
            type: 'ai.llm',
            label: 'AI Tổng hợp Bản tin FEFO/SLA',
            position: { x: 840, y: 220 },
            continueOnFail: true,
            config: {
              systemPrompt: 'Bạn là trợ lý điều hành chuỗi lạnh Mekong MedCold. Trả về JSON gồm đúng 2 khóa: headline (string) và actions (array string).',
              userPrompt: '{{steps.transform_fefo.digestSummaryText}}. Danh sách sự cố: {{steps.transform_fefo.items}}',
              responseFormat: 'json',
              temperature: 0.2,
              maxTokens: 600,
              fallbackOutput: {
                headline: 'Tổng hợp {{steps.query_incidents.count}} sự cố chuỗi lạnh & kiểm tra lô FEFO 2-8°C',
                actions: [
                  'Kiểm tra tình trạng cách ly LOT-V100-MKT-HOLD',
                  'Rà soát lệnh bảo trì CMMS và tiến độ giao nhận ePOD trong ngày',
                ],
              },
            },
          },
          {
            id: 'notify_digest',
            type: 'notify.send',
            label: 'Gửi Bản tin In-App cho Quản lý & Thủ kho',
            position: { x: 1120, y: 220 },
            config: {
              roleNames: ['ldx_manager', 'ldx_warehouse'],
              category: 'sla',
              severity: 'info',
              notifyChannels: ['in_app'],
              title: 'Bản tin FEFO/SLA 08:00: {{steps.llm_fefo_digest.parsedJson.headline}}',
              body: '{{steps.transform_fefo.digestSummaryText}}',
              targetCollection: 'latticeIncidentCases',
              targetPath: '/p/incidents',
            },
          },
        ],
        edges: [
          { id: 'e_d1', source: 'trig_cron', sourceHandle: 'main', target: 'query_incidents', targetHandle: 'in' },
          { id: 'e_d2', source: 'query_incidents', sourceHandle: 'main', target: 'transform_fefo', targetHandle: 'in' },
          { id: 'e_d3', source: 'transform_fefo', sourceHandle: 'main', target: 'llm_fefo_digest', targetHandle: 'in' },
          { id: 'e_d4', source: 'llm_fefo_digest', sourceHandle: 'main', target: 'notify_digest', targetHandle: 'in' },
        ],
        viewport: { x: 0, y: 0, zoom: 1 },
        settings: { errorPolicy: 'stop', cooldownSec: 0, maxDepth: 8, timeoutMs: 30000 },
      },
    },

    // 5. Partner claim settlement
    {
      ruleKey: 'mmc_v050_partner_claim_settlement_v2',
      name: '5. Đối soát Bồi thường Đối tác Chuỗi lạnh (DMN Policy)',
      description: 'Đánh giá chính sách coldchain_settlement_policy_v1, tính số tiền bồi thường theo tỷ lệ DMN, lập hồ sơ latticeCustomPartnerClaims và thông báo Quản lý.',
      triggerEventType: 'coldchain.settlement_requested',
      dmnTableKey: 'coldchain_settlement_policy_v1',
      cooldownSec: 0,
      maxDepth: 8,
      sampleEvent: {
        type: 'coldchain.settlement_requested',
        source: 'dxos-studio:settlement',
        subject: 'LOT-V100-MKT-HOLD',
        data: {
          partnerCode: 'vnpost-cold',
          partnerEmail: 'claims@vnpost-cold.example.invalid',
          lotCode: 'LOT-V100-MKT-HOLD',
          severity: 'critical',
          riskScore: 90,
          temperatureC: 9.4,
          amount: 100000000,
          slaOverdueMinutes: 40,
        },
      },
      graphJson: {
        version: 2,
        nodes: [
          {
            id: 'trig_claim',
            type: 'trigger.event',
            label: 'Nhận yêu cầu Đối soát Bồi thường',
            position: { x: 60, y: 220 },
            config: { eventType: 'coldchain.settlement_requested', filterJson: null },
          },
          {
            id: 'dmn_policy',
            type: 'logic.dmn',
            label: 'Đánh giá DMN coldchain_settlement_policy_v1',
            position: { x: 320, y: 220 },
            config: { tableKey: 'coldchain_settlement_policy_v1', facts: {} },
          },
          {
            id: 'if_approve_claim',
            type: 'control.if',
            label: 'DMN approveClaim == true?',
            position: { x: 580, y: 220 },
            config: { condition: { field: 'dmn.approveClaim', op: 'eq', value: true } },
          },
          {
            id: 'calc_settlement',
            type: 'logic.transform',
            label: 'Tính Giá trị Bồi thường (VND)',
            position: { x: 840, y: 140 },
            config: {
              baseFromInput: false,
              operations: [
                { op: 'coerceNumber', source: 'data.amount', target: 'safeAmount', fallback: 0 },
                { op: 'coerceNumber', source: 'dmn.settlementRatePct', target: 'safeRate', fallback: 0 },
                { op: 'coerceNumber', source: 'data.riskScore', target: 'riskScore', fallback: 85 },
                { op: 'math', operator: 'mul', left: 'safeAmount', right: 'safeRate', target: 'rawSettlement' },
                { op: 'math', operator: 'div', left: 'rawSettlement', right: 100, precision: 0, target: 'computedSettlementVnd' },
              ],
            },
          },
          {
            id: 'create_claim_row',
            type: 'data.create',
            label: 'Tạo Hồ sơ Bồi thường Đối tác',
            position: { x: 1100, y: 140 },
            config: {
              collection: 'latticeCustomPartnerClaims',
              values: {
                claimCode: 'CLM-FLOW-{{event.id}}',
                partnerCode: '{{data.partnerCode}}',
                partnerEmail: '{{data.partnerEmail}}',
                lotCode: '{{data.lotCode}}',
                severity: '{{data.severity}}',
                riskScore: '{{steps.calc_settlement.riskScore}}',
                settlementTier: '{{dmn.settlementTier}}',
                settlementRatePct: '{{dmn.settlementRatePct}}',
                claimAmountVnd: '{{steps.calc_settlement.safeAmount}}',
                settlementAmountVnd: '{{steps.calc_settlement.computedSettlementVnd}}',
                status: 'open',
                settlementStatus: 'pending',
              },
            },
          },
          {
            id: 'notify_claim_mgr',
            type: 'notify.send',
            label: 'Thông báo Quản lý Đối soát (In-App)',
            position: { x: 1360, y: 140 },
            config: {
              roleNames: ['ldx_manager'],
              category: 'voucher',
              severity: 'high',
              notifyChannels: ['in_app'],
              title: 'Hồ sơ đối soát {{steps.create_claim_row.record.claimCode}} ({{dmn.settlementTier}})',
              body: 'Tỷ lệ {{dmn.settlementRatePct}}% = {{steps.calc_settlement.computedSettlementVnd}} VND cho lô {{data.lotCode}}.',
              targetCollection: 'latticeCustomPartnerClaims',
              targetRecordId: '{{steps.create_claim_row.id}}',
              targetPath: '/p/partner-claims',
            },
          },
          {
            id: 'notify_claim_skip',
            type: 'notify.send',
            label: 'Thông báo Không thuộc diện bồi hoàn',
            position: { x: 840, y: 340 },
            config: {
              roleNames: ['ldx_operator'],
              category: 'system',
              severity: 'info',
              notifyChannels: ['in_app'],
              title: 'Đánh giá bồi thường mức chuẩn ({{dmn.settlementTier}})',
              body: 'Yêu cầu đối với lô {{data.lotCode}} không đạt ngưỡng tự động lập hồ sơ bồi hoàn.',
              targetPath: '/p/partner-claims',
            },
          },
        ],
        edges: [
          { id: 'e_c1', source: 'trig_claim', sourceHandle: 'main', target: 'dmn_policy', targetHandle: 'in' },
          { id: 'e_c2', source: 'dmn_policy', sourceHandle: 'main', target: 'if_approve_claim', targetHandle: 'in' },
          { id: 'e_c3', source: 'if_approve_claim', sourceHandle: 'true', target: 'calc_settlement', targetHandle: 'in', label: 'approveClaim' },
          { id: 'e_c4', source: 'calc_settlement', sourceHandle: 'main', target: 'create_claim_row', targetHandle: 'in' },
          { id: 'e_c5', source: 'create_claim_row', sourceHandle: 'main', target: 'notify_claim_mgr', targetHandle: 'in' },
          { id: 'e_c6', source: 'if_approve_claim', sourceHandle: 'false', target: 'notify_claim_skip', targetHandle: 'in', label: 'standard' },
        ],
        viewport: { x: 0, y: 0, zoom: 1 },
        settings: { errorPolicy: 'stop', cooldownSec: 0, maxDepth: 8, timeoutMs: 30000 },
      },
    },
  ];
}

async function ensureDmnAndWorkflows(api, organizationId, crew, { runWorkflows = true, forceWorkflowRuns = false } = {}) {
  // Ensure DMN tables (coldchain_settlement_policy_v1 + cmms_priority_routing_v1 + cold_chain_approval_v1)
  const existingDmn = unwrapList(
    await api(`dxosDmn:listTables?organizationId=${encodeURIComponent(organizationId)}`).catch(() => []),
  );
  const dmnKeys = new Set(existingDmn.map((t) => t?.tableKey));

  if (!dmnKeys.has('coldchain_settlement_policy_v1')) {
    await api('dxosDmn:saveTable', {
      method: 'POST',
      values: {
        organizationId,
        tableKey: 'coldchain_settlement_policy_v1',
        name: 'Chính sách Đối soát Bồi thường Sự cố Chuỗi lạnh',
        hitPolicy: 'FIRST',
        inputsJson: [
          { name: 'severity', type: 'string' },
          { name: 'riskScore', type: 'number' },
          { name: 'temperatureC', type: 'number' },
          { name: 'amount', type: 'number' },
          { name: 'slaOverdueMinutes', type: 'number' },
        ],
        outputsJson: [
          { name: 'settlementTier', type: 'string' },
          { name: 'settlementRatePct', type: 'number' },
          { name: 'approveClaim', type: 'boolean' },
          { name: 'assignedRole', type: 'string' },
        ],
        rulesJson: [
          { id: 'r1', when: { severity: 'critical', temperatureC: { op: 'gt', value: -12 } }, then: { settlementTier: 'critical', settlementRatePct: 85, approveClaim: true, assignedRole: 'ldx_manager' } },
          { id: 'r2', when: { riskScore: { op: 'gte', value: 75 } }, then: { settlementTier: 'critical', settlementRatePct: 85, approveClaim: true, assignedRole: 'ldx_manager' } },
          { id: 'r3', when: { temperatureC: { op: 'gt', value: -12 }, amount: { op: 'gte', value: 15000000 } }, then: { settlementTier: 'escalated', settlementRatePct: 40, approveClaim: true, assignedRole: 'ldx_manager' } },
          { id: 'r4', when: { riskScore: { op: 'gte', value: 40 } }, then: { settlementTier: 'escalated', settlementRatePct: 40, approveClaim: false, assignedRole: 'ldx_operator' } },
          { id: 'r5', when: {}, then: { settlementTier: 'standard', settlementRatePct: 0, approveClaim: false, assignedRole: 'ldx_operator' } },
        ],
      },
    });
  }

  if (!dmnKeys.has('cold_chain_approval_v1')) {
    await api('dxosDmn:saveTable', {
      method: 'POST',
      values: {
        organizationId,
        tableKey: 'cold_chain_approval_v1',
        name: 'Ma trận Phê duyệt Chuỗi lạnh & Vượt ngưỡng MKT',
        hitPolicy: 'FIRST',
        inputsJson: [{ name: 'totalAmountM', type: 'number' }, { name: 'maxTempC', type: 'number' }],
        outputsJson: [{ name: 'approvalTier', type: 'string' }, { name: 'slaMinutes', type: 'number' }],
        rulesJson: [
          { when: { maxTempC: { op: 'gt', value: 8 } }, then: { approvalTier: 'quality_hold_director', slaMinutes: 15 } },
          { when: { totalAmountM: { op: 'gt', value: 500 } }, then: { approvalTier: 'director_approval', slaMinutes: 45 } },
          { when: { totalAmountM: '*', maxTempC: '*' }, then: { approvalTier: 'manager_approval', slaMinutes: 120 } },
        ],
      },
    });
  }

  const workflows = buildFiveShowcaseWorkflows(organizationId, crew);
  const existingRules = unwrapList(
    await api(`dxosAutomations:listRules?organizationId=${encodeURIComponent(organizationId)}&limit=200`),
  );
  const byKey = new Map(existingRules.map((r) => [r?.ruleKey, r]));
  const results = [];

  for (const wf of workflows) {
    const existing = byKey.get(wf.ruleKey);
    if (!existing) {
      await api('dxosAutomations:publishRule', {
        method: 'POST',
        values: {
          organizationId,
          ruleKey: wf.ruleKey,
          name: wf.name,
          description: wf.description,
          triggerEventType: wf.triggerEventType,
          dmnTableKey: wf.dmnTableKey,
          ...(wf.cronExpression ? { cronExpression: wf.cronExpression } : {}),
          cooldownSec: wf.cooldownSec,
          maxDepth: wf.maxDepth,
          active: true,
          schemaVersion: 2,
          graphJson: wf.graphJson,
          changeSummary: 'Mekong MedCold v0.5.0 showcase publish',
        },
      });
    }

    // Dry-run simulation check
    const sim = await api('dxosAutomations:testRule', {
      method: 'POST',
      values: {
        organizationId,
        ruleKey: wf.ruleKey,
        event: wf.sampleEvent,
      },
    });
    const testRuleStatus = sim?.simulation?.status || 'unknown';
    assert(
      testRuleStatus === 'completed' || testRuleStatus === 'suspended',
      `Workflow "${wf.ruleKey}" testRule failed with status "${testRuleStatus}"`,
    );

    const priorRuns = unwrapList(
      await api(`dxosAutomations:listRuns?organizationId=${encodeURIComponent(organizationId)}&ruleKey=${encodeURIComponent(wf.ruleKey)}&limit=5`).catch(() => []),
    );

    let liveRun = priorRuns[0] || null;
    if (runWorkflows && (forceWorkflowRuns || priorRuns.length === 0)) {
      // For high-value approval rule, execute <=50M branch in live runNow so status settles cleanly as completed
      // while testRule already verified the >50M HITL approval branch.
      const runEvent = wf.ruleKey === 'mmc_v050_high_value_approval_v2'
        ? {
            ...wf.sampleEvent,
            data: { ...wf.sampleEvent.data, amount: 35000000 },
          }
        : wf.sampleEvent;
      const runRes = await api('dxosAutomations:runNow', {
        method: 'POST',
        values: {
          organizationId,
          ruleKey: wf.ruleKey,
          eventType: runEvent.type,
          subject: runEvent.subject,
          event: runEvent,
          data: runEvent.data,
        },
      });
      liveRun = runRes?.run || null;
    }

    const runStatus = liveRun?.status || null;
    if (runWorkflows || liveRun !== null) {
      assert(
        runStatus === 'completed' || runStatus === 'suspended',
        `Workflow "${wf.ruleKey}" live run failed with status "${runStatus ?? 'null'}"`,
      );
    }

    results.push({
      ruleKey: wf.ruleKey,
      created: !existing,
      testRuleStatus,
      runUid: liveRun?.runUid || null,
      runStatus,
    });
  }

  return {
    dmnTables: ['coldchain_settlement_policy_v1', 'cmms_priority_routing_v1', 'cold_chain_approval_v1'],
    workflows: results,
  };
}

// ── Main Orchestrator ──────────────────────────────────────────────────────

export async function runMekongMedColdV050Seed(options, fetchImpl = fetch) {
  const api = await createSeederClient(options, fetchImpl);
  const { organizationId } = options;

  const org = await ensureOrganization(api, organizationId);
  const depts = await ensureDepartments(api, organizationId);
  const crewRes = await ensureRoleAccountsAndEmployees(api, organizationId, depts.byCode, {
    adminEmail: options.adminEmail,
    demoPassword: options.demoPassword,
  });

  // Bootstrap AI defaults for this org
  const aiBootstrap = await api('dxosAi:bootstrapDefaults', {
    method: 'POST',
    values: { organizationId },
  }).catch((err) => ({ skipped: true, reason: err.message }));

  const packs = await ensureBusinessPacks(api, organizationId);
  const infra = await ensureLocationsAssetsAndTelemetry(api, organizationId, depts.byCode, crewRes.crew);
  const wms = await ensureWmsOrdersLotsAndEpod(api, organizationId, depts.byCode, crewRes.crew, infra.assetsByCode);
  const para = await ensureParaDocumentsAndReindex(api, organizationId, depts.byCode, crewRes.crew, wms.holdLotId);
  const ops = await ensureProcurementIncidentsCmmsAndLineage(
    api,
    organizationId,
    depts.byCode,
    crewRes.crew,
    infra.assetsByCode,
    wms,
    para.docsByCode,
  );
  const services = await ensureServiceTicketsAndPublicForm(api, organizationId, depts.byCode, crewRes.crew);
  const governance = await ensureGovernanceAndMemory(api, organizationId, crewRes.crew, {
    requests: ops.requests,
    orders: wms.orders,
    incidents: ops.incidents,
  });
  const automations = await ensureDmnAndWorkflows(api, organizationId, crewRes.crew, {
    runWorkflows: options.runWorkflows,
    forceWorkflowRuns: options.forceWorkflowRuns,
  });

  const triage = await api('dxosAi:triageScan', {
    method: 'POST',
    values: { organizationId },
  }).catch((err) => ({ skipped: true, reason: err.message }));

  const portals = await api('dxosStudio:composePortals', {
    method: 'POST',
    values: {},
  }).catch((err) => ({ skipped: true, reason: err.message }));

  return {
    result: 'PASS',
    origin: options.origin,
    organization: org,
    departments: { count: Object.keys(depts.byCode).length, created: depts.created, reused: depts.reused },
    crew: Object.fromEntries(
      Object.entries(crewRes.crew).map(([k, v]) => [k, { role: v.role, email: v.email, userId: v.userId, employeeId: v.employeeId }]),
    ),
    packs,
    assets: Object.keys(infra.assetsByCode),
    telemetry: infra.telemetrySummaries,
    twins: infra.twinSummaries,
    wms,
    para: {
      created: para.created,
      hybridSearchHits: para.hybridSearchHits,
      reindex: para.reindex,
    },
    operations: ops,
    services,
    governance,
    automations,
    aiBootstrap,
    triage,
    portals,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const parsed = parseSeedArgs(process.argv.slice(2));
    if (parsed.help) {
      console.log(
        'Usage: node scripts/seed-mekong-medcold-v050.mjs [--origin=http://localhost:13000] [--org=native-ui-lab] [--admin-email=admin@nocobase.com] [--admin-password=...] [--demo-password=...] [--token=...] [--run-workflows] [--skip-workflows]',
      );
      process.exit(0);
    }
    const summary = await runMekongMedColdV050Seed(parsed);
    console.log(JSON.stringify(summary, null, 2));
  } catch (err) {
    console.error(JSON.stringify({ result: 'FAIL', error: err.message }));
    process.exitCode = 1;
  }
}
