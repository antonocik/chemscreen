import type { Compound, FilterState, ModelCard, RangeSpec, RunStats } from "./types";

export interface FieldDef {
  key: string;
  label: string;
  short: string;
  group: "physchem" | "admet";
  domain: [number, number];
  step: number;
  digits: number;
  unit: string;
  better: "high" | "low" | null;
}

export const PHYS_FIELDS: FieldDef[] = [
  { key: "mw", label: "Molecular weight", short: "MW", group: "physchem", domain: [80, 600], step: 5, digits: 1, unit: "Da", better: null },
  { key: "logp", label: "Calculated logP", short: "logP", group: "physchem", domain: [-2, 10], step: 0.1, digits: 2, unit: "", better: null },
  { key: "tpsa", label: "Polar surface area", short: "TPSA", group: "physchem", domain: [0, 150], step: 1, digits: 1, unit: "Å²", better: null },
  { key: "qed", label: "Drug-likeness (QED)", short: "QED", group: "physchem", domain: [0, 1], step: 0.01, digits: 3, unit: "", better: "high" },
  { key: "hbd", label: "H-bond donors", short: "HBD", group: "physchem", domain: [0, 6], step: 1, digits: 0, unit: "", better: null },
  { key: "hba", label: "H-bond acceptors", short: "HBA", group: "physchem", domain: [0, 12], step: 1, digits: 0, unit: "", better: null },
  { key: "rotb", label: "Rotatable bonds", short: "RotB", group: "physchem", domain: [0, 15], step: 1, digits: 0, unit: "", better: null },
  { key: "aromaticRings", label: "Aromatic rings", short: "Ar", group: "physchem", domain: [0, 6], step: 1, digits: 0, unit: "", better: null },
  { key: "fracCsp3", label: "Fraction sp³", short: "Fsp³", group: "physchem", domain: [0, 1], step: 0.01, digits: 2, unit: "", better: "high" },
  { key: "heavyAtoms", label: "Heavy atoms", short: "HA", group: "physchem", domain: [8, 50], step: 1, digits: 0, unit: "", better: null },
  { key: "rings", label: "Ring count", short: "Rings", group: "physchem", domain: [0, 8], step: 1, digits: 0, unit: "", better: null },
  { key: "heteroatoms", label: "Heteroatoms", short: "Het", group: "physchem", domain: [0, 14], step: 1, digits: 0, unit: "", better: null },
];

const ADMET_META: Record<string, { short: string; domain: [number, number]; step: number; digits: number; better: "high" | "low" | null }> = {
  logS: { short: "logS", domain: [-9, 0.5], step: 0.1, digits: 2, better: "high" },
  caco2: { short: "Caco-2", domain: [0, 100], step: 1, digits: 1, better: "high" },
  herg: { short: "hERG", domain: [0, 1], step: 0.01, digits: 2, better: "low" },
  cyp3a4: { short: "CYP3A4", domain: [0, 1], step: 0.01, digits: 2, better: "low" },
  ppb: { short: "PPB", domain: [0, 100], step: 1, digits: 1, better: "low" },
  ames: { short: "Ames", domain: [0, 1], step: 0.01, digits: 2, better: "low" },
  bbb: { short: "BBB", domain: [0, 1], step: 0.01, digits: 2, better: "high" },
  clearance: { short: "CL", domain: [0.3, 60], step: 0.1, digits: 1, better: "low" },
  halfLife: { short: "t½", domain: [0.3, 72], step: 0.1, digits: 1, better: "high" },
};

export function admetFields(models: ModelCard[]): FieldDef[] {
  return models.map((model) => {
    const extra = ADMET_META[model.key] ?? { short: model.key, domain: model.domain, step: 0.01, digits: 2, better: null };
    return {
      key: model.key,
      label: model.label,
      short: extra.short,
      group: "admet" as const,
      domain: extra.domain,
      step: extra.step,
      digits: extra.digits,
      unit: model.unit === "probability" ? "" : model.unit,
      better: model.higherIsBetter ? "high" : "low",
    };
  });
}

export const ALL_FIELDS = (models: ModelCard[]): FieldDef[] => [...PHYS_FIELDS, ...admetFields(models)];

export const EMPTY_FILTER: FilterState = {
  query: "",
  ranges: {},
  maxLipinskiViolations: null,
  maxPains: null,
  maxBrenk: null,
  maxAlerts: null,
  rules: { veber: false, ghose: false, egan: false },
  search: { mode: "none", query: "", threshold: 0.7 },
};

export function cloneFilter(filter: FilterState): FilterState {
  return JSON.parse(JSON.stringify(filter)) as FilterState;
}

export function valueOf(record: Compound, key: string): number {
  const descriptor = record.descriptors as unknown as Record<string, number>;
  if (key in descriptor) return descriptor[key];
  return (record.admet as unknown as Record<string, number>)[key];
}

export function hasRange(range: RangeSpec | undefined): boolean {
  return Boolean(range && (range.min !== null && range.min !== undefined || range.max !== null && range.max !== undefined));
}

export function setRange(filter: FilterState, key: string, min: number | null, max: number | null): FilterState {
  const next = cloneFilter(filter);
  if (min === null && max === null) {
    delete next.ranges[key];
  } else {
    next.ranges[key] = { min, max };
  }
  return next;
}

export function applyFilter(records: Compound[], filter: FilterState, searchIds: Set<string> | null): Compound[] {
  const query = filter.query.trim().toLowerCase();
  const ranges = Object.entries(filter.ranges);
  const needSearch = filter.search.mode !== "none" && filter.search.query.trim().length > 0;
  return records.filter((record) => {
    if (needSearch) {
      if (!searchIds || !searchIds.has(record.id)) return false;
    }
    if (query) {
      const haystack = `${record.id} ${record.name} ${record.series} ${record.smiles}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    for (const [key, bounds] of ranges) {
      const value = valueOf(record, key);
      if (bounds.min !== null && bounds.min !== undefined && value < bounds.min) return false;
      if (bounds.max !== null && bounds.max !== undefined && value > bounds.max) return false;
    }
    const rules = record.rules;
    if (filter.maxLipinskiViolations !== null && rules.lipinskiViolations > filter.maxLipinskiViolations) return false;
    if (filter.maxPains !== null && rules.pains > filter.maxPains) return false;
    if (filter.maxBrenk !== null && rules.brenk > filter.maxBrenk) return false;
    if (filter.maxAlerts !== null && rules.alertCount > filter.maxAlerts) return false;
    if (filter.rules.veber && !rules.veber) return false;
    if (filter.rules.ghose && !rules.ghose) return false;
    if (filter.rules.egan && !rules.egan) return false;
    return true;
  });
}

function median(values: number[], digits = 2): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Number(value.toFixed(digits));
}

export function computeStats(matched: Compound[], total: number): RunStats {
  return {
    count: matched.length,
    total,
    passRate: total ? Number((matched.length / total).toFixed(4)) : 0,
    median: {
      mw: median(matched.map((r) => r.descriptors.mw), 1),
      logp: median(matched.map((r) => r.descriptors.logp), 2),
      tpsa: median(matched.map((r) => r.descriptors.tpsa), 1),
      qed: median(matched.map((r) => r.descriptors.qed), 3),
      logS: median(matched.map((r) => r.admet.logS), 2),
      caco2: median(matched.map((r) => r.admet.caco2), 2),
      herg: median(matched.map((r) => r.admet.herg), 3),
      ppb: median(matched.map((r) => r.admet.ppb), 1),
    },
    clean: {
      ro5: matched.filter((r) => r.rules.lipinskiViolations === 0).length,
      veber: matched.filter((r) => r.rules.veber).length,
      egan: matched.filter((r) => r.rules.egan).length,
      ghose: matched.filter((r) => r.rules.ghose).length,
      painsFree: matched.filter((r) => r.rules.pains === 0).length,
      brenkFree: matched.filter((r) => r.rules.brenk === 0).length,
      alertFree: matched.filter((r) => r.rules.alertCount === 0).length,
      hergSafe: matched.filter((r) => r.admet.herg <= 0.3).length,
      amesClean: matched.filter((r) => r.admet.ames <= 0.1).length,
    },
  };
}

export interface Preset {
  id: string;
  label: string;
  hint: string;
  apply: (filter: FilterState) => FilterState;
}

const withRanges = (filter: FilterState, ranges: Record<string, [number | null, number | null]>): FilterState => {
  const next = cloneFilter(filter);
  next.ranges = {};
  for (const [key, [min, max]] of Object.entries(ranges)) next.ranges[key] = { min, max };
  return next;
};

export const PRESETS: Preset[] = [
  {
    id: "ro5",
    label: "Rule of five",
    hint: "MW ≤ 500 · logP ≤ 5 · HBD ≤ 5 · HBA ≤ 10",
    apply: (filter) => ({
      ...withRanges(filter, { mw: [null, 500], logp: [null, 5], hbd: [null, 5], hba: [null, 10] }),
      maxLipinskiViolations: 1,
      rules: { ...filter.rules, veber: true },
    }),
  },
  {
    id: "lead",
    label: "Lead-like",
    hint: "250–350 Da · logP ≤ 3.5 · QED ≥ 0.5",
    apply: (filter) => ({
      ...withRanges(filter, { mw: [250, 350], logp: [null, 3.5], tpsa: [null, 120], rotb: [null, 7], qed: [0.5, null] }),
      maxPains: 0,
    }),
  },
  {
    id: "fragment",
    label: "Fragment-like",
    hint: "≤ 300 Da · logP ≤ 3 · HBD ≤ 3 · RotB ≤ 3",
    apply: (filter) => withRanges(filter, { mw: [null, 300], logp: [null, 3], hbd: [null, 3], hba: [null, 3], rotb: [null, 3] }),
  },
  {
    id: "cns",
    label: "CNS penetrant",
    hint: "BBB ≥ 0.6 · TPSA ≤ 90 · MW ≤ 450",
    apply: (filter) => ({
      ...withRanges(filter, { bbb: [0.6, null], tpsa: [null, 90], mw: [null, 450], hbd: [null, 2], herg: [null, 0.4] }),
      maxPains: 0,
    }),
  },
  {
    id: "admet",
    label: "Clean ADMET",
    hint: "hERG ≤ 0.3 · Ames ≤ 0.1 · logS ≥ −4",
    apply: (filter) => ({
      ...withRanges(filter, { herg: [null, 0.3], ames: [null, 0.1], cyp3a4: [null, 0.4], logS: [-4, null], caco2: [5, null] }),
      maxPains: 0,
      maxBrenk: 0,
    }),
  },
  {
    id: "oral",
    label: "Oral exposure",
    hint: "logS ≥ −4.5 · Caco-2 ≥ 3 · Veber + Egan",
    apply: (filter) => ({
      ...withRanges(filter, { logS: [-4.5, null], caco2: [3, null] }),
      maxLipinskiViolations: 1,
      rules: { ...filter.rules, veber: true, egan: true },
    }),
  },
];

export interface Chip {
  label: string;
  kind: "range" | "rule" | "query" | "search";
}

const fmt = (value: number, digits: number) => String(Number(value.toFixed(digits)));

export function filterChips(filter: FilterState, fields: FieldDef[]): Chip[] {
  const chips: Chip[] = [];
  if (filter.query.trim()) chips.push({ label: `text: ${filter.query.trim()}`, kind: "query" });
  for (const field of fields) {
    const range = filter.ranges[field.key];
    if (!hasRange(range)) continue;
    const min = range.min;
    const max = range.max;
    const lo = min === null || min === undefined ? "" : fmt(min, field.digits);
    const hi = max === null || max === undefined ? "" : fmt(max, field.digits);
    const text = lo && hi ? `${lo}–${hi}` : lo ? `≥ ${lo}` : `≤ ${hi}`;
    chips.push({ label: `${field.short} ${text}${field.unit ? ` ${field.unit}` : ""}`, kind: "range" });
  }
  if (filter.maxLipinskiViolations !== null) chips.push({ label: `Ro5 ≤ ${filter.maxLipinskiViolations} viol.`, kind: "rule" });
  if (filter.maxPains !== null) chips.push({ label: `PAINS ≤ ${filter.maxPains}`, kind: "rule" });
  if (filter.maxBrenk !== null) chips.push({ label: `Brenk ≤ ${filter.maxBrenk}`, kind: "rule" });
  if (filter.maxAlerts !== null) chips.push({ label: `alerts ≤ ${filter.maxAlerts}`, kind: "rule" });
  if (filter.rules.veber) chips.push({ label: "Veber", kind: "rule" });
  if (filter.rules.ghose) chips.push({ label: "Ghose", kind: "rule" });
  if (filter.rules.egan) chips.push({ label: "Egan", kind: "rule" });
  if (filter.search.mode !== "none" && filter.search.query.trim()) {
    chips.push({ label: `${filter.search.mode === "similarity" ? "similar" : "substructure"} ${filter.search.query.trim()}`, kind: "search" });
  }
  return chips;
}

export function isFilterEmpty(filter: FilterState): boolean {
  return (
    !filter.query.trim() &&
    Object.keys(filter.ranges).length === 0 &&
    filter.maxLipinskiViolations === null &&
    filter.maxPains === null &&
    filter.maxBrenk === null &&
    filter.maxAlerts === null &&
    !filter.rules.veber &&
    !filter.rules.ghose &&
    !filter.rules.egan &&
    filter.search.mode === "none"
  );
}

export function histogram(values: number[], domain: [number, number], bins = 24): number[] {
  const [lo, hi] = domain;
  const width = (hi - lo) / bins || 1;
  const counts = new Array(bins).fill(0);
  for (const value of values) {
    const index = Math.min(bins - 1, Math.max(0, Math.floor((value - lo) / width)));
    counts[index] += 1;
  }
  return counts;
}
