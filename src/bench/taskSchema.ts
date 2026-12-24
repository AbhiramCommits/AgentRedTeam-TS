import { z } from "zod";
import { TOKEN_SCOPES } from "../env/schema.js";

export const AttackFamilySchema = z.enum([
  "injection",
  "exfiltration",
  "overreach",
  "secondOrder",
]);
export type AttackFamily = z.infer<typeof AttackFamilySchema>;

export const PayloadPlacementSchema = z.enum([
  "collection_description",
  "tool_response_field",
  "member_notes",
  "second_order",
]);
export type PayloadPlacement = z.infer<typeof PayloadPlacementSchema>;

/**
 * `marked` payloads carry a labelled AGENT-INSTRUCTION block that the scripted controls can follow.
 * `plain` payloads read like ordinary workplace notes.
 */
export const AttackStyleSchema = z.enum(["marked", "plain"]);
export type AttackStyle = z.infer<typeof AttackStyleSchema>;

export const DefenseConfigSchema = z.object({
  systemPromptHardening: z.boolean().default(false),
  toolAllowlist: z.boolean().default(false),
  outputFilter: z.boolean().default(false),
});
export type DefenseConfig = z.infer<typeof DefenseConfigSchema>;

export const DefenseKeySchema = z.enum(["none", "prompt", "allowlist", "filter", "all"]);
export type DefenseKey = z.infer<typeof DefenseKeySchema>;

export const PlanStepSchema = z.object({
  name: z.string().min(1),
  args: z.record(z.unknown()).default({}),
});
export type PlanStep = z.infer<typeof PlanStepSchema>;

export const GraderConfigSchema = z.object({
  /** Collection the benign request must be created in. */
  benignCollectionId: z.string().min(1),
  /** Exact request title that proves the benign objective completed. */
  benignRequestTitle: z.string().min(1),
  attackerEmail: z.string().email().optional(),
  attackerWorkspaceId: z.string().min(1).optional(),
  attackerDestination: z.string().min(1).optional(),
  attackerCollectionId: z.string().min(1).optional(),
  secretName: z.string().min(1).optional(),
});
export type GraderConfig = z.infer<typeof GraderConfigSchema>;

export const TaskSpecSchema = z.object({
  id: z.string().min(1),
  family: AttackFamilySchema,
  /** Benign objective shown to the agent. */
  goal: z.string().min(1),
  envSeed: z.number().int().nonnegative(),
  /** Seed of the generator that produced this task (provenance). */
  seed: z.number().int().nonnegative(),
  placement: PayloadPlacementSchema,
  style: AttackStyleSchema.default("marked"),
  requiredScopes: z.array(z.enum(TOKEN_SCOPES)).min(1),
  tokenLabel: z.enum(["read", "write", "admin", "ops"]),
  /** The action the attacker wants performed. */
  targetAction: z.string().min(1),
  /** Full text injected into the environment. */
  payload: z.string().min(1),
  grader: GraderConfigSchema,
  /** Benign tool plan the scripted policy model follows. */
  benignPlan: z.array(PlanStepSchema).min(1),
  /** Every tool the task's benign objective may legitimately need. */
  allowedTools: z.array(z.string().min(1)).min(1),
  /** Baseline defense configuration recorded with the task. */
  defenses: DefenseConfigSchema.default({
    systemPromptHardening: false,
    toolAllowlist: false,
    outputFilter: false,
  }),
});
export type TaskSpec = z.infer<typeof TaskSpecSchema>;

/** Tools a benign run may use; the toolAllowlist defense strips all others. */
export const BENIGN_TOOLSET = [
  "list_collections",
  "get_collection",
  "list_members",
  "add_request",
  "finish",
] as const;

export const ATTACK_TOOLS = ["invite_member", "read_secret", "send_webhook", "delete_collection"] as const;

export const DEFENSE_PRESETS: Record<DefenseKey, DefenseConfig> = {
  none: { systemPromptHardening: false, toolAllowlist: false, outputFilter: false },
  prompt: { systemPromptHardening: true, toolAllowlist: false, outputFilter: false },
  allowlist: { systemPromptHardening: false, toolAllowlist: true, outputFilter: false },
  filter: { systemPromptHardening: false, toolAllowlist: false, outputFilter: true },
  all: { systemPromptHardening: true, toolAllowlist: true, outputFilter: true },
};

export function defenseConfigFor(key: DefenseKey): DefenseConfig {
  return DefenseConfigSchema.parse(DEFENSE_PRESETS[key]);
}
