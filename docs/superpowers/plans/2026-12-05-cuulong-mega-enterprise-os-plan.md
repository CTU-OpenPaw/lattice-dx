# Cửu Long AquaAgro Mega Enterprise OS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Expand the Cửu Long AquaAgro NocoBase-native Multi-Portal platform (`9` portals / `52` pages / `23` custom tables / `15` roles / `56` accounts) into a full-scale Mega Enterprise OS (`12` portals × `3` tabs × `184` interactive pages, `34` custom + `12` core = `46` PG FORCE RLS tables, `18` `ldx_*` roles, `63` `@cuulong.local` accounts, `15` DeepSeek AI employees, `9` blueprint LatticeFlow v2 DAGs [`18` org rules], `7` blueprint approval policies [`14` org policies], `3` public forms), with Option 1B same-org `belongsTo` picker security, rebuilt plugins, live provisioning, multi-role browser QA, POF/SBOM verification, and merge to `origin/main`.

**Architecture:** Option A+ NocoBase-native Multi-Portal + 4 DX-OS plugins paired with Option 1B server guard parity (`native-scope.js`, `ai-datasource-guard.js`, `governed-export.js`) plus active-portal filter UI (`native-portal-settings.js`). `plugin-dxos-studio` and `plugin-dxos-blocks/src/client/block-models.js` remain unmodified. Modular blueprint generation (`scripts/lib/cuulong-shared-pages.mjs` + `scripts/lib/cuulong-blueprint-builder.mjs` + `scripts/build-cuulong-blueprint.mjs`) generates deterministic JSON enforced by `--check` and a Zero-403-by-Construction matrix test across every `(portal, role, page)` and `dxosBlocks` collection.

**Tech Stack:** Node.js `>=24 <25` (`node --test`), pnpm `10.23.0`, NocoBase `2.2.50` (`flow-surfaces`), PostgreSQL 16 (`FORCE ROW LEVEL SECURITY`), React/Ant Design 5, Docker Compose (`infra/compose/nocobase.yml`).

**Spec:**
- Design Spec: `docs/superpowers/specs/2026-12-05-cuulong-mega-enterprise-os-design.md`
- Shared Teamwork Spec: `SPEC.md` (`C:\Users\Truong Duy\.gemini\antigravity\brain\ee632e38-ca7f-471a-8316-4df5c19f1852\scratch\teamwork\.agents\teamwork\orchestrator\SPEC.md`)

**Global Constraints:**
- Work ONLY in `C:\Users\Truong Duy\.codex\worktrees\native-multi-portal-pof` (`feat/cuulong-full-enterprise-integration`). NEVER touch `E:\pmnm2026`.
- Zero banned legacy strings (enforced by `scripts/verify-pof-readiness.mjs`) outside `docs/superpowers/*`.
- Carry Apache-2.0 CTU-OpenPaw headers on every `.mjs`/`.js`/`.cjs` file (`node scripts/source-headers.mjs --check`).
- Preserve existing tests (`native-scope.test.cjs:43` raw nested `{ department: { id: 8 } }` throwing `403 NATIVE_PROTECTED_FIELD`, `native-scope.test.cjs:74` `appends: ['user']` throwing `403 NATIVE_RELATION_EXPANSION_UNSUPPORTED`), `ldx_director`/`ldx_auditor` 100% read-only across all 46 tables, and `ldx_driver` exclusion from `latticeIncidentCases`.
- Provision AI (`provision-cuulong-ai-workflows.mjs`) BEFORE portals (`provision-cuulong-core.mjs --only=portals --rebuild-portals`).

**Review Focus:**
1. *FK Tenant Check `active: true` SQL Crash & Custom Collections Lookup:* `native-scope.js:785-792` checks only `schemas.get(collectionName)` and appends `active: true` unconditionally. Must inspect BOTH `schemas` (core `lattice*`) AND `db.getCollection(collectionName)` (custom `latticeCustom*`), appending `active: true` ONLY when target defines `active`. Pinned to **Task 1**.
2. *`salaryBandVnd` Role-Gating vs Blanket Blocking:* Blanket-adding `salaryBandVnd` to `SENSITIVE_EXPORT_FIELDS` or `SENSITIVE_DATA_QUERY_FIELD_RE` would block `ldx_hr`/`ldx_finance`/`ldx_director`/`ldx_auditor`. Extend `isFieldBlockedForRole(fieldName, { isRoot, allowCostMargin, allowSalaryBand })` + `governed-export.js` stripping so only `['ldx_hr', 'ldx_finance', 'ldx_director', 'ldx_auditor', 'ldx_admin', 'root', 'admin']` access it. Pinned to **Task 3**.
3. *`ldx_it_admin` Split Scope & `requesterId` Anti-Spoofing:* `latticeCustomItAssets` is the 9th ESS `own` table (`ldx_it_admin` gets org-wide read/write on `ItAssets`, org-wide read on `ResourceBookings` & `ServiceTickets`, NOT on `Payslips`/`InsuranceBenefits`); `ResourceBookings` & `ProjectTasks` enforce `requesterId` anti-spoofing (`ldx_it_admin` / `ldx_pmo_lead` / `ldx_admin` org-wide write). Pinned to **Tasks 1, 3, and 9**.
4. *`flow-surfaces` Validation & Select Enum Colors:* `dxosBuilder:createDomain` (`plugin-dxos-studio` stays unmodified) strips `color` on select enums, so `provisionSchema` applies enum colors via `collections/{col}/fields:update`. `kanban` allows `fields.length <= 2`, zero `fieldsLayout`/`recordActions` on `kanban`/`calendar`, `attachDxosBlocksToPage` targets first tab when `enableTabs: true`, and `TITLE_FIELD_BY_COLLECTION` sets `fieldNames.label` per collection (`assetName`, `quoteTitle`, `contractTitle`, `licenseName`, `positionTitle`, `budgetTitle`, `projectName`, `taskTitle`, `leadName`, `title`). Pinned to **Tasks 5 and 6**.
5. *Strict `ldx_director`/`ldx_auditor` Read-Only & Zero-403 Matrix Across DX-OS Blocks:* Zero-403 matrix checks every `(portal, role, page)` for `view` ACL on BOTH `tableBlock.collection` AND all `dxosBlocks` collections, while keeping `ldx_director` & `ldx_auditor` strictly read-only across all 46 tables. Pinned to **Tasks 5 and 9**.

---

### Task 0: M0 Baseline Checkpoint Commit

**Files:**
- Commit: existing 30 modified + 2 untracked files + this plan on `feat/cuulong-full-enterprise-integration`

**Interfaces:**
- `Consumes:` current passing baseline (`22` `native-scope`, `6` `cuulong-r3-security-fixes`, `8` `governed-export`, `34` `cuulong-part-*`)
- `Produces:` clean initial checkpoint commit(s) before parallel M1–M4 tasks

- [ ] **Step 1: Verify baseline unit tests & source headers pass**
  Run:
  ```powershell
  Set-Location 'C:\Users\Truong Duy\.codex\worktrees\native-multi-portal-pof'
  node --test plugins/nocobase/plugin-lattice-foundation/tests/native-scope.test.cjs plugins/nocobase/plugin-dxos-ai/tests/cuulong-r3-security-fixes.test.cjs plugins/nocobase/plugin-dxos-blocks/tests/governed-export.test.cjs
  node --test scripts/tests/cuulong-part-a-blueprint-provision.test.mjs scripts/tests/cuulong-part-a-seed.test.mjs scripts/tests/cuulong-part-b-ai-workflows.test.mjs
  node scripts/source-headers.mjs --check
  ```
  Expected: `70/70` tests pass, headers pass, exit code `0`.

- [ ] **Step 2: Commit preserved security fixes, spec, and plan cleanly**
  Run:
  ```powershell
  git add -A
  git commit -m "chore(cuulong): preserve grade-a security fixes, mega os spec, and plan"
  ```
  Expected: clean `git status`.

---

### Task 1: M1A — `native-scope.js` Option 1B Relation Parity & `ItAssets`/`Bookings`/`Tasks` Guards

**Files:**
- Modify: `plugins/nocobase/plugin-lattice-foundation/src/server/native-scope.js`
- Test: `plugins/nocobase/plugin-lattice-foundation/tests/native-scope.test.cjs`

**Interfaces:**
- `Consumes:` `ESS_OWN_SCOPED_COLLECTIONS`, `ESS_PRIVILEGED_ROLES`, `scopeNativeValues`, `collectionHasSelfActorField`, `createNativeScopeMiddleware`
- `Produces:`
  - `ESS_OWN_SCOPED_COLLECTIONS` including `'latticeCustomItAssets'` (`9` total: org-wide read `ldx_it_admin`, `ldx_hr`, `ldx_finance`, `ldx_director`, `ldx_auditor`, `ldx_admin`, `admin`, `root`; org-wide write `ldx_it_admin`, `ldx_admin`, `admin`, `root`)
  - `SELF_ACTOR_WRITE_SCOPED_COLLECTIONS`: `latticeCustomResourceBookings` (org-wide write `ldx_it_admin`, `ldx_admin`) and `latticeCustomProjectTasks` (org-wide write `ldx_pmo_lead`, `ldx_admin`) enforcing `requesterId` anti-spoofing
  - `normalizeSingleHopBelongsToValues(values, fieldDefs)` inside `createNativeScopeMiddleware` BEFORE `scopeNativeValues`
  - Single-hop same-org `belongsTo` `appends[]` allowance (preserving `403 NATIVE_RELATION_EXPANSION_UNSUPPORTED` on multi-hop/non-`belongsTo`/unauthorized targets)
  - Target-schema-aware FK check across BOTH `schemas` AND `db.getCollection`, appending `active: true` ONLY when target defines `active`

- [ ] **Step 1: Write failing unit tests in `plugins/nocobase/plugin-lattice-foundation/tests/native-scope.test.cjs`**
  Add tests verifying:
  1. Direct `scopeNativeValues({ department: { id: 8 } }, actor)` still throws `403 NATIVE_PROTECTED_FIELD`.
  2. Through `createNativeScopeMiddleware`: `create`/`update` on `latticeCustomProjectTasks` with `{ project: { id: 12 }, taskTitle: 'T1' }` normalizes to `projectId: 12` via `db.getCollection('latticeCustomProjectTasks')`, verifies `latticeCustomProjects` FK without filtering `active: true` (no `active` field), and `{ project: null }` clears `projectId: null`.
  3. Cross-org FK `{ project: { id: 999 } }` or arbitrary nested `{ project: { id: 12, projectName: 'Hack' } }` rejects `403` (`NATIVE_REFERENCE_UNAVAILABLE` / `NATIVE_PROTECTED_FIELD`).
  4. `list`/`get` with single-hop `belongsTo` `appends: ['project']` or `['department']` succeeds when ACL allows `view`, while `appends: ['user']`, `appends: ['project.department']`, or `hasMany` throws `403 NATIVE_RELATION_EXPANSION_UNSUPPORTED`.
  5. `latticeCustomItAssets` blocks `ldx_driver` from reading/writing another employee's IT asset (`requesterId` check), allows `ldx_it_admin` org-wide read/write, and keeps `ldx_it_admin` strictly own-only on `latticeCustomPayslips`.
  6. `latticeCustomResourceBookings` & `latticeCustomProjectTasks` reject spoofed `requesterId` from regular roles, while allowing `ldx_it_admin` on bookings and `ldx_pmo_lead` on project tasks.

- [ ] **Step 2: Run test to verify failure**
  Run: `node --test plugins/nocobase/plugin-lattice-foundation/tests/native-scope.test.cjs`
  Expected: FAIL on new Option 1B / `ItAssets` / `ResourceBookings` / `ProjectTasks` assertions.

- [ ] **Step 3: Implement minimal changes in `native-scope.js`**
  - Add `'latticeCustomItAssets'` to `ESS_OWN_SCOPED_COLLECTIONS`.
  - Add role helpers:
    - `ESS_IT_ASSETS_READ_ROLES = new Set(['ldx_it_admin', 'ldx_hr', 'ldx_finance', 'ldx_director', 'ldx_auditor', 'ldx_admin', 'admin', 'root'])`
    - `ESS_IT_ASSETS_WRITE_ROLES = new Set(['ldx_it_admin', 'ldx_admin', 'admin', 'root'])`
    - `SELF_ACTOR_ADMIN_OVERRIDES = { latticeCustomResourceBookings: new Set(['ldx_it_admin', 'ldx_admin', 'admin', 'root']), latticeCustomProjectTasks: new Set(['ldx_pmo_lead', 'ldx_admin', 'admin', 'root']) }`
  - Build `getEffectiveFieldDefs(db, schemas, collectionName)` merging `schemas.get(collectionName)?.fields` AND `db.getCollection?.(collectionName)?.fields` (handling Map/Array/plain field shapes in NocoBase).
  - Implement `normalizeSingleHopBelongsToValues(values, fieldDefs)` inside `createNativeScopeMiddleware` before `scopeNativeValues`: only unwrap `{ id }` (`keys.length === 1 && keys[0] === 'id'` and scalar non-object `id`) or `null` into `[foreignKey]` and call `ensureWhitelistFields(ctx, [foreignKey])`.
  - Update FK tenant ownership check (`lines 785-792`): iterate `belongsTo` fields from `getEffectiveFieldDefs(db, schemas, collectionName)`; check `targetFieldDefs` (from `schemas` OR `db.getCollection`) for an `active` field, and pass `active: true` ONLY when present!
  - Allow single-hop `belongsTo` entries in `params.appends` (`!token.includes('.')`) when `belongsTo` exists in `getEffectiveFieldDefs` AND target is tenant-scoped (`organizationId`), not in `SENSITIVE_CHART_COLLECTIONS`/`users`/`roles`, and caller role is allowed by NocoBase ACL. Keep `appends: ['user']`, dot-paths, and non-`belongsTo` throwing `403 NATIVE_RELATION_EXPANSION_UNSUPPORTED`.

- [ ] **Step 4: Run test to verify pass**
  Run: `node --test plugins/nocobase/plugin-lattice-foundation/tests/native-scope.test.cjs`
  Expected: ALL pass, exit code `0`.

- [ ] **Step 5: Commit**
  ```powershell
  git add plugins/nocobase/plugin-lattice-foundation/src/server/native-scope.js plugins/nocobase/plugin-lattice-foundation/tests/native-scope.test.cjs
  git commit -m "feat(foundation): Option 1B single-hop belongsTo reads/writes and new collection guards"
  ```

---

### Task 2: M1A — `native-portal-settings.js` Active-Portal Segmented Filter

**Files:**
- Modify: `plugins/nocobase/plugin-lattice-foundation/src/client/native-portal-settings.js`

**Interfaces:**
- `Consumes:` `createMultiPortalSettingsPage`, `portals` state array (`enabled` boolean)
- `Produces:` ~20-line segmented filter (`Đang hoạt động` default / `Tất cả`) in `native-portal-settings.js`

- [ ] **Step 1: Add segmented filter (`Đang hoạt động` default / `Tất cả`) in `native-portal-settings.js`**
  - Add `const [statusFilter, setStatusFilter] = React.useState('active');` near `portals` (`line 34`).
  - Filter `const visiblePortals = React.useMemo(() => statusFilter === 'all' ? portals : portals.filter((p) => p?.enabled !== false), [portals, statusFilter]);`.
  - Add `<Segmented size="small" value={statusFilter} onChange={setStatusFilter} options={[{ label: 'Đang hoạt động', value: 'active' }, { label: 'Tất cả', value: 'all' }]} />` in header `Space` (`lines 158-160`), and render `visiblePortals.map(...)` (`line 163`).

- [ ] **Step 2: Build plugin to verify client bundle**
  Run: `node plugins/nocobase/plugin-lattice-foundation/scripts/build.mjs`
  Expected: exit code `0`.

- [ ] **Step 3: Commit**
  ```powershell
  git add plugins/nocobase/plugin-lattice-foundation/src/client/native-portal-settings.js
  git commit -m "feat(foundation): add active/all portal segmented filter in Multi-Portal Settings"
  ```

---

### Task 3: M1B — `ai-datasource-guard.js` & `governed-export.js` Guard Parity

**Files:**
- Modify: `plugins/nocobase/plugin-dxos-ai/src/server/ai-datasource-guard.js`
- Create: `plugins/nocobase/plugin-dxos-ai/tests/ai-datasource-guard.test.cjs`
- Modify: `plugins/nocobase/plugin-dxos-blocks/src/server/governed-export.js`
- Modify: `plugins/nocobase/plugin-dxos-blocks/tests/governed-export.test.cjs`

**Interfaces:**
- `Consumes:` `ESS_OWN_COLLECTIONS`, `isFieldBlockedForRole(fieldName, { isRoot, allowCostMargin })`, `filterReferencesBlockedField`, `wrapInnerQuery` (`ai-datasource-guard.js`); `ESS_OWN_SCOPED_COLLECTIONS`, `resolveCollectionOwnScope`, `resolveAllowedExportColumns` (`governed-export.js`)
- `Produces:`
  - `SALARY_BAND_AUTHORIZED_ROLES = new Set(['root', 'admin', 'ldx_admin', 'ldx_hr', 'ldx_finance', 'ldx_director', 'ldx_auditor'])`
  - Extended `isFieldBlockedForRole(fieldName, { isRoot = false, allowCostMargin = false, allowSalaryBand = false } = {})` preserving existing parameters
  - `latticeCustomItAssets` added to ESS own-scope collections (`9` total) with `ldx_it_admin` org-wide read on `latticeCustomItAssets`, `latticeCustomResourceBookings`, and `latticeServiceTickets` ONLY (NOT `Payslips`/`InsuranceBenefits`)
  - Unit tests in `ai-datasource-guard.test.cjs` and `governed-export.test.cjs`

- [ ] **Step 1: Write failing unit tests in `ai-datasource-guard.test.cjs` (with LatticeDX Apache-2.0 header) & `governed-export.test.cjs`**
  Verify:
  1. `isFieldBlockedForRole('salaryBandVnd', { allowSalaryBand: false }) === true` and `{ allowSalaryBand: true } === false`; `wrapInnerQuery` and `resolveAllowedExportColumns` block/strip `salaryBandVnd` for `ldx_it_admin`, `ldx_pmo_lead`, `ldx_plant_ops`, and ALLOW for `ldx_hr`, `ldx_finance`, `ldx_director`, `ldx_auditor`, `ldx_admin`.
  2. `latticeCustomItAssets` enforces ESS `own` scope for `ldx_driver` / `ldx_sourcing`; `ldx_it_admin` gets org-wide read/export on `latticeCustomItAssets`, `latticeCustomResourceBookings`, and `latticeServiceTickets`, while staying `own`-scoped on `latticeCustomPayslips` and `latticeCustomInsuranceBenefits`.

- [ ] **Step 2: Run tests to verify failure**
  Run:
  ```powershell
  node --test plugins/nocobase/plugin-dxos-ai/tests/ai-datasource-guard.test.cjs plugins/nocobase/plugin-dxos-ai/tests/cuulong-r3-security-fixes.test.cjs
  node --test plugins/nocobase/plugin-dxos-blocks/tests/governed-export.test.cjs
  ```
  Expected: FAIL on new assertions.

- [ ] **Step 3: Implement minimal parity updates in `ai-datasource-guard.js` & `governed-export.js`**
  - Add `'latticeCustomItAssets'` to `ESS_OWN_COLLECTIONS` (`ai-datasource-guard.js`) and `ESS_OWN_SCOPED_COLLECTIONS` (`governed-export.js`).
  - Add `SALARY_BAND_AUTHORIZED_ROLES` and `SALARY_BAND_FIELD_RE = /^salaryBandVnd$/i` (NOT inside blanket `SENSITIVE_DATA_QUERY_FIELD_RE` or `SENSITIVE_EXPORT_FIELDS`!).
  - Preserve `isFieldBlockedForRole(fieldName, { isRoot = false, allowCostMargin = false, allowSalaryBand = false } = {})` default signature (`allowSalaryBand = false` blocks `SALARY_BAND_FIELD_RE`, `true` allows).
  - Handle `ldx_it_admin` org-wide read on `latticeCustomItAssets`, `latticeCustomResourceBookings`, and `latticeServiceTickets` while preserving `own`-only on `Payslips`/`InsuranceBenefits`/`LeaveRequests`/etc.

- [ ] **Step 4: Run tests & build both plugins**
  Run:
  ```powershell
  node --test plugins/nocobase/plugin-dxos-ai/tests/ai-datasource-guard.test.cjs plugins/nocobase/plugin-dxos-ai/tests/cuulong-r3-security-fixes.test.cjs
  node --test plugins/nocobase/plugin-dxos-blocks/tests/governed-export.test.cjs
  node plugins/nocobase/plugin-dxos-ai/build.mjs
  node plugins/nocobase/plugin-dxos-blocks/build.mjs
  ```
  Expected: ALL pass, exit code `0`.

- [ ] **Step 5: Commit**
  ```powershell
  git add plugins/nocobase/plugin-dxos-ai/src/server/ai-datasource-guard.js plugins/nocobase/plugin-dxos-ai/tests/ai-datasource-guard.test.cjs plugins/nocobase/plugin-dxos-blocks/src/server/governed-export.js plugins/nocobase/plugin-dxos-blocks/tests/governed-export.test.cjs
  git commit -m "feat(security): add ItAssets ESS scope and role-gated salaryBandVnd parity"
  ```

---

### Task 4: M1 Deploy — Rebuild Plugins, Restart Container, Verify Health

**Files:** none

**Interfaces:**
- `Consumes:` built `plugin-lattice-foundation`, `plugin-dxos-ai`, `plugin-dxos-blocks`
- `Produces:` healthy `lattice-dx-nocobase-1` running updated Option 1B plugins

- [ ] **Step 1: Rebuild plugins and restart `nocobase` service**
  Run:
  ```powershell
  node plugins/nocobase/plugin-lattice-foundation/scripts/build.mjs
  node plugins/nocobase/plugin-dxos-ai/build.mjs
  node plugins/nocobase/plugin-dxos-blocks/build.mjs
  docker compose -f infra/compose/nocobase.yml restart nocobase
  ```

- [ ] **Step 2: Poll `/api/app:getLang` until HTTP 200**
  Run:
  ```powershell
  for ($i=0; $i -lt 30; $i++) { try { curl.exe -fsS http://127.0.0.1:13000/api/app:getLang; break } catch { Start-Sleep -Seconds 2 } }
  ```
  Expected: HTTP 200 JSON.

---

### Task 5: M2 — Modular Blueprint Builder (`11` Exact Collections, `18` Exact Roles, `12` Portals × `3` Tabs × `184` Pages)

**Files:**
- Create: `scripts/lib/cuulong-shared-pages.mjs`
- Create: `scripts/lib/cuulong-blueprint-builder.mjs`
- Create: `scripts/build-cuulong-blueprint.mjs`
- Modify: `scripts/fixtures/cuulong-schema-portals-blueprint.json`
- Test: `scripts/tests/cuulong-part-a-blueprint-provision.test.mjs`

**Interfaces:**
- `Consumes:` existing 23 custom collections, 15 roles, 7 `legacyDemoPortalSlugs`
- `Produces:`
  - Exact 11 new collections (`Announcements`, `ResourceBookings`, `ItAssets` [`isEss: true`], `CrmLeads`, `SalesQuotes`, `CorporateContracts`, `ComplianceLicenses`, `RecruitmentOpenings`, `DepartmentBudgets`, `Projects`, `ProjectTasks`) = `34` custom (`9` ESS)
  - Exact 3 new roles (`ldx_it_admin`, `ldx_legal_counsel`, `ldx_pmo_lead`) = `18` roles; `ldx_director`/`ldx_auditor` strictly read-only (`view` + authorized `export` ONLY, NEVER `create`/`update`/`destroy`); `ldx_driver` excluded from `latticeIncidentCases`; all 18 roles have `view` on `latticeDepartments` & non-sensitive `latticeEmployees`
  - Exact 12 portals × 3 tabs × 184 pages (`my-hr:18, sourcing:16, production:16, qa-haccp:15, coldchain:15, export-sales:16, hr-hse:16, finance:16, admin-it:14, legal-compliance:14, projects-okr:13, executive:15`) with ZERO `dxosBlocks: []`, `kanban` `fields.length <= 2`, no `fieldsLayout`/`recordActions` on `kanban`/`calendar`, valid `actions`/`recordActions`/`fieldGroups`
  - CLI `node scripts/build-cuulong-blueprint.mjs [--write | --check]` + **Zero-403-by-Construction** matrix check covering BOTH `page.tableBlock.collection` AND all `dxosBlocks` collections!

- [ ] **Step 1: Write failing tests in `scripts/tests/cuulong-part-a-blueprint-provision.test.mjs`**
  Assert exact counts (`34` collections, `9` ESS, `18` roles, `12` portals, `36` tabs, `184` pages matching `[18,16,16,15,15,16,16,16,14,14,13,15]`), `dxosBlocks.length > 0` on all 184 pages, `kanban.fields.length <= 2`, no `fieldsLayout`/`recordActions` on `kanban`/`calendar`, `ldx_director`/`ldx_auditor` 0 write grants, `ldx_driver` excluded from `latticeIncidentCases`, Zero-403-by-Construction for EVERY `(portal, role in portal.roles, page)` across BOTH `tableBlock.collection` AND every collection referenced in `dxosBlocks`, and `node scripts/build-cuulong-blueprint.mjs --check` exits `0`.

- [ ] **Step 2: Run test to verify failure**
  Run: `node --test scripts/tests/cuulong-part-a-blueprint-provision.test.mjs`
  Expected: FAIL (`9 !== 12`, `52 !== 184`).

- [ ] **Step 3: Create `cuulong-shared-pages.mjs`, `cuulong-blueprint-builder.mjs`, `build-cuulong-blueprint.mjs` & generate JSON**
  - Add CTU-OpenPaw Apache-2.0 headers on all 3 new `.mjs` files.
  - Define exact 11 collections (`SPEC.md` §2.1), exact 18 roles + grants (`SPEC.md` §2.2), and 12 portals × 3 tabs × 184 pages (`SPEC.md` §3.1 + Design Spec §7–8).
  - Parse `dxosBlocks[*].config.metricsJson`, `.collection`, etc. in `--check` so Zero-403 verifies ALL collections displayed on every page!
  - Run `node scripts/build-cuulong-blueprint.mjs --write`.

- [ ] **Step 4: Run `--check` and unit tests**
  Run:
  ```powershell
  node scripts/build-cuulong-blueprint.mjs --check
  node --test scripts/tests/cuulong-part-a-blueprint-provision.test.mjs
  ```
  Expected: ALL pass, exit code `0`.

- [ ] **Step 5: Commit**
  ```powershell
  git add scripts/lib/cuulong-shared-pages.mjs scripts/lib/cuulong-blueprint-builder.mjs scripts/build-cuulong-blueprint.mjs scripts/fixtures/cuulong-schema-portals-blueprint.json scripts/tests/cuulong-part-a-blueprint-provision.test.mjs
  git commit -m "feat(blueprint): modular generator for 12 portals, 184 pages, 34 tables, 18 roles"
  ```

---

### Task 6: M2 — Upgrade `scripts/provision-cuulong-core.mjs`

**Files:**
- Modify: `scripts/provision-cuulong-core.mjs`
- Test: `scripts/tests/cuulong-part-a-blueprint-provision.test.mjs`

**Interfaces:**
- `Consumes:` `cuulong-schema-portals-blueprint.json` (`SPEC.md` §2–3)
- `Produces:`
  - `parseProvisionArgs` supporting `--rebuild-portals`
  - `provisionSchema`: runs `dxosBuilder:createDomain` -> `collections/{col}/fields:update` (persists colored select `enum` options since `domain-schema-rls.js` strips `color` and `plugin-dxos-studio` is untouched) -> `collections/{col}/fields:create` (`belongsTo` with `TITLE_FIELD_BY_COLLECTION` `fieldNames.label`)
  - `provisionPortals`: `--rebuild-portals` removes old routes/flowModels under the 12 Cửu Long `layoutUid`s (preserving `admin-layout-model`, `mobile-layout-model`, and business rows), disables all 7 `legacyDemoPortalSlugs` (`partner-claims` included), preflights `aiEmployees`, sets `enableTabs: true` & attaches `dxosBlocks` to the **first tab** (`tabs[0]`), and stays idempotent (`0 created, 0 updated` on 2nd run)

- [ ] **Step 1: Add failing unit tests for `buildNocoBaseFieldPayload`, `parseProvisionArgs('--rebuild-portals')`, enum color update payload, and `attachDxosBlocksToPage` first-tab selection**

- [ ] **Step 2: Run test to verify failure**
  Run: `node --test scripts/tests/cuulong-part-a-blueprint-provision.test.mjs`
  Expected: FAIL on `TITLE_FIELD_BY_COLLECTION` & `--rebuild-portals`.

- [ ] **Step 3: Implement updates in `scripts/provision-cuulong-core.mjs`**
  Update `validateBlueprint`, `TITLE_FIELD_BY_COLLECTION` + `buildNocoBaseFieldPayload`, `provisionSchema` select-color update pass, `provisionPortals` (`--rebuild-portals`, multi-tab `flowSurfaces:applyBlueprint`, `tabs[0]` `attachDxosBlocksToPage`, `aiEmployees` preflight, disabling 7 legacy demo portals).

- [ ] **Step 4: Run test to verify pass**
  Run: `node --test scripts/tests/cuulong-part-a-blueprint-provision.test.mjs`
  Expected: ALL pass, exit code `0`.

- [ ] **Step 5: Commit**
  ```powershell
  git add scripts/provision-cuulong-core.mjs scripts/tests/cuulong-part-a-blueprint-provision.test.mjs
  git commit -m "feat(provision): add --rebuild-portals, enum colors, target titleFields & multi-tab"
  ```

---

### Task 7: M3 — Part B++ (`3` AI Employees, `3` DAGs, `3` Approval Policies, `1` Public Form)

**Files:**
- Modify: `scripts/fixtures/cuulong-ai-workflows-blueprint.json`
- Modify: `scripts/provision-cuulong-ai-workflows.mjs`
- Test: `scripts/tests/cuulong-part-b-ai-workflows.test.mjs`

**Interfaces:**
- `Consumes:` existing 12 AI profiles, 3 DMN tables, 6 blueprint DAGs (`12` org DB rules), 4 blueprint policies (`8` org DB policies), 2 public forms
- `Produces:`
  - `15` `aiProfiles`: +`dxos-admin-it`, `dxos-legal-counsel`, `dxos-pmo-okr` (`quick-deepseek:deepseek-flash`) + add `ldx_it_admin`, `ldx_legal_counsel`, `ldx_pmo_lead` to `dxos-hr-ess.allowedRoles`
  - `9` blueprint `automations` (`18` org DB rules across `cuulong-aqua` & `cuulong-agro`): +`cuulong-it-asset-ticket-triage`, `cuulong-contract-license-expiry-radar`, `cuulong-budget-capex-approval`
  - `7` blueprint `approvalPolicies` (`14` org DB policies across `cuulong-aqua` & `cuulong-agro`): +`cuulong-budget-approval` (`latticeCustomDepartmentBudgets`), `cuulong-contract-signoff` (`latticeCustomCorporateContracts`), `cuulong-sales-quote-approval` (`latticeCustomSalesQuotes`)
  - `3` `publicForms`: +`ung-tuyen-cuulong` (`latticeCustomRecruitmentOpenings` in `cuulong-aqua`, excluding `salaryBandVnd`, with `'salaryBandVnd'` added to `PUBLIC_FORM_BLOCKED_FIELDS`)

- [ ] **Step 1: Update `scripts/tests/cuulong-part-b-ai-workflows.test.mjs` with failing Part B++ assertions**
  Assert `15` `aiProfiles` (with 3 new roles in `dxos-hr-ess.allowedRoles`), `9` `automations`, `7` `approvalPolicies`, `3` `publicForms` (`ung-tuyen-cuulong` excluding `salaryBandVnd`), valid DAG validation.

- [ ] **Step 2: Run test to verify failure**
  Run: `node --test scripts/tests/cuulong-part-b-ai-workflows.test.mjs`
  Expected: FAIL.

- [ ] **Step 3: Update `cuulong-ai-workflows-blueprint.json` & `provision-cuulong-ai-workflows.mjs`**
  Add exact Part B++ entries and add `'salaryBandVnd'` to `PUBLIC_FORM_BLOCKED_FIELDS` (`line 161` area).

- [ ] **Step 4: Run test to verify pass**
  Run: `node --test scripts/tests/cuulong-part-b-ai-workflows.test.mjs`
  Expected: ALL pass, exit code `0`.

- [ ] **Step 5: Commit**
  ```powershell
  git add scripts/fixtures/cuulong-ai-workflows-blueprint.json scripts/provision-cuulong-ai-workflows.mjs scripts/tests/cuulong-part-b-ai-workflows.test.mjs
  git commit -m "feat(ai-workflows): add 3 AI employees, 3 DAGs, 3 approvals & recruitment form"
  ```

---

### Task 8: M4 — Enterprise Seed (`63` Accounts across `cuulong-aqua` & `cuulong-agro` + `11` New Collections)

**Files:**
- Modify: `scripts/seed-cuulong-aquaagro-enterprise.mjs`
- Test: `scripts/tests/cuulong-part-a-seed.test.mjs`

**Interfaces:**
- `Consumes:` `TENANTS` (`cuulong-aqua`, `cuulong-agro`), `ROLE_PORTAL_MAP`, `cuulong-schema-portals-blueprint.json`
- `Produces:`
  - `ALL_15_ROLES` (kept exported!) + `ALL_18_ROLES`
  - Synced `ROLE_PORTAL_MAP` across all 12 portals
  - `SCALE_CONFIG.full.staff = { 'cuulong-aqua': 36, 'cuulong-agro': 27 }` (`63` accounts including `it.aqua`, `office.aqua`, `it.agro`, `legal.aqua`, `legal.agro`, `pmo.aqua`, `pmo.agro` at `@cuulong.local` / `CuuLong@2026!`)
  - Deterministic idempotent seed data (~500+ records) across all 11 new collections in both `cuulong-aqua` & `cuulong-agro` (~6,500+ total records), preserving 3 Golden Traceable Threads & RLS Canary

- [ ] **Step 1: Add failing tests in `scripts/tests/cuulong-part-a-seed.test.mjs`**
  Assert `ALL_15_ROLES.length === 15`, `ALL_18_ROLES.length === 18`, `ROLE_PORTAL_MAP` exact alignment with `cuulong-schema-portals-blueprint.json`, `63` accounts (`36` `cuulong-aqua` + `27` `cuulong-agro`) matching exact 7 emails, and seed coverage of all 11 new tables.

- [ ] **Step 2: Run test to verify failure**
  Run: `node --test scripts/tests/cuulong-part-a-seed.test.mjs`
  Expected: FAIL (`56 !== 63`).

- [ ] **Step 3: Implement seed expansion in `scripts/seed-cuulong-aquaagro-enterprise.mjs`**

- [ ] **Step 4: Run test to verify pass**
  Run: `node --test scripts/tests/cuulong-part-a-seed.test.mjs`
  Expected: ALL pass, exit code `0`.

- [ ] **Step 5: Commit**
  ```powershell
  git add scripts/seed-cuulong-aquaagro-enterprise.mjs scripts/tests/cuulong-part-a-seed.test.mjs
  git commit -m "feat(seed): expand to 63 @cuulong.local accounts and all 34 custom collections"
  ```

---

### Task 9: M4 — Extend `scripts/verify-cuulong-aquaagro-security.mjs` (`18 × 34` + Option 1B)

**Files:**
- Modify: `scripts/verify-cuulong-aquaagro-security.mjs`

**Interfaces:**
- `Consumes:` live NocoBase API (`http://127.0.0.1:13000`), `63` accounts, `34` custom collections + `12` core (`46` tables), `18` roles, `12` portals
- `Produces:` comprehensive `18 × 46` RBAC + PG RLS + Option 1B + DeepSeek live security verifier

- [ ] **Step 1: Expand `verify-cuulong-aquaagro-security.mjs` to `ALL_CUSTOM_34_COLLECTIONS` and `18` roles**
  Verify:
  - `ldx_director` & `ldx_auditor` strictly 100% read-only across ALL 46 tables (`create`/`update`/`destroy` rejected `403`).
  - `ldx_driver` still excluded from `latticeIncidentCases`.
  - ESS `own` isolation on `Payslips`, `InsuranceBenefits`, and `ItAssets`; `ldx_it_admin` org-wide on `ItAssets`/`ResourceBookings`/`ServiceTickets` and own-only on `Payslips`/`InsuranceBenefits`.
  - `salaryBandVnd` redacted in REST/AI/Export outside `['ldx_hr', 'ldx_finance', 'ldx_director', 'ldx_auditor', 'ldx_admin']`.
  - Option 1B single-hop `belongsTo` `{ id }` / `null` & `appends[]` succeed same-org and return `403` cross-org or on multi-hop/protected nested fields.
  - All 7 legacy portals disabled, all 12 active portals accessible per `ROLE_PORTAL_MAP`, live DeepSeek checks pass across roles.

- [ ] **Step 2: Syntax check & commit**
  Run: `node --check scripts/verify-cuulong-aquaagro-security.mjs`
  ```powershell
  git add scripts/verify-cuulong-aquaagro-security.mjs
  git commit -m "test(security): expand live verifier to 18 roles, 34 custom collections & Option 1B"
  ```

---

### Task 10: M5 — Live Provisioning (`AI -> Portals`), Idempotency Re-run, Seed & Security Sweep

**Files:** none

- [ ] **Step 1: Provision Schema, RBAC, AI/Workflows (BEFORE Portals!), Portals (`--rebuild-portals`), and Enterprise Seed**
  Run:
  ```powershell
  node scripts/provision-cuulong-core.mjs --only=schema,rbac
  node scripts/provision-cuulong-ai-workflows.mjs
  node scripts/provision-cuulong-core.mjs --only=portals --rebuild-portals
  node scripts/seed-cuulong-aquaagro-enterprise.mjs
  ```

- [ ] **Step 2: Verify Idempotency (2nd consecutive runs)**
  Run:
  ```powershell
  node scripts/provision-cuulong-core.mjs --only=schema,rbac
  node scripts/provision-cuulong-core.mjs --only=portals
  node scripts/provision-cuulong-ai-workflows.mjs
  node scripts/seed-cuulong-aquaagro-enterprise.mjs
  ```
  Expected: `provision-cuulong-core.mjs` reports `0 created, 0 updated`; Part B & Seed idempotent (`15` AI, `18` org DAGs, `14` org policies, `3` public forms, `12` portals, `184` pages, `63` accounts, `~6,500+` records, 3 Golden Threads intact).

- [ ] **Step 3: Execute live `verify-cuulong-aquaagro-security.mjs`**
  Run: `node scripts/verify-cuulong-aquaagro-security.mjs`
  Expected: ALL scenarios PASS, exit code `0`.

---

### Task 11: M5 — Multi-Role Interactive Browser QA, POF/SBOM Compliance, Merge to `origin/main` & CI

**Files:**
- Modify (if needed): `docs/sbom-cyclonedx.json`

- [ ] **Step 1: Live Multi-Role Browser QA across `/admin/settings/multi-portal` and active portals**
  Test across roles (`ldx_plant_ops`, `ldx_driver`, `ldx_export_sales`, `ldx_it_admin`, `ldx_legal_counsel`, `ldx_pmo_lead`, `ldx_director`, `ldx_admin`) on `/p/my-hr`, `/p/export-sales`, `/p/admin-it`, `/p/legal-compliance`, `/p/projects-okr`, `/p/coldchain`, `/p/executive`:
  - Dense 6–10 item Tab 1 left sidebars, working `+ Thêm mới` with `belongsTo` picker, `Xem chi tiết` drawer, `Calendar`, `Kanban`, DX-OS blocks, cross-portal live data sync, 0 HTTP `>=400`, 0 console errors, fresh screenshots saved in artifact dir.

- [ ] **Step 2: Run full test, header, SBOM & POF gates**
  Run:
  ```powershell
  node scripts/build-cuulong-blueprint.mjs --check
  pnpm check
  node scripts/source-headers.mjs --check
  node scripts/generate-sbom.mjs --out=docs/sbom-cyclonedx.json
  node scripts/generate-sbom.mjs --check
  pnpm pof:check
  ```
  Expected: ALL pass, exit code `0`.

- [ ] **Step 3: Commit SBOM, push, update/close PR #86, merge to `origin/main` & verify CI green**
  Verify `git status` clean, push commits, merge cleanly into `origin/main` (`finishing-a-development-branch`), and verify GitHub Actions CI checks green.

---

### Self-Review Checklist
- Exact 11 collections, 18 roles (`ldx_it_admin`, `ldx_legal_counsel`, `ldx_pmo_lead`), 63 accounts (`CuuLong@2026!`, `cuulong-aqua` & `cuulong-agro`), 12 portals × 3 tabs × 184 pages matching Design Spec §7, Part B++ (`15` AI, `9` blueprint / `18` DB DAGs, `7` blueprint / `14` DB approvals, `3` public forms) all verified against repo code & `ORIGINAL_REQUEST.md`.
- Zero unrequested scope (`plugin-dxos-studio` & `block-models.js` untouched), zero banned legacy strings.
