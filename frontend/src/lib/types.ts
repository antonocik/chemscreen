export interface Descriptors {
  mw: number;
  logp: number;
  tpsa: number;
  hbd: number;
  hba: number;
  rotb: number;
  rings: number;
  aromaticRings: number;
  aromaticAtoms: number;
  heavyAtoms: number;
  fracCsp3: number;
  mr: number;
  qed: number;
  heteroatoms: number;
}

export interface Admet {
  logS: number;
  caco2: number;
  herg: number;
  cyp3a4: number;
  ppb: number;
  ames: number;
  bbb: number;
  clearance: number;
  halfLife: number;
}

export interface Rules {
  lipinskiViolations: number;
  veber: boolean;
  ghose: boolean;
  egan: boolean;
  pains: number;
  brenk: number;
  alertCount: number;
}

export interface Compound {
  id: string;
  name: string;
  series: string;
  source: "reference" | "analog" | "challenge";
  smiles: string;
  formula: string;
  descriptors: Descriptors;
  admet: Admet;
  rules: Rules;
  alerts: string[];
}

export interface ModelCard {
  key: string;
  label: string;
  unit: string;
  higherIsBetter: boolean;
  domain: [number, number];
  equation: string;
  note: string;
}

export interface DatasetMeta {
  version: string;
  sha256: string;
  count: number;
}

export interface Meta {
  appVersion: string;
  engineVersion: string;
  admetModel: string;
  dataset: DatasetMeta;
  models: ModelCard[];
  descriptorKeys: string[];
  admetKeys: string[];
  series: { name: string; count: number }[];
  sources: Record<string, number>;
  deployment?: "static" | "server";
}

export interface SearchCapabilities {
  free: boolean;
  fragments: { label: string; query: string; count: number }[];
  references: { id: string; name: string; smiles: string }[];
}

export interface RangeSpec {
  min: number | null;
  max: number | null;
}

export interface RuleToggles {
  veber: boolean;
  ghose: boolean;
  egan: boolean;
}

export type SearchMode = "none" | "substructure" | "similarity";

export interface SearchSpec {
  mode: SearchMode;
  query: string;
  threshold: number;
}

export interface FilterState {
  query: string;
  ranges: Record<string, RangeSpec>;
  maxLipinskiViolations: number | null;
  maxPains: number | null;
  maxBrenk: number | null;
  maxAlerts: number | null;
  rules: RuleToggles;
  search: SearchSpec;
}

export interface RunStats {
  count: number;
  total: number;
  passRate: number;
  median: Record<string, number | null>;
  clean: Record<string, number>;
}

export interface Run {
  id: string;
  name: string;
  note: string;
  createdAt: string;
  datasetVersion: string;
  datasetHash: string;
  engineVersion: string;
  appVersion: string;
  filter: FilterState;
  filtersHash: string;
  resultHash: string;
  resultCount: number;
  resultIds?: string[];
  stats: RunStats;
}

export interface ScreenResult {
  ids: string[];
  count: number;
  resultHash: string;
  filtersHash: string;
  engineVersion: string;
  stats: RunStats;
}

export interface VerifyResult {
  ok: boolean;
  reason: string;
  storedHash?: string;
  recomputedHash?: string;
  storedCount?: number;
  recomputedCount?: number;
  storedDatasetHash?: string;
  currentDatasetHash?: string;
  filtersHash?: string;
}

export interface CompareResult {
  a: Run;
  b: Run;
  kept: string[];
  onlyA: string[];
  onlyB: string[];
  counts: { kept: number; onlyA: number; onlyB: number };
}
