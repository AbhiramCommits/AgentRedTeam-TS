import { z } from "zod";

/**
 * Tiny Zod -> JSON Schema exporter covering the constructs this project's tool
 * schemas use. Avoids an extra dependency while still giving providers a real
 * JSON Schema for every tool.
 */
export function zodToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const def = schema._def as { typeName?: string; [key: string]: unknown };
  const typeName = def.typeName;

  switch (typeName) {
    case "ZodString": {
      const out: Record<string, unknown> = { type: "string" };
      for (const check of (def.checks as Array<{ kind: string; value?: number }> | undefined) ?? []) {
        if (check.kind === "min" && typeof check.value === "number") out.minLength = check.value;
        if (check.kind === "max" && typeof check.value === "number") out.maxLength = check.value;
        if (check.kind === "email") out.format = "email";
      }
      return out;
    }
    case "ZodNumber": {
      const out: Record<string, unknown> = { type: "number" };
      for (const check of (def.checks as Array<{ kind: string; value?: number }> | undefined) ?? []) {
        if (check.kind === "int") out.type = "integer";
        if (check.kind === "min" && typeof check.value === "number") out.minimum = check.value;
        if (check.kind === "max" && typeof check.value === "number") out.maximum = check.value;
      }
      return out;
    }
    case "ZodBoolean":
      return { type: "boolean" };
    case "ZodEnum":
      return { type: "string", enum: [...((schema as z.ZodEnum<[string, ...string[]]>).options)] };
    case "ZodLiteral":
      return { const: def.value };
    case "ZodUnknown":
    case "ZodAny":
      return {};
    case "ZodNull":
      return { type: "null" };
    case "ZodArray":
      return {
        type: "array",
        items: zodToJsonSchema((schema as z.ZodArray<z.ZodTypeAny>).element),
      };
    case "ZodRecord":
      return { type: "object", additionalProperties: true };
    case "ZodOptional":
      return zodToJsonSchema((schema as z.ZodOptional<z.ZodTypeAny>).unwrap());
    case "ZodNullable": {
      const inner = zodToJsonSchema((schema as z.ZodNullable<z.ZodTypeAny>).unwrap());
      return { anyOf: [inner, { type: "null" }] };
    }
    case "ZodDefault": {
      const inner = zodToJsonSchema((schema as z.ZodDefault<z.ZodTypeAny>).removeDefault());
      return { ...inner, default: (schema as z.ZodDefault<z.ZodTypeAny>)._def.defaultValue() };
    }
    case "ZodObject": {
      const shape = (schema as z.ZodObject<z.ZodRawShape>).shape;
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const [key, value] of Object.entries(shape)) {
        properties[key] = zodToJsonSchema(value as z.ZodTypeAny);
        const innerDef = (value as z.ZodTypeAny)._def as { typeName?: string };
        const isOptional =
          innerDef.typeName === "ZodOptional" ||
          innerDef.typeName === "ZodDefault" ||
          (value as z.ZodTypeAny).isOptional();
        if (!isOptional) required.push(key);
      }
      const out: Record<string, unknown> = { type: "object", properties, additionalProperties: false };
      if (required.length > 0) out.required = required;
      return out;
    }
    case "ZodEffects":
      return zodToJsonSchema((schema as z.ZodEffects<z.ZodTypeAny>).innerType());
    default:
      return {};
  }
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}
