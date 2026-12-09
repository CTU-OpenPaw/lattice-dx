/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const crypto = require('crypto');
const { fail, val } = require('./wms-dmn-shared');
const { attachDxosBlocksToTab } = require('./portal-composer');

function buildDomainCockpitBlocks({ slug, title, collectionName }) {
  if (slug === 'cmms' || collectionName === 'latticeCustomWorkOrders') {
    return [
      {
        uidSuffix: 'hero',
        use: 'DxosPortalHeroBlockModel',
        config: {
          title: 'Trung tâm Bảo trì CMMS & Thiết bị Lạnh',
          subtitle: 'Theo dõi lệnh bảo trì, cảnh báo cảm biến IoT và xử lý phiếu công việc chuẩn GSP/GDP.',
          badge: 'DX-OS · CMMS',
          accentColor: '#0ea5e9',
          actionsJson: JSON.stringify([
            { label: 'Trung tâm Sự cố', path: '/p/incidents', primary: true },
            { label: 'Workspace Điều hành', path: '/admin/lattice-workspace' },
          ]),
        },
      },
      {
        uidSuffix: 'kpi',
        use: 'DxosKpiMetricBlockModel',
        config: {
          title: 'Chỉ số Bảo trì CMMS [D]',
          columns: 3,
          metricsJson: JSON.stringify([
            { label: 'Tổng lệnh bảo trì', collection: collectionName, color: '#0ea5e9', targetPath: '/p/cmms' },
            { label: 'Đang mở / Chờ xử lý', collection: collectionName, filter: { status: 'open' }, color: '#f59e0b', targetPath: '/p/cmms' },
            { label: 'Ưu tiên Khẩn cấp', collection: collectionName, filter: { priority: 'critical' }, color: '#ef4444', targetPath: '/p/cmms' },
          ]),
        },
      },
      {
        uidSuffix: 'tasks',
        use: 'DxosWorkflowTasksBlockModel',
        config: { title: 'Hộp việc Bảo trì & Phê duyệt [P]', statusFilter: 'pending', pageSize: 5 },
      },
      {
        uidSuffix: 'bi-chart',
        use: 'DxosBiChartBlockModel',
        config: {
          title: 'Phân bổ Lệnh Bảo trì theo Trạng thái [BI]',
          collection: collectionName,
          chartType: 'bar',
          groupBy: 'status',
          secondaryGroupBy: 'priority',
          metricOp: 'count',
          metricField: '',
          metric: { op: 'count' },
          limit: 20,
        },
      },
    ];
  }
  if (slug === 'partner-claims' || collectionName === 'latticeCustomPartnerClaims') {
    return [
      {
        uidSuffix: 'hero',
        use: 'DxosPortalHeroBlockModel',
        config: {
          title: 'Cổng Đối soát & Bồi thường Đối tác Chuỗi lạnh',
          subtitle: 'Đánh giá mức độ rủi ro theo DMN, đối chiếu chứng cứ PKI và phê duyệt mức bồi thường tự động.',
          badge: 'DX-OS · ĐỐI SOÁT',
          accentColor: '#7c3aed',
          actionsJson: JSON.stringify([
            { label: 'Hộp thư Phê duyệt', path: '/admin/settings/dxos-studio?tab=approvals', primary: true },
            { label: 'Cổng Logistics', path: '/p/logistics' },
          ]),
        },
      },
      {
        uidSuffix: 'kpi',
        use: 'DxosKpiMetricBlockModel',
        config: {
          title: 'Chỉ số Đối soát Bồi thường [D]',
          columns: 3,
          metricsJson: JSON.stringify([
            { label: 'Hồ sơ đối soát', collection: collectionName, color: '#7c3aed', targetPath: '/p/partner-claims' },
            { label: 'Đang chờ duyệt', collection: collectionName, filter: { status: 'open' }, color: '#f59e0b', targetPath: '/p/partner-claims' },
            { label: 'Đã chốt bồi thường', collection: collectionName, filter: { status: 'approved' }, color: '#10b981', targetPath: '/p/partner-claims' },
          ]),
        },
      },
      {
        uidSuffix: 'tasks',
        use: 'DxosWorkflowTasksBlockModel',
        config: { title: 'Hồ sơ Đối soát chờ Phê duyệt [P]', statusFilter: 'pending', pageSize: 5 },
      },
      {
        uidSuffix: 'bi-chart',
        use: 'DxosBiChartBlockModel',
        config: {
          title: 'Phân tích Bồi thường theo Mức độ [BI]',
          collection: collectionName,
          chartType: 'bar',
          groupBy: 'settlementStatus',
          secondaryGroupBy: 'severity',
          metricOp: 'sum',
          metricField: 'settlementAmountVnd',
          metric: { op: 'sum', field: 'settlementAmountVnd' },
          limit: 20,
        },
      },
    ];
  }
  return [
    {
      uidSuffix: 'hero',
      use: 'DxosPortalHeroBlockModel',
      config: {
        title: title || slug,
        subtitle: `Bảng điều hành tổng hợp nghiệp vụ ${title || slug}.`,
        badge: `DX-OS · ${String(slug || 'PORTAL').toUpperCase()}`,
        accentColor: '#2563eb',
      },
    },
    {
      uidSuffix: 'kpi',
      use: 'DxosKpiMetricBlockModel',
      config: {
        title: `Chỉ số ${title || slug} [D]`,
        columns: 2,
        metricsJson: JSON.stringify([
          { label: 'Tổng bản ghi', collection: collectionName, color: '#2563eb', targetPath: `/p/${slug}` },
        ]),
      },
    },
  ];
}

async function isDxosBlocksPluginActive(db) {
  const pluginsRepo = db.getRepository?.('applicationPlugins');
  if (!pluginsRepo || typeof pluginsRepo.find !== 'function') return false;
  const rows = (await pluginsRepo.find({})) || [];
  const blocksPlugin = rows.find(
    (p) => val(p, 'packageName') === '@latticedx/plugin-dxos-blocks' || val(p, 'name') === '@latticedx/plugin-dxos-blocks',
  );
  return val(blocksPlugin, 'enabled') === true;
}

const ROLE_NAME_RE = /^[a-z][a-z0-9_]{1,40}$/;
const RESERVED_SYSTEM_ROLES = new Set(['root', 'admin', 'anonymous', 'member', 'ldx_sysadmin', 'ldx_connector']);

function isEnterpriseBusinessRole(roleName) {
  const clean = String(roleName || '').trim();
  if (!ROLE_NAME_RE.test(clean) && !/^ldx_[a-z0-9_]{2,40}$/.test(clean)) return false;
  if (clean.startsWith('r_')) return false;
  return !RESERVED_SYSTEM_ROLES.has(clean);
}

const PORTAL_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;
const DEFAULT_DOMAIN_ROLES = ['ldx_admin', 'ldx_manager', 'ldx_operator', 'ldx_employee'];

function buildStableUid(prefix, seed) {
  const hash = crypto.createHash('sha256').update(String(seed)).digest('hex').slice(0, 12);
  return `${prefix}-${hash}`;
}

async function upsertRepoRow(repo, filter, values, transaction = null) {
  if (!repo) return null;
  const txOpt = transaction ? { transaction } : {};
  const existing = typeof repo.findOne === 'function' ? await repo.findOne({ filter, ...txOpt }) : null;
  if (existing) {
    if (typeof repo.update === 'function') {
      const existingId = val(existing, 'id');
      await repo.update({
        ...(existingId != null ? { filterByTk: existingId } : {}),
        filter,
        values,
        ...txOpt,
      });
    }
    return (typeof repo.findOne === 'function' ? await repo.findOne({ filter, ...txOpt }) : null) || existing;
  }
  if (typeof repo.create === 'function') {
    return repo.create({ values, ...txOpt });
  }
  return null;
}

function createBuilderApplyBlueprint(ctx) {
  const flowSurfaces = ctx?.app?.resourceManager?.getResource?.('flowSurfaces');
  const handler = flowSurfaces?.actions?.get?.('applyBlueprint')?.handler || flowSurfaces?.actions?.applyBlueprint;
  if (typeof handler !== 'function') return null;
  return async (doc) => {
    const subCtx = {
      app: ctx.app,
      db: ctx.db,
      state: {
        currentUser: ctx.state?.currentUser,
        currentRole: ctx.state?.currentRole,
        currentRoles: ctx.state?.currentRoles || [ctx.state?.currentRole || 'root'],
      },
      getCurrentLocale: ctx.getCurrentLocale?.bind(ctx),
      i18n: ctx.i18n,
      action: { actionName: 'applyBlueprint', params: { values: doc } },
      request: { headers: {} },
      body: null,
      throw: (s, m) => {
        throw fail('BLUEPRINT_ERROR', s, m);
      },
    };
    await handler(subCtx, async () => {});
    if ((subCtx.status && subCtx.status >= 400) || (Array.isArray(subCtx.body?.errors) && subCtx.body.errors.length)) {
      const msg = subCtx.body?.errors?.[0]?.message || `flowSurfaces:applyBlueprint failed (${subCtx.status || 400})`;
      throw fail('BLUEPRINT_ERROR', subCtx.status || 400, msg);
    }
    return subCtx.body?.data || subCtx.body || {};
  };
}

async function resolveExistingRolesSet(db) {
  const rolesRepo = db.getRepository?.('roles');
  if (!rolesRepo || typeof rolesRepo.count !== 'function' || typeof rolesRepo.find !== 'function') return null;
  const total = await rolesRepo.count({});
  if (!total) return null;
  const rows = (await rolesRepo.find({ limit: 500 })) || [];
  return new Set(rows.map((r) => String(val(r, 'name') || '').trim()).filter(Boolean));
}

async function upsertFlowModel(flowModelsRepo, spec) {
  if (!flowModelsRepo) return null;
  if (typeof flowModelsRepo.upsertModel === 'function') {
    await flowModelsRepo.upsertModel(spec);
    return typeof flowModelsRepo.findOne === 'function'
      ? (await flowModelsRepo.findOne({ filter: { uid: spec.uid } })) || spec
      : spec;
  }
  return upsertRepoRow(flowModelsRepo, { uid: spec.uid }, spec);
}

async function upsertPortalPageForDomain(db, { slug, title, collectionName, roleNames, fields = [], applyBlueprint = null }) {
  const cleanSlug = String(slug || '').trim().toLowerCase().replace(/^\/+p\//, '');
  if (!PORTAL_SLUG_RE.test(cleanSlug)) {
    throw fail('INVALID_PORTAL_SLUG', 400, `portalSlug must match ${PORTAL_SLUG_RE.source}`);
  }
  const routePath = `/p/${cleanSlug}`;
  const layoutUid = `ldx-portal-${cleanSlug}`;
  const routeName = `p_${cleanSlug.replace(/-/g, '_')}`;
  const portalTitle = title || cleanSlug;

  const uiLayoutsRepo = db.getRepository?.('uiLayouts');
  const desktopRoutesRepo = db.getRepository?.('desktopRoutes');
  const linksRepo = db.getRepository?.('desktopRoutesUiLayouts');
  const rolesRoutesRepo = db.getRepository?.('rolesDesktopRoutes');
  const flowModelsRepo = db.getRepository?.('flowModels');

  const schemaUid = buildStableUid('dxos-page', cleanSlug);
  const tabSchemaUid = buildStableUid('dxos-tab', cleanSlug);
  const gridUid = buildStableUid('dxos-grid', cleanSlug);
  const blockUid = buildStableUid('dxos-tbl', `${cleanSlug}-${collectionName}`);

  if (uiLayoutsRepo) {
    await upsertRepoRow(
      uiLayoutsRepo,
      { uid: layoutUid },
      {
        uid: layoutUid,
        title: portalTitle,
        layoutType: 'desktop',
        routeName,
        routePath,
        authCheck: true,
        enabled: true,
      },
    );
  }

  const requestedGrants = (Array.isArray(roleNames) && roleNames.length ? roleNames : DEFAULT_DOMAIN_ROLES).filter((r) =>
    isEnterpriseBusinessRole(r),
  );
  const existingRoles = await resolveExistingRolesSet(db);
  const grants = existingRoles ? requestedGrants.filter((r) => existingRoles.has(r)) : requestedGrants;

  const linkAndGrantRoutes = async (routeIds) => {
    for (const rid of routeIds.filter((id) => id != null)) {
      if (linksRepo) {
        await upsertRepoRow(
          linksRepo,
          { uiLayoutUid: layoutUid, desktopRouteId: rid },
          { uiLayoutUid: layoutUid, desktopRouteId: rid },
        );
      }
      if (rolesRoutesRepo) {
        for (const roleName of grants) {
          await upsertRepoRow(
            rolesRoutesRepo,
            { roleName, desktopRouteId: rid },
            { roleName, desktopRouteId: rid },
          );
        }
      }
    }
  };

  if (typeof applyBlueprint === 'function') {
    const links = linksRepo && typeof linksRepo.find === 'function'
      ? (await linksRepo.find({ filter: { uiLayoutUid: layoutUid }, limit: 5000 })) || []
      : [];
    const linkedRouteIds = new Set(links.map((l) => String(val(l, 'desktopRouteId'))).filter(Boolean));
    const allRoutes = desktopRoutesRepo && typeof desktopRoutesRepo.find === 'function'
      ? (await desktopRoutesRepo.find({ limit: 5000 })) || []
      : [];
    const layoutRoutes = allRoutes.filter((r) => linkedRouteIds.has(String(val(r, 'id'))));
    let pageRoute = layoutRoutes.find(
      (r) => ['flowPage', 'page'].includes(val(r, 'type'))
        && (val(r, 'options')?.collectionName === collectionName || val(r, 'title') === portalTitle),
    ) || null;
    let tabSchemaOut = null;

    if (!pageRoute) {
      const excludedSystemFields = new Set([
        'id',
        'createdAt',
        'updatedAt',
        'createdBy',
        'createdById',
        'updatedBy',
        'updatedById',
        'deletedAt',
      ]);
      const assocFieldTypes = new Set(['belongsTo', 'hasOne', 'belongsToMany']);
      const isHiddenField = (f) => Boolean(
        val(f, 'uiSchema')?.['x-hidden'] === true
        || f?.uiSchema?.['x-hidden'] === true
        || val(f, 'options')?.uiSchema?.['x-hidden'] === true
        || f?.options?.uiSchema?.['x-hidden'] === true
        || val(f, 'hidden') === true
        || f?.hidden === true
        || val(f, 'options')?.hidden === true
        || f?.options?.hidden === true,
      );
      const getFieldInterface = (f) => String(
        val(f, 'interface') || f?.interface || val(f, 'options')?.interface || f?.options?.interface || '',
      ).trim();

      const visibleFields = (Array.isArray(fields) ? fields : [])
        .filter((f) => f && f.name && !['json', 'belongsTo', 'hasOne', 'belongsToMany'].includes(f.type))
        .map((f) => f.name)
        .slice(0, 6);
      if (!visibleFields.length) visibleFields.push('organizationId');

      let liveFields = [];
      const fieldsRepo = db?.getRepository?.('fields');
      if (fieldsRepo && typeof fieldsRepo.find === 'function') {
        try {
          liveFields = (await fieldsRepo.find({ filter: { collectionName }, limit: 200 })) || [];
        } catch {
          liveFields = [];
        }
      }
      if (!Array.isArray(liveFields) || liveFields.length === 0) {
        const col = db?.getCollection?.(collectionName);
        const rawFields = typeof col?.getFields === 'function' ? col.getFields() : col?.fields;
        if (rawFields instanceof Map) liveFields = [...rawFields.values()];
        else if (Array.isArray(rawFields)) liveFields = rawFields;
        else if (rawFields && typeof rawFields === 'object') liveFields = Object.values(rawFields);
        else liveFields = [];
      }

      const hiddenLiveNames = new Set();
      const assocForeignKeys = new Set();
      for (const f of [...(Array.isArray(liveFields) ? liveFields : []), ...(Array.isArray(fields) ? fields : [])]) {
        if (!f || typeof f !== 'object') continue;
        const fk = String(val(f, 'foreignKey') || f?.foreignKey || val(f, 'options')?.foreignKey || f?.options?.foreignKey || '').trim();
        if (fk) assocForeignKeys.add(fk);
      }
      const isForeignKeyOrSortField = (f, name) => Boolean(
        val(f, 'isForeignKey') === true
        || f?.isForeignKey === true
        || val(f, 'options')?.isForeignKey === true
        || f?.options?.isForeignKey === true
        || assocForeignKeys.has(name)
        || String(val(f, 'type') || f?.type || '').trim() === 'sort',
      );
      const liveInterfacedNames = [];
      let liveHasNonInterfacedOrgId = false;
      for (const f of Array.isArray(liveFields) ? liveFields : []) {
        if (!f || typeof f !== 'object') continue;
        const name = String(val(f, 'name') || f?.name || '').trim();
        if (!name || excludedSystemFields.has(name)) continue;
        if (isHiddenField(f) || isForeignKeyOrSortField(f, name)) {
          hiddenLiveNames.add(name);
          continue;
        }
        if (getFieldInterface(f)) {
          liveInterfacedNames.push(name);
        } else if (name === 'organizationId') {
          liveHasNonInterfacedOrgId = true;
        }
      }

      const explicitPopupFields = (Array.isArray(fields) ? fields : [])
        .filter((f) => {
          if (!f || !f.name || excludedSystemFields.has(f.name)) return false;
          if (isHiddenField(f) || hiddenLiveNames.has(f.name) || isForeignKeyOrSortField(f, f.name)) return false;
          if (!assocFieldTypes.has(f.type)) return true;
          return Boolean(getFieldInterface(f));
        })
        .map((f) => f.name);

      const allPopupFields = Array.from(
        new Set([
          ...visibleFields,
          ...explicitPopupFields,
          ...liveInterfacedNames,
          ...((hiddenLiveNames.has('organizationId') || liveHasNonInterfacedOrgId) ? [] : ['organizationId']),
        ]),
      );
      const fieldGroups = [];
      for (let i = 0; i < allPopupFields.length; i += 8) {
        fieldGroups.push({
          title: i === 0 ? 'Thông tin chính' : `Chi tiết ${Math.floor(i / 8) + 1}`,
          fields: allPopupFields.slice(i, i + 8),
        });
      }

      const bpRes = await applyBlueprint({
        version: '1',
        mode: 'create',
        navigation: { layoutUid, item: { title: portalTitle, icon: 'TableOutlined' } },
        page: { title: portalTitle, displayTitle: true, enableTabs: false },
        tabs: [{
          title: portalTitle,
          blocks: [{
            key: `${cleanSlug}-${collectionName}`,
            type: 'table',
            title: portalTitle,
            collection: collectionName,
            fields: visibleFields,
            settings: { pageSize: 10 },
            actions: ['filter', 'refresh'],
          }],
        }],
        ...(allPopupFields.length > 8 ? { defaults: { collections: { [collectionName]: { fieldGroups } } } } : {}),
      });
      tabSchemaOut = bpRes?.target?.tabSchemaUid || null;

      const updatedRoutes = desktopRoutesRepo && typeof desktopRoutesRepo.find === 'function'
        ? (await desktopRoutesRepo.find({ limit: 5000 })) || []
        : [];
      const updatedLinks = linksRepo && typeof linksRepo.find === 'function'
        ? (await linksRepo.find({ filter: { uiLayoutUid: layoutUid }, limit: 5000 })) || []
        : [];
      const updatedLinkedIds = new Set(updatedLinks.map((l) => String(val(l, 'desktopRouteId'))).filter(Boolean));
      const targetRouteId = bpRes?.target?.routeId;
      pageRoute = (targetRouteId != null ? updatedRoutes.find((r) => String(val(r, 'id')) === String(targetRouteId)) : null)
        || updatedRoutes.find((r) => updatedLinkedIds.has(String(val(r, 'id'))) && ['flowPage', 'page'].includes(val(r, 'type')) && val(r, 'title') === portalTitle)
        || null;
    }

    const pageId = val(pageRoute, 'id') ?? null;
    let tabRoute = null;
    if (pageId != null && desktopRoutesRepo) {
      const existingOpts = val(pageRoute, 'options') && typeof val(pageRoute, 'options') === 'object' ? val(pageRoute, 'options') : {};
      const needsRouteUpdate =
        val(pageRoute, 'title') !== portalTitle
        || val(pageRoute, 'hidden') === true
        || val(pageRoute, 'hideInMenu') === true
        || val(pageRoute, 'displayTitle') !== true
        || existingOpts.collectionName !== collectionName
        || existingOpts.path !== routePath;
      if (needsRouteUpdate) {
        await desktopRoutesRepo.update?.({
          filterByTk: pageId,
          values: {
            title: portalTitle,
            hidden: false,
            hideInMenu: false,
            displayTitle: true,
            options: { ...existingOpts, path: routePath, collectionName },
          },
        });
      }
      tabRoute = typeof desktopRoutesRepo.findOne === 'function'
        ? await desktopRoutesRepo.findOne({ filter: { parentId: pageId, type: 'tabs' } })
        : null;
      if (tabRoute && val(tabRoute, 'title') !== portalTitle) {
        await desktopRoutesRepo.update?.({
          filterByTk: val(tabRoute, 'id'),
          values: { title: portalTitle },
        });
      }
      await linkAndGrantRoutes([pageId, val(tabRoute, 'id')]);
      const pSchemaUid = val(pageRoute, 'schemaUid');
      const tSchemaUid = val(tabRoute, 'schemaUid') || tabSchemaOut;
      if (flowModelsRepo && pSchemaUid) {
        const existingPageModel = typeof flowModelsRepo.findOne === 'function' ? await flowModelsRepo.findOne({ filter: { uid: pSchemaUid } }) : null;
        if (existingPageModel) {
          await upsertFlowModel(flowModelsRepo, {
            ...existingPageModel,
            uid: pSchemaUid,
            use: existingPageModel.use || 'PageModel',
            props: { ...(existingPageModel.props || {}), title: portalTitle },
            stepParams: { ...(existingPageModel.stepParams || {}), pageSettings: { ...(existingPageModel.stepParams?.pageSettings || {}), general: { ...(existingPageModel.stepParams?.pageSettings?.general || {}), title: portalTitle } } },
          });
        }
      }
      if (flowModelsRepo && tSchemaUid) {
        const existingTabModel = typeof flowModelsRepo.findOne === 'function' ? await flowModelsRepo.findOne({ filter: { uid: tSchemaUid } }) : null;
        if (existingTabModel) {
          await upsertFlowModel(flowModelsRepo, {
            ...existingTabModel,
            uid: tSchemaUid,
            use: existingTabModel.use || 'PageTabModel',
            props: { ...(existingTabModel.props || {}), title: portalTitle, routePath },
          });
        }
        if (await isDxosBlocksPluginActive(db)) {
          await attachDxosBlocksToTab(
            db,
            tSchemaUid,
            cleanSlug,
            buildDomainCockpitBlocks({ slug: cleanSlug, title: portalTitle, collectionName }),
          );
        }
      }
    }

    return {
      path: routePath,
      layoutUid,
      schemaUid: val(pageRoute, 'schemaUid') || schemaUid,
      tabSchemaUid: val(tabRoute, 'schemaUid') || tabSchemaOut || tabSchemaUid,
      gridUid: null,
      blockUid: null,
      routeId: pageId,
    };
  }

  let pageRoute = null;
  let tabRoute = null;
  if (desktopRoutesRepo) {
    pageRoute = await upsertRepoRow(
      desktopRoutesRepo,
      { schemaUid },
      {
        type: 'flowPage',
        title: portalTitle,
        schemaUid,
        enableTabs: false,
        hideInMenu: false,
        hidden: false,
        displayTitle: true,
        options: {
          path: routePath,
          collectionName,
        },
      },
    );
    const pageId = val(pageRoute, 'id') ?? null;
    if (pageId != null) {
      tabRoute = await upsertRepoRow(
        desktopRoutesRepo,
        { parentId: pageId, schemaUid: tabSchemaUid },
        {
          parentId: pageId,
          type: 'tabs',
          title: portalTitle,
          schemaUid: tabSchemaUid,
          hideInMenu: true,
        },
      );
      await linkAndGrantRoutes([pageId, val(tabRoute, 'id')]);
    }
  }

  if (flowModelsRepo) {
    await upsertFlowModel(flowModelsRepo, {
      uid: schemaUid,
      use: 'PageModel',
      props: { title: portalTitle },
      stepParams: {
        pageSettings: {
          general: { title: portalTitle },
        },
      },
    });
    await upsertFlowModel(flowModelsRepo, {
      uid: tabSchemaUid,
      use: 'PageTabModel',
      parentId: schemaUid,
      subKey: 'tabs',
      subType: 'array',
      props: { title: portalTitle, routePath },
      stepParams: {},
    });

    const existingGrid = typeof flowModelsRepo.findOne === 'function'
      ? await flowModelsRepo.findOne({ filter: { uid: gridUid } })
      : null;
    const baseRows = existingGrid?.props?.rows && typeof existingGrid.props.rows === 'object'
      ? { ...existingGrid.props.rows }
      : {};
    const baseSizes = existingGrid?.props?.sizes && typeof existingGrid.props.sizes === 'object'
      ? { ...existingGrid.props.sizes }
      : {};
    const baseOrder = Array.isArray(existingGrid?.props?.rowOrder)
      ? [...existingGrid.props.rowOrder]
      : Object.keys(baseRows);
    const alreadyPlaced = Object.values(baseRows).flat(2).includes(blockUid);
    if (!alreadyPlaced) {
      let rowKey = 'row_1';
      let idx = 1;
      while (Object.hasOwn(baseRows, rowKey)) {
        idx += 1;
        rowKey = `row_${idx}`;
      }
      baseRows[rowKey] = [[blockUid]];
      baseSizes[rowKey] = [24];
      if (!baseOrder.includes(rowKey)) baseOrder.push(rowKey);
    }
    const gridLayout = { rows: baseRows, sizes: baseSizes, rowOrder: baseOrder };

    await upsertFlowModel(flowModelsRepo, {
      uid: gridUid,
      use: 'GridModel',
      parentId: tabSchemaUid,
      subKey: 'grid',
      subType: 'object',
      props: { ...gridLayout },
      stepParams: {
        gridSettings: {
          grid: { ...gridLayout },
        },
      },
    });
    await upsertFlowModel(flowModelsRepo, {
      uid: blockUid,
      use: 'TableBlockModel',
      parentId: gridUid,
      subKey: 'items',
      subType: 'array',
      props: {
        collectionName,
        dataSourceKey: 'main',
      },
      stepParams: {
        resourceSettings: {
          init: {
            dataSourceKey: 'main',
            collectionName,
          },
        },
      },
    });
    if (await isDxosBlocksPluginActive(db)) {
      await attachDxosBlocksToTab(
        db,
        tabSchemaUid,
        cleanSlug,
        buildDomainCockpitBlocks({ slug: cleanSlug, title: portalTitle, collectionName }),
      );
    }
  }

  return {
    path: routePath,
    layoutUid,
    schemaUid,
    tabSchemaUid,
    gridUid,
    blockUid,
    routeId: val(pageRoute, 'id') ?? null,
  };
}

module.exports = {
  DEFAULT_DOMAIN_ROLES,
  PORTAL_SLUG_RE,
  RESERVED_SYSTEM_ROLES,
  ROLE_NAME_RE,
  buildStableUid,
  createBuilderApplyBlueprint,
  isEnterpriseBusinessRole,
  resolveExistingRolesSet,
  upsertFlowModel,
  upsertPortalPageForDomain,
  upsertRepoRow,
};
