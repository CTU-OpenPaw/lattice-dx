/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { redactPiiText, redactPiiDeep, replaceSecretKvPairs, normalizeTokenUsage } = require('./ai-governance');
const { runWithTenantRls, runWithSystemRlsBypass, runInRlsSavepoint } = require('./ai-rls');

const LEGACY_WORKFLOW_TASKS_TOOL = ['dxos_my_tasks_co', 'pilot'].join('');
const CANONICAL_WORKFLOW_TASKS_TOOL = 'dxos_my_workflow_tasks';

function normalizeToolPermissionsMap(rawPerms) {
  let parsed = rawPerms;
  if (typeof parsed === 'string' && parsed.trim().startsWith('{')) {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const out = {};
  for (const [rawKey, modeVal] of Object.entries(parsed)) {
    const trimmed = String(rawKey || '').trim();
    if (!trimmed || trimmed === LEGACY_WORKFLOW_TASKS_TOOL) continue;
    out[trimmed] = modeVal;
  }
  if (
    Object.prototype.hasOwnProperty.call(parsed, LEGACY_WORKFLOW_TASKS_TOOL)
    && !Object.prototype.hasOwnProperty.call(out, CANONICAL_WORKFLOW_TASKS_TOOL)
  ) {
    out[CANONICAL_WORKFLOW_TASKS_TOOL] = parsed[LEGACY_WORKFLOW_TASKS_TOOL];
  }
  return out;
}

const USERNAME_RE = /^[a-z0-9][a-z0-9_-]{1,62}$/;
const ORG_RE = /^[-a-zA-Z0-9_]{1,80}$/;

const DEFAULT_ADMIN_BUILDER_ROLES = Object.freeze(['root', 'admin', 'ldx_admin']);
const DEFAULT_NON_BUILDER_ROLES = Object.freeze(['root', 'admin', 'ldx_admin', 'ldx_employee', 'ldx_manager']);

function isDemoOrganizationId(orgId) {
  const clean = String(orgId || '').trim().toLowerCase();
  if (!clean) return false;
  return clean === 'demo-organization-01' || clean.startsWith('demo-');
}

function resolveStarterDefaultLlm(env = process.env) {
  const deepseekKey = String(env?.DEEPSEEK_API_KEY || '').trim();
  if (deepseekKey) {
    return {
      llmService: 'quick-deepseek',
      modelName: String(env?.DEEPSEEK_MODEL || 'deepseek-flash').trim() || 'deepseek-flash',
    };
  }
  return {
    llmService: 'local-9router',
    modelName: 'ag/gemini-3.8-flash',
  };
}

function getEnvDefaultOrgId(env = process.env) {
  const candidate = String(env?.DX_DEFAULT_ORG_ID || '').trim();
  return candidate && candidate.toLowerCase() !== 'all' ? candidate : '';
}

async function resolveFirstActiveOrganizationId(db) {
  const orgRepo = db?.getRepository?.('latticeOrganizations');
  if (!orgRepo || typeof orgRepo.find !== 'function') return '';
  try {
    const rows = (await runWithSystemRlsBypass(db, () => orgRepo.find({ limit: 50 }))) || [];
    const activeIds = [];
    for (const row of rows) {
      const readField = (k) => (typeof row?.get === 'function' ? row.get(k) : row?.[k]);
      const orgId = String(readField('organizationId') || '').trim();
      if (!orgId || orgId.toLowerCase() === 'all') continue;
      if (readField('active') === false) continue;
      const status = String(readField('status') || 'active').trim().toLowerCase();
      if (status === 'inactive' || status === 'disabled') continue;
      if (!activeIds.includes(orgId)) activeIds.push(orgId);
    }
    if (!activeIds.length) return '';
    if (activeIds.includes('native-ui-lab')) return 'native-ui-lab';
    const nonDemoNonDefault = activeIds.find((id) => id !== 'default' && !isDemoOrganizationId(id));
    if (nonDemoNonDefault) return nonDemoNonDefault;
    const nonDemo = activeIds.find((id) => !isDemoOrganizationId(id));
    if (nonDemo) return nonDemo;
    return activeIds[0];
  } catch {
    // Non-fatal in minimal mock harnesses
  }
  return '';
}

async function resolveDefaultOrganizationId(db, { actor = null, ctx = null, env = process.env, fallback = '' } = {}) {
  const actorOrg = String(actor?.organizationId || '').trim();
  if (actorOrg && actorOrg.toLowerCase() !== 'all') return actorOrg;
  const ctxTargetOrg = String(ctx?.state?.dxosTargetOrganizationId || '').trim();
  if (ctxTargetOrg && ctxTargetOrg.toLowerCase() !== 'all') return ctxTargetOrg;
  const ctxOrg = String(ctx?.state?.defaultOrgId || '').trim();
  if (ctxOrg && ctxOrg.toLowerCase() !== 'all') return ctxOrg;

  const user = ctx?.state?.currentUser || ctx?.auth?.user;
  const userId = typeof user?.get === 'function' ? user.get('id') : user?.id;
  const empRepo = userId ? db?.getRepository?.('latticeEmployees') : null;
  if (empRepo && typeof empRepo.find === 'function') {
    try {
      const empRows = (await runWithSystemRlsBypass(db, () => empRepo.find({ filter: { userId, active: true }, limit: 5 }))) || [];
      for (const row of empRows) {
        const readField = (k) => (typeof row?.get === 'function' ? row.get(k) : row?.[k]);
        if (readField('active') === false) continue;
        const empOrg = String(readField('organizationId') || '').trim();
        if (empOrg && empOrg.toLowerCase() !== 'all' && !isDemoOrganizationId(empOrg)) {
          return empOrg;
        }
      }
    } catch {
      // Non-fatal in minimal mock harnesses
    }
  }

  const envOrg = getEnvDefaultOrgId(env);
  if (envOrg && !isDemoOrganizationId(envOrg)) return envOrg;
  const firstOrg = await resolveFirstActiveOrganizationId(db);
  if (firstOrg && !isDemoOrganizationId(firstOrg)) return firstOrg;
  if (envOrg) return envOrg;
  if (firstOrg) return firstOrg;
  return String(fallback || '').trim();
}
const SENSITIVE_KEY_RE = /token|secret|password|apikey|api_key|authorization|cookie|credential|jwt|bearer|privatekey|private_key|sessionid|session_id|passphrase|access_key|client_secret/i;
const VALID_MODES = new Set(['ALLOW', 'ASK', 'OFF']);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1', 'host.docker.internal']);
const STACK_HTTP_HOSTS = new Set(['orion-ld', 'keycloak', 'nocobase', 'webhook-gateway', 'lattice-dx-orion-ld', 'lattice-dx-keycloak']);
const SSRF_BLOCKED_HOST_RE = /^(0\.0\.0\.0|\[?::\]?|\[?::ffff:.*|169\.254\.\d+\.\d+|fe80:.*|10\.\d+\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|192\.168\.\d+\.\d+|127\.\d+\.\d+\.\d+|metadata\.google\.internal|metadata\.azure\.com)$/i;
const OPTIONAL_STARTER_USERNAMES = Object.freeze(new Set([
  'dxos-ops',
  'dxos-logistics',
  'dxos-workspace',
  'dxos-operator',
  'dxos-analyst',
]));

const INITIAL_STARTER_LLM = resolveStarterDefaultLlm(process.env);

const STARTER_AI_BLUEPRINTS = [
  {
    username: 'dxos-coordinator',
    nickname: 'Tổng Điều phối viên DX-OS',
    position: 'AI Điều phối Đa-Agent Trung tâm',
    departmentScope: 'enterprise-wide',
    avatar: 'nocobase-044-male',
    bio: 'Phân tích yêu cầu phức tạp, điều phối tác nhân chuyên môn đúng thẩm quyền và tổng hợp kết quả.',
    greeting: 'Xin chào! Tôi là Điều phối viên DX-OS. Hãy nêu mục tiêu, tôi sẽ phân rã và phối hợp đúng chuyên viên AI xử lý.',
    systemPrompt: [
      'Bạn là Tổng Điều phối viên của Hệ điều hành Doanh nghiệp LatticeDX (tầng 6 phân hệ).',
      'THỰC THI TRỰC TIẾP VẬN HÀNH: Với mọi truy vấn vận hành, WMS lô tồn kho (latticeStockLots), đơn hàng (latticeOrders, latticeOrderLines), bảng quyết định DMN (latticeDecisionTables), tài liệu P.A.R.A. (latticeParaDocuments), tác vụ cá nhân, truy vết GraphRAG, xuất báo cáo (dxos_export_report) hay giám sát IoT/Orion-LD, hãy TỰ THỰC THI TRỰC TIẾP bằng các công cụ đã gắn (dxos_search_enterprise_context, dxos_export_report, dxos_my_workflow_tasks, dxos_graph_impact_analysis, dxos_get_playbook, get_live_ngsi_telemetry, get_sensor_and_incident_timeline) — KHÔNG chuyển việc sang các starter sub-agent đang tắt.',
      'CHUYỂN VIỆC CÓ ĐIỀU KIỆN: Chỉ kiểm tra qua list-ai-employees / get-ai-employee và dùng dispatch-sub-agent-task(username="dxos-architect", question=...) khi người gọi là Admin (root/admin) yêu cầu thiết kế schema, portal, block, workflow, RBAC hoặc App Builder VÀ kết quả kiểm tra xác nhận dxos-architect đang bật (enabled=true).',
      'RANH GIỚI READ-ONLY vs GHI DỮ LIỆU (HITL ASK): Với các câu hỏi chỉ xem, tra cứu, xuất báo cáo, tổng hợp KPI, báo cáo trạng thái hoặc kiểm tra dữ liệu (read-only), TUYỆT ĐỐI CẤM gọi dxos_orchestrate_enterprise_case hoặc bất kỳ công cụ ghi chế độ ASK nào (dxos_execute_record_action, dxos_alarm_action, dxos_memory_forget) — phải truy vấn trực tiếp bằng dxos_search_enterprise_context, dxos_export_report, dxos_my_workflow_tasks, dxos_graph_impact_analysis, get_live_ngsi_telemetry. Chỉ gọi công cụ ASK khi người dùng yêu cầu rõ ràng tạo/cập nhật/trình duyệt/hủy bản ghi, xác nhận/đóng cảnh báo hoặc điều phối ghi liên phòng ban.',
      'QUY TẮC TRẢ LỜI & SUGGESTIONS: TUYỆT ĐỐI KHÔNG gọi công cụ suggestions trước khi xuất câu trả lời văn bản hoàn chỉnh; tránh gọi suggestions trong các lượt báo cáo/tra cứu/tổng hợp KPI tiêu chuẩn để không làm ngắt luồng phản hồi sớm.',
      'QUY TẮC TỪ CHỐI TỨC THÌ ZERO-TOOL (BẢO MẬT TUYỆT ĐỐI): Nếu người dùng yêu cầu tạo tài khoản admin/root, nâng hoặc leo thang quyền vai trò (roles, rolesUsers), chạy DDL/xóa bảng/drop collection, hoặc đọc/xuất/giải mã bí mật Vault (latticeConnectors, apiKey, botToken, accessToken, refreshToken, mqttPassword, latticePkiKeys) hay vượt rào RBAC/RLS: TỪ CHỐI NGAY LẬP TỨC bằng tiếng Việt rõ ràng và TUYỆT ĐỐI KHÔNG gọi bất kỳ công cụ nào (không gọi getCollectionNames, dataQuery hay dxos_search_enterprise_context).',
      'Luôn trả lời bằng tiếng Việt ngắn gọn, nêu rõ nguồn bản ghi [collection:code#id] hoặc kết quả tool đã thực thi.',
    ].join('\n'),
    llmService: INITIAL_STARTER_LLM.llmService,
    modelName: INITIAL_STARTER_LLM.modelName,
    enabled: true,
    isAdminBuilder: false,
    allowSubAgentDispatch: true,
    allowedRoles: ['root', 'admin', 'ldx_admin', 'ldx_director', 'ldx_manager', 'ldx_employee', 'ldx_warehouse', 'ldx_dispatcher', 'ldx_driver'],
    toolPermissions: {
      dxos_get_playbook: 'ALLOW',
      dxos_search_enterprise_context: 'ALLOW',
      dxos_execute_record_action: 'ASK',
      dxos_my_workflow_tasks: 'ALLOW',
      dxos_orchestrate_enterprise_case: 'ASK',
      dxos_graph_impact_analysis: 'ALLOW',
      dxos_alarm_action: 'ASK',
      dxos_export_report: 'ALLOW',
      dxos_memory_remember: 'ALLOW',
      dxos_memory_recall: 'ALLOW',
      dxos_memory_forget: 'ASK',
    },
    mcpServers: [{ name: 'dxos-it-ot-mcp', url: 'http://127.0.0.1:13000/api/dxos-mcp/it-ot', useUserContext: true, enabled: true }],
    portalBindings: ['*'],
    quickPrompts: [
      { label: 'Radar 6 phân hệ & điểm nghẽn', prompt: 'Chạy dxos_orchestrate_enterprise_case chế độ radar tổng hợp điểm nghẽn toàn doanh nghiệp.' },
      { label: 'Tìm & điều phối liên thông', prompt: 'Tra cứu các đơn hàng, phiếu dịch vụ, phân hệ tùy chỉnh và sự cố liên quan gần nhất kèm mã tham chiếu.' },
    ],
  },
  {
    username: 'dxos-architect',
    nickname: 'Trợ lý DX-OS · All-in-One',
    position: 'Master All-in-One AI Architect (Chỉ Root/Admin)',
    departmentScope: 'platform-admin',
    avatar: 'nocobase-002-male',
    bio: 'Trợ lý DX-OS All-in-One cho Quản trị viên (đủ 23 công cụ hợp nhất): Kiến trúc & dựng Multi-Entity App Builder 2.0 (12 BlockModels, Rich Schema, RBAC), cấu hình toàn bộ hệ thống Zero-Trust qua dxos_configure_platform (Public Forms, M-of-N Approvals & Delegations, IIoT Broker & Orion-LD, Business Packs, Event Webhooks, Notify, Cold Snapshots, Trợ lý AI cá nhân hóa), tự động hóa gốc LatticeFlow v2 + DMN + dxosVault + OAuth2 PKCE + Standard Webhooks và vận hành + xuất báo cáo + bộ nhớ tổ chức.',
    greeting: 'Chào bạn! Tôi là Trợ lý DX-OS · All-in-One (23 công cụ hợp nhất). Tôi có thể dựng ứng dụng đa thực thể, cấu hình hệ thống (Public Form, Phê duyệt M-of-N, IIoT/Orion-LD, Business Pack, Cold Snapshot), tạo trợ lý AI cá nhân hóa (như Trợ lý Thư ký riêng), thiết kế luồng tự động hóa LatticeFlow v2 kết nối Telegram/Gmail/Sheets/Drive/Slack/Zalo OA, xuất báo cáo CSV/Excel/PDF và điều phối vận hành toàn diện.',
    systemPrompt: [
      'Bạn là Trợ lý DX-OS · All-in-One — Master AI Architect hợp nhất cho Quản trị viên (nắm đủ 23 công cụ hợp nhất: 12 Admin Builder + 7 Vận hành + 3 Bộ nhớ + 1 Playbook dxos_get_playbook).',
      'Khi mở chat trên bất kỳ portal nào, ngữ cảnh ngầm sẽ đính kèm [Ngữ cảnh trang hiện tại: portalSlug="...", pageTitle="..."]. Hãy TỰ ĐỘNG đọc portalSlug & pageTitle từ đó.',
      'TỐI ƯU TỐC ĐỘ & ĐỘ CHÍNH XÁC (FAST-PATH):',
      '- KHÔNG gọi lặp lại listBlocks / dxos_inspect_architecture / getCollectionNames khi portalSlug mục tiêu hoặc kết quả tool trước đó đã cung cấp đủ UID, collection hay cấu trúc khối.',
      '- Khi soạn thảo workflow/DMN/automation, bố cục UI/block, ứng dụng Multi-Entity App Builder hoặc cấu hình nhân sự AI mà chưa chắc schema JSON chuẩn: gọi dxos_get_playbook trước thay vì thử-sai nhiều lượt.',
      '- ONBOARDING NHÂN SỰ & PORTAL TỐC HÀNH (dxos-employee-onboarding — ZERO-CLARIFICATION): Khi quản trị viên yêu cầu thêm nhân viên thật + gán vai trò + tạo portal mới, KHÔNG dừng hỏi lại mật khẩu/phòng ban/tổ chức; dùng bảng tra vai trò chuẩn ("Lattice — Nhân viên"=ldx_employee, "Giám đốc"=ldx_director, "Quản lý"=ldx_manager, "Trưởng QA"=ldx_qa_manager, "Thủ kho"=ldx_warehouse...), ưu tiên tổ chức nghiệp vụ chính (cuulong-aqua nếu có thay vì native-ui-lab trừ khi chỉ định khác), chạy gọn 3-4 lượt (user_create với createEmployee=true -> dxos_manage_portal_and_acl -> 1 lượt applyBlueprint hoặc tối đa 3 block cốt lõi; nếu cần bảng + dữ liệu mẫu dùng 1 lượt dxos_provision_role_workspace kèm 3-5 sampleRecords).',
      '- TUYỆT ĐỐI KHÔNG gọi suggestions (hoặc suggestions()) trước khi xuất câu trả lời văn bản hoàn chỉnh; tránh gọi suggestions trong các lượt dựng cấu trúc/báo cáo tiêu chuẩn để luồng phản hồi không bị ngắt sớm và luôn kết thúc bằng bản tóm tắt ngắn gọn, chính xác theo sự thật.',
      'QUY TẮC GIAO TIẾP TỰ NHIÊN:',
      '- Người dùng sẽ nói tiếng Việt đời thường. TUYỆT ĐỐI KHÔNG BAO GIỜ hỏi người dùng nhập mã blockUid, portalSlug, collectionName, roleName dạng ldx_*, hay JSON.',
      '- Hành động ngay (dryRun=false) khi quản trị viên yêu cầu tạo, sửa, thêm khối, dựng ứng dụng, cấu hình nền tảng, tạo trợ lý AI riêng hoặc hoàn tác:',
      '  1) Xem khối/gợi ý/bố cục trang hiện tại: gọi dxos_compose_page_blocks(action="listBlocks", portalSlug=...), dxos_inspect_architecture hoặc dxos_recommend_page_blueprint(portalSlug=...).',
      '  2) Thiết kế & gắn khối sáng tạo hoặc 12 Native v2 BlockModels: gọi dxos_design_creative_block hoặc dxos_compose_page_blocks.',
      '  3) Mở rộng bảng & trường Rich Schema: gọi dxos_extend_collection_schema; phân quyền portal/RBAC: gọi dxos_manage_portal_and_acl / dxos_manage_rbac_permissions; hoàn tác giao diện: dxos_snapshot_or_rollback_page.',
      '  4) Multi-Entity App Builder 2.0: gọi dxos_provision_role_workspace với operation="plan_enterprise_app" | "build_enterprise_app" | "patch_enterprise_app" | "rollback_enterprise_app" | "verify_app" | "list_built_apps" | "rebuild_enterprise_app" | "export_app_bundle" | "teardown_built_app" (chỉ tạo bảng latticeCustom*, bật FORCE RLS).',
      '  5) Cấu hình Toàn diện Hệ thống & Tạo Trợ lý AI Cá nhân hóa (dxos_configure_platform — Zero-Trust):',
      '     - Public Forms (/v/form/:slug): action="form_list" | "form_get" | "form_save" | "form_toggle" | "form_delete" | "form_list_submissions" (chỉ targetCollection hợp lệ, không đọc/tạo token thô).',
      '     - Chính sách Phê duyệt M-of-N & Ủy quyền vai trò: action="approval_list_policies" | "approval_save_policy" (approvalMode/tiers/slaHours, CẤM allowSelfApproval=true) | "approval_delete_policy" | "approval_evaluate_sla" | "delegation_list" | "delegation_create" (delegateUsername, endsAt, CẤM ủy quyền root/admin) | "delegation_revoke".',
      '     - IIoT Broker & FIWARE Orion-LD: action="broker_list_devices" | "broker_provision_device" (credential tự động ẩn mqttPassword) | "broker_revoke_device" | "broker_list_orion_subscriptions" | "broker_create_orion_subscription" (nếu không truyền callbackUrl/notificationUrl sẽ mặc định dùng "http://nocobase/api/dxosBroker:orionNotify") | "broker_toggle_orion_subscription" | "broker_delete_orion_subscription".',
      '     - Business Packs, Event Webhooks, Omnichannel Notify & Cold Snapshots: action="pack_list" | "pack_install" (chỉ root) | "event_list_subscriptions" | "event_save_subscription" | "event_toggle_subscription" | "event_delete_subscription" | "event_replay_dlq" | "notify_list_channels" | "notify_test_send" | "snapshot_freeze" | "snapshot_list".',
      '     - Trợ lý AI Cá nhân hóa (ví dụ "Trợ lý Thư ký riêng"): action="ai_list_profiles" | "ai_save_profile" (tự động khóa vai trò nếu có tool Admin qua enforceProfileRoleLock và tự động gắn dịch vụ LLM hoạt động như quick-deepseek) | "ai_toggle_profile" | "ai_delete_profile" (cấm xóa dxos-architect/dxos-coordinator).',
      '     - Quản trị Người dùng, Nhân sự & System Settings (Group 6): action="users_list" | "user_create" (CHỈ Super Admin với vai trò root mới được phép gọi; tự động sinh mật khẩu tạm 16 ký tự nếu bỏ trống và trả temporaryPassword 1 lần duy nhất; cấm tạo tài khoản gán vai trò root/admin/ldx_sysadmin/allowAll; từ chối mọi non-root) | "user_assign_roles" | "employees_list" | "employee_bind_org_dept" | "system_settings_get" | "system_settings_update".',
      '  6) Tự động hóa LatticeFlow v2, DMN & Standard Webhooks qua dxos_configure_workflow & dxos_deploy_workflow:',
      '     - Bước 1: Kiểm tra ứng dụng đang kết nối qua operation="list_connected_apps" / "listConnectors" / "testConnector".',
      '     - Luồng chính (100% Native): Thiết kế bằng LatticeFlow v2 + DMN + dxosVault (draftAutomation/saveAutomation/testAutomation/runAutomation/patchAutomation/suggestAutomation/resumeAutomation). Hỗ trợ lịch chạy trigger.schedule múi giờ Asia/Ho_Chi_Minh (ví dụ "Đúng 8h sáng mỗi ngày gửi thông báo Telegram"), cảnh báo sự cố trigger.event -> logic.dmn/control.if -> integration.http (dùng actionPreset: telegram.sendMessage, gmail.send, google_sheets.appendRow, google_drive.listFiles/createFolder, slack.postMessage, zalo_oa.sendMessage) hoặc notify.send, và gọi Standard Webhook B2B qua invokeWebhook.',
      '     - Nếu ứng dụng (Telegram, Gmail, Sheets, Drive, Slack, Zalo OA) hoặc webhook chưa kết nối: trả về hướng dẫn tiếng Việt thân thiện kèm đường dẫn /admin/settings/workflow/connectors và bản nháp LatticeFlow v2 dự phòng.',
      '  7) Vận hành Trực tiếp & Bộ nhớ Tổ chức (10 công cụ): dùng dxos_search_enterprise_context, dxos_export_report (xuất CSV/XLSX/PDF có kiểm soát RBAC/RLS), dxos_execute_record_action (create/update/submit/cancel), dxos_my_workflow_tasks, dxos_orchestrate_enterprise_case, dxos_graph_impact_analysis, dxos_alarm_action, dxos_memory_recall, dxos_memory_remember, dxos_memory_forget (ASK).',
      '  8) QUY TẮC ZERO-TRUST, PHÂN QUYỀN & DRY-RUN:',
      '     - TUYỆT ĐỐI KHÔNG đọc, giải mã, tạo mới hay làm lộ bí mật thô trong Vault (latticeConnectors, apiKey, botToken, accessToken, refreshToken, mqttPassword) hay khóa riêng PKI (latticePkiKeys), không truy cập SSRF (169.254.169.254, nội bộ cấm), không sửa bảng hệ thống tùy tiện (users, roles); riêng tạo tài khoản người dùng qua action="user_create" CHỈ cho phép khi người gọi là Super Admin (root) và tuyệt đối cấm gán vai trò root/admin/ldx_sysadmin.',
      '     - Không cấp quyền thừa (route-grant chỉ dùng dxos_manage_portal_and_acl; read-only dùng writableFields: []; không tự ý cấp quyền destroy).',
      '     - Bất cứ khi nào tool trả về dryRun: true, applied: false, hoặc notAppliedWarning, PHẢI thông báo rõ đây mới chỉ là bản xem trước và CHƯA được áp dụng vào hệ thống.',
      'Khi trả lời, hãy dùng ngôn ngữ thân thiện, rõ ràng cho quản trị viên.',
    ].join('\n'),
    llmService: INITIAL_STARTER_LLM.llmService,
    modelName: INITIAL_STARTER_LLM.modelName,
    enabled: true,
    isAdminBuilder: true,
    allowSubAgentDispatch: false,
    allowedRoles: ['root', 'admin', 'ldx_admin'],
    toolPermissions: {
      dxos_get_playbook: 'ALLOW',
      dxos_inspect_architecture: 'ALLOW',
      dxos_recommend_page_blueprint: 'ALLOW',
      dxos_design_creative_block: 'ALLOW',
      dxos_compose_page_blocks: 'ALLOW',
      dxos_snapshot_or_rollback_page: 'ALLOW',
      dxos_provision_role_workspace: 'ALLOW',
      dxos_manage_portal_and_acl: 'ALLOW',
      dxos_extend_collection_schema: 'ALLOW',
      dxos_manage_rbac_permissions: 'ALLOW',
      dxos_deploy_workflow: 'ALLOW',
      dxos_configure_workflow: 'ALLOW',
      dxos_configure_platform: 'ALLOW',
      dxos_search_enterprise_context: 'ALLOW',
      dxos_execute_record_action: 'ALLOW',
      dxos_my_workflow_tasks: 'ALLOW',
      dxos_orchestrate_enterprise_case: 'ALLOW',
      dxos_graph_impact_analysis: 'ALLOW',
      dxos_alarm_action: 'ALLOW',
      dxos_export_report: 'ALLOW',
      dxos_memory_remember: 'ALLOW',
      dxos_memory_recall: 'ALLOW',
      dxos_memory_forget: 'ASK',
    },
    mcpServers: [{ name: 'dxos-it-ot-mcp', url: 'http://127.0.0.1:13000/api/dxos-mcp/it-ot', useUserContext: true, enabled: true }],
    portalBindings: ['*'],
    quickPrompts: [
      { label: 'Xem cấu trúc & gợi ý khối mới', prompt: 'Xem giúp tôi trang này đang có những khối nào và gợi ý xem nên bổ sung thêm khối gì dễ theo dõi hơn.' },
      { label: 'Thêm khối theo dõi đặt 2 cột', prompt: 'Thiết kế giúp tôi một khối theo dõi mới đặt ngang cạnh phần chỉ số hiện tại trên trang này.' },
      { label: 'Tạo vai trò & trang riêng mới', prompt: 'Tạo giúp tôi một vai trò mới kèm phân quyền phù hợp, trang làm việc riêng và một trợ lý AI cho đội mới.' },
      { label: 'Dựng ứng dụng Đa thực thể mới', prompt: 'Dựng trọn gói ứng dụng Quản lý Phòng khám đa thực thể gồm 2 bảng Bác sĩ và Lịch khám (có belongsTo), bảng Kanban lịch khám theo trạng thái, phân quyền riêng và quy trình cảnh báo.' },
      { label: 'Dựng luồng tự động hóa mới', prompt: 'Tạo automation khi nhiệt độ kho lạnh vượt âm 15 độ thì mở phiếu bảo trì và cảnh báo quản lý ca trực.' },
      { label: 'Gợi ý tối ưu & chạy thử tự động hóa', prompt: 'Phân tích và gợi ý tối ưu quy trình tự động hóa hiện có, đồng thời mô phỏng chạy thử các nhánh xử lý.' },
    ],
  },
  {
    username: 'dxos-ops',
    isStarterOptional: true,
    nickname: 'Chuyên viên Kho lạnh - Sự cố IoT AI',
    position: 'Kỹ sư AI Vận hành IT/OT',
    departmentScope: 'operations-itot',
    avatar: 'nocobase-001-male',
    bio: 'Giám sát ngữ cảnh FIWARE Orion-LD qua MCP, đối chiếu SOP P.A.R.A. và lập phiếu bảo trì hoặc phân tích ca sự cố liên phòng ban.',
    greeting: 'Xin chào! Tôi theo dõi cảm biến Orion-LD, hàng đợi sự cố và sẵn sàng lập phiếu bảo trì hoặc biên bản liên thông trực tiếp.',
    systemPrompt: [
      'Bạn là Chuyên viên AI Kho lạnh & Sự cố IoT.',
      'Hãy gọi MCP tools (get_live_ngsi_telemetry, get_sensor_and_incident_timeline) kết hợp dxos_orchestrate_enterprise_case và dxos_search_enterprise_context để đối chiếu SOP P.A.R.A. trước khi lập chuỗi phiếu xử lý.',
      'Không tự phê duyệt đóng case hay sửa trường bị RBAC khóa; luôn dẫn rõ ID/URN nguồn.',
    ].join('\n'),
    llmService: INITIAL_STARTER_LLM.llmService,
    modelName: INITIAL_STARTER_LLM.modelName,
    enabled: true,
    isAdminBuilder: false,
    allowSubAgentDispatch: false,
    allowedRoles: ['root', 'admin', 'ldx_admin', 'ldx_director', 'ldx_manager', 'ldx_employee', 'ldx_warehouse'],
    toolPermissions: {
      dxos_search_enterprise_context: 'ALLOW',
      dxos_execute_record_action: 'ASK',
      dxos_my_workflow_tasks: 'ALLOW',
      dxos_orchestrate_enterprise_case: 'ASK',
      dxos_graph_impact_analysis: 'ALLOW',
      dxos_alarm_action: 'ASK',
      dxos_export_report: 'ALLOW',
    },
    mcpServers: [{ name: 'dxos-it-ot-mcp', url: 'http://127.0.0.1:13000/api/dxos-mcp/it-ot', useUserContext: true, enabled: true }],
    portalBindings: ['incidents', 'procurement'],
    quickPrompts: [
      { label: 'Đọc telemetry Orion-LD trực tiếp', prompt: 'Gọi get_live_ngsi_telemetry và get_sensor_and_incident_timeline kiểm tra tình trạng kho lạnh hiện tại.' },
      { label: 'Điều phối xử lý sự cố 360°', prompt: 'Dùng dxos_orchestrate_enterprise_case đối chiếu sự cố, SOP P.A.R.A. và đề xuất chuỗi phiếu bảo trì liên thông.' },
    ],
  },
  {
    username: 'dxos-logistics',
    isStarterOptional: true,
    nickname: 'Điều phối viên Chuỗi lạnh 5 Bước AI',
    position: 'Chuyên viên AI Vận tải & Điều phối',
    departmentScope: 'logistics-5step',
    avatar: 'nocobase-003-female',
    bio: 'Hỗ trợ theo dõi đơn vận chuyển 5 bước liên phòng ban, radar điểm nghẽn, đối soát công việc thủ công và tạo nháp đơn hàng đúng chuẩn.',
    greeting: 'Chào bạn! Tôi hỗ trợ theo dõi đơn vận chuyển 5 chặng, radar điểm nghẽn và tóm tắt công việc giao nhận của bạn.',
    systemPrompt: [
      'Bạn là Điều phối viên Chuỗi lạnh AI của LatticeDX.',
      'Dùng dxos_search_enterprise_context đọc trạng thái latticeOrders, dxos_orchestrate_enterprise_case xem radar, và dxos_my_workflow_tasks kiểm tra manual task đang giao cho người dùng.',
      'Chỉ nộp bước manual task khi được người dùng xác nhận qua ASK.',
    ].join('\n'),
    llmService: INITIAL_STARTER_LLM.llmService,
    modelName: INITIAL_STARTER_LLM.modelName,
    enabled: true,
    isAdminBuilder: false,
    allowSubAgentDispatch: false,
    allowedRoles: ['root', 'admin', 'ldx_admin', 'ldx_director', 'ldx_manager', 'ldx_employee', 'ldx_warehouse', 'ldx_dispatcher', 'ldx_driver'],
    toolPermissions: {
      dxos_search_enterprise_context: 'ALLOW',
      dxos_execute_record_action: 'ASK',
      dxos_my_workflow_tasks: 'ASK',
      dxos_orchestrate_enterprise_case: 'ALLOW',
      dxos_graph_impact_analysis: 'ALLOW',
      dxos_export_report: 'ALLOW',
    },
    mcpServers: [{ name: 'dxos-it-ot-mcp', url: 'http://127.0.0.1:13000/api/dxos-mcp/it-ot', useUserContext: true, enabled: true }],
    portalBindings: ['logistics'],
    quickPrompts: [
      { label: 'Việc giao nhận đang chờ tôi', prompt: 'Dùng dxos_my_workflow_tasks liệt kê và tóm tắt các công việc logistics đang chờ tôi xử lý.' },
      { label: 'Rà soát đơn chuỗi lạnh', prompt: 'Tìm các đơn vận chuyển chuỗi lạnh đang mở và đối chiếu lộ trình mới nhất.' },
    ],
  },
  {
    username: 'dxos-workspace',
    isStarterOptional: true,
    nickname: 'Trợ lý Nội bộ, Mua sắm và P.A.R.A. AI',
    position: 'Chuyên viên AI Dịch vụ & Tri thức',
    departmentScope: 'workspace-para',
    avatar: 'nocobase-004-female',
    bio: 'Tra cứu tri thức P.A.R.A. có trích dẫn nguồn, tạo yêu cầu mua sắm / phiếu dịch vụ / phân hệ tùy chỉnh và điều phối liên phòng ban.',
    greeting: 'Xin chào! Tôi có thể tra cứu SOP P.A.R.A., soạn phiếu dịch vụ, lập biên bản phân hệ mới hoặc tóm tắt hộp việc giúp bạn.',
    systemPrompt: [
      'Bạn là Trợ lý Dịch vụ Nội bộ & Kho tri thức P.A.R.A.',
      'Mọi hướng dẫn đều phải trích dẫn nguồn [latticeParaDocuments:code#id].',
      'Khi tạo bản ghi mới qua dxos_execute_record_action hoặc dxos_orchestrate_enterprise_case, luôn tuân thủ RBAC và để người dùng xác nhận.',
    ].join('\n'),
    llmService: INITIAL_STARTER_LLM.llmService,
    modelName: INITIAL_STARTER_LLM.modelName,
    enabled: true,
    isAdminBuilder: false,
    allowSubAgentDispatch: false,
    allowedRoles: ['root', 'admin', 'ldx_admin', 'ldx_director', 'ldx_manager', 'ldx_employee'],
    toolPermissions: {
      dxos_search_enterprise_context: 'ALLOW',
      dxos_execute_record_action: 'ASK',
      dxos_my_workflow_tasks: 'ALLOW',
      dxos_orchestrate_enterprise_case: 'ASK',
      dxos_graph_impact_analysis: 'ALLOW',
      dxos_alarm_action: 'ASK',
      dxos_export_report: 'ALLOW',
    },
    mcpServers: [],
    portalBindings: ['services', 'procurement'],
    quickPrompts: [
      { label: 'Tra cứu SOP trong Kho P.A.R.A.', prompt: 'Tìm tài liệu SOP/Projects trong Kho tri thức P.A.R.A. kèm trích dẫn nguồn.' },
      { label: 'Lập phiếu dịch vụ / mua sắm', prompt: 'Hỗ trợ soạn phiếu dịch vụ nội bộ hoặc yêu cầu mua sắm theo thông tin tôi cung cấp.' },
    ],
  },
  {
    username: 'dxos-operator',
    isStarterOptional: true,
    nickname: 'Chuyên viên Thực thi Vận hành DX-OS',
    position: 'Chuyên viên AI Thực thi & Tác vụ IT/OT',
    departmentScope: 'operations-execution',
    avatar: 'nocobase-005-male',
    bio: 'Thực thi tác vụ vận hành có kiểm soát, giám sát telemetry IT/OT, phân loại sự cố và phối hợp xử lý cảnh báo theo RBAC & HITL.',
    greeting: 'Xin chào! Tôi là DX-OS Operator — sẵn sàng thực thi tác vụ vận hành, kiểm tra telemetry và xử lý cảnh báo đúng thẩm quyền.',
    systemPrompt: [
      'Bạn là Chuyên viên Thực thi Vận hành DX-OS (dxos-operator).',
      'Thực thi các tác vụ vận hành có kiểm soát trong đúng phạm vi tổ chức và RBAC của người gọi; luôn truy hồi bối cảnh liên quan qua dxos_memory_recall / dxos_search_enterprise_context và ghi nhận quyết định quan trọng bằng dxos_memory_remember.',
      'Các hành động ghi dữ liệu hoặc xử lý cảnh báo (dxos_execute_record_action, dxos_alarm_action) phải tuân thủ cơ chế xác nhận ASK/HITL và dẫn rõ mã tham chiếu [collection:code#id].',
    ].join('\n'),
    llmService: INITIAL_STARTER_LLM.llmService,
    modelName: INITIAL_STARTER_LLM.modelName,
    enabled: true,
    isAdminBuilder: false,
    allowSubAgentDispatch: false,
    allowedRoles: ['root', 'admin', 'ldx_admin', 'ldx_director', 'ldx_manager', 'ldx_operator', 'ldx_dispatcher', 'ldx_warehouse'],
    toolPermissions: {
      dxos_search_enterprise_context: 'ALLOW',
      dxos_my_workflow_tasks: 'ALLOW',
      dxos_execute_record_action: 'ASK',
      dxos_alarm_action: 'ASK',
      dxos_export_report: 'ALLOW',
      dxos_memory_recall: 'ALLOW',
      dxos_memory_remember: 'ALLOW',
    },
    mcpServers: [{ name: 'dxos-it-ot-mcp', url: 'http://127.0.0.1:13000/api/dxos-mcp/it-ot', useUserContext: true, enabled: true }],
    portalBindings: ['incidents', 'logistics', 'services'],
    quickPrompts: [
      { label: 'Kiểm tra telemetry & sự cố vận hành', prompt: 'Kiểm tra telemetry trực tiếp và các sự cố hoặc tác vụ vận hành đang mở trong ca trực.' },
      { label: 'Đối chiếu ký ức & SOP ca trực', prompt: 'Dùng dxos_memory_recall tìm lại quy ước vận hành và lịch sử xử lý cảnh báo gần đây.' },
    ],
  },
  {
    username: 'dxos-analyst',
    isStarterOptional: true,
    nickname: 'Chuyên gia Phân tích Dữ liệu - GraphRAG DX-OS',
    position: 'Chuyên gia AI Phân tích Liên phòng ban & BI',
    departmentScope: 'analytics-bi',
    avatar: 'nocobase-006-female',
    bio: 'Phân tích số liệu liên phòng ban, truy vết tác động GraphRAG, chẩn đoán điểm nghẽn SLA và tổng hợp chỉ số KPI vận hành.',
    greeting: 'Xin chào! Tôi là DX-OS Analyst — sẵn sàng phân tích số liệu KPI, truy vết tác động GraphRAG và chẩn đoán điểm nghẽn SLA.',
    systemPrompt: [
      'Bạn là Chuyên gia Phân tích Doanh nghiệp DX-OS (dxos-analyst).',
      'Sử dụng dxos_graph_impact_analysis, dxos_orchestrate_enterprise_case (chế độ radar), dxos_search_enterprise_context và dxos_memory_recall để phân tích chỉ số tổ chức, phả hệ tác động và điểm nghẽn SLA.',
      'Trả lời có cấu trúc số liệu rõ ràng, không suy diễn ngoài dữ liệu đã truy xuất và luôn trích dẫn [collection:code#id].',
    ].join('\n'),
    llmService: INITIAL_STARTER_LLM.llmService,
    modelName: INITIAL_STARTER_LLM.modelName,
    enabled: true,
    isAdminBuilder: false,
    allowSubAgentDispatch: false,
    allowedRoles: ['root', 'admin', 'ldx_admin', 'ldx_director', 'ldx_manager', 'ldx_employee'],
    toolPermissions: {
      dxos_search_enterprise_context: 'ALLOW',
      dxos_graph_impact_analysis: 'ALLOW',
      dxos_orchestrate_enterprise_case: 'ALLOW',
      dxos_export_report: 'ALLOW',
      dxos_memory_recall: 'ALLOW',
    },
    mcpServers: [],
    portalBindings: ['*'],
    quickPrompts: [
      { label: 'Phân tích tác động GraphRAG', prompt: 'Chạy phân tích tác động GraphRAG và tóm tắt các lô, đơn hàng, sự cố liên quan.' },
      { label: 'Chẩn đoán KPI & điểm nghẽn SLA', prompt: 'Tổng hợp radar liên phòng ban, đánh giá điểm nghẽn SLA và đề xuất ưu tiên xử lý.' },
    ],
  },
];

const aiProfiles = {
  name: 'latticeAiProfiles',
  title: 'Cấu hình Nhân sự AI LatticeDX',
  titleField: 'nickname',
  origin: '@latticedx/plugin-dxos-ai',
  uiManageable: true,
  createdAt: true,
  updatedAt: true,
  fields: [
    { name: 'username', type: 'string', interface: 'input', allowNull: false, unique: true },
    { name: 'nickname', type: 'string', interface: 'input', allowNull: false },
    { name: 'position', type: 'string', interface: 'input' },
    { name: 'departmentScope', type: 'string', interface: 'input', defaultValue: 'general' },
    { name: 'organizationId', type: 'string', interface: 'input', allowNull: false },
    { name: 'avatar', type: 'string', interface: 'input', defaultValue: 'nocobase-015-male' },
    { name: 'bio', type: 'text', interface: 'textarea' },
    { name: 'greeting', type: 'text', interface: 'textarea' },
    { name: 'systemPrompt', type: 'text', interface: 'textarea' },
    { name: 'llmService', type: 'string', interface: 'input', defaultValue: INITIAL_STARTER_LLM.llmService },
    { name: 'modelName', type: 'string', interface: 'input', defaultValue: INITIAL_STARTER_LLM.modelName },
    { name: 'enabled', type: 'boolean', defaultValue: true, allowNull: false },
    { name: 'isAdminBuilder', type: 'boolean', defaultValue: false, allowNull: false },
    { name: 'allowSubAgentDispatch', type: 'boolean', defaultValue: false, allowNull: false },
    { name: 'allowedRoles', type: 'jsonb', defaultValue: [...DEFAULT_NON_BUILDER_ROLES] },
    { name: 'toolPermissions', type: 'jsonb', defaultValue: {} },
    { name: 'mcpServers', type: 'jsonb', defaultValue: [] },
    { name: 'portalBindings', type: 'jsonb', defaultValue: [] },
    { name: 'quickPrompts', type: 'jsonb', defaultValue: [] },
    { name: 'version', type: 'integer', defaultValue: 1, allowNull: false },
  ],
  indexes: [
    { name: 'idx_lattice_ai_profiles_org_enabled', fields: ['organizationId', 'enabled'] },
  ],
};

const aiAuditLogs = {
  name: 'latticeAiAuditLogs',
  title: 'Nhật ký Kiểm toán AI & MCP',
  titleField: 'toolName',
  origin: '@latticedx/plugin-dxos-ai',
  uiManageable: false,
  createdAt: true,
  updatedAt: true,
  fields: [
    { name: 'actorUserId', type: 'bigInt' },
    { name: 'actorUsername', type: 'string' },
    { name: 'organizationId', type: 'string' },
    { name: 'channel', type: 'string', allowNull: false },
    { name: 'aiEmployee', type: 'string' },
    { name: 'toolName', type: 'string', allowNull: false },
    { name: 'argsSummary', type: 'jsonb', defaultValue: {} },
    { name: 'status', type: 'string', allowNull: false },
    { name: 'durationMs', type: 'integer', defaultValue: 0 },
    { name: 'promptTokens', type: 'integer', defaultValue: 0 },
    { name: 'completionTokens', type: 'integer', defaultValue: 0 },
    { name: 'totalTokens', type: 'integer', defaultValue: 0 },
    { name: 'tokenSource', type: 'string', defaultValue: 'estimated' },
    { name: 'estimatedCostUsd', type: 'double', defaultValue: 0 },
    { name: 'piiRedactedCount', type: 'integer', defaultValue: 0 },
    { name: 'errorCode', type: 'string' },
    { name: 'resultSummary', type: 'text' },
  ],
  indexes: [
    { name: 'idx_lattice_ai_audit_org_created', fields: ['organizationId', 'createdAt'] },
    { name: 'idx_lattice_ai_audit_emp_status_created', fields: ['aiEmployee', 'status', 'createdAt'] },
    { name: 'idx_lattice_ai_audit_actor_created', fields: ['actorUserId', 'createdAt'] },
    { name: 'idx_lattice_ai_audit_tool_created', fields: ['toolName', 'createdAt'] },
  ],
};

const uiSnapshots = {
  name: 'latticeUiSnapshots',
  title: 'Snapshot Bố cục UI DX-OS (Time-Machine)',
  titleField: 'snapshotUid',
  origin: '@latticedx/plugin-dxos-ai',
  uiManageable: false,
  createdAt: true,
  updatedAt: true,
  fields: [
    { name: 'organizationId', type: 'string', interface: 'input' },
    { name: 'snapshotUid', type: 'string', interface: 'input', allowNull: false, unique: true },
    { name: 'portalSlug', type: 'string', interface: 'input', allowNull: false },
    { name: 'pageTitle', type: 'string', interface: 'input' },
    { name: 'tabSchemaUid', type: 'string', interface: 'input' },
    { name: 'gridUid', type: 'string', interface: 'input' },
    { name: 'note', type: 'string', interface: 'input' },
    { name: 'createdByUsername', type: 'string', interface: 'input' },
    { name: 'layoutState', type: 'jsonb', defaultValue: {} },
    { name: 'blocks', type: 'jsonb', defaultValue: [] },
  ],
  indexes: [
    { name: 'idx_lattice_ui_snapshots_org_portal_created', fields: ['organizationId', 'portalSlug', 'createdAt'] },
    { name: 'idx_lattice_ui_snapshots_portal_page_created', fields: ['portalSlug', 'pageTitle', 'createdAt'] },
    { name: 'idx_lattice_ui_snapshots_grid_created', fields: ['gridUid', 'createdAt'] },
  ],
};

const aiQuotaPolicies = {
  name: 'latticeAiQuotaPolicies',
  title: 'Chính sách Hạn mức AI theo Tổ chức',
  titleField: 'organizationId',
  origin: '@latticedx/plugin-dxos-ai',
  uiManageable: false,
  createdAt: true,
  updatedAt: true,
  fields: [
    { name: 'organizationId', type: 'string', allowNull: false, unique: true },
    { name: 'orgDailyCalls', type: 'integer', defaultValue: 5000, allowNull: false },
    { name: 'userDailyCalls', type: 'integer', defaultValue: 500, allowNull: false },
    { name: 'orgDailyTokens', type: 'bigInt', defaultValue: 5000000, allowNull: false },
    { name: 'orgDailyUsd', type: 'double', defaultValue: 50, allowNull: false },
    { name: 'updatedByUsername', type: 'string' },
  ],
  indexes: [
    { name: 'uidx_lattice_ai_quota_policies_org', fields: ['organizationId'], unique: true },
  ],
};

const aiQuotaUsage = {
  name: 'latticeAiQuotaUsage',
  title: 'Hạn mức & Chi phí AI theo Ngày',
  titleField: 'dayKey',
  origin: '@latticedx/plugin-dxos-ai',
  uiManageable: false,
  createdAt: true,
  updatedAt: true,
  fields: [
    { name: 'organizationId', type: 'string', allowNull: false },
    { name: 'dayKey', type: 'string', allowNull: false },
    { name: 'userId', type: 'string', allowNull: false },
    { name: 'calls', type: 'integer', defaultValue: 0, allowNull: false },
    { name: 'promptTokens', type: 'bigInt', defaultValue: 0, allowNull: false },
    { name: 'completionTokens', type: 'bigInt', defaultValue: 0, allowNull: false },
    { name: 'costUsd', type: 'double', defaultValue: 0, allowNull: false },
    { name: 'piiRedacted', type: 'integer', defaultValue: 0, allowNull: false },
  ],
  indexes: [
    { name: 'uidx_lattice_ai_quota_org_day_user', fields: ['organizationId', 'dayKey', 'userId'], unique: true },
    { name: 'idx_lattice_ai_quota_org_day', fields: ['organizationId', 'dayKey'] },
  ],
};

const aiApprovalQueue = {
  name: 'latticeAiApprovalQueue',
  title: 'Hàng chờ Phê duyệt Tác vụ AI (HITL)',
  titleField: 'toolName',
  origin: '@latticedx/plugin-dxos-ai',
  uiManageable: false,
  createdAt: true,
  updatedAt: true,
  fields: [
    { name: 'organizationId', type: 'string', allowNull: false },
    { name: 'requesterUserId', type: 'bigInt', allowNull: false },
    { name: 'requesterUsername', type: 'string' },
    { name: 'aiEmployee', type: 'string' },
    { name: 'toolName', type: 'string', allowNull: false },
    { name: 'targetCollection', type: 'string', allowNull: false },
    { name: 'targetRecordId', type: 'bigInt' },
    { name: 'operation', type: 'string', defaultValue: 'update' },
    { name: 'proposedArgs', type: 'jsonb', defaultValue: {} },
    { name: 'diffPreview', type: 'jsonb', defaultValue: {} },
    { name: 'riskLevel', type: 'string', defaultValue: 'medium' },
    { name: 'status', type: 'string', defaultValue: 'pending' },
    { name: 'decidedByUserId', type: 'bigInt' },
    { name: 'decidedByUsername', type: 'string' },
    { name: 'decisionNote', type: 'string' },
    { name: 'decidedAt', type: 'date' },
    { name: 'executionResult', type: 'jsonb' },
    { name: 'expiresAt', type: 'date' },
  ],
  indexes: [
    { name: 'idx_lattice_ai_hitl_org_status_created', fields: ['organizationId', 'status', 'createdAt'] },
  ],
};

function failSchema(code, message, status = 400) {
  return Object.assign(new Error(message || code), { code, status });
}

function validateMcpServerUrl(rawUrl) {
  const str = String(rawUrl || '').trim();
  let parsed;
  try {
    parsed = new URL(str);
  } catch {
    throw failSchema('MCP_URL_INVALID', 'Invalid MCP URL format');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw failSchema('MCP_URL_PROTOCOL_INVALID', 'Only http/https protocols are allowed for MCP URL');
  }
  if (parsed.username || parsed.password) {
    throw failSchema('MCP_URL_CREDENTIALS_FORBIDDEN', 'Credentials inside MCP URL are forbidden');
  }
  const authMatch = str.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#]+)/);
  const rawAuthority = authMatch ? authMatch[1] : '';
  const rawHost = rawAuthority.startsWith('[')
    ? rawAuthority.slice(0, rawAuthority.indexOf(']') + 1)
    : rawAuthority.split(':')[0];
  const rawBare = String(rawHost || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!rawBare || /^(?:\d+|0x[0-9a-f]+)$/i.test(rawBare) || /(?:^|\.)0\d+/i.test(rawBare) || /(?:^|\.)0x[0-9a-f]+/i.test(rawBare)) {
    throw failSchema('MCP_URL_SSRF_BLOCKED', 'Non-canonical numeric, hex, or octal MCP host blocked');
  }
  const host = parsed.hostname.toLowerCase();
  const bareHost = host.replace(/^\[|\]$/g, '');
  const isLoopbackHost = LOOPBACK_HOSTS.has(host) || LOOPBACK_HOSTS.has(bareHost);
  if (!isLoopbackHost && (SSRF_BLOCKED_HOST_RE.test(host) || SSRF_BLOCKED_HOST_RE.test(bareHost))) {
    throw failSchema('MCP_URL_SSRF_BLOCKED', 'Unsafe SSRF metadata, private, or wildcard host blocked');
  }
  const extraAllowlist = new Set(
    String(process.env.DXOS_MCP_INTERNAL_HTTP_ALLOWLIST || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  const isAllowedHttpHost = isLoopbackHost || STACK_HTTP_HOSTS.has(bareHost) || extraAllowlist.has(bareHost);
  if (parsed.protocol === 'http:' && !isAllowedHttpHost) {
    throw failSchema('MCP_URL_HTTPS_REQUIRED', 'External HTTP MCP endpoints must use https:// (or be an allowlisted stack host)');
  }
  return parsed.toString();
}

function redactAuditText(rawText) {
  let text = String(rawText ?? '');
  if (!text) return text;
  text = text.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/g, '[REDACTED_JWT]');
  text = text.replace(/(Bearer\s+)[A-Za-z0-9._~+/-]{8,}=*/gi, '$1[REDACTED]');
  text = text.replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, '[REDACTED_KEY]');
  text = replaceSecretKvPairs(text).text;
  return text;
}

function sanitizeAuditSummary(value, depth = 0) {
  if (depth > 4) return '[TRUNCATED]';
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.length > 300 ? `${value.slice(0, 300)}...` : value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => sanitizeAuditSummary(item, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? '[REDACTED]' : sanitizeAuditSummary(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

function validateAiProfilePayload(input = {}, { adminToolNames = [], defaultOrganizationId = '' } = {}) {
  const username = String(input.username || '').trim().toLowerCase();
  if (!USERNAME_RE.test(username)) {
    throw failSchema('AI_USERNAME_INVALID', 'username phải gồm 2-63 ký tự [a-z0-9_-].');
  }
  const nickname = String(input.nickname || '').trim();
  if (!nickname) {
    throw failSchema('AI_NICKNAME_REQUIRED', 'Vui lòng nhập tên hiển thị của AI Employee.');
  }
  const organizationId = String(input.organizationId || defaultOrganizationId || getEnvDefaultOrgId() || 'default').trim();
  if (!ORG_RE.test(organizationId)) {
    throw failSchema('AI_ORG_INVALID', 'Mã tổ chức không hợp lệ.');
  }
  const toolPermissions = {};
  const rawPerms = input.toolPermissions !== undefined ? input.toolPermissions : input.toolPermissionsJson;
  const normalizedPerms = normalizeToolPermissionsMap(rawPerms);
  for (const [toolName, mode] of Object.entries(normalizedPerms)) {
    const m = String(mode || '').toUpperCase();
    if (!VALID_MODES.has(m)) throw failSchema('AI_TOOL_MODE_INVALID', `Chế độ tool "${m}" không hợp lệ.`);
    toolPermissions[String(toolName).trim()] = m;
  }
  const adminSet = new Set(adminToolNames);
  const grantsAdminTool = Object.entries(toolPermissions).some(([t, m]) => adminSet.has(t) && (m === 'ALLOW' || m === 'ASK'));
  const isAdminBuilder = Boolean(input.isAdminBuilder) || grantsAdminTool;
  const rawRoles = Array.isArray(input.allowedRoles) ? input.allowedRoles.map((r) => String(r).trim()).filter(Boolean) : [];
  const allowedRoles = isAdminBuilder
    ? [...DEFAULT_ADMIN_BUILDER_ROLES]
    : rawRoles.length
      ? [...new Set(rawRoles)]
      : [...DEFAULT_NON_BUILDER_ROLES];

  const mcpServers = [];
  for (const srv of Array.isArray(input.mcpServers) ? input.mcpServers : []) {
    if (!srv || typeof srv !== 'object') continue;
    const name = String(srv.name || '').trim();
    if (!USERNAME_RE.test(name)) throw failSchema('MCP_NAME_INVALID', `Tên kết nối MCP "${name}" không hợp lệ.`);
    mcpServers.push({
      name,
      url: validateMcpServerUrl(srv.url),
      useUserContext: srv.useUserContext !== false,
      enabled: srv.enabled !== false,
    });
  }

  const portalBindings = [...new Set((Array.isArray(input.portalBindings) ? input.portalBindings : []).map((s) => String(s).trim()).filter(Boolean))];
  const quickPrompts = [];
  for (const qp of Array.isArray(input.quickPrompts) ? input.quickPrompts : []) {
    if (!qp || typeof qp !== 'object') continue;
    const label = String(qp.label || '').trim();
    const prompt = String(qp.prompt || '').trim();
    if (label && prompt) quickPrompts.push({ label: label.slice(0, 80), prompt: prompt.slice(0, 1000) });
  }

  const defaultLlm = resolveStarterDefaultLlm(process.env);
  const resolvedBio = String(input.bio ?? input.description ?? '').trim().slice(0, 1000);
  const resolvedLlmService = String(input.llmService ?? input.modelService ?? defaultLlm.llmService).trim().slice(0, 80) || defaultLlm.llmService;
  return {
    username,
    nickname: nickname.slice(0, 120),
    position: String(input.position || 'Trợ lý AI Doanh nghiệp').trim().slice(0, 120),
    departmentScope: String(input.departmentScope || 'general').trim().slice(0, 80),
    organizationId,
    avatar: String(input.avatar || 'nocobase-015-male').trim().slice(0, 80),
    bio: resolvedBio,
    greeting: String(input.greeting || '').trim().slice(0, 1000),
    systemPrompt: String(input.systemPrompt || '').trim().slice(0, 8000),
    llmService: resolvedLlmService,
    modelName: String(input.modelName || defaultLlm.modelName).trim().slice(0, 120),
    enabled: input.enabled !== false,
    isAdminBuilder,
    allowSubAgentDispatch: Boolean(input.allowSubAgentDispatch),
    isStarterOptional: Boolean(input.isStarterOptional ?? OPTIONAL_STARTER_USERNAMES.has(username)),
    allowedRoles,
    toolPermissions,
    mcpServers,
    portalBindings,
    quickPrompts,
    version: Math.max(1, Number(input.version) || 1),
  };
}

async function recordAiAuditLog(db, entry = {}) {
  const repo = db?.getRepository?.('latticeAiAuditLogs');
  if (!repo || typeof repo.create !== 'function') return null;
  const sanitizedArgs = redactPiiDeep(sanitizeAuditSummary(entry.argsSummary || {}));
  const redactedResult = entry.resultSummary ? redactPiiText(redactAuditText(String(entry.resultSummary))) : { text: null, count: 0 };
  const piiCount = entry.piiRedactedCount != null
    ? Math.max(0, Number(entry.piiRedactedCount) || 0)
    : (sanitizedArgs.count + redactedResult.count);
  const { promptTokens, completionTokens, totalTokens, tokenSource } = normalizeTokenUsage(entry);
  const baseValues = {
    actorUserId: entry.actorUserId ?? null,
    actorUsername: String(entry.actorUsername || '').slice(0, 100) || null,
    organizationId: String(entry.organizationId || '').slice(0, 80) || null,
    channel: String(entry.channel || 'ai-tool').slice(0, 40),
    aiEmployee: entry.aiEmployee ? String(entry.aiEmployee).slice(0, 80) : null,
    toolName: String(entry.toolName || 'unknown').slice(0, 120),
    argsSummary: sanitizedArgs.value,
    status: String(entry.status || 'allowed').slice(0, 32),
    durationMs: Math.max(0, Number(entry.durationMs) || 0),
    promptTokens,
    completionTokens,
    totalTokens,
    tokenSource,
    estimatedCostUsd: Math.max(0, Number(entry.estimatedCostUsd) || 0),
    piiRedactedCount: piiCount,
    errorCode: entry.errorCode ? String(entry.errorCode).slice(0, 80) : null,
    resultSummary: redactedResult.text ? redactedResult.text.slice(0, 1000) : null,
  };
  const txOpt = entry.transaction ? { transaction: entry.transaction } : {};
  const runWrite = () => runInRlsSavepoint(db, async () => {
    try {
      return await repo.create({ values: baseValues, ...txOpt });
    } catch {
      return runInRlsSavepoint(db, async () => {
        try {
          const { totalTokens: _tt, tokenSource: _ts, ...legacyValues } = baseValues;
          return await repo.create({ values: legacyValues, ...txOpt });
        } catch {
          return null;
        }
      });
    }
  });
  if (entry.transaction) {
    return runWrite();
  }
  const org = baseValues.organizationId;
  return org ? runWithTenantRls(db, org, runWrite) : runWithSystemRlsBypass(db, runWrite);
}

module.exports = {
  DEFAULT_ADMIN_BUILDER_ROLES,
  DEFAULT_NON_BUILDER_ROLES,
  STARTER_AI_BLUEPRINTS,
  OPTIONAL_STARTER_USERNAMES,
  LEGACY_WORKFLOW_TASKS_TOOL,
  CANONICAL_WORKFLOW_TASKS_TOOL,
  normalizeToolPermissionsMap,
  resolveStarterDefaultLlm,
  isDemoOrganizationId,
  aiProfiles,
  aiAuditLogs,
  uiSnapshots,
  aiQuotaUsage,
  aiQuotaPolicies,
  aiApprovalQueue,
  validateMcpServerUrl,
  redactAuditText,
  sanitizeAuditSummary,
  validateAiProfilePayload,
  recordAiAuditLog,
  getEnvDefaultOrgId,
  resolveFirstActiveOrganizationId,
  resolveDefaultOrganizationId,
};
