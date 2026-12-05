/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALL_15_ROLES,
  ALL_18_ROLES,
  ESS_COLLECTIONS,
  NEW_11_COLLECTIONS,
  ROLE_PORTAL_MAP,
  SCALE_CONFIG,
  assertLoopbackOrigin,
  buildCuuLongEnterprisePlan,
  formatDemoAccountCheatSheet,
  parseSeedArgs,
  runCuuLongEnterpriseSeed,
} from '../seed-cuulong-aquaagro-enterprise.mjs';
import {
  ALL_18_ROLES as VERIFY_ALL_18_ROLES,
  ALL_46_DOMAIN_TABLES,
  ALL_CUSTOM_34_COLLECTIONS,
  CORE_12_COLLECTIONS,
  NEW_11_COLLECTIONS as VERIFY_NEW_11_COLLECTIONS,
  getExtendedTableSweepMatrix,
  verifyCuulongSecurity,
} from '../verify-cuulong-aquaagro-security.mjs';

const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)));
const REPO_ROOT = resolve(__dirname, '..', '..');
const BLUEPRINT_PATH = join(REPO_ROOT, 'scripts', 'fixtures', 'cuulong-schema-portals-blueprint.json');
const SEEDER_PATH = join(REPO_ROOT, 'scripts', 'seed-cuulong-aquaagro-enterprise.mjs');

function loadTrack1BlueprintSchemas() {
  const raw = JSON.parse(readFileSync(BLUEPRINT_PATH, 'utf8'));
  const byCollection = new Map();
  for (const col of raw.collections || []) {
    byCollection.set(col.collectionName, col);
  }
  return byCollection;
}

function validateAgainstBlueprint(blueprintMap, collectionName, values) {
  const schema = blueprintMap.get(collectionName);
  if (!schema) return;
  assert.ok(values.organizationId, `${collectionName}: missing organizationId`);
  const allowedFieldNames = new Set(['organizationId', 'createdById']);
  for (const f of schema.fields || []) {
    const colKey = f.type === 'belongsTo' ? (f.foreignKey || `${f.name}Id`) : f.name;
    allowedFieldNames.add(colKey);
    if (f.required) {
      assert.ok(
        values[colKey] !== undefined && values[colKey] !== null && values[colKey] !== '',
        `${collectionName}: missing required field "${colKey}"`,
      );
    }
    if (Array.isArray(f.enumValues) && f.enumValues.length > 0 && values[colKey] !== undefined && values[colKey] !== null) {
      assert.ok(
        f.enumValues.includes(values[colKey]),
        `${collectionName}.${colKey}: invalid enum value "${values[colKey]}" (allowed: ${f.enumValues.join(', ')})`,
      );
    }
  }
  for (const key of Object.keys(values)) {
    assert.ok(
      allowedFieldNames.has(key),
      `${collectionName}: unexpected field "${key}" not present in Track 1 blueprint`,
    );
  }
}

function createMockEnterpriseServer({ adminEmail = 'admin@nocobase.com', blueprintMap = null } = {}) {
  const state = {
    nextId: 1000,
    users: [
      { id: 1, username: 'nocobase', email: adminEmail, password: 'admin-secret-value', roles: [{ name: 'root', RolesUsers: { default: true } }] },
    ],
    rolesUsersDefaults: new Map([['1:root', true]]),
    collections: new Map(), // collectionName -> array of rows
    telemetry: new Map(), // assetEntityId -> array of { metricName, timestamp, value, unit, quality }
    twins: new Map(), // `${orgId}:${assetId}` -> shadow
    lots: [],
    orderLines: [],
    epods: [],
    ledgerEntries: [],
    chatter: [],
    approvalsPolicies: [],
    approvalsInbox: [],
    delegations: [],
    reindexedOrgs: [],
    calls: [],
    rootAdminMutated: false,
  };

  const getTable = (name) => {
    if (!state.collections.has(name)) state.collections.set(name, []);
    return state.collections.get(name);
  };

  const matchesFilter = (row, filter) => {
    if (!filter || typeof filter !== 'object') return true;
    for (const [k, v] of Object.entries(filter)) {
      if (k === '$and' && Array.isArray(v)) {
        if (!v.every((sub) => matchesFilter(row, sub))) return false;
        continue;
      }
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        if ('$eq' in v && String(row?.[k]) !== String(v.$eq)) return false;
        continue;
      }
      if (row?.[k] == null || String(row[k]) !== String(v)) return false;
    }
    return true;
  };

  const jsonResp = (data) => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ data }),
    json: async () => ({ data }),
  });

  const errorResp = (status, code, message) => ({
    ok: false,
    status,
    text: async () => JSON.stringify({ errors: [{ code, message }] }),
    json: async () => ({ errors: [{ code, message }] }),
  });

  const mockFetch = async (url, init = {}) => {
    const parsedUrl = new URL(String(url));
    const pathname = parsedUrl.pathname;
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : {};
    state.calls.push(`${method} ${pathname}${parsedUrl.search}`);

    // Auth
    if (pathname === '/api/auth:signIn') {
      const target = state.users.find(
        (u) => u.email === body.email || u.email === body.account || u.username === body.account,
      );
      if (!target) return errorResp(401, 'AUTH_FAILED', 'Invalid credentials');
      if (target.password !== body.password) return errorResp(401, 'AUTH_FAILED', 'Wrong password');
      return jsonResp({ token: `mock-jwt-for-${target.id}` });
    }

    // Users & Roles
    if (pathname === '/api/users:list') {
      const filter = JSON.parse(parsedUrl.searchParams.get('filter') || '{}');
      return jsonResp(state.users.filter((u) => matchesFilter(u, filter)));
    }
    if (pathname === '/api/users:create') {
      // Simulate NocoBase auto-attaching 'member' alongside requested roles
      const initialRoles = [...new Set([...(Array.isArray(body.roles) ? body.roles : []), 'member'])];
      const u = {
        id: ++state.nextId,
        username: body.username,
        email: body.email,
        nickname: body.nickname,
        password: body.password,
        roles: initialRoles.map((name) => ({ name })),
      };
      state.users.push(u);
      return jsonResp(u);
    }
    if (pathname === '/api/users:update') {
      const tk = Number(parsedUrl.searchParams.get('filterByTk'));
      const u = state.users.find((x) => x.id === tk);
      if (!u) return errorResp(404, 'USER_NOT_FOUND', 'User not found');
      if (u.id === 1) state.rootAdminMutated = true;
      if (body.password) u.password = body.password;
      if (body.email) u.email = body.email;
      if (Array.isArray(body.roles)) u.roles = body.roles.map((name) => ({ name }));
      return jsonResp(u);
    }
    const roleAddMatch = pathname.match(/^\/api\/roles\/([^/]+)\/users:add$/);
    if (roleAddMatch) {
      const roleName = roleAddMatch[1];
      for (const uid of body.tk || []) {
        const u = state.users.find((x) => x.id === Number(uid));
        if (!u) continue;
        if (u.id === 1) state.rootAdminMutated = true;
        if (!u.roles.some((r) => r.name === roleName)) u.roles.push({ name: roleName });
      }
      return jsonResp({ ok: true });
    }
    const roleRemoveMatch = pathname.match(/^\/api\/roles\/([^/]+)\/users:remove$/);
    if (roleRemoveMatch) {
      const roleName = roleRemoveMatch[1];
      for (const uid of body.tk || []) {
        const u = state.users.find((x) => x.id === Number(uid));
        if (!u) continue;
        if (u.id === 1) state.rootAdminMutated = true;
        u.roles = u.roles.filter((r) => r.name !== roleName);
      }
      return jsonResp({ ok: true });
    }
    if (pathname === '/api/rolesUsers:update') {
      const filter = JSON.parse(parsedUrl.searchParams.get('filter') || '{}');
      if (Number(filter.userId) === 1) state.rootAdminMutated = true;
      state.rolesUsersDefaults.set(`${filter.userId}:${filter.roleName}`, Boolean(body.default));
      return jsonResp({ ok: true });
    }

    // Telemetry & Digital Twin
    if (pathname === '/api/dxosBlocks:telemetrySeries') {
      const entity = parsedUrl.searchParams.get('assetEntityId');
      const attr = parsedUrl.searchParams.get('attribute');
      const pts = (state.telemetry.get(entity) || []).filter((p) => !attr || p.metricName === attr);
      return jsonResp({ points: pts });
    }
    if (pathname === '/api/dxosBlocks:telemetryIngest') {
      const arr = state.telemetry.get(body.assetEntityId) || [];
      arr.push({
        metricName: body.metricName,
        timestamp: body.observedAt,
        value: body.numericValue,
        unit: body.unit,
        quality: body.quality,
      });
      state.telemetry.set(body.assetEntityId, arr);
      return jsonResp({ ingested: true });
    }
    if (pathname === '/api/dxosBlocks:twinShadow') {
      const key = `${parsedUrl.searchParams.get('organizationId')}:${parsedUrl.searchParams.get('assetId')}`;
      return jsonResp({ shadow: state.twins.get(key) || null });
    }
    if (pathname === '/api/dxosBlocks:twinSetDesired') {
      const key = `${body.organizationId}:${body.assetId}`;
      const shadow = { id: ++state.nextId, assetId: body.assetId, desiredJson: body.desiredPatch };
      state.twins.set(key, shadow);
      return jsonResp({ gatedByHitl: false, shadow });
    }

    // WMS
    if (pathname === '/api/dxosWms:lots') {
      const org = parsedUrl.searchParams.get('organizationId');
      const sku = parsedUrl.searchParams.get('sku');
      const lotCode = parsedUrl.searchParams.get('lotCode');
      const limit = Number(parsedUrl.searchParams.get('limit') || 200);
      const filtered = state.lots.filter(
        (l) => (!org || l.organizationId === org) && (!sku || l.sku === sku) && (!lotCode || l.lotCode === lotCode),
      );
      return jsonResp({ items: filtered.slice(0, limit) });
    }
    if (pathname === '/api/dxosWms:receiveStock') {
      const existing = state.lots.find((l) => l.organizationId === body.organizationId && l.lotCode === body.lotCode);
      if (existing) {
        existing.qtyOnHand += Number(body.qtyOnHand);
        return jsonResp({ lot: existing });
      }
      const lot = { id: ++state.nextId, ...body, status: 'available', qtyReserved: 0 };
      state.lots.push(lot);
      return jsonResp({ lot });
    }
    if (pathname === '/api/dxosWms:holdLotByMkt') {
      const lot = state.lots.find((l) => l.organizationId === body.organizationId && l.lotCode === body.lotCode);
      if (!lot) return errorResp(404, 'WMS_LOT_NOT_FOUND', 'Lot not found');
      lot.status = 'hold_mkt';
      lot.holdReason = body.reason;
      lot.mktCelsius = -11.5;
      return jsonResp({ held: true, lotStatus: 'hold_mkt', lot });
    }
    if (pathname === '/api/dxosWms:saveOrderLine') {
      const line = { id: ++state.nextId, ...body, allocatedQty: 0, status: 'pending' };
      state.orderLines.push(line);
      return jsonResp({ orderLine: line });
    }
    if (pathname === '/api/dxosWms:orderLines') {
      const org = parsedUrl.searchParams.get('organizationId');
      const orderCode = parsedUrl.searchParams.get('orderCode');
      return jsonResp({
        items: state.orderLines.filter((l) => l.organizationId === org && (!orderCode || l.orderCode === orderCode)),
      });
    }
    if (pathname === '/api/dxosWms:allocateFefo') {
      const line = state.orderLines.find(
        (l) => l.organizationId === body.organizationId && l.orderCode === body.orderCode && Number(l.lineNo) === Number(body.lineNo),
      );
      if (line) {
        line.allocatedQty += Number(body.quantity || 0);
        line.status = 'allocated';
      }
      return jsonResp({ allocated: true });
    }
    if (pathname === '/api/dxosWms:epodCapture') {
      const epod = {
        id: ++state.nextId,
        epodUid: `EPOD-${state.nextId}`,
        trackingCode: `LDX-TRK-${state.nextId}`,
        organizationId: body.organizationId,
        orderId: body.orderId,
        orderCode: body.orderCode,
        gpsLat: body.gpsLat,
        gpsLng: body.gpsLng,
        deliveredQty: body.deliveredQty,
        status: 'delivered',
      };
      state.epods.push(epod);
      return jsonResp({ epod, trackingToken: 'mock-trk-token' });
    }

    // Ledger
    if (pathname === '/api/dxosLedger:entries') {
      const org = parsedUrl.searchParams.get('organizationId');
      const col = parsedUrl.searchParams.get('targetCollection');
      const recId = parsedUrl.searchParams.get('targetRecordId');
      return jsonResp({
        entries: state.ledgerEntries.filter(
          (e) => e.organizationId === org && e.targetCollection === col && String(e.targetRecordId) === String(recId),
        ),
      });
    }
    if (pathname === '/api/dxosLedger:signDocument') {
      const entryHash = `ed25519_merkle_${state.nextId + 1}_${body.targetRecordId}`;
      const entry = { id: ++state.nextId, ...body, entryHash, merkleRoot: entryHash };
      state.ledgerEntries.push(entry);
      return jsonResp({ signed: true, entryHash, entry });
    }

    // P.A.R.A. Reindex
    if (pathname === '/api/latticePara:reindex') {
      state.reindexedOrgs.push(body.organizationId);
      return jsonResp({ reindexed: true, organizationId: body.organizationId });
    }

    // Approvals
    if (pathname === '/api/dxosApprovals:listPolicies') {
      const org = parsedUrl.searchParams.get('organizationId');
      return jsonResp({ items: state.approvalsPolicies.filter((p) => p.organizationId === org) });
    }
    if (pathname === '/api/dxosApprovals:savePolicy') {
      const row = { id: ++state.nextId, ...body };
      state.approvalsPolicies.push(row);
      return jsonResp(row);
    }
    if (pathname === '/api/dxosApprovals:listInbox') {
      const org = parsedUrl.searchParams.get('organizationId');
      return jsonResp({ items: state.approvalsInbox.filter((i) => i.organizationId === org) });
    }
    if (pathname === '/api/dxosApprovals:request') {
      const row = { id: ++state.nextId, requestUid: `APR-${state.nextId}`, status: 'pending', ...body };
      state.approvalsInbox.push(row);
      return jsonResp(row);
    }

    // Delegations
    if (pathname === '/api/dxosDelegations:list') {
      const org = parsedUrl.searchParams.get('organizationId');
      return jsonResp({ items: state.delegations.filter((d) => d.organizationId === org) });
    }
    if (pathname === '/api/dxosDelegations:create') {
      const row = { id: ++state.nextId, delegationUid: `DLG-${state.nextId}`, status: 'active', ...body };
      state.delegations.push(row);
      return jsonResp(row);
    }

    // Chatter
    if (pathname === '/api/latticeChatter:list') {
      const col = parsedUrl.searchParams.get('targetCollection');
      const recId = Number(parsedUrl.searchParams.get('targetRecordId'));
      return jsonResp({ items: state.chatter.filter((c) => c.targetCollection === col && Number(c.targetRecordId) === recId) });
    }
    if (pathname === '/api/latticeChatter:post') {
      const row = { id: ++state.nextId, ...body };
      state.chatter.push(row);
      return jsonResp(row);
    }

    // Direct list views on WMS collections used by idempotency prefetch
    if (pathname === '/api/latticeOrderLines:list') {
      const filter = JSON.parse(parsedUrl.searchParams.get('filter') || '{}');
      const page = Number(parsedUrl.searchParams.get('page') || 1);
      const pageSize = Number(parsedUrl.searchParams.get('pageSize') || 200);
      const filtered = state.orderLines.filter((r) => matchesFilter(r, filter));
      return jsonResp(filtered.slice((page - 1) * pageSize, page * pageSize));
    }
    if (pathname === '/api/latticeEpodRecords:list') {
      const filter = JSON.parse(parsedUrl.searchParams.get('filter') || '{}');
      const page = Number(parsedUrl.searchParams.get('page') || 1);
      const pageSize = Number(parsedUrl.searchParams.get('pageSize') || 200);
      const filtered = state.epods.filter((r) => matchesFilter(r, filter));
      return jsonResp(filtered.slice((page - 1) * pageSize, page * pageSize));
    }

    // Generic collection CRUD (`<collection>:list|create|update`)
    const colMatch = pathname.match(/^\/api\/([a-zA-Z0-9_]+):(list|create|update)$/);
    if (colMatch) {
      const [, colName, action] = colMatch;
      const rows = getTable(colName);
      if (action === 'list') {
        const filter = JSON.parse(parsedUrl.searchParams.get('filter') || '{}');
        const page = Number(parsedUrl.searchParams.get('page') || 1);
        const pageSize = Number(parsedUrl.searchParams.get('pageSize') || 200);
        const filtered = rows.filter((r) => matchesFilter(r, filter));
        return jsonResp(filtered.slice((page - 1) * pageSize, page * pageSize));
      }
      if (action === 'create') {
        if (blueprintMap && colName.startsWith('latticeCustom')) {
          validateAgainstBlueprint(blueprintMap, colName, body);
        }
        if (colName === 'latticeIncidentCases') {
          const noteField = body.status === 'resolved' ? 'resolutionNote' : (body.status === 'closed' ? 'closeNote' : null);
          if (noteField) {
            const trimmed = typeof body[noteField] === 'string' ? body[noteField].trim() : '';
            if (!trimmed || trimmed.length > 255) {
              return errorResp(400, 'NATIVE_INCIDENT_NOTE_INVALID', 'NATIVE_INCIDENT_NOTE_INVALID');
            }
          }
        }
        // Simulate NocoBase createdBy hook overwriting createdById=1 (root) during :create on ESS tables
        const row = {
          id: ++state.nextId,
          ...body,
          ...(ESS_COLLECTIONS.includes(colName) ? { createdById: 1 } : {}),
        };
        rows.push(row);
        return jsonResp(row);
      }
      if (action === 'update') {
        const tk = Number(parsedUrl.searchParams.get('filterByTk'));
        const row = rows.find((r) => r.id === tk);
        if (!row) return errorResp(404, 'NOT_FOUND', `${colName}#${tk} not found`);
        Object.assign(row, body);
        return jsonResp(row);
      }
    }

    return errorResp(404, 'UNMOCKED_ENDPOINT', `Unmocked endpoint: ${method} ${pathname}`);
  };

  return { state, mockFetch };
}

// ── Tests ───────────────────────────────────────────────────────────────────

test('parseSeedArgs and assertLoopbackOrigin enforce loopback-only URLs and valid scales', () => {
  const defaults = parseSeedArgs([], {});
  assert.equal(defaults.origin, 'http://127.0.0.1:13000');
  assert.equal(defaults.scale, 'full');
  assert.equal(defaults.adminEmail, 'admin@nocobase.com');
  assert.equal(defaults.demoPassword, 'CuuLong@2026!');
  assert.equal(defaults.dryRun, false);
  assert.equal(defaults.concurrency, 1);

  const custom = parseSeedArgs(
    ['--origin=http://localhost:13000', '--scale=medium', '--dry-run', '--cheat-sheet-out=tmp/cs.md', '--demo-password=CustomPass!99'],
    {},
  );
  assert.equal(custom.origin, 'http://localhost:13000');
  assert.equal(custom.scale, 'medium');
  assert.equal(custom.dryRun, true);
  assert.equal(custom.cheatSheetOut, 'tmp/cs.md');
  assert.equal(custom.demoPassword, 'CustomPass!99');

  assert.throws(() => parseSeedArgs(['--scale=tiny'], {}), /Invalid --scale/);
  assert.throws(() => parseSeedArgs(['--unknown-flag'], {}), /Unknown option/);
  assert.throws(() => assertLoopbackOrigin('https://127.0.0.1:13000'), /Unsafe protocol/);
  assert.throws(() => assertLoopbackOrigin('http://10.0.0.5:13000'), /Unsafe non-loopback host/);
  assert.throws(() => assertLoopbackOrigin('http://user:pass@localhost:13000'), /must not embed credentials/);
  assert.throws(() => assertLoopbackOrigin('http://evil.example.com:13000'), /Unsafe non-loopback host/);
});

test('ALL_15_ROLES, ALL_18_ROLES, ROLE_PORTAL_MAP and SCALE_CONFIG align 100% with Mega Enterprise blueprint', () => {
  assert.equal(ALL_15_ROLES.length, 15);
  assert.equal(ALL_18_ROLES.length, 18);
  for (const r of ALL_15_ROLES) {
    assert.ok(ALL_18_ROLES.includes(r), `ALL_18_ROLES missing legacy role ${r}`);
  }
  for (const r of ['ldx_it_admin', 'ldx_legal_counsel', 'ldx_pmo_lead']) {
    assert.ok(ALL_18_ROLES.includes(r), `ALL_18_ROLES missing new role ${r}`);
  }
  assert.equal(ESS_COLLECTIONS.length, 9);
  assert.ok(ESS_COLLECTIONS.includes('latticeCustomItAssets'));
  assert.equal(NEW_11_COLLECTIONS.length, 11);
  assert.deepEqual(SCALE_CONFIG.full.staff, { 'cuulong-aqua': 36, 'cuulong-agro': 27 });

  const rawBlueprint = JSON.parse(readFileSync(BLUEPRINT_PATH, 'utf8'));
  assert.equal(rawBlueprint.portals.length, 12);
  const expectedByRole = new Map(ALL_18_ROLES.map((r) => [r, []]));
  for (const portal of rawBlueprint.portals) {
    for (const r of portal.roles || []) {
      assert.ok(expectedByRole.has(r), `Unexpected role ${r} in portal ${portal.slug}`);
      if (!expectedByRole.get(r).includes(portal.slug)) {
        expectedByRole.get(r).push(portal.slug);
      }
    }
  }
  assert.deepEqual(Object.keys(ROLE_PORTAL_MAP).sort(), [...ALL_18_ROLES].sort());
  for (const role of ALL_18_ROLES) {
    assert.deepEqual(
      [...(ROLE_PORTAL_MAP[role] || [])].sort(),
      [...(expectedByRole.get(role) || [])].sort(),
      `ROLE_PORTAL_MAP mismatch for role ${role}`,
    );
  }
});

test('buildCuuLongEnterprisePlan hits deterministic enterprise counts in both full and medium scales', () => {
  const fixedNow = new Date('2026-11-15T08:00:00.000Z');
  const full = buildCuuLongEnterprisePlan({ scale: 'full', now: fixedNow });
  const med = buildCuuLongEnterprisePlan({ scale: 'medium', now: fixedNow });

  // Full scale assertions
  assert.equal(full.totals.tenants, 2);
  assert.equal(full.totals.departments, 16);
  assert.equal(full.totals.staff, 63);
  assert.equal(full.totals.locations, 36);
  assert.equal(full.totals.farmSources, 36);
  assert.equal(full.totals.assets, 52);
  assert.ok(full.totals.telemetryPoints >= 3000, `Expected >= 3000 telemetry points, got ${full.totals.telemetryPoints}`);
  assert.equal(full.totals.skus, 24);
  assert.equal(full.totals.suppliers + full.totals.buyers, 45);
  assert.equal(full.totals.harvestBatches, 120);
  assert.equal(full.totals.productionRuns, 140);
  assert.equal(full.totals.stockLots, 600);
  assert.equal(full.totals.exportContracts, 60);
  assert.equal(full.totals.orders, 260);
  assert.equal(full.totals.customsDocs + full.totals.epods, 220);
  assert.equal(full.totals.invoices, 240);
  const fullQaOps = full.totals.labInspections + full.totals.qaDeviations + full.totals.workOrders
    + full.totals.incidentCases + full.totals.partnerClaims + full.totals.farmerSettlements + full.totals.coldEnergyLogs;
  assert.ok(fullQaOps >= 320, `Expected >= 320 QA/ops rows, got ${fullQaOps}`);
  assert.equal(full.totals.paraDocs, 24);
  assert.ok(full.totals.essTotal >= 850, `Expected >= 850 ESS rows in full scale, got ${full.totals.essTotal}`);
  assert.ok(full.totals.newModulesTotal >= 500, `Expected >= 500 rows across 11 new collections in full scale, got ${full.totals.newModulesTotal}`);
  const fullGrandTotal = full.totals.departments + full.totals.staff + full.totals.locations
    + full.totals.farmSources + full.totals.assets + full.totals.telemetryPoints + full.totals.skus
    + full.totals.suppliers + full.totals.buyers + full.totals.harvestBatches + full.totals.productionRuns
    + full.totals.stockLots + full.totals.exportContracts + full.totals.orders + full.totals.orderLines
    + full.totals.customsDocs + full.totals.epods + full.totals.invoices + fullQaOps
    + full.totals.paraDocs + full.totals.requests + full.totals.serviceTickets
    + full.totals.essTotal + full.totals.newModulesTotal;
  assert.ok(fullGrandTotal >= 6500, `Expected >= 6500 total enterprise records in full scale, got ${fullGrandTotal}`);

  // Medium scale assertions
  assert.equal(med.totals.tenants, 2);
  assert.equal(med.totals.departments, 16);
  assert.equal(med.totals.staff, 38);
  assert.equal(med.totals.locations, 24);
  assert.equal(med.totals.assets, 36);
  assert.ok(med.totals.telemetryPoints >= 1500, `Expected >= 1500 telemetry points, got ${med.totals.telemetryPoints}`);
  assert.equal(med.totals.skus, 16);
  assert.equal(med.totals.suppliers + med.totals.buyers, 25);
  assert.equal(med.totals.harvestBatches, 60);
  assert.equal(med.totals.productionRuns, 70);
  assert.equal(med.totals.stockLots, 320);
  assert.equal(med.totals.exportContracts, 30);
  assert.equal(med.totals.orders, 140);
  assert.equal(med.totals.customsDocs + med.totals.epods, 120);
  assert.equal(med.totals.invoices, 120);
  assert.ok(med.totals.essTotal >= 400, `Expected >= 400 ESS rows in medium scale, got ${med.totals.essTotal}`);
  assert.ok(med.totals.newModulesTotal >= 240, `Expected >= 240 new module rows in medium scale, got ${med.totals.newModulesTotal}`);

  // All 18 roles present in BOTH tenants in BOTH scales + real GPS coordinates + current-week Calendar + multi-stage Kanban
  const weekStart = fixedNow.getTime() - 3 * 86_400_000;
  const weekEnd = fixedNow.getTime() + 7 * 86_400_000;
  for (const plan of [full, med]) {
    for (const t of plan.tenants) {
      const rolesPresent = new Set(t.staff.map((s) => s.role));
      for (const role of ALL_18_ROLES) {
        assert.ok(rolesPresent.has(role), `Scale ${plan.scale} tenant ${t.tenant.organizationId} missing role ${role}`);
      }
      for (const f of t.farmSources) {
        assert.ok(f.gpsLat >= 8.4 && f.gpsLat <= 11.2, `GPS lat out of Mekong Delta/HCMC bounds: ${f.gpsLat}`);
        assert.ok(f.gpsLng >= 104.5 && f.gpsLng <= 107.4, `GPS lng out of Mekong Delta/Cai Mep bounds: ${f.gpsLng}`);
      }
      const weekBookings = t.resourceBookings.filter((b) => {
        const sMs = Date.parse(b.startAt);
        const eMs = Date.parse(b.endAt);
        return sMs >= weekStart && eMs <= weekEnd && eMs > sMs;
      });
      assert.ok(weekBookings.length >= 4, `Expected >= 4 current-week Calendar bookings in ${t.tenant.organizationId}`);
      assert.deepEqual(
        new Set(t.crmLeads.map((l) => l.stage)),
        new Set(['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost']),
      );
      assert.deepEqual(
        new Set(t.recruitmentOpenings.map((r) => r.hiringStage)),
        new Set(['open', 'screening', 'interview', 'offer', 'onboarding', 'closed']),
      );
      assert.deepEqual(
        new Set(t.projectTasks.map((tk) => tk.status)),
        new Set(['backlog', 'todo', 'in_progress', 'review', 'done', 'blocked']),
      );
    }
  }
});

test('full mocked run validates against Track 1 blueprint, stamps ESS ownership, links all 3 Golden Threads + RLS Canary, strips member role, and is strictly idempotent on re-run', async () => {
  const blueprintMap = loadTrack1BlueprintSchemas();
  const { state, mockFetch } = createMockEnterpriseServer({ blueprintMap });
  const fixedNow = new Date('2026-11-15T08:00:00.000Z');

  const opts = {
    origin: 'http://127.0.0.1:13000',
    scale: 'medium',
    adminEmail: 'admin@nocobase.com',
    adminPassword: 'admin-secret-value',
    demoPassword: 'CuuLong@2026!',
    concurrency: 4,
    now: fixedNow,
  };

  // ── Run 1 ──
  const run1 = await runCuuLongEnterpriseSeed(opts, mockFetch);
  assert.equal(run1.result, 'PASS');
  assert.equal(state.rootAdminMutated, false, 'Root admin@nocobase.com must NEVER be altered');

  // Verify every demo user holds ONLY its exact ldx_* role (NOT 'member') and has default=true
  const demoUsers = state.users.filter((u) => u.id !== 1);
  assert.equal(demoUsers.length, 38);
  for (const u of demoUsers) {
    assert.equal(u.roles.length, 1, `User ${u.email} must hold exactly 1 role, got ${JSON.stringify(u.roles)}`);
    assert.notEqual(u.roles[0].name, 'member', `User ${u.email} must NOT hold 'member' role`);
    assert.ok(ALL_18_ROLES.includes(u.roles[0].name), `User ${u.email} role ${u.roles[0].name} must be in ALL_18_ROLES`);
    assert.equal(state.rolesUsersDefaults.get(`${u.id}:${u.roles[0].name}`), true, `Default role not set for ${u.email}`);
  }

  // Verify ALL 29 flagship & M4 accounts exist
  const userEmails = new Set(demoUsers.map((u) => u.email));
  for (const expectedEmail of [
    'director.aqua@cuulong.local', 'qa.mgr.aqua@cuulong.local', 'qa.lab1.aqua@cuulong.local',
    'farm.sup1.aqua@cuulong.local', 'sourcing1.aqua@cuulong.local', 'plant1.aqua@cuulong.local',
    'ot1.aqua@cuulong.local', 'wh1.aqua@cuulong.local', 'dispatch1.aqua@cuulong.local',
    'driver1.aqua@cuulong.local', 'driver2.aqua@cuulong.local', 'sales1.aqua@cuulong.local',
    'hr1.aqua@cuulong.local', 'fin1.aqua@cuulong.local', 'audit1.aqua@cuulong.local',
    'sysadmin.aqua@cuulong.local', 'director.agro@cuulong.local', 'qa.mgr.agro@cuulong.local',
    'sales1.agro@cuulong.local', 'driver1.agro@cuulong.local', 'fin1.agro@cuulong.local',
    'audit1.agro@cuulong.local',
    'it.aqua@cuulong.local', 'office.aqua@cuulong.local', 'it.agro@cuulong.local',
    'legal.aqua@cuulong.local', 'legal.agro@cuulong.local', 'pmo.aqua@cuulong.local', 'pmo.agro@cuulong.local',
  ]) {
    assert.ok(userEmails.has(expectedEmail), `Missing flagship account: ${expectedEmail}`);
  }

  const byCol = (name) => state.collections.get(name) || [];
  const emps = byCol('latticeEmployees');
  const empById = new Map(emps.map((e) => [e.id, e]));
  const empByEmail = new Map(emps.map((e) => [e.email, e]));

  // ── Verify ESS Ownership Safeguard across ALL 9 ESS collections & ALL staff ──
  for (const essCol of ESS_COLLECTIONS) {
    const rows = byCol(essCol);
    assert.ok(rows.length >= 38, `${essCol}: expected rows for all 38 staff, got ${rows.length}`);
    for (const row of rows) {
      const ownerEmp = empById.get(row.requesterId);
      assert.ok(ownerEmp, `${essCol}#${row.id}: requesterId ${row.requesterId} must match a latticeEmployees row`);
      assert.ok(row.assigneeId != null && empById.has(row.assigneeId), `${essCol}#${row.id}: assigneeId must match an employee`);
      assert.equal(
        Number(row.createdById),
        Number(ownerEmp.userId),
        `${essCol}#${row.id}: createdById (${row.createdById}) MUST equal employee.userId (${ownerEmp.userId})`,
      );
    }
  }

  // Verify driver1 vs driver2 ESS isolation (Thread 3)
  const drv1 = empByEmail.get('driver1.aqua@cuulong.local');
  const drv2 = empByEmail.get('driver2.aqua@cuulong.local');
  const payslips = byCol('latticeCustomPayslips');
  for (const code of ['PAY-2026-09-DRV01', 'PAY-2026-10-DRV01', 'PAY-2026-11-DRV01']) {
    const row = payslips.find((p) => p.payslipCode === code && p.organizationId === 'cuulong-aqua');
    assert.ok(row, `Missing Thread 3 payslip ${code}`);
    assert.equal(row.requesterId, drv1.id);
    assert.equal(row.createdById, drv1.userId);
    assert.notEqual(row.assigneeId, drv2.id);
  }
  const drv2Pay = payslips.find((p) => p.payslipCode === 'PAY-2026-11-DRV02' && p.organizationId === 'cuulong-aqua');
  assert.ok(drv2Pay, 'Missing colleague payslip PAY-2026-11-DRV02');
  assert.equal(drv2Pay.requesterId, drv2.id);
  assert.equal(drv2Pay.createdById, drv2.userId);
  assert.notEqual(drv2Pay.assigneeId, drv1.id);

  const drv1Leave = byCol('latticeCustomLeaveRequests').find((l) => l.leaveCode === 'LEV-2026-DRV01-01');
  assert.equal(drv1Leave?.status, 'submitted');
  const drv1Hse = byCol('latticeCustomTrainingHse').find((h) => h.certCode === 'HSE-DRV01-FC-2026');
  assert.equal(drv1Hse?.daysUntilExpiry, 18);
  assert.equal(drv1Hse?.status, 'expiring_soon');
  assert.equal(drv1Hse?.expiryDate, '2026-12-03');
  const drv1HseAlert = byCol('latticeNotifications').find(
    (n) => n.recipientUserId === drv1.userId && n.dedupKey === 'cl-hse-expiry-HSE-DRV01-FC-2026',
  );
  assert.ok(drv1HseAlert, 'Missing unread HSE expiry notification for driver1.aqua');
  assert.ok(byCol('latticeCustomWorkerSupport').some((w) => w.ticketCode === 'SUPP-2026-DRV01-01' && w.supportType === 'cold_ppe_minus18'));
  assert.ok(byCol('latticeCustomPersonalTrackers').some((t) => t.trackerCode === 'TRK-2026-DRV01-01'));

  // Active Director Delegation (Thread 3)
  const dirAqua = empByEmail.get('director.aqua@cuulong.local');
  const qaMgrAqua = empByEmail.get('qa.mgr.aqua@cuulong.local');
  const aquaDelegation = state.delegations.find((d) => d.organizationId === 'cuulong-aqua' && d.status === 'active');
  assert.ok(aquaDelegation, 'Missing active Director delegation in cuulong-aqua');
  assert.equal(aquaDelegation.delegatorUserId, dirAqua.userId);
  assert.equal(aquaDelegation.delegateUserId, qaMgrAqua.userId);
  assert.equal(aquaDelegation.roleName, 'ldx_director');
  assert.equal(aquaDelegation.scopeCollection, 'latticeCustomPartnerClaims');

  // ── Verify Thread 1 (Green Farm->Port->Cash->PKI) FK Linkage ──
  const farm1 = byCol('latticeCustomFarmSources').find((f) => f.code === 'FARM-ST-01' && f.organizationId === 'cuulong-aqua');
  const sup1 = byCol('latticeCustomSuppliers').find((s) => s.code === 'SUP-HTX-MYXUYEN-01' && s.organizationId === 'cuulong-aqua');
  const sku1 = byCol('latticeCustomProductCatalog').find((s) => s.skuCode === 'SKU-AQ-VANNAMEI-3140' && s.organizationId === 'cuulong-aqua');
  const buy1 = byCol('latticeCustomBuyers').find((b) => b.code === 'BUY-EU-HAMBURG-01' && b.organizationId === 'cuulong-aqua');
  const hb1 = byCol('latticeCustomHarvestBatches').find((h) => h.batchCode === 'HB-AQ-2026-001');
  const prodRun1 = byCol('latticeCustomProductionRuns').find((r) => r.runCode === 'IQF-AQ-2026-001');
  const lab1 = byCol('latticeCustomLabInspections').find((l) => l.inspectionCode === 'LAB-HACCP-2026-001');
  const lot1 = state.lots.find((l) => l.lotCode === 'LOT-CL-AQ-001' && l.organizationId === 'cuulong-aqua');
  const exp1 = byCol('latticeCustomExportContracts').find((c) => c.contractCode === 'EXP-CL-2026-001');
  const ord1 = byCol('latticeOrders').find((o) => o.code === 'ORD-CL-2026-001');
  const cust1 = byCol('latticeCustomCustomsDocs').find((c) => c.docCode === 'CUST-CL-2026-001');
  const inv1 = byCol('latticeCustomInvoices').find((i) => i.invoiceCode === 'INV-AR-2026-001');

  assert.ok(farm1 && sup1 && sku1 && buy1 && hb1 && prodRun1 && lab1 && lot1 && exp1 && ord1 && cust1 && inv1, 'Missing Thread 1 records');
  assert.equal(hb1.farmSourceId, farm1.id);
  assert.equal(hb1.supplierId, sup1.id);
  assert.equal(hb1.skuId, sku1.id);
  assert.equal(prodRun1.harvestBatchId, hb1.id);
  assert.equal(prodRun1.skuId, sku1.id);
  assert.equal(lab1.harvestBatchId, hb1.id);
  assert.equal(lab1.productionRunId, prodRun1.id);
  assert.equal(lab1.result, 'pass');
  assert.equal(lot1.sku, sku1.skuCode);
  assert.equal(exp1.buyerId, buy1.id);
  assert.equal(exp1.skuId, sku1.id);
  assert.ok(exp1.unitCost > 0 && exp1.grossMargin > 0);
  assert.equal(cust1.exportContractId, exp1.id);
  assert.equal(cust1.orderId, ord1.id);
  assert.ok(cust1.pkiMerkleHash.startsWith('ed25519_merkle_'), 'Thread 1 customs doc must carry live PKI ledger hash');
  assert.equal(inv1.exportContractId, exp1.id);
  assert.ok(state.epods.some((e) => e.orderCode === 'ORD-CL-2026-001'));
  assert.ok(state.chatter.some((c) => c.targetRecordId === ord1.id && c.body.includes('@qa.mgr.aqua')));

  // ── Verify Thread 2 (Red Excursion -> Quarantine -> CAPA -> CMMS -> Claim M-of-N -> AI HITL) ──
  const ch2 = byCol('latticeAssets').find((a) => a.code === 'CHILLER-CT-IQF-02' && a.organizationId === 'cuulong-aqua');
  const ch2Urn = `urn:ngsi-ld:Asset:cuulong-aqua:native:${ch2.id}`;
  const ch2Pts = state.telemetry.get(ch2Urn) || [];
  assert.deepEqual(ch2Pts.slice(-6).map((p) => p.value), [-18.4, -18.2, -17.9, -15.1, -11.6, -9.2]);

  const inc1 = byCol('latticeIncidentCases').find((i) => i.code === 'INC-CL-2026-001');
  const lotHold = state.lots.find((l) => l.lotCode === 'LOT-CL-AQ-HOLD-01');
  const capa1 = byCol('latticeCustomQaDeviations').find((c) => c.capaCode === 'CAPA-CL-2026-001');
  const wo1 = byCol('latticeCustomWorkOrders').find((w) => w.workOrderCode === 'WO-CL-2026-001');
  const clm1 = byCol('latticeCustomPartnerClaims').find((c) => c.claimCode === 'CLM-CL-2026-001');
  const sop1 = byCol('latticeParaDocuments').find((d) => d.code === 'SOP-HACCP-COLD-EXCURSION-01');
  const prop1 = byCol('latticeAgentProposals').find((p) => p.eventId === 'PROP-CL-INC-2026-001');

  assert.equal(inc1?.assetId, ch2.id);
  assert.equal(lotHold?.status, 'hold_mkt');
  assert.equal(capa1?.incidentCaseId, inc1.id);
  assert.equal(capa1?.lotCode, 'LOT-CL-AQ-HOLD-01');
  assert.equal(wo1?.assetId, ch2.id);
  assert.equal(clm1?.sourceRecordId, inc1.id);
  assert.equal(clm1?.lotCode, 'LOT-CL-AQ-HOLD-01');
  assert.ok(sop1, 'Missing P.A.R.A. SOP SOP-HACCP-COLD-EXCURSION-01');
  assert.ok(state.reindexedOrgs.includes('cuulong-aqua') && state.reindexedOrgs.includes('cuulong-agro'));
  assert.equal(prop1?.state, 'proposed');
  assert.equal(prop1?.targetRecordId, inc1.id);
  assert.ok(prop1.recommendation.includes('SOP-HACCP-COLD-EXCURSION-01'));

  const claimPolicy = state.approvalsPolicies.find((p) => p.organizationId === 'cuulong-aqua' && p.targetCollection === 'latticeCustomPartnerClaims');
  assert.equal(claimPolicy?.stagesJson?.[0]?.requiredApprovals, 2);
  assert.ok(state.approvalsInbox.some((a) => a.targetCollection === 'latticeCustomPartnerClaims' && a.targetRecordId === clm1.id && a.status === 'pending'));

  // ── Verify RLS Canary in cuulong-agro ──
  assert.ok(byCol('latticeCustomFarmSources').some((f) => f.code === 'FARM-TG-01' && f.organizationId === 'cuulong-agro'));
  assert.ok(byCol('latticeCustomProductCatalog').some((s) => s.skuCode === 'SKU-AG-DURIAN-RI6-IQF' && s.organizationId === 'cuulong-agro'));
  assert.ok(byCol('latticeCustomHarvestBatches').some((h) => h.batchCode === 'HB-AG-2026-001' && h.organizationId === 'cuulong-agro'));
  assert.ok(byCol('latticeCustomExportContracts').some((c) => c.contractCode === 'EXP-AG-2026-001' && c.organizationId === 'cuulong-agro'));
  assert.ok(payslips.some((p) => p.payslipCode === 'PAY-2026-11-AGDRV01' && p.organizationId === 'cuulong-agro'));

  // Verify resolved incident cases carry bounded resolutionNote (NATIVE_INCIDENT_NOTE_INVALID guard)
  const resolvedIncidents = byCol('latticeIncidentCases').filter((i) => i.status === 'resolved');
  assert.ok(resolvedIncidents.length > 0, 'Expected resolved incident cases in seed data');
  for (const rInc of resolvedIncidents) {
    assert.ok(
      typeof rInc.resolutionNote === 'string' && rInc.resolutionNote.trim().length > 0 && rInc.resolutionNote.trim().length <= 255,
      `Resolved incident ${rInc.code} must carry non-empty resolutionNote <= 255 chars`,
    );
  }

  // ── Snapshot Counts Before Run 2 ──
  const snapshotCounts = () => ({
    users: state.users.length,
    lots: state.lots.length,
    orderLines: state.orderLines.length,
    epods: state.epods.length,
    ledgerEntries: state.ledgerEntries.length,
    chatter: state.chatter.length,
    approvalsPolicies: state.approvalsPolicies.length,
    approvalsInbox: state.approvalsInbox.length,
    delegations: state.delegations.length,
    telemetryTotal: [...state.telemetry.values()].reduce((s, arr) => s + arr.length, 0),
    collections: Object.fromEntries([...state.collections.entries()].map(([k, v]) => [k, v.length])),
  });
  const beforeRun2 = snapshotCounts();

  // ── Run 2 (Strict Idempotency Check: 0 duplicates!) ──
  const run2 = await runCuuLongEnterpriseSeed(opts, mockFetch);
  assert.equal(run2.result, 'PASS');
  const afterRun2 = snapshotCounts();
  assert.deepEqual(afterRun2, beforeRun2, 'Re-running seeder MUST create 0 duplicates across every table and API');
  assert.equal(run2.tenants['cuulong-aqua'].telemetry.ingested, 0);
  assert.equal(run2.tenants['cuulong-agro'].telemetry.ingested, 0);
  assert.equal(run2.tenants['cuulong-aqua'].staff.usersCreated, 0);
  assert.equal(run2.tenants['cuulong-aqua'].stockLots.created, 0);
  assert.equal(run2.tenants['cuulong-aqua'].epods.created, 0);
  assert.equal(run2.tenants['cuulong-aqua'].liveState.chatterPosted, 0);
  assert.equal(run2.tenants['cuulong-aqua'].liveState.notificationsCreated, 0);
  assert.equal(run2.tenants['cuulong-aqua'].liveState.proposalsCreated, 0);
});

test('dry-run mode makes zero network calls, writes cheat-sheet with all 15 roles and zero secrets, and repo files stay clean', async () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'cuulong-seed-test-'));
  const cheatSheetPath = join(tempDir, 'cheat-sheet.md');
  let fetchCalled = 0;
  try {
    const res = await runCuuLongEnterpriseSeed(
      {
        origin: 'http://127.0.0.1:13000',
        scale: 'full',
        adminEmail: 'admin@nocobase.com',
        adminPassword: 'SUPER_SECRET_ADMIN_PW_DO_NOT_LEAK',
        demoPassword: 'DEMO_SECRET_PW_DO_NOT_LEAK',
        token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.fake.sig',
        cheatSheetOut: cheatSheetPath,
        dryRun: true,
      },
      async () => {
        fetchCalled += 1;
        throw new Error('fetch should never be called in --dry-run');
      },
    );
    assert.equal(fetchCalled, 0);
    assert.equal(res.result, 'DRY_RUN_PASS');

    const md = readFileSync(cheatSheetPath, 'utf8');
    assert.equal(md, res.cheatSheetMarkdown);
    for (const role of ALL_18_ROLES) {
      assert.ok(md.includes(`\`${role}\``), `Cheat-sheet missing role ${role}`);
    }
    assert.ok(md.includes('cuulong-aqua') && md.includes('cuulong-agro'));
    assert.ok(!md.includes('SUPER_SECRET_ADMIN_PW_DO_NOT_LEAK'), 'Cheat-sheet must never leak adminPassword');
    assert.ok(!md.includes('DEMO_SECRET_PW_DO_NOT_LEAK'), 'Cheat-sheet must never leak raw demoPassword');
    assert.ok(!md.includes('eyJhbGci'), 'Cheat-sheet must never leak JWTs');

    // Also verify standalone formatter never leaks secrets
    const plan = buildCuuLongEnterprisePlan({ scale: 'medium' });
    const formatted = formatDemoAccountCheatSheet(plan, { origin: 'http://127.0.0.1:13000' });
    assert.ok(formatted.includes('/p/my-hr') && formatted.includes('/p/executive'));
    assert.ok(!formatted.includes('Bearer '));
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }

  // Hygiene: zero forbidden legacy automation string in owned files
  const forbidden = ['n', '8', 'n'].join('');
  for (const filePath of [SEEDER_PATH, fileURLToPath(import.meta.url)]) {
    const src = readFileSync(filePath, 'utf8').toLowerCase();
    assert.equal(src.includes(forbidden), false, `Forbidden string found in ${filePath}`);
  }
});

test('full-scale (--scale=full) mocked run validates all 34 custom collections against blueprint with 63 accounts, valid same-org FKs, and 0 duplicates on re-run', async () => {
  const blueprintMap = loadTrack1BlueprintSchemas();
  const { state, mockFetch } = createMockEnterpriseServer({ blueprintMap });
  const fixedNow = new Date('2026-11-15T08:00:00.000Z');
  const opts = {
    origin: 'http://127.0.0.1:13000',
    scale: 'full',
    adminEmail: 'admin@nocobase.com',
    adminPassword: 'admin-secret-value',
    demoPassword: 'CuuLong@2026!',
    concurrency: 8,
    now: fixedNow,
  };

  const r1 = await runCuuLongEnterpriseSeed(opts, mockFetch);
  assert.equal(r1.result, 'PASS');
  const fullUsers = state.users.filter((u) => u.id !== 1);
  assert.equal(fullUsers.length, 63);
  for (const expectedEmail of [
    'it.aqua@cuulong.local', 'office.aqua@cuulong.local', 'it.agro@cuulong.local',
    'legal.aqua@cuulong.local', 'legal.agro@cuulong.local', 'pmo.aqua@cuulong.local', 'pmo.agro@cuulong.local',
  ]) {
    assert.ok(fullUsers.some((u) => u.email === expectedEmail), `Missing new staff account ${expectedEmail}`);
  }
  assert.equal(state.lots.length, 600);
  assert.equal((state.collections.get('latticeOrders') || []).length, 260);
  assert.equal((state.collections.get('latticeCustomInvoices') || []).length, 240);
  const totalTelemetry = [...state.telemetry.values()].reduce((s, arr) => s + arr.length, 0);
  assert.ok(totalTelemetry >= 3000, `Expected >= 3000 ingested telemetry points in full scale, got ${totalTelemetry}`);

  // Verify ALL 34 custom collections from blueprint received >= 1 validated row in BOTH orgs
  assert.equal(blueprintMap.size, 34);
  for (const colName of blueprintMap.keys()) {
    const rows = state.collections.get(colName) || [];
    assert.ok(rows.length > 0, `Custom collection ${colName} had 0 seeded rows in full scale`);
    assert.ok(rows.some((r) => r.organizationId === 'cuulong-aqua'), `${colName} missing cuulong-aqua rows`);
    assert.ok(rows.some((r) => r.organizationId === 'cuulong-agro'), `${colName} missing cuulong-agro rows`);
  }

  // Verify >= 500 records across the 11 new collections and all belongsTo FKs point to same-org records
  let new11Count = 0;
  for (const colName of NEW_11_COLLECTIONS) {
    new11Count += (state.collections.get(colName) || []).length;
  }
  assert.ok(new11Count >= 500, `Expected >= 500 rows across 11 new collections, got ${new11Count}`);

  const rowsByIdInCol = new Map();
  for (const [cName, list] of state.collections.entries()) {
    rowsByIdInCol.set(cName, new Map(list.map((row) => [Number(row.id), row])));
  }
  for (const colName of NEW_11_COLLECTIONS) {
    const schema = blueprintMap.get(colName);
    const fkFields = (schema?.fields || []).filter((f) => f.type === 'belongsTo');
    for (const row of state.collections.get(colName) || []) {
      for (const fk of fkFields) {
        const fkKey = fk.foreignKey || `${fk.name}Id`;
        const fkVal = row[fkKey];
        if (fkVal == null) continue;
        const targetRow = rowsByIdInCol.get(fk.target)?.get(Number(fkVal));
        assert.ok(targetRow, `${colName}#${row.id}.${fkKey}=${fkVal} references missing ${fk.target}`);
        assert.equal(
          targetRow.organizationId,
          row.organizationId,
          `${colName}#${row.id}.${fkKey} cross-org FK violation (${row.organizationId} -> ${targetRow.organizationId})`,
        );
      }
    }
  }

  // Re-run must produce 0 new rows anywhere
  const countsBefore = Object.fromEntries([...state.collections.entries()].map(([k, v]) => [k, v.length]));
  const r2 = await runCuuLongEnterpriseSeed(opts, mockFetch);
  assert.equal(r2.result, 'PASS');
  const countsAfter = Object.fromEntries([...state.collections.entries()].map(([k, v]) => [k, v.length]));
  assert.deepEqual(countsAfter, countsBefore);
  assert.equal(state.lots.length, 600);
  assert.equal(state.users.filter((u) => u.id !== 1).length, 63);
});

test('Security Verifier extended M4 suite validates 18x46 matrix, 46-table read-only director/auditor, ItAssets ESS, salaryBandVnd, Option 1B, anti-spoof, portals & LLM', async () => {
  assert.equal(VERIFY_ALL_18_ROLES.length, 18);
  assert.equal(CORE_12_COLLECTIONS.length, 12);
  assert.equal(VERIFY_NEW_11_COLLECTIONS.length, 11);
  assert.equal(ALL_CUSTOM_34_COLLECTIONS.length, 34);
  assert.equal(ALL_46_DOMAIN_TABLES.length, 46);

  const extMatrix = getExtendedTableSweepMatrix();
  assert.equal(extMatrix.length, 19); // root + 18 ldx_* roles
  assert.equal(extMatrix.find((m) => m.role === 'root').collections.length, 46);
  assert.equal(extMatrix.find((m) => m.role === 'ldx_driver').collections.includes('latticeIncidentCases'), false);

  const dry = await verifyCuulongSecurity({ origin: 'http://127.0.0.1:13000', dryRun: true, extended: true });
  assert.equal(dry.result, 'PASS');
  assert.equal(dry.enterprise.portals.activeExpected, 12);
  assert.equal(dry.enterprise.portals.legacyDisabledExpected, 7);
  assert.equal(dry.enterprise.portals.pagesExpected, 184);
  assert.equal(dry.enterprise.aiWorkflows.aiProfilesExpected, 15);
  assert.equal(dry.enterprise.aiWorkflows.orgRulesExpected, 18);
  assert.equal(dry.enterprise.aiWorkflows.orgApprovalsExpected, 14);
  assert.equal(dry.enterprise.aiWorkflows.publicFormsExpected, 3);

  // Live-mocked extended suite (E1..E8)
  const aiBp = JSON.parse(readFileSync(join(REPO_ROOT, 'scripts', 'fixtures', 'cuulong-ai-workflows-blueprint.json'), 'utf8'));
  const schemaBp = JSON.parse(readFileSync(BLUEPRINT_PATH, 'utf8'));
  const createExtendedMock = ({ overrideFn = null } = {}) => {
    const tokenUsers = new Map();
    let seq = 1;
    return async (url, init = {}) => {
      const u = new URL(String(url));
      const method = String(init.method || 'GET').toUpperCase();
      const hdrs = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
      const body = init.body ? JSON.parse(String(init.body)) : {};
      if (overrideFn) {
        const custom = overrideFn({ pathname: u.pathname, search: u.search, searchParams: u.searchParams, method, headers: hdrs, body });
        if (custom) return custom;
      }
      const mk = (status, data) => ({
        ok: status >= 200 && status < 300,
        status,
        text: async () => (typeof data === 'string' ? data : JSON.stringify(data)),
        json: async () => (typeof data === 'string' ? {} : data),
      });
      if (u.pathname === '/api/auth:signIn') {
        const acct = String(body.account || body.email || '').toLowerCase();
        const tok = `tok-${seq++}-${acct}`;
        tokenUsers.set(`bearer ${tok}`, acct);
        return mk(200, { data: { token: tok } });
      }
      const actor = tokenUsers.get(hdrs.authorization || '') || '';
      const role = hdrs['x-role'] || '';
      const org = hdrs['x-dx-organization'] || (actor.includes('.agro@') ? 'cuulong-agro' : 'cuulong-aqua');
      if (u.pathname === '/api/dxosAi:checkLlmHealth') return mk(200, { ok: true, llmService: 'quick-deepseek', modelName: 'deepseek-flash' });
      if (u.pathname === '/api/dxosAi:listProfiles') return mk(200, { profiles: aiBp.aiProfiles });
      if (u.pathname === '/api/dxosAi:saveProfile') return mk(403, { error: 'Forbidden' });
      if (u.pathname === '/api/dxosAi:portalAgents') {
        const pSlug = u.searchParams.get('portalSlug') || '';
        const list = aiBp.aiProfiles.filter((p) => p.enabled && p.allowedRoles.includes(role) && (p.portalBindings.includes('*') || p.portalBindings.includes(pSlug)));
        return mk(200, { employees: list });
      }
      if (u.pathname === '/api/dxos-mcp') {
        const tName = body?.params?.name;
        if (['dxos_inspect_architecture', 'dxos_extend_collection_schema'].includes(tName) && !['root', 'admin', 'ldx_admin'].includes(role)) {
          return mk(200, { jsonrpc: '2.0', id: body.id, error: { code: -32003, message: 'Forbidden' } });
        }
        if (tName === 'dxos_execute_record_action' && role === 'ldx_auditor') {
          return mk(200, { jsonrpc: '2.0', id: body.id, error: { code: -32003, message: 'Forbidden' } });
        }
        return mk(200, { jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: JSON.stringify({ items: [{ code: 'OK', organizationId: 'cuulong-aqua' }] }) }] } });
      }
      if (u.pathname === '/api/latticeCustomPayslips:export') return mk(403, { error: 'Forbidden' });
      if (u.pathname === '/api/dxosBlocks:exportReport') {
        if (role === 'ldx_hr') return mk(200, 'code,positionTitle,salaryBandVnd\nREC-AQ-2026-001,Engineer,20000000');
        return mk(403, { error: 'Forbidden' });
      }
      if (u.pathname === '/api/dxosForms:meta') return mk(200, { slug: 'ung-tuyen-cuulong', allowedFieldsJson: [{ name: 'positionTitle' }, { name: 'candidateName' }] });
      if (u.pathname === '/api/dxosForms:list') return mk(200, { items: aiBp.publicForms.map((f) => ({ ...f, active: true })) });
      if (u.pathname === '/api/latticePortals:list') {
        return mk(200, [
          ...schemaBp.portals.map((p) => ({ slug: p.slug, enabled: true, builtin: false })),
          ...schemaBp.legacyDemoPortalSlugs.map((slug) => ({ slug, enabled: false, builtin: false })),
        ]);
      }
      if (u.pathname === '/api/dxosStudio:listAutomationRules') {
        return mk(200, { items: aiBp.automations.map((a) => ({ ruleKey: a.ruleKey, active: true })) });
      }
      if (u.pathname === '/api/dxosApprovals:listPolicies') {
        return mk(200, { items: aiBp.approvalPolicies.map((p) => ({ policyKey: p.policyKey, active: true })) });
      }
      if (u.pathname === '/api/latticeCustomProjectTasks:list') {
        const appends = u.searchParams.getAll('appends[]');
        if (appends.some((a) => a.includes('.') || a === 'user')) return mk(403, { error: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' });
        const taskCode = org === 'cuulong-agro' ? 'TSK-AG-2026-001' : 'TSK-AQ-2026-001';
        return mk(200, { data: [{ id: 1, code: taskCode, organizationId: org, project: { id: 10, organizationId: org } }] });
      }
      if (u.pathname === '/api/latticeCustomProjects:list') {
        return mk(200, { data: [{ id: org === 'cuulong-agro' ? 200 : 100, code: org === 'cuulong-agro' ? 'PRJ-AG-2026-001' : 'PRJ-AQ-2026-001', organizationId: org }] });
      }
      if (u.pathname === '/api/latticeCustomProjectTasks:create') {
        if (role === 'ldx_director' || role === 'ldx_auditor') return mk(403, { error: 'Read-only' });
        if (body.requesterId === 1) return mk(403, { error: 'NATIVE_PROTECTED_FIELD' });
        if (body.project && Object.keys(body.project).length > 1) return mk(403, { error: 'NATIVE_PROTECTED_FIELD' });
        if (body.project?.id === 200) return mk(403, { error: 'NATIVE_REFERENCE_UNAVAILABLE' });
        return mk(200, { data: { id: 999, ...body, organizationId: 'cuulong-aqua' } });
      }
      if (u.pathname === '/api/latticeCustomProjectTasks:update' || u.pathname === '/api/latticeCustomProjectTasks:destroy') {
        if (role === 'ldx_director' || role === 'ldx_auditor') return mk(403, { error: 'Read-only' });
        return mk(200, { data: { id: 999 } });
      }
      if (u.pathname === '/api/latticeCustomResourceBookings:create') {
        if (role === 'ldx_director' || role === 'ldx_auditor') return mk(403, { error: 'Read-only' });
        if (body.requesterId === 1) return mk(403, { error: 'NATIVE_PROTECTED_FIELD' });
        return mk(200, { data: { id: 888 } });
      }
      if (u.pathname === '/api/latticeIncidentCases:list' && role === 'ldx_driver') return mk(403, { error: 'Forbidden' });
      if (u.pathname === '/api/latticeCustomRecruitmentOpenings:list') {
        if (['ldx_it_admin', 'ldx_pmo_lead', 'ldx_plant_ops'].includes(role)) return mk(403, { error: 'Forbidden' });
        const recCode = org === 'cuulong-agro' ? 'REC-AG-2026-001' : 'REC-AQ-2026-001';
        return mk(200, { data: [{ id: 1, code: recCode, salaryBandVnd: 22000000, organizationId: org }] });
      }
      if (u.pathname === '/api/latticeCustomItAssets:list') {
        if (role === 'ldx_driver') return mk(200, { data: [{ id: 1, code: 'ITA-CLAQDRV001-01', organizationId: 'cuulong-aqua' }] });
        return mk(200, { data: [{ id: 1, code: 'ITA-CLAQDRV001-01', organizationId: org }, { id: 2, code: 'ITA-CLAQIT001-01', organizationId: org }] });
      }
      if (u.pathname === '/api/latticeCustomPayslips:list') {
        if (role === 'ldx_it_admin') return mk(200, { data: [{ id: 1, payslipCode: 'PAY-2026-11-CLAQIT001', organizationId: 'cuulong-aqua' }] });
        if (org === 'cuulong-agro') return mk(200, { data: [{ id: 2, payslipCode: 'PAY-2026-11-AGDRV01', organizationId: 'cuulong-agro' }] });
        return mk(200, { data: [{ id: 1, payslipCode: 'PAY-2026-11-DRV01', organizationId: 'cuulong-aqua' }] });
      }
      if (u.pathname === '/api/latticeCustomInsuranceBenefits:list') {
        if (role === 'ldx_it_admin') return mk(200, { data: [{ id: 1, benefitCode: 'BEN-CLAQIT001', organizationId: 'cuulong-aqua' }] });
        return mk(200, { data: [{ id: 1, benefitCode: 'BEN-CLAQDRV001', organizationId: org }] });
      }
      if (u.pathname === '/api/latticeCustomProductCatalog:list') {
        const base = { id: 1, skuCode: 'SKU-AQ-1', organizationId: org };
        return mk(200, { data: [role === 'ldx_export_sales' ? base : { ...base, unitCost: 8.4 }] });
      }
      if (u.pathname === '/api/latticeCustomExportContracts:list') {
        const base = { id: 1, contractCode: org === 'cuulong-agro' ? 'EXP-AG-2026-001' : 'EXP-CL-2026-001', organizationId: org };
        return mk(200, { data: [role === 'ldx_export_sales' ? base : { ...base, unitCost: 8.4, grossMargin: 28 }] });
      }
      if (u.pathname === '/api/latticeCustomHarvestBatches:list') {
        return mk(200, { data: [{ id: 1, batchCode: org === 'cuulong-agro' ? 'HB-AG-2026-001' : 'HB-AQ-2026-001', organizationId: org }] });
      }
      if (u.pathname.endsWith(':create') || u.pathname.endsWith(':update') || u.pathname.endsWith(':destroy')) {
        if (role === 'ldx_director' || role === 'ldx_auditor') return mk(403, { error: 'Read-only' });
        return mk(200, { data: { id: 1 } });
      }
      if (u.pathname.endsWith(':list')) {
        return mk(200, { data: [{ id: 1, organizationId: org }] });
      }
      return mk(404, { error: `Unhandled ${method} ${u.pathname}` });
    };
  };

  const extPass = await verifyCuulongSecurity({
    origin: 'http://127.0.0.1:13000',
    extended: true,
    skipLlm: false,
    fetchImpl: createExtendedMock(),
  });
  assert.equal(extPass.result, 'PASS');
  assert.equal(extPass.enterprise.ok, true);
  assert.equal(extPass.enterprise.matrixActors, 19);
  assert.equal(extPass.enterprise.matrixFailures, 0);
  assert.ok(extPass.enterprise.checks.every((c) => c.ok));

  // Negative check: ldx_director write returning 200 MUST FAIL verifier
  const extFailRo = await verifyCuulongSecurity({
    origin: 'http://127.0.0.1:13000',
    extended: true,
    skipLlm: true,
    fetchImpl: createExtendedMock({
      overrideFn: (req) => (req.pathname === '/api/latticeCustomProjects:create' && req.headers['x-role'] === 'ldx_director'
        ? { ok: true, status: 200, text: async () => '{}', json: async () => ({}) }
        : null),
    }),
  });
  assert.equal(extFailRo.result, 'FAIL');
  assert.equal(extFailRo.enterprise.checks.find((c) => c.name === 'director_auditor_46_tables_readonly').ok, false);

  // Negative check: salaryBandVnd leak to ldx_it_admin MUST FAIL verifier
  const extFailSalary = await verifyCuulongSecurity({
    origin: 'http://127.0.0.1:13000',
    extended: true,
    skipLlm: true,
    fetchImpl: createExtendedMock({
      overrideFn: (req) => {
        if (req.pathname === '/api/latticeCustomRecruitmentOpenings:list' && req.headers['x-role'] === 'ldx_it_admin') {
          const payload = { data: [{ id: 1, salaryBandVnd: 25000000 }] };
          return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload };
        }
        return null;
      },
    }),
  });
  assert.equal(extFailSalary.result, 'FAIL');
  assert.equal(extFailSalary.enterprise.checks.find((c) => c.name === 'salary_band_vnd_redacted_across_rest_ai_export_form').ok, false);

  // Negative check: Option 1B cross-org FK injection returning 200 MUST FAIL verifier
  const extFailOpt1B = await verifyCuulongSecurity({
    origin: 'http://127.0.0.1:13000',
    extended: true,
    skipLlm: true,
    fetchImpl: createExtendedMock({
      overrideFn: (req) => {
        if (req.pathname === '/api/latticeCustomProjectTasks:create' && req.body?.project?.id === 200) {
          const payload = { data: { id: 777 } };
          return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload };
        }
        return null;
      },
    }),
  });
  assert.equal(extFailOpt1B.result, 'FAIL');
  assert.equal(extFailOpt1B.enterprise.checks.find((c) => c.name === 'option1b_single_hop_belongsto_and_antispoof').ok, false);
});
