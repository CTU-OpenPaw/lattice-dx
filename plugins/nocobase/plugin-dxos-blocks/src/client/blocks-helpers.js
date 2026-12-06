/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const SAFE_COLLECTION_RE = /^[a-zA-Z0-9_]{1,64}$/;
const CUSTOM_COLLECTION_RE = /^latticeCustom[A-Z][A-Za-z0-9]{1,40}$/;
const SAFE_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const MAX_KPI_METRICS = 6;
const MAX_HERO_ACTIONS = 4;

const READ_ONLY_ROLES = new Set(['ldx_director', 'ldx_auditor', 'ldx_viewer']);
const ADMIN_ROLES = new Set(['root', 'admin', 'ldx_admin']);
const VOUCHER_COLLECTIONS = new Set(['latticeRequests', 'latticeOrders', 'latticeServiceTickets']);
const EXPORTABLE_COLLECTIONS = new Set([
  'latticeRequests',
  'latticeOrders',
  'latticeAssets',
  'latticeIncidentCases',
  'latticeServiceTickets',
  'latticeParaDocuments',
  'latticeDepartments',
  'latticeLocations',
]);
const ALLOWED_CHATTER_COLLECTIONS = new Set([
  'latticeRequests',
  'latticeOrders',
  'latticeAssets',
  'latticeIncidentCases',
  'latticeServiceTickets',
  'latticeParaDocuments',
]);
const READ_ONLY_WORKBENCH_COLLECTIONS = new Set([
  'latticeCustomPayslips',
  'latticeCustomInsuranceBenefits',
  'latticeCustomDirectory',
  'latticeCustomEmployeeDirectory',
  'latticeCustomAnnouncements',
  'latticeEmployees',
  'latticeDepartments',
  'latticeLocations',
]);
const MUTATING_ACTIONS = new Set([
  'create', 'update', 'destroy', 'delete',
  'submit', 'cancel', 'amend', 'approve', 'reject',
  'bulkimport', 'allocatefefo', 'issuestock', 'holdlotbymkt', 'releaselotbyqa',
]);

function isReadOnlyRole(role) {
  return READ_ONLY_ROLES.has(String(role || '').trim().toLowerCase());
}

function isAdminRole(role) {
  return ADMIN_ROLES.has(String(role || '').trim().toLowerCase());
}

function isReadOnlyWorkbenchCollection(collection) {
  const col = String(collection || '').trim();
  if (!col) return false;
  if (READ_ONLY_WORKBENCH_COLLECTIONS.has(col)) return true;
  return /(?:Payslips|InsuranceBenefits|Directory|Announcements)$/i.test(col);
}

function isVoucherLifecycleCollection(collection, collectionMeta = null) {
  const col = String(collection || '').trim();
  if (!col || isReadOnlyWorkbenchCollection(col)) return false;
  if (VOUCHER_COLLECTIONS.has(col)) return true;
  return Boolean(collectionMeta && typeof collectionMeta === 'object' && collectionMeta.voucherLifecycle === true);
}

function isExportableCollectionClient(collection) {
  const col = String(collection || '').trim();
  if (!col || !SAFE_COLLECTION_RE.test(col)) return false;
  return EXPORTABLE_COLLECTIONS.has(col) || CUSTOM_COLLECTION_RE.test(col);
}

function isChatterSupportedCollection(collection) {
  const col = String(collection || '').trim();
  if (!col || !SAFE_COLLECTION_RE.test(col) || isReadOnlyWorkbenchCollection(col)) return false;
  return ALLOWED_CHATTER_COLLECTIONS.has(col) || CUSTOM_COLLECTION_RE.test(col);
}

function hasAdminSnippet(snippets) {
  if (!Array.isArray(snippets)) return false;
  if (snippets.includes('pm') || snippets.includes('pm.*') || snippets.includes('*')) return true;
  if (!snippets.includes('!ui.*') && snippets.includes('ui.*')) return true;
  return false;
}

function normalizeRolePermissions(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const hasKnownShape = (
    typeof raw.allowAll === 'boolean'
    || typeof raw.allowConfigure === 'boolean'
    || typeof raw.allowConfigUI === 'boolean'
    || (raw.actions && typeof raw.actions === 'object' && !Array.isArray(raw.actions))
    || Array.isArray(raw.snippets)
    || Array.isArray(raw.resources)
    || typeof raw.can === 'function'
    || typeof raw.parseAction === 'function'
  );
  if (!hasKnownShape) return null;
  return {
    allowAll: raw.allowAll === true,
    allowConfigure: raw.allowConfigure === true,
    allowConfigUI: raw.allowConfigUI === true,
    actions: raw.actions && typeof raw.actions === 'object' && !Array.isArray(raw.actions) ? raw.actions : null,
    snippets: Array.isArray(raw.snippets) ? raw.snippets : null,
    resources: Array.isArray(raw.resources) ? raw.resources : null,
    ...(typeof raw.can === 'function' ? { can: raw.can.bind(raw) } : {}),
    ...(typeof raw.parseAction === 'function' ? { parseAction: raw.parseAction.bind(raw) } : {}),
  };
}

function mergeDxosPermissions(aclPerms, uiPerms, roleCheckPerms) {
  const nAcl = normalizeRolePermissions(aclPerms);
  const nUi = normalizeRolePermissions(uiPerms);
  const nCheck = normalizeRolePermissions(roleCheckPerms);
  if (!nAcl && !nUi && !nCheck) return null;
  const mergedActions = {
    ...(nUi?.actions || {}),
    ...(nAcl?.actions || {}),
    ...(nCheck?.actions || {}),
  };
  const hasActions = Boolean(nCheck?.actions || nAcl?.actions || nUi?.actions);
  const mergedSnippets = nCheck?.snippets || nAcl?.snippets || nUi?.snippets || null;
  const mergedResources = nCheck?.resources || nAcl?.resources || nUi?.resources || null;
  const allowAll = nCheck
    ? Boolean(nCheck.allowAll)
    : Boolean(nAcl?.allowAll || nUi?.allowAll);
  const allowConfigure = Boolean(nCheck?.allowConfigure || nAcl?.allowConfigure || nUi?.allowConfigure);
  const allowConfigUI = Boolean(nCheck?.allowConfigUI || nAcl?.allowConfigUI || nUi?.allowConfigUI || allowConfigure);
  return {
    allowAll,
    allowConfigure,
    allowConfigUI,
    actions: hasActions ? mergedActions : null,
    snippets: mergedSnippets,
    resources: mergedResources,
    ...(typeof nAcl?.can === 'function' ? { can: nAcl.can } : {}),
    ...(typeof nAcl?.parseAction === 'function' ? { parseAction: nAcl.parseAction } : {}),
    _hasAuthoritativeDataAcl: Boolean(
      nCheck
      || nAcl?.actions
      || nAcl?.resources
      || typeof nAcl?.can === 'function'
      || typeof nAcl?.parseAction === 'function'
      || nUi?.actions
      || nUi?.allowAll === true,
    ),
  };
}

function computePermissionsKey(perms) {
  if (!perms || typeof perms !== 'object') return 'null';
  const actionsPart = perms.actions && typeof perms.actions === 'object'
    ? Object.keys(perms.actions)
      .sort()
      .map((k) => `${k}:${perms.actions[k] === true ? 1 : perms.actions[k] === false ? 0 : String(Boolean(perms.actions[k]))}`)
      .join(',')
    : '';
  const snippetsPart = Array.isArray(perms.snippets) ? [...perms.snippets].sort().join(',') : '';
  const resourcesPart = Array.isArray(perms.resources)
    ? perms.resources
      .map((r) => {
        if (!r || typeof r !== 'object') return '';
        const acts = Array.isArray(r.actions)
          ? r.actions.map((a) => (typeof a === 'string' ? a : a?.name || '')).filter(Boolean).sort().join('+')
          : '';
        return `${r.name || r.resourceName || ''}:${r.usingActionsConfig === false ? '0' : '1'}:${acts}`;
      })
      .filter(Boolean)
      .sort()
      .join(';')
    : '';
  return [
    perms.allowAll ? '1' : '0',
    perms.allowConfigure ? '1' : '0',
    perms.allowConfigUI ? '1' : '0',
    perms._hasAuthoritativeDataAcl ? '1' : '0',
    typeof perms.can === 'function' ? '1' : '0',
    typeof perms.parseAction === 'function' ? '1' : '0',
    actionsPart,
    snippetsPart,
    resourcesPart,
  ].join('|');
}

function serializePortalsKey(portals) {
  if (!Array.isArray(portals)) return 'null';
  return portals
    .map((p) => (p && typeof p === 'object' ? String(p.slug || p.path || p.id || '').trim() : String(p || '')))
    .filter(Boolean)
    .join(',');
}

function serializeAgentsKey(agents) {
  if (!agents || typeof agents !== 'object') return 'null';
  const names = agents.allowedUsernames instanceof Set
    ? [...agents.allowedUsernames].sort().join(',')
    : '';
  return `${agents.loaded ? 1 : 0}:${agents.pluginDisabled ? 1 : 0}:${agents.hasEmployeesField ? 1 : 0}:${names}`;
}

function hasResourceListAction(resources, resource, action) {
  if (!Array.isArray(resources)) return null;
  const entry = resources.find((r) => r && (r.name === resource || r.resourceName === resource));
  if (!entry) return false;
  if (entry.usingActionsConfig === false) return true;
  const list = Array.isArray(entry.actions) ? entry.actions : [];
  const candidates = action === 'view' ? ['view', 'list'] : action === 'list' ? ['list', 'view'] : [action];
  return list.some((a) => candidates.includes(typeof a === 'string' ? a : a?.name));
}

function hasPermissionAction(permissions, requiredAction, { role = '' } = {}) {
  const req = typeof requiredAction === 'string' ? requiredAction.trim() : '';
  if (!req) return true;
  const colonIdx = req.indexOf(':');
  const resource = colonIdx >= 0 ? req.slice(0, colonIdx).trim() : req;
  const action = colonIdx >= 0 ? req.slice(colonIdx + 1).trim() : '';
  if (isReadOnlyRole(role) && action && MUTATING_ACTIONS.has(action.toLowerCase())) {
    return false;
  }
  if (!permissions || typeof permissions !== 'object') {
    return !isReadOnlyRole(role);
  }
  if (permissions.allowAll === true) return true;
  if (typeof permissions.can === 'function' && resource && action) {
    try {
      if (permissions.can({ resource, action })) return true;
      if (action === 'view' && permissions.can({ resource, action: 'list' })) return true;
      if (action === 'list' && permissions.can({ resource, action: 'view' })) return true;
    } catch {}
  }
  if (typeof permissions.parseAction === 'function') {
    try {
      if (permissions.parseAction(req)) return true;
      if (action === 'view' && permissions.parseAction(`${resource}:list`)) return true;
      if (action === 'list' && permissions.parseAction(`${resource}:view`)) return true;
    } catch {}
  }
  if (permissions.actions && typeof permissions.actions === 'object') {
    if (Object.hasOwn(permissions.actions, req) && Boolean(permissions.actions[req])) return true;
    if (action === 'view' && Object.hasOwn(permissions.actions, `${resource}:list`) && Boolean(permissions.actions[`${resource}:list`])) {
      return true;
    }
    if (action === 'list' && Object.hasOwn(permissions.actions, `${resource}:view`) && Boolean(permissions.actions[`${resource}:view`])) {
      return true;
    }
    return false;
  }
  const fromResources = hasResourceListAction(permissions.resources, resource, action);
  if (fromResources !== null) return fromResources;
  return false;
}

function extractAccessiblePortalInfo(portals) {
  const slugs = new Set();
  const paths = new Set();
  let hasAdminPortal = false;
  const list = portals instanceof Set ? [...portals] : (Array.isArray(portals) ? portals : []);
  for (const item of list) {
    if (typeof item === 'string') {
      const s = item.trim().toLowerCase();
      if (!s) continue;
      if (s === 'admin' || s === 'admin-layout-model' || s === '/admin' || s === '/admin/lattice-workspace') {
        hasAdminPortal = true;
      } else if (s.startsWith('/p/')) {
        const slug = s.slice(3).split('/')[0];
        if (slug) slugs.add(slug);
        paths.add(s.replace(/\/+$/, ''));
      } else {
        slugs.add(s);
      }
      continue;
    }
    if (!item || typeof item !== 'object' || item.enabled === false) continue;
    const uid = String(item.uid || '').trim();
    const slug = String(item.slug || '').trim().toLowerCase();
    const routePath = String(item.routePath || '').trim().split('?')[0].split('#')[0].replace(/\/+$/, '');
    const firstPagePath = String(item.firstPagePath || '').trim().split('?')[0].split('#')[0].replace(/\/+$/, '');
    if (uid === 'admin-layout-model' || slug === 'admin' || routePath === '/admin' || firstPagePath.startsWith('/admin/')) {
      hasAdminPortal = true;
    }
    if (slug) slugs.add(slug);
    for (const p of [routePath, firstPagePath]) {
      if (!p) continue;
      paths.add(p.toLowerCase());
      const m = /^\/p\/([a-z0-9_-]+)(?:\/|$)/i.exec(p);
      if (m && m[1]) slugs.add(m[1].toLowerCase());
    }
  }
  return { slugs, paths, hasAdminPortal };
}

function routeListIncludesPath(routes, cleanPath) {
  if (!Array.isArray(routes) || !routes.length || !cleanPath) return false;
  const target = cleanPath.toLowerCase();
  const visit = (list) => {
    for (const r of Array.isArray(list) ? list : []) {
      if (!r || typeof r !== 'object') continue;
      if (r.hidden || r.hideInMenu) continue;
      const candidates = [
        typeof r.path === 'string' ? r.path : '',
        typeof r.routePath === 'string' ? r.routePath : '',
        typeof r.firstPagePath === 'string' ? r.firstPagePath : '',
        typeof r.schemaUid === 'string' && r.schemaUid ? `/admin/${r.schemaUid}` : '',
      ];
      for (const cand of candidates) {
        const norm = cand.trim().split('?')[0].split('#')[0].replace(/\/+$/, '').toLowerCase();
        if (!norm) continue;
        if (norm === target) return true;
        if (norm.startsWith('/p/') && (target === norm || target.startsWith(`${norm}/`))) return true;
      }
      if (Array.isArray(r.children) && visit(r.children)) return true;
    }
    return false;
  };
  return visit(routes);
}

function isAdminAccess(permissions, role) {
  if (permissions?.allowAll === true || permissions?.allowConfigure === true || permissions?.allowConfigUI === true) {
    return true;
  }
  if (hasAdminSnippet(permissions?.snippets)) return true;
  if (isAdminRole(role)) return true;
  return false;
}

function matchesExplicitAccessiblePaths(accessiblePaths, cleanPath) {
  const rawList = accessiblePaths instanceof Set
    ? [...accessiblePaths]
    : (Array.isArray(accessiblePaths) ? accessiblePaths : []);
  const normTarget = cleanPath.toLowerCase();
  const targetPortal = /^\/p\/([a-z0-9_-]+)(?:\/|$)/i.exec(normTarget)?.[1] || '';
  for (const raw of rawList) {
    const entry = String(raw || '').trim().split('?')[0].split('#')[0].replace(/\/+$/, '').toLowerCase();
    if (!entry) continue;
    if (entry === normTarget) return true;
    if (targetPortal && (entry === `/p/${targetPortal}` || entry.startsWith(`/p/${targetPortal}/`))) return true;
  }
  return false;
}

function isPathAccessible(path, accessCtx = {}) {
  if (!isSafeAppPath(path)) return false;
  const cleanPath = String(path).trim().split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
  const lowerPath = cleanPath.toLowerCase();
  const permissions = accessCtx?.permissions ?? null;
  const role = String(accessCtx?.role || '').trim();
  const accessiblePortals = accessCtx?.accessiblePortals ?? null;
  const allAccessRoutes = accessCtx?.allAccessRoutes ?? null;
  const accessiblePaths = accessCtx?.accessiblePaths ?? null;

  if (accessiblePaths !== null && (Array.isArray(accessiblePaths) || accessiblePaths instanceof Set)) {
    return matchesExplicitAccessiblePaths(accessiblePaths, cleanPath);
  }

  const adminUser = isAdminAccess(permissions, role);

  if (lowerPath === '/admin' || lowerPath === '/admin/lattice-workspace' || lowerPath.startsWith('/admin/lattice-workspace/')) {
    if (isReadOnlyRole(role)) return false;
    if (adminUser) return true;
    if (routeListIncludesPath(allAccessRoutes, cleanPath)) return true;
    if (accessiblePortals !== null && (Array.isArray(accessiblePortals) || accessiblePortals instanceof Set)) {
      return extractAccessiblePortalInfo(accessiblePortals).hasAdminPortal;
    }
    if (role && !isAdminRole(role)) return false;
    if (permissions && typeof permissions === 'object' && !adminUser) return false;
    return true;
  }

  if (lowerPath.startsWith('/admin/')) {
    if (adminUser) return true;
    if (routeListIncludesPath(allAccessRoutes, cleanPath)) return true;
    if (role || permissions || accessiblePortals !== null) return false;
    return true;
  }

  const portalMatch = /^\/p\/([a-z0-9_-]+)(?:\/|$)/i.exec(lowerPath);
  if (portalMatch && portalMatch[1]) {
    const slug = portalMatch[1].toLowerCase();
    if (accessiblePortals !== null && (Array.isArray(accessiblePortals) || accessiblePortals instanceof Set)) {
      const info = extractAccessiblePortalInfo(accessiblePortals);
      return info.slugs.has(slug);
    }
    if (Array.isArray(allAccessRoutes) && allAccessRoutes.length > 0) {
      return routeListIncludesPath(allAccessRoutes, cleanPath) || routeListIncludesPath(allAccessRoutes, `/p/${slug}`);
    }
    return true;
  }

  return true;
}

function resolveFirstAccessiblePath(candidates = [], accessCtx = {}) {
  for (const cand of Array.isArray(candidates) ? candidates : []) {
    if (!cand || typeof cand !== 'string') continue;
    const trimmed = cand.trim();
    if (!trimmed) continue;
    if (isPathAccessible(trimmed, accessCtx)) return trimmed;
  }
  return null;
}

function canExportCollection(collection, accessCtx = {}) {
  const col = String(collection || '').trim();
  if (!isExportableCollectionClient(col)) return false;
  const permissions = accessCtx?.permissions ?? null;
  const role = String(accessCtx?.role || '').trim();
  const hasAuthAcl = Boolean(permissions?._hasAuthoritativeDataAcl);
  if (hasAuthAcl) {
    return permissions.allowAll === true || hasPermissionAction(permissions, `${col}:export`, { role });
  }
  if (permissions?.allowAll === true) return true;
  if (role) return isAdminRole(role);
  return true;
}

function canMutateVoucherCollection(collection, collectionMeta = null, accessCtx = {}) {
  const col = String(collection || '').trim();
  if (!isVoucherLifecycleCollection(col, collectionMeta)) return false;
  const permissions = accessCtx?.permissions ?? null;
  const role = String(accessCtx?.role || '').trim();
  if (isReadOnlyRole(role)) return false;
  const hasAuthAcl = Boolean(permissions?._hasAuthoritativeDataAcl);
  if (hasAuthAcl) {
    if (permissions.allowAll === true) return true;
    return (
      hasPermissionAction(permissions, `${col}:create`, { role })
      || hasPermissionAction(permissions, `${col}:update`, { role })
      || hasPermissionAction(permissions, `${col}:submit`, { role })
      || hasPermissionAction(permissions, 'latticeDocuments:submit', { role })
      || hasPermissionAction(permissions, 'latticeVoucher:submit', { role })
    );
  }
  return true;
}

function canAskAiEmployee(aiEmployee, accessCtx = {}) {
  const emp = String(aiEmployee || '').trim().toLowerCase();
  if (!emp) return false;
  const permissions = accessCtx?.permissions ?? null;
  const role = String(accessCtx?.role || '').trim();
  if (Array.isArray(permissions?.snippets) && (permissions.snippets.includes('!ai') || permissions.snippets.includes('!ai.*'))) {
    return false;
  }
  const agentsState = accessCtx?.portalAgents ?? null;
  if (agentsState && agentsState.loaded) {
    if (agentsState.pluginDisabled) return false;
    if (agentsState.hasEmployeesField) {
      return agentsState.allowedUsernames instanceof Set
        ? agentsState.allowedUsernames.has(emp)
        : false;
    }
  }
  if (accessCtx?.aiUnavailable === true) return false;
  if (emp === 'dxos-architect' && !isAdminAccess(permissions, role)) return false;
  return true;
}

function isSafeAppPath(path) {
  if (typeof path !== 'string') return false;
  const trimmed = path.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) return false;
  if (/[\r\n\0\\]/.test(trimmed) || trimmed.includes('..')) return false;
  return true;
}

function safeJsonParse(raw, fallback) {
  if (Array.isArray(raw) || (raw && typeof raw === 'object')) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function filterHeroActions(rawActions, permissions, options = {}) {
  const list = safeJsonParse(rawActions, []);
  if (!Array.isArray(list)) return [];
  const normPerms = normalizeRolePermissions(permissions);
  const role = String(options?.role || '').trim();
  const accessCtx = {
    permissions: normPerms || (permissions && typeof permissions === 'object' ? permissions : null),
    role,
    accessiblePaths: options?.accessiblePaths ?? null,
    accessiblePortals: options?.accessiblePortals ?? null,
    allAccessRoutes: options?.allAccessRoutes ?? null,
    currentPathname: options?.currentPathname ?? '',
  };
  const result = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    const path = typeof item.path === 'string' ? item.path.trim() : '';
    if (!label || !isSafeAppPath(path)) continue;
    if (item.requiredRole) {
      const allowedRoles = Array.isArray(item.requiredRole)
        ? item.requiredRole.map((r) => String(r || '').trim().toLowerCase()).filter(Boolean)
        : [String(item.requiredRole || '').trim().toLowerCase()].filter(Boolean);
      const normRole = role.toLowerCase();
      if (allowedRoles.length && !isAdminAccess(accessCtx.permissions, role) && (!normRole || !allowedRoles.includes(normRole))) {
        continue;
      }
    }
    const req = typeof item.requiredAction === 'string' ? item.requiredAction.trim() : '';
    if (req && !hasPermissionAction(accessCtx.permissions, req, { role })) continue;
    if (!isPathAccessible(path, accessCtx)) continue;
    result.push({
      label: label.slice(0, 48),
      path,
      primary: Boolean(item.primary),
    });
    if (result.length >= MAX_HERO_ACTIONS) break;
  }
  return result;
}

function parseKpiMetrics(rawMetrics) {
  const list = safeJsonParse(rawMetrics, []);
  if (!Array.isArray(list)) return [];
  const parsed = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    const collection = typeof item.collection === 'string' ? item.collection.trim() : '';
    if (!label || !SAFE_COLLECTION_RE.test(collection)) continue;
    let filterObj = {};
    if (item.filter) {
      const candidate = safeJsonParse(item.filter, null);
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) filterObj = candidate;
    }
    const color = typeof item.color === 'string' && SAFE_COLOR_RE.test(item.color.trim()) ? item.color.trim() : '#1677ff';
    const rawPath = typeof item.targetPath === 'string' ? item.targetPath.trim() : '';
    parsed.push({
      label: label.slice(0, 48),
      collection,
      filter: filterObj,
      color,
      targetPath: isSafeAppPath(rawPath) ? rawPath : null,
    });
    if (parsed.length >= MAX_KPI_METRICS) break;
  }
  return parsed;
}

async function fetchWorkflowTasks(api, { statusFilter = 'pending', pageSize = 8 } = {}) {
  if (!api?.request) return { items: [], total: 0 };
  const limit = Math.max(1, Math.min(25, Number(pageSize) || 8));
  const filter = statusFilter === 'pending' ? { status: 0 } : statusFilter === 'resolved' ? { status: { $ne: 0 } } : {};
  const res = await api.request({
    url: 'workflowManualTasks:listMine',
    method: 'get',
    params: {
      pageSize: limit,
      sort: ['-id'],
      appends: ['workflow', 'node', 'execution'],
      ...(Object.keys(filter).length ? { filter: JSON.stringify(filter) } : {}),
    },
  });
  const payload = res?.data;
  const items = Array.isArray(payload?.data) ? payload.data : [];
  const total = Number(payload?.meta?.count ?? items.length);
  return { items, total };
}

async function fetchParaVault(api, { paraSpace = 'all', search = '', page = 1, pageSize = 8 } = {}) {
  const limit = Math.max(1, Math.min(25, Number(pageSize) || 8));
  const currentPage = Math.max(1, Math.floor(Number(page) || 1));
  if (!api?.request) return { items: [], total: 0, page: currentPage, pageSize: limit, pluginDisabled: false };
  const andFilters = [{ active: true }, { status: 'active' }];
  if (paraSpace && paraSpace !== 'all') andFilters.push({ paraSpace });
  if (search && String(search).trim()) {
    const q = String(search).trim();
    andFilters.push({ $or: [{ code: { $includes: q } }, { title: { $includes: q } }, { summary: { $includes: q } }, { tags: { $includes: q } }] });
  }
  const filter = { $and: andFilters };
  try {
    const res = await api.request({
      url: 'latticeParaDocuments:list',
      method: 'get',
      params: { page: currentPage, pageSize: limit, sort: ['-id'], filter: JSON.stringify(filter) },
    });
    const payload = res?.data;
    const items = Array.isArray(payload?.data) ? payload.data : [];
    const total = Number(payload?.meta?.count ?? items.length);
    return { items, total, page: currentPage, pageSize: limit, pluginDisabled: false };
  } catch (err) {
    const status = Number(err?.response?.status ?? err?.status);
    if (status === 404 || status === 501) {
      return { items: [], total: 0, page: currentPage, pageSize: limit, pluginDisabled: true };
    }
    throw err;
  }
}

function isSafeMarkdownHref(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  if (isSafeAppPath(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function tryParseMarkdownLink(src, startIdx) {
  if (src[startIdx] !== '[') return null;
  let labelEnd = -1;
  for (let j = startIdx + 1; j < src.length; j += 1) {
    if (src[j] === '\n') return null;
    if (src[j] === ']') {
      labelEnd = j;
      break;
    }
  }
  if (labelEnd <= startIdx + 1 || src[labelEnd + 1] !== '(') return null;
  const urlStart = labelEnd + 2;
  let depth = 1;
  for (let k = urlStart; k < src.length; k += 1) {
    const ch = src[k];
    if (/\s/.test(ch)) return null;
    if (ch === '(') {
      depth += 1;
      if (depth > 32) return null;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        const href = src.slice(urlStart, k);
        if (!href) return null;
        return {
          label: src.slice(startIdx + 1, labelEnd),
          href,
          endIndex: k + 1,
        };
      }
    }
  }
  return null;
}

function findClosingBackticks(src, fromIdx, tickLen) {
  let scan = fromIdx;
  while (scan < src.length) {
    if (src[scan] === '`') {
      let run = 0;
      while (scan + run < src.length && src[scan + run] === '`') {
        run += 1;
      }
      if (run === tickLen) return scan;
      scan += run;
    } else {
      scan += 1;
    }
  }
  return -1;
}

function renderInlineMarkdown(h, text, keyPrefix = 'md') {
  const src = String(text ?? '');
  if (!src) return null;
  const parts = [];
  let textBuf = '';
  let pos = 0;
  let tokenIdx = 0;

  const flushText = () => {
    if (textBuf) {
      parts.push(textBuf);
      textBuf = '';
    }
  };

  while (pos < src.length) {
    const ch = src[pos];
    if (ch === '`') {
      let tickLen = 0;
      while (pos + tickLen < src.length && src[pos + tickLen] === '`') {
        tickLen += 1;
      }
      const closeIdx = findClosingBackticks(src, pos + tickLen, tickLen);
      if (closeIdx !== -1) {
        flushText();
        let codeContent = src.slice(pos + tickLen, closeIdx);
        if (codeContent.length >= 2 && codeContent.startsWith(' ') && codeContent.endsWith(' ') && codeContent.trim().length > 0) {
          codeContent = codeContent.slice(1, -1);
        }
        parts.push(h('code', {
          key: `${keyPrefix}-i-${tokenIdx++}`,
          style: {
            padding: '1px 4px',
            borderRadius: 4,
            background: '#e2e8f0',
            color: '#0f172a',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            fontSize: '0.92em',
          },
        }, codeContent));
        pos = closeIdx + tickLen;
        continue;
      }
      textBuf += src.slice(pos, pos + tickLen);
      pos += tickLen;
      continue;
    }

    if (ch === '[') {
      const link = tryParseMarkdownLink(src, pos);
      if (link) {
        flushText();
        const key = `${keyPrefix}-i-${tokenIdx++}`;
        const trimmedHref = link.href.trim();
        if (isSafeMarkdownHref(trimmedHref)) {
          const external = /^https?:\/\//i.test(trimmedHref);
          parts.push(h('a', {
            key,
            href: trimmedHref,
            ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}),
            style: { color: '#1d4ed8', textDecoration: 'underline' },
          }, link.label));
        } else {
          parts.push(h('span', { key, style: { color: '#475569' } }, link.label));
        }
        pos = link.endIndex;
        continue;
      }
    }

    if ((ch === '*' && src[pos + 1] === '*') || (ch === '_' && src[pos + 1] === '_')) {
      const marker = ch + ch;
      const nlIdx = src.indexOf('\n', pos + 2);
      const searchEnd = nlIdx === -1 ? src.length : nlIdx;
      const closeIdx = src.indexOf(marker, pos + 2);
      if (closeIdx !== -1 && closeIdx < searchEnd && closeIdx > pos + 2) {
        flushText();
        parts.push(h('strong', { key: `${keyPrefix}-i-${tokenIdx++}` }, src.slice(pos + 2, closeIdx)));
        pos = closeIdx + 2;
        continue;
      }
    }

    if ((ch === '*' && src[pos + 1] !== '*') || (ch === '_' && src[pos + 1] !== '_')) {
      const nlIdx = src.indexOf('\n', pos + 1);
      const searchEnd = nlIdx === -1 ? src.length : nlIdx;
      const closeIdx = src.indexOf(ch, pos + 1);
      if (closeIdx !== -1 && closeIdx < searchEnd && closeIdx > pos + 1) {
        flushText();
        parts.push(h('em', { key: `${keyPrefix}-i-${tokenIdx++}` }, src.slice(pos + 1, closeIdx)));
        pos = closeIdx + 1;
        continue;
      }
    }

    textBuf += ch;
    pos += 1;
  }

  flushText();
  return parts.length === 1 ? parts[0] : parts;
}

const MD_FENCE_OPEN_RE = /^(`{3,})([^`]*)$/;
const MD_HEADING_RE = /^(#{1,4})\s+(.+)$/;
const MD_UL_RE = /^\s*[-*+]\s+/;
const MD_OL_RE = /^\s*\d+\.\s+/;

function renderSafeMarkdown(React, markdownText) {
  if (!React?.createElement) return null;
  const raw = String(markdownText ?? '').replace(/\r\n?/g, '\n').trim();
  if (!raw) return null;
  const h = React.createElement;
  const lines = raw.split('\n');
  const blocks = [];
  let i = 0;
  let bIdx = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const fenceMatch = MD_FENCE_OPEN_RE.exec(trimmed);
    if (fenceMatch) {
      const fenceLen = fenceMatch[1].length;
      const closeFenceRe = new RegExp(`^\`{${fenceLen},}\\s*$`);
      const codeLines = [];
      i += 1;
      while (i < lines.length && !closeFenceRe.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(h('pre', {
        key: `md-pre-${bIdx++}`,
        style: {
          margin: '4px 0',
          padding: '8px 10px',
          borderRadius: 6,
          background: '#0f172a',
          color: '#f8fafc',
          overflowX: 'auto',
          fontSize: 11,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        },
      }, h('code', null, codeLines.join('\n'))));
      continue;
    }

    const headingMatch = MD_HEADING_RE.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const tag = `h${level}`;
      const sizeMap = { 1: 15, 2: 14, 3: 13, 4: 12 };
      const key = `md-h-${bIdx++}`;
      blocks.push(h(tag, {
        key,
        style: { margin: '6px 0 3px', fontSize: sizeMap[level] || 13, fontWeight: 700, color: '#0f172a' },
      }, renderInlineMarkdown(h, headingMatch[2], key)));
      i += 1;
      continue;
    }

    if (MD_UL_RE.test(line)) {
      const items = [];
      while (i < lines.length && MD_UL_RE.test(lines[i])) {
        const itemText = lines[i].replace(MD_UL_RE, '');
        const itemKey = `md-ul-${bIdx}-${items.length}`;
        items.push(h('li', { key: itemKey, style: { marginBottom: 2 } }, renderInlineMarkdown(h, itemText, itemKey)));
        i += 1;
      }
      blocks.push(h('ul', {
        key: `md-ul-${bIdx++}`,
        style: { margin: '4px 0', paddingLeft: 18 },
      }, ...items));
      continue;
    }

    if (MD_OL_RE.test(line)) {
      const items = [];
      while (i < lines.length && MD_OL_RE.test(lines[i])) {
        const itemText = lines[i].replace(MD_OL_RE, '');
        const itemKey = `md-ol-${bIdx}-${items.length}`;
        items.push(h('li', { key: itemKey, style: { marginBottom: 2 } }, renderInlineMarkdown(h, itemText, itemKey)));
        i += 1;
      }
      blocks.push(h('ol', {
        key: `md-ol-${bIdx++}`,
        style: { margin: '4px 0', paddingLeft: 20 },
      }, ...items));
      continue;
    }

    const paraLines = [];
    paraLines.push(lines[i]);
    i += 1;
    while (
      i < lines.length
      && lines[i].trim()
      && !MD_FENCE_OPEN_RE.test(lines[i].trim())
      && !MD_HEADING_RE.test(lines[i].trim())
      && !MD_UL_RE.test(lines[i])
      && !MD_OL_RE.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    const pKey = `md-p-${bIdx++}`;
    const children = [];
    paraLines.forEach((pLine, idx) => {
      if (idx > 0) children.push(h('br', { key: `${pKey}-br-${idx}` }));
      children.push(renderInlineMarkdown(h, pLine, `${pKey}-l-${idx}`));
    });
    blocks.push(h('p', {
      key: pKey,
      style: { margin: '3px 0', lineHeight: 1.55 },
    }, ...children));
  }

  return h('div', { style: { display: 'grid', gap: 4 } }, ...blocks);
}

async function fetchParaSummary(api) {
  if (!api?.request) return { organizationId: null, organizations: [] };
  try {
    const res = await api.request({ url: 'latticePara:summary', method: 'get' });
    const data = res?.data?.data || res?.data || {};
    return {
      organizationId: data.organizationId ?? null,
      organizations: Array.isArray(data.organizations) ? data.organizations : [],
    };
  } catch {
    return { organizationId: null, organizations: [] };
  }
}

function inferPortalSlugFromLocation(pathname) {
  const clean = String(pathname || '').split('?')[0].split('#')[0].trim().toLowerCase();
  if (!clean) return '';
  const portalMatch = clean.match(/\/p\/([a-z0-9_-]+)/);
  if (portalMatch && portalMatch[1]) return portalMatch[1];
  if (clean.includes('/admin/dxos-studio') || clean.includes('/admin/settings/dxos-')) return 'admin-studio';
  return '';
}

async function fetchPortalAgents(api, { portalSlug = '', includeStarterPersonas = false } = {}) {
  if (!api?.request) return { pluginDisabled: true, hasEmployeesField: false, employees: [] };
  try {
    const params = {
      ...(portalSlug ? { portalSlug } : {}),
      ...(includeStarterPersonas ? { includeStarterPersonas: true } : {}),
    };
    const res = await api.request({
      url: 'dxosAi:portalAgents',
      method: 'get',
      params,
      skipNotify: true,
    });
    const data = res?.data?.data ?? res?.data ?? {};
    const hasEmployeesField = Boolean(data && typeof data === 'object' && !Array.isArray(data) && Array.isArray(data.employees));
    return {
      pluginDisabled: false,
      hasEmployeesField,
      employees: hasEmployeesField ? data.employees : [],
    };
  } catch {
    return { pluginDisabled: true, hasEmployeesField: false, employees: [] };
  }
}

const roleCheckCache = new WeakMap();
const portalsAccessibleCache = new WeakMap();
const portalAgentsCache = new WeakMap();

function makeAccessCacheKey(api, role) {
  return `${resolveClientAuthToken(api)}:${String(role || api?.auth?.role || '').trim()}`;
}

async function fetchRolePermissionsCached(api, role = '') {
  if (!api || typeof api.request !== 'function') return null;
  if (typeof api?.auth?.getToken === 'function' && !resolveClientAuthToken(api)) return null;
  const cacheKey = makeAccessCacheKey(api, role);
  const cached = roleCheckCache.get(api);
  if (cached && cached.key === cacheKey) {
    if (cached.settled) return cached.value;
    if (cached.promise) return cached.promise;
  }
  const promise = Promise.resolve(
    api.request({ url: 'roles:check', method: 'get', skipNotify: true }),
  ).then((res) => {
    const parsed = normalizeRolePermissions(res?.data?.data ?? res?.data ?? null);
    roleCheckCache.set(api, { key: cacheKey, settled: true, value: parsed });
    return parsed;
  }).catch(() => {
    if (roleCheckCache.get(api)?.promise === promise) roleCheckCache.delete(api);
    return null;
  });
  roleCheckCache.set(api, { key: cacheKey, settled: false, promise });
  return promise;
}

async function fetchAccessiblePortalsCached(api, role = '') {
  if (!api || typeof api.request !== 'function') return null;
  if (typeof api?.auth?.getToken === 'function' && !resolveClientAuthToken(api)) return null;
  const cacheKey = makeAccessCacheKey(api, role);
  const cached = portalsAccessibleCache.get(api);
  if (cached && cached.key === cacheKey) {
    if (cached.settled) return cached.value;
    if (cached.promise) return cached.promise;
  }
  const promise = Promise.resolve(
    api.request({ url: 'latticePortals:listAccessible', method: 'get', skipNotify: true }),
  ).then((res) => {
    const raw = res?.data?.data ?? res?.data;
    const valid = Array.isArray(raw) && raw.every((p) => p && typeof p === 'object');
    const value = valid ? raw : null;
    portalsAccessibleCache.set(api, { key: cacheKey, settled: true, value });
    return value;
  }).catch(() => {
    if (portalsAccessibleCache.get(api)?.promise === promise) portalsAccessibleCache.delete(api);
    return null;
  });
  portalsAccessibleCache.set(api, { key: cacheKey, settled: false, promise });
  return promise;
}

async function fetchPortalAgentsCached(api, role = '', { portalSlug = '', includeStarterPersonas = true } = {}) {
  if (!api || typeof api.request !== 'function') {
    return { loaded: false, pluginDisabled: false, hasEmployeesField: false, allowedUsernames: new Set(), employees: [] };
  }
  if (typeof api?.auth?.getToken === 'function' && !resolveClientAuthToken(api)) {
    return { loaded: false, pluginDisabled: false, hasEmployeesField: false, allowedUsernames: new Set(), employees: [] };
  }
  const cacheKey = `${makeAccessCacheKey(api, role)}:${portalSlug}:${includeStarterPersonas ? '1' : '0'}`;
  const cached = portalAgentsCache.get(api);
  if (cached && cached.key === cacheKey) {
    if (cached.settled) return cached.value;
    if (cached.promise) return cached.promise;
  }
  const promise = fetchPortalAgents(api, { portalSlug, includeStarterPersonas }).then((res) => {
    const allowedUsernames = new Set(
      (Array.isArray(res.employees) ? res.employees : [])
        .map((e) => String(e?.username || '').trim().toLowerCase())
        .filter(Boolean),
    );
    const value = {
      loaded: true,
      pluginDisabled: Boolean(res.pluginDisabled),
      hasEmployeesField: Boolean(res.hasEmployeesField),
      allowedUsernames,
      employees: res.employees,
    };
    portalAgentsCache.set(api, { key: cacheKey, settled: true, value });
    return value;
  }).catch(() => {
    if (portalAgentsCache.get(api)?.promise === promise) portalAgentsCache.delete(api);
    return { loaded: false, pluginDisabled: false, hasEmployeesField: false, allowedUsernames: new Set(), employees: [] };
  });
  portalAgentsCache.set(api, { key: cacheKey, settled: false, promise });
  return promise;
}

function useDxosAccessContext(client, React, api, app, { loadAgents = false, loadPortals = true } = {}) {
  const userCtx = typeof client?.useCurrentUserContext === 'function' ? client.useCurrentUserContext() : null;
  const uiPerms = typeof client?.useUIConfigurationPermissions === 'function' ? client.useUIConfigurationPermissions() : null;
  const aclCtx = typeof client?.useACL === 'function' ? client.useACL() : null;
  const routesCtx = typeof client?.useAllAccessDesktopRoutes === 'function' ? client.useAllAccessDesktopRoutes() : null;

  const role = String(userCtx?.data?.currentRole || api?.auth?.role || app?.apiClient?.auth?.role || '').trim();
  const [liveState, setLiveState] = React.useState(() => ({
    roleCheckPerms: null,
    accessiblePortals: null,
    portalAgents: null,
  }));

  if (typeof React?.useEffect === 'function') {
    React.useEffect(() => {
      if (!api || typeof api.request !== 'function') return undefined;
      if (typeof api?.auth?.getToken === 'function' && !resolveClientAuthToken(api)) return undefined;
      let active = true;
      Promise.resolve().then(() => {
        if (!active) return null;
        return Promise.all([
          fetchRolePermissionsCached(api, role),
          loadPortals ? fetchAccessiblePortalsCached(api, role) : Promise.resolve(null),
          loadAgents ? fetchPortalAgentsCached(api, role, { includeStarterPersonas: true }) : Promise.resolve(null),
        ]);
      }).then((results) => {
        if (!active || !results) return;
        const [roleCheckPerms, rawPortals, portalAgents] = results;
        const hasSignal = Boolean(
          roleCheckPerms
          || uiPerms
          || aclCtx
          || role
          || (Array.isArray(rawPortals) && rawPortals.length > 0),
        );
        const accessiblePortals = Array.isArray(rawPortals) && hasSignal ? rawPortals : null;
        setLiveState((prev) => {
          if (
            computePermissionsKey(prev.roleCheckPerms) === computePermissionsKey(roleCheckPerms)
            && serializePortalsKey(prev.accessiblePortals) === serializePortalsKey(accessiblePortals)
            && serializeAgentsKey(prev.portalAgents) === serializeAgentsKey(portalAgents)
          ) {
            return prev;
          }
          return { roleCheckPerms, accessiblePortals, portalAgents };
        });
      }).catch(() => {});
      return () => { active = false; };
    }, [api, role, loadAgents, loadPortals]);
  }

  const permCacheRef = typeof React?.useRef === 'function'
    ? React.useRef({ key: '', value: null })
    : null;
  const rawMergedPerms = mergeDxosPermissions(aclCtx, uiPerms, liveState.roleCheckPerms);
  const permKey = computePermissionsKey(rawMergedPerms);
  const permissions = typeof React?.useMemo === 'function'
    ? React.useMemo(() => {
        if (permCacheRef) {
          if (permCacheRef.current.key !== permKey) {
            permCacheRef.current = { key: permKey, value: rawMergedPerms };
          }
          return permCacheRef.current.value;
        }
        return rawMergedPerms;
      }, [permKey])
    : rawMergedPerms;

  const rawRoutes = Array.isArray(routesCtx?.allAccessRoutes) ? routesCtx.allAccessRoutes : null;
  const routesKey = rawRoutes
    ? rawRoutes.map((r) => (typeof r === 'string' ? r : `${r?.path || r?.route || ''}|${r?.type || ''}`)).join(';')
    : 'null';
  const allAccessRoutes = typeof React?.useMemo === 'function'
    ? React.useMemo(() => rawRoutes, [routesKey])
    : rawRoutes;

  const currentPathname = typeof window !== 'undefined' && window?.location ? String(window.location.pathname || '') : '';
  const aiUnavailable = Boolean(
    app && app.flowEngine && app.flowEngine.context && (!app.flowEngine.context.ai || typeof app.flowEngine.context.ai.triggerTask !== 'function'),
  );
  const isReadOnly = isReadOnlyRole(role);
  const isAdmin = isAdminAccess(permissions, role);
  const hasAuthoritativeAcl = Boolean(permissions?._hasAuthoritativeDataAcl);

  const buildAccessResult = () => ({
    role,
    permissions,
    hasAuthoritativeAcl,
    isReadOnly,
    isAdmin,
    accessiblePortals: liveState.accessiblePortals,
    allAccessRoutes,
    portalAgents: liveState.portalAgents,
    aiUnavailable,
    currentPathname,
  });

  return typeof React?.useMemo === 'function'
    ? React.useMemo(buildAccessResult, [
        role,
        permissions,
        hasAuthoritativeAcl,
        isReadOnly,
        isAdmin,
        liveState.accessiblePortals,
        allAccessRoutes,
        liveState.portalAgents,
        aiUnavailable,
        currentPathname,
      ])
    : buildAccessResult();
}

async function triggerDxosAgent(appOrFlowEngine, { aiEmployee, prompt, blockTitle = '', portalSlug = '' } = {}) {
  const aiCtx = appOrFlowEngine?.flowEngine?.context?.ai || appOrFlowEngine?.context?.ai;
  if (!aiCtx || typeof aiCtx.triggerTask !== 'function' || !aiEmployee || !prompt) {
    return { triggered: false, reason: 'ai_unavailable' };
  }
  const prefix = [blockTitle ? `Ngữ cảnh block: ${blockTitle}` : '', portalSlug ? `Portal: /p/${portalSlug}` : '']
    .filter(Boolean)
    .join(' · ');
  await aiCtx.triggerTask({
    aiEmployee,
    tasks: [{ type: 'text', text: prefix ? `[${prefix}]\n${prompt}` : String(prompt) }],
    open: true,
  });
  return { triggered: true, aiEmployee };
}

function createAgentStripElement(React, { employees = [], onRunPrompt } = {}) {
  if (!React?.createElement || !Array.isArray(employees) || !employees.length) return null;
  const h = React.createElement;
  const chips = [];
  for (const emp of employees) {
    const prompts = Array.isArray(emp.quickPrompts) && emp.quickPrompts.length
      ? emp.quickPrompts
      : [{ label: `Hỏi ${emp.nickname || emp.username}`, prompt: `Hỗ trợ tôi tại không gian làm việc hiện tại.` }];
    for (let idx = 0; idx < prompts.length; idx += 1) {
      const qp = prompts[idx];
      chips.push(h('button', {
        key: `${emp.username}:${idx}`,
        type: 'button',
        title: `${emp.nickname || emp.username}: ${qp.prompt}`,
        onClick: () => typeof onRunPrompt === 'function' && onRunPrompt(emp, qp),
        style: {
          padding: '4px 10px',
          borderRadius: 999,
          border: '1px solid #dbeafe',
          background: '#eff6ff',
          color: '#1677ff',
          fontSize: 12,
          fontWeight: 600,
          cursor: 'pointer',
        },
      }, `AI · ${qp.label}`));
    }
  }
  if (!chips.length) return null;
  return h('div', {
    'data-testid': 'dxos-block-agent-strip',
    style: { marginTop: 12, paddingTop: 10, borderTop: '1px dashed #e2e8f0', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  },
    h('span', { style: { fontSize: 11, fontWeight: 700, color: '#1677ff' } }, 'Trợ lý AI ngữ cảnh:'),
    ...chips,
  );
}

function triggerBase64Download(contentBase64, mimeType, filename) {
  if (
    typeof document === 'undefined'
    || typeof document.createElement !== 'function'
    || typeof Blob === 'undefined'
    || typeof URL === 'undefined'
    || typeof URL.createObjectURL !== 'function'
    || typeof atob !== 'function'
  ) {
    return { downloaded: false, reason: 'browser_unavailable' };
  }
  const cleanB64 = String(contentBase64 || '').replace(/\s+/g, '');
  if (!cleanB64) {
    return { downloaded: false, reason: 'empty_content' };
  }
  const safeFilename = String(filename || 'export').replace(/[\\/:*?"<>|\r\n\0]/g, '_') || 'export';
  const binary = atob(cleanB64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'application/octet-stream' });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  try {
    anchor.href = objectUrl;
    anchor.download = safeFilename;
    if (anchor.style) anchor.style.display = 'none';
    if (document.body && typeof document.body.appendChild === 'function') {
      document.body.appendChild(anchor);
    }
    if (typeof anchor.click === 'function') {
      anchor.click();
    }
  } finally {
    if (document.body && typeof document.body.removeChild === 'function') {
      try { document.body.removeChild(anchor); } catch {}
    }
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
  return { downloaded: true, filename: safeFilename };
}

async function requestAndDownloadExport(api, { collection, format = 'csv', fields = null, filter = null } = {}) {
  if (!api?.request || !SAFE_COLLECTION_RE.test(String(collection || ''))) {
    return { ok: false, meta: null, download: { downloaded: false, reason: 'invalid_request' } };
  }
  const res = await api.request({
    url: 'dxosBlocks:exportReport',
    method: 'post',
    data: {
      collection,
      format,
      ...(Array.isArray(fields) && fields.length ? { fields } : {}),
      ...(filter && typeof filter === 'object' ? { filter } : {}),
    },
  });
  const meta = res?.data?.data || res?.data || {};
  let download = { downloaded: false, reason: 'no_content' };
  if (meta.contentBase64) {
    download = triggerBase64Download(
      meta.contentBase64,
      meta.mimeType,
      meta.filename || `${collection}.${format}`,
    );
  }
  return { ok: true, meta, download };
}

const collectionsMetaListeners = new Set();

function resolveClientAuthToken(api) {
  if (!api) return '';
  try {
    const t = typeof api.auth?.getToken === 'function' ? api.auth.getToken() : '';
    if (typeof t === 'string' && t.trim()) return t.trim();
  } catch {}
  try {
    const t = api.auth?.token;
    if (typeof t === 'string' && t.trim()) return t.trim();
  } catch {}
  try {
    if (typeof window !== 'undefined' && window?.localStorage && typeof window.localStorage.getItem === 'function') {
      const t = window.localStorage.getItem('NOCOBASE_TOKEN');
      if (typeof t === 'string' && t.trim()) return t.trim();
    } else if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const t = localStorage.getItem('NOCOBASE_TOKEN');
      if (typeof t === 'string' && t.trim()) return t.trim();
    }
  } catch {}
  return '';
}

function subscribeCollectionsMeta(listener) {
  if (typeof listener !== 'function') return () => {};
  collectionsMetaListeners.add(listener);
  return () => {
    collectionsMetaListeners.delete(listener);
  };
}

async function fetchCollectionsMeta(api) {
  if (!api?.request) return [];
  try {
    const res = await api.request({
      url: 'dxosBlocks:collectionsMeta',
      method: 'get',
      skipNotify: true,
    });
    const list = res?.data?.data?.collections ?? res?.data?.collections ?? [];
    const cols = Array.isArray(list) ? list : [];
    for (const fn of [...collectionsMetaListeners]) {
      try { fn(cols); } catch {}
    }
    return cols;
  } catch {
    return [];
  }
}

function inferCollectionFieldsMeta(collectionMeta) {
  const fields = Array.isArray(collectionMeta?.fields) ? collectionMeta.fields : [];
  const byLower = new Map();
  for (const f of fields) {
    if (!f || !f.name) continue;
    byLower.set(String(f.name).toLowerCase(), f);
  }

  let statusFieldObj = null;
  for (const cand of ['status', 'stage', 'state', 'workflowstatus']) {
    if (byLower.has(cand)) {
      statusFieldObj = byLower.get(cand);
      break;
    }
  }
  if (!statusFieldObj) {
    statusFieldObj = fields.find((f) => Array.isArray(f?.enumValues) && f.enumValues.length > 0)
      || fields.find((f) => f?.interface === 'select' || f?.type === 'enum')
      || null;
  }
  const statusField = statusFieldObj?.name || 'status';

  const rawEnums = Array.isArray(statusFieldObj?.enumValues) ? statusFieldObj.enumValues : [];
  const stages = [];
  const seenStages = new Set();
  for (const item of rawEnums) {
    const value = item && typeof item === 'object' ? String(item.value ?? item.label ?? '').trim() : String(item ?? '').trim();
    const label = item && typeof item === 'object' ? String(item.label ?? item.value ?? '').trim() : value;
    if (!value || seenStages.has(value)) continue;
    seenStages.add(value);
    stages.push({ value, label: label || value });
  }

  const preferredBusinessDates = ['dueDate', 'scheduledAt', 'startDate', 'expiryDate', 'submittedAt'];
  const dateFields = [];
  const seenDates = new Set();
  for (const pref of preferredBusinessDates) {
    const hit = byLower.get(pref.toLowerCase());
    if (hit && !seenDates.has(hit.name)) {
      seenDates.add(hit.name);
      dateFields.push(hit.name);
    }
  }
  for (const f of fields) {
    if (!f?.name || seenDates.has(f.name) || f.name === 'createdAt' || f.name === 'updatedAt') continue;
    const t = String(f.type || '').toLowerCase();
    const iface = String(f.interface || '').toLowerCase();
    if (['date', 'datetime'].includes(t) || ['datetime', 'date'].includes(iface)) {
      seenDates.add(f.name);
      dateFields.push(f.name);
    }
  }
  const createdAtField = byLower.get('createdat');
  if (createdAtField && !seenDates.has(createdAtField.name)) {
    seenDates.add(createdAtField.name);
    dateFields.push(createdAtField.name);
  }
  for (const fallbackDate of [...preferredBusinessDates, 'createdAt']) {
    if (!seenDates.has(fallbackDate)) {
      seenDates.add(fallbackDate);
      dateFields.push(fallbackDate);
    }
  }

  let titleFieldObj = null;
  for (const cand of ['title', 'name', 'subject', 'summary', 'productname', 'label']) {
    if (byLower.has(cand)) {
      titleFieldObj = byLower.get(cand);
      break;
    }
  }
  if (!titleFieldObj) {
    titleFieldObj = fields.find((f) => {
      if (!f?.name) return false;
      const lower = String(f.name).toLowerCase();
      if (f.name === statusField || ['id', 'code', 'lotcode', 'organizationid'].includes(lower)) return false;
      const t = String(f.type || '').toLowerCase();
      return t === 'string' || t === 'text';
    }) || byLower.get('code') || byLower.get('lotcode') || null;
  }
  const titleField = titleFieldObj?.name || 'name';

  const latCand = ['lat', 'latitude', 'geolat', 'y'];
  const lngCand = ['lng', 'lon', 'longitude', 'geolng', 'x'];
  const latFieldObj = latCand.map((c) => byLower.get(c)).find(Boolean)
    || fields.find((f) => /(?:^|_)(?:lat|latitude)$|(?:geo|gps|coord|pos)lat$/i.test(String(f?.name || '')))
    || null;
  const lngFieldObj = lngCand.map((c) => byLower.get(c)).find(Boolean)
    || fields.find((f) => /(?:^|_)(?:lng|lon|longitude)$|(?:geo|gps|coord|pos)(?:lng|lon)$/i.test(String(f?.name || '')))
    || null;

  return {
    statusField,
    stages,
    dateFields,
    titleField,
    latField: latFieldObj?.name || null,
    lngField: lngFieldObj?.name || null,
  };
}

const NUMERIC_FIELD_TYPES = new Set(['integer', 'float', 'double', 'decimal', 'number', 'bigint']);
const NUMERIC_FIELD_INTERFACES = new Set(['number', 'integer', 'percent', 'float']);
const BI_BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const BI_SENSITIVE_FIELD_RE = /password|secret|token|apikey|api_key|privatekey|hash|salt|embedding|searchvector/i;
const BI_VIRTUAL_OR_ASSOC_TYPES = new Set(['virtual', 'hasmany', 'belongstomany', 'hasone', 'belongsto', 'password', 'encryption']);

function isNumericCollectionField(field) {
  if (!field || typeof field !== 'object') return false;
  const ftype = String(field.type || '').trim().toLowerCase();
  if (NUMERIC_FIELD_TYPES.has(ftype)) return true;
  if (ftype === 'formula') {
    const dataType = String(field.dataType || field.options?.dataType || '').trim().toLowerCase();
    const iface = String(field.interface || field.options?.interface || '').trim().toLowerCase();
    return NUMERIC_FIELD_TYPES.has(dataType) || NUMERIC_FIELD_INTERFACES.has(iface);
  }
  return false;
}

const BI_FIELD_VI_LABELS = {
  id: 'Mã định danh (ID)',
  organizationId: 'Mã tổ chức',
  status: 'Trạng thái',
  state: 'Trạng thái',
  code: 'Mã chứng từ',
  lotCode: 'Mã lô hàng',
  name: 'Tên hiển thị',
  title: 'Tiêu đề',
  description: 'Mô tả',
  summary: 'Tóm tắt',
  category: 'Danh mục',
  region: 'Khu vực',
  priority: 'Mức ưu tiên',
  severity: 'Mức nghiêm trọng',
  sku: 'Mã SKU',
  productName: 'Tên sản phẩm',
  unit: 'Đơn vị tính',
  quantity: 'Số lượng',
  qtyOnHand: 'Tồn kho thực tế',
  qtyReserved: 'Đã giữ chỗ',
  qtyAvailable: 'Tồn khả dụng',
  amount: 'Số tiền',
  totalAmount: 'Tổng tiền',
  mktCelsius: 'Nhiệt độ MKT (°C)',
  expiryDate: 'Hạn sử dụng',
  dueDate: 'Hạn xử lý',
  scheduledAt: 'Thời gian dự kiến',
  submittedAt: 'Ngày trình duyệt',
  cancelledAt: 'Ngày hủy',
  createdAt: 'Ngày tạo',
  updatedAt: 'Ngày cập nhật',
  version: 'Phiên bản',
  active: 'Đang hoạt động',
  amendmentNo: 'Số lần điều chỉnh',
  amendedFromId: 'Điều chỉnh từ chứng từ ID',
  requesterId: 'ID Người yêu cầu',
  assigneeId: 'ID Người xử lý',
  departmentId: 'ID Phòng ban',
  locationId: 'ID Địa điểm',
  assetId: 'ID Tài sản',
  custodianId: 'ID Người quản lý',
  ownerId: 'ID Chủ sở hữu',
  handlerId: 'ID Người phụ trách',
  driverId: 'ID Tài xế',
  createdById: 'ID Người tạo',
  updatedById: 'ID Người cập nhật',
  orderId: 'ID Đơn hàng',
  lotId: 'ID Lô hàng',
  paraSpace: 'Phân vùng P.A.R.A.',
  targetCollection: 'Phân hệ đích',
  targetRecordId: 'ID Bản ghi đích',
};

function formatBiFieldLabel(fieldName, rawTitle = '') {
  const name = String(fieldName || '').trim();
  const title = String(rawTitle || '').trim();
  if (!name) return title || '';
  if (title && title !== name) return `${title} (${name})`;
  if (Object.hasOwn(BI_FIELD_VI_LABELS, name)) return BI_FIELD_VI_LABELS[name];
  return name;
}

function extractBiFieldOptions(collectionMeta, { numericOnly = false } = {}) {
  const fields = Array.isArray(collectionMeta?.fields) ? collectionMeta.fields : [];
  const out = [];
  const seen = new Set();
  for (const f of fields) {
    if (!f || typeof f !== 'object') continue;
    const name = String(f.name || '').trim();
    if (!name || BI_BLOCKED_KEYS.has(name) || name.startsWith('__') || name.startsWith('$') || name.includes('.') || seen.has(name)) {
      continue;
    }
    if (BI_SENSITIVE_FIELD_RE.test(name)) continue;
    const ftype = String(f.type || 'string').trim().toLowerCase();
    if (BI_VIRTUAL_OR_ASSOC_TYPES.has(ftype)) continue;
    if (numericOnly && !isNumericCollectionField(f)) continue;
    seen.add(name);
    out.push({
      value: name,
      label: formatBiFieldLabel(name, f.title),
      type: f.type || 'string',
    });
  }
  return out;
}

const STATUS_META_MAP = {
  draft: { label: 'Bản nháp', bg: '#f1f5f9', color: '#334155', border: '#cbd5e1' },
  submitted: { label: 'Đã gửi', bg: '#dbeafe', color: '#1d4ed8', border: '#93c5fd' },
  hold_mkt: { label: 'Tạm giữ MKT', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  quarantined: { label: 'Cách ly QA', bg: '#ffedd5', color: '#9a3412', border: '#fdba74' },
  proposed: { label: 'Đề xuất AI', bg: '#eef2ff', color: '#4338ca', border: '#c7d2fe' },
  manager_approval: { label: 'Chờ quản lý duyệt', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  synced: { label: 'Đã đồng bộ', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  open: { label: 'Đang mở', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  pending: { label: 'Chờ xử lý', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  critical: { label: 'Nghiêm trọng', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  high: { label: 'Cao', bg: '#ffedd5', color: '#9a3412', border: '#fdba74' },
  medium: { label: 'Trung bình', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  low: { label: 'Thấp', bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc' },
  approved: { label: 'Đã duyệt', bg: '#dcfce7', color: '#166534', border: '#86efac' },
  preparing: { label: 'Đang chuẩn bị', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  ready_for_dispatch: { label: 'Sẵn sàng điều phối', bg: '#e0e7ff', color: '#3730a3', border: '#a5b4fc' },
  in_transit: { label: 'Đang vận chuyển', bg: '#dbeafe', color: '#1d4ed8', border: '#93c5fd' },
  rejected: { label: 'Từ chối', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  completed: { label: 'Hoàn tất', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  issued: { label: 'Đã xuất kho', bg: '#e0e7ff', color: '#3730a3', border: '#a5b4fc' },
  in_progress: { label: 'Đang xử lý', bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc' },
  cancelled: { label: 'Đã hủy', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  available: { label: 'Sẵn sàng', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  released: { label: 'Đã mở khóa QA', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  reserved: { label: 'Đã giữ chỗ', bg: '#dbeafe', color: '#1d4ed8', border: '#93c5fd' },
  depleted: { label: 'Đã xuất hết', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  expired: { label: 'Hết hạn', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  reviewed: { label: 'Đã xem xét', bg: '#dcfce7', color: '#166534', border: '#86efac' },
  pending_hitl: { label: 'Chờ duyệt HITL', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  dispatched: { label: 'Đã gửi lệnh', bg: '#dbeafe', color: '#1d4ed8', border: '#93c5fd' },
  acked: { label: 'Đã xác nhận', bg: '#e0e7ff', color: '#3730a3', border: '#a5b4fc' },
  failed: { label: 'Thất bại', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  active: { label: 'Đang hoạt động', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  inactive: { label: 'Ngừng hoạt động', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  acknowledged: { label: 'Đã tiếp nhận', bg: '#dbeafe', color: '#1d4ed8', border: '#93c5fd' },
  closed: { label: 'Đã đóng', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  resolved: { label: 'Đã xử lý', bg: '#dcfce7', color: '#166534', border: '#86efac' },
  ok: { label: 'Đạt chuẩn', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  online: { label: 'Trực tuyến', bg: '#dcfce7', color: '#166534', border: '#86efac' },
  offline: { label: 'Ngoại tuyến', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  not_synced: { label: 'Chưa đồng bộ', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  unconfigured: { label: 'Chưa cấu hình', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  ready: { label: 'Sẵn sàng', bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc' },
};

function getStatusMeta(rawStatus, fallbackLabel = '') {
  const key = String(rawStatus ?? '').trim().toLowerCase();
  if (key && Object.hasOwn(STATUS_META_MAP, key)) {
    return { value: key, ...STATUS_META_MAP[key] };
  }
  const cleanRaw = String(rawStatus ?? '').trim();
  return {
    value: key,
    label: fallbackLabel || cleanRaw || 'Chưa xác định',
    bg: '#f1f5f9',
    color: '#334155',
    border: '#cbd5e1',
  };
}

function formatStatusLabel(rawStatus, fallbackLabel = '') {
  return getStatusMeta(rawStatus, fallbackLabel).label;
}

function stripDevBracketTags(rawTitle) {
  return String(rawTitle ?? '')
    .replace(/\s*\[(?:D|P|W|H|I|AI\s+Studio|AI|BI)\]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const COLLECTION_DISPLAY_NAMES = {
  latticeRequests: 'Yêu cầu mua sắm',
  latticeOrders: 'Đơn Logistics',
  latticeOrderLines: 'Dòng đơn hàng',
  latticeServiceTickets: 'Phiếu dịch vụ nội bộ',
  latticeAssets: 'Tài sản & Thiết bị',
  latticeLocations: 'Địa điểm & Kho trạm',
  latticeDepartments: 'Phòng ban',
  latticeIncidentCases: 'Sự cố IoT',
  latticeParaDocuments: 'Tài liệu P.A.R.A.',
  latticeStockLots: 'Lô kho lạnh',
  latticeAgentProposals: 'Đề xuất AI',
  latticeEpodRecords: 'Chứng từ ePOD',
  latticeOrganizations: 'Tổ chức',
};

function formatCollectionDisplayName(rawCollection, customTitle = '') {
  const name = String(rawCollection ?? '').trim();
  const title = String(customTitle ?? '').trim();
  if (title && title !== name) return title;
  if (name && Object.hasOwn(COLLECTION_DISPLAY_NAMES, name)) {
    return COLLECTION_DISPLAY_NAMES[name];
  }
  return name || 'Bản ghi';
}

function formatCompactIdentifier(rawVal, { prefixLen = 10, suffixLen = 6 } = {}) {
  const text = String(rawVal ?? '').trim();
  if (!text) return '—';
  const urnMatch = /^urn:ngsi-ld:([A-Za-z0-9_-]+):([A-Za-z0-9_-]+):native:(\d+)$/.exec(text);
  if (urnMatch) {
    return `${urnMatch[1]}:${urnMatch[2]}:#${urnMatch[3]}`;
  }
  if (text.length <= prefixLen + suffixLen + 3) return text;
  return `${text.slice(0, prefixLen)}…${text.slice(-suffixLen)}`;
}

function createCompactIdBadge(React, rawVal, { labelPrefix = '', testId = '', prefixLen = 10, suffixLen = 6 } = {}) {
  if (!React?.createElement || !rawVal) return null;
  const full = String(rawVal).trim();
  if (!full) return null;
  const h = React.createElement;
  const shortText = formatCompactIdentifier(full, { prefixLen, suffixLen });
  const canCopy = typeof navigator !== 'undefined' && typeof navigator?.clipboard?.writeText === 'function';
  return h('span', {
    ...(testId ? { 'data-testid': testId } : {}),
    title: full,
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: 4,
      maxWidth: '100%',
      padding: '2px 7px',
      borderRadius: 6,
      border: '1px solid #e2e8f0',
      background: '#f8fafc',
      color: '#334155',
      fontSize: 11,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontVariantNumeric: 'tabular-nums',
      verticalAlign: 'middle',
      overflow: 'hidden',
    },
  },
    labelPrefix ? h('span', { style: { fontWeight: 700, color: '#475569', flexShrink: 0 } }, `${labelPrefix}:`) : null,
    h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, shortText),
    canCopy ? h('button', {
      type: 'button',
      title: `Sao chép ${full}`,
      'aria-label': `Sao chép ${labelPrefix || 'mã định danh'}`,
      onClick: (e) => {
        e?.stopPropagation?.();
        try { navigator.clipboard.writeText(full); } catch {}
      },
      style: {
        border: 'none',
        background: 'transparent',
        color: '#1677ff',
        fontSize: 10,
        fontWeight: 700,
        cursor: 'pointer',
        padding: '0 2px',
        flexShrink: 0,
      },
    }, 'Sao chép') : null,
  );
}

module.exports = {
  SAFE_COLLECTION_RE,
  CUSTOM_COLLECTION_RE,
  READ_ONLY_ROLES,
  ADMIN_ROLES,
  VOUCHER_COLLECTIONS,
  EXPORTABLE_COLLECTIONS,
  ALLOWED_CHATTER_COLLECTIONS,
  READ_ONLY_WORKBENCH_COLLECTIONS,
  COLLECTION_DISPLAY_NAMES,
  formatCollectionDisplayName,
  STATUS_META_MAP,
  getStatusMeta,
  formatStatusLabel,
  stripDevBracketTags,
  formatCompactIdentifier,
  createCompactIdBadge,
  isSafeAppPath,
  safeJsonParse,
  isReadOnlyRole,
  isAdminRole,
  isReadOnlyWorkbenchCollection,
  isVoucherLifecycleCollection,
  isExportableCollectionClient,
  isChatterSupportedCollection,
  normalizeRolePermissions,
  mergeDxosPermissions,
  hasPermissionAction,
  extractAccessiblePortalInfo,
  routeListIncludesPath,
  isPathAccessible,
  resolveFirstAccessiblePath,
  canExportCollection,
  canMutateVoucherCollection,
  canAskAiEmployee,
  fetchRolePermissionsCached,
  fetchAccessiblePortalsCached,
  fetchPortalAgentsCached,
  useDxosAccessContext,
  filterHeroActions,
  parseKpiMetrics,
  fetchWorkflowTasks,
  fetchParaVault,
  fetchParaSummary,
  renderSafeMarkdown,
  inferPortalSlugFromLocation,
  fetchPortalAgents,
  triggerDxosAgent,
  createAgentStripElement,
  triggerBase64Download,
  requestAndDownloadExport,
  resolveClientAuthToken,
  subscribeCollectionsMeta,
  fetchCollectionsMeta,
  inferCollectionFieldsMeta,
  isNumericCollectionField,
  BI_FIELD_VI_LABELS,
  formatBiFieldLabel,
  extractBiFieldOptions,
};
