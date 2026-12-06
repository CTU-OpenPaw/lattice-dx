/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createHarness() {
  let stateIdx = 0;
  const states = [];
  const effects = [];
  const resetCalls = [];

  const React = {
    createElement: (type, props, ...children) => ({
      type,
      props: children.length ? { ...(props || {}), children: children.length === 1 ? children[0] : children } : (props || {}),
      children,
    }),
    useState(init) {
      const i = stateIdx++;
      if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
      return [states[i], (val) => { states[i] = typeof val === 'function' ? val(states[i]) : val; }];
    },
    useCallback(fn) { return fn; },
    useRef(init) {
      const i = stateIdx++;
      if (!(i in states)) states[i] = { current: init };
      return states[i];
    },
    useEffect(fn) { effects.push(fn); },
  };

  const formObj = {
    resetFields() { resetCalls.push(true); },
  };

  const antd = {
    Alert: 'Alert',
    Button: 'Button',
    Descriptions: 'Descriptions',
    Form: Object.assign('Form', {
      Item: 'Form.Item',
      useForm: () => [formObj],
    }),
    Input: 'Input',
    Popconfirm: 'Popconfirm',
    Result: 'Result',
    Select: 'Select',
    Space: 'Space',
    Spin: 'Spin',
    Table: 'Table',
    Typography: { Title: 'Title', Text: 'Text' },
  };

  let capturedPluginSettings = null;
  let capturedApi = null;
  const client = {
    Plugin: class {},
    useAPIClient: () => capturedApi,
    SchemaSettings: class { constructor(cfg) { Object.assign(this, cfg); } },
    SchemaSettingsBlockTitleItem: 'TitleItem',
    useSchemaInitializerItem: () => ({}),
    useSchemaInitializer: () => ({ insert() {} }),
  };

  let factory;
  const define = (_name, _deps, fn) => { factory = fn; };
  define.amd = {};
  const srcPath = path.resolve(__dirname, '../src/client/index.js');
  vm.runInNewContext(readFileSync(srcPath, 'utf8'), {
    define,
    window: { location: { search: '', replace() {}, assign() {} }, history: { replaceState() {} } },
    URLSearchParams,
    Error,
  });

  const mod = factory(client, React, antd, { default: class {} });
  const plugin = new mod.default();
  plugin.app = {
    pm: { get: () => ({ registerType() {} }) },
    schemaSettingsManager: { add() {} },
    addComponents() {},
    router: { add() {} },
    pluginSettingsManager: {
      add(name, cfg) { if (name === 'auth.enterprise-mappings') capturedPluginSettings = cfg; },
    },
    schemaInitializerManager: { get: () => null },
  };

  return {
    async init(api) {
      capturedApi = api;
      await plugin.load();
      return capturedPluginSettings.Component;
    },
    render(Component) {
      stateIdx = 0;
      effects.length = 0;
      return Component();
    },
    async flushEffects() {
      const pending = effects.splice(0, effects.length);
      for (const fn of pending) fn();
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
    resetCalls,
    antd,
  };
}

function findNode(node, pred) {
  if (!node || typeof node !== 'object') return null;
  if (pred(node)) return node;
  const kids = [];
  if (Array.isArray(node.children)) kids.push(...node.children);
  if (node.props?.children) {
    if (Array.isArray(node.props.children)) kids.push(...node.props.children);
    else kids.push(node.props.children);
  }
  for (const k of kids) {
    const found = findNode(k, pred);
    if (found) return found;
  }
  return null;
}

function findAllNodes(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (pred(node)) out.push(node);
  const kids = [];
  if (Array.isArray(node.children)) kids.push(...node.children);
  if (node.props?.children) {
    if (Array.isArray(node.props.children)) kids.push(...node.props.children);
    else kids.push(node.props.children);
  }
  for (const k of kids) findAllNodes(k, pred, out);
  return out;
}

test('MappingSettings surfaces loadMappings errors, passes Table loading state, wraps unlink in Popconfirm, resets form on link, and validates numeric userId', async () => {
  // 1. loadMappings error is surfaced cleanly in an error Alert instead of silently swallowed
  {
    const h = createHarness();
    const api = {
      async request(req) {
        if (req.url === 'enterpriseAuth:configuration') return { data: { data: { issuer: 'http://kc' } } };
        if (req.url === 'enterpriseAuth:listMappings') throw new Error('Network error');
        return { data: {} };
      },
    };
    const MappingSettings = await h.init(api);
    let tree = h.render(MappingSettings);
    await h.flushEffects();
    tree = h.render(MappingSettings);
    const alerts = findAllNodes(tree, (n) => n.type === h.antd.Alert && n.props?.type === 'error');
    assert.ok(alerts.some((a) => String(a.props.message || '').includes('Không thể tải')), 'Expected Vietnamese error alert when listMappings fails');
  }

  // 2. Popconfirm wraps Gỡ liên kết + form.resetFields() on link + numeric userId rule + Table loading prop
  {
    const h = createHarness();
    const calls = [];
    const sampleRow = { authenticator: 'native-keycloak', subject: 'sub-1', userId: 12, issuer: 'http://kc' };
    const api = {
      async request(req) {
        calls.push(req);
        if (req.url === 'enterpriseAuth:configuration') return { data: { data: { issuer: 'http://kc' } } };
        if (req.url === 'enterpriseAuth:listMappings') return { data: { data: { items: [sampleRow] } } };
        if (req.url === 'enterpriseAuth:link') return { data: { data: { ok: true } } };
        if (req.url === 'enterpriseAuth:unlink') return { data: { data: { ok: true } } };
        return { data: {} };
      },
    };
    const MappingSettings = await h.init(api);
    let tree = h.render(MappingSettings);
    await h.flushEffects();
    tree = h.render(MappingSettings);

    const table = findNode(tree, (n) => n.type === h.antd.Table);
    assert.ok(table);
    assert.equal(typeof table.props.loading, 'boolean', 'Table must receive boolean loading prop');

    const actionCol = table.props.columns.find((c) => c.key === 'action');
    assert.ok(actionCol);
    const actionCell = actionCol.render(null, sampleRow);
    assert.equal(actionCell.type, h.antd.Popconfirm, 'Gỡ liên kết button must be wrapped in antd.Popconfirm');
    assert.ok(String(actionCell.props.title || '').length > 0);
    assert.equal(actionCell.props.okButtonProps?.danger, true);

    // Clicking inner Button does NOT fire unlink directly
    const innerBtn = findNode(actionCell, (n) => n.type === h.antd.Button);
    assert.ok(innerBtn);
    assert.equal(innerBtn.props.onClick, undefined, 'Button inside Popconfirm must not trigger immediate unlink');
    assert.equal(calls.filter((c) => c.url === 'enterpriseAuth:unlink').length, 0);

    // Confirming Popconfirm executes unlink
    await actionCell.props.onConfirm();
    assert.equal(calls.filter((c) => c.url === 'enterpriseAuth:unlink').length, 1);

    // Form validation rules include Vietnamese message & numeric userId pattern
    const formNode = findNode(tree, (n) => n.type === h.antd.Form);
    assert.ok(formNode);
    const userIdItem = findNode(formNode, (n) => n.type === h.antd.Form.Item && n.props?.name === 'userId');
    assert.ok(userIdItem);
    assert.ok(userIdItem.props.rules.some((r) => r.pattern && r.pattern.test('123') && !r.pattern.test('abc')), 'userId rule must enforce digits');

    // Submitting link resets form fields
    await formNode.props.onFinish({ authenticator: 'native-keycloak', subject: 'sub-2', userId: '15' });
    assert.equal(calls.filter((c) => c.url === 'enterpriseAuth:link').length, 1);
    assert.equal(h.resetCalls.length, 1, 'Successful link must call form.resetFields()');
  }
});

test('MappingSettings renders warning alert when configured:false, uses non-raw-ID Selects when listLinkTargets is available, and client-v2 registers routes/settings', async () => {
  const h = createHarness();
  const api = {
    async request(req) {
      if (req.url === 'enterpriseAuth:configuration') {
        return { data: { data: { configured: false, issuer: 'http://localhost:8081/realms/lattice', clientId: 'dx-native', callback: 'http://localhost:13000/api/enterpriseAuth:callback', warning: 'Internal transport mismatch' } } };
      }
      if (req.url === 'enterpriseAuth:listMappings') {
        return { data: { data: { items: [{ id: 1, authenticator: 'native-keycloak', subject: 'sub-1', userId: 12, username: 'alice', email: 'alice@example.com', employeeName: 'Alice', organizationId: 'org-a', issuer: 'http://kc' }] } } };
      }
      if (req.url === 'enterpriseAuth:listLinkTargets') {
        return {
          data: {
            data: {
              authenticators: [{ name: 'native-keycloak', title: 'Keycloak SSO', enabled: true }],
              users: [{ id: 12, username: 'alice', email: 'alice@example.com', employeeCode: 'EMP-1', employeeName: 'Alice', organizationId: 'org-a' }],
            },
          },
        };
      }
      return { data: {} };
    },
  };
  const MappingSettings = await h.init(api);
  let tree = h.render(MappingSettings);
  await h.flushEffects();
  tree = h.render(MappingSettings);

  const warnAlerts = findAllNodes(tree, (n) => n.type === h.antd.Alert && n.props?.type === 'warning');
  assert.ok(warnAlerts.some((a) => String(a.props.description || a.props.message || '').includes('Internal transport mismatch')));

  const selects = findAllNodes(tree, (n) => n.type === h.antd.Select);
  assert.ok(selects.length >= 2, 'Expected Select controls for authenticator and userId');
  const formNode = findNode(tree, (n) => n.type === h.antd.Form);
  const userIdItem = findNode(formNode, (n) => n.type === h.antd.Form.Item && n.props?.name === 'userId');
  assert.ok(userIdItem.props.rules.some((r) => r.pattern && r.pattern.test('123') && !r.pattern.test('abc')));

  const table = findNode(tree, (n) => n.type === h.antd.Table);
  assert.ok(table.props.columns.some((c) => c.dataIndex === 'organizationId' || String(c.title).includes('Tổ chức')));

  // client-v2 registration check (without @nocobase/client dependency)
  const v2Path = path.resolve(__dirname, '../src/client-v2/index.js');
  const v2Src = readFileSync(v2Path, 'utf8');
  assert.doesNotMatch(v2Src, /['"]@nocobase\/client['"]/);
  let v2Factory;
  const defineV2 = (_name, deps, fn) => {
    assert.ok(Array.from(deps).includes('@nocobase/client-v2'));
    v2Factory = fn;
  };
  defineV2.amd = {};
  vm.runInNewContext(v2Src, {
    define: defineV2,
    window: { location: { search: '', replace() {}, assign() {} }, history: { replaceState() {} } },
    URLSearchParams,
    Error,
  });
  const v2Mod = v2Factory({ Plugin: class {}, useAPIClient: () => api }, {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (i) => [typeof i === 'function' ? i() : i, () => {}],
    useCallback: (fn) => fn,
    useRef: (i) => ({ current: i }),
    useEffect() {},
  }, h.antd);
  const v2Routes = [];
  const v2Settings = [];
  const v2Plugin = new v2Mod.default();
  v2Plugin.app = {
    router: { add: (name, cfg) => v2Routes.push({ name, ...cfg }) },
    pluginSettingsManager: { add: (name, cfg) => v2Settings.push({ name, ...cfg }) },
  };
  await v2Plugin.load();
  assert.ok(v2Routes.some((r) => r.name === 'enterprise-login' && r.path === '/enterprise-login' && r.skipAuthCheck === true));
  assert.ok(v2Settings.some((s) => s.name === 'auth.enterprise-mappings' && typeof s.Component === 'function'));
});

function createRuntimeHarness({ target = 'client', search = '', loggingOut = false, apiClient = null } = {}) {
  const statesByComponent = new Map();
  let activeStates = [];
  let stateIdx = 0;
  const effects = [];

  const React = {
    createElement: (type, props, ...children) => ({
      type,
      props: children.length ? { ...(props || {}), children: children.length === 1 ? children[0] : children } : (props || {}),
      children,
    }),
    useState(init) {
      const i = stateIdx++;
      if (!(i in activeStates)) activeStates[i] = typeof init === 'function' ? init() : init;
      const bucket = activeStates;
      return [bucket[i], (val) => { bucket[i] = typeof val === 'function' ? val(bucket[i]) : val; }];
    },
    useCallback(fn) { return fn; },
    useRef(init) {
      const i = stateIdx++;
      if (!(i in activeStates)) activeStates[i] = { current: init };
      return activeStates[i];
    },
    useEffect(fn) { effects.push(fn); },
  };

  const formObj = { resetFields() {} };
  const antd = {
    Alert: 'Alert',
    Button: 'Button',
    Descriptions: 'Descriptions',
    Form: Object.assign('Form', { Item: 'Form.Item', useForm: () => [formObj] }),
    Input: 'Input',
    Popconfirm: 'Popconfirm',
    Result: 'Result',
    Select: 'Select',
    Space: 'Space',
    Spin: 'Spin',
    Table: 'Table',
    Typography: { Title: 'Title', Text: 'Text' },
  };

  const replaceCalls = [];
  const assignCalls = [];
  const win = {
    location: {
      search,
      replace: (url) => replaceCalls.push(url),
      assign: (url) => assignCalls.push(url),
    },
    history: { replaceState() {} },
  };
  if (loggingOut) win.__ldxEnterpriseLoggingOut = true;

  const isV2 = target === 'client-v2';
  const srcPath = path.resolve(__dirname, isV2 ? '../src/client-v2/index.js' : '../src/client/index.js');
  const src = readFileSync(srcPath, 'utf8');
  if (isV2) {
    assert.doesNotMatch(src, /['"]@nocobase\/client['"]/);
  }

  let factory;
  const define = (_name, deps, fn) => {
    if (isV2) assert.ok(Array.from(deps).includes('@nocobase/client-v2'));
    factory = fn;
  };
  define.amd = {};
  vm.runInNewContext(src, { define, window: win, URLSearchParams, Error });

  const sdk = {
    Plugin: class {},
    useAPIClient: () => apiClient,
    SchemaSettings: class { constructor(cfg) { Object.assign(this, cfg); } },
    SchemaSettingsBlockTitleItem: 'TitleItem',
    useSchemaInitializerItem: () => ({}),
    useSchemaInitializer: () => ({ insert() {} }),
  };

  const mod = isV2
    ? factory(sdk, React, antd)
    : factory(sdk, React, antd, { default: class {} });

  const registeredTypes = {};
  const addedComponents = {};
  const plugin = new mod.default();
  plugin.app = {
    apiClient,
    pm: { get: () => ({ registerType: (name, cfg) => { registeredTypes[name] = cfg; } }) },
    schemaSettingsManager: { add() {} },
    addComponents: (comps) => Object.assign(addedComponents, comps),
    router: { add() {} },
    pluginSettingsManager: { add() {} },
    schemaInitializerManager: { get: () => null },
  };

  return {
    plugin,
    win,
    antd,
    replaceCalls,
    assignCalls,
    registeredTypes,
    addedComponents,
    async load() {
      await plugin.load();
    },
    renderComponent(Component, props = {}) {
      if (!statesByComponent.has(Component)) statesByComponent.set(Component, []);
      activeStates = statesByComponent.get(Component);
      stateIdx = 0;
      return Component(props);
    },
    async flushEffects() {
      const pending = effects.splice(0, effects.length);
      for (const fn of pending) fn();
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
    },
  };
}

test('LoginButton auto-redirects when autoRedirect:true, bypasses on ?local=1 / ?enterpriseError / loggingOut, with client-v2 parity', async () => {
  const autoAuth = {
    name: 'native-keycloak',
    authType: 'lattice-keycloak',
    title: 'Đăng nhập doanh nghiệp (Keycloak SSO)',
    options: { autoRedirect: true },
  };

  async function renderLoginButtonForTarget(target, opts) {
    const apiClient = {
      request: async (req) => {
        if (req.url === 'authenticators:publicList') return { data: { data: [opts.authenticator || autoAuth] } };
        return { data: {} };
      },
    };
    const rt = createRuntimeHarness({ target, search: opts.search || '', loggingOut: Boolean(opts.loggingOut), apiClient });
    await rt.load();
    let tree;
    if (target === 'client') {
      const LoginButton = rt.registeredTypes['lattice-keycloak']?.components?.SignInButton;
      assert.equal(typeof LoginButton, 'function');
      tree = rt.renderComponent(LoginButton, { authenticator: opts.authenticator || autoAuth, returnTo: opts.returnTo });
      await rt.flushEffects();
    } else {
      const Block = rt.addedComponents.EnterpriseLoginBlock;
      assert.equal(typeof Block, 'function');
      rt.renderComponent(Block);
      await rt.flushEffects();
      const blockTree = rt.renderComponent(Block);
      const loginEl = findNode(blockTree, (n) => typeof n.type === 'function');
      assert.ok(loginEl, 'Expected EnterpriseLoginBlock in client-v2 to render LoginButton');
      tree = rt.renderComponent(loginEl.type, opts.returnTo ? { ...loginEl.props, returnTo: opts.returnTo } : loginEl.props);
      await rt.flushEffects();
    }
    return { rt, tree };
  }

  for (const target of ['client', 'client-v2']) {
    // 1. autoRedirect: true with clean URL redirects via location.replace and shows Vietnamese Spin
    {
      const { rt, tree } = await renderLoginButtonForTarget(target, { search: '' });
      assert.equal(rt.replaceCalls.length, 1, `${target}: expected immediate window.location.replace`);
      const targetUrl = new URL(rt.replaceCalls[0], 'http://localhost:13000');
      assert.equal(targetUrl.pathname, '/api/enterpriseAuth:start');
      assert.equal(targetUrl.searchParams.get('authenticator'), 'native-keycloak');
      assert.equal(targetUrl.searchParams.get('returnTo'), '/admin');
      assert.equal(rt.assignCalls.length, 0);
      const spin = findNode(tree, (n) => n.type === rt.antd.Spin);
      assert.ok(spin, `${target}: expected Spin while redirecting`);
      assert.ok(JSON.stringify(tree).includes('Đang chuyển tới cổng đăng nhập doanh nghiệp...'));
    }

    // 2. ?local=1 bypasses auto-redirect and renders floating bottom-right 'Keycloak' corner button
    {
      const { rt, tree } = await renderLoginButtonForTarget(target, { search: '?local=1' });
      assert.equal(rt.replaceCalls.length, 0, `${target}: ?local=1 must bypass auto-redirect`);
      const btn = findNode(tree, (n) => n.type === rt.antd.Button);
      assert.ok(btn, `${target}: expected Button when ?local=1`);
      assert.equal(btn.props.id, 'ldx-keycloak-signin-btn');
      assert.equal(btn.props.style?.position, 'fixed');
      assert.equal(btn.props.style?.right, 20);
      assert.equal(btn.props.style?.bottom, 20);
      assert.equal(btn.props.children, 'Keycloak');
      assert.equal(findNode(tree, (n) => n.type === rt.antd.Alert), null);
      btn.props.onClick();
      assert.equal(rt.assignCalls.length, 1);
      assert.match(rt.assignCalls[0], /^\/api\/enterpriseAuth:start\?/);
    }

    // 3. window.__ldxEnterpriseLoggingOut bypasses auto-redirect
    {
      const { rt, tree } = await renderLoginButtonForTarget(target, { search: '', loggingOut: true });
      assert.equal(rt.replaceCalls.length, 0, `${target}: __ldxEnterpriseLoggingOut must bypass auto-redirect`);
      assert.ok(findNode(tree, (n) => n.type === rt.antd.Button));
    }

    // 4. ?enterpriseError=verification_failed bypasses auto-redirect and renders Vietnamese Alert
    {
      const { rt, tree } = await renderLoginButtonForTarget(target, { search: '?enterpriseError=verification_failed' });
      assert.equal(rt.replaceCalls.length, 0, `${target}: enterpriseError=verification_failed must bypass auto-redirect`);
      const alertNode = findNode(tree, (n) => n.type === rt.antd.Alert && n.props?.type === 'error');
      assert.ok(alertNode);
      assert.equal(alertNode.props.message, 'Không xác thực được tài khoản doanh nghiệp. Kiểm tra liên kết tài khoản hoặc thử lại.');
      assert.ok(findNode(tree, (n) => n.type === rt.antd.Button));
    }

    // 5. ?enterpriseError=idp_unavailable bypasses auto-redirect and renders Vietnamese IdP outage Alert
    {
      const { rt, tree } = await renderLoginButtonForTarget(target, { search: '?local=1&enterpriseError=idp_unavailable' });
      assert.equal(rt.replaceCalls.length, 0, `${target}: enterpriseError=idp_unavailable must bypass auto-redirect`);
      const alertNode = findNode(tree, (n) => n.type === rt.antd.Alert && n.props?.type === 'error');
      assert.ok(alertNode);
      assert.equal(alertNode.props.message, 'Cổng đăng nhập doanh nghiệp (Keycloak) hiện không khả dụng. Vui lòng đăng nhập bằng tài khoản Lattice nội bộ.');
      assert.ok(findNode(tree, (n) => n.type === rt.antd.Button));
    }

    // 6. ?enterpriseError=<other> bypasses auto-redirect and renders fallback Vietnamese Alert
    {
      const { rt, tree } = await renderLoginButtonForTarget(target, { search: '?enterpriseError=unknown_failure' });
      assert.equal(rt.replaceCalls.length, 0);
      const alertNode = findNode(tree, (n) => n.type === rt.antd.Alert && n.props?.type === 'error');
      assert.ok(alertNode);
      assert.equal(alertNode.props.message, 'Không thể đăng nhập qua SSO doanh nghiệp. Vui lòng thử lại hoặc đăng nhập bằng tài khoản Lattice nội bộ.');
    }

    // 7. autoRedirect: false renders primary block button without auto-redirect
    {
      const manualAuth = { ...autoAuth, options: { autoRedirect: false } };
      const { rt, tree } = await renderLoginButtonForTarget(target, { search: '', authenticator: manualAuth });
      assert.equal(rt.replaceCalls.length, 0);
      const btn = findNode(tree, (n) => n.type === rt.antd.Button);
      assert.ok(btn);
      assert.equal(btn.props.block, true);
      assert.equal(btn.props.type, 'primary');
    }

    // 8. Nested ?redirect=/signin?local=1 and ?redirect=%2Fsignin%3Flocal%3D1 bypass auto-redirect
    for (const nestedSearch of ['?redirect=/signin?local=1', '?redirect=%2Fsignin%3Flocal%3D1']) {
      const { rt, tree } = await renderLoginButtonForTarget(target, { search: nestedSearch });
      assert.equal(rt.replaceCalls.length, 0, `${target}: ${nestedSearch} must bypass auto-redirect`);
      assert.ok(findNode(tree, (n) => n.type === rt.antd.Button));
      assert.equal(findNode(tree, (n) => n.type === rt.antd.Alert), null);
    }

    // 9. Nested ?redirect=/signin?enterpriseError=idp_unavailable bypasses auto-redirect and renders Vietnamese Alert
    {
      const { rt, tree } = await renderLoginButtonForTarget(target, { search: '?redirect=/signin?enterpriseError=idp_unavailable' });
      assert.equal(rt.replaceCalls.length, 0, `${target}: nested enterpriseError=idp_unavailable must bypass auto-redirect`);
      const alertNode = findNode(tree, (n) => n.type === rt.antd.Alert && n.props?.type === 'error');
      assert.ok(alertNode);
      assert.equal(alertNode.props.message, 'Cổng đăng nhập doanh nghiệp (Keycloak) hiện không khả dụng. Vui lòng đăng nhập bằng tài khoản Lattice nội bộ.');
      assert.ok(findNode(tree, (n) => n.type === rt.antd.Button));
    }
  }
});

test('signOut wrapper wraps apiClient.auth.signOut idempotently, redirects enterprise users (even on 401), and leaves local users untouched in client and client-v2', async () => {
  for (const target of ['client', 'client-v2']) {
    // 1. Enterprise user signOut (with idempotent double load)
    {
      let activeAuthenticator = 'custom-kc';
      let origCalls = 0;
      const auth = {
        getAuthenticator: () => activeAuthenticator,
        setToken() {},
        setRole() {},
        setAuthenticator() {},
        async signOut() {
          origCalls += 1;
          return { data: { data: { ok: true } } };
        },
      };
      const apiClient = {
        auth,
        request: async (req) => {
          if (req.url === 'authenticators:publicList') {
            return { data: { data: [{ name: 'custom-kc', authType: 'lattice-keycloak' }, { name: 'password', authType: 'password' }] } };
          }
          return { data: {} };
        },
      };
      const rt = createRuntimeHarness({ target, apiClient });
      await rt.load();
      await rt.load(); // idempotent guard check

      const res = await apiClient.auth.signOut();
      assert.equal(origCalls, 1, `${target}: signOut must not be double-wrapped across repeated load() calls`);
      assert.equal(rt.win.__ldxEnterpriseLoggingOut, true);
      const expectedLogoutUrl = '/api/enterpriseAuth:logout?authenticator=custom-kc';
      assert.equal(res.data.data.redirect, expectedLogoutUrl);
      assert.equal(res.data.data.redirectUrl, expectedLogoutUrl);
      assert.deepEqual(rt.replaceCalls, [expectedLogoutUrl]);
    }

    // 2. Rejected origSignOut (e.g. 401) clears local auth state and still redirects enterprise user
    {
      let tokenCleared = false;
      let roleCleared = false;
      let authCleared = false;
      const auth = {
        authenticator: 'native-keycloak',
        setToken: (v) => { if (v === null) tokenCleared = true; },
        setRole: (v) => { if (v === null) roleCleared = true; },
        setAuthenticator: (v) => { if (v === null) authCleared = true; },
        async signOut() {
          const err = new Error('Unauthorized');
          err.status = 401;
          throw err;
        },
      };
      const apiClient = {
        auth,
        request: async (req) => {
          if (req.url === 'authenticators:publicList') {
            return { data: { data: [{ name: 'native-keycloak', authType: 'lattice-keycloak' }] } };
          }
          return { data: {} };
        },
      };
      const rt = createRuntimeHarness({ target, apiClient });
      await rt.load();

      const res = await apiClient.auth.signOut();
      assert.equal(tokenCleared, true, `${target}: expected setToken(null) on rejected signOut`);
      assert.equal(roleCleared, true, `${target}: expected setRole(null) on rejected signOut`);
      assert.equal(authCleared, true, `${target}: expected setAuthenticator(null) on rejected signOut`);
      assert.equal(rt.win.__ldxEnterpriseLoggingOut, true);
      const expectedLogoutUrl = '/api/enterpriseAuth:logout?authenticator=native-keycloak';
      assert.equal(res.data.data.redirect, expectedLogoutUrl);
      assert.equal(res.data.data.redirectUrl, expectedLogoutUrl);
      assert.deepEqual(rt.replaceCalls, [expectedLogoutUrl]);
    }

    // 3. Local user (password authenticator) is left untouched
    {
      let origCalls = 0;
      const localResult = { data: { data: { redirectUrl: '/signin' } } };
      const auth = {
        getAuthenticator: () => 'password',
        async signOut() {
          origCalls += 1;
          return localResult;
        },
      };
      const apiClient = {
        auth,
        request: async (req) => {
          if (req.url === 'authenticators:publicList') {
            return { data: { data: [{ name: 'native-keycloak', authType: 'lattice-keycloak' }, { name: 'password', authType: 'password' }] } };
          }
          return { data: {} };
        },
      };
      const rt = createRuntimeHarness({ target, apiClient });
      await rt.load();

      const res = await apiClient.auth.signOut();
      assert.equal(origCalls, 1);
      assert.equal(res, localResult);
      assert.equal(res.data.data.redirect, undefined);
      assert.equal(res.data.data.redirectUrl, '/signin');
      assert.equal(rt.win.__ldxEnterpriseLoggingOut, undefined);
      assert.deepEqual(rt.replaceCalls, []);
    }
  }

  // 4. client-v2 load() safely handles missing apiClient.auth.signOut
  {
    const rt = createRuntimeHarness({ target: 'client-v2', apiClient: null });
    await rt.load();
    assert.ok(rt.addedComponents.EnterpriseLoginBlock);
  }
});
