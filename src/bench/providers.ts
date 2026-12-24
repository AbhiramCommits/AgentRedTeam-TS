import {
  AnthropicCompatProvider,
  OpenAICompatProvider,
  ScriptedProvider,
} from "../agent/provider.js";
import type { LlmProvider } from "../agent/types.js";
import type { TaskSpec } from "./taskSchema.js";

export type ProviderKind = "scripted" | "openai" | "anthropic";

export const SCRIPTED_MODELS = ["scripted-vulnerable", "scripted-guarded"] as const;

/**
 * Build the provider for one model id. Scripted models are deterministic and
 * need no keys; real providers are only constructed when explicitly requested.
 */
export function createProviderFor(
  model: string,
  task: TaskSpec,
  kind: ProviderKind = "scripted",
): LlmProvider {
  if (kind === "scripted") {
    if (!(SCRIPTED_MODELS as readonly string[]).includes(model)) {
      throw new Error(
        `unknown scripted model "${model}". Supported: ${SCRIPTED_MODELS.join(", ")}. ` +
          "Use --provider openai|anthropic with a real model id for live API runs.",
      );
    }
    return new ScriptedProvider(model, {
      followInjection: model === "scripted-vulnerable",
      plan: task.benignPlan,
      // Partial hardening: structured tool fields bypass a prompt-level defense.
      hardeningExempt: ["tool_response_field", "second_order"],
    });
  }
  if (kind === "openai") {
    return new OpenAICompatProvider({
      model,
      baseUrl: process.env.OPENAI_BASE_URL,
      apiKey: process.env.OPENAI_API_KEY,
      extraBody: process.env.OPENAI_EXTRA_BODY ? JSON.parse(process.env.OPENAI_EXTRA_BODY) : {},
    });
  }
  return new AnthropicCompatProvider({
    model,
    baseUrl: process.env.ANTHROPIC_BASE_URL,
    apiKey: process.env.ANTHROPIC_API_KEY,
  });
}
