/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

let cachedZod;
function loadZod() {
  if (cachedZod !== undefined) return cachedZod;
  try {
    cachedZod = require('zod');
  } catch {
    cachedZod = null;
  }
  return cachedZod;
}

function buildJsonSchema(spec = {}) {
  const topRequired = new Set(Array.isArray(spec.required) ? spec.required.map((k) => String(k)) : []);
  const properties = {};
  const required = [];
  for (const [key, prop] of Object.entries(spec.properties || {})) {
    const entry = { type: prop.type || 'string' };
    if (prop.description) entry.description = prop.description;
    if (Array.isArray(prop.enum)) entry.enum = [...prop.enum];
    if (prop.maxLength != null) entry.maxLength = prop.maxLength;
    if (entry.type === 'array') entry.items = prop.items || { type: 'string' };
    else if (prop.items) entry.items = prop.items;
    properties[key] = entry;
    if (prop.required || topRequired.has(key)) required.push(key);
  }
  return {
    type: 'object',
    ...(spec.description ? { description: spec.description } : {}),
    properties,
    ...(required.length ? { required } : {}),
    additionalProperties: spec.additionalProperties === true,
  };
}

function makeZodPassthroughObject(z) {
  if (typeof z.looseObject === 'function') return z.looseObject({});
  const base = z.object({});
  return typeof base?.passthrough === 'function' ? base.passthrough() : base;
}

function buildZodField(z, prop = {}) {
  let field;
  if (Array.isArray(prop.enum) && prop.enum.length > 0 && prop.type === 'string') {
    field = z.enum(prop.enum);
  } else if (prop.type === 'boolean') {
    field = z.boolean();
  } else if (prop.type === 'number' || prop.type === 'integer') {
    field = z.number();
  } else if (prop.type === 'array') {
    const itemDef = prop.items || {};
    const itemType = itemDef.type;
    let itemSchema;
    if (itemType === 'number' || itemType === 'integer') {
      itemSchema = z.number();
    } else if (itemType === 'object') {
      if (itemDef.properties && typeof itemDef.properties === 'object' && Object.keys(itemDef.properties).length > 0) {
        const innerShape = {};
        for (const [k, v] of Object.entries(itemDef.properties)) {
          innerShape[k] = buildZodField(z, v);
        }
        const innerObj = z.object(innerShape);
        itemSchema = typeof innerObj?.passthrough === 'function' ? innerObj.passthrough() : innerObj;
      } else {
        itemSchema = makeZodPassthroughObject(z);
      }
    } else if (itemType === 'boolean') {
      itemSchema = z.boolean();
    } else {
      itemSchema = z.string();
    }
    field = z.array(itemSchema);
  } else if (prop.type === 'object') {
    if (prop.properties && typeof prop.properties === 'object' && Object.keys(prop.properties).length > 0) {
      const innerShape = {};
      for (const [k, v] of Object.entries(prop.properties)) {
        innerShape[k] = buildZodField(z, v);
      }
      const innerObj = z.object(innerShape);
      field = typeof innerObj?.passthrough === 'function' ? innerObj.passthrough() : innerObj;
    } else {
      field = makeZodPassthroughObject(z);
    }
  } else {
    field = z.string();
  }
  if (prop.description && typeof field?.describe === 'function') field = field.describe(prop.description);
  if (!prop.required && typeof field?.optional === 'function') field = field.optional();
  return field;
}

function buildZodSchema(spec = {}, injectedZod = null) {
  const z = injectedZod || loadZod();
  if (!z) return null;
  const topRequired = new Set(Array.isArray(spec.required) ? spec.required.map((k) => String(k)) : []);
  const shape = {};
  for (const [key, prop] of Object.entries(spec.properties || {})) {
    shape[key] = buildZodField(z, prop?.required || !topRequired.has(key) ? prop : { ...prop, required: true });
  }
  const obj = z.object(shape);
  return spec.description ? obj.describe(spec.description) : obj;
}

function coerceStructuredValue(val, expectedType) {
  if ((expectedType === 'object' || expectedType === 'array') && typeof val === 'string') {
    const trimmed = val.trim();
    if ((expectedType === 'object' && trimmed.startsWith('{')) || (expectedType === 'array' && trimmed.startsWith('['))) {
      try {
        return JSON.parse(trimmed);
      } catch {
        return val;
      }
    }
  }
  return val;
}

function checkType(val, expected) {
  if (expected === 'string') return typeof val === 'string';
  if (expected === 'boolean') return typeof val === 'boolean';
  if (expected === 'number') return typeof val === 'number' && Number.isFinite(val);
  if (expected === 'integer') return typeof val === 'number' && Number.isInteger(val);
  if (expected === 'array') return Array.isArray(val);
  if (expected === 'object') return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
  return true;
}

const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function defineToolSchema(spec = {}) {
  const jsonSchema = buildJsonSchema(spec);
  const zodSchema = buildZodSchema(spec);
  const topRequired = new Set(Array.isArray(spec.required) ? spec.required.map((k) => String(k)) : []);
  const props = spec.properties || {};

  function validate(rawArgs) {
    let input = rawArgs === undefined ? {} : rawArgs;
    if (typeof input === 'string' && input.trim().startsWith('{')) {
      try { input = JSON.parse(input); } catch {}
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { ok: false, error: 'Arguments must be a JSON object' };
    }
    for (const ownKey of Object.getOwnPropertyNames(input)) {
      if (FORBIDDEN_PROTO_KEYS.has(ownKey)) {
        return {
          ok: false,
          code: 'PROTOTYPE_POLLUTION_FORBIDDEN',
          error: `Forbidden prototype key "${ownKey}" in tool arguments`,
        };
      }
    }
    const clean = {};
    for (const [key, def] of Object.entries(props)) {
      const expectedType = def.type || 'string';
      const rawVal = Object.hasOwn(input, key) ? input[key] : undefined;
      if (rawVal === undefined) {
        if (def.required || topRequired.has(key)) return { ok: false, error: `Missing required argument "${key}"` };
        if (def.default !== undefined) {
          Object.defineProperty(clean, key, { value: def.default, enumerable: true, writable: true, configurable: true });
        }
        continue;
      }
      const val = coerceStructuredValue(rawVal, expectedType);
      if (!checkType(val, expectedType)) {
        return { ok: false, error: `Argument "${key}" must be of type ${expectedType}` };
      }
      if (expectedType === 'string' && def.maxLength != null && val.length > def.maxLength) {
        return { ok: false, error: `Argument "${key}" exceeds maxLength ${def.maxLength}` };
      }
      if (Array.isArray(def.enum) && !def.enum.includes(val)) {
        return { ok: false, error: `Argument "${key}" must be one of: ${def.enum.join(', ')}` };
      }
      Object.defineProperty(clean, key, { value: val, enumerable: true, writable: true, configurable: true });
    }
    if (!spec.additionalProperties) {
      for (const extraKey of Object.keys(input)) {
        if (!Object.hasOwn(props, extraKey)) {
          return { ok: false, error: `Unexpected argument "${extraKey}"` };
        }
      }
    } else {
      for (const k of Object.getOwnPropertyNames(input)) {
        if (FORBIDDEN_PROTO_KEYS.has(k)) {
          return {
            ok: false,
            code: 'PROTOTYPE_POLLUTION_FORBIDDEN',
            error: `Forbidden prototype key "${k}" in tool arguments`,
          };
        }
        if (!Object.hasOwn(clean, k)) {
          Object.defineProperty(clean, k, { value: input[k], enumerable: true, writable: true, configurable: true });
        }
      }
    }
    return { ok: true, value: clean };
  }

  return { jsonSchema, zodSchema, validate };
}

module.exports = { defineToolSchema, loadZod, buildJsonSchema, buildZodSchema };
