import type { Compound, FilterState, Meta } from "../lib/types";
import { hasRange } from "../lib/filters";
import { structureUrl } from "../lib/api";
import { num } from "../lib/format";
import { Button, Chip, CopyButton, Icon } from "./ui";

const TONE_THRESHOLDS: Record<string, { good: number; warn: number; better: "high" | "low" }> = {
  logS: { good: -4, warn: -5, better: "high" },
  caco2: { good: 10, warn: 3, better: "high" },
  herg: { good: 0.3, warn: 0.6, better: "low" },
  cyp3a4: { good: 0.4, warn: 0.7, better: "low" },
  ppb: { good: 95, warn: 99, better: "low" },
  ames: { good: 0.1, warn: 0.3, better: "low" },
  bbb: { good: 0.6, warn: 0.3, better: "high" },
  clearance: { good: 10, warn: 20, better: "low" },
  halfLife: { good: 4, warn: 2, better: "high" },
};

function admetTone(key: string, value: number): "good" | "warn" | "bad" | "neutral" {
  const rule = TONE_THRESHOLDS[key];
  if (!rule) return "neutral";
  if (rule.better === "high") {
    if (value >= rule.good) return "good";
    if (value >= rule.warn) return "warn";
    return "bad";
  }
  if (value <= rule.good) return "good";
  if (value <= rule.warn) return "warn";
  return "bad";
}

export function DetailDrawer({
  compound,
  meta,
  filter,
  selected,
  onClose,
  onToggleSelect,
}: {
  compound: Compound;
  meta: Meta;
  filter: FilterState;
  selected: boolean;
  onClose: () => void;
  onToggleSelect: (id: string) => void;
}) {
  const descriptorRows: [string, string][] = [
    ["MW", `${num(compound.descriptors.mw, 2)} Da`],
    ["logP", num(compound.descriptors.logp, 2)],
    ["TPSA", `${num(compound.descriptors.tpsa, 1)} Å²`],
    ["HBD", String(compound.descriptors.hbd)],
    ["HBA", String(compound.descriptors.hba)],
    ["Rotatable bonds", String(compound.descriptors.rotb)],
    ["Rings", String(compound.descriptors.rings)],
    ["Aromatic rings", String(compound.descriptors.aromaticRings)],
    ["Heavy atoms", String(compound.descriptors.heavyAtoms)],
    ["Fraction sp³", num(compound.descriptors.fracCsp3, 2)],
    ["Molar refractivity", num(compound.descriptors.mr, 1)],
    ["QED", num(compound.descriptors.qed, 3)],
  ];

  const ruleRows: { label: string; ok: boolean; detail: string }[] = [
    { label: "Lipinski", ok: compound.rules.lipinskiViolations <= 1, detail: `${compound.rules.lipinskiViolations} violation${compound.rules.lipinskiViolations === 1 ? "" : "s"}` },
    { label: "Veber", ok: compound.rules.veber, detail: "RotB ≤ 10 · TPSA ≤ 140" },
    { label: "Ghose", ok: compound.rules.ghose, detail: "MW, logP, MR, atoms" },
    { label: "Egan", ok: compound.rules.egan, detail: "logP ≤ 5.88 · TPSA ≤ 131.6" },
    { label: "PAINS", ok: compound.rules.pains === 0, detail: `${compound.rules.pains} match${compound.rules.pains === 1 ? "" : "es"}` },
    { label: "Brenk", ok: compound.rules.brenk === 0, detail: `${compound.rules.brenk} alert${compound.rules.brenk === 1 ? "" : "s"}` },
  ];

  return (
    <div className="overlay overlay-drawer" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`${compound.name} dossier`}>
        <header className="drawer-head">
          <div>
            <div className="drawer-kicker">
              <span className="mono">{compound.id}</span>
              <Chip tone={compound.source === "reference" ? "accent" : compound.source === "challenge" ? "warn" : "neutral"}>{compound.series}</Chip>
              {compound.source === "reference" ? <Chip tone="accent">reference drug</Chip> : null}
            </div>
            <h2>{compound.name}</h2>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="close dossier">
            <Icon name="close" size={16} />
          </Button>
        </header>

        <div className="drawer-body">
          <div className="structure-card">
            <img src={structureUrl(compound.id, 360, 230)} alt={`structure of ${compound.name}`} />
            <div className="structure-meta">
              <span className="mono">{compound.formula}</span>
              <span className="mono">{num(compound.descriptors.mw, 2)} Da</span>
            </div>
          </div>

          <div className="smiles-row">
            <code>{compound.smiles}</code>
            <CopyButton text={compound.smiles} label="SMILES" />
          </div>

          <section className="dossier-section">
            <h3>
              Drug-likeness
              <span className="dossier-count">
                {ruleRows.filter((row) => row.ok).length}/{ruleRows.length} passed
              </span>
            </h3>
            <ul className="rule-list">
              {ruleRows.map((row) => (
                <li key={row.label}>
                  <span className={`rule-mark ${row.ok ? "ok" : "fail"}`}>{row.ok ? <Icon name="check" size={12} /> : <Icon name="close" size={11} />}</span>
                  <span className="rule-name">{row.label}</span>
                  <span className="rule-detail">{row.detail}</span>
                </li>
              ))}
            </ul>
            {compound.alerts.length ? (
              <div className="alert-block">
                <span className="eyebrow">Structural alerts</span>
                <div className="chip-row">
                  {compound.alerts.map((alert) => (
                    <Chip key={alert} tone="warn">
                      {alert.replace(/_/g, " ")}
                    </Chip>
                  ))}
                </div>
              </div>
            ) : (
              <p className="field-hint">No structural alerts detected.</p>
            )}
          </section>

          <section className="dossier-section">
            <h3>ADMET estimates</h3>
            <div className="admet-list">
              {meta.models.map((model) => {
                const value = (compound.admet as unknown as Record<string, number>)[model.key];
                const [lo, hi] = model.domain;
                const position = Math.max(0, Math.min(1, (value - lo) / (hi - lo || 1)));
                const range = filter.ranges[model.key];
                const tone = admetTone(model.key, value);
                return (
                  <div className="admet-row" key={model.key}>
                    <div className="admet-row-head">
                      <span>{model.label}</span>
                      <span className={`mono admet-value tone-${tone}`}>
                        {num(value, model.unit === "probability" ? 3 : 2)}
                        {model.unit !== "probability" ? <em> {model.unit}</em> : null}
                      </span>
                    </div>
                    <div className="admet-bar">
                      <span className={`admet-fill tone-${tone}`} style={{ width: `${position * 100}%` }} />
                      {hasRange(range) && range.min !== null ? (
                        <span className="admet-marker" style={{ left: `${((range.min - lo) / (hi - lo || 1)) * 100}%` }} title={`filter min ${range.min}`} />
                      ) : null}
                      {hasRange(range) && range.max !== null ? (
                        <span className="admet-marker" style={{ left: `${((range.max - lo) / (hi - lo || 1)) * 100}%` }} title={`filter max ${range.max}`} />
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="rail-note">Heuristic triage model {meta.admetModel}. Not experimental data.</p>
          </section>

          <section className="dossier-section">
            <h3>Descriptors</h3>
            <dl className="descriptor-grid">
              {descriptorRows.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="mono">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        <footer className="drawer-foot">
          <Button variant={selected ? "default" : "primary"} icon={selected ? "check" : "plus"} onClick={() => onToggleSelect(compound.id)}>
            {selected ? "In selection" : "Add to selection"}
          </Button>
          <CopyButton text={compound.id} label="Copy ID" />
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </footer>
      </aside>
    </div>
  );
}
