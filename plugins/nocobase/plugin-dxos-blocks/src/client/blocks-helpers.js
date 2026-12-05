/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const SAFE_COLLECTION_RE = /^[a-zA-Z0-9_]{1,64}$/;
const CUSTOM_COLLECTION_RE = /^latticeCustom[A-Z][A-Za-z0-9]{1,40}$/;
const SAFE_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const MAX_KPI_METRICS = 6;
const MAX_HERO_ACTIONS = 4;

function isSafeAppPath(path) {
  if (typeof path !== 'string') return false;
  const trimmed = path.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) return false;
  if (/[\r\n\0\\]/.test(trimmed) || trimmed.includes('..')) return false;
  return true;
}

function safeJsonParse(raw, fallback) {
  if (Array.isArray(raw) || (raw && typeof raw === 'object')) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function filterHeroActions(rawActions, permissions) {
  const list = safeJsonParse(rawActions, []);
  if (!Array.isArray(list)) return [];
  const allowAll = permissions?.allowAll === true;
  const grantedMap = permissions?.actions && typeof permissions.actions === 'object' ? permissions.actions : {};
  const result = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    const path = typeof item.path === 'string' ? item.path.trim() : '';
    if (!label || !isSafeAppPath(path)) continue;
    const req = typeof item.requiredAction === 'string' ? item.requiredAction.trim() : '';
    if (req && permissions && !allowAll && !grantedMap[req]) continue;
    result.push({
      label: label.slice(0, 48),
      path,
      primary: Boolean(item.primary),
    });
    if (result.length >= MAX_HERO_ACTIONS) break;
  }
  return result;
}

function parseKpiMetrics(rawMetrics) {
  const list = safeJsonParse(rawMetrics, []);
  if (!Array.isArray(list)) return [];
  const parsed = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    const collection = typeof item.collection === 'string' ? item.collection.trim() : '';
    if (!label || !SAFE_COLLECTION_RE.test(collection)) continue;
    let filterObj = {};
    if (item.filter) {
      const candidate = safeJsonParse(item.filter, null);
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) filterObj = candidate;
    }
    const color = typeof item.color === 'string' && SAFE_COLOR_RE.test(item.color.trim()) ? item.color.trim() : '#1677ff';
    const rawPath = typeof item.targetPath === 'string' ? item.targetPath.trim() : '';
    parsed.push({
      label: label.slice(0, 48),
      collection,
      filter: filterObj,
      color,
      targetPath: isSafeAppPath(rawPath) ? rawPath : null,
    });
    if (parsed.length >= MAX_KPI_METRICS) break;
  }
  return parsed;
}

async function fetchWorkflowTasks(api, { statusFilter = 'pending', pageSize = 8 } = {}) {
  if (!api?.request) return { items: [], total: 0 };
  const limit = Math.max(1, Math.min(25, Number(pageSize) || 8));
  const filter = statusFilter === 'pending' ? { status: 0 } : statusFilter === 'resolved' ? { status: { $ne: 0 } } : {};
  const res = await api.request({
    url: 'workflowManualTasks:listMine',
    method: 'get',
    params: {
      pageSize: limit,
      sort: ['-id'],
      appends: ['workflow', 'node', 'execution'],
      ...(Object.keys(filter).length ? { filter: JSON.stringify(filter) } : {}),
    },
  });
  const payload = res?.data;
  const items = Array.isArray(payload?.data) ? payload.data : [];
  const total = Number(payload?.meta?.count ?? items.length);
  return { items, total };
}

async function fetchParaVault(api, { paraSpace = 'all', search = '', page = 1, pageSize = 8 } = {}) {
  const limit = Math.max(1, Math.min(25, Number(pageSize) || 8));
  const currentPage = Math.max(1, Math.floor(Number(page) || 1));
  if (!api?.request) return { items: [], total: 0, page: currentPage, pageSize: limit, pluginDisabled: false };
  const andFilters = [{ active: true }, { status: 'active' }];
  if (paraSpace && paraSpace !== 'all') andFilters.push({ paraSpace });
  if (search && String(search).trim()) {
    const q = String(search).trim();
    andFilters.push({ $or: [{ code: { $includes: q } }, { title: { $includes: q } }, { summary: { $includes: q } }, { tags: { $includes: q } }] });
  }
  const filter = { $and: andFilters };
  try {
    const res = await api.request({
      url: 'latticeParaDocuments:list',
      method: 'get',
      params: { page: currentPage, pageSize: limit, sort: ['-id'], filter: JSON.stringify(filter) },
    });
    const payload = res?.data;
    const items = Array.isArray(payload?.data) ? payload.data : [];
    const total = Number(payload?.meta?.count ?? items.length);
    return { items, total, page: currentPage, pageSize: limit, pluginDisabled: false };
  } catch (err) {
    const status = Number(err?.response?.status ?? err?.status);
    if (status === 404 || status === 501) {
      return { items: [], total: 0, page: currentPage, pageSize: limit, pluginDisabled: true };
    }
    throw err;
  }
}

function isSafeMarkdownHref(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  if (isSafeAppPath(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function tryParseMarkdownLink(src, startIdx) {
  if (src[startIdx] !== '[') return null;
  let labelEnd = -1;
  for (let j = startIdx + 1; j < src.length; j += 1) {
    if (src[j] === '\n') return null;
    if (src[j] === ']') {
      labelEnd = j;
      break;
    }
  }
  if (labelEnd <= startIdx + 1 || src[labelEnd + 1] !== '(') return null;
  const urlStart = labelEnd + 2;
  let depth = 1;
  for (let k = urlStart; k < src.length; k += 1) {
    const ch = src[k];
    if (/\s/.test(ch)) return null;
    if (ch === '(') {
      depth += 1;
      if (depth > 32) return null;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        const href = src.slice(urlStart, k);
        if (!href) return null;
        return {
          label: src.slice(startIdx + 1, labelEnd),
          href,
          endIndex: k + 1,
        };
      }
    }
  }
  return null;
}

function findClosingBackticks(src, fromIdx, tickLen) {
  let scan = fromIdx;
  while (scan < src.length) {
    if (src[scan] === '`') {
      let run = 0;
      while (scan + run < src.length && src[scan + run] === '`') {
        run += 1;
      }
      if (run === tickLen) return scan;
      scan += run;
    } else {
      scan += 1;
    }
  }
  return -1;
}

function renderInlineMarkdown(h, text, keyPrefix = 'md') {
  const src = String(text ?? '');
  if (!src) return null;
  const parts = [];
  let textBuf = '';
  let pos = 0;
  let tokenIdx = 0;

  const flushText = () => {
    if (textBuf) {
      parts.push(textBuf);
      textBuf = '';
    }
  };

  while (pos < src.length) {
    const ch = src[pos];
    if (ch === '`') {
      let tickLen = 0;
      while (pos + tickLen < src.length && src[pos + tickLen] === '`') {
        tickLen += 1;
      }
      const closeIdx = findClosingBackticks(src, pos + tickLen, tickLen);
      if (closeIdx !== -1) {
        flushText();
        let codeContent = src.slice(pos + tickLen, closeIdx);
        if (codeContent.length >= 2 && codeContent.startsWith(' ') && codeContent.endsWith(' ') && codeContent.trim().length > 0) {
          codeContent = codeContent.slice(1, -1);
        }
        parts.push(h('code', {
          key: `${keyPrefix}-i-${tokenIdx++}`,
          style: {
            padding: '1px 4px',
            borderRadius: 4,
            background: '#e2e8f0',
            color: '#0f172a',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            fontSize: '0.92em',
          },
        }, codeContent));
        pos = closeIdx + tickLen;
        continue;
      }
      textBuf += src.slice(pos, pos + tickLen);
      pos += tickLen;
      continue;
    }

    if (ch === '[') {
      const link = tryParseMarkdownLink(src, pos);
      if (link) {
        flushText();
        const key = `${keyPrefix}-i-${tokenIdx++}`;
        const trimmedHref = link.href.trim();
        if (isSafeMarkdownHref(trimmedHref)) {
          const external = /^https?:\/\//i.test(trimmedHref);
          parts.push(h('a', {
            key,
            href: trimmedHref,
            ...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {}),
            style: { color: '#1d4ed8', textDecoration: 'underline' },
          }, link.label));
        } else {
          parts.push(h('span', { key, style: { color: '#475569' } }, link.label));
        }
        pos = link.endIndex;
        continue;
      }
    }

    if ((ch === '*' && src[pos + 1] === '*') || (ch === '_' && src[pos + 1] === '_')) {
      const marker = ch + ch;
      const nlIdx = src.indexOf('\n', pos + 2);
      const searchEnd = nlIdx === -1 ? src.length : nlIdx;
      const closeIdx = src.indexOf(marker, pos + 2);
      if (closeIdx !== -1 && closeIdx < searchEnd && closeIdx > pos + 2) {
        flushText();
        parts.push(h('strong', { key: `${keyPrefix}-i-${tokenIdx++}` }, src.slice(pos + 2, closeIdx)));
        pos = closeIdx + 2;
        continue;
      }
    }

    if ((ch === '*' && src[pos + 1] !== '*') || (ch === '_' && src[pos + 1] !== '_')) {
      const nlIdx = src.indexOf('\n', pos + 1);
      const searchEnd = nlIdx === -1 ? src.length : nlIdx;
      const closeIdx = src.indexOf(ch, pos + 1);
      if (closeIdx !== -1 && closeIdx < searchEnd && closeIdx > pos + 1) {
        flushText();
        parts.push(h('em', { key: `${keyPrefix}-i-${tokenIdx++}` }, src.slice(pos + 1, closeIdx)));
        pos = closeIdx + 1;
        continue;
      }
    }

    textBuf += ch;
    pos += 1;
  }

  flushText();
  return parts.length === 1 ? parts[0] : parts;
}

const MD_FENCE_OPEN_RE = /^(`{3,})([^`]*)$/;
const MD_HEADING_RE = /^(#{1,4})\s+(.+)$/;
const MD_UL_RE = /^\s*[-*+]\s+/;
const MD_OL_RE = /^\s*\d+\.\s+/;

function renderSafeMarkdown(React, markdownText) {
  if (!React?.createElement) return null;
  const raw = String(markdownText ?? '').replace(/\r\n?/g, '\n').trim();
  if (!raw) return null;
  const h = React.createElement;
  const lines = raw.split('\n');
  const blocks = [];
  let i = 0;
  let bIdx = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const fenceMatch = MD_FENCE_OPEN_RE.exec(trimmed);
    if (fenceMatch) {
      const fenceLen = fenceMatch[1].length;
      const closeFenceRe = new RegExp(`^\`{${fenceLen},}\\s*$`);
      const codeLines = [];
      i += 1;
      while (i < lines.length && !closeFenceRe.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(h('pre', {
        key: `md-pre-${bIdx++}`,
        style: {
          margin: '4px 0',
          padding: '8px 10px',
          borderRadius: 6,
          background: '#0f172a',
          color: '#f8fafc',
          overflowX: 'auto',
          fontSize: 11,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
        },
      }, h('code', null, codeLines.join('\n'))));
      continue;
    }

    const headingMatch = MD_HEADING_RE.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const tag = `h${level}`;
      const sizeMap = { 1: 15, 2: 14, 3: 13, 4: 12 };
      const key = `md-h-${bIdx++}`;
      blocks.push(h(tag, {
        key,
        style: { margin: '6px 0 3px', fontSize: sizeMap[level] || 13, fontWeight: 700, color: '#0f172a' },
      }, renderInlineMarkdown(h, headingMatch[2], key)));
      i += 1;
      continue;
    }

    if (MD_UL_RE.test(line)) {
      const items = [];
      while (i < lines.length && MD_UL_RE.test(lines[i])) {
        const itemText = lines[i].replace(MD_UL_RE, '');
        const itemKey = `md-ul-${bIdx}-${items.length}`;
        items.push(h('li', { key: itemKey, style: { marginBottom: 2 } }, renderInlineMarkdown(h, itemText, itemKey)));
        i += 1;
      }
      blocks.push(h('ul', {
        key: `md-ul-${bIdx++}`,
        style: { margin: '4px 0', paddingLeft: 18 },
      }, ...items));
      continue;
    }

    if (MD_OL_RE.test(line)) {
      const items = [];
      while (i < lines.length && MD_OL_RE.test(lines[i])) {
        const itemText = lines[i].replace(MD_OL_RE, '');
        const itemKey = `md-ol-${bIdx}-${items.length}`;
        items.push(h('li', { key: itemKey, style: { marginBottom: 2 } }, renderInlineMarkdown(h, itemText, itemKey)));
        i += 1;
      }
      blocks.push(h('ol', {
        key: `md-ol-${bIdx++}`,
        style: { margin: '4px 0', paddingLeft: 20 },
      }, ...items));
      continue;
    }

    const paraLines = [];
    paraLines.push(lines[i]);
    i += 1;
    while (
      i < lines.length
      && lines[i].trim()
      && !MD_FENCE_OPEN_RE.test(lines[i].trim())
      && !MD_HEADING_RE.test(lines[i].trim())
      && !MD_UL_RE.test(lines[i])
      && !MD_OL_RE.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    const pKey = `md-p-${bIdx++}`;
    const children = [];
    paraLines.forEach((pLine, idx) => {
      if (idx > 0) children.push(h('br', { key: `${pKey}-br-${idx}` }));
      children.push(renderInlineMarkdown(h, pLine, `${pKey}-l-${idx}`));
    });
    blocks.push(h('p', {
      key: pKey,
      style: { margin: '3px 0', lineHeight: 1.55 },
    }, ...children));
  }

  return h('div', { style: { display: 'grid', gap: 4 } }, ...blocks);
}

async function fetchParaSummary(api) {
  if (!api?.request) return { organizationId: null, organizations: [] };
  try {
    const res = await api.request({ url: 'latticePara:summary', method: 'get' });
    const data = res?.data?.data || res?.data || {};
    return {
      organizationId: data.organizationId ?? null,
      organizations: Array.isArray(data.organizations) ? data.organizations : [],
    };
  } catch {
    return { organizationId: null, organizations: [] };
  }
}

function inferPortalSlugFromLocation(pathname) {
  const clean = String(pathname || '').split('?')[0].split('#')[0].trim().toLowerCase();
  if (!clean) return '';
  const portalMatch = clean.match(/\/p\/([a-z0-9_-]+)/);
  if (portalMatch && portalMatch[1]) return portalMatch[1];
  if (clean.includes('/admin/dxos-studio') || clean.includes('/admin/settings/dxos-')) return 'admin-studio';
  return '';
}

async function fetchPortalAgents(api, { portalSlug = '' } = {}) {
  if (!api?.request) return { pluginDisabled: true, employees: [] };
  try {
    const res = await api.request({
      url: 'dxosAi:portalAgents',
      method: 'get',
      params: portalSlug ? { portalSlug } : {},
    });
    const data = res?.data?.data || res?.data || {};
    return {
      pluginDisabled: false,
      employees: Array.isArray(data.employees) ? data.employees : [],
    };
  } catch {
    return { pluginDisabled: true, employees: [] };
  }
}

async function triggerDxosAgent(appOrFlowEngine, { aiEmployee, prompt, blockTitle = '', portalSlug = '' } = {}) {
  const aiCtx = appOrFlowEngine?.flowEngine?.context?.ai || appOrFlowEngine?.context?.ai;
  if (!aiCtx || typeof aiCtx.triggerTask !== 'function' || !aiEmployee || !prompt) {
    return { triggered: false, reason: 'ai_unavailable' };
  }
  const prefix = [blockTitle ? `Ngữ cảnh block: ${blockTitle}` : '', portalSlug ? `Portal: /p/${portalSlug}` : '']
    .filter(Boolean)
    .join(' · ');
  await aiCtx.triggerTask({
    aiEmployee,
    tasks: [{ type: 'text', text: prefix ? `[${prefix}]\n${prompt}` : String(prompt) }],
    open: true,
  });
  return { triggered: true, aiEmployee };
}

function createAgentStripElement(React, { employees = [], onRunPrompt } = {}) {
  if (!React?.createElement || !Array.isArray(employees) || !employees.length) return null;
  const h = React.createElement;
  const chips = [];
  for (const emp of employees) {
    const prompts = Array.isArray(emp.quickPrompts) && emp.quickPrompts.length
      ? emp.quickPrompts
      : [{ label: `Hỏi ${emp.nickname || emp.username}`, prompt: `Hỗ trợ tôi tại không gian làm việc hiện tại.` }];
    for (let idx = 0; idx < prompts.length; idx += 1) {
      const qp = prompts[idx];
      chips.push(h('button', {
        key: `${emp.username}:${idx}`,
        type: 'button',
        title: `${emp.nickname || emp.username}: ${qp.prompt}`,
        onClick: () => typeof onRunPrompt === 'function' && onRunPrompt(emp, qp),
        style: {
          padding: '4px 10px',
          borderRadius: 999,
          border: '1px solid #dbeafe',
          background: '#eff6ff',
          color: '#1677ff',
          fontSize: 12,
          fontWeight: 600,
          cursor: 'pointer',
        },
      }, `AI · ${qp.label}`));
    }
  }
  if (!chips.length) return null;
  return h('div', {
    'data-testid': 'dxos-block-agent-strip',
    style: { marginTop: 12, paddingTop: 10, borderTop: '1px dashed #e2e8f0', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  },
    h('span', { style: { fontSize: 11, fontWeight: 700, color: '#1677ff' } }, 'Trợ lý AI ngữ cảnh:'),
    ...chips,
  );
}

function triggerBase64Download(contentBase64, mimeType, filename) {
  if (
    typeof document === 'undefined'
    || typeof document.createElement !== 'function'
    || typeof Blob === 'undefined'
    || typeof URL === 'undefined'
    || typeof URL.createObjectURL !== 'function'
    || typeof atob !== 'function'
  ) {
    return { downloaded: false, reason: 'browser_unavailable' };
  }
  const cleanB64 = String(contentBase64 || '').replace(/\s+/g, '');
  if (!cleanB64) {
    return { downloaded: false, reason: 'empty_content' };
  }
  const safeFilename = String(filename || 'export').replace(/[\\/:*?"<>|\r\n\0]/g, '_') || 'export';
  const binary = atob(cleanB64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'application/octet-stream' });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  try {
    anchor.href = objectUrl;
    anchor.download = safeFilename;
    if (anchor.style) anchor.style.display = 'none';
    if (document.body && typeof document.body.appendChild === 'function') {
      document.body.appendChild(anchor);
    }
    if (typeof anchor.click === 'function') {
      anchor.click();
    }
  } finally {
    if (document.body && typeof document.body.removeChild === 'function') {
      try { document.body.removeChild(anchor); } catch {}
    }
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
  return { downloaded: true, filename: safeFilename };
}

async function requestAndDownloadExport(api, { collection, format = 'csv', fields = null, filter = null } = {}) {
  if (!api?.request || !SAFE_COLLECTION_RE.test(String(collection || ''))) {
    return { ok: false, meta: null, download: { downloaded: false, reason: 'invalid_request' } };
  }
  const res = await api.request({
    url: 'dxosBlocks:exportReport',
    method: 'post',
    data: {
      collection,
      format,
      ...(Array.isArray(fields) && fields.length ? { fields } : {}),
      ...(filter && typeof filter === 'object' ? { filter } : {}),
    },
  });
  const meta = res?.data?.data || res?.data || {};
  let download = { downloaded: false, reason: 'no_content' };
  if (meta.contentBase64) {
    download = triggerBase64Download(
      meta.contentBase64,
      meta.mimeType,
      meta.filename || `${collection}.${format}`,
    );
  }
  return { ok: true, meta, download };
}

const collectionsMetaListeners = new Set();

function resolveClientAuthToken(api) {
  if (!api) return '';
  try {
    const t = typeof api.auth?.getToken === 'function' ? api.auth.getToken() : '';
    if (typeof t === 'string' && t.trim()) return t.trim();
  } catch {}
  try {
    const t = api.auth?.token;
    if (typeof t === 'string' && t.trim()) return t.trim();
  } catch {}
  try {
    if (typeof window !== 'undefined' && window?.localStorage && typeof window.localStorage.getItem === 'function') {
      const t = window.localStorage.getItem('NOCOBASE_TOKEN');
      if (typeof t === 'string' && t.trim()) return t.trim();
    } else if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const t = localStorage.getItem('NOCOBASE_TOKEN');
      if (typeof t === 'string' && t.trim()) return t.trim();
    }
  } catch {}
  return '';
}

function subscribeCollectionsMeta(listener) {
  if (typeof listener !== 'function') return () => {};
  collectionsMetaListeners.add(listener);
  return () => {
    collectionsMetaListeners.delete(listener);
  };
}

async function fetchCollectionsMeta(api) {
  if (!api?.request) return [];
  try {
    const res = await api.request({
      url: 'dxosBlocks:collectionsMeta',
      method: 'get',
      skipNotify: true,
    });
    const list = res?.data?.data?.collections ?? res?.data?.collections ?? [];
    const cols = Array.isArray(list) ? list : [];
    for (const fn of [...collectionsMetaListeners]) {
      try { fn(cols); } catch {}
    }
    return cols;
  } catch {
    return [];
  }
}

function inferCollectionFieldsMeta(collectionMeta) {
  const fields = Array.isArray(collectionMeta?.fields) ? collectionMeta.fields : [];
  const byLower = new Map();
  for (const f of fields) {
    if (!f || !f.name) continue;
    byLower.set(String(f.name).toLowerCase(), f);
  }

  let statusFieldObj = null;
  for (const cand of ['status', 'stage', 'state', 'workflowstatus']) {
    if (byLower.has(cand)) {
      statusFieldObj = byLower.get(cand);
      break;
    }
  }
  if (!statusFieldObj) {
    statusFieldObj = fields.find((f) => Array.isArray(f?.enumValues) && f.enumValues.length > 0)
      || fields.find((f) => f?.interface === 'select' || f?.type === 'enum')
      || null;
  }
  const statusField = statusFieldObj?.name || 'status';

  const rawEnums = Array.isArray(statusFieldObj?.enumValues) ? statusFieldObj.enumValues : [];
  const stages = [];
  const seenStages = new Set();
  for (const item of rawEnums) {
    const value = item && typeof item === 'object' ? String(item.value ?? item.label ?? '').trim() : String(item ?? '').trim();
    const label = item && typeof item === 'object' ? String(item.label ?? item.value ?? '').trim() : value;
    if (!value || seenStages.has(value)) continue;
    seenStages.add(value);
    stages.push({ value, label: label || value });
  }

  const preferredBusinessDates = ['dueDate', 'scheduledAt', 'startDate', 'expiryDate', 'submittedAt'];
  const dateFields = [];
  const seenDates = new Set();
  for (const pref of preferredBusinessDates) {
    const hit = byLower.get(pref.toLowerCase());
    if (hit && !seenDates.has(hit.name)) {
      seenDates.add(hit.name);
      dateFields.push(hit.name);
    }
  }
  for (const f of fields) {
    if (!f?.name || seenDates.has(f.name) || f.name === 'createdAt' || f.name === 'updatedAt') continue;
    const t = String(f.type || '').toLowerCase();
    const iface = String(f.interface || '').toLowerCase();
    if (['date', 'datetime'].includes(t) || ['datetime', 'date'].includes(iface)) {
      seenDates.add(f.name);
      dateFields.push(f.name);
    }
  }
  const createdAtField = byLower.get('createdat');
  if (createdAtField && !seenDates.has(createdAtField.name)) {
    seenDates.add(createdAtField.name);
    dateFields.push(createdAtField.name);
  }
  for (const fallbackDate of [...preferredBusinessDates, 'createdAt']) {
    if (!seenDates.has(fallbackDate)) {
      seenDates.add(fallbackDate);
      dateFields.push(fallbackDate);
    }
  }

  let titleFieldObj = null;
  for (const cand of ['title', 'name', 'subject', 'summary', 'productname', 'label']) {
    if (byLower.has(cand)) {
      titleFieldObj = byLower.get(cand);
      break;
    }
  }
  if (!titleFieldObj) {
    titleFieldObj = fields.find((f) => {
      if (!f?.name) return false;
      const lower = String(f.name).toLowerCase();
      if (f.name === statusField || ['id', 'code', 'lotcode', 'organizationid'].includes(lower)) return false;
      const t = String(f.type || '').toLowerCase();
      return t === 'string' || t === 'text';
    }) || byLower.get('code') || byLower.get('lotcode') || null;
  }
  const titleField = titleFieldObj?.name || 'name';

  const latCand = ['lat', 'latitude', 'geolat', 'y'];
  const lngCand = ['lng', 'lon', 'longitude', 'geolng', 'x'];
  const latFieldObj = latCand.map((c) => byLower.get(c)).find(Boolean)
    || fields.find((f) => /(?:^|_)(?:lat|latitude)$|(?:geo|gps|coord|pos)lat$/i.test(String(f?.name || '')))
    || null;
  const lngFieldObj = lngCand.map((c) => byLower.get(c)).find(Boolean)
    || fields.find((f) => /(?:^|_)(?:lng|lon|longitude)$|(?:geo|gps|coord|pos)(?:lng|lon)$/i.test(String(f?.name || '')))
    || null;

  return {
    statusField,
    stages,
    dateFields,
    titleField,
    latField: latFieldObj?.name || null,
    lngField: lngFieldObj?.name || null,
  };
}

const NUMERIC_FIELD_TYPES = new Set(['integer', 'float', 'double', 'decimal', 'number', 'bigint']);
const NUMERIC_FIELD_INTERFACES = new Set(['number', 'integer', 'percent', 'float']);
const BI_BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const BI_SENSITIVE_FIELD_RE = /password|secret|token|apikey|api_key|privatekey|hash|salt|embedding|searchvector/i;
const BI_VIRTUAL_OR_ASSOC_TYPES = new Set(['virtual', 'hasmany', 'belongstomany', 'hasone', 'belongsto', 'password', 'encryption']);

function isNumericCollectionField(field) {
  if (!field || typeof field !== 'object') return false;
  const ftype = String(field.type || '').trim().toLowerCase();
  if (NUMERIC_FIELD_TYPES.has(ftype)) return true;
  if (ftype === 'formula') {
    const dataType = String(field.dataType || field.options?.dataType || '').trim().toLowerCase();
    const iface = String(field.interface || field.options?.interface || '').trim().toLowerCase();
    return NUMERIC_FIELD_TYPES.has(dataType) || NUMERIC_FIELD_INTERFACES.has(iface);
  }
  return false;
}

const BI_FIELD_VI_LABELS = {
  id: 'Mã định danh (ID)',
  organizationId: 'Mã tổ chức',
  status: 'Trạng thái',
  state: 'Trạng thái',
  code: 'Mã chứng từ',
  lotCode: 'Mã lô hàng',
  name: 'Tên hiển thị',
  title: 'Tiêu đề',
  description: 'Mô tả',
  summary: 'Tóm tắt',
  category: 'Danh mục',
  region: 'Khu vực',
  priority: 'Mức ưu tiên',
  severity: 'Mức nghiêm trọng',
  sku: 'Mã SKU',
  productName: 'Tên sản phẩm',
  unit: 'Đơn vị tính',
  quantity: 'Số lượng',
  qtyOnHand: 'Tồn kho thực tế',
  qtyReserved: 'Đã giữ chỗ',
  qtyAvailable: 'Tồn khả dụng',
  amount: 'Số tiền',
  totalAmount: 'Tổng tiền',
  mktCelsius: 'Nhiệt độ MKT (°C)',
  expiryDate: 'Hạn sử dụng',
  dueDate: 'Hạn xử lý',
  scheduledAt: 'Thời gian dự kiến',
  submittedAt: 'Ngày trình duyệt',
  cancelledAt: 'Ngày hủy',
  createdAt: 'Ngày tạo',
  updatedAt: 'Ngày cập nhật',
  version: 'Phiên bản',
  active: 'Đang hoạt động',
  amendmentNo: 'Số lần điều chỉnh',
  amendedFromId: 'Điều chỉnh từ chứng từ ID',
  requesterId: 'ID Người yêu cầu',
  assigneeId: 'ID Người xử lý',
  departmentId: 'ID Phòng ban',
  locationId: 'ID Địa điểm',
  assetId: 'ID Tài sản',
  custodianId: 'ID Người quản lý',
  ownerId: 'ID Chủ sở hữu',
  handlerId: 'ID Người phụ trách',
  driverId: 'ID Tài xế',
  createdById: 'ID Người tạo',
  updatedById: 'ID Người cập nhật',
  orderId: 'ID Đơn hàng',
  lotId: 'ID Lô hàng',
  paraSpace: 'Phân vùng P.A.R.A.',
  targetCollection: 'Phân hệ đích',
  targetRecordId: 'ID Bản ghi đích',
};

function formatBiFieldLabel(fieldName, rawTitle = '') {
  const name = String(fieldName || '').trim();
  const title = String(rawTitle || '').trim();
  if (!name) return title || '';
  if (title && title !== name) return `${title} (${name})`;
  if (Object.hasOwn(BI_FIELD_VI_LABELS, name)) return BI_FIELD_VI_LABELS[name];
  return name;
}

function extractBiFieldOptions(collectionMeta, { numericOnly = false } = {}) {
  const fields = Array.isArray(collectionMeta?.fields) ? collectionMeta.fields : [];
  const out = [];
  const seen = new Set();
  for (const f of fields) {
    if (!f || typeof f !== 'object') continue;
    const name = String(f.name || '').trim();
    if (!name || BI_BLOCKED_KEYS.has(name) || name.startsWith('__') || name.startsWith('$') || name.includes('.') || seen.has(name)) {
      continue;
    }
    if (BI_SENSITIVE_FIELD_RE.test(name)) continue;
    const ftype = String(f.type || 'string').trim().toLowerCase();
    if (BI_VIRTUAL_OR_ASSOC_TYPES.has(ftype)) continue;
    if (numericOnly && !isNumericCollectionField(f)) continue;
    seen.add(name);
    out.push({
      value: name,
      label: formatBiFieldLabel(name, f.title),
      type: f.type || 'string',
    });
  }
  return out;
}

const STATUS_META_MAP = {
  draft: { label: 'Bản nháp', bg: '#f1f5f9', color: '#334155', border: '#cbd5e1' },
  submitted: { label: 'Đã gửi', bg: '#dbeafe', color: '#1d4ed8', border: '#93c5fd' },
  hold_mkt: { label: 'Tạm giữ MKT', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  quarantined: { label: 'Cách ly QA', bg: '#ffedd5', color: '#9a3412', border: '#fdba74' },
  proposed: { label: 'Đề xuất AI', bg: '#eef2ff', color: '#4338ca', border: '#c7d2fe' },
  manager_approval: { label: 'Chờ quản lý duyệt', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  synced: { label: 'Đã đồng bộ', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  open: { label: 'Đang mở', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  pending: { label: 'Chờ xử lý', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  critical: { label: 'Nghiêm trọng', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  high: { label: 'Cao', bg: '#ffedd5', color: '#9a3412', border: '#fdba74' },
  medium: { label: 'Trung bình', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  low: { label: 'Thấp', bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc' },
  approved: { label: 'Đã duyệt', bg: '#dcfce7', color: '#166534', border: '#86efac' },
  preparing: { label: 'Đang chuẩn bị', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  ready_for_dispatch: { label: 'Sẵn sàng điều phối', bg: '#e0e7ff', color: '#3730a3', border: '#a5b4fc' },
  in_transit: { label: 'Đang vận chuyển', bg: '#dbeafe', color: '#1d4ed8', border: '#93c5fd' },
  rejected: { label: 'Từ chối', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  completed: { label: 'Hoàn tất', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  issued: { label: 'Đã xuất kho', bg: '#e0e7ff', color: '#3730a3', border: '#a5b4fc' },
  in_progress: { label: 'Đang xử lý', bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc' },
  cancelled: { label: 'Đã hủy', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  available: { label: 'Sẵn sàng', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  released: { label: 'Đã mở khóa QA', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  reserved: { label: 'Đã giữ chỗ', bg: '#dbeafe', color: '#1d4ed8', border: '#93c5fd' },
  depleted: { label: 'Đã xuất hết', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  expired: { label: 'Hết hạn', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  reviewed: { label: 'Đã xem xét', bg: '#dcfce7', color: '#166534', border: '#86efac' },
  pending_hitl: { label: 'Chờ duyệt HITL', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  dispatched: { label: 'Đã gửi lệnh', bg: '#dbeafe', color: '#1d4ed8', border: '#93c5fd' },
  acked: { label: 'Đã xác nhận', bg: '#e0e7ff', color: '#3730a3', border: '#a5b4fc' },
  failed: { label: 'Thất bại', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  active: { label: 'Đang hoạt động', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  inactive: { label: 'Ngừng hoạt động', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  acknowledged: { label: 'Đã tiếp nhận', bg: '#dbeafe', color: '#1d4ed8', border: '#93c5fd' },
  closed: { label: 'Đã đóng', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  resolved: { label: 'Đã xử lý', bg: '#dcfce7', color: '#166534', border: '#86efac' },
  ok: { label: 'Đạt chuẩn', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  online: { label: 'Trực tuyến', bg: '#dcfce7', color: '#166534', border: '#86efac' },
  offline: { label: 'Ngoại tuyến', bg: '#fee2e2', color: '#991b1b', border: '#fca5a5' },
  not_synced: { label: 'Chưa đồng bộ', bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  unconfigured: { label: 'Chưa cấu hình', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  ready: { label: 'Sẵn sàng', bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc' },
};

function getStatusMeta(rawStatus, fallbackLabel = '') {
  const key = String(rawStatus ?? '').trim().toLowerCase();
  if (key && Object.hasOwn(STATUS_META_MAP, key)) {
    return { value: key, ...STATUS_META_MAP[key] };
  }
  const cleanRaw = String(rawStatus ?? '').trim();
  return {
    value: key,
    label: fallbackLabel || cleanRaw || 'Chưa xác định',
    bg: '#f1f5f9',
    color: '#334155',
    border: '#cbd5e1',
  };
}

function formatStatusLabel(rawStatus, fallbackLabel = '') {
  return getStatusMeta(rawStatus, fallbackLabel).label;
}

function stripDevBracketTags(rawTitle) {
  return String(rawTitle ?? '')
    .replace(/\s*\[(?:D|P|W|H|I|AI\s+Studio|AI|BI)\]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const COLLECTION_DISPLAY_NAMES = {
  latticeRequests: 'Yêu cầu mua sắm',
  latticeOrders: 'Đơn Logistics',
  latticeOrderLines: 'Dòng đơn hàng',
  latticeServiceTickets: 'Phiếu dịch vụ nội bộ',
  latticeAssets: 'Tài sản & Thiết bị',
  latticeLocations: 'Địa điểm & Kho trạm',
  latticeDepartments: 'Phòng ban',
  latticeIncidentCases: 'Sự cố IoT',
  latticeParaDocuments: 'Tài liệu P.A.R.A.',
  latticeStockLots: 'Lô kho lạnh',
  latticeAgentProposals: 'Đề xuất AI',
  latticeEpodRecords: 'Chứng từ ePOD',
  latticeOrganizations: 'Tổ chức',
};

function formatCollectionDisplayName(rawCollection, customTitle = '') {
  const name = String(rawCollection ?? '').trim();
  const title = String(customTitle ?? '').trim();
  if (title && title !== name) return title;
  if (name && Object.hasOwn(COLLECTION_DISPLAY_NAMES, name)) {
    return COLLECTION_DISPLAY_NAMES[name];
  }
  return name || 'Bản ghi';
}

function formatCompactIdentifier(rawVal, { prefixLen = 10, suffixLen = 6 } = {}) {
  const text = String(rawVal ?? '').trim();
  if (!text) return '—';
  const urnMatch = /^urn:ngsi-ld:([A-Za-z0-9_-]+):([A-Za-z0-9_-]+):native:(\d+)$/.exec(text);
  if (urnMatch) {
    return `${urnMatch[1]}:${urnMatch[2]}:#${urnMatch[3]}`;
  }
  if (text.length <= prefixLen + suffixLen + 3) return text;
  return `${text.slice(0, prefixLen)}…${text.slice(-suffixLen)}`;
}

function createCompactIdBadge(React, rawVal, { labelPrefix = '', testId = '', prefixLen = 10, suffixLen = 6 } = {}) {
  if (!React?.createElement || !rawVal) return null;
  const full = String(rawVal).trim();
  if (!full) return null;
  const h = React.createElement;
  const shortText = formatCompactIdentifier(full, { prefixLen, suffixLen });
  const canCopy = typeof navigator !== 'undefined' && typeof navigator?.clipboard?.writeText === 'function';
  return h('span', {
    ...(testId ? { 'data-testid': testId } : {}),
    title: full,
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: 4,
      maxWidth: '100%',
      padding: '2px 7px',
      borderRadius: 6,
      border: '1px solid #e2e8f0',
      background: '#f8fafc',
      color: '#334155',
      fontSize: 11,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontVariantNumeric: 'tabular-nums',
      verticalAlign: 'middle',
      overflow: 'hidden',
    },
  },
    labelPrefix ? h('span', { style: { fontWeight: 700, color: '#475569', flexShrink: 0 } }, `${labelPrefix}:`) : null,
    h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, shortText),
    canCopy ? h('button', {
      type: 'button',
      title: `Sao chép ${full}`,
      'aria-label': `Sao chép ${labelPrefix || 'mã định danh'}`,
      onClick: (e) => {
        e?.stopPropagation?.();
        try { navigator.clipboard.writeText(full); } catch {}
      },
      style: {
        border: 'none',
        background: 'transparent',
        color: '#1677ff',
        fontSize: 10,
        fontWeight: 700,
        cursor: 'pointer',
        padding: '0 2px',
        flexShrink: 0,
      },
    }, 'Sao chép') : null,
  );
}

module.exports = {
  SAFE_COLLECTION_RE,
  CUSTOM_COLLECTION_RE,
  COLLECTION_DISPLAY_NAMES,
  formatCollectionDisplayName,
  STATUS_META_MAP,
  getStatusMeta,
  formatStatusLabel,
  stripDevBracketTags,
  formatCompactIdentifier,
  createCompactIdBadge,
  isSafeAppPath,
  safeJsonParse,
  filterHeroActions,
  parseKpiMetrics,
  fetchWorkflowTasks,
  fetchParaVault,
  fetchParaSummary,
  renderSafeMarkdown,
  inferPortalSlugFromLocation,
  fetchPortalAgents,
  triggerDxosAgent,
  createAgentStripElement,
  triggerBase64Download,
  requestAndDownloadExport,
  resolveClientAuthToken,
  subscribeCollectionsMeta,
  fetchCollectionsMeta,
  inferCollectionFieldsMeta,
  isNumericCollectionField,
  BI_FIELD_VI_LABELS,
  formatBiFieldLabel,
  extractBiFieldOptions,
};
