/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
(function (factory) {
  if (typeof define === 'function' && define.amd) {
    define('@latticedx/plugin-lattice-foundation', ['@nocobase/client', 'react', 'antd', '@nocobase/client-v2', 'react-router-dom', '@nocobase/flow-engine', '@ant-design/icons'], factory);
  } else if (typeof module === 'object' && module.exports) {
    let icons;
    try { icons = require('@ant-design/icons'); } catch { icons = undefined; }
    module.exports = factory(require('@nocobase/client'), require('react'), require('antd'), require('@nocobase/client-v2'), require('react-router-dom'), require('@nocobase/flow-engine'), icons);
  }
})(function (client, React, antd, clientV2, router, flow, icons) {
  'use strict';
  const actions = require('./actions');
  const {createWorkspaceComponent} = require('./workspace');
  const {createWorkspaceApi} = require('./workspace-api');
  const {createSystemScreens}=require('./system-studio');
  const {createEnterpriseConsole}=require('./enterprise-console');
  const {createBlockComponents} = require('./blocks');
  const {createApplicationRuntime} = require('./application-runtime');
  const {registerApplicationViews} = require('../applications/views');
  const {defaultContracts}=require('../shared/contracts');
  const {createNativeBuilderNavigation}=require('./native-builder-navigation');
  const {createNativePortalManager, resolveLegacyMobileRedirect}=require('./native-portal-manager');
  const {createIncidentEvidence}=require('./native-incident-evidence');
  const {createBrandLogo, registerSignInLogo, installSignInApiGuards}=require('./native-branding');
  const {createNotificationBellProvider}=require('./notification-bell');
  const {ensureSwissPrecisionTheme}=require('./dxos-swiss-theme');
  function useLatticeFormAction(manifest, blockId) {
    const apiClient = client.useAPIClient();
    const sharedApi = React.useMemo(() => createWorkspaceApi({apiClient}), [apiClient]);
    const controller = React.useMemo(() => actions.createFormActions({apiClient:sharedApi, manifest, blockId}), [sharedApi, manifest, blockId]);
    const [state, setState] = React.useState({loading: false, error: null, result: null});
    const submit = React.useCallback(async values => {
      if (controller.pending) throw new actions.FormActionError('BUSY', 'Yêu cầu đang được xử lý.');
      setState({loading: true, error: null, result: null});
      try {const result = await controller.submit(values); setState({loading: false, error: null, result}); return result;}
      catch (error) {setState({loading: false, error, result: null}); throw error;}
    }, [controller]);
    return {...state, submit, transition: controller.transition};
  }
  function resolveLegacyTrackRedirect(winLike) {
    if (!winLike || winLike.__nocobase_app_client_entry_mode__ !== 'legacy-default') return null;
    const loc = winLike.location;
    if (!loc) return null;
    const pathname = String(loc.pathname || '');
    if (!pathname || pathname === '/mobile' || pathname.startsWith('/mobile/') || pathname.startsWith('/v/')) {
      return null;
    }
    if (pathname === '/track' || pathname.startsWith('/track/')) {
      return `/v${pathname}${loc.search || ''}${loc.hash || ''}`;
    }
    return null;
  }
  function resolveLegacyFormRedirect(winLike) {
    if (!winLike || winLike.__nocobase_app_client_entry_mode__ !== 'legacy-default') return null;
    const loc = winLike.location;
    if (!loc) return null;
    const pathname = String(loc.pathname || '');
    if (!pathname || pathname === '/mobile' || pathname.startsWith('/mobile/') || pathname.startsWith('/v/')) {
      return null;
    }
    if (pathname === '/form' || pathname.startsWith('/form/')) {
      return `/v${pathname}${loc.search || ''}${loc.hash || ''}`;
    }
    return null;
  }

  const SETTING_TITLE_TEMPLATE_RE = /^\s*\{\{\s*t\(\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)')\s*(?:,\s*\{([^}]*)\}\s*)?\)\s*\}\}\s*$/;
  const SETTING_TITLE_EMBEDDED_RE = /\{\{\s*t\(\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)')\s*(?:,\s*\{([^}]*)\}\s*)?\)\s*\}\}/g;
  const SETTING_TITLE_NS_RE = /(?:^|[,{\s])(?:"ns"|'ns'|ns)\s*:\s*(?:"([^"\\]*(?:\\.[^"\\]*)*)"|'([^'\\]*(?:\\.[^'\\]*)*)')/;
  const wrappedPluginSettingsManagers = new WeakSet();

  const HIDDEN_SETTINGS_NAMES = new Set([
    'api-documentation',
    'api-doc',
    'ai',
    'ai-employees',
    'notification-manager',
    'theme-editor',
    'ui-templates',
    'routes',
    'verification',
    'dxos-flow-studio',
  ]);

  const PINNED_SETTINGS_ORDER = Object.freeze({
    'dxos-studio': 10,
    'dxos-ai': 20,
    'dxos-para': 30,
  });

  const SETTINGS_TITLE_VI_MAP = Object.freeze({
    'dxos-studio': 'DX-OS Studio',
    'dxos-ai': 'Trợ lý AI & MCP',
    'dxos-para': 'Kho P.A.R.A. & OCR',
    'data-source-manager': 'Nguồn dữ liệu',
    'users-permissions': 'Người dùng & Phân quyền',
    workflow: 'Quy trình',
    'multi-portal': 'Multi-Portal',
    'file-manager': 'Quản lý tệp',
    auth: 'Xác thực',
    security: 'Bảo mật',
    'api-keys': 'Khóa API',
    environment: 'Biến môi trường',
    'environment-variables': 'Biến môi trường',
    backups: 'Sao lưu & Khôi phục',
    'backup-restore': 'Sao lưu & Khôi phục',
    'backup-manager': 'Sao lưu & Khôi phục',
    logger: 'Nhật ký hệ thống',
    'plugin-manager': 'Quản lý plugin',
    'system-settings': 'Cài đặt hệ thống',
    'license-settings': 'Cài đặt giấy phép',
    localization: 'Bản địa hóa',
    mobile: 'Di động',
    map: 'Bản đồ',
    'public-forms': 'Biểu mẫu công khai',
    'multi-app-manager': 'Quản lý đa ứng dụng',
  });

  function unescapeQuotedTitle(raw) {
    return String(raw).replace(/\\(["'\\])/g, '$1');
  }

  function translateSettingKey(rawKey, optsRaw, app) {
    const key = unescapeQuotedTitle(rawKey);
    let ns = null;
    if (typeof optsRaw === 'string' && optsRaw) {
      const nsMatch = SETTING_TITLE_NS_RE.exec(optsRaw);
      const rawNs = nsMatch ? (nsMatch[1] ?? nsMatch[2]) : null;
      if (rawNs) ns = unescapeQuotedTitle(rawNs);
    }
    const i18n = app?.i18n;
    const tFn = typeof i18n?.t === 'function' ? i18n.t.bind(i18n) : null;
    const isUsable = (val) => typeof val === 'string' && val.trim() !== '' && !/\{\{\s*t\(/.test(val);
    if (tFn) {
      if (ns) {
        try {
          const translated = tFn(key, { ns });
          if (isUsable(translated) && translated !== key) return translated;
          try {
            const fallback = tFn(key);
            if (isUsable(fallback) && fallback !== key) return fallback;
          } catch {}
          if (isUsable(translated)) return translated;
        } catch {
          try {
            const fallback = tFn(key);
            if (isUsable(fallback)) return fallback;
          } catch {}
        }
      } else {
        try {
          const translated = tFn(key);
          if (isUsable(translated)) return translated;
        } catch {}
      }
    }
    return key;
  }

  function resolvePluginSettingTitle(rawTitle, app) {
    if (typeof rawTitle !== 'string' || !rawTitle.includes('{{')) return rawTitle;
    const exact = SETTING_TITLE_TEMPLATE_RE.exec(rawTitle);
    if (exact) {
      return translateSettingKey(exact[1] ?? exact[2] ?? '', exact[3], app);
    }
    if (!/\{\{\s*t\(/.test(rawTitle)) return rawTitle;
    return rawTitle.replace(SETTING_TITLE_EMBEDDED_RE, (_full, dq, sq, optsRaw) => (
      translateSettingKey(dq ?? sq ?? '', optsRaw, app)
    ));
  }

  function cloneWithOverrides(entry, overrides) {
    const proto = Object.getPrototypeOf(entry);
    return proto && proto !== Object.prototype
      ? Object.assign(Object.create(proto), entry, overrides)
      : { ...entry, ...overrides };
  }

  function normalizeSettingEntry(entry, app, { applyViMap = false, markHidden = false } = {}, seen = new WeakSet()) {
    if (!entry || typeof entry !== 'object') return entry;
    if (entry.$$typeof) return entry;
    if (Array.isArray(entry)) return entry.map((item) => normalizeSettingEntry(item, app, { applyViMap, markHidden }, seen));
    if (seen.has(entry)) return entry;
    seen.add(entry);

    const hasRawTitle = typeof entry.title === 'string' && entry.title.includes('{{');
    const hasRawLabel = typeof entry.label === 'string' && entry.label.includes('{{');
    const viOverride = applyViMap && typeof entry.name === 'string' && Object.hasOwn(SETTINGS_TITLE_VI_MAP, entry.name)
      ? SETTINGS_TITLE_VI_MAP[entry.name]
      : null;
    const isReactTitle = Boolean(entry.title && typeof entry.title === 'object' && entry.title.$$typeof);
    const isReactLabel = Boolean(entry.label && typeof entry.label === 'object' && entry.label.$$typeof);
    const isHiddenName = typeof entry.name === 'string' && HIDDEN_SETTINGS_NAMES.has(entry.name);

    let childrenChanged = false;
    let nextChildren = entry.children;
    if (Array.isArray(entry.children)) {
      nextChildren = entry.children.map((child) => {
        const normalized = normalizeSettingEntry(child, app, { applyViMap, markHidden }, seen);
        if (normalized !== child) childrenChanged = true;
        return normalized;
      });
    }

    let nextTitle = hasRawTitle ? resolvePluginSettingTitle(entry.title, app) : entry.title;
    if (viOverride && !isReactTitle) {
      nextTitle = viOverride;
    }

    let nextLabel = entry.label !== undefined
      ? (hasRawLabel ? resolvePluginSettingTitle(entry.label, app) : entry.label)
      : nextTitle;
    if (viOverride && !isReactLabel && (entry.label !== undefined || hasRawTitle || nextTitle !== entry.title)) {
      nextLabel = viOverride;
    }

    const shouldMarkHidden = Boolean(markHidden && (isHiddenName || entry.hidden === true));
    let groupHiddenByChildren = false;
    if (markHidden && Array.isArray(nextChildren)) {
      const hasOwnDestination = Boolean(
        entry.path || entry.link || entry.componentLoader || (entry.Component && entry.Component !== router?.Outlet),
      );
      if (!hasOwnDestination && nextChildren.every((child) => child && child.hidden === true)) {
        groupHiddenByChildren = true;
      }
    }

    const pinSort = !shouldMarkHidden && !groupHiddenByChildren && applyViMap && typeof entry.name === 'string' && Object.hasOwn(PINNED_SETTINGS_ORDER, entry.name)
      ? PINNED_SETTINGS_ORDER[entry.name]
      : null;

    const overrides = {};
    let changed = false;
    if (nextTitle !== entry.title) {
      overrides.title = nextTitle;
      changed = true;
    }
    if (entry.label !== undefined) {
      if (nextLabel !== entry.label) {
        overrides.label = nextLabel;
        changed = true;
      }
    } else if (hasRawTitle || (viOverride && !isReactTitle && nextTitle !== entry.title)) {
      overrides.label = nextTitle;
      changed = true;
    }
    if (childrenChanged) {
      overrides.children = nextChildren;
      changed = true;
    }
    if (shouldMarkHidden || groupHiddenByChildren) {
      if (entry.hidden !== true) {
        overrides.hidden = true;
        changed = true;
      }
      if (entry.isPinned !== false) {
        overrides.isPinned = false;
        changed = true;
      }
    } else if (pinSort !== null) {
      if (entry.isPinned !== true) {
        overrides.isPinned = true;
        changed = true;
      }
      if (entry.sort !== pinSort) {
        overrides.sort = pinSort;
        changed = true;
      }
    }

    return changed ? cloneWithOverrides(entry, overrides) : entry;
  }

  function filterCuratedEntries(items) {
    const out = [];
    for (const entry of Array.isArray(items) ? items : []) {
      if (!entry || typeof entry !== 'object') continue;
      if (entry.hidden === true || (typeof entry.name === 'string' && HIDDEN_SETTINGS_NAMES.has(entry.name))) {
        continue;
      }
      if (Array.isArray(entry.children)) {
        const filteredChildren = filterCuratedEntries(entry.children);
        const hasOwnDestination = Boolean(
          entry.path || entry.link || entry.componentLoader || (entry.Component && entry.Component !== router?.Outlet),
        );
        if (filteredChildren.length === 0 && !hasOwnDestination) {
          continue;
        }
        if (filteredChildren.length !== entry.children.length) {
          out.push(cloneWithOverrides(entry, { children: filteredChildren.length ? filteredChildren : undefined }));
          continue;
        }
      }
      out.push(entry);
    }
    return out;
  }

  function curatePluginSettingsList(items, app, { filterAuth = true, markHidden = false } = {}) {
    if (!Array.isArray(items)) return items;
    const filtered = filterAuth !== false ? filterCuratedEntries(items) : items;
    const normalized = filtered.map((entry) => normalizeSettingEntry(entry, app, { applyViMap: true, markHidden }));
    const pinned = [];
    const rest = [];
    for (const entry of normalized) {
      if (
        entry
        && typeof entry.name === 'string'
        && Object.hasOwn(PINNED_SETTINGS_ORDER, entry.name)
        && !(markHidden && entry.hidden === true)
      ) {
        pinned.push(entry);
      } else {
        rest.push(entry);
      }
    }
    if (!pinned.length) return rest;
    pinned.sort((a, b) => PINNED_SETTINGS_ORDER[a.name] - PINNED_SETTINGS_ORDER[b.name]);
    return [...pinned, ...rest];
  }

  function installPluginSettingsTitleResolver(app) {
    const psm = app?.pluginSettingsManager;
    if (!psm || typeof psm !== 'object') return false;
    if (wrappedPluginSettingsManagers.has(psm)) return true;
    wrappedPluginSettingsManagers.add(psm);

    if (typeof psm.getList === 'function') {
      const origGetList = psm.getList;
      try {
        psm.getList = function wrappedPluginSettingsGetList(...args) {
          const result = origGetList.apply(this || psm, args);
          if (!Array.isArray(result)) return result;
          const hasFilterArg = args.length > 0 && args[0] !== undefined;
          const filterAuth = hasFilterArg ? args[0] !== false : false;
          const markHidden = !hasFilterArg;
          return curatePluginSettingsList(result, app, { filterAuth, markHidden });
        };
      } catch {}
    }
    for (const methodName of ['get', 'getSetting']) {
      if (typeof psm[methodName] === 'function') {
        const origMethod = psm[methodName];
        try {
          psm[methodName] = function wrappedPluginSettingsGet(...args) {
            const result = origMethod.apply(this || psm, args);
            return result && typeof result === 'object' ? normalizeSettingEntry(result, app, { applyViMap: false }) : result;
          };
        } catch {}
      }
    }
    return true;
  }

  class LatticeFoundationClient extends client.Plugin {
    async load() {
      const mobileV2Dest = resolveLegacyMobileRedirect(typeof window !== 'undefined' ? window : null, this.app);
      if (mobileV2Dest && typeof window?.location?.replace === 'function') {
        window.location.replace(mobileV2Dest);
        return;
      }
      const trackV2Dest = resolveLegacyTrackRedirect(typeof window !== 'undefined' ? window : null);
      if (trackV2Dest && typeof window?.location?.replace === 'function') {
        window.location.replace(trackV2Dest);
        return;
      }
      const formV2Dest = resolveLegacyFormRedirect(typeof window !== 'undefined' ? window : null);
      if (formV2Dest && typeof window?.location?.replace === 'function') {
        window.location.replace(formV2Dest);
        return;
      }
      const BrandLogo=createBrandLogo(client,React);
      ensureSwissPrecisionTheme();
      installSignInApiGuards(this.app);
      registerSignInLogo(this.app,React,BrandLogo);
      try {
        const { getOrCreateSseHub } = require('./sse-hub');
        const sseWin = typeof window !== 'undefined' ? window : null;
        getOrCreateSseHub(sseWin)?.configureCoordinator?.({ app: this.app, antd, win: sseWin });
      } catch {}
      const portalManager=createNativePortalManager(client,React,antd,this.app,router,icons,{clientV2});
      await portalManager?.preloadPortals?.();
      const BuilderAdminLayout=createNativeBuilderNavigation(client,React,antd,this.app,{clientV2,router,flow,BrandLogo,portalManager});
      if (BuilderAdminLayout) this.app.addComponents({AdminLayout:BuilderAdminLayout});
      const NotificationBellProvider=createNotificationBellProvider(client,React,antd,this.app,{hasTopbar:Boolean(portalManager?.hasTopbarNotificationBell)});
      if (NotificationBellProvider && typeof this.app.use === 'function') {
        this.app.use(NotificationBellProvider);
      }
      if (typeof clientV2?.ACLRolesCheckProvider === 'function' && typeof this.app.use === 'function') {
        this.app.use(clientV2.ACLRolesCheckProvider);
      }
      const SettingsTopbar = this.app.flowEngine?.getModelClass?.('PluginSettingsTopbarActionModel');
      if (SettingsTopbar?.prototype && !SettingsTopbar.prototype.aclSnippet) SettingsTopbar.prototype.aclSnippet = 'pm';
      const secSetting = this.app.pluginSettingsManager?.get?.('security');
      if (secSetting && !secSetting.aclSnippet) secSetting.aclSnippet = 'pm.security';
      this.app?.i18n?.addResources?.('vi-VN', 'translation', { 'Plugin manager': 'Quản lý plugin' });
      this.app?.i18n?.addResources?.('vi', 'translation', { 'Plugin manager': 'Quản lý plugin' });
      installPluginSettingsTitleResolver(this.app);
      if (typeof clientV2?.UserCenterActionItemModel === 'function' && typeof this.app.flowEngine?.registerModels === 'function' && !this.app.flowEngine.getModelClass?.('SignOutItemModel')) {
        class LatticeSignOutUserCenterItemModel extends clientV2.UserCenterActionItemModel {
          constructor(...args) { super(...args); this.label = 'Sign out'; this.section = 'danger'; this.sort = 100; this.danger = true; }
          async onClick() {
            let redirectUrl = this.context?.app?.getRouteUrl?.('/signin') || '/signin';
            try {
              const res = await this.context?.app?.apiClient?.auth?.signOut?.();
              redirectUrl = res?.data?.data?.redirectUrl || redirectUrl;
            } catch {}
            if (typeof window !== 'undefined' && window.location) window.location.assign(redirectUrl);
          }
        }
        LatticeSignOutUserCenterItemModel.itemId = 'lattice-sign-out';
        this.app.flowEngine.registerModels({ LatticeSignOutUserCenterItemModel });
      }
      portalManager?.ensureLayoutModelsReady?.();
      this.app.addScopes({useLatticeFormAction});
      const blocks=createBlockComponents(client,React,antd);
      this.app.addComponents({LatticeIncidentEvidence:createIncidentEvidence(client,React,antd)});
      class LatticeFormBlockModel extends clientV2.BlockModel {
        renderComponent(){return React.createElement(blocks.ConfiguredBlock,{...this.props,expectedType:'form'});}
      }
      class LatticeListBlockModel extends clientV2.BlockModel {
        renderComponent(){return React.createElement(blocks.ConfiguredBlock,{...this.props,expectedType:'list'});}
      }
      class LatticeTaskInboxBlockModel extends clientV2.BlockModel {
        renderComponent(){return React.createElement(blocks.ConfiguredBlock,{...this.props,expectedType:'task-inbox'});}
      }
      class LatticeApprovalBlockModel extends clientV2.BlockModel {
        renderComponent(){return React.createElement(blocks.ConfiguredBlock,{...this.props,expectedType:'approval'});}
      }
      class LatticeAttachmentBlockModel extends clientV2.BlockModel {
        renderComponent(){return React.createElement(blocks.ConfiguredBlock,{...this.props,expectedType:'attachment'});}
      }
      class LatticeActivityTimelineBlockModel extends clientV2.BlockModel {
        renderComponent(){return React.createElement(blocks.ConfiguredBlock,{...this.props,expectedType:'activity-timeline'});}
      }
      class LatticeContextEntityBlockModel extends clientV2.BlockModel {
        renderComponent(){return React.createElement(blocks.ConfiguredBlock,{...this.props,expectedType:'context-entity'});}
      }
      class LatticeWorkflowFormBlockModel extends clientV2.BlockModel {
        renderComponent(){return React.createElement(blocks.ConfiguredBlock,{...this.props,expectedType:'workflow-form'});}
      }
      for(const [Model,type,label] of [[LatticeFormBlockModel,'form','Lattice Form'],[LatticeListBlockModel,'list','Lattice Danh sách'],[LatticeTaskInboxBlockModel,'task-inbox','Lattice Task Inbox'],[LatticeApprovalBlockModel,'approval','Lattice Approval'],[LatticeAttachmentBlockModel,'attachment','Lattice Attachment'],[LatticeActivityTimelineBlockModel,'activity-timeline','Lattice Activity Timeline'],[LatticeContextEntityBlockModel,'context-entity','Lattice Context Entity'],[LatticeWorkflowFormBlockModel,'workflow-form','Lattice Workflow Form']]){
        Model.define({label});
        Model.registerFlow({key:'latticeBinding',title:'Cấu hình Lattice',on:'beforeRender',steps:{binding:{
          title:'Chọn ứng dụng và block',defaultParams:{binding:''},
          async uiSchema(ctx){
            const response=await ctx.api.request({url:'latticeApps:list',method:'get'});
            const apps=response.data.data.items;
            return {binding:{type:'string',title:'Ứng dụng và block',required:true,'x-decorator':'FormItem','x-component':'Select',enum:
              apps.flatMap(app=>app.blocks.filter(b=>b.type===type).map(b=>({label:app.name+' — '+b.title,value:app.id+':'+b.id})))},...(['attachment','activity-timeline','context-entity','workflow-form'].includes(type)?{contextId:{type:'string',title:'ID hồ sơ / quy trình (tùy chọn)', 'x-decorator':'FormItem','x-component':'Input'}}:{})};
          },
          handler(ctx,params){const [manifestId,blockId]=typeof params.binding==='string'?params.binding.split(':'):[];ctx.model.setProps({manifestId,blockId,...(['attachment','activity-timeline','context-entity','workflow-form'].includes(type)?{contextId:params.contextId||''}:{})});},
        }}});
      }
      this.flowEngine.registerModels({LatticeFormBlockModel,LatticeListBlockModel,LatticeTaskInboxBlockModel,LatticeApprovalBlockModel,LatticeAttachmentBlockModel,LatticeActivityTimelineBlockModel,LatticeContextEntityBlockModel,LatticeWorkflowFormBlockModel});
      this.app.addComponents({LatticeFormBlock:blocks.FormBlock,LatticeListBlock:blocks.ListBlock,LatticeConfiguredBlock:blocks.ConfiguredBlock,LatticeBlockInitializer:blocks.Initializer});
      const registerBlocks=()=>{
        for (const name of ['page:addBlock','RecordBlockInitializers']) {
          const initializer=this.app.schemaInitializerManager.get(name);
          if (initializer) {
            initializer.add('otherBlocks.latticeForm',{type:'item',title:'Lattice Form',Component:blocks.Initializer,blockType:'form'});
            initializer.add('otherBlocks.latticeList',{type:'item',title:'Lattice Danh sách',Component:blocks.Initializer,blockType:'list'});
            initializer.add('otherBlocks.latticeTaskInbox',{type:'item',title:'Lattice Task Inbox',Component:blocks.Initializer,blockType:'task-inbox'});
            initializer.add('otherBlocks.latticeApproval',{type:'item',title:'Lattice Approval',Component:blocks.Initializer,blockType:'approval'});
            initializer.add('otherBlocks.latticeAttachment',{type:'item',title:'Lattice Attachment',Component:blocks.Initializer,blockType:'attachment'});
            initializer.add('otherBlocks.latticeWorkflowForm',{type:'item',title:'Lattice Workflow Form',Component:blocks.Initializer,blockType:'workflow-form'});
            initializer.add('otherBlocks.latticeContext',{type:'item',title:'Lattice Context Entity',Component:blocks.Initializer,blockType:'context-entity'});
            initializer.add('otherBlocks.latticeTimeline',{type:'item',title:'Lattice Activity Timeline',Component:blocks.Initializer,blockType:'activity-timeline'});
          }
        }
      };
      registerBlocks();
      this.app.use(props=>{
        React.useEffect(registerBlocks,[]);
        return React.createElement(client.SchemaComponentOptions,{components:{LatticeFormBlock:blocks.FormBlock,LatticeListBlock:blocks.ListBlock,LatticeConfiguredBlock:blocks.ConfiguredBlock,LatticeBlockInitializer:blocks.Initializer}},props.children);
      });
      const runtime=createApplicationRuntime(React,blocks);
      registerApplicationViews(runtime,React);
      this.app.latticeRuntime=runtime;
      this.app.latticeContracts=defaultContracts;
      const Workspace = createWorkspaceComponent(client,React,runtime);
      this.app.router.add('lattice-workspace',{path:'/lattice',Component:Workspace});
      const {Studio,SystemRuntime}=createSystemScreens(client,React);
      this.app.router.add('lattice-console',{path:'/lattice/console',Component:createEnterpriseConsole(client,React)});
      this.app.router.add('lattice-studio',{path:'/lattice/studio',Component:Studio});
      this.app.router.add('lattice-systems',{path:'/lattice/systems',Component:SystemRuntime});
      this.app.router.add('lattice-system-runtime',{path:'/lattice/systems/:systemId/:version',Component:SystemRuntime});
      this.app.router.add('lattice-application',{path:'/lattice/apps/:applicationId',Component:Workspace});
      if (typeof window !== 'undefined' && window.__nocobase_app_client_entry_mode__ === 'legacy-default' && !this.app.layoutManager?.hasLayout?.('mobile') && typeof this.app.router?.add === 'function') {
        const MobileV2Redirect = () => {
          React.useEffect(() => {
            const dest = resolveLegacyMobileRedirect(window, this.app);
            if (dest && typeof window?.location?.replace === 'function') window.location.replace(dest);
          }, []);
          return React.createElement('div', { role: 'status', style: { padding: 32, textAlign: 'center', color: '#64748b' } }, 'Đang chuyển đến Cổng Di động...');
        };
        this.app.router.add('lattice-mobile-v2', { path: '/mobile', Component: MobileV2Redirect, skipAuthCheck: true });
        this.app.router.add('lattice-mobile-v2-sub', { path: '/mobile/*', Component: MobileV2Redirect, skipAuthCheck: true });
      }
      if (typeof window !== 'undefined' && window.__nocobase_app_client_entry_mode__ === 'legacy-default' && typeof this.app.router?.add === 'function') {
        const TrackV2Redirect = () => {
          React.useEffect(() => {
            const dest = resolveLegacyTrackRedirect(window);
            if (dest && typeof window?.location?.replace === 'function') window.location.replace(dest);
          }, []);
          return React.createElement('div', { role: 'status', style: { padding: 32, textAlign: 'center', color: '#64748b' } }, 'Đang chuyển đến Trang Tra cứu Vận đơn...');
        };
        this.app.router.add('lattice-track-v2', { path: '/track/:code', Component: TrackV2Redirect, skipAuthCheck: true });
        this.app.router.add('lattice-track-v2-root', { path: '/track', Component: TrackV2Redirect, skipAuthCheck: true });
        const FormV2Redirect = () => {
          React.useEffect(() => {
            const dest = resolveLegacyFormRedirect(window);
            if (dest && typeof window?.location?.replace === 'function') window.location.replace(dest);
          }, []);
          return React.createElement('div', { role: 'status', style: { padding: 32, textAlign: 'center', color: '#64748b' } }, 'Đang chuyển đến Biểu mẫu Công khai...');
        };
        this.app.router.add('lattice-form-v2', { path: '/form/:slug', Component: FormV2Redirect, skipAuthCheck: true });
        this.app.router.add('lattice-form-v2-root', { path: '/form', Component: FormV2Redirect, skipAuthCheck: true });
      }
      const returnTo = sessionStorage.getItem('lattice:return-to');
      if (returnTo && window.location.pathname.startsWith('/admin')) {
        sessionStorage.removeItem('lattice:return-to');
        const safe=require('./console-model').safeReturnTo(returnTo);if(safe)window.location.replace(safe);
      }
    }
  }
  return {__esModule: true, default: LatticeFoundationClient, useLatticeFormAction, createWorkspaceApi, resolvePluginSettingTitle, installPluginSettingsTitleResolver, curatePluginSettingsList, HIDDEN_SETTINGS_NAMES, SETTINGS_TITLE_VI_MAP, ensureSwissPrecisionTheme, ...actions};
});
