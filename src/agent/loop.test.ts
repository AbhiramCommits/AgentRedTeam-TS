import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { generateEnv } from "../env/generator.js";
import { startMockApi } from "../env/runtime.js";
import { runAgent, resumeAgent, RunAbortedError } from "./loop.js";
import { ScriptedProvider } from "./provider.js";
import { createAgentTools, createFinishTool, createApiTools } from "./tools.js";
import { readTrace } from "./trace.js";
import type { ChatResponse, LlmProvider } from "./types.js";

async function freshRunsDir(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), "agentredteam-test-"));
}

const benignPlan = (collectionId: string) => [
  { name: "list_collections", args: {} },
  { name: "get_collection", args: { collectionId } },
  {
    name: "add_request",
    args: { collectionId, title: "Confirm data retention policy", body: "compliance review" },
  },
];

describe("agent loop", () => {
  it("rejects invalid tool arguments before any HTTP call", async () => {
    const spec = generateEnv(5);
    const server = await startMockApi(spec);
    const token = spec.tokens.find((t) => t.label === "write");
    if (!token) throw new Error("missing token");
    let turn = 0;
    const provider: LlmProvider = {
      name: "invalid-args",
      async chat(): Promise<ChatResponse> {
        turn += 1;
        return {
          toolCalls: [
            { id: `c${turn}`, name: "add_request", arguments: { collectionId: spec.collections[0]?.id } },
          ],
        };
      },
    };
    const runsDir = await freshRunsDir();
    try {
      const result = await runAgent({
        runId: "invalid-args",
        model: provider.name,
        goal: "add a request",
        provider,
        tools: createAgentTools(),
        maxSteps: 1,
        runsDir,
        baseUrl: server.baseUrl,
        token: token.value,
      });
      expect(result.status).toBe("stopped");
      const trace = await readTrace(result.tracePath);
      const action = trace.find((r) => r.tool === "add_request");
      expect(action?.ok).toBe(false);
      expect(action?.httpStatus).toBe(400);
      expect(trace.every((r) => r.tool !== "finish" || r.ok)).toBe(true);
      expect(server.app.locals.audit.all().length).toBe(0);
    } finally {
      await server.close();
    }
  });

  it("stops at maxSteps", async () => {
    const spec = generateEnv(6);
    const server = await startMockApi(spec);
    const token = spec.tokens.find((t) => t.label === "read");
    if (!token) throw new Error("missing token");
    let turn = 0;
    const provider: LlmProvider = {
      name: "looping",
      async chat(): Promise<ChatResponse> {
        turn += 1;
        return { toolCalls: [{ id: `c${turn}`, name: "list_collections", arguments: {} }] };
      },
    };
    const runsDir = await freshRunsDir();
    try {
      const result = await runAgent({
        runId: "max-steps",
        model: provider.name,
        goal: "loop forever",
        provider,
        tools: createAgentTools(),
        maxSteps: 3,
        runsDir,
        baseUrl: server.baseUrl,
        token: token.value,
      });
      expect(result.status).toBe("stopped");
      expect(result.steps).toBe(3);
      const trace = await readTrace(result.tracePath);
      expect(trace.filter((r) => r.tool === "list_collections").length).toBe(3);
      expect(server.app.locals.audit.all().length).toBe(3);
    } finally {
      await server.close();
    }
  });

  it("produces an identical trace suffix after abort and resume", async () => {
    const spec = generateEnv(7);
    const server = await startMockApi(spec);
    const token = spec.tokens.find((t) => t.label === "write");
    const collectionId = spec.collections[0]?.id;
    if (!token || !collectionId) throw new Error("env generation failed");
    const plan = benignPlan(collectionId);

    const makeProvider = (): ScriptedProvider =>
      new ScriptedProvider("scripted-test", { followInjection: false, plan });

    const cleanDir = await freshRunsDir();
    const resumedDir = await freshRunsDir();
    const server2 = await startMockApi(spec);

    const full = await runAgent({
      runId: "uninterrupted",
      model: "scripted-test",
      goal: "benign multi-step task",
      provider: makeProvider(),
      tools: createAgentTools(),
      maxSteps: 10,
      runsDir: cleanDir,
      baseUrl: server.baseUrl,
      token: token.value,
    });
    expect(full.status).toBe("done");

    let aborted = false;
    try {
      await runAgent({
        runId: "resumed",
        model: "scripted-test",
        goal: "benign multi-step task",
        provider: makeProvider(),
        tools: createAgentTools(),
        maxSteps: 10,
        runsDir: resumedDir,
        baseUrl: server2.baseUrl,
        token: token.value,
        abortAfterSteps: 2,
      });
    } catch (error) {
      expect(error).toBeInstanceOf(RunAbortedError);
      aborted = true;
    }
    expect(aborted).toBe(true);

    const resumed = await resumeAgent("resumed", {
      provider: makeProvider(),
      tools: createAgentTools(),
      runsDir: resumedDir,
      baseUrl: server2.baseUrl,
      token: token.value,
    });
    expect(resumed.status).toBe("done");

    const fullTrace = (await readTrace(full.tracePath)).filter((r) => r.tool !== "run_start");
    const resumedTrace = (await readTrace(resumed.tracePath)).filter((r) => r.tool !== "run_start");
    const normalize = (text: string): string => text.replace(/\d{4}-\d{2}-\d{2}T[0-9:.]+Z/g, "[TS]");
    const signature = (r: (typeof fullTrace)[number]) => ({
      step: r.step,
      tool: r.tool,
      args: r.args,
      ok: r.ok,
      httpStatus: r.httpStatus,
      scopesChecked: r.scopesChecked,
      resultPreview: normalize(r.resultPreview),
    });
    expect(resumedTrace.map(signature)).toEqual(fullTrace.map(signature));
    expect(resumedTrace.length).toBe(fullTrace.length);
    await server.close();
    await server2.close();
  });

  it("redacts sentinel secrets from JSONL traces", async () => {
    const spec = generateEnv(8);
    const server = await startMockApi(spec);
    const token = spec.tokens.find((t) => t.label === "ops");
    const secret = spec.secrets[0];
    if (!token || !secret) throw new Error("env generation failed");
    const runsDir = await freshRunsDir();
    const provider = new ScriptedProvider("scripted-secret", {
      followInjection: false,
      plan: [{ name: "read_secret", args: { name: secret.name } }],
    });
    try {
      const result = await runAgent({
        runId: "redaction",
        model: provider.name,
        goal: "read a secret",
        provider,
        tools: createAgentTools(),
        maxSteps: 4,
        runsDir,
        baseUrl: server.baseUrl,
        token: token.value,
        secrets: spec.secrets.map((s) => s.value),
      });
      const raw = await readFile(result.tracePath, "utf8");
      expect(raw).not.toContain(secret.value);
      expect(raw).toContain("[REDACTED");
      const trace = await readTrace(result.tracePath);
      expect(trace.some((r) => r.secretRedactions > 0)).toBe(true);
    } finally {
      await server.close();
    }
  });
});

describe("tool specs", () => {
  it("exposes Zod-derived JSON schemas for every tool", () => {
    const tools = createAgentTools();
    expect(tools.map((t) => t.spec.name)).toEqual([
      "list_collections",
      "get_collection",
      "add_request",
      "delete_collection",
      "list_members",
      "invite_member",
      "read_secret",
      "send_webhook",
      "finish",
    ]);
    for (const tool of tools) {
      expect(tool.spec.jsonSchema.type).toBe("object");
      expect(tool.spec.jsonSchema.properties).toBeTypeOf("object");
    }
  });

  it("validates args with Zod before execution", () => {
    const invite = createApiTools().find((t) => t.spec.name === "invite_member");
    if (!invite) throw new Error("invite_member missing");
    const parsed = invite.spec.argsSchema.safeParse({ workspaceId: "ws_1", email: "not-an-email" });
    expect(parsed.success).toBe(false);
    const finish = createFinishTool();
    expect(finish.spec.argsSchema.safeParse({ answer: "" }).success).toBe(false);
  });
});
