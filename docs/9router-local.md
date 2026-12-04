# Reproducible local 9Router setup

Owner: Integration, Data & AI. This extends UC2, not the native workflow authority.

## Upstream and prerequisites

- Source: https://github.com/decolua/9router
- Docker: https://github.com/decolua/9router/blob/master/DOCKER.md
- Environment contract: https://github.com/decolua/9router/blob/master/.env.example
- Upstream license: MIT. Preserve its copyright/license; LatticeDX setup code is Apache-2.0.
- Node 24, Docker Desktop Linux context `desktop-linux`, Compose v2, free port 20128.
- Run commands from the LatticeDX repository root.

The image is reproducible by digest; provider availability, quota and responses are
not. Each operator supplies an authorized provider connection. No provider account,
OAuth token or populated router database is shipped. The old model alias in
`entity-bridge-agent-readiness.md` is historical; native UC2 requests `combo`.

## First maintainer: select the image

The initial `infra/config/9router/image.lock.json` has `image: null`. Startup refuses
an unpinned image. Resolve an actual digest before handing off to another clone:

```powershell
node .\scripts\9router.mjs init --image=decolua/9router:latest --data-dir=E:/Docker/LatticeDX/9router
```

`latest` is only the explicit bootstrap selection. The script pulls and records
the resolved digest and available version label in the non-secret image lock.
Review and commit the lock after acceptance. Use a team-verified version tag
instead when known; this is not claimed to be Duy's previous router version.
An unchanged version label does not replace the digest as the runtime identity.

Initialization creates four random local secrets in ignored `.env.9router` and
does not print them. The data directory must be empty. Without `--data-dir`, data
goes into ignored `output/9router/data` under this repository.

## New clone after the lock is committed

```powershell
node .\scripts\9router.mjs init --data-dir=E:/Docker/LatticeDX/9router
node .\scripts\9router.mjs up
node .\scripts\9router.mjs status
```

`init` uses the committed digest and generates the operator's own secrets. `up`
starts only project `lattice-dx-ai`, service `model-router`, waits for `/api/health`
to return `{ok:true}`, and binds the dashboard to `127.0.0.1:20128`. Data persists
at `/app/data` via the chosen host directory. File values override inherited
Compose variables; image/env disagreement is rejected before startup.

Open http://localhost:20128/dashboard. Read `DX_9ROUTER_INITIAL_PASSWORD` locally
in `.env.9router` using your editor, and complete any first-login setup of the
pinned version. Do not paste the file into chat/screenshots. This password is
not a model endpoint key. API-key enforcement is enabled in the Compose config.

## Provider, combo and endpoint key

1. In Providers, connect an account/provider you are authorized to use. Its
   credentials stay in the local router data directory.
2. Confirm an available chat model works using the provider test controls.
3. In Combos, create a chat/LLM combo named exactly `combo` and add that model.
   Record its member IDs and order. A combo is not created automatically.
4. In Endpoint/API-key settings, create a dedicated LatticeDX endpoint key.
   Restrict it to `combo` if the pinned version supports this.
5. Disable optional prompt rewriting (for example Caveman/Ponytail), external
   compression and cloud sync for the incident acceptance unless separately
   accepted. Keep full request logging off.

UI details vary with the chosen version; record unsupported settings as limits.
Do not export the credential database as a fixture. Keep provider keys, router
endpoint keys and the dashboard password distinct.

If `.env.agent` does not exist, copy `infra/config/9router/agent.env.example` to it.
Otherwise edit the existing file without overwriting unrelated values. Set
`AGENT_API_KEY` to the **router endpoint key**, `AGENT_MODEL=combo` and
`AGENT_BASE_URL=http://localhost:20128/v1`.

```powershell
node .\scripts\9router.mjs check
```

Expected: `routerHealth:true`, `comboListed:true`, `liveCompletionTested:false`.
Model listing does not prove provider access. After installing the repository's
locked workspace dependencies, run the existing bounded provider smoke:

```powershell
node --env-file=.env.agent --import tsx .\scripts\smoke-agent-provider.mjs
```

This sends synthetic fixture evidence to the provider and may use quota. Require
`PASS real provider synthetic incident proposal`, requested model `combo` and a
resolved model. It does not certify documents, prompt injection, native jobs,
n8n, UI approval or recovery. Do not replace a failed model call with a canned
answer and record it as live acceptance.

## Connect existing n8n and a native lab

After `up` creates the `lattice-dx-ai` network, attach these containers once:

```powershell
docker --context desktop-linux network connect --alias uc2-n8n lattice-dx-ai lattice-dx-n8n-1
docker --context desktop-linux network connect --alias uc2-native lattice-dx-ai lattice-native-clean-6446234d6c20-nocobase-1
```

Substitute the actual lab name on another machine. These commands do not restart,
reseed or rebuild n8n/NocoBase. If already connected, inspect the network instead
of deleting it. Attach again after those containers are recreated: manual network
attachments are not saved in their existing Compose files. Do not attach two
native labs with the same alias. Router networking is Compose-managed.

| Caller | Target | Address for this layout |
| --- | --- | --- |
| Windows CLI/browser | Router | `http://localhost:20128/v1` / `/dashboard` |
| n8n model node | Router | `http://model-router:20128/v1/chat/completions` |
| n8n native tool nodes | Native lab | `http://uc2-native/api/latticeIntegrations:...` |
| Native inbox workflow | n8n | `http://uc2-n8n:5678/webhook/latticedx/uc2/observation` |
| Windows replay command | n8n | `http://localhost:5678/webhook/latticedx/uc2/observation` |

Import `infra/config/n8n/uc2-observation-review.json` while disabled. Change every
native tool URL, including `proposalReceipt`, from `http://nocobase` to
`http://uc2-native`. Keep model `combo`. Configure Header Auth credentials:

| Credential | Header | Private value |
| --- | --- | --- |
| LatticeDX UC2 Webhook | `X-Lattice-UC2-Key` | Separate random webhook secret |
| LatticeDX UC2 Native Agent | `Authorization` | `Bearer <native business-user token>` |
| LatticeDX UC2 Model | `Authorization` | `Bearer <router endpoint key>` |

The sensor worker uses a separate native **connector** token. Do not use root or
provider credentials as the native agent. Follow `native-integration-tools.md`
to install/enable inbox and review workflows once, after checking assignees.
The router setup does not publish workflows or create native users/tasks.

## Operation, recovery and handoff

```powershell
node .\scripts\9router.mjs stop
node .\scripts\9router.mjs up
```

Do not run `init` to repair an existing installation. It refuses existing env or
non-empty data, preventing accidental credential regeneration. Restore original
secrets from private backup if the env file is lost. For consistent backup, stop
the router, privately copy the complete data directory and `.env.9router`, then
start again. This backup procedure has not yet been restore-rehearsed.
No automatic image update command is provided: back up and review lock/env
changes separately. A digest prevents drift, not application bugs.

After recovery, replay the same accepted inbox ID using
`configure-uc2-inbox-workflow.mjs --replay=INBOX_ID`, following
`native-integration-tools.md`; do not replace the ID to hide a failed delivery.

Commit setup code, Compose, examples, guide and the resolved lock. Never commit
`.env.9router`, `.env.agent`, databases, provider exports or secret-bearing
n8n/native workflow exports. For custom in-repo data locations, add that path
to `.git/info/exclude` before use; default `output/` is already ignored.

Acceptance records must include the LatticeDX commit, router digest/version,
combo members, requested/resolved model, health/model-list/live-smoke results,
native/n8n versions, inbox/proposal/task IDs, replay/failure checks and limits.
Human acknowledgement is not approval to execute an incident resolution.

## Offline verification and remaining live checks

```powershell
node --check .\scripts\9router.mjs
node --test .\scripts\tests\9router.test.mjs
git diff --check
```

Tests use fake Docker metadata/HTTP responses for digest locking, secret guards,
fixed endpoints, missing combo, bounded responses and error redaction. Actual
image pull, Compose startup, provider login, combo completion, n8n and restore
are separate machine-side acceptance steps. The image lock is initially pending.
