/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerNativePortals, createPortalOrgScopeMiddleware } = require('../src/server/native-portals');

function createOrgScopedMockDb() {
  const tables = {
    uiLayouts: [
      { uid: 'admin-layout-model', title: 'Admin', layoutType: 'desktop', routeName: 'admin', routePath: '/admin', enabled: true },
      { uid: 'ldx-portal-services', title: 'Services', layoutType: 'desktop', routeName: 'p_services', routePath: '/p/services', enabled: true },
      { uid: 'ldx-portal-org-a-priv', title: 'Org A Private', layoutType: 'desktop', routeName: 'p_org_a_priv', routePath: '/p/org-a-priv', enabled: true },
    ],
    desktopRoutes: [
      { id: 1, type: 'group', title: 'Services Group', sort: 1 },
      { id: 2, parentId: 1, type: 'flowPage', schemaUid: 'svc_home', title: 'Services Home', sort: 1 },
      { id: 10, type: 'group', title: 'Org A Group', sort: 1 },
      { id: 11, parentId: 10, type: 'flowPage', schemaUid: 'org_a_home', title: 'Org A Home', sort: 1 },
    ],
    desktopRoutesUiLayouts: [
      { desktopRouteId: 1, uiLayoutUid: 'ldx-portal-services' },
      { desktopRouteId: 2, uiLayoutUid: 'ldx-portal-services' },
      { desktopRouteId: 10, uiLayoutUid: 'ldx-portal-org-a-priv' },
      { desktopRouteId: 11, uiLayoutUid: 'ldx-portal-org-a-priv' },
    ],
    rolesDesktopRoutes: [
      { desktopRouteId: 1, roleName: 'ldx_employee' },
      { desktopRouteId: 2, roleName: 'ldx_employee' },
      { desktopRouteId: 10, roleName: 'ldx_employee' },
      { desktopRouteId: 11, roleName: 'ldx_employee' },
    ],
    roles: [
      { name: 'ldx_employee', title: 'Nhân viên', allowConfigure: false, snippets: [] },
      { name: 'ldx_admin', title: 'Quản trị Org', allowConfigure: true, snippets: ['pm'] },
    ],
    latticeEmployees: [
      { id: 1, userId: 101, organizationId: 'org-a', active: true },
      { id: 2, userId: 102, organizationId: 'org-b', active: true },
      { id: 3, userId: 202, organizationId: 'org-b', active: true },
    ],
    applicationPlugins: [
      {
        packageName: '@latticedx/plugin-lattice-foundation',
        options: {
          portals: {
            'ldx-portal-org-a-priv': { organizationId: 'org-a', roles: ['ldx_employee'] },
          },
        },
      },
    ],
  };

  const match = (row, filter = {}) => Object.entries(filter).every(([k, v]) => {
    if (k === '$or' && Array.isArray(v)) return v.some((sub) => match(row, sub));
    if (v && typeof v === 'object' && '$in' in v) return v.$in.includes(row[k]);
    return row[k] === v;
  });

  const db = {
    sequelize: { transaction: (fn) => fn({ id: 'tx' }) },
    getRepository(name) {
      if (!(name in tables)) return null;
      return {
        async find({ filter } = {}) { return tables[name].filter((r) => match(r, filter)); },
        async findOne({ filter } = {}) { return tables[name].find((r) => match(r, filter)) || null; },
        async create({ values }) { const row = { ...values }; tables[name].push(row); return row; },
        async update({ filter, values }) { for (const r of tables[name]) if (match(r, filter)) Object.assign(r, values); },
        async destroy({ filter }) { tables[name] = tables[name].filter((r) => !match(r, filter)); },
      };
    },
  };
  return { db, tables };
}

test('RED R3 Org-Scoping: latticePortals & createPortalOrgScopeMiddleware isolate org-a private portals from org-b while preserving shared /p/services', async () => {
  const { db, tables } = createOrgScopedMockDb();
  let resource;
  const app = {
    db,
    resourceManager: { define: (def) => { resource = def; } },
    acl: { allow() {} },
  };
  registerNativePortals(app, db);
  const mw = createPortalOrgScopeMiddleware(db);

  const makeCtx = ({ userId, roles, method = 'GET', params = {}, values = {} }) => ({
    method,
    query: {},
    state: { currentUser: { id: userId }, currentRole: roles[0], currentRoles: roles },
    action: { params: { ...params, values }, resourceName: params.resourceName, actionName: params.actionName },
    throw(status, message) { throw Object.assign(new Error(message || 'HTTP ' + status), { status }); },
  });

  // Org B employee calling listAccessible sees /p/services ONLY, never /p/org-a-priv
  const empBCtx = makeCtx({ userId: 102, roles: ['ldx_employee'] });
  await resource.actions.listAccessible(empBCtx);
  assert.deepEqual(empBCtx.body.map((p) => p.uid), ['ldx-portal-services']);

  // Org B admin calling list sees /p/services ONLY, never /p/org-a-priv
  const adminBListCtx = makeCtx({ userId: 202, roles: ['ldx_admin'] });
  await resource.actions.list(adminBListCtx);
  assert.equal(adminBListCtx.body.some((p) => p.uid === 'ldx-portal-org-a-priv'), false);
  assert.equal(adminBListCtx.body.some((p) => p.uid === 'ldx-portal-services'), true);

  // Org B admin cannot save, destroy, or exportBlueprint on org-a's private portal
  await assert.rejects(
    resource.actions.save(makeCtx({ userId: 202, roles: ['ldx_admin'], method: 'POST', values: { uid: 'ldx-portal-org-a-priv', slug: 'org-a-priv', title: 'Hijack' } })),
    { status: 403 },
  );
  await assert.rejects(
    resource.actions.destroy(makeCtx({ userId: 202, roles: ['ldx_admin'], method: 'POST', values: { uid: 'ldx-portal-org-a-priv' } })),
    { status: 403 },
  );
  await assert.rejects(
    resource.actions.exportBlueprint(makeCtx({ userId: 202, roles: ['ldx_admin'], params: { uid: 'ldx-portal-org-a-priv' } })),
    { status: 403 },
  );

  // Org B admin creating a new private portal pins organizationId = 'org-b'
  const createB = makeCtx({ userId: 202, roles: ['ldx_admin'], method: 'POST', values: { slug: 'org-b-priv', title: 'Org B Priv', roles: ['ldx_employee'] } });
  await resource.actions.save(createB);
  assert.equal(tables.applicationPlugins[0].options.portals['ldx-portal-org-b-priv'].organizationId, 'org-b');

  // Host desktopRoutes:listAccessible middleware filters out routes owned by org-a private portal for org-b user
  const routeListCtx = makeCtx({ userId: 102, roles: ['ldx_employee'], params: { resourceName: 'desktopRoutes', actionName: 'listAccessible' } });
  routeListCtx.action.resourceName = 'desktopRoutes';
  routeListCtx.action.actionName = 'listAccessible';
  await mw(routeListCtx, async () => {
    routeListCtx.body = { data: [{ id: 2, title: 'Services Home' }, { id: 11, title: 'Org A Home' }] };
  });
  assert.deepEqual(routeListCtx.body.data.map((r) => r.id), [2]);
});

test('RED D7.4b & D7.4b-part2: createPortalOrgScopeMiddleware blocks numeric filterByTk uiLayouts mutation and parentId-inherited child route leaks', async () => {
  const { db, tables } = createOrgScopedMockDb();
  // Assign numeric primary keys to uiLayouts and add an indirect child route (no direct desktopRoutesUiLayouts row)
  tables.uiLayouts[1].id = 2; // ldx-portal-services
  tables.uiLayouts[2].id = 1; // ldx-portal-org-a-priv
  tables.desktopRoutes.push({ id: 12, parentId: 10, type: 'flowPage', schemaUid: 'org_a_child', title: 'Org A Child Indirect', sort: 2 });
  tables.desktopRoutes.push({ id: 13, parentId: 12, type: 'tabs', schemaUid: 'org_a_tabs', title: 'Tabs', sort: 1 });
  // Also add a cyclic pair to verify cycle guard
  tables.desktopRoutes.push({ id: 90, parentId: 91, type: 'flowPage', title: 'Cycle A' });
  tables.desktopRoutes.push({ id: 91, parentId: 90, type: 'group', title: 'Cycle B' });

  const mw = createPortalOrgScopeMiddleware(db);
  const makeCtx = ({ userId, roles, resourceName, actionName, params = {}, values = {} }) => ({
    state: { currentUser: { id: userId }, currentRole: roles[0], currentRoles: roles },
    action: { resourceName, actionName, params: { ...params, values } },
    throw(status, message, extra = {}) {
      throw Object.assign(new Error(message || 'HTTP ' + status), { status, ...extra });
    },
  });

  // D7.4b: org-b admin mutating uiLayouts:update / destroy with numeric filterByTk: '1' (or 1) must be blocked 403 DXOS_ORG_MISMATCH
  await assert.rejects(
    () => mw(makeCtx({ userId: 202, roles: ['ldx_admin'], resourceName: 'uiLayouts', actionName: 'update', params: { filterByTk: '1' }, values: { title: 'Hijacked' } }), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ORG_MISMATCH',
  );
  await assert.rejects(
    () => mw(makeCtx({ userId: 202, roles: ['ldx_admin'], resourceName: 'uiLayouts', actionName: 'destroy', params: { filterByTk: 1 } }), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ORG_MISMATCH',
  );
  // Unresolvable numeric filterByTk by non-root also fails closed 403 DXOS_ORG_MISMATCH
  await assert.rejects(
    () => mw(makeCtx({ userId: 202, roles: ['ldx_admin'], resourceName: 'uiLayouts', actionName: 'update', params: { filterByTk: '999' }, values: { title: 'Unknown' } }), async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ORG_MISMATCH',
  );
  // Org A admin CAN update own numeric filterByTk: 1
  let orgAAllowed = false;
  await mw(makeCtx({ userId: 101, roles: ['ldx_admin'], resourceName: 'uiLayouts', actionName: 'update', params: { filterByTk: 1 }, values: { title: 'Org A Updated' } }), async () => {
    orgAAllowed = true;
  });
  assert.equal(orgAAllowed, true);

  // D7.4b-part2: desktopRoutes:listAccessible & getAccessible must filter/block indirect child route 12 (parentId: 10 -> ldx-portal-org-a-priv)
  const listCtx = makeCtx({ userId: 102, roles: ['ldx_employee'], resourceName: 'desktopRoutes', actionName: 'listAccessible' });
  await mw(listCtx, async () => {
    listCtx.body = {
      data: [
        { id: 2, parentId: 1, title: 'Services Home' },
        { id: 12, parentId: 10, title: 'Org A Child Indirect' },
        { id: 13, parentId: 12, title: 'Org A Tabs Indirect' },
        { id: 90, parentId: 91, title: 'Cycle A' },
      ],
    };
  });
  assert.deepEqual(listCtx.body.data.map((r) => r.id), [2, 90], 'Indirect child routes 12 & 13 of org-a portal must NOT leak to org-b');

  const getCtx = makeCtx({ userId: 102, roles: ['ldx_employee'], resourceName: 'desktopRoutes', actionName: 'getAccessible' });
  await assert.rejects(
    () => mw(getCtx, async () => {
      getCtx.body = { data: { id: 12, parentId: 10, title: 'Org A Child Indirect' } };
    }),
    (err) => err.status === 403,
  );
});
