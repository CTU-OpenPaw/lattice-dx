# A2 · Contract UC2 theo cấu hình nhóm

Đối chiếu ngày 05/12/2026 trên `update/version` tại `db81bf0`.
Lab A1 chạy `d0755c3`, project `lattice-native-clean-2311ce069062`,
org `native-ui-lab`. Commit bằng chứng A1 là `864c953`.

## Contract trong mã nguồn

| Bước | Thành phần và quyền | ID, kết quả và trạng thái |
|---|---|---|
| Nhận observation | Connector gọi `latticeIntegrations:receive`. Foundation kiểm membership, Asset và org. | Ghi `latticeIntegrationInbox`, trả inbox ID. Khóa chống lặp gồm source user, org và eventId. Cùng khóa nhưng đổi nội dung trả 409. Observation muộn được đánh dấu `late`. |
| Tạo case từ cảnh báo | Rule ghi cảnh báo vào hàng đợi. Sensor worker gọi `latticeIntegrations:receiveAlert`. Server kiểm Asset URN, org và `handlerId`. | Ghi `latticeIncidentCases`, trả `caseId`. Gửi lại cùng cảnh báo dùng lại case. |
| Chuyển sang n8n | Collection workflow native nhận inbox mới đúng org, `kind=observation`, `late=false`. Nhánh case dùng cấu hình `--case`. | HTTP node gửi `inboxId`/`assetId` hoặc `caseId` tới `POST /webhook/latticedx/uc2/observation` với Header Auth. |
| Đọc record và đề xuất | n8n gọi `proposalReceipt`, `record`, 9Router rồi `propose`. Agent đọc theo ACL và cần quyền tạo đề xuất trong org. | Dùng khóa `uc2-inbox-<inboxId>` hoặc `uc2-case-<caseId>`. Có receipt thì dùng lại. Proposal, evidence và fingerprint được ghi vào `latticeAgentProposals`. |
| Xác nhận đã xem | Workflow native lọc proposal theo org, `targetCollection=latticeAssets` và `state=proposed`. Reviewer phải khác người gửi. | Manual task ghi `reviewed` vào lịch sử workflow. |
| Duyệt và đóng case | Workflow native trên `latticeIncidentCases` kiểm org, người nhận và trạng thái. Task dùng `workflowManualTasks:listMine` và `workflowManualTasks:submit`. | Reviewer chuyển `open` sang `approved` hoặc `rejected`. Handler ghi `resolutionNote` để chuyển sang `resolved`. Reviewer ghi `closeNote` để chuyển sang `closed`. |

## Cấu hình quan sát trên lab

- PostgreSQL trả đúng một dòng khi lọc theo ID fixture A1 và ba collection UC2:
  `401333670445056`, `latticeRequests`, `enabled=true`, org `native-ui-lab`.
  Trong phạm vi truy vấn có 0 dòng cho `latticeIntegrationInbox`,
  `latticeAgentProposals` và `latticeIncidentCases`.
- Trên canvas `LatticeDX - UC2 Observation Review`, `Find Proposal Receipt`
  tra `latticeAssets` với `recordId = body.assetId` và khóa `uc2-inbox-<inboxId>`.
  Nhánh false của `Already Saved?` đi qua `Read Asset`, `Recommend`, `Save Proposal`.
  Export trong repo còn hỗ trợ chọn case theo `caseId`.
- Ba node gọi NocoBase trên canvas hiển thị host `uc2-native`. Export dùng
  `nocobase`. A1 đã kiểm kết nối đến `uc2-native-2311ce069062`.
  Việc hai alias trỏ cùng lab vẫn cần xác minh.
- `Recommend` dùng Header Auth và POST tới
  `http://model-router:20128/v1/chat/completions`, với `model=combo`,
  `stream=false`, `max_tokens=256`. User message lấy Asset từ
  `$json.data.record` và observation từ body của `Receive Observation`.
  System message yêu cầu gợi ý kiểm tra bảo trì ngắn bằng văn bản thuần.
- Chưa xác minh ID và phiên bản n8n đã publish, provider phía sau `combo`,
  execution gọi model thành công, subscription Orion thực tế và cập nhật
  Asset sau khi đóng case. Ảnh node ghi nhận cấu hình editor.
- Native NocoBase cung cấp collection trigger, manual task và lịch sử.
  Foundation cung cấp collections, ingress và proposal tools. Sensor worker
  xử lý cảnh báo; n8n điều phối lời gọi model.

## Nguồn đối chiếu

- [Contract tích hợp](../../docs/native-integration-tools.md)
- [Installer webhook](../../scripts/lib/uc2-inbox-workflow.mjs)
- [Sensor worker](../../scripts/run-native-sensor-alert.ts)
- [Export n8n](../../infra/config/n8n/uc2-observation-review.json)
- [Template workflow native](../../plugins/nocobase/plugin-lattice-foundation/src/server/native-process-template.js)
- [Bằng chứng A1](2026-12-04-a1-native-lab.md)
