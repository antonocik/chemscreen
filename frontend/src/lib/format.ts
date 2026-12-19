import type { Compound } from "./types";

export function num(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toFixed(digits);
}

export function compact(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  if (Math.abs(value) >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(Math.round(value));
}

export function pct(value: number, digits = 0): string {
  return `${(value * 100).toFixed(digits)}%`;
}

export function shortHash(hash: string, length = 8): string {
  return hash ? hash.slice(0, length) : "—";
}

export function dateLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function timeAgo(iso: string): string {
  const date = new Date(iso);
  const seconds = Math.max(1, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

const CSV_COLUMNS = [
  "id",
  "name",
  "series",
  "source",
  "smiles",
  "formula",
  "mw",
  "logp",
  "tpsa",
  "hbd",
  "hba",
  "rotb",
  "rings",
  "aromatic_rings",
  "heavy_atoms",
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
  "lipinski_violations",
  "veber",
  "ghose",
  "egan",
  "pains",
  "brenk",
  "alerts",
];

function csvValue(value: unknown): string {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(records: Compound[]): string {
  const rows = records.map((record) => {
    const d = record.descriptors;
    const a = record.admet;
    const r = record.rules;
    return [
      record.id,
      record.name,
      record.series,
      record.source,
      record.smiles,
      record.formula,
      d.mw,
      d.logp,
      d.tpsa,
      d.hbd,
      d.hba,
      d.rotb,
      d.rings,
      d.aromaticRings,
      d.heavyAtoms,
      d.fracCsp3,
      d.mr,
      d.qed,
      a.logS,
      a.caco2,
      a.herg,
      a.cyp3a4,
      a.ppb,
      a.ames,
      a.bbb,
      a.clearance,
      a.halfLife,
      r.lipinskiViolations,
      String(r.veber).toLowerCase(),
      String(r.ghose).toLowerCase(),
      String(r.egan).toLowerCase(),
      r.pains,
      r.brenk,
      record.alerts.join(";"),
    ].map(csvValue);
  });
  return [CSV_COLUMNS.join(","), ...rows.map((row) => row.join(","))].join("\n") + "\n";
}
