/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const WORKSPACE_PATH = '/admin/lattice-workspace';
const WORKSPACE_HOME_GRID_UID = 'ldx-workspace-home-grid';
const { subscribeSurfaceEvents, getOrCreateSseHub } = require('./sse-hub');

function resolveWorkspaceAuthToken(api) {
  const fromAuth = api?.auth?.token || (typeof api?.auth?.getToken === 'function' ? api.auth.getToken() : '');
  if (fromAuth) return String(fromAuth).trim();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      return String(window.localStorage.getItem('NOCOBASE_TOKEN') || '').trim();
    } catch {}
  }
  return '';
}

function resolveFlowModelRenderer(client, app, options) {
  return options?.FlowModelRenderer
    || options?.flow?.FlowModelRenderer
    || client?.FlowModelRenderer
    || client?.RemoteFlowModelRenderer
    || app?.flowEngine?.FlowModelRenderer
    || app?.components?.FlowModelRenderer
    || app?.components?.RemoteFlowModelRenderer
    || null;
}

function workspaceFailure(error) {
  const status = Number(error?.response?.status ?? error?.status);
  if (status === 401) return { signIn: true, message: 'Phiên đăng nhập đã hết hạn. Anh/chị vui lòng đăng nhập lại.' };
  if (status === 403) return { message: 'Tài khoản hiện không có quyền tải nội dung này. Vui lòng kiểm tra quyền với quản trị viên.' };
  return { message: 'Chưa tải được nội dung. Vui lòng kiểm tra kết nối và thử lại.' };
}

function workspacePages(routes, inheritedSection) {
  return (Array.isArray(routes) ? routes : []).slice()
    .sort((a, b) => (Number(a?.sort) || 0) - (Number(b?.sort) || 0)).flatMap(route => {
      if (!route || route.hidden || route.hideInMenu || route.options?.workspace?.lab === true) return [];
      const section = route.options?.workspace?.section ?? inheritedSection;
      if (route.type === 'group') return workspacePages(route.children, section);
      if (!['page', 'flowPage'].includes(route.type) || typeof route.schemaUid !== 'string' ||
          !/^[a-zA-Z0-9_-]+$/.test(route.schemaUid)) return [];
      const title = typeof route.title === 'string' && route.title.trim() ? route.title : 'Chưa đặt tên';
      return [{ id: route.id, title, path: '/admin/' + route.schemaUid, section }];
    });
}

function workspaceApplications(routes) {
  return (Array.isArray(routes) ? routes : []).slice()
    .sort((a, b) => (Number(a?.sort) || 0) - (Number(b?.sort) || 0))
    .flatMap(route => {
      const pages = workspacePages([route]).filter(page => page.section !== 'reports');
      if (!pages.length) return [];
      const app = String(route.id ?? route.schemaUid ?? '');
      if (!app) return [];
      const title = route.title?.trim() || pages[0].title;
      const quickCreate = route.options?.workspace?.quickCreate;
      const destination = pages.find(page => page.path === '/admin/' + quickCreate?.pageUid);
      const action = destination && typeof quickCreate.label === 'string' && quickCreate.label.trim() &&
        typeof quickCreate.collection === 'string' && /^[a-zA-Z0-9_]+$/.test(quickCreate.collection)
        ? { label: quickCreate.label.trim(), collection: quickCreate.collection, path: destination.path } : null;
      const path = route.type === 'group' ? WORKSPACE_PATH + '?view=apps&app=' + encodeURIComponent(app) : pages[0].path;
      return [{ id: app, title, pages, path, action }];
    });
}

function canQuickCreate(permissions, collection) {
  return permissions?.allowAll === true || Boolean(permissions?.actions?.[collection + ':create']);
}

function createNativeWorkspace(client, React, antd, app, router, options = {}) {
  if (![client.useAPIClient, client.useAllAccessDesktopRoutes, router?.useLocation, router?.useNavigate]
    .every(value => typeof value === 'function') || !client.SchemaComponent || !client.PagePopups) return null;
  const h = React.createElement;
  const todoSchema = {
    type: 'void',
    properties: {
      nativeTasks: {
        type: 'void', 'x-decorator': 'WorkflowTodo.Decorator',
        'x-component': 'CardItem', 'x-component-props': { title: 'Công việc được giao' },
        properties: { todos: { type: 'void', 'x-component': 'WorkspaceNativeTasks' } },
      },
    },
  };
  const css = `
    .ldx-native-page {box-sizing:border-box;padding:24px 28px;max-width:1440px;margin:0 auto;background:var(--ldx-bg,#f8fafc);color:var(--ldx-ink,#0f172a);font-variant-numeric:tabular-nums;-webkit-font-smoothing:antialiased}
    .ldx-command-strip {display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 18px;margin-bottom:18px;border:1px solid var(--ldx-border,#e2e8f0);border-radius:var(--ldx-radius,10px);background:var(--ldx-surface,#ffffff)}
    .ldx-command-strip-title {display:flex;align-items:center;gap:10px;min-width:0}
    .ldx-native-page h1 {margin:0;font-size:22px;font-weight:700;letter-spacing:-0.02em;line-height:1.25;color:#0f172a}
    .ldx-native-page h2 {margin:0;font-size:16px;font-weight:650;color:#0f172a}
    .ldx-native-cards {display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr));gap:14px;margin:12px 0 24px}
    .ldx-native-card {display:flex;flex-direction:column;gap:12px;border:1px solid #e2e8f0;border-radius:10px;padding:16px;background:#ffffff;color:#0f172a;text-decoration:none;transition:border-color 150ms cubic-bezier(0.2,0,0,1),box-shadow 150ms cubic-bezier(0.2,0,0,1)}
    .ldx-native-card span {color:#1677ff;font-size:13px;font-weight:500}
    .ldx-native-card:hover {border-color:#1677ff;box-shadow:0 2px 8px rgba(15,23,42,0.06)}
    .ldx-native-card-actions {display:flex;flex-wrap:wrap;gap:8px;margin-top:auto}
    .ldx-native-card-actions a {padding:5px 12px;border:1px solid #e2e8f0;border-radius:8px;color:#334155;text-decoration:none;font-size:13px;font-weight:600;background:#ffffff;transition:border-color 150ms cubic-bezier(0.2,0,0,1),color 150ms cubic-bezier(0.2,0,0,1),background-color 150ms cubic-bezier(0.2,0,0,1)}
    .ldx-native-card-actions a:hover {border-color:#1677ff;color:#1677ff;background:#eff6ff}
    .ldx-native-card-actions .ldx-native-create {background:#1677ff;border-color:#1677ff;color:#ffffff}
    .ldx-native-card-actions .ldx-native-create:hover {background:#0958d9;border-color:#0958d9;color:#ffffff}
    .ldx-native-toolbar {display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:16px 0}
    .ldx-native-catalog-search {display:flex;gap:8px;flex:1;max-width:520px;min-width:0}
    .ldx-native-shortcut-heading {display:flex;gap:12px;flex-wrap:wrap;justify-content:space-between;align-items:center}
    .ldx-native-shortcut-heading a {color:#1677ff;font-weight:600}
    .ldx-native-page .ant-card-body {overflow-x:auto}
    .ldx-native-page .ant-btn-primary {background:#1677ff;border-color:#1677ff}
    .ldx-inbox-segmented {display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:8px;background:#f1f5f9;border:1px solid #e2e8f0}
    .ldx-inbox-seg-btn {border:none;background:transparent;color:#475569;font-size:12px;font-weight:600;padding:4px 10px;border-radius:6px;cursor:pointer;line-height:1.3;transition:background-color 150ms cubic-bezier(0.2,0,0,1),color 150ms cubic-bezier(0.2,0,0,1),box-shadow 150ms cubic-bezier(0.2,0,0,1)}
    .ldx-inbox-seg-btn:hover {color:#0f172a}
    .ldx-inbox-seg-btn.is-active {background:#ffffff;color:#0f172a;box-shadow:0 1px 2px rgba(15,23,42,0.08)}
    .ldx-legacy-todo-details {margin-top:12px;border:1px solid #e2e8f0;border-radius:10px;background:#ffffff;overflow:hidden}
    .ldx-legacy-todo-summary {padding:10px 14px;font-size:13px;font-weight:600;color:#475569;cursor:pointer;user-select:none;background:#f8fafc;border-bottom:1px solid transparent}
    .ldx-legacy-todo-details[open] .ldx-legacy-todo-summary {color:#0f172a;border-bottom-color:#e2e8f0}
    .ldx-legacy-todo-body {padding:12px}
    .ldx-task-list .ant-list-item {display:block;padding:0}
    .ldx-task-columns,.ldx-task-row {display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1.4fr) minmax(100px,1fr) minmax(100px,1fr) minmax(100px,auto);gap:12px;align-items:center;padding:10px 12px;font-variant-numeric:tabular-nums}
    .ldx-task-columns {background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;color:#475569;font-size:12px;font-weight:600}
    .ldx-task-row {min-height:56px;overflow-wrap:anywhere}
    .ldx-task-label {display:none}
    .ldx-task-status {display:inline-block;padding:2px 8px;border-radius:999px;background:#f1f5f9;color:#334155;font-size:12px;font-weight:600}
    .ldx-task-status.pending {background:#fef3c7;color:#92400e}
    .ldx-task-status.resolved {background:#dcfce7;color:#166534}
    .ldx-task-status.rejected {background:#fee2e2;color:#991b1b}
    .ldx-native-card strong {overflow-wrap:anywhere}
    .ldx-native-update {color:#475569;font-size:12px;font-variant-numeric:tabular-nums}
    @media(max-width:767px) {
      .ldx-task-columns {display:none}
      .ldx-task-row {grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
      .ldx-task-title {grid-column:1/-1}
      .ldx-task-label {display:block;margin-bottom:2px;color:#475569;font-size:12px}
      .ldx-native-page {padding:16px}
      .ldx-native-catalog-search {flex-basis:100%}
    }
  `;

  function Failure({ error, retry, busy }) {
    const failure = workspaceFailure(error);
    return h(antd.Alert, {
      type: 'error', message: failure.message, showIcon: true,
      action: failure.signIn
        ? h(router.Link, { to: '/signin?redirect=' + encodeURIComponent(WORKSPACE_PATH) }, 'Đăng nhập lại')
        : h(antd.Button, { onClick: retry, loading: busy, disabled: busy }, 'Thử lại'),
    });
  }

  const taskColumns = ['Công việc', 'Quy trình', 'Trạng thái', 'Giao lúc', 'Thao tác'];
  const taskStates = { 0: ['Cần xử lý', 'pending'], 1: ['Đã xử lý', 'resolved'], '-3': ['Đã dừng', ''], '-5': ['Đã từ chối', 'rejected'] };
  const taskDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

  function TaskColumnHead() {
    const { service } = client.useListBlockContext() ?? {};
    if (service?.loading || !service?.data?.data?.length) return null;
    return h('div', { className: 'ldx-task-columns', 'aria-hidden': true }, taskColumns.map(label => h('span', { key: label }, label)));
  }

  function TaskRow({ children }) {
    const record = client.useCollectionRecordData() ?? {};
    const [status, tone] = taskStates[record.status] ?? ['—', ''];
    const date = record.createdAt ? new Date(record.createdAt) : null;
    const cell = (column, content) => h('div', null, h('span', { className: 'ldx-task-label' }, taskColumns[column]), content);
    return h('div', { className: 'ldx-task-row' },
      h('strong', { className: 'ldx-task-title' }, record.title || record.node?.title || 'Công việc'),
      cell(1, record.workflow?.title || '—'),
      cell(2, h('span', { className: 'ldx-task-status ' + tone }, status)),
      cell(3, date && Number.isFinite(date.getTime()) ? h('time', { dateTime: date.toISOString() }, taskDate.format(date)) : '—'),
      cell(4, children));
  }

  function taskListSchema(view) {
    return { type: 'void', properties: {
      toolbar: { type: 'void', 'x-component': 'ActionBar', 'x-component-props': { style: { marginBottom: 12 } }, properties: {
        filter: { type: 'void', title: 'Lọc công việc', 'x-action': 'filter', 'x-component': 'Filter.Action', 'x-use-component-props': 'useFilterActionProps', 'x-align': 'left',
          'x-component-props': { icon: 'FilterOutlined', nonfilterable: ['workflow.type', 'workflow.mode', 'workflow.description', 'workflow.categories'], default: { $and: [{ title: { $includes: '' } }, { 'workflow.title': { $includes: '' } }] } } },
        refresh: { type: 'void', title: 'Làm mới', 'x-component': 'Action', 'x-action': 'refresh', 'x-use-component-props': 'useRefreshActionProps', 'x-align': 'right', 'x-component-props': { icon: 'ReloadOutlined' } },
      } },
      columns: { type: 'void', 'x-component': 'WorkspaceTaskColumnHead' },
      list: { type: 'array', 'x-component': 'List', properties: {
        item: { type: 'object', 'x-component': 'List.Item', properties: {
          row: { type: 'void', 'x-component': 'WorkspaceTaskRow', properties: {
            actions: { type: 'void', 'x-component': 'ActionBar', 'x-use-component-props': 'useListActionBarProps', 'x-component-props': { layout: 'one-column' }, properties: {
              view: { name: 'view', type: 'void', title: view === 'pending' ? 'Mở công việc' : 'Xem chi tiết', 'x-component': 'Action.Link', 'x-component-props': { openMode: 'modal' }, 'x-action': 'view', 'x-uid': 'workspace-native-task-view', 'x-action-context': { dataSource: 'main', collection: 'workflowManualTasks', doNotUpdateContext: true }, properties: { drawer: { type: 'void', 'x-component': 'WorkflowTodo.Drawer' } } },
            } },
          } },
        } },
      } },
    } };
  }

  function NativeTasks({ view, suppressEmpty }) {
    const { service } = typeof client.useListBlockContext === 'function' ? client.useListBlockContext() || {} : {};
    const retry = async () => { try { await (service.refreshAsync ? service.refreshAsync() : service.refresh()); } catch {} };
    if (service?.error && !service.loading) return h(Failure, { error: service.error, retry, busy: false });
    const useTaskRows = typeof client.useCollectionRecordData === 'function' && typeof client.useListBlockContext === 'function';
    const schema = useTaskRows ? taskListSchema(view) : { type: 'void', properties: { nativeTodo: { type: 'void', 'x-component': 'WorkflowTodo' } } };
    const nativeList = h(client.SchemaComponent, { schema, components: { WorkspaceTaskRow: TaskRow, WorkspaceTaskColumnHead: TaskColumnHead } });
    return h('div', { className: 'ldx-task-list', 'aria-busy': Boolean(service?.loading) },
      service?.loading ? h('p', { role: 'status' }, 'Đang tải công việc…') : null,
      antd.ConfigProvider ? h(antd.ConfigProvider, { renderEmpty: () => ((service?.loading || suppressEmpty) ? null : h(antd.Empty, { description: view === 'completed' ? 'Chưa có công việc đã xử lý.' : 'Hiện không có công việc cần xử lý.' })) }, nativeList) : nativeList);
  }

  const pageCards = pages => h('div', { className: 'ldx-native-cards' }, pages.map(page =>
    h(router.Link, { key: page.path, to: page.path, className: 'ldx-native-card' }, h('strong', null, page.title), h('span', null, 'Mở trang →'))));

  const applicationCards = (applications, permissions) => h('div', { className: 'ldx-native-cards' }, applications.map(({ id, title, path, action }) =>
    h('article', { key: id, className: 'ldx-native-card' }, h('strong', null, title),
      h('div', { className: 'ldx-native-card-actions' },
        action && canQuickCreate(permissions, action.collection) ? h(router.Link, { to: action.path, className: 'ldx-native-create' }, '+ ' + action.label) : null,
        h(router.Link, { to: path, 'aria-label': 'Mở ' + title }, 'Mở')))));

  const INBOX_SOURCE_LABELS = { business: 'Nghiệp vụ', ai_hitl: 'AI HITL', flow: 'Flow tự động', proposals: 'Đề xuất AI' };
  const INBOX_STATUS_LABELS = { pending: ['Chờ duyệt', 'pending'], approved: ['Đã duyệt', 'resolved'], rejected: ['Từ chối', 'rejected'], reviewed: ['Đã xem xét', 'resolved'], executed: ['Đã thực thi', 'resolved'] };
  const INBOX_FILTER_OPTIONS = [
    { key: 'all', label: 'Tất cả' },
    { key: 'workflow', label: 'Quy trình' },
    { key: 'ai', label: 'Đề xuất AI' },
  ];

  function Landing() {
    const { allAccessRoutes, refresh } = client.useAllAccessDesktopRoutes();
    const api = client.useAPIClient();
    const role = api.auth.role;
    const uiPerms = typeof client.useUIConfigurationPermissions === 'function' ? client.useUIConfigurationPermissions() : null;
    const designableCtx = typeof client.useDesignable === 'function' ? client.useDesignable() : null;
    const { search } = router.useLocation();
    const navigate = router.useNavigate();
    const params = new URLSearchParams(search);
    const view = params.get('view'), appId = view === 'apps' ? params.get('app') : null;
    const query = (params.get('q') || '').trim().toLocaleLowerCase('vi');
    const [taskView, setTaskView] = React.useState('pending');
    const [busy, setBusy] = React.useState(true);
    const [error, setError] = React.useState(null);
    const [updated, setUpdated] = React.useState('');
    const [term, setTerm] = React.useState(params.get('q') || '');
    const [permissionResult, setPermissionResult] = React.useState(null);
    const [portalApps, setPortalApps] = React.useState([]);
    const [inboxState, setInboxState] = React.useState({ loading: false, items: [], error: null, busyKey: null });
    const [inboxVersion, setInboxVersion] = React.useState(0);
    const [gridModel, setGridModel] = React.useState(null);
    const [gridVersion, setGridVersion] = React.useState(0);
    const [uiEditMode, setUiEditMode] = React.useState(() => Boolean(app?.flowEngine?.flowSettings?.enabled));
    const [inboxSourceFilter, setInboxSourceFilter] = React.useState('all');
    const request = React.useRef({ busy: false, mounted: true });
    React.useEffect(() => { request.current.mounted = true; return () => { request.current.mounted = false; }; }, []);
    React.useEffect(() => {
      if (typeof document !== 'undefined') document.title = 'Không gian Làm việc — LatticeDX';
    }, []);
    React.useEffect(() => { setTerm(params.get('q') || ''); }, [search]);
    React.useEffect(() => {
      if (typeof api?.request !== 'function') return undefined;
      let active = true;
      api.request({ url: 'latticePortals:listAccessible', method: 'get', skipNotify: true }).then(res => {
        if (!active) return;
        const raw = res?.data?.data;
        if (!Array.isArray(raw)) return;
        const mapped = raw
          .filter(p => p && p.enabled !== false && p.uid !== 'admin-layout-model' && typeof p.firstPagePath === 'string' && p.firstPagePath.startsWith('/p/'))
          .map(p => {
            const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim() : p.routePath;
            const id = String(p.uid || p.routePath);
            return { id, title, pages: [{ id, title, path: p.firstPagePath }], path: p.firstPagePath, action: null };
          });
        setPortalApps(mapped);
      }).catch(() => {});
      return () => { active = false; };
    }, [api, role, updated]);
    const baseApps = workspaceApplications(allAccessRoutes);
    const seenIds = new Set(baseApps.map(item => item.id));
    const seenPaths = new Set(baseApps.map(item => item.path));
    const mergedPortalApps = portalApps.filter(item => !seenIds.has(item.id) && !seenPaths.has(item.path));
    const applications = [...baseApps, ...mergedPortalApps];
    const selectedApp = applications.find(item => item.id === appId);
    const matchingApps = applications.filter(item => item.title.toLocaleLowerCase('vi').includes(query) || item.pages.some(page => page.title.toLocaleLowerCase('vi').includes(query)));
    const pages = (appId ? selectedApp?.pages ?? [] : workspacePages(allAccessRoutes).filter(page => page.section === 'reports')).filter(page => page.title.toLocaleLowerCase('vi').includes(query));
    const hasQuickCreate = applications.some(item => item.action);
    const shouldCheckRoles = hasQuickCreate || applications.length === 0;
    React.useEffect(() => {
      if (!shouldCheckRoles || typeof api.request !== 'function') return;
      let active = true;
      setPermissionResult(null);
      api.request({ url: 'roles:check', method: 'get' }).then(result => {
        if (active) setPermissionResult({ role, permissions: result?.data?.data });
      }).catch(() => {});
      return () => { active = false; };
    }, [api, role, shouldCheckRoles, updated]);
    const catalog = view === 'apps' || view === 'reports';
    const roleCheckData = permissionResult?.role === role ? permissionResult?.permissions : null;
    const roleCheckSnippets = Array.isArray(roleCheckData?.snippets) ? roleCheckData.snippets : [];
    const isAdminUser = Boolean(
      roleCheckData
        ? (roleCheckData.allowAll === true || roleCheckData.allowConfigure === true || roleCheckSnippets.includes('pm') || roleCheckSnippets.includes('pm.*'))
        : (role === 'root' || role === 'admin' || role === 'ldx_admin'),
    );
    const canConfigureUi = Boolean(uiPerms?.allowConfigUI ?? isAdminUser);
    const hasUiConfigSnippet = !roleCheckSnippets.includes('!ui.*') && roleCheckSnippets.includes('ui.*');
    const hasFlowModelRoleAccess = Boolean(
      roleCheckData
        ? (roleCheckData.allowAll === true || roleCheckData.allowConfigure === true || hasUiConfigSnippet)
        : (role === 'root' || role === 'admin'),
    );
    const canLoadFlowGrid = typeof uiPerms?.allowConfigUI === 'boolean'
      ? uiPerms.allowConfigUI
      : hasFlowModelRoleAccess;
    const FlowModelRenderer = resolveFlowModelRenderer(client, app, options);

    React.useEffect(() => {
      if (catalog || !canLoadFlowGrid || typeof app?.flowEngine?.loadModel !== 'function') {
        setGridModel(null);
        return undefined;
      }
      let active = true;
      const existing = app.flowEngine.getModel?.(WORKSPACE_HOME_GRID_UID) || null;
      if (existing && gridVersion === 0) {
        setGridModel(existing);
      }
      (async () => {
        if (gridVersion > 0 && existing) {
          try { await existing.reconcile?.(); } catch {}
          try { await existing.reinit?.(); } catch {}
        }
        const loaded = await app.flowEngine.loadModel({
          uid: WORKSPACE_HOME_GRID_UID,
          ...(gridVersion > 0 ? { refresh: true } : {}),
        });
        if (!active) return;
        if (loaded && typeof loaded === 'object') {
          try { loaded?.context?.defineProperty?.('flowSettingsEnabled', { value: uiEditMode }); } catch {}
          setGridModel(loaded);
        }
      })().catch(() => {});
      return () => { active = false; };
    }, [catalog, canLoadFlowGrid, gridVersion, role]);

    React.useEffect(() => {
      if (catalog || !canConfigureUi || !app?.flowEngine?.flowSettings) return undefined;
      try { gridModel?.context?.defineProperty?.('flowSettingsEnabled', { value: uiEditMode }); } catch {}
      if (uiEditMode) {
        Promise.resolve(app.flowEngine.flowSettings.enable?.()).catch(() => {});
        try { designableCtx?.setDesignable?.(true); } catch {}
      }
      return undefined;
    }, [catalog, canConfigureUi, uiEditMode, gridModel]);

    React.useEffect(() => {
      if (catalog) return undefined;
      const win = typeof window !== 'undefined' ? window : null;
      if (win) {
        try { win.__LATTICEDX_ACTIVE_PORTAL_SLUG__ = 'workspace'; } catch {}
      }
      const hub = getOrCreateSseHub(win);
      hub.configureCoordinator({ app, antd, win });
      const token = resolveWorkspaceAuthToken(api);
      const rawFetch = typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function'
        ? globalThis.fetch
        : (typeof fetch === 'function' ? fetch : null);
      const fetchFn = rawFetch
        ? (() => {
            const bound = rawFetch.__ldxRawFetch ? rawFetch : rawFetch.bind(globalThis);
            if (!bound.__ldxRawFetch) {
              try { Object.defineProperty(bound, '__ldxRawFetch', { value: rawFetch, configurable: true }); } catch {}
            }
            return bound;
          })()
        : null;
      const baseApi = typeof api?.getBaseURL === 'function' ? api.getBaseURL() : '/api/';
      const prefix = String(baseApi || '/api/').replace(/\/?$/, '/');
      const sseUrl = `${prefix}dxosAi:surfaceEvents?portalSlug=workspace`;

      let lastSignalPayload = null;
      const handleSurfaceSignal = (evName, payload) => {
        if (evName === 'snapshot') return;
        if (payload && typeof payload === 'object') {
          if (payload === lastSignalPayload) return;
          lastSignalPayload = payload;
        }
        const slug = String(payload?.portalSlug || '').trim().toLowerCase();
        const scopes = Array.isArray(payload?.scopes) ? payload.scopes : [];
        if (!slug || slug === 'workspace' || scopes.includes('workspace') || scopes.includes('flowModels') || scopes.includes('collections')) {
          setInboxVersion((v) => v + 1);
          setGridVersion((v) => v + 1);
        }
      };

      const hasSseClient = Boolean(token && typeof fetchFn === 'function');
      const unsubSse = hasSseClient
        ? subscribeSurfaceEvents({
          portalSlug: 'workspace',
          sseUrl,
          token,
          fetchFn,
          win,
          app,
          antd,
          onEvent: handleSurfaceSignal,
        })
        : () => {};

      const onWindowUpdate = !hasSseClient ? (ev) => handleSurfaceSignal('update', ev?.detail || {}) : null;
      if (onWindowUpdate) win?.addEventListener?.('latticedx:surface-update', onWindowUpdate);
      return () => {
        unsubSse();
        if (onWindowUpdate) win?.removeEventListener?.('latticedx:surface-update', onWindowUpdate);
      };
    }, [catalog, role, api]);

    const toggleVisualEditor = () => {
      if (!canConfigureUi) return;
      const next = !uiEditMode;
      setUiEditMode(next);
      try { designableCtx?.setDesignable?.(next); } catch {}
      const fs = app?.flowEngine?.flowSettings;
      if (fs) {
        if (next) Promise.resolve(fs.enable?.()).catch(() => {});
        else Promise.resolve(fs.disable?.()).catch(() => {});
      }
    };
    React.useEffect(() => {
      if (catalog || typeof api?.request !== 'function') return undefined;
      let active = true;
      setInboxState(prev => ({ ...prev, loading: true, error: null }));
      api.request({
        url: 'dxosApprovals:listInbox',
        method: 'get',
        params: { status: taskView === 'pending' ? 'pending' : 'all', limit: 20 },
        skipNotify: true,
      }).then(res => {
        if (!active) return;
        const payload = res?.data?.data ?? res?.data;
        if (!Array.isArray(payload?.items)) {
          setInboxState(prev => ({ ...prev, loading: false, items: [] }));
          return;
        }
        setInboxState(prev => ({ ...prev, loading: false, items: payload.items, error: null }));
      }).catch(err => {
        if (!active) return;
        const msg = err?.response?.data?.errors?.[0]?.message || err?.message || 'Không tải được hộp thư phê duyệt DX-OS.';
        setInboxState(prev => ({ ...prev, loading: false, error: msg }));
      });
      return () => { active = false; };
    }, [api, role, taskView, updated, inboxVersion, catalog]);

    async function decideInboxItem(item, decision) {
      const key = String(item?.itemKey || `${item?.source || 'business'}:${item?.id || ''}`);
      if (!key || inboxState.busyKey || typeof api?.request !== 'function') return;
      setInboxState(prev => ({ ...prev, busyKey: key, error: null }));
      const note = decision === 'reject' ? 'Từ chối từ Không gian việc của tôi' : 'Phê duyệt từ Không gian việc của tôi';
      try {
        await api.request({
          url: 'dxosApprovals:decide',
          method: 'post',
          data: { itemKey: item.itemKey, source: item.source, id: item.id, decision, note },
          skipNotify: true,
        });
        setInboxState(prev => ({ ...prev, busyKey: null }));
        setInboxVersion(v => v + 1);
      } catch (err) {
        const msg = err?.response?.data?.errors?.[0]?.message || err?.message || 'Không xử lý được quyết định phê duyệt.';
        setInboxState(prev => ({ ...prev, busyKey: null, error: msg }));
      }
    }

    async function reload() {
      if (request.current.busy) return;
      request.current.busy = true; setBusy(true); setError(null); setUpdated('');
      try { await refresh(); if (request.current.mounted) setUpdated(new Date().toLocaleTimeString('vi-VN')); }
      catch (failure) { if (request.current.mounted) setError(failure); }
      finally { request.current.busy = false; if (request.current.mounted) setBusy(false); }
    }
    React.useEffect(() => { reload(); }, [refresh]);
    const allAppsPath = WORKSPACE_PATH + '?view=apps';
    const catalogPath = view === 'reports' ? WORKSPACE_PATH + '?view=reports' : allAppsPath + (appId ? '&app=' + encodeURIComponent(appId) : '');
    const clearSearch = () => { setTerm(''); navigate(catalogPath); };
    const showPages = view === 'reports' || Boolean(appId), count = showPages ? pages.length : matchingApps.length;
    const showBlankOnboarding = !busy && !error && !catalog && !query && applications.length === 0 && isAdminUser;
    const onboardingChecklist = showBlankOnboarding ? h('section', {
      'data-testid': 'ldx-onboarding-checklist',
      style: {
        margin: '12px 0 24px',
        padding: 20,
        borderRadius: 12,
        border: '1px solid #bfdbfe',
        background: '#f8fbff',
        display: 'grid',
        gap: 12,
      },
    },
      h('h2', { style: { margin: 0, fontSize: 18, fontWeight: 700, color: '#142238' } }, 'Hướng dẫn thiết lập hệ thống lần đầu (Blank-Slate Checklist)'),
      h('p', { style: { margin: 0, fontSize: 13, color: '#475569' } },
        'Hệ thống đang ở trạng thái trắng (chưa có ứng dụng hoặc cổng nào được cấu hình). Hoàn tất các bước bên dưới để khởi chạy doanh nghiệp:'),
      h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 } },
        [
          { to: '/admin/settings/dxos-studio', title: '1. Control Studio', desc: 'Cấu hình quy trình, DMN, thông báo & biểu mẫu' },
          { to: '/admin/settings/dxos-ai', title: '2. DX-OS AI Studio & App Builder', desc: 'Tạo ứng dụng đa thực thể & kết nối LLM' },
          { to: '/admin/settings/multi-portal', title: '3. Quản lý Multi-Portal', desc: 'Tạo cổng làm việc theo vai trò' },
          { to: '/admin/settings/dxos-studio?tab=forms', title: '4. Biểu mẫu Công khai', desc: 'Xuất bản biểu mẫu tiếp nhận /v/form/:slug' },
          { to: '/admin/settings/auth/enterprise-mappings', title: '5. Đăng nhập doanh nghiệp SSO', desc: 'Liên kết tài khoản Keycloak với nhân sự' },
        ].map(step => h(router.Link, {
          key: step.to,
          to: step.to,
          className: 'ldx-native-card',
          style: { margin: 0 },
        },
          h('strong', null, step.title),
          h('span', { style: { color: '#475569' } }, step.desc),
          h('span', null, 'Mở thiết lập →'))),
      ),
      h('div', {
        style: {
          padding: '10px 14px',
          borderRadius: 8,
          background: '#eef3fa',
          fontSize: 13,
          color: '#243850',
        },
      }, '6. Nạp dữ liệu mẫu demo (tùy chọn): đặt LATTICE_SKIP_DEMO_SEED=0 khi khởi động, gọi action dxosStudio:seedShowcaseData hoặc chạy node scripts/seed-v030-demo-showcase.mjs.'),
    ) : null;
    const cards = busy ? h('p', { role: 'status' }, 'Đang cập nhật danh sách trang…')
      : error ? null : count ? (showPages ? pageCards(pages) : applicationCards(catalog ? matchingApps : matchingApps.slice(0, 6), permissionResult?.role === role ? permissionResult?.permissions : null))
        : (showBlankOnboarding ? onboardingChecklist : h(antd.Empty, { description: query ? 'Không tìm thấy trang phù hợp.' : view === 'reports' ? 'Chưa có trang báo cáo được cấp quyền.' : appId ? 'Ứng dụng này chưa có trang được cấp quyền.' : 'Chưa có ứng dụng được cấp quyền.' },
          query ? h(antd.Button, { onClick: clearSearch }, 'Xóa tìm kiếm') : null));
    const filteredInboxItems = inboxState.items.filter(item => {
      if (inboxSourceFilter === 'workflow') return item?.source === 'business' || item?.source === 'flow';
      if (inboxSourceFilter === 'ai') return item?.source === 'ai_hitl' || item?.source === 'proposals';
      return true;
    });
    const inboxSection = (inboxState.items.length > 0 || inboxState.loading || inboxState.error) ? h('section', {
      'data-testid': 'ldx-workspace-dxos-inbox',
      style: { margin: '12px 0 20px', padding: 16, borderRadius: 10, border: '1px solid #e2e8f0', background: '#ffffff' },
    },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
          h('h2', { style: { margin: 0, fontSize: 16, fontWeight: 650, color: '#0f172a' } }, 'Phê duyệt & Đề xuất cần xử lý (DX-OS Inbox)'),
          inboxState.loading ? h('span', { role: 'status', style: { fontSize: 12, color: '#475569' } }, 'Đang đồng bộ hộp thư…') : null),
        h('div', {
          role: 'group',
          'aria-label': 'Lọc nguồn DX-OS Inbox',
          'data-testid': 'ldx-inbox-source-filter',
          className: 'ldx-inbox-segmented',
        }, INBOX_FILTER_OPTIONS.map(opt => {
          const active = inboxSourceFilter === opt.key;
          return h('button', {
            key: opt.key,
            type: 'button',
            'data-testid': 'ldx-inbox-filter-' + opt.key,
            'aria-pressed': active,
            className: 'ldx-inbox-seg-btn' + (active ? ' is-active' : ''),
            onClick: () => setInboxSourceFilter(opt.key),
          }, opt.label);
        }))),
      inboxState.error ? h(antd.Alert, { type: 'error', message: inboxState.error, showIcon: true, style: { marginBottom: 12 } }) : null,
      filteredInboxItems.length > 0 ? h('div', { style: { display: 'grid', gap: 10 } },
        filteredInboxItems.map(item => {
          const itemKey = String(item.itemKey || `${item.source || 'business'}:${item.id || ''}`);
          const [statusLabel, statusTone] = INBOX_STATUS_LABELS[item.status] || [String(item.status || '—'), ''];
          const sourceLabel = INBOX_SOURCE_LABELS[item.source] || String(item.source || 'DX-OS');
          const itemBusy = inboxState.busyKey === itemKey;
          return h('article', {
            key: itemKey,
            'data-testid': 'ldx-inbox-item-' + itemKey,
            style: {
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap',
              padding: '12px 14px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#f8fafc',
            },
          },
            h('div', { style: { display: 'grid', gap: 4, minWidth: 0, flex: 1 } },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                h('strong', { style: { fontSize: 14, color: '#0f172a' } }, item.title || itemKey),
                h('span', { className: 'ldx-task-status' }, sourceLabel),
                h('span', { className: 'ldx-task-status ' + statusTone }, statusLabel)),
              item.summary ? h('span', { style: { fontSize: 13, color: '#475569' } }, item.summary) : null),
            item.canAct ? h('div', { style: { display: 'flex', gap: 8, flexShrink: 0 } },
              h(antd.Button, {
                type: 'primary',
                size: 'small',
                'data-testid': 'ldx-inbox-approve-' + itemKey,
                loading: itemBusy,
                disabled: Boolean(inboxState.busyKey),
                onClick: () => decideInboxItem(item, 'approve'),
              }, 'Phê duyệt'),
              h(antd.Button, {
                danger: true,
                size: 'small',
                'data-testid': 'ldx-inbox-reject-' + itemKey,
                loading: itemBusy,
                disabled: Boolean(inboxState.busyKey),
                onClick: () => decideInboxItem(item, 'reject'),
              }, 'Từ chối')) : null);
        })) : (inboxState.items.length > 0 ? h('div', {
          'data-testid': 'ldx-inbox-filter-empty',
          style: { padding: '12px 14px', borderRadius: 8, border: '1px dashed #cbd5e1', background: '#f8fafc', fontSize: 13, color: '#475569' },
        }, 'Không có mục nào thuộc nhóm bộ lọc đã chọn.') : null)) : null;
    const hasEditableFlowGrid = Boolean(!catalog && gridModel && (FlowModelRenderer || typeof gridModel?.render === 'function'));
    const legacyTodoComponent = h(client.SchemaComponent, { key: taskView, components: { WorkspaceNativeTasks: NativeTasks }, schema: { ...todoSchema, name: 'workspaceTasks_' + taskView, properties: { [taskView]: {
      ...todoSchema.properties.nativeTasks,
      properties: { todos: { ...todoSchema.properties.nativeTasks.properties.todos, 'x-component-props': { view: taskView, suppressEmpty: inboxState.items.length > 0 } } },
      'x-decorator-props': { params: { filter: taskView === 'pending' ? { status: 0, 'execution.status': 0 } : { status: [1, -3, -5] } } },
    } } } });
    const legacyTodoSection = inboxState.items.length > 0
      ? h('details', {
          className: 'ldx-legacy-todo-details',
          'data-testid': 'ldx-legacy-workflow-todo-details',
        },
        h('summary', { className: 'ldx-legacy-todo-summary' }, 'Tác vụ NocoBase gốc'),
        h('div', { className: 'ldx-legacy-todo-body' }, legacyTodoComponent))
      : legacyTodoComponent;
    return h('section', { className: 'ldx-native-page' },
      h('style', null, css),
      h('header', { className: 'ldx-command-strip', 'data-testid': 'ldx-workspace-command-strip' },
        h('div', { className: 'ldx-command-strip-title' },
          h('h1', { style: { margin: 0 } }, view === 'reports' ? 'Báo cáo' : catalog ? selectedApp?.title ?? 'Ứng dụng' : 'Công việc của tôi')),
        !catalog && canConfigureUi ? h(antd.Button, {
          type: uiEditMode ? 'primary' : 'default',
          size: 'small',
          'data-testid': 'ldx-workspace-ui-editor-toggle',
          onClick: toggleVisualEditor,
        }, uiEditMode ? 'Thoát chỉnh sửa' : 'Tùy chỉnh giao diện') : null),
      error ? h(Failure, { error, retry: reload, busy }) : null,
      catalog ? h(React.Fragment, null,
        appId ? h(router.Link, { to: allAppsPath }, '← Tất cả ứng dụng') : null,
        h('div', { className: 'ldx-native-toolbar' },
          h('form', { className: 'ldx-native-catalog-search', role: 'search', 'aria-label': 'Tìm trong danh sách trang', onSubmit: e => { e.preventDefault(); navigate(catalogPath + (term.trim() ? '&q=' + encodeURIComponent(term.trim()) : '')); } },
            h(antd.Input, { 'aria-label': 'Tên trang cần tìm', placeholder: 'Nhập tên trang…', value: term, onChange: e => setTerm(e.target.value) }),
            h(antd.Button, { htmlType: 'submit' }, 'Tìm')),
          h(antd.Button, { onClick: reload, loading: busy, disabled: busy }, 'Cập nhật danh sách')),
        cards)
        : hasEditableFlowGrid
          ? h('div', { 'data-testid': 'ldx-workspace-editable-grid', className: 'ldx-workspace-editable-grid' },
            FlowModelRenderer ? h(FlowModelRenderer, { model: gridModel, showFlowSettings: uiEditMode }) : gridModel.render())
          : h(React.Fragment, null,
            cards,
            h(antd.Tabs, { activeKey: taskView, onChange: setTaskView, items: [{ key: 'pending', label: 'Cần xử lý' }, { key: 'completed', label: 'Đã xử lý' }] }),
            inboxSection,
            legacyTodoSection),
      h('p', { role: 'status', className: 'ldx-native-update' }, !busy && !error ? (catalog ? 'Có ' + count + (showPages ? ' trang' : ' ứng dụng') + ' phù hợp. ' : '') + (updated ? 'Đã cập nhật danh sách trang lúc ' + updated : '') : ''),
      h(router.Outlet));
  }

  app.router.add('admin.lattice-workspace', { path: WORKSPACE_PATH, Component: Landing });
  app.router.add('admin.lattice-workspace.popups', { path: WORKSPACE_PATH + '/popups/*', Component: client.PagePopups });

  function Shell({ model }) {
    return h('main', {
      className: 'nb-subpages-slot-without-header-and-side',
      ref: el => model?.setLayoutContentElement?.(el),
    }, router.Outlet ? h(router.Outlet) : null);
  }
  return { Shell };
}

module.exports = { WORKSPACE_PATH, workspacePages, workspaceFailure, createNativeWorkspace };
