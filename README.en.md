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
  <img src="./docs/assets/hero-light.svg" alt="LatticeDX v0.4.3 — Open Enterprise Operating Platform" width="100%" />
</picture>

<p>
  <a href="./README.md">Tiếng Việt</a> | <strong>English</strong>
</p>

<p>
  <a href="https://github.com/CTU-OpenPaw/lattice-dx/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/CTU-OpenPaw/lattice-dx/ci.yml?branch=main&style=flat-square&label=Check&color=047857" alt="Check" /></a>
  <a href="https://github.com/CTU-OpenPaw/lattice-dx/actions/workflows/codeql.yml"><img src="https://img.shields.io/github/actions/workflow/status/CTU-OpenPaw/lattice-dx/codeql.yml?branch=main&style=flat-square&label=CodeQL&color=2563EB" alt="CodeQL" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-44403C?style=flat-square" alt="License Apache-2.0" /></a>
  <a href="./docs/sbom-cyclonedx.json"><img src="https://img.shields.io/badge/SBOM-260%2F260%20Pure--OSI-0F766E?style=flat-square" alt="Pure-OSI SBOM 260/260" /></a>
  <a href="https://ctu-openpaw.github.io/lattice-docs/en/"><img src="https://img.shields.io/badge/Documentation-lattice--docs-D94E1F?style=flat-square" alt="Documentation" /></a>
  <a href="https://demo.trduypan3000.id.vn"><img src="https://img.shields.io/badge/Live%20Demo-demo.trduypan3000.id.vn-059669?style=flat-square" alt="Live Demo" /></a>
</p>

<p>
  <a href="https://demo.trduypan3000.id.vn"><strong>Live Demo</strong></a> ·
  <a href="https://ctu-openpaw.github.io/lattice-docs/en/">Documentation</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#platform-architecture">Architecture</a> ·
  <a href="#builder-reference-showcase">Reference Showcase</a> ·
  <a href="https://github.com/CTU-OpenPaw/lattice-templates">Templates</a> ·
  <a href="https://github.com/CTU-OpenPaw/lattice-dx/discussions">Discussions</a>
</p>

</div>

**LatticeDX (`v0.4.3`)** is a **100% Pure-OSI Open Enterprise Operating Platform (DX-OS Builder)** built as **seven `Apache-2.0` plugins** for the **`NocoBase 2.2.50`** runtime. It empowers organizations to compose role-scoped multi-portal applications, dynamic schemas, Pure-OSI DAG/DMN workflows, governed AI workforces, and IIoT digital twins without hardcoding screens. Access is unified via **Keycloak `26.8.2` Primary Enterprise SSO (OIDC + PKCE)**, and multi-tenant isolation is enforced directly inside PostgreSQL 16 across **56 static `FORCE ROW LEVEL SECURITY` tables** (plus dynamic `latticeCustom*` tables) under transaction-local `app.current_org` and the non-superuser `nocobase_app` role.

> **Live Public Demo Sandbox (isolated from the main production environment):**
> - **Live Demo Sandbox (12 Portals + AI):** https://demo.trduypan3000.id.vn
> - **Keycloak Enterprise SSO:** https://auth.trduypan3000.id.vn
> - **Sample Public Form (no login required):** https://demo.trduypan3000.id.vn/v/form/htx-dang-ky-thu-hoach
> - **Automatic Sandbox Reset:** `demo.trduypan3000.id.vn` automatically restores its isolated database to the clean golden snapshot after **15 minutes of inactivity** (plus a nightly reset at `03:00 UTC+7`).

<details open>
<summary><strong>Public Sandbox Demo Accounts (isolated from host root/internal credentials)</strong></summary>

Shared password for the 5 public sandbox accounts below: **`LatticeDemo#2026`** *(scoped strictly to the auto-resetting `demo.trduypan3000.id.vn` sandbox, completely isolated from production)*.

| Role | Sign-in Email | Tenant (PG16 `FORCE RLS`) | Scope |
|---|---|---|---|
| **Full Platform Builder** (`admin`) | `demo.admin@cuulong.local` | `cuulong-aqua` (Seafood) | Full **DX-OS Admin Studio (11 Tabs)**, **LatticeFlow v2 DAG**, **UI Editor**, **AI Studio (`dxos-architect`)** & all 12 Portals |
| **Group Director** (`ldx_director`) | `demo.director@cuulong.local` | `cuulong-aqua` (Seafood) | All **12 Portals**, Executive KPIs, AI Assistants (`150` orders) |
| **QA / HACCP Manager** (`ldx_qa_manager`) | `demo.qa@cuulong.local` | `cuulong-aqua` (Seafood) | 8 Portals for QA/Production/Cold-chain & approvals |
| **Cold-Storage WMS** (`ldx_warehouse`) | `demo.warehouse@cuulong.local` | `cuulong-aqua` (Seafood) | 4 Portals for WMS / FEFO (least-privilege RBAC verification) |
| **Tenant 2 Director** (`ldx_director`) | `demo.agro@cuulong.local` | `cuulong-agro` (Agri-Produce) | All **12 Portals**, strictly scoped to `cuulong-agro` (`110` orders — live `FORCE RLS` isolation) |

</details>

---

## Core Platform Capabilities

| Domain | Architecture & Key Modules | Reference |
| --- | --- | --- |
| **Multi-Portal & Native v2 UI** | 12 `Dxos*BlockModel`s, 7 starter + unlimited dynamic `ldx_*` roles, `/p/*` operational portals, zero-PII public forms (`/v/form/:slug`), and an offline Mobile Field PWA (`/v/mobile`) backed by an IndexedDB outbox. | [Multi-Portal & Blocks](https://ctu-openpaw.github.io/lattice-docs/en/studio/native-blocks) |
| **LatticeFlow v2 DAG, DMN & OAuth2 Vault** | Pure-OSI `LatticeFlow v2` (24 node types / 6 groups on `@xyflow/react`, `Draft/Publish` versioning, durable `loopCursor` HITL), zero-`eval` `Visual DMN` (`FIRST`, `UNIQUE`, `COLLECT`, `PRIORITY`), `M-of-N` approvals, bidirectional Standard Webhooks, and **12 OAuth2 PKCE Connected Apps (`dxosVault:appCatalog`)**. | [LatticeFlow & DMN](https://ctu-openpaw.github.io/lattice-docs/en/automation/latticeflow-overview) |
| **AI Workforce & App Builder 2.0** | 7 Starter Profiles + dynamic departmental AI employees, **23 audited Unified Tools** (including governed CSV/XLSX/PDF `dxos_export_report` & voucher `submit`/`cancel`), `plan -> build -> patch -> rollback -> safe teardown` app lifecycle, Streamable MCP gateway (**27 MCP Tools** across `/api/dxos-mcp`, `/api/dxos-mcp/it-ot`), and Google/LF A2A protocol. | [AI Studio](https://ctu-openpaw.github.io/lattice-docs/en/ai/overview-and-profiles) |
| **P.A.R.A. Vault & Hybrid RAG** | P.A.R.A. knowledge spaces, pure Node.js PDF (`ToUnicode` Vietnamese)/DOCX/XLSX/PPTX extraction, OCR-to-Record autofill, and hybrid `tsvector` + `pgvector` HNSW search with RRF fusion (`k = 60`). | [P.A.R.A. Hybrid RAG](https://ctu-openpaw.github.io/lattice-docs/en/ai/para-knowledge-rag) |
| **IIoT Digital Twin & Cold-Chain** | Mosquitto `2.0.21` DynSec/LWT, FIWARE Orion-LD `1.12.0` 2-way NGSI-LD, Node-RED `4.0.9` downlink, Arrhenius MKT calculations, FEFO WMS, and Ed25519 QR ePOD tracking (`/v/track/:code`). | [IIoT Digital Twin](https://ctu-openpaw.github.io/lattice-docs/en/domains/iiot-digital-twin) |
| **Zero-Trust Security, SSO & RLS** | **Keycloak `26.8.2` Primary Enterprise SSO (OIDC + PKCE `S256`)**, Caddy `2.10`, APISIX `3.19.0`, Valkey `8.1`, **56 static PG16 `FORCE RLS` tables** (+ `latticeCustom*`), scoped `ldx_pat_*` API keys, `AES-256-GCM` vault, and `Ed25519` + Merkle ledger. | [Multi-Tenancy RLS](https://ctu-openpaw.github.io/lattice-docs/en/architecture/multi-tenancy-rls) |

---

## Platform Architecture

<p align="center">
  <img src="./docs/assets/architecture-v042-en.webp" alt="LatticeDX v0.4.3 Pure-OSI Platform Architecture" width="100%" />
  <br />
  <sub><em>4-tier Pure-OSI architecture (Tier 3 Pluggable Business Applications &amp; Builder Showcase, Tier 2 User &amp; Configuration Experience, Tier 1 Headless Runtime &amp; Shared Services, Service-owned Data &amp; Cross-cutting Operations) and 5 canonical Platform Interaction Patterns (1–5) from Keycloak Primary SSO &amp; Zero-Trust edge down to PostgreSQL 16 FORCE RLS. Explore interactively in the <a href="https://ctu-openpaw.github.io/lattice-docs/en/architecture/overview">Platform Architecture Explorer</a>.</em></sub>
</p>

---

## 7-Plugin Modular Core (`sdkProvidedByHost: true`)

All first-party extensions live under `plugins/nocobase/*`, carry version `0.4.3` under `Apache-2.0`, and declare `"nocobase": { "sdkProvidedByHost": true }`. The `nocobase/nocobase:2.2.50` host runs externally as an OCI container outside the Git repository with NocoBase Clause 5.2 attribution preserved.

| Package | Version | Responsibilities | Docs |
| --- | :---: | --- | --- |
| [`@latticedx/plugin-lattice-foundation`](plugins/nocobase/plugin-lattice-foundation/README.md) | `0.4.3` | 56 static PG16 `FORCE RLS` tables (+ `latticeCustom*`, `app.current_org`), Multi-Portal, Mobile PWA, Public Forms, `dxosApprovals` (`M-of-N`), `dxosNotify`, `ldx_pat_*` keys, `dxosLedger` (`Ed25519` + Merkle), `dxosVault` (`AES-256-GCM`, 12 Connected Apps), CloudEvents `dxosEvents`, OpenAPI 3.1/AsyncAPI 3.0, and OTel/Prometheus. | [Architecture](https://ctu-openpaw.github.io/lattice-docs/en/architecture/plugin-system) |
| [`@latticedx/plugin-enterprise-auth`](plugins/nocobase/plugin-enterprise-auth/README.md) | `0.4.3` | **Keycloak `26.8.2` Primary Enterprise SSO** (OIDC + PKCE `S256`, `autoRedirect` with custom LatticeDX login theme `infra/keycloak/themes/lattice-dx/`, corner `Keycloak` switcher, `/signin?local=1` break-glass & OIDC `end_session_endpoint` sign-out), Valkey `8.1` session state, Backchannel Logout, and anti-escalation group-to-role sync. | [Security Model](https://ctu-openpaw.github.io/lattice-docs/en/architecture/security-model) |
| [`@latticedx/plugin-dxos-para`](plugins/nocobase/plugin-dxos-para/README.md) | `0.4.3` | P.A.R.A. vault (`latticeParaDocuments`, `latticeParaChunks`), pure Node.js PDF/Office extraction, OCR-to-Record autofill, and `tsvector` + `pgvector` HNSW RRF hybrid RAG. | [P.A.R.A. RAG](https://ctu-openpaw.github.io/lattice-docs/en/ai/para-knowledge-rag) |
| [`@latticedx/plugin-dxos-blocks`](plugins/nocobase/plugin-dxos-blocks/README.md) | `0.4.3` | 12 Native v2 `BlockModel`s (`DxosBiChartBlockModel`, `DxosWebGisBlockModel` via `maplibre-gl`, `DxosWmsOpsBlockModel`, `DxosKanbanScheduleBlockModel`), `dxosBroker` MQTT/Orion-LD, and RBAC exports. | [Native Blocks](https://ctu-openpaw.github.io/lattice-docs/en/studio/native-blocks) |
| [`@latticedx/plugin-dxos-studio`](plugins/nocobase/plugin-dxos-studio/README.md) | `0.4.3` | Control Studio (11 Studio tabs, 6 governance consoles, Visual DMN), LatticeFlow v2 (`@xyflow/react`, 24 nodes), OMS/WMS FEFO/ePOD, bidirectional Standard Webhooks + 12 Vault OAuth2 PKCE apps, Custom Collections (`latticeCustom*`) + AST formulas, and GitOps Solution Bundle v3. | [Control Studio & Flow](https://ctu-openpaw.github.io/lattice-docs/en/automation/latticeflow-overview) |
| [`@latticedx/plugin-dxos-ai`](plugins/nocobase/plugin-dxos-ai/README.md) | `0.4.3` | AI Studio with 7 Starter Profiles + dynamic AI workforce, **23 Unified Tools** (including governed RBAC `dxos_export_report` CSV/XLSX/PDF & voucher `submit`/`cancel`), App Builder 2.0, Streamable MCP (**27 MCP Tools** across `/api/dxos-mcp`, `/api/dxos-mcp/it-ot`), A2A (`/.well-known/agent-card.json`), Trace Waterfall, Eval Lab (`181/181`), and PII redaction. | [AI Studio & MCP](https://ctu-openpaw.github.io/lattice-docs/en/ai/mcp-gateway) |
| [`@latticedx/plugin-action-bridge`](plugins/nocobase/action-bridge/README.md) | `0.4.3` | Action execution proxy (`dxActions`) and workflow compatibility bridge between Fastify `@dx/api` and `/lattice/*` routes. | [REST API](https://ctu-openpaw.github.io/lattice-docs/en/reference/rest-api) |

---

## Builder Reference Showcase

LatticeDX is a general-purpose **DX-OS Builder Platform**. To demonstrate what the Builder can assemble end-to-end with **zero hardcoded domain screens**, the repository ships an optional multi-subsidiary enterprise reference use case (**Cửu Long AquaAgro Group** — seafood processing & cold-chain export), composed purely through LatticeDX Builder APIs:

| Builder Artifact | Reference Scale | Underlying Platform Engine |
| --- | :---: | --- |
| **Multi-Tenant Subsidiaries** | `2` isolated legal entities | PostgreSQL 16 `FORCE ROW LEVEL SECURITY` (`app.current_org`) |
| **Role Portals & Multi-Tab Pages** | `12` Portals · `184` Interactive Pages | Dynamic Multi-Portal Manager (`/p/*`) & 12 Native v2 BlockModels |
| **Dynamic Schema & RBAC** | `34` `latticeCustom*` tables · `18` roles | Rich Schema Domain Builder (auto `FORCE RLS`) & 3-layer RBAC |
| **AI Workforce & OAuth2 Flows** | `15` AI Employees · `13` templates (`26` org DAGs) · `3` Public Forms | `latticeAiProfiles` (DeepSeek LLM + CSV/XLSX/PDF exports) + LatticeFlow v2 + 4 OAuth2 PKCE Gmail/Sheets/Drive automations |
| **Linked Operational Records** | `7,000+` realistic records | FEFO WMS, IQF CMMS, WebGIS, QA/HACCP, CRM, Finance, OKR & ESS |

---

## Product Showcase

<table width="100%">
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-ai-studio-6plane.webp" alt="DX-OS AI Studio 6-Plane Control and Live DeepSeek LLM" width="100%" />
      <br />
      <sub><strong>DX-OS AI Studio — 6-Plane Control &amp; Live DeepSeek LLM</strong> — Govern 15 dynamic AI employees, 23 audited tools (with CSV/XLSX/PDF export), 27 MCP tools, and Pure-OSI Event Bus.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-latticeflow-dag.webp" alt="LatticeFlow v2 DAG Studio and OAuth2 Vault" width="100%" />
      <br />
      <sub><strong>LatticeFlow v2 DAG Studio &amp; OAuth2 Vault</strong> — Author 24 node types on a <code>@xyflow/react</code> canvas with native Google Drive / Gmail OAuth2 PKCE and Live Step Trace.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-app-builder-er.webp" alt="App Builder 2.0 and Visual ER Graph" width="100%" />
      <br />
      <sub><strong>App Builder 2.0 &amp; Visual ER</strong> — Generate multi-entity schemas with PostgreSQL <code>FORCE RLS</code>, inspect Plan-Diffs, and roll back versions safely.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-builder-cockpit.webp" alt="Builder Reference Showcase — Multi-Portal Executive Cockpit" width="100%" />
      <br />
      <sub><strong>Builder Reference Showcase — Executive Cockpit</strong> — Multi-tab leadership workspace uniting live KPIs, WebGIS, and BI charts built 100% through the Builder.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-logistics-bi-wms.webp" alt="Cold-Chain WMS FEFO, Arrhenius MKT and WebGIS" width="100%" />
      <br />
      <sub><strong>Cold-Chain WMS FEFO, MKT &amp; WebGIS</strong> — Manage 600+ FEFO inventory lots, Arrhenius MKT quarantine holds, and MapLibre cold-chain monitoring.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-mobile-cmms.webp" alt="Factory CMMS Cockpit and Offline Mobile Field PWA" width="100%" />
      <br />
      <sub><strong>Factory CMMS &amp; Offline Mobile Field PWA (<code>/v/mobile</code>)</strong> — Track production runs and CMMS orders alongside an IndexedDB offline-first field app.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-dmn-hitl.webp" alt="Visual DMN Engine and Unified HITL Approval Inbox" width="100%" />
      <br />
      <sub><strong>Visual DMN &amp; Unified HITL Inbox</strong> — Simulate zero-<code>eval</code> FEEL decision tables and review AI proposals with before/after field diffs.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="./docs/assets/showcase-public-tracking.webp" alt="Public Zero-PII QR Tracking and Ed25519 Verification" width="100%" />
      <br />
      <sub><strong>Zero-PII Tracking &amp; Ed25519 PKI</strong> — Verify ePOD delivery signatures publicly at <code>/v/track/:code</code> without exposing personal data.</sub>
    </td>
  </tr>
</table>

<details>
<summary>Watch Animated Platform Walkthrough</summary>
<p align="center">
  <img src="./docs/assets/demo-walkthrough.webp" alt="LatticeDX v0.4.3 Walkthrough" width="100%" />
</p>
</details>

---

## Quick Start

Prerequisites: **Node.js `24.x`** (`>=24 <25`), **pnpm `10.23.0`**, **Git**, **tar**, and **Docker Engine / Docker Compose v2+**.

### 1. Clone and install workspace dependencies

```sh
git clone https://github.com/CTU-OpenPaw/lattice-dx.git
cd lattice-dx
pnpm install --frozen-lockfile
```

### 2. Configure environment variables

```sh
cp .env.example .env
```

*(For Zero-Trust production deployments with Caddy, APISIX, Keycloak Primary SSO, and the non-superuser `nocobase_app` role, start from [`infra/compose/prod.env.example`](infra/compose/prod.env.example) and replace all local fixture credentials.)*

### 3. Boot an isolated runtime

```sh
# Boot a clean NocoBase 2.2.50 host with all 7 Apache-2.0 plugins on port 13014
pnpm native:clean --port=13014

# Or start the Core + NocoBase Compose stack (with Keycloak SSO)
docker compose --env-file .env -f infra/compose/core.yml -f infra/compose/nocobase.yml up -d
```

Open `http://localhost:13014` to access the admin studios (`/admin/lattice-workspace`, `/admin/settings/dxos-ai`, `/admin/settings/dxos-studio`, `/admin/settings/workflow/automation`, `/admin/settings/multi-portal`) and operational portals (`/p/*`, `/v/mobile`). Full Compose profiles (`iiot`, `integration`, `observability`, `pdf`) are documented in the [Quick Start Guide](https://ctu-openpaw.github.io/lattice-docs/en/getting-started/quickstart) and [Production Deployment Guide](https://ctu-openpaw.github.io/lattice-docs/en/getting-started/production-deployment).

<details>
<summary>Source Build &amp; Verification Commands</summary>

```sh
# Install locked enterprise-auth dependency and build all 7 plugins
npm ci --prefix plugins/nocobase/plugin-enterprise-auth --ignore-scripts --no-audit --no-fund
node plugins/nocobase/action-bridge/build.mjs
node plugins/nocobase/plugin-lattice-foundation/scripts/build.mjs
node plugins/nocobase/plugin-enterprise-auth/build.mjs
node plugins/nocobase/plugin-dxos-para/build.mjs
node plugins/nocobase/plugin-dxos-blocks/build.mjs
node plugins/nocobase/plugin-dxos-studio/build.mjs
node plugins/nocobase/plugin-dxos-ai/build.mjs

# Run typecheck, unit/integration suites, build, and Pure-OSI gates
pnpm check
node scripts/source-headers.mjs --check
pnpm pof:check
pnpm release:sbom -- --check
node --test plugins/nocobase/*/tests/*.test.cjs scripts/tests/*.test.mjs tests/native-ui-fixture.test.mjs tests/nocobase-externals.test.mjs
```

</details>

---

## Ecosystem, Open Source & Attribution

| Repository | Role | License | Links |
| --- | --- | :---: | --- |
| **`CTU-OpenPaw/lattice-dx`** | Core DX-OS platform (`v0.4.3`): 7 NocoBase plugins, Fastify API, worker, file scanner, and digest-pinned Compose stacks. | `Apache-2.0` | [Repository](https://github.com/CTU-OpenPaw/lattice-dx) |
| **`CTU-OpenPaw/lattice-docs`** | Bilingual technical documentation portal (Vietnamese / English) built with VitePress and interactive architecture diagrams. | `MIT` / `Apache-2.0` | [Live Docs](https://ctu-openpaw.github.io/lattice-docs/en/) · [Repo](https://github.com/CTU-OpenPaw/lattice-docs) |
| **`CTU-OpenPaw/lattice-templates`** | Sanitized Solution Bundle v3, LatticeFlow v2, DMN, Standard Webhooks, Public Forms, and Business Pack template library. | `Apache-2.0` | [Repository](https://github.com/CTU-OpenPaw/lattice-templates) |
| **`CTU-OpenPaw/.github`** | Organization profile, community health baselines, and cross-repository governance. | `Apache-2.0` | [Organization](https://github.com/CTU-OpenPaw) · [Repo](https://github.com/CTU-OpenPaw/.github) |

| Aspect | Standard & Details |
| --- | --- |
| Pure-OSI Boundary & Licensing | All original LatticeDX source code is licensed under [`Apache-2.0`](LICENSE). The Git repository and source release tarballs contain zero `upstream/nocobase` submodules, zero `.gitmodules`, and zero `BSL-1.1` dependencies (`260/260` resolved CycloneDX 1.5 SBOM components). See [Licensing & Pure-OSI Policy](https://ctu-openpaw.github.io/lattice-docs/en/open-source/licensing), [`NOTICE`](NOTICE), [`COPYRIGHT.txt`](COPYRIGHT.txt), and full 260-component attribution in [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md). |
| NocoBase `2.2.50` Clause 5.2 Attribution | The `nocobase/nocobase:2.2.50` host runs solely as an external OCI container outside the Git tree. All seven plugins declare `"sdkProvidedByHost": true` and preserve `Powered by NocoBase` (`v2.2.50`, `https://www.nocobase.com`, `License settings`). See [Third-Party & NocoBase Attribution](https://ctu-openpaw.github.io/lattice-docs/en/open-source/third-party-and-nocobase). |
| Contributing, DCO/CLA & Security | Review [`CONTRIBUTING.md`](CONTRIBUTING.md), [`DCO.md`](DCO.md) (DCO v1.1 + Apache-2.0 Section 5 Inbound=Outbound CLA), [`AUTHORS.md`](AUTHORS.md), and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Report security issues privately per [`SECURITY.md`](SECURITY.md) via [GitHub Security Advisories](https://github.com/CTU-OpenPaw/lattice-dx/security/advisories/new). |
