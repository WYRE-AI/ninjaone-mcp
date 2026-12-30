/**
 * Cloudflare Workers entry point for the NinjaOne MCP Server.
 *
 * Serves the full MCP server via the v2 SDK's `createMcpHandler`, whose
 * web-standard `fetch` face runs natively on Workers. Dual protocol eras are
 * served from one handler: legacy 2025-era clients statelessly per request
 * (`legacy: 'stateless'`), modern 2026-07-28 envelope clients natively.
 * It reuses the exact same `createMcpServer()` factory as the stdio / Node
 * HTTP entrypoints (see `mcp-server.ts`), so there is no second tool
 * implementation to maintain.
 *
 * Every /mcp request except OPTIONS preflight requires X-Gateway-S2S signed
 * with CONDUIT_S2S_SECRET, regardless of AUTH_MODE. For local development only,
 * MCP_ALLOW_INSECURE_DEV=1 permits an empty secret. Placeholders always fail.
 *
 * NinjaOne credentials and script policy depend on AUTH_MODE:
 * 1. Gateway headers (when AUTH_MODE=gateway) — identity only:
 *    - X-Ninja-Client-ID
 *    - X-Ninja-Client-Secret
 *    - X-Ninja-Region (optional; us, eu, oc, ca, us2, fed, jp)
 *    - X-Ninja-Scopes (optional)
 * 2. Worker secrets / vars, in both modes, for script policy. This Worker
 *    is a public endpoint, so X-Ninja-Allowed-Script-Ids and
 *    X-Ninja-Allow-Self-Attested-Confirmation on the request are ignored
 *    (and not advertised via CORS). Per-org policy headers are honored
 *    only on the Node HTTP entry, which is the gateway's target.
 *    - NINJAONE_CLIENT_ID / NINJAONE_CLIENT_SECRET / NINJAONE_REGION
 *      (env mode only; gateway mode takes identity from headers)
 *    - NINJAONE_ALLOWED_SCRIPT_IDS (optional; unset means scripts_run
 *      refuses everything — see utils/types.ts parseAllowedScriptIds)
 *    - NINJAONE_ALLOW_SELF_ATTESTED_CONFIRMATION (optional; unset/false
 *      means scripts_run refuses outright on a client with no elicitation
 *      support, rather than silently falling back to confirm:true)
 *    - NINJAONE_ALLOW_SERVER_HELD_SCRIPT_EXECUTION (optional; literal
 *      "true" only). The Worker still requires per-request NinjaOne
 *      credentials for script execution, even on signed requests.
 *
 * In env mode, tools/list and initialize work without NinjaOne credentials.
 * Gateway mode requires NinjaOne credentials on every MCP request.
 * CORS echoes only exact origins listed in CORS_ALLOWED_ORIGINS.
 */
import { createMcpHandler, type McpHttpHandler } from "@modelcontextprotocol/server";
import {
  makeMcpServerFactory,
  resolveGatewayCredentials,
  buildCredentials,
} from "./mcp-server.js";
import { isKnownPlaceholderSecret, S2S_HEADER, verifyS2sHeader } from "./s2s-verify.js";

export interface Env {
  NINJAONE_CLIENT_ID?: string;
  NINJAONE_CLIENT_SECRET?: string;
  NINJAONE_REGION?: string;
  NINJAONE_ALLOWED_SCRIPT_IDS?: string;
  NINJAONE_ALLOW_SELF_ATTESTED_CONFIRMATION?: string;
  NINJAONE_ALLOW_SERVER_HELD_SCRIPT_EXECUTION?: string;
  AUTH_MODE?: string;
  CONDUIT_S2S_SECRET?: string;
  MCP_ALLOW_INSECURE_DEV?: string;
  CORS_ALLOWED_ORIGINS?: string;
  LOG_LEVEL?: string;
}

const MIN_S2S_SECRET_LENGTH = 32;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Authorization, X-Gateway-S2S, Mcp-Session-Id, MCP-Protocol-Version, X-Ninja-Client-ID, X-Ninja-Client-Secret, X-Ninja-Region",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function withCors(res: Response, request: Request, env: Env): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  headers.delete("Access-Control-Allow-Origin");
  const origin = request.headers.get("Origin");
  if (
    origin &&
    origin !== "*" &&
    env.CORS_ALLOWED_ORIGINS?.split(",").some((entry) => entry.trim() === origin)
  ) {
    headers.set("Access-Control-Allow-Origin", origin);

  }
  if (env.CORS_ALLOWED_ORIGINS?.trim() &&
      !headers.get("Vary")?.split(",").some((value) => value.trim().toLowerCase() === "origin")) {
    headers.append("Vary", "Origin");
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

/**
 * One MCP handler per distinct Worker `env` object. In production the runtime
 * passes the same `env` to every fetch in an isolate, so this memoizes to a
 * single handler per isolate; the handler's factory still runs per request
 * (stateless), exactly like the previous per-request Server + Transport
 * wiring. Tests that pass differing env objects each get a matching handler.
 */
const handlers = new WeakMap<Env, McpHttpHandler>();

function getMcpHandler(env: Env): McpHttpHandler {
  let handler = handlers.get(env);
  if (!handler) {
    const isGatewayMode = (env.AUTH_MODE ?? "env") === "gateway";
    handler = createMcpHandler(
      makeMcpServerFactory({
        gatewayMode: isGatewayMode,
        // env mode: build credentials from Worker secrets if present.
        // (Absent creds are fine — tools/list still works, tools/call errors.)
        envCredentials: isGatewayMode
          ? undefined
          : buildCredentials(
              env.NINJAONE_CLIENT_ID,
              env.NINJAONE_CLIENT_SECRET,
              env.NINJAONE_REGION,
              undefined,
              env.NINJAONE_ALLOWED_SCRIPT_IDS,
              env.NINJAONE_ALLOW_SELF_ATTESTED_CONFIRMATION
            ).creds,
        // Public boundary: script policy comes from Worker bindings, never
        // from request headers a browser or other caller can set.
        trustScriptPolicyHeaders: false,
        scriptPolicy: {
          allowedScriptIds: env.NINJAONE_ALLOWED_SCRIPT_IDS,
          allowSelfAttestedConfirmation: env.NINJAONE_ALLOW_SELF_ATTESTED_CONFIRMATION,
        },
        // Route signing does not opt the Worker into server-held script execution.
        s2sEnforced: false,
        allowServerHeldScriptExecution: env.NINJAONE_ALLOW_SERVER_HELD_SCRIPT_EXECUTION,
      }),
      { legacy: "stateless" }
    );
    handlers.set(env, handler);
  }
  return handler;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return withCors(await handleRequest(request, env), request, env);
  },
};

async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  // CORS preflight
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204 });
  }

  // Keep liveness probes open.
  if (url.pathname === "/health" || url.pathname === "/healthz") {
    return json({ status: "ok" });
  }

  if (url.pathname === "/mcp") {
    const secret = env.CONDUIT_S2S_SECRET?.trim() ?? "";
    if (
      isKnownPlaceholderSecret(secret) ||
      (secret.length > 0 && secret.length < MIN_S2S_SECRET_LENGTH) ||
      (!secret && env.MCP_ALLOW_INSECURE_DEV !== "1")
    ) {
      return json({ error: "CONDUIT_S2S_SECRET is not configured with a real secret." }, 503);
    }
    if (secret && !verifyS2sHeader(request.headers.get(S2S_HEADER) ?? undefined, secret)) {
      return json(
        {
          error:
            "Missing or invalid X-Gateway-S2S header: this endpoint only accepts requests signed by the gateway.",
        },
        401
      );
    }

    if (env.AUTH_MODE && env.AUTH_MODE !== "env" && env.AUTH_MODE !== "gateway") {
      return json({ error: 'Invalid AUTH_MODE: expected "env" or "gateway".' }, 400);
    }

    const isGatewayMode = (env.AUTH_MODE ?? "env") === "gateway";

    if (isGatewayMode) {
      const { error } = resolveGatewayCredentials(
        (name) => request.headers.get(name) ?? undefined
      );
      if (error) {
        return json(
          {
            error: "Missing credentials",
            message: error,
            required: ["X-Ninja-Client-ID", "X-Ninja-Client-Secret"],
            optional: ["X-Ninja-Region"],
          },
          401
        );
      }
    }

    return getMcpHandler(env).fetch(request);
  }

  return json({ error: "Not found", endpoints: ["/mcp", "/health"] }, 404);
}
