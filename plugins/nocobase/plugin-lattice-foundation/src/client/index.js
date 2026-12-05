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

  function installPluginSettingsTitleResolver(app) {
    const psm = app?.pluginSettingsManager;
    if (!psm || typeof psm !== 'object') return false;
    if (wrappedPluginSettingsManagers.has(psm)) return true;
    wrappedPluginSettingsManagers.add(psm);

    const normalizeEntry = (entry, seen = new WeakSet()) => {
      if (!entry || typeof entry !== 'object') return entry;
      if (entry.$$typeof) return entry;
      if (Array.isArray(entry)) return entry.map((item) => normalizeEntry(item, seen));
      if (seen.has(entry)) return entry;
      seen.add(entry);

      const hasRawTitle = typeof entry.title === 'string' && entry.title.includes('{{');
      const hasRawLabel = typeof entry.label === 'string' && entry.label.includes('{{');
      let childrenChanged = false;
      let nextChildren = entry.children;
      if (Array.isArray(entry.children)) {
        nextChildren = entry.children.map((child) => {
          const normalized = normalizeEntry(child, seen);
          if (normalized !== child) childrenChanged = true;
          return normalized;
        });
      }
      if (!hasRawTitle && !hasRawLabel && !childrenChanged) {
        return entry;
      }

      const nextTitle = hasRawTitle ? resolvePluginSettingTitle(entry.title, app) : entry.title;
      const nextLabel = entry.label !== undefined
        ? (hasRawLabel ? resolvePluginSettingTitle(entry.label, app) : entry.label)
        : nextTitle;

      const overrides = {};
      if (hasRawTitle) overrides.title = nextTitle;
      if (entry.label !== undefined) {
        if (hasRawLabel) overrides.label = nextLabel;
      } else if (hasRawTitle) {
        overrides.label = nextTitle;
      }
      if (childrenChanged) overrides.children = nextChildren;

      const proto = Object.getPrototypeOf(entry);
      return proto && proto !== Object.prototype
        ? Object.assign(Object.create(proto), entry, overrides)
        : { ...entry, ...overrides };
    };

    if (typeof psm.getList === 'function') {
      const origGetList = psm.getList;
      try {
        psm.getList = function wrappedPluginSettingsGetList(...args) {
          const result = origGetList.apply(this || psm, args);
          return Array.isArray(result) ? result.map((entry) => normalizeEntry(entry)) : result;
        };
      } catch {}
    }
    for (const methodName of ['get', 'getSetting']) {
      if (typeof psm[methodName] === 'function') {
        const origMethod = psm[methodName];
        try {
          psm[methodName] = function wrappedPluginSettingsGet(...args) {
            const result = origMethod.apply(this || psm, args);
            return result && typeof result === 'object' ? normalizeEntry(result) : result;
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
  return {__esModule: true, default: LatticeFoundationClient, useLatticeFormAction, createWorkspaceApi, resolvePluginSettingTitle, installPluginSettingsTitleResolver, ensureSwissPrecisionTheme, ...actions};
});
