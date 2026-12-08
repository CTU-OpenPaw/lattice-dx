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

const { createParaScopeMiddleware } = require('../src/server/para-scope');

function makeForceRlsDb() {
  const bypassTx = new Set();
  const sequelize = {
    async transaction(fn) {
      const tx = { id: Symbol('tx') };
      return fn(tx);
    },
    async query(sql, opts = {}) {
      if (String(sql || '').includes("set_config('app.rls_bypass', 'on'") && opts.transaction) {
        bypassTx.add(opts.transaction);
        return [[{ set_config: 'on' }]];
      }
      return [[]];
    },
  };
  return { sequelize, bypassTx };
}

test('paraScopeMiddleware wraps root reads on latticeParaDocuments and latticeParaChunks with system RLS bypass', async () => {
  const prev = process.env.DX_PG_RLS_SESSION;
  process.env.DX_PG_RLS_SESSION = 'true';
  try {
    const db = makeForceRlsDb();
    const mw = createParaScopeMiddleware(db);

    for (const resourceName of ['latticeParaDocuments', 'latticeParaChunks']) {
      let sawBypassTx = false;
      const ctx = {
        state: { currentRole: 'root', currentUser: { id: 1 } },
        action: { resourceName, actionName: 'list', params: {} },
      };
      await mw(ctx, async () => {
        sawBypassTx = Boolean(ctx.state.latticeRlsTransaction && db.bypassTx.has(ctx.state.latticeRlsTransaction));
      });
      assert.equal(sawBypassTx, true, `${resourceName} must run inside system RLS bypass for root`);
    }
  } finally {
    if (prev === undefined) delete process.env.DX_PG_RLS_SESSION;
    else process.env.DX_PG_RLS_SESSION = prev;
  }
});
