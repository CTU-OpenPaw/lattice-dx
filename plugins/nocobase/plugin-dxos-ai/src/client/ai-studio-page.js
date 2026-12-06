/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { deriveErGraphFromSpec, renderErGraphPanel } = require('./er-graph-panel');
const { AiTraceWaterfallPanel, AiEvalLabPanel } = require('./ai-trace-eval-panel');

const DEFAULT_TOOL_NAMES = [
  'dxos_inspect_architecture',
  'dxos_recommend_page_blueprint',
  'dxos_design_creative_block',
  'dxos_compose_page_blocks',
  'dxos_snapshot_or_rollback_page',
  'dxos_provision_role_workspace',
  'dxos_manage_portal_and_acl',
  'dxos_extend_collection_schema',
  'dxos_manage_rbac_permissions',
  'dxos_deploy_workflow',
  'dxos_configure_workflow',
  'dxos_configure_platform',
  'dxos_search_enterprise_context',
  'dxos_execute_record_action',
  'dxos_my_workflow_tasks',
  'dxos_orchestrate_enterprise_case',
  'dxos_graph_impact_analysis',
  'dxos_alarm_action',
  'dxos_export_report',
  'dxos_memory_remember',
  'dxos_memory_recall',
  'dxos_memory_forget',
];

const DEFAULT_ROLE_OPTIONS = [
  'root', 'admin', 'ldx_admin', 'ldx_director', 'ldx_manager',
  'ldx_operator', 'ldx_warehouse', 'ldx_dispatcher', 'ldx_driver', 'ldx_employee',
];

const DEFAULT_PORTALS = ['procurement', 'logistics', 'incidents', 'services', 'admin-studio'];

const BUILTIN_BOT_USERNAMES = ['atlas', 'dara', 'dex', 'ellis', 'lexi', 'nathan', 'vera', 'viz'];
const BUILTIN_BOT_SET = new Set(BUILTIN_BOT_USERNAMES);

function isBuiltinBotProfile(profile) {
  if (!profile || typeof profile !== 'object') return false;
  if (profile.builtIn === true) return true;
  const uname = String(profile.username || '').trim().toLowerCase();
  return Boolean(uname && BUILTIN_BOT_SET.has(uname));
}

const DEFAULT_PROFILE_ALLOWED_ROLES = ['root', 'admin', 'ldx_admin', 'ldx_employee', 'ldx_manager'];

const MODEL_PRESETS = [
  'quick-deepseek:deepseek-flash',
  'quick-deepseek:deepseek-v4-pro',
  'local-9router:ag/gemini-3.8-flash',
  'local-9router:combo',
  'local-9router:openai/gpt-4o-mini',
];

const QUICK_CONNECT_PROVIDER_DEFAULTS = {
  openai: {
    label: 'OpenAI',
    baseURL: 'https://api.openai.com/v1',
    modelName: 'gpt-4o-mini',
  },
  'openai-completions': {
    label: 'OpenAI-compatible / 9router',
    baseURL: 'http://127.0.0.1:20128/v1',
    modelName: 'ag/gemini-3.8-flash',
  },
  'google-genai': {
    label: 'Google Gemini',
    baseURL: 'https://generativelanguage.googleapis.com',
    modelName: 'gemini-2.5-flash',
  },
  anthropic: {
    label: 'Anthropic Claude',
    baseURL: 'https://api.anthropic.com/v1',
    modelName: 'claude-3-5-sonnet-latest',
  },
  deepseek: {
    label: 'DeepSeek',
    baseURL: 'https://api.deepseek.com/v1',
    modelName: 'deepseek-flash',
  },
  ollama: {
    label: 'Ollama (Local)',
    baseURL: 'http://127.0.0.1:11434',
    modelName: 'llama3.1',
  },
};

function defaultItOtMcpUrl() {
  const origin = typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : 'http://127.0.0.1:13014';
  return `${origin}/api/dxos-mcp/it-ot`;
}

function randomThreeDigitSuffix() {
  const c = typeof globalThis !== 'undefined' && globalThis.crypto
    ? globalThis.crypto
    : (typeof window !== 'undefined' ? window.crypto : null);
  if (c && typeof c.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    c.getRandomValues(buf);
    return 100 + (buf[0] % 900);
  }
  return 100 + (Date.now() % 900);
}

function resolveTopologyRuntimeVersion(topology, app) {
  if (topology?.nocobaseVersion) {
    return String(topology.nocobaseVersion).trim().replace(/^v/i, '');
  }
  const attr = topology?.planes?.find((p) => p?.key === 'appDataSubstrate')?.clause52Attribution || '';
  const m = String(attr).match(/v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i);
  if (m && m[1]) return m[1];
  const stmt = String(topology?.positioningStatement || '');
  const m2 = stmt.match(/NocoBase\s+v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/i);
  if (m2 && m2[1]) return m2[1];
  const appVer = app?.version || app?.maintaining?.version;
  if (appVer) return String(appVer).trim().replace(/^v/i, '');
  return '2.2.50';
}

const PLANE_METRIC_LABELS = {
  rolesCount: 'Số vai trò',
  assetsCount: 'Tài sản số',
  outboxPending: 'Hàng chờ Outbox',
  activeWorkflowsCount: 'Luồng tự động hóa hoạt động',
  layoutCount: 'Bố cục cổng',
  paraDocumentsCount: 'Tài liệu P.A.R.A.',
  activeAiProfilesCount: 'Nhân sự AI hoạt động',
  auditLogsCount: 'Bản ghi kiểm toán',
  collectionsCount: 'Bảng dữ liệu',
};

const HITL_RISK_LABELS = {
  critical: 'Nghiêm trọng',
  high: 'Cao',
  medium: 'Trung bình',
  low: 'Thấp',
};

const HITL_STATUS_LABELS = {
  pending: 'Chờ duyệt',
  executing: 'Đang thực thi',
  executed: 'Đã thực thi',
  failed: 'Thực thi thất bại',
  approved: 'Đã duyệt',
  rejected: 'Đã từ chối',
  expired: 'Hết hạn',
};

function formatHitlExpiresLabel(expiresAt) {
  if (!expiresAt) return '';
  const ts = new Date(expiresAt).getTime();
  if (!Number.isFinite(ts)) return String(expiresAt);
  const diffMs = ts - Date.now();
  if (diffMs <= 0) return `Đã hết hạn (${new Date(ts).toLocaleString('vi-VN')})`;
  const totalMin = Math.ceil(diffMs / 60000);
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  const rel = hours > 0 ? `còn ${hours}g ${mins}p` : `còn ${mins}p`;
  return `Hết hạn: ${rel} (${new Date(ts).toLocaleString('vi-VN')})`;
}

const AUDIT_STATUS_LABELS = {
  allowed: 'Cho phép',
  denied: 'Từ chối',
  degraded: 'Suy giảm',
  error: 'Lỗi',
};

const BUILT_APP_QUICKSTART_PRESETS = [
  {
    key: 'clinic',
    title: 'Phòng khám Đa khoa',
    subtitle: 'Bệnh nhân · Khám bệnh · Đơn thuốc (Công thức) · Biểu đồ BI',
    prompt: 'Tạo ứng dụng Quản lý Phòng khám Đa khoa gồm Bệnh nhân, Phiếu Khám bệnh, Đơn thuốc (có công thức thành tiền), phân quyền Nhân viên Phòng khám và biểu đồ BI lượt khám',
  },
  {
    key: 'crm',
    title: 'CRM Bán hàng B2B',
    subtitle: 'Khách hàng · Cơ hội Kanban · Doanh thu kỳ vọng · Biểu đồ BI',
    prompt: 'Tạo ứng dụng CRM Bán hàng B2B gồm Khách hàng Doanh nghiệp, Cơ hội Kinh doanh (Pipeline Kanban + công thức doanh thu kỳ vọng), phân quyền Kinh doanh B2B và biểu đồ BI doanh số',
  },
  {
    key: 'itsm',
    title: 'ITSM Hỗ trợ Nội bộ',
    subtitle: 'Tài sản IT · Phiếu Yêu cầu SLA · Hàng chờ · Biểu đồ BI',
    prompt: 'Tạo ứng dụng ITSM Hỗ trợ Nội bộ gồm Tài sản Thiết bị IT, Phiếu Yêu cầu ITSM (độ ưu tiên, SLA), phân quyền Kỹ thuật viên ITSM và biểu đồ BI phân bố ưu tiên',
  },
];

function formatMetricEntries(metrics) {
  if (!metrics || typeof metrics !== 'object') return [];
  return Object.entries(metrics).map(([key, value]) => ({
    key,
    label: PLANE_METRIC_LABELS[key] || key,
    value: value == null ? '0' : String(value),
  }));
}

function formatAuditTimeGmt7(rawTs) {
  if (!rawTs) return '—';
  const d = new Date(rawTs);
  if (Number.isNaN(d.getTime())) return String(rawTs);
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

function formatBuildWarningsText(d) {
  const parts = [];
  if (Array.isArray(d?.warnings) && d.warnings.length) {
    parts.push(...d.warnings);
  }
  if (Array.isArray(d?.workflowWarnings) && d.workflowWarnings.length) {
    parts.push(...d.workflowWarnings.map((w) => (typeof w === 'string' ? w : `${w.workflowName || 'workflow'}: ${w.warning || ''}`)));
  }
  const failed = Array.isArray(d?.verification?.failedChecks) ? d.verification.failedChecks : [];
  if (failed.length) {
    parts.push(`Checks lỗi: ${failed.map((f) => `${f.type || 'check'}:${f.target || f.detail || 'fail'}`).join(', ')}`);
  }
  return parts.filter(Boolean).join(' · ');
}

function parseToolModeMap(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  const legacyTasksKey = ['dxos_my_tasks_co', 'pilot'].join('');
  for (const [k, v] of Object.entries(input)) {
    const mode = String(v || 'OFF').toUpperCase();
    const normalizedMode = mode === 'ALLOW' || mode === 'ASK' ? mode : 'OFF';
    if (k === legacyTasksKey) {
      if (!Object.prototype.hasOwnProperty.call(out, 'dxos_my_workflow_tasks')) {
        out.dxos_my_workflow_tasks = normalizedMode;
      }
      continue;
    }
    out[k] = normalizedMode;
  }
  return out;
}

function resolveStudioDefaultOrg({ topology, catalog, profiles, app } = {}) {
  const candidates = [
    topology?.defaultOrganizationId,
    ...(Array.isArray(topology?.organizations) ? topology.organizations : []),
    catalog?.defaultOrganizationId,
    ...(Array.isArray(catalog?.organizations) ? catalog.organizations : []),
    ...(Array.isArray(profiles) ? profiles.map((p) => p?.organizationId) : []),
    app?.defaultOrganizationId,
    app?.organizationId,
    typeof globalThis !== 'undefined' ? globalThis.__LATTICEDX_DEFAULT_ORG__ : '',
  ];
  for (const c of candidates) {
    const clean = String(c || '').trim();
    if (clean && clean.toLowerCase() !== 'all') return clean;
  }
  return '';
}

function createEmptyProfileDraft(defaultOrg = '') {
  return {
    username: '',
    nickname: '',
    position: 'Trợ lý AI Phòng ban',
    departmentScope: 'general',
    organizationId: String(defaultOrg || '').trim(),
    llmService: 'quick-deepseek',
    modelName: 'deepseek-flash',
    enabled: true,
    isAdminBuilder: false,
    allowSubAgentDispatch: false,
    allowedRoles: [...DEFAULT_PROFILE_ALLOWED_ROLES],
    toolPermissions: {
      dxos_search_enterprise_context: 'ALLOW',
      dxos_execute_record_action: 'ASK',
      dxos_my_workflow_tasks: 'ALLOW',
    },
    mcpServers: [{ name: 'dxos-it-ot-mcp', url: defaultItOtMcpUrl(), useUserContext: true, enabled: true }],
    portalBindings: ['services'],
    quickPrompts: [{ label: 'Tóm tắt công việc & SOP', prompt: 'Kiểm tra công việc chờ xử lý và tra cứu SOP liên quan.' }],
    greeting: 'Xin chào! Tôi là nhân sự AI được cấu hình từ DX-OS AI Studio.',
    systemPrompt: 'Trả lời ngắn gọn bằng tiếng Việt, luôn trích dẫn mã tham chiếu bản ghi [collection:code#id].',
  };
}

function buildProfileDraftFromStarter(profile = {}) {
  const baseSlug = String(profile.username || 'custom-ai').replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'custom-ai';
  const suffix = randomThreeDigitSuffix();
  return {
    ...createEmptyProfileDraft(),
    ...profile,
    username: `${baseSlug}-copy-${suffix}`,
    nickname: `${profile.nickname || baseSlug} (Bản sao)`,
    allowedRoles: Array.isArray(profile.allowedRoles) ? [...profile.allowedRoles] : [...DEFAULT_PROFILE_ALLOWED_ROLES],
    toolPermissions: parseToolModeMap(profile.toolPermissions),
    mcpServers: Array.isArray(profile.mcpServers) ? profile.mcpServers.map((s) => ({ ...s })) : [],
    portalBindings: Array.isArray(profile.portalBindings) ? [...profile.portalBindings] : [],
    quickPrompts: Array.isArray(profile.quickPrompts) ? profile.quickPrompts.map((q) => ({ ...q })) : [],
  };
}

function parseModelSelection(rawValue) {
  const str = String(rawValue || '');
  const idx = str.indexOf(':');
  if (idx < 0) {
    return { llmService: str.trim() || 'quick-deepseek', modelName: 'deepseek-flash' };
  }
  const llmService = str.slice(0, idx).trim() || 'quick-deepseek';
  const modelName = str.slice(idx + 1).trim() || 'deepseek-flash';
  return { llmService, modelName };
}

function toggleArrayItem(arr, item) {
  const list = Array.isArray(arr) ? arr : [];
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

const RESERVED_BUILTIN_PORTAL_SLUGS = new Set(['admin', 'mobile', '*']);

function extractStringListFromMixed(input, nestedField) {
  const out = [];
  if (!Array.isArray(input)) return out;
  for (const entry of input) {
    if (typeof entry === 'string') {
      const clean = entry.trim();
      if (clean) out.push(clean);
    } else if (Array.isArray(entry)) {
      for (const item of entry) {
        const clean = String(item || '').trim();
        if (clean) out.push(clean);
      }
    } else if (entry && typeof entry === 'object' && nestedField && Array.isArray(entry[nestedField])) {
      for (const item of entry[nestedField]) {
        const clean = String(item || '').trim();
        if (clean) out.push(clean);
      }
    }
  }
  return out;
}

function mergeDynamicRoleOptions(baseRoles = DEFAULT_ROLE_OPTIONS, apiRoles = [], profileRoles = []) {
  const baseList = (Array.isArray(baseRoles) && baseRoles.length ? baseRoles : DEFAULT_ROLE_OPTIONS)
    .map((r) => String(r || '').trim())
    .filter((r) => r && r !== '*');

  const liveRoles = [];
  for (const item of (Array.isArray(apiRoles) ? apiRoles : [])) {
    const name = String(typeof item === 'string' ? item : item?.name || '').trim();
    if (name === 'root' || name === 'admin' || /^ldx_.+/.test(name)) {
      liveRoles.push(name);
    }
  }

  const fromProfiles = extractStringListFromMixed(profileRoles, 'allowedRoles')
    .filter((r) => r !== '*');

  const allSet = new Set([...baseList, ...liveRoles, ...fromProfiles]);
  const ordered = [];
  const seen = new Set();
  const push = (r) => {
    if (!r || seen.has(r)) return;
    seen.add(r);
    ordered.push(r);
  };

  if (allSet.has('root')) push('root');
  if (allSet.has('admin')) push('admin');
  for (const r of baseList) push(r);

  const extraLdx = [];
  const extraCustom = [];
  for (const r of [...liveRoles, ...fromProfiles]) {
    if (seen.has(r)) continue;
    if (/^ldx_.+/.test(r)) extraLdx.push(r);
    else extraCustom.push(r);
  }
  extraLdx.sort((a, b) => a.localeCompare(b));
  extraCustom.sort((a, b) => a.localeCompare(b));
  for (const r of extraLdx) push(r);
  for (const r of extraCustom) push(r);
  return ordered;
}

function normalizeLivePortalSlug(raw) {
  if (typeof raw === 'string') {
    const clean = raw.trim().replace(/^\/p\//, '').replace(/\/+$/, '').trim();
    return clean && !RESERVED_BUILTIN_PORTAL_SLUGS.has(clean) ? clean : '';
  }
  if (!raw || typeof raw !== 'object') return '';
  if (raw.enabled === false) return '';
  if (raw.builtin === true) return '';
  if (raw.uid === 'admin-layout-model' || raw.uid === 'mobile-layout-model') return '';
  if (raw.layoutType === 'mobile') return '';
  const candidate = typeof raw.slug === 'string' && raw.slug.trim()
    ? raw.slug.trim()
    : (typeof raw.routePath === 'string' && raw.routePath.startsWith('/p/')
      ? raw.routePath.slice(3).trim()
      : '');
  const clean = candidate.replace(/^\/p\//, '').replace(/\/+$/, '').trim();
  return clean && !RESERVED_BUILTIN_PORTAL_SLUGS.has(clean) ? clean : '';
}

function mergeDynamicPortalOptions(basePortals = DEFAULT_PORTALS, apiPortals = [], profilePortals = []) {
  const liveSlugs = [];
  const liveSeen = new Set();
  for (const item of (Array.isArray(apiPortals) ? apiPortals : [])) {
    const slug = normalizeLivePortalSlug(item);
    if (slug && !liveSeen.has(slug)) {
      liveSeen.add(slug);
      liveSlugs.push(slug);
    }
  }

  const fromProfiles = extractStringListFromMixed(profilePortals, 'portalBindings')
    .map((s) => normalizeLivePortalSlug(s))
    .filter(Boolean);

  const hasLiveCustomPortals = liveSlugs.some((s) => s !== 'admin-studio');
  const primaryList = hasLiveCustomPortals
    ? liveSlugs
    : (Array.isArray(basePortals) && basePortals.length ? basePortals : DEFAULT_PORTALS)
      .map((s) => normalizeLivePortalSlug(s))
      .filter(Boolean);

  const ordered = [];
  const seen = new Set();
  const push = (slug) => {
    if (!slug || seen.has(slug)) return;
    seen.add(slug);
    ordered.push(slug);
  };

  for (const slug of primaryList) {
    if (slug !== 'admin-studio') push(slug);
  }
  const extraProfileSlugs = [...new Set(fromProfiles.filter((s) => s !== 'admin-studio' && !seen.has(s)))]
    .sort((a, b) => a.localeCompare(b));
  for (const slug of extraProfileSlugs) push(slug);
  push('admin-studio');
  return ordered;
}

function createDxosAiStudioPage(client, React, _antd, app) {
  const h = React.createElement;
  const useApi = typeof client?.useAPIClient === 'function' ? client.useAPIClient : () => app?.apiClient || null;

  const btnStyle = (primary, danger) => ({
    padding: '6px 14px',
    borderRadius: 8,
    cursor: 'pointer',
    fontSize: 13,
    fontWeight: 600,
    border: danger ? '1px solid #fecaca' : primary ? '1px solid #1677ff' : '1px solid #e2e8f0',
    background: danger ? '#fef2f2' : primary ? '#1677ff' : '#ffffff',
    color: danger ? '#dc2626' : primary ? '#ffffff' : '#0f172a',
  });

  const badgeStyle = (bg, fg) => ({
    display: 'inline-block',
    padding: '2px 8px',
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 600,
    background: bg,
    color: fg,
    whiteSpace: 'nowrap',
    flexShrink: 0,
    fontVariantNumeric: 'tabular-nums',
  });

  const renderProgressBar = (label, used, limit, displayUsed, displayLimit) => {
    const safeLimit = Math.max(1e-9, Number(limit) || 1);
    const pct = Math.min(100, Math.max(0, Math.round(((Number(used) || 0) / safeLimit) * 100)));
    const barColor = pct >= 95 ? '#dc2626' : pct >= 75 ? '#f59e0b' : '#1677ff';
    return h('div', {
      key: label,
      style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 6, fontVariantNumeric: 'tabular-nums' },
    },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12 } },
        h('strong', { style: { color: '#0f172a' } }, label),
        h('span', { style: { color: '#334155', fontWeight: 600, fontVariantNumeric: 'tabular-nums' } }, `${displayUsed} / ${displayLimit} (${pct}%)`),
      ),
      h('div', { style: { height: 8, borderRadius: 999, background: '#e2e8f0', overflow: 'hidden' } },
        h('div', { style: { width: `${pct}%`, height: '100%', background: barColor, borderRadius: 999 } }),
      ),
    );
  };

  return function DxosAiStudioPage() {
    const api = useApi();
    const uiPerms = typeof client?.useUIConfigurationPermissions === 'function' ? client.useUIConfigurationPermissions() : null;
    const clientDenied = Boolean(uiPerms && uiPerms.allowAll === false && uiPerms.allowConfigUI === false);
    const [tab, setTab] = React.useState('topology');
    const [loading, setLoading] = React.useState(!clientDenied);
    const [forbidden, setForbidden] = React.useState(clientDenied);
    const [busy, setBusy] = React.useState(false);
    const [notice, setNotice] = React.useState(null);
    const [profiles, setProfiles] = React.useState([]);
    const [catalog, setCatalog] = React.useState({
      availableTools: DEFAULT_TOOL_NAMES,
      adminBuilderTools: DEFAULT_TOOL_NAMES.slice(0, 12),
      roleOptions: DEFAULT_ROLE_OPTIONS,
    });
    const [topology, setTopology] = React.useState(null);
    const [auditItems, setAuditItems] = React.useState([]);
    const [draft, setDraft] = React.useState(() => createEmptyProfileDraft(resolveStudioDefaultOrg({ app })));
    const [mcpText, setMcpText] = React.useState(() => JSON.stringify(createEmptyProfileDraft().mcpServers, null, 2));
    const [promptsText, setPromptsText] = React.useState(() => JSON.stringify(createEmptyProfileDraft().quickPrompts, null, 2));
    const [quotaOrg, setQuotaOrg] = React.useState(() => resolveStudioDefaultOrg({ app }) || '');
    const [quotaOrgDraft, setQuotaOrgDraft] = React.useState(() => resolveStudioDefaultOrg({ app }) || '');
    const [quotaSummary, setQuotaSummary] = React.useState(null);
    const [quotaLoading, setQuotaLoading] = React.useState(false);
    const [customModelMode, setCustomModelMode] = React.useState(false);
    const [customModelText, setCustomModelText] = React.useState(
      () => `${createEmptyProfileDraft().llmService}:${createEmptyProfileDraft().modelName}`,
    );
    const [approvals, setApprovals] = React.useState([]);
    const [approvalsLoading, setApprovalsLoading] = React.useState(false);
    const [approvalStatusFilter, setApprovalStatusFilter] = React.useState('pending');
    const [approvalNotes, setApprovalNotes] = React.useState({});
    const [approvalBusyId, setApprovalBusyId] = React.useState(null);
    const [triageScanning, setTriageScanning] = React.useState(false);
    const [qcProvider, setQcProvider] = React.useState('openai');
    const [qcApiKey, setQcApiKey] = React.useState('');
    const [qcBaseUrl, setQcBaseUrl] = React.useState(QUICK_CONNECT_PROVIDER_DEFAULTS.openai.baseURL);
    const [qcModelName, setQcModelName] = React.useState(QUICK_CONNECT_PROVIDER_DEFAULTS.openai.modelName);
    const [qcBusy, setQcBusy] = React.useState(false);
    const [llmHealth, setLlmHealth] = React.useState(null);
    const [llmHealthBusy, setLlmHealthBusy] = React.useState(false);
    const [llmServicesList, setLlmServicesList] = React.useState([]);
    const [llmServicesBusy, setLlmServicesBusy] = React.useState(false);
    const [llmModelSelections, setLlmModelSelections] = React.useState({});
    const quotaReqSeqRef = typeof React.useRef === 'function'
      ? React.useRef(0)
      : (typeof React.useMemo === 'function' ? React.useMemo(() => ({ current: 0 }), []) : { current: 0 });
    const hitlReqSeqRef = typeof React.useRef === 'function'
      ? React.useRef(0)
      : (typeof React.useMemo === 'function' ? React.useMemo(() => ({ current: 0 }), []) : { current: 0 });
    const quotaOrgCommittedRef = typeof React.useRef === 'function'
      ? React.useRef(false)
      : (typeof React.useMemo === 'function' ? React.useMemo(() => ({ current: false }), []) : { current: false });
    const [builtApps, setBuiltApps] = React.useState([]);
    const [builtAppsLoading, setBuiltAppsLoading] = React.useState(false);
    const [builtAppBusyKey, setBuiltAppBusyKey] = React.useState(null);
    const [builtAppSelected, setBuiltAppSelected] = React.useState(null);
    const [builtAppBundlePreview, setBuiltAppBundlePreview] = React.useState(null);
    const [builtAppVerifyResults, setBuiltAppVerifyResults] = React.useState({});
    const builtAppsReqSeqRef = typeof React.useRef === 'function'
      ? React.useRef(0)
      : (typeof React.useMemo === 'function' ? React.useMemo(() => ({ current: 0 }), []) : { current: 0 });
    const [builtAppPlanOpenKey, setBuiltAppPlanOpenKey] = React.useState(null);
    const [builtAppPlanInputs, setBuiltAppPlanInputs] = React.useState({});
    const [builtAppPlanResults, setBuiltAppPlanResults] = React.useState({});
    const [builtAppVersionsMap, setBuiltAppVersionsMap] = React.useState({});
    const [builtAppVersionsOpenKey, setBuiltAppVersionsOpenKey] = React.useState(null);
    const [erSelectedNode, setErSelectedNode] = React.useState(null);
    const [erSelectedEdge, setErSelectedEdge] = React.useState(null);
    const [auditSearch, setAuditSearch] = React.useState('');
    const [auditStatusFilter, setAuditStatusFilter] = React.useState('all');
    const [auditAgentFilter, setAuditAgentFilter] = React.useState('all');
    const [quotaOrgCustomMode, setQuotaOrgCustomMode] = React.useState(false);
    const [quickStartPrompt, setQuickStartPrompt] = React.useState('');
    const [quickStartPlan, setQuickStartPlan] = React.useState(null);
    const [quickStartBusy, setQuickStartBusy] = React.useState(false);
    const [quickStartOpen, setQuickStartOpen] = React.useState(false);
    const [confirmDialog, setConfirmDialog] = React.useState(null);
    const [teardownKeepData, setTeardownKeepData] = React.useState(true);
    const [mcpCatalog, setMcpCatalog] = React.useState(null);
    const [mcpLoading, setMcpLoading] = React.useState(false);
    const [mcpEndpointChecks, setMcpEndpointChecks] = React.useState({});
    const [mcpSearch, setMcpSearch] = React.useState('');
    const [auditChannelFilter, setAuditChannelFilter] = React.useState('all');
    const [auditPage, setAuditPage] = React.useState(1);
    const [auditPageSize, setAuditPageSize] = React.useState(20);
    const [auditTotal, setAuditTotal] = React.useState(0);
    const [quotaPolicyDraft, setQuotaPolicyDraft] = React.useState({
      orgDailyCalls: '5000',
      userDailyCalls: '500',
      orgDailyTokens: '5000000',
      orgDailyUsd: '50',
    });
    const [quotaSaveBusy, setQuotaSaveBusy] = React.useState(false);
    const [knownAuditAgents, setKnownAuditAgents] = React.useState([]);
    const [knownAuditChannels, setKnownAuditChannels] = React.useState([]);
    const [liveRoles, setLiveRoles] = React.useState([]);
    const [livePortals, setLivePortals] = React.useState([]);

    const mergeUniqueChoices = (...lists) => {
      const set = new Set();
      for (const list of lists) {
        if (!Array.isArray(list)) continue;
        for (const v of list) {
          const trimmed = String(v || '').trim();
          if (trimmed) set.add(trimmed);
        }
      }
      return [...set].sort((a, b) => a.localeCompare(b));
    };

    const recordAuditFacets = (data, items) => {
      const facetAgents = Array.isArray(data?.facets?.agents) ? data.facets.agents : [];
      const itemAgents = (items || []).map((i) => String(i?.aiEmployee || i?.actorUsername || '').trim()).filter(Boolean);
      if (facetAgents.length || itemAgents.length) {
        setKnownAuditAgents((prev) => mergeUniqueChoices(prev, facetAgents, itemAgents));
      }
      const facetChannels = Array.isArray(data?.facets?.channels) ? data.facets.channels : [];
      const itemChannels = (items || []).map((i) => String(i?.channel || '').trim()).filter(Boolean);
      if (facetChannels.length || itemChannels.length) {
        setKnownAuditChannels((prev) => mergeUniqueChoices(prev, facetChannels, itemChannels));
      }
    };

    const selectDraft = (next) => {
      const fallbackOrg = resolveStudioDefaultOrg({ topology, catalog, profiles, app });
      const normalized = {
        ...createEmptyProfileDraft(fallbackOrg),
        ...next,
        organizationId: String(next?.organizationId || fallbackOrg || '').trim(),
        toolPermissions: parseToolModeMap(next?.toolPermissions),
        allowedRoles: Array.isArray(next?.allowedRoles) ? next.allowedRoles : [...DEFAULT_PROFILE_ALLOWED_ROLES],
        portalBindings: Array.isArray(next?.portalBindings) ? next.portalBindings : [],
      };
      const combo = `${normalized.llmService || 'quick-deepseek'}:${normalized.modelName || 'deepseek-flash'}`;
      setCustomModelMode(!MODEL_PRESETS.includes(combo));
      setCustomModelText(combo);
      setDraft(normalized);
      setMcpText(JSON.stringify(Array.isArray(next?.mcpServers) ? next.mcpServers : [], null, 2));
      setPromptsText(JSON.stringify(Array.isArray(next?.quickPrompts) ? next.quickPrompts : [], null, 2));
    };

    const loadAll = React.useCallback(async () => {
      if (clientDenied || !api?.request) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        // Probe single admin endpoint first so non-admins do not fire multiple parallel 403 errors
        const pRes = await api.request({ url: 'dxosAi:listProfiles', method: 'get', skipNotify: true });
        setForbidden(false);
        const pData = pRes?.data?.data || pRes?.data || {};
        const loadedProfiles = Array.isArray(pData.profiles)
          ? pData.profiles.filter((p) => !isBuiltinBotProfile(p))
          : [];
        if (Array.isArray(pData.profiles)) setProfiles(loadedProfiles);
        if (pData.catalog) setCatalog(pData.catalog);

        const [tRes, aRes, hRes, lRes, rolesRes, portalsRes] = await Promise.allSettled([
          api.request({ url: 'dxosAi:enterpriseTopology', method: 'get' }),
          api.request({ url: 'dxosAi:auditLogs', method: 'get', params: { pageSize: 40 } }),
          api.request({ url: 'dxosAi:checkLlmHealth', method: 'get', skipNotify: true }),
          api.request({ url: 'dxosAi:listLlmServices', method: 'get', skipNotify: true }),
          Promise.resolve().then(() => api.request({ url: 'roles:list', method: 'get', params: { pageSize: 100 }, skipNotify: true })).catch(() => null),
          Promise.resolve().then(() => api.request({ url: 'latticePortals:listAccessible', method: 'get', skipNotify: true })).catch(() => null),
        ]);
        let loadedTopology = null;
        const partialErrors = [];
        if (tRes.status === 'fulfilled') {
          loadedTopology = tRes.value?.data?.data || tRes.value?.data || null;
          setTopology(loadedTopology);
        } else {
          const st = Number(tRes.reason?.response?.status ?? tRes.reason?.status);
          if (st === 403 || st === 401) {
            setForbidden(true);
            return;
          }
          partialErrors.push(tRes.reason?.response?.data?.errors?.[0]?.message || tRes.reason?.message || 'Topology');
        }
        if (hRes.status === 'fulfilled') {
          const hData = hRes.value?.data?.data || hRes.value?.data || null;
          if (hData && typeof hData === 'object' && Object.hasOwn(hData, 'ok')) {
            setLlmHealth(hData);
          }
        }
        if (lRes?.status === 'fulfilled') {
          const lData = lRes.value?.data?.data || lRes.value?.data || {};
          if (Array.isArray(lData.services)) {
            setLlmServicesList(lData.services);
          }
        }
        if (rolesRes?.status === 'fulfilled' && rolesRes.value) {
          const rawRoles = rolesRes.value?.data?.data ?? rolesRes.value?.data;
          if (Array.isArray(rawRoles)) {
            setLiveRoles(rawRoles);
          }
        }
        if (portalsRes?.status === 'fulfilled' && portalsRes.value) {
          const rawPortals = portalsRes.value?.data?.data ?? portalsRes.value?.data;
          if (Array.isArray(rawPortals)) {
            setLivePortals(rawPortals);
          }
        }
        const discoveredOrg = resolveStudioDefaultOrg({
          topology: loadedTopology,
          catalog: {
            ...(pData.catalog || {}),
            ...(Array.isArray(pData.organizations) ? { organizations: pData.organizations } : {}),
            ...(pData.defaultOrganizationId ? { defaultOrganizationId: pData.defaultOrganizationId } : {}),
          },
          profiles: loadedProfiles,
          app,
        });
        if (discoveredOrg) {
          if (!quotaOrgCommittedRef.current) {
            setQuotaOrg(discoveredOrg);
            setQuotaOrgDraft(discoveredOrg);
          }
          setDraft((prev) => (prev && !prev.organizationId ? { ...prev, organizationId: discoveredOrg } : prev));
        }
        if (aRes.status === 'fulfilled') {
          const data = aRes.value?.data?.data || aRes.value?.data || {};
          const items = Array.isArray(data.items) ? data.items : [];
          setAuditItems(items);
          setAuditTotal(Number(data.total ?? items.length) || 0);
          recordAuditFacets(data, items);
        } else {
          partialErrors.push(aRes.reason?.response?.data?.errors?.[0]?.message || aRes.reason?.message || 'Audit logs');
        }
        if (partialErrors.length) {
          setNotice({ type: 'error', text: `Một số dữ liệu studio không tải được: ${partialErrors.join('; ')}` });
        }
      } catch (err) {
        const status = Number(err?.response?.status ?? err?.status);
        if (status === 403 || status === 401) {
          setForbidden(true);
        } else {
          setNotice({ type: 'error', text: err?.message || 'Không tải được dữ liệu DX-OS AI Studio.' });
        }
      } finally {
        setLoading(false);
      }
    }, [api, clientDenied]);

    const loadQuota = React.useCallback(async (orgId = quotaOrg) => {
      if (clientDenied || !api?.request) return;
      const reqSeq = ++quotaReqSeqRef.current;
      setQuotaLoading(true);
      try {
        const fallbackOrg = resolveStudioDefaultOrg({ topology, catalog, profiles, app }) || quotaOrg || '';
        const targetOrg = String(orgId || fallbackOrg).trim();
        if (!targetOrg) {
          setQuotaSummary(null);
          return;
        }
        const qRes = await api.request({ url: 'dxosAi:quotaSummary', method: 'get', params: { organizationId: targetOrg } });
        if (reqSeq !== quotaReqSeqRef.current) return;
        const qData = qRes?.data?.data || qRes?.data || null;
        setQuotaSummary(qData);
        if (qData?.limits) {
          setQuotaPolicyDraft({
            orgDailyCalls: String(qData.limits.orgDailyCalls ?? 5000),
            userDailyCalls: String(qData.limits.userDailyCalls ?? 500),
            orgDailyTokens: String(qData.limits.orgDailyTokens ?? 5000000),
            orgDailyUsd: String(qData.limits.orgDailyUsd ?? 50),
          });
        }
      } catch (err) {
        if (reqSeq !== quotaReqSeqRef.current) return;
        const status = Number(err?.response?.status ?? err?.status);
        if (status === 403 || status === 401) {
          setForbidden(true);
        } else {
          setNotice({ type: 'error', text: err?.message || 'Không tải được dữ liệu hạn mức & chi phí AI.' });
        }
      } finally {
        if (reqSeq === quotaReqSeqRef.current) {
          setQuotaLoading(false);
        }
      }
    }, [api, clientDenied, quotaOrg]);

    const commitQuotaOrg = (rawOrg) => {
      quotaOrgCommittedRef.current = true;
      const fallbackOrg = resolveStudioDefaultOrg({ topology, catalog, profiles, app }) || quotaOrg || '';
      const nextOrg = String(rawOrg || '').trim() || fallbackOrg;
      if (!nextOrg) return;
      setQuotaOrgDraft(nextOrg);
      if (nextOrg === quotaOrg) {
        loadQuota(nextOrg);
      } else {
        setQuotaOrg(nextOrg);
      }
    };

    const loadApprovals = React.useCallback(async (statusFilter = approvalStatusFilter) => {
      if (clientDenied || !api?.request) return;
      const reqSeq = ++hitlReqSeqRef.current;
      setApprovalsLoading(true);
      try {
        const res = await api.request({
          url: 'dxosAi:listApprovals',
          method: 'get',
          params: { status: statusFilter || 'pending', limit: 50 },
        });
        if (reqSeq !== hitlReqSeqRef.current) return;
        const data = res?.data?.data || res?.data || {};
        setApprovals(Array.isArray(data.items) ? data.items : []);
      } catch (err) {
        if (reqSeq !== hitlReqSeqRef.current) return;
        setNotice({ type: 'error', text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Không tải được hàng chờ phê duyệt AI.' });
      } finally {
        if (reqSeq === hitlReqSeqRef.current) {
          setApprovalsLoading(false);
        }
      }
    }, [api, clientDenied, approvalStatusFilter]);

    const resolvedBuiltAppsDefaultOrg = resolveStudioDefaultOrg({ topology, catalog, profiles, app });
    const loadBuiltApps = React.useCallback(async () => {
      if (clientDenied || !api?.request) return;
      const reqSeq = ++builtAppsReqSeqRef.current;
      setBuiltAppsLoading(true);
      try {
        const targetOrg = String(quotaOrg || resolvedBuiltAppsDefaultOrg || '').trim();
        const res = await api.request({
          url: 'dxosAi:listBuiltApps',
          method: 'get',
          params: targetOrg ? { organizationId: targetOrg } : {},
        });
        if (reqSeq !== builtAppsReqSeqRef.current) return;
        const data = res?.data?.data || res?.data || {};
        const nextApps = Array.isArray(data.apps) ? data.apps : [];
        setBuiltApps((prev) => nextApps.map((na) => {
          const existing = prev.find((p) => p.appKey === na.appKey);
          return (existing && (Number(existing.version) || 0) > (Number(na.version) || 0)) ? existing : na;
        }));
        setBuiltAppSelected((prev) => {
          if (!prev) return null;
          const fresh = nextApps.find((a) => a.appKey === prev.appKey);
          if (!fresh) return prev;
          return (Number(fresh.version) || 0) >= (Number(prev.version) || 0) ? fresh : prev;
        });
      } catch (err) {
        if (reqSeq !== builtAppsReqSeqRef.current) return;
        setNotice({ type: 'error', text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Không tải được danh sách ứng dụng đã dựng.' });
      } finally {
        if (reqSeq === builtAppsReqSeqRef.current) {
          setBuiltAppsLoading(false);
        }
      }
    }, [api, clientDenied, quotaOrg, resolvedBuiltAppsDefaultOrg]);

    const loadMcpCatalog = React.useCallback(async () => {
      if (clientDenied || !api?.request) return;
      setMcpLoading(true);
      try {
        const res = await api.request({ url: 'dxosAi:mcpCatalog', method: 'get', skipNotify: true });
        setMcpCatalog(res?.data?.data || res?.data || null);
      } catch (err) {
        setNotice({ type: 'error', text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Không tải được danh mục MCP & A2A.' });
      } finally {
        setMcpLoading(false);
      }
    }, [api, clientDenied]);

    const handleTestMcpEndpoint = async (endpointType) => {
      if (clientDenied || !api?.request) return;
      const key = endpointType === 'itot' ? 'itot' : 'enterprise';
      setMcpEndpointChecks((prev) => ({ ...prev, [key]: { testing: true } }));
      try {
        const res = await api.request({
          url: 'dxosAi:testMcpEndpoint',
          method: 'post',
          data: { endpointType: key },
          skipNotify: true,
        });
        const d = res?.data?.data || res?.data || {};
        setMcpEndpointChecks((prev) => ({ ...prev, [key]: { testing: false, ...d } }));
        setNotice({
          type: d.ok ? 'ok' : 'error',
          text: d.ok
            ? `MCP (${key}) sẵn sàng (${d.latencyMs || 0}ms · ${d.protocolVersion || '2025-03-26'}).`
            : `MCP (${key}) kiểm tra thất bại: ${d.error || d.status || 'unreachable'}`,
        });
      } catch (err) {
        const msg = err?.response?.data?.errors?.[0]?.message || err?.message || 'Kiểm tra endpoint MCP thất bại.';
        setMcpEndpointChecks((prev) => ({ ...prev, [key]: { testing: false, ok: false, error: msg } }));
        setNotice({ type: 'error', text: msg });
      }
    };

    const loadAuditLogsPage = React.useCallback(async (opts = {}) => {
      if (clientDenied || !api?.request) return;
      const nextPage = Math.max(1, Number(opts.page ?? auditPage) || 1);
      const nextSize = Math.min(200, Math.max(1, Number(opts.pageSize ?? auditPageSize) || 20));
      const nextChannel = opts.channel !== undefined ? opts.channel : auditChannelFilter;
      const nextStatus = opts.status !== undefined ? opts.status : auditStatusFilter;
      const nextAgent = opts.aiEmployee !== undefined ? opts.aiEmployee : auditAgentFilter;
      const nextQ = opts.q !== undefined ? opts.q : auditSearch;
      try {
        const res = await api.request({
          url: 'dxosAi:auditLogs',
          method: 'get',
          params: {
            page: nextPage,
            pageSize: nextSize,
            ...(nextChannel && nextChannel !== 'all' ? { channel: nextChannel } : {}),
            ...(nextStatus && nextStatus !== 'all' ? { status: nextStatus } : {}),
            ...(nextAgent && nextAgent !== 'all' ? { aiEmployee: nextAgent } : {}),
            ...(String(nextQ || '').trim() ? { q: String(nextQ).trim() } : {}),
          },
        });
        const data = res?.data?.data || res?.data || {};
        const items = Array.isArray(data.items) ? data.items : [];
        setAuditItems(items);
        setAuditTotal(Number(data.total ?? items.length) || 0);
        setAuditPage(Number(data.page || nextPage));
        setAuditPageSize(Number(data.pageSize || nextSize));
        recordAuditFacets(data, items);
      } catch (err) {
        setNotice({ type: 'error', text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Không tải được nhật ký kiểm toán AI.' });
      }
    }, [api, clientDenied, auditPage, auditPageSize, auditChannelFilter, auditStatusFilter, auditAgentFilter, auditSearch]);

    const handleSaveQuotaPolicy = async (e) => {
      if (e?.preventDefault) e.preventDefault();
      if (!api?.request || quotaSaveBusy) return;
      const targetOrg = String(quotaOrg || resolvedBuiltAppsDefaultOrg || '').trim();
      if (!targetOrg) {
        setNotice({ type: 'error', text: 'Vui lòng chọn tổ chức trước khi lưu chính sách hạn mức AI.' });
        return;
      }
      const orgDailyCalls = Number(quotaPolicyDraft.orgDailyCalls);
      const userDailyCalls = Number(quotaPolicyDraft.userDailyCalls);
      const orgDailyTokens = Number(quotaPolicyDraft.orgDailyTokens);
      const orgDailyUsd = Number(quotaPolicyDraft.orgDailyUsd);
      if ([orgDailyCalls, userDailyCalls, orgDailyTokens, orgDailyUsd].some((n) => !Number.isFinite(n) || n <= 0)) {
        setNotice({ type: 'error', text: 'Các giá trị hạn mức AI phải là số dương hợp lệ.' });
        return;
      }
      setQuotaSaveBusy(true);
      setNotice(null);
      try {
        const res = await api.request({
          url: 'dxosAi:saveQuotaPolicy',
          method: 'post',
          data: {
            organizationId: targetOrg,
            orgDailyCalls,
            userDailyCalls,
            orgDailyTokens,
            orgDailyUsd,
          },
        });
        const d = res?.data?.data || res?.data || {};
        setNotice({ type: 'ok', text: `Đã lưu chính sách hạn mức AI cho tổ chức "${targetOrg}".` });
        if (d.limits) {
          setQuotaSummary((prev) => (prev ? { ...prev, limits: d.limits } : prev));
        }
        await loadQuota(targetOrg);
      } catch (err) {
        setNotice({ type: 'error', text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Lưu chính sách hạn mức thất bại.' });
      } finally {
        setQuotaSaveBusy(false);
      }
    };

    React.useEffect(() => {
      loadAll();
    }, [loadAll]);

    React.useEffect(() => {
      if (tab === 'quota' && !clientDenied && !forbidden) {
        loadQuota(quotaOrg);
      }
      if (tab === 'hitl' && !clientDenied && !forbidden) {
        loadApprovals(approvalStatusFilter);
      }
      if (tab === 'built-apps' && !clientDenied && !forbidden) {
        loadBuiltApps();
      }
      if (tab === 'mcp' && !clientDenied && !forbidden) {
        loadMcpCatalog();
      }
      if (tab === 'audit' && !clientDenied && !forbidden) {
        loadAuditLogsPage({ page: auditPage, pageSize: auditPageSize });
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tab, quotaOrg, approvalStatusFilter, clientDenied, forbidden]);

    const handleDecideApproval = async (item, decision) => {
      if (!api?.request || !item?.id) return;
      const approvalId = item.id;
      const note = String(approvalNotes[approvalId] || '').trim();
      if (decision === 'reject' && note.length < 3) {
        setNotice({ type: 'error', text: 'Vui lòng nhập lý do từ chối tối thiểu 3 ký tự.' });
        return;
      }
      setApprovalBusyId(approvalId);
      setNotice(null);
      try {
        await api.request({
          url: decision === 'approve' ? 'dxosAi:approveAction' : 'dxosAi:rejectAction',
          method: 'post',
          data: { approvalId, note },
        });
        setApprovalNotes((prev) => {
          const next = { ...prev };
          delete next[approvalId];
          return next;
        });
        setNotice({
          type: 'ok',
          text: decision === 'approve'
            ? `Đã phê duyệt & thực thi yêu cầu AI #${approvalId}.`
            : `Đã từ chối yêu cầu AI #${approvalId}.`,
        });
        await loadApprovals(approvalStatusFilter);
      } catch (err) {
        setNotice({ type: 'error', text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Xử lý phê duyệt AI thất bại.' });
      } finally {
        setApprovalBusyId(null);
      }
    };

    const handleTriageScan = async () => {
      if (!api?.request || triageScanning) return;
      setTriageScanning(true);
      setNotice(null);
      try {
        const res = await api.request({
          url: 'dxosAi:triageScan',
          method: 'post',
          data: {},
        });
        const d = res?.data?.data || res?.data || {};
        const scannedCount = Number(d.scannedCount || 0);
        const proposalsCreated = Number(d.proposalsCreated || 0);
        const deduplicatedSkipped = Number(d.deduplicatedSkipped || 0);
        setNotice({
          type: 'ok',
          text: `Quét cảnh báo chủ động (${scannedCount} sự cố): tạo mới ${proposalsCreated} đề xuất HITL, bỏ qua ${deduplicatedSkipped} trùng lặp.`,
        });
        const nextFilter = proposalsCreated > 0 ? 'pending' : approvalStatusFilter;
        if (nextFilter !== approvalStatusFilter) {
          setApprovalStatusFilter(nextFilter);
        }
        await loadApprovals(nextFilter);
      } catch (err) {
        setNotice({
          type: 'error',
          text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Quét cảnh báo chủ động thất bại.',
        });
      } finally {
        setTriageScanning(false);
      }
    };

    const handleBootstrap = async () => {
      if (!api?.request) return;
      setBusy(true);
      setNotice(null);
      try {
        const origin = typeof window !== 'undefined' && window.location ? window.location.origin : undefined;
        const res = await api.request({ url: 'dxosAi:bootstrapDefaults', method: 'post', data: { defaultOrigin: origin } });
        const d = res?.data?.data || res?.data || {};
        setNotice({
          type: 'ok',
          text: `Đã đồng bộ ${d.bootstrappedCount || 7} Starter AI Blueprints + dxos-it-ot-mcp${d.llm?.skipped ? ' (bỏ qua local-9router do chưa có AGENT_API_KEY)' : ' + local-9router'}.`,
        });
        await loadAll();
      } catch (err) {
        setNotice({ type: 'error', text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Bootstrap thất bại.' });
      } finally {
        setBusy(false);
      }
    };

    const handleCheckLlmHealth = async () => {
      if (!api?.request || llmHealthBusy) return;
      setLlmHealthBusy(true);
      try {
        const res = await api.request({
          url: 'dxosAi:checkLlmHealth',
          method: 'get',
          params: { verifyCompletion: '1' },
          skipNotify: true,
        });
        const d = res?.data?.data || res?.data || null;
        setLlmHealth(d);
        if (d) {
          setNotice({
            type: d.ok ? 'ok' : 'error',
            text: d.message || (d.ok ? 'Kết nối LLM sẵn sàng.' : 'Kết nối LLM chưa sẵn sàng.'),
          });
        }
      } catch (err) {
        const msg = err?.response?.data?.errors?.[0]?.message || err?.message || 'Kiểm tra kết nối LLM thất bại.';
        setLlmHealth({ ok: false, status: Number(err?.response?.status) || 503, code: 'LLM_UNAVAILABLE', message: msg });
        setNotice({ type: 'error', text: msg });
      } finally {
        setLlmHealthBusy(false);
      }
    };

    const handleQuickConnectProviderChange = (nextProvider) => {
      const key = String(nextProvider || 'openai');
      setQcProvider(key);
      const preset = QUICK_CONNECT_PROVIDER_DEFAULTS[key];
      if (preset) {
        setQcBaseUrl(preset.baseURL);
        setQcModelName(preset.modelName);
      }
    };

    const handleQuickConnectLlm = async (e) => {
      if (e?.preventDefault) e.preventDefault();
      if (!api?.request || qcBusy) return;
      if (qcProvider !== 'ollama' && !String(qcApiKey || '').trim()) {
        setNotice({ type: 'error', text: 'Vui lòng nhập API Key trước khi kết nối nhanh LLM.' });
        return;
      }
      setQcBusy(true);
      setNotice(null);
      try {
        const res = await api.request({
          url: 'dxosAi:quickConnectLlm',
          method: 'post',
          data: {
            provider: qcProvider,
            apiKey: qcApiKey,
            baseURL: qcBaseUrl,
            modelName: qcModelName,
            testConnection: true,
            verifyCompletion: true,
          },
        });
        const d = res?.data?.data || res?.data || {};
        setQcApiKey('');
        if (d.health) setLlmHealth(d.health);
        const reboundCount = Array.isArray(d.reboundAgents) ? d.reboundAgents.length : 0;
        const healthNote = d.health
          ? (d.health.ok ? ' · Kết nối LLM OK' : ` · Cảnh báo kiểm tra kết nối: ${d.health.message || d.health.code}`)
          : '';
        setNotice({
          type: d.health && !d.health.ok ? 'error' : 'ok',
          text: `Đã kết nối ${d.service?.name || qcProvider} (${d.service?.modelName || qcModelName}) và gắn ${reboundCount} nhân sự AI mặc định${healthNote}`,
        });
        await loadAll();
      } catch (err) {
        setNotice({
          type: 'error',
          text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Kết nối nhanh LLM thất bại.',
        });
      } finally {
        setQcBusy(false);
      }
    };

    const loadLlmServices = React.useCallback(async () => {
      if (clientDenied || !api?.request) return;
      try {
        const res = await api.request({ url: 'dxosAi:listLlmServices', method: 'get', skipNotify: true });
        const d = res?.data?.data || res?.data || {};
        if (Array.isArray(d.services)) {
          setLlmServicesList(d.services);
        }
      } catch {
        // Non-fatal in minimal mock harnesses
      }
    }, [api, clientDenied]);

    const handleSwitchLlmModel = async (serviceName, modelName) => {
      const cleanModel = String(modelName || '').trim();
      if (!api?.request || !serviceName || !cleanModel || llmServicesBusy) return;
      setLlmServicesBusy(true);
      setNotice(null);
      try {
        await api.request({
          url: 'dxosAi:switchLlmServiceModel',
          method: 'post',
          data: { name: serviceName, modelName: cleanModel },
        });
        setNotice({ type: 'ok', text: `Đã chuyển model mặc định của "${serviceName}" sang "${cleanModel}".` });
        await Promise.all([loadLlmServices(), loadAll()]);
      } catch (err) {
        setNotice({ type: 'error', text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Đổi model LLM thất bại.' });
      } finally {
        setLlmServicesBusy(false);
      }
    };

    const handleDeleteLlmService = async (serviceName) => {
      if (!api?.request || !serviceName || llmServicesBusy) return;
      setLlmServicesBusy(true);
      setNotice(null);
      try {
        await api.request({
          url: 'dxosAi:deleteLlmService',
          method: 'post',
          data: { name: serviceName },
        });
        setNotice({ type: 'ok', text: `Đã xóa cấu hình dịch vụ LLM "${serviceName}".` });
        await Promise.all([loadLlmServices(), loadAll()]);
      } catch (err) {
        setNotice({ type: 'error', text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Xóa dịch vụ LLM thất bại.' });
      } finally {
        setLlmServicesBusy(false);
      }
    };

    const handleSaveProfile = async (e) => {
      if (e?.preventDefault) e.preventDefault();
      if (!api?.request) return;
      const slug = String(draft?.username || '').trim();
      if (!/^[a-z0-9][a-z0-9_-]{1,62}$/.test(slug)) {
        setNotice({ type: 'error', text: 'Slug định danh (username) phải dài 2-63 ký tự, chỉ gồm chữ thường, số, "_" hoặc "-".' });
        return;
      }
      if (!String(draft?.nickname || '').trim()) {
        setNotice({ type: 'error', text: 'Vui lòng nhập Tên hiển thị (nickname) cho nhân sự AI.' });
        return;
      }
      let mcpServers = [];
      let quickPrompts = [];
      try {
        mcpServers = JSON.parse(mcpText || '[]');
        quickPrompts = JSON.parse(promptsText || '[]');
      } catch {
        setNotice({ type: 'error', text: 'JSON của MCP Connectors hoặc Quick Prompts không hợp lệ.' });
        return;
      }
      setBusy(true);
      setNotice(null);
      try {
        const origin = typeof window !== 'undefined' && window.location ? window.location.origin : undefined;
        const modelParts = customModelText.trim()
          ? parseModelSelection(customModelText)
          : { llmService: draft.llmService, modelName: draft.modelName };
        const payloadDraft = customModelText.includes(':') && customModelText.split(':')[1]?.trim()
          ? { ...draft, ...modelParts }
          : draft;
        const res = await api.request({
          url: 'dxosAi:saveProfile',
          method: 'post',
          data: { ...payloadDraft, mcpServers, quickPrompts, defaultOrigin: origin },
        });
        const saved = res?.data?.data?.profile || res?.data?.profile;
        setNotice({ type: 'ok', text: `Đã lưu & đồng bộ 2 chiều "${saved?.username || draft.username}" xuống NocoBase aiEmployees.` });
        await loadAll();
      } catch (err) {
        setNotice({ type: 'error', text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Lưu hồ sơ AI thất bại.' });
      } finally {
        setBusy(false);
      }
    };

    const handleDeleteProfile = async (username) => {
      if (!api?.request || !username) return;
      setBusy(true);
      try {
        await api.request({ url: 'dxosAi:deleteProfile', method: 'post', data: { username } });
        setNotice({ type: 'ok', text: `Đã xóa nhân sự AI "${username}".` });
        await loadAll();
      } catch (err) {
        setNotice({ type: 'error', text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Xóa thất bại.' });
      } finally {
        setBusy(false);
      }
    };

    const handleRebuildBuiltApp = async (appItem) => {
      if (!api?.request || !appItem?.appKey || builtAppBusyKey) return;
      setBuiltAppBusyKey(appItem.appKey);
      setNotice(null);
      try {
        const res = await api.request({
          url: 'dxosAi:rebuildBuiltApp',
          method: 'post',
          data: {
            appKey: appItem.appKey,
            ...(appItem.organizationId ? { organizationId: appItem.organizationId } : {}),
          },
        });
        const d = res?.data?.data || res?.data || {};
        const warnTxt = formatBuildWarningsText(d);
        setNotice({
          type: d.ok === false ? 'error' : 'ok',
          text: `Đã dựng lại ứng dụng "${appItem.appKey}" lên phiên bản v${d.appVersion || ((Number(appItem.version) || 1) + 1)} (${d.ok === false ? 'NEEDS_REVIEW' : 'PASS'}).${warnTxt ? ` Cảnh báo: ${warnTxt}` : ''}`,
        });
        await loadBuiltApps();
      } catch (err) {
        setNotice({
          type: 'error',
          text: err?.response?.data?.errors?.[0]?.message || err?.message || `Dựng lại "${appItem.appKey}" thất bại.`,
        });
      } finally {
        setBuiltAppBusyKey(null);
      }
    };

    const handleExportBuiltAppBundle = async (appItem) => {
      if (!api?.request || !appItem?.appKey || builtAppBusyKey) return;
      setBuiltAppBusyKey(appItem.appKey);
      setNotice(null);
      try {
        const res = await api.request({
          url: 'dxosAi:exportBuiltAppBundle',
          method: 'get',
          params: {
            appKey: appItem.appKey,
            ...(appItem.organizationId ? { organizationId: appItem.organizationId } : {}),
          },
        });
        const bundle = res?.data?.data || res?.data || {};
        setBuiltAppBundlePreview({ appKey: appItem.appKey, bundle });
        if (
          typeof document !== 'undefined'
          && typeof document.createElement === 'function'
          && typeof Blob !== 'undefined'
          && typeof URL?.createObjectURL === 'function'
        ) {
          try {
            const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = `${appItem.appKey}-bundle-v3.json`;
            document.body?.appendChild?.(anchor);
            anchor.click?.();
            anchor.remove?.();
            URL.revokeObjectURL?.(url);
          } catch {
            // Preview panel already captures exported bundle JSON
          }
        }
        setNotice({
          type: 'ok',
          text: `Đã xuất gói giải pháp v3 cho "${appItem.appKey}" (${bundle?.metadata?.schemaVersion || 'latticedx.solution-bundle/v3'}).`,
        });
      } catch (err) {
        setNotice({
          type: 'error',
          text: err?.response?.data?.errors?.[0]?.message || err?.message || `Xuất bundle v3 cho "${appItem.appKey}" thất bại.`,
        });
      } finally {
        setBuiltAppBusyKey(null);
      }
    };

    const handleVerifyBuiltApp = async (appItem) => {
      if (!api?.request || !appItem?.appKey || builtAppBusyKey) return;
      setBuiltAppBusyKey(appItem.appKey);
      setNotice(null);
      try {
        const [metaRes, listRes] = await Promise.all([
          api.request({ url: 'dxosBlocks:collectionsMeta', method: 'get', skipNotify: true }),
          api.request({
            url: 'dxosAi:listBuiltApps',
            method: 'get',
            params: appItem.organizationId ? { organizationId: appItem.organizationId } : {},
          }),
        ]);
        const metaData = metaRes?.data?.data || metaRes?.data || {};
        const liveCols = new Set((Array.isArray(metaData.collections) ? metaData.collections : []).map((c) => c?.name).filter(Boolean));
        const listData = listRes?.data?.data || listRes?.data || {};
        const nextApps = Array.isArray(listData.apps) ? listData.apps : [];
        if (nextApps.length) setBuiltApps(nextApps);
        const freshApp = nextApps.find((a) => a.appKey === appItem.appKey) || appItem;
        const expectedCols = Array.isArray(freshApp?.artifactRefsJson?.collections) ? freshApp.artifactRefsJson.collections : [];
        const missingCols = expectedCols.filter((c) => !liveCols.has(c));
        const ver = freshApp?.lastVerificationJson || {};
        const passedCount = Number(ver.passedCount ?? 0);
        const totalCount = Number(ver.totalCount ?? 0);
        const hasVerifiedPass = ver.ok === true;
        const ok = Boolean(hasVerifiedPass && missingCols.length === 0 && freshApp.status !== 'torndown');
        const summary = {
          ok,
          passedCount,
          totalCount,
          missingCollections: missingCols,
          status: freshApp.status || 'active',
          checkedAt: new Date().toISOString(),
        };
        setBuiltAppVerifyResults((prev) => ({ ...prev, [appItem.appKey]: summary }));
        setNotice({
          type: ok ? 'ok' : 'error',
          text: ok
            ? `Kiểm chứng "${appItem.appKey}" PASS (${passedCount}/${totalCount} checks, ${expectedCols.length} bảng sẵn sàng).`
            : `Kiểm chứng "${appItem.appKey}" phát hiện cảnh báo: ${hasVerifiedPass ? '' : 'chưa có kết quả kiểm chứng hợp lệ (ver.ok !== true), '}thiếu bảng [${missingCols.join(', ') || 'none'}], trạng thái ${freshApp.status}.`,
        });
      } catch (err) {
        setNotice({
          type: 'error',
          text: err?.response?.data?.errors?.[0]?.message || err?.message || `Kiểm chứng "${appItem.appKey}" thất bại.`,
        });
      } finally {
        setBuiltAppBusyKey(null);
      }
    };

    const handleTeardownBuiltApp = async (appItem, keepData = true) => {
      if (!api?.request || !appItem?.appKey || builtAppBusyKey) return;
      setBuiltAppBusyKey(appItem.appKey);
      setNotice(null);
      try {
        const res = await api.request({
          url: 'dxosAi:teardownBuiltApp',
          method: 'post',
          data: {
            appKey: appItem.appKey,
            keepData: keepData !== false,
            ...(appItem.organizationId ? { organizationId: appItem.organizationId } : {}),
          },
        });
        const d = res?.data?.data || res?.data || {};
        const preservedCount = Array.isArray(d.preservedCollections) ? d.preservedCollections.length : 0;
        setNotice({
          type: 'ok',
          text: `Đã gỡ ứng dụng "${appItem.appKey}" (keepData=${d.keepData !== false}, bảo toàn ${preservedCount} bảng dữ liệu).`,
        });
        await loadBuiltApps();
      } catch (err) {
        setNotice({
          type: 'error',
          text: err?.response?.data?.errors?.[0]?.message || err?.message || `Gỡ ứng dụng "${appItem.appKey}" thất bại.`,
        });
      } finally {
        setBuiltAppBusyKey(null);
      }
    };

    const parsePlanPatchJson = (rawText) => {
      const trimmed = String(rawText || '').trim();
      if (!trimmed) return null;
      return JSON.parse(trimmed);
    };

    const handlePlanBuiltApp = async (appItem) => {
      if (!api?.request || !appItem?.appKey || builtAppBusyKey) return;
      const inputState = builtAppPlanInputs[appItem.appKey] || {};
      let parsedPatch = null;
      try {
        parsedPatch = parsePlanPatchJson(inputState.patchText);
      } catch (err) {
        setNotice({ type: 'error', text: `JSON Patch không hợp lệ: ${err.message}` });
        return;
      }
      setBuiltAppBusyKey(appItem.appKey);
      setNotice(null);
      try {
        const res = await api.request({
          url: 'dxosAi:planBuiltApp',
          method: 'post',
          data: {
            appKey: appItem.appKey,
            prompt: inputState.prompt || '',
            ...(parsedPatch ? { patch: parsedPatch } : {}),
            ...(appItem.organizationId ? { organizationId: appItem.organizationId } : {}),
          },
        });
        const d = res?.data?.data || res?.data || {};
        setBuiltAppPlanResults((prev) => ({ ...prev, [appItem.appKey]: d }));
        setNotice({
          type: 'ok',
          text: `Đã lập kế hoạch dry-run cho "${appItem.appKey}": ${d.diff?.summary || 'sẵn sàng áp dụng'}.`,
        });
      } catch (err) {
        setNotice({
          type: 'error',
          text: err?.response?.data?.errors?.[0]?.message || err?.message || `Lập kế hoạch cho "${appItem.appKey}" thất bại.`,
        });
      } finally {
        setBuiltAppBusyKey(null);
      }
    };

    const handleApplyPatchBuiltApp = async (appItem) => {
      if (!api?.request || !appItem?.appKey || builtAppBusyKey) return;
      const inputState = builtAppPlanInputs[appItem.appKey] || {};
      let parsedPatch = null;
      try {
        parsedPatch = parsePlanPatchJson(inputState.patchText);
      } catch (err) {
        setNotice({ type: 'error', text: `JSON Patch không hợp lệ: ${err.message}` });
        return;
      }
      setBuiltAppBusyKey(appItem.appKey);
      setNotice(null);
      try {
        const res = await api.request({
          url: 'dxosAi:patchBuiltApp',
          method: 'post',
          data: {
            appKey: appItem.appKey,
            prompt: inputState.prompt || '',
            ...(parsedPatch ? { patch: parsedPatch } : {}),
            ...(appItem.organizationId ? { organizationId: appItem.organizationId } : {}),
          },
        });
        const d = res?.data?.data || res?.data || {};
        if (d.builtApp && d.builtApp.appKey) {
          setBuiltApps((prev) => prev.map((a) => (a.appKey === appItem.appKey ? d.builtApp : a)));
          setBuiltAppSelected((prev) => (prev?.appKey === appItem.appKey ? d.builtApp : prev));
        }
        setBuiltAppPlanOpenKey(null);
        setBuiltAppPlanResults((prev) => ({ ...prev, [appItem.appKey]: null }));
        const warnTxt = formatBuildWarningsText(d);
        setNotice({
          type: d.ok === false ? 'error' : 'ok',
          text: `Đã cập nhật "${appItem.appKey}" lên phiên bản v${d.appVersion || ((Number(appItem.version) || 1) + 1)}.${warnTxt ? ` Cảnh báo: ${warnTxt}` : ''}`,
        });
        await loadBuiltApps();
      } catch (err) {
        setNotice({
          type: 'error',
          text: err?.response?.data?.errors?.[0]?.message || err?.message || `Cập nhật "${appItem.appKey}" thất bại.`,
        });
      } finally {
        setBuiltAppBusyKey(null);
      }
    };

    const handleToggleBuiltAppVersions = async (appItem) => {
      if (!api?.request || !appItem?.appKey) return;
      if (builtAppVersionsOpenKey === appItem.appKey) {
        setBuiltAppVersionsOpenKey(null);
        return;
      }
      setBuiltAppVersionsOpenKey(appItem.appKey);
      try {
        const res = await api.request({
          url: 'dxosAi:listBuiltAppVersions',
          method: 'get',
          params: {
            appKey: appItem.appKey,
            ...(appItem.organizationId ? { organizationId: appItem.organizationId } : {}),
          },
        });
        const d = res?.data?.data || res?.data || {};
        setBuiltAppVersionsMap((prev) => ({ ...prev, [appItem.appKey]: d }));
      } catch (err) {
        setNotice({
          type: 'error',
          text: err?.response?.data?.errors?.[0]?.message || err?.message || `Không tải được lịch sử phiên bản của "${appItem.appKey}".`,
        });
      }
    };

    const handleRollbackBuiltApp = async (appItem, targetVersion) => {
      if (!api?.request || !appItem?.appKey || builtAppBusyKey) return;
      setBuiltAppBusyKey(appItem.appKey);
      setNotice(null);
      try {
        const res = await api.request({
          url: 'dxosAi:rollbackBuiltApp',
          method: 'post',
          data: {
            appKey: appItem.appKey,
            targetVersion,
            ...(appItem.organizationId ? { organizationId: appItem.organizationId } : {}),
          },
        });
        const d = res?.data?.data || res?.data || {};
        const warnTxt = formatBuildWarningsText(d);
        setNotice({
          type: d.ok === false ? 'error' : 'ok',
          text: `Đã hoàn tác "${appItem.appKey}" về cấu hình v${d.restoredFromVersion || targetVersion} (phiên bản mới v${d.appVersion || ''}).${warnTxt ? ` Cảnh báo: ${warnTxt}` : ''}`,
        });
        await loadBuiltApps();
        const verRes = await api.request({
          url: 'dxosAi:listBuiltAppVersions',
          method: 'get',
          params: {
            appKey: appItem.appKey,
            ...(appItem.organizationId ? { organizationId: appItem.organizationId } : {}),
          },
        });
        setBuiltAppVersionsMap((prev) => ({ ...prev, [appItem.appKey]: verRes?.data?.data || verRes?.data || {} }));
      } catch (err) {
        setNotice({
          type: 'error',
          text: err?.response?.data?.errors?.[0]?.message || err?.message || `Hoàn tác "${appItem.appKey}" thất bại.`,
        });
      } finally {
        setBuiltAppBusyKey(null);
      }
    };

    const handleQuickStartPlan = async (overridePrompt = null) => {
      const promptText = String(overridePrompt !== null ? overridePrompt : quickStartPrompt).trim();
      if (!api?.request || quickStartBusy) return;
      if (!promptText) {
        setNotice({ type: 'error', text: 'Vui lòng chọn mẫu gợi ý hoặc nhập mô tả ứng dụng trước khi xem trước kế hoạch.' });
        return;
      }
      setQuickStartBusy(true);
      setNotice(null);
      try {
        const res = await api.request({
          url: 'dxosAi:planBuiltApp',
          method: 'post',
          data: {
            prompt: promptText,
            ...(activeOrgId ? { organizationId: activeOrgId } : {}),
          },
        });
        const d = res?.data?.data || res?.data || {};
        setQuickStartPlan(d);
        setNotice({
          type: 'ok',
          text: `Đã phân tích kế hoạch & sơ đồ ER cho "${d.appKey || 'ứng dụng mới'}": ${d.diff?.summary || 'sẵn sàng dựng'}.`,
        });
      } catch (err) {
        setNotice({
          type: 'error',
          text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Không thể lập kế hoạch ứng dụng từ mô tả.',
        });
      } finally {
        setQuickStartBusy(false);
      }
    };

    const handleQuickStartBuild = async () => {
      const promptText = String(quickStartPrompt || '').trim();
      if (!api?.request || quickStartBusy) return;
      if (!promptText && !quickStartPlan?.candidateSpec) {
        setNotice({ type: 'error', text: 'Vui lòng nhập mô tả ứng dụng hoặc xem trước kế hoạch trước khi dựng.' });
        return;
      }
      setQuickStartBusy(true);
      setNotice(null);
      try {
        const res = await api.request({
          url: 'dxosAi:buildBuiltApp',
          method: 'post',
          data: {
            ...(promptText ? { prompt: promptText } : {}),
            ...(quickStartPlan?.candidateSpec ? { spec: quickStartPlan.candidateSpec } : {}),
            ...(activeOrgId ? { organizationId: activeOrgId } : {}),
          },
        });
        const d = res?.data?.data || res?.data || {};
        const warnTxt = formatBuildWarningsText(d);
        setQuickStartPlan(null);
        setQuickStartPrompt('');
        setQuickStartOpen(false);
        setNotice({
          type: d.ok === false ? 'error' : 'ok',
          text: `Đã dựng ứng dụng "${d.appKey || 'mới'}" (${(d.collections || []).length} bảng, cổng /p/${d.portalSlug || 'services'}).${warnTxt ? ` Cảnh báo: ${warnTxt}` : ''}`,
        });
        await loadBuiltApps();
      } catch (err) {
        setNotice({
          type: 'error',
          text: err?.response?.data?.errors?.[0]?.message || err?.message || 'Dựng ứng dụng nhanh thất bại.',
        });
      } finally {
        setQuickStartBusy(false);
      }
    };

    const tabCategories = [
      {
        id: 'overview',
        title: 'Tổng quan & Kết nối',
        subtitle: 'Cấu hình LLM (Quick-Connect), Nhân sự AI & MCP',
        items: [
          ['topology', '1. Hệ điều hành 6 Phân hệ'],
          ['workforce', '2. Quản trị Nhân sự AI Động'],
          ['mcp', '3. Cổng Enterprise MCP 2 Chiều'],
        ],
      },
      {
        id: 'build-eval',
        title: 'Xây dựng & Đánh giá AI',
        items: [
          ['built-apps', '4. Ứng dụng Đã dựng (Built Apps)'],
          ['audit', '5. Nhật ký Kiểm toán'],
          ['traces', '6. Agent Trace Waterfall'],
          ['eval-lab', '7. Eval Lab'],
        ],
      },
      {
        id: 'governance',
        title: 'Kiểm soát & Phê duyệt',
        items: [
          ['hitl', '8. Duyệt AI (HITL)'],
          ['quota', '9. Hạn mức & Chi phí AI'],
        ],
      },
    ];

    const availableTools = Array.isArray(catalog?.availableTools) ? catalog.availableTools : DEFAULT_TOOL_NAMES;
    const baseRoleOptions = Array.isArray(catalog?.roleOptions) && catalog.roleOptions.length
      ? [...DEFAULT_ROLE_OPTIONS, ...catalog.roleOptions]
      : DEFAULT_ROLE_OPTIONS;
    const roleOptions = mergeDynamicRoleOptions(baseRoleOptions, liveRoles, profiles);
    const portalOptions = mergeDynamicPortalOptions(DEFAULT_PORTALS, livePortals, profiles);
    const runtimeVersion = resolveTopologyRuntimeVersion(topology, app);
    const isPresetModel = MODEL_PRESETS.includes(customModelText);
    const discoveredOrgOptions = [
      topology?.defaultOrganizationId,
      ...(Array.isArray(topology?.organizations) ? topology.organizations : []),
      catalog?.defaultOrganizationId,
      ...(Array.isArray(catalog?.organizations) ? catalog.organizations : []),
      ...(profiles || []).map((p) => p?.organizationId),
    ].map((o) => String(o || '').trim()).filter((o) => o && o.toLowerCase() !== 'all');
    const orgOptions = [...new Set([...discoveredOrgOptions, ...(discoveredOrgOptions.length ? [] : [quotaOrg])].filter(Boolean))];
    const activeOrgId = String(quotaOrg || resolveStudioDefaultOrg({ topology, catalog, profiles, app }) || orgOptions[0] || '').trim();
    const dayUsage = quotaSummary?.dayUsage || quotaSummary?.usage || {};
    const limits = quotaSummary?.limits || {};
    const allTimeTotals = quotaSummary?.allTimeTotals || quotaSummary?.auditTotals || {};

    if (forbidden) {
      return h('div', {
        'data-testid': 'dxos-ai-studio-forbidden',
        style: { padding: 24, maxWidth: 720, margin: '24px auto', borderRadius: 10, border: '1px solid #e2e8f0', borderLeft: '3px solid #dc2626', background: '#ffffff', color: '#0f172a' },
      },
        h('h2', { style: { margin: '0 0 8px', fontSize: 18, color: '#dc2626' } }, '403 — Chỉ Quản trị viên mới truy cập được DX-OS AI Studio'),
        h('p', { style: { margin: 0, fontSize: 13, color: '#475569' } }, 'Tài khoản hiện tại không có quyền quản trị nhân sự AI và cổng Enterprise MCP.'),
      );
    }

    return h('div', {
      'data-testid': 'dxos-ai-studio-page',
      style: { maxWidth: 1360, margin: '0 auto', padding: 20, background: '#f8fafc', minHeight: '100%', borderRadius: 10, display: 'grid', gap: 16, color: '#0f172a', fontVariantNumeric: 'tabular-nums' },
    },
      h('style', null, [
        '.dxos-studio-shell{display:grid;gap:14px;align-items:start;}',
        '.dxos-studio-sidebar{display:flex;flex-wrap:wrap;gap:10px;align-items:stretch;justify-content:space-between;padding:10px 12px;border-radius:10px;border:1px solid #e2e8f0;background:#ffffff;}',
        '.dxos-studio-tab-group{display:flex;flex-direction:column;gap:6px;flex:1 1 260px;min-width:0;padding:8px 10px;border-radius:8px;border:1px solid #f1f5f9;background:#f8fafc;}',
        '.dxos-studio-main{min-width:0;display:grid;gap:14px;}',
        '@media (max-width:1024px){.dxos-studio-tab-group{flex:1 1 100%;}}',
      ].join('')),
      h('div', { 'data-testid': 'dxos-ai-studio-header', style: { display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center', padding: '12px 16px', borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff' } },
        h('div', { style: { minWidth: 0, flex: '1 1 420px' } },
          h('h1', { 'data-testid': 'dxos-ai-studio-heading', style: { margin: '0 0 3px', fontSize: 18, fontWeight: 700, color: '#0f172a', letterSpacing: '-0.01em' } },
            'DX-OS AI Studio'),
          h('p', { 'data-testid': 'dxos-ai-studio-subtitle', style: { margin: 0, color: '#475569', fontSize: 12.5, lineHeight: 1.45 } },
            `Điều phối 6 phân hệ AI Workforce, Enterprise MCP 2 chiều & LLM Gateway — Plane #6 NocoBase ${runtimeVersion} · Powered by NocoBase (https://www.nocobase.com).`),
        ),
        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
          h('button', { type: 'button', onClick: handleBootstrap, disabled: busy, style: btnStyle(true) },
            busy ? 'Đang đồng bộ…' : 'Đồng bộ 7 Blueprints & MCP'),
          h('button', {
            type: 'button',
            'data-testid': 'dxos-studio-refresh-btn',
            onClick: async () => {
              await loadAll();
              if (!clientDenied && !forbidden) {
                await loadQuota(quotaOrg);
                if (tab === 'hitl') await loadApprovals(approvalStatusFilter);
                if (tab === 'built-apps') await loadBuiltApps();
              }
            },
            disabled: busy,
            style: btnStyle(false),
          }, 'Làm mới'),
        ),
      ),

      notice ? h('div', {
        style: {
          padding: '10px 14px', borderRadius: 10, fontSize: 13,
          border: '1px solid #e2e8f0',
          borderLeft: `3px solid ${notice.type === 'error' ? '#dc2626' : '#16a34a'}`,
          background: '#ffffff',
          color: notice.type === 'error' ? '#dc2626' : '#166534',
        },
      }, notice.text) : null,

      h('div', { className: 'dxos-studio-shell' },
        h('aside', {
          role: 'tablist',
          'aria-label': 'Điều hướng DX-OS AI Studio',
          'data-testid': 'dxos-studio-sidebar',
          className: 'dxos-studio-sidebar',
        },
          tabCategories.map((cat) => h('div', {
            key: cat.id,
            role: 'group',
            'aria-label': cat.title,
            className: 'dxos-studio-tab-group',
          },
            h('div', { style: { fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', padding: '0 2px' } },
              cat.title),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' } },
              cat.items.map(([key, label]) => h('button', {
                key,
                type: 'button',
                role: 'tab',
                'data-testid': `dxos-tab-${key}`,
                'aria-selected': tab === key,
                onClick: () => setTab(key),
                style: {
                  padding: '5px 12px',
                  borderRadius: 999,
                  cursor: 'pointer',
                  fontSize: 12,
                  fontWeight: tab === key ? 600 : 500,
                  lineHeight: 1.35,
                  whiteSpace: 'nowrap',
                  border: tab === key ? '1px solid #1677ff' : '1px solid #e2e8f0',
                  background: tab === key ? '#1677ff' : '#ffffff',
                  color: tab === key ? '#ffffff' : '#334155',
                },
              }, label)),
            ),
          )),
        ),

        h('div', { className: 'dxos-studio-main' },
          (tab === 'topology' || tab === 'workforce' || tab === 'mcp') ? h('div', {
            'data-testid': 'dxos-quick-connect-llm-card',
            style: { padding: 16, borderRadius: 10, border: '1px solid #e2e8f0', borderTop: '2px solid #1677ff', background: '#ffffff', display: 'grid', gap: 10 },
          },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 } },
              h('div', null,
                h('strong', { style: { fontSize: 14, color: '#0f172a' } }, 'Kết nối nhanh LLM Key (1-Click Quick-Connect cho AI Architect)'),
                h('div', { style: { fontSize: 12, color: '#475569' } },
                  'Nhập API key OpenAI, Gemini, Anthropic, DeepSeek, Ollama hoặc 9router để lưu vào llmServices và tự động gắn cho dxos-architect & các trợ lý chưa gán.'),
              ),
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                llmHealth ? h('span', {
                  'data-testid': 'dxos-llm-health-status',
                  style: badgeStyle(llmHealth.ok ? '#dcfce7' : '#fee2e2', llmHealth.ok ? '#166534' : '#dc2626'),
                }, llmHealth.ok
                  ? `LLM Sẵn sàng (${llmHealth.llmService || 'active'}${llmHealth.modelName ? `: ${llmHealth.modelName}` : ''})`
                  : `${llmHealth.code || 'LLM_UNAVAILABLE'}${llmHealth.status ? ` (${llmHealth.status})` : ''}`) : null,
                h('button', {
                  type: 'button',
                  'data-testid': 'dxos-llm-health-btn',
                  onClick: handleCheckLlmHealth,
                  disabled: llmHealthBusy || qcBusy,
                  style: btnStyle(false),
                }, llmHealthBusy ? 'Đang kiểm tra…' : 'Kiểm tra kết nối LLM'),
              ),
            ),
            h('form', {
              'data-testid': 'dxos-quick-connect-llm-form',
              onSubmit: handleQuickConnectLlm,
              style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8, alignItems: 'end' },
            },
              h('label', { style: { fontSize: 12, display: 'grid', gap: 4, color: '#0f172a' } }, 'Nhà cung cấp (Provider)',
                h('select', {
                  'data-testid': 'dxos-qc-provider-select',
                  value: qcProvider,
                  onChange: (e) => handleQuickConnectProviderChange(e.target.value),
                  style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' },
                }, Object.entries(QUICK_CONNECT_PROVIDER_DEFAULTS).map(([key, meta]) => h('option', { key, value: key }, meta.label)))),
              h('label', { style: { fontSize: 12, display: 'grid', gap: 4, color: '#0f172a' } }, 'API Key (bảo mật)',
                h('input', {
                  'data-testid': 'dxos-qc-apikey-input',
                  type: 'password',
                  autoComplete: 'off',
                  value: qcApiKey,
                  onChange: (e) => setQcApiKey(e.target.value),
                  placeholder: qcProvider === 'ollama' ? '(Không bắt buộc cho Ollama)' : 'sk-... / AIza...',
                  style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' },
                })),
              h('label', { style: { fontSize: 12, display: 'grid', gap: 4, color: '#0f172a' } }, 'Base URL',
                h('input', {
                  'data-testid': 'dxos-qc-baseurl-input',
                  value: qcBaseUrl,
                  onChange: (e) => setQcBaseUrl(e.target.value),
                  placeholder: 'https://api.openai.com/v1',
                  style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' },
                })),
              h('label', { style: { fontSize: 12, display: 'grid', gap: 4, color: '#0f172a' } }, 'Model mặc định',
                h('input', {
                  'data-testid': 'dxos-qc-model-input',
                  value: qcModelName,
                  onChange: (e) => setQcModelName(e.target.value),
                  placeholder: 'gpt-4o-mini',
                  style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' },
                })),
              h('button', {
                type: 'submit',
                'data-testid': 'dxos-qc-submit-btn',
                disabled: qcBusy,
                style: { ...btnStyle(true), height: 32 },
              }, qcBusy ? 'Đang kết nối…' : 'Kết nối & Gắn AI Architect'),
            ),
            llmHealth && !llmHealth.ok && llmHealth.message ? h('div', {
              style: { fontSize: 12, color: '#dc2626', padding: '6px 10px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca' },
            }, llmHealth.message) : null,
            llmServicesList.length ? h('div', {
              'data-testid': 'dxos-llm-services-list',
              style: { display: 'grid', gap: 6, paddingTop: 8, borderTop: '1px solid #e2e8f0' },
            },
              h('div', { style: { fontSize: 12, fontWeight: 700, color: '#0f172a' } }, `Nhà cung cấp LLM đã cấu hình (${llmServicesList.length})`),
              llmServicesList.map((svc) => {
                const selectedModel = llmModelSelections[svc.name] ?? svc.defaultModel ?? svc.models?.[0]?.value ?? '';
                const modelOptions = Array.isArray(svc.models) ? svc.models : [];
                return h('div', {
                  key: svc.name,
                  'data-testid': `dxos-llm-service-row-${svc.name}`,
                  style: {
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '8px 10px',
                    borderRadius: 10,
                    background: '#f8fafc',
                    border: svc.isArchitectDefault ? '1px solid #1677ff' : '1px solid #e2e8f0',
                    fontSize: 12,
                  },
                },
                  h('div', { style: { display: 'grid', gap: 2 } },
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                      h('strong', null, svc.name),
                      h('span', { style: badgeStyle('#eff6ff', '#1677ff') }, svc.provider),
                      svc.isArchitectDefault ? h('span', { style: badgeStyle('#dcfce7', '#166534') }, 'Đang gắn AI Architect') : null,
                      svc.hasApiKey ? h('span', { style: badgeStyle('#f1f5f9', '#334155') }, `Key: ${svc.maskedApiKey || '****'}`) : null,
                    ),
                    svc.baseURL ? h('span', { style: { fontSize: 11, color: '#64748b' } }, svc.baseURL) : null,
                  ),
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                    modelOptions.length > 0
                      ? h('select', {
                          'data-testid': `dxos-llm-switch-model-${svc.name}`,
                          value: selectedModel,
                          onChange: (e) => setLlmModelSelections((prev) => ({ ...prev, [svc.name]: e.target.value })),
                          style: { padding: '4px 8px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a' },
                        }, modelOptions.map((m) => h('option', { key: m.value, value: m.value }, m.label || m.value)))
                      : h('input', {
                          'data-testid': `dxos-llm-switch-model-${svc.name}`,
                          value: selectedModel,
                          onChange: (e) => setLlmModelSelections((prev) => ({ ...prev, [svc.name]: e.target.value })),
                          placeholder: 'modelName',
                          style: { padding: '4px 8px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, width: 150, background: '#ffffff', color: '#0f172a' },
                        }),
                    h('button', {
                      type: 'button',
                      'data-testid': `dxos-llm-switch-btn-${svc.name}`,
                      disabled: llmServicesBusy || !String(selectedModel || '').trim(),
                      onClick: () => handleSwitchLlmModel(svc.name, selectedModel),
                      style: btnStyle(false),
                    }, 'Đổi model'),
                    h('button', {
                      type: 'button',
                      'data-testid': `dxos-llm-delete-btn-${svc.name}`,
                      disabled: llmServicesBusy,
                      onClick: () => setConfirmDialog({
                        kind: 'deleteLlmService',
                        serviceName: svc.name,
                        title: `Xóa dịch vụ LLM "${svc.name}"?`,
                        message: 'Thao tác này sẽ xóa cấu hình dịch vụ LLM và gỡ liên kết khỏi các trợ lý mặc định đang trỏ tới nó.',
                        confirmLabel: 'Xóa dịch vụ LLM',
                      }),
                      style: btnStyle(false, true),
                    }, 'Xóa'),
                  ),
                );
              }),
            ) : null,
          ) : null,

          tab === 'topology' ? h('div', { style: { display: 'grid', gap: 12 } },
            h('div', { style: { padding: 14, borderRadius: 10, background: '#ffffff', border: '1px solid #e2e8f0', fontSize: 13, color: '#334155' } },
              topology?.positioningStatement || `LatticeDX điều phối đồng bộ 6 phân hệ Enterprise Digital OS; NocoBase ${runtimeVersion} là phân hệ lưu trữ & metadata (Plane #6).`),
            h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 } },
              (topology?.planes || []).map((p) => h('div', {
                key: p.key,
                style: { padding: 16, borderRadius: 10, border: p.key === 'aiWorkforceAndMcp' ? '1px solid #1677ff' : '1px solid #e2e8f0', borderTop: p.key === 'aiWorkforceAndMcp' ? '2px solid #1677ff' : '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 8 },
              },
                h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 } },
                  h('strong', { style: { fontSize: 14, color: '#0f172a' } }, `Phân hệ #${p.order}: ${p.name}`),
                  h('span', { style: badgeStyle(p.healthy ? '#dcfce7' : '#fef3c7', p.healthy ? '#166534' : '#92400e') }, p.healthy ? 'Sẵn sàng' : 'Chờ kết nối'),
                ),
                h('div', { style: { fontSize: 12, color: '#475569' } }, (p.technologies || []).join(' · ')),
                h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, fontVariantNumeric: 'tabular-nums' } },
                  formatMetricEntries(p.metrics).map((m) => h('span', {
                    key: m.key,
                    style: {
                      padding: '2px 8px',
                      borderRadius: 6,
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      fontSize: 11,
                      color: '#334155',
                      fontVariantNumeric: 'tabular-nums',
                    },
                  }, `${m.label}: ${m.value}`)),
                ),
              )),
            ),
          ) : null,

      tab === 'workforce' ? (() => {
        const visibleProfiles = (profiles || []).filter((p) => !isBuiltinBotProfile(p));
        return h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(280px, 1fr) minmax(380px, 1.4fr)', gap: 16, alignItems: 'start' } },
        h('div', { style: { display: 'grid', gap: 10 } },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
            h('strong', { style: { fontSize: 15 } }, `Nhân sự AI (${visibleProfiles.length})`),
            h('button', { type: 'button', onClick: () => selectDraft(createEmptyProfileDraft(resolveStudioDefaultOrg({ topology, catalog, profiles: visibleProfiles, app }))), style: btnStyle(false) }, '+ Tạo mới'),
          ),
          visibleProfiles.map((p) => h('div', {
            key: p.username,
            style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#fff', display: 'grid', gap: 6 },
          },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 } },
              h('div', null,
                h('strong', { style: { fontSize: 14 } }, p.nickname),
                h('div', { style: { fontSize: 11, color: '#64748b' } }, `@${p.username} · ${p.position || p.departmentScope}`),
              ),
              p.isAdminBuilder ? h('span', { style: badgeStyle('#fef3c7', '#92400e') }, 'Admin Builder') : h('span', { style: badgeStyle('#e0f2fe', '#075985') }, 'Nhân sự AI'),
            ),
            h('div', { style: { fontSize: 11, color: '#475569' } }, `Roles: ${(p.allowedRoles || []).join(', ') || '—'} · Portals: ${(p.portalBindings || []).join(', ') || '—'}`),
            h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
              h('button', { type: 'button', onClick: () => selectDraft(p), style: btnStyle(false) }, 'Chỉnh sửa'),
              h('button', { type: 'button', onClick: () => selectDraft(buildProfileDraftFromStarter(p)), style: btnStyle(false) }, 'Nhân bản'),
              h('button', {
                type: 'button',
                'data-testid': `dxos-profile-delete-${p.username}`,
                onClick: () => setConfirmDialog({
                  kind: 'deleteProfile',
                  username: p.username,
                  title: `Xóa nhân sự AI "${p.username}"?`,
                  message: 'Hành động này sẽ xóa cấu hình nhân sự AI trong DX-OS và đồng bộ gỡ khỏi NocoBase aiEmployees.',
                  confirmLabel: 'Xác nhận Xóa',
                }),
                style: btnStyle(false, true),
              }, 'Xóa'),
            ),
          )),
        ),

        h('form', {
          onSubmit: handleSaveProfile,
          style: { padding: 16, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 10 },
        },
          h('strong', { style: { fontSize: 15, color: '#0f172a' } }, `Biên tập Nhân sự AI: ${draft.username || '(tạo mới)'}`),
          h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 } },
            h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'Slug định danh (username)',
              h('input', { 'data-testid': 'dxos-profile-username-input', value: draft.username, onChange: (e) => setDraft({ ...draft, username: e.target.value }), placeholder: 'vd: hr-ops-ai', style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' } })),
            h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'Tên hiển thị (nickname)',
              h('input', { 'data-testid': 'dxos-profile-nickname-input', value: draft.nickname, onChange: (e) => setDraft({ ...draft, nickname: e.target.value }), placeholder: 'Trợ lý Nhân sự AI', style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' } })),
            h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'Chức danh / Phân hệ',
              h('input', { value: draft.position, onChange: (e) => setDraft({ ...draft, position: e.target.value }), style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' } })),
            h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'Tổ chức (organizationId)',
              h('input', { 'data-testid': 'dxos-profile-org-input', value: draft.organizationId || '', onChange: (e) => setDraft({ ...draft, organizationId: e.target.value }), placeholder: 'vd: ctu-main', style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' } })),
            h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'Phạm vi phòng ban (departmentScope)',
              h('input', { 'data-testid': 'dxos-profile-department-input', value: draft.departmentScope || '', onChange: (e) => setDraft({ ...draft, departmentScope: e.target.value }), placeholder: 'vd: general, hr, it-ot', style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' } })),
            h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'LLM Service / Model',
              h('select', {
                'data-testid': 'dxos-model-preset-select',
                value: !customModelMode && isPresetModel ? customModelText : '__custom__',
                onChange: (e) => {
                  const v = e.target.value;
                  if (v === '__custom__') {
                    setCustomModelMode(true);
                    return;
                  }
                  setCustomModelMode(false);
                  setCustomModelText(v);
                  const { llmService, modelName } = parseModelSelection(v);
                  setDraft({ ...draft, llmService, modelName });
                },
                style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' },
              },
                MODEL_PRESETS.map((preset) => h('option', { key: preset, value: preset }, preset)),
                h('option', { value: '__custom__' }, 'Tùy chỉnh (nhập service:model)...'),
              ),
              h('input', {
                'data-testid': 'dxos-model-custom-input',
                value: customModelText,
                onChange: (e) => {
                  const raw = e.target.value;
                  setCustomModelText(raw);
                  setCustomModelMode(!MODEL_PRESETS.includes(raw));
                  const colonIdx = raw.indexOf(':');
                  if (colonIdx >= 0) {
                    const nextService = raw.slice(0, colonIdx).trim();
                    const nextModel = raw.slice(colonIdx + 1).trim();
                    setDraft({
                      ...draft,
                      ...(nextService ? { llmService: nextService } : {}),
                      ...(nextModel ? { modelName: nextModel } : {}),
                    });
                  } else if (raw.trim()) {
                    setDraft({ ...draft, modelName: raw.trim() });
                  }
                },
                placeholder: 'vd: quick-deepseek:deepseek-flash',
                style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' },
              }),
            ),
          ),
          h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'Lời chào mặc định (Greeting)',
            h('input', { 'data-testid': 'dxos-profile-greeting-input', value: draft.greeting || '', onChange: (e) => setDraft({ ...draft, greeting: e.target.value }), placeholder: 'Xin chào! Tôi là trợ lý AI DX-OS...', style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' } })),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 12, padding: '8px 10px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' } },
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' } },
              h('input', {
                type: 'checkbox',
                'data-testid': 'dxos-profile-enabled-checkbox',
                checked: draft.enabled !== false,
                onChange: (e) => setDraft({ ...draft, enabled: Boolean(e.target.checked) }),
              }),
              'Kích hoạt nhân sự AI (enabled)'),
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' } },
              h('input', {
                type: 'checkbox',
                'data-testid': 'dxos-profile-admin-builder-checkbox',
                checked: Boolean(draft.isAdminBuilder),
                onChange: (e) => setDraft({ ...draft, isAdminBuilder: Boolean(e.target.checked) }),
              }),
              'Admin Builder (chỉ quản trị viên)'),
            h('label', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' } },
              h('input', {
                type: 'checkbox',
                'data-testid': 'dxos-profile-subagent-checkbox',
                checked: Boolean(draft.allowSubAgentDispatch),
                onChange: (e) => setDraft({ ...draft, allowSubAgentDispatch: Boolean(e.target.checked) }),
              }),
              'Cho phép điều phối Sub-Agent'),
          ),
          h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'SOP & System Prompt',
            h('textarea', { rows: 3, value: draft.systemPrompt, onChange: (e) => setDraft({ ...draft, systemPrompt: e.target.value }), style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a' } })),
          h('div', { style: { display: 'grid', gap: 4 } },
            h('span', { style: { fontSize: 12, fontWeight: 600 } }, 'Vai trò được phép dùng (Role ACL)'),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
              roleOptions.map((role) => h('button', {
                key: role,
                type: 'button',
                'data-testid': `dxos-role-chip-${role}`,
                onClick: () => setDraft((prev) => ({ ...prev, allowedRoles: toggleArrayItem(prev.allowedRoles, role) })),
                style: { ...btnStyle((draft.allowedRoles || []).includes(role)), padding: '3px 8px', fontSize: 11 },
              }, role)),
            ),
          ),
          h('div', { style: { display: 'grid', gap: 4 } },
            h('span', { style: { fontSize: 12, fontWeight: 600 } }, 'Cổng Portal gắn AI Agent Strip'),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
              portalOptions.map((slug) => h('button', {
                key: slug,
                type: 'button',
                'data-testid': `dxos-portal-chip-${slug}`,
                onClick: () => setDraft((prev) => ({ ...prev, portalBindings: toggleArrayItem(prev.portalBindings, slug) })),
                style: { ...btnStyle((draft.portalBindings || []).includes(slug)), padding: '3px 8px', fontSize: 11 },
              }, `/p/${slug}`)),
            ),
          ),
          h('div', { style: { display: 'grid', gap: 6 } },
            h('span', { style: { fontSize: 12, fontWeight: 600 } }, 'Ma trận quyền Công cụ Unified (ALLOW / ASK / OFF)'),
            availableTools.map((toolName) => h('div', {
              key: toolName,
              style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, padding: '5px 8px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 },
            },
              h('span', null, toolName),
              h('select', {
                value: draft.toolPermissions?.[toolName] || 'OFF',
                onChange: (e) => setDraft({
                  ...draft,
                  toolPermissions: { ...(draft.toolPermissions || {}), [toolName]: e.target.value },
                }),
                style: { padding: '3px 8px', borderRadius: 6, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontSize: 12 },
              },
                h('option', { value: 'OFF' }, 'OFF (Ẩn)'),
                h('option', { value: 'ASK' }, 'ASK (Hỏi xác nhận)'),
                h('option', { value: 'ALLOW' }, 'ALLOW (Tự chạy)'),
              ),
            )),
          ),
          h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'Kết nối MCP Outbound (JSON)',
            h('textarea', { rows: 3, value: mcpText, onChange: (e) => setMcpText(e.target.value), style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontFamily: 'monospace', fontSize: 11 } })),
          h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'Quick Prompts gắn Block Strip (JSON)',
            h('textarea', { rows: 3, value: promptsText, onChange: (e) => setPromptsText(e.target.value), style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontFamily: 'monospace', fontSize: 11 } })),
          h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, paddingBottom: 76 } },
            h('button', { type: 'submit', disabled: busy, style: btnStyle(true) }, busy ? 'Đang đồng bộ…' : 'Lưu & Đồng bộ 2 Chiều xuống NocoBase'),
          ),
        ),
      );
      })() : null,

      tab === 'mcp' ? (() => {
        const mcpQ = String(mcpSearch || '').trim().toLowerCase();
        const entTools = (mcpCatalog?.enterpriseTools || []).filter((t) => !mcpQ || `${t.name} ${t.description}`.toLowerCase().includes(mcpQ));
        const itOtTools = (mcpCatalog?.itOtTools || []).filter((t) => !mcpQ || `${t.name} ${t.description}`.toLowerCase().includes(mcpQ));
        const resources = mcpCatalog?.resources || [
          { uri: 'dxos://topology/planes', name: 'LatticeDX 6-Plane Topology' },
          { uri: 'dxos://itot/health', name: 'LatticeDX IT/OT Connector Health' },
        ];
        const templates = mcpCatalog?.resourceTemplates || [];
        const prompts = mcpCatalog?.prompts || [];
        const agentCard = mcpCatalog?.agentCard || null;
        const entCheck = mcpEndpointChecks.enterprise || null;
        const itOtCheck = mcpEndpointChecks.itot || null;
        const snippetText = mcpCatalog?.configSnippet || JSON.stringify({
          mcpServers: {
            'latticedx-enterprise': {
              transport: 'http',
              url: `${typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'http://127.0.0.1:13015'}/api/dxos-mcp`,
              headers: { Authorization: 'Bearer <YOUR_NOCOBASE_BEARER_TOKEN>' },
            },
            'latticedx-itot': {
              transport: 'http',
              url: `${typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'http://127.0.0.1:13015'}/api/dxos-mcp/it-ot`,
              headers: { Authorization: 'Bearer <YOUR_NOCOBASE_BEARER_TOKEN>' },
            },
          },
        }, null, 2);
        return h('div', { 'data-testid': 'dxos-mcp-panel', style: { padding: 18, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 14, fontVariantNumeric: 'tabular-nums' } },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 } },
            h('div', null,
              h('h3', { style: { margin: '0 0 4px', fontSize: 16, color: '#0f172a' } }, '3. Cổng Streamable HTTP MCP 2 Chiều & A2A Agent Card (JSON-RPC 2.0)'),
              h('div', { style: { fontSize: 12, color: '#64748b', fontVariantNumeric: 'tabular-nums' } },
                `Enterprise Tools: ${(mcpCatalog?.enterpriseTools || []).length} · IT/OT Tools: ${(mcpCatalog?.itOtTools || []).length} · Resources: ${resources.length} · Prompts: ${prompts.length}${mcpLoading ? ' · Đang tải…' : ''}`),
            ),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
              h('input', {
                'data-testid': 'dxos-mcp-search-input',
                value: mcpSearch,
                onChange: (e) => setMcpSearch(e.target.value),
                placeholder: 'Lọc công cụ MCP…',
                style: { padding: '6px 10px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontSize: 12 },
              }),
              h('button', {
                type: 'button',
                'data-testid': 'dxos-mcp-refresh-btn',
                onClick: loadMcpCatalog,
                disabled: mcpLoading,
                style: btnStyle(false),
              }, mcpLoading ? 'Đang tải…' : 'Tải lại Catalog MCP'),
            ),
          ),
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 10 } },
            h('div', { style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'grid', gap: 8 } },
              h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 } },
                h('strong', { style: { fontSize: 13 } }, 'Inbound Enterprise MCP'),
                entCheck ? h('span', { 'data-testid': 'dxos-mcp-enterprise-status', style: badgeStyle(entCheck.ok ? '#dcfce7' : '#fee2e2', entCheck.ok ? '#166534' : '#dc2626') },
                  entCheck.testing ? 'Đang ping…' : (entCheck.ok ? `OK (${entCheck.latencyMs || 0}ms)` : `Lỗi: ${entCheck.error || entCheck.status}`)) : null,
              ),
              h('code', { style: { fontSize: 12 } }, mcpCatalog?.endpoints?.enterprise || '/api/dxos-mcp'),
              h('div', { style: { fontSize: 12, color: '#475569' } }, 'Phơi toàn bộ công cụ lọc theo vai trò JWT (Admin Builder ẩn hoàn toàn với non-admin).'),
              h('button', {
                type: 'button',
                'data-testid': 'dxos-mcp-ping-enterprise-btn',
                onClick: () => handleTestMcpEndpoint('enterprise'),
                disabled: Boolean(entCheck?.testing),
                style: btnStyle(true),
              }, entCheck?.testing ? 'Đang kiểm tra…' : 'Kiểm tra /api/dxos-mcp'),
            ),
            h('div', { style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'grid', gap: 8 } },
              h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 } },
                h('strong', { style: { fontSize: 13 } }, 'IT/OT Outbound Loop MCP'),
                itOtCheck ? h('span', { 'data-testid': 'dxos-mcp-itot-status', style: badgeStyle(itOtCheck.ok ? '#dcfce7' : '#fee2e2', itOtCheck.ok ? '#166534' : '#dc2626') },
                  itOtCheck.testing ? 'Đang ping…' : (itOtCheck.ok ? `OK (${itOtCheck.latencyMs || 0}ms)` : `Lỗi: ${itOtCheck.error || itOtCheck.status}`)) : null,
              ),
              h('code', { style: { fontSize: 12 } }, mcpCatalog?.endpoints?.itot || '/api/dxos-mcp/it-ot'),
              h('div', { style: { fontSize: 12, color: '#475569' } }, 'Telemetry Orion-LD, timeline sự cố, healthcheck stack & outbox/webhook (timeout 5000ms).'),
              h('button', {
                type: 'button',
                'data-testid': 'dxos-mcp-ping-itot-btn',
                onClick: () => handleTestMcpEndpoint('itot'),
                disabled: Boolean(itOtCheck?.testing),
                style: btnStyle(false),
              }, itOtCheck?.testing ? 'Đang kiểm tra…' : 'Kiểm tra /api/dxos-mcp/it-ot'),
            ),
          ),
          agentCard ? h('div', { 'data-testid': 'dxos-mcp-a2a-card', style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', borderLeft: '3px solid #1677ff', background: '#f8fafc', display: 'grid', gap: 6, fontSize: 12 } },
            h('strong', { style: { color: '#0f172a' } }, `A2A Agent Card: ${agentCard.name || 'LatticeDX'} (${mcpCatalog?.endpoints?.agentCard || '/.well-known/agent-card.json'} · ${mcpCatalog?.endpoints?.a2a || '/api/dxos-a2a'})`),
            h('div', { style: { color: '#334155' } }, agentCard.description || ''),
            h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
              (agentCard.skills || []).map((sk) => h('span', { key: sk.id || sk.name, style: badgeStyle('#eff6ff', '#1677ff') }, `${sk.name || sk.id}`))),
          ) : null,
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 } },
            h('div', { style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', display: 'grid', gap: 8 } },
              h('strong', { style: { fontSize: 13 } }, `Công cụ Enterprise MCP (${entTools.length})`),
              !entTools.length ? h('div', { style: { fontSize: 12, color: '#64748b' } }, 'Không có công cụ khớp tìm kiếm.')
                : h('div', { style: { display: 'grid', gap: 6, maxHeight: 260, overflowY: 'auto' } },
                  entTools.map((t) => h('div', { key: t.name, style: { padding: 8, borderRadius: 6, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12 } },
                    h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 6 } },
                      h('code', { style: { fontWeight: 700 } }, t.name),
                      h('span', { style: badgeStyle(t.adminOnly ? '#fef3c7' : '#dcfce7', t.adminOnly ? '#92400e' : '#166534') }, t.adminOnly ? 'Admin' : 'Unified'),
                    ),
                    h('div', { style: { color: '#475569', marginTop: 4 } }, t.description || ''),
                  ))),
            ),
            h('div', { style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', display: 'grid', gap: 8 } },
              h('strong', { style: { fontSize: 13 } }, `Công cụ IT/OT MCP (${itOtTools.length})`),
              !itOtTools.length ? h('div', { style: { fontSize: 12, color: '#64748b' } }, 'Không có công cụ IT/OT khớp tìm kiếm.')
                : h('div', { style: { display: 'grid', gap: 6, maxHeight: 260, overflowY: 'auto' } },
                  itOtTools.map((t) => h('div', { key: t.name, style: { padding: 8, borderRadius: 6, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12 } },
                    h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 6 } },
                      h('code', { style: { fontWeight: 700 } }, t.name),
                      h('span', { style: badgeStyle('#e0e7ff', '#3730a3') }, t.defaultPermission || 'ALLOW'),
                    ),
                    h('div', { style: { color: '#475569', marginTop: 4 } }, t.description || ''),
                  ))),
            ),
          ),
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10, fontSize: 12 } },
            h('div', { style: { padding: 10, borderRadius: 8, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'grid', gap: 4 } },
              h('strong', null, `MCP Resources & Templates (${resources.length + templates.length})`),
              resources.map((r) => h('div', { key: r.uri }, h('code', null, r.uri), ` — ${r.name || ''}`)),
              templates.map((rt) => h('div', { key: rt.uriTemplate }, h('code', null, rt.uriTemplate), ` — ${rt.name || ''}`)),
            ),
            h('div', { style: { padding: 10, borderRadius: 8, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'grid', gap: 4 } },
              h('strong', null, `MCP Prompts (${prompts.length})`),
              prompts.length ? prompts.map((p) => h('div', { key: p.name }, h('code', null, p.name), ` — ${p.title || p.description || ''}`))
                : h('div', { style: { color: '#64748b' } }, 'Chưa tải danh sách MCP Prompts.'),
            ),
          ),
          h('div', { style: { display: 'grid', gap: 6 } },
            h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 } },
              h('strong', { style: { fontSize: 12 } }, 'Cấu hình MCP Client Mẫu (Bearer Placeholder — an toàn không lộ JWT)'),
              h('button', {
                type: 'button',
                'data-testid': 'dxos-mcp-copy-snippet-btn',
                onClick: async () => {
                  try {
                    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                      await navigator.clipboard.writeText(snippetText);
                      setNotice({ type: 'ok', text: 'Đã sao chép cấu hình MCP mẫu vào clipboard.' });
                      return;
                    }
                  } catch {
                    // Fall through to visible manual-copy notice
                  }
                  setNotice({ type: 'error', text: 'Trình duyệt không cho phép tự động sao chép — vui lòng bôi đen đoạn JSON bên dưới.' });
                },
                style: btnStyle(false),
              }, 'Sao chép Snippet'),
            ),
            h('pre', {
              'data-testid': 'dxos-mcp-config-snippet',
              style: { margin: 0, padding: 10, borderRadius: 8, background: '#0f172a', color: '#e2e8f0', fontSize: 11, overflowX: 'auto' },
            }, snippetText),
          ),
        );
      })() : null,

      tab === 'audit' ? (() => {
        const agentChoices = mergeUniqueChoices(
          knownAuditAgents,
          (profiles || []).map((p) => String(p?.username || '').trim()).filter(Boolean),
          (auditItems || []).map((i) => String(i?.aiEmployee || i?.actorUsername || '').trim()).filter(Boolean),
          auditAgentFilter && auditAgentFilter !== 'all' ? [auditAgentFilter] : [],
        );
        const channelChoices = mergeUniqueChoices(
          knownAuditChannels,
          (auditItems || []).map((i) => String(i?.channel || '').trim()).filter(Boolean),
          auditChannelFilter && auditChannelFilter !== 'all' ? [auditChannelFilter] : [],
        );
        const q = String(auditSearch || '').trim().toLowerCase();
        const filteredAuditItems = (auditItems || []).filter((item) => {
          if (auditStatusFilter !== 'all' && String(item.status || '').toLowerCase() !== auditStatusFilter) return false;
          if (auditChannelFilter !== 'all' && String(item.channel || '').trim() !== auditChannelFilter) return false;
          const agentVal = String(item.aiEmployee || item.actorUsername || '').trim();
          if (auditAgentFilter !== 'all' && agentVal !== auditAgentFilter) return false;
          if (!q) return true;
          const hay = `${item.toolName || ''} ${item.channel || ''} ${item.actorUsername || ''} ${item.aiEmployee || ''} ${item.resultSummary || ''} ${item.errorCode || ''}`.toLowerCase();
          return hay.includes(q);
        });
        const totalAudit = Math.max(auditTotal || 0, auditItems.length);
        const totalPages = Math.max(1, Math.ceil(totalAudit / Math.max(1, auditPageSize)));
        return h('div', { 'data-testid': 'dxos-ai-audit-tab', style: { padding: 18, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 12, fontVariantNumeric: 'tabular-nums' } },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 } },
            h('h3', { style: { margin: 0, fontSize: 16, color: '#0f172a', fontVariantNumeric: 'tabular-nums' } }, `5. Nhật ký Kiểm toán Thực thi AI & MCP (${filteredAuditItems.length} / ${totalAudit} bản ghi)`),
            h('div', { 'data-testid': 'dxos-audit-filter-bar', style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
              h('input', {
                'data-testid': 'dxos-audit-search-input',
                value: auditSearch,
                onChange: (e) => setAuditSearch(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    loadAuditLogsPage({
                      page: 1,
                      pageSize: auditPageSize,
                      channel: auditChannelFilter,
                      status: auditStatusFilter,
                      aiEmployee: auditAgentFilter,
                      q: e.target.value,
                    });
                  }
                },
                placeholder: 'Tìm công cụ, tác nhân, tóm tắt…',
                style: { padding: '6px 10px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontSize: 12, minWidth: 210 },
              }),
              h('select', {
                'data-testid': 'dxos-audit-channel-filter',
                value: auditChannelFilter,
                onChange: (e) => {
                  const v = e.target.value;
                  setAuditChannelFilter(v);
                  loadAuditLogsPage({ page: 1, channel: v });
                },
                style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a' },
              },
                h('option', { value: 'all' }, 'Tất cả kênh'),
                channelChoices.map((ch) => h('option', { key: ch, value: ch }, ch)),
              ),
              h('select', {
                'data-testid': 'dxos-audit-status-filter',
                value: auditStatusFilter,
                onChange: (e) => {
                  const v = e.target.value;
                  setAuditStatusFilter(v);
                  loadAuditLogsPage({ page: 1, status: v });
                },
                style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a' },
              },
                h('option', { value: 'all' }, 'Tất cả trạng thái'),
                h('option', { value: 'allowed' }, 'Cho phép'),
                h('option', { value: 'denied' }, 'Từ chối'),
                h('option', { value: 'degraded' }, 'Suy giảm'),
                h('option', { value: 'error' }, 'Lỗi'),
              ),
              h('select', {
                'data-testid': 'dxos-audit-agent-filter',
                value: auditAgentFilter,
                onChange: (e) => {
                  const v = e.target.value;
                  setAuditAgentFilter(v);
                  loadAuditLogsPage({ page: 1, aiEmployee: v });
                },
                style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a' },
              },
                h('option', { value: 'all' }, 'Tất cả tác nhân'),
                agentChoices.map((ag) => h('option', { key: ag, value: ag }, ag)),
              ),
              h('button', {
                type: 'button',
                'data-testid': 'dxos-audit-apply-filter-btn',
                onClick: () => loadAuditLogsPage({
                  page: 1,
                  pageSize: auditPageSize,
                  channel: auditChannelFilter,
                  status: auditStatusFilter,
                  aiEmployee: auditAgentFilter,
                  q: auditSearch,
                }),
                style: btnStyle(true),
              }, 'Áp dụng lọc'),
              h('button', {
                type: 'button',
                'data-testid': 'dxos-audit-refresh-btn',
                onClick: () => loadAuditLogsPage({ page: auditPage, pageSize: auditPageSize }),
                style: btnStyle(false),
              }, 'Làm mới'),
            ),
          ),
          !filteredAuditItems.length
            ? h('div', { style: { fontSize: 13, color: '#64748b', padding: 16, textAlign: 'center', borderRadius: 10, border: '1px dashed #e2e8f0', background: '#f8fafc' } },
              auditItems.length ? 'Không có bản ghi kiểm toán nào khớp bộ lọc.' : 'Chưa có bản ghi kiểm toán nào.')
            : h('div', { style: { overflowX: 'auto', borderRadius: 10, border: '1px solid #e2e8f0' } },
              h('table', { 'data-testid': 'dxos-audit-table', style: { width: '100%', borderCollapse: 'collapse', fontSize: 12, fontVariantNumeric: 'tabular-nums' } },
                h('thead', null,
                  h('tr', { style: { background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' } },
                    h('th', { style: { padding: '8px 10px' } }, 'Thời gian (GMT+7)'),
                    h('th', { style: { padding: '8px 10px' } }, 'Công cụ'),
                    h('th', { style: { padding: '8px 10px' } }, 'Kênh'),
                    h('th', { style: { padding: '8px 10px' } }, 'Tác nhân'),
                    h('th', { style: { padding: '8px 10px' } }, 'Tóm tắt kết quả'),
                    h('th', { style: { padding: '8px 10px' } }, 'Trạng thái'),
                  ),
                ),
                h('tbody', null,
                  filteredAuditItems.map((item) => {
                    const st = String(item.status || 'allowed').toLowerCase();
                    const stLabel = AUDIT_STATUS_LABELS[st] || st;
                    return h('tr', { key: item.id, style: { borderBottom: '1px solid #f1f5f9' } },
                      h('td', { style: { padding: '8px 10px', color: '#475569', whiteSpace: 'nowrap', fontSize: 11, fontVariantNumeric: 'tabular-nums' } }, formatAuditTimeGmt7(item.createdAt)),
                      h('td', { style: { padding: '8px 10px', fontWeight: 600, color: '#0f172a', whiteSpace: 'nowrap' } }, item.toolName || '—'),
                      h('td', { style: { padding: '8px 10px', color: '#475569', whiteSpace: 'nowrap' } }, item.channel || '—'),
                      h('td', { style: { padding: '8px 10px', color: '#334155', whiteSpace: 'nowrap' } }, item.aiEmployee || item.actorUsername || item.actorUserId || 'Hệ thống'),
                      h('td', { style: { padding: '8px 10px', color: '#334155', minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' } }, item.resultSummary || '—'),
                      h('td', { style: { padding: '8px 10px', whiteSpace: 'nowrap' } },
                        h('span', { style: badgeStyle(st === 'allowed' ? '#dcfce7' : '#fee2e2', st === 'allowed' ? '#166534' : '#dc2626') },
                          `${stLabel}${item.errorCode ? ` (${item.errorCode})` : ''}`)),
                    );
                  }),
                ),
              ),
            ),
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 12, color: '#475569', fontVariantNumeric: 'tabular-nums' } },
            h('span', null, `Trang ${auditPage} / ${totalPages} · Tổng ${totalAudit} bản ghi`),
            h('div', { style: { display: 'flex', gap: 6, alignItems: 'center' } },
              h('select', {
                'data-testid': 'dxos-audit-pagesize-select',
                value: String(auditPageSize),
                onChange: (e) => {
                  const sz = Number(e.target.value) || 20;
                  setAuditPageSize(sz);
                  loadAuditLogsPage({ page: 1, pageSize: sz });
                },
                style: { padding: '4px 8px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a' },
              },
                h('option', { value: '10' }, '10 / trang'),
                h('option', { value: '20' }, '20 / trang'),
                h('option', { value: '50' }, '50 / trang'),
                h('option', { value: '100' }, '100 / trang'),
              ),
              h('button', {
                type: 'button',
                'data-testid': 'dxos-audit-prev-btn',
                disabled: auditPage <= 1,
                onClick: () => loadAuditLogsPage({ page: Math.max(1, auditPage - 1), pageSize: auditPageSize }),
                style: btnStyle(false),
              }, 'Trước'),
              h('button', {
                type: 'button',
                'data-testid': 'dxos-audit-next-btn',
                disabled: auditPage >= totalPages,
                onClick: () => loadAuditLogsPage({ page: auditPage + 1, pageSize: auditPageSize }),
                style: btnStyle(false),
              }, 'Sau'),
            ),
          ),
        );
      })() : null,

      tab === 'quota' ? h('div', {
        'data-testid': 'dxos-ai-quota-tab',
        style: { padding: 18, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 14, fontVariantNumeric: 'tabular-nums' },
      },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 } },
          h('div', null,
            h('h3', { style: { margin: '0 0 4px', fontSize: 16, color: '#0f172a' } }, '9. Hạn mức & Chi phí AI theo Tổ chức (Bền vững DB)'),
            h('div', { style: { fontSize: 12, color: '#64748b', fontVariantNumeric: 'tabular-nums' } },
              `Ngày UTC: ${quotaSummary?.day || new Date().toISOString().slice(0, 10)} · Tổ chức: ${quotaSummary?.organizationId || quotaOrg}${quotaLoading ? ' · Đang tải…' : ''}`),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            !quotaOrgCustomMode ? h('select', {
              'data-testid': 'dxos-quota-org-select',
              value: orgOptions.includes(quotaOrg) ? quotaOrg : (orgOptions[0] || '__custom__'),
              onChange: (e) => {
                const v = e.target.value;
                if (v === '__custom__') {
                  setQuotaOrgCustomMode(true);
                  return;
                }
                commitQuotaOrg(v);
              },
              style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a' },
            },
              orgOptions.map((org) => h('option', { key: org, value: org }, org)),
              h('option', { value: '__custom__' }, 'Nhập mã tổ chức khác…'),
            ) : h(React.Fragment, null,
              h('input', {
                'data-testid': 'dxos-quota-org-input',
                value: quotaOrgDraft,
                onChange: (e) => setQuotaOrgDraft(e.target.value),
                onKeyDown: (e) => {
                  if (e && e.key === 'Enter') {
                    e.preventDefault?.();
                    commitQuotaOrg(quotaOrgDraft);
                  }
                },
                placeholder: 'Mã tổ chức',
                style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontSize: 12, width: 150 },
              }),
              h('button', {
                type: 'button',
                onClick: () => commitQuotaOrg(quotaOrgDraft),
                style: btnStyle(false),
              }, 'Xem hạn mức'),
              h('button', {
                type: 'button',
                onClick: () => setQuotaOrgCustomMode(false),
                style: btnStyle(false),
              }, 'Chọn sẵn'),
            ),
          ),
        ),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 } },
          renderProgressBar(
            'Lượt gọi AI hôm nay (Calls)',
            dayUsage.calls || 0,
            limits.orgDailyCalls || 5000,
            String(dayUsage.calls || 0),
            String(limits.orgDailyCalls || 5000),
          ),
          renderProgressBar(
            'Token tiêu thụ hôm nay (Tokens)',
            dayUsage.tokens || 0,
            limits.orgDailyTokens || 5_000_000,
            String(dayUsage.tokens || 0),
            String(limits.orgDailyTokens || 5_000_000),
          ),
          renderProgressBar(
            'Chi phí ước tính hôm nay (Cost USD)',
            dayUsage.costUsd || 0,
            limits.orgDailyUsd || 50,
            `$${Number(dayUsage.costUsd || 0).toFixed(6)}`,
            `$${Number(limits.orgDailyUsd || 50)}`,
          ),
        ),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, fontVariantNumeric: 'tabular-nums' } },
          h('div', { style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff' } },
            h('div', { style: { fontSize: 11, color: '#64748b' } }, 'PII đã ẩn danh hôm nay'),
            h('strong', { style: { fontSize: 18, color: '#0f172a', fontVariantNumeric: 'tabular-nums' } }, String(dayUsage.piiRedacted || 0)),
          ),
          h('div', { style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff' } },
            h('div', { style: { fontSize: 11, color: '#64748b' } }, 'Người dùng AI hoạt động hôm nay'),
            h('strong', { style: { fontSize: 18, color: '#0f172a', fontVariantNumeric: 'tabular-nums' } }, String(dayUsage.activeUsers || 0)),
          ),
          h('div', { style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff' } },
            h('div', { style: { fontSize: 11, color: '#64748b' } }, 'Giới hạn lượt / User / ngày'),
            h('strong', { style: { fontSize: 18, color: '#0f172a', fontVariantNumeric: 'tabular-nums' } }, String(limits.userDailyCalls || 500)),
          ),
        ),
        h('div', { style: { padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'grid', gap: 8, fontVariantNumeric: 'tabular-nums' } },
          h('strong', { style: { fontSize: 13, color: '#0f172a' } }, 'Tổng tích lũy kiểm toán toàn thời gian (Lifetime Audit Totals)'),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 12, color: '#334155', fontVariantNumeric: 'tabular-nums' } },
            h('span', { style: { padding: '3px 8px', borderRadius: 6, background: '#ffffff', border: '1px solid #e2e8f0' } },
              `Bản ghi kiểm toán: ${allTimeTotals.records || 0}`),
            h('span', { style: { padding: '3px 8px', borderRadius: 6, background: '#ffffff', border: '1px solid #e2e8f0' } },
              `Prompt Tokens: ${allTimeTotals.promptTokens || 0}`),
            h('span', { style: { padding: '3px 8px', borderRadius: 6, background: '#ffffff', border: '1px solid #e2e8f0' } },
              `Completion Tokens: ${allTimeTotals.completionTokens || 0}`),
            h('span', { style: { padding: '3px 8px', borderRadius: 6, background: '#ffffff', border: '1px solid #e2e8f0' } },
              `Tổng Chi phí USD: $${Number(allTimeTotals.estimatedCostUsd || 0).toFixed(6)}`),
            h('span', { style: { padding: '3px 8px', borderRadius: 6, background: '#ffffff', border: '1px solid #e2e8f0' } },
              `Tổng PII đã che: ${allTimeTotals.piiRedactedCount || 0}`),
          ),
        ),
        h('form', {
          'data-testid': 'dxos-quota-policy-form',
          onSubmit: handleSaveQuotaPolicy,
          style: { padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'grid', gap: 10 },
        },
          h('strong', { style: { fontSize: 13, color: '#0f172a' } }, `Chỉnh sửa Chính sách Hạn mức Tổ chức (${quotaSummary?.organizationId || quotaOrg || 'chưa chọn'})`),
          h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 } },
            h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'Lượt gọi Tổ chức / ngày',
              h('input', {
                type: 'number',
                min: 1,
                'data-testid': 'dxos-quota-limit-org-calls',
                value: quotaPolicyDraft.orgDailyCalls,
                onChange: (e) => setQuotaPolicyDraft((p) => ({ ...p, orgDailyCalls: e.target.value })),
                style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontVariantNumeric: 'tabular-nums' },
              })),
            h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'Lượt gọi User / ngày',
              h('input', {
                type: 'number',
                min: 1,
                'data-testid': 'dxos-quota-limit-user-calls',
                value: quotaPolicyDraft.userDailyCalls,
                onChange: (e) => setQuotaPolicyDraft((p) => ({ ...p, userDailyCalls: e.target.value })),
                style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontVariantNumeric: 'tabular-nums' },
              })),
            h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'Token Tổ chức / ngày',
              h('input', {
                type: 'number',
                min: 100,
                'data-testid': 'dxos-quota-limit-org-tokens',
                value: quotaPolicyDraft.orgDailyTokens,
                onChange: (e) => setQuotaPolicyDraft((p) => ({ ...p, orgDailyTokens: e.target.value })),
                style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontVariantNumeric: 'tabular-nums' },
              })),
            h('label', { style: { fontSize: 12, display: 'grid', gap: 4 } }, 'Chi phí USD / ngày',
              h('input', {
                type: 'number',
                min: 0.01,
                step: '0.01',
                'data-testid': 'dxos-quota-limit-org-usd',
                value: quotaPolicyDraft.orgDailyUsd,
                onChange: (e) => setQuotaPolicyDraft((p) => ({ ...p, orgDailyUsd: e.target.value })),
                style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontVariantNumeric: 'tabular-nums' },
              })),
          ),
          h('div', { style: { display: 'flex', justifyContent: 'flex-end' } },
            h('button', {
              type: 'submit',
              'data-testid': 'dxos-quota-save-btn',
              disabled: quotaSaveBusy,
              style: btnStyle(true),
            }, quotaSaveBusy ? 'Đang lưu…' : 'Lưu Chính sách Hạn mức')),
        ),
      ) : null,

      tab === 'hitl' ? h('div', {
        'data-testid': 'dxos-ai-hitl-tab',
        style: { padding: 18, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 14, fontVariantNumeric: 'tabular-nums' },
      },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 } },
          h('div', null,
            h('h3', { style: { margin: '0 0 4px', fontSize: 16, color: '#0f172a' } }, '8. Hàng chờ Phê duyệt Tác vụ AI (Human-in-the-Loop)'),
            h('div', { style: { fontSize: 12, color: '#64748b', fontVariantNumeric: 'tabular-nums' } },
              `Hiển thị ${approvals.length} yêu cầu (${approvalStatusFilter})${approvalsLoading ? ' · Đang tải…' : ''}`),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('button', {
              type: 'button',
              'data-testid': 'dxos-ai-triage-scan-btn',
              onClick: handleTriageScan,
              disabled: triageScanning || approvalsLoading,
              style: btnStyle(true, false),
            }, triageScanning ? 'Đang quét cảnh báo…' : 'Quét Cảnh báo Chủ động (Proactive Triage)'),
            h('select', {
              'data-testid': 'dxos-hitl-status-filter',
              value: approvalStatusFilter,
              onChange: (e) => setApprovalStatusFilter(e.target.value),
              style: { padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a' },
            },
              h('option', { value: 'pending' }, 'Chờ duyệt (pending)'),
              h('option', { value: 'executing' }, 'Đang thực thi (executing)'),
              h('option', { value: 'executed' }, 'Đã thực thi (executed)'),
              h('option', { value: 'failed' }, 'Thực thi thất bại (failed)'),
              h('option', { value: 'rejected' }, 'Đã từ chối (rejected)'),
              h('option', { value: 'expired' }, 'Hết hạn (expired)'),
              h('option', { value: 'all' }, 'Tất cả trạng thái'),
            ),
            h('button', {
              type: 'button',
              onClick: () => loadApprovals(approvalStatusFilter),
              disabled: approvalsLoading || triageScanning,
              style: btnStyle(false),
            }, 'Tải lại hàng chờ'),
          ),
        ),
        !approvals.length
          ? h('div', { style: { padding: 20, textAlign: 'center', borderRadius: 10, border: '1px dashed #e2e8f0', background: '#f8fafc', color: '#64748b', fontSize: 13 } },
            'Không có yêu cầu AI nào trong hàng chờ phê duyệt.')
          : h('div', { style: { display: 'grid', gap: 12 } },
            approvals.map((item) => {
              const risk = String(item.riskLevel || 'medium').toLowerCase();
              const riskBg = risk === 'critical' || risk === 'high' ? '#fee2e2' : risk === 'low' ? '#dcfce7' : '#fef3c7';
              const riskFg = risk === 'critical' || risk === 'high' ? '#dc2626' : risk === 'low' ? '#166534' : '#92400e';
              const statusBg = item.status === 'executed' ? '#dcfce7' : item.status === 'pending' ? '#eff6ff' : '#fee2e2';
              const statusFg = item.status === 'executed' ? '#166534' : item.status === 'pending' ? '#1677ff' : '#dc2626';
              const changes = Array.isArray(item.diffPreview?.changes) ? item.diffPreview.changes : [];
              const diffSummary = typeof item.diffPreview?.summary === 'string' ? item.diffPreview.summary.trim() : '';
              const affectedLots = Array.isArray(item.diffPreview?.affectedLots) ? item.diffPreview.affectedLots : [];
              const downstreamOrders = Array.isArray(item.diffPreview?.downstreamOrders) ? item.diffPreview.downstreamOrders : [];
              const rowBusy = approvalBusyId === item.id;
              return h('div', {
                key: item.id,
                'data-testid': `dxos-hitl-card-${item.id}`,
                style: { padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'grid', gap: 10 },
              },
                h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 } },
                  h('div', { style: { fontSize: 14, color: '#0f172a' } },
                    h('strong', null, `#${item.id} · ${item.targetCollection}`),
                    ` (${item.operation}${item.targetRecordId != null ? ` #${item.targetRecordId}` : ''}) · `,
                    h('code', null, item.toolName),
                  ),
                  h('div', { style: { display: 'flex', gap: 6, alignItems: 'center' } },
                    h('span', { style: badgeStyle(riskBg, riskFg) }, `Mức rủi ro: ${HITL_RISK_LABELS[risk] || risk}`),
                    h('span', { style: badgeStyle(statusBg, statusFg) }, HITL_STATUS_LABELS[item.status] || item.status),
                  ),
                ),
                h('div', { style: { fontSize: 12, color: '#475569', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } },
                  h('span', null, `Người yêu cầu: ${item.requesterUsername || `#${item.requesterUserId}`} · AI: ${item.aiEmployee || '—'} · Tổ chức: ${item.organizationId}`),
                  item.expiresAt ? h('span', {
                    'data-testid': `dxos-hitl-expires-at-${item.id}`,
                    style: { color: '#b45309', fontWeight: 600 },
                  }, formatHitlExpiresLabel(item.expiresAt)) : null,
                ),
                h('div', {
                  'data-testid': `dxos-hitl-diff-${item.id}`,
                  style: { padding: 10, borderRadius: 8, border: '1px solid #e2e8f0', background: '#fff', fontSize: 12, display: 'grid', gap: 6 },
                },
                  h('strong', { style: { fontSize: 12, color: '#334155' } }, 'Xem trước thay đổi'),
                  diffSummary ? h('div', {
                    'data-testid': `dxos-hitl-summary-${item.id}`,
                    style: { padding: '6px 8px', borderRadius: 6, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#0f172a', fontSize: 12 },
                  }, diffSummary) : null,
                  (affectedLots.length || downstreamOrders.length) ? h('div', {
                    'data-testid': `dxos-hitl-affected-lots-${item.id}`,
                    style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
                  },
                    affectedLots.map((lot, idx) => {
                      const label = typeof lot === 'string'
                        ? lot
                        : `${lot?.lotCode || lot?.code || `#${lot?.id || idx + 1}`}${lot?.sku ? ` (${lot.sku})` : ''}`;
                      return h('span', {
                        key: `lot-${lot?.id ?? lot?.lotCode ?? idx}`,
                        style: badgeStyle('#fef3c7', '#92400e'),
                      }, `Lô: ${label}`);
                    }),
                    downstreamOrders.map((ord, idx) => {
                      const label = typeof ord === 'string'
                        ? ord
                        : (ord?.orderCode || ord?.code || `#${ord?.orderId || idx + 1}`);
                      return h('span', {
                        key: `ord-${ord?.orderId ?? ord?.orderCode ?? idx}`,
                        style: badgeStyle('#e0f2fe', '#075985'),
                      }, `Đơn: ${label}`);
                    }),
                  ) : null,
                  changes.length
                    ? changes.map((ch, idx) => h('div', {
                      key: ch?.field || idx,
                      style: { display: 'flex', flexWrap: 'wrap', gap: 6, fontFamily: 'monospace', fontSize: 11, color: '#0f172a' },
                    },
                      h('strong', null, `${ch.field}:`),
                      h('span', { style: { color: '#b91c1c' } }, JSON.stringify(ch.before)),
                      h('span', null, '→'),
                      h('span', { style: { color: '#15803d' } }, JSON.stringify(ch.after)),
                    ))
                    : h('pre', { style: { margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 11 } },
                      JSON.stringify(item.diffPreview || item.proposedArgs || {}, null, 2)),
                ),
                item.status === 'pending'
                  ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } },
                    h('input', {
                      'data-testid': `dxos-hitl-note-${item.id}`,
                      value: approvalNotes[item.id] || '',
                      onChange: (e) => setApprovalNotes((prev) => ({ ...prev, [item.id]: e.target.value })),
                      placeholder: 'Ghi chú phê duyệt hoặc lý do từ chối (>= 3 ký tự)...',
                      style: { flex: '1 1 260px', padding: '6px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a' },
                    }),
                    h('button', {
                      type: 'button',
                      'data-testid': `dxos-hitl-approve-${item.id}`,
                      onClick: () => handleDecideApproval(item, 'approve'),
                      disabled: rowBusy,
                      style: btnStyle(true, false),
                    }, rowBusy ? 'Đang xử lý…' : 'Phê duyệt & Thực thi'),
                    h('button', {
                      type: 'button',
                      'data-testid': `dxos-hitl-reject-${item.id}`,
                      onClick: () => handleDecideApproval(item, 'reject'),
                      disabled: rowBusy,
                      style: btnStyle(false, true),
                    }, 'Từ chối'),
                  )
                  : h('div', { style: { display: 'grid', gap: 6 } },
                    h('div', { style: { fontSize: 12, color: '#475569' } },
                      `Người xử lý: ${item.decidedByUsername || '—'}${item.decisionNote ? ` · Ghi chú: ${item.decisionNote}` : ''}`),
                    item.executionResult != null ? h('div', {
                      'data-testid': `dxos-hitl-execution-result-${item.id}`,
                      style: { padding: '6px 10px', borderRadius: 6, background: item.status === 'failed' ? '#fef2f2' : '#f0fdf4', border: `1px solid ${item.status === 'failed' ? '#fecaca' : '#bbf7d0'}`, fontSize: 11, color: '#0f172a' },
                    },
                      h('strong', null, 'Kết quả thực thi: '),
                      h('code', null, (typeof item.executionResult === 'string' ? item.executionResult : JSON.stringify(item.executionResult)).slice(0, 320)),
                    ) : null,
                  ),
              );
            }),
          ),
      ) : null,

      tab === 'built-apps' ? h('div', {
        'data-testid': 'dxos-built-apps-panel',
        style: { padding: 18, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 14, fontVariantNumeric: 'tabular-nums' },
      },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 } },
          h('div', null,
            h('h3', { style: { margin: '0 0 4px', fontSize: 16, color: '#0f172a' } }, '4. Ứng dụng doanh nghiệp đã dựng (App Registry)'),
            h('div', { style: { fontSize: 12, color: '#64748b', fontVariantNumeric: 'tabular-nums' } },
              `Hiển thị ${builtApps.length} ứng dụng trong tổ chức ${quotaOrg || '(mặc định)'}${builtAppsLoading ? ' · Đang tải…' : ''}`),
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('button', {
              type: 'button',
              'data-testid': 'dxos-built-apps-new-btn',
              onClick: () => setQuickStartOpen((prev) => !prev),
              disabled: Boolean(builtAppBusyKey),
              style: btnStyle(quickStartOpen, false),
            }, quickStartOpen ? 'Đóng Quick-Start' : '+ Tạo Ứng dụng Mới'),
            h('button', {
              type: 'button',
              'data-testid': 'dxos-built-apps-refresh-btn',
              onClick: loadBuiltApps,
              disabled: builtAppsLoading || Boolean(builtAppBusyKey),
              style: btnStyle(false),
            }, builtAppsLoading ? 'Đang tải…' : 'Tải lại danh sách'),
          ),
        ),
        (!builtApps.length || quickStartOpen)
          ? h('div', {
            'data-testid': 'dxos-built-apps-quickstart',
            style: { padding: 18, borderRadius: 10, border: '1px solid #e2e8f0', borderTop: '2px solid #1677ff', background: '#f8fafc', display: 'grid', gap: 12 },
          },
            h('div', null,
              h('strong', { style: { fontSize: 15, color: '#0f172a' } }, 'AI App Builder 2.0 Quick-Start — Khởi tạo Ứng dụng từ Ngôn ngữ Tự nhiên'),
              h('div', { style: { fontSize: 12, color: '#475569', marginTop: 4 } },
                'Chọn 1 mẫu khởi đầu hoặc mô tả nghiệp vụ bằng tiếng Việt để xem trước Sơ đồ ER, Plan-Diff và dựng ứng dụng đa bảng kèm phân quyền RBAC + PG RLS.'),
            ),
            h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 } },
              BUILT_APP_QUICKSTART_PRESETS.map((preset) => h('button', {
                key: preset.key,
                type: 'button',
                'data-testid': `dxos-quickstart-preset-${preset.key}`,
                onClick: () => {
                  setQuickStartPrompt(preset.prompt);
                  setQuickStartPlan(null);
                },
                style: {
                  textAlign: 'left',
                  padding: 12,
                  borderRadius: 10,
                  border: quickStartPrompt === preset.prompt ? '1px solid #1677ff' : '1px solid #e2e8f0',
                  background: quickStartPrompt === preset.prompt ? '#eff6ff' : '#ffffff',
                  cursor: 'pointer',
                  display: 'grid',
                  gap: 4,
                },
              },
                h('strong', { style: { fontSize: 13, color: '#0f172a' } }, preset.title),
                h('span', { style: { fontSize: 11, color: '#475569' } }, preset.subtitle),
              )),
            ),
            h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
              h('input', {
                type: 'text',
                'data-testid': 'dxos-quickstart-prompt-input',
                value: quickStartPrompt,
                onChange: (e) => setQuickStartPrompt(e.target.value),
                placeholder: 'Mô tả ứng dụng cần dựng (vd: Quản lý Phòng khám Đa khoa gồm Bệnh nhân, Lượt khám, Đơn thuốc...)',
                style: { flex: '1 1 320px', padding: '8px 12px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 13, background: '#ffffff', color: '#0f172a' },
              }),
              h('button', {
                type: 'button',
                'data-testid': 'dxos-quickstart-plan-btn',
                onClick: () => handleQuickStartPlan(),
                disabled: quickStartBusy,
                style: btnStyle(true, false),
              }, quickStartBusy ? 'Đang phân tích…' : 'Xem trước Kế hoạch & Sơ đồ ER (Plan-Diff)'),
              quickStartPlan ? h('button', {
                type: 'button',
                'data-testid': 'dxos-quickstart-build-btn',
                onClick: handleQuickStartBuild,
                disabled: quickStartBusy,
                style: { ...btnStyle(true, false), background: '#059669', border: '1px solid #059669' },
              }, quickStartBusy ? 'Đang dựng…' : 'Dựng ứng dụng ngay') : null,
            ),
            quickStartPlan ? h('div', {
              'data-testid': 'dxos-quickstart-plan-preview',
              style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 10, fontSize: 12 },
            },
              h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 } },
                h('strong', { style: { color: '#0f172a' } }, `Kế hoạch ứng dụng: ${quickStartPlan.plan?.appName || quickStartPlan.appKey} (${quickStartPlan.appKey})`),
              ),
              quickStartPlan.diff ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
                ['collections', 'fields', 'relations', 'roles', 'pages', 'blocks'].map((cat) => {
                  const c = quickStartPlan.diff[cat] || { added: [], modified: [], removed: [] };
                  return h('span', { key: cat, style: badgeStyle('#f1f5f9', '#334155') },
                    `${cat}: +${c.added?.length || 0} / ~${c.modified?.length || 0} / -${c.removed?.length || 0}`);
                }),
              ) : null,
              quickStartPlan.erGraph ? renderErGraphPanel(React, {
                erGraph: quickStartPlan.erGraph,
                selectedNode: erSelectedNode,
                onSelectNode: setErSelectedNode,
                selectedEdge: erSelectedEdge,
                onSelectEdge: setErSelectedEdge,
                testIdPrefix: 'dxos-quickstart-er',
              }) : null,
            ) : null,
          ) : null,
        builtApps.length
          ? h('div', { style: { display: 'grid', gap: 12 } },
            builtApps.map((appItem) => {
              const refs = appItem?.artifactRefsJson || {};
              const cols = Array.isArray(refs.collections) ? refs.collections : [];
              const roles = Array.isArray(refs.roles) ? refs.roles : [];
              const portals = Array.isArray(refs.portals) ? refs.portals : [];
              const dmns = Array.isArray(refs.dmnTableKeys) ? refs.dmnTableKeys : [];
              const flows = Array.isArray(refs.flowRuleKeys) ? refs.flowRuleKeys : [];
              const statusStr = String(appItem.status || 'active');
              const statusBg = statusStr === 'active' ? '#dcfce7' : statusStr === 'torndown' ? '#f1f5f9' : '#fef3c7';
              const statusFg = statusStr === 'active' ? '#166534' : statusStr === 'torndown' ? '#475569' : '#92400e';
              const rowBusy = builtAppBusyKey === appItem.appKey;
              const verifyState = builtAppVerifyResults[appItem.appKey] || null;
              const lastVer = appItem.lastVerificationJson || {};

              return h('div', {
                key: appItem.appKey,
                'data-testid': `dxos-built-app-card-${appItem.appKey}`,
                style: { padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc', display: 'grid', gap: 10 },
              },
                h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 } },
                  h('div', { style: { fontSize: 14, color: '#0f172a' } },
                    h('strong', null, appItem.name || appItem.appKey),
                    ' · ',
                    h('code', null, appItem.appKey),
                    ` · v${appItem.version || 1}`,
                  ),
                  h('div', { style: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' } },
                    h('span', { style: badgeStyle('#e0f2fe', '#075985') }, `v${appItem.version || 1}`),
                    h('span', { style: badgeStyle(statusBg, statusFg) }, statusStr),
                  ),
                ),
                h('div', { style: { fontSize: 12, color: '#475569', display: 'flex', flexWrap: 'wrap', gap: 8 } },
                  h('span', null, `Tổ chức: ${appItem.organizationId || '—'}`),
                  h('span', null, `Bảng (${cols.length}): ${cols.join(', ') || '—'}`),
                  h('span', null, `Vai trò (${roles.length}): ${roles.join(', ') || '—'}`),
                  h('span', { style: { display: 'inline-flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' } },
                    'Portals: ',
                    portals.length
                      ? portals.map((p) => h('a', {
                        key: p.portalSlug,
                        href: `/p/${p.portalSlug}`,
                        'data-testid': `dxos-built-app-portal-link-${appItem.appKey}-${p.portalSlug}`,
                        style: { color: '#1677ff', textDecoration: 'underline', fontWeight: 600 },
                      }, `/p/${p.portalSlug}`))
                      : '—'),
                  dmns.length ? h('span', null, `DMN: ${dmns.join(', ')}`) : null,
                  flows.length ? h('span', null, `Flows: ${flows.join(', ')}`) : null,
                ),
                verifyState ? h('div', {
                  'data-testid': `dxos-built-app-verify-result-${appItem.appKey}`,
                  style: {
                    padding: '6px 10px',
                    borderRadius: 6,
                    fontSize: 12,
                    border: `1px solid ${verifyState.ok ? '#86efac' : '#fca5a5'}`,
                    background: verifyState.ok ? '#f0fdf4' : '#fef2f2',
                    color: verifyState.ok ? '#166534' : '#991b1b',
                  },
                }, verifyState.ok
                  ? `PASS · ${verifyState.passedCount}/${verifyState.totalCount} checks · ${cols.length} bảng đã xác minh`
                  : `FAIL · thiếu bảng [${(verifyState.missingCollections || []).join(', ')}] · trạng thái ${verifyState.status}`)
                  : (lastVer && typeof lastVer.totalCount === 'number' ? h('div', { style: { fontSize: 11, color: lastVer.ok ? '#64748b' : '#b45309' } },
                    `Lần kiểm chứng gần nhất: ${lastVer.ok ? 'PASS' : 'NEEDS_REVIEW'} (${lastVer.passedCount ?? 0}/${lastVer.totalCount})${(!lastVer.ok && Array.isArray(lastVer.failedChecks) && lastVer.failedChecks.length) ? ` · Lỗi: ${lastVer.failedChecks.map((f) => `${f.type || 'check'}:${f.target || f.detail || 'fail'}`).join(', ')}` : ''}`) : null),
                h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } },
                  h('button', {
                    type: 'button',
                    'data-testid': `dxos-built-app-view-${appItem.appKey}`,
                    onClick: () => setBuiltAppSelected((prev) => (prev?.appKey === appItem.appKey ? null : appItem)),
                    style: btnStyle(builtAppSelected?.appKey === appItem.appKey, false),
                  }, builtAppSelected?.appKey === appItem.appKey ? 'Ẩn chi tiết' : 'Xem chi tiết'),
                  h('button', {
                    type: 'button',
                    'data-testid': `dxos-built-app-verify-${appItem.appKey}`,
                    onClick: () => handleVerifyBuiltApp(appItem),
                    disabled: rowBusy || Boolean(builtAppBusyKey),
                    style: btnStyle(false, false),
                  }, rowBusy ? 'Đang xử lý…' : 'Kiểm chứng'),
                  h('button', {
                    type: 'button',
                    'data-testid': `dxos-built-app-rebuild-${appItem.appKey}`,
                    onClick: () => handleRebuildBuiltApp(appItem),
                    disabled: rowBusy || Boolean(builtAppBusyKey),
                    style: btnStyle(true, false),
                  }, rowBusy ? 'Đang xử lý…' : 'Dựng lại'),
                  h('button', {
                    type: 'button',
                    'data-testid': `dxos-built-app-export-${appItem.appKey}`,
                    onClick: () => handleExportBuiltAppBundle(appItem),
                    disabled: rowBusy || Boolean(builtAppBusyKey),
                    style: btnStyle(false, false),
                  }, 'Xuất Bundle v3'),
                  h('button', {
                    type: 'button',
                    'data-testid': `dxos-built-app-plan-toggle-${appItem.appKey}`,
                    onClick: () => setBuiltAppPlanOpenKey((prev) => (prev === appItem.appKey ? null : appItem.appKey)),
                    disabled: rowBusy || Boolean(builtAppBusyKey),
                    style: btnStyle(builtAppPlanOpenKey === appItem.appKey, false),
                  }, 'Plan-Diff & Patch'),
                  h('button', {
                    type: 'button',
                    'data-testid': `dxos-built-app-versions-btn-${appItem.appKey}`,
                    onClick: () => handleToggleBuiltAppVersions(appItem),
                    disabled: rowBusy || Boolean(builtAppBusyKey),
                    style: btnStyle(builtAppVersionsOpenKey === appItem.appKey, false),
                  }, 'Lịch sử & Rollback'),
                  h('button', {
                    type: 'button',
                    'data-testid': `dxos-built-app-teardown-${appItem.appKey}`,
                    onClick: () => {
                      setTeardownKeepData(true);
                      setConfirmDialog({
                        kind: 'teardownApp',
                        appItem,
                        title: `Gỡ bỏ ứng dụng "${appItem.appKey}"?`,
                        message: 'Ứng dụng sẽ ngừng hoạt động trong App Registry. Bạn có thể chọn giữ lại hoặc xóa bảng dữ liệu.',
                        confirmLabel: 'Xác nhận Gỡ bỏ',
                      });
                    },
                    disabled: rowBusy || Boolean(builtAppBusyKey),
                    style: btnStyle(false, true),
                  }, 'Gỡ bỏ (Giữ dữ liệu)'),
                ),
                builtAppPlanOpenKey === appItem.appKey ? (() => {
                  const planInput = builtAppPlanInputs[appItem.appKey] || { prompt: '', patchText: '' };
                  const planRes = builtAppPlanResults[appItem.appKey] || null;
                  const diffObj = planRes?.diff || null;
                  return h('div', {
                    'data-testid': `dxos-built-app-plan-panel-${appItem.appKey}`,
                    style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', borderLeft: '3px solid #1677ff', background: '#f8fafc', display: 'grid', gap: 8, fontSize: 12 },
                  },
                    h('strong', null, `Plan-Diff-Approve & Patch cho ${appItem.appKey}`),
                    h('input', {
                      type: 'text',
                      'data-testid': `dxos-plan-prompt-${appItem.appKey}`,
                      placeholder: 'Mô tả thay đổi bằng tiếng Việt/Anh (vd: Thêm trường priority hoặc gắn khối Biểu đồ BI)',
                      value: planInput.prompt || '',
                      onChange: (e) => setBuiltAppPlanInputs((prev) => ({
                        ...prev,
                        [appItem.appKey]: { ...(prev[appItem.appKey] || {}), prompt: e.target.value },
                      })),
                      style: { padding: '6px 10px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontSize: 12 },
                    }),
                    h('textarea', {
                      'data-testid': `dxos-plan-patch-${appItem.appKey}`,
                      placeholder: 'Tùy chọn JSON Patch (vd: {"addFields":[{"name":"priority","type":"string"}]})',
                      rows: 3,
                      value: planInput.patchText || '',
                      onChange: (e) => setBuiltAppPlanInputs((prev) => ({
                        ...prev,
                        [appItem.appKey]: { ...(prev[appItem.appKey] || {}), patchText: e.target.value },
                      })),
                      style: { padding: '6px 10px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontSize: 11, fontFamily: 'monospace' },
                    }),
                    h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
                      h('button', {
                        type: 'button',
                        'data-testid': `dxos-plan-preview-btn-${appItem.appKey}`,
                        onClick: () => handlePlanBuiltApp(appItem),
                        disabled: rowBusy || Boolean(builtAppBusyKey),
                        style: btnStyle(true, false),
                      }, 'Xem trước Plan & ER'),
                      planRes ? h('button', {
                        type: 'button',
                        'data-testid': `dxos-patch-apply-btn-${appItem.appKey}`,
                        onClick: () => handleApplyPatchBuiltApp(appItem),
                        disabled: rowBusy || Boolean(builtAppBusyKey),
                        style: btnStyle(true, false),
                      }, 'Xác nhận Áp dụng Patch') : null,
                    ),
                    diffObj ? h('div', {
                      'data-testid': `dxos-plan-diff-preview-${appItem.appKey}`,
                      style: { padding: 10, borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 8 },
                    },
                      h('strong', null, `Diff Preview: ${diffObj.summary || (diffObj.hasChanges ? 'Có thay đổi' : 'Không thay đổi')}`),
                      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 11 } },
                        ['collections', 'fields', 'relations', 'roles', 'pages', 'blocks', 'flows', 'dmnTables'].map((cat) => {
                          const c = diffObj[cat] || { added: [], modified: [], removed: [] };
                          return h('span', { key: cat, style: badgeStyle('#f1f5f9', '#334155') },
                            `${cat}: +${c.added?.length || 0} / ~${c.modified?.length || 0} / -${c.removed?.length || 0}`);
                        }),
                      ),
                      planRes.erGraph ? renderErGraphPanel(React, {
                        erGraph: planRes.erGraph,
                        selectedNode: erSelectedNode,
                        onSelectNode: setErSelectedNode,
                        selectedEdge: erSelectedEdge,
                        onSelectEdge: setErSelectedEdge,
                        testIdPrefix: `dxos-plan-er-${appItem.appKey}`,
                      }) : null,
                    ) : null,
                  );
                })() : null,
                builtAppVersionsOpenKey === appItem.appKey ? (() => {
                  const verInfo = builtAppVersionsMap[appItem.appKey] || {};
                  const versions = Array.isArray(verInfo.versions) ? verInfo.versions : [];
                  return h('div', {
                    'data-testid': `dxos-built-app-versions-${appItem.appKey}`,
                    style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 8, fontSize: 12 },
                  },
                    h('strong', null, `Lịch sử Phiên bản: ${appItem.appKey} (Hiện tại: v${verInfo.currentVersion || appItem.version || 1})`),
                    !versions.length
                      ? h('div', { style: { color: '#64748b', fontSize: 12 } }, 'Chưa có snapshot phiên bản cũ.')
                      : versions.map((snap, sIdx) => h('div', {
                        key: `${snap.version}-${sIdx}`,
                        style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#f8fafc' },
                      },
                        h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                          h('span', { style: badgeStyle('#eff6ff', '#1677ff') }, `v${snap.version}`),
                          h('span', { style: badgeStyle('#f1f5f9', '#334155') }, snap.action || 'patch'),
                          h('span', null, snap.summary || 'Snapshot'),
                          snap.patchedAt ? h('span', { style: { color: '#64748b', fontSize: 11 } }, snap.patchedAt) : null,
                        ),
                        h('button', {
                          type: 'button',
                          'data-testid': `dxos-rollback-btn-${appItem.appKey}-v${snap.version}`,
                          onClick: () => setConfirmDialog({
                            kind: 'rollbackApp',
                            appItem,
                            targetVersion: snap.version,
                            title: `Hoàn tác "${appItem.appKey}" về v${snap.version}?`,
                            message: `Cấu hình hiện tại sẽ được tạo snapshot mới từ phiên bản v${snap.version}.`,
                            confirmLabel: `Xác nhận Hoàn tác về v${snap.version}`,
                          }),
                          disabled: rowBusy || Boolean(builtAppBusyKey),
                          style: btnStyle(false, true),
                        }, `Hoàn tác về v${snap.version}`),
                      )),
                  );
                })() : null,
                builtAppSelected?.appKey === appItem.appKey ? (() => {
                  const detailApp = builtAppSelected;
                  return h('div', {
                    'data-testid': `dxos-built-app-detail-${appItem.appKey}`,
                    style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 8, fontSize: 12 },
                  },
                    h('strong', null, `Chi tiết Manifest: ${detailApp.appKey} (snapshot: ${detailApp.bundleSnapshotUid || '—'})`),
                    renderErGraphPanel(React, {
                      erGraph: deriveErGraphFromSpec(detailApp.sourceSpecJson, detailApp.artifactRefsJson),
                      selectedNode: erSelectedNode,
                      onSelectNode: setErSelectedNode,
                      selectedEdge: erSelectedEdge,
                      onSelectEdge: setErSelectedEdge,
                    }),
                    h('pre', { style: { margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 11, background: '#f8fafc', padding: 8, borderRadius: 8, border: '1px solid #e2e8f0' } },
                      JSON.stringify({
                        sourceSpecJson: detailApp.sourceSpecJson || {},
                        artifactRefsJson: detailApp.artifactRefsJson || {},
                        lastVerificationJson: detailApp.lastVerificationJson || null,
                      }, null, 2)),
                  );
                })() : null,
              );
            }),
          ) : null,
        builtAppBundlePreview ? h('div', {
          'data-testid': 'dxos-built-app-bundle-preview',
          style: { padding: 12, borderRadius: 10, border: '1px solid #e2e8f0', borderLeft: '3px solid #1677ff', background: '#f8fafc', display: 'grid', gap: 8, fontSize: 12 },
        },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 } },
            h('strong', null, `Bundle v3 Preview: ${builtAppBundlePreview.appKey} (${builtAppBundlePreview.bundle?.metadata?.schemaVersion || 'latticedx.solution-bundle/v3'})`),
            h('button', { type: 'button', onClick: () => setBuiltAppBundlePreview(null), style: btnStyle(false) }, 'Đóng'),
          ),
          h('pre', { style: { margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 11, maxHeight: 280, overflowY: 'auto', background: '#ffffff', padding: 8, borderRadius: 8, border: '1px solid #e2e8f0' } },
            JSON.stringify(builtAppBundlePreview.bundle, null, 2)),
        ) : null,
      ) : null,

          tab === 'traces' ? h(AiTraceWaterfallPanel, {
            React,
            api,
            organizationId: activeOrgId,
          }) : null,

          tab === 'eval-lab' ? h(AiEvalLabPanel, {
            React,
            api,
            organizationId: activeOrgId,
          }) : null,

          confirmDialog ? h('div', {
            role: 'dialog',
            'aria-modal': 'true',
            'data-testid': 'dxos-confirm-modal',
            style: {
              position: 'fixed',
              inset: 0,
              zIndex: 1200,
              background: 'rgba(15, 23, 42, 0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
            },
          },
            h('div', {
              style: {
                maxWidth: 460,
                width: '100%',
                borderRadius: 10,
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                padding: 20,
                display: 'grid',
                gap: 12,
                boxShadow: '0 12px 32px rgba(15,23,42,0.16)',
              },
            },
              h('strong', { style: { fontSize: 15, color: '#0f172a' } }, confirmDialog.title || 'Xác nhận thao tác'),
              h('div', { style: { fontSize: 13, color: '#334155' } }, confirmDialog.message || ''),
              confirmDialog.kind === 'teardownApp' ? h('label', {
                style: { display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#0f172a', padding: '8px 10px', borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0', cursor: 'pointer' },
              },
                h('input', {
                  type: 'checkbox',
                  'data-testid': 'dxos-teardown-keepdata-checkbox',
                  checked: Boolean(teardownKeepData),
                  onChange: (e) => setTeardownKeepData(Boolean(e.target.checked)),
                }),
                'Giữ lại dữ liệu các bảng đã tạo (keepData = true)') : null,
              h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8 } },
                h('button', {
                  type: 'button',
                  'data-testid': 'dxos-confirm-modal-cancel',
                  onClick: () => setConfirmDialog(null),
                  style: btnStyle(false),
                }, 'Hủy bỏ'),
                h('button', {
                  type: 'button',
                  'data-testid': 'dxos-confirm-modal-ok',
                  onClick: async () => {
                    const dlg = confirmDialog;
                    const keep = teardownKeepData;
                    setConfirmDialog(null);
                    if (!dlg) return;
                    if (dlg.kind === 'deleteProfile') {
                      await handleDeleteProfile(dlg.username);
                    } else if (dlg.kind === 'deleteLlmService') {
                      await handleDeleteLlmService(dlg.serviceName);
                    } else if (dlg.kind === 'teardownApp') {
                      await handleTeardownBuiltApp(dlg.appItem, keep);
                    } else if (dlg.kind === 'rollbackApp') {
                      await handleRollbackBuiltApp(dlg.appItem, dlg.targetVersion);
                    }
                  },
                  style: btnStyle(false, true),
                }, confirmDialog.confirmLabel || 'Xác nhận'),
              ),
            ),
          ) : null,
        ),
      ),
    );
  };
}

module.exports = {
  DEFAULT_TOOL_NAMES,
  DEFAULT_ROLE_OPTIONS,
  DEFAULT_PORTALS,
  BUILTIN_BOT_USERNAMES,
  DEFAULT_PROFILE_ALLOWED_ROLES,
  isBuiltinBotProfile,
  MODEL_PRESETS,
  QUICK_CONNECT_PROVIDER_DEFAULTS,
  BUILT_APP_QUICKSTART_PRESETS,
  createDxosAiStudioPage,
  buildProfileDraftFromStarter,
  createEmptyProfileDraft,
  resolveStudioDefaultOrg,
  parseToolModeMap,
  parseModelSelection,
  resolveTopologyRuntimeVersion,
  formatMetricEntries,
  mergeDynamicRoleOptions,
  mergeDynamicPortalOptions,
};
