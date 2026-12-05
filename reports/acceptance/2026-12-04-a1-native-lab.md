# A1 acceptance - 2026-12-04

Tested commit: d0755c3fd2f0d5aac09535073b151f880e060da2
Docker project: lattice-native-clean-2311ce069062
Origin: http://localhost:13014
Organization: native-ui-lab
Docker Engine: 27.2.0. Compose: 2.29.2-desktop.2.

## Native runtime

- Initial clean-install reached host-bootstrapped, then timed out on public health.
  The original report remains FAIL. Recovery and checks below ran on the same lab.
- NocoBase 2.2.50. Registry confirmed 7/7 enabled. All seven package versions
  read inside the running container were 0.4.2.
- Plugins under @latticedx: plugin-action-bridge, plugin-lattice-foundation,
  plugin-enterprise-auth, plugin-dxos-para, plugin-dxos-blocks,
  plugin-dxos-studio, plugin-dxos-ai.
- Upgrade succeeded. All 59 expected source migrations were present in PostgreSQL.
- Native foundation acceptance: PASS (8 checks). Native documents: PASS (25 checks).
- UI fixture: CREATED. Page /admin/nativeuilab333ff2b22b. Workflow 401333670445056.
- API login succeeded: native.lab.employee (ldx_employee),
  native.lab.manager (ldx_manager), native.lab.worker (ldx_warehouse).

## UC2 connectivity

| Caller | Destination | Result |
|---|---|---|
| Windows | Orion :1026/version, n8n :5678/healthz, 9Router :20128/api/health | All HTTP 200; router ok=true |
| Lab NocoBase | http://lattice-dx-orion-ld-1:1026/version | HTTP 200 |
| Lab NocoBase | http://lattice-dx-n8n-1:5678/healthz | HTTP 200 |
| n8n | http://uc2-native-2311ce069062/api/app:getLang | HTTP 200 |
| n8n | http://model-router:20128/api/health | HTTP 200 |

Lab NocoBase joined lattice-dx_default with alias uc2-native-2311ce069062.
Recheck the alias after container recreation. Webhook delivery, live combo
inference and incident approval/closure require separate UC2 evidence.
