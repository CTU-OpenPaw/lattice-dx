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

const PLUGIN_ROOT = path.resolve(__dirname, '..');

test('R1 Upgrade 6: resolveEmbeddingEndpoint skips /embeddings for DeepSeek hosts while honoring explicit embedding URLs and falling back to FTS+deterministic vector', async () => {
  const {
    resolveEmbeddingEndpoint,
    computeNeuralEmbedding,
    computeNeuralEmbeddingsBatch,
    rankHybridDocuments,
  } = require(path.join(PLUGIN_ROOT, 'src/server/para-hybrid-search.js'));

  // 1. DeepSeek hosts derived from AGENT_BASE_URL must return null (skip /embeddings HTTP call)
  for (const dsBase of [
    'https://api.deepseek.com/v1',
    'https://api.deepseek.com',
    'https://sub.deepseek.com/v1',
    'https://API.DEEPSEEK.COM/v1/',
  ]) {
    const resolved = resolveEmbeddingEndpoint({ AGENT_BASE_URL: dsBase });
    assert.equal(resolved, null, `Expected null embedding endpoint for DeepSeek base ${dsBase}`);
  }

  // 2. Explicit DXOS_EMBEDDING_URL / DX_EMBEDDING_URL overrides still work alongside DeepSeek AGENT_BASE_URL
  const withExplicit = resolveEmbeddingEndpoint({
    AGENT_BASE_URL: 'https://api.deepseek.com/v1',
    DXOS_EMBEDDING_URL: 'https://embed.example.com/v1/embeddings',
    DXOS_EMBEDDING_MODEL: 'text-embedding-3-small',
  });
  assert.deepEqual(withExplicit, {
    url: 'https://embed.example.com/v1/embeddings',
    model: 'text-embedding-3-small',
    apiKey: '',
  });

  const withLegacyDirect = resolveEmbeddingEndpoint({
    AGENT_BASE_URL: 'https://api.deepseek.com/v1',
    DX_EMBEDDING_URL: 'https://embed2.example.com/v1/embeddings',
  });
  assert.equal(withLegacyDirect.url, 'https://embed2.example.com/v1/embeddings');

  // 3. Non-DeepSeek OpenAI-compatible AGENT_BASE_URL still resolves /embeddings
  const openaiResolved = resolveEmbeddingEndpoint({ AGENT_BASE_URL: 'https://api.openai.com/v1' });
  assert.equal(openaiResolved?.url, 'https://api.openai.com/v1/embeddings');

  // 4. computeNeuralEmbedding & computeNeuralEmbeddingsBatch make ZERO fetch calls when AGENT_BASE_URL is DeepSeek
  let fetchCalls = 0;
  const spyFetch = async () => {
    fetchCalls += 1;
    throw new Error('fetch should not be called for DeepSeek embeddings');
  };

  const single = await computeNeuralEmbedding('quy trình xử lý sự cố kho lạnh', {
    env: { AGENT_BASE_URL: 'https://api.deepseek.com/v1', AGENT_API_KEY: 'sk-test-placeholder' },
    fetchImpl: spyFetch,
  });
  assert.equal(fetchCalls, 0);
  assert.equal(single.engine, 'deterministic-fallback');
  assert.equal(single.model, 'fnv1a-256');
  assert.equal(single.vector.length, 256);

  const batch = await computeNeuralEmbeddingsBatch(['tai lieu 1', 'tai lieu 2'], {
    env: { AGENT_BASE_URL: 'https://api.deepseek.com/v1', AGENT_API_KEY: 'sk-test-placeholder' },
    fetchImpl: spyFetch,
  });
  assert.equal(fetchCalls, 0);
  assert.equal(batch.length, 2);
  assert.ok(batch.every((r) => r.engine === 'deterministic-fallback' && r.vector.length === 256));

  // Hybrid FTS + deterministic ranking still operates cleanly
  const ranked = rankHybridDocuments('kho lanh', [
    { id: 1, code: 'SOP-1', title: 'Kho lạnh vaccine', paraSpace: 'resources', summary: 'Giám sát nhiệt độ' },
    { id: 2, code: 'SOP-2', title: 'Hành chính', paraSpace: 'areas', summary: 'Nghỉ phép' },
  ]);
  assert.equal(ranked[0].code, 'SOP-1');
});
