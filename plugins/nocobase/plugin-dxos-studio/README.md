# `@latticedx/plugin-dxos-studio`

Trung tâm điều phối **DX-OS Admin Control Studio** (`/admin/settings/dxos-studio` — **11 Tab Studio**) và **LatticeFlow v2 Workflow Automation Studio** (`/admin/settings/workflow/automation` + alias `/admin/settings/dxos-flow-studio`) cho NocoBase `2.2.50` (`v0.4.3`, `Apache-2.0`, `sdkProvidedByHost: true`).

## Năng lực chính
- **DX-OS Control Studio (11 Tab + 6 Governance Consoles):**
  - Cài 1-nhấp 4 mẫu quy trình Poka-yoke native NocoBase (`procurement`, `logistics-5step`, `incident-uc2`, `internal-service` trên `latticeServiceTickets`) và dựng cổng đa-block an toàn không ghi đè chỉnh sửa tay (`dxosStudio:composePortals`).
  - **6 Governance Consoles:** PaaS API Keys (`ldx_pat_*`), Sổ cái Ed25519 & Merkle, Phân tầng Dữ liệu & Arrhenius MKT, Kho lạnh FEFO & ePOD, **Visual Interactive DMN (`FIRST`, `UNIQUE`, `COLLECT`, `PRIORITY`, zero-`eval`)**, và Ủy quyền Vai trò có thời hạn (`latticeDelegations`).
  - **Unified Approval Inbox** (hợp nhất quy trình, đa cấp `M-of-N`, đề xuất AI và duyệt HITL), **Public Form Builder** (`/v/form/:slug`), **Omnichannel Notify**, theo dõi trạng thái **7 Plugin Open-Core**, Outbox/DLQ Replay và **GitOps Solution Bundle v3** (`latticedx.solution-bundle/v3` export/diff/import/rollback đã làm sạch secret).
- **LatticeFlow v2 Workflow Automation Studio (100% Pure-OSI):**
  - Canvas kéo-thả trực quan trên **`@xyflow/react@12.12.1` + `@dagrejs/dagre@3.1.3` (`MIT`)**, **24 loại node thuộc 6 nhóm** (`trigger`, `control`, `data`, `logic`, `ai`, `integration`), tách bản nháp/xuất bản `Draft/Publish` (`latticeAutomationRuleVersions`), Live Canvas Step Trace, `ai.agent` ReAct nhiều lượt, Pause/Resume HITL bền vững (`loopCursor`) và đồng bộ SSE trực tiếp với **`dxos-architect`**.
  - Tích hợp **12 Ứng dụng Kết nối Pure-OSI (`dxosVault:appCatalog`)** với **OAuth2 PKCE S256 & Single-Flight Refresh** (`Gmail`, `Google Sheets`, `Google Drive`, `Zalo OA`, `Slack`, `Discord`, `Teams`, `GitHub`, `Telegram`, `SMTP`, `RustFS S3`, `Partner Webhook`) cùng **Standard Webhooks HMAC 2 chiều**.
- **Rich Schema Domain Builder & OMS/WMS Chuỗi lạnh:**
  - Tạo bảng động `latticeCustom*` (`hasOne`, `belongsToMany` + bảng nối tự gắn PostgreSQL 16 `FORCE RLS`, AST `formula`, `uiSchema['x-validation']`), tự phản chiếu `/api/dxos:openapi`, gói 1-Click (`cmms-maintenance`, `coldchain-partner-settlement`) và 1-Click Tenant Provisioning.
  - Động cơ **OMS/WMS FEFO (`FOR UPDATE`)**, phong tỏa Arrhenius MKT, ePOD kèm **QR ISO/IEC 18004 SVG** và tra cứu công khai Zero-PII `/v/track/:code` xác thực chữ ký **Ed25519**.

## Giấy phép & Kiểm thử
- Giấy phép: `Apache-2.0` ([`LICENSE`](LICENSE)). Host NocoBase cung cấp SDK tại runtime (`sdkProvidedByHost: true`).
- Kiểm thử: `node --test plugins/nocobase/plugin-dxos-studio/tests/*.test.cjs`
- Build: `node plugins/nocobase/plugin-dxos-studio/build.mjs`
