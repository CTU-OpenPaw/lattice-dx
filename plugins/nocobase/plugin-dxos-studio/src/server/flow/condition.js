/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const BLOCKED_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const UNSAFE_TEMPLATE_PATH_SEGMENTS = new Set([
  '__proto__', 'constructor', 'prototype',
  'process', 'env', 'global', 'globalThis',
  'require', 'module', 'Buffer', 'eval', 'Function', 'child_process',
]);
const UNSAFE_TEMPLATE_EXPRESSION_RE = /(?:__proto__|constructor\s*\.\s*prototype|\bprocess\s*\.\s*env\b|require\s*\(|eval\s*\(|Function\s*\(|child_process)/i;
const CONDITION_PATH_RE = /^[a-zA-Z0-9_.\-$]+$/;
const COMPOUND_ARRAY_KEYS = new Set(['$and', 'and', 'all', '$or', 'or', 'any']);
const CLAUSE_KEYS = new Set([
  'field', 'left', 'path', 'op', 'operator', 'value', 'right', 'equals', 'expected',
  '$eq', '$ne', '$gt', '$gte', '$lt', '$lte', '$in', '$nin', '$exists', '$contains',
]);

const OPERATOR_ALIASES = Object.freeze({
  eq: 'eq', $eq: 'eq', equals: 'eq', equal: 'eq', equalto: 'eq', is: 'eq', '==': 'eq', '===': 'eq',
  ne: 'ne', $ne: 'ne', neq: 'ne', notequals: 'ne', notequal: 'ne', notequalto: 'ne', isnot: 'ne', '!=': 'ne', '!==': 'ne', '<>': 'ne',
  gt: 'gt', $gt: 'gt', greaterthan: 'gt', '>': 'gt',
  gte: 'gte', $gte: 'gte', greaterthanorequal: 'gte', greaterthanorequalto: 'gte', greaterorequal: 'gte', atleast: 'gte', '>=': 'gte',
  lt: 'lt', $lt: 'lt', lessthan: 'lt', '<': 'lt',
  lte: 'lte', $lte: 'lte', lessthanorequal: 'lte', lessthanorequalto: 'lte', lessorequal: 'lte', atmost: 'lte', '<=': 'lte',
  in: 'in', $in: 'in',
  nin: 'nin', $nin: 'nin', notin: 'nin',
  exists: 'exists', $exists: 'exists', isdefined: 'exists', ispresent: 'exists',
  contains: 'contains', $contains: 'contains', includes: 'contains',
});

const isPlain = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);

function scanTemplateString(str) {
  const dollarIdx = str.indexOf('${');
  if (dollarIdx !== -1 && str.indexOf('}', dollarIdx + 2) !== -1) return true;
  if (UNSAFE_TEMPLATE_EXPRESSION_RE.test(str)) return true;
  let pos = 0;
  while (pos < str.length) {
    const openIdx = str.indexOf('{{', pos);
    const strayCloseIdx = str.indexOf('}}', pos);
    if (openIdx === -1) return strayCloseIdx !== -1;
    if (strayCloseIdx !== -1 && strayCloseIdx < openIdx) return true;
    const closeIdx = str.indexOf('}}', openIdx + 2);
    if (closeIdx === -1) return true;
    const inner = str.slice(openIdx + 2, closeIdx);
    if (inner.includes('{{')) return true;
    const expr = inner.trim();
    if (!expr || !CONDITION_PATH_RE.test(expr)) return true;
    const segments = expr.split('.').filter(Boolean);
    if (!segments.length || segments.some((seg) => UNSAFE_TEMPLATE_PATH_SEGMENTS.has(seg))) return true;
    pos = closeIdx + 2;
  }
  return false;
}

function hasUnsafeTemplateValue(value, seen = new WeakSet()) {
  if (typeof value === 'string') return scanTemplateString(value);
  if (!value || typeof value !== 'object' || value instanceof Date) return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) return value.some((item) => hasUnsafeTemplateValue(item, seen));
  for (const key of Object.getOwnPropertyNames(value)) {
    if (BLOCKED_PROTO_KEYS.has(key) || hasUnsafeTemplateValue(value[key], seen)) return true;
  }
  return false;
}

function hasForbiddenProtoKeys(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || value instanceof Date) return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) return value.some((item) => hasForbiddenProtoKeys(item, seen));
  for (const key of Object.getOwnPropertyNames(value)) {
    if (BLOCKED_PROTO_KEYS.has(key)) return true;
    if (key.includes('.') && key.split('.').some((seg) => BLOCKED_PROTO_KEYS.has(seg))) return true;
    if (hasForbiddenProtoKeys(value[key], seen)) return true;
  }
  return false;
}

function normalizeConditionOperator(rawOp) {
  if (rawOp === null || rawOp === undefined) return null;
  const trimmed = String(rawOp).trim();
  if (!trimmed || BLOCKED_PROTO_KEYS.has(trimmed)) return null;
  const compact = trimmed.toLowerCase().replace(/[\s_-]+/g, '');
  return OPERATOR_ALIASES[compact] || null;
}

function unwrapConditionField(rawField) {
  if (typeof rawField !== 'string') return { ok: false, empty: true, field: '' };
  let s = rawField.trim();
  if (!s) return { ok: false, empty: true, field: '' };
  const wrapped = s.match(/^\{\{([^{}]+)\}\}$/);
  if (wrapped) s = wrapped[1].trim();
  if (!s) return { ok: false, empty: true, field: '' };
  if (s.includes('{{') || s.includes('}}') || !CONDITION_PATH_RE.test(s)) {
    return { ok: false, unsafe: true, field: s };
  }
  const segments = s.split('.').filter(Boolean);
  if (!segments.length || segments.some((seg) => UNSAFE_TEMPLATE_PATH_SEGMENTS.has(seg))) {
    return { ok: false, unsafe: true, field: s };
  }
  return { ok: true, field: s };
}

function validateConditionNode(node, fieldLabel) {
  if (node === null || node === undefined) return { ok: true, condition: node };
  if (Array.isArray(node)) {
    const out = [];
    for (let i = 0; i < node.length; i += 1) {
      const sub = validateConditionNode(node[i], `${fieldLabel}[${i}]`);
      if (!sub.ok) return sub;
      out.push(sub.condition);
    }
    return { ok: true, condition: out };
  }
  if (!isPlain(node)) {
    return { ok: false, code: 'INVALID_FILTER_CLAUSE', message: `${fieldLabel} phải là object, mảng hoặc null` };
  }
  const keys = Object.keys(node);
  if (!keys.length) return { ok: true, condition: {} };

  const hasLhsKey = 'field' in node || 'left' in node || 'path' in node;
  const hasExplicitAlias = 'left' in node || 'operator' in node || 'right' in node;
  const hasExplicitOpOrVal = keys.some((k) => k !== 'field' && k !== 'left' && k !== 'path' && CLAUSE_KEYS.has(k));

  if (hasExplicitAlias || (hasLhsKey && hasExplicitOpOrVal)) {
    const unknownKeys = keys.filter((k) => !CLAUSE_KEYS.has(k));
    if (unknownKeys.length) {
      return { ok: false, code: 'INVALID_FILTER_CLAUSE', message: `${fieldLabel} chứa thuộc tính điều kiện không hợp lệ: ${unknownKeys.join(', ')}` };
    }
    const rawLhs = 'field' in node ? node.field : ('left' in node ? node.left : node.path);
    const isUnconfiguredDefault = rawLhs === '' && 'field' in node && !('left' in node) && !('path' in node) && node.op === 'eq' && node.value === '' && keys.length === 3;
    if (isUnconfiguredDefault) {
      return { ok: true, condition: { field: '', op: 'eq', value: '' } };
    }
    const lhs = unwrapConditionField(rawLhs);
    if (!lhs.ok) {
      if (lhs.unsafe) return { ok: false, code: 'UNSAFE_TEMPLATE_EXPRESSION', message: `${fieldLabel} chứa đường dẫn trường không an toàn` };
      return { ok: false, code: 'INVALID_FILTER_CLAUSE', message: `${fieldLabel} thiếu tên trường (field/left)` };
    }

    if ('op' in node || 'operator' in node) {
      const rawOp = 'op' in node ? node.op : node.operator;
      const canonOp = normalizeConditionOperator(rawOp);
      if (!canonOp) {
        return { ok: false, code: 'INVALID_FILTER_OPERATOR', message: `${fieldLabel} có toán tử điều kiện không hợp lệ: "${String(rawOp ?? '')}"` };
      }
      const val = 'value' in node ? node.value : ('right' in node ? node.right : ('expected' in node ? node.expected : ('equals' in node ? node.equals : (canonOp === 'exists' ? true : undefined))));
      if (hasUnsafeTemplateValue(val)) {
        return { ok: false, code: 'UNSAFE_TEMPLATE_EXPRESSION', message: `${fieldLabel} chứa biểu thức template hoặc khóa prototype không an toàn` };
      }
      return { ok: true, condition: { field: lhs.field, op: canonOp, value: val } };
    }

    const dollarKeys = keys.filter((k) => k.startsWith('$'));
    if (dollarKeys.length) {
      const out = { field: lhs.field };
      for (const dk of dollarKeys) {
        const canonOp = normalizeConditionOperator(dk);
        if (!canonOp) {
          return { ok: false, code: 'INVALID_FILTER_OPERATOR', message: `${fieldLabel} không hỗ trợ toán tử "${dk}"` };
        }
        if (hasUnsafeTemplateValue(node[dk])) {
          return { ok: false, code: 'UNSAFE_TEMPLATE_EXPRESSION', message: `${fieldLabel} chứa biểu thức template hoặc khóa prototype không an toàn` };
        }
        out[`$${canonOp}`] = node[dk];
      }
      return { ok: true, condition: out };
    }

    if ('equals' in node || 'value' in node || 'right' in node || 'expected' in node) {
      const val = 'equals' in node ? node.equals : ('value' in node ? node.value : ('right' in node ? node.right : node.expected));
      if (hasUnsafeTemplateValue(val)) {
        return { ok: false, code: 'UNSAFE_TEMPLATE_EXPRESSION', message: `${fieldLabel} chứa biểu thức template hoặc khóa prototype không an toàn` };
      }
      return { ok: true, condition: { field: lhs.field, op: 'eq', value: val } };
    }
    return { ok: false, code: 'INVALID_FILTER_OPERATOR', message: `${fieldLabel} thiếu toán tử so sánh` };
  }

  const out = {};
  for (const [key, expected] of Object.entries(node)) {
    if (COMPOUND_ARRAY_KEYS.has(key) || (key === 'rules' && Array.isArray(expected))) {
      if (!Array.isArray(expected) || expected.length === 0) {
        return { ok: false, code: 'INVALID_FILTER_CLAUSE', message: `${fieldLabel}.${key} phải là một mảng điều kiện không rỗng` };
      }
      const subArr = [];
      for (let i = 0; i < expected.length; i += 1) {
        const sub = validateConditionNode(expected[i], `${fieldLabel}.${key}[${i}]`);
        if (!sub.ok) return sub;
        subArr.push(sub.condition);
      }
      out[key] = subArr;
    } else if (key === '$not') {
      const sub = validateConditionNode(expected, `${fieldLabel}.$not`);
      if (!sub.ok) return sub;
      out[key] = sub.condition;
    } else {
      if (key.split('.').some((seg) => UNSAFE_TEMPLATE_PATH_SEGMENTS.has(seg))) {
        return { ok: false, code: 'UNSAFE_TEMPLATE_EXPRESSION', message: `${fieldLabel}.${key} chứa đường dẫn trường không an toàn` };
      }
      if (hasUnsafeTemplateValue(expected)) {
        return { ok: false, code: 'UNSAFE_TEMPLATE_EXPRESSION', message: `${fieldLabel}.${key} chứa biểu thức template hoặc khóa prototype không an toàn` };
      }
      if (isPlain(expected)) {
        const eKeys = Object.keys(expected);
        if (eKeys.length === 0) {
          return { ok: false, code: 'INVALID_FILTER_OPERATOR', message: `${fieldLabel}.${key} không được là object toán tử rỗng` };
        }
        if (!eKeys.every((k) => k.startsWith('$'))) {
          return { ok: false, code: 'INVALID_FILTER_OPERATOR', message: `${fieldLabel}.${key} không hỗ trợ object toán tử thiếu tiền tố $` };
        }
        const normOps = {};
        for (const ek of eKeys) {
          const canonOp = normalizeConditionOperator(ek);
          if (!canonOp) {
            return { ok: false, code: 'INVALID_FILTER_OPERATOR', message: `${fieldLabel}.${key} không hỗ trợ toán tử "${ek}"` };
          }
          normOps[`$${canonOp}`] = expected[ek];
        }
        out[key] = normOps;
      } else {
        out[key] = expected;
      }
    }
  }
  return { ok: true, condition: out };
}

function validateAndCanonicalizeCondition(node, fieldLabel = 'condition') {
  if (hasForbiddenProtoKeys(node)) {
    return { ok: false, code: 'UNSAFE_TEMPLATE_EXPRESSION', message: `${fieldLabel} chứa khóa prototype không an toàn` };
  }
  return validateConditionNode(node, fieldLabel);
}

function canonicalizeCondition(node) {
  const res = validateAndCanonicalizeCondition(node);
  return res.ok ? res.condition : node;
}

module.exports = {
  OPERATOR_ALIASES,
  UNSAFE_TEMPLATE_PATH_SEGMENTS,
  UNSAFE_TEMPLATE_EXPRESSION_RE,
  scanTemplateString,
  hasUnsafeTemplateValue,
  hasForbiddenProtoKeys,
  normalizeConditionOperator,
  unwrapConditionField,
  validateAndCanonicalizeCondition,
  canonicalizeCondition,
};
