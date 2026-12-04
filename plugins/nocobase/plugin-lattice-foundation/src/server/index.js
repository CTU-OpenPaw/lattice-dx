/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
const { Plugin, Gateway } = require('@nocobase/server');
const { seedFoundation } = require('./seed');
const { installIncidentManagerActionGrants } = require('./native-roles');
const {createApplicationCatalog}=require('../shared/application-catalog');
const {registerSampleApplications}=require('../applications/catalog');
const {defaultContracts}=require('../shared/contracts');
const {registerNativeResource}=require('./native-resource');
const {registerNativeRequestAttachments}=require('./native-request-attachments');
const {createNativeSharedFiles}=require('./native-shared-files');
const schemas=require('./schema');
const {createNativeScopeMiddleware}=require('./native-scope');
const {registerNativeIdentityHooks}=require('./native-identity-hooks');
const {registerContextHooks}=require('./native-context');
const {registerContextResource}=require('./native-context-delivery');
const {registerNativeIntegrations}=require('./native-integrations');
const {registerNativePortals, createPortalOrgScopeMiddleware}=require('./native-portals');
const {registerChatterResource}=require('./record-chatter');
const {registerVoucherLifecycleResource}=require('./voucher-lifecycle');
const {registerNotificationCenter}=require('./notification-center');
const {registerSlaEngine}=require('./sla-engine');
const {registerObservability}=require('./observability');
const {
  createOtelExporter,
  recordGenAiSpan,
  startGenAiSpan,
  persistGenAiTrace,
  listGenAiTraces,
}=require('./otel-exporter');
const {registerPaasApiKeys, createPaasApiKeyAuthMiddleware}=require('./paas-api-keys');
const {registerPkiLedger, appendLedgerEntrySafely}=require('./pki-ledger');
const {
  registerDataGovernance,
  computeMeanKineticTemperature,
  recordLineageEdge,
  captureQuarantineRecord,
}=require('./data-governance');
const {
  registerConnectorVault,
  resolveConnectorSecrets,
}=require('./connector-vault');
const {
  registerEventBus,
  publishDomainEvent,
  registerEventBusListener,
  verifyStandardWebhookSignature,
}=require('./event-bus');
const {
  registerOmnichannelNotify,
  dispatchOmnichannel,
  dispatchChannelNotification,
  createNotificationCenterAdapter,
}=require('./omnichannel-notify');
const {
  registerApprovalEngine,
  requestApproval,
  evaluateApprovalSlas,
  listUnifiedInbox,
  decideUnifiedInboxItem,
  saveApprovalPolicy,
  listApprovalPolicies,
  deleteApprovalPolicy,
  decideApprovalRequest,
  cancelApprovalRequest,
}=require('./approval-engine');
const {registerPublicForms}=require('./public-forms');
const {createPublicFormGatewayHandler}=require('./public-form-html');
const {createPublicTrackGatewayHandler}=require('./public-track-html');
const {createMobilePwaGatewayHandler}=require('./mobile-pwa');
const {
  createPublicBrandingGatewayHandler,
  createSystemSettingsBrandingMiddleware,
}=require('./public-branding');
const {attachRlsPolicyToTable, canUsePgRlsSession, withSystemRlsBypass}=require('./pg-rls');

function createPublicAuthPolicyMiddleware() {
  return async function latticePublicAuthPolicyMiddleware(ctx, next) {
    await next();
    if (
      ctx?.action?.resourceName !== 'authenticators'
      || ctx?.action?.actionName !== 'publicList'
      || !ctx?.body
      || typeof ctx.body !== 'object'
    ) {
      return;
    }
    if (String(process.env.DX_ALLOW_PUBLIC_SIGNUP || '').trim().toLowerCase() === 'true') {
      return;
    }
    const isWrapped = !Array.isArray(ctx.body) && Array.isArray(ctx.body.data);
    const list = isWrapped ? ctx.body.data : (Array.isArray(ctx.body) ? ctx.body : null);
    if (!list) return;
    const plainList = list.map((item) => (typeof item?.toJSON === 'function' ? item.toJSON() : (item && typeof item === 'object' ? { ...item } : item)));
    const enterpriseActive = Boolean(String(process.env.DX_NATIVE_AUTH_ISSUER || '').trim())
      || String(process.env.DX_ENTERPRISE_DISABLE_SIGNUP || '').trim().toLowerCase() === 'true'
      || plainList.some((item) => item?.authType === 'lattice-keycloak');
    if (!enterpriseActive) return;
    const normalized = plainList.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const opts = item.options && typeof item.options === 'object' ? { ...item.options } : {};
      opts.allowSignUp = false;
      return { ...item, options: opts };
    });
    if (isWrapped) {
      ctx.body.data = normalized;
    } else {
      ctx.body = normalized;
    }
  };
}
class LatticeFoundationPlugin extends Plugin {
  async load() {
    this.db.attachLatticeRlsPolicy = (tableName, txOrOpts) => {
      const opts = txOrOpts && typeof txOrOpts === 'object' && ('transaction' in txOrOpts || 'schema' in txOrOpts || 'policyName' in txOrOpts || 'orgColumn' in txOrOpts)
        ? txOrOpts
        : (txOrOpts ? { transaction: txOrOpts } : {});
      return attachRlsPolicyToTable(this.db, tableName, opts);
    };
    registerNativeResource(this.app);
    const sharedFiles = createNativeSharedFiles({
      url: process.env.DX_NATIVE_FILES_URL, secret: process.env.DX_NATIVE_FILES_SECRET, instance: process.env.DX_NATIVE_FILES_INSTANCE,
    });
    if (process.env.DX_NATIVE_CLAMD_HOST || sharedFiles) {
      registerNativeRequestAttachments(this.app, process.env.DX_NATIVE_CLAMD_HOST, process.env.DX_NATIVE_ATTACHMENT_SUBMIT_ORGANIZATION, sharedFiles);
    }
    registerNativeIdentityHooks(this.db);
    registerContextHooks(this.db);
    registerContextResource(this.app);
    registerNativeIntegrations(this.app);
    registerNativePortals(this.app, this.db);
    registerChatterResource(this.app);
    registerVoucherLifecycleResource(this.app);
    registerNotificationCenter(this.app);
    registerSlaEngine(this.app);
    const otelExporter = createOtelExporter({
      serviceName: process.env.OTEL_SERVICE_NAME || 'latticedx-nocobase',
      endpoint: process.env.OTEL_EXPORTER_OTLP_ENDPOINT,
    });
    this._otelExporter = otelExporter;
    registerObservability(this.app, { otelExporter });
    registerPaasApiKeys(this.app);
    registerPkiLedger(this.app);
    registerDataGovernance(this.app);
    const vaultApi = registerConnectorVault(this.app);
    const eventBusApi = registerEventBus(this.app, { startDrainer: true });
    this.app.latticeVault = vaultApi;
    this.app.latticeEvents = eventBusApi;
    this._stopEventBusDrainer = eventBusApi.stopDrainer;
    registerOmnichannelNotify(this.app);
    registerApprovalEngine(this.app);
    this.app.latticeApprovals = {
      requestApproval,
      evaluateApprovalSlas,
      listUnifiedInbox,
      decideUnifiedInboxItem,
      saveApprovalPolicy,
      listApprovalPolicies,
      deleteApprovalPolicy,
      decideApprovalRequest,
      cancelApprovalRequest,
    };
    registerPublicForms(this.app);
    this.unregisterPublicFormGatewayHandler();
    this._publicFormGatewayHandler = createPublicFormGatewayHandler({ getDb: () => this.db });
    if (Gateway && typeof Gateway.registerRequestHandler === 'function') {
      Gateway.registerRequestHandler(this._publicFormGatewayHandler);
    }
    this.unregisterPublicTrackGatewayHandler();
    this._publicTrackGatewayHandler = createPublicTrackGatewayHandler();
    if (Gateway && typeof Gateway.registerRequestHandler === 'function') {
      Gateway.registerRequestHandler(this._publicTrackGatewayHandler);
    }
    this.unregisterPublicBrandingGatewayHandler();
    this._publicBrandingGatewayHandler = createPublicBrandingGatewayHandler();
    if (Gateway && typeof Gateway.registerRequestHandler === 'function') {
      Gateway.registerRequestHandler(this._publicBrandingGatewayHandler);
    }
    this.unregisterMobilePwaGatewayHandler();
    this._mobilePwaGatewayHandler = createMobilePwaGatewayHandler({ Gateway });
    if (Gateway && typeof Gateway.registerRequestHandler === 'function') {
      Gateway.registerRequestHandler(this._mobilePwaGatewayHandler);
    }
    this.app.resourceManager.use(createSystemSettingsBrandingMiddleware(), { tag: 'latticePublicBrandingLogo', after: 'acl' });
    this.app.resourceManager.use(createPublicAuthPolicyMiddleware(), { tag: 'latticePublicAuthPolicy', after: 'acl' });
    this.app.resourceManager.use(createPaasApiKeyAuthMiddleware(this.db),{tag:'latticePaasApiKeyAuth',before:'auth'});
    this.app.resourceManager.use(createNativeScopeMiddleware(this.db,schemas),{tag:'latticeNativeScope',after:'acl'});
    this.app.resourceManager.use(createPortalOrgScopeMiddleware(this.db),{tag:'latticePortalOrgScope',after:'acl'});
    const catalog=createApplicationCatalog();
    registerSampleApplications(catalog);
    this.app.latticeApplications=catalog;
    this.app.latticeContracts=defaultContracts;
    this.app.resourceManager.define({name: 'latticeApps', actions: {
      list: async (ctx, next) => {
        if (ctx.method !== 'GET') ctx.throw(405);
        ctx.body = {items: catalog.list()};
        await next();
      },
      get: async (ctx, next) => {
        if (ctx.method !== 'GET') ctx.throw(405);
        const manifest = catalog.get(ctx.action.params.filterByTk);
        if (!manifest) ctx.throw(404, 'Application configuration not found.');
        ctx.body = manifest;
        await next();
      },
    }});
    this.app.acl.allow('latticeApps', ['list', 'get'], 'loggedIn');
    if (!this._incidentGrantsHookRegistered) {
      this._incidentGrantsHookRegistered = true;
      const runGrants = () => { this.ensureIncidentManagerGrants().catch(() => {}); };
      if (typeof this.app?.once === 'function') this.app.once('afterStart', runGrants);
      else if (typeof this.app?.on === 'function') this.app.on('afterStart', runGrants);
    }
  }
  async ensureIncidentManagerGrants() {
    try {
      await installIncidentManagerActionGrants(this.db);
    } catch {
      // Roles/resources tables may not be synced yet or mocked in unit tests.
    }
  }
  stopEventBusDrainer() {
    if (typeof this._stopEventBusDrainer === 'function') {
      this._stopEventBusDrainer();
      this._stopEventBusDrainer = null;
    }
  }
  async stopOtelExporter() {
    if (this._otelExporter && typeof this._otelExporter.shutdown === 'function') {
      const exporter = this._otelExporter;
      this._otelExporter = null;
      await exporter.shutdown().catch(() => {});
    }
  }
  unregisterPublicFormGatewayHandler() {
    if (this._publicFormGatewayHandler) {
      if (Gateway && typeof Gateway.unregisterRequestHandler === 'function') {
        Gateway.unregisterRequestHandler(this._publicFormGatewayHandler);
      }
      this._publicFormGatewayHandler = null;
    }
  }
  unregisterPublicTrackGatewayHandler() {
    if (this._publicTrackGatewayHandler) {
      if (Gateway && typeof Gateway.unregisterRequestHandler === 'function') {
        Gateway.unregisterRequestHandler(this._publicTrackGatewayHandler);
      }
      this._publicTrackGatewayHandler = null;
    }
  }
  unregisterPublicBrandingGatewayHandler() {
    if (this._publicBrandingGatewayHandler) {
      if (Gateway && typeof Gateway.unregisterRequestHandler === 'function') {
        Gateway.unregisterRequestHandler(this._publicBrandingGatewayHandler);
      }
      this._publicBrandingGatewayHandler = null;
    }
  }
  unregisterMobilePwaGatewayHandler() {
    if (this._mobilePwaGatewayHandler) {
      if (Gateway && typeof Gateway.unregisterRequestHandler === 'function') {
        Gateway.unregisterRequestHandler(this._mobilePwaGatewayHandler);
      }
      this._mobilePwaGatewayHandler = null;
    }
  }
  async unload() {
    this.unregisterPublicFormGatewayHandler();
    this.unregisterPublicTrackGatewayHandler();
    this.unregisterPublicBrandingGatewayHandler();
    this.unregisterMobilePwaGatewayHandler();
    this.stopEventBusDrainer();
    await this.stopOtelExporter();
    if (typeof super.unload === 'function') await super.unload();
  }
  async remove() {
    this.unregisterPublicFormGatewayHandler();
    this.unregisterPublicTrackGatewayHandler();
    this.unregisterPublicBrandingGatewayHandler();
    this.unregisterMobilePwaGatewayHandler();
    this.stopEventBusDrainer();
    await this.stopOtelExporter();
    if (typeof super.remove === 'function') await super.remove();
  }
  async destroy() {
    this.unregisterPublicFormGatewayHandler();
    this.unregisterPublicTrackGatewayHandler();
    this.unregisterPublicBrandingGatewayHandler();
    this.unregisterMobilePwaGatewayHandler();
    this.stopEventBusDrainer();
    await this.stopOtelExporter();
    if (typeof super.destroy === 'function') await super.destroy();
  }
  async install() {
    if (canUsePgRlsSession(this.db)) {
      await withSystemRlsBypass(this.db, (transaction) => seedFoundation(this.db, transaction, { env: process.env }));
      return;
    }
    await this.db.sequelize.transaction((transaction) => seedFoundation(this.db, transaction, { env: process.env }));
  }
  async afterEnable() {
    await this.ensureIncidentManagerGrants();
  }
  async start() {
    await this.ensureIncidentManagerGrants();
  }
}
LatticeFoundationPlugin.appendLedgerEntrySafely = appendLedgerEntrySafely;
LatticeFoundationPlugin.computeMeanKineticTemperature = computeMeanKineticTemperature;
LatticeFoundationPlugin.recordLineageEdge = recordLineageEdge;
LatticeFoundationPlugin.captureQuarantineRecord = captureQuarantineRecord;
LatticeFoundationPlugin.registerDataGovernance = registerDataGovernance;
LatticeFoundationPlugin.publishDomainEvent = publishDomainEvent;
LatticeFoundationPlugin.registerEventBusListener = registerEventBusListener;
LatticeFoundationPlugin.verifyStandardWebhookSignature = verifyStandardWebhookSignature;
LatticeFoundationPlugin.resolveConnectorSecrets = resolveConnectorSecrets;
LatticeFoundationPlugin.recordGenAiSpan = recordGenAiSpan;
LatticeFoundationPlugin.startGenAiSpan = startGenAiSpan;
LatticeFoundationPlugin.persistGenAiTrace = persistGenAiTrace;
LatticeFoundationPlugin.listGenAiTraces = listGenAiTraces;
LatticeFoundationPlugin.dispatchOmnichannel = dispatchOmnichannel;
LatticeFoundationPlugin.dispatchChannelNotification = dispatchChannelNotification;
LatticeFoundationPlugin.createNotificationCenterAdapter = createNotificationCenterAdapter;
LatticeFoundationPlugin.requestApproval = requestApproval;
LatticeFoundationPlugin.evaluateApprovalSlas = evaluateApprovalSlas;
LatticeFoundationPlugin.listUnifiedInbox = listUnifiedInbox;
LatticeFoundationPlugin.decideUnifiedInboxItem = decideUnifiedInboxItem;
module.exports = LatticeFoundationPlugin;
module.exports.default = LatticeFoundationPlugin;
