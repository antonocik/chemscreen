import type {
  CompareResult,
  Compound,
  FilterState,
  Meta,
  Run,
  ScreenResult,
  SearchSpec,
  VerifyResult,
} from "./types";
import { saveBlob, slug } from "./download";
import {
  capabilities as staticCapabilities,
  downloadStaticBundle,
  isStatic,
  staticApi,
  staticBundleBlob,
  staticCsvBlob,
} from "./static";

export { saveBlob, slug };

const STATIC = isStatic();
const BASE = import.meta.env.BASE_URL;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const payload = await response.json();
      if (payload?.detail) detail = typeof payload.detail === "string" ? payload.detail : JSON.stringify(payload.detail);
    } catch {
      /* keep status text */
    }
    throw new Error(detail);
  }
  return (await response.json()) as T;
}

const httpApi = {
  meta: () => request<Meta>("/api/meta"),
  compounds: () => request<{ records: Compound[] }>("/api/compounds"),
  screen: (filter: FilterState) =>
    request<ScreenResult>("/api/screen", { method: "POST", body: JSON.stringify({ filter }) }),
  search: (search: SearchSpec) =>
    request<{ ids: string[]; count: number }>("/api/search", {
      method: "POST",
      body: JSON.stringify(search),
    }),
  runs: () => request<{ runs: Run[] }>("/api/runs"),
  run: (id: string) => request<Run>(`/api/runs/${id}`),
  saveRun: (name: string, note: string, filter: FilterState) =>
    request<Run>("/api/runs", { method: "POST", body: JSON.stringify({ name, note, filter }) }),
  deleteRun: (id: string) => request<{ deleted: string }>(`/api/runs/${id}`, { method: "DELETE" }),
  duplicateRun: (id: string) => request<Run>(`/api/runs/${id}/duplicate`, { method: "POST" }),
  verifyRun: (id: string) => request<VerifyResult>(`/api/runs/${id}/verify`, { method: "POST" }),
  compare: (a: string, b: string) =>
    request<CompareResult>("/api/compare", { method: "POST", body: JSON.stringify({ a, b }) }),
  manifest: (id: string) => request<Record<string, unknown>>(`/api/runs/${id}/manifest`),
};

export const api = STATIC ? staticApi : httpApi;

export const deployment = STATIC ? ("static" as const) : ("server" as const);

export const capabilities = STATIC
  ? staticCapabilities
  : async () => ({ free: true, fragments: [], references: [] });

export function structureUrl(id: string, width: number, height: number): string {
  return STATIC
    ? `${BASE}data/structures/${id}.svg`
    : `/api/compounds/${id}/depict.svg?width=${width}&height=${height}`;
}

export async function downloadBundle(name: string, note: string, filter: FilterState): Promise<void> {
  if (STATIC) {
    await downloadStaticBundle(name, note, filter);
    return;
  }
  const response = await fetch("/api/exports/bundle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, note, filter }),
  });
  if (!response.ok) throw new Error(`export failed: ${response.status}`);
  saveBlob(await response.blob(), `${slug(name)}.zip`);
}

export async function downloadRunBundle(id: string, name: string): Promise<void> {
  if (STATIC) {
    saveBlob(await staticBundleBlob(id), `${slug(name)}.zip`);
    return;
  }
  const response = await fetch(`/api/runs/${id}/bundle`);
  if (!response.ok) throw new Error(`bundle failed: ${response.status}`);
  saveBlob(await response.blob(), `${slug(name)}.zip`);
}

export async function downloadRunCsv(id: string, name: string): Promise<void> {
  if (STATIC) {
    saveBlob(await staticCsvBlob(id), `${slug(name)}.csv`);
    return;
  }
  const response = await fetch(`/api/runs/${id}/results.csv`);
  if (!response.ok) throw new Error(`csv failed: ${response.status}`);
  saveBlob(await response.blob(), `${slug(name)}.csv`);
}
