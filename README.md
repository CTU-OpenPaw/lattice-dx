<!--
@file LatticeDX — Open Digital Enterprise Platform
@author CTU-OpenPaw
@copyright (C) 2026 CTU-OpenPaw
@license Apache-2.0
@see https://github.com/CTU-OpenPaw/lattice-dx
SPDX-License-Identifier: Apache-2.0
-->

<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-light.svg" />
  <img src="./docs/assets/hero-light.svg" alt="LatticeDX v0.4.3 — Nền tảng Hệ điều hành Doanh nghiệp Mở" width="100%" />
</picture>

<p>
  <strong>Tiếng Việt</strong> | <a href="./README.en.md">English</a>
</p>

<p>
  <a href="https://github.com/CTU-OpenPaw/lattice-dx/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/CTU-OpenPaw/lattice-dx/ci.yml?branch=main&style=flat-square&label=Check&color=047857" alt="Check" /></a>
  <a href="https://github.com/CTU-OpenPaw/lattice-dx/actions/workflows/codeql.yml"><img src="https://img.shields.io/github/actions/workflow/status/CTU-OpenPaw/lattice-dx/codeql.yml?branch=main&style=flat-square&label=CodeQL&color=2563EB" alt="CodeQL" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-44403C?style=flat-square" alt="License Apache-2.0" /></a>
  <a href="./docs/sbom-cyclonedx.json"><img src="https://img.shields.io/badge/SBOM-260%2F260%20Pure--OSI-0F766E?style=flat-square" alt="Pure-OSI SBOM 260/260" /></a>
  <a href="https://ctu-openpaw.github.io/lattice-docs/"><img src="https://img.shields.io/badge/Documentation-lattice--docs-D94E1F?style=flat-square" alt="Documentation" /></a>
  <a href="https://demo.trduypan3000.id.vn"><img src="https://img.shields.io/badge/Live%20Demo-demo.trduypan3000.id.vn-059669?style=flat-square" alt="Live Demo" /></a>
</p>

<p>
  <a href="https://demo.trduypan3000.id.vn"><strong>Live Demo</strong></a> ·
  <a href="https://ctu-openpaw.github.io/lattice-docs/">Tài liệu</a> ·
  <a href="#khởi-chạy-nhanh">Khởi chạy nhanh</a> ·
  <a href="#kiến-trúc-nền-tảng">Kiến trúc</a> ·
  <a href="#minh-chứng-năng-lực-builder--reference-showcase">Reference Showcase</a> ·
  <a href="https://github.com/CTU-OpenPaw/lattice-templates">Templates</a> ·
  <a href="https://github.com/CTU-OpenPaw/lattice-dx/discussions">Thảo luận</a>
</p>

</div>

**LatticeDX (`v0.4.3`)** là **nền tảng hệ điều hành doanh nghiệp mở (Open Enterprise OS / DX-OS Builder)** 100% Pure-OSI, cho phép doanh nghiệp tự dựng cổng nghiệp vụ đa vai trò, bảng dữ liệu động, quy trình tự động hóa DAG/DMN, lực lượng nhân sự AI và dữ liệu IIoT trên **7 plugin `Apache-2.0`** gắn vào runtime **`NocoBase 2.2.50`**. Mọi dữ liệu nghiệp vụ được bảo vệ bởi **Keycloak `26.8.2` Primary Enterprise SSO (OIDC + PKCE)** và cô lập đa tenant ngay ở tầng cơ sở dữ liệu với **56 bảng tĩnh PostgreSQL 16 `FORCE ROW LEVEL SECURITY`** (cùng mọi bảng động `latticeCustom*`) qua tham số phiên `app.current_org` và vai trò không đặc quyền `nocobase_app`.

> **Bản trải nghiệm trực tuyến công khai (Public Demo Sandbox — tách biệt hoàn toàn với môi trường chính):**
> - **Live Demo Sandbox (12 Portals + AI):** https://demo.trduypan3000.id.vn
> - **Keycloak Enterprise SSO:** https://auth.trduypan3000.id.vn
> - **Public Form mẫu (không cần đăng nhập):** https://demo.trduypan3000.id.vn/v/form/htx-dang-ky-thu-hoach
> - **Tự động khôi phục dữ liệu mẫu:** Riêng môi trường `demo.trduypan3000.id.vn` tự động reset database về trạng thái chuẩn sau **15 phút không có thao tác** (và định kỳ lúc `03:00` giờ VN) để mọi lượt trải nghiệm luôn sạch sẽ.

<details open>
<summary><strong>Tài khoản trải nghiệm công khai (Public Sandbox — tách biệt hoàn toàn với quản trị hệ thống)</strong></summary>

Mật khẩu chung cho 5 tài khoản sandbox bên dưới: **`LatticeDemo#2026`** *(chỉ áp dụng riêng trên sandbox `demo.trduypan3000.id.vn` tự reset, tách hoàn toàn với web chính)*.

| Vai trò thử nghiệm | Email đăng nhập | Tenant (PG16 `FORCE RLS`) | Phạm vi trải nghiệm |
|---|---|---|---|
| **Quản trị Builder Full** (`admin`) | `demo.admin@cuulong.local` | `cuulong-aqua` (Thủy sản) | Mở trọn bộ **DX-OS Admin Studio (11 Tab)**, **LatticeFlow v2 DAG**, **UI Editor kéo thả**, **AI Studio (`dxos-architect`)** & 12 Portals |
| **Giám đốc Tập đoàn** (`ldx_director`) | `demo.director@cuulong.local` | `cuulong-aqua` (Thủy sản) | Đủ **12 Portals**, Buồng lái KPI, Trợ lý AI (`150` đơn hàng) |
| **Trưởng QA / HACCP** (`ldx_qa_manager`) | `demo.qa@cuulong.local` | `cuulong-aqua` (Thủy sản) | 8 Portals QA/Sản xuất/Chuỗi lạnh & luồng phê duyệt |
| **Thủ kho Lạnh WMS** (`ldx_warehouse`) | `demo.warehouse@cuulong.local` | `cuulong-aqua` (Thủy sản) | 4 Portals Kho lạnh WMS / FEFO (kiểm chứng giới hạn quyền) |
| **Giám đốc Tenant 2** (`ldx_director`) | `demo.agro@cuulong.local` | `cuulong-agro` (Nông sản) | Đủ **12 Portals**, chỉ thấy dữ liệu `cuulong-agro` (`110` đơn hàng — chứng minh cô lập đa tenant `FORCE RLS`) |

</details>

---

## Năng lực Cốt lõi của Nền tảng Builder

| Phân hệ | Kiến trúc & Thành phần chính | Tài liệu |
| --- | --- | --- |
| **Multi-Portal & Giao diện Native v2** | 12 `Dxos*BlockModel`, 7 vai trò chuẩn + tạo vai trò `ldx_*` động không giới hạn, cổng nghiệp vụ `/p/*`, biểu mẫu công khai Zero-PII (`/v/form/:slug`) và Mobile Field PWA ngoại tuyến (`/v/mobile`) dùng IndexedDB outbox. | [Multi-Portal & Blocks](https://ctu-openpaw.github.io/lattice-docs/studio/native-blocks) |
| **LatticeFlow v2 DAG, DMN & OAuth2 Vault** | `LatticeFlow v2` thuần OSI (24 loại node / 6 nhóm trên `@xyflow/react`, `Draft/Publish`, `loopCursor` HITL), `Visual DMN` (`FIRST`, `UNIQUE`, `COLLECT`, `PRIORITY`), phê duyệt `M-of-N`, Standard Webhooks 2 chiều và **12 ứng dụng kết nối OAuth2 PKCE (`dxosVault:appCatalog`)**. | [LatticeFlow & DMN](https://ctu-openpaw.github.io/lattice-docs/automation/latticeflow-overview) |
| **AI Workforce & App Builder 2.0** | 7 Starter Profiles + nhân sự AI động theo phòng ban, **23 Unified Tools** có kiểm toán (gồm xuất file CSV/XLSX/PDF `dxos_export_report` & chứng từ `submit`/`cancel`), vòng đời `plan -> build -> patch -> rollback -> safe teardown`, cổng Streamable MCP (**27 MCP Tools** tại `/api/dxos-mcp`, `/api/dxos-mcp/it-ot`) và Google/LF A2A. | [AI Studio](https://ctu-openpaw.github.io/lattice-docs/ai/overview-and-profiles) |
| **Kho Tri thức P.A.R.A. & Hybrid RAG** | Không gian P.A.R.A., trích xuất PDF (`ToUnicode` tiếng Việt)/DOCX/XLSX/PPTX và OCR-to-Record, kết hợp chỉ mục `tsvector` tiếng Việt với `pgvector` HNSW theo công thức RRF (`k = 60`). | [P.A.R.A. Hybrid RAG](https://ctu-openpaw.github.io/lattice-docs/ai/para-knowledge-rag) |
| **IIoT Digital Twin & Chuỗi lạnh** | Mosquitto `2.0.21` DynSec/LWT, FIWARE Orion-LD `1.12.0` NGSI-LD 2 chiều, Node-RED `4.0.9` downlink, nhiệt độ động học Arrhenius MKT, WMS FEFO và ePOD ký số QR (`/v/track/:code`). | [IIoT Digital Twin](https://ctu-openpaw.github.io/lattice-docs/domains/iiot-digital-twin) |
| **Bảo mật Zero-Trust, SSO & RLS** | **Keycloak `26.8.2` Đăng nhập Chính & SSO (OIDC + PKCE `S256`)**, Caddy `2.10`, APISIX `3.19.0`, Valkey `8.1`, **56 bảng tĩnh PostgreSQL 16 `FORCE RLS`** (+ `latticeCustom*`), khóa `ldx_pat_*`, két bí mật `AES-256-GCM` và sổ cái `Ed25519` + Merkle. | [Multi-Tenancy RLS](https://ctu-openpaw.github.io/lattice-docs/architecture/multi-tenancy-rls) |

---

## Kiến trúc Nền tảng

<p align="center">
  <img src="./docs/assets/architecture-v042-vi.webp" alt="Kiến trúc Nền tảng LatticeDX v0.4.3 Pure-OSI" width="100%" />
  <br />
  <sub><em>Kiến trúc 4 tầng Pure-OSI (Tầng 3 Ứng dụng Nghiệp vụ &amp; Minh chứng Builder, Tầng 2 Trải nghiệm Người dùng &amp; Cấu hình, Tầng 1 Runtime Headless &amp; Dịch vụ Dùng chung, Dữ liệu Thuộc Dịch vụ &amp; Vận hành Xuyên suốt) cùng 5 Mẫu Tương tác Nền tảng (1–5) từ Keycloak Primary SSO &amp; biên Zero-Trust đến PostgreSQL 16 FORCE RLS. Khám phá sơ đồ tương tác tại <a href="https://ctu-openpaw.github.io/lattice-docs/architecture/overview">Trình khám phá Kiến trúc Nền tảng</a>.</em></sub>
</p>

---

## Kiến trúc Mô-đun 7 Plugin (`sdkProvidedByHost: true`)

Toàn bộ phần mở rộng nằm dưới `plugins/nocobase/*`, mang phiên bản `0.4.3`, giấy phép `Apache-2.0` và khai báo `"nocobase": { "sdkProvidedByHost": true }`. Nền tảng runtime `nocobase/nocobase:2.2.50` chạy tách biệt dưới dạng OCI container ngoài kho Git và bảo toàn nguyên vẹn ghi nhận Điều 5.2 NocoBase.

| Gói phần mềm | Phiên bản | Trách nhiệm chính | Tài liệu |
| --- | :---: | --- | --- |
| [`@latticedx/plugin-lattice-foundation`](plugins/nocobase/plugin-lattice-foundation/README.md) | `0.4.3` | 56 bảng tĩnh PostgreSQL 16 `FORCE RLS` (+ `latticeCustom*`, `app.current_org`), Multi-Portal, Mobile PWA, Public Forms, `dxosApprovals` (`M-of-N`), `dxosNotify`, `ldx_pat_*`, `dxosLedger` (`Ed25519` + Merkle), `dxosVault` (`AES-256-GCM`, 12 Connected Apps), CloudEvents `dxosEvents`, OpenAPI 3.1/AsyncAPI 3.0 và OTel/Prometheus. | [Architecture](https://ctu-openpaw.github.io/lattice-docs/architecture/plugin-system) |
| [`@latticedx/plugin-enterprise-auth`](plugins/nocobase/plugin-enterprise-auth/README.md) | `0.4.3` | **Keycloak `26.8.2` Primary Enterprise SSO** (OIDC + PKCE `S256`, `autoRedirect` kèm giao diện đăng nhập tùy biến `infra/keycloak/themes/lattice-dx/`, nút chuyển góc phải `Keycloak`, `/signin?local=1` dự phòng & OIDC `end_session_endpoint` sign-out), lưu trạng thái trên Valkey `8.1`, Backchannel Logout và đồng bộ nhóm sang vai trò chống leo thang quyền. | [Security Model](https://ctu-openpaw.github.io/lattice-docs/architecture/security-model) |
| [`@latticedx/plugin-dxos-para`](plugins/nocobase/plugin-dxos-para/README.md) | `0.4.3` | Kho tri thức P.A.R.A. (`latticeParaDocuments`, `latticeParaChunks`), trích xuất PDF/Office thuần Node.js, OCR-to-Record và Hybrid RAG `tsvector` + `pgvector` HNSW RRF. | [P.A.R.A. RAG](https://ctu-openpaw.github.io/lattice-docs/ai/para-knowledge-rag) |
| [`@latticedx/plugin-dxos-blocks`](plugins/nocobase/plugin-dxos-blocks/README.md) | `0.4.3` | 12 Native v2 `BlockModel`s (`DxosBiChartBlockModel`, `DxosWebGisBlockModel` dùng `maplibre-gl`, `DxosWmsOpsBlockModel`, `DxosKanbanScheduleBlockModel`), `dxosBroker` MQTT/Orion-LD và xuất báo cáo RBAC. | [Native Blocks](https://ctu-openpaw.github.io/lattice-docs/studio/native-blocks) |
| [`@latticedx/plugin-dxos-studio`](plugins/nocobase/plugin-dxos-studio/README.md) | `0.4.3` | Control Studio (11 tab Studio, 6 bảng điều phối quản trị, Visual DMN), LatticeFlow v2 (`@xyflow/react`, 24 node), OMS/WMS FEFO/ePOD, kết nối Standard Webhooks 2 chiều + 12 ứng dụng Vault OAuth2 PKCE, Custom Collections (`latticeCustom*`) + AST Formula và GitOps Solution Bundle v3. | [Control Studio & Flow](https://ctu-openpaw.github.io/lattice-docs/automation/latticeflow-overview) |
| [`@latticedx/plugin-dxos-ai`](plugins/nocobase/plugin-dxos-ai/README.md) | `0.4.3` | AI Studio với 7 Starter Profiles + nhân sự AI động, **23 Unified Tools** (kèm xuất file RBAC `dxos_export_report` CSV/XLSX/PDF & chứng từ `submit`/`cancel`), App Builder 2.0, Streamable MCP (**27 MCP Tools** tại `/api/dxos-mcp`, `/api/dxos-mcp/it-ot`), A2A (`/.well-known/agent-card.json`), Trace Waterfall, Eval Lab (`181/181`) và che PII tiếng Việt. | [AI Studio & MCP](https://ctu-openpaw.github.io/lattice-docs/ai/mcp-gateway) |
| [`@latticedx/plugin-action-bridge`](plugins/nocobase/action-bridge/README.md) | `0.4.3` | Cầu nối thực thi hành động (`dxActions`) và tương thích định tuyến giữa dịch vụ Fastify `@dx/api` với không gian `/lattice/*`. | [REST API](https://ctu-openpaw.github.io/lattice-docs/reference/rest-api) |

---

## Minh chứng Năng lực Builder — Reference Showcase

LatticeDX được thiết kế như một **nền tảng dựng hệ thống (DX-OS Builder)** áp dụng cho mọi lĩnh vực doanh nghiệp. Để minh chứng năng lực dựng ứng dụng đầu-cuối mà **không cần hardcode màn hình**, kho mã nguồn đi kèm một kịch bản tham chiếu cấp tập đoàn (**Cửu Long AquaAgro Group** — chế biến thủy sản & chuỗi lạnh xuất khẩu) được khởi tạo 100% qua chính các API Builder của nền tảng:

| Thành phần dựng từ Builder | Quy mô minh chứng | Cơ chế nền tảng thực thi |
| --- | :---: | --- |
| **Pháp nhân đa công ty (Multi-Tenant)** | `2` công ty con độc lập | Cô lập cứng qua PostgreSQL 16 `FORCE RLS` (`app.current_org`) |
| **Cổng nghiệp vụ & Trang tương tác** | `12` Portals · `184` Trang đa tab | Dựng động qua Multi-Portal Manager (`/p/*`) & 12 Native v2 BlockModels |
| **Lược đồ dữ liệu & Phân quyền** | `34` bảng `latticeCustom*` · `18` vai trò | Rich Schema Domain Builder (`FORCE RLS` tự động) & RBAC 3 lớp |
| **Lực lượng AI & Tự động hóa OAuth2** | `15` AI Employees · `13` mẫu (`26` luồng DAG) · `3` Public Forms | `latticeAiProfiles` (DeepSeek LLM + xuất CSV/XLSX/PDF) + LatticeFlow v2 + 4 quy trình OAuth2 PKCE Gmail/Sheets/Drive |
| **Dữ liệu vận hành liên kết** | `7,000+` bản ghi thực tế | WMS FEFO, IQF CMMS, WebGIS, QA/HACCP, CRM, Tài chính, OKR & ESS |

---

## Trình diễn Giao diện Sản phẩm

<table width="100%">
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-ai-studio-6plane.webp" alt="DX-OS AI Studio 6 Phân hệ và DeepSeek Live LLM" width="100%" />
      <br />
      <sub><strong>DX-OS AI Studio — Điều phối 6 Phân hệ &amp; DeepSeek Live</strong> — Quản trị 15 nhân sự AI động, 23 công cụ kiểm toán (kèm xuất báo cáo CSV/XLSX/PDF), 27 MCP Tools và Pure-OSI Event Bus.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-latticeflow-dag.webp" alt="LatticeFlow v2 DAG Studio và Kết nối OAuth2 Vault" width="100%" />
      <br />
      <sub><strong>LatticeFlow v2 DAG Studio &amp; OAuth2 Vault</strong> — Biên tập 24 loại node trên canvas <code>@xyflow/react</code>, tích hợp trực tiếp Google Drive / Gmail OAuth2 PKCE và Live Step Trace.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-app-builder-er.webp" alt="App Builder 2.0 và Sơ đồ ER Trực quan" width="100%" />
      <br />
      <sub><strong>App Builder 2.0 &amp; Visual ER</strong> — Sinh schema đa thực thể kèm PostgreSQL <code>FORCE RLS</code>, xem trước Plan-Diff và quay lui phiên bản an toàn.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-builder-cockpit.webp" alt="Minh chứng Builder — Buồng lái Chiến lược Đa Cổng" width="100%" />
      <br />
      <sub><strong>Builder Reference Showcase — Buồng lái Ban Giám đốc</strong> — Cổng điều hành đa tab kết hợp KPI thời gian thực, WebGIS và Biểu đồ BI dựng 100% không hardcode.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-logistics-bi-wms.webp" alt="Kho lạnh WMS FEFO, Arrhenius MKT và WebGIS" width="100%" />
      <br />
      <sub><strong>Kho lạnh WMS FEFO, MKT &amp; WebGIS</strong> — Điều phối 600+ lô tồn kho FEFO, phong tỏa tự động theo ngưỡng Arrhenius MKT và bản đồ chuỗi lạnh MapLibre.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-mobile-cmms.webp" alt="Nhà máy CMMS và Mobile Field PWA ngoại tuyến" width="100%" />
      <br />
      <sub><strong>Nhà máy CMMS &amp; Mobile Field PWA (<code>/v/mobile</code>)</strong> — Theo dõi dây chuyền sản xuất, lệnh bảo trì CMMS kèm ứng dụng hiện trường ngoại tuyến IndexedDB.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-dmn-hitl.webp" alt="Visual DMN và Hộp thư Phê duyệt HITL" width="100%" />
      <br />
      <sub><strong>Visual DMN &amp; Hộp thư HITL</strong> — Mô phỏng bảng quyết định FEEL zero-<code>eval</code> và phê duyệt tác vụ AI kèm diff trước/sau.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-public-tracking.webp" alt="Tra cứu Công khai Zero-PII và Xác thực Ed25519" width="100%" />
      <br />
      <sub><strong>Tra cứu Zero-PII &amp; Ed25519 PKI</strong> — Kiểm chứng chữ ký giao nhận ePOD công khai tại <code>/v/track/:code</code> mà không để lộ dữ liệu cá nhân.</sub>
    </td>
  </tr>
</table>

<details>
<summary>Xem chuỗi trình diễn nhanh toàn hệ thống (Animated Walkthrough)</summary>
<p align="center">
  <img src="./docs/assets/demo-walkthrough.webp" alt="LatticeDX v0.4.3 Walkthrough" width="100%" />
</p>
</details>

---

## Khởi chạy Nhanh

Yêu cầu hệ thống: **Node.js `24.x`** (`>=24 <25`), **pnpm `10.23.0`**, **Git**, **tar** và **Docker Engine / Docker Compose v2+**.

### 1. Clone mã nguồn và cài đặt phụ thuộc

```sh
git clone https://github.com/CTU-OpenPaw/lattice-dx.git
cd lattice-dx
pnpm install --frozen-lockfile
```

### 2. Khởi tạo tệp cấu hình môi trường

```sh
cp .env.example .env
```

*(Với môi trường production Zero-Trust sử dụng Caddy, APISIX, Keycloak Primary SSO và role không đặc quyền `nocobase_app`, tham khảo [`infra/compose/prod.env.example`](infra/compose/prod.env.example) và thay toàn bộ mật khẩu cục bộ trước khi vận hành.)*

### 3. Khởi động runtime cô lập

```sh
# Dựng runtime NocoBase 2.2.50 sạch cùng 7 plugin Apache-2.0 trên cổng 13014
pnpm native:clean --port=13014

# Hoặc khởi chạy cụm Compose Core + NocoBase (kèm Keycloak SSO)
docker compose --env-file .env -f infra/compose/core.yml -f infra/compose/nocobase.yml up -d
```

Sau khi khởi tạo xong, mở `http://localhost:13014` để truy cập không gian quản trị (`/admin/lattice-workspace`, `/admin/settings/dxos-ai`, `/admin/settings/dxos-studio`, `/admin/settings/workflow/automation`, `/admin/settings/multi-portal`) hoặc các cổng nghiệp vụ (`/p/*`, `/v/mobile`). Xem hướng dẫn chi tiết về các profile Compose (`iiot`, `integration`, `observability`, `pdf`) tại [Tài liệu Khởi chạy nhanh](https://ctu-openpaw.github.io/lattice-docs/getting-started/quickstart) và [Triển khai Production](https://ctu-openpaw.github.io/lattice-docs/getting-started/production-deployment).

<details>
<summary>Lệnh Build từ mã nguồn và Kiểm thử cục bộ</summary>

```sh
# Cài đặt phụ thuộc khóa lockfile cho enterprise-auth và build 7 plugin
npm ci --prefix plugins/nocobase/plugin-enterprise-auth --ignore-scripts --no-audit --no-fund
node plugins/nocobase/action-bridge/build.mjs
node plugins/nocobase/plugin-lattice-foundation/scripts/build.mjs
node plugins/nocobase/plugin-enterprise-auth/build.mjs
node plugins/nocobase/plugin-dxos-para/build.mjs
node plugins/nocobase/plugin-dxos-blocks/build.mjs
node plugins/nocobase/plugin-dxos-studio/build.mjs
node plugins/nocobase/plugin-dxos-ai/build.mjs

# Kiểm tra typecheck, test đơn vị/tích hợp, build và tuân thủ Pure-OSI
pnpm check
node scripts/source-headers.mjs --check
pnpm pof:check
pnpm release:sbom -- --check
node --test plugins/nocobase/*/tests/*.test.cjs scripts/tests/*.test.mjs tests/native-ui-fixture.test.mjs tests/nocobase-externals.test.mjs

# Xác minh nghiệm thu runtime cục bộ trên cổng 13014
pnpm acceptance:broker-automation-builder -- --origin=http://localhost:13014
```

</details>

---

## Hệ sinh thái, Nguồn mở & Ghi nhận NocoBase

| Kho mã nguồn | Vai trò | Giấy phép | Liên kết |
| --- | --- | :---: | --- |
| **`CTU-OpenPaw/lattice-dx`** | Nền tảng lõi DX-OS (`v0.4.3`): 7 plugin NocoBase, dịch vụ Fastify, worker, file-scanner và hạ tầng Compose khóa digest. | `Apache-2.0` | [Repository](https://github.com/CTU-OpenPaw/lattice-dx) |
| **`CTU-OpenPaw/lattice-docs`** | Cổng tài liệu kỹ thuật song ngữ (Tiếng Việt / English) dựng trên VitePress kèm sơ đồ kiến trúc tương tác. | `MIT` / `Apache-2.0` | [Live Docs](https://ctu-openpaw.github.io/lattice-docs/) · [Repo](https://github.com/CTU-OpenPaw/lattice-docs) |
| **`CTU-OpenPaw/lattice-templates`** | Thư viện mẫu Solution Bundle v3, LatticeFlow v2, DMN, Standard Webhooks, Public Forms và Business Packs đã làm sạch bí mật. | `Apache-2.0` | [Repository](https://github.com/CTU-OpenPaw/lattice-templates) |
| **`CTU-OpenPaw/.github`** | Hồ sơ tổ chức, chuẩn đóng góp cộng đồng và quy trình phản hồi bảo mật chung. | `Apache-2.0` | [Organization](https://github.com/CTU-OpenPaw) · [Repo](https://github.com/CTU-OpenPaw/.github) |

| Khía cạnh | Quy chuẩn & Chi tiết |
| --- | --- |
| Ranh giới Pure-OSI & Giấy phép | Toàn bộ mã nguồn gốc của LatticeDX phát hành theo [`Apache-2.0`](LICENSE). Kho Git và gói phát hành nguồn không nhúng submodule `upstream/nocobase`, không sử dụng `.gitmodules` và loại bỏ hoàn toàn phần mềm `BSL-1.1` (`260/260` thành phần SBOM CycloneDX 1.5 đã phân giải). Xem chi tiết tại [Tài liệu Nguồn mở & Tuân thủ](https://ctu-openpaw.github.io/lattice-docs/open-source/licensing), [`NOTICE`](NOTICE), [`COPYRIGHT.txt`](COPYRIGHT.txt) và danh mục giấy phép đầy đủ của toàn bộ `260` phụ thuộc tại [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md). |
| Ghi nhận NocoBase `2.2.50` (Điều 5.2) | Runtime host `nocobase/nocobase:2.2.50` được nạp độc lập dạng OCI container ngoài kho Git. Cả 7 plugin khai báo `"sdkProvidedByHost": true` và giữ nguyên ghi nhận `Powered by NocoBase` (`v2.2.50`, `https://www.nocobase.com`, `License settings`). Xem thêm tại [Third-Party & NocoBase Attribution](https://ctu-openpaw.github.io/lattice-docs/open-source/third-party-and-nocobase). |
| Đóng góp, DCO/CLA & Bảo mật | Tham khảo [`CONTRIBUTING.md`](CONTRIBUTING.md), [`DCO.md`](DCO.md) (DCO v1.1 + Inbound=Outbound CLA Điều 5 Apache-2.0), [`AUTHORS.md`](AUTHORS.md) và [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Mọi lỗ hổng bảo mật cần báo cáo riêng tư theo hướng dẫn tại [`SECURITY.md`](SECURITY.md) qua [GitHub Security Advisories](https://github.com/CTU-OpenPaw/lattice-dx/security/advisories/new). |
