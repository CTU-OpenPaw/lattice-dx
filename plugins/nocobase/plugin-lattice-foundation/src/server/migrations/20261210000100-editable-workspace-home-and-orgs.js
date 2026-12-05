/**
 * @file LatticeDX — Open Digital Enterprise Platform
 * @author CTU-OpenPaw
 * @copyright (C) 2026 CTU-OpenPaw
 * @license Apache-2.0
 * @see https://github.com/CTU-OpenPaw/lattice-dx
 * SPDX-License-Identifier: Apache-2.0
 */
'use strict';

let MigrationBase;
try {
  ({ Migration: MigrationBase } = require('@nocobase/server'));
} catch {
  MigrationBase = class {};
}

const DEFAULT_ORG_SEED = Object.freeze({
  organizationId: 'native-ui-lab',
  name: 'Công ty Chuỗi lạnh Y tế Mekong MedCold',
  region: 'VN',
  status: 'active',
  active: true,
  metadataJson: {
    industry: 'cold-chain-pharma',
    code: 'MEKONG-MEDCOLD',
    defaultLocale: 'vi-VN',
  },
});

const WORKSPACE_HOME_PAGE_UID = 'ldx-workspace-home-page';
const WORKSPACE_HOME_ROOT_UID = 'ldx-workspace-home-root';
const WORKSPACE_HOME_TAB_UID = 'ldx-workspace-home-tab';
const WORKSPACE_HOME_GRID_UID = 'ldx-workspace-home-grid';
const WORKSPACE_HOME_MENU_UID = 'ldx-workspace-home-menu';

const DEFAULT_GRID_LAYOUT = Object.freeze({
  rows: {
    ws_row_hero: [['ldx-ws-home-hero']],
    ws_row_kpi: [['ldx-ws-home-kpi']],
    ws_row_work: [['ldx-ws-home-approvals', 'ldx-ws-home-tasks']],
  },
  sizes: {
    ws_row_hero: [24],
    ws_row_kpi: [24],
    ws_row_work: [12, 12],
  },
  rowOrder: ['ws_row_hero', 'ws_row_kpi', 'ws_row_work'],
});

const HERO_ACTIONS_JSON = JSON.stringify([
  { label: 'Xem tất cả ứng dụng', path: '/admin/lattice-workspace?view=apps', primary: true },
  { label: 'Báo cáo điều hành', path: '/admin/lattice-workspace?view=reports', primary: false },
]);

function buildWorkspaceFlowModelSeeds(routeId) {
  const gridLayout = {
    rows: {
      ws_row_hero: DEFAULT_GRID_LAYOUT.rows.ws_row_hero.map((col) => [...col]),
      ws_row_kpi: DEFAULT_GRID_LAYOUT.rows.ws_row_kpi.map((col) => [...col]),
      ws_row_work: DEFAULT_GRID_LAYOUT.rows.ws_row_work.map((col) => [...col]),
    },
    sizes: { ...DEFAULT_GRID_LAYOUT.sizes },
    rowOrder: [...DEFAULT_GRID_LAYOUT.rowOrder],
  };

  const makeDxosBlock = (uid, use, title, config, sortIndex) => ({
    uid,
    name: uid,
    options: {
      parentId: WORKSPACE_HOME_GRID_UID,
      subKey: 'items',
      subType: 'array',
      sortIndex,
      use,
      props: { title, ...config },
      stepParams: {
        dxosBlockSettings: {
          config: { title, ...config },
        },
      },
    },
  });

  return [
    {
      uid: WORKSPACE_HOME_PAGE_UID,
      name: WORKSPACE_HOME_PAGE_UID,
      options: {
        schema: { use: 'RouteModel' },
        use: 'PageModel',
        props: { title: 'Công việc của tôi' },
        stepParams: {
          pageSettings: {
            general: { title: 'Công việc của tôi' },
          },
        },
      },
    },
    {
      uid: WORKSPACE_HOME_ROOT_UID,
      name: WORKSPACE_HOME_ROOT_UID,
      options: {
        parentId: WORKSPACE_HOME_PAGE_UID,
        parent: WORKSPACE_HOME_PAGE_UID,
        subKey: 'page',
        subType: 'object',
        use: 'RootPageModel',
        props: {
          routeId: routeId ?? null,
          title: 'Công việc của tôi',
          enableTabs: false,
          displayTitle: false,
        },
        stepParams: {
          pageSettings: {
            general: {
              title: 'Công việc của tôi',
              displayTitle: false,
              enableTabs: false,
            },
          },
        },
      },
    },
    {
      uid: WORKSPACE_HOME_TAB_UID,
      name: WORKSPACE_HOME_TAB_UID,
      options: {
        parentId: WORKSPACE_HOME_PAGE_UID,
        subKey: 'tabs',
        subType: 'array',
        schema: { use: 'RouteModel' },
        use: 'PageTabModel',
        props: {
          title: 'Công việc của tôi',
          routePath: '/admin/lattice-workspace',
        },
      },
    },
    {
      uid: WORKSPACE_HOME_GRID_UID,
      name: WORKSPACE_HOME_GRID_UID,
      options: {
        parentId: WORKSPACE_HOME_TAB_UID,
        subKey: 'grid',
        subType: 'object',
        use: 'BlockGridModel',
        props: gridLayout,
        stepParams: {
          gridSettings: {
            grid: gridLayout,
          },
        },
      },
    },
    makeDxosBlock(
      'ldx-ws-home-hero',
      'DxosPortalHeroBlockModel',
      'Không gian Làm việc — Công việc của tôi',
      {
        badge: 'Mekong MedCold · Không gian điều hành',
        subtitle: 'Theo dõi phê duyệt DX-OS, tác vụ quy trình được giao và chỉ số vận hành theo thời gian thực.',
        accentColor: '#0f766e',
        actionsJson: HERO_ACTIONS_JSON,
      },
      0,
    ),
    makeDxosBlock(
      'ldx-ws-home-kpi',
      'DxosKpiMetricBlockModel',
      'Đơn hàng Cold-Chain',
      {
        collection: 'latticeOrders',
        metric: 'count',
        columns: 4,
      },
      1,
    ),
    makeDxosBlock(
      'ldx-ws-home-approvals',
      'DxosAiProposalBlockModel',
      'Hộp thư phê duyệt AI',
      {
        targetCollection: 'latticeIncidentCases',
        state: 'proposed',
        pageSize: 10,
        showEvidence: true,
      },
      2,
    ),
    makeDxosBlock(
      'ldx-ws-home-tasks',
      'DxosWorkflowTasksBlockModel',
      'Công việc & Quy trình được giao',
      {
        statusFilter: 'pending',
        pageSize: 15,
      },
      3,
    ),
  ];
}

function toFlatUpsertSpec(seed) {
  const opts = seed?.options && typeof seed.options === 'object' ? seed.options : {};
  return {
    uid: seed.uid,
    use: opts.use,
    ...(opts.parentId ? { parentId: opts.parentId } : {}),
    ...(opts.parent ? { parent: opts.parent } : {}),
    ...(opts.subKey ? { subKey: opts.subKey } : {}),
    ...(opts.subType ? { subType: opts.subType } : {}),
    ...(opts.sortIndex !== undefined ? { sortIndex: opts.sortIndex } : {}),
    ...(opts.schema ? { schema: opts.schema } : {}),
    props: opts.props || {},
    ...(opts.stepParams ? { stepParams: opts.stepParams } : {}),
  };
}

function buildWorkspaceTreePathRows() {
  const rows = [
    { ancestor: WORKSPACE_HOME_PAGE_UID, descendant: WORKSPACE_HOME_PAGE_UID, depth: 0, async: false, type: null, sort: null },
    { ancestor: WORKSPACE_HOME_ROOT_UID, descendant: WORKSPACE_HOME_ROOT_UID, depth: 0, async: false, type: null, sort: null },
    { ancestor: WORKSPACE_HOME_PAGE_UID, descendant: WORKSPACE_HOME_ROOT_UID, depth: 1, async: null, type: null, sort: 0 },
    { ancestor: WORKSPACE_HOME_TAB_UID, descendant: WORKSPACE_HOME_TAB_UID, depth: 0, async: false, type: null, sort: null },
    { ancestor: WORKSPACE_HOME_PAGE_UID, descendant: WORKSPACE_HOME_TAB_UID, depth: 1, async: null, type: null, sort: 0 },
    { ancestor: WORKSPACE_HOME_GRID_UID, descendant: WORKSPACE_HOME_GRID_UID, depth: 0, async: false, type: null, sort: null },
    { ancestor: WORKSPACE_HOME_TAB_UID, descendant: WORKSPACE_HOME_GRID_UID, depth: 1, async: null, type: null, sort: 1 },
    { ancestor: WORKSPACE_HOME_PAGE_UID, descendant: WORKSPACE_HOME_GRID_UID, depth: 2, async: null, type: null, sort: null },
  ];
  const blockUids = ['ldx-ws-home-hero', 'ldx-ws-home-kpi', 'ldx-ws-home-approvals', 'ldx-ws-home-tasks'];
  blockUids.forEach((uid, idx) => {
    rows.push(
      { ancestor: uid, descendant: uid, depth: 0, async: false, type: null, sort: null },
      { ancestor: WORKSPACE_HOME_GRID_UID, descendant: uid, depth: 1, async: null, type: null, sort: idx },
      { ancestor: WORKSPACE_HOME_TAB_UID, descendant: uid, depth: 2, async: null, type: null, sort: null },
      { ancestor: WORKSPACE_HOME_PAGE_UID, descendant: uid, depth: 3, async: null, type: null, sort: null },
    );
  });
  return rows;
}

function readModelOptions(row) {
  if (!row || typeof row !== 'object') return {};
  const raw = typeof row.get === 'function' ? row.get('options') : row.options;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return {}; }
  }
  return (raw && typeof raw === 'object') ? raw : {};
}

function needsLegacySeedRepair(uid, opts) {
  if (!opts || typeof opts !== 'object') return false;
  if (uid === 'ldx-ws-home-approvals' && opts.use === 'DxosProposalListBlockModel') return true;
  if (uid === 'ldx-ws-home-approvals' && opts.props?.state === 'pending') return true;
  if (uid === 'ldx-ws-home-kpi' && opts.props?.collection === 'latticeWorkOrders') return true;
  if (uid === 'ldx-ws-home-hero' && opts.props?.primaryActionLabel && !opts.props?.actionsJson) return true;
  if (uid === 'ldx-ws-home-tasks' && opts.props?.limit != null && opts.props?.pageSize == null) return true;
  return false;
}

async function ensureTreePathsPopulated(db) {
  const treePathRepo = typeof db.getRepository === 'function' ? db.getRepository('flowModelTreePath') : null;
  const rows = buildWorkspaceTreePathRows();
  if (treePathRepo && typeof treePathRepo.findOne === 'function' && typeof treePathRepo.create === 'function') {
    for (const row of rows) {
      const exists = await treePathRepo.findOne({
        filter: { ancestor: row.ancestor, descendant: row.descendant },
      }).catch(() => null);
      if (!exists) {
        await treePathRepo.create({ values: { ...row } }).catch(() => {});
      }
    }
    return true;
  }
  const sequelize = db.sequelize;
  if (sequelize && typeof sequelize.query === 'function') {
    const [regRows] = await sequelize.query(`SELECT to_regclass('"flowModelTreePath"') AS tbl`).catch(() => [[]]);
    if (regRows?.[0]?.tbl) {
      for (const row of rows) {
        await sequelize.query(
          `INSERT INTO "flowModelTreePath" ("ancestor", "descendant", "depth", "async", "type", "sort")
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT ("ancestor", "descendant") DO NOTHING`,
          { bind: [row.ancestor, row.descendant, row.depth, row.async, row.type, row.sort] },
        ).catch(() => {});
      }
      return true;
    }
  }
  return false;
}

async function hasSelfTreePath(db, uid) {
  const treePathRepo = typeof db.getRepository === 'function' ? db.getRepository('flowModelTreePath') : null;
  if (treePathRepo && typeof treePathRepo.findOne === 'function') {
    const row = await treePathRepo.findOne({ filter: { ancestor: uid, descendant: uid } }).catch(() => null);
    return Boolean(row);
  }
  const sequelize = db.sequelize;
  if (sequelize && typeof sequelize.query === 'function') {
    const [rows] = await sequelize.query(
      `SELECT 1 FROM "flowModelTreePath" WHERE "ancestor" = $1 AND "descendant" = $1 LIMIT 1`,
      { bind: [uid] },
    ).catch(() => [[]]);
    return Array.isArray(rows) && rows.length > 0;
  }
  return true;
}

async function seedOrganizationIdempotently(db) {
  if (!db) return { seeded: false, reason: 'no-db' };
  const repo = typeof db.getRepository === 'function' ? db.getRepository('latticeOrganizations') : null;
  if (repo && typeof repo.findOne === 'function' && typeof repo.create === 'function') {
    const existing = await repo.findOne({
      filter: { organizationId: DEFAULT_ORG_SEED.organizationId },
    });
    if (existing) return { seeded: false, alreadyExists: true };
    await repo.create({
      values: { ...DEFAULT_ORG_SEED, metadataJson: { ...DEFAULT_ORG_SEED.metadataJson } },
    });
    return { seeded: true, method: 'repository' };
  }

  const sequelize = db.sequelize;
  if (sequelize && typeof sequelize.query === 'function') {
    const [regRows] = await sequelize.query(`SELECT to_regclass('"latticeOrganizations"') AS tbl`);
    if (regRows?.[0]?.tbl) {
      await sequelize.query(
        `INSERT INTO "latticeOrganizations" ("organizationId", "name", "region", "status", "active", "metadataJson", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, NOW(), NOW())
         ON CONFLICT ("organizationId") DO NOTHING`,
        {
          bind: [
            DEFAULT_ORG_SEED.organizationId,
            DEFAULT_ORG_SEED.name,
            DEFAULT_ORG_SEED.region,
            DEFAULT_ORG_SEED.status,
            DEFAULT_ORG_SEED.active,
            JSON.stringify(DEFAULT_ORG_SEED.metadataJson),
          ],
        },
      );
      return { seeded: true, method: 'sql' };
    }
  }
  return { seeded: false, reason: 'collection-missing' };
}

async function seedDesktopRoutesAndFlowModels(db) {
  if (!db || typeof db.getRepository !== 'function') {
    return { routeSeeded: false, modelsSeeded: 0 };
  }

  const routesRepo = db.getRepository('desktopRoutes');
  let pageRoute = null;
  if (routesRepo && typeof routesRepo.findOne === 'function' && typeof routesRepo.create === 'function') {
    pageRoute = await routesRepo.findOne({
      filter: { schemaUid: WORKSPACE_HOME_PAGE_UID },
    });
    if (!pageRoute) {
      pageRoute = await routesRepo.create({
        values: {
          title: 'Công việc của tôi',
          type: 'flowPage',
          schemaUid: WORKSPACE_HOME_PAGE_UID,
          menuSchemaUid: WORKSPACE_HOME_MENU_UID,
          hidden: true,
          hideInMenu: true,
          sort: 1,
          options: {
            flowSurfaceMenuBindable: false,
            path: '/admin/lattice-workspace',
            workspace: { lab: true },
          },
        },
      });
    }

    const pageRouteId = pageRoute?.id ?? pageRoute?.get?.('id') ?? null;
    const existingTabRoute = await routesRepo.findOne({
      filter: { schemaUid: WORKSPACE_HOME_TAB_UID },
    });
    if (!existingTabRoute && pageRouteId != null) {
      await routesRepo.create({
        values: {
          parentId: pageRouteId,
          title: 'Công việc của tôi',
          type: 'tabs',
          schemaUid: WORKSPACE_HOME_TAB_UID,
          hidden: true,
          sort: 1,
        },
      });
    }

    const rolesRepo = db.getRepository('roles');
    const rolesDesktopRoutesRepo = db.getRepository('rolesDesktopRoutes');
    if (rolesRepo && rolesDesktopRoutesRepo && pageRouteId != null) {
      const roles = await rolesRepo.find().catch(() => []);
      for (const roleRow of Array.isArray(roles) ? roles : []) {
        const roleName = roleRow?.name ?? roleRow?.get?.('name');
        if (!roleName) continue;
        const exists = await rolesDesktopRoutesRepo.findOne({
          filter: { roleName, desktopRouteId: pageRouteId },
        }).catch(() => null);
        if (!exists) {
          await rolesDesktopRoutesRepo.create({
            values: { roleName, desktopRouteId: pageRouteId },
          }).catch(() => {});
        }
      }
    }
  }

  const flowModelsRepo = db.getRepository('flowModels');
  let modelsSeeded = 0;
  let modelsRepaired = 0;
  if (flowModelsRepo && typeof flowModelsRepo.findOne === 'function') {
    const pageRouteId = pageRoute?.id ?? pageRoute?.get?.('id') ?? null;
    const seeds = buildWorkspaceFlowModelSeeds(pageRouteId);
    const hasUpsertModel = typeof flowModelsRepo.upsertModel === 'function';
    const hasInsertModel = typeof flowModelsRepo.insertModel === 'function';

    for (const seed of seeds) {
      const existing = await flowModelsRepo.findOne({
        filter: { uid: seed.uid },
      });
      if (!existing) {
        if (hasUpsertModel) {
          await flowModelsRepo.upsertModel(toFlatUpsertSpec(seed));
        } else if (hasInsertModel) {
          await flowModelsRepo.insertModel(toFlatUpsertSpec(seed));
        } else if (typeof flowModelsRepo.create === 'function') {
          await flowModelsRepo.create({
            values: {
              uid: seed.uid,
              name: seed.name,
              options: seed.options,
            },
          });
        }
        modelsSeeded += 1;
        continue;
      }

      const curOpts = readModelOptions(existing);
      const legacyBroken = needsLegacySeedRepair(seed.uid, curOpts);
      const missingTreePath = !(await hasSelfTreePath(db, seed.uid));
      if (legacyBroken || missingTreePath) {
        if (legacyBroken) {
          if (hasUpsertModel) {
            await flowModelsRepo.upsertModel(toFlatUpsertSpec(seed));
          } else if (typeof flowModelsRepo.update === 'function') {
            await flowModelsRepo.update({
              filter: { uid: seed.uid },
              values: { options: seed.options },
            });
          } else if (typeof existing.update === 'function') {
            await existing.update({ options: seed.options });
          }
          modelsRepaired += 1;
        } else if (missingTreePath && hasUpsertModel) {
          // Re-upsert preserving existing customized options/props while rebuilding flowModelTreePath
          await flowModelsRepo.upsertModel({
            uid: seed.uid,
            ...curOpts,
          });
          modelsRepaired += 1;
        }
      }
    }

    if (!hasUpsertModel && !hasInsertModel) {
      await ensureTreePathsPopulated(db);
    } else if (modelsSeeded > 0 || modelsRepaired > 0) {
      await ensureTreePathsPopulated(db);
    }
  }

  return {
    routeSeeded: Boolean(pageRoute),
    modelsSeeded,
    modelsRepaired,
  };
}

class EditableWorkspaceHomeAndOrgsMigration extends MigrationBase {
  on = 'afterSync';

  async up() {
    const db = this.context?.db || this.db;
    if (!db) return;
    await seedOrganizationIdempotently(db);
    await seedDesktopRoutesAndFlowModels(db);
  }

  async down() {
    const db = this.context?.db || this.db;
    if (!db || typeof db.getRepository !== 'function') return;

    const treePathRepo = db.getRepository('flowModelTreePath');
    const seededUids = [
      WORKSPACE_HOME_PAGE_UID,
      WORKSPACE_HOME_ROOT_UID,
      WORKSPACE_HOME_TAB_UID,
      WORKSPACE_HOME_GRID_UID,
      'ldx-ws-home-hero',
      'ldx-ws-home-kpi',
      'ldx-ws-home-approvals',
      'ldx-ws-home-tasks',
    ];
    if (treePathRepo && typeof treePathRepo.destroy === 'function') {
      await treePathRepo.destroy({ filter: { descendant: { $in: seededUids } } }).catch(() => {});
    }

    const flowModelsRepo = db.getRepository('flowModels');
    if (flowModelsRepo && typeof flowModelsRepo.destroy === 'function') {
      await flowModelsRepo.destroy({ filter: { uid: { $in: seededUids } } }).catch(() => {});
    }

    const routesRepo = db.getRepository('desktopRoutes');
    if (routesRepo && typeof routesRepo.destroy === 'function') {
      await routesRepo.destroy({ filter: { schemaUid: { $in: [WORKSPACE_HOME_TAB_UID, WORKSPACE_HOME_PAGE_UID] } } }).catch(() => {});
    }
  }
}

module.exports = EditableWorkspaceHomeAndOrgsMigration;
module.exports.default = EditableWorkspaceHomeAndOrgsMigration;
module.exports.DEFAULT_ORG_SEED = DEFAULT_ORG_SEED;
module.exports.WORKSPACE_HOME_PAGE_UID = WORKSPACE_HOME_PAGE_UID;
module.exports.WORKSPACE_HOME_ROOT_UID = WORKSPACE_HOME_ROOT_UID;
module.exports.WORKSPACE_HOME_TAB_UID = WORKSPACE_HOME_TAB_UID;
module.exports.WORKSPACE_HOME_GRID_UID = WORKSPACE_HOME_GRID_UID;
module.exports.buildWorkspaceFlowModelSeeds = buildWorkspaceFlowModelSeeds;
module.exports.buildWorkspaceTreePathRows = buildWorkspaceTreePathRows;
module.exports.seedOrganizationIdempotently = seedOrganizationIdempotently;
module.exports.seedDesktopRoutesAndFlowModels = seedDesktopRoutesAndFlowModels;
