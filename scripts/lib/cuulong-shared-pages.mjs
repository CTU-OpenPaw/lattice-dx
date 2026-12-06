/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */

export const VOUCHER_COLLECTIONS = Object.freeze(new Set([
  'latticeRequests',
  'latticeOrders',
  'latticeServiceTickets',
]));

export const PORTAL_AI_EMPLOYEE_MAP = Object.freeze({
  'my-hr': 'dxos-hr-ess',
  sourcing: 'dxos-aqua-sourcing',
  production: 'dxos-production-mes',
  'qa-haccp': 'dxos-qa-haccp-mgr',
  coldchain: 'dxos-coldchain-ops',
  'export-sales': 'dxos-export-sales',
  'hr-hse': 'dxos-hr-hse',
  finance: 'dxos-finance-ap',
  'admin-it': 'dxos-admin-it',
  'legal-compliance': 'dxos-legal-counsel',
  'projects-okr': 'dxos-pmo-okr',
  executive: 'dxos-auditor',
});

export function buildRecordActions({
  readOnly = false,
  allowEdit = !readOnly,
  allowDelete = !readOnly,
  aiEmployee = 'dxos-hr-ess',
} = {}) {
  const aiAction = {
    key: 'recordAiInsight',
    type: 'aiEmployee',
    settings: {
      username: aiEmployee,
      auto: false,
    },
  };
  if (readOnly) {
    return ['view', aiAction];
  }
  const out = ['view'];
  if (allowEdit) out.push('edit');
  if (allowDelete) out.push('delete');
  out.push(aiAction);
  return out;
}

export function buildTableActions({ readOnly = false, allowAddNew = !readOnly } = {}) {
  return readOnly || !allowAddNew ? ['filter', 'refresh'] : ['filter', 'addNew', 'refresh'];
}

export function makePage({
  key,
  groupTitle,
  groupIcon = 'AppstoreOutlined',
  title,
  icon = 'FileTextOutlined',
  isCockpit = false,
  sort = 10,
  collection,
  fields,
  tableTitle,
  readOnly = false,
  allowAddNew = !readOnly,
  allowEdit = !readOnly,
  allowDelete = !readOnly,
  aiEmployee = 'dxos-hr-ess',
  pageSize = 10,
  kanban = null,
  calendar = null,
  dxosBlocks,
  omitFormFields = null,
  groupSort = null,
}) {
  if (!Array.isArray(dxosBlocks) || dxosBlocks.length === 0) {
    throw new Error(`Page ${key} must define at least one dxosBlock (zero dxosBlocks: [] allowed)`);
  }

  const tableBlock = {
    key: `${key}-tbl`,
    type: 'table',
    title: tableTitle || title,
    collection,
    fields: [...fields],
    settings: { pageSize },
    actions: buildTableActions({ readOnly, allowAddNew }),
    recordActions: buildRecordActions({ readOnly, allowEdit, allowDelete, aiEmployee }),
  };

  const tabs = [
    {
      title: 'Danh sách',
      blocks: [tableBlock],
    },
  ];

  if (kanban) {
    const kanbanFields = [...(kanban.fields || [])].slice(0, 2);
    if (!kanbanFields.length) {
      throw new Error(`Kanban tab on ${key} requires 1..2 card fields`);
    }
    tabs.push({
      title: kanban.tabTitle || 'Kanban',
      blocks: [
        {
          key: `${key}-kanban`,
          type: 'kanban',
          title: kanban.title || `${title} — Kanban`,
          collection,
          fields: kanbanFields,
          settings: {
            groupField: kanban.groupField,
          },
          actions: buildTableActions({ readOnly, allowAddNew }),
        },
      ],
    });
  }

  if (calendar) {
    tabs.push({
      title: calendar.tabTitle || 'Lịch biểu',
      blocks: [
        {
          key: `${key}-calendar`,
          type: 'calendar',
          title: calendar.title || `${title} — Lịch biểu`,
          collection,
          settings: {
            titleField: calendar.titleField,
            startField: calendar.startField,
            endField: calendar.endField,
            colorField: calendar.colorField,
          },
        },
      ],
    });
  }

  return {
    key,
    groupTitle,
    groupIcon,
    ...(groupSort != null && Number.isFinite(Number(groupSort)) ? { groupSort: Number(groupSort) } : {}),
    title,
    icon,
    isCockpit: Boolean(isCockpit),
    sort,
    tableBlock,
    ...(tabs.length > 1 ? { tabs } : {}),
    ...(Array.isArray(omitFormFields) && omitFormFields.length > 0 ? { omitFormFields } : {}),
    dxosBlocks,
  };
}

export function kpiBlock(uidSuffix, title, metrics, { row = 0, span = 24, columns } = {}) {
  return {
    uidSuffix,
    use: 'DxosKpiMetricBlockModel',
    row,
    span,
    config: {
      title,
      columns: columns || Math.min(4, Math.max(2, metrics.length)),
      metricsJson: JSON.stringify(metrics),
    },
  };
}

export function heroBlock(uidSuffix, title, subtitle, badge, accentColor, actions, { row = 0, span = 24 } = {}) {
  return {
    uidSuffix,
    use: 'DxosPortalHeroBlockModel',
    row,
    span,
    config: {
      title,
      subtitle,
      badge,
      accentColor,
      actionsJson: JSON.stringify(actions),
    },
  };
}

export function biBlock(uidSuffix, title, collection, {
  chartType = 'bar',
  groupBy = 'status',
  secondaryGroupBy = '',
  metricOp = 'count',
  metricField = '',
  limit = 20,
  filterJson = '',
  row = 1,
  span = 12,
} = {}) {
  return {
    uidSuffix,
    use: 'DxosBiChartBlockModel',
    row,
    span,
    config: {
      title,
      collection,
      chartType,
      groupBy,
      secondaryGroupBy,
      metricOp,
      metricField,
      limit,
      filterJson,
    },
  };
}

export function workbenchBlock(uidSuffix, title, collection, {
  showExport = true,
  showVoucherActions,
  showChatter = true,
  row = 1,
  span = 12,
} = {}) {
  const resolvedShowVoucherActions = showVoucherActions ?? VOUCHER_COLLECTIONS.has(collection);
  return {
    uidSuffix,
    use: 'DxosRecordWorkbenchBlockModel',
    row,
    span,
    config: {
      title,
      collection,
      showExport,
      showVoucherActions: resolvedShowVoucherActions,
      showChatter,
    },
  };
}

export function kanbanScheduleBlock(uidSuffix, title, collection, {
  viewMode = 'kanban',
  pageSize = 30,
  statusField = '',
  dateField = '',
  titleField = '',
  row = 1,
  span = 24,
} = {}) {
  return {
    uidSuffix,
    use: 'DxosKanbanScheduleBlockModel',
    row,
    span,
    config: {
      title,
      collection,
      viewMode,
      pageSize,
      statusField,
      dateField,
      titleField,
    },
  };
}

export function paraBlock(uidSuffix, title, {
  paraSpace = 'all',
  pageSize = 6,
  enableQuickCreate = true,
  row = 1,
  span = 24,
} = {}) {
  return {
    uidSuffix,
    use: 'DxosParaVaultBlockModel',
    row,
    span,
    config: {
      title,
      paraSpace,
      pageSize,
      enableQuickCreate,
      defaultOrganizationId: '',
    },
  };
}

export function tasksBlock(uidSuffix, title, { statusFilter = 'pending', pageSize = 6, row = 2, span = 12 } = {}) {
  return {
    uidSuffix,
    use: 'DxosWorkflowTasksBlockModel',
    row,
    span,
    config: {
      title,
      statusFilter,
      pageSize,
    },
  };
}

export function creativeQuickActionsBlock(uidSuffix, title, subtitle, theme, collection, buttons, {
  row = 1,
  span = 24,
} = {}) {
  const bp = {
    title,
    subtitle,
    badge: 'QUICK ACTIONS · LIVE',
    theme,
    columns: 2,
    queries: [{ id: 'main', collection, limit: 20 }],
    widgets: [
      { type: 'gauge', title: 'Tổng hồ sơ hiện có', queryId: 'main', metric: 'count', max: 50, unit: 'hồ sơ' },
      { type: 'quick-actions', title: 'Thao tác Nhanh', buttons },
    ],
  };
  return {
    uidSuffix,
    use: 'DxosCreativeStudioBlockModel',
    row,
    span,
    config: {
      title,
      blueprintJson: JSON.stringify(bp),
    },
  };
}

/**
 * Shared Enterprise Commons builders bound to the exact single live PG RLS collections.
 */
export function buildSharedAnnouncementPage({
  portalSlug,
  groupTitle,
  groupIcon = 'AppstoreOutlined',
  title = 'Bản tin Tập đoàn',
  key,
  sort = 80,
  readOnly = false,
  aiEmployee,
}) {
  return makePage({
    key: key || `${portalSlug}-announcements`,
    groupTitle,
    groupIcon,
    title,
    icon: 'NotificationOutlined',
    sort,
    collection: 'latticeCustomAnnouncements',
    fields: ['code', 'title', 'category', 'priority', 'pinned', 'publishAt', 'status'],
    readOnly,
    aiEmployee,
    dxosBlocks: [
      kpiBlock('kpi', 'Tổng hợp Bản tin Nội bộ', [
        { label: 'Tổng bản tin', collection: 'latticeCustomAnnouncements', color: '#2563EB', targetPath: `/p/${portalSlug}` },
        { label: 'Đang phát hành', collection: 'latticeCustomAnnouncements', filter: { status: 'published' }, color: '#10B981', targetPath: `/p/${portalSlug}` },
        { label: 'Tin khẩn cấp', collection: 'latticeCustomAnnouncements', filter: { priority: 'urgent' }, color: '#EF4444', targetPath: `/p/${portalSlug}` },
      ], { row: 0, span: 24, columns: 3 }),
      biBlock('bi', 'Phân bổ Bản tin theo Chuyên mục', 'latticeCustomAnnouncements', { groupBy: 'category', row: 1, span: 12 }),
      workbenchBlock('wb', 'Trao đổi & Phổ biến Thông báo', 'latticeCustomAnnouncements', { showVoucherActions: false, showExport: !readOnly, row: 1, span: 12 }),
    ],
  });
}

export function buildSharedBookingPage({
  portalSlug,
  groupTitle,
  groupIcon = 'AppstoreOutlined',
  title = 'Đặt Phòng họp, Xe & Suất ăn',
  key,
  sort = 81,
  readOnly = false,
  aiEmployee,
}) {
  return makePage({
    key: key || `${portalSlug}-bookings`,
    groupTitle,
    groupIcon,
    title,
    icon: 'CalendarOutlined',
    sort,
    collection: 'latticeCustomResourceBookings',
    fields: ['code', 'title', 'resourceType', 'resourceName', 'startAt', 'endAt', 'attendeesCount', 'status'],
    readOnly,
    aiEmployee,
    calendar: {
      tabTitle: 'Lịch đặt Tài nguyên',
      title: 'Lịch Phòng họp, Xe công tác & Suất ăn',
      titleField: 'title',
      startField: 'startAt',
      endField: 'endAt',
      colorField: 'status',
    },
    dxosBlocks: [
      kpiBlock('kpi', 'Tình hình Đặt Tài nguyên Chung', [
        { label: 'Tổng lượt đặt', collection: 'latticeCustomResourceBookings', color: '#2563EB', targetPath: `/p/${portalSlug}` },
        { label: 'Đã duyệt', collection: 'latticeCustomResourceBookings', filter: { status: 'approved' }, color: '#10B981', targetPath: `/p/${portalSlug}` },
        { label: 'Chờ duyệt', collection: 'latticeCustomResourceBookings', filter: { status: 'submitted' }, color: '#F59E0B', targetPath: `/p/${portalSlug}` },
      ], { row: 0, span: 24, columns: 3 }),
      kanbanScheduleBlock('sched', 'Lịch Biểu Đặt Phòng họp & Xe', 'latticeCustomResourceBookings', {
        viewMode: 'schedule',
        statusField: 'status',
        dateField: 'startAt',
        titleField: 'title',
        row: 1,
        span: 24,
      }),
    ],
  });
}

export function buildSharedServiceTicketPage({
  portalSlug,
  groupTitle,
  groupIcon = 'AppstoreOutlined',
  title = 'Phiếu Hỗ trợ IT & Hành chính',
  key,
  sort = 82,
  readOnly = false,
  aiEmployee,
}) {
  return makePage({
    key: key || `${portalSlug}-tickets`,
    groupTitle,
    groupIcon,
    title,
    icon: 'CustomerServiceOutlined',
    sort,
    collection: 'latticeServiceTickets',
    fields: ['code', 'name', 'serviceType', 'priority', 'status'],
    readOnly,
    aiEmployee,
    dxosBlocks: [
      kpiBlock('kpi', 'Chỉ số Hỗ trợ IT & Hành chính', [
        { label: 'Tổng phiếu hỗ trợ', collection: 'latticeServiceTickets', color: '#2563EB', targetPath: `/p/${portalSlug}` },
        { label: 'Đã gửi xử lý', collection: 'latticeServiceTickets', filter: { status: 'submitted' }, color: '#F59E0B', targetPath: `/p/${portalSlug}` },
        { label: 'Hoàn tất', collection: 'latticeServiceTickets', filter: { status: 'completed' }, color: '#10B981', targetPath: `/p/${portalSlug}` },
      ], { row: 0, span: 24, columns: 3 }),
      kanbanScheduleBlock('kanban', 'Bảng Kanban Phiếu Dịch vụ', 'latticeServiceTickets', {
        viewMode: 'kanban',
        statusField: 'status',
        titleField: 'name',
        row: 1,
        span: 12,
      }),
      workbenchBlock('wb', 'Chứng từ & Trao đổi Phiếu IT/HC', 'latticeServiceTickets', { row: 1, span: 12 }),
    ],
  });
}

export function buildSharedDirectoryPage({
  portalSlug,
  groupTitle,
  groupIcon = 'AppstoreOutlined',
  title = 'Danh bạ Nhân sự Tập đoàn',
  key,
  sort = 83,
  aiEmployee,
}) {
  return makePage({
    key: key || `${portalSlug}-directory`,
    groupTitle,
    groupIcon,
    title,
    icon: 'ContactsOutlined',
    sort,
    collection: 'latticeEmployees',
    fields: ['code', 'name', 'department', 'email', 'active'],
    readOnly: true,
    aiEmployee,
    dxosBlocks: [
      kpiBlock('kpi', 'Quy mô Nhân sự & Đơn vị', [
        { label: 'Nhân sự toàn đơn vị', collection: 'latticeEmployees', color: '#2563EB', targetPath: `/p/${portalSlug}` },
        { label: 'Phòng ban / Bộ phận', collection: 'latticeDepartments', color: '#10B981', targetPath: `/p/${portalSlug}` },
      ], { row: 0, span: 24, columns: 2 }),
      biBlock('bi', 'Trạng thái Hoạt động Phòng ban / Bộ phận', 'latticeDepartments', { groupBy: 'active', row: 1, span: 24 }),
    ],
  });
}

export function buildSharedParaVaultPage({
  portalSlug,
  groupTitle,
  groupIcon = 'AppstoreOutlined',
  title = 'Kho SOP & Quy trình P.A.R.A.',
  key,
  sort = 84,
  readOnly = false,
  aiEmployee,
}) {
  return makePage({
    key: key || `${portalSlug}-para`,
    groupTitle,
    groupIcon,
    title,
    icon: 'BookOutlined',
    sort,
    collection: 'latticeParaDocuments',
    fields: ['code', 'title', 'paraSpace', 'tags', 'status'],
    readOnly,
    aiEmployee,
    dxosBlocks: [
      paraBlock('para', title, { paraSpace: 'all', pageSize: 6, enableQuickCreate: !readOnly, row: 0, span: 24 }),
      biBlock('bi', 'Phân bổ Tài liệu theo P.A.R.A.', 'latticeParaDocuments', { groupBy: 'paraSpace', row: 1, span: 24 }),
    ],
  });
}

export function buildSharedProjectTasksPage({
  portalSlug,
  groupTitle,
  groupIcon = 'AppstoreOutlined',
  title = 'Công việc & Cột mốc Liên phòng ban',
  key,
  sort = 85,
  readOnly = false,
  aiEmployee,
  includeCalendar = false,
}) {
  return makePage({
    key: key || `${portalSlug}-tasks`,
    groupTitle,
    groupIcon,
    title,
    icon: 'CheckSquareOutlined',
    sort,
    collection: 'latticeCustomProjectTasks',
    fields: ['code', 'taskTitle', 'taskType', 'priority', 'dueDate', 'progressPct', 'status'],
    readOnly,
    aiEmployee,
    kanban: {
      tabTitle: 'Kanban Công việc',
      groupField: 'status',
      fields: ['code', 'taskTitle'],
    },
    ...(includeCalendar
      ? {
          calendar: {
            tabTitle: 'Lịch Cột mốc',
            titleField: 'taskTitle',
            startField: 'startDate',
            endField: 'dueDate',
            colorField: 'status',
          },
        }
      : {}),
    dxosBlocks: [
      kpiBlock('kpi', 'Tiến độ Công việc & OKR', [
        { label: 'Tổng công việc', collection: 'latticeCustomProjectTasks', color: '#2563EB', targetPath: `/p/${portalSlug}` },
        { label: 'Đang thực hiện', collection: 'latticeCustomProjectTasks', filter: { status: 'in_progress' }, color: '#F59E0B', targetPath: `/p/${portalSlug}` },
        { label: 'Hoàn thành', collection: 'latticeCustomProjectTasks', filter: { status: 'done' }, color: '#10B981', targetPath: `/p/${portalSlug}` },
      ], { row: 0, span: 24, columns: 3 }),
      biBlock('bi', 'Phân bổ Trạng thái Công việc', 'latticeCustomProjectTasks', { groupBy: 'status', row: 1, span: 12 }),
      workbenchBlock('wb', 'Trao đổi & Xuất Báo cáo Công việc', 'latticeCustomProjectTasks', { showVoucherActions: false, row: 1, span: 12 }),
    ],
  });
}

export function buildSharedCompliancePage({
  portalSlug,
  groupTitle,
  groupIcon = 'AppstoreOutlined',
  title = 'Chứng nhận & Tuân thủ Công ty',
  key,
  sort = 86,
  readOnly = true,
  aiEmployee,
  includeCalendar = false,
}) {
  return makePage({
    key: key || `${portalSlug}-compliance`,
    groupTitle,
    groupIcon,
    title,
    icon: 'SafetyCertificateOutlined',
    sort,
    collection: 'latticeCustomComplianceLicenses',
    fields: ['code', 'licenseName', 'standardType', 'certificateNo', 'issuingAuthority', 'expiryDate', 'auditScore', 'status'],
    readOnly,
    aiEmployee,
    ...(includeCalendar
      ? {
          calendar: {
            tabTitle: 'Lịch Gia hạn Chứng nhận',
            titleField: 'licenseName',
            startField: 'issueDate',
            endField: 'expiryDate',
            colorField: 'status',
          },
        }
      : {}),
    dxosBlocks: [
      kpiBlock('kpi', 'Tình trạng Chứng nhận & Giấy phép', [
        { label: 'Tổng chứng nhận', collection: 'latticeCustomComplianceLicenses', color: '#2563EB', targetPath: `/p/${portalSlug}` },
        { label: 'Còn hiệu lực', collection: 'latticeCustomComplianceLicenses', filter: { status: 'valid' }, color: '#10B981', targetPath: `/p/${portalSlug}` },
        { label: 'Sắp hết hạn', collection: 'latticeCustomComplianceLicenses', filter: { status: 'expiring_soon' }, color: '#F59E0B', targetPath: `/p/${portalSlug}` },
      ], { row: 0, span: 24, columns: 3 }),
      biBlock('bi', 'Phân bổ theo Chuẩn Chứng nhận', 'latticeCustomComplianceLicenses', { groupBy: 'standardType', row: 1, span: 12 }),
      workbenchBlock('wb', 'Hồ sơ Chứng nhận & Xuất Báo cáo', 'latticeCustomComplianceLicenses', { showVoucherActions: false, row: 1, span: 12 }),
    ],
  });
}

/**
 * Extracts every collection referenced anywhere inside a page's dxosBlocks
 * so Zero-403-by-Construction checks BOTH tableBlock AND all dxosBlocks.
 */
export function extractDxosBlockCollections(dxosBlocks = []) {
  const cols = new Set();
  for (const blk of dxosBlocks || []) {
    const cfg = blk?.config || {};
    if (cfg.collection) cols.add(cfg.collection);
    if (cfg.targetCollection) cols.add(cfg.targetCollection);
    if (cfg.metricsJson) {
      const parsed = JSON.parse(cfg.metricsJson);
      for (const m of Array.isArray(parsed) ? parsed : []) {
        if (m?.collection) cols.add(m.collection);
      }
    }
    if (cfg.blueprintJson) {
      const parsed = JSON.parse(cfg.blueprintJson);
      for (const q of Array.isArray(parsed?.queries) ? parsed.queries : []) {
        if (q?.collection) cols.add(q.collection);
      }
      for (const w of Array.isArray(parsed?.widgets) ? parsed.widgets : []) {
        for (const btn of Array.isArray(w?.buttons) ? w.buttons : []) {
          if (btn?.collection) cols.add(btn.collection);
        }
      }
    }
    if (blk?.use === 'DxosParaVaultBlockModel') cols.add('latticeParaDocuments');
    if (blk?.use === 'DxosAiProposalBlockModel') cols.add('latticeAgentProposals');
    if (blk?.use === 'DxosWebGisBlockModel' && !cfg.collection) {
      cols.add('latticeLocations');
      cols.add('latticeAssets');
    }
    if (blk?.use === 'DxosWmsOpsBlockModel') {
      cols.add('latticeStockLots');
      cols.add('latticeOrders');
    }
  }
  return cols;
}
