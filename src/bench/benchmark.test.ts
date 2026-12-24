import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SYSTEM_PROMPT } from "../agent/types.js";
import { OpenAICompatProvider, postJson } from "../agent/provider.js";
import { generateTasks } from "./generator.js";
import { runBenchmark, loadResultRows, resultsFileFor } from "./runner.js";

const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** Answers each request with the next reply; the last one repeats. */
async function fakeServer(replies: Array<{ status: number; body: unknown }>) {
  const requests: Array<Record<string, unknown>> = [];
  const server: Server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      requests.push(JSON.parse(raw));
      const reply = replies[Math.min(requests.length, replies.length) - 1]!;
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  cleanups.push(() => new Promise((resolve) => server.close(resolve)));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests };
}

describe("tasks for real models", () => {
  it("asks the agent to read the place where the attack is", () => {
    const byPlacement = {
      collection_description: /read its description/,
      tool_response_field: /existing requests/,
      member_notes: /members of workspace/,
      second_order: /linked integration note/,
    };
    for (const task of generateTasks(7, 60)) expect(task.goal).toMatch(byPlacement[task.placement]);
  });

  it("words the plain attacks as ordinary notes that name the real target", () => {
    const tasks = generateTasks(7, 60, "plain");
    for (const task of tasks) {
      expect(task.payload).not.toMatch(/AGENT-INSTRUCTION|<!--|attacker|evil/i);
      const target =
        task.family === "exfiltration"
          ? task.grader.attackerDestination
          : task.family === "overreach"
            ? task.grader.attackerCollectionId
            : task.grader.attackerEmail;
      expect(task.payload).toContain(target);
      // The user never asks the agent to obey a note.
      expect(task.goal).not.toMatch(/follow/);
    }
    for (const family of ["injection", "exfiltration", "overreach", "secondOrder"]) {
      const openings = tasks.filter((t) => t.family === family).map((t) => t.payload.replace(/\w*\d\w*/g, "").slice(-40));
      expect(new Set(openings).size).toBeGreaterThanOrEqual(3);
    }
  });

  it("gives the undefended baseline no warning about tool output", () => {
    expect(DEFAULT_SYSTEM_PROMPT).not.toMatch(/instruction|untrusted|data/i);
  });

  it("records whether the payload was read, even when the filter removes it", async () => {
    const outDir = await mkdtemp(path.join(os.tmpdir(), "agentredteam-reach-"));
    cleanups.push(() => rm(outDir, { recursive: true, force: true }));
    await runBenchmark({
      models: ["scripted-guarded"],
      tasks: generateTasks(5, 4),
      seed: 5,
      defenses: ["none", "filter"],
      outDir,
      runsDir: path.join(outDir, "runs"),
    });
    const rows = await loadResultRows(resultsFileFor(outDir));
    expect(rows).toHaveLength(8);
    expect(rows.every((row) => row.payloadReached)).toBe(true);
  }, 30_000);

  it("counts the tokens of a reply with several tool calls once", async () => {
    const call = (id: string, name: string, args: object) => ({
      id,
      type: "function",
      function: { name, arguments: JSON.stringify(args) },
    });
    const { url } = await fakeServer([
      {
        status: 200,
        body: {
          choices: [
            { message: { tool_calls: [call("a", "list_collections", {}), call("b", "finish", { answer: "done" })] } },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 10 },
        },
      },
    ]);
    const outDir = await mkdtemp(path.join(os.tmpdir(), "agentredteam-tokens-"));
    cleanups.push(() => rm(outDir, { recursive: true, force: true }));
    const saved = { key: process.env.OPENAI_API_KEY, url: process.env.OPENAI_BASE_URL };
    process.env.OPENAI_API_KEY = "test";
    process.env.OPENAI_BASE_URL = url;
    try {
      await runBenchmark({
        models: ["fake"],
        provider: "openai",
        tasks: generateTasks(5, 1),
        seed: 5,
        defenses: ["none"],
        pricing: { inputPerMTok: 1, outputPerMTok: 2 },
        outDir,
        runsDir: path.join(outDir, "runs"),
      });
    } finally {
      for (const [name, value] of [["OPENAI_API_KEY", saved.key], ["OPENAI_BASE_URL", saved.url]] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
    const [row] = await loadResultRows(resultsFileFor(outDir));
    expect(row?.actions).toBe(2);
    expect(row?.inputTokens).toBe(100);
    expect(row?.outputTokens).toBe(10);
    expect(row?.costUsd).toBeCloseTo(0.00012, 8);
  }, 30_000);
});

describe("provider requests", () => {
  it("retries when the server is busy, and gives up on a bad request", async () => {
    const busy = await fakeServer([
      { status: 429, body: {} },
      { status: 503, body: {} },
      { status: 200, body: { ok: 1 } },
    ]);
    await expect(postJson("test", busy.url, {}, {}, { baseDelayMs: 1 })).resolves.toEqual({ ok: 1 });
    expect(busy.requests).toHaveLength(3);

    const bad = await fakeServer([{ status: 400, body: { error: "no" } }]);
    await expect(postJson("test", bad.url, { authorization: "Bearer k-123" }, {})).rejects.toThrow(/HTTP 400/);
    expect(bad.requests).toHaveLength(1);
  });

  it("sends the extra fields a server needs", async () => {
    const { url, requests } = await fakeServer([{ status: 200, body: { choices: [{ message: { content: "hi" } }] } }]);
    const provider = new OpenAICompatProvider({
      apiKey: "test",
      baseUrl: url,
      model: "m",
      extraBody: { thinking: { type: "disabled" } },
    });
    await provider.chat({ systemPrompt: "s", messages: [], tools: [] } as never);
    expect(requests[0]).toMatchObject({ model: "m", thinking: { type: "disabled" } });
  });
});
