# `@latticedx/plugin-dxos-ai`

Plugin `Apache-2.0` (`v0.4.2`) thuộc trụ cột **Trí tuệ Thực thi `[I]`** của nền tảng **LatticeDX Enterprise Digital OS** trên NocoBase `2.2.50` (`sdkProvidedByHost: true`).

## Năng lực chính
- **Quản trị Nhân sự AI Động (`/admin/settings/dxos-ai` · `latticeAiProfiles`):** Tạo mới, nhân bản, chỉnh sửa prompt/SOP, chọn nhà cung cấp LLM (`DeepSeek`, `OpenAI`, `Gemini`, `Anthropic`, `Ollama`, `local-9router` qua Quick-Connect 1-Click), gán quyền công cụ (`ALLOW` / `ASK` HITL / `OFF`), gắn MCP ngoài và gán nút Agent nổi `PortalAgentLauncher` theo từng Portal.
- **Bộ 7 Trợ lý Khởi tạo (Starter Blueprints) + Nhân sự AI Động không giới hạn:** `dxos-coordinator` (điều phối đa-agent), `dxos-architect` (Admin Builder khóa quyền `root`/`admin`), `dxos-ops` (Kho lạnh & Sự cố IIoT), `dxos-logistics` (Chuỗi lạnh 5 bước), `dxos-workspace` (Nội bộ, Mua sắm & P.A.R.A.), `dxos-operator` (Vận hành hiện trường), `dxos-analyst` (Phân tích dữ liệu & BI), cùng khả năng khởi tạo nhân sự AI chuyên ngành theo từng phòng ban.
- **23 Unified Server Tools có kiểm toán & Bộ nhớ bền vững:** Bao gồm 12 công cụ Admin Builder (**App Builder 2.0 `dxos_provision_role_workspace`** theo vòng đời `plan -> build -> patch -> rollback -> verify` với Visual ER & `latticeBuiltApps`, `dxos_configure_workflow`, `dxos_extend_collection_schema`, `dxos_manage_portal_and_acl`, `dxos_compose_page_blocks`, `dxos_snapshot_or_rollback_page`), 7 công cụ Vận hành (`dxos_search_enterprise_context`, `dxos_graph_impact_analysis`, `dxos_alarm_action`, `dxos_execute_record_action` hỗ trợ `create`/`update`/`submit`/`cancel`, `dxos_my_workflow_tasks`, `dxos_orchestrate_enterprise_case`, và `dxos_export_report` xuất CSV/XLSX/PDF qua `/api/dxosAi:downloadExport`), 3 công cụ Bộ nhớ dài hạn (`dxos_memory_remember`, `dxos_memory_recall`, `dxos_memory_forget` trên `latticeAiMemory`), và 1 công cụ Playbook (`dxos_get_playbook`).
- **Cổng Streamable HTTP MCP 2 chiều (27 MCP Tools) & Google/LF A2A:**
  - `POST /api/dxos-mcp`: Enterprise MCP Gateway chuẩn JSON-RPC 2.0 (tools, prompts, resource templates), xác thực Bearer & lọc tool động theo RBAC.
  - `POST /api/dxos-mcp/it-ot`: IT/OT MCP Server (`dxos-it-ot-mcp`, `useUserContext: true`, timeout 5s + fallback `degraded`) đọc FIWARE Orion-LD, lịch sử sự cố, health 6 phân hệ và đẩy cảnh báo có kiểm soát.
  - `GET /.well-known/agent-card.json` & `POST /api/dxos-a2a`: Giao thức liên tác Agent-to-Agent (`latticeA2aTasks`).
- **Kiểm soát HITL, Hạn mức, Trace Waterfall & Eval Lab:** Hàng chờ duyệt HITL (`latticeAiApprovalQueue`), Proactive Incident Triage LLM thật, hạn mức chi phí PostgreSQL (`latticeAiQuotaUsage`, `latticeAiQuotaPolicies`), kiểm toán che PII tiếng Việt (`latticeAiAuditLogs`), OTel GenAI Trace Waterfall (`latticeAiTraces`) và Eval Lab (`163/163` ca NL tiếng Việt).

## Giấy phép & Kiểm thử
- Giấy phép: `Apache-2.0` ([`LICENSE`](LICENSE)). Host NocoBase cung cấp SDK tại runtime (`sdkProvidedByHost: true`).
- Kiểm thử: `node --test plugins/nocobase/plugin-dxos-ai/tests/*.test.cjs`
- Build: `node plugins/nocobase/plugin-dxos-ai/build.mjs`
