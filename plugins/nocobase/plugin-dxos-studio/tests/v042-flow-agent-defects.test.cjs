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

const { resolveActiveLlmService, redactPiiForLlm } = require('../src/server/flow/llm-client');
const { collectHostTools, resolveAgentTools, enqueueAgentHitlApproval } = require('../src/server/flow/agent-tools-bridge');
const { sanitizeTraceData } = require('../src/server/flow/trace-sanitizer');
const { scrubAndCapHttpBody, redactJsonQuotedSecrets } = require('../src/server/flow/security-helpers');

test('Defect #1 regression (flow): resolveActiveLlmService defaults deepseek to deepseek-flash', async () => {
  const db = {
    getRepository(name) {
      if (name === 'llmServices') {
        return {
          async find() {
            return [{ name: 'quick-deepseek', provider: 'deepseek', enabled: true, options: { apiKey: 'sk-test-1234' } }];
          },
        };
      }
      return null;
    },
  };
  const svc = await resolveActiveLlmService(db, {});
  assert.equal(svc.configured, true);
  assert.equal(svc.modelName, 'deepseek-flash');
  assert.equal(svc.baseURL, 'https://api.deepseek.com/v1');
});

test('Bug #4 regression: collectHostTools and resolveAgentTools handle non-iterable toolsManager.listTools() safely', () => {
  const brokenApp = {
    pm: {
      get(key) {
        if (key !== 'ai') return null;
        return {
          ai: {
            toolsManager: {
              listTools() {
                return {
                  custom_lookup: { description: 'Lookup item', async execute() { return { ok: true }; } },
                  empty_entry: null,
                };
              },
            },
          },
        };
      },
    },
    toolsManager: {
      listTools() {
        throw new Error('unexpected toolsManager failure');
      },
    },
  };

  const pool = collectHostTools(brokenApp, null, {});
  assert.equal(pool.has('custom_lookup'), true);

  const resolved = resolveAgentTools({
    cfg: { tools: ['custom_lookup', 'memory_store', 'memory_recall'], memoryScope: 'org' },
    db: null,
    app: brokenApp,
    options: {},
    orgId: 'org-a',
    context: { actor: { userId: 1, roles: ['ldx_manager'] } },
  });
  assert.equal(resolved.allowedMap.has('custom_lookup'), true);
  assert.equal(resolved.allowedMap.has('memory_store'), true);
});

test('Bug #7 regression (flow): trace-sanitizer, flow memory_store, and HITL enqueue redact PII', async () => {
  const stored = { memory: [], hitl: [] };
  const db = {
    getRepository(name) {
      if (name === 'latticeAiMemory') {
        return {
          async findOne() { return null; },
          async create({ values }) { const r = { id: 1, ...values }; stored.memory.push(r); return r; },
        };
      }
      if (name === 'latticeAiApprovalQueue') {
        return {
          async create({ values }) { const r = { id: 2, ...values }; stored.hitl.push(r); return r; },
        };
      }
      return null;
    },
  };

  // 1. Trace sanitizer
  const trace = sanitizeTraceData({
    phone: '0912345678',
    cccd: '079095001234',
    email: 'pii.flow@example.com',
    nested: { note: 'Khach 0912345678 gui mail pii.flow@example.com' },
  });
  const traceJson = JSON.stringify(trace);
  assert.doesNotMatch(traceJson, /0912345678|079095001234|pii\.flow@example\.com/);

  // 2. Flow agent memory_store
  const resolved = resolveAgentTools({
    cfg: { tools: ['memory_store'], memoryScope: 'org' },
    db,
    app: {},
    options: {},
    orgId: 'org-a',
    context: { actor: { userId: 1, roles: ['ldx_manager'] } },
  });
  await resolved.allowedMap.get('memory_store').execute({
    memoryKey: 'flow_pii_key',
    content: 'SDT 0912345678 va email pii.flow@example.com',
    title: 'Ho so 079095001234',
  });
  assert.equal(stored.memory.length, 1);
  assert.doesNotMatch(stored.memory[0].content, /0912345678|pii\.flow@example\.com/);
  assert.doesNotMatch(JSON.stringify(stored.memory[0].metadataJson), /079095001234/);

  // 3. Flow agent HITL enqueue
  await enqueueAgentHitlApproval({
    db,
    orgId: 'org-a',
    cfg: { aiEmployee: 'ops_triage' },
    context: { actor: { userId: 1, username: 'mgr' } },
    toolName: 'dxos_execute_record_action',
    args: { note: 'Call 0912345678 / pii.flow@example.com' },
    targetCollection: 'latticeServiceTickets',
  });
  assert.equal(stored.hitl.length, 1);
  assert.doesNotMatch(JSON.stringify(stored.hitl[0].proposedArgs), /0912345678|pii\.flow@example\.com/);
  assert.doesNotMatch(JSON.stringify(stored.hitl[0].diffPreview), /0912345678|pii\.flow@example\.com/);
});

test('Bug #9 regression: usage token counters are preserved while secret tokens are still redacted', () => {
  const sample = {
    usage: {
      prompt_tokens: 120,
      completion_tokens: 45,
      total_tokens: 165,
      input_tokens: 120,
      output_tokens: 45,
      max_tokens: 1200,
    },
    access_token: 'super-secret-jwt-value',
    authToken: 'another-secret-value',
    apiKey: 'sk-secret-key-999999',
  };

  const scrubbed = scrubAndCapHttpBody(sample);
  assert.equal(scrubbed.usage.prompt_tokens, 120);
  assert.equal(scrubbed.usage.completion_tokens, 45);
  assert.equal(scrubbed.usage.total_tokens, 165);
  assert.equal(scrubbed.usage.input_tokens, 120);
  assert.equal(scrubbed.usage.output_tokens, 45);
  assert.equal(scrubbed.usage.max_tokens, 1200);
  assert.equal(scrubbed.access_token, '[REDACTED]');
  assert.equal(scrubbed.authToken, '[REDACTED]');
  assert.equal(scrubbed.apiKey, '[REDACTED]');

  const llmRed = redactPiiForLlm(sample).redacted;
  assert.equal(llmRed.usage.prompt_tokens, 120);
  assert.equal(llmRed.usage.total_tokens, 165);
  assert.equal(llmRed.access_token, '[REDACTED]');

  const quoted = redactJsonQuotedSecrets('{"prompt_tokens":12,"access_token":"abc123"}').text;
  assert.match(quoted, /"prompt_tokens":12/);
  assert.match(quoted, /"access_token":"\[REDACTED\]"/);
});
