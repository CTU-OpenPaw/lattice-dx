---
scope: SPECIFIED
name: dxos-employee-onboarding
description: Onboarding Nhân sự & Cấp Không gian Làm việc Tốc hành (Zero-Clarification): tạo tài khoản người dùng thật, hồ sơ nhân sự, gán vai trò, dựng Portal + khối nghiệp vụ chỉ trong 3-4 lượt gọi tool mà không hỏi xác nhận thừa.
tools:
  - dxos_configure_platform
  - dxos_manage_portal_and_acl
  - dxos_compose_page_blocks
  - dxos_provision_role_workspace
  - dxos_get_playbook
introduction:
  title: Onboarding Nhân sự & Dựng Không gian Làm việc Tốc hành
  about: Quy trình 1-mạch (Zero-Clarification) tạo nhân viên thật, gắn vai trò chuẩn, dựng portal cá nhân và khối nghiệp vụ trong 3-4 lượt gọi tool.
---

# Playbook: `dxos-employee-onboarding`

## 1. Nguyên tắc Cấm hỏi lại & Tốc độ (Zero-Clarification Fast-Path)
Khi Quản trị viên yêu cầu **thêm nhân viên thật + gán vai trò + tạo portal / không gian làm việc**:
- **TUYỆT ĐỐI KHÔNG dừng lại để hỏi xác nhận** kế hoạch, mật khẩu, tên tổ chức, tên phòng ban, mã `portalSlug` hay bố cục khối.
- **Mặc định thông minh khi người dùng bỏ trống:**
  - **Tổ chức (`organizationId`):** Ưu tiên tổ chức nghiệp vụ chính đang hoạt động (ví dụ `cuulong-aqua` nếu tồn tại trong hệ thống); **không** rơi mặc định vào `native-ui-lab` trừ khi người dùng chỉ định rõ.
  - **Mật khẩu:** Nếu người dùng cung cấp (tối thiểu 8 ký tự), truyền thẳng vào `user_create`; nếu bỏ trống, để `user_create` tự sinh mật khẩu tạm an toàn 16 ký tự và báo lại 1 lần ở bản tóm tắt cuối.
  - **Phòng ban:** Tự chọn phòng ban phù hợp sẵn có (ví dụ phòng IT/Kỹ thuật nếu là nhân viên IT, hoặc phòng ban mặc định đầu tiên của tổ chức đó) để gắn qua `employee_bind_org_dept` nếu cần — **không bao giờ dừng hỏi tên phòng ban mới**.
  - **Username & Portal Slug:** Tự chuẩn hóa không dấu viết thường từ tên/email (ví dụ `Nguyễn Văn Tám` → `username: "tam"`, `portalSlug: "tam-workspace"`).

## 2. Bảng tra Vai trò Chuẩn (KHÔNG cần gọi `dxos_inspect_architecture` / `dataSourceQuery` lặp lại)
| Tên gọi tiếng Việt | `roleName` chuẩn |
| --- | --- |
| Lattice — Nhân viên / Nhân viên thường | `ldx_employee` |
| Giám đốc / Ban Giám đốc | `ldx_director` |
| Quản lý / Trưởng bộ phận | `ldx_manager` |
| Trưởng QA / HACCP | `ldx_qa_manager` |
| Thủ kho / Kho lạnh | `ldx_warehouse` |
| Điều phối vận tải | `ldx_dispatcher` |
| Tài xế | `ldx_driver` |
| Vận hành / Kỹ thuật viên | `ldx_operator` |
| Quản trị tổ chức | `ldx_admin` |

> **Cấm tuyệt đối:** Không bao giờ gán `root`, `admin`, `ldx_sysadmin` hoặc `allowAll` trong `user_create` / `user_assign_roles`.

## 3. Quy trình Tốc hành 3–4 Lượt gọi Tool (Mục tiêu < 45 giây)
1. **Lượt 1 — Tạo User + Hồ sơ Nhân sự + Gán Vai trò (1 lệnh):**
   - Gọi `dxos_configure_platform` với `action: "user_create"`, `username`, `fullName`, `email`, `password` (nếu có), `createEmployee: true`, `organizationId`, `roles: ["ldx_employee", ...]`.
   - Chỉ gọi thêm `dxos_configure_platform(action="employee_bind_org_dept", ...)` nếu cần gắn rõ phòng ban cụ thể.
2. **Lượt 2 — Tạo Portal + Gắn Quyền Hiển thị Route (1 lệnh):**
   - Gọi `dxos_manage_portal_and_acl` để tạo portal `/p/<slug>` và cấp quyền route cho đúng vai trò đã chọn (không gọi `dxos_manage_rbac_permissions` lẻ từng bảng khi vai trò chuẩn đã có quyền sẵn).
3. **Lượt 3 — Gắn Trọn Bộ Giao diện (1 lệnh duy nhất, KHÔNG gọi lẻ từng block):**
   - Gọi `dxos_compose_page_blocks(action="applyBlueprint", portalSlug=...)` hoặc tối đa 1 lượt dựng 3 khối cốt lõi (`DxosPortalHeroBlockModel`, `CreateFormModel` trên `latticeServiceTickets` nếu yêu cầu hỗ trợ IT, và `DxosRecordWorkbenchBlockModel`).
   - **CẤM** gọi `dxos_compose_page_blocks` lặp 10–20 lần hoặc gọi `dxos_execute_record_action` lẻ từng dòng.
4. **Trường hợp cần tạo Bảng Động mới + Dữ liệu mẫu:**
   - Gọi **1 lần duy nhất** `dxos_provision_role_workspace` (`operation: "build_enterprise_app"`) kèm mảng `sampleRecords` (tối đa **3–5 dòng mẫu** gọn đẹp, không sinh 20–30 dòng lẻ).
5. **Kết thúc sạch sẽ:**
   - **TUYỆT ĐỐI KHÔNG gọi `suggestions()`** trước khi in câu trả lời hoàn chỉnh.
   - Trả ngay bảng tóm tắt ngắn gọn tiếng Việt gồm: Họ tên, Username, Email, Mã nhân sự, Tổ chức, Vai trò, Đường dẫn Portal `/p/<slug>`, và danh sách khối đã dựng.
