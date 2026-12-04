/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const { cloneSafe } = require('./schema');
const { scrubAndCapHttpBody } = require('./security-helpers');
const { redactPiiForLlm } = require('./llm-client');

function sanitizeTraceData(val, maxBytes = 16384) {
  if (val === undefined || val === null) return null;
  try {
    const piiRedacted = redactPiiForLlm(cloneSafe(val)).redacted;
    return scrubAndCapHttpBody(piiRedacted, null, maxBytes);
  } catch {
    return null;
  }
}

module.exports = { sanitizeTraceData };
