/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const {
  SAFE_COLLECTION_RE,
  isSafeAppPath,
  filterHeroActions,
  parseKpiMetrics,
  fetchWorkflowTasks,
  fetchParaVault,
  fetchParaSummary,
  renderSafeMarkdown,
  inferPortalSlugFromLocation,
  requestAndDownloadExport,
  resolveClientAuthToken,
  subscribeCollectionsMeta,
  fetchCollectionsMeta,
  extractBiFieldOptions,
  getStatusMeta,
  stripDevBracketTags,
  formatCollectionDisplayName,
  createCompactIdBadge,
  isReadOnlyRole,
  isChatterSupportedCollection,
  hasPermissionAction,
  isPathAccessible,
  canExportCollection,
  canMutateVoucherCollection,
  useDxosAccessContext,
} = require('./blocks-helpers');

const DXOS_SETTINGS_MODAL_STYLE_ID = 'dxos-block-settings-modal-style';
const DXOS_MODAL_SCROLL_CSS = [
  'body > div > .ant-modal-root .ant-modal-wrap, .ant-modal-wrap { position: fixed !important; inset: 0 !important; top: 0 !important; right: 0 !important; bottom: 0 !important; left: 0 !important; overflow-y: auto !important; z-index: 1050; }',
  '.ant-modal-wrap.ant-modal-centered { display: flex !important; align-items: flex-start !important; justify-content: center !important; padding: 24px 16px !important; }',
  '.ant-modal-wrap.ant-modal-centered::before { display: none !important; }',
  '.ant-modal-wrap .ant-modal { position: relative !important; top: 24px !important; margin: 0 auto !important; padding-bottom: 24px !important; max-width: calc(100vw - 32px); }',
  '.ant-modal-wrap.ant-modal-centered .ant-modal { top: 0 !important; margin: 0 auto !important; }',
  '.ant-modal-wrap .ant-modal-content { max-height: calc(100vh - 48px); display: flex; flex-direction: column; }',
  '.ant-modal-wrap .ant-modal-body { max-height: 78vh; overflow-y: auto; }',
].join('\n');

function ensureSettingsModalScrollStyle() {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return false;
  if (document.getElementById(DXOS_SETTINGS_MODAL_STYLE_ID)) return true;
  const target = document.head || document.documentElement || document.body;
  if (!target || typeof document.createElement !== 'function' || typeof target.appendChild !== 'function') return false;
  const el = document.createElement('style');
  el.id = DXOS_SETTINGS_MODAL_STYLE_ID;
  el.textContent = DXOS_MODAL_SCROLL_CSS;
  target.appendChild(el);
  return true;
}
const { createCreativeStudioView, DEFAULT_CREATIVE_BLUEPRINT } = require('./creative-studio-block');
const { createRecordChatterView, createVoucherLifecycleBar } = require('./chatter-panel');
const { createWebGisBlockView } = require('./webgis-block');
const { createKanbanScheduleBlockView } = require('./kanban-schedule-block');
const { createWmsOpsBlockView } = require('./wms-ops-block');
const { createBiChartBlockView } = require('./bi-chart-block');
const {
  fetchPageSurfaceState,
  fetchInspectPageBlocks,
} = require('./canvas-architect-bridge');

const modelListeners = new WeakMap();
const activeModels = new Set();

function subscribeModelConfig(model, listener) {
  if (!model || typeof model !== 'object') return () => {};
  let set = modelListeners.get(model);
  if (!set) {
    set = new Set();
    modelListeners.set(model, set);
  }
  set.add(listener);
  activeModels.add(model);
  return () => {
    set.delete(listener);
    if (!set.size) activeModels.delete(model);
  };
}

function notifyModelListeners(model) {
  const set = model && modelListeners.get(model);
  if (!set) return;
  for (const fn of [...set]) {
    try { fn(); } catch {}
  }
}

function extractLiveConfig(model) {
  const stepCfg = model?.getStepParams?.('dxosBlockSettings', 'config')
    || model?.stepParams?.dxosBlockSettings?.config
    || {};
  const rawProps = model?.props || {};
  return { ...rawProps, ...stepCfg };
}

const liveFetchedConfigs = new WeakMap();

function readModelConfig(model, defaults, liveConfig) {
  const stepCfg = model?.getStepParams?.('dxosBlockSettings', 'config')
    || model?.stepParams?.dxosBlockSettings?.config
    || {};
  const fetchedCfg = model && typeof model === 'object' ? (liveFetchedConfigs.get(model) || {}) : {};
  return { ...defaults, ...(model?.props || {}), ...stepCfg, ...(liveConfig || {}), ...fetchedCfg };
}

function subscribeLiveSurfaceSignal(handler) {
  if (typeof handler !== 'function') return () => {};
  const win = typeof window !== 'undefined' ? window : null;
  let lastDetail = null;
  const invoke = (detail) => {
    if (detail && detail === lastDetail) return;
    lastDetail = detail || null;
    const detailSlug = String(detail?.portalSlug || '').trim().toLowerCase();
    const curSlug = (win && win.location) ? inferPortalSlugFromLocation(win.location.pathname) : '';
    const scopes = Array.isArray(detail?.scopes) ? detail.scopes : null;
    const slugMatches = !detailSlug || !curSlug || detailSlug === curSlug || detailSlug === 'workspace';
    if (!slugMatches && !scopes?.includes('collections')) return;
    handler(detail || {});
  };
  const onDom = (ev) => invoke(ev?.detail || {});
  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('latticedx:surface-update', onDom);
    win.addEventListener('latticedx:surface-updated', onDom);
  }
  const hub = win?.__LATTICEDX_SSE_HUB__;
  const offHub = typeof hub?.addListener === 'function'
    ? hub.addListener((eventName, payload) => {
      if (eventName !== 'snapshot') invoke(payload);
    })
    : null;
  return () => {
    if (win && typeof win.removeEventListener === 'function') {
      win.removeEventListener('latticedx:surface-update', onDom);
      win.removeEventListener('latticedx:surface-updated', onDom);
    }
    offHub?.();
  };
}

function useBlockConfig(React, model, defaults, liveConfig, api) {
  const [, setTick] = React.useState(0);
  if (typeof React.useEffect === 'function') {
    React.useEffect(() => subscribeModelConfig(model, () => {
      if (model && typeof model === 'object') liveFetchedConfigs.delete(model);
      setTick((t) => t + 1);
    }), [model]);
    React.useEffect(() => {
      if (typeof window !== 'undefined' && model?.flowEngine) {
        const sseHub = window.__LATTICEDX_SSE_HUB__;
        if (sseHub && typeof sseHub.configureCoordinator === 'function') {
          const curEngine = sseHub.syncCoordinator?.app?.flowEngine || null;
          let inChain = false;
          if (curEngine) {
            const seen = new Set();
            for (let cur = curEngine, i = 0; i < 12 && cur && !seen.has(cur); i += 1, cur = cur.nextEngine || null) {
              seen.add(cur);
              if (cur === model.flowEngine) { inChain = true; break; }
            }
            if (!inChain) {
              for (let cur = curEngine.previousEngine || null, i = 0; i < 12 && cur && !seen.has(cur); i += 1, cur = cur.previousEngine || null) {
                seen.add(cur);
                if (cur === model.flowEngine) { inChain = true; break; }
              }
            }
          }
          if (!curEngine || !inChain) {
            sseHub.configureCoordinator({
              app: { ...(sseHub.syncCoordinator?.app || {}), flowEngine: model.flowEngine },
              win: window,
            });
          }
        }
      }
      let active = true;
      return subscribeLiveSurfaceSignal(async (detail) => {
        if (!active) return;
        const scopes = Array.isArray(detail?.scopes) ? detail.scopes : null;
        if (model?.uid && typeof api?.request === 'function' && (!scopes || scopes.includes('flowModels') || scopes.includes('workspace') || detail?.uid === model.uid || detail?.modelUid === model.uid)) {
          try {
            let res = await api.request({
              url: 'flowModels:get',
              method: 'get',
              params: { filterByTk: model.uid },
              skipNotify: true,
            }).catch(() => null);
            let row = res?.data?.data || res?.data || null;
            if (!row || (!row.options && !row.props && !row.stepParams)) {
              res = await api.request({
                url: 'flowModels:findOne',
                method: 'get',
                params: { filterByTk: model.uid, filter: { uid: model.uid } },
                skipNotify: true,
              }).catch(() => null);
              row = res?.data?.data || res?.data || null;
            }
            if (!active) return;
            const opts = row?.options && typeof row.options === 'object' ? row.options : row;
            if (opts && typeof opts === 'object') {
              const freshProps = opts.props && typeof opts.props === 'object' ? opts.props : null;
              const freshStepCfg = opts.stepParams?.dxosBlockSettings?.config || null;
              if (freshProps) {
                if (typeof model.setProps === 'function') model.setProps(freshProps);
                else model.props = { ...(model.props || {}), ...freshProps };
              }
              if (freshStepCfg) {
                model.stepParams = {
                  ...(model.stepParams || {}),
                  dxosBlockSettings: {
                    ...(model.stepParams?.dxosBlockSettings || {}),
                    config: freshStepCfg,
                  },
                };
              }
              if (freshProps || freshStepCfg) {
                notifyModelListeners(model);
                if (model && typeof model === 'object') {
                  liveFetchedConfigs.set(model, { ...(freshProps || {}), ...(freshStepCfg || {}) });
                }
              }
            }
          } catch {}
        }
        if (active) setTick((t) => t + 1);
      });
    }, [model, api]);
  }
  return readModelConfig(model, defaults, liveConfig);
}

function useSurfaceDataReload(React, reloadFn) {
  if (typeof React?.useEffect !== 'function') return;
  React.useEffect(() => {
    if (typeof reloadFn !== 'function') return undefined;
    let active = true;
    return subscribeLiveSurfaceSignal(() => {
      if (!active) return;
      try { reloadFn(); } catch {}
    });
  }, [reloadFn]);
}

function go(app, path) {
  if (!isSafeAppPath(path)) return;
  const full = app?.getRouteUrl?.(path) || path;
  if (app?.router?.navigate) {
    app.router.navigate(path);
  } else if (typeof window !== 'undefined' && window.location) {
    window.location.assign(full);
  }
}

const WORKBENCH_COLLECTION_ENUM = [
  { label: 'Yêu cầu mua sắm', value: 'latticeRequests' },
  { label: 'Đơn Logistics', value: 'latticeOrders' },
  { label: 'Phiếu dịch vụ nội bộ', value: 'latticeServiceTickets' },
  { label: 'Tài sản & Thiết bị', value: 'latticeAssets' },
  { label: 'Sự cố IoT', value: 'latticeIncidentCases' },
  { label: 'Tài liệu P.A.R.A.', value: 'latticeParaDocuments' },
];

const KANBAN_COLLECTION_ENUM = [
  { label: 'Đơn Logistics', value: 'latticeOrders' },
  { label: 'Yêu cầu mua sắm', value: 'latticeRequests' },
  { label: 'Phiếu dịch vụ', value: 'latticeServiceTickets' },
  { label: 'Lô kho lạnh', value: 'latticeStockLots' },
];

const BI_COLLECTION_ENUM = [
  { label: 'Đơn Logistics', value: 'latticeOrders' },
  { label: 'Dòng đơn hàng', value: 'latticeOrderLines' },
  { label: 'Yêu cầu mua sắm', value: 'latticeRequests' },
  { label: 'Phiếu dịch vụ', value: 'latticeServiceTickets' },
  { label: 'Lô kho lạnh', value: 'latticeStockLots' },
  { label: 'Tài sản & Thiết bị', value: 'latticeAssets' },
  { label: 'Địa điểm', value: 'latticeLocations' },
  { label: 'Phòng ban', value: 'latticeDepartments' },
  { label: 'Sự cố IoT', value: 'latticeIncidentCases' },
  { label: 'Tài liệu P.A.R.A.', value: 'latticeParaDocuments' },
  { label: 'Đề xuất AI', value: 'latticeAgentProposals' },
  { label: 'Chứng từ ePOD', value: 'latticeEpodRecords' },
];

const DEFAULT_HERO_ACTIONS = JSON.stringify([
  { label: 'Mở Không gian việc', path: '/admin/lattice-workspace' },
  { label: 'Kho tri thức P.A.R.A.', path: '/p/my-hr-cockpit' },
]);

const DEFAULT_KPI_METRICS = JSON.stringify([
  { label: 'Yêu cầu mua sắm', collection: 'latticeRequests', color: '#1677ff', targetPath: '' },
  { label: 'Đơn Logistics', collection: 'latticeOrders', color: '#10b981', targetPath: '' },
  { label: 'Sự cố IoT đang mở', collection: 'latticeIncidentCases', filter: { status: { $ne: 'closed' } }, color: '#f59e0b', targetPath: '' },
  { label: 'Phiếu dịch vụ nội bộ', collection: 'latticeServiceTickets', color: '#1677ff', targetPath: '' },
]);

function createBlockRenderers(client, React, antd, app) {
  const h = React.createElement;
  const useApi = typeof client?.useAPIClient === 'function' ? client.useAPIClient : () => app?.apiClient || null;
  const usePerms = typeof client?.useUIConfigurationPermissions === 'function'
    ? client.useUIConfigurationPermissions
    : () => ({ allowAll: false, actions: {} });
  const RecordChatterView = createRecordChatterView(client, React, app);
  const VoucherLifecycleBar = createVoucherLifecycleBar(client, React, app);

  function DxosPortalHeroView({ model, liveConfig }) {
    const api = useApi();
    const perms = usePerms();
    const accessCtx = useDxosAccessContext(client, React, api, app);
    const cfg = useBlockConfig(React, model, {
      title: 'Không gian Điều hành Doanh nghiệp DX-OS',
      subtitle: 'Hợp nhất con người, quy trình Poka-yoke, dữ liệu thời gian thực và trí tuệ nhân tạo trên nền mở NocoBase.',
      badge: 'DX-OS H-P-D-I',
      accentColor: '#1677ff',
      actionsJson: DEFAULT_HERO_ACTIONS,
    }, liveConfig, api);
    const [portalSwitcherPresent, setPortalSwitcherPresent] = React.useState(() => (
      typeof document === 'undefined'
        ? true
        : Boolean(document.querySelector?.('.nb-portal-switcher, [data-testid="portal-switcher-button"]'))
    ));
    React.useEffect(() => {
      if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return undefined;
      const check = () => {
        if (document.querySelector('.nb-portal-switcher, [data-testid="portal-switcher-button"]')) {
          setPortalSwitcherPresent(true);
        }
      };
      check();
      const timer = typeof setTimeout === 'function' ? setTimeout(check, 50) : null;
      return () => {
        if (timer != null && typeof clearTimeout === 'function') clearTimeout(timer);
      };
    }, []);
    const rawActions = filterHeroActions(cfg.actionsJson, accessCtx.permissions || perms, {
      role: accessCtx.role,
      accessiblePortals: accessCtx.accessiblePortals,
      allAccessRoutes: accessCtx.allAccessRoutes,
      currentPathname: accessCtx.currentPathname,
    });
    const hasPortalSwitcher = typeof document === 'undefined'
      ? true
      : (portalSwitcherPresent || Boolean(document.querySelector?.('.nb-portal-switcher, [data-testid="portal-switcher-button"]')));
    const actions = hasPortalSwitcher
      ? rawActions.filter((btn) => {
          const normLabel = String(btn?.label || '').trim().toLowerCase();
          const normPath = String(btn?.path || '').trim().toLowerCase();
          if (normLabel === 'xem tất cả ứng dụng') return false;
          if (normPath === '/admin/lattice-workspace?view=apps') return false;
          return true;
        })
      : rawActions;
    const hasExplicitPrimary = actions.some((a) => a.primary);
    const firstPrimaryIdx = hasExplicitPrimary ? actions.findIndex((a) => a.primary) : 0;
    return h('section', {
      'data-testid': 'dxos-portal-hero-block',
      style: {
        borderRadius: 10,
        padding: '14px 20px',
        background: '#ffffff',
        border: '1px solid #e2e8f0',
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 16,
      },
    },
      h('div', { style: { minWidth: 0, flex: '1 1 280px', display: 'grid', gap: 4 } },
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 } },
          h('h2', { style: { margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a', letterSpacing: '-0.01em' } }, stripDevBracketTags(cfg.title || '')),
          cfg.badge ? h('span', {
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '2px 10px',
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 600,
              color: '#1677ff',
              background: '#eff6ff',
              border: '1px solid #dbeafe',
              whiteSpace: 'nowrap',
            },
          },
            h('span', { style: { width: 6, height: 6, borderRadius: 999, background: '#1677ff', display: 'inline-block' } }),
            String(cfg.badge),
          ) : null,
        ),
        cfg.subtitle ? h('p', { style: { margin: 0, fontSize: 13, color: '#64748b', lineHeight: 1.45 } }, String(cfg.subtitle)) : null,
      ),
      actions.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, flexShrink: 0 } },
        actions.map((btn, idx) => {
          const isPrimary = idx === firstPrimaryIdx;
          return h('button', {
            key: idx,
            type: 'button',
            onClick: () => go(app, btn.path),
            style: {
              padding: '7px 14px',
              borderRadius: 8,
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: 600,
              border: isPrimary ? '1px solid #1677ff' : '1px solid #e2e8f0',
              background: isPrimary ? '#1677ff' : '#ffffff',
              color: isPrimary ? '#ffffff' : '#0f172a',
              whiteSpace: 'nowrap',
            },
          }, btn.label);
        }),
      ) : null,
    );
  }

  function DxosKpiMetricView({ model, liveConfig }) {
    const api = useApi();
    const accessCtx = useDxosAccessContext(client, React, api, app);
    const cfg = useBlockConfig(React, model, {
      title: 'Chỉ số vận hành thời gian thực [D]',
      columns: 4,
      metricsJson: '',
    }, liveConfig, api);
    const targetCollection = [
      cfg.collection,
      cfg.targetCollection,
      model?.stepParams?.resourceSettings?.init?.collectionName,
      model?.props?.collection,
    ]
      .map((v) => String(v || '').trim())
      .find(Boolean) || '';
    const metricsJsonKey = typeof cfg.metricsJson === 'string'
      ? cfg.metricsJson.trim()
      : JSON.stringify(cfg.metricsJson || '');
    const metrics = React.useMemo(() => {
      const rawMetrics = typeof cfg.metricsJson === 'string' ? cfg.metricsJson.trim() : cfg.metricsJson;
      const hasExplicit = Array.isArray(rawMetrics) ? rawMetrics.length > 0 : Boolean(rawMetrics);
      if (hasExplicit) {
        const parsed = parseKpiMetrics(cfg.metricsJson);
        if (parsed.length > 0) return parsed;
      }
      if (targetCollection && SAFE_COLLECTION_RE.test(targetCollection)) {
        const cleanTitle = stripDevBracketTags(String(cfg.title || '').trim());
        const baseLabel = cleanTitle && cleanTitle !== 'Chỉ số vận hành thời gian thực'
          ? cleanTitle
          : targetCollection;
        return parseKpiMetrics([
          { label: `Tổng ${baseLabel}`, collection: targetCollection, color: '#1677ff' },
          { label: 'Bản ghi Nháp', collection: targetCollection, filter: { status: 'draft' }, color: '#64748b' },
          { label: 'Đang hoạt động', collection: targetCollection, filter: { status: { $ne: 'closed' } }, color: '#10b981' },
        ]);
      }
      return parseKpiMetrics(DEFAULT_KPI_METRICS);
    }, [metricsJsonKey, targetCollection, cfg.title]);
    const [counts, setCounts] = React.useState({});
    const [loading, setLoading] = React.useState(true);

    const loadCounts = React.useCallback(async () => {
      if (!api?.request || !metrics.length) { setLoading(false); return; }
      setLoading(true);
      const next = {};
      await Promise.all(metrics.map(async (m, idx) => {
        if (accessCtx.hasAuthoritativeAcl && !hasPermissionAction(accessCtx.permissions, `${m.collection}:view`, { role: accessCtx.role })) {
          next[idx] = { count: '—', note: 'Không đủ quyền' };
          return;
        }
        try {
          const hasFilter = m.filter && typeof m.filter === 'object' && Object.keys(m.filter).length > 0;
          const res = await api.request({
            url: `${m.collection}:list`,
            method: 'get',
            params: { pageSize: 1, ...(hasFilter ? { filter: JSON.stringify(m.filter) } : {}) },
          });
          next[idx] = { count: Number(res?.data?.meta?.count ?? (Array.isArray(res?.data?.data) ? res.data.data.length : 0)) };
        } catch (err) {
          const status = Number(err?.response?.status ?? err?.status);
          next[idx] = { count: '—', note: status === 403 ? 'Không đủ quyền' : status === 404 ? 'Chưa bật module' : 'Tạm ẩn' };
        }
      }));
      setCounts(next);
      setLoading(false);
    }, [api, metrics, accessCtx.hasAuthoritativeAcl, accessCtx.permissions, accessCtx.role]);

    React.useEffect(() => { loadCounts(); }, [loadCounts]);
    useSurfaceDataReload(React, loadCounts);

    const cols = Math.max(1, Math.min(4, Number(cfg.columns) || 4));
    return h('div', { 'data-testid': 'dxos-kpi-metric-block', style: { fontVariantNumeric: 'tabular-nums' } },
      h('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 } },
        h('strong', { style: { fontSize: 15, fontWeight: 700, color: '#0f172a', minWidth: 0 } }, stripDevBracketTags(cfg.title || 'KPI DX-OS')),
        h('button', { type: 'button', onClick: loadCounts, disabled: loading, style: { border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', borderRadius: 8, padding: '4px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' } }, loading ? 'Đang tải…' : 'Làm mới'),
      ),
      h('div', { style: { display: 'grid', gridTemplateColumns: cols <= 1 ? 'minmax(0, 1fr)' : 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 } },
        metrics.map((m, idx) => {
          const entry = counts[idx] || {};
          const targetAllowed = Boolean(m.targetPath)
            && entry.note !== 'Không đủ quyền'
            && isPathAccessible(m.targetPath, accessCtx)
            && (!accessCtx.hasAuthoritativeAcl || hasPermissionAction(accessCtx.permissions, `${m.collection}:view`, { role: accessCtx.role }));
          return h('div', {
            key: `${m.collection}:${idx}`,
            onClick: targetAllowed ? () => go(app, m.targetPath) : undefined,
            style: {
              padding: 16,
              borderRadius: 10,
              border: '1px solid #e2e8f0',
              background: '#ffffff',
              cursor: targetAllowed ? 'pointer' : 'default',
            },
          },
            h('div', { style: { fontSize: 12, color: '#64748b', fontWeight: 500, marginBottom: 6 } }, m.label),
            h('div', { style: { fontSize: 26, fontWeight: 700, color: '#0f172a', fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 } }, entry.count ?? '…'),
            entry.note ? h('div', {
              style: {
                display: 'inline-block',
                marginTop: 8,
                padding: '2px 8px',
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 600,
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                color: '#64748b',
              },
            }, entry.note) : null,
          );
        }),
      ),
    );
  }

  function DxosContextTelemetryView({ model, liveConfig }) {
    const api = useApi();
    const cfg = useBlockConfig(React, model, {
      title: 'Ngữ cảnh NGSI-LD & Cảm biến [D]',
      assetEntityId: '',
      warningThreshold: '80',
      showSyncStatus: true,
    }, liveConfig, api);
    const [state, setState] = React.useState({ loading: true, data: null, error: '' });

    const load = React.useCallback(async () => {
      if (!api?.request) { setState({ loading: false, data: null, error: '' }); return; }
      setState((prev) => ({ ...prev, loading: true, error: '' }));
      try {
        const res = await api.request({
          url: 'dxosBlocks:contextTelemetry',
          method: 'post',
          data: { assetEntityId: String(cfg.assetEntityId || '').trim() || undefined },
        });
        setState({ loading: false, data: res?.data?.data || res?.data || null, error: '' });
      } catch (err) {
        setState({ loading: false, data: null, error: err?.response?.data?.errors?.[0]?.message || 'Không tải được dữ liệu ngữ cảnh NGSI-LD.' });
      }
    }, [api, cfg.assetEntityId]);

    React.useEffect(() => { load(); }, [load]);
    useSurfaceDataReload(React, load);

    const data = state.data;
    const brokerStatusMeta = data?.brokerStatus ? getStatusMeta(data.brokerStatus) : null;
    const brokerKey = String(data?.brokerStatus || '').trim().toLowerCase();
    const darkBrokerTone = brokerKey === 'online' || brokerKey === 'synced'
      ? { color: '#34d399', bg: '#064e3b44', border: '#065f46' }
      : brokerKey === 'offline' || brokerKey === 'failed'
        ? { color: '#f87171', bg: '#7f1d1d44', border: '#991b1b' }
        : { color: '#fbbf24', bg: '#78350f44', border: '#92400e' };
    return h('div', {
      'data-testid': 'dxos-context-telemetry-block',
      className: 'ldx-obsidian-panel',
      style: {
        background: '#0b1120',
        border: '1px solid #1e293b',
        borderRadius: 12,
        padding: 16,
        color: '#f8fafc',
        display: 'grid',
        gap: 10,
        fontVariantNumeric: 'tabular-nums',
      },
    },
      h('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 } },
        h('strong', { style: { fontSize: 15, fontWeight: 700, color: '#f8fafc' } }, stripDevBracketTags(cfg.title || 'Ngữ cảnh NGSI-LD')),
        brokerStatusMeta ? h('span', {
          style: {
            fontSize: 11,
            fontWeight: 600,
            padding: '2px 10px',
            borderRadius: 999,
            background: darkBrokerTone.bg,
            color: darkBrokerTone.color,
            border: `1px solid ${darkBrokerTone.border}`,
          },
        }, `Orion-LD: ${brokerStatusMeta.label}`) : null,
      ),
      state.error ? h('div', { style: { fontSize: 13, color: '#fbbf24', background: '#111827', border: '1px solid #1e293b', borderRadius: 8, padding: '8px 10px' } }, state.error) : null,
      data?.asset ? h('div', { style: { fontSize: 13, color: '#cbd5e1', display: 'grid', gap: 8 } },
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } },
          h('span', { style: { color: '#94a3b8' } }, 'Tài sản:'),
          h('strong', { style: { color: '#f8fafc' } }, `${data.asset.name} (${data.asset.code})`),
        ),
        data.asset.entityId ? h('div', null, createCompactIdBadge(React, data.asset.entityId, { labelPrefix: 'NGSI-LD' })) : null,
        data.telemetry && Object.keys(data.telemetry).length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, marginTop: 2 } },
          Object.entries(data.telemetry).slice(0, 6).map(([k, v]) => {
            const val = v && typeof v === 'object' && 'value' in v ? v.value : v;
            const warn = Number.isFinite(Number(val)) && Number.isFinite(Number(cfg.warningThreshold)) && Number(val) > Number(cfg.warningThreshold);
            return h('div', {
              key: k,
              style: {
                padding: '8px 12px',
                borderRadius: 8,
                background: '#111827',
                border: warn ? '1px solid #fbbf24' : '1px solid #1e293b',
                display: 'grid',
                gap: 2,
              },
            },
              h('span', { style: { fontSize: 11, color: '#94a3b8', fontWeight: 500 } }, `${k}:`),
              h('strong', {
                style: {
                  fontSize: 15,
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                  color: warn ? '#fbbf24' : '#38bdf8',
                },
              }, String(val)),
            );
          }),
        ) : h('div', { style: { fontSize: 12, color: '#94a3b8', background: '#111827', border: '1px solid #1e293b', borderRadius: 8, padding: '8px 10px' } }, 'Chưa có thuộc tính telemetry live hoặc broker đang tắt.'),
        cfg.showSyncStatus !== false && data.syncSummary ? h('div', {
          style: {
            fontSize: 12,
            color: '#94a3b8',
            fontVariantNumeric: 'tabular-nums',
            padding: '8px 10px',
            borderRadius: 8,
            background: '#111827',
            border: '1px solid #1e293b',
          },
        },
          `Outbox đồng bộ — Đã gửi: ${data.syncSummary.delivered}, Đang chờ: ${data.syncSummary.pending}, Lỗi: ${data.syncSummary.failed}`,
        ) : null,
      ) : (!state.loading && !state.error ? h('div', { style: { fontSize: 13, color: '#94a3b8' } }, 'Chưa có tài sản trong tổ chức để giám sát.') : null),
    );
  }

  function DxosAiProposalView({ model, liveConfig }) {
    const api = useApi();
    const userCtx = typeof client?.useCurrentUserContext === 'function' ? client.useCurrentUserContext() : null;
    const currentRole = String(userCtx?.data?.currentRole || api?.auth?.role || app?.apiClient?.auth?.role || '').trim();
    const accessCtx = useDxosAccessContext(client, React, api, app);
    const effectiveProposalRole = accessCtx.role || currentRole;
    const canDecideProposals = !isReadOnlyRole(effectiveProposalRole)
      && (!accessCtx.hasAuthoritativeAcl
        || accessCtx.permissions?.allowAll === true
        || hasPermissionAction(accessCtx.permissions, 'latticeAgentProposals:update', { role: effectiveProposalRole }));
    const cfg = useBlockConfig(React, model, {
      title: 'Đề xuất AI & Bằng chứng nguồn [I]',
      targetCollection: 'latticeIncidentCases',
      state: 'all',
      pageSize: 5,
      showEvidence: true,
    }, liveConfig, api);
    const [state, setState] = React.useState({ loading: true, items: [], error: '', restricted: false });
    const [actionBusyId, setActionBusyId] = React.useState(null);
    const [rejectingId, setRejectingId] = React.useState(null);
    const [rejectNote, setRejectNote] = React.useState('');
    const [actionFeedback, setActionFeedback] = React.useState(null);

    const loadProposals = React.useCallback(async (isActive = () => true) => {
      if (!api?.request) {
        if (isActive()) setState({ loading: false, items: [], error: '', restricted: false });
        return;
      }
      const targetCol = String(cfg.targetCollection || 'latticeIncidentCases').trim() || 'latticeIncidentCases';
      if (['ldx_driver', 'ldx_employee'].includes(currentRole) && targetCol === 'latticeIncidentCases') {
        if (isActive()) setState({ loading: false, items: [], error: '', restricted: true });
        return;
      }
      if (isActive()) setState((prev) => ({ ...prev, loading: true, error: '', restricted: false }));
      try {
        if (currentRole && !['root', 'admin', 'ldx_admin'].includes(currentRole)) {
          const permRes = await api.request({ url: 'roles:check', method: 'get', skipNotify: true }).catch(() => null);
          const permData = permRes?.data?.data ?? permRes?.data ?? null;
          if (permData && (typeof permData.allowAll === 'boolean' || (permData.actions && typeof permData.actions === 'object'))) {
            const hasAccess = Boolean(
              permData.allowAll === true
              || permData.actions?.[`${targetCol}:view`]
              || permData.actions?.[`${targetCol}:list`],
            );
            if (!hasAccess) {
              if (isActive()) setState({ loading: false, items: [], error: '', restricted: true });
              return;
            }
          }
        }
        const res = await api.request({
          url: 'dxosBlocks:proposals',
          method: 'post',
          data: {
            targetCollection: targetCol,
            state: cfg.state || 'all',
            pageSize: Number(cfg.pageSize) || 5,
          },
        });
        if (!isActive()) return;
        const body = res?.data?.data || res?.data || {};
        setState({ loading: false, items: Array.isArray(body.items) ? body.items : [], error: '', restricted: false });
      } catch {
        if (isActive()) setState({ loading: false, items: [], error: 'Không tải được danh sách đề xuất AI.', restricted: false });
      }
    }, [api, cfg.targetCollection, cfg.state, cfg.pageSize, currentRole]);

    React.useEffect(() => {
      let active = true;
      loadProposals(() => active);
      return () => { active = false; };
    }, [loadProposals]);
    useSurfaceDataReload(React, loadProposals);

    const handleDecideProposal = async (item, decision) => {
      if (!api?.request || !item?.id || actionBusyId != null || !canDecideProposals) return;
      const cleanNote = decision === 'reject' ? String(rejectNote || '').trim() : '';
      if (decision === 'reject' && cleanNote.length < 3) {
        setActionFeedback({ type: 'error', text: 'Vui lòng nhập lý do từ chối tối thiểu 3 ký tự.' });
        return;
      }
      setActionBusyId(item.id);
      setActionFeedback(null);
      try {
        await api.request({
          url: 'dxosBlocks:decideProposal',
          method: 'post',
          data: {
            id: item.id,
            proposalId: item.id,
            decision,
            ...(cleanNote ? { note: cleanNote } : {}),
          },
        });
        setRejectingId(null);
        setRejectNote('');
        const label = decision === 'approve' ? 'Đã phê duyệt' : decision === 'review' ? 'Đã đánh dấu đã xem' : 'Đã từ chối';
        setActionFeedback({ type: 'success', text: `${label} đề xuất #${item.targetRecordId || item.id}.` });
        await loadProposals();
      } catch (err) {
        const status = Number(err?.response?.status ?? err?.status);
        const serverMsg = err?.response?.data?.errors?.[0]?.message || err?.response?.data?.message || err?.message;
        const code = err?.response?.data?.errors?.[0]?.code || err?.response?.data?.code || '';
        let msg = serverMsg || 'Không thể xử lý đề xuất AI.';
        if (code === 'SELF_APPROVAL_FORBIDDEN') {
          msg = 'Không thể tự phê duyệt đề xuất do chính bạn tạo (Poka-yoke).';
        } else if (status === 403 || code === 'APPROVAL_FORBIDDEN') {
          msg = 'Bạn không có quyền phê duyệt hoặc từ chối đề xuất này.';
        } else if (status === 409 || code === 'PROPOSAL_ALREADY_DECIDED') {
          msg = 'Đề xuất này đã được xử lý trước đó.';
        } else if (status === 400 && !serverMsg) {
          msg = 'Dữ liệu quyết định đề xuất không hợp lệ.';
        }
        setActionFeedback({ type: 'error', text: msg });
      } finally {
        setActionBusyId(null);
      }
    };

    return h('div', { 'data-testid': 'dxos-ai-proposal-block', style: { background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, fontVariantNumeric: 'tabular-nums' } },
      h('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 } },
        h('strong', { style: { fontSize: 15, fontWeight: 700, color: '#0f172a' } }, stripDevBracketTags(cfg.title || 'Đề xuất AI')),
        h('span', { style: { fontSize: 11, color: '#64748b', fontVariantNumeric: 'tabular-nums' } }, `${formatCollectionDisplayName(cfg.targetCollection)} · ${state.items.length} mục`),
      ),
      actionFeedback ? h('div', {
        'data-testid': 'dxos-ai-proposal-feedback',
        role: actionFeedback.type === 'error' ? 'alert' : 'status',
        style: {
          marginBottom: 8,
          padding: '6px 10px',
          borderRadius: 6,
          fontSize: 12,
          background: actionFeedback.type === 'error' ? '#fee2e2' : '#dcfce7',
          color: actionFeedback.type === 'error' ? '#991b1b' : '#166534',
        },
      }, actionFeedback.text) : null,
      state.error ? h('div', { style: { fontSize: 13, color: '#b45309' } }, state.error) : null,
      !state.loading && !state.items.length && !state.error
        ? h('div', {
            'data-testid': state.restricted ? 'dxos-ai-proposal-restricted' : 'dxos-ai-proposal-empty',
            role: 'status',
            style: { fontSize: 13, color: '#64748b' },
          }, state.restricted
            ? 'Vai trò hiện tại không có quyền xem đề xuất AI cho phân hệ này.'
            : 'Chưa có đề xuất AI nào cho phân hệ này.')
        : h('div', { style: { display: 'grid', gap: 8 } },
          state.items.map((item) => {
            const propState = String(item.state || 'proposed').toLowerCase();
            const propStateMeta = getStatusMeta(propState);
            const isProposed = propState === 'proposed';
            const isBusy = actionBusyId === item.id;
            const isRejectOpen = rejectingId === item.id;
            return h('div', {
              key: item.id,
              style: { padding: 12, borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', display: 'grid', gap: 6 },
            },
              h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 } },
                h('strong', null, `#${item.targetRecordId}`),
                h('span', {
                  style: {
                    fontSize: 11,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: propStateMeta.bg,
                    color: propStateMeta.color,
                    border: `1px solid ${propStateMeta.border}`,
                    fontWeight: 700,
                  },
                }, propStateMeta.label),
              ),
              h('div', { style: { fontSize: 13, color: '#1e293b' } }, String(item.recommendation || '')),
              cfg.showEvidence !== false && Array.isArray(item.evidence) && item.evidence.length
                ? h('div', { style: { fontSize: 11, color: '#64748b' } }, `Nguồn bằng chứng: ${item.evidence.map((e) => e.kind).join(', ')}`)
                : null,
              isProposed && canDecideProposals ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 } },
                h('button', {
                  type: 'button',
                  'data-testid': `dxos-proposal-approve-${item.id}`,
                  disabled: isBusy,
                  onClick: () => handleDecideProposal(item, 'approve'),
                  style: { padding: '5px 12px', borderRadius: 8, border: '1px solid #1677ff', background: '#1677ff', color: '#ffffff', fontSize: 11, fontWeight: 600, cursor: isBusy ? 'wait' : 'pointer' },
                }, 'Phê duyệt'),
                h('button', {
                  type: 'button',
                  'data-testid': `dxos-proposal-review-${item.id}`,
                  disabled: isBusy,
                  onClick: () => handleDecideProposal(item, 'review'),
                  style: { padding: '5px 12px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#ffffff', color: '#0f172a', fontSize: 11, fontWeight: 600, cursor: isBusy ? 'wait' : 'pointer' },
                }, 'Đã xem'),
                h('button', {
                  type: 'button',
                  'data-testid': `dxos-proposal-reject-toggle-${item.id}`,
                  disabled: isBusy,
                  onClick: () => {
                    setRejectingId(isRejectOpen ? null : item.id);
                    setRejectNote('');
                    setActionFeedback(null);
                  },
                  style: { padding: '5px 12px', borderRadius: 8, border: '1px solid #fca5a5', background: '#ffffff', color: '#dc2626', fontSize: 11, fontWeight: 600, cursor: isBusy ? 'wait' : 'pointer' },
                }, 'Từ chối'),
              ) : null,
              isProposed && canDecideProposals && isRejectOpen ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', paddingTop: 4 } },
                h('input', {
                  type: 'text',
                  'data-testid': `dxos-proposal-reject-note-${item.id}`,
                  value: rejectNote,
                  onChange: (e) => setRejectNote(e.target.value),
                  placeholder: 'Lý do từ chối (>= 3 ký tự)...',
                  style: { flex: '1 1 180px', minWidth: 0, padding: '4px 8px', borderRadius: 6, border: '1px solid #fca5a5', fontSize: 12 },
                }),
                h('button', {
                  type: 'button',
                  'data-testid': `dxos-proposal-reject-confirm-${item.id}`,
                  disabled: isBusy,
                  onClick: () => handleDecideProposal(item, 'reject'),
                  style: { padding: '4px 10px', borderRadius: 6, border: '1px solid #dc2626', background: '#dc2626', color: '#ffffff', fontSize: 11, fontWeight: 700, cursor: isBusy ? 'wait' : 'pointer' },
                }, 'Xác nhận từ chối'),
              ) : null,
            );
          }),
        ),
    );
  }

  function resolveWorkflowTaskActions(task) {
    const formsObj = task?.node?.config?.forms && typeof task.node.config.forms === 'object' ? task.node.config.forms : null;
    const entries = formsObj ? Object.entries(formsObj).filter(([, cfg]) => cfg && typeof cfg === 'object') : [];
    const [formKey, formCfg] = entries[0] || [task?.node?.key || 'review', null];
    const rawActions = Array.isArray(formCfg?.actions) && formCfg.actions.length ? formCfg.actions : null;
    const actions = rawActions
      ? rawActions.map((act, idx) => ({
          key: String(act?.key || `action_${idx}`),
          title: String(act?.title || act?.key || 'Xử lý'),
          values: act?.values && typeof act.values === 'object' ? { ...act.values } : {},
        }))
      : [
          { key: 'approve', title: 'Phê duyệt', values: { decision: 'approved' } },
          { key: 'reject', title: 'Từ chối', values: { decision: 'rejected' } },
        ];
    return { formKey, actions };
  }

  function DxosWorkflowTasksView({ model, liveConfig }) {
    const api = useApi();
    const accessCtx = useDxosAccessContext(client, React, api, app);
    const canOpenAllWorkspace = isPathAccessible('/admin/lattice-workspace', accessCtx);
    const canSubmitTasks = accessCtx.role !== 'ldx_auditor';
    const cfg = useBlockConfig(React, model, {
      title: 'Hộp việc Quy trình Poka-yoke [P]',
      statusFilter: 'pending',
      pageSize: 6,
    }, liveConfig, api);
    const [state, setState] = React.useState({ loading: true, items: [], error: '' });
    const [submittingTaskId, setSubmittingTaskId] = React.useState(null);
    const [taskNotes, setTaskNotes] = React.useState({});
    const [taskFeedback, setTaskFeedback] = React.useState(null);

    const loadTasks = React.useCallback(async (isActive = () => true) => {
      try {
        const res = await fetchWorkflowTasks(api, { statusFilter: cfg.statusFilter, pageSize: cfg.pageSize });
        if (isActive()) setState({ loading: false, items: res.items, error: '' });
      } catch {
        if (isActive()) setState({ loading: false, items: [], error: 'Không tải được công việc được giao.' });
      }
    }, [api, cfg.statusFilter, cfg.pageSize]);

    React.useEffect(() => {
      let active = true;
      loadTasks(() => active);
      return () => { active = false; };
    }, [loadTasks]);
    useSurfaceDataReload(React, loadTasks);

    const handleSubmitTask = async (task, formKey, action) => {
      if (!api?.request || !task?.id || submittingTaskId != null || !canSubmitTasks) return;
      setSubmittingTaskId(task.id);
      setTaskFeedback(null);
      try {
        const noteText = String(taskNotes[task.id] || '').trim();
        const values = { ...(action.values || {}), ...(noteText ? { note: noteText } : {}) };
        await api.request({
          url: 'workflowManualTasks:submit',
          method: 'post',
          params: { filterByTk: task.id },
          data: {
            result: {
              [formKey]: values,
              _: action.key,
            },
          },
        });
        setTaskNotes((prev) => {
          const next = { ...prev };
          delete next[task.id];
          return next;
        });
        setTaskFeedback({ type: 'success', text: `Đã xử lý tác vụ #${task.id}: ${action.title}.` });
        await loadTasks();
      } catch (err) {
        const status = Number(err?.response?.status ?? err?.status);
        const serverMsg = err?.response?.data?.errors?.[0]?.message || err?.response?.data?.message || err?.message;
        const msg = status === 403
          ? (serverMsg || 'Bạn không có quyền xử lý tác vụ quy trình này.')
          : status === 409
            ? (serverMsg || 'Tác vụ này đã được xử lý trước đó.')
            : (serverMsg || 'Không thể gửi kết quả xử lý tác vụ.');
        setTaskFeedback({ type: 'error', text: msg });
      } finally {
        setSubmittingTaskId(null);
      }
    };

    return h('div', { 'data-testid': 'dxos-workflow-tasks-block', style: { background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, fontVariantNumeric: 'tabular-nums' } },
      h('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 } },
        h('strong', { style: { fontSize: 15, fontWeight: 700, color: '#0f172a' } }, stripDevBracketTags(cfg.title || 'Công việc của tôi')),
        canOpenAllWorkspace ? h('button', {
          type: 'button',
          onClick: () => go(app, '/admin/lattice-workspace'),
          style: { border: '1px solid #e2e8f0', borderRadius: 8, background: '#ffffff', color: '#0f172a', padding: '4px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' },
        }, 'Mở tất cả') : null,
      ),
      taskFeedback ? h('div', {
        'data-testid': 'dxos-workflow-tasks-feedback',
        role: taskFeedback.type === 'error' ? 'alert' : 'status',
        style: {
          marginBottom: 8,
          padding: '6px 10px',
          borderRadius: 6,
          fontSize: 12,
          background: taskFeedback.type === 'error' ? '#fee2e2' : '#dcfce7',
          color: taskFeedback.type === 'error' ? '#991b1b' : '#166534',
        },
      }, taskFeedback.text) : null,
      state.error ? h('div', { style: { fontSize: 13, color: '#b45309' } }, state.error) : null,
      !state.loading && !state.items.length && !state.error
        ? h('div', { style: { fontSize: 13, color: '#64748b' } }, 'Hiện không có tác vụ cần xử lý.')
        : h('div', { style: { display: 'grid', gap: 8 } },
          state.items.map((task) => {
            const isPending = task.status === 0;
            const isBusy = submittingTaskId === task.id;
            const { formKey, actions } = isPending ? resolveWorkflowTaskActions(task) : { formKey: '', actions: [] };
            return h('div', {
              key: task.id,
              style: { display: 'grid', gap: 6, padding: '8px 10px', borderRadius: 8, border: '1px solid #e2e8f0', background: '#fff' },
            },
              h('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6 } },
                h('div', null,
                  h('div', { style: { fontSize: 13, fontWeight: 600, color: '#0f172a' } }, task.node?.title || `Tác vụ #${task.id}`),
                  h('div', { style: { fontSize: 11, color: '#64748b' } }, task.workflow?.title || 'Workflow native'),
                ),
                h('span', { style: { fontSize: 11, fontWeight: 600, color: isPending ? '#b45309' : '#166534' } }, isPending ? 'Cần xử lý' : 'Đã xử lý'),
              ),
              (isPending && canSubmitTasks) ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' } },
                h('input', {
                  type: 'text',
                  'data-testid': `dxos-workflow-task-note-${task.id}`,
                  value: taskNotes[task.id] || '',
                  onChange: (e) => setTaskNotes((prev) => ({ ...prev, [task.id]: e.target.value })),
                  placeholder: 'Ghi chú xử lý (tùy chọn)...',
                  style: { flex: '1 1 140px', minWidth: 0, padding: '3px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 11 },
                }),
                actions.map((act) => {
                  const isReject = /reject|cancel|deny|tu_choi/i.test(act.key);
                  return h('button', {
                    key: act.key,
                    type: 'button',
                    'data-testid': `dxos-workflow-task-action-${task.id}-${act.key}`,
                    disabled: isBusy,
                    onClick: () => handleSubmitTask(task, formKey, act),
                    style: {
                      padding: '5px 12px',
                      borderRadius: 8,
                      border: `1px solid ${isReject ? '#fca5a5' : '#1677ff'}`,
                      background: isReject ? '#ffffff' : '#1677ff',
                      color: isReject ? '#dc2626' : '#ffffff',
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: isBusy ? 'wait' : 'pointer',
                      whiteSpace: 'nowrap',
                    },
                  }, act.title);
                }),
              ) : null,
            );
          }),
        ),
    );
  }

  function readParaDocIdFromLocation() {
    if (typeof window === 'undefined' || !window.location) return '';
    try {
      const search = String(window.location.search || '');
      if (!search) return '';
      const params = new URLSearchParams(search);
      const raw = params.get('paraDocId');
      return raw ? String(raw).trim() : '';
    } catch {
      return '';
    }
  }

  function DxosParaVaultView({ model, liveConfig }) {
    const api = useApi();
    const accessCtx = useDxosAccessContext(client, React, api, app);
    const cfg = useBlockConfig(React, model, {
      title: 'Kho tri thức P.A.R.A. [H]',
      paraSpace: 'all',
      pageSize: 6,
      enableQuickCreate: true,
      defaultOrganizationId: '',
    }, liveConfig, api);
    const [space, setSpace] = React.useState(cfg.paraSpace || 'all');
    const [search, setSearch] = React.useState('');
    const [page, setPage] = React.useState(1);
    const [state, setState] = React.useState({ loading: true, items: [], total: 0, pluginDisabled: false, error: '' });
    const [orgInfo, setOrgInfo] = React.useState({ loaded: false, organizationId: null, organizations: [] });
    const [selectedOrg, setSelectedOrg] = React.useState(cfg.defaultOrganizationId || '');
    const [creating, setCreating] = React.useState(false);
    const [draftTitle, setDraftTitle] = React.useState('');
    const [draftCode, setDraftCode] = React.useState('');
    const [activeParaDocId, setActiveParaDocId] = React.useState(() => readParaDocIdFromLocation());
    const [selectedDocState, setSelectedDocState] = React.useState({ loading: false, doc: null, error: '' });

    const pageSize = Math.max(1, Math.min(25, Number(cfg.pageSize) || 6));

    const locationSearch = typeof window !== 'undefined' && window.location ? String(window.location.search || '') : '';

    React.useEffect(() => {
      const nextDocId = readParaDocIdFromLocation();
      setActiveParaDocId(nextDocId);
    }, [locationSearch]);

    React.useEffect(() => {
      if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
      const onPopState = () => {
        setActiveParaDocId(readParaDocIdFromLocation());
      };
      window.addEventListener('popstate', onPopState);
      return () => {
        if (typeof window.removeEventListener === 'function') {
          window.removeEventListener('popstate', onPopState);
        }
      };
    }, []);

    const ctxOrg = String(cfg.defaultOrganizationId || cfg.organizationId || app?.apiClient?.auth?.organizationId || '').trim();
    const loadSeqRef = typeof React.useRef === 'function'
      ? React.useRef(0)
      : React.useState({ current: 0 })[0];

    React.useEffect(() => {
      let active = true;
      (async () => {
        const summary = await fetchParaSummary(api);
        if (!active) return;
        let orgs = Array.isArray(summary.organizations) ? summary.organizations.map((o) => String(o || '').trim()).filter(Boolean) : [];
        if (summary.organizationId == null && !orgs.length && api?.request) {
          try {
            const orgRes = await api.request({
              url: 'latticeOrganizations:list',
              method: 'get',
              params: { pageSize: 20, filter: JSON.stringify({ active: true }), sort: ['id'] },
              skipNotify: true,
            });
            const rows = Array.isArray(orgRes?.data?.data) ? orgRes.data.data : [];
            orgs = rows
              .map((r) => String(r?.organizationId || r?.code || r?.id || '').trim())
              .filter(Boolean);
          } catch {
            // Fallback gracefully if organization list is unavailable
          }
          if (!active) return;
        }
        if (ctxOrg && !orgs.includes(ctxOrg)) {
          orgs = [ctxOrg, ...orgs];
        }
        setOrgInfo({ loaded: true, organizationId: summary.organizationId, organizations: orgs });
        if (summary.organizationId == null) {
          const fallback = ctxOrg || orgs[0] || '';
          setSelectedOrg((prev) => (prev && orgs.includes(prev) ? prev : fallback));
        }
      })();
      return () => { active = false; };
    }, [api, ctxOrg]);

    const load = React.useCallback(async () => {
      const seq = ++loadSeqRef.current;
      setState((prev) => ({ ...prev, loading: true, error: '' }));
      try {
        const res = await fetchParaVault(api, { paraSpace: space, search, page, pageSize });
        if (seq !== loadSeqRef.current) return;
        setState({
          loading: false,
          items: res.items,
          total: Number(res.total ?? res.items.length ?? 0),
          pluginDisabled: res.pluginDisabled,
          error: '',
        });
      } catch {
        if (seq !== loadSeqRef.current) return;
        setState({ loading: false, items: [], total: 0, pluginDisabled: false, error: 'Không tải được tài liệu P.A.R.A.' });
      }
    }, [api, space, search, page, pageSize]);

    React.useEffect(() => { setSpace(cfg.paraSpace || 'all'); setPage(1); }, [cfg.paraSpace]);
    React.useEffect(() => { load(); }, [load]);
    useSurfaceDataReload(React, load);

    React.useEffect(() => {
      if (!activeParaDocId) {
        setSelectedDocState({ loading: false, doc: null, error: '' });
        return undefined;
      }
      const matchedInList = state.items.find(
        (d) => d && (String(d.id) === String(activeParaDocId) || (d.code && String(d.code) === String(activeParaDocId))),
      );
      if (matchedInList) {
        setSelectedDocState({ loading: false, doc: matchedInList, error: '' });
        return undefined;
      }
      if (!api?.request) {
        setSelectedDocState({ loading: false, doc: null, error: 'Không tải được chi tiết tài liệu P.A.R.A.' });
        return undefined;
      }
      let active = true;
      setSelectedDocState((prev) => ({ ...prev, loading: true, error: '' }));
      api.request({
        url: 'latticeParaDocuments:get',
        method: 'get',
        params: { filterByTk: activeParaDocId },
        skipNotify: true,
      }).then((res) => {
        if (!active) return;
        const doc = res?.data?.data || res?.data || null;
        if (doc && (doc.id != null || doc.title || doc.code)) {
          setSelectedDocState({ loading: false, doc, error: '' });
        } else {
          setSelectedDocState({ loading: false, doc: null, error: `Không tìm thấy tài liệu P.A.R.A. #${activeParaDocId}.` });
        }
      }).catch(() => {
        if (active) {
          setSelectedDocState({ loading: false, doc: null, error: `Không tải được tài liệu P.A.R.A. #${activeParaDocId}.` });
        }
      });
      return () => { active = false; };
    }, [activeParaDocId, state.items, api]);

    function clearSelectedParaDoc() {
      setActiveParaDocId('');
      setSelectedDocState({ loading: false, doc: null, error: '' });
      if (typeof window !== 'undefined' && window.location) {
        try {
          const url = new URL(window.location.href || `http://localhost${window.location.pathname || '/'}${window.location.search || ''}`);
          if (url.searchParams.has('paraDocId')) {
            url.searchParams.delete('paraDocId');
            const nextSearch = url.searchParams.toString();
            const nextRel = `${url.pathname}${nextSearch ? `?${nextSearch}` : ''}${url.hash || ''}`;
            if (window.history && typeof window.history.replaceState === 'function') {
              window.history.replaceState(null, '', nextRel);
            } else if (app?.router?.navigate) {
              app.router.navigate(nextRel);
            }
          }
        } catch {}
      }
    }

    const isRootAdmin = orgInfo.loaded && orgInfo.organizationId === null;
    const orgChoices = orgInfo.organizations.length ? orgInfo.organizations : (ctxOrg ? [ctxOrg] : []);
    const resolvedRootOrg = String(selectedOrg || ctxOrg || orgChoices[0] || '').trim();

    async function handleQuickCreate(e) {
      e.preventDefault();
      if (!api?.request || !draftTitle.trim() || creating) return;
      if (isRootAdmin && !resolvedRootOrg) {
        setState((prev) => ({ ...prev, error: 'Chưa có tổ chức (organizationId) khả dụng để tạo tài liệu.' }));
        return;
      }
      setCreating(true);
      try {
        const code = (draftCode.trim() || `PARA-${Date.now().toString(36).toUpperCase()}`);
        const data = { code, title: draftTitle.trim(), paraSpace: space === 'all' ? 'projects' : space, status: 'active' };
        if (isRootAdmin) {
          data.organizationId = resolvedRootOrg;
        }
        await api.request({ url: 'latticeParaDocuments:create', method: 'post', data });
        setDraftTitle('');
        setDraftCode('');
        await load();
      } catch (err) {
        const msg = err?.response?.data?.errors?.[0]?.message;
        setState((prev) => ({ ...prev, error: msg ? `Không tạo được tài liệu: ${msg}` : 'Không tạo được tài liệu (kiểm tra quyền / mã trùng).' }));
      } finally {
        setCreating(false);
      }
    }

    if (state.pluginDisabled) {
      return h('div', { 'data-testid': 'dxos-para-vault-disabled', style: { padding: 12, borderRadius: 8, background: '#fff7ed', border: '1px solid #fed7aa', color: '#9a3412', fontSize: 13 } },
        'Plugin @latticedx/plugin-dxos-para hiện đang tắt hoặc chưa sẵn sàng. Bật plugin trong Plugin Manager để dùng Kho tri thức P.A.R.A.');
    }

    const tabs = [['all', 'Tất cả'], ['projects', 'Projects'], ['areas', 'Areas'], ['resources', 'Resources'], ['archives', 'Archives']];
    const totalPages = Math.max(1, Math.ceil((Number(state.total) || 0) / pageSize));
    const selectedDoc = selectedDocState.doc;
    const selectedDocStatus = selectedDoc?.status ? String(selectedDoc.status).trim().toLowerCase() : '';
    const isSelectedDocBlocked = Boolean(
      selectedDoc && (selectedDoc.active === false || (selectedDocStatus && selectedDocStatus !== 'active')),
    );
    const selectedDocBlockedLabel = selectedDoc?.active === false && (!selectedDocStatus || selectedDocStatus === 'active')
      ? 'ngừng kích hoạt'
      : (selectedDocStatus || 'không hoạt động');
    const selectedDocMarkdown = selectedDoc ? (selectedDoc.contentMarkdown ?? selectedDoc.content ?? '') : '';

    return h('div', { 'data-testid': 'dxos-para-vault-block', style: { background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: 16, fontVariantNumeric: 'tabular-nums' } },
      h('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 } },
        h('strong', { style: { fontSize: 15, fontWeight: 700, color: '#0f172a' } }, stripDevBracketTags(cfg.title || 'Kho P.A.R.A.')),
        h('input', {
          type: 'search', value: search, placeholder: 'Tìm tài liệu...',
          onChange: (e) => { setSearch(e.target.value); setPage(1); },
          style: { padding: '5px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, maxWidth: '100%', minWidth: 0, background: '#ffffff', color: '#0f172a' },
        }),
      ),
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 } },
        tabs.map(([key, label]) => h('button', {
          key, type: 'button', onClick: () => { setSpace(key); setPage(1); },
          style: {
            padding: '4px 12px', borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: 'pointer',
            border: space === key ? '1px solid #1677ff' : '1px solid #e2e8f0',
            background: space === key ? '#1677ff' : '#ffffff',
            color: space === key ? '#ffffff' : '#334155',
          },
        }, label)),
      ),
      activeParaDocId ? h('div', {
        'data-testid': 'dxos-para-doc-detail',
        style: {
          marginBottom: 10,
          padding: 12,
          borderRadius: 10,
          border: '1.5px solid #93c5fd',
          background: '#eff6ff',
          display: 'grid',
          gap: 6,
        },
      },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 } },
          h('strong', { style: { fontSize: 13, color: '#0f172a' } },
            selectedDoc && !isSelectedDocBlocked
              ? `${selectedDoc.code ? `${selectedDoc.code} — ` : ''}${selectedDoc.title || `#${activeParaDocId}`}`
              : `Tài liệu P.A.R.A. #${activeParaDocId}`),
          h('button', {
            type: 'button',
            'data-testid': 'dxos-para-doc-detail-close',
            onClick: clearSelectedParaDoc,
            style: {
              padding: '3px 10px',
              borderRadius: 8,
              border: '1px solid #e2e8f0',
              background: '#ffffff',
              color: '#1677ff',
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
            },
          }, 'Đóng'),
        ),
        selectedDocState.loading ? h('div', { style: { fontSize: 12, color: '#475569' } }, 'Đang tải chi tiết tài liệu…') : null,
        selectedDocState.error ? h('div', { style: { fontSize: 12, color: '#b45309' } }, selectedDocState.error) : null,
        isSelectedDocBlocked ? h('div', {
          'data-testid': 'dxos-para-doc-inactive-notice',
          role: 'alert',
          style: { fontSize: 12, color: '#92400e', background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 6, padding: '6px 10px' },
        }, `Tài liệu này đang ở trạng thái "${selectedDocBlockedLabel}" (nháp/lưu trữ) và không được hiển thị trên cổng nghiệp vụ.`) : null,
        !isSelectedDocBlocked && selectedDoc?.paraSpace ? h('div', { style: { fontSize: 11, color: '#1677ff', fontWeight: 700, textTransform: 'uppercase' } }, `Phân vùng: ${selectedDoc.paraSpace}`) : null,
        !isSelectedDocBlocked && selectedDoc?.summary ? h('div', { style: { fontSize: 12, color: '#334155' } }, selectedDoc.summary) : null,
        !isSelectedDocBlocked && selectedDocMarkdown ? h('div', {
          'data-testid': 'dxos-para-doc-body',
          style: { fontSize: 12, color: '#0f172a', lineHeight: 1.55 },
        }, renderSafeMarkdown(React, selectedDocMarkdown)) : null,
      ) : null,
      (cfg.enableQuickCreate !== false
        && !isReadOnlyRole(accessCtx.role)
        && (!accessCtx.hasAuthoritativeAcl
          || accessCtx.permissions?.allowAll === true
          || hasPermissionAction(accessCtx.permissions, 'latticeParaDocuments:create', { role: accessCtx.role })))
        ? h('form', { onSubmit: handleQuickCreate, style: { display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' } },
        isRootAdmin ? h('select', {
          value: resolvedRootOrg,
          onChange: (e) => setSelectedOrg(e.target.value),
          'aria-label': 'Tổ chức',
          style: { padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12, background: '#fff' },
        }, orgChoices.length
          ? orgChoices.map((oid) => h('option', { key: oid, value: oid }, oid))
          : h('option', { value: '' }, '-- Chưa có tổ chức --')) : null,
        h('input', { value: draftCode, placeholder: 'Mã (tùy chọn)', onChange: (e) => setDraftCode(e.target.value), style: { flex: '0 1 120px', minWidth: 0, maxWidth: '100%', padding: '5px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a' } }),
        h('input', { value: draftTitle, placeholder: 'Tiêu đề tài liệu P.A.R.A. mới…', onChange: (e) => setDraftTitle(e.target.value), style: { flex: '1 1 150px', minWidth: 0, maxWidth: '100%', padding: '5px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a' } }),
        h('button', { type: 'submit', disabled: creating || !draftTitle.trim() || (isRootAdmin && !resolvedRootOrg), style: { padding: '5px 14px', borderRadius: 8, border: '1px solid #1677ff', background: '#1677ff', color: '#ffffff', fontSize: 12, fontWeight: 600, cursor: 'pointer' } }, creating ? 'Đang lưu…' : '+ Thêm tài liệu'),
      ) : null,
      state.error ? h('div', { style: { fontSize: 12, color: '#b45309', marginBottom: 6 } }, state.error) : null,
      !state.loading && !state.items.length
        ? h('div', { style: { fontSize: 13, color: '#64748b' } }, 'Chưa có tài liệu nào trong phân vùng này.')
        : h('div', { style: { display: 'grid', gap: 6 } },
          state.items.map((doc) => {
            const isSelected = Boolean(activeParaDocId && (String(doc.id) === String(activeParaDocId) || (doc.code && String(doc.code) === String(activeParaDocId))));
            return h('div', {
              key: doc.id,
              'data-selected': isSelected ? 'true' : undefined,
              onClick: doc.id != null ? () => setActiveParaDocId(String(doc.id)) : undefined,
              style: {
                padding: '8px 10px',
                borderRadius: 8,
                border: isSelected ? '2px solid #1677ff' : '1px solid #e2e8f0',
                background: isSelected ? '#eff6ff' : '#fff',
                cursor: doc.id != null ? 'pointer' : 'default',
              },
            },
              h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 600 } },
                h('span', null, `${doc.code} — ${doc.title}`),
                h('span', { style: { fontSize: 11, color: '#1677ff', textTransform: 'uppercase' } }, doc.paraSpace),
              ),
              doc.summary ? h('div', { style: { fontSize: 12, color: '#64748b', marginTop: 2 } }, doc.summary) : null,
            );
          }),
        ),
      (state.items.length > 0 || page > 1) ? h('div', {
        'data-testid': 'dxos-para-pagination',
        style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 10, paddingTop: 8, borderTop: '1px solid #e2e8f0', fontSize: 12 },
      },
        h('span', { style: { color: '#475569' } }, `Trang ${page} / ${totalPages}`),
        h('div', { style: { display: 'flex', gap: 6 } },
          h('button', {
            type: 'button',
            'data-testid': 'dxos-para-prev-page',
            disabled: page <= 1 || state.loading,
            onClick: () => setPage((p) => Math.max(1, p - 1)),
            style: {
              padding: '3px 10px',
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              background: page <= 1 ? '#f1f5f9' : '#ffffff',
              color: page <= 1 ? '#94a3b8' : '#0f172a',
              fontSize: 12,
              cursor: page <= 1 ? 'not-allowed' : 'pointer',
            },
          }, 'Trước'),
          h('button', {
            type: 'button',
            'data-testid': 'dxos-para-next-page',
            disabled: page >= totalPages || state.loading,
            onClick: () => setPage((p) => Math.min(totalPages, p + 1)),
            style: {
              padding: '3px 10px',
              borderRadius: 6,
              border: '1px solid #cbd5e1',
              background: page >= totalPages ? '#f1f5f9' : '#ffffff',
              color: page >= totalPages ? '#94a3b8' : '#0f172a',
              fontSize: 12,
              cursor: page >= totalPages ? 'not-allowed' : 'pointer',
            },
          }, 'Sau'),
        ),
      ) : null,
    );
  }

  function DxosRecordWorkbenchView({ model, liveConfig }) {
    const api = useApi();
    const accessCtx = useDxosAccessContext(client, React, api, app);
    const cfg = useBlockConfig(React, model, {
      title: 'Trao đổi Chatter, Chứng từ & Xuất báo cáo',
      collection: 'latticeRequests',
      recordId: '',
      showExport: true,
      showVoucherActions: true,
      showChatter: true,
    }, liveConfig, api);

    const safeCfgCollection = SAFE_COLLECTION_RE.test(String(cfg.collection || ''))
      ? String(cfg.collection)
      : 'latticeRequests';
    const [selectedCollection, setSelectedCollection] = React.useState(safeCfgCollection);
    const [recordIdInput, setRecordIdInput] = React.useState(String(cfg.recordId ?? '').trim());
    const [collectionsMeta, setCollectionsMeta] = React.useState([]);
    const [recentRecords, setRecentRecords] = React.useState([]);
    const [exportStatus, setExportStatus] = React.useState('');
    const [exportBusy, setExportBusy] = React.useState(false);
    const [exportMenuOpen, setExportMenuOpen] = React.useState(false);

    React.useEffect(() => {
      if (!exportMenuOpen || typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
        return undefined;
      }
      const onKeyDown = (e) => {
        if (e?.key === 'Escape') setExportMenuOpen(false);
      };
      const onMouseDown = (e) => {
        const inside = typeof e?.target?.closest === 'function' && e.target.closest('[data-dxos-export-menu-root="true"]');
        if (!inside) setExportMenuOpen(false);
      };
      document.addEventListener('keydown', onKeyDown);
      document.addEventListener('mousedown', onMouseDown);
      return () => {
        if (typeof document.removeEventListener === 'function') {
          document.removeEventListener('keydown', onKeyDown);
          document.removeEventListener('mousedown', onMouseDown);
        }
      };
    }, [exportMenuOpen]);

    React.useEffect(() => {
      let cancelled = false;
      if (!api?.request) return undefined;
      fetchCollectionsMeta(api)
        .then((cols) => {
          if (!cancelled && Array.isArray(cols)) {
            setCollectionsMeta(cols);
          }
        })
        .catch(() => {});
      return () => { cancelled = true; };
    }, [api]);

    React.useEffect(() => {
      setSelectedCollection(safeCfgCollection);
    }, [safeCfgCollection]);

    React.useEffect(() => {
      setRecordIdInput(String(cfg.recordId ?? '').trim());
    }, [cfg.recordId]);

    const activeCollection = SAFE_COLLECTION_RE.test(String(selectedCollection || ''))
      ? String(selectedCollection)
      : 'latticeRequests';
    const activeRecordId = Number(recordIdInput) > 0 ? Math.floor(Number(recordIdInput)) : 0;

    const collectionOptions = React.useMemo(() => {
      const map = new Map(WORKBENCH_COLLECTION_ENUM.map((d) => [d.value, d]));
      for (const col of collectionsMeta) {
        if (!col?.name) continue;
        if (!map.has(col.name)) {
          map.set(col.name, {
            value: col.name,
            label: (/^latticeCustom[A-Z]/.test(col.name) && col.title && col.title !== col.name)
              ? `${col.title} (${col.name})`
              : formatCollectionDisplayName(col.name, col.title),
          });
        }
      }
      const allOptions = [...map.values()];
      if (!accessCtx.hasAuthoritativeAcl) {
        if (activeCollection && !map.has(activeCollection)) {
          allOptions.push({ value: activeCollection, label: formatCollectionDisplayName(activeCollection) });
        }
        return allOptions;
      }
      const permitted = allOptions.filter((opt) => (
        hasPermissionAction(accessCtx.permissions, `${opt.value}:view`, { role: accessCtx.role })
      ));
      if (activeCollection && !map.has(activeCollection) && hasPermissionAction(accessCtx.permissions, `${activeCollection}:view`, { role: accessCtx.role })) {
        permitted.push({ value: activeCollection, label: formatCollectionDisplayName(activeCollection) });
      }
      return permitted;
    }, [collectionsMeta, activeCollection, accessCtx.hasAuthoritativeAcl, accessCtx.permissions, accessCtx.role]);

    const activeCollectionMeta = React.useMemo(
      () => collectionsMeta.find((c) => c && c.name === activeCollection) || null,
      [collectionsMeta, activeCollection],
    );
    const canViewActive = !accessCtx.hasAuthoritativeAcl
      || hasPermissionAction(accessCtx.permissions, `${activeCollection}:view`, { role: accessCtx.role });
    const effectiveShowExport = cfg.showExport !== false
      && canViewActive
      && canExportCollection(activeCollection, accessCtx);
    const effectiveShowVoucherActions = cfg.showVoucherActions !== false
      && canViewActive
      && canMutateVoucherCollection(activeCollection, activeCollectionMeta, accessCtx);
    const effectiveShowChatter = cfg.showChatter !== false
      && canViewActive
      && isChatterSupportedCollection(activeCollection);

    React.useEffect(() => {
      if (accessCtx.hasAuthoritativeAcl && !canViewActive && collectionOptions.length > 0) {
        const nextCol = collectionOptions[0]?.value;
        if (nextCol && nextCol !== selectedCollection) {
          setSelectedCollection(nextCol);
        }
      }
    }, [accessCtx.hasAuthoritativeAcl, canViewActive, collectionOptions, selectedCollection]);

    const loadRecentRecords = React.useCallback(async (isCancelled = () => false) => {
      if (!api?.request || !SAFE_COLLECTION_RE.test(activeCollection) || !canViewActive) {
        if (!isCancelled()) setRecentRecords([]);
        return;
      }
      try {
        const res = await api.request({
          url: `${activeCollection}:list`,
          method: 'get',
          params: { pageSize: 20, sort: ['-id'] },
          skipNotify: true,
        });
        if (isCancelled()) return;
        const rows = Array.isArray(res?.data?.data) ? res.data.data : [];
        setRecentRecords(rows);
      } catch {
        if (!isCancelled()) setRecentRecords([]);
      }
    }, [api, activeCollection, canViewActive]);

    React.useEffect(() => {
      let cancelled = false;
      loadRecentRecords(() => cancelled);
      return () => { cancelled = true; };
    }, [loadRecentRecords]);
    useSurfaceDataReload(React, loadRecentRecords);

    const handleWorkbenchExport = async (format) => {
      if (!api?.request || exportBusy || !SAFE_COLLECTION_RE.test(activeCollection) || !effectiveShowExport) return;
      setExportBusy(true);
      try {
        setExportStatus(`Đang xuất ${format.toUpperCase()}…`);
        const { meta, download } = await requestAndDownloadExport(api, {
          collection: activeCollection,
          format,
          filter: activeRecordId > 0 ? { id: activeRecordId } : null,
        });
        const dlNote = download?.downloaded ? ' · Đã tải xuống' : '';
        setExportStatus(`Đã xuất ${meta.filename || format.toUpperCase()} (${meta.rowCount ?? 0} dòng)${dlNote}.`);
      } catch (err) {
        setExportStatus(err?.response?.data?.errors?.[0]?.message || 'Không xuất được báo cáo.');
      } finally {
        setExportBusy(false);
      }
    };

    const showControls = effectiveShowVoucherActions || effectiveShowChatter;
    const activeRecord = recentRecords.find((r) => Number(r?.id) === activeRecordId) || null;

    return h('section', {
      'data-testid': 'dxos-record-workbench-block',
      style: {
        padding: 16,
        borderRadius: 10,
        border: '1px solid #e2e8f0',
        background: '#ffffff',
        display: 'grid',
        gap: 12,
        color: '#0f172a',
        minWidth: 0,
        maxWidth: '100%',
        fontVariantNumeric: 'tabular-nums',
      },
    },
      h('div', { style: { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 } },
        h('strong', { style: { fontSize: 15, fontWeight: 700, color: '#0f172a', minWidth: 0, wordBreak: 'break-word' } }, stripDevBracketTags(cfg.title || 'Trao đổi Chatter, Chứng từ & Xuất báo cáo')),
        effectiveShowExport ? h('div', {
          'data-testid': 'dxos-workbench-export-bar',
          'data-dxos-export-menu-root': 'true',
          style: { position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6 },
        },
          h('button', {
            type: 'button',
            'data-testid': 'dxos-workbench-export-menu-btn',
            'aria-haspopup': 'menu',
            'aria-expanded': exportMenuOpen,
            'aria-label': 'Xuất báo cáo (CSV, XLSX, PDF)',
            title: 'Xuất báo cáo (CSV, XLSX, PDF)',
            disabled: exportBusy,
            onClick: () => setExportMenuOpen((open) => !open),
            style: {
              padding: '5px 10px',
              borderRadius: 8,
              border: '1px solid #e2e8f0',
              background: '#ffffff',
              color: '#0f172a',
              fontSize: 12,
              fontWeight: 600,
              cursor: exportBusy ? 'wait' : 'pointer',
              whiteSpace: 'nowrap',
            },
          }, exportBusy ? 'Đang xuất…' : 'Xuất báo cáo ▾'),
          exportMenuOpen ? h('div', {
            role: 'menu',
            'data-testid': 'dxos-workbench-export-menu',
            style: {
              position: 'absolute',
              right: 0,
              top: 'calc(100% + 4px)',
              zIndex: 20,
              minWidth: 136,
              padding: 4,
              borderRadius: 8,
              border: '1px solid #e2e8f0',
              background: '#ffffff',
              boxShadow: '0 8px 20px rgba(15, 23, 42, 0.08)',
              display: 'grid',
              gap: 2,
            },
          },
            ['csv', 'xlsx', 'pdf'].map((fmt) => h('button', {
              key: fmt,
              type: 'button',
              role: 'menuitem',
              'data-testid': `dxos-workbench-export-${fmt}`,
              disabled: exportBusy,
              onClick: () => {
                setExportMenuOpen(false);
                return handleWorkbenchExport(fmt);
              },
              style: {
                padding: '6px 10px',
                borderRadius: 6,
                border: 'none',
                background: 'transparent',
                color: '#0f172a',
                fontSize: 12,
                fontWeight: 600,
                cursor: exportBusy ? 'wait' : 'pointer',
                textAlign: 'left',
                whiteSpace: 'nowrap',
              },
            }, `Xuất ${fmt.toUpperCase()}`)),
          ) : null,
        ) : null,
      ),
      exportStatus ? h('div', { style: { fontSize: 11, color: '#1677ff' } }, exportStatus) : null,
      showControls ? h('div', {
        'data-testid': 'dxos-workbench-controls',
        style: {
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
          alignItems: 'center',
        },
      },
        h('select', {
          'aria-label': 'Lọc phân hệ nghiệp vụ',
          value: activeCollection,
          onChange: (e) => { setSelectedCollection(e.target.value); setRecordIdInput(''); },
          style: { flex: '1 1 150px', minWidth: 135, maxWidth: '100%', padding: '6px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a' },
        }, collectionOptions.map((opt) => h('option', { key: opt.value, value: opt.value }, opt.label))),
        recentRecords.length ? h('select', {
          'aria-label': 'Chọn bản ghi',
          value: recordIdInput,
          onChange: (e) => setRecordIdInput(e.target.value),
          style: { flex: '1 1 170px', minWidth: 140, maxWidth: '100%', padding: '6px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a', fontVariantNumeric: 'tabular-nums' },
        },
          h('option', { value: '' }, '-- Chọn bản ghi gần đây --'),
          recentRecords.map((rec) => h('option', { key: rec.id, value: String(rec.id) }, `${rec.code || rec.lotCode || `#${rec.id}`} — ${rec.name || rec.title || rec.subject || rec.equipmentName || ''}`)),
        ) : null,
        h('input', {
          type: 'text',
          'aria-label': 'ID bản ghi',
          value: recordIdInput,
          onChange: (e) => setRecordIdInput(e.target.value),
          placeholder: 'Nhập ID bản ghi…',
          style: { flex: '1 1 135px', minWidth: 120, maxWidth: '100%', boxSizing: 'border-box', padding: '6px 10px', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, background: '#ffffff', color: '#0f172a', fontVariantNumeric: 'tabular-nums' },
        }),
        h('button', {
          type: 'button',
          'data-testid': 'dxos-workbench-refresh-btn',
          'aria-label': 'Làm mới',
          title: 'Làm mới',
          onClick: () => loadRecentRecords(),
          style: {
            flex: '0 0 auto',
            width: 30,
            height: 30,
            padding: 0,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            alignSelf: 'center',
            borderRadius: 8,
            border: '1px solid #e2e8f0',
            background: '#ffffff',
            color: '#475569',
            fontSize: 14,
            fontWeight: 600,
            cursor: 'pointer',
            lineHeight: 1,
          },
        }, '↻'),
      ) : null,
      (canViewActive && (effectiveShowVoucherActions || cfg.showPkiBadge !== false || cfg.showLineage !== false)) ? h(VoucherLifecycleBar, {
        targetCollection: activeCollection,
        targetRecordId: activeRecordId,
        organizationId: activeRecord?.organizationId || cfg.organizationId || cfg.defaultOrganizationId || '',
        record: activeRecord,
        collectionMeta: activeCollectionMeta,
        accessContext: accessCtx,
        showVoucherActions: effectiveShowVoucherActions,
        showPkiBadge: cfg.showPkiBadge !== false,
        showLineage: cfg.showLineage !== false,
        showPrintVoucher: cfg.showPrintVoucher !== false,
        onUpdated: (updated) => {
          if (updated?.id && Number(updated.id) !== activeRecordId) {
            setRecordIdInput(String(updated.id));
          }
          loadRecentRecords();
        },
      }) : null,
      effectiveShowChatter ? h(RecordChatterView, {
        targetCollection: activeCollection,
        targetRecordId: activeRecordId,
        showExport: false,
        canPost: !isReadOnlyRole(accessCtx.role),
        accessContext: accessCtx,
      }) : null,
    );
  }

  const withLiveSurfaceSync = (BaseView, defaults = {}) => {
    if (typeof BaseView !== 'function') return BaseView;
    return function DxosLiveSyncView({ model, liveConfig, ...rest }) {
      const api = useApi();
      const syncedCfg = useBlockConfig(React, model, defaults, liveConfig, api);
      const [refreshSeq, setRefreshSeq] = React.useState(0);
      const onReload = typeof React.useCallback === 'function'
        ? React.useCallback(() => setRefreshSeq((s) => s + 1), [])
        : (() => setRefreshSeq((s) => s + 1));
      useSurfaceDataReload(React, onReload);
      return h(BaseView, {
        ...rest,
        key: refreshSeq,
        model,
        liveConfig: { ...(liveConfig || {}), ...(syncedCfg || {}) },
      });
    };
  };

  return {
    DxosPortalHeroView,
    DxosKpiMetricView,
    DxosContextTelemetryView,
    DxosAiProposalView,
    DxosWorkflowTasksView,
    DxosParaVaultView,
    DxosCreativeStudioView: createCreativeStudioView(client, React, antd, app, { subscribeModelConfig }),
    DxosRecordWorkbenchView,
    DxosWebGisView: withLiveSurfaceSync(createWebGisBlockView(client, React, antd, app, { subscribeModelConfig })),
    DxosKanbanScheduleView: withLiveSurfaceSync(createKanbanScheduleBlockView(client, React, antd, app, { subscribeModelConfig })),
    DxosWmsOpsView: withLiveSurfaceSync(createWmsOpsBlockView(client, React, antd, app, { subscribeModelConfig })),
    DxosBiChartView: withLiveSurfaceSync(createBiChartBlockView(client, React, antd, app, { subscribeModelConfig })),
  };
}

function registerDxosBlockModels(client, React, antd, clientV2, flowEngine, app) {
  const BaseBlockModel = clientV2?.BlockModel || flowEngine?.getModelClass?.('BlockModel');
  if (!BaseBlockModel || typeof flowEngine?.registerModels !== 'function') return {};

  const h = React.createElement;
  const views = createBlockRenderers(client, React, antd, app);
  const workbenchCollectionEnum = WORKBENCH_COLLECTION_ENUM.map((opt) => ({ ...opt }));
  const kanbanCollectionEnum = KANBAN_COLLECTION_ENUM.map((opt) => ({ ...opt }));
  const biCollectionEnum = BI_COLLECTION_ENUM.map((opt) => ({ ...opt }));
  const collectionsMetaMap = new Map();
  const biGroupByEnum = [];
  const biSecondaryGroupByEnum = [];
  const biMetricFieldEnum = [];

  const syncTargetEnumArray = (targetArr, nextItems) => {
    targetArr.splice(0, targetArr.length, ...nextItems);
  };

  const applyBiFieldReaction = ({ numericOnly = false } = {}) => (field) => {
    try {
      const colName = String(field?.query?.('collection')?.value?.() || 'latticeOrders').trim();
      const metricOp = String(field?.query?.('metricOp')?.value?.() || 'count').trim().toLowerCase();
      const colMeta = collectionsMetaMap.get(colName);
      if (!colMeta) return;
      const opts = extractBiFieldOptions(colMeta, {
        numericOnly: numericOnly && metricOp !== 'count',
      });
      field.dataSource = opts;
      field.componentProps = { ...(field.componentProps || {}), options: opts };
    } catch {
      // ignore reaction errors in minimal host contexts
    }
  };

  const syncBlockModelCollectionEnums = (cols) => {
    if (!Array.isArray(cols)) return;
    for (const targetEnum of [workbenchCollectionEnum, kanbanCollectionEnum, biCollectionEnum]) {
      const seen = new Set(targetEnum.map((o) => o.value));
      for (const col of cols) {
        const name = String(col?.name || '').trim();
        if (!name || ['__proto__', 'constructor', 'prototype'].includes(name) || seen.has(name)) continue;
        seen.add(name);
        targetEnum.push({
          value: name,
          label: col.title && col.title !== name ? `${col.title} (${name})` : name,
        });
      }
    }
    for (const col of cols) {
      const name = String(col?.name || '').trim();
      if (!name || ['__proto__', 'constructor', 'prototype'].includes(name)) continue;
      collectionsMetaMap.set(name, col);
    }
    const seedMeta = collectionsMetaMap.get('latticeOrders') || cols[0];
    if (seedMeta) {
      const allOpts = extractBiFieldOptions(seedMeta, { numericOnly: false });
      const numOpts = extractBiFieldOptions(seedMeta, { numericOnly: true });
      if (!biGroupByEnum.length) syncTargetEnumArray(biGroupByEnum, allOpts);
      if (!biSecondaryGroupByEnum.length) syncTargetEnumArray(biSecondaryGroupByEnum, allOpts);
      if (!biMetricFieldEnum.length) syncTargetEnumArray(biMetricFieldEnum, numOpts.length ? numOpts : allOpts);
    }
  };
  subscribeCollectionsMeta(syncBlockModelCollectionEnums);

  const bootstrapApi = app?.apiClient?.request ? app.apiClient : null;
  if (bootstrapApi && resolveClientAuthToken(bootstrapApi)) {
    Promise.resolve(fetchCollectionsMeta(bootstrapApi))
      .then(syncBlockModelCollectionEnums)
      .catch(() => {});
  }

  class DxosPortalHeroBlockModel extends BaseBlockModel {
    renderComponent() { return h(views.DxosPortalHeroView, { model: this, liveConfig: extractLiveConfig(this) }); }
  }
  class DxosKpiMetricBlockModel extends BaseBlockModel {
    renderComponent() { return h(views.DxosKpiMetricView, { model: this, liveConfig: extractLiveConfig(this) }); }
  }
  class DxosContextTelemetryBlockModel extends BaseBlockModel {
    renderComponent() { return h(views.DxosContextTelemetryView, { model: this, liveConfig: extractLiveConfig(this) }); }
  }
  class DxosAiProposalBlockModel extends BaseBlockModel {
    renderComponent() { return h(views.DxosAiProposalView, { model: this, liveConfig: extractLiveConfig(this) }); }
  }
  class DxosWorkflowTasksBlockModel extends BaseBlockModel {
    renderComponent() { return h(views.DxosWorkflowTasksView, { model: this, liveConfig: extractLiveConfig(this) }); }
  }
  class DxosParaVaultBlockModel extends BaseBlockModel {
    renderComponent() { return h(views.DxosParaVaultView, { model: this, liveConfig: extractLiveConfig(this) }); }
  }
  class DxosCreativeStudioBlockModel extends BaseBlockModel {
    renderComponent() { return h(views.DxosCreativeStudioView, { model: this, liveConfig: extractLiveConfig(this) }); }
  }
  class DxosRecordWorkbenchBlockModel extends BaseBlockModel {
    renderComponent() { return h(views.DxosRecordWorkbenchView, { model: this, liveConfig: extractLiveConfig(this) }); }
  }
  class DxosWebGisBlockModel extends BaseBlockModel {
    renderComponent() { return h(views.DxosWebGisView, { model: this, liveConfig: extractLiveConfig(this) }); }
  }
  class DxosKanbanScheduleBlockModel extends BaseBlockModel {
    renderComponent() { return h(views.DxosKanbanScheduleView, { model: this, liveConfig: extractLiveConfig(this) }); }
  }
  class DxosWmsOpsBlockModel extends BaseBlockModel {
    renderComponent() { return h(views.DxosWmsOpsView, { model: this, liveConfig: extractLiveConfig(this) }); }
  }
  class DxosBiChartBlockModel extends BaseBlockModel {
    renderComponent() { return h(views.DxosBiChartView, { model: this, liveConfig: extractLiveConfig(this) }); }
  }

  const specs = [
    [
      'DxosPortalHeroBlockModel',
      DxosPortalHeroBlockModel,
      'DX-OS Portal Hero & Quick Actions',
      {
        title: 'Không gian Điều hành Doanh nghiệp DX-OS',
        subtitle: 'Nền mở NocoBase 2.2.50 cho H–P–D–I',
        badge: 'DX-OS',
        accentColor: '#1677ff',
        actionsJson: DEFAULT_HERO_ACTIONS,
      },
      {
        title: { type: 'string', title: 'Tiêu đề Hero', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        subtitle: { type: 'string', title: 'Mô tả ngắn', 'x-decorator': 'FormItem', 'x-component': 'Input.TextArea' },
        badge: { type: 'string', title: 'Nhãn Badge', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        accentColor: { type: 'string', title: 'Mã màu nhấn (Hex)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        actionsJson: { type: 'string', title: 'Nút thao tác nhanh (JSON)', 'x-decorator': 'FormItem', 'x-component': 'Input.TextArea' },
      },
    ],
    [
      'DxosKpiMetricBlockModel',
      DxosKpiMetricBlockModel,
      'DX-OS KPI Metric Grid',
      { title: 'Chỉ số vận hành', columns: 4, collection: '', metricsJson: '' },
      {
        title: { type: 'string', title: 'Tiêu đề', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        collection: { type: 'string', title: 'Collection mục tiêu (tùy chọn)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        columns: { type: 'number', title: 'Số cột (1-4)', 'x-decorator': 'FormItem', 'x-component': 'NumberPicker' },
        metricsJson: { type: 'string', title: 'Danh sách thẻ KPI (JSON)', 'x-decorator': 'FormItem', 'x-component': 'Input.TextArea' },
      },
    ],
    [
      'DxosContextTelemetryBlockModel',
      DxosContextTelemetryBlockModel,
      'DX-OS NGSI-LD Context & Telemetry',
      { title: 'Ngữ cảnh NGSI-LD & Cảm biến', assetEntityId: '', warningThreshold: '80', showSyncStatus: true },
      {
        title: { type: 'string', title: 'Tiêu đề', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        assetEntityId: { type: 'string', title: 'Asset Code hoặc URN (để trống = tự chọn)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        warningThreshold: { type: 'string', title: 'Ngưỡng cảnh báo số', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        showSyncStatus: { type: 'boolean', title: 'Hiển thị trạng thái đồng bộ Outbox', 'x-decorator': 'FormItem', 'x-component': 'Switch' },
      },
    ],
    [
      'DxosAiProposalBlockModel',
      DxosAiProposalBlockModel,
      'DX-OS AI Proposal & Evidence',
      { title: 'Đề xuất AI & Bằng chứng', targetCollection: 'latticeIncidentCases', state: 'all', pageSize: 5, showEvidence: true },
      {
        title: { type: 'string', title: 'Tiêu đề', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        targetCollection: {
          type: 'string', title: 'Collection nghiệp vụ', 'x-decorator': 'FormItem', 'x-component': 'Select',
          enum: [
            { label: 'Sự cố IoT', value: 'latticeIncidentCases' },
            { label: 'Tài sản & Thiết bị', value: 'latticeAssets' },
            { label: 'Yêu cầu mua sắm', value: 'latticeRequests' },
            { label: 'Đơn Logistics', value: 'latticeOrders' },
            { label: 'Dịch vụ nội bộ', value: 'latticeServiceTickets' },
          ],
        },
        state: {
          type: 'string', title: 'Trạng thái đề xuất', 'x-decorator': 'FormItem', 'x-component': 'Select',
          enum: [{ label: 'Tất cả', value: 'all' }, { label: 'Chờ duyệt', value: 'proposed' }, { label: 'Đã xem xét', value: 'reviewed' }],
        },
        pageSize: { type: 'number', title: 'Số dòng tối đa', 'x-decorator': 'FormItem', 'x-component': 'NumberPicker' },
        showEvidence: { type: 'boolean', title: 'Hiển thị nguồn bằng chứng', 'x-decorator': 'FormItem', 'x-component': 'Switch' },
      },
    ],
    [
      'DxosWorkflowTasksBlockModel',
      DxosWorkflowTasksBlockModel,
      'DX-OS Workflow & My Tasks',
      { title: 'Hộp việc Quy trình Poka-yoke', statusFilter: 'pending', pageSize: 6 },
      {
        title: { type: 'string', title: 'Tiêu đề', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        statusFilter: {
          type: 'string', title: 'Lọc trạng thái', 'x-decorator': 'FormItem', 'x-component': 'Select',
          enum: [{ label: 'Cần xử lý', value: 'pending' }, { label: 'Đã xử lý', value: 'resolved' }, { label: 'Tất cả', value: 'all' }],
        },
        pageSize: { type: 'number', title: 'Số lượng tối đa', 'x-decorator': 'FormItem', 'x-component': 'NumberPicker' },
      },
    ],
    [
      'DxosParaVaultBlockModel',
      DxosParaVaultBlockModel,
      'DX-OS P.A.R.A. Knowledge Vault',
      { title: 'Kho tri thức P.A.R.A.', paraSpace: 'all', pageSize: 6, enableQuickCreate: true, defaultOrganizationId: '' },
      {
        title: { type: 'string', title: 'Tiêu đề', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        paraSpace: {
          type: 'string', title: 'Phân vùng mặc định', 'x-decorator': 'FormItem', 'x-component': 'Select',
          enum: [
            { label: 'Tất cả', value: 'all' },
            { label: 'Projects (Dự án)', value: 'projects' },
            { label: 'Areas (Lĩnh vực)', value: 'areas' },
            { label: 'Resources (Tài nguyên)', value: 'resources' },
            { label: 'Archives (Lưu trữ)', value: 'archives' },
          ],
        },
        pageSize: { type: 'number', title: 'Số tài liệu hiển thị', 'x-decorator': 'FormItem', 'x-component': 'NumberPicker' },
        enableQuickCreate: { type: 'boolean', title: 'Cho phép tạo nhanh trên block', 'x-decorator': 'FormItem', 'x-component': 'Switch' },
        defaultOrganizationId: { type: 'string', title: 'Mã tổ chức mặc định (Admin)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
      },
    ],
    [
      'DxosCreativeStudioBlockModel',
      DxosCreativeStudioBlockModel,
      'DX-OS Creative Studio Micro-App',
      { title: 'Buồng Điều hành Thông minh', blueprintJson: DEFAULT_CREATIVE_BLUEPRINT },
      {
        title: { type: 'string', title: 'Tiêu đề Block', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        blueprintJson: { type: 'string', title: 'Cấu hình DSL Sáng tạo (JSON)', 'x-decorator': 'FormItem', 'x-component': 'Input.TextArea' },
      },
    ],
    [
      'DxosRecordWorkbenchBlockModel',
      DxosRecordWorkbenchBlockModel,
      'DX-OS Chatter, Chứng từ & Xuất báo cáo',
      {
        title: 'Trao đổi Chatter, Chứng từ & Xuất báo cáo',
        collection: 'latticeRequests',
        recordId: '',
        showExport: true,
        showVoucherActions: true,
        showChatter: true,
      },
      {
        title: { type: 'string', title: 'Tiêu đề Block', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        collection: {
          type: 'string',
          title: 'Collection nghiệp vụ',
          'x-decorator': 'FormItem',
          'x-component': 'Select',
          enum: workbenchCollectionEnum,
        },
        recordId: { type: 'string', title: 'ID bản ghi (tùy chọn)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        showExport: { type: 'boolean', title: 'Hiển thị thanh Xuất báo cáo', 'x-decorator': 'FormItem', 'x-component': 'Switch' },
        showVoucherActions: { type: 'boolean', title: 'Hiển thị nút Vòng đời chứng từ', 'x-decorator': 'FormItem', 'x-component': 'Switch' },
        showChatter: { type: 'boolean', title: 'Hiển thị Nhật ký Chatter', 'x-decorator': 'FormItem', 'x-component': 'Switch' },
        showPkiBadge: { type: 'boolean', title: 'Hiển thị huy hiệu Ed25519 PKI', 'x-decorator': 'FormItem', 'x-component': 'Switch', 'x-component-props': { defaultChecked: true } },
        showLineage: { type: 'boolean', title: 'Hiển thị Phả hệ dữ liệu (Lineage)', 'x-decorator': 'FormItem', 'x-component': 'Switch', 'x-component-props': { defaultChecked: true } },
        showPrintVoucher: { type: 'boolean', title: 'Hiển thị nút In chứng từ', 'x-decorator': 'FormItem', 'x-component': 'Switch', 'x-component-props': { defaultChecked: true } },
      },
    ],
    [
      'DxosWebGisBlockModel',
      DxosWebGisBlockModel,
      'DX-OS Bản đồ Giám sát WebGIS [D]',
      {
        title: 'Bản đồ Giám sát Chuỗi lạnh WebGIS',
        defaultOrganizationId: '',
        centerLat: 15.8,
        centerLng: 106.5,
        tileUrlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        offlineOnly: false,
        showTwinOverlay: true,
        collection: '',
        latField: '',
        lngField: '',
        labelField: '',
        statusField: '',
      },
      {
        title: { type: 'string', title: 'Tiêu đề Bản đồ', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        collection: { type: 'string', title: 'Collection dữ liệu bản đồ (tùy chọn)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        latField: { type: 'string', title: 'Trường vĩ độ lat (tùy chọn)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        lngField: { type: 'string', title: 'Trường kinh độ lng (tùy chọn)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        labelField: { type: 'string', title: 'Trường tên hiển thị (tùy chọn)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        statusField: { type: 'string', title: 'Trường trạng thái (tùy chọn)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        defaultOrganizationId: { type: 'string', title: 'Mã tổ chức mặc định (Admin)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        centerLat: { type: 'number', title: 'Vĩ độ tâm bản đồ', 'x-decorator': 'FormItem', 'x-component': 'NumberPicker' },
        centerLng: { type: 'number', title: 'Kinh độ tâm bản đồ', 'x-decorator': 'FormItem', 'x-component': 'NumberPicker' },
        tileUrlTemplate: { type: 'string', title: 'URL Tile nền bản đồ (OSM / Self-hosted)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        offlineOnly: { type: 'boolean', title: 'Chỉ chạy nền Offline (không tải tile)', 'x-decorator': 'FormItem', 'x-component': 'Switch' },
        showTwinOverlay: { type: 'boolean', title: 'Hiển thị lớp trạng thái Digital Twin', 'x-decorator': 'FormItem', 'x-component': 'Switch' },
      },
    ],
    [
      'DxosKanbanScheduleBlockModel',
      DxosKanbanScheduleBlockModel,
      'DX-OS Bảng Kanban & Lịch [H]',
      {
        title: 'Bảng Kanban & Lịch vận hành',
        collection: 'latticeOrders',
        viewMode: 'kanban',
        pageSize: 40,
        statusField: '',
        dateField: '',
        titleField: '',
      },
      {
        title: { type: 'string', title: 'Tiêu đề Block', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        collection: {
          type: 'string',
          title: 'Collection nghiệp vụ',
          'x-decorator': 'FormItem',
          'x-component': 'Select',
          enum: kanbanCollectionEnum,
        },
        viewMode: {
          type: 'string',
          title: 'Chế độ hiển thị mặc định',
          'x-decorator': 'FormItem',
          'x-component': 'Select',
          enum: [
            { label: 'Bảng Kanban theo giai đoạn', value: 'kanban' },
            { label: 'Lịch biểu theo tuần (Schedule)', value: 'schedule' },
          ],
        },
        pageSize: { type: 'number', title: 'Số bản ghi tối đa', 'x-decorator': 'FormItem', 'x-component': 'NumberPicker' },
        statusField: { type: 'string', title: 'Trường trạng thái Kanban (tùy chọn)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        dateField: { type: 'string', title: 'Trường ngày hiển thị lịch (tùy chọn)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        titleField: { type: 'string', title: 'Trường tiêu đề thẻ (tùy chọn)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
      },
    ],
    [
      'DxosWmsOpsBlockModel',
      DxosWmsOpsBlockModel,
      'DX-OS Vận hành Kho FEFO & Bulk Import [W]',
      {
        title: 'Vận hành Kho FEFO & Nhập lô hàng loạt',
        defaultOrganizationId: '',
        defaultTab: 'fefo',
        defaultImportCollection: 'latticeStockLots',
        showBulkImport: true,
      },
      {
        title: { type: 'string', title: 'Tiêu đề Block', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        defaultOrganizationId: { type: 'string', title: 'Mã tổ chức mặc định (Admin)', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        defaultTab: {
          type: 'string',
          title: 'Thẻ mặc định',
          'x-decorator': 'FormItem',
          'x-component': 'Select',
          enum: [
            { label: 'Xuất kho FEFO & MKT', value: 'fefo' },
            { label: 'Nhập lô hàng loạt (2-Phase Wizard)', value: 'import' },
          ],
        },
        defaultImportCollection: {
          type: 'string',
          title: 'Collection nhập lô mặc định',
          'x-decorator': 'FormItem',
          'x-component': 'Select',
          enum: [
            { label: 'Lô kho lạnh', value: 'latticeStockLots' },
            { label: 'Tài sản & Thiết bị', value: 'latticeAssets' },
            { label: 'Đơn Logistics', value: 'latticeOrders' },
            { label: 'Yêu cầu mua sắm', value: 'latticeRequests' },
          ],
        },
        showBulkImport: { type: 'boolean', title: 'Hiển thị Wizard Nhập lô 2 pha', 'x-decorator': 'FormItem', 'x-component': 'Switch' },
      },
    ],
    [
      'DxosBiChartBlockModel',
      DxosBiChartBlockModel,
      'DX-OS Biểu đồ & Phân tích BI [D]',
      {
        title: 'Phân tích & Biểu đồ BI',
        collection: 'latticeOrders',
        chartType: 'bar',
        groupBy: 'status',
        secondaryGroupBy: '',
        metricOp: 'count',
        metricField: '',
        limit: 20,
        filterJson: '',
      },
      {
        title: { type: 'string', title: 'Tiêu đề Biểu đồ', 'x-decorator': 'FormItem', 'x-component': 'Input' },
        collection: {
          type: 'string',
          title: 'Collection dữ liệu',
          'x-decorator': 'FormItem',
          'x-component': 'Select',
          enum: biCollectionEnum,
        },
        chartType: {
          type: 'string',
          title: 'Loại biểu đồ',
          'x-decorator': 'FormItem',
          'x-component': 'Select',
          enum: [
            { label: 'Cột (Bar)', value: 'bar' },
            { label: 'Đường (Line)', value: 'line' },
            { label: 'Tròn (Pie)', value: 'pie' },
            { label: 'Chỉ số KPI (KPI)', value: 'kpi' },
            { label: 'Bảng chéo (Pivot)', value: 'pivot' },
          ],
        },
        groupBy: {
          type: 'string',
          title: 'Trường nhóm chính',
          'x-decorator': 'FormItem',
          'x-component': 'Select',
          enum: biGroupByEnum,
          'x-reactions': applyBiFieldReaction({ numericOnly: false }),
        },
        secondaryGroupBy: {
          type: 'string',
          title: 'Trường nhóm cột (Pivot)',
          'x-decorator': 'FormItem',
          'x-component': 'Select',
          enum: biSecondaryGroupByEnum,
          'x-reactions': applyBiFieldReaction({ numericOnly: false }),
        },
        metricOp: {
          type: 'string',
          title: 'Phép tổng hợp',
          'x-decorator': 'FormItem',
          'x-component': 'Select',
          enum: [
            { label: 'Đếm số lượng (count)', value: 'count' },
            { label: 'Tổng (sum)', value: 'sum' },
            { label: 'Trung bình (avg)', value: 'avg' },
            { label: 'Nhỏ nhất (min)', value: 'min' },
            { label: 'Lớn nhất (max)', value: 'max' },
          ],
        },
        metricField: {
          type: 'string',
          title: 'Trường tính chỉ số (số)',
          'x-decorator': 'FormItem',
          'x-component': 'Select',
          enum: biMetricFieldEnum,
          'x-reactions': applyBiFieldReaction({ numericOnly: true }),
        },
        limit: {
          type: 'number',
          title: 'Số nhóm tối đa (1-500)',
          'x-decorator': 'FormItem',
          'x-component': 'NumberPicker',
          'x-component-props': { min: 1, max: 500, step: 1, precision: 0, style: { width: '100%' } },
        },
        filterJson: { type: 'string', title: 'Bộ lọc JSON (tùy chọn)', 'x-decorator': 'FormItem', 'x-component': 'Input.TextArea' },
      },
    ],
  ];

  ensureSettingsModalScrollStyle();

  const models = {};
  for (const [modelKey, ModelClass, label, defaultParams, uiSchema] of specs) {
    ModelClass.define({ label });
    ModelClass.registerFlow({
      key: 'dxosBlockSettings',
      title: 'Tùy biến Block DX-OS',
      on: 'beforeRender',
      steps: {
        config: {
          title: 'Cấu hình nội dung',
          defaultParams,
          uiSchema,
          uiMode: {
            type: 'dialog',
            props: {
              getContainer: () => (typeof document !== 'undefined' ? document.body : undefined),
              style: { top: 24 },
              styles: { body: { maxHeight: '78vh', overflowY: 'auto' } },
            },
          },
          handler(ctx, params) {
            ctx.model.setProps(params || {});
            notifyModelListeners(ctx.model);
          },
        },
      },
    });
    models[modelKey] = ModelClass;
  }

  const flowSettings = flowEngine?.flowSettings;
  if (typeof flowSettings?.registerComponents === 'function' && !flowSettings.components?.InputNumber) {
    const fallbackInputNumber = flowSettings.components?.NumberPicker || antd?.InputNumber;
    if (typeof fallbackInputNumber === 'function' || (fallbackInputNumber !== null && typeof fallbackInputNumber === 'object')) {
      flowSettings.registerComponents({ InputNumber: fallbackInputNumber });
    }
  }

  flowEngine.registerModels(models);
  return models;
}

module.exports = {
  registerDxosBlockModels,
  readModelConfig,
  DXOS_MODAL_SCROLL_CSS,
  ensureSettingsModalScrollStyle,
};
