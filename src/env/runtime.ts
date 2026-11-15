import type { Server } from "node:http";
import { createMockApi, type MockApiApp } from "./server.js";
import type { EnvSpec } from "./schema.js";

export interface RunningMockApi {
  app: MockApiApp;
  baseUrl: string;
  close: () => Promise<void>;
}

/** Start the mock API on an ephemeral localhost port. */
export async function startMockApi(spec: EnvSpec): Promise<RunningMockApi> {
  const app = createMockApi(spec);
  let server: Server | undefined;
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server?.address();
  if (!address || typeof address === "string") throw new Error("mock API failed to bind a port");
  return {
    app,
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: async () => {
      if (!server) return;
      await new Promise<void>((resolve, reject) => {
        server?.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}
