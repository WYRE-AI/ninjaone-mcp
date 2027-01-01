# NinjaOne MCP Server

A Model Context Protocol (MCP) server for interacting with NinjaOne, featuring a decision tree architecture for efficient tool loading.


## One-Click Deployment

> [!NOTE]
> **DigitalOcean App Platform** deploys the prebuilt release image
> `ghcr.io/wyre-ai/ninjaone-mcp:latest`. The image is public, so no GitHub token or
> registry credentials are needed. App Platform does not automatically redeploy
> from GitHub Container Registry when a new image is pushed; manually redeploy the
> app to pick up a newer release.

> [!IMPORTANT]
> **Before deploying to Cloudflare Workers:** this server depends on `@wyre-ai/node-ninjaone`,
> which is hosted on the **GitHub Packages** npm registry. GitHub Packages has no
> anonymous access — even though the package is public, every `npm install` needs a
> token. The cloud builder runs `npm install` for you, so you must give it one, or
> the build fails with `npm error 401 Unauthorized ... npm.pkg.github.com`.
>
> 1. Create a GitHub **Personal Access Token** with the `read:packages` scope
>    ([classic token](https://github.com/settings/tokens/new?scopes=read:packages&description=ninjaone-mcp%20deploy)).
>    Any GitHub account works — you do **not** need to be a member of the
>    `wyre-ai` org to read its public packages.
> 2. Set a build variable named **`NODE_AUTH_TOKEN`** to your PAT
>    (Workers → Settings → Build → Variables and Secrets).

[![Deploy to DO](https://www.deploytodo.com/do-btn-blue.svg)](https://cloud.digitalocean.com/apps/new?repo=https://github.com/WYRE-AI/ninjaone-mcp/tree/main)

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/WYRE-AI/ninjaone-mcp)

> [!NOTE]
> Both targets run the **full** MCP server. DigitalOcean deploys the prebuilt image
> `ghcr.io/wyre-ai/ninjaone-mcp:latest` and serves it over HTTP; Cloudflare Workers serves the same server via the SDK's Web
> Standard Streamable HTTP transport (`src/worker.ts`). After deploying, set your
> NinjaOne credentials as secrets — `NINJAONE_CLIENT_ID`, `NINJAONE_CLIENT_SECRET`,
> and optionally `NINJAONE_REGION` — or set `AUTH_MODE=gateway` to take credentials
> per-request from `X-Ninja-*` headers. HTTP also requires `CONDUIT_S2S_SECRET`
> and a valid `X-Gateway-S2S` signature on `/mcp` (see [HTTP authentication](#http-authentication)).
> The MCP endpoint is `/mcp`; `/health` is an unauthenticated liveness probe.

**Existing DigitalOcean apps:** Apps created from the old spec built from source using a `GITHUB_TOKEN` build variable. That build variable is no longer used, and rebuilds of those apps will now fail. Edit your existing app's spec: in the DigitalOcean console, open **App Settings > App Spec**, or save the current spec with `doctl apps spec get <app-id> > app.yaml`. Remove the service's `github` and `dockerfile_path`, remove the old `GITHUB_TOKEN` build variable, and add the following image source. Keep your other environment variables, secrets, and settings. Save the console changes, or apply the edited file with `doctl apps update <app-id> --spec app.yaml`. Don't apply this repository's `.do/app.yaml` directly: it is a deployment template wrapped in `spec:` and does not contain your app's environment variable values.

```yaml
image:
  registry_type: GHCR
  registry: wyre-ai
  repository: ninjaone-mcp
  tag: latest
```

Alternatively, the **Deploy to DO** button above creates a **new** app; it does not update your existing app. Set the new app's environment variables and secrets from the old app (the old `GITHUB_TOKEN` is no longer needed), then move any custom domains or client connections to the new app. Once you have verified that the new app works, delete the old app.

**Pinning the DigitalOcean image:** The deploy spec (`.do/app.yaml`) uses `latest` by default. For production, we recommend pinning to a specific release. Set `tag:` to a release tag, for example:

```yaml
tag: v2.7.1
```

To pin an exact image instead (this digest is v2.7.1), remove `tag:` and set `digest:` under `image:`:

```yaml
digest: sha256:5d9352d7a5d850f8950e0791a5ca4e7cba4f3329b679599e7fe2b2eb2ed8e18b
```

Use either `tag:` or `digest:`, not both. When you are ready to update a pinned app, change the pinned value and redeploy. See the [DigitalOcean app spec reference](https://docs.digitalocean.com/products/app-platform/reference/app-spec/) for details.

Docker images built directly from source require a BuildKit secret named `npmrc`
containing your GitHub Packages registry configuration and a token with the
`read:packages` scope:

```bash
docker build --secret id=npmrc,src=/path/to/npmrc -t ninjaone-mcp .
```

## Architecture

This MCP server uses a **hierarchical tool loading approach** instead of exposing all tools upfront:

1. **Navigation Phase**: Initially exposes only a navigation tool (`ninjaone_navigate`)
2. **Domain Selection**: User selects a domain (devices, organizations, alerts, tickets)
3. **Domain Tools**: Server exposes domain-specific tools after selection
4. **Lazy Loading**: Domain handlers and the NinjaOne client are loaded on-demand

This architecture provides:
- Reduced cognitive load (fewer tools to choose from)
- Faster initial load times
- Better organization of related operations
- Clear navigation state

## Installation

This package is published to the **GitHub Packages** npm registry, which requires a
token even for public packages. Authenticate once, then install:

```bash
# Authenticate npm to GitHub Packages (token needs the read:packages scope)
export NODE_AUTH_TOKEN=$(gh auth token)   # or a PAT with read:packages

npm install @wyre-ai/ninjaone-mcp
```

The repo's `.npmrc` already points the `@wyre-ai` scope at GitHub Packages and
reads the token from `NODE_AUTH_TOKEN`, so no further config is needed. The same applies
to `npx @wyre-ai/ninjaone-mcp` below. Prefer a zero-setup option? Use the prebuilt
container image (`ghcr.io/wyre-ai/ninjaone-mcp`) or the `.mcpb` bundle attached to
each [release](https://github.com/WYRE-AI/ninjaone-mcp/releases).

## Configuration

Copy [`.env.example`](.env.example) and set the variables below.

| Variable | Required | Description |
|----------|----------|-------------|
| `NINJAONE_CLIENT_ID` | For stdio and `AUTH_MODE=env` | OAuth 2.0 Client ID |
| `NINJAONE_CLIENT_SECRET` | For stdio and `AUTH_MODE=env` | OAuth 2.0 Client Secret |
| `NINJAONE_REGION` | No | Region: `us` (default), `eu`, `oc`, `ca`, `us2`, `fed`, or `jp` |
| `NINJAONE_SCOPES` | No | OAuth scopes to request. Defaults to `monitoring,management`. Set this if your API app is granted a narrower set — see [OAuth scopes](#oauth-scopes) |
| `MCP_TRANSPORT` | No | `stdio` (default) or `http` |
| `AUTH_MODE` | No | `gateway` (Docker image and Compose default) or `env`. Gateway mode requires `X-Ninja-Client-ID` and `X-Ninja-Client-Secret` on each `/mcp` request and never falls back to `NINJAONE_*`. `env` uses those variables only after S2S auth succeeds. |
| `CONDUIT_S2S_SECRET` | Yes for HTTP | Service-to-service secret. The HTTP server logs an error and exits non-zero when this is empty or a known placeholder. Compose will not start without it. Never commit a real value. Generate one with `openssl rand -hex 32`. |
| `MCP_ALLOW_INSECURE_DEV` | No | Set to exactly `1` only for local development to start HTTP without `CONDUIT_S2S_SECRET`. The process logs a warning, does not enforce `X-Gateway-S2S`, and binds `127.0.0.1` only. A known placeholder secret is still refused. |
| `MCP_HTTP_HOST` | No | Bind address when `MCP_TRANSPORT=http`. Defaults to `127.0.0.1`. Honored only when `CONDUIT_S2S_SECRET` is set. The container image sets `0.0.0.0`. |
| `MCP_HTTP_PORT` | No | HTTP port. Defaults to `8080`. |

`/health` and `/healthz` stay unauthenticated and do not read credentials. The stdio transport does not use `CONDUIT_S2S_SECRET`.

### HTTP authentication

With `MCP_TRANSPORT=http` and `CONDUIT_S2S_SECRET` set, every `/mcp` request must include:

```
X-Gateway-S2S: t=<unix seconds>,v1=<hex>
```

`v1` is HMAC-SHA256 of the ASCII string `t=<unix seconds>` (the same `t=` prefix that is sent in the header), keyed with `CONDUIT_S2S_SECRET`, and hex-encoded. The timestamp must be within 300 seconds of the server clock. A missing or invalid header returns 401 before any vendor credential is read. The secret value is never written to logs.

In `AUTH_MODE=gateway`, `/mcp` also requires `X-Ninja-Client-ID` and `X-Ninja-Client-Secret` (`X-Ninja-Region` is optional). Those headers are the only credential source for that request. A request missing them returns 401 and does not fall back to `NINJAONE_CLIENT_ID` / `NINJAONE_CLIENT_SECRET`.

`MCP_ALLOW_INSECURE_DEV=1` skips the `X-Gateway-S2S` check for local development and forces the listener onto `127.0.0.1`. A non-loopback `MCP_HTTP_HOST`, including `0.0.0.0`, is ignored in that mode and the override is logged.

### NinjaOne API Regions

| Region | Base URL |
|--------|----------|
| `us` | `https://app.ninjarmm.com` |
| `eu` | `https://eu.ninjarmm.com` |
| `oc` | `https://oc.ninjarmm.com` |
| `ca` | `https://ca.ninjarmm.com` |
| `us2` | `https://us2.ninjarmm.com` |
| `fed` | `https://fed.ninjarmm.com` |
| `jp` | `https://jp.ninjarmm.com` |

## Usage

### Running Standalone

```bash
# Set credentials
export NINJAONE_CLIENT_ID="your-client-id"
export NINJAONE_CLIENT_SECRET="your-client-secret"
export NINJAONE_REGION="us"

# Run the server
npx @wyre-ai/ninjaone-mcp
```

### Claude Desktop Configuration

Add to your Claude Desktop `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "ninjaone": {
      "command": "npx",
      "args": ["@wyre-ai/ninjaone-mcp"],
      "env": {
        "NINJAONE_CLIENT_ID": "your-client-id",
        "NINJAONE_CLIENT_SECRET": "your-client-secret",
        "NINJAONE_REGION": "us"
      }
    }
  }
}
```

### Docker

The image listens on `0.0.0.0` inside the container (`MCP_HTTP_HOST`) and defaults to `AUTH_MODE=gateway`. Publish the port on loopback and pass the S2S secret. In gateway mode, NinjaOne credentials arrive on each request as `X-Ninja-*` headers; they are not read from the environment.

`$HOME/.npmrc` must contain your GitHub Packages registry configuration for `@wyre-ai` on `npm.pkg.github.com` and a token with the `read:packages` scope.

```bash
DOCKER_BUILDKIT=1 docker build --secret id=npmrc,src="$HOME/.npmrc" -t ninjaone-mcp .
docker run \
  -e CONDUIT_S2S_SECRET="$CONDUIT_S2S_SECRET" \
  -p 127.0.0.1:8080:8080 \
  ninjaone-mcp
```

Compose refuses to start when `CONDUIT_S2S_SECRET` is unset, defaults `AUTH_MODE` to `gateway`, publishes `127.0.0.1:8080:8080`, and does not inject `NINJAONE_CLIENT_ID` or `NINJAONE_CLIENT_SECRET`:

```bash
CONDUIT_S2S_SECRET="$CONDUIT_S2S_SECRET" docker compose up
```

Single-tenant HTTP (`AUTH_MODE=env`) still requires the S2S secret, then uses `NINJAONE_CLIENT_ID` and `NINJAONE_CLIENT_SECRET`:

```bash
docker run \
  -e CONDUIT_S2S_SECRET="$CONDUIT_S2S_SECRET" \
  -e AUTH_MODE=env \
  -e NINJAONE_CLIENT_ID=your-client-id \
  -e NINJAONE_CLIENT_SECRET=your-client-secret \
  -e NINJAONE_REGION=us \
  -p 127.0.0.1:8080:8080 \
  ninjaone-mcp
```

Local HTTP without a secret is development-only. It binds `127.0.0.1` only and logs a warning:

```bash
MCP_TRANSPORT=http MCP_ALLOW_INSECURE_DEV=1 npm start
```

Sign each `/mcp` request with `X-Gateway-S2S` as described in [HTTP authentication](#http-authentication). In gateway mode, also send `X-Ninja-Client-ID` and `X-Ninja-Client-Secret`.

## Available Domains

### Devices
Manage endpoints, reboot devices, view services and alerts.

Tools:
- `ninjaone_devices_list` - List devices, filterable by organization, device class, and online status. Paginated: a full page returns `hasMore: true` and a `cursor` to pass back for the next page.
- `ninjaone_devices_get` - Get device details
- `ninjaone_devices_reboot` - Schedule a device reboot
- `ninjaone_devices_services` - List Windows services on a device
- `ninjaone_devices_alerts` - Get device-specific alerts
- `ninjaone_devices_activities` - View device activity log
- `ninjaone_devices_get_custom_fields` - Get device custom fields
- `ninjaone_devices_update_custom_fields` - Update device custom fields

### Organizations
Manage customer organizations and their resources.

Tools:
- `ninjaone_organizations_list` - List organizations
- `ninjaone_organizations_get` - Get organization details
- `ninjaone_organizations_create` - Create a new organization
- `ninjaone_organizations_locations` - List organization locations
- `ninjaone_organizations_devices` - List devices for an organization. `device_class` is sent upstream as `df=class=<NodeClass>` and applied to each page. The response is `{ devices, count, hasMore, cursor }`, not a bare array.
- `ninjaone_organizations_get_custom_fields` - Get organization custom fields
- `ninjaone_organizations_update_custom_fields` - Update organization custom fields

### Alerts
View and manage alerts across all devices.

Tools:
- `ninjaone_alerts_list` - List alerts with filters
- `ninjaone_alerts_get` - Get a single alert by UID (renders as an interactive card in MCP Apps hosts)
- `ninjaone_alerts_reset` - Reset/dismiss a single alert
- `ninjaone_alerts_reset_all` - Reset all alerts for a device or organization
- `ninjaone_alerts_summary` - Get alert count summary

Features:
- **Interactive Alert Card (MCP Apps, SEP-1865)**: `ninjaone_alerts_get` renders as an interactive card in MCP Apps hosts (Claude Desktop/web) with an in-card "Reset alert" round-trip via `ninjaone_alerts_reset`; neutral by default, brandable via `window.__BRAND__` injection or `MCP_BRAND_*` env vars; plain-JSON behavior is unchanged in other hosts

### Tickets
Manage service tickets.

Tools:
- `ninjaone_tickets_list` - List tickets from a board (requires `board_id`; `status`/`organization_id`/`device_id` filters are applied client-side, see notes below)
- `ninjaone_tickets_get` - Get ticket details
- `ninjaone_tickets_create` - Create a new ticket (requires a `ticket_form_id`)
- `ninjaone_tickets_update` - Update an existing ticket's fields
- `ninjaone_tickets_add_comment` - Add a comment to a ticket
- `ninjaone_tickets_comments` - Get ticket log entries, optionally filtered by `type`
- `ninjaone_tickets_boards_list` - List ticket boards (to discover `board_id` values)
- `ninjaone_tickets_forms_list` - List ticket forms (to discover `ticket_form_id` values)
- `ninjaone_tickets_form_get` - Get one ticket form with its field definitions
- `ninjaone_tickets_statuses_list` - List the tenant's configured ticket statuses
- `ninjaone_tickets_attributes_list` - List ticket attribute (custom field) definitions
- `ninjaone_tickets_contacts_list` - List ticketing contacts (for `requester_uid`)
- `ninjaone_tickets_users_list` - List technicians, end users and contacts (for `assignee_id`)

> **Note:** NinjaOne queries tickets per board, and board IDs vary by tenant —
> board 1 is *not* always the "All Tickets" board, so `ninjaone_tickets_list`
> requires an explicit `board_id` rather than silently guessing one. Discover
> IDs with `ninjaone_tickets_boards_list`.
>
> **Note:** Ticket statuses, forms and attributes are configured per tenant.
> Read the real IDs with `ninjaone_tickets_statuses_list`,
> `ninjaone_tickets_forms_list` and `ninjaone_tickets_attributes_list` rather
> than assuming fixed names. `priority` is `NONE`/`LOW`/`MEDIUM`/`HIGH` —
> `CRITICAL` is a `severity`, not a priority.
>
> **Note:** NinjaOne's board-run API cannot filter tickets by status,
> organization, or device server-side (attempting to throws a generic
> `Bad request`). `ninjaone_tickets_list` therefore applies those filters
> **client-side within one board page**. The response separates `count` (matches
> in this page) from `scanned` (tickets examined) and includes `hasMore`/`cursor`
> — page through until `hasMore` is `false` to get every match, and never treat a
> single page's `count` as a board-wide total. Status is matched against each
> ticket's status display name, so pass a name the tenant actually uses —
> `ninjaone_tickets_statuses_list` shows them.
>
> Similarly, `ninjaone_devices_list` filters by `organization_id` through
> NinjaOne's dedicated per-organization endpoint (the general `df=org` device
> filter is unreliable and can silently return the full fleet). That endpoint
> documents no device-class query parameter. `ninjaone_devices_list`
> (when an organization is set) and `ninjaone_organizations_devices` still
> send `device_class` upstream as `df=class=<NodeClass>` (a named
> `nodeClass` parameter is ignored) and apply class and online filters to
> each page. `count` is matches in the page; keep paging
> while `hasMore` is true. `device_class` uses NinjaOne node classes
> (`LINUX_WORKSTATION`, `VMWARE_VM_HOST`, `NMS_SWITCH`, …) — `LINUX`,
> `VMWARE_VM`, and `NMS` are not valid.

### Patches
Read-only patch reports: pending, failed and rejected patches, and patch install history.

Tools:
- `ninjaone_patches_os_list` - Pending, failed and rejected OS patches (filters: `status`, `type`, `severity`)
- `ninjaone_patches_software_list` - Pending, failed and rejected third-party software patches (filters: `status`, `type`, `impact`, `product_identifier`)
- `ninjaone_patches_os_installs_list` - OS patch install history (filters: `status` `FAILED`/`INSTALLED`, `installed_after`, `installed_before`)
- `ninjaone_patches_software_installs_list` - Software patch install history (filters: `status`, `type`, `impact`, `product_identifier`, `installed_after`, `installed_before`)

> **Note:** Without `device_id`, each tool reads NinjaOne's fleet-wide report
> (`GET /v2/queries/os-patches`, `/software-patches`, `/os-patch-installs`,
> `/software-patch-installs`). Rows carry `deviceId`, and the response is
> `{ patches, count, scanned, hasMore, cursor }`; pass `cursor` back while
> `hasMore` is true. `hasMore` is true whenever a page has rows and NinjaOne
> returned a cursor, even a short page (NinjaOne may cap `pageSize`), so the
> last page can be followed by one empty page. With `device_id`, the tool
> reads that device's report (`GET /v2/device/{id}/...`), which is not paged,
> and returns `{ deviceId, patches, count }`. `device_id` cannot be combined with
> `organization_id` or `cursor`.
>
> **Note:** `organization_id` is sent as `df=org=<id>`, but rows are also
> checked against `GET /v2/organization/{id}/devices`, because `df=org` has
> been silently ignored before
> ([#60](https://github.com/WYRE-AI/ninjaone-mcp/issues/60)). `count` is the
> rows kept and `scanned` is the rows read.
>
> **Note:** `installed_after` / `installed_before` take an ISO-8601 date
> (`2026-09-22`, midnight UTC) or a date-time with `Z` or an offset
> (`2026-09-22T08:00:00Z`), and are sent to NinjaOne as Unix epoch seconds.
> Other formats are rejected. A response that is neither an empty body nor
> the documented shape is returned as an error, not as zero patches.
> NinjaOne's spec does not list values for `severity`, `impact`, `type` or the
> pending-report `status`, so those are passed through as given; an
> unrecognised value can return zero rows rather than an error.
>
> **Note:** Patch scan and apply (`POST /v2/device/{id}/patch/{os|software}/{scan|apply}`)
> are deliberately not exposed. They change devices, need the `management`
> scope and would need their own confirmation gate.

## Navigation Tools

Always available:
- `ninjaone_navigate` - Select a domain to work with
- `ninjaone_status` - Show current state and credential status
- `ninjaone_back` - Return to main menu (when in a domain)

## Example Workflow

```
User: Check my devices
Claude: [calls ninjaone_navigate with domain="devices"]
       -> Navigated to devices domain. Available tools: ...

User: List all Windows servers
Claude: [calls ninjaone_devices_list with device_class="WINDOWS_SERVER"]
       -> [device list results]

User: Now show me alerts
Claude: [calls ninjaone_back]
       -> Navigated back to main menu.
       [calls ninjaone_navigate with domain="alerts"]
       -> Navigated to alerts domain.
```

## Authentication

NinjaOne uses OAuth 2.0 for authentication. You need to:

1. Log in to your NinjaOne dashboard
2. Go to Administration > Apps > API
3. Create a new API application (application platform: **API Services**, grant type **Client Credentials**)
4. Grant it the scopes you need — see below
5. Note the Client ID and Client Secret
6. Configure the environment variables

The client library handles token refresh automatically.

### OAuth scopes

By default the server requests `monitoring management`. Which scopes you actually
need depends on what you use:

| Scope | Needed for |
|-------|-----------|
| `monitoring` | All read operations — listing devices, organizations, alerts, tickets, and patch reports |
| `management` | Write operations — rebooting devices, resetting alerts, creating/updating tickets and organizations |
| `control` | Not used by this server |

**If your API app is granted fewer scopes than the default, set `NINJAONE_SCOPES`
to match.** NinjaOne rejects a token request that asks for a scope the app was
never granted — it returns `400 invalid_scope` rather than narrowing the grant —
so the failure happens at the token exchange and *every* tool call fails, including
reads. For a monitoring-only app:

```bash
export NINJAONE_SCOPES="monitoring"
```

Values may be comma- or space-separated and are case-insensitive. In gateway
deployments the same value can be supplied per request via the `X-Ninja-Scopes`
header.

## Verifying the image

Release images on `ghcr.io/wyre-ai/ninjaone-mcp` are signed with
[cosign](https://docs.sigstore.dev/cosign/overview/) keyless signing (Sigstore,
GitHub OIDC) by the shared
[release workflow](https://github.com/WYRE-AI/reusable-workflows#verifying-the-image).
Releases published before signing was turned on are not signed.

**cosign v3 or later is required.** Images are signed with cosign v3, which uses
the new Sigstore bundle format; cosign v2 does not find the signature.

Resolve the tag to a digest, then verify the digest:

```bash
IMAGE=ghcr.io/wyre-ai/ninjaone-mcp
DIGEST=$(docker buildx imagetools inspect "$IMAGE:latest" --format '{{json .Manifest.Digest}}' | tr -d '"')

cosign verify "$IMAGE@$DIGEST" \
  --certificate-identity-regexp '^https://github\.com/WYRE-AI/reusable-workflows/\.github/workflows/mcp-server-release\.yml@.+$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-github-workflow-repository WYRE-AI/ninjaone-mcp \
  --certificate-github-workflow-ref refs/heads/main \
  --certificate-github-workflow-trigger push
```

Deploy by the `@sha256:...` digest, not a tag. Each release's workflow summary
prints the digest and this command with the values filled in.

## License

Apache-2.0
