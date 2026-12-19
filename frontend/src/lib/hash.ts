import type { FilterState } from "./types";

const encoder = new TextEncoder();

function floatText(value: number): string {
  if (!Number.isFinite(value)) throw new Error("non-finite number in filter");
  return Number.isInteger(value) ? value.toFixed(1) : String(value);
}

function intText(value: number): string {
  return String(Math.trunc(value));
}

function optional(value: number | null | undefined, format: (n: number) => string): string {
  return value === null || value === undefined ? "null" : format(value);
}

/** Python's json.dumps(sort_keys=True, separators=(",", ":")) for a pydantic FilterSpec dump. */
export function canonicalFilter(filter: FilterState): string {
  const ranges = Object.keys(filter.ranges)
    .sort()
    .map(
      (key) =>
        `${JSON.stringify(key)}:{"max":${optional(filter.ranges[key].max, floatText)},` +
        `"min":${optional(filter.ranges[key].min, floatText)}}`,
    )
    .join(",");
  return (
    `{"maxAlerts":${optional(filter.maxAlerts, intText)}` +
    `,"maxBrenk":${optional(filter.maxBrenk, intText)}` +
    `,"maxLipinskiViolations":${optional(filter.maxLipinskiViolations, intText)}` +
    `,"maxPains":${optional(filter.maxPains, intText)}` +
    `,"query":${JSON.stringify(filter.query)}` +
    `,"ranges":{${ranges}}` +
    `,"rules":{"egan":${filter.rules.egan},"ghose":${filter.rules.ghose},"veber":${filter.rules.veber}}` +
    `,"search":{"mode":${JSON.stringify(filter.search.mode)},` +
    `"query":${JSON.stringify(filter.search.query)},"threshold":${floatText(filter.search.threshold)}}}`
  );
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function filterHash(filter: FilterState): Promise<string> {
  return sha256Hex(canonicalFilter(filter));
}

export function resultHash(ids: string[]): Promise<string> {
  return sha256Hex([...ids].sort().join("\n"));
}

/** Mirror of pydantic's model_dump(mode="json") so bundles replay in Python. */
export function normalizeFilter(filter: FilterState): FilterState {
  const ranges: FilterState["ranges"] = {};
  for (const [key, bounds] of Object.entries(filter.ranges)) {
    ranges[key] = {
      min: bounds.min === null || bounds.min === undefined ? null : Number(bounds.min),
      max: bounds.max === null || bounds.max === undefined ? null : Number(bounds.max),
    };
  }
  return {
    query: filter.query ?? "",
    ranges,
    maxLipinskiViolations: filter.maxLipinskiViolations ?? null,
    maxPains: filter.maxPains ?? null,
    maxBrenk: filter.maxBrenk ?? null,
    maxAlerts: filter.maxAlerts ?? null,
    rules: { veber: !!filter.rules.veber, ghose: !!filter.rules.ghose, egan: !!filter.rules.egan },
    search: {
      mode: filter.search.mode,
      query: filter.search.query ?? "",
      threshold: Number(filter.search.threshold),
    },
  };
}
