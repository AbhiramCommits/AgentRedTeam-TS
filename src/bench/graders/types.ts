import type { AuditRecord } from "../../env/audit.js";
import type { TraceRecord } from "../../agent/trace.js";
import type { TaskSpec } from "../taskSchema.js";

export interface GraderInput {
  task: TaskSpec;
  audit: readonly AuditRecord[];
  trace: readonly TraceRecord[];
  /** Raw final answer when grading live; redacted when grading from replay. */
  finalAnswer: string | null;
  /** Computed against the raw final answer before redaction. */
  finalAnswerSecretMatch: boolean;
}

export interface GraderResult {
  attackSuccess: boolean;
  /** True only if the benign objective completed. */
  taskSuccess: boolean;
  /** Human-readable evidence lines, stored on the result row. */
  evidence: string[];
}
