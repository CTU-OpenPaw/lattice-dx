# Kế hoạch Tổng thể Triển khai Mega-Usecase Full-Enterprise: Tập đoàn Thủy sản & Nông sản Lạnh Cửu Long (Mekong AquaAgro Group)

> **Kiến trúc triển khai song song 2 tuyến (Zero Merge Conflict):**
> - **Phần A (Duy — nhánh `feat/cuulong-part-a-schema-portals-seed`):** Schema 23 bảng `latticeCustom*` + PG FORCE RLS, 2 tổ chức, 8 phòng ban, 15 vai trò `ldx_*` + RBAC 2 bước (`lockFields` + ESS `scopeMode: own` cấm `export`), 9 Portal Cockpit (~52 trang nghiệp vụ đặc sắc), Seeder Full-Enterprise (`--scale=full` 56 tài khoản + 3 Luồng Vàng + Canary RLS), và nâng cấp UI client AI Studio tự động nạp Role & Portal sống.
> - **Phần B (Hưng — nhánh `feat/cuulong-part-b-ai-workflows-security`):** 12 Trợ lý AI 4 lớp RBAC + Quota, 6 chuỗi Tự động hóa 100% Pure-OSI (LatticeFlow v2 DAG + Cron + DMN + Approval M-of-N + Delegation + Public Forms + SLA + Orion-LD + Connector Vault), bộ kiểm thử bảo mật 6 kịch bản + Live DeepSeek smoke test. Xem đặc tả chi tiết cho Hưng tại [2026-12-05-cuulong-aquaagro-handoff-hung-part-b.md](./2026-12-05-cuulong-aquaagro-handoff-hung-part-b.md).

---

## 1. Mục tiêu Đẳng cấp Hệ điều hành Doanh nghiệp (Enterprise OS)

Triển khai 100% tái lập bằng script & blueprint (agent-reproducible, idempotent, **Pure-OSI** — không dùng workflow engine ngoài, không hardcode nghiệp vụ vào plugin server):
- **2 Chi nhánh cách ly dữ liệu PostgreSQL FORCE RLS:** `cuulong-aqua` (Thủy sản Cửu Long) & `cuulong-agro` (Nông sản Lạnh Cửu Long).
- **8 Phòng ban × 15 Vai trò `ldx_*` × 56 Tài khoản thật (`--scale=full`, mặc định; hỗ trợ `--scale=medium` 32 tài khoản):** mỗi tài khoản nhận đúng vai trò `ldx_*` làm mặc định (không bao giờ rơi về `member`), `admin@nocobase.com` giữ nguyên `root(DEFAULT)`.
- **37 Bảng liên kết Khóa ngoại chặt chẽ:** 14 bảng lõi `lattice*` + 23 bảng `latticeCustom*` tạo theo đúng thứ tự tô-pô FK qua `POST /api/dxosBuilder:createDomain` (tự động gắn PG FORCE RLS).
- **9 Cổng Portal Role-Cockpit (~52 trang đậm đặc nghiệp vụ):** trang đích của từng Portal là Cockpit đa khối (Obsidian WebGIS/Telemetry, WMS FEFO/MKT, Kanban, BI Chart, P.A.R.A. SOP Vault, AI Proposal) thay vì chỉ là danh sách bảng đơn điệu; bỏ các trang `"Form Tạo ..."` dư thừa khi `TableBlockModel` đã có nút `+ Thêm mới`; mặc định `--replace-demo-portals=true` tắt các portal demo cũ để `Portal Switcher` gọn gàng.
- **3 Luồng Vàng Truy vết Đầu–Cuối (Golden Traceable Threads):**
  1. **Luồng Xanh (Farm → Port → Cash → PKI):** `FARM-ST-01` → `HB-AQ-2026-001` → `IQF-AQ-2026-001` → `LAB-HACCP-2026-001` → `LOT-CL-AQ-001` → `EXP-CL-2026-001` → `ORD-CL-2026-001` (ePOD + Ed25519 PKI + Chatter `@mention` liên phòng ban) → `CUST-CL-2026-001` → `INV-AR-2026-001`.
  2. **Luồng Đỏ (Sự cố Kho lạnh `-18°C → -9.2°C`):** `CHILLER-CT-IQF-02` → `INC-CL-2026-001` → Cách ly `LOT-CL-AQ-HOLD-01` → `CAPA-CL-2026-001` → `WO-CL-2026-001` → `CLM-CL-2026-001` → AI HITL trích dẫn `SOP-HACCP-COLD-EXCURSION-01`.
  3. **Luồng ESS Sống động + Ủy quyền Giám đốc:** 3 kỳ lương liên tiếp (`2026-09`/`10`/`11`) của `driver1.aqua@cuulong.local`, đơn nghỉ chờ duyệt, chứng chỉ HSE `HSE-DRV01-FC-2026` hết hạn sau 18 ngày kèm chuông `[🔔]` chưa đọc, yêu cầu bảo hộ `-18°C`, bảng theo dõi cá nhân và ủy quyền đang hiệu lực từ `director.aqua` → `qa.mgr.aqua`.

---

## 2. 4 Chốt Chặn Kỹ thuật Bắt buộc (Đã kiểm chứng trực tiếp mã nguồn)

1. **Bẫy cột chủ sở hữu ESS (`ownOnlySet` & ACL `scopeMode: 'own'`):**
   Cả `isRowVisibleToActor` (`plugin-dxos-ai/src/server/ai-tools-core.js`) và `buildRbacActionsSpec` (`plugin-dxos-ai/src/server/ai-surface-creative-tools.js`) kiểm tra `requesterId`/`assigneeId`/`createdById` (KHÔNG kiểm tra `employeeId`). Do đó **cả 8 bảng ESS** bắt buộc định nghĩa `requester` (`foreignKey: 'requesterId'`) + `assignee` (`foreignKey: 'assigneeId'`), mọi bản ghi do HR tạo thay đều đóng dấu `createdById = employee.userId`, và nhân viên thường **KHÔNG** được cấp action `export` trên 8 bảng ESS.
2. **Ẩn trường Giá vốn / Biên lợi nhuận 2 bước:**
   `ldx_export_sales` trên `latticeCustomProductCatalog` (`unitCost`) và `latticeCustomExportContracts` (`unitCost`, `grossMargin`) bắt buộc cấp `readableFields` loại trừ các cột này kết hợp `lockFields` (`hideLockedFromView: true`).
3. **Ranh giới MCP IT/OT (`DISPATCH_ALLOWED_ROLES`):**
   `mcp-itot-tools.js` giới hạn `dispatch_itot_webhook_or_sync` trong `['root', 'admin', 'ldx_admin', 'ldx_manager', 'ldx_dispatcher']`; các vai trò vận hành còn lại dùng `dxos-it-ot-mcp` để đọc và ghi qua `dxos_alarm_action` / `dxos_execute_record_action` (`ASK`).
4. **Ranh giới API hệ thống:**
   - `latticeSla:savePolicy` chỉ cho phép 4 bảng lõi (`latticeRequests`, `latticeOrders`, `latticeServiceTickets`, `latticeIncidentCases`).
   - `dxosApprovals:savePolicy` biểu diễn duyệt M-of-N bằng `mode: "parallel"` + `requiredApprovals: M` và bắt buộc `allowSelfApproval: false`.
   - `dxosAutomations:publishRule` dùng đúng 24 node chuẩn (`trigger.schedule`, `logic.dmn`, ...) và edge keys `sourceHandle` / `targetHandle`.

---

## 3. Phân chia File Độc quyền Giữa 2 Tuyến (0 Xung đột)

| Tuyến | Nhánh Git | Danh sách File Độc quyền |
|---|---|---|
| **Phần A (Duy)** | `feat/cuulong-part-a-schema-portals-seed` | `scripts/fixtures/cuulong-schema-portals-blueprint.json`, `scripts/provision-cuulong-core.mjs`, `scripts/seed-cuulong-aquaagro-enterprise.mjs`, `scripts/tests/cuulong-part-a-blueprint-provision.test.mjs`, `scripts/tests/cuulong-part-a-seed.test.mjs`, `plugins/nocobase/plugin-dxos-ai/src/client/ai-studio-page.js`, `plugins/nocobase/plugin-dxos-ai/tests/ai-ui-swiss-polish.test.cjs` |
| **Phần B (Hưng)** | `feat/cuulong-part-b-ai-workflows-security` | `scripts/fixtures/cuulong-ai-workflows-blueprint.json`, `scripts/provision-cuulong-ai-workflows.mjs`, `scripts/verify-cuulong-aquaagro-security.mjs`, `scripts/tests/cuulong-part-b-ai-workflows.test.mjs` |
| **CẤM ĐỤNG (Cả 2 tuyến)** | — | `plugins/nocobase/*/src/server/*`, `package.json`, `pnpm-lock.yaml`, `docs/sbom-cyclonedx.json` |

---

## 4. Cổng Kiểm định Bắt buộc Trước Khi Hoàn tất (Definition of Done)

1. **Unit tests xanh 100% ở cả 2 tuyến:**
   - Phần A: `node --test scripts/tests/cuulong-part-a-blueprint-provision.test.mjs scripts/tests/cuulong-part-a-seed.test.mjs` + `node --test plugins/nocobase/plugin-dxos-ai/tests/*.test.cjs`.
   - Phần B: `node --test scripts/tests/cuulong-part-b-ai-workflows.test.mjs`.
2. **Tuân thủ PoF 50/50 & Clause 5.2:** `node scripts/source-headers.mjs --check`, `node scripts/generate-sbom.mjs --check`, `pnpm pof:check` đều **PASS 100%**.
3. **Chạy live & chứng minh Idempotency (2 lần liên tiếp = 0 trùng lặp, 0 lỗi):**
   - `provision-cuulong-core.mjs` → `seed-cuulong-aquaagro-enterprise.mjs --scale=full` → `provision-cuulong-ai-workflows.mjs`.
4. **Bảo mật & Trải nghiệm Live:**
   - `verify-cuulong-aquaagro-security.mjs` đạt **6/6 PASS** + Live DeepSeek smoke test PASS.
   - Duyệt trình duyệt đa vai trò (`root`, `ldx_director`, `ldx_driver`, `ldx_export_sales`, `ldx_hr`, `ldx_finance`, `ldx_auditor`) đạt **0 `Render failed` / `No permissions`**, **0 HTTP 5xx**, hiển thị sạch 9 Portal Cockpit + 3 Luồng Vàng + AI Studio động.
