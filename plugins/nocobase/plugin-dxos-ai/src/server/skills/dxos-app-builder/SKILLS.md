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
- **Bước 1 (Tùy chọn dry-run)**: Gọi `dxos_provision_role_workspace` với:
  - `operation: "plan_enterprise_app"` (hoặc `"build_enterprise_app"` trực tiếp khi quản trị viên yêu cầu dựng ngay).
  - Tham số: `appKey` (slug lowercase), `name` (hoặc `appName`), `prompt` (mô tả tiếng Việt tự nhiên) HOẶC `collections` + `roles` + `portals` + `dmnTables` + `flowGraphs`.
- **Tên collection tùy chỉnh**: PHẢI khớp `^latticeCustom[A-Z][A-Za-z0-9]{1,40}$`. Cấm động chạm bảng hệ thống (`users`, `roles`, `latticeConnectors`, `latticePkiKeys`, v.v.).
- **Quan hệ & Công thức**: Hỗ trợ `belongsTo`, `hasMany`, `hasOne`, `belongsToMany` (tự tạo bảng join `latticeCustom*`), `formula` (`formulaExpression`, `formulaReturnType: "float" | "integer" | "string" | "boolean"`).
- **Vá / Nâng cấp / Hoàn tác**:
  - `operation: "patch_enterprise_app"` (truyền `appKey`, `patch` hoặc `prompt`, hỗ trợ `addCollections`, `addFields`, `deprecateFields`, `addBlocks`, `removeBlocks`, `addRoles`, `addFlows`).
  - `operation: "rebuild_enterprise_app"`, `operation: "verify_app"`, `operation: "list_built_apps"`, `operation: "rollback_enterprise_app"` (`targetVersion`), `operation: "export_app_bundle"`, `operation: "teardown_built_app"`.

## 2. Dựng gói theo 1 Vai trò (Legacy / Role-to-Workspace)
- Gọi `dxos_provision_role_workspace` (bỏ qua `operation` hoặc đặt `operation: "provision_role_workspace"`) với `roleTitle` (hoặc `roleName` dạng `ldx_*`), `portalSlug`, `pageTitle`, tùy chọn `collectionName`, `lockedFields`, `creativeTheme`.

## 3. Mở rộng Schema & Phân quyền
- `dxos_extend_collection_schema`: `operation` in `["createCollection", "addFields", "inspectCollection", "updateFieldMeta", "deprecateField"]`. Khi dùng `updateFieldMeta`, truyền rõ `interface` (như `"input"`, `"select"`, `"number"`, `"datetime"`), `title` và `uiSchema` nếu cần.
- **Không tạo bảng neo giả (`latticeCustom*Board`)**: Để gắn portal lên các bảng `lattice*` có sẵn, hãy dùng trực tiếp `dxos_compose_page_blocks(action="composePageBlueprint", includeTable=false, dxosBlocks=...)` hoặc `dxos_provision_role_workspace` trên bảng `lattice*` gốc; nếu gặp cùng lỗi metadata/popup 2 lần, dừng ngay, dọn mọi thứ nháp vừa tạo và báo rõ người dùng 2 phương án xử lý.
- `dxos_manage_rbac_permissions`: `operation` in `["inspectRole", "ensureCustomRole", "grantResource", "lockFields", "revokeResource"]`, `scopeMode` in `["all_in_org", "own", "own_draft"]`.
- `dxos_manage_portal_and_acl`: `operation` in `["grant", "revoke"]`, `slug`, `roleNames` (`ldx_*` only).
