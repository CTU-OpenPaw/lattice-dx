# Action runtime — bàn giao Duy → Hưng / Nhi

Ngày 12/10/2026. Đây là lát đầu của engine: catalog các action phía server và thực thi đồng bộ có kiểm tra quyền. Chưa có graph nối block, lịch chạy, journal action hoặc workflow tổng quát.

Đường xác thực cho block đã bổ sung ở [NocoBase action bridge](nocobase-action-auth.md): kết nối Keycloak bằng code + PKCE và proxy qua plugin server, chưa phải SSO.

## Chạy và kiểm chứng

```powershell
cd E:\pmnm2026
pnpm infra:up
pnpm identity:sync-local
pnpm test:actions
```

Gateway: `http://localhost:8080`. Script kiểm tra bằng Keycloak, Gateway và PostgreSQL thật, tạo một record và một task mỗi lần. Dữ liệu thử được giữ lại; không xóa volume. Cấu hình/password local công khai không dùng cho môi trường chia sẻ/production.

## Catalog cho Studio

`GET /v1/actions`, header `Authorization: Bearer <access_token>`.

```json
{
  "items": [
    {
      "id": "records.create",
      "version": 1,
      "title": "Tạo bản ghi",
      "requiredRole": "records:write",
      "inputSchema": {
        "type": "object",
        "additionalProperties": false,
        "required": ["title"],
        "properties": {
          "title": {"type": "string", "minLength": 1, "maxLength": 200, "pattern": "\\S"}
        }
      }
    }
  ]
}
```

Danh sách chỉ chứa action có dependency được cấu hình và caller có role phù hợp. Alice local nhìn thấy cả hai action; Bob local không có role tạo nên nhận `{items:[]}`. Catalog hỗ trợ UI, không thay việc kiểm tra quyền lúc thực thi. Registry hiện định nghĩa trong code server; không có API để người dùng upload handler hoặc thay requiredRole.

Giới hạn độ dài input action và REST create đếm Unicode code points theo JSON Schema (emoji tính một code point). Đây không phải giới hạn byte hay số ký tự hiển thị theo grapheme. [Create reliability](create-reliability.md) bổ sung optional Idempotency-Key và kết quả chống trùng dùng chung REST/action.

| Action | Role | Input bắt buộc | Kết quả |
| --- | --- | --- | --- |
| `records.create`, version 1 | `records:write` | `title`: chuỗi 1–200 ký tự, không toàn khoảng trắng | Record hiện có, gồm id/title/ownerId/organizationId/createdAt |
| `tasks.create`, version 1 | `tasks:assign` | `title` như trên; `assigneeId`: subject Keycloak, 1–100 ký tự, không toàn khoảng trắng | Task hiện có, gồm id/title/assigneeId/createdBy/organizationId/status/version |

`title` được trim. `assigneeId` là định danh opaque, giữ nguyên. Không nhận trường ngoài schema: ownerId/organizationId/createdBy không phải input của client. Scope lấy từ JWT đã xác minh. Task assignment kiểm tra active assignee đúng đơn vị qua directory admin snapshot; cần sync sau identity changes.

## Thực thi

`POST /v1/actions/records.create/run`, cùng bearer token, `Content-Type: application/json`:

```json
{"version":1,"input":{"title":"Bản ghi thử từ Studio"}}
```

HTTP 200:

```json
{
  "actionId":"records.create",
  "version":1,
  "status":"succeeded",
  "result":{
    "id":"<uuid>",
    "title":"Bản ghi thử từ Studio",
    "ownerId":"<subject>",
    "organizationId":"org-a",
    "createdAt":"<timestamp>"
  }
}
```

`POST /v1/actions/tasks.create/run`:

```json
{"version":1,"input":{"title":"Kiểm tra thiết bị","assigneeId":"<subject người nhận>"}}
```

Kết quả `status:"succeeded"` nói action đã tạo task thành công; **snapshot task lúc tạo là `pending`**, chưa được duyệt. `version` của action là phiên bản hợp đồng (1); `result.version` của task là phiên bản cập nhật task. Task có thể liên kết qua optional recordId đúng quyền owner/đơn vị; đọc trạng thái hiện tại bằng API task detail.

| HTTP | Client xử lý |
| --- | --- |
| 400 | Sửa input/envelope/version; không tự retry |
| 401 | Đăng nhập/lấy token hợp lệ qua cơ chế auth của client |
| 403 | Không có quyền hoặc thiếu scope đơn vị; không tự retry |
| 404 | Action ID không tồn tại |
| 413 | JSON vượt body limit API (16 KiB) |
| 429 | Gateway giới hạn lưu lượng |
| 503 | Thiếu cấu hình identity hoặc dependency của action |
| 500 / mất kết nối | Không khẳng định chưa ghi dữ liệu; kiểm tra trạng thái trước khi thử lại |

Lỗi dự kiến của API có `{error:string}`; Gateway/framework có thể có cấu trúc lỗi khác. Client dùng HTTP status, không phụ thuộc câu thông báo. Version sai hiện trả 400, không là cơ chế negotiation.

## Hưng: block NocoBase đầu tiên

1. Qua adapter phía server/BFF đã có identity hợp lệ, đọc catalog và chọn action.
2. Dựng form theo inputSchema, lưu `actionId`, `version` và mapping input trong cấu hình block.
3. Khi nhấn nút, gọi action, chặn bấm lặp khi đang chờ, hiển thị result/lỗi.
4. Không nhúng password Alice/admin vào browser. Dùng plugin server bridge theo [hướng dẫn xác thực](nocobase-action-auth.md). NocoBase login và Keycloak vẫn riêng; plugin chuyển tiếp token của tài khoản đã kết nối rõ ràng, chưa phải SSO.

## Nhi: connector webhook ngoài

External webhook / LatticeFlow v2 connector gọi cùng endpoint/envelope; cấu hình bearer credential trong Secrets Vault hoặc cấu hình connector được quản trị. Production cần danh tính dịch vụ đúng đơn vị và role giới hạn; không triển khai service-account tự chọn organization bằng body. Password grant `dx-local` chỉ dùng thử local, chưa phải phương án cấp credential production.

Chỉ bật retry khi client/connector giữ và truyền cùng Idempotency-Key cho cùng thao tác theo [create reliability](create-reliability.md). Nếu không gửi key, timeout sau khi server đã ghi rồi gọi lại vẫn có thể tạo bản sao. Đây là hợp đồng bàn giao cho external webhook connector.

## Phạm vi mở rộng

Các action tiếp theo đăng ký handler server, schema/version/role và kiểm thử quyền trước khi đưa vào catalog. Workflow hiện có block, audit và outbox riêng; xem [workflow blocks](workflow-blocks.md). Independent create hỗ trợ key theo hợp đồng trên, nhưng không có journal tổng quát cho mọi action hoặc điều phối graph tùy ý. Registry đồng bộ này chỉ cung cấp catalog và thực thi action được server cho phép.
