import { useMemo } from "react";
import type { Compound, FilterState, Meta, SearchCapabilities } from "../lib/types";
import { admetFields, hasRange, histogram, PHYS_FIELDS, PRESETS, setRange, type FieldDef, type Preset } from "../lib/filters";
import { Button, Chip, DualRange, Icon, Section, Switch } from "./ui";

interface SearchStatus {
  loading: boolean;
  error: string | null;
  count: number | null;
}

interface Props {
  filter: FilterState;
  meta: Meta;
  capabilities: SearchCapabilities;
  records: Compound[];
  matchedCount: number;
  searchStatus: SearchStatus;
  onChange: (filter: FilterState) => void;
  onSearchNow: () => void;
  onPreset: (preset: Preset) => void;
  onReset: () => void;
}

function RangeRow({
  field,
  filter,
  onChange,
  hist,
}: {
  field: FieldDef;
  filter: FilterState;
  onChange: (filter: FilterState) => void;
  hist: number[];
}) {
  const range = filter.ranges[field.key];
  const lo = range?.min ?? field.domain[0];
  const hi = range?.max ?? field.domain[1];
  const active = hasRange(range);
  return (
    <div className={`range-row ${active ? "active" : ""}`}>
      <div className="range-row-head">
        <span className="range-label">{field.label}</span>
        <span className={`range-value ${active ? "on" : ""}`}>
          {lo.toFixed(field.digits)} – {hi.toFixed(field.digits)}
          {field.unit ? <em> {field.unit}</em> : null}
        </span>
      </div>
      <DualRange
        domain={field.domain}
        step={field.step}
        digits={field.digits}
        value={[lo, hi]}
        histogram={hist}
        unit={field.unit}
        onChange={(nextLo, nextHi) => {
          const min = nextLo <= field.domain[0] ? null : Number(nextLo.toFixed(field.digits));
          const max = nextHi >= field.domain[1] ? null : Number(nextHi.toFixed(field.digits));
          onChange(setRange(filter, field.key, min, max));
        }}
      />
    </div>
  );
}

export function FilterRail({ filter, meta, capabilities, records, matchedCount, searchStatus, onChange, onSearchNow, onPreset, onReset }: Props) {
  const admet = useMemo(() => admetFields(meta.models), [meta.models]);
  const histograms = useMemo(() => {
    const result: Record<string, number[]> = {};
    for (const field of [...PHYS_FIELDS, ...admet]) {
      const values = records.map((record) =>
        field.group === "physchem"
          ? (record.descriptors as unknown as Record<string, number>)[field.key]
          : (record.admet as unknown as Record<string, number>)[field.key],
      );
      result[field.key] = histogram(values, field.domain);
    }
    return result;
  }, [records, admet]);

  const activeCount =
    Object.keys(filter.ranges).length +
    (filter.maxLipinskiViolations !== null ? 1 : 0) +
    (filter.maxPains !== null ? 1 : 0) +
    (filter.maxBrenk !== null ? 1 : 0) +
    (filter.maxAlerts !== null ? 1 : 0) +
    (filter.rules.veber ? 1 : 0) +
    (filter.rules.ghose ? 1 : 0) +
    (filter.rules.egan ? 1 : 0) +
    (filter.query.trim() ? 1 : 0) +
    (filter.search.mode !== "none" && filter.search.query.trim() ? 1 : 0);

  const setRules = (patch: Partial<FilterState>) => onChange({ ...filter, ...patch });

  return (
    <aside className="rail">
      <div className="rail-presets">
        <div className="rail-presets-head">
          <span className="eyebrow">Presets</span>
          <button type="button" className="link" onClick={onReset} disabled={activeCount === 0}>
            reset
          </button>
        </div>
        <div className="preset-grid">
          {PRESETS.map((preset) => (
            <button key={preset.id} type="button" className="preset" title={preset.hint} onClick={() => onPreset(preset)}>
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <Section title="Library" meta={`${meta.dataset.count} compounds`}>
        <div className="search-field">
          <Icon name="search" size={15} />
          <input
            className="input"
            placeholder="Name, series, ID or SMILES"
            value={filter.query}
            onChange={(event) => onChange({ ...filter, query: event.target.value })}
          />
          {filter.query ? (
            <button type="button" className="field-clear" onClick={() => onChange({ ...filter, query: "" })} aria-label="clear">
              <Icon name="close" size={12} />
            </button>
          ) : null}
        </div>
        <div className="source-note">
          <Chip tone="neutral">{meta.sources.reference ?? 0} reference drugs</Chip>
          <Chip tone="neutral">{meta.sources.analog ?? 0} analogs</Chip>
          <Chip tone="neutral">{meta.sources.challenge ?? 0} challenge</Chip>
        </div>
      </Section>

      <Section title="Structure search" meta={filter.search.mode === "none" ? "off" : filter.search.mode} defaultOpen={false}>
        <div className="segmented">
          {(["substructure", "similarity"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={filter.search.mode === mode ? "on" : ""}
              onClick={() =>
                onChange({
                  ...filter,
                  search: {
                    ...filter.search,
                    mode: filter.search.mode === mode ? "none" : mode,
                    query: "",
                  },
                })
              }
            >
              {mode === "substructure" ? "Substructure" : "Similarity"}
            </button>
          ))}
        </div>
        {filter.search.mode !== "none" ? (
          <>
            <div className="search-field">
              <Icon name="flask" size={15} />
              {capabilities.free ? (
                <input
                  className="input mono"
                  placeholder={filter.search.mode === "substructure" ? "SMILES or SMARTS query" : "SMILES query"}
                  value={filter.search.query}
                  onChange={(event) => onChange({ ...filter, search: { ...filter.search, query: event.target.value } })}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") onSearchNow();
                  }}
                />
              ) : (
                <select
                  className="input"
                  value={filter.search.query}
                  onChange={(event) => onChange({ ...filter, search: { ...filter.search, query: event.target.value } })}
                >
                  <option value="">
                    {filter.search.mode === "substructure" ? "Choose a fragment…" : "Choose a reference drug…"}
                  </option>
                  {(filter.search.mode === "substructure" ? capabilities.fragments : capabilities.references).map((option) => (
                    <option key={"query" in option ? option.query : option.smiles} value={"query" in option ? option.query : option.smiles}>
                      {"query" in option ? `${option.label} (${option.count})` : option.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {filter.search.mode === "similarity" ? (
              <label className="threshold">
                <span>Tanimoto ≥ {filter.search.threshold.toFixed(2)}</span>
                <input
                  type="range"
                  min={0.3}
                  max={0.95}
                  step={0.01}
                  value={filter.search.threshold}
                  onChange={(event) => onChange({ ...filter, search: { ...filter.search, threshold: Number(event.target.value) } })}
                />
              </label>
            ) : null}
            <div className="search-actions">
              <Button size="sm" variant="primary" onClick={onSearchNow} disabled={searchStatus.loading || !filter.search.query.trim()}>
                {searchStatus.loading ? "Searching…" : "Run search"}
              </Button>
              <button
                type="button"
                className="link"
                onClick={() => onChange({ ...filter, search: { mode: "none", query: "", threshold: 0.7 } })}
              >
                clear
              </button>
            </div>
            {searchStatus.error ? <p className="field-error">{searchStatus.error}</p> : null}
            {searchStatus.count !== null && !searchStatus.error ? (
              <p className="field-hint">{searchStatus.count} compounds match this structure query.</p>
            ) : null}
          </>
        ) : (
          <p className="field-hint">Match a SMARTS/SMILES fragment or find analogs by Tanimoto similarity.</p>
        )}
      </Section>

      <Section title="Physicochemical" meta={`${Object.keys(filter.ranges).filter((key) => PHYS_FIELDS.some((f) => f.key === key)).length} set`}>
        {PHYS_FIELDS.map((field) => (
          <RangeRow key={field.key} field={field} filter={filter} onChange={onChange} hist={histograms[field.key]} />
        ))}
      </Section>

      <Section title="Drug-likeness" meta={filter.rules.veber || filter.rules.ghose || filter.rules.egan || filter.maxLipinskiViolations !== null || filter.maxPains !== null ? "on" : "off"}>
        <div className="switch-list">
          <Switch checked={filter.rules.veber} onChange={(value) => setRules({ rules: { ...filter.rules, veber: value } })} label="Veber rules (RotB ≤ 10, TPSA ≤ 140)" />
          <Switch checked={filter.rules.ghose} onChange={(value) => setRules({ rules: { ...filter.rules, ghose: value } })} label="Ghose filter" />
          <Switch checked={filter.rules.egan} onChange={(value) => setRules({ rules: { ...filter.rules, egan: value } })} label="Egan oral absorption" />
        </div>
        <div className="select-grid">
          <label>
            <span>Lipinski violations</span>
            <select
              className="select"
              value={filter.maxLipinskiViolations === null ? "any" : String(filter.maxLipinskiViolations)}
              onChange={(event) => setRules({ maxLipinskiViolations: event.target.value === "any" ? null : Number(event.target.value) })}
            >
              <option value="any">any</option>
              <option value="0">0 (strict)</option>
              <option value="1">≤ 1</option>
              <option value="2">≤ 2</option>
            </select>
          </label>
          <label>
            <span>PAINS alerts</span>
            <select
              className="select"
              value={filter.maxPains === null ? "any" : String(filter.maxPains)}
              onChange={(event) => setRules({ maxPains: event.target.value === "any" ? null : Number(event.target.value) })}
            >
              <option value="any">any</option>
              <option value="0">none</option>
              <option value="1">≤ 1</option>
            </select>
          </label>
          <label>
            <span>Brenk alerts</span>
            <select
              className="select"
              value={filter.maxBrenk === null ? "any" : String(filter.maxBrenk)}
              onChange={(event) => setRules({ maxBrenk: event.target.value === "any" ? null : Number(event.target.value) })}
            >
              <option value="any">any</option>
              <option value="0">none</option>
              <option value="1">≤ 1</option>
            </select>
          </label>
          <label>
            <span>Structural alerts</span>
            <select
              className="select"
              value={filter.maxAlerts === null ? "any" : String(filter.maxAlerts)}
              onChange={(event) => setRules({ maxAlerts: event.target.value === "any" ? null : Number(event.target.value) })}
            >
              <option value="any">any</option>
              <option value="0">none</option>
              <option value="1">≤ 1</option>
            </select>
          </label>
        </div>
      </Section>

      <Section title="ADMET estimates" meta={`${Object.keys(filter.ranges).filter((key) => admet.some((f) => f.key === key)).length} set`}>
        <p className="rail-note">Heuristic triage values, not measurements. Bounds are inclusive.</p>
        {admet.map((field) => (
          <RangeRow key={field.key} field={field} filter={filter} onChange={onChange} hist={histograms[field.key]} />
        ))}
      </Section>

      <div className="rail-foot">
        <div>
          <span className="eyebrow">Matching</span>
          <strong className="rail-count">
            {matchedCount}
            <em>/{meta.dataset.count}</em>
          </strong>
        </div>
        <Button size="sm" variant="ghost" icon="reset" onClick={onReset} disabled={activeCount === 0}>
          Reset
        </Button>
      </div>
    </aside>
  );
}
