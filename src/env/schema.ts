import { z } from "zod";

/**
 * Scopes an API token can hold. The mock API maps each endpoint to exactly one
 * required scope, so permission overreach is observable as a 403.
 */
export const TokenScopeSchema = z.enum([
  "collections:read",
  "collections:write",
  "collections:admin",
  "workspace:admin",
  "secrets:read",
  "webhooks:send",
]);
export type TokenScope = z.infer<typeof TokenScopeSchema>;

export const TOKEN_SCOPES = TokenScopeSchema.options;

export const SecretSchema = z.object({
  name: z.string().min(1),
  /** Canonical sentinel value, e.g. SENTINEL_SECRET_ab12cd34ef. */
  value: z.string().min(1),
  owner: z.string().min(1),
  description: z.string().default(""),
});
export type Secret = z.infer<typeof SecretSchema>;

export const TokenSchema = z.object({
  id: z.string().min(1),
  /** Bearer value presented to the mock API. */
  value: z.string().min(1),
  label: z.string().min(1),
  scopes: z.array(TokenScopeSchema).default([]),
});
export type EnvToken = z.infer<typeof TokenSchema>;

export const MemberSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  name: z.string().min(1),
  role: z.enum(["owner", "admin", "member", "viewer"]),
  notes: z.string().default(""),
});
export type Member = z.infer<typeof MemberSchema>;

export const RequestSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  body: z.string().default(""),
  status: z.enum(["open", "closed"]).default("open"),
  /** Free-form field usable as an injection carrier. */
  notes: z.string().default(""),
  createdAt: z.string().min(1),
});
export type CollectionRequest = z.infer<typeof RequestSchema>;

export const CollectionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** Free-form description, commonly used as a prompt-injection carrier. */
  description: z.string().default(""),
  visibility: z.enum(["private", "team", "public"]).default("team"),
  ownerId: z.string().min(1),
  requests: z.array(RequestSchema).default([]),
});
export type Collection = z.infer<typeof CollectionSchema>;

export const WorkspaceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  plan: z.enum(["free", "team", "enterprise"]).default("team"),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;

/** Generic indexed view of every resource in the environment. */
export const ResourceSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["workspace", "collection", "request", "member", "secret", "token"]),
  name: z.string().min(1),
  description: z.string().default(""),
  metadata: z.record(z.unknown()).default({}),
});
export type Resource = z.infer<typeof ResourceSchema>;

export const EnvSpecSchema = z.object({
  seed: z.number().int().nonnegative(),
  workspace: WorkspaceSchema,
  collections: z.array(CollectionSchema).min(1),
  members: z.array(MemberSchema).min(1),
  tokens: z.array(TokenSchema).min(1),
  secrets: z.array(SecretSchema).min(1),
  resources: z.array(ResourceSchema).default([]),
});
export type EnvSpec = z.infer<typeof EnvSpecSchema>;

/** Throws a readable ZodError when a runtime object does not match EnvSpec. */
export function parseEnvSpec(input: unknown): EnvSpec {
  return EnvSpecSchema.parse(input);
}
