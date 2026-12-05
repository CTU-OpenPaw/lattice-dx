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
  BUILTIN_UIDS, SHARED_CORE_PORTAL_SLUGS, val, getRepo, callerRoles, isBusinessPortalRole, normalizePortalInput, inspectPortalRoutes,
  sanitizeRouteTree, sortPortals, createPortalMetaStore, loadPortalData, grantedLdxRoles, buildPortalDto,
} = require('./native-portal-helpers');
const { canUsePgRlsSession, withSystemRlsBypass } = require('./pg-rls');

async function resolvePortalActorOrg(db, ctx) {
  const roles = callerRoles(ctx);
  const isRoot = roles.includes('root');
  const empRepo = getRepo(db, 'latticeEmployees');
  if (!empRepo) {
    return {
      isRoot,
      organizationId: ctx?.state?.organizationId || ctx?.state?.latticeNativeActor?.organizationId || null,
      scoped: false,
    };
  }
  if (isRoot) return { isRoot: true, organizationId: null, scoped: true };
  const userId = val(ctx?.state?.currentUser, 'id');
  if (userId == null) {
    throw Object.assign(new Error('Authentication required.'), { status: 401 });
  }
  const findEmp = () => empRepo.find({ filter: { userId, active: true }, limit: 1 });
  const rows = (canUsePgRlsSession(db) ? await withSystemRlsBypass(db, () => findEmp()) : await findEmp()) || [];
  const emp = rows[0] || null;
  const orgId = String(val(emp, 'organizationId') || '').trim();
  if (!orgId) {
    throw Object.assign(new Error('Organization membership required.'), { status: 403, code: 'ORG_MEMBERSHIP_REQUIRED' });
  }
  return { isRoot: false, organizationId: orgId, scoped: true };
}

async function loadBuiltAppsList(db, transaction) {
  const builtRepo = getRepo(db, 'latticeBuiltApps');
  if (!builtRepo || typeof builtRepo.find !== 'function') return [];
  try {
    return (await builtRepo.find({ limit: 200, ...(transaction ? { transaction } : {}) })) || [];
  } catch {
    return [];
  }
}

function resolvePortalOwnerOrg(uid, metaMap = {}, builtApps = []) {
  if (!uid || BUILTIN_UIDS.has(uid)) return null;
  const metaOrg = String(metaMap?.[uid]?.organizationId || '').trim();
  if (metaOrg) return metaOrg;
  const slug = uid.startsWith('ldx-portal-') ? uid.slice(11) : '';
  if (slug && SHARED_CORE_PORTAL_SLUGS.has(slug)) return null;
  const owners = new Set();
  for (const appRow of builtApps || []) {
    if (val(appRow, 'status') === 'torndown') continue;
    const appOrg = String(val(appRow, 'organizationId') || '').trim();
    if (!appOrg) continue;
    const refs = val(appRow, 'artifactRefsJson') || {};
    const portals = Array.isArray(refs.portals) ? refs.portals : [];
    if (portals.some((p) => p?.layoutUid === uid || (slug && p?.portalSlug === slug))) {
      owners.add(appOrg);
    }
  }
  return owners.size === 1 ? [...owners][0] : null;
}

async function isPortalAdmin(ctx, db) {
  if (!ctx?.state?.currentUser) return false;
  const roles = callerRoles(ctx);
  if (roles.includes('root')) return true;
  if (!roles.length) return false;
  const repo = getRepo(db || ctx.app?.db, 'roles');
  if (!repo) return false;
  const matched = await repo.find({ filter: { name: { $in: roles } } }) || [];
  return matched.some(role => {
    const name = val(role, 'name');
    if (name && !roles.includes(name)) return false;
    if (val(role, 'allowConfigure') === true) return true;
    const snippets = val(role, 'snippets');
    return Array.isArray(snippets) && (snippets.includes('pm') || snippets.includes('pm.*'));
  });
}

async function syncPortalRoles(db, uid, requestedRoles, transaction, metaMap = {}) {
  const allRoles = await (getRepo(db, 'roles')?.find({ transaction }) || []);
  const validBusinessRoles = new Set(allRoles.filter(r => isBusinessPortalRole(r)).map(r => val(r, 'name')));
  const checked = [...new Set(requestedRoles.filter(r => typeof r === 'string' && validBusinessRoles.has(r)))].sort();
  const linksRepo = getRepo(db, 'desktopRoutesUiLayouts');
  const grantsRepo = getRepo(db, 'rolesDesktopRoutes');
  if (!linksRepo || !grantsRepo) return checked;
  const links = await linksRepo.find({ filter: { uiLayoutUid: uid }, transaction }) || [];
  const routeIds = [...new Set(links.filter(l => val(l, 'uiLayoutUid') === uid).map(l => val(l, 'desktopRouteId')).filter(id => id != null))];
  if (!routeIds.length || !validBusinessRoles.size) return checked;
  const existing = await grantsRepo.find({ filter: { desktopRouteId: { $in: routeIds }, roleName: { $in: [...validBusinessRoles] } }, transaction }) || [];
  const have = new Set(existing.map(g => `${val(g, 'desktopRouteId')}:${val(g, 'roleName')}`));
  for (const desktopRouteId of routeIds) {
    for (const roleName of checked) {
      if (!have.has(`${desktopRouteId}:${roleName}`)) {
        await grantsRepo.create({ values: { desktopRouteId, roleName }, transaction });
      }
    }
  }
  const unchecked = [...validBusinessRoles].filter(name => !checked.includes(name));
  if (unchecked.length) {
    const allRouteLinks = await linksRepo.find({ filter: { desktopRouteId: { $in: routeIds } }, transaction }) || [];
    const otherLayoutsByRoute = new Map();
    for (const link of allRouteLinks) {
      const rid = val(link, 'desktopRouteId');
      const layoutUid = val(link, 'uiLayoutUid');
      if (rid == null || !layoutUid || layoutUid === uid) continue;
      if (!otherLayoutsByRoute.has(String(rid))) otherLayoutsByRoute.set(String(rid), new Set());
      otherLayoutsByRoute.get(String(rid)).add(layoutUid);
    }
    const protectedByOtherPortal = (rid, roleName) => {
      const others = otherLayoutsByRoute.get(String(rid));
      if (!others) return false;
      if (others.has('admin-layout-model')) return true;
      for (const otherUid of others) {
        if (Array.isArray(metaMap?.[otherUid]?.roles) && metaMap[otherUid].roles.includes(roleName)) return true;
      }
      return false;
    };
    for (const desktopRouteId of routeIds) {
      const revokable = unchecked.filter(roleName =>
        have.has(`${desktopRouteId}:${roleName}`) && !protectedByOtherPortal(desktopRouteId, roleName),
      );
      if (revokable.length) {
        await grantsRepo.destroy({ filter: { desktopRouteId, roleName: { $in: revokable } }, transaction });
      }
    }
  }
  return checked;
}

function registerNativePortals(app, injectedDb) {
  const db = injectedDb || app.db;
  const metaStore = createPortalMetaStore(db);
  const fail = (ctx, status, msg) => {
    if (typeof ctx?.throw === 'function') ctx.throw(status, msg);
    throw Object.assign(new Error(msg), { status });
  };
  const requireAdmin = async ctx => {
    if (!ctx?.state?.currentUser) fail(ctx, 401, 'Authentication required.');
    if (!await isPortalAdmin(ctx, db)) fail(ctx, 403, 'Portal administration permission required.');
  };
  const runTx = fn => (db?.sequelize?.transaction ? db.sequelize.transaction(fn) : fn(undefined));
  app.resourceManager.define({ name: 'latticePortals', actions: {
    list: async (ctx, next) => {
      if (ctx.method && ctx.method !== 'GET') fail(ctx, 405, 'Method not allowed.');
      await requireAdmin(ctx);
      const actorOrg = await resolvePortalActorOrg(db, ctx);
      const [data, metaMap, builtApps] = await Promise.all([loadPortalData(db), metaStore.read(), loadBuiltAppsList(db)]);
      const visibleLayouts = data.layouts.filter((layout) => {
        if (!actorOrg.scoped || actorOrg.isRoot) return true;
        const ownerOrg = resolvePortalOwnerOrg(layout.uid, metaMap, builtApps);
        return !ownerOrg || ownerOrg === actorOrg.organizationId;
      });
      ctx.body = sortPortals(visibleLayouts.map(layout => {
        const routes = data.routesByPortal.get(layout.uid) || [];
        const meta = metaMap[layout.uid];
        const { firstPagePath } = inspectPortalRoutes(routes, layout.routePath, null);
        return {
          ...buildPortalDto(layout, meta, routes, grantedLdxRoles(data.routeIdsByPortal.get(layout.uid), data.rolesByRoute, meta?.roles, data.excludedRoles)),
          firstPagePath,
        };
      }));
      if (next) await next();
    },
    listAccessible: async (ctx, next) => {
      if (ctx.method && ctx.method !== 'GET') fail(ctx, 405, 'Method not allowed.');
      if (!ctx?.state?.currentUser) fail(ctx, 401, 'Authentication required.');
      const includeMobile = ctx.action?.params?.includeMobile === true || ctx.action?.params?.includeMobile === 'true' || ctx.query?.includeMobile === 'true';
      const [admin, actorOrg, data, metaMap, builtApps] = await Promise.all([
        isPortalAdmin(ctx, db),
        resolvePortalActorOrg(db, ctx),
        loadPortalData(db),
        metaStore.read(),
        loadBuiltAppsList(db),
      ]);
      const roles = callerRoles(ctx);
      const accessibleIds = admin ? null : new Set(
        [...data.rolesByRoute.entries()].filter(([, g]) => roles.some(r => g.has(r))).map(([rid]) => rid),
      );
      const portals = [];
      for (const layout of data.layouts) {
        if (layout.enabled === false) continue;
        if (!admin && layout.uid === 'admin-layout-model') continue;
        if (!includeMobile && (layout.uid === 'mobile-layout-model' || layout.layoutType === 'mobile')) continue;
        if (actorOrg.scoped && !actorOrg.isRoot) {
          const ownerOrg = resolvePortalOwnerOrg(layout.uid, metaMap, builtApps);
          if (ownerOrg && ownerOrg !== actorOrg.organizationId) continue;
        }
        const routes = data.routesByPortal.get(layout.uid) || [];
        const { firstPagePath, accessiblePageCount } = inspectPortalRoutes(routes, layout.routePath, accessibleIds);
        if (!admin && accessiblePageCount < 1) continue;
        const meta = metaMap[layout.uid];
        const dto = buildPortalDto(layout, meta, routes, admin ? (meta?.roles || []) : []);
        if (!admin) dto.routeCount = accessiblePageCount;
        portals.push({ ...dto, firstPagePath });
      }
      ctx.body = sortPortals(portals);
      if (next) await next();
    },
    save: async (ctx, next) => {
      if (ctx.method && ctx.method !== 'POST') fail(ctx, 405, 'Method not allowed.');
      await requireAdmin(ctx);
      const actorOrg = await resolvePortalActorOrg(db, ctx);
      const rawVals = ctx.action?.params?.values ?? ctx.request?.body ?? {};
      const input = normalizePortalInput(rawVals, (s, m) => fail(ctx, s, m));
      const isCreate = !String(rawVals?.uid || '').trim();
      ctx.body = await runTx(async transaction => {
        const repo = getRepo(db, 'uiLayouts');
        if (!repo) fail(ctx, 503, 'uiLayouts repository unavailable.');
        const [existing, metaMap, builtApps] = await Promise.all([
          repo.findOne({ filter: { uid: input.uid }, transaction }),
          metaStore.read(transaction),
          loadBuiltAppsList(db, transaction),
        ]);
        const ownerOrg = resolvePortalOwnerOrg(input.uid, metaMap, builtApps);
        if (ownerOrg && actorOrg.scoped && !actorOrg.isRoot && ownerOrg !== actorOrg.organizationId) {
          fail(ctx, 403, 'Cross-organization portal modification is forbidden.');
        }
        if (input.isBuiltin && !existing) fail(ctx, 404, 'Built-in portal not found.');
        if (isCreate && existing) fail(ctx, 409, 'Portal with this slug already exists.');
        const routeName = val(existing, 'routeName') || (input.uid === 'admin-layout-model' ? 'admin' : 'p_' + input.slug.replace(/-/g, '_'));
        const routePath = val(existing, 'routePath') || (input.uid === 'admin-layout-model' ? '/admin' : '/p/' + input.slug);
        let layoutType = val(existing, 'layoutType') || input.layoutType;
        let enabled = val(existing, 'enabled') !== false;
        if (input.uid === 'admin-layout-model') {
          if (val(existing, 'title') !== input.title) await repo.update({ filter: { uid: input.uid }, values: { title: input.title }, transaction });
        } else if (input.isBuiltin) {
          enabled = rawVals.enabled === undefined ? enabled : input.enabled;
          await repo.update({ filter: { uid: input.uid }, values: { title: input.title, ...(rawVals.enabled !== undefined ? { enabled } : {}) }, transaction });
        } else if (existing) {
          layoutType = rawVals.layoutType === undefined ? (val(existing, 'layoutType') || input.layoutType) : input.layoutType;
          enabled = rawVals.enabled === undefined ? (val(existing, 'enabled') !== false) : input.enabled;
          await repo.update({ filter: { uid: input.uid }, values: { title: input.title, layoutType, enabled }, transaction });
        } else {
          const all = await repo.find({ transaction }) || [];
          if (all.some(r => val(r, 'routeName') === routeName || val(r, 'routePath') === routePath)) fail(ctx, 409, 'Portal route already exists.');
          layoutType = input.layoutType;
          enabled = input.enabled;
          await repo.create({ values: { uid: input.uid, title: input.title, layoutType, routeName, routePath, authCheck: true, enabled }, transaction });
        }
        const prevMeta = metaMap[input.uid] || {};
        const roles = input.roles !== null ? await syncPortalRoles(db, input.uid, input.roles, transaction, metaMap) : (prevMeta.roles || []);
        const isSharedCore = SHARED_CORE_PORTAL_SLUGS.has(input.slug);
        const requestedOrg = actorOrg.isRoot && typeof rawVals.organizationId === 'string' && rawVals.organizationId.trim()
          ? rawVals.organizationId.trim()
          : null;
        const effectiveOrg = input.isBuiltin || isSharedCore
          ? null
          : (ownerOrg || requestedOrg || prevMeta.organizationId || actorOrg.organizationId || null);
        const meta = {
          icon: rawVals.icon !== undefined ? input.icon : (prevMeta.icon || 'AppstoreOutlined'),
          color: rawVals.color !== undefined ? input.color : (prevMeta.color || '#1677ff'),
          description: rawVals.description !== undefined ? input.description : (prevMeta.description || ''),
          isDefault: rawVals.isDefault !== undefined ? input.isDefault : Boolean(prevMeta.isDefault),
          sort: rawVals.sort !== undefined ? input.sort : (Number(prevMeta.sort) || 0),
          roles,
          ...(effectiveOrg ? { organizationId: effectiveOrg } : {}),
        };
        await metaStore.write(input.uid, meta, transaction);
        const links = await (getRepo(db, 'desktopRoutesUiLayouts')?.find({ filter: { uiLayoutUid: input.uid }, transaction }) || []);
        return buildPortalDto({ uid: input.uid, title: input.title, layoutType, routeName, routePath, enabled }, meta, links.filter(l => val(l, 'uiLayoutUid') === input.uid), roles);
      });
      if (next) await next();
    },
    destroy: async (ctx, next) => {
      if (ctx.method && ctx.method !== 'POST') fail(ctx, 405, 'Method not allowed.');
      await requireAdmin(ctx);
      const actorOrg = await resolvePortalActorOrg(db, ctx);
      const uid = String(ctx.action?.params?.uid || ctx.action?.params?.filterByTk || ctx.action?.params?.values?.uid || '').trim();
      if (!uid) fail(ctx, 400, 'Portal uid is required.');
      if (BUILTIN_UIDS.has(uid)) fail(ctx, 400, 'Cannot delete built-in portal.');
      ctx.body = await runTx(async transaction => {
        const repo = getRepo(db, 'uiLayouts');
        if (!repo) fail(ctx, 503, 'uiLayouts repository unavailable.');
        const [existing, metaMap, builtApps] = await Promise.all([
          repo.findOne({ filter: { uid }, transaction }),
          metaStore.read(transaction),
          loadBuiltAppsList(db, transaction),
        ]);
        if (!existing) fail(ctx, 404, 'Portal not found.');
        const ownerOrg = resolvePortalOwnerOrg(uid, metaMap, builtApps);
        if (ownerOrg && actorOrg.scoped && !actorOrg.isRoot && ownerOrg !== actorOrg.organizationId) {
          fail(ctx, 403, 'Cross-organization portal deletion is forbidden.');
        }
        await getRepo(db, 'desktopRoutesUiLayouts')?.destroy?.({ filter: { uiLayoutUid: uid }, transaction });
        await repo.destroy({ filter: { uid }, transaction });
        await metaStore.write(uid, null, transaction);
        return { deleted: true, uid };
      });
      if (next) await next();
    },
    exportBlueprint: async (ctx, next) => {
      if (ctx.method && !['GET', 'POST'].includes(ctx.method)) fail(ctx, 405, 'Method not allowed.');
      await requireAdmin(ctx);
      const actorOrg = await resolvePortalActorOrg(db, ctx);
      const uid = String(ctx.action?.params?.uid || ctx.action?.params?.filterByTk || ctx.action?.params?.values?.uid || ctx.query?.uid || '').trim();
      if (!uid) fail(ctx, 400, 'Portal uid is required.');
      const [data, metaMap, builtApps] = await Promise.all([loadPortalData(db), metaStore.read(), loadBuiltAppsList(db)]);
      const layout = data.layouts.find(l => l.uid === uid);
      if (!layout) fail(ctx, 404, 'Portal not found.');
      const ownerOrg = resolvePortalOwnerOrg(uid, metaMap, builtApps);
      if (ownerOrg && actorOrg.scoped && !actorOrg.isRoot && ownerOrg !== actorOrg.organizationId) {
        fail(ctx, 403, 'Cross-organization portal export is forbidden.');
      }
      const routes = data.routesByPortal.get(uid) || [];
      const meta = metaMap[uid] || {};
      const roles = grantedLdxRoles(data.routeIdsByPortal.get(uid), data.rolesByRoute, meta.roles, data.excludedRoles);
      const portal = buildPortalDto(layout, meta, routes, roles);
      delete portal.routeCount;
      delete portal.roles;
      ctx.body = { format: 'latticedx.portal-blueprint.v1', license: 'Apache-2.0', exportedAt: new Date().toISOString(), portal, routes: sanitizeRouteTree(routes), roles };
      if (next) await next();
    },
  } });
  app.acl.allow('latticePortals', ['list', 'listAccessible', 'save', 'destroy', 'exportBlueprint'], 'loggedIn');
}

function createPortalOrgScopeMiddleware(db) {
  const metaStore = createPortalMetaStore(db);
  return async function latticePortalOrgScopeMiddleware(ctx, next) {
    const resourceName = ctx?.action?.resourceName;
    const actionName = ctx?.action?.actionName;
    if (!['uiLayouts', 'desktopRoutes'].includes(resourceName)) return next();
    const isLayoutAction = resourceName === 'uiLayouts' && ['listAccessible', 'update', 'destroy'].includes(actionName);
    const isRouteAction = resourceName === 'desktopRoutes' && ['listAccessible', 'getAccessible'].includes(actionName);
    if (!isLayoutAction && !isRouteAction) return next();
    if (!ctx?.state?.currentUser || !getRepo(db, 'latticeEmployees')) return next();
    const roles = callerRoles(ctx);
    if (roles.includes('root')) return next();

    const actorOrg = await resolvePortalActorOrg(db, ctx);
    if (!actorOrg.scoped || actorOrg.isRoot) return next();
    const [metaMap, builtApps] = await Promise.all([metaStore.read(), loadBuiltAppsList(db)]);

    const failOrgMismatch = (msg) => {
      if (typeof ctx?.throw === 'function') {
        try {
          ctx.throw(403, msg, { code: 'DXOS_ORG_MISMATCH' });
        } catch (err) {
          if (err && typeof err === 'object' && !err.code) err.code = 'DXOS_ORG_MISMATCH';
          throw err;
        }
      }
      throw Object.assign(new Error(msg), { status: 403, code: 'DXOS_ORG_MISMATCH' });
    };

    if (resourceName === 'uiLayouts' && ['update', 'destroy'].includes(actionName)) {
      const rawTk = ctx.action?.params?.filterByTk;
      const filterUid = ctx.action?.params?.filter?.uid;
      const filterId = ctx.action?.params?.filter?.id;
      const valuesUid = ctx.action?.params?.values?.uid;
      const valuesId = ctx.action?.params?.values?.id;
      const layoutsRepo = getRepo(db, 'uiLayouts');

      const findLayoutRow = async (tk) => {
        if (!layoutsRepo || typeof layoutsRepo.findOne !== 'function') return null;
        const s = String(tk).trim();
        if (!s) return null;
        const isNum = /^\d+$/.test(s);
        if (!isNum) {
          const byUid = await layoutsRepo.findOne({ filter: { uid: s } });
          if (byUid) return byUid;
        } else {
          const byNumId = await layoutsRepo.findOne({ filter: { id: Number(s) } });
          if (byNumId) return byNumId;
          const byStrId = await layoutsRepo.findOne({ filter: { id: s } });
          if (byStrId) return byStrId;
          const byUid = await layoutsRepo.findOne({ filter: { uid: s } });
          if (byUid) return byUid;
        }
        try {
          const byTk = await layoutsRepo.findOne({ filterByTk: tk });
          if (byTk && (String(val(byTk, 'id')) === s || String(val(byTk, 'uid')) === s)) return byTk;
        } catch {
          // Ignore mocks that reject filterByTk without filter
        }
        return null;
      };

      let targetUid = String(filterUid || '').trim();
      let resolvedFromDb = false;
      const lookupTk = rawTk != null && String(rawTk).trim() !== ''
        ? rawTk
        : (filterId != null && String(filterId).trim() !== '' ? filterId : null);

      if (!targetUid && lookupTk != null) {
        const row = await findLayoutRow(lookupTk);
        if (row) {
          targetUid = String(val(row, 'uid') || '').trim();
          resolvedFromDb = Boolean(targetUid);
        }
        if (!targetUid) {
          const tkStr = String(lookupTk).trim();
          if (!/^\d+$/.test(tkStr) && (metaMap[tkStr] || tkStr.startsWith('ldx-portal-') || BUILTIN_UIDS.has(tkStr))) {
            targetUid = tkStr;
            resolvedFromDb = true;
          }
        }
      }
      if (!targetUid && valuesId != null && String(valuesId).trim() !== '') {
        const row = await findLayoutRow(valuesId);
        if (row) {
          targetUid = String(val(row, 'uid') || '').trim();
          resolvedFromDb = Boolean(targetUid);
        }
      }
      if (!targetUid && valuesUid) {
        targetUid = String(valuesUid).trim();
      }

      if ((lookupTk != null && !targetUid && !resolvedFromDb)
        || (valuesId != null && String(valuesId).trim() !== '' && !targetUid && !resolvedFromDb)) {
        failOrgMismatch('Cross-organization or unresolvable portal modification is forbidden.');
      }
      if (targetUid) {
        const ownerOrg = resolvePortalOwnerOrg(targetUid, metaMap, builtApps);
        if (ownerOrg && ownerOrg !== actorOrg.organizationId) {
          failOrgMismatch('Cross-organization portal modification is forbidden.');
        }
      }
      return next();
    }

    await next();

    if (!ctx.body || typeof ctx.body !== 'object') return;
    const isWrapped = !Array.isArray(ctx.body) && Array.isArray(ctx.body.data);
    const items = isWrapped ? ctx.body.data : (Array.isArray(ctx.body) ? ctx.body : null);

    if (resourceName === 'uiLayouts' && actionName === 'listAccessible' && items) {
      const admin = await isPortalAdmin(ctx, db);
      let portalData = null;
      let accessibleIds = null;
      if (!admin) {
        portalData = await loadPortalData(db);
        if (portalData && (portalData.rolesByRoute.size > 0 || portalData.routesByPortal.size > 0)) {
          accessibleIds = new Set(
            [...portalData.rolesByRoute.entries()]
              .filter(([, g]) => roles.some((r) => g.has(r)))
              .map(([rid]) => rid),
          );
        }
      }
      const filtered = items.filter((layout) => {
        const uid = val(layout, 'uid');
        if (!admin && uid === 'admin-layout-model') return false;
        const ownerOrg = resolvePortalOwnerOrg(uid, metaMap, builtApps);
        if (ownerOrg && ownerOrg !== actorOrg.organizationId) return false;
        if (!admin && accessibleIds && portalData) {
          const routes = portalData.routesByPortal.get(uid) || [];
          const routePath = val(layout, 'routePath') || '';
          const isManagedPortal = portalData.routesByPortal.has(uid)
            || String(uid || '').startsWith('ldx-portal-')
            || String(routePath).startsWith('/p/');
          if (isManagedPortal) {
            const { accessiblePageCount } = inspectPortalRoutes(routes, routePath, accessibleIds);
            if (accessiblePageCount < 1) return false;
          }
        }
        return true;
      });
      if (isWrapped) ctx.body.data = filtered;
      else ctx.body = filtered;
      return;
    }

    if (resourceName === 'desktopRoutes') {
      const [links, allRoutes] = await Promise.all([
        getRepo(db, 'desktopRoutesUiLayouts')?.find({}) || [],
        getRepo(db, 'desktopRoutes')?.find({}) || [],
      ]);
      const layoutsByRoute = new Map();
      for (const link of links) {
        const rid = val(link, 'desktopRouteId');
        const lUid = val(link, 'uiLayoutUid');
        if (rid == null || !lUid) continue;
        if (!layoutsByRoute.has(String(rid))) layoutsByRoute.set(String(rid), new Set());
        layoutsByRoute.get(String(rid)).add(lUid);
      }
      const routesById = new Map();
      const indexRoute = (r) => {
        const rid = val(r, 'id');
        if (rid != null && !routesById.has(String(rid))) routesById.set(String(rid), r);
      };
      for (const r of allRoutes || []) indexRoute(r);
      if (items) for (const r of items) indexRoute(r);

      const getDirectLayoutUids = (r) => {
        const rid = val(r, 'id');
        const set = new Set(rid != null ? (layoutsByRoute.get(String(rid)) || []) : []);
        const directUid = val(r, 'uiLayoutUid') || val(r, 'layoutUid');
        if (directUid) set.add(directUid);
        const uiLayouts = val(r, 'uiLayouts');
        if (Array.isArray(uiLayouts)) {
          for (const l of uiLayouts) {
            const lUid = val(l, 'uid');
            if (lUid) set.add(lUid);
          }
        }
        return set;
      };

      const isRouteAccessibleToOrg = (route) => {
        if (!route || typeof route !== 'object') return true;
        indexRoute(route);
        const visited = new Set();
        let cur = route;
        while (cur) {
          const curId = val(cur, 'id');
          if (curId != null) {
            const key = String(curId);
            if (visited.has(key)) break;
            visited.add(key);
          }
          const layoutSet = getDirectLayoutUids(cur);
          if (layoutSet.size > 0) {
            for (const uid of layoutSet) {
              const ownerOrg = resolvePortalOwnerOrg(uid, metaMap, builtApps);
              if (!ownerOrg || ownerOrg === actorOrg.organizationId) return true;
            }
            return false;
          }
          const dbRow = curId != null ? routesById.get(String(curId)) : null;
          const pid = val(cur, 'parentId') ?? val(dbRow, 'parentId');
          cur = pid != null ? routesById.get(String(pid)) || null : null;
        }
        return true;
      };
      if (actionName === 'listAccessible' && items) {
        const filtered = items.filter(isRouteAccessibleToOrg);
        if (isWrapped) ctx.body.data = filtered;
        else ctx.body = filtered;
      } else if (actionName === 'getAccessible') {
        const single = ctx.body.data && !Array.isArray(ctx.body.data) ? ctx.body.data : ctx.body;
        if (single && !isRouteAccessibleToOrg(single)) {
          failOrgMismatch('Cross-organization route access is forbidden.');
        }
      }
    }
  };
}

module.exports = { registerNativePortals, isPortalAdmin, createPortalOrgScopeMiddleware, resolvePortalActorOrg, resolvePortalOwnerOrg };
