/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { randomBytes } = require('node:crypto');

const DEFAULT_MAX_ENTRIES = 100;
const DEFAULT_TTL_MS = 10 * 60 * 1000;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_MAX_TOTAL_BYTES = 64 * 1024 * 1024;

const exportArtifacts = new Map();
let currentTotalBytes = 0;

function failStore(code, status, message) {
  return Object.assign(new Error(message || code), { code, status });
}

function sweepExpiredArtifacts(nowMs = Date.now()) {
  for (const [token, entry] of exportArtifacts.entries()) {
    if (!entry || entry.expiresAtMs <= nowMs) {
      exportArtifacts.delete(token);
      if (entry?.byteLength) {
        currentTotalBytes = Math.max(0, currentTotalBytes - entry.byteLength);
      }
    }
  }
}

function evictOldestEntry() {
  const firstKey = exportArtifacts.keys().next().value;
  if (firstKey === undefined) return false;
  const entry = exportArtifacts.get(firstKey);
  exportArtifacts.delete(firstKey);
  if (entry?.byteLength) {
    currentTotalBytes = Math.max(0, currentTotalBytes - entry.byteLength);
  }
  return true;
}

function storeExportArtifact(
  { buffer, filename, mimeType, sha256 = '', userId = null, organizationId = null } = {},
  opts = {},
) {
  const buf = Buffer.isBuffer(buffer)
    ? buffer
    : (buffer != null ? Buffer.from(buffer) : null);
  if (!buf) {
    throw failStore('EXPORT_ARTIFACT_INVALID', 400, 'Thiếu dữ liệu tệp xuất.');
  }

  const maxEntries = Math.max(1, Number(opts.maxEntries) || DEFAULT_MAX_ENTRIES);
  const ttlMs = Math.max(1, Number(opts.ttlMs) || DEFAULT_TTL_MS);
  const maxBytes = Math.max(1, Number(opts.maxBytes) || DEFAULT_MAX_BYTES);
  const maxTotalBytes = Math.max(maxBytes, Number(opts.maxTotalBytes) || DEFAULT_MAX_TOTAL_BYTES);
  const nowMs = opts.now !== undefined && Number.isFinite(Number(opts.now)) ? Number(opts.now) : Date.now();

  if (buf.length > maxBytes) {
    throw failStore(
      'EXPORT_ARTIFACT_TOO_LARGE',
      413,
      `Tệp xuất (${buf.length} bytes) vượt quá giới hạn cho phép (${maxBytes} bytes).`,
    );
  }

  sweepExpiredArtifacts(nowMs);

  while (exportArtifacts.size >= maxEntries) {
    if (!evictOldestEntry()) break;
  }
  while (currentTotalBytes + buf.length > maxTotalBytes && exportArtifacts.size > 0) {
    if (!evictOldestEntry()) break;
  }

  const token = randomBytes(32).toString('base64url');
  const expiresAtMs = nowMs + ttlMs;
  const expiresAt = new Date(expiresAtMs).toISOString();
  const safeFilename = String(filename || 'export.bin').replace(/[\r\n\0"\\]/g, '_').slice(0, 180) || 'export.bin';

  const entry = {
    buffer: buf,
    byteLength: buf.length,
    filename: safeFilename,
    mimeType: String(mimeType || 'application/octet-stream'),
    sha256: String(sha256 || ''),
    userId: userId != null && String(userId).trim() !== '' ? String(userId).trim() : null,
    organizationId: organizationId != null && String(organizationId).trim() !== '' ? String(organizationId).trim() : null,
    expiresAtMs,
    expiresAt,
  };
  exportArtifacts.set(token, entry);
  currentTotalBytes += buf.length;

  return { token, expiresAt };
}

function getExportArtifact(token, { currentUserId = null, now } = {}) {
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (!cleanToken) {
    throw failStore('EXPORT_TOKEN_NOT_FOUND', 404, 'Thiếu token tải báo cáo.');
  }
  const nowMs = now !== undefined && Number.isFinite(Number(now)) ? Number(now) : Date.now();
  const entry = exportArtifacts.get(cleanToken);
  if (!entry) {
    throw failStore('EXPORT_TOKEN_NOT_FOUND', 404, 'Liên kết tải báo cáo không tồn tại hoặc đã hết hạn.');
  }
  if (entry.expiresAtMs <= nowMs) {
    exportArtifacts.delete(cleanToken);
    currentTotalBytes = Math.max(0, currentTotalBytes - (entry.byteLength || 0));
    throw failStore('EXPORT_TOKEN_NOT_FOUND', 404, 'Liên kết tải báo cáo đã hết hạn.');
  }

  if (
    currentUserId != null
    && entry.userId != null
    && String(currentUserId).trim() !== String(entry.userId).trim()
  ) {
    throw failStore('EXPORT_TOKEN_FORBIDDEN', 403, 'Bạn không có quyền tải tệp báo cáo của người dùng khác.');
  }

  // Refresh LRU order on access
  exportArtifacts.delete(cleanToken);
  exportArtifacts.set(cleanToken, entry);

  return {
    buffer: entry.buffer,
    filename: entry.filename,
    mimeType: entry.mimeType,
    sha256: entry.sha256,
    userId: entry.userId,
    organizationId: entry.organizationId,
    expiresAt: entry.expiresAt,
  };
}

function escapeMarkdownCell(raw) {
  if (raw === null || raw === undefined) return '';
  const str = raw instanceof Date
    ? raw.toISOString()
    : (typeof raw === 'object' ? JSON.stringify(raw) : String(raw));
  return str
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function buildMarkdownPreview(columns, rows = [], optsOrMaxRows = 5) {
  const cols = Array.isArray(columns) ? columns.map((c) => String(c || '').trim()).filter(Boolean) : [];
  if (!cols.length) return '';
  const maxRows = typeof optsOrMaxRows === 'number'
    ? Math.max(1, Math.min(20, optsOrMaxRows))
    : Math.max(1, Math.min(20, Number(optsOrMaxRows?.maxRows) || 5));

  const safeRows = Array.isArray(rows) ? rows.slice(0, maxRows) : [];
  const lines = [
    `| ${cols.map(escapeMarkdownCell).join(' | ')} |`,
    `| ${cols.map(() => '---').join(' | ')} |`,
  ];
  for (const row of safeRows) {
    const readCell = (col) => (typeof row?.get === 'function' ? row.get(col) : row?.[col]);
    lines.push(`| ${cols.map((col) => escapeMarkdownCell(readCell(col))).join(' | ')} |`);
  }
  return lines.join('\n');
}

function parseCsvPreviewRows(csvBuffer, maxRows = 5) {
  if (!Buffer.isBuffer(csvBuffer) || !csvBuffer.length) return [];
  const text = csvBuffer.toString('utf8').replace(/^\uFEFF/, '');
  const records = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(cell);
      records.push(row);
      row = [];
      cell = '';
      if (records.length >= maxRows + 1) break;
    } else if (ch === '\n') {
      row.push(cell);
      records.push(row);
      row = [];
      cell = '';
      if (records.length >= maxRows + 1) break;
    } else {
      cell += ch;
    }
  }
  if ((cell.length > 0 || row.length > 0) && records.length < maxRows + 1) {
    row.push(cell);
    records.push(row);
  }
  if (records.length < 2) return [];
  const header = records[0];
  return records.slice(1, maxRows + 1).map((vals) => {
    const obj = {};
    for (let c = 0; c < header.length; c += 1) {
      obj[header[c]] = vals[c] ?? '';
    }
    return obj;
  });
}

function colLettersToIndex(letters) {
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function unescapeXml(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseXlsxPreviewRows(xlsxBuffer, columns = [], maxRows = 5) {
  if (!Buffer.isBuffer(xlsxBuffer) || xlsxBuffer.length < 30) return [];
  let sheetXml = '';
  let offset = 0;
  while (offset + 30 <= xlsxBuffer.length) {
    if (xlsxBuffer.readUInt32LE(offset) !== 0x04034b50) break;
    const method = xlsxBuffer.readUInt16LE(offset + 8);
    const compSize = xlsxBuffer.readUInt32LE(offset + 18);
    const nameLen = xlsxBuffer.readUInt16LE(offset + 26);
    const extraLen = xlsxBuffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    if (dataStart + compSize > xlsxBuffer.length) break;
    const entryName = xlsxBuffer.toString('utf8', nameStart, nameStart + nameLen);
    if (entryName === 'xl/worksheets/sheet1.xml' && method === 0) {
      sheetXml = xlsxBuffer.toString('utf8', dataStart, dataStart + compSize);
      break;
    }
    offset = dataStart + compSize;
  }
  if (!sheetXml) return [];

  const rows = [];
  const rowRe = /<row\b[^>]*\br="(\d+)"[^>]*>([\s\S]*?)<\/row>/g;
  let m;
  while ((m = rowRe.exec(sheetXml)) !== null) {
    const rowNum = Number(m[1]);
    if (rowNum <= 1) continue;
    const rowInner = m[2];
    const obj = {};
    const cellRe = /<c\b[^>]*\br="([A-Z]+)\d+"[^>]*>([\s\S]*?)<\/c>/g;
    let cm;
    while ((cm = cellRe.exec(rowInner)) !== null) {
      const colIdx = colLettersToIndex(cm[1]);
      const colName = columns[colIdx];
      if (!colName) continue;
      const body = cm[2];
      const tMatch = body.match(/<t\b[^>]*>([\s\S]*?)<\/t>/);
      const vMatch = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
      obj[colName] = unescapeXml(tMatch ? tMatch[1] : (vMatch ? vMatch[1] : ''));
    }
    rows.push(obj);
    if (rows.length >= maxRows) break;
  }
  return rows;
}

function resetExportStoreForTest() {
  exportArtifacts.clear();
  currentTotalBytes = 0;
}

module.exports = {
  DEFAULT_MAX_ENTRIES,
  DEFAULT_TTL_MS,
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_TOTAL_BYTES,
  storeExportArtifact,
  getExportArtifact,
  consumeExportArtifact: getExportArtifact,
  buildMarkdownPreview,
  parseCsvPreviewRows,
  parseXlsxPreviewRows,
  resetExportStoreForTest,
};
