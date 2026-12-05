# Cửu Long AquaAgro Group — Mega Enterprise Operating System (A+ / 1B) Design Specification

**Date:** 2026-12-05
**Status:** APPROVED (Option A+ + Option 1B — Builder Checked & User Approved)
**Branch:** `feat/cuulong-full-enterprise-integration`
**Worktree:** `C:\Users\Truong Duy\.codex\worktrees\native-multi-portal-pof`

---

## 1. Intent & The Why

The Cửu Long AquaAgro platform already has a Grade-A multi-tenant backend (`PG FORCE RLS`, 15 RBAC roles, 23 custom tables, 12 DeepSeek AI Employees, Pure-OSI LatticeFlow v2 DAGs, DMN tables, M-of-N approvals, Ed25519 PKI ledger, and 1,449+ passing tests). However, inspecting the live application from `/admin/settings/multi-portal` revealed **four severe frontend/product gaps** that make it feel like a narrow read-only demo rather than a real Enterprise Operating System:

1. **All 52 existing pages are static read-only tables:** Every `tableBlock` has `actions: ["filter", "refresh"]` and no `recordActions` — zero `+ Thêm mới` (Create), zero `Xem chi tiết` (View Drawer), zero `Sửa` (Edit), zero `Xóa` (Delete), zero inline comments/history, and zero inline AI buttons.
2. **Fragmented navigation hides content:** Pages are split across 3–5 top-bar groups so the left sidebar displays only 1–2 items on arrival (e.g., `/p/my-hr` hides 11 pages across 5 top tabs; `/p/hr-hse` and `/p/executive` show 1 item per tab).
3. **15/52 pages have `dxosBlocks: []`:** Core pages (*Phiếu lương*, *Bảo hiểm*, *BHLĐ*, *Đào tạo HSE*, *Hợp đồng Xuất khẩu*, *Danh mục SKU*, *Cơ cấu Phòng ban*, *Chứng từ ePOD*) render as bare static tables without KPIs, Calendar, Kanban, BI Charts, Quick Actions, or Record Workbenches.
4. **Narrow corporate scope & cluttered Multi-Portal settings:** Missing core cross-company enterprise functions every real conglomerate runs daily (IT Helpdesk & Asset Issuance, Office Admin / Room & Car Booking, Internal Announcements, Domestic B2B CRM Pipeline, Legal Contract & License Registry, Recruitment & Onboarding, Department Budgets, Corporate Projects & OKRs), and `/admin/settings/multi-portal` mixes 18 portals including a still-enabled legacy `partner-claims` portal.

**Core Architectural Principle (Approved Option A+ + Option 1B):**
- **ZERO core architecture or infrastructure changes** (Docker, PostgreSQL RLS engine, NocoBase core, Pure-OSI runtime, LatticeFlow v2, DMN, Approval Engine, PKI Ledger, AI Gateway/MCP/A2A remain untouched).
- All 11 new collections, 3 new roles, 12 active portals, ~175+ multi-tab interactive pages, 3 new AI Employees, 3 new workflows, 3 new approval policies, 1 new public form, and all seed data are built **100% through LatticeDX's own Builder & Platform APIs**.
- **Targeted Security Guard Parity & Safe Relational UX (Option 1B — User Approved):** Surgical, fully unit-tested updates in 3 existing guard files (`native-scope.js`, `ai-datasource-guard.js`, `governed-export.js`) + ~20-line active-portal filter toggle in `native-portal-settings.js` so that:
  1. Single-hop same-org `belongsTo` relation reads (`appends[]`) and relation picker writes (`{ id }` normalized to verified same-org `*Id` FK) work safely for all `ldx_*` roles across both core `lattice*` and custom `latticeCustom*` tables with **0 HTTP 403s** and **zero cross-tenant leaks**.
  2. All 11 new collections enjoy the exact same **Grade-A defense-in-depth** (`requesterId` anti-spoofing, ESS `own` isolation on `ItAssets`, `salaryBandVnd` redaction in AI datasource queries & governed exports) as the original 23 collections.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Full-Scale Conglomerate Breadth:** Expand from 9 → **12 Active Enterprise Portals**, 23 → **34 custom PG FORCE RLS collections** (+ 12 core `lattice*` tables = 46 domain tables), 15 → **18 `ldx_*` roles**, 56 → **63 seeded `@cuulong.local` accounts**, 12 → **15 DeepSeek AI Employees**, 12 → **15 Pure-OSI LatticeFlow v2 DAGs**, 8 → **11 Approval Policies**, 2 → **3 Public Forms**.
- **Rich Role Workspaces via Shared Enterprise Commons:** Every portal combines **deep vertical domain pages** (6–10 pages) with **Shared Enterprise Commons** (4–6 live shared pages backed by the exact same RLS/RBAC tables — Announcements, Room/Car/Meal Booking Calendar, Company Directory, IT/Admin Service Tickets, Cross-Department Project Tasks, Company Compliance Certifications, P.A.R.A. SOP Vault). Every portal delivers **13–18 rich pages** (**~175+ total pages across 12 portals**) with genuine cross-portal live data interactivity.
- **Zero Static Read-Only Dead Screens:** Every operational page has RBAC-aware native NocoBase interactive actions (`addNew`, `filter`, `refresh`, `view` drawer, `edit`, `delete`, inline `aiEmployee` button), `Calendar`/`Kanban` tabs where natural (`enableTabs: true`), collapsible `filterForm` where helpful, and **0 pages with `dxosBlocks: []`**.
- **Immediately Dense Left Sidebar:** Every portal uses **3 logical top-bar tabs** where Tab 1 immediately displays **6–10 core operational pages** in the left sidebar (never 1–2 items), Tab 2 holds **3–5 specialist/planning pages**, and Tab 3 holds **4–6 Shared Enterprise Commons pages**.
- **Zero-403-by-Construction Portal/RBAC Alignment:** Every page in every portal MUST only reference collections that **every role in `portal.roles`** has `view` permission on, enforced by an automated unit test invariant!
- **Full Preservation of Existing Work:** Preserve all 30 modified + 2 new Grade-A security fix files already in the worktree, all 3 Golden Traceable Threads, all existing `ROLE_PORTAL_MAP` memberships (including `ldx_auditor` audit access across all portals), `ldx_director`/`ldx_auditor` strict 100% read-only guarantees, `ldx_driver` exclusion from `latticeIncidentCases`, Pure-OSI compliance, zero banned strings, Apache-2.0 headers, SBOM, and PoF 50/50.

### Non-Goals
- No changes to core NocoBase engine, Docker topology, PostgreSQL RLS architecture, Pure-OSI engine, LatticeFlow runtime, or authentication infrastructure.
- No deletion of legacy disabled demo portal records from DB (they remain disabled and non-destructive).
- No modification to `E:\pmnm2026`.
- No real external email sending or credential printing.

### Anti-Goals
- Any active portal landing with < 6 items in the left sidebar or any page displaying `dxosBlocks: []`.
- Disconnected duplicate tables for shared features (all Shared Commons pages MUST bind to the single live RLS tables).
- Any HTTP 400/403 error when a legitimate authorized role opens any page, table, popup, Calendar, Kanban, or DX-OS block in their assigned portals.
- Unmaintainable hand-edited 15,000-line JSON (blueprint MUST be generated deterministically by modular Node builders with `--check` test enforcement).

---

## 3. Approaches Considered

| Approach | Summary | Tradeoffs | Verdict |
|---|---|---|---|
| **Option A+ + Option 1B (Selected)** | **12 Active Enterprise Portals + Shared Enterprise Commons (~175+ pages, 34 custom RLS tables, 18 exact roles, 15 AI Agents)** built 100% via Builder APIs + targeted same-org `belongsTo` & guard parity updates in 3 server guard files + Multi-Portal active filter | Largest scope (~2–4h with teamwork parallel agents) + plugin rebuild for 3 guard files; delivers true conglomerate depth, real relational forms (`0` 403s), and uniform Grade-A security across all 34 tables | **Selected & Approved by user** |
| **Option A+ + Option 1A** | Same 12 portals but zero edits to server guard files (strip all `belongsTo` pickers/columns from UI, reduced defense-in-depth on 11 new tables) | Zero server plugin edits, but degraded relational UX and weaker AI/ESS guard coverage on new tables | Rejected by user in favor of 1B |
| **Option B (Compact)** | 10 Portals merging Admin/IT/Legal into one `/p/corporate-ops` hub | Faster, fewer tables, but too narrow for user's full-enterprise vision | Rejected by user |

---

## 4. Data Model Expansion (Pure Builder — `dxosBuilder:createDomain` + PG FORCE RLS)

All **23 existing `latticeCustom*` tables** and **12 core `lattice*` tables** remain intact with zero breaking changes. We add **11 new PG FORCE RLS custom collections** (total **34 custom + 12 core = 46 domain tables**, all with `organizationId` RLS, `belongsTo` relations attached post-domain via `collections/{col}/fields:create`, Vietnamese titles & select option colors):

| # | Collection Name | Vietnamese Title | Key Business Fields (Scalar + Post-Domain `belongsTo`) | Access & Scope |
|---|---|---|---|---|
| 24 | `latticeCustomAnnouncements` | Bản tin & Thông báo Tập đoàn | `code`, `title`, `category` (`company_news`/`hr_policy`/`hse_alert`/`it_notice`/`event`), `priority` (`normal`/`important`/`urgent`), `status` (`draft`/`published`/`archived`), `pinned` (boolean), `publishAt` (`datetime`), `expiresAt` (`datetime`), `summary`, `content` (`text`), `department` (`belongsTo: latticeDepartments`), `requester` (`belongsTo: latticeEmployees`) | All 18 roles `view` (`all_in_org`); write: `ldx_admin`, `ldx_it_admin`, `ldx_hr`, `ldx_pmo_lead` |
| 25 | `latticeCustomResourceBookings` | Đặt Phòng họp, Xe công tác & Suất ăn | `code`, `title`, `resourceType` (`meeting_room`/`company_car`/`canteen_meal`/`guest_pass`), `resourceName`, `startAt` (`datetime`), `endAt` (`datetime`), `attendeesCount` (`integer`), `locationNote`, `purpose` (`text`), `status` (`draft`/`submitted`/`approved`/`completed`/`cancelled`), `requester` (`belongsTo: latticeEmployees`), `assignee` (`belongsTo: latticeEmployees`), `department` (`belongsTo: latticeDepartments`) | All 18 roles `view` (`all_in_org` for live Calendar conflict visibility); non-readonly roles `create` + `update` (`own`); `ldx_it_admin`/`ldx_admin` full `all_in_org` CRUD |
| 26 | `latticeCustomItAssets` | Tài sản CNTT, Thiết bị & BHLĐ Cấp phát | `code`, `assetName`, `category` (`laptop`/`barcode_scanner`/`radio_coldroom`/`software_license`/`ppe_cold_kit`/`vehicle_gps`), `serialNo`, `modelSpec`, `status` (`in_stock`/`assigned`/`maintenance`/`retired`), `assignedAt` (`datetime`), `warrantyEndDate` (`datetime`), `purchaseCostVnd` (`double`), `conditionNote`, `requester` (`belongsTo: latticeEmployees` — current holder), `assignee` (`belongsTo: latticeEmployees` — IT custodian), `department` (`belongsTo: latticeDepartments`) | General/ESS roles `view` (`scopeMode: 'own'` — only assets issued to them); `ldx_it_admin`, `ldx_hr`, `ldx_finance`, `ldx_director`, `ldx_auditor`, `ldx_admin` `view` (`all_in_org`); `ldx_it_admin`/`ldx_admin` full CRUD |
| 27 | `latticeCustomCrmLeads` | Phễu Khách hàng & Cơ hội Bán hàng CRM | `code`, `leadName`, `companyName`, `contactName`, `contactPhone`, `channel` (`domestic_supermarket`/`distributor`/`horeca`/`export_eu`/`export_jp`/`export_us`), `productInterest`, `stage` (`lead`/`qualified`/`proposal`/`negotiation`/`won`/`lost`), `estimatedValueVnd` (`double`), `probabilityPct` (`integer`), `expectedCloseDate` (`datetime`), `nextAction`, `assignee` (`belongsTo: latticeEmployees`), `requester` (`belongsTo: latticeEmployees`), `department` (`belongsTo: latticeDepartments`) | `ldx_export_sales`, `ldx_finance`, `ldx_dispatcher` (view), `ldx_director`, `ldx_auditor`, `ldx_admin`; write: `ldx_export_sales`, `ldx_admin` |
| 28 | `latticeCustomSalesQuotes` | Báo giá & Đơn đặt hàng B2B | `code`, `quoteTitle`, `buyerName`, `channel` (`domestic_b2b`/`export_fob`/`export_cif`), `currency` (`VND`/`USD`/`EUR`/`JPY`), `totalAmount` (`double`), `totalAmountVnd` (`double`), `validUntil` (`datetime`), `paymentTerms`, `deliveryWindow`, `status` (`draft`/`submitted`/`approved`/`sent`/`accepted`/`rejected`), `notes` (`text`), `lead` (`belongsTo: latticeCustomCrmLeads`), `buyer` (`belongsTo: latticeCustomBuyers`), `requester` (`belongsTo: latticeEmployees`), `assignee` (`belongsTo: latticeEmployees`) | `ldx_export_sales`, `ldx_finance`, `ldx_dispatcher` (view), `ldx_director`, `ldx_auditor`, `ldx_admin`; write: `ldx_export_sales`, `ldx_finance` (update), `ldx_admin` |
| 29 | `latticeCustomCorporateContracts` | Sổ cái Hợp đồng Toàn Tập đoàn | `code`, `contractTitle`, `contractType` (`labor`/`supplier_htx`/`export_sales`/`cold_lease`/`it_service`/`logistics_3pl`), `counterparty`, `contractValueVnd` (`double`), `startDate` (`datetime`), `endDate` (`datetime`), `renewalAlertDays` (`integer`), `riskLevel` (`low`/`medium`/`high`/`critical`), `status` (`draft`/`legal_review`/`active`/`expiring_soon`/`expired`/`terminated`), `keyTerms` (`text`), `department` (`belongsTo: latticeDepartments`), `requester` (`belongsTo: latticeEmployees`), `assignee` (`belongsTo: latticeEmployees`) | `ldx_legal_counsel`, `ldx_finance`, `ldx_export_sales`, `ldx_sourcing`, `ldx_hr`, `ldx_it_admin`, `ldx_qa_manager`, `ldx_director`, `ldx_auditor`, `ldx_admin`; write: `ldx_legal_counsel`, `ldx_admin` (+ draft create for `ldx_sourcing`/`ldx_export_sales`/`ldx_it_admin`/`ldx_hr`) |
| 30 | `latticeCustomComplianceLicenses` | Giấy phép, Chứng nhận & Tuân thủ Pháp lý | `code`, `licenseName`, `standardType` (`ASC`/`BAP`/`GlobalGAP`/`HACCP`/`ISO22000`/`PCCC`/`EIA_Env`/`FarmCode`/`FoodSafety`), `certificateNo`, `issuingAuthority`, `issueDate` (`datetime`), `expiryDate` (`datetime`), `auditScore` (`double`), `status` (`valid`/`expiring_soon`/`audit_pending`/`suspended`), `nextAuditNote` (`text`), `department` (`belongsTo: latticeDepartments`), `location` (`belongsTo: latticeLocations`), `assignee` (`belongsTo: latticeEmployees`) | All 18 roles `view` (`all_in_org` — public corporate certifications); write: `ldx_legal_counsel`, `ldx_qa_manager`, `ldx_admin` |
| 31 | `latticeCustomRecruitmentOpenings` | Tuyển dụng, Ứng viên & Onboarding | `code`, `positionTitle`, `workSite`, `employmentType` (`full_time`/`shift_worker`/`seasonal`/`intern`), `hiringStage` (`open`/`screening`/`interview`/`offer`/`onboarding`/`closed`), `headcount` (`integer`), `filledCount` (`integer`), `candidateName`, `candidatePhone`, `salaryBandVnd` (`double`), `targetStartDate` (`datetime`), `notes` (`text`), `department` (`belongsTo: latticeDepartments`), `requester` (`belongsTo: latticeEmployees`), `assignee` (`belongsTo: latticeEmployees`) | `ldx_hr`, `ldx_finance`, `ldx_director`, `ldx_auditor`, `ldx_admin` (full view); write: `ldx_hr`, `ldx_admin`. **`salaryBandVnd` strictly hidden/locked (`hideLockedFromView: true` + AI/Export redacted)** for any role outside `['ldx_hr', 'ldx_finance', 'ldx_director', 'ldx_auditor', 'ldx_admin']`! |
| 32 | `latticeCustomDepartmentBudgets` | Ngân sách Phòng ban & Kế hoạch Chi tiêu | `code`, `budgetTitle`, `fiscalPeriod` (`2026-Q3`/`2026-Q4`/`2026-FY`), `costCategory` (`payroll`/`raw_material`/`cold_energy`/`maintenance`/`it_ops`/`marketing`/`admin`/`capex`), `plannedVnd` (`double`), `committedVnd` (`double`), `actualVnd` (`double`), `variancePct` (`double`), `status` (`draft`/`submitted`/`approved`/`over_budget`/`closed`), `justification` (`text`), `department` (`belongsTo: latticeDepartments`), `requester` (`belongsTo: latticeEmployees`), `assignee` (`belongsTo: latticeEmployees`) | Manager/Finance/PMO/Exec/Audit roles `view` (`all_in_org`); `ldx_finance`, `ldx_admin` full CRUD; department leads (`ldx_sourcing`, `ldx_plant_ops`, `ldx_hr`, `ldx_it_admin`, `ldx_pmo_lead`, `ldx_export_sales`, `ldx_qa_manager`) `create` + `update` (`own_draft`) |
| 33 | `latticeCustomProjects` | Danh mục Dự án & Sáng kiến Tập đoàn (PMO) | `code`, `projectName`, `projectType` (`capex_factory`/`digital_dx`/`export_market`/`esg_green`/`haccp_cert`/`hr_culture`), `priority` (`low`/`medium`/`high`/`critical`), `status` (`planning`/`in_progress`/`at_risk`/`completed`/`on_hold`), `startDate` (`datetime`), `targetEndDate` (`datetime`), `progressPct` (`integer`), `budgetVnd` (`double`), `okrObjective`, `summary` (`text`), `department` (`belongsTo: latticeDepartments`), `requester` (`belongsTo: latticeEmployees`), `assignee` (`belongsTo: latticeEmployees`) | All 18 roles `view` (`all_in_org`); write: `ldx_pmo_lead`, `ldx_admin`, and department leads (`create` + `update` `own`) |
| 34 | `latticeCustomProjectTasks` | Công việc Dự án, Cột mốc & OKR Liên phòng ban | `code`, `taskTitle`, `taskType` (`milestone`/`task`/`okr_kr`/`meeting_action`), `priority` (`low`/`medium`/`high`/`urgent`), `status` (`backlog`/`todo`/`in_progress`/`review`/`done`/`blocked`), `startDate` (`datetime`), `dueDate` (`datetime`), `progressPct` (`integer`), `notes` (`text`), `project` (`belongsTo: latticeCustomProjects`), `department` (`belongsTo: latticeDepartments`), `requester` (`belongsTo: latticeEmployees`), `assignee` (`belongsTo: latticeEmployees`) | All 18 roles `view` (`all_in_org`); non-readonly roles `create` + `update` (`own`); `ldx_pmo_lead`, `ldx_admin` full `all_in_org` CRUD |

**Field & Relation Conventions:**
- Every employee relation uses canonical `requester` (`requesterId`) / `assignee` (`assigneeId`) so NocoBase `scopeMode: 'own'` and `native-scope.js` anti-spoofing work uniformly.
- Every `Calendar` date field (`startAt`/`endAt`, `startDate`/`dueDate`, `expiryDate`, `endDate`) is `datetime` with `interface: 'datetime'`.
- Every `Kanban` group field (`status`, `stage`, `hiringStage`) is `string` with `interface: 'select'` and full colored `enum` array.

---

## 5. Exact 18 `ldx_*` Roles, 63 `@cuulong.local` Accounts & RBAC Matrix

### 15 Existing Roles (Exact Canonical Names — ZERO Renaming)
`ldx_farm_supervisor`, `ldx_sourcing`, `ldx_plant_ops`, `ldx_ot_engineer`, `ldx_qa_inspector`, `ldx_qa_manager`, `ldx_warehouse`, `ldx_dispatcher`, `ldx_driver`, `ldx_export_sales`, `ldx_hr`, `ldx_finance`, `ldx_auditor`, `ldx_director`, `ldx_admin`.

### +3 New Enterprise Specialist Roles (Total = 18 Roles)
1. `ldx_it_admin` — *Lattice — Quản trị Hành chính & CNTT*
   - Seeded accounts (`@cuulong.local`, password `CuuLong@2026!`):
     - `it.aqua@cuulong.local` (`cuulong-aqua`)
     - `office.aqua@cuulong.local` (`cuulong-aqua`)
     - `it.agro@cuulong.local` (`cuulong-agro`)
2. `ldx_legal_counsel` — *Lattice — Chuyên viên Pháp chế & Tuân thủ*
   - Seeded accounts (`@cuulong.local`, password `CuuLong@2026!`):
     - `legal.aqua@cuulong.local` (`cuulong-aqua`)
     - `legal.agro@cuulong.local` (`cuulong-agro`)
3. `ldx_pmo_lead` — *Lattice — Quản trị Dự án & OKR (PMO)*
   - Seeded accounts (`@cuulong.local`, password `CuuLong@2026!`):
     - `pmo.aqua@cuulong.local` (`cuulong-aqua`)
     - `pmo.agro@cuulong.local` (`cuulong-agro`)

*(Total seeded accounts: 56 existing + 7 new = **63 `@cuulong.local` accounts**; `admin@nocobase.com` untouched as `root(DEFAULT)`.)*

### Strict Security & RBAC Invariants (100% Preserved + Extended)
1. **`ldx_director` & `ldx_auditor`:** Strictly **100% READ-ONLY** (`view`, plus `export` where authorized) across ALL 46 collections — NEVER granted `create`, `update`, or `destroy`. (`ldx_director` continues serving as Approval Engine Stage-2 decider, matching existing `cuulong_appr_partner_claim_mofn`.)
2. **`ldx_driver` Isolation:** Preserves hard exclusion from `latticeIncidentCases` (verified by `verify-cuulong-aquaagro-security.mjs`).
3. **ESS Own-Scope Isolation:** `latticeCustomPayslips`, `latticeCustomInsuranceBenefits`, and `latticeCustomItAssets` are strictly `scopeMode: 'own'` for non-privileged roles (only `ldx_hr`, `ldx_finance`, `ldx_director`, `ldx_auditor`, `ldx_admin` see org-wide payroll/insurance; only `ldx_it_admin`, `ldx_hr`, `ldx_finance`, `ldx_director`, `ldx_auditor`, `ldx_admin` see org-wide IT assets).
4. **Sensitive Field Redaction:** `unitCost` & `grossMargin` on `latticeCustomProductCatalog` remain hidden/locked for non-finance/non-exec/non-admin roles; `salaryBandVnd` on `latticeCustomRecruitmentOpenings` is strictly hidden/locked for non-HR/non-Finance/non-Exec/non-Audit/non-Admin roles (enforced in REST ACL, AI datasource guard, AND governed export!).
5. **Safe Company Directory:** All 18 roles receive `view` (`all_in_org`) on `latticeDepartments` and non-sensitive directory fields of `latticeEmployees` (`code`, `name`, `email`, `department`, `active` — zero salary/PII fields).
6. **Zero-403-by-Construction Rule:** Every `(portal, role in portal.roles, page in portal.pages)` tuple MUST pass an automated unit test verifying `role` has `view` access to `page.tableBlock.collection` AND every collection queried by `page.dxosBlocks`!

---

## 6. Option 1B — Targeted Server Security Guard Parity & Multi-Portal UI Filter

*(Zero core architecture or infrastructure changes — only surgical, unit-tested parity updates in 3 existing guard files + 1 tiny filter UI)*

1. **`plugins/nocobase/plugin-lattice-foundation/src/server/native-scope.js`:**
   - **Safe Same-Org Single-Hop `belongsTo` Reads (`appends[]`):** For non-root `ldx_*` roles, allow single-hop `belongsTo` relation names in `appends[]` ONLY when the relation exists on the collection schema as `belongsTo` (no dot-notation multi-hop traversal like `department.parent`, no `hasMany`/`belongsToMany` expansion, and no disallowed target collections without `view` ACL), and ensure the included relation enforces `organizationId` isolation via PG FORCE RLS + explicit org check. Continue throwing `403 NATIVE_RELATION_EXPANSION_UNSUPPORTED` on multi-hop, non-`belongsTo`, or unauthorized relation expansion.
   - **Safe Same-Org `belongsTo` Writes (`create`/`update`):** When a payload field matches a single-hop `belongsTo` relation on the target collection and has value `{ id: <fk> }` (or `null` when clearing), extract the scalar foreign key into `<foreignKey>` (e.g., `departmentId`), verify via DB lookup that the referenced record exists in the **caller's own `organizationId`** (working for BOTH core `lattice*` AND dynamic `latticeCustom*` collections!), reject cross-org or missing FKs with `403`, and delete the raw object property before passing to NocoBase. Continue rejecting arbitrary object fields / protected fields with `403 NATIVE_PROTECTED_FIELD`.
   - **New Collections Guard Parity:**
     - Add `latticeCustomItAssets` to strict ESS own-scoped read/write protection (with `ldx_it_admin`, `ldx_hr`, `ldx_finance`, `ldx_director`, `ldx_auditor`, `ldx_admin` org-wide read; `ldx_it_admin`, `ldx_admin` org-wide write).
     - Add `latticeCustomResourceBookings` and `latticeCustomProjectTasks` to `requesterId` anti-spoofing on write (`create`/`update` forces `requesterId` to caller's employee ID for non-privileged roles; org-wide write allowed for `ldx_it_admin`/`ldx_admin` on bookings and `ldx_pmo_lead`/`ldx_admin` on project tasks).
   - Update & add comprehensive unit tests in `native-scope.test.cjs` proving: same-org `belongsTo` appends/pickers SUCCEED, cross-org `belongsTo` FK injection & multi-hop `appends` STILL THROW `403`, and `requesterId` anti-spoofing holds on all new collections.

2. **`plugins/nocobase/plugin-dxos-ai/src/server/ai-datasource-guard.js`:**
   - Add `salaryBandVnd` to `SENSITIVE_DATA_QUERY_FIELD_RE` / HR-restricted field list (only `ldx_hr`, `ldx_finance`, `ldx_director`, `ldx_auditor`, `ldx_admin`, `root` may read/filter `salaryBandVnd`).
   - Add `latticeCustomItAssets` to ESS own-scoped read enforcement in `AIContextDatasourceManager` (with `ldx_it_admin` allowed org-wide read on `latticeCustomItAssets`, `latticeCustomResourceBookings`, `latticeServiceTickets`, NOT on `Payslips`/`InsuranceBenefits`).
   - Add unit tests in `ai-datasource-guard.test.cjs`.

3. **`plugins/nocobase/plugin-dxos-blocks/src/server/governed-export.js`:**
   - Mirror `latticeCustomItAssets` ESS own-scope enforcement and `salaryBandVnd` field stripping for unauthorized roles.
   - Add unit tests in `governed-export.test.cjs`.

4. **`plugins/nocobase/plugin-lattice-foundation/src/client/native-portal-settings.js`:**
   - Add a clean ~20-line segmented filter (`Đang hoạt động` default / `Tất cả`) in Multi-Portal Settings so `/admin/settings/multi-portal` opens directly onto the 12 active Cửu Long Enterprise Portals while keeping legacy disabled portals non-destructively accessible under `Tất cả`.

---

## 7. The 12 Active Enterprise Portals & Shared Enterprise Commons (~175+ Pages)

**Critical Preservation Rule:** All existing cross-portal memberships from `ROLE_PORTAL_MAP` (`ldx_auditor` across all portals, `ldx_warehouse` on `production`/`qa-haccp`, `ldx_ot_engineer` on `coldchain`, `ldx_dispatcher` on `export-sales`, `ldx_finance` on `sourcing`) are **100% preserved**!

Every portal has **3 clean top-bar tabs** (`group`s):
- **Tab 1 (Landing — Default Open):** **6–10 core operational pages** immediately visible in the left sidebar.
- **Tab 2 (Specialist / Planning / Governance):** **3–5 specialist pages** strictly readable by ALL roles authorized on that portal.
- **Tab 3 (`Tiện ích & Không gian Chung` — Shared Enterprise Commons):** **4–6 shared live company pages** backed by the exact same RLS collections!

| # | Portal Slug & Title | Authorized Roles (Exact Existing + New) | Tab 1 (Core Left Sidebar) | Tab 2 (Specialist / Planning) | Tab 3 (Shared Enterprise Commons) | Total |
|---|---|---|---|---|---|---|
| 1 | `/p/my-hr` **Không gian Nhân viên & Tự phục vụ (ESS)** *(Default)* | All 18 `ldx_*` roles | Cockpit Tự phục vụ · Bản tin Tập đoàn · Chấm công & Lịch ca (`Calendar`) · Đơn Nghỉ phép & OT · Phiếu lương 3 tháng · Bảo hiểm BHXH & Phụ cấp `-18°C` · Đề nghị Hoàn ứng · Đặt Phòng họp/Xe/Cơm ca (`Calendar`) · Tài sản & BHLĐ của tôi · Hỗ trợ Đời sống & KTX *(10)* | Bảng KPI & OKR Cá nhân · Công việc & Dự án của tôi (`Kanban`) · Đào tạo HSE & Chứng chỉ · Sổ tay Quy trình P.A.R.A. *(4)* | Phiếu Hỗ trợ IT & Hành chính (`Kanban`) · Danh bạ Nhân sự Tập đoàn · Cơ cấu Phòng ban · Chứng nhận & Quy định Công ty *(4)* | **18** |
| 2 | `/p/sourcing` **Vùng nuôi, Nông trại & Thu mua** | `ldx_farm_supervisor`, `ldx_sourcing`, `ldx_qa_manager`, `ldx_finance`, `ldx_director`, `ldx_auditor`, `ldx_admin` | Điều hành Vùng nuôi & Thu mua · Hồ sơ Vùng nuôi & Vùng trồng · Lô Thu hoạch Nguyên liệu · Yêu cầu Thu mua (`Kanban`) · Quyết toán Nông dân & HTX · Nhà cung cấp & HTX · Chứng nhận Vùng nuôi (ASC/GlobalGAP) *(7)* | Hợp đồng Thu mua HTX · Ngân sách Thu mua · Dự án Vùng nguyên liệu (`Kanban`) · Kiểm nghiệm Nguyên liệu đầu vào *(4)* | Bản tin Tập đoàn · Đặt Xe/Phòng họp (`Calendar`) · Phiếu Hỗ trợ IT/HC · Danh bạ Nhân sự · Kho SOP P.A.R.A. *(5)* | **16** |
| 3 | `/p/production` **Nhà máy Chế biến, CMMS & OT** | `ldx_plant_ops`, `ldx_ot_engineer`, `ldx_warehouse`, `ldx_qa_manager`, `ldx_director`, `ldx_auditor`, `ldx_admin` | Buồng Điều hành Nhà máy & OT · Lệnh Sản xuất & Cấp đông IQF (`Kanban`) · Lệnh Bảo trì CMMS (`Kanban`+`Calendar`) · Nhật ký Điện lạnh & Áp suất NH3 · Sổ cái Thiết bị & Dây chuyền · Hàng đợi Sự cố IoT & Cảnh báo OT · Lịch phân ca & Chấm công (`Calendar`) *(7)* | Lô Kho lạnh Thành phẩm · Sai lệch QA Dây chuyền · Dự án Cải tiến Nhà máy (`Kanban`) · Chứng nhận Nhà máy & PCCC *(4)* | Bản tin Tập đoàn · Đặt Phòng/Xe/Cơm ca (`Calendar`) · Phiếu Hỗ trợ IT/HC · Danh bạ Nhân sự · Kho SOP Vận hành *(5)* | **16** |
| 4 | `/p/qa-haccp` **Quản lý Chất lượng QA, Lab & HACCP** | `ldx_qa_inspector`, `ldx_qa_manager`, `ldx_warehouse`, `ldx_director`, `ldx_auditor`, `ldx_admin` | Trung tâm QA/HACCP & Bằng chứng AI · Phiếu Kiểm nghiệm Lab & COA · Sai lệch HACCP & CAPA (`Kanban`) · Lô Kho lạnh & Kiểm soát MKT · Luật Cảnh báo Cảm biến NGSI-LD · Giấy phép & Chứng nhận HACCP/ISO/ASC · Kho SOP HACCP & Truy xuất *(7)* | Lô Thu hoạch chờ kiểm mẫu · Lệnh Sản xuất kiểm soát CCP · Công việc Dự án QA (`Kanban`) · Đào tạo An toàn Thực phẩm *(4)* | Bản tin Tập đoàn · Đặt Phòng/Xe (`Calendar`) · Phiếu Hỗ trợ IT/HC · Danh bạ Nhân sự *(4)* | **15** |
| 5 | `/p/coldchain` **Kho lạnh WMS, Chuỗi lạnh & Vận tải** | `ldx_warehouse`, `ldx_dispatcher`, `ldx_driver`, `ldx_ot_engineer`, `ldx_director`, `ldx_auditor`, `ldx_admin` | Điều hành Chuỗi lạnh 5 bước (WebGIS + WMS) · Lô Tồn kho Lạnh & Xuất FEFO · Đơn Vận tải Container (`Kanban`+`Calendar`) · Chi tiết Dòng hàng Xuất kho · Chứng từ ePOD & Chữ ký Ed25519 · Mạng lưới Kho lạnh & Cảng Xuất *(6)* | Dự án Tối ưu Chuỗi lạnh (`Kanban`) · Công việc Giao vận Liên phòng ban (`Calendar`) · Chứng nhận Chuỗi lạnh & ATVS · Tài sản & Thiết bị Cấp phát của tôi *(4)* | Bản tin Tập đoàn · Đặt Xe/Phòng họp (`Calendar`) · Phiếu Hỗ trợ IT/HC · Danh bạ Nhân sự · Kho SOP Chuỗi lạnh *(5)* | **15** |
| 6 | `/p/export-sales` **Thương mại, CRM Đa kênh & Xuất khẩu** | `ldx_export_sales`, `ldx_dispatcher`, `ldx_finance`, `ldx_director`, `ldx_auditor`, `ldx_admin` | Điều hành Thương mại & Xuất khẩu · **Phễu Cơ hội Bán hàng CRM (`Kanban`)** · **Báo giá & Đơn đặt hàng B2B** · Hợp đồng Xuất khẩu Quốc tế · Khách hàng Nhập khẩu Quốc tế · Danh mục SKU & Giá xuất khẩu · Chứng từ Hải quan, C/O & Kiểm dịch *(7)* | Đối soát & Bồi thường Đối tác SLA · Tiến độ Đơn Vận tải Container · Dự án Phát triển Thị trường (`Kanban`) · Chứng nhận Xuất khẩu (ASC/HACCP) *(4)* | Bản tin Tập đoàn · Đặt Phòng họp/Xe Tiếp khách (`Calendar`) · Phiếu Hỗ trợ IT/HC · Danh bạ Nhân sự · Kho SOP Thương mại *(5)* | **16** |
| 7 | `/p/hr-hse` **Quản trị Nhân sự, Tuyển dụng, Lương & HSE** | `ldx_hr`, `ldx_director`, `ldx_auditor`, `ldx_admin` | Điều hành Nhân sự, Lương & HSE · Hồ sơ Nhân viên Tập đoàn · Cơ cấu Phòng ban & Đơn vị · **Tuyển dụng & Onboarding (`Kanban`)** · Quản lý Bảng lương Toàn công ty · Bảo hiểm BHXH & Phụ cấp `-18°C` · Điều độ Ca lạnh & Chấm công (`Calendar`) · Duyệt Nghỉ phép & Công tác *(8)* | Đào tạo HSE & Chứng chỉ Nghề (`Calendar`) · Hỗ trợ Đời sống & Cấp phát BHLĐ · Sổ cái Hợp đồng Lao động · Ngân sách Quỹ lương & Đào tạo *(4)* | Bản tin & Thông báo Nhân sự · Đặt Phòng họp Phỏng vấn (`Calendar`) · Phiếu Dịch vụ Nhân sự · Kho Quy chế P.A.R.A. *(4)* | **16** |
| 8 | `/p/finance` **Tài chính, Kế toán, Ngân sách & Công nợ** | `ldx_finance`, `ldx_director`, `ldx_auditor`, `ldx_admin` | Trung tâm Tài chính & Công nợ · Hóa đơn Xuất khẩu & AR/AP · Phê duyệt Quyết toán Nông dân · **Ngân sách Phòng ban & Dòng tiền** · Duyệt Thanh toán & Hoàn ứng Nhân viên · Đối soát & Bồi thường Đối tác SLA · Phân tích Giá vốn & Biên LN SKU *(7)* | Tổng hợp Quỹ lương & BHXH · Sổ cái Hợp đồng Tài chính · Báo giá & Doanh số B2B · Yêu cầu Mua sắm chờ duyệt chi *(4)* | Bản tin Tập đoàn · Đặt Phòng họp (`Calendar`) · Công việc Tài chính (`Kanban`) · Phiếu Hỗ trợ IT/HC · Danh bạ & Quy chế Tài chính *(5)* | **16** |
| 9 | `/p/admin-it` **Hành chính Văn phòng & IT Helpdesk** *(NEW)* | `ldx_it_admin`, `ldx_hr`, `ldx_director`, `ldx_auditor`, `ldx_admin` | Buồng Điều hành Hành chính & CNTT · **IT Helpdesk & Sự cố CNTT (`Kanban`)** · **Sổ cái Tài sản CNTT & Thiết bị Cấp phát** · **Lịch Phòng họp, Xe công tác & Suất ăn (`Calendar`)** · **Quản trị Bản tin & Công văn Nội bộ** · Danh bạ Nhân sự & Sơ đồ Phòng ban · Hạ tầng Địa điểm & Văn phòng *(7)* | Ngân sách CNTT & Hành chính · Sổ cái Hợp đồng Dịch vụ IT & Văn phòng · Dự án Chuyển đổi số & Hạ tầng (`Kanban`) · Chứng nhận PCCC & Văn phòng *(4)* | Công việc Hành chính CNTT (`Kanban`) · Kho SOP & Hướng dẫn CNTT (P.A.R.A.) · Tổng hợp Phản hồi Dịch vụ *(3)* | **14** |
| 10 | `/p/legal-compliance` **Pháp chế, Hợp đồng & Tuân thủ** *(NEW)* | `ldx_legal_counsel`, `ldx_qa_manager`, `ldx_director`, `ldx_auditor`, `ldx_admin` | Trung tâm Pháp chế & Tuân thủ · **Sổ cái Hợp đồng Toàn Tập đoàn (`Calendar` gia hạn)** · **Giấy phép & Chứng nhận Quốc tế (ASC/HACCP/ISO/PCCC)** · Hợp đồng Xuất khẩu Quốc tế · Đối soát & Bồi thường Tranh chấp SLA · Hồ sơ Kiểm toán & PKI Ed25519 · Kho Văn bản Pháp quy P.A.R.A. *(7)* | Chứng từ Hải quan & C/O · Sai lệch Tuân thủ QA/CAPA · Dự án Tuân thủ ESG & ISO (`Kanban`) *(3)* | Bản tin & Thông báo Pháp chế · Đặt Phòng họp (`Calendar`) · Phiếu Hỗ trợ IT/HC · Danh bạ Tập đoàn *(4)* | **14** |
| 11 | `/p/projects-okr` **Quản trị Dự án, Công việc & OKR (PMO)** *(NEW)* | `ldx_pmo_lead`, `ldx_sourcing`, `ldx_plant_ops`, `ldx_qa_manager`, `ldx_export_sales`, `ldx_hr`, `ldx_finance`, `ldx_it_admin`, `ldx_legal_counsel`, `ldx_director`, `ldx_auditor`, `ldx_admin` | Trung tâm Điều hành Dự án & OKR · **Danh mục Dự án Chiến lược Tập đoàn (`Kanban`)** · **Bảng Công việc & Cột mốc Liên phòng ban (`Kanban`+`Calendar`)** · Theo dõi Ngân sách Phòng ban & Dự án · Theo dõi KPI/OKR Cá nhân · Chứng nhận & Mục tiêu Tuân thủ Tập đoàn *(6)* | Tổng hợp Lịch Họp & Điều phối (`Calendar`) · Phiếu Yêu cầu Phối hợp Nội bộ · Sổ tay Quy trình & Tài liệu Dự án P.A.R.A. *(3)* | Bản tin & Biên bản Cuộc họp · Đặt Phòng họp Dự án (`Calendar`) · Phiếu Hỗ trợ IT/HC · Danh bạ Lãnh đạo & Phòng ban *(4)* | **13** |
| 12 | `/p/executive` **Buồng Lái Ban Giám đốc Tập đoàn** | `ldx_director`, `ldx_auditor`, `ldx_admin` | Buồng Lái Chiến lược Ban Giám đốc · Tổng hợp CRM, Báo giá & Xuất khẩu · Giá vốn & Biên Lợi nhuận SKU · Ngân sách Phòng ban & Dòng tiền · Danh mục Dự án Chiến lược & OKR (`Kanban`) · Tổng quan Nhân sự, Quỹ lương & Tuyển dụng · Trung tâm Cảnh báo Chuỗi lạnh & OT *(7)* | Sổ cái Hợp đồng & Rủi ro Pháp lý · Giấy phép Quốc tế & Kiểm toán HACCP · Hồ sơ Bồi thường SLA & PKI Ed25519 · Phê duyệt Yêu cầu Mua sắm & Đầu tư *(4)* | Bản tin Ban Giám đốc · Lịch Họp & Điều phối (`Calendar`) · Danh bạ Lãnh đạo & Phòng ban · Kho Nghị quyết & Chính sách P.A.R.A. *(4)* | **15** |

**Grand Total:** **12 Active Enterprise Portals · 184 Rich Interactive Pages** — every single `(portal, role, page)` permission-verified by construction!

---

## 8. Interactive UX Standard Across All 184 Pages

- **Table Toolbar (`actions`):**
  - Writable pages: `['filter', 'addNew', 'refresh']` (NocoBase ACL hides `addNew` automatically for read-only roles).
  - Read-only / audit / directory pages: `['filter', 'refresh']`.
- **Table Row Actions (`recordActions`):**
  - Writable pages: `['view', 'edit', 'delete', { key: 'recordAiInsight', type: 'aiEmployee', settings: <domain AI Employee> }]` (NocoBase ACL auto-scopes `edit`/`delete` by role).
  - Read-only / governed pages (`Payslips`, `InsuranceBenefits`, `Audit`, `Directory`, `ePOD`): `['view', { key: 'recordAiInsight', type: 'aiEmployee', settings: <domain AI Employee> }]`.
- **Grouped Popups (`defaults.collections`):** Every collection provides logical 8-field `fieldGroups` (including valid single-hop `belongsTo` pickers unlocked by Option 1B!) so `addNew`, `edit`, and `view` drawers render cleanly.
- **Multi-Tab Views (`enableTabs: true`):**
  - `Calendar` tab on time-based modules (Chấm công/Phân ca, Đặt Phòng/Xe/Cơm ca, Bảo trì CMMS, Đào tạo HSE, Đơn Vận tải, Gia hạn Hợp đồng, Cột mốc Dự án).
  - `Kanban` tab on pipeline/workflow modules (CRM Leads, IT Helpdesk Tickets, Project Tasks, Projects, Recruitment, Purchase Requests, Production Runs, QA CAPA, Cold-Chain Orders).
- **Zero `dxosBlocks: []` Pages:** Every landing cockpit gets Hero + 4-card KPI + Creative Quick-Action Bar + Domain Workbench; every sub-page gets tailored KPI cards + Record Workbench / BI Chart / P.A.R.A. Vault as appropriate.

---

## 9. Part B++ Expansion (AI Employees, Workflows, Approvals & Public Forms)

1. **+3 DeepSeek AI Employees (12 → 15 active, `quick-deepseek:deepseek-flash`):**
   - `dxos-admin-it` (*Trợ lý Hành chính & IT Helpdesk* — allowed roles: `ldx_it_admin`, `ldx_hr`, `ldx_director`, `ldx_auditor`, `ldx_admin`)
   - `dxos-legal-counsel` (*Trợ lý Pháp chế & Hợp đồng* — allowed roles: `ldx_legal_counsel`, `ldx_qa_manager`, `ldx_director`, `ldx_auditor`, `ldx_admin`)
   - `dxos-pmo-okr` (*Trợ lý Dự án & OKR Tập đoàn* — allowed roles: `ldx_pmo_lead`, `ldx_sourcing`, `ldx_plant_ops`, `ldx_qa_manager`, `ldx_export_sales`, `ldx_hr`, `ldx_finance`, `ldx_it_admin`, `ldx_legal_counsel`, `ldx_director`, `ldx_auditor`, `ldx_admin`)
2. **+3 Pure-OSI LatticeFlow v2 DAGs (12 → 15):**
   - `cuulong-it-asset-ticket-triage`
   - `cuulong-contract-license-expiry-radar`
   - `cuulong-budget-capex-approval`
3. **+3 Approval Policies (8 → 11):**
   - `cuulong-budget-approval` (`latticeCustomDepartmentBudgets` — Step 1 `ldx_finance` → Step 2 `ldx_director` Approval Engine decider / `ldx_admin`)
   - `cuulong-contract-signoff` (`latticeCustomCorporateContracts` — Step 1 `ldx_legal_counsel` → Step 2 `ldx_director` Approval Engine decider / `ldx_admin`)
   - `cuulong-sales-quote-approval` (`latticeCustomSalesQuotes` — Step 1 `ldx_export_sales` → Step 2 `ldx_finance`)
4. **+1 Public Form (2 → 3):**
   - `/v/form/ung-tuyen-cuulong` — *Cổng Ứng tuyển Nhân sự Cửu Long AquaAgro* feeding `latticeCustomRecruitmentOpenings` under `cuulong-aqua`.

---

## 10. Modular Generator, In-Place Rebuild & Seed Strategy

- **Modular Blueprint Generator (`scripts/lib/cuulong-blueprint-builder.mjs` + `scripts/lib/cuulong-shared-pages.mjs` + `scripts/build-cuulong-blueprint.mjs`):** Deterministically generates `scripts/fixtures/cuulong-schema-portals-blueprint.json`, verified by `--check` unit test + automated Zero-403-by-Construction matrix test!
- **Safe In-Place Portal Upgrade (`provision-cuulong-core.mjs --rebuild-portals`):** Cleanly removes old routes/flowModels under the 12 Cửu Long portal `layoutUid`s (preserving `admin-layout-model`, `mobile-layout-model`, and ALL business DB rows), rebuilds all 184 interactive pages via `flowSurfaces:applyBlueprint`, attaches DX-OS blocks, syncs `latticePortals:save`, disables all 7 legacy demo portals (including `partner-claims`), and guarantees 2nd non-rebuild run is `0 created, 0 updated`.
- **Idempotent Enterprise Seed (`scripts/seed-cuulong-aquaagro-enterprise.mjs`):** Preserves all ~5,900+ existing records & 3 Golden Traceable Threads + RLS Canary; adds ~500+ deeply interlinked records across all 11 new collections in both `cuulong-aqua` & `cuulong-agro` (~6,500+ total records, current-week Calendar bookings & multi-stage Kanban items!).

---

## 11. Verification & Ship Checklist

1. All Node unit tests (`plugin-lattice-foundation`, `plugin-dxos-ai`, `plugin-dxos-studio`, `plugin-dxos-blocks`, Part A+B, Blueprint Zero-403 matrix test) + `pnpm check` (1,064+ Vitest) PASS.
2. Rebuilt plugins deployed & `lattice-dx-nocobase-1` healthy (`HTTP 200`).
3. Live `provision-cuulong-core.mjs --rebuild-portals` PASS + 2nd idempotent run (`0 created, 0 updated`) PASS.
4. Live `seed-cuulong-aquaagro-enterprise.mjs` × 2 PASS + `provision-cuulong-ai-workflows.mjs` × 2 PASS.
5. Extended `verify-cuulong-aquaagro-security.mjs` PASS across all 18 roles & 34 custom tables (RLS isolation, `ldx_director` read-only across all 46 tables, `ldx_driver` no-incidents, ESS `own` isolation on Payslips/Insurance/ItAssets, `salaryBandVnd` redaction, live DeepSeek checks).
6. Live Multi-Role Interactive Browser QA (`http://127.0.0.1:13000`): test `/admin/settings/multi-portal` + `/p/my-hr`, `/p/export-sales`, `/p/admin-it`, `/p/legal-compliance`, `/p/projects-okr`, `/p/coldchain`, `/p/executive` across real roles (`ldx_plant_ops`/`ldx_driver`/`ldx_export_sales`/`ldx_it_admin`/`ldx_legal_counsel`/`ldx_pmo_lead`/`ldx_director`/`ldx_admin`) — verifying dense left-sidebars, `+ Thêm mới` with `belongsTo` picker, `Xem chi tiết` drawer, `Calendar`, `Kanban`, DX-OS blocks, cross-portal live data sync, `0` HTTP `>=400`, `0` console errors, fresh screenshots!
7. Compliance & GitHub CI: `source-headers --check`, `generate-sbom --check`, `pnpm pof:check`, `BRAND_HYGIENE=PASS`; clean commits (including the 19 Grade-A security fixes already in worktree!), push & merge to `origin/main` with GitHub Actions 6/6 green.
