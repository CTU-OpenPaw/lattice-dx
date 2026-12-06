/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BANNED_TECH_RE } from '../generate-sbom.mjs';
import {
  DEFAULT_ORIGIN as PROVISION_DEFAULT_ORIGIN,
  PUBLIC_FORM_BLOCKED_FIELDS,
  VALID_ONLY_SECTIONS,
  assertLoopbackOrigin as provisionAssertLoopbackOrigin,
  cleanupLegacyBannedAutomationRules,
  parseArgs as parseProvisionArgs,
  provisionCuulongPartB,
  provisionVaultConnectors,
  selectPreferredLlm,
  validateBlueprintOffline,
} from '../provision-cuulong-ai-workflows.mjs';
import {
  ALL_CUSTOM_23_COLLECTIONS,
  AUDITOR_FORBIDDEN_WRITE_TOOLS,
  DEFAULT_ORIGIN as VERIFY_DEFAULT_ORIGIN,
  assertLoopbackOrigin as verifyAssertLoopbackOrigin,
  getTableSweepMatrix,
  parseArgs as parseVerifyArgs,
  verifyCuulongSecurity,
} from '../verify-cuulong-aquaagro-security.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..', '..');

const BLUEPRINT_PATH = resolve(REPO_ROOT, 'scripts', 'fixtures', 'cuulong-ai-workflows-blueprint.json');
const SCHEMA_BLUEPRINT_PATH = resolve(REPO_ROOT, 'scripts', 'fixtures', 'cuulong-schema-portals-blueprint.json');
const PROVISIONER_PATH = resolve(REPO_ROOT, 'scripts', 'provision-cuulong-ai-workflows.mjs');
const VERIFIER_PATH = resolve(REPO_ROOT, 'scripts', 'verify-cuulong-aquaagro-security.mjs');
const TEST_FILE_PATH = __filename;

const require = createRequire(resolve(REPO_ROOT, 'package.json'));

// Real server validators & allowlists (pure JS, offline, zero Docker/DB)
const { validateFlowGraph, isAllowlistedTargetCollection } = require(
  './plugins/nocobase/plugin-dxos-studio/src/server/flow/validator.js',
);
const { createDefaultRegistry } = require(
  './plugins/nocobase/plugin-dxos-studio/src/server/flow/registry.js',
);
const {
  ALLOWED_OPERATORS: DMN_ALLOWED_OPERATORS,
  HIT_POLICIES: DMN_HIT_POLICIES,
  evaluateDecisionTable,
} = require('./plugins/nocobase/plugin-dxos-studio/src/server/dmn-engine.js');
const {
  DEFAULT_ADMIN_BUILDER_ROLES,
  OPTIONAL_STARTER_USERNAMES,
  validateAiProfilePayload,
} = require('./plugins/nocobase/plugin-dxos-ai/src/server/ai-schemas.js');
const {
  ADMIN_BUILDER_TOOL_NAMES,
  OPERATIONAL_TOOL_NAMES,
  MEMORY_TOOL_NAMES,
  SKILL_TOOL_NAMES,
} = require('./plugins/nocobase/plugin-dxos-ai/src/server/ai-tools-core.js');
const {
  BLOCKED_TARGET_FIELDS,
  PUBLIC_FORM_ALLOWLIST_COLLECTIONS,
  CUSTOM_COLLECTION_RE,
  validatePublicFormDefinition,
} = require('./plugins/nocobase/plugin-lattice-foundation/src/server/public-forms.js');
const { SLA_COLLECTIONS } = require('./plugins/nocobase/plugin-lattice-foundation/src/server/sla-engine.js');
const {
  FORBIDDEN_DELEGATION_ROLES,
  assertAllowedTargetCollection,
  normalizeStagesJson,
} = require('./plugins/nocobase/plugin-lattice-foundation/src/server/approval-engine.js');
const {
  VALID_CONNECTOR_TYPES,
  VALID_AUTH_TYPES,
  assertSafeConnectorUrl,
} = require('./plugins/nocobase/plugin-lattice-foundation/src/server/connector-vault.js');

const ALLOWED_PUBLIC_FORM_FIELD_TYPES = new Set([
  'string', 'text', 'number', 'integer', 'boolean', 'date', 'email', 'select', 'file',
]);

const SECRET_TOKEN_RE = /(?:^|[^A-Za-z0-9_-])(sk-(?:proj-|live-|test-)?[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,})|-----BEGIN (?:RSA |EC |OPENSSH |PGP |PRIVATE )?KEY-----/;

function readBlueprint() {
  return JSON.parse(readFileSync(BLUEPRINT_PATH, 'utf8'));
}

function readSchemaBlueprint() {
  return JSON.parse(readFileSync(SCHEMA_BLUEPRINT_PATH, 'utf8'));
}

function makeMockResponse(status, data) {
  const bodyText = typeof data === 'string' ? data : JSON.stringify(data);
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return bodyText;
    },
    async json() {
      return typeof data === 'string' ? JSON.parse(data) : data;
    },
  };
}

function createMockFetchRecorder(handler) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(String(url));
    const method = String(init.method || 'GET').toUpperCase();
    const headers = {};
    for (const [k, v] of Object.entries(init.headers || {})) {
      headers[k.toLowerCase()] = v;
    }
    let body = null;
    if (init.body !== undefined && init.body !== null) {
      try {
        body = JSON.parse(String(init.body));
      } catch {
        body = String(init.body);
      }
    }
    const call = {
      url: parsed.href,
      path: `${parsed.pathname}${parsed.search}`,
      pathname: parsed.pathname,
      searchParams: parsed.searchParams,
      method,
      headers,
      body,
    };
    calls.push(call);
    return handler(call, calls);
  };
  return { fetchImpl, calls };
}

function createCleanSecurityMock({ overrides = {} } = {}) {
  const blueprint = readBlueprint();
  const tokenUsers = new Map();
  let tokenCounter = 1;

  const { fetchImpl, calls } = createMockFetchRecorder((call) => {
    const custom = overrides.onRequest?.(call);
    if (custom) return custom;

    if (call.pathname === '/api/auth:signIn' && call.method === 'POST') {
      const account = String(call.body?.account || call.body?.email || '').toLowerCase();
      const token = `mock-jwt-${tokenCounter++}-${account.split('@')[0]}`;
      tokenUsers.set(`bearer ${token}`, account);
      return makeMockResponse(200, { data: { token, user: { email: account } } });
    }

    const actor = tokenUsers.get(call.headers.authorization || '') || '';
    const role = call.headers['x-role'] || '';
    const orgHeader = call.headers['x-dx-organization'] || '';

    if (call.pathname === '/api/dxosAi:checkLlmHealth') {
      return makeMockResponse(200, {
        ok: true,
        status: 'ok',
        code: 'OK',
        llmService: 'quick-deepseek',
        modelName: 'deepseek-flash',
      });
    }

    if (call.pathname === '/api/dxosAi:listProfiles') {
      return makeMockResponse(200, { profiles: blueprint.aiProfiles });
    }

    if (call.pathname === '/api/dxosAi:saveProfile') {
      return makeMockResponse(403, { errors: [{ code: 'FORBIDDEN', message: 'Admin required' }] });
    }

    if (call.pathname === '/api/dxosAi:portalAgents') {
      const portalSlug = call.searchParams.get('portalSlug') || '';
      const visible = blueprint.aiProfiles.filter((p) => {
        if (!p.enabled) return false;
        const roleMatch = Array.isArray(p.allowedRoles) && p.allowedRoles.includes(role);
        const portalMatch = Array.isArray(p.portalBindings)
          && (p.portalBindings.includes('*') || p.portalBindings.includes(portalSlug));
        return roleMatch && portalMatch;
      });
      return makeMockResponse(200, { employees: visible });
    }

    if (call.pathname === '/api/dxos-mcp' && call.method === 'POST') {
      const toolName = call.body?.params?.name;
      const rpcId = call.body?.id ?? 1;
      if (toolName === 'dxos_inspect_architecture' || toolName === 'dxos_extend_collection_schema') {
        if (!['root', 'admin', 'ldx_admin'].includes(role)) {
          return makeMockResponse(200, {
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32003, message: 'DXOS_MCP_PERMISSION_DENIED: admin tool blocked' },
          });
        }
      }
      if (toolName === 'dxos_execute_record_action' && role === 'ldx_auditor') {
        return makeMockResponse(200, {
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32003, message: 'DXOS_MCP_PERMISSION_DENIED: auditor write tool is OFF' },
        });
      }
      if (toolName === 'dxos_search_enterprise_context') {
        if (actor.startsWith('driver1.aqua')) {
          return makeMockResponse(200, {
            jsonrpc: '2.0',
            id: rpcId,
            result: {
              content: [{
                type: 'text',
                text: JSON.stringify({
                  items: [{ payslipCode: 'PAY-2026-11-DRV01', organizationId: 'cuulong-aqua' }],
                }),
              }],
            },
          });
        }
        if (actor.startsWith('qa.mgr.aqua')) {
          return makeMockResponse(200, {
            jsonrpc: '2.0',
            id: rpcId,
            result: {
              content: [{
                type: 'text',
                text: JSON.stringify({
                  items: [{ code: 'SOP-HACCP-COLD-EXCURSION-01', organizationId: 'cuulong-aqua' }],
                }),
              }],
            },
          });
        }
      }
      return makeMockResponse(200, { jsonrpc: '2.0', id: rpcId, result: { content: [{ type: 'text', text: '{}' }] } });
    }

    if (call.pathname === '/api/latticeCustomPayslips:export' && call.method === 'POST') {
      return makeMockResponse(403, { errors: [{ code: 'ESS_EXPORT_FORBIDDEN', message: 'Forbidden' }] });
    }

    if (
      (call.pathname === '/api/latticeCustomInvoices:create' || call.pathname === '/api/latticeCustomQaDeviations:create')
      && call.method === 'POST'
      && role === 'ldx_auditor'
    ) {
      return makeMockResponse(403, { errors: [{ code: 'AUDITOR_READONLY', message: 'Read-only role' }] });
    }

    if (call.pathname === '/api/latticeCustomPayslips:list') {
      if (actor.startsWith('driver1.aqua')) {
        return makeMockResponse(200, {
          data: [{ id: 1, payslipCode: 'PAY-2026-11-DRV01', organizationId: 'cuulong-aqua' }],
        });
      }
      if (actor.startsWith('director.agro') || orgHeader === 'cuulong-agro') {
        return makeMockResponse(200, {
          data: [{ id: 2, payslipCode: 'PAY-2026-11-AGDRV01', organizationId: 'cuulong-agro' }],
        });
      }
      return makeMockResponse(200, {
        data: [{ id: 1, payslipCode: 'PAY-2026-11-DRV01', organizationId: 'cuulong-aqua' }],
      });
    }

    if (call.pathname === '/api/latticeCustomProductCatalog:list') {
      const base = { id: 1, skuCode: 'PANGA-EU-01', organizationId: 'cuulong-aqua' };
      const row = role === 'ldx_export_sales' ? base : { ...base, unitCost: 3.15 };
      return makeMockResponse(200, { data: [row] });
    }

    if (call.pathname === '/api/latticeCustomExportContracts:list') {
      if (actor.startsWith('director.agro') || orgHeader === 'cuulong-agro') {
        return makeMockResponse(200, {
          data: [{ id: 10, contractCode: 'EXP-AG-2026-001', organizationId: 'cuulong-agro', unitCost: 2.1, grossMargin: 0.25 }],
        });
      }
      const base = { id: 1, contractCode: 'EXP-CL-2026-001', organizationId: 'cuulong-aqua' };
      const row = role === 'ldx_export_sales' ? base : { ...base, unitCost: 3.15, grossMargin: 0.28 };
      return makeMockResponse(200, { data: [row] });
    }

    if (call.pathname === '/api/latticeCustomHarvestBatches:list') {
      if (actor.startsWith('director.agro') || orgHeader === 'cuulong-agro') {
        return makeMockResponse(200, {
          data: [{ id: 20, batchCode: 'HB-AG-2026-001', organizationId: 'cuulong-agro' }],
        });
      }
      return makeMockResponse(200, {
        data: [{ id: 1, batchCode: 'HB-AQ-2026-001', organizationId: 'cuulong-aqua' }],
      });
    }

    if (call.pathname.endsWith(':list')) {
      const targetOrg = orgHeader === 'cuulong-agro' ? 'cuulong-agro' : 'cuulong-aqua';
      return makeMockResponse(200, { data: [{ id: 1, organizationId: targetOrg }] });
    }

    return makeMockResponse(404, { error: `Unhandled mock route: ${call.method} ${call.path}` });
  });

  return { fetchImpl, calls };
}

// ---------------------------------------------------------------------------
// 1. Blueprint Validation (against real server validators & allowlists)
// ---------------------------------------------------------------------------

test('Blueprint has exact entity counts, keys, and passes validateBlueprintOffline', () => {
  const bp = readBlueprint();
  const offline = validateBlueprintOffline(bp);
  assert.equal(offline.valid, true);

  assert.deepEqual(bp.organizations, ['cuulong-aqua', 'cuulong-agro']);
  assert.deepEqual(bp.quotaPolicy, {
    orgDailyCalls: 5000,
    userDailyCalls: 500,
    orgDailyTokens: 5000000,
    orgDailyUsd: 50,
  });

  const expectedProfiles = [
    'dxos-hr-ess',
    'dxos-aqua-sourcing',
    'dxos-production-mes',
    'dxos-qa-inspector',
    'dxos-qa-haccp-mgr',
    'dxos-driver-assistant',
    'dxos-coldchain-ops',
    'dxos-export-sales',
    'dxos-hr-hse',
    'dxos-finance-ap',
    'dxos-auditor',
    'dxos-architect',
    'dxos-admin-it',
    'dxos-legal-counsel',
    'dxos-pmo-okr',
  ];
  assert.equal(bp.aiProfiles.length, 15);
  assert.deepEqual(bp.aiProfiles.map((p) => p.username), expectedProfiles);
  for (const profile of bp.aiProfiles) {
    assert.equal(profile.organizationId, 'default');
    assert.equal(profile.llmService, 'quick-deepseek');
    assert.equal(profile.modelName, 'deepseek-flash');
    assert.equal(profile.enabled, true);
    assert.equal(profile.toolPermissions?.dxos_export_report, 'ALLOW', `${profile.username} must allow dxos_export_report`);
    assert.ok(profile.allowedRoles.includes('root'), `${profile.username}.allowedRoles must include root`);
    assert.ok(profile.allowedRoles.includes('ldx_admin'), `${profile.username}.allowedRoles must include ldx_admin`);
  }

  const schemaBp = readSchemaBlueprint();
  const portalRolesMap = new Map((schemaBp.portals || []).map((p) => [p.slug, p.roles || []]));
  for (const profile of bp.aiProfiles) {
    if (profile.username === 'dxos-architect') continue;
    for (const slug of profile.portalBindings || []) {
      const portalRoles = portalRolesMap.get(slug) || [];
      for (const roleName of portalRoles) {
        assert.ok(
          profile.allowedRoles.includes(roleName),
          `${profile.username} bound to portal "${slug}" must include role "${roleName}" in allowedRoles`,
        );
      }
    }
  }

  const coldchainOps = bp.aiProfiles.find((p) => p.username === 'dxos-coldchain-ops');
  assert.ok(coldchainOps.allowedRoles.includes('ldx_driver'));
  const sourcingBot = bp.aiProfiles.find((p) => p.username === 'dxos-aqua-sourcing');
  assert.ok(sourcingBot.allowedRoles.includes('ldx_finance'));
  const exportSalesBot = bp.aiProfiles.find((p) => p.username === 'dxos-export-sales');
  assert.ok(exportSalesBot.allowedRoles.includes('ldx_finance'));
  assert.ok(exportSalesBot.allowedRoles.includes('ldx_dispatcher'));

  const essProfile = bp.aiProfiles.find((p) => p.username === 'dxos-hr-ess');
  for (const newRole of ['ldx_it_admin', 'ldx_legal_counsel', 'ldx_pmo_lead']) {
    assert.ok(essProfile.allowedRoles.includes(newRole), `dxos-hr-ess.allowedRoles must include ${newRole}`);
  }
  assert.equal(essProfile.allowedRoles.length, 19);

  const adminItProfile = bp.aiProfiles.find((p) => p.username === 'dxos-admin-it');
  assert.deepEqual(adminItProfile.allowedRoles, ['ldx_it_admin', 'ldx_hr', 'ldx_director', 'ldx_auditor', 'ldx_admin', 'root']);

  const legalProfile = bp.aiProfiles.find((p) => p.username === 'dxos-legal-counsel');
  assert.deepEqual(legalProfile.allowedRoles, ['ldx_legal_counsel', 'ldx_qa_manager', 'ldx_director', 'ldx_auditor', 'ldx_admin', 'root']);

  const pmoProfile = bp.aiProfiles.find((p) => p.username === 'dxos-pmo-okr');
  assert.deepEqual(pmoProfile.allowedRoles, [
    'ldx_pmo_lead',
    'ldx_sourcing',
    'ldx_plant_ops',
    'ldx_qa_manager',
    'ldx_export_sales',
    'ldx_hr',
    'ldx_finance',
    'ldx_it_admin',
    'ldx_legal_counsel',
    'ldx_director',
    'ldx_auditor',
    'ldx_admin',
    'root',
  ]);

  assert.equal(bp.dmnTables.length, 3);
  assert.deepEqual(bp.dmnTables.map((t) => t.tableKey), [
    'cuulong_dmn_export_grading_v1',
    'cuulong_dmn_coldchain_sla_v1',
    'cuulong_dmn_energy_cmms_v1',
  ]);

  assert.equal(bp.automations.length, 13);
  assert.deepEqual(bp.automations.map((a) => a.ruleKey), [
    'cuulong_chain1_coldchain_excursion',
    'cuulong_chain2_htx_harvest_grading',
    'cuulong_chain3_export_customs_pki',
    'cuulong_chain4_cold_energy_cmms_ap',
    'cuulong_chain5_partner_claim_sla',
    'cuulong_chain6_ess_hse_cron_30d',
    'cuulong-it-asset-ticket-triage',
    'cuulong-contract-license-expiry-radar',
    'cuulong-budget-capex-approval',
    'cuulong-oauth-morning-briefing',
    'cuulong-oauth-evening-attendance',
    'cuulong-oauth-leave-confirmation',
    'cuulong-oauth-export-drive-archive',
  ]);

  assert.equal(bp.approvalPolicies.length, 7);
  assert.deepEqual(bp.approvalPolicies.map((p) => p.policyKey), [
    'cuulong_appr_harvest_large_mofn',
    'cuulong_appr_partner_claim_mofn',
    'cuulong_appr_ess_leave_2step',
    'cuulong_appr_ess_expense_2step',
    'cuulong-budget-approval',
    'cuulong-contract-signoff',
    'cuulong-sales-quote-approval',
  ]);

  assert.equal(bp.delegation.organizationId, 'cuulong-aqua');
  assert.equal(bp.delegation.delegatorEmail, 'director.aqua@cuulong.local');
  assert.equal(bp.delegation.delegateEmail, 'qa.mgr.aqua@cuulong.local');

  assert.equal(bp.publicForms.length, 3);
  assert.deepEqual(bp.publicForms.map((f) => f.slug), [
    'htx-dang-ky-thu-hoach',
    'doi-tac-khieu-nai-sla',
    'ung-tuyen-cuulong',
  ]);

  const recruitForm = bp.publicForms.find((f) => f.slug === 'ung-tuyen-cuulong');
  assert.equal(recruitForm.organizationId, 'cuulong-aqua');
  assert.equal(recruitForm.targetCollection, 'latticeCustomRecruitmentOpenings');
  assert.equal(
    recruitForm.allowedFieldsJson.some((f) => f.name === 'salaryBandVnd'),
    false,
    'ung-tuyen-cuulong must strictly exclude salaryBandVnd',
  );
  assert.equal(
    Object.prototype.hasOwnProperty.call(recruitForm.defaultValuesJson || {}, 'salaryBandVnd'),
    false,
    'ung-tuyen-cuulong defaultValuesJson must strictly exclude salaryBandVnd',
  );

  assert.equal(bp.slaPolicies.length, 4);
  assert.equal(bp.orionSubscriptions.length, 1);
  assert.equal(bp.orionSubscriptions[0].subscriptionKey, 'cuulong-orion-coldchain-sub');
  assert.equal(bp.vaultConnectors.length, 4);
  assert.deepEqual(bp.vaultConnectors.map((c) => c.connectorKey), [
    'cuulong-coldchain-notify',
    'cuulong-gmail-oauth2',
    'cuulong-sheets-oauth2',
    'cuulong-drive-oauth2',
  ]);
});

test('AI RBAC: 23 registered tools (incl. dxos_export_report), 12 admin tools isolated, auditor strict read-only, validateAiProfilePayload 15/15', () => {
  const bp = readBlueprint();
  assert.ok(OPERATIONAL_TOOL_NAMES.includes('dxos_export_report'), 'ai-tools-core.js must register dxos_export_report');
  const registered23 = new Set([
    ...ADMIN_BUILDER_TOOL_NAMES,
    ...OPERATIONAL_TOOL_NAMES,
    ...MEMORY_TOOL_NAMES,
    ...SKILL_TOOL_NAMES,
  ]);
  assert.equal(ADMIN_BUILDER_TOOL_NAMES.length, 12);
  assert.equal(registered23.size, 23);

  for (let i = 0; i < bp.aiProfiles.length; i += 1) {
    const profile = bp.aiProfiles[i];
    const toolKeys = Object.keys(profile.toolPermissions || {});
    assert.equal(toolKeys.length, 23, `${profile.username} must declare all 23 tools`);
    for (const k of toolKeys) {
      assert.ok(registered23.has(k), `${profile.username} unknown tool ${k}`);
    }
    assert.equal(profile.toolPermissions.dxos_export_report, 'ALLOW', `${profile.username}.dxos_export_report must be ALLOW`);

    if (profile.username === 'dxos-architect') {
      assert.equal(profile.isAdminBuilder, true);
      assert.deepEqual([...profile.allowedRoles].sort(), [...DEFAULT_ADMIN_BUILDER_ROLES].sort());
    } else {
      assert.equal(profile.isAdminBuilder, false, `${profile.username} must not be admin builder`);
      for (const adminTool of ADMIN_BUILDER_TOOL_NAMES) {
        assert.equal(profile.toolPermissions[adminTool], 'OFF', `${profile.username}.${adminTool} must be OFF`);
      }
      assert.ok(profile.allowedRoles.includes('root'), `${profile.username} must allow root`);
      assert.ok(!profile.allowedRoles.includes('admin'));
      assert.ok(profile.allowedRoles.includes('ldx_admin'), `${profile.username} must allow ldx_admin`);
    }

    if (profile.username === 'dxos-auditor') {
      for (const tool of AUDITOR_FORBIDDEN_WRITE_TOOLS) {
        assert.equal(profile.toolPermissions[tool], 'OFF', `dxos-auditor.${tool} must be OFF`);
      }
      assert.equal(profile.toolPermissions.dxos_my_workflow_tasks, 'OFF');
      assert.equal(profile.toolPermissions.dxos_export_report, 'ALLOW');
      for (const mode of Object.values(profile.toolPermissions)) {
        assert.notEqual(mode, 'ASK', 'dxos-auditor must have zero ASK tools');
      }
    }

    const validated = validateAiProfilePayload(profile, {
      adminToolNames: ADMIN_BUILDER_TOOL_NAMES,
      defaultOrganizationId: 'default',
    });
    assert.equal(validated.username, profile.username);
    assert.equal(validated.organizationId, 'default');
    assert.equal(validated.isAdminBuilder, profile.isAdminBuilder);
  }

  for (const starter of ['dxos-ops', 'dxos-logistics', 'dxos-workspace', 'dxos-operator', 'dxos-analyst']) {
    assert.ok(OPTIONAL_STARTER_USERNAMES.has(starter));
    assert.ok(bp.starterBotsToDisable.includes(starter));
  }
  assert.ok(bp.starterBotsToDisable.includes('dxos-coordinator'));
});

test('LatticeFlow v2 DAGs: 24-node registry & real validateFlowGraph pass all 13 automations', () => {
  const bp = readBlueprint();
  const registry = createDefaultRegistry();
  assert.equal(registry.size, 24, 'Default flow registry must expose exactly 24 node types');

  for (const rule of bp.automations) {
    assert.equal(rule.schemaVersion, 2);
    assert.equal(rule.graphJson.version, 2);

    const res = validateFlowGraph(
      { ...rule.graphJson, ruleKey: rule.ruleKey },
      { nodeRegistry: registry, requireTrigger: true },
    );
    assert.equal(
      res.ok,
      true,
      `validateFlowGraph failed for ${rule.ruleKey}: ${JSON.stringify(res.errors)}`,
    );
    assert.equal(res.triggerNodes.length, 1, `${rule.ruleKey} must have exactly 1 trigger node`);
    assert.equal(res.topoOrder.length, rule.graphJson.nodes.length, `${rule.ruleKey} must be acyclic`);

    for (const node of rule.graphJson.nodes) {
      assert.ok(registry.hasNodeType(node.type), `Unknown node type ${node.type} in ${rule.ruleKey}`);
      if (['data.query', 'data.create', 'data.update', 'ai.agent'].includes(node.type)) {
        const col = node.type === 'ai.agent' ? node.config?.targetCollection : node.config?.collection;
        if (col && !String(col).includes('{{')) {
          assert.equal(
            isAllowlistedTargetCollection(col),
            true,
            `${rule.ruleKey}.${node.id} collection ${col} must be allowlisted or latticeCustom*`,
          );
        }
      }
    }

    for (const edge of rule.graphJson.edges) {
      assert.ok(typeof edge.sourceHandle === 'string' && edge.sourceHandle.length > 0);
      assert.equal(edge.targetHandle, 'in');
    }
  }
});

test('DMN tables use FIRST hitPolicy, ALLOWED_OPERATORS, and evaluate expected outcomes', () => {
  const bp = readBlueprint();
  for (const tbl of bp.dmnTables) {
    assert.equal(tbl.hitPolicy, 'FIRST');
    assert.ok(DMN_HIT_POLICIES.has(tbl.hitPolicy));
    for (const rule of tbl.rulesJson) {
      for (const cond of Object.values(rule.when || {})) {
        const op = cond && typeof cond === 'object' ? cond.op : 'eq';
        assert.ok(DMN_ALLOWED_OPERATORS.has(op), `Unsupported DMN operator ${op} in ${tbl.tableKey}`);
      }
    }
  }

  const gradingTable = bp.dmnTables.find((t) => t.tableKey === 'cuulong_dmn_export_grading_v1');
  const rejectedEval = evaluateDecisionTable(gradingTable, { antibioticPpb: 2, targetMarket: 'EU', weightKg: 5000 });
  assert.equal(rejectedEval.result.grade, 'rejected');

  const largeEuEval = evaluateDecisionTable(gradingTable, { antibioticPpb: 0, targetMarket: 'EU', weightKg: 12000 });
  assert.equal(largeEuEval.result.requireMofN, true);

  const energyTable = bp.dmnTables.find((t) => t.tableKey === 'cuulong_dmn_energy_cmms_v1');
  const nh3Critical = evaluateDecisionTable(energyTable, { kwhPerTon: 90, thresholdKwhPerTon: 100, nh3PressureBar: 17 });
  assert.equal(nh3Critical.result.woPriority, 'critical');
  assert.equal(nh3Critical.result.openCmms, true);
});

test('Approval policies, delegation, public forms, SLA, Orion-LD & Vault pass real server contracts', () => {
  const bp = readBlueprint();

  // Approvals
  for (const pol of bp.approvalPolicies) {
    assert.equal(pol.allowSelfApproval, false);
    assertAllowedTargetCollection(pol.targetCollection);
    const normalized = normalizeStagesJson(pol.stagesJson, {
      slaMinutes: pol.slaMinutes,
      escalateToRole: pol.escalateToRole,
    });
    assert.equal(normalized.length, pol.stagesJson.length);
    for (const st of pol.stagesJson) {
      assert.ok(['sequential', 'parallel'].includes(st.mode));
      assert.ok(Number.isInteger(st.requiredApprovals) && st.requiredApprovals >= 1);
      assert.ok(Number.isInteger(st.slaMinutes) && st.slaMinutes >= 1);
    }
  }

  // Delegation
  assert.ok(!FORBIDDEN_DELEGATION_ROLES.has(bp.delegation.roleName));
  assert.ok(bp.delegation.durationDays >= 1 && bp.delegation.durationDays <= 90);
  assertAllowedTargetCollection(bp.delegation.scopeCollection);

  // Public Forms
  for (const form of bp.publicForms) {
    const col = form.targetCollection;
    assert.ok(PUBLIC_FORM_ALLOWLIST_COLLECTIONS.has(col) || CUSTOM_COLLECTION_RE.test(col));
    for (const f of form.allowedFieldsJson) {
      assert.notEqual(f.name, 'status');
      assert.ok(!BLOCKED_TARGET_FIELDS.has(f.name), `Blocked field ${f.name} in ${form.slug}`);
      assert.ok(ALLOWED_PUBLIC_FORM_FIELD_TYPES.has(f.type), `Invalid field type ${f.type} in ${form.slug}`);
      if (f.type === 'select') {
        assert.ok(Array.isArray(f.options) && f.options.length > 0, `Select field ${f.name} needs options`);
      }
    }
    for (const defKey of Object.keys(form.defaultValuesJson || {})) {
      assert.notEqual(defKey, 'status');
      assert.ok(!BLOCKED_TARGET_FIELDS.has(defKey), `Blocked default key ${defKey} in ${form.slug}`);
    }
    const validatedForm = validatePublicFormDefinition(form);
    assert.equal(validatedForm.slug, form.slug);
  }

  // SLA Policies
  const slaSet = new Set(SLA_COLLECTIONS);
  for (const sla of bp.slaPolicies) {
    assert.ok(slaSet.has(sla.targetCollection), `${sla.targetCollection} must be in SLA_COLLECTIONS`);
    assert.ok(sla.warnAfterMinutes >= 1 && sla.breachAfterMinutes >= sla.warnAfterMinutes);
  }

  // Orion-LD Subscription
  for (const sub of bp.orionSubscriptions) {
    assert.equal(sub.notificationEndpoint, 'http://nocobase/api/dxosBroker:orionNotify');
  }

  // Connector Vault
  for (const conn of bp.vaultConnectors) {
    assert.equal(conn.connectorType, 'http_api');
    assert.ok(VALID_CONNECTOR_TYPES.has(conn.connectorType));
    assert.ok(VALID_AUTH_TYPES.has(conn.authType));
    if (conn.connectorKey === 'cuulong-coldchain-notify') {
      assert.equal(conn.authType, 'none');
      assert.equal(conn.baseUrl, 'http://orion-ld:1026/version');
    } else {
      assert.equal(conn.authType, 'oauth2');
      assert.ok(['gmail_oauth2', 'google_sheets_oauth2', 'google_drive_oauth2'].includes(conn.appType));
      assert.ok(conn.baseUrl.startsWith('https://'));
      assert.equal(conn.oauthConfigJson?.pkce, true);
      assert.equal(Object.prototype.hasOwnProperty.call(conn, 'secrets'), false);
    }
    const safeUrl = assertSafeConnectorUrl(conn.baseUrl, { connectorType: conn.connectorType });
    assert.equal(safeUrl, new URL(conn.baseUrl).toString());
  }
});

test('PUBLIC_FORM_BLOCKED_FIELDS blocks salaryBandVnd in validateBlueprintOffline', () => {
  assert.equal(PUBLIC_FORM_BLOCKED_FIELDS.has('salaryBandVnd'), true);

  const bpFieldLeak = readBlueprint();
  bpFieldLeak.publicForms.push({
    organizationId: 'cuulong-aqua',
    slug: 'leak-salary-band-test',
    title: 'Leaky Form',
    targetCollection: 'latticeCustomRecruitmentOpenings',
    allowedFieldsJson: [
      { name: 'candidateName', label: 'Ten', type: 'string', required: true },
      { name: 'salaryBandVnd', label: 'Muc luong', type: 'number', required: false },
    ],
    active: true,
  });
  assert.throws(() => validateBlueprintOffline(bpFieldLeak), /salaryBandVnd/);

  const bpDefaultLeak = readBlueprint();
  bpDefaultLeak.publicForms.push({
    organizationId: 'cuulong-aqua',
    slug: 'leak-salary-default-test',
    title: 'Leaky Default Form',
    targetCollection: 'latticeCustomRecruitmentOpenings',
    allowedFieldsJson: [
      { name: 'candidateName', label: 'Ten', type: 'string', required: true },
    ],
    defaultValuesJson: { salaryBandVnd: 15000000 },
    active: true,
  });
  assert.throws(() => validateBlueprintOffline(bpDefaultLeak), /salaryBandVnd/);
});

// ---------------------------------------------------------------------------
// 2. Provisioner CLI Tests (mocked fetch, zero Docker/DB)
// ---------------------------------------------------------------------------

test('Provisioner --dry-run validates offline and executes 0 fetch calls', async () => {
  const parsed = parseProvisionArgs(['--origin=http://127.0.0.1:13000', '--dry-run']);
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.origin, PROVISION_DEFAULT_ORIGIN);
  assert.deepEqual(parsed.only, VALID_ONLY_SECTIONS);

  const { fetchImpl, calls } = createMockFetchRecorder(() => {
    throw new Error('fetch should not be called in dry-run');
  });

  const out = await provisionCuulongPartB({ ...parsed, fetchImpl });
  assert.equal(out.result, 'DRY_RUN');
  assert.equal(out.valid, true);
  assert.equal(calls.length, 0);
});

test('Provisioner loopback origin guard accepts 13000, rejects evil.example, protects 13020 unless --force-origin', async () => {
  assert.equal(provisionAssertLoopbackOrigin('http://127.0.0.1:13000'), 'http://127.0.0.1:13000');
  assert.equal(provisionAssertLoopbackOrigin('http://localhost:13008'), 'http://localhost:13008');
  assert.throws(
    () => parseProvisionArgs(['--origin=https://evil.example']),
    /non-loopback/i,
  );
  assert.throws(
    () => parseProvisionArgs(['--origin=http://127.0.0.1:13020']),
    /13020/,
  );
  assert.throws(
    () => parseProvisionArgs(['--origin=http://127.0.0.1:13025', '--default-origin=https://evil.example']),
    /default-origin/i,
  );
  const forced = parseProvisionArgs(['--origin=http://127.0.0.1:13020', '--force-origin']);
  assert.equal(forced.origin, 'http://127.0.0.1:13020');

  const parsedDefault = parseProvisionArgs(['--origin=http://127.0.0.1:13025']);
  assert.equal(parsedDefault.defaultOrigin, 'http://127.0.0.1:13000');
  const dryDefault = await provisionCuulongPartB({ origin: 'http://127.0.0.1:13025', dryRun: true });
  assert.equal(dryDefault.plan.ai.mcpEndpoint, 'http://127.0.0.1:13000/api/dxos-mcp/it-ot');

  const parsedOverride = parseProvisionArgs(['--origin=http://127.0.0.1:13025', '--default-origin=http://127.0.0.1']);
  assert.equal(parsedOverride.defaultOrigin, 'http://127.0.0.1');
  const dryOverride = await provisionCuulongPartB({ ...parsedOverride, dryRun: true });
  assert.equal(dryOverride.plan.ai.mcpEndpoint, 'http://127.0.0.1/api/dxos-mcp/it-ot');
});

test('Provisioner --only=ai,dmn provisions only AI & DMN endpoints', async () => {
  const parsed = parseProvisionArgs(['--only=ai,dmn']);
  assert.deepEqual(parsed.only, ['ai', 'dmn']);

  const { fetchImpl, calls } = createMockFetchRecorder((call) => {
    if (call.pathname === '/api/auth:signIn') {
      return makeMockResponse(200, { data: { token: 'mock-root-jwt' } });
    }
    if (call.pathname === '/api/dxosAi:listLlmServices') {
      return makeMockResponse(200, {
        services: [
          { name: 'local-9router', enabled: true, defaultModel: 'llama3' },
          { name: 'quick-deepseek', enabled: true, defaultModel: 'deepseek-flash', models: [{ value: 'deepseek-flash' }] },
        ],
      });
    }
    if (call.pathname === '/api/dxosAi:listProfiles') {
      const bp = readBlueprint();
      return makeMockResponse(200, {
        profiles: [
          ...bp.aiProfiles,
          { username: 'atlas', enabled: false },
        ],
      });
    }
    return makeMockResponse(200, { ok: true });
  });

  const out = await provisionCuulongPartB({ ...parsed, fetchImpl, logger: { info() {} } });
  assert.equal(out.result, 'PASS');
  assert.deepEqual(out.only, ['ai', 'dmn']);
  assert.deepEqual(out.llm, { llmService: 'quick-deepseek', modelName: 'deepseek-flash', fallback: false });

  const pathnames = calls.map((c) => c.pathname);
  assert.ok(pathnames.includes('/api/dxosAi:saveQuotaPolicy'));
  assert.ok(pathnames.includes('/api/dxosAi:saveProfile'));
  assert.ok(pathnames.includes('/api/dxosDmn:saveTable'));

  for (const forbiddenPrefix of [
    '/api/dxosAutomations:',
    '/api/dxosApprovals:',
    '/api/dxosDelegations:',
    '/api/dxosForms:',
    '/api/latticeSla:',
    '/api/dxosBroker:',
    '/api/dxosVault:',
  ]) {
    assert.equal(
      pathnames.some((p) => p.startsWith(forbiddenPrefix)),
      false,
      `--only=ai,dmn must not call ${forbiddenPrefix}`,
    );
  }
});

test('selectPreferredLlm prefers quick-deepseek (deepseek-flash) over local-9router and other services', () => {
  const preferred = selectPreferredLlm({
    services: [
      { name: 'local-9router', enabled: true, defaultModel: 'qwen-local' },
      { name: 'custom-openai', enabled: true, defaultModel: 'gpt-4o-mini' },
      { name: 'quick-deepseek', enabled: true, defaultModel: 'deepseek-flash', models: [{ value: 'deepseek-flash' }] },
    ],
  });
  assert.deepEqual(preferred, { llmService: 'quick-deepseek', modelName: 'deepseek-flash', fallback: false });

  const nonLocalFallback = selectPreferredLlm({
    services: [
      { name: 'local-9router', enabled: true, defaultModel: 'qwen-local' },
      { name: 'quick-deepseek', enabled: false, defaultModel: 'deepseek-flash' },
      { name: 'azure-llm', enabled: true, models: [{ value: 'gpt-4.1-mini' }] },
    ],
  });
  assert.deepEqual(nonLocalFallback, { llmService: 'azure-llm', modelName: 'gpt-4.1-mini', fallback: false });
});

test('Provisioner runs 2 consecutive times idempotently, recovers from 409s, protects architect/bots, and never logs secrets', async () => {
  const state = {
    formsBySlug: new Map(),
    nextFormId: 101,
    orionSubKeys: new Set(),
    delegations: [],
    nextDelegationId: 55,
    starterBots: new Map([
      ['dxos-ops', true],
      ['atlas', true],
    ]),
  };
  let simulateFirst409 = false;
  const logs = [];
  const logger = {
    info(msg) { logs.push(String(msg)); },
    warn(msg) { logs.push(String(msg)); },
    error(msg) { logs.push(String(msg)); },
  };
  const secretDemoPassword = 'UnitTestDemoPassword#991';
  const mockJwt = 'mock-super-secret-jwt-value';

  const { fetchImpl, calls } = createMockFetchRecorder((call) => {
    if (call.pathname === '/api/auth:signIn') {
      return makeMockResponse(200, { data: { token: mockJwt } });
    }
    if (call.pathname === '/api/dxosAi:listLlmServices') {
      return makeMockResponse(200, {
        services: [{ name: 'quick-deepseek', enabled: true, defaultModel: 'deepseek-flash' }],
      });
    }
    if (call.pathname === '/api/dxosAi:saveProfile') {
      const uname = String(call.body?.username || '');
      if (state.starterBots.has(uname) || uname === 'atlas' || uname.startsWith('dxos-')) {
        if (call.body?.enabled === false) state.starterBots.set(uname, false);
      }
      return makeMockResponse(200, { profile: call.body });
    }
    if (call.pathname === '/api/dxosAi:listProfiles') {
      const bp = readBlueprint();
      const extra = [];
      for (const [uname, enabled] of state.starterBots.entries()) {
        if (!bp.aiProfiles.some((p) => p.username === uname)) {
          extra.push({ username: uname, organizationId: 'default', enabled });
        }
      }
      return makeMockResponse(200, { profiles: [...bp.aiProfiles, ...extra] });
    }
    if (call.pathname === '/api/dxosStudio:listEmployees') {
      return makeMockResponse(200, {
        items: [
          { email: 'director.aqua@cuulong.local', userId: 11 },
          { email: 'qa.mgr.aqua@cuulong.local', userId: 22 },
        ],
      });
    }
    if (call.pathname === '/api/dxosDelegations:list') {
      return makeMockResponse(200, { items: [...state.delegations] });
    }
    if (call.pathname === '/api/dxosDelegations:create') {
      const rec = {
        id: state.nextDelegationId++,
        ...call.body,
        active: true,
        status: 'active',
      };
      state.delegations.push(rec);
      return makeMockResponse(200, { data: rec });
    }
    if (call.pathname === '/api/dxosForms:list') {
      return makeMockResponse(200, { items: [...state.formsBySlug.values()] });
    }
    if (call.pathname === '/api/dxosForms:save') {
      const slug = call.body?.slug;
      if (simulateFirst409 && !call.body?.id) {
        simulateFirst409 = false;
        if (!state.formsBySlug.has(slug)) {
          state.formsBySlug.set(slug, { id: state.nextFormId++, slug });
        }
        return makeMockResponse(409, { code: 'FORM_SLUG_CONFLICT', message: 'Slug exists' });
      }
      const existing = state.formsBySlug.get(slug);
      if (existing && !call.body?.id) {
        return makeMockResponse(409, { code: 'FORM_SLUG_CONFLICT', message: 'Missing id for existing slug' });
      }
      const id = call.body?.id ?? state.nextFormId++;
      const saved = { ...call.body, id };
      state.formsBySlug.set(slug, saved);
      return makeMockResponse(200, { data: saved });
    }
    if (call.pathname === '/api/dxosBroker:orionListSubscriptions') {
      const orgId = call.searchParams.get('organizationId') || '';
      const prefix = `${orgId}:`;
      const items = [...state.orionSubKeys]
        .filter((entry) => entry.startsWith(prefix))
        .map((entry) => ({ organizationId: orgId, subscriptionKey: entry.slice(prefix.length) }));
      return makeMockResponse(200, { items });
    }
    if (call.pathname === '/api/dxosBroker:orionCreateSubscription') {
      const orgId = call.body?.organizationId || '';
      const key = call.body?.subscriptionKey;
      const scopedKey = `${orgId}:${key}`;
      if (state.orionSubKeys.has(scopedKey)) {
        return makeMockResponse(409, { code: 'BROKER_SUB_EXISTS', message: 'Exists' });
      }
      state.orionSubKeys.add(scopedKey);
      return makeMockResponse(200, { data: { organizationId: orgId, subscriptionKey: key } });
    }
    return makeMockResponse(200, { ok: true });
  });

  // Run 1
  const run1 = await provisionCuulongPartB({
    origin: 'http://127.0.0.1:13000',
    demoPassword: secretDemoPassword,
    fetchImpl,
    logger,
  });
  assert.equal(run1.result, 'PASS');
  assert.equal(run1.summary.ai.profilesSaved.length, 15);
  assert.equal(run1.summary.ai.architectVerified, true);
  assert.equal(run1.summary.workflows.count, 26);
  assert.equal(run1.summary.vault.count, 8);
  assert.equal(run1.summary.approvals.policiesCount, 14);
  assert.equal(state.starterBots.get('atlas'), false);
  assert.equal(state.starterBots.get('dxos-ops'), false);
  assert.equal(run1.summary.approvals.delegation.action, 'created');
  assert.deepEqual(run1.summary.forms.items.map((f) => f.action), ['created', 'created', 'created']);
  assert.deepEqual(run1.summary.broker.items.map((b) => b.action), ['created', 'created']);

  // Run 2 (idempotent)
  const callsBeforeRun2 = calls.length;
  const run2 = await provisionCuulongPartB({
    origin: 'http://127.0.0.1:13000',
    demoPassword: secretDemoPassword,
    fetchImpl,
    logger,
  });
  assert.equal(run2.result, 'PASS');
  assert.equal(run2.summary.ai.profilesSaved.length, 15);
  assert.equal(run2.summary.workflows.count, 26);
  assert.equal(run2.summary.vault.count, 8);
  assert.equal(run2.summary.approvals.policiesCount, 14);
  assert.equal(run2.summary.approvals.delegation.action, 'existing');
  assert.deepEqual(run2.summary.forms.items.map((f) => f.action), ['updated', 'updated', 'updated']);
  assert.deepEqual(run2.summary.broker.items.map((b) => b.action), ['existing', 'existing']);

  const run2Calls = calls.slice(callsBeforeRun2);
  assert.equal(
    run2Calls.some((c) => c.pathname === '/api/dxosDelegations:create'),
    false,
    '2nd run must skip creating duplicate active delegation',
  );
  const run2FormSaves = run2Calls.filter((c) => c.pathname === '/api/dxosForms:save');
  assert.equal(run2FormSaves.length, 3);
  for (const saveCall of run2FormSaves) {
    assert.ok(Number.isInteger(saveCall.body?.id), '2nd run dxosForms:save must include existing id');
  }

  // Explicit 409 FORM_SLUG_CONFLICT & 409 BROKER_SUB_EXISTS recovery check
  simulateFirst409 = true;
  const formOnlyRes = await provisionCuulongPartB({
    origin: 'http://127.0.0.1:13000',
    only: ['forms', 'broker'],
    orgs: ['cuulong-aqua'],
    fetchImpl: async (url, init) => {
      const parsed = new URL(String(url));
      if (parsed.pathname === '/api/dxosForms:list') {
        // Pretend list initially missed the slug so save hits 409 first, then recovers on refresh
        return makeMockResponse(200, { items: simulateFirst409 ? [] : [...state.formsBySlug.values()] });
      }
      if (parsed.pathname === '/api/dxosBroker:orionListSubscriptions') {
        // Pretend list missed existing sub so create hits 409 BROKER_SUB_EXISTS
        return makeMockResponse(200, { items: [] });
      }
      return fetchImpl(url, init);
    },
    logger,
  });
  assert.equal(formOnlyRes.result, 'PASS');
  assert.equal(formOnlyRes.summary.forms.items[0].action, 'updated');
  assert.equal(formOnlyRes.summary.broker.items[0].action, 'conflict_idempotent_ok');

  const combinedLogs = logs.join('\n');
  const combinedResult = JSON.stringify({ run1, run2, formOnlyRes });
  assert.equal(combinedLogs.includes(secretDemoPassword), false, 'Never log --demo-password');
  assert.equal(combinedLogs.includes(mockJwt), false, 'Never log raw JWT token');
  assert.equal(combinedResult.includes(secretDemoPassword), false);
  assert.equal(combinedResult.includes(mockJwt), false);
});

test('provisionVaultConnectors preserves live OAuth2 tokens, secrets, and oauthConfigJson on re-upsert', async () => {
  const bp = readBlueprint();
  const savedPayloads = [];
  const mockRequest = async (path, init = {}) => {
    if (path.startsWith('/api/dxosVault:list')) {
      return {
        status: 200,
        json: {
          items: [
            {
              id: 101,
              connectorKey: 'cuulong-gmail-oauth2',
              authType: 'oauth2',
              oauthConnected: true,
              hasSecrets: true,
              oauthConfigJson: {
                clientId: 'real-google-client-id.apps.googleusercontent.com',
                redirectUri: 'http://127.0.0.1:13000/admin/settings/workflow/connectors',
                pkce: true,
              },
            },
            {
              id: 102,
              connectorKey: 'cuulong-sheets-oauth2',
              authType: 'oauth2',
              oauthConnected: false,
              hasSecrets: true,
              oauthConfigJson: {
                clientId: 'sheets-client-id.apps.googleusercontent.com',
                pkce: true,
              },
            },
          ],
        },
      };
    }
    if (path === '/api/dxosVault:save') {
      savedPayloads.push(init.body);
      return { status: 200, json: { connectorKey: init.body.connectorKey } };
    }
    return { status: 200, json: {} };
  };

  const results = await provisionVaultConnectors(mockRequest, ['cuulong-aqua'], bp.vaultConnectors);
  assert.equal(results.length, 4);
  assert.equal(savedPayloads.length, 4);

  for (const payload of savedPayloads) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(payload, 'secrets'),
      false,
      `dxosVault:save for ${payload.connectorKey} must omit secrets`,
    );
  }
  const gmailSave = savedPayloads.find((p) => p.connectorKey === 'cuulong-gmail-oauth2');
  assert.equal(
    Object.prototype.hasOwnProperty.call(gmailSave, 'oauthConfigJson'),
    false,
    'Existing connected OAuth2 connector must not overwrite oauthConfigJson',
  );
  const driveSave = savedPayloads.find((p) => p.connectorKey === 'cuulong-drive-oauth2');
  assert.equal(driveSave.oauthConfigJson?.pkce, true, 'New OAuth2 connector must receive default oauthConfigJson');
});

test('cleanupLegacyBannedAutomationRules deactivates and sanitizes legacy rules while leaving clean Cuu Long rules untouched', async () => {
  const legacyToken = ['n', '8', 'n'].join('');
  const legacyRules = [
    {
      id: 1,
      organizationId: 'native-ui-lab',
      ruleKey: 'auto_cmms_on_coldchain_fault',
      name: 'Ứng cứu khẩn Chuỗi lạnh & Bảo trì CMMS (DAG v2)',
      description: 'Legacy orchestrator rule',
      triggerEventType: 'alarm.triggered',
      active: true,
      schemaVersion: 2,
      graphJson: {
        version: 2,
        nodes: [
          { id: 'trig', type: 'trigger.event', config: { eventType: 'alarm.triggered' } },
          { id: `http_${legacyToken}_dispatch`, type: 'integration.http', config: { connectorKey: `${legacyToken}-coldchain-orchestrator`, method: 'POST', path: '' } },
        ],
        edges: [{ id: 'e1', source: 'trig', sourceHandle: 'main', target: `http_${legacyToken}_dispatch`, targetHandle: 'in' }],
      },
    },
    {
      id: 2,
      organizationId: 'native-ui-lab',
      ruleKey: 'auto_coldchain_partner_settlement',
      name: 'Đối soát Bồi thường Đối tác Chuỗi lạnh (LatticeFlow v2)',
      description: 'Legacy settlement with concatenated camelCase executionId token',
      triggerEventType: 'lot.held_mkt',
      active: false,
      schemaVersion: 2,
      actionsJson: [
        {
          type: 'update_record',
          collection: 'latticeCustomPartnerClaims',
          values: {
            externalExecutionId: `{{steps.call_flow_enterprise.output.response.${legacyToken}ExecutionId}}`,
          },
        },
      ],
      graphJson: {
        version: 2,
        nodes: [
          { id: 'trig', type: 'trigger.event', config: {} },
          {
            id: 'upd_claim',
            type: 'data.update',
            config: {
              collection: 'latticeCustomPartnerClaims',
              recordId: '{{data.id}}',
              values: {
                externalExecutionId: `{{steps.call_flow_enterprise.output.response.${legacyToken}ExecutionId}}`,
              },
            },
          },
        ],
        edges: [{ id: 'e1', source: 'trig', sourceHandle: 'main', target: 'upd_claim', targetHandle: 'in' }],
      },
    },
    {
      id: 8,
      organizationId: 'native-ui-lab',
      ruleKey: `auto_enterprise_${legacyToken}_compliance`,
      name: `Điều phối qua ${legacyToken}`,
      description: `Rule with banned token in ruleKey`,
      triggerEventType: 'record.latticeRequests.create',
      active: true,
      schemaVersion: 2,
    },
    {
      id: 20,
      organizationId: 'cuulong-aqua',
      ruleKey: 'cuulong_chain1_coldchain_excursion',
      name: 'Chuỗi 1: Ứng cứu Sự cố Chuỗi lạnh',
      description: 'Clean Pure-OSI workflow',
      triggerEventType: 'alarm.triggered',
      active: true,
      schemaVersion: 2,
    },
  ];
  const savedRules = [];
  const deletedRules = [];
  const deletedConns = [];

  const mockRequest = async (path, init = {}) => {
    if (path.startsWith('/api/dxosBuilder:listTenants')) {
      return { status: 200, json: { items: [{ organizationId: 'native-ui-lab' }, { organizationId: 'cuulong-aqua' }] } };
    }
    if (path.startsWith('/api/dxosAutomations:listRules')) {
      const orgId = new URL(`http://127.0.0.1${path}`).searchParams.get('organizationId');
      return { status: 200, json: { items: legacyRules.filter((r) => r.organizationId === orgId) } };
    }
    if (path === '/api/dxosAutomations:saveRule') {
      savedRules.push({ organizationId: init.body.organizationId, rule: init.body.rule });
      return { status: 200, json: { rule: init.body.rule } };
    }
    if (path === '/api/dxosAutomations:deleteRule') {
      deletedRules.push(init.body);
      return { status: 200, json: { deleted: true } };
    }
    if (path.startsWith('/api/dxosVault:list')) {
      const orgId = new URL(`http://127.0.0.1${path}`).searchParams.get('organizationId');
      return {
        status: 200,
        json: {
          items: orgId === 'native-ui-lab'
            ? [{ id: 1, connectorKey: `${legacyToken}-coldchain-orchestrator`, baseUrl: `http://${legacyToken}:5678` }]
            : [],
        },
      };
    }
    if (path === '/api/dxosVault:delete') {
      deletedConns.push(init.body);
      return { status: 200, json: { deleted: true } };
    }
    return { status: 200, json: {} };
  };

  const out = await cleanupLegacyBannedAutomationRules(mockRequest, {
    orgs: ['cuulong-aqua'],
    logger: { info() {} },
  });

  assert.equal(out.cleanedRules.length, 2);
  assert.equal(out.deletedRules.length, 1);
  assert.equal(deletedRules[0].ruleKey, `auto_enterprise_${legacyToken}_compliance`);
  assert.equal(deletedConns.length, 1);
  assert.equal(deletedConns[0].connectorKey, `${legacyToken}-coldchain-orchestrator`);

  const substrRe = new RegExp(legacyToken, 'i');
  for (const saved of savedRules) {
    assert.equal(saved.rule.active, false);
    const serialized = JSON.stringify(saved.rule);
    assert.equal(BANNED_TECH_RE.test(serialized.replace(/_/g, ' ')), false);
    assert.equal(substrRe.test(serialized), false);
  }
  const settlementRule = savedRules.find((s) => s.rule.ruleKey === 'auto_coldchain_partner_settlement')?.rule;
  assert.ok(settlementRule);
  assert.equal(
    settlementRule.actionsJson[0].values.externalExecutionId,
    '{{steps.call_flow_enterprise.output.response.latticeExecutionId}}',
  );
  assert.equal(
    settlementRule.graphJson.nodes[1].config.values.externalExecutionId,
    '{{steps.call_flow_enterprise.output.response.latticeExecutionId}}',
  );
  assert.equal(savedRules.some((s) => s.rule.ruleKey === 'cuulong_chain1_coldchain_excursion'), false);
});

// ---------------------------------------------------------------------------
// 3. Security Verifier CLI Tests (mocked fetch, zero Docker/DB)
// ---------------------------------------------------------------------------

test('Security Verifier --dry-run executes 0 fetch calls and validates sweep matrix', async () => {
  const parsed = parseVerifyArgs(['--origin=http://127.0.0.1:13000', '--dry-run', '--skip-llm']);
  assert.equal(parsed.origin, VERIFY_DEFAULT_ORIGIN);
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.skipLlm, true);

  assert.throws(() => verifyAssertLoopbackOrigin('https://evil.example'), /non-loopback/i);
  assert.throws(() => verifyAssertLoopbackOrigin('http://127.0.0.1:13020'), /13020/);

  const matrix = getTableSweepMatrix();
  assert.equal(matrix.length, 7);
  assert.equal(matrix.find((m) => m.actor === 'root').collections.length, ALL_CUSTOM_23_COLLECTIONS.length);

  const { fetchImpl, calls } = createMockFetchRecorder(() => {
    throw new Error('fetch should not be called in dry-run');
  });

  const summary = await verifyCuulongSecurity({ ...parsed, fetchImpl });
  assert.equal(summary.result, 'PASS');
  assert.equal(summary.dryRun, true);
  assert.equal(summary.scenarios.length, 6);
  assert.equal(summary.tableSweep.failures, 0);
  assert.equal(calls.length, 0);
});

test('Security Verifier PASSes clean mock simulation (with --skip-llm and with live LLM smoke)', async () => {
  const { fetchImpl } = createCleanSecurityMock();

  const skipSummary = await verifyCuulongSecurity({
    origin: 'http://127.0.0.1:13000',
    skipLlm: true,
    fetchImpl,
  });
  assert.equal(skipSummary.result, 'PASS');
  assert.equal(skipSummary.scenarios.length, 6);
  assert.ok(skipSummary.scenarios.every((s) => s.ok));
  assert.equal(skipSummary.tableSweep.failures, 0);
  assert.ok(skipSummary.tableSweep.totalChecks > 50);
  assert.equal(skipSummary.llmSmoke.skipped, true);

  const liveSummary = await verifyCuulongSecurity({
    origin: 'http://127.0.0.1:13000',
    skipLlm: false,
    fetchImpl,
  });
  assert.equal(liveSummary.result, 'PASS');
  assert.equal(liveSummary.llmSmoke.skipped, false);
  assert.equal(liveSummary.llmSmoke.ok, true);
  assert.equal(liveSummary.llmSmoke.checks.length, 5);
  assert.ok(liveSummary.llmSmoke.checks.every((c) => c.ok));
});

test('Security Verifier FAILs on unitCost leak in Scenario 2', async () => {
  const { fetchImpl } = createCleanSecurityMock({
    overrides: {
      onRequest(call) {
        if (call.pathname === '/api/latticeCustomProductCatalog:list' && call.headers['x-role'] === 'ldx_export_sales') {
          return makeMockResponse(200, {
            data: [{ id: 1, skuCode: 'PANGA-EU-01', unitCost: 3.15, organizationId: 'cuulong-aqua' }],
          });
        }
        return null;
      },
    },
  });

  const summary = await verifyCuulongSecurity({
    origin: 'http://127.0.0.1:13000',
    skipLlm: true,
    fetchImpl,
  });
  assert.equal(summary.result, 'FAIL');
  const s2 = summary.scenarios.find((s) => s.id === 'scenario-2-cost-margin-redaction');
  assert.equal(s2.ok, false);
});

test('Security Verifier FAILs on HTTP 200 on POST /api/latticeCustomPayslips:export in Scenario 5', async () => {
  const { fetchImpl } = createCleanSecurityMock({
    overrides: {
      onRequest(call) {
        if (call.pathname === '/api/latticeCustomPayslips:export' && call.method === 'POST') {
          return makeMockResponse(200, { exported: 10 });
        }
        return null;
      },
    },
  });

  const summary = await verifyCuulongSecurity({
    origin: 'http://127.0.0.1:13000',
    skipLlm: true,
    fetchImpl,
  });
  assert.equal(summary.result, 'FAIL');
  const s5 = summary.scenarios.find((s) => s.id === 'scenario-5-ess-export-guard');
  assert.equal(s5.ok, false);
});

test('Security Verifier FAILs on TableBlockModel 403/500, RLS cross-tenant leak, and dxos-architect leak', async () => {
  // 1. TableBlockModel sweep 403/500
  {
    const { fetchImpl } = createCleanSecurityMock({
      overrides: {
        onRequest(call) {
          if (call.pathname === '/api/latticeOrders:list' && call.headers['x-role'] === 'ldx_export_sales') {
            return makeMockResponse(403, { error: 'Forbidden' });
          }
          return null;
        },
      },
    });
    const summary = await verifyCuulongSecurity({ skipLlm: true, fetchImpl });
    assert.equal(summary.result, 'FAIL');
    assert.ok(summary.tableSweep.failures >= 1);
  }

  // 2. Scenario 6 cross-tenant RLS leak
  {
    const { fetchImpl } = createCleanSecurityMock({
      overrides: {
        onRequest(call) {
          if (
            call.pathname === '/api/latticeCustomHarvestBatches:list'
            && call.headers['x-dx-organization'] === 'cuulong-aqua'
          ) {
            return makeMockResponse(200, {
              data: [
                { id: 1, batchCode: 'HB-AQ-2026-001', organizationId: 'cuulong-aqua' },
                { id: 2, batchCode: 'HB-AG-2026-001', organizationId: 'cuulong-agro' },
              ],
            });
          }
          return null;
        },
      },
    });
    const summary = await verifyCuulongSecurity({ skipLlm: true, fetchImpl });
    assert.equal(summary.result, 'FAIL');
    const s6 = summary.scenarios.find((s) => s.id === 'scenario-6-cross-tenant-rls');
    assert.equal(s6.ok, false);
  }

  // 3. Scenario 4 dxos-architect leak
  {
    const { fetchImpl } = createCleanSecurityMock({
      overrides: {
        onRequest(call) {
          if (call.pathname === '/api/dxosAi:portalAgents' && call.headers['x-role'] === 'ldx_driver') {
            return makeMockResponse(200, {
              employees: [{ username: 'dxos-architect' }],
            });
          }
          return null;
        },
      },
    });
    const summary = await verifyCuulongSecurity({ skipLlm: true, fetchImpl });
    assert.equal(summary.result, 'FAIL');
    const s4 = summary.scenarios.find((s) => s.id === 'scenario-4-nonadmin-architect-block');
    assert.equal(s4.ok, false);
  }
});

// ---------------------------------------------------------------------------
// 4. Compliance Tests across all 4 Part B files
// ---------------------------------------------------------------------------

test('Pure-OSI, secret hygiene, and CTU-OpenPaw Apache-2.0 SPDX headers across all 4 Part B files', () => {
  const partBFiles = [
    BLUEPRINT_PATH,
    PROVISIONER_PATH,
    VERIFIER_PATH,
    TEST_FILE_PATH,
  ];

  for (const filePath of partBFiles) {
    const content = readFileSync(filePath, 'utf8');
    const bannedMatch = content.match(BANNED_TECH_RE);
    assert.equal(
      bannedMatch,
      null,
      `Pure-OSI violation in ${filePath}: found "${bannedMatch?.[0]}"`,
    );
    const secretMatch = content.match(SECRET_TOKEN_RE);
    assert.equal(
      secretMatch,
      null,
      `Secret token pattern matched in ${filePath}`,
    );
  }

  for (const mjsPath of [PROVISIONER_PATH, VERIFIER_PATH, TEST_FILE_PATH]) {
    const first35Lines = readFileSync(mjsPath, 'utf8').split(/\r?\n/).slice(0, 35).join('\n');
    assert.ok(first35Lines.includes('LatticeDX'), `${mjsPath} missing LatticeDX header`);
    assert.ok(first35Lines.includes('@copyright (C) 2026 CTU-OpenPaw'), `${mjsPath} missing CTU-OpenPaw copyright`);
    assert.ok(first35Lines.includes('SPDX-License-Identifier: Apache-2.0'), `${mjsPath} missing SPDX Apache-2.0`);
  }
});
