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

const BASE = "";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${BASE}${path}`, {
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

export const api = {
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

export async function downloadBundle(name: string, note: string, filter: FilterState): Promise<void> {
  const response = await fetch("/api/exports/bundle", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, note, filter }),
  });
  if (!response.ok) throw new Error(`export failed: ${response.status}`);
  const blob = await response.blob();
  saveBlob(blob, `${slug(name)}.zip`);
}

export function runBundleUrl(id: string): string {
  return `/api/runs/${id}/bundle`;
}

export function runCsvUrl(id: string): string {
  return `/api/runs/${id}/results.csv`;
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function slug(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "screening";
}
