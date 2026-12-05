---
scope: SPECIFIED
name: dxos-ui-composer
description: Kiểm tra bố cục trang portal/workspace, gợi ý blueprint, gắn/sửa/gỡ/sắp xếp block NocoBase & DX-OS, thiết kế Creative Block và chụp/khôi phục snapshot giao diện.
tools:
  - dxos_compose_page_blocks
  - dxos_recommend_page_blueprint
  - dxos_design_creative_block
  - dxos_snapshot_or_rollback_page
  - dxos_provision_role_workspace
  - dxos_get_playbook
introduction:
  title: Nhà thiết kế Giao diện & Block DX-OS
  about: Lập bố cục 12 Native v2 BlockModels, Creative DSL, chia lưới đa cột 12:12 và Time-Machine snapshot không cần F5.
---

# Playbook: `dxos-ui-composer`

## 1. Ngữ cảnh Trang & Home (`portalSlug`)
- Đọc `[Ngữ cảnh trang hiện tại: portalSlug="...", pageTitle="..."]` từ system context.
- Trang chủ `/admin/lattice-workspace` dùng `portalSlug: "workspace"`.
- Kiểm tra khối hiện có: `dxos_compose_page_blocks(action="listBlocks", portalSlug=..., pageTitle=...)`.
- Gợi ý blueprint: `dxos_recommend_page_blueprint(portalSlug=..., goal=...)`.

## 2. Thao tác Block & Bố cục Lưới (`dxos_compose_page_blocks`)
- `action`: `listBlocks` | `addBlock` (mặc định) | `composePageBlueprint` | `updateBlock` | `reorderBlocks` | `setGridLayout` | `renamePage` | `configureNativeBlock` | `removeBlock`.
- `blockUse` hỗ trợ 12 Native/DX-OS BlockModels:
  - DX-OS: `DxosPortalHeroBlockModel`, `DxosKpiMetricBlockModel`, `DxosContextTelemetryBlockModel`, `DxosAiProposalBlockModel`, `DxosWorkflowTasksBlockModel`, `DxosParaVaultBlockModel`, `DxosCreativeStudioBlockModel`, `DxosRecordWorkbenchBlockModel`, `DxosWebGisBlockModel`, `DxosKanbanScheduleBlockModel`, `DxosWmsOpsBlockModel`, `DxosBiChartBlockModel`.
  - NocoBase: `TableBlockModel` (`table`), `CreateFormModel` (`createForm`), `EditFormModel` (`editForm`), `DetailsBlockModel` (`details`), `FilterFormModel` (`filterForm`), `KanbanBlockModel` (`kanban`), `ChartBlockModel` (`chart`), `CalendarBlockModel` (`calendar`), `ListBlockModel` (`list`), `GridCardBlockModel` (`gridCard`), `MarkdownBlockModel` (`markdown`), `ActionPanelBlockModel` (`actionPanel`).
- **`TableBlockModel` vs `DxosRecordWorkbenchBlockModel`**:
  - `TableBlockModel` đòi hỏi metadata `fields` / `interface` / `fieldGroups` (bao gồm `organizationId`) đồng bộ đầy đủ trong NocoBase UI. Khi dựng nhanh trang trên bảng `lattice*` gốc (như `latticeOrders`, `latticeStockLots`), ưu tiên **`DxosRecordWorkbenchBlockModel`** (hoặc `composePageBlueprint` với `includeTable: false` + `dxosBlocks`) để tránh lỗi thiếu metadata fieldGroups.
- **Các mẫu JSON chuẩn**:
  - `composePageBlueprint`: `{ "action": "composePageBlueprint", "portalSlug": "warehouse", "pageTitle": "Kho vận", "includeTable": false, "dxosBlocks": [{ "blockUse": "DxosWmsOpsBlockModel", "title": "Tồn kho FEFO" }, { "blockUse": "DxosRecordWorkbenchBlockModel", "collection": "latticeOrders", "title": "Đơn hàng" }] }`
  - `addBlock` (đặt 2 cột cạnh khối cũ): `{ "action": "addBlock", "portalSlug": "warehouse", "blockUse": "DxosKpiMetricBlockModel", "title": "Chỉ số Ca trực", "placeBesideTitle": "Tồn kho FEFO" }`
  - `setGridLayout` (chia lưới tường minh theo hàng/cột): `{ "action": "setGridLayout", "portalSlug": "warehouse", "rowsLayout": [{ "columns": [{ "uid": "<uid_1>", "span": 12 }, { "uid": "<uid_2>", "span": 12 }] }] }`
  - `renamePage`: `{ "action": "renamePage", "portalSlug": "warehouse", "pageTitle": "Kho vận Chuỗi lạnh" }`
- **Dựng trực tiếp trên bảng `lattice*` sẵn có & chống vòng lặp**: TUYỆT ĐỐI KHÔNG tự tạo bảng neo tạm (`latticeCustom*Board`) để lách lỗi. Nếu `flowSurfaces` hoặc `updateFieldMeta` lặp lại cùng lỗi 2 lần, DỪNG NGAY và báo điểm chặn.

## 3. Creative Block & Snapshot Time-Machine
- `dxos_design_creative_block`: tạo/cập nhật `DxosCreativeStudioBlockModel` từ mô tả tiếng Việt (`goal`, `title`, `theme`: `industrial-cockpit` | `emerald-ops` | `amber-alert` | `royal-indigo` | `clean-light`).
- `dxos_snapshot_or_rollback_page`:
  - Chụp trước khi sửa lớn: `{ "action": "snapshot", "portalSlug": "warehouse", "note": "Trước khi sắp lại bố cục" }`.
  - Liệt kê / khôi phục: `{ "action": "listSnapshots", "portalSlug": "warehouse" }` và `{ "action": "rollback", "portalSlug": "warehouse", "snapshotUid": "<snapshotUid>" }` (khi chỉ định `pageTitle`, tên trang phải khớp chính xác).
