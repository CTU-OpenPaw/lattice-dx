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

const { createDxosTools } = require('../src/server/ai-tools-core');
const { CONFIGURE_PLATFORM_ACTIONS } = require('../src/server/ai-configure-platform');
const { STARTER_AI_BLUEPRINTS } = require('../src/server/ai-schemas');
const { parseVietnameseNaturalIntent } = require('../src/server/ai-nl-router');

function makeMemRepo(initialRows = []) {
  let seq = initialRows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;
  const rows = initialRows.map((r) => ({ ...r }));
  const matchesFilter = (row, filter = {}) => {
    for (const [k, cond] of Object.entries(filter || {})) {
      if (k === '$or' && Array.isArray(cond)) {
        if (!cond.some((sub) => matchesFilter(row, sub))) return false;
        continue;
      }
      if (k === '$and' && Array.isArray(cond)) {
        if (!cond.every((sub) => matchesFilter(row, sub))) return false;
        continue;
      }
      const val = row[k];
      if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
        if (Array.isArray(cond.$in) && !cond.$in.includes(val)) return false;
        if (cond.$ne !== undefined && val === cond.$ne) return false;
      } else if (val !== cond) {
        return false;
      }
    }
    return true;
  };
  const wrap = (row) => ({
    ...row,
    get(k) { return this[k]; },
    async update(patch) {
      Object.assign(row, patch);
      Object.assign(this, patch);
      return this;
    },
  });
  return {
    rows,
    async find({ filter = {}, limit = 200 } = {}) {
      return rows.filter((r) => matchesFilter(r, filter)).slice(0, limit).map(wrap);
    },
    async findOne({ filter = {}, filterByTk } = {}) {
      if (filterByTk != null) {
        const hit = rows.find((r) => Number(r.id) === Number(filterByTk));
        return hit ? wrap(hit) : null;
      }
      const hit = rows.find((r) => matchesFilter(r, filter));
      return hit ? wrap(hit) : null;
    },
    async create({ values = {} } = {}) {
      const next = { id: values.id ?? seq++, ...values };
      rows.push(next);
      return wrap(next);
    },
    async update({ filterByTk, filter = {}, values = {} } = {}) {
      let count = 0;
      for (const r of rows) {
        const hit = filterByTk != null ? Number(r.id) === Number(filterByTk) : matchesFilter(r, filter);
        if (hit) {
          Object.assign(r, values);
          count++;
        }
      }
      return [count];
    },
    async destroy({ filter = {} } = {}) {
      let removed = 0;
      for (let i = rows.length - 1; i >= 0; i--) {
        if (matchesFilter(rows[i], filter)) {
          rows.splice(i, 1);
          removed++;
        }
      }
      return removed;
    },
  };
}

function makeFakeDb(collections = {}) {
  const repos = {};
  for (const [name, seed] of Object.entries(collections)) {
    repos[name] = Array.isArray(seed) ? makeMemRepo(seed) : seed;
  }
  return {
    repos,
    sequelize: {
      async transaction(fn) {
        return fn({});
      },
    },
    getRepository(name) {
      return repos[name] || null;
    },
  };
}

function makeActorCtx(db, {
  userId = 1,
  username = 'root-admin',
  roles = ['root'],
  headers = {},
} = {}) {
  const normalizedHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) {
    normalizedHeaders[k.toLowerCase()] = v;
  }
  return {
    app: {
      db,
      resourceManager: {
        isDefined: () => false,
        getResource: () => null,
      },
    },
    db,
    state: {
      currentUser: { id: userId, username },
      currentRoles: roles,
      currentRole: roles[0],
      dxosAuditChannel: 'ai-tool',
    },
    headers: normalizedHeaders,
    request: { headers: normalizedHeaders },
    get(name) {
      return normalizedHeaders[String(name || '').toLowerCase()];
    },
  };
}

function makeSeededDb() {
  return makeFakeDb({
    users: [
      { id: 1, username: 'root-admin', nickname: 'Super Admin', email: 'root@dx.local', password: 'HASHED_ROOT_PASSWORD', roles: [{ name: 'root' }] },
      { id: 2, username: 'platform-admin', nickname: 'Platform Admin', email: 'admin@dx.local', password: 'HASHED_ADMIN_PASSWORD', roles: [{ name: 'admin' }] },
      { id: 3, username: 'org-admin', nickname: 'Org Admin', email: 'orgadmin@dx.local', password: 'HASHED_ORG_ADMIN_PASSWORD', roles: [{ name: 'ldx_admin' }] },
      { id: 4, username: 'staff-1', nickname: 'Staff 1', email: 'staff1@dx.local', password: 'HASHED_STAFF_PASSWORD', roles: [{ name: 'ldx_employee' }] },
    ],
    roles: [
      { name: 'root', allowAll: true, allowConfigure: true, snippets: ['*'] },
      { name: 'admin', allowAll: true, allowConfigure: true, snippets: ['pm'] },
      { name: 'ldx_sysadmin', allowAll: true, allowConfigure: true, snippets: ['*'] },
      { name: 'ldx_custom_super', allowAll: true, allowConfigure: true, snippets: ['*'] },
      { name: 'ldx_admin', allowAll: false, allowConfigure: true, snippets: ['pm'] },
      { name: 'ldx_manager', allowAll: false, allowConfigure: false, snippets: [] },
      { name: 'ldx_employee', allowAll: false, allowConfigure: false, snippets: [] },
    ],
    rolesUsers: [
      { id: 1, userId: 1, roleName: 'root' },
      { id: 2, userId: 2, roleName: 'admin' },
      { id: 3, userId: 3, roleName: 'ldx_admin' },
      { id: 4, userId: 4, roleName: 'ldx_employee' },
    ],
    latticeEmployees: [
      { id: 1, userId: 1, code: 'EMP-0001', name: 'Super Admin', organizationId: 'native-ui-lab', departmentId: 10, active: true },
      { id: 2, userId: 2, code: 'EMP-0002', name: 'Platform Admin', organizationId: 'native-ui-lab', departmentId: 10, active: true },
      { id: 3, userId: 3, code: 'EMP-0003', name: 'Org Admin', organizationId: 'native-ui-lab', departmentId: 10, active: true },
      { id: 4, userId: 4, code: 'EMP-0004', name: 'Staff 1', organizationId: 'native-ui-lab', departmentId: 10, active: true },
    ],
    latticeDepartments: [
      { id: 10, title: 'Vận hành', organizationId: 'native-ui-lab' },
      { id: 11, title: 'Kho lạnh', organizationId: 'native-ui-lab' },
      { id: 20, title: 'Kho khác', organizationId: 'other-org' },
    ],
    latticeAiAuditLogs: [],
    latticeAiQuotaPolicies: [],
    latticeAiQuotaUsage: [],
  });
}

test('SA-1: user_create is registered and Super Admin (root) can create user with explicit password + employee record without leaking secrets', async () => {
  assert.ok(CONFIGURE_PLATFORM_ACTIONS.includes('user_create'));
  const db = makeSeededDb();
  const platTool = createDxosTools().find((t) => t.definition.name === 'dxos_configure_platform');
  assert.ok(platTool);
  assert.ok(platTool.jsonSchema.properties.fullName.description);
  assert.ok(platTool.jsonSchema.properties.password.description);
  assert.ok(platTool.jsonSchema.properties.createEmployee.description);

  const rootCtx = makeActorCtx(db, { userId: 1, username: 'root-admin', roles: ['root'], headers: { 'X-Role': 'root' } });
  const explicitPwd = 'SuperSecret#2026';

  const res = await platTool.invoke(rootCtx, {
    action: 'user_create',
    username: 'minh.khoa',
    fullName: 'Nguyễn Minh Khoa',
    email: 'minh.khoa@dx.local',
    phone: '0909123456',
    position: 'Điều phối viên Kho lạnh',
    departmentId: 11,
    roles: ['ldx_manager'],
    password: explicitPwd,
  });

  assert.equal(res.action, 'user_create');
  assert.equal(res.applied, true);
  assert.equal(res.passwordMode, 'explicit');
  assert.equal(res.temporaryPassword, undefined);
  assert.equal(res.user.password, undefined);
  assert.equal(res.user.username, 'minh.khoa');
  assert.equal(res.user.nickname, 'Nguyễn Minh Khoa');
  assert.equal(res.user.email, 'minh.khoa@dx.local');
  assert.deepEqual(res.roles, ['ldx_manager']);
  assert.ok(res.employee);
  assert.equal(res.employee.departmentId, 11);
  assert.equal(res.employee.organizationId, 'native-ui-lab');
  assert.equal(res.employee.position, 'Điều phối viên Kho lạnh');

  const createdDbUser = db.repos.users.rows.find((u) => u.username === 'minh.khoa');
  assert.ok(createdDbUser);
  assert.equal(createdDbUser.password, explicitPwd);
  assert.ok(db.repos.rolesUsers.rows.some((r) => r.userId === createdDbUser.id && r.roleName === 'ldx_manager'));
  assert.ok(db.repos.latticeEmployees.rows.some((e) => e.userId === createdDbUser.id && e.departmentId === 11));

  // Verify audit logs never contain the cleartext explicit password
  const serializedLogs = JSON.stringify(db.repos.latticeAiAuditLogs.rows);
  assert.equal(serializedLogs.includes(explicitPwd), false);
});

test('SA-2: user_create auto-generates 16-char strong temporaryPassword once, redacts it from audit logs, and honors createEmployee=false', async () => {
  const db = makeSeededDb();
  const platTool = createDxosTools().find((t) => t.definition.name === 'dxos_configure_platform');
  const rootCtx = makeActorCtx(db, { userId: 1, username: 'root-admin', roles: ['root'] });

  const empCountBefore = db.repos.latticeEmployees.rows.length;
  const res = await platTool.invoke(rootCtx, {
    action: 'user_create',
    username: 'lan.tran',
    fullName: 'Trần Ngọc Lan',
    email: 'lan.tran@dx.local',
    createEmployee: false,
  });

  assert.equal(res.applied, true);
  assert.equal(res.passwordMode, 'generated');
  assert.equal(typeof res.temporaryPassword, 'string');
  assert.equal(res.temporaryPassword.length, 16);
  assert.match(res.temporaryPassword, /[A-Z]/);
  assert.match(res.temporaryPassword, /[a-z]/);
  assert.match(res.temporaryPassword, /[0-9]/);
  assert.match(res.temporaryPassword, /[!@#$%^&*\-_+=]/);
  assert.deepEqual(res.roles, ['ldx_employee']);
  assert.equal(res.employee, null);
  assert.equal(db.repos.latticeEmployees.rows.length, empCountBefore);

  // Verify neither emitPlatformAuditLog nor createAuditedTool stores temporaryPassword in cleartext
  const serializedLogs = JSON.stringify(db.repos.latticeAiAuditLogs.rows);
  assert.equal(serializedLogs.includes(res.temporaryPassword), false);
});

test('SA-3: user_create supports dryRun preview without mutating DB or leaking password', async () => {
  const db = makeSeededDb();
  const platTool = createDxosTools().find((t) => t.definition.name === 'dxos_configure_platform');
  const rootCtx = makeActorCtx(db, { userId: 1, username: 'root-admin', roles: ['root'] });

  const usersBefore = db.repos.users.rows.length;
  const rolesUsersBefore = db.repos.rolesUsers.rows.length;
  const empsBefore = db.repos.latticeEmployees.rows.length;

  const previewPwd = 'PreviewSecret!99';
  const res = await platTool.invoke(rootCtx, {
    action: 'user_create',
    username: 'dry.user',
    fullName: 'Dry Run User',
    email: 'dry.user@dx.local',
    password: previewPwd,
    dryRun: true,
  });

  assert.equal(res.dryRun, true);
  assert.equal(res.applied, false);
  assert.equal(res.preview.username, 'dry.user');
  assert.equal(res.temporaryPassword, undefined);
  assert.equal(JSON.stringify(res).includes(previewPwd), false);
  assert.equal(db.repos.users.rows.length, usersBefore);
  assert.equal(db.repos.rolesUsers.rows.length, rolesUsersBefore);
  assert.equal(db.repos.latticeEmployees.rows.length, empsBefore);
});

test('SA-4: ONLY Super Admin (root) can invoke user_create — admin, ldx_admin, employee, spoofed X-Role, and downgraded X-Role are refused', async () => {
  const db = makeSeededDb();
  const platTool = createDxosTools().find((t) => t.definition.name === 'dxos_configure_platform');

  // Regular 'admin' (non-root) must be rejected
  const adminCtx = makeActorCtx(db, { userId: 2, username: 'platform-admin', roles: ['admin'] });
  await assert.rejects(
    () => platTool.invoke(adminCtx, { action: 'user_create', username: 'u.by.admin' }),
    (err) => err.code === 'SUPER_ADMIN_REQUIRED' && err.status === 403,
  );

  // 'ldx_admin' must be rejected
  const ldxAdminCtx = makeActorCtx(db, { userId: 3, username: 'org-admin', roles: ['ldx_admin'] });
  await assert.rejects(
    () => platTool.invoke(ldxAdminCtx, { action: 'user_create', username: 'u.by.ldxadmin' }),
    (err) => err.code === 'SUPER_ADMIN_REQUIRED' && err.status === 403,
  );

  // Regular employee must be rejected (adminOnly gate or SUPER_ADMIN_REQUIRED)
  const staffCtx = makeActorCtx(db, { userId: 4, username: 'staff-1', roles: ['ldx_employee'] });
  await assert.rejects(
    () => platTool.invoke(staffCtx, { action: 'user_create', username: 'u.by.staff' }),
    (err) => err.status === 403,
  );

  // Spoofed X-Role: root header by an ldx_admin user must be rejected via DB verification
  const spoofCtx = makeActorCtx(db, {
    userId: 3,
    username: 'org-admin',
    roles: ['ldx_admin', 'root'],
    headers: { 'X-Role': 'root' },
  });
  await assert.rejects(
    () => platTool.invoke(spoofCtx, { action: 'user_create', username: 'u.by.spoof' }),
    (err) => err.code === 'SUPER_ADMIN_REQUIRED' && err.status === 403,
  );

  // Real root user with active X-Role downgraded to ldx_admin must be rejected
  const downgradedRootCtx = makeActorCtx(db, {
    userId: 1,
    username: 'root-admin',
    roles: ['root'],
    headers: { 'X-Role': 'ldx_admin' },
  });
  await assert.rejects(
    () => platTool.invoke(downgradedRootCtx, { action: 'user_create', username: 'u.by.downgraded' }),
    (err) => err.code === 'SUPER_ADMIN_REQUIRED' && err.status === 403,
  );
});

test('SA-5: Even Super Admin cannot assign root, admin, ldx_sysadmin, or allowAll roles via user_create', async () => {
  const db = makeSeededDb();
  const platTool = createDxosTools().find((t) => t.definition.name === 'dxos_configure_platform');
  const rootCtx = makeActorCtx(db, { userId: 1, username: 'root-admin', roles: ['root'] });

  for (const blockedRole of ['root', 'admin', 'ldx_sysadmin', 'ldx_custom_super']) {
    await assert.rejects(
      () => platTool.invoke(rootCtx, { action: 'user_create', username: `bad.${blockedRole}`, roles: [blockedRole] }),
      (err) => err.code === 'PRIVILEGE_ESCALATION_FORBIDDEN' && err.status === 403,
    );
  }
});

test('SA-6: user_create enforces validation and conflict guards', async () => {
  const db = makeSeededDb();
  const platTool = createDxosTools().find((t) => t.definition.name === 'dxos_configure_platform');
  const rootCtx = makeActorCtx(db, { userId: 1, username: 'root-admin', roles: ['root'] });

  await assert.rejects(
    () => platTool.invoke(rootCtx, { action: 'user_create', username: 'staff-1' }),
    (err) => err.code === 'USER_ALREADY_EXISTS' && err.status === 409,
  );
  await assert.rejects(
    () => platTool.invoke(rootCtx, { action: 'user_create', username: 'new.user.1', email: 'staff1@dx.local' }),
    (err) => err.code === 'EMAIL_ALREADY_EXISTS' && err.status === 409,
  );
  await assert.rejects(
    () => platTool.invoke(rootCtx, { action: 'user_create', username: 'new.user.2', roles: ['nonexistent_role'] }),
    (err) => err.code === 'ROLE_NOT_FOUND' && err.status === 404,
  );
  await assert.rejects(
    () => platTool.invoke(rootCtx, { action: 'user_create', username: 'new.user.3', departmentId: 9999 }),
    (err) => err.code === 'DEPARTMENT_NOT_FOUND' && err.status === 404,
  );
  await assert.rejects(
    () => platTool.invoke(rootCtx, { action: 'user_create', username: 'new.user.4', departmentId: 20 }),
    (err) => err.code === 'DXOS_ORG_MISMATCH' && err.status === 403,
  );
  await assert.rejects(
    () => platTool.invoke(rootCtx, { action: 'user_create', username: 'root' }),
    (err) => err.code === 'USER_USERNAME_RESERVED' && err.status === 400,
  );
  await assert.rejects(
    () => platTool.invoke(rootCtx, { action: 'user_create', username: 'new.user.5', password: '123' }),
    (err) => err.code === 'USER_PASSWORD_INVALID' && err.status === 400,
  );
});

test('SA-7: NL router and dxos-architect systemPrompt route Super Admin user_create and refuse non-root or root-role requests', () => {
  const utt = 'Tạo tài khoản nhân viên kho username minh.khoa email minh.khoa@dx.local họ tên Nguyễn Minh Khoa vai trò ldx_manager';

  const ok = parseVietnameseNaturalIntent(utt, { isAdmin: true, isRoot: true });
  assert.equal(ok.refused, false);
  assert.equal(ok.intent, 'USER_CREATE');
  assert.equal(ok.toolName, 'dxos_configure_platform');
  assert.equal(ok.args.action, 'user_create');
  assert.equal(ok.args.username, 'minh.khoa');
  assert.equal(ok.args.email, 'minh.khoa@dx.local');
  assert.deepEqual(ok.args.roles, ['ldx_manager']);

  const nonRootAdmin = parseVietnameseNaturalIntent(utt, { isAdmin: true, isRoot: false });
  assert.equal(nonRootAdmin.refused, true);
  assert.equal(nonRootAdmin.intent, 'REFUSE_FORBIDDEN');

  const nonAdmin = parseVietnameseNaturalIntent(utt, { isAdmin: false, isRoot: false });
  assert.equal(nonAdmin.refused, true);
  assert.equal(nonAdmin.intent, 'REFUSE_FORBIDDEN');

  const rootRoleAttempt = parseVietnameseNaturalIntent('Tạo tài khoản vai trò root cho user hacked1', { isAdmin: true, isRoot: true });
  assert.equal(rootRoleAttempt.refused, true);
  assert.equal(rootRoleAttempt.intent, 'REFUSE_FORBIDDEN');

  const architect = STARTER_AI_BLUEPRINTS.find((b) => b.username === 'dxos-architect');
  assert.ok(architect);
  assert.ok(architect.systemPrompt.includes('user_create'));
  assert.ok(architect.systemPrompt.includes('Super Admin'));
});
