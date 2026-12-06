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

function withMockedNocobase(fn) {
  const origLoad = Module._load;
  class MockMigration { constructor(context = {}) { this.context = context; } }
  class MockPlugin { constructor(app, options = {}) { this.app = app; this.db = app?.db; this.options = options; } }
  Module._load = function mockedLoad(request, parent, isMain) {
    if (request === '@nocobase/server') return { Migration: MockMigration, Plugin: MockPlugin };
    if (request === '@nocobase/database') return { defineCollection: (def) => def };
    return origLoad.call(this, request, parent, isMain);
  };
  return Promise.resolve().then(() => fn()).finally(() => { Module._load = origLoad; });
}

function makeVaultDb() {
  const seqs = { connectors: 0 };
  const connectors = [];
  const match = (row, filter = {}) => Object.entries(filter || {}).every(([k, cond]) => row[k] === cond);
  const wrap = (row) => (row ? {
    ...row,
    toJSON: () => ({ ...row }),
    get: (k) => row[k],
    update: async (patch) => { Object.assign(row, patch); return wrap(row); },
  } : null);
  const repo = {
    find: async ({ filter } = {}) => connectors.filter((r) => match(r, filter)).map(wrap),
    findOne: async ({ filter } = {}) => wrap(connectors.find((r) => match(r, filter)) || null),
    create: async ({ values }) => {
      const row = { id: ++seqs.connectors, ...values };
      connectors.push(row);
      return wrap(row);
    },
    update: async ({ filterByTk, filter, values } = {}) => {
      const targets = connectors.filter((r) => (filterByTk != null ? Number(r.id) === Number(filterByTk) : true) && (!filter || match(r, filter)));
      for (const t of targets) Object.assign(t, values);
      return targets.map(wrap);
    },
  };
  return {
    db: {
      sequelize: { getDialect: () => 'postgres', transaction: async (cb) => cb({ LOCK: { UPDATE: 'UPDATE' } }) },
      getRepository: (name) => (name === 'latticeConnectors' ? repo : null),
    },
    connectors,
  };
}

test('connector-vault oauthStart validates and preserves defaultTo across oauthCallback and ensureFreshOAuthToken refresh', async () => {
  await withMockedNocobase(async () => {
    const vault = require('../src/server/connector-vault');
    const { db } = makeVaultDb();
    const env = { DX_VAULT_MASTER_KEY: 'test-vault-default-to-master-key-01' };

    // Rejects invalid / CRLF defaultTo
    await assert.rejects(
      () => vault.oauthStart(db, {
        organizationId: 'org-a',
        connectorKey: 'cuulong-gmail-oauth2',
        appType: 'gmail_oauth2',
        clientId: 'cid-1',
        redirectUri: 'https://erp.example.com/admin/settings/workflow/connectors',
        defaultTo: 'bad\r\nBcc:evil@x.com',
      }, { env }),
      (err) => err?.code === 'VAULT_DEFAULT_TO_INVALID' && err?.status === 400,
    );

    await assert.rejects(
      () => vault.oauthStart(db, {
        organizationId: 'org-a',
        connectorKey: 'cuulong-gmail-oauth2',
        appType: 'gmail_oauth2',
        clientId: 'cid-1',
        redirectUri: 'https://erp.example.com/admin/settings/workflow/connectors',
        defaultTo: 'not-an-email',
      }, { env }),
      (err) => err?.code === 'VAULT_DEFAULT_TO_INVALID' && err?.status === 400,
    );

    // 1. oauthStart stores defaultTo in encryptedSecretsJson
    const started = await vault.oauthStart(db, {
      organizationId: 'org-a',
      connectorKey: 'cuulong-gmail-oauth2',
      appType: 'gmail_oauth2',
      clientId: 'cid-gmail',
      clientSecret: 'csec-gmail',
      redirectUri: 'https://erp.example.com/admin/settings/workflow/connectors',
      defaultTo: 'demo@gmail.com',
    }, { env, nowMs: 1_000_000 });

    assert.equal(started.ok, true);
    let resolved = await vault.resolveConnectorSecrets(db, 'org-a', 'cuulong-gmail-oauth2', { env });
    assert.equal(resolved.secrets.defaultTo, 'demo@gmail.com');
    assert.equal(resolved.secrets.clientSecret, 'csec-gmail');

    // 2. oauthCallback preserves defaultTo alongside exchanged tokens
    const cbRes = await vault.oauthCallback(db, {
      organizationId: 'org-a',
      connectorKey: 'cuulong-gmail-oauth2',
      code: 'auth-code-123',
      state: started.state,
      redirectUri: 'https://erp.example.com/admin/settings/workflow/connectors',
    }, {
      env,
      nowMs: 1_001_000,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          access_token: 'ya29.access-initial',
          refresh_token: '1//refresh-initial',
          expires_in: 60,
        }),
      }),
    });
    assert.equal(cbRes.connected, true);

    resolved = await vault.resolveConnectorSecrets(db, 'org-a', 'cuulong-gmail-oauth2', { env });
    assert.equal(resolved.secrets.defaultTo, 'demo@gmail.com');
    assert.equal(resolved.secrets.clientSecret, 'csec-gmail');

    // 3. ensureFreshOAuthToken refresh preserves defaultTo
    const fresh = await vault.ensureFreshOAuthToken(db, 'cuulong-gmail-oauth2', {
      organizationId: 'org-a',
      env,
      nowMs: 2_000_000,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          access_token: 'ya29.access-refreshed',
          refresh_token: '1//refresh-rotated',
          expires_in: 3600,
        }),
      }),
    });
    assert.equal(fresh.refreshed, true);
    assert.equal(fresh.accessToken, 'ya29.access-refreshed');

    resolved = await vault.resolveConnectorSecrets(db, 'org-a', 'cuulong-gmail-oauth2', { env });
    assert.equal(resolved.secrets.defaultTo, 'demo@gmail.com');
    assert.equal(resolved.secrets.clientSecret, 'csec-gmail');

    // 4. Subsequent oauthStart without defaultTo preserves existing defaultTo
    const restarted = await vault.oauthStart(db, {
      organizationId: 'org-a',
      connectorKey: 'cuulong-gmail-oauth2',
      appType: 'gmail_oauth2',
      clientId: 'cid-gmail',
      redirectUri: 'https://erp.example.com/admin/settings/workflow/connectors',
    }, { env, nowMs: 2_001_000 });
    assert.equal(restarted.ok, true);

    resolved = await vault.resolveConnectorSecrets(db, 'org-a', 'cuulong-gmail-oauth2', { env });
    assert.equal(resolved.secrets.defaultTo, 'demo@gmail.com');
  });
});
