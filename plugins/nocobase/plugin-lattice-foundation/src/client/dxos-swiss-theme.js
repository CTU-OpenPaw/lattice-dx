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
  padding-inline: 0 !important;
  background: #ffffff !important;
  border-bottom: 1px solid #e2e8f0 !important;
  color: #0f172a !important;
  box-shadow: none !important;
}

.ant-layout-header .ant-pro-top-nav-header-main {
  padding-inline: 16px !important;
}

.ant-layout-header .ant-pro-global-header {
  margin-inline: 16px !important;
}

/* Option B Brand Lockup: [30x30] LatticeDX + Enterprise OS */
.ant-layout-header #logo img,
.ant-layout-header .ant-pro-top-nav-header-logo img,
.ant-layout-header .ant-pro-global-header-logo img {
  width: 30px !important;
  height: 30px !important;
  border-radius: 6px !important;
  object-fit: contain !important;
  flex-shrink: 0 !important;
  display: block !important;
}

.ant-layout-header #logo,
.ant-layout-header .ant-pro-top-nav-header-logo,
.ant-layout-header .ant-pro-global-header-logo {
  width: auto !important;
  min-width: 0 !important;
  height: 48px !important;
  display: inline-flex !important;
  align-items: center !important;
  gap: 10px !important;
  margin-right: 0 !important;
  overflow: visible !important;
}

.ant-layout-header #logo > div,
.ant-layout-header #logo > div > div,
.ant-layout-header #logo > a,
.ant-layout-header #logo > a > div,
.ant-layout-header #logo > a > div > div,
.ant-layout-header .ant-pro-top-nav-header-logo > div,
.ant-layout-header .ant-pro-top-nav-header-logo > div > div,
.ant-layout-header .ant-pro-global-header-logo > div,
.ant-layout-header .ant-pro-global-header-logo > div > div,
.ant-layout-header .ant-pro-global-header-logo > a > div,
.ant-layout-header .ant-pro-global-header-logo > a > div > div {
  width: auto !important;
  min-width: 0 !important;
  height: auto !important;
  margin-right: 0 !important;
  display: inline-flex !important;
  align-items: center !important;
  gap: 10px !important;
}

.ldx-brand-lockup-text {
  display: inline-flex;
  flex-direction: column;
  justify-content: center;
  gap: 1px;
  line-height: 1.15;
  min-width: 0;
}

.ldx-brand-lockup-title {
  font-size: 14px;
  font-weight: 700;
  color: #0f172a;
  letter-spacing: -0.015em;
  white-space: nowrap;
}

.ldx-brand-lockup-sub {
  font-size: 10px;
  font-weight: 500;
  color: #64748b;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  white-space: nowrap;
}

@media (min-width: 992px) {
  body:not([data-ldx-route-kind="workspace"]):has(.ant-layout-sider:not(.ant-layout-sider-collapsed)) .ant-layout-header .ant-pro-top-nav-header-main-left {
    margin-left: -16px !important;
    width: 200px !important;
    min-width: 200px !important;
    height: 48px !important;
    padding: 0 14px 0 16px !important;
    background: #fbfbfd !important;
    border-right: 1px solid #e2e8f0 !important;
    box-sizing: border-box !important;
    margin-right: 12px !important;
    flex-shrink: 0 !important;
  }
}

/* Flush-left fallback on mobile or sidebar-absent pages */
@media (max-width: 991px) {
  .ant-layout-header .ant-pro-top-nav-header-main-left {
    width: auto !important;
    min-width: 0 !important;
    margin-left: 0 !important;
    padding: 0 !important;
    background: transparent !important;
    border-right: none !important;
    margin-right: 12px !important;
  }
}

body[data-ldx-route-kind="workspace"] .ant-layout-header .ant-pro-top-nav-header-main-left,
body:not(:has(.ant-layout-sider)) .ant-layout-header .ant-pro-top-nav-header-main-left {
  width: auto !important;
  min-width: 0 !important;
  margin-left: 0 !important;
  padding: 0 !important;
  background: transparent !important;
  border-right: none !important;
  margin-right: 12px !important;
}

.ant-layout-header .anticon,
.ant-layout-header .ant-btn-text {
  color: #334155 !important;
}

.ant-layout-header .ant-pro-top-nav-header-menu {
  flex: 1 1 0% !important;
  min-width: 0 !important;
  height: 48px !important;
  display: flex !important;
  align-items: center !important;
}

.ant-layout-header .ant-menu,
.ant-layout-header .ant-menu-horizontal {
  background: transparent !important;
  border-bottom: none !important;
  box-shadow: none !important;
  height: 48px !important;
  line-height: 30px !important;
  display: flex !important;
  align-items: center !important;
  flex-wrap: nowrap !important;
  flex: 1 1 auto !important;
  min-width: 0 !important;
}

/* Top horizontal nav tabs: invariant box geometry & font-weight across all states to prevent rc-overflow reflow/jumping */
.ant-layout-header .ant-menu-horizontal > .ant-menu-item,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item:hover,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item:focus,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item:focus-visible,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item-active,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item-selected {
  box-sizing: border-box !important;
  height: 32px;
  line-height: 30px !important;
  padding: 0 12px !important;
  margin: 0 2px !important;
  border: 1px solid transparent !important;
  border-radius: 8px !important;
  font-weight: 500 !important;
  letter-spacing: normal !important;
  white-space: nowrap !important;
  flex-shrink: 0 !important;
  top: 0 !important;
  vertical-align: middle !important;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: color 150ms cubic-bezier(0.2, 0, 0, 1), background-color 150ms cubic-bezier(0.2, 0, 0, 1), border-color 150ms cubic-bezier(0.2, 0, 0, 1), box-shadow 150ms cubic-bezier(0.2, 0, 0, 1) !important;
}

.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu:hover,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-active,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-open,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-selected {
  box-sizing: border-box !important;
  padding: 0 !important;
  margin: 0 2px !important;
  border: none !important;
  background: transparent !important;
  flex-shrink: 0 !important;
  top: 0 !important;
  vertical-align: middle !important;
  white-space: nowrap !important;
}

.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu > .ant-menu-submenu-title,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu:hover > .ant-menu-submenu-title,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu > .ant-menu-submenu-title:hover,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu > .ant-menu-submenu-title:focus,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu > .ant-menu-submenu-title:focus-visible,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-active > .ant-menu-submenu-title,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-open > .ant-menu-submenu-title,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-selected > .ant-menu-submenu-title {
  box-sizing: border-box !important;
  height: 32px !important;
  line-height: 30px !important;
  padding: 0 12px !important;
  margin: 0 !important;
  border: 1px solid transparent !important;
  border-radius: 8px !important;
  font-weight: 500 !important;
  letter-spacing: normal !important;
  white-space: nowrap !important;
  display: inline-flex !important;
  align-items: center !important;
  gap: 6px !important;
  transition: color 150ms cubic-bezier(0.2, 0, 0, 1), background-color 150ms cubic-bezier(0.2, 0, 0, 1), border-color 150ms cubic-bezier(0.2, 0, 0, 1), box-shadow 150ms cubic-bezier(0.2, 0, 0, 1) !important;
}

.ant-layout-header .ant-menu-horizontal > .ant-menu-overflow-item[style*="position: absolute"] {
  border-width: 0 !important;
  padding-block: 0 !important;
}

.ant-layout-header .ant-menu-horizontal > .ant-menu-item .ant-menu-title-content,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item a,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu > .ant-menu-submenu-title .ant-menu-title-content,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu > .ant-menu-submenu-title a,
.ant-layout-header .ant-menu-horizontal .ant-pro-base-menu-horizontal-item-title,
.ant-layout-header .ant-menu-horizontal .ant-pro-base-menu-horizontal-item-text {
  font-weight: 500 !important;
  letter-spacing: normal !important;
  white-space: nowrap !important;
  padding: 0 !important;
  margin: 0 !important;
}

.ant-layout-header .ant-menu-horizontal > .ant-menu-item::after,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item-selected::after,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item-active::after,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item:hover::after,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu::after,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-selected::after,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-active::after,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu:hover::after {
  display: none !important;
  border-bottom: none !important;
  content: none !important;
}

.ant-layout-header .ant-menu-item,
.ant-layout-header .ant-menu-submenu-title,
.ant-layout-header a {
  color: #334155 !important;
  transition: color 150ms cubic-bezier(0.2, 0, 0, 1), background-color 150ms cubic-bezier(0.2, 0, 0, 1);
}

.ant-layout-header .ant-menu-horizontal > .ant-menu-item:hover,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item-active,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu:hover > .ant-menu-submenu-title,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-active > .ant-menu-submenu-title,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-open > .ant-menu-submenu-title {
  background: #f1f5f9 !important;
  color: #1677ff !important;
  border-color: #cbd5e1 !important;
}

.ant-layout-header .ant-menu-horizontal > .ant-menu-item:hover a,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item:hover .anticon,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item-active a,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item-active .anticon,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu:hover > .ant-menu-submenu-title a,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu:hover > .ant-menu-submenu-title .anticon,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-active > .ant-menu-submenu-title a,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-active > .ant-menu-submenu-title .anticon,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-open > .ant-menu-submenu-title a,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-open > .ant-menu-submenu-title .anticon {
  color: #1677ff !important;
}

/* Selected top horizontal tab: distinct Swiss colored filled pill highlight */
.ant-layout-header .ant-menu-horizontal > .ant-menu-item-selected,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item-selected:hover,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-selected > .ant-menu-submenu-title,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-selected:hover > .ant-menu-submenu-title,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-selected > .ant-menu-submenu-title:hover {
  background: #eff6ff !important;
  color: #1d4ed8 !important;
  border: 1px solid #bfdbfe !important;
  border-radius: 8px !important;
  box-shadow: inset 0 -2px 0 0 #1677ff !important;
}

.ant-layout-header .ant-menu-horizontal > .ant-menu-item-selected a,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item-selected .anticon,
.ant-layout-header .ant-menu-horizontal > .ant-menu-item-selected .ant-menu-title-content,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-selected > .ant-menu-submenu-title a,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-selected > .ant-menu-submenu-title .anticon,
.ant-layout-header .ant-menu-horizontal > .ant-menu-submenu-selected > .ant-menu-submenu-title .ant-menu-title-content {
  color: #1d4ed8 !important;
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

/* Option A Top-Right Bar Declutter & Tight 6px Swiss Rhythm */
[data-testid="plugin-settings-button"],
[data-testid="help-button"],
.ant-pro-top-nav-header-header-actions-item:has(> [data-testid="plugin-settings-button"]),
.ant-pro-top-nav-header-header-actions-item:has(> [data-testid="help-button"]),
.ant-pro-global-header-header-actions-item:has(> [data-testid="plugin-settings-button"]),
.ant-pro-global-header-header-actions-item:has(> [data-testid="help-button"]),
.ant-pro-global-header-header-actions div:has(> [data-testid="help-button"]):not(:has(.nb-portal-switcher)):not(:has([data-testid="ldx-notification-bell-wrap"])),
.ant-pro-global-header-header-actions > div > div > div:empty,
.ant-pro-global-header-header-actions .ant-divider-vertical,
.ant-pro-global-header-header-actions .nb-topbar-actions-list > div:empty,
.ant-pro-global-header-header-actions .nb-topbar-actions-list > div:has([data-testid="plugin-settings-button"]):not(:has(.nb-portal-switcher)):not(:has([data-testid="ldx-notification-bell-wrap"])),
.ant-pro-global-header-header-actions .nb-topbar-actions-list > div:not(:has(button, a, [data-testid])) {
  display: none !important;
  width: 0 !important;
  min-width: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
}

.ant-pro-global-header-header-actions,
.ant-pro-global-header-header-actions-item {
  height: 48px !important;
  display: inline-flex !important;
  align-items: center !important;
}

.ant-pro-global-header-header-actions > div > div {
  display: inline-flex !important;
  align-items: center !important;
  height: 48px !important;
  gap: 6px !important;
}

.ant-pro-global-header-header-actions > div > div > div:has(.nb-portal-switcher),
.ant-pro-global-header-header-actions .nb-topbar-actions-list {
  display: inline-flex !important;
  align-items: center !important;
  gap: 6px !important;
  height: 48px !important;
  line-height: 1 !important;
}

.ant-pro-global-header-header-actions .nb-topbar-actions-list > div {
  display: inline-flex !important;
  align-items: center !important;
  height: 32px !important;
  line-height: 1 !important;
}

.ant-pro-global-header-header-actions .nb-portal-switcher,
.ant-pro-global-header-header-actions [data-testid="ldx-notification-bell-wrap"] {
  height: 32px !important;
  margin-right: 0 !important;
  line-height: 1 !important;
  vertical-align: middle !important;
}

.ant-pro-global-header-header-actions > div > div > div:has([data-testid="user-center-button"]),
.ant-pro-global-header-header-actions .ant-dropdown-trigger:has([data-testid="user-center-button"]),
.ant-pro-global-header-header-actions .nb-user-center {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  height: 32px !important;
  line-height: 1 !important;
  vertical-align: middle !important;
  margin: 0 !important;
  padding: 0 !important;
}

.ant-pro-global-header-header-actions .nb-user-center {
  width: 32px !important;
}

.ant-pro-global-header-header-actions [data-testid="user-center-button"],
.ant-pro-global-header-header-actions [data-testid="ui-editor-button"] {
  width: 32px !important;
  height: 32px !important;
  min-width: 32px !important;
  padding: 0 !important;
  margin: 0 !important;
  line-height: 1 !important;
  vertical-align: middle !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  background: #f8fafc !important;
  border: 1px solid #e2e8f0 !important;
  border-radius: 8px !important;
  color: #0f172a !important;
  transition: background-color 150ms cubic-bezier(0.2, 0, 0, 1), border-color 150ms cubic-bezier(0.2, 0, 0, 1), color 150ms cubic-bezier(0.2, 0, 0, 1) !important;
}

.ant-pro-global-header-header-actions [data-testid="user-center-button"]:hover,
.ant-pro-global-header-header-actions [data-testid="ui-editor-button"]:hover {
  background: #eff6ff !important;
  border-color: #93c5fd !important;
  color: #1677ff !important;
}

/* Hide redundant duplicate NocoBase AppSwitcher when Lattice Portal Switcher is mounted */
.ant-layout-header:has(.nb-portal-switcher) [data-testid="app-switcher-button"],
.ant-layout-header:has(.nb-portal-switcher) .nb-app-switcher,
.ant-layout-header:has(.nb-portal-switcher) .ant-pro-layout-apps-icon,
.ant-layout-header:has(.nb-portal-switcher) button[aria-label*="App" i]:not([data-testid="portal-switcher-button"]) {
  display: none !important;
}

/* Settings route: hide theme/UI editor trigger (never hide shared wrapper holding switcher/bell, keep AI Agent launcher visible!) */
body[data-ldx-route-kind="settings"] .ant-layout-header [data-testid="ui-editor-button"],
body[data-ldx-route-kind="settings"] .ant-layout-header [data-testid*="theme"],
body[data-ldx-route-kind="settings"] .ant-layout-header button:has(.anticon-bg-colors),
body[data-ldx-route-kind="settings"] .ant-pro-top-nav-header-header-actions-item:has([data-testid="ui-editor-button"]),
body[data-ldx-route-kind="settings"] .ant-pro-global-header-header-actions .nb-topbar-actions-list > div:has([data-testid="ui-editor-button"]):not(:has(.nb-portal-switcher)):not(:has([data-testid="ldx-notification-bell-wrap"])) {
  display: none !important;
  width: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
}

/* Style NocoBase native AI launcher on /admin/settings/* to match right-docked white tab with purple sparkle square */
body[data-ldx-route-kind="settings"] [aria-label="Open AI chat"]:not([data-testid="dxos-portal-ai-float-btn"]) {
  position: fixed !important;
  right: -8px !important;
  inset-inline-end: -8px !important;
  bottom: 42px !important;
  width: auto !important;
  height: auto !important;
  padding: 9px 22px 9px 10px !important;
  border-radius: 31px 0 0 31px !important;
  background: #ffffff !important;
  border: none !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  opacity: 0.92 !important;
  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.16), 0 3px 6px rgba(15, 23, 42, 0.1) !important;
  transform: translateX(0) !important;
  transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease !important;
  cursor: pointer !important;
}

body[data-ldx-route-kind="settings"] [aria-label="Open AI chat"]:not([data-testid="dxos-portal-ai-float-btn"]):hover {
  transform: translateX(-8px) !important;
  opacity: 1 !important;
}

body[data-ldx-route-kind="settings"] [aria-label="Open AI chat"]:not([data-testid="dxos-portal-ai-float-btn"]) .ai-chat-button-badge,
body[data-ldx-route-kind="settings"] [aria-label="Open AI chat"]:not([data-testid="dxos-portal-ai-float-btn"]) img,
body[data-ldx-route-kind="settings"] [aria-label="Open AI chat"]:not([data-testid="dxos-portal-ai-float-btn"]) svg {
  display: none !important;
}

body[data-ldx-route-kind="settings"] [aria-label="Open AI chat"]:not([data-testid="dxos-portal-ai-float-btn"])::after {
  content: "";
  width: 42px;
  height: 42px;
  border-radius: 10px;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='22' height='22' viewBox='0 0 24 24' fill='none' stroke='%23ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z'/%3E%3Cpath d='M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9L19 16z'/%3E%3C/svg%3E") center / 22px 22px no-repeat, linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%);
  box-shadow: 0 2px 8px rgba(79, 70, 229, 0.35);
  display: inline-block;
  flex-shrink: 0;
}

/* Workspace deduplication when topbar editor or portal hero block is already rendered */
.ant-layout:has([data-testid="ui-editor-button"]) [data-testid="ldx-workspace-ui-editor-toggle"],
body:has(.ant-layout-header [data-testid="ui-editor-button"]) [data-testid="ldx-workspace-ui-editor-toggle"],
body[data-ldx-route-kind="workspace"]:has([data-testid="dxos-portal-hero-block"]) [data-testid="ldx-workspace-command-strip"],
[data-ldx-deduped-topnav="true"] {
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

[class*="dxos-"] select {
  max-width: 100%;
  line-height: 22px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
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
.dxos-studio-settings-page,
body[data-ldx-route-kind="portal"] .ant-layout-content,
body[data-ldx-route-kind="workspace"] .ant-layout-content {
  padding-bottom: 84px !important;
}

/* Settings sidebar: push hardcoded Plugin manager below curated DX-OS Studio / AI / PARA items */
body[data-ldx-route-kind="settings"] .ant-layout-sider .ant-menu-root {
  display: flex !important;
  flex-direction: column !important;
}

body[data-ldx-route-kind="settings"] .ant-layout-sider .ant-menu-root [data-menu-id$="-plugin-manager"] {
  order: 90 !important;
}

body[data-ldx-route-kind="settings"] .ant-layout-sider .ant-menu-root [data-menu-id$="-plugin-manager"] + .ant-menu-item-divider {
  display: none !important;
}

/* Portal vertical rhythm: keep initial Kanban header & search above floating AI launcher on 1440x900 */
body[data-ldx-route-kind="portal"] .ant-layout-content {
  padding: 8px 20px 84px !important;
}

body[data-ldx-route-kind="portal"] .ant-page-header,
body[data-ldx-route-kind="portal"] h1 {
  margin-bottom: 8px !important;
  padding-block: 6px !important;
}

body[data-ldx-route-kind="portal"] .ant-card-body {
  padding: 12px 16px !important;
}

body[data-ldx-route-kind="portal"] .nb-block-item {
  margin-bottom: 10px !important;
}

body[data-ldx-route-kind="portal"] .ant-space-vertical {
  row-gap: 10px !important;
}

body[data-ldx-route-kind="portal"] [data-testid="dxos-portal-hero-block"] {
  padding: 10px 16px !important;
}

body[data-ldx-route-kind="portal"] [data-testid="dxos-kpi-metric-block"],
body[data-ldx-route-kind="portal"] [data-testid="dxos-record-workbench-block"],
body[data-ldx-route-kind="portal"] [data-testid="dxos-chatter-panel"] {
  padding: 10px 14px !important;
  gap: 8px !important;
}

body[data-ldx-route-kind="portal"] [data-testid="dxos-kpi-metric-block"] > div:first-child {
  margin-bottom: 8px !important;
}

body[data-ldx-route-kind="portal"] [data-testid="dxos-kpi-metric-block"] > div:last-child > div {
  padding: 10px 14px !important;
}

body[data-ldx-route-kind="portal"] [data-testid="dxos-kanban-schedule-block"] {
  padding: 12px 16px 56px !important;
  gap: 8px !important;
}

@media (min-width: 1200px) {
  body[data-ldx-route-kind="portal"] [data-testid="dxos-kanban-search-input"] {
    max-width: 760px !important;
  }
}

[data-testid="dxos-portal-ai-float-btn"] {
  bottom: 42px !important;
  right: -8px !important;
  inset-inline-end: -8px !important;
  background: #ffffff !important;
  border-radius: 31px 0 0 31px !important;
  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.16), 0 3px 6px rgba(15, 23, 42, 0.1) !important;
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
