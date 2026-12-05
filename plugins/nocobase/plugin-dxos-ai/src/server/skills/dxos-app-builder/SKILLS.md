---
scope: SPECIFIED
name: dxos-app-builder
description: Dựng, lập kế hoạch, vá nâng cấp, kiểm chứng và thu hồi ứng dụng đa thực thể Multi-Entity App Builder 2.0, mở rộng schema Rich Schema và phân quyền RBAC/Portal.
tools:
  - dxos_provision_role_workspace
  - dxos_inspect_architecture
  - dxos_extend_collection_schema
  - dxos_manage_rbac_permissions
  - dxos_manage_portal_and_acl
  - dxos_get_playbook
introduction:
  title: Kiến trúc sư Ứng dụng Đa thực thể DX-OS
  about: Hướng dẫn dựng trọn gói phân hệ mới (Rich Schema, FORCE RLS, Portal 12 BlockModels, RBAC, DMN, LatticeFlow v2) và hoàn tác an toàn.
---

# Playbook: `dxos-app-builder`

## 1. Dựng ứng dụng mới (Greenfield App Builder 2.0)
- **Tên collection tùy chỉnh**: PHẢI khớp `^latticeCustom[A-Z][A-Za-z0-9]{1,40}$`. Cấm động chạm bảng hệ thống (`users`, `roles`, `latticeConnectors`, `latticePkiKeys`, v.v.).
- **Quan hệ & Công thức**: Hỗ trợ `belongsTo`, `hasMany`, `hasOne`, `belongsToMany` (tự tạo bảng join `latticeCustom*`), `formula` (`formulaExpression`, `formulaReturnType: "float" | "integer" | "string" | "boolean"`).
- **Ví dụ JSON chuẩn cho `dxos_provision_role_workspace`**:
  - **`plan_enterprise_app` (Dry-run lập kế hoạch ER & diff)**:
```json
{
  "operation": "plan_enterprise_app",
  "appKey": "fleet-ops",
  "name": "Quản lý Đội xe",
  "prompt": "Dựng ứng dụng quản lý Xe và Chuyến xe có belongsTo"
}
```
  - **`build_enterprise_app` (Dựng trọn gói multi-entity)**:
```json
{
  "operation": "build_enterprise_app",
  "appKey": "fleet-ops",
  "name": "Quản lý Đội xe",
  "collections": [
    { "collectionName": "latticeCustomFleetVehicle", "collectionTitle": "Xe vận tải", "fields": [{ "name": "plateNo", "type": "string", "title": "Biển số", "required": true }] },
    { "collectionName": "latticeCustomFleetTrip", "collectionTitle": "Chuyến xe", "fields": [{ "name": "tripCode", "type": "string", "title": "Mã chuyến" }, { "name": "vehicleId", "type": "belongsTo", "target": "latticeCustomFleetVehicle", "foreignKey": "vehicleId", "title": "Xe" }] }
  ],
  "roles": [{ "roleName": "ldx_fleet_ops", "roleTitle": "Điều vận Đội xe", "collections": ["latticeCustomFleetVehicle", "latticeCustomFleetTrip"] }],
  "portals": [{ "portalSlug": "fleet-ops", "pageTitle": "Đội xe", "roleName": "ldx_fleet_ops", "collectionName": "latticeCustomFleetTrip" }]
}
```
  - **`patch_enterprise_app` (Vá thêm trường `addFields` / block / role)**:
```json
{
  "operation": "patch_enterprise_app",
  "appKey": "fleet-ops",
  "patch": {
    "addFields": [{ "collectionName": "latticeCustomFleetTrip", "fields": [{ "name": "driverNote", "type": "text", "title": "Ghi chú tài xế" }] }]
  }
}
```
  - **`verify_app` (Kiểm chứng live DB/RBAC/Portal)**: `{ "operation": "verify_app", "appKey": "fleet-ops", "portalSlug": "fleet-ops", "roleName": "ldx_fleet_ops", "collectionName": "latticeCustomFleetTrip" }`
  - **`rollback_enterprise_app` (Hoàn tác về phiên bản trước)**: `{ "operation": "rollback_enterprise_app", "appKey": "fleet-ops", "targetVersion": 1 }`
  - **`teardown_built_app` (Gỡ bỏ ứng dụng — truyền `keepData: false` nếu muốn xóa sạch bảng tùy biến & dữ liệu)**: `{ "operation": "teardown_built_app", "appKey": "fleet-ops", "keepData": false }`

## 2. Dựng gói theo 1 Vai trò (Legacy / Role-to-Workspace)
- Gọi `dxos_provision_role_workspace` (bỏ qua `operation` hoặc đặt `operation: "provision_role_workspace"`) với `roleTitle` (hoặc `roleName` dạng `ldx_*`), `portalSlug`, `pageTitle`, tùy chọn `collectionName`, `lockedFields`, `creativeTheme`.

## 3. Mở rộng Schema & Phân quyền
- `dxos_extend_collection_schema`: `operation` in `["createCollection", "addFields", "inspectCollection", "updateFieldMeta", "deprecateField"]`. Khi dùng `updateFieldMeta`, truyền rõ `interface` (như `"input"`, `"select"`, `"number"`, `"datetime"`), `title` và `uiSchema` nếu cần.
- **Không tạo bảng neo giả (`latticeCustom*Board`)**: Để gắn portal lên các bảng `lattice*` có sẵn, hãy dùng trực tiếp `dxos_compose_page_blocks(action="composePageBlueprint", includeTable=false, dxosBlocks=...)` hoặc `dxos_provision_role_workspace` trên bảng `lattice*` gốc; nếu gặp cùng lỗi metadata/popup 2 lần, dừng ngay, dọn mọi thứ nháp vừa tạo và báo rõ người dùng 2 phương án xử lý.
- `dxos_manage_rbac_permissions`: `operation` in `["inspectRole", "ensureCustomRole", "grantResource", "lockFields", "revokeResource"]`, `scopeMode` in `["all_in_org", "own", "own_draft"]`.
- `dxos_manage_portal_and_acl`: `operation` in `["grant", "revoke"]`, `slug`, `roleNames` (`ldx_*` only).
