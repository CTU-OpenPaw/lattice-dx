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
  class MockMigration {
    constructor(context = {}) { this.context = context; }
  }
  class MockPlugin {
    constructor(app, options = {}) {
      this.app = app;
      this.db = app?.db;
      this.options = options;
    }
  }
  Module._load = function mockedLoad(request, parent, isMain) {
    if (request === '@nocobase/server') {
      return { Migration: MockMigration, Plugin: MockPlugin };
    }
    if (request === '@nocobase/database') {
      return { defineCollection: (def) => def };
    }
    return origLoad.call(this, request, parent, isMain);
  };
  return Promise.resolve()
    .then(() => fn())
    .finally(() => {
      Module._load = origLoad;
    });
}

function makeVaultNotifyDb({ dialect = 'postgres' } = {}) {
  const seqs = { connectors: 0, deliveries: 0, employees: 10, orders: 10 };
  const roles = [
    { name: 'root', allowAll: true, allowConfigure: true, snippets: ['pm', 'pm.*'] },
    { name: 'ldx_admin', allowConfigure: true, snippets: ['pm.*'] },
    { name: 'ldx_employee', allowConfigure: false, snippets: [] },
  ];
  const rolesUsers = [
    { userId: 1, roleName: 'root' },
    { userId: 10, roleName: 'ldx_admin' },
    { userId: 20, roleName: 'ldx_employee' },
  ];
  const employees = [
    { id: 100, userId: 10, organizationId: 'org-a', departmentId: 1, active: true, code: 'ADM-A', name: 'Admin A' },
    { id: 200, userId: 20, organizationId: 'org-a', departmentId: 1, active: true, code: 'EMP-A', name: 'Emp A' },
  ];
  const connectors = [];
  const deliveries = [];

  const match = (row, filter = {}) => Object.entries(filter || {}).every(([k, cond]) => {
    if (k === '$and' && Array.isArray(cond)) return cond.every((sub) => match(row, sub));
    if (k === '$or' && Array.isArray(cond)) return cond.some((sub) => match(row, sub));
    if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
      if (Array.isArray(cond.$in)) return cond.$in.includes(row[k]);
      if (Object.hasOwn(cond, '$eq')) return row[k] === cond.$eq;
      if (Object.hasOwn(cond, '$ne')) return row[k] !== cond.$ne;
    }
    return row[k] === cond;
  });

  const wrap = (row) => (row ? {
    ...row,
    toJSON: () => ({ ...row }),
    get: (k) => row[k],
    update: async (patch) => {
      Object.assign(row, patch, { updatedAt: new Date().toISOString() });
      return wrap(row);
    },
    destroy: async () => 1,
  } : null);

  const makeRepo = (list, counterKey) => ({
    find: async ({ filter, offset = 0, limit = 100 } = {}) => list
      .filter((r) => match(r, filter))
      .slice(offset, offset + limit)
      .map(wrap),
    findOne: async ({ filter, filterByTk } = {}) => {
      if (filterByTk != null && !filter) {
        return wrap(list.find((r) => Number(r.id) === Number(filterByTk)));
      }
      return wrap(list.find((r) => match(r, filter)) || null);
    },
    count: async ({ filter } = {}) => list.filter((r) => match(r, filter)).length,
    create: async ({ values }) => {
      const row = {
        id: ++seqs[counterKey],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        ...values,
      };
      list.push(row);
      return wrap(row);
    },
    update: async ({ filterByTk, filter, values } = {}) => {
      const targets = list.filter((r) => (filterByTk != null ? Number(r.id) === Number(filterByTk) : true) && (!filter || match(r, filter)));
      for (const t of targets) Object.assign(t, values, { updatedAt: new Date().toISOString() });
      return targets.map(wrap);
    },
    destroy: async ({ filter } = {}) => {
      let removed = 0;
      for (let i = list.length - 1; i >= 0; i -= 1) {
        if (!filter || match(list[i], filter)) {
          list.splice(i, 1);
          removed += 1;
        }
      }
      return removed;
    },
  });

  const fakeTx = { id: 'tx-oauth2-test', LOCK: { UPDATE: 'UPDATE' } };
  const db = {
    sequelize: {
      getDialect: () => dialect,
      transaction: async (cb) => cb(fakeTx),
      query: async () => [[]],
    },
    getRepository(name) {
      if (name === 'roles') return makeRepo(roles, 'orders');
      if (name === 'rolesUsers') return makeRepo(rolesUsers, 'orders');
      if (name === 'latticeEmployees') return makeRepo(employees, 'employees');
      if (name === 'latticeConnectors') return makeRepo(connectors, 'connectors');
      if (name === 'latticeNotificationDeliveries') return makeRepo(deliveries, 'deliveries');
      return null;
    },
  };

  return { db, connectors, deliveries };
}

test('VALID_CONNECTOR_TYPES and APP_CONNECTOR_CATALOG include google_drive_oauth2 and zalo_oa_oauth2 with PKCE contracts', async () => {
  await withMockedNocobase(async () => {
    const vault = require('../src/server/connector-vault');

    assert.ok(vault.VALID_CONNECTOR_TYPES.has('google_drive_oauth2'), 'VALID_CONNECTOR_TYPES must include google_drive_oauth2');
    assert.ok(vault.VALID_CONNECTOR_TYPES.has('zalo_oa_oauth2'), 'VALID_CONNECTOR_TYPES must include zalo_oa_oauth2');
    assert.equal(vault.APP_CONNECTOR_CATALOG.length, 12);

    const drive = vault.APP_CONNECTOR_CATALOG.find((item) => item.appType === 'google_drive_oauth2');
    assert.ok(drive, 'APP_CONNECTOR_CATALOG must include google_drive_oauth2');
    assert.equal(drive.category, 'storage');
    assert.equal(drive.connectorType, 'http_api');
    assert.deepEqual(drive.authTypes, ['oauth2']);
    assert.equal(drive.defaultAuthType, 'oauth2');
    assert.equal(drive.defaultBaseUrl, 'https://www.googleapis.com/drive/v3');
    assert.deepEqual(Object.keys(drive).sort(), ['appType', 'authTypes', 'capabilities', 'category', 'connectorType', 'defaultAuthType', 'defaultBaseUrl', 'description', 'name', 'oauth2', 'secretFields']);
    assert.equal(drive.oauth2?.pkce, true);
    assert.equal(drive.oauth2?.authUrl, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(drive.oauth2?.tokenUrl, 'https://oauth2.googleapis.com/token');
    assert.ok(drive.oauth2?.defaultScopes?.includes('https://www.googleapis.com/auth/drive.file'));
    assert.ok(drive.capabilities.includes('uploadFile') && drive.capabilities.includes('listFiles') && drive.capabilities.includes('createFolder'));
    assert.deepEqual(drive.secretFields, ['clientId', 'clientSecret']);

    const zalo = vault.APP_CONNECTOR_CATALOG.find((item) => item.appType === 'zalo_oa_oauth2');
    assert.ok(zalo, 'APP_CONNECTOR_CATALOG must include zalo_oa_oauth2');
    assert.equal(zalo.category, 'messaging');
    assert.equal(zalo.connectorType, 'http_api');
    assert.deepEqual(zalo.authTypes, ['oauth2']);
    assert.equal(zalo.defaultAuthType, 'oauth2');
    assert.equal(zalo.defaultBaseUrl, 'https://openapi.zalo.me/v3.0/oa');
    assert.deepEqual(Object.keys(zalo).sort(), ['appType', 'authTypes', 'capabilities', 'category', 'connectorType', 'defaultAuthType', 'defaultBaseUrl', 'description', 'name', 'oauth2', 'secretFields']);
    assert.equal(zalo.oauth2?.pkce, true);
    assert.equal(zalo.oauth2?.authUrl, 'https://oauth.zaloapp.com/v4/oa/permission');
    assert.equal(zalo.oauth2?.tokenUrl, 'https://oauth.zaloapp.com/v4/oa/access_token');
    assert.ok(zalo.oauth2?.defaultScopes?.includes('oa.message.send'));
    assert.ok(zalo.capabilities.includes('sendMessage'));
    assert.deepEqual(zalo.secretFields, ['clientId', 'clientSecret']);
  });
});

test('ensureFreshOAuthToken deduplicates concurrent refreshes (single-flight) and scrubs tokens on errors', async () => {
  await withMockedNocobase(async () => {
    const vault = require('../src/server/connector-vault');
    assert.equal(typeof vault.ensureFreshOAuthToken, 'function', 'ensureFreshOAuthToken must be exported');

    const { db, connectors } = makeVaultNotifyDb();
    const env = { DX_VAULT_MASTER_KEY: 'test-vault-master-key-oauth2-unit-01' };

    const staleAccess = 'ya29.stale-access-secret-999';
    const currentRefresh = '1//refresh-secret-token-888';
    const clientSecret = 'GOCSPX-client-secret-777';
    const freshAccess = 'ya29.fresh-access-token-111';
    const nextRefresh = '1//rotated-refresh-token-222';

    connectors.push({
      id: 1,
      organizationId: 'org-a',
      connectorKey: 'gdrive-main',
      name: 'Google Drive Main',
      connectorType: 'http_api',
      appType: 'google_drive_oauth2',
      authType: 'oauth2',
      baseUrl: 'https://www.googleapis.com/drive/v3',
      active: true,
      oauthConfigJson: {
        authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenUrl: 'https://oauth2.googleapis.com/token',
        clientId: 'client-id-drive',
        pkce: true,
      },
      encryptedSecretsJson: vault.encryptVaultSecrets({ clientId: 'client-id-drive', clientSecret }, env),
      oauthAccessTokenEnc: vault.encryptSecretText(staleAccess, env),
      oauthRefreshTokenEnc: vault.encryptSecretText(currentRefresh, env),
      oauthTokenExpiresAt: new Date(Date.now() - 60_000).toISOString(),
      oauthScope: 'https://www.googleapis.com/auth/drive.file',
    });

    let tokenHttpCalls = 0;
    const mockFetch = async (url, init) => {
      tokenHttpCalls += 1;
      assert.equal(url, 'https://oauth2.googleapis.com/token');
      assert.equal(init.method, 'POST');
      await new Promise((r) => setTimeout(r, 25));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          access_token: freshAccess,
          refresh_token: nextRefresh,
          expires_in: 3600,
          token_type: 'Bearer',
        }),
      };
    };

    // 8 concurrent callers -> exactly 1 HTTP refresh call
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        vault.ensureFreshOAuthToken(db, 'gdrive-main', {
          organizationId: 'org-a',
          env,
          fetchImpl: mockFetch,
        }),
      ),
    );

    assert.equal(tokenHttpCalls, 1, 'Single-flight lock must collapse N concurrent refreshes into 1 HTTP call');
    for (const res of results) {
      assert.equal(res.accessToken, freshAccess);
      assert.equal(res.refreshed, true);
      assert.equal(res.tokenType, 'Bearer');
      assert.ok(res.expiresAt, 'expiresAt should be returned');
    }

    // Subsequent call uses valid cached token with 0 HTTP calls
    const cachedRes = await vault.ensureFreshOAuthToken(db, 'gdrive-main', {
      organizationId: 'org-a',
      env,
      fetchImpl: async () => {
        throw new Error('Should not invoke fetch when cached token is still fresh');
      },
    });
    assert.equal(cachedRes.accessToken, freshAccess);
    assert.equal(cachedRes.refreshed, false);

    // Error scrubbing test: token endpoint error echoing secrets must never leak raw refreshToken/clientSecret
    connectors.push({
      id: 2,
      organizationId: 'org-a',
      connectorKey: 'zalo-err',
      name: 'Zalo Err',
      connectorType: 'http_api',
      appType: 'zalo_oa_oauth2',
      authType: 'oauth2',
      baseUrl: 'https://openapi.zalo.me/v3.0/oa',
      active: true,
      oauthConfigJson: {
        authUrl: 'https://oauth.zaloapp.com/v4/oa/permission',
        tokenUrl: 'https://oauth.zaloapp.com/v4/oa/access_token',
        clientId: 'zalo-app-123',
        pkce: true,
      },
      encryptedSecretsJson: vault.encryptVaultSecrets({ clientId: 'zalo-app-123', clientSecret }, env),
      oauthAccessTokenEnc: vault.encryptSecretText(staleAccess, env),
      oauthRefreshTokenEnc: vault.encryptSecretText(currentRefresh, env),
      oauthTokenExpiresAt: new Date(Date.now() - 60_000).toISOString(),
    });

    await assert.rejects(
      () => vault.ensureFreshOAuthToken(db, 'zalo-err', {
        organizationId: 'org-a',
        env,
        fetchImpl: async () => {
          throw new Error(`network failure carrying ${currentRefresh} and ${clientSecret} and ${staleAccess}`);
        },
      }),
      (err) => {
        const msg = String(err?.message || '');
        assert.equal(msg.includes(currentRefresh), false, 'Error must scrub refreshToken');
        assert.equal(msg.includes(clientSecret), false, 'Error must scrub clientSecret');
        assert.equal(msg.includes(staleAccess), false, 'Error must scrub accessToken');
        return true;
      },
    );
  });
});

test('registerConnectorVault exposes ensureFreshOAuthToken on the plugin API object', async () => {
  await withMockedNocobase(async () => {
    const vault = require('../src/server/connector-vault');
    const { db } = makeVaultNotifyDb();
    const resources = new Map();
    const app = {
      db,
      resourceManager: {
        define(def) { resources.set(def.name, def); },
      },
      acl: { allow() {} },
    };
    const api = vault.registerConnectorVault(app, { env: { DX_VAULT_MASTER_KEY: 'vault-key-test' } });
    assert.equal(typeof api.ensureFreshOAuthToken, 'function', 'Vault API should expose ensureFreshOAuthToken');
  });
});

test('omnichannel-notify refreshes stale OAuth2 Slack tokens and dispatches zalo_oa_oauth2 with fresh access_token', async () => {
  await withMockedNocobase(async () => {
    const vault = require('../src/server/connector-vault');
    const notify = require('../src/server/omnichannel-notify');
    const { db, connectors } = makeVaultNotifyDb();
    const env = { DX_VAULT_MASTER_KEY: 'test-vault-master-key-notify-oauth2' };

    const staleSlackToken = 'xoxb-stale-slack-token-1111';
    const freshSlackToken = 'xoxb-fresh-slack-token-2222';
    const slackRefresh = 'xoxe-slack-refresh-3333';

    connectors.push({
      id: 10,
      organizationId: 'org-a',
      connectorKey: 'slack-ops',
      name: 'Slack Ops',
      connectorType: 'http_api',
      appType: 'slack',
      authType: 'oauth2',
      baseUrl: 'https://slack.com/api',
      active: true,
      oauthConfigJson: {
        authUrl: 'https://slack.com/oauth/v2/authorize',
        tokenUrl: 'https://slack.com/api/oauth.v2.access',
        clientId: 'slack-client-1',
        pkce: true,
      },
      encryptedSecretsJson: vault.encryptVaultSecrets({
        clientId: 'slack-client-1',
        clientSecret: 'slack-secret-999',
        accessToken: staleSlackToken,
        defaultChannel: 'C01OPS',
      }, env),
      oauthAccessTokenEnc: vault.encryptSecretText(staleSlackToken, env),
      oauthRefreshTokenEnc: vault.encryptSecretText(slackRefresh, env),
      oauthTokenExpiresAt: new Date(Date.now() - 30_000).toISOString(),
    });

    const slackRequests = [];
    const slackRes = await notify.dispatchChannelNotification(db, {
      organizationId: 'org-a',
      channel: 'slack',
      connectorKey: 'slack-ops',
      title: 'Cảnh báo kho lạnh',
      body: 'Buồng A1 vượt ngưỡng -15°C',
    }, {
      env,
      fetchImpl: async (url, init) => {
        slackRequests.push({ url, headers: init?.headers || {}, body: init?.body });
        const parsedUrl = new URL(String(url));
        if (parsedUrl.hostname === 'slack.com' && parsedUrl.pathname.endsWith('/oauth.v2.access')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              access_token: freshSlackToken,
              refresh_token: slackRefresh,
              expires_in: 3600,
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ ok: true, ts: '1700000000.001' }),
          json: async () => ({ ok: true, ts: '1700000000.001' }),
        };
      },
    });

    assert.equal(slackRes.ok, true);
    const slackApiCall = slackRequests.find((r) => new URL(String(r.url)).pathname.endsWith('/chat.postMessage'));
    assert.ok(slackApiCall, 'Expected Slack chat.postMessage call');
    assert.equal(
      slackApiCall.headers.Authorization || slackApiCall.headers.authorization,
      `Bearer ${freshSlackToken}`,
      'Stale cached Slack accessToken must be proactively refreshed before sending',
    );

    // Zalo OA OAuth2 dispatch
    const staleZaloToken = 'zalo-stale-access-4444';
    const freshZaloToken = 'zalo-fresh-access-5555';
    const zaloRefresh = 'zalo-refresh-6666';

    connectors.push({
      id: 11,
      organizationId: 'org-a',
      connectorKey: 'zalo-oa-main',
      name: 'Zalo OA Main',
      connectorType: 'http_api',
      appType: 'zalo_oa_oauth2',
      authType: 'oauth2',
      baseUrl: 'https://openapi.zalo.me/v3.0/oa',
      active: true,
      oauthConfigJson: {
        authUrl: 'https://oauth.zaloapp.com/v4/oa/permission',
        tokenUrl: 'https://oauth.zaloapp.com/v4/oa/access_token',
        clientId: 'zalo-app-99',
        pkce: true,
      },
      encryptedSecretsJson: vault.encryptVaultSecrets({
        clientId: 'zalo-app-99',
        clientSecret: 'zalo-secret-key-99',
        accessToken: staleZaloToken,
        defaultUserId: 'zalo-user-001',
      }, env),
      oauthAccessTokenEnc: vault.encryptSecretText(staleZaloToken, env),
      oauthRefreshTokenEnc: vault.encryptSecretText(zaloRefresh, env),
      oauthTokenExpiresAt: new Date(Date.now() - 30_000).toISOString(),
    });

    const zaloRequests = [];
    const zaloRes = await notify.dispatchChannelNotification(db, {
      organizationId: 'org-a',
      channel: 'zalo_oa',
      connectorKey: 'zalo-oa-main',
      target: 'zalo-user-001',
      title: 'Thông báo khẩn',
      body: 'Kiểm tra buồng lạnh ngay',
    }, {
      env,
      fetchImpl: async (url, init) => {
        zaloRequests.push({ url, headers: init?.headers || {}, body: init?.body });
        const parsedUrl = new URL(String(url));
        if (parsedUrl.hostname === 'oauth.zaloapp.com') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              access_token: freshZaloToken,
              refresh_token: zaloRefresh,
              expires_in: 3600,
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ error: 0, message: 'Success', data: { message_id: 'zalo-msg-1' } }),
          json: async () => ({ error: 0, message: 'Success', data: { message_id: 'zalo-msg-1' } }),
        };
      },
    });

    assert.equal(zaloRes.ok, true);
    const zaloMsgCall = zaloRequests.find((r) => new URL(String(r.url)).pathname.endsWith('/message/cs'));
    assert.ok(zaloMsgCall, 'Expected Zalo OA /message/cs POST request');
    assert.equal(zaloMsgCall.headers.access_token, freshZaloToken, 'Zalo OA must use refreshed access_token header');
    const serializedPreview = JSON.stringify(zaloRes);
    assert.equal(serializedPreview.includes(freshZaloToken), false, 'Response must not leak fresh Zalo token');
    assert.equal(serializedPreview.includes(staleZaloToken), false, 'Response must not leak stale Zalo token');
  });
});
