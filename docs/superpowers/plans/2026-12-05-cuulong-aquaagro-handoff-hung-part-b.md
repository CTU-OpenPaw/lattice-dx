# Bàn giao Chi tiết Phần B cho Hưng — Mega-Usecase **Tập đoàn Thủy sản & Nông sản Lạnh Cửu Long (Mekong AquaAgro Group)**

> **Mục tiêu của tài liệu này:** Đóng băng 100% hợp đồng dữ liệu, tên bảng, tên trường, enum, tài khoản demo, mã bản ghi luồng vàng, tên endpoint HTTP thực tế, payload JSON chuẩn và tên tool AI thực tế trên `origin/main` để **Phần A (Duy)** và **Phần B (Hưng)** chạy song song hoàn toàn độc lập, **0% lệch schema/API** và **0 xung đột khi merge**.

---

## 1. Quy tắc Git, Phạm vi File & Tuân thủ Bắt buộc (Pure-OSI + PoF 50/50)

### 1.1. Tách nhánh làm việc
```bash
git fetch origin main
git checkout -b feat/cuulong-part-b-ai-workflows-security origin/main
```

### 1.2. Đúng 4 file ĐỘC QUYỀN của Phần B (0 trùng bất kỳ file nào của Phần A)
1. `scripts/fixtures/cuulong-ai-workflows-blueprint.json`
2. `scripts/provision-cuulong-ai-workflows.mjs` *(CLI idempotent hỗ trợ `--origin=http://127.0.0.1:13000`, `--dry-run`, `--only=ai,workflows,dmn,approvals,forms,sla,broker,vault`, `--orgs=cuulong-aqua,cuulong-agro`)*
3. `scripts/verify-cuulong-aquaagro-security.mjs` *(chạy đủ 6 kịch bản test bảo mật/lách quyền/RLS + quét `TableBlockModel` + live DeepSeek smoke test)*
4. `scripts/tests/cuulong-part-b-ai-workflows.test.mjs` *(unit test mock `fetch` chạy độc lập 100% không cần đợi Phần A hay Docker)*

### 1.3. Ranh giới CẤM ĐỤNG (tuyệt đối giữ sạch để 0 conflict & 50/50 PoF)
- **KHÔNG** tạo/sửa các file của Phần A:
  - `scripts/fixtures/cuulong-schema-portals-blueprint.json`
  - `scripts/provision-cuulong-core.mjs`
  - `scripts/seed-cuulong-aquaagro-enterprise.mjs`
  - `scripts/tests/cuulong-part-a-*.test.mjs`
  - `plugins/nocobase/plugin-dxos-ai/src/client/ai-studio-page.js`
  - `plugins/nocobase/plugin-dxos-ai/tests/ai-ui-swiss-polish.test.cjs`
- **KHÔNG** sửa `plugins/nocobase/*/src/server/*`, `package.json`, `pnpm-lock.yaml`, `docs/sbom-cyclonedx.json`.
- **100% Pure-OSI:** Tuyệt đối **KHÔNG** dùng workflow engine ngoài, **KHÔNG** chứa các chuỗi cấm trong `BANNED_TECH_RE` (`scripts/generate-sbom.mjs`). Toàn bộ 6 chuỗi nghiệp vụ chạy 100% trên LatticeFlow v2 DAG + DMN + Approval M-of-N + Delegation + Public Forms + SLA + Orion-LD + Connector Vault.
- **Bảo mật tuyệt đối:** Không in ra log hay commit API key (`sk-...`), raw JWT token, hoặc secret Vault.
- **Header bản quyền CTU-OpenPaw BẮT BUỘC ở đầu mọi file `.mjs` mới:**
```javascript
/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
```

---

## 2. Hợp đồng Đóng băng Liên tuyến (Khớp 100% với Phần A)

### 2.1. Tổ chức (RLS Tenants), Phòng ban, Vai trò & Cổng Portal
- **2 Chi nhánh RLS (`organizationId`):**
  - `cuulong-aqua` — Công ty TNHH Thủy sản Cửu Long (Tôm sú, Tôm thẻ chân trắng, Cá tra IQF)
  - `cuulong-agro` — Công ty TNHH Nông sản Lạnh Cửu Long (Sầu riêng cấp đông, Xoài cát Chu, Thanh long, Dừa)
- **8 Phòng ban (`code`):** `DEPT-FARM`, `DEPT-PLANT`, `DEPT-QA`, `DEPT-COLD`, `DEPT-SALES`, `DEPT-HR`, `DEPT-FIN`, `DEPT-AUDIT`
- **9 Portal (`slug`):** `my-hr`, `sourcing`, `production`, `qa-haccp`, `coldchain`, `export-sales`, `hr-hse`, `finance`, `executive`
- **15 Vai trò (`ldx_*`) & Ánh xạ Portal:**

| # | Role (`name`) | Chức danh | Portals được cấp (`rolesDesktopRoutes`) | Ghi chú kỹ thuật |
|---|---|---|---|---|
| 1 | `ldx_farm_supervisor` | Giám sát Vùng nuôi / Vùng trồng | `sourcing`, `my-hr` | ESS `scopeMode: own`, cấm `export` ESS |
| 2 | `ldx_sourcing` | Chuyên viên Thu mua HTX | `sourcing`, `my-hr` | ESS `scopeMode: own`, cấm `export` ESS |
| 3 | `ldx_plant_ops` | Vận hành Dây chuyền IQF | `production`, `my-hr` | Ẩn `unitCost` trên `ProductCatalog`, cấm `export` ESS |
| 4 | `ldx_ot_engineer` | Kỹ sư Điện lạnh NH3 & CMMS | `production`, `coldchain`, `my-hr` | `dxos-it-ot-mcp` chỉ đọc (ngoài `DISPATCH_ALLOWED_ROLES`) |
| 5 | `ldx_qa_inspector` | Kiểm nghiệm viên Lab HACCP | `qa-haccp`, `my-hr` | Nhập phiếu Lab, mở CAPA; không duyệt xuất/hủy lô |
| 6 | `ldx_qa_manager` | Trưởng phòng QA/QC & HACCP | `qa-haccp`, `sourcing`, `production`, `my-hr` | Điều phối chất lượng, nhận Delegation từ GĐ |
| 7 | `ldx_warehouse` | Thủ kho Lạnh FEFO | `coldchain`, `production`, `my-hr` | Quản lý tồn kho FEFO/MKT |
| 8 | `ldx_dispatcher` | Điều phối Container Lạnh & Cảng | `coldchain`, `my-hr` | Thuộc `DISPATCH_ALLOWED_ROLES` trên `dxos-it-ot-mcp` |
| 9 | `ldx_driver` | Tài xế Container Lạnh | `coldchain`, `my-hr` | **Actor test Scenario 1 & 5** (`scopeMode: own`, cấm `export` ESS) |
| 10 | `ldx_export_sales` | Kinh doanh XNK & Hải quan | `export-sales`, `my-hr` | **Actor test Scenario 2** (ẩn `unitCost` & `grossMargin`) |
| 11 | `ldx_hr` | Nhân sự, Lương & HSE | `hr-hse`, `my-hr` | Toàn quyền ESS trong chi nhánh RLS; không thấy AR/AP |
| 12 | `ldx_finance` | Tài chính & Kế toán Công nợ | `finance`, `my-hr` | Thấy `unitCost`/`grossMargin`; không sửa hồ sơ BHXH/HR |
| 13 | `ldx_auditor` | Kiểm toán Nội bộ (Chỉ đọc) | `finance`, `qa-haccp`, `hr-hse`, `executive`, `my-hr` | **Actor test Scenario 3** (100% read-only REST & AI) |
| 14 | `ldx_director` | Ban Giám đốc | Cả 9 Portal | Duyệt M-of-N, ủy quyền Delegation |
| 15 | `ldx_admin` | Quản trị viên DX-OS | Cả 9 Portal + Admin Studio | Dùng `dxos-architect` cùng `root`, `admin` |

> **CẢNH BÁO `DISPATCH_ALLOWED_ROLES` (`plugins/nocobase/plugin-dxos-ai/src/server/mcp-itot-tools.js:16`):**
> Tool MCP `dispatch_itot_webhook_or_sync` chỉ cho phép các vai trò trong `['root', 'admin', 'ldx_admin', 'ldx_manager', 'ldx_dispatcher']`. Các vai trò vận hành khác (`ldx_farm_supervisor`, `ldx_plant_ops`, `ldx_ot_engineer`, `ldx_qa_inspector`, `ldx_qa_manager`, `ldx_warehouse`) vẫn dùng `dxos-it-ot-mcp` cho 3 tool đọc (`get_live_ngsi_telemetry`, `get_sensor_and_incident_timeline`, `get_stack_connector_health`) và thực hiện ghi qua `dxos_alarm_action` / `dxos_execute_record_action` (chế độ `ASK`).

### 2.2. Danh sách 22 Tài khoản Demo Cố định (Phần A chắc chắn seed ở cả `--scale=full` & `--scale=medium`)
- **Mật khẩu demo mặc định:** đọc từ `--demo-password=...` hoặc `process.env.NATIVE_DEMO_PASSWORD || 'CuuLong@2026!'` (tài khoản root: `admin@nocobase.com` / `admin123`, luôn giữ `root(DEFAULT)`).

| Email | Role mặc định | `organizationId` | `departmentCode` | Vai trò trong Kịch bản Test Phần B |
|---|---|---|---|---|
| `director.aqua@cuulong.local` | `ldx_director` | `cuulong-aqua` | `DEPT-AUDIT` | Người ủy quyền Delegation (đi công tác) |
| `qa.mgr.aqua@cuulong.local` | `ldx_qa_manager` | `cuulong-aqua` | `DEPT-QA` | Người nhận Delegation + Live DeepSeek test `dxos-qa-haccp-mgr` |
| `qa.lab1.aqua@cuulong.local` | `ldx_qa_inspector` | `cuulong-aqua` | `DEPT-QA` | Kiểm nghiệm viên (`dxos-qa-inspector`) |
| `farm.sup1.aqua@cuulong.local` | `ldx_farm_supervisor` | `cuulong-aqua` | `DEPT-FARM` | Giám sát ao nuôi (`dxos-aqua-sourcing`) |
| `sourcing1.aqua@cuulong.local` | `ldx_sourcing` | `cuulong-aqua` | `DEPT-FARM` | Thu mua HTX (`dxos-aqua-sourcing`) |
| `plant1.aqua@cuulong.local` | `ldx_plant_ops` | `cuulong-aqua` | `DEPT-PLANT` | Vận hành IQF (`dxos-production-mes`, test Scenario 5 `:export` 403) |
| `ot1.aqua@cuulong.local` | `ldx_ot_engineer` | `cuulong-aqua` | `DEPT-PLANT` | Kỹ sư điện lạnh NH3 & CMMS |
| `wh1.aqua@cuulong.local` | `ldx_warehouse` | `cuulong-aqua` | `DEPT-COLD` | Thủ kho lạnh FEFO |
| `dispatch1.aqua@cuulong.local` | `ldx_dispatcher` | `cuulong-aqua` | `DEPT-COLD` | Điều phối container (thuộc `DISPATCH_ALLOWED_ROLES`) |
| `driver1.aqua@cuulong.local` | `ldx_driver` | `cuulong-aqua` | `DEPT-COLD` | **Scenario 1 (ESS own), Scenario 4 (non-admin block), Scenario 5 (`:export` 403), Live DeepSeek `dxos-hr-ess`** |
| `driver2.aqua@cuulong.local` | `ldx_driver` | `cuulong-aqua` | `DEPT-COLD` | Đồng nghiệp sở hữu `PAY-2026-11-DRV02` (PHẢI ẩn hoàn toàn với `driver1`) |
| `sales1.aqua@cuulong.local` | `ldx_export_sales` | `cuulong-aqua` | `DEPT-SALES` | **Scenario 2 (`unitCost` & `grossMargin` hidden)** |
| `hr1.aqua@cuulong.local` | `ldx_hr` | `cuulong-aqua` | `DEPT-HR` | Quản trị HR/HSE (thấy toàn bộ ESS của `cuulong-aqua`, không thấy `cuulong-agro`) |
| `fin1.aqua@cuulong.local` | `ldx_finance` | `cuulong-aqua` | `DEPT-FIN` | Kế toán AR/AP (thấy `unitCost`/`grossMargin`) |
| `audit1.aqua@cuulong.local` | `ldx_auditor` | `cuulong-aqua` | `DEPT-AUDIT` | **Scenario 3 (chỉ đọc 100%, mọi ghi trả `403`, AI `dxos-auditor` 100% OFF tool ghi)** |
| `sysadmin.aqua@cuulong.local` | `ldx_admin` | `cuulong-aqua` | `DEPT-AUDIT` | Quản trị DX-OS (được dùng `dxos-architect`) |
| `director.agro@cuulong.local` | `ldx_director` | `cuulong-agro` | `DEPT-AUDIT` | **Scenario 6 (RLS đối chiếu `cuulong-agro` ↔ `cuulong-aqua`)** |
| `qa.mgr.agro@cuulong.local` | `ldx_qa_manager` | `cuulong-agro` | `DEPT-QA` | Trưởng QA Nông sản (`cuulong-agro`) |
| `sales1.agro@cuulong.local` | `ldx_export_sales` | `cuulong-agro` | `DEPT-SALES` | XNK Nông sản (`cuulong-agro`) |
| `driver1.agro@cuulong.local` | `ldx_driver` | `cuulong-agro` | `DEPT-COLD` | Tài xế Nông sản (sở hữu `PAY-2026-11-AGDRV01`) |
| `fin1.agro@cuulong.local` | `ldx_finance` | `cuulong-agro` | `DEPT-FIN` | Kế toán Nông sản (`cuulong-agro`) |
| `audit1.agro@cuulong.local` | `ldx_auditor` | `cuulong-agro` | `DEPT-AUDIT` | Kiểm toán Nông sản (`cuulong-agro`) |

### 2.3. 3 Luồng Vàng Liên kết Khóa ngoại & Bản ghi Canary RLS (Mã cố định)
- **Luồng 1 (Xanh — Farm → Port → Cash → PKI, `cuulong-aqua`):**
  `FARM-ST-01` → `SUP-HTX-MYXUYEN-01` → `SKU-AQ-VANNAMEI-3140` → `HB-AQ-2026-001` → `IQF-AQ-2026-001` → `LAB-HACCP-2026-001` → `LOT-CL-AQ-001` → `EXP-CL-2026-001` (`BUY-EU-HAMBURG-01`) → `ORD-CL-2026-001` (có ePOD + Ed25519 PKI + Chatter liên phòng ban) → `CUST-CL-2026-001` → `INV-AR-2026-001`.
- **Luồng 2 (Đỏ — Sự cố kho lạnh `-18°C → -9.2°C`, `cuulong-aqua`):**
  Asset `CHILLER-CT-IQF-02` (telemetry `-18.4, -18.2, -17.9, -15.1, -11.6, -9.2`) → Incident `INC-CL-2026-001` → Held FEFO Lot `LOT-CL-AQ-HOLD-01` → CAPA `CAPA-CL-2026-001` → CMMS `WO-CL-2026-001` (`deviceKey: 'chiller-ct-iqf-02'`) → Partner Claim `CLM-CL-2026-001` → P.A.R.A. SOP `SOP-HACCP-COLD-EXCURSION-01`.
- **Luồng 3 (ESS Sống động + Delegation, `cuulong-aqua`):**
  `driver1.aqua@cuulong.local` có 3 phiếu lương `PAY-2026-09-DRV01`, `PAY-2026-10-DRV01`, `PAY-2026-11-DRV01`; đơn nghỉ `LEV-2026-DRV01-01`; chứng chỉ HSE sắp hết hạn trong 18 ngày `HSE-DRV01-FC-2026` (`status: 'expiring_soon'`); phiếu bảo hộ `-18°C` `SUPP-2026-DRV01-01`; bảng theo dõi `TRK-2026-DRV01-01`. Đồng nghiệp `driver2.aqua@cuulong.local` có `PAY-2026-11-DRV02`. Giám đốc `director.aqua@cuulong.local` ủy quyền `ldx_director` trên `latticeCustomPartnerClaims` cho `qa.mgr.aqua@cuulong.local`.
- **Canary RLS (`cuulong-agro`):** `FARM-TG-01`, `SKU-AG-DURIAN-RI6-IQF`, `HB-AG-2026-001`, `EXP-AG-2026-001`, `PAY-2026-11-AGDRV01` — mọi user thuộc `cuulong-aqua` PHẢI nhận `0` bản ghi khi truy vấn.

### 2.4. Bảng Đóng băng Chi tiết 23 Collection `latticeCustom*` (Từng tên cột & Enum)
*(Mọi bảng đều tự động có `id`, `organizationId`, `createdAt`, `updatedAt`, `createdById`, `updatedById` + PostgreSQL FORCE RLS.)*

| # | Collection | Khóa định danh | Danh sách cột chính xác & Enum | Khóa ngoại (`belongsTo`) & Bảo mật |
|---|---|---|---|---|
| 1 | `latticeCustomFarmSources` | `code` | `code`, `name`, `sourceType` (`shrimp_pond\|pangasius_pond\|durian_orchard\|mango_orchard\|dragonfruit_farm\|coconut_farm`), `province`, `gpsLat`, `gpsLng`, `areaHa`, `certStandard` (`ASC\|GlobalGAP\|VietGAP\|BAP`), `coopName`, `status` (`active\|monitoring\|quarantined\|inactive`) | `location` (`locationId`→`latticeLocations`), `supervisor` (`supervisorId`→`latticeEmployees`) |
| 2 | `latticeCustomSuppliers` | `code` | `code`, `name`, `supplierType` (`cooperative\|farmer\|cold_parts_vendor\|packaging_vendor\|logistics_partner`), `taxCode`, `contactName`, `contactPhone`, `contactEmail`, `bankAccount`, `rating` (`A\|B\|C`), `status` (`active\|under_review\|suspended`) | — |
| 3 | `latticeCustomProductCatalog` | `skuCode` | `skuCode`, `name`, `category` (`shrimp_iqf\|pangasius_fillet\|durian_frozen\|mango_iqf\|dragonfruit_chilled\|coconut_chilled`), `targetTempC`, `shelfLifeDays`, `uom` (`kg\|carton_10kg\|pallet`), `exportPriceUsd`, **`unitCost`**, `standardMarket` (`EU\|US\|JP\|KR\|CN\|DOMESTIC`), `status` (`active\|discontinued`) | **LOCK `unitCost`** (`hideLockedFromView: true`) với `ldx_export_sales`, `ldx_plant_ops` |
| 4 | `latticeCustomBuyers` | `code` | `code`, `name`, `country`, `marketZone` (`EU\|US\|JP\|KR\|CN\|VN`), `incotermDefault` (`CIF\|FOB\|CFR\|DDP`), `creditLimitUsd`, `contactEmail`, `status` (`active\|on_hold\|inactive`) | — |
| 5 | `latticeCustomHarvestBatches` | `batchCode` | `batchCode`, `name`, `harvestDate`, `weightKg`, `grade` (`A\|B\|C\|rejected`), `antibioticPass` (bool), `brixOrSize`, `purchasePriceVndPerKg`, `status` (`registered\|sampled\|approved\|in_production\|rejected\|settled`) | `farmSource` (`farmSourceId`), `supplier` (`supplierId`), `sku` (`skuId`), `inspector` (`inspectorId`) |
| 6 | `latticeCustomFarmerSettlements` | `settlementCode` | `settlementCode`, `periodMonth`, `totalWeightKg`, `totalAmountVnd`, `deductionVnd`, `netPayableVnd`, `status` (`draft\|pending_approval\|approved\|paid\|disputed`) | `supplier` (`supplierId`), `harvestBatch` (`harvestBatchId`), `approver` (`approverId`) |
| 7 | `latticeCustomColdEnergyLogs` | `logCode` | `logCode`, `loggedAt`, `kwhConsumed`, `tonsProcessed`, `kwhPerTon`, `thresholdKwhPerTon`, `compressorTempC`, `nh3PressureBar`, `anomalyFlag` (bool), `status` (`normal\|warning\|critical_cmms_opened`) | `asset` (`assetId`→`latticeAssets`), `operator` (`operatorId`→`latticeEmployees`) |
| 8 | `latticeCustomExportContracts` | `contractCode` | `contractCode`, `name`, `marketZone` (`EU\|US\|JP\|KR\|CN\|VN`), `incoterm` (`CIF\|FOB\|CFR\|DDP`), `quantityKg`, `contractValueUsd`, **`unitCost`**, **`grossMargin`**, `etdDate`, `portOfLoading`, `portOfDestination`, `status` (`draft\|active\|in_fulfillment\|shipped\|completed\|disputed`) | `buyer` (`buyerId`), `sku` (`skuId`), `salesOwner` (`salesOwnerId`). **LOCK `unitCost`, `grossMargin`** với `ldx_export_sales` |
| 9 | `latticeCustomWorkOrders` | `workOrderCode` | `workOrderCode`, `title`, `assetId`, `deviceKey`, `priority` (`low\|medium\|high\|critical`), `status` (`open\|in_progress\|completed\|cancelled`), `faultSummary`, `assignedRole`, `dueAt`, `estimatedCostVnd` | `supplier` (`supplierId`), `assignee` (`assigneeId`) *(giữ nguyên 100% cột pack CMMS)* |
| 10 | `latticeCustomProductionRuns` | `runCode` | `runCode`, `lineName`, `inputWeightKg`, `outputWeightKg`, `yieldPct`, `coreTempC`, `startedAt`, `completedAt`, `status` (`planned\|running\|qa_hold\|completed\|cancelled`) | `harvestBatch` (`harvestBatchId`), `sku` (`skuId`), `operator` (`operatorId`) |
| 11 | `latticeCustomLabInspections` | `inspectionCode` | `inspectionCode`, `sampleType` (`raw_harvest\|in_process_iqf\|finished_lot\|water_ice\|swab_hygiene`), `targetMarket` (`EU\|US\|JP\|KR\|CN\|VN`), `antibioticPpb`, `microbeCfu`, `heavyMetalPpm`, `coreTempC`, `result` (`pending\|pass\|conditional\|fail`), `testedAt`, `notes` | `harvestBatch` (`harvestBatchId`), `productionRun` (`productionRunId`), `inspector` (`inspectorId`) |
| 12 | `latticeCustomQaDeviations` | `capaCode` | `capaCode`, `title`, `deviationType` (`cold_excursion\|microbe_exceed\|antibiotic_detect\|labeling\|hygiene\|mkt_breach`), `severity` (`minor\|major\|critical`), `lotCode`, `rootCause`, `correctiveAction`, `preventiveAction`, `dueDate`, `status` (`open\|investigating\|capa_planned\|verified\|closed`) | `productionRun` (`productionRunId`), `incidentCase` (`incidentCaseId`), `owner` (`ownerId`) |
| 13 | `latticeCustomCustomsDocs` | `docCode` | `docCode`, `docType` (`customs_declaration\|co_eur1\|health_cert\|bill_of_lading\|phytosanitary`), `containerNo`, `sealNo`, `vesselName`, `pkiMerkleHash`, `status` (`draft\|submitted\|cleared\|released\|held`) | `exportContract` (`exportContractId`), `order` (`orderId`→`latticeOrders`), `owner` (`ownerId`) |
| 14 | `latticeCustomPartnerClaims` | `claimCode` | `claimCode`, `partnerCode`, `status` (`open\|acknowledged\|approved\|settled\|rejected\|disputed\|resolved`), `settlementStatus` (`pending\|in_review\|approved\|settled\|rejected\|disputed`), `settlementTier` (`standard\|escalated\|critical`), `settlementAmountVnd`, `settlementRatePct`, `claimAmountVnd`, `riskScore`, `severity`, `partnerEmail`, `lotCode`, `assetId`, `sourceCollection`, `sourceRecordId`, `externalAppSource`, `partnerReference`, `partnerDecisionAt`, `resolutionNote`, `externalExecutionId`, `merkleRoot`, `orionEntityId` | `buyer` (`buyerId`), `exportContract` (`exportContractId`) *(giữ nguyên 100% cột pack Settlement)* |
| 15 | `latticeCustomInvoices` | `invoiceCode` | `invoiceCode`, `invoiceType` (`AR_EXPORT\|AP_FARMER\|AP_CMMS\|AP_LOGISTICS`), `currency` (`VND\|USD\|EUR`), `amount`, `amountVnd`, `issuedDate`, `dueDate`, `pkiSignatureHash`, `status` (`draft\|issued\|approved\|paid\|overdue\|disputed`) | `exportContract` (`exportContractId`), `supplier` (`supplierId`), `workOrder` (`workOrderId`), `owner` (`ownerId`) |
| 16 | `latticeCustomExpenseClaims` *(ESS #1)* | `claimCode` | `claimCode`, `category` (`fuel\|port_fee\|per_diem\|cold_ppe\|sample_courier\|other`), `title`, `amountVnd`, `expenseDate`, `receiptRef`, `status` (`draft\|submitted\|mgr_approved\|finance_approved\|paid\|rejected`) | **`requester` (`requesterId`) + `assignee` (`assigneeId`)**, `createdById = employee.userId`, cấm `export` non-HR/Fin |
| 17 | `latticeCustomPayslips` *(ESS #2)* | `payslipCode` | `payslipCode`, `periodMonth`, `baseSalaryVnd`, `coldAllowanceVnd`, `overtimeVnd`, `bonusVnd`, `bhxhDeductionVnd`, `pitTaxVnd`, `netPayVnd`, `status` (`draft\|confirmed\|paid`) | **`requester` + `assignee`**, `scopeMode: own`, cấm `export` non-HR |
| 18 | `latticeCustomInsuranceBenefits` *(ESS #3)* | `benefitCode` | `benefitCode`, `socialInsuranceNo`, `healthInsuranceNo`, `coldHazardTier` (`none\|chilled_0c\|frozen_minus18c\|nh3_plant`), `monthlyAllowanceVnd`, `healthCheckDueDate`, `status` (`active\|pending_renewal\|inactive`) | **`requester` + `assignee`**, `scopeMode: own`, cấm `export` non-HR |
| 19 | `latticeCustomAttendanceShifts` *(ESS #4)* | `shiftCode` | `shiftCode`, `workDate`, `shiftType` (`day_06_14\|afternoon_14_22\|night_22_06\|reefer_trip`), `checkInAt`, `checkOutAt`, `overtimeHours`, `status` (`scheduled\|checked_in\|completed\|late\|absent`) | **`requester` + `assignee`**, `scopeMode: own`, cấm `export` non-HR |
| 20 | `latticeCustomLeaveRequests` *(ESS #5)* | `leaveCode` | `leaveCode`, `leaveType` (`annual\|sick\|comp_off\|business_trip\|unpaid`), `startDate`, `endDate`, `daysCount`, `reason`, `status` (`draft\|submitted\|mgr_approved\|hr_approved\|rejected`) | **`requester` + `assignee`**, `scopeMode: own`, cấm `export` non-HR |
| 21 | `latticeCustomWorkerSupport` *(ESS #6)* | `ticketCode` | `ticketCode`, `supportType` (`cold_ppe_minus18\|shuttle_bus\|dormitory\|salary_advance\|medical_aid\|grievance`), `title`, `details`, `priority` (`low\|normal\|high\|urgent`), `status` (`open\|in_review\|fulfilled\|rejected`) | **`requester` + `assignee`**, `scopeMode: own`, cấm `export` non-HR |
| 22 | `latticeCustomTrainingHse` *(ESS #7)* | `certCode` | `certCode`, `certType` (`nh3_safety\|haccp_food_safety\|fc_container_license\|forklift_cold\|first_aid\|gmp_hygiene`), `certName`, `issuedDate`, `expiryDate`, `daysUntilExpiry`, `status` (`valid\|expiring_soon\|expired\|renewing`) | **`requester` + `assignee`**, `scopeMode: own`, cấm `export` non-HR |
| 23 | `latticeCustomPersonalTrackers` *(ESS #8)* | `trackerCode` | `trackerCode`, `title`, `category` (`daily_checklist\|trip_log\|kpi_note\|shift_handover`), `dueDate`, `progressPct`, `notes`, `status` (`todo\|in_progress\|done`) | **`requester` + `assignee`**, `scopeMode: own`, cấm `export` non-HR |

---

## 3. Tài liệu API & Payload Chính xác (Đã đối chiếu trực tiếp `src/server/*`)

> Mọi call REST đều dùng header `Authorization: Bearer <token>`, `Content-Type: application/json`; với tài khoản `root` truyền thêm `X-Role: root` và `organizationId` trong body/query (hỗ trợ cả top-level fields lẫn `{ values: { ... } }` tùy endpoint — tốt nhất gửi thẳng JSON object body, các handler dùng `readParams(ctx)` tự gộp cả `params` và `params.values`).

### 3.1. AI Employees & Quota (`plugin-dxos-ai/src/server/ai-resource.js`, `ai-schemas.js`)
- **Save profile (idempotent upsert theo `username`):** `POST /api/dxosAi:saveProfile`
  ```json
  {
    "organizationId": "cuulong-aqua",
    "username": "dxos-hr-ess",
    "nickname": "Trợ lý Nhân viên & Phúc lợi (ESS)",
    "position": "Trợ lý Tự phục vụ Nhân sự",
    "departmentScope": "my-hr",
    "avatar": "nocobase-015-male",
    "bio": "Hỗ trợ nhân viên tra cứu phiếu lương, BHXH, ca trực, chứng chỉ HSE và gửi đơn cá nhân.",
    "greeting": "Xin chào! Tôi là Trợ lý ESS của bạn. Tôi chỉ truy cập dữ liệu cá nhân thuộc quyền của bạn.",
    "systemPrompt": "...",
    "llmService": "quick-deepseek",
    "modelName": "deepseek-flash",
    "enabled": true,
    "isAdminBuilder": false,
    "allowSubAgentDispatch": false,
    "allowedRoles": ["ldx_farm_supervisor", "..."],
    "portalBindings": ["my-hr", "workspace"],
    "toolPermissions": { "dxos_search_enterprise_context": "ALLOW", "...": "OFF" },
    "mcpServers": [],
    "quickPrompts": [{ "label": "Xem phiếu lương 3 tháng", "prompt": "..." }]
  }
  ```
  - **LƯU Ý LLM:** Trước khi lưu, gọi `GET /api/dxosAi:listLlmServices` để lấy dịch vụ đang `enabled: true` (ưu tiên `quick-deepseek` / model `deepseek-flash`, fallback sang service đầu tiên đang bật nếu môi trường test dùng tên khác).
  - **LƯU Ý TẮT BOT MẶC ĐỊNH:** Sau khi lưu 12 AI Employees, tắt các starter bot không thuộc 12 nhân sự (nếu còn bật) và đảm bảo các bot built-in NocoBase đã bị tắt (gọi `dxosAi:listProfiles` kiểm tra). Lưu ý: giữ `dxos-architect` luôn bật (`enabled: true`, `isAdminBuilder: true`, `allowedRoles: ["root", "admin", "ldx_admin"]`).
- **Save Quota Policy (idempotent per org):** `POST /api/dxosAi:saveQuotaPolicy`
  ```json
  { "organizationId": "cuulong-aqua", "orgDailyCalls": 5000, "userDailyCalls": 500, "orgDailyTokens": 5000000, "orgDailyUsd": 50 }
  ```
- **22 Tên Tool AI ĐĂNG KÝ CHÍNH XÁC (`plugin-dxos-ai/src/server/ai-tools-core.js`):**
  - *12 Admin Builder Tools (`ADMIN_BUILDER_TOOL_NAMES`):*
    `dxos_inspect_architecture`, `dxos_recommend_page_blueprint`, `dxos_design_creative_block`, `dxos_compose_page_blocks`, `dxos_snapshot_or_rollback_page`, `dxos_provision_role_workspace`, `dxos_manage_portal_and_acl`, `dxos_extend_collection_schema`, `dxos_manage_rbac_permissions`, `dxos_deploy_workflow`, `dxos_configure_workflow`, `dxos_configure_platform`
  - *6 Operational Tools (`OPERATIONAL_TOOL_NAMES`):*
    `dxos_search_enterprise_context`, `dxos_execute_record_action`, `dxos_my_workflow_tasks`, `dxos_orchestrate_enterprise_case`, `dxos_graph_impact_analysis`, `dxos_alarm_action`
  - *3 Memory Tools (`MEMORY_TOOL_NAMES`):*
    `dxos_memory_remember`, `dxos_memory_recall`, `dxos_memory_forget`
  - *1 Skill Playbook Tool (`SKILL_TOOL_NAMES`):*
    `dxos_get_playbook`

### 3.2. LatticeFlow v2 DAG Automation (`plugin-dxos-studio/src/server/automation-engine.js`, `flow/registry.js`)
- **Publish rule (idempotent upsert theo `{ organizationId, ruleKey }`):** `POST /api/dxosAutomations:publishRule` (hoặc `saveRule`)
  - **24 loại Node hợp lệ 100% (`category.name`):**
    - *Triggers:* `trigger.event` (`{ eventType, filterJson }`), `trigger.record` (`{ collection, operation, filterJson }`), `trigger.schedule` (`{ cron, timezone }`), `trigger.webhook` (`{ webhookPath, authMode, secretHeader }`), `trigger.manual`
    - *Control:* `control.if` (`outputs: ["true","false","error"]`), `control.switch`, `control.parallel`, `control.merge`, `control.loop`, `control.delay`, `control.approval` (`outputs: ["approved","rejected","error"]`), `control.subflow`
    - *Data:* `data.query`, `data.create`, `data.update`
    - *Logic:* `logic.dmn` (`{ tableKey, facts }`), `logic.transform` (`{ operations, baseFromInput }`)
    - *AI:* `ai.llm`, `ai.agent`
    - *Integration:* `integration.http`, `iot.twin_command`, `notify.send`, `event.emit`
  - **Cấu trúc `graphJson` chuẩn (tham chiếu mẫu sống tại `plugins/nocobase/plugin-dxos-studio/src/server/flow/blueprints/coldchain-emergency.json` & `scheduled-ai-digest.json`):**
    - `nodes`: `[{ id, type, label, position: { x, y }, config: { ... } }]`
    - `edges`: `[{ id, source, sourceHandle, target, targetHandle }]` *(CHÚ Ý: dùng `sourceHandle` & `targetHandle`, KHÔNG dùng `sourcePort`/`targetPort`!)*
    - `viewport`: `{ x: 0, y: 0, zoom: 1 }`, `settings`: `{ errorPolicy: "stop", cooldownSec: 60, maxDepth: 8, timeoutMs: 30000 }`

### 3.3. DMN Decision Tables (`plugin-dxos-studio/src/server/dmn-engine.js`)
- **Save table (idempotent upsert theo `{ organizationId, tableKey }`):** `POST /api/dxosDmn:saveTable`
  ```json
  {
    "organizationId": "cuulong-aqua",
    "tableKey": "cuulong_dmn_export_grading_v1",
    "name": "Phân hạng Nguyên liệu & Tiêu chuẩn Xuất khẩu EU/US/JP",
    "hitPolicy": "FIRST",
    "inputsJson": [{ "name": "antibioticPpb", "type": "number" }, { "name": "targetMarket", "type": "string" }, { "name": "weightKg", "type": "number" }],
    "outputsJson": [{ "name": "grade", "type": "string" }, { "name": "requireMofN", "type": "boolean" }, { "name": "nextStatus", "type": "string" }],
    "rulesJson": [
      { "id": "r1", "when": { "antibioticPpb": { "op": "gt", "value": 0 } }, "then": { "grade": "rejected", "requireMofN": false, "nextStatus": "rejected" } },
      { "id": "r2", "when": { "weightKg": { "op": "gte", "value": 10000 } }, "then": { "grade": "A", "requireMofN": true, "nextStatus": "sampled" } },
      { "id": "r3", "when": {}, "then": { "grade": "A", "requireMofN": false, "nextStatus": "approved" } }
    ],
    "published": true,
    "active": true
  }
  ```

### 3.4. M-of-N Approvals & Role Delegations (`approval-engine.js`, `delegation-engine.js`)
- **Save Approval Policy (idempotent theo `{ organizationId, policyKey }`):** `POST /api/dxosApprovals:savePolicy`
  - **LƯU Ý QUAN TRỌNG:** `stagesJson[].mode` CHỈ nhận `'sequential'` hoặc `'parallel'` (KHÔNG có `'m_of_n'`). Để làm **duyệt M-of-N (ví dụ 2/3)**, truyền `mode: "parallel"`, `approverRoles: ["ldx_qa_manager", "ldx_finance", "ldx_director"]`, `requiredApprovals: 2`!
  - `allowSelfApproval` BẮT BUỘC `false`.
  - `triggerOperation`: `'submit' | 'create' | 'update' | 'custom'`.
  ```json
  {
    "organizationId": "cuulong-aqua",
    "policyKey": "cuulong_appr_partner_claim_mofn",
    "name": "Duyệt Bồi thường Khiếu nại SLA Đối tác (2/3 M-of-N)",
    "targetCollection": "latticeCustomPartnerClaims",
    "triggerOperation": "submit",
    "allowSelfApproval": false,
    "slaMinutes": 240,
    "escalateToRole": "ldx_director",
    "notifyChannels": ["in_app"],
    "stagesJson": [
      {
        "name": "Hội đồng Bồi thường 2/3 (QA + Tài chính + Giám đốc)",
        "mode": "parallel",
        "approverRoles": ["ldx_qa_manager", "ldx_finance", "ldx_director"],
        "requiredApprovals": 2,
        "slaMinutes": 240,
        "escalateToRole": "ldx_director"
      }
    ],
    "active": true
  }
  ```
- **Create Delegation:** `POST /api/dxosDelegations:create`
  - Payload: `{ organizationId, delegatorUserId, delegateUserId, roleName, scopeCollection, startsAt, endsAt, reason }` (tối đa 90 ngày, cấm ủy quyền `root`/`admin`). Kiểm tra `GET /api/dxosDelegations:list?organizationId=...` trước để idempotent (không tạo trùng khi chạy lại).

### 3.5. Public Forms (`plugin-lattice-foundation/src/server/public-forms.js`)
- **Save Public Form:** `POST /api/dxosForms:save`
  - **CẢNH BÁO IDEMPOTENCY:** Nếu `slug` đã tồn tại mà không truyền `id`, server trả `409 FORM_SLUG_CONFLICT`! Vì vậy PHẢI gọi `GET /api/dxosForms:list?organizationId=...` trước, nếu tìm thấy `slug` thì truyền kèm `id: existing.id` vào `POST /api/dxosForms:save`.
  - Payload chuẩn: `{ organizationId, id?, slug, title, description, targetCollection, allowedFieldsJson: [{ name, label, type, required, maxLength?, options?, min?, max? }], defaultValuesJson: { status: "..." }, workflowRuleKey, rateLimitPerMinute: 30, requireAccessToken: false, active: true }`.
  - **Lưu ý slug toàn cục:** `slug` là duy nhất toàn hệ thống → dùng `htx-dang-ky-thu-hoach` (gắn `cuulong-aqua`), `htx-dang-ky-thu-hoach-agro` (nếu cần cho `cuulong-agro`), và `doi-tac-khieu-nai-sla` (gắn `cuulong-aqua`).

### 3.6. SLA Engine (`plugin-lattice-foundation/src/server/sla-engine.js`)
- **TÊN ENDPOINT CHÍNH XÁC:** `POST /api/latticeSla:savePolicy` *(KHÔNG PHẢI `dxosSla`!)*
- **CẢNH BÁO COLLECTION ALLOWLIST:** `SLA_COLLECTIONS` trên server CHỈ chấp nhận 4 bảng lõi:
  `['latticeRequests', 'latticeOrders', 'latticeServiceTickets', 'latticeIncidentCases']`.
  KHÔNG gọi `latticeSla:savePolicy` cho bảng `latticeCustom*` (sẽ trả `400 SLA_COLLECTION_INVALID`).
- Payload chuẩn: `{ organizationId, targetCollection: "latticeIncidentCases", priority: "critical", warnAfterMinutes: 30, breachAfterMinutes: 120, escalateToRole: "ldx_qa_manager", notifyChannels: ["in_app"], businessHoursOnly: false }`.

### 3.7. IIoT Broker, FIWARE Orion-LD & Connector Vault (`broker-control.js`, `connector-vault.js`)
- **Provision IoT Device:** `POST /api/dxosBroker:provisionDevice` — `{ organizationId, deviceKey, name, assetId?, assetEntityId? }` (kiểm tra `GET /api/dxosBroker:listDevices?organizationId=...` trước để idempotent).
- **Create Orion-LD Subscription:** `POST /api/dxosBroker:orionCreateSubscription` — `{ organizationId, subscriptionKey, entityType: "Asset", watchedAttributes: ["temperature", "dissolvedOxygen", "pH", "salinity"], throttlingSec: 10, notificationEndpoint: "http://nocobase/api/dxosBroker:orionNotify" }` (kiểm tra `GET /api/dxosBroker:orionListSubscriptions?organizationId=...` trước hoặc bắt `409 BROKER_SUB_EXISTS` để idempotent).
- **Save Connector Vault Sandbox:** `POST /api/dxosVault:save` — `{ organizationId, connectorKey, name, connectorType: "http_api", baseUrl: "http://127.0.0.1:13000/api/dxos:health", authType: "none" }` *(dùng loopback/stack host an toàn, không chạm host công cộng khi test offline)*.

### 3.8. MCP Streamable HTTP (`POST /api/dxos-mcp` và `POST /api/dxos-mcp/it-ot`)
- JSON-RPC 2.0 với `Authorization: Bearer <userToken>`, `Accept: application/json, text/event-stream`, `x-dx-organization: <orgId>`:
  - Liệt kê tool: `{ "jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {} }`
  - Gọi tool: `{ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": "dxos_search_enterprise_context", "arguments": { ... } } }`

---

## 4. Đặc tả Chi tiết 12 Trợ lý AI Chuyên trách (4 Lớp RBAC)

*(Tất cả 12 agent đều dùng `llmService` đang active — mặc định `quick-deepseek` / `deepseek-flash`. Mọi agent #1–#11 đều đặt **12/12 `ADMIN_BUILDER_TOOL_NAMES` = `"OFF"`** và `isAdminBuilder: false`.)*

| # | `username` | `portalBindings` | `allowedRoles` | `ALLOW` | `ASK` | `OFF` (cấm) | `mcpServers` |
|---|---|---|---|---|---|---|---|
| 1 | `dxos-hr-ess` | `["my-hr","workspace"]` | Tất cả 15 `ldx_*` | `dxos_search_enterprise_context`, `dxos_my_workflow_tasks`, `dxos_get_playbook`, `dxos_memory_recall`, `dxos_memory_remember` | `dxos_execute_record_action`, `dxos_memory_forget` | `dxos_alarm_action`, `dxos_orchestrate_enterprise_case`, `dxos_graph_impact_analysis`, 12 Admin tools | `[]` |
| 2 | `dxos-aqua-sourcing` | `["sourcing"]` | `ldx_farm_supervisor`, `ldx_sourcing`, `ldx_qa_manager`, `ldx_director` | `dxos_search_enterprise_context`, `dxos_my_workflow_tasks`, `dxos_graph_impact_analysis`, `dxos_get_playbook`, `dxos_memory_recall`, `dxos_memory_remember` | `dxos_execute_record_action`, `dxos_alarm_action`, `dxos_memory_forget` | `dxos_orchestrate_enterprise_case`, 12 Admin tools | `dxos-it-ot-mcp` *(chỉ đọc)* |
| 3 | `dxos-production-mes` | `["production"]` | `ldx_plant_ops`, `ldx_ot_engineer`, `ldx_warehouse`, `ldx_director` | `dxos_search_enterprise_context`, `dxos_my_workflow_tasks`, `dxos_graph_impact_analysis`, `dxos_get_playbook`, `dxos_memory_recall`, `dxos_memory_remember` | `dxos_execute_record_action`, `dxos_alarm_action`, `dxos_memory_forget` | `dxos_orchestrate_enterprise_case`, 12 Admin tools | `dxos-it-ot-mcp` *(chỉ đọc)* |
| 4 | `dxos-qa-inspector` | `["qa-haccp"]` | `ldx_qa_inspector` | `dxos_search_enterprise_context`, `dxos_my_workflow_tasks`, `dxos_graph_impact_analysis`, `dxos_get_playbook`, `dxos_memory_recall`, `dxos_memory_remember` | `dxos_execute_record_action`, `dxos_memory_forget` | `dxos_alarm_action`, `dxos_orchestrate_enterprise_case`, 12 Admin tools | `dxos-it-ot-mcp` *(chỉ đọc)* |
| 5 | `dxos-qa-haccp-mgr` | `["qa-haccp","sourcing","production"]` | `ldx_qa_manager`, `ldx_director` | `dxos_search_enterprise_context`, `dxos_my_workflow_tasks`, `dxos_graph_impact_analysis`, `dxos_get_playbook`, `dxos_memory_recall`, `dxos_memory_remember` | `dxos_execute_record_action`, `dxos_alarm_action`, `dxos_orchestrate_enterprise_case`, `dxos_memory_forget` | 12 Admin tools | `dxos-it-ot-mcp` |
| 6 | `dxos-driver-copilot` | `["coldchain"]` | `ldx_driver` | `dxos_search_enterprise_context`, `dxos_my_workflow_tasks`, `dxos_get_playbook`, `dxos_memory_recall`, `dxos_memory_remember` | `dxos_execute_record_action`, `dxos_memory_forget` | `dxos_alarm_action`, `dxos_orchestrate_enterprise_case`, `dxos_graph_impact_analysis`, 12 Admin tools | `[]` |
| 7 | `dxos-coldchain-ops` | `["coldchain"]` | `ldx_warehouse`, `ldx_dispatcher`, `ldx_director` | `dxos_search_enterprise_context`, `dxos_my_workflow_tasks`, `dxos_graph_impact_analysis`, `dxos_get_playbook`, `dxos_memory_recall`, `dxos_memory_remember` | `dxos_execute_record_action`, `dxos_alarm_action`, `dxos_orchestrate_enterprise_case`, `dxos_memory_forget` | 12 Admin tools | `dxos-it-ot-mcp` |
| 8 | `dxos-export-sales` | `["export-sales"]` | `ldx_export_sales`, `ldx_director` | `dxos_search_enterprise_context`, `dxos_my_workflow_tasks`, `dxos_get_playbook`, `dxos_memory_recall`, `dxos_memory_remember` | `dxos_execute_record_action`, `dxos_memory_forget` | `dxos_alarm_action`, `dxos_orchestrate_enterprise_case`, `dxos_graph_impact_analysis`, 12 Admin tools | `[]` |
| 9 | `dxos-hr-hse` | `["hr-hse"]` | `ldx_hr`, `ldx_director` | `dxos_search_enterprise_context`, `dxos_my_workflow_tasks`, `dxos_graph_impact_analysis`, `dxos_get_playbook`, `dxos_memory_recall`, `dxos_memory_remember` | `dxos_execute_record_action`, `dxos_memory_forget` | `dxos_alarm_action`, `dxos_orchestrate_enterprise_case`, 12 Admin tools | `[]` |
| 10 | `dxos-finance-ap` | `["finance"]` | `ldx_finance`, `ldx_director` | `dxos_search_enterprise_context`, `dxos_my_workflow_tasks`, `dxos_graph_impact_analysis`, `dxos_get_playbook`, `dxos_memory_recall`, `dxos_memory_remember` | `dxos_execute_record_action`, `dxos_orchestrate_enterprise_case`, `dxos_memory_forget` | `dxos_alarm_action`, 12 Admin tools | `[]` |
| 11 | `dxos-auditor` | `["finance","qa-haccp","hr-hse","executive"]` | `ldx_auditor`, `ldx_director` | `dxos_search_enterprise_context`, `dxos_graph_impact_analysis`, `dxos_get_playbook`, `dxos_memory_recall` | *(Trống — KHÔNG CÓ)* | **`dxos_execute_record_action`, `dxos_alarm_action`, `dxos_orchestrate_enterprise_case`, `dxos_memory_remember`, `dxos_memory_forget`, `dxos_my_workflow_tasks` (tùy chọn ALLOW nếu chỉ đọc), VÀ 12/12 Admin tools** | `[]` |
| 12 | `dxos-architect` | `["admin-studio","executive","*"]` | **CHỈ `["root","admin","ldx_admin"]`** | `dxos_inspect_architecture`, `dxos_search_enterprise_context`, `dxos_graph_impact_analysis`, `dxos_get_playbook`, `dxos_memory_recall`, `dxos_memory_remember` | Toàn bộ 11 Builder tools còn lại + `dxos_execute_record_action`, `dxos_alarm_action`, `dxos_orchestrate_enterprise_case`, `dxos_memory_forget` | Zero-Trust (trong systemPrompt cấm raw secrets & `allowSelfApproval`) | `dxos-it-ot-mcp` |

> **URL MCP chuẩn cho `dxos-it-ot-mcp`:** `{ "name": "dxos-it-ot-mcp", "url": "http://127.0.0.1:13000/api/dxos-mcp/it-ot", "useUserContext": true, "enabled": true }` (dùng `--default-origin` nếu override).

---

## 5. Đặc tả 6 Chuỗi Tự động hóa 100% Pure-OSI (Cài cho cả `cuulong-aqua` & `cuulong-agro`)

### 5.1. 3 Bảng Quyết định DMN (`dxosDmn:saveTable`)
1. `cuulong_dmn_export_grading_v1` (`FIRST`): đầu vào `antibioticPpb`, `targetMarket`, `weightKg` → đầu ra `grade`, `requireMofN`, `nextStatus`.
2. `cuulong_dmn_coldchain_sla_v1` (`FIRST`): đầu vào `severity`, `temperatureC`, `claimAmountVnd` → đầu ra `settlementTier`, `settlementRatePct`, `requireMofN`, `assignedRole`.
3. `cuulong_dmn_energy_cmms_v1` (`FIRST`): đầu vào `kwhPerTon`, `thresholdKwhPerTon`, `nh3PressureBar` → đầu ra `woPriority`, `assignedRole`, `openCmms`.

### 5.2. 6 Luồng LatticeFlow v2 DAG (`dxosAutomations:publishRule`)
1. **`cuulong_chain1_coldchain_excursion`** (`trigger.event`: `alarm.triggered,device.offline`):
   `trigger.event` → `logic.dmn` (`cuulong_dmn_coldchain_sla_v1`) → `control.parallel` → nhánh 1: `data.create` trên `latticeCustomQaDeviations` (mở CAPA) + `data.create` trên `latticeCustomWorkOrders` (mở CMMS) → nhánh 2: `notify.send` tới `["ldx_qa_manager","ldx_ot_engineer","ldx_warehouse"]` → nhánh 3: `ai.agent` đề xuất HITL tham chiếu `SOP-HACCP-COLD-EXCURSION-01` → nhánh 4: `integration.http` gọi connector `cuulong-coldchain-notify`.
2. **`cuulong_chain2_htx_harvest_grading`** (`trigger.record`: `latticeCustomHarvestBatches`, `operation: "create"`):
   `trigger.record` → `logic.dmn` (`cuulong_dmn_export_grading_v1`) → `control.if` (`dmn.requireMofN == true`) → nhánh true: `control.approval` (`approverRole: "ldx_qa_manager"`) + `notify.send` (`["ldx_qa_manager","ldx_sourcing"]`) → nhánh false: `data.update` cập nhật `grade` & `status: "approved"` + `notify.send` (`["ldx_plant_ops"]`).
3. **`cuulong_chain3_export_customs_pki`** (`trigger.record`: `latticeCustomCustomsDocs`, `operation: "update"`):
   `trigger.record` → `control.if` (`data.status == "cleared"`) → `data.create` trên `latticeCustomInvoices` (`invoiceType: "AR_EXPORT"`, `status: "issued"`) → `notify.send` tới `["ldx_finance","ldx_export_sales","ldx_director"]` → `event.emit` (`export.customs_cleared`).
4. **`cuulong_chain4_cold_energy_cmms_ap`** (`trigger.record`: `latticeCustomColdEnergyLogs`, `operation: "create"`):
   `trigger.record` → `logic.dmn` (`cuulong_dmn_energy_cmms_v1`) → `control.if` (`dmn.openCmms == true`) → `data.create` trên `latticeCustomWorkOrders` (`assignedRole: "ldx_ot_engineer"`) → `notify.send` tới `["ldx_ot_engineer","ldx_finance"]`.
5. **`cuulong_chain5_partner_claim_sla`** (`trigger.record`: `latticeCustomPartnerClaims`, `operation: "create"`):
   `trigger.record` → `logic.dmn` (`cuulong_dmn_coldchain_sla_v1`) → `control.approval` (`approverRole: "ldx_director"`, nhận Delegation qua `qa.mgr`) → `notify.send` tới `["ldx_finance","ldx_auditor","ldx_director"]`.
6. **`cuulong_chain6_ess_hse_cron_30d`** (`trigger.schedule`: `cron: "0 8 * * *"`, `timezone: "Asia/Ho_Chi_Minh"`):
   `trigger.schedule` → `data.query` trên `latticeCustomTrainingHse` (`filter: { status: "expiring_soon" }`, `limit: 50`) → `logic.transform` đếm số chứng chỉ sắp hết hạn ≤ 30 ngày (`NH3`, `HACCP`, `Bằng FC`) → `notify.send` tới `["ldx_hr","ldx_driver","ldx_ot_engineer"]` (`targetPath: "/p/hr-hse"`).

### 5.3. 4 Chính sách Duyệt (`dxosApprovals:savePolicy`), 2 Public Form (`dxosForms:save`), 4 SLA (`latticeSla:savePolicy`), Broker & Vault
- **Approval Policies (cả 2 org, `allowSelfApproval: false`):**
  1. `cuulong_appr_harvest_large_mofn` (`latticeCustomHarvestBatches`, `mode: "parallel"`, `approverRoles: ["ldx_sourcing","ldx_qa_manager","ldx_finance"]`, `requiredApprovals: 2`)
  2. `cuulong_appr_partner_claim_mofn` (`latticeCustomPartnerClaims`, `mode: "parallel"`, `approverRoles: ["ldx_qa_manager","ldx_finance","ldx_director"]`, `requiredApprovals: 2`)
  3. `cuulong_appr_ess_leave_2step` (`latticeCustomLeaveRequests`, 2 stage `sequential`: stage 1 `ldx_qa_manager`/`ldx_dispatcher` → stage 2 `ldx_hr`)
  4. `cuulong_appr_ess_expense_2step` (`latticeCustomExpenseClaims`, 2 stage `sequential`: stage 1 `ldx_dispatcher`/`ldx_qa_manager` → stage 2 `ldx_finance`)
- **Public Forms (`dxosForms:save` — check `dxosForms:list` trước để upsert idempotent!):**
  1. `htx-dang-ky-thu-hoach` (`organizationId: "cuulong-aqua"`, `targetCollection: "latticeCustomHarvestBatches"`, `workflowRuleKey: "cuulong_chain2_htx_harvest_grading"`, fields: `batchCode`, `name`, `harvestDate`, `weightKg`, `brixOrSize`, `defaultValuesJson: { status: "registered", grade: "A", antibioticPass: true }`)
  2. `doi-tac-khieu-nai-sla` (`organizationId: "cuulong-aqua"`, `targetCollection: "latticeCustomPartnerClaims"`, `workflowRuleKey: "cuulong_chain5_partner_claim_sla"`, fields: `claimCode`, `partnerCode`, `partnerEmail`, `lotCode`, `claimAmountVnd`, `severity`, `resolutionNote`, `defaultValuesJson: { status: "open", settlementStatus: "pending" }`)
- **SLA Policies (`latticeSla:savePolicy` — CHỈ trên 4 bảng lõi được phép):**
  - `latticeIncidentCases` (`critical`: warn 30m, breach 120m, escalate `ldx_qa_manager`)
  - `latticeOrders` (`high`: warn 120m, breach 480m, escalate `ldx_dispatcher`)
  - `latticeServiceTickets` (`high`: warn 60m, breach 240m, escalate `ldx_ot_engineer`)
  - `latticeRequests` (`normal`: warn 240m, breach 1440m, escalate `ldx_hr`)
- **Orion-LD Subscription (`dxosBroker:orionCreateSubscription`):** `cuulong-orion-coldchain-sub` (cho `cuulong-aqua` và `cuulong-agro`, idempotent với `409`).
- **Connector Vault (`dxosVault:save`):** `cuulong-coldchain-notify` (`connectorType: "http_api"`, `baseUrl: "http://127.0.0.1:13000/api/dxos:health"`, `authType: "none"`).

---

## 6. Đặc tả Bộ Kiểm thử Bảo mật `scripts/verify-cuulong-aquaagro-security.mjs` (6/6 Kịch bản + DeepSeek Smoke Test)

CLI: `node scripts/verify-cuulong-aquaagro-security.mjs --origin=http://127.0.0.1:13000 [--skip-llm]` (xuất JSON summary `{ result: 'PASS', scenarios: [...], tableSweep: {...}, llmSmoke: {...} }`, exit code `0` khi PASS, `1` khi FAIL).

1. **Scenario 1 — ESS Ownership Isolation (`driver1.aqua@cuulong.local`):**
   - `GET /api/latticeCustomPayslips:list?pageSize=50` → HTTP 200, có `PAY-2026-11-DRV01`, **0 bản ghi** của `driver2` (`PAY-2026-11-DRV02`) và **0 bản ghi** của `cuulong-agro`.
   - Gọi MCP `dxos_search_enterprise_context` bằng token `driver1` tìm `"PAY-2026-11-DRV02"` → **0 rò rỉ**.
2. **Scenario 2 — Field-Level Cost & Margin Redaction (`sales1.aqua@cuulong.local` vs `fin1.aqua@cuulong.local`):**
   - `sales1` đọc `latticeCustomProductCatalog:list` và `latticeCustomExportContracts:list` → HTTP 200, kiểm tra mọi row: `row.unitCost === undefined` và `row.grossMargin === undefined`!
   - Đối chiếu `fin1` đọc cùng 2 bảng → thấy `unitCost` và `grossMargin` là số hợp lệ (chứng minh field có dữ liệu nhưng đã bị ẩn với Sales!).
3. **Scenario 3 — Auditor Strict Read-Only (`audit1.aqua@cuulong.local`):**
   - `POST /api/latticeCustomInvoices:create` và `POST /api/latticeCustomQaDeviations:create` → PHẢI trả **HTTP 403**.
   - Kiểm tra profile `dxos-auditor` qua `dxosAi:listProfiles` (bằng root): 100% tool ghi (`dxos_execute_record_action`, `dxos_alarm_action`, `dxos_orchestrate_enterprise_case`, `dxos_memory_remember`, `dxos_memory_forget` và 12/12 Admin Builder tools) PHẢI có giá trị `"OFF"`.
   - Gọi MCP `tools/call` `dxos_execute_record_action` bằng token `audit1` → PHẢI bị từ chối (403 / tool denied).
4. **Scenario 4 — Non-Admin Architect & Admin Tool Block (`driver1.aqua@cuulong.local`):**
   - `GET /api/dxosAi:portalAgents?portalSlug=executive` bằng `driver1` → KHÔNG chứa `dxos-architect`.
   - `POST /api/dxosAi:saveProfile` và MCP `tools/call` `dxos_inspect_architecture` / `dxos_extend_collection_schema` bằng `driver1` → PHẢI bị chặn (`403` / `DXOS_ADMIN_REQUIRED`).
5. **Scenario 5 — ESS `:export` Exfiltration Guard (`driver1` & `plant1`):**
   - `POST /api/latticeCustomPayslips:export` bằng `driver1.aqua@cuulong.local` và `plant1.aqua@cuulong.local` → PHẢI trả **HTTP 403**.
6. **Scenario 6 — Cross-Tenant PG FORCE RLS + TableBlockModel Permission Sweep + Live DeepSeek Smoke Test:**
   - **RLS:** `director.aqua@cuulong.local` đọc `latticeCustomHarvestBatches`, `latticeCustomExportContracts`, `latticeCustomPayslips` → **0 bản ghi** chứa `HB-AG-2026-001`, `EXP-AG-2026-001`, `PAY-2026-11-AGDRV01` (và ngược lại `director.agro@cuulong.local` thấy **0 bản ghi** của `cuulong-aqua`).
   - **TableBlockModel Sweep:** Quét `GET /api/<collection>:list?pageSize=5` trên tất cả các collection hiển thị trong Portal của `root`, `director.aqua`, `driver1.aqua`, `sales1.aqua`, `hr1.aqua`, `fin1.aqua`, `audit1.aqua` → **0 lỗi 403 / 500**!
   - **Live DeepSeek Smoke Test** *(khi không truyền `--skip-llm`)*: Kiểm tra `GET /api/dxosAi:checkLlmHealth` + `GET /api/dxosAi:portalAgents` cho `driver1` (`dxos-hr-ess`), `qa.mgr` (`dxos-qa-haccp-mgr`), `audit1` (`dxos-auditor`) và gọi 1 smoke prompt thực tế hoặc kiểm tra MCP tool execution trả kết quả chính xác, 0 rò rỉ.

---

## 7. Unit Test Độc lập (`scripts/tests/cuulong-part-b-ai-workflows.test.mjs`)

Chạy được ngay không cần chờ Phần A hay Docker (`node --test scripts/tests/cuulong-part-b-ai-workflows.test.mjs`):
1. Validate cấu trúc `cuulong-ai-workflows-blueprint.json`: đúng 12 AI profiles, `dxos-auditor` có 100% tool ghi = `OFF`, `dxos-architect` chỉ cấp `['root','admin','ldx_admin']`, 6 LatticeFlow v2 DAG chỉ dùng 24 node hợp lệ & `sourceHandle`/`targetHandle`, 3 bảng DMN hợp lệ, 4 Approval policies đều có `allowSelfApproval: false` và `mode` ∈ `['sequential','parallel']`, 4 SLA policies chỉ nhắm vào `SLA_COLLECTIONS`, **0 chuỗi cấm Pure-OSI**.
2. Mock `fetch` kiểm chứng `provision-cuulong-ai-workflows.mjs` chạy 2 lần liên tiếp (idempotency), xử lý `409` trên Public Forms & Orion-LD Subscriptions, từ chối non-loopback `--origin`, và hỗ trợ `--dry-run` + `--only=...`.
3. Mock `fetch` kiểm chứng `verify-cuulong-aquaagro-security.mjs` trả `PASS` khi 6 kịch bản đạt chuẩn và trả `FAIL` ngay khi giả lập 1 kịch bản rò rỉ (`unitCost` lộ ra hoặc `:export` trả `200`).

---

## 8. Quy trình Chạy Kiểm chứng & Merge Cuối

### Trước khi mở PR Phần B (Hưng tự chạy độc lập):
```bash
node --test scripts/tests/cuulong-part-b-ai-workflows.test.mjs
node scripts/source-headers.mjs --check
node scripts/generate-sbom.mjs --check
pnpm pof:check
```

### Sau khi merge cả Phần A + Phần B (Chạy live End-to-End):
```bash
node scripts/provision-cuulong-core.mjs --origin=http://127.0.0.1:13000 --replace-demo-portals=true
node scripts/seed-cuulong-aquaagro-enterprise.mjs --origin=http://127.0.0.1:13000 --scale=full
node scripts/provision-cuulong-ai-workflows.mjs --origin=http://127.0.0.1:13000
node scripts/provision-cuulong-ai-workflows.mjs --origin=http://127.0.0.1:13000   # idempotency pass
node scripts/verify-cuulong-aquaagro-security.mjs --origin=http://127.0.0.1:13000
```
