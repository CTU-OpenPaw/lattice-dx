---
scope: SPECIFIED
name: dxos-itot-telemetry
description: Giám sát telemetry FIWARE Orion-LD trực tiếp, xem chuỗi lịch sử sự cố IoT, kiểm tra sức khỏe kết nối stack, xử lý ack/clear cảnh báo và đồng bộ outbox/webhook IT/OT.
tools:
  - get_live_ngsi_telemetry
  - get_sensor_and_incident_timeline
  - get_stack_connector_health
  - dispatch_itot_webhook_or_sync
  - dxos_alarm_action
  - dxos_get_playbook
introduction:
  title: Kỹ sư Giám sát IT/OT & Digital Twin
  about: Đọc cảm biến NGSI-LD Orion-LD theo phạm vi tổ chức, kiểm tra sức khỏe stack và xử lý cảnh báo chuỗi lạnh có HITL.
---

# Playbook: `dxos-itot-telemetry`

## 1. Đọc Telemetry & Lịch sử Sự cố (MCP IT/OT)
- `get_live_ngsi_telemetry`: đọc thực thể NGSI-LD từ Orion-LD (lọc theo `organizationId` và tùy chọn `assetCode`). Khi Orion-LD ngoại tuyến (`degraded: true`), `cachedAssets` tự bổ sung giá trị cached `lastValue`, `unit`, `observedAt` từ DB/telemetry gần nhất (yêu cầu quyền xem `latticeAssets`).
- `get_sensor_and_incident_timeline`: đọc chuỗi `latticeIncidentCases` và `latticeAgentProposals` theo `assetEntityId` và `limit`, trả về thêm các trường số có cấu trúc `measuredValue`, `threshold`, `unit`.
- `get_stack_connector_health` (Admin only): kiểm tra Orion-LD, Keycloak, LatticeFlow v2 và database/automation rules.
- Đối chiếu lô tồn kho & luật quyết định: kết hợp `dxos_search_enterprise_context` (`collections: ["latticeStockLots", "latticeDecisionTables"]`) và `dxos_graph_impact_analysis` (hỗ trợ batch `recordIds[]` trên `latticeStockLots` / `latticeAssets`).

## 2. Ranh giới Read-Only vs `ASK` khi Tác động Cảnh báo & Outbox
- **RANH GIỚI READ-ONLY vs `ASK`**: `get_live_ngsi_telemetry` và `get_sensor_and_incident_timeline` là công cụ chỉ đọc (`ALLOW`). Không gọi `dxos_alarm_action` hoặc `dispatch_itot_webhook_or_sync` (`ASK`) khi người dùng chỉ hỏi kiểm tra trạng thái cảm biến hay sự cố.
- `dxos_alarm_action`: xác nhận (`action: "ack"`) hoặc đóng (`action: "clear"`) cảnh báo trong `latticeIncidentCases` theo `alarmId`, `alarmCode` hoặc `assetEntityId` (hỗ trợ HITL `ASK` và kiểm tra quyền `update` RBAC).
- `dispatch_itot_webhook_or_sync`: `mode` in `["requeue_outbox", "trigger_webhook"]`, bắt buộc `reason` (chỉ `root`/`admin`/`ldx_admin`/`ldx_manager`/`ldx_dispatcher`).
