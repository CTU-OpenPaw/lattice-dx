# `@latticedx/plugin-dxos-blocks`

Thư viện **12 Block Native v2 tùy biến sâu (`v0.4.3`)** xuất hiện trực tiếp trong nút **Add block** của NocoBase `2.2.50` UI Editor, bao phủ trọn 4 không gian kiến trúc DX-OS (**H – P – D – I**) và tương thích động với mọi bảng tùy biến `latticeCustom*`:

1. **DX-OS Portal Hero & Quick Actions (`DxosPortalHeroBlockModel`, `[H]`):** Banner cổng thông tin, mô tả và các nút thao tác nhanh tự động ẩn/hiện theo quyền ACL.
2. **DX-OS KPI Metric Grid (`DxosKpiMetricBlockModel`, `[D]`):** Lưới chỉ số thời gian thực cấu hình số cột, collection bất kỳ, bộ lọc JSON và liên kết mở trang.
3. **DX-OS NGSI-LD Context & Telemetry (`DxosContextTelemetryBlockModel`, `[D]` IT/OT):** Hiển thị thuộc tính cảm biến từ FIWARE Orion-LD / PostgreSQL `latticeTelemetryPoints`, ngưỡng cảnh báo và điều khiển 2 chiều.
4. **DX-OS AI Proposal & Evidence (`DxosAiProposalBlockModel`, `[I]`):** Hiển thị đề xuất AI kèm bằng chứng nguồn và nút duyệt/từ chối trực tiếp theo ACL.
5. **DX-OS Workflow & My Tasks (`DxosWorkflowTasksBlockModel`, `[P]`):** Tóm tắt và xử lý tác vụ phê duyệt của người đang đăng nhập qua `workflowManualTasks:listMine`.
6. **DX-OS P.A.R.A. Knowledge Vault (`DxosParaVaultBlockModel`, `[H]`):** Tra cứu, lọc 4 phân vùng P.A.R.A., phân trang Markdown và tạo nhanh tài liệu trên `latticeParaDocuments`.
7. **DX-OS Creative Studio Micro-App (`DxosCreativeStudioBlockModel`, `[H]/[I]`):** Khối tương tác khai báo (zero-`eval`) gắn dữ liệu tổng hợp qua `dxosBlocks:aggregateQuery`.
8. **DX-OS Chatter, Chứng từ & Xuất báo cáo (`DxosRecordWorkbenchBlockModel`, `[D]`):** Thảo luận `@mention`, huy hiệu **Ed25519 PKI**, ngăn **Phả hệ dữ liệu (Lineage)**, in chứng từ QR ISO trong `<iframe sandbox="" srcDoc>` và xuất CSV/XLSX/PDF Unicode có kiểm soát RBAC.
9. **DX-OS Bản đồ Giám sát WebGIS (`DxosWebGisBlockModel`, `[D]`):** Bản đồ chuỗi lạnh trên **`maplibre-gl@6.19.0` (`BSD-3-Clause`)** kèm fallback tọa độ WGS84 ngoại tuyến và ngăn điều khiển **Digital Twin Shadow 2 chiều**.
10. **DX-OS Bảng Kanban & Lịch (`DxosKanbanScheduleBlockModel`, `[P]`):** Chuyển đổi nhanh giữa bảng Kanban nhiều cột và Lịch biểu 7 ngày (`+07:00`) cho mọi bảng chuẩn hoặc `latticeCustom*`.
11. **DX-OS Vận hành Kho WMS FEFO & MKT (`DxosWmsOpsBlockModel`, `[P]/[D]`):** Phân bổ lô FEFO, phong tỏa/giải tỏa Arrhenius MKT, nhập lô hàng loạt 2 pha (`ldx_imp_*`) trực tiếp trong cổng.
12. **DX-OS Biểu đồ Phân tích BI (`DxosBiChartBlockModel`, `[D]`):** Biểu đồ Cột / Đường / Tròn / KPI / Bảng chéo (Pivot) tổng hợp SQL tham số hóa qua `dxosBlocks:aggregateQuery` & `dxosBlocks:collectionsMeta` tuân thủ `FORCE RLS`.

## Năng lực Server đi kèm
- **IIoT Broker & Digital Twin (`dxosBroker`, `digital-twin.js`):** Quản lý Mosquitto `2.0.21` Dynamic Security + `BIRTH`/`DEATH` LWT, đăng ký 2 chiều FIWARE Orion-LD và đồng bộ Digital Twin Shadow qua Node-RED (chặn HITL khi `|delta| > 2.0°C`).
- **Command Palette (`Ctrl+K`) & Bulk Import 2 pha:** Tìm kiếm toàn hệ thống theo RBAC và nhập dữ liệu kiểm tra toàn vẹn trước khi ghi.

## Giấy phép & Kiểm thử
- Giấy phép: `Apache-2.0` ([`LICENSE`](LICENSE)). Host NocoBase cung cấp SDK tại runtime (`sdkProvidedByHost: true`).
- Kiểm thử: `node --test plugins/nocobase/plugin-dxos-blocks/tests/*.test.cjs`
- Build: `node plugins/nocobase/plugin-dxos-blocks/build.mjs`
