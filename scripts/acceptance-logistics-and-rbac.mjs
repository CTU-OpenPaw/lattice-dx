/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ORG = 'native-ui-lab';
const DEMO_PASS = process.env.LATTICE_DEMO_PASSWORD ?? process.env.NATIVE_DEMO_PASSWORD ?? 'NativeLab-2026!';
const ALT_DEMO_PASS = process.env.NATIVE_DEMO_PASSWORD ?? 'NativeLab-2026!';

export function assertSafeAcceptanceOrigin(origin) {
  if (typeof origin !== 'string' || !/^http:\/\/(?:localhost|127\.0\.0\.1):13\d{3}\/?$/.test(origin)) {
    throw new Error(`Unsafe origin "${origin}": must match http://localhost:13000..13999 or http://127.0.0.1:13000..13999`);
  }
  const url = new URL(origin);
  const port = Number(url.port);
  if (port < 13000 || port > 13999) {
    throw new Error(`Unsafe acceptance port ${port}: must be between 13000 and 13999`);
  }
  return url.origin;
}

export function parseAcceptanceArgs(argv) {
  let origin = null;
  let reportPath = null;
  let organizationId = DEFAULT_ORG;
  let crewMode = 'auto';

  for (const arg of argv) {
    if (arg.startsWith('--origin=')) origin = arg.slice('--origin='.length);
    else if (arg.startsWith('--org=')) organizationId = arg.slice('--org='.length).trim();
    else if (arg.startsWith('--crew=')) crewMode = arg.slice('--crew='.length).trim().toLowerCase() || 'auto';
    else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
    else if (reportPath === null) reportPath = arg;
    else throw new Error(`Unexpected argument: ${arg}`);
  }

  if (!['auto', 'native-lab', 'latticedx'].includes(crewMode)) {
    throw new Error(`Invalid --crew mode "${crewMode}": expected auto, native-lab, or latticedx`);
  }

  if (!origin && !reportPath) {
    throw new Error('Usage: node scripts/acceptance-logistics-and-rbac.mjs <clean-install report.json> | --origin=http://localhost:13000 [--org=native-ui-lab] [--crew=auto|native-lab|latticedx]');
  }
  if (origin !== null) {
    origin = assertSafeAcceptanceOrigin(origin);
  }
  return { origin, reportPath, organizationId, crewMode };
}

function unwrapItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.rows)) return payload.rows;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
}

function pickCrewEmployee(employees, { code, roleHints = [], emailHints = [] }) {
  const byCode = employees.find((e) => e?.code === code);
  if (byCode?.id) return byCode;
  for (const hint of emailHints) {
    const byEmail = employees.find((e) => {
      const email = String(e?.email || e?.user?.email || '').toLowerCase();
      const uname = String(e?.user?.username || e?.username || '').toLowerCase();
      return email === hint || uname === hint.split('@')[0];
    });
    if (byEmail?.id) return byEmail;
  }
  for (const role of roleHints) {
    const byRole = employees.find((e) => {
      const eCode = String(e?.code || '').toLowerCase();
      const pos = String(e?.position || e?.name || '').toLowerCase();
      return eCode.includes(role) || pos.includes(role);
    });
    if (byRole?.id) return byRole;
  }
  return null;
}

export function buildLogisticsInstallParams(employees, organizationId = DEFAULT_ORG, resolvedCrew = {}) {
  const list = Array.isArray(employees) ? employees : [];
  const mgr = resolvedCrew.manager || pickCrewEmployee(list, {
    code: 'NATIVE-UI-MANAGER',
    roleHints: ['manager', 'quản lý'],
    emailHints: ['manager@latticedx.local'],
  });
  const wh = resolvedCrew.warehouse || pickCrewEmployee(list, {
    code: 'NATIVE-UI-WORKER',
    roleHints: ['warehouse', 'worker', 'thủ kho'],
    emailHints: ['warehouse@latticedx.local'],
  });
  const disp = resolvedCrew.dispatcher || pickCrewEmployee(list, {
    code: 'NATIVE-UI-DISPATCHER',
    roleHints: ['dispatcher', 'điều phối'],
    emailHints: ['dispatcher@latticedx.local'],
  });
  const drv = resolvedCrew.driver || pickCrewEmployee(list, {
    code: 'NATIVE-UI-DRIVER',
    roleHints: ['driver', 'tài xế'],
    emailHints: ['driver@latticedx.local'],
  });
  if (!mgr?.id || !wh?.id || !disp?.id || !drv?.id) {
    throw new Error('Missing one or more crew members (MANAGER/WAREHOUSE|WORKER/DISPATCHER/DRIVER)');
  }
  return {
    templateKey: 'logistics-5step',
    organizationId,
    managerEmployeeId: mgr.id,
    warehouseEmployeeId: wh.id,
    dispatcherEmployeeId: disp.id,
    driverEmployeeId: drv.id,
  };
}

export function buildOrderCreatePayload(code, organizationId = DEFAULT_ORG) {
  return {
    code,
    name: `Đơn vận chuyển E2E ${code}`,
    organizationId,
    customer: 'Trung tâm Y tế Cần Thơ',
    origin: 'Kho lạnh Cần Thơ',
    destination: 'TP. Thủ Đức',
    quantity: 120,
    category: 'cold-chain',
  };
}

export function findPendingManualTask(tasks, recordCode, titleSubstr) {
  const rows = Array.isArray(tasks) ? tasks : [];
  const matched = rows.find((t) => {
    const code = t?.execution?.context?.data?.code;
    const title = t?.node?.title || '';
    return (!recordCode || code === recordCode) && (!titleSubstr || title.includes(titleSubstr));
  });
  if (!matched) {
    throw new Error(`Missing manual task "${titleSubstr}" for record ${recordCode}`);
  }
  return matched;
}

export function assertHttpDeniedOrForeignRejected(res, forbiddenOrg) {
  if (!res.ok || res.status >= 400) return;
  const row = res.data || {};
  if (row.organizationId === forbiddenOrg || row.status === 'approved') {
    throw new Error(`Security boundary violated: accepted forbidden values (${JSON.stringify(row)})`);
  }
}

async function waitForValue(label, fn, pred, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const val = await fn();
      if (pred(val)) return val;
    } catch (e) {
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${label}${lastErr ? `: ${lastErr.message}` : ''}`);
}

export async function runLogisticsAndRbacAcceptance(callActor, { organizationId = DEFAULT_ORG } = {}) {
  const encFilter = (obj) => 'filter=' + encodeURIComponent(JSON.stringify(obj));
  const listMinePath = `workflowManualTasks:listMine?pageSize=20&sort=-id&appends[]=node&appends[]=execution&${encFilter({ status: 0 })}`;
  const okActor = async (actorRole, path, opts) => {
    const res = await callActor(actorRole, path, opts);
    assert.ok(res.ok && res.status < 300, `${actorRole} ${path.split('?')[0]} failed (${res.status}): ${JSON.stringify(res.data)}`);
    return res.data;
  };
  const hasActor = async (actorRole) => {
    const res = await callActor(actorRole, 'auth:check').catch(() => null);
    return Boolean(res && res.ok && res.data?.id);
  };

  const empListRaw = await okActor('root', `latticeEmployees:list?pageSize=100&appends[]=user&${encFilter({ organizationId, active: true })}`);
  const empList = unwrapItems(empListRaw);

  const resolveCrewByAuth = async (roleKey, fallbackCode, emailHints, roleHints) => {
    const direct = pickCrewEmployee(empList, { code: fallbackCode, emailHints, roleHints });
    if (direct?.id) return direct;
    const authRes = await callActor(roleKey, 'auth:check').catch(() => null);
    const uid = authRes?.ok ? Number(authRes?.data?.id) : null;
    if (Number.isInteger(uid) && uid > 0) {
      const byUid = empList.find((e) => Number(e?.userId) === uid || Number(e?.user?.id) === uid);
      if (byUid?.id) return byUid;
    }
    return null;
  };

  const employee = await resolveCrewByAuth('employee', 'NATIVE-UI-EMPLOYEE', ['employee@latticedx.local'], ['employee', 'nhân viên']);
  const manager = await resolveCrewByAuth('manager', 'NATIVE-UI-MANAGER', ['manager@latticedx.local'], ['manager', 'quản lý']);
  const warehouse = await resolveCrewByAuth('warehouse', 'NATIVE-UI-WORKER', ['warehouse@latticedx.local'], ['warehouse', 'worker', 'thủ kho']);
  const dispatcher = await resolveCrewByAuth('dispatcher', 'NATIVE-UI-DISPATCHER', ['dispatcher@latticedx.local'], ['dispatcher', 'điều phối']);
  const driver = await resolveCrewByAuth('driver', 'NATIVE-UI-DRIVER', ['driver@latticedx.local'], ['driver', 'tài xế']);
  const directorPresent = await hasActor('director');

  assert.ok(employee?.id && manager?.id, 'Missing employee or manager crew record in latticeEmployees');

  // Ensure both workflows exist and are active
  const logInstall = await okActor('root', 'dxosStudio:installWorkflow', {
    method: 'POST',
    values: {
      ...buildLogisticsInstallParams(empList, organizationId, { manager, warehouse, dispatcher, driver }),
      enabled: true,
    },
  });
  if (!logInstall?.enabled && logInstall?.workflowId) {
    await okActor('root', `workflows:update?filterByTk=${logInstall.workflowId}`, {
      method: 'POST',
      values: { enabled: true },
    });
  }
  const srvInstall = await okActor('root', 'dxosStudio:installWorkflow', {
    method: 'POST',
    values: {
      templateKey: 'internal-service',
      organizationId,
      reviewerEmployeeId: manager.id,
      assigneeEmployeeId: employee.id,
      enabled: true,
    },
  });
  if (!srvInstall?.enabled && srvInstall?.workflowId) {
    await okActor('root', `workflows:update?filterByTk=${srvInstall.workflowId}`, {
      method: 'POST',
      values: { enabled: true },
    });
  }

  const ts = Date.now().toString(36).slice(-6).toUpperCase();
  const orderCode = `ORD-E2E-${ts}`;
  const foreignOrderCode = `ORD-FOR-${ts}`;
  const srvCode = `SRV-E2E-${ts}`;
  const tempLotCode = `LOT-RBAC-${ts}`;
  let createdOrder = null;
  let foreignOwnerOrder = null;
  let createdTicket = null;
  let createdTempLot = null;
  const negativeRbacChecks = [];
  const contractDRbacChecks = [];

  try {
    // 1. Negative RBAC checks on Admin Studio & cross-org / status spoofing
    for (const [label, path, method, values] of [
      ['employee_denied_dxosStudio_readiness', 'dxosStudio:readiness', 'GET', undefined],
      ['employee_denied_dxosStudio_composePortals', 'dxosStudio:composePortals', 'POST', {}],
      ['employee_denied_dxosStudio_installWorkflow', 'dxosStudio:installWorkflow', 'POST', { templateKey: 'procurement', organizationId }],
    ]) {
      const r = await callActor('employee', path, { method, values });
      assert.equal(r.status, 403, `Expected 403 for ${label}, got ${r.status}`);
      negativeRbacChecks.push({ check: label, status: r.status, passed: true });
    }

    for (const [label, path, values] of [
      ['employee_denied_foreign_org_serviceTicket', 'latticeServiceTickets:create', { code: `SRV-FOR-${ts}`, name: 'Foreign test', organizationId: 'foreign-org' }],
      ['employee_denied_foreign_org_paraDoc', 'latticeParaDocuments:create', { code: `PARA-FOR-${ts}`, title: 'Foreign PARA', organizationId: 'foreign-org', paraSpace: 'resources' }],
      ['employee_denied_spoof_approved_request', 'latticeRequests:create', { code: `REQ-FOR-${ts}`, name: 'Spoof request', organizationId: 'foreign-org', status: 'approved' }],
    ]) {
      const r = await callActor('employee', path, { method: 'POST', values });
      assertHttpDeniedOrForeignRejected(r, 'foreign-org');
      negativeRbacChecks.push({ check: label, status: r.status, passed: true });
    }

    // 1b. Contract D — 7-Role RBAC Matrix (Row-level WMS ACL, Stock Mutations, AI/Ledger/Gov/Notify/ApiKeys/Delegations/SLA/PARA/Layouts/MCP/ITOT & Director RO)
    const callMcpRole = async (actorRole, endpoint, methodName, params = {}) => {
      return callActor(actorRole, endpoint, {
        method: 'POST',
        values: { jsonrpc: '2.0', id: Date.now(), method: methodName, params },
      });
    };

    // Create a manager-owned order + line to verify dxosWms:orderLines row-level scoping for employee/driver
    foreignOwnerOrder = await okActor('root', 'latticeOrders:create', {
      method: 'POST',
      values: {
        ...buildOrderCreatePayload(foreignOrderCode, organizationId),
        requesterId: manager.id,
        assigneeId: manager.id,
        status: 'approved',
      },
    });
    await okActor('root', 'dxosWms:saveOrderLine', {
      method: 'POST',
      values: {
        organizationId,
        orderId: foreignOwnerOrder.id,
        orderCode: foreignOrderCode,
        lineNo: 1,
        sku: 'SKU-RBAC-CHECK',
        productName: 'Vaccine Cold-Chain RBAC Probe',
        requestedQty: 5,
      },
    });

    for (const scopedRole of ['employee', 'driver']) {
      const linesRes = await okActor(scopedRole, `dxosWms:orderLines?organizationId=${encodeURIComponent(organizationId)}&orderCode=${encodeURIComponent(foreignOrderCode)}`);
      const leaked = (linesRes?.items || []).filter((ln) => ln.orderCode === foreignOrderCode);
      assert.equal(leaked.length, 0, `Contract D leak: ${scopedRole} saw foreign orderLines for ${foreignOrderCode}`);
      contractDRbacChecks.push({ check: `${scopedRole}_orderLines_row_scoped`, passed: true });
    }
    const mgrLinesRes = await okActor('manager', `dxosWms:orderLines?organizationId=${encodeURIComponent(organizationId)}&orderCode=${encodeURIComponent(foreignOrderCode)}`);
    assert.ok((mgrLinesRes?.items || []).some((ln) => ln.orderCode === foreignOrderCode), 'manager must see org orderLines');
    contractDRbacChecks.push({ check: 'manager_orderLines_org_visible', passed: true });

    // dxosWms:lots read ACL (employee/driver denied 403; manager/warehouse/dispatcher/director allowed 200)
    for (const deniedRole of ['employee', 'driver']) {
      const lotsDeny = await callActor(deniedRole, `dxosWms:lots?organizationId=${encodeURIComponent(organizationId)}`);
      assert.equal(lotsDeny.status, 403, `Expected 403 on dxosWms:lots for ${deniedRole}, got ${lotsDeny.status}`);
      contractDRbacChecks.push({ check: `${deniedRole}_denied_dxosWms_lots`, status: lotsDeny.status, passed: true });
    }
    for (const allowedRole of ['manager', 'warehouse', 'dispatcher', ...(directorPresent ? ['director'] : [])]) {
      const lotsOk = await callActor(allowedRole, `dxosWms:lots?organizationId=${encodeURIComponent(organizationId)}`);
      assert.equal(lotsOk.status, 200, `Expected 200 on dxosWms:lots for ${allowedRole}, got ${lotsOk.status}`);
      contractDRbacChecks.push({ check: `${allowedRole}_allowed_dxosWms_lots`, status: lotsOk.status, passed: true });
    }

    // dxosWms stock mutations (receiveStock, allocateFefo, issueStock, holdLotByMkt, releaseLotByQa)
    const futureExpiry = new Date(Date.now() + 90 * 86400_000).toISOString();
    const recvRes = await okActor('warehouse', 'dxosWms:receiveStock', {
      method: 'POST',
      values: {
        organizationId,
        lotCode: tempLotCode,
        sku: 'SKU-RBAC-CHECK',
        productName: 'Vaccine Cold-Chain RBAC Probe',
        qtyOnHand: 20,
        expiryDate: futureExpiry,
        targetTempMinC: 2,
        targetTempMaxC: 8,
      },
    });
    createdTempLot = recvRes?.lot || null;
    assert.ok(createdTempLot?.id, 'warehouse must be able to receiveStock');
    contractDRbacChecks.push({ check: 'warehouse_allowed_receiveStock', passed: true });

    for (const blockedRole of ['employee', 'driver', 'dispatcher', ...(directorPresent ? ['director'] : [])]) {
      for (const [mutAction, mutPayload] of [
        ['receiveStock', { organizationId, lotCode: `${tempLotCode}-X`, sku: 'SKU-RBAC-CHECK', productName: 'Blocked', qtyOnHand: 1, expiryDate: futureExpiry }],
        ['allocateFefo', { organizationId, sku: 'SKU-RBAC-CHECK', quantity: 1 }],
        ['issueStock', { organizationId, lotCode: tempLotCode, quantity: 1 }],
        ['holdLotByMkt', { organizationId, lotCode: tempLotCode, forceHold: true, samplesC: [12.5] }],
        ['releaseLotByQa', { organizationId, lotCode: tempLotCode }],
      ]) {
        const res = await callActor(blockedRole, `dxosWms:${mutAction}`, { method: 'POST', values: mutPayload });
        assert.equal(res.status, 403, `Expected 403 on dxosWms:${mutAction} for ${blockedRole}, got ${res.status}`);
      }
      contractDRbacChecks.push({ check: `${blockedRole}_denied_all_wms_stock_mutations`, passed: true });
    }

    // Hold + release by warehouse/manager to confirm positive path
    const holdRes = await okActor('warehouse', 'dxosWms:holdLotByMkt', {
      method: 'POST',
      values: { organizationId, lotCode: tempLotCode, samplesC: [11.2, 12.1], maxAllowedC: 8, reason: 'RBAC E2E test hold' },
    });
    assert.equal(holdRes.held, true);
    const relRes = await okActor('manager', 'dxosWms:releaseLotByQa', {
      method: 'POST',
      values: { organizationId, lotCode: tempLotCode, releaseReason: 'RBAC E2E test release' },
    });
    assert.equal(relRes.released, true);
    contractDRbacChecks.push({ check: 'warehouse_hold_and_manager_release_allowed', passed: true });

    // dxosAi:checkLlmHealth?verifyCompletion=true — Admin only (403 for all non-admins)
    const rootHealth = await callActor('root', 'dxosAi:checkLlmHealth?verifyCompletion=true');
    assert.notEqual(rootHealth.status, 403, 'root must not receive 403 on dxosAi:checkLlmHealth?verifyCompletion=true');
    for (const nonAdmin of ['employee', 'manager', 'warehouse', 'dispatcher', 'driver', ...(directorPresent ? ['director'] : [])]) {
      const r = await callActor(nonAdmin, 'dxosAi:checkLlmHealth?verifyCompletion=true');
      assert.equal(r.status, 403, `Expected 403 on checkLlmHealth?verifyCompletion=true for ${nonAdmin}, got ${r.status}`);
    }
    contractDRbacChecks.push({ check: 'checkLlmHealth_verifyCompletion_admin_only', passed: true });

    // dxosLedger:* read & write Matrix
    for (const readAction of ['publicKey', 'status', 'verify', 'entries', 'exportProof']) {
      for (const allowedRo of ['root', 'manager', ...(directorPresent ? ['director'] : [])]) {
        const okRes = await callActor(allowedRo, `dxosLedger:${readAction}?organizationId=${encodeURIComponent(organizationId)}`);
        assert.equal(okRes.status, 200, `Expected 200 on dxosLedger:${readAction} for ${allowedRo}, got ${okRes.status}`);
      }
      for (const deniedRole of ['employee', 'driver', 'warehouse', 'dispatcher']) {
        const denyRes = await callActor(deniedRole, `dxosLedger:${readAction}?organizationId=${encodeURIComponent(organizationId)}`);
        assert.equal(denyRes.status, 403, `Expected 403 on dxosLedger:${readAction} for ${deniedRole}, got ${denyRes.status}`);
      }
    }
    for (const nonAdmin of ['employee', 'driver', 'warehouse', 'dispatcher', 'manager', ...(directorPresent ? ['director'] : [])]) {
      const rotDeny = await callActor(nonAdmin, 'dxosLedger:rotateKey', { method: 'POST', values: { organizationId } });
      assert.equal(rotDeny.status, 403, `Expected 403 on dxosLedger:rotateKey for ${nonAdmin}, got ${rotDeny.status}`);
    }
    if (directorPresent) {
      const dirSignDeny = await callActor('director', 'dxosLedger:signDocument', {
        method: 'POST',
        values: { organizationId, targetCollection: 'latticeOrders', targetRecordId: foreignOwnerOrder.id },
      });
      assert.equal(dirSignDeny.status, 403, `Expected 403 on dxosLedger:signDocument for director, got ${dirSignDeny.status}`);
    }
    contractDRbacChecks.push({ check: 'dxosLedger_rbac_matrix', passed: true });

    // dxosDataGov:tierSummary, latticeSla:policies, latticePara:indexHealth (root/director/manager allow; operational roles 403)
    for (const ep of [
      `dxosDataGov:tierSummary?organizationId=${encodeURIComponent(organizationId)}`,
      `latticeSla:policies?organizationId=${encodeURIComponent(organizationId)}`,
      `latticePara:indexHealth?organizationId=${encodeURIComponent(organizationId)}`,
    ]) {
      for (const allowRole of ['root', 'manager', ...(directorPresent ? ['director'] : [])]) {
        const r = await callActor(allowRole, ep);
        assert.equal(r.status, 200, `Expected 200 on ${ep.split('?')[0]} for ${allowRole}, got ${r.status}`);
      }
      for (const denyRole of ['employee', 'driver', 'warehouse', 'dispatcher']) {
        const r = await callActor(denyRole, ep);
        assert.equal(r.status, 403, `Expected 403 on ${ep.split('?')[0]} for ${denyRole}, got ${r.status}`);
      }
    }
    contractDRbacChecks.push({ check: 'dataGov_sla_para_health_rbac_matrix', passed: true });

    // dxosNotify:channels (admin/operator only; non-operator roles 403)
    const rootNotify = await callActor('root', `dxosNotify:channels?organizationId=${encodeURIComponent(organizationId)}`);
    assert.equal(rootNotify.status, 200);
    for (const denyRole of ['employee', 'driver', 'warehouse', 'dispatcher', 'manager', ...(directorPresent ? ['director'] : [])]) {
      const r = await callActor(denyRole, `dxosNotify:channels?organizationId=${encodeURIComponent(organizationId)}`);
      assert.equal(r.status, 403, `Expected 403 on dxosNotify:channels for ${denyRole}, got ${r.status}`);
    }
    contractDRbacChecks.push({ check: 'dxosNotify_channels_rbac_matrix', passed: true });

    // dxosApiKeys:issue (admin only; all non-admin roles 403)
    for (const denyRole of ['employee', 'driver', 'warehouse', 'dispatcher', 'manager', ...(directorPresent ? ['director'] : [])]) {
      const r = await callActor(denyRole, 'dxosApiKeys:issue', {
        method: 'POST',
        values: { organizationId, name: `BlockedKey-${denyRole}`, scopes: ['read'], roleName: `ldx_${denyRole}` },
      });
      assert.equal(r.status, 403, `Expected 403 on dxosApiKeys:issue for ${denyRole}, got ${r.status}`);
    }
    contractDRbacChecks.push({ check: 'dxosApiKeys_issue_admin_only', passed: true });

    // dxosDelegations:create (blocked for director, employee, driver, warehouse, dispatcher; manager cannot escalate ldx_admin)
    for (const denyRole of ['employee', 'driver', 'warehouse', 'dispatcher', ...(directorPresent ? ['director'] : [])]) {
      const r = await callActor(denyRole, 'dxosDelegations:create', {
        method: 'POST',
        values: {
          organizationId,
          delegateUserId: denyRole === 'employee' ? Number(manager.userId || 1) : Number(employee.userId || 2),
          roleName: 'ldx_employee',
          startsAt: new Date(Date.now() - 60_000).toISOString(),
          endsAt: new Date(Date.now() + 3600_000).toISOString(),
        },
      });
      assert.equal(r.status, 403, `Expected 403 on dxosDelegations:create for ${denyRole}, got ${r.status}`);
    }
    const mgrEscalation = await callActor('manager', 'dxosDelegations:create', {
      method: 'POST',
      values: {
        organizationId,
        delegateUserId: Number(employee.userId || 2),
        roleName: 'ldx_admin',
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        endsAt: new Date(Date.now() + 3600_000).toISOString(),
      },
    });
    assert.equal(mgrEscalation.status, 403, `Manager must not delegate ldx_admin (got ${mgrEscalation.status})`);
    contractDRbacChecks.push({ check: 'dxosDelegations_create_rbac_matrix', passed: true });

    // uiLayouts:listAccessible role-filtered & org-filtered
    const rootLayouts = await okActor('root', 'uiLayouts:listAccessible?pageSize=200');
    const empLayouts = await okActor('employee', 'uiLayouts:listAccessible?pageSize=200');
    const empLayoutList = unwrapItems(empLayouts);
    const rootLayoutList = unwrapItems(rootLayouts);
    assert.equal(
      empLayoutList.some((l) => l?.uid === 'admin-layout-model'),
      false,
      'uiLayouts:listAccessible must not expose admin-layout-model to employee',
    );
    assert.ok(
      empLayoutList.length <= rootLayoutList.length,
      'employee uiLayouts:listAccessible must be role-filtered subset',
    );
    contractDRbacChecks.push({ check: 'uiLayouts_listAccessible_role_filtered', passed: true });

    // mcp-gateway resources/list (alarms/active included for manager/warehouse/dispatcher/director, omitted for employee/driver)
    for (const alarmRole of ['root', 'manager', 'warehouse', 'dispatcher', ...(directorPresent ? ['director'] : [])]) {
      const mcpRes = await callMcpRole(alarmRole, 'dxos-mcp', 'resources/list', {});
      assert.equal(mcpRes.status, 200);
      const uris = (mcpRes.data?.result?.resources || mcpRes.data?.resources || []).map((r) => r.uri);
      assert.ok(
        uris.some((u) => String(u).includes('/alarms/active')),
        `Expected alarms/active resource for ${alarmRole}, got ${JSON.stringify(uris)}`,
      );
    }
    for (const noAlarmRole of ['employee', 'driver']) {
      const mcpRes = await callMcpRole(noAlarmRole, 'dxos-mcp', 'resources/list', {});
      assert.equal(mcpRes.status, 200);
      const uris = (mcpRes.data?.result?.resources || mcpRes.data?.resources || []).map((r) => r.uri);
      assert.equal(
        uris.some((u) => String(u).includes('/alarms/active')),
        false,
        `Contract D leak: ${noAlarmRole} must not see alarms/active in resources/list`,
      );
    }
    contractDRbacChecks.push({ check: 'mcp_resources_list_alarms_active_rbac', passed: true });

    // get_live_ngsi_telemetry RBAC (allowed for root/manager/dispatcher/director; allowed for employee/driver only when latticeAssets:view is granted and org-scoped; dispatch_itot_webhook_or_sync always denied for employee/driver/director)
    for (const allowItot of ['root', 'manager', 'dispatcher', ...(directorPresent ? ['director'] : [])]) {
      const itotRes = await callMcpRole(allowItot, 'dxos-mcp/it-ot', 'tools/call', {
        name: 'get_live_ngsi_telemetry',
        arguments: {},
      });
      assert.equal(itotRes.status, 200);
      const rpcRes = itotRes.data?.result || itotRes.data;
      assert.ok(!itotRes.data?.error && rpcRes?.isError !== true, `Expected get_live_ngsi_telemetry allowed for ${allowItot}, got ${JSON.stringify(itotRes.data)}`);
    }
    for (const nonItotRole of ['employee', 'driver']) {
      const telRes = await callMcpRole(nonItotRole, 'dxos-mcp/it-ot', 'tools/call', {
        name: 'get_live_ngsi_telemetry',
        arguments: {},
      });
      const telDenied = telRes.status === 403 || Boolean(telRes.data?.error) || telRes.data?.result?.isError === true;
      if (!telDenied) {
        const txt = String(telRes.data?.result?.content?.[0]?.text || '{}');
        const parsed = JSON.parse(txt);
        assert.equal(parsed.organizationId, organizationId, `Telemetry leaked cross-org for ${nonItotRole}`);
      }
    }
    for (const denyDispatchRole of ['employee', 'driver', ...(directorPresent ? ['director'] : [])]) {
      const dispatchRes = await callMcpRole(denyDispatchRole, 'dxos-mcp/it-ot', 'tools/call', {
        name: 'dispatch_itot_webhook_or_sync',
        arguments: { mode: 'requeue_outbox', reason: 'Contract D RBAC probe' },
      });
      const dispatchDenied = dispatchRes.status === 403 || dispatchRes.data?.error?.code === -32003;
      assert.ok(
        dispatchDenied,
        `Expected 403 or JSON-RPC -32003 on dispatch_itot_webhook_or_sync for ${denyDispatchRole}, got HTTP ${dispatchRes.status}: ${JSON.stringify(dispatchRes.data)}`,
      );
    }
    contractDRbacChecks.push({ check: 'get_live_ngsi_telemetry_and_dispatch_rbac', passed: true });

    // ldx_director Executive Read-Only coherence & employee denied epodCapture
    const empEpodDeny = await callActor('employee', 'dxosWms:epodCapture', {
      method: 'POST',
      values: { organizationId, orderId: foreignOwnerOrder.id, recipientName: 'Blocked', deliveredQty: 1, gpsLat: 10.0, gpsLng: 105.7, signatureDataUrl: 'data:image/png;base64,iVBORw0KGgo=' },
    });
    assert.equal(empEpodDeny.status, 403, `Expected 403 on dxosWms:epodCapture for employee, got ${empEpodDeny.status}`);
    contractDRbacChecks.push({ check: 'employee_denied_epodCapture', status: empEpodDeny.status, passed: true });

    if (directorPresent) {
      for (const [label, path, values] of [
        ['director_denied_order_create', 'latticeOrders:create', buildOrderCreatePayload(`ORD-DIR-${ts}`, organizationId)],
        ['director_denied_ticket_create', 'latticeServiceTickets:create', { code: `SRV-DIR-${ts}`, name: 'Director blocked', organizationId, serviceType: 'it_support' }],
        ['director_denied_epod_capture', 'dxosWms:epodCapture', { organizationId, orderId: foreignOwnerOrder.id, recipientName: 'Blocked', deliveredQty: 1, gpsLat: 10.0, gpsLng: 105.7, signatureDataUrl: 'data:image/png;base64,iVBORw0KGgo=' }],
      ]) {
        const r = await callActor('director', path, { method: 'POST', values });
        assert.equal(r.status, 403, `Expected 403 for ${label}, got ${r.status}`);
      }
      contractDRbacChecks.push({ check: 'ldx_director_executive_read_only_coherent', passed: true });
    }

    // 2. 5-Stage Cross-Department Logistics Workflow (Employee -> Manager -> Warehouse -> Dispatcher -> Driver)
    createdOrder = await okActor('employee', 'latticeOrders:create', {
      method: 'POST',
      values: buildOrderCreatePayload(orderCode, organizationId),
    });
    await okActor('root', 'dxosWms:saveOrderLine', {
      method: 'POST',
      values: {
        organizationId,
        orderId: createdOrder.id,
        orderCode,
        lineNo: 1,
        sku: 'SKU-RBAC-OWN',
        productName: 'Own Order Line Probe',
        requestedQty: 3,
      },
    });
    const empOwnLines = await okActor('employee', `dxosWms:orderLines?organizationId=${encodeURIComponent(organizationId)}&orderCode=${encodeURIComponent(orderCode)}`);
    assert.ok((empOwnLines?.items || []).some((ln) => ln.orderCode === orderCode), 'employee must see own orderLines');
    contractDRbacChecks.push({ check: 'employee_sees_own_orderLines', passed: true });

    const mgrTask = await waitForValue(
      'logistics stage 2 manager review task',
      async () => findPendingManualTask(await okActor('manager', listMinePath), orderCode, 'Quản lý duyệt'),
      Boolean,
    );

    // Negative check: employee cannot hijack/submit manager's manual task!
    const hijackRes = await callActor('employee', `workflowManualTasks:submit?filterByTk=${mgrTask.id}`, {
      method: 'POST',
      values: { result: { review: {}, _: 'approve' } },
    });
    assert.ok(!hijackRes.ok && hijackRes.status >= 400, `Employee must not submit manager task (got ${hijackRes.status})`);
    negativeRbacChecks.push({ check: 'employee_cannot_submit_manager_manual_task', status: hijackRes.status, passed: true });

    const submitTask = async (actorRole, task, form, action, values = {}) => {
      const r = await callActor(actorRole, `workflowManualTasks:submit?filterByTk=${task.id}`, {
        method: 'POST',
        values: { result: { [form]: values, _: action } },
      });
      assert.ok(r.status < 300, `${actorRole} manual submit (${form}/${action}) failed (${r.status}): ${JSON.stringify(r.data)}`);
    };

    await submitTask('manager', mgrTask, 'review', 'approve');

    const whTask = await waitForValue(
      'logistics stage 3 warehouse task',
      async () => findPendingManualTask(await okActor('warehouse', listMinePath), orderCode, 'Kho chuẩn bị'),
      Boolean,
    );
    await submitTask('warehouse', whTask, 'prepareWarehouse', 'prepared');

    const dispTask = await waitForValue(
      'logistics stage 4 dispatcher task',
      async () => findPendingManualTask(await okActor('dispatcher', listMinePath), orderCode, 'Điều phối'),
      Boolean,
    );
    await submitTask('dispatcher', dispTask, 'dispatchOrder', 'dispatched', { vehicleNote: '65C-999.99 / Tuyến CT-HCM' });

    const drvTask = await waitForValue(
      'logistics stage 5 driver task',
      async () => findPendingManualTask(await okActor('driver', listMinePath), orderCode, 'Tài xế'),
      Boolean,
    );
    await submitTask('driver', drvTask, 'driverDeliver', 'delivered', { deliveryNote: 'Đã giao nguyên seal E2E OK' });

    const finalOrder = await waitForValue(
      'logistics order final completed status',
      async () => {
        const list = await okActor('root', `latticeOrders:list?${encFilter({ code: orderCode })}`);
        return Array.isArray(list) ? list[0] : null;
      },
      (row) => row?.status === 'completed',
    );

    // 3. 2nd Domain End-to-End: internal-service (latticeServiceTickets)
    createdTicket = await okActor('employee', 'latticeServiceTickets:create', {
      method: 'POST',
      values: {
        code: srvCode,
        name: `Yêu cầu dịch vụ IT E2E ${srvCode}`,
        organizationId,
        serviceType: 'it_support',
        priority: 'medium',
        description: 'Kiểm chứng domain thứ 2 trên cùng nền tảng NocoBase + DX-OS.',
      },
    });

    const srvReview = await waitForValue(
      'internal-service review task',
      async () => findPendingManualTask(await okActor('manager', listMinePath), srvCode, 'Duyệt'),
      Boolean,
    );
    await submitTask('manager', srvReview, 'review', 'approve');

    const srvWork = await waitForValue(
      'internal-service work task',
      async () => findPendingManualTask(await okActor('employee', listMinePath), srvCode, 'Thực hiện'),
      Boolean,
    );
    await submitTask('employee', srvWork, 'work', 'complete', { note: 'Hoàn tất cấp quyền VPN E2E OK' });

    const finalTicket = await waitForValue(
      'internal-service completed status',
      async () => {
        const list = await okActor('root', `latticeServiceTickets:list?${encFilter({ code: srvCode })}`);
        return Array.isArray(list) ? list[0] : null;
      },
      (row) => row?.status === 'completed',
    );

    return {
      result: 'PASS',
      organizationId,
      logistics5Step: {
        workflowId: logInstall.workflowId,
        orderCode,
        finalStatus: finalOrder.status,
        assigneeId: finalOrder.assigneeId,
        decisionReason: finalOrder.decisionReason,
      },
      internalServiceDomain: {
        workflowId: srvInstall.workflowId,
        ticketCode: srvCode,
        finalStatus: finalTicket.status,
        resolutionNote: finalTicket.resolutionNote,
      },
      negativeRbacChecks,
      contractDRbacChecks,
    };
  } finally {
    if (createdOrder?.id) {
      await callActor('root', `latticeOrders:destroy?filterByTk=${createdOrder.id}`, { method: 'POST' }).catch(() => {});
    }
    if (foreignOwnerOrder?.id) {
      await callActor('root', `latticeOrders:destroy?filterByTk=${foreignOwnerOrder.id}`, { method: 'POST' }).catch(() => {});
    }
    if (createdTicket?.id) {
      await callActor('root', `latticeServiceTickets:destroy?filterByTk=${createdTicket.id}`, { method: 'POST' }).catch(() => {});
    }
    if (createdTempLot?.id) {
      await callActor('root', `latticeStockLots:destroy?filterByTk=${createdTempLot.id}`, { method: 'POST' }).catch(() => {});
    }
  }
}

export async function createMultiActorCaller(origin, { crewMode = 'auto' } = {}) {
  const safeOrigin = assertSafeAcceptanceOrigin(origin);
  const tokens = {};
  const port = Number(new URL(safeOrigin).port);

  async function trySignIn(email, password) {
    const res = await fetch(new URL('/api/auth:signIn', safeOrigin), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(15000),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.data?.token) return null;
    return json.data.token;
  }

  async function signInWithCandidates(candidates) {
    for (const [email, pass] of candidates) {
      const tok = await trySignIn(email, pass);
      if (tok) return { email, token: tok };
    }
    throw new Error(`Sign-in failed for all candidate accounts: ${candidates.map(([e]) => e).join(', ')}`);
  }

  const preferLatticeLocal = crewMode === 'latticedx' || (crewMode === 'auto' && port === 13000);
  const candidatesFor = (roleKey, nativeLocalPart, latticeLocalPart) => {
    const latticeEntries = [
      [`${latticeLocalPart}@latticedx.local`, DEMO_PASS],
      ...(ALT_DEMO_PASS !== DEMO_PASS ? [[`${latticeLocalPart}@latticedx.local`, ALT_DEMO_PASS]] : []),
    ];
    const nativeEntries = nativeLocalPart
      ? [
          [`native.lab.${nativeLocalPart}@example.invalid`, DEMO_PASS],
          ...(ALT_DEMO_PASS !== DEMO_PASS ? [[`native.lab.${nativeLocalPart}@example.invalid`, ALT_DEMO_PASS]] : []),
        ]
      : [];
    if (crewMode === 'latticedx') return latticeEntries;
    if (crewMode === 'native-lab') return nativeEntries.length ? nativeEntries : latticeEntries;
    return preferLatticeLocal ? [...latticeEntries, ...nativeEntries] : [...nativeEntries, ...latticeEntries];
  };

  const rootAuth = await signInWithCandidates([
    [process.env.NOCOBASE_ADMIN_EMAIL ?? 'admin@nocobase.com', process.env.NOCOBASE_ADMIN_PASSWORD ?? 'admin123'],
  ]);
  tokens.root = rootAuth.token;

  const actorProfiles = {};
  for (const [roleKey, nativePart, latticePart, optional] of [
    ['employee', 'employee', 'employee', false],
    ['manager', 'manager', 'manager', false],
    ['worker', 'worker', 'warehouse', false],
    ['dispatcher', 'dispatcher', 'dispatcher', false],
    ['driver', 'driver', 'driver', false],
    ['director', null, 'director', true],
  ]) {
    try {
      const signed = await signInWithCandidates(candidatesFor(roleKey, nativePart, latticePart));
      tokens[roleKey] = signed.token;
      actorProfiles[roleKey] = signed.email;
    } catch (err) {
      if (!optional) throw err;
    }
  }
  tokens.warehouse = tokens.worker;

  async function callActor(actorRole, path, { method = 'GET', values } = {}) {
    const tok = tokens[actorRole];
    if (!tok) throw new Error(`Unknown actor role: ${actorRole}`);
    const cleanPath = String(path || '').replace(/^\/+/, '');
    const urlPath = cleanPath.startsWith('api/') ? `/${cleanPath}` : `/api/${cleanPath}`;
    const response = await fetch(new URL(urlPath, safeOrigin), {
      method,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${tok}`,
        ...(actorRole === 'root' ? { 'X-Role': 'root' } : {}),
      },
      ...(values !== undefined ? { body: JSON.stringify(values) } : {}),
      signal: AbortSignal.timeout(20000),
    });
    const text = await response.text();
    let payload = {};
    try { payload = text ? JSON.parse(text) : {}; } catch { payload = { raw: text }; }
    return {
      ok: response.ok,
      status: response.status,
      data: payload.data !== undefined ? payload.data : payload,
    };
  }

  callActor.actors = actorProfiles;
  return callActor;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  (async () => {
    const opts = parseAcceptanceArgs(process.argv.slice(2));
    let origin = opts.origin;
    if (opts.reportPath) {
      const report = JSON.parse(await readFile(resolve(opts.reportPath), 'utf8'));
      origin = report.origin;
    }
    const callActor = await createMultiActorCaller(origin, { crewMode: opts.crewMode });
    const result = await runLogisticsAndRbacAcceptance(callActor, { organizationId: opts.organizationId });
    console.log(JSON.stringify({ ...result, actors: callActor.actors }, null, 2));
  })().catch((err) => {
    console.error(JSON.stringify({ result: 'FAIL', error: err.message }));
    process.exitCode = 1;
  });
}
