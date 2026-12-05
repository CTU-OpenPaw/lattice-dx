/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const val = (row, key) => (typeof row?.get === 'function' ? row.get(key) : row?.[key]);

const ALLOWED_DXOS_BLOCK_USES = new Set([
  'DxosPortalHeroBlockModel',
  'DxosKpiMetricBlockModel',
  'DxosContextTelemetryBlockModel',
  'DxosAiProposalBlockModel',
  'DxosWorkflowTasksBlockModel',
  'DxosParaVaultBlockModel',
  'DxosCreativeStudioBlockModel',
  'DxosRecordWorkbenchBlockModel',
  'DxosWebGisBlockModel',
  'DxosKanbanScheduleBlockModel',
  'DxosWmsOpsBlockModel',
  'DxosBiChartBlockModel',
]);

const BLUEPRINT_EXCLUDED_SYSTEM_FIELDS = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'createdBy',
  'createdById',
  'updatedBy',
  'updatedById',
  'deletedAt',
]);

const COLLECTION_FIELD_GROUPS = {
  latticeIncidentCases: [
    { title: 'Định danh & Tài sản', fields: ['code', 'name', 'organizationId', 'assetEntityId', 'asset', 'runId', 'notificationId', 'active'] },
    { title: 'Phân công & Trạng thái', fields: ['handlerId', 'severity', 'status'] },
    { title: 'Giám sát & Xác nhận cảnh báo', fields: ['fingerprint', 'occurrenceCount', 'firstSeenAt', 'lastSeenAt', 'acknowledgedAt', 'acknowledgedBy', 'clearedAt', 'clearedBy'] },
    { title: 'Đề xuất AI & Khắc phục', fields: ['proposal', 'resolutionNote', 'closeNote'] },
  ],
  latticeIncidentRules: [
    { title: 'Thông tin Luật & Tài sản', fields: ['code', 'name', 'organizationId', 'assetEntityId', 'asset', 'handlerId', 'active'] },
    { title: 'Điều kiện Cảm biến', fields: ['attribute', 'operator', 'threshold', 'unit', 'severity'] },
    { title: 'Ngưỡng Thời gian & Quy trình', fields: ['maxObservationAgeSeconds', 'cooldownSeconds', 'workflowDefinitionId', 'workflowDefinitionVersion'] },
  ],
  latticeRequests: [
    { title: 'Thông tin Yêu cầu', fields: ['code', 'name', 'organizationId', 'category', 'description', 'department', 'requester', 'assignee', 'active'] },
    { title: 'Trạng thái & Vòng đời chứng từ', fields: ['status', 'version', 'decisionReason', 'submittedAt', 'submittedBy', 'cancelledAt', 'cancelledBy', 'cancelReason', 'amendedFromId', 'amendmentNo'] },
  ],
  latticeOrders: [
    { title: 'Thông tin Đơn vận chuyển', fields: ['code', 'name', 'organizationId', 'category', 'customer', 'quantity', 'department', 'requester', 'assignee', 'active'] },
    { title: 'Tuyến vận chuyển & Mô tả', fields: ['origin', 'destination', 'description'] },
    { title: 'Trạng thái & Vòng đời chứng từ', fields: ['status', 'version', 'decisionReason', 'submittedAt', 'submittedBy', 'cancelledAt', 'cancelledBy', 'cancelReason', 'amendedFromId', 'amendmentNo'] },
  ],
  latticeServiceTickets: [
    { title: 'Thông tin Phiếu dịch vụ', fields: ['code', 'name', 'organizationId', 'serviceType', 'priority', 'description', 'department', 'requester', 'assignee', 'active'] },
    { title: 'Trạng thái & Vòng đời chứng từ', fields: ['status', 'version', 'resolutionNote', 'decisionReason', 'submittedAt', 'submittedBy', 'cancelledAt', 'cancelledBy', 'cancelReason', 'amendedFromId', 'amendmentNo'] },
  ],
  latticeParaDocuments: [
    { title: 'Định danh & Phân vùng P.A.R.A.', fields: ['code', 'title', 'organizationId', 'paraSpace', 'tags', 'status', 'department', 'owner', 'active', 'version'] },
    { title: 'Nội dung & Liên kết', fields: ['summary', 'contentMarkdown', 'attachmentUrl', 'relatedCollection', 'relatedRecordId', 'searchText', 'embeddingJson'] },
  ],
  latticeAssets: [
    { title: 'Thông tin Tài sản', fields: ['code', 'name', 'organizationId', 'kind', 'status', 'version', 'active'] },
    { title: 'Phân bổ & Quản lý', fields: ['department', 'location', 'custodian'] },
  ],
  latticeEmployees: [
    { title: 'Thông tin Nhân viên', fields: ['code', 'name', 'organizationId', 'email', 'identitySubject', 'active'] },
    { title: 'Tổ chức & Tài khoản', fields: ['department', 'userId', 'user', 'assets'] },
  ],
  latticeLocations: [
    { title: 'Thông tin Địa điểm & Kho', fields: ['code', 'name', 'organizationId', 'kind', 'address', 'active'] },
    { title: 'Đơn vị & Tài sản', fields: ['department', 'assets'] },
  ],
  latticeStockLots: [
    { title: 'Thông tin Lô hàng', fields: ['organizationId', 'lotCode', 'sku', 'productName', 'warehouseLocationId', 'warehouseCode', 'assetEntityId', 'active'] },
    { title: 'Số lượng & Nhiệt độ Kho lạnh', fields: ['qtyOnHand', 'qtyReserved', 'unit', 'expiryDate', 'manufacturedAt', 'targetTempMinC', 'targetTempMaxC', 'mktCelsius'] },
    { title: 'Trạng thái & Kiểm soát chất lượng', fields: ['status', 'holdReason', 'heldAt', 'heldBy'] },
  ],
  latticeEpodRecords: [
    { title: 'Thông tin Giao nhận ePOD', fields: ['organizationId', 'epodUid', 'trackingCode', 'trackingTokenHash', 'orderId', 'orderCode', 'driverUserId', 'driverEmployeeId'] },
    { title: 'Người nhận & Chữ ký', fields: ['recipientName', 'recipientPhoneMasked', 'deliveredQty', 'deliveredAt', 'status', 'signatureDataUrl', 'signatureSha256', 'notes'] },
    { title: 'GPS, Nhiệt độ & Chứng thực PKI', fields: ['gpsLat', 'gpsLng', 'gpsAccuracyM', 'photoHashesJson', 'tempSummaryJson', 'ledgerSeq', 'ledgerSignatureBase64', 'keyId'] },
  ],
  latticeOrderLines: [
    { title: 'Thông tin Dòng đơn hàng', fields: ['organizationId', 'orderId', 'orderCode', 'lineNo', 'sku', 'productName', 'lotId', 'lotCode'] },
    { title: 'Số lượng, Nhiệt độ & Trạng thái', fields: ['requestedQty', 'allocatedQty', 'unit', 'targetTempMinC', 'targetTempMaxC', 'status', 'notes'] },
  ],
};

const OVERVIEW_SPECS = [
  {
    slug: 'procurement',
    title: 'Tổng quan Điều hành Mua sắm',
    groupTitle: 'Yêu cầu mua sắm',
    groupIcon: 'ShoppingCartOutlined',
    icon: 'DashboardOutlined',
    seedBlock: {
      key: 'procurement-overview-requests',
      type: 'table',
      title: 'Yêu cầu mua sắm gần đây',
      collection: 'latticeRequests',
      fields: ['code', 'name', 'category', 'status'],
      settings: { pageSize: 5 },
      actions: ['filter', 'refresh'],
    },
    blocks: [
      {
        uidSuffix: 'hero',
        use: 'DxosPortalHeroBlockModel',
        config: {
          title: 'Cổng Mua sắm & Tài sản Doanh nghiệp',
          subtitle: 'Khởi tạo yêu cầu, duyệt Poka-yoke và theo dõi vòng đời tài sản theo thời gian thực.',
          badge: 'DX-OS · MUA SẮM',
          accentColor: '#1677ff',
          actionsJson: JSON.stringify([
            { label: 'Việc cần duyệt của tôi', path: '/admin/lattice-workspace', primary: true },
            { label: 'Kho tri thức P.A.R.A.', path: '/p/services' },
          ]),
        },
      },
      {
        uidSuffix: 'kpi',
        use: 'DxosKpiMetricBlockModel',
        config: {
          title: 'Chỉ số Mua sắm & Tài sản [D]',
          columns: 3,
          metricsJson: JSON.stringify([
            { label: 'Yêu cầu mua sắm', collection: 'latticeRequests', color: '#1677ff', targetPath: '/p/procurement' },
            { label: 'Đang chờ duyệt', collection: 'latticeRequests', filter: { status: 'submitted' }, color: '#fa8c16', targetPath: '/admin/lattice-workspace' },
            { label: 'Tài sản quản lý', collection: 'latticeAssets', color: '#10b981', targetPath: '/p/procurement' },
          ]),
        },
      },
      {
        uidSuffix: 'tasks',
        use: 'DxosWorkflowTasksBlockModel',
        config: { title: 'Hộp việc Quy trình của tôi [P]', statusFilter: 'pending', pageSize: 5 },
      },
      {
        uidSuffix: 'workbench',
        use: 'DxosRecordWorkbenchBlockModel',
        config: { title: 'Chứng từ, Chatter & Xuất báo cáo Mua sắm [W]', collection: 'latticeRequests', showExport: true, showVoucherActions: true, showChatter: true },
      },
      {
        uidSuffix: 'bi-chart',
        use: 'DxosBiChartBlockModel',
        config: {
          title: 'Phân tích Yêu cầu Mua sắm [BI]',
          collection: 'latticeRequests',
          chartType: 'bar',
          groupBy: 'status',
          secondaryGroupBy: '',
          metricOp: 'count',
          metricField: '',
          metric: { op: 'count' },
          limit: 20,
          filterJson: '',
        },
      },
    ],
  },
  {
    slug: 'incidents',
    title: 'Trung tâm Sự cố & AI',
    groupTitle: 'Giám sát Sự cố',
    groupIcon: 'AlertOutlined',
    icon: 'RadarChartOutlined',
    seedBlock: {
      key: 'incidents-overview-cases',
      type: 'table',
      title: 'Hàng đợi Sự cố IoT',
      collection: 'latticeIncidentCases',
      fields: ['code', 'name', 'assetEntityId', 'severity', 'status'],
      settings: { pageSize: 5 },
      actions: ['filter', 'refresh'],
    },
    blocks: [
      {
        uidSuffix: 'hero',
        use: 'DxosPortalHeroBlockModel',
        config: {
          title: 'Trung tâm Vận hành IoT & Bằng chứng AI',
          subtitle: 'Giám sát ngữ cảnh FIWARE Orion-LD, luật cảnh báo và đề xuất AI có kiểm duyệt con người.',
          badge: 'DX-OS · IT/OT + AI',
          accentColor: '#fa8c16',
          actionsJson: JSON.stringify([{ label: 'Mở Hộp việc duyệt sự cố', path: '/admin/lattice-workspace', primary: true }]),
        },
      },
      {
        uidSuffix: 'context',
        use: 'DxosContextTelemetryBlockModel',
        config: { title: 'Ngữ cảnh Tài sản NGSI-LD trực tiếp [D]', warningThreshold: '80', showSyncStatus: true },
      },
      {
        uidSuffix: 'proposals',
        use: 'DxosAiProposalBlockModel',
        config: { title: 'Đề xuất AI có Bằng chứng [I]', targetCollection: 'latticeIncidentCases', state: 'all', pageSize: 5, showEvidence: true },
      },
      {
        uidSuffix: 'webgis',
        use: 'DxosWebGisBlockModel',
        config: {
          title: 'Bản đồ Giám sát Chuỗi lạnh WebGIS [D]',
          defaultOrganizationId: '',
          centerLat: 15.8,
          centerLng: 106.5,
          showTwinOverlay: true,
        },
      },
    ],
  },
  {
    slug: 'logistics',
    title: 'Điều hành Logistics 5 bước',
    groupTitle: 'Điều phối Vận chuyển',
    groupIcon: 'CarOutlined',
    icon: 'FundProjectionScreenOutlined',
    seedBlock: {
      key: 'logistics-overview-orders',
      type: 'table',
      title: 'Đơn vận chuyển chuỗi lạnh',
      collection: 'latticeOrders',
      fields: ['code', 'name', 'customer', 'origin', 'destination', 'status'],
      settings: { pageSize: 5 },
      actions: ['filter', 'refresh'],
    },
    blocks: [
      {
        uidSuffix: 'hero',
        use: 'DxosPortalHeroBlockModel',
        config: {
          title: 'Cổng Logistics Chuỗi lạnh Liên phòng ban',
          subtitle: 'Phối hợp Kinh doanh → Quản lý → Thủ kho → Điều phối → Tài xế trên cùng nguồn dữ liệu thật.',
          badge: 'DX-OS · LOGISTICS',
          accentColor: '#10b981',
          actionsJson: JSON.stringify([{ label: 'Việc kho / điều phối / tài xế', path: '/admin/lattice-workspace', primary: true }]),
        },
      },
      {
        uidSuffix: 'kpi',
        use: 'DxosKpiMetricBlockModel',
        config: {
          title: 'Trạng thái Đơn vận chuyển [D]',
          columns: 4,
          metricsJson: JSON.stringify([
            { label: 'Tổng đơn hàng', collection: 'latticeOrders', color: '#10b981', targetPath: '/p/logistics' },
            { label: 'Chờ kho chuẩn bị', collection: 'latticeOrders', filter: { status: 'preparing' }, color: '#fa8c16', targetPath: '/admin/lattice-workspace' },
            { label: 'Đang giao hàng', collection: 'latticeOrders', filter: { status: 'in_transit' }, color: '#1677ff', targetPath: '/admin/lattice-workspace' },
            { label: 'Kho lạnh & Điểm giao', collection: 'latticeLocations', color: '#6366f1', targetPath: '/p/logistics' },
          ]),
        },
      },
      {
        uidSuffix: 'tasks',
        use: 'DxosWorkflowTasksBlockModel',
        config: { title: 'Công việc Logistics cần xử lý [P]', statusFilter: 'pending', pageSize: 6 },
      },
      {
        uidSuffix: 'workbench',
        use: 'DxosRecordWorkbenchBlockModel',
        config: {
          title: 'Chứng từ, Chatter & Xuất báo cáo Logistics [W]',
          collection: 'latticeOrders',
          showExport: true,
          showVoucherActions: true,
          showChatter: true,
          showPkiBadge: true,
          showLineage: true,
          showPrintVoucher: true,
        },
      },
      {
        uidSuffix: 'kanban',
        use: 'DxosKanbanScheduleBlockModel',
        config: {
          title: 'Bảng Kanban & Lịch Giao nhận [H]',
          collection: 'latticeOrders',
          viewMode: 'kanban',
          pageSize: 40,
        },
      },
      {
        uidSuffix: 'wms-ops',
        use: 'DxosWmsOpsBlockModel',
        config: {
          title: 'Vận hành Kho FEFO & Nhập lô hàng loạt [W]',
          defaultOrganizationId: '',
          defaultTab: 'fefo',
          defaultImportCollection: 'latticeStockLots',
          showBulkImport: true,
        },
      },
      {
        uidSuffix: 'bi-chart',
        use: 'DxosBiChartBlockModel',
        config: {
          title: 'Phân tích Đơn vận chuyển [BI]',
          collection: 'latticeOrders',
          chartType: 'bar',
          groupBy: 'status',
          secondaryGroupBy: '',
          metricOp: 'count',
          metricField: '',
          metric: { op: 'count' },
          limit: 20,
          filterJson: '',
        },
      },
    ],
  },
  {
    slug: 'services',
    title: 'Không gian P.A.R.A. & Dịch vụ',
    groupTitle: 'Tổ chức & Nhân sự',
    groupIcon: 'TeamOutlined',
    icon: 'AppstoreOutlined',
    seedBlock: {
      key: 'services-overview-tickets',
      type: 'table',
      title: 'Phiếu Dịch vụ Nội bộ',
      collection: 'latticeServiceTickets',
      fields: ['code', 'name', 'serviceType', 'priority', 'status'],
      settings: { pageSize: 5 },
      actions: ['filter', 'refresh'],
    },
    blocks: [
      {
        uidSuffix: 'hero',
        use: 'DxosPortalHeroBlockModel',
        config: {
          title: 'Không gian Nhân sự, Dịch vụ Nội bộ & Tri thức P.A.R.A.',
          subtitle: 'Quản lý tài liệu P.A.R.A., phiếu dịch vụ/nghỉ phép và danh bạ tổ chức cho toàn doanh nghiệp.',
          badge: 'DX-OS · HUMAN & P.A.R.A.',
          accentColor: '#6366f1',
          actionsJson: JSON.stringify([{ label: 'Công việc cần xử lý', path: '/admin/lattice-workspace', primary: true }]),
        },
      },
      {
        uidSuffix: 'para',
        use: 'DxosParaVaultBlockModel',
        config: { title: 'Kho tri thức P.A.R.A. [H]', paraSpace: 'all', pageSize: 6, enableQuickCreate: true },
      },
      {
        uidSuffix: 'tasks',
        use: 'DxosWorkflowTasksBlockModel',
        config: { title: 'Phiếu Dịch vụ & Duyệt của tôi [P]', statusFilter: 'pending', pageSize: 5 },
      },
      {
        uidSuffix: 'workbench',
        use: 'DxosRecordWorkbenchBlockModel',
        config: {
          title: 'Chứng từ, Chatter & Xuất báo cáo Dịch vụ [W]',
          collection: 'latticeServiceTickets',
          showExport: true,
          showVoucherActions: true,
          showChatter: true,
          showPkiBadge: true,
          showLineage: true,
          showPrintVoucher: true,
        },
      },
    ],
  },
];

const EXTRA_DATA_PAGES = [
  {
    slug: 'services',
    groupTitle: 'Dịch vụ Nội bộ',
    groupIcon: 'SolutionOutlined',
    title: 'Phiếu Dịch vụ Nội bộ',
    icon: 'FileDoneOutlined',
    collection: 'latticeServiceTickets',
    type: 'table',
    fields: ['code', 'name', 'serviceType', 'priority', 'status'],
  },
  {
    slug: 'services',
    groupTitle: 'Kho tri thức P.A.R.A.',
    groupIcon: 'FolderOpenOutlined',
    title: 'Tài liệu P.A.R.A.',
    icon: 'BookOutlined',
    collection: 'latticeParaDocuments',
    type: 'table',
    fields: ['code', 'title', 'paraSpace', 'tags', 'status'],
  },
];

const MOBILE_LAYOUT_UID = 'mobile-layout-model';
const DEFAULT_MOBILE_OPERATIONAL_ROLES = [
  'ldx_employee',
  'ldx_manager',
  'ldx_warehouse',
  'ldx_dispatcher',
  'ldx_driver',
  'ldx_director',
];
const EXCLUDED_MOBILE_ROLES = new Set(['root', 'admin', 'anonymous', 'member', 'ldx_admin', 'ldx_sysadmin', 'ldx_connector']);
const BUSINESS_ROLE_RE = /^[a-z][a-z0-9_]{1,40}$/;
const RESERVED_SYSTEM_ROLES = new Set(['root', 'admin', 'anonymous', 'member', 'ldx_sysadmin', 'ldx_connector']);
function isEnterpriseBusinessRole(roleName) {
  if (typeof roleName !== 'string') return false;
  const clean = roleName.trim();
  if (!BUSINESS_ROLE_RE.test(clean) && !/^ldx_[a-z0-9_]{2,40}$/.test(clean)) return false;
  if (clean.startsWith('r_')) return false;
  return !RESERVED_SYSTEM_ROLES.has(clean);
}

const MOBILE_PORTAL_PAGES = [
  {
    key: 'mobile-approvals',
    groupTitle: 'Vận hành Di động',
    groupIcon: 'MobileOutlined',
    title: 'Việc cần duyệt',
    icon: 'CheckCircleOutlined',
    collection: 'latticeRequests',
    type: 'table',
    fields: ['code', 'name', 'category', 'status'],
  },
  {
    key: 'mobile-logistics-orders',
    groupTitle: 'Vận hành Di động',
    groupIcon: 'MobileOutlined',
    title: 'Đơn Logistics',
    icon: 'CarOutlined',
    collection: 'latticeOrders',
    type: 'table',
    fields: ['code', 'name', 'customer', 'origin', 'destination', 'status'],
  },
  {
    key: 'mobile-cold-incidents',
    groupTitle: 'Vận hành Di động',
    groupIcon: 'MobileOutlined',
    title: 'Sự cố Kho lạnh',
    icon: 'AlertOutlined',
    collection: 'latticeIncidentCases',
    type: 'table',
    fields: ['code', 'name', 'assetEntityId', 'severity', 'status'],
  },
  {
    key: 'mobile-service-tickets',
    groupTitle: 'Vận hành Di động',
    groupIcon: 'MobileOutlined',
    title: 'Phiếu Dịch vụ',
    icon: 'FileDoneOutlined',
    collection: 'latticeServiceTickets',
    type: 'table',
    fields: ['code', 'name', 'serviceType', 'priority', 'status'],
  },
];

function collectLayoutRoutes(routes, layoutUid, linkedRouteIds = new Set()) {
  const inLayout = [];
  const inLayoutIds = new Set();
  const byId = new Map();
  for (const r of Array.isArray(routes) ? routes : []) {
    if (!r) continue;
    const rid = val(r, 'id');
    if (rid != null) byId.set(String(rid), r);
    const direct = val(r, 'uiLayoutUid') === layoutUid || val(r, 'layoutUid') === layoutUid;
    const linked = rid != null && linkedRouteIds.has(String(rid));
    const layouts = val(r, 'uiLayouts');
    const inLayoutsArr = Array.isArray(layouts) && layouts.some((l) => val(l, 'uid') === layoutUid);
    if (direct || linked || inLayoutsArr) {
      inLayout.push(r);
      if (rid != null) inLayoutIds.add(String(rid));
    }
  }
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const r of Array.isArray(routes) ? routes : []) {
      if (!r) continue;
      const rid = val(r, 'id');
      const pid = val(r, 'parentId');
      if (rid != null && !inLayoutIds.has(String(rid)) && pid != null && inLayoutIds.has(String(pid))) {
        inLayout.push(r);
        inLayoutIds.add(String(rid));
        expanded = true;
      }
    }
  }
  return { inLayout, byId };
}

function findExistingPage(routes, layoutUid, groupTitle, pageTitle, linkedRouteIds) {
  const { inLayout, byId } = collectLayoutRoutes(routes, layoutUid, linkedRouteIds);
  return inLayout.find((r) => {
    if (!['page', 'flowPage'].includes(val(r, 'type')) || val(r, 'title') !== pageTitle) return false;
    if (!groupTitle) return true;
    const parent = val(r, 'parentId') != null ? byId.get(String(val(r, 'parentId'))) : null;
    return parent && val(parent, 'type') === 'group' && val(parent, 'title') === groupTitle;
  }) || null;
}

async function grantRolesToRoutes(db, routeIds, roleNames) {
  const grantsRepo = db.getRepository?.('rolesDesktopRoutes');
  const cleanRouteIds = [...new Set((routeIds || []).filter((id) => id != null))];
  const cleanRoles = [...new Set((roleNames || []).filter(isEnterpriseBusinessRole))];
  if (!grantsRepo || !cleanRouteIds.length || !cleanRoles.length) return 0;

  let have = new Set();
  if (typeof grantsRepo.find === 'function') {
    const existing = (await grantsRepo.find({ filter: { desktopRouteId: { $in: cleanRouteIds }, roleName: { $in: cleanRoles } } })) || [];
    have = new Set(existing.map((g) => `${String(val(g, 'desktopRouteId'))}:${val(g, 'roleName')}`));
  }

  let created = 0;
  for (const desktopRouteId of cleanRouteIds) {
    for (const roleName of cleanRoles) {
      const key = `${String(desktopRouteId)}:${roleName}`;
      if (have.has(key)) continue;
      if (typeof grantsRepo.find !== 'function' && typeof grantsRepo.findOne === 'function') {
        const exists = await grantsRepo.findOne({ filter: { desktopRouteId, roleName } });
        if (exists) {
          have.add(key);
          continue;
        }
      }
      await grantsRepo.create({ values: { desktopRouteId, roleName } });
      have.add(key);
      created += 1;
    }
  }
  return created;
}

async function resolveMobileOperationalRoles(db) {
  const rolesRepo = db.getRepository?.('roles');
  if (!rolesRepo || typeof rolesRepo.find !== 'function') {
    return [...DEFAULT_MOBILE_OPERATIONAL_ROLES];
  }
  let rows = (await rolesRepo.find({})) || [];
  if (!rows.length) {
    rows = (await rolesRepo.find({ filter: { name: { $in: DEFAULT_MOBILE_OPERATIONAL_ROLES } } })) || [];
  }
  return [...new Set(
    rows
      .map((r) => ({ name: val(r, 'name'), allowConfigure: val(r, 'allowConfigure'), snippets: val(r, 'snippets') }))
      .filter((r) => typeof r.name === 'string'
        && isEnterpriseBusinessRole(r.name)
        && !EXCLUDED_MOBILE_ROLES.has(r.name)
        && r.allowConfigure !== true
        && !(Array.isArray(r.snippets) && (r.snippets.includes('pm') || r.snippets.includes('pm.*'))))
      .map((r) => r.name),
  )];
}

async function resolveBlueprintFieldGroups(db, collectionName) {
  const preset = COLLECTION_FIELD_GROUPS[collectionName];
  const clonedGroups = Array.isArray(preset)
    ? preset.map((g) => ({
      ...g,
      fields: Array.isArray(g.fields) ? [...g.fields] : [],
    }))
    : [];

  let liveFields = [];
  const fieldsRepo = db?.getRepository?.('fields');
  if (fieldsRepo && typeof fieldsRepo.find === 'function') {
    try {
      liveFields = (await fieldsRepo.find({ filter: { collectionName }, limit: 200 })) || [];
    } catch {
      liveFields = [];
    }
  }
  if (!Array.isArray(liveFields) || liveFields.length === 0) {
    const col = db?.getCollection?.(collectionName);
    const rawFields = typeof col?.getFields === 'function' ? col.getFields() : col?.fields;
    if (rawFields instanceof Map) {
      liveFields = [...rawFields.values()];
    } else if (Array.isArray(rawFields)) {
      liveFields = rawFields;
    } else if (rawFields && typeof rawFields === 'object') {
      liveFields = Object.values(rawFields);
    } else {
      liveFields = [];
    }
  }

  const liveInterfacedNames = [];
  const seenLive = new Set();
  for (const f of Array.isArray(liveFields) ? liveFields : []) {
    if (!f || typeof f !== 'object') continue;
    const name = String(val(f, 'name') || f?.name || '').trim();
    if (!name || BLUEPRINT_EXCLUDED_SYSTEM_FIELDS.has(name) || seenLive.has(name)) continue;
    const opts = val(f, 'options') || f?.options || {};
    const uiSchema = val(f, 'uiSchema') || f?.uiSchema || opts?.uiSchema || {};
    const isHidden = Boolean(
      uiSchema?.['x-hidden'] === true
      || val(f, 'hidden') === true
      || f?.hidden === true
      || opts?.hidden === true,
    );
    if (isHidden) continue;
    const iface = String(val(f, 'interface') || f?.interface || opts?.interface || '').trim();
    if (!iface) continue;
    seenLive.add(name);
    liveInterfacedNames.push(name);
  }

  if (clonedGroups.length > 0) {
    const covered = new Set();
    for (const group of clonedGroups) {
      for (const fname of group.fields || []) {
        if (fname) covered.add(fname);
      }
    }
    const uncovered = liveInterfacedNames.filter((name) => !covered.has(name));
    if (uncovered.length > 0) {
      clonedGroups.push({ title: 'Thông tin mở rộng & Hệ thống', fields: uncovered });
    }
    return clonedGroups;
  }

  if (liveInterfacedNames.length <= 8) {
    return null;
  }

  const generated = [];
  for (let i = 0; i < liveInterfacedNames.length; i += 8) {
    generated.push({
      title: i === 0 ? 'Thông tin chính' : (i === 8 ? 'Thông tin mở rộng & Hệ thống' : `Chi tiết ${Math.floor(i / 8) + 1}`),
      fields: liveInterfacedNames.slice(i, i + 8),
    });
  }
  return generated;
}

function buildTablePageBlueprint(layoutUid, page, blockKey, resolvedFieldGroups = null) {
  const fieldGroups = resolvedFieldGroups || COLLECTION_FIELD_GROUPS[page.collection];
  return {
    version: '1',
    mode: 'create',
    navigation: {
      layoutUid,
      group: { title: page.groupTitle, icon: page.groupIcon },
      item: { title: page.title, icon: page.icon },
    },
    page: { title: page.title, displayTitle: true, enableTabs: false },
    tabs: [{
      title: page.title,
      blocks: [{
        key: blockKey,
        type: page.type,
        title: page.title,
        collection: page.collection,
        fields: page.fields,
        settings: { pageSize: 10 },
        actions: ['filter', 'refresh'],
      }],
    }],
    ...(fieldGroups ? { defaults: { collections: { [page.collection]: { fieldGroups } } } } : {}),
  };
}

async function composeMobilePortal(db, { applyBlueprint }) {
  if (typeof applyBlueprint !== 'function') {
    throw Object.assign(new Error('flowSurfaces:applyBlueprint is unavailable'), { status: 503 });
  }
  const routesRepo = db.getRepository?.('desktopRoutes');
  const linksRepo = db.getRepository?.('desktopRoutesUiLayouts');

  const loadMobileState = async () => {
    const routes = routesRepo ? ((await routesRepo.find({ appends: ['uiLayouts'] })) || []) : [];
    const links = linksRepo ? ((await linksRepo.find({ filter: { uiLayoutUid: MOBILE_LAYOUT_UID } })) || []) : [];
    const rawLinkedIds = links.map((l) => val(l, 'desktopRouteId')).filter((id) => id != null);
    const linkedIds = new Set(rawLinkedIds.map(String));
    const { inLayout } = collectLayoutRoutes(routes, MOBILE_LAYOUT_UID, linkedIds);
    return { routes, rawLinkedIds, linkedIds, inLayout };
  };

  let state = await loadMobileState();
  let mobilePagesCreated = 0;

  for (const page of MOBILE_PORTAL_PAGES) {
    if (typeof db.hasCollection === 'function' && !db.hasCollection(page.collection)) continue;
    const alreadyExists = Boolean(findExistingPage(state.routes, MOBILE_LAYOUT_UID, page.groupTitle, page.title, state.linkedIds))
      || state.inLayout.some((r) => ['page', 'flowPage'].includes(val(r, 'type')) && val(r, 'title') === page.title);
    if (alreadyExists) continue;

    const fieldGroups = await resolveBlueprintFieldGroups(db, page.collection);
    await applyBlueprint(buildTablePageBlueprint(MOBILE_LAYOUT_UID, page, page.key, fieldGroups));
    mobilePagesCreated += 1;
    state = await loadMobileState();
  }

  const seenIds = new Set();
  const routeIds = [];
  for (const id of [...state.inLayout.map((r) => val(r, 'id')), ...state.rawLinkedIds]) {
    if (id == null) continue;
    const key = String(id);
    if (!seenIds.has(key)) {
      seenIds.add(key);
      routeIds.push(id);
    }
  }
  const operationalRoles = await resolveMobileOperationalRoles(db);
  const grantsCreated = await grantRolesToRoutes(db, routeIds, operationalRoles);

  return { mobilePagesCreated, grantsCreated };
}

function mergeGridLayout(base, uids) {
  const existingRows = { ...(base?.rows || {}) };
  const existingSizes = { ...(base?.sizes || {}) };
  const existingOrder = Array.isArray(base?.rowOrder) ? [...base.rowOrder] : Object.keys(existingRows);
  const placedUids = new Set(Object.values(existingRows).flat(2));
  const prependedOrder = [];
  uids.forEach((uid, idx) => {
    if (placedUids.has(uid)) return;
    const rowKey = `dxos_row_${idx}`;
    if (!existingRows[rowKey]) {
      existingRows[rowKey] = [[uid]];
      existingSizes[rowKey] = [24];
    }
    if (!existingOrder.includes(rowKey)) prependedOrder.push(rowKey);
  });
  return { rows: existingRows, sizes: existingSizes, rowOrder: [...prependedOrder, ...existingOrder] };
}

async function attachDxosBlocksToTab(db, tabSchemaUid, slug, blocks) {
  const flowModelsRepo = db.getRepository('flowModels');
  if (!flowModelsRepo || typeof flowModelsRepo.upsertModel !== 'function') return 0;
  const grid = typeof flowModelsRepo.findModelByParentId === 'function'
    ? await flowModelsRepo.findModelByParentId(tabSchemaUid, { subKey: 'grid' })
    : null;
  const gridUid = grid?.uid;
  if (!gridUid) return 0;
  let attached = 0;
  const allUids = [];
  for (const block of blocks) {
    const blockUse = String(block?.use || '').trim();
    if (!ALLOWED_DXOS_BLOCK_USES.has(blockUse)) {
      throw Object.assign(new Error(`Disallowed DX-OS block use "${blockUse || '(empty)'}"`), {
        code: 'DISALLOWED_BLOCK_USE',
        status: 400,
      });
    }
    const uid = `dxos-ov-${slug}-${block.uidSuffix}`;
    allUids.push(uid);
    const existing = typeof flowModelsRepo.findOne === 'function'
      ? await flowModelsRepo.findOne({ filter: { uid } })
      : null;
    if (existing) continue;
    await flowModelsRepo.upsertModel({
      uid,
      use: block.use,
      parentId: gridUid,
      subKey: 'items',
      subType: 'array',
      props: { ...block.config },
      stepParams: { dxosBlockSettings: { config: { ...block.config } } },
    });
    attached += 1;
  }
  const hasAllInLayout = (layoutObj) => {
    const placed = new Set(Object.values(layoutObj?.rows || {}).flat(2));
    return allUids.every((uid) => placed.has(uid));
  };
  const needsGridRepair = attached > 0
    || !hasAllInLayout(grid.props)
    || !hasAllInLayout(grid.stepParams?.gridSettings?.grid || {});
  if (allUids.length > 0 && needsGridRepair && typeof flowModelsRepo.updateSingleNode === 'function') {
    const nextPropsLayout = mergeGridLayout(grid.props, allUids);
    const nextStepLayout = mergeGridLayout(grid.stepParams?.gridSettings?.grid || grid.props, allUids);
    await flowModelsRepo.updateSingleNode({
      uid: gridUid,
      props: { ...(grid.props || {}), ...nextPropsLayout },
      stepParams: {
        ...(grid.stepParams || {}),
        gridSettings: {
          ...(grid.stepParams?.gridSettings || {}),
          grid: nextStepLayout,
        },
      },
    });
  }
  return attached;
}

function resolveOverviewSeedBlock(db, ov) {
  if (typeof db.hasCollection !== 'function' || db.hasCollection(ov.seedBlock.collection)) {
    return ov.seedBlock;
  }
  return {
    key: `${ov.slug}-overview-requests`,
    type: 'table',
    title: 'Yêu cầu gần đây',
    collection: 'latticeRequests',
    fields: ['code', 'name', 'status'],
    settings: { pageSize: 5 },
    actions: ['filter', 'refresh'],
  };
}

async function composePortals(db, { applyBlueprint }) {
  if (typeof applyBlueprint !== 'function') {
    throw Object.assign(new Error('flowSurfaces:applyBlueprint is unavailable'), { status: 503 });
  }
  const routesRepo = db.getRepository('desktopRoutes');
  const pluginsRepo = db.getRepository('applicationPlugins');
  const pluginRows = pluginsRepo ? await pluginsRepo.find({}) : [];
  const blocksPlugin = (Array.isArray(pluginRows) ? pluginRows : []).find(
    (p) => val(p, 'packageName') === '@latticedx/plugin-dxos-blocks' || val(p, 'name') === '@latticedx/plugin-dxos-blocks',
  );
  const dxosBlocksEnabled = val(blocksPlugin, 'enabled') === true;
  const foundationPlugin = (Array.isArray(pluginRows) ? pluginRows : []).find(
    (p) => val(p, 'packageName') === '@latticedx/plugin-lattice-foundation' || val(p, 'name') === '@latticedx/plugin-lattice-foundation',
  );
  const portalMeta = val(foundationPlugin, 'options')?.portals || {};

  const linksRepo = db.getRepository?.('desktopRoutesUiLayouts');
  const getLinkedIds = async (layoutUid) => {
    if (!linksRepo || typeof linksRepo.find !== 'function') return new Set();
    const rows = (await linksRepo.find({ filter: { uiLayoutUid: layoutUid } })) || [];
    return new Set(rows.map((l) => String(val(l, 'desktopRouteId'))).filter(Boolean));
  };
  let routes = routesRepo ? await routesRepo.find({ appends: ['uiLayouts'] }) : [];
  let createdPages = 0;
  let attachedBlocks = 0;

  const setRouteSort = async (route, sortVal, { updateParentIfNotOverview = false } = {}) => {
    if (!route || !routesRepo || typeof routesRepo.update !== 'function') return;
    const rid = val(route, 'id');
    if (rid != null && Number(val(route, 'sort')) !== sortVal) {
      await routesRepo.update({ filterByTk: rid, values: { sort: sortVal } });
    }
    const pid = val(route, 'parentId');
    if (pid != null) {
      const parent = routes.find((r) => String(val(r, 'id')) === String(pid));
      if (parent && val(parent, 'type') === 'group') {
        const parentIsOverviewGroup = OVERVIEW_SPECS.some((o) => o.groupTitle === val(parent, 'title'));
        if (!parentIsOverviewGroup || !updateParentIfNotOverview) {
          if (Number(val(parent, 'sort')) !== sortVal && (!parentIsOverviewGroup || sortVal <= 10)) {
            await routesRepo.update({ filterByTk: pid, values: { sort: sortVal } });
          }
        }
      }
    }
  };

  for (let ovIdx = 0; ovIdx < OVERVIEW_SPECS.length; ovIdx += 1) {
    const ov = OVERVIEW_SPECS[ovIdx];
    const layoutUid = `ldx-portal-${ov.slug}`;
    const linkedIds = await getLinkedIds(layoutUid);
    let pageRoute = findExistingPage(routes, layoutUid, ov.groupTitle, ov.title, linkedIds);
    let tabSchemaUid = null;
    if (!pageRoute) {
      const seedBlock = resolveOverviewSeedBlock(db, ov);
      const fieldGroups = await resolveBlueprintFieldGroups(db, seedBlock.collection);
      const res = await applyBlueprint({
        version: '1',
        mode: 'create',
        navigation: { layoutUid, group: { title: ov.groupTitle, icon: ov.groupIcon }, item: { title: ov.title, icon: ov.icon } },
        page: { title: ov.title, displayTitle: true, enableTabs: false },
        tabs: [{ title: ov.title, blocks: [seedBlock] }],
        ...(fieldGroups ? { defaults: { collections: { [seedBlock.collection]: { fieldGroups } } } } : {}),
      });
      createdPages += 1;
      tabSchemaUid = res?.target?.tabSchemaUid || null;
      routes = routesRepo ? await routesRepo.find({ appends: ['uiLayouts'] }) : routes;
      if (!pageRoute) {
        const refreshedLinks = await getLinkedIds(layoutUid);
        pageRoute = findExistingPage(routes, layoutUid, ov.groupTitle, ov.title, refreshedLinks)
          || (res?.target?.routeId != null ? routes.find((r) => String(val(r, 'id')) === String(res.target.routeId)) : null);
      }
    }
    if (pageRoute) {
      await setRouteSort(pageRoute, 1);
    }
    if (!tabSchemaUid && pageRoute) {
      const pid = String(val(pageRoute, 'id'));
      const tabRoute = routes.find((r) => String(val(r, 'parentId')) === pid && val(r, 'type') === 'tabs');
      tabSchemaUid = tabRoute ? val(tabRoute, 'schemaUid') : null;
    }
    if (dxosBlocksEnabled && tabSchemaUid) {
      attachedBlocks += await attachDxosBlocksToTab(db, tabSchemaUid, ov.slug, ov.blocks);
    }
  }

  for (let extraIdx = 0; extraIdx < EXTRA_DATA_PAGES.length; extraIdx += 1) {
    const page = EXTRA_DATA_PAGES[extraIdx];
    if (typeof db.hasCollection === 'function' && !db.hasCollection(page.collection)) continue;
    const layoutUid = `ldx-portal-${page.slug}`;
    const linkedIds = await getLinkedIds(layoutUid);
    let extraRoute = findExistingPage(routes, layoutUid, page.groupTitle, page.title, linkedIds);
    if (!extraRoute) {
      const fieldGroups = await resolveBlueprintFieldGroups(db, page.collection);
      const bpRes = await applyBlueprint(buildTablePageBlueprint(layoutUid, page, `${page.slug}-${page.collection}`, fieldGroups));
      createdPages += 1;
      routes = routesRepo ? await routesRepo.find({ appends: ['uiLayouts'] }) : routes;
      const refreshedLinks = await getLinkedIds(layoutUid);
      extraRoute = findExistingPage(routes, layoutUid, page.groupTitle, page.title, refreshedLinks)
        || (bpRes?.target?.routeId != null ? routes.find((r) => String(val(r, 'id')) === String(bpRes.target.routeId)) : null);
    }
    if (extraRoute) {
      await setRouteSort(extraRoute, 20 + extraIdx, { updateParentIfNotOverview: true });
    }
  }

  // Ensure newly created overview/domain pages are granted to the portal's existing roles (additive only).
  if (linksRepo) {
    for (const ov of OVERVIEW_SPECS) {
      const uid = `ldx-portal-${ov.slug}`;
      const configuredRoles = Array.isArray(portalMeta[uid]?.roles) ? portalMeta[uid].roles.filter(isEnterpriseBusinessRole) : [];
      if (!configuredRoles.length) continue;
      const links = (await linksRepo.find({ filter: { uiLayoutUid: uid } })) || [];
      const routeIds = [...new Set(links.map((l) => val(l, 'desktopRouteId')).filter((id) => id != null))];
      await grantRolesToRoutes(db, routeIds, configuredRoles);
    }
  }

  const mobileRes = await composeMobilePortal(db, { applyBlueprint });

  return { createdPages, mobilePagesCreated: mobileRes.mobilePagesCreated, attachedBlocks, dxosBlocksAttached: dxosBlocksEnabled };
}

async function alignPortalOverviewRoutesSort(db) {
  const routesRepo = db?.getRepository?.('desktopRoutes');
  if (!routesRepo || typeof routesRepo.find !== 'function' || typeof routesRepo.update !== 'function') {
    return { updated: 0 };
  }
  const linksRepo = db?.getRepository?.('desktopRoutesUiLayouts');
  let routes = [];
  try {
    routes = (await routesRepo.find({ appends: ['uiLayouts'] })) || [];
  } catch {
    routes = (await routesRepo.find({})) || [];
  }
  if (!Array.isArray(routes) || routes.length === 0) {
    return { updated: 0 };
  }
  const getLinkedIds = async (layoutUid) => {
    if (!linksRepo || typeof linksRepo.find !== 'function') return new Set();
    const rows = (await linksRepo.find({ filter: { uiLayoutUid: layoutUid } })) || [];
    return new Set(rows.map((l) => String(val(l, 'desktopRouteId'))).filter(Boolean));
  };

  let updated = 0;
  for (const ov of OVERVIEW_SPECS) {
    const layoutUid = `ldx-portal-${ov.slug}`;
    const linkedIds = await getLinkedIds(layoutUid);
    const pageRoute = findExistingPage(routes, layoutUid, ov.groupTitle, ov.title, linkedIds)
      || findExistingPage(routes, layoutUid, null, ov.title, linkedIds);
    if (!pageRoute) continue;

    const rid = val(pageRoute, 'id');
    if (rid != null && Number(val(pageRoute, 'sort')) !== 1) {
      await routesRepo.update({ filterByTk: rid, values: { sort: 1 } });
      updated += 1;
    }
    const pid = val(pageRoute, 'parentId');
    if (pid != null) {
      const parent = routes.find((r) => String(val(r, 'id')) === String(pid));
      if (parent && val(parent, 'type') === 'group' && Number(val(parent, 'sort')) !== 1) {
        await routesRepo.update({ filterByTk: pid, values: { sort: 1 } });
        updated += 1;
      }
    }
  }
  return { updated };
}

module.exports = {
  ALLOWED_DXOS_BLOCK_USES,
  COLLECTION_FIELD_GROUPS,
  OVERVIEW_SPECS,
  EXTRA_DATA_PAGES,
  MOBILE_PORTAL_PAGES,
  attachDxosBlocksToTab,
  buildTablePageBlueprint,
  composeMobilePortal,
  composePortals,
  resolveBlueprintFieldGroups,
  alignPortalOverviewRoutesSort,
};
