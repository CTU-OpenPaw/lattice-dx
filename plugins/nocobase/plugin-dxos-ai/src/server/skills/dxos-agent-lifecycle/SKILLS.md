---
scope: SPECIFIED
name: dxos-agent-lifecycle
description: Quản lý hồ sơ Trợ lý AI cá nhân hóa, bật/tắt AI Employee (gồm cả 8 bot built-in), phân quyền vai trò AI đồng bộ 3 bảng và kiểm soát khóa Admin Builder.
tools:
  - dxos_configure_platform
  - dxos_get_playbook
introduction:
  title: Quản trị Vòng đời Nhân sự AI DX-OS
  about: Tạo, cập nhật, bật/tắt, xóa và gán vai trò cho Trợ lý AI đồng bộ qua latticeAiProfiles, aiEmployees và rolesAiEmployees.
---

# Playbook: `dxos-agent-lifecycle`

## 1. Quản trị Nhân sự AI (`dxos_configure_platform`)
- **`ai_list_profiles`**: Liệt kê hồ sơ AI hiển thị cho tổ chức hiện tại (bao gồm hồ sơ `default` và hồ sơ riêng). Luôn truyền `search` (theo `username`/`nickname`) và chỉ đọc trường cần thiết để tiết kiệm token:
  `{ "action": "ai_list_profiles", "search": "bottest-ai" }`
- **`ai_get_profile`**: Lấy chi tiết đầy đủ một hồ sơ AI theo `username`:
  `{ "action": "ai_get_profile", "username": "bottest-ai-qa" }`
- **`ai_save_profile` (Single-flight — tạo/cập nhật trọn gói trong 1 lượt)**:
  - Hỗ trợ `toolPermissionsPreset` (`"ops"` | `"qa"` | `"readonly"` | `"analyst"`) HOẶC `toolPermissions` tường minh theo tên tool thực tế (`dxos_search_enterprise_context`, `dxos_graph_impact_analysis`, `dxos_my_workflow_tasks`, `dxos_get_playbook`, `dxos_execute_record_action`, `dxos_alarm_action`), kèm `allowedRoles`, `systemPrompt`, `greeting`, `bio`, `portalBindings`, `quickPrompts`, `autoBindActiveLlm`, `dryRun`.
```json
{
  "action": "ai_save_profile",
  "username": "bottest-ai-qa",
  "nickname": "Trợ lý QA Kho lạnh",
  "position": "Chuyên viên QA AI",
  "bio": "Kiểm tra SOP P.A.R.A. và lô tồn kho theo RBAC.",
  "greeting": "Xin chào! Tôi hỗ trợ tra cứu SOP và kiểm tra lô kho lạnh.",
  "systemPrompt": "Trả lời ngắn gọn bằng tiếng Việt, chỉ tra cứu dữ liệu thuộc tổ chức.",
  "allowedRoles": ["ldx_manager", "ldx_employee"],
  "toolPermissionsPreset": "qa",
  "toolPermissions": {
    "dxos_search_enterprise_context": "ALLOW",
    "dxos_graph_impact_analysis": "ALLOW",
    "dxos_get_playbook": "ALLOW"
  },
  "autoBindActiveLlm": true,
  "dryRun": false
}
```
  - Mặc định `allowedRoles` bao gồm `["root", "admin", "ldx_admin", "ldx_employee", "ldx_manager"]` để không tự khóa Quản trị viên.
  - Nếu cấp bất kỳ Admin Builder tool nào -> `enforceProfileRoleLock` tự khóa `isAdminBuilder: true` và giới hạn vai trò quản trị.
- `ai_toggle_profile` / `ai_delete_profile` (cấm xóa `dxos-architect` và `dxos-coordinator`).

## 2. Quản trị Toàn diện Built-in & Custom AI Employees (Audited Admin)
- `ai_list_all_employees`: Xem toàn bộ `aiEmployees` (kể cả 8 bot built-in đang tắt `atlas`, `dara`, `dex`, `ellis`, `lexi`, `nathan`, `vera`, `viz`) cùng vai trò gắn kết.
- `ai_toggle_any_employee`: Bật/tắt bất kỳ `aiEmployees` nào (`username`, `enabled` / `active`) và đồng bộ `latticeAiProfiles`.
- `ai_assign_roles`: Gán `allowedRoles` (hoặc `roles`) đồng bộ cả `latticeAiProfiles`, `aiEmployees`, `rolesAiEmployees`.
  - **Bảo mật**: Chỉ `root`/`admin` mới được thay đổi `isAdminBuilder` hoặc `allowSubAgentDispatch` (`ldx_admin` không được leo thang cờ này).
