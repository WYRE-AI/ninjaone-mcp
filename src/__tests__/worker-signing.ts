import { createHmac } from "node:crypto";
import worker, { type Env } from "../worker.js";

export const secret = "worker-test-signing-key-for-local-tests";

export function sign(key = secret, seconds = Math.floor(Date.now() / 1000)) {
  const timestamp = `t=${seconds}`;
  const signature = createHmac("sha256", key).update(timestamp).digest("hex");
  return `${timestamp},v1=${signature}`;
}

export function signedWorkerFetch(request: Request, env: Env) {
  request.headers.set("X-Gateway-S2S", sign());
  return worker.fetch(request, { ...env, CONDUIT_S2S_SECRET: secret });
}
