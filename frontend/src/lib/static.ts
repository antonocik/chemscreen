import { strToU8, zipSync } from "fflate";

import { applyFilter, computeStats } from "./filters";
import { filterHash, normalizeFilter, resultHash } from "./hash";
import { saveBlob, slug } from "./download";
import type {
  CompareResult,
  Compound,
  FilterState,
  Meta,
  Run,
  ScreenResult,
  SearchCapabilities,
  SearchSpec,
  VerifyResult,
} from "./types";

const BASE = import.meta.env.BASE_URL;
const RUNS_KEY = "chemscreen.runs.v1";
const MAX_RUNS = 50;

interface Constants {
  appVersion: string;
  engineVersion: string;
  admetModel: string;
  bundleSchema: string;
  datasetVersion: string;
  datasetHash: string;
  datasetCount: number;
}

interface Fragment {
  label: string;
  query: string;
  count: number;
  ids: string[];
}

interface Reference {
  id: string;
  name: string;
  smiles: string;
  fp: string;
}

const cache = new Map<string, Promise<unknown>>();

function load<T>(name: string): Promise<T> {
  let pending = cache.get(`json:${name}`) as Promise<T> | undefined;
  if (!pending) {
    pending = fetch(`${BASE}data/${name}`).then((response) => {
      if (!response.ok) throw new Error(`could not load ${name} (${response.status})`);
      return response.json() as Promise<T>;
    });
    cache.set(`json:${name}`, pending);
  }
  return pending;
}

function loadText(name: string): Promise<string> {
  let pending = cache.get(`text:${name}`) as Promise<string> | undefined;
  if (!pending) {
    pending = fetch(`${BASE}data/${name}`).then((response) => {
      if (!response.ok) throw new Error(`could not load ${name} (${response.status})`);
      return response.text();
    });
    cache.set(`text:${name}`, pending);
  }
  return pending;
}

const constants = () => load<Constants>("constants.json");
const compoundRecords = () => load<Compound[]>("compounds.json");
const fragments = () => load<Fragment[]>("fragments.json");
const references = () => load<Reference[]>("references.json");

let decodedFingerprints: Map<string, Uint8Array> | null = null;

async function fingerprints(): Promise<Map<string, Uint8Array>> {
  if (!decodedFingerprints) {
    const payload = await load<{ bits: number; data: Record<string, string> }>("fingerprints.json");
    decodedFingerprints = new Map(Object.entries(payload.data).map(([id, b64]) => [id, decode(b64)]));
  }
  return decodedFingerprints;
}

function decode(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function popcount(byte: number): number {
  let value = byte;
  let count = 0;
  while (value) {
    value &= value - 1;
    count += 1;
  }
  return count;
}

function tanimoto(a: Uint8Array, b: Uint8Array): number {
  let intersection = 0;
  let union = 0;
  for (let index = 0; index < a.length; index += 1) {
    const shared = a[index] & b[index];
    intersection += popcount(shared);
    union += popcount(a[index] | b[index]);
  }
  return union === 0 ? 0 : intersection / union;
}

export async function resolveSearch(spec: SearchSpec): Promise<Set<string> | null> {
  if (spec.mode === "none") return null;
  const query = spec.query.trim();
  if (!query) return null;

  if (spec.mode === "substructure") {
    const hit = (await fragments()).find((fragment) => fragment.query === query);
    return new Set(hit ? hit.ids : []);
  }

  const reference = (await references()).find((item) => item.smiles === query);
  if (!reference) return new Set();
  const probe = decode(reference.fp);
  const ids = new Set<string>();
  for (const [id, fingerprint] of await fingerprints()) {
    if (tanimoto(probe, fingerprint) >= spec.threshold) ids.add(id);
  }
  return ids;
}

async function evaluate(filter: FilterState): Promise<{ ids: string[]; matched: Compound[]; filtersHash: string; resultHash: string }> {
  const [records, searchIds] = await Promise.all([compoundRecords(), resolveSearch(filter.search)]);
  const matched = applyFilter(records, filter, searchIds);
  const ids = matched.map((record) => record.id);
  return {
    ids,
    matched,
    filtersHash: await filterHash(filter),
    resultHash: await resultHash(ids),
  };
}

function readRuns(): Run[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RUNS_KEY) ?? "[]");
    return Array.isArray(parsed) ? (parsed as Run[]) : [];
  } catch {
    return [];
  }
}

function writeRuns(runs: Run[]): void {
  localStorage.setItem(RUNS_KEY, JSON.stringify(runs.slice(0, MAX_RUNS)));
}

function stamp(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "+00:00");
}

function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `run_${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

function publicRun(run: Run): Run {
  const { resultIds: _ignored, ...rest } = run;
  return rest as Run;
}

export const staticApi = {
  async meta(): Promise<Meta> {
    const payload = await load<Meta>("meta.json");
    return { ...payload, deployment: "static" };
  },
  compounds: async () => ({ records: await compoundRecords() }),
  async screen(filter: FilterState): Promise<ScreenResult> {
    const [result, records, meta] = await Promise.all([
      evaluate(filter),
      compoundRecords(),
      constants(),
    ]);
    return {
      ids: result.ids,
      count: result.ids.length,
      resultHash: result.resultHash,
      filtersHash: result.filtersHash,
      engineVersion: meta.engineVersion,
      stats: computeStats(result.matched, records.length),
    };
  },
  async search(spec: SearchSpec): Promise<{ ids: string[]; count: number }> {
    const ids = (await resolveSearch(spec)) ?? new Set<string>();
    return { ids: [...ids].sort(), count: ids.size };
  },
  async runs(): Promise<{ runs: Run[] }> {
    return { runs: readRuns().map(publicRun) };
  },
  async run(id: string): Promise<Run> {
    const run = readRuns().find((item) => item.id === id);
    if (!run) throw new Error("run not found");
    return run;
  },
  async saveRun(name: string, note: string, filter: FilterState): Promise<Run> {
    const [result, records, meta] = await Promise.all([evaluate(filter), compoundRecords(), constants()]);
    const run: Run = {
      id: randomId(),
      name,
      note,
      createdAt: stamp(),
      datasetVersion: meta.datasetVersion,
      datasetHash: meta.datasetHash,
      engineVersion: meta.engineVersion,
      appVersion: meta.appVersion,
      filter: normalizeFilter(filter),
      filtersHash: result.filtersHash,
      resultHash: result.resultHash,
      resultCount: result.ids.length,
      resultIds: result.ids,
      stats: computeStats(result.matched, records.length),
    };
    writeRuns([run, ...readRuns()]);
    return publicRun(run);
  },
  async deleteRun(id: string): Promise<{ deleted: string }> {
    writeRuns(readRuns().filter((run) => run.id !== id));
    return { deleted: id };
  },
  async duplicateRun(id: string): Promise<Run> {
    const run = readRuns().find((item) => item.id === id);
    if (!run) throw new Error("run not found");
    return staticApi.saveRun(`${run.name} (copy)`, run.note, run.filter);
  },
  async verifyRun(id: string): Promise<VerifyResult> {
    const run = readRuns().find((item) => item.id === id);
    if (!run) throw new Error("run not found");
    const meta = await constants();
    if (meta.datasetHash !== run.datasetHash) {
      return {
        ok: false,
        reason: "dataset has changed since this run was saved",
        storedDatasetHash: run.datasetHash,
        currentDatasetHash: meta.datasetHash,
      };
    }
    const result = await evaluate(run.filter);
    const ok = result.resultHash === run.resultHash && result.filtersHash === run.filtersHash;
    return {
      ok,
      reason: ok ? "recomputed result matches the stored hash" : "recomputed result differs",
      storedHash: run.resultHash,
      recomputedHash: result.resultHash,
      storedCount: run.resultCount,
      recomputedCount: result.ids.length,
      filtersHash: result.filtersHash,
    };
  },
  async compare(a: string, b: string): Promise<CompareResult> {
    const runs = readRuns();
    const left = runs.find((run) => run.id === a);
    const right = runs.find((run) => run.id === b);
    if (!left || !right) throw new Error("run not found");
    const leftIds = new Set(left.resultIds ?? []);
    const rightIds = new Set(right.resultIds ?? []);
    const kept = [...leftIds].filter((id) => rightIds.has(id)).sort();
    const onlyA = [...leftIds].filter((id) => !rightIds.has(id)).sort();
    const onlyB = [...rightIds].filter((id) => !leftIds.has(id)).sort();
    return {
      a: publicRun(left),
      b: publicRun(right),
      kept,
      onlyA,
      onlyB,
      counts: { kept: kept.length, onlyA: onlyA.length, onlyB: onlyB.length },
    };
  },
  async manifest(id: string): Promise<Record<string, unknown>> {
    const run = readRuns().find((item) => item.id === id);
    if (!run) throw new Error("run not found");
    return buildManifest(run.name, run.note, run.filter, run.id);
  },
};

async function buildManifest(name: string, note: string, filter: FilterState, runId: string | null): Promise<Record<string, unknown>> {
  const [result, meta, columns] = await Promise.all([evaluate(filter), constants(), load<string[]>("columns.json")]);
  const spec = normalizeFilter(filter);
  const resolved = spec.search.mode === "none" ? null : [...((await resolveSearch(spec.search)) ?? [])].sort();
  return {
    schema: meta.bundleSchema,
    createdAt: stamp(),
    appVersion: meta.appVersion,
    engineVersion: meta.engineVersion,
    admetModel: meta.admetModel,
    run: { id: runId, name, note },
    dataset: { version: meta.datasetVersion, sha256: meta.datasetHash, count: meta.datasetCount },
    filter: spec,
    filtersHash: result.filtersHash,
    search: {
      mode: spec.search.mode,
      query: spec.search.query,
      threshold: spec.search.threshold,
      resolvedIds: resolved,
    },
    result: { count: result.ids.length, hash: result.resultHash, ids: result.ids },
    stats: computeStats(result.matched, meta.datasetCount),
    columns,
  };
}

const FLOAT_COLUMNS = new Set([
  "mw",
  "logp",
  "tpsa",
  "frac_csp3",
  "mr",
  "qed",
  "logS",
  "caco2",
  "herg",
  "cyp3a4",
  "ppb",
  "ames",
  "bbb",
  "clearance",
  "half_life",
]);

function csvText(records: Compound[], columns: string[]): string {
  const value = (record: Compound, column: string): string | number => {
    const descriptors = record.descriptors as unknown as Record<string, number>;
    const admet = record.admet as unknown as Record<string, number>;
    switch (column) {
      case "id":
      case "name":
      case "series":
      case "source":
      case "smiles":
      case "formula":
        return record[column];
      case "aromatic_rings":
        return descriptors.aromaticRings;
      case "heavy_atoms":
        return descriptors.heavyAtoms;
      case "frac_csp3":
        return descriptors.fracCsp3;
      case "half_life":
        return admet.halfLife;
      case "lipinski_violations":
        return record.rules.lipinskiViolations;
      case "veber":
      case "ghose":
      case "egan":
        return String(record.rules[column]).toLowerCase();
      case "pains":
        return record.rules.pains;
      case "brenk":
        return record.rules.brenk;
      case "alerts":
        return record.alerts.join(";");
      default:
        return (column in descriptors ? descriptors[column] : admet[column]) as number;
    }
  };
  const lines = [columns.join(",")];
  for (const record of records) {
    lines.push(
      columns
        .map((column) => {
          const cell = value(record, column);
          const text = typeof cell === "number" && FLOAT_COLUMNS.has(column) && Number.isInteger(cell) ? cell.toFixed(1) : String(cell);
          return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
        })
        .join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

function readme(manifest: Record<string, any>): string {
  const run = manifest.run as { id: string | null; name: string };
  return [
    `# ChemScreen bundle - ${run.name}`,
    "",
    `Saved: ${manifest.createdAt}`,
    `Run id: ${run.id || "unsaved screening"}`,
    "",
    "## Reproduce",
    "",
    "```bash",
    "python screen.py",
    "```",
    "",
    "The script re-applies `manifest.json` -> `filter` to `compounds.json`,",
    "compares the result hash and writes `results_reproduced.csv`.",
    "It exits non-zero if the hash does not match.",
    "",
    "## Contents",
    "",
    "| file | description |",
    "| --- | --- |",
    "| `manifest.json` | filter document, dataset hash, result hash, model versions |",
    "| `compounds.json` | frozen dataset snapshot |",
    "| `results.csv` | compounds matched by this run |",
    "| `results.json` | matched ids and per-run statistics |",
    "| `screen.py` | dependency-free reproduction script |",
    "",
    "## Provenance",
    "",
    `- app ${manifest.appVersion}`,
    `- engine ${manifest.engineVersion}`,
    `- ADMET model ${manifest.admetModel}`,
    `- dataset ${manifest.dataset.version} (${manifest.dataset.count} compounds)`,
    `- dataset sha256 \`${manifest.dataset.sha256}\``,
    `- filter sha256 \`${manifest.filtersHash}\``,
    `- result sha256 \`${manifest.result.hash}\``,
    "",
    "ADMET values are transparent heuristics for triage, not experimental data.",
    "See the Method page for the full equations.",
    "",
  ].join("\n");
}

export async function buildBundle(name: string, note: string, filter: FilterState, runId: string | null = null): Promise<Uint8Array> {
  const [manifest, records, recordsText, columns, screenScript] = await Promise.all([
    buildManifest(name, note, filter, runId),
    compoundRecords(),
    loadText("compounds.json"),
    load<string[]>("columns.json"),
    loadText("screen.py.txt"),
  ]);
  const byId = new Map(records.map((record) => [record.id, record]));
  const ids = [...(manifest.result as { ids: string[] }).ids].sort();
  const selected = ids.map((id) => byId.get(id)).filter((record): record is Compound => Boolean(record));

  return zipSync(
    {
      "manifest.json": strToU8(`${JSON.stringify(manifest, null, 2)}\n`),
      "compounds.json": strToU8(recordsText),
      "results.csv": strToU8(csvText(selected, columns)),
      "results.json": strToU8(
        `${JSON.stringify(
          {
            count: (manifest.result as { count: number }).count,
            hash: (manifest.result as { hash: string }).hash,
            ids,
            stats: manifest.stats,
          },
          null,
          2,
        )}\n`,
      ),
      "screen.py": strToU8(screenScript),
      "README.md": strToU8(readme(manifest)),
    },
    { level: 6, mtime: 1704067200000 },
  );
}

export async function downloadStaticBundle(name: string, note: string, filter: FilterState): Promise<void> {
  const payload = await buildBundle(name, note, filter);
  saveBlob(new Blob([payload.buffer as ArrayBuffer], { type: "application/zip" }), `${slug(name)}.zip`);
}

export async function staticBundleBlob(id: string): Promise<Blob> {
  const run = readRuns().find((item) => item.id === id);
  if (!run) throw new Error("run not found");
  const payload = await buildBundle(run.name, run.note, run.filter, run.id);
  return new Blob([payload.buffer as ArrayBuffer], { type: "application/zip" });
}

export async function staticCsvBlob(id: string): Promise<Blob> {
  const run = readRuns().find((item) => item.id === id);
  if (!run) throw new Error("run not found");
  const [records, columns] = await Promise.all([compoundRecords(), load<string[]>("columns.json")]);
  const byId = new Map(records.map((record) => [record.id, record]));
  const selected = [...(run.resultIds ?? [])].sort().map((item) => byId.get(item)).filter((record): record is Compound => Boolean(record));
  return new Blob([csvText(selected, columns)], { type: "text/csv" });
}

export async function capabilities(): Promise<SearchCapabilities> {
  const [fragmentList, referenceList] = await Promise.all([fragments(), references()]);
  return {
    free: false,
    fragments: fragmentList.map(({ label, query, count }) => ({ label, query, count })),
    references: referenceList.map(({ id, name, smiles }) => ({ id, name, smiles })),
  };
}

export const isStatic = (): boolean => import.meta.env.VITE_STATIC === "1";
