# AI Employee File Export/Voucher Actions & Org-Level OAuth2 LatticeFlow v2 Automation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give all 15 Cửu Long AI Employees governed CSV/Excel/PDF file export (`dxos_export_report` + `dxosAi:downloadExport`) and voucher `submit`/`cancel` actions, fix Gmail OAuth2 UTF-8 subjects + `.local` demo routing + OAuth2 PKCE redirect state, provision 3 Org-level OAuth2 connectors + 4 daily/event LatticeFlow v2 OAuth2 automations, and clean up the 2 legacy DB rule titles mentioning `n8n`.

**Architecture:** Reuse existing Pure-OSI server primitives (`executeGovernedExport` from `plugin-dxos-blocks`, `submitVoucher`/`cancelVoucher` from `plugin-lattice-foundation`, `connector-vault.js` AES-256-GCM OAuth2 PKCE, and `plugin-dxos-studio` LatticeFlow v2 cron/record DAGs) with zero new external services or core schema migrations. Keep all export & write security invariants uniform across REST, AI, and governed download endpoints.

**Tech Stack:** Node.js (CommonJS NocoBase plugins + ESM scripts), React (`React.createElement`), NocoBase v2, PostgreSQL 16 FORCE RLS, LatticeFlow v2, OAuth2 PKCE S256, `node:test`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-ai-export-and-oauth2-automation-design.md`

## Global Constraints
- Worktree ONLY: `C:\Users\Truong Duy\.codex\worktrees\native-multi-portal-pof` (NEVER modify `E:\pmnm2026`).
- Every new/modified `.js`/`.cjs`/`.mjs` file MUST carry the CTU-OpenPaw `@file LatticeDX — Open Digital Enterprise Platform` + `SPDX-License-Identifier: Apache-2.0` header (`source-headers.mjs --check` PASS).
- 100% Pure-OSI & Brand Hygiene: zero banned strings (`n8n`, `thingsboard`, `emqx`, legacy `co`+`pilot` term) outside `docs/superpowers/*`; `generate-sbom.mjs --check` and `pnpm pof:check` PASS.
- Never commit, log, or print OAuth2 client secrets, access/refresh tokens, API keys, or raw JWTs; never send real external emails to third parties during automated tests (use `dryRun` or mocked `fetchImpl`).
- `ldx_director` and `ldx_auditor` remain 100% read-only on mutations; `ldx_driver` remains excluded from `latticeIncidentCases`; ESS `own` isolation and `unitCost`/`grossMargin`/`salaryBandVnd` redaction remain enforced identically across REST, AI, and downloads.

## Review Focus
1. **Cross-user download token misuse:** If authenticated User B requests `GET /api/dxosAi:downloadExport?token=<User A's token>`, server MUST reject with `403 EXPORT_TOKEN_FORBIDDEN` (and expired/unknown tokens return `404`), never leaking User A's CSV/XLSX/PDF bytes.
2. **Unauthorized collection / sensitive-field filter oracle via `dxos_export_report`:** A non-HR role passing `filter: { salaryBandVnd: { $gt: 1 } }` on `latticeCustomRecruitmentOpenings`, or `ldx_driver` requesting `latticeIncidentCases`, or an ESS user requesting another employee's `latticeCustomPayslips`, MUST fail closed (`403`) or return strictly own-scoped redacted rows.
3. **Read-only roles attempting voucher `submit`/`cancel` via `dxos_execute_record_action`:** `ldx_director` and `ldx_auditor` MUST be blocked with `403` before enqueueing or executing any `submit`/`cancel` mutation.
4. **Re-provisioning wiping live OAuth2 tokens:** Running `provision-cuulong-ai-workflows.mjs` a second time AFTER Admin connects Google OAuth2 in `/admin/settings/workflow/connectors` MUST NOT pass `secrets: {}` or overwrite `encryptedSecretsJson` / `oauthConfigJson` on `cuulong-gmail-oauth2`, `cuulong-sheets-oauth2`, or `cuulong-drive-oauth2`.
5. **Vietnamese UTF-8 subject mojibake & `.local` email bounce in `gmail.send`:** Sending a Vietnamese subject (`Báo cáo Đầu ngày — Cửu Long AquaAgro`) to a seeded `plant1.aqua@cuulong.local` recipient when `secrets.defaultTo` is set MUST RFC 2047 encode the `Subject:` header and route `To:` to `secrets.defaultTo` while preserving the original `.local` email in the body note (and rejecting header CRLF injection).

---

## File Structure
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-tools-core.js` — register `dxos_export_report` in operational tool list & default permissions.
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-schemas.js` — add `dxos_export_report: 'ALLOW'` to profile tool permission schemas & system prompt guidance.
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-configure-platform.js` — include `dxos_export_report: 'ALLOW'` in dynamic role/profile permission defaults.
- Create: `plugins/nocobase/plugin-dxos-ai/src/server/ai-export-store.js` — bounded TTL artifact store (`storeExportArtifact`, `consumeExportArtifact`, `buildMarkdownPreview`) keyed by 256-bit random opaque tokens bound to `{ userId, organizationId }`.
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-operational-tools.js` — implement `dxos_export_report` tool delegating to `executeGovernedExport` under tenant RLS, and extend `dxos_execute_record_action` to support `operation: 'submit' | 'cancel'`.
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-resource.js` — register `GET /api/dxosAi:downloadExport` endpoint and list `dxos_export_report` in tool prompt instructions.
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-hitl-executors.js` — support HITL execution of `dxos_execute_record_action` with `operation: 'submit' | 'cancel'`.
- Modify: `plugins/nocobase/plugin-dxos-ai/src/client/portal-agent-launcher.js:1623-1740` — remove the redundant floating `dxos-portal-ai-native-switcher-bar` (`• Trợ lý AI [...] ×`) pill overlay while keeping the native AI chat drawer & fallback drawer intact; update existing launcher tests in `plugins/nocobase/plugin-dxos-ai/tests/`.
- Create: `plugins/nocobase/plugin-dxos-ai/tests/ai-export-and-voucher.test.cjs` — TDD tests covering export formats (`csv`/`xlsx`/`pdf`), RBAC/RLS/ESS/redaction, download token binding/expiry, and `submit`/`cancel` HITL enforcement.
- Modify: `plugins/nocobase/plugin-dxos-studio/src/server/flow/nodes/integrations.js` — RFC 2047 UTF-8 `Subject:` encoding and `.local` -> `secrets.defaultTo` fallback in `buildPresetRequest('gmail.send', ...)`.
- Modify: `plugins/nocobase/plugin-lattice-foundation/src/server/connector-vault.js` — allow optional `defaultTo` in `oauthStart` / preserve existing `defaultTo` secret across OAuth2 token exchange/refresh.
- Modify: `plugins/nocobase/plugin-dxos-studio/src/client/flow/connected-apps-panel.js` — persist/restore OAuth2 wizard context in `sessionStorage`, add `defaultTo` input for `gmail_oauth2`, and add 1-click **"Kết nối OAuth2"** button on existing OAuth2 rows in the Vault table.
- Create: `plugins/nocobase/plugin-dxos-studio/tests/oauth2-gmail-and-panel.test.cjs` — TDD tests covering RFC 2047 subjects, `.local` fallback, header-injection guard, and OAuth2 callback context persistence/restore.
- Modify: `scripts/fixtures/cuulong-ai-workflows-blueprint.json` — add `dxos_export_report: 'ALLOW'` to all 15 AI employees, add 3 OAuth2 PKCE connectors (`cuulong-gmail-oauth2`, `cuulong-sheets-oauth2`, `cuulong-drive-oauth2`), and add 4 OAuth2 LatticeFlow v2 DAG workflows.
- Modify: `scripts/provision-cuulong-ai-workflows.mjs` — accept `dxos_export_report` in `OPERATIONAL_TOOL_NAMES`, preserve existing Vault secrets/OAuth2 tokens on idempotent upsert, and cleanly deactivate/sanitize legacy default-org DB rule titles containing banned strings.
- Modify: `scripts/tests/cuulong-part-b-ai-workflows.test.mjs` — verify `dxos_export_report` across all 15 AI employees, 3 OAuth2 connectors (non-destructive re-upsert), 4 OAuth2 DAGs, and legacy cleanup logic.

---

### Task 1: AI Governed File Export (`dxos_export_report` + `dxosAi:downloadExport`) & Voucher `submit`/`cancel` (`plugin-dxos-ai`)

**Files:**
- Create: `plugins/nocobase/plugin-dxos-ai/src/server/ai-export-store.js`
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-tools-core.js`
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-schemas.js`
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-configure-platform.js`
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-operational-tools.js`
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-hitl-executors.js`
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-resource.js`
- Modify: `plugins/nocobase/plugin-dxos-ai/src/client/portal-agent-launcher.js:1623-1740`
- Test: `plugins/nocobase/plugin-dxos-ai/tests/ai-export-and-voucher.test.cjs` (+ update `portal-agent-launcher` test asserting floating `dxos-portal-ai-native-switcher-bar` is not rendered)

**Interfaces:**
- Consumes: `executeGovernedExport(db, ctx, input, { isRoot, actor })` from `@latticedx/plugin-dxos-blocks/src/server/governed-export`; `submitVoucher(db, collection, id, actor)` & `cancelVoucher(db, collection, id, reason, actor)` from `@latticedx/plugin-lattice-foundation/src/server/voucher-lifecycle`.
- Produces:
  - `storeExportArtifact({ buffer, filename, mimeType, sha256, userId, organizationId }, opts?) -> { token, expiresAt }`
  - `getExportArtifact(token, { currentUserId }?) -> artifact` (throws `404 EXPORT_TOKEN_NOT_FOUND` on missing/expired; throws `403 EXPORT_TOKEN_FORBIDDEN` if `currentUserId != null && artifact.userId != null && String(currentUserId) !== String(artifact.userId)`)
  - AI tool `dxos_export_report` (`args: { collection, format?: 'csv'|'xlsx'|'pdf', filter?, columns?, limit?, title? }`) returning `{ ok: true, filename, format, mimeType, rowCount, columns, omittedColumns, sha256, downloadUrl, previewMarkdown }`
  - HTTP endpoint `GET /api/dxosAi:downloadExport?token=<opaque>` returning binary attachment with `Cache-Control: private, no-store` & `X-Content-Type-Options: nosniff`
  - Extended `dxos_execute_record_action` accepting `operation: 'create' | 'update' | 'submit' | 'cancel'` (`recordId` required for `submit`/`cancel`; `cancelReason` optional for `cancel`).

- [ ] **Step 1: Write the failing test suite** (`plugins/nocobase/plugin-dxos-ai/tests/ai-export-and-voucher.test.cjs`)
  - Test `storeExportArtifact` / `getExportArtifact`: valid retrieval, cross-user `403 EXPORT_TOKEN_FORBIDDEN`, expired token `404 EXPORT_TOKEN_NOT_FOUND`, LRU eviction beyond `maxEntries`, and `maxBytes` cap.
  - Test `dxos_export_report` tool execution:
    - Generates `csv`, `xlsx`, and `pdf` exports with `downloadUrl` matching `/api/dxosAi:downloadExport?token=` and `previewMarkdown`.
    - Rejects unauthorized collection (`ldx_driver` on `latticeIncidentCases` -> `403`).
    - Rejects filter-oracle on `salaryBandVnd` for non-HR role (`403`) and strips `unitCost`/`grossMargin` for `ldx_export_sales`.
    - Enforces ESS `own`-scope on `latticeCustomPayslips` (returns only caller's employee rows).
    - Allows `dxos-auditor` / `ldx_director` read-only export on authorized collections.
  - Test `dxos_execute_record_action` with `operation: 'submit'` and `'cancel'`:
    - Blocks `ldx_director` & `ldx_auditor` with `403`.
    - Enqueues HITL approval (`mode: 'ASK'`) for authorized staff and executes `submitVoucher` / `cancelVoucher` (or governed `status` transition for non-voucher custom collections) when approved in `ai-hitl-executors.js`.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `node --test plugins/nocobase/plugin-dxos-ai/tests/ai-export-and-voucher.test.cjs`
  - Expected: FAIL (`Cannot find module '../src/server/ai-export-store'` / missing `dxos_export_report`).

- [ ] **Step 3: Implement `ai-export-store.js`, `dxos_export_report`, `dxosAi:downloadExport`, and voucher `submit`/`cancel`**
  - Implement `ai-export-store.js` with `randomBytes(32).toString('base64url')`, bounded LRU map (`maxEntries = 100`, `ttlMs = 10 * 60 * 1000`, `maxBytes = 5 * 1024 * 1024`), and safe Markdown table preview helper (max 5 rows, pipe-escaped).
  - Register `dxos_export_report` across `ai-tools-core.js`, `ai-schemas.js`, `ai-configure-platform.js`, `ai-operational-tools.js`, `ai-resource.js`.
  - Enforce collection RBAC (`view` or `export` via NocoBase ACL / `dataSourcesRolesResources`), delegate to `executeGovernedExport` inside `runInRlsSavepoint`, store buffer in `ai-export-store.js`, record AI audit log, and return metadata + `downloadUrl` + `previewMarkdown`.
  - Register `downloadExport` action on `dxosAi` resource in `ai-resource.js` (GET only, validates token & optional logged-in user match, streams buffer with `Content-Type`, `Content-Disposition: attachment; filename="..."`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`).
  - Extend `dxos_execute_record_action` schema & HITL executor in `ai-operational-tools.js` and `ai-hitl-executors.js` to accept `submit` and `cancel` (using `submitVoucher`/`cancelVoucher` for `VOUCHER_COLLECTIONS` and governed status transition `'submitted'`/`'cancelled'` for `latticeCustom*` collections, always checking `enforceCallerRbacOnWrite` & org ownership).
  - Remove `nativeSwitcherBarNode` (`data-testid="dxos-portal-ai-native-switcher-bar"`, lines 1623–1654 & renders at lines 1732/1739) from `plugins/nocobase/plugin-dxos-ai/src/client/portal-agent-launcher.js` while keeping the native AI chat launcher button and fallback drawer working cleanly; update any existing unit test in `plugin-dxos-ai/tests/` that previously expected `dxos-portal-ai-native-switcher-bar`.

- [ ] **Step 4: Run `plugin-dxos-ai` full unit test suite**
  - Run: `node --test plugins/nocobase/plugin-dxos-ai/tests/*.test.cjs`
  - Expected: PASS (`0` failures).

- [ ] **Step 5: Commit Task 1**
  - `git add plugins/nocobase/plugin-dxos-ai`
  - `git commit -m "feat(dxos-ai): add governed dxos_export_report tool, download endpoint, and voucher submit/cancel actions"`

---

### Task 2: Gmail OAuth2 UTF-8 Subject, `.local` Demo Routing, Vault `defaultTo` Preservation & OAuth2 Callback UI Fix

**Files:**
- Modify: `plugins/nocobase/plugin-dxos-studio/src/server/flow/nodes/integrations.js:108-114`
- Modify: `plugins/nocobase/plugin-lattice-foundation/src/server/connector-vault.js` (around `oauthStart` / `oauthCallback` secret preservation)
- Modify: `plugins/nocobase/plugin-dxos-studio/src/client/flow/connected-apps-panel.js`
- Test: `plugins/nocobase/plugin-dxos-studio/tests/oauth2-gmail-and-panel.test.cjs`

**Interfaces:**
- Consumes: `buildPresetRequest(presetKey, rawParams, secrets, evalCtx)` in `integrations.js`; `dxosVault:oauthStart` / `dxosVault:oauthCallback` in `connector-vault.js`.
- Produces:
  - `encodeRfc2047Utf8Header(text) -> string` (returns plain ASCII when pure printable ASCII, otherwise `=?UTF-8?B?<base64>?=`, always stripping `\r\n\0`).
  - `resolveGmailRecipient(rawTo, defaultTo) -> { to, reroutedFrom }` (if `rawTo` is empty or ends with `.local` and `defaultTo` is a valid non-`.local` email, returns `{ to: defaultTo, reroutedFrom: rawTo || null }`; throws `400 PRESET_PARAM_REQUIRED` if neither yields a deliverable email).
  - `oauthStart` accepts optional `defaultTo` (valid email, non-CRLF) and merges it into encrypted connector secrets without losing it during `oauthCallback` token exchange or refresh.
  - `connected-apps-panel.js` exports `OAUTH_PENDING_STORAGE_KEY`, saves `{ organizationId, connectorKey, appType, name, redirectUri, defaultTo }` on `handleOAuthStart`, restores it when `?code=...&state=...` returns from Google, renders a `defaultTo` input for `gmail_oauth2`, and adds a 1-click **"Kết nối OAuth2"** button on existing `authType === 'oauth2'` rows in the Vault table.

- [ ] **Step 1: Write the failing test suite** (`plugins/nocobase/plugin-dxos-studio/tests/oauth2-gmail-and-panel.test.cjs`)
  - Test `buildPresetRequest('gmail.send', ...)` with Vietnamese subject `'Báo cáo Đầu ngày — Cửu Long'`: decoded MIME `raw` contains `Subject: =?UTF-8?B?...?=` which decodes cleanly back to the exact Vietnamese string.
  - Test CRLF header injection in `to`/`subject`/`from` is stripped cleanly.
  - Test `.local` recipient (`plant1.aqua@cuulong.local`) with `secrets.defaultTo = 'demo@gmail.com'` routes `To: demo@gmail.com` and appends original recipient note in body; non-`.local` recipient stays untouched.
  - Test `connector-vault` `oauthStart` + `oauthCallback` preserves `defaultTo` inside encrypted secrets alongside `accessToken`/`refreshToken`.
  - Test `connected-apps-panel.js` helper restores `connectorKey`, `organizationId`, and `appType` from saved pending OAuth2 state on callback redirect (including `cuulong-sheets-oauth2` and `cuulong-drive-oauth2`, not hardcoded `gmail-oauth2-primary`).

- [ ] **Step 2: Run test to verify it fails**
  - Run: `node --test plugins/nocobase/plugin-dxos-studio/tests/oauth2-gmail-and-panel.test.cjs`
  - Expected: FAIL (plain non-RFC2047 subject, `.local` not rerouted, missing storage helper).

- [ ] **Step 3: Implement `integrations.js`, `connector-vault.js`, and `connected-apps-panel.js` updates**
  - Add `encodeRfc2047Utf8Header` and `resolveGmailRecipient` in `integrations.js` and wire into `buildPresetRequest('gmail.send', ...)`.
  - Preserve optional `defaultTo` in `connector-vault.js` `oauthStart` and `oauthCallback` (and `ensureFreshOAuthToken` refresh merge).
  - Update `connected-apps-panel.js` to persist/restore pending OAuth2 wizard context in `sessionStorage`, expose optional `defaultTo` field on `gmail_oauth2`, and add **"Kết nối OAuth2"** button on saved OAuth2 rows to pre-fill that exact `connectorKey`/`appType`/`name`.

- [ ] **Step 4: Run `plugin-dxos-studio` and `plugin-lattice-foundation` unit test suites**
  - Run: `node --test plugins/nocobase/plugin-dxos-studio/tests/*.test.cjs` and `node --test plugins/nocobase/plugin-lattice-foundation/tests/*.test.cjs`
  - Expected: PASS (`0` failures).

- [ ] **Step 5: Commit Task 2**
  - `git add plugins/nocobase/plugin-dxos-studio plugins/nocobase/plugin-lattice-foundation`
  - `git commit -m "fix(oauth2,studio): RFC 2047 Vietnamese Gmail subjects, .local demo routing, and OAuth2 callback state restore"`

---

### Task 3: Blueprint & Provisioner — `dxos_export_report` on 15 AI Employees, 3 OAuth2 Connectors, 4 OAuth2 LatticeFlow v2 DAGs, and Legacy `n8n` DB Rule Cleanup

**Files:**
- Modify: `scripts/fixtures/cuulong-ai-workflows-blueprint.json`
- Modify: `scripts/provision-cuulong-ai-workflows.mjs`
- Modify: `scripts/tests/cuulong-part-b-ai-workflows.test.mjs`

**Interfaces:**
- Consumes: `dxos_export_report` tool key from Task 1; `gmail.send` / `google_sheets.appendRow` / `google_drive.uploadFile` presets from Task 2.
- Produces:
  - All 15 AI Employees in `cuulong-ai-workflows-blueprint.json` with `dxos_export_report: 'ALLOW'`.
  - 3 Org-level OAuth2 PKCE connectors per org (`cuulong-gmail-oauth2`, `cuulong-sheets-oauth2`, `cuulong-drive-oauth2`) provisioned non-destructively (omitting `secrets` on update so live connected OAuth2 tokens are NEVER wiped on re-run!).
  - 4 new Pure-OSI OAuth2 LatticeFlow v2 DAGs per org (13 blueprint / 26 org rules total):
    1. `cuulong-oauth-morning-briefing` (`30 7 * * 1-6`, `Asia/Ho_Chi_Minh`) — Query expiring contracts/orders -> `ai.llm` morning summary -> `gmail.send` + `google_sheets.appendRow` + `notify.send` (`in_app`).
    2. `cuulong-oauth-evening-attendance` (`15 17 * * 1-6`, `Asia/Ho_Chi_Minh`) — Query `latticeCustomAttendanceShifts` -> `logic.transform` summary -> `gmail.send` + `notify.send` (`in_app`).
    3. `cuulong-oauth-leave-confirmation` (`trigger.record` `latticeCustomLeaveRequests` `update`) — `control.if` (`approved`/`rejected`) -> `gmail.send` confirmation email + `notify.send` (`in_app`).
    4. `cuulong-oauth-export-drive-archive` (`trigger.record` `latticeCustomCustomsDocs` `update`) — `control.if` (`cleared`/`approved`) -> `google_drive.uploadFile` + `gmail.send` + `notify.send` (`in_app`).
  - `cleanupLegacyBannedAutomationRules(api)` in `provision-cuulong-ai-workflows.mjs` that finds any legacy default-org automation rule matching `BANNED_TECH_RE` and cleanly deactivates + sanitizes its title/description via `dxosStudio:saveAutomationRule` (zero banned strings remaining in live DB!).

- [ ] **Step 1: Write/extend failing tests in `scripts/tests/cuulong-part-b-ai-workflows.test.mjs`**
  - Assert all 15 AI Employees include `dxos_export_report: 'ALLOW'`.
  - Assert blueprint defines all 3 OAuth2 connectors (`cuulong-gmail-oauth2`, `cuulong-sheets-oauth2`, `cuulong-drive-oauth2`) and all 4 new OAuth2 DAGs (`cuulong-oauth-morning-briefing`, `cuulong-oauth-evening-attendance`, `cuulong-oauth-leave-confirmation`, `cuulong-oauth-export-drive-archive`).
  - Assert `provisionVaultConnectors` does NOT send `secrets` when updating an existing OAuth2 connector that already has `oauthConnected === true` or `hasSecrets === true` (preserving connected Google tokens!).
  - Assert `cleanupLegacyBannedAutomationRules` deactivates and strips banned text from matching legacy rule rows while leaving clean Cửu Long rules untouched.

- [ ] **Step 2: Run test to verify it fails**
  - Run: `node --test scripts/tests/cuulong-part-b-ai-workflows.test.mjs`
  - Expected: FAIL (missing `dxos_export_report`, missing 3 OAuth2 connectors, missing 4 OAuth2 DAGs, missing legacy cleanup).

- [ ] **Step 3: Update `cuulong-ai-workflows-blueprint.json` and `provision-cuulong-ai-workflows.mjs`**
  - Add `dxos_export_report` to `OPERATIONAL_TOOL_NAMES` in `provision-cuulong-ai-workflows.mjs` and set `dxos_export_report: 'ALLOW'` across all 15 AI employees in the fixture.
  - Add the 3 OAuth2 PKCE connectors + 4 OAuth2 LatticeFlow v2 DAGs to `cuulong-ai-workflows-blueprint.json`.
  - Ensure `provisionVaultConnectors` skips/preserves existing secrets/OAuth2 credentials when updating an already-configured OAuth2 connector.
  - Implement and wire `cleanupLegacyBannedAutomationRules(api)` into the `workflows` provisioning phase.

- [ ] **Step 4: Run Part B unit test suite**
  - Run: `node --test scripts/tests/cuulong-part-b-ai-workflows.test.mjs`
  - Expected: PASS (`0` failures).

- [ ] **Step 5: Commit Task 3**
  - `git add scripts/fixtures/cuulong-ai-workflows-blueprint.json scripts/provision-cuulong-ai-workflows.mjs scripts/tests/cuulong-part-b-ai-workflows.test.mjs`
  - `git commit -m "feat(cuulong): provision OAuth2 connectors, 4 OAuth2 LatticeFlow v2 automations, and AI export tool"`

---

### Task 4: Rebuild Plugins, Deploy Live, Verify End-to-End (AI Export CSV/XLSX/PDF, 4 OAuth2 DAGs Dry-Run, Security 18×46, Compliance & GitHub CI)

**Files:**
- Build artifacts rebuilt inside `plugins/nocobase/plugin-dxos-ai/dist`, `plugins/nocobase/plugin-dxos-studio/dist`, `plugins/nocobase/plugin-lattice-foundation/dist` (git-ignored or committed per repo convention — verify `git status`).
- Live container: `lattice-dx-nocobase-1` (`http://127.0.0.1:13000`).

- [ ] **Step 1: Rebuild the 3 updated plugins and restart `lattice-dx-nocobase-1`**
  - Run plugin build commands for `plugin-lattice-foundation`, `plugin-dxos-ai`, `plugin-dxos-studio`, restart `lattice-dx-nocobase-1`, wait for `running|healthy`.

- [ ] **Step 2: Run live `provision-cuulong-ai-workflows.mjs` twice (upgrade + idempotency check)**
  - Run: `node scripts/provision-cuulong-ai-workflows.mjs` × 2.
  - Expected: 15 AI Employees with `dxos_export_report: ALLOW`, 6 OAuth2 connectors in `dxosVault`, 26 active Cửu Long workflows, `0` DB automation rules containing `n8n`, 2nd run strictly idempotent.

- [ ] **Step 3: Live functional verification of `dxos_export_report` (CSV/XLSX/PDF) + `downloadExport` + 4 OAuth2 DAG `dryRun` executions**
  - Trigger `dxos_export_report` live via API/tool runner for `csv`, `xlsx`, `pdf`, fetch `downloadUrl`, verify non-empty valid file magic bytes (`PK` for XLSX, `%PDF` for PDF, UTF-8 CSV) + verify `ldx_driver` gets `403` on `latticeIncidentCases` & `salaryBandVnd` is redacted for non-HR.
  - Trigger `dxosStudio:testAutomationRule` (`dryRun: true`) on all 4 new OAuth2 DAGs (`cuulong-oauth-morning-briefing`, `cuulong-oauth-evening-attendance`, `cuulong-oauth-leave-confirmation`, `cuulong-oauth-export-drive-archive`) and verify all nodes succeed (`ok: true`).

- [ ] **Step 4: Run full regression, security, and compliance gates**
  - Run all Node unit tests across all 4 plugins + `scripts/tests/cuulong-*.test.mjs` -> `0` failures.
  - Run `pnpm check` (typecheck + 1,064 Vitest + build) -> PASS.
  - Run `node scripts/verify-cuulong-aquaagro-security.mjs` -> `635/635` PASS.
  - Run `node scripts/source-headers.mjs --check`, `node scripts/generate-sbom.mjs --check`, `pnpm pof:check`, and brand hygiene scan -> ALL PASS.

- [ ] **Step 5: Push, merge cleanly to `origin/main`, verify GitHub Actions CI green, and open `/admin/settings/workflow/connectors` in browser**
  - Push branch, open/merge PR to `origin/main`, wait for GitHub Actions `Check` + `CodeQL` `success`.
  - Open `http://127.0.0.1:13000/admin/settings/workflow/connectors` in the live browser so the user can immediately enter their Google Cloud OAuth2 `Client ID` / `Client Secret` + test Gmail and click **"Bắt đầu OAuth2 PKCE"**!
