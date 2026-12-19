import { useState } from "react";
import type { CompareResult, Compound, Run, VerifyResult } from "../lib/types";
import { api, runBundleUrl, runCsvUrl } from "../lib/api";
import { filterChips, type FieldDef } from "../lib/filters";
import { dateLabel, num, pct, shortHash, timeAgo } from "../lib/format";
import { Button, Chip, Dialog, Icon } from "./ui";

type VerifyState = { loading: boolean; result?: VerifyResult; error?: string };

export function RunsView({
  runs,
  fields,
  recordsById,
  onLoad,
  onDelete,
  onDuplicate,
  onOpenCompound,
}: {
  runs: Run[];
  fields: FieldDef[];
  recordsById: Map<string, Compound>;
  onLoad: (run: Run) => void;
  onDelete: (run: Run) => Promise<void>;
  onDuplicate: (run: Run) => Promise<void>;
  onOpenCompound: (id: string) => void;
}) {
  const [verify, setVerify] = useState<Record<string, VerifyState>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [compare, setCompare] = useState<CompareResult | null>(null);
  const [comparing, setComparing] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Run | null>(null);

  const toggleCompare = (id: string) => {
    setCompare(null);
    setSelected((previous) => {
      if (previous.includes(id)) return previous.filter((item) => item !== id);
      if (previous.length >= 2) return [previous[1], id];
      return [...previous, id];
    });
  };

  const runCompare = async () => {
    if (selected.length !== 2) return;
    setComparing(true);
    try {
      const result = await api.compare(selected[0], selected[1]);
      setCompare(result);
    } finally {
      setComparing(false);
    }
  };

  const runVerify = async (run: Run) => {
    setVerify((previous) => ({ ...previous, [run.id]: { loading: true } }));
    try {
      const result = await api.verifyRun(run.id);
      setVerify((previous) => ({ ...previous, [run.id]: { loading: false, result } }));
    } catch (error) {
      setVerify((previous) => ({ ...previous, [run.id]: { loading: false, error: (error as Error).message } }));
    }
  };

  const compareColumn = (title: string, ids: string[], tone: string) => (
    <div className={`compare-col compare-${tone}`}>
      <header>
        <span className="eyebrow">{title}</span>
        <strong>{ids.length}</strong>
      </header>
      <div className="compare-list">
        {ids.slice(0, 60).map((id) => {
          const compound = recordsById.get(id);
          return (
            <button key={id} type="button" className="compare-item" onClick={() => onOpenCompound(id)}>
              <span className="mono">{id}</span>
              <span>{compound?.name ?? "unknown"}</span>
              <span className="mono compare-mw">{compound ? num(compound.descriptors.mw, 0) : "—"}</span>
            </button>
          );
        })}
        {ids.length > 60 ? <p className="field-hint">+ {ids.length - 60} more</p> : null}
        {ids.length === 0 ? <p className="field-hint">No compounds.</p> : null}
      </div>
    </div>
  );

  return (
    <div className="runs-view">
      <header className="view-head">
        <div>
          <span className="eyebrow">Experiment history</span>
          <h1>Saved screening runs</h1>
          <p>
            Every run stores its filter document, the matched id set and a content hash, so it can be reloaded, compared or re-derived
            later.
          </p>
        </div>
        <div className="view-head-actions">
          <Button variant="default" icon="compare" disabled={selected.length !== 2 || comparing} onClick={runCompare}>
            {comparing ? "Comparing…" : `Compare (${selected.length}/2)`}
          </Button>
        </div>
      </header>

      {runs.length === 0 ? (
        <div className="empty-state">
          <Icon name="history" size={28} />
          <h2>No runs yet</h2>
          <p>Run a screening and save it to build a reproducible experiment trail.</p>
        </div>
      ) : (
        <div className="run-list">
          {runs.map((run) => {
            const chips = filterChips(run.filter, fields);
            const state = verify[run.id];
            const isSelected = selected.includes(run.id);
            return (
              <article key={run.id} className={`run-card ${isSelected ? "selected" : ""}`}>
                <div className="run-select">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleCompare(run.id)}
                    aria-label={`select ${run.name} for comparison`}
                  />
                </div>
                <div className="run-main">
                  <div className="run-title">
                    <h3>{run.name}</h3>
                    <span className="run-time">{timeAgo(run.createdAt)}</span>
                  </div>
                  {run.note ? <p className="run-note">{run.note}</p> : null}
                  <div className="chip-row">
                    {chips.length ? chips.map((chip, index) => <Chip key={`${chip.label}-${index}`} tone={chip.kind}>{chip.label}</Chip>) : <Chip tone="neutral">no filters · whole library</Chip>}
                  </div>
                  <div className="run-meta">
                    <span>{dateLabel(run.createdAt)}</span>
                    <span>dataset v{run.datasetVersion}</span>
                    <span className="mono" title={run.resultHash}>result {shortHash(run.resultHash)}</span>
                    <span className="mono" title={run.filtersHash}>filter {shortHash(run.filtersHash)}</span>
                  </div>
                </div>

                <div className="run-stats">
                  <div>
                    <span className="eyebrow">Matched</span>
                    <strong className="mono">{run.resultCount}</strong>
                  </div>
                  <div>
                    <span className="eyebrow">Pass rate</span>
                    <strong className="mono">{pct(run.stats.passRate, 1)}</strong>
                  </div>
                  <div>
                    <span className="eyebrow">Median QED</span>
                    <strong className="mono">{num(run.stats.median.qed, 2)}</strong>
                  </div>
                </div>

                <div className="run-actions">
                  <Button size="sm" variant="primary" icon="play" onClick={() => onLoad(run)}>
                    Load
                  </Button>
                  <Button size="sm" icon="download" onClick={() => {
                    window.location.href = runBundleUrl(run.id);
                  }}>
                    Bundle
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => {
                    window.location.href = runCsvUrl(run.id);
                  }}>
                    CSV
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => runVerify(run)} disabled={state?.loading}>
                    {state?.loading ? "Checking…" : "Verify"}
                  </Button>
                  <Button size="sm" variant="ghost" icon="copy" onClick={() => onDuplicate(run)}>
                    Duplicate
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setPendingDelete(run)} aria-label="delete run">
                    <Icon name="trash" size={15} />
                  </Button>
                </div>

                {state?.result ? (
                  <div className={`verify-strip ${state.result.ok ? "ok" : "fail"}`}>
                    <Icon name={state.result.ok ? "check" : "alert"} size={14} />
                    <span>
                      {state.result.ok
                        ? `Reproduced ${state.result.recomputedCount} compounds · hash ${shortHash(state.result.recomputedHash ?? "")}`
                        : state.result.reason}
                    </span>
                  </div>
                ) : null}
                {state?.error ? (
                  <div className="verify-strip fail">
                    <Icon name="alert" size={14} />
                    <span>{state.error}</span>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      {compare ? (
        <section className="compare-panel">
          <header className="compare-head">
            <div>
              <span className="eyebrow">Run diff</span>
              <h2>
                {compare.a.name} <span className="muted">vs</span> {compare.b.name}
              </h2>
              <p>
                {compare.counts.kept} shared · {compare.counts.onlyA} only in A · {compare.counts.onlyB} only in B
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setCompare(null)} aria-label="close comparison">
              <Icon name="close" size={15} />
            </Button>
          </header>
          <div className="compare-grid">
            {compareColumn("Shared", compare.kept, "shared")}
            {compareColumn(`Only in ${compare.a.name}`, compare.onlyA, "a")}
            {compareColumn(`Only in ${compare.b.name}`, compare.onlyB, "b")}
          </div>
        </section>
      ) : null}

      {pendingDelete ? (
        <Dialog
          title="Delete run?"
          subtitle={`${pendingDelete.name} · ${pendingDelete.resultCount} compounds`}
          onClose={() => setPendingDelete(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setPendingDelete(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={async () => {
                  const target = pendingDelete;
                  setPendingDelete(null);
                  await onDelete(target);
                  setSelected((previous) => previous.filter((id) => id !== target.id));
                  if (compare && (compare.a.id === target.id || compare.b.id === target.id)) setCompare(null);
                }}
              >
                Delete run
              </Button>
            </>
          }
        >
          <p className="dialog-text">
            The saved filter, result hash and notes will be removed. Exported bundles stay valid because they carry their own copy of the
            dataset and manifest.
          </p>
        </Dialog>
      ) : null}
    </div>
  );
}
