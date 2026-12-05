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
const Module = require('node:module');
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..');

function makeLifecycleDb({ enforceTenantRlsOnProfiles = false } = {}) {
  const stores = {
    latticeOrganizations: [],
    latticeEmployees: [],
    latticeAiProfiles: [],
    latticeAiAuditLogs: [],
    latticeAiQuotaPolicies: [],
    latticeAiQuotaUsage: [],
    latticeUiSnapshots: [],
    latticeAssets: [],
    latticeContextOutbox: [],
    latticeIncidentCases: [],
    latticeAgentProposals: [],
    latticeAutomationRules: [],
    workflows: [],
    aiEmployees: [],
    rolesAiEmployees: [],
    aiMcpClients: [],
    llmServices: [],
    roles: [
      { name: 'root', allowConfigure: true, snippets: ['*'] },
      { name: 'admin', allowConfigure: true, snippets: ['pm', 'pm.*'] },
      { name: 'ldx_admin', allowConfigure: true, snippets: ['pm'] },
      { name: 'ldx_director', allowConfigure: false, snippets: [] },
      { name: 'ldx_manager', allowConfigure: false, snippets: [] },
      { name: 'ldx_operator', allowConfigure: false, snippets: [] },
      { name: 'ldx_employee', allowConfigure: false, snippets: [] },
      { name: 'ldx_driver', allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [],
    dataSourcesRolesResources: [],
  };

  let seq = 100;
  let activeRlsBypass = false;
  let activeRlsOrg = null;

  const matchesFilter = (row, filter = {}) => Object.entries(filter || {}).every(([k, cond]) => {
    if (k === '$and' && Array.isArray(cond)) return cond.every((sub) => matchesFilter(row, sub));
    if (k === '$or' && Array.isArray(cond)) return cond.some((sub) => matchesFilter(row, sub));
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      if ('$in' in cond) return cond.$in.includes(row[k]);
      if ('$ne' in cond) return row[k] !== cond.$ne;
    }
    return String(row[k]) === String(cond);
  });

  const wrap = (arr, row) => ({
    ...row,
    get: (k) => row[k],
    set: (k, v) => { row[k] = v; },
    toJSON: () => ({ ...row }),
    async update(patch = {}) {
      Object.assign(row, patch);
      return wrap(arr, row);
    },
    async destroy() {
      const idx = arr.indexOf(row);
      if (idx >= 0) arr.splice(idx, 1);
    },
  });

  const db = {
    stores,
    rlsContext: { get activeBypass() { return activeRlsBypass; }, get activeOrg() { return activeRlsOrg; } },
    hasCollection: (name) => Boolean(stores[name]),
    sequelize: {
      getDialect: () => 'postgres',
      transaction: async (fn) => fn({ id: 'tx-mock' }),
      async query(sql) {
        const s = String(sql);
        if (/SET LOCAL app\.rls_bypass = 'on'/i.test(s)) activeRlsBypass = true;
        if (/SET LOCAL app\.rls_bypass = 'off'/i.test(s)) activeRlsBypass = false;
        const orgMatch = s.match(/app\.current_org = '([^']*)'/i);
        if (orgMatch) activeRlsOrg = orgMatch[1];
        return [[], 0];
      },
    },
    getRepository(name) {
      const arr = stores[name];
      if (!arr) return null;
      return {
        async find({ filter = {}, sort, limit = 500, offset = 0 } = {}) {
          let rows = arr.filter((r) => matchesFilter(r, filter));
          if (enforceTenantRlsOnProfiles && name === 'latticeAiProfiles' && !activeRlsBypass && activeRlsOrg) {
            rows = rows.filter((r) => r.organizationId === activeRlsOrg);
          }
          if (Array.isArray(sort) && sort.includes('-id')) {
            rows = [...rows].sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
          } else if (Array.isArray(sort) && sort.includes('username')) {
            rows = [...rows].sort((a, b) => String(a.username || '').localeCompare(String(b.username || '')));
          }
          return rows.slice(offset, offset + limit).map((r) => wrap(arr, r));
        },
        async findOne({ filter = {}, filterByTk } = {}) {
          let rows = arr;
          if (enforceTenantRlsOnProfiles && name === 'latticeAiProfiles' && !activeRlsBypass && activeRlsOrg) {
            rows = rows.filter((r) => r.organizationId === activeRlsOrg);
          }
          const hit = filterByTk != null
            ? rows.find((r) => String(r.id) === String(filterByTk) || String(r.username) === String(filterByTk) || String(r.name) === String(filterByTk))
            : rows.find((r) => matchesFilter(r, filter));
          return hit ? wrap(arr, hit) : null;
        },
        async count({ filter = {} } = {}) {
          return arr.filter((r) => matchesFilter(r, filter)).length;
        },
        async create({ values = {} } = {}) {
          const row = { id: ++seq, createdAt: new Date().toISOString(), ...values };
          arr.push(row);
          return wrap(arr, row);
        },
        async update({ filter = {}, filterByTk, values = {} } = {}) {
          const targets = filterByTk != null
            ? arr.filter((r) => String(r.id) === String(filterByTk))
            : arr.filter((r) => matchesFilter(r, filter));
          for (const t of targets) Object.assign(t, values);
          return [targets.length];
        },
        async destroy({ filter = {} } = {}) {
          let removed = 0;
          for (let i = arr.length - 1; i >= 0; i -= 1) {
            if (matchesFilter(arr[i], filter)) {
              arr.splice(i, 1);
              removed += 1;
            }
          }
          return removed;
        },
      };
    },
  };

  return db;
}

// =========================================================================
// 1. Org Scoping & root Default Org
// =========================================================================
test('M3-01: resolveDefaultOrganizationId prefers native-ui-lab, avoids demo-organization-01, and avoids 400 ORG_REQUIRED', async () => {
  const { resolveDefaultOrganizationId, resolveFirstActiveOrganizationId } = require(path.join(PLUGIN_ROOT, 'src/server/ai-schemas.js'));
  const db = makeLifecycleDb();

  // Demo org listed first, followed by native-ui-lab and acme-corp
  db.stores.latticeOrganizations.push(
    { id: 1, organizationId: 'demo-organization-01', active: true, status: 'active' },
    { id: 2, organizationId: 'acme-corp', active: true, status: 'active' },
    { id: 3, organizationId: 'native-ui-lab', active: true, status: 'active' },
  );

  assert.equal(await resolveFirstActiveOrganizationId(db), 'native-ui-lab');
  assert.equal(await resolveDefaultOrganizationId(db, { env: {} }), 'native-ui-lab');

  // Remove native-ui-lab -> prefers active non-demo 'acme-corp' over 'demo-organization-01'
  db.stores.latticeOrganizations.pop();
  assert.equal(await resolveFirstActiveOrganizationId(db), 'acme-corp');
  assert.equal(await resolveDefaultOrganizationId(db, { env: {} }), 'acme-corp');

  // Root user with active latticeEmployees row resolves employee org first
  db.stores.latticeEmployees.push({ id: 1, userId: 77, organizationId: 'medcold-prod', active: true });
  assert.equal(
    await resolveDefaultOrganizationId(db, {
      ctx: { state: { currentUser: { id: 77, username: 'root' } } },
      env: {},
    }),
    'medcold-prod',
  );
});

test('M3-02: portalAgents and listProfiles bypass tenant RLS hiding default/NULL starters while isolating foreign tenant profiles', async () => {
  const { createDxosAiActions } = require(path.join(PLUGIN_ROOT, 'src/server/ai-resource.js'));
  const db = makeLifecycleDb({ enforceTenantRlsOnProfiles: true });

  db.stores.latticeOrganizations.push(
    { id: 1, organizationId: 'org-a', active: true, status: 'active' },
    { id: 2, organizationId: 'org-b', active: true, status: 'active' },
  );
  db.stores.rolesUsers.push(
    { userId: 1, roleName: 'ldx_admin' },
    { userId: 2, roleName: 'ldx_employee' },
  );
  db.stores.latticeEmployees.push(
    { id: 10, userId: 1, organizationId: 'org-a', active: true },
    { id: 20, userId: 2, organizationId: 'org-a', active: true },
  );

  // Seed: global 'default' starter, NULL-org starter, org-a custom bot, org-b foreign bot, and built-in bot
  db.stores.latticeAiProfiles.push(
    { id: 1, username: 'dxos-architect', nickname: 'Architect', organizationId: 'default', enabled: true, isAdminBuilder: true, allowedRoles: ['root', 'admin', 'ldx_admin'], portalBindings: ['*'] },
    { id: 2, username: 'dxos-coordinator', nickname: 'Coordinator', organizationId: 'default', enabled: true, isAdminBuilder: false, allowedRoles: ['root', 'admin', 'ldx_admin', 'ldx_employee'], portalBindings: ['*'] },
    { id: 3, username: 'global-null-helper', nickname: 'Global Null', organizationId: null, enabled: true, isAdminBuilder: false, allowedRoles: ['root', 'admin', 'ldx_admin', 'ldx_employee'], portalBindings: ['services'] },
    { id: 4, username: 'org-a-bot', nickname: 'Org A Bot', organizationId: 'org-a', enabled: true, isAdminBuilder: false, allowedRoles: ['root', 'admin', 'ldx_admin', 'ldx_employee'], portalBindings: ['services'] },
    { id: 5, username: 'org-b-secret-bot', nickname: 'Org B Bot', organizationId: 'org-b', enabled: true, isAdminBuilder: false, allowedRoles: ['root', 'admin', 'ldx_admin', 'ldx_employee'], portalBindings: ['services'] },
    { id: 6, username: 'atlas', nickname: 'Atlas', organizationId: 'default', enabled: true, builtIn: true, allowedRoles: ['ldx_employee'], portalBindings: ['*'] },
  );

  const actions = createDxosAiActions(db, { env: {} });

  // 1. portalAgents for org-a ldx_employee: MUST see 'default' (dxos-coordinator), NULL (global-null-helper), and org-a-bot, NEVER org-b-secret-bot or atlas
  const empCtx = {
    state: { currentUser: { id: 2, username: 'emp-a' }, currentRoles: ['ldx_employee'] },
    action: { params: { portalSlug: 'services' } },
  };
  await actions.portalAgents(empCtx, async () => {});
  const empUsernames = empCtx.body.employees.map((e) => e.username).sort();
  assert.deepEqual(empUsernames, ['dxos-coordinator', 'global-null-helper', 'org-a-bot']);

  // 2. portalAgents for org-a ldx_admin: sees dxos-architect + org-a-bot + global-null-helper, NEVER org-b-secret-bot
  const admPortalCtx = {
    state: { currentUser: { id: 1, username: 'adm-a' }, currentRoles: ['ldx_admin'] },
    action: { params: { portalSlug: 'services' } },
  };
  await actions.portalAgents(admPortalCtx, async () => {});
  const admUsernames = admPortalCtx.body.employees.map((e) => e.username);
  assert.equal(admUsernames.includes('dxos-architect'), true);
  assert.equal(admUsernames.includes('org-a-bot'), true);
  assert.equal(admUsernames.includes('global-null-helper'), true);
  assert.equal(admUsernames.includes('org-b-secret-bot'), false);
  assert.equal(admUsernames.includes('atlas'), false);

  // 3. listProfiles for org-a ldx_admin: sees default + null + org-a, NEVER org-b or built-in bots
  const listCtx = {
    state: { currentUser: { id: 1, username: 'adm-a' }, currentRoles: ['ldx_admin'] },
    action: { params: {} },
  };
  await actions.listProfiles(listCtx, async () => {});
  const listed = listCtx.body.profiles.map((p) => p.username).sort();
  assert.deepEqual(listed, ['dxos-architect', 'dxos-coordinator', 'global-null-helper', 'org-a-bot']);
});

test('M3-03: ai-resource populates latticeAiAuditLogs.aiEmployee reliably across admin and memory actions', async () => {
  const { createDxosAiActions } = require(path.join(PLUGIN_ROOT, 'src/server/ai-resource.js'));
  const db = makeLifecycleDb();
  db.stores.latticeOrganizations.push({ id: 1, organizationId: 'native-ui-lab', active: true, status: 'active' });
  db.stores.rolesUsers.push({ userId: 1, roleName: 'root' });
  const actions = createDxosAiActions(db, { env: {} });

  await actions.bootstrapDefaults({
    method: 'POST',
    state: { currentUser: { id: 1, username: 'root' }, currentRoles: ['root'] },
    action: { params: {} },
  }, async () => {});
  await actions.saveQuotaPolicy({
    method: 'POST',
    state: { currentUser: { id: 1, username: 'root' }, currentRoles: ['root'], dxosAiUsername: 'dxos-architect' },
    request: { body: { organizationId: 'native-ui-lab', orgDailyCalls: 1000, userDailyCalls: 100, orgDailyTokens: 100000, orgDailyUsd: 10 } },
    action: { params: {} },
  }, async () => {});

  const bsLog = db.stores.latticeAiAuditLogs.find((l) => l.toolName === 'dxosAi:bootstrapDefaults');
  const qLog = db.stores.latticeAiAuditLogs.find((l) => l.toolName === 'dxosAi:saveQuotaPolicy');
  assert.equal(bsLog?.aiEmployee, 'dxos-architect');
  assert.equal(qLog?.aiEmployee, 'dxos-architect');
});

// =========================================================================
// 2. allowedRoles, dxos_get_playbook, 8 Built-in Bots, enabled Sync, Tab 2 LLM
// =========================================================================
test('M3-04: allowedRoles includes ldx_admin, dxos_get_playbook allowed, canonical connectors URL, and DeepSeek alignment', async () => {
  const {
    STARTER_AI_BLUEPRINTS,
    aiProfiles,
    validateAiProfilePayload,
    resolveStarterDefaultLlm,
  } = require(path.join(PLUGIN_ROOT, 'src/server/ai-schemas.js'));
  const { DEFAULT_ADMIN_ROLES, enforceProfileRoleLock } = require(path.join(PLUGIN_ROOT, 'src/server/ai-sync.js'));
  const { ensureDefaultAiWorkforce } = require(path.join(PLUGIN_ROOT, 'src/server/ai-profile-service.js'));

  assert.deepEqual(DEFAULT_ADMIN_ROLES, ['root', 'admin', 'ldx_admin']);

  const architect = STARTER_AI_BLUEPRINTS.find((b) => b.username === 'dxos-architect');
  const coordinator = STARTER_AI_BLUEPRINTS.find((b) => b.username === 'dxos-coordinator');
  assert.deepEqual(architect.allowedRoles, ['root', 'admin', 'ldx_admin']);
  assert.equal(architect.toolPermissions.dxos_get_playbook, 'ALLOW');
  assert.equal(coordinator.toolPermissions.dxos_get_playbook, 'ALLOW');
  assert.match(architect.systemPrompt, /\/admin\/settings\/workflow\/connectors/);
  assert.doesNotMatch(architect.systemPrompt, /\/admin\/settings\/dxos-studio\?tab=connected-apps/);

  const allowedRolesField = aiProfiles.fields.find((f) => f.name === 'allowedRoles');
  assert.ok(allowedRolesField.defaultValue.includes('root'));
  assert.ok(allowedRolesField.defaultValue.includes('admin'));
  assert.ok(allowedRolesField.defaultValue.includes('ldx_admin'));

  const validatedBuilder = validateAiProfilePayload({
    username: 'custom-builder',
    nickname: 'Custom Builder',
    toolPermissions: { dxos_compose_page_blocks: 'ALLOW' },
  }, { adminToolNames: ['dxos_compose_page_blocks'] });
  assert.deepEqual(validatedBuilder.allowedRoles, ['root', 'admin', 'ldx_admin']);

  const validatedDefault = validateAiProfilePayload({
    username: 'custom-helper',
    nickname: 'Custom Helper',
  }, { adminToolNames: ['dxos_compose_page_blocks'] });
  assert.deepEqual(validatedDefault.allowedRoles, ['root', 'admin', 'ldx_admin', 'ldx_employee', 'ldx_manager']);

  const locked = enforceProfileRoleLock({ username: 'x', isAdminBuilder: true, allowedRoles: ['ldx_employee'] }, []);
  assert.deepEqual(locked.allowedRoles, ['root', 'admin', 'ldx_admin']);

  assert.deepEqual(resolveStarterDefaultLlm({ DEEPSEEK_API_KEY: 'sk-test-placeholder' }), {
    llmService: 'quick-deepseek',
    modelName: 'deepseek-flash',
  });

  // When quick-deepseek is configured in DB (e.g. Quick-Connect), ensureDefaultAiWorkforce binds starter blueprints to quick-deepseek:deepseek-flash
  const db = makeLifecycleDb();
  db.stores.latticeOrganizations.push({ id: 1, organizationId: 'native-ui-lab', active: true, status: 'active' });
  db.stores.llmServices.push({
    id: 1,
    name: 'quick-deepseek',
    provider: 'deepseek',
    enabled: true,
    options: { baseURL: 'https://api.deepseek.com/v1', apiKey: 'sk-placeholder' },
    enabledModels: { mode: 'custom', models: [{ label: 'deepseek-flash', value: 'deepseek-flash' }] },
  });
  await ensureDefaultAiWorkforce(db, { env: {}, forceUpdate: false });
  const seededArch = db.stores.latticeAiProfiles.find((p) => p.username === 'dxos-architect');
  assert.equal(seededArch.llmService, 'quick-deepseek');
  assert.equal(seededArch.modelName, 'deepseek-flash');
});

test('M3-05: syncProfileToNocobaseAi syncs enabled & rolesAiEmployees bidirectionally and emits scopes: ["aiEmployees"]', async () => {
  const { syncProfileToNocobaseAi, syncAiEmployeeEnabledToProfile } = require(path.join(PLUGIN_ROOT, 'src/server/ai-sync.js'));
  const { subscribeSurfaceEvents } = require(path.join(PLUGIN_ROOT, 'src/server/surface-events.js'));
  const db = makeLifecycleDb();

  const receivedEvents = [];
  const unsub = subscribeSurfaceEvents('*', (ev) => receivedEvents.push(ev), { organizationId: 'native-ui-lab' });
  try {
    db.stores.latticeAiProfiles.push({
      id: 1,
      username: 'dept-bot',
      nickname: 'Dept Bot',
      organizationId: 'native-ui-lab',
      enabled: false,
      allowedRoles: ['root', 'admin', 'ldx_admin', 'ldx_manager'],
    });

    const res = await syncProfileToNocobaseAi(db, {
      username: 'dept-bot',
      nickname: 'Dept Bot',
      organizationId: 'native-ui-lab',
      enabled: false,
      allowedRoles: ['root', 'admin', 'ldx_admin', 'ldx_manager'],
    });
    assert.equal(res.synced, true);
    assert.equal(res.nativeEnabled, false);
    assert.equal(db.stores.aiEmployees[0].enabled, false);
    assert.deepEqual(
      db.stores.rolesAiEmployees.filter((r) => r.aiEmployee === 'dept-bot').map((r) => r.roleName).sort(),
      ['admin', 'ldx_admin', 'ldx_manager', 'root'],
    );
    assert.ok(receivedEvents.some((ev) => Array.isArray(ev.scopes) && ev.scopes.includes('aiEmployees') && ev.username === 'dept-bot'));

    // Reverse sync: aiEmployees.enabled -> latticeAiProfiles.enabled
    db.stores.aiEmployees[0].enabled = true;
    const rev = await syncAiEmployeeEnabledToProfile(db, db.stores.aiEmployees[0]);
    assert.equal(rev.synced, true);
    assert.equal(rev.changed, true);
    assert.equal(db.stores.latticeAiProfiles[0].enabled, true);
  } finally {
    unsub();
  }
});

test('M3-06: 8 built-in English bots suppressed on afterStart/install/afterEnable and filtered from aiemployees:list + listbyuser', async () => {
  const { BUILTIN_NOCOBASE_AI_USERNAMES } = require(path.join(PLUGIN_ROOT, 'src/server/ai-profile-service.js'));
  const db = makeLifecycleDb();
  db.stores.latticeOrganizations.push({ id: 1, organizationId: 'native-ui-lab', active: true, status: 'active' });
  for (const uname of BUILTIN_NOCOBASE_AI_USERNAMES) {
    db.stores.aiEmployees.push({ id: db.stores.aiEmployees.length + 1, username: uname, nickname: uname, builtIn: true, enabled: true });
  }
  db.stores.rolesUsers.push({ userId: 2, roleName: 'ldx_employee' });

  const hooks = new Map();
  const rmMiddlewares = [];
  let registeredSkillsApp = null;
  const origLoad = Module._load;
  class MockPlugin { constructor(app) { this.app = app; this.db = app?.db; } }
  Module._load = function mocked(request, parent, isMain) {
    if (request === '@nocobase/server') return { Plugin: MockPlugin, Gateway: null };
    if (request === './skills' || request.endsWith(`${path.sep}skills`)) {
      return { registerDxosDomainSkills: (app) => { registeredSkillsApp = app; } };
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    db.on = (evt, fn) => hooks.set(evt, fn);
    const appEvents = new Map();
    const mockApp = {
      db,
      use: () => {},
      on: (evt, fn) => {
        if (!appEvents.has(evt)) appEvents.set(evt, []);
        appEvents.get(evt).push(fn);
      },
      resourceManager: {
        define: () => {},
        use: (fn, opts) => rmMiddlewares.push({ fn, opts }),
      },
      acl: { registerSnippet: () => {}, allow: () => {} },
    };
    const ServerPlugin = require(path.join(PLUGIN_ROOT, 'src/server/index.js'));
    const plugin = new ServerPlugin(mockApp);
    await plugin.load();
    try {
      assert.equal(registeredSkillsApp, mockApp, 'DxosAiPlugin.load() must safely call registerDxosDomainSkills(this.app)');

      // NocoBase 2.2.50 emits app 'afterStart' event instead of calling plugin.afterStart()
      const afterStartHandlers = appEvents.get('afterStart') || [];
      assert.equal(afterStartHandlers.length, 1, 'load() must register exactly one app afterStart listener');
      // Calling load() again on same plugin instance must not duplicate listener
      await plugin.load();
      assert.equal((appEvents.get('afterStart') || []).length, 1, 'load() must guard against duplicate afterStart listeners');

      for (const fn of afterStartHandlers) {
        await fn();
      }
      for (const uname of BUILTIN_NOCOBASE_AI_USERNAMES) {
        const row = db.stores.aiEmployees.find((e) => e.username === uname);
        assert.equal(row.enabled, false, `app afterStart listener must set ${uname}.enabled = false`);
      }

      // Direct plugin.afterStart() wrapper also works for callers/tests
      db.stores.aiEmployees[0].enabled = true;
      await plugin.afterStart();
      assert.equal(db.stores.aiEmployees[0].enabled, false);

      // Re-enable one built-in bot -> install() & bootstrapDefaults() also disable it
      db.stores.aiEmployees[0].enabled = true;
      await plugin.install();
      assert.equal(db.stores.aiEmployees[0].enabled, false);

      db.stores.aiEmployees[1].enabled = true;
      const { createDxosAiActions } = require(path.join(PLUGIN_ROOT, 'src/server/ai-resource.js'));
      const actions = createDxosAiActions(db, { env: {} });
      const bootCtx = {
        state: { currentUser: { id: 1, username: 'root' }, currentRoles: ['root'] },
        request: { body: {} },
      };
      await actions.bootstrapDefaults(bootCtx);
      assert.equal(db.stores.aiEmployees[1].enabled, false, 'bootstrapDefaults must keep 8 built-in bots disabled');

      // Filter middleware removes all 8 builtIn bots on BOTH list and listbyuser, even with includeStarterPersonas=true
      const filterEntry = rmMiddlewares.find((m) => m.opts?.tag === 'dxosAiEmployeesDefaultFilter');
      assert.ok(filterEntry);
      const sampleRows = [
        ...BUILTIN_NOCOBASE_AI_USERNAMES.map((u) => ({ username: u, builtIn: true })),
        { username: 'dxos-ops', builtIn: false },
        { username: 'custom-bot', builtIn: false },
      ];
      for (const actionName of ['list', 'listbyuser']) {
        const ctx = {
          state: { currentUser: { id: 2 }, currentRoles: ['ldx_employee'] },
          query: { includeStarterPersonas: 'true' },
          action: { resourceName: 'aiEmployees', actionName, params: { includeStarterPersonas: 'true' } },
          body: { rows: [...sampleRows], count: sampleRows.length },
        };
        await filterEntry.fn(ctx, async () => {});
        assert.deepEqual(
          ctx.body.rows.map((r) => r.username),
          ['dxos-ops', 'custom-bot'],
          `aiEmployees:${actionName} must never expose builtIn bots even when includeStarterPersonas=true`,
        );
        assert.equal(ctx.body.count, 2);
      }
    } finally {
      await plugin.unload();
    }
  } finally {
    Module._load = origLoad;
  }
});

test('M3-07: ai-studio-page defaults Tab 2 to quick-deepseek:deepseek-flash, filters built-in bots, keeps single build CTA, and keeps Tab 1 Refresh enabled', async () => {
  const {
    createDxosAiStudioPage,
    createEmptyProfileDraft,
    parseModelSelection,
    BUILTIN_BOT_USERNAMES,
  } = require(path.join(PLUGIN_ROOT, 'src/client/ai-studio-page.js'));

  const draft = createEmptyProfileDraft('native-ui-lab');
  assert.equal(draft.llmService, 'quick-deepseek');
  assert.equal(draft.modelName, 'deepseek-flash');
  assert.deepEqual(draft.allowedRoles, ['root', 'admin', 'ldx_admin', 'ldx_employee', 'ldx_manager']);
  assert.deepEqual(parseModelSelection(''), { llmService: 'quick-deepseek', modelName: 'deepseek-flash' });

  const stateSlots = [];
  let sIdx = 0;
  const React = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (init) => {
      const i = sIdx++;
      if (!(i in stateSlots)) stateSlots[i] = typeof init === 'function' ? init() : init;
      return [stateSlots[i], (v) => { stateSlots[i] = typeof v === 'function' ? v(stateSlots[i]) : v; }];
    },
    useRef: (init) => ({ current: init }),
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
  };
  const Page = createDxosAiStudioPage({
    useAPIClient: () => ({
      request: async (req) => {
        if (req.url === 'dxosAi:planBuiltApp') {
          return { data: { data: { appKey: 'clinic-suite', plan: { appName: 'Clinic' }, diff: {} } } };
        }
        return { data: { data: {} } };
      },
    }),
  }, React, {}, {});
  const findAll = (n, pred, acc = []) => {
    if (!n || typeof n !== 'object') return acc;
    if (pred(n)) acc.push(n);
    for (const k of (Array.isArray(n.children) ? n.children.flat(Infinity) : [])) findAll(k, pred, acc);
    return acc;
  };

  // Initial render (Tab 1 topology, loading=true): "Làm mới" must NOT be disabled!
  let tree = Page();
  const refreshBtn = findAll(tree, (n) => n.props?.['data-testid'] === 'dxos-studio-refresh-btn')[0];
  assert.ok(refreshBtn, 'Expected dxos-studio-refresh-btn');
  assert.equal(refreshBtn.props.disabled, false, 'Tab 1 Làm mới must not be disabled initially');

  // Built-in bots filtered out in Tab 2 Workforce
  sIdx = 0;
  stateSlots[0] = 'workforce';
  stateSlots[5] = [
    ...BUILTIN_BOT_USERNAMES.map((u) => ({ username: u, nickname: u, builtIn: true })),
    { username: 'custom-medcold-ai', nickname: 'MedCold AI', builtIn: false },
  ];
  tree = Page();
  const dumpWorkforce = JSON.stringify(tree);
  assert.equal(dumpWorkforce.includes('custom-medcold-ai'), true);
  assert.equal(dumpWorkforce.includes('@atlas'), false);
  assert.equal(dumpWorkforce.includes('@nathan'), false);

  // Tab 4 Built Apps with quickStartPlan renders ONLY ONE "Dựng ứng dụng ngay" CTA
  sIdx = 0;
  stateSlots[0] = 'built-apps';
  tree = Page();
  const buildButtonsBefore = findAll(tree, (n) => n.type === 'button' && JSON.stringify(n.children).includes('Dựng ứng dụng ngay'));
  assert.equal(buildButtonsBefore.length, 0);

  const presetClinic = findAll(tree, (n) => n.props?.['data-testid'] === 'dxos-quickstart-preset-clinic')[0];
  presetClinic.props.onClick();
  sIdx = 0;
  tree = Page();
  const planBtn = findAll(tree, (n) => n.props?.['data-testid'] === 'dxos-quickstart-plan-btn')[0];
  await planBtn.props.onClick();
  sIdx = 0;
  tree = Page();
  const buildButtonsAfter = findAll(tree, (n) => n.type === 'button' && JSON.stringify(n.children).includes('Dựng ứng dụng ngay'));
  assert.equal(buildButtonsAfter.length, 1, 'Duplicate "Dựng ứng dụng ngay" button must be removed');
  assert.equal(buildButtonsAfter[0].props['data-testid'], 'dxos-quickstart-build-btn');
});

// =========================================================================
// 3. RBAC, MCP & IT/OT Fixes
// =========================================================================
test('M3-08: checkLlmHealth rejects verifyCompletion=true with 403 for non-admin roles', async () => {
  const { createDxosAiActions } = require(path.join(PLUGIN_ROOT, 'src/server/ai-resource.js'));
  const db = makeLifecycleDb();
  db.stores.rolesUsers.push({ userId: 2, roleName: 'ldx_director' }, { userId: 1, roleName: 'root' });
  db.stores.latticeEmployees.push({ id: 10, userId: 2, organizationId: 'org-a', active: true });
  db.stores.llmServices.push({
    id: 1,
    name: 'quick-deepseek',
    provider: 'deepseek',
    enabled: true,
    options: { baseURL: 'https://api.deepseek.com/v1', apiKey: 'sk-test-placeholder' },
  });

  const actions = createDxosAiActions(db, {
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({}) }),
  });

  // Non-admin with verifyCompletion=true (via query or params) -> 403
  await assert.rejects(
    () => actions.checkLlmHealth({
      method: 'GET',
      state: { currentUser: { id: 2, username: 'director' }, currentRoles: ['ldx_director'] },
      query: { verifyCompletion: 'true' },
      action: { params: {} },
    }, async () => {}),
    (err) => err.status === 403 && err.code === 'DXOS_ADMIN_REQUIRED',
  );

  // Non-admin without verifyCompletion -> 200 without baseURL
  const nonAdminCtx = {
    method: 'GET',
    state: { currentUser: { id: 2, username: 'director' }, currentRoles: ['ldx_director'] },
    action: { params: {} },
  };
  await actions.checkLlmHealth(nonAdminCtx, async () => {});
  assert.equal(nonAdminCtx.body.ok, true);
  assert.equal(Object.hasOwn(nonAdminCtx.body, 'baseURL'), false);

  // Admin with verifyCompletion=true -> 200 with completionChecked: true
  const adminCtx = {
    method: 'GET',
    state: { currentUser: { id: 1, username: 'root' }, currentRoles: ['root'] },
    action: { params: { verifyCompletion: '1' } },
  };
  await actions.checkLlmHealth(adminCtx, async () => {});
  assert.equal(adminCtx.body.ok, true);
  assert.equal(adminCtx.body.completionChecked, true);
});

test('M3-09: mcp-gateway gates alarms/active behind latticeIncidentCases:view and populates audit aiEmployee', async () => {
  const { createMcpGatewayMiddleware } = require(path.join(PLUGIN_ROOT, 'src/server/mcp-gateway.js'));
  const { createDxosTools } = require(path.join(PLUGIN_ROOT, 'src/server/ai-tools-core.js'));
  const db = makeLifecycleDb();
  db.stores.latticeEmployees.push(
    { id: 11, userId: 2, organizationId: 'org-a', active: true },
    { id: 12, userId: 3, organizationId: 'org-a', active: true },
  );
  db.stores.dataSourcesRolesResources.push(
    { roleName: 'ldx_manager', name: 'latticeIncidentCases', dataSourceKey: 'main', actions: [{ name: 'view' }] },
  );

  const mw = createMcpGatewayMiddleware({
    db,
    tools: createDxosTools(),
    itOtTools: [],
    authResolver: async (token) => {
      if (token === 'mgr') return { currentUser: { id: 2, username: 'mgr' }, currentRoles: ['ldx_manager'] };
      if (token === 'op') return { currentUser: { id: 3, username: 'op' }, currentRoles: ['ldx_operator'] };
      return null;
    },
  });

  const callRpc = async (token, method, params = {}) => {
    const ctx = {
      path: '/api/dxos-mcp',
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      request: { body: { jsonrpc: '2.0', id: 1, method, params }, headers: { authorization: `Bearer ${token}` } },
      state: {},
      db,
      set() {},
    };
    await mw(ctx, async () => {});
    return ctx.body;
  };

  const mgrRes = await callRpc('mgr', 'resources/list');
  assert.equal(mgrRes.result.resources.some((r) => r.uri === 'dxos://org/org-a/alarms/active'), true);

  const opRes = await callRpc('op', 'resources/list');
  assert.equal(opRes.result.resources.some((r) => r.uri === 'dxos://org/org-a/alarms/active'), false);

  // Denied admin tool call populates latticeAiAuditLogs.aiEmployee
  await callRpc('op', 'tools/call', { name: 'dxos_compose_page_blocks', arguments: {} });
  const deniedAudit = db.stores.latticeAiAuditLogs.find((l) => l.toolName === 'dxos_compose_page_blocks');
  assert.equal(deniedAudit?.aiEmployee, 'dxos-coordinator');
});

test('M3-10: mcp-itot-tools enforces latticeAssets:view, matches assetCode fallback, counts latticeAutomationRules, and documents schema', async () => {
  const { createItOtMcpTools } = require(path.join(PLUGIN_ROOT, 'src/server/mcp-itot-tools.js'));
  const db = makeLifecycleDb();
  db.stores.latticeEmployees.push(
    { id: 1, userId: 10, organizationId: 'org-a', active: true },
    { id: 2, userId: 11, organizationId: 'org-a', active: true },
  );
  db.stores.dataSourcesRolesResources.push(
    { roleName: 'ldx_warehouse', name: 'latticeAssets', dataSourceKey: 'main', actions: [{ name: 'view' }] },
  );
  db.stores.latticeAssets.push(
    { id: 12, code: 'CHILLER-01', name: 'Kho lạnh Cần Thơ', organizationId: 'org-a', entityId: 'urn:ngsi-ld:Asset:org-a:native:12' },
    { id: 13, code: 'TRUCK-02', name: 'Xe tải lạnh', organizationId: 'org-a', entityId: 'urn:ngsi-ld:Asset:org-a:native:13' },
  );
  db.stores.latticeAutomationRules.push(
    { id: 1, organizationId: 'org-a', ruleKey: 'r1', active: true },
    { id: 2, organizationId: 'org-a', ruleKey: 'r2', active: true },
    { id: 3, organizationId: 'org-a', ruleKey: 'r3', active: false },
  );
  db.stores.workflows.push({ id: 1, current: true, enabled: true });

  const mockFetch = async (url) => ({
    ok: true,
    status: 200,
    json: async () => (String(url).includes('entities')
      ? [
          { id: 'urn:ngsi-ld:Asset:org-a:native:12', type: 'Asset', temperature: { value: 4.5 } },
          { id: 'urn:ngsi-ld:Asset:org-a:native:13', type: 'Asset', temperature: { value: 6.0 } },
        ]
      : { ok: true }),
  });

  const tools = createItOtMcpTools(db, { ORION_LD_URL: 'http://127.0.0.1:1026', N8N_URL: 'http://127.0.0.1:5678' }, mockFetch);
  const byName = new Map(tools.map((t) => [t.definition.name, t]));

  // All schema properties must have non-empty descriptions
  for (const tool of tools) {
    const props = tool.jsonSchema?.properties || {};
    for (const [propName, propDef] of Object.entries(props)) {
      assert.ok(typeof propDef.description === 'string' && propDef.description.trim().length > 5, `${tool.definition.name}.${propName} missing description`);
    }
  }

  // Role without latticeAssets:view -> 403
  await assert.rejects(
    () => byName.get('get_live_ngsi_telemetry').invoke({ state: { currentUser: { id: 11, username: 'drv' }, currentRoles: ['ldx_driver'] }, db }, {}),
    (err) => err.status === 403 && err.code === 'RBAC_READ_DENIED',
  );

  // Authorized role filtering by assetCode='CHILLER-01' matches native:12 via latticeAssets.code!
  const tel = await byName.get('get_live_ngsi_telemetry').invoke(
    { state: { currentUser: { id: 10, username: 'wh' }, currentRoles: ['ldx_warehouse'] }, db },
    { assetCode: 'CHILLER-01' },
  );
  assert.equal(tel.degraded, false);
  assert.equal(tel.liveEntities.length, 1);
  assert.equal(tel.liveEntities[0].id, 'urn:ngsi-ld:Asset:org-a:native:12');
  assert.deepEqual(tel.cachedAssets.map((a) => a.code), ['CHILLER-01']);

  // get_stack_connector_health counts active latticeAutomationRules (2), not workflows (1)
  const health = await byName.get('get_stack_connector_health').invoke(
    { state: { currentUser: { id: 1, username: 'root' }, currentRoles: ['root'] }, db },
    {},
  );
  assert.equal(health.connectors.database.workflowCount, 2);
  assert.equal(health.connectors.database.automationRulesCount, 2);
});
