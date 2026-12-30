## [Unreleased]

### Changed

- Node HTTP transport refuses to start when CONDUIT_S2S_SECRET is shorter than 32 characters.
- Require a valid X-Gateway-S2S header on the Cloudflare Workers /mcp route by default; refuse requests when CONDUIT_S2S_SECRET is unset unless MCP_ALLOW_INSECURE_DEV=1. Restrict CORS: no Access-Control-Allow-Origin by default, optional CORS_ALLOWED_ORIGINS allowlist. README: corrected Workers notes, added Deployment models.

### Added

- **Read-only `patches` domain.** Four tools over NinjaOne's patch reports, which
  `@wyre-ai/node-ninjaone` does not implement. Each tool reads the fleet-wide
  report, or one device's report when `device_id` is given:
  `ninjaone_patches_os_list` (`GET /v2/queries/os-patches`,
  `GET /v2/device/{id}/os-patches`), `ninjaone_patches_software_list`
  (`GET /v2/queries/software-patches`, `GET /v2/device/{id}/software-patches`),
  `ninjaone_patches_os_installs_list` (`GET /v2/queries/os-patch-installs`,
  `GET /v2/device/{id}/os-patch-installs`) and
  `ninjaone_patches_software_installs_list`
  (`GET /v2/queries/software-patch-installs`,
  `GET /v2/device/{id}/software-patch-installs`). Fleet-wide reports are paged
  with `cursor`/`hasMore`. `organization_id` sends `df=org=<id>` and also checks
  rows against the organization's device list. `installed_after` /
  `installed_before` take a strict ISO-8601 date or date-time and are sent as
  Unix epoch seconds. A response in an unexpected shape is returned as an
  error rather than as zero patches. The `monitoring` scope is enough. Patch
  scan/apply are not exposed.
- **Six ticketing discovery tools.** `ninjaone_tickets_forms_list` and
  `ninjaone_tickets_form_get` (`GET /api/v2/ticketing/ticket-form[/{id}]`),
  `ninjaone_tickets_statuses_list` (`GET /api/v2/ticketing/statuses`),
  `ninjaone_tickets_attributes_list` (`GET /api/v2/ticketing/attributes`),
  `ninjaone_tickets_contacts_list` (`GET /api/v2/ticketing/contact/contacts`) and
  `ninjaone_tickets_users_list` (`GET /api/v2/ticketing/app-user-contact`). Ticket
  forms, statuses and custom fields are configured per tenant, so without these
  the IDs `ninjaone_tickets_create` and `ninjaone_tickets_update` require could
  only be guessed or read out of the web UI.
  Adapted from work by @N3bDev in N3bDev/ninjaone-mcp.
- **`ninjaone_tickets_create` and `ninjaone_tickets_update` now cover the whole
  documented ticket body**: `severity`, `type`, `requester_uid`, `assignee_id`,
  `location_id`, `tags`, `attributes` (custom field values) and `version` for
  optimistic locking.
- **`ninjaone_tickets_comments` accepts a `type` filter** over the documented
  log-entry types (`DESCRIPTION`, `COMMENT`, `CONDITION`, `SAVE`, `DELETE`,
  `PRODUCT`, `INFO`), so `type=COMMENT` returns just the conversation instead of
  the full activity feed.

### Security


- Upgrade busybox in the container image to 1.38.0-r13 or later (`apk upgrade --no-cache busybox busybox-binsh` in the runtime stage). This clears CVE-2026-124747 (high), CVE-2026-38753 and CVE-2026-38755 (medium), and CVE-2025-60876 (low), which the `node:26-alpine` base still ships as busybox 1.38.0-r9.
- Bump vite to 8.4.3 (via lockfile refresh) to fix CVE-2026-140097 / GHSA-p4f5-76q4-ffq7 in the dev server (WYREAI-2194).
- **Refresh the lockfile to clear every known advisory in the production
  dependency graph.** `npm audit --omit=dev` now reports none (it reported 3
  high-severity packages). Lockfile only, within the declared ranges: `@modelcontextprotocol/server`
  2.3.1 (GHSA-jm63-cq47-j5jp, shared transport or server instances delivered
  one HTTP client's messages to another; GHSA-46jr-4wx8-v453; GHSA-rvq5-wwqv-78pq),
  `@modelcontextprotocol/core` 2.3.1 (one copy instead of two),
  `@modelcontextprotocol/node` 2.1.1, `@hono/node-server` 1.19.17 and `hono`
  4.13.13.

### Fixed

- **The `patch-gaps` prompt asked for data no tool returned.** It told the model
  to "filter for devices that have pending or failed critical/important
  patches", but no tool exposed patch data, so the model could only invent the
  answer. The prompt now names the `ninjaone_patches_*` tools step by step,
  tells the model to follow `cursor` until `hasMore` is false before counting
  or calling a device stale, gives the 30-day window as a date from the server
  clock, reads the OS and software patch reports without a severity or impact
  filter and classifies each row by its own field (an unrecognised filter can
  come back empty), builds the device inventory from
  `ninjaone_organizations_devices` per organization instead of
  `ninjaone_devices_list` (which can narrow to one organization), stops and asks
  for a verified organization id when a named organization cannot be resolved
  from a complete `ninjaone_organizations_list` page, counts a device as
  compliant only when every category was read in full for the same scope, lists REJECTED software patches separately instead of counting them as missing, drops an OS or software install failure when a later successful install of the same patch exists for the same device, reads the organization device list before a fleet-wide patch report page so a failed lookup cannot consume a page, anchors the compliance denominator on the step 1 device snapshot and marks devices unknown when a later inventory read differs, and
  says to report tool errors instead of estimating counts. A new test fails
  if any prompt names a tool this server does not serve.
- **`ninjaone_patches_os_installs_list` rejects a `status` outside its enum.**
  `status` is advertised as `FAILED` or `INSTALLED`, but any non-empty string was
  sent to NinjaOne. A value outside that list now returns an error naming the
  allowed values before any request is made. Filters that declare no enum are
  unchanged.

- **The HTTP transport no longer exits on a malformed request (WYREAI-741).** The request
  target was parsed against the client-supplied `Host` header, and a value that does not parse
  (or a target such as `//`) threw inside the request listener before authentication. The
  target is now parsed against a fixed base, so `Host` is no longer consulted, and a target
  that still cannot be parsed gets a `400` JSON response while the server keeps running.

- **Accept the Japan (`jp`) NinjaOne instance.** `NINJAONE_REGION` / `X-Ninja-Region` now recognize `jp` (`https://jp.ninjarmm.com`) alongside `us`, `us2`, `eu`, `oc`, `ca`, and `fed`. The client is still constructed with an explicit `baseUrl`, so this does not depend on a new `@wyre-ai/node-ninjaone` release.

- **Cloudflare Workers `/mcp` returned HTTP 500 on every request.** `bindServerRef`
  called `AsyncLocalStorage.enterWith()`, which workerd's `node:async_hooks`
  does not implement (`asyncLocalStorage.enterWith() is not implemented`).
  Server construction threw inside `createMcpServer` before `initialize` or
  `tools/list` could run. Handlers are now bound with `AsyncLocalStorage.run()`
  (supported on workerd), including across `await` inside tool handlers.
  Gateway mode does not fall back to a shared module-level server.
  (#103)
- **`ninjaone_organizations_devices` ignored `device_class`.** The tool
  accepted the filter and logged it, then called
  `GET /v2/organization/{id}/devices` with only `pageSize`. `device_class`
  is now sent upstream as `df=class=<NodeClass>`, the same expression
  `ninjaone_devices_list` uses on `GET /v2/devices`. A named `nodeClass`
  query parameter is ignored, so sending the name alone still returned
  other classes (a `MAC` request for organization 9 came back as
  `WINDOWS_SERVER`). The published organization-devices operation only
  documents `pageSize` and `after`, so the page is still filtered by class
  and online in case `df` is ignored there too. The same `df` is sent when
  `ninjaone_devices_list` is scoped to an organization.
  The `device_class` enum on both tools now matches NinjaOne node classes
  (`LINUX`, `VMWARE_VM`, and `NMS` were never valid; Linux, VMware, and
  network devices use `LINUX_WORKSTATION` / `LINUX_SERVER`,
  `VMWARE_VM_HOST` / `VMWARE_VM_GUEST`, and the `NMS_*` classes). The
  response is `{ devices, count, hasMore, cursor }` instead of a bare
  array. NinjaOne does not return a total or a next-page token; `hasMore`
  is true when the page is full, and `cursor` is the last device id to
  pass back. `count` is matches in this page, which can be smaller than
  the page when a filter is set and `hasMore` is still true.
- **`ninjaone_tickets_boards_list` requested a path NinjaOne does not serve.**
  The SDK's `listBoards()` calls `GET /api/v2/ticketing/trigger/board`; the
  documented endpoint is the plural `GET /api/v2/ticketing/trigger/boards`. The
  resulting 404 was being reported as "some tenants don't expose this endpoint"
  and callers were told to read board IDs out of the web UI — it failed on every
  tenant. The tool now calls the documented path, so board discovery works and
  `ninjaone_tickets_list`'s required `board_id` is actually discoverable.
  Adapted from work by @N3bDev in N3bDev/ninjaone-mcp.
- **`ninjaone_tickets_create` sent field names NinjaOne rejects.** It posted
  `organizationId`, `deviceId` and a plain-string `description`, where the
  documented `NewTicket` body requires `clientId`, `nodeId`, a
  `NewTicketLogEntry` object for `description`, and a `ticketFormId` that was
  never sent at all. `ticket_form_id` is now required and the body is built to
  the published schema.
- **`ninjaone_tickets_update` sent an assignee field that does not exist.** It
  mapped `assignee_id` to `assigneeUid` as a string; NinjaOne's `UpdateTicket`
  takes a numeric `assignedAppUserId`. It also no longer accepts a
  `description`: the ticket PUT "does not accept comments", so a description
  there was silently dropped by the API — use `ninjaone_tickets_add_comment`.
- **`priority` offered a value NinjaOne rejects.** `CRITICAL` was listed as a
  priority; the documented priorities are `NONE`, `LOW`, `MEDIUM`, `HIGH`, and
  `CRITICAL` is a `severity`. `type` gained the five documented values it was
  missing (`CHANGE_REQUEST`, `SERVICE_REQUEST`, `PROJECT`, `APPOINTMENT`,
  `MISCELLANEOUS`).
- **`status` was a hardcoded four-value enum** (`OPEN`/`IN_PROGRESS`/`WAITING`/
  `CLOSED`) on list, create and update. Statuses are per-tenant IDs, so the enum
  made every tenant with custom statuses unreachable. It is now free-form, with
  `ninjaone_tickets_statuses_list` to discover the real values.
- **`ninjaone_status` and the unknown-tool error advised calling
  `ninjaone_navigate` to discover tools without qualification.** Conduit
  suppresses `*_navigate` / `*_back` at the gateway (tier filtering lives in
  the grant resolver, which the container cannot see) and replaces them with
  `conduit__my_access`, so that advice pointed callers behind the gateway at
  a tool that returns method-not-found. Both strings now point to
  `conduit__my_access` for gateway callers and keep `ninjaone_navigate` as
  the standalone-mode discovery path. The tool itself is unchanged.
  (WYRE-AI/conduit#1236)
- **A monitoring-only API app could not authenticate at all.** The server never
  passed an explicit scope list to the SDK, so every token request fell through
  to the SDK default of `["monitoring", "management"]` and asked for
  `scope=monitoring management`. NinjaOne rejects a client_credentials request
  naming a scope the app was never granted (`400 invalid_scope`) rather than
  narrowing the grant, so an app scoped to monitoring only failed at the token
  exchange — before any tool logic ran. Every tool call failed with
  `Failed to acquire token: 400`, including pure reads that need nothing beyond
  monitoring, and the only apparent workaround was to over-grant `management`.
  Scopes are now configurable via `NINJAONE_SCOPES` (or the `X-Ninja-Scopes`
  header in gateway mode); the default is unchanged, so existing deployments
  behave exactly as before.
- **Tool errors dropped the upstream response body.** The tool-call handler
  reported only `error.message`, discarding the `NinjaOneError.response` payload
  that the SDK had already captured. An OAuth failure therefore read as a bare
  `Failed to acquire token: 400 Bad Request` with the one diagnostic word —
  `invalid_scope` — thrown away. The body is now appended, and an
  `invalid_scope` rejection additionally explains how to fix it.
- **A bad token exchange (scope mismatch, revoked credentials, etc.) surfaced
  on every tool call instead of at boot.** The HTTP transport now makes one
  authenticated request at startup (env mode only — gateway mode has no static
  credentials to check until a request supplies them via headers) and exits
  loudly with the upstream response body if it fails, so a misconfigured
  deployment reads as "server won't start, here's why" in the container logs
  instead of "every tool mysteriously errors."
- **The Docker healthcheck has never passed for IPv4-only deployments.** It
  probed `http://localhost:8080/health`, but inside the container `localhost`
  resolves to `::1` while the server binds `MCP_HTTP_HOST=0.0.0.0`
  (IPv4-only), so `wget` got connection refused and the container reported
  unhealthy indefinitely even though the endpoint itself was fine — breaking
  `depends_on: condition: service_healthy` for anyone sequencing startup on
  it. The probe also hardcoded port 8080 while `MCP_HTTP_PORT` is
  configurable, so changing the port landed in the same permanently-unhealthy
  state. Both the Dockerfile `HEALTHCHECK` and `docker-compose.yml` now probe
  `127.0.0.1` on `MCP_HTTP_PORT` (default `8080`). Compose writes `$$` so it
  does not substitute the host's port before the container shell reads
  `MCP_HTTP_PORT`.

### Security

- **Ticketing discovery calls no longer log query values.** `searchCriteria` on
  `ninjaone_tickets_users_list` can be a person's name or email. The ticketing
  GET log records the path and parameter names only.
- **Fixed a cross-tenant credential leak in gateway mode.** Gateway mode
  previously stored per-request vendor credentials/client on module-level
  mutable singletons (`_clientOverride`, `_credentialOverrides` in
  `src/utils/client.ts`), set at the top of the `CallToolRequestSchema`
  handler and cleared in a `finally` block. Real `await` gaps between set and
  clear (dispatch into any of the 4 domain handlers, each of which awaits
  network I/O) meant a concurrent request from a different tenant could
  observe another tenant's vendor client/credentials. Replaced both
  singletons with `AsyncLocalStorage`-scoped storage (`runWithCredentials()`)
  — each gateway request now runs inside its own isolated async context, so
  `getCredentials()` / `getClient()` always resolve that request's own
  credentials regardless of how requests interleave. No shared mutable state
  remains in the gateway code path; the 4 domain handler files
  (`devices.ts`, `organizations.ts`, `alerts.ts`, `tickets.ts`) are
  unchanged.

### Added

- **Interactive alert card via MCP Apps (SEP-1865).** A new `ninjaone_alerts_get`
  tool fetches a single alert by UID, and its results render as an interactive
  card in MCP Apps hosts (Claude Desktop/web, and other hosts advertising the
  `io.modelcontextprotocol/ui` extension), instead of a wall of JSON. The card
  shows the alert title (subject/source), severity, status, device and
  organization (label-resolved server-side via the existing `devices.get` /
  `organizations.get` lookups), source type, timestamp, and message — and
  includes a working "Reset alert" round-trip that calls the existing
  `ninjaone_alerts_reset` tool from inside the card. Non-App hosts are
  unaffected: the tool's JSON payload is the raw alert plus a new `_card` field.
  - The two renderable tools (`ninjaone_alerts_get`, `ninjaone_alerts_reset`)
    advertise the UI via `_meta` (`ui/resourceUri`, plus the nested
    `ui.resourceUri` form) pointing at a new `ui://ninjaone/alert-card.html`
    resource served as `text/html;profile=mcp-app`. The server now declares the
    `resources` capability and answers `resources/list` / `resources/read` for
    the card.
  - The card is **neutral by default** and brandable via `window.__BRAND__`
    injection or `MCP_BRAND_*` environment variables (`MCP_BRAND_NAME`,
    `MCP_BRAND_LOGO_URL`, `MCP_BRAND_PRIMARY_COLOR`, `MCP_BRAND_ACCENT_COLOR`,
    `MCP_BRAND_BG`, `MCP_BRAND_TEXT`), applied at serve time by replacing the
    card's `BRAND_INJECT` marker. No branding configured = the HTML is served
    unchanged and the card renders with no brand identity.
  - The card HTML is a self-contained vite single-file bundle embedded at build
    time (`src/generated/alert-card-html.ts`, committed), so it serves
    identically from stdio, Node HTTP, and the fs-less Cloudflare Workers
    runtime. Rebuild with `npm run build:ui`; plain `npm run build` and CI do
    not need vite.

### Changed

- **Migrated from `@modelcontextprotocol/sdk` v1 (1.29.0) to the v2 beta SDK**
  (`@modelcontextprotocol/server` + `@modelcontextprotocol/node`,
  2.0.0-beta.5) with **dual-era serving**: one endpoint now serves both
  legacy 2025-era clients (classic `initialize` handshake) and modern
  2026-07-28 envelope clients.
  - All entrypoints consume the one shared server factory (`mcp-server.ts`):
    stdio serves via `serveStdio`, Node HTTP via `createMcpHandler` +
    `toNodeHandler`, and the Cloudflare Worker via the same
    `createMcpHandler`. Legacy traffic is served with `legacy: 'stateless'`
    (a fresh server instance per request — the same stateless idiom this
    server already used), so existing clients keep working unchanged.
  - The gateway credential-header contract is unchanged: `X-Ninja-Client-ID`,
    `X-Ninja-Client-Secret`, and optional `X-Ninja-Region` are still read per
    request in gateway mode (missing headers still answer 401 with the same
    body), and the tool surface served by `tools/list` is identical (25 tools,
    same names, same input schemas, same `_meta`).
  - Wire note: responses to legacy-era POSTs are now delivered as SSE
    (`text/event-stream`) instead of a single JSON body. Both encodings are
    part of the streamable-HTTP transport spec and every conformant client
    accepts both (clients already send `Accept: application/json,
    text/event-stream`); legacy-era GET/DELETE session operations now answer
    405, as stateless serving always implied.
  - A dual-era smoke test (`scripts/smoke-dual-era.mjs`) proves both eras
    against the built server: a hand-crafted 2025-03-26 JSON-RPC client and a
    v2 `@modelcontextprotocol/client` StreamableHTTP client both list the
    same 25 tools.
- **Breaking:** `ninjaone_tickets_list` now requires `board_id` instead of
  silently falling back to board 1 ([#54](https://github.com/wyre-technology/ninjaone-mcp/issues/54)).
  Board IDs are tenant-specific — on multi-board tenants the old fallback could
  return a near-empty queue (1 ticket instead of ~1,400 in the reported case)
  with no indication anything was wrong. Omitting `board_id` now returns an
  actionable error pointing at `ninjaone_tickets_boards_list`.
- `ninjaone_tickets_boards_list` now returns actionable guidance when the
  underlying endpoint (`GET /api/v2/ticketing/trigger/board`) responds 404,
  which some tenants do — including how to find a board ID via the NinjaOne
  web UI instead of a bare "Resource not found" error.
- Release images are now signed with cosign keyless signing (Sigstore, GitHub OIDC), by digest. The release workflow pin moves to `WYRE-AI/reusable-workflows@4c8ca03`, and the caller grants `actions: read` where it was missing. See "Verifying the image" in the README.

### Fixed

- An unresolved MCPB/DXT config placeholder in `NINJAONE_REGION` (e.g. the
  literal `${user_config.ninjaone_region}` that Claude Desktop injects when the
  optional region field is left blank) no longer makes `getCredentials()` return
  `null` — which surfaced as "No API credentials provided" on **every** tool call
  and misdirected users to their (correct) credentials. A blank, whitespace, or
  placeholder region now falls back to `us`, aligning the stdio env path with the
  already-graceful gateway-header and Worker paths (`isValidRegion(x) ? x : "us"`).
  Mirrors itglue-mcp #73.
- `ninjaone_tickets_list` no longer throws a generic `Bad request` when a
  `status`, `organization_id`, or `device_id` filter is supplied
  ([#61](https://github.com/wyre-technology/ninjaone-mcp/issues/61),
  [#60](https://github.com/wyre-technology/ninjaone-mcp/issues/60)). NinjaOne's
  board-run endpoint cannot filter tickets by those fields server-side (the SDK
  sent a filter body the API rejects, and the 400 was indistinguishable from an
  auth failure — a silent-failure that reported *zero* open tickets across live
  client accounts). The handler now fetches the board page **without** those
  filters and matches them client-side (status against each ticket's status
  display name, organization against `clientId`, device against `nodeId`). The
  response separates `count` (matches in this page) from `scanned` and includes
  `hasMore`/`cursor`, so a single page's matches can never be mistaken for a
  board-wide total.
- `ninjaone_devices_list` now filters by `organization_id` reliably
  ([#60](https://github.com/wyre-technology/ninjaone-mcp/issues/60)). The general
  `GET /v2/devices` device filter (`df=org=<id>`) is silently dropped by NinjaOne
  often enough to be unusable — a dropped filter returned the entire fleet — so an
  organization-scoped query now routes through the dedicated
  `GET /v2/organization/{id}/devices` endpoint, which scopes by org through the
  URL path and can't be ignored. `device_class`/`online` are applied client-side
  on that path (it has no `df` support), and pagination (`hasMore`/`cursor`) is
  preserved.
- `ninjaone_devices_list` now forwards the `device_class` and `online` filters to
  the API — they were logged but never sent, so filtered calls silently returned
  the full unfiltered fleet ([#56](https://github.com/wyre-technology/ninjaone-mcp/issues/56)).
  The `device_class` enum is corrected to real NinjaOne node classes (`LINUX` and
  `VMWARE_VM` were never valid). The response now includes `count`, an explicit
  `hasMore` flag, and a `cursor` (the last device id) so the ~50-result page limit
  is detectable and paginable instead of a silent truncation.
- One-click deploys (Cloudflare Workers, DigitalOcean App Platform) no longer fail
  with `npm error 401 Unauthorized ... npm.pkg.github.com` ([#33](https://github.com/wyre-technology/ninjaone-mcp/issues/33)).
  `.npmrc` now carries an `_authToken=${NODE_AUTH_TOKEN}` line so the cloud builder
  can authenticate to GitHub Packages, and the README documents the required
  GitHub PAT (`read:packages`) build variable. `.do/app.yaml` declares a
  build-time `GITHUB_TOKEN` secret, and the Cloudflare entrypoint now bundles
  directly from `src/worker.ts`.

### Added

- **Cloudflare Workers now serves the full MCP server.** `src/worker.ts` was a
  placeholder that returned a stub response; it now uses the MCP SDK's
  `WebStandardStreamableHTTPServerTransport` to serve the complete tool set over
  `/mcp`, reusing the same `createMcpServer()` factory as the stdio and Node HTTP
  entrypoints (extracted into `src/mcp-server.ts` — no duplicated tool logic).
  Supports both env-var credentials and `AUTH_MODE=gateway` header credentials,
  plus CORS preflight and a `/health` probe. Verified end-to-end on `workerd`
  (`wrangler dev`): `initialize`, `tools/list` (24 tools), and `tools/call` all
  return correct JSON-RPC responses.

### Changed

- The package is now published to the GitHub Packages npm registry
  (`@semantic-release/npm` `npmPublish: true` + `publishConfig.registry`), so
  `npm install` / `npx @wyre-technology/ninjaone-mcp` resolve once authenticated.

- `GET /health` (and new `/healthz`) is now a shallow, unauthenticated liveness
  probe that always returns `200 {"status":"ok"}`. It no longer calls
  `getCredentials()`. In gateway mode (`AUTH_MODE=gateway`) credentials only
  arrive per-request via headers, so the previous credential check made
  `/health` always return `503`, failing the Azure Container Apps liveness
  probe and crash-looping the container.

## [1.4.2](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.4.1...v1.4.2) (2026-04-07)


### Bug Fixes

* **ci:** deploy :latest tag, force revision via env var bump ([d698f40](https://github.com/wyre-technology/ninjaone-mcp/commit/d698f409cf92f55d28816c5419c0702992726ab6))

## [1.4.1](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.4.0...v1.4.1) (2026-04-06)


### Bug Fixes

* per-request MCP Server+Transport for gateway compatibility ([fbe7351](https://github.com/wyre-technology/ninjaone-mcp/commit/fbe73518c5427e27129f1ee415f95cbab860709b))

# [1.4.0](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.3.3...v1.4.0) (2026-03-31)


### Features

* add Canada, US2, and Federal region support ([f382a01](https://github.com/wyre-technology/ninjaone-mcp/commit/f382a0113ed61ebe4aeca450d90bffc675d16df6)), closes [#3](https://github.com/wyre-technology/ninjaone-mcp/issues/3)

## [1.3.3](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.3.2...v1.3.3) (2026-03-31)


### Bug Fixes

* **deploy:** replace node_compat with nodejs_compat for Wrangler v4 ([9a2a2fe](https://github.com/wyre-technology/ninjaone-mcp/commit/9a2a2feaa659b9a375db615bc385a913a094de0e))

## [1.3.2](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.3.1...v1.3.2) (2026-03-26)


### Bug Fixes

* remove unused beforeEach import in http-transport test ([802c6ad](https://github.com/wyre-technology/ninjaone-mcp/commit/802c6ad4eae00fa2cb201f6aedbce930bd08fa20))

## [1.3.1](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.3.0...v1.3.1) (2026-03-26)


### Bug Fixes

* update node-ninjaone to 1.0.2 (content-type response parsing fix) ([6dce81c](https://github.com/wyre-technology/ninjaone-mcp/commit/6dce81ca27344b56e00078bd74acf9fd34d25488))

# [1.3.0](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.2.4...v1.3.0) (2026-03-10)


### Features

* **elicitation:** add MCP elicitation support with graceful fallback ([#1](https://github.com/wyre-technology/ninjaone-mcp/issues/1)) ([db4d1b3](https://github.com/wyre-technology/ninjaone-mcp/commit/db4d1b32bcdc8c670bf85fd003424693958d4022))

## [1.2.4](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.2.3...v1.2.4) (2026-02-24)


### Bug Fixes

* align MCP handlers with actual node-ninjaone library API ([2cd8b36](https://github.com/wyre-technology/ninjaone-mcp/commit/2cd8b367084d922617723ca118bff6b8610f864f))
* update tests to match corrected library API calls ([ad3f3e2](https://github.com/wyre-technology/ninjaone-mcp/commit/ad3f3e284f61fb5c97b04ee61b66fde047f27603))

## [1.2.3](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.2.2...v1.2.3) (2026-02-23)


### Bug Fixes

* quote MCPB bundle filename to prevent shell glob expansion failure ([7b4e291](https://github.com/wyre-technology/ninjaone-mcp/commit/7b4e2910caf652f58b8e02792f4e6f8a77e8ec22))

## [1.2.2](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.2.1...v1.2.2) (2026-02-21)


### Bug Fixes

* update node-ninjaone to v1.0.1 ([b1437d9](https://github.com/wyre-technology/ninjaone-mcp/commit/b1437d9b69dbd3d215c0b8621b1f3878738bed30))

## [1.2.1](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.2.0...v1.2.1) (2026-02-21)


### Bug Fixes

* handle raw array responses from NinjaOne API ([bdd9a4a](https://github.com/wyre-technology/ninjaone-mcp/commit/bdd9a4abacd1931215353eb7737a0500585fed5e))

# [1.2.0](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.1.3...v1.2.0) (2026-02-21)


### Features

* add comprehensive logging and fix empty response bug ([c97d547](https://github.com/wyre-technology/ninjaone-mcp/commit/c97d547d18f804b668c4f68967e5c881143b5452)), closes [#22](https://github.com/wyre-technology/ninjaone-mcp/issues/22)

## [1.1.3](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.1.2...v1.1.3) (2026-02-18)


### Bug Fixes

* strip npm scope from MCPB bundle filename ([64479dc](https://github.com/wyre-technology/ninjaone-mcp/commit/64479dc93cfd7b3a441e9fc5256fbc8080dfdbca))

## [1.1.2](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.1.1...v1.1.2) (2026-02-18)


### Bug Fixes

* convert pack-mcpb.js to ESM imports ([8fad901](https://github.com/wyre-technology/ninjaone-mcp/commit/8fad9016da2018a4710f0d4e930446230eaeb3b7))

## [1.1.1](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.1.0...v1.1.1) (2026-02-18)


### Bug Fixes

* **ci:** fix release workflow failures ([5d315f5](https://github.com/wyre-technology/ninjaone-mcp/commit/5d315f58e2fca5859274391266eead4163b57111))

# [1.1.0](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.0.2...v1.1.0) (2026-02-17)


### Features

* add MCPB bundle to release workflow ([d04a667](https://github.com/wyre-technology/ninjaone-mcp/commit/d04a667c8bf1cb0b4a651f2d33294ba6ac1ae9c2))
* add MCPB manifest for desktop installation ([15d1152](https://github.com/wyre-technology/ninjaone-mcp/commit/15d115252c3b2d2a60a50227b1b1ac72504b829e))
* add MCPB pack script ([6a4573f](https://github.com/wyre-technology/ninjaone-mcp/commit/6a4573fa7a9e212d3dc2b93b1b831f3fff486d37))

## [1.0.2](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.0.1...v1.0.2) (2026-02-17)


### Bug Fixes

* **docker:** drop arm64 platform to fix QEMU build failures ([e64acd8](https://github.com/wyre-technology/ninjaone-mcp/commit/e64acd8e977c164d440d931d51923b821e37fe04))

## [1.0.1](https://github.com/wyre-technology/ninjaone-mcp/compare/v1.0.0...v1.0.1) (2026-02-17)


### Bug Fixes

* update all references from [@asachs01](https://github.com/asachs01) to [@wyre-technology](https://github.com/wyre-technology) scope ([a89a28f](https://github.com/wyre-technology/ninjaone-mcp/commit/a89a28f23c2d6cf1ab2955dfaa6da1d51e379022))

# 1.0.0 (2026-02-17)


### Bug Fixes

* **ci:** add GITHUB_TOKEN build-arg for npm auth during Docker build ([1ddf2fb](https://github.com/wyre-technology/ninjaone-mcp/commit/1ddf2fbbc0b9eec7601a28ea7c3e24fa5abe4515))
* **ci:** add npm auth for GitHub Packages, use Node 20/22, fix duplicate step IDs ([1d6252d](https://github.com/wyre-technology/ninjaone-mcp/commit/1d6252d9bd72425e4641d4b9c42e469818eb8a4e))
* **ci:** update .npmrc package scope to [@wyre-technology](https://github.com/wyre-technology) ([95dfc79](https://github.com/wyre-technology/ninjaone-mcp/commit/95dfc79c0c390fe279698b22317c2f65d45e4b35))
* **ci:** update peerDependencies scope from [@asachs01](https://github.com/asachs01) to [@wyre-technology](https://github.com/wyre-technology) ([c1b96b7](https://github.com/wyre-technology/ninjaone-mcp/commit/c1b96b71e312c514d0ccd5185ec45c4308cc542c))
* **deps:** add semantic-release plugins as devDependencies ([61ad598](https://github.com/wyre-technology/ninjaone-mcp/commit/61ad5980c629d3208a361603eb7881660a27623e))
* **docker:** simplify Dockerfile — no private deps needed ([0293033](https://github.com/wyre-technology/ninjaone-mcp/commit/0293033ccf0fea6faf002604e00d252ee7a04681))
* escape newlines in .releaserc.json message template ([46f26d0](https://github.com/wyre-technology/ninjaone-mcp/commit/46f26d060326779b05a11c69be719e3f9464c623))
* regenerate package-lock.json with semantic-release deps ([782d199](https://github.com/wyre-technology/ninjaone-mcp/commit/782d199b52633eb518668eadfdbf97f01d083a29))
* remove .npmrc — no private dependencies ([da1c5b9](https://github.com/wyre-technology/ninjaone-mcp/commit/da1c5b9b670c95e0c5abf1fbe1b1ab83d03514d7))
* remove unnecessary GitHub Packages auth from CI (no private deps) ([718ef9b](https://github.com/wyre-technology/ninjaone-mcp/commit/718ef9bd4cced5422452c523e45f8246dd95d5d0))
* remove unnecessary GITHUB_TOKEN auth from Dockerfile (no private deps) ([8ce6d63](https://github.com/wyre-technology/ninjaone-mcp/commit/8ce6d63e0621c6295e8901da57addd3179db4023))
* remove unused peerDependency on node-ninjaone (client code is inline) ([d8ef67a](https://github.com/wyre-technology/ninjaone-mcp/commit/d8ef67a076e8d18405b4267d01760268d6a0c21d))


### Features

* Add HTTP transport, Docker containers, and deployment configs ([14c28d3](https://github.com/wyre-technology/ninjaone-mcp/commit/14c28d35a5b3488d79b05bd0b4eb87a3f8ef1ffc))
* add mcpb packaging support ([22e68d5](https://github.com/wyre-technology/ninjaone-mcp/commit/22e68d5abed1a0c8431c779d747369f50df0fc51))
* add mcpb packaging support ([71c1d86](https://github.com/wyre-technology/ninjaone-mcp/commit/71c1d8682a4dac1dcfe40207e0ff17d39c90e067))
* add mcpb packaging support ([1c2b798](https://github.com/wyre-technology/ninjaone-mcp/commit/1c2b798d6bcc1b09f4459ead2f568bf7184ef440))
* add mcpb packaging support ([9d60a8d](https://github.com/wyre-technology/ninjaone-mcp/commit/9d60a8dcc9e9aac11cf8fbcffde4fa901de96387))
* add mcpb packaging support ([5036bef](https://github.com/wyre-technology/ninjaone-mcp/commit/5036bef22f75fc32a0a2110e4bdaed9062648d6f))
* add one-click deploy badges to README ([d1d6979](https://github.com/wyre-technology/ninjaone-mcp/commit/d1d6979adb702393c60990dc713dd55f3ff0908b))
* Initial release of NinjaOne MCP server ([2b1b9d4](https://github.com/wyre-technology/ninjaone-mcp/commit/2b1b9d4d2aff362b6ffca5f37e59cbee29868223))

# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Structured logger utility (`src/utils/logger.ts`) with `LOG_LEVEL` env var support (`debug` | `info` | `warn` | `error`)
- API call/response logging in all domain handlers (organizations, devices, alerts, tickets)
- Response shape validation with warnings when API returns unexpected structure
- Tool call logging in `index.ts` (incoming requests, completion, errors with stack traces)
- Credential diagnostic logging in `client.ts` (warns on missing creds or invalid region)
- Enhanced `/health` endpoint with credential status, log level, and version info (returns 503 when credentials are missing)
- Startup logging with transport type, log level, and Node.js version
- Initial release of NinjaOne MCP server
- Decision tree architecture with lazy loading
- Devices domain (list, get, reboot, services, alerts, activities)
- Organizations domain (list, get, create, locations, devices)
- Alerts domain (list, reset, reset_all, summary)
- Tickets domain (list, get, create, update, add_comment, comments)
- Multi-region support (US, EU, Oceania)
- OAuth 2.0 authentication via client credentials
- Comprehensive test suite with Vitest
- HTTP Streamable transport with gateway authentication support
- Dockerfile with multi-stage build, non-root user, and OCI labels
- docker-compose.yml with production and development services
- Cloudflare Workers entry point (`src/worker.ts`) and `wrangler.json`
- DigitalOcean App Platform deployment config (`.do/app.yaml`)
- HTTP transport test suite (15 tests for health, 404, env mode, gateway auth)

### Fixed
- Empty `{}` responses from list endpoints when API returns unexpected response shape (now falls back to empty arrays via nullish coalescing)
