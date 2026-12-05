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

## 2. Thao tác Block (`dxos_compose_page_blocks`)
- `action`: `listBlocks` | `addBlock` (mặc định) | `composePageBlueprint` | `updateBlock` | `reorderBlocks` | `setGridLayout` | `configureNativeBlock` | `removeBlock`.
- `blockUse` hỗ trợ 12 Native/DX-OS BlockModels:
  - DX-OS: `DxosPortalHeroBlockModel`, `DxosKpiMetricBlockModel`, `DxosContextTelemetryBlockModel`, `DxosAiProposalBlockModel`, `DxosWorkflowTasksBlockModel`, `DxosParaVaultBlockModel`, `DxosCreativeStudioBlockModel`, `DxosRecordWorkbenchBlockModel`, `DxosWebGisBlockModel`, `DxosKanbanScheduleBlockModel`, `DxosWmsOpsBlockModel`, `DxosBiChartBlockModel`.
  - NocoBase: `TableBlockModel` (`table`), `CreateFormModel` (`createForm`), `EditFormModel` (`editForm`), `DetailsBlockModel` (`details`), `FilterFormModel` (`filterForm`), `KanbanBlockModel` (`kanban`), `ChartBlockModel` (`chart`), `CalendarBlockModel` (`calendar`), `ListBlockModel` (`list`), `GridCardBlockModel` (`gridCard`), `MarkdownBlockModel` (`markdown`), `ActionPanelBlockModel` (`actionPanel`).
- Đặt cạnh 2 cột `[12, 12]`: truyền `placeBesideTitle` hoặc `placeBesideBlockUid`.
- **Dựng trực tiếp trên bảng `lattice*` sẵn có & chế độ không cần bảng native**: `composePageBlueprint` hỗ trợ `includeTable: false` kèm `dxosBlocks` để dựng trang thuần DX-OS mà không cần tạo bảng phụ, và tự đồng bộ `interface` + `defaults` cho bảng `lattice*` gốc. **TUYỆT ĐỐI KHÔNG tự tạo bảng neo tạm (kiểu `latticeCustom*Board`) để lách lỗi.**
- **Chống vòng lặp sửa triệu chứng**: Nếu `flowSurfaces` hoặc `updateFieldMeta` lặp lại cùng một lỗi nền tảng 2 lần, **DỪNG NGAY** (không sửa `updateFieldMeta` hàng loạt từng trường), dọn mọi tài nguyên tạm nếu có và báo thẳng người dùng điểm chặn kèm tối đa 2 phương án.

## 3. Creative Block & Snapshot Time-Machine
- `dxos_design_creative_block`: tạo/cập nhật `DxosCreativeStudioBlockModel` từ mô tả tiếng Việt (`goal`, `title`, `theme`: `industrial-cockpit` | `emerald-ops` | `amber-alert` | `royal-indigo` | `clean-light`).
- `dxos_snapshot_or_rollback_page`: `action` in `["snapshot", "listSnapshots", "rollback"]` (mặc định `listSnapshots`). Khi chỉ định `pageTitle`, tên trang phải khớp chính xác.
