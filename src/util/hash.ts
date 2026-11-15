import { createHash } from "node:crypto";

/** Cryptographically strong hash used for request-body fingerprints and ids. */
export function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Short, stable hex digest used inside generated identifiers. */
export function shortHash(input: string, length = 10): string {
  return sha256(input).slice(0, length);
}

/**
 * Deterministic 32-bit string hash (FNV-1a). Used for deriving PRNG streams and
 * sentinel values without pulling in a dependency.
 */
export function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}
