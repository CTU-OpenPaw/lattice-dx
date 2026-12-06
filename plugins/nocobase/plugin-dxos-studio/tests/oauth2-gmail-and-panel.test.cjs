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
const panelMod = require('../src/client/flow/connected-apps-panel');

function decodeMimeRaw(raw) {
  const b64 = String(raw || '').replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(b64, 'base64').toString('utf8');
}

function createReactHarness() {
  const statesByComponent = new WeakMap();
  const effectsByComponent = new WeakMap();
  const memosByComponent = new WeakMap();
  const callbacksByComponent = new WeakMap();
  let currentComponent = null;
  let stateIdx = 0;
  let effectIdx = 0;
  let memoIdx = 0;
  let callbackIdx = 0;
  const pendingEffects = [];

  function getBucket(map, comp) {
    let arr = map.get(comp);
    if (!arr) { arr = []; map.set(comp, arr); }
    return arr;
  }

  const React = {
    Fragment: 'Fragment',
    createElement(type, props, ...children) {
      const flat = [];
      for (const c of children) {
        if (Array.isArray(c)) flat.push(...c);
        else flat.push(c);
      }
      return { type, props: props || {}, children: flat };
    },
    useState(init) {
      const comp = currentComponent;
      const bucket = getBucket(statesByComponent, comp);
      const idx = stateIdx++;
      if (bucket.length <= idx) bucket[idx] = typeof init === 'function' ? init() : init;
      const setState = (next) => { bucket[idx] = typeof next === 'function' ? next(bucket[idx]) : next; };
      return [bucket[idx], setState];
    },
    useEffect(fn, deps) {
      const comp = currentComponent;
      const bucket = getBucket(effectsByComponent, comp);
      const idx = effectIdx++;
      const prev = bucket[idx];
      const changed = !prev || !Array.isArray(deps) || deps.length !== prev.deps?.length || deps.some((d, i) => !Object.is(d, prev.deps[i]));
      if (changed) {
        bucket[idx] = { deps: Array.isArray(deps) ? deps.slice() : null };
        pendingEffects.push(fn);
      }
    },
    useCallback(fn, deps) {
      const comp = currentComponent;
      const bucket = getBucket(callbacksByComponent, comp);
      const idx = callbackIdx++;
      const prev = bucket[idx];
      const changed = !prev || !Array.isArray(deps) || deps.length !== prev.deps?.length || deps.some((d, i) => !Object.is(d, prev.deps[i]));
      if (changed) bucket[idx] = { deps: Array.isArray(deps) ? deps.slice() : null, fn };
      return bucket[idx].fn;
    },
    useMemo(fn, deps) {
      const comp = currentComponent;
      const bucket = getBucket(memosByComponent, comp);
      const idx = memoIdx++;
      const prev = bucket[idx];
      const changed = !prev || !Array.isArray(deps) || deps.length !== prev.deps?.length || deps.some((d, i) => !Object.is(d, prev.deps[i]));
      if (changed) bucket[idx] = { deps: Array.isArray(deps) ? deps.slice() : null, value: fn() };
      return bucket[idx].value;
    },
  };

  function renderNode(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(renderNode);
    if (typeof node.type === 'function') {
      const prev = [currentComponent, stateIdx, effectIdx, memoIdx, callbackIdx];
      currentComponent = node.type;
      stateIdx = 0; effectIdx = 0; memoIdx = 0; callbackIdx = 0;
      let out;
      try { out = node.type(node.props || {}); } finally {
        [currentComponent, stateIdx, effectIdx, memoIdx, callbackIdx] = prev;
      }
      return renderNode(out);
    }
    if (Array.isArray(node.children)) return { ...node, children: node.children.map(renderNode) };
    return node;
  }

  function render(Component, props = {}) {
    return renderNode(React.createElement(Component, props));
  }

  async function flush(Component, props = {}) {
    let tree = render(Component, props);
    for (let i = 0; i < 6; i += 1) {
      while (pendingEffects.length > 0) {
        const batch = pendingEffects.splice(0, pendingEffects.length);
        for (const fn of batch) await fn();
      }
      await new Promise((r) => setImmediate(r));
      const nextTree = render(Component, props);
      tree = nextTree;
      if (pendingEffects.length === 0) break;
    }
    return tree;
  }

  return { React, render, mountAndFlush: flush, flush };
}

function collectNodes(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collectNodes(item, pred, out);
    return out;
  }
  if (pred(node)) out.push(node);
  if (Array.isArray(node.children)) collectNodes(node.children, pred, out);
  return out;
}

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
    setItem: (k, v) => { store.set(String(k), String(v)); },
    removeItem: (k) => { store.delete(String(k)); },
    clear: () => { store.clear(); },
  };
}

function createApiMock(handlers) {
  const requests = [];
  const client = {
    useAPIClient: () => ({
      async request(cfg) {
        requests.push(cfg);
        const fn = handlers[cfg.url];
        if (!fn) return { data: { data: {} } };
        const data = await fn(cfg);
        return { data: { data } };
      },
    }),
  };
  return { client, requests };
}

test('encodeRfc2047Utf8Header encodes UTF-8 Vietnamese subjects cleanly and strips CRLF/NUL', () => {
  assert.equal(typeof integrationsMod.encodeRfc2047Utf8Header, 'function');
  assert.equal(integrationsMod.encodeRfc2047Utf8Header('LatticeDX Alert #42'), 'LatticeDX Alert #42');
  assert.equal(integrationsMod.encodeRfc2047Utf8Header('Alert\r\nBcc: evil@example.com\0'), 'Alert Bcc: evil@example.com');

  const vnSubject = 'Báo cáo Đầu ngày — Cửu Long AquaAgro';
  const encoded = integrationsMod.encodeRfc2047Utf8Header(vnSubject);
  assert.match(encoded, /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
  const b64Part = encoded.slice('=?UTF-8?B?'.length, -2);
  assert.equal(Buffer.from(b64Part, 'base64').toString('utf8'), vnSubject);

  const injectedVn = integrationsMod.encodeRfc2047Utf8Header('Báo cáo\r\nBcc: evil@example.com\0');
  const injB64 = injectedVn.slice('=?UTF-8?B?'.length, -2);
  const decodedInj = Buffer.from(injB64, 'base64').toString('utf8');
  assert.equal(/[\r\n\0]/.test(decodedInj), false);
});

test('resolveGmailRecipient routes .local and empty recipients to defaultTo, preserves real emails, and throws 400 when undeliverable', () => {
  assert.equal(typeof integrationsMod.resolveGmailRecipient, 'function');

  assert.deepEqual(
    integrationsMod.resolveGmailRecipient('staff@cuulong.vn', 'demo@gmail.com'),
    { to: 'staff@cuulong.vn', reroutedFrom: null },
  );
  assert.deepEqual(
    integrationsMod.resolveGmailRecipient('plant1.aqua@cuulong.local', 'demo@gmail.com'),
    { to: 'demo@gmail.com', reroutedFrom: 'plant1.aqua@cuulong.local' },
  );
  assert.deepEqual(
    integrationsMod.resolveGmailRecipient('', 'demo@gmail.com'),
    { to: 'demo@gmail.com', reroutedFrom: null },
  );

  for (const [rawTo, defTo] of [
    ['plant1.aqua@cuulong.local', ''],
    ['plant1.aqua@cuulong.local', 'other@cuulong.local'],
    ['plant1.aqua@cuulong.local', 'not-an-email'],
    ['', ''],
    ['invalid-email', 'demo@gmail.com'],
  ]) {
    assert.throws(
      () => integrationsMod.resolveGmailRecipient(rawTo, defTo),
      (err) => err?.code === 'PRESET_PARAM_REQUIRED' && err?.status === 400,
    );
  }
});

test('buildPresetRequest("gmail.send") encodes UTF-8 subject, strips CRLF injection, and appends Original-Recipient on .local reroute', () => {
  assert.equal(typeof integrationsMod.buildPresetRequest, 'function');

  const req = integrationsMod.buildPresetRequest(
    'gmail.send',
    {
      to: 'plant1.aqua@cuulong.local',
      from: 'Cửu Long Bot <noreply@cuulong.vn>\r\nX-Injected: evil',
      subject: 'Báo cáo Đầu ngày — Cửu Long\r\nBcc: evil@attacker.com',
      body: 'Tổng hợp sản lượng sáng nay.',
    },
    { defaultTo: 'demo@gmail.com' },
    { data: {} },
  );

  assert.equal(req.method, 'POST');
  assert.equal(req.path, '/gmail/v1/users/me/messages/send');
  const mime = decodeMimeRaw(req.body.raw);
  const [headerBlock, ...bodyParts] = mime.split('\r\n\r\n');
  const body = bodyParts.join('\r\n\r\n');

  assert.ok(headerBlock.includes('To: demo@gmail.com\r\n'));
  assert.equal(/(?:^|\r\n)(?:Bcc|X-Injected):/i.test(headerBlock), false, 'Injected headers must be stripped');
  const subjMatch = headerBlock.match(/(?:^|\r\n)Subject: =\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=(?:\r\n|$)/);
  assert.ok(subjMatch, `Subject must be RFC 2047 UTF-8 Base64 encoded, got:\n${headerBlock}`);
  assert.equal(
    Buffer.from(subjMatch[1], 'base64').toString('utf8'),
    'Báo cáo Đầu ngày — Cửu Long Bcc: evil@attacker.com',
  );
  assert.ok(body.includes('Tổng hợp sản lượng sáng nay.'));
  assert.ok(body.includes('Original-Recipient: plant1.aqua@cuulong.local'));

  // Non-.local recipient remains untouched with no Original-Recipient note
  const directReq = integrationsMod.buildPresetRequest(
    'gmail.send',
    { to: 'director@cuulong.vn', subject: 'Daily Summary', body: 'All clear.' },
    { defaultTo: 'demo@gmail.com' },
    { data: {} },
  );
  const directMime = decodeMimeRaw(directReq.body.raw);
  assert.ok(directMime.includes('To: director@cuulong.vn\r\n'));
  assert.ok(directMime.includes('Subject: Daily Summary\r\n'));
  assert.equal(directMime.includes('Original-Recipient'), false);

  // Header CRLF injection inside `to` fails closed
  assert.throws(
    () => integrationsMod.buildPresetRequest(
      'gmail.send',
      { to: 'ops@example.com\r\nBcc: evil@attacker.com', subject: 'Test', body: 'hi' },
      {},
      { data: {} },
    ),
    (err) => err?.code === 'PRESET_PARAM_REQUIRED' && err?.status === 400,
  );
});

test('integration.http dryRun simulates gmail.send with .local or empty recipient and empty secrets while live mode enforces 400 PRESET_PARAM_REQUIRED', async () => {
  const integrationHttpNode = integrationsMod.integrationNodes.find((n) => n.type === 'integration.http');
  assert.ok(integrationHttpNode, 'integration.http node must exist');

  const mockVault = {
    resolveConnectorSecrets: async () => ({
      connector: {
        id: 21,
        organizationId: 'org-cuulong-aqua',
        connectorKey: 'cuulong-gmail-oauth2',
        connectorType: 'http_api',
        appType: 'gmail_oauth2',
        authType: 'oauth2',
        baseUrl: 'https://gmail.googleapis.com',
        active: true,
      },
      secrets: {},
    }),
    assertSafeConnectorUrl: (u) => u,
    assertSafeConnectorUrlAsync: async (u) => u,
  };

  // dryRun: true with .local recipient and empty secrets -> simulated ok
  const dryLocal = await integrationHttpNode.execute({
    config: {
      connectorKey: 'cuulong-gmail-oauth2',
      actionPreset: 'gmail.send',
      presetParams: { to: 'plant1.aqua@cuulong.local', subject: 'Báo cáo Đầu ngày', body: 'Test' },
    },
    context: { organizationId: 'org-cuulong-aqua' },
    db: {},
    options: { connectorVault: mockVault, dryRun: true },
  });
  assert.equal(dryLocal.nextPort, 'main');
  assert.equal(dryLocal.output.simulated, true);
  assert.equal(dryLocal.output.ok, true);

  // dryRun: true with empty template recipient -> simulated ok
  const dryEmpty = await integrationHttpNode.execute({
    config: {
      connectorKey: 'cuulong-gmail-oauth2',
      actionPreset: 'gmail.send',
      presetParams: { to: '{{data.missingEmail}}', subject: 'Thông báo', body: 'Test' },
    },
    input: { data: {} },
    context: { organizationId: 'org-cuulong-aqua' },
    db: {},
    options: { connectorVault: mockVault, dryRun: true },
  });
  assert.equal(dryEmpty.nextPort, 'main');
  assert.equal(dryEmpty.output.simulated, true);
  assert.equal(dryEmpty.output.ok, true);

  // dryRun: true still rejects CRLF/malformed non-.local recipient
  await assert.rejects(
    () => integrationHttpNode.execute({
      config: {
        connectorKey: 'cuulong-gmail-oauth2',
        actionPreset: 'gmail.send',
        presetParams: { to: 'ops@example.com\r\nBcc: evil@attacker.com', subject: 'Test', body: 'Test' },
      },
      context: { organizationId: 'org-cuulong-aqua' },
      db: {},
      options: { connectorVault: mockVault, dryRun: true },
    }),
    (err) => err?.code === 'PRESET_PARAM_REQUIRED' && err?.status === 400,
  );

  // dryRun: false strictly throws 400 PRESET_PARAM_REQUIRED when .local has no secrets.defaultTo
  await assert.rejects(
    () => integrationHttpNode.execute({
      config: {
        connectorKey: 'cuulong-gmail-oauth2',
        actionPreset: 'gmail.send',
        presetParams: { to: 'plant1.aqua@cuulong.local', subject: 'Báo cáo Đầu ngày', body: 'Test' },
      },
      context: { organizationId: 'org-cuulong-aqua' },
      db: {},
      options: { connectorVault: mockVault, dryRun: false, fetchImpl: async () => ({ ok: true, status: 200, text: async () => '{}' }) },
    }),
    (err) => err?.code === 'PRESET_PARAM_REQUIRED' && err?.status === 400,
  );
});

test('ConnectedAppsPanel exports OAUTH_PENDING_STORAGE_KEY, adds defaultTo & 1-click row button, and restores non-gmail connectorKey on callback', async () => {
  assert.equal(typeof panelMod.OAUTH_PENDING_STORAGE_KEY, 'string');
  assert.ok(panelMod.OAUTH_PENDING_STORAGE_KEY.length > 0);

  const origWin = globalThis.window;
  const sessionMem = createMemoryStorage();

  try {
    // Part A: Start OAuth2 from existing Vault row (cuulong-sheets-oauth2) -> saves pending context
    globalThis.window = {
      location: { origin: 'http://127.0.0.1:13000', search: '' },
      sessionStorage: sessionMem,
    };

    const harness1 = createReactHarness();
    const { client: client1, requests: req1 } = createApiMock({
      'dxosVault:appCatalog': async () => ({ items: [] }),
      'dxosVault:list': async () => ({
        items: [
          {
            id: 11,
            organizationId: 'org-cuulong-aqua',
            connectorKey: 'cuulong-gmail-oauth2',
            name: 'Cửu Long Gmail',
            appType: 'gmail_oauth2',
            authType: 'oauth2',
            oauthConnected: false,
            hasSecrets: false,
          },
          {
            id: 12,
            organizationId: 'org-cuulong-aqua',
            connectorKey: 'cuulong-sheets-oauth2',
            name: 'Cửu Long Google Sheets',
            appType: 'google_sheets_oauth2',
            authType: 'oauth2',
            oauthConnected: false,
            hasSecrets: false,
          },
          {
            id: 13,
            organizationId: 'org-cuulong-aqua',
            connectorKey: 'cuulong-drive-oauth2',
            name: 'Cửu Long Google Drive',
            appType: 'google_drive_oauth2',
            authType: 'oauth2',
            oauthConnected: false,
            hasSecrets: false,
          },
        ],
      }),
      'dxosVault:oauthStart': async (req) => ({
        connectorKey: req.data.connectorKey,
        appType: req.data.appType,
        redirectUri: req.data.redirectUri,
        state: 'st-sheets-777',
        authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=st-sheets-777',
      }),
    });

    const Panel1 = panelMod.createConnectedAppsPanel(client1, harness1.React, {}, {});
    let tree = await harness1.mountAndFlush(Panel1, { selectedOrg: 'org-cuulong-aqua' });

    // 1-click "Kết nối OAuth2" button exists on oauth2 rows
    const rowBtn = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-row-cuulong-sheets-oauth2')[0];
    assert.ok(rowBtn, 'Existing oauth2 row must render 1-click Kết nối OAuth2 button');
    rowBtn.props.onClick();
    tree = await harness1.flush(Panel1, { selectedOrg: 'org-cuulong-aqua' });

    const modal = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-connect-modal')[0];
    assert.ok(modal, 'Clicking row Kết nối OAuth2 button must open OAuth2 modal');
    assert.equal(collectNodes(modal, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-defaultto-input').length, 0, 'defaultTo input is only for gmail_oauth2');

    // Fill clientId/secret and click Start
    collectNodes(modal, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-clientid-input')[0].props.onChange({ target: { value: 'cid-sheets' } });
    collectNodes(modal, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-secret-input')[0].props.onChange({ target: { value: 'csec-sheets' } });
    tree = await harness1.flush(Panel1, { selectedOrg: 'org-cuulong-aqua' });
    await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-start-btn')[0].props.onClick();
    tree = await harness1.flush(Panel1, { selectedOrg: 'org-cuulong-aqua' });

    const startReq = req1.find((r) => r.url === 'dxosVault:oauthStart');
    assert.equal(startReq.data.connectorKey, 'cuulong-sheets-oauth2');
    assert.equal(startReq.data.appType, 'google_sheets_oauth2');

    const rawPending = sessionMem.getItem(panelMod.OAUTH_PENDING_STORAGE_KEY);
    assert.ok(rawPending, 'handleOAuthStart must save pending OAuth2 state to sessionStorage');
    const savedPending = JSON.parse(rawPending);
    assert.equal(savedPending.organizationId, 'org-cuulong-aqua');
    assert.equal(savedPending.connectorKey, 'cuulong-sheets-oauth2');
    assert.equal(savedPending.appType, 'google_sheets_oauth2');
    assert.equal(savedPending.name, 'Cửu Long Google Sheets');

    // Also verify gmail_oauth2 renders defaultTo input and forwards it to oauthStart
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-row-cuulong-gmail-oauth2')[0].props.onClick();
    tree = await harness1.flush(Panel1, { selectedOrg: 'org-cuulong-aqua' });
    const defInput = collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-defaultto-input')[0];
    assert.ok(defInput, 'gmail_oauth2 modal must render defaultTo input');
    defInput.props.onChange({ target: { value: 'demo@gmail.com' } });
    collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-clientid-input')[0].props.onChange({ target: { value: 'cid-gmail' } });
    tree = await harness1.flush(Panel1, { selectedOrg: 'org-cuulong-aqua' });
    await collectNodes(tree, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-start-btn')[0].props.onClick();
    const gmailStart = req1.filter((r) => r.url === 'dxosVault:oauthStart').pop();
    assert.equal(gmailStart.data.connectorKey, 'cuulong-gmail-oauth2');
    assert.equal(gmailStart.data.defaultTo, 'demo@gmail.com');

    // Part B: Simulate Google OAuth2 callback redirect for cuulong-drive-oauth2
    sessionMem.setItem(panelMod.OAUTH_PENDING_STORAGE_KEY, JSON.stringify({
      organizationId: 'org-cuulong-seafood',
      connectorKey: 'cuulong-drive-oauth2',
      appType: 'google_drive_oauth2',
      name: 'Cửu Long Google Drive',
      redirectUri: 'http://127.0.0.1:13000/admin/settings/workflow/connectors',
      defaultTo: '',
    }));
    globalThis.window = {
      location: { origin: 'http://127.0.0.1:13000', search: '?code=google-code-drive-42&state=st-drive-42' },
      sessionStorage: sessionMem,
    };

    const harness2 = createReactHarness();
    const { client: client2, requests: req2 } = createApiMock({
      'dxosVault:appCatalog': async () => ({ items: [] }),
      'dxosVault:list': async () => ({ items: [] }),
      'dxosVault:oauthCallback': async (req) => ({ connectorKey: req.data.connectorKey, oauthConnected: true }),
    });
    const Panel2 = panelMod.createConnectedAppsPanel(client2, harness2.React, {}, {});
    let tree2 = await harness2.mountAndFlush(Panel2, { selectedOrg: 'org-cuulong-aqua' });

    const modal2 = collectNodes(tree2, (n) => n.props?.['data-testid'] === 'dxos-app-connect-modal')[0];
    assert.ok(modal2, 'Callback URL must auto-open OAuth2 modal');
    assert.equal(JSON.stringify(modal2).includes('gmail-oauth2-primary'), false, 'Must NEVER fallback to hardcoded gmail-oauth2-primary when pending exists');
    assert.equal(JSON.stringify(modal2).includes('cuulong-drive-oauth2'), true, 'Modal must restore cuulong-drive-oauth2');

    await collectNodes(modal2, (n) => n.props?.['data-testid'] === 'dxos-app-oauth-callback-btn')[0].props.onClick();
    const cbReq = req2.find((r) => r.url === 'dxosVault:oauthCallback');
    assert.ok(cbReq, 'Must invoke dxosVault:oauthCallback');
    assert.equal(cbReq.data.connectorKey, 'cuulong-drive-oauth2');
    assert.equal(cbReq.data.organizationId, 'org-cuulong-seafood');
    assert.equal(cbReq.data.code, 'google-code-drive-42');
    assert.equal(cbReq.data.state, 'st-drive-42');
    assert.equal(sessionMem.getItem(panelMod.OAUTH_PENDING_STORAGE_KEY), null, 'Pending OAuth2 state must be cleared after callback succeeds');
  } finally {
    if (origWin === undefined) delete globalThis.window;
    else globalThis.window = origWin;
  }
});
