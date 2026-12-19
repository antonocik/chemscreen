import type { Meta } from "../lib/types";
import { CopyButton, Icon } from "./ui";

const STEPS = [
  {
    title: "Filter document",
    body: "Every control in the rail serialises to a small JSON document: inclusive numeric ranges, rule toggles, alert ceilings and the structure query.",
  },
  {
    title: "Deterministic evaluation",
    body: "The same engine applies those primitives to the frozen library snapshot. No random seeds, no sampling, no hidden state.",
  },
  {
    title: "Content hashes",
    body: "The dataset, the filter document and the sorted result ids each get a SHA-256 digest. Saving a run stores all three.",
  },
  {
    title: "Offline replay",
    body: "An exported bundle ships the snapshot, the filter, a standalone screen.py and the expected hash. Re-running it either matches or fails loudly.",
  },
];

export function MethodView({ meta }: { meta: Meta }) {
  const topSeries = meta.series.slice(0, 14);
  const maxSeries = Math.max(1, ...topSeries.map((item) => item.count));

  return (
    <div className="method-view">
      <header className="view-head">
        <div>
          <span className="eyebrow">Method</span>
          <h1>Reproducibility, models and provenance</h1>
          <p>
            ChemScreen is a triage console for a fixed, illustrative screening library. This page documents exactly what a saved run
            contains and how every number is produced.
          </p>
        </div>
      </header>

      <section className="method-grid">
        {STEPS.map((step, index) => (
          <article className="method-card" key={step.title}>
            <span className="step-index mono">{String(index + 1).padStart(2, "0")}</span>
            <h3>{step.title}</h3>
            <p>{step.body}</p>
          </article>
        ))}
      </section>

      <section className="method-panel">
        <header className="panel-head">
          <div>
            <span className="eyebrow">Provenance</span>
            <h2>Current library and engine</h2>
          </div>
        </header>
        <dl className="provenance">
          <div>
            <dt>Application</dt>
            <dd className="mono">{meta.appVersion}</dd>
          </div>
          <div>
            <dt>Screen engine</dt>
            <dd className="mono">{meta.engineVersion}</dd>
          </div>
          <div>
            <dt>ADMET model</dt>
            <dd className="mono">{meta.admetModel}</dd>
          </div>
          <div>
            <dt>Dataset version</dt>
            <dd className="mono">v{meta.dataset.version}</dd>
          </div>
          <div>
            <dt>Compounds</dt>
            <dd className="mono">{meta.dataset.count}</dd>
          </div>
          <div className="provenance-hash">
            <dt>Dataset SHA-256</dt>
            <dd>
              <code>{meta.dataset.sha256}</code>
              <CopyButton text={meta.dataset.sha256} label="Copy" />
            </dd>
          </div>
        </dl>
      </section>

      <section className="method-panel">
        <header className="panel-head">
          <div>
            <span className="eyebrow">ADMET model</span>
            <h2>Transparent equations, not black boxes</h2>
          </div>
          <p className="panel-note">
            Only ESOL solubility is literature-derived (Delaney 2004). The remaining endpoints are heuristics calibrated to produce
            plausible ranges. They are for ranking and triage only.
          </p>
        </header>
        <div className="model-table-wrap">
          <table className="model-table">
            <thead>
              <tr>
                <th>Endpoint</th>
                <th>Unit</th>
                <th>Equation</th>
                <th>Direction</th>
              </tr>
            </thead>
            <tbody>
              {meta.models.map((model) => (
                <tr key={model.key}>
                  <td>
                    <strong>{model.label}</strong>
                    <span className="model-note">{model.note}</span>
                  </td>
                  <td className="mono">{model.unit}</td>
                  <td>
                    <code>{model.equation}</code>
                  </td>
                  <td>
                    <span className={`direction ${model.higherIsBetter ? "up" : "down"}`}>
                      {model.higherIsBetter ? "higher is better" : "lower is better"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="method-panel">
        <header className="panel-head">
          <div>
            <span className="eyebrow">Library</span>
            <h2>Composition</h2>
          </div>
          <p className="panel-note">
            {meta.sources.reference ?? 0} reference drugs · {meta.sources.analog ?? 0} combinatorial analogs · {meta.sources.challenge ?? 0}{" "}
            challenge compounds with deliberate liabilities.
          </p>
        </header>
        <div className="series-bars">
          {topSeries.map((series) => (
            <div className="series-bar" key={series.name}>
              <span className="series-name">{series.name}</span>
              <span className="series-track">
                <span style={{ width: `${(series.count / maxSeries) * 100}%` }} />
              </span>
              <span className="mono series-count">{series.count}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="callout">
        <Icon name="alert" size={18} />
        <div>
          <h3>Scope and limitations</h3>
          <p>
            The library is synthetic and illustrative: analogs are generated combinatorially from medicinal-chemistry cores, and ADMET
            values are computed, not measured. Do not use this tool for real compound selection, regulatory filing or clinical decisions.
            The reproducibility machinery, however, is real and applies unchanged to a curated dataset.
          </p>
        </div>
      </section>
    </div>
  );
}
