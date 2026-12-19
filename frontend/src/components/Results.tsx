import { useMemo, useState } from "react";
import type { Compound, FilterState, RunStats } from "../lib/types";
import { type FieldDef } from "../lib/filters";
import { structureUrl } from "../lib/api";
import { num, pct } from "../lib/format";
import { Icon } from "./ui";

export function KpiStrip({ stats, matched }: { stats: RunStats; matched: number }) {
  const cells = [
    {
      label: "Matched",
      value: String(matched),
      sub: `of ${stats.total}`,
      bar: stats.total ? matched / stats.total : 0,
    },
    {
      label: "Pass rate",
      value: pct(stats.passRate, 1),
      sub: "of library",
      bar: stats.passRate,
    },
    {
      label: "Median QED",
      value: num(stats.median.qed, 3),
      sub: "drug-likeness",
      bar: stats.median.qed ?? 0,
    },
    {
      label: "Median logS",
      value: num(stats.median.logS, 2),
      sub: "ESOL, log mol/L",
      bar: Math.max(0, Math.min(1, ((stats.median.logS ?? -6) + 6) / 6)),
    },
    {
      label: "hERG-safe",
      value: String(stats.clean.hergSafe ?? 0),
      sub: `≤ 0.30 · ${matched ? pct((stats.clean.hergSafe ?? 0) / matched, 0) : "0%"}`,
      bar: matched ? (stats.clean.hergSafe ?? 0) / matched : 0,
    },
    {
      label: "Alert-free",
      value: String(stats.clean.alertFree ?? 0),
      sub: `PAINS-free ${stats.clean.painsFree ?? 0}`,
      bar: matched ? (stats.clean.alertFree ?? 0) / matched : 0,
    },
  ];
  return (
    <div className="kpis">
      {cells.map((cell) => (
        <div className="kpi" key={cell.label}>
          <span className="eyebrow">{cell.label}</span>
          <strong className="kpi-value">{cell.value}</strong>
          <span className="kpi-sub">{cell.sub}</span>
          <span className="kpi-bar">
            <span style={{ width: `${Math.max(0, Math.min(1, cell.bar)) * 100}%` }} />
          </span>
        </div>
      ))}
    </div>
  );
}

const GRADIENTS: Record<string, [string, string, string]> = {
  qed: ["#b4552d", "#d8b04a", "#1d7a68"],
  herg: ["#1d7a68", "#d8b04a", "#b4552d"],
  logS: ["#b4552d", "#d8b04a", "#1d7a68"],
  bbb: ["#b4552d", "#d8b04a", "#1d7a68"],
};

function lerpColor(a: string, b: string, t: number): string {
  const parse = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  const [r1, g1, b1] = parse(a);
  const [r2, g2, b2] = parse(b);
  return `rgb(${Math.round(r1 + (r2 - r1) * t)},${Math.round(g1 + (g2 - g1) * t)},${Math.round(b1 + (b2 - b1) * t)})`;
}

function gradientColor(stops: [string, string, string], t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped < 0.5 ? lerpColor(stops[0], stops[1], clamped * 2) : lerpColor(stops[1], stops[2], (clamped - 0.5) * 2);
}

function niceTicks(domain: [number, number], count = 5): number[] {
  const [lo, hi] = domain;
  const span = hi - lo || 1;
  const rough = span / count;
  const power = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((candidate) => candidate >= rough) ?? rough;
  const start = Math.ceil(lo / step) * step;
  const ticks: number[] = [];
  for (let value = start; value <= hi + step * 0.001; value += step) ticks.push(Number(value.toFixed(6)));
  return ticks;
}

export function ScatterPlot({
  all,
  matched,
  fields,
  xKey,
  yKey,
  colorKey,
  filter,
  selectedIds,
  focusId,
  onChange,
  onFocus,
}: {
  all: Compound[];
  matched: Compound[];
  fields: FieldDef[];
  xKey: string;
  yKey: string;
  colorKey: string;
  filter: FilterState;
  selectedIds: Set<string>;
  focusId: string | null;
  onChange: (patch: { xKey?: string; yKey?: string; colorKey?: string }) => void;
  onFocus: (id: string) => void;
}) {
  const [hover, setHover] = useState<{ compound: Compound; x: number; y: number } | null>(null);
  const xField = fields.find((field) => field.key === xKey) ?? fields[0];
  const yField = fields.find((field) => field.key === yKey) ?? fields[1];
  const matchedIds = useMemo(() => new Set(matched.map((record) => record.id)), [matched]);

  const W = 720;
  const H = 320;
  const M = { top: 16, right: 18, bottom: 38, left: 54 };
  const innerW = W - M.left - M.right;
  const innerH = H - M.top - M.bottom;

  const xDomain: [number, number] = xField.domain;
  const yDomain: [number, number] = yField.domain;
  const x = (value: number) => M.left + ((value - xDomain[0]) / (xDomain[1] - xDomain[0])) * innerW;
  const y = (value: number) => M.top + innerH - ((value - yDomain[0]) / (yDomain[1] - yDomain[0])) * innerH;

  const xTicks = niceTicks(xDomain);
  const yTicks = niceTicks(yDomain);
  const xRange = filter.ranges[xField.key];
  const yRange = filter.ranges[yField.key];

  const colorFor = (record: Compound) => {
    if (colorKey === "match") return matchedIds.has(record.id) ? "var(--accent)" : "var(--plot-muted)";
    const stops = GRADIENTS[colorKey] ?? GRADIENTS.qed;
    let value: number;
    if (colorKey === "qed") value = record.descriptors.qed;
    else if (colorKey === "herg") value = record.admet.herg;
    else if (colorKey === "logS") value = (record.admet.logS + 6) / 6;
    else value = record.admet.bbb;
    return gradientColor(stops, value);
  };

  const plotValue = (record: Compound, field: FieldDef) =>
    field.group === "physchem"
      ? (record.descriptors as unknown as Record<string, number>)[field.key]
      : (record.admet as unknown as Record<string, number>)[field.key];

  return (
    <div className="scatter-card">
      <div className="scatter-head">
        <div>
          <span className="eyebrow">Property space</span>
          <p className="scatter-sub">
            {matched.length} matched · {all.length} in library
          </p>
        </div>
        <div className="scatter-controls">
          <label>
            <span>X</span>
            <select className="select" value={xKey} onChange={(event) => onChange({ xKey: event.target.value })}>
              {fields.map((field) => (
                <option key={field.key} value={field.key}>
                  {field.short}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Y</span>
            <select className="select" value={yKey} onChange={(event) => onChange({ yKey: event.target.value })}>
              {fields.map((field) => (
                <option key={field.key} value={field.key}>
                  {field.short}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Color</span>
            <select className="select" value={colorKey} onChange={(event) => onChange({ colorKey: event.target.value })}>
              <option value="match">Match</option>
              <option value="qed">QED</option>
              <option value="herg">hERG</option>
              <option value="logS">logS</option>
              <option value="bbb">BBB</option>
            </select>
          </label>
        </div>
      </div>

      <div className="scatter-wrap">
        <svg viewBox={`0 0 ${W} ${H}`} className="scatter" role="img" aria-label="compound property scatter plot">
          {xRange && (xRange.min !== null || xRange.max !== null) ? (
            <g>
              {xRange.min !== null ? <rect x={M.left} y={M.top} width={Math.max(0, x(xRange.min) - M.left)} height={innerH} className="plot-excluded" /> : null}
              {xRange.max !== null ? (
                <rect x={x(xRange.max)} y={M.top} width={Math.max(0, M.left + innerW - x(xRange.max))} height={innerH} className="plot-excluded" />
              ) : null}
            </g>
          ) : null}
          {yRange && (yRange.min !== null || yRange.max !== null) ? (
            <g>
              {yRange.min !== null ? (
                <rect x={M.left} y={y(yRange.min)} width={innerW} height={Math.max(0, M.top + innerH - y(yRange.min))} className="plot-excluded" />
              ) : null}
              {yRange.max !== null ? <rect x={M.left} y={M.top} width={innerW} height={Math.max(0, y(yRange.max) - M.top)} className="plot-excluded" /> : null}
            </g>
          ) : null}

          {xTicks.map((tick) => (
            <g key={`x-${tick}`}>
              <line x1={x(tick)} x2={x(tick)} y1={M.top} y2={M.top + innerH} className="plot-grid" />
              <text x={x(tick)} y={H - 14} className="plot-tick" textAnchor="middle">
                {tick}
              </text>
            </g>
          ))}
          {yTicks.map((tick) => (
            <g key={`y-${tick}`}>
              <line x1={M.left} x2={M.left + innerW} y1={y(tick)} y2={y(tick)} className="plot-grid" />
              <text x={M.left - 8} y={y(tick) + 3.5} className="plot-tick" textAnchor="end">
                {tick}
              </text>
            </g>
          ))}

          <line x1={M.left} x2={M.left + innerW} y1={M.top + innerH} y2={M.top + innerH} className="plot-axis" />
          <line x1={M.left} x2={M.left} y1={M.top} y2={M.top + innerH} className="plot-axis" />
          <text x={M.left + innerW} y={H - 1} className="plot-axis-label" textAnchor="end">
            {xField.label}
            {xField.unit ? ` (${xField.unit})` : ""}
          </text>
          <text x={12} y={M.top + innerH / 2} className="plot-axis-label" textAnchor="middle" transform={`rotate(-90 12 ${M.top + innerH / 2})`}>
            {yField.label}
            {yField.unit ? ` (${yField.unit})` : ""}
          </text>

          {all.map((record) => {
            if (matchedIds.has(record.id)) return null;
            const cx = x(plotValue(record, xField));
            const cy = y(plotValue(record, yField));
            if (cx < M.left || cx > M.left + innerW || cy < M.top || cy > M.top + innerH) return null;
            return <circle key={record.id} cx={cx} cy={cy} r={1.6} className="plot-dot-muted" />;
          })}

          {matched.map((record) => {
            const cx = x(plotValue(record, xField));
            const cy = y(plotValue(record, yField));
            const isSelected = selectedIds.has(record.id);
            const isFocus = focusId === record.id;
            return (
              <circle
                key={record.id}
                cx={cx}
                cy={cy}
                r={isFocus ? 6 : isSelected ? 5 : 3.4}
                fill={colorFor(record)}
                className={`plot-dot ${isSelected ? "selected" : ""} ${isFocus ? "focus" : ""}`}
                onMouseEnter={() => setHover({ compound: record, x: cx, y: cy })}
                onMouseLeave={() => setHover(null)}
                onClick={() => onFocus(record.id)}
              />
            );
          })}
        </svg>

        {hover ? (
          <div
            className="plot-tooltip"
            style={{
              left: `${(hover.x / W) * 100}%`,
              top: `${(hover.y / H) * 100}%`,
            }}
          >
            <strong>{hover.compound.name}</strong>
            <span>
              {xField.short} {num(plotValue(hover.compound, xField), xField.digits)} · {yField.short}{" "}
              {num(plotValue(hover.compound, yField), yField.digits)}
            </span>
            <span className="mono">{hover.compound.id}</span>
          </div>
        ) : null}

        <div className="scatter-legend">
          {colorKey === "match" ? (
            <>
              <span className="legend-item">
                <i className="legend-dot" style={{ background: "var(--accent)" }} /> matched
              </span>
              <span className="legend-item">
                <i className="legend-dot" style={{ background: "var(--plot-muted)" }} /> excluded
              </span>
            </>
          ) : (
            <span className="legend-gradient">
              <em>{colorKey}</em>
              <span style={{ background: `linear-gradient(90deg, ${GRADIENTS[colorKey][0]}, ${GRADIENTS[colorKey][1]}, ${GRADIENTS[colorKey][2]})` }} />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

type SortKey = string;

const COLUMNS: { key: string; label: string; width?: string; align?: "right" }[] = [
  { key: "id", label: "ID", width: "78px" },
  { key: "name", label: "Compound" },
  { key: "structure", label: "Structure", width: "74px" },
  { key: "mw", label: "MW", align: "right" },
  { key: "logp", label: "logP", align: "right" },
  { key: "tpsa", label: "TPSA", align: "right" },
  { key: "qed", label: "QED", align: "right" },
  { key: "logS", label: "logS", align: "right" },
  { key: "caco2", label: "Caco-2", align: "right" },
  { key: "herg", label: "hERG", align: "right" },
  { key: "cyp3a4", label: "CYP3A4", align: "right" },
  { key: "ppb", label: "PPB %", align: "right" },
  { key: "ames", label: "Ames", align: "right" },
  { key: "bbb", label: "BBB", align: "right" },
  { key: "clearance", label: "CL", align: "right" },
  { key: "halfLife", label: "t½", align: "right" },
  { key: "ro5", label: "Ro5", align: "right" },
  { key: "alerts", label: "Alerts", align: "right" },
];

function sortValue(record: Compound, key: string): number | string {
  const d = record.descriptors as unknown as Record<string, number>;
  const a = record.admet as unknown as Record<string, number>;
  if (key in d) return d[key];
  if (key in a) return a[key];
  if (key === "ro5") return record.rules.lipinskiViolations;
  if (key === "alerts") return record.rules.alertCount;
  if (key === "id") return record.id;
  if (key === "name") return record.name;
  return 0;
}

export function ResultsTable({
  records,
  selectedIds,
  focusId,
  onToggleSelect,
  onToggleAll,
  onFocus,
}: {
  records: Compound[];
  selectedIds: Set<string>;
  focusId: string | null;
  onToggleSelect: (id: string) => void;
  onToggleAll: () => void;
  onFocus: (id: string) => void;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "qed", dir: "desc" });
  const [page, setPage] = useState(0);
  const pageSize = 50;

  const sorted = useMemo(() => {
    const copy = [...records];
    copy.sort((left, right) => {
      const a = sortValue(left, sort.key);
      const b = sortValue(right, sort.key);
      const comparison = typeof a === "string" ? a.localeCompare(String(b)) : (a as number) - (b as number);
      return sort.dir === "asc" ? comparison : -comparison;
    });
    return copy;
  }, [records, sort]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const current = Math.min(page, pageCount - 1);
  const slice = sorted.slice(current * pageSize, current * pageSize + pageSize);

  const toggleSort = (key: string) => {
    setPage(0);
    setSort((previous) =>
      previous.key === key ? { key, dir: previous.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" || key === "id" ? "asc" : "desc" },
    );
  };

  const allOnPageSelected = slice.length > 0 && slice.every((record) => selectedIds.has(record.id));

  return (
    <div className="table-card">
      <div className="table-head">
        <div>
          <span className="eyebrow">Results</span>
          <p className="table-sub">
            {records.length} compounds · sorted by <span className="mono">{COLUMNS.find((column) => column.key === sort.key)?.label ?? sort.key}</span>{" "}
            {sort.dir === "asc" ? "↑" : "↓"}
          </p>
        </div>
        <div className="table-actions">
          <span className="table-hint">Click a row for the compound dossier</span>
        </div>
      </div>

      <div className="table-scroll">
        <table className="results">
          <thead>
            <tr>
              <th className="col-check">
                <input type="checkbox" checked={allOnPageSelected} onChange={onToggleAll} aria-label="select page" />
              </th>
              {COLUMNS.map((column) => (
                <th
                  key={column.key}
                  style={column.width ? { width: column.width } : undefined}
                  className={`${column.align === "right" ? "right" : ""} ${sort.key === column.key ? "sorted" : ""}`}
                  onClick={() => toggleSort(column.key)}
                >
                  {column.label}
                  {sort.key === column.key ? <span className="sort-caret">{sort.dir === "asc" ? "▲" : "▼"}</span> : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slice.map((record) => {
              const selected = selectedIds.has(record.id);
              const hergTone = record.admet.herg <= 0.3 ? "good" : record.admet.herg <= 0.6 ? "warn" : "bad";
              const amesTone = record.admet.ames <= 0.1 ? "good" : record.admet.ames <= 0.3 ? "warn" : "bad";
              return (
                <tr
                  key={record.id}
                  className={`${selected ? "selected" : ""} ${focusId === record.id ? "focus" : ""}`}
                  onClick={() => onFocus(record.id)}
                >
                  <td className="col-check" onClick={(event) => event.stopPropagation()}>
                    <input type="checkbox" checked={selected} onChange={() => onToggleSelect(record.id)} aria-label={`select ${record.id}`} />
                  </td>
                  <td className="mono cell-id">{record.id}</td>
                  <td className="cell-name">
                    <span className="compound-name">{record.name}</span>
                    <span className="compound-series">{record.series}</span>
                  </td>
                  <td className="cell-structure">
                    <img src={structureUrl(record.id, 120, 76)} alt="" loading="lazy" width={56} height={36} />
                  </td>
                  <td className="right mono">{num(record.descriptors.mw, 1)}</td>
                  <td className="right mono">{num(record.descriptors.logp, 2)}</td>
                  <td className="right mono">{num(record.descriptors.tpsa, 1)}</td>
                  <td className="right mono cell-qed">
                    <span className="qed-bar">
                      <span style={{ width: `${record.descriptors.qed * 100}%` }} />
                    </span>
                    {num(record.descriptors.qed, 2)}
                  </td>
                  <td className="right mono">{num(record.admet.logS, 2)}</td>
                  <td className="right mono">{num(record.admet.caco2, 1)}</td>
                  <td className="right mono">
                    <span className={`dot dot-${hergTone}`} /> {num(record.admet.herg, 2)}
                  </td>
                  <td className="right mono">{num(record.admet.cyp3a4, 2)}</td>
                  <td className="right mono">{num(record.admet.ppb, 1)}</td>
                  <td className="right mono">
                    <span className={`dot dot-${amesTone}`} /> {num(record.admet.ames, 2)}
                  </td>
                  <td className="right mono">{num(record.admet.bbb, 2)}</td>
                  <td className="right mono">{num(record.admet.clearance, 1)}</td>
                  <td className="right mono">{num(record.admet.halfLife, 1)}</td>
                  <td className="right mono">
                    <span className={`badge ${record.rules.lipinskiViolations === 0 ? "badge-good" : "badge-warn"}`}>{record.rules.lipinskiViolations}</span>
                  </td>
                  <td className="right mono">
                    <span className={`badge ${record.rules.alertCount === 0 ? "badge-good" : record.rules.alertCount <= 1 ? "badge-warn" : "badge-bad"}`} title={record.alerts.join(", ") || "no alerts"}>
                      {record.rules.alertCount}
                    </span>
                  </td>
                </tr>
              );
            })}
            {slice.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length + 1} className="table-empty">
                  <Icon name="filter" size={20} />
                  <span>No compounds match the current filters.</span>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="table-foot">
        <span>
          {sorted.length === 0
            ? "0 results"
            : `${current * pageSize + 1}–${Math.min(sorted.length, (current + 1) * pageSize)} of ${sorted.length}`}
        </span>
        <div className="pager">
          <button type="button" onClick={() => setPage(0)} disabled={current === 0}>
            «
          </button>
          <button type="button" onClick={() => setPage(Math.max(0, current - 1))} disabled={current === 0}>
            ‹
          </button>
          <span className="mono">
            {current + 1} / {pageCount}
          </span>
          <button type="button" onClick={() => setPage(Math.min(pageCount - 1, current + 1))} disabled={current >= pageCount - 1}>
            ›
          </button>
          <button type="button" onClick={() => setPage(pageCount - 1)} disabled={current >= pageCount - 1}>
            »
          </button>
        </div>
      </div>
    </div>
  );
}
