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

## 2. Bảng quyết định DMN & Mẫu quy trình
- `dmn_list_tables`, `dmn_save_table` (`hitPolicy`: `FIRST` | `COLLECT` | `UNIQUE` | `PRIORITY`), `dmn_evaluate` (`tableKey`, `context`).
- `dxos_deploy_workflow`: triển khai template Poka-yoke (`procurement`, `logistics-5step`, `incident-uc2`, `internal-service`, `ai-incident-triage`).
