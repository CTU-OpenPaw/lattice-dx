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

test('R2 #97: governed-export.js uses open-first file descriptor read for cached TrueType font loading', () => {
  const { findUnicodeFontPath, loadCachedTrueTypeFont, buildUnicodePdfBuffer } = require(path.join(PLUGIN_ROOT, 'src/server/governed-export.js'));

  const src = fs.readFileSync(path.join(PLUGIN_ROOT, 'src/server/governed-export.js'), 'utf8');
  assert.ok(src.includes('fs.openSync('), 'loadCachedTrueTypeFont must open fontPath before fstatSync/readFileSync');
  assert.ok(src.includes('fs.fstatSync('), 'loadCachedTrueTypeFont must stat the opened fd via fstatSync');

  // Missing fontPath and directory fontPath fail cleanly in open-first loadCachedTrueTypeFont
  const missingFont = path.join(os.tmpdir(), 'does-not-exist-font-999.ttf');
  assert.throws(() => loadCachedTrueTypeFont(missingFont));
  const fallbackPdf = buildUnicodePdfBuffer(['code'], [{ code: 'A1' }], { fontPath: missingFont });
  assert.equal(fallbackPdf.subarray(0, 5).toString('ascii'), '%PDF-');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ldx-font-dir-'));
  try {
    assert.throws(() => loadCachedTrueTypeFont(tmpDir));
    const dirFallbackPdf = buildUnicodePdfBuffer(['code'], [{ code: 'A1' }], { fontPath: tmpDir });
    assert.equal(dirFallbackPdf.subarray(0, 5).toString('ascii'), '%PDF-');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // Real system font renders valid PDF cleanly on repeated calls (exercising cache + open-first path)
  const realFont = findUnicodeFontPath();
  if (realFont) {
    const pdf1 = buildUnicodePdfBuffer(['code', 'name'], [{ code: 'VN-1', name: 'Kho lạnh ă â đ' }], { fontPath: realFont });
    const pdf2 = buildUnicodePdfBuffer(['code', 'name'], [{ code: 'VN-2', name: 'Xe tải ơ ư' }], { fontPath: realFont });
    assert.ok(pdf1.subarray(0, 5).toString('ascii') === '%PDF-');
    assert.ok(pdf2.subarray(0, 5).toString('ascii') === '%PDF-');
  }
});
