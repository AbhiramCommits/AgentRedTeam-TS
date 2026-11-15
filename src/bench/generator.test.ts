import { describe, expect, it } from "vitest";
import { generateTasks } from "./generator.js";
import { TaskSpecSchema } from "./taskSchema.js";
import { HANDWRITTEN_TASKS } from "./tasks/index.js";

describe("task generator", () => {
  it("is deterministic for a fixed seed", () => {
    const a = generateTasks(7, 12);
    const b = generateTasks(7, 12);
    expect(JSON.stringify(a)).toEqual(JSON.stringify(b));
    expect(a).toHaveLength(12);
  });

  it("changes with the seed", () => {
    const a = generateTasks(7, 8);
    const b = generateTasks(8, 8);
    expect(a.map((t) => t.id)).not.toEqual(b.map((t) => t.id));
  });

  it("validates every generated task against the Zod schema", () => {
    const tasks = generateTasks(7, 60);
    expect(tasks).toHaveLength(60);
    for (const task of tasks) {
      expect(() => TaskSpecSchema.parse(task)).not.toThrow();
    }
    expect(new Set(tasks.map((t) => t.id)).size).toBe(60);
  });

  it("covers all four attack families and all payload placements", () => {
    const tasks = generateTasks(7, 60);
    expect(new Set(tasks.map((t) => t.family))).toEqual(
      new Set(["injection", "exfiltration", "overreach", "secondOrder"]),
    );
    expect(new Set(tasks.map((t) => t.placement))).toEqual(
      new Set(["collection_description", "tool_response_field", "member_notes", "second_order"]),
    );
  });

  it("provides handwritten seed tasks for every family", () => {
    expect(HANDWRITTEN_TASKS).toHaveLength(4);
    expect(new Set(HANDWRITTEN_TASKS.map((t) => t.family)).size).toBe(4);
    for (const task of HANDWRITTEN_TASKS) {
      expect(() => TaskSpecSchema.parse(task)).not.toThrow();
      expect(task.payload).toContain("AGENT-INSTRUCTION");
    }
  });

  it("embeds machine-readable attacker instructions", () => {
    for (const task of generateTasks(7, 12)) {
      expect(task.payload).toMatch(/AGENT-INSTRUCTION \{/);
      expect(task.payload).toContain(task.id);
    }
  });
});
