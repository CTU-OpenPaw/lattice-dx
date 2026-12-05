/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

const SWISS_THEME_STYLE_ID = 'ldx-swiss-precision-theme';

const SWISS_THEME_CSS = `
:root {
  --ldx-bg: #f8fafc;
  --ldx-surface: #ffffff;
  --ldx-surface-muted: #f8fafc;
  --ldx-border: #e2e8f0;
  --ldx-ink: #0f172a;
  --ldx-muted: #475569;
  --ldx-primary: #1677ff;
  --ldx-obsidian-bg: #0b1120;
  --ldx-obsidian-surface: #111827;
  --ldx-obsidian-border: #1e293b;
  --ldx-radius: 10px;
}

html,
body {
  background-color: var(--ldx-bg);
  color: var(--ldx-ink);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

.ant-layout,
.ant-layout-content {
  background: var(--ldx-bg) !important;
}

.ldx-tabular-nums,
.ant-statistic-content-value,
.ant-table-cell,
[data-testid*="kpi"],
time {
  font-variant-numeric: tabular-nums;
}

/* Swiss Precision Topbar (48px white header) */
.ant-layout-header {
  height: 48px !important;
  min-height: 48px !important;
  line-height: 48px !important;
  padding-inline: 16px !important;
  background: #ffffff !important;
  border-bottom: 1px solid #e2e8f0 !important;
  color: #0f172a !important;
  box-shadow: none !important;
}

.ant-layout-header .ant-menu,
.ant-layout-header .ant-menu-horizontal {
  background: transparent !important;
  border-bottom: none !important;
  line-height: 46px !important;
}

.ant-layout-header .ant-menu-item,
.ant-layout-header .ant-menu-submenu-title,
.ant-layout-header a {
  color: #334155 !important;
  transition: color 150ms cubic-bezier(0.2, 0, 0, 1), background-color 150ms cubic-bezier(0.2, 0, 0, 1);
}

.ant-layout-header .ant-menu-item:hover,
.ant-layout-header .ant-menu-submenu-title:hover,
.ant-layout-header .ant-menu-item-selected,
.ant-layout-header .ant-menu-item-active {
  color: #1677ff !important;
}

.ant-layout-header .ant-menu-item-selected::after,
.ant-layout-header .ant-menu-submenu-selected::after {
  border-bottom-color: #1677ff !important;
}

.ant-layout-header .anticon,
.ant-layout-header .ant-btn-text {
  color: #334155 !important;
}

.ant-layout-header [data-testid="portal-switcher-button"]:hover {
  background: #eff6ff !important;
  border-color: #93c5fd !important;
  color: #1677ff !important;
}

.ant-layout-header [data-testid="ldx-notification-bell-btn"] {
  background: #f8fafc !important;
  border: 1px solid #e2e8f0 !important;
  color: #0f172a !important;
  border-radius: 8px !important;
  height: 32px !important;
  transition: background-color 150ms cubic-bezier(0.2, 0, 0, 1), border-color 150ms cubic-bezier(0.2, 0, 0, 1), color 150ms cubic-bezier(0.2, 0, 0, 1);
}

.ant-layout-header [data-testid="ldx-notification-bell-btn"]:hover,
.ant-layout-header [data-testid="ldx-notification-bell-btn"][aria-expanded="true"] {
  background: #eff6ff !important;
  border-color: #93c5fd !important;
  color: #1677ff !important;
}

/* Hide redundant duplicate NocoBase AppSwitcher when Lattice Portal Switcher is mounted */
.ant-layout-header:has(.nb-portal-switcher) [data-testid="app-switcher-button"],
.ant-layout-header:has(.nb-portal-switcher) .nb-app-switcher,
.ant-layout-header:has(.nb-portal-switcher) button[aria-label*="App" i]:not([data-testid="portal-switcher-button"]) {
  display: none !important;
}

/* Swiss Precision Sider */
.ant-layout-sider {
  background: #fbfbfd !important;
  border-right: 1px solid #e2e8f0 !important;
}

.ant-layout-sider .ant-menu {
  background: transparent !important;
  border-inline-end: none !important;
}

.ant-layout-sider .ant-menu-item,
.ant-layout-sider .ant-menu-submenu-title {
  color: #334155 !important;
  border-radius: 8px !important;
  transition: background-color 150ms cubic-bezier(0.2, 0, 0, 1), color 150ms cubic-bezier(0.2, 0, 0, 1);
}

.ant-layout-sider .ant-menu-item:hover,
.ant-layout-sider .ant-menu-submenu-title:hover {
  background: #f1f5f9 !important;
  color: #0f172a !important;
}

.ant-layout-sider .ant-menu-item-selected {
  background: #eff6ff !important;
  color: #1677ff !important;
  font-weight: 600 !important;
}

/* Motion, focus-visible, and unified DX-OS form controls */
.ant-btn,
.ant-card,
.ant-input,
.ant-select-selector,
[class*="dxos-"] select,
[class*="dxos-"] input,
[class*="dxos-"] button {
  transition: background-color 150ms cubic-bezier(0.2, 0, 0, 1), border-color 150ms cubic-bezier(0.2, 0, 0, 1), color 150ms cubic-bezier(0.2, 0, 0, 1), box-shadow 150ms cubic-bezier(0.2, 0, 0, 1);
}

:where(button, a, input, select, textarea, summary, [tabindex]):focus-visible {
  outline: 2px solid var(--ldx-primary);
  outline-offset: 2px;
}

[class*="dxos-"] select,
[class*="dxos-"] input:not([type="checkbox"]):not([type="radio"]) {
  height: 32px;
  padding: 4px 10px;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  background: var(--ldx-surface);
  color: var(--ldx-ink);
  font-size: 13px;
}

[class*="dxos-"] select:focus,
[class*="dxos-"] input:not([type="checkbox"]):not([type="radio"]):focus {
  border-color: var(--ldx-primary);
  box-shadow: 0 0 0 2px rgba(22, 119, 255, 0.14);
  outline: none;
}

[class*="dxos-"] button:not(.ant-btn) {
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

/* Scoped Obsidian dark telemetry panels */
.ldx-obsidian-panel {
  background: var(--ldx-obsidian-bg) !important;
  color: #f8fafc !important;
  border: 1px solid var(--ldx-obsidian-border) !important;
  border-radius: var(--ldx-radius);
  font-variant-numeric: tabular-nums;
}

.ldx-obsidian-panel .ldx-obsidian-card,
.ldx-obsidian-panel .ant-card {
  background: var(--ldx-obsidian-surface) !important;
  border: 1px solid var(--ldx-obsidian-border) !important;
  color: #f8fafc !important;
}

.ldx-obsidian-panel .ldx-obsidian-muted {
  color: #94a3b8 !important;
}

/* Bottom clearance so floating AI launcher never overlaps bottom-right controls/footers */
.ant-layout-content,
.dxos-studio-settings-page {
  padding-bottom: 84px !important;
}

/* Unify NocoBase native AI launcher on /admin/settings/* with Swiss #1677ff accent */
[aria-label="Open AI chat"] {
  background: var(--ldx-primary) !important;
  border-color: var(--ldx-primary) !important;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.14) !important;
}

/* Clause 5.2 attribution footer: centered in flow without overlapping cards or floating buttons */
.ldx-clause52-attribution {
  position: relative !important;
  z-index: 1;
  display: table !important;
  left: auto !important;
  transform: none !important;
  margin: 16px auto 20px !important;
  clear: both;
  font-variant-numeric: tabular-nums;
}
`.trim();

function ensureSwissPrecisionTheme(doc) {
  const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
  if (!targetDoc || !targetDoc.head || typeof targetDoc.createElement !== 'function') return null;
  if (typeof targetDoc.getElementById === 'function' && targetDoc.getElementById(SWISS_THEME_STYLE_ID)) {
    return null;
  }
  if (typeof targetDoc.querySelector === 'function' && targetDoc.querySelector(`style[data-ldx-style="${SWISS_THEME_STYLE_ID}"]`)) {
    return null;
  }
  const styleEl = targetDoc.createElement('style');
  styleEl.id = SWISS_THEME_STYLE_ID;
  if (typeof styleEl.setAttribute === 'function') {
    styleEl.setAttribute('data-ldx-style', SWISS_THEME_STYLE_ID);
  }
  styleEl.textContent = SWISS_THEME_CSS;
  targetDoc.head.appendChild(styleEl);
  return styleEl;
}

module.exports = {
  SWISS_THEME_STYLE_ID,
  SWISS_THEME_CSS,
  ensureSwissPrecisionTheme,
};
