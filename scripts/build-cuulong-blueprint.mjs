#!/usr/bin/env node
/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCuulongBlueprint, verifyBlueprintZero403AndRules } from './lib/cuulong-blueprint-builder.mjs';

const DEFAULT_OUT_PATH = fileURLToPath(new URL('./fixtures/cuulong-schema-portals-blueprint.json', import.meta.url));

function parseArgs(argv) {
  let mode = '';
  let outPath = DEFAULT_OUT_PATH;
  for (const arg of argv) {
    if (arg === '--write') mode = 'write';
    else if (arg === '--check') mode = 'check';
    else if (arg.startsWith('--out=')) outPath = resolve(arg.slice('--out='.length).trim());
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!mode) {
    throw new Error('Usage: node scripts/build-cuulong-blueprint.mjs --write|--check [--out=<path>]');
  }
  return { mode, outPath };
}

export async function runBlueprintCli({ mode, outPath = DEFAULT_OUT_PATH }) {
  const blueprint = buildCuulongBlueprint();
  const matrixStats = verifyBlueprintZero403AndRules(blueprint);
  const serialized = `${JSON.stringify(blueprint, null, 2)}\n`;

  if (mode === 'write') {
    await writeFile(outPath, serialized, 'utf8');
    return {
      result: 'WRITTEN',
      outPath,
      collections: blueprint.collections.length,
      essCollections: blueprint.collections.filter((c) => c.isEss).length,
      roles: blueprint.roles.length,
      portals: blueprint.portals.length,
      ...matrixStats,
    };
  }

  const existing = await readFile(outPath, 'utf8');
  if (existing !== serialized) {
    throw new Error(
      `Blueprint fixture ${outPath} is out of date with modular builder. Run: node scripts/build-cuulong-blueprint.mjs --write`,
    );
  }
  return {
    result: 'PASS',
    outPath,
    deterministic: true,
    zero403Verified: true,
    collections: blueprint.collections.length,
    essCollections: blueprint.collections.filter((c) => c.isEss).length,
    roles: blueprint.roles.length,
    portals: blueprint.portals.length,
    ...matrixStats,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const report = await runBlueprintCli(args);
    console.log(JSON.stringify(report, null, 2));
  } catch (err) {
    console.error(err?.stack || err?.message || String(err));
    process.exitCode = 1;
  }
}
