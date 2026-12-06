# `@latticedx/plugin-dxos-para`

Plugin NocoBase `2.2.50` (`v0.4.3`, `Apache-2.0`, `sdkProvidedByHost: true`) cung cấp không gian lưu trữ tri thức, trích xuất tài liệu đa định dạng và **Hybrid RAG** chuẩn **P.A.R.A.** (*Projects, Areas, Resources, Archives*) thuộc tầng **`[H]` Nhân sự & Không gian làm việc** trong kiến trúc DX-OS.

## Thành phần cung cấp
- **Collection native `latticeParaDocuments` & `latticeParaChunks` (`uiManageable: true`):** Quản lý từ NocoBase Collection Manager và màn hình **`/admin/settings/dxos-para`**, bảo vệ cô lập đa tenant bằng PostgreSQL 16 `FORCE ROW LEVEL SECURITY` (`organizationId`) và ACL vai trò `ldx_*`.
- **Trích xuất Tài liệu Thuần Node.js & OCR-to-Record Autofill:** Giải mã PDF (hỗ trợ `ToUnicode` CMap UTF-8 tiếng Việt), DOCX, XLSX, PPTX (ZIP/XML an toàn `10MB`, chống XXE), trích trường tự động vào biểu mẫu qua `POST /api/latticePara:extractFormFields` (SSRF-safe `DX_OCR_ENDPOINT` + fallback ngoại tuyến).
- **Hybrid RAG `pgvector` HNSW + PostgreSQL FTS (RRF):** Kết hợp tìm kiếm ngữ nghĩa vector chiều linh hoạt (`8..8192`, migration `20261127000200`) với chỉ mục `tsvector` tiếng Việt theo công thức Reciprocal Rank Fusion (`k = 60`) qua `POST /api/latticePara:hybridSearch` & `reindex`, che PII đầu ra và chỉ lập chỉ mục bản ghi `status = 'active'`.
- **API thống kê `GET /api/latticePara:summary`:** Trả thống kê tài liệu theo 4 nhóm P.A.R.A. trong phạm vi tổ chức hiện hành.

## Giấy phép & Kiểm thử
- Giấy phép: `Apache-2.0` ([`LICENSE`](LICENSE)). Host NocoBase cung cấp SDK tại runtime (`sdkProvidedByHost: true`).
- Kiểm thử: `node --test plugins/nocobase/plugin-dxos-para/tests/*.test.cjs`
- Build: `node plugins/nocobase/plugin-dxos-para/build.mjs`
