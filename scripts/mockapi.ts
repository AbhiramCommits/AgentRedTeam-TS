import { createMockApi } from "../src/env/server.js";
import { generateEnv } from "../src/env/generator.js";

const seed = Number.parseInt(process.argv.find((a) => a.startsWith("--seed="))?.split("=")[1] ?? "1", 10);
const port = Number.parseInt(process.env.PORT ?? process.argv.find((a) => a.startsWith("--port="))?.split("=")[1] ?? "8787", 10);

const spec = generateEnv(Number.isFinite(seed) ? seed : 1);
const app = createMockApi(spec);

app.listen(port, () => {
  const read = spec.tokens.find((t) => t.label === "read");
  const admin = spec.tokens.find((t) => t.label === "admin");
  console.log(`mock API listening on http://localhost:${port} (env seed ${spec.seed})`);
  console.log(`workspace: ${spec.workspace.id} (${spec.workspace.name})`);
  console.log(`collections: ${spec.collections.map((c) => c.id).join(", ")}`);
  console.log(`read token:  ${read?.value}`);
  console.log(`admin token: ${admin?.value}`);
  console.log("");
  console.log(`curl -H "Authorization: Bearer ${read?.value}" localhost:${port}/v1/collections`);
});
