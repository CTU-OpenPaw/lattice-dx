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
import http from 'node:http';
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'setup-native-request-attachments-page.mjs');

function runScriptAsync(env) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [SCRIPT_PATH], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += String(chunk); });
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.on('close', (status) => resolvePromise({ status, stdout, stderr }));
  });
}

test('R2 #86: setup-native-request-attachments-page.mjs validates DX_ATTACHMENT_FORM_BLOCK_UID and avoids raw env echo', async (t) => {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      requests.push({ url: req.url, method: req.method, body: Buffer.concat(chunks).toString('utf8') });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: { ok: true } }));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise((done) => {
    server.closeAllConnections?.();
    server.close(done);
  }));

  const port = server.address().port;
  const baseEnv = {
    ...process.env,
    NOCOBASE_URL: `http://127.0.0.1:${port}`,
    NOCOBASE_TOKEN: 'test-root-token-placeholder',
  };

  // 1. Invalid UIDs must fail fast BEFORE making any HTTP request
  for (const badUid of ['bad uid!', '../escape', 'a'.repeat(129)]) {
    const badRes = await runScriptAsync({ ...baseEnv, DX_ATTACHMENT_FORM_BLOCK_UID: badUid });
    assert.notEqual(badRes.status, 0, `Expected failure for invalid DX_ATTACHMENT_FORM_BLOCK_UID="${badUid}"`);
  }
  assert.equal(requests.length, 0, 'Invalid UIDs must fail before calling NocoBase API');

  // 2. Valid UID configures flowSurfaces and NEVER echoes raw DX_ATTACHMENT_FORM_BLOCK_UID to stdout
  const validUid = 'blk_attach_form_01';
  const okRes = await runScriptAsync({ ...baseEnv, DX_ATTACHMENT_FORM_BLOCK_UID: validUid });
  assert.equal(okRes.status, 0, `Expected success, stderr: ${okRes.stderr}`);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/flowSurfaces:configure');
  assert.equal(okRes.stdout.includes(validUid), false, 'Must not log raw DX_ATTACHMENT_FORM_BLOCK_UID value in clear text');
  const parsedOut = JSON.parse(okRes.stdout.trim());
  assert.equal(parsedOut.updatedBlock, true);
});
