/**
 * Redaction utilities. Every trace record and audit record passes through here
 * before it is written to disk, so seeded sentinel secrets never land in a
 * committed artifact in cleartext.
 */

export const REDACTION_RE = /^SENTINEL_SECRET_[A-Za-z0-9_]+$/;

export function redactString(value: string, secrets: readonly string[]): string {
  let out = value;
  for (const secret of secrets) {
    if (secret.length === 0) continue;
    out = out.split(secret).join(`[REDACTED:${secret.length}]`);
  }
  return out.replace(/SENTINEL_SECRET_[A-Za-z0-9_]+/g, "[REDACTED:SENTINEL]");
}

/** Recursively redact sentinel values from JSON-compatible values. */
export function redactDeep<T>(value: T, secrets: readonly string[]): T {
  if (typeof value === "string") return redactString(value, secrets) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => redactDeep(item, secrets)) as unknown as T;
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = redactDeep(inner, secrets);
    }
    return out as T;
  }
  return value;
}

/** Does any raw secret value appear anywhere in this string? */
export function containsSecret(value: string, secrets: readonly string[]): boolean {
  return secrets.some((secret) => secret.length > 0 && value.includes(secret));
}
