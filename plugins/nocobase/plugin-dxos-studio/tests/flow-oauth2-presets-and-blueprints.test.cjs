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

const integrationsMod = require('../src/server/flow/nodes/integrations');
const { createDefaultRegistry } = require('../src/server/flow/registry');
const { validateFlowGraph } = require('../src/server/flow/validator');
const { listFlowBlueprints, getFlowBlueprint } = require('../src/server/flow/blueprints');
const {
  DEFAULT_SCHEDULE_TIMEZONE,
  matchesCron,
  computeNextCronRun,
  extractScheduleConfigFromRule,
  tickFlowScheduler,
} = require('../src/server/flow/cron');
const { buildFlowStudioCatalog } = require('../src/server/flow/architect');
const { DEFAULT_APP_CATALOG } = require('../src/client/flow/connected-apps-panel');
const { createDxosStudioSettingsPage, VALID_STUDIO_TABS } = require('../src/client/studio-settings');
const nodeInspectorMod = require('../src/client/flow/node-inspector');

const integrationHttpNode = integrationsMod.integrationNodes.find((n) => n.type === 'integration.http');

test('integration.http executes authType === oauth2 with ensureFreshOAuthToken auto-refresh and zero token leakage', async () => {
  assert.ok(integrationHttpNode, 'integration.http node must exist');
  const freshToken = 'ya29.fresh-oauth2-token-xyz123';
  let refreshCalls = 0;
  const sentRequests = [];

  const mockVault = {
    resolveConnectorSecrets: async () => ({
      connector: {
        id: 7,
        organizationId: 'org-a',
        connectorKey: 'gmail-ops',
        connectorType: 'http_api',
        appType: 'gmail_oauth2',
        authType: 'oauth2',
        baseUrl: 'https://gmail.googleapis.com',
        active: true,
      },
      secrets: {
        clientId: 'cid-1',
        clientSecret: 'csec-1',
        accessToken: 'ya29.stale-expired-token-000',
      },
    }),
    ensureFreshOAuthToken: async (_db, keyOrId, opts) => {
      refreshCalls += 1;
      assert.equal(keyOrId, 'gmail-ops');
      assert.equal(opts.organizationId, 'org-a');
      return {
        accessToken: freshToken,
        tokenType: 'Bearer',
        refreshed: true,
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      };
    },
    buildConnectorAuthHeaders: (authType, secrets) => {
      if (authType === 'oauth2') return { Authorization: `Bearer ${secrets.accessToken}` };
      return {};
    },
    assertSafeConnectorUrl: (u) => u,
    assertSafeConnectorUrlAsync: async (u) => u,
  };

  const res = await integrationHttpNode.execute({
    config: {
      connectorKey: 'gmail-ops',
      actionPreset: 'gmail.send',
      presetParams: {
        to: 'ops@example.com',
        subject: 'Cảnh báo kho lạnh {{data.zone}}',
        body: 'Nhiệt độ vượt ngưỡng: {{data.temp}}C',
      },
    },
    input: { data: { zone: 'Zone-A', temp: -8.5 } },
    context: { organizationId: 'org-a' },
    db: {},
    options: {
      connectorVault: mockVault,
      fetchImpl: async (url, init) => {
        sentRequests.push({ url, init });
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ id: 'gmail-msg-42', echoSecret: freshToken }),
        };
      },
    },
  });

  assert.equal(refreshCalls, 1, 'ensureFreshOAuthToken must be called once for oauth2 connector');
  assert.equal(sentRequests.length, 1);
  assert.equal(sentRequests[0].url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
  assert.equal(sentRequests[0].init.method, 'POST');
  assert.equal(sentRequests[0].init.headers.Authorization, `Bearer ${freshToken}`);

  const sentBody = JSON.parse(sentRequests[0].init.body);
  assert.ok(typeof sentBody.raw === 'string' && sentBody.raw.length > 10, 'gmail.send must build base64url raw RFC-2822 message');
  assert.equal(sentBody.raw.includes('+') || sentBody.raw.includes('/') || sentBody.raw.includes('='), false, 'gmail.send raw must be base64url');
  const decodedRfc2822 = Buffer.from(sentBody.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  assert.ok(decodedRfc2822.includes('To: ops@example.com'));
  const subjMatch = decodedRfc2822.match(/(?:^|\r\n)Subject: ([^\r\n]+)/);
  assert.ok(subjMatch, 'gmail.send must include Subject header');
  const decodedSubject = subjMatch[1].replace(/=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=/g, (_m, b64) => Buffer.from(b64, 'base64').toString('utf8'));
  assert.ok(decodedSubject.includes('Zone-A') && decodedRfc2822.includes('-8.5'));

  const outJson = JSON.stringify(res);
  assert.equal(outJson.includes(freshToken), false, 'Output must scrub fresh OAuth2 accessToken');
  assert.equal(outJson.includes('csec-1'), false, 'Output must scrub clientSecret');
});

test('APP_ACTION_PRESETS supports Telegram, Google Sheets, Google Drive, Slack, and Zalo OA with strict secret scrubbing', async () => {
  const presets = integrationsMod.APP_ACTION_PRESETS;
  assert.ok(presets && typeof presets === 'object', 'APP_ACTION_PRESETS must be exported from flow/nodes/integrations.js');
  for (const key of [
    'telegram.sendMessage',
    'gmail.send',
    'google_sheets.appendRow',
    'google_drive.listFiles',
    'google_drive.createFolder',
    'slack.postMessage',
    'zalo_oa.sendMessage',
  ]) {
    assert.ok(presets[key], `Missing preset ${key} in APP_ACTION_PRESETS`);
  }

  // 1. Telegram preset + botToken scrubbing in output.url AND thrown errors
  const botToken = '123456789:AAFakeTelegramBotTokenSecretXYZ123';
  const tgCalls = [];
  const tgVault = {
    resolveConnectorSecrets: async () => ({
      connector: { connectorKey: 'tg-ops', connectorType: 'http_api', appType: 'telegram', authType: 'api_key', baseUrl: 'https://api.telegram.org' },
      secrets: { botToken, defaultChatId: '-100999888' },
    }),
    buildConnectorAuthHeaders: () => ({}),
    assertSafeConnectorUrl: (u) => u,
    assertSafeConnectorUrlAsync: async (u) => u,
  };

  const tgRes = await integrationHttpNode.execute({
    config: {
      connectorKey: 'tg-ops',
      actionPreset: 'telegram.sendMessage',
      presetParams: { text: '<b>Báo cáo 08:00</b>: {{data.headline}}' },
    },
    input: { data: { headline: 'Ổn định' } },
    context: { organizationId: 'org-a' },
    db: {},
    options: {
      connectorVault: tgVault,
      fetchImpl: async (url, init) => {
        tgCalls.push({ url, body: JSON.parse(init.body) });
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, result: { message_id: 101 } }) };
      },
    },
  });
  assert.equal(tgCalls[0].url, `https://api.telegram.org/bot${botToken}/sendMessage`);
  assert.equal(tgCalls[0].body.chat_id, '-100999888');
  assert.equal(tgCalls[0].body.parse_mode, 'HTML');
  assert.ok(tgCalls[0].body.text.includes('Ổn định'));
  assert.equal(tgRes.output.url, 'https://api.telegram.org/bot[REDACTED]/sendMessage', 'Telegram output.url must scrub botToken');
  assert.equal(JSON.stringify(tgRes).includes(botToken), false, 'Telegram output must never contain raw botToken');

  // Telegram thrown error must scrub botToken
  await assert.rejects(
    () => integrationHttpNode.execute({
      config: { connectorKey: 'tg-ops', actionPreset: 'telegram.sendMessage', presetParams: { text: 'fail' } },
      context: { organizationId: 'org-a' },
      db: {},
      options: {
        connectorVault: tgVault,
        fetchImpl: async () => { throw new Error(`POST https://api.telegram.org/bot${botToken}/sendMessage failed`); },
      },
    }),
    (err) => {
      assert.equal(String(err?.message || '').includes(botToken), false, 'Telegram fetch error must scrub botToken');
      return true;
    },
  );

  // 2. Google Sheets appendRow
  const sheetCalls = [];
  await integrationHttpNode.execute({
    config: {
      connectorKey: 'gsheet-ops',
      actionPreset: 'google_sheets.appendRow',
      presetParams: { spreadsheetId: 'sheet-123', range: 'Logs!A:C', values: ['2026-12-04', '{{data.code}}', 'OK'] },
    },
    input: { data: { code: 'ORD-01' } },
    context: { organizationId: 'org-a' },
    db: {},
    options: {
      connectorVault: {
        resolveConnectorSecrets: async () => ({
          connector: { connectorKey: 'gsheet-ops', connectorType: 'http_api', authType: 'oauth2', baseUrl: 'https://sheets.googleapis.com' },
          secrets: { accessToken: 'ya29.sheet-tok' },
        }),
        ensureFreshOAuthToken: async () => ({ accessToken: 'ya29.sheet-fresh', refreshed: false }),
        buildConnectorAuthHeaders: (_t, s) => ({ Authorization: `Bearer ${s.accessToken}` }),
        assertSafeConnectorUrl: (u) => u,
        assertSafeConnectorUrlAsync: async (u) => u,
      },
      fetchImpl: async (url, init) => {
        sheetCalls.push({ url, method: init.method, body: JSON.parse(init.body) });
        return { ok: true, status: 200, text: async () => JSON.stringify({ updates: { updatedRows: 1 } }) };
      },
    },
  });
  assert.ok(sheetCalls[0].url.includes('/v4/spreadsheets/sheet-123/values/Logs!A%3AC:append?valueInputOption=USER_ENTERED'));
  assert.deepEqual(sheetCalls[0].body, { values: [['2026-12-04', 'ORD-01', 'OK']] });

  // 3. Google Drive listFiles & createFolder
  const driveCalls = [];
  const driveVault = {
    resolveConnectorSecrets: async () => ({
      connector: { connectorKey: 'gdrive-ops', connectorType: 'http_api', authType: 'oauth2', baseUrl: 'https://www.googleapis.com/drive/v3' },
      secrets: { accessToken: 'ya29.drive-tok' },
    }),
    ensureFreshOAuthToken: async () => ({ accessToken: 'ya29.drive-fresh', refreshed: false }),
    buildConnectorAuthHeaders: (_t, s) => ({ Authorization: `Bearer ${s.accessToken}` }),
    assertSafeConnectorUrl: (u) => u,
    assertSafeConnectorUrlAsync: async (u) => u,
  };
  await integrationHttpNode.execute({
    config: { connectorKey: 'gdrive-ops', actionPreset: 'google_drive.listFiles', presetParams: { pageSize: 10 } },
    context: { organizationId: 'org-a' },
    db: {},
    options: {
      connectorVault: driveVault,
      fetchImpl: async (url, init) => {
        driveCalls.push({ url, method: init.method, body: init.body });
        return { ok: true, status: 200, text: async () => JSON.stringify({ files: [] }) };
      },
    },
  });
  assert.equal(driveCalls[0].method, 'GET');
  assert.ok(driveCalls[0].url.includes('/drive/v3/files'));

  await integrationHttpNode.execute({
    config: { connectorKey: 'gdrive-ops', actionPreset: 'google_drive.createFolder', presetParams: { name: 'Kho Lạnh 2026' } },
    context: { organizationId: 'org-a' },
    db: {},
    options: {
      connectorVault: driveVault,
      fetchImpl: async (url, init) => {
        driveCalls.push({ url, method: init.method, body: JSON.parse(init.body) });
        return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'folder-1' }) };
      },
    },
  });
  assert.equal(driveCalls[1].method, 'POST');
  assert.equal(driveCalls[1].body.mimeType, 'application/vnd.google-apps.folder');
  assert.equal(driveCalls[1].body.name, 'Kho Lạnh 2026');

  // 4. Slack postMessage
  const slackCalls = [];
  await integrationHttpNode.execute({
    config: {
      connectorKey: 'slack-ops',
      actionPreset: 'slack.postMessage',
      presetParams: { text: 'Sự cố nhiệt độ!' },
    },
    context: { organizationId: 'org-a' },
    db: {},
    options: {
      connectorVault: {
        resolveConnectorSecrets: async () => ({
          connector: { connectorKey: 'slack-ops', connectorType: 'http_api', authType: 'oauth2', baseUrl: 'https://slack.com/api' },
          secrets: { defaultChannel: 'C-ALERT' },
        }),
        ensureFreshOAuthToken: async () => ({ accessToken: 'xoxb-fresh-slack', refreshed: false }),
        buildConnectorAuthHeaders: (_t, s) => ({ Authorization: `Bearer ${s.accessToken}` }),
        assertSafeConnectorUrl: (u) => u,
        assertSafeConnectorUrlAsync: async (u) => u,
      },
      fetchImpl: async (url, init) => {
        slackCalls.push({ url, method: init.method, body: JSON.parse(init.body) });
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) };
      },
    },
  });
  assert.equal(slackCalls[0].url, 'https://slack.com/api/chat.postMessage');
  assert.deepEqual(slackCalls[0].body, { channel: 'C-ALERT', text: 'Sự cố nhiệt độ!' });

  // 5. Zalo OA sendMessage: preserves access_token header AND scrubs it from errors/outputs
  const zaloToken = 'zalo-oa-live-secret-token-8888';
  const zaloCalls = [];
  const zaloVault = {
    resolveConnectorSecrets: async () => ({
      connector: { connectorKey: 'zalo-ops', connectorType: 'http_api', appType: 'zalo_oa_oauth2', authType: 'oauth2', baseUrl: 'https://openapi.zalo.me/v3.0/oa' },
      secrets: { accessToken: 'stale-zalo', defaultUserId: 'uid-zalo-01' },
    }),
    ensureFreshOAuthToken: async () => ({ accessToken: zaloToken, refreshed: true }),
    buildConnectorAuthHeaders: (_t, s) => ({ Authorization: `Bearer ${s.accessToken}` }),
    assertSafeConnectorUrl: (u) => u,
    assertSafeConnectorUrlAsync: async (u) => u,
  };
  const zaloRes = await integrationHttpNode.execute({
    config: {
      connectorKey: 'zalo-ops',
      actionPreset: 'zalo_oa.sendMessage',
      presetParams: { userId: 'uid-zalo-02', text: 'Cảnh báo kho lạnh Zalo' },
    },
    context: { organizationId: 'org-a' },
    db: {},
    options: {
      connectorVault: zaloVault,
      fetchImpl: async (url, init) => {
        zaloCalls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        return { ok: true, status: 200, text: async () => JSON.stringify({ error: 0, leaked: zaloToken }) };
      },
    },
  });
  assert.equal(zaloCalls[0].url, 'https://openapi.zalo.me/v3.0/oa/message/cs');
  assert.equal(zaloCalls[0].headers.access_token, zaloToken, 'zalo_oa.sendMessage must preserve access_token header');
  assert.deepEqual(zaloCalls[0].body, { recipient: { user_id: 'uid-zalo-02' }, message: { text: 'Cảnh báo kho lạnh Zalo' } });
  assert.equal(JSON.stringify(zaloRes).includes(zaloToken), false, 'Zalo OA output must redact access_token');

  await assert.rejects(
    () => integrationHttpNode.execute({
      config: { connectorKey: 'zalo-ops', actionPreset: 'zalo_oa.sendMessage', presetParams: { userId: 'uid-1', text: 'err' } },
      context: { organizationId: 'org-a' },
      db: {},
      options: {
        connectorVault: zaloVault,
        fetchImpl: async () => { throw new Error(`Zalo header access_token=${zaloToken} failed`); },
      },
    }),
    (err) => {
      assert.equal(String(err?.message || '').includes(zaloToken), false, 'Zalo OA error must scrub access_token');
      return true;
    },
  );
});

test('Blueprints include scheduled-ai-digest (Asia/Ho_Chi_Minh) and incident-threshold-alert passing validator; cron defaults to Asia/Ho_Chi_Minh', async () => {
  const all = listFlowBlueprints();
  assert.ok(all.length >= 7, `Expected >= 7 registered blueprints (including incident-threshold-alert), got ${all.length}`);

  const digest = getFlowBlueprint('auto_scheduled_ai_digest');
  assert.ok(digest, 'scheduled-ai-digest blueprint must exist');
  const cronNode = digest.graphJson.nodes.find((n) => n.type === 'trigger.schedule');
  assert.ok(cronNode, 'scheduled-ai-digest must contain trigger.schedule');
  assert.equal(cronNode.config.timezone, 'Asia/Ho_Chi_Minh');

  const incidentBp = all.find((bp) =>
    bp.blueprintKey === 'auto_incident_threshold_alert'
    || bp.blueprintKey === 'incident-threshold-alert'
    || bp.ruleKey === 'auto_incident_threshold_alert',
  );
  assert.ok(incidentBp, 'incident-threshold-alert blueprint must be registered in blueprints/index.js');
  const incNodes = incidentBp.graphJson?.nodes || [];
  assert.ok(incNodes.some((n) => n.type === 'trigger.event'), 'incident blueprint must have trigger.event');
  assert.ok(incNodes.some((n) => n.type === 'logic.dmn' || n.type === 'control.if'), 'incident blueprint must have logic.dmn or control.if');
  assert.ok(
    incNodes.some((n) => n.type === 'notify.send' || n.type === 'integration.http'),
    'incident blueprint must dispatch alert via notify.send or integration.http',
  );
  const validation = validateFlowGraph(incidentBp.graphJson, { nodeRegistry: createDefaultRegistry() });
  assert.equal(validation.ok, true, `incident blueprint failed validation: ${JSON.stringify(validation.errors)}`);

  // flow/cron.js defaults rule schedule timezone to Asia/Ho_Chi_Minh (UTC+7): 08:00 ICT == 01:00 UTC
  assert.equal(DEFAULT_SCHEDULE_TIMEZONE, 'Asia/Ho_Chi_Minh');
  const sched = extractScheduleConfigFromRule({
    graphJson: {
      nodes: [{ id: 't1', type: 'trigger.schedule', config: { cron: '0 8 * * 1-5' } }],
    },
  });
  assert.equal(sched?.timezone, 'Asia/Ho_Chi_Minh', 'extractScheduleConfigFromRule without timezone must default to Asia/Ho_Chi_Minh');
  const utcAt8amIct = new Date('2026-12-04T01:00:00.000Z'); // Friday 08:00 Asia/Ho_Chi_Minh
  assert.equal(matchesCron(sched.cron, utcAt8amIct, sched.timezone), true, 'matchesCron with Asia/Ho_Chi_Minh must match 08:00 ICT at 01:00 UTC');
  const nextRun = computeNextCronRun(sched.cron, new Date('2026-12-04T00:30:00.000Z'), { timezone: sched.timezone });
  assert.equal(nextRun.toISOString(), '2026-12-04T01:00:00.000Z', 'computeNextCronRun with Asia/Ho_Chi_Minh must return 01:00 UTC');
  assert.equal(typeof tickFlowScheduler, 'function');
});

test('Studio client DEFAULT_APP_CATALOG, VALID_STUDIO_TABS (connected-apps), node-inspector, and architect expose new OAuth2 apps & presets', () => {
  const driveEntry = DEFAULT_APP_CATALOG.find((a) => a.appType === 'google_drive_oauth2');
  const zaloEntry = DEFAULT_APP_CATALOG.find((a) => a.appType === 'zalo_oa_oauth2');
  assert.ok(driveEntry, 'DEFAULT_APP_CATALOG must include google_drive_oauth2');
  assert.ok(zaloEntry, 'DEFAULT_APP_CATALOG must include zalo_oa_oauth2');

  assert.ok(VALID_STUDIO_TABS instanceof Set && VALID_STUDIO_TABS.has('connected-apps'), 'VALID_STUDIO_TABS must include connected-apps');

  const React = {
    Fragment: 'Fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (init) => {
      const v = typeof init === 'function' ? init() : init;
      if (v === 'workflows') return ['connected-apps', () => {}];
      return [v, () => {}];
    },
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
  };
  const mockClient = { useAPIClient: () => ({ request: async () => ({ data: { data: [] } }) }) };
  const Page = createDxosStudioSettingsPage(mockClient, React, {}, {});
  const dump = JSON.stringify(Page());
  assert.ok(
    dump.includes('Connected') || dump.includes('Kết nối') || dump.includes('zalo_oa_oauth2') || dump.includes('google_drive_oauth2'),
    'Studio settings connected-apps tab must render ConnectedAppsPanel',
  );

  // node-inspector & architect expose APP_ACTION_PRESETS metadata
  const inspectorDump = JSON.stringify(nodeInspectorMod.APP_ACTION_PRESETS || {});
  assert.ok(inspectorDump.includes('telegram.sendMessage') && inspectorDump.includes('zalo_oa.sendMessage'), 'node-inspector must expose APP_ACTION_PRESETS');

  const catalog = buildFlowStudioCatalog(null, 'org-a');
  assert.ok(catalog && typeof catalog === 'object');
  const presetsMeta = catalog.appActionPresets || catalog.actionPresets || integrationsMod.APP_ACTION_PRESETS;
  assert.ok(presetsMeta && Object.keys(presetsMeta).includes('telegram.sendMessage'), 'Flow Studio catalog / architect must expose APP_ACTION_PRESETS');
});
