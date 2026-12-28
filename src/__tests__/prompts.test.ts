/**
 * Prompts may only name tools this server actually serves. A prompt that
 * points the model at data no tool returns (patch-gaps did, before the
 * patches domain existed) gets invented answers back.
 *
 * The general check only catches a prompt that names a missing tool. A prompt
 * that asks for data without naming any tool (the original patch-gaps text)
 * passes it, so patch-gaps has its own test below.
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import type { Server } from "@modelcontextprotocol/server";
import { registerPromptHandlers } from "../prompts.js";
import { getAvailableDomains, getDomainHandler } from "../domains/index.js";

type Handler = (request: { params: Record<string, unknown> }) => Promise<unknown>;

interface PromptList {
  prompts: Array<{ name: string }>;
}

interface PromptResult {
  messages: Array<{ content: { text: string } }>;
}

function promptHandlers(): Map<string, Handler> {
  const handlers = new Map<string, Handler>();
  const stub = {
    setRequestHandler: (method: string, handler: Handler) => handlers.set(method, handler),
  };
  registerPromptHandlers(stub as unknown as Server);
  return handlers;
}

async function servedToolNames(): Promise<Set<string>> {
  const names = new Set(["ninjaone_navigate", "ninjaone_status"]);
  for (const domain of getAvailableDomains()) {
    const handler = await getDomainHandler(domain);
    for (const tool of handler.getTools()) names.add(tool.name);
  }
  return names;
}

async function renderAll(): Promise<Map<string, string>> {
  const handlers = promptHandlers();
  const list = (await handlers.get("prompts/list")!({ params: {} })) as PromptList;
  const rendered = new Map<string, string>();
  for (const { name } of list.prompts) {
    for (const args of [undefined, { org_name: "Acme Corp" }]) {
      const result = (await handlers.get("prompts/get")!({
        params: { name, arguments: args },
      })) as PromptResult;
      const text = result.messages.map((m) => m.content.text).join("\n");
      rendered.set(`${name}${args ? " (org)" : ""}`, text);
    }
  }
  return rendered;
}

describe("prompts", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("name only tools this server serves", async () => {
    const tools = await servedToolNames();
    const rendered = await renderAll();

    // A trailing * (ninjaone_patches_*) must match at least one served tool.
    const served = (name: string) =>
      name.endsWith("*")
        ? [...tools].some((tool) => tool.startsWith(name.slice(0, -1)))
        : tools.has(name);

    expect(rendered.size).toBeGreaterThan(0);
    for (const [prompt, text] of rendered) {
      const unknown = (text.match(/ninjaone_[a-z_]+\*?/g) ?? []).filter((t) => !served(t));
      expect(unknown, `prompt ${prompt}`).toEqual([]);
    }
  });

  it("ground patch-gaps in the patch report tools", async () => {
    const rendered = await renderAll();
    const text = rendered.get("patch-gaps")!;

    expect(text).toContain("ninjaone_patches_os_list");
    expect(text).toContain("ninjaone_patches_os_installs_list");
    expect(text).toContain("ninjaone_patches_software_list");
    expect(text).toContain("do not\nestimate counts");
    expect(rendered.get("patch-gaps (org)")).toContain("in Acme Corp");
  });

  it("make patch-gaps page every report before counting or calling a device stale", async () => {
    const text = (await renderAll()).get("patch-gaps")!.replace(/\s+/g, " ");

    expect(text).toContain(
      "Paging applies to every step: for each ninjaone_patches_* call without device_id, and for " +
        "ninjaone_organizations_devices, keep calling with the returned cursor while hasMore is true. " +
        "Do not count missing patches (step 2) or failures (steps 3 and 4), or conclude a device has " +
        "no row (step 6), until hasMore is false."
    );
  });

  it("make patch-gaps read unfiltered patch reports and classify rows by their own severity or impact", async () => {
    const text = (await renderAll()).get("patch-gaps")!.replace(/\s+/g, " ");

    expect(text).toContain("call ninjaone_patches_os_list with no severity filter, and classify each row by its own severity field");
    expect(text).toContain("call ninjaone_patches_software_list with no impact filter. Check each row status before its impact");
    expect(text).toContain("Count a device as compliant only when every category above was read in full");
    expect(text).not.toContain("If both return zero rows");
  });

  it("keep patch-gaps on one scope and stop when an organization cannot be verified", async () => {
    const text = (await renderAll()).get("patch-gaps")!.replace(/\s+/g, " ");

    expect(text).toContain("Do not use ninjaone_devices_list for the inventory");
    expect(text).toContain("stop and ask the user for the verified organization id");
    expect(text).toContain("do not widen to all organizations");
    expect(text).toContain("If it returns 50 or more organizations, the list may be incomplete");
  });

  it("separate rejected software patches and drop recovered OS install failures", async () => {
    const text = (await renderAll()).get("patch-gaps")!.replace(/\s+/g, " ");

    expect(text).toContain("Exclude rows whose status is REJECTED from the missing or actionable count");
    expect(text).toContain("list rejected software patches separately, as step 2 does for OS patches");
    expect(text).toContain("Drop a FAILED record when a later INSTALLED record exists for the same deviceId and the same patch");
    expect(text).toContain("Count only failures that have no later INSTALLED record for that patch");
  });

  it("drop recovered software install failures the same way as recovered OS install failures", async () => {
    const text = (await renderAll()).get("patch-gaps")!.replace(/\s+/g, " ");

    expect(text).toContain("ninjaone_patches_software_installs_list with status FAILED, and again with status INSTALLED and no date bound");
    expect(text).toContain("Drop a FAILED software record when a later INSTALLED record exists for the same deviceId and the same patch");
    expect(text).toContain("match title together with productIdentifier, or title alone when productIdentifier is missing");
    expect(text).toContain("Count only software failures that have no later INSTALLED record for that patch");
    expect(text).toContain("mark that device unknown for failed software installs instead of counting the failure");
    expect(text).not.toContain("ninjaone_patches_software_installs_list with status FAILED.");
  });

  it("anchor patch-gaps compliance on the step 1 inventory snapshot", async () => {
    const text = (await renderAll()).get("patch-gaps")!.replace(/\s+/g, " ");

    expect(text).toContain("The inventory read in step 1 is the snapshot, and it is the compliance denominator");
    expect(text).toContain("read the same inventory again");
    expect(text).toContain("mark the affected device unknown rather than compliant");
    expect(text).toContain("Do not change the denominator to the later inventory");
  });

  it("give patch-gaps the 30-day window as a date from the server clock", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-22T13:05:00Z"));

    const text = (await renderAll()).get("patch-gaps")!.replace(/\s+/g, " ");

    expect(text).toContain("status INSTALLED and installed_after 2026-09-22 (30 days ago)");
  });
});
