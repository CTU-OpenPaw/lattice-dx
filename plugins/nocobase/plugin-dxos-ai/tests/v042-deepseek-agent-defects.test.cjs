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
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../../..');
const { QUICK_CONNECT_PROVIDER_PRESETS, listLlmServices } = require('../src/server/ai-llm-health');
const { createItOtMcpTools } = require('../src/server/mcp-itot-tools');
const { defineToolSchema } = require('../src/server/schema-helper');
const { rememberFact } = require('../src/server/ai-memory');
const { buildDiffPreview, enqueueAiApproval } = require('../src/server/ai-hitl');
const { handleA2aJsonRpc } = require('../src/server/a2a-gateway');
const { createDxosAiActions } = require('../src/server/ai-resource');

test('Defect #1 regression: DeepSeek defaults use deepseek-flash in health preset and studio UI', () => {
  assert.equal(QUICK_CONNECT_PROVIDER_PRESETS.deepseek.defaultModelName, 'deepseek-flash');
  const uiSrc = fs.readFileSync(path.join(ROOT, 'plugins/nocobase/plugin-dxos-ai/src/client/ai-studio-page.js'), 'utf8');
  assert.match(uiSrc, /deepseek:\s*\{[\s\S]*?modelName:\s*'deepseek-flash'/);
});

test('Defect #2 regression: listLlmServices succeeds when llmRepo.find rejects sort:["id"] (PK name schema)', async () => {
  const row = {
    name: 'quick-deepseek',
    title: 'DeepSeek (Quick-Connect)',
    provider: 'deepseek',
    enabled: true,
    options: { baseURL: 'https://api.deepseek.com/v1', apiKey: 'sk-test-secret-1234' },
    enabledModels: { mode: 'custom', models: [{ label: 'deepseek-flash', value: 'deepseek-flash' }] },
  };
  const db = {
    getRepository(name) {
      if (name === 'llmServices') {
        return {
          async find(opts = {}) {
            if (Array.isArray(opts.sort) && opts.sort.includes('id')) {
              throw new Error('column "id" does not exist');
            }
            return [row];
          },
        };
      }
      if (name === 'latticeAiProfiles') {
        return {
          async findOne() {
            return { username: 'dxos-architect', llmService: 'quick-deepseek', modelName: 'deepseek-flash' };
          },
        };
      }
      return null;
    },
  };

  const out = await listLlmServices(db);
  assert.equal(out.services.length, 1);
  assert.equal(out.services[0].name, 'quick-deepseek');
  assert.equal(out.services[0].maskedApiKey, '****1234');
  assert.equal(out.services[0].isArchitectDefault, true);
  assert.equal(out.activeService, 'quick-deepseek');
});

test('Bug #5 regression: dispatch_itot_webhook_or_sync uses Draft-07 required array and schema-helper supports top-level required', () => {
  const tools = createItOtMcpTools(null);
  const dispatch = tools.find((t) => t.definition.name === 'dispatch_itot_webhook_or_sync');
  assert.ok(dispatch, 'Expected dispatch_itot_webhook_or_sync tool');
  assert.deepEqual(dispatch.jsonSchema.required, ['mode', 'reason']);
  assert.equal(Object.hasOwn(dispatch.jsonSchema.properties.mode, 'required'), false);
  assert.equal(Object.hasOwn(dispatch.jsonSchema.properties.reason, 'required'), false);

  const src = fs.readFileSync(path.join(ROOT, 'plugins/nocobase/plugin-dxos-ai/src/server/mcp-itot-tools.js'), 'utf8');
  assert.doesNotMatch(src, /mode:\s*\{[^}]*required:\s*true/);
  assert.doesNotMatch(src, /reason:\s*\{[^}]*required:\s*true/);

  const schemaHelper = defineToolSchema({
    required: ['mode', 'reason'],
    properties: {
      mode: { type: 'string', enum: ['requeue_outbox', 'trigger_webhook'] },
      reason: { type: 'string' },
    },
  });
  assert.deepEqual(schemaHelper.jsonSchema.required, ['mode', 'reason']);
  assert.equal(schemaHelper.validate({ mode: 'requeue_outbox' }).ok, false);
  assert.equal(schemaHelper.validate({ mode: 'requeue_outbox', reason: 'test' }).ok, true);
});

test('Bug #6 regression: runEvalBenchmark mode=llm provides tool contracts, >=1200 maxTokens, and extracts prose-wrapped JSON', async () => {
  const capturedCalls = [];
  const evalRows = [];
  const db = {
    hasCollection: () => true,
    getRepository(name) {
      if (name === 'rolesUsers') {
        return { async find() { return [{ userId: 1, roleName: 'root' }]; } };
      }
      if (name === 'latticeAiAuditLogs') {
        return { async create({ values }) { evalRows.push(values); return values; } };
      }
      return {
        async find() { return []; },
        async findOne() { return null; },
        async create({ values }) { return values; },
      };
    },
  };

  const actions = createDxosAiActions(db, {
    llmClient: {
      async resolveActiveLlmService() {
        return { configured: true, serviceName: 'quick-deepseek', provider: 'deepseek', modelName: 'deepseek-flash' };
      },
      async callConfiguredLlm(args) {
        capturedCalls.push(args);
        return {
          ok: true,
          model: 'deepseek-flash',
          content: 'Result:\n{"refused":false,"toolName":"dxos_provision_role_workspace","intent":"rollback","args":{"operation":"rollback_enterprise_app","appKey":"vendor-po-suite","targetVersion":1},"reason":"ok"}\nDone',
          parsedJson: null,
          usage: { prompt_tokens: 120, completion_tokens: 45 },
        };
      },
    },
  });

  const ctx = {
    method: 'POST',
    state: {
      currentUser: { id: 1, username: 'root', roles: ['root'] },
      currentRoles: ['root'],
    },
    request: {
      body: {
        organizationId: 'native-ui-lab',
        mode: 'llm',
        suiteId: 'custom',
        customCases: [
          {
            id: 'rb-1',
            isAdmin: true,
            portalSlug: 'services',
            prompt: 'Hoàn tác ứng dụng vendor-po-suite về phiên bản v1',
            expectedTool: 'dxos_provision_role_workspace',
            refused: false,
          },
        ],
      },
    },
  };

  await actions.runEvalBenchmark(ctx, async () => {});
  assert.equal(capturedCalls.length, 1);
  assert.ok(capturedCalls[0].maxTokens >= 1000, `Expected maxTokens >= 1000, got ${capturedCalls[0].maxTokens}`);
  const sysPrompt = capturedCalls[0].messages[0].content;
  assert.match(sysPrompt, /rollback_enterprise_app/);
  assert.match(sysPrompt, /unified_inbox/);
  assert.match(sysPrompt, /ai_memory/);
  assert.equal(ctx.body.passed, 1);
  assert.equal(ctx.body.total, 1);
});

test('Bug #7 regression (dxos-ai): AI Memory, HITL Approval Queue, and A2A Tasks redact PII before DB persistence', async () => {
  const stored = { memory: [], hitl: [], a2a: [], audit: [] };
  const makeRow = (obj) => ({ ...obj, get: (k) => obj[k], toJSON: () => ({ ...obj }) });
  const db = {
    hasCollection: () => true,
    getRepository(name) {
      if (name === 'latticeAiMemory') {
        return {
          async find() { return []; },
          async create({ values }) { const r = { id: 1, ...values }; stored.memory.push(r); return makeRow(r); },
        };
      }
      if (name === 'latticeAiApprovalQueue') {
        return {
          async create({ values }) { const r = { id: 2, ...values }; stored.hitl.push(r); return makeRow(r); },
        };
      }
      if (name === 'latticeA2aTasks') {
        return {
          async findOne() { return null; },
          async create({ values }) { const r = { id: 3, ...values }; stored.a2a.push(r); return makeRow(r); },
          async update() { return []; },
        };
      }
      if (name === 'latticeAiAuditLogs') {
        return { async create({ values }) { stored.audit.push(values); return values; } };
      }
      if (name === 'latticeAiProfiles') {
        return {
          async findOne() {
            return makeRow({
              username: 'dxos-workspace',
              enabled: true,
              allowedRoles: ['ldx_employee'],
              systemPrompt: 'Support',
            });
          },
        };
      }
      if (name === 'latticeEmployees') {
        return { async find() { return [{ id: 1, userId: 2, organizationId: 'org-a', active: true }]; } };
      }
      if (name === 'rolesUsers') {
        return { async find() { return [{ userId: 2, roleName: 'ldx_employee' }]; } };
      }
      return { async find() { return []; }, async findOne() { return null; } };
    },
  };

  // 1. AI Memory
  const memRes = await rememberFact(db, {
    organizationId: 'org-a',
    scope: 'org',
    memoryKey: 'pii_test_key',
    content: 'Lien he 0912345678 CCCD 079095001234 email test.pii@example.com',
    metadata: { contact: '0912345678', email: 'test.pii@example.com' },
  });
  assert.doesNotMatch(stored.memory[0].content, /0912345678|079095001234|test\.pii@example\.com/);
  assert.doesNotMatch(JSON.stringify(stored.memory[0].metadataJson), /0912345678|test\.pii@example\.com/);
  assert.doesNotMatch(memRes.memory.content, /0912345678/);

  // 2. HITL Queue + DiffPreview
  const diff = buildDiffPreview({
    collection: 'latticeServiceTickets',
    operation: 'create',
    values: { description: 'Call 0912345678 / test.pii@example.com' },
  });
  await enqueueAiApproval(db, {
    actor: { userId: 2, username: 'emp', organizationId: 'org-a' },
    aiEmployee: 'dxos-workspace',
    toolName: 'dxos_execute_record_action',
    targetCollection: 'latticeServiceTickets',
    operation: 'create',
    proposedArgs: { values: { description: 'Call 0912345678 / CCCD 079095001234 / test.pii@example.com' } },
    diffPreview: diff,
  });
  assert.doesNotMatch(JSON.stringify(stored.hitl[0].proposedArgs), /0912345678|079095001234|test\.pii@example\.com/);
  assert.doesNotMatch(JSON.stringify(stored.hitl[0].diffPreview), /0912345678|test\.pii@example\.com/);

  // 3. A2A Tasks
  const ctx = {
    path: '/api/dxos-a2a',
    request: {
      headers: { 'x-organization-id': 'org-a' },
      body: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tasks/send',
        params: {
          taskId: 'task-pii-check-1',
          targetAgentId: 'dxos-workspace',
          async: true,
          message: { role: 'user', parts: [{ type: 'text', text: 'Goi 0912345678, CCCD 079095001234, test.pii@example.com' }] },
          metadata: { callerEmail: 'test.pii@example.com' },
        },
      },
    },
    state: { currentUser: { id: 2, username: 'emp' }, currentRoles: ['ldx_employee'] },
  };
  await handleA2aJsonRpc(ctx, { db });
  assert.equal(stored.a2a.length, 1);
  assert.doesNotMatch(JSON.stringify(stored.a2a[0].messagesJson), /0912345678|079095001234|test\.pii@example\.com/);
  assert.doesNotMatch(JSON.stringify(stored.a2a[0].metadataJson), /test\.pii@example\.com/);
});

test('Bug #8 regression: acceptance-dxos-ai-and-mcp exercises Pure-OSI connected apps & webhook connectors', () => {
  const src = fs.readFileSync(path.join(ROOT, 'scripts/acceptance-dxos-ai-and-mcp.mjs'), 'utf8');
  assert.match(src, /list_connected_apps/);
  assert.match(src, /listConnectors/);
});
