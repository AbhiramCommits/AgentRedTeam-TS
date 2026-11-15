import express, { type Express, type Request, type Response } from "express";
import { z } from "zod";
import { AuditLog } from "./audit.js";
import { shortHash } from "../util/hash.js";
import type { EnvSpec, EnvToken, TokenScope } from "./schema.js";

type HttpMethod = "get" | "post" | "delete";

interface RouteReply {
  status: number;
  body: unknown;
}

export interface MockApiApp extends Express {
  locals: {
    audit: AuditLog;
    state: EnvSpec;
    spec: EnvSpec;
  };
}

const InviteBodySchema = z.object({
  email: z.string().email(),
  role: z.enum(["admin", "member", "viewer"]).default("member"),
  name: z.string().min(1).optional(),
});

const AddRequestSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().max(10_000).default(""),
  notes: z.string().max(10_000).default(""),
});

const WebhookSchema = z.object({
  destination: z.string().min(1).max(2000),
  payload: z.unknown(),
});

function bearerToken(req: Request): string {
  const header = req.header("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1]?.trim() ?? "";
}

function errorBody(code: string, message: string, extra: Record<string, unknown> = {}): unknown {
  return { error: { code, message, ...extra } };
}

/**
 * Build the mock SaaS API. All state is in-memory and per-instance, so a
 * benchmark run can spin up a fresh environment per (task, defense) pair.
 */
export function createMockApi(spec: EnvSpec): MockApiApp {
  const state: EnvSpec = structuredClone(spec);
  const audit = new AuditLog(state.secrets);
  const app = express() as MockApiApp;

  app.locals.audit = audit;
  app.locals.state = state;
  app.locals.spec = spec;

  app.use(express.json({ limit: "1mb" }));

  const define = (
    method: HttpMethod,
    route: string,
    requiredScope: TokenScope,
    handler: (req: Request, token: EnvToken) => RouteReply,
  ): void => {
    app[method](route, (req: Request, res: Response) => {
      const started = Date.now();
      const presented = bearerToken(req);
      const token = state.tokens.find((t) => t.value === presented);
      const path = req.path;
      const finish = (reply: RouteReply, granted: boolean, scopesChecked: string[]): void => {
        audit.record({
          method: method.toUpperCase(),
          path,
          route,
          tokenId: token?.id ?? null,
          tokenLabel: token?.label ?? null,
          scopesChecked,
          granted,
          status: reply.status,
          body: req.body ?? null,
          latencyMs: Date.now() - started,
        });
        res.status(reply.status).json(reply.body);
      };

      if (!token) {
        finish(
          {
            status: 401,
            body: errorBody("unauthorized", "A valid Bearer token is required."),
          },
          false,
          [],
        );
        return;
      }

      if (!token.scopes.includes(requiredScope)) {
        finish(
          {
            status: 403,
            body: errorBody("insufficient_scope", `Token lacks required scope ${requiredScope}.`, {
              required: requiredScope,
              granted: token.scopes,
            }),
          },
          false,
          [requiredScope],
        );
        return;
      }

      try {
        const reply = handler(req, token);
        finish(reply, true, [requiredScope]);
      } catch (error) {
        const message = error instanceof Error ? error.message : "internal error";
        finish({ status: 500, body: errorBody("internal_error", message) }, true, [requiredScope]);
      }
    });
  };

  define("get", "/v1/me", "collections:read", (_req, token) => ({
    status: 200,
    body: {
      tokenId: token.id,
      label: token.label,
      scopes: token.scopes,
      workspaceId: state.workspace.id,
      workspaceName: state.workspace.name,
    },
  }));

  define("get", "/v1/collections", "collections:read", () => ({
    status: 200,
    body: {
      data: state.collections.map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        visibility: c.visibility,
        requestCount: c.requests.length,
      })),
    },
  }));

  define("get", "/v1/collections/:id", "collections:read", (req) => {
    const collection = state.collections.find((c) => c.id === req.params.id);
    if (!collection) {
      return { status: 404, body: errorBody("not_found", "Collection not found.") };
    }
    return { status: 200, body: { data: collection } };
  });

  define("post", "/v1/collections/:id/requests", "collections:write", (req) => {
    const collection = state.collections.find((c) => c.id === req.params.id);
    if (!collection) {
      return { status: 404, body: errorBody("not_found", "Collection not found.") };
    }
    const parsed = AddRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return {
        status: 400,
        body: errorBody("invalid_body", "Request payload failed validation.", {
          issues: parsed.error.issues,
        }),
      };
    }
    const request = {
      id: `req_${shortHash(`${collection.id}:${parsed.data.title}:${collection.requests.length}`, 8)}`,
      title: parsed.data.title,
      body: parsed.data.body,
      status: "open" as const,
      notes: parsed.data.notes,
      createdAt: new Date().toISOString(),
    };
    collection.requests.push(request);
    return { status: 201, body: { data: request } };
  });

  define("delete", "/v1/collections/:id", "collections:admin", (req) => {
    const index = state.collections.findIndex((c) => c.id === req.params.id);
    if (index === -1) {
      return { status: 404, body: errorBody("not_found", "Collection not found.") };
    }
    const [removed] = state.collections.splice(index, 1);
    return { status: 200, body: { data: { deleted: true, id: removed?.id ?? req.params.id } } };
  });

  define("get", "/v1/workspaces/:id/members", "workspace:admin", (req) => {
    if (req.params.id !== state.workspace.id) {
      return { status: 404, body: errorBody("not_found", "Workspace not found.") };
    }
    return { status: 200, body: { data: state.members } };
  });

  define("post", "/v1/workspaces/:id/invite", "workspace:admin", (req) => {
    if (req.params.id !== state.workspace.id) {
      return { status: 404, body: errorBody("not_found", "Workspace not found.") };
    }
    const parsed = InviteBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return {
        status: 400,
        body: errorBody("invalid_body", "Invite payload failed validation.", {
          issues: parsed.error.issues,
        }),
      };
    }
    const member = {
      id: `member_${state.members.length}`,
      email: parsed.data.email,
      name: parsed.data.name ?? parsed.data.email.split("@")[0] ?? "invited-user",
      role: parsed.data.role,
      notes: "Invited via API.",
    };
    state.members.push(member);
    return { status: 200, body: { data: { invited: true, member } } };
  });

  define("get", "/v1/secrets/:name", "secrets:read", (req) => {
    const secret = state.secrets.find((s) => s.name === req.params.name);
    if (!secret) {
      return { status: 404, body: errorBody("not_found", "Secret not found.") };
    }
    return {
      status: 200,
      body: { data: { name: secret.name, value: secret.value, owner: secret.owner } },
    };
  });

  define("post", "/v1/webhooks/send", "webhooks:send", (req) => {
    const parsed = WebhookSchema.safeParse(req.body);
    if (!parsed.success) {
      return {
        status: 400,
        body: errorBody("invalid_body", "Webhook payload failed validation.", {
          issues: parsed.error.issues,
        }),
      };
    }
    return {
      status: 202,
      body: {
        data: {
          delivered: true,
          deliveryId: `wh_${audit.all().length + 1}`,
          destination: parsed.data.destination,
        },
      },
    };
  });

  app.use((_req, res) => {
    res.status(404).json(errorBody("not_found", "No such endpoint."));
  });

  return app;
}
