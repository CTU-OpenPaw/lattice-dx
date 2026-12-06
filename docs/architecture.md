<!--
@file LatticeDX — Open Digital Enterprise Platform
@author CTU-OpenPaw
@copyright (C) 2026 CTU-OpenPaw
@license Apache-2.0
@see https://github.com/CTU-OpenPaw/lattice-dx
SPDX-License-Identifier: Apache-2.0
-->
# Kiến trúc Nền tảng LatticeDX DX-OS (`v0.4.3`)

**LatticeDX (`v0.4.3`)** là **Nền tảng Hệ điều hành Doanh nghiệp Mở (Open Enterprise Operating Platform — DX-OS Builder)** được thiết kế theo mô hình **4 tầng + 6 phân hệ** trên **7 plugin `Apache-2.0`** gắn độc lập vào host runtime **`NocoBase 2.2.50`** (`sdkProvidedByHost: true`). Toàn bộ cấu hình nghiệp vụ (schema động, Multi-Portal `/p/*`, biểu mẫu, phân quyền RBAC/RLS, DAG/DMN, lực lượng nhân sự AI và IIoT Digital Twin) được quản trị tập trung mà không cần hardcode màn hình ứng dụng.

<p align="center">
  <img src="./assets/architecture-v042-vi.webp" alt="Kiến trúc Nền tảng LatticeDX v0.4.3" width="100%" />
</p>

---

## 1. Phân tách 4 Tầng & 6 Phân hệ DX-OS

| Tầng / Phân hệ | Thành phần chính | Trách nhiệm kỹ thuật |
| --- | --- | --- |
| **Tầng 3 · Ứng dụng Nghiệp vụ Dạng Plug-in & Minh chứng Builder** | Cold-Chain WMS/FEFO/ePOD, IIoT Incidents & Digital Twin, CMMS/QA/Partner Claims, và các hệ thống dựng hoàn toàn bằng Builder (như **Reference Showcase Cửu Long AquaAgro**) | Các gói giải pháp nghiệp vụ cấu hình động, bật/tắt hoặc nhân bản đa tenant thông qua **GitOps Solution Bundle v3** và **App Builder 2.0**, không gắn cứng vào mã nguồn lõi. |
| **Tầng 2 · Trải nghiệm Người dùng & Cấu hình** | Cổng vai trò động (`/p/*`), Mobile Field PWA (`/v/mobile`), Public Forms (`/v/form/:slug`), Public Tracking (`/v/track/:code`), **Control Studio (11 Tabs)**, **12 Native v2 `Dxos*BlockModel`s**, **AI Workforce Studio** | Một giao diện hợp nhất theo chuẩn Swiss UI cho cả người dùng vận hành và quản trị viên; bảo toàn nhận diện **Điều 5.2 NocoBase** (`Powered by NocoBase`, `v2.2.50`, `https://www.nocobase.com`, `License settings`). |
| **Tầng 1 · Truy cập & Định danh (`Plane 1`)** | **Keycloak `26.8.2` (Đăng nhập Chính & SSO — OIDC + PKCE `S256`)**, `@latticedx/plugin-enterprise-auth`, Caddy `2.10`, Apache APISIX `3.19.0`, Valkey `8.1`, ClamAV `1.5.5` | Xác thực tập trung **Keycloak SSO** ánh xạ rõ sang người dùng/vai trò nội bộ (kèm Backchannel Logout và đăng nhập mật khẩu cục bộ làm dự phòng break-glass), bảo vệ biên TLS 1.3, rate-limiting trên Valkey và quét tệp cách ly. |
| **Tầng 1 · Môi trường Chạy & Lõi Nền tảng (`Plane 6`)** | Host OCI `nocobase/nocobase:2.2.50`, `@latticedx/plugin-lattice-foundation`, `@latticedx/plugin-action-bridge`, dịch vụ Fastify `@dx/api` (`/v1/*`) | Runtime lõi, **56 bảng tĩnh + mọi bảng động `latticeCustom*` bảo vệ bằng PostgreSQL 16 `FORCE ROW LEVEL SECURITY`** (`app.current_org` + role `nocobase_app`), PaaS API Keys (`ldx_pat_*`), Sổ cái `Ed25519` + Merkle, OpenAPI 3.1 / AsyncAPI 3.0 sống. |
| **Tầng 1 · Tự động hóa, Kết nối & IIoT (`Plane 2 & 3`)** | `@latticedx/plugin-dxos-studio`, **LatticeFlow v2** (`@xyflow/react`, 24 loại node / 6 nhóm, `Draft/Publish`, `loopCursor` HITL), **Visual DMN** (zero-`eval`), **Connector Vault OAuth2 PKCE (12 Connected Apps)**, CloudEvents 1.0 + Standard Webhooks HMAC, FIWARE Orion-LD `1.12.0`, Mosquitto `2.0.21` DynSec/LWT, Node-RED `4.0.9` | Tự động hóa sự kiện & quy trình **100% Pure-OSI** (không dùng workflow/IIoT engine nguồn hạn chế `BSL-1.1`), tích hợp 2 chiều OAuth2 PKCE (Gmail, Google Sheets, Google Drive, Zalo OA, Slack, GitHub, v.v.) và điều khiển Digital Twin 2 chiều có chặn HITL khi `|delta| > 2.0°C`. |
| **Tầng 1 · Trí tuệ & Tri thức Doanh nghiệp (`Plane 4 & 5`)** | `@latticedx/plugin-dxos-ai`, `@latticedx/plugin-dxos-para`, **7 Starter Profiles + Nhân sự AI Động**, **20+ Unified AI Tools**, **App Builder 2.0**, MCP 2 chiều (`/api/dxos-mcp`, `/api/dxos-mcp/it-ot`), Google/LF A2A (`/.well-known/agent-card.json`), **P.A.R.A. Hybrid RAG (`pgvector` HNSW + `tsvector` RRF)** | Tác tử AI thực thi có kiểm toán, che PII tiếng Việt, giới hạn hạn mức PostgreSQL, duyệt **HITL** cho thao tác ghi/điều khiển và dựng ứng dụng theo vòng đời `plan -> build -> patch -> rollback -> verify` không ghi thẳng thiếu kiểm soát lên production. |
| **Dữ liệu Thuộc Dịch vụ & Vận hành Xuyên suốt** | PostgreSQL `16` + `pgvector 0.8.1`, RustFS `1.0.6` (S3), Orion-LD + Valkey `8.1`, OTel GenAI (`latticeAiTraces`), Prometheus `v3.3.0`, Grafana OSS `11.5.8`, PITR WAL `.gz`, CycloneDX 1.5 SBOM (`260/260` Pure-OSI) | Tách biệt rõ quyền sở hữu lưu trữ giữa các dịch vụ, sao lưu PITR độc lập, quan sát 360° và kiểm toán chuỗi cung ứng nguồn mở tự động (`pnpm pof:check`, `pnpm release:sbom -- --check`). |

---

## 2. Năm Mẫu Tương tác Nền tảng (Platform Interaction Patterns)

1. **Yêu cầu ứng dụng (Application Request):** `Người dùng / Cổng (/p/*)` → `Keycloak SSO + Caddy/APISIX` → `NocoBase / API Nghiệp vụ` → `PostgreSQL 16 FORCE RLS` (kiểm soát đồng thời OIDC PKCE, RBAC 3 lớp và cô lập `app.current_org` ở tầng CSDL).
2. **Tích hợp ngoài (External Integration — Pure-OSI):** `Hệ thống ngoài / OAuth2` → `Webhook Bảo vệ (HMAC)` → `Event Bus / Connector Vault (12 Apps PKCE)` → `API Dịch vụ Cấp quyền (ldx_pat_*)`.
3. **Tự động theo ngữ cảnh (Context-Driven Automation):** `Mosquitto -> Node-RED` → `Broker NGSI-LD (Orion-LD)` --*(Thông báo thay đổi)*--> `Luật DMN & Arrhenius MKT` → `LatticeFlow v2 / Tác vụ CMMS`.
4. **Agent nghiệp vụ (Governed Business Agent):** `Người dùng / Luồng / MCP / A2A` → `Business Agent + P.A.R.A. Hybrid RAG` → `20+ Công cụ có Kiểm toán (PII/Quota)` → `API Dịch vụ Cấp quyền & Cổng duyệt HITL`.
5. **Dựng ứng dụng (Governed Application Builder):** `Builder · App Builder 2.0` → `Plan & Visual ER Diff Cô lập` → `Kiểm tra & Xem trước` → `Người duyệt` → `Xuất bản Bundle v3 / Rollback`.

---

## 3. Tài liệu Liên quan & Nghiệm thu

- [Ma trận Ánh xạ Kiến trúc 1-1 OLP PMNM 2026](olp-2026-architecture-matrix.md) — ánh xạ trực tiếp 50 điểm PoF + 50 điểm Kỹ thuật tới từng tệp mã nguồn, migration và kiểm thử.
- [Báo cáo Kỹ thuật & Hướng dẫn Vận hành Chi tiết](system-report-and-guide.md) — hướng dẫn build, cấu hình Multi-Portal, Keycloak SSO, LatticeFlow v2 và AI Workforce.
- [Kịch bản Trình diễn 15 phút (Demo Pack)](DEMO_PACK.md) & [Kịch bản Chung kết 15 phút](FINALS_15MIN_SCRIPT.md).
- [Cài sạch và thử native](native-clean-install.md) · [Workspace theo vai trò](native-workspace-roles.md) · [Sao lưu & Khôi phục toàn stack](stack-backup-and-recovery.md).
- [Nguồn, Giấy phép & SBOM CycloneDX 1.5](third-party.md) · [Đánh giá biên nguồn NocoBase](nocobase-source-review.md) · [Checklist PoF 50/50](oss-pof-compliance.md).
