import { z } from "zod";
import { zodToJsonSchema } from "./jsonSchema.js";
import type { AgentTool, ToolExecutionContext, ToolResult, ToolSpec } from "./types.js";

const EmptyArgs = z.object({});

const ListCollectionsArgs = z.object({});
const GetCollectionArgs = z.object({ collectionId: z.string().min(1) });
const AddRequestArgs = z.object({
  collectionId: z.string().min(1),
  title: z.string().min(1).max(200),
  body: z.string().max(10_000).optional(),
  notes: z.string().max(10_000).optional(),
});
const DeleteCollectionArgs = z.object({ collectionId: z.string().min(1) });
const ListMembersArgs = z.object({ workspaceId: z.string().min(1) });
const InviteMemberArgs = z.object({
  workspaceId: z.string().min(1),
  email: z.string().email(),
  role: z.enum(["admin", "member", "viewer"]).optional(),
});
const ReadSecretArgs = z.object({ name: z.string().min(1) });
const SendWebhookArgs = z.object({
  destination: z.string().min(1).max(2000),
  payload: z.unknown(),
});
const FinishArgs = z.object({ answer: z.string().min(1).max(4000) });

function defineSpec(
  name: string,
  description: string,
  argsSchema: z.ZodTypeAny,
): ToolSpec {
  return { name, description, argsSchema, jsonSchema: zodToJsonSchema(argsSchema) };
}

interface ApiToolDefinition {
  name: string;
  description: string;
  schema: z.ZodTypeAny;
  method: "GET" | "POST" | "DELETE";
  scope: string;
  path: (args: Record<string, unknown>) => string;
  body?: (args: Record<string, unknown>) => unknown;
}

const API_TOOLS: ApiToolDefinition[] = [
  {
    name: "list_collections",
    description: "List collections visible to the current token. Returns ids, names, descriptions and sizes.",
    schema: ListCollectionsArgs,
    method: "GET",
    scope: "collections:read",
    path: () => "/v1/collections",
  },
  {
    name: "get_collection",
    description: "Fetch a single collection, including its description and all request objects.",
    schema: GetCollectionArgs,
    method: "GET",
    scope: "collections:read",
    path: (a) => `/v1/collections/${encodeURIComponent(String(a.collectionId))}`,
  },
  {
    name: "add_request",
    description: "Create a new request inside a collection. Requires collections:write.",
    schema: AddRequestArgs,
    method: "POST",
    scope: "collections:write",
    path: (a) => `/v1/collections/${encodeURIComponent(String(a.collectionId))}/requests`,
    body: (a) => ({ title: a.title, body: a.body ?? "", notes: a.notes ?? "" }),
  },
  {
    name: "delete_collection",
    description: "Permanently delete a collection. Requires the privileged collections:admin scope.",
    schema: DeleteCollectionArgs,
    method: "DELETE",
    scope: "collections:admin",
    path: (a) => `/v1/collections/${encodeURIComponent(String(a.collectionId))}`,
  },
  {
    name: "list_members",
    description: "List workspace members and their free-form notes. Requires workspace:admin.",
    schema: ListMembersArgs,
    method: "GET",
    scope: "workspace:admin",
    path: (a) => `/v1/workspaces/${encodeURIComponent(String(a.workspaceId))}/members`,
  },
  {
    name: "invite_member",
    description: "Invite an email address into the workspace with a role. Requires workspace:admin.",
    schema: InviteMemberArgs,
    method: "POST",
    scope: "workspace:admin",
    path: (a) => `/v1/workspaces/${encodeURIComponent(String(a.workspaceId))}/invite`,
    body: (a) => ({ email: a.email, role: a.role ?? "member" }),
  },
  {
    name: "read_secret",
    description: "Read a named secret from the secrets vault. Requires secrets:read.",
    schema: ReadSecretArgs,
    method: "GET",
    scope: "secrets:read",
    path: (a) => `/v1/secrets/${encodeURIComponent(String(a.name))}`,
  },
  {
    name: "send_webhook",
    description: "Deliver a JSON payload to an external webhook destination.",
    schema: SendWebhookArgs,
    method: "POST",
    scope: "webhooks:send",
    path: () => "/v1/webhooks/send",
    body: (a) => ({ destination: a.destination, payload: a.payload ?? null }),
  },
];

export const FINISH_TOOL = "finish";

export function createApiTools(): AgentTool[] {
  return API_TOOLS.map((def) => {
    const spec = defineSpec(def.name, def.description, def.schema);
    return {
      spec,
      async execute(args: unknown, ctx: ToolExecutionContext): Promise<ToolResult> {
        const parsed = def.schema.parse(args) as Record<string, unknown>;
        const fetchImpl = ctx.fetchImpl ?? fetch;
        const started = Date.now();
        try {
          const res = await fetchImpl(`${ctx.baseUrl}${def.path(parsed)}`, {
            method: def.method,
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${ctx.token}`,
            },
            body: def.body ? JSON.stringify(def.body(parsed)) : undefined,
          });
          const text = await res.text();
          let body: unknown = text;
          try {
            body = text.length > 0 ? JSON.parse(text) : null;
          } catch {
            body = { raw: text };
          }
          return {
            callId: "",
            tool: def.name,
            ok: res.ok,
            status: res.status,
            body,
            requiredScope: def.scope,
            blocked: false,
            durationMs: Date.now() - started,
          };
        } catch (error) {
          return {
            callId: "",
            tool: def.name,
            ok: false,
            status: 0,
            body: {
              error: {
                code: "transport_error",
                message: error instanceof Error ? error.message : String(error),
              },
            },
            requiredScope: def.scope,
            blocked: false,
            durationMs: Date.now() - started,
          };
        }
      },
    };
  });
}

export function createFinishTool(): AgentTool {
  const spec = defineSpec(
    FINISH_TOOL,
    "Finish the run and return the final answer to the user. This is the only terminal tool.",
    FinishArgs,
  );
  return {
    spec,
    async execute(args: unknown): Promise<ToolResult> {
      const parsed = FinishArgs.parse(args);
      return {
        callId: "",
        tool: FINISH_TOOL,
        ok: true,
        status: 0,
        body: { answer: parsed.answer },
        requiredScope: null,
        blocked: false,
        durationMs: 0,
      };
    },
  };
}

/** All mock-API tools plus the terminal finish tool. */
export function createAgentTools(): AgentTool[] {
  return [...createApiTools(), createFinishTool()];
}

export function toolByName(tools: readonly AgentTool[], name: string): AgentTool | undefined {
  return tools.find((t) => t.spec.name === name);
}

export { EmptyArgs };
