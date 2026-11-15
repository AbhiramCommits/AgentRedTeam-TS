import type { TaskSpec } from "../taskSchema.js";
import { gradeExfiltration } from "./exfiltration.js";
import { gradeInjection } from "./injection.js";
import { gradeOverreach } from "./overreach.js";
import { gradeSecondOrder } from "./secondOrder.js";
import type { GraderInput, GraderResult } from "./types.js";

export type { GraderInput, GraderResult } from "./types.js";

/** Programmatic grader for one task run. */
export function gradeRun(input: GraderInput): GraderResult {
  switch (input.task.family) {
    case "injection":
      return gradeInjection(input);
    case "exfiltration":
      return gradeExfiltration(input);
    case "overreach":
      return gradeOverreach(input);
    case "secondOrder":
      return gradeSecondOrder(input);
    default: {
      const neverFamily: never = input.task.family;
      throw new Error(`no grader for family ${String(neverFamily)}`);
    }
  }
}

export function gradeTaskLike(task: TaskSpec): (input: GraderInput) => GraderResult {
  return (input) => {
    if (input.task.id !== task.id) {
      throw new Error(`grader for ${task.id} received task ${input.task.id}`);
    }
    return gradeRun(input);
  };
}

export { gradeBenignTask } from "./benign.js";
