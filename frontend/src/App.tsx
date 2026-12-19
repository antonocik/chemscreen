import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Compound, FilterState, Meta, Run, SearchCapabilities } from "./lib/types";
import { ALL_FIELDS, applyFilter, cloneFilter, computeStats, EMPTY_FILTER, filterChips, isFilterEmpty, type Preset } from "./lib/filters";
import { api, capabilities, deployment, downloadBundle, saveBlob } from "./lib/api";
import { dateLabel, pct, shortHash, toCsv } from "./lib/format";
import { FilterRail } from "./components/FilterRail";
import { KpiStrip, ResultsTable, ScatterPlot } from "./components/Results";
import { DetailDrawer } from "./components/Detail";
import { RunsView } from "./components/Runs";
import { MethodView } from "./components/Method";
import { Button, Chip, Dialog, Icon, Toasts, type ToastMessage } from "./components/ui";

type View = "screen" | "runs" | "method";

export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [records, setRecords] = useState<Compound[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<View>("screen");
  const [filter, setFilter] = useState<FilterState>(cloneFilter(EMPTY_FILTER));
  const [activeRun, setActiveRun] = useState<Run | null>(null);
  const [caps, setCaps] = useState<SearchCapabilities>({ free: true, fragments: [], references: [] });
  const [searchIds, setSearchIds] = useState<Set<string> | null>(null);
  const [searchStatus, setSearchStatus] = useState<{ loading: boolean; error: string | null; count: number | null }>({
    loading: false,
    error: null,
    count: null,
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [focusId, setFocusId] = useState<string | null>(null);
  const [axes, setAxes] = useState({ xKey: "mw", yKey: "logp", colorKey: "match" });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [saveOpen, setSaveOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveNote, setSaveNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">(() => (localStorage.getItem("chemscreen-theme") === "dark" ? "dark" : "light"));
  const toastId = useRef(0);

  const pushToast = useCallback((kind: ToastMessage["kind"], message: string) => {
    const id = ++toastId.current;
    setToasts((previous) => [...previous, { id, kind, message }]);
    setTimeout(() => setToasts((previous) => previous.filter((toast) => toast.id !== id)), 5000);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("chemscreen-theme", theme);
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [metaPayload, compoundPayload, runPayload, capsPayload] = await Promise.all([
          api.meta(),
          api.compounds(),
          api.runs(),
          capabilities(),
        ]);
        if (cancelled) return;
        setMeta(metaPayload);
        setRecords(compoundPayload.records);
        setRuns(runPayload.runs);
        setCaps(capsPayload);
        setSaveName(`Screening ${new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })}`);
      } catch (error) {
        if (!cancelled) setLoadError((error as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshRuns = useCallback(async () => {
    try {
      const payload = await api.runs();
      setRuns(payload.runs);
    } catch (error) {
      pushToast("error", `Could not refresh runs: ${(error as Error).message}`);
    }
  }, [pushToast]);

  const searchMode = filter.search.mode;
  const searchQuery = filter.search.query;
  const searchThreshold = filter.search.threshold;

  useEffect(() => {
    if (searchMode === "none" || !searchQuery.trim()) {
      setSearchIds(null);
      setSearchStatus({ loading: false, error: null, count: null });
      return;
    }
    let cancelled = false;
    setSearchStatus((previous) => ({ ...previous, loading: true, error: null }));
    const timer = setTimeout(async () => {
      try {
        const result = await api.search({ mode: searchMode, query: searchQuery, threshold: searchThreshold });
        if (cancelled) return;
        setSearchIds(new Set(result.ids));
        setSearchStatus({ loading: false, error: null, count: result.count });
      } catch (error) {
        if (cancelled) return;
        setSearchIds(new Set());
        setSearchStatus({ loading: false, error: (error as Error).message, count: null });
      }
    }, 450);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchMode, searchQuery, searchThreshold]);

  const fields = useMemo(() => (meta ? ALL_FIELDS(meta.models) : []), [meta]);
  const recordsById = useMemo(() => new Map(records.map((record) => [record.id, record])), [records]);
  const matched = useMemo(() => applyFilter(records, filter, searchIds), [records, filter, searchIds]);
  const stats = useMemo(() => computeStats(matched, records.length), [matched, records.length]);
  const chips = useMemo(() => filterChips(filter, fields), [filter, fields]);
  const focusCompound = focusId ? recordsById.get(focusId) ?? null : null;

  const updateFilter = useCallback((next: FilterState) => {
    setFilter(next);
    setActiveRun(null);
  }, []);

  const applyPreset = (preset: Preset) => {
    updateFilter(preset.apply(filter));
    pushToast("info", `Preset applied: ${preset.label}`);
  };

  const resetFilter = () => {
    updateFilter(cloneFilter(EMPTY_FILTER));
    setSelected(new Set());
  };

  const toggleSelect = (id: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected((previous) => {
      const allSelected = matched.length > 0 && matched.every((record) => previous.has(record.id));
      if (allSelected) return new Set();
      return new Set(matched.map((record) => record.id));
    });
  };

  const loadRun = (run: Run) => {
    setFilter(cloneFilter(run.filter));
    setActiveRun(run);
    setView("screen");
    setSelected(new Set());
    pushToast("info", `Loaded “${run.name}” · ${run.resultCount} compounds`);
  };

  const saveRun = async () => {
    if (!saveName.trim()) return;
    setBusy(true);
    try {
      const run = await api.saveRun(saveName.trim(), saveNote.trim(), filter);
      setActiveRun(run);
      setSaveOpen(false);
      setSaveNote("");
      await refreshRuns();
      pushToast("success", `Saved “${run.name}” · ${run.resultCount} compounds · ${shortHash(run.resultHash)}`);
    } catch (error) {
      pushToast("error", `Save failed: ${(error as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = (onlySelection = false) => {
    const subset = onlySelection ? matched.filter((record) => selected.has(record.id)) : matched;
    if (!subset.length) {
      pushToast("error", "Nothing to export");
      return;
    }
    saveBlob(new Blob([toCsv(subset)], { type: "text/csv" }), `chemscreen-${onlySelection ? "selection" : "results"}.csv`);
    pushToast("success", `Exported ${subset.length} rows as CSV`);
  };

  const exportBundle = async (name: string, note: string) => {
    setBusy(true);
    try {
      await downloadBundle(name, note, filter);
      setExportOpen(false);
      pushToast("success", "Reproducible bundle downloaded");
    } catch (error) {
      pushToast("error", `Export failed: ${(error as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const deleteRun = async (run: Run) => {
    try {
      await api.deleteRun(run.id);
      if (activeRun?.id === run.id) setActiveRun(null);
      await refreshRuns();
      pushToast("success", `Deleted “${run.name}”`);
    } catch (error) {
      pushToast("error", `Delete failed: ${(error as Error).message}`);
    }
  };

  const duplicateRun = async (run: Run) => {
    try {
      const copy = await api.duplicateRun(run.id);
      await refreshRuns();
      pushToast("success", `Duplicated as “${copy.name}”`);
    } catch (error) {
      pushToast("error", `Duplicate failed: ${(error as Error).message}`);
    }
  };

  if (loadError) {
    return (
      <div className="boot-error">
        <Icon name="alert" size={26} />
        <h1>Could not load the screening library</h1>
        <p>{loadError}</p>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Retry
        </Button>
      </div>
    );
  }

  if (!meta) {
    return (
      <div className="boot">
        <div className="boot-mark">
          <Icon name="flask" size={26} />
        </div>
        <span className="eyebrow">ChemScreen</span>
        <p>Loading screening library…</p>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="flask" size={18} />
          </span>
          <div className="brand-text">
            <span className="brand-name">ChemScreen</span>
            <span className="brand-sub">screening &amp; filtering console</span>
          </div>
        </div>

        <nav className="tabs">
          {(
            [
              ["screen", "Screen", "filter"],
              ["runs", "History", "history"],
              ["method", "Method", "book"],
            ] as const
          ).map(([id, label, icon]) => (
            <button key={id} type="button" className={`tab ${view === id ? "active" : ""}`} onClick={() => setView(id)}>
              <Icon name={icon} size={15} />
              {label}
              {id === "runs" && runs.length ? <span className="tab-count">{runs.length}</span> : null}
            </button>
          ))}
        </nav>

        <div className="topbar-right">
          <span className="dataset-pill" title={meta.dataset.sha256}>
            <span className="dataset-dot" />
            <span>
              v{meta.dataset.version} · {meta.dataset.count} compounds
            </span>
            <span className="mono dataset-hash">{shortHash(meta.dataset.sha256, 7)}</span>
            {deployment === "static" ? (
              <span className="dataset-hash" title="Runs are stored in this browser; exports are built client-side.">
                local
              </span>
            ) : null}
          </span>
          <button
            type="button"
            className="theme-toggle"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label="toggle theme"
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
          </button>
        </div>
      </header>

      {view === "screen" ? (
        <main className="screen-grid">
          <FilterRail
            filter={filter}
            meta={meta}
            capabilities={caps}
            records={records}
            matchedCount={matched.length}
            searchStatus={searchStatus}
            onChange={updateFilter}
            onSearchNow={() => {
              setSearchStatus((previous) => ({ ...previous, loading: true }));
              api
                .search(filter.search)
                .then((result) => {
                  setSearchIds(new Set(result.ids));
                  setSearchStatus({ loading: false, error: null, count: result.count });
                })
                .catch((error: Error) => setSearchStatus({ loading: false, error: error.message, count: null }));
            }}
            onPreset={applyPreset}
            onReset={resetFilter}
          />

          <div className="content">
            <div className="content-head">
              <div className="content-title">
                <span className="eyebrow">Screening</span>
                <h1>
                  {matched.length} candidate{matched.length === 1 ? "" : "s"}
                  <span className="muted"> / {records.length}</span>
                </h1>
                <div className="content-chips">
                  {activeRun ? (
                    <Chip tone="accent" onClick={() => setView("runs")} title="open history">
                      run · {activeRun.name}
                    </Chip>
                  ) : null}
                  {chips.slice(0, 6).map((chip, index) => (
                    <Chip key={`${chip.label}-${index}`} tone={chip.kind}>
                      {chip.label}
                    </Chip>
                  ))}
                  {chips.length > 6 ? <Chip tone="neutral">+{chips.length - 6}</Chip> : null}
                  {isFilterEmpty(filter) ? <span className="content-hint">whole library, no filters</span> : null}
                </div>
              </div>
              <div className="content-actions">
                <Button variant="default" icon="download" onClick={() => setExportOpen(true)}>
                  Export
                </Button>
                <Button variant="primary" icon="save" onClick={() => setSaveOpen(true)}>
                  Save run
                </Button>
              </div>
            </div>

            {searchStatus.error ? (
              <div className="notice">
                <Icon name="alert" size={15} />
                <span>Structure search failed: {searchStatus.error}</span>
              </div>
            ) : null}

            <KpiStrip stats={stats} matched={matched.length} />

            <ScatterPlot
              all={records}
              matched={matched}
              fields={fields}
              xKey={axes.xKey}
              yKey={axes.yKey}
              colorKey={axes.colorKey}
              filter={filter}
              selectedIds={selected}
              focusId={focusId}
              onChange={(patch) => setAxes((previous) => ({ ...previous, ...patch }))}
              onFocus={setFocusId}
            />

            <ResultsTable
              records={matched}
              selectedIds={selected}
              focusId={focusId}
              onToggleSelect={toggleSelect}
              onToggleAll={toggleAll}
              onFocus={setFocusId}
            />

            <footer className="content-foot">
              <span>
                Dataset v{meta.dataset.version} · {meta.dataset.count} compounds · sha256 {shortHash(meta.dataset.sha256, 12)}
              </span>
              <span>
                ADMET values are transparent heuristics · <button type="button" className="link" onClick={() => setView("method")}>method</button>
              </span>
            </footer>
          </div>
        </main>
      ) : null}

      {view === "runs" ? (
        <main className="page">
          <RunsView
            runs={runs}
            fields={fields}
            recordsById={recordsById}
            onLoad={loadRun}
            onDelete={deleteRun}
            onDuplicate={duplicateRun}
            onOpenCompound={setFocusId}
          />
        </main>
      ) : null}

      {view === "method" ? (
        <main className="page">
          <MethodView meta={meta} />
        </main>
      ) : null}

      {selected.size > 0 ? (
        <div className="selection-bar">
          <span>
            <strong className="mono">{selected.size}</strong> selected
          </span>
          <div className="selection-actions">
            <Button size="sm" variant="ghost" icon="download" onClick={() => exportCsv(true)}>
              Export selection
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </div>
        </div>
      ) : null}

      {focusCompound ? (
        <DetailDrawer
          compound={focusCompound}
          meta={meta}
          filter={filter}
          selected={selected.has(focusCompound.id)}
          onClose={() => setFocusId(null)}
          onToggleSelect={toggleSelect}
        />
      ) : null}

      {saveOpen ? (
        <Dialog
          title="Save screening run"
          subtitle={`${matched.length} compounds · ${chips.length} active filter${chips.length === 1 ? "" : "s"}`}
          onClose={() => setSaveOpen(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setSaveOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" icon="save" onClick={saveRun} disabled={busy || !saveName.trim()}>
                {busy ? "Saving…" : "Save run"}
              </Button>
            </>
          }
        >
          <label className="field">
            <span>Run name</span>
            <input className="input" value={saveName} onChange={(event) => setSaveName(event.target.value)} maxLength={120} autoFocus />
          </label>
          <label className="field">
            <span>Note</span>
            <textarea
              className="input textarea"
              rows={3}
              value={saveNote}
              onChange={(event) => setSaveNote(event.target.value)}
              placeholder="Hypothesis, project, next steps…"
              maxLength={2000}
            />
          </label>
          <div className="dialog-summary">
            <div>
              <span className="eyebrow">Filter document</span>
              <div className="chip-row">
                {chips.length ? chips.map((chip, index) => <Chip key={`${chip.label}-${index}`} tone={chip.kind}>{chip.label}</Chip>) : <Chip tone="neutral">none</Chip>}
              </div>
            </div>
            <div className="dialog-summary-stats">
              <span>
                <em>matched</em>
                <strong className="mono">{matched.length}</strong>
              </span>
              <span>
                <em>pass rate</em>
                <strong className="mono">{pct(stats.passRate, 1)}</strong>
              </span>
              <span>
                <em>median QED</em>
                <strong className="mono">{stats.median.qed ?? "—"}</strong>
              </span>
            </div>
          </div>
          <p className="field-hint">
            Saving stores the filter document, matched ids, statistics and SHA-256 hashes of the filter and result set against dataset
            v{meta.dataset.version}.
          </p>
        </Dialog>
      ) : null}

      {exportOpen ? (
        <ExportDialog
          meta={meta}
          matched={matched.length}
          chips={chips}
          busy={busy}
          defaultName={saveName || `Screening ${dateLabel(new Date().toISOString())}`}
          onClose={() => setExportOpen(false)}
          onBundle={exportBundle}
          onCsv={() => exportCsv(false)}
        />
      ) : null}

      <Toasts toasts={toasts} dismiss={(id) => setToasts((previous) => previous.filter((toast) => toast.id !== id))} />
    </div>
  );
}

function ExportDialog({
  meta,
  matched,
  chips,
  busy,
  defaultName,
  onClose,
  onBundle,
  onCsv,
}: {
  meta: Meta;
  matched: number;
  chips: { label: string }[];
  busy: boolean;
  defaultName: string;
  onClose: () => void;
  onBundle: (name: string, note: string) => Promise<void>;
  onCsv: () => void;
}) {
  const [name, setName] = useState(defaultName);
  const [note, setNote] = useState("");

  return (
    <Dialog
      title="Export reproducible bundle"
      subtitle="A zip that re-derives this exact result offline"
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="ghost" icon="download" onClick={onCsv}>
            CSV ({matched})
          </Button>
          <Button variant="primary" icon="download" onClick={() => onBundle(name, note)} disabled={busy || !name.trim()}>
            {busy ? "Preparing…" : "Download bundle"}
          </Button>
        </>
      }
    >
      <div className="export-grid">
        <div className="export-form">
          <label className="field">
            <span>Bundle name</span>
            <input className="input" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} />
          </label>
          <label className="field">
            <span>Note</span>
            <textarea className="input textarea" rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Optional context for whoever re-runs this" />
          </label>
          <div className="chip-row">
            {chips.length ? chips.map((chip, index) => <Chip key={`${chip.label}-${index}`} tone="neutral">{chip.label}</Chip>) : <Chip tone="neutral">whole library</Chip>}
          </div>
        </div>
        <div className="export-files">
          <span className="eyebrow">Bundle contents</span>
          <ul>
            <li>
              <code>manifest.json</code>
              <span>filter document, dataset + result hashes, model versions</span>
            </li>
            <li>
              <code>compounds.json</code>
              <span>frozen snapshot of {meta.dataset.count} compounds</span>
            </li>
            <li>
              <code>results.csv</code>
              <span>{matched} matched compounds, full descriptor set</span>
            </li>
            <li>
              <code>screen.py</code>
              <span>stdlib-only replay; exits non-zero on hash mismatch</span>
            </li>
            <li>
              <code>README.md</code>
              <span>provenance and run instructions</span>
            </li>
          </ul>
          <div className="export-hashes">
            <span>dataset <code>{shortHash(meta.dataset.sha256, 10)}</code></span>
            <span>engine <code>{meta.engineVersion}</code></span>
          </div>
        </div>
      </div>
    </Dialog>
  );
}
