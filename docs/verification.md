# Verification — latest 2026-10-15

## Studio and context backend foundation — 15 October

- Four additive Studio endpoints expose verified capabilities, registry-backed catalog, read-only preflight and direct module references. Workflow history retains the legacy no-query envelope and supports explicit paging; validated declared text reasons are copied into immutable audit metadata.
- Context mappings use current entity ACL, tenant-scoped active URN uniqueness, monotonic tombstone revisions and existing transactional command receipts. The optional receiver projection adapter is read-only and defaults off. Receiver source and UI/plugin sources were not changed.
- `pnpm check` on `076fe4f`: **580 tests /105 files**, workspace typecheck and production builds passed. Focused OpenAPI/runtime contract tests3 passed. Per-task RED/GREEN evidence and reviews are retained under ignored output/reviews and the durable execution ledger.
- Before replacing only the API container, `pnpm backup:core` produced database-only archive `core-4bb920a31c1d47bda256a8e7e9cabd36.dump`,323317bytes,SHA256 `4e4c7c6d13ed3e85c187c9e2986080b60694b01b71299bc2c45d0ee9f044019c`. No restore rehearsal, full recovery or object-store backup is claimed. Existing core volumes/accounts were preserved.
- Reviewed API source `27db982` was rebuilt locally and became healthy. PostgreSQL confirms the two original mapping/history tables exist and `public.ngsi_ld_asset_context` remains absent. Docker was subsequently found stopped and existing containers were resumed; no reset or volume deletion occurred.
- Actual isolated PostgreSQL helper passed on a newly generated database `studio_context_acceptance_a1676a870761416ea16411d8ea0f3c6d`, then removed only that database: pool max1, tenant/current resource ACL, revoked-share receipt replay denial, revision/replay, late-receipt rollback, unbind audit, active URN uniqueness under concurrency, five concurrent same-command receipts and projection reads in a READ ONLY transaction. Missing/empty/fresh/stale/invalid/query-error source cases were tested only in the isolated database. This does not establish broker delivery.
- Signed Gateway smoke passed capabilities/catalog/preflight/dependencies, exact mapping replay/conflicts/history, unauthorized access and explicit source-unavailable response. Retained fixture module `studio-dbc0068845984ca39e4b02ee224c74b3`, entity `7398e76c-b3f8-45a4-87f9-a30b6ce926f5`, workflow `6c41bfcd-9827-4470-afc4-a22db20078ca`.105 ordinary authorized transitions created106 audit events; legacy read returned100, explicit pages returned106 unique sequential events, immutable first/last reasons were correct and privateNote was absent. Bob403 is role-denial evidence; tenant row isolation was separately checked in the PostgreSQL helper.
- Legacy `pnpm test:team-integration` passed on the rebuilt API; signed history checks separately confirmed legacy envelope, paged tail and persisted reason on its fixture. No native Studio UI, broker/webhook/agent end-to-end, new teammate merge or Notion completion is asserted. Runbook: [Studio/context](studio-context-foundation.md), contract: [OpenAPI3.1](studio-context-api.openapi.json). Final branch review and latest-head CI are recorded on the delivery PR separately.

## Merged Workspace runtime — 15 October

Foundation 0.11.0 and Action Bridge 0.1.0 installed and verified on NocoBase 2.2.20 with a database-only backup before recreation. `pnpm check`: 536 tests/96 files, typecheck/build passed; 42 plugin Node tests passed. Signed team-integration, actual PKCE bridge and Logistics API acceptance passed. Browser procurement/onboarding approve/reject and no-approval account checks passed before restart; the follow-up fresh PKCE connection, warehouse UI receive (order received/v3, linked task completed/v2) and reload persistence passed. The sales-only create panel still displays a warehouse authorization banner; permissions remain unchanged. See [runtime evidence and startup runbook](workspace-runtime-acceptance.md). Nhi's integration work was not deployed or modified.

## Team integration readiness — 15 October

- Baseline main ee10614 (merged PR13), teammate source pins ca5adf0 (Hưng/PR15),86959cf and4ff7901 (Nhi/PR14). UI merge-tree clean; receiver branch has four conflicts, later confirmed GitHub CONFLICTING. No teammate merge, deployment or source edits performed.
- Final local `pnpm check`: **529 tests /95 files**, workspace typecheck and build passed. Six new fixture/helper tests; no new dependency or lockfile change.
- `pnpm integration:seed --share` passed through signed local Gateway/Keycloak APIs. A fresh namespace creates an installed/published/enabled module, typed asset, explicit warehouse read grant and linked pending workflow. Artifact contains IDs/URLs/subjects only, retained under ignored output; accounts/roles/directory/volumes are unchanged. workflow-members/me idempotently registers workflow presence only.
- `pnpm test:team-integration` passed: warehouse can see/act on workflow independently of entity ACL, explicit share permits entity/context, read grant cannot edit, revoke denies context while run remains readable, unauthorized owner approval403, foreign workflow404, exact-key replay and stale-version409. Bob entity403 is capability denial, not proof of entity row-level tenant isolation. Task-list probe covers first100 only; zero waits and task-free manifest establish the workflow/task contract distinction, not a global task inventory.
- Legacy actual PG/signed regressions `test:module-bindings` and `test:entity-workflow-context` passed. Plugin export ca5adf0 build plus41 Foundation/bridge Node tests passed. Unmodified Hưng Approval controller approved a separate fixture through actual signed backend, reviewed/version2; transport used direct API, so this does not establish NocoBase host PKCE/browser acceptance.
- Shared pending fixture namespace b7ea6bc31db74c43b6a651e0046159a8 retained for UI inspection; separate smoke/controller fixtures were consumed instead. Broker and webhook live end-to-end acceptance remain with their integration branch. Mapping/runtime conflict resolutions and exact gates are in [team handoff](team-integration-readiness.md).
- Independent final branch review ee10614..e5924c5 passed with no actionable P1/P2; no production API change. GitHub latest-head CI is tracked separately on the delivery PR.

## Composition/runtime acceptance — 65d0f48 / fa46d81

Final durability correction **16114a7**: file and validated directory handles are synced before publishing the pointer, sync failure propagates before clearing database bytes, and handles close. Final `pnpm check` passed **523 tests /94 files**, typecheck and build. Rebuilt Linux/PostgreSQL storage smoke passed with injected directory-sync failure preserving provider/version/bytes, in addition to existing SQL/COMMIT rollback and corrupt-read cases. Windows native filesystem writes fail closed; deployed Linux Docker storage is supported.

Broad final review/re-review cleared the sole P2 after16114a7. Final rebuilt paired recovery `full-788c2a770f084be8b5a584970d22447f` verified4objects/152bytes and an authorized application download; deliberate missing/corrupt/omitted references rejected. Original artifacts and data retained. Latest GitHub head/CI evidence is attached to PR13 separately from local verification.

GitHub28c5d4c push check passed; concurrent pull-request check hit the default5s timeout in the real empty/1MiB/symlink filesystem fixture (passing sibling took4315ms). d00d956 gives only that fixture a bounded15s timeout, retaining all byte/symlink/root assertions; focused14tests passed. No runtime timeout or production behavior changed. Latest-head CI is the delivery gate.

- `pnpm check` passed **519 tests /94 files**, workspace typecheck and build on f0a8204 source. No new dependencies; lockfile unchanged. A subsequent broad review identified filesystem directory-entry durability; final fix/verification is recorded separately below when accepted.
- All new acceptance commands passed after rebuilding API: entity context, event journal, durable automations, private blocks, module bindings, aggregates, frozen snapshots, filesystem provider/content, full-text search and runtime config. Their assertions cover actual PostgreSQL transactions/current authority, concurrent replay/rollback, exact decimals, private evidence and poolmax1.
- `test:enterprise-composition` passed the complete isolated chain: module → entity → committed event → current service delivery → bound workflow → private calculation/update/assert → search/aggregate/report. A wider workflow reader cannot see projected values; false assertion rolls back the data and run.
- `test:runtime-operations` passed signed Gateway metrics/role/query checks and generated UUID correlation. Private PostgreSQL proved per-tenant queue counts/zeros, real3s lock timeout, rollback and reuse with max1. Gateway unsigned401 can return HTML; the smoke now checks status before decoding content type.
- Extended `test:runtime-config` passed actual src/index.ts startup twice in an isolated schema with automation/timer/wait-timeout workers explicitly enabled. All three emitted idle telemetry; repeated SIGTERM exited0; restart reset process timestamps/counters and resumed schedules. Five-worker active-work/single-flight/drain/failure paths are covered by unit tests; this process fixture does not exercise real connector delivery or all-five busy shutdown.
- Paired backup passed with real ClamAV-clean offloaded bytes, inventory derived from the restored dump, concurrent post-dump offload excluded, isolated object restore and central application download (`downloadVerified:true`). Missing/corrupt/omitted object references were denied; original artifacts retained. Recovery task review cleared after65d0f48 commands/manual-procedure docs.
- Affected regressions passed: typed workflow blocks, portable bundles, entity data tools, actual clean record-file downloads, organization/operations, enterprise modules and core signed identity chain. UI/adapters, remote storage, HA/offsite and Windows reboot remain outside this evidence.

## Module and aggregate checkpoint — ca0a0bf

- Full `pnpm check`: **460 tests /78 files**, typechecks and build passed on completed aggregate source. A previous overlapping run caught an unfinished TDD file while implementation was active; the completed-source rerun resolves that build failure.
- Business bindings 3685781/87e031c: signed server-resolved binding start, generic context requirement and transition allowlist; private PostgreSQL five-way dedupe, late receipt rollback of run/context, historical run policy after module disable, max1 reconnect. Disabling an external schema dependency was reproduced RED, fixed with ordered current dependency locks, and rebuilt acceptance passed. Independent source review closed; 17 independent database tests passed.
- Aggregates ca0a0bf: actual PostgreSQL exact large sum and rounded average, missing numeric fields still counted, current grant/revoke and inaccessible source exclusion, mixed-schema invalid numeric data safe, ordinary aggregate over5100 rows uncapped, group201 rejection and max1. Numeric1.0/1.00 grouping was reproduced RED then fixed to group numerically before text output; rebuilt result is one group. Signed aggregate and unknown SQL-field rejection passed. Query/block and durable automation regressions passed.
- Snapshots/storage/search/runtime remain planned implementation work. Whole composition review, final push and latest-head CI are still outstanding.

## Enterprise composition checkpoint — 5f3c019

This extends the prior accepted backend; it is not whole-plan completion. Tasks6–12 remain in progress in the composition ledger.

- Full `pnpm check` passed: **427 tests /70 files**, workspace typechecks and builds, with no new dependencies.
- Entity context: signed API and isolated PostgreSQL prove independent business entity/run IDs, both resource policies, current grant before replay, version pins, atomic rollback, five-way start deduplication, 106 visible run pagination and poolmax1.
- Entity journal: six committed mutation kinds, no duplicate replay/no-op events, no private attributes, atomic entity/workflow rollback, current actor provenance and archived shared-reader denial.
- Durable automations: independent review clear; actual PG five-way dispatch creates one linked run/effect/receipt, current service disable/capability removal and entity revoke deny execution/retry, rule supersession cancels, enabling does not backfill, late receipt failure leaves no partial effects. Server-derived cascade ends at depth8; restart/poolmax1 and worker drain passed. Signed Gateway catalog and unsigned denial passed.
- Private blocks: source review found catalog operator arity/scalar-bound mismatch; fixes7b99ff1/5f3c019 reviewed clear. Rebuilt signed API runs published projection/calculation/assert. Private PG proves exact large decimal update, wider workflow readers see metadata only, current grant revocation blocks projection, false late assertion restores entity/events/run/results, five-way receipt and max1 restart/fresh execution. Typed workflow and portable bundle regressions passed.
- No Notion ticks, automatic merge/release or UI/adapter changes. Composition commits are local until final review/push/CI gate.

## Prior backend acceptance — 410c488

- `pnpm check` thành công: **375 tests / 59 files**, workspace TypeScript và build. Không thêm dependency; `pnpm-lock.yaml` giữ nguyên trong increment hoàn thiện backend.
- `test:typed-workflow-blocks`: signed HTTP tạo/sửa/đọc/query, strict conversion và replay; private PostgreSQL cả bảy action, late receipt failure rollback entity/run/audit/action results, 5 concurrent commands một effect, pin v1 sau publish v2, metadata-only evidence cho workflow reader, max1 replay và execution mới. Peer edit grant cho phép workflow sửa; revoke chặn fresh execution404 và run giữ version1.
- Replay mất `data:write` tái hiện RED trên image trước fix (Missing expected rejection); 410c488 kiểm authorizeBlock trước receipt. Rebuilt image trả403 như mong đợi, không tạo effect mới. Đây là current capability check; receipt trả workflow snapshot theo current run policy, không thực hiện lại entity reads/writes.
- `test:directory-concurrency`: production event nhận source z-source rồi kiểm assignee a-assignee đồng thời snapshot update được tái hiện lỗi40P01 trên image cũ. Snapshot lấy directory EXCLUSIVE table gate trước person rows; rebuilt source cho cả event và snapshot hoàn thành. Unit khóa gate có RED/GREEN. Tradeoff: locking directory consumers và snapshots các tenant tạm thời tuần tự hóa; plain reads vẫn hoạt động.
- Regression đã đạt: workflow blocks/bundles/completion/lifecycle/timers, task lifecycle, inbound events, enterprise modules, organization/operations, query blocks, entity sharing, actions và core infrastructure. Một lượt logistics gặp Gateway429 khi chạy quá nhiều smoke liên tục; chạy lại sau cửa sổ rate limit đã đạt toàn bộ Logistics acceptance; không nới cấu hình120/phút.
- Final local backup `core-0af5b98e808c48ca8c6ccd8592375d6b.dump`, SHA256 `4d9be707fac54e56fb29fc7ee5884fde276d2480f70785ccff31bb5c9a32820b`, 229664 bytes. Restore vào database fixture riêng thành công **46 bảng**, record sentinel `289166ec-d8ff-4b47-89a1-d20ea6c4ac3a` tồn tại; fixture được dọn đúng tên. Dữ liệu nguồn và volumes giữ nguyên.
- Handoff tập trung ở [API index](backend-api-index.md). Metadata license snapshot ở [dependency inventory](dependency-inventory.md), không phải chứng nhận compatibility hoặc audit toàn bộ image/upstream. Final independent review không còn finding P1/P2; reviewer chạy độc lập375tests/59files. PR #13 được cập nhật toàn bộ increment, GitHub CI kiểm theo latest head; chưa merge/release, không tick Notion.

## Mở rộng nền backend — kế hoạch và các đợt đang thực hiện

- Phạm vi và ledger ở [backend completion plan](backend-completion-plan.md), chưa đánh dấu toàn bộ backend hoàn thiện.
- Task lifecycle: production93749be, reviewfix7daf50a; signed HTTP/PG claim/reassign/cancel/deadline/history đạt. Private tests claim/reassign-cancel races, cancelled/old assignee record/file denial, disabled ordinary recipient400, workflow-linked guard409, deadline clear/bounds, 105 queue +107 history paging, forced receipt rollback, changedcreator replay404 trước fingerprint409, poolmax1. Full check lúc chốt bản đầu đạt241tests/37files; targeted cuối67tests, full check cuối toàn nhánh chạy sau các đợt.
- Typed query/blocks de3de7e +f7b977f: target7files38tests/typecheck; live HTTP và private PG exactdecimal beyondJSfloat, missing ne/exists, type errors, pinned v1/v2, ACL, NULL-last sort, 105 paging, max1; mixed-schema text adversary không gây numeric cast error. Cross REST/block create/update receipt và revokedgrant denial đạt. Review đã sửa catalog unavailable query và guard cast.
- Recovery:7 policytests, checksum/byte limits/uncertaincreate cleanup/double-error tests. Binary pg_dump/restore rehearsal27tables vào databasefixture, sentinel1a4e46f2-e141-4a58-8c52-fd0308d1bda6 tồn tại sau restore; cùng backup rehearse lại thành công. Artifacts nằm output/backups được gitignore, nguồn/volume giữ nguyên. Đây là local DB recovery, chưa toàn bộ phase8.
- Workflow lifecycle6f0c102 +reviewfix9a5ca8f/ad86575: compoundguards/inbox/direct一致, cancellation/transferauthority andatomicversions, wait/tasks/jobs fencing. Live transferreceipt REDmissingwaiting tái hiện rồi rebuiltGREEN. Private receipt failure rollback vàcancel/complete race; nonwaittask cancellation/stalejobtoken không phục hồi. Completion/bundlesregressions đạt; toànrepo275tests43files/typecheck/build saufix.
- Organization/operations: signedHTTP metadata/hierarchy/readiness/diagnostics/retention đạt; privatePG cycleconcurrentonewinner, tenantparent/manager, snapshotcanonicalreplay/move/disable→entity/queue revocation, forcedreceiptrollback,105paging,max1. Review Unicode order và DBreachability/coreconfiguration táchbiệt đều cóRED/GREEN; targeted18tests. Live directory không bị thaytoànbộ, credentials vàvolumes giữnguyên.
- Ingress fc84078:5files28targetedtests/APItypecheck; signedHTTP +privatePG nhậntrùng/currentrole/source/pin,5concurrentreceives oneID/run, twosubtransactionreceiptfailure nonecommitted, disable/replay403, max1newexecution/replay đạt. Independentreview không findingblocking. Toànrepo saufc84078 đạt309tests50files/typecheck/build.
- Module49905be+763b24e: review phát hiện opposingdraftinsertorder với bundleimport; privatePG delaytrigger race tái hiện REDundefinedstatus thay409. Rebuild sortedinsertGREENmộtwinner/conflict409, resourceatomicrollback/sameversionhash/publishmapping/disablednormalstart/history/max1 đạt. Wholechecktrướctimer321tests53files/typecheck/build.
- Timer19fff8a +207a993: workflow77tests16files/typecheck; HTTPprofilelisting designer200/warehouse403(no subject), privatePG publicservice403/currentdesignatedroles/concurrenttickoneeffect/disabled no effect/freshauthorityretry/cancellation/max1newexecution. Forcedworkflowreceiptfailuregiữrunstate/entitiesrollback, bỏconstraint retryđạt. Review P2 về retry thiếu capability của bước đích đã sửa; unit và rebuilt PostgreSQL xác nhận thiếu records:write trả403, không reset/receipt, khôi phục capability mới retry được. Re-review không còn finding. Workerexplicit opt-in, localfixtureonly.
- Entity data tools97da1ae/6eccd6b: signed HTTP CSV quoted newline, typed negative integer, digest conflict, import replay, formula-safe export đạt. Private PG dry-run không ghi, forced batch receipt failure rollback cả entity/audit, 5 imports cùng key chỉ một batch; clean contextual attachment không mở direct file access, infected/revoked/foreign denial; explicit migration hai command một winner409, relation không tương thích409, poolmax1 replay/new pinned import sau restart đạt. Review đang chốt; helper delegation P2 đã sửa94e6f45, 61 entity tests/10 files và API typecheck đạt. Whole-platform check vẫn chờ typed workflow execution.

Handoff: [Task lifecycle](task-lifecycle.md), [Query/blocks](entity-query-blocks.md), [Recovery](recovery.md).

## Entity sharing — người và phòng ban

- `pnpm check` đạt **228 tests / 33 files**, typecheck và build. Trước rebuild, smoke mới gặp 404 ở route shares trên image cũ; sau rebuild API và restart Gateway, signed HTTP scenario đạt.
- `pnpm test:entity-sharing`: owner cấp read rồi edit, người nhận sửa được; peer không được đọc, người nhận không được archive hoặc quản lý grant. Thu hồi chặn cả request mới và replay mutation đã chấp nhận. Shared history không có input/result; owner vẫn xem đủ.
- Private PostgreSQL: department membership hiện tại, chuyển phòng/tắt account, revoke người đã tắt, no-op grant, concurrent revoke/update chỉ một thành công và phía thua trả 404/409. Transaction gọi production checkAccess giữ directory row; connection khác disable bị lock timeout. Forced receipt failure rollback grant/version/audit, cùng key retry thành công sau bỏ constraint.
- Shared relations cần source edit/target read; target chưa chia sẻ bị chặn, không lan truyền quyền. Target revoke chặn replay, mixed visible/hidden targets lọc trước LIMIT, unlink target đã archive chạy được. Shared entity list 105 dòng trả 100+5 không trùng; pool mới max1 giữ quyền/receipt và revoke.
- Regressions `test:enterprise-data`, `test:create-reliability`, `test:workflow-completion` đều đạt. Chỉ schema fixture có UUID đã kiểm tra được drop; REST fixture giữ lại, không xóa volume. Roles local bổ sung có chọn lọc, không đổi credentials.
- Review độc lập không tìm thấy lỗi production. Hai thiếu sót nghiệm thu về shared relations và concurrent directory locks được bổ sung; re-review xác nhận không còn finding cần sửa. PR #13 giữ toàn bộ increment trên một nhánh, không tự merge hoặc release.
- Không sửa NocoBase plugin/UI, adapter của Nhi, upstream license hay Notion. Directory vẫn là snapshot phải đồng bộ; chưa có field-level ACL, owner transfer hoặc org-wide admin bypass.

Hợp đồng: [Entity sharing](entity-sharing.md).

## Enterprise typed data — nền dữ liệu của engine

- Quyết định của Duy: engine giữ dữ liệu dùng chung, NocoBase là Studio/UI. Phạm vi đích gồm tám nhóm trong backend-capabilities; increment này triển khai nhóm dữ liệu, chưa hoàn thành các nhóm2–8.
- `pnpm check` sau bản sửa đạt **219 tests/31 files**, typecheck và build; baseline201tests. Schema/typedvalues, canonical commands, signed endpoints và query parsing có RED/GREEN. Live image cũ RED404 route mới. Lượt live đầu phát hiện validFastifyquery bị400; regression tái hiện rồi sửa clone own query properties, không nới validation JSONbody. Những lượt fullcheck chạy cùng lúc đang viết test mới từng thấy RED policy bounds, đã rerun sau code ổn định và đạt.
- `pnpm test:enterprise-data` chạy thật Keycloak/APISIX/API/PostgreSQL: typeddecimal chính xác, calendar date, required fields, unknown authority/type rejection, immutable schema v1/v2, pinned v1 update sau v2, public publishedschema read theo đúng version, create/update/link/archive replay và optimistic conflicts, audit/relations paging. Archive ẩn khỏi active list nhưng owner vẫn đọc detail.
- Private SQL nhiều connections: publish cùngrevision mộtversion; hai save chỉ mộtthànhcông; equal create commands mộtentity; fivewayupdate mộtwinner; hiddenowner/org và relationtarget bịchặn; relationno-op không tăngversion; targetarchive bịlọc trước paging và unlink dọn được. 105entities trả100+5 khôngtrùng vàpeer khôngđọcđược. CHECKfixture cốý làm receiptINSERT fail: entityversion/auditcounts khôngđổi, bỏconstraint rồiretry thànhcông. Freshpoolmax1 giữreceipt/version/audit. Chỉ privateUUIDschema đượcdrop.
- Independentreview phát hiện create replay chưa kiểm currentowner/entitytenant. ParentSQL đã tái hiệnRED; 4ad1ad1 thêm scopedlock trước trảsnapshot. Unit18tests và live mới xác nhận owner/tenant đã đổi trả404; archivedsameowner vẫn nhận historicalreceipt, schema pin/replay đúng. Reviewer rereview chấp thuận, không cònfinding. Không có APItransferowner ởincrementnày; SQLfixture mô phỏng thay đổi phạmvi để kiểm ranhgiới truycập.
- Lượt live cuối: schema `asset-b9dda6093d8c4f08bee62a71a64b110a`, archivedentity `7309693e-293a-4426-a929-2cba146dca22`, latestentity `15021237-37d5-42cf-894a-77dc9aa14976`. Dữliệu RESTdemo giữnguyên.
- Regression `test:create-reliability`, `test:workflow-completion` và `test:workflow-bundles` đạt trênbản rebuild. Typedstore dùng tables/receipts riêng, không sửa oldrecord/task/workflow contracts. Local3data roles chỉgánAlice qua sync khôngresetcredentials. No dependency/upstream/license/Notionticks/merge/release.
- Whole-branch review cuối đạt spec/quality cho increment1, không còn finding. Một mô tả roadmap từng xếp nhầm typeddata đã triển khai vào cột tương lai; đã sửa đúng trạng thái. Lượt `pnpm check` cuối khi chốt PR tiếp tục đạt219tests/31files, typecheck/build. Nhóm2–8 chưa được đánh dấu hoàn thành.

Hợp đồng: [Enterprise data](enterprise-data.md), [phạm vi backend](backend-capabilities.md).

## Independent create reliability — REST/action record và task

- Baseline `pnpm check` đạt183 tests/27 files. Sau production, `pnpm check` đạt **201 tests/28 files**, typecheck và workspace build. Targeted64 tests/4 files đạt. RED helper thiếu module; live RED image cũ tạo hai record ID khác nhau với cùng key qua REST/action. Strict REST parser đã được kiểm tra bằng malformed/unknown/authority fields và Unicode code-point bounds.
- `pnpm test:create-reliability` qua Keycloak → APISIX → API → PostgreSQL: optional key, cross REST/action replay, fingerprint title/UUID normalized, khác input409, role denial, malformed key/authority400, key khác operation độc lập, request không-key vẫn tạo riêng, năm request cùng key có một ID. Task receipt vẫn pending sau approve trong khi detail trả approved.
- Private SQL trên nhiều connection chứng minh five-way task creates cùng key chỉ một ID; inputs khác chỉ một thắng, các caller còn lại409. Namespace actor/org/operation tách biệt; replay kiểm tra assignee active và owner record link hiện tại. Lỗi validation không consume key. CHECK constraint fixture cố ý làm receipt INSERT thất bại: entity cũng rollback, bỏ constraint rồi retry tạo được. Pool mới max1 đọc receipt bền vững và chạy concurrent callers không acquire client lồng nhau. Chỉ private schema UUID đã xác minh được drop.
- Regression actions, foundation/ClamAV, workflow-blocks, workflow-completion và workflow-bundles đã đạt. Một batch completion gặp HTML429; Gateway log xác nhận rate-limit120/phút, không phải lỗi workflow; giữ nguyên limit và rerun sau cửa sổ giới hạn đạt. Docker launcher archive stale runtime sockets theo cơ chế đã có, không reset dữ liệu/volume.
- Bản đầu chưa prune receipts; request không-key chưa có bảo đảm chống trùng. Keyed repository không được cấu hình trả503 thay vì âm thầm bỏ qua key. Không thêm chống trùng upload/task decision độc lập, không đổi workflow command, plugin UI, adapter, dependencies, license hay upstream; không tick Notion/merge/release.
- Live create smoke cuối trên image production mới: record `ed058bce-c24e-46ee-bc36-6080b3e0600d`, task `24bebd3d-141a-4b15-aa7c-ab4068b7cce1`, concurrent record `b3d11c8c-84f9-4f0e-bb00-8c923abd0c95`. Receipt failure đã thử cả record và task, rollback counts không đổi rồi retry tạo đúng một entity. Independent production task review đạt spec/quality, không có finding cần xử lý.

Hợp đồng: [Create reliability](create-reliability.md).

# Verification — 2026-10-13

## Bộ mẫu workflow — xuất, kiểm tra và nhập nguyên bộ

- `pnpm check` đạt **183 tests / 27 files**, typecheck và workspace build. Policy/route có RED thiếu module và endpoint; live smoke trên image cũ RED 404 ở export, sau build/recreate API thì GREEN. Bộ mẫu giới hạn 1–10 custom definitions, 12,288 byte UTF-8 mỗi definition; HTTP request tối đa 131,072 byte. Test byte dùng cấu hình vẫn hợp lệ theo validator cơ sở để phân biệt đúng giới hạn, gồm ký tự nhiều byte.
- `pnpm test:workflow-bundles` đạt qua Keycloak → APISIX → API → PostgreSQL thật: export đúng published v1 sau v2, preview không ghi draft, signed design role, body không được chọn tenant, nhập draft-only, xung đột không ghi dở, publish rõ ràng trước khi tạo/chạy workflow. Bundle không có runtime version hoặc tenant/actor của draft nguồn.
- Private PostgreSQL schema kiểm tra nhập cấu hình vào tenant khác, createdBy/updatedBy của người nhập, cấu hình đích chưa publish không chạy được, chỉnh sửa đích không đổi nguồn. Lỗi ở item sau rollback item trước. Hai import đảo thứ tự trên **hai connection** chỉ một thành công; thứ tự insert ổn định tránh deadlock. Import và reconnect cũng chạy với pool max 1. Chỉ schema tên UUID đã xác minh được drop; dữ liệu REST demo giữ nguyên.
- Demo import gồm `bundle-hr-00f1f1f59a884402850e537202e0c945-copy` và `bundle-purchase-00f1f1f59a884402850e537202e0c945-copy`, run hoàn thành `8a469d38-e206-4294-ac02-12c91b033ad0`.
- Regression `pnpm test:workflow-studio` đạt: tenant registry, version pin/replay, 106 draft phân trang, pool max 1 starts/transitions. `pnpm test:workflow-completion` đạt task/wait/callback/guard/restart/deadline và private SQL; demo run `d1b63d02-28a0-4f15-9f5d-ace69ecfb886`.
- Task review và whole-branch review độc lập đạt spec/quality, không còn finding critical/important/minor. Đã sửa fixture registry để không ghi dở batch và bổ sung regression; đã sửa smoke để thực sự đóng/mở pool max 1 trước khi xác nhận đọc dữ liệu nhập lưu bền. Hai tenant được test ở registry PostgreSQL thật; quyền signed foreign-tenant export được test ở route, chưa phải demo provisioning hai designer qua Gateway.
- Không thêm dependencies, không thay NocoBase/license hoặc role grants, không tick Notion/merge/release. Bundle chỉ vận chuyển workflow cấu hình; không gồm UI layouts hay dịch vụ ngoài. Literal văn bản khác vẫn giữ nguyên, người xuất phải kiểm tra nội dung bí mật. Preview requiredRoles tổng hợp các vai trò khác nhau, không khuyến nghị cấp tất cả cho một user.

Hợp đồng bàn giao: [Workflow bundles](workflow-bundles.md).

## Durable completion và guard

- `pnpm check` cuối đạt **175 tests / 25 files**, typecheck và build; baseline 166 tests / 23 files. Completion policy/repository/config tests xác minh ký quyền, resource identity, result schema, locked ordering, exact key replay, minimal receipt và deadline. Status/operator array không được coi là enum string. Numeric guard nhận plain decimal hữu hạn tối đa 20 ký tự, JS/SQL khớp; CASE bảo vệ SQL cast. Regression newline positiveInteger đã qua với policy hiện có, không cần đổi production regex.
- `pnpm test:workflow-completion` đạt trên Gateway/Keycloak/PostgreSQL thật: task và wait cùng commit, restart API khi pending vẫn giữ yêu cầu, generic task decision bị chặn, early transition/inbox không được chạy, IT nhận completion receipt không có workflow data, duplicate key trả receipt cũ, payload khác/actor sai/connector sai bị chặn. Connector callback đồng thời chỉ một kết quả được nhận. Worker thực tế settle wait hai giây và chặn callback muộn.
- Demo cuối: run `64950f04-21cd-4baa-8f5d-c28ba7f5018d`, task `22997921-57aa-491d-bbc0-912fd43c1392`, connector event `e98072e9-8398-42d0-8c21-79b89516332c`. Acceptance cuối xác minh authorized failure evidence và guard SQL với scientific/Infinity/control character/numeric JSON/null. Dữ liệu REST demo giữ; private schema SQL có tên UUID được kiểm tra rồi drop.
- SQL private pool một connection kiểm tra năm completion khác nhau chỉ một thành công, task/run/audit đúng version, failed result, late callback bị từ chối trước timeout settle, reinitialize repository vẫn xử lý deadline lưu bền vững. Callback receipt không cấp quyền đọc wait listing; listing được quyền có failure reason để UI hiển thị.
- Independent review không critical/important finding; targeted 8 tests qua trước evidence closure. Hai giới hạn ghi nhận: read có thể là snapshot cũ khi concurrent completion (mutation vẫn kiểm tra version dưới lock); timeout batch có thể dừng nếu DBA trực tiếp làm lệch task/run mà API hỗ trợ không tạo ra.
- Docker build từng gặp TLS handshake timeout khi lấy metadata Node image, retry thành công; không reset Desktop/volume. Lượt SQL smoke đầu lỗi escape quote trong script eval; sửa sang parameterized status query rồi acceptance qua. Không kết luận đây là lỗi runtime workflow.
- Regression cuối Studio, blocks, Logistics và source workflows đạt: Logistics `a89be6b2-8876-4aa4-ac2f-5ac427f14c2d`, procurement `8083bf8a-b7bf-4f52-a63e-bfd8c37f1dde`, onboarding `dda5b3fe-10c2-4736-800a-768b0853e4e4`. Legacy task/state/outbox/manual retry vẫn hoạt động.
- Không thêm dependency/framework, không sửa upstream hoặc tick Notion/merge/release. Completion tự chuyển trạng thái, không tự chạy action với owner-role snapshot. Adapter nghiệp vụ và Studio UI vẫn cần Hưng/Nhi nối; timeout không bảo đảm hủy side effect bên ngoài.

Hợp đồng: [Workflow completion](workflow-completion.md).

## Workflow blocks và giao việc theo phòng ban

- `pnpm check` cuối đạt **166 tests / 23 files**, typecheck và build. Baseline increment trước 150 tests. RED đã quan sát cho block schema, runtime thiếu module, department catalogue, nested audit payload, step ordinal, malformed transition và chọn người trong phòng ban. Review phát hiện transition null có thể gây 500; validator chuyển sang hai lượt kiểm tra để trả 400.
- `pnpm test:workflow-blocks` chạy thật Keycloak/APISIX/API/PostgreSQL: catalogue block lọc theo role, department API, record → department task → connector request, explicit-person task, task record read đúng người, executions scoped/paged/ordered, replay không thêm side effect, thiếu integrate role rollback, department sai/ambiguous từ chối. Transition thay thế được publish sẵn cho chọn người trong phòng ban: chọn IT cho kho bị chặn; chọn đúng kho thành công trên cùng bản workflow đang chạy.
- Live demo cuối: definition `blocks-15b1bab84b5345eaa25db21ad1cf9065`, workflow `2eb86877-66e3-499e-83ee-8e7510269205`, record `a6208585-0481-4fdb-bee1-daa408da8570`, task IT `dce2e74c-66c1-43cd-bbcb-2047e3d8e840`. Dữ liệu demo giữ lại.
- SQL schema riêng kiểm tra rollback đầy đủ record/task/job/result khi block cuối thất bại; assignee foreign/disabled/missing/wrong-department không được giao; selector chọn từ hai người chỉ nhận người active đúng role/department/tenant, không fallback. Năm transition cùng expectedVersion/pool một connection chỉ một thành công. Replay giữ số row. Lịch sử 105 execution được tạo bằng 21 transition thật và phân trang 100+5, giữ đúng ordinal; 106 department phân trang 100+6. Chỉ schema fixture có tên UUID đã kiểm tra được drop.
- Worker outbox gửi sáu job đến receiver HTTP local với ba connector ID webhook/ngsi-ld/agent; kiểm tra bearer token và Idempotency-Key bằng eventId. Đây là kiểm thử hợp đồng và worker, không phải adapter webhook/broker/LLM thật. Local production-demo outbox chưa cấu hình endpoint vẫn pending.
- Review độc lập spec/quality đạt sau fix, không còn critical/important finding: 45 targeted tests; refinement selector 13 targeted tests. Không thêm dependency/framework, không sửa upstream, không tick Notion hoặc merge/release.
- Regression Studio sau wiring đạt version pinning/replay/paging; Logistics đạt scoped reads và atomic task/state. Smoke workflow nguồn mua sắm/onboarding và durable outbox/manual retry đã qua: procurement `1a632a11-f6f3-4ca7-a2b1-b76a9a868d9a`, onboarding `032dc1e2-5452-4e46-8ad9-f3fe2296d7c4`. Directory tiếp tục là admin snapshot; generic task block chưa tự chuyển trạng thái workflow hoặc cấp workflow read. Chưa có nested department hierarchy hay auto manager selection.

Hợp đồng cho Hưng và Nhi: [Workflow blocks](workflow-blocks.md).

## Engine cấu hình workflow — bản nháp và publish

- Baseline 145 tests / 18 files; sau mở rộng `pnpm check` đạt 150 tests / 21 files, typecheck và build. Validator được kiểm tra RED thiếu module, sau đó RED phát hiện enum field nhận nhầm array; đã sửa. Studio smoke trước triển khai RED 404 ở route draft.
- `pnpm test:workflow-studio` đạt trên Keycloak → APISIX → API → PostgreSQL: role thiết kế, reserved ID, cấu hình sai/graph không tới được, revision conflict, publication đồng thời, catalogue theo tenant, workflow mới dùng latest, workflow cũ giữ v1, replay start v1 sau khi v2 thêm trường bắt buộc, inbox động, history và outbox.
- Isolated PostgreSQL schema kiểm tra hai tenant dùng cùng ID nhưng khác cấu hình, hai save cùng revision chỉ một thành công, hai publication cùng revision trả cùng version; 106 draft phân trang 100+6 không trùng. Khởi tạo lại registry vẫn đọc được v1/v2. Năm create và năm transition đồng thời với pool chỉ một connection chạy thành công, chứng minh resolver không chiếm thêm connection trong transaction. Schema fixture được xóa riêng theo tên UUID đã kiểm tra; dữ liệu doanh nghiệp giữ nguyên.
- Đã restart API và đọc lại hai workflow demo: v1 `8245f3fb-9023-4a66-a6f9-6701908763ad`, v2 `5de3c874-52fc-4ed8-907a-859bd49e7ddf`; definition `studio-a1f50b55553343f0a092a9c58c03205e` vẫn pin đúng phiên bản.
- Regression `pnpm test:logistics` đạt: Order `934e2c56-27eb-4838-b13e-f7c2d02ba08c`, task `b3381295-e75c-4fb6-a186-9792a3d21d0a`; `pnpm test:workflows` đạt procurement, onboarding, file sharing và isolated SQL outbox/manual retry.
- Independent review nhận xét spec/quality đạt, không critical/important finding; reviewer chạy 9 tests về validator, draft routes và workflow routes. Test runtime registry riêng có tên `database-registry.test.ts`; full suite của lượt triển khai đã chạy nó.
- Không thêm dependency, không sửa nguồn NocoBase, không tick Notion hoặc tự merge/release. Custom definition chưa nhận task hook và chưa có canvas/page builder. Block action, webhook, broker và agent mở rộng thuộc increment tiếp theo; outbox pending không phải bằng chứng connector ngoài đã xử lý.

API bàn giao: [Workflow Studio](workflow-studio.md). Local designer `alice` cần `identity:sync-local`; quyền này không tự cấp production.

## Bổ sung backend cho UI Logistics

- `pnpm check`: typecheck, **145 tests / 18 files**, workspace build đạt. Directory có lượt RED REST/action nhận assignee không hợp lệ và route thiếu, rồi GREEN; policy Logistics RED thiếu cấu hình, facade RED 404 trước triển khai, pagination RED thiếu module. Full suite giữ các regression workflow/action/file/bridge cũ.
- `pnpm test:logistics` đã chạy thật Keycloak → APISIX → API → PostgreSQL. Directory dropdown theo role/department và page; REST/action chặn unknown/disabled/foreign assignee; Order draft không lộ cho kho, submit tạo một task, replay giữ taskId; đúng kho mở detail/file, cùng-role peer và org-b bị chặn. Hai receive cùng version chỉ một thành công, workflow và linked task hoàn thành cùng giao dịch; quyết định task riêng bị chặn. Task chung mở đúng record/file, không mở cả đơn vị.
- Pagination acceptance seed 106 workflow/record/task fixture trong SQL, đọc 100 + 6 qua Order/workflow/task/record lists, kiểm tra không trùng ID, peer inbox không lộ. Chỉ fixture có UUID do script tạo được dọn, business demo giữ lại. Directory đã thử limit/offset và literal role/department filter; chưa tải hàng nghìn user thật từ Keycloak.
- Lượt `pnpm test:logistics` cuối chạy riêng đạt exit 0, thêm kiểm tra optional attachment rejected bởi ClamAV và tệp của actor khác bị từ chối khi tạo đơn: order `358e6c6b-587a-4e15-8e38-737e95f51ad5`, linked task `60d9dbb2-dffd-45d2-8aed-1cc880a1e93c`, generic shared record `b43d38d3-8b94-489a-8f7e-c96fd5e21188`. Lượt trước chạy sát workflow smoke gặp 429 ở concurrent receive; không thay rate limit, chạy lại sau cửa sổ 60 giây.
- `test:infra`, `test:foundation`, `test:actions`, `test:record-links`, `test:nocobase:bridge`, `test:workflows` đạt sau wiring. Procurement/onboarding và isolated real SQL outbox/manual retry tiếp tục đạt, chưa gọi webhook/broker thật.
- Directory task review và whole-change review độc lập đều đạt, không finding important. Whole reviewer chạy lại 28 tests về facade/policy/pagination/record links; đọc SQL transaction/permission/lease integration. Directory reviewer chạy lại 64 tests. Các reviewer không tự chạy live acceptance, kết quả live là của lượt triển khai này.
- Local Docker cần archive runtime socket cũ rồi startup bằng launcher hiện có. Directory pnpm process có một lần Windows fail-fast; chạy lại bằng Node và pnpm đều sync thành công. Fixture sales2 mới báo account not fully set up do thiếu email; thêm email local và sync chỉ điền email còn thiếu, không reset mật khẩu. Không kết luận Node/Docker upstream đã hết lỗi.
- Không thêm dependency, không sửa upstream NocoBase, không tick Notion hoặc tự merge/release. Directory là admin snapshot, phải sync sau identity changes; generic task read giữ sau hoàn thành, chưa revoke/reassignment. Order một SKU, nhận việc chưa là xuất kho/giao hàng. UI/proxy NocoBase và broker/webhook vẫn chờ tích hợp.

Hợp đồng đầy đủ: [Logistics UI handoff](logistics-ui-handoff.md), [directory](directory.md).

---

# Verification — 2026-10-12

## Duy — backend workflow giai đoạn 2

- `pnpm check`: typecheck, **120 tests / 12 files** và build đạt. Policy/routes/manual retry/shared evidence đã có lượt test đỏ trước triển khai hoặc sửa; không thêm dependency.
- `pnpm test:infra`, `test:foundation`, `test:actions`, `test:record-links`, `test:nocobase`, `test:nocobase:bridge` chạy lại đạt sau bổ sung workflow/claim đơn vị. Task/action/file cũ tiếp tục hoạt động, NocoBase vẫn kết nối PKCE và giữ token ở server plugin.
- Smoke workflow đã chạy thật hai cấu hình procurement/onboarding qua Keycloak → APISIX → API → PostgreSQL. Kiểm tra version/quyền, tạo/chuyển bước lặp, hai quyết định đồng thời, lý do từ chối, tham chiếu người nhận/đơn vị/vị trí, tệp clean/rejected và participant sharing. Kết quả worker dùng schema SQL riêng và receiver HTTP local: hai delivery cùng eventId, một xử lý hiệu lực; lease/fencing/retry và production job isolation đạt. Chưa gọi broker NGSI-LD/webhook thật.
- Lượt cuối `pnpm test:workflows` đạt, exit 0 sau phục hồi stack: procurement `d73231d2-5284-4a46-b6ab-afcb471889b9`, rejected `0e77148f-68b0-4ade-ba97-6a8340ed4808`, onboarding `d81c3c06-e53b-4f50-bc5a-9719478e1aaf`; controlled receiver event `495f7267-50d3-48e9-9210-340011c64b5f`. Manual retry replay không reset lại attempt budget; key mới reset đúng job failed.
- Lượt baseline đầu lúc tiếp tục bị connection refused vì Docker Engine chưa chạy. `pnpm local:up` phục hồi socket runtime cũ và rebuild/up thành công; không đổi dữ liệu Docker. Lượt smoke workflow chạy sát toàn bộ baseline gặp HTTP 429 do Gateway giới hạn 120 request/phút; cần chạy riêng sau cửa sổ giới hạn, không tăng limit.
- Review độc lập phát hiện hai lỗi important: không cho participant gắn lại evidence đã chia sẻ, và manual retry chưa lưu kết quả idempotent. Đã sửa cùng regression tests; reviewer xác nhận không còn finding important trong phạm vi policy/repository/routes/outbox/identity wiring.
- Sau restart PostgreSQL/API, số lượng và hash toàn row của 6 workflow runs, 28 audit rows, 4 outbox jobs giống trước restart. Keycloak còn connection pool cũ, login đầu trả 500 với log PostgreSQL connection closed. Gateway trả 502 do còn IP API 172.18.0.4 trong khi container/DNS đã là 172.18.0.3. Restart Keycloak/Gateway để nạp lại kết nối trước smoke cuối; đã ghi runbook. Kiểm tra persistence này không thay thế backup/restore hoặc phục hồi production tự động.
- Compose core/NocoBase config, cú pháp seed/smoke và `git diff --check` đạt. Giữ nguyên mọi checkbox Notion theo yêu cầu Duy; không merge hoặc release tự động.

Đối chiếu sáu task backend: tạo/gửi/duyệt/từ chối và nhận/nghiệm thu nằm trong cấu hình + transition policy; bàn giao có scoped references và transaction; outbox có lease/retry/eventId; lịch sử có actor/time/from/to/version; smoke kiểm tra race/replay/role. Các tiêu chí UI và asset hiện trong broker vẫn chờ tích hợp Hưng/Nhi. Xem [hợp đồng workflow](workflow-runtime.md).

## NocoBase action authentication bridge

- `pnpm check`: 76 tests (18 plugin tests), workspace typecheck/build đạt. Plugin CommonJS kiểm tra syntax riêng bằng node --check; không claim có TypeScript typecheck cho plugin runtime JS.
- `pnpm test:nocobase:bridge`: auth NocoBase thật → Keycloak code + S256 PKCE → cookie-bound callback → plugin → Gateway/API → record PostgreSQL đúng Alice/org-a. Thiếu cookie, replay, browser khác và disconnect bị chặn.
- Recreate NocoBase giữ package bằng mount và trạng thái enabled trong DB; smoke metadata/frontend và bridge chạy lại đạt. Không giữ linked token qua restart.
- `pnpm test:actions` và `pnpm test:foundation` tiếp tục đạt.
- Review phát hiện capacity của callback đang trao đổi, disconnect hồi sinh session và dọn token hết hạn bằng request. Đã sửa reservation/cancellation, timer tự dọn; test hồi quy đạt.
- Kết nối tài khoản hai lần đăng nhập, chưa SSO; single-process short-lived session, chưa client block, refresh hoặc production deployment.

## Action runtime

- `pnpm check`: typecheck, 58 tests (20 action tests) và build đạt. Các test action ban đầu thất bại vì route chưa tồn tại, sau triển khai đạt.
- `pnpm test:actions`: gọi qua Keycloak/APISIX, catalog theo quyền, chặn role/scope giả và tạo record/task thật trong PostgreSQL; scope khác không đọc được dữ liệu đã tạo.
- `pnpm test:infra` và `pnpm test:foundation`: các luồng cũ tiếp tục đạt, gồm quyết định đồng thời và ClamAV thật.
- Compose core/NocoBase config, script syntax và git diff whitespace check đạt.
- Reviewer phát hiện schema maxLength và validator UTF-16 không khớp. Action parsers chuyển sang Unicode code points; thêm test biên 200/201 title và 100/101 assignee; reviewer xác nhận không còn finding trong phạm vi review. REST cũ giữ hành vi.
- Docker Desktop gặp lại socket runtime cũ sau khởi động; giữ bản sao hai thư mục runtime và tái tạo đường kết nối, không xóa ổ/volume. Engine 29.2.1 chạy lại, core được rebuild và smoke đạt. Chưa sửa nguyên nhân dài hạn của lỗi Docker.
- Catalog/execute là action runtime đồng bộ đầu tiên; không phải graph engine, workflow hoàn chỉnh, idempotency hoặc SSO NocoBase. Xem `action-runtime.md`.

---

# Verification — 2026-10-12

## Duy — bàn giao nền hôm nay

- `pnpm check`: typecheck cả logistics contract, **96 tests / 9 files** và build đạt. Test liên kết chạy đỏ trước khi hiện thực; ca lookup outage chạy đỏ rồi sửa trả 503.
- `pnpm test:infra`, `test:foundation`, `test:actions`, `test:record-links`, `test:nocobase`, `test:nocobase:bridge` đều đạt trên container thật. Liên kết task/file/action lưu PostgreSQL, decision giữ recordId, metadata/download và ClamAV clean/rejected đạt. Request không có recordId vẫn dùng được qua smoke cũ.
- Unit tests với token RSA thật kiểm tra người khác cùng đơn vị và cùng subject khác đơn vị đều không được liên kết; không ghi dữ liệu hoặc scan khi bị từ chối. Real smoke kiểm tra role denial, missing record, UUID sai; chưa kiểm tra cùng-role cross-scope bằng realm fixture hiện tại.
- `pnpm test:scanner-outage`: scanner thật bị dừng → upload error quarantine → download 409; scanner khởi động lại và healthy.
- Compose core/NocoBase parse hợp lệ; `git diff --check` đạt. Không thêm dependency/runtime version hoặc release.
- Logistics fixture/model/state/role ở `solutions/logistics`; kiểm tra local references, duplicate IDs, organization và state. Chưa provision roles/collections hoặc thực thi workflow logistics.
- Review độc lập: lỗi important về Docker context đã sửa; launcher probe và local:up nhắm desktop-linux rõ ràng. Kiểm tra với DOCKER_CONTEXT không tồn tại vẫn nhận đúng Engine local. Không có finding important ở API.

Tài liệu: [API/payload/giới hạn](phase-one-integration-handoff.md), [logistics](../solutions/logistics/README.md), [Docker recovery](docker-desktop-recovery.md). Hai task Duy còn lại là bàn giao backend; UI, broker/webhook/agent, workflow đa bước và nghiệm thu cả nhóm vẫn chưa hoàn thành.

## Docker — lỗi tái diễn và đường khởi động

Lỗi dockerInference tái hiện sau orderly stop. Hai vòng restart đã phục hồi qua archive runtime socket và Engine 29.2.1 sẵn sàng; bốn volume lattice-dx giữ nguyên. Launcher đã cài cho shortcut Desktop và HKCU Run của máy Duy, có backup bản gốc. Chưa thử Windows reboot/logon; chưa xác nhận lỗi upstream hết. Xem runbook để dùng pnpm docker:start/stop/restart thay đường restart trong tray.

Sau sửa context/guard, thêm một vòng pnpm docker:restart và pnpm local:up đạt. Trước/sau restart: 14 records, 14 tasks, 17 files; 2 task links và 1 file link giữ nguyên. Đây là kiểm tra số lượng/liên kết, không thay thế backup/restore hay đối chiếu toàn nội dung.

---

# Kết quả — 2026-10-11

## Giai đoạn 1 — kiểm chứng thực tế

- `pnpm check`: typecheck, 38 tests và build đạt sau đợt kiểm tra bổ sung.
- Core Docker build/up đạt; Keycloak 26.8.0, APISIX 3.19.0, PostgreSQL 16.13, API chạy thật.
- `pnpm test:infra`: token → Gateway → API → PostgreSQL; quyền ghi, owner và organization scope đạt.
- `pnpm test:foundation`: task tạo/đọc/quyết định lưu PostgreSQL; hai quyết định cùng version chỉ một thành công; đơn vị khác không thấy/duyệt task.
- Upload tệp sạch → ClamAV → clean → download đạt. Mẫu antivirus EICAR vô hại → rejected → download 409. Unit test scanner lỗi → error → download 409.
- Sau restart PostgreSQL/API: counts và hash trạng thái task/nội dung tệp giống trước restart. Kiểm tra này không thay thế thử backup/restore thảm họa.
- NocoBase runtime 2.2.20 xác nhận qua package server trong container. `pnpm test:nocobase`: API metadata và frontend đạt, http://localhost:13000.
- Compose core/NocoBase parse hợp lệ. Hai dịch vụ có database/volume riêng; NocoBase chưa SSO và chưa plugin nhóm.
- Review độc lập không có lỗi critical/important; đã sửa lỗi tên tệp chứa Unicode malformed và thêm regression test.

## Kiểm tra bổ sung qua UI và lỗi biên

- Đăng nhập NocoBase qua trình duyệt bằng fixture local thành công, chuyển đến `/admin`. Trang báo No pages yet vì chưa có app/plugin của nhóm; không coi UI trống là lỗi runtime. Ảnh kiểm chứng local: `output/verification/nocobase-admin.png`.
- Unit tests mới kiểm tra tên tệp chứa đường dẫn/ký tự điều khiển, metadata không lộ content, giới hạn 1 MiB chính xác và đọc task/tệp cần token.
- TCP scanner test kiểm tra framing INSTREAM, kết quả clean/rejected, lỗi daemon và response thiếu terminator; lỗi scanner không được coi là clean.
- `pnpm test:scanner-outage` tắt ClamAV thật, upload tệp thử và xác nhận scanStatus error/download 409; script khởi động lại ClamAV trong finally. Script này gián đoạn scanner local ngắn, không chạy chung với người đang upload.

## Docker Desktop recovery

Daemon lúc đầu không khởi động do socket reparse point bị kẹt ở Docker/run/dockerInference và docker-secrets-engine/engine.sock. Dừng tiến trình Docker, giữ thư mục runtime cũ dưới tên `*-stale-20261011*`, tái tạo đường kết nối và khởi động lại. Giữ nội dung không phải socket của thư mục Secrets Engine. Không reset factory, xóa ổ VHD hay volume. Engine sau sửa trả phiên bản 29.2.1 và chạy các container.

Lỗi tương tự được báo ở https://github.com/docker/desktop-feedback/issues/460 . Nếu tái diễn cần xử lý vòng đời socket/phiên bản Windows–Docker; chưa kết luận do chuyển ổ dữ liệu.

## Giới hạn còn lại

Tại mốc 11/10 API task nền chưa liên kết UC1/recordId; recordId đã bổ sung ngày 12/10. Directory assignee, outbox và workflow đa bước vẫn chưa có. Tệp tối đa 1 MiB trong PostgreSQL bytea, chưa object storage hay quét lại nền. UI/plugin của Hưng và broker/webhook/agent của Nhi chưa tích hợp. Chưa nghiệm thu toàn bộ giai đoạn 1; chưa kiểm toán đủ license upstream/dependency và chưa đạt chứng nhận an toàn nào.

---

# Kết quả cũ — 2026-10-06

## Đã kiểm chứng ở máy phát triển

- `pnpm install --frozen-lockfile`: thành công.
- `pnpm check`: typecheck, 14 tests và build thành công.
- Kiểm thử token dùng RSA JWT thật: thiếu token, sai issuer/audience, thiếu quyền ghi, owner isolation, tiêu đề trống.
- Luồng API → demo worker được kiểm thử qua HTTP thật.
- `docker compose -f infra/compose/core.yml config --quiet`: hợp lệ.
- `node --check scripts/smoke-core.mjs`: cú pháp hợp lệ.
- Working tree upstream NocoBase sạch; upstream, .env và build output được ignore.

## Chưa kiểm chứng

Docker Engine không phản hồi ở máy trong lượt triển khai này, dù Docker Desktop đã được gọi khởi động. Chưa chạy Docker build/pull/up, truy vấn PostgreSQL thật, Keycloak realm import, xác thực APISIX hoặc restart persistence. Test records dùng repository trong bộ nhớ và JWKS local, không thay thế smoke container.

Chạy `pnpm infra:up` và `pnpm test:infra` khi Docker Engine sẵn sàng. Sau đó thử restart stack và truy vấn lại dữ liệu. Cập nhật tài liệu này bằng kết quả thực tế trước release.
