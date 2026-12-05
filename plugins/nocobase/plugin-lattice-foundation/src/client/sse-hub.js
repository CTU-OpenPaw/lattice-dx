/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const SSE_HUB_KEY = '__LATTICEDX_SSE_HUB__';
const SURFACE_UPDATE_EVENT = 'latticedx:surface-update';
const LEGACY_SURFACE_UPDATE_EVENT = 'latticedx:surface-updated';
const DEFAULT_SYNC_TOAST_MESSAGE = 'Đã cập nhật trực tiếp';
const DEFAULT_RECONNECT_BASE_MS = 3_000;
const DEFAULT_RECONNECT_MAX_MS = 60_000;
const DEFAULT_TOAST_THROTTLE_MS = 1_500;

function collectFlowEngines(rootEngine) {
  if (!rootEngine || typeof rootEngine !== 'object') return [];
  const forward = [];
  const seen = new Set();
  let cur = rootEngine;
  for (let i = 0; i < 12 && cur && typeof cur === 'object' && !seen.has(cur); i += 1) {
    seen.add(cur);
    forward.push(cur);
    cur = cur.nextEngine || null;
  }
  const backward = [];
  let prev = rootEngine.previousEngine || null;
  for (let i = 0; i < 12 && prev && typeof prev === 'object' && !seen.has(prev); i += 1) {
    seen.add(prev);
    backward.push(prev);
    prev = prev.previousEngine || null;
  }
  return [...backward.reverse(), ...forward].reverse();
}

function isBlockGridInstance(inst) {
  return Boolean(
    inst && (
      inst?.constructor?.name === 'BlockGridModel'
      || inst?.use === 'BlockGridModel'
      || inst?.subKey === 'grid'
    ),
  );
}

function parseSseChunk(chunk) {
  const normalized = String(chunk || '').replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const frames = [];
  for (const block of blocks) {
    if (!block.trim() || block.startsWith(':')) continue;
    let eventName = 'message';
    const dataLines = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim() || 'message';
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
    }
    if (!dataLines.length) continue;
    let data = {};
    try { data = JSON.parse(dataLines.join('\n')); } catch { data = { raw: dataLines.join('\n') }; }
    frames.push({ event: eventName, data });
  }
  return { frames, rest };
}

function isAbortError(err) {
  if (!err) return false;
  if (err.name === 'AbortError' || err.code === 'ABORT_ERR') return true;
  const msg = String(err.message || '').toLowerCase();
  return msg.includes('aborted') || msg.includes('bodystreambuffer');
}

function normalizeScopes(rawScopes, portalSlug = '') {
  if (Array.isArray(rawScopes) && rawScopes.length) {
    const out = [];
    const seen = new Set();
    for (const item of rawScopes) {
      const s = String(item || '').trim();
      if (s && !seen.has(s)) {
        seen.add(s);
        out.push(s);
      }
    }
    if (out.length) return out;
  }
  const slug = String(portalSlug || '').trim().toLowerCase();
  return slug === 'workspace' ? ['flowModels', 'workspace'] : ['flowModels'];
}

function dispatchDomCustomEvent(host, eventName, detail) {
  if (!host || typeof host.dispatchEvent !== 'function') return;
  try {
    if (typeof host.CustomEvent === 'function') {
      host.dispatchEvent(new host.CustomEvent(eventName, { detail }));
      return;
    }
    if (typeof CustomEvent === 'function') {
      host.dispatchEvent(new CustomEvent(eventName, { detail }));
      return;
    }
    host.dispatchEvent({ type: eventName, detail });
  } catch {
    try {
      host.dispatchEvent({ type: eventName, detail });
    } catch {}
  }
}

function showNonBlockingSyncToast({ antd, app, win, message = DEFAULT_SYNC_TOAST_MESSAGE } = {}) {
  const text = String(message || DEFAULT_SYNC_TOAST_MESSAGE);
  if (typeof antd?.message?.open === 'function') {
    try {
      antd.message.open({ type: 'info', content: text, duration: 2, key: 'ldx-live-sync' });
      return true;
    } catch {}
  }
  if (typeof antd?.message?.info === 'function') {
    try {
      antd.message.info(text, 2);
      return true;
    } catch {}
  }
  if (typeof app?.message?.info === 'function') {
    try {
      app.message.info(text, 2);
      return true;
    } catch {}
  }
  const doc = win?.document || (typeof document !== 'undefined' ? document : null);
  if (doc?.body && typeof doc.createElement === 'function') {
    try {
      const existing = typeof doc.querySelector === 'function' ? doc.querySelector('[data-testid="ldx-live-sync-toast"]') : null;
      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
      const el = doc.createElement('div');
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.setAttribute('data-testid', 'ldx-live-sync-toast');
      el.textContent = text;
      if (el.style) {
        Object.assign(el.style, {
          position: 'fixed',
          bottom: '20px',
          left: '20px',
          zIndex: '1200',
          padding: '8px 14px',
          borderRadius: '8px',
          background: '#0f172a',
          color: '#f8fafc',
          fontSize: '12px',
          fontWeight: '600',
          boxShadow: '0 6px 18px rgba(15, 23, 42, 0.24)',
          pointerEvents: 'none',
        });
      }
      doc.body.appendChild(el);
      const timer = setTimeout(() => {
        try { el.parentNode?.removeChild(el); } catch {}
      }, 3000);
      if (typeof timer?.unref === 'function') timer.unref();
      return true;
    } catch {}
  }
  return false;
}

class ZeroF5SyncCoordinator {
  constructor(options = {}) {
    this.app = options.app || null;
    this.antd = options.antd || null;
    this.win = options.win || (typeof window !== 'undefined' ? window : null);
    this.toastThrottleMs = Number.isFinite(Number(options.toastThrottleMs))
      ? Number(options.toastThrottleMs)
      : DEFAULT_TOAST_THROTTLE_MS;
    this.lastToastAt = 0;
    this.syncCount = 0;
  }

  configure(options = {}) {
    if (options.app) this.app = options.app;
    if (options.antd) this.antd = options.antd;
    if (options.win) this.win = options.win;
    if (Number.isFinite(Number(options.toastThrottleMs))) {
      this.toastThrottleMs = Number(options.toastThrottleMs);
    }
    return this;
  }

  notifyToast(message = DEFAULT_SYNC_TOAST_MESSAGE) {
    const now = Date.now();
    if (this.lastToastAt && (now - this.lastToastAt) < this.toastThrottleMs) {
      return false;
    }
    this.lastToastAt = now;
    return showNonBlockingSyncToast({
      antd: this.antd,
      app: this.app,
      win: this.win,
      message,
    });
  }

  async sync(eventDetail = {}, overrides = {}) {
    const detail = eventDetail && typeof eventDetail === 'object' ? eventDetail : {};
    const app = overrides.app || this.app;
    const antd = overrides.antd || this.antd;
    const win = overrides.win || this.win;
    const portalSlug = String(detail.portalSlug || '').trim().toLowerCase();
    const scopes = normalizeScopes(detail.scopes, portalSlug);
    const results = {
      scopes,
      flowModelsReloaded: [],
      collectionsReloaded: false,
      routesReloaded: false,
      toastShown: false,
    };

    if (scopes.includes('flowModels') || scopes.includes('workspace')) {
      const flowEngine = app?.flowEngine || null;
      const engines = collectFlowEngines(flowEngine);
      const mountedGrids = [];
      for (const eng of engines) {
        if (eng?._modelInstances instanceof Map) {
          for (const inst of eng._modelInstances.values()) {
            if (!inst || typeof inst.uid !== 'string' || !inst.uid.trim()) continue;
            if (isBlockGridInstance(inst)) mountedGrids.push(inst.uid.trim());
          }
        }
      }
      const hasExplicitGrid = Boolean(typeof detail.gridUid === 'string' && detail.gridUid.trim());
      const hasAnyGrid = hasExplicitGrid || mountedGrids.length > 0;

      const candidateUids = [
        detail.modelUid,
        detail.uid,
        detail.gridUid,
        ...(hasAnyGrid ? [] : [detail.pageUid, detail.tabUid]),
        ...(Array.isArray(detail.modelUids) ? detail.modelUids : []),
        ...(portalSlug === 'workspace' ? ['ldx-workspace-home-grid', ...(hasAnyGrid ? [] : ['ldx-workspace-home-tab'])] : []),
      ].filter((u) => typeof u === 'string' && u.trim());
      const seenUids = new Set();

      const hasGridCandidate = candidateUids.some((u) => {
        const key = u.trim();
        return engines.some((eng) => isBlockGridInstance(eng?._modelInstances?.get?.(key)));
      });
      if (!hasGridCandidate) {
        for (const gridUid of mountedGrids) candidateUids.push(gridUid);
      }

      if (detail.flowModel) {
        try { await detail.flowModel.reconcile?.(); } catch {}
        try { await detail.flowModel.reinit?.(); } catch {}
      }

      for (const rawUid of candidateUids) {
        const uid = rawUid.trim();
        if (seenUids.has(uid)) continue;
        seenUids.add(uid);

        let targetEngine = null;
        let instModel = null;
        let model = null;
        for (const eng of engines) {
          const engInst = eng?._modelInstances?.get?.(uid) || null;
          const engModel = eng?.getModel?.(uid) || eng?.models?.get?.(uid) || engInst || null;
          if (engInst || engModel) {
            targetEngine = eng;
            instModel = engInst;
            model = engModel;
            break;
          }
        }
        if (!targetEngine) targetEngine = engines[0] || flowEngine;

        const checkModel = instModel || model;
        if (checkModel) {
          const isRouteOrShell = checkModel?.constructor?.name === 'RouteModel'
            || ('use' in checkModel && !checkModel.use && checkModel?.constructor?.name !== 'BlockGridModel' && checkModel?.subKey !== 'grid');
          if (isRouteOrShell) {
            const subGridUid = checkModel?.subModels?.grid?.uid;
            if (typeof subGridUid === 'string' && subGridUid.trim() && !seenUids.has(subGridUid.trim())) {
              candidateUids.push(subGridUid.trim());
            }
            if (hasAnyGrid || checkModel?.constructor?.name === 'RouteModel') continue;
          }
        }
        const prevParent = model?.parent || null;
        const prevSubKey = model?.subKey || 'grid';
        let handledInPlace = false;

        if (
          model
          && isBlockGridInstance(checkModel)
          && typeof model.addSubModel === 'function'
          && typeof model.setProps === 'function'
        ) {
          let fresh = null;
          try {
            if (typeof targetEngine?._modelRepository?.findOne === 'function') {
              fresh = await targetEngine._modelRepository.findOne({ uid });
            }
            if (!fresh && typeof app?.apiClient?.request === 'function') {
              const findRes = await app.apiClient.request({
                url: 'flowModels:findOne',
                method: 'get',
                params: { uid },
                skipNotify: true,
              }).catch(() => null);
              const candidate = findRes?.data?.data || findRes?.data || null;
              if (candidate && typeof candidate === 'object' && (candidate.uid || candidate.subModels || candidate.props)) {
                fresh = candidate;
              }
            }
          } catch {
            fresh = null;
          }

          if (fresh && typeof fresh === 'object') {
            const freshItems = Array.isArray(fresh.subModels?.items) ? fresh.subModels.items : [];
            const freshMap = new Map(freshItems.filter((i) => i && typeof i.uid === 'string').map((i) => [i.uid, i]));
            const existingItems = Array.isArray(model.subModels?.items) ? [...model.subModels.items] : [];
            const existingMap = new Map();
            for (const child of existingItems) {
              if (!child || typeof child.uid !== 'string') continue;
              if (!freshMap.has(child.uid)) {
                if (Array.isArray(model.subModels?.items)) {
                  const idx = model.subModels.items.indexOf(child);
                  if (idx >= 0) model.subModels.items.splice(idx, 1);
                }
                try { targetEngine?.removeModelWithSubModels?.(child.uid); } catch {}
              } else {
                existingMap.set(child.uid, child);
              }
            }
            for (const item of freshItems) {
              if (!item || typeof item.uid !== 'string') continue;
              seenUids.add(item.uid);
              const existingChild = existingMap.get(item.uid);
              if (!existingChild) {
                try { model.addSubModel('items', item); } catch {}
              } else {
                const nextProps = item.props && typeof item.props === 'object' ? item.props : null;
                if (nextProps) {
                  if (typeof existingChild.setProps === 'function') {
                    for (const [pk, pv] of Object.entries(nextProps)) {
                      try { existingChild.setProps(pk, pv); } catch {}
                    }
                  } else {
                    existingChild.props = { ...(existingChild.props || {}), ...nextProps };
                  }
                }
                const nextStepParams = item.stepParams && typeof item.stepParams === 'object' ? item.stepParams : null;
                if (nextStepParams) {
                  if (typeof existingChild.setStepParams === 'function') {
                    for (const [sk, sv] of Object.entries(nextStepParams)) {
                      try { existingChild.setStepParams(sk, sv); } catch {}
                    }
                  } else {
                    existingChild.stepParams = { ...(existingChild.stepParams || {}), ...nextStepParams };
                  }
                }
                try { await existingChild.rerender?.(); } catch {}
              }
            }
            if (fresh.props?.layout !== undefined) {
              try { model.setProps('layout', fresh.props.layout); } catch {}
            }
            if (fresh.props?.rows !== undefined) {
              try { model.setProps('rows', fresh.props.rows); } catch {}
            }
            if (fresh.props?.sizes !== undefined) {
              try { model.setProps('sizes', fresh.props.sizes); } catch {}
            }
            if (fresh.props?.rowOrder !== undefined) {
              try { model.setProps('rowOrder', fresh.props.rowOrder); } catch {}
            }
            if (fresh.stepParams?.gridSettings !== undefined) {
              try { model.setStepParams?.('gridSettings', fresh.stepParams.gridSettings); } catch {}
            }
            try { await model.rerender?.(); } catch {}
            results.flowModelsReloaded.push(uid);
            handledInPlace = true;
          }
        }

        if (!handledInPlace) {
          if (model) {
            try { await model.reconcile?.(); } catch {}
            try { await model.reinit?.(); } catch {}
          }
          if (typeof targetEngine?.loadModel === 'function') {
            try {
              const loaded = await targetEngine.loadModel({ uid, refresh: true });
              const targetModel = (loaded && typeof loaded === 'object')
                ? loaded
                : (targetEngine?.getModel?.(uid) || targetEngine?._modelInstances?.get?.(uid) || model || null);
              if (targetModel) {
                try { await targetEngine?._loadedPageCache?.mountModelToParent?.(targetModel, true); } catch {}
                try { prevParent?.setSubModel?.(prevSubKey, targetModel); } catch {}
                try { targetModel?.rerender?.(); } catch {}
              }
              try { prevParent?.rerender?.(); } catch {}
              results.flowModelsReloaded.push(uid);
            } catch {}
          } else if (model) {
            try { model?.rerender?.(); } catch {}
            try { prevParent?.rerender?.(); } catch {}
            results.flowModelsReloaded.push(uid);
          }
        }
      }

      const lastMutatedUid = typeof detail.lastMutatedUid === 'string' ? detail.lastMutatedUid.trim() : '';
      if (lastMutatedUid && !seenUids.has(lastMutatedUid)) {
        const mutatedEngine = engines.find((eng) => eng?.getModel?.(lastMutatedUid) || eng?._modelInstances?.get?.(lastMutatedUid))
          || engines[0]
          || flowEngine;
        if (mutatedEngine) {
          const existingMutated = mutatedEngine.getModel?.(lastMutatedUid) || mutatedEngine._modelInstances?.get?.(lastMutatedUid) || null;
          if (!existingMutated && typeof mutatedEngine.loadModel === 'function') {
            try {
              const loadedChild = await mutatedEngine.loadModel({ uid: lastMutatedUid, refresh: true });
              if (loadedChild && typeof loadedChild === 'object') {
                try { await mutatedEngine?._loadedPageCache?.mountModelToParent?.(loadedChild, true); } catch {}
                try { loadedChild?.rerender?.(); } catch {}
                try { loadedChild?.parent?.rerender?.(); } catch {}
              }
              results.flowModelsReloaded.push(lastMutatedUid);
            } catch {}
          } else if (existingMutated) {
            try { existingMutated?.rerender?.(); } catch {}
            try { existingMutated?.parent?.rerender?.(); } catch {}
          }
          for (const gUid of [...seenUids]) {
            for (const eng of engines) {
              const gModel = eng?.getModel?.(gUid) || eng?._modelInstances?.get?.(gUid) || null;
              if (gModel && isBlockGridInstance(gModel)) {
                try { gModel?.rerender?.(); } catch {}
                try { gModel?.parent?.rerender?.(); } catch {}
              }
            }
          }
        }
      }

      for (const eng of engines) {
        if (typeof eng?.refresh === 'function') {
          try { await eng.refresh(); } catch {}
        }
      }
    }

    if (scopes.includes('collections')) {
      const mainDs = app?.dataSourceManager?.dataSources?.get?.('main')
        || app?.dataSourceManager?.getDataSource?.('main')
        || null;
      if (typeof mainDs?.reload === 'function') {
        try {
          await mainDs.reload();
          results.collectionsReloaded = true;
        } catch {}
      }
    }

    if (scopes.includes('routes') || scopes.includes('portals')) {
      if (typeof app?.refreshRoutes === 'function') {
        try { await app.refreshRoutes(); results.routesReloaded = true; } catch {}
      } else if (typeof app?.loadRoutes === 'function') {
        try { await app.loadRoutes(); results.routesReloaded = true; } catch {}
      } else if (typeof app?.router?.refresh === 'function') {
        try { await app.router.refresh(); results.routesReloaded = true; } catch {}
      }
      dispatchDomCustomEvent(win, 'latticedx:routes-updated', { ...detail, scopes });
    }

    if (scopes.includes('aiEmployees')) {
      dispatchDomCustomEvent(win, 'latticedx:ai-employees-updated', { ...detail, scopes });
    }

    this.syncCount += 1;
    if (detail.silent !== true) {
      if (antd || app) {
        const prevAntd = this.antd;
        const prevApp = this.app;
        if (antd) this.antd = antd;
        if (app) this.app = app;
        results.toastShown = this.notifyToast(detail.toastMessage || DEFAULT_SYNC_TOAST_MESSAGE);
        this.antd = prevAntd;
        this.app = prevApp;
      } else {
        results.toastShown = this.notifyToast(detail.toastMessage || DEFAULT_SYNC_TOAST_MESSAGE);
      }
    }

    return results;
  }
}

function createZeroF5SyncCoordinator(options = {}) {
  return new ZeroF5SyncCoordinator(options);
}

function closeLegacyStubChannels(stubChannels) {
  if (!(stubChannels instanceof Map)) return;
  for (const [, entry] of [...stubChannels.entries()]) {
    if (!entry || typeof entry !== 'object') continue;
    // Skip entries that are already managed unified activeConnection objects
    if (typeof entry.dispose === 'function' && entry.subscribers instanceof Set) continue;
    try { entry.cancelled = true; } catch {}
    try { entry.cleanupListeners?.(); } catch {}
    if (entry.reconnectTimer) {
      try { clearTimeout(entry.reconnectTimer); } catch {}
      entry.reconnectTimer = null;
    }
    try {
      const p = entry.activeReader?.cancel?.();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {}
    try { entry.controller?.abort?.(); } catch {}
  }
  stubChannels.clear();
}

function getOrCreateSseHub(win) {
  const host = win || (typeof window !== 'undefined' ? window : null);
  const existing = host && host[SSE_HUB_KEY] && typeof host[SSE_HUB_KEY] === 'object' ? host[SSE_HUB_KEY] : null;
  if (existing && existing.channels instanceof Map && typeof existing.subscribe === 'function' && existing.syncCoordinator) {
    return existing;
  }

  const channels = existing?.channels instanceof Map ? existing.channels : new Map();
  // If an earlier stub (without unified subscribe/activeConnection) had active entries, close them cleanly before adopting
  if (existing && !(existing.subscribers instanceof Set && typeof existing.subscribe === 'function')) {
    closeLegacyStubChannels(channels);
  }
  const subscribers = existing?.subscribers instanceof Set ? existing.subscribers : new Set();
  const listeners = existing?.listeners instanceof Set ? existing.listeners : new Set();
  const syncCoordinator = existing?.syncCoordinator || new ZeroF5SyncCoordinator({ win: host });

  const hub = existing || {};
  hub.channels = channels;
  hub.subscribers = subscribers;
  hub.listeners = listeners;
  if (hub.activeConnection === undefined) hub.activeConnection = null;
  hub.syncCoordinator = syncCoordinator;
  hub.configureCoordinator = (opts = {}) => {
    syncCoordinator.configure({ win: host, ...opts });
    return syncCoordinator;
  };
  hub.getActiveConnectionCount = () => {
    if (hub.activeConnection && !hub.activeConnection.disposed) return 1;
    let legacyCount = 0;
    for (const entry of hub.channels.values()) {
      if (entry && !entry.disposed && !entry.cancelled) legacyCount += 1;
    }
    return legacyCount;
  };
  hub.getActivePortalSlug = () => {
    if (hub.activeConnection && !hub.activeConnection.disposed) return hub.activeConnection.slugKey;
    for (const [k, entry] of hub.channels.entries()) {
      if (entry && !entry.disposed && !entry.cancelled) {
        return entry.slugKey || String(k).split('::')[0] || '';
      }
    }
    return '';
  };
  hub.addListener = (fn) => {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  };
  hub.dispatchSurfaceUpdate = (detail = {}, { emitDom = true, triggerSync = false } = {}) => {
    const normalizedSlug = String(detail?.portalSlug || '').trim().toLowerCase() || 'workspace';
    const normalized = {
      ...detail,
      portalSlug: normalizedSlug,
      scopes: normalizeScopes(detail?.scopes, normalizedSlug),
      ts: Number.isFinite(Number(detail?.ts)) ? Number(detail.ts) : Date.now(),
    };
    for (const fn of [...listeners]) {
      try { fn('update', normalized); } catch {}
    }
    if (emitDom) {
      dispatchDomCustomEvent(host, SURFACE_UPDATE_EVENT, normalized);
      dispatchDomCustomEvent(host, LEGACY_SURFACE_UPDATE_EVENT, normalized);
    }
    if (triggerSync) {
      Promise.resolve(syncCoordinator.sync(normalized)).catch(() => {});
    }
    return normalized;
  };
  hub.syncSurface = (detail = {}, overrides = {}) => syncCoordinator.sync(detail, overrides);
  hub.subscribe = (opts = {}) => subscribeSurfaceEvents({ ...opts, win: opts.win || host });

  if (host) {
    try {
      host[SSE_HUB_KEY] = hub;
    } catch {}
  }
  return hub;
}

function pickPreferredSubscriber(subscribers) {
  let chosen = null;
  for (const sub of subscribers) {
    if (!chosen) {
      chosen = sub;
      continue;
    }
    const chosenGeneric = chosen.slugKey === 'workspace' || chosen.slugKey === 'admin';
    const nextGeneric = sub.slugKey === 'workspace' || sub.slugKey === 'admin';
    if (chosenGeneric && !nextGeneric) {
      chosen = sub;
    } else if (chosenGeneric === nextGeneric) {
      chosen = sub;
    }
  }
  return chosen;
}

function bindFetchSafe(rawFetch, host) {
  if (typeof rawFetch !== 'function') return null;
  if (rawFetch.__ldxRawFetch) return rawFetch;
  const hFetch = host && typeof host.fetch === 'function' ? host.fetch : null;
  const gFetch = typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function' ? globalThis.fetch : null;
  let targetHost = null;
  if (rawFetch === hFetch && host) targetHost = host;
  else if (rawFetch === gFetch && typeof globalThis !== 'undefined') targetHost = globalThis;
  if (!targetHost) return rawFetch;
  const bound = rawFetch.bind(targetHost);
  try { Object.defineProperty(bound, '__ldxRawFetch', { value: rawFetch, configurable: true }); } catch {}
  return bound;
}

function isSameFetchTransport(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return (a.__ldxRawFetch || a) === (b.__ldxRawFetch || b);
}

function disposeActiveConnection(hub) {
  const conn = hub.activeConnection;
  if (!conn) return;
  hub.activeConnection = null;
  hub.channels.clear();
  conn.dispose();
}

function ensureSingleActiveConnection(hub, host) {
  if (!hub.subscribers.size) {
    disposeActiveConnection(hub);
    return null;
  }

  const primary = pickPreferredSubscriber(hub.subscribers);
  if (!primary) {
    disposeActiveConnection(hub);
    return null;
  }

  const existing = hub.activeConnection;
  if (
    existing
    && !existing.disposed
    && existing.slugKey === primary.slugKey
    && existing.sseUrl === primary.sseUrl
    && existing.token === primary.token
    && isSameFetchTransport(existing.fetchFn, primary.fetchFn)
    && (existing.EventSourceCtor || null) === (primary.EventSourceCtor || null)
  ) {
    return existing;
  }

  // Enforce strict single-connection invariant: close prior stream BEFORE opening next
  disposeActiveConnection(hub);

  let disposed = false;
  let controller = null;
  let activeReader = null;
  let eventSource = null;
  let reconnectTimer = null;
  let retryAttempt = 0;

  const cleanupTimer = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const deliverFrame = (eventName, parsedData) => {
    if (disposed) return;
    const rawData = parsedData && typeof parsedData === 'object' ? parsedData : {};
    const eventSlug = String(rawData.portalSlug || primary.slugKey || 'workspace').trim().toLowerCase();
    const enriched = {
      ...rawData,
      portalSlug: eventSlug,
      scopes: normalizeScopes(rawData.scopes, eventSlug),
      ts: Number.isFinite(Number(rawData.ts)) ? Number(rawData.ts) : Date.now(),
    };

    if (eventName === 'snapshot') {
      retryAttempt = 0;
    }

    for (const sub of [...hub.subscribers]) {
      const subSlug = sub.slugKey;
      const matches = !eventSlug
        || subSlug === '*'
        || subSlug === eventSlug
        || subSlug === 'workspace';
      if (!matches) continue;
      try { sub.onEvent?.(eventName, enriched); } catch {}
    }

    for (const listener of [...hub.listeners]) {
      try { listener(eventName, enriched); } catch {}
    }

    if (eventName !== 'snapshot') {
      dispatchDomCustomEvent(host, SURFACE_UPDATE_EVENT, enriched);
      dispatchDomCustomEvent(host, LEGACY_SURFACE_UPDATE_EVENT, enriched);
      Promise.resolve(hub.syncCoordinator?.sync(enriched)).catch(() => {});
    }
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cleanupTimer();
    try { controller?.abort?.(); } catch {}
    const readerToCancel = activeReader;
    activeReader = null;
    if (readerToCancel && typeof readerToCancel.cancel === 'function') {
      try {
        Promise.resolve(readerToCancel.cancel()).catch(() => {});
      } catch {}
    }
    if (eventSource) {
      try { eventSource.close?.(); } catch {}
      eventSource = null;
    }
  };

  const scheduleReconnect = () => {
    if (disposed || !hub.subscribers.size || reconnectTimer) return;
    const baseMs = Math.max(DEFAULT_RECONNECT_BASE_MS, Number(primary.minBackoffMs) || DEFAULT_RECONNECT_BASE_MS);
    const capMs = Math.max(baseMs, Number(primary.maxBackoffMs) || DEFAULT_RECONNECT_MAX_MS);
    const delayMs = Math.min(capMs, baseMs * (2 ** Math.min(4, retryAttempt)));
    retryAttempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!disposed) connect().catch(() => {});
    }, delayMs);
    if (typeof reconnectTimer?.unref === 'function') reconnectTimer.unref();
  };

  const connect = async () => {
    if (disposed || !hub.subscribers.size) return;

    if (primary.useEventSource || (typeof primary.fetchFn !== 'function' && typeof primary.EventSourceCtor === 'function')) {
      const Ctor = primary.EventSourceCtor;
      if (typeof Ctor !== 'function') return;
      try {
        eventSource = new Ctor(primary.sseUrl, { withCredentials: true });
        const handleEsEvent = (eventName) => (ev) => {
          if (disposed) return;
          let parsed = {};
          try { parsed = ev?.data ? JSON.parse(ev.data) : {}; } catch { parsed = { raw: ev?.data }; }
          deliverFrame(eventName, parsed);
        };
        if (typeof eventSource.addEventListener === 'function') {
          eventSource.addEventListener('snapshot', handleEsEvent('snapshot'));
          eventSource.addEventListener('update', handleEsEvent('update'));
          eventSource.addEventListener('message', handleEsEvent('message'));
          eventSource.addEventListener('error', () => {
            if (disposed) return;
            try { eventSource?.close?.(); } catch {}
            eventSource = null;
            scheduleReconnect();
          });
        } else {
          eventSource.onmessage = handleEsEvent('message');
          eventSource.onerror = () => {
            if (disposed) return;
            try { eventSource?.close?.(); } catch {}
            eventSource = null;
            scheduleReconnect();
          };
        }
      } catch {
        scheduleReconnect();
      }
      return;
    }

    if (typeof primary.fetchFn !== 'function') return;
    controller = typeof AbortController === 'function' ? new AbortController() : null;
    let stopReconnect = false;
    try {
      const headers = {
        Accept: 'text/event-stream',
        ...(primary.token ? { Authorization: `Bearer ${primary.token}` } : {}),
      };
      const fetchCall = primary.fetchFn;
      const res = await fetchCall(primary.sseUrl, {
        method: 'GET',
        headers,
        credentials: 'same-origin',
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (disposed || controller?.signal?.aborted) {
        return;
      }
      if (res && (res.status === 401 || res.status === 403)) {
        stopReconnect = true;
        for (const sub of [...hub.subscribers]) {
          try { sub.onAuthError?.(res.status); } catch {}
        }
        return;
      }
      if (!res?.ok || !res.body?.getReader) {
        throw new Error('SSE_UNAVAILABLE');
      }
      retryAttempt = 0;
      activeReader = res.body.getReader();
      const decoder = typeof TextDecoder === 'function' ? new TextDecoder('utf-8') : null;
      let buffer = '';
      while (!disposed && !controller?.signal?.aborted) {
        let part;
        try {
          part = await activeReader.read();
        } catch (readErr) {
          if (disposed || controller?.signal?.aborted || isAbortError(readErr)) {
            return;
          }
          throw readErr;
        }
        if (!part || part.done) break;
        const text = decoder ? decoder.decode(part.value, { stream: true }) : String(part.value || '');
        buffer += text;
        const parsed = parseSseChunk(buffer);
        buffer = parsed.rest;
        for (const frame of parsed.frames) {
          deliverFrame(frame.event, frame.data);
        }
      }
    } catch (err) {
      if (disposed || controller?.signal?.aborted || isAbortError(err)) {
        return;
      }
    } finally {
      activeReader = null;
    }

    if (!disposed && !controller?.signal?.aborted && !stopReconnect && hub.subscribers.size > 0) {
      scheduleReconnect();
    }
  };

  const connection = {
    slugKey: primary.slugKey,
    sseUrl: primary.sseUrl,
    token: primary.token,
    fetchFn: primary.fetchFn,
    EventSourceCtor: primary.EventSourceCtor,
    subscribers: hub.subscribers,
    connect,
    get disposed() { return disposed; },
    dispose,
  };

  hub.activeConnection = connection;
  hub.channels.set(primary.slugKey, connection);
  connect().catch(() => {});
  return connection;
}

function subscribeSurfaceEvents({
  portalSlug = 'workspace',
  sseUrl,
  token,
  fetchFn,
  EventSourceCtor,
  useEventSource = false,
  onEvent,
  onAuthError,
  minBackoffMs = DEFAULT_RECONNECT_BASE_MS,
  maxBackoffMs = DEFAULT_RECONNECT_MAX_MS,
  win,
  app,
  antd,
} = {}) {
  const host = win || (typeof window !== 'undefined' ? window : null);
  const resolvedEsCtor = EventSourceCtor || host?.EventSource || (typeof EventSource === 'function' ? EventSource : null);
  const hasFetchTransport = typeof fetchFn === 'function' && Boolean(token);
  const hasEventSourceTransport = Boolean(useEventSource && typeof resolvedEsCtor === 'function')
    || (!token && typeof fetchFn !== 'function' && typeof resolvedEsCtor === 'function');

  if (!sseUrl || (!hasFetchTransport && !hasEventSourceTransport)) {
    return () => {};
  }

  const slugKey = String(portalSlug || 'workspace').trim().toLowerCase() || 'workspace';
  const hub = getOrCreateSseHub(host);
  if (app || antd) {
    hub.configureCoordinator({ app, antd, win: host });
  }

  const resolvedFetch = typeof fetchFn === 'function' ? bindFetchSafe(fetchFn, host) : fetchFn;

  const sub = {
    slugKey,
    sseUrl,
    token,
    fetchFn: resolvedFetch,
    EventSourceCtor: resolvedEsCtor,
    useEventSource: Boolean(useEventSource || (!hasFetchTransport && hasEventSourceTransport)),
    onEvent,
    onAuthError,
    minBackoffMs,
    maxBackoffMs,
  };

  hub.subscribers.add(sub);
  ensureSingleActiveConnection(hub, host);

  return () => {
    hub.subscribers.delete(sub);
    ensureSingleActiveConnection(hub, host);
  };
}

module.exports = {
  SSE_HUB_KEY,
  SURFACE_UPDATE_EVENT,
  LEGACY_SURFACE_UPDATE_EVENT,
  DEFAULT_SYNC_TOAST_MESSAGE,
  DEFAULT_RECONNECT_BASE_MS,
  parseSseChunk,
  isAbortError,
  normalizeScopes,
  showNonBlockingSyncToast,
  ZeroF5SyncCoordinator,
  createZeroF5SyncCoordinator,
  getOrCreateSseHub,
  subscribeSurfaceEvents,
};
