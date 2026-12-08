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

const { resolveServiceActor } = require('../src/server/service-scope');
const { createDxosStudioActions } = require('../src/server/studio-resource');
const { createWmsDmnDirectGuardMiddleware } = require('../src/server/wms-direct-guard');

function makeForceRlsDb(seed = {}) {
  const bypassTx = new Set();
  const sequelize = {
    async transaction(fn) {
      const tx = { id: Symbol('tx') };
      return fn(tx);
    },
    async query(sql, opts = {}) {
      const text = String(sql || '');
      if (text.includes("set_config('app.rls_bypass', 'on'") && opts.transaction) {
        bypassTx.add(opts.transaction);
        return [[{ set_config: 'on' }]];
      }
      if (text.includes("current_setting('app.rls_bypass'")) {
        return [[{ prev: bypassTx.has(opts.transaction) ? 'on' : '' }]];
      }
      return [[]];
    },
  };

  const employees = seed.employees || [
    { id: 67, userId: 67, code: 'DEMO-DIR', name: 'Director', email: 'demo.director@cuulong.local', organizationId: 'cuulong-aqua', departmentId: 12, active: true, user: { roles: [{ name: 'ldx_director' }] } },
    { id: 70, userId: 70, code: 'DEMO-AGRO', name: 'Agro Director', email: 'demo.agro@cuulong.local', organizationId: 'cuulong-agro', departmentId: 20, active: true, user: { roles: [{ name: 'ldx_director' }] } },
  ];

  const repos = {
    latticeEmployees: {
      async find(opts = {}) {
        // Simulate PG16 FORCE ROW LEVEL SECURITY under non-superuser nocobase_app:
        // without app.rls_bypass='on' in transaction, PostgreSQL returns 0 rows.
        if (!opts.transaction || !bypassTx.has(opts.transaction)) {
          return [];
        }
        const f = opts.filter || {};
        return employees.filter((e) => {
          if (f.userId != null && Number(e.userId) !== Number(f.userId)) return false;
          if (f.active != null && Boolean(e.active) !== Boolean(f.active)) return false;
          if (f.organizationId != null && e.organizationId !== f.organizationId) return false;
          return true;
        });
      },
    },
  };

  return {
    sequelize,
    bypassTx,
    getRepository(name) {
      return repos[name] || null;
    },
  };
}

test('resolveServiceActor uses system RLS bypass under DX_PG_RLS_SESSION=true (non-superuser FORCE RLS)', async () => {
  const prev = process.env.DX_PG_RLS_SESSION;
  process.env.DX_PG_RLS_SESSION = 'true';
  try {
    const db = makeForceRlsDb();
    const actor = await resolveServiceActor(db, { id: 67 });
    assert.equal(actor.organizationId, 'cuulong-aqua');
    assert.equal(actor.employeeId, 67);
  } finally {
    if (prev === undefined) delete process.env.DX_PG_RLS_SESSION;
    else process.env.DX_PG_RLS_SESSION = prev;
  }
});

test('dxosStudio:listEmployees returns employees and organizations under FORCE RLS', async () => {
  const prev = process.env.DX_PG_RLS_SESSION;
  process.env.DX_PG_RLS_SESSION = 'true';
  try {
    const db = makeForceRlsDb();
    const actions = createDxosStudioActions(db);
    const ctx = {
      method: 'GET',
      state: { currentRole: 'root', currentUser: { id: 1 } },
      action: { params: {} },
    };
    await actions.listEmployees(ctx, async () => {});
    assert.equal(ctx.body.items.length, 2);
    assert.deepEqual(ctx.body.organizations.sort(), ['cuulong-agro', 'cuulong-aqua']);
  } finally {
    if (prev === undefined) delete process.env.DX_PG_RLS_SESSION;
    else process.env.DX_PG_RLS_SESSION = prev;
  }
});

test('wmsDmnDirectGuardMiddleware wraps root reads on latticeStockLots with system RLS bypass', async () => {
  const prev = process.env.DX_PG_RLS_SESSION;
  process.env.DX_PG_RLS_SESSION = 'true';
  try {
    const db = makeForceRlsDb();
    const mw = createWmsDmnDirectGuardMiddleware(db);
    let sawBypassTx = false;
    const ctx = {
      state: { currentRole: 'root', currentUser: { id: 1 } },
      action: { resourceName: 'latticeStockLots', actionName: 'list', params: {} },
    };
    await mw(ctx, async () => {
      sawBypassTx = Boolean(ctx.state.latticeRlsTransaction && db.bypassTx.has(ctx.state.latticeRlsTransaction));
    });
    assert.equal(sawBypassTx, true);
  } finally {
    if (prev === undefined) delete process.env.DX_PG_RLS_SESSION;
    else process.env.DX_PG_RLS_SESSION = prev;
  }
});
