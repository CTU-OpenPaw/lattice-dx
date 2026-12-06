# `@latticedx/plugin-enterprise-auth` (Enterprise Login — Keycloak Primary SSO)

NocoBase `2.2.50` SDK extension (`v0.4.2`, `Apache-2.0`, `sdkProvidedByHost: true`): **Keycloak `26.8.2` Primary Enterprise SSO** via OIDC Authorization Code + PKCE (`S256`), Valkey `8.1` session cache, Backchannel Logout, anti-escalation group-to-role sync, and explicit native user mapping. Zero account/role auto-escalation at login. No upstream commercial plugin code included.

## Deployment & Configuration
- Environment variables: `DX_NATIVE_AUTH_ISSUER`, `DX_NATIVE_AUTH_ORIGIN`, `DX_NATIVE_AUTH_CLIENT_ID`; optional `DX_NATIVE_AUTH_INTERNAL_ISSUER` for local Docker Keycloak networking.
- Requires a public OIDC client, exact redirect URI `<origin>/api/enterpriseAuth:callback`, and PKCE `S256`. Enforce HTTPS outside loopback.
- Enable the plugin, configure the `lattice-keycloak` authenticator in native Authentication settings, and map Keycloak subjects to active native users under **Authentication -> Enterprise identity mappings** (`/admin/settings/auth/enterprise-mappings`).
- Supports Keycloak as the **primary enterprise SSO login** (`autoRedirect: true` with custom LatticeDX Keycloak login theme in `infra/keycloak/themes/lattice-dx/`, corner `Keycloak` pill switcher, `/signin?local=1` break-glass fallback, `2.5s` IdP reachability probe to `enterpriseError=idp_unavailable`, and OIDC `end_session_endpoint` RP-initiated sign-out).
- Use shared host cache/lock (Valkey `8.1` / Redis-compatible) when running multi-process deployments.

## Licensing & Verification
- Extension source: `Apache-2.0` ([`LICENSE`](LICENSE)); host NocoBase is separately licensed. Bundled `openid-client`, `oauth4webapi`, and `jose` retain their `MIT` notices in `node_modules` and `package-lock.json`.
- Tests: `node --test plugins/nocobase/plugin-enterprise-auth/tests/*.test.cjs`
- Build: `node plugins/nocobase/plugin-enterprise-auth/build.mjs`
