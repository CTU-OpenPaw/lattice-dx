/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
import assert from 'node:assert/strict';
import {
  PORTAL_AI_EMPLOYEE_MAP,
  VOUCHER_COLLECTIONS,
  biBlock,
  buildSharedAnnouncementPage,
  buildSharedBookingPage,
  buildSharedCompliancePage,
  buildSharedDirectoryPage,
  buildSharedParaVaultPage,
  buildSharedProjectTasksPage,
  buildSharedServiceTicketPage,
  creativeQuickActionsBlock,
  extractDxosBlockCollections,
  heroBlock,
  kanbanScheduleBlock,
  kpiBlock,
  makePage,
  paraBlock,
  tasksBlock,
  workbenchBlock,
} from './cuulong-shared-pages.mjs';

const SYSTEM_READ_ONLY_FIELDS = ['id', 'createdAt', 'updatedAt', 'organizationId'];
const ESS_COLLECTIONS_8 = [
  'latticeCustomExpenseClaims',
  'latticeCustomPayslips',
  'latticeCustomInsuranceBenefits',
  'latticeCustomAttendanceShifts',
  'latticeCustomLeaveRequests',
  'latticeCustomWorkerSupport',
  'latticeCustomTrainingHse',
  'latticeCustomPersonalTrackers',
];
export const ALL_ESS_COLLECTIONS_9 = Object.freeze([...ESS_COLLECTIONS_8, 'latticeCustomItAssets']);

const ENUM_COLORS = Object.freeze({
  // General status
  draft: 'default',
  backlog: 'default',
  todo: 'default',
  planning: 'default',
  open: 'blue',
  scheduled: 'blue',
  lead: 'blue',
  registered: 'blue',
  submitted: 'processing',
  sampled: 'processing',
  screening: 'processing',
  legal_review: 'processing',
  in_review: 'processing',
  review: 'processing',
  investigating: 'processing',
  pending: 'gold',
  pending_approval: 'gold',
  pending_renewal: 'gold',
  monitoring: 'gold',
  under_review: 'gold',
  audit_pending: 'gold',
  qualified: 'cyan',
  interview: 'cyan',
  proposal: 'geekblue',
  negotiation: 'purple',
  offer: 'purple',
  onboarding: 'lime',
  in_progress: 'processing',
  running: 'processing',
  in_fulfillment: 'processing',
  checked_in: 'processing',
  capa_planned: 'processing',
  renewing: 'processing',
  mgr_approved: 'cyan',
  finance_approved: 'geekblue',
  hr_approved: 'green',
  approved: 'green',
  confirmed: 'green',
  active: 'green',
  valid: 'green',
  pass: 'green',
  verified: 'green',
  cleared: 'green',
  released: 'green',
  sent: 'cyan',
  accepted: 'green',
  won: 'green',
  completed: 'green',
  fulfilled: 'green',
  done: 'green',
  paid: 'green',
  settled: 'green',
  published: 'green',
  assigned: 'blue',
  in_stock: 'green',
  shipped: 'cyan',
  acknowledged: 'cyan',
  resolved: 'green',
  // Warnings / holds / risks
  expiring_soon: 'orange',
  warning: 'orange',
  at_risk: 'orange',
  over_budget: 'orange',
  overdue: 'orange',
  late: 'orange',
  conditional: 'orange',
  on_hold: 'orange',
  held: 'orange',
  qa_hold: 'orange',
  quarantined: 'red',
  // Negative / terminal
  rejected: 'red',
  fail: 'red',
  disputed: 'red',
  suspended: 'red',
  expired: 'red',
  blocked: 'red',
  lost: 'red',
  absent: 'red',
  critical_cmms_opened: 'red',
  terminated: 'default',
  cancelled: 'default',
  closed: 'default',
  archived: 'default',
  inactive: 'default',
  retired: 'default',
  discontinued: 'default',
  // Priority & severity
  low: 'default',
  normal: 'blue',
  medium: 'gold',
  important: 'orange',
  high: 'orange',
  major: 'orange',
  minor: 'gold',
  urgent: 'red',
  critical: 'red',
  // Tiers / grades
  standard: 'blue',
  escalated: 'orange',
  A: 'green',
  B: 'gold',
  C: 'orange',
});

function colorForEnum(val) {
  return ENUM_COLORS[val] || 'blue';
}

function selectField(name, title, enumValues, { required = false, indexed = false, labels = {} } = {}) {
  return {
    name,
    type: 'string',
    title,
    ...(required ? { required: true } : {}),
    ...(indexed ? { indexed: true } : {}),
    enumValues,
    enumOptions: enumValues.map((v) => ({
      value: v,
      label: labels[v] || v,
      color: colorForEnum(v),
    })),
  };
}

function enrichExistingFields(fields) {
  return fields.map((f) => {
    if (Array.isArray(f.enumValues) && f.enumValues.length > 0 && !f.enumOptions) {
      return {
        ...f,
        enumOptions: f.enumValues.map((v) => ({
          value: String(v),
          label: String(v),
          color: colorForEnum(String(v)),
        })),
      };
    }
    return f;
  });
}

function buildTenants() {
  return [
    {
      organizationId: 'cuulong-aqua',
      name: 'Công ty Chế biến & Xuất khẩu Thủy sản Cửu Long',
      region: 'VN',
      departments: [
        { code: 'DEPT-FARM', name: 'Vùng Nuôi & Thu mua Thủy sản' },
        { code: 'DEPT-PLANT', name: 'Nhà máy Chế biến Thủy sản & Cơ điện OT' },
        { code: 'DEPT-QA', name: 'Phòng QA / Lab & HACCP Thủy sản' },
        { code: 'DEPT-COLD', name: 'Kho lạnh WMS & Vận tải Chuỗi lạnh' },
        { code: 'DEPT-SALES', name: 'Kinh doanh Xuất khẩu & Chứng từ Hải quan' },
        { code: 'DEPT-HR', name: 'Nhân sự, Tiền lương & An toàn HSE' },
        { code: 'DEPT-FIN', name: 'Tài chính, Kế toán & Quyết toán' },
        { code: 'DEPT-AUDIT', name: 'Kiểm toán Nội bộ & Tuân thủ' },
      ],
    },
    {
      organizationId: 'cuulong-agro',
      name: 'Công ty Nông sản Lạnh & Trái cây Miệt Vườn',
      region: 'VN',
      departments: [
        { code: 'DEPT-FARM', name: 'Vùng Trồng & Thu mua Trái cây Miệt Vườn' },
        { code: 'DEPT-PLANT', name: 'Nhà máy Sơ chế Nông sản Lạnh & Cơ điện OT' },
        { code: 'DEPT-QA', name: 'Phòng QA / Lab & HACCP Nông sản' },
        { code: 'DEPT-COLD', name: 'Kho lạnh WMS & Vận tải Chuỗi lạnh' },
        { code: 'DEPT-SALES', name: 'Kinh doanh Xuất khẩu & Chứng từ Hải quan' },
        { code: 'DEPT-HR', name: 'Nhân sự, Tiền lương & An toàn HSE' },
        { code: 'DEPT-FIN', name: 'Tài chính, Kế toán & Quyết toán' },
        { code: 'DEPT-AUDIT', name: 'Kiểm toán Nội bộ & Tuân thủ' },
      ],
    },
  ];
}

function buildCoreCollections() {
  return {
    latticeDepartments: ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'name', 'active'],
    latticeEmployees: ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'name', 'email', 'department', 'departmentId', 'user', 'userId', 'active'],
    latticeLocations: ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'name', 'kind', 'address', 'department', 'departmentId', 'active'],
    latticeAssets: ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'name', 'kind', 'status', 'version', 'department', 'departmentId', 'location', 'locationId', 'custodian', 'custodianId', 'active'],
    latticeRequests: ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'name', 'description', 'category', 'status', 'version', 'decisionReason', 'submittedAt', 'submittedBy', 'cancelledAt', 'cancelledBy', 'cancelReason', 'amendedFromId', 'amendmentNo', 'requester', 'requesterId', 'assignee', 'assigneeId', 'department', 'departmentId', 'active'],
    latticeOrders: ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'name', 'description', 'category', 'customer', 'origin', 'destination', 'quantity', 'status', 'version', 'decisionReason', 'submittedAt', 'submittedBy', 'cancelledAt', 'cancelledBy', 'cancelReason', 'amendedFromId', 'amendmentNo', 'requester', 'requesterId', 'assignee', 'assigneeId', 'department', 'departmentId', 'active'],
    latticeOrderLines: ['id', 'createdAt', 'updatedAt', 'organizationId', 'orderId', 'orderCode', 'lineNo', 'sku', 'productName', 'lotId', 'lotCode', 'requestedQty', 'allocatedQty', 'unit', 'targetTempMinC', 'targetTempMaxC', 'status', 'notes'],
    latticeStockLots: ['id', 'createdAt', 'updatedAt', 'organizationId', 'lotCode', 'sku', 'productName', 'warehouseLocationId', 'warehouseCode', 'assetEntityId', 'qtyOnHand', 'qtyReserved', 'unit', 'expiryDate', 'manufacturedAt', 'targetTempMinC', 'targetTempMaxC', 'mktCelsius', 'status', 'holdReason', 'heldAt', 'heldBy', 'active'],
    latticeEpodRecords: ['id', 'createdAt', 'updatedAt', 'organizationId', 'epodUid', 'trackingCode', 'orderId', 'orderCode', 'driverUserId', 'driverEmployeeId', 'recipientName', 'recipientPhoneMasked', 'deliveredQty', 'deliveredAt', 'status', 'notes', 'gpsLat', 'gpsLng', 'gpsAccuracyM', 'tempSummaryJson', 'ledgerSeq', 'keyId'],
    latticeIncidentCases: ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'name', 'runId', 'assetEntityId', 'notificationId', 'handlerId', 'severity', 'status', 'proposal', 'resolutionNote', 'closeNote', 'fingerprint', 'occurrenceCount', 'firstSeenAt', 'lastSeenAt', 'acknowledgedAt', 'acknowledgedBy', 'clearedAt', 'clearedBy', 'asset', 'assetId', 'active'],
    latticeIncidentRules: ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'name', 'assetEntityId', 'attribute', 'operator', 'threshold', 'unit', 'severity', 'maxObservationAgeSeconds', 'cooldownSeconds', 'workflowDefinitionId', 'workflowDefinitionVersion', 'handlerId', 'asset', 'assetId', 'active'],
    latticeServiceTickets: ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'name', 'serviceType', 'priority', 'description', 'status', 'version', 'resolutionNote', 'decisionReason', 'submittedAt', 'submittedBy', 'cancelledAt', 'cancelledBy', 'cancelReason', 'amendedFromId', 'amendmentNo', 'requester', 'requesterId', 'assignee', 'assigneeId', 'department', 'departmentId', 'active'],
    latticeParaDocuments: ['id', 'createdAt', 'updatedAt', 'organizationId', 'code', 'title', 'paraSpace', 'tags', 'status', 'summary', 'contentMarkdown', 'attachmentUrl', 'relatedCollection', 'relatedRecordId', 'departmentId', 'ownerId', 'active', 'version'],
    latticeAgentProposals: ['id', 'createdAt', 'updatedAt', 'organizationId', 'targetCollection', 'targetRecordId', 'state', 'recommendation', 'evidence', 'decidedBy', 'decidedAt'],
    latticeDecisionTables: ['id', 'createdAt', 'updatedAt', 'organizationId', 'tableKey', 'name', 'description', 'hitPolicy', 'inputsJson', 'outputsJson', 'rulesJson', 'version', 'published', 'updatedBy', 'active'],
  };
}

function buildCollections() {
  const existing23 = [
    {
      collectionName: 'latticeCustomFarmSources',
      tier: 1,
      isEss: false,
      title: 'Vùng Nuôi & Vùng Trồng Nguyên liệu',
      description: 'Quản lý mã vùng nuôi thủy sản và vùng trồng trái cây ĐBSCL gắn tọa độ GPS, chứng nhận ASC/GlobalGAP/VietGAP/BAP.',
      fields: enrichExistingFields([
        { name: 'code', type: 'string', title: 'Mã vùng nuôi / trồng', required: true, indexed: true },
        { name: 'name', type: 'string', title: 'Tên vùng nuôi / vườn trồng', required: true },
        { name: 'sourceType', type: 'string', title: 'Loại hình vùng nguyên liệu', required: true, enumValues: ['shrimp_pond', 'pangasius_pond', 'durian_orchard', 'mango_orchard', 'dragonfruit_farm', 'coconut_farm'] },
        { name: 'province', type: 'string', title: 'Tỉnh / Thành phố', required: true },
        { name: 'gpsLat', type: 'float', title: 'Vĩ độ GPS' },
        { name: 'gpsLng', type: 'float', title: 'Kinh độ GPS' },
        { name: 'areaHa', type: 'float', title: 'Diện tích (ha)' },
        { name: 'certStandard', type: 'string', title: 'Tiêu chuẩn chứng nhận', enumValues: ['ASC', 'GlobalGAP', 'VietGAP', 'BAP'] },
        { name: 'coopName', type: 'string', title: 'Hợp tác xã liên kết' },
        { name: 'status', type: 'string', title: 'Trạng thái vùng', required: true, enumValues: ['active', 'monitoring', 'quarantined', 'inactive'] },
        { name: 'location', type: 'belongsTo', title: 'Trạm thu mua / Kho tiếp nhận', target: 'latticeLocations', foreignKey: 'locationId' },
        { name: 'supervisor', type: 'belongsTo', title: 'Giám sát vùng phụ trách', target: 'latticeEmployees', foreignKey: 'supervisorId' },
      ]),
    },
    {
      collectionName: 'latticeCustomSuppliers',
      tier: 1,
      isEss: false,
      title: 'Nhà Cung cấp, Hộ Nuôi & Hợp tác xã',
      description: 'Danh mục hợp tác xã, hộ nông dân, nhà cung cấp vật tư lạnh, bao bì và đối tác vận tải.',
      fields: enrichExistingFields([
        { name: 'code', type: 'string', title: 'Mã nhà cung cấp', required: true, indexed: true },
        { name: 'name', type: 'string', title: 'Tên nhà cung cấp / HTX', required: true },
        { name: 'supplierType', type: 'string', title: 'Loại nhà cung cấp', required: true, enumValues: ['cooperative', 'farmer', 'cold_parts_vendor', 'packaging_vendor', 'logistics_partner'] },
        { name: 'taxCode', type: 'string', title: 'Mã số thuế' },
        { name: 'contactName', type: 'string', title: 'Người liên hệ' },
        { name: 'contactPhone', type: 'string', title: 'Số điện thoại' },
        { name: 'contactEmail', type: 'string', title: 'Email liên hệ' },
        { name: 'bankAccount', type: 'string', title: 'Tài khoản ngân hàng' },
        { name: 'rating', type: 'string', title: 'Xếp hạng đánh giá', enumValues: ['A', 'B', 'C'] },
        { name: 'status', type: 'string', title: 'Trạng thái', required: true, enumValues: ['active', 'under_review', 'suspended'] },
      ]),
    },
    {
      collectionName: 'latticeCustomProductCatalog',
      tier: 1,
      isEss: false,
      title: 'Danh mục Sản phẩm SKU & Giá vốn',
      description: 'Danh mục SKU thủy sản cấp đông IQF và trái cây lạnh xuất khẩu kèm nhiệt độ mục tiêu, hạn dùng, giá xuất và giá vốn (ẩn với Sales/Plant).',
      fields: enrichExistingFields([
        { name: 'skuCode', type: 'string', title: 'Mã SKU', required: true, indexed: true },
        { name: 'name', type: 'string', title: 'Tên sản phẩm SKU', required: true },
        { name: 'category', type: 'string', title: 'Nhóm sản phẩm', required: true, enumValues: ['shrimp_iqf', 'pangasius_fillet', 'durian_frozen', 'mango_iqf', 'dragonfruit_chilled', 'coconut_chilled'] },
        { name: 'targetTempC', type: 'float', title: 'Nhiệt độ bảo quản mục tiêu (°C)', required: true },
        { name: 'shelfLifeDays', type: 'integer', title: 'Hạn sử dụng (ngày)' },
        { name: 'uom', type: 'string', title: 'Đơn vị tính', enumValues: ['kg', 'carton_10kg', 'pallet'] },
        { name: 'exportPriceUsd', type: 'float', title: 'Giá xuất khẩu (USD)' },
        { name: 'unitCost', type: 'float', title: 'Giá vốn đơn vị (USD)' },
        { name: 'standardMarket', type: 'string', title: 'Thị trường tiêu chuẩn', enumValues: ['EU', 'US', 'JP', 'KR', 'CN', 'DOMESTIC'] },
        { name: 'status', type: 'string', title: 'Trạng thái SKU', required: true, enumValues: ['active', 'discontinued'] },
      ]),
    },
    {
      collectionName: 'latticeCustomBuyers',
      tier: 1,
      isEss: false,
      title: 'Khách hàng & Nhà Nhập khẩu Quốc tế',
      description: 'Danh bạ nhà nhập khẩu thị trường EU, Mỹ, Nhật, Hàn, Trung Quốc và nội địa kèm hạn mức tín dụng.',
      fields: enrichExistingFields([
        { name: 'code', type: 'string', title: 'Mã khách hàng', required: true, indexed: true },
        { name: 'name', type: 'string', title: 'Tên khách hàng nhập khẩu', required: true },
        { name: 'country', type: 'string', title: 'Quốc gia', required: true },
        { name: 'marketZone', type: 'string', title: 'Khu vực thị trường', enumValues: ['EU', 'US', 'JP', 'KR', 'CN', 'VN'] },
        { name: 'incotermDefault', type: 'string', title: 'Incoterms mặc định', enumValues: ['CIF', 'FOB', 'CFR', 'DDP'] },
        { name: 'creditLimitUsd', type: 'float', title: 'Hạn mức tín dụng (USD)' },
        { name: 'contactEmail', type: 'string', title: 'Email giao dịch' },
        { name: 'status', type: 'string', title: 'Trạng thái', required: true, enumValues: ['active', 'on_hold', 'inactive'] },
      ]),
    },
    {
      collectionName: 'latticeCustomHarvestBatches',
      tier: 2,
      isEss: false,
      title: 'Lô Thu hoạch Nguyên liệu',
      description: 'Nhật ký thu hoạch vùng nuôi/trồng, kiểm tra kháng sinh, độ Brix/kích cỡ và đơn giá thu mua VND/kg.',
      fields: enrichExistingFields([
        { name: 'batchCode', type: 'string', title: 'Mã lô thu hoạch', required: true, indexed: true },
        { name: 'name', type: 'string', title: 'Tên lô nguyên liệu', required: true },
        { name: 'harvestDate', type: 'date', title: 'Ngày thu hoạch', required: true },
        { name: 'weightKg', type: 'float', title: 'Khối lượng (kg)', required: true },
        { name: 'grade', type: 'string', title: 'Phân hạng', enumValues: ['A', 'B', 'C', 'rejected'] },
        { name: 'antibioticPass', type: 'boolean', title: 'Đạt test kháng sinh' },
        { name: 'brixOrSize', type: 'string', title: 'Độ Brix / Cỡ con' },
        { name: 'purchasePriceVndPerKg', type: 'float', title: 'Đơn giá thu mua (VND/kg)' },
        { name: 'status', type: 'string', title: 'Trạng thái lô', required: true, enumValues: ['registered', 'sampled', 'approved', 'in_production', 'rejected', 'settled'] },
        { name: 'farmSource', type: 'belongsTo', title: 'Vùng nuôi / trồng', target: 'latticeCustomFarmSources', foreignKey: 'farmSourceId' },
        { name: 'supplier', type: 'belongsTo', title: 'Nhà cung cấp / HTX', target: 'latticeCustomSuppliers', foreignKey: 'supplierId' },
        { name: 'sku', type: 'belongsTo', title: 'Sản phẩm SKU', target: 'latticeCustomProductCatalog', foreignKey: 'skuId' },
        { name: 'inspector', type: 'belongsTo', title: 'Kiểm nghiệm viên tiếp nhận', target: 'latticeEmployees', foreignKey: 'inspectorId' },
      ]),
    },
    {
      collectionName: 'latticeCustomFarmerSettlements',
      tier: 2,
      isEss: false,
      title: 'Quyết toán Thu mua Nông dân & HTX',
      description: 'Đối chiếu sản lượng thu hoạch, khấu trừ và phê duyệt thanh toán cho hộ nông dân và hợp tác xã.',
      fields: enrichExistingFields([
        { name: 'settlementCode', type: 'string', title: 'Mã phiếu quyết toán', required: true, indexed: true },
        { name: 'periodMonth', type: 'string', title: 'Kỳ quyết toán (YYYY-MM)', required: true },
        { name: 'totalWeightKg', type: 'float', title: 'Tổng khối lượng (kg)' },
        { name: 'totalAmountVnd', type: 'float', title: 'Tổng giá trị (VND)', required: true },
        { name: 'deductionVnd', type: 'float', title: 'Khấu trừ (VND)' },
        { name: 'netPayableVnd', type: 'float', title: 'Thực chi (VND)' },
        { name: 'status', type: 'string', title: 'Trạng thái quyết toán', required: true, enumValues: ['draft', 'pending_approval', 'approved', 'paid', 'disputed'] },
        { name: 'supplier', type: 'belongsTo', title: 'Hộ dân / Hợp tác xã', target: 'latticeCustomSuppliers', foreignKey: 'supplierId' },
        { name: 'harvestBatch', type: 'belongsTo', title: 'Lô thu hoạch', target: 'latticeCustomHarvestBatches', foreignKey: 'harvestBatchId' },
        { name: 'approver', type: 'belongsTo', title: 'Người phê duyệt', target: 'latticeEmployees', foreignKey: 'approverId' },
      ]),
    },
    {
      collectionName: 'latticeCustomColdEnergyLogs',
      tier: 2,
      isEss: false,
      title: 'Nhật ký Năng lượng Lạnh & Áp suất NH3',
      description: 'Giám sát suất tiêu hao điện kWh/tấn, nhiệt độ máy nén, áp suất NH3 và tự động phát hiện bất thường mở CMMS.',
      fields: enrichExistingFields([
        { name: 'logCode', type: 'string', title: 'Mã nhật ký điện lạnh', required: true, indexed: true },
        { name: 'loggedAt', type: 'datetime', title: 'Thời điểm ghi nhận', required: true },
        { name: 'kwhConsumed', type: 'float', title: 'Điện năng tiêu thụ (kWh)', required: true },
        { name: 'tonsProcessed', type: 'float', title: 'Sản lượng cấp đông (tấn)' },
        { name: 'kwhPerTon', type: 'float', title: 'Suất tiêu hao (kWh/tấn)' },
        { name: 'thresholdKwhPerTon', type: 'float', title: 'Ngưỡng chuẩn (kWh/tấn)' },
        { name: 'compressorTempC', type: 'float', title: 'Nhiệt độ máy nén (°C)' },
        { name: 'nh3PressureBar', type: 'float', title: 'Áp suất NH3 (bar)' },
        { name: 'anomalyFlag', type: 'boolean', title: 'Cờ bất thường năng lượng' },
        { name: 'status', type: 'string', title: 'Trạng thái vận hành', required: true, enumValues: ['normal', 'warning', 'critical_cmms_opened'] },
        { name: 'asset', type: 'belongsTo', title: 'Thiết bị / Cụm máy nén', target: 'latticeAssets', foreignKey: 'assetId' },
        { name: 'operator', type: 'belongsTo', title: 'Kỹ thuật viên ghi nhận', target: 'latticeEmployees', foreignKey: 'operatorId' },
      ]),
    },
    {
      collectionName: 'latticeCustomExportContracts',
      tier: 2,
      isEss: false,
      title: 'Hợp đồng Xuất khẩu Quốc tế',
      description: 'Quản lý hợp đồng xuất khẩu theo khu vực thị trường, Incoterms, lịch tàu ETD, giá vốn và biên lợi nhuận (ẩn với Sales).',
      fields: enrichExistingFields([
        { name: 'contractCode', type: 'string', title: 'Mã hợp đồng xuất khẩu', required: true, indexed: true },
        { name: 'name', type: 'string', title: 'Tên hợp đồng xuất khẩu', required: true },
        { name: 'marketZone', type: 'string', title: 'Thị trường', enumValues: ['EU', 'US', 'JP', 'KR', 'CN', 'VN'] },
        { name: 'incoterm', type: 'string', title: 'Incoterms', enumValues: ['CIF', 'FOB', 'CFR', 'DDP'] },
        { name: 'quantityKg', type: 'float', title: 'Sản lượng hợp đồng (kg)', required: true },
        { name: 'contractValueUsd', type: 'float', title: 'Giá trị hợp đồng (USD)', required: true },
        { name: 'unitCost', type: 'float', title: 'Giá vốn đơn vị (USD)' },
        { name: 'grossMargin', type: 'float', title: 'Biên lợi nhuận gộp (%)' },
        { name: 'etdDate', type: 'date', title: 'Ngày tàu chạy (ETD)' },
        { name: 'portOfLoading', type: 'string', title: 'Cảng xếp hàng (POL)' },
        { name: 'portOfDestination', type: 'string', title: 'Cảng đích (POD)' },
        { name: 'status', type: 'string', title: 'Trạng thái hợp đồng', required: true, enumValues: ['draft', 'active', 'in_fulfillment', 'shipped', 'completed', 'disputed'] },
        { name: 'buyer', type: 'belongsTo', title: 'Khách hàng nhập khẩu', target: 'latticeCustomBuyers', foreignKey: 'buyerId' },
        { name: 'sku', type: 'belongsTo', title: 'Sản phẩm SKU', target: 'latticeCustomProductCatalog', foreignKey: 'skuId' },
        { name: 'salesOwner', type: 'belongsTo', title: 'Chuyên viên kinh doanh phụ trách', target: 'latticeEmployees', foreignKey: 'salesOwnerId' },
      ]),
    },
    {
      collectionName: 'latticeCustomWorkOrders',
      tier: 2,
      isEss: false,
      legacyPackKey: 'cmms-maintenance',
      title: 'Lệnh Công việc Bảo trì Thiết bị OT (CMMS)',
      description: 'Lệnh bảo trì thiết bị chuỗi lạnh tương thích gói CMMS + mở rộng chi phí, nhà cung cấp phụ tùng và kỹ sư phụ trách.',
      fields: enrichExistingFields([
        { name: 'workOrderCode', type: 'string', title: 'Mã lệnh công việc', required: true, indexed: true },
        { name: 'title', type: 'string', title: 'Tiêu đề', required: true },
        { name: 'assetId', type: 'integer', title: 'ID Tài sản' },
        { name: 'deviceKey', type: 'string', title: 'Mã thiết bị', indexed: true },
        { name: 'priority', type: 'string', title: 'Độ ưu tiên', required: true, enumValues: ['low', 'medium', 'high', 'critical'] },
        { name: 'status', type: 'string', title: 'Trạng thái', required: true, enumValues: ['open', 'in_progress', 'completed', 'cancelled'] },
        { name: 'faultSummary', type: 'text', title: 'Tóm tắt sự cố' },
        { name: 'assignedRole', type: 'string', title: 'Vai trò phụ trách' },
        { name: 'dueAt', type: 'datetime', title: 'Hạn hoàn thành' },
        { name: 'estimatedCostVnd', type: 'float', title: 'Chi phí dự kiến (VND)' },
        { name: 'supplier', type: 'belongsTo', title: 'Nhà cung cấp vật tư / dịch vụ', target: 'latticeCustomSuppliers', foreignKey: 'supplierId' },
        { name: 'assignee', type: 'belongsTo', title: 'Kỹ sư OT phụ trách', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ]),
    },
    {
      collectionName: 'latticeCustomProductionRuns',
      tier: 3,
      isEss: false,
      title: 'Lệnh Sản xuất & Cấp đông IQF',
      description: 'Điều độ mẻ chế biến trên dây chuyền IQF/đóng gói, theo dõi định mức thu hồi (yieldPct) và nhiệt độ tâm sản phẩm.',
      fields: enrichExistingFields([
        { name: 'runCode', type: 'string', title: 'Mã lệnh sản xuất', required: true, indexed: true },
        { name: 'lineName', type: 'string', title: 'Tên dây chuyền', required: true },
        { name: 'inputWeightKg', type: 'float', title: 'Khối lượng đầu vào (kg)' },
        { name: 'outputWeightKg', type: 'float', title: 'Khối lượng đầu ra (kg)' },
        { name: 'yieldPct', type: 'float', title: 'Tỷ lệ thu hồi (%)' },
        { name: 'coreTempC', type: 'float', title: 'Nhiệt độ tâm (°C)' },
        { name: 'startedAt', type: 'datetime', title: 'Thời điểm bắt đầu' },
        { name: 'completedAt', type: 'datetime', title: 'Thời điểm kết thúc' },
        { name: 'status', type: 'string', title: 'Trạng thái mẻ', required: true, enumValues: ['planned', 'running', 'qa_hold', 'completed', 'cancelled'] },
        { name: 'harvestBatch', type: 'belongsTo', title: 'Lô thu hoạch đầu vào', target: 'latticeCustomHarvestBatches', foreignKey: 'harvestBatchId' },
        { name: 'sku', type: 'belongsTo', title: 'Sản phẩm SKU', target: 'latticeCustomProductCatalog', foreignKey: 'skuId' },
        { name: 'operator', type: 'belongsTo', title: 'Vận hành trưởng dây chuyền', target: 'latticeEmployees', foreignKey: 'operatorId' },
      ]),
    },
    {
      collectionName: 'latticeCustomLabInspections',
      tier: 3,
      isEss: false,
      title: 'Phiếu Kiểm nghiệm Lab, Vi sinh & Kháng sinh',
      description: 'Phân tích mẫu nguyên liệu, bán thành phẩm IQF, lô thành phẩm và vệ sinh xưởng theo chuẩn thị trường EU/US/JP/KR/CN.',
      fields: enrichExistingFields([
        { name: 'inspectionCode', type: 'string', title: 'Mã phiếu kiểm nghiệm', required: true, indexed: true },
        { name: 'sampleType', type: 'string', title: 'Loại mẫu kiểm nghiệm', required: true, enumValues: ['raw_harvest', 'in_process_iqf', 'finished_lot', 'water_ice', 'swab_hygiene'] },
        { name: 'targetMarket', type: 'string', title: 'Chuẩn thị trường', enumValues: ['EU', 'US', 'JP', 'KR', 'CN', 'VN'] },
        { name: 'antibioticPpb', type: 'float', title: 'Dư lượng kháng sinh (ppb)' },
        { name: 'microbeCfu', type: 'float', title: 'Vi sinh vật (CFU/g)' },
        { name: 'heavyMetalPpm', type: 'float', title: 'Kim loại nặng (ppm)' },
        { name: 'coreTempC', type: 'float', title: 'Nhiệt độ tâm mẫu (°C)' },
        { name: 'result', type: 'string', title: 'Kết quả kiểm nghiệm', required: true, enumValues: ['pending', 'pass', 'conditional', 'fail'] },
        { name: 'testedAt', type: 'datetime', title: 'Thời điểm kiểm nghiệm' },
        { name: 'notes', type: 'text', title: 'Ghi chú phòng Lab' },
        { name: 'harvestBatch', type: 'belongsTo', title: 'Lô thu hoạch', target: 'latticeCustomHarvestBatches', foreignKey: 'harvestBatchId' },
        { name: 'productionRun', type: 'belongsTo', title: 'Mẻ sản xuất IQF', target: 'latticeCustomProductionRuns', foreignKey: 'productionRunId' },
        { name: 'inspector', type: 'belongsTo', title: 'Kiểm nghiệm viên Lab', target: 'latticeEmployees', foreignKey: 'inspectorId' },
      ]),
    },
    {
      collectionName: 'latticeCustomQaDeviations',
      tier: 3,
      isEss: false,
      title: 'Sai lệch Chất lượng HACCP & Hành động CAPA',
      description: 'Quản lý sai lệch quá nhiệt, vi sinh, kháng sinh, nhãn mác và vi phạm MKT kèm hành động khắc phục phòng ngừa CAPA.',
      fields: enrichExistingFields([
        { name: 'capaCode', type: 'string', title: 'Mã hồ sơ CAPA', required: true, indexed: true },
        { name: 'title', type: 'string', title: 'Tiêu đề sai lệch', required: true },
        { name: 'deviationType', type: 'string', title: 'Loại sai lệch HACCP', required: true, enumValues: ['cold_excursion', 'microbe_exceed', 'antibiotic_detect', 'labeling', 'hygiene', 'mkt_breach'] },
        { name: 'severity', type: 'string', title: 'Mức độ nghiêm trọng', required: true, enumValues: ['minor', 'major', 'critical'] },
        { name: 'lotCode', type: 'string', title: 'Mã lô hàng ảnh hưởng', indexed: true },
        { name: 'rootCause', type: 'text', title: 'Nguyên nhân gốc' },
        { name: 'correctiveAction', type: 'text', title: 'Hành động khắc phục' },
        { name: 'preventiveAction', type: 'text', title: 'Hành động phòng ngừa' },
        { name: 'dueDate', type: 'date', title: 'Hạn hoàn thành CAPA' },
        { name: 'status', type: 'string', title: 'Trạng thái CAPA', required: true, enumValues: ['open', 'investigating', 'capa_planned', 'verified', 'closed'] },
        { name: 'productionRun', type: 'belongsTo', title: 'Mẻ sản xuất liên quan', target: 'latticeCustomProductionRuns', foreignKey: 'productionRunId' },
        { name: 'incidentCase', type: 'belongsTo', title: 'Sự cố IoT liên quan', target: 'latticeIncidentCases', foreignKey: 'incidentCaseId' },
        { name: 'owner', type: 'belongsTo', title: 'Chủ trì xử lý CAPA', target: 'latticeEmployees', foreignKey: 'ownerId' },
      ]),
    },
    {
      collectionName: 'latticeCustomCustomsDocs',
      tier: 3,
      isEss: false,
      title: 'Bộ Chứng từ Hải quan, C/O & Kiểm dịch',
      description: 'Hồ sơ tờ khai hải quan, C/O EUR.1, chứng thư kiểm dịch, vận đơn B/L, số container lạnh và niêm phong PKI Merkle.',
      fields: enrichExistingFields([
        { name: 'docCode', type: 'string', title: 'Mã chứng từ hải quan', required: true, indexed: true },
        { name: 'docType', type: 'string', title: 'Loại chứng từ', required: true, enumValues: ['customs_declaration', 'co_eur1', 'health_cert', 'bill_of_lading', 'phytosanitary'] },
        { name: 'containerNo', type: 'string', title: 'Số container lạnh', indexed: true },
        { name: 'sealNo', type: 'string', title: 'Số seal hải quan / hãng tàu' },
        { name: 'vesselName', type: 'string', title: 'Tên tàu biển' },
        { name: 'pkiMerkleHash', type: 'string', title: 'Mã băm niêm phong PKI Merkle' },
        { name: 'status', type: 'string', title: 'Trạng thái thông quan', required: true, enumValues: ['draft', 'submitted', 'cleared', 'released', 'held'] },
        { name: 'exportContract', type: 'belongsTo', title: 'Hợp đồng xuất khẩu', target: 'latticeCustomExportContracts', foreignKey: 'exportContractId' },
        { name: 'order', type: 'belongsTo', title: 'Đơn vận chuyển chuỗi lạnh', target: 'latticeOrders', foreignKey: 'orderId' },
        { name: 'owner', type: 'belongsTo', title: 'Chuyên viên chứng từ phụ trách', target: 'latticeEmployees', foreignKey: 'ownerId' },
      ]),
    },
    {
      collectionName: 'latticeCustomPartnerClaims',
      tier: 3,
      isEss: false,
      legacyPackKey: 'coldchain-partner-settlement',
      title: 'Hồ sơ Đối soát & Bồi thường Đối tác Chuỗi lạnh',
      description: 'Hồ sơ đối soát và bồi thường sự cố chuỗi lạnh tương thích gói settlement + liên kết khách hàng và hợp đồng xuất khẩu.',
      fields: enrichExistingFields([
        { name: 'claimCode', type: 'string', title: 'Mã hồ sơ', required: true, indexed: true },
        { name: 'partnerCode', type: 'string', title: 'Mã đối tác', required: true, indexed: true },
        { name: 'status', type: 'string', title: 'Trạng thái hồ sơ', required: true, enumValues: ['open', 'acknowledged', 'approved', 'settled', 'rejected', 'disputed', 'resolved'] },
        { name: 'settlementStatus', type: 'string', title: 'Trạng thái thanh toán', required: true, enumValues: ['pending', 'in_review', 'approved', 'settled', 'rejected', 'disputed'] },
        { name: 'settlementTier', type: 'string', title: 'Hạng mức bồi thường', enumValues: ['standard', 'escalated', 'critical'] },
        { name: 'settlementAmountVnd', type: 'float', title: 'Số tiền bồi thường (VND)' },
        { name: 'settlementRatePct', type: 'float', title: 'Tỷ lệ bồi thường (%)' },
        { name: 'claimAmountVnd', type: 'float', title: 'Giá trị yêu cầu (VND)' },
        { name: 'riskScore', type: 'integer', title: 'Điểm rủi ro' },
        { name: 'severity', type: 'string', title: 'Mức độ nghiêm trọng', enumValues: ['low', 'normal', 'medium', 'high', 'urgent', 'critical'] },
        { name: 'partnerEmail', type: 'string', title: 'Email đối tác' },
        { name: 'lotCode', type: 'string', title: 'Mã lô hàng', indexed: true },
        { name: 'assetId', type: 'integer', title: 'ID Tài sản' },
        { name: 'sourceCollection', type: 'string', title: 'Bảng nguồn' },
        { name: 'sourceRecordId', type: 'integer', title: 'ID Bản ghi nguồn' },
        { name: 'externalAppSource', type: 'string', title: 'Nguồn ứng dụng ngoài' },
        { name: 'partnerReference', type: 'string', title: 'Mã tham chiếu đối tác' },
        { name: 'partnerDecisionAt', type: 'datetime', title: 'Thời điểm đối tác duyệt' },
        { name: 'resolutionNote', type: 'text', title: 'Ghi chú xử lý' },
        { name: 'externalExecutionId', type: 'string', title: 'ID Phiên Thực thi Ngoài' },
        { name: 'merkleRoot', type: 'string', title: 'PKI Merkle Root' },
        { name: 'orionEntityId', type: 'string', title: 'Entity ID Orion-LD' },
        { name: 'buyer', type: 'belongsTo', title: 'Khách hàng nhập khẩu', target: 'latticeCustomBuyers', foreignKey: 'buyerId' },
        { name: 'exportContract', type: 'belongsTo', title: 'Hợp đồng xuất khẩu', target: 'latticeCustomExportContracts', foreignKey: 'exportContractId' },
      ]),
    },
    {
      collectionName: 'latticeCustomInvoices',
      tier: 3,
      isEss: false,
      title: 'Hóa đơn Xuất khẩu & Công nợ AR/AP',
      description: 'Quản lý hóa đơn phải thu xuất khẩu (AR_EXPORT) và phải trả nông dân/CMMS/vận tải (AP_FARMER/AP_CMMS/AP_LOGISTICS) có chữ ký PKI.',
      fields: enrichExistingFields([
        { name: 'invoiceCode', type: 'string', title: 'Số hóa đơn', required: true, indexed: true },
        { name: 'invoiceType', type: 'string', title: 'Loại hóa đơn', required: true, enumValues: ['AR_EXPORT', 'AP_FARMER', 'AP_CMMS', 'AP_LOGISTICS'] },
        { name: 'currency', type: 'string', title: 'Tiền tệ', required: true, enumValues: ['VND', 'USD', 'EUR'] },
        { name: 'amount', type: 'float', title: 'Giá trị nguyên tệ', required: true },
        { name: 'amountVnd', type: 'float', title: 'Giá trị quy đổi (VND)', required: true },
        { name: 'issuedDate', type: 'date', title: 'Ngày phát hành', required: true },
        { name: 'dueDate', type: 'date', title: 'Hạn thanh toán' },
        { name: 'pkiSignatureHash', type: 'string', title: 'Chữ ký số PKI Ed25519' },
        { name: 'status', type: 'string', title: 'Trạng thái hóa đơn', required: true, enumValues: ['draft', 'issued', 'approved', 'paid', 'overdue', 'disputed'] },
        { name: 'exportContract', type: 'belongsTo', title: 'Hợp đồng xuất khẩu', target: 'latticeCustomExportContracts', foreignKey: 'exportContractId' },
        { name: 'supplier', type: 'belongsTo', title: 'Nhà cung cấp / HTX', target: 'latticeCustomSuppliers', foreignKey: 'supplierId' },
        { name: 'workOrder', type: 'belongsTo', title: 'Lệnh bảo trì CMMS', target: 'latticeCustomWorkOrders', foreignKey: 'workOrderId' },
        { name: 'owner', type: 'belongsTo', title: 'Kế toán viên phụ trách', target: 'latticeEmployees', foreignKey: 'ownerId' },
      ]),
    },
    {
      collectionName: 'latticeCustomExpenseClaims',
      tier: 4,
      isEss: true,
      title: 'Đề nghị Thanh toán & Hoàn ứng Cá nhân',
      description: 'Nhân viên và tài xế gửi đề nghị hoàn ứng nhiên liệu, phí cảng, công tác phí, BHLĐ kho lạnh và gửi mẫu kiểm nghiệm.',
      fields: enrichExistingFields([
        { name: 'claimCode', type: 'string', title: 'Mã đề nghị thanh toán', required: true, indexed: true },
        { name: 'category', type: 'string', title: 'Hạng mục chi phí', required: true, enumValues: ['fuel', 'port_fee', 'per_diem', 'cold_ppe', 'sample_courier', 'other'] },
        { name: 'title', type: 'string', title: 'Nội dung chi phí', required: true },
        { name: 'amountVnd', type: 'float', title: 'Số tiền đề nghị (VND)', required: true },
        { name: 'expenseDate', type: 'date', title: 'Ngày phát sinh', required: true },
        { name: 'receiptRef', type: 'string', title: 'Số hóa đơn / biên lai' },
        { name: 'status', type: 'string', title: 'Trạng thái phê duyệt', required: true, enumValues: ['draft', 'submitted', 'mgr_approved', 'finance_approved', 'paid', 'rejected'] },
        { name: 'requester', type: 'belongsTo', title: 'Người yêu cầu / Nhân sự', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Người xử lý / Phê duyệt', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ]),
    },
    {
      collectionName: 'latticeCustomPayslips',
      tier: 4,
      isEss: true,
      title: 'Phiếu lương & Thu nhập Cá nhân',
      description: 'Phiếu lương kỳ tháng gồm lương cơ bản, phụ cấp kho lạnh, tăng ca, thưởng, khấu trừ BHXH, thuế TNCN và thực lĩnh.',
      fields: enrichExistingFields([
        { name: 'payslipCode', type: 'string', title: 'Mã phiếu lương', required: true, indexed: true },
        { name: 'periodMonth', type: 'string', title: 'Kỳ lương (YYYY-MM)', required: true, indexed: true },
        { name: 'baseSalaryVnd', type: 'float', title: 'Lương cơ bản (VND)', required: true },
        { name: 'coldAllowanceVnd', type: 'float', title: 'Phụ cấp kho lạnh (VND)' },
        { name: 'overtimeVnd', type: 'float', title: 'Lương tăng ca (VND)' },
        { name: 'bonusVnd', type: 'float', title: 'Thưởng năng suất (VND)' },
        { name: 'bhxhDeductionVnd', type: 'float', title: 'Khấu trừ BHXH (VND)' },
        { name: 'pitTaxVnd', type: 'float', title: 'Thuế TNCN (VND)' },
        { name: 'netPayVnd', type: 'float', title: 'Thực lĩnh (VND)', required: true },
        { name: 'status', type: 'string', title: 'Trạng thái phiếu lương', required: true, enumValues: ['draft', 'confirmed', 'paid'] },
        { name: 'requester', type: 'belongsTo', title: 'Người yêu cầu / Nhân sự', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Người xử lý / Phê duyệt', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ]),
    },
    {
      collectionName: 'latticeCustomInsuranceBenefits',
      tier: 4,
      isEss: true,
      title: 'Bảo hiểm Xã hội, Sức khỏe & Phụ cấp Lạnh',
      description: 'Hồ sơ số sổ BHXH, thẻ BHYT, bậc độc hại kho lạnh/NH3, mức phụ cấp hàng tháng và lịch khám sức khỏe định kỳ.',
      fields: enrichExistingFields([
        { name: 'benefitCode', type: 'string', title: 'Mã hồ sơ phúc lợi', required: true, indexed: true },
        { name: 'socialInsuranceNo', type: 'string', title: 'Số sổ BHXH' },
        { name: 'healthInsuranceNo', type: 'string', title: 'Số thẻ BHYT' },
        { name: 'coldHazardTier', type: 'string', title: 'Bậc phụ cấp môi trường lạnh', enumValues: ['none', 'chilled_0c', 'frozen_minus18c', 'nh3_plant'] },
        { name: 'monthlyAllowanceVnd', type: 'float', title: 'Phụ cấp hàng tháng (VND)' },
        { name: 'healthCheckDueDate', type: 'date', title: 'Hạn khám sức khỏe định kỳ' },
        { name: 'status', type: 'string', title: 'Trạng thái', required: true, enumValues: ['active', 'pending_renewal', 'inactive'] },
        { name: 'requester', type: 'belongsTo', title: 'Người yêu cầu / Nhân sự', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Người xử lý / Phê duyệt', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ]),
    },
    {
      collectionName: 'latticeCustomAttendanceShifts',
      tier: 4,
      isEss: true,
      title: 'Chấm công & Phân ca Nhà máy / Kho lạnh',
      description: 'Lịch phân ca ngày/chiều/đêm và chuyến xe reefer kèm thời điểm vào/ra ca và giờ tăng ca.',
      fields: enrichExistingFields([
        { name: 'shiftCode', type: 'string', title: 'Mã phân ca', required: true, indexed: true },
        { name: 'workDate', type: 'date', title: 'Ngày làm việc', required: true },
        { name: 'shiftType', type: 'string', title: 'Loại ca làm việc', required: true, enumValues: ['day_06_14', 'afternoon_14_22', 'night_22_06', 'reefer_trip'] },
        { name: 'checkInAt', type: 'datetime', title: 'Giờ vào ca' },
        { name: 'checkOutAt', type: 'datetime', title: 'Giờ ra ca' },
        { name: 'overtimeHours', type: 'float', title: 'Số giờ tăng ca' },
        { name: 'status', type: 'string', title: 'Trạng thái chấm công', required: true, enumValues: ['scheduled', 'checked_in', 'completed', 'late', 'absent'] },
        { name: 'requester', type: 'belongsTo', title: 'Người yêu cầu / Nhân sự', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Người xử lý / Phê duyệt', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ]),
    },
    {
      collectionName: 'latticeCustomLeaveRequests',
      tier: 4,
      isEss: true,
      title: 'Đơn Nghỉ phép, Nghỉ bù & Công tác',
      description: 'Đăng ký nghỉ phép năm, nghỉ ốm, nghỉ bù, công tác vùng nuôi/cảng và theo dõi phê duyệt 2 cấp (Quản lý -> HR).',
      fields: enrichExistingFields([
        { name: 'leaveCode', type: 'string', title: 'Mã đơn nghỉ phép', required: true, indexed: true },
        { name: 'leaveType', type: 'string', title: 'Loại hình nghỉ', required: true, enumValues: ['annual', 'sick', 'comp_off', 'business_trip', 'unpaid'] },
        { name: 'startDate', type: 'date', title: 'Từ ngày', required: true },
        { name: 'endDate', type: 'date', title: 'Đến ngày', required: true },
        { name: 'daysCount', type: 'float', title: 'Số ngày nghỉ', required: true },
        { name: 'reason', type: 'text', title: 'Lý do nghỉ phép', required: true },
        { name: 'status', type: 'string', title: 'Trạng thái duyệt', required: true, enumValues: ['draft', 'submitted', 'mgr_approved', 'hr_approved', 'rejected'] },
        { name: 'requester', type: 'belongsTo', title: 'Người yêu cầu / Nhân sự', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Người xử lý / Phê duyệt', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ]),
    },
    {
      collectionName: 'latticeCustomWorkerSupport',
      tier: 4,
      isEss: true,
      title: 'Hỗ trợ Đời sống Công nhân & BHLĐ Lạnh',
      description: 'Tiếp nhận yêu cầu cấp đồ lạnh -18°C, xe đưa rước, nhà lưu trú, tạm ứng lương, hỗ trợ y tế và kiến nghị công nhân.',
      fields: enrichExistingFields([
        { name: 'ticketCode', type: 'string', title: 'Mã yêu cầu hỗ trợ', required: true, indexed: true },
        { name: 'supportType', type: 'string', title: 'Loại hỗ trợ', required: true, enumValues: ['cold_ppe_minus18', 'shuttle_bus', 'dormitory', 'salary_advance', 'medical_aid', 'grievance'] },
        { name: 'title', type: 'string', title: 'Tiêu đề yêu cầu', required: true },
        { name: 'details', type: 'text', title: 'Mô tả chi tiết' },
        { name: 'priority', type: 'string', title: 'Độ ưu tiên', required: true, enumValues: ['low', 'normal', 'high', 'urgent'] },
        { name: 'status', type: 'string', title: 'Trạng thái xử lý', required: true, enumValues: ['open', 'in_review', 'fulfilled', 'rejected'] },
        { name: 'requester', type: 'belongsTo', title: 'Người yêu cầu / Nhân sự', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Người xử lý / Phê duyệt', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ]),
    },
    {
      collectionName: 'latticeCustomTrainingHse',
      tier: 4,
      isEss: true,
      title: 'Đào tạo An toàn HSE, NH3 & Chứng chỉ Nghề',
      description: 'Theo dõi chứng chỉ an toàn NH3, HACCP, bằng lái container FC, chứng chỉ xe nâng kho lạnh, sơ cấp cứu và GMP.',
      fields: enrichExistingFields([
        { name: 'certCode', type: 'string', title: 'Mã chứng chỉ HSE', required: true, indexed: true },
        { name: 'certType', type: 'string', title: 'Loại chứng chỉ', required: true, enumValues: ['nh3_safety', 'haccp_food_safety', 'fc_container_license', 'forklift_cold', 'first_aid', 'gmp_hygiene'] },
        { name: 'certName', type: 'string', title: 'Tên chứng chỉ / khóa đào tạo', required: true },
        { name: 'issuedDate', type: 'date', title: 'Ngày cấp', required: true },
        { name: 'expiryDate', type: 'date', title: 'Ngày hết hạn', required: true, indexed: true },
        { name: 'daysUntilExpiry', type: 'integer', title: 'Số ngày còn lại' },
        { name: 'status', type: 'string', title: 'Trạng thái hiệu lực', required: true, enumValues: ['valid', 'expiring_soon', 'expired', 'renewing'] },
        { name: 'requester', type: 'belongsTo', title: 'Người yêu cầu / Nhân sự', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Người xử lý / Phê duyệt', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ]),
    },
    {
      collectionName: 'latticeCustomPersonalTrackers',
      tier: 4,
      isEss: true,
      title: 'Bảng Theo dõi Cá nhân, KPI & Bàn giao Ca',
      description: 'Checklist hằng ngày, nhật ký chuyến xe, ghi chú KPI và bàn giao ca làm việc cá nhân.',
      fields: enrichExistingFields([
        { name: 'trackerCode', type: 'string', title: 'Mã đầu việc cá nhân', required: true, indexed: true },
        { name: 'title', type: 'string', title: 'Tiêu đề công việc', required: true },
        { name: 'category', type: 'string', title: 'Phân loại', required: true, enumValues: ['daily_checklist', 'trip_log', 'kpi_note', 'shift_handover'] },
        { name: 'dueDate', type: 'date', title: 'Hạn hoàn thành' },
        { name: 'progressPct', type: 'integer', title: 'Tiến độ (%)' },
        { name: 'notes', type: 'text', title: 'Ghi chú thực hiện' },
        { name: 'status', type: 'string', title: 'Trạng thái', required: true, enumValues: ['todo', 'in_progress', 'done'] },
        { name: 'requester', type: 'belongsTo', title: 'Người yêu cầu / Nhân sự', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Người xử lý / Phê duyệt', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ]),
    },
  ];

  // ── 11 Exact New Custom Collections (#24–#34) ──
  const new11 = [
    {
      collectionName: 'latticeCustomAnnouncements',
      tier: 'custom',
      isEss: false,
      title: 'Bản tin & Thông báo Tập đoàn',
      description: 'Kênh truyền thông nội bộ tập đoàn: tin công ty, chính sách nhân sự, cảnh báo an toàn HSE, thông báo CNTT và sự kiện.',
      fields: [
        { name: 'code', type: 'string', title: 'Mã bản tin', required: true, indexed: true },
        { name: 'title', type: 'string', title: 'Tiêu đề bản tin', required: true },
        selectField('category', 'Chuyên mục', ['company_news', 'hr_policy', 'hse_alert', 'it_notice', 'event'], { required: true }),
        selectField('priority', 'Mức độ ưu tiên', ['normal', 'important', 'urgent'], { required: true }),
        selectField('status', 'Trạng thái', ['draft', 'published', 'archived'], { required: true }),
        { name: 'pinned', type: 'boolean', title: 'Ghim đầu trang' },
        { name: 'publishAt', type: 'datetime', title: 'Thời điểm phát hành' },
        { name: 'expiresAt', type: 'datetime', title: 'Thời điểm hết hạn' },
        { name: 'summary', type: 'string', title: 'Tóm tắt ngắn' },
        { name: 'content', type: 'text', title: 'Nội dung chi tiết' },
        { name: 'department', type: 'belongsTo', title: 'Phòng ban phát hành', target: 'latticeDepartments', foreignKey: 'departmentId' },
        { name: 'requester', type: 'belongsTo', title: 'Người đăng tin', target: 'latticeEmployees', foreignKey: 'requesterId' },
      ],
    },
    {
      collectionName: 'latticeCustomResourceBookings',
      tier: 'custom',
      isEss: false,
      title: 'Đặt Phòng họp, Xe công tác & Suất ăn',
      description: 'Đặt phòng họp, xe công tác, đăng ký cơm ca và thẻ khách ra vào cổng dùng chung toàn tập đoàn.',
      fields: [
        { name: 'code', type: 'string', title: 'Mã đặt chỗ', required: true, indexed: true },
        { name: 'title', type: 'string', title: 'Nội dung đặt chỗ', required: true },
        selectField('resourceType', 'Loại tài nguyên', ['meeting_room', 'company_car', 'canteen_meal', 'guest_pass'], { required: true }),
        { name: 'resourceName', type: 'string', title: 'Tên phòng / xe / suất ăn', required: true },
        { name: 'startAt', type: 'datetime', title: 'Thời gian bắt đầu', required: true },
        { name: 'endAt', type: 'datetime', title: 'Thời gian kết thúc', required: true },
        { name: 'attendeesCount', type: 'integer', title: 'Số người / suất' },
        { name: 'locationNote', type: 'string', title: 'Địa điểm / Tuyến đi' },
        { name: 'purpose', type: 'text', title: 'Mục đích sử dụng' },
        selectField('status', 'Trạng thái', ['draft', 'submitted', 'approved', 'completed', 'cancelled'], { required: true }),
        { name: 'requester', type: 'belongsTo', title: 'Người đặt chỗ', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Điều phối hành chính', target: 'latticeEmployees', foreignKey: 'assigneeId' },
        { name: 'department', type: 'belongsTo', title: 'Phòng ban sử dụng', target: 'latticeDepartments', foreignKey: 'departmentId' },
      ],
    },
    {
      collectionName: 'latticeCustomItAssets',
      tier: 'custom',
      isEss: true,
      title: 'Tài sản CNTT, Thiết bị & BHLĐ Cấp phát',
      description: 'Quản lý laptop, máy quét mã vạch, bộ đàm kho lạnh, bản quyền phần mềm, bộ đồ lạnh -18°C và GPS xe (ESS own-scoped).',
      fields: [
        { name: 'code', type: 'string', title: 'Mã tài sản CNTT', required: true, indexed: true },
        { name: 'assetName', type: 'string', title: 'Tên tài sản / thiết bị', required: true },
        selectField('category', 'Nhóm thiết bị', ['laptop', 'barcode_scanner', 'radio_coldroom', 'software_license', 'ppe_cold_kit', 'vehicle_gps'], { required: true }),
        { name: 'serialNo', type: 'string', title: 'Số Serial / License Key', indexed: true },
        { name: 'modelSpec', type: 'string', title: 'Cấu hình / Quy cách' },
        selectField('status', 'Trạng thái cấp phát', ['in_stock', 'assigned', 'maintenance', 'retired'], { required: true }),
        { name: 'assignedAt', type: 'datetime', title: 'Ngày bàn giao' },
        { name: 'warrantyEndDate', type: 'datetime', title: 'Hạn bảo hành / gia hạn' },
        { name: 'purchaseCostVnd', type: 'float', title: 'Nguyên giá (VND)' },
        { name: 'conditionNote', type: 'string', title: 'Ghi chú tình trạng' },
        { name: 'requester', type: 'belongsTo', title: 'Nhân sự đang giữ thiết bị', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Chuyên viên IT quản lý', target: 'latticeEmployees', foreignKey: 'assigneeId' },
        { name: 'department', type: 'belongsTo', title: 'Phòng ban sử dụng', target: 'latticeDepartments', foreignKey: 'departmentId' },
      ],
    },
    {
      collectionName: 'latticeCustomCrmLeads',
      tier: 'custom',
      isEss: false,
      title: 'Phễu Khách hàng & Cơ hội Bán hàng CRM',
      description: 'Theo dõi khách hàng tiềm năng đa kênh (siêu thị nội địa, nhà phân phối, HORECA, xuất khẩu EU/JP/US) và tỷ lệ chốt.',
      fields: [
        { name: 'code', type: 'string', title: 'Mã cơ hội CRM', required: true, indexed: true },
        { name: 'leadName', type: 'string', title: 'Tên cơ hội bán hàng', required: true },
        { name: 'companyName', type: 'string', title: 'Tên doanh nghiệp / đối tác', required: true },
        { name: 'contactName', type: 'string', title: 'Người liên hệ' },
        { name: 'contactPhone', type: 'string', title: 'Số điện thoại' },
        selectField('channel', 'Kênh bán hàng', ['domestic_supermarket', 'distributor', 'horeca', 'export_eu', 'export_jp', 'export_us'], { required: true }),
        { name: 'productInterest', type: 'string', title: 'Dòng sản phẩm quan tâm' },
        selectField('stage', 'Giai đoạn phễu CRM', ['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost'], { required: true }),
        { name: 'estimatedValueVnd', type: 'float', title: 'Giá trị ước tính (VND)' },
        { name: 'probabilityPct', type: 'integer', title: 'Xác suất thành công (%)' },
        { name: 'expectedCloseDate', type: 'datetime', title: 'Ngày dự kiến chốt' },
        { name: 'nextAction', type: 'string', title: 'Hành động tiếp theo' },
        { name: 'assignee', type: 'belongsTo', title: 'Chuyên viên kinh doanh phụ trách', target: 'latticeEmployees', foreignKey: 'assigneeId' },
        { name: 'requester', type: 'belongsTo', title: 'Người tạo cơ hội', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'department', type: 'belongsTo', title: 'Phòng kinh doanh', target: 'latticeDepartments', foreignKey: 'departmentId' },
      ],
    },
    {
      collectionName: 'latticeCustomSalesQuotes',
      tier: 'custom',
      isEss: false,
      title: 'Báo giá & Đơn đặt hàng B2B',
      description: 'Lập và phê duyệt báo giá nội địa B2B, xuất khẩu FOB/CIF đa tiền tệ gắn phễu CRM và danh bạ khách mua.',
      fields: [
        { name: 'code', type: 'string', title: 'Mã báo giá', required: true, indexed: true },
        { name: 'quoteTitle', type: 'string', title: 'Tiêu đề báo giá', required: true },
        { name: 'buyerName', type: 'string', title: 'Tên khách mua', required: true },
        selectField('channel', 'Kênh báo giá', ['domestic_b2b', 'export_fob', 'export_cif'], { required: true }),
        selectField('currency', 'Loại tiền tệ', ['VND', 'USD', 'EUR', 'JPY'], { required: true }),
        { name: 'totalAmount', type: 'float', title: 'Tổng giá trị nguyên tệ', required: true },
        { name: 'totalAmountVnd', type: 'float', title: 'Quy đổi (VND)' },
        { name: 'validUntil', type: 'datetime', title: 'Hiệu lực đến ngày' },
        { name: 'paymentTerms', type: 'string', title: 'Điều khoản thanh toán' },
        { name: 'deliveryWindow', type: 'string', title: 'Thời gian giao hàng' },
        selectField('status', 'Trạng thái báo giá', ['draft', 'submitted', 'approved', 'sent', 'accepted', 'rejected'], { required: true }),
        { name: 'notes', type: 'text', title: 'Ghi chú báo giá' },
        { name: 'lead', type: 'belongsTo', title: 'Cơ hội CRM liên quan', target: 'latticeCustomCrmLeads', foreignKey: 'leadId' },
        { name: 'buyer', type: 'belongsTo', title: 'Khách hàng B2B / Quốc tế', target: 'latticeCustomBuyers', foreignKey: 'buyerId' },
        { name: 'requester', type: 'belongsTo', title: 'Người lập báo giá', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Người duyệt / phụ trách', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ],
    },
    {
      collectionName: 'latticeCustomCorporateContracts',
      tier: 'custom',
      isEss: false,
      title: 'Sổ cái Hợp đồng Toàn Tập đoàn',
      description: 'Quản lý tập trung hợp đồng lao động, thu mua HTX, xuất khẩu, thuê kho lạnh, dịch vụ CNTT và 3PL kèm cảnh báo gia hạn.',
      fields: [
        { name: 'code', type: 'string', title: 'Số hợp đồng', required: true, indexed: true },
        { name: 'contractTitle', type: 'string', title: 'Tên hợp đồng', required: true },
        selectField('contractType', 'Loại hợp đồng', ['labor', 'supplier_htx', 'export_sales', 'cold_lease', 'it_service', 'logistics_3pl'], { required: true }),
        { name: 'counterparty', type: 'string', title: 'Đối tác ký kết', required: true },
        { name: 'contractValueVnd', type: 'float', title: 'Giá trị hợp đồng (VND)' },
        { name: 'startDate', type: 'datetime', title: 'Ngày hiệu lực', required: true },
        { name: 'endDate', type: 'datetime', title: 'Ngày hết hạn', required: true },
        { name: 'renewalAlertDays', type: 'integer', title: 'Số ngày cảnh báo gia hạn' },
        selectField('riskLevel', 'Mức độ rủi ro', ['low', 'medium', 'high', 'critical'], { required: true }),
        selectField('status', 'Trạng thái hợp đồng', ['draft', 'legal_review', 'active', 'expiring_soon', 'expired', 'terminated'], { required: true }),
        { name: 'keyTerms', type: 'text', title: 'Điều khoản trọng yếu & SLA' },
        { name: 'department', type: 'belongsTo', title: 'Phòng ban chủ quản', target: 'latticeDepartments', foreignKey: 'departmentId' },
        { name: 'requester', type: 'belongsTo', title: 'Người trình ký', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Chuyên viên pháp chế phụ trách', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ],
    },
    {
      collectionName: 'latticeCustomComplianceLicenses',
      tier: 'custom',
      isEss: false,
      title: 'Giấy phép, Chứng nhận & Tuân thủ Pháp lý',
      description: 'Sổ đăng ký chứng nhận quốc tế (ASC, BAP, GlobalGAP, HACCP, ISO22000), PCCC, ĐTM môi trường, mã vùng trồng và ATTP.',
      fields: [
        { name: 'code', type: 'string', title: 'Mã hồ sơ chứng nhận', required: true, indexed: true },
        { name: 'licenseName', type: 'string', title: 'Tên giấy phép / chứng nhận', required: true },
        selectField('standardType', 'Chuẩn chứng nhận', ['ASC', 'BAP', 'GlobalGAP', 'HACCP', 'ISO22000', 'PCCC', 'EIA_Env', 'FarmCode', 'FoodSafety'], { required: true }),
        { name: 'certificateNo', type: 'string', title: 'Số giấy chứng nhận', required: true },
        { name: 'issuingAuthority', type: 'string', title: 'Cơ quan / Tổ chức cấp' },
        { name: 'issueDate', type: 'datetime', title: 'Ngày cấp' },
        { name: 'expiryDate', type: 'datetime', title: 'Ngày hết hạn', required: true },
        { name: 'auditScore', type: 'float', title: 'Điểm đánh giá audit' },
        selectField('status', 'Trạng thái hiệu lực', ['valid', 'expiring_soon', 'audit_pending', 'suspended'], { required: true }),
        { name: 'nextAuditNote', type: 'text', title: 'Ghi chú kỳ đánh giá tới' },
        { name: 'department', type: 'belongsTo', title: 'Phòng ban phụ trách', target: 'latticeDepartments', foreignKey: 'departmentId' },
        { name: 'location', type: 'belongsTo', title: 'Cơ sở / Nhà máy / Vùng nuôi', target: 'latticeLocations', foreignKey: 'locationId' },
        { name: 'assignee', type: 'belongsTo', title: 'Cán bộ tuân thủ phụ trách', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ],
    },
    {
      collectionName: 'latticeCustomRecruitmentOpenings',
      tier: 'custom',
      isEss: false,
      title: 'Tuyển dụng, Ứng viên & Onboarding',
      description: 'Quản lý yêu cầu tuyển dụng, phễu ứng viên và onboarding nhân sự mới (trường salaryBandVnd được khóa chặt theo RBAC).',
      fields: [
        { name: 'code', type: 'string', title: 'Mã đợt tuyển dụng', required: true, indexed: true },
        { name: 'positionTitle', type: 'string', title: 'Vị trí tuyển dụng', required: true },
        { name: 'workSite', type: 'string', title: 'Địa điểm làm việc' },
        selectField('employmentType', 'Loại hình hợp đồng', ['full_time', 'shift_worker', 'seasonal', 'intern'], { required: true }),
        selectField('hiringStage', 'Giai đoạn tuyển dụng', ['open', 'screening', 'interview', 'offer', 'onboarding', 'closed'], { required: true }),
        { name: 'headcount', type: 'integer', title: 'Chỉ tiêu cần tuyển' },
        { name: 'filledCount', type: 'integer', title: 'Đã tuyển được' },
        { name: 'candidateName', type: 'string', title: 'Tên ứng viên trọng tâm' },
        { name: 'candidatePhone', type: 'string', title: 'Số điện thoại ứng viên' },
        { name: 'salaryBandVnd', type: 'float', title: 'Khung lương dự kiến (VND)' },
        { name: 'targetStartDate', type: 'datetime', title: 'Ngày dự kiến nhận việc' },
        { name: 'notes', type: 'text', title: 'Ghi chú tuyển dụng' },
        { name: 'department', type: 'belongsTo', title: 'Phòng ban yêu cầu', target: 'latticeDepartments', foreignKey: 'departmentId' },
        { name: 'requester', type: 'belongsTo', title: 'Trưởng bộ phận đề xuất', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Chuyên viên tuyển dụng HR', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ],
    },
    {
      collectionName: 'latticeCustomDepartmentBudgets',
      tier: 'custom',
      isEss: false,
      title: 'Ngân sách Phòng ban & Kế hoạch Chi tiêu',
      description: 'Lập kế hoạch ngân sách quý/năm theo khoản mục chi phí, theo dõi cam kết chi, thực chi và cảnh báo vượt định mức.',
      fields: [
        { name: 'code', type: 'string', title: 'Mã ngân sách', required: true, indexed: true },
        { name: 'budgetTitle', type: 'string', title: 'Tên gói ngân sách', required: true },
        selectField('fiscalPeriod', 'Kỳ ngân sách', ['2026-Q3', '2026-Q4', '2026-FY'], { required: true }),
        selectField('costCategory', 'Khoản mục chi phí', ['payroll', 'raw_material', 'cold_energy', 'maintenance', 'it_ops', 'marketing', 'admin', 'capex'], { required: true }),
        { name: 'plannedVnd', type: 'float', title: 'Dự toán được duyệt (VND)', required: true },
        { name: 'committedVnd', type: 'float', title: 'Đã cam kết chi (VND)' },
        { name: 'actualVnd', type: 'float', title: 'Thực chi lũy kế (VND)' },
        { name: 'variancePct', type: 'float', title: 'Chênh lệch (%)' },
        selectField('status', 'Trạng thái ngân sách', ['draft', 'submitted', 'approved', 'over_budget', 'closed'], { required: true }),
        { name: 'justification', type: 'text', title: 'Thuyết minh giải trình' },
        { name: 'department', type: 'belongsTo', title: 'Phòng ban sở hữu', target: 'latticeDepartments', foreignKey: 'departmentId' },
        { name: 'requester', type: 'belongsTo', title: 'Người lập dự toán', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Kiểm soát tài chính', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ],
    },
    {
      collectionName: 'latticeCustomProjects',
      tier: 'custom',
      isEss: false,
      title: 'Danh mục Dự án & Sáng kiến Tập đoàn (PMO)',
      description: 'Quản lý danh mục dự án đầu tư Capex, chuyển đổi số DX, mở rộng thị trường, ESG, chứng nhận HACCP và gắn OKR.',
      fields: [
        { name: 'code', type: 'string', title: 'Mã dự án', required: true, indexed: true },
        { name: 'projectName', type: 'string', title: 'Tên dự án / Sáng kiến', required: true },
        selectField('projectType', 'Loại dự án', ['capex_factory', 'digital_dx', 'export_market', 'esg_green', 'haccp_cert', 'hr_culture'], { required: true }),
        selectField('priority', 'Độ ưu tiên', ['low', 'medium', 'high', 'critical'], { required: true }),
        selectField('status', 'Trạng thái dự án', ['planning', 'in_progress', 'at_risk', 'completed', 'on_hold'], { required: true }),
        { name: 'startDate', type: 'datetime', title: 'Ngày bắt đầu' },
        { name: 'targetEndDate', type: 'datetime', title: 'Ngày hoàn thành mục tiêu' },
        { name: 'progressPct', type: 'integer', title: 'Tiến độ (%)' },
        { name: 'budgetVnd', type: 'float', title: 'Ngân sách dự án (VND)' },
        { name: 'okrObjective', type: 'string', title: 'Mục tiêu OKR liên kết' },
        { name: 'summary', type: 'text', title: 'Mô tả phạm vi dự án' },
        { name: 'department', type: 'belongsTo', title: 'Phòng ban chủ trì', target: 'latticeDepartments', foreignKey: 'departmentId' },
        { name: 'requester', type: 'belongsTo', title: 'Người đề xuất', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Quản trị dự án (PM)', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ],
    },
    {
      collectionName: 'latticeCustomProjectTasks',
      tier: 'custom',
      isEss: false,
      title: 'Công việc Dự án, Cột mốc & OKR Liên phòng ban',
      description: 'Theo dõi đầu việc dự án, cột mốc, kết quả then chốt OKR và hành động sau cuộc họp liên phòng ban.',
      fields: [
        { name: 'code', type: 'string', title: 'Mã công việc', required: true, indexed: true },
        { name: 'taskTitle', type: 'string', title: 'Tên công việc / Cột mốc', required: true },
        selectField('taskType', 'Loại đầu việc', ['milestone', 'task', 'okr_kr', 'meeting_action'], { required: true }),
        selectField('priority', 'Độ ưu tiên', ['low', 'medium', 'high', 'urgent'], { required: true }),
        selectField('status', 'Trạng thái thực hiện', ['backlog', 'todo', 'in_progress', 'review', 'done', 'blocked'], { required: true }),
        { name: 'startDate', type: 'datetime', title: 'Ngày bắt đầu' },
        { name: 'dueDate', type: 'datetime', title: 'Hạn hoàn thành' },
        { name: 'progressPct', type: 'integer', title: 'Tiến độ (%)' },
        { name: 'notes', type: 'text', title: 'Ghi chú thực hiện' },
        { name: 'project', type: 'belongsTo', title: 'Thuộc dự án', target: 'latticeCustomProjects', foreignKey: 'projectId' },
        { name: 'department', type: 'belongsTo', title: 'Phòng ban thực hiện', target: 'latticeDepartments', foreignKey: 'departmentId' },
        { name: 'requester', type: 'belongsTo', title: 'Người giao việc', target: 'latticeEmployees', foreignKey: 'requesterId' },
        { name: 'assignee', type: 'belongsTo', title: 'Người thực hiện', target: 'latticeEmployees', foreignKey: 'assigneeId' },
      ],
    },
  ];

  return [...existing23, ...new11];
}

function getAllReadableFields(colDef, coreCollections) {
  if (coreCollections[colDef]) {
    return [...coreCollections[colDef]];
  }
  const fields = [...SYSTEM_READ_ONLY_FIELDS];
  for (const f of colDef.fields) {
    if (f.type === 'belongsTo') {
      fields.push(f.name);
      fields.push(f.foreignKey || `${f.name}Id`);
    } else {
      fields.push(f.name);
    }
  }
  return [...new Set(fields)];
}

function getDefaultWritableFields(colDef, lockedFields = []) {
  const lockSet = new Set(lockedFields);
  const fields = [];
  for (const f of colDef.fields) {
    if (f.type === 'belongsTo') {
      const fk = f.foreignKey || `${f.name}Id`;
      if (!lockSet.has(f.name)) fields.push(f.name);
      if (!lockSet.has(fk)) fields.push(fk);
    } else if (!lockSet.has(f.name)) {
      fields.push(f.name);
    }
  }
  return [...new Set(fields)];
}

const CORE_DEFAULT_WRITABLE_FIELDS = Object.freeze({
  latticeDepartments: ['code', 'name', 'active'],
  latticeLocations: ['code', 'name', 'kind', 'address', 'department', 'departmentId', 'active'],
  latticeAssets: ['code', 'name', 'kind', 'status', 'version', 'department', 'departmentId', 'location', 'locationId', 'custodian', 'custodianId', 'active'],
  latticeRequests: ['code', 'name', 'description', 'category', 'department', 'departmentId', 'active'],
  latticeOrders: ['code', 'name', 'description', 'category', 'customer', 'origin', 'destination', 'quantity', 'department', 'departmentId', 'active'],
  latticeOrderLines: ['orderId', 'orderCode', 'lineNo', 'sku', 'productName', 'lotId', 'lotCode', 'requestedQty', 'allocatedQty', 'unit', 'targetTempMinC', 'targetTempMaxC', 'status', 'notes'],
  latticeStockLots: ['lotCode', 'sku', 'productName', 'warehouseLocationId', 'warehouseCode', 'assetEntityId', 'qtyOnHand', 'qtyReserved', 'unit', 'expiryDate', 'manufacturedAt', 'targetTempMinC', 'targetTempMaxC', 'mktCelsius', 'status', 'holdReason', 'heldAt', 'heldBy', 'active'],
  latticeEpodRecords: ['epodUid', 'trackingCode', 'orderId', 'orderCode', 'driverUserId', 'driverEmployeeId', 'recipientName', 'recipientPhoneMasked', 'deliveredQty', 'deliveredAt', 'status', 'notes', 'gpsLat', 'gpsLng', 'gpsAccuracyM', 'tempSummaryJson', 'ledgerSeq', 'keyId'],
  latticeIncidentRules: ['code', 'name', 'assetEntityId', 'attribute', 'operator', 'threshold', 'unit', 'severity', 'maxObservationAgeSeconds', 'cooldownSeconds', 'workflowDefinitionId', 'workflowDefinitionVersion', 'handlerId', 'asset', 'assetId', 'active'],
  latticeServiceTickets: ['code', 'name', 'serviceType', 'priority', 'description', 'department', 'departmentId', 'active'],
  latticeParaDocuments: ['code', 'title', 'paraSpace', 'tags', 'status', 'summary', 'contentMarkdown', 'attachmentUrl', 'relatedCollection', 'relatedRecordId', 'departmentId', 'ownerId', 'active', 'version'],
  latticeAgentProposals: ['targetCollection', 'targetRecordId', 'state', 'recommendation', 'evidence', 'decidedBy', 'decidedAt'],
  latticeDecisionTables: ['tableKey', 'name', 'description', 'hitPolicy', 'inputsJson', 'outputsJson', 'rulesJson', 'version', 'published', 'updatedBy', 'active'],
});

function buildRoles(collections, coreCollections, portals) {
  const customMap = new Map(collections.map((c) => [c.collectionName, c]));
  const allCollectionNames = [...Object.keys(coreCollections), ...collections.map((c) => c.collectionName)];

  const makeGrant = (collectionName, actions = ['view'], {
    scopeMode = 'all_in_org',
    lockedFields = [],
    hideLockedFromView = false,
    writableFields = null,
  } = {}) => {
    const colObj = customMap.get(collectionName) || collectionName;
    const allReadable = getAllReadableFields(colObj, coreCollections);
    const lockSet = new Set(lockedFields);
    const readableFields = hideLockedFromView && lockSet.size > 0
      ? allReadable.filter((f) => !lockSet.has(f))
      : allReadable;

    const grant = {
      collectionName,
      actions: [...actions],
      scopeMode,
      readableFields,
    };

    if (lockedFields.length > 0) {
      grant.lockedFields = [...lockedFields];
    }
    if (hideLockedFromView) {
      grant.hideLockedFromView = true;
    }

    const hasWrite = actions.some((a) => a === 'create' || a === 'update');
    if (hasWrite) {
      if (Array.isArray(writableFields)) {
        grant.writableFields = writableFields.filter((f) => !lockSet.has(f));
      } else if (customMap.has(collectionName)) {
        grant.writableFields = getDefaultWritableFields(customMap.get(collectionName), lockedFields);
      } else if (CORE_DEFAULT_WRITABLE_FIELDS[collectionName]) {
        grant.writableFields = CORE_DEFAULT_WRITABLE_FIELDS[collectionName].filter((f) => !lockSet.has(f));
      }
    }

    return grant;
  };

  const ROLE_METADATA = [
    { name: 'ldx_farm_supervisor', title: 'Lattice — Giám sát Vùng nuôi & Vùng trồng', description: 'Quản lý mã vùng nuôi thủy sản / vùng trồng trái cây, lô thu hoạch và phối hợp QA đầu vào.' },
    { name: 'ldx_sourcing', title: 'Lattice — Chuyên viên Thu mua Nguyên liệu', description: 'Quản lý hợp tác xã, lô thu hoạch, yêu cầu thu mua và quyết toán nông dân.' },
    { name: 'ldx_plant_ops', title: 'Lattice — Điều hành Nhà máy Chế biến', description: 'Điều hành lệnh sản xuất IQF, theo dõi năng suất thu hồi, kho lạnh thành phẩm và phối hợp CMMS.' },
    { name: 'ldx_ot_engineer', title: 'Lattice — Kỹ sư Cơ điện OT & Bảo trì CMMS', description: 'Xử lý bảo trì thiết bị NH3, điện lạnh công nghiệp, cảnh báo IoT và phiếu kỹ thuật.' },
    { name: 'ldx_qa_inspector', title: 'Lattice — Kiểm nghiệm viên QA / Lab / HACCP', description: 'Kiểm nghiệm mẫu nguyên liệu, IQF, thành phẩm và ghi nhận sai lệch CAPA.' },
    { name: 'ldx_qa_manager', title: 'Lattice — Trưởng phòng QA & An toàn Thực phẩm', description: 'Phê duyệt chất lượng HACCP, giữ/nhả lô kho lạnh, quản lý chứng nhận quốc tế và CAPA.' },
    { name: 'ldx_warehouse', title: 'Lattice — Thủ kho Lạnh WMS', description: 'Quản lý tồn kho FEFO, kiểm soát MKT, soạn đơn xuất kho và bảo quản lạnh.' },
    { name: 'ldx_dispatcher', title: 'Lattice — Điều phối Vận tải Chuỗi lạnh', description: 'Điều phối container lạnh, chứng từ hải quan và theo dõi ePOD.' },
    { name: 'ldx_driver', title: 'Lattice — Tài xế Xe lạnh & Giao nhận ePOD', description: 'Thực hiện chuyến xe container lạnh được phân công và ký nhận bàn giao ePOD.' },
    { name: 'ldx_export_sales', title: 'Lattice — Kinh doanh Xuất khẩu & Hải quan', description: 'Quản lý phễu CRM, báo giá B2B, hợp đồng xuất khẩu, khách mua và chứng từ thông quan.' },
    { name: 'ldx_hr', title: 'Lattice — Nhân sự, Tiền lương & An toàn HSE', description: 'Quản lý hồ sơ nhân sự, tuyển dụng, bảng lương, BHXH, phân ca và đào tạo HSE.' },
    { name: 'ldx_finance', title: 'Lattice — Tài chính, Kế toán & Đối soát', description: 'Quản lý hóa đơn AR/AP, quyết toán nông dân, ngân sách phòng ban, hoàn ứng và bồi thường SLA.' },
    { name: 'ldx_auditor', title: 'Lattice — Kiểm toán Nội bộ & Tuân thủ (Chỉ đọc)', description: 'Kiểm toán liên thông toàn tập đoàn ở chế độ 100% chỉ đọc.' },
    { name: 'ldx_director', title: 'Lattice — Ban Giám đốc Điều hành', description: 'Giám sát điều hành toàn diện tập đoàn (100% chỉ đọc trên dữ liệu, duyệt cấp 2 qua Approval Engine).' },
    { name: 'ldx_admin', title: 'Lattice — Quản trị Nghiệp vụ Tập đoàn', description: 'Quản trị vận hành nghiệp vụ toàn tập đoàn trên cả 12 cổng thông tin.' },
    { name: 'ldx_it_admin', title: 'Lattice — Quản trị Hành chính & CNTT', description: 'Quản trị IT Helpdesk, tài sản CNTT & BHLĐ, lịch phòng họp/xe/suất ăn và bản tin tập đoàn.' },
    { name: 'ldx_legal_counsel', title: 'Lattice — Chuyên viên Pháp chế & Tuân thủ', description: 'Quản trị sổ cái hợp đồng tập đoàn, giấy phép tuân thủ quốc tế, tranh chấp SLA và văn bản pháp quy.' },
    { name: 'ldx_pmo_lead', title: 'Lattice — Quản trị Dự án & OKR (PMO)', description: 'Điều phối danh mục dự án chiến lược, cột mốc liên phòng ban và OKR toàn tập đoàn.' },
  ];

  // Build base per-role grants ensuring all 18 roles have ESS, Directory, and Shared Commons,
  // plus all domain permissions preserved from Part A + expanded for M2.
  const deptLeadRoles = new Set([
    'ldx_sourcing', 'ldx_plant_ops', 'ldx_hr', 'ldx_it_admin',
    'ldx_pmo_lead', 'ldx_export_sales', 'ldx_qa_manager', 'ldx_legal_counsel',
  ]);
  const contractDraftRoles = new Set(['ldx_sourcing', 'ldx_export_sales', 'ldx_it_admin', 'ldx_hr']);
  const budgetViewerRoles = new Set([
    ...deptLeadRoles, 'ldx_farm_supervisor', 'ldx_qa_inspector', 'ldx_finance',
    'ldx_director', 'ldx_auditor', 'ldx_admin',
  ]);

  const portalMembershipMap = new Map();
  for (const r of ROLE_METADATA) portalMembershipMap.set(r.name, []);
  for (const p of portals) {
    for (const rn of p.roles) {
      if (portalMembershipMap.has(rn)) {
        portalMembershipMap.get(rn).push(p.slug);
      }
    }
  }

  return ROLE_METADATA.map((meta) => {
    const rn = meta.name;
    const grants = new Map();
    const put = (colName, actions, opts) => {
      grants.set(colName, makeGrant(colName, actions, opts));
    };

    // Strict 100% Read-Only roles: ldx_director & ldx_auditor across all 46 collections
    if (rn === 'ldx_director' || rn === 'ldx_auditor') {
      for (const colName of allCollectionNames) {
        put(colName, ['view'], { scopeMode: 'all_in_org' });
      }
      return {
        ...meta,
        allowConfigure: false,
        allowNewMenu: false,
        allowNewAiEmployee: false,
        strategy: { actions: [] },
        snippets: [],
        portalAccess: portalMembershipMap.get(rn),
        grants: [...grants.values()],
      };
    }

    // ldx_admin: full CRUD + export across all custom + core (keeping existing core safety rules)
    if (rn === 'ldx_admin') {
      for (const colName of allCollectionNames) {
        if (colName === 'latticeEmployees') {
          put(colName, ['view', 'export'], { scopeMode: 'all_in_org' });
        } else if (colName === 'latticeIncidentCases') {
          put(colName, ['view', 'export'], { scopeMode: 'all_in_org' });
        } else if (['latticeRequests', 'latticeOrders', 'latticeServiceTickets'].includes(colName)) {
          put(colName, ['view', 'create', 'update', 'export'], { scopeMode: 'all_in_org' });
        } else {
          put(colName, ['view', 'create', 'update', 'destroy', 'export'], { scopeMode: 'all_in_org' });
        }
      }
      return {
        ...meta,
        allowConfigure: false,
        allowNewMenu: false,
        allowNewAiEmployee: false,
        strategy: { actions: [] },
        snippets: [],
        portalAccess: portalMembershipMap.get(rn),
        grants: [...grants.values()],
      };
    }

    // ── Universal Grants for ALL Operational Roles ──
    put('latticeDepartments', rn === 'ldx_hr' ? ['view', 'create', 'update'] : ['view'], { scopeMode: 'all_in_org' });
    put('latticeEmployees', ['view'], { scopeMode: 'all_in_org' });
    put('latticeLocations', ['view'], { scopeMode: 'all_in_org' });
    put('latticeAssets', ['view'], { scopeMode: 'all_in_org' });
    put('latticeServiceTickets', ['view', 'create', 'update'], { scopeMode: 'own' });
    put('latticeParaDocuments', ['view', 'create'], { scopeMode: 'all_in_org' });

    // Shared Enterprise Commons (all 18 roles view; appropriate write scopes)
    put('latticeCustomAnnouncements',
      ['ldx_it_admin', 'ldx_hr', 'ldx_pmo_lead'].includes(rn)
        ? ['view', 'create', 'update', 'destroy']
        : ['view'],
      { scopeMode: 'all_in_org' });

    put('latticeCustomResourceBookings',
      rn === 'ldx_it_admin'
        ? ['view', 'create', 'update', 'destroy', 'export']
        : ['view', 'create', 'update'],
      { scopeMode: rn === 'ldx_it_admin' ? 'all_in_org' : 'own' });

    // Force view all_in_org on ResourceBookings for live Calendar visibility
    grants.get('latticeCustomResourceBookings').scopeMode = rn === 'ldx_it_admin' ? 'all_in_org' : 'own';
    // Note: in buildGrantActionsSpec, `view` only gets `own` scope when `scopeMode === 'own'`.
    // Wait: ResourceBookings SPEC §2.1 says: "All 18 roles view (all_in_org); non-readonly create + update (own via requesterId anti-spoof); ldx_it_admin/ldx_admin full all_in_org CRUD".
    // If we use scopeMode: 'own' here, buildGrantActionsSpec scopes `view` to own too; to give `view` all_in_org + `update` own, let's keep `scopeMode: 'own'` or extend `buildGrantActionsSpec`?
    // Wait: let's check existing test! Existing test checks ESS 8 tables (`grant.scopeMode === 'own'`) and `viewAct.scope.scope`.
    // For ResourceBookings & ProjectTasks, `own` or `all_in_org`? Wait: if a regular user opens Bookings Calendar, they want to see all org bookings (avoid double-booking rooms!), AND edit only their own!
    // Let's support `viewScopeMode: 'all_in_org'` (optional override on grant, default = `scopeMode`) in `buildGrantActionsSpec`? Let's check if `buildGrantActionsSpec` in `provision-cuulong-core.mjs` breaks any existing test if it checks `grant.viewScopeMode || scopeMode` for `view`!
    // No existing test uses `viewScopeMode`, so `const viewScope = grant.viewScopeMode || scopeMode;` in `buildGrantActionsSpec` is 100% backwards-compatible and matches SPEC §2.1 (`view` `all_in_org`, `update` `own`)!
    grants.get('latticeCustomResourceBookings').viewScopeMode = 'all_in_org';

    put('latticeCustomComplianceLicenses',
      ['ldx_legal_counsel', 'ldx_qa_manager'].includes(rn)
        ? ['view', 'create', 'update', 'export']
        : ['view'],
      { scopeMode: 'all_in_org' });

    put('latticeCustomProjects',
      rn === 'ldx_pmo_lead'
        ? ['view', 'create', 'update', 'destroy', 'export']
        : (deptLeadRoles.has(rn) ? ['view', 'create', 'update'] : ['view']),
      {
        scopeMode: rn === 'ldx_pmo_lead' ? 'all_in_org' : (deptLeadRoles.has(rn) ? 'own' : 'all_in_org'),
        ...(deptLeadRoles.has(rn) && rn !== 'ldx_pmo_lead' ? { viewScopeMode: 'all_in_org' } : {}),
      });

    put('latticeCustomProjectTasks',
      rn === 'ldx_pmo_lead'
        ? ['view', 'create', 'update', 'destroy', 'export']
        : ['view', 'create', 'update'],
      {
        scopeMode: rn === 'ldx_pmo_lead' ? 'all_in_org' : 'own',
        ...(rn !== 'ldx_pmo_lead' ? { viewScopeMode: 'all_in_org' } : {}),
      });

    // 8 Original HR ESS Collections: non-HR roles strictly scopeMode: 'own', 0 export
    for (const essCol of ESS_COLLECTIONS_8) {
      if (rn === 'ldx_hr') {
        put(essCol, ['view', 'create', 'update', 'export'], { scopeMode: 'all_in_org' });
      } else if (['latticeCustomPayslips', 'latticeCustomInsuranceBenefits', 'latticeCustomAttendanceShifts', 'latticeCustomTrainingHse'].includes(essCol)) {
        put(essCol, ['view'], { scopeMode: 'own' });
      } else {
        put(essCol, ['view', 'create', 'update'], { scopeMode: 'own' });
      }
    }

    // 9th ESS Collection: latticeCustomItAssets
    if (rn === 'ldx_it_admin') {
      put('latticeCustomItAssets', ['view', 'create', 'update', 'destroy', 'export'], { scopeMode: 'all_in_org' });
    } else if (rn === 'ldx_hr' || rn === 'ldx_finance') {
      put('latticeCustomItAssets', ['view'], { scopeMode: 'all_in_org' });
    } else {
      put('latticeCustomItAssets', ['view'], { scopeMode: 'own' });
    }

    // Role-specific domain grants (preserving ALL Part A grants + M2 expansion)
    if (rn === 'ldx_farm_supervisor') {
      put('latticeCustomFarmSources', ['view', 'create', 'update']);
      put('latticeCustomHarvestBatches', ['view', 'create', 'update']);
      put('latticeCustomFarmerSettlements', ['view']);
      put('latticeCustomSuppliers', ['view']);
      put('latticeCustomProductCatalog', ['view'], { lockedFields: ['unitCost'], hideLockedFromView: true });
      put('latticeCustomLabInspections', ['view']);
      put('latticeCustomQaDeviations', ['view', 'create']);
      put('latticeRequests', ['view', 'create', 'update'], { scopeMode: 'own' });
      put('latticeStockLots', ['view']);
      put('latticeIncidentCases', ['view']);
      put('latticeIncidentRules', ['view']);
      put('latticeAgentProposals', ['view']);
      put('latticeCustomCorporateContracts', ['view']);
      put('latticeCustomDepartmentBudgets', ['view']);
      put('latticeCustomProductionRuns', ['view']);
    }

    if (rn === 'ldx_sourcing') {
      put('latticeParaDocuments', ['view', 'create', 'update']);
      put('latticeCustomFarmSources', ['view', 'create', 'update']);
      put('latticeCustomSuppliers', ['view', 'create', 'update']);
      put('latticeCustomHarvestBatches', ['view', 'create', 'update', 'export']);
      put('latticeCustomFarmerSettlements', ['view', 'create', 'update']);
      put('latticeCustomProductCatalog', ['view'], { lockedFields: ['unitCost'], hideLockedFromView: true });
      put('latticeCustomProductionRuns', ['view']);
      put('latticeRequests', ['view', 'create', 'update']);
      put('latticeCustomLabInspections', ['view']);
      put('latticeCustomCorporateContracts', ['view', 'create', 'update'], { scopeMode: 'own_draft', viewScopeMode: 'all_in_org' });
      put('latticeCustomDepartmentBudgets', ['view', 'create', 'update'], { scopeMode: 'own_draft', viewScopeMode: 'all_in_org' });
    }

    if (rn === 'ldx_plant_ops') {
      put('latticeLocations', ['view', 'create', 'update']);
      put('latticeParaDocuments', ['view', 'create', 'update']);
      put('latticeCustomProductionRuns', ['view', 'create', 'update', 'export']);
      put('latticeCustomWorkOrders', ['view', 'create', 'update']);
      put('latticeCustomColdEnergyLogs', ['view', 'create']);
      put('latticeCustomFarmSources', ['view']);
      put('latticeCustomSuppliers', ['view']);
      put('latticeCustomHarvestBatches', ['view']);
      put('latticeCustomProductCatalog', ['view'], { lockedFields: ['unitCost'], hideLockedFromView: true });
      put('latticeCustomLabInspections', ['view']);
      put('latticeCustomQaDeviations', ['view', 'create', 'update']);
      put('latticeStockLots', ['view', 'create', 'update']);
      put('latticeAssets', ['view', 'create', 'update']);
      put('latticeIncidentCases', ['view']);
      put('latticeIncidentRules', ['view']);
      put('latticeAgentProposals', ['view']);
      put('latticeRequests', ['view', 'create', 'update'], { scopeMode: 'own' });
      put('latticeCustomDepartmentBudgets', ['view', 'create', 'update'], { scopeMode: 'own_draft', viewScopeMode: 'all_in_org' });
    }

    if (rn === 'ldx_ot_engineer') {
      put('latticeServiceTickets', ['view', 'create', 'update'], { scopeMode: 'all_in_org' });
      put('latticeParaDocuments', ['view', 'create', 'update']);
      put('latticeCustomWorkOrders', ['view', 'create', 'update', 'export']);
      put('latticeCustomColdEnergyLogs', ['view', 'create', 'update', 'export']);
      put('latticeCustomHarvestBatches', ['view']);
      put('latticeCustomProductCatalog', ['view'], { lockedFields: ['unitCost'], hideLockedFromView: true });
      put('latticeCustomProductionRuns', ['view']);
      put('latticeCustomSuppliers', ['view']);
      put('latticeCustomQaDeviations', ['view']);
      put('latticeAssets', ['view', 'create', 'update']);
      put('latticeIncidentCases', ['view']);
      put('latticeIncidentRules', ['view']);
      put('latticeAgentProposals', ['view']);
      put('latticeOrders', ['view']);
      put('latticeOrderLines', ['view']);
      put('latticeStockLots', ['view']);
      put('latticeEpodRecords', ['view']);
    }

    if (rn === 'ldx_qa_inspector') {
      put('latticeCustomLabInspections', ['view', 'create', 'update']);
      put('latticeCustomQaDeviations', ['view', 'create', 'update']);
      put('latticeCustomFarmSources', ['view']);
      put('latticeCustomHarvestBatches', ['view', 'update']);
      put('latticeCustomFarmerSettlements', ['view']);
      put('latticeCustomSuppliers', ['view']);
      put('latticeCustomProductCatalog', ['view'], { lockedFields: ['unitCost'], hideLockedFromView: true });
      put('latticeCustomProductionRuns', ['view']);
      put('latticeCustomWorkOrders', ['view']);
      put('latticeCustomColdEnergyLogs', ['view']);
      put('latticeRequests', ['view']);
      put('latticeStockLots', ['view']);
      put('latticeIncidentCases', ['view']);
      put('latticeIncidentRules', ['view']);
      put('latticeAgentProposals', ['view']);
      put('latticeCustomCorporateContracts', ['view']);
      put('latticeCustomDepartmentBudgets', ['view']);
    }

    if (rn === 'ldx_qa_manager') {
      put('latticeParaDocuments', ['view', 'create', 'update']);
      put('latticeCustomLabInspections', ['view', 'create', 'update', 'export']);
      put('latticeCustomQaDeviations', ['view', 'create', 'update', 'export']);
      put('latticeCustomFarmSources', ['view', 'update']);
      put('latticeCustomHarvestBatches', ['view', 'update']);
      put('latticeCustomFarmerSettlements', ['view']);
      put('latticeCustomSuppliers', ['view']);
      put('latticeCustomProductionRuns', ['view', 'update']);
      put('latticeCustomWorkOrders', ['view', 'create']);
      put('latticeCustomColdEnergyLogs', ['view']);
      put('latticeCustomProductCatalog', ['view']);
      put('latticeCustomBuyers', ['view']);
      put('latticeCustomExportContracts', ['view']);
      put('latticeCustomCustomsDocs', ['view', 'update']);
      put('latticeCustomPartnerClaims', ['view', 'update']);
      put('latticeCustomCrmLeads', ['view']);
      put('latticeCustomSalesQuotes', ['view']);
      put('latticeCustomCorporateContracts', ['view']);
      put('latticeCustomDepartmentBudgets', ['view', 'create', 'update'], { scopeMode: 'own_draft', viewScopeMode: 'all_in_org' });
      put('latticeRequests', ['view']);
      put('latticeOrders', ['view']);
      put('latticeOrderLines', ['view']);
      put('latticeStockLots', ['view', 'create', 'update', 'export']);
      put('latticeEpodRecords', ['view']);
      put('latticeIncidentCases', ['view']);
      put('latticeIncidentRules', ['view']);
      put('latticeAgentProposals', ['view']);
      put('latticeDecisionTables', ['view']);
    }

    if (rn === 'ldx_warehouse') {
      put('latticeLocations', ['view', 'create', 'update']);
      put('latticeStockLots', ['view', 'create', 'update', 'export']);
      put('latticeOrders', ['view', 'create', 'update']);
      put('latticeOrderLines', ['view', 'create', 'update']);
      put('latticeEpodRecords', ['view']);
      put('latticeAssets', ['view', 'create', 'update']);
      put('latticeIncidentCases', ['view']);
      put('latticeIncidentRules', ['view']);
      put('latticeAgentProposals', ['view']);
      put('latticeCustomFarmSources', ['view']);
      put('latticeCustomSuppliers', ['view']);
      put('latticeCustomProductCatalog', ['view'], { lockedFields: ['unitCost'], hideLockedFromView: true });
      put('latticeCustomHarvestBatches', ['view']);
      put('latticeCustomProductionRuns', ['view']);
      put('latticeCustomWorkOrders', ['view', 'create']);
      put('latticeCustomColdEnergyLogs', ['view', 'create']);
      put('latticeCustomLabInspections', ['view']);
      put('latticeCustomQaDeviations', ['view', 'create']);
    }

    if (rn === 'ldx_dispatcher') {
      put('latticeLocations', ['view', 'create', 'update']);
      put('latticeOrders', ['view', 'create', 'update', 'export']);
      put('latticeOrderLines', ['view', 'create', 'update']);
      put('latticeStockLots', ['view']);
      put('latticeEpodRecords', ['view', 'create', 'update']);
      put('latticeIncidentCases', ['view']);
      put('latticeIncidentRules', ['view']);
      put('latticeAgentProposals', ['view']);
      put('latticeCustomExportContracts', ['view'], { lockedFields: ['unitCost', 'grossMargin'], hideLockedFromView: true });
      put('latticeCustomBuyers', ['view']);
      put('latticeCustomProductCatalog', ['view'], { lockedFields: ['unitCost'], hideLockedFromView: true });
      put('latticeCustomCustomsDocs', ['view', 'create', 'update']);
      put('latticeCustomPartnerClaims', ['view', 'create']);
      put('latticeCustomCrmLeads', ['view']);
      put('latticeCustomSalesQuotes', ['view']);
    }

    if (rn === 'ldx_driver') {
      // STRICT INVARIANT: ldx_driver MUST NOT have any grant on latticeIncidentCases
      put('latticeOrders', ['view'], { scopeMode: 'own' });
      put('latticeOrderLines', ['view']);
      put('latticeStockLots', ['view']);
      put('latticeEpodRecords', ['view', 'create', 'update']);
    }

    if (rn === 'ldx_export_sales') {
      put('latticeParaDocuments', ['view', 'create', 'update']);
      put('latticeCustomBuyers', ['view', 'create', 'update', 'export']);
      put('latticeCustomProductCatalog', ['view'], { lockedFields: ['unitCost', 'grossMargin'], hideLockedFromView: true });
      put('latticeCustomExportContracts', ['view', 'create', 'update'], { lockedFields: ['unitCost', 'grossMargin'], hideLockedFromView: true });
      put('latticeCustomCustomsDocs', ['view', 'create', 'update', 'export']);
      put('latticeCustomPartnerClaims', ['view', 'create', 'update'], {
        writableFields: ['claimCode', 'partnerCode', 'status', 'claimAmountVnd', 'severity', 'partnerEmail', 'lotCode', 'assetId', 'sourceCollection', 'sourceRecordId', 'externalAppSource', 'partnerReference', 'resolutionNote', 'orionEntityId', 'buyer', 'buyerId', 'exportContract', 'exportContractId'],
      });
      put('latticeCustomCrmLeads', ['view', 'create', 'update', 'export']);
      put('latticeCustomSalesQuotes', ['view', 'create', 'update', 'export']);
      put('latticeCustomCorporateContracts', ['view', 'create', 'update'], { scopeMode: 'own_draft', viewScopeMode: 'all_in_org' });
      put('latticeCustomDepartmentBudgets', ['view', 'create', 'update'], { scopeMode: 'own_draft', viewScopeMode: 'all_in_org' });
      put('latticeRequests', ['view', 'create', 'update'], { scopeMode: 'own' });
      put('latticeOrders', ['view', 'create', 'update']);
      put('latticeOrderLines', ['view', 'create', 'update']);
      put('latticeStockLots', ['view']);
      put('latticeEpodRecords', ['view']);
      put('latticeDecisionTables', ['view']);
    }

    if (rn === 'ldx_hr') {
      put('latticeServiceTickets', ['view', 'create', 'update']);
      put('latticeParaDocuments', ['view', 'create', 'update']);
      put('latticeRequests', ['view', 'create', 'update']);
      put('latticeCustomRecruitmentOpenings', ['view', 'create', 'update', 'destroy', 'export']);
      put('latticeCustomCorporateContracts', ['view', 'create', 'update'], { scopeMode: 'own_draft', viewScopeMode: 'all_in_org' });
      put('latticeCustomDepartmentBudgets', ['view', 'create', 'update'], { scopeMode: 'own_draft', viewScopeMode: 'all_in_org' });
    }

    if (rn === 'ldx_finance') {
      put('latticeParaDocuments', ['view', 'create', 'update']);
      put('latticeCustomInvoices', ['view', 'create', 'update', 'export']);
      put('latticeCustomFarmerSettlements', ['view', 'create', 'update', 'export']);
      put('latticeCustomPartnerClaims', ['view', 'create', 'update', 'export']);
      put('latticeCustomExportContracts', ['view', 'export']);
      put('latticeCustomProductCatalog', ['view', 'update']);
      put('latticeCustomBuyers', ['view']);
      put('latticeCustomSuppliers', ['view']);
      put('latticeCustomFarmSources', ['view']);
      put('latticeCustomHarvestBatches', ['view']);
      put('latticeCustomProductionRuns', ['view']);
      put('latticeCustomWorkOrders', ['view']);
      put('latticeCustomCustomsDocs', ['view']);
      put('latticeCustomLabInspections', ['view']);
      put('latticeCustomCrmLeads', ['view']);
      put('latticeCustomSalesQuotes', ['view', 'update', 'export']);
      put('latticeCustomCorporateContracts', ['view', 'export']);
      put('latticeCustomRecruitmentOpenings', ['view', 'export']);
      put('latticeCustomDepartmentBudgets', ['view', 'create', 'update', 'destroy', 'export']);
      put('latticeRequests', ['view']);
      put('latticeOrders', ['view']);
      put('latticeOrderLines', ['view']);
      put('latticeEpodRecords', ['view']);
      put('latticeDecisionTables', ['view']);
    }

    if (rn === 'ldx_it_admin') {
      put('latticeServiceTickets', ['view', 'create', 'update', 'export'], { scopeMode: 'all_in_org' });
      put('latticeParaDocuments', ['view', 'create', 'update']);
      put('latticeLocations', ['view', 'create', 'update']);
      put('latticeAssets', ['view', 'create', 'update']);
      put('latticeRequests', ['view', 'create', 'update'], { scopeMode: 'own' });
      put('latticeCustomCorporateContracts', ['view', 'create', 'update'], { scopeMode: 'own_draft', viewScopeMode: 'all_in_org' });
      put('latticeCustomDepartmentBudgets', ['view', 'create', 'update'], { scopeMode: 'own_draft', viewScopeMode: 'all_in_org' });
    }

    if (rn === 'ldx_legal_counsel') {
      put('latticeParaDocuments', ['view', 'create', 'update', 'export']);
      put('latticeRequests', ['view', 'create', 'update'], { scopeMode: 'own' });
      put('latticeOrders', ['view']);
      put('latticeIncidentCases', ['view']);
      put('latticeCustomCorporateContracts', ['view', 'create', 'update', 'destroy', 'export']);
      put('latticeCustomComplianceLicenses', ['view', 'create', 'update', 'destroy', 'export']);
      put('latticeCustomBuyers', ['view']);
      put('latticeCustomProductCatalog', ['view'], { lockedFields: ['unitCost'], hideLockedFromView: true });
      put('latticeCustomProductionRuns', ['view']);
      put('latticeCustomExportContracts', ['view', 'export']);
      put('latticeCustomPartnerClaims', ['view', 'update']);
      put('latticeCustomCustomsDocs', ['view']);
      put('latticeCustomQaDeviations', ['view']);
      put('latticeEpodRecords', ['view']);
      put('latticeCustomDepartmentBudgets', ['view', 'create', 'update'], { scopeMode: 'own_draft', viewScopeMode: 'all_in_org' });
    }

    if (rn === 'ldx_pmo_lead') {
      put('latticeParaDocuments', ['view', 'create', 'update']);
      put('latticeRequests', ['view', 'create', 'update'], { scopeMode: 'own' });
      put('latticeCustomDepartmentBudgets', ['view', 'create', 'update'], { scopeMode: 'own_draft', viewScopeMode: 'all_in_org' });
    }

    // Safety check: any role in budgetViewerRoles that isn't covered above gets view on DepartmentBudgets
    if (budgetViewerRoles.has(rn) && !grants.has('latticeCustomDepartmentBudgets')) {
      put('latticeCustomDepartmentBudgets', ['view']);
    }

    return {
      ...meta,
      allowConfigure: false,
      allowNewMenu: false,
      allowNewAiEmployee: false,
      strategy: { actions: [] },
      snippets: [],
      portalAccess: portalMembershipMap.get(rn),
      grants: [...grants.values()],
    };
  });
}

function buildPortals() {
  const all18Roles = [
    'ldx_farm_supervisor', 'ldx_sourcing', 'ldx_plant_ops', 'ldx_ot_engineer',
    'ldx_qa_inspector', 'ldx_qa_manager', 'ldx_warehouse', 'ldx_dispatcher',
    'ldx_driver', 'ldx_export_sales', 'ldx_hr', 'ldx_finance',
    'ldx_auditor', 'ldx_director', 'ldx_admin',
    'ldx_it_admin', 'ldx_legal_counsel', 'ldx_pmo_lead',
  ];

  // ── 1. my-hr (10 + 4 + 4 = 18 pages) ──
  const myHrAi = PORTAL_AI_EMPLOYEE_MAP['my-hr'];
  const myHrT1 = 'Tổng quan & Tự phục vụ ESS';
  const myHrT2 = 'Mục tiêu & Phát triển';
  const myHrT3 = 'Tiện ích & Không gian Chung';
  const myHrPortal = {
    uid: 'ldx-portal-my-hr',
    slug: 'my-hr',
    title: 'Không gian Nhân viên & Tự phục vụ (ESS)',
    icon: 'UserOutlined',
    color: '#2563EB',
    description: 'Cổng tự phục vụ ESS cá nhân: chấm công, nghỉ phép, phiếu lương, BHLĐ, đặt phòng họp/xe, mục tiêu OKR và tiện ích chung.',
    isDefault: true,
    sort: 10,
    roles: [...all18Roles],
    pages: [
      makePage({
        key: 'my-hr-cockpit',
        groupTitle: myHrT1,
        groupIcon: 'DashboardOutlined',
        title: 'Cockpit Tự phục vụ',
        icon: 'HomeOutlined',
        isCockpit: true,
        sort: 1,
        collection: 'latticeCustomPersonalTrackers',
        fields: ['trackerCode', 'title', 'category', 'dueDate', 'progressPct', 'status'],
        aiEmployee: myHrAi,
        pageSize: 6,
        dxosBlocks: [
          heroBlock('hero', 'Không gian Nhân sự & Tự phục vụ ESS — Cửu Long AquaAgro', 'Tra cứu phiếu lương, lịch ca lạnh, nghỉ phép, hoàn ứng, đặt phòng họp/xe/suất ăn và mục tiêu OKR cá nhân.', 'DX-OS · ESS TỰ PHỤC VỤ', '#2563EB', [
            { label: 'Hộp việc cần xử lý', path: '/p/my-hr/my-hr-my-tasks', primary: true },
            { label: 'Danh bạ Tập đoàn', path: '/p/my-hr/my-hr-directory' },
          ], { row: 0, span: 24 }),
          kpiBlock('kpi', 'Tổng quan Hồ sơ Cá nhân', [
            { label: 'Đơn nghỉ phép của tôi', collection: 'latticeCustomLeaveRequests', color: '#2563EB', targetPath: '/p/my-hr' },
            { label: 'Đề nghị hoàn ứng', collection: 'latticeCustomExpenseClaims', color: '#10B981', targetPath: '/p/my-hr' },
            { label: 'Tài sản & BHLĐ cấp phát', collection: 'latticeCustomItAssets', color: '#8B5CF6', targetPath: '/p/my-hr' },
            { label: 'Chứng chỉ đào tạo HSE', collection: 'latticeCustomTrainingHse', color: '#F59E0B', targetPath: '/p/my-hr' },
          ], { row: 1, span: 24, columns: 4 }),
          creativeQuickActionsBlock('quick', 'Thao tác Nhanh ESS', 'Khởi tạo nhanh đơn từ và tiện ích hàng ngày', 'royal-indigo', 'latticeCustomLeaveRequests', [
            { label: 'Xin nghỉ phép / công tác', kind: 'navigate', targetPath: '/p/my-hr/my-hr-leaves', primary: true },
            { label: 'Đặt phòng họp / xe / cơm', kind: 'navigate', targetPath: '/p/my-hr/my-hr-bookings' },
            { label: 'Hỏi Trợ lý ESS', kind: 'askAi', aiEmployee: myHrAi, prompt: 'Tóm tắt phiếu lương và chứng chỉ HSE của tôi.' },
          ], { row: 2, span: 24 }),
          tasksBlock('tasks', 'Hộp việc Phê duyệt & Xác nhận của tôi', { row: 3, span: 12 }),
          paraBlock('para', 'Sổ tay Nhân viên & Quy định An toàn Lạnh', { paraSpace: 'resources', pageSize: 5, row: 3, span: 12 }),
        ],
      }),
      makePage({
        key: 'my-hr-announcements',
        groupTitle: myHrT1,
        groupIcon: 'DashboardOutlined',
        title: 'Bản tin Tập đoàn',
        icon: 'NotificationOutlined',
        sort: 2,
        collection: 'latticeCustomAnnouncements',
        fields: ['code', 'title', 'category', 'priority', 'pinned', 'publishAt', 'status'],
        readOnly: true,
        aiEmployee: myHrAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tin tức & Thông báo Mới nhất', [
            { label: 'Tổng bản tin', collection: 'latticeCustomAnnouncements', color: '#2563EB', targetPath: '/p/my-hr' },
            { label: 'Tin khẩn cấp / Quan trọng', collection: 'latticeCustomAnnouncements', filter: { priority: 'urgent' }, color: '#EF4444', targetPath: '/p/my-hr' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Bản tin theo Chuyên mục', 'latticeCustomAnnouncements', { groupBy: 'category', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'my-hr-attendance',
        groupTitle: myHrT1,
        groupIcon: 'DashboardOutlined',
        title: 'Chấm công & Lịch ca',
        icon: 'ClockCircleOutlined',
        sort: 3,
        collection: 'latticeCustomAttendanceShifts',
        fields: ['shiftCode', 'workDate', 'shiftType', 'checkInAt', 'checkOutAt', 'overtimeHours', 'status'],
        readOnly: true,
        aiEmployee: myHrAi,
        calendar: {
          tabTitle: 'Lịch Ca làm việc',
          titleField: 'shiftCode',
          startField: 'checkInAt',
          endField: 'checkOutAt',
          colorField: 'status',
        },
        dxosBlocks: [
          kpiBlock('kpi', 'Tổng hợp Chấm công Cá nhân', [
            { label: 'Tổng ca phân công', collection: 'latticeCustomAttendanceShifts', color: '#2563EB', targetPath: '/p/my-hr' },
            { label: 'Ca đã hoàn tất', collection: 'latticeCustomAttendanceShifts', filter: { status: 'completed' }, color: '#10B981', targetPath: '/p/my-hr' },
          ], { row: 0, span: 24, columns: 2 }),
          kanbanScheduleBlock('sched', 'Lịch Phân ca & Chấm công', 'latticeCustomAttendanceShifts', { viewMode: 'schedule', statusField: 'status', dateField: 'checkInAt', titleField: 'shiftCode', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'my-hr-leaves',
        groupTitle: myHrT1,
        groupIcon: 'DashboardOutlined',
        title: 'Đơn Nghỉ phép & OT',
        icon: 'CalendarOutlined',
        sort: 4,
        collection: 'latticeCustomLeaveRequests',
        fields: ['leaveCode', 'leaveType', 'startDate', 'endDate', 'daysCount', 'reason', 'status'],
        aiEmployee: myHrAi,
        kanban: { tabTitle: 'Kanban Trạng thái', groupField: 'status', fields: ['leaveCode', 'leaveType'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Tổng quan Đơn Nghỉ phép của tôi', [
            { label: 'Tổng đơn nghỉ phép', collection: 'latticeCustomLeaveRequests', color: '#2563EB', targetPath: '/p/my-hr' },
            { label: 'Đã duyệt HR', collection: 'latticeCustomLeaveRequests', filter: { status: 'hr_approved' }, color: '#10B981', targetPath: '/p/my-hr' },
            { label: 'Đang chờ duyệt', collection: 'latticeCustomLeaveRequests', filter: { status: 'submitted' }, color: '#F59E0B', targetPath: '/p/my-hr' },
          ], { row: 0, span: 24, columns: 3 }),
          workbenchBlock('wb', 'Trao đổi & Phê duyệt Đơn Nghỉ phép', 'latticeCustomLeaveRequests', { showExport: false, row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'my-hr-payslips',
        groupTitle: myHrT1,
        groupIcon: 'DashboardOutlined',
        title: 'Phiếu lương 3 tháng',
        icon: 'WalletOutlined',
        sort: 5,
        collection: 'latticeCustomPayslips',
        fields: ['payslipCode', 'periodMonth', 'baseSalaryVnd', 'coldAllowanceVnd', 'overtimeVnd', 'bonusVnd', 'bhxhDeductionVnd', 'pitTaxVnd', 'netPayVnd', 'status'],
        readOnly: true,
        aiEmployee: myHrAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Thu nhập & Phụ cấp Kho lạnh của tôi', [
            { label: 'Kỳ lương đã phát hành', collection: 'latticeCustomPayslips', color: '#2563EB', targetPath: '/p/my-hr' },
            { label: 'Đã chi trả', collection: 'latticeCustomPayslips', filter: { status: 'paid' }, color: '#10B981', targetPath: '/p/my-hr' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Cơ cấu Thực lĩnh theo Kỳ lương', 'latticeCustomPayslips', { groupBy: 'periodMonth', metricOp: 'sum', metricField: 'netPayVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'my-hr-insurance',
        groupTitle: myHrT1,
        groupIcon: 'DashboardOutlined',
        title: 'Bảo hiểm BHXH & Phụ cấp -18°C',
        icon: 'SafetyOutlined',
        sort: 6,
        collection: 'latticeCustomInsuranceBenefits',
        fields: ['benefitCode', 'socialInsuranceNo', 'healthInsuranceNo', 'coldHazardTier', 'monthlyAllowanceVnd', 'healthCheckDueDate', 'status'],
        readOnly: true,
        aiEmployee: myHrAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Phúc lợi Bảo hiểm & Độc hại Lạnh', [
            { label: 'Hồ sơ BHXH của tôi', collection: 'latticeCustomInsuranceBenefits', color: '#2563EB', targetPath: '/p/my-hr' },
            { label: 'Đang hiệu lực', collection: 'latticeCustomInsuranceBenefits', filter: { status: 'active' }, color: '#10B981', targetPath: '/p/my-hr' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Bậc Phụ cấp Lạnh', 'latticeCustomInsuranceBenefits', { groupBy: 'coldHazardTier', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'my-hr-expenses',
        groupTitle: myHrT1,
        groupIcon: 'DashboardOutlined',
        title: 'Đề nghị Hoàn ứng',
        icon: 'DollarOutlined',
        sort: 7,
        collection: 'latticeCustomExpenseClaims',
        fields: ['claimCode', 'category', 'title', 'amountVnd', 'expenseDate', 'receiptRef', 'status'],
        aiEmployee: myHrAi,
        kanban: { tabTitle: 'Kanban Hoàn ứng', groupField: 'status', fields: ['claimCode', 'title'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Đề nghị Thanh toán & Hoàn ứng', [
            { label: 'Tổng phiếu hoàn ứng', collection: 'latticeCustomExpenseClaims', color: '#2563EB', targetPath: '/p/my-hr' },
            { label: 'Đã chi trả', collection: 'latticeCustomExpenseClaims', filter: { status: 'paid' }, color: '#10B981', targetPath: '/p/my-hr' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Chứng từ Hoàn ứng & Trao đổi', 'latticeCustomExpenseClaims', { showExport: false, row: 1, span: 24 }),
        ],
      }),
      buildSharedBookingPage({
        portalSlug: 'my-hr',
        groupTitle: myHrT1,
        groupIcon: 'DashboardOutlined',
        key: 'my-hr-bookings',
        title: 'Đặt Phòng họp/Xe/Cơm ca',
        sort: 8,
        aiEmployee: myHrAi,
      }),
      makePage({
        key: 'my-hr-it-assets',
        groupTitle: myHrT1,
        groupIcon: 'DashboardOutlined',
        title: 'Tài sản & BHLĐ của tôi',
        icon: 'LaptopOutlined',
        sort: 9,
        collection: 'latticeCustomItAssets',
        fields: ['code', 'assetName', 'category', 'serialNo', 'modelSpec', 'assignedAt', 'status'],
        readOnly: true,
        aiEmployee: myHrAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Thiết bị CNTT & BHLĐ Đang giữ', [
            { label: 'Tổng tài sản được cấp', collection: 'latticeCustomItAssets', color: '#2563EB', targetPath: '/p/my-hr' },
            { label: 'Đang sử dụng', collection: 'latticeCustomItAssets', filter: { status: 'assigned' }, color: '#10B981', targetPath: '/p/my-hr' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân loại Tài sản Cá nhân', 'latticeCustomItAssets', { groupBy: 'category', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'my-hr-support',
        groupTitle: myHrT1,
        groupIcon: 'DashboardOutlined',
        title: 'Hỗ trợ Đời sống & KTX',
        icon: 'HeartOutlined',
        sort: 10,
        collection: 'latticeCustomWorkerSupport',
        fields: ['ticketCode', 'supportType', 'title', 'priority', 'status'],
        aiEmployee: myHrAi,
        kanban: { tabTitle: 'Kanban Hỗ trợ', groupField: 'status', fields: ['ticketCode', 'title'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Yêu cầu Đời sống & BHLĐ Lạnh', [
            { label: 'Tổng phiếu hỗ trợ', collection: 'latticeCustomWorkerSupport', color: '#2563EB', targetPath: '/p/my-hr' },
            { label: 'Đã cấp phát', collection: 'latticeCustomWorkerSupport', filter: { status: 'fulfilled' }, color: '#10B981', targetPath: '/p/my-hr' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Trao đổi Yêu cầu Hỗ trợ', 'latticeCustomWorkerSupport', { showExport: false, row: 1, span: 24 }),
        ],
      }),
      // Tab 2 (4)
      makePage({
        key: 'my-hr-trackers',
        groupTitle: myHrT2,
        groupIcon: 'AimOutlined',
        title: 'Bảng KPI & OKR Cá nhân',
        icon: 'CheckCircleOutlined',
        sort: 20,
        collection: 'latticeCustomPersonalTrackers',
        fields: ['trackerCode', 'title', 'category', 'dueDate', 'progressPct', 'status'],
        aiEmployee: myHrAi,
        kanban: { tabTitle: 'Kanban KPI', groupField: 'status', fields: ['trackerCode', 'title'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Theo dõi KPI & Bàn giao Ca', [
            { label: 'Tổng đầu việc', collection: 'latticeCustomPersonalTrackers', color: '#2563EB', targetPath: '/p/my-hr' },
            { label: 'Hoàn thành', collection: 'latticeCustomPersonalTrackers', filter: { status: 'done' }, color: '#10B981', targetPath: '/p/my-hr' },
          ], { row: 0, span: 24, columns: 2 }),
          kanbanScheduleBlock('kanban', 'Bảng Tiến độ Cá nhân', 'latticeCustomPersonalTrackers', { viewMode: 'kanban', statusField: 'status', titleField: 'title', row: 1, span: 24 }),
        ],
      }),
      buildSharedProjectTasksPage({
        portalSlug: 'my-hr',
        groupTitle: myHrT2,
        groupIcon: 'AimOutlined',
        key: 'my-hr-my-tasks',
        title: 'Công việc & Dự án của tôi',
        sort: 21,
        aiEmployee: myHrAi,
        includeCalendar: true,
      }),
      makePage({
        key: 'my-hr-training',
        groupTitle: myHrT2,
        groupIcon: 'AimOutlined',
        title: 'Đào tạo HSE & Chứng chỉ',
        icon: 'SafetyCertificateOutlined',
        sort: 22,
        collection: 'latticeCustomTrainingHse',
        fields: ['certCode', 'certType', 'certName', 'issuedDate', 'expiryDate', 'daysUntilExpiry', 'status'],
        readOnly: true,
        aiEmployee: myHrAi,
        kanban: { tabTitle: 'Trạng thái Chứng chỉ', groupField: 'status', fields: ['certCode', 'certName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Chứng chỉ An toàn NH3 / HACCP / FC', [
            { label: 'Tổng chứng chỉ', collection: 'latticeCustomTrainingHse', color: '#2563EB', targetPath: '/p/my-hr' },
            { label: 'Sắp hết hạn', collection: 'latticeCustomTrainingHse', filter: { status: 'expiring_soon' }, color: '#F59E0B', targetPath: '/p/my-hr' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Chứng chỉ Nghề', 'latticeCustomTrainingHse', { groupBy: 'certType', row: 1, span: 24 }),
        ],
      }),
      buildSharedParaVaultPage({
        portalSlug: 'my-hr',
        groupTitle: myHrT2,
        groupIcon: 'AimOutlined',
        key: 'my-hr-para-docs',
        title: 'Sổ tay Quy trình P.A.R.A.',
        sort: 23,
        aiEmployee: myHrAi,
      }),
      // Tab 3 (4)
      buildSharedServiceTicketPage({
        portalSlug: 'my-hr',
        groupTitle: myHrT3,
        groupIcon: 'AppstoreOutlined',
        key: 'my-hr-service-tickets',
        title: 'Phiếu Hỗ trợ IT & Hành chính',
        sort: 30,
        aiEmployee: myHrAi,
      }),
      buildSharedDirectoryPage({
        portalSlug: 'my-hr',
        groupTitle: myHrT3,
        groupIcon: 'AppstoreOutlined',
        key: 'my-hr-directory',
        title: 'Danh bạ Nhân sự Tập đoàn',
        sort: 31,
        aiEmployee: myHrAi,
      }),
      makePage({
        key: 'my-hr-departments',
        groupTitle: myHrT3,
        groupIcon: 'AppstoreOutlined',
        title: 'Cơ cấu Phòng ban',
        icon: 'ApartmentOutlined',
        sort: 32,
        collection: 'latticeDepartments',
        fields: ['code', 'name', 'active'],
        readOnly: true,
        aiEmployee: myHrAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Cơ cấu Tổ chức Đơn vị', [
            { label: 'Tổng phòng ban', collection: 'latticeDepartments', color: '#2563EB', targetPath: '/p/my-hr' },
            { label: 'Nhân sự toàn đơn vị', collection: 'latticeEmployees', color: '#10B981', targetPath: '/p/my-hr' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Danh mục Phòng ban / Đơn vị Hoạt động', 'latticeDepartments', { groupBy: 'active', row: 1, span: 24 }),
        ],
      }),
      buildSharedCompliancePage({
        portalSlug: 'my-hr',
        groupTitle: myHrT3,
        groupIcon: 'AppstoreOutlined',
        key: 'my-hr-compliance',
        title: 'Chứng nhận & Quy định Công ty',
        sort: 33,
        readOnly: true,
        aiEmployee: myHrAi,
      }),
    ],
  };

  // ── 2. sourcing (7 + 4 + 5 = 16 pages) ──
  const srcAi = PORTAL_AI_EMPLOYEE_MAP.sourcing;
  const srcT1 = 'Điều hành Vùng nuôi & Thu mua';
  const srcT2 = 'Kế hoạch & Hợp đồng Thu mua';
  const srcT3 = 'Tiện ích & Không gian Chung';
  const sourcingPortal = {
    uid: 'ldx-portal-sourcing',
    slug: 'sourcing',
    title: 'Vùng nuôi, Nông trại & Thu mua',
    icon: 'EnvironmentOutlined',
    color: '#059669',
    description: 'Quản lý vùng nuôi thủy sản, vườn trái cây GlobalGAP/ASC, thu hoạch nguyên liệu, quyết toán HTX và kiểm nghiệm đầu vào.',
    isDefault: false,
    sort: 20,
    roles: ['ldx_farm_supervisor', 'ldx_sourcing', 'ldx_qa_inspector', 'ldx_qa_manager', 'ldx_finance', 'ldx_auditor', 'ldx_director', 'ldx_admin'],
    pages: [
      makePage({
        key: 'sourcing-cockpit',
        groupTitle: srcT1,
        groupIcon: 'EnvironmentOutlined',
        title: 'Điều hành Vùng nuôi & Thu mua',
        icon: 'DashboardOutlined',
        isCockpit: true,
        sort: 1,
        collection: 'latticeCustomHarvestBatches',
        fields: ['batchCode', 'name', 'harvestDate', 'weightKg', 'grade', 'antibioticPass', 'status'],
        aiEmployee: srcAi,
        pageSize: 6,
        dxosBlocks: [
          heroBlock('hero', 'Điều hành Vùng nuôi Thủy sản & Thu mua Nông sản HTX', 'Giám sát tọa độ GPS vùng nuôi ASC/GlobalGAP, truy xuất lô thu hoạch sạch kháng sinh và đối soát quyết toán nông dân.', 'DX-OS · VÙNG NGUYÊN LIỆU', '#059669', [
            { label: 'Bản đồ Vùng nuôi', path: '/p/sourcing/sourcing-farms', primary: true },
            { label: 'Hộp việc Thu mua', path: '/p/sourcing/sourcing-requests' },
          ], { row: 0, span: 24 }),
          kpiBlock('kpi', 'Chỉ số Thu mua & Vùng nguyên liệu', [
            { label: 'Vùng nuôi / Trồng', collection: 'latticeCustomFarmSources', color: '#059669', targetPath: '/p/sourcing' },
            { label: 'Lô thu hoạch', collection: 'latticeCustomHarvestBatches', color: '#2563EB', targetPath: '/p/sourcing' },
            { label: 'Nhà cung cấp & HTX', collection: 'latticeCustomSuppliers', color: '#8B5CF6', targetPath: '/p/sourcing' },
            { label: 'Phiếu quyết toán HTX', collection: 'latticeCustomFarmerSettlements', color: '#F59E0B', targetPath: '/p/sourcing' },
          ], { row: 1, span: 24, columns: 4 }),
          { uidSuffix: 'webgis', use: 'DxosWebGisBlockModel', row: 2, span: 12, config: { title: 'Bản đồ Vùng nuôi & Trạm Thu mua WebGIS', defaultOrganizationId: '', centerLat: 10.04, centerLng: 105.78, showTwinOverlay: true } },
          biBlock('bi', 'Phân bổ Lô Thu hoạch theo Trạng thái', 'latticeCustomHarvestBatches', { groupBy: 'status', row: 2, span: 12 }),
          tasksBlock('tasks', 'Hộp việc Duyệt Thu mua & Quyết toán', { row: 3, span: 24 }),
        ],
      }),
      makePage({
        key: 'sourcing-farms',
        groupTitle: srcT1,
        groupIcon: 'EnvironmentOutlined',
        title: 'Hồ sơ Vùng nuôi & Vùng trồng',
        icon: 'CompassOutlined',
        sort: 2,
        collection: 'latticeCustomFarmSources',
        fields: ['code', 'name', 'sourceType', 'province', 'areaHa', 'certStandard', 'coopName', 'status'],
        aiEmployee: srcAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Quy mô Vùng nguyên liệu ĐBSCL', [
            { label: 'Tổng vùng nuôi / trồng', collection: 'latticeCustomFarmSources', color: '#059669', targetPath: '/p/sourcing' },
            { label: 'Đang hoạt động', collection: 'latticeCustomFarmSources', filter: { status: 'active' }, color: '#10B981', targetPath: '/p/sourcing' },
          ], { row: 0, span: 24, columns: 2 }),
          { uidSuffix: 'webgis', use: 'DxosWebGisBlockModel', row: 1, span: 24, config: { title: 'Tọa độ Vùng nuôi & Trạm Thu mua', defaultOrganizationId: '', centerLat: 10.04, centerLng: 105.78, showTwinOverlay: true } },
        ],
      }),
      makePage({
        key: 'sourcing-batches',
        groupTitle: srcT1,
        groupIcon: 'EnvironmentOutlined',
        title: 'Lô Thu hoạch Nguyên liệu',
        icon: 'GoldOutlined',
        sort: 3,
        collection: 'latticeCustomHarvestBatches',
        fields: ['batchCode', 'name', 'farmSource', 'sku', 'harvestDate', 'weightKg', 'grade', 'antibioticPass', 'purchasePriceVndPerKg', 'status'],
        aiEmployee: srcAi,
        kanban: { tabTitle: 'Kanban Lô Thu hoạch', groupField: 'status', fields: ['batchCode', 'name'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Chỉ số Lô Thu hoạch', [
            { label: 'Tổng lô thu hoạch', collection: 'latticeCustomHarvestBatches', color: '#059669', targetPath: '/p/sourcing' },
            { label: 'Đã đạt chuẩn duyệt', collection: 'latticeCustomHarvestBatches', filter: { status: 'approved' }, color: '#10B981', targetPath: '/p/sourcing' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân hạng Chất lượng Lô Thu hoạch', 'latticeCustomHarvestBatches', { groupBy: 'grade', row: 1, span: 12 }),
          workbenchBlock('wb', 'Trao đổi & Chứng từ Lô Thu hoạch', 'latticeCustomHarvestBatches', { row: 1, span: 12 }),
        ],
      }),
      makePage({
        key: 'sourcing-requests',
        groupTitle: srcT1,
        groupIcon: 'EnvironmentOutlined',
        title: 'Yêu cầu Thu mua',
        icon: 'ShoppingCartOutlined',
        sort: 4,
        collection: 'latticeRequests',
        fields: ['code', 'name', 'category', 'status', 'description'],
        aiEmployee: srcAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tình trạng Yêu cầu Thu mua', [
            { label: 'Tổng yêu cầu', collection: 'latticeRequests', color: '#2563EB', targetPath: '/p/sourcing' },
            { label: 'Chờ duyệt', collection: 'latticeRequests', filter: { status: 'submitted' }, color: '#F59E0B', targetPath: '/p/sourcing' },
          ], { row: 0, span: 24, columns: 2 }),
          kanbanScheduleBlock('kanban', 'Bảng Kanban Yêu cầu Thu mua', 'latticeRequests', { viewMode: 'kanban', statusField: 'status', titleField: 'name', row: 1, span: 12 }),
          workbenchBlock('wb', 'Chứng từ Yêu cầu Thu mua', 'latticeRequests', { row: 1, span: 12 }),
        ],
      }),
      makePage({
        key: 'sourcing-settlements',
        groupTitle: srcT1,
        groupIcon: 'EnvironmentOutlined',
        title: 'Quyết toán Nông dân & HTX',
        icon: 'AccountBookOutlined',
        sort: 5,
        collection: 'latticeCustomFarmerSettlements',
        fields: ['settlementCode', 'periodMonth', 'totalWeightKg', 'totalAmountVnd', 'deductionVnd', 'netPayableVnd', 'status'],
        aiEmployee: srcAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tổng quan Quyết toán Nông dân', [
            { label: 'Tổng phiếu quyết toán', collection: 'latticeCustomFarmerSettlements', color: '#059669', targetPath: '/p/sourcing' },
            { label: 'Đã chi trả', collection: 'latticeCustomFarmerSettlements', filter: { status: 'paid' }, color: '#10B981', targetPath: '/p/sourcing' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Giá trị Thực chi theo Trạng thái', 'latticeCustomFarmerSettlements', { groupBy: 'status', metricOp: 'sum', metricField: 'netPayableVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'sourcing-suppliers',
        groupTitle: srcT1,
        groupIcon: 'EnvironmentOutlined',
        title: 'Nhà cung cấp & HTX',
        icon: 'TeamOutlined',
        sort: 6,
        collection: 'latticeCustomSuppliers',
        fields: ['code', 'name', 'supplierType', 'taxCode', 'contactName', 'contactPhone', 'rating', 'status'],
        aiEmployee: srcAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Mạng lưới Nhà cung cấp & HTX', [
            { label: 'Tổng đối tác cung ứng', collection: 'latticeCustomSuppliers', color: '#059669', targetPath: '/p/sourcing' },
            { label: 'Đang hoạt động', collection: 'latticeCustomSuppliers', filter: { status: 'active' }, color: '#10B981', targetPath: '/p/sourcing' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân loại Nhà cung cấp', 'latticeCustomSuppliers', { groupBy: 'supplierType', row: 1, span: 24 }),
        ],
      }),
      buildSharedCompliancePage({
        portalSlug: 'sourcing',
        groupTitle: srcT1,
        groupIcon: 'EnvironmentOutlined',
        key: 'sourcing-licenses',
        title: 'Chứng nhận Vùng nuôi (ASC/GlobalGAP)',
        sort: 7,
        readOnly: true,
        aiEmployee: srcAi,
      }),
      // Tab 2 (4)
      makePage({
        key: 'sourcing-contracts',
        groupTitle: srcT2,
        groupIcon: 'SolutionOutlined',
        title: 'Hợp đồng Thu mua HTX',
        icon: 'FileProtectOutlined',
        sort: 20,
        collection: 'latticeCustomCorporateContracts',
        fields: ['code', 'contractTitle', 'contractType', 'counterparty', 'contractValueVnd', 'endDate', 'status'],
        aiEmployee: srcAi,
        calendar: { tabTitle: 'Lịch Gia hạn', titleField: 'contractTitle', startField: 'startDate', endField: 'endDate', colorField: 'status' },
        dxosBlocks: [
          kpiBlock('kpi', 'Hợp đồng Bao tiêu & Thu mua', [
            { label: 'Tổng hợp đồng', collection: 'latticeCustomCorporateContracts', color: '#059669', targetPath: '/p/sourcing' },
            { label: 'Đang hiệu lực', collection: 'latticeCustomCorporateContracts', filter: { status: 'active' }, color: '#10B981', targetPath: '/p/sourcing' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Hợp đồng theo Loại', 'latticeCustomCorporateContracts', { groupBy: 'contractType', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'sourcing-budgets',
        groupTitle: srcT2,
        groupIcon: 'SolutionOutlined',
        title: 'Ngân sách Thu mua',
        icon: 'FundOutlined',
        sort: 21,
        collection: 'latticeCustomDepartmentBudgets',
        fields: ['code', 'budgetTitle', 'fiscalPeriod', 'costCategory', 'plannedVnd', 'actualVnd', 'variancePct', 'status'],
        aiEmployee: srcAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Theo dõi Ngân sách Thu mua', [
            { label: 'Gói ngân sách', collection: 'latticeCustomDepartmentBudgets', color: '#059669', targetPath: '/p/sourcing' },
            { label: 'Đã phê duyệt', collection: 'latticeCustomDepartmentBudgets', filter: { status: 'approved' }, color: '#10B981', targetPath: '/p/sourcing' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Dự toán theo Khoản mục Chi phí', 'latticeCustomDepartmentBudgets', { groupBy: 'costCategory', metricOp: 'sum', metricField: 'plannedVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'sourcing-projects',
        groupTitle: srcT2,
        groupIcon: 'SolutionOutlined',
        title: 'Dự án Vùng nguyên liệu',
        icon: 'ProjectOutlined',
        sort: 22,
        collection: 'latticeCustomProjects',
        fields: ['code', 'projectName', 'projectType', 'priority', 'progressPct', 'targetEndDate', 'status'],
        aiEmployee: srcAi,
        kanban: { tabTitle: 'Kanban Dự án', groupField: 'status', fields: ['code', 'projectName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Dự án Mở rộng Vùng nuôi & Chuẩn hóa', [
            { label: 'Tổng dự án', collection: 'latticeCustomProjects', color: '#059669', targetPath: '/p/sourcing' },
            { label: 'Đang triển khai', collection: 'latticeCustomProjects', filter: { status: 'in_progress' }, color: '#2563EB', targetPath: '/p/sourcing' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Dự án theo Trạng thái', 'latticeCustomProjects', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'sourcing-lab',
        groupTitle: srcT2,
        groupIcon: 'SolutionOutlined',
        title: 'Kiểm nghiệm Nguyên liệu đầu vào',
        icon: 'ExperimentOutlined',
        sort: 23,
        collection: 'latticeCustomLabInspections',
        fields: ['inspectionCode', 'sampleType', 'targetMarket', 'antibioticPpb', 'microbeCfu', 'result', 'testedAt'],
        readOnly: true,
        aiEmployee: srcAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Kết quả Kiểm nghiệm Đầu vào', [
            { label: 'Tổng mẫu kiểm nghiệm', collection: 'latticeCustomLabInspections', color: '#059669', targetPath: '/p/sourcing' },
            { label: 'Đạt chuẩn (Pass)', collection: 'latticeCustomLabInspections', filter: { result: 'pass' }, color: '#10B981', targetPath: '/p/sourcing' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Kết quả Kiểm nghiệm', 'latticeCustomLabInspections', { groupBy: 'result', row: 1, span: 24 }),
        ],
      }),
      // Tab 3 (5)
      buildSharedAnnouncementPage({ portalSlug: 'sourcing', groupTitle: srcT3, groupIcon: 'AppstoreOutlined', sort: 30, readOnly: true, aiEmployee: srcAi }),
      buildSharedBookingPage({ portalSlug: 'sourcing', groupTitle: srcT3, groupIcon: 'AppstoreOutlined', title: 'Đặt Xe/Phòng họp', sort: 31, aiEmployee: srcAi }),
      buildSharedServiceTicketPage({ portalSlug: 'sourcing', groupTitle: srcT3, groupIcon: 'AppstoreOutlined', title: 'Phiếu Hỗ trợ IT/HC', sort: 32, aiEmployee: srcAi }),
      buildSharedDirectoryPage({ portalSlug: 'sourcing', groupTitle: srcT3, groupIcon: 'AppstoreOutlined', title: 'Danh bạ Nhân sự', sort: 33, aiEmployee: srcAi }),
      buildSharedParaVaultPage({ portalSlug: 'sourcing', groupTitle: srcT3, groupIcon: 'AppstoreOutlined', title: 'Kho SOP P.A.R.A.', sort: 34, aiEmployee: srcAi }),
    ],
  };

  // ── 3. production (7 + 4 + 5 = 16 pages) ──
  const prodAi = PORTAL_AI_EMPLOYEE_MAP.production;
  const prodT1 = 'Điều hành Nhà máy & OT';
  const prodT2 = 'Kiểm soát Chất lượng & Cải tiến';
  const prodT3 = 'Tiện ích & Không gian Chung';
  const productionPortal = {
    uid: 'ldx-portal-production',
    slug: 'production',
    title: 'Nhà máy Chế biến, CMMS & OT',
    icon: 'SettingOutlined',
    color: '#0EA5E9',
    description: 'Điều hành dây chuyền cấp đông IQF, bảo trì CMMS thiết bị lạnh NH3, giám sát năng lượng, sự cố IoT và phân ca.',
    isDefault: false,
    sort: 30,
    roles: ['ldx_plant_ops', 'ldx_ot_engineer', 'ldx_qa_inspector', 'ldx_qa_manager', 'ldx_warehouse', 'ldx_auditor', 'ldx_director', 'ldx_admin'],
    pages: [
      makePage({
        key: 'production-cockpit',
        groupTitle: prodT1,
        groupIcon: 'SettingOutlined',
        title: 'Buồng Điều hành Nhà máy & OT',
        icon: 'DashboardOutlined',
        isCockpit: true,
        sort: 1,
        collection: 'latticeCustomProductionRuns',
        fields: ['runCode', 'lineName', 'inputWeightKg', 'outputWeightKg', 'yieldPct', 'coreTempC', 'status'],
        aiEmployee: prodAi,
        pageSize: 6,
        dxosBlocks: [
          heroBlock('hero', 'Buồng Điều hành Nhà máy IQF, Cơ điện OT & Bảo trì CMMS', 'Giám sát dây chuyền cấp đông IQF, áp suất NH3, suất tiêu hao kWh/tấn và điều phối lệnh bảo trì thiết bị theo thời gian thực.', 'DX-OS · NHÀ MÁY & OT', '#0EA5E9', [
            { label: 'Lệnh Bảo trì CMMS', path: '/p/production/production-cmms', primary: true },
            { label: 'Hộp việc Nhà máy', path: '/p/production/production-runs' },
          ], { row: 0, span: 24 }),
          kpiBlock('kpi', 'Chỉ số Vận hành Nhà máy & OT', [
            { label: 'Lệnh sản xuất IQF', collection: 'latticeCustomProductionRuns', color: '#0EA5E9', targetPath: '/p/production' },
            { label: 'Lệnh bảo trì CMMS', collection: 'latticeCustomWorkOrders', color: '#F59E0B', targetPath: '/p/production' },
            { label: 'Sự cố IoT đang mở', collection: 'latticeIncidentCases', filter: { status: { $ne: 'closed' } }, color: '#EF4444', targetPath: '/p/production' },
            { label: 'Thiết bị dây chuyền', collection: 'latticeAssets', color: '#10B981', targetPath: '/p/production' },
          ], { row: 1, span: 24, columns: 4 }),
          { uidSuffix: 'context', use: 'DxosContextTelemetryBlockModel', row: 2, span: 12, config: { title: 'Ngữ cảnh Cảm biến Orion-LD Nhà máy', warningThreshold: '80', showSyncStatus: true } },
          biBlock('bi', 'Hiệu suất Dây chuyền IQF', 'latticeCustomProductionRuns', { groupBy: 'status', row: 2, span: 12 }),
          tasksBlock('tasks', 'Hộp việc Bảo trì & Sản xuất', { row: 3, span: 24 }),
        ],
      }),
      makePage({
        key: 'production-runs',
        groupTitle: prodT1,
        groupIcon: 'SettingOutlined',
        title: 'Lệnh Sản xuất & Cấp đông IQF',
        icon: 'ThunderboltOutlined',
        sort: 2,
        collection: 'latticeCustomProductionRuns',
        fields: ['runCode', 'lineName', 'inputWeightKg', 'outputWeightKg', 'yieldPct', 'coreTempC', 'startedAt', 'status'],
        aiEmployee: prodAi,
        kanban: { tabTitle: 'Kanban Mẻ IQF', groupField: 'status', fields: ['runCode', 'lineName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Chỉ số Mẻ Cấp đông IQF', [
            { label: 'Tổng mẻ sản xuất', collection: 'latticeCustomProductionRuns', color: '#0EA5E9', targetPath: '/p/production' },
            { label: 'Đang chạy', collection: 'latticeCustomProductionRuns', filter: { status: 'running' }, color: '#2563EB', targetPath: '/p/production' },
          ], { row: 0, span: 24, columns: 2 }),
          kanbanScheduleBlock('kanban', 'Bảng Kanban Mẻ Sản xuất IQF', 'latticeCustomProductionRuns', { viewMode: 'kanban', statusField: 'status', titleField: 'runCode', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'production-cmms',
        groupTitle: prodT1,
        groupIcon: 'SettingOutlined',
        title: 'Lệnh Bảo trì CMMS',
        icon: 'ToolOutlined',
        sort: 3,
        collection: 'latticeCustomWorkOrders',
        fields: ['workOrderCode', 'title', 'deviceKey', 'priority', 'assignedRole', 'dueAt', 'estimatedCostVnd', 'status'],
        aiEmployee: prodAi,
        kanban: { tabTitle: 'Kanban Bảo trì', groupField: 'status', fields: ['workOrderCode', 'title'] },
        calendar: { tabTitle: 'Lịch Bảo trì', titleField: 'title', startField: 'dueAt', endField: 'dueAt', colorField: 'priority' },
        dxosBlocks: [
          kpiBlock('kpi', 'Chỉ số Bảo trì Thiết bị CMMS', [
            { label: 'Tổng lệnh CMMS', collection: 'latticeCustomWorkOrders', color: '#0EA5E9', targetPath: '/p/production' },
            { label: 'Ưu tiên Khẩn cấp', collection: 'latticeCustomWorkOrders', filter: { priority: 'critical' }, color: '#EF4444', targetPath: '/p/production' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Lệnh CMMS theo Trạng thái', 'latticeCustomWorkOrders', { groupBy: 'status', row: 1, span: 12 }),
          workbenchBlock('wb', 'Trao đổi & Chi phí Bảo trì CMMS', 'latticeCustomWorkOrders', { row: 1, span: 12 }),
        ],
      }),
      makePage({
        key: 'production-energy',
        groupTitle: prodT1,
        groupIcon: 'SettingOutlined',
        title: 'Nhật ký Điện lạnh & Áp suất NH3',
        icon: 'LineChartOutlined',
        sort: 4,
        collection: 'latticeCustomColdEnergyLogs',
        fields: ['logCode', 'loggedAt', 'kwhConsumed', 'tonsProcessed', 'kwhPerTon', 'compressorTempC', 'nh3PressureBar', 'anomalyFlag', 'status'],
        aiEmployee: prodAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Giám sát Điện năng & Áp suất NH3', [
            { label: 'Tổng nhật ký đo', collection: 'latticeCustomColdEnergyLogs', color: '#0EA5E9', targetPath: '/p/production' },
            { label: 'Cảnh báo bất thường', collection: 'latticeCustomColdEnergyLogs', filter: { anomalyFlag: true }, color: '#EF4444', targetPath: '/p/production' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Cảnh báo Điện lạnh', 'latticeCustomColdEnergyLogs', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'production-assets',
        groupTitle: prodT1,
        groupIcon: 'SettingOutlined',
        title: 'Sổ cái Thiết bị & Dây chuyền',
        icon: 'DatabaseOutlined',
        sort: 5,
        collection: 'latticeAssets',
        fields: ['code', 'name', 'kind', 'status', 'version'],
        aiEmployee: prodAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tổng quan Thiết bị & Máy nén Lạnh', [
            { label: 'Tổng thiết bị OT', collection: 'latticeAssets', color: '#0EA5E9', targetPath: '/p/production' },
            { label: 'Luật cảnh báo IoT', collection: 'latticeIncidentRules', color: '#F59E0B', targetPath: '/p/production' },
          ], { row: 0, span: 24, columns: 2 }),
          { uidSuffix: 'context', use: 'DxosContextTelemetryBlockModel', row: 1, span: 24, config: { title: 'Trạng thái Cảm biến Tài sản Trực tiếp', warningThreshold: '80', showSyncStatus: true } },
        ],
      }),
      makePage({
        key: 'production-incidents',
        groupTitle: prodT1,
        groupIcon: 'SettingOutlined',
        title: 'Hàng đợi Sự cố IoT & Cảnh báo OT',
        icon: 'AlertOutlined',
        sort: 6,
        collection: 'latticeIncidentCases',
        fields: ['code', 'name', 'assetEntityId', 'severity', 'occurrenceCount', 'status'],
        readOnly: true,
        aiEmployee: prodAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Hàng đợi Sự cố IoT Nhà máy', [
            { label: 'Tổng sự cố IoT', collection: 'latticeIncidentCases', color: '#EF4444', targetPath: '/p/production' },
            { label: 'Đang mở', collection: 'latticeIncidentCases', filter: { status: 'open' }, color: '#F59E0B', targetPath: '/p/production' },
          ], { row: 0, span: 24, columns: 2 }),
          { uidSuffix: 'proposals', use: 'DxosAiProposalBlockModel', row: 1, span: 24, config: { title: 'Đề xuất AI Xử lý Sự cố OT', targetCollection: 'latticeIncidentCases', state: 'all', pageSize: 5, showEvidence: true } },
        ],
      }),
      makePage({
        key: 'production-shifts',
        groupTitle: prodT1,
        groupIcon: 'SettingOutlined',
        title: 'Lịch phân ca & Chấm công',
        icon: 'ScheduleOutlined',
        sort: 7,
        collection: 'latticeCustomAttendanceShifts',
        fields: ['shiftCode', 'workDate', 'shiftType', 'checkInAt', 'checkOutAt', 'overtimeHours', 'status'],
        readOnly: true,
        aiEmployee: prodAi,
        calendar: { tabTitle: 'Lịch Phân ca', titleField: 'shiftCode', startField: 'checkInAt', endField: 'checkOutAt', colorField: 'status' },
        dxosBlocks: [
          kpiBlock('kpi', 'Ca Trực Vận hành của tôi', [
            { label: 'Tổng ca trực', collection: 'latticeCustomAttendanceShifts', color: '#0EA5E9', targetPath: '/p/production' },
            { label: 'Đã hoàn tất', collection: 'latticeCustomAttendanceShifts', filter: { status: 'completed' }, color: '#10B981', targetPath: '/p/production' },
          ], { row: 0, span: 24, columns: 2 }),
          kanbanScheduleBlock('sched', 'Lịch Ca Làm việc Nhà máy', 'latticeCustomAttendanceShifts', { viewMode: 'schedule', statusField: 'status', dateField: 'checkInAt', titleField: 'shiftCode', row: 1, span: 24 }),
        ],
      }),
      // Tab 2 (4)
      makePage({
        key: 'production-lots',
        groupTitle: prodT2,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Lô Kho lạnh Thành phẩm',
        icon: 'InboxOutlined',
        sort: 20,
        collection: 'latticeStockLots',
        fields: ['lotCode', 'sku', 'productName', 'warehouseCode', 'qtyOnHand', 'expiryDate', 'mktCelsius', 'status'],
        aiEmployee: prodAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tồn kho Thành phẩm Sau Cấp đông', [
            { label: 'Tổng lô kho lạnh', collection: 'latticeStockLots', color: '#0EA5E9', targetPath: '/p/production' },
            { label: 'Đang giữ kiểm dịch', collection: 'latticeStockLots', filter: { status: 'hold' }, color: '#EF4444', targetPath: '/p/production' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Lô Thành phẩm theo Trạng thái', 'latticeStockLots', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'production-deviations',
        groupTitle: prodT2,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Sai lệch QA Dây chuyền',
        icon: 'WarningOutlined',
        sort: 21,
        collection: 'latticeCustomQaDeviations',
        fields: ['capaCode', 'title', 'deviationType', 'severity', 'lotCode', 'dueDate', 'status'],
        aiEmployee: prodAi,
        kanban: { tabTitle: 'Kanban CAPA', groupField: 'status', fields: ['capaCode', 'title'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Sai lệch Dây chuyền & CAPA', [
            { label: 'Tổng hồ sơ CAPA', collection: 'latticeCustomQaDeviations', color: '#F59E0B', targetPath: '/p/production' },
            { label: 'Mức độ Nghiêm trọng', collection: 'latticeCustomQaDeviations', filter: { severity: 'critical' }, color: '#EF4444', targetPath: '/p/production' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Sai lệch theo Loại', 'latticeCustomQaDeviations', { groupBy: 'deviationType', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'production-projects',
        groupTitle: prodT2,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Dự án Cải tiến Nhà máy',
        icon: 'ProjectOutlined',
        sort: 22,
        collection: 'latticeCustomProjects',
        fields: ['code', 'projectName', 'projectType', 'priority', 'progressPct', 'targetEndDate', 'status'],
        aiEmployee: prodAi,
        kanban: { tabTitle: 'Kanban Dự án', groupField: 'status', fields: ['code', 'projectName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Dự án Cải tiến Thiết bị & Tự động hóa', [
            { label: 'Tổng dự án', collection: 'latticeCustomProjects', color: '#0EA5E9', targetPath: '/p/production' },
            { label: 'Đang thực hiện', collection: 'latticeCustomProjects', filter: { status: 'in_progress' }, color: '#10B981', targetPath: '/p/production' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Dự án Nhà máy', 'latticeCustomProjects', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      buildSharedCompliancePage({
        portalSlug: 'production',
        groupTitle: prodT2,
        groupIcon: 'SafetyCertificateOutlined',
        key: 'production-licenses',
        title: 'Chứng nhận Nhà máy & PCCC',
        sort: 23,
        readOnly: true,
        aiEmployee: prodAi,
      }),
      // Tab 3 (5)
      buildSharedAnnouncementPage({ portalSlug: 'production', groupTitle: prodT3, groupIcon: 'AppstoreOutlined', sort: 30, readOnly: true, aiEmployee: prodAi }),
      buildSharedBookingPage({ portalSlug: 'production', groupTitle: prodT3, groupIcon: 'AppstoreOutlined', title: 'Đặt Phòng/Xe/Cơm ca', sort: 31, aiEmployee: prodAi }),
      buildSharedServiceTicketPage({ portalSlug: 'production', groupTitle: prodT3, groupIcon: 'AppstoreOutlined', title: 'Phiếu Hỗ trợ IT/HC', sort: 32, aiEmployee: srcAi === prodAi ? prodAi : prodAi }),
      buildSharedDirectoryPage({ portalSlug: 'production', groupTitle: prodT3, groupIcon: 'AppstoreOutlined', title: 'Danh bạ Nhân sự', sort: 33, aiEmployee: prodAi }),
      buildSharedParaVaultPage({ portalSlug: 'production', groupTitle: prodT3, groupIcon: 'AppstoreOutlined', title: 'Kho SOP Vận hành', sort: 34, aiEmployee: prodAi }),
    ],
  };

  // ── 4. qa-haccp (7 + 4 + 4 = 15 pages) ──
  const qaAi = PORTAL_AI_EMPLOYEE_MAP['qa-haccp'];
  const qaT1 = 'Giám sát QA / Lab & HACCP';
  const qaT2 = 'Truy xuất & Kiểm soát Chuỗi';
  const qaT3 = 'Tiện ích & Không gian Chung';
  const qaPortal = {
    uid: 'ldx-portal-qa-haccp',
    slug: 'qa-haccp',
    title: 'Quản lý Chất lượng QA, Lab & HACCP',
    icon: 'ExperimentOutlined',
    color: '#D97706',
    description: 'Kiểm nghiệm Lab kháng sinh/vi sinh, điều phối CAPA HACCP, kiểm soát MKT lô lạnh, luật cảm biến và chứng nhận quốc tế.',
    isDefault: false,
    sort: 40,
    roles: ['ldx_qa_inspector', 'ldx_qa_manager', 'ldx_plant_ops', 'ldx_farm_supervisor', 'ldx_warehouse', 'ldx_auditor', 'ldx_director', 'ldx_admin'],
    pages: [
      makePage({
        key: 'qa-cockpit',
        groupTitle: qaT1,
        groupIcon: 'ExperimentOutlined',
        title: 'Trung tâm QA/HACCP & Bằng chứng AI',
        icon: 'DashboardOutlined',
        isCockpit: true,
        sort: 1,
        collection: 'latticeCustomQaDeviations',
        fields: ['capaCode', 'title', 'deviationType', 'severity', 'lotCode', 'dueDate', 'status'],
        aiEmployee: qaAi,
        pageSize: 6,
        dxosBlocks: [
          heroBlock('hero', 'Trung tâm Quản lý Chất lượng QA, Lab & Tuân thủ HACCP', 'Kiểm soát dư lượng kháng sinh/vi sinh theo chuẩn EU/US/JP, xử lý sai lệch CAPA và bằng chứng AI đối chiếu SOP P.A.R.A.', 'DX-OS · QA / HACCP', '#D97706', [
            { label: 'Phiếu Kiểm nghiệm Lab', path: '/p/qa-haccp/qa-lab', primary: true },
            { label: 'Kho SOP HACCP', path: '/p/qa-haccp/qa-sop' },
          ], { row: 0, span: 24 }),
          kpiBlock('kpi', 'Chỉ số Chất lượng & An toàn Thực phẩm', [
            { label: 'Hồ sơ CAPA', collection: 'latticeCustomQaDeviations', color: '#D97706', targetPath: '/p/qa-haccp' },
            { label: 'Phiếu kiểm nghiệm Lab', collection: 'latticeCustomLabInspections', color: '#2563EB', targetPath: '/p/qa-haccp' },
            { label: 'Lô kho lạnh kiểm soát', collection: 'latticeStockLots', color: '#10B981', targetPath: '/p/qa-haccp' },
            { label: 'Luật cảnh báo NGSI-LD', collection: 'latticeIncidentRules', color: '#8B5CF6', targetPath: '/p/qa-haccp' },
          ], { row: 1, span: 24, columns: 4 }),
          { uidSuffix: 'context', use: 'DxosContextTelemetryBlockModel', row: 2, span: 12, config: { title: 'Ngữ cảnh Nhiệt độ Kho & Lab NGSI-LD', warningThreshold: '80', showSyncStatus: true } },
          { uidSuffix: 'proposals', use: 'DxosAiProposalBlockModel', row: 2, span: 12, config: { title: 'Đề xuất AI Khắc phục Sai lệch HACCP', targetCollection: 'latticeIncidentCases', state: 'all', pageSize: 5, showEvidence: true } },
          paraBlock('para', 'Kho SOP HACCP & Truy xuất Nguồn gốc', { paraSpace: 'areas', pageSize: 5, row: 3, span: 24 }),
        ],
      }),
      makePage({
        key: 'qa-lab',
        groupTitle: qaT1,
        groupIcon: 'ExperimentOutlined',
        title: 'Phiếu Kiểm nghiệm Lab & COA',
        icon: 'FileDoneOutlined',
        sort: 2,
        collection: 'latticeCustomLabInspections',
        fields: ['inspectionCode', 'sampleType', 'targetMarket', 'antibioticPpb', 'microbeCfu', 'heavyMetalPpm', 'result', 'testedAt'],
        aiEmployee: qaAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Thống kê Mẫu Kiểm nghiệm Lab', [
            { label: 'Tổng mẫu Lab', collection: 'latticeCustomLabInspections', color: '#2563EB', targetPath: '/p/qa-haccp' },
            { label: 'Đạt chuẩn (Pass)', collection: 'latticeCustomLabInspections', filter: { result: 'pass' }, color: '#10B981', targetPath: '/p/qa-haccp' },
            { label: 'Không đạt (Fail)', collection: 'latticeCustomLabInspections', filter: { result: 'fail' }, color: '#EF4444', targetPath: '/p/qa-haccp' },
          ], { row: 0, span: 24, columns: 3 }),
          biBlock('bi', 'Phân bổ Kết quả Kiểm nghiệm theo Thị trường', 'latticeCustomLabInspections', { groupBy: 'targetMarket', secondaryGroupBy: 'result', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'qa-deviations',
        groupTitle: qaT1,
        groupIcon: 'ExperimentOutlined',
        title: 'Sai lệch HACCP & CAPA',
        icon: 'AlertOutlined',
        sort: 3,
        collection: 'latticeCustomQaDeviations',
        fields: ['capaCode', 'title', 'deviationType', 'severity', 'lotCode', 'dueDate', 'status'],
        aiEmployee: qaAi,
        kanban: { tabTitle: 'Kanban CAPA', groupField: 'status', fields: ['capaCode', 'title'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Theo dõi Sai lệch & CAPA', [
            { label: 'Tổng phiếu CAPA', collection: 'latticeCustomQaDeviations', color: '#D97706', targetPath: '/p/qa-haccp' },
            { label: 'Đã xác minh đóng', collection: 'latticeCustomQaDeviations', filter: { status: 'closed' }, color: '#10B981', targetPath: '/p/qa-haccp' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Trao đổi & Phê duyệt Hồ sơ CAPA', 'latticeCustomQaDeviations', { row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'qa-lots',
        groupTitle: qaT1,
        groupIcon: 'ExperimentOutlined',
        title: 'Lô Kho lạnh & Kiểm soát MKT',
        icon: 'InboxOutlined',
        sort: 4,
        collection: 'latticeStockLots',
        fields: ['lotCode', 'sku', 'productName', 'warehouseCode', 'qtyOnHand', 'expiryDate', 'mktCelsius', 'status', 'holdReason'],
        aiEmployee: qaAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Kiểm soát MKT & Giữ/Nhả Lô', [
            { label: 'Tổng lô kho lạnh', collection: 'latticeStockLots', color: '#2563EB', targetPath: '/p/qa-haccp' },
            { label: 'Đang giữ (Hold)', collection: 'latticeStockLots', filter: { status: 'hold' }, color: '#EF4444', targetPath: '/p/qa-haccp' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Tình trạng Lô Kho lạnh', 'latticeStockLots', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'qa-rules',
        groupTitle: qaT1,
        groupIcon: 'ExperimentOutlined',
        title: 'Luật Cảnh báo Cảm biến NGSI-LD',
        icon: 'RadarChartOutlined',
        sort: 5,
        collection: 'latticeIncidentRules',
        fields: ['code', 'name', 'assetEntityId', 'attribute', 'operator', 'threshold', 'unit', 'severity'],
        readOnly: true,
        aiEmployee: qaAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Luật Giám sát Ngưỡng Lạnh NGSI-LD', [
            { label: 'Tổng luật cảnh báo', collection: 'latticeIncidentRules', color: '#8B5CF6', targetPath: '/p/qa-haccp' },
            { label: 'Cảnh báo Nghiêm trọng', collection: 'latticeIncidentRules', filter: { severity: 'critical' }, color: '#EF4444', targetPath: '/p/qa-haccp' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Sự cố Giám sát theo Mức độ', 'latticeIncidentCases', { groupBy: 'severity', row: 1, span: 24 }),
        ],
      }),
      buildSharedCompliancePage({
        portalSlug: 'qa-haccp',
        groupTitle: qaT1,
        groupIcon: 'ExperimentOutlined',
        key: 'qa-licenses',
        title: 'Giấy phép & Chứng nhận HACCP/ISO/ASC',
        sort: 6,
        readOnly: false,
        aiEmployee: qaAi,
        includeCalendar: true,
      }),
      buildSharedParaVaultPage({
        portalSlug: 'qa-haccp',
        groupTitle: qaT1,
        groupIcon: 'ExperimentOutlined',
        key: 'qa-sop',
        title: 'Kho SOP HACCP & Truy xuất',
        sort: 7,
        aiEmployee: qaAi,
      }),
      // Tab 2 (4)
      makePage({
        key: 'qa-batches',
        groupTitle: qaT2,
        groupIcon: 'AuditOutlined',
        title: 'Lô Thu hoạch chờ kiểm mẫu',
        icon: 'GoldOutlined',
        sort: 20,
        collection: 'latticeCustomHarvestBatches',
        fields: ['batchCode', 'name', 'harvestDate', 'weightKg', 'grade', 'antibioticPass', 'status'],
        aiEmployee: qaAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Kiểm mẫu Lô Thu hoạch Đầu vào', [
            { label: 'Tổng lô thu hoạch', collection: 'latticeCustomHarvestBatches', color: '#059669', targetPath: '/p/qa-haccp' },
            { label: 'Đang lấy mẫu', collection: 'latticeCustomHarvestBatches', filter: { status: 'sampled' }, color: '#F59E0B', targetPath: '/p/qa-haccp' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Trạng thái Kiểm mẫu Lô Thu hoạch', 'latticeCustomHarvestBatches', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'qa-runs',
        groupTitle: qaT2,
        groupIcon: 'AuditOutlined',
        title: 'Lệnh Sản xuất kiểm soát CCP',
        icon: 'ThunderboltOutlined',
        sort: 21,
        collection: 'latticeCustomProductionRuns',
        fields: ['runCode', 'lineName', 'coreTempC', 'yieldPct', 'startedAt', 'status'],
        aiEmployee: qaAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Kiểm soát Điểm tới hạn CCP (IQF)', [
            { label: 'Tổng mẻ sản xuất', collection: 'latticeCustomProductionRuns', color: '#0EA5E9', targetPath: '/p/qa-haccp' },
            { label: 'Đang giữ QA Hold', collection: 'latticeCustomProductionRuns', filter: { status: 'qa_hold' }, color: '#EF4444', targetPath: '/p/qa-haccp' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Trạng thái Mẻ IQF', 'latticeCustomProductionRuns', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      buildSharedProjectTasksPage({
        portalSlug: 'qa-haccp',
        groupTitle: qaT2,
        groupIcon: 'AuditOutlined',
        key: 'qa-tasks',
        title: 'Công việc Dự án QA',
        sort: 22,
        aiEmployee: qaAi,
      }),
      makePage({
        key: 'qa-training',
        groupTitle: qaT2,
        groupIcon: 'AuditOutlined',
        title: 'Đào tạo An toàn Thực phẩm',
        icon: 'SafetyCertificateOutlined',
        sort: 23,
        collection: 'latticeCustomTrainingHse',
        fields: ['certCode', 'certType', 'certName', 'issuedDate', 'expiryDate', 'daysUntilExpiry', 'status'],
        readOnly: true,
        aiEmployee: qaAi,
        kanban: { tabTitle: 'Trạng thái Chứng chỉ', groupField: 'status', fields: ['certCode', 'certName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Chứng chỉ Đào tạo An toàn Thực phẩm', [
            { label: 'Tổng chứng chỉ cá nhân', collection: 'latticeCustomTrainingHse', color: '#D97706', targetPath: '/p/qa-haccp' },
            { label: 'Còn hiệu lực', collection: 'latticeCustomTrainingHse', filter: { status: 'valid' }, color: '#10B981', targetPath: '/p/qa-haccp' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Loại Chứng chỉ HSE/HACCP', 'latticeCustomTrainingHse', { groupBy: 'certType', row: 1, span: 24 }),
        ],
      }),
      // Tab 3 (4)
      buildSharedAnnouncementPage({ portalSlug: 'qa-haccp', groupTitle: qaT3, groupIcon: 'AppstoreOutlined', sort: 30, readOnly: true, aiEmployee: qaAi }),
      buildSharedBookingPage({ portalSlug: 'qa-haccp', groupTitle: qaT3, groupIcon: 'AppstoreOutlined', title: 'Đặt Phòng/Xe', sort: 31, aiEmployee: qaAi }),
      buildSharedServiceTicketPage({ portalSlug: 'qa-haccp', groupTitle: qaT3, groupIcon: 'AppstoreOutlined', title: 'Phiếu Hỗ trợ IT/HC', sort: 32, aiEmployee: qaAi }),
      buildSharedDirectoryPage({ portalSlug: 'qa-haccp', groupTitle: qaT3, groupIcon: 'AppstoreOutlined', title: 'Danh bạ Nhân sự', sort: 33, aiEmployee: qaAi }),
    ],
  };

  // ── 5. coldchain (6 + 4 + 5 = 15 pages) — NOTE: ldx_driver is in coldchain, NEVER cite latticeIncidentCases! ──
  const coldAi = PORTAL_AI_EMPLOYEE_MAP.coldchain;
  const coldT1 = 'Điều hành Kho lạnh & Chuỗi lạnh';
  const coldT2 = 'Kế hoạch & Tuân thủ Chuỗi lạnh';
  const coldT3 = 'Tiện ích & Không gian Chung';
  const coldchainPortal = {
    uid: 'ldx-portal-coldchain',
    slug: 'coldchain',
    title: 'Kho lạnh WMS, Chuỗi lạnh & Vận tải',
    icon: 'CarOutlined',
    color: '#10B981',
    description: 'Điều hành chuỗi lạnh 5 bước, xuất nhập kho lạnh FEFO, điều phối container reefer, chứng từ ePOD ký số Ed25519 và bản đồ cảng.',
    isDefault: false,
    sort: 50,
    roles: ['ldx_warehouse', 'ldx_dispatcher', 'ldx_driver', 'ldx_ot_engineer', 'ldx_qa_manager', 'ldx_export_sales', 'ldx_auditor', 'ldx_director', 'ldx_admin'],
    pages: [
      makePage({
        key: 'coldchain-cockpit',
        groupTitle: coldT1,
        groupIcon: 'CarOutlined',
        title: 'Điều hành Chuỗi lạnh 5 bước (WebGIS + WMS)',
        icon: 'DashboardOutlined',
        isCockpit: true,
        sort: 1,
        collection: 'latticeOrders',
        fields: ['code', 'name', 'customer', 'origin', 'destination', 'quantity', 'status'],
        aiEmployee: coldAi,
        pageSize: 6,
        dxosBlocks: [
          heroBlock('hero', 'Điều hành Kho lạnh WMS FEFO & Vận tải Container Lạnh 5 bước', 'Phối hợp liên thông Kinh doanh → Quản lý → Thủ kho FEFO → Điều phối → Tài xế ePOD trên bản đồ WebGIS trực tiếp.', 'DX-OS · CHUỖI LẠNH', '#10B981', [
            { label: 'Xuất kho FEFO', path: '/p/coldchain/coldchain-lots', primary: true },
            { label: 'Hộp việc Giao nhận', path: '/p/coldchain/coldchain-orders' },
          ], { row: 0, span: 24 }),
          kpiBlock('kpi', 'Chỉ số Chuỗi lạnh & Kho WMS', [
            { label: 'Tổng đơn vận chuyển', collection: 'latticeOrders', color: '#10B981', targetPath: '/p/coldchain' },
            { label: 'Lô tồn kho lạnh', collection: 'latticeStockLots', color: '#2563EB', targetPath: '/p/coldchain' },
            { label: 'Chứng từ ePOD Ed25519', collection: 'latticeEpodRecords', color: '#8B5CF6', targetPath: '/p/coldchain' },
            { label: 'Kho & Cảng xuất khẩu', collection: 'latticeLocations', color: '#F59E0B', targetPath: '/p/coldchain' },
          ], { row: 1, span: 24, columns: 4 }),
          { uidSuffix: 'webgis', use: 'DxosWebGisBlockModel', row: 2, span: 12, config: { title: 'Bản đồ Tuyến Container & Kho lạnh WebGIS', defaultOrganizationId: '', centerLat: 10.6, centerLng: 106.4, showTwinOverlay: true } },
          { uidSuffix: 'wms', use: 'DxosWmsOpsBlockModel', row: 2, span: 12, config: { title: 'Vận hành Kho FEFO & Nhập lô hàng loạt', defaultOrganizationId: '', defaultTab: 'fefo', defaultImportCollection: 'latticeStockLots', showBulkImport: true } },
          kanbanScheduleBlock('kanban', 'Bảng Kanban & Lịch Giao nhận Container', 'latticeOrders', { viewMode: 'kanban', statusField: 'status', titleField: 'name', row: 3, span: 24 }),
        ],
      }),
      makePage({
        key: 'coldchain-lots',
        groupTitle: coldT1,
        groupIcon: 'CarOutlined',
        title: 'Lô Tồn kho Lạnh & Xuất FEFO',
        icon: 'InboxOutlined',
        sort: 2,
        collection: 'latticeStockLots',
        fields: ['lotCode', 'sku', 'productName', 'warehouseCode', 'qtyOnHand', 'qtyReserved', 'expiryDate', 'mktCelsius', 'status'],
        aiEmployee: coldAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tồn kho Lạnh FEFO', [
            { label: 'Tổng lô kho lạnh', collection: 'latticeStockLots', color: '#2563EB', targetPath: '/p/coldchain' },
            { label: 'Đang giữ kiểm dịch', collection: 'latticeStockLots', filter: { status: 'hold' }, color: '#EF4444', targetPath: '/p/coldchain' },
          ], { row: 0, span: 24, columns: 2 }),
          { uidSuffix: 'wms', use: 'DxosWmsOpsBlockModel', row: 1, span: 24, config: { title: 'Xuất kho FEFO & Kiểm soát MKT', defaultOrganizationId: '', defaultTab: 'fefo', defaultImportCollection: 'latticeStockLots', showBulkImport: true } },
        ],
      }),
      makePage({
        key: 'coldchain-orders',
        groupTitle: coldT1,
        groupIcon: 'CarOutlined',
        title: 'Đơn Vận tải Container',
        icon: 'CarOutlined',
        sort: 3,
        collection: 'latticeOrders',
        fields: ['code', 'name', 'customer', 'origin', 'destination', 'quantity', 'status'],
        aiEmployee: coldAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Điều phối Đơn Vận tải Container', [
            { label: 'Tổng đơn vận chuyển', collection: 'latticeOrders', color: '#10B981', targetPath: '/p/coldchain' },
            { label: 'Đang vận chuyển', collection: 'latticeOrders', filter: { status: 'in_transit' }, color: '#2563EB', targetPath: '/p/coldchain' },
          ], { row: 0, span: 24, columns: 2 }),
          kanbanScheduleBlock('kanban', 'Kanban & Lịch Giao hàng Container', 'latticeOrders', { viewMode: 'kanban', statusField: 'status', titleField: 'name', row: 1, span: 12 }),
          workbenchBlock('wb', 'Chứng từ & Chatter Đơn Vận tải', 'latticeOrders', { row: 1, span: 12 }),
        ],
      }),
      makePage({
        key: 'coldchain-order-lines',
        groupTitle: coldT1,
        groupIcon: 'CarOutlined',
        title: 'Chi tiết Dòng hàng Xuất kho',
        icon: 'UnorderedListOutlined',
        sort: 4,
        collection: 'latticeOrderLines',
        fields: ['orderCode', 'lineNo', 'sku', 'productName', 'lotCode', 'requestedQty', 'allocatedQty', 'status'],
        aiEmployee: coldAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Phân bổ Lô FEFO theo Dòng đơn', [
            { label: 'Tổng dòng hàng xuất', collection: 'latticeOrderLines', color: '#10B981', targetPath: '/p/coldchain' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Dòng hàng theo Trạng thái', 'latticeOrderLines', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'coldchain-epod',
        groupTitle: coldT1,
        groupIcon: 'CarOutlined',
        title: 'Chứng từ ePOD & Chữ ký Ed25519',
        icon: 'AuditOutlined',
        sort: 5,
        collection: 'latticeEpodRecords',
        fields: ['epodUid', 'trackingCode', 'orderCode', 'recipientName', 'deliveredQty', 'deliveredAt', 'status'],
        readOnly: true,
        aiEmployee: coldAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Chứng từ Giao nhận Điện tử ePOD', [
            { label: 'Tổng biên bản ePOD', collection: 'latticeEpodRecords', color: '#8B5CF6', targetPath: '/p/coldchain' },
            { label: 'Đã giao thành công', collection: 'latticeEpodRecords', filter: { status: 'delivered' }, color: '#10B981', targetPath: '/p/coldchain' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Xác thực Chữ ký PKI Ed25519 & Xuất Báo cáo', 'latticeEpodRecords', { showVoucherActions: false, row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'coldchain-locations',
        groupTitle: coldT1,
        groupIcon: 'CarOutlined',
        title: 'Mạng lưới Kho lạnh & Cảng Xuất',
        icon: 'GlobalOutlined',
        sort: 6,
        collection: 'latticeLocations',
        fields: ['code', 'name', 'kind', 'address', 'active'],
        aiEmployee: coldAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Hệ thống Kho lạnh, Trạm & Cảng', [
            { label: 'Tổng điểm hạ tầng', collection: 'latticeLocations', color: '#10B981', targetPath: '/p/coldchain' },
          ], { row: 0, span: 24, columns: 2 }),
          { uidSuffix: 'webgis', use: 'DxosWebGisBlockModel', row: 1, span: 24, config: { title: 'Bản đồ Kho lạnh & Cảng Xuất khẩu', defaultOrganizationId: '', centerLat: 10.6, centerLng: 106.4, showTwinOverlay: true } },
        ],
      }),
      // Tab 2 (4)
      makePage({
        key: 'coldchain-projects',
        groupTitle: coldT2,
        groupIcon: 'ProjectOutlined',
        title: 'Dự án Tối ưu Chuỗi lạnh',
        icon: 'ProjectOutlined',
        sort: 20,
        collection: 'latticeCustomProjects',
        fields: ['code', 'projectName', 'projectType', 'priority', 'progressPct', 'targetEndDate', 'status'],
        aiEmployee: coldAi,
        kanban: { tabTitle: 'Kanban Dự án', groupField: 'status', fields: ['code', 'projectName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Dự án Chuỗi lạnh & Vận tải', [
            { label: 'Tổng dự án', collection: 'latticeCustomProjects', color: '#10B981', targetPath: '/p/coldchain' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Trạng thái Dự án', 'latticeCustomProjects', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      buildSharedProjectTasksPage({
        portalSlug: 'coldchain',
        groupTitle: coldT2,
        groupIcon: 'ProjectOutlined',
        key: 'coldchain-tasks',
        title: 'Công việc Giao vận Liên phòng ban',
        sort: 21,
        aiEmployee: coldAi,
        includeCalendar: true,
      }),
      buildSharedCompliancePage({
        portalSlug: 'coldchain',
        groupTitle: coldT2,
        groupIcon: 'ProjectOutlined',
        key: 'coldchain-licenses',
        title: 'Chứng nhận Chuỗi lạnh & ATVS',
        sort: 22,
        readOnly: true,
        aiEmployee: coldAi,
      }),
      makePage({
        key: 'coldchain-it-assets',
        groupTitle: coldT2,
        groupIcon: 'ProjectOutlined',
        title: 'Tài sản & Thiết bị Cấp phát của tôi',
        icon: 'LaptopOutlined',
        sort: 23,
        collection: 'latticeCustomItAssets',
        fields: ['code', 'assetName', 'category', 'serialNo', 'modelSpec', 'assignedAt', 'status'],
        readOnly: true,
        aiEmployee: coldAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Thiết bị Barcode / GPS / BHLĐ Cá nhân', [
            { label: 'Thiết bị được cấp', collection: 'latticeCustomItAssets', color: '#10B981', targetPath: '/p/coldchain' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân loại Thiết bị Cá nhân', 'latticeCustomItAssets', { groupBy: 'category', row: 1, span: 24 }),
        ],
      }),
      // Tab 3 (5)
      buildSharedAnnouncementPage({ portalSlug: 'coldchain', groupTitle: coldT3, groupIcon: 'AppstoreOutlined', sort: 30, readOnly: true, aiEmployee: coldAi }),
      buildSharedBookingPage({ portalSlug: 'coldchain', groupTitle: coldT3, groupIcon: 'AppstoreOutlined', title: 'Đặt Xe/Phòng họp', sort: 31, aiEmployee: coldAi }),
      buildSharedServiceTicketPage({ portalSlug: 'coldchain', groupTitle: coldT3, groupIcon: 'AppstoreOutlined', title: 'Phiếu Hỗ trợ IT/HC', sort: 32, aiEmployee: coldAi }),
      buildSharedDirectoryPage({ portalSlug: 'coldchain', groupTitle: coldT3, groupIcon: 'AppstoreOutlined', title: 'Danh bạ Nhân sự', sort: 33, aiEmployee: coldAi }),
      buildSharedParaVaultPage({ portalSlug: 'coldchain', groupTitle: coldT3, groupIcon: 'AppstoreOutlined', title: 'Kho SOP Chuỗi lạnh', sort: 34, aiEmployee: coldAi }),
    ],
  };

  // ── 6. export-sales (7 + 4 + 5 = 16 pages) — NEVER expose unitCost or grossMargin! ──
  const salesAi = PORTAL_AI_EMPLOYEE_MAP['export-sales'];
  const salesT1 = 'Thương mại, CRM & Xuất khẩu';
  const salesT2 = 'Đối soát, Giao vận & Thị trường';
  const salesT3 = 'Tiện ích & Không gian Chung';
  const exportSalesPortal = {
    uid: 'ldx-portal-export-sales',
    slug: 'export-sales',
    title: 'Thương mại, CRM Đa kênh & Xuất khẩu',
    icon: 'GlobalOutlined',
    color: '#6366F1',
    description: 'Quản lý phễu CRM bán hàng, báo giá B2B, hợp đồng xuất khẩu quốc tế, khách hàng, SKU và bộ chứng từ hải quan PKI.',
    isDefault: false,
    sort: 60,
    roles: ['ldx_export_sales', 'ldx_dispatcher', 'ldx_finance', 'ldx_qa_manager', 'ldx_auditor', 'ldx_director', 'ldx_admin'],
    pages: [
      makePage({
        key: 'export-cockpit',
        groupTitle: salesT1,
        groupIcon: 'GlobalOutlined',
        title: 'Điều hành Thương mại & Xuất khẩu',
        icon: 'DashboardOutlined',
        isCockpit: true,
        sort: 1,
        collection: 'latticeCustomExportContracts',
        fields: ['contractCode', 'name', 'marketZone', 'incoterm', 'quantityKg', 'contractValueUsd', 'etdDate', 'status'],
        omitFormFields: ['unitCost', 'grossMargin'],
        aiEmployee: salesAi,
        pageSize: 6,
        dxosBlocks: [
          heroBlock('hero', 'Điều hành Thương mại Đa kênh, CRM & Xuất khẩu Quốc tế', 'Quản trị phễu khách hàng CRM, lập báo giá B2B, theo dõi hợp đồng EU/US/JP và chứng từ thông quan C/O EUR.1.', 'DX-OS · XUẤT KHẨU & CRM', '#6366F1', [
            { label: 'Phễu Cơ hội CRM', path: '/p/export-sales/export-crm-leads', primary: true },
            { label: 'Lập Báo giá B2B', path: '/p/export-sales/export-sales-quotes' },
          ], { row: 0, span: 24 }),
          kpiBlock('kpi', 'Chỉ số Thương mại & Xuất khẩu', [
            { label: 'Cơ hội CRM', collection: 'latticeCustomCrmLeads', color: '#6366F1', targetPath: '/p/export-sales' },
            { label: 'Báo giá B2B', collection: 'latticeCustomSalesQuotes', color: '#2563EB', targetPath: '/p/export-sales' },
            { label: 'Hợp đồng Xuất khẩu', collection: 'latticeCustomExportContracts', color: '#10B981', targetPath: '/p/export-sales' },
            { label: 'Chứng từ Hải quan', collection: 'latticeCustomCustomsDocs', color: '#F59E0B', targetPath: '/p/export-sales' },
          ], { row: 1, span: 24, columns: 4 }),
          biBlock('bi', 'Doanh số Hợp đồng theo Thị trường', 'latticeCustomExportContracts', { groupBy: 'marketZone', metricOp: 'sum', metricField: 'contractValueUsd', row: 2, span: 12 }),
          tasksBlock('tasks', 'Hộp việc Phê duyệt Báo giá & Chứng từ', { row: 2, span: 12 }),
        ],
      }),
      makePage({
        key: 'export-crm-leads',
        groupTitle: salesT1,
        groupIcon: 'GlobalOutlined',
        title: 'Phễu Cơ hội Bán hàng CRM',
        icon: 'FunnelPlotOutlined',
        sort: 2,
        collection: 'latticeCustomCrmLeads',
        fields: ['code', 'leadName', 'companyName', 'channel', 'stage', 'estimatedValueVnd', 'probabilityPct', 'expectedCloseDate'],
        aiEmployee: salesAi,
        kanban: { tabTitle: 'Kanban Phễu CRM', groupField: 'stage', fields: ['code', 'leadName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Chỉ số Phễu Cơ hội CRM', [
            { label: 'Tổng cơ hội CRM', collection: 'latticeCustomCrmLeads', color: '#6366F1', targetPath: '/p/export-sales' },
            { label: 'Đã chốt thắng (Won)', collection: 'latticeCustomCrmLeads', filter: { stage: 'won' }, color: '#10B981', targetPath: '/p/export-sales' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Cơ hội CRM theo Giai đoạn', 'latticeCustomCrmLeads', { groupBy: 'stage', metricOp: 'sum', metricField: 'estimatedValueVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'export-sales-quotes',
        groupTitle: salesT1,
        groupIcon: 'GlobalOutlined',
        title: 'Báo giá & Đơn đặt hàng B2B',
        icon: 'FileTextOutlined',
        sort: 3,
        collection: 'latticeCustomSalesQuotes',
        fields: ['code', 'quoteTitle', 'buyerName', 'channel', 'currency', 'totalAmount', 'validUntil', 'status'],
        aiEmployee: salesAi,
        kanban: { tabTitle: 'Kanban Báo giá', groupField: 'status', fields: ['code', 'quoteTitle'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Tình trạng Báo giá B2B', [
            { label: 'Tổng báo giá', collection: 'latticeCustomSalesQuotes', color: '#6366F1', targetPath: '/p/export-sales' },
            { label: 'Đã chấp nhận', collection: 'latticeCustomSalesQuotes', filter: { status: 'accepted' }, color: '#10B981', targetPath: '/p/export-sales' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Chứng từ Báo giá & Trao đổi B2B', 'latticeCustomSalesQuotes', { row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'export-contracts',
        groupTitle: salesT1,
        groupIcon: 'GlobalOutlined',
        title: 'Hợp đồng Xuất khẩu Quốc tế',
        icon: 'FileProtectOutlined',
        sort: 4,
        collection: 'latticeCustomExportContracts',
        fields: ['contractCode', 'name', 'buyer', 'sku', 'marketZone', 'incoterm', 'quantityKg', 'contractValueUsd', 'etdDate', 'portOfDestination', 'status'],
        omitFormFields: ['unitCost', 'grossMargin'],
        aiEmployee: salesAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tổng hợp Hợp đồng Xuất khẩu', [
            { label: 'Tổng hợp đồng', collection: 'latticeCustomExportContracts', color: '#6366F1', targetPath: '/p/export-sales' },
            { label: 'Đang thực hiện', collection: 'latticeCustomExportContracts', filter: { status: 'in_fulfillment' }, color: '#2563EB', targetPath: '/p/export-sales' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Giá trị Hợp đồng theo Thị trường', 'latticeCustomExportContracts', { groupBy: 'marketZone', metricOp: 'sum', metricField: 'contractValueUsd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'export-buyers',
        groupTitle: salesT1,
        groupIcon: 'GlobalOutlined',
        title: 'Khách hàng Nhập khẩu Quốc tế',
        icon: 'TeamOutlined',
        sort: 5,
        collection: 'latticeCustomBuyers',
        fields: ['code', 'name', 'country', 'marketZone', 'incotermDefault', 'creditLimitUsd', 'status'],
        aiEmployee: salesAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Danh bạ Khách mua Quốc tế', [
            { label: 'Tổng khách hàng', collection: 'latticeCustomBuyers', color: '#6366F1', targetPath: '/p/export-sales' },
            { label: 'Đang giao dịch', collection: 'latticeCustomBuyers', filter: { status: 'active' }, color: '#10B981', targetPath: '/p/export-sales' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Khách hàng theo Khu vực', 'latticeCustomBuyers', { groupBy: 'marketZone', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'export-catalog',
        groupTitle: salesT1,
        groupIcon: 'GlobalOutlined',
        title: 'Danh mục SKU & Giá xuất khẩu',
        icon: 'TagsOutlined',
        sort: 6,
        collection: 'latticeCustomProductCatalog',
        fields: ['skuCode', 'name', 'category', 'targetTempC', 'shelfLifeDays', 'uom', 'exportPriceUsd', 'standardMarket', 'status'],
        omitFormFields: ['unitCost', 'grossMargin'],
        readOnly: true,
        aiEmployee: salesAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Danh mục SKU Xuất khẩu', [
            { label: 'Tổng SKU xuất khẩu', collection: 'latticeCustomProductCatalog', color: '#6366F1', targetPath: '/p/export-sales' },
            { label: 'Đang kinh doanh', collection: 'latticeCustomProductCatalog', filter: { status: 'active' }, color: '#10B981', targetPath: '/p/export-sales' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ SKU theo Nhóm sản phẩm', 'latticeCustomProductCatalog', { groupBy: 'category', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'export-customs',
        groupTitle: salesT1,
        groupIcon: 'GlobalOutlined',
        title: 'Chứng từ Hải quan, C/O & Kiểm dịch',
        icon: 'SafetyCertificateOutlined',
        sort: 7,
        collection: 'latticeCustomCustomsDocs',
        fields: ['docCode', 'docType', 'containerNo', 'sealNo', 'vesselName', 'pkiMerkleHash', 'status'],
        aiEmployee: salesAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tình trạng Thông quan & C/O', [
            { label: 'Tổng chứng từ hải quan', collection: 'latticeCustomCustomsDocs', color: '#6366F1', targetPath: '/p/export-sales' },
            { label: 'Đã thông quan', collection: 'latticeCustomCustomsDocs', filter: { status: 'cleared' }, color: '#10B981', targetPath: '/p/export-sales' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Chứng từ theo Loại', 'latticeCustomCustomsDocs', { groupBy: 'docType', row: 1, span: 24 }),
        ],
      }),
      // Tab 2 (4)
      makePage({
        key: 'export-claims',
        groupTitle: salesT2,
        groupIcon: 'SolutionOutlined',
        title: 'Đối soát & Bồi thường Đối tác SLA',
        icon: 'ReconciliationOutlined',
        sort: 20,
        collection: 'latticeCustomPartnerClaims',
        fields: ['claimCode', 'partnerCode', 'severity', 'claimAmountVnd', 'settlementStatus', 'status'],
        aiEmployee: salesAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Hồ sơ Đối soát SLA Đối tác', [
            { label: 'Tổng hồ sơ khiếu nại', collection: 'latticeCustomPartnerClaims', color: '#7C3AED', targetPath: '/p/export-sales' },
            { label: 'Đã tất toán', collection: 'latticeCustomPartnerClaims', filter: { settlementStatus: 'settled' }, color: '#10B981', targetPath: '/p/export-sales' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Chứng từ & Đối soát SLA', 'latticeCustomPartnerClaims', { row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'export-orders',
        groupTitle: salesT2,
        groupIcon: 'SolutionOutlined',
        title: 'Tiến độ Đơn Vận tải Container',
        icon: 'CarOutlined',
        sort: 21,
        collection: 'latticeOrders',
        fields: ['code', 'name', 'customer', 'origin', 'destination', 'quantity', 'status'],
        aiEmployee: salesAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tiến độ Giao hàng Xuất khẩu', [
            { label: 'Tổng đơn vận chuyển', collection: 'latticeOrders', color: '#10B981', targetPath: '/p/export-sales' },
          ], { row: 0, span: 24, columns: 2 }),
          kanbanScheduleBlock('kanban', 'Bảng Kanban Tiến độ Đơn hàng', 'latticeOrders', { viewMode: 'kanban', statusField: 'status', titleField: 'name', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'export-projects',
        groupTitle: salesT2,
        groupIcon: 'SolutionOutlined',
        title: 'Dự án Phát triển Thị trường',
        icon: 'ProjectOutlined',
        sort: 22,
        collection: 'latticeCustomProjects',
        fields: ['code', 'projectName', 'projectType', 'priority', 'progressPct', 'targetEndDate', 'status'],
        aiEmployee: salesAi,
        kanban: { tabTitle: 'Kanban Dự án', groupField: 'status', fields: ['code', 'projectName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Dự án Mở rộng Thị trường Xuất khẩu', [
            { label: 'Tổng dự án', collection: 'latticeCustomProjects', color: '#6366F1', targetPath: '/p/export-sales' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Trạng thái Dự án', 'latticeCustomProjects', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      buildSharedCompliancePage({
        portalSlug: 'export-sales',
        groupTitle: salesT2,
        groupIcon: 'SolutionOutlined',
        key: 'export-licenses',
        title: 'Chứng nhận Xuất khẩu (ASC/HACCP)',
        sort: 23,
        readOnly: true,
        aiEmployee: salesAi,
      }),
      // Tab 3 (5)
      buildSharedAnnouncementPage({ portalSlug: 'export-sales', groupTitle: salesT3, groupIcon: 'AppstoreOutlined', sort: 30, readOnly: true, aiEmployee: salesAi }),
      buildSharedBookingPage({ portalSlug: 'export-sales', groupTitle: salesT3, groupIcon: 'AppstoreOutlined', title: 'Đặt Phòng họp/Xe Tiếp khách', sort: 31, aiEmployee: salesAi }),
      buildSharedServiceTicketPage({ portalSlug: 'export-sales', groupTitle: salesT3, groupIcon: 'AppstoreOutlined', title: 'Phiếu Hỗ trợ IT/HC', sort: 32, aiEmployee: salesAi }),
      buildSharedDirectoryPage({ portalSlug: 'export-sales', groupTitle: salesT3, groupIcon: 'AppstoreOutlined', title: 'Danh bạ Nhân sự', sort: 33, aiEmployee: salesAi }),
      buildSharedParaVaultPage({ portalSlug: 'export-sales', groupTitle: salesT3, groupIcon: 'AppstoreOutlined', title: 'Kho SOP Thương mại', sort: 34, aiEmployee: salesAi }),
    ],
  };

  // ── 7. hr-hse (8 + 4 + 4 = 16 pages) ──
  const hrAi = PORTAL_AI_EMPLOYEE_MAP['hr-hse'];
  const hrT1 = 'Quản trị Nhân sự, Lương & Tuyển dụng';
  const hrT2 = 'An toàn HSE, Hợp đồng & Ngân sách';
  const hrT3 = 'Tiện ích & Không gian Chung';
  const hrPortal = {
    uid: 'ldx-portal-hr-hse',
    slug: 'hr-hse',
    title: 'Quản trị Nhân sự, Tuyển dụng, Lương & HSE',
    icon: 'TeamOutlined',
    color: '#EC4899',
    description: 'Quản trị hồ sơ nhân sự, phễu tuyển dụng, bảng lương toàn công ty, BHXH, điều độ ca lạnh, đào tạo HSE và phúc lợi.',
    isDefault: false,
    sort: 70,
    roles: ['ldx_hr', 'ldx_auditor', 'ldx_director', 'ldx_admin'],
    pages: [
      makePage({
        key: 'hr-hse-cockpit',
        groupTitle: hrT1,
        groupIcon: 'TeamOutlined',
        title: 'Điều hành Nhân sự, Lương & HSE',
        icon: 'DashboardOutlined',
        isCockpit: true,
        sort: 1,
        collection: 'latticeEmployees',
        fields: ['code', 'name', 'department', 'email', 'active'],
        readOnly: true,
        aiEmployee: hrAi,
        pageSize: 6,
        dxosBlocks: [
          heroBlock('hero', 'Trung tâm Quản trị Nhân sự, Tuyển dụng, Tiền lương & An toàn HSE', 'Điều phối tuyển dụng onboarding, quản lý bảng lương phụ cấp lạnh -18°C, gia hạn chứng chỉ NH3/HACCP và phúc lợi công nhân.', 'DX-OS · NHÂN SỰ & HSE', '#EC4899', [
            { label: 'Phễu Tuyển dụng', path: '/p/hr-hse/hr-hse-recruitment', primary: true },
            { label: 'Hộp việc Duyệt Nghỉ phép', path: '/p/hr-hse/hr-hse-leaves' },
          ], { row: 0, span: 24 }),
          kpiBlock('kpi', 'Chỉ số Nhân sự & An toàn HSE', [
            { label: 'Tổng nhân sự', collection: 'latticeEmployees', color: '#EC4899', targetPath: '/p/hr-hse' },
            { label: 'Vị trí đang tuyển', collection: 'latticeCustomRecruitmentOpenings', color: '#6366F1', targetPath: '/p/hr-hse' },
            { label: 'Đơn nghỉ phép chờ duyệt', collection: 'latticeCustomLeaveRequests', filter: { status: 'submitted' }, color: '#F59E0B', targetPath: '/p/hr-hse' },
            { label: 'Chứng chỉ HSE sắp hết hạn', collection: 'latticeCustomTrainingHse', filter: { status: 'expiring_soon' }, color: '#EF4444', targetPath: '/p/hr-hse' },
          ], { row: 1, span: 24, columns: 4 }),
          biBlock('bi', 'Phễu Tuyển dụng theo Giai đoạn', 'latticeCustomRecruitmentOpenings', { groupBy: 'hiringStage', row: 2, span: 12 }),
          tasksBlock('tasks', 'Hộp việc Phê duyệt Nhân sự & HSE', { row: 2, span: 12 }),
        ],
      }),
      makePage({
        key: 'hr-hse-employees',
        groupTitle: hrT1,
        groupIcon: 'TeamOutlined',
        title: 'Hồ sơ Nhân viên Tập đoàn',
        icon: 'IdcardOutlined',
        sort: 2,
        collection: 'latticeEmployees',
        fields: ['code', 'name', 'department', 'email', 'active'],
        readOnly: true,
        aiEmployee: hrAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Quy mô Nhân sự Toàn Tập đoàn', [
            { label: 'Tổng hồ sơ nhân viên', collection: 'latticeEmployees', color: '#EC4899', targetPath: '/p/hr-hse' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Ca làm việc & Điểm danh', 'latticeCustomAttendanceShifts', { groupBy: 'shiftType', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'hr-hse-org',
        groupTitle: hrT1,
        groupIcon: 'TeamOutlined',
        title: 'Cơ cấu Phòng ban & Đơn vị',
        icon: 'ApartmentOutlined',
        sort: 3,
        collection: 'latticeDepartments',
        fields: ['code', 'name', 'active'],
        aiEmployee: hrAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Cơ cấu Tổ chức & Đơn vị', [
            { label: 'Tổng phòng ban', collection: 'latticeDepartments', color: '#EC4899', targetPath: '/p/hr-hse' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Phòng ban / Đơn vị Trực thuộc', 'latticeDepartments', { groupBy: 'active', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'hr-hse-recruitment',
        groupTitle: hrT1,
        groupIcon: 'TeamOutlined',
        title: 'Tuyển dụng & Onboarding',
        icon: 'UserAddOutlined',
        sort: 4,
        collection: 'latticeCustomRecruitmentOpenings',
        fields: ['code', 'positionTitle', 'workSite', 'employmentType', 'hiringStage', 'headcount', 'filledCount', 'candidateName', 'salaryBandVnd'],
        aiEmployee: hrAi,
        kanban: { tabTitle: 'Kanban Tuyển dụng', groupField: 'hiringStage', fields: ['code', 'positionTitle'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Phễu Tuyển dụng & Onboarding', [
            { label: 'Tổng vị trí tuyển dụng', collection: 'latticeCustomRecruitmentOpenings', color: '#EC4899', targetPath: '/p/hr-hse' },
            { label: 'Đang Onboarding', collection: 'latticeCustomRecruitmentOpenings', filter: { hiringStage: 'onboarding' }, color: '#10B981', targetPath: '/p/hr-hse' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phễu Ứng viên theo Giai đoạn', 'latticeCustomRecruitmentOpenings', { groupBy: 'hiringStage', row: 1, span: 12 }),
          workbenchBlock('wb', 'Hồ sơ Tuyển dụng & Xuất Báo cáo', 'latticeCustomRecruitmentOpenings', { showVoucherActions: false, row: 1, span: 12 }),
        ],
      }),
      makePage({
        key: 'hr-hse-payroll',
        groupTitle: hrT1,
        groupIcon: 'TeamOutlined',
        title: 'Quản lý Bảng lương Toàn công ty',
        icon: 'WalletOutlined',
        sort: 5,
        collection: 'latticeCustomPayslips',
        fields: ['payslipCode', 'periodMonth', 'baseSalaryVnd', 'coldAllowanceVnd', 'overtimeVnd', 'bonusVnd', 'netPayVnd', 'status'],
        aiEmployee: hrAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Quản trị Bảng lương Toàn đơn vị', [
            { label: 'Tổng phiếu lương', collection: 'latticeCustomPayslips', color: '#EC4899', targetPath: '/p/hr-hse' },
            { label: 'Đã thanh toán', collection: 'latticeCustomPayslips', filter: { status: 'paid' }, color: '#10B981', targetPath: '/p/hr-hse' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Tổng Quỹ lương Thực lĩnh theo Kỳ', 'latticeCustomPayslips', { groupBy: 'periodMonth', metricOp: 'sum', metricField: 'netPayVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'hr-hse-insurance',
        groupTitle: hrT1,
        groupIcon: 'TeamOutlined',
        title: 'Bảo hiểm BHXH & Phụ cấp -18°C',
        icon: 'SafetyOutlined',
        sort: 6,
        collection: 'latticeCustomInsuranceBenefits',
        fields: ['benefitCode', 'socialInsuranceNo', 'healthInsuranceNo', 'coldHazardTier', 'monthlyAllowanceVnd', 'healthCheckDueDate', 'status'],
        aiEmployee: hrAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Phúc lợi BHXH & Phụ cấp Kho lạnh', [
            { label: 'Hồ sơ BHXH', collection: 'latticeCustomInsuranceBenefits', color: '#EC4899', targetPath: '/p/hr-hse' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Bậc Phụ cấp Độc hại Lạnh', 'latticeCustomInsuranceBenefits', { groupBy: 'coldHazardTier', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'hr-hse-attendance',
        groupTitle: hrT1,
        groupIcon: 'TeamOutlined',
        title: 'Điều độ Ca lạnh & Chấm công',
        icon: 'ClockCircleOutlined',
        sort: 7,
        collection: 'latticeCustomAttendanceShifts',
        fields: ['shiftCode', 'workDate', 'shiftType', 'checkInAt', 'checkOutAt', 'overtimeHours', 'status'],
        aiEmployee: hrAi,
        calendar: { tabTitle: 'Lịch Phân ca Toàn xưởng', titleField: 'shiftCode', startField: 'checkInAt', endField: 'checkOutAt', colorField: 'status' },
        dxosBlocks: [
          kpiBlock('kpi', 'Điều độ Ca làm việc Toàn xưởng', [
            { label: 'Tổng ca phân công', collection: 'latticeCustomAttendanceShifts', color: '#EC4899', targetPath: '/p/hr-hse' },
          ], { row: 0, span: 24, columns: 2 }),
          kanbanScheduleBlock('sched', 'Lịch Ca Trực Nhà máy & Xe lạnh', 'latticeCustomAttendanceShifts', { viewMode: 'schedule', statusField: 'status', dateField: 'checkInAt', titleField: 'shiftCode', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'hr-hse-leaves',
        groupTitle: hrT1,
        groupIcon: 'TeamOutlined',
        title: 'Duyệt Nghỉ phép & Công tác',
        icon: 'CalendarOutlined',
        sort: 8,
        collection: 'latticeCustomLeaveRequests',
        fields: ['leaveCode', 'leaveType', 'startDate', 'endDate', 'daysCount', 'reason', 'status'],
        aiEmployee: hrAi,
        kanban: { tabTitle: 'Kanban Duyệt phép', groupField: 'status', fields: ['leaveCode', 'leaveType'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Quản lý Đơn Nghỉ phép Toàn đơn vị', [
            { label: 'Tổng đơn nghỉ phép', collection: 'latticeCustomLeaveRequests', color: '#EC4899', targetPath: '/p/hr-hse' },
            { label: 'Chờ HR duyệt', collection: 'latticeCustomLeaveRequests', filter: { status: 'mgr_approved' }, color: '#F59E0B', targetPath: '/p/hr-hse' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Phê duyệt Đơn Nghỉ phép', 'latticeCustomLeaveRequests', { row: 1, span: 24 }),
        ],
      }),
      // Tab 2 (4)
      makePage({
        key: 'hr-hse-safety',
        groupTitle: hrT2,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Đào tạo HSE & Chứng chỉ Nghề',
        icon: 'SafetyCertificateOutlined',
        sort: 20,
        collection: 'latticeCustomTrainingHse',
        fields: ['certCode', 'certType', 'certName', 'issuedDate', 'expiryDate', 'daysUntilExpiry', 'status'],
        aiEmployee: hrAi,
        kanban: { tabTitle: 'Kanban Chứng chỉ', groupField: 'status', fields: ['certCode', 'certName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Theo dõi Chứng chỉ An toàn HSE', [
            { label: 'Tổng chứng chỉ HSE', collection: 'latticeCustomTrainingHse', color: '#EC4899', targetPath: '/p/hr-hse' },
            { label: 'Sắp hết hạn', collection: 'latticeCustomTrainingHse', filter: { status: 'expiring_soon' }, color: '#F59E0B', targetPath: '/p/hr-hse' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Chứng chỉ theo Trạng thái', 'latticeCustomTrainingHse', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'hr-hse-support',
        groupTitle: hrT2,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Hỗ trợ Đời sống & Cấp phát BHLĐ',
        icon: 'HeartOutlined',
        sort: 21,
        collection: 'latticeCustomWorkerSupport',
        fields: ['ticketCode', 'supportType', 'title', 'priority', 'status'],
        aiEmployee: hrAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Chăm lo Đời sống & BHLĐ Công nhân', [
            { label: 'Tổng phiếu hỗ trợ', collection: 'latticeCustomWorkerSupport', color: '#EC4899', targetPath: '/p/hr-hse' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân loại Yêu cầu Hỗ trợ', 'latticeCustomWorkerSupport', { groupBy: 'supportType', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'hr-hse-contracts',
        groupTitle: hrT2,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Sổ cái Hợp đồng Lao động',
        icon: 'FileProtectOutlined',
        sort: 22,
        collection: 'latticeCustomCorporateContracts',
        fields: ['code', 'contractTitle', 'contractType', 'counterparty', 'startDate', 'endDate', 'status'],
        aiEmployee: hrAi,
        calendar: { tabTitle: 'Lịch Gia hạn HĐLĐ', titleField: 'contractTitle', startField: 'startDate', endField: 'endDate', colorField: 'status' },
        dxosBlocks: [
          kpiBlock('kpi', 'Quản lý Hợp đồng Nhân sự', [
            { label: 'Tổng hợp đồng', collection: 'latticeCustomCorporateContracts', color: '#EC4899', targetPath: '/p/hr-hse' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Hợp đồng theo Trạng thái', 'latticeCustomCorporateContracts', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'hr-hse-budgets',
        groupTitle: hrT2,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Ngân sách Quỹ lương & Đào tạo',
        icon: 'FundOutlined',
        sort: 23,
        collection: 'latticeCustomDepartmentBudgets',
        fields: ['code', 'budgetTitle', 'fiscalPeriod', 'costCategory', 'plannedVnd', 'actualVnd', 'status'],
        aiEmployee: hrAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Ngân sách Quỹ lương & Đào tạo HSE', [
            { label: 'Gói ngân sách', collection: 'latticeCustomDepartmentBudgets', color: '#EC4899', targetPath: '/p/hr-hse' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Dự toán Chi phí', 'latticeCustomDepartmentBudgets', { groupBy: 'costCategory', metricOp: 'sum', metricField: 'plannedVnd', row: 1, span: 24 }),
        ],
      }),
      // Tab 3 (4)
      buildSharedAnnouncementPage({ portalSlug: 'hr-hse', groupTitle: hrT3, groupIcon: 'AppstoreOutlined', key: 'hr-hse-announcements', title: 'Bản tin & Thông báo Nhân sự', sort: 30, aiEmployee: hrAi }),
      buildSharedBookingPage({ portalSlug: 'hr-hse', groupTitle: hrT3, groupIcon: 'AppstoreOutlined', key: 'hr-hse-bookings', title: 'Đặt Phòng họp Phỏng vấn', sort: 31, aiEmployee: hrAi }),
      buildSharedServiceTicketPage({ portalSlug: 'hr-hse', groupTitle: hrT3, groupIcon: 'AppstoreOutlined', key: 'hr-hse-tickets', title: 'Phiếu Dịch vụ Nhân sự', sort: 32, aiEmployee: hrAi }),
      buildSharedParaVaultPage({ portalSlug: 'hr-hse', groupTitle: hrT3, groupIcon: 'AppstoreOutlined', key: 'hr-hse-para', title: 'Kho Quy chế P.A.R.A.', sort: 33, aiEmployee: hrAi }),
    ],
  };

  // ── 8. finance (7 + 4 + 5 = 16 pages) ──
  const finAi = PORTAL_AI_EMPLOYEE_MAP.finance;
  const finT1 = 'Tài chính, Công nợ & Ngân sách';
  const finT2 = 'Quỹ lương, Hợp đồng & Mua sắm';
  const finT3 = 'Tiện ích & Không gian Chung';
  const financePortal = {
    uid: 'ldx-portal-finance',
    slug: 'finance',
    title: 'Tài chính, Kế toán, Ngân sách & Công nợ',
    icon: 'BankOutlined',
    color: '#F59E0B',
    description: 'Quản lý hóa đơn xuất khẩu AR/AP, quyết toán HTX, ngân sách phòng ban, hoàn ứng, bồi thường SLA và giá vốn SKU.',
    isDefault: false,
    sort: 80,
    roles: ['ldx_finance', 'ldx_auditor', 'ldx_director', 'ldx_admin'],
    pages: [
      makePage({
        key: 'finance-cockpit',
        groupTitle: finT1,
        groupIcon: 'BankOutlined',
        title: 'Trung tâm Tài chính & Công nợ',
        icon: 'DashboardOutlined',
        isCockpit: true,
        sort: 1,
        collection: 'latticeCustomInvoices',
        fields: ['invoiceCode', 'invoiceType', 'currency', 'amount', 'amountVnd', 'issuedDate', 'dueDate', 'status'],
        aiEmployee: finAi,
        pageSize: 6,
        dxosBlocks: [
          heroBlock('hero', 'Trung tâm Tài chính, Kế toán Công nợ, Ngân sách & Đối soát SLA', 'Theo dõi công nợ phải thu AR xuất khẩu, quyết toán HTX, kiểm soát ngân sách phòng ban và phân tích biên lợi nhuận SKU.', 'DX-OS · TÀI CHÍNH & NGÂN SÁCH', '#F59E0B', [
            { label: 'Ngân sách Phòng ban', path: '/p/finance/finance-budgets', primary: true },
            { label: 'Hộp việc Duyệt chi', path: '/p/finance/finance-invoices' },
          ], { row: 0, span: 24 }),
          kpiBlock('kpi', 'Chỉ số Tài chính & Ngân sách', [
            { label: 'Hóa đơn AR/AP', collection: 'latticeCustomInvoices', color: '#F59E0B', targetPath: '/p/finance' },
            { label: 'Quyết toán Nông dân', collection: 'latticeCustomFarmerSettlements', color: '#10B981', targetPath: '/p/finance' },
            { label: 'Ngân sách Phòng ban', collection: 'latticeCustomDepartmentBudgets', color: '#2563EB', targetPath: '/p/finance' },
            { label: 'Bồi thường Đối tác SLA', collection: 'latticeCustomPartnerClaims', color: '#8B5CF6', targetPath: '/p/finance' },
          ], { row: 1, span: 24, columns: 4 }),
          biBlock('bi', 'Doanh thu / Công nợ theo Loại Hóa đơn', 'latticeCustomInvoices', { groupBy: 'invoiceType', metricOp: 'sum', metricField: 'amountVnd', row: 2, span: 12 }),
          biBlock('bi2', 'Thực chi Ngân sách theo Khoản mục', 'latticeCustomDepartmentBudgets', { groupBy: 'costCategory', metricOp: 'sum', metricField: 'actualVnd', row: 2, span: 12 }),
          tasksBlock('tasks', 'Hộp việc Phê duyệt Chi & Quyết toán', { row: 3, span: 24 }),
        ],
      }),
      makePage({
        key: 'finance-invoices',
        groupTitle: finT1,
        groupIcon: 'BankOutlined',
        title: 'Hóa đơn Xuất khẩu & AR/AP',
        icon: 'AccountBookOutlined',
        sort: 2,
        collection: 'latticeCustomInvoices',
        fields: ['invoiceCode', 'invoiceType', 'currency', 'amount', 'amountVnd', 'issuedDate', 'dueDate', 'status'],
        aiEmployee: finAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tổng quan Hóa đơn AR / AP', [
            { label: 'Tổng hóa đơn', collection: 'latticeCustomInvoices', color: '#F59E0B', targetPath: '/p/finance' },
            { label: 'Đã thanh toán', collection: 'latticeCustomInvoices', filter: { status: 'paid' }, color: '#10B981', targetPath: '/p/finance' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Chứng từ Hóa đơn & Xuất Báo cáo AR/AP', 'latticeCustomInvoices', { row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'finance-farmer-settlements',
        groupTitle: finT1,
        groupIcon: 'BankOutlined',
        title: 'Phê duyệt Quyết toán Nông dân',
        icon: 'MoneyCollectOutlined',
        sort: 3,
        collection: 'latticeCustomFarmerSettlements',
        fields: ['settlementCode', 'periodMonth', 'totalWeightKg', 'totalAmountVnd', 'deductionVnd', 'netPayableVnd', 'status'],
        aiEmployee: finAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Quyết toán Thu mua HTX & Hộ dân', [
            { label: 'Tổng phiếu quyết toán', collection: 'latticeCustomFarmerSettlements', color: '#10B981', targetPath: '/p/finance' },
            { label: 'Chờ duyệt chi', collection: 'latticeCustomFarmerSettlements', filter: { status: 'pending_approval' }, color: '#F59E0B', targetPath: '/p/finance' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Tổng Tiền Thực chi theo Kỳ', 'latticeCustomFarmerSettlements', { groupBy: 'periodMonth', metricOp: 'sum', metricField: 'netPayableVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'finance-budgets',
        groupTitle: finT1,
        groupIcon: 'BankOutlined',
        title: 'Ngân sách Phòng ban & Dòng tiền',
        icon: 'FundOutlined',
        sort: 4,
        collection: 'latticeCustomDepartmentBudgets',
        fields: ['code', 'budgetTitle', 'fiscalPeriod', 'costCategory', 'plannedVnd', 'committedVnd', 'actualVnd', 'variancePct', 'status'],
        aiEmployee: finAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Kiểm soát Ngân sách Toàn Tập đoàn', [
            { label: 'Tổng gói ngân sách', collection: 'latticeCustomDepartmentBudgets', color: '#2563EB', targetPath: '/p/finance' },
            { label: 'Cảnh báo vượt dự toán', collection: 'latticeCustomDepartmentBudgets', filter: { status: 'over_budget' }, color: '#EF4444', targetPath: '/p/finance' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'So sánh Dự toán theo Khoản mục', 'latticeCustomDepartmentBudgets', { groupBy: 'costCategory', metricOp: 'sum', metricField: 'plannedVnd', row: 1, span: 12 }),
          workbenchBlock('wb', 'Phê duyệt Ngân sách & Xuất Báo cáo', 'latticeCustomDepartmentBudgets', { row: 1, span: 12 }),
        ],
      }),
      makePage({
        key: 'finance-expenses',
        groupTitle: finT1,
        groupIcon: 'BankOutlined',
        title: 'Duyệt Thanh toán & Hoàn ứng Nhân viên',
        icon: 'DollarOutlined',
        sort: 5,
        collection: 'latticeCustomExpenseClaims',
        fields: ['claimCode', 'category', 'title', 'amountVnd', 'expenseDate', 'receiptRef', 'status'],
        aiEmployee: finAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Quản lý Hoàn ứng & Chi phí Cá nhân', [
            { label: 'Tổng đề nghị hoàn ứng', collection: 'latticeCustomExpenseClaims', color: '#F59E0B', targetPath: '/p/finance' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Tổng Chi phí Hoàn ứng theo Hạng mục', 'latticeCustomExpenseClaims', { groupBy: 'category', metricOp: 'sum', metricField: 'amountVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'finance-partner-claims',
        groupTitle: finT1,
        groupIcon: 'BankOutlined',
        title: 'Đối soát & Bồi thường Đối tác SLA',
        icon: 'ReconciliationOutlined',
        sort: 6,
        collection: 'latticeCustomPartnerClaims',
        fields: ['claimCode', 'partnerCode', 'settlementTier', 'settlementRatePct', 'settlementAmountVnd', 'settlementStatus', 'status'],
        aiEmployee: finAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Bồi thường SLA Chuỗi lạnh', [
            { label: 'Tổng hồ sơ SLA', collection: 'latticeCustomPartnerClaims', color: '#7C3AED', targetPath: '/p/finance' },
            { label: 'Đã tất toán', collection: 'latticeCustomPartnerClaims', filter: { settlementStatus: 'settled' }, color: '#10B981', targetPath: '/p/finance' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Chứng từ Bồi thường & PKI Merkle', 'latticeCustomPartnerClaims', { row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'finance-margins',
        groupTitle: finT1,
        groupIcon: 'BankOutlined',
        title: 'Phân tích Giá vốn & Biên LN SKU',
        icon: 'BarChartOutlined',
        sort: 7,
        collection: 'latticeCustomProductCatalog',
        fields: ['skuCode', 'name', 'category', 'exportPriceUsd', 'unitCost', 'standardMarket', 'status'],
        aiEmployee: finAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Phân tích Giá vốn & Giá xuất khẩu SKU', [
            { label: 'Tổng mã SKU', collection: 'latticeCustomProductCatalog', color: '#F59E0B', targetPath: '/p/finance' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Giá xuất khẩu Trung bình theo Nhóm SKU', 'latticeCustomProductCatalog', { groupBy: 'category', metricOp: 'avg', metricField: 'exportPriceUsd', row: 1, span: 24 }),
        ],
      }),
      // Tab 2 (4)
      makePage({
        key: 'finance-payroll',
        groupTitle: finT2,
        groupIcon: 'AuditOutlined',
        title: 'Tổng hợp Quỹ lương & BHXH',
        icon: 'WalletOutlined',
        sort: 20,
        collection: 'latticeCustomPayslips',
        fields: ['payslipCode', 'periodMonth', 'baseSalaryVnd', 'coldAllowanceVnd', 'overtimeVnd', 'bhxhDeductionVnd', 'netPayVnd', 'status'],
        readOnly: true,
        aiEmployee: finAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tổng hợp Phiếu lương & BHXH', [
            { label: 'Phiếu lương thuộc phạm vi', collection: 'latticeCustomPayslips', color: '#F59E0B', targetPath: '/p/finance' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Quỹ lương theo Kỳ', 'latticeCustomPayslips', { groupBy: 'periodMonth', metricOp: 'sum', metricField: 'netPayVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'finance-contracts',
        groupTitle: finT2,
        groupIcon: 'AuditOutlined',
        title: 'Sổ cái Hợp đồng Tài chính',
        icon: 'FileProtectOutlined',
        sort: 21,
        collection: 'latticeCustomCorporateContracts',
        fields: ['code', 'contractTitle', 'contractType', 'counterparty', 'contractValueVnd', 'endDate', 'status'],
        readOnly: true,
        aiEmployee: finAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Giá trị Hợp đồng Tập đoàn', [
            { label: 'Tổng hợp đồng', collection: 'latticeCustomCorporateContracts', color: '#2563EB', targetPath: '/p/finance' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Giá trị Hợp đồng theo Loại', 'latticeCustomCorporateContracts', { groupBy: 'contractType', metricOp: 'sum', metricField: 'contractValueVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'finance-quotes',
        groupTitle: finT2,
        groupIcon: 'AuditOutlined',
        title: 'Báo giá & Doanh số B2B',
        icon: 'FileTextOutlined',
        sort: 22,
        collection: 'latticeCustomSalesQuotes',
        fields: ['code', 'quoteTitle', 'buyerName', 'channel', 'currency', 'totalAmount', 'totalAmountVnd', 'status'],
        aiEmployee: finAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Kiểm soát Báo giá & Doanh số B2B', [
            { label: 'Tổng báo giá B2B', collection: 'latticeCustomSalesQuotes', color: '#6366F1', targetPath: '/p/finance' },
            { label: 'Chờ tài chính duyệt', collection: 'latticeCustomSalesQuotes', filter: { status: 'submitted' }, color: '#F59E0B', targetPath: '/p/finance' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Báo giá theo Kênh Bán hàng', 'latticeCustomSalesQuotes', { groupBy: 'channel', metricOp: 'sum', metricField: 'totalAmountVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'finance-requests',
        groupTitle: finT2,
        groupIcon: 'AuditOutlined',
        title: 'Yêu cầu Mua sắm chờ duyệt chi',
        icon: 'ShoppingCartOutlined',
        sort: 23,
        collection: 'latticeRequests',
        fields: ['code', 'name', 'category', 'status', 'description'],
        readOnly: true,
        aiEmployee: finAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Yêu cầu Mua sắm Cần Thẩm định Tài chính', [
            { label: 'Tổng yêu cầu mua sắm', collection: 'latticeRequests', color: '#F59E0B', targetPath: '/p/finance' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Yêu cầu theo Trạng thái', 'latticeRequests', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      // Tab 3 (5)
      buildSharedAnnouncementPage({ portalSlug: 'finance', groupTitle: finT3, groupIcon: 'AppstoreOutlined', sort: 30, readOnly: true, aiEmployee: finAi }),
      buildSharedBookingPage({ portalSlug: 'finance', groupTitle: finT3, groupIcon: 'AppstoreOutlined', title: 'Đặt Phòng họp', sort: 31, aiEmployee: finAi }),
      buildSharedProjectTasksPage({ portalSlug: 'finance', groupTitle: finT3, groupIcon: 'AppstoreOutlined', title: 'Công việc Tài chính', sort: 32, aiEmployee: finAi }),
      buildSharedServiceTicketPage({ portalSlug: 'finance', groupTitle: finT3, groupIcon: 'AppstoreOutlined', title: 'Phiếu Hỗ trợ IT/HC', sort: 33, aiEmployee: finAi }),
      buildSharedParaVaultPage({ portalSlug: 'finance', groupTitle: finT3, groupIcon: 'AppstoreOutlined', key: 'finance-directory', title: 'Danh bạ & Quy chế Tài chính', sort: 34, aiEmployee: finAi }),
    ],
  };

  // ── 9. admin-it (7 + 4 + 3 = 14 pages) — NEW ──
  const itAi = PORTAL_AI_EMPLOYEE_MAP['admin-it'];
  const itT1 = 'Hành chính Văn phòng & IT Helpdesk';
  const itT2 = 'Ngân sách, Hợp đồng & Hạ tầng';
  const itT3 = 'Tiện ích & Tri thức CNTT';
  const adminItPortal = {
    uid: 'ldx-portal-admin-it',
    slug: 'admin-it',
    title: 'Hành chính Văn phòng & IT Helpdesk',
    icon: 'LaptopOutlined',
    color: '#0284C7',
    description: 'Quản trị IT Helpdesk, tài sản thiết bị CNTT & BHLĐ, lịch phòng họp/xe/suất ăn, bản tin nội bộ và hạ tầng văn phòng.',
    isDefault: false,
    sort: 90,
    roles: ['ldx_it_admin', 'ldx_hr', 'ldx_director', 'ldx_auditor', 'ldx_admin'],
    pages: [
      makePage({
        key: 'admin-it-cockpit',
        groupTitle: itT1,
        groupIcon: 'LaptopOutlined',
        title: 'Buồng Điều hành Hành chính & CNTT',
        icon: 'DashboardOutlined',
        isCockpit: true,
        sort: 1,
        collection: 'latticeServiceTickets',
        fields: ['code', 'name', 'serviceType', 'priority', 'status'],
        aiEmployee: itAi,
        pageSize: 6,
        dxosBlocks: [
          heroBlock('hero', 'Buồng Điều hành Hành chính Văn phòng & IT Helpdesk', 'Quản lý tập trung phiếu hỗ trợ CNTT/hành chính, sổ cái cấp phát laptop/barcode/BHLĐ, lịch phòng họp/xe và bản tin toàn tập đoàn.', 'DX-OS · HÀNH CHÍNH & IT', '#0284C7', [
            { label: 'IT Helpdesk', path: '/p/admin-it/admin-it-helpdesk', primary: true },
            { label: 'Lịch Phòng họp & Xe', path: '/p/admin-it/admin-it-bookings' },
          ], { row: 0, span: 24 }),
          kpiBlock('kpi', 'Chỉ số Hành chính & CNTT', [
            { label: 'Phiếu IT Helpdesk', collection: 'latticeServiceTickets', color: '#0284C7', targetPath: '/p/admin-it' },
            { label: 'Tài sản CNTT & BHLĐ', collection: 'latticeCustomItAssets', color: '#10B981', targetPath: '/p/admin-it' },
            { label: 'Lượt đặt phòng/xe', collection: 'latticeCustomResourceBookings', color: '#6366F1', targetPath: '/p/admin-it' },
            { label: 'Bản tin đang phát hành', collection: 'latticeCustomAnnouncements', filter: { status: 'published' }, color: '#F59E0B', targetPath: '/p/admin-it' },
          ], { row: 1, span: 24, columns: 4 }),
          biBlock('bi', 'Phân bổ Phiếu Dịch vụ IT/HC', 'latticeServiceTickets', { groupBy: 'serviceType', row: 2, span: 12 }),
          tasksBlock('tasks', 'Hộp việc Điều phối Hành chính & IT', { row: 2, span: 12 }),
        ],
      }),
      makePage({
        key: 'admin-it-helpdesk',
        groupTitle: itT1,
        groupIcon: 'LaptopOutlined',
        title: 'IT Helpdesk & Sự cố CNTT',
        icon: 'CustomerServiceOutlined',
        sort: 2,
        collection: 'latticeServiceTickets',
        fields: ['code', 'name', 'serviceType', 'priority', 'description', 'status'],
        aiEmployee: itAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tình trạng Xử lý IT Helpdesk', [
            { label: 'Tổng phiếu IT/HC', collection: 'latticeServiceTickets', color: '#0284C7', targetPath: '/p/admin-it' },
            { label: 'Ưu tiên Khẩn cấp', collection: 'latticeServiceTickets', filter: { priority: 'critical' }, color: '#EF4444', targetPath: '/p/admin-it' },
          ], { row: 0, span: 24, columns: 2 }),
          kanbanScheduleBlock('kanban', 'Bảng Kanban Phiếu IT Helpdesk', 'latticeServiceTickets', { viewMode: 'kanban', statusField: 'status', titleField: 'name', row: 1, span: 12 }),
          workbenchBlock('wb', 'Chứng từ & Trao đổi IT Helpdesk', 'latticeServiceTickets', { row: 1, span: 12 }),
        ],
      }),
      makePage({
        key: 'admin-it-assets',
        groupTitle: itT1,
        groupIcon: 'LaptopOutlined',
        title: 'Sổ cái Tài sản CNTT & Thiết bị Cấp phát',
        icon: 'LaptopOutlined',
        sort: 3,
        collection: 'latticeCustomItAssets',
        fields: ['code', 'assetName', 'category', 'serialNo', 'modelSpec', 'assignedAt', 'warrantyEndDate', 'purchaseCostVnd', 'status'],
        aiEmployee: itAi,
        kanban: { tabTitle: 'Kanban Thiết bị', groupField: 'status', fields: ['code', 'assetName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Quản lý Tài sản CNTT & BHLĐ', [
            { label: 'Tổng tài sản CNTT', collection: 'latticeCustomItAssets', color: '#0284C7', targetPath: '/p/admin-it' },
            { label: 'Đang cấp phát', collection: 'latticeCustomItAssets', filter: { status: 'assigned' }, color: '#10B981', targetPath: '/p/admin-it' },
            { label: 'Đang bảo trì', collection: 'latticeCustomItAssets', filter: { status: 'maintenance' }, color: '#F59E0B', targetPath: '/p/admin-it' },
          ], { row: 0, span: 24, columns: 3 }),
          biBlock('bi', 'Phân bổ Tài sản theo Nhóm Thiết bị', 'latticeCustomItAssets', { groupBy: 'category', row: 1, span: 12 }),
          workbenchBlock('wb', 'Chứng từ Bàn giao & Xuất Sổ cái Tài sản', 'latticeCustomItAssets', { showVoucherActions: false, row: 1, span: 12 }),
        ],
      }),
      buildSharedBookingPage({
        portalSlug: 'admin-it',
        groupTitle: itT1,
        groupIcon: 'LaptopOutlined',
        key: 'admin-it-bookings',
        title: 'Lịch Phòng họp, Xe công tác & Suất ăn',
        sort: 4,
        aiEmployee: itAi,
      }),
      buildSharedAnnouncementPage({
        portalSlug: 'admin-it',
        groupTitle: itT1,
        groupIcon: 'LaptopOutlined',
        key: 'admin-it-announcements',
        title: 'Quản trị Bản tin & Công văn Nội bộ',
        sort: 5,
        readOnly: false,
        aiEmployee: itAi,
      }),
      buildSharedDirectoryPage({
        portalSlug: 'admin-it',
        groupTitle: itT1,
        groupIcon: 'LaptopOutlined',
        key: 'admin-it-directory',
        title: 'Danh bạ Nhân sự & Sơ đồ Phòng ban',
        sort: 6,
        aiEmployee: itAi,
      }),
      makePage({
        key: 'admin-it-locations',
        groupTitle: itT1,
        groupIcon: 'LaptopOutlined',
        title: 'Hạ tầng Địa điểm & Văn phòng',
        icon: 'EnvironmentOutlined',
        sort: 7,
        collection: 'latticeLocations',
        fields: ['code', 'name', 'kind', 'address', 'active'],
        aiEmployee: itAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Hệ thống Văn phòng, Nhà máy & Chi nhánh', [
            { label: 'Tổng địa điểm', collection: 'latticeLocations', color: '#0284C7', targetPath: '/p/admin-it' },
          ], { row: 0, span: 24, columns: 2 }),
          { uidSuffix: 'webgis', use: 'DxosWebGisBlockModel', row: 1, span: 24, config: { title: 'Bản đồ Văn phòng & Hạ tầng Tập đoàn', defaultOrganizationId: '', centerLat: 10.2, centerLng: 106.0, showTwinOverlay: true } },
        ],
      }),
      // Tab 2 (4)
      makePage({
        key: 'admin-it-budgets',
        groupTitle: itT2,
        groupIcon: 'FundOutlined',
        title: 'Ngân sách CNTT & Hành chính',
        icon: 'FundOutlined',
        sort: 20,
        collection: 'latticeCustomDepartmentBudgets',
        fields: ['code', 'budgetTitle', 'fiscalPeriod', 'costCategory', 'plannedVnd', 'actualVnd', 'status'],
        aiEmployee: itAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Ngân sách Vận hành CNTT & Hành chính', [
            { label: 'Gói ngân sách', collection: 'latticeCustomDepartmentBudgets', color: '#0284C7', targetPath: '/p/admin-it' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Dự toán theo Khoản mục', 'latticeCustomDepartmentBudgets', { groupBy: 'costCategory', metricOp: 'sum', metricField: 'plannedVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'admin-it-contracts',
        groupTitle: itT2,
        groupIcon: 'FundOutlined',
        title: 'Sổ cái Hợp đồng Dịch vụ IT & Văn phòng',
        icon: 'FileProtectOutlined',
        sort: 21,
        collection: 'latticeCustomCorporateContracts',
        fields: ['code', 'contractTitle', 'contractType', 'counterparty', 'contractValueVnd', 'endDate', 'status'],
        aiEmployee: itAi,
        calendar: { tabTitle: 'Lịch Gia hạn Hợp đồng', titleField: 'contractTitle', startField: 'startDate', endField: 'endDate', colorField: 'status' },
        dxosBlocks: [
          kpiBlock('kpi', 'Hợp đồng Hạ tầng IT & Thuê văn phòng', [
            { label: 'Tổng hợp đồng', collection: 'latticeCustomCorporateContracts', color: '#0284C7', targetPath: '/p/admin-it' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Trạng thái Hợp đồng', 'latticeCustomCorporateContracts', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'admin-it-projects',
        groupTitle: itT2,
        groupIcon: 'FundOutlined',
        title: 'Dự án Chuyển đổi số & Hạ tầng',
        icon: 'ProjectOutlined',
        sort: 22,
        collection: 'latticeCustomProjects',
        fields: ['code', 'projectName', 'projectType', 'priority', 'progressPct', 'targetEndDate', 'status'],
        aiEmployee: itAi,
        kanban: { tabTitle: 'Kanban Dự án DX', groupField: 'status', fields: ['code', 'projectName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Dự án Chuyển đổi số & Hạ tầng', [
            { label: 'Tổng dự án', collection: 'latticeCustomProjects', color: '#0284C7', targetPath: '/p/admin-it' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Trạng thái Dự án Hạ tầng', 'latticeCustomProjects', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      buildSharedCompliancePage({
        portalSlug: 'admin-it',
        groupTitle: itT2,
        groupIcon: 'FundOutlined',
        key: 'admin-it-licenses',
        title: 'Chứng nhận PCCC & Văn phòng',
        sort: 23,
        readOnly: true,
        aiEmployee: itAi,
      }),
      // Tab 3 (3)
      buildSharedProjectTasksPage({
        portalSlug: 'admin-it',
        groupTitle: itT3,
        groupIcon: 'AppstoreOutlined',
        key: 'admin-it-tasks',
        title: 'Công việc Hành chính CNTT',
        sort: 30,
        aiEmployee: itAi,
      }),
      buildSharedParaVaultPage({
        portalSlug: 'admin-it',
        groupTitle: itT3,
        groupIcon: 'AppstoreOutlined',
        key: 'admin-it-para',
        title: 'Kho SOP & Hướng dẫn CNTT (P.A.R.A.)',
        sort: 31,
        aiEmployee: itAi,
      }),
      makePage({
        key: 'admin-it-feedback',
        groupTitle: itT3,
        groupIcon: 'AppstoreOutlined',
        title: 'Tổng hợp Phản hồi Dịch vụ',
        icon: 'BarChartOutlined',
        sort: 32,
        collection: 'latticeServiceTickets',
        fields: ['code', 'name', 'serviceType', 'priority', 'resolutionNote', 'status'],
        readOnly: true,
        aiEmployee: itAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Chất lượng Phục vụ IT & Hành chính', [
            { label: 'Tổng phiếu đã tiếp nhận', collection: 'latticeServiceTickets', color: '#0284C7', targetPath: '/p/admin-it' },
            { label: 'Đã hoàn thành', collection: 'latticeServiceTickets', filter: { status: 'completed' }, color: '#10B981', targetPath: '/p/admin-it' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Phiếu theo Trạng thái Xử lý', 'latticeServiceTickets', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
    ],
  };

  // ── 10. legal-compliance (7 + 3 + 4 = 14 pages) — NEW ──
  const legalAi = PORTAL_AI_EMPLOYEE_MAP['legal-compliance'];
  const legalT1 = 'Pháp chế, Hợp đồng & Tuân thủ';
  const legalT2 = 'Giám sát Rủi ro & Tuân thủ Chuỗi';
  const legalT3 = 'Tiện ích & Không gian Chung';
  const legalPortal = {
    uid: 'ldx-portal-legal-compliance',
    slug: 'legal-compliance',
    title: 'Pháp chế, Hợp đồng & Tuân thủ',
    icon: 'SafetyCertificateOutlined',
    color: '#7C3AED',
    description: 'Quản lý sổ cái hợp đồng toàn tập đoàn, giấy phép chứng nhận quốc tế (ASC/HACCP/ISO/PCCC), tranh chấp SLA và bằng chứng PKI.',
    isDefault: false,
    sort: 100,
    roles: ['ldx_legal_counsel', 'ldx_qa_manager', 'ldx_auditor', 'ldx_director', 'ldx_admin'],
    pages: [
      makePage({
        key: 'legal-cockpit',
        groupTitle: legalT1,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Trung tâm Pháp chế & Tuân thủ',
        icon: 'DashboardOutlined',
        isCockpit: true,
        sort: 1,
        collection: 'latticeCustomCorporateContracts',
        fields: ['code', 'contractTitle', 'contractType', 'counterparty', 'contractValueVnd', 'endDate', 'riskLevel', 'status'],
        aiEmployee: legalAi,
        pageSize: 6,
        dxosBlocks: [
          heroBlock('hero', 'Trung tâm Pháp chế Doanh nghiệp, Hợp đồng & Tuân thủ Quốc tế', 'Rà soát rủi ro hợp đồng toàn tập đoàn, theo dõi hiệu lực chứng nhận ASC/HACCP/ISO/PCCC và đối soát bằng chứng PKI Ed25519.', 'DX-OS · PHÁP CHẾ & TUÂN THỦ', '#7C3AED', [
            { label: 'Sổ cái Hợp đồng', path: '/p/legal-compliance/legal-contracts', primary: true },
            { label: 'Chứng nhận Quốc tế', path: '/p/legal-compliance/legal-licenses' },
          ], { row: 0, span: 24 }),
          kpiBlock('kpi', 'Chỉ số Hợp đồng & Tuân thủ Pháp lý', [
            { label: 'Tổng hợp đồng Tập đoàn', collection: 'latticeCustomCorporateContracts', color: '#7C3AED', targetPath: '/p/legal-compliance' },
            { label: 'Giấy phép & Chứng nhận', collection: 'latticeCustomComplianceLicenses', color: '#10B981', targetPath: '/p/legal-compliance' },
            { label: 'Tranh chấp / Bồi thường SLA', collection: 'latticeCustomPartnerClaims', color: '#F59E0B', targetPath: '/p/legal-compliance' },
            { label: 'Hồ sơ Chứng thực ePOD PKI', collection: 'latticeEpodRecords', color: '#2563EB', targetPath: '/p/legal-compliance' },
          ], { row: 1, span: 24, columns: 4 }),
          biBlock('bi', 'Phân bổ Mức độ Rủi ro Hợp đồng', 'latticeCustomCorporateContracts', { groupBy: 'riskLevel', row: 2, span: 12 }),
          tasksBlock('tasks', 'Hộp việc Thẩm định Hợp đồng & Tuân thủ', { row: 2, span: 12 }),
        ],
      }),
      makePage({
        key: 'legal-contracts',
        groupTitle: legalT1,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Sổ cái Hợp đồng Toàn Tập đoàn',
        icon: 'FileProtectOutlined',
        sort: 2,
        collection: 'latticeCustomCorporateContracts',
        fields: ['code', 'contractTitle', 'contractType', 'counterparty', 'contractValueVnd', 'startDate', 'endDate', 'riskLevel', 'status'],
        aiEmployee: legalAi,
        kanban: { tabTitle: 'Kanban Hợp đồng', groupField: 'status', fields: ['code', 'contractTitle'] },
        calendar: { tabTitle: 'Lịch Gia hạn Hợp đồng', titleField: 'contractTitle', startField: 'startDate', endField: 'endDate', colorField: 'status' },
        dxosBlocks: [
          kpiBlock('kpi', 'Tình trạng Hợp đồng Toàn Tập đoàn', [
            { label: 'Tổng hợp đồng', collection: 'latticeCustomCorporateContracts', color: '#7C3AED', targetPath: '/p/legal-compliance' },
            { label: 'Sắp hết hạn', collection: 'latticeCustomCorporateContracts', filter: { status: 'expiring_soon' }, color: '#F59E0B', targetPath: '/p/legal-compliance' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Thẩm định Điều khoản & Xuất Báo cáo Hợp đồng', 'latticeCustomCorporateContracts', { row: 1, span: 24 }),
        ],
      }),
      buildSharedCompliancePage({
        portalSlug: 'legal-compliance',
        groupTitle: legalT1,
        groupIcon: 'SafetyCertificateOutlined',
        key: 'legal-licenses',
        title: 'Giấy phép & Chứng nhận Quốc tế (ASC/HACCP/ISO/PCCC)',
        sort: 3,
        readOnly: false,
        aiEmployee: legalAi,
        includeCalendar: true,
      }),
      makePage({
        key: 'legal-export-contracts',
        groupTitle: legalT1,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Hợp đồng Xuất khẩu Quốc tế',
        icon: 'GlobalOutlined',
        sort: 4,
        collection: 'latticeCustomExportContracts',
        fields: ['contractCode', 'name', 'marketZone', 'incoterm', 'quantityKg', 'contractValueUsd', 'etdDate', 'status'],
        readOnly: true,
        aiEmployee: legalAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Hợp đồng Xuất khẩu Theo dõi Pháp lý', [
            { label: 'Tổng hợp đồng xuất khẩu', collection: 'latticeCustomExportContracts', color: '#7C3AED', targetPath: '/p/legal-compliance' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Hợp đồng Xuất khẩu theo Thị trường', 'latticeCustomExportContracts', { groupBy: 'marketZone', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'legal-claims',
        groupTitle: legalT1,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Đối soát & Bồi thường Tranh chấp SLA',
        icon: 'ReconciliationOutlined',
        sort: 5,
        collection: 'latticeCustomPartnerClaims',
        fields: ['claimCode', 'partnerCode', 'buyer', 'severity', 'claimAmountVnd', 'settlementAmountVnd', 'settlementStatus', 'merkleRoot', 'status'],
        aiEmployee: legalAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tranh chấp & Bồi thường SLA Đối tác', [
            { label: 'Tổng hồ sơ SLA', collection: 'latticeCustomPartnerClaims', color: '#7C3AED', targetPath: '/p/legal-compliance' },
            { label: 'Đang tranh chấp', collection: 'latticeCustomPartnerClaims', filter: { status: 'disputed' }, color: '#EF4444', targetPath: '/p/legal-compliance' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Hồ sơ Tranh chấp & Chứng thực PKI', 'latticeCustomPartnerClaims', { row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'legal-audit-pki',
        groupTitle: legalT1,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Hồ sơ Kiểm toán & PKI Ed25519',
        icon: 'AuditOutlined',
        sort: 6,
        collection: 'latticeEpodRecords',
        fields: ['epodUid', 'trackingCode', 'orderCode', 'recipientName', 'deliveredAt', 'ledgerSeq', 'keyId', 'status'],
        readOnly: true,
        aiEmployee: legalAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Bằng chứng Giao nhận Bất biến PKI Ed25519', [
            { label: 'Tổng chứng từ ePOD PKI', collection: 'latticeEpodRecords', color: '#7C3AED', targetPath: '/p/legal-compliance' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Xác thực Chữ ký PKI Ed25519', 'latticeEpodRecords', { showVoucherActions: false, row: 1, span: 24 }),
        ],
      }),
      buildSharedParaVaultPage({
        portalSlug: 'legal-compliance',
        groupTitle: legalT1,
        groupIcon: 'SafetyCertificateOutlined',
        key: 'legal-para',
        title: 'Kho Văn bản Pháp quy P.A.R.A.',
        sort: 7,
        aiEmployee: legalAi,
      }),
      // Tab 2 (3)
      makePage({
        key: 'legal-customs',
        groupTitle: legalT2,
        groupIcon: 'AuditOutlined',
        title: 'Chứng từ Hải quan & C/O',
        icon: 'FileDoneOutlined',
        sort: 20,
        collection: 'latticeCustomCustomsDocs',
        fields: ['docCode', 'docType', 'containerNo', 'sealNo', 'pkiMerkleHash', 'status'],
        readOnly: true,
        aiEmployee: legalAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Kiểm tra Pháp lý Hải quan & C/O', [
            { label: 'Tổng chứng từ', collection: 'latticeCustomCustomsDocs', color: '#7C3AED', targetPath: '/p/legal-compliance' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Trạng thái Hải quan', 'latticeCustomCustomsDocs', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'legal-capa',
        groupTitle: legalT2,
        groupIcon: 'AuditOutlined',
        title: 'Sai lệch Tuân thủ QA/CAPA',
        icon: 'AlertOutlined',
        sort: 21,
        collection: 'latticeCustomQaDeviations',
        fields: ['capaCode', 'title', 'deviationType', 'severity', 'lotCode', 'dueDate', 'status'],
        readOnly: true,
        aiEmployee: legalAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Theo dõi Sai lệch Tuân thủ QA/CAPA', [
            { label: 'Tổng hồ sơ CAPA', collection: 'latticeCustomQaDeviations', color: '#F59E0B', targetPath: '/p/legal-compliance' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ CAPA theo Mức độ', 'latticeCustomQaDeviations', { groupBy: 'severity', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'legal-projects',
        groupTitle: legalT2,
        groupIcon: 'AuditOutlined',
        title: 'Dự án Tuân thủ ESG & ISO',
        icon: 'ProjectOutlined',
        sort: 22,
        collection: 'latticeCustomProjects',
        fields: ['code', 'projectName', 'projectType', 'priority', 'progressPct', 'targetEndDate', 'status'],
        aiEmployee: legalAi,
        kanban: { tabTitle: 'Kanban Dự án ESG', groupField: 'status', fields: ['code', 'projectName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Dự án Tuân thủ ESG & Chứng nhận ISO', [
            { label: 'Tổng dự án', collection: 'latticeCustomProjects', color: '#7C3AED', targetPath: '/p/legal-compliance' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Trạng thái Dự án Tuân thủ', 'latticeCustomProjects', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      // Tab 3 (4)
      buildSharedAnnouncementPage({ portalSlug: 'legal-compliance', groupTitle: legalT3, groupIcon: 'AppstoreOutlined', key: 'legal-announcements', title: 'Bản tin & Thông báo Pháp chế', sort: 30, readOnly: true, aiEmployee: legalAi }),
      buildSharedBookingPage({ portalSlug: 'legal-compliance', groupTitle: legalT3, groupIcon: 'AppstoreOutlined', key: 'legal-bookings', title: 'Đặt Phòng họp', sort: 31, aiEmployee: legalAi }),
      buildSharedServiceTicketPage({ portalSlug: 'legal-compliance', groupTitle: legalT3, groupIcon: 'AppstoreOutlined', key: 'legal-tickets', title: 'Phiếu Hỗ trợ IT/HC', sort: 32, aiEmployee: legalAi }),
      buildSharedDirectoryPage({ portalSlug: 'legal-compliance', groupTitle: legalT3, groupIcon: 'AppstoreOutlined', key: 'legal-directory', title: 'Danh bạ Tập đoàn', sort: 33, aiEmployee: legalAi }),
    ],
  };

  // ── 11. projects-okr (6 + 3 + 4 = 13 pages) — NEW ──
  const pmoAi = PORTAL_AI_EMPLOYEE_MAP['projects-okr'];
  const pmoT1 = 'Danh mục Dự án & OKR Tập đoàn';
  const pmoT2 = 'Điều phối & Yêu cầu Liên phòng ban';
  const pmoT3 = 'Tiện ích & Không gian Chung';
  const projectsPortal = {
    uid: 'ldx-portal-projects-okr',
    slug: 'projects-okr',
    title: 'Quản trị Dự án, Công việc & OKR (PMO)',
    icon: 'ProjectOutlined',
    color: '#0D9488',
    description: 'Điều phối danh mục dự án Capex/DX/ESG, bảng công việc cột mốc liên phòng ban, ngân sách dự án và OKR toàn tập đoàn.',
    isDefault: false,
    sort: 110,
    roles: [
      'ldx_pmo_lead', 'ldx_sourcing', 'ldx_plant_ops', 'ldx_qa_manager',
      'ldx_export_sales', 'ldx_hr', 'ldx_finance', 'ldx_it_admin',
      'ldx_legal_counsel', 'ldx_director', 'ldx_auditor', 'ldx_admin',
    ],
    pages: [
      makePage({
        key: 'pmo-cockpit',
        groupTitle: pmoT1,
        groupIcon: 'ProjectOutlined',
        title: 'Trung tâm Điều hành Dự án & OKR',
        icon: 'DashboardOutlined',
        isCockpit: true,
        sort: 1,
        collection: 'latticeCustomProjects',
        fields: ['code', 'projectName', 'projectType', 'priority', 'progressPct', 'budgetVnd', 'targetEndDate', 'status'],
        aiEmployee: pmoAi,
        pageSize: 6,
        dxosBlocks: [
          heroBlock('hero', 'Trung tâm Điều hành Dự án Chiến lược & OKR (PMO)', 'Theo dõi tiến độ danh mục dự án Capex, chuyển đổi số, chứng nhận quốc tế và bảng công việc liên phòng ban.', 'DX-OS · PMO & OKR', '#0D9488', [
            { label: 'Bảng Công việc OKR', path: '/p/projects-okr/pmo-tasks', primary: true },
            { label: 'Lịch Họp Điều phối', path: '/p/projects-okr/pmo-meeting-rooms' },
          ], { row: 0, span: 24 }),
          kpiBlock('kpi', 'Chỉ số Danh mục Dự án & OKR', [
            { label: 'Tổng dự án chiến lược', collection: 'latticeCustomProjects', color: '#0D9488', targetPath: '/p/projects-okr' },
            { label: 'Công việc & Cột mốc', collection: 'latticeCustomProjectTasks', color: '#2563EB', targetPath: '/p/projects-okr' },
            { label: 'Ngân sách Phòng ban', collection: 'latticeCustomDepartmentBudgets', color: '#F59E0B', targetPath: '/p/projects-okr' },
            { label: 'Mục tiêu Tuân thủ', collection: 'latticeCustomComplianceLicenses', color: '#10B981', targetPath: '/p/projects-okr' },
          ], { row: 1, span: 24, columns: 4 }),
          biBlock('bi', 'Phân bổ Dự án theo Trạng thái', 'latticeCustomProjects', { groupBy: 'status', row: 2, span: 12 }),
          tasksBlock('tasks', 'Hộp việc Phối hợp Dự án & OKR', { row: 2, span: 12 }),
        ],
      }),
      makePage({
        key: 'pmo-projects',
        groupTitle: pmoT1,
        groupIcon: 'ProjectOutlined',
        title: 'Danh mục Dự án Chiến lược Tập đoàn',
        icon: 'FlagOutlined',
        sort: 2,
        collection: 'latticeCustomProjects',
        fields: ['code', 'projectName', 'projectType', 'priority', 'startDate', 'targetEndDate', 'progressPct', 'budgetVnd', 'okrObjective', 'status'],
        aiEmployee: pmoAi,
        kanban: { tabTitle: 'Kanban Dự án', groupField: 'status', fields: ['code', 'projectName'] },
        calendar: { tabTitle: 'Lịch Mục tiêu Dự án', titleField: 'projectName', startField: 'startDate', endField: 'targetEndDate', colorField: 'status' },
        dxosBlocks: [
          kpiBlock('kpi', 'Tổng quan Danh mục Dự án PMO', [
            { label: 'Tổng dự án', collection: 'latticeCustomProjects', color: '#0D9488', targetPath: '/p/projects-okr' },
            { label: 'Cảnh báo rủi ro (At Risk)', collection: 'latticeCustomProjects', filter: { status: 'at_risk' }, color: '#EF4444', targetPath: '/p/projects-okr' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Báo cáo Tiến độ & Thảo luận Dự án', 'latticeCustomProjects', { showVoucherActions: false, row: 1, span: 24 }),
        ],
      }),
      buildSharedProjectTasksPage({
        portalSlug: 'projects-okr',
        groupTitle: pmoT1,
        groupIcon: 'ProjectOutlined',
        key: 'pmo-tasks',
        title: 'Bảng Công việc & Cột mốc Liên phòng ban',
        sort: 3,
        aiEmployee: pmoAi,
        includeCalendar: true,
      }),
      makePage({
        key: 'pmo-budgets',
        groupTitle: pmoT1,
        groupIcon: 'ProjectOutlined',
        title: 'Theo dõi Ngân sách Phòng ban & Dự án',
        icon: 'FundOutlined',
        sort: 4,
        collection: 'latticeCustomDepartmentBudgets',
        fields: ['code', 'budgetTitle', 'fiscalPeriod', 'costCategory', 'plannedVnd', 'committedVnd', 'actualVnd', 'variancePct', 'status'],
        aiEmployee: pmoAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Ngân sách Gắn Dự án & Phòng ban', [
            { label: 'Tổng gói ngân sách', collection: 'latticeCustomDepartmentBudgets', color: '#0D9488', targetPath: '/p/projects-okr' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Ngân sách theo Khoản mục Chi phí', 'latticeCustomDepartmentBudgets', { groupBy: 'costCategory', metricOp: 'sum', metricField: 'plannedVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'pmo-trackers',
        groupTitle: pmoT1,
        groupIcon: 'ProjectOutlined',
        title: 'Theo dõi KPI/OKR Cá nhân',
        icon: 'AimOutlined',
        sort: 5,
        collection: 'latticeCustomPersonalTrackers',
        fields: ['trackerCode', 'title', 'category', 'dueDate', 'progressPct', 'status'],
        aiEmployee: pmoAi,
        kanban: { tabTitle: 'Kanban OKR Cá nhân', groupField: 'status', fields: ['trackerCode', 'title'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Đầu việc OKR Cá nhân', [
            { label: 'Tổng đầu việc', collection: 'latticeCustomPersonalTrackers', color: '#0D9488', targetPath: '/p/projects-okr' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Tiến độ Công việc Cá nhân', 'latticeCustomPersonalTrackers', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      buildSharedCompliancePage({
        portalSlug: 'projects-okr',
        groupTitle: pmoT1,
        groupIcon: 'ProjectOutlined',
        key: 'pmo-licenses',
        title: 'Chứng nhận & Mục tiêu Tuân thủ Tập đoàn',
        sort: 6,
        readOnly: true,
        aiEmployee: pmoAi,
      }),
      // Tab 2 (3)
      buildSharedBookingPage({
        portalSlug: 'projects-okr',
        groupTitle: pmoT2,
        groupIcon: 'CalendarOutlined',
        key: 'pmo-bookings',
        title: 'Tổng hợp Lịch Họp & Điều phối',
        sort: 20,
        aiEmployee: pmoAi,
      }),
      makePage({
        key: 'pmo-requests',
        groupTitle: pmoT2,
        groupIcon: 'CalendarOutlined',
        title: 'Phiếu Yêu cầu Phối hợp Nội bộ',
        icon: 'SolutionOutlined',
        sort: 21,
        collection: 'latticeRequests',
        fields: ['code', 'name', 'category', 'status', 'description'],
        aiEmployee: pmoAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Yêu cầu Phối hợp Liên phòng ban', [
            { label: 'Tổng phiếu yêu cầu', collection: 'latticeRequests', color: '#0D9488', targetPath: '/p/projects-okr' },
          ], { row: 0, span: 24, columns: 2 }),
          workbenchBlock('wb', 'Trao đổi Yêu cầu Phối hợp', 'latticeRequests', { row: 1, span: 24 }),
        ],
      }),
      buildSharedParaVaultPage({
        portalSlug: 'projects-okr',
        groupTitle: pmoT2,
        groupIcon: 'CalendarOutlined',
        key: 'pmo-para',
        title: 'Sổ tay Quy trình & Tài liệu Dự án P.A.R.A.',
        sort: 22,
        aiEmployee: pmoAi,
      }),
      // Tab 3 (4)
      buildSharedAnnouncementPage({ portalSlug: 'projects-okr', groupTitle: pmoT3, groupIcon: 'AppstoreOutlined', key: 'pmo-announcements', title: 'Bản tin & Biên bản Cuộc họp', sort: 30, readOnly: true, aiEmployee: pmoAi }),
      buildSharedBookingPage({ portalSlug: 'projects-okr', groupTitle: pmoT3, groupIcon: 'AppstoreOutlined', key: 'pmo-meeting-rooms', title: 'Đặt Phòng họp Dự án', sort: 31, aiEmployee: pmoAi }),
      buildSharedServiceTicketPage({ portalSlug: 'projects-okr', groupTitle: pmoT3, groupIcon: 'AppstoreOutlined', key: 'pmo-tickets', title: 'Phiếu Hỗ trợ IT/HC', sort: 32, aiEmployee: pmoAi }),
      buildSharedDirectoryPage({ portalSlug: 'projects-okr', groupTitle: pmoT3, groupIcon: 'AppstoreOutlined', key: 'pmo-directory', title: 'Danh bạ Lãnh đạo & Phòng ban', sort: 33, aiEmployee: pmoAi }),
    ],
  };

  // ── 12. executive (7 + 4 + 4 = 15 pages) ──
  const execAi = PORTAL_AI_EMPLOYEE_MAP.executive;
  const execT1 = 'Chiến lược & Điều hành Tập đoàn';
  const execT2 = 'Quản trị Rủi ro, Pháp lý & Đầu tư';
  const execT3 = 'Tiện ích & Không gian Chung';
  const executivePortal = {
    uid: 'ldx-portal-executive',
    slug: 'executive',
    title: 'Buồng Lái Ban Giám đốc Tập đoàn',
    icon: 'CrownOutlined',
    color: '#1E293B',
    description: 'Buồng lái điều hành tổng hợp cho Ban Giám đốc & Kiểm toán: CRM, biên lợi nhuận, ngân sách, dự án OKR, nhân sự, sự cố và pháp lý.',
    isDefault: false,
    sort: 120,
    roles: ['ldx_director', 'ldx_auditor', 'ldx_admin'],
    pages: [
      makePage({
        key: 'executive-cockpit',
        groupTitle: execT1,
        groupIcon: 'CrownOutlined',
        title: 'Buồng Lái Chiến lược Ban Giám đốc',
        icon: 'DashboardOutlined',
        isCockpit: true,
        sort: 1,
        collection: 'latticeCustomExportContracts',
        fields: ['contractCode', 'name', 'marketZone', 'incoterm', 'quantityKg', 'contractValueUsd', 'grossMargin', 'status'],
        readOnly: true,
        aiEmployee: execAi,
        pageSize: 6,
        dxosBlocks: [
          heroBlock('hero', 'Buồng Lái Chiến lược Ban Giám đốc — Tập đoàn Thủy sản & Nông sản Lạnh Cửu Long', 'Tổng quan toàn tập đoàn theo thời gian thực: doanh thu xuất khẩu, biên lợi nhuận SKU, ngân sách phòng ban, OKR chiến lược và rủi ro chuỗi lạnh.', 'DX-OS · BAN GIÁM ĐỐC', '#1E293B', [
            { label: 'Phê duyệt Chiến lược', path: '/p/executive/executive-projects', primary: true },
            { label: 'Báo cáo Ngân sách', path: '/p/executive/executive-budgets' },
          ], { row: 0, span: 24 }),
          kpiBlock('kpi', 'Chỉ số Điều hành Toàn Tập đoàn', [
            { label: 'Hợp đồng Xuất khẩu', collection: 'latticeCustomExportContracts', color: '#2563EB', targetPath: '/p/executive' },
            { label: 'Phễu Cơ hội CRM', collection: 'latticeCustomCrmLeads', color: '#6366F1', targetPath: '/p/executive' },
            { label: 'Dự án Chiến lược OKR', collection: 'latticeCustomProjects', color: '#0D9488', targetPath: '/p/executive' },
            { label: 'Sự cố Chuỗi lạnh & OT', collection: 'latticeIncidentCases', filter: { status: { $ne: 'closed' } }, color: '#EF4444', targetPath: '/p/executive' },
          ], { row: 1, span: 24, columns: 4 }),
          { uidSuffix: 'webgis', use: 'DxosWebGisBlockModel', row: 2, span: 12, config: { title: 'Bản đồ Chuỗi Cung ứng Toàn Tập đoàn WebGIS', defaultOrganizationId: '', centerLat: 10.3, centerLng: 106.0, showTwinOverlay: true } },
          biBlock('bi', 'Doanh số Hợp đồng theo Thị trường', 'latticeCustomExportContracts', { groupBy: 'marketZone', metricOp: 'sum', metricField: 'contractValueUsd', row: 2, span: 12 }),
          { uidSuffix: 'proposals', use: 'DxosAiProposalBlockModel', row: 3, span: 12, config: { title: 'Đề xuất AI Cấp Lãnh đạo', targetCollection: 'latticeIncidentCases', state: 'all', pageSize: 5, showEvidence: true } },
          tasksBlock('tasks', 'Hộp thư Phê duyệt Ban Giám đốc (Stage-2)', { row: 3, span: 12 }),
        ],
      }),
      makePage({
        key: 'executive-crm-sales',
        groupTitle: execT1,
        groupIcon: 'CrownOutlined',
        title: 'Tổng hợp CRM, Báo giá & Xuất khẩu',
        icon: 'FunnelPlotOutlined',
        sort: 2,
        collection: 'latticeCustomCrmLeads',
        fields: ['code', 'leadName', 'companyName', 'channel', 'stage', 'estimatedValueVnd', 'probabilityPct', 'expectedCloseDate'],
        readOnly: true,
        aiEmployee: execAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tổng quan Thương mại & CRM', [
            { label: 'Cơ hội CRM', collection: 'latticeCustomCrmLeads', color: '#6366F1', targetPath: '/p/executive' },
            { label: 'Báo giá B2B', collection: 'latticeCustomSalesQuotes', color: '#2563EB', targetPath: '/p/executive' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Giá trị Phễu CRM theo Kênh', 'latticeCustomCrmLeads', { groupBy: 'channel', metricOp: 'sum', metricField: 'estimatedValueVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'executive-margins',
        groupTitle: execT1,
        groupIcon: 'CrownOutlined',
        title: 'Giá vốn & Biên Lợi nhuận SKU',
        icon: 'BarChartOutlined',
        sort: 3,
        collection: 'latticeCustomProductCatalog',
        fields: ['skuCode', 'name', 'category', 'exportPriceUsd', 'unitCost', 'standardMarket', 'status'],
        readOnly: true,
        aiEmployee: execAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Hiệu quả Biên Lợi nhuận SKU', [
            { label: 'Tổng SKU Tập đoàn', collection: 'latticeCustomProductCatalog', color: '#10B981', targetPath: '/p/executive' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Giá xuất khẩu & Giá vốn theo Nhóm SKU', 'latticeCustomProductCatalog', { groupBy: 'category', metricOp: 'avg', metricField: 'exportPriceUsd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'executive-budgets',
        groupTitle: execT1,
        groupIcon: 'CrownOutlined',
        title: 'Ngân sách Phòng ban & Dòng tiền',
        icon: 'FundOutlined',
        sort: 4,
        collection: 'latticeCustomDepartmentBudgets',
        fields: ['code', 'budgetTitle', 'fiscalPeriod', 'costCategory', 'plannedVnd', 'committedVnd', 'actualVnd', 'variancePct', 'status'],
        readOnly: true,
        aiEmployee: execAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Kiểm soát Ngân sách Toàn Tập đoàn', [
            { label: 'Tổng gói ngân sách', collection: 'latticeCustomDepartmentBudgets', color: '#F59E0B', targetPath: '/p/executive' },
            { label: 'Vượt dự toán', collection: 'latticeCustomDepartmentBudgets', filter: { status: 'over_budget' }, color: '#EF4444', targetPath: '/p/executive' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Dự toán vs Thực chi theo Khoản mục', 'latticeCustomDepartmentBudgets', { groupBy: 'costCategory', metricOp: 'sum', metricField: 'plannedVnd', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'executive-projects',
        groupTitle: execT1,
        groupIcon: 'CrownOutlined',
        title: 'Danh mục Dự án Chiến lược & OKR',
        icon: 'ProjectOutlined',
        sort: 5,
        collection: 'latticeCustomProjects',
        fields: ['code', 'projectName', 'projectType', 'priority', 'progressPct', 'budgetVnd', 'okrObjective', 'status'],
        readOnly: true,
        aiEmployee: execAi,
        kanban: { tabTitle: 'Kanban Dự án Chiến lược', groupField: 'status', fields: ['code', 'projectName'] },
        dxosBlocks: [
          kpiBlock('kpi', 'Tiến độ Danh mục Chiến lược OKR', [
            { label: 'Tổng dự án chiến lược', collection: 'latticeCustomProjects', color: '#0D9488', targetPath: '/p/executive' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Dự án theo Loại Hình', 'latticeCustomProjects', { groupBy: 'projectType', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'executive-hr-recruitment',
        groupTitle: execT1,
        groupIcon: 'CrownOutlined',
        title: 'Tổng quan Nhân sự, Quỹ lương & Tuyển dụng',
        icon: 'TeamOutlined',
        sort: 6,
        collection: 'latticeCustomRecruitmentOpenings',
        fields: ['code', 'positionTitle', 'workSite', 'employmentType', 'hiringStage', 'headcount', 'filledCount', 'salaryBandVnd'],
        readOnly: true,
        aiEmployee: execAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tổng quan Nhân sự & Tuyển dụng', [
            { label: 'Đợt tuyển dụng', collection: 'latticeCustomRecruitmentOpenings', color: '#EC4899', targetPath: '/p/executive' },
            { label: 'Tổng nhân sự', collection: 'latticeEmployees', color: '#2563EB', targetPath: '/p/executive' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phễu Tuyển dụng theo Giai đoạn', 'latticeCustomRecruitmentOpenings', { groupBy: 'hiringStage', row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'executive-incidents',
        groupTitle: execT1,
        groupIcon: 'CrownOutlined',
        title: 'Trung tâm Cảnh báo Chuỗi lạnh & OT',
        icon: 'AlertOutlined',
        sort: 7,
        collection: 'latticeIncidentCases',
        fields: ['code', 'name', 'assetEntityId', 'severity', 'occurrenceCount', 'status'],
        readOnly: true,
        aiEmployee: execAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Giám sát Sự cố Chuỗi lạnh & Cơ điện OT', [
            { label: 'Tổng sự cố', collection: 'latticeIncidentCases', color: '#EF4444', targetPath: '/p/executive' },
          ], { row: 0, span: 24, columns: 2 }),
          { uidSuffix: 'proposals', use: 'DxosAiProposalBlockModel', row: 1, span: 24, config: { title: 'Đề xuất AI Ứng cứu Sự cố', targetCollection: 'latticeIncidentCases', state: 'all', pageSize: 5, showEvidence: true } },
        ],
      }),
      // Tab 2 (4)
      makePage({
        key: 'executive-contracts',
        groupTitle: execT2,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Sổ cái Hợp đồng & Rủi ro Pháp lý',
        icon: 'FileProtectOutlined',
        sort: 20,
        collection: 'latticeCustomCorporateContracts',
        fields: ['code', 'contractTitle', 'contractType', 'counterparty', 'contractValueVnd', 'endDate', 'riskLevel', 'status'],
        readOnly: true,
        aiEmployee: execAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Giám sát Rủi ro Hợp đồng', [
            { label: 'Tổng hợp đồng', collection: 'latticeCustomCorporateContracts', color: '#7C3AED', targetPath: '/p/executive' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Phân bổ Rủi ro Hợp đồng', 'latticeCustomCorporateContracts', { groupBy: 'riskLevel', row: 1, span: 24 }),
        ],
      }),
      buildSharedCompliancePage({
        portalSlug: 'executive',
        groupTitle: execT2,
        groupIcon: 'SafetyCertificateOutlined',
        key: 'executive-licenses',
        title: 'Giấy phép Quốc tế & Kiểm toán HACCP',
        sort: 21,
        readOnly: true,
        aiEmployee: execAi,
      }),
      makePage({
        key: 'executive-governance',
        groupTitle: execT2,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Hồ sơ Bồi thường SLA & PKI Ed25519',
        icon: 'AuditOutlined',
        sort: 22,
        collection: 'latticeCustomPartnerClaims',
        fields: ['claimCode', 'partnerCode', 'settlementTier', 'settlementAmountVnd', 'settlementStatus', 'merkleRoot', 'status'],
        readOnly: true,
        aiEmployee: execAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Kiểm toán Bồi thường SLA & Merkle PKI', [
            { label: 'Tổng hồ sơ bồi thường', collection: 'latticeCustomPartnerClaims', color: '#7C3AED', targetPath: '/p/executive' },
          ], { row: 0, span: 24, columns: 2 }),
          paraBlock('para', 'Hồ sơ Kiểm toán & Chính sách Quản trị P.A.R.A.', { paraSpace: 'archives', pageSize: 5, enableQuickCreate: false, row: 1, span: 24 }),
        ],
      }),
      makePage({
        key: 'executive-requests',
        groupTitle: execT2,
        groupIcon: 'SafetyCertificateOutlined',
        title: 'Phê duyệt Yêu cầu Mua sắm & Đầu tư',
        icon: 'ShoppingCartOutlined',
        sort: 23,
        collection: 'latticeRequests',
        fields: ['code', 'name', 'category', 'status', 'description'],
        readOnly: true,
        aiEmployee: execAi,
        dxosBlocks: [
          kpiBlock('kpi', 'Tổng hợp Yêu cầu Mua sắm & Capex', [
            { label: 'Tổng yêu cầu', collection: 'latticeRequests', color: '#2563EB', targetPath: '/p/executive' },
          ], { row: 0, span: 24, columns: 2 }),
          biBlock('bi', 'Trạng thái Yêu cầu Mua sắm', 'latticeRequests', { groupBy: 'status', row: 1, span: 24 }),
        ],
      }),
      // Tab 3 (4)
      buildSharedAnnouncementPage({ portalSlug: 'executive', groupTitle: execT3, groupIcon: 'AppstoreOutlined', key: 'executive-announcements', title: 'Bản tin Ban Giám đốc', sort: 30, readOnly: true, aiEmployee: execAi }),
      buildSharedBookingPage({ portalSlug: 'executive', groupTitle: execT3, groupIcon: 'AppstoreOutlined', key: 'executive-bookings', title: 'Lịch Họp & Điều phối', sort: 31, readOnly: true, aiEmployee: execAi }),
      buildSharedDirectoryPage({ portalSlug: 'executive', groupTitle: execT3, groupIcon: 'AppstoreOutlined', key: 'executive-directory', title: 'Danh bạ Lãnh đạo & Phòng ban', sort: 32, aiEmployee: execAi }),
      buildSharedParaVaultPage({ portalSlug: 'executive', groupTitle: execT3, groupIcon: 'AppstoreOutlined', key: 'executive-para', title: 'Kho Nghị quyết & Chính sách P.A.R.A.', sort: 33, readOnly: true, aiEmployee: execAi }),
    ],
  };

  // Preserve exact key 'exec-audit-claims-tbl' on executive-governance for backwards-compat regression test
  const govPage = executivePortal.pages.find((pg) => pg.key === 'executive-governance');
  if (govPage) {
    govPage.tableBlock.key = 'exec-audit-claims-tbl';
    if (Array.isArray(govPage.tabs) && govPage.tabs[0]?.blocks?.[0]) {
      govPage.tabs[0].blocks[0].key = 'exec-audit-claims-tbl';
    }
  }

  // Also preserve exact key 'sourcing-batches-tbl' on sourcing-batches for backwards-compat regression test
  const batchesPage = sourcingPortal.pages.find((pg) => pg.key === 'sourcing-batches');
  if (batchesPage) {
    batchesPage.tableBlock.key = 'sourcing-batches-tbl';
    if (Array.isArray(batchesPage.tabs) && batchesPage.tabs[0]?.blocks?.[0]) {
      batchesPage.tabs[0].blocks[0].key = 'sourcing-batches-tbl';
    }
  }

  const allPortals = [
    myHrPortal,
    sourcingPortal,
    productionPortal,
    qaPortal,
    coldchainPortal,
    exportSalesPortal,
    hrPortal,
    financePortal,
    adminItPortal,
    legalPortal,
    projectsPortal,
    executivePortal,
  ];
  for (const portal of allPortals) {
    const groupOrder = new Map();
    const pageByCollection = new Map();
    for (const pg of portal.pages) {
      if (!groupOrder.has(pg.groupTitle)) {
        groupOrder.set(pg.groupTitle, groupOrder.size + 1);
      }
      pg.groupSort = pg.groupSort || groupOrder.get(pg.groupTitle);
      const col = pg.tableBlock?.collection;
      if (col && (!pg.isCockpit || !pageByCollection.has(col))) {
        if (!pageByCollection.has(col) || !pg.isCockpit) {
          if (!pageByCollection.has(col) || (pageByCollection.get(col).isCockpit && !pg.isCockpit)) {
            pageByCollection.set(col, pg);
          }
        }
      }
    }
    const directoryPage = portal.pages.find((pg) => pg.tableBlock?.collection === 'latticeEmployees') || portal.pages[0];
    for (const pg of portal.pages) {
      for (const blk of pg.dxosBlocks || []) {
        if (blk.use === 'DxosKpiMetricBlockModel' && blk.config?.metricsJson) {
          const metrics = JSON.parse(blk.config.metricsJson);
          let changed = false;
          for (const m of metrics) {
            if (!m || typeof m !== 'object') continue;
            const targetPg = pageByCollection.get(m.collection)
              || (m.collection === 'latticeDepartments' ? directoryPage : null)
              || pg;
            const resolvedTarget = `/p/${portal.slug}/${targetPg.key}`;
            if (m.targetPath !== resolvedTarget) {
              m.targetPath = resolvedTarget;
              changed = true;
            }
          }
          if (changed) {
            blk.config.metricsJson = JSON.stringify(metrics);
          }
        }
      }
    }
  }
  return allPortals;
}

export function buildCuulongBlueprint() {
  const tenants = buildTenants();
  const collections = buildCollections();
  const coreCollections = buildCoreCollections();
  const portals = buildPortals();
  const roles = buildRoles(collections, coreCollections, portals);

  // Align non-readOnly table/record actions with operational (non-ldx_admin) role grants on each portal
  const roleGrantsMap = new Map(
    roles.map((r) => [r.name, new Map((r.grants || []).map((g) => [g.collectionName, new Set(g.actions || [])]))]),
  );
  for (const portal of portals) {
    const opRoles = (portal.roles || []).filter((rn) => rn !== 'ldx_admin');
    const checkRoles = opRoles.length ? opRoles : (portal.roles || []);
    for (const page of portal.pages || []) {
      const col = page.tableBlock?.collection;
      if (!col) continue;
      const canCreate = checkRoles.some((rn) => roleGrantsMap.get(rn)?.get(col)?.has('create'));
      const canUpdate = checkRoles.some((rn) => roleGrantsMap.get(rn)?.get(col)?.has('update'));
      const canDestroy = checkRoles.some((rn) => roleGrantsMap.get(rn)?.get(col)?.has('destroy'));

      if (page.tableBlock) {
        page.tableBlock.actions = (page.tableBlock.actions || []).filter((a) => a !== 'addNew' || canCreate);
        page.tableBlock.recordActions = (page.tableBlock.recordActions || []).filter((ra) => {
          if (ra === 'edit') return canUpdate;
          if (ra === 'delete') return canDestroy;
          return true;
        });
      }
      if (Array.isArray(page.tabs)) {
        for (const tab of page.tabs) {
          for (const blk of tab.blocks || []) {
            if (Array.isArray(blk.actions)) {
              blk.actions = blk.actions.filter((a) => a !== 'addNew' || canCreate);
            }
            if (Array.isArray(blk.recordActions)) {
              blk.recordActions = blk.recordActions.filter((ra) => {
                if (ra === 'edit') return canUpdate;
                if (ra === 'delete') return canDestroy;
                return true;
              });
            }
          }
        }
      }
    }
  }

  return {
    schemaVersion: 'cuulong.part-a.blueprint/v2',
    groupName: 'Mekong AquaAgro Group (Tập đoàn Thủy sản & Nông sản Lạnh Cửu Long)',
    tenants,
    collections,
    coreCollections,
    roles,
    legacyDemoPortalSlugs: [
      'procurement',
      'logistics',
      'logistics-employee',
      'incidents',
      'services',
      'cmms',
      'partner-claims',
    ],
    portals,
  };
}

export function verifyBlueprintZero403AndRules(blueprint) {
  assert.equal(blueprint.tenants.length, 2, 'Expected 2 tenants');
  assert.equal(blueprint.collections.length, 34, 'Expected 34 custom collections');
  const essCols = blueprint.collections.filter((c) => c.isEss);
  assert.equal(essCols.length, 9, 'Expected 9 ESS collections');
  assert.equal(blueprint.roles.length, 18, 'Expected 18 ldx_* roles');
  assert.equal(blueprint.portals.length, 12, 'Expected 12 active portals');

  const expectedPortalPageCounts = [
    ['my-hr', 18],
    ['sourcing', 16],
    ['production', 16],
    ['qa-haccp', 15],
    ['coldchain', 15],
    ['export-sales', 16],
    ['hr-hse', 16],
    ['finance', 16],
    ['admin-it', 14],
    ['legal-compliance', 14],
    ['projects-okr', 13],
    ['executive', 15],
  ];
  assert.deepEqual(
    blueprint.portals.map((p) => [p.slug, p.pages.length]),
    expectedPortalPageCounts,
    'Portal page counts must match Design Spec §7',
  );

  // Build field type metadata map per collection
  const colFieldDefs = new Map();
  const colFields = new Map();
  for (const [k, list] of Object.entries(blueprint.coreCollections || {})) {
    colFields.set(k, new Set(list));
    colFieldDefs.set(k, new Map(list.map((f) => [f, { name: f, type: f === 'createdAt' || f === 'updatedAt' ? 'datetime' : 'string' }])));
  }
  for (const col of blueprint.collections) {
    const s = new Set(['id', 'createdAt', 'updatedAt', 'organizationId']);
    const defs = new Map([
      ['id', { name: 'id', type: 'bigInt' }],
      ['createdAt', { name: 'createdAt', type: 'datetime' }],
      ['updatedAt', { name: 'updatedAt', type: 'datetime' }],
      ['organizationId', { name: 'organizationId', type: 'string' }],
    ]);
    for (const f of col.fields) {
      s.add(f.name);
      defs.set(f.name, f);
      if (f.type === 'belongsTo') {
        const fk = f.foreignKey || `${f.name}Id`;
        s.add(fk);
        defs.set(fk, { name: fk, type: 'bigInt' });
      }
    }
    colFields.set(col.collectionName, s);
    colFieldDefs.set(col.collectionName, defs);
  }

  // Verify RBAC invariants
  for (const roRole of ['ldx_director', 'ldx_auditor']) {
    const r = blueprint.roles.find((x) => x.name === roRole);
    assert.ok(r, `Missing role ${roRole}`);
    for (const g of r.grants) {
      assert.ok(
        g.actions.every((a) => a === 'view' || a === 'export'),
        `Read-only invariant violation: ${roRole} has write actions on ${g.collectionName}: ${g.actions.join(',')}`,
      );
    }
  }
  const driverRole = blueprint.roles.find((r) => r.name === 'ldx_driver');
  assert.ok(driverRole, 'Missing ldx_driver');
  assert.equal(
    driverRole.grants.some((g) => g.collectionName === 'latticeIncidentCases'),
    false,
    'ldx_driver MUST remain excluded from latticeIncidentCases',
  );

  // Verify salaryBandVnd & unitCost protection
  const salaryAllowed = new Set(['ldx_hr', 'ldx_finance', 'ldx_director', 'ldx_auditor', 'ldx_admin']);
  const unitCostProtected = new Set(['ldx_farm_supervisor', 'ldx_sourcing', 'ldx_plant_ops', 'ldx_ot_engineer', 'ldx_qa_inspector', 'ldx_warehouse', 'ldx_legal_counsel']);
  for (const r of blueprint.roles) {
    const g = r.grants.find((x) => x.collectionName === 'latticeCustomRecruitmentOpenings');
    if (g && !salaryAllowed.has(r.name)) {
      assert.ok(
        g.hideLockedFromView && (g.lockedFields || []).includes('salaryBandVnd'),
        `${r.name} must not see salaryBandVnd`,
      );
      assert.ok(!g.readableFields.includes('salaryBandVnd'));
    }
    const catGrant = r.grants.find((x) => x.collectionName === 'latticeCustomProductCatalog');
    if (catGrant && unitCostProtected.has(r.name)) {
      assert.ok(
        catGrant.hideLockedFromView && (catGrant.lockedFields || []).includes('unitCost'),
        `${r.name} must lock and hide unitCost on latticeCustomProductCatalog`,
      );
      assert.ok(!catGrant.readableFields.includes('unitCost'), `${r.name} readableFields must exclude unitCost`);
    }
    // Verify directory access for all 18 roles
    assert.ok(r.grants.some((x) => x.collectionName === 'latticeDepartments' && x.actions.includes('view')));
    assert.ok(r.grants.some((x) => x.collectionName === 'latticeEmployees' && x.actions.includes('view')));
  }

  const roleGrants = new Map(blueprint.roles.map((r) => [r.name, new Map(r.grants.map((g) => [g.collectionName, g]))]));

  // Verify bidirectional portalAccess <-> portal.roles and Zero-403 matrix across ALL pages & dxosBlocks
  let totalPages = 0;
  let totalTabs = 0;
  for (const portal of blueprint.portals) {
    const topGroups = [...new Set(portal.pages.map((p) => p.groupTitle))];
    assert.equal(topGroups.length, 3, `Portal ${portal.slug} must have exactly 3 top-bar tabs (found ${topGroups.length})`);
    totalTabs += topGroups.length;

    const landing = portal.pages[0];
    assert.equal(landing.isCockpit, true, `${portal.slug} first page must be isCockpit: true`);
    assert.equal(landing.sort, 1, `${portal.slug} cockpit must have sort: 1`);
    assert.equal(landing.groupSort, 1, `${portal.slug} cockpit groupSort must be 1`);

    const portalPageKeys = new Set(portal.pages.map((pg) => pg.key));
    const opPortalRoles = portal.roles.filter((rn) => rn !== 'ldx_admin');
    const opCheckRoles = opPortalRoles.length ? opPortalRoles : portal.roles;
    const groupSortsByTitle = new Map();
    for (const page of portal.pages) {
      totalPages += 1;
      assert.ok(
        Number.isInteger(page.groupSort) && page.groupSort >= 1 && page.groupSort <= 3,
        `Page ${portal.slug}/${page.key} must have deterministic groupSort in [1..3] (got ${page.groupSort})`,
      );
      if (groupSortsByTitle.has(page.groupTitle)) {
        assert.equal(groupSortsByTitle.get(page.groupTitle), page.groupSort, `Inconsistent groupSort for "${page.groupTitle}" in ${portal.slug}`);
      } else {
        groupSortsByTitle.set(page.groupTitle, page.groupSort);
      }
      assert.ok(Array.isArray(page.dxosBlocks) && page.dxosBlocks.length > 0, `Page ${portal.slug}/${page.key} has empty dxosBlocks`);
      const seenBlockSuffixes = new Set();
      for (const blk of page.dxosBlocks) {
        assert.ok(blk.uidSuffix && !seenBlockSuffixes.has(blk.uidSuffix), `Duplicate uidSuffix "${blk.uidSuffix}" on ${portal.slug}/${page.key}`);
        seenBlockSuffixes.add(blk.uidSuffix);
      }
      assert.equal(page.tableBlock?.type, 'table');

      const tblCol = page.tableBlock.collection;
      const opCanCreate = opCheckRoles.some((rn) => roleGrants.get(rn)?.get(tblCol)?.actions?.includes('create'));
      const opCanUpdate = opCheckRoles.some((rn) => roleGrants.get(rn)?.get(tblCol)?.actions?.includes('update'));
      const opCanDestroy = opCheckRoles.some((rn) => roleGrants.get(rn)?.get(tblCol)?.actions?.includes('destroy'));
      if (!opCanCreate) {
        assert.equal(page.tableBlock.actions.includes('addNew'), false, `${portal.slug}/${page.key} exposes addNew without non-admin create grant on ${tblCol}`);
      }
      if (!opCanUpdate) {
        assert.equal(page.tableBlock.recordActions.includes('edit'), false, `${portal.slug}/${page.key} exposes edit without non-admin update grant on ${tblCol}`);
      }
      if (!opCanDestroy) {
        assert.equal(page.tableBlock.recordActions.includes('delete'), false, `${portal.slug}/${page.key} exposes delete without non-admin destroy grant on ${tblCol}`);
      }

      const tblFieldSet = colFields.get(page.tableBlock.collection);
      assert.ok(tblFieldSet, `Unknown collection ${page.tableBlock.collection}`);
      for (const fld of page.tableBlock.fields) {
        assert.ok(tblFieldSet.has(fld), `Invalid field ${page.tableBlock.collection}.${fld} on ${portal.slug}/${page.key}`);
      }

      // Check belongsTo target collections for tableBlock.collection (excluding built-in 'users' whose clickToOpen popup is stripped on provision)
      const mainDefs = colFieldDefs.get(page.tableBlock.collection);
      const belongsToTargets = new Set();
      if (mainDefs) {
        for (const fDef of mainDefs.values()) {
          if ((fDef?.type === 'belongsTo' || fDef?.type === 'hasOne') && fDef?.target && fDef.target !== 'users') {
            belongsToTargets.add(fDef.target);
          }
        }
      }

      // Check multi-tab authoring rules
      if (Array.isArray(page.tabs)) {
        for (const tab of page.tabs) {
          for (const blk of tab.blocks || []) {
            if (blk.type === 'kanban') {
              assert.ok(Array.isArray(blk.fields) && blk.fields.length <= 2, `Kanban ${blk.key} must have fields.length <= 2`);
              assert.equal(Object.hasOwn(blk, 'fieldsLayout'), false, `Kanban ${blk.key} must NOT define fieldsLayout`);
              assert.equal(Object.hasOwn(blk, 'recordActions'), false, `Kanban ${blk.key} must NOT define recordActions`);
              const gf = colFieldDefs.get(blk.collection)?.get(blk.settings?.groupField);
              assert.ok(gf && Array.isArray(gf.enumOptions) && gf.enumOptions.length > 0, `Kanban ${blk.key} groupField must have colored enumOptions`);
            } else if (blk.type === 'calendar') {
              assert.equal(Object.hasOwn(blk, 'fields'), false, `Calendar ${blk.key} must NOT define fields`);
              assert.equal(Object.hasOwn(blk, 'fieldGroups'), false, `Calendar ${blk.key} must NOT define fieldGroups`);
              assert.equal(Object.hasOwn(blk, 'recordActions'), false, `Calendar ${blk.key} must NOT define recordActions`);
              const sf = colFieldDefs.get(blk.collection)?.get(blk.settings?.startField);
              const ef = colFieldDefs.get(blk.collection)?.get(blk.settings?.endField);
              assert.equal(sf?.type, 'datetime', `Calendar ${blk.key} startField must be datetime`);
              assert.equal(ef?.type, 'datetime', `Calendar ${blk.key} endField must be datetime`);
            }
          }
        }
      }

      // Zero-403-by-Construction matrix check: tableBlock + ALL dxosBlocks collections
      const META_EXCLUDED_BI_COLLECTIONS = new Set([
        'users', 'roles', 'rolesUsers', 'apiKeys', 'authenticators', 'migrations',
        'applicationPlugins', 'applicationTokens', 'sessions', 'verification', 'auditLogs',
        'aiSettings', 'aiEmployees', 'aiMcpClients', 'rolesAiEmployees',
        'latticeAiAuditLogs', 'latticeAiProfiles', 'latticeAiQuotaUsage', 'latticeAiApprovalQueue',
        'latticeUiSnapshots', 'latticeBuiltApps',
        'latticeApiKeys', 'latticePkiKeys', 'latticeConnectors',
        'latticeWebhookSubscriptions', 'latticeWebhookDeliveries', 'latticeCryptoLedger',
        'latticeEventBus', 'latticeDataLineage', 'latticeFrozenSnapshots', 'latticeRecordChatter',
        'latticeDelegations', 'latticeAutomationRules', 'latticeAutomationRuns',
        'latticeDecisionTables', 'latticeOrganizations', 'latticeApps', 'latticePortals',
        'latticeEmployees', 'latticeIncidentRules',
        'latticeNotifications', 'latticeSlaPolicies', 'latticeParaChunks',
        'latticeTelemetryPoints', 'latticeTwinShadows', 'latticeIotDevices', 'latticeBrokerSubscriptions',
        'latticeContextOutbox', 'latticeDataQuarantine',
      ]);
      for (const blk of page.dxosBlocks) {
        if (blk.use === 'DxosBiChartBlockModel' && blk.config?.collection) {
          assert.equal(
            META_EXCLUDED_BI_COLLECTIONS.has(blk.config.collection),
            false,
            `BI chart block on ${portal.slug}/${page.key} targets forbidden META_EXCLUDED collection "${blk.config.collection}"`,
          );
        }
        if (blk.use === 'DxosRecordWorkbenchBlockModel' && blk.config?.showVoucherActions) {
          assert.ok(
            VOUCHER_COLLECTIONS.has(blk.config.collection),
            `DxosRecordWorkbenchBlockModel on ${portal.slug}/${page.key} enables showVoucherActions on non-voucher collection "${blk.config.collection}"`,
          );
        }
        if (blk.use === 'DxosPortalHeroBlockModel' && blk.config?.actionsJson) {
          const heroActions = JSON.parse(blk.config.actionsJson);
          for (const cta of heroActions) {
            assert.ok(
              cta?.path && !String(cta.path).startsWith('/admin/'),
              `Hero CTA on ${portal.slug}/${page.key} points to forbidden admin path "${cta?.path}"`,
            );
            const prefix = `/p/${portal.slug}/`;
            assert.ok(
              String(cta.path).startsWith(prefix) && portalPageKeys.has(String(cta.path).slice(prefix.length)),
              `Hero CTA on ${portal.slug}/${page.key} must target valid subpage under ${prefix} (got ${cta.path})`,
            );
          }
        }
        if (blk.use === 'DxosKpiMetricBlockModel' && blk.config?.metricsJson) {
          const metrics = JSON.parse(blk.config.metricsJson);
          const prefix = `/p/${portal.slug}/`;
          for (const tile of metrics) {
            if (tile?.targetPath) {
              assert.ok(
                !String(tile.targetPath).startsWith('/admin/'),
                `KPI tile targetPath on ${portal.slug}/${page.key} points to forbidden admin path "${tile.targetPath}"`,
              );
              assert.ok(
                String(tile.targetPath).startsWith(prefix) && portalPageKeys.has(String(tile.targetPath).slice(prefix.length)),
                `KPI tile on ${portal.slug}/${page.key} must target valid subpage under ${prefix} (got ${tile.targetPath})`,
              );
            }
          }
        }
        if (blk.use === 'DxosCreativeStudioBlockModel' && blk.config?.blueprintJson) {
          const studioBp = JSON.parse(blk.config.blueprintJson);
          const prefix = `/p/${portal.slug}/`;
          for (const w of studioBp.widgets || []) {
            if (w.type === 'quick-actions') {
              for (const btn of w.buttons || []) {
                assert.notEqual(
                  btn.kind,
                  'createRecord',
                  `Creative quick-action "${btn.label}" on ${portal.slug}/${page.key} must not send empty {} createRecord payload`,
                );
                if (btn.kind === 'navigate' && btn.targetPath) {
                  assert.ok(
                    String(btn.targetPath).startsWith(prefix) && portalPageKeys.has(String(btn.targetPath).slice(prefix.length)),
                    `Quick action navigate on ${portal.slug}/${page.key} must target valid subpage under ${prefix} (got ${btn.targetPath})`,
                  );
                }
              }
            }
          }
        }
      }
      const usedCollections = new Set([page.tableBlock.collection, ...extractDxosBlockCollections(page.dxosBlocks)]);
      for (const roleName of portal.roles) {
        const grants = roleGrants.get(roleName);
        assert.ok(grants, `Unknown role ${roleName} in portal ${portal.slug}`);
        for (const colName of usedCollections) {
          const g = grants.get(colName);
          assert.ok(
            g && g.actions.includes('view'),
            `403 matrix violation: role "${roleName}" lacks view on "${colName}" used by "${portal.slug}/${page.key}"`,
          );
        }
        for (const targetCol of belongsToTargets) {
          const tg = grants.get(targetCol);
          assert.ok(
            tg && tg.actions.includes('view'),
            `403 belongsTo popup violation: role "${roleName}" lacks view on "${targetCol}" referenced by "${page.tableBlock.collection}" on "${portal.slug}/${page.key}"`,
          );
        }
      }
    }
    assert.deepEqual(
      [...groupSortsByTitle.values()].sort((a, b) => a - b),
      [1, 2, 3],
      `Portal ${portal.slug} must assign groupSort [1, 2, 3]`,
    );
  }

  assert.equal(totalTabs, 36, 'Expected 36 top-bar tabs across 12 portals');
  assert.equal(totalPages, 184, 'Expected 184 total portal pages');
  return { totalPages, totalTabs };
}
