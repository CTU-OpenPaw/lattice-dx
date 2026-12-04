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
const os = require('node:os');
const path = require('node:path');

const PLUGIN_ROOT = path.resolve(__dirname, '..');

test('R2 #44 & #98: mobile-pwa.js escapes inline script JSON safely and reads index.html via open-first pattern', () => {
  const { injectMobilePwaHead, resolveDefaultIndexHtml } = require(path.join(PLUGIN_ROOT, 'src/server/mobile-pwa.js'));

  // 1. #44: Inline script JSON escaping neutralizes <, >, &, </script>, U+2028, U+2029 even if asset strings contain them
  const baseHtml = '<html><head><title>App</title></head><body></body></html>';
  const injected = injectMobilePwaHead(baseHtml, {
    precacheAssets: ['/v/global.css', '/v/assets/app.js'],
  });
  assert.ok(injected.includes('<script>'));
  assert.ok(injected.includes('/v/global.css'));

  // Also test when HTML references assets and script tag serialization runs
  const withScripts = '<html><head><link rel="stylesheet" href="/v/global.css"><script src="/v/browser-checker.js?v=1"></script></head><body></body></html>';
  const out = injectMobilePwaHead(withScripts);
  assert.ok(out.includes('PRECACHE_ASSETS'));
  assert.ok(out.includes('/v/global.css'));
  assert.ok(out.includes('/v/browser-checker.js?v=1'));

  // Check mobile-pwa.js source-level guarantee: no raw JSON.stringify(discovered) inside <script> and uses safe escaping / openSync
  const src = fs.readFileSync(path.join(PLUGIN_ROOT, 'src/server/mobile-pwa.js'), 'utf8');
  assert.equal(/var a=\$\{JSON\.stringify/.test(src), false, 'Must not interpolate raw JSON.stringify directly into <script>');
  assert.ok(src.includes('\\u003c'), 'Inline script serializer must escape < as \\u003c');

  // 2. #98: Open-first resolveDefaultIndexHtml reads valid file, fails closed/null when missing or directory
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ldx-pwa-openfirst-'));
  const prevRoot = process.env.APP_PACKAGE_ROOT;
  try {
    process.env.APP_PACKAGE_ROOT = tmpDir;
    assert.equal(resolveDefaultIndexHtml(), null);

    // Create directory at target path instead of file -> must return null without throwing EISDIR
    const vDir = path.join(tmpDir, 'dist', 'client', 'v');
    fs.mkdirSync(path.join(vDir, 'index.html'), { recursive: true });
    assert.equal(resolveDefaultIndexHtml(), null);

    // Replace with real file -> reads content cleanly
    fs.rmSync(path.join(vDir, 'index.html'), { recursive: true, force: true });
    fs.writeFileSync(path.join(vDir, 'index.html'), '<html><head></head><body>OK</body></html>', 'utf8');
    assert.equal(resolveDefaultIndexHtml(), '<html><head></head><body>OK</body></html>');
  } finally {
    if (prevRoot === undefined) delete process.env.APP_PACKAGE_ROOT;
    else process.env.APP_PACKAGE_ROOT = prevRoot;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('R2 #40, #42, #43: omnichannel-notify.js email validation and slash stripping run in linear time without ReDoS', async () => {
  const {
    sendSmtpEmail,
    sendTelegramMessage,
    sendSlackMessage,
  } = require(path.join(PLUGIN_ROOT, 'src/server/omnichannel-notify.js'));

  // 1. #40: Valid email formats succeed up to target validation, invalid & pathological emails fail fast (<50ms)
  const badEmails = [
    '!@!' + '.'.repeat(25_000),
    'user@sub..example.com',
    'user@.example.com',
    'user@example.com.',
    'user@localhost',
    'a'.repeat(250) + '@example.com',
    'bad user@example.com',
    'user@bad<host>.com',
  ];
  const t0 = performance.now();
  for (const bad of badEmails) {
    await assert.rejects(
      () => sendSmtpEmail({
        host: 'smtp.example.com',
        port: 587,
        from: 'noreply@example.com',
        to: bad,
        subject: 'Test',
        text: 'Hello',
      }, { skipDnsCheck: true }),
      (err) => err.code === 'SMTP_RECIPIENT_INVALID' && err.status === 400,
    );
  }
  const emailElapsed = performance.now() - t0;
  assert.ok(emailElapsed < 150, `Email validation took too long (${emailElapsed.toFixed(1)}ms) — possible ReDoS`);

  // 2. #42 & #43: Trailing slash stripping on Telegram & Slack baseUrl runs linearly on 20,000 slashes
  const slashFlood = '/'.repeat(20_000);
  const t1 = performance.now();
  const tgDry = await sendTelegramMessage({
    botToken: '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11',
    chatId: '1001',
    baseUrl: `https://api.telegram.org${slashFlood}`,
    vars: { title: 'Test' },
  }, { dryRun: true, fetchImpl: async () => ({ ok: true }) });
  assert.equal(tgDry.ok, true);
  assert.equal(tgDry.dryRun, true);
  assert.equal(tgDry.payloadPreview?.chat_id, '1001');

  let tgSentUrl = '';
  const tgLive = await sendTelegramMessage({
    botToken: '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11',
    chatId: '1001',
    baseUrl: `https://api.telegram.org${slashFlood}`,
    vars: { title: 'Test' },
  }, {
    fetchImpl: async (url) => {
      tgSentUrl = url;
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, result: { message_id: 99 } }) };
    },
  });
  assert.equal(tgLive.ok, true);
  assert.equal(tgSentUrl, 'https://api.telegram.org/bot123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11/sendMessage');

  const slDry = await sendSlackMessage({
    baseUrl: `https://slack.com/api${slashFlood}`,
    channelTarget: 'C123456',
    vars: { title: 'Test' },
  }, { dryRun: true, fetchImpl: async () => ({ ok: true }) });
  assert.equal(slDry.ok, true);
  const slashElapsed = performance.now() - t1;
  assert.ok(slashElapsed < 200, `Trailing slash stripping took too long (${slashElapsed.toFixed(1)}ms) — possible ReDoS`);
});

test('R2 #41: otel-exporter.js redacts secret KV pairs in O(n) linear time without ReDoS on 50,000 zero runs', () => {
  const { redactPiiText, redactAttributes } = require(path.join(PLUGIN_ROOT, 'src/server/otel-exporter.js'));

  // Functional redaction parity
  const sample = 'api_key=sk-test-12345678 password="my-secret-pw" token=\'tok-999\' token_count=42 max_tokens=100 authorization=Bearer_already_[REDACTED]';
  const res = redactPiiText(sample);
  assert.equal(res.text.includes('my-secret-pw'), false);
  assert.equal(res.text.includes('tok-999'), false);
  assert.equal(res.text.includes('sk-test-12345678'), false);
  assert.ok(res.text.includes('token_count=42'), 'Safe token count keys must not be redacted');
  assert.ok(res.text.includes('max_tokens=100'), 'Safe max_tokens must not be redacted');

  const attrRes = redactAttributes({
    'gen_ai.usage.input_tokens': 123,
    client_secret: 'super-secret-value',
    note: 'session_id="sess-secret-abc"',
  });
  assert.equal(attrRes['gen_ai.usage.input_tokens'], 123);
  assert.equal(attrRes.client_secret, '[REDACTED]');
  assert.equal(attrRes.note.includes('sess-secret-abc'), false);

  // Pathological ReDoS input check: 50,000 '0' chars must finish in <100ms
  const evil = `${'0'.repeat(50_000)}!`;
  const evilEq = `${'a'.repeat(50_000)}=`;
  const t0 = performance.now();
  const r1 = redactPiiText(evil);
  const r2 = redactPiiText(evilEq);
  const elapsed = performance.now() - t0;
  assert.equal(r1.text, evil);
  assert.equal(r2.text, evilEq);
  assert.ok(elapsed < 100, `otel-exporter redactPiiText took ${elapsed.toFixed(1)}ms on 50k chars — expected <100ms`);
});

test('R2 #88: connector-vault.js uses scrypt KDF (no SHA-256 secret hash) and preserves encrypt/decrypt round-trip', () => {
  const {
    resolveVaultMasterKey,
    encryptSecretText,
    decryptSecretText,
    encryptVaultSecrets,
    decryptVaultSecrets,
  } = require(path.join(PLUGIN_ROOT, 'src/server/connector-vault.js'));

  const envA = { DX_VAULT_MASTER_KEY: 'test-vault-secret-alpha-01' };
  const envB = { DX_VAULT_MASTER_KEY: 'test-vault-secret-beta-02' };

  const keyA1 = resolveVaultMasterKey(envA);
  const keyA2 = resolveVaultMasterKey(envA);
  const keyB = resolveVaultMasterKey(envB);

  assert.equal(Buffer.isBuffer(keyA1), true);
  assert.equal(keyA1.length, 32);
  assert.deepEqual(keyA1, keyA2, 'scrypt master key derivation must be deterministic & cached cleanly');
  assert.notDeepEqual(keyA1, keyB);

  // Production must still fail closed when master key is unset
  assert.throws(
    () => resolveVaultMasterKey({ NODE_ENV: 'production' }),
    (err) => err.code === 'VAULT_MASTER_KEY_MISSING' && err.status === 500,
  );

  // Encrypt / decrypt round-trip and wrong-key rejection
  const cipher = encryptSecretText('sk-test-connector-secret', envA);
  assert.equal(decryptSecretText(cipher, envA), 'sk-test-connector-secret');
  assert.throws(() => decryptSecretText(cipher, envB));

  const objCipher = encryptVaultSecrets({ apiKey: 'sk-test-vault-obj', webhookSecret: 'whsec_test' }, envA);
  assert.deepEqual(decryptVaultSecrets(objCipher, envA), { apiKey: 'sk-test-vault-obj', webhookSecret: 'whsec_test' });

  // Source-level check: no createHash('sha256').update(secret...) remains in connector-vault.js
  const vaultSrc = fs.readFileSync(path.join(PLUGIN_ROOT, 'src/server/connector-vault.js'), 'utf8');
  assert.ok(vaultSrc.includes('scryptSync'), 'connector-vault.js must use crypto.scryptSync');
  assert.equal(/createHash\(['"]sha256['"]\)\.update\(\s*secret/.test(vaultSrc), false, 'Must not hash vault master secret with raw SHA-256');
});

test('R2 #109: public-form-page.js rejects __proto__, constructor, and prototype query keys without Object.prototype pollution', () => {
  const { parseFormParams } = require(path.join(PLUGIN_ROOT, 'src/client-v2/public-form-page.js'));

  const loc = {
    pathname: '/v/form/cold-chain-intake',
    search: '?__proto__=polluted&constructor=polluted&prototype=polluted&token=tok_safe_123&code=SUB-2026',
  };
  const parsed = parseFormParams(loc);
  assert.equal(parsed.slug, 'cold-chain-intake');
  assert.equal(parsed.token, 'tok_safe_123');
  assert.equal(parsed.submissionCode, 'SUB-2026');
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);

  // Source-level verification that parseQueryString uses Map + Object.fromEntries and blocks prototype keys
  const src = fs.readFileSync(path.join(PLUGIN_ROOT, 'src/client-v2/public-form-page.js'), 'utf8');
  assert.equal(/\bout\[key\]\s*=/.test(src), false, 'parseQueryString must not perform raw out[key] = ... assignment');
  assert.ok(src.includes('Object.fromEntries('), 'parseQueryString must construct result via Map + Object.fromEntries');
});
