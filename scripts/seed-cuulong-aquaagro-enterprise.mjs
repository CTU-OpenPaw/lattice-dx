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
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ORIGIN = 'http://127.0.0.1:13000';
const DEFAULT_ADMIN_EMAIL = 'admin@nocobase.com';
const DEFAULT_ADMIN_PASSWORD = 'admin123';
const DEFAULT_DEMO_PASSWORD = 'CuuLong@2026!';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);
const VALID_SCALES = new Set(['full', 'medium']);
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

// Minimal valid 1x1 PNG data URI for deterministic ePOD signature fixture
const SAMPLE_EPOD_SIGNATURE_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export const TENANTS = Object.freeze([
  {
    organizationId: 'cuulong-aqua',
    shortCode: 'AQ',
    name: 'Công ty Chế biến & Xuất khẩu Thủy sản Cửu Long',
    region: 'VN',
    metadataJson: {
      group: 'Mekong AquaAgro Group (Tập đoàn Thủy sản & Nông sản Lạnh Cửu Long)',
      division: 'seafood-iqf-export',
      standards: ['HACCP', 'ASC', 'BAP', 'EU-EFSA'],
      headquarters: 'Lô B2 KCN Trà Nóc II, Quận Bình Thủy, TP. Cần Thơ',
    },
  },
  {
    organizationId: 'cuulong-agro',
    shortCode: 'AG',
    name: 'Công ty Nông sản Lạnh & Trái cây Miệt Vườn',
    region: 'VN',
    metadataJson: {
      group: 'Mekong AquaAgro Group (Tập đoàn Thủy sản & Nông sản Lạnh Cửu Long)',
      division: 'tropical-fruit-coldchain-export',
      standards: ['GlobalGAP', 'VietGAP', 'HACCP'],
      headquarters: 'KCN Mỹ Tho, Xã Trung An, TP. Mỹ Tho, Tiền Giang',
    },
  },
]);

export const ALL_15_ROLES = Object.freeze([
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
]);

export const ALL_18_ROLES = Object.freeze([
  ...ALL_15_ROLES,
  'ldx_it_admin',
  'ldx_legal_counsel',
  'ldx_pmo_lead',
]);

export const ROLE_PORTAL_MAP = Object.freeze({
  ldx_farm_supervisor: ['my-hr', 'sourcing', 'qa-haccp'],
  ldx_sourcing: ['my-hr', 'sourcing', 'projects-okr'],
  ldx_plant_ops: ['my-hr', 'production', 'qa-haccp', 'projects-okr'],
  ldx_ot_engineer: ['my-hr', 'production', 'coldchain'],
  ldx_qa_inspector: ['my-hr', 'sourcing', 'production', 'qa-haccp'],
  ldx_qa_manager: ['my-hr', 'sourcing', 'production', 'qa-haccp', 'coldchain', 'export-sales', 'legal-compliance', 'projects-okr'],
  ldx_warehouse: ['my-hr', 'production', 'qa-haccp', 'coldchain'],
  ldx_dispatcher: ['my-hr', 'coldchain', 'export-sales'],
  ldx_driver: ['my-hr', 'coldchain'],
  ldx_export_sales: ['my-hr', 'coldchain', 'export-sales', 'projects-okr'],
  ldx_hr: ['my-hr', 'hr-hse', 'admin-it', 'projects-okr'],
  ldx_finance: ['my-hr', 'sourcing', 'export-sales', 'finance', 'projects-okr'],
  ldx_auditor: ['my-hr', 'sourcing', 'production', 'qa-haccp', 'coldchain', 'export-sales', 'hr-hse', 'finance', 'admin-it', 'legal-compliance', 'projects-okr', 'executive'],
  ldx_director: ['my-hr', 'sourcing', 'production', 'qa-haccp', 'coldchain', 'export-sales', 'hr-hse', 'finance', 'admin-it', 'legal-compliance', 'projects-okr', 'executive'],
  ldx_admin: ['my-hr', 'sourcing', 'production', 'qa-haccp', 'coldchain', 'export-sales', 'hr-hse', 'finance', 'admin-it', 'legal-compliance', 'projects-okr', 'executive'],
  ldx_it_admin: ['my-hr', 'admin-it', 'projects-okr'],
  ldx_legal_counsel: ['my-hr', 'legal-compliance', 'projects-okr'],
  ldx_pmo_lead: ['my-hr', 'projects-okr'],
});

export const DEPARTMENTS_BLUEPRINT = Object.freeze([
  { code: 'DEPT-FARM', aquaName: 'Vùng Nuôi & Thu mua Thủy sản', agroName: 'Vùng Trồng & Thu mua Trái cây Miệt Vườn' },
  { code: 'DEPT-PLANT', aquaName: 'Nhà máy Chế biến Thủy sản & Cơ điện OT', agroName: 'Nhà máy Sơ chế Nông sản Lạnh & Cơ điện OT' },
  { code: 'DEPT-QA', aquaName: 'Phòng QA / Lab & HACCP Thủy sản', agroName: 'Phòng QA / Lab & HACCP Nông sản' },
  { code: 'DEPT-COLD', aquaName: 'Kho lạnh WMS & Vận tải Chuỗi lạnh', agroName: 'Kho lạnh WMS & Vận tải Chuỗi lạnh' },
  { code: 'DEPT-SALES', aquaName: 'Kinh doanh Xuất khẩu & Chứng từ Hải quan', agroName: 'Kinh doanh Xuất khẩu & Chứng từ Hải quan' },
  { code: 'DEPT-HR', aquaName: 'Nhân sự, Tiền lương & An toàn HSE', agroName: 'Nhân sự, Tiền lương & An toàn HSE' },
  { code: 'DEPT-FIN', aquaName: 'Tài chính, Kế toán & Quyết toán', agroName: 'Tài chính, Kế toán & Quyết toán' },
  { code: 'DEPT-AUDIT', aquaName: 'Kiểm toán Nội bộ & Tuân thủ', agroName: 'Kiểm toán Nội bộ & Tuân thủ' },
]);

export const SCALE_CONFIG = Object.freeze({
  full: {
    staff: { 'cuulong-aqua': 36, 'cuulong-agro': 27 },
    locations: { 'cuulong-aqua': 20, 'cuulong-agro': 16 },
    assets: { 'cuulong-aqua': 30, 'cuulong-agro': 22 },
    telemetryPerAsset: 58, // 52 * 58 = 3,016 points across 14 days
    skus: { 'cuulong-aqua': 14, 'cuulong-agro': 10 },
    suppliers: { 'cuulong-aqua': 15, 'cuulong-agro': 10 },
    buyers: { 'cuulong-aqua': 12, 'cuulong-agro': 8 },
    harvestBatches: { 'cuulong-aqua': 70, 'cuulong-agro': 50 },
    productionRuns: { 'cuulong-aqua': 82, 'cuulong-agro': 58 },
    stockLots: { 'cuulong-aqua': 350, 'cuulong-agro': 250 },
    exportContracts: { 'cuulong-aqua': 36, 'cuulong-agro': 24 },
    orders: { 'cuulong-aqua': 150, 'cuulong-agro': 110 },
    customsDocs: { 'cuulong-aqua': 94, 'cuulong-agro': 66 },
    epods: { 'cuulong-aqua': 36, 'cuulong-agro': 24 },
    invoices: { 'cuulong-aqua': 140, 'cuulong-agro': 100 },
    labInspections: { 'cuulong-aqua': 54, 'cuulong-agro': 36 },
    qaDeviations: { 'cuulong-aqua': 22, 'cuulong-agro': 14 },
    workOrders: { 'cuulong-aqua': 24, 'cuulong-agro': 16 },
    incidentCases: { 'cuulong-aqua': 18, 'cuulong-agro': 12 },
    partnerClaims: { 'cuulong-aqua': 14, 'cuulong-agro': 10 },
    farmerSettlements: { 'cuulong-aqua': 30, 'cuulong-agro': 20 },
    coldEnergyLogs: { 'cuulong-aqua': 34, 'cuulong-agro': 22 },
    paraDocs: { 'cuulong-aqua': 14, 'cuulong-agro': 10 },
    requests: { 'cuulong-aqua': 12, 'cuulong-agro': 8 },
    serviceTickets: { 'cuulong-aqua': 10, 'cuulong-agro': 6 },
    essShiftsPerStaff: 3,
    essTrainingPerStaff: 2,
    essTrackersPerStaff: 2,
    announcements: { 'cuulong-aqua': 16, 'cuulong-agro': 12 },
    resourceBookings: { 'cuulong-aqua': 24, 'cuulong-agro': 18 },
    itAssetsStockExtra: { 'cuulong-aqua': 12, 'cuulong-agro': 12 },
    crmLeads: { 'cuulong-aqua': 28, 'cuulong-agro': 20 },
    salesQuotes: { 'cuulong-aqua': 24, 'cuulong-agro': 16 },
    corporateContracts: { 'cuulong-aqua': 24, 'cuulong-agro': 18 },
    complianceLicenses: { 'cuulong-aqua': 20, 'cuulong-agro': 16 },
    recruitmentOpenings: { 'cuulong-aqua': 18, 'cuulong-agro': 14 },
    departmentBudgets: { 'cuulong-aqua': 24, 'cuulong-agro': 18 },
    projects: { 'cuulong-aqua': 16, 'cuulong-agro': 12 },
    projectTasks: { 'cuulong-aqua': 56, 'cuulong-agro': 40 },
  },
  medium: {
    staff: { 'cuulong-aqua': 20, 'cuulong-agro': 18 },
    locations: { 'cuulong-aqua': 14, 'cuulong-agro': 10 },
    assets: { 'cuulong-aqua': 20, 'cuulong-agro': 16 },
    telemetryPerAsset: 42, // 36 * 42 = 1,512 points across 14 days
    skus: { 'cuulong-aqua': 10, 'cuulong-agro': 6 },
    suppliers: { 'cuulong-aqua': 8, 'cuulong-agro': 6 },
    buyers: { 'cuulong-aqua': 7, 'cuulong-agro': 4 },
    harvestBatches: { 'cuulong-aqua': 36, 'cuulong-agro': 24 },
    productionRuns: { 'cuulong-aqua': 42, 'cuulong-agro': 28 },
    stockLots: { 'cuulong-aqua': 190, 'cuulong-agro': 130 },
    exportContracts: { 'cuulong-aqua': 18, 'cuulong-agro': 12 },
    orders: { 'cuulong-aqua': 82, 'cuulong-agro': 58 },
    customsDocs: { 'cuulong-aqua': 52, 'cuulong-agro': 36 },
    epods: { 'cuulong-aqua': 20, 'cuulong-agro': 12 },
    invoices: { 'cuulong-aqua': 70, 'cuulong-agro': 50 },
    labInspections: { 'cuulong-aqua': 28, 'cuulong-agro': 18 },
    qaDeviations: { 'cuulong-aqua': 11, 'cuulong-agro': 7 },
    workOrders: { 'cuulong-aqua': 12, 'cuulong-agro': 8 },
    incidentCases: { 'cuulong-aqua': 10, 'cuulong-agro': 6 },
    partnerClaims: { 'cuulong-aqua': 7, 'cuulong-agro': 5 },
    farmerSettlements: { 'cuulong-aqua': 16, 'cuulong-agro': 10 },
    coldEnergyLogs: { 'cuulong-aqua': 17, 'cuulong-agro': 11 },
    paraDocs: { 'cuulong-aqua': 10, 'cuulong-agro': 6 },
    requests: { 'cuulong-aqua': 6, 'cuulong-agro': 4 },
    serviceTickets: { 'cuulong-aqua': 6, 'cuulong-agro': 4 },
    essShiftsPerStaff: 2,
    essTrainingPerStaff: 1,
    essTrackersPerStaff: 2,
    announcements: { 'cuulong-aqua': 8, 'cuulong-agro': 6 },
    resourceBookings: { 'cuulong-aqua': 12, 'cuulong-agro': 9 },
    itAssetsStockExtra: { 'cuulong-aqua': 6, 'cuulong-agro': 6 },
    crmLeads: { 'cuulong-aqua': 14, 'cuulong-agro': 10 },
    salesQuotes: { 'cuulong-aqua': 12, 'cuulong-agro': 8 },
    corporateContracts: { 'cuulong-aqua': 12, 'cuulong-agro': 9 },
    complianceLicenses: { 'cuulong-aqua': 10, 'cuulong-agro': 8 },
    recruitmentOpenings: { 'cuulong-aqua': 9, 'cuulong-agro': 7 },
    departmentBudgets: { 'cuulong-aqua': 12, 'cuulong-agro': 9 },
    projects: { 'cuulong-aqua': 8, 'cuulong-agro': 6 },
    projectTasks: { 'cuulong-aqua': 24, 'cuulong-agro': 18 },
  },
});

export const ESS_COLLECTIONS = Object.freeze([
  'latticeCustomPayslips',
  'latticeCustomInsuranceBenefits',
  'latticeCustomAttendanceShifts',
  'latticeCustomLeaveRequests',
  'latticeCustomWorkerSupport',
  'latticeCustomTrainingHse',
  'latticeCustomExpenseClaims',
  'latticeCustomPersonalTrackers',
  'latticeCustomItAssets',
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

// ── CLI & Security Helpers ──────────────────────────────────────────────────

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
  let scale = (env.CUULONG_SEED_SCALE || 'full').trim().toLowerCase();
  let adminEmail = env.NOCOBASE_ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL;
  let adminPassword = env.NOCOBASE_ADMIN_PASSWORD || env.DX_LAB_ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD;
  let demoPassword = env.NATIVE_DEMO_PASSWORD || DEFAULT_DEMO_PASSWORD;
  let token = env.NOCOBASE_TOKEN || '';
  let cheatSheetOut = '';
  let dryRun = false;
  let concurrency = 1;

  for (const arg of argv) {
    if (arg.startsWith('--origin=')) {
      origin = arg.slice('--origin='.length);
    } else if (arg.startsWith('--scale=')) {
      scale = arg.slice('--scale='.length).trim().toLowerCase();
    } else if (arg.startsWith('--admin-email=')) {
      adminEmail = arg.slice('--admin-email='.length).trim();
    } else if (arg.startsWith('--admin-password=')) {
      adminPassword = arg.slice('--admin-password='.length);
    } else if (arg.startsWith('--demo-password=')) {
      demoPassword = arg.slice('--demo-password='.length);
    } else if (arg.startsWith('--token=')) {
      token = arg.slice('--token='.length);
    } else if (arg.startsWith('--cheat-sheet-out=')) {
      cheatSheetOut = arg.slice('--cheat-sheet-out='.length).trim();
    } else if (arg.startsWith('--concurrency=')) {
      const n = Number(arg.slice('--concurrency='.length));
      if (!Number.isInteger(n) || n < 1 || n > 16) {
        throw new Error(`Invalid --concurrency "${arg}": expected integer 1..16`);
      }
      concurrency = n;
    } else if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      return { help: true };
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!VALID_SCALES.has(scale)) {
    throw new Error(`Invalid --scale "${scale}": expected "full" or "medium"`);
  }

  return {
    help: false,
    origin: assertLoopbackOrigin(origin),
    scale,
    adminEmail,
    adminPassword,
    demoPassword,
    token: String(token || '').trim(),
    cheatSheetOut,
    dryRun,
    concurrency,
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

function pad(n, width = 3) {
  return String(n).padStart(width, '0');
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function isoDateOffset(baseNow, offsetDays) {
  const d = new Date(baseNow.getTime() + offsetDays * DAY_MS);
  return d.toISOString().slice(0, 10);
}

function isoDateTimeOffset(baseNow, offsetHours) {
  return new Date(baseNow.getTime() + offsetHours * HOUR_MS).toISOString();
}

async function runWithConcurrency(items, limit, worker) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const cap = Math.max(1, Math.min(limit, items.length));
  const results = new Array(items.length);
  let cursor = 0;
  async function nextItem() {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: cap }, () => nextItem()));
  return results;
}

// ── HTTP API Client ─────────────────────────────────────────────────────────

export async function createSeederClient(
  { origin, token = '', adminEmail = DEFAULT_ADMIN_EMAIL, adminPassword = '' },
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
      signal: AbortSignal.timeout(60_000),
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

async function listAllByOrg(api, collection, organizationId, extraFilter = {}, { pageSize = 200, maxPages = 50 } = {}) {
  const filter = encodeURIComponent(JSON.stringify({ organizationId, ...extraFilter }));
  const all = [];
  const seenKeys = new Set();
  for (let page = 1; page <= maxPages; page += 1) {
    const rows = unwrapList(await api(`${collection}:list?filter=${filter}&page=${page}&pageSize=${pageSize}`));
    if (!rows.length) break;
    let added = 0;
    for (const row of rows) {
      const k = row?.id != null ? `id:${row.id}` : JSON.stringify(row);
      if (seenKeys.has(k)) continue;
      seenKeys.add(k);
      all.push(row);
      added += 1;
    }
    if (rows.length < pageSize || added === 0) break;
  }
  return all;
}

// ── Deterministic Blueprint Builders ────────────────────────────────────────

function buildStaffRosterForOrg(orgId, count) {
  if (orgId === 'cuulong-aqua') {
    const flagship = [
      { key: 'director', email: 'director.aqua@cuulong.local', username: 'director.aqua', role: 'ldx_director', deptCode: 'DEPT-AUDIT', empCode: 'CLAQ-DIR-001', name: 'Nguyễn Hoàng Minh — Tổng Giám đốc CuuLong Aqua', flagship: true },
      { key: 'qa_mgr', email: 'qa.mgr.aqua@cuulong.local', username: 'qa.mgr.aqua', role: 'ldx_qa_manager', deptCode: 'DEPT-QA', empCode: 'CLAQ-QAM-001', name: 'Trần Thị Thanh Thảo — Trưởng phòng QA/HACCP', flagship: true },
      { key: 'qa_lab1', email: 'qa.lab1.aqua@cuulong.local', username: 'qa.lab1.aqua', role: 'ldx_qa_inspector', deptCode: 'DEPT-QA', empCode: 'CLAQ-QAI-001', name: 'Lê Quốc Huy — Kiểm nghiệm viên Lab Vi sinh', flagship: true },
      { key: 'farm_sup1', email: 'farm.sup1.aqua@cuulong.local', username: 'farm.sup1.aqua', role: 'ldx_farm_supervisor', deptCode: 'DEPT-FARM', empCode: 'CLAQ-FRM-001', name: 'Phạm Văn Khải — Giám sát Vùng nuôi Mỹ Xuyên', flagship: true },
      { key: 'sourcing1', email: 'sourcing1.aqua@cuulong.local', username: 'sourcing1.aqua', role: 'ldx_sourcing', deptCode: 'DEPT-FARM', empCode: 'CLAQ-SRC-001', name: 'Võ Thị Mỹ Duyên — Chuyên viên Thu mua HTX', flagship: true },
      { key: 'plant1', email: 'plant1.aqua@cuulong.local', username: 'plant1.aqua', role: 'ldx_plant_ops', deptCode: 'DEPT-PLANT', empCode: 'CLAQ-PLT-001', name: 'Đặng Minh Tuấn — Tổ trưởng Dây chuyền IQF 01', flagship: true },
      { key: 'ot1', email: 'ot1.aqua@cuulong.local', username: 'ot1.aqua', role: 'ldx_ot_engineer', deptCode: 'DEPT-PLANT', empCode: 'CLAQ-OTE-001', name: 'Huỳnh Tấn Đạt — Kỹ sư Cơ điện Lạnh NH3 & SCADA', flagship: true },
      { key: 'wh1', email: 'wh1.aqua@cuulong.local', username: 'wh1.aqua', role: 'ldx_warehouse', deptCode: 'DEPT-COLD', empCode: 'CLAQ-WH-001', name: 'Nguyễn Thành Công — Thủ kho Lạnh -18°C Trà Nóc', flagship: true },
      { key: 'dispatch1', email: 'dispatch1.aqua@cuulong.local', username: 'dispatch1.aqua', role: 'ldx_dispatcher', deptCode: 'DEPT-COLD', empCode: 'CLAQ-DSP-001', name: 'Bùi Thị Ngọc Hân — Điều phối Container Lạnh', flagship: true },
      { key: 'driver1', email: 'driver1.aqua@cuulong.local', username: 'driver1.aqua', role: 'ldx_driver', deptCode: 'DEPT-COLD', empCode: 'CLAQ-DRV-001', name: 'Lâm Văn Tài — Tài xế Container 65C-208.19', flagship: true },
      { key: 'driver2', email: 'driver2.aqua@cuulong.local', username: 'driver2.aqua', role: 'ldx_driver', deptCode: 'DEPT-COLD', empCode: 'CLAQ-DRV-002', name: 'Trương Quốc Bảo — Tài xế Container 65C-315.42', flagship: true },
      { key: 'sales1', email: 'sales1.aqua@cuulong.local', username: 'sales1.aqua', role: 'ldx_export_sales', deptCode: 'DEPT-SALES', empCode: 'CLAQ-SLS-001', name: 'Ngô Bảo Trâm — Chuyên viên Xuất khẩu EU/JP', flagship: true },
      { key: 'hr1', email: 'hr1.aqua@cuulong.local', username: 'hr1.aqua', role: 'ldx_hr', deptCode: 'DEPT-HR', empCode: 'CLAQ-HR-001', name: 'Phan Thị Hồng Nhung — Chuyên viên Nhân sự & HSE', flagship: true },
      { key: 'fin1', email: 'fin1.aqua@cuulong.local', username: 'fin1.aqua', role: 'ldx_finance', deptCode: 'DEPT-FIN', empCode: 'CLAQ-FIN-001', name: 'Đỗ Quang Vinh — Kế toán Trưởng Xuất khẩu', flagship: true },
      { key: 'audit1', email: 'audit1.aqua@cuulong.local', username: 'audit1.aqua', role: 'ldx_auditor', deptCode: 'DEPT-AUDIT', empCode: 'CLAQ-AUD-001', name: 'Vũ Thị Phương Anh — Kiểm toán Nội bộ & PKI', flagship: true },
      { key: 'sysadmin', email: 'sysadmin.aqua@cuulong.local', username: 'sysadmin.aqua', role: 'ldx_admin', deptCode: 'DEPT-AUDIT', empCode: 'CLAQ-ADM-001', name: 'Lý Hoàng Phúc — Quản trị Hệ thống LatticeDX', flagship: true },
      { key: 'it_admin', email: 'it.aqua@cuulong.local', username: 'it.aqua', role: 'ldx_it_admin', deptCode: 'DEPT-HR', empCode: 'CLAQ-IT-001', name: 'Trần Minh Quang — Quản trị Hành chính & CNTT Aqua', flagship: true },
      { key: 'legal_counsel', email: 'legal.aqua@cuulong.local', username: 'legal.aqua', role: 'ldx_legal_counsel', deptCode: 'DEPT-AUDIT', empCode: 'CLAQ-LGL-001', name: 'Nguyễn Ngọc Mai — Chuyên viên Pháp chế & Tuân thủ Aqua', flagship: true },
      { key: 'pmo_lead', email: 'pmo.aqua@cuulong.local', username: 'pmo.aqua', role: 'ldx_pmo_lead', deptCode: 'DEPT-AUDIT', empCode: 'CLAQ-PMO-001', name: 'Võ Hoàng Long — Quản trị Dự án & OKR (PMO) Aqua', flagship: true },
      { key: 'office_admin', email: 'office.aqua@cuulong.local', username: 'office.aqua', role: 'ldx_it_admin', deptCode: 'DEPT-HR', empCode: 'CLAQ-OFC-001', name: 'Lê Thị Thu Hà — Chuyên viên Hành chính Văn phòng Aqua', flagship: true },
    ];
    const extended = [
      { key: 'plant2', email: 'plant2.aqua@cuulong.local', username: 'plant2.aqua', role: 'ldx_plant_ops', deptCode: 'DEPT-PLANT', empCode: 'CLAQ-PLT-002', name: 'Mai Văn Hùng — Tổ trưởng Dây chuyền IQF 02' },
      { key: 'wh2', email: 'wh2.aqua@cuulong.local', username: 'wh2.aqua', role: 'ldx_warehouse', deptCode: 'DEPT-COLD', empCode: 'CLAQ-WH-002', name: 'Hồ Minh Trí — Nhân viên Kho Lạnh Ca Đêm' },
      { key: 'farm_sup2', email: 'farm.sup2.aqua@cuulong.local', username: 'farm.sup2.aqua', role: 'ldx_farm_supervisor', deptCode: 'DEPT-FARM', empCode: 'CLAQ-FRM-002', name: 'Tô Văn Nghĩa — Giám sát Vùng nuôi Bạc Liêu' },
      { key: 'farm_sup3', email: 'farm.sup3.aqua@cuulong.local', username: 'farm.sup3.aqua', role: 'ldx_farm_supervisor', deptCode: 'DEPT-FARM', empCode: 'CLAQ-FRM-003', name: 'Dương Minh Hải — Giám sát Vùng nuôi Cá tra An Giang' },
      { key: 'sourcing2', email: 'sourcing2.aqua@cuulong.local', username: 'sourcing2.aqua', role: 'ldx_sourcing', deptCode: 'DEPT-FARM', empCode: 'CLAQ-SRC-002', name: 'Trịnh Thị Kim Oanh — Thu mua Vùng nuôi Cà Mau' },
      { key: 'plant3', email: 'plant3.aqua@cuulong.local', username: 'plant3.aqua', role: 'ldx_plant_ops', deptCode: 'DEPT-PLANT', empCode: 'CLAQ-PLT-003', name: 'Cao Thị Bích Ngọc — Vận hành Đóng gói Bao bì EU' },
      { key: 'ot2', email: 'ot2.aqua@cuulong.local', username: 'ot2.aqua', role: 'ldx_ot_engineer', deptCode: 'DEPT-PLANT', empCode: 'CLAQ-OTE-002', name: 'Lương Đức Thắng — Kỹ thuật Bảo trì Máy nén NH3' },
      { key: 'qa_lab2', email: 'qa.lab2.aqua@cuulong.local', username: 'qa.lab2.aqua', role: 'ldx_qa_inspector', deptCode: 'DEPT-QA', empCode: 'CLAQ-QAI-002', name: 'Nguyễn Thị Cẩm Tú — Kiểm nghiệm Kháng sinh LC-MS' },
      { key: 'qa_lab3', email: 'qa.lab3.aqua@cuulong.local', username: 'qa.lab3.aqua', role: 'ldx_qa_inspector', deptCode: 'DEPT-QA', empCode: 'CLAQ-QAI-003', name: 'Phùng Văn Sơn — Giám sát Vệ sinh HACCP Xưởng' },
      { key: 'wh3', email: 'wh3.aqua@cuulong.local', username: 'wh3.aqua', role: 'ldx_warehouse', deptCode: 'DEPT-COLD', empCode: 'CLAQ-WH-003', name: 'Văn Công Danh — Thủ kho Lạnh Xuất Cảng Cái Cui' },
      { key: 'dispatch2', email: 'dispatch2.aqua@cuulong.local', username: 'dispatch2.aqua', role: 'ldx_dispatcher', deptCode: 'DEPT-COLD', empCode: 'CLAQ-DSP-002', name: 'Châu Thị Minh Thư — Điều phối Tuyến Cái Mép' },
      { key: 'driver3', email: 'driver3.aqua@cuulong.local', username: 'driver3.aqua', role: 'ldx_driver', deptCode: 'DEPT-COLD', empCode: 'CLAQ-DRV-003', name: 'Nguyễn Hữu Phước — Tài xế Container 65C-419.07' },
      { key: 'driver4', email: 'driver4.aqua@cuulong.local', username: 'driver4.aqua', role: 'ldx_driver', deptCode: 'DEPT-COLD', empCode: 'CLAQ-DRV-004', name: 'Thái Văn Bình — Tài xế Container 83C-052.66' },
      { key: 'sales2', email: 'sales2.aqua@cuulong.local', username: 'sales2.aqua', role: 'ldx_export_sales', deptCode: 'DEPT-SALES', empCode: 'CLAQ-SLS-002', name: 'Lê Hoàng Yến — Chuyên viên Xuất khẩu Thị trường US/KR' },
      { key: 'hr2', email: 'hr2.aqua@cuulong.local', username: 'hr2.aqua', role: 'ldx_hr', deptCode: 'DEPT-HR', empCode: 'CLAQ-HR-002', name: 'Tạ Thị Diễm My — Chuyên viên C&B & Bảo hiểm XH' },
      { key: 'fin2', email: 'fin2.aqua@cuulong.local', username: 'fin2.aqua', role: 'ldx_finance', deptCode: 'DEPT-FIN', empCode: 'CLAQ-FIN-002', name: 'Quách Minh Khoa — Kế toán Công nợ Nông hộ & CMMS' },
    ];
    return [...flagship, ...extended].slice(0, count).map((s) => ({ ...s, organizationId: orgId }));
  }

  // cuulong-agro
  const flagship = [
    { key: 'director', email: 'director.agro@cuulong.local', username: 'director.agro', role: 'ldx_director', deptCode: 'DEPT-AUDIT', empCode: 'CLAG-DIR-001', name: 'Lê Thanh Phong — Giám đốc Điều hành CuuLong Agro', flagship: true },
    { key: 'qa_mgr', email: 'qa.mgr.agro@cuulong.local', username: 'qa.mgr.agro', role: 'ldx_qa_manager', deptCode: 'DEPT-QA', empCode: 'CLAG-QAM-001', name: 'Nguyễn Thị Kiều Oanh — Trưởng phòng QA GlobalGAP', flagship: true },
    { key: 'sales1', email: 'sales1.agro@cuulong.local', username: 'sales1.agro', role: 'ldx_export_sales', deptCode: 'DEPT-SALES', empCode: 'CLAG-SLS-001', name: 'Trần Quốc Khánh — Trưởng nhóm Xuất khẩu Nông sản', flagship: true },
    { key: 'driver1', email: 'driver1.agro@cuulong.local', username: 'driver1.agro', role: 'ldx_driver', deptCode: 'DEPT-COLD', empCode: 'CLAG-DRV-001', name: 'Võ Văn Long — Tài xế Container Lạnh 63C-118.25', flagship: true },
    { key: 'fin1', email: 'fin1.agro@cuulong.local', username: 'fin1.agro', role: 'ldx_finance', deptCode: 'DEPT-FIN', empCode: 'CLAG-FIN-001', name: 'Phạm Thị Thu Trang — Kế toán Trưởng CuuLong Agro', flagship: true },
    { key: 'audit1', email: 'audit1.agro@cuulong.local', username: 'audit1.agro', role: 'ldx_auditor', deptCode: 'DEPT-AUDIT', empCode: 'CLAG-AUD-001', name: 'Huỳnh Đức Duy — Kiểm toán Nội bộ CuuLong Agro', flagship: true },
  ];
  const roleCompleting = [
    { key: 'qa_lab1', email: 'qa.lab1.agro@cuulong.local', username: 'qa.lab1.agro', role: 'ldx_qa_inspector', deptCode: 'DEPT-QA', empCode: 'CLAG-QAI-001', name: 'Đinh Thị Tuyết Mai — Kiểm nghiệm Dư lượng & Độ Brix' },
    { key: 'farm_sup1', email: 'farm.sup1.agro@cuulong.local', username: 'farm.sup1.agro', role: 'ldx_farm_supervisor', deptCode: 'DEPT-FARM', empCode: 'CLAG-FRM-001', name: 'Nguyễn Văn Tám — Giám sát Vùng trồng Sầu riêng Cai Lậy' },
    { key: 'sourcing1', email: 'sourcing1.agro@cuulong.local', username: 'sourcing1.agro', role: 'ldx_sourcing', deptCode: 'DEPT-FARM', empCode: 'CLAG-SRC-001', name: 'Bùi Thanh Hằng — Thu mua HTX Trái cây Tiền Giang' },
    { key: 'plant1', email: 'plant1.agro@cuulong.local', username: 'plant1.agro', role: 'ldx_plant_ops', deptCode: 'DEPT-PLANT', empCode: 'CLAG-PLT-001', name: 'Trương Minh Nhật — Tổ trưởng Dây chuyền Cấp đông Ri6' },
    { key: 'ot1', email: 'ot1.agro@cuulong.local', username: 'ot1.agro', role: 'ldx_ot_engineer', deptCode: 'DEPT-PLANT', empCode: 'CLAG-OTE-001', name: 'Phan Quốc Toàn — Kỹ sư Hệ thống Kho lạnh Mỹ Tho' },
    { key: 'wh1', email: 'wh1.agro@cuulong.local', username: 'wh1.agro', role: 'ldx_warehouse', deptCode: 'DEPT-COLD', empCode: 'CLAG-WH-001', name: 'Lê Tấn Phát — Thủ kho Lạnh Chilled & IQF Mỹ Tho' },
    { key: 'dispatch1', email: 'dispatch1.agro@cuulong.local', username: 'dispatch1.agro', role: 'ldx_dispatcher', deptCode: 'DEPT-COLD', empCode: 'CLAG-DSP-001', name: 'Ngô Thị Phương Thảo — Điều phối Tuyến Cát Lái & Sân bay' },
    { key: 'hr1', email: 'hr1.agro@cuulong.local', username: 'hr1.agro', role: 'ldx_hr', deptCode: 'DEPT-HR', empCode: 'CLAG-HR-001', name: 'Đặng Thị Ngọc Lan — Chuyên viên Nhân sự & HSE Agro' },
    { key: 'sysadmin', email: 'sysadmin.agro@cuulong.local', username: 'sysadmin.agro', role: 'ldx_admin', deptCode: 'DEPT-AUDIT', empCode: 'CLAG-ADM-001', name: 'Vũ Minh Hiếu — Quản trị Hệ thống CuuLong Agro' },
    { key: 'it_admin', email: 'it.agro@cuulong.local', username: 'it.agro', role: 'ldx_it_admin', deptCode: 'DEPT-HR', empCode: 'CLAG-IT-001', name: 'Phạm Đức Anh — Quản trị Hành chính & CNTT Agro', flagship: true },
    { key: 'legal_counsel', email: 'legal.agro@cuulong.local', username: 'legal.agro', role: 'ldx_legal_counsel', deptCode: 'DEPT-AUDIT', empCode: 'CLAG-LGL-001', name: 'Đặng Phương Uyên — Chuyên viên Pháp chế & Tuân thủ Agro', flagship: true },
    { key: 'pmo_lead', email: 'pmo.agro@cuulong.local', username: 'pmo.agro', role: 'ldx_pmo_lead', deptCode: 'DEPT-AUDIT', empCode: 'CLAG-PMO-001', name: 'Bùi Gia Huy — Quản trị Dự án & OKR (PMO) Agro', flagship: true },
  ];
  const extended = [
    { key: 'farm_sup2', email: 'farm.sup2.agro@cuulong.local', username: 'farm.sup2.agro', role: 'ldx_farm_supervisor', deptCode: 'DEPT-FARM', empCode: 'CLAG-FRM-002', name: 'Cao Văn Cường — Giám sát Vùng Xoài Cao Lãnh' },
    { key: 'sourcing2', email: 'sourcing2.agro@cuulong.local', username: 'sourcing2.agro', role: 'ldx_sourcing', deptCode: 'DEPT-FARM', empCode: 'CLAG-SRC-002', name: 'Lâm Thị Hồng Gấm — Thu mua Dừa Bến Tre & Thanh long' },
    { key: 'plant2', email: 'plant2.agro@cuulong.local', username: 'plant2.agro', role: 'ldx_plant_ops', deptCode: 'DEPT-PLANT', empCode: 'CLAG-PLT-002', name: 'Đoàn Văn Hậu — Vận hành Xử lý Nhiệt & Đóng gói Chilled' },
    { key: 'ot2', email: 'ot2.agro@cuulong.local', username: 'ot2.agro', role: 'ldx_ot_engineer', deptCode: 'DEPT-PLANT', empCode: 'CLAG-OTE-002', name: 'Tăng Hoàng Nam — Kỹ thuật Bảo trì Kho mát 2-4°C' },
    { key: 'qa_lab2', email: 'qa.lab2.agro@cuulong.local', username: 'qa.lab2.agro', role: 'ldx_qa_inspector', deptCode: 'DEPT-QA', empCode: 'CLAG-QAI-002', name: 'Hồ Thị Xuân Nhi — Kiểm dịch Thực vật Xuất khẩu' },
    { key: 'wh2', email: 'wh2.agro@cuulong.local', username: 'wh2.agro', role: 'ldx_warehouse', deptCode: 'DEPT-COLD', empCode: 'CLAG-WH-002', name: 'Nguyễn Ngọc Quý — Thủ kho Trung chuyển Cát Lái' },
    { key: 'driver2', email: 'driver2.agro@cuulong.local', username: 'driver2.agro', role: 'ldx_driver', deptCode: 'DEPT-COLD', empCode: 'CLAG-DRV-002', name: 'Phạm Văn Sang — Tài xế Xe lạnh 63C-247.81' },
    { key: 'driver3', email: 'driver3.agro@cuulong.local', username: 'driver3.agro', role: 'ldx_driver', deptCode: 'DEPT-COLD', empCode: 'CLAG-DRV-003', name: 'Trần Hữu Lộc — Tài xế Xe lạnh 71C-089.34' },
    { key: 'sales2', email: 'sales2.agro@cuulong.local', username: 'sales2.agro', role: 'ldx_export_sales', deptCode: 'DEPT-SALES', empCode: 'CLAG-SLS-002', name: 'Lý Thị Bảo Châu — Chuyên viên Xuất khẩu Thị trường CN/JP' },
  ];
  return [...flagship, ...roleCompleting, ...extended].slice(0, count).map((s) => ({ ...s, organizationId: orgId }));
}

const AQUA_LOCATIONS_AND_FARMS = [
  { locCode: 'LOC-AQ-ST-01', farmCode: 'FARM-ST-01', name: 'Vùng nuôi Tôm Thẻ Mỹ Xuyên 01 (Sóc Trăng)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'shrimp_pond', province: 'Sóc Trăng', gpsLat: 9.5512, gpsLng: 105.9184, areaHa: 18.5, certStandard: 'ASC', coopName: 'HTX Thủy sản Mỹ Xuyên', address: 'Xã Hòa Tú 1, Huyện Mỹ Xuyên, Sóc Trăng (9.5512, 105.9184)' },
  { locCode: 'LOC-AQ-CT-PLANT', farmCode: 'FARM-CT-01', name: 'Nhà máy Chế biến IQF & Kho lạnh Trà Nóc II (Cần Thơ)', kind: 'warehouse', deptCode: 'DEPT-COLD', sourceType: 'pangasius_pond', province: 'Cần Thơ', gpsLat: 10.1018, gpsLng: 105.7024, areaHa: 12.0, certStandard: 'BAP', coopName: 'HTX Thủy sản Ô Môn — Trà Nóc', address: 'Lô B2 KCN Trà Nóc II, Quận Bình Thủy, Cần Thơ (10.1018, 105.7024)' },
  { locCode: 'LOC-AQ-PORT-CAICUI', farmCode: 'FARM-CT-02', name: 'Cảng Cái Cui Cần Thơ & Trạm Gom lạnh Hậu Giang', kind: 'port', deptCode: 'DEPT-COLD', sourceType: 'pangasius_pond', province: 'Cần Thơ', gpsLat: 10.0046, gpsLng: 105.8124, areaHa: 9.5, certStandard: 'ASC', coopName: 'HTX Cá tra Cái Răng', address: 'Phường Tân Phú, Quận Cái Răng, Cần Thơ (10.0046, 105.8124)' },
  { locCode: 'LOC-AQ-PORT-CAIMEP', farmCode: 'FARM-ST-02', name: 'Cảng Quốc tế Cái Mép (CMIT) — Bãi Container Lạnh', kind: 'port', deptCode: 'DEPT-COLD', sourceType: 'shrimp_pond', province: 'Bà Rịa - Vũng Tàu', gpsLat: 10.5256, gpsLng: 107.0185, areaHa: 14.0, certStandard: 'ASC', coopName: 'HTX Tôm Công nghệ cao Vĩnh Châu', address: 'KCN Cái Mép, TX. Phú Mỹ, Bà Rịa - Vũng Tàu (10.5256, 107.0185)' },
  { locCode: 'LOC-AQ-PORT-CATLAI', farmCode: 'FARM-BL-01', name: 'Cảng Cát Lái TP.HCM & Vùng nuôi Bạc Liêu 01', kind: 'port', deptCode: 'DEPT-COLD', sourceType: 'shrimp_pond', province: 'TP.HCM', gpsLat: 10.7629, gpsLng: 106.7905, areaHa: 22.0, certStandard: 'ASC', coopName: 'HTX Tôm Siêu thâm canh Hòa Bình', address: 'Đường Nguyễn Thị Định, TP. Thủ Đức, TP.HCM (10.7629, 106.7905)' },
  { locCode: 'LOC-AQ-BL-02', farmCode: 'FARM-BL-02', name: 'Khu Ao nuôi Tôm Sú Đông Hải 02 (Bạc Liêu)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'shrimp_pond', province: 'Bạc Liêu', gpsLat: 9.0954, gpsLng: 105.4512, areaHa: 24.5, certStandard: 'BAP', coopName: 'HTX Tôm Rừng Đông Hải', address: 'Xã Long Điền Tây, Huyện Đông Hải, Bạc Liêu (9.0954, 105.4512)' },
  { locCode: 'LOC-AQ-CM-01', farmCode: 'FARM-CM-01', name: 'Vùng nuôi Tôm Sinh thái Năm Căn 01 (Cà Mau)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'shrimp_pond', province: 'Cà Mau', gpsLat: 8.7582, gpsLng: 104.9961, areaHa: 31.0, certStandard: 'ASC', coopName: 'HTX Tôm Rừng Đước Năm Căn', address: 'Xã Hàng Vịnh, Huyện Năm Căn, Cà Mau (8.7582, 104.9961)' },
  { locCode: 'LOC-AQ-CM-02', farmCode: 'FARM-CM-02', name: 'Khu Ao nuôi Tôm Thẻ Đầm Dơi 02 (Cà Mau)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'shrimp_pond', province: 'Cà Mau', gpsLat: 8.9834, gpsLng: 105.1973, areaHa: 19.2, certStandard: 'BAP', coopName: 'HTX Thủy sản Đầm Dơi', address: 'Xã Tân Duyệt, Huyện Đầm Dơi, Cà Mau (8.9834, 105.1973)' },
  { locCode: 'LOC-AQ-CM-03', farmCode: 'FARM-CM-03', name: 'Vùng nuôi Tôm Công nghệ cao Cái Nước (Cà Mau)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'shrimp_pond', province: 'Cà Mau', gpsLat: 8.9519, gpsLng: 105.0126, areaHa: 16.8, certStandard: 'VietGAP', coopName: 'HTX Cái Nước Xanh', address: 'Thị trấn Cái Nước, Huyện Cái Nước, Cà Mau (8.9519, 105.0126)' },
  { locCode: 'LOC-AQ-ST-03', farmCode: 'FARM-ST-03', name: 'Vùng nuôi Tôm Thẻ Trần Đề 03 (Sóc Trăng)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'shrimp_pond', province: 'Sóc Trăng', gpsLat: 9.4852, gpsLng: 106.1856, areaHa: 20.4, certStandard: 'ASC', coopName: 'HTX Thủy sản Trần Đề', address: 'Xã Trung Bình, Huyện Trần Đề, Sóc Trăng (9.4852, 106.1856)' },
  { locCode: 'LOC-AQ-ST-04', farmCode: 'FARM-ST-04', name: 'Khu Nuôi Tôm Vĩnh Châu 04 (Sóc Trăng)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'shrimp_pond', province: 'Sóc Trăng', gpsLat: 9.3274, gpsLng: 105.9742, areaHa: 26.0, certStandard: 'GlobalGAP', coopName: 'HTX Tôm Sạch Vĩnh Châu', address: 'Phường Vĩnh Phước, TX. Vĩnh Châu, Sóc Trăng (9.3274, 105.9742)' },
  { locCode: 'LOC-AQ-AG-01', farmCode: 'FARM-AG-01', name: 'Vùng nuôi Cá tra Châu Phú 01 (An Giang)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'pangasius_pond', province: 'An Giang', gpsLat: 10.5621, gpsLng: 105.2367, areaHa: 15.6, certStandard: 'ASC', coopName: 'HTX Cá tra Châu Phú', address: 'Xã Bình Long, Huyện Châu Phú, An Giang (10.5621, 105.2367)' },
  { locCode: 'LOC-AQ-AG-02', farmCode: 'FARM-AG-02', name: 'Vùng nuôi Cá tra Long Xuyên 02 (An Giang)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'pangasius_pond', province: 'An Giang', gpsLat: 10.3864, gpsLng: 105.4352, areaHa: 14.2, certStandard: 'BAP', coopName: 'HTX Cá tra Mỹ Hòa Hưng', address: 'Xã Mỹ Hòa Hưng, TP. Long Xuyên, An Giang (10.3864, 105.4352)' },
  { locCode: 'LOC-AQ-DT-01', farmCode: 'FARM-DT-01', name: 'Vùng nuôi Cá tra Hồng Ngự 01 (Đồng Tháp)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'pangasius_pond', province: 'Đồng Tháp', gpsLat: 10.8065, gpsLng: 105.3418, areaHa: 17.5, certStandard: 'ASC', coopName: 'HTX Thủy sản Hồng Ngự', address: 'Phường An Lạc, TP. Hồng Ngự, Đồng Tháp (10.8065, 105.3418)' },
  { locCode: 'LOC-AQ-DT-02', farmCode: 'FARM-DT-02', name: 'Vùng nuôi Cá tra Thanh Bình 02 (Đồng Tháp)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'pangasius_pond', province: 'Đồng Tháp', gpsLat: 10.5579, gpsLng: 105.4893, areaHa: 13.8, certStandard: 'GlobalGAP', coopName: 'HTX Cá tra Thanh Bình', address: 'Xã Tân Long, Huyện Thanh Bình, Đồng Tháp (10.5579, 105.4893)' },
  { locCode: 'LOC-AQ-VL-01', farmCode: 'FARM-VL-01', name: 'Vùng nuôi Cá tra Bình Minh 01 (Vĩnh Long)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'pangasius_pond', province: 'Vĩnh Long', gpsLat: 10.0725, gpsLng: 105.8219, areaHa: 11.4, certStandard: 'VietGAP', coopName: 'HTX Thủy sản Bình Minh', address: 'Xã Mỹ Hòa, TX. Bình Minh, Vĩnh Long (10.0725, 105.8219)' },
  { locCode: 'LOC-AQ-BT-01', farmCode: 'FARM-BT-01', name: 'Vùng nuôi Tôm Công nghệ cao Bình Đại (Bến Tre)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'shrimp_pond', province: 'Bến Tre', gpsLat: 10.1943, gpsLng: 106.6951, areaHa: 16.0, certStandard: 'ASC', coopName: 'HTX Tôm Biển Bình Đại', address: 'Xã Thạnh Phước, Huyện Bình Đại, Bến Tre (10.1943, 106.6951)' },
  { locCode: 'LOC-AQ-BT-02', farmCode: 'FARM-BT-02', name: 'Khu Nuôi Tôm Thạnh Phú 02 (Bến Tre)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'shrimp_pond', province: 'Bến Tre', gpsLat: 9.9467, gpsLng: 106.5482, areaHa: 14.8, certStandard: 'BAP', coopName: 'HTX Thủy sản Thạnh Phú', address: 'Xã Giao Thạnh, Huyện Thạnh Phú, Bến Tre (9.9467, 106.5482)' },
  { locCode: 'LOC-AQ-CT-LAB', farmCode: 'FARM-CT-03', name: 'Trung tâm Lab HACCP & Vùng nuôi Thốt Nốt (Cần Thơ)', kind: 'lab', deptCode: 'DEPT-QA', sourceType: 'pangasius_pond', province: 'Cần Thơ', gpsLat: 10.2704, gpsLng: 105.5349, areaHa: 10.5, certStandard: 'ASC', coopName: 'HTX Cá tra Thốt Nốt', address: 'Phường Thới Thuận, Quận Thốt Nốt, Cần Thơ (10.2704, 105.5349)' },
  { locCode: 'LOC-AQ-BL-03', farmCode: 'FARM-BL-03', name: 'Trạm Sơ chế Lạnh Giá Rai & Vùng nuôi Bạc Liêu 03', kind: 'depot', deptCode: 'DEPT-COLD', sourceType: 'shrimp_pond', province: 'Bạc Liêu', gpsLat: 9.2361, gpsLng: 105.4589, areaHa: 21.0, certStandard: 'BAP', coopName: 'HTX Tôm Sạch Giá Rai', address: 'Phường Hộ Phòng, TX. Giá Rai, Bạc Liêu (9.2361, 105.4589)' },
];

const AGRO_LOCATIONS_AND_FARMS = [
  { locCode: 'LOC-AG-TG-01', farmCode: 'FARM-TG-01', name: 'Vùng trồng Sầu riêng Ri6 Cai Lậy 01 (Tiền Giang)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'durian_orchard', province: 'Tiền Giang', gpsLat: 10.3601, gpsLng: 106.1072, areaHa: 28.0, certStandard: 'GlobalGAP', coopName: 'HTX Sầu riêng Ngũ Hiệp — Cai Lậy', address: 'Xã Ngũ Hiệp, Huyện Cai Lậy, Tiền Giang (10.3601, 106.1072)' },
  { locCode: 'LOC-AG-TG-PLANT', farmCode: 'FARM-TG-02', name: 'Nhà máy Cấp đông Nông sản & Kho lạnh Mỹ Tho (Tiền Giang)', kind: 'warehouse', deptCode: 'DEPT-COLD', sourceType: 'dragonfruit_farm', province: 'Tiền Giang', gpsLat: 10.3596, gpsLng: 106.3324, areaHa: 18.5, certStandard: 'GlobalGAP', coopName: 'HTX Thanh long Chợ Gạo', address: 'KCN Mỹ Tho, TP. Mỹ Tho, Tiền Giang (10.3596, 106.3324)' },
  { locCode: 'LOC-AG-AIR-TSN', farmCode: 'FARM-TG-03', name: 'Kho Lạnh Hàng không Sân bay Tân Sơn Nhất (TCS)', kind: 'airport', deptCode: 'DEPT-COLD', sourceType: 'durian_orchard', province: 'TP.HCM', gpsLat: 10.8188, gpsLng: 106.6519, areaHa: 16.0, certStandard: 'VietGAP', coopName: 'HTX Sầu riêng Cái Bè', address: '46-48 Hậu Giang, Quận Tân Bình, TP.HCM (10.8188, 106.6519)' },
  { locCode: 'LOC-AG-PORT-CATLAI', farmCode: 'FARM-BT-AG01', name: 'Trạm Container Lạnh Cảng Cát Lái — CuuLong Agro', kind: 'port', deptCode: 'DEPT-COLD', sourceType: 'coconut_farm', province: 'TP.HCM', gpsLat: 10.7641, gpsLng: 106.7921, areaHa: 22.0, certStandard: 'GlobalGAP', coopName: 'HTX Dừa Xiêm Xanh Giồng Trôm', address: 'Cảng Cát Lái, TP. Thủ Đức, TP.HCM (10.7641, 106.7921)' },
  { locCode: 'LOC-AG-DT-01', farmCode: 'FARM-DT-AG01', name: 'Vùng trồng Xoài Cát Chu Cao Lãnh 01 (Đồng Tháp)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'mango_orchard', province: 'Đồng Tháp', gpsLat: 10.4618, gpsLng: 105.6329, areaHa: 25.0, certStandard: 'GlobalGAP', coopName: 'HTX Xoài Mỹ Xương — Cao Lãnh', address: 'Xã Mỹ Xương, Huyện Cao Lãnh, Đồng Tháp (10.4618, 105.6329)' },
  { locCode: 'LOC-AG-DT-02', farmCode: 'FARM-DT-AG02', name: 'Vùng trồng Xoài Cát Hòa Lộc Mỹ Hội (Đồng Tháp)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'mango_orchard', province: 'Đồng Tháp', gpsLat: 10.4912, gpsLng: 105.7104, areaHa: 19.5, certStandard: 'VietGAP', coopName: 'HTX Xoài Cao Lãnh Xanh', address: 'Xã Mỹ Hội, Huyện Cao Lãnh, Đồng Tháp (10.4912, 105.7104)' },
  { locCode: 'LOC-AG-BT-01', farmCode: 'FARM-BT-AG02', name: 'Vùng trồng Dừa Xiêm Xanh Châu Thành (Bến Tre)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'coconut_farm', province: 'Bến Tre', gpsLat: 10.2894, gpsLng: 106.3186, areaHa: 32.0, certStandard: 'GlobalGAP', coopName: 'HTX Dừa Hữu cơ Châu Thành', address: 'Xã Quới Sơn, Huyện Châu Thành, Bến Tre (10.2894, 106.3186)' },
  { locCode: 'LOC-AG-BT-02', farmCode: 'FARM-BT-AG03', name: 'Vùng trồng Sầu riêng Chợ Lách (Bến Tre)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'durian_orchard', province: 'Bến Tre', gpsLat: 10.2586, gpsLng: 106.1538, areaHa: 21.4, certStandard: 'VietGAP', coopName: 'HTX Trái cây Chợ Lách', address: 'Xã Sơn Định, Huyện Chợ Lách, Bến Tre (10.2586, 106.1538)' },
  { locCode: 'LOC-AG-VL-01', farmCode: 'FARM-VL-AG01', name: 'Vùng trồng Sầu riêng Trà Ôn (Vĩnh Long)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'durian_orchard', province: 'Vĩnh Long', gpsLat: 9.9708, gpsLng: 105.9214, areaHa: 17.8, certStandard: 'GlobalGAP', coopName: 'HTX Nông sản Lục Sĩ Thành', address: 'Xã Lục Sĩ Thành, Huyện Trà Ôn, Vĩnh Long (9.9708, 105.9214)' },
  { locCode: 'LOC-AG-VL-02', farmCode: 'FARM-VL-AG02', name: 'Trạm Sơ chế Mát Long Hồ (Vĩnh Long)', kind: 'depot', deptCode: 'DEPT-COLD', sourceType: 'mango_orchard', province: 'Vĩnh Long', gpsLat: 10.2284, gpsLng: 105.9675, areaHa: 14.5, certStandard: 'VietGAP', coopName: 'HTX Xoài An Bình', address: 'Xã An Bình, Huyện Long Hồ, Vĩnh Long (10.2284, 105.9675)' },
  { locCode: 'LOC-AG-TG-04', farmCode: 'FARM-TG-04', name: 'Vùng trồng Thanh long Ruột đỏ Chợ Gạo (Tiền Giang)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'dragonfruit_farm', province: 'Tiền Giang', gpsLat: 10.3821, gpsLng: 106.4628, areaHa: 24.0, certStandard: 'GlobalGAP', coopName: 'HTX Thanh long Mỹ Tịnh An', address: 'Xã Mỹ Tịnh An, Huyện Chợ Gạo, Tiền Giang (10.3821, 106.4628)' },
  { locCode: 'LOC-AG-TG-05', farmCode: 'FARM-TG-05', name: 'Vùng trồng Xoài Cát Hòa Lộc Cái Bè (Tiền Giang)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'mango_orchard', province: 'Tiền Giang', gpsLat: 10.3342, gpsLng: 105.9871, areaHa: 20.5, certStandard: 'GlobalGAP', coopName: 'HTX Xoài Cát Hòa Lộc', address: 'Xã Hòa Hưng, Huyện Cái Bè, Tiền Giang (10.3342, 105.9871)' },
  { locCode: 'LOC-AG-CT-01', farmCode: 'FARM-CT-AG01', name: 'Vùng trồng Sầu riêng Phong Điền (Cần Thơ)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'durian_orchard', province: 'Cần Thơ', gpsLat: 10.0024, gpsLng: 105.6682, areaHa: 15.2, certStandard: 'VietGAP', coopName: 'HTX Trái cây Phong Điền', address: 'Xã Mỹ Khánh, Huyện Phong Điền, Cần Thơ (10.0024, 105.6682)' },
  { locCode: 'LOC-AG-AG-01', farmCode: 'FARM-AG-AG01', name: 'Vùng trồng Xoài Keo Chợ Mới (An Giang)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'mango_orchard', province: 'An Giang', gpsLat: 10.5427, gpsLng: 105.4019, areaHa: 27.0, certStandard: 'GlobalGAP', coopName: 'HTX Xoài Ba Màu Chợ Mới', address: 'Xã Tấn Mỹ, Huyện Chợ Mới, An Giang (10.5427, 105.4019)' },
  { locCode: 'LOC-AG-BT-03', farmCode: 'FARM-BT-AG04', name: 'Vùng trồng Dừa Hạt Lớn Mỏ Cày Nam (Bến Tre)', kind: 'farm', deptCode: 'DEPT-FARM', sourceType: 'coconut_farm', province: 'Bến Tre', gpsLat: 10.1258, gpsLng: 106.3341, areaHa: 29.5, certStandard: 'GlobalGAP', coopName: 'HTX Dừa Mỏ Cày Nam', address: 'Xã Định Thủy, Huyện Mỏ Cày Nam, Bến Tre (10.1258, 106.3341)' },
  { locCode: 'LOC-AG-PORT-CAIMEP', farmCode: 'FARM-TG-06', name: 'Bãi Xuất Cảng Cái Mép — Nông sản Cấp đông', kind: 'port', deptCode: 'DEPT-COLD', sourceType: 'dragonfruit_farm', province: 'Bà Rịa - Vũng Tàu', gpsLat: 10.5271, gpsLng: 107.0198, areaHa: 13.0, certStandard: 'GlobalGAP', coopName: 'HTX Thanh long Gò Công Tây', address: 'KCN Cái Mép, TX. Phú Mỹ, Bà Rịa - Vũng Tàu (10.5271, 107.0198)' },
];

const AQUA_SKUS = [
  { skuCode: 'SKU-AQ-VANNAMEI-3140', name: 'Tôm Thẻ PDTO IQF Size 31/40 Xuất khẩu EU', category: 'shrimp_iqf', targetTempC: -18, shelfLifeDays: 540, uom: 'carton_10kg', exportPriceUsd: 11.8, unitCost: 8.4, standardMarket: 'EU' },
  { skuCode: 'SKU-AQ-VANNAMEI-2125', name: 'Tôm Thẻ HOSO IQF Size 21/25 Xuất khẩu Nhật Bản', category: 'shrimp_iqf', targetTempC: -18, shelfLifeDays: 540, uom: 'carton_10kg', exportPriceUsd: 13.2, unitCost: 9.5, standardMarket: 'JP' },
  { skuCode: 'SKU-AQ-VANNAMEI-4150', name: 'Tôm Thẻ PUD IQF Size 41/50 Xuất khẩu Mỹ', category: 'shrimp_iqf', targetTempC: -18, shelfLifeDays: 540, uom: 'carton_10kg', exportPriceUsd: 10.6, unitCost: 7.7, standardMarket: 'US' },
  { skuCode: 'SKU-AQ-NOBASHI-1620', name: 'Tôm Nobashi Ebi IQF Size 16/20 Chuẩn Nhật', category: 'shrimp_iqf', targetTempC: -18, shelfLifeDays: 365, uom: 'carton_10kg', exportPriceUsd: 14.9, unitCost: 10.6, standardMarket: 'JP' },
  { skuCode: 'SKU-AQ-BLACKTIGER-1315', name: 'Tôm Sú Sinh thái HOSO Size 13/15 ASC', category: 'shrimp_iqf', targetTempC: -18, shelfLifeDays: 540, uom: 'carton_10kg', exportPriceUsd: 17.5, unitCost: 12.8, standardMarket: 'EU' },
  { skuCode: 'SKU-AQ-BLACKTIGER-1620', name: 'Tôm Sú Bóc vỏ PDTO IQF Size 16/20', category: 'shrimp_iqf', targetTempC: -18, shelfLifeDays: 540, uom: 'carton_10kg', exportPriceUsd: 16.2, unitCost: 11.9, standardMarket: 'KR' },
  { skuCode: 'SKU-AQ-PANGASIUS-170220', name: 'Phi-lê Cá tra Trắng IQF 170-220g (10% Mạ băng)', category: 'pangasius_fillet', targetTempC: -18, shelfLifeDays: 720, uom: 'carton_10kg', exportPriceUsd: 3.45, unitCost: 2.55, standardMarket: 'EU' },
  { skuCode: 'SKU-AQ-PANGASIUS-220UP', name: 'Phi-lê Cá tra Xuất khẩu Mỹ 220g+ (Không phốt phát)', category: 'pangasius_fillet', targetTempC: -18, shelfLifeDays: 720, uom: 'carton_10kg', exportPriceUsd: 3.85, unitCost: 2.82, standardMarket: 'US' },
  { skuCode: 'SKU-AQ-PANGASIUS-PORTION', name: 'Cá tra Cắt khúc Portion IQF 140g Chuẩn Siêu thị', category: 'pangasius_fillet', targetTempC: -18, shelfLifeDays: 540, uom: 'carton_10kg', exportPriceUsd: 4.15, unitCost: 3.05, standardMarket: 'EU' },
  { skuCode: 'SKU-AQ-RING-SHRIMP', name: 'Tôm Luộc Ring IQF Ăn liền Kèm Sốt Xuất khẩu', category: 'shrimp_iqf', targetTempC: -18, shelfLifeDays: 365, uom: 'carton_10kg', exportPriceUsd: 15.4, unitCost: 11.1, standardMarket: 'US' },
  { skuCode: 'SKU-AQ-SKEWER-SHRIMP', name: 'Tôm Xiên Que IQF Tẩm Gia vị Thảo mộc', category: 'shrimp_iqf', targetTempC: -18, shelfLifeDays: 365, uom: 'carton_10kg', exportPriceUsd: 14.1, unitCost: 10.2, standardMarket: 'KR' },
  { skuCode: 'SKU-AQ-PANGASIUS-CN', name: 'Cá tra Xẻ bướm Cấp đông IQF Thị trường Trung Quốc', category: 'pangasius_fillet', targetTempC: -18, shelfLifeDays: 540, uom: 'pallet', exportPriceUsd: 2.95, unitCost: 2.22, standardMarket: 'CN' },
  { skuCode: 'SKU-AQ-TEMPURA-SHRIMP', name: 'Tôm Tẩm Bột Tempura Đông lạnh Xuất khẩu Nhật', category: 'shrimp_iqf', targetTempC: -18, shelfLifeDays: 365, uom: 'carton_10kg', exportPriceUsd: 13.6, unitCost: 9.8, standardMarket: 'JP' },
  { skuCode: 'SKU-AQ-VANNAMEI-DOM', name: 'Tôm Thẻ Cấp đông Khay 500g Nội địa Chuỗi Siêu thị', category: 'shrimp_iqf', targetTempC: -18, shelfLifeDays: 365, uom: 'kg', exportPriceUsd: 9.2, unitCost: 6.9, standardMarket: 'DOMESTIC' },
];

const AGRO_SKUS = [
  { skuCode: 'SKU-AG-DURIAN-RI6-IQF', name: 'Cơm Sầu riêng Ri6 Tách múi Cấp đông IQF (-18°C)', category: 'durian_frozen', targetTempC: -18, shelfLifeDays: 540, uom: 'carton_10kg', exportPriceUsd: 9.6, unitCost: 6.8, standardMarket: 'CN' },
  { skuCode: 'SKU-AG-DURIAN-MONTHONG', name: 'Sầu riêng Monthong Cấp đông Nitơ lỏng Xuất khẩu', category: 'durian_frozen', targetTempC: -18, shelfLifeDays: 540, uom: 'carton_10kg', exportPriceUsd: 11.4, unitCost: 8.1, standardMarket: 'US' },
  { skuCode: 'SKU-AG-MANGO-CHEEK-IQF', name: 'Xoài Cát Chu Cắt má Cấp đông IQF Cao Lãnh', category: 'mango_iqf', targetTempC: -18, shelfLifeDays: 540, uom: 'carton_10kg', exportPriceUsd: 3.6, unitCost: 2.55, standardMarket: 'EU' },
  { skuCode: 'SKU-AG-MANGO-DICE-IQF', name: 'Xoài Cát Hòa Lộc Cắt hạt lựu IQF 15x15mm', category: 'mango_iqf', targetTempC: -18, shelfLifeDays: 540, uom: 'carton_10kg', exportPriceUsd: 3.9, unitCost: 2.75, standardMarket: 'JP' },
  { skuCode: 'SKU-AG-DRAGON-RED-CHILL', name: 'Thanh long Ruột đỏ Tươi Bảo quản Mát 3°C (Air/Reefer)', category: 'dragonfruit_chilled', targetTempC: 3, shelfLifeDays: 28, uom: 'carton_10kg', exportPriceUsd: 2.85, unitCost: 1.95, standardMarket: 'EU' },
  { skuCode: 'SKU-AG-COCONUT-DIAMOND', name: 'Dừa Xiêm Xanh Gọt Kim cương Mát 3°C Bến Tre', category: 'coconut_chilled', targetTempC: 3, shelfLifeDays: 45, uom: 'carton_10kg', exportPriceUsd: 2.4, unitCost: 1.65, standardMarket: 'US' },
  { skuCode: 'SKU-AG-DURIAN-PUREE', name: 'Sầu riêng Xay nhuyễn Puree IQF Làm bánh Xuất khẩu', category: 'durian_frozen', targetTempC: -18, shelfLifeDays: 540, uom: 'carton_10kg', exportPriceUsd: 7.8, unitCost: 5.5, standardMarket: 'KR' },
  { skuCode: 'SKU-AG-MANGO-PUREE', name: 'Xoài Cát Chu Puree Đông lạnh Brix >= 16%', category: 'mango_iqf', targetTempC: -18, shelfLifeDays: 540, uom: 'pallet', exportPriceUsd: 3.1, unitCost: 2.2, standardMarket: 'EU' },
  { skuCode: 'SKU-AG-DRAGON-WHITE-CHILL', name: 'Thanh long Ruột trắng Chợ Gạo Bảo quản Mát 4°C', category: 'dragonfruit_chilled', targetTempC: 4, shelfLifeDays: 30, uom: 'carton_10kg', exportPriceUsd: 2.35, unitCost: 1.62, standardMarket: 'CN' },
  { skuCode: 'SKU-AG-COCONUT-WATER-IQF', name: 'Nước Dừa Tươi Bến Tre Cấp đông Nhanh Xuất khẩu', category: 'coconut_chilled', targetTempC: -18, shelfLifeDays: 365, uom: 'pallet', exportPriceUsd: 2.1, unitCost: 1.48, standardMarket: 'JP' },
];

const AQUA_SUPPLIERS = [
  { code: 'SUP-HTX-MYXUYEN-01', name: 'HTX Nuôi trồng Thủy sản Mỹ Xuyên (Sóc Trăng)', supplierType: 'cooperative', rating: 'A', contactName: 'Ông Nguyễn Văn Bảy', contactPhone: '0918201001', contactEmail: 'htx.myxuyen@cuulong-partner.example.invalid' },
  { code: 'SUP-HTX-NAMCAN-02', name: 'HTX Tôm Sinh thái Rừng Đước Năm Căn', supplierType: 'cooperative', rating: 'A', contactName: 'Ông Trần Hoàng Tấn', contactPhone: '0918201002', contactEmail: 'htx.namcan@cuulong-partner.example.invalid' },
  { code: 'SUP-HTX-HOABINH-03', name: 'HTX Tôm Công nghệ cao Hòa Bình Bạc Liêu', supplierType: 'cooperative', rating: 'A', contactName: 'Bà Lê Thị Hồng', contactPhone: '0918201003', contactEmail: 'htx.hoabinh@cuulong-partner.example.invalid' },
  { code: 'SUP-HTX-CHAUPHU-04', name: 'HTX Cá tra Xuất khẩu Châu Phú An Giang', supplierType: 'cooperative', rating: 'A', contactName: 'Ông Võ Minh Tâm', contactPhone: '0918201004', contactEmail: 'htx.chauphu@cuulong-partner.example.invalid' },
  { code: 'SUP-HTX-HONGNGU-05', name: 'HTX Thủy sản Hồng Ngự Đồng Tháp', supplierType: 'cooperative', rating: 'B', contactName: 'Ông Phạm Quốc Cường', contactPhone: '0918201005', contactEmail: 'htx.hongngu@cuulong-partner.example.invalid' },
  { code: 'SUP-COLD-NH3-06', name: 'Công ty TNHH Cơ điện Lạnh NH3 Miền Tây (Mycom/Bitzer)', supplierType: 'cold_parts_vendor', rating: 'A', contactName: 'Kỹ sư Đinh Văn Hùng', contactPhone: '0918201006', contactEmail: 'service.nh3@cuulong-partner.example.invalid' },
  { code: 'SUP-PACK-CT-07', name: 'Công ty CP Bao bì Carton Lạnh Cần Thơ', supplierType: 'packaging_vendor', rating: 'A', contactName: 'Bà Mai Ngọc Lan', contactPhone: '0918201007', contactEmail: 'sales.packct@cuulong-partner.example.invalid' },
  { code: 'SUP-LOG-MEKONG-08', name: 'Công ty Vận tải Container Lạnh Mekong Reefer', supplierType: 'logistics_partner', rating: 'A', contactName: 'Ông Huỳnh Thế Vũ', contactPhone: '0918201008', contactEmail: 'ops.mekongreefer@cuulong-partner.example.invalid' },
  { code: 'SUP-FRM-VINHCHAU-09', name: 'Trang trại Tôm Sạch Vĩnh Châu (Hộ ông Lâm Minh)', supplierType: 'farmer', rating: 'A', contactName: 'Ông Lâm Minh Đức', contactPhone: '0918201009', contactEmail: 'farm.vinhchau@cuulong-partner.example.invalid' },
  { code: 'SUP-FRM-DAMDOI-10', name: 'Hộ nuôi Tôm Thẻ Đầm Dơi Cà Mau', supplierType: 'farmer', rating: 'B', contactName: 'Ông Trương Văn Hải', contactPhone: '0918201010', contactEmail: 'farm.damdoi@cuulong-partner.example.invalid' },
  { code: 'SUP-FRM-BINHDAI-11', name: 'HTX Tôm Biển Bình Đại Bến Tre', supplierType: 'cooperative', rating: 'A', contactName: 'Bà Ngô Thị Thu', contactPhone: '0918201011', contactEmail: 'htx.binhdai@cuulong-partner.example.invalid' },
  { code: 'SUP-COLD-IOT-12', name: 'Công ty Thiết bị Cảm biến PT100 & SCADA Delta', supplierType: 'cold_parts_vendor', rating: 'A', contactName: 'Ông Bùi Quang Huy', contactPhone: '0918201012', contactEmail: 'scada.delta@cuulong-partner.example.invalid' },
  { code: 'SUP-PACK-PA-13', name: 'Công ty Bao bì Hút chân không PA/PE Miền Nam', supplierType: 'packaging_vendor', rating: 'B', contactName: 'Bà Vũ Thanh Vân', contactPhone: '0918201013', contactEmail: 'sales.pape@cuulong-partner.example.invalid' },
  { code: 'SUP-LOG-CAIMEP-14', name: 'Đại lý Hàng hải & Container Lạnh Cái Mép Line', supplierType: 'logistics_partner', rating: 'A', contactName: 'Ông Đỗ Thành Nam', contactPhone: '0918201014', contactEmail: 'booking.caimep@cuulong-partner.example.invalid' },
  { code: 'SUP-FRM-THANHBINH-15', name: 'HTX Cá tra Sạch Thanh Bình Đồng Tháp', supplierType: 'cooperative', rating: 'B', contactName: 'Ông Nguyễn Tấn Lực', contactPhone: '0918201015', contactEmail: 'htx.thanhbinh@cuulong-partner.example.invalid' },
];

const AGRO_SUPPLIERS = [
  { code: 'SUP-HTX-CAILAY-01', name: 'HTX Sầu riêng Ngũ Hiệp — Cai Lậy (Tiền Giang)', supplierType: 'cooperative', rating: 'A', contactName: 'Ông Nguyễn Văn Năm', contactPhone: '0919302001', contactEmail: 'htx.cailay@cuulong-partner.example.invalid' },
  { code: 'SUP-HTX-CAOLANH-02', name: 'HTX Xoài Mỹ Xương — Cao Lãnh (Đồng Tháp)', supplierType: 'cooperative', rating: 'A', contactName: 'Ông Võ Việt Hưng', contactPhone: '0919302002', contactEmail: 'htx.caolanh@cuulong-partner.example.invalid' },
  { code: 'SUP-HTX-CHOGAO-03', name: 'HTX Thanh long Chợ Gạo (Tiền Giang)', supplierType: 'cooperative', rating: 'A', contactName: 'Bà Trần Thị Hoa', contactPhone: '0919302003', contactEmail: 'htx.chogao@cuulong-partner.example.invalid' },
  { code: 'SUP-HTX-BENTRE-04', name: 'HTX Dừa Xiêm Xanh Hữu cơ Châu Thành (Bến Tre)', supplierType: 'cooperative', rating: 'A', contactName: 'Ông Lê Văn Tư', contactPhone: '0919302004', contactEmail: 'htx.duabentre@cuulong-partner.example.invalid' },
  { code: 'SUP-COLD-AGRO-05', name: 'Công ty Kỹ thuật Kho mát & Cấp đông Nitơ lỏng Sài Gòn', supplierType: 'cold_parts_vendor', rating: 'A', contactName: 'Ông Phan Văn Khanh', contactPhone: '0919302005', contactEmail: 'tech.ln2@cuulong-partner.example.invalid' },
  { code: 'SUP-PACK-AGRO-06', name: 'Công ty Bao bì Nông sản Xuất khẩu Tiền Giang', supplierType: 'packaging_vendor', rating: 'A', contactName: 'Bà Lý Mỹ Linh', contactPhone: '0919302006', contactEmail: 'pack.tiengiang@cuulong-partner.example.invalid' },
  { code: 'SUP-LOG-AIR-07', name: 'Công ty Giao nhận Chuỗi lạnh Hàng không Tân Sơn Nhất', supplierType: 'logistics_partner', rating: 'A', contactName: 'Ông Đặng Quốc Trung', contactPhone: '0919302007', contactEmail: 'aircold.tsn@cuulong-partner.example.invalid' },
  { code: 'SUP-FRM-TRAON-08', name: 'HTX Sầu riêng Lục Sĩ Thành Trà Ôn (Vĩnh Long)', supplierType: 'cooperative', rating: 'B', contactName: 'Ông Huỳnh Văn Sơn', contactPhone: '0919302008', contactEmail: 'htx.traon@cuulong-partner.example.invalid' },
  { code: 'SUP-FRM-CHOLACH-09', name: 'Trang trại Trái cây Chợ Lách Bến Tre', supplierType: 'farmer', rating: 'A', contactName: 'Ông Phạm Thành Đạt', contactPhone: '0919302009', contactEmail: 'farm.cholach@cuulong-partner.example.invalid' },
  { code: 'SUP-FRM-CHOMOI-10', name: 'HTX Xoài Ba Màu Chợ Mới An Giang', supplierType: 'cooperative', rating: 'B', contactName: 'Bà Nguyễn Thị Thắm', contactPhone: '0919302010', contactEmail: 'htx.chomoi@cuulong-partner.example.invalid' },
];

const AQUA_BUYERS = [
  { code: 'BUY-EU-HAMBURG-01', name: 'NordSee Seafood Imports GmbH (Hamburg)', country: 'Germany', marketZone: 'EU', incotermDefault: 'CIF', creditLimitUsd: 850000, contactEmail: 'procurement@nordsee-imports.example.invalid' },
  { code: 'BUY-EU-ROTTERDAM-02', name: 'Delta Mare Frozen Foods B.V. (Rotterdam)', country: 'Netherlands', marketZone: 'EU', incotermDefault: 'CIF', creditLimitUsd: 720000, contactEmail: 'buying@deltamare.example.invalid' },
  { code: 'BUY-JP-TOKYO-03', name: 'Kuroshio Marine Foods Co., Ltd. (Tokyo)', country: 'Japan', marketZone: 'JP', incotermDefault: 'CFR', creditLimitUsd: 950000, contactEmail: 'import@kuroshio-foods.example.invalid' },
  { code: 'BUY-JP-OSAKA-04', name: 'Kansai Ebi Trading Corp. (Osaka)', country: 'Japan', marketZone: 'JP', incotermDefault: 'FOB', creditLimitUsd: 640000, contactEmail: 'trade@kansaiebi.example.invalid' },
  { code: 'BUY-US-LA-05', name: 'Pacific Crest Seafood Distributors LLC (Los Angeles)', country: 'United States', marketZone: 'US', incotermDefault: 'DDP', creditLimitUsd: 1100000, contactEmail: 'sourcing@pacificcrest.example.invalid' },
  { code: 'BUY-US-HOUSTON-06', name: 'Gulf Coast Aqua Partners Inc. (Houston)', country: 'United States', marketZone: 'US', incotermDefault: 'CIF', creditLimitUsd: 780000, contactEmail: 'orders@gulfcoastaqua.example.invalid' },
  { code: 'BUY-KR-BUSAN-07', name: 'Busan Cold Ocean Co., Ltd. (Busan)', country: 'South Korea', marketZone: 'KR', incotermDefault: 'CFR', creditLimitUsd: 540000, contactEmail: 'import@busancold.example.invalid' },
  { code: 'BUY-EU-ANTWERP-08', name: 'Scheldt Fine Fish NV (Antwerp)', country: 'Belgium', marketZone: 'EU', incotermDefault: 'CIF', creditLimitUsd: 610000, contactEmail: 'purchasing@scheldtfish.example.invalid' },
  { code: 'BUY-CN-SHANGHAI-09', name: 'East Sea Cold-Chain Trading Ltd. (Shanghai)', country: 'China', marketZone: 'CN', incotermDefault: 'CFR', creditLimitUsd: 690000, contactEmail: 'import@eastseacold.example.invalid' },
  { code: 'BUY-EU-MARSEILLE-10', name: 'Méditerranée Surgelés SAS (Marseille)', country: 'France', marketZone: 'EU', incotermDefault: 'CIF', creditLimitUsd: 580000, contactEmail: 'achats@medsurgeles.example.invalid' },
  { code: 'BUY-KR-INCHEON-11', name: 'HanRiver Seafood Retail Corp. (Incheon)', country: 'South Korea', marketZone: 'KR', incotermDefault: 'FOB', creditLimitUsd: 490000, contactEmail: 'trade@hanriverseafood.example.invalid' },
  { code: 'BUY-VN-SAIGON-12', name: 'Hệ thống Siêu thị Chuỗi lạnh Sài Gòn Mart', country: 'Vietnam', marketZone: 'VN', incotermDefault: 'DDP', creditLimitUsd: 350000, contactEmail: 'fresh@saigonmart.example.invalid' },
];

const AGRO_BUYERS = [
  { code: 'BUY-CN-GUANGZHOU-01', name: 'Lingnan Tropical Fruit Cold-Chain Ltd. (Guangzhou)', country: 'China', marketZone: 'CN', incotermDefault: 'CIF', creditLimitUsd: 920000, contactEmail: 'import@lingnanfruit.example.invalid' },
  { code: 'BUY-EU-AMSTERDAM-02', name: 'Oranje Exotic Produce B.V. (Amsterdam)', country: 'Netherlands', marketZone: 'EU', incotermDefault: 'CIF', creditLimitUsd: 640000, contactEmail: 'buying@oranjeexotic.example.invalid' },
  { code: 'BUY-JP-YOKOHAMA-03', name: 'Sakura Fresh & Frozen Produce KK (Yokohama)', country: 'Japan', marketZone: 'JP', incotermDefault: 'CFR', creditLimitUsd: 560000, contactEmail: 'sourcing@sakuraproduce.example.invalid' },
  { code: 'BUY-US-OAKLAND-04', name: 'Golden Gate Tropical Foods Inc. (Oakland)', country: 'United States', marketZone: 'US', incotermDefault: 'DDP', creditLimitUsd: 780000, contactEmail: 'import@ggtropical.example.invalid' },
  { code: 'BUY-KR-SEOUL-05', name: 'Seoul Tropica Cold Logistics Co. (Seoul)', country: 'South Korea', marketZone: 'KR', incotermDefault: 'CFR', creditLimitUsd: 470000, contactEmail: 'buying@seoultropica.example.invalid' },
  { code: 'BUY-CN-SHENZHEN-06', name: 'Shenzhen Qianhai Fruit Hub Co. (Shenzhen)', country: 'China', marketZone: 'CN', incotermDefault: 'FOB', creditLimitUsd: 680000, contactEmail: 'trade@qianhaifruit.example.invalid' },
  { code: 'BUY-EU-FRANKFURT-07', name: 'RheinMain AirFresh GmbH (Frankfurt)', country: 'Germany', marketZone: 'EU', incotermDefault: 'DDP', creditLimitUsd: 520000, contactEmail: 'aircargo@rheinmainfresh.example.invalid' },
  { code: 'BUY-VN-HANOI-08', name: 'Chuỗi Phân phối Trái cây Sạch Bắc Nam', country: 'Vietnam', marketZone: 'VN', incotermDefault: 'DDP', creditLimitUsd: 310000, contactEmail: 'buying@bacnamfruit.example.invalid' },
];

function buildAssetsForOrg(orgId, count, locations) {
  const isAqua = orgId === 'cuulong-aqua';
  const assets = [];
  if (isAqua) {
    // Guaranteed flagship assets first (including Thread 2 CHILLER-CT-IQF-02)
    assets.push(
      { code: 'CHILLER-CT-IQF-01', name: 'Cụm Máy nén Lạnh NH3 IQF-01 (Kho Trà Nóc -18°C)', kind: 'cold-chiller', locCode: 'LOC-AQ-CT-PLANT', deptCode: 'DEPT-PLANT', custodianKey: 'ot1', profile: 'chiller_normal', targetTempC: -18.5, metricName: 'temperature', unit: 'Cel' },
      { code: 'CHILLER-CT-IQF-02', name: 'Cụm Máy nén Lạnh NH3 IQF-02 (Kho Trà Nóc -18°C — Cảnh báo)', kind: 'cold-chiller', locCode: 'LOC-AQ-CT-PLANT', deptCode: 'DEPT-PLANT', custodianKey: 'ot1', profile: 'chiller_excursion', targetTempC: -18.0, metricName: 'temperature', unit: 'Cel' },
      { code: 'REEFER-AQ-65C20819', name: 'Container Lạnh 40RF Xe 65C-208.19 (Tuyến Cần Thơ — Cái Mép)', kind: 'reefer-container', locCode: 'LOC-AQ-PORT-CAIMEP', deptCode: 'DEPT-COLD', custodianKey: 'driver1', profile: 'reefer_frozen', targetTempC: -18.5, metricName: 'temperature', unit: 'Cel' },
      { code: 'REEFER-AQ-65C31542', name: 'Container Lạnh 40RF Xe 65C-315.42 (Tuyến Sóc Trăng — Cát Lái)', kind: 'reefer-container', locCode: 'LOC-AQ-PORT-CATLAI', deptCode: 'DEPT-COLD', custodianKey: 'driver2', profile: 'reefer_frozen', targetTempC: -18.2, metricName: 'temperature', unit: 'Cel' },
      { code: 'POND-SENSOR-ST01-DO', name: 'Trạm Cảm biến Ao nuôi Mỹ Xuyên 01 (DO/pH/Độ mặn)', kind: 'pond-sensor', locCode: 'LOC-AQ-ST-01', deptCode: 'DEPT-FARM', custodianKey: 'farm_sup1', profile: 'pond_do', targetTempC: 28.5, metricName: 'dissolved_oxygen', unit: 'mg/L' },
    );
    for (let i = assets.length; i < count; i += 1) {
      const loc = locations[i % locations.length];
      const mod = i % 3;
      if (mod === 0) {
        assets.push({
          code: `CHILLER-AQ-${pad(i + 1, 2)}`,
          name: `Buồng Lạnh IQF Số ${pad(i + 1, 2)} (${loc.province})`,
          kind: 'cold-chiller',
          locCode: loc.locCode,
          deptCode: 'DEPT-PLANT',
          custodianKey: 'ot1',
          profile: 'chiller_normal',
          targetTempC: -18.5,
          metricName: 'temperature',
          unit: 'Cel',
        });
      } else if (mod === 1) {
        assets.push({
          code: `REEFER-AQ-${pad(i + 1, 2)}`,
          name: `Container Lạnh 40RF #${pad(i + 1, 2)} (${loc.province})`,
          kind: 'reefer-container',
          locCode: loc.locCode,
          deptCode: 'DEPT-COLD',
          custodianKey: i % 2 === 0 ? 'driver1' : 'driver2',
          profile: 'reefer_frozen',
          targetTempC: -18.0,
          metricName: 'temperature',
          unit: 'Cel',
        });
      } else {
        const subMetric = i % 6 === 2 ? { metricName: 'dissolved_oxygen', unit: 'mg/L', profile: 'pond_do' }
          : { metricName: 'ph', unit: 'pH', profile: 'pond_ph' };
        assets.push({
          code: `POND-IOT-AQ-${pad(i + 1, 2)}`,
          name: `Cảm biến Quan trắc Ao nuôi #${pad(i + 1, 2)} (${loc.province})`,
          kind: 'pond-sensor',
          locCode: loc.locCode,
          deptCode: 'DEPT-FARM',
          custodianKey: 'farm_sup1',
          profile: subMetric.profile,
          targetTempC: 28.5,
          metricName: subMetric.metricName,
          unit: subMetric.unit,
        });
      }
    }
  } else {
    assets.push(
      { code: 'CHILLER-AG-MT-01', name: 'Buồng Cấp đông Nitơ lỏng Mỹ Tho 01 (-18°C)', kind: 'cold-chiller', locCode: 'LOC-AG-TG-PLANT', deptCode: 'DEPT-PLANT', custodianKey: 'ot1', profile: 'chiller_normal', targetTempC: -18.2, metricName: 'temperature', unit: 'Cel' },
      { code: 'CHILLER-AG-MT-02', name: 'Kho Mát Trái cây Mỹ Tho 02 (2–4°C)', kind: 'cold-chiller', locCode: 'LOC-AG-TG-PLANT', deptCode: 'DEPT-COLD', custodianKey: 'wh1', profile: 'reefer_chilled', targetTempC: 3.0, metricName: 'temperature', unit: 'Cel' },
      { code: 'REEFER-AG-63C11825', name: 'Container Lạnh 40RF Xe 63C-118.25 (Mỹ Tho — Cát Lái)', kind: 'reefer-container', locCode: 'LOC-AG-PORT-CATLAI', deptCode: 'DEPT-COLD', custodianKey: 'driver1', profile: 'reefer_chilled', targetTempC: 3.2, metricName: 'temperature', unit: 'Cel' },
      { code: 'ORCHARD-IOT-TG01', name: 'Trạm Thời tiết & Độ ẩm Đất Vườn Sầu riêng Cai Lậy 01', kind: 'orchard-sensor', locCode: 'LOC-AG-TG-01', deptCode: 'DEPT-FARM', custodianKey: 'farm_sup1', profile: 'orchard_temp', targetTempC: 29.0, metricName: 'temperature', unit: 'Cel' },
    );
    for (let i = assets.length; i < count; i += 1) {
      const loc = locations[i % locations.length];
      const mod = i % 3;
      if (mod === 0) {
        assets.push({
          code: `CHILLER-AG-${pad(i + 1, 2)}`,
          name: `Kho Lạnh Nông sản #${pad(i + 1, 2)} (${loc.province})`,
          kind: 'cold-chiller',
          locCode: loc.locCode,
          deptCode: 'DEPT-PLANT',
          custodianKey: 'ot1',
          profile: i % 2 === 0 ? 'chiller_normal' : 'reefer_chilled',
          targetTempC: i % 2 === 0 ? -18.0 : 3.0,
          metricName: 'temperature',
          unit: 'Cel',
        });
      } else if (mod === 1) {
        assets.push({
          code: `REEFER-AG-${pad(i + 1, 2)}`,
          name: `Container Lạnh Trái cây #${pad(i + 1, 2)} (${loc.province})`,
          kind: 'reefer-container',
          locCode: loc.locCode,
          deptCode: 'DEPT-COLD',
          custodianKey: 'driver1',
          profile: i % 2 === 0 ? 'reefer_chilled' : 'reefer_frozen',
          targetTempC: i % 2 === 0 ? 3.2 : -18.0,
          metricName: 'temperature',
          unit: 'Cel',
        });
      } else {
        assets.push({
          code: `ORCHARD-IOT-AG-${pad(i + 1, 2)}`,
          name: `Cảm biến Vườn trồng Nông sản #${pad(i + 1, 2)} (${loc.province})`,
          kind: 'orchard-sensor',
          locCode: loc.locCode,
          deptCode: 'DEPT-FARM',
          custodianKey: 'farm_sup1',
          profile: 'orchard_temp',
          targetTempC: 29.0,
          metricName: 'temperature',
          unit: 'Cel',
        });
      }
    }
  }
  return assets;
}

export function buildTelemetrySeriesForAsset(assetSpec, pointCount, now = new Date()) {
  const totalHours = 14 * 24; // 14 days
  const stepHours = totalHours / Math.max(1, pointCount);
  const points = [];
  const excursionTail = [-18.4, -18.2, -17.9, -15.1, -11.6, -9.2];

  for (let i = 0; i < pointCount; i += 1) {
    const wave = Math.sin((i + 1) * 0.7) * 0.35 + Math.cos((i + 3) * 0.3) * 0.15;
    let value;
    let quality = 'good';
    if (assetSpec.profile === 'chiller_excursion') {
      const tailOffset = i - (pointCount - excursionTail.length);
      if (tailOffset >= 0) {
        value = excursionTail[tailOffset];
        quality = value > -12.0 ? 'suspect' : 'good';
      } else {
        value = round2(-18.4 + wave * 0.4);
      }
    } else if (assetSpec.profile === 'chiller_normal' || assetSpec.profile === 'reefer_frozen') {
      value = round2((assetSpec.targetTempC ?? -18.3) + wave * 0.45);
    } else if (assetSpec.profile === 'reefer_chilled') {
      value = round2((assetSpec.targetTempC ?? 3.1) + wave * 0.6);
    } else if (assetSpec.profile === 'pond_do') {
      value = round2(6.4 + wave * 0.8);
    } else if (assetSpec.profile === 'pond_ph') {
      value = round2(7.85 + wave * 0.25);
    } else {
      value = round2(28.8 + wave * 1.4);
    }

    const hoursAgo = assetSpec.profile === 'chiller_excursion' && i >= pointCount - excursionTail.length
      ? (pointCount - 1 - i) * 1.0 // Last 6 excursion readings spaced 1h apart up to now
      : Math.max(0.5, (pointCount - 1 - i) * stepHours);

    points.push({
      metricName: assetSpec.metricName || 'temperature',
      numericValue: value,
      unit: assetSpec.unit || 'Cel',
      quality,
      observedAt: isoDateTimeOffset(now, -hoursAgo),
    });
  }
  return points;
}

function buildParaDocsForOrg(orgId, count) {
  const isAqua = orgId === 'cuulong-aqua';
  const baseDocs = isAqua
    ? [
        {
          code: 'SOP-HACCP-COLD-EXCURSION-01',
          title: 'SOP HACCP Xử lý Sự cố Vượt ngưỡng Nhiệt độ Kho lạnh -18°C & Cách ly MKT',
          paraSpace: 'areas',
          tags: 'haccp,cold-excursion,mkt,quarantine,nh3,chiller,lot-cl-aq-hold-01',
          status: 'active',
          deptCode: 'DEPT-QA',
          ownerKey: 'qa_mgr',
          summary: 'Quy trình chuẩn HACCP xử lý khi cụm máy nén IQF vượt ngưỡng -12°C: cách ly hold_mkt, lập CAPA, mở lệnh CMMS và đánh giá bồi thường M-of-N.',
          contentMarkdown: [
            '# SOP-HACCP-COLD-EXCURSION-01 — Xử lý Vượt ngưỡng Nhiệt độ Kho lạnh -18°C',
            '1. **Ngưỡng CCP Kho lạnh Thủy sản IQF**: Nhiệt độ chuẩn <= -18.0°C; ngưỡng cảnh báo sớm -15.0°C; ngưỡng vi phạm CCP > -12.0°C.',
            '2. **Hành động khẩn cấp khi nhiệt độ > -12.0°C (ví dụ CHILLER-CT-IQF-02 đạt -9.2°C)**:',
            '   - Lập tức cách ly toàn bộ lô chịu ảnh hưởng (ví dụ LOT-CL-AQ-HOLD-01) sang trạng thái `hold_mkt` trên WMS FEFO.',
            '   - Mở sự cố `latticeIncidentCases`, tạo phiếu CAPA `latticeCustomQaDeviations` và lệnh bảo trì khẩn CMMS `latticeCustomWorkOrders` giao Kỹ sư OT kiểm tra van tiết lưu NH3.',
            '   - Tuyệt đối không xuất kho FEFO hoặc đóng container đối với lô đang `hold_mkt` cho đến khi QA Manager xác nhận kết quả vi sinh đạt EU-EFSA.',
            '3. **Đối soát Đối tác & Phê duyệt M-of-N**: Hồ sơ bồi thường >= 100 triệu VND phải qua phê duyệt M-of-N (tối thiểu 2/3 chữ ký: Giám đốc, QA Manager, Tài chính).',
          ].join('\n'),
        },
        {
          code: 'SOP-ASC-SHRIMP-TRACE-02',
          title: 'Quy trình Truy xuất Nguồn gốc Tôm Thẻ ASC Từ Ao nuôi đến Cảng Cái Mép',
          paraSpace: 'areas',
          tags: 'asc,traceability,farm-to-port,vannamei,eu-efsa,pki',
          status: 'active',
          deptCode: 'DEPT-FARM',
          ownerKey: 'farm_sup1',
          summary: 'Chuẩn hóa mã lô từ vùng nuôi Mỹ Xuyên (FARM-ST-01) qua thu hoạch, cấp đông IQF, kiểm nghiệm kháng sinh và chứng từ ePOD Ed25519.',
          contentMarkdown: '# Truy xuất Nguồn gốc ASC\n- Mỗi mẻ thu hoạch (`HB-AQ-*`) phải có kết quả kiểm tra kháng sinh âm tính trước khi đưa vào dây chuyền IQF.\n- Chứng từ CO EUR.1 và vận đơn ePOD phải gắn mã băm sổ cái Ed25519.',
        },
        {
          code: 'SOP-EU-EFSA-ANTIBIOTIC-03',
          title: 'Tiêu chuẩn Kiểm nghiệm Kháng sinh & Vi sinh Xuất khẩu Thị trường EU-EFSA',
          paraSpace: 'resources',
          tags: 'eu-efsa,lab,antibiotic,microbe,haccp',
          status: 'active',
          deptCode: 'DEPT-QA',
          ownerKey: 'qa_lab1',
          summary: 'Giới hạn phát hiện Chloramphenicol, Nitrofuran (0 ppb), tổng vi sinh hiếu khí <= 10^5 CFU/g và kim loại nặng cho thủy sản xuất EU.',
          contentMarkdown: '# Tiêu chuẩn Lab EU-EFSA\n- Không phát hiện kháng sinh cấm (0.0 ppb).\n- Lấy mẫu ngẫu nhiên 100% lô nguyên liệu và thành phẩm IQF.',
        },
        {
          code: 'SOP-NH3-SAFETY-PLANT-04',
          title: 'Hướng dẫn An toàn Hệ thống Lạnh Amoniac (NH3) & Ứng phó Rò rỉ',
          paraSpace: 'areas',
          tags: 'hse,nh3,safety,cold-plant,ppe',
          status: 'active',
          deptCode: 'DEPT-HR',
          ownerKey: 'hr1',
          summary: 'Quy định kiểm định chứng chỉ an toàn NH3 định kỳ 12 tháng, trang bị mặt nạ phòng độc và quy trình cô lập van khi áp suất vượt 14 bar.',
          contentMarkdown: '# An toàn Hệ thống Lạnh NH3\n- Nhân sự vận hành kho lạnh và kỹ sư OT bắt buộc có chứng chỉ `nh3_safety` còn hiệu lực.\n- Hệ thống tự cảnh báo gia hạn trước 30 ngày.',
        },
        {
          code: 'SOP-COLD-PPE-HR-05',
          title: 'Chính sách Phụ cấp Độc hại Kho lạnh -18°C & Cấp phát Bảo hộ Lao động',
          paraSpace: 'resources',
          tags: 'hr,ess,ppe,allowance,cold-hazard',
          status: 'active',
          deptCode: 'DEPT-HR',
          ownerKey: 'hr1',
          summary: 'Định mức phụ cấp môi trường -18°C (1.800.000 VND/tháng), định mức cấp áo khoác lạnh chuyên dụng và khám sức khỏe định kỳ 6 tháng/lần.',
          contentMarkdown: '# Chính sách Phúc lợi & Bảo hộ Kho lạnh -18°C\n- Công nhân kho lạnh và tài xế container lạnh được hưởng phụ cấp `frozen_minus18c` và yêu cầu đổi PPE trực tiếp trên cổng My-HR.',
        },
        {
          code: 'SOP-FEFO-WMS-EXPORT-06',
          title: 'Quy tắc Điều phối Kho lạnh FEFO & Chặn Xuất Lô Cách ly MKT',
          paraSpace: 'areas',
          tags: 'wms,fefo,coldchain,epod,pki',
          status: 'active',
          deptCode: 'DEPT-COLD',
          ownerKey: 'wh1',
          summary: 'Ưu tiên xuất lô có hạn sử dụng sớm nhất, kiểm soát nhiệt độ thùng container -18°C trước khi đóng hàng và ký ePOD điện tử tại cảng.',
          contentMarkdown: '# Quy tắc FEFO Kho lạnh\n- Tự động loại trừ lô `hold_mkt` khỏi phân bổ FEFO.\n- Xác nhận GPS và chữ ký ePOD tại Cảng Cái Cui / Cát Lái / Cái Mép.',
        },
        {
          code: 'SOP-FIN-EXPORT-MARGIN-07',
          title: 'Chính sách Kiểm soát Giá vốn (Unit Cost), Biên Lợi nhuận & Đối soát AR/AP',
          paraSpace: 'resources',
          tags: 'finance,margin,unit-cost,ar-ap,rbac',
          status: 'active',
          deptCode: 'DEPT-FIN',
          ownerKey: 'fin1',
          summary: 'Quy định phân quyền cột `unitCost` và `grossMargin` chỉ mở cho Tài chính, Giám đốc và Kiểm toán; khóa tuyệt đối đối với Sales.',
          contentMarkdown: '# Kiểm soát Giá vốn & Biên Lợi nhuận\n- Cột `unitCost` trên Catalog và Hợp đồng xuất khẩu bị khóa với vai trò `ldx_export_sales`.\n- Hóa đơn AR xuất khẩu đối chiếu chứng từ CO EUR.1 và vận đơn.',
        },
        {
          code: 'SOP-DELEGATION-GOV-08',
          title: 'Quy chế Ủy quyền Phê duyệt Có thời hạn & Sổ cái Kiểm toán Ed25519',
          paraSpace: 'areas',
          tags: 'governance,delegation,approval,pki,audit',
          status: 'active',
          deptCode: 'DEPT-AUDIT',
          ownerKey: 'audit1',
          summary: 'Quy định ủy quyền vai trò tối đa 90 ngày khi Ban Giám đốc đi công tác, cấm tự phê duyệt (zero self-approval) và ghi sổ cái mật mã.',
          contentMarkdown: '# Quy chế Ủy quyền & Kiểm toán\n- Mọi ủy quyền đều giới hạn phạm vi bảng nghiệp vụ và thời hạn hiệu lực.\n- Toàn bộ chữ ký phê duyệt được niêm phong trên chuỗi Merkle Ed25519.',
        },
        {
          code: 'PROJ-AQ-EU-EXPANSION-09',
          title: 'Dự án Mở rộng Thị trường Xuất khẩu Thủy sản Bền vững EU/JP 2026',
          paraSpace: 'projects',
          tags: 'project,export,eu,jp,2026,asc',
          status: 'active',
          deptCode: 'DEPT-SALES',
          ownerKey: 'sales1',
          summary: 'Mục tiêu nâng sản lượng tôm thẻ PDTO đạt chuẩn ASC lên 4.500 tấn/năm và giảm suất tiêu hao điện lạnh xuống dưới 82 kWh/tấn.',
          contentMarkdown: '# Dự án Xuất khẩu EU/JP 2026\n- Trọng tâm: Hamburg, Rotterdam, Tokyo, Osaka.\n- Số hóa 100% chuỗi lạnh trên LatticeDX.',
        },
        {
          code: 'PROJ-AQ-ENERGY-OPT-10',
          title: 'Dự án Tối ưu Suất tiêu hao Điện Lạnh (kWh/tấn) Nhà máy Trà Nóc',
          paraSpace: 'projects',
          tags: 'energy,kwh,iqf,scada,esg',
          status: 'active',
          deptCode: 'DEPT-PLANT',
          ownerKey: 'ot1',
          summary: 'Giám sát nhật ký điện lạnh theo ca, phát hiện sớm cụm máy nén tiêu hao vượt ngưỡng 95 kWh/tấn để mở lệnh bảo trì phòng ngừa.',
          contentMarkdown: '# Tối ưu Điện năng Chuỗi lạnh\n- Tự động đối chiếu `kwhPerTon` với `thresholdKwhPerTon` sau mỗi ca IQF.',
        },
        {
          code: 'SOP-DRIVER-FC-LOGISTICS-11',
          title: 'Quy chuẩn Vận hành Container Lạnh 40RF & Gia hạn Bằng lái Hạng FC',
          paraSpace: 'resources',
          tags: 'driver,fc-license,reefer,epod,gps',
          status: 'active',
          deptCode: 'DEPT-COLD',
          ownerKey: 'dispatch1',
          summary: 'Kiểm tra pre-trip máy lạnh container -18°C, chạy máy phát genset tuyến Cần Thơ — Cái Mép và nhắc gia hạn bằng FC trước 30 ngày.',
          contentMarkdown: '# Quy chuẩn Vận hành Container 40RF\n- Đảm bảo nhiệt độ thùng đạt -18°C trước khi xếp pallet.\n- Tài xế hoàn tất ePOD có GPS ngay khi hạ bãi cảng.',
        },
        {
          code: 'SOP-FARMER-SETTLEMENT-12',
          title: 'Quy trình Chốt bảng kê & Thanh toán Thu mua Thủy sản HTX Nông hộ',
          paraSpace: 'areas',
          tags: 'sourcing,settlement,farmer,htx,ap',
          status: 'active',
          deptCode: 'DEPT-FIN',
          ownerKey: 'fin1',
          summary: 'Đối chiếu phiếu cân thu hoạch, tỷ lệ phân cỡ A/B, khấu trừ tạm ứng thức ăn và giải ngân công nợ HTX trong 7 ngày làm việc.',
          contentMarkdown: '# Thanh toán HTX Nông hộ\n- Liên kết trực tiếp bảng kê `latticeCustomFarmerSettlements` với lô thu hoạch `latticeCustomHarvestBatches`.',
        },
        {
          code: 'ARCH-AQ-AUDIT-2026Q2-13',
          title: 'Hồ sơ Lưu trữ Kiểm toán HACCP/ASC & Toàn vẹn PKI Quý 2/2026',
          paraSpace: 'archives',
          tags: 'archive,audit,haccp,asc,pki',
          status: 'archived',
          deptCode: 'DEPT-AUDIT',
          ownerKey: 'audit1',
          summary: 'Báo cáo kiểm toán nội bộ và chứng chỉ toàn vẹn chuỗi băm Ed25519 lưu trữ lạnh 5 năm.',
          contentMarkdown: '# Lưu trữ Kiểm toán Q2/2026\n- 100% biên bản ePOD và chứng từ xuất khẩu được xác thực chữ ký số.',
        },
        {
          code: 'ARCH-AQ-BAP-CERT-14',
          title: 'Hồ sơ Chứng nhận BAP 4 Sao Nhà máy Chế biến IQF Trà Nóc 2025-2026',
          paraSpace: 'archives',
          tags: 'archive,bap,certification,plant',
          status: 'archived',
          deptCode: 'DEPT-QA',
          ownerKey: 'qa_mgr',
          summary: 'Tài liệu đánh giá định kỳ tiêu chuẩn Best Aquaculture Practices (BAP) cho nhà máy Trà Nóc II.',
          contentMarkdown: '# Chứng nhận BAP 4 Sao\n- Lưu trữ phục vụ đối chiếu khách hàng Mỹ và Châu Âu.',
        },
      ]
    : [
        {
          code: 'SOP-AG-GLOBALGAP-DURIAN-01',
          title: 'SOP Thu hoạch & Cấp đông Nitơ lỏng Sầu riêng Ri6 Chuẩn GlobalGAP',
          paraSpace: 'areas',
          tags: 'globalgap,durian,ri6,iqf,tiengiang',
          status: 'active',
          deptCode: 'DEPT-QA',
          ownerKey: 'qa_mgr',
          summary: 'Kiểm soát độ chín, độ Brix >= 28%, dư lượng Cadimi/Vàng O âm tính và quy trình tách múi cấp đông nhanh -18°C tại Mỹ Tho.',
          contentMarkdown: '# SOP Sầu riêng Ri6 GlobalGAP\n- Kiểm tra mã số vùng trồng Cai Lậy (`FARM-TG-01`) trước khi tiếp nhận nguyên liệu.\n- Lưu mẫu kiểm nghiệm vi sinh và kim loại nặng cho từng lô.',
        },
        {
          code: 'SOP-AG-CHILLED-FRUIT-02',
          title: 'Quy chuẩn Chuỗi lạnh Mát 2–4°C Thanh long & Dừa Xiêm Xuất khẩu',
          paraSpace: 'areas',
          tags: 'chilled,dragonfruit,coconut,coldchain,aircargo',
          status: 'active',
          deptCode: 'DEPT-COLD',
          ownerKey: 'wh1',
          summary: 'Duy trì nhiệt độ kho mát 3°C +/- 1°C và độ ẩm 85-90% cho thanh long ruột đỏ Chợ Gạo và dừa xiêm gọt kim cương Bến Tre.',
          contentMarkdown: '# Chuỗi lạnh Mát 2–4°C\n- Làm lạnh sơ bộ (pre-cooling) trong vòng 4 giờ sau thu hoạch.',
        },
        {
          code: 'SOP-AG-PHYTO-EXPORT-03',
          title: 'Quy trình Kiểm dịch Thực vật (Phytosanitary) & Mã số Vùng trồng Xuất khẩu',
          paraSpace: 'resources',
          tags: 'phytosanitary,customs,export,cn,eu,jp',
          status: 'active',
          deptCode: 'DEPT-SALES',
          ownerKey: 'sales1',
          summary: 'Hồ sơ kiểm dịch thực vật xuất đi Trung Quốc, EU, Nhật Bản và kiểm soát chiếu xạ / xử lý hơi nước nóng (VHT) cho xoài Cát Chu.',
          contentMarkdown: '# Kiểm dịch Thực vật Xuất khẩu\n- Đính kèm giấy chứng nhận `phytosanitary` và mã băm PKI cho mọi lô hàng xuất khẩu.',
        },
        {
          code: 'SOP-AG-MANGO-VHT-04',
          title: 'Hướng dẫn Xử lý Hơi nước nóng (VHT) & Cấp đông IQF Xoài Cao Lãnh',
          paraSpace: 'areas',
          tags: 'mango,vht,iqf,caolanh,haccp',
          status: 'active',
          deptCode: 'DEPT-PLANT',
          ownerKey: 'plant1',
          summary: 'Thông số nhiệt tâm 46.5°C trong 30 phút cho xoài tươi đi Nhật/Hàn và quy trình cắt má IQF -18°C xuất EU.',
          contentMarkdown: '# Xử lý VHT & IQF Xoài Cao Lãnh\n- Đảm bảo thu hồi thành phẩm >= 58% và nhiệt tâm sau cấp đông <= -18°C.',
        },
        {
          code: 'SOP-AG-HR-SEASONAL-05',
          title: 'Chính sách Ca kíp Mùa vụ Thu hoạch, Phúc lợi & An toàn Lao động Kho lạnh',
          paraSpace: 'resources',
          tags: 'hr,ess,shifts,hse,agro',
          status: 'active',
          deptCode: 'DEPT-HR',
          ownerKey: 'hr1',
          summary: 'Bố trí ca ngày/đêm mùa cao điểm sầu riêng, chế độ tăng ca và kiểm tra sức khỏe định kỳ nhân viên kho mát/kho đông.',
          contentMarkdown: '# Chính sách Nhân sự Mùa vụ CuuLong Agro\n- Nhân viên tự tra cứu bảng lương, ca trực và chứng chỉ HSE qua cổng My-HR.',
        },
        {
          code: 'SOP-AG-FIN-COOP-06',
          title: 'Quy chế Thanh toán Nông hộ HTX & Kiểm soát Công nợ Xuất khẩu Agro',
          paraSpace: 'resources',
          tags: 'finance,coop,settlement,ar-ap',
          status: 'active',
          deptCode: 'DEPT-FIN',
          ownerKey: 'fin1',
          summary: 'Quy định chốt giá thu mua theo phân loại A/B tại vườn, thanh toán chuyển khoản HTX và đối chiếu biên lợi nhuận hợp đồng.',
          contentMarkdown: '# Tài chính & Thanh toán HTX Nông sản\n- Khóa quyền xem `unitCost` và `grossMargin` đối với nhóm Kinh doanh.',
        },
        {
          code: 'PROJ-AG-CN-CORRIDOR-07',
          title: 'Dự án Hành lang Chuỗi lạnh Sầu riêng Ri6 & Thanh long Xuất khẩu 2026',
          paraSpace: 'projects',
          tags: 'project,durian,china,coldchain,2026',
          status: 'active',
          deptCode: 'DEPT-SALES',
          ownerKey: 'sales1',
          summary: 'Kết nối trực tiếp 16 vùng trồng ĐBSCL qua kho lạnh Mỹ Tho đi Cảng Cát Lái và Sân bay Tân Sơn Nhất.',
          contentMarkdown: '# Dự án Hành lang Lạnh Nông sản 2026\n- Chuẩn hóa truy xuất QR nguồn gốc từng vườn trồng.',
        },
        {
          code: 'PROJ-AG-LN2-UPGRADE-08',
          title: 'Dự án Nâng cấp Dây chuyền Cấp đông Nitơ lỏng Công suất 25 Tấn/Ngày',
          paraSpace: 'projects',
          tags: 'project,ln2,plant,energy',
          status: 'active',
          deptCode: 'DEPT-PLANT',
          ownerKey: 'ot1',
          summary: 'Giảm tổn thất ẩm cơm sầu riêng xuống dưới 1.2% và tích hợp giám sát SCADA nhiệt độ buồng đông.',
          contentMarkdown: '# Nâng cấp Dây chuyền Cấp đông Nitơ lỏng\n- Giảm suất tiêu hao năng lượng trên mỗi tấn thành phẩm.',
        },
        {
          code: 'SOP-AG-HSE-FORKLIFT-09',
          title: 'Hướng dẫn An toàn Vận hành Xe nâng Kho lạnh & An toàn Thực phẩm GMP',
          paraSpace: 'areas',
          tags: 'hse,forklift,gmp,warehouse',
          status: 'active',
          deptCode: 'DEPT-COLD',
          ownerKey: 'wh1',
          summary: 'Quy định chứng chỉ lái xe nâng trong kho lạnh -18°C và vệ sinh khay chứa nông sản chuẩn GMP.',
          contentMarkdown: '# An toàn Xe nâng & GMP Kho lạnh\n- Kiểm tra phanh và ắc-quy xe nâng đầu mỗi ca làm việc.',
        },
        {
          code: 'ARCH-AG-GLOBALGAP-2026-10',
          title: 'Hồ sơ Lưu trữ Chứng nhận GlobalGAP Cụm Vườn Tiền Giang — Bến Tre 2026',
          paraSpace: 'archives',
          tags: 'archive,globalgap,audit,tiengiang,bentre',
          status: 'archived',
          deptCode: 'DEPT-AUDIT',
          ownerKey: 'audit1',
          summary: 'Lưu trữ biên bản thẩm định vùng trồng và chứng từ kiểm nghiệm dư lượng thuốc BVTV năm 2026.',
          contentMarkdown: '# Lưu trữ GlobalGAP 2026\n- Toàn bộ vùng trồng đạt tiêu chuẩn xuất khẩu EU/CN/JP.',
        },
      ];
  return baseDocs.slice(0, count);
}

// ── Full Deterministic Enterprise Blueprint (Used by Dry-Run, Live Seed & Tests) ──

export function buildCuuLongEnterprisePlan({ scale = 'full', now = new Date() } = {}) {
  if (!VALID_SCALES.has(scale)) {
    throw new Error(`Invalid scale "${scale}": expected "full" or "medium"`);
  }
  const cfg = SCALE_CONFIG[scale];
  const baseNow = now instanceof Date ? now : new Date(now);

  const tenants = TENANTS.map((tenant) => {
    const orgId = tenant.organizationId;
    const isAqua = orgId === 'cuulong-aqua';
    const sc = tenant.shortCode;

    const departments = DEPARTMENTS_BLUEPRINT.map((d) => ({
      code: d.code,
      name: isAqua ? d.aquaName : d.agroName,
      organizationId: orgId,
    }));

    const staff = buildStaffRosterForOrg(orgId, cfg.staff[orgId]);
    const locPool = (isAqua ? AQUA_LOCATIONS_AND_FARMS : AGRO_LOCATIONS_AND_FARMS).slice(0, cfg.locations[orgId]);
    const locations = locPool.map((l) => ({
      code: l.locCode,
      name: l.name,
      kind: l.kind,
      address: l.address,
      deptCode: l.deptCode,
      province: l.province,
      gpsLat: l.gpsLat,
      gpsLng: l.gpsLng,
    }));

    const farmSources = locPool.map((l, idx) => ({
      code: l.farmCode,
      name: l.name,
      sourceType: l.sourceType,
      province: l.province,
      gpsLat: l.gpsLat,
      gpsLng: l.gpsLng,
      areaHa: l.areaHa,
      certStandard: l.certStandard,
      coopName: l.coopName,
      status: idx === locPool.length - 1 ? 'monitoring' : 'active',
      locCode: l.locCode,
      supervisorKey: 'farm_sup1',
    }));

    const assets = buildAssetsForOrg(orgId, cfg.assets[orgId], locPool);
    const telemetryPointsCount = assets.length * cfg.telemetryPerAsset;

    const skus = (isAqua ? AQUA_SKUS : AGRO_SKUS).slice(0, cfg.skus[orgId]).map((s) => ({
      ...s,
      status: 'active',
    }));

    const suppliers = (isAqua ? AQUA_SUPPLIERS : AGRO_SUPPLIERS).slice(0, cfg.suppliers[orgId]).map((s, idx) => ({
      ...s,
      taxCode: `${isAqua ? '1801' : '1201'}${pad(100000 + idx * 137, 6)}`,
      bankAccount: `${isAqua ? '0111000' : '0222000'}${pad(500000 + idx * 913, 6)}`,
      status: 'active',
    }));

    const buyers = (isAqua ? AQUA_BUYERS : AGRO_BUYERS).slice(0, cfg.buyers[orgId]).map((b) => ({
      ...b,
      status: 'active',
    }));

    // Harvest Batches
    const harvestBatches = [];
    const harvestStatuses = ['approved', 'in_production', 'settled', 'sampled', 'registered'];
    const farmSuppliers = suppliers.filter((s) => s.supplierType === 'cooperative' || s.supplierType === 'farmer');
    for (let i = 0; i < cfg.harvestBatches[orgId]; i += 1) {
      const n = i + 1;
      const isGolden = n === 1;
      const batchCode = isGolden
        ? (isAqua ? 'HB-AQ-2026-001' : 'HB-AG-2026-001')
        : `HB-${sc}-2026-${pad(n, 3)}`;
      const farm = farmSources[i % farmSources.length];
      const sup = farmSuppliers[i % farmSuppliers.length] || suppliers[0];
      const sku = skus[i % skus.length];
      const weightKg = isGolden ? (isAqua ? 14500 : 12800) : 4200 + ((i * 730) % 9500);
      const priceVnd = isAqua ? 132000 + (i % 5) * 4500 : 58000 + (i % 6) * 6500;
      harvestBatches.push({
        batchCode,
        name: isGolden
          ? (isAqua ? 'Lô thu hoạch Tôm Thẻ Mỹ Xuyên Ao 01 — Đợt 11/2026' : 'Lô thu hoạch Sầu riêng Ri6 Cai Lậy — Đợt 11/2026')
          : `Mẻ thu hoạch ${sku.name.slice(0, 36)} #${pad(n, 3)} (${farm.province})`,
        harvestDate: isoDateOffset(baseNow, -(3 + (i % 45))),
        weightKg,
        grade: isGolden ? 'A' : (i % 11 === 10 ? 'B' : 'A'),
        antibioticPass: isGolden ? true : (i % 19 !== 18),
        brixOrSize: isAqua ? (i % 2 === 0 ? '31/40 con/kg' : '21/25 con/kg') : `Brix ${16 + (i % 14)}%`,
        purchasePriceVndPerKg: priceVnd,
        status: isGolden ? 'approved' : harvestStatuses[i % harvestStatuses.length],
        farmCode: farm.code,
        supplierCode: sup.code,
        skuCode: sku.skuCode,
        inspectorKey: 'qa_lab1',
      });
    }

    // IQF Production Runs
    const productionRuns = [];
    const runStatuses = ['completed', 'completed', 'completed', 'running', 'planned'];
    for (let i = 0; i < cfg.productionRuns[orgId]; i += 1) {
      const n = i + 1;
      const isGolden = n === 1;
      const isThread2 = isAqua && n === 2;
      const runCode = isGolden
        ? (isAqua ? 'IQF-AQ-2026-001' : 'IQF-AG-2026-001')
        : `IQF-${sc}-2026-${pad(n, 3)}`;
      const hb = harvestBatches[i % harvestBatches.length];
      const inputWeightKg = isGolden ? hb.weightKg : round2(hb.weightKg * 0.85);
      const yieldRatio = isAqua ? 0.75 : 0.62;
      const outputWeightKg = round2(inputWeightKg * yieldRatio);
      const yieldPct = round2((outputWeightKg / inputWeightKg) * 100);
      const lineIdx = (i % 4) + 1;
      productionRuns.push({
        runCode,
        lineName: isAqua
          ? `Dây chuyền IQF-0${lineIdx} Trà Nóc (-40°C)`
          : `Dây chuyền Cấp đông LN2-0${lineIdx} Mỹ Tho`,
        inputWeightKg,
        outputWeightKg,
        yieldPct,
        coreTempC: isThread2 ? -11.4 : (isAqua ? -19.2 : (i % 3 === 0 ? 3.1 : -18.6)),
        startedAt: isoDateTimeOffset(baseNow, -(24 + (i % 30) * 12)),
        completedAt: isoDateTimeOffset(baseNow, -(18 + (i % 30) * 12)),
        status: isGolden ? 'completed' : (isThread2 ? 'qa_hold' : runStatuses[i % runStatuses.length]),
        harvestBatchCode: hb.batchCode,
        skuCode: hb.skuCode,
        operatorKey: 'plant1',
      });
    }

    // FEFO Stock Lots
    const stockLots = [];
    const primaryWhLoc = isAqua ? 'LOC-AQ-CT-PLANT' : 'LOC-AG-TG-PLANT';
    const primaryChiller = isAqua ? 'CHILLER-CT-IQF-01' : 'CHILLER-AG-MT-01';
    const holdChiller = isAqua ? 'CHILLER-CT-IQF-02' : 'CHILLER-AG-MT-02';
    for (let i = 0; i < cfg.stockLots[orgId]; i += 1) {
      const n = i + 1;
      const isGolden = n === 1;
      const isHold = isAqua && n === 2;
      const lotCode = isGolden
        ? (isAqua ? 'LOT-CL-AQ-001' : 'LOT-CL-AG-001')
        : (isHold ? 'LOT-CL-AQ-HOLD-01' : `LOT-CL-${sc}-${pad(n, 3)}`);
      const sku = (isGolden || isHold) ? skus[0] : skus[i % skus.length];
      const isChilled = sku.targetTempC > 0;
      const targetTempMinC = isChilled ? 2 : -22;
      const targetTempMaxC = isChilled ? 4 : -18;
      stockLots.push({
        lotCode,
        sku: sku.skuCode,
        productName: isHold ? `${sku.name} (Lô Cách ly MKT)` : sku.name,
        warehouseCode: primaryWhLoc,
        assetCode: isHold ? holdChiller : primaryChiller,
        qtyOnHand: isGolden ? 1500 : (isHold ? 420 : 120 + ((i * 35) % 480)),
        unit: sku.uom || 'carton_10kg',
        manufacturedAt: isoDateTimeOffset(baseNow, -(48 + (i % 20) * 24)),
        expiryDate: isoDateTimeOffset(baseNow, (isChilled ? 20 + (i % 25) : 120 + (i % 360)) * 24),
        targetTempMinC,
        targetTempMaxC,
        holdByMkt: isHold,
      });
    }

    // Export Contracts
    const exportContracts = [];
    const contractStatuses = ['active', 'in_fulfillment', 'shipped', 'completed', 'draft'];
    const destPorts = {
      EU: 'Port of Hamburg (DEHAM)',
      US: 'Port of Los Angeles (USLAX)',
      JP: 'Port of Tokyo (JPTYO)',
      KR: 'Port of Busan (KRPUS)',
      CN: 'Port of Nansha Guangzhou (CNNSA)',
      VN: 'Kho Trung tâm TP.HCM (VNSGN)',
    };
    for (let i = 0; i < cfg.exportContracts[orgId]; i += 1) {
      const n = i + 1;
      const isGolden = n === 1;
      const contractCode = isGolden
        ? (isAqua ? 'EXP-CL-2026-001' : 'EXP-AG-2026-001')
        : `EXP-${isAqua ? 'CL' : 'AG'}-2026-${pad(n, 3)}`;
      const buyer = buyers[i % buyers.length];
      const sku = isGolden ? skus[0] : skus[i % skus.length];
      const quantityKg = isGolden ? 10000 : 5000 + ((i * 1500) % 18000);
      const contractValueUsd = round2(quantityKg * sku.exportPriceUsd);
      const unitCost = sku.unitCost;
      const grossMargin = round2(((sku.exportPriceUsd - unitCost) / sku.exportPriceUsd) * 100);
      exportContracts.push({
        contractCode,
        name: isGolden
          ? (isAqua ? 'Hợp đồng Xuất khẩu Tôm Thẻ IQF Hamburg Q4/2026' : 'Hợp đồng Xuất khẩu Sầu riêng Ri6 IQF Quảng Châu Q4/2026')
          : `Hợp đồng Xuất khẩu ${sku.skuCode} — ${buyer.name.slice(0, 32)} #${pad(n, 3)}`,
        marketZone: buyer.marketZone,
        incoterm: buyer.incotermDefault,
        quantityKg,
        contractValueUsd,
        unitCost,
        grossMargin,
        etdDate: isoDateOffset(baseNow, isGolden ? -2 : -15 + (i % 40)),
        portOfLoading: isAqua ? 'Cảng Cái Mép (VNSGN)' : 'Cảng Cát Lái (VNSGN)',
        portOfDestination: destPorts[buyer.marketZone] || 'Port of Rotterdam (NLRTM)',
        status: isGolden ? 'completed' : (isAqua && n === 2 ? 'disputed' : contractStatuses[i % contractStatuses.length]),
        buyerCode: buyer.code,
        skuCode: sku.skuCode,
        salesOwnerKey: 'sales1',
      });
    }

    // Orders + Order Lines + ePOD targets
    const orders = [];
    const orderStatuses = ['completed', 'in_transit', 'approved', 'submitted', 'draft'];
    const epodCount = cfg.epods[orgId];
    const portGps = isAqua
      ? { lat: 10.5256, lng: 107.0185, dest: 'Cảng Quốc tế Cái Mép (CMIT)' }
      : { lat: 10.7641, lng: 106.7921, dest: 'Cảng Cát Lái TP.HCM (Cat Lai Terminal)' };
    for (let i = 0; i < cfg.orders[orgId]; i += 1) {
      const n = i + 1;
      const isGolden = n === 1;
      const code = isGolden
        ? (isAqua ? 'ORD-CL-2026-001' : 'ORD-AG-2026-001')
        : `ORD-${isAqua ? 'CL' : 'AG'}-2026-${pad(n, 3)}`;
      const contract = exportContracts[i % exportContracts.length];
      const buyer = buyers.find((b) => b.code === contract.buyerCode) || buyers[0];
      const sku = skus.find((s) => s.skuCode === contract.skuCode) || skus[0];
      const shouldCaptureEpod = i < epodCount;
      const qtyCartons = isGolden ? 1000 : Math.max(20, Math.round((contract.quantityKg / 10) * 0.25));
      const isChilled = sku.targetTempC > 0;
      orders.push({
        code,
        name: isGolden
          ? (isAqua
              ? 'Vận đơn Container Lạnh 40RF Cần Thơ -> Cảng Cái Mép (EXP-CL-2026-001)'
              : 'Vận đơn Container Lạnh 40RF Mỹ Tho -> Cảng Cát Lái (EXP-AG-2026-001)')
          : `Vận đơn Xuất khẩu ${sku.skuCode} -> ${portGps.dest} #${pad(n, 3)}`,
        status: shouldCaptureEpod ? 'approved' : orderStatuses[1 + (i % (orderStatuses.length - 1))],
        customer: buyer.name,
        origin: isAqua ? 'Kho lạnh Trà Nóc II, Cần Thơ' : 'Kho lạnh Mỹ Tho, Tiền Giang',
        destination: portGps.dest,
        quantity: qtyCartons,
        category: 'export-cold-chain',
        description: `Vận chuyển lạnh container 40RF theo hợp đồng ${contract.contractCode} (${contract.incoterm}).`,
        deptCode: 'DEPT-COLD',
        requesterKey: 'sales1',
        assigneeKey: i % 2 === 0 ? 'driver1' : (isAqua ? 'driver2' : 'driver1'),
        contractCode: contract.contractCode,
        allocateFefo: isGolden,
        captureEpod: shouldCaptureEpod,
        signOnLedger: isGolden || (i < 5),
        epodGpsLat: round2(portGps.lat + ((i % 7) - 3) * 0.0012),
        epodGpsLng: round2(portGps.lng + ((i % 5) - 2) * 0.0012),
        epodTempC: isChilled ? 3.2 : -18.8,
        lines: [
          {
            lineNo: 1,
            sku: sku.skuCode,
            productName: sku.name,
            requestedQty: qtyCartons,
            unit: sku.uom || 'carton_10kg',
            targetTempMinC: isChilled ? 2 : -22,
            targetTempMaxC: isChilled ? 4 : -18,
          },
          ...(i % 3 === 0 && skus.length > 1
            ? [{
                lineNo: 2,
                sku: skus[(i + 1) % skus.length].skuCode,
                productName: skus[(i + 1) % skus.length].name,
                requestedQty: Math.max(10, Math.round(qtyCartons * 0.2)),
                unit: skus[(i + 1) % skus.length].uom || 'carton_10kg',
                targetTempMinC: skus[(i + 1) % skus.length].targetTempC > 0 ? 2 : -22,
                targetTempMaxC: skus[(i + 1) % skus.length].targetTempC > 0 ? 4 : -18,
              }]
            : []),
        ],
      });
    }

    // Customs Docs
    const customsDocs = [];
    const docTypes = isAqua
      ? ['co_eur1', 'customs_declaration', 'health_cert', 'bill_of_lading', 'phytosanitary']
      : ['phytosanitary', 'customs_declaration', 'bill_of_lading', 'co_eur1', 'health_cert'];
    const docStatuses = ['released', 'cleared', 'submitted', 'draft'];
    const vessels = ['MV MSC MEKONG EXPRESS', 'MV MAERSK CAI MEP', 'MV ONE HAMBURG', 'MV CMA CGM SAIGON', 'MV EVERGREEN DELTA'];
    for (let i = 0; i < cfg.customsDocs[orgId]; i += 1) {
      const n = i + 1;
      const isGolden = n === 1;
      const docCode = isGolden
        ? (isAqua ? 'CUST-CL-2026-001' : 'CUST-AG-2026-001')
        : `CUST-${isAqua ? 'CL' : 'AG'}-2026-${pad(n, 3)}`;
      const ord = orders[i % orders.length];
      customsDocs.push({
        docCode,
        docType: isGolden ? (isAqua ? 'co_eur1' : 'phytosanitary') : docTypes[i % docTypes.length],
        containerNo: `MSCU${4829100 + n * 17}`,
        sealNo: `${isAqua ? 'CL' : 'AG'}-SEAL-2026-${pad(n, 3)}`,
        vesselName: vessels[i % vessels.length],
        pkiMerkleHash: sha256Short(`pki:${orgId}:${docCode}:${ord.code}`, 64),
        status: isGolden ? 'released' : docStatuses[i % docStatuses.length],
        contractCode: ord.contractCode,
        orderCode: ord.code,
        ownerKey: 'sales1',
      });
    }

    // Incident Cases
    const incidentCases = [];
    const incSeverities = ['critical', 'high', 'medium', 'low'];
    const incStatuses = ['open', 'acknowledged', 'resolved'];
    for (let i = 0; i < cfg.incidentCases[orgId]; i += 1) {
      const n = i + 1;
      const isThread2 = isAqua && n === 1;
      const code = isThread2
        ? 'INC-CL-2026-001'
        : `INC-${isAqua ? 'CL' : 'AG'}-2026-${pad(n, 3)}`;
      const asset = isThread2 ? assets.find((a) => a.code === 'CHILLER-CT-IQF-02') : assets[i % assets.length];
      const incStatus = isThread2 ? 'open' : incStatuses[i % incStatuses.length];
      incidentCases.push({
        code,
        name: isThread2
          ? 'Cảnh báo vượt ngưỡng nhiệt độ kho lạnh CHILLER-CT-IQF-02 (-9.2°C > -12°C)'
          : `Cảnh báo dao động cảm biến ${asset.code} #${pad(n, 3)}`,
        runId: `run-${orgId}-${code.toLowerCase()}`,
        assetCode: asset.code,
        handlerKey: isThread2 ? 'qa_mgr' : (i % 2 === 0 ? 'ot1' : 'qa_mgr'),
        severity: isThread2 ? 'critical' : incSeverities[i % incSeverities.length],
        status: incStatus,
        ...(incStatus === 'resolved'
          ? { resolutionNote: `Đã kiểm tra, hiệu chuẩn và xác nhận đạt chuẩn HACCP cho ${asset.code}.` }
          : {}),
        ...(incStatus === 'closed'
          ? { closeNote: `Đã hoàn tất khắc phục và đóng hồ sơ sự cố ${code}.` }
          : {}),
        proposal: isThread2
          ? 'Cách ly lô LOT-CL-AQ-HOLD-01 (hold_mkt), lập CAPA-CL-2026-001 và mở lệnh CMMS WO-CL-2026-001 kiểm tra van tiết lưu NH3.'
          : `Kiểm tra thông số vận hành ${asset.code} và xác nhận ngưỡng HACCP.`,
        firstSeenAt: isoDateTimeOffset(baseNow, -(isThread2 ? 4 : 6 + i * 5)),
        lastSeenAt: isoDateTimeOffset(baseNow, -(isThread2 ? 0.5 : 1 + i * 2)),
      });
    }

    // CMMS Work Orders
    const workOrders = [];
    const coldVendor = suppliers.find((s) => s.supplierType === 'cold_parts_vendor') || suppliers[0];
    const woPriorities = ['critical', 'high', 'medium', 'low'];
    const woStatuses = ['in_progress', 'open', 'completed'];
    for (let i = 0; i < cfg.workOrders[orgId]; i += 1) {
      const n = i + 1;
      const isThread2 = isAqua && n === 1;
      const workOrderCode = isThread2 ? 'WO-CL-2026-001' : `WO-${isAqua ? 'CL' : 'AG'}-2026-${pad(n, 3)}`;
      const asset = isThread2 ? assets.find((a) => a.code === 'CHILLER-CT-IQF-02') : assets[i % assets.length];
      workOrders.push({
        workOrderCode,
        title: isThread2
          ? 'Khắc phục khẩn cụm máy nén NH3 CHILLER-CT-IQF-02 (kẹt van tiết lưu)'
          : `Bảo trì định kỳ & hiệu chuẩn cảm biến ${asset.code} #${pad(n, 3)}`,
        assetCode: asset.code,
        deviceKey: asset.code,
        priority: isThread2 ? 'critical' : woPriorities[i % woPriorities.length],
        status: isThread2 ? 'in_progress' : woStatuses[i % woStatuses.length],
        faultSummary: isThread2
          ? 'Nhiệt độ kho IQF-02 tăng từ -18.4°C lên -9.2°C ảnh hưởng lô LOT-CL-AQ-HOLD-01; cần thay van tiết lưu NH3 và nạp bổ sung gas.'
          : `Hiệu chuẩn đầu dò PT100, kiểm tra độ kín gioăng cửa và áp suất hệ thống lạnh ${asset.code}.`,
        assignedRole: 'ldx_ot_engineer',
        dueAt: isoDateTimeOffset(baseNow, isThread2 ? 12 : 24 + (i % 10) * 12),
        estimatedCostVnd: isThread2 ? 85_000_000 : 8_500_000 + (i % 8) * 4_500_000,
        supplierCode: coldVendor.code,
        assigneeKey: 'ot1',
      });
    }

    // QA Lab Inspections
    const labInspections = [];
    const sampleTypes = ['finished_lot', 'raw_harvest', 'in_process_iqf', 'water_ice', 'swab_hygiene'];
    for (let i = 0; i < cfg.labInspections[orgId]; i += 1) {
      const n = i + 1;
      const isGolden = isAqua && n === 1;
      const inspectionCode = isGolden ? 'LAB-HACCP-2026-001' : `LAB-${sc}-2026-${pad(n, 3)}`;
      const hb = harvestBatches[i % harvestBatches.length];
      const run = productionRuns[i % productionRuns.length];
      const isFail = !isGolden && (i === 1 && isAqua ? true : i % 17 === 16);
      labInspections.push({
        inspectionCode,
        sampleType: isGolden ? 'finished_lot' : sampleTypes[i % sampleTypes.length],
        targetMarket: isGolden ? 'EU' : (['EU', 'JP', 'US', 'KR', 'CN'][i % 5]),
        antibioticPpb: isFail ? 0.45 : 0.0,
        microbeCfu: isGolden ? 120 : (isFail ? 185000 : 150 + (i % 9) * 85),
        heavyMetalPpm: isGolden ? 0.02 : round2(0.01 + (i % 5) * 0.01),
        coreTempC: isGolden ? -19.1 : (isFail ? -9.4 : (isAqua ? -18.8 : (i % 3 === 0 ? 3.2 : -18.5))),
        result: isGolden ? 'pass' : (isFail ? 'fail' : (i % 11 === 10 ? 'conditional' : 'pass')),
        testedAt: isoDateTimeOffset(baseNow, -(12 + (i % 30) * 8)),
        notes: isGolden
          ? 'Đạt chuẩn EU-EFSA & ASC; không phát hiện Chloramphenicol/Nitrofuran; nhiệt tâm -19.1°C.'
          : (isFail ? 'Phát hiện vượt ngưỡng nhiệt độ/vi sinh; yêu cầu lập CAPA cách ly lô.' : 'Mẫu đạt tiêu chuẩn xuất khẩu theo SOP HACCP.'),
        harvestBatchCode: hb.batchCode,
        productionRunCode: run.runCode,
        inspectorKey: 'qa_lab1',
      });
    }

    // QA Deviations / CAPA
    const qaDeviations = [];
    const devTypes = ['cold_excursion', 'mkt_breach', 'microbe_exceed', 'hygiene', 'labeling', 'antibiotic_detect'];
    const devStatuses = ['investigating', 'capa_planned', 'verified', 'closed', 'open'];
    for (let i = 0; i < cfg.qaDeviations[orgId]; i += 1) {
      const n = i + 1;
      const isThread2 = isAqua && n === 1;
      const capaCode = isThread2 ? 'CAPA-CL-2026-001' : `CAPA-${isAqua ? 'CL' : 'AG'}-2026-${pad(n, 3)}`;
      const run = productionRuns[(isThread2 ? 1 : i) % productionRuns.length];
      const inc = incidentCases[i % incidentCases.length];
      const lot = stockLots[(isThread2 ? 1 : i) % stockLots.length];
      qaDeviations.push({
        capaCode,
        title: isThread2
          ? 'Sai lệch nhiệt độ kho lạnh CHILLER-CT-IQF-02 (-9.2°C) — Cách ly lô LOT-CL-AQ-HOLD-01'
          : `Hồ sơ CAPA Sai lệch Chất lượng #${pad(n, 3)} (${lot.lotCode})`,
        deviationType: isThread2 ? 'cold_excursion' : devTypes[i % devTypes.length],
        severity: isThread2 ? 'critical' : (i % 3 === 0 ? 'major' : 'minor'),
        lotCode: lot.lotCode,
        rootCause: isThread2
          ? 'Van tiết lưu điện tử NH3 máy nén IQF-02 kẹt cơ khí gây tăng nhiệt từ -18.4°C lên -9.2°C.'
          : 'Biến động thao tác đóng mở cửa kho và chu kỳ xả đá dàn lạnh.',
        correctiveAction: isThread2
          ? 'Cách ly hold_mkt lô LOT-CL-AQ-HOLD-01, chuyển tải sang buồng IQF-01, lấy mẫu kiểm nghiệm bổ sung.'
          : 'Hiệu chỉnh lịch xả đá, tập huấn lại thao tác đóng kín cửa kho lạnh.',
        preventiveAction: isThread2
          ? 'Thay mới cụm van tiết lưu, lắp thêm đầu dò PT100 dự phòng và đặt cảnh báo sớm -15°C.'
          : 'Tăng tần suất kiểm tra gioăng cửa và nhật ký điện lạnh hằng ca.',
        dueDate: isoDateOffset(baseNow, isThread2 ? 7 : 10 + (i % 15)),
        status: isThread2 ? 'investigating' : devStatuses[i % devStatuses.length],
        productionRunCode: run.runCode,
        incidentCode: inc.code,
        ownerKey: 'qa_mgr',
      });
    }

    // Partner Claims
    const partnerClaims = [];
    for (let i = 0; i < cfg.partnerClaims[orgId]; i += 1) {
      const n = i + 1;
      const isThread2 = isAqua && n === 1;
      const claimCode = isThread2 ? 'CLM-CL-2026-001' : `CLM-${isAqua ? 'CL' : 'AG'}-2026-${pad(n, 3)}`;
      const buyer = buyers[i % buyers.length];
      const contract = exportContracts[(isThread2 ? 1 : i) % exportContracts.length];
      const inc = incidentCases[i % incidentCases.length];
      const lot = stockLots[(isThread2 ? 1 : i) % stockLots.length];
      const claimAmountVnd = isThread2 ? 320_000_000 : 45_000_000 + (i % 6) * 25_000_000;
      const ratePct = isThread2 ? 85 : (i % 2 === 0 ? 40 : 85);
      partnerClaims.push({
        claimCode,
        partnerCode: buyer.code,
        partnerEmail: buyer.contactEmail,
        lotCode: lot.lotCode,
        assetCode: inc.assetCode,
        sourceCollection: 'latticeIncidentCases',
        incidentCode: inc.code,
        severity: isThread2 ? 'critical' : (ratePct === 85 ? 'high' : 'medium'),
        riskScore: isThread2 ? 94 : (ratePct === 85 ? 82 : 55),
        settlementTier: isThread2 ? 'critical' : (ratePct === 85 ? 'critical' : 'escalated'),
        settlementRatePct: ratePct,
        claimAmountVnd,
        settlementAmountVnd: Math.round((claimAmountVnd * ratePct) / 100),
        status: isThread2 ? 'open' : (i % 3 === 0 ? 'approved' : 'acknowledged'),
        settlementStatus: isThread2 ? 'pending' : (i % 3 === 0 ? 'approved' : 'in_review'),
        resolutionNote: isThread2
          ? 'Hồ sơ bồi thường lô cách ly LOT-CL-AQ-HOLD-01 trình phê duyệt M-of-N (Giám đốc + QA Manager + Tài chính).'
          : `Đối soát bồi thường chuỗi lạnh theo hợp đồng ${contract.contractCode}.`,
        merkleRoot: sha256Short(`claim:${orgId}:${claimCode}`, 64),
        externalExecutionId: `exec-${orgId}-${claimCode.toLowerCase()}`,
        buyerCode: buyer.code,
        contractCode: contract.contractCode,
      });
    }

    // Farmer Settlements
    const farmerSettlements = [];
    const settleStatuses = ['paid', 'approved', 'pending_approval', 'draft'];
    const periods = ['2026-09', '2026-10', '2026-11'];
    for (let i = 0; i < cfg.farmerSettlements[orgId]; i += 1) {
      const n = i + 1;
      const hb = harvestBatches[i % harvestBatches.length];
      const totalAmountVnd = Math.round(hb.weightKg * hb.purchasePriceVndPerKg);
      const deductionVnd = Math.round(totalAmountVnd * 0.03);
      farmerSettlements.push({
        settlementCode: `SET-${sc}-2026-${pad(n, 3)}`,
        periodMonth: periods[i % periods.length],
        totalWeightKg: hb.weightKg,
        totalAmountVnd,
        deductionVnd,
        netPayableVnd: totalAmountVnd - deductionVnd,
        status: settleStatuses[i % settleStatuses.length],
        supplierCode: hb.supplierCode,
        harvestBatchCode: hb.batchCode,
        approverKey: 'fin1',
      });
    }

    // Cold Energy Logs
    const coldEnergyLogs = [];
    const chillerAssets = assets.filter((a) => a.kind === 'cold-chiller');
    for (let i = 0; i < cfg.coldEnergyLogs[orgId]; i += 1) {
      const n = i + 1;
      const asset = chillerAssets[i % chillerAssets.length] || assets[0];
      const isAnomaly = (isAqua && n === 1) || (i % 9 === 8);
      const tonsProcessed = round2(12 + (i % 10) * 1.5);
      const thresholdKwhPerTon = 95.0;
      const kwhPerTon = isAnomaly ? round2(118.4 + (i % 4) * 3.1) : round2(74.5 + (i % 12) * 1.4);
      const kwhConsumed = round2(tonsProcessed * kwhPerTon);
      coldEnergyLogs.push({
        logCode: `ENG-${sc}-2026-${pad(n, 3)}`,
        loggedAt: isoDateTimeOffset(baseNow, -(i * 8 + 2)),
        kwhConsumed,
        tonsProcessed,
        kwhPerTon,
        thresholdKwhPerTon,
        compressorTempC: isAnomaly ? -9.2 : round2(-18.6 + (i % 4) * 0.2),
        nh3PressureBar: isAnomaly ? 14.8 : round2(10.6 + (i % 5) * 0.4),
        anomalyFlag: isAnomaly,
        status: isAnomaly ? 'critical_cmms_opened' : (kwhPerTon > 88 ? 'warning' : 'normal'),
        assetCode: isAnomaly && isAqua ? 'CHILLER-CT-IQF-02' : asset.code,
        operatorKey: 'ot1',
      });
    }

    // AR / AP Invoices
    const invoices = [];
    const invStatuses = ['paid', 'approved', 'issued', 'overdue', 'draft'];
    const usdRate = 25400;
    for (let i = 0; i < cfg.invoices[orgId]; i += 1) {
      const n = i + 1;
      const isGolden = isAqua && n === 1;
      const typeMod = i % 4;
      const invoiceType = isGolden ? 'AR_EXPORT'
        : (typeMod === 0 ? 'AR_EXPORT' : typeMod === 1 ? 'AP_FARMER' : typeMod === 2 ? 'AP_CMMS' : 'AP_LOGISTICS');
      const invoiceCode = isGolden
        ? 'INV-AR-2026-001'
        : `INV-${invoiceType.startsWith('AR') ? 'AR' : 'AP'}-${sc}-${pad(n, 3)}`;
      const contract = exportContracts[i % exportContracts.length];
      const sup = suppliers[i % suppliers.length];
      const wo = workOrders[i % workOrders.length];
      const currency = invoiceType === 'AR_EXPORT' ? 'USD' : 'VND';
      const amount = invoiceType === 'AR_EXPORT'
        ? contract.contractValueUsd
        : (invoiceType === 'AP_CMMS' ? wo.estimatedCostVnd : 180_000_000 + (i % 10) * 35_000_000);
      const amountVnd = currency === 'USD' ? Math.round(amount * usdRate) : amount;
      invoices.push({
        invoiceCode,
        invoiceType,
        currency,
        amount,
        amountVnd,
        issuedDate: isoDateOffset(baseNow, -(2 + (i % 40))),
        dueDate: isoDateOffset(baseNow, 28 - (i % 35)),
        pkiSignatureHash: sha256Short(`inv:${orgId}:${invoiceCode}:${amountVnd}`, 64),
        status: isGolden ? 'paid' : invStatuses[i % invStatuses.length],
        contractCode: invoiceType === 'AR_EXPORT' ? contract.contractCode : null,
        supplierCode: invoiceType !== 'AR_EXPORT' ? sup.code : null,
        workOrderCode: invoiceType === 'AP_CMMS' ? wo.workOrderCode : null,
        ownerKey: 'fin1',
      });
    }

    // Core Procurement Requests & Service Tickets
    const requests = Array.from({ length: cfg.requests[orgId] }, (_, i) => {
      const n = i + 1;
      return {
        code: `REQ-${sc}-2026-${pad(n, 3)}`,
        name: n === 1
          ? `Đề xuất mua sắm Cụm van tiết lưu NH3 & Cảm biến PT100 dự phòng (${tenant.shortCode})`
          : `Đề xuất mua vật tư chuỗi lạnh & bao bì xuất khẩu #${pad(n, 3)}`,
        category: n % 2 === 0 ? 'equipment' : 'procurement',
        status: n <= 2 ? 'submitted' : (n % 3 === 0 ? 'approved' : 'draft'),
        description: `Đề xuất mua sắm phục vụ vận hành dây chuyền IQF và kho lạnh ${tenant.name}.`,
        deptCode: n % 2 === 0 ? 'DEPT-COLD' : 'DEPT-PLANT',
        requesterKey: n % 2 === 0 ? 'wh1' : 'ot1',
        assigneeKey: 'fin1',
      };
    });

    const serviceTickets = Array.from({ length: cfg.serviceTickets[orgId] }, (_, i) => {
      const n = i + 1;
      const serviceTypes = ['facilities', 'it_support', 'hr_request', 'leave'];
      const priorities = ['high', 'urgent', 'medium', 'normal'];
      return {
        code: `SRV-${sc}-2026-${pad(n, 3)}`,
        name: n === 1
          ? `Kiểm tra nguồn máy phát dự phòng Kho lạnh ${isAqua ? 'Trà Nóc' : 'Mỹ Tho'}`
          : `Phiếu hỗ trợ vận hành nội bộ ${sc} #${pad(n, 3)}`,
        serviceType: serviceTypes[i % serviceTypes.length],
        priority: priorities[i % priorities.length],
        status: n <= 2 ? 'submitted' : 'draft',
        description: `Yêu cầu hỗ trợ vận hành nội bộ từ nhân sự ${tenant.name}.`,
        deptCode: 'DEPT-COLD',
        requesterKey: n % 2 === 0 ? 'driver1' : 'wh1',
        assigneeKey: 'hr1',
      };
    });

    const paraDocs = buildParaDocsForOrg(orgId, cfg.paraDocs[orgId]);

    // ── 8 ESS Collections covering ALL staff ──
    const ess = {
      payslips: [],
      insuranceBenefits: [],
      attendanceShifts: [],
      leaveRequests: [],
      workerSupport: [],
      trainingHse: [],
      expenseClaims: [],
      personalTrackers: [],
    };

    const payMonths = ['2026-09', '2026-10', '2026-11'];
    const shiftTypes = ['day_06_14', 'afternoon_14_22', 'night_22_06', 'reefer_trip'];
    const leaveTypes = ['annual', 'comp_off', 'sick', 'business_trip'];
    const supportTypes = ['cold_ppe_minus18', 'shuttle_bus', 'dormitory', 'medical_aid', 'salary_advance'];
    const expenseCategories = ['fuel', 'port_fee', 'per_diem', 'cold_ppe', 'sample_courier'];

    for (let sIdx = 0; sIdx < staff.length; sIdx += 1) {
      const emp = staff[sIdx];
      const empShort = emp.empCode.replace(/[^A-Z0-9]/g, '');
      const isAquaDrv1 = isAqua && emp.email === 'driver1.aqua@cuulong.local';
      const isAquaDrv2 = isAqua && emp.email === 'driver2.aqua@cuulong.local';
      const isAquaWh1 = isAqua && emp.email === 'wh1.aqua@cuulong.local';
      const isAgroDrv1 = !isAqua && emp.email === 'driver1.agro@cuulong.local';
      const isColdRole = ['ldx_warehouse', 'ldx_driver', 'ldx_plant_ops', 'ldx_ot_engineer'].includes(emp.role);

      // 1. Payslips (3 consecutive months: 2026-09, 2026-10, 2026-11)
      const baseSalary = emp.role === 'ldx_director' ? 48_000_000
        : ['ldx_qa_manager', 'ldx_finance', 'ldx_auditor', 'ldx_admin'].includes(emp.role) ? 26_000_000
          : ['ldx_export_sales', 'ldx_ot_engineer', 'ldx_hr', 'ldx_dispatcher'].includes(emp.role) ? 18_500_000
            : 13_500_000 + (sIdx % 4) * 800_000;
      const coldAllowance = isColdRole ? 1_800_000 : (emp.role === 'ldx_qa_inspector' ? 900_000 : 0);

      for (let mIdx = 0; mIdx < payMonths.length; mIdx += 1) {
        const periodMonth = payMonths[mIdx];
        let payslipCode = `PAY-${periodMonth}-${empShort}`;
        if (isAquaDrv1) payslipCode = `PAY-${periodMonth}-DRV01`;
        else if (isAquaDrv2) payslipCode = `PAY-${periodMonth}-DRV02`;
        else if (isAgroDrv1) payslipCode = `PAY-${periodMonth}-AGDRV01`;

        const overtimeVnd = isColdRole ? 1_650_000 + mIdx * 250_000 : 600_000;
        const bonusVnd = mIdx === 2 ? 1_500_000 : 800_000;
        const bhxhDeductionVnd = Math.round(baseSalary * 0.105);
        const pitTaxVnd = baseSalary > 16_000_000 ? Math.round((baseSalary - 11_000_000) * 0.1) : 250_000;
        const netPayVnd = baseSalary + coldAllowance + overtimeVnd + bonusVnd - bhxhDeductionVnd - pitTaxVnd;
        ess.payslips.push({
          payslipCode,
          periodMonth,
          baseSalaryVnd: baseSalary,
          coldAllowanceVnd: coldAllowance,
          overtimeVnd,
          bonusVnd,
          bhxhDeductionVnd,
          pitTaxVnd,
          netPayVnd,
          status: mIdx < 2 ? 'paid' : 'confirmed',
          employeeEmail: emp.email,
          approverKey: 'hr1',
        });
      }

      // 2. Insurance & Benefits (1 per staff)
      const hazardTier = emp.role === 'ldx_ot_engineer' ? 'nh3_plant'
        : ['ldx_warehouse', 'ldx_driver', 'ldx_plant_ops'].includes(emp.role) ? 'frozen_minus18c'
          : emp.role === 'ldx_qa_inspector' ? 'chilled_0c'
            : 'none';
      ess.insuranceBenefits.push({
        benefitCode: `BEN-${empShort}`,
        socialInsuranceNo: `92${isAqua ? '16' : '26'}${pad(100000 + sIdx * 173, 6)}`,
        healthInsuranceNo: `DN492${pad(200000 + sIdx * 211, 6)}`,
        coldHazardTier: hazardTier,
        monthlyAllowanceVnd: coldAllowance,
        healthCheckDueDate: isoDateOffset(baseNow, 30 + (sIdx % 120)),
        status: sIdx % 11 === 10 ? 'pending_renewal' : 'active',
        employeeEmail: emp.email,
        approverKey: 'hr1',
      });

      // 3. Attendance Shifts (2-3 per staff)
      for (let sh = 0; sh < cfg.essShiftsPerStaff; sh += 1) {
        const dayOff = -(sh + 1);
        const shiftType = emp.role === 'ldx_driver' ? 'reefer_trip' : shiftTypes[(sIdx + sh) % 3];
        ess.attendanceShifts.push({
          shiftCode: `SHF-${empShort}-${pad(sh + 1, 2)}`,
          workDate: isoDateOffset(baseNow, dayOff),
          shiftType,
          checkInAt: isoDateTimeOffset(baseNow, dayOff * 24 - 1),
          checkOutAt: isoDateTimeOffset(baseNow, dayOff * 24 + 8),
          overtimeHours: isColdRole ? (sh === 0 ? 2.5 : 1.5) : 0.5,
          status: sh === 0 ? 'completed' : (sh === 1 ? 'checked_in' : 'completed'),
          employeeEmail: emp.email,
          approverKey: 'hr1',
        });
      }

      // 4. Leave Requests (1 per staff; exact frozen code for driver1)
      const leaveCode = isAquaDrv1 ? 'LEV-2026-DRV01-01' : `LEV-2026-${empShort}-01`;
      ess.leaveRequests.push({
        leaveCode,
        leaveType: isAquaDrv1 || isAquaWh1 ? 'comp_off' : leaveTypes[sIdx % leaveTypes.length],
        startDate: isoDateOffset(baseNow, 5 + (sIdx % 10)),
        endDate: isoDateOffset(baseNow, 6 + (sIdx % 10)),
        daysCount: 2,
        reason: isAquaDrv1
          ? 'Nghỉ bù sau 2 chuyến container lạnh liên tỉnh Cần Thơ — Cảng Cái Mép.'
          : isAquaWh1
            ? 'Nghỉ bù sau ca trực kiểm kê kho lạnh -18°C cuối tuần.'
            : `Đăng ký nghỉ phép kế hoạch cá nhân (${emp.empCode}).`,
        status: (isAquaDrv1 || isAquaWh1 || sIdx % 3 === 0) ? 'submitted' : 'hr_approved',
        employeeEmail: emp.email,
        approverKey: 'hr1',
      });

      // 5. Worker Support (1 per staff; exact frozen code for driver1 + -18°C PPE for wh1)
      const ticketCode = isAquaDrv1 ? 'SUPP-2026-DRV01-01' : `SUPP-2026-${empShort}-01`;
      ess.workerSupport.push({
        ticketCode,
        supportType: (isAquaDrv1 || isAquaWh1 || isColdRole) ? 'cold_ppe_minus18' : supportTypes[sIdx % supportTypes.length],
        title: isAquaDrv1
          ? 'Cấp mới áo khoác kho lạnh -18°C & găng tay cách nhiệt tài xế container'
          : isAquaWh1
            ? 'Đề nghị cấp mới bộ bảo hộ kho lạnh -18°C & ủng chống trượt Trà Nóc'
            : `Yêu cầu phúc lợi nhân viên (${emp.empCode})`,
        details: (isAquaDrv1 || isAquaWh1)
          ? 'Áo bảo hộ hiện tại đã qua 12 tháng sử dụng trong môi trường -18°C; đề nghị cấp mới size L chuẩn EN342.'
          : 'Đề nghị phòng Hành chính Nhân sự hỗ trợ theo chính sách công ty.',
        priority: (isAquaDrv1 || isAquaWh1) ? 'high' : 'normal',
        status: (isAquaDrv1 || isAquaWh1 || sIdx % 2 === 0) ? 'open' : 'fulfilled',
        employeeEmail: emp.email,
        approverKey: 'hr1',
      });

      // 6. Training & HSE Certifications (1-2 per staff; expiring in 18 days for driver1 & wh1!)
      const hsePrimaryCode = isAquaDrv1 ? 'HSE-DRV01-FC-2026' : `HSE-${empShort}-01`;
      const primaryExpiring = isAquaDrv1 || isAquaWh1;
      const primaryDaysLeft = primaryExpiring ? 18 : 120 + (sIdx % 180);
      const primaryCertType = emp.role === 'ldx_driver' ? 'fc_container_license'
        : (isAquaWh1 || emp.role === 'ldx_ot_engineer') ? 'nh3_safety'
          : emp.role === 'ldx_warehouse' ? 'forklift_cold'
            : 'haccp_food_safety';
      const primaryCertName = primaryCertType === 'fc_container_license'
        ? 'Giấy phép lái xe hạng FC Container lạnh'
        : primaryCertType === 'nh3_safety'
          ? 'Chứng chỉ An toàn Hóa chất NH3 Kho lạnh -18°C'
          : primaryCertType === 'forklift_cold'
            ? 'Chứng chỉ Vận hành Xe nâng Kho lạnh'
            : 'Chứng chỉ An toàn Thực phẩm HACCP / ISO 22000';
      ess.trainingHse.push({
        certCode: hsePrimaryCode,
        certType: primaryCertType,
        certName: primaryCertName,
        issuedDate: isoDateOffset(baseNow, -(365 - primaryDaysLeft)),
        expiryDate: isoDateOffset(baseNow, primaryDaysLeft),
        daysUntilExpiry: primaryDaysLeft,
        status: primaryExpiring ? 'expiring_soon' : 'valid',
        employeeEmail: emp.email,
        approverKey: 'hr1',
      });

      if (cfg.essTrainingPerStaff >= 2 || isAquaDrv1 || isAquaWh1) {
        const secondaryDaysLeft = 210 + (sIdx % 120);
        ess.trainingHse.push({
          certCode: `HSE-${empShort}-02`,
          certType: primaryCertType === 'haccp_food_safety' ? 'first_aid' : 'gmp_hygiene',
          certName: primaryCertType === 'haccp_food_safety'
            ? 'Chứng nhận Sơ cấp cứu & Phòng cháy Chữa cháy'
            : 'Chứng chỉ Thực hành Vệ sinh Tốt GMP Nhà máy Thực phẩm',
          issuedDate: isoDateOffset(baseNow, -(365 - secondaryDaysLeft)),
          expiryDate: isoDateOffset(baseNow, secondaryDaysLeft),
          daysUntilExpiry: secondaryDaysLeft,
          status: 'valid',
          employeeEmail: emp.email,
          approverKey: 'hr1',
        });
      }

      // 7. Expense Claims (1 per staff)
      const expCat = emp.role === 'ldx_driver' ? 'fuel'
        : emp.role === 'ldx_export_sales' ? 'port_fee'
          : emp.role === 'ldx_qa_inspector' ? 'sample_courier'
            : isColdRole ? 'cold_ppe'
              : expenseCategories[sIdx % expenseCategories.length];
      ess.expenseClaims.push({
        claimCode: `EXPCLM-${empShort}-01`,
        category: expCat,
        title: emp.role === 'ldx_driver'
          ? 'Chi phí nhiên liệu máy phát Genset container lạnh & phí cầu đường'
          : `Đề nghị thanh toán công tác phí / vật tư (${emp.empCode})`,
        amountVnd: emp.role === 'ldx_driver' ? 2_450_000 : 850_000 + (sIdx % 5) * 320_000,
        expenseDate: isoDateOffset(baseNow, -(2 + (sIdx % 14))),
        receiptRef: `HD-${sc}-${pad(202600 + sIdx, 6)}`,
        status: (isAquaDrv1 || sIdx % 3 === 0) ? 'submitted' : 'paid',
        employeeEmail: emp.email,
        approverKey: 'fin1',
      });

      // 8. Personal Trackers (1-2 per staff; 2 guaranteed for featured driver1 & wh1)
      const trkCount = (isAquaDrv1 || isAquaWh1) ? 2 : cfg.essTrackersPerStaff;
      for (let t = 0; t < trkCount; t += 1) {
        const trackerCode = isAquaDrv1
          ? `TRK-2026-DRV01-${pad(t + 1, 2)}`
          : `TRK-2026-${empShort}-${pad(t + 1, 2)}`;
        ess.personalTrackers.push({
          trackerCode,
          title: isAquaDrv1
            ? (t === 0 ? 'Kiểm tra nhiệt độ thùng container -18°C tuyến Cần Thơ — Cái Mép' : 'Nộp hồ sơ gia hạn bằng lái FC trước 18 ngày')
            : isAquaWh1
              ? (t === 0 ? 'Kiểm kê lô cách ly LOT-CL-AQ-HOLD-01 & đối chiếu FEFO' : 'Đăng ký lớp tái cấp chứng chỉ An toàn NH3')
              : (t === 0 ? `Checklist giao ca vận hành hàng ngày (${emp.empCode})` : `Ghi chú KPI tuần này (${emp.deptCode})`),
          category: emp.role === 'ldx_driver' ? (t === 0 ? 'trip_log' : 'daily_checklist')
            : (t === 0 ? 'daily_checklist' : 'shift_handover'),
          dueDate: isoDateOffset(baseNow, 2 + t * 5),
          progressPct: t === 0 ? 65 : 20,
          notes: 'Ghi chú công việc cá nhân trên cổng My-HR.',
          status: t === 0 ? 'in_progress' : 'todo',
          employeeEmail: emp.email,
          approverKey: 'self',
        });
      }
    }

    // ── 11 New Mega Enterprise OS Collections (Announcements, ResourceBookings, ItAssets, CRM, Quotes, Contracts, Licenses, Recruitment, Budgets, Projects, ProjectTasks) ──
    const annCategories = ['company_news', 'hr_policy', 'hse_alert', 'it_notice', 'event'];
    const annPriorities = ['normal', 'important', 'urgent'];
    const annStatuses = ['published', 'published', 'published', 'draft', 'archived'];
    const announcements = Array.from({ length: cfg.announcements[orgId] }, (_, i) => {
      const n = i + 1;
      const cat = annCategories[i % annCategories.length];
      return {
        code: `ANN-${sc}-2026-${pad(n, 3)}`,
        title: n === 1
          ? `Thông báo Tập đoàn: Triển khai Hệ thống LatticeDX 12 Cổng Nghiệp vụ (${tenant.shortCode})`
          : `Bản tin Nội bộ ${sc} #${pad(n, 3)} — ${cat === 'hse_alert' ? 'An toàn Kho lạnh & NH3' : cat === 'it_notice' ? 'Bảo trì Hạ tầng CNTT' : 'Chính sách & Sự kiện'}`,
        category: cat,
        priority: n <= 2 ? 'urgent' : annPriorities[i % annPriorities.length],
        status: n <= 3 ? 'published' : annStatuses[i % annStatuses.length],
        pinned: n <= 2,
        publishAt: isoDateTimeOffset(baseNow, -(i * 12)),
        expiresAt: isoDateTimeOffset(baseNow, (15 + i * 3) * 24),
        summary: `Thông báo chính thức từ Ban Điều hành & Hành chính ${tenant.name}.`,
        content: `Nội dung chi tiết thông báo ${sc} #${pad(n, 3)} áp dụng cho toàn thể CBNV chi nhánh ${tenant.name}.`,
        deptCode: n % 2 === 0 ? 'DEPT-HR' : 'DEPT-AUDIT',
        requesterKey: n % 2 === 0 ? 'hr1' : 'it_admin',
      };
    });

    const bookingTypes = ['meeting_room', 'company_car', 'canteen_meal', 'guest_pass'];
    const bookingStatuses = ['approved', 'submitted', 'completed', 'draft', 'cancelled'];
    const bookingResources = {
      meeting_room: isAqua ? 'Phòng họp Mekong 01 (Trà Nóc)' : 'Phòng họp Sông Tiền 01 (Mỹ Tho)',
      company_car: isAqua ? 'Xe công tác 7 chỗ 65A-188.22' : 'Xe công tác 7 chỗ 63A-266.15',
      canteen_meal: isAqua ? 'Suất ăn ca KCN Trà Nóc II' : 'Suất ăn ca Nhà máy Mỹ Tho',
      guest_pass: isAqua ? 'Thẻ khách Tham quan Audit EU/ASC' : 'Thẻ khách Thẩm định GlobalGAP',
    };
    const resourceBookings = Array.from({ length: cfg.resourceBookings[orgId] }, (_, i) => {
      const n = i + 1;
      const rType = bookingTypes[i % bookingTypes.length];
      // Guarantee >= 8 current-week bookings spanning -2d..+5d around baseNow for Calendar view
      const dayShift = i < 12 ? (i % 7) - 2 : (i % 14) - 5;
      const startHourOffset = dayShift * 24 + (i % 3) * 2;
      const emp = staff[i % staff.length];
      return {
        code: `BKG-${sc}-2026-${pad(n, 3)}`,
        title: `${rType === 'meeting_room' ? 'Họp giao ban' : rType === 'company_car' ? 'Công tác vùng nguyên liệu' : rType === 'canteen_meal' ? 'Đặt suất ăn tăng ca' : 'Tiếp đón đoàn kiểm định'} #${pad(n, 3)}`,
        resourceType: rType,
        resourceName: bookingResources[rType],
        startAt: isoDateTimeOffset(baseNow, startHourOffset),
        endAt: isoDateTimeOffset(baseNow, startHourOffset + 2),
        attendeesCount: rType === 'canteen_meal' ? 24 : 4 + (i % 8),
        locationNote: isAqua ? 'Trụ sở Trà Nóc II, Cần Thơ' : 'Nhà máy Mỹ Tho, Tiền Giang',
        purpose: `Đăng ký sử dụng tài nguyên hành chính ${tenant.shortCode} phục vụ vận hành.`,
        status: i < 4 ? 'approved' : bookingStatuses[i % bookingStatuses.length],
        requesterEmail: emp.email,
        assigneeKey: 'it_admin',
        deptCode: emp.deptCode,
      };
    });

    // 9th ESS Collection: latticeCustomItAssets (1 per staff + extra in_stock/maintenance/retired pool)
    const itCategories = ['laptop', 'barcode_scanner', 'radio_coldroom', 'software_license', 'ppe_cold_kit', 'vehicle_gps'];
    const itAssets = [];
    for (let sIdx = 0; sIdx < staff.length; sIdx += 1) {
      const emp = staff[sIdx];
      const empShort = emp.empCode.replace(/[^A-Z0-9]/g, '');
      const cat = emp.role === 'ldx_driver' ? 'vehicle_gps'
        : emp.role === 'ldx_warehouse' ? 'barcode_scanner'
          : ['ldx_plant_ops', 'ldx_ot_engineer'].includes(emp.role) ? 'radio_coldroom'
            : 'laptop';
      itAssets.push({
        code: `ITA-${empShort}-01`,
        assetName: cat === 'vehicle_gps' ? `Bộ GPS & Nhiệt kế Container (${emp.empCode})`
          : cat === 'barcode_scanner' ? `Máy quét Mã vạch Kho lạnh Zebra (${emp.empCode})`
            : cat === 'radio_coldroom' ? `Bộ đàm Chống lạnh Kho IQF (${emp.empCode})`
              : `Laptop Doanh nghiệp ThinkPad (${emp.empCode})`,
        category: cat,
        serialNo: `SN-${sc}-${pad(10000 + sIdx * 37, 6)}`,
        modelSpec: cat === 'laptop' ? 'ThinkPad L14 Gen 5 / 16GB / 512GB' : 'Industrial Cold-Rated -25°C',
        status: 'assigned',
        assignedAt: isoDateTimeOffset(baseNow, -(30 + sIdx) * 24),
        warrantyEndDate: isoDateTimeOffset(baseNow, (365 + sIdx * 10) * 24),
        purchaseCostVnd: cat === 'laptop' ? 22_500_000 : 8_900_000,
        conditionNote: 'Đang sử dụng tốt, đã bàn giao biên bản.',
        employeeEmail: emp.email,
        approverKey: 'it_admin',
        deptCode: emp.deptCode,
      });
    }
    const extraPoolStatuses = ['in_stock', 'maintenance', 'retired'];
    for (let j = 0; j < cfg.itAssetsStockExtra[orgId]; j += 1) {
      const n = j + 1;
      const cat = itCategories[j % itCategories.length];
      const st = extraPoolStatuses[j % extraPoolStatuses.length];
      itAssets.push({
        code: `ITA-${sc}-POOL-${pad(n, 3)}`,
        assetName: `Thiết bị Dự phòng IT/BHLĐ ${sc} #${pad(n, 3)}`,
        category: cat,
        serialNo: `SN-POOL-${sc}-${pad(5000 + n, 5)}`,
        modelSpec: 'Standard Enterprise Spec 2026',
        status: st,
        assignedAt: isoDateTimeOffset(baseNow, -(60 + j) * 24),
        warrantyEndDate: isoDateTimeOffset(baseNow, (240 + j * 15) * 24),
        purchaseCostVnd: 12_000_000 + j * 1_500_000,
        conditionNote: st === 'maintenance' ? 'Đang hiệu chuẩn tại phòng IT/OT.' : 'Sẵn sàng cấp phát tại kho CNTT.',
        employeeEmail: staff.find((s) => s.key === 'it_admin')?.email || staff[0].email,
        approverKey: 'it_admin',
        deptCode: 'DEPT-HR',
      });
    }

    const crmChannels = ['domestic_supermarket', 'distributor', 'horeca', 'export_eu', 'export_jp', 'export_us'];
    const crmStages = ['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost'];
    const crmLeads = Array.from({ length: cfg.crmLeads[orgId] }, (_, i) => {
      const n = i + 1;
      const buyer = buyers[i % buyers.length];
      const stage = crmStages[i % crmStages.length];
      return {
        code: `CRM-${sc}-2026-${pad(n, 3)}`,
        leadName: `Cơ hội B2B ${buyer.name.slice(0, 32)} — Lô Q4 #${pad(n, 3)}`,
        companyName: buyer.name,
        contactName: `Phụ trách Thu mua ${buyer.country}`,
        contactPhone: `+84-292-388-${pad(1000 + n, 4)}`,
        channel: crmChannels[i % crmChannels.length],
        productInterest: skus[i % skus.length].name,
        stage,
        estimatedValueVnd: 850_000_000 + (i % 8) * 320_000_000,
        probabilityPct: stage === 'won' ? 100 : stage === 'lost' ? 0 : 20 + (i % 5) * 15,
        expectedCloseDate: isoDateTimeOffset(baseNow, (10 + (i % 35)) * 24),
        nextAction: 'Gửi mẫu test HACCP & bảng báo giá FOB/CIF mới nhất.',
        assigneeKey: 'sales1',
        requesterKey: 'sales1',
        deptCode: 'DEPT-SALES',
      };
    });

    const quoteChannels = ['domestic_b2b', 'export_fob', 'export_cif'];
    const quoteCurrencies = ['USD', 'EUR', 'JPY', 'VND'];
    const quoteStatuses = ['draft', 'submitted', 'approved', 'sent', 'accepted', 'rejected'];
    const salesQuotes = Array.from({ length: cfg.salesQuotes[orgId] }, (_, i) => {
      const n = i + 1;
      const lead = crmLeads[i % crmLeads.length];
      const buyer = buyers[i % buyers.length];
      const currency = quoteCurrencies[i % quoteCurrencies.length];
      const totalAmount = currency === 'VND' ? 680_000_000 : (currency === 'JPY' ? 4_500_000 : 42_000 + (i % 6) * 12_500);
      const totalAmountVnd = currency === 'VND' ? totalAmount : (currency === 'JPY' ? totalAmount * 170 : totalAmount * 25_400);
      return {
        code: `QTE-${sc}-2026-${pad(n, 3)}`,
        quoteTitle: `Báo giá Xuất khẩu ${skus[i % skus.length].skuCode} — ${buyer.code}`,
        buyerName: buyer.name,
        channel: quoteChannels[i % quoteChannels.length],
        currency,
        totalAmount,
        totalAmountVnd,
        validUntil: isoDateTimeOffset(baseNow, (14 + (i % 30)) * 24),
        paymentTerms: currency === 'VND' ? 'Chuyển khoản 30 ngày' : 'L/C at sight / T/T 30% deposit',
        deliveryWindow: 'ETD trong 21 ngày từ ngày xác nhận PO',
        status: quoteStatuses[i % quoteStatuses.length],
        notes: `Báo giá B2B theo cơ hội ${lead.code}.`,
        leadCode: lead.code,
        buyerCode: buyer.code,
        requesterKey: 'sales1',
        assigneeKey: 'fin1',
      };
    });

    const contractTypes = ['labor', 'supplier_htx', 'export_sales', 'cold_lease', 'it_service', 'logistics_3pl'];
    const riskLevels = ['low', 'medium', 'high', 'critical'];
    const corpStatuses = ['active', 'legal_review', 'expiring_soon', 'draft', 'expired', 'terminated'];
    const corporateContracts = Array.from({ length: cfg.corporateContracts[orgId] }, (_, i) => {
      const n = i + 1;
      const cType = contractTypes[i % contractTypes.length];
      const st = i < 3 ? 'expiring_soon' : corpStatuses[i % corpStatuses.length];
      const daysUntilEnd = st === 'expiring_soon' ? 15 + (i % 10) : st === 'expired' ? -15 : 180 + (i % 180);
      return {
        code: `CTR-${sc}-2026-${pad(n, 3)}`,
        contractTitle: `Hợp đồng ${cType.toUpperCase()} ${tenant.shortCode} #${pad(n, 3)}`,
        contractType: cType,
        counterparty: cType === 'export_sales' ? buyers[i % buyers.length].name : suppliers[i % suppliers.length].name,
        contractValueVnd: 450_000_000 + (i % 10) * 280_000_000,
        startDate: isoDateTimeOffset(baseNow, -180 * 24),
        endDate: isoDateTimeOffset(baseNow, daysUntilEnd * 24),
        renewalAlertDays: 30,
        riskLevel: st === 'expiring_soon' ? 'high' : riskLevels[i % riskLevels.length],
        status: st,
        keyTerms: 'Điều khoản tuân thủ SLA chuỗi lạnh, thanh toán và bảo mật dữ liệu theo quy chuẩn tập đoàn.',
        deptCode: cType === 'it_service' ? 'DEPT-HR' : cType === 'export_sales' ? 'DEPT-SALES' : 'DEPT-AUDIT',
        requesterKey: 'legal_counsel',
        assigneeKey: 'legal_counsel',
      };
    });

    const stdTypes = ['ASC', 'BAP', 'GlobalGAP', 'HACCP', 'ISO22000', 'PCCC', 'EIA_Env', 'FarmCode', 'FoodSafety'];
    const licStatuses = ['valid', 'expiring_soon', 'audit_pending', 'suspended'];
    const complianceLicenses = Array.from({ length: cfg.complianceLicenses[orgId] }, (_, i) => {
      const n = i + 1;
      const std = stdTypes[i % stdTypes.length];
      const st = i < 3 ? 'expiring_soon' : licStatuses[i % licStatuses.length];
      const expDays = st === 'expiring_soon' ? 20 + (i % 8) : 240 + (i % 180);
      return {
        code: `LIC-${sc}-2026-${pad(n, 3)}`,
        licenseName: `Chứng nhận ${std} — ${locPool[i % locPool.length].name.slice(0, 42)}`,
        standardType: std,
        certificateNo: `CERT-${std}-${sc}-${pad(202600 + n, 6)}`,
        issuingAuthority: std === 'PCCC' || std === 'EIA_Env' ? 'Cơ quan Quản lý Nhà nước VN' : 'Tổ chức Đánh giá Quốc tế SGS / Bureau Veritas',
        issueDate: isoDateTimeOffset(baseNow, -300 * 24),
        expiryDate: isoDateTimeOffset(baseNow, expDays * 24),
        auditScore: round2(91.5 + (i % 8) * 0.9),
        status: st,
        nextAuditNote: 'Chuẩn bị hồ sơ truy xuất nguồn gốc, nhật ký nhiệt độ và kiểm nghiệm định kỳ.',
        deptCode: 'DEPT-QA',
        locCode: locPool[i % locPool.length].locCode,
        assigneeKey: 'legal_counsel',
      };
    });

    const empTypes = ['full_time', 'shift_worker', 'seasonal', 'intern'];
    const hiringStages = ['open', 'screening', 'interview', 'offer', 'onboarding', 'closed'];
    const recruitmentOpenings = Array.from({ length: cfg.recruitmentOpenings[orgId] }, (_, i) => {
      const n = i + 1;
      const stage = hiringStages[i % hiringStages.length];
      const dept = departments[i % departments.length];
      return {
        code: `REC-${sc}-2026-${pad(n, 3)}`,
        positionTitle: i === 0
          ? `Tuyển dụng Kỹ sư Cơ điện Lạnh NH3 & SCADA (${tenant.shortCode})`
          : `Vị trí ${dept.name.slice(0, 32)} #${pad(n, 3)}`,
        workSite: isAqua ? 'KCN Trà Nóc II, Cần Thơ' : 'KCN Mỹ Tho, Tiền Giang',
        employmentType: empTypes[i % empTypes.length],
        hiringStage: stage,
        headcount: 2 + (i % 4),
        filledCount: stage === 'closed' ? 2 : (stage === 'onboarding' ? 1 : 0),
        candidateName: `Ứng viên Nguyễn Văn ${String.fromCharCode(65 + (i % 20))}`,
        candidatePhone: `0907${pad(110000 + n * 131, 6)}`,
        salaryBandVnd: 15_000_000 + (i % 6) * 4_500_000,
        targetStartDate: isoDateTimeOffset(baseNow, (14 + (i % 30)) * 24),
        notes: 'Tuyển dụng theo kế hoạch nhân sự năm 2026; mức lương thuộc quyền HR/Finance/Ban Giám đốc.',
        deptCode: dept.code,
        requesterKey: 'hr1',
        assigneeKey: 'hr1',
      };
    });

    const fiscalPeriods = ['2026-Q3', '2026-Q4', '2026-FY'];
    const costCats = ['payroll', 'raw_material', 'cold_energy', 'maintenance', 'it_ops', 'marketing', 'admin', 'capex'];
    const budgetStatuses = ['draft', 'submitted', 'approved', 'over_budget', 'closed'];
    const departmentBudgets = Array.from({ length: cfg.departmentBudgets[orgId] }, (_, i) => {
      const n = i + 1;
      const dept = departments[i % departments.length];
      const cat = costCats[i % costCats.length];
      const st = budgetStatuses[i % budgetStatuses.length];
      const plannedVnd = 350_000_000 + (i % 8) * 150_000_000;
      const committedVnd = Math.round(plannedVnd * 0.72);
      const actualVnd = st === 'over_budget' ? Math.round(plannedVnd * 1.14) : Math.round(plannedVnd * 0.65);
      const variancePct = round2(((actualVnd - plannedVnd) / plannedVnd) * 100);
      return {
        code: `BGT-${sc}-2026-${pad(n, 3)}`,
        budgetTitle: `Ngân sách ${cat.toUpperCase()} — ${dept.code} (${fiscalPeriods[i % fiscalPeriods.length]}) #${pad(n, 3)}`,
        fiscalPeriod: fiscalPeriods[i % fiscalPeriods.length],
        costCategory: cat,
        plannedVnd,
        committedVnd,
        actualVnd,
        variancePct,
        status: st,
        justification: `Kế hoạch chi phí ${cat} cho ${dept.name} kỳ ${fiscalPeriods[i % fiscalPeriods.length]}.`,
        deptCode: dept.code,
        requesterKey: 'fin1',
        assigneeKey: 'fin1',
      };
    });

    const projTypes = ['capex_factory', 'digital_dx', 'export_market', 'esg_green', 'haccp_cert', 'hr_culture'];
    const projPriorities = ['low', 'medium', 'high', 'critical'];
    const projStatuses = ['planning', 'in_progress', 'at_risk', 'completed', 'on_hold'];
    const projects = Array.from({ length: cfg.projects[orgId] }, (_, i) => {
      const n = i + 1;
      const pType = projTypes[i % projTypes.length];
      const st = projStatuses[i % projStatuses.length];
      return {
        code: `PRJ-${sc}-2026-${pad(n, 3)}`,
        projectName: n === 1
          ? `Dự án Chuyển đổi số LatticeDX Mega OS & Tự động hóa Kho lạnh (${tenant.shortCode})`
          : `Sáng kiến ${pType.toUpperCase()} #${pad(n, 3)} (${tenant.shortCode})`,
        projectType: pType,
        priority: n <= 2 ? 'critical' : projPriorities[i % projPriorities.length],
        status: st,
        startDate: isoDateTimeOffset(baseNow, -45 * 24),
        targetEndDate: isoDateTimeOffset(baseNow, (45 + i * 10) * 24),
        progressPct: st === 'completed' ? 100 : 25 + (i % 6) * 12,
        budgetVnd: 1_200_000_000 + (i % 5) * 450_000_000,
        okrObjective: `OKR-2026-${pad(n, 2)}: Nâng hiệu suất vận hành chuỗi lạnh lên +15% và 0 vi phạm HACCP`,
        summary: `Dự án chiến lược Tập đoàn triển khai tại ${tenant.name}.`,
        deptCode: departments[i % departments.length].code,
        requesterKey: 'pmo_lead',
        assigneeKey: 'pmo_lead',
      };
    });

    const taskTypes = ['milestone', 'task', 'okr_kr', 'meeting_action'];
    const taskPriorities = ['low', 'medium', 'high', 'urgent'];
    const taskStatuses = ['backlog', 'todo', 'in_progress', 'review', 'done', 'blocked'];
    const projectTasks = Array.from({ length: cfg.projectTasks[orgId] }, (_, i) => {
      const n = i + 1;
      const proj = projects[i % projects.length];
      const st = taskStatuses[i % taskStatuses.length];
      const emp = staff[i % staff.length];
      return {
        code: `TSK-${sc}-2026-${pad(n, 3)}`,
        taskTitle: `Hạng mục ${proj.code} — ${taskTypes[i % taskTypes.length]} #${pad(n, 3)}`,
        taskType: taskTypes[i % taskTypes.length],
        priority: taskPriorities[i % taskPriorities.length],
        status: st,
        startDate: isoDateTimeOffset(baseNow, ((i % 7) - 2) * 24),
        dueDate: isoDateTimeOffset(baseNow, ((i % 10) + 2) * 24),
        progressPct: st === 'done' ? 100 : st === 'backlog' ? 0 : 30 + (i % 5) * 15,
        notes: `Theo dõi tiến độ cột mốc dự án ${proj.code} trên cổng Projects & OKR.`,
        projectCode: proj.code,
        deptCode: proj.deptCode,
        requesterKey: 'pmo_lead',
        assigneeEmail: emp.email,
      };
    });

    return {
      tenant,
      departments,
      staff,
      locations,
      farmSources,
      assets,
      telemetryPerAsset: cfg.telemetryPerAsset,
      telemetryPointsCount,
      skus,
      suppliers,
      buyers,
      harvestBatches,
      productionRuns,
      stockLots,
      exportContracts,
      orders,
      customsDocs,
      epodCount,
      invoices,
      labInspections,
      qaDeviations,
      workOrders,
      incidentCases,
      partnerClaims,
      farmerSettlements,
      coldEnergyLogs,
      paraDocs,
      requests,
      serviceTickets,
      ess,
      announcements,
      resourceBookings,
      itAssets,
      crmLeads,
      salesQuotes,
      corporateContracts,
      complianceLicenses,
      recruitmentOpenings,
      departmentBudgets,
      projects,
      projectTasks,
    };
  });

  const totals = tenants.reduce(
    (acc, t) => {
      acc.tenants += 1;
      acc.departments += t.departments.length;
      acc.staff += t.staff.length;
      acc.locations += t.locations.length;
      acc.farmSources += t.farmSources.length;
      acc.assets += t.assets.length;
      acc.telemetryPoints += t.telemetryPointsCount;
      acc.skus += t.skus.length;
      acc.suppliers += t.suppliers.length;
      acc.buyers += t.buyers.length;
      acc.harvestBatches += t.harvestBatches.length;
      acc.productionRuns += t.productionRuns.length;
      acc.stockLots += t.stockLots.length;
      acc.exportContracts += t.exportContracts.length;
      acc.orders += t.orders.length;
      acc.orderLines += t.orders.reduce((s, o) => s + o.lines.length, 0);
      acc.customsDocs += t.customsDocs.length;
      acc.epods += t.epodCount;
      acc.invoices += t.invoices.length;
      acc.labInspections += t.labInspections.length;
      acc.qaDeviations += t.qaDeviations.length;
      acc.workOrders += t.workOrders.length;
      acc.incidentCases += t.incidentCases.length;
      acc.partnerClaims += t.partnerClaims.length;
      acc.farmerSettlements += t.farmerSettlements.length;
      acc.coldEnergyLogs += t.coldEnergyLogs.length;
      acc.paraDocs += t.paraDocs.length;
      acc.requests += t.requests.length;
      acc.serviceTickets += t.serviceTickets.length;
      acc.announcements += t.announcements.length;
      acc.resourceBookings += t.resourceBookings.length;
      acc.itAssets += t.itAssets.length;
      acc.crmLeads += t.crmLeads.length;
      acc.salesQuotes += t.salesQuotes.length;
      acc.corporateContracts += t.corporateContracts.length;
      acc.complianceLicenses += t.complianceLicenses.length;
      acc.recruitmentOpenings += t.recruitmentOpenings.length;
      acc.departmentBudgets += t.departmentBudgets.length;
      acc.projects += t.projects.length;
      acc.projectTasks += t.projectTasks.length;
      acc.newModulesTotal +=
        t.announcements.length
        + t.resourceBookings.length
        + t.itAssets.length
        + t.crmLeads.length
        + t.salesQuotes.length
        + t.corporateContracts.length
        + t.complianceLicenses.length
        + t.recruitmentOpenings.length
        + t.departmentBudgets.length
        + t.projects.length
        + t.projectTasks.length;
      acc.essTotal +=
        t.ess.payslips.length
        + t.ess.insuranceBenefits.length
        + t.ess.attendanceShifts.length
        + t.ess.leaveRequests.length
        + t.ess.workerSupport.length
        + t.ess.trainingHse.length
        + t.ess.expenseClaims.length
        + t.ess.personalTrackers.length
        + t.itAssets.length;
      return acc;
    },
    {
      tenants: 0,
      departments: 0,
      staff: 0,
      locations: 0,
      farmSources: 0,
      assets: 0,
      telemetryPoints: 0,
      skus: 0,
      suppliers: 0,
      buyers: 0,
      harvestBatches: 0,
      productionRuns: 0,
      stockLots: 0,
      exportContracts: 0,
      orders: 0,
      orderLines: 0,
      customsDocs: 0,
      epods: 0,
      invoices: 0,
      labInspections: 0,
      qaDeviations: 0,
      workOrders: 0,
      incidentCases: 0,
      partnerClaims: 0,
      farmerSettlements: 0,
      coldEnergyLogs: 0,
      paraDocs: 0,
      requests: 0,
      serviceTickets: 0,
      announcements: 0,
      resourceBookings: 0,
      itAssets: 0,
      crmLeads: 0,
      salesQuotes: 0,
      corporateContracts: 0,
      complianceLicenses: 0,
      recruitmentOpenings: 0,
      departmentBudgets: 0,
      projects: 0,
      projectTasks: 0,
      newModulesTotal: 0,
      essTotal: 0,
    },
  );

  return {
    scale,
    generatedAt: baseNow.toISOString(),
    tenants,
    totals,
  };
}

// ── Cheat-Sheet Formatter (Zero Secrets / Tokens) ───────────────────────────

export function formatDemoAccountCheatSheet(plan, { origin = DEFAULT_ORIGIN, passwordEnvLabel = 'NATIVE_DEMO_PASSWORD / --demo-password' } = {}) {
  const lines = [
    '# CuuLong AquaAgro Group — 18-Role Enterprise Demo Account Cheat-Sheet',
    '',
    `- **Origin**: \`${origin}\``,
    `- **Scale**: \`${plan.scale}\` (${plan.totals.staff} staff accounts across ${plan.totals.tenants} isolated RLS tenants)`,
    `- **Demo Password Policy**: Configured via \`${passwordEnvLabel}\` (never printed in plaintext tokens or secrets).`,
    '- **Host Root Admin**: `admin@nocobase.com` (preserved untouched with `root` role).',
    '',
    '## Representative Accounts Across All 18 Roles',
    '',
    '| # | Role (`ldx_*`) | Tenant | Email | Username | Dept | Portals (`/p/*`) |',
    '|---|---|---|---|---|---|---|',
  ];

  const rows = [];
  for (const t of plan.tenants) {
    for (const s of t.staff) {
      if (s.flagship) rows.push(s);
    }
  }
  // Ensure every single one of the 18 roles appears at least once even if not flagged
  const seenRoles = new Set(rows.map((r) => r.role));
  for (const role of ALL_18_ROLES) {
    if (!seenRoles.has(role)) {
      for (const t of plan.tenants) {
        const hit = t.staff.find((s) => s.role === role);
        if (hit) {
          rows.push(hit);
          seenRoles.add(role);
          break;
        }
      }
    }
  }

  rows.forEach((s, idx) => {
    const portals = (ROLE_PORTAL_MAP[s.role] || ['my-hr']).map((p) => `/p/${p}`).join(', ');
    lines.push(`| ${idx + 1} | \`${s.role}\` | \`${s.organizationId}\` | \`${s.email}\` | \`${s.username}\` | \`${s.deptCode}\` | ${portals} |`);
  });

  lines.push(
    '',
    '## Golden Traceable Threads & RLS Canary',
    '',
    '- **Thread 1 (Green Farm→Port→Cash→PKI, `cuulong-aqua`)**: `FARM-ST-01` → `SUP-HTX-MYXUYEN-01` → `HB-AQ-2026-001` → `IQF-AQ-2026-001` → `LAB-HACCP-2026-001` → `LOT-CL-AQ-001` → `EXP-CL-2026-001` → `ORD-CL-2026-001` (ePOD + Ed25519 PKI + Chatter) → `CUST-CL-2026-001` → `INV-AR-2026-001`.',
    '- **Thread 2 (Red Cold Excursion `-18°C` → `-9.2°C`, `cuulong-aqua`)**: `CHILLER-CT-IQF-02` → `INC-CL-2026-001` → `LOT-CL-AQ-HOLD-01` (`hold_mkt`) → `CAPA-CL-2026-001` → `WO-CL-2026-001` → `CLM-CL-2026-001` (M-of-N Pending Approval) + AI HITL Proposal citing `SOP-HACCP-COLD-EXCURSION-01`.',
    '- **Thread 3 (Alive ESS + Director Delegation, `cuulong-aqua`)**: `driver1.aqua@cuulong.local` (`PAY-2026-09-DRV01`, `PAY-2026-10-DRV01`, `PAY-2026-11-DRV01`, `LEV-2026-DRV01-01`, `HSE-DRV01-FC-2026` expiring in 18d + unread alert, `SUPP-2026-DRV01-01`, `TRK-2026-DRV01-01`); `driver2.aqua@cuulong.local` (`PAY-2026-11-DRV02`); active Delegation `director.aqua` → `qa.mgr.aqua` (`ldx_director` on `latticeCustomPartnerClaims`).',
    '- **RLS Canary (`cuulong-agro`)**: `FARM-TG-01`, `SKU-AG-DURIAN-RI6-IQF`, `HB-AG-2026-001`, `EXP-AG-2026-001`, `PAY-2026-11-AGDRV01`.',
    '',
  );

  return lines.join('\n');
}

// ── Idempotent Live Seeding Helpers ─────────────────────────────────────────

async function ensureOrganization(api, tenant) {
  const filter = encodeURIComponent(JSON.stringify({ organizationId: tenant.organizationId }));
  const existing = unwrapList(await api(`latticeOrganizations:list?filter=${filter}&pageSize=5`))[0] || null;
  if (!existing) {
    const created = await api('latticeOrganizations:create', {
      method: 'POST',
      values: {
        organizationId: tenant.organizationId,
        name: tenant.name,
        region: tenant.region || 'VN',
        status: 'active',
        active: true,
        metadataJson: tenant.metadataJson,
      },
    });
    return { created: true, organizationId: tenant.organizationId, id: created?.id ?? null };
  }
  if (existing.name !== tenant.name || existing.active !== true || existing.status !== 'active') {
    await api(`latticeOrganizations:update?filterByTk=${existing.id}`, {
      method: 'POST',
      values: { name: tenant.name, status: 'active', active: true, metadataJson: tenant.metadataJson },
    });
    return { created: false, updated: true, organizationId: tenant.organizationId, id: existing.id };
  }
  return { created: false, updated: false, organizationId: tenant.organizationId, id: existing.id };
}

async function ensureDepartments(api, orgId, deptSpecs) {
  const existing = await listAllByOrg(api, 'latticeDepartments', orgId);
  const byCode = new Map(existing.map((d) => [d.code, d]));
  let created = 0;
  let reused = 0;
  for (const spec of deptSpecs) {
    if (byCode.has(spec.code)) {
      reused += 1;
      continue;
    }
    const row = await api('latticeDepartments:create', {
      method: 'POST',
      values: {
        code: spec.code,
        name: spec.name,
        organizationId: orgId,
        active: true,
      },
    });
    byCode.set(spec.code, row);
    created += 1;
  }
  return { byCode, created, reused };
}

async function enforceExclusiveDemoRole(api, user, expectedRole, adminEmail) {
  if (!user?.id) return { roleUpdated: false };
  const emailLower = String(user.email || '').trim().toLowerCase();
  if (emailLower === String(adminEmail || DEFAULT_ADMIN_EMAIL).trim().toLowerCase()) {
    return { roleUpdated: false, skippedRoot: true };
  }
  const existingRoles = Array.isArray(user.roles)
    ? user.roles.map((r) => (typeof r === 'string' ? r : r?.name)).filter(Boolean)
    : [];
  if (existingRoles.includes('root')) {
    return { roleUpdated: false, skippedRoot: true };
  }

  let roleUpdated = false;
  if (!existingRoles.includes(expectedRole)) {
    await api(`roles/${expectedRole}/users:add`, {
      method: 'POST',
      values: { tk: [user.id] },
    }).catch(async () => {
      await api(`users:update?filterByTk=${user.id}`, {
        method: 'POST',
        values: { roles: [expectedRole] },
      });
    });
    roleUpdated = true;
  }

  // Strip 'member' or any extraneous roles so user holds ONLY its exact ldx_* role
  const extraRoles = existingRoles.filter((r) => r !== expectedRole);
  if (extraRoles.length > 0 || existingRoles.length === 0) {
    const toRemove = new Set([...extraRoles, 'member']);
    toRemove.delete(expectedRole);
    let removedAll = true;
    for (const extraRole of toRemove) {
      if (existingRoles.length > 0 && !existingRoles.includes(extraRole)) continue;
      const ok = await api(`roles/${extraRole}/users:remove`, {
        method: 'POST',
        values: { tk: [user.id] },
      }).then(() => true).catch(() => false);
      if (!ok) removedAll = false;
      else roleUpdated = true;
    }
    if (!removedAll) {
      await api(`users:update?filterByTk=${user.id}`, {
        method: 'POST',
        values: { roles: [expectedRole] },
      }).catch(() => null);
      roleUpdated = true;
    }
  }

  // Ensure default role flag is set cleanly on rolesUsers (best-effort)
  const ruFilter = encodeURIComponent(JSON.stringify({ userId: user.id, roleName: expectedRole }));
  await api(`rolesUsers:update?filter=${ruFilter}`, {
    method: 'POST',
    values: { default: true },
  }).catch(() => null);

  return { roleUpdated };
}

async function ensureStaffAccountsAndEmployees(api, orgId, staffSpecs, deptsByCode, { adminEmail, demoPassword }) {
  const existingEmps = await listAllByOrg(api, 'latticeEmployees', orgId);
  const empsByCode = new Map(existingEmps.map((e) => [e.code, e]));
  const empsByUserId = new Map(existingEmps.filter((e) => e?.userId != null).map((e) => [Number(e.userId), e]));

  const staffByEmail = new Map();
  const staffByKey = new Map();
  let usersCreated = 0;
  let usersReused = 0;
  let passwordsReset = 0;
  let employeesCreated = 0;
  let employeesReused = 0;

  for (const spec of staffSpecs) {
    assert.notEqual(
      spec.email.toLowerCase(),
      String(adminEmail).toLowerCase(),
      'Demo staff spec must never collide with root adminEmail',
    );

    let user = unwrapList(
      await api(`users:list?filter=${encodeURIComponent(JSON.stringify({ email: spec.email }))}&appends[]=roles&pageSize=5`),
    )[0] || null;
    if (!user && spec.username) {
      user = unwrapList(
        await api(`users:list?filter=${encodeURIComponent(JSON.stringify({ username: spec.username }))}&appends[]=roles&pageSize=5`),
      )[0] || null;
    }

    if (!user) {
      user = await api('users:create', {
        method: 'POST',
        values: {
          username: spec.username,
          email: spec.email,
          nickname: spec.name,
          password: demoPassword,
          roles: [spec.role],
        },
      });
      usersCreated += 1;
      // Refresh with appended roles so we can strip any host auto-attached 'member' role
      const refreshed = unwrapList(
        await api(`users:list?filter=${encodeURIComponent(JSON.stringify({ email: spec.email }))}&appends[]=roles&pageSize=5`),
      )[0];
      if (refreshed?.id) user = refreshed;
      await enforceExclusiveDemoRole(api, user, spec.role, adminEmail);
    } else {
      usersReused += 1;
      await enforceExclusiveDemoRole(api, user, spec.role, adminEmail);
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
          passwordsReset += 1;
        }
      }
    }

    assert.ok(user?.id, `User account missing for ${spec.email}`);
    const userId = Number(user.id);
    const deptId = deptsByCode.get(spec.deptCode)?.id ?? null;

    let emp = empsByUserId.get(userId) || empsByCode.get(spec.empCode) || null;
    if (!emp) {
      // Cross-check global unique userId constraint before creating
      const byUid = unwrapList(
        await api(`latticeEmployees:list?filter=${encodeURIComponent(JSON.stringify({ userId }))}&pageSize=5`),
      )[0] || null;
      emp = byUid;
    }

    if (!emp) {
      emp = await api('latticeEmployees:create', {
        method: 'POST',
        values: {
          code: spec.empCode,
          name: spec.name,
          email: spec.email,
          identitySubject: `cuulong:${orgId}:${spec.empCode}`,
          organizationId: orgId,
          userId,
          active: true,
          ...(deptId != null ? { departmentId: deptId } : {}),
        },
      });
      employeesCreated += 1;
    } else {
      employeesReused += 1;
      const needsUpdate = emp.organizationId === orgId
        && (emp.userId == null || emp.active !== true || (deptId != null && emp.departmentId == null));
      if (needsUpdate) {
        emp = await api(`latticeEmployees:update?filterByTk=${emp.id}`, {
          method: 'POST',
          values: {
            userId,
            active: true,
            email: spec.email,
            name: spec.name,
            ...(deptId != null ? { departmentId: deptId } : {}),
          },
        });
      }
    }

    empsByCode.set(emp.code || spec.empCode, emp);
    empsByUserId.set(userId, emp);

    const record = {
      ...spec,
      userId,
      employeeId: Number(emp.id),
      departmentId: emp.departmentId ?? deptId,
    };
    staffByEmail.set(spec.email, record);
    if (!staffByKey.has(spec.key)) staffByKey.set(spec.key, record);
  }

  return { staffByEmail, staffByKey, usersCreated, usersReused, passwordsReset, employeesCreated, employeesReused };
}

async function ensureKeyedCollection(api, collection, orgId, keyField, records, { concurrency = 1, postCheck = null } = {}) {
  const existing = await listAllByOrg(api, collection, orgId);
  const byKey = new Map();
  for (const row of existing) {
    if (row && row[keyField] != null) byKey.set(String(row[keyField]), row);
  }

  let created = 0;
  let reused = 0;
  let patched = 0;

  const toCreate = [];
  const toCheck = [];
  for (const spec of records) {
    const k = String(spec[keyField]);
    if (byKey.has(k)) {
      reused += 1;
      if (postCheck) toCheck.push({ spec, row: byKey.get(k) });
    } else {
      toCreate.push(spec);
    }
  }

  await runWithConcurrency(toCreate, concurrency, async (spec) => {
    const createdRow = await api(`${collection}:create`, {
      method: 'POST',
      values: { organizationId: orgId, ...spec },
    });
    const finalRow = postCheck ? await postCheck(createdRow, spec, true) : createdRow;
    byKey.set(String(spec[keyField]), finalRow || createdRow);
    created += 1;
  });

  if (postCheck && toCheck.length > 0) {
    // Run post-check updates sequentially to avoid exhausting the host DB pool when record hooks spawn nested queries
    await runWithConcurrency(toCheck, 1, async ({ spec, row }) => {
      const updated = await postCheck(row, spec, false);
      if (updated && updated !== row) {
        byKey.set(String(spec[keyField]), updated);
        patched += 1;
      }
    });
  }

  return { byKey, created, reused, patched };
}

function makeEssOwnershipPostCheck(api, collection) {
  return async (row, spec) => {
    if (!row?.id) return row;
    const expectedCreatedById = Number(spec.createdById);
    const expectedRequesterId = Number(spec.requesterId);
    const expectedAssigneeId = Number(spec.assigneeId);

    const patch = {};
    if (row.createdById !== undefined && Number(row.createdById) !== expectedCreatedById) {
      patch.createdById = expectedCreatedById;
    }
    if (row.requesterId == null || Number(row.requesterId) !== expectedRequesterId) {
      patch.requesterId = expectedRequesterId;
    }
    if (row.assigneeId == null || Number(row.assigneeId) !== expectedAssigneeId) {
      patch.assigneeId = expectedAssigneeId;
    }
    if (Object.keys(patch).length === 0) return row;
    try {
      const updated = await api(`${collection}:update?filterByTk=${row.id}`, {
        method: 'POST',
        values: patch,
      });
      return updated?.id ? updated : { ...row, ...patch };
    } catch {
      return row;
    }
  };
}

export function makeFkPatchPostCheck(api, collection, fkFields) {
  return async (row, spec) => {
    if (!row?.id || !spec) return row;
    const patch = {};
    for (const field of fkFields) {
      const expected = spec[field];
      if (expected == null || expected === '') continue;
      const current = row[field];
      if (current == null || current === '') {
        patch[field] = expected;
      }
    }
    if (Object.keys(patch).length === 0) return row;
    const updated = await api(`${collection}:update?filterByTk=${row.id}`, {
      method: 'POST',
      values: patch,
    });
    return updated?.id ? updated : { ...row, ...patch };
  };
}

async function ingestAssetTelemetryIdempotent(api, orgId, assetRow, assetSpec, pointCount, now, concurrency) {
  const assetId = Number(assetRow.id);
  const assetEntityId = `urn:ngsi-ld:Asset:${orgId}:native:${assetId}`;
  const metricName = assetSpec.metricName || 'temperature';
  const existing = await api(
    `dxosBlocks:telemetrySeries?organizationId=${encodeURIComponent(orgId)}&assetEntityId=${encodeURIComponent(assetEntityId)}&attribute=${encodeURIComponent(metricName)}&windowHours=360&limit=200`,
  ).catch(() => ({ points: [] }));
  const existingPoints = Array.isArray(existing?.points) ? existing.points : [];
  if (existingPoints.length >= pointCount) {
    return { assetId, assetCode: assetSpec.code, ingested: 0, skipped: pointCount };
  }

  const existingTimestamps = existingPoints
    .map((p) => Date.parse(String(p?.timestamp || p?.observedAt || '')))
    .filter((ts) => Number.isFinite(ts));

  const series = buildTelemetrySeriesForAsset(assetSpec, pointCount, now);
  const pending = [];
  let skipped = 0;
  for (const pt of series) {
    const slotMs = Date.parse(pt.observedAt);
    if (existingTimestamps.some((ts) => Math.abs(ts - slotMs) <= 20 * 60_000)) {
      skipped += 1;
      continue;
    }
    pending.push(pt);
  }

  let ingested = 0;
  await runWithConcurrency(pending, concurrency, async (pt) => {
    await api('dxosBlocks:telemetryIngest', {
      method: 'POST',
      values: {
        organizationId: orgId,
        assetId,
        assetEntityId,
        metricName: pt.metricName,
        numericValue: pt.numericValue,
        unit: pt.unit,
        quality: pt.quality,
        sourceProtocol: 'mqtt-cuulong-enterprise',
        observedAt: pt.observedAt,
      },
    });
    ingested += 1;
  });

  return { assetId, assetCode: assetSpec.code, ingested, skipped };
}

async function ensureTwinShadowIdempotent(api, orgId, assetId, desiredPatch) {
  const current = await api(
    `dxosBlocks:twinShadow?organizationId=${encodeURIComponent(orgId)}&assetId=${encodeURIComponent(assetId)}`,
  ).catch(() => ({ shadow: null }));
  if (current?.shadow?.desiredJson?.targetTempC != null) {
    return { seeded: false, assetId };
  }
  const res = await api('dxosBlocks:twinSetDesired', {
    method: 'POST',
    values: { organizationId: orgId, assetId, desiredPatch },
  });
  return { seeded: true, assetId, gatedByHitl: Boolean(res?.gatedByHitl) };
}

async function seedTenantEnterprise(api, tenantPlan, options, baseNow) {
  const orgId = tenantPlan.tenant.organizationId;
  const isAqua = orgId === 'cuulong-aqua';
  const concurrency = options.concurrency || 1;

  // 1. Organization + 8 Departments + Staff Users & Employees
  const orgRes = await ensureOrganization(api, tenantPlan.tenant);
  const deptRes = await ensureDepartments(api, orgId, tenantPlan.departments);
  const staffRes = await ensureStaffAccountsAndEmployees(api, orgId, tenantPlan.staff, deptRes.byCode, {
    adminEmail: options.adminEmail,
    demoPassword: options.demoPassword,
  });

  const empIdOf = (key) => staffRes.staffByKey.get(key)?.employeeId ?? staffRes.staffByKey.get('director')?.employeeId;
  const userIdOf = (key) => staffRes.staffByKey.get(key)?.userId ?? staffRes.staffByKey.get('director')?.userId;
  const deptIdOf = (code) => deptRes.byCode.get(code)?.id ?? null;

  // 2. Locations (`latticeLocations`) & Farm Sources (`latticeCustomFarmSources` with GPS lat/lng)
  const locRes = await ensureKeyedCollection(
    api,
    'latticeLocations',
    orgId,
    'code',
    tenantPlan.locations.map((l) => ({
      code: l.code,
      name: l.name,
      kind: l.kind,
      address: l.address,
      active: true,
      ...(deptIdOf(l.deptCode) != null ? { departmentId: deptIdOf(l.deptCode) } : {}),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeLocations', ['departmentId']) },
  );

  const farmRes = await ensureKeyedCollection(
    api,
    'latticeCustomFarmSources',
    orgId,
    'code',
    tenantPlan.farmSources.map((f) => ({
      code: f.code,
      name: f.name,
      sourceType: f.sourceType,
      province: f.province,
      gpsLat: f.gpsLat,
      gpsLng: f.gpsLng,
      areaHa: f.areaHa,
      certStandard: f.certStandard,
      coopName: f.coopName,
      status: f.status,
      locationId: locRes.byKey.get(f.locCode)?.id ?? null,
      supervisorId: empIdOf(f.supervisorKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomFarmSources', ['locationId', 'supervisorId']) },
  );

  // 3. IoT Assets + 14-day Telemetry + Digital Twin Shadows
  const assetRes = await ensureKeyedCollection(
    api,
    'latticeAssets',
    orgId,
    'code',
    tenantPlan.assets.map((a) => ({
      code: a.code,
      name: a.name,
      kind: a.kind,
      status: 'active',
      active: true,
      ...(locRes.byKey.get(a.locCode)?.id != null ? { locationId: locRes.byKey.get(a.locCode).id } : {}),
      ...(deptIdOf(a.deptCode) != null ? { departmentId: deptIdOf(a.deptCode) } : {}),
      ...(empIdOf(a.custodianKey) != null ? { custodianId: empIdOf(a.custodianKey) } : {}),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeAssets', ['locationId', 'departmentId', 'custodianId']) },
  );

  let telemetryIngested = 0;
  let telemetrySkipped = 0;
  for (const aSpec of tenantPlan.assets) {
    const assetRow = assetRes.byKey.get(aSpec.code);
    if (!assetRow?.id) continue;
    const tRes = await ingestAssetTelemetryIdempotent(
      api,
      orgId,
      assetRow,
      aSpec,
      tenantPlan.telemetryPerAsset,
      baseNow,
      concurrency,
    );
    telemetryIngested += tRes.ingested;
    telemetrySkipped += tRes.skipped;
  }

  // Digital Twin shadows on key cold chillers and reefer containers
  let twinsSeeded = 0;
  const twinAssets = tenantPlan.assets.filter((a) => a.kind === 'cold-chiller' || a.kind === 'reefer-container').slice(0, 8);
  for (const aSpec of twinAssets) {
    const assetRow = assetRes.byKey.get(aSpec.code);
    if (!assetRow?.id) continue;
    const tw = await ensureTwinShadowIdempotent(api, orgId, Number(assetRow.id), {
      targetTempC: aSpec.targetTempC,
      fanMode: aSpec.profile === 'chiller_excursion' ? 'high' : 'auto',
      doorLock: 'locked',
    });
    if (tw.seeded) twinsSeeded += 1;
  }

  // Incident rule on flagship chiller AFTER historical telemetry ingestion so future excursions trigger live alerts
  const flagshipChiller = assetRes.byKey.get(isAqua ? 'CHILLER-CT-IQF-02' : 'CHILLER-AG-MT-01');
  if (flagshipChiller?.id) {
    const ruleCode = isAqua ? 'RULE-CL-TEMP-IQF02' : 'RULE-AG-TEMP-MT01';
    const existingRules = await listAllByOrg(api, 'latticeIncidentRules', orgId);
    if (!existingRules.some((r) => r.code === ruleCode)) {
      await api('latticeIncidentRules:create', {
        method: 'POST',
        values: {
          code: ruleCode,
          name: isAqua ? 'Cảnh báo Vượt ngưỡng Nhiệt độ IQF-02 > -12°C' : 'Cảnh báo Vượt ngưỡng Nhiệt độ Kho Mỹ Tho > -12°C',
          organizationId: orgId,
          assetId: flagshipChiller.id,
          assetEntityId: `urn:ngsi-ld:Asset:${orgId}:native:${flagshipChiller.id}`,
          attribute: 'temperature',
          operator: 'gt',
          threshold: '-12',
          unit: 'Cel',
          severity: 'critical',
          handlerId: String(empIdOf('ot1') || 'ldx_ot_engineer'),
          active: true,
        },
      });
    }
  }

  // 4. Master Catalog: SKUs, Suppliers, Buyers
  const skuRes = await ensureKeyedCollection(api, 'latticeCustomProductCatalog', orgId, 'skuCode', tenantPlan.skus, { concurrency });
  const supRes = await ensureKeyedCollection(api, 'latticeCustomSuppliers', orgId, 'code', tenantPlan.suppliers, { concurrency });
  const buyerRes = await ensureKeyedCollection(api, 'latticeCustomBuyers', orgId, 'code', tenantPlan.buyers, { concurrency });

  // 5. Harvest Batches & IQF Production Runs
  const hbRes = await ensureKeyedCollection(
    api,
    'latticeCustomHarvestBatches',
    orgId,
    'batchCode',
    tenantPlan.harvestBatches.map((hb) => ({
      batchCode: hb.batchCode,
      name: hb.name,
      harvestDate: hb.harvestDate,
      weightKg: hb.weightKg,
      grade: hb.grade,
      antibioticPass: hb.antibioticPass,
      brixOrSize: hb.brixOrSize,
      purchasePriceVndPerKg: hb.purchasePriceVndPerKg,
      status: hb.status,
      farmSourceId: farmRes.byKey.get(hb.farmCode)?.id ?? null,
      supplierId: supRes.byKey.get(hb.supplierCode)?.id ?? null,
      skuId: skuRes.byKey.get(hb.skuCode)?.id ?? null,
      inspectorId: empIdOf(hb.inspectorKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomHarvestBatches', ['farmSourceId', 'supplierId', 'skuId', 'inspectorId']) },
  );

  const runRes = await ensureKeyedCollection(
    api,
    'latticeCustomProductionRuns',
    orgId,
    'runCode',
    tenantPlan.productionRuns.map((r) => ({
      runCode: r.runCode,
      lineName: r.lineName,
      inputWeightKg: r.inputWeightKg,
      outputWeightKg: r.outputWeightKg,
      yieldPct: r.yieldPct,
      coreTempC: r.coreTempC,
      startedAt: r.startedAt,
      completedAt: r.completedAt,
      status: r.status,
      harvestBatchId: hbRes.byKey.get(r.harvestBatchCode)?.id ?? null,
      skuId: skuRes.byKey.get(r.skuCode)?.id ?? null,
      operatorId: empIdOf(r.operatorKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomProductionRuns', ['harvestBatchId', 'skuId', 'operatorId']) },
  );

  // 6. FEFO Stock Lots via dxosWms:receiveStock (prefetch per SKU to stay under limit=200!)
  const lotsByCode = new Map();
  for (const skuSpec of tenantPlan.skus) {
    const skuLots = unwrapList(
      await api(`dxosWms:lots?organizationId=${encodeURIComponent(orgId)}&sku=${encodeURIComponent(skuSpec.skuCode)}&limit=200`).catch(() => []),
    );
    for (const lot of skuLots) {
      if (lot?.lotCode) lotsByCode.set(lot.lotCode, lot);
    }
  }

  let lotsCreated = 0;
  let lotsReused = 0;
  for (const lSpec of tenantPlan.stockLots) {
    if (lotsByCode.has(lSpec.lotCode)) {
      lotsReused += 1;
      continue;
    }
    const whLocId = locRes.byKey.get(lSpec.warehouseCode)?.id ?? null;
    const assetRow = assetRes.byKey.get(lSpec.assetCode);
    const assetEntityId = assetRow?.id ? `urn:ngsi-ld:Asset:${orgId}:native:${assetRow.id}` : null;
    const rec = await api('dxosWms:receiveStock', {
      method: 'POST',
      values: {
        organizationId: orgId,
        lotCode: lSpec.lotCode,
        sku: lSpec.sku,
        productName: lSpec.productName,
        warehouseCode: lSpec.warehouseCode,
        ...(whLocId != null ? { warehouseLocationId: whLocId } : {}),
        ...(assetEntityId ? { assetEntityId } : {}),
        qtyOnHand: lSpec.qtyOnHand,
        unit: lSpec.unit,
        manufacturedAt: lSpec.manufacturedAt,
        expiryDate: lSpec.expiryDate,
        targetTempMinC: lSpec.targetTempMinC,
        targetTempMaxC: lSpec.targetTempMaxC,
      },
    });
    lotsByCode.set(lSpec.lotCode, rec?.lot || { lotCode: lSpec.lotCode, status: 'available' });
    lotsCreated += 1;
  }

  // Thread 2 MKT Quarantine Hold on LOT-CL-AQ-HOLD-01
  let holdLotHeldNow = false;
  if (isAqua) {
    const holdLot = lotsByCode.get('LOT-CL-AQ-HOLD-01');
    if (holdLot && holdLot.status !== 'hold_mkt') {
      await api('dxosWms:holdLotByMkt', {
        method: 'POST',
        values: {
          organizationId: orgId,
          lotCode: 'LOT-CL-AQ-HOLD-01',
          samplesC: [-15.1, -11.6, -9.2],
          maxAllowedC: -18,
          reason: 'Sự cố CHILLER-CT-IQF-02 tăng nhiệt lên -9.2°C — Cách ly MKT theo SOP-HACCP-COLD-EXCURSION-01',
        },
      });
      const refreshed = unwrapList(
        await api(`dxosWms:lots?organizationId=${encodeURIComponent(orgId)}&lotCode=LOT-CL-AQ-HOLD-01&limit=5`).catch(() => []),
      )[0];
      if (refreshed) lotsByCode.set('LOT-CL-AQ-HOLD-01', refreshed);
      holdLotHeldNow = true;
    }
  }

  // 7. Export Contracts
  const contractRes = await ensureKeyedCollection(
    api,
    'latticeCustomExportContracts',
    orgId,
    'contractCode',
    tenantPlan.exportContracts.map((c) => ({
      contractCode: c.contractCode,
      name: c.name,
      marketZone: c.marketZone,
      incoterm: c.incoterm,
      quantityKg: c.quantityKg,
      contractValueUsd: c.contractValueUsd,
      unitCost: c.unitCost,
      grossMargin: c.grossMargin,
      etdDate: c.etdDate,
      portOfLoading: c.portOfLoading,
      portOfDestination: c.portOfDestination,
      status: c.status,
      buyerId: buyerRes.byKey.get(c.buyerCode)?.id ?? null,
      skuId: skuRes.byKey.get(c.skuCode)?.id ?? null,
      salesOwnerId: empIdOf(c.salesOwnerKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomExportContracts', ['buyerId', 'skuId', 'salesOwnerId']) },
  );

  // 8. Orders, Order Lines, FEFO Allocation, ePOD Capture & Ed25519 PKI Signatures
  const orderRes = await ensureKeyedCollection(
    api,
    'latticeOrders',
    orgId,
    'code',
    tenantPlan.orders.map((o) => ({
      code: o.code,
      name: o.name,
      status: o.status,
      customer: o.customer,
      origin: o.origin,
      destination: o.destination,
      quantity: o.quantity,
      category: o.category,
      description: o.description,
      active: true,
      ...(deptIdOf(o.deptCode) != null ? { departmentId: deptIdOf(o.deptCode) } : {}),
      ...(empIdOf(o.requesterKey) != null ? { requesterId: empIdOf(o.requesterKey) } : {}),
      ...(empIdOf(o.assigneeKey) != null ? { assigneeId: empIdOf(o.assigneeKey) } : {}),
      ...(o.status !== 'draft' ? { submittedBy: o.requesterKey, submittedAt: baseNow.toISOString() } : {}),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeOrders', ['departmentId', 'requesterId', 'assigneeId']) },
  );

  // Prefetch existing order lines & ePODs for idempotency
  const existingOrderLines = await listAllByOrg(api, 'latticeOrderLines', orgId).catch(() => []);
  const existingLineKeys = new Set(existingOrderLines.map((l) => `${l.orderCode}:${l.lineNo}`));

  const linesToSave = [];
  for (const oSpec of tenantPlan.orders) {
    const orderRow = orderRes.byKey.get(oSpec.code);
    if (!orderRow?.id) continue;
    for (const line of oSpec.lines) {
      if (!existingLineKeys.has(`${oSpec.code}:${line.lineNo}`)) {
        linesToSave.push({ orderRow, oSpec, line });
      }
    }
  }

  let orderLinesCreated = 0;
  await runWithConcurrency(linesToSave, concurrency, async ({ orderRow, line }) => {
    await api('dxosWms:saveOrderLine', {
      method: 'POST',
      values: {
        organizationId: orgId,
        orderId: orderRow.id,
        orderCode: orderRow.code,
        ...line,
      },
    });
    orderLinesCreated += 1;
  });

  // FEFO Allocation for Golden Thread order (sequential for ledger safety)
  const goldenOrderSpec = tenantPlan.orders[0];
  const goldenOrderRow = orderRes.byKey.get(goldenOrderSpec.code);
  if (goldenOrderRow?.id && goldenOrderSpec.allocateFefo) {
    const curLines = unwrapList(
      await api(`dxosWms:orderLines?organizationId=${encodeURIComponent(orgId)}&orderCode=${encodeURIComponent(goldenOrderRow.code)}`).catch(() => []),
    );
    for (const line of goldenOrderSpec.lines) {
      const existingLine = curLines.find((l) => Number(l.lineNo) === Number(line.lineNo));
      const curAlloc = Number(existingLine?.allocatedQty || 0);
      if (curAlloc < line.requestedQty) {
        await api('dxosWms:allocateFefo', {
          method: 'POST',
          values: {
            organizationId: orgId,
            sku: line.sku,
            quantity: line.requestedQty - curAlloc,
            orderId: goldenOrderRow.id,
            orderCode: goldenOrderRow.code,
            lineNo: line.lineNo,
            minTempC: line.targetTempMinC,
            maxTempC: line.targetTempMaxC,
          },
        }).catch(() => null);
      }
    }
  }

  // ePOD Capture (sequential per tenant to protect Ed25519 Merkle ledger sequence)
  const existingEpods = await listAllByOrg(api, 'latticeEpodRecords', orgId).catch(() => []);
  const epodByOrderCode = new Map(existingEpods.filter((e) => e?.orderCode).map((e) => [e.orderCode, e]));
  let epodsCreated = 0;
  let epodsReused = 0;
  for (const oSpec of tenantPlan.orders.filter((o) => o.captureEpod)) {
    const orderRow = orderRes.byKey.get(oSpec.code);
    if (!orderRow?.id) continue;
    if (epodByOrderCode.has(oSpec.code)) {
      epodsReused += 1;
      continue;
    }
    const captured = await api('dxosWms:epodCapture', {
      method: 'POST',
      values: {
        organizationId: orgId,
        orderId: orderRow.id,
        orderCode: orderRow.code,
        recipientName: `Đại diện Tiếp nhận Cảng — ${oSpec.customer.slice(0, 48)}`,
        recipientPhone: isAqua ? '0909881001' : '0909882001',
        deliveredQty: oSpec.quantity,
        gpsLat: oSpec.epodGpsLat,
        gpsLng: oSpec.epodGpsLng,
        gpsAccuracyM: 6.5,
        signatureDataUrl: SAMPLE_EPOD_SIGNATURE_DATA_URL,
        tempSummary: { mktCelsius: oSpec.epodTempC, inRange: true },
        notes: `Giao nhận nguyên seal đạt chuẩn chuỗi lạnh tại ${oSpec.destination}.`,
      },
    });
    if (captured?.epod) epodByOrderCode.set(oSpec.code, captured.epod);
    epodsCreated += 1;
  }

  // Ed25519 PKI Document Signing on flagship orders (sequential per tenant)
  let pkiSignedCount = 0;
  let goldenOrderMerkleHash = null;
  for (const oSpec of tenantPlan.orders.filter((o) => o.signOnLedger)) {
    const orderRow = orderRes.byKey.get(oSpec.code);
    if (!orderRow?.id) continue;
    const existingEntries = unwrapList(
      await api(`dxosLedger:entries?organizationId=${encodeURIComponent(orgId)}&targetCollection=latticeOrders&targetRecordId=${encodeURIComponent(String(orderRow.id))}&pageSize=5`).catch(() => []),
    );
    if (existingEntries.length > 0) {
      if (oSpec.code === goldenOrderSpec.code) {
        goldenOrderMerkleHash = existingEntries[0]?.entryHash || existingEntries[0]?.merkleRoot || null;
      }
      continue;
    }
    const signed = await api('dxosLedger:signDocument', {
      method: 'POST',
      values: {
        organizationId: orgId,
        targetCollection: 'latticeOrders',
        targetRecordId: Number(orderRow.id),
        reason: `Niêm phong Ed25519 vận đơn xuất khẩu ${orderRow.code} (${orgId})`,
      },
    });
    pkiSignedCount += 1;
    if (oSpec.code === goldenOrderSpec.code) {
      goldenOrderMerkleHash = signed?.entryHash || signed?.entry?.entryHash || signed?.merkleRoot || null;
    }
  }

  // 9. Customs Docs (link real PKI hash on Golden Thread doc)
  const customsRes = await ensureKeyedCollection(
    api,
    'latticeCustomCustomsDocs',
    orgId,
    'docCode',
    tenantPlan.customsDocs.map((d, idx) => ({
      docCode: d.docCode,
      docType: d.docType,
      containerNo: d.containerNo,
      sealNo: d.sealNo,
      vesselName: d.vesselName,
      pkiMerkleHash: idx === 0 && goldenOrderMerkleHash ? goldenOrderMerkleHash : d.pkiMerkleHash,
      status: d.status,
      exportContractId: contractRes.byKey.get(d.contractCode)?.id ?? null,
      orderId: orderRes.byKey.get(d.orderCode)?.id ?? null,
      ownerId: empIdOf(d.ownerKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomCustomsDocs', ['exportContractId', 'orderId', 'ownerId']) },
  );

  // 10. Incidents, CMMS Work Orders, Lab Inspections, QA Deviations (CAPA), Partner Claims, Farmer Settlements, Cold Energy Logs
  const incRes = await ensureKeyedCollection(
    api,
    'latticeIncidentCases',
    orgId,
    'code',
    tenantPlan.incidentCases.map((inc) => {
      const aRow = assetRes.byKey.get(inc.assetCode);
      const aId = aRow?.id ?? null;
      return {
        code: inc.code,
        name: inc.name,
        runId: inc.runId,
        ...(aId != null ? { assetId: aId } : {}),
        assetEntityId: aId != null ? `urn:ngsi-ld:Asset:${orgId}:native:${aId}` : `urn:ngsi-ld:Asset:${orgId}:native:1`,
        notificationId: `ntf-${orgId}-${inc.code.toLowerCase()}`,
        handlerId: String(empIdOf(inc.handlerKey) || 'ldx_qa_manager'),
        severity: inc.severity,
        status: inc.status,
        ...(inc.resolutionNote ? { resolutionNote: inc.resolutionNote } : {}),
        ...(inc.closeNote ? { closeNote: inc.closeNote } : {}),
        proposal: inc.proposal,
        firstSeenAt: inc.firstSeenAt,
        lastSeenAt: inc.lastSeenAt,
        active: true,
      };
    }),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeIncidentCases', ['assetId', 'assetEntityId', 'handlerId', 'notificationId']) },
  );

  const woRes = await ensureKeyedCollection(
    api,
    'latticeCustomWorkOrders',
    orgId,
    'workOrderCode',
    tenantPlan.workOrders.map((w) => ({
      workOrderCode: w.workOrderCode,
      title: w.title,
      assetId: assetRes.byKey.get(w.assetCode)?.id ?? null,
      deviceKey: w.deviceKey,
      priority: w.priority,
      status: w.status,
      faultSummary: w.faultSummary,
      assignedRole: w.assignedRole,
      dueAt: w.dueAt,
      estimatedCostVnd: w.estimatedCostVnd,
      supplierId: supRes.byKey.get(w.supplierCode)?.id ?? null,
      assigneeId: empIdOf(w.assigneeKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomWorkOrders', ['assetId', 'supplierId', 'assigneeId']) },
  );

  const labRes = await ensureKeyedCollection(
    api,
    'latticeCustomLabInspections',
    orgId,
    'inspectionCode',
    tenantPlan.labInspections.map((l) => ({
      inspectionCode: l.inspectionCode,
      sampleType: l.sampleType,
      targetMarket: l.targetMarket,
      antibioticPpb: l.antibioticPpb,
      microbeCfu: l.microbeCfu,
      heavyMetalPpm: l.heavyMetalPpm,
      coreTempC: l.coreTempC,
      result: l.result,
      testedAt: l.testedAt,
      notes: l.notes,
      harvestBatchId: hbRes.byKey.get(l.harvestBatchCode)?.id ?? null,
      productionRunId: runRes.byKey.get(l.productionRunCode)?.id ?? null,
      inspectorId: empIdOf(l.inspectorKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomLabInspections', ['harvestBatchId', 'productionRunId', 'inspectorId']) },
  );

  const capaRes = await ensureKeyedCollection(
    api,
    'latticeCustomQaDeviations',
    orgId,
    'capaCode',
    tenantPlan.qaDeviations.map((c) => ({
      capaCode: c.capaCode,
      title: c.title,
      deviationType: c.deviationType,
      severity: c.severity,
      lotCode: c.lotCode,
      rootCause: c.rootCause,
      correctiveAction: c.correctiveAction,
      preventiveAction: c.preventiveAction,
      dueDate: c.dueDate,
      status: c.status,
      productionRunId: runRes.byKey.get(c.productionRunCode)?.id ?? null,
      incidentCaseId: incRes.byKey.get(c.incidentCode)?.id ?? null,
      ownerId: empIdOf(c.ownerKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomQaDeviations', ['productionRunId', 'incidentCaseId', 'ownerId']) },
  );

  const claimRes = await ensureKeyedCollection(
    api,
    'latticeCustomPartnerClaims',
    orgId,
    'claimCode',
    tenantPlan.partnerClaims.map((cl) => {
      const aRow = assetRes.byKey.get(cl.assetCode);
      const aId = aRow?.id ?? null;
      return {
        claimCode: cl.claimCode,
        partnerCode: cl.partnerCode,
        status: cl.status,
        settlementStatus: cl.settlementStatus,
        settlementTier: cl.settlementTier,
        settlementAmountVnd: cl.settlementAmountVnd,
        settlementRatePct: cl.settlementRatePct,
        claimAmountVnd: cl.claimAmountVnd,
        riskScore: cl.riskScore,
        severity: cl.severity,
        partnerEmail: cl.partnerEmail,
        lotCode: cl.lotCode,
        ...(aId != null ? { assetId: aId, orionEntityId: `urn:ngsi-ld:Asset:${orgId}:native:${aId}` } : {}),
        sourceCollection: cl.sourceCollection,
        sourceRecordId: incRes.byKey.get(cl.incidentCode)?.id ?? null,
        resolutionNote: cl.resolutionNote,
        externalExecutionId: cl.externalExecutionId,
        merkleRoot: cl.merkleRoot,
        buyerId: buyerRes.byKey.get(cl.buyerCode)?.id ?? null,
        exportContractId: contractRes.byKey.get(cl.contractCode)?.id ?? null,
      };
    }),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomPartnerClaims', ['assetId', 'orionEntityId', 'sourceRecordId', 'externalExecutionId', 'buyerId', 'exportContractId']) },
  );

  const settleRes = await ensureKeyedCollection(
    api,
    'latticeCustomFarmerSettlements',
    orgId,
    'settlementCode',
    tenantPlan.farmerSettlements.map((s) => ({
      settlementCode: s.settlementCode,
      periodMonth: s.periodMonth,
      totalWeightKg: s.totalWeightKg,
      totalAmountVnd: s.totalAmountVnd,
      deductionVnd: s.deductionVnd,
      netPayableVnd: s.netPayableVnd,
      status: s.status,
      supplierId: supRes.byKey.get(s.supplierCode)?.id ?? null,
      harvestBatchId: hbRes.byKey.get(s.harvestBatchCode)?.id ?? null,
      approverId: empIdOf(s.approverKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomFarmerSettlements', ['supplierId', 'harvestBatchId', 'approverId']) },
  );

  const energyRes = await ensureKeyedCollection(
    api,
    'latticeCustomColdEnergyLogs',
    orgId,
    'logCode',
    tenantPlan.coldEnergyLogs.map((e) => ({
      logCode: e.logCode,
      loggedAt: e.loggedAt,
      kwhConsumed: e.kwhConsumed,
      tonsProcessed: e.tonsProcessed,
      kwhPerTon: e.kwhPerTon,
      thresholdKwhPerTon: e.thresholdKwhPerTon,
      compressorTempC: e.compressorTempC,
      nh3PressureBar: e.nh3PressureBar,
      anomalyFlag: e.anomalyFlag,
      status: e.status,
      assetId: assetRes.byKey.get(e.assetCode)?.id ?? null,
      operatorId: empIdOf(e.operatorKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomColdEnergyLogs', ['assetId', 'operatorId']) },
  );

  // 11. AR / AP Invoices
  const invRes = await ensureKeyedCollection(
    api,
    'latticeCustomInvoices',
    orgId,
    'invoiceCode',
    tenantPlan.invoices.map((inv, idx) => ({
      invoiceCode: inv.invoiceCode,
      invoiceType: inv.invoiceType,
      currency: inv.currency,
      amount: inv.amount,
      amountVnd: inv.amountVnd,
      issuedDate: inv.issuedDate,
      dueDate: inv.dueDate,
      pkiSignatureHash: idx === 0 && goldenOrderMerkleHash ? goldenOrderMerkleHash : inv.pkiSignatureHash,
      status: inv.status,
      exportContractId: inv.contractCode ? (contractRes.byKey.get(inv.contractCode)?.id ?? null) : null,
      supplierId: inv.supplierCode ? (supRes.byKey.get(inv.supplierCode)?.id ?? null) : null,
      workOrderId: inv.workOrderCode ? (woRes.byKey.get(inv.workOrderCode)?.id ?? null) : null,
      ownerId: empIdOf(inv.ownerKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomInvoices', ['exportContractId', 'supplierId', 'workOrderId', 'ownerId']) },
  );

  // 12. Core Procurement Requests & Service Tickets
  const reqRes = await ensureKeyedCollection(
    api,
    'latticeRequests',
    orgId,
    'code',
    tenantPlan.requests.map((r) => ({
      code: r.code,
      name: r.name,
      category: r.category,
      status: r.status,
      description: r.description,
      active: true,
      ...(deptIdOf(r.deptCode) != null ? { departmentId: deptIdOf(r.deptCode) } : {}),
      ...(empIdOf(r.requesterKey) != null ? { requesterId: empIdOf(r.requesterKey) } : {}),
      ...(empIdOf(r.assigneeKey) != null ? { assigneeId: empIdOf(r.assigneeKey) } : {}),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeRequests', ['departmentId', 'requesterId', 'assigneeId']) },
  );

  const srvRes = await ensureKeyedCollection(
    api,
    'latticeServiceTickets',
    orgId,
    'code',
    tenantPlan.serviceTickets.map((t) => ({
      code: t.code,
      name: t.name,
      serviceType: t.serviceType,
      priority: t.priority,
      status: t.status,
      description: t.description,
      active: true,
      ...(deptIdOf(t.deptCode) != null ? { departmentId: deptIdOf(t.deptCode) } : {}),
      ...(empIdOf(t.requesterKey) != null ? { requesterId: empIdOf(t.requesterKey) } : {}),
      ...(empIdOf(t.assigneeKey) != null ? { assigneeId: empIdOf(t.assigneeKey) } : {}),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeServiceTickets', ['departmentId', 'requesterId', 'assigneeId']) },
  );

  // 13. P.A.R.A. Knowledge Vault SOPs + Reindex
  const inc1Row = isAqua ? incRes.byKey.get('INC-CL-2026-001') : incRes.byKey.get('INC-AG-2026-001');
  const hb1Row = hbRes.byKey.get(isAqua ? 'HB-AQ-2026-001' : 'HB-AG-2026-001');
  const run1Row = runRes.byKey.get(isAqua ? 'IQF-AQ-2026-001' : 'IQF-AG-2026-001');
  const lab1Row = labRes.byKey.get(isAqua ? 'LAB-HACCP-2026-001' : 'LAB-AG-2026-001');
  const wo1Row = woRes.byKey.get(isAqua ? 'WO-CL-2026-001' : 'WO-AG-2026-001');
  const inv1Row = invRes.byKey.get(isAqua ? 'INV-AR-2026-001' : 'INV-AR-AG-001') || [...invRes.byKey.values()][0];
  const clm1Row = claimRes.byKey.get(isAqua ? 'CLM-CL-2026-001' : 'CLM-AG-2026-001');
  const exp1Row = contractRes.byKey.get(isAqua ? 'EXP-CL-2026-001' : 'EXP-AG-2026-001');
  const ch1Row = assetRes.byKey.get(isAqua ? 'CHILLER-CT-IQF-01' : 'CHILLER-AG-MT-01');
  const reefer1Row = assetRes.byKey.get(isAqua ? 'REEFER-AQ-65C20819' : 'REEFER-AG-63C11825');
  const settle1Row = settleRes.byKey.get(isAqua ? 'SET-AQ-2026-001' : 'SET-AG-2026-001');
  const cust1Row = customsRes.byKey.get(isAqua ? 'CUST-CL-2026-001' : 'CUST-AG-2026-001');
  const farm1Row = farmRes.byKey.get(isAqua ? 'FARM-ST-01' : 'FARM-TG-01');
  const paraRelationByCode = {
    'SOP-HACCP-COLD-EXCURSION-01': inc1Row?.id ? { relatedCollection: 'latticeIncidentCases', relatedRecordId: String(inc1Row.id) } : null,
    'SOP-ASC-SHRIMP-TRACE-02': hb1Row?.id ? { relatedCollection: 'latticeCustomHarvestBatches', relatedRecordId: String(hb1Row.id) } : null,
    'SOP-EU-EFSA-ANTIBIOTIC-03': lab1Row?.id ? { relatedCollection: 'latticeCustomLabInspections', relatedRecordId: String(lab1Row.id) } : null,
    'SOP-NH3-SAFETY-PLANT-04': wo1Row?.id ? { relatedCollection: 'latticeCustomWorkOrders', relatedRecordId: String(wo1Row.id) } : null,
    'SOP-COLD-PPE-HR-05': deptIdOf('DEPT-HR') ? { relatedCollection: 'latticeDepartments', relatedRecordId: String(deptIdOf('DEPT-HR')) } : null,
    'SOP-FEFO-WMS-EXPORT-06': goldenOrderRow?.id ? { relatedCollection: 'latticeOrders', relatedRecordId: String(goldenOrderRow.id) } : null,
    'SOP-FIN-EXPORT-MARGIN-07': inv1Row?.id ? { relatedCollection: 'latticeCustomInvoices', relatedRecordId: String(inv1Row.id) } : null,
    'SOP-DELEGATION-GOV-08': clm1Row?.id ? { relatedCollection: 'latticeCustomPartnerClaims', relatedRecordId: String(clm1Row.id) } : null,
    'PROJ-AQ-EU-EXPANSION-09': exp1Row?.id ? { relatedCollection: 'latticeCustomExportContracts', relatedRecordId: String(exp1Row.id) } : null,
    'PROJ-AQ-ENERGY-OPT-10': ch1Row?.id ? { relatedCollection: 'latticeAssets', relatedRecordId: String(ch1Row.id) } : null,
    'SOP-DRIVER-FC-LOGISTICS-11': reefer1Row?.id ? { relatedCollection: 'latticeAssets', relatedRecordId: String(reefer1Row.id) } : null,
    'SOP-FARMER-SETTLEMENT-12': settle1Row?.id ? { relatedCollection: 'latticeCustomFarmerSettlements', relatedRecordId: String(settle1Row.id) } : null,
    'ARCH-AQ-AUDIT-2026Q2-13': cust1Row?.id ? { relatedCollection: 'latticeCustomCustomsDocs', relatedRecordId: String(cust1Row.id) } : null,
    'ARCH-AQ-BAP-CERT-14': deptIdOf('DEPT-QA') ? { relatedCollection: 'latticeDepartments', relatedRecordId: String(deptIdOf('DEPT-QA')) } : null,
    'SOP-AG-GLOBALGAP-DURIAN-01': hb1Row?.id ? { relatedCollection: 'latticeCustomHarvestBatches', relatedRecordId: String(hb1Row.id) } : null,
    'SOP-AG-CHILLED-FRUIT-02': goldenOrderRow?.id ? { relatedCollection: 'latticeOrders', relatedRecordId: String(goldenOrderRow.id) } : null,
    'SOP-AG-PHYTO-EXPORT-03': cust1Row?.id ? { relatedCollection: 'latticeCustomCustomsDocs', relatedRecordId: String(cust1Row.id) } : null,
    'SOP-AG-MANGO-VHT-04': run1Row?.id ? { relatedCollection: 'latticeCustomProductionRuns', relatedRecordId: String(run1Row.id) } : null,
    'SOP-AG-HR-SEASONAL-05': deptIdOf('DEPT-HR') ? { relatedCollection: 'latticeDepartments', relatedRecordId: String(deptIdOf('DEPT-HR')) } : null,
    'SOP-AG-FIN-COOP-06': settle1Row?.id ? { relatedCollection: 'latticeCustomFarmerSettlements', relatedRecordId: String(settle1Row.id) } : null,
    'PROJ-AG-CN-CORRIDOR-07': exp1Row?.id ? { relatedCollection: 'latticeCustomExportContracts', relatedRecordId: String(exp1Row.id) } : null,
    'PROJ-AG-LN2-UPGRADE-08': ch1Row?.id ? { relatedCollection: 'latticeAssets', relatedRecordId: String(ch1Row.id) } : null,
    'SOP-AG-HSE-FORKLIFT-09': wo1Row?.id ? { relatedCollection: 'latticeCustomWorkOrders', relatedRecordId: String(wo1Row.id) } : null,
    'ARCH-AG-GLOBALGAP-2026-10': farm1Row?.id ? { relatedCollection: 'latticeCustomFarmSources', relatedRecordId: String(farm1Row.id) } : null,
  };
  const paraRes = await ensureKeyedCollection(
    api,
    'latticeParaDocuments',
    orgId,
    'code',
    tenantPlan.paraDocs.map((doc) => {
      const rel = paraRelationByCode[doc.code] || (deptIdOf(doc.deptCode) ? { relatedCollection: 'latticeDepartments', relatedRecordId: String(deptIdOf(doc.deptCode)) } : null);
      return {
        code: doc.code,
        title: doc.title,
        paraSpace: doc.paraSpace,
        tags: doc.tags,
        status: doc.status,
        summary: doc.summary,
        contentMarkdown: doc.contentMarkdown,
        active: true,
        ...(rel ? rel : {}),
        ...(deptIdOf(doc.deptCode) != null ? { departmentId: deptIdOf(doc.deptCode) } : {}),
        ...(empIdOf(doc.ownerKey) != null ? { ownerId: empIdOf(doc.ownerKey) } : {}),
      };
    }),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeParaDocuments', ['departmentId', 'ownerId', 'relatedCollection', 'relatedRecordId']) },
  );

  const paraReindex = await api('latticePara:reindex', {
    method: 'POST',
    values: { organizationId: orgId },
  }).catch((err) => ({ skipped: true, reason: err.message }));

  // 14. ALL 8 ESS Collections — CRITICAL SAFEGUARD: requesterId + assigneeId + createdById === employee.userId
  const resolveEssRow = (item) => {
    const emp = staffRes.staffByEmail.get(item.employeeEmail);
    assert.ok(emp?.employeeId && emp?.userId, `Missing employee/user for ESS row ${item.employeeEmail}`);
    const assigneeId = item.approverKey === 'self'
      ? emp.employeeId
      : empIdOf(item.approverKey || 'hr1');
    const { employeeEmail: _e, approverKey: _a, ...rest } = item;
    return {
      ...rest,
      requesterId: emp.employeeId,
      assigneeId,
      createdById: emp.userId,
    };
  };

  const essPayslips = await ensureKeyedCollection(
    api, 'latticeCustomPayslips', orgId, 'payslipCode',
    tenantPlan.ess.payslips.map(resolveEssRow),
    { concurrency, postCheck: makeEssOwnershipPostCheck(api, 'latticeCustomPayslips') },
  );
  const essInsurance = await ensureKeyedCollection(
    api, 'latticeCustomInsuranceBenefits', orgId, 'benefitCode',
    tenantPlan.ess.insuranceBenefits.map(resolveEssRow),
    { concurrency, postCheck: makeEssOwnershipPostCheck(api, 'latticeCustomInsuranceBenefits') },
  );
  const essShifts = await ensureKeyedCollection(
    api, 'latticeCustomAttendanceShifts', orgId, 'shiftCode',
    tenantPlan.ess.attendanceShifts.map(resolveEssRow),
    { concurrency, postCheck: makeEssOwnershipPostCheck(api, 'latticeCustomAttendanceShifts') },
  );
  const essLeave = await ensureKeyedCollection(
    api, 'latticeCustomLeaveRequests', orgId, 'leaveCode',
    tenantPlan.ess.leaveRequests.map(resolveEssRow),
    { concurrency, postCheck: makeEssOwnershipPostCheck(api, 'latticeCustomLeaveRequests') },
  );
  const essSupport = await ensureKeyedCollection(
    api, 'latticeCustomWorkerSupport', orgId, 'ticketCode',
    tenantPlan.ess.workerSupport.map(resolveEssRow),
    { concurrency, postCheck: makeEssOwnershipPostCheck(api, 'latticeCustomWorkerSupport') },
  );
  const essHse = await ensureKeyedCollection(
    api, 'latticeCustomTrainingHse', orgId, 'certCode',
    tenantPlan.ess.trainingHse.map(resolveEssRow),
    { concurrency, postCheck: makeEssOwnershipPostCheck(api, 'latticeCustomTrainingHse') },
  );
  const essExpenses = await ensureKeyedCollection(
    api, 'latticeCustomExpenseClaims', orgId, 'claimCode',
    tenantPlan.ess.expenseClaims.map(resolveEssRow),
    { concurrency, postCheck: makeEssOwnershipPostCheck(api, 'latticeCustomExpenseClaims') },
  );
  const essTrackers = await ensureKeyedCollection(
    api, 'latticeCustomPersonalTrackers', orgId, 'trackerCode',
    tenantPlan.ess.personalTrackers.map(resolveEssRow),
    { concurrency, postCheck: makeEssOwnershipPostCheck(api, 'latticeCustomPersonalTrackers') },
  );

  // 14b. 11 New Mega Enterprise OS Collections (Announcements, Bookings, ItAssets [9th ESS], CRM, Quotes, Contracts, Licenses, Recruitment, Budgets, Projects, ProjectTasks)
  const annRes = await ensureKeyedCollection(
    api,
    'latticeCustomAnnouncements',
    orgId,
    'code',
    tenantPlan.announcements.map((a) => ({
      code: a.code,
      title: a.title,
      category: a.category,
      priority: a.priority,
      status: a.status,
      pinned: a.pinned,
      publishAt: a.publishAt,
      expiresAt: a.expiresAt,
      summary: a.summary,
      content: a.content,
      departmentId: deptIdOf(a.deptCode),
      requesterId: empIdOf(a.requesterKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomAnnouncements', ['departmentId', 'requesterId']) },
  );

  const bkgRes = await ensureKeyedCollection(
    api,
    'latticeCustomResourceBookings',
    orgId,
    'code',
    tenantPlan.resourceBookings.map((b) => {
      const reqEmp = staffRes.staffByEmail.get(b.requesterEmail);
      const reqId = reqEmp?.employeeId ?? empIdOf('it_admin');
      return {
        code: b.code,
        title: b.title,
        resourceType: b.resourceType,
        resourceName: b.resourceName,
        startAt: b.startAt,
        endAt: b.endAt,
        attendeesCount: b.attendeesCount,
        locationNote: b.locationNote,
        purpose: b.purpose,
        status: b.status,
        requesterId: reqId,
        assigneeId: empIdOf(b.assigneeKey),
        departmentId: deptIdOf(b.deptCode),
      };
    }),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomResourceBookings', ['requesterId', 'assigneeId', 'departmentId']) },
  );

  const itAssetsRes = await ensureKeyedCollection(
    api,
    'latticeCustomItAssets',
    orgId,
    'code',
    tenantPlan.itAssets.map((it) => {
      const base = resolveEssRow(it);
      const deptId = deptIdOf(base.deptCode);
      const { deptCode: _d, ...rest } = base;
      return {
        ...rest,
        ...(deptId != null ? { departmentId: deptId } : {}),
      };
    }),
    { concurrency, postCheck: makeEssOwnershipPostCheck(api, 'latticeCustomItAssets') },
  );

  const crmRes = await ensureKeyedCollection(
    api,
    'latticeCustomCrmLeads',
    orgId,
    'code',
    tenantPlan.crmLeads.map((l) => ({
      code: l.code,
      leadName: l.leadName,
      companyName: l.companyName,
      contactName: l.contactName,
      contactPhone: l.contactPhone,
      channel: l.channel,
      productInterest: l.productInterest,
      stage: l.stage,
      estimatedValueVnd: l.estimatedValueVnd,
      probabilityPct: l.probabilityPct,
      expectedCloseDate: l.expectedCloseDate,
      nextAction: l.nextAction,
      assigneeId: empIdOf(l.assigneeKey),
      requesterId: empIdOf(l.requesterKey),
      departmentId: deptIdOf(l.deptCode),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomCrmLeads', ['assigneeId', 'requesterId', 'departmentId']) },
  );

  const quoteRes = await ensureKeyedCollection(
    api,
    'latticeCustomSalesQuotes',
    orgId,
    'code',
    tenantPlan.salesQuotes.map((q) => ({
      code: q.code,
      quoteTitle: q.quoteTitle,
      buyerName: q.buyerName,
      channel: q.channel,
      currency: q.currency,
      totalAmount: q.totalAmount,
      totalAmountVnd: q.totalAmountVnd,
      validUntil: q.validUntil,
      paymentTerms: q.paymentTerms,
      deliveryWindow: q.deliveryWindow,
      status: q.status,
      notes: q.notes,
      leadId: crmRes.byKey.get(q.leadCode)?.id ?? null,
      buyerId: buyerRes.byKey.get(q.buyerCode)?.id ?? null,
      requesterId: empIdOf(q.requesterKey),
      assigneeId: empIdOf(q.assigneeKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomSalesQuotes', ['leadId', 'buyerId', 'requesterId', 'assigneeId']) },
  );

  const corpContractRes = await ensureKeyedCollection(
    api,
    'latticeCustomCorporateContracts',
    orgId,
    'code',
    tenantPlan.corporateContracts.map((c) => ({
      code: c.code,
      contractTitle: c.contractTitle,
      contractType: c.contractType,
      counterparty: c.counterparty,
      contractValueVnd: c.contractValueVnd,
      startDate: c.startDate,
      endDate: c.endDate,
      renewalAlertDays: c.renewalAlertDays,
      riskLevel: c.riskLevel,
      status: c.status,
      keyTerms: c.keyTerms,
      departmentId: deptIdOf(c.deptCode),
      requesterId: empIdOf(c.requesterKey),
      assigneeId: empIdOf(c.assigneeKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomCorporateContracts', ['departmentId', 'requesterId', 'assigneeId']) },
  );

  const licenseRes = await ensureKeyedCollection(
    api,
    'latticeCustomComplianceLicenses',
    orgId,
    'code',
    tenantPlan.complianceLicenses.map((lic) => ({
      code: lic.code,
      licenseName: lic.licenseName,
      standardType: lic.standardType,
      certificateNo: lic.certificateNo,
      issuingAuthority: lic.issuingAuthority,
      issueDate: lic.issueDate,
      expiryDate: lic.expiryDate,
      auditScore: lic.auditScore,
      status: lic.status,
      nextAuditNote: lic.nextAuditNote,
      departmentId: deptIdOf(lic.deptCode),
      locationId: locRes.byKey.get(lic.locCode)?.id ?? null,
      assigneeId: empIdOf(lic.assigneeKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomComplianceLicenses', ['departmentId', 'locationId', 'assigneeId']) },
  );

  const recruitRes = await ensureKeyedCollection(
    api,
    'latticeCustomRecruitmentOpenings',
    orgId,
    'code',
    tenantPlan.recruitmentOpenings.map((r) => ({
      code: r.code,
      positionTitle: r.positionTitle,
      workSite: r.workSite,
      employmentType: r.employmentType,
      hiringStage: r.hiringStage,
      headcount: r.headcount,
      filledCount: r.filledCount,
      candidateName: r.candidateName,
      candidatePhone: r.candidatePhone,
      salaryBandVnd: r.salaryBandVnd,
      targetStartDate: r.targetStartDate,
      notes: r.notes,
      departmentId: deptIdOf(r.deptCode),
      requesterId: empIdOf(r.requesterKey),
      assigneeId: empIdOf(r.assigneeKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomRecruitmentOpenings', ['departmentId', 'requesterId', 'assigneeId']) },
  );

  const budgetRes = await ensureKeyedCollection(
    api,
    'latticeCustomDepartmentBudgets',
    orgId,
    'code',
    tenantPlan.departmentBudgets.map((b) => ({
      code: b.code,
      budgetTitle: b.budgetTitle,
      fiscalPeriod: b.fiscalPeriod,
      costCategory: b.costCategory,
      plannedVnd: b.plannedVnd,
      committedVnd: b.committedVnd,
      actualVnd: b.actualVnd,
      variancePct: b.variancePct,
      status: b.status,
      justification: b.justification,
      departmentId: deptIdOf(b.deptCode),
      requesterId: empIdOf(b.requesterKey),
      assigneeId: empIdOf(b.assigneeKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomDepartmentBudgets', ['departmentId', 'requesterId', 'assigneeId']) },
  );

  const projectRes = await ensureKeyedCollection(
    api,
    'latticeCustomProjects',
    orgId,
    'code',
    tenantPlan.projects.map((p) => ({
      code: p.code,
      projectName: p.projectName,
      projectType: p.projectType,
      priority: p.priority,
      status: p.status,
      startDate: p.startDate,
      targetEndDate: p.targetEndDate,
      progressPct: p.progressPct,
      budgetVnd: p.budgetVnd,
      okrObjective: p.okrObjective,
      summary: p.summary,
      departmentId: deptIdOf(p.deptCode),
      requesterId: empIdOf(p.requesterKey),
      assigneeId: empIdOf(p.assigneeKey),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomProjects', ['departmentId', 'requesterId', 'assigneeId']) },
  );

  const taskRes = await ensureKeyedCollection(
    api,
    'latticeCustomProjectTasks',
    orgId,
    'code',
    tenantPlan.projectTasks.map((tk) => ({
      code: tk.code,
      taskTitle: tk.taskTitle,
      taskType: tk.taskType,
      priority: tk.priority,
      status: tk.status,
      startDate: tk.startDate,
      dueDate: tk.dueDate,
      progressPct: tk.progressPct,
      notes: tk.notes,
      projectId: projectRes.byKey.get(tk.projectCode)?.id ?? null,
      departmentId: deptIdOf(tk.deptCode),
      requesterId: empIdOf(tk.requesterKey),
      assigneeId: staffRes.staffByEmail.get(tk.assigneeEmail)?.employeeId ?? empIdOf('pmo_lead'),
    })),
    { concurrency, postCheck: makeFkPatchPostCheck(api, 'latticeCustomProjectTasks', ['projectId', 'departmentId', 'requesterId', 'assigneeId']) },
  );

  // 15. Live Operational State: M-of-N Approvals, AI HITL Proposals, Inter-Department Chatter, Delegations, Unread Notifications & Data Lineage
  let approvalRequestUid = null;
  const existingPolicies = unwrapList(
    await api(`dxosApprovals:listPolicies?organizationId=${encodeURIComponent(orgId)}`).catch(() => []),
  );
  const policyKeySet = new Set(existingPolicies.map((p) => p?.policyKey));
  const claimPolicyKey = isAqua ? 'cl_aqua_claim_m_of_n' : 'cl_agro_claim_m_of_n';
  if (!policyKeySet.has(claimPolicyKey)) {
    await api('dxosApprovals:savePolicy', {
      method: 'POST',
      values: {
        organizationId: orgId,
        policyKey: claimPolicyKey,
        name: 'Phê duyệt Bồi thường Sự cố Chuỗi lạnh M-of-N (2/3 chữ ký)',
        targetCollection: 'latticeCustomPartnerClaims',
        triggerOperation: 'submit',
        stagesJson: [
          {
            name: 'Hội đồng Phê duyệt Bồi thường Chuỗi lạnh (2/3 chữ ký)',
            approverRoles: ['ldx_director', 'ldx_qa_manager', 'ldx_finance'],
            requiredApprovals: 2,
            allowDelegation: true,
          },
        ],
        allowSelfApproval: false,
        slaMinutes: 120,
        escalateToRole: 'ldx_director',
        notifyChannels: ['in_app'],
        active: true,
      },
    });
  }

  const flagshipClaim = claimRes.byKey.get(isAqua ? 'CLM-CL-2026-001' : 'CLM-AG-2026-001');
  if (flagshipClaim?.id) {
    const existingInbox = unwrapList(
      await api(`dxosApprovals:listInbox?organizationId=${encodeURIComponent(orgId)}&status=pending&limit=50`).catch(() => []),
    );
    const existingClaimApproval = existingInbox.find(
      (i) => i?.targetCollection === 'latticeCustomPartnerClaims' && Number(i?.targetRecordId) === Number(flagshipClaim.id),
    );
    if (existingClaimApproval) {
      approvalRequestUid = existingClaimApproval.requestUid || null;
    } else {
      const reqApp = await api('dxosApprovals:request', {
        method: 'POST',
        values: {
          organizationId: orgId,
          policyKey: claimPolicyKey,
          targetCollection: 'latticeCustomPartnerClaims',
          targetRecordId: Number(flagshipClaim.id),
          targetCode: flagshipClaim.claimCode,
          title: `Phê duyệt M-of-N Hồ sơ Bồi thường ${flagshipClaim.claimCode} (${flagshipClaim.lotCode || 'Chuỗi lạnh'})`,
          summary: `Yêu cầu 2/3 chữ ký (Giám đốc, QA Manager, Tài chính) cho hồ sơ bồi thường chuỗi lạnh ${flagshipClaim.claimCode}.`,
          riskLevel: 'critical',
          slaMinutes: 120,
          escalateToRole: 'ldx_director',
          notifyChannels: ['in_app'],
        },
      });
      approvalRequestUid = reqApp?.requestUid || reqApp?.approvalRequest?.requestUid || null;
    }
  }

  // Pending AI HITL Proposal targeting Thread 2 Incident citing P.A.R.A. SOP
  let proposalsCreated = 0;
  if (isAqua && inc1Row?.id) {
    const qaMgr = staffRes.staffByKey.get('qa_mgr');
    const eventId = 'PROP-CL-INC-2026-001';
    const receiptKey = `prop-${sha256Short(`${orgId}:latticeIncidentCases:${eventId}`, 24)}`;
    const existingProps = unwrapList(
      await api(`latticeAgentProposals:list?filter=${encodeURIComponent(JSON.stringify({ organizationId: orgId, receiptKey }))}&pageSize=5`).catch(() => []),
    );
    if (existingProps.length === 0) {
      await api('latticeAgentProposals:create', {
        method: 'POST',
        values: {
          receiptKey,
          contentHash: sha256Short(`${eventId}:${inc1Row.id}:SOP-HACCP-COLD-EXCURSION-01`, 32),
          eventId,
          organizationId: orgId,
          sourceUserId: qaMgr.userId,
          sourceEmployeeId: qaMgr.employeeId,
          targetCollection: 'latticeIncidentCases',
          targetRecordId: Number(inc1Row.id),
          recordFingerprint: sha256Short(`${orgId}:latticeIncidentCases:${inc1Row.id}`, 32),
          recommendation: 'Đề xuất AI HITL (theo SOP-HACCP-COLD-EXCURSION-01): Cụm máy nén CHILLER-CT-IQF-02 vượt ngưỡng -12°C lên -9.2°C. Duy trì cách ly hold_mkt đối với lô LOT-CL-AQ-HOLD-01, phê duyệt thay van tiết lưu NH3 theo lệnh CMMS WO-CL-2026-001, theo dõi CAPA-CL-2026-001 và trình duyệt M-of-N bồi thường CLM-CL-2026-001.',
          evidence: [
            { kind: 'iiot-telemetry', collection: 'latticeTelemetryPoints', assetCode: 'CHILLER-CT-IQF-02', peakTempC: -9.2, thresholdMaxC: -12.0 },
            { kind: 'stock-lot-mkt', collection: 'latticeStockLots', lotCode: 'LOT-CL-AQ-HOLD-01', status: 'hold_mkt' },
            { kind: 'capa', collection: 'latticeCustomQaDeviations', capaCode: 'CAPA-CL-2026-001' },
            { kind: 'cmms', collection: 'latticeCustomWorkOrders', workOrderCode: 'WO-CL-2026-001' },
            { kind: 'partner-claim', collection: 'latticeCustomPartnerClaims', claimCode: 'CLM-CL-2026-001' },
            { kind: 'para-sop', collection: 'latticeParaDocuments', docCode: 'SOP-HACCP-COLD-EXCURSION-01' },
          ],
          state: 'proposed',
        },
      });
      proposalsCreated += 1;
    }
  }

  // Inter-department Record Chatter with @mentions (Thread 1 & Thread 2)
  const chatterItems = [];
  if (isAqua && goldenOrderRow?.id) {
    chatterItems.push(
      {
        targetCollection: 'latticeOrders',
        targetRecordId: Number(goldenOrderRow.id),
        body: '[Thread 1 — Sales -> QA & Kho] Hợp đồng EXP-CL-2026-001 (Hamburg, 10 tấn Tôm Thẻ PDTO 31/40) đã xác nhận chứng từ CO EUR.1 CUST-CL-2026-001. Nhờ @qa.mgr.aqua xác nhận phiếu LAB-HACCP-2026-001 và @wh1.aqua xuất lô FEFO LOT-CL-AQ-001.',
      },
      {
        targetCollection: 'latticeOrders',
        targetRecordId: Number(goldenOrderRow.id),
        body: '[Thread 1 — Kho -> Tài xế & Tài chính] Đã đóng container 40RF MSCU4829104 ở -18.8°C từ lô LOT-CL-AQ-001. @driver1.aqua đã hoàn tất giao hàng ePOD tại Cảng Cái Mép và niêm phong Ed25519; mời @fin1.aqua đối soát hóa đơn INV-AR-2026-001 cùng @sales1.aqua.',
      },
    );
  }
  if (isAqua && inc1Row?.id) {
    chatterItems.push({
      targetCollection: 'latticeIncidentCases',
      targetRecordId: Number(inc1Row.id),
      body: '[Thread 2 — Cảnh báo Lạnh] CHILLER-CT-IQF-02 tăng từ -18.4°C lên -9.2°C! Đã cách ly hold_mkt LOT-CL-AQ-HOLD-01 và mở CAPA-CL-2026-001. Mời @ot1.aqua xử lý lệnh WO-CL-2026-001, @qa.mgr.aqua và @director.aqua xem xét đề xuất AI HITL & duyệt M-of-N CLM-CL-2026-001.',
    });
  }
  let chatterPosted = 0;
  for (const ch of chatterItems) {
    const existingCh = unwrapList(
      await api(`latticeChatter:list?targetCollection=${ch.targetCollection}&targetRecordId=${ch.targetRecordId}&limit=30`).catch(() => []),
    );
    if (existingCh.some((r) => String(r?.body || '').trim() === ch.body)) continue;
    await api('latticeChatter:post', { method: 'POST', values: ch });
    chatterPosted += 1;
  }

  // Active Role Delegation (Thread 3: director.aqua -> qa.mgr.aqua on latticeCustomPartnerClaims)
  const existingDelegations = unwrapList(
    await api(`dxosDelegations:list?organizationId=${encodeURIComponent(orgId)}`).catch(() => []),
  );
  let delegationUid = existingDelegations.find((d) => d?.status === 'active')?.delegationUid || null;
  if (!delegationUid && userIdOf('director') && userIdOf('qa_mgr')) {
    const createdDel = await api('dxosDelegations:create', {
      method: 'POST',
      values: {
        organizationId: orgId,
        delegatorUserId: userIdOf('director'),
        delegateUserId: userIdOf('qa_mgr'),
        roleName: 'ldx_director',
        scopeCollection: 'latticeCustomPartnerClaims',
        reason: isAqua
          ? 'Ủy quyền phê duyệt bồi thường chuỗi lạnh trong thời gian Tổng Giám đốc công tác Nhật Bản (Seafood Expo Tokyo)'
          : 'Ủy quyền phê duyệt đối soát chuỗi lạnh nông sản trong thời gian Giám đốc công tác kiểm tra vùng trồng',
        startsAt: isoDateTimeOffset(baseNow, -24),
        endsAt: isoDateTimeOffset(baseNow, 14 * 24),
      },
    }).catch(() => null);
    delegationUid = createdDel?.delegationUid || createdDel?.delegation?.delegationUid || null;
  }

  // Unread In-App Notifications across key roles (idempotent via dedupKey)
  const notifSpecs = isAqua
    ? [
        {
          staffKey: 'driver1',
          category: 'hse',
          severity: 'warning',
          title: 'Cảnh báo sắp hết hạn chứng chỉ HSE-DRV01-FC-2026 (còn 18 ngày)',
          body: 'Giấy phép lái xe hạng FC Container lạnh của bạn sẽ hết hạn sau 18 ngày. Vui lòng cập nhật hồ sơ gia hạn tại cổng My-HR.',
          targetPath: '/p/my-hr',
          dedupKey: 'cl-hse-expiry-HSE-DRV01-FC-2026',
        },
        {
          staffKey: 'wh1',
          category: 'hse',
          severity: 'warning',
          title: 'Chứng chỉ An toàn NH3 Kho lạnh -18°C sắp hết hạn (còn 18 ngày)',
          body: 'Chứng chỉ An toàn Hóa chất NH3 tại Kho Trà Nóc còn 18 ngày hiệu lực. Liên hệ HR đăng ký lớp tái thẩm định.',
          targetPath: '/p/my-hr',
          dedupKey: 'cl-hse-expiry-wh1-nh3-2026',
        },
        {
          staffKey: 'director',
          category: 'approval',
          severity: 'critical',
          title: 'Yêu cầu phê duyệt M-of-N Hồ sơ Bồi thường CLM-CL-2026-001 (272 triệu VND)',
          body: 'Sự cố nhiệt độ CHILLER-CT-IQF-02 (-9.2°C) ảnh hưởng lô LOT-CL-AQ-HOLD-01. Cần 2/3 chữ ký hội đồng phê duyệt.',
          targetPath: '/p/executive',
          dedupKey: 'cl-mofn-claim-CLM-CL-2026-001-director',
        },
        {
          staffKey: 'qa_mgr',
          category: 'alarm',
          severity: 'critical',
          title: 'Cảnh báo CCP: CHILLER-CT-IQF-02 đạt -9.2°C & Đề xuất AI HITL chờ duyệt',
          body: 'Lô LOT-CL-AQ-HOLD-01 đã cách ly hold_mkt, CAPA-CL-2026-001 đã mở và bạn đang nhận ủy quyền từ Tổng Giám đốc.',
          targetPath: '/p/qa-haccp',
          dedupKey: 'cl-alarm-INC-CL-2026-001-qamgr',
        },
        {
          staffKey: 'ot1',
          category: 'alarm',
          severity: 'critical',
          title: 'Lệnh Bảo trì Khẩn CMMS WO-CL-2026-001: Máy nén NH3 CHILLER-CT-IQF-02',
          body: 'Kẹt van tiết lưu NH3 làm nhiệt độ buồng đông tăng lên -9.2°C và suất điện lạnh vượt ngưỡng 95 kWh/tấn.',
          targetPath: '/p/production',
          dedupKey: 'cl-cmms-WO-CL-2026-001-ot1',
        },
        {
          staffKey: 'hr1',
          category: 'system',
          severity: 'high',
          title: '2 chứng chỉ HSE sắp hết hạn (18 ngày) & 2 đơn nghỉ phép chờ duyệt',
          body: 'Tài xế driver1.aqua (bằng FC) và thủ kho wh1.aqua (an toàn NH3) sắp hết hạn chứng chỉ + yêu cầu cấp PPE -18°C.',
          targetPath: '/p/hr-hse',
          dedupKey: 'cl-hr-digest-2026-11',
        },
        {
          staffKey: 'fin1',
          category: 'voucher',
          severity: 'high',
          title: 'Đối soát AR INV-AR-2026-001 (118.000 USD) & Phê duyệt M-of-N CLM-CL-2026-001',
          body: 'Hóa đơn xuất khẩu Hamburg đã hoàn tất thanh toán có chữ ký PKI; hồ sơ bồi thường CLM-CL-2026-001 đang chờ phiếu duyệt.',
          targetPath: '/p/finance',
          dedupKey: 'cl-fin-digest-2026-11',
        },
      ]
    : [
        {
          staffKey: 'director',
          category: 'system',
          severity: 'info',
          title: 'Báo cáo Điều hành CuuLong Agro — Lô Sầu riêng Ri6 Cai Lậy (EXP-AG-2026-001)',
          body: 'Đơn hàng xuất khẩu Sầu riêng Ri6 IQF từ FARM-TG-01 đã sẵn sàng kiểm dịch thực vật đi Quảng Châu.',
          targetPath: '/p/executive',
          dedupKey: 'cl-agro-director-digest-2026-11',
        },
        {
          staffKey: 'driver1',
          category: 'system',
          severity: 'info',
          title: 'Bảng lương tháng 11/2026 (PAY-2026-11-AGDRV01) đã xác nhận',
          body: 'Bạn có thể kiểm tra chi tiết lương, phụ cấp kho lạnh và lịch chạy container tại cổng My-HR.',
          targetPath: '/p/my-hr',
          dedupKey: 'cl-agro-driver1-pay-2026-11',
        },
      ];

  const existingNotifs = await listAllByOrg(api, 'latticeNotifications', orgId).catch(() => []);
  const notifDedupSet = new Set(existingNotifs.map((n) => `${n.recipientUserId}:${n.dedupKey}`));
  let notificationsCreated = 0;
  for (const ns of notifSpecs) {
    const member = staffRes.staffByKey.get(ns.staffKey);
    if (!member?.userId) continue;
    const key = `${member.userId}:${ns.dedupKey}`;
    if (notifDedupSet.has(key)) continue;
    await api('latticeNotifications:create', {
      method: 'POST',
      values: {
        organizationId: orgId,
        recipientUserId: member.userId,
        recipientEmployeeId: member.employeeId,
        category: ns.category,
        severity: ns.severity,
        title: ns.title,
        body: ns.body,
        targetPath: ns.targetPath,
        dedupKey: ns.dedupKey,
        channelsDispatched: ['in_app'],
        active: true,
      },
    });
    notifDedupSet.add(key);
    notificationsCreated += 1;
  }

  // Multi-hop Data Lineage Edges (Thread 1 + Thread 2)
  const lineageEdges = [];
  if (isAqua) {
    const f1 = farmRes.byKey.get('FARM-ST-01');
    const hb1 = hbRes.byKey.get('HB-AQ-2026-001');
    const run1 = runRes.byKey.get('IQF-AQ-2026-001');
    const lot1 = lotsByCode.get('LOT-CL-AQ-001');
    const cust1 = customsRes.byKey.get('CUST-CL-2026-001');
    const inv1 = invRes.byKey.get('INV-AR-2026-001');
    const ch2 = assetRes.byKey.get('CHILLER-CT-IQF-02');
    const lotHold = lotsByCode.get('LOT-CL-AQ-HOLD-01');
    const capa1 = capaRes.byKey.get('CAPA-CL-2026-001');
    const wo1 = woRes.byKey.get('WO-CL-2026-001');
    const clm1 = claimRes.byKey.get('CLM-CL-2026-001');
    const sop1 = paraRes.byKey.get('SOP-HACCP-COLD-EXCURSION-01');

    const pushEdge = (sc, sid, tc, tid, rel, meta) => {
      if (sid != null && tid != null) {
        lineageEdges.push({
          sourceCollection: sc,
          sourceRecordId: String(sid),
          targetCollection: tc,
          targetRecordId: String(tid),
          relationType: rel,
          metadataJson: meta,
        });
      }
    };

    pushEdge('latticeCustomFarmSources', f1?.id, 'latticeCustomHarvestBatches', hb1?.id, 'harvested_batch', { farmCode: 'FARM-ST-01', batchCode: 'HB-AQ-2026-001' });
    pushEdge('latticeCustomHarvestBatches', hb1?.id, 'latticeCustomProductionRuns', run1?.id, 'processed_into_iqf', { batchCode: 'HB-AQ-2026-001', runCode: 'IQF-AQ-2026-001' });
    pushEdge('latticeCustomProductionRuns', run1?.id, 'latticeStockLots', lot1?.id, 'packed_fefo_lot', { runCode: 'IQF-AQ-2026-001', lotCode: 'LOT-CL-AQ-001' });
    pushEdge('latticeStockLots', lot1?.id, 'latticeOrders', goldenOrderRow?.id, 'allocated_export_order', { lotCode: 'LOT-CL-AQ-001', orderCode: 'ORD-CL-2026-001' });
    pushEdge('latticeOrders', goldenOrderRow?.id, 'latticeCustomCustomsDocs', cust1?.id, 'cleared_customs', { orderCode: 'ORD-CL-2026-001', docCode: 'CUST-CL-2026-001' });
    pushEdge('latticeCustomCustomsDocs', cust1?.id, 'latticeCustomInvoices', inv1?.id, 'billed_ar_invoice', { docCode: 'CUST-CL-2026-001', invoiceCode: 'INV-AR-2026-001' });

    pushEdge('latticeAssets', ch2?.id, 'latticeIncidentCases', inc1Row?.id, 'triggered_incident', { assetCode: 'CHILLER-CT-IQF-02', incidentCode: 'INC-CL-2026-001', peakTempC: -9.2 });
    pushEdge('latticeIncidentCases', inc1Row?.id, 'latticeStockLots', lotHold?.id, 'impacted_lot', { incidentCode: 'INC-CL-2026-001', lotCode: 'LOT-CL-AQ-HOLD-01', status: 'hold_mkt' });
    pushEdge('latticeIncidentCases', inc1Row?.id, 'latticeCustomQaDeviations', capa1?.id, 'opened_capa', { incidentCode: 'INC-CL-2026-001', capaCode: 'CAPA-CL-2026-001' });
    pushEdge('latticeIncidentCases', inc1Row?.id, 'latticeCustomWorkOrders', wo1?.id, 'spawned_work_order', { incidentCode: 'INC-CL-2026-001', workOrderCode: 'WO-CL-2026-001' });
    pushEdge('latticeStockLots', lotHold?.id, 'latticeCustomPartnerClaims', clm1?.id, 'generated_claim', { lotCode: 'LOT-CL-AQ-HOLD-01', claimCode: 'CLM-CL-2026-001' });
    pushEdge('latticeParaDocuments', sop1?.id, 'latticeIncidentCases', inc1Row?.id, 'governs_incident', { docCode: 'SOP-HACCP-COLD-EXCURSION-01', incidentCode: 'INC-CL-2026-001' });
  }

  let lineageCreated = 0;
  if (lineageEdges.length > 0) {
    const existingLineage = await listAllByOrg(api, 'latticeDataLineage', orgId).catch(() => []);
    const existingUids = new Set(existingLineage.map((e) => e?.edgeUid).filter(Boolean));
    for (const edge of lineageEdges) {
      const edgeUid = `edge-${sha256Short([orgId, edge.sourceCollection, edge.sourceRecordId, edge.targetCollection, edge.targetRecordId, edge.relationType].join('|'))}`;
      if (existingUids.has(edgeUid)) continue;
      await api('latticeDataLineage:create', {
        method: 'POST',
        values: {
          organizationId: orgId,
          edgeUid,
          ...edge,
          actorName: 'seed-cuulong-aquaagro-enterprise',
          observedAt: baseNow.toISOString(),
        },
      }).catch(() => null);
      existingUids.add(edgeUid);
      lineageCreated += 1;
    }
  }

  return {
    organizationId: orgId,
    organization: orgRes,
    departments: { total: deptRes.byCode.size, created: deptRes.created, reused: deptRes.reused },
    staff: {
      total: staffRes.staffByEmail.size,
      usersCreated: staffRes.usersCreated,
      usersReused: staffRes.usersReused,
      passwordsReset: staffRes.passwordsReset,
      employeesCreated: staffRes.employeesCreated,
      employeesReused: staffRes.employeesReused,
    },
    locations: { total: locRes.byKey.size, created: locRes.created, reused: locRes.reused },
    farmSources: { total: farmRes.byKey.size, created: farmRes.created, reused: farmRes.reused },
    assets: { total: assetRes.byKey.size, created: assetRes.created, reused: assetRes.reused },
    telemetry: { ingested: telemetryIngested, skipped: telemetrySkipped, twinsSeeded },
    skus: { total: skuRes.byKey.size, created: skuRes.created, reused: skuRes.reused },
    suppliers: { total: supRes.byKey.size, created: supRes.created, reused: supRes.reused },
    buyers: { total: buyerRes.byKey.size, created: buyerRes.created, reused: buyerRes.reused },
    harvestBatches: { total: hbRes.byKey.size, created: hbRes.created, reused: hbRes.reused },
    productionRuns: { total: runRes.byKey.size, created: runRes.created, reused: runRes.reused },
    stockLots: { total: lotsByCode.size, created: lotsCreated, reused: lotsReused, holdLotHeldNow },
    exportContracts: { total: contractRes.byKey.size, created: contractRes.created, reused: contractRes.reused },
    orders: { total: orderRes.byKey.size, created: orderRes.created, reused: orderRes.reused, orderLinesCreated },
    customsDocs: { total: customsRes.byKey.size, created: customsRes.created, reused: customsRes.reused },
    epods: { total: epodByOrderCode.size, created: epodsCreated, reused: epodsReused, pkiSignedCount },
    invoices: { total: invRes.byKey.size, created: invRes.created, reused: invRes.reused },
    qaAndOps: {
      labInspections: { total: labRes.byKey.size, created: labRes.created, reused: labRes.reused },
      qaDeviations: { total: capaRes.byKey.size, created: capaRes.created, reused: capaRes.reused },
      workOrders: { total: woRes.byKey.size, created: woRes.created, reused: woRes.reused },
      incidentCases: { total: incRes.byKey.size, created: incRes.created, reused: incRes.reused },
      partnerClaims: { total: claimRes.byKey.size, created: claimRes.created, reused: claimRes.reused },
      farmerSettlements: { total: settleRes.byKey.size, created: settleRes.created, reused: settleRes.reused },
      coldEnergyLogs: { total: energyRes.byKey.size, created: energyRes.created, reused: energyRes.reused },
      requests: { total: reqRes.byKey.size, created: reqRes.created, reused: reqRes.reused },
      serviceTickets: { total: srvRes.byKey.size, created: srvRes.created, reused: srvRes.reused },
    },
    para: { total: paraRes.byKey.size, created: paraRes.created, reused: paraRes.reused, reindex: paraReindex },
    ess: {
      payslips: { total: essPayslips.byKey.size, created: essPayslips.created, reused: essPayslips.reused, patched: essPayslips.patched },
      insuranceBenefits: { total: essInsurance.byKey.size, created: essInsurance.created, reused: essInsurance.reused, patched: essInsurance.patched },
      attendanceShifts: { total: essShifts.byKey.size, created: essShifts.created, reused: essShifts.reused, patched: essShifts.patched },
      leaveRequests: { total: essLeave.byKey.size, created: essLeave.created, reused: essLeave.reused, patched: essLeave.patched },
      workerSupport: { total: essSupport.byKey.size, created: essSupport.created, reused: essSupport.reused, patched: essSupport.patched },
      trainingHse: { total: essHse.byKey.size, created: essHse.created, reused: essHse.reused, patched: essHse.patched },
      expenseClaims: { total: essExpenses.byKey.size, created: essExpenses.created, reused: essExpenses.reused, patched: essExpenses.patched },
      personalTrackers: { total: essTrackers.byKey.size, created: essTrackers.created, reused: essTrackers.reused, patched: essTrackers.patched },
      itAssets: { total: itAssetsRes.byKey.size, created: itAssetsRes.created, reused: itAssetsRes.reused, patched: itAssetsRes.patched },
    },
    enterpriseModules: {
      announcements: { total: annRes.byKey.size, created: annRes.created, reused: annRes.reused },
      resourceBookings: { total: bkgRes.byKey.size, created: bkgRes.created, reused: bkgRes.reused },
      itAssets: { total: itAssetsRes.byKey.size, created: itAssetsRes.created, reused: itAssetsRes.reused, patched: itAssetsRes.patched },
      crmLeads: { total: crmRes.byKey.size, created: crmRes.created, reused: crmRes.reused },
      salesQuotes: { total: quoteRes.byKey.size, created: quoteRes.created, reused: quoteRes.reused },
      corporateContracts: { total: corpContractRes.byKey.size, created: corpContractRes.created, reused: corpContractRes.reused },
      complianceLicenses: { total: licenseRes.byKey.size, created: licenseRes.created, reused: licenseRes.reused },
      recruitmentOpenings: { total: recruitRes.byKey.size, created: recruitRes.created, reused: recruitRes.reused },
      departmentBudgets: { total: budgetRes.byKey.size, created: budgetRes.created, reused: budgetRes.reused },
      projects: { total: projectRes.byKey.size, created: projectRes.created, reused: projectRes.reused },
      projectTasks: { total: taskRes.byKey.size, created: taskRes.created, reused: taskRes.reused },
    },
    liveState: {
      approvalRequestUid,
      proposalsCreated,
      chatterPosted,
      delegationUid,
      notificationsCreated,
      lineageCreated,
    },
  };
}

// ── Deep FK Backfill Planner & Executor (Same-Org, 100% Idempotent) ─────────

function isFkMissing(v) {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
}

function parseAssetIdFromUrnForOrg(urn, orgId, assetById) {
  if (typeof urn !== 'string') return null;
  const m = /^urn:ngsi-ld:Asset:([^:]+):native:([1-9]\d*)$/.exec(urn.trim());
  if (!m || m[1] !== orgId) return null;
  const id = Number(m[2]);
  return assetById.has(id) ? id : null;
}

export function planOrganizationFkBackfills(orgId, snapshot = {}) {
  const sameOrg = (rows) => (Array.isArray(rows) ? rows.filter((r) => r && r.organizationId === orgId) : []);

  const departments = sameOrg(snapshot.departments);
  const employees = sameOrg(snapshot.employees);
  const locations = sameOrg(snapshot.locations);
  const assets = sameOrg(snapshot.assets);
  const iotDevices = sameOrg(snapshot.iotDevices);
  const stockLots = sameOrg(snapshot.stockLots);
  const orders = sameOrg(snapshot.orders);
  const orderLines = sameOrg(snapshot.orderLines);
  const epods = sameOrg(snapshot.epods);
  const chatter = sameOrg(snapshot.chatter);
  const approvalRequests = sameOrg(snapshot.approvalRequests);
  const incidentCases = sameOrg(snapshot.incidentCases);
  const requests = sameOrg(snapshot.requests);
  const serviceTickets = sameOrg(snapshot.serviceTickets);
  const workOrders = sameOrg(snapshot.workOrders);
  const partnerClaims = sameOrg(snapshot.partnerClaims);
  const invoices = sameOrg(snapshot.invoices);
  const suppliers = sameOrg(snapshot.suppliers);
  const buyers = sameOrg(snapshot.buyers);
  const exportContracts = sameOrg(snapshot.exportContracts);
  const paraDocuments = sameOrg(snapshot.paraDocuments);
  const harvestBatches = sameOrg(snapshot.harvestBatches);
  const productionRuns = sameOrg(snapshot.productionRuns);
  const labInspections = sameOrg(snapshot.labInspections);
  const qaDeviations = sameOrg(snapshot.qaDeviations);
  const farmerSettlements = sameOrg(snapshot.farmerSettlements);
  const customsDocs = sameOrg(snapshot.customsDocs);
  const notifications = sameOrg(snapshot.notifications);
  const projects = sameOrg(snapshot.projects);
  const projectTasks = sameOrg(snapshot.projectTasks);
  const crmLeads = sameOrg(snapshot.crmLeads);
  const salesQuotes = sameOrg(snapshot.salesQuotes);

  const activeDepts = departments.filter((d) => d.active !== false);
  const deptPool = activeDepts.length ? activeDepts : departments;
  const deptById = new Map(departments.map((d) => [Number(d.id), d]));

  const activeEmps = employees.filter((e) => e.active !== false);
  const empPool = activeEmps.length ? activeEmps : employees;
  const empById = new Map(employees.map((e) => [Number(e.id), e]));
  const empByUserId = new Map(
    employees.filter((e) => e.userId != null && Number.isFinite(Number(e.userId))).map((e) => [Number(e.userId), e]),
  );

  const locById = new Map(locations.map((l) => [Number(l.id), l]));
  const locByCode = new Map(locations.filter((l) => l.code).map((l) => [String(l.code), l]));

  const assetById = new Map(assets.map((a) => [Number(a.id), a]));
  const assetByCode = new Map(assets.filter((a) => a.code).map((a) => [String(a.code), a]));

  const orderById = new Map(orders.map((o) => [Number(o.id), o]));
  const orderByCode = new Map(orders.filter((o) => o.code).map((o) => [String(o.code), o]));

  const incById = new Map(incidentCases.map((i) => [Number(i.id), i]));
  const lotByCode = new Map(stockLots.filter((l) => l.lotCode).map((l) => [String(l.lotCode), l]));
  const supById = new Map(suppliers.map((s) => [Number(s.id), s]));
  const buyerById = new Map(buyers.map((b) => [Number(b.id), b]));
  const contractById = new Map(exportContracts.map((c) => [Number(c.id), c]));
  const woById = new Map(workOrders.map((w) => [Number(w.id), w]));
  const projById = new Map(projects.map((p) => [Number(p.id), p]));
  const leadById = new Map(crmLeads.map((l) => [Number(l.id), l]));

  const pickDeptByHints = (hints = []) => {
    for (const hint of hints) {
      const h = String(hint || '').toLowerCase();
      if (!h) continue;
      const hit = deptPool.find((d) => `${d.code || ''} ${d.name || ''}`.toLowerCase().includes(h));
      if (hit) return hit;
    }
    return deptPool[0] || null;
  };

  const empSearchText = (e) => `${e.code || ''} ${e.email || ''} ${e.name || ''} ${e.identitySubject || ''}`.toLowerCase();

  const pickEmpByHints = (hints = [], { excludeId = null, preferUserId = false, departmentId = null } = {}) => {
    const basePool = preferUserId ? (empPool.filter((e) => e.userId != null).length ? empPool.filter((e) => e.userId != null) : empPool) : empPool;
    const candidates = excludeId != null && basePool.some((e) => Number(e.id) !== Number(excludeId))
      ? basePool.filter((e) => Number(e.id) !== Number(excludeId))
      : basePool;
    if (departmentId != null) {
      for (const hint of hints) {
        const h = String(hint || '').toLowerCase();
        if (!h) continue;
        const hit = candidates.find((e) => Number(e.departmentId) === Number(departmentId) && empSearchText(e).includes(h));
        if (hit) return hit;
      }
    }
    for (const hint of hints) {
      const h = String(hint || '').toLowerCase();
      if (!h) continue;
      const hit = candidates.find((e) => empSearchText(e).includes(h));
      if (hit) return hit;
    }
    if (departmentId != null) {
      const deptMatch = candidates.find((e) => Number(e.departmentId) === Number(departmentId));
      if (deptMatch) return deptMatch;
    }
    return candidates[0] || null;
  };

  const pickLocByHints = (hints = [], preferredKinds = []) => {
    for (const hint of hints) {
      const h = String(hint || '').toLowerCase();
      if (!h) continue;
      const hit = locations.find((l) => `${l.code || ''} ${l.name || ''}`.toLowerCase().includes(h));
      if (hit) return hit;
    }
    for (const k of preferredKinds) {
      const hit = locations.find((l) => String(l.kind || '').toLowerCase() === k);
      if (hit) return hit;
    }
    return locations[0] || null;
  };

  const pickAssetByHints = (hints = [], preferredKinds = []) => {
    for (const hint of hints) {
      const h = String(hint || '').toLowerCase();
      if (!h) continue;
      const hit = assets.find((a) => `${a.code || ''} ${a.name || ''}`.toLowerCase().includes(h));
      if (hit) return hit;
    }
    for (const k of preferredKinds) {
      const hit = assets.find((a) => String(a.kind || '').toLowerCase() === k);
      if (hit) return hit;
    }
    return assets[0] || null;
  };

  const patches = [];
  const pushPatch = (collection, row, values) => {
    if (!row?.id || !values || Object.keys(values).length === 0) return;
    patches.push({ collection, id: row.id, organizationId: orgId, values });
  };

  // Track effective location/asset departmentId & assetId for downstream chaining in a single pass
  const effectiveLocDept = new Map(locations.map((l) => [Number(l.id), l.departmentId ?? null]));
  const effectiveEmpDept = new Map(employees.map((e) => [Number(e.id), e.departmentId ?? null]));
  const effectiveAssetId = new Map();

  // 1. latticeEmployees.departmentId
  for (const emp of employees) {
    if (isFkMissing(emp.departmentId) && deptPool.length > 0) {
      const dept = pickDeptByHints([emp.code, emp.email]);
      if (dept?.id != null) {
        effectiveEmpDept.set(Number(emp.id), dept.id);
        pushPatch('latticeEmployees', emp, { departmentId: dept.id });
      }
    }
  }

  // 2. latticeLocations.departmentId
  for (const loc of locations) {
    if (isFkMissing(loc.departmentId) && deptPool.length > 0) {
      const text = `${loc.code || ''} ${loc.name || ''} ${loc.kind || ''}`.toLowerCase();
      const hints = [];
      if (text.includes('hcm') || text.includes('phân phối')) hints.push('dieu-phoi', 'cold', 'sales');
      if (text.includes('dn') || text.includes('đà nẵng')) hints.push('bao-tri', 'cold', 'plant');
      if (text.includes('ct') || text.includes('cần thơ') || text.includes('kho') || text.includes('warehouse') || text.includes('port')) {
        hints.push('kho-lanh', 'cold', 'plant');
      }
      if (loc.kind === 'farm') hints.push('farm');
      if (loc.kind === 'lab') hints.push('qa');
      const dept = pickDeptByHints(hints);
      if (dept?.id != null) {
        effectiveLocDept.set(Number(loc.id), dept.id);
        pushPatch('latticeLocations', loc, { departmentId: dept.id });
      }
    }
  }

  // 3. latticeAssets.locationId, departmentId, custodianId
  for (const asset of assets) {
    const patch = {};
    let resolvedLocId = !isFkMissing(asset.locationId) && locById.has(Number(asset.locationId)) ? Number(asset.locationId) : null;
    if (resolvedLocId == null && locations.length > 0) {
      const text = `${asset.code || ''} ${asset.name || ''}`.toLowerCase();
      const locHints = [];
      if (text.includes('ct') || text.includes('cần thơ') || text.includes('trà nóc')) locHints.push('ct', 'cần thơ');
      if (text.includes('hcm') || text.includes('tp.hcm') || text.includes('cát lái')) locHints.push('hcm', 'catlai');
      if (text.includes('dn') || text.includes('đà nẵng')) locHints.push('dn', 'đà nẵng');
      if (text.includes('cà mau') || text.includes('cm')) locHints.push('cm', 'cà mau');
      if (text.includes('sóc trăng') || text.includes('st')) locHints.push('st', 'sóc trăng');
      if (text.includes('mỹ tho') || text.includes('tg')) locHints.push('tg', 'mỹ tho');
      const matchedLoc = pickLocByHints(
        locHints,
        asset.kind === 'pond-sensor' || asset.kind === 'orchard-sensor' ? ['farm'] : ['warehouse', 'depot', 'port'],
      );
      if (matchedLoc?.id != null) {
        resolvedLocId = Number(matchedLoc.id);
        patch.locationId = matchedLoc.id;
      }
    }

    let resolvedDeptId = !isFkMissing(asset.departmentId) && deptById.has(Number(asset.departmentId)) ? Number(asset.departmentId) : null;
    if (resolvedDeptId == null && deptPool.length > 0) {
      const fromLoc = resolvedLocId != null ? effectiveLocDept.get(resolvedLocId) : null;
      if (fromLoc != null && deptById.has(Number(fromLoc))) {
        resolvedDeptId = Number(fromLoc);
        patch.departmentId = fromLoc;
      } else {
        const kindHints = asset.kind === 'pond-sensor' || asset.kind === 'orchard-sensor'
          ? ['farm']
          : asset.kind === 'reefer-container' || String(asset.code || '').includes('TRUCK')
            ? ['cold', 'dieu-phoi', 'kho-lanh']
            : ['plant', 'bao-tri', 'kho-lanh', 'cold'];
        const dept = pickDeptByHints(kindHints);
        if (dept?.id != null) {
          resolvedDeptId = Number(dept.id);
          patch.departmentId = dept.id;
        }
      }
    }

    if (isFkMissing(asset.custodianId) && empPool.length > 0) {
      const custHints = asset.kind === 'pond-sensor' || asset.kind === 'orchard-sensor'
        ? ['farm']
        : asset.kind === 'reefer-container' || String(asset.code || '').includes('TRUCK')
          ? ['driver', 'drv', 'wh']
          : ['ot', 'wh', 'mgr'];
      const cust = pickEmpByHints(custHints, { departmentId: resolvedDeptId });
      if (cust?.id != null) patch.custodianId = cust.id;
    }

    pushPatch('latticeAssets', asset, patch);
  }

  // 4. latticeIotDevices.assetId, assetEntityId
  for (let i = 0; i < iotDevices.length; i += 1) {
    const dev = iotDevices[i];
    const patch = {};
    let resolvedAssetId = !isFkMissing(dev.assetId) && assetById.has(Number(dev.assetId))
      ? Number(dev.assetId)
      : parseAssetIdFromUrnForOrg(dev.assetEntityId, orgId, assetById);

    if (resolvedAssetId == null && assets.length > 0) {
      const fallbackAsset = assets[i % assets.length];
      resolvedAssetId = Number(fallbackAsset.id);
    }
    if (resolvedAssetId != null) {
      if (isFkMissing(dev.assetId)) patch.assetId = resolvedAssetId;
      if (isFkMissing(dev.assetEntityId)) patch.assetEntityId = `urn:ngsi-ld:Asset:${orgId}:native:${resolvedAssetId}`;
    }
    pushPatch('latticeIotDevices', dev, patch);
  }

  // 5. latticeStockLots.warehouseLocationId, assetEntityId
  for (let i = 0; i < stockLots.length; i += 1) {
    const lot = stockLots[i];
    const patch = {};
    if (isFkMissing(lot.warehouseLocationId) && locations.length > 0) {
      const loc = (lot.warehouseCode && locByCode.get(String(lot.warehouseCode))) || pickLocByHints([], ['warehouse', 'depot']);
      if (loc?.id != null) {
        patch.warehouseLocationId = loc.id;
        if (isFkMissing(lot.warehouseCode) && loc.code) patch.warehouseCode = loc.code;
      }
    }
    if (isFkMissing(lot.assetEntityId) && assets.length > 0) {
      const asset = pickAssetByHints(['CHILLER'], ['cold-chiller']) || assets[i % assets.length];
      if (asset?.id != null) {
        patch.assetEntityId = `urn:ngsi-ld:Asset:${orgId}:native:${asset.id}`;
      }
    }
    pushPatch('latticeStockLots', lot, patch);
  }

  // 6. latticeOrders.requesterId, departmentId, assigneeId
  const effectiveOrderAssignee = new Map(orders.map((o) => [Number(o.id), o.assigneeId ?? null]));
  const effectiveOrderRequester = new Map(orders.map((o) => [Number(o.id), o.requesterId ?? null]));
  for (const ord of orders) {
    const patch = {};
    let reqId = !isFkMissing(ord.requesterId) && empById.has(Number(ord.requesterId)) ? Number(ord.requesterId) : null;
    if (reqId == null && empPool.length > 0) {
      const reqEmp = pickEmpByHints(['sales', 'employee', 'wh'], { preferUserId: true });
      if (reqEmp?.id != null) {
        reqId = Number(reqEmp.id);
        patch.requesterId = reqEmp.id;
        effectiveOrderRequester.set(Number(ord.id), reqEmp.id);
      }
    }
    if (isFkMissing(ord.departmentId) && deptPool.length > 0) {
      const empDeptId = reqId != null ? effectiveEmpDept.get(reqId) : null;
      const dept = (empDeptId != null && deptById.get(Number(empDeptId))) || pickDeptByHints(['cold', 'kho', 'dieu-phoi']);
      if (dept?.id != null) patch.departmentId = dept.id;
    }
    if (isFkMissing(ord.assigneeId) && empPool.length > 0) {
      const assEmp = pickEmpByHints(['driver', 'drv', 'dsp', 'wh', 'mgr'], { excludeId: reqId, preferUserId: true });
      if (assEmp?.id != null) {
        patch.assigneeId = assEmp.id;
        effectiveOrderAssignee.set(Number(ord.id), assEmp.id);
      }
    }
    pushPatch('latticeOrders', ord, patch);
  }

  // 7. latticeOrderLines.lotId, lotCode, orderId
  const nonHoldLots = stockLots
    .filter((l) => l.active !== false && !['hold_mkt', 'expired', 'quarantined'].includes(String(l.status || '').toLowerCase()))
    .sort((a, b) => {
      const ta = Date.parse(String(a.expiryDate || '')) || Number.MAX_SAFE_INTEGER;
      const tb = Date.parse(String(b.expiryDate || '')) || Number.MAX_SAFE_INTEGER;
      return ta !== tb ? ta - tb : Number(a.id || 0) - Number(b.id || 0);
    });
  const lotPool = nonHoldLots.length > 0 ? nonHoldLots : stockLots.filter((l) => String(l.status || '').toLowerCase() !== 'hold_mkt');
  const lotsBySku = new Map();
  for (const lot of lotPool) {
    if (!lot.sku) continue;
    const arr = lotsBySku.get(lot.sku) || [];
    arr.push(lot);
    lotsBySku.set(lot.sku, arr);
  }
  const skuLineCursor = new Map();
  let fallbackLotCursor = 0;

  for (const line of orderLines) {
    const patch = {};
    if (isFkMissing(line.orderId) && line.orderCode && orderByCode.has(String(line.orderCode))) {
      patch.orderId = orderByCode.get(String(line.orderCode)).id;
    }
    if (isFkMissing(line.lotId) && lotPool.length > 0) {
      const skuLots = line.sku ? (lotsBySku.get(line.sku) || []) : [];
      let chosenLot = null;
      if (skuLots.length > 0) {
        const cur = skuLineCursor.get(line.sku) || 0;
        chosenLot = skuLots[cur % skuLots.length];
        skuLineCursor.set(line.sku, cur + 1);
      } else {
        chosenLot = lotPool[fallbackLotCursor % lotPool.length];
        fallbackLotCursor += 1;
      }
      if (chosenLot?.id != null) {
        patch.lotId = chosenLot.id;
        if (isFkMissing(line.lotCode) && chosenLot.lotCode) patch.lotCode = chosenLot.lotCode;
        const st = String(line.status || '').toLowerCase();
        if (Number(line.allocatedQty || 0) === 0 && ['delivered', 'allocated', 'dispatched'].includes(st) && Number(line.requestedQty || 0) > 0) {
          patch.allocatedQty = Number(line.requestedQty);
        }
      }
    }
    pushPatch('latticeOrderLines', line, patch);
  }

  // 8. latticeEpodRecords.driverEmployeeId, driverUserId, orderId
  const driverEmps = empPool.filter((e) => /driver|drv|tai\s*xe/i.test(empSearchText(e)));
  for (let i = 0; i < epods.length; i += 1) {
    const ep = epods[i];
    const patch = {};
    const ord = (!isFkMissing(ep.orderId) && orderById.get(Number(ep.orderId)))
      || (ep.orderCode && orderByCode.get(String(ep.orderCode)))
      || null;
    if (isFkMissing(ep.orderId) && ord?.id != null) {
      patch.orderId = ord.id;
    }
    if (isFkMissing(ep.driverEmployeeId) && empPool.length > 0) {
      const ordAssId = ord?.id != null ? effectiveOrderAssignee.get(Number(ord.id)) : null;
      const ordReqId = ord?.id != null ? effectiveOrderRequester.get(Number(ord.id)) : null;
      const fromOrder = ordAssId != null ? empById.get(Number(ordAssId)) : null;
      const fromUser = !isFkMissing(ep.driverUserId) ? empByUserId.get(Number(ep.driverUserId)) : null;
      const fromDriverPool = driverEmps.length > 0 ? driverEmps[i % driverEmps.length] : null;
      const fromOrderReq = ordReqId != null ? empById.get(Number(ordReqId)) : null;
      const chosenEmp = fromOrder || fromDriverPool || fromUser || fromOrderReq || empPool[0];
      if (chosenEmp?.id != null) {
        patch.driverEmployeeId = chosenEmp.id;
        if (chosenEmp.userId != null && (isFkMissing(ep.driverUserId) || !empByUserId.has(Number(ep.driverUserId)))) {
          patch.driverUserId = chosenEmp.userId;
        }
      }
    }
    pushPatch('latticeEpodRecords', ep, patch);
  }

  // 9. latticeRecordChatter.authorEmployeeId, authorUserId
  for (const ch of chatter) {
    if (!isFkMissing(ch.authorEmployeeId)) continue;
    let chosenEmp = (!isFkMissing(ch.authorUserId) && empByUserId.get(Number(ch.authorUserId))) || null;
    if (!chosenEmp) {
      const bodyStr = String(ch.body || '');
      if (bodyStr.includes('Sales ->')) chosenEmp = pickEmpByHints(['sales'], { preferUserId: true });
      else if (bodyStr.includes('Kho ->')) chosenEmp = pickEmpByHints(['wh1', 'wh', 'warehouse'], { preferUserId: true });
      else if (bodyStr.includes('Cảnh báo Lạnh')) chosenEmp = pickEmpByHints(['ot1', 'ot', 'qa_mgr'], { preferUserId: true });
    }
    if (!chosenEmp && ch.targetCollection === 'latticeOrders' && ch.targetRecordId != null) {
      const ord = orderById.get(Number(ch.targetRecordId));
      const eid = ord ? (effectiveOrderRequester.get(Number(ord.id)) ?? effectiveOrderAssignee.get(Number(ord.id))) : null;
      if (eid != null) chosenEmp = empById.get(Number(eid)) || null;
    }
    if (!chosenEmp && ch.targetCollection === 'latticeRequests' && ch.targetRecordId != null) {
      const reqRow = requests.find((r) => Number(r.id) === Number(ch.targetRecordId));
      if (reqRow?.requesterId != null) chosenEmp = empById.get(Number(reqRow.requesterId)) || null;
    }
    if (!chosenEmp && ch.targetCollection === 'latticeIncidentCases' && ch.targetRecordId != null) {
      const incRow = incById.get(Number(ch.targetRecordId));
      if (incRow?.handlerId != null && /^\d+$/.test(String(incRow.handlerId))) {
        chosenEmp = empById.get(Number(incRow.handlerId)) || null;
      }
    }
    if (!chosenEmp) {
      chosenEmp = pickEmpByHints(['mgr', 'sales', 'director'], { preferUserId: true });
    }
    if (chosenEmp?.id != null) {
      const patch = { authorEmployeeId: chosenEmp.id };
      if (chosenEmp.userId != null && (isFkMissing(ch.authorUserId) || !empByUserId.has(Number(ch.authorUserId)))) {
        patch.authorUserId = chosenEmp.userId;
        if (!ch.authorName || ch.authorName === 'nocobase' || ch.authorName === 'system') {
          patch.authorName = chosenEmp.email ? String(chosenEmp.email).split('@')[0] : (chosenEmp.code || chosenEmp.name);
        }
      }
      pushPatch('latticeRecordChatter', ch, patch);
    }
  }

  // 10. latticeApprovalRequests.requesterEmployeeId (+ finalDecisionByUserId when decided)
  for (const apr of approvalRequests) {
    const patch = {};
    let reqEmp = !isFkMissing(apr.requesterEmployeeId) ? empById.get(Number(apr.requesterEmployeeId)) : null;
    if (!reqEmp && empPool.length > 0) {
      if (!isFkMissing(apr.requesterUserId) && empByUserId.has(Number(apr.requesterUserId))) {
        reqEmp = empByUserId.get(Number(apr.requesterUserId));
      } else if (apr.targetCollection === 'latticeRequests' && apr.targetRecordId != null) {
        const reqRow = requests.find((r) => Number(r.id) === Number(apr.targetRecordId));
        if (reqRow?.requesterId != null) reqEmp = empById.get(Number(reqRow.requesterId)) || null;
      } else if (apr.targetCollection === 'latticeCustomPartnerClaims') {
        reqEmp = pickEmpByHints(['qa.mgr', 'qa_mgr', 'sales'], { preferUserId: true });
      }
      if (!reqEmp) reqEmp = pickEmpByHints(['qa.mgr', 'mgr', 'employee', 'director'], { preferUserId: true });
      if (reqEmp?.id != null) {
        patch.requesterEmployeeId = reqEmp.id;
        if (reqEmp.userId != null && (isFkMissing(apr.requesterUserId) || !empByUserId.has(Number(apr.requesterUserId)))) {
          patch.requesterUserId = reqEmp.userId;
          patch.requesterUsername = reqEmp.email ? String(reqEmp.email).split('@')[0] : (reqEmp.code || reqEmp.name);
        }
      }
    }
    const aprStatus = String(apr.status || '').toLowerCase();
    if (['approved', 'rejected'].includes(aprStatus) && isFkMissing(apr.finalDecisionByUserId)) {
      const stages = Array.isArray(apr.stagesStateJson) ? apr.stagesStateJson : [];
      let deciderUserId = null;
      let deciderUsername = null;
      for (let sIdx = stages.length - 1; sIdx >= 0; sIdx -= 1) {
        const decisions = Array.isArray(stages[sIdx]?.decisions) ? stages[sIdx].decisions : [];
        const lastDec = decisions[decisions.length - 1];
        if (lastDec?.decidedByUserId && empByUserId.has(Number(lastDec.decidedByUserId))) {
          deciderUserId = Number(lastDec.decidedByUserId);
          deciderUsername = lastDec.decidedByUsername || null;
          break;
        }
      }
      if (deciderUserId == null) {
        const deciderEmp = pickEmpByHints(['director', 'mgr'], { excludeId: reqEmp?.id, preferUserId: true });
        if (deciderEmp?.userId != null) {
          deciderUserId = Number(deciderEmp.userId);
          deciderUsername = deciderEmp.email ? String(deciderEmp.email).split('@')[0] : (deciderEmp.code || deciderEmp.name);
        }
      }
      if (deciderUserId != null) {
        patch.finalDecisionByUserId = deciderUserId;
        if (isFkMissing(apr.finalDecisionByUsername) && deciderUsername) {
          patch.finalDecisionByUsername = deciderUsername;
        }
      }
    }
    pushPatch('latticeApprovalRequests', apr, patch);
  }

  // 11. latticeIncidentCases.assetId, notificationId
  for (let i = 0; i < incidentCases.length; i += 1) {
    const inc = incidentCases[i];
    const patch = {};
    let resolvedAssetId = !isFkMissing(inc.assetId) && assetById.has(Number(inc.assetId))
      ? Number(inc.assetId)
      : parseAssetIdFromUrnForOrg(inc.assetEntityId, orgId, assetById);
    if (resolvedAssetId == null && typeof inc.assetEntityId === 'string' && inc.assetEntityId.startsWith('lot:')) {
      const lotCode = inc.assetEntityId.slice('lot:'.length);
      const lotRow = lotByCode.get(lotCode);
      if (lotRow?.assetEntityId) {
        resolvedAssetId = parseAssetIdFromUrnForOrg(lotRow.assetEntityId, orgId, assetById);
      }
    }
    if (resolvedAssetId == null && assets.length > 0) {
      const fallbackAsset = pickAssetByHints(['CHILLER'], ['cold-chiller']) || assets[i % assets.length];
      resolvedAssetId = fallbackAsset?.id != null ? Number(fallbackAsset.id) : null;
    }
    if (resolvedAssetId != null) {
      effectiveAssetId.set(Number(inc.id), resolvedAssetId);
      if (isFkMissing(inc.assetId)) patch.assetId = resolvedAssetId;
      if (isFkMissing(inc.assetEntityId)) patch.assetEntityId = `urn:ngsi-ld:Asset:${orgId}:native:${resolvedAssetId}`;
    } else if (!isFkMissing(inc.assetId)) {
      effectiveAssetId.set(Number(inc.id), Number(inc.assetId));
    }
    if (isFkMissing(inc.notificationId)) {
      const matchedNotif = notifications.find((n) => (
        (inc.code && `${n.title || ''} ${n.body || ''}`.includes(String(inc.code)))
        || (inc.assetEntityId && `${n.title || ''} ${n.body || ''}`.includes(String(inc.assetEntityId)))
      )) || notifications.find((n) => n.category === 'alarm');
      patch.notificationId = matchedNotif?.id != null
        ? String(matchedNotif.id)
        : `ntf-${orgId}-${String(inc.code || inc.id).toLowerCase()}`;
    }
    pushPatch('latticeIncidentCases', inc, patch);
  }

  // 12. latticeRequests & latticeServiceTickets.requesterId, departmentId, assigneeId
  const backfillDocumentActors = (collection, rows, reqHints, assHints, defaultDeptHints) => {
    for (const row of rows) {
      const patch = {};
      let reqId = !isFkMissing(row.requesterId) && empById.has(Number(row.requesterId)) ? Number(row.requesterId) : null;
      if (reqId == null && empPool.length > 0) {
        const reqEmp = pickEmpByHints(reqHints, { preferUserId: true });
        if (reqEmp?.id != null) {
          reqId = Number(reqEmp.id);
          patch.requesterId = reqEmp.id;
        }
      }
      if (isFkMissing(row.departmentId) && deptPool.length > 0) {
        const empDeptId = reqId != null ? effectiveEmpDept.get(reqId) : null;
        const dept = (empDeptId != null && deptById.get(Number(empDeptId))) || pickDeptByHints(defaultDeptHints);
        if (dept?.id != null) patch.departmentId = dept.id;
      }
      if (isFkMissing(row.assigneeId) && empPool.length > 0) {
        const assEmp = pickEmpByHints(assHints, { excludeId: reqId, preferUserId: true });
        if (assEmp?.id != null) patch.assigneeId = assEmp.id;
      }
      pushPatch(collection, row, patch);
    }
  };
  backfillDocumentActors('latticeRequests', requests, ['employee', 'wh', 'ot'], ['mgr', 'fin', 'director'], ['cold', 'plant', 'kho']);
  backfillDocumentActors('latticeServiceTickets', serviceTickets, ['employee', 'driver', 'wh'], ['hr', 'it', 'mgr'], ['cold', 'hr', 'kho']);

  // 13. latticeCustomWorkOrders.assetId, assigneeId, supplierId
  for (let i = 0; i < workOrders.length; i += 1) {
    const wo = workOrders[i];
    const patch = {};
    if (isFkMissing(wo.assetId) && assets.length > 0) {
      const byDeviceKey = wo.deviceKey ? assetByCode.get(String(wo.deviceKey)) : null;
      const byTitle = !byDeviceKey && wo.title
        ? assets.find((a) => String(wo.title).toLowerCase().includes(String(a.code || '').toLowerCase()))
        : null;
      const chosenAsset = byDeviceKey || byTitle || pickAssetByHints(['CHILLER'], ['cold-chiller']) || assets[i % assets.length];
      if (chosenAsset?.id != null) patch.assetId = chosenAsset.id;
    }
    if (isFkMissing(wo.assigneeId) && empPool.length > 0) {
      const assEmp = pickEmpByHints(['ot', 'bao-tri', 'plant', 'mgr'], { preferUserId: true });
      if (assEmp?.id != null) patch.assigneeId = assEmp.id;
    }
    if (isFkMissing(wo.supplierId) && suppliers.length > 0) {
      const sup = suppliers.find((s) => s.supplierType === 'cold_parts_vendor') || suppliers[0];
      if (sup?.id != null) patch.supplierId = sup.id;
    }
    pushPatch('latticeCustomWorkOrders', wo, patch);
  }

  // 14. latticeCustomPartnerClaims.assetId, orionEntityId, sourceRecordId, sourceCollection, buyerId, exportContractId, externalExecutionId
  for (let i = 0; i < partnerClaims.length; i += 1) {
    const cl = partnerClaims[i];
    const patch = {};
    let resolvedSourceId = !isFkMissing(cl.sourceRecordId) ? Number(cl.sourceRecordId) : null;
    if (resolvedSourceId == null && incidentCases.length > 0) {
      const matchedInc = (cl.assetId != null && incidentCases.find((inc) => Number(effectiveAssetId.get(Number(inc.id)) ?? inc.assetId) === Number(cl.assetId)))
        || incidentCases[i % incidentCases.length];
      if (matchedInc?.id != null) {
        resolvedSourceId = Number(matchedInc.id);
        patch.sourceRecordId = matchedInc.id;
        if (isFkMissing(cl.sourceCollection)) patch.sourceCollection = 'latticeIncidentCases';
      }
    }
    let resolvedAssetId = !isFkMissing(cl.assetId) && assetById.has(Number(cl.assetId)) ? Number(cl.assetId) : null;
    if (resolvedAssetId == null && resolvedSourceId != null && incById.has(resolvedSourceId)) {
      resolvedAssetId = effectiveAssetId.get(resolvedSourceId) ?? incById.get(resolvedSourceId)?.assetId ?? null;
    }
    if (resolvedAssetId == null && cl.lotCode && lotByCode.has(String(cl.lotCode))) {
      resolvedAssetId = parseAssetIdFromUrnForOrg(lotByCode.get(String(cl.lotCode)).assetEntityId, orgId, assetById);
    }
    if (resolvedAssetId == null && assets.length > 0) {
      const asset = pickAssetByHints(['CHILLER'], ['cold-chiller']) || assets[i % assets.length];
      resolvedAssetId = asset?.id != null ? Number(asset.id) : null;
    }
    if (resolvedAssetId != null) {
      if (isFkMissing(cl.assetId)) patch.assetId = resolvedAssetId;
      if (isFkMissing(cl.orionEntityId)) patch.orionEntityId = `urn:ngsi-ld:Asset:${orgId}:native:${resolvedAssetId}`;
    }
    let resolvedBuyerId = !isFkMissing(cl.buyerId) && buyerById.has(Number(cl.buyerId)) ? Number(cl.buyerId) : null;
    if (resolvedBuyerId == null && buyers.length > 0) {
      const buyer = buyers.find((b) => b.code === cl.partnerCode || b.contactEmail === cl.partnerEmail) || buyers[i % buyers.length];
      if (buyer?.id != null) {
        resolvedBuyerId = Number(buyer.id);
        patch.buyerId = buyer.id;
      }
    }
    if (isFkMissing(cl.exportContractId) && exportContracts.length > 0) {
      const contract = (resolvedBuyerId != null && exportContracts.find((c) => Number(c.buyerId) === resolvedBuyerId))
        || exportContracts[i % exportContracts.length];
      if (contract?.id != null) patch.exportContractId = contract.id;
    }
    if (isFkMissing(cl.externalExecutionId)) {
      const claimSlug = String(cl.claimCode || `claim-${cl.id}`).toLowerCase();
      patch.externalExecutionId = `exec-${orgId}-${claimSlug}`;
    }
    pushPatch('latticeCustomPartnerClaims', cl, patch);
  }

  // 15. latticeCustomInvoices (polymorphic subtype FK completeness)
  for (let i = 0; i < invoices.length; i += 1) {
    const inv = invoices[i];
    const patch = {};
    if (isFkMissing(inv.ownerId) && empPool.length > 0) {
      const owner = pickEmpByHints(['fin', 'director'], { preferUserId: true });
      if (owner?.id != null) patch.ownerId = owner.id;
    }
    if (inv.invoiceType === 'AR_EXPORT') {
      if (isFkMissing(inv.exportContractId) && exportContracts.length > 0) {
        patch.exportContractId = exportContracts[i % exportContracts.length].id;
      }
    } else if (inv.invoiceType === 'AP_CMMS') {
      if (isFkMissing(inv.workOrderId) && workOrders.length > 0) {
        patch.workOrderId = workOrders[i % workOrders.length].id;
      }
      if (isFkMissing(inv.supplierId) && suppliers.length > 0) {
        const sup = suppliers.find((s) => s.supplierType === 'cold_parts_vendor') || suppliers[i % suppliers.length];
        patch.supplierId = sup.id;
      }
    } else if (['AP_FARMER', 'AP_LOGISTICS'].includes(inv.invoiceType)) {
      if (isFkMissing(inv.supplierId) && suppliers.length > 0) {
        patch.supplierId = suppliers[i % suppliers.length].id;
      }
    }
    pushPatch('latticeCustomInvoices', inv, patch);
  }

  // 16. latticeParaDocuments.departmentId, ownerId, relatedCollection, relatedRecordId
  for (let i = 0; i < paraDocuments.length; i += 1) {
    const doc = paraDocuments[i];
    const patch = {};
    if (isFkMissing(doc.departmentId) && deptPool.length > 0) {
      const dept = pickDeptByHints([doc.paraSpace, doc.tags, doc.code]);
      if (dept?.id != null) patch.departmentId = dept.id;
    }
    if (isFkMissing(doc.ownerId) && empPool.length > 0) {
      const owner = pickEmpByHints(['qa', 'hr', 'fin', 'ot', 'wh', 'sales'], { preferUserId: true });
      if (owner?.id != null) patch.ownerId = owner.id;
    }
    if (isFkMissing(doc.relatedRecordId) || isFkMissing(doc.relatedCollection)) {
      const text = `${doc.code || ''} ${doc.tags || ''} ${doc.title || ''}`.toLowerCase();
      let rel = null;
      if ((text.includes('excursion') || text.includes('alarm') || text.includes('incident')) && incidentCases[0]?.id) {
        rel = { relatedCollection: 'latticeIncidentCases', relatedRecordId: String(incidentCases[0].id) };
      } else if ((text.includes('trace') || text.includes('harvest') || text.includes('durian')) && harvestBatches[0]?.id) {
        rel = { relatedCollection: 'latticeCustomHarvestBatches', relatedRecordId: String(harvestBatches[0].id) };
      } else if ((text.includes('lab') || text.includes('antibiotic')) && labInspections[0]?.id) {
        rel = { relatedCollection: 'latticeCustomLabInspections', relatedRecordId: String(labInspections[0].id) };
      } else if ((text.includes('nh3') || text.includes('forklift') || text.includes('cmms')) && workOrders[0]?.id) {
        rel = { relatedCollection: 'latticeCustomWorkOrders', relatedRecordId: String(workOrders[0].id) };
      } else if ((text.includes('fefo') || text.includes('chilled') || text.includes('wms')) && orders[0]?.id) {
        rel = { relatedCollection: 'latticeOrders', relatedRecordId: String(orders[0].id) };
      } else if ((text.includes('margin') || text.includes('invoice')) && invoices[0]?.id) {
        rel = { relatedCollection: 'latticeCustomInvoices', relatedRecordId: String(invoices[0].id) };
      } else if ((text.includes('delegation') || text.includes('claim')) && partnerClaims[0]?.id) {
        rel = { relatedCollection: 'latticeCustomPartnerClaims', relatedRecordId: String(partnerClaims[0].id) };
      } else if ((text.includes('export') || text.includes('corridor')) && exportContracts[0]?.id) {
        rel = { relatedCollection: 'latticeCustomExportContracts', relatedRecordId: String(exportContracts[0].id) };
      } else if ((text.includes('settlement') || text.includes('coop')) && farmerSettlements[0]?.id) {
        rel = { relatedCollection: 'latticeCustomFarmerSettlements', relatedRecordId: String(farmerSettlements[0].id) };
      } else if ((text.includes('phyto') || text.includes('audit')) && customsDocs[0]?.id) {
        rel = { relatedCollection: 'latticeCustomCustomsDocs', relatedRecordId: String(customsDocs[0].id) };
      } else if ((text.includes('vht') || text.includes('mango')) && productionRuns[0]?.id) {
        rel = { relatedCollection: 'latticeCustomProductionRuns', relatedRecordId: String(productionRuns[0].id) };
      } else if ((text.includes('energy') || text.includes('ln2') || text.includes('reefer')) && assets[0]?.id) {
        rel = { relatedCollection: 'latticeAssets', relatedRecordId: String(assets[0].id) };
      } else if (deptPool[0]?.id) {
        rel = { relatedCollection: 'latticeDepartments', relatedRecordId: String(deptPool[0].id) };
      } else if (assets[0]?.id) {
        rel = { relatedCollection: 'latticeAssets', relatedRecordId: String(assets[0].id) };
      }
      if (rel) {
        if (isFkMissing(doc.relatedCollection)) patch.relatedCollection = rel.relatedCollection;
        if (isFkMissing(doc.relatedRecordId)) patch.relatedRecordId = rel.relatedRecordId;
      }
    }
    pushPatch('latticeParaDocuments', doc, patch);
  }

  // 17. Defensive check on remaining relational custom collections (ProjectTasks, SalesQuotes, QA Deviations)
  for (const tk of projectTasks) {
    const patch = {};
    if (isFkMissing(tk.projectId) && projects.length > 0) patch.projectId = projects[0].id;
    if (isFkMissing(tk.departmentId) && deptPool.length > 0) {
      patch.departmentId = (tk.projectId && projById.get(Number(tk.projectId))?.departmentId) || deptPool[0].id;
    }
    if (isFkMissing(tk.requesterId) && empPool.length > 0) patch.requesterId = empPool[0].id;
    if (isFkMissing(tk.assigneeId) && empPool.length > 0) patch.assigneeId = empPool[0].id;
    pushPatch('latticeCustomProjectTasks', tk, patch);
  }
  for (const q of salesQuotes) {
    const patch = {};
    if (isFkMissing(q.leadId) && crmLeads.length > 0) patch.leadId = crmLeads[0].id;
    if (isFkMissing(q.buyerId) && buyers.length > 0) {
      const lead = q.leadId != null ? leadById.get(Number(q.leadId)) : null;
      const b = (lead && buyers.find((x) => x.name === lead.companyName)) || buyers[0];
      patch.buyerId = b.id;
    }
    if (isFkMissing(q.requesterId) && empPool.length > 0) patch.requesterId = pickEmpByHints(['sales'], { preferUserId: true })?.id ?? empPool[0].id;
    if (isFkMissing(q.assigneeId) && empPool.length > 0) patch.assigneeId = pickEmpByHints(['fin'], { preferUserId: true })?.id ?? empPool[0].id;
    pushPatch('latticeCustomSalesQuotes', q, patch);
  }
  for (const c of qaDeviations) {
    const patch = {};
    if (isFkMissing(c.productionRunId) && productionRuns.length > 0) patch.productionRunId = productionRuns[0].id;
    if (isFkMissing(c.incidentCaseId) && incidentCases.length > 0) patch.incidentCaseId = incidentCases[0].id;
    if (isFkMissing(c.ownerId) && empPool.length > 0) patch.ownerId = pickEmpByHints(['qa'], { preferUserId: true })?.id ?? empPool[0].id;
    pushPatch('latticeCustomQaDeviations', c, patch);
  }
  for (const c of exportContracts) {
    void contractById;
    void supById;
    void woById;
    void c;
  }

  return patches;
}

const MOCK_SPLIT_COLLECTIONS = new Set([
  'latticeOrderLines',
  'latticeEpodRecords',
  'latticeRecordChatter',
  'latticeApprovalRequests',
]);

export async function backfillOrganizationForeignKeys(api, orgId, { concurrency = 1 } = {}) {
  const safeList = (collection) => listAllByOrg(api, collection, orgId).catch(() => []);

  const [
    departments,
    employees,
    locations,
    assets,
    iotDevices,
    stockLots,
    orders,
    orderLines,
    epods,
    chatter,
    approvalRequests,
    incidentCases,
    requests,
    serviceTickets,
    workOrders,
    partnerClaims,
    invoices,
    suppliers,
    buyers,
    exportContracts,
    paraDocuments,
    harvestBatches,
    productionRuns,
    labInspections,
    qaDeviations,
    farmerSettlements,
    customsDocs,
    notifications,
    projects,
    projectTasks,
    crmLeads,
    salesQuotes,
  ] = await Promise.all([
    safeList('latticeDepartments'),
    safeList('latticeEmployees'),
    safeList('latticeLocations'),
    safeList('latticeAssets'),
    safeList('latticeIotDevices'),
    safeList('latticeStockLots'),
    safeList('latticeOrders'),
    safeList('latticeOrderLines'),
    safeList('latticeEpodRecords'),
    safeList('latticeRecordChatter'),
    safeList('latticeApprovalRequests'),
    safeList('latticeIncidentCases'),
    safeList('latticeRequests'),
    safeList('latticeServiceTickets'),
    safeList('latticeCustomWorkOrders'),
    safeList('latticeCustomPartnerClaims'),
    safeList('latticeCustomInvoices'),
    safeList('latticeCustomSuppliers'),
    safeList('latticeCustomBuyers'),
    safeList('latticeCustomExportContracts'),
    safeList('latticeParaDocuments'),
    safeList('latticeCustomHarvestBatches'),
    safeList('latticeCustomProductionRuns'),
    safeList('latticeCustomLabInspections'),
    safeList('latticeCustomQaDeviations'),
    safeList('latticeCustomFarmerSettlements'),
    safeList('latticeCustomCustomsDocs'),
    safeList('latticeNotifications'),
    safeList('latticeCustomProjects'),
    safeList('latticeCustomProjectTasks'),
    safeList('latticeCustomCrmLeads'),
    safeList('latticeCustomSalesQuotes'),
  ]);

  const patches = planOrganizationFkBackfills(orgId, {
    departments,
    employees,
    locations,
    assets,
    iotDevices,
    stockLots,
    orders,
    orderLines,
    epods,
    chatter,
    approvalRequests,
    incidentCases,
    requests,
    serviceTickets,
    workOrders,
    partnerClaims,
    invoices,
    suppliers,
    buyers,
    exportContracts,
    paraDocuments,
    harvestBatches,
    productionRuns,
    labInspections,
    qaDeviations,
    farmerSettlements,
    customsDocs,
    notifications,
    projects,
    projectTasks,
    crmLeads,
    salesQuotes,
  });

  const patchedByCollection = {};
  let totalPatched = 0;
  let skippedMock = 0;

  // Run backfill updates sequentially (limit=1) so host [dxosFlow] record hooks never contend on the DB pool
  await runWithConcurrency(patches, 1, async (patch) => {
    try {
      await api(`${patch.collection}:update?filterByTk=${patch.id}`, {
        method: 'POST',
        values: patch.values,
      });
      patchedByCollection[patch.collection] = (patchedByCollection[patch.collection] || 0) + 1;
      totalPatched += 1;
    } catch (err) {
      if (MOCK_SPLIT_COLLECTIONS.has(patch.collection) && /HTTP 404:.*(?:NOT_FOUND|UNMOCKED_ENDPOINT)/i.test(String(err?.message || ''))) {
        skippedMock += 1;
        return;
      }
      throw err;
    }
  });

  return {
    organizationId: orgId,
    plannedPatches: patches.length,
    totalPatched,
    skippedMock,
    patchedByCollection,
  };
}

// ── Main Entrypoint ─────────────────────────────────────────────────────────

export async function runCuuLongEnterpriseSeed(options, fetchImpl = fetch) {
  const safeOrigin = assertLoopbackOrigin(options.origin);
  const scale = options.scale || 'full';
  const baseNow = options.now instanceof Date ? options.now : new Date();
  const plan = buildCuuLongEnterprisePlan({ scale, now: baseNow });
  const cheatSheetMarkdown = formatDemoAccountCheatSheet(plan, { origin: safeOrigin });

  if (options.cheatSheetOut) {
    const outPath = resolve(options.cheatSheetOut);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, cheatSheetMarkdown, 'utf8');
  }

  if (options.dryRun) {
    return {
      result: 'DRY_RUN_PASS',
      origin: safeOrigin,
      scale,
      dryRun: true,
      totals: plan.totals,
      cheatSheetOut: options.cheatSheetOut || null,
      cheatSheetMarkdown,
    };
  }

  const api = await createSeederClient(
    {
      origin: safeOrigin,
      token: options.token,
      adminEmail: options.adminEmail,
      adminPassword: options.adminPassword,
    },
    fetchImpl,
  );

  const tenantResults = {};
  for (const tenantPlan of plan.tenants) {
    tenantResults[tenantPlan.tenant.organizationId] = await seedTenantEnterprise(api, tenantPlan, options, baseNow);
  }

  // Deep FK backfill across all active organizations in DB (cuulong-aqua, cuulong-agro, plus native-ui-lab if present)
  const orgRows = unwrapList(await api('latticeOrganizations:list?pageSize=50').catch(() => []));
  const backfillOrgIds = new Set(plan.tenants.map((t) => t.tenant.organizationId));
  for (const orgRow of orgRows) {
    if (orgRow?.active !== false && orgRow?.organizationId) {
      backfillOrgIds.add(String(orgRow.organizationId));
    }
  }
  const backfill = {};
  for (const orgId of backfillOrgIds) {
    backfill[orgId] = await backfillOrganizationForeignKeys(api, orgId, { concurrency: options.concurrency || 1 });
  }

  return {
    result: 'PASS',
    origin: safeOrigin,
    scale,
    dryRun: false,
    totals: plan.totals,
    tenants: tenantResults,
    backfill,
    cheatSheetOut: options.cheatSheetOut || null,
    cheatSheetMarkdown,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const parsed = parseSeedArgs(process.argv.slice(2));
    if (parsed.help) {
      console.log(
        'Usage: node scripts/seed-cuulong-aquaagro-enterprise.mjs [--origin=http://127.0.0.1:13000] [--scale=full|medium] [--admin-email=admin@nocobase.com] [--admin-password=...] [--demo-password=...] [--token=...] [--cheat-sheet-out=path.md] [--concurrency=6] [--dry-run]',
      );
      process.exit(0);
    }
    const summary = await runCuuLongEnterpriseSeed(parsed);
    const { cheatSheetMarkdown, ...jsonSummary } = summary;
    console.log(JSON.stringify(jsonSummary, null, 2));
    console.log('\n' + cheatSheetMarkdown);
  } catch (err) {
    console.error(JSON.stringify({ result: 'FAIL', error: err.message }));
    process.exitCode = 1;
  }
}
