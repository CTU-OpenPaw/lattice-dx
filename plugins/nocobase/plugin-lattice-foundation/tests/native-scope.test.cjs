/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
const {test} = require('node:test');
const assert = require('node:assert/strict');
let api;
try { api = require('../src/server/native-scope'); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
const db = rows => ({getRepository(name) {assert.equal(name, 'latticeEmployees'); return {find: async ({filter}) => rows.filter(r => String(r.userId) === String(filter.userId)).map(r => ({get:k=>r[k]}))};}});

test('native scope uses verified user ID and refuses email/legacy-subject inference', async () => {
  assert.equal(typeof api?.resolveNativeActor, 'function');
  const rows = [{id:1,userId:12,organizationId:'org-a',departmentId:3,active:true}];
  assert.deepEqual(await api.resolveNativeActor(db(rows), {id:12}), {userId:'12',employeeId:1,organizationId:'org-a',departmentId:3});
  await assert.rejects(api.resolveNativeActor(db(rows), {id:13,email:'same@example.com'}), {code:'NATIVE_MEMBERSHIP_REQUIRED'});
  await assert.rejects(api.resolveNativeActor(db(rows), null), {status:401});
});

test('native scope fails closed for disabled or ambiguous employee mappings', async () => {
  assert.equal(typeof api?.resolveNativeActor, 'function');
  const row = {id:1,userId:12,organizationId:'org-a',active:true};
  await assert.rejects(api.resolveNativeActor(db([{...row,active:false}]), {id:12}), {code:'NATIVE_MEMBERSHIP_REQUIRED'});
  await assert.rejects(api.resolveNativeActor(db([row,{...row,id:2,organizationId:'org-b'}]), {id:12}), {code:'NATIVE_MEMBERSHIP_AMBIGUOUS'});
});

test('native filters cannot replace mandatory organization scoping', () => {
  assert.equal(typeof api?.scopeNativeRead, 'function');
  const query = {filter:{$or:[{organizationId:'org-b'},{}]},pageSize:10};
  const scoped = api.scopeNativeRead(query, {organizationId:'org-a'});
  assert.deepEqual(scoped.filter, {$and:[{organizationId:'org-a'},query.filter]});
  assert.equal(scoped.pageSize,10);
  assert.deepEqual(query.filter,{$or:[{organizationId:'org-b'},{}]});
});

test('native writes enforce organization and refuse identity and nested relation changes', () => {
  assert.equal(typeof api?.scopeNativeValues, 'function');
  const actor = {organizationId:'org-a'};
  assert.deepEqual(api.scopeNativeValues({name:'Asset'},actor),{name:'Asset',organizationId:'org-a'});
  for(const values of [{organizationId:'org-b'}, {id:7}, {userId:7}, {identitySubject:'other'}, {department:{id:8}}]) {
    assert.throws(()=>api.scopeNativeValues(values,actor),{status:403});
  }
});

test('resource guard scopes collection commands and blocks association and identity mutation', async () => {
  assert.equal(typeof api?.createNativeScopeMiddleware,'function');
  const guard = api.createNativeScopeMiddleware(db([{id:1,userId:12,organizationId:'org-a',departmentId:3,active:true}]),{assets:{name:'latticeAssets',fields:[]},employees:{name:'latticeEmployees',fields:[]}});
  const ctx = (resourceName,actionName,params={})=>({state:{currentUser:{id:12},currentRole:'member'},action:{resourceName,actionName,params}});
  const list=ctx('latticeAssets','list',{filter:{organizationId:'org-b'}});
  let ran=false;await guard(list,async()=>{ran=true;});assert.equal(ran,true);
  assert.deepEqual(list.action.params.filter,{$and:[{organizationId:'org-a'},{organizationId:'org-b'}]});
  await assert.rejects(guard(ctx('latticeAssets.custodian','set'),async()=>{}),{status:403});
  await assert.rejects(guard(ctx('latticeEmployees','update',{values:{active:true}}),async()=>{}),{status:403});
  await assert.rejects(guard(ctx('latticeAssets','update',{values:{organizationId:'org-b'}}),async()=>{}),{status:403});
  await assert.rejects(guard(ctx('latticeAssets','updateOrCreate'),async()=>{}),{status:403});
});

test('resource guard rejects cross-organization foreign keys and does not change legacy resources', async () => {
  const employee={id:1,userId:12,organizationId:'org-a',departmentId:3,active:true};
  const repositories={latticeEmployees:{find:async()=>[employee]},latticeDepartments:{findOne:async({filter})=>filter.id===3 && filter.organizationId==='org-a'?{id:3}:null}};
  const guard=api.createNativeScopeMiddleware({getRepository:n=>repositories[n]},{assets:{name:'latticeAssets',fields:[{name:'department',type:'belongsTo',foreignKey:'departmentId',target:'latticeDepartments'}]},departments:{name:'latticeDepartments',fields:[]}});
  const make=id=>({state:{currentUser:{id:12},currentRole:'member'},action:{resourceName:'latticeAssets',actionName:'create',params:{values:{name:'A',departmentId:id}}}});
  await guard(make(3),async()=>{});
  await assert.rejects(guard(make(4),async()=>{}),{code:'NATIVE_REFERENCE_UNAVAILABLE'});
  let passed=false;
  await guard({action:{resourceName:'dxActions',actionName:'run'},state:{}},async()=>{passed=true;});assert.equal(passed,true);
});

test('collection reads reject association expansion and target collection overrides', async () => {
  const guard=api.createNativeScopeMiddleware(db([{id:1,userId:12,organizationId:'org-a',active:true}]),{employees:{name:'latticeEmployees',fields:[]}});
  for(const params of [{appends:['user']},{fields:['id','user.email']},{targetCollection:'users'}]) {
    await assert.rejects(guard({state:{currentUser:{id:12},currentRole:'member'},action:{resourceName:'latticeEmployees',actionName:'list',params}},async()=>{}),{code:'NATIVE_RELATION_EXPANSION_UNSUPPORTED'});
  }
});

test('document edits preserve native ACL filters and lock the row through mutation',async()=>{
  assert.equal(typeof api.updateScopedDocument,'function');
  const transaction={LOCK:{UPDATE:'UPDATE'}},actor={organizationId:'org-a',employeeId:3};let found=true,saved=false;
  const db={sequelize:{transaction:callback=>callback(transaction)},getModel:()=>({findOne:async options=>{assert.equal(options.transaction,transaction);assert.equal(options.lock,'UPDATE');assert.deepEqual(options.where,{id:5,organizationId:'org-a'});return found?{id:5}:null;}}),getRepository:()=>({update:async options=>{assert.equal(options.transaction,transaction);assert.deepEqual(options.filter,{organizationId:'org-a'});saved=true;return [{id:5}];}})};
  const ctx={action:{resourceName:'latticeRequests',params:{filterByTk:5,filter:{organizationId:'org-a'},values:{name:'Edited'}}}};
  await api.updateScopedDocument(db,ctx,actor);assert.equal(saved,true);assert.equal(ctx.status,200);
  found=false;saved=false;await assert.rejects(api.updateScopedDocument(db,ctx,actor),{status:404});assert.equal(saved,false);
  ctx.action.params.filterByTk=undefined;await assert.rejects(api.updateScopedDocument(db,ctx,actor),{status:400});
});

test('resource guard scopes dynamic latticeCustom* collections and rejects blind dotted/sensitive filters, SQL charts, and oversized pageSize', async () => {
  const employee = { id: 1, userId: 12, organizationId: 'org-a', departmentId: 3, active: true };
  const guard = api.createNativeScopeMiddleware(db([employee]), { assets: { name: 'latticeAssets', fields: [] } });
  const ctx = (resourceName, actionName, params = {}, currentRole = 'ldx_employee') => ({
    state: { currentUser: { id: 12 }, currentRole },
    action: { resourceName, actionName, params },
  });

  // Dynamic latticeCustom* collection list/create/update enforced by organizationId
  const customList = ctx('latticeCustomColdAudits', 'list', { filter: { organizationId: 'org-b' }, pageSize: 99999 });
  await guard(customList, async () => {});
  assert.deepEqual(customList.action.params.filter, { $and: [{ organizationId: 'org-a' }, { organizationId: 'org-b' }] });
  assert.equal(customList.action.params.pageSize, 200);

  const customCreate = ctx('latticeCustomColdAudits', 'create', { values: { code: 'CA-1' } });
  await guard(customCreate, async () => {});
  assert.equal(customCreate.action.params.values.organizationId, 'org-a');

  await assert.rejects(
    guard(ctx('latticeCustomColdAudits', 'create', { values: { organizationId: 'org-b', code: 'CA-2' } }), async () => {}),
    { code: 'NATIVE_ORGANIZATION_MISMATCH' },
  );

  // Blind filter oracle via dotted traversal or sensitive keys rejected recursively
  for (const badFilter of [
    { 'user.password': { $startsWith: '$2b$' } },
    { $or: [{ 'requester.identitySubject': 'sub-x' }] },
    { $and: [{ status: 'draft' }, { 'department.organizationId': 'org-b' }] },
    { identitySubject: 'sub-x' },
    { $where: '1=1' },
  ]) {
    await assert.rejects(
      guard(ctx('latticeAssets', 'list', { filter: badFilter }), async () => {}),
      { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
    );
  }

  // Dotted sort rejected
  await assert.rejects(
    guard(ctx('latticeAssets', 'list', { sort: ['-user.email'] }), async () => {}),
    { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
  );

  // charts:queryData rejects SQL mode, private collections, and dotted filters; scopes latticeCustom*
  await assert.rejects(
    guard(ctx('charts', 'queryData', { values: { mode: 'sql', sql: 'SELECT * FROM users' } }), async () => {}),
    { code: 'NATIVE_CHART_MODE_UNSUPPORTED' },
  );
  await assert.rejects(
    guard(ctx('charts', 'queryData', { values: { mode: 'builder', collection: 'users' } }), async () => {}),
    { code: 'NATIVE_CHART_COLLECTION_FORBIDDEN' },
  );
  await assert.rejects(
    guard(ctx('charts', 'queryData', { values: { mode: 'builder', collection: 'latticeAiApprovalQueue' } }), async () => {}),
    { code: 'NATIVE_CHART_COLLECTION_FORBIDDEN' },
  );
  await assert.rejects(
    guard(ctx('charts', 'queryData', { values: { mode: 'builder', collection: 'latticeAssets', filter: { 'user.password': { $ne: null } } } }), async () => {}),
    { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
  );
  const customChart = ctx('charts', 'queryData', { values: { mode: 'builder', collection: 'latticeCustomColdAudits', filter: {}, pageSize: 5000 } });
  await guard(customChart, async () => {});
  assert.deepEqual(customChart.action.params.values.filter, { $and: [{ organizationId: 'org-a' }, {}] });
  assert.equal(customChart.action.params.values.pageSize, 200);
});

test('updateScopedDocument enforces optimistic version locking and increments version cleanly', async () => {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  const actor = { organizationId: 'org-a', employeeId: 3 };
  let currentRow = { id: 5, organizationId: 'org-a', version: 2 };
  let capturedValues = null;
  const db = {
    sequelize: { transaction: (cb) => cb(transaction) },
    getModel: () => ({ findOne: async () => currentRow }),
    getRepository: () => ({
      update: async (opts) => {
        capturedValues = opts.values;
        return [{ id: 5, version: opts.values.version }];
      },
    }),
  };

  // Matching expectedVersion succeeds and increments version 2 -> 3
  const okCtx = {
    action: { resourceName: 'latticeRequests', params: { filterByTk: 5, values: { name: 'Updated', expectedVersion: 2 } } },
  };
  await api.updateScopedDocument(db, okCtx, actor);
  assert.equal(capturedValues.version, 3);
  assert.equal(capturedValues.expectedVersion, undefined);

  // Stale expectedVersion throws 409 VERSION_CONFLICT without writing
  capturedValues = null;
  const staleCtx = {
    action: { resourceName: 'latticeRequests', params: { filterByTk: 5, values: { name: 'Stale', expectedVersion: 1 } } },
  };
  await assert.rejects(api.updateScopedDocument(db, staleCtx, actor), { status: 409, code: 'VERSION_CONFLICT' });
  assert.equal(capturedValues, null);

  // If-Match header also supported; non-numeric fails 400 INVALID_EXPECTED_VERSION
  const hdrOkCtx = {
    get: (h) => (h === 'If-Match' ? 'W/"2"' : ''),
    action: { resourceName: 'latticeOrders', params: { filterByTk: 5, values: { name: 'Header OK' } } },
  };
  await api.updateScopedDocument(db, hdrOkCtx, actor);
  assert.equal(capturedValues.version, 3);

  const badCtx = {
    action: { resourceName: 'latticeRequests', params: { filterByTk: 5, values: { name: 'Bad', expectedVersion: 'oops' } } },
  };
  await assert.rejects(api.updateScopedDocument(db, badCtx, actor), { status: 400, code: 'INVALID_EXPECTED_VERSION' });
});

test('resource guard rewrites self requester.userId dataScope filters on documents and keeps relation oracle blocks', async () => {
  const employee = { id: 1, userId: 12, departmentId: 3, organizationId: 'org-a', active: true };
  const guard = api.createNativeScopeMiddleware(db([employee]), {
    orders: { name: 'latticeOrders', fields: [] },
    requests: { name: 'latticeRequests', fields: [] },
    assets: { name: 'latticeAssets', fields: [] },
  });
  const makeCtx = (resourceName, actionName, params = {}) => ({
    state: { currentUser: { id: 12 }, currentRole: 'ldx_employee' },
    action: { resourceName, actionName, params },
  });

  // 1. Numeric $eq inside $and on latticeOrders + original input untouched
  const rawOrderFilter = { $and: [{ 'requester.userId': { $eq: 12 } }] };
  const rawSnapshot = structuredClone(rawOrderFilter);
  const orderCtx = makeCtx('latticeOrders', 'list', { filter: rawOrderFilter });
  let ran = false;
  await guard(orderCtx, async () => { ran = true; });
  assert.equal(ran, true);
  assert.deepEqual(rawOrderFilter, rawSnapshot);
  assert.deepEqual(orderCtx.action.params.filter, {
    $and: [{ organizationId: 'org-a' }, { $and: [{ requesterId: { $eq: 1 } }] }],
  });

  // 2. String $eq + sibling filter on latticeRequests
  const reqCtx = makeCtx('latticeRequests', 'list', {
    filter: { $and: [{ 'requester.userId': { $eq: '12' } }, { status: 'draft' }] },
  });
  await guard(reqCtx, async () => {});
  assert.deepEqual(reqCtx.action.params.filter, {
    $and: [{ organizationId: 'org-a' }, { $and: [{ requesterId: { $eq: 1 } }, { status: 'draft' }] }],
  });

  // 3. Scalar shorthand { 'requester.userId': 12 }
  const scalarCtx = makeCtx('latticeOrders', 'list', { filter: { 'requester.userId': 12 } });
  await guard(scalarCtx, async () => {});
  assert.deepEqual(scalarCtx.action.params.filter, {
    $and: [{ organizationId: 'org-a' }, { requesterId: { $eq: 1 } }],
  });

  // 4. Conflicting requesterId alongside requester.userId preserves both via $and
  const conflictCtx = makeCtx('latticeOrders', 'list', {
    filter: { requesterId: 99, 'requester.userId': { $eq: 12 } },
  });
  await guard(conflictCtx, async () => {});
  assert.deepEqual(conflictCtx.action.params.filter, {
    $and: [{ organizationId: 'org-a' }, { requesterId: 99, $and: [{ requesterId: { $eq: 1 } }] }],
  });

  // 5. JSON-stringified filter
  const jsonCtx = makeCtx('latticeOrders', 'list', {
    filter: '{"$and":[{"requester.userId":{"$eq":12}}]}',
  });
  await guard(jsonCtx, async () => {});
  assert.deepEqual(jsonCtx.action.params.filter, {
    $and: [{ organizationId: 'org-a' }, { $and: [{ requesterId: { $eq: 1 } }] }],
  });

  // 6. charts:queryData on latticeOrders with self requester.userId filter
  const chartCtx = makeCtx('charts', 'queryData', {
    values: { mode: 'builder', collection: 'latticeOrders', filter: { $and: [{ 'requester.userId': { $eq: 12 } }] } },
  });
  await guard(chartCtx, async () => {});
  assert.deepEqual(chartCtx.action.params.values.filter, {
    $and: [{ organizationId: 'org-a' }, { $and: [{ requesterId: { $eq: 1 } }] }],
  });

  // 7. Abuse / blind oracle attempts still reject with NATIVE_RELATION_EXPANSION_UNSUPPORTED
  for (const badFilter of [
    { 'requester.userId': { $eq: 99 } },
    { 'requester.userId': 99 },
    { 'requester.userId': { $ne: 12 } },
    { 'requester.userId': { $gt: 1 } },
    { 'requester.userId': { $eq: 12, $ne: 99 } },
    { 'requester.identitySubject': 'sub-x' },
  ]) {
    await assert.rejects(
      guard(makeCtx('latticeOrders', 'list', { filter: badFilter }), async () => {}),
      { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
    );
  }
  await assert.rejects(
    guard(makeCtx('latticeAssets', 'list', { filter: { 'requester.userId': { $eq: 12 } } }), async () => {}),
    { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
  );
  await assert.rejects(
    guard(makeCtx('charts', 'queryData', {
      values: { mode: 'builder', collection: 'latticeOrders', filter: { 'requester.userId': { $eq: 99 } } },
    }), async () => {}),
    { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
  );
  await assert.rejects(
    guard(makeCtx('charts', 'queryData', {
      values: { mode: 'builder', collection: 'latticeAssets', filter: { 'requester.userId': { $eq: 12 } } },
    }), async () => {}),
    { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
  );
});

test('resource guard rewrites self assignee.userId and NocoBase $or preset scope on documents while blocking foreign assignee filters', async () => {
  const employee = { id: 1, userId: 12, departmentId: 3, organizationId: 'org-a', active: true };
  const guard = api.createNativeScopeMiddleware(db([employee]), {
    orders: { name: 'latticeOrders', fields: [] },
    requests: { name: 'latticeRequests', fields: [] },
    assets: { name: 'latticeAssets', fields: [] },
  });
  const makeCtx = (resourceName, actionName, params = {}) => ({
    state: { currentUser: { id: 12 }, currentRole: 'ldx_employee' },
    action: { resourceName, actionName, params },
  });

  // 1. NocoBase preset view scope: $or of requester.userId and assignee.userId
  const presetScopeFilter = { $or: [{ 'requester.userId': { $eq: 12 } }, { 'assignee.userId': { $eq: 12 } }] };
  const presetSnapshot = structuredClone(presetScopeFilter);
  const orCtx = makeCtx('latticeRequests', 'list', { filter: presetScopeFilter });
  let ran = false;
  await guard(orCtx, async () => { ran = true; });
  assert.equal(ran, true);
  assert.deepEqual(presetScopeFilter, presetSnapshot);
  assert.deepEqual(orCtx.action.params.filter, {
    $and: [
      { organizationId: 'org-a' },
      { $or: [{ requesterId: { $eq: 1 } }, { assigneeId: { $eq: 1 } }] },
    ],
  });

  // 2. Standalone assignee.userId ($eq string and scalar) on latticeOrders & latticeRequests
  const standaloneEqCtx = makeCtx('latticeOrders', 'list', { filter: { 'assignee.userId': { $eq: '12' } } });
  await guard(standaloneEqCtx, async () => {});
  assert.deepEqual(standaloneEqCtx.action.params.filter, {
    $and: [{ organizationId: 'org-a' }, { assigneeId: { $eq: 1 } }],
  });

  const standaloneScalarCtx = makeCtx('latticeRequests', 'get', { filter: { 'assignee.userId': 12 } });
  await guard(standaloneScalarCtx, async () => {});
  assert.deepEqual(standaloneScalarCtx.action.params.filter, {
    $and: [{ organizationId: 'org-a' }, { assigneeId: { $eq: 1 } }],
  });

  // 3. Conflicting assigneeId alongside assignee.userId (in either key order) preserves both via $and
  const conflictAssigneeCtx = makeCtx('latticeOrders', 'list', {
    filter: { 'assignee.userId': 12, assigneeId: 88 },
  });
  await guard(conflictAssigneeCtx, async () => {});
  assert.deepEqual(conflictAssigneeCtx.action.params.filter, {
    $and: [{ organizationId: 'org-a' }, { assigneeId: 88, $and: [{ assigneeId: { $eq: 1 } }] }],
  });

  // 4. charts:queryData on latticeOrders with $or preset scope
  const chartCtx = makeCtx('charts', 'queryData', {
    values: { mode: 'builder', collection: 'latticeOrders', filter: { $or: [{ 'requester.userId': 12 }, { 'assignee.userId': 12 }] } },
  });
  await guard(chartCtx, async () => {});
  assert.deepEqual(chartCtx.action.params.values.filter, {
    $and: [
      { organizationId: 'org-a' },
      { $or: [{ requesterId: { $eq: 1 } }, { assigneeId: { $eq: 1 } }] },
    ],
  });

  // 5. Reject foreign assignee.userId, non-$eq operators, sensitive relation keys, and non-document collections
  for (const badFilter of [
    { 'assignee.userId': { $eq: 99 } },
    { 'assignee.userId': 99 },
    { 'assignee.userId': { $ne: 12 } },
    { 'assignee.userId': { $gt: 1 } },
    { 'assignee.userId': { $eq: 12, $ne: 99 } },
    { 'assignee.identitySubject': 'sub-x' },
    { $or: [{ 'requester.userId': { $eq: 12 } }, { 'assignee.userId': { $eq: 99 } }] },
  ]) {
    await assert.rejects(
      guard(makeCtx('latticeOrders', 'list', { filter: badFilter }), async () => {}),
      { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
    );
  }
  await assert.rejects(
    guard(makeCtx('latticeAssets', 'list', { filter: { 'assignee.userId': { $eq: 12 } } }), async () => {}),
    { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
  );
  await assert.rejects(
    guard(makeCtx('charts', 'queryData', {
      values: { mode: 'builder', collection: 'latticeRequests', filter: { 'assignee.userId': { $eq: 99 } } },
    }), async () => {}),
    { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
  );
});

test('sensitive tenant collections are blocked on non-root charts:queryData and strictly org-scoped on direct CRUD', async () => {
  const employee = { id: 1, userId: 12, departmentId: 3, organizationId: 'org-a', active: true };
  const guard = api.createNativeScopeMiddleware(db([employee]), {
    assets: { name: 'latticeAssets', fields: [] },
  });
  const makeCtx = (resourceName, actionName, params = {}, currentRole = 'ldx_employee') => ({
    state: { currentUser: { id: 12 }, currentRole },
    action: { resourceName, actionName, params },
  });

  const sensitiveTables = [
    'latticeRecordChatter',
    'latticeContextOutbox',
    'latticeIntegrationInbox',
    'latticeAgentProposals',
    'latticeAiAuditLogs',
    'latticeAiQuotaUsage',
    'latticeUiSnapshots',
    'latticeAiProfiles',
    'latticeAiApprovalQueue',
    'latticeAiTraces',
    'latticeAiMemory',
    'latticeA2aTasks',
  ];

  for (const table of sensitiveTables) {
    await assert.rejects(
      guard(makeCtx('charts', 'queryData', { values: { mode: 'builder', collection: table, filter: {} } }), async () => {}),
      { code: 'NATIVE_CHART_COLLECTION_FORBIDDEN' },
    );

    for (const readAction of ['list', 'get', 'count']) {
      const readCtx = makeCtx(table, readAction, { filter: { organizationId: 'org-b' } });
      await guard(readCtx, async () => {});
      assert.deepEqual(readCtx.action.params.filter, {
        $and: [{ organizationId: 'org-a' }, { organizationId: 'org-b' }],
      });
    }

    const updateCtx = makeCtx(table, 'update', { filterByTk: 5, filter: {}, values: { note: 'ok' } });
    await guard(updateCtx, async () => {});
    assert.deepEqual(updateCtx.action.params.filter, {
      $and: [{ organizationId: 'org-a' }, {}],
    });
    assert.equal(updateCtx.action.params.values.organizationId, 'org-a');

    await assert.rejects(
      guard(makeCtx(table, 'update', { filterByTk: 5, values: { organizationId: 'org-b' } }), async () => {}),
      { code: 'NATIVE_ORGANIZATION_MISMATCH' },
    );

    const destroyCtx = makeCtx(table, 'destroy', { filterByTk: 5, filter: {} });
    await guard(destroyCtx, async () => {});
    assert.deepEqual(destroyCtx.action.params.filter, {
      $and: [{ organizationId: 'org-a' }, {}],
    });
  }
});

test('Task 1 remediation: resolveNativeActor({ transaction }), updateScopedDocument chatter, root SQL charts, and attachments/integrations work under FORCE RLS', async () => {
  const { registerNativeRequestAttachments } = require('../src/server/native-request-attachments');
  const { createIntegrationActions } = require('../src/server/native-integrations');
  const { getActiveRlsContext } = require('../src/server/pg-rls');
  const prevFlag = process.env.DX_PG_RLS_SESSION;

  const txStates = new WeakMap();
  const sqlEvents = [];
  let txSeq = 0;
  const employee = { id: 1, userId: 12, departmentId: 3, organizationId: 'org-a', active: true };
  const reqRow = { id: 5, organizationId: 'org-a', requesterId: 1, status: 'draft', name: 'Req 5', version: 1 };
  const chatterRows = [];

  const isVisible = (opts) => {
    const st = opts?.transaction ? txStates.get(opts.transaction) : null;
    return Boolean(st && (st.bypass === 'on' || st.orgId === 'org-a'));
  };

  const rlsDb = {
    sequelize: {
      getDialect: () => 'postgres',
      transaction: async (cb) => {
        const tx = { id: `tx-remed-${++txSeq}`, LOCK: { UPDATE: 'UPDATE', SHARE: 'SHARE' } };
        txStates.set(tx, { bypass: '', orgId: '' });
        return cb(tx);
      },
      query: async (sql, opts = {}) => {
        const text = String(sql);
        sqlEvents.push({ text, tx: opts?.transaction || null });
        const st = opts?.transaction ? txStates.get(opts.transaction) : null;
        if (text.includes("SELECT current_setting('app.rls_bypass', true) AS prev")) {
          return [[{ prev: st?.bypass || '' }]];
        }
        if (text.includes("set_config('app.rls_bypass', 'on'")) {
          if (st) st.bypass = 'on';
          return [[]];
        }
        if (text.includes("set_config('app.rls_bypass', :prev")) {
          if (st) st.bypass = String(opts?.replacements?.prev || '');
          return [[]];
        }
        if (text.includes("set_config('app.current_org'")) {
          if (st) st.orgId = String(opts?.replacements?.orgId || '');
          return [[]];
        }
        if (text.includes('lattice_native_request_attachments')) {
          return [[{ fileId: 'f-1', filename: 'a.pdf', size: 10, scanStatus: 'clean' }]];
        }
        return [[]];
      },
    },
    getModel(name) {
      if (name === 'latticeRequests') {
        return {
          findOne: async ({ where, transaction }) => {
            if (!isVisible({ transaction })) return null;
            return where.id == reqRow.id ? { ...reqRow, get: (k) => reqRow[k], toJSON: () => ({ ...reqRow }) } : null;
          },
        };
      }
      return null;
    },
    getRepository(name) {
      if (name === 'latticeEmployees') {
        return {
          find: async (opts) => (isVisible(opts) ? [{ ...employee, get: (k) => employee[k] }] : []),
          findOne: async (opts) => (isVisible(opts) ? { ...employee, get: (k) => employee[k] } : null),
        };
      }
      if (name === 'latticeRequests') {
        return {
          findOne: async (opts) => (isVisible(opts) ? { ...reqRow, get: (k) => reqRow[k] } : null),
          update: async (opts) => {
            if (!isVisible(opts)) return [];
            Object.assign(reqRow, opts.values);
            return [{ ...reqRow, toJSON: () => ({ ...reqRow }) }];
          },
        };
      }
      if (name === 'latticeRecordChatter') {
        return {
          create: async (opts) => {
            if (!isVisible(opts)) throw Object.assign(new Error('42501 RLS violation'), { code: '42501' });
            const c = { id: chatterRows.length + 1, ...opts.values };
            chatterRows.push(c);
            return c;
          },
        };
      }
      if (name === 'latticeIncidentCases') {
        return {
          findOne: async (opts) => (isVisible(opts) ? null : null),
          create: async (opts) => {
            if (!isVisible(opts)) throw Object.assign(new Error('42501 RLS violation'), { code: '42501' });
            return { id: 77, ...opts.values };
          },
        };
      }
      return null;
    },
  };

  try {
    process.env.DX_PG_RLS_SESSION = 'true';

    // 1. resolveNativeActor({ transaction }) succeeds on bare transaction and restores bypass afterward
    await rlsDb.sequelize.transaction(async (bareTx) => {
      const actor = await api.resolveNativeActor(rlsDb, { id: 12 }, { transaction: bareTx });
      assert.equal(actor.organizationId, 'org-a');
      assert.equal(txStates.get(bareTx).bypass, '', 'app.rls_bypass must be restored after employee lookup');
    });

    // 2. native-request-attachments withRequest succeeds without NATIVE_MEMBERSHIP_REQUIRED (403)
    const resources = new Map();
    registerNativeRequestAttachments({
      db: rlsDb,
      resourceManager: { define: (def) => resources.set(def.name, def.actions) },
      acl: { allow() {} },
    });
    const attCtx = {
      method: 'GET',
      query: { requestId: '5' },
      state: { currentUser: { id: 12 }, currentRole: 'ldx_employee', currentRoles: ['ldx_employee'] },
      dataSource: {
        acl: {
          can: () => true,
          resolveActionParams: async () => ({ mergedParams: {} }),
        },
      },
      set() {},
      throw(s, m) { throw Object.assign(new Error(m || String(s)), { status: s }); },
    };
    await resources.get('latticeRequestAttachments').list(attCtx, async () => {});
    assert.equal(attCtx.body.length, 1);

    // 3. updateScopedDocument wraps recordChatterSafe in withTenantRlsContext
    await api.updateScopedDocument(
      rlsDb,
      { state: { currentUser: { id: 12, username: 'emp12' } }, action: { resourceName: 'latticeRequests', params: { filterByTk: 5, values: { name: 'Req 5 Updated', expectedVersion: 1 } } } },
      { userId: '12', employeeId: 1, organizationId: 'org-a' },
    );
    assert.equal(chatterRows.length, 1);

    // 4. Root charts:queryData mode='sql' wraps next() in withSystemRlsBypass
    const guard = api.createNativeScopeMiddleware(rlsDb, { requests: { name: 'latticeRequests', fields: [] } });
    let sqlChartRlsCtx = null;
    await guard({
      state: { currentUser: { id: 1 }, currentRole: 'root' },
      action: { resourceName: 'charts', actionName: 'queryData', params: { values: { mode: 'sql', sql: 'SELECT count(*) FROM "latticeRequests"' } } },
    }, async () => {
      sqlChartRlsCtx = getActiveRlsContext();
    });
    assert.equal(sqlChartRlsCtx?.systemRlsBypass, true);

    // 5. native-integrations receiveAlert succeeds under DX_PG_RLS_SESSION=true
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      if (String(url).includes('/api/latticeAssets:get')) {
        return {
          ok: true,
          status: 200,
          body: new ReadableStream({
            start(controller) {
              controller.enqueue(Buffer.from(JSON.stringify({ data: { id: 5, name: 'Asset 5', status: 'active' } })));
              controller.close();
            },
          }),
        };
      }
      throw new Error(`Unexpected fetch ${url}`);
    };
    rlsDb.getRepository = ((origGet) => (name) => {
      if (name === 'latticeAssets') {
        return { findOne: async () => ({ id: 5, organizationId: 'org-a' }) };
      }
      return origGet(name);
    })(rlsDb.getRepository);
    try {
      const integActions = createIntegrationActions();
      const alertCtx = {
        method: 'POST',
        app: { db: rlsDb },
        state: { currentUser: { id: 12 }, currentRole: 'ldx_connector' },
        get: () => '',
        action: { params: { values: { eventId: 'evt-rls-1', assetId: 5, handlerId: 1, severity: 'high' } } },
        throw(s, m) { throw Object.assign(new Error(m || String(s)), { status: s }); },
      };
      await integActions.receiveAlert(alertCtx);
      assert.equal(alertCtx.body.id, 77);
      assert.equal(alertCtx.body.duplicate, false);
    } finally {
      globalThis.fetch = origFetch;
    }
  } finally {
    if (prevFlag === undefined) delete process.env.DX_PG_RLS_SESSION;
    else process.env.DX_PG_RLS_SESSION = prevFlag;
  }
});

test('Bug #2: root latticeOrders:create with omitted organizationId auto-resolves from root employee record and populates document defaults', async () => {
  const rootEmployee = { id: 10, userId: 1, organizationId: 'org-a', departmentId: 4, active: true };
  const guard = api.createNativeScopeMiddleware(db([rootEmployee]), {
    orders: { name: 'latticeOrders', fields: [] },
    requests: { name: 'latticeRequests', fields: [] },
    assets: { name: 'latticeAssets', fields: [] },
  });

  const orderCtx = {
    state: { currentUser: { id: 1 }, currentRole: 'root' },
    action: {
      resourceName: 'latticeOrders',
      actionName: 'create',
      params: { values: { code: 'ORD-001', name: 'Đơn vận chuyển HCM - Cần Thơ' } },
    },
  };
  let ran = false;
  await guard(orderCtx, async () => { ran = true; });
  assert.equal(ran, true);
  assert.equal(orderCtx.action.params.values.organizationId, 'org-a');
  assert.equal(orderCtx.action.params.values.status, 'draft');
  assert.equal(orderCtx.action.params.values.version, 1);
  assert.equal(orderCtx.action.params.values.requesterId, 10);
  assert.equal(orderCtx.action.params.values.departmentId, 4);

  // Non-document scoped collection receives organizationId without document-only fields
  const assetCtx = {
    state: { currentUser: { id: 1 }, currentRole: 'root' },
    action: {
      resourceName: 'latticeAssets',
      actionName: 'create',
      params: { values: { code: 'AST-01', name: 'Xe lạnh 01', organizationId: '   ' } },
    },
  };
  await guard(assetCtx, async () => {});
  assert.equal(assetCtx.action.params.values.organizationId, 'org-a');
  assert.equal(assetCtx.action.params.values.requesterId, undefined);
  assert.equal(assetCtx.action.params.values.status, undefined);

  // X-Organization-Id header overrides default lookup when valid, ignores 'all'
  const headerCtx = {
    get: (h) => (h === 'X-Organization-Id' ? 'org-hdr' : ''),
    state: { currentUser: { id: 1 }, currentRole: 'root' },
    action: {
      resourceName: 'latticeRequests',
      actionName: 'create',
      params: { values: { code: 'REQ-01', name: 'Yêu cầu cấp thiết bị' } },
    },
  };
  await guard(headerCtx, async () => {});
  assert.equal(headerCtx.action.params.values.organizationId, 'org-hdr');
  assert.equal(headerCtx.action.params.values.status, 'draft');
  assert.equal(headerCtx.action.params.values.version, 1);

  const allHeaderCtx = {
    get: (h) => (h === 'X-Organization-Id' ? 'all' : ''),
    state: { currentUser: { id: 1 }, currentRole: 'root' },
    action: {
      resourceName: 'latticeOrders',
      actionName: 'create',
      params: { values: { code: 'ORD-002', name: 'Bỏ qua header all' } },
    },
  };
  await guard(allHeaderCtx, async () => {});
  assert.equal(allHeaderCtx.action.params.values.organizationId, 'org-a');
});

test('Bug #2: root without employee record resolves default organizationId from latticeOrganizations under FORCE RLS', async () => {
  const prevFlag = process.env.DX_PG_RLS_SESSION;
  const txStates = new WeakMap();
  let txSeq = 0;

  const isBypassed = (opts) => {
    const st = opts?.transaction ? txStates.get(opts.transaction) : null;
    return Boolean(st && st.bypass === 'on');
  };

  const rlsDb = {
    sequelize: {
      getDialect: () => 'postgres',
      transaction: async (cb) => {
        const tx = { id: `tx-root-org-${++txSeq}`, LOCK: { UPDATE: 'UPDATE' } };
        txStates.set(tx, { bypass: '' });
        return cb(tx);
      },
      query: async (sql, opts = {}) => {
        const text = String(sql);
        const st = opts?.transaction ? txStates.get(opts.transaction) : null;
        if (text.includes("set_config('app.rls_bypass', 'on'")) {
          if (st) st.bypass = 'on';
        }
        return [[]];
      },
    },
    getRepository(name) {
      if (name === 'latticeEmployees') {
        return { find: async () => [] };
      }
      if (name === 'latticeOrganizations') {
        return {
          find: async (opts) => {
            if (!isBypassed(opts)) return [];
            return [{ id: 1, code: 'org-primary', active: true, get: (k) => ({ id: 1, code: 'org-primary', active: true }[k]) }];
          },
        };
      }
      return null;
    },
  };

  try {
    process.env.DX_PG_RLS_SESSION = 'true';
    const guard = api.createNativeScopeMiddleware(rlsDb, {
      orders: { name: 'latticeOrders', fields: [] },
    });
    let observedValues = null;
    const ctx = {
      state: { currentUser: { id: 1 }, currentRole: 'root' },
      action: {
        resourceName: 'latticeOrders',
        actionName: 'create',
        params: { values: { code: 'ORD-RLS-1', name: 'Đơn RLS root' } },
      },
    };
    await guard(ctx, async () => {
      observedValues = { ...ctx.action.params.values };
    });
    assert.equal(observedValues.organizationId, 'org-primary');
    assert.equal(observedValues.status, 'draft');
    assert.equal(observedValues.version, 1);
    assert.equal(observedValues.requesterId, undefined);
    assert.equal(observedValues.departmentId, undefined);
  } finally {
    if (prevFlag === undefined) delete process.env.DX_PG_RLS_SESSION;
    else process.env.DX_PG_RLS_SESSION = prevFlag;
  }
});

test('Bug #2: root explicit organizationId on latticeOrders:create is preserved untouched', async () => {
  const rootEmployee = { id: 10, userId: 1, organizationId: 'org-a', departmentId: 4, active: true };
  const guard = api.createNativeScopeMiddleware(db([rootEmployee]), {
    orders: { name: 'latticeOrders', fields: [] },
  });
  const ctx = {
    state: { currentUser: { id: 1 }, currentRole: 'root' },
    action: {
      resourceName: 'latticeOrders',
      actionName: 'create',
      params: { values: { code: 'ORD-B', name: 'Đơn org-b', organizationId: 'org-b' } },
    },
  };
  let ran = false;
  await guard(ctx, async () => { ran = true; });
  assert.equal(ran, true);
  assert.deepEqual(ctx.action.params.values, {
    code: 'ORD-B',
    name: 'Đơn org-b',
    organizationId: 'org-b',
  });
});

test('Bug #2: root falls back to first active latticeEmployees or latticeDepartments org when latticeOrganizations is unavailable', async () => {
  const prevDefault = process.env.DX_DEFAULT_ORGANIZATION_ID;
  const prevLatticeDefault = process.env.LATTICE_DEFAULT_ORGANIZATION_ID;
  delete process.env.DX_DEFAULT_ORGANIZATION_ID;
  delete process.env.LATTICE_DEFAULT_ORGANIZATION_ID;
  try {
    // Fallback 1: latticeOrganizations throws/unavailable -> latticeEmployees first active org (without inheriting employeeId/departmentId)
    const fallbackEmpDb = {
      getRepository(name) {
        if (name === 'latticeOrganizations') throw new Error('Collection not found');
        if (name === 'latticeEmployees') {
          return {
            find: async ({ filter }) => {
              if (filter?.userId != null) return [];
              if (filter?.active === true) {
                return [{ id: 55, userId: 99, organizationId: 'org-emp-fallback', departmentId: 8, active: true }];
              }
              return [];
            },
          };
        }
        return null;
      },
    };
    const guard1 = api.createNativeScopeMiddleware(fallbackEmpDb, {
      orders: { name: 'latticeOrders', fields: [] },
    });
    const ctx1 = {
      state: { currentUser: { id: 1 }, currentRole: 'root' },
      action: {
        resourceName: 'latticeOrders',
        actionName: 'create',
        params: { values: { code: 'ORD-FB-1', name: 'Fallback Employee Org' } },
      },
    };
    await guard1(ctx1, async () => {});
    assert.equal(ctx1.action.params.values.organizationId, 'org-emp-fallback');
    assert.equal(ctx1.action.params.values.requesterId, undefined);
    assert.equal(ctx1.action.params.values.departmentId, undefined);

    // Fallback 2: latticeEmployees empty -> latticeDepartments first active org
    const fallbackDeptDb = {
      getRepository(name) {
        if (name === 'latticeOrganizations') return null;
        if (name === 'latticeEmployees') return { find: async () => [] };
        if (name === 'latticeDepartments') {
          return {
            find: async ({ filter }) => (filter?.active === true ? [{ id: 7, organizationId: 'org-dept-fallback', active: true }] : []),
          };
        }
        return null;
      },
    };
    const guard2 = api.createNativeScopeMiddleware(fallbackDeptDb, {
      orders: { name: 'latticeOrders', fields: [] },
    });
    const ctx2 = {
      state: { currentUser: { id: 1 }, currentRole: 'root' },
      action: {
        resourceName: 'latticeOrders',
        actionName: 'create',
        params: { values: { code: 'ORD-FB-2', name: 'Fallback Dept Org' } },
      },
    };
    await guard2(ctx2, async () => {});
    assert.equal(ctx2.action.params.values.organizationId, 'org-dept-fallback');
  } finally {
    if (prevDefault === undefined) delete process.env.DX_DEFAULT_ORGANIZATION_ID;
    else process.env.DX_DEFAULT_ORGANIZATION_ID = prevDefault;
    if (prevLatticeDefault === undefined) delete process.env.LATTICE_DEFAULT_ORGANIZATION_ID;
    else process.env.LATTICE_DEFAULT_ORGANIZATION_ID = prevLatticeDefault;
  }
});

test('BUG-NATIVE-SCOPE-WHITELIST-ORG: non-root create/update appends server-injected organizationId and ESS requesterId to acl whitelist', async () => {
  const employee = { id: 7, userId: 22, organizationId: 'cuulong-aqua', departmentId: 3, active: true };
  const colMeta = {
    latticeCustomLeaveRequests: {
      getField: (f) => ({
        requesterId: { name: 'requesterId', type: 'bigInt' },
        requester: { name: 'requester', type: 'belongsTo', foreignKey: 'requesterId' },
      }[f] || null),
    },
    latticeCustomHarvestBatches: {
      getField: () => null,
    },
  };
  const customDb = {
    getRepository: db([employee]).getRepository,
    getCollection: (name) => colMeta[name] || null,
  };
  const guard = api.createNativeScopeMiddleware(customDb, {
    orders: { name: 'latticeOrders', fields: [] },
    assets: { name: 'latticeAssets', fields: [] },
  });

  // 1. ESS create with acl whitelist omitting organizationId & requesterId
  const origLeaveWhitelist = ['leaveCode', 'leaveType', 'reason'];
  const leaveCtx = {
    state: { currentUser: { id: 22 }, currentRole: 'ldx_driver' },
    action: {
      resourceName: 'latticeCustomLeaveRequests',
      actionName: 'create',
      params: {
        whitelist: origLeaveWhitelist,
        values: { leaveCode: 'LEV-SIM-1', leaveType: 'annual', reason: 'Nghỉ phép' },
      },
    },
  };
  await guard(leaveCtx, async () => {});
  assert.equal(leaveCtx.action.params.values.organizationId, 'cuulong-aqua');
  assert.equal(leaveCtx.action.params.values.requesterId, 7);
  assert.ok(leaveCtx.action.params.whitelist.includes('organizationId'));
  assert.ok(leaveCtx.action.params.whitelist.includes('requesterId'));
  assert.deepEqual(origLeaveWhitelist, ['leaveCode', 'leaveType', 'reason'], 'Must not mutate original acl whitelist array');

  // 2. Domain latticeCustom* create appends organizationId only (no requesterId)
  const batchCtx = {
    state: { currentUser: { id: 22 }, currentRole: 'ldx_sourcing' },
    action: {
      resourceName: 'latticeCustomHarvestBatches',
      actionName: 'create',
      params: {
        whitelist: ['batchCode', 'name'],
        values: { batchCode: 'HB-1', name: 'Tôm sú' },
      },
    },
  };
  await guard(batchCtx, async () => {});
  assert.equal(batchCtx.action.params.values.organizationId, 'cuulong-aqua');
  assert.equal(batchCtx.action.params.values.requesterId, undefined);
  assert.deepEqual(batchCtx.action.params.whitelist, ['batchCode', 'name', 'organizationId']);

  // 3. Spoofed organizationId still fails 403 NATIVE_ORGANIZATION_MISMATCH
  await assert.rejects(
    guard({
      state: { currentUser: { id: 22 }, currentRole: 'ldx_sourcing' },
      action: {
        resourceName: 'latticeCustomHarvestBatches',
        actionName: 'create',
        params: { whitelist: ['batchCode'], values: { batchCode: 'HB-2', organizationId: 'cuulong-agro' } },
      },
    }, async () => {}),
    { code: 'NATIVE_ORGANIZATION_MISMATCH', status: 403 },
  );

  // 4. Document create also ensures organizationId, status, version, requesterId, departmentId are whitelisted
  const orderCtx = {
    state: { currentUser: { id: 22 }, currentRole: 'ldx_dispatcher' },
    action: {
      resourceName: 'latticeOrders',
      actionName: 'create',
      params: {
        whitelist: ['code', 'name'],
        values: { code: 'ORD-WL-1', name: 'Đơn whitelist' },
      },
    },
  };
  await guard(orderCtx, async () => {});
  for (const reqField of ['organizationId', 'status', 'version', 'requesterId', 'departmentId']) {
    assert.ok(orderCtx.action.params.whitelist.includes(reqField), `Missing ${reqField} in document whitelist`);
  }

  // 5. NocoBase checkChangesWithAssociation reads ctx.permission.can.params.whitelist; clone without mutating shared cache
  const sharedAclWhitelist = Object.freeze(['leaveCode', 'leaveType', 'reason']);
  const sharedCanParams = Object.freeze({ whitelist: sharedAclWhitelist });
  const sharedCan = Object.freeze({ params: sharedCanParams });
  const permCtx = {
    state: { currentUser: { id: 22 }, currentRole: 'ldx_driver' },
    permission: { can: sharedCan },
    action: {
      resourceName: 'latticeCustomLeaveRequests',
      actionName: 'create',
      params: {
        whitelist: sharedAclWhitelist,
        values: { leaveCode: 'LEV-PERM-1', leaveType: 'annual', reason: 'ACL perm whitelist' },
      },
    },
  };
  await guard(permCtx, async () => {});
  assert.equal(permCtx.action.params.values.organizationId, 'cuulong-aqua');
  assert.equal(permCtx.action.params.values.requesterId, 7);
  assert.ok(permCtx.action.params.whitelist.includes('organizationId'));
  assert.ok(permCtx.action.params.whitelist.includes('requesterId'));
  assert.ok(permCtx.permission.can.params.whitelist.includes('organizationId'));
  assert.ok(permCtx.permission.can.params.whitelist.includes('requesterId'));
  assert.notEqual(permCtx.permission.can, sharedCan);
  assert.notEqual(permCtx.permission.can.params, sharedCanParams);
  assert.deepEqual(sharedAclWhitelist, ['leaveCode', 'leaveType', 'reason']);

  // Also works when only ctx.permission.can.params.whitelist is set (no ctx.action.params.whitelist)
  const onlyPermCan = Object.freeze({ params: Object.freeze({ whitelist: Object.freeze(['code', 'name']) }) });
  const assetPermCtx = {
    state: { currentUser: { id: 22 }, currentRole: 'ldx_ot_engineer' },
    permission: { can: onlyPermCan },
    action: {
      resourceName: 'latticeAssets',
      actionName: 'create',
      params: {
        values: { code: 'AST-PERM-1', name: 'Chiller Perm' },
      },
    },
  };
  await guard(assetPermCtx, async () => {});
  assert.equal(assetPermCtx.action.params.values.organizationId, 'cuulong-aqua');
  assert.deepEqual(assetPermCtx.permission.can.params.whitelist, ['code', 'name', 'organizationId']);
});

test('Observation #3A: :export allows safe table export with org/page clamp and blocks dotted/sensitive columns & fields', async () => {
  const employee = { id: 7, userId: 22, organizationId: 'cuulong-aqua', departmentId: 3, active: true };
  const essMeta = {
    getField: (f) => ({
      requester: { name: 'requester', foreignKey: 'requesterId' },
      assignee: { name: 'assignee', foreignKey: 'assigneeId' },
    }[f] || null),
  };
  const customDb = {
    getRepository: db([employee]).getRepository,
    getCollection: (name) => (name === 'latticeCustomLeaveRequests' ? essMeta : null),
  };
  const guard = api.createNativeScopeMiddleware(customDb, {
    orders: { name: 'latticeOrders', fields: [] },
  });
  const makeCtx = (resourceName, params = {}) => ({
    state: { currentUser: { id: 22 }, currentRole: 'ldx_hr' },
    action: { resourceName, actionName: 'export', params },
  });

  // 1. Valid NocoBase :export payload with columns array of { dataIndex: ['field'], title } + self filter
  const validExport = makeCtx('latticeCustomLeaveRequests', {
    values: {
      columns: [
        { dataIndex: ['leaveCode'], title: 'Mã đơn' },
        { dataIndex: 'status', title: 'Trạng thái' },
      ],
    },
    filter: { $or: [{ 'requester.userId': { $eq: 22 } }, { 'assignee.userId': { $eq: 22 } }] },
    pageSize: 9999,
  });
  let ran = false;
  await guard(validExport, async () => { ran = true; });
  assert.equal(ran, true);
  assert.equal(validExport.action.params.pageSize, 200);
  assert.deepEqual(validExport.action.params.filter, {
    $and: [
      { organizationId: 'cuulong-aqua' },
      { $or: [{ requesterId: { $eq: 7 } }, { assigneeId: { $eq: 7 } }] },
    ],
  });

  // 2. JSON-stringified columns on params.columns also works
  const jsonExport = makeCtx('latticeOrders', {
    columns: JSON.stringify([{ dataIndex: ['code'], title: 'Mã đơn' }]),
    fields: ['id', 'code'],
  });
  await guard(jsonExport, async () => {});
  assert.deepEqual(jsonExport.action.params.filter, {
    $and: [{ organizationId: 'cuulong-aqua' }, {}],
  });

  // 3. Dotted relation expansion or sensitive fields in columns/fields are rejected with 403
  for (const badParams of [
    { values: { columns: [{ dataIndex: ['requester', 'email'], title: 'Email' }] } },
    { values: { columns: [{ dataIndex: 'user.passwordHash', title: 'Hash' }] } },
    { columns: ['id', 'passwordHash'] },
    { columns: JSON.stringify([{ dataIndex: ['secret'] }]) },
    { columns: 'not-json' },
    { fields: ['id', 'identitySubject'] },
    { fields: [['requester', 'userId']] },
  ]) {
    await assert.rejects(
      guard(makeCtx('latticeCustomLeaveRequests', badParams), async () => {}),
      { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED', status: 403 },
    );
  }
});

test('Observation #3B: self-actor dotted filters depend on collection requester/assignee fields in both collection actions and charts:queryData', async () => {
  const employee = { id: 7, userId: 22, organizationId: 'cuulong-aqua', departmentId: 3, active: true };
  const collections = {
    latticeCustomLeaveRequests: {
      getField: (f) => ({
        requester: { name: 'requester', foreignKey: 'requesterId' },
        assignee: { name: 'assignee', foreignKey: 'assigneeId' },
      }[f] || null),
    },
    latticeCustomWorkOrders: {
      getField: (f) => (f === 'assignee' ? { name: 'assignee', foreignKey: 'assigneeId' } : null),
    },
    latticeCustomHarvestBatches: {
      getField: () => null,
    },
  };
  const customDb = {
    getRepository: db([employee]).getRepository,
    getCollection: (name) => collections[name] || null,
  };
  const guard = api.createNativeScopeMiddleware(customDb, {
    orders: { name: 'latticeOrders', fields: [] },
  });
  const makeListCtx = (resourceName, filter) => ({
    state: { currentUser: { id: 22 }, currentRole: 'ldx_driver' },
    action: { resourceName, actionName: 'list', params: { filter } },
  });
  const makeChartCtx = (collection, filter) => ({
    state: { currentUser: { id: 22 }, currentRole: 'ldx_driver' },
    action: { resourceName: 'charts', actionName: 'queryData', params: { values: { mode: 'builder', collection, filter } } },
  });

  // 1. ESS collection (both requester + assignee) allows $or self filter in list & charts
  const essScope = { $or: [{ 'requester.userId': { $eq: 22 } }, { 'assignee.userId': { $eq: 22 } }] };
  const essList = makeListCtx('latticeCustomLeaveRequests', essScope);
  await guard(essList, async () => {});
  assert.deepEqual(essList.action.params.filter, {
    $and: [
      { organizationId: 'cuulong-aqua' },
      { $or: [{ requesterId: { $eq: 7 } }, { assigneeId: { $eq: 7 } }] },
    ],
  });
  const essChart = makeChartCtx('latticeCustomLeaveRequests', essScope);
  await guard(essChart, async () => {});
  assert.deepEqual(essChart.action.params.values.filter, {
    $and: [
      { organizationId: 'cuulong-aqua' },
      { $or: [{ requesterId: { $eq: 7 } }, { assigneeId: { $eq: 7 } }] },
    ],
  });

  // 2. WorkOrders (assignee only) allows assignee.userId and rejects requester.userId in list & charts
  const woList = makeListCtx('latticeCustomWorkOrders', { 'assignee.userId': { $eq: 22 } });
  await guard(woList, async () => {});
  assert.deepEqual(woList.action.params.filter, {
    $and: [{ organizationId: 'cuulong-aqua' }, { assigneeId: { $eq: 7 } }],
  });
  await assert.rejects(
    guard(makeListCtx('latticeCustomWorkOrders', { 'requester.userId': { $eq: 22 } }), async () => {}),
    { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED', status: 403 },
  );
  await assert.rejects(
    guard(makeChartCtx('latticeCustomWorkOrders', { 'requester.userId': { $eq: 22 } }), async () => {}),
    { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED', status: 403 },
  );

  // 3. Domain collection without requester/assignee rejects both, and foreign/other dotted paths reject everywhere
  for (const badFilter of [
    { 'requester.userId': { $eq: 22 } },
    { 'assignee.userId': { $eq: 22 } },
    { 'harvestBatch.supplierId': 1 },
  ]) {
    await assert.rejects(
      guard(makeListCtx('latticeCustomHarvestBatches', badFilter), async () => {}),
      { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED', status: 403 },
    );
    await assert.rejects(
      guard(makeChartCtx('latticeCustomHarvestBatches', badFilter), async () => {}),
      { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED', status: 403 },
    );
  }
  await assert.rejects(
    guard(makeListCtx('latticeCustomLeaveRequests', { 'requester.userId': { $eq: 999 } }), async () => {}),
    { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED', status: 403 },
  );
});

test('Gate 1 & Gate 2 fixes: safe verification hashes allowed, :export validates values.fields, and ESS requesterId spoofing blocked', async () => {
  const employee = { id: 7, userId: 22, organizationId: 'cuulong-aqua', departmentId: 3, active: true };
  const essMeta = {
    getField: (f) => ({
      requesterId: { name: 'requesterId', type: 'bigInt' },
      requester: { name: 'requester', foreignKey: 'requesterId' },
      assignee: { name: 'assignee', foreignKey: 'assigneeId' },
    }[f] || null),
  };
  const customDb = {
    getRepository: db([employee]).getRepository,
    getCollection: (name) => (name === 'latticeCustomLeaveRequests' || name === 'latticeCustomExpenseClaims' ? essMeta : null),
  };
  const guard = api.createNativeScopeMiddleware(customDb, {
    orders: { name: 'latticeOrders', fields: [] },
  });

  // 1. Legitimate verification hash fields (pkiMerkleHash, pkiSignatureHash, qrVerificationHash, merkleHash, fileHash, contentHash) allowed in fields/columns/filter/sort
  const customsList = {
    state: { currentUser: { id: 22 }, currentRole: 'ldx_export_sales' },
    action: {
      resourceName: 'latticeCustomCustomsDocs',
      actionName: 'list',
      params: {
        fields: ['id', 'customsCode', 'pkiMerkleHash', 'qrVerificationHash', 'fileHash', 'contentHash'],
        sort: ['-pkiMerkleHash'],
        filter: { pkiMerkleHash: { $ne: null } },
      },
    },
  };
  await guard(customsList, async () => {});

  const invoiceExport = {
    state: { currentUser: { id: 22 }, currentRole: 'ldx_finance' },
    action: {
      resourceName: 'latticeCustomInvoices',
      actionName: 'export',
      params: {
        fields: ['id', 'invoiceCode', 'pkiSignatureHash', 'merkleHash'],
        values: {
          columns: [{ dataIndex: ['pkiSignatureHash'], title: 'PKI Hash' }],
        },
      },
    },
  };
  await guard(invoiceExport, async () => {});

  // Credential hashes & secrets remain blocked in fields, values.fields, columns, filter, sort
  for (const sensitiveKey of ['passwordHash', 'secretHash', 'pinHash', 'keyHash', 'tokenHash', 'authHash', 'sessionHash', 'accessTokenHash', 'salt', 'secret', 'privateKey']) {
    await assert.rejects(
      guard({
        state: { currentUser: { id: 22 }, currentRole: 'ldx_hr' },
        action: { resourceName: 'latticeCustomPayslips', actionName: 'list', params: { fields: ['id', sensitiveKey] } },
      }, async () => {}),
      { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED', status: 403 },
    );
  }

  // 2. :export validates params.values.fields for sensitive keys and dotted relation paths
  for (const badExportValues of [
    { fields: ['passwordHash'] },
    { fields: ['requester.userId'] },
    { fields: [['requester', 'email']] },
    { fields: 'id,user.password' },
    { appends: ['requester'] },
  ]) {
    await assert.rejects(
      guard({
        state: { currentUser: { id: 22 }, currentRole: 'ldx_hr' },
        action: { resourceName: 'latticeCustomPayslips', actionName: 'export', params: { values: badExportValues } },
      }, async () => {}),
      { code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED', status: 403 },
    );
  }

  // 3. ESS requesterId spoofing blocked 403 on :create & :update for non-privileged roles, allowed for HR/Director/Admin
  for (const actionName of ['create', 'update']) {
    for (const spoofedVal of [99, '99', null, '']) {
      await assert.rejects(
        guard({
          state: { currentUser: { id: 22 }, currentRole: 'ldx_driver', currentRoles: ['ldx_driver'] },
          action: {
            resourceName: 'latticeCustomLeaveRequests',
            actionName,
            params: { ...(actionName === 'update' ? { filterByTk: 10 } : {}), values: { leaveCode: 'L-SPOOF', requesterId: spoofedVal } },
          },
        }, async () => {}),
        { code: 'NATIVE_PROTECTED_FIELD', status: 403 },
      );
    }

    // Own employeeId succeeds
    await guard({
      state: { currentUser: { id: 22 }, currentRole: 'ldx_driver', currentRoles: ['ldx_driver'] },
      action: {
        resourceName: 'latticeCustomExpenseClaims',
        actionName,
        params: { ...(actionName === 'update' ? { filterByTk: 10 } : {}), values: { claimCode: 'E-OWN', requesterId: 7 } },
      },
    }, async () => {});
  }

  // Omitting requesterId on ESS :create still auto-injects actor.employeeId
  const omittedCtx = {
    state: { currentUser: { id: 22 }, currentRole: 'ldx_driver', currentRoles: ['ldx_driver'] },
    action: {
      resourceName: 'latticeCustomLeaveRequests',
      actionName: 'create',
      params: { whitelist: ['leaveCode'], values: { leaveCode: 'L-AUTO' } },
    },
  };
  await guard(omittedCtx, async () => {});
  assert.equal(omittedCtx.action.params.values.requesterId, 7);
  assert.ok(omittedCtx.action.params.whitelist.includes('requesterId'));

  // Privileged HR/Director/Admin roles can set another employee's requesterId on ESS :create & :update
  for (const privRole of ['ldx_hr', 'ldx_director', 'ldx_admin', 'admin']) {
    for (const actionName of ['create', 'update']) {
      await guard({
        state: { currentUser: { id: 22 }, currentRole: privRole, currentRoles: [privRole] },
        action: {
          resourceName: 'latticeCustomLeaveRequests',
          actionName,
          params: { ...(actionName === 'update' ? { filterByTk: 10 } : {}), values: { leaveCode: 'L-HR', requesterId: 99 } },
        },
      }, async () => {});
    }
  }
});

test('Option 1B: normalizeSingleHopBelongsToValues unwraps { id } / null via getEffectiveFieldDefs and checks FK org without active:true on custom tables', async () => {
  assert.equal(typeof api.getEffectiveFieldDefs, 'function');
  assert.equal(typeof api.normalizeSingleHopBelongsToValues, 'function');

  // Direct scopeNativeValues still rejects nested object (native-scope.test.cjs:43)
  assert.throws(
    () => api.scopeNativeValues({ department: { id: 8 } }, { organizationId: 'cuulong-aqua' }),
    { status: 403, code: 'NATIVE_PROTECTED_FIELD' },
  );

  const employee = { id: 7, userId: 22, organizationId: 'cuulong-aqua', departmentId: 3, active: true };
  const seenProjectFilters = [];
  const seenDeptFilters = [];
  const customCollections = {
    latticeCustomProjects: {
      fields: new Map([
        ['id', { name: 'id', type: 'bigInt' }],
        ['organizationId', { name: 'organizationId', type: 'string' }],
        ['projectName', { name: 'projectName', type: 'string' }],
        ['tasks', { name: 'tasks', type: 'hasMany', target: 'latticeCustomProjectTasks', foreignKey: 'projectId' }],
      ]),
    },
    latticeCustomProjectTasks: {
      fields: new Map([
        ['id', { name: 'id', type: 'bigInt' }],
        ['organizationId', { name: 'organizationId', type: 'string' }],
        ['taskTitle', { name: 'taskTitle', type: 'string' }],
        ['projectId', { name: 'projectId', type: 'bigInt' }],
        ['project', { name: 'project', type: 'belongsTo', target: 'latticeCustomProjects', foreignKey: 'projectId' }],
        ['departmentId', { name: 'departmentId', type: 'bigInt' }],
        ['department', { name: 'department', type: 'belongsTo', target: 'latticeDepartments', foreignKey: 'departmentId' }],
        ['requesterId', { name: 'requesterId', type: 'bigInt' }],
        ['requester', { name: 'requester', type: 'belongsTo', target: 'latticeEmployees', foreignKey: 'requesterId' }],
      ]),
    },
  };
  const customDb = {
    getCollection: (name) => customCollections[name] || null,
    getRepository: (name) => {
      if (name === 'latticeEmployees') {
        return {
          find: db([employee]).getRepository('latticeEmployees').find,
          findOne: async ({ filter }) => (
            Number(filter.id) === 7 && filter.organizationId === 'cuulong-aqua' && filter.active === true
              ? employee
              : null
          ),
        };
      }
      if (name === 'latticeCustomProjects') {
        return {
          findOne: async ({ filter }) => {
            seenProjectFilters.push(filter);
            if (Object.hasOwn(filter, 'active')) {
              throw new Error('SQLITE/PG ERROR: column "active" does not exist');
            }
            return Number(filter.id) === 12 && filter.organizationId === 'cuulong-aqua'
              ? { id: 12, organizationId: 'cuulong-aqua', projectName: 'DX 2026' }
              : null;
          },
        };
      }
      if (name === 'latticeDepartments') {
        return {
          findOne: async ({ filter }) => {
            seenDeptFilters.push(filter);
            return Number(filter.id) === 3 && filter.organizationId === 'cuulong-aqua' && filter.active === true
              ? { id: 3, organizationId: 'cuulong-aqua', active: true }
              : null;
          },
        };
      }
      return null;
    },
  };
  const schemas = {
    departments: {
      name: 'latticeDepartments',
      fields: [
        { name: 'organizationId', type: 'string' },
        { name: 'active', type: 'boolean' },
      ],
    },
    employees: {
      name: 'latticeEmployees',
      fields: [
        { name: 'organizationId', type: 'string' },
        { name: 'active', type: 'boolean' },
        { name: 'user', type: 'belongsTo', target: 'users', foreignKey: 'userId' },
      ],
    },
  };
  const guard = api.createNativeScopeMiddleware(customDb, schemas);

  // 1. Create with { project: { id: 12 }, department: { id: 3 } } normalizes to projectId/departmentId, updates whitelist, verifies FK without active:true on custom target and WITH active:true on core target
  const createCtx = {
    state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
    action: {
      resourceName: 'latticeCustomProjectTasks',
      actionName: 'create',
      params: {
        whitelist: ['taskTitle'],
        values: { taskTitle: 'T1', project: { id: 12 }, department: { id: 3 } },
      },
    },
  };
  await guard(createCtx, async () => {});
  assert.equal(createCtx.action.params.values.projectId, 12);
  assert.equal(createCtx.action.params.values.departmentId, 3);
  assert.equal(Object.hasOwn(createCtx.action.params.values, 'project'), false);
  assert.equal(Object.hasOwn(createCtx.action.params.values, 'department'), false);
  assert.ok(createCtx.action.params.whitelist.includes('projectId'));
  assert.ok(createCtx.action.params.whitelist.includes('departmentId'));
  assert.deepEqual(seenProjectFilters, [{ id: 12, organizationId: 'cuulong-aqua' }]);
  assert.deepEqual(seenDeptFilters, [{ id: 3, organizationId: 'cuulong-aqua', active: true }]);

  // 2. Update with { project: null } clears projectId: null without querying findOne
  const updateNullCtx = {
    state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
    action: {
      resourceName: 'latticeCustomProjectTasks',
      actionName: 'update',
      params: {
        filterByTk: 5,
        whitelist: ['taskTitle'],
        values: { taskTitle: 'T1-cleared', project: null },
      },
    },
  };
  await guard(updateNullCtx, async () => {});
  assert.equal(updateNullCtx.action.params.values.projectId, null);
  assert.equal(Object.hasOwn(updateNullCtx.action.params.values, 'project'), false);
  assert.ok(updateNullCtx.action.params.whitelist.includes('projectId'));
  assert.equal(seenProjectFilters.length, 1);

  // 3. Cross-org or missing FK { project: { id: 999 } } rejects 403 NATIVE_REFERENCE_UNAVAILABLE
  await assert.rejects(
    guard({
      state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
      action: {
        resourceName: 'latticeCustomProjectTasks',
        actionName: 'create',
        params: { values: { taskTitle: 'CrossOrg', project: { id: 999 } } },
      },
    }, async () => {}),
    { status: 403, code: 'NATIVE_REFERENCE_UNAVAILABLE' },
  );

  // 4. Multi-key nested object { project: { id: 12, projectName: 'Hack' } } and nested id still reject 403 NATIVE_PROTECTED_FIELD
  for (const badValues of [
    { taskTitle: 'Hack', project: { id: 12, projectName: 'Hack' } },
    { taskTitle: 'NestedId', project: { id: { nested: 1 } } },
    { taskTitle: 'Conflict', project: { id: 12 }, projectId: 99 },
  ]) {
    await assert.rejects(
      guard({
        state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
        action: {
          resourceName: 'latticeCustomProjectTasks',
          actionName: 'create',
          params: { values: badValues },
        },
      }, async () => {}),
      { status: 403, code: 'NATIVE_PROTECTED_FIELD' },
    );
  }
});

test('Option 1B: single-hop belongsTo appends[] and dotted fields respect schema, tenant scope, banned targets, and view ACL', async () => {
  const employee = { id: 7, userId: 22, organizationId: 'cuulong-aqua', departmentId: 3, active: true };
  const customCollections = {
    latticeCustomProjects: {
      fields: new Map([
        ['id', { name: 'id', type: 'bigInt' }],
        ['organizationId', { name: 'organizationId', type: 'string' }],
        ['projectName', { name: 'projectName', type: 'string' }],
        ['department', { name: 'department', type: 'belongsTo', target: 'latticeDepartments', foreignKey: 'departmentId' }],
        ['tasks', { name: 'tasks', type: 'hasMany', target: 'latticeCustomProjectTasks', foreignKey: 'projectId' }],
      ]),
    },
    latticeCustomProjectTasks: {
      fields: new Map([
        ['id', { name: 'id', type: 'bigInt' }],
        ['organizationId', { name: 'organizationId', type: 'string' }],
        ['taskTitle', { name: 'taskTitle', type: 'string' }],
        ['project', { name: 'project', type: 'belongsTo', target: 'latticeCustomProjects', foreignKey: 'projectId' }],
        ['department', { name: 'department', type: 'belongsTo', target: 'latticeDepartments', foreignKey: 'departmentId' }],
      ]),
    },
    latticeCustomRecruitmentOpenings: {
      fields: new Map([
        ['id', { name: 'id', type: 'bigInt' }],
        ['organizationId', { name: 'organizationId', type: 'string' }],
        ['positionTitle', { name: 'positionTitle', type: 'string' }],
        ['salaryBandVnd', { name: 'salaryBandVnd', type: 'double' }],
        ['department', { name: 'department', type: 'belongsTo', target: 'latticeDepartments', foreignKey: 'departmentId' }],
      ]),
    },
  };
  const customDb = {
    getCollection: (name) => customCollections[name] || null,
    getRepository: (name) => (name === 'latticeEmployees' ? db([employee]).getRepository('latticeEmployees') : null),
  };
  const schemas = {
    departments: {
      name: 'latticeDepartments',
      fields: [{ name: 'organizationId', type: 'string' }, { name: 'name', type: 'string' }, { name: 'active', type: 'boolean' }],
    },
    employees: {
      name: 'latticeEmployees',
      fields: [
        { name: 'organizationId', type: 'string' },
        { name: 'active', type: 'boolean' },
        { name: 'user', type: 'belongsTo', target: 'users', foreignKey: 'userId' },
      ],
    },
  };
  const guard = api.createNativeScopeMiddleware(customDb, schemas);

  const aclAllowingProjectsAndDept = {
    can: ({ roles, resource, action }) => {
      if (action !== 'view' && action !== 'list') return false;
      if (roles?.includes('ldx_no_project_view') && resource === 'latticeCustomProjects') return false;
      return ['latticeCustomProjects', 'latticeDepartments', 'latticeCustomProjectTasks'].includes(resource);
    },
  };

  // 1. Single-hop belongsTo appends & single-hop dotted fields succeed when ACL allows view, and sensitive fields are stripped on appended records
  const listCtx = {
    state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
    dataSource: { acl: aclAllowingProjectsAndDept },
    action: {
      resourceName: 'latticeCustomProjectTasks',
      actionName: 'list',
      params: { appends: ['project', 'department'], fields: ['id', 'taskTitle', 'project.projectName'] },
    },
  };
  await guard(listCtx, async () => {
    listCtx.body = {
      data: [{
        id: 1,
        organizationId: 'cuulong-aqua',
        project: { id: 12, organizationId: 'cuulong-aqua', projectName: 'DX', identitySubject: 'leak', unitCost: 999, salaryBandVnd: 50000000 },
        department: { id: 3, organizationId: 'cuulong-aqua', name: 'PMO' },
      }],
    };
  });
  assert.equal(listCtx.body.data[0].project.projectName, 'DX');
  assert.equal(listCtx.body.data[0].project.identitySubject, undefined);
  assert.equal(listCtx.body.data[0].project.unitCost, undefined);
  assert.equal(listCtx.body.data[0].project.salaryBandVnd, undefined);

  // 2. Missing view ACL on target rejects 403 NATIVE_RELATION_EXPANSION_UNSUPPORTED
  await assert.rejects(
    guard({
      state: { currentUser: { id: 22 }, currentRole: 'ldx_no_project_view', currentRoles: ['ldx_no_project_view'] },
      dataSource: { acl: aclAllowingProjectsAndDept },
      action: {
        resourceName: 'latticeCustomProjectTasks',
        actionName: 'list',
        params: { appends: ['project'] },
      },
    }, async () => {}),
    { status: 403, code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
  );

  // 3. Multi-hop, hasMany, banned target (users), and :export appends still reject 403 NATIVE_RELATION_EXPANSION_UNSUPPORTED
  for (const badReq of [
    { resourceName: 'latticeEmployees', actionName: 'list', params: { appends: ['user'] } },
    { resourceName: 'latticeCustomProjectTasks', actionName: 'list', params: { appends: ['project.department'] } },
    { resourceName: 'latticeCustomProjects', actionName: 'list', params: { appends: ['tasks'] } },
    { resourceName: 'latticeCustomProjectTasks', actionName: 'list', params: { fields: ['id', 'project.department.name'] } },
    { resourceName: 'latticeCustomProjectTasks', actionName: 'export', params: { appends: ['project'] } },
  ]) {
    await assert.rejects(
      guard({
        state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
        dataSource: { acl: aclAllowingProjectsAndDept },
        action: badReq,
      }, async () => {}),
      { status: 403, code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
    );
  }
});

test('Option 1B: latticeCustomItAssets ESS own scope & ldx_it_admin split scope + ResourceBookings/ProjectTasks anti-spoofing', async () => {
  const employee = { id: 7, userId: 22, organizationId: 'cuulong-aqua', departmentId: 3, active: true };
  const makeSelfMeta = () => ({
    fields: new Map([
      ['id', { name: 'id', type: 'bigInt' }],
      ['organizationId', { name: 'organizationId', type: 'string' }],
      ['requesterId', { name: 'requesterId', type: 'bigInt' }],
      ['requester', { name: 'requester', type: 'belongsTo', target: 'latticeEmployees', foreignKey: 'requesterId' }],
    ]),
  });
  const customDb = {
    getCollection: (name) => (
      ['latticeCustomItAssets', 'latticeCustomPayslips', 'latticeCustomResourceBookings', 'latticeCustomProjectTasks'].includes(name)
        ? makeSelfMeta()
        : null
    ),
    getRepository: (name) => {
      if (name === 'latticeEmployees') {
        return {
          find: async () => [employee],
          findOne: async ({ filter }) => ({ id: Number(filter.id), organizationId: 'cuulong-aqua', active: true }),
        };
      }
      return null;
    },
  };
  const guard = api.createNativeScopeMiddleware(customDb, {
    employees: { name: 'latticeEmployees', fields: [{ name: 'organizationId', type: 'string' }, { name: 'active', type: 'boolean' }] },
  });
  const makeCtx = (role, resourceName, actionName, params = {}) => ({
    state: { currentUser: { id: 22 }, currentRole: role, currentRoles: [role] },
    action: { resourceName, actionName, params },
  });

  // 1. latticeCustomItAssets: ldx_driver gets own-only read filter & cannot spoof requesterId on create/update
  const drvAssetList = makeCtx('ldx_driver', 'latticeCustomItAssets', 'list', {});
  await guard(drvAssetList, async () => {});
  assert.deepEqual(drvAssetList.action.params.filter, {
    $and: [{ organizationId: 'cuulong-aqua' }, { requesterId: 7 }],
  });
  await assert.rejects(
    guard(makeCtx('ldx_driver', 'latticeCustomItAssets', 'create', { values: { assetName: 'Laptop', requesterId: 99 } }), async () => {}),
    { status: 403, code: 'NATIVE_PROTECTED_FIELD' },
  );

  // 2. latticeCustomItAssets: ldx_it_admin gets org-wide read and org-wide write; ldx_hr gets org-wide read but NOT write spoof
  const itAssetList = makeCtx('ldx_it_admin', 'latticeCustomItAssets', 'list', {});
  await guard(itAssetList, async () => {});
  assert.deepEqual(itAssetList.action.params.filter, {
    $and: [{ organizationId: 'cuulong-aqua' }, {}],
  });
  await guard(makeCtx('ldx_it_admin', 'latticeCustomItAssets', 'create', { values: { assetName: 'Scanner', requesterId: 99 } }), async () => {});

  const hrAssetList = makeCtx('ldx_hr', 'latticeCustomItAssets', 'list', {});
  await guard(hrAssetList, async () => {});
  assert.deepEqual(hrAssetList.action.params.filter, {
    $and: [{ organizationId: 'cuulong-aqua' }, {}],
  });
  await assert.rejects(
    guard(makeCtx('ldx_hr', 'latticeCustomItAssets', 'create', { values: { assetName: 'Scanner', requesterId: 99 } }), async () => {}),
    { status: 403, code: 'NATIVE_PROTECTED_FIELD' },
  );

  // 3. ldx_it_admin remains strictly own-only on latticeCustomPayslips (both read and write)
  const itPayslipList = makeCtx('ldx_it_admin', 'latticeCustomPayslips', 'list', {});
  await guard(itPayslipList, async () => {});
  assert.deepEqual(itPayslipList.action.params.filter, {
    $and: [{ organizationId: 'cuulong-aqua' }, { requesterId: 7 }],
  });
  await assert.rejects(
    guard(makeCtx('ldx_it_admin', 'latticeCustomPayslips', 'create', { values: { code: 'PAY-1', requesterId: 99 } }), async () => {}),
    { status: 403, code: 'NATIVE_PROTECTED_FIELD' },
  );

  // 4. latticeCustomResourceBookings & latticeCustomProjectTasks enforce requesterId anti-spoof
  for (const col of ['latticeCustomResourceBookings', 'latticeCustomProjectTasks']) {
    for (const actionName of ['create', 'update']) {
      await assert.rejects(
        guard(makeCtx('ldx_driver', col, actionName, {
          ...(actionName === 'update' ? { filterByTk: 1 } : {}),
          values: { title: 'Spoof', requesterId: 99 },
        }), async () => {}),
        { status: 403, code: 'NATIVE_PROTECTED_FIELD' },
      );
      await assert.rejects(
        guard(makeCtx('ldx_driver', col, actionName, {
          ...(actionName === 'update' ? { filterByTk: 1 } : {}),
          values: { title: 'SpoofRel', requester: { id: 99 } },
        }), async () => {}),
        { status: 403, code: 'NATIVE_PROTECTED_FIELD' },
      );
    }
    const autoCtx = makeCtx('ldx_driver', col, 'create', { whitelist: ['title'], values: { title: 'Own' } });
    await guard(autoCtx, async () => {});
    assert.equal(autoCtx.action.params.values.requesterId, 7);
    assert.ok(autoCtx.action.params.whitelist.includes('requesterId'));
  }

  // Override roles: ldx_it_admin on ResourceBookings (not ProjectTasks), ldx_pmo_lead on ProjectTasks (not ResourceBookings)
  await guard(makeCtx('ldx_it_admin', 'latticeCustomResourceBookings', 'create', { values: { title: 'Room', requesterId: 99 } }), async () => {});
  await assert.rejects(
    guard(makeCtx('ldx_it_admin', 'latticeCustomProjectTasks', 'create', { values: { taskTitle: 'Task', requesterId: 99 } }), async () => {}),
    { status: 403, code: 'NATIVE_PROTECTED_FIELD' },
  );
  await guard(makeCtx('ldx_pmo_lead', 'latticeCustomProjectTasks', 'create', { values: { taskTitle: 'Task', requesterId: 99 } }), async () => {});
  await assert.rejects(
    guard(makeCtx('ldx_pmo_lead', 'latticeCustomResourceBookings', 'create', { values: { title: 'Room', requesterId: 99 } }), async () => {}),
    { status: 403, code: 'NATIVE_PROTECTED_FIELD' },
  );
});

test('Option 1B: raw query appends[] are validated even when @nocobase/acl strips unrecognized appends from action.params.appends', async () => {
  const employee = { id: 7, userId: 22, organizationId: 'cuulong-aqua', departmentId: 3, active: true };
  const customCollections = {
    latticeCustomProjects: {
      fields: new Map([
        ['id', { name: 'id', type: 'bigInt' }],
        ['organizationId', { name: 'organizationId', type: 'string' }],
        ['projectName', { name: 'projectName', type: 'string' }],
      ]),
    },
    latticeCustomProjectTasks: {
      fields: new Map([
        ['id', { name: 'id', type: 'bigInt' }],
        ['organizationId', { name: 'organizationId', type: 'string' }],
        ['taskTitle', { name: 'taskTitle', type: 'string' }],
        ['project', { name: 'project', type: 'belongsTo', target: 'latticeCustomProjects', foreignKey: 'projectId' }],
        ['department', { name: 'department', type: 'belongsTo', target: 'latticeDepartments', foreignKey: 'departmentId' }],
        ['assignee', { name: 'assignee', type: 'belongsTo', target: 'latticeEmployees', foreignKey: 'assigneeId' }],
        ['createdBy', { name: 'createdBy', type: 'belongsTo', target: 'users', foreignKey: 'createdById' }],
      ]),
    },
  };
  const customDb = {
    getCollection: (name) => customCollections[name] || null,
    getRepository: (name) => (name === 'latticeEmployees' ? db([employee]).getRepository('latticeEmployees') : null),
  };
  const guard = api.createNativeScopeMiddleware(customDb, {
    departments: { name: 'latticeDepartments', fields: [{ name: 'organizationId', type: 'string' }] },
    employees: { name: 'latticeEmployees', fields: [{ name: 'organizationId', type: 'string' }] },
  });

  // 1. Valid single-hop query appends (array, comma-separated string, multi-value) succeed when ACL passes them through
  for (const okCase of [
    { params: { appends: ['project'] }, query: { appends: ['project'] } },
    { params: { appends: ['department', 'assignee'] }, query: { appends: 'department,assignee' } },
    { params: { appends: ['assignee', 'department'] }, query: { appends: ['assignee', 'department'] } },
    { params: {}, query: { appends: 'project' } },
  ]) {
    await guard({
      state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
      request: { query: okCase.query },
      action: { resourceName: 'latticeCustomProjectTasks', actionName: 'list', params: { ...okCase.params } },
    }, async () => {});
  }

  // 2. When ACL strips unknown/banned appends (e.g. ?appends[]=user or ?appends[]=createdBy) leaving params.appends empty or filtered, raw query appends still trigger 403 NATIVE_RELATION_EXPANSION_UNSUPPORTED
  for (const badCase of [
    { params: {}, query: { appends: ['user'] } },
    { params: { appends: [] }, query: { appends: ['user'] } },
    { params: { appends: ['project'] }, query: { appends: ['project', 'user'] } },
    { params: { appends: ['project'] }, query: { appends: 'project,user' } },
    { params: {}, query: { appends: ['createdBy'] } },
    { params: {}, query: { appends: { user: 1 } } },
    { params: {}, query: { appends: 123 } },
  ]) {
    await assert.rejects(
      guard({
        state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
        request: { query: badCase.query },
        action: { resourceName: 'latticeCustomProjectTasks', actionName: 'list', params: { ...badCase.params } },
      }, async () => {}),
      { status: 403, code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
    );
  }

  // 3. ctx.query fallback also catches stripped appends on list and export
  await assert.rejects(
    guard({
      state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
      query: { appends: ['user'] },
      action: { resourceName: 'latticeCustomProjectTasks', actionName: 'list', params: {} },
    }, async () => {}),
    { status: 403, code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
  );
  await assert.rejects(
    guard({
      state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
      query: { appends: 'project' },
      action: { resourceName: 'latticeCustomProjectTasks', actionName: 'export', params: {} },
    }, async () => {}),
    { status: 403, code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
  );

  // 4. Koa querystring style 'appends[]' / 'appends[0]' and raw URL searchParams fallback
  for (const koaOk of [
    { request: { query: { 'appends[]': 'project' } }, params: { appends: ['project'] } },
    { request: { query: { 'appends[]': ['project', 'department'] } }, params: { appends: ['project', 'department'] } },
    { request: { url: '/api/latticeCustomProjectTasks:list?appends[]=project&appends[1]=department' }, params: {} },
  ]) {
    await guard({
      state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
      ...koaOk,
      action: { resourceName: 'latticeCustomProjectTasks', actionName: 'list', params: koaOk.params },
    }, async () => {});
  }

  for (const koaBad of [
    { request: { query: { 'appends[]': 'user' } }, params: {} },
    { request: { query: { 'appends[0]': 'user' } }, params: {} },
    { request: { query: { 'appends[]': ['project', 'user'] } }, params: { appends: ['project'] } },
    { request: { url: '/api/latticeCustomProjectTasks:list?appends[]=user&pageSize=3' }, params: {} },
    { originalUrl: '/api/latticeCustomProjectTasks:list?appends[0]=createdBy', params: {} },
  ]) {
    await assert.rejects(
      guard({
        state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
        ...koaBad,
        action: { resourceName: 'latticeCustomProjectTasks', actionName: 'list', params: koaBad.params },
      }, async () => {}),
      { status: 403, code: 'NATIVE_RELATION_EXPANSION_UNSUPPORTED' },
    );
  }
});

test('Option 1B: DB-verified RecordSelect snapshot unwrapping allows exact DB snapshots and rejects spoofed/unknown fields', async () => {
  const employee = { id: 7, userId: 22, organizationId: 'cuulong-aqua', departmentId: 3, active: true };
  const deptRow = {
    id: 8,
    code: 'ops',
    name: 'Operations',
    active: true,
    organizationId: 'cuulong-aqua',
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    updatedAt: new Date('2026-12-02T10:00:00.000Z'),
  };
  const assigneeRow = {
    id: 19,
    code: 'EMP-19',
    name: 'Nguyễn Văn B',
    active: true,
    organizationId: 'cuulong-aqua',
    departmentId: 17,
  };
  const projectMinimalRow = {
    id: 12,
    organizationId: 'cuulong-aqua',
  };
  const projectFullRow = {
    id: 14,
    organizationId: 'cuulong-aqua',
    projectName: 'Real Project',
  };
  const customCollections = {
    latticeCustomProjects: {
      fields: new Map([
        ['id', { name: 'id', type: 'bigInt' }],
        ['organizationId', { name: 'organizationId', type: 'string' }],
        ['projectName', { name: 'projectName', type: 'string' }],
      ]),
    },
    latticeCustomProjectTasks: {
      fields: new Map([
        ['id', { name: 'id', type: 'bigInt' }],
        ['organizationId', { name: 'organizationId', type: 'string' }],
        ['taskTitle', { name: 'taskTitle', type: 'string' }],
        ['project', { name: 'project', type: 'belongsTo', target: 'latticeCustomProjects', foreignKey: 'projectId' }],
        ['department', { name: 'department', type: 'belongsTo', target: 'latticeDepartments', foreignKey: 'departmentId' }],
        ['assignee', { name: 'assignee', type: 'belongsTo', target: 'latticeEmployees', foreignKey: 'assigneeId' }],
      ]),
    },
  };
  const customDb = {
    getCollection: (name) => customCollections[name] || null,
    getRepository: (name) => {
      if (name === 'latticeDepartments') {
        return {
          findOne: async ({ filter }) => (Number(filter.id) === 8 && filter.organizationId === 'cuulong-aqua' ? deptRow : null),
        };
      }
      if (name === 'latticeEmployees') {
        return {
          find: db([employee]).getRepository('latticeEmployees').find,
          findOne: async ({ filter }) => (Number(filter.id) === 19 && filter.organizationId === 'cuulong-aqua' ? assigneeRow : null),
        };
      }
      if (name === 'latticeCustomProjects') {
        return {
          findOne: async ({ filter }) => {
            if (filter.organizationId !== 'cuulong-aqua') return null;
            if (Number(filter.id) === 12) return projectMinimalRow;
            if (Number(filter.id) === 14) return projectFullRow;
            return null;
          },
        };
      }
      return null;
    },
  };
  const guard = api.createNativeScopeMiddleware(customDb, {
    departments: { name: 'latticeDepartments', fields: [{ name: 'organizationId', type: 'string' }, { name: 'active', type: 'boolean' }] },
    employees: { name: 'latticeEmployees', fields: [{ name: 'organizationId', type: 'string' }, { name: 'active', type: 'boolean' }] },
  });

  // 1. Exact DB-matching NocoBase RecordSelect snapshot unwraps cleanly on create & update
  const okCtx = {
    state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
    action: {
      resourceName: 'latticeCustomProjectTasks',
      actionName: 'create',
      params: {
        whitelist: ['taskTitle'],
        values: {
          taskTitle: 'Snapshot OK',
          department: {
            id: 8,
            code: 'ops',
            name: 'Operations',
            active: true,
            organizationId: 'cuulong-aqua',
            createdAt: '2026-12-01T10:00:00.000Z',
            updatedAt: '2026-12-02T10:00:00.000Z',
          },
          assignee: {
            id: 19,
            code: 'EMP-19',
            name: 'Nguyễn Văn B',
            active: true,
            organizationId: 'cuulong-aqua',
            department: { id: 17, name: 'Ops' },
          },
        },
      },
    },
  };
  await guard(okCtx, async () => {});
  assert.equal(okCtx.action.params.values.departmentId, 8);
  assert.equal(okCtx.action.params.values.assigneeId, 19);
  assert.equal(Object.hasOwn(okCtx.action.params.values, 'department'), false);
  assert.equal(Object.hasOwn(okCtx.action.params.values, 'assignee'), false);
  assert.ok(okCtx.action.params.whitelist.includes('departmentId'));
  assert.ok(okCtx.action.params.whitelist.includes('assigneeId'));

  // 2. Spoofed / mismatched fields in snapshot reject 403 NATIVE_PROTECTED_FIELD
  for (const badValues of [
    { taskTitle: 'SpoofedName', project: { id: 14, projectName: 'Injected' } },
    { taskTitle: 'UnknownField', project: { id: 12, projectName: 'Hack' } },
    { taskTitle: 'SpoofedDept', assignee: { id: 19, department: { id: 999, name: 'Wrong' } } },
    { taskTitle: 'SpoofedDate', department: { id: 8, createdAt: '2026-12-01T11:00:00.000Z' } },
    { taskTitle: 'SpoofedOrg', department: { id: 8, organizationId: 'cuulong-agro' } },
    { taskTitle: 'NoId', department: { name: 'Hack' } },
  ]) {
    await assert.rejects(
      guard({
        state: { currentUser: { id: 22 }, currentRole: 'ldx_pmo_lead', currentRoles: ['ldx_pmo_lead'] },
        action: {
          resourceName: 'latticeCustomProjectTasks',
          actionName: 'create',
          params: { values: badValues },
        },
      }, async () => {}),
      { status: 403, code: 'NATIVE_PROTECTED_FIELD' },
    );
  }
});
