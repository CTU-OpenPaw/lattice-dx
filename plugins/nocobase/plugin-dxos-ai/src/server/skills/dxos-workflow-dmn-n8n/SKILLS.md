---
scope: SPECIFIED
name: dxos-workflow-dmn-n8n
description: Thiết kế, vá lỗi, kiểm thử, chạy LatticeFlow v2 DAG, bảng quyết định DMN và cầu nối n8n REST API v1 + Connector Vault theo kiến trúc 2 tầng.
tools:
  - dxos_configure_workflow
  - dxos_deploy_workflow
  - dxos_get_playbook
introduction:
  title: Kỹ sư Tự động hóa LatticeFlow v2, DMN & n8n
  about: Định tuyến tự động hóa 2 tầng (mặc định LatticeFlow v2 + DMN + dxosVault, tùy chọn n8n khi kết nối) và kiểm soát HITL resume.
---

# Playbook: `dxos-workflow-dmn-n8n`

## 1. Quy tắc Định tuyến 2 Tầng
- **Tầng 1 (Mặc định 100%)**: Dùng `dxos_configure_workflow` với LatticeFlow v2 (`draftAutomation`, `patchAutomation`, `saveAutomation`, `testAutomation`, `runAutomation`, `suggestAutomation`, `resumeAutomation`, `listAutomations`).
  - Khi phác thảo từ ngôn ngữ tự nhiên: truyền `operation: "draftAutomation"`, `prompt` (hoặc `goal`), tùy chọn `ruleKey`, `apply: true` — KHÔNG tự bịa `graphJson` thô.
  - Hỗ trợ lịch định kỳ `trigger.schedule` (múi giờ `Asia/Ho_Chi_Minh`) và kết nối `telegram`, `gmail_oauth2`, `google_sheets_oauth2`, `google_drive_oauth2`, `slack`, `zalo_oa_oauth2`.
- **Tầng 2 (n8n Pro Bridge)**: Chỉ dùng `invokeN8n`, `list_n8n_workflows`, `create_n8n_workflow`, `update_n8n_workflow`, `activate_n8n_workflow`, `list_n8n_executions`, `retry_n8n_execution`, `sync_n8n_credential` khi có connector n8n hoạt động hoặc người dùng yêu cầu n8n.
- Nếu n8n hoặc ứng dụng ngoài chưa cấu hình / ngoại tuyến (`N8N_API_KEY_MISSING`, `N8N_CONNECTOR_NOT_CONFIGURED`): trả về hướng dẫn kèm đường dẫn chuẩn `/admin/settings/workflow/connectors` và bản nháp LatticeFlow v2 dự phòng.

## 2. Schema Chuẩn `control.if` & Payloads (`saveAutomation` / `patchAutomation` / `testAutomation`)
- **Schema chuẩn `control.if.config.condition`**:
  - Dạng đơn: `{ "field": "data.<key>", "op": "eq|ne|gt|gte|lt|lte|contains|in", "value": <val> }` (TUYỆT ĐỐI KHÔNG dùng `{ left, operator, right }`).
  - Dạng tổ hợp: `{ "$and": [ { "field": "data.tempC", "op": "gt", "value": -15 }, { "field": "data.status", "op": "ne", "value": "closed" } ] }` hoặc `{ "$or": [...] }`.
- **`saveAutomation` (tạo/ghi đè rule LatticeFlow v2 — trigger PHẢI nằm trong `nodes[]` và `trigger.event` dùng `eventType`)**:
```json
{
  "operation": "saveAutomation",
  "ruleKey": "coldchain_temp_alert",
  "name": "Cảnh báo quá nhiệt kho lạnh",
  "active": true,
  "graphJson": {
    "nodes": [
      { "id": "n_trigger", "type": "trigger.event", "config": { "eventType": "telemetry.recorded" } },
      { "id": "n_if", "type": "control.if", "config": { "condition": { "field": "data.numericValue", "op": "gt", "value": -15 } } },
      { "id": "n_notify", "type": "notify.send", "config": { "channel": "in_app", "title": "Cảnh báo nhiệt độ", "body": "Vượt ngưỡng: {{data.numericValue}}" } }
    ],
    "edges": [
      { "source": "n_trigger", "target": "n_if" },
      { "source": "n_if", "sourcePort": "true", "target": "n_notify" }
    ]
  }
}
```
  - *(Nếu trigger theo vòng đời bảng dữ liệu, dùng `type: "trigger.record"` với `{ "collection": "latticeOrders", "operation": "create" }`.)*
- **Lưu ý `integration.http` (`path` vs `baseUrl`)**: Khi connector có `baseUrl` kết thúc bằng `/api` (ví dụ `https://service.example/api`), `path` trong `integration.http` KHÔNG được lặp lại tiền tố `/api` (dùng `"/v1/..."` thay vì `"/api/v1/..."`).
- **`patchAutomation` (vá node theo `mode: "node"` + `nodeId` + `configPatch`, hoặc thay `graphJson`, kèm `apply: true`)**:
```json
{
  "operation": "patchAutomation",
  "mode": "node",
  "ruleKey": "coldchain_temp_alert",
  "nodeId": "n_if",
  "configPatch": {
    "condition": { "field": "data.numericValue", "op": "gte", "value": -14 }
  },
  "apply": true
}
```
- **`testAutomation` (chạy mô phỏng với `sampleEvent`)**:
```json
{
  "operation": "testAutomation",
  "ruleKey": "coldchain_temp_alert",
  "sampleEvent": { "data": { "numericValue": -11.4, "status": "open" } }
}
```

## 3. Bảng quyết định DMN & Mẫu quy trình
- **Dành cho Admin (`dxos-architect` qua `dxos_configure_workflow`)**: `dmn_list_tables`, `dmn_save_table` (`hitPolicy`: `FIRST` | `COLLECT`; bí danh `UNIQUE`/`PRIORITY` tự quy về `FIRST`), `dmn_evaluate` (`tableKey`, `context`).
- **Dành cho Tác nhân Vận hành (`dxos-coordinator`, chỉ đọc — KHÔNG có `dxos_configure_workflow`)**: Để tra cứu bảng quyết định DMN hiện có, gọi `dxos_search_enterprise_context` với `collections: ["latticeDecisionTables"]` và `query` phù hợp — KHÔNG cố gọi `dmn_list_tables` hay `dmn_evaluate`.
- `dxos_deploy_workflow`: triển khai template Poka-yoke (`procurement`, `logistics-5step`, `incident-uc2`, `internal-service`, `ai-incident-triage`).
