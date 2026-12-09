/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DXOS_DOMAIN_SKILL_NAMES = Object.freeze([
  'dxos-app-builder',
  'dxos-ui-composer',
  'dxos-workflow-dmn',
  'dxos-agent-lifecycle',
  'dxos-platform-governance',
  'dxos-ops-rag-analyst',
  'dxos-itot-telemetry',
  'dxos-employee-onboarding',
]);

function stripQuotes(raw) {
  const s = String(raw || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

function parseSkillMarkdown(rawText, fallbackName) {
  const text = String(rawText || '');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return {
      scope: 'SPECIFIED',
      name: fallbackName,
      description: '',
      tools: [],
      introduction: { title: fallbackName, about: '' },
      content: text.trim(),
      from: 'dxos-ai',
    };
  }
  const fmLines = match[1].split(/\r?\n/);
  const content = match[2].trim();
  const meta = {
    scope: 'SPECIFIED',
    name: fallbackName,
    description: '',
    tools: [],
    introduction: { title: fallbackName, about: '' },
  };
  let section = '';
  for (const rawLine of fmLines) {
    const line = rawLine.replace(/\r$/, '');
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();
    if (indent === 0) {
      section = '';
      const kv = trimmed.match(/^([a-zA-Z0-9_]+)\s*:\s*(.*)$/);
      if (!kv) continue;
      const key = kv[1];
      const valStr = kv[2].trim();
      if (!valStr) {
        section = key;
        continue;
      }
      if (key === 'scope' || key === 'name' || key === 'description') {
        meta[key] = stripQuotes(valStr);
      }
    } else if (section === 'tools' && trimmed.startsWith('-')) {
      const toolName = stripQuotes(trimmed.slice(1));
      if (toolName) meta.tools.push(toolName);
    } else if (section === 'introduction') {
      const kv = trimmed.match(/^([a-zA-Z0-9_]+)\s*:\s*(.+)$/);
      if (kv && (kv[1] === 'title' || kv[1] === 'about')) {
        meta.introduction[kv[1]] = stripQuotes(kv[2]);
      }
    }
  }
  return {
    scope: meta.scope || 'SPECIFIED',
    name: meta.name || fallbackName,
    description: meta.description || meta.introduction?.about || '',
    content,
    tools: [...new Set(meta.tools)],
    introduction: {
      title: meta.introduction?.title || meta.name || fallbackName,
      about: meta.introduction?.about || meta.description || '',
    },
    from: 'dxos-ai',
  };
}

let cachedDescriptors = null;

function loadDxosSkillDescriptors({ refresh = false } = {}) {
  if (cachedDescriptors && !refresh) {
    return cachedDescriptors.map((d) => ({
      ...d,
      tools: [...d.tools],
      introduction: { ...d.introduction },
    }));
  }
  const descriptors = [];
  for (const skillName of DXOS_DOMAIN_SKILL_NAMES) {
    const mdPath = path.join(__dirname, skillName, 'SKILLS.md');
    const raw = fs.readFileSync(mdPath, 'utf8');
    descriptors.push(parseSkillMarkdown(raw, skillName));
  }
  cachedDescriptors = descriptors;
  return descriptors.map((d) => ({
    ...d,
    tools: [...d.tools],
    introduction: { ...d.introduction },
  }));
}

function resolveSkillsManager(appOrPlugin) {
  const candidates = [
    appOrPlugin?.ai?.skillsManager,
    appOrPlugin?.app?.ai?.skillsManager,
    appOrPlugin?.app?.pm?.get?.('ai')?.ai?.skillsManager,
    appOrPlugin?.pm?.get?.('ai')?.ai?.skillsManager,
    appOrPlugin?.skillsManager,
  ];
  for (const sm of candidates) {
    if (sm && typeof sm.registerSkills === 'function') return sm;
  }
  return null;
}

async function registerDxosDomainSkills(appOrPlugin) {
  const descriptors = loadDxosSkillDescriptors();
  const skillsManager = resolveSkillsManager(appOrPlugin);
  if (!skillsManager) {
    return {
      registered: [],
      skipped: true,
      reason: 'skillsManager_unavailable',
      skills: descriptors.map((d) => d.name),
    };
  }
  const registered = [];
  const errors = [];
  for (const descriptor of descriptors) {
    try {
      await skillsManager.registerSkills({
        scope: descriptor.scope || 'SPECIFIED',
        name: descriptor.name,
        description: descriptor.description,
        content: descriptor.content,
        tools: descriptor.tools,
        introduction: descriptor.introduction,
        from: 'dxos-ai',
      });
      registered.push(descriptor.name);
    } catch (err) {
      errors.push({ name: descriptor.name, message: err?.message || 'registerSkills failed' });
    }
  }
  return {
    registered,
    skipped: false,
    ...(errors.length ? { errors } : {}),
  };
}

function getDxosSkillPlaybook(skillInput = 'all', topicOrOpts = '') {
  const descriptors = loadDxosSkillDescriptors();
  const rawSkill = String(skillInput || 'all').trim().toLowerCase();
  const isOptsObj = Boolean(topicOrOpts) && typeof topicOrOpts === 'object' && !Array.isArray(topicOrOpts);
  const cleanTopic = String(isOptsObj ? (topicOrOpts.topic || '') : (topicOrOpts || '')).trim().toLowerCase();
  const includeFullMarkdown = isOptsObj ? topicOrOpts.includeFullMarkdown !== false : true;

  if (!rawSkill || rawSkill === 'all' || rawSkill === '*') {
    const filtered = cleanTopic
      ? descriptors.filter((d) => (
          d.name.includes(cleanTopic)
          || d.description.toLowerCase().includes(cleanTopic)
          || d.content.toLowerCase().includes(cleanTopic)
          || d.tools.some((t) => t.toLowerCase().includes(cleanTopic))
        ))
      : descriptors;
    const list = filtered.length ? filtered : descriptors;
    return {
      skill: 'all',
      count: list.length,
      availableSkills: [...DXOS_DOMAIN_SKILL_NAMES],
      ...(cleanTopic ? { topic: cleanTopic } : {}),
      skills: list.map((d) => ({
        name: d.name,
        scope: d.scope,
        title: d.introduction.title,
        about: d.introduction.about,
        description: d.description,
        tools: d.tools,
        ...((cleanTopic || includeFullMarkdown) && cleanTopic ? { playbook: d.content } : {}),
      })),
    };
  }

  const exact = descriptors.find((d) => d.name === rawSkill)
    || descriptors.find((d) => d.name.includes(rawSkill) || d.tools.some((t) => t.toLowerCase() === rawSkill));
  if (!exact) {
    return null;
  }

  let playbookContent = exact.content;
  if (cleanTopic) {
    const sections = exact.content.split(/\n(?=##\s+)/);
    const matchingSections = sections.filter((sec) => sec.toLowerCase().includes(cleanTopic));
    if (matchingSections.length > 0) {
      playbookContent = matchingSections.join('\n\n');
    }
  }

  return {
    skill: exact.name,
    scope: exact.scope,
    from: exact.from,
    title: exact.introduction.title,
    about: exact.introduction.about,
    description: exact.description,
    tools: exact.tools,
    ...(cleanTopic ? { topic: cleanTopic } : {}),
    ...(includeFullMarkdown ? { playbook: playbookContent } : {}),
  };
}

module.exports = {
  DXOS_DOMAIN_SKILL_NAMES,
  parseSkillMarkdown,
  loadDxosSkillDescriptors,
  resolveSkillsManager,
  registerDxosDomainSkills,
  getDxosSkillPlaybook,
};
