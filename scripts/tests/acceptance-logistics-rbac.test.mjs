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
import {
  assertHttpDeniedOrForeignRejected,
  buildLogisticsInstallParams,
  buildOrderCreatePayload,
  findPendingManualTask,
  parseAcceptanceArgs,
  runLogisticsAndRbacAcceptance,
} from '../acceptance-logistics-and-rbac.mjs';

test('parseAcceptanceArgs requires valid safe lab origin', () => {
  assert.throws(() => parseAcceptanceArgs([]), /Usage:/);
  assert.throws(() => parseAcceptanceArgs(['--origin=http://localhost:12999']), /Unsafe origin/);
  assert.equal(parseAcceptanceArgs(['--origin=http://localhost:13000']).origin, 'http://localhost:13000');
  const parsed = parseAcceptanceArgs(['--origin=http://localhost:13014', '--org=native-ui-lab']);
  assert.equal(parsed.origin, 'http://localhost:13014');
  assert.equal(parsed.organizationId, 'native-ui-lab');
});

test('payload builders pick distinct 5-stage crew IDs and build order payload', () => {
  const crew = [
    { id: 10, code: 'NATIVE-UI-MANAGER' },
    { id: 11, code: 'NATIVE-UI-WORKER' },
    { id: 12, code: 'NATIVE-UI-DISPATCHER' },
    { id: 13, code: 'NATIVE-UI-DRIVER' },
    { id: 14, code: 'NATIVE-UI-EMPLOYEE' },
  ];
  const params = buildLogisticsInstallParams(crew, 'native-ui-lab');
  assert.deepEqual(params, {
    templateKey: 'logistics-5step',
    organizationId: 'native-ui-lab',
    managerEmployeeId: 10,
    warehouseEmployeeId: 11,
    dispatcherEmployeeId: 12,
    driverEmployeeId: 13,
  });

  const order = buildOrderCreatePayload('ORD-E2E-123', 'native-ui-lab');
  assert.equal(order.code, 'ORD-E2E-123');
  assert.equal(order.quantity, 120);
  assert.equal(order.organizationId, 'native-ui-lab');
  assert.equal('status' in order, false);
  assert.equal('requesterId' in order, false);
});

test('findPendingManualTask matches target record and node title cleanly', () => {
  const tasks = [
    { id: 1, node: { title: 'Bước 2 — Quản lý duyệt đơn' }, execution: { context: { data: { code: 'OTHER' } } } },
    { id: 2, node: { title: 'Bước 2 — Quản lý duyệt đơn' }, execution: { context: { data: { code: 'ORD-E2E-123' } } } },
  ];
  const found = findPendingManualTask(tasks, 'ORD-E2E-123', 'Quản lý duyệt');
  assert.equal(found.id, 2);
  assert.throws(() => findPendingManualTask(tasks, 'MISSING', 'Quản lý duyệt'), /Missing manual task/);
});

test('assertHttpDeniedOrForeignRejected enforces 403 or server rewrite without foreign org leak', () => {
  assertHttpDeniedOrForeignRejected({ ok: false, status: 403 }, 'foreign-org');
  assertHttpDeniedOrForeignRejected({ ok: true, status: 200, data: { organizationId: 'native-ui-lab', status: 'draft' } }, 'foreign-org');
  assert.throws(
    () => assertHttpDeniedOrForeignRejected({ ok: true, status: 200, data: { organizationId: 'foreign-org', status: 'approved' } }, 'foreign-org'),
    /Security boundary violated/,
  );
});

test('runLogisticsAndRbacAcceptance runs 5 stages, 2nd domain, negative checks, and cleanup via mock API', async () => {
  let step = 0;
  let nextOrderId = 77;
  let employeeOrder = null;
  const createdCodes = { orders: [], tickets: [] };
  const orderLines = [];
  let cleaned = false;

  const mockCall = async (actorRole, path, { method = 'GET', values } = {}) => {
    const [basePath, queryStr = ''] = path.split('?');
    const query = new URLSearchParams(queryStr);
    if (basePath === 'auth:check') {
      if (actorRole === 'director') return { ok: false, status: 401, data: {} };
      return { ok: true, status: 200, data: { id: 10, username: actorRole } };
    }
    if (basePath === 'latticeEmployees:list') {
      return {
        ok: true,
        status: 200,
        data: [
          { id: 1, userId: 101, code: 'NATIVE-UI-EMPLOYEE', email: 'native.lab.employee@example.invalid' },
          { id: 2, userId: 102, code: 'NATIVE-UI-MANAGER', email: 'native.lab.manager@example.invalid' },
          { id: 3, userId: 103, code: 'NATIVE-UI-WORKER', email: 'native.lab.worker@example.invalid' },
          { id: 4, userId: 104, code: 'NATIVE-UI-DISPATCHER', email: 'native.lab.dispatcher@example.invalid' },
          { id: 5, userId: 105, code: 'NATIVE-UI-DRIVER', email: 'native.lab.driver@example.invalid' },
        ],
      };
    }
    if (path === 'dxosStudio:installWorkflow') {
      if (actorRole === 'employee') return { ok: false, status: 403, data: {} };
      assert.equal(values.enabled, true, 'installWorkflow must request enabled: true');
      return {
        ok: true,
        status: 200,
        data: {
          workflowId: values.templateKey === 'logistics-5step' ? 501 : 502,
          existed: values.templateKey === 'internal-service',
          enabled: values.templateKey === 'logistics-5step',
        },
      };
    }
    if (path.startsWith('workflows:update')) {
      return { ok: true, status: 200, data: { enabled: values.enabled } };
    }
    if (path === 'dxosStudio:readiness' || path === 'dxosStudio:composePortals') {
      return { ok: false, status: 403, data: {} };
    }
    if (path === 'latticeOrders:create') {
      const rec = { id: nextOrderId++, code: values.code, status: values.status || 'draft', organizationId: 'native-ui-lab' };
      createdCodes.orders.push(rec);
      if (actorRole === 'employee') employeeOrder = rec;
      return { ok: true, status: 200, data: rec };
    }
    if (basePath === 'dxosWms:saveOrderLine') {
      const line = { id: orderLines.length + 1, ...values };
      orderLines.push(line);
      return { ok: true, status: 200, data: line };
    }
    if (basePath === 'dxosWms:orderLines') {
      const targetOrderCode = query.get('orderCode');
      const items = ['employee', 'driver'].includes(actorRole)
        ? orderLines.filter((ln) => ln.orderCode === employeeOrder?.code && (!targetOrderCode || ln.orderCode === targetOrderCode))
        : orderLines.filter((ln) => !targetOrderCode || ln.orderCode === targetOrderCode);
      return { ok: true, status: 200, data: { items } };
    }
    if (basePath === 'dxosWms:lots') {
      if (['employee', 'driver'].includes(actorRole)) return { ok: false, status: 403, data: {} };
      return { ok: true, status: 200, data: { items: [] } };
    }
    if (basePath === 'dxosWms:receiveStock') {
      if (['employee', 'driver', 'dispatcher'].includes(actorRole)) return { ok: false, status: 403, data: {} };
      return { ok: true, status: 200, data: { lot: { id: 901, lotCode: values.lotCode } } };
    }
    if (basePath === 'dxosWms:allocateFefo' || basePath === 'dxosWms:issueStock') {
      if (['employee', 'driver', 'dispatcher'].includes(actorRole)) return { ok: false, status: 403, data: {} };
      return { ok: true, status: 200, data: { ok: true } };
    }
    if (basePath === 'dxosWms:holdLotByMkt') {
      if (['employee', 'driver', 'dispatcher'].includes(actorRole)) return { ok: false, status: 403, data: {} };
      return { ok: true, status: 200, data: { held: true } };
    }
    if (basePath === 'dxosWms:releaseLotByQa') {
      if (['employee', 'driver', 'dispatcher'].includes(actorRole)) return { ok: false, status: 403, data: {} };
      return { ok: true, status: 200, data: { released: true } };
    }
    if (basePath === 'dxosWms:epodCapture') {
      if (actorRole === 'employee') return { ok: false, status: 403, data: {} };
      return { ok: true, status: 200, data: { ok: true } };
    }
    if (basePath === 'dxosAi:checkLlmHealth') {
      if (actorRole !== 'root') return { ok: false, status: 403, data: {} };
      return { ok: true, status: 200, data: { ok: true } };
    }
    if (['dxosLedger:publicKey', 'dxosLedger:status', 'dxosLedger:verify', 'dxosLedger:entries', 'dxosLedger:exportProof'].includes(basePath)) {
      if (['root', 'manager'].includes(actorRole)) return { ok: true, status: 200, data: { ok: true } };
      return { ok: false, status: 403, data: {} };
    }
    if (basePath === 'dxosLedger:rotateKey') {
      if (actorRole !== 'root') return { ok: false, status: 403, data: {} };
      return { ok: true, status: 200, data: { ok: true } };
    }
    if (['dxosDataGov:tierSummary', 'latticeSla:policies', 'latticePara:indexHealth'].includes(basePath)) {
      if (['root', 'manager'].includes(actorRole)) return { ok: true, status: 200, data: { ok: true } };
      return { ok: false, status: 403, data: {} };
    }
    if (basePath === 'dxosNotify:channels') {
      if (actorRole !== 'root') return { ok: false, status: 403, data: {} };
      return { ok: true, status: 200, data: { items: [] } };
    }
    if (basePath === 'dxosApiKeys:issue') {
      if (actorRole !== 'root') return { ok: false, status: 403, data: {} };
      return { ok: true, status: 200, data: { id: 1 } };
    }
    if (basePath === 'dxosDelegations:create') {
      if (['employee', 'driver', 'warehouse', 'dispatcher'].includes(actorRole)) return { ok: false, status: 403, data: {} };
      if (actorRole === 'manager' && values?.roleName === 'ldx_admin') return { ok: false, status: 403, data: {} };
      return { ok: true, status: 200, data: { id: 1 } };
    }
    if (basePath === 'uiLayouts:listAccessible') {
      const items = actorRole === 'employee'
        ? [{ uid: 'employee-portal' }]
        : [{ uid: 'admin-layout-model' }, { uid: 'employee-portal' }];
      return { ok: true, status: 200, data: { items } };
    }
    if (basePath === 'dxos-mcp') {
      const resources = ['root', 'manager', 'warehouse', 'dispatcher'].includes(actorRole)
        ? [{ uri: 'dxos://native-ui-lab/alarms/active' }]
        : [{ uri: 'dxos://native-ui-lab/orders/mine' }];
      return { ok: true, status: 200, data: { result: { resources } } };
    }
    if (basePath === 'dxos-mcp/it-ot') {
      if (values?.params?.name === 'get_live_ngsi_telemetry') {
        if (['employee', 'driver'].includes(actorRole)) {
          return { ok: false, status: 403, data: { error: { code: -32003 } } };
        }
        return {
          ok: true,
          status: 200,
          data: { result: { content: [{ text: JSON.stringify({ organizationId: 'native-ui-lab', items: [] }) }] } },
        };
      }
      if (values?.params?.name === 'dispatch_itot_webhook_or_sync') {
        if (['employee', 'driver'].includes(actorRole)) {
          return { ok: false, status: 403, data: { error: { code: -32003 } } };
        }
        return { ok: true, status: 200, data: { result: { ok: true } } };
      }
    }
    if (path === 'latticeServiceTickets:create') {
      if (values.organizationId === 'foreign-org') return { ok: false, status: 403, data: {} };
      createdCodes.tickets.push({ id: 88, code: values.code, status: 'draft', organizationId: 'native-ui-lab' });
      return { ok: true, status: 200, data: createdCodes.tickets[0] };
    }
    if (path === 'latticeRequests:create' || path === 'latticeParaDocuments:create') {
      return { ok: false, status: 403, data: {} };
    }
    if (path.startsWith('workflowManualTasks:listMine')) {
      assert.equal(path.includes('appends[]=node') && path.includes('appends[]=execution'), true, `listMine must append node and execution: ${path}`);
      step += 1;
      const stages = {
        manager: { id: 100 + step, node: { title: 'Bước 2 — Quản lý duyệt đơn' }, execution: { context: { data: { code: employeeOrder?.code } } } },
        warehouse: { id: 100 + step, node: { title: 'Bước 3 — Kho chuẩn bị hàng' }, execution: { context: { data: { code: employeeOrder?.code } } } },
        dispatcher: { id: 100 + step, node: { title: 'Bước 4 — Điều phối xe & tuyến' }, execution: { context: { data: { code: employeeOrder?.code } } } },
        driver: { id: 100 + step, node: { title: 'Bước 5 — Tài xế xác nhận giao hàng' }, execution: { context: { data: { code: employeeOrder?.code } } } },
      };
      if (actorRole === 'manager' && createdCodes.tickets.length > 0) {
        return { ok: true, status: 200, data: [{ id: 201, node: { title: 'Duyệt yêu cầu' }, execution: { context: { data: { code: createdCodes.tickets[0].code } } } }] };
      }
      if (actorRole === 'employee' && createdCodes.tickets.length > 0) {
        return { ok: true, status: 200, data: [{ id: 202, node: { title: 'Thực hiện công việc' }, execution: { context: { data: { code: createdCodes.tickets[0].code } } } }] };
      }
      return { ok: true, status: 200, data: stages[actorRole] ? [stages[actorRole]] : [] };
    }
    if (basePath === 'workflowManualTasks:submit') {
      if (actorRole === 'employee' && path.includes('filterByTk=101')) return { ok: false, status: 403, data: {} };
      return { ok: true, status: 200, data: { ok: true } };
    }
    if (path.startsWith('latticeOrders:list')) {
      return { ok: true, status: 200, data: employeeOrder ? [{ id: employeeOrder.id, code: employeeOrder.code, status: 'completed', assigneeId: 5, decisionReason: 'Delivered E2E OK' }] : [] };
    }
    if (path.startsWith('latticeServiceTickets:list')) {
      return { ok: true, status: 200, data: [{ id: 88, code: createdCodes.tickets[0].code, status: 'completed', resolutionNote: 'Resolved E2E OK' }] };
    }
    if (path.startsWith('latticeOrders:destroy') || path.startsWith('latticeServiceTickets:destroy') || path.startsWith('latticeStockLots:destroy')) {
      cleaned = true;
      return { ok: true, status: 200, data: 1 };
    }
    if (path.startsWith('executions:cancel')) {
      return { ok: true, status: 200, data: { ok: true } };
    }
    throw new Error(`Unexpected mockCall(${actorRole}, ${method} ${path})`);
  };

  const report = await runLogisticsAndRbacAcceptance(mockCall, { organizationId: 'native-ui-lab' });
  assert.equal(report.result, 'PASS');
  assert.equal(report.logistics5Step.finalStatus, 'completed');
  assert.equal(report.internalServiceDomain.finalStatus, 'completed');
  assert.equal(report.negativeRbacChecks.length >= 6, true);
  assert.equal(report.contractDRbacChecks.length >= 10, true);
  assert.equal(cleaned, true);
});
