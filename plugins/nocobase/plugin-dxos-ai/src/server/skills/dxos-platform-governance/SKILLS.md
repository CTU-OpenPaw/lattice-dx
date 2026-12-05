---
scope: SPECIFIED
name: dxos-platform-governance
description: Cấu hình Zero-Trust hệ thống: Public Forms, Phê duyệt M-of-N & Ủy quyền, IIoT Broker & Orion-LD, Business Packs, Event Webhooks, Notify, Cold Snapshots, Người dùng/Nhân sự và Cài đặt hệ thống.
tools:
  - dxos_configure_platform
  - dxos_get_playbook
introduction:
  title: Quản trị Nền tảng & Tuân thủ Zero-Trust
  about: Vận hành toàn bộ phân hệ cấu hình quản trị có kiểm toán, chặn SSRF, không lộ mật khẩu/token/khóa bí mật.
---

# Playbook: `dxos-platform-governance`

## 1. Các nhóm hành động trên `dxos_configure_platform`
- **Public Forms (`/v/form/:slug`)**: `form_list`, `form_get`, `form_save`, `form_toggle`, `form_delete`, `form_list_submissions`. CẤM đọc/ghi `accessToken`, `accessTokenHash`, `rotateToken`.
- **Phê duyệt M-of-N & Ủy quyền**: `approval_list_policies`, `approval_save_policy` (CẤM `allowSelfApproval`), `approval_delete_policy`, `approval_evaluate_sla`, `delegation_list`, `delegation_create` (cấm ủy quyền `root`/`admin`/`ldx_admin`), `delegation_revoke`.
- **IIoT Broker & FIWARE Orion-LD**: `broker_list_devices`, `broker_provision_device` (ẩn `mqttPassword`), `broker_revoke_device`, `broker_list_orion_subscriptions`, `broker_create_orion_subscription` (mặc định callback `http://nocobase/api/dxosBroker:orionNotify`), `broker_toggle_orion_subscription`, `broker_delete_orion_subscription`.
- **Packs, Events, Notify, Cold Snapshots**: `pack_list`, `pack_install` (chỉ `root`), `event_list_subscriptions`, `event_save_subscription`, `event_toggle_subscription`, `event_delete_subscription`, `event_replay_dlq`, `notify_list_channels`, `notify_test_send` (hướng dẫn `/admin/settings/workflow/connectors` khi SMTP chưa cấu hình), `snapshot_freeze`, `snapshot_list`.
- **Quản trị Người dùng, Nhân sự & Branding (Audited Allowlist)**:
  - `users_list`, `user_create` (**CHỈ Super Admin `root`**, từ chối non-root `403 SUPER_ADMIN_REQUIRED`; tự động sinh mật khẩu tạm 16 ký tự nếu bỏ trống và không ghi `password`/`temporaryPassword` vào audit log; mặc định tạo kèm `latticeEmployees` trừ khi `createEmployee=false`; cấm tạo/gán vai trò `root`/`admin`/`ldx_sysadmin`/`allowAll`), `user_assign_roles` (không trả mật khẩu/secret, cấm leo thang `root`/`admin` nếu không phải `root`).
  - `employees_list`, `employee_bind_org_dept` (gắn `userId`, `organizationId`, `departmentId`, `active`).
  - `system_settings_get`, `system_settings_update` (`title`, `appLang`, `logo` an toàn).
