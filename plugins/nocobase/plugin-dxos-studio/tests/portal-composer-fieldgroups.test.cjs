/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PLUGIN_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(PLUGIN_ROOT, '../../..');

const {
  COLLECTION_FIELD_GROUPS,
  OVERVIEW_SPECS,
  EXTRA_DATA_PAGES,
  MOBILE_PORTAL_PAGES,
  composePortals,
  resolveBlueprintFieldGroups,
} = require(path.join(PLUGIN_ROOT, 'src/server/portal-composer.js'));
const { upsertPortalPageForDomain } = require(path.join(PLUGIN_ROOT, 'src/server/domain-portal-composer.js'));

const EXCLUDED_SYSTEM_FIELDS = new Set([
  'id',
  'createdAt',
  'updatedAt',
  'createdBy',
  'createdById',
  'updatedBy',
  'updatedById',
  'deletedAt',
]);

function flattenFieldGroups(groups) {
  return new Set((Array.isArray(groups) ? groups : []).flatMap((g) => (Array.isArray(g?.fields) ? g.fields : [])));
}

function makeLiveFieldRows(collectionName, extraFields = []) {
  const foundationSchemas = require(path.resolve(PLUGIN_ROOT, '../plugin-lattice-foundation/src/server/schema.js'));
  const paraSchemas = require(path.resolve(PLUGIN_ROOT, '../plugin-dxos-para/src/server/schema.js'));
  const serviceSchemas = require(path.join(PLUGIN_ROOT, 'src/server/service-schema.js'));
  const allSchemas = Object.values({ ...foundationSchemas, ...paraSchemas, ...serviceSchemas });
  const schema = allSchemas.find((s) => s?.name === collectionName);
  const schemaFields = (schema?.fields || []).map((f) => ({
    collectionName,
    name: f.name,
    type: f.type,
    interface: f.interface || (f.type === 'belongsTo' ? 'm2o' : f.type === 'hasMany' ? 'o2m' : f.type === 'boolean' ? 'checkbox' : f.type === 'date' ? 'datetime' : f.type === 'integer' || f.type === 'bigInt' ? 'integer' : f.type === 'jsonb' ? 'json' : 'input'),
    uiSchema: f.uiSchema || { title: f.name },
    options: { interface: f.interface || 'input' },
  }));
  return [
    { collectionName, name: 'id', type: 'bigInt', interface: 'id' },
    { collectionName, name: 'createdAt', type: 'date', interface: 'createdAt' },
    { collectionName, name: 'updatedAt', type: 'date', interface: 'updatedAt' },
    { collectionName, name: 'createdBy', type: 'belongsTo', interface: 'createdBy' },
    { collectionName, name: 'createdById', type: 'bigInt', interface: 'integer' },
    { collectionName, name: 'updatedBy', type: 'belongsTo', interface: 'updatedBy' },
    { collectionName, name: 'updatedById', type: 'bigInt', interface: 'integer' },
    { collectionName, name: 'deletedAt', type: 'date', interface: 'datetime' },
    ...schemaFields,
    ...extraFields.map((f) => ({ collectionName, ...f })),
  ];
}

function makePortalComposerDb(liveFieldsByCollection = {}) {
  let seq = 1;
  const routes = [];
  const links = [];
  const rolesRoutes = [];
  const flowModels = [];
  const plugins = [
    { packageName: '@latticedx/plugin-dxos-blocks', enabled: true },
    { packageName: '@latticedx/plugin-lattice-foundation', enabled: true, options: { portals: {} } },
  ];

  const matchFilter = (row, filter = {}) => Object.entries(filter || {}).every(([k, v]) => {
    if (v && typeof v === 'object' && Array.isArray(v.$in)) return v.$in.includes(row[k]);
    return row[k] === v;
  });

  const makeRepo = (arr) => ({
    async find({ filter } = {}) { return arr.filter((r) => matchFilter(r, filter)); },
    async findOne({ filter } = {}) { return arr.find((r) => matchFilter(r, filter)) || null; },
    async create({ values }) {
      const row = { id: seq++, ...structuredClone(values) };
      arr.push(row);
      return row;
    },
    async update({ filterByTk, filter, values }) {
      let count = 0;
      for (const row of arr) {
        if ((filterByTk != null && row.id === filterByTk) || (filter && matchFilter(row, filter))) {
          Object.assign(row, structuredClone(values));
          count += 1;
        }
      }
      return count;
    },
  });

  return {
    routes,
    links,
    hasCollection: () => true,
    getCollection: (name) => {
      const rows = liveFieldsByCollection[name];
      if (!rows) return null;
      return {
        name,
        fields: new Map(rows.map((f) => [f.name, f])),
        getFields: () => rows,
      };
    },
    getRepository: (name) => {
      if (name === 'fields') {
        return {
          async find({ filter } = {}) {
            const col = filter?.collectionName;
            return col ? (liveFieldsByCollection[col] || []) : Object.values(liveFieldsByCollection).flat();
          },
        };
      }
      if (name === 'desktopRoutes') return makeRepo(routes);
      if (name === 'desktopRoutesUiLayouts') return makeRepo(links);
      if (name === 'rolesDesktopRoutes') return makeRepo(rolesRoutes);
      if (name === 'applicationPlugins') return makeRepo(plugins);
      if (name === 'roles') return makeRepo([{ name: 'ldx_employee' }, { name: 'ldx_manager' }]);
      if (name === 'flowModels') {
        return {
          ...makeRepo(flowModels),
          async findModelByParentId(parentId, { subKey } = {}) {
            return flowModels.find((m) => m.parentId === parentId && (!subKey || m.subKey === subKey)) || null;
          },
          async upsertModel(spec) { flowModels.push(structuredClone(spec)); },
          async updateSingleNode(spec) { flowModels.push(structuredClone(spec)); },
        };
      }
      return null;
    },
  };
}

test('resolveBlueprintFieldGroups includes live newly-interfaced fields, preserves organizationId, excludes system/hidden, and handles presets vs non-presets', async () => {
  const db = makePortalComposerDb({
    latticeRequests: makeLiveFieldRows('latticeRequests', [
      { name: 'customApprovalNote', type: 'string', interface: 'input' },
      { name: 'secretInternal', type: 'string', interface: 'input', hidden: true },
      { name: 'uiHiddenField', type: 'string', interface: 'input', uiSchema: { 'x-hidden': true } },
      { name: 'optHiddenField', type: 'string', interface: 'input', options: { hidden: true } },
      { name: 'noInterfaceField', type: 'string' },
    ]),
    latticeSmallCustom: Array.from({ length: 8 }, (_, idx) => ({
      collectionName: 'latticeSmallCustom',
      name: idx === 0 ? 'organizationId' : `field_${idx}`,
      type: 'string',
      interface: 'input',
    })),
    latticeLargeCustom: Array.from({ length: 10 }, (_, idx) => ({
      collectionName: 'latticeLargeCustom',
      name: idx === 0 ? 'organizationId' : `largeField_${idx}`,
      type: 'string',
      interface: 'input',
    })),
  });

  const reqGroups = await resolveBlueprintFieldGroups(db, 'latticeRequests');
  const reqCovered = flattenFieldGroups(reqGroups);
  for (const requiredField of [
    'active', 'submittedAt', 'cancelledAt', 'amendedFromId', 'amendmentNo',
    'requester', 'assignee', 'department', 'organizationId', 'customApprovalNote',
  ]) {
    assert.ok(reqCovered.has(requiredField), `Expected latticeRequests fieldGroups to cover ${requiredField}`);
  }
  for (const forbidden of [...EXCLUDED_SYSTEM_FIELDS, 'secretInternal', 'uiHiddenField', 'optHiddenField', 'noInterfaceField']) {
    assert.ok(!reqCovered.has(forbidden), `Expected latticeRequests fieldGroups NOT to include ${forbidden}`);
  }
  assert.ok(reqGroups.some((g) => g.title === 'Thông tin mở rộng & Hệ thống' && g.fields.includes('customApprovalNote')));

  // Static preset must not be mutated
  assert.ok(!flattenFieldGroups(COLLECTION_FIELD_GROUPS.latticeRequests).has('customApprovalNote'));

  // Non-preset with <= 8 live interfaced fields returns null
  assert.equal(await resolveBlueprintFieldGroups(db, 'latticeSmallCustom'), null);

  // Non-preset with > 8 live interfaced fields creates 'Thông tin chính' + secondary group
  const largeGroups = await resolveBlueprintFieldGroups(db, 'latticeLargeCustom');
  assert.ok(Array.isArray(largeGroups) && largeGroups.length === 2);
  assert.equal(largeGroups[0].title, 'Thông tin chính');
  const largeCovered = flattenFieldGroups(largeGroups);
  assert.ok(largeCovered.has('organizationId'));
  assert.equal(largeCovered.size, 10);

  // Fallback to db.getCollection(col).fields when fields repository is unavailable
  const fallbackDb = {
    getCollection: () => ({
      fields: new Map([
        ['organizationId', { name: 'organizationId', interface: 'input' }],
        ['extraColField', { name: 'extraColField', options: { interface: 'input' } }],
      ]),
    }),
  };
  const fbGroups = await resolveBlueprintFieldGroups(fallbackDb, 'latticeAssets');
  const fbCovered = flattenFieldGroups(fbGroups);
  assert.ok(fbCovered.has('organizationId'));
  assert.ok(fbCovered.has('extraColField'));
});

test('composePortals covers all 4 Overview pages (procurement, incidents, logistics, services), extra pages, and mobile pages without missing any UI-interfaced field', async () => {
  const liveFieldsByCollection = {
    latticeRequests: makeLiveFieldRows('latticeRequests', [{ name: 'liveExtraReq', type: 'string', interface: 'input' }]),
    latticeIncidentCases: makeLiveFieldRows('latticeIncidentCases', [{ name: 'liveExtraInc', type: 'string', interface: 'input' }]),
    latticeOrders: makeLiveFieldRows('latticeOrders', [{ name: 'liveExtraOrd', type: 'string', interface: 'input' }]),
    latticeServiceTickets: makeLiveFieldRows('latticeServiceTickets', [{ name: 'liveExtraSvc', type: 'string', interface: 'input' }]),
    latticeParaDocuments: makeLiveFieldRows('latticeParaDocuments', [{ name: 'liveExtraPara', type: 'string', interface: 'input' }]),
  };
  const db = makePortalComposerDb(liveFieldsByCollection);
  const blueprintCalls = [];

  const res = await composePortals(db, {
    applyBlueprint: async (doc) => {
      blueprintCalls.push(doc);
      const col = doc.tabs[0].blocks[0].collection;
      const groups = doc.defaults?.collections?.[col]?.fieldGroups;
      assert.ok(Array.isArray(groups) && groups.length > 0, `Expected defaults.collections.${col}.fieldGroups`);
      const covered = flattenFieldGroups(groups);
      const expectedVisible = liveFieldsByCollection[col]
        .filter((f) => !EXCLUDED_SYSTEM_FIELDS.has(f.name) && f.interface && !f.hidden && !f.uiSchema?.['x-hidden'])
        .map((f) => f.name);
      const missing = expectedVisible.filter((name) => !covered.has(name));
      assert.deepEqual(missing, [], `applyBlueprint for ${doc.navigation.layoutUid}/${col} omitted UI-interfaced fields: ${missing.join(', ')}`);

      const route = await db.getRepository('desktopRoutes').create({
        values: { type: 'flowPage', title: doc.page.title, schemaUid: `pg-${blueprintCalls.length}` },
      });
      await db.getRepository('desktopRoutesUiLayouts').create({
        values: { uiLayoutUid: doc.navigation.layoutUid, desktopRouteId: route.id },
      });
      return { target: { routeId: route.id, tabSchemaUid: `tab-${blueprintCalls.length}` } };
    },
  });

  assert.equal(res.createdPages, OVERVIEW_SPECS.length + EXTRA_DATA_PAGES.length);
  assert.equal(res.mobilePagesCreated, MOBILE_PORTAL_PAGES.length);
  for (const slug of ['procurement', 'incidents', 'logistics', 'services']) {
    assert.ok(
      blueprintCalls.some((bp) => bp.navigation.layoutUid === `ldx-portal-${slug}`),
      `Expected overview blueprint for ${slug}`,
    );
  }
});

test('domain-portal-composer covers UI-interfaced associations and live db fields in fieldGroups', async () => {
  const liveFields = [
    { collectionName: 'latticeCustomClaims', name: 'id', type: 'bigInt', interface: 'id' },
    { collectionName: 'latticeCustomClaims', name: 'createdAt', type: 'date', interface: 'createdAt' },
    { collectionName: 'latticeCustomClaims', name: 'organizationId', type: 'string', interface: 'input' },
    { collectionName: 'latticeCustomClaims', name: 'claimCode', type: 'string', interface: 'input' },
    { collectionName: 'latticeCustomClaims', name: 'status', type: 'string', interface: 'select' },
    { collectionName: 'latticeCustomClaims', name: 'amount', type: 'float', interface: 'number' },
    { collectionName: 'latticeCustomClaims', name: 'active', type: 'boolean', interface: 'checkbox' },
    { collectionName: 'latticeCustomClaims', name: 'version', type: 'integer', interface: 'integer' },
    { collectionName: 'latticeCustomClaims', name: 'partner', type: 'belongsTo', interface: 'm2o' },
    { collectionName: 'latticeCustomClaims', name: 'assignee', type: 'belongsTo', options: { interface: 'm2o' } },
    { collectionName: 'latticeCustomClaims', name: 'tags', type: 'belongsToMany', interface: 'm2m' },
    { collectionName: 'latticeCustomClaims', name: 'hiddenNote', type: 'string', interface: 'input', hidden: true },
  ];
  const db = makePortalComposerDb({ latticeCustomClaims: liveFields });
  const blueprints = [];

  await upsertPortalPageForDomain(db, {
    slug: 'claims',
    title: 'Claims Portal',
    collectionName: 'latticeCustomClaims',
    fields: [
      { name: 'claimCode', type: 'string', interface: 'input' },
      { name: 'status', type: 'string', interface: 'select' },
      { name: 'amount', type: 'float', interface: 'number' },
      { name: 'partner', type: 'belongsTo', interface: 'm2o' },
      { name: 'detail', type: 'hasOne', options: { interface: 'o2o' } },
    ],
    applyBlueprint: async (doc) => {
      blueprints.push(doc);
      return { target: { routeId: 901, tabSchemaUid: 'tab-901' } };
    },
  });

  assert.equal(blueprints.length, 1);
  const groups = blueprints[0].defaults?.collections?.latticeCustomClaims?.fieldGroups;
  assert.ok(Array.isArray(groups) && groups.length >= 2);
  const covered = flattenFieldGroups(groups);
  for (const name of ['organizationId', 'claimCode', 'status', 'amount', 'active', 'version', 'partner', 'detail', 'assignee', 'tags']) {
    assert.ok(covered.has(name), `Expected domain fieldGroups to cover ${name}`);
  }
  assert.ok(!covered.has('id'));
  assert.ok(!covered.has('createdAt'));
  assert.ok(!covered.has('hiddenNote'));
});

test('multi-portal-demo-catalog.mjs and setup-native-multi-portal-demo.mjs resolveDynamicFieldGroups cover static and dynamic live fields cleanly', async () => {
  const catalogUrl = pathToFileURL(path.join(REPO_ROOT, 'scripts/lib/multi-portal-demo-catalog.mjs')).href;
  const setupUrl = pathToFileURL(path.join(REPO_ROOT, 'scripts/setup-native-multi-portal-demo.mjs')).href;
  const { COLLECTION_FIELD_GROUPS: CATALOG_GROUPS } = await import(catalogUrl);
  const { resolveDynamicFieldGroups, provisionMultiPortalDemo } = await import(setupUrl);

  const expectedCols = [
    'latticeIncidentCases',
    'latticeIncidentRules',
    'latticeRequests',
    'latticeOrders',
    'latticeServiceTickets',
    'latticeParaDocuments',
    'latticeAssets',
    'latticeEmployees',
    'latticeLocations',
  ];
  for (const colName of expectedCols) {
    const groups = CATALOG_GROUPS[colName];
    assert.ok(Array.isArray(groups) && groups.length > 0, `Missing catalog groups for ${colName}`);
    const covered = flattenFieldGroups(groups);
    const liveRows = makeLiveFieldRows(colName);
    for (const row of liveRows) {
      if (EXCLUDED_SYSTEM_FIELDS.has(row.name)) continue;
      assert.ok(covered.has(row.name), `Catalog COLLECTION_FIELD_GROUPS[${colName}] missing ${row.name}`);
    }
  }

  let fieldListCalls = 0;
  const cache = new Map();
  const mockApi = async (reqPath) => {
    if (reqPath === 'collections/latticeRequests/fields:list?paginate=false') {
      fieldListCalls += 1;
      return [
        ...makeLiveFieldRows('latticeRequests'),
        { name: 'dynamicSlaTarget', type: 'string', interface: 'input' },
        { name: 'hiddenInternalFlag', type: 'boolean', interface: 'checkbox', uiSchema: { 'x-hidden': true } },
      ];
    }
    throw new Error(`HTTP 404: ${reqPath}`);
  };

  const first = await resolveDynamicFieldGroups(mockApi, 'latticeRequests', cache);
  const second = await resolveDynamicFieldGroups(mockApi, 'latticeRequests', cache);
  assert.equal(fieldListCalls, 1, 'Expected resolveDynamicFieldGroups to cache per collection');
  const firstCovered = flattenFieldGroups(first);
  assert.ok(firstCovered.has('dynamicSlaTarget'));
  assert.ok(firstCovered.has('organizationId'));
  assert.ok(!firstCovered.has('hiddenInternalFlag'));
  assert.ok(!firstCovered.has('createdById'));
  assert.deepEqual(second, first);

  // Graceful fallback to static catalog when endpoint fails
  const fallback = await resolveDynamicFieldGroups(mockApi, 'latticeOrders', cache);
  assert.deepEqual(fallback, CATALOG_GROUPS.latticeOrders);

  // End-to-end provisionMultiPortalDemo attaches dynamic uncovered fields in applyBlueprint payload
  const appliedBlueprints = [];
  const fullApi = async (reqPath, { method = 'GET', values } = {}) => {
    if (reqPath === 'systemSettings:get?filterByTk=1') return { id: 1, title: 'LatticeDX' };
    if (reqPath === 'flowModels:findOne?uid=admin-layout-model-app-switcher-actions') return { uid: 'admin-layout-model-app-switcher-actions' };
    if (reqPath === 'latticePortals:save' && method === 'POST') return values;
    if (reqPath === 'desktopRoutes:list?paginate=false&appends[]=uiLayouts') return [];
    if (reqPath.startsWith('collections/') && reqPath.includes('/fields:list')) {
      const colName = reqPath.split('/')[1];
      return makeLiveFieldRows(colName, [{ name: `liveExtra_${colName}`, type: 'string', interface: 'input' }]);
    }
    if (reqPath === 'flowSurfaces:applyBlueprint' && method === 'POST') {
      appliedBlueprints.push(values);
      return { target: { routeId: appliedBlueprints.length } };
    }
    if (reqPath === 'dxosStudio:composePortals' && method === 'POST') return { createdPages: 0 };
    throw new Error(`Unexpected API call: ${method} ${reqPath}`);
  };

  const summary = await provisionMultiPortalDemo(fullApi, 'http://localhost:13013');
  assert.equal(summary.result, 'PASS');
  assert.equal(appliedBlueprints.length, 14);
  for (const bp of appliedBlueprints) {
    const col = bp.tabs[0].blocks[0].collection;
    const fg = bp.defaults?.collections?.[col]?.fieldGroups;
    if (col !== 'latticeDepartments') {
      assert.ok(Array.isArray(fg) && fg.length > 0, `Expected fieldGroups for ${col}`);
      assert.ok(flattenFieldGroups(fg).has(`liveExtra_${col}`), `Expected liveExtra_${col} in ${col} fieldGroups`);
    }
  }
});
