import React, { useCallback, useEffect, useRef, useState } from "react";

export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    search: <><circle cx="7.5" cy="7.5" r="5" /><path d="M11.2 11.2 16 16" /></>,
    close: <path d="M4 4l12 12M16 4 4 16" />,
    sun: <><circle cx="10" cy="10" r="3.4" /><path d="M10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2M4 4l1.4 1.4M14.6 14.6 16 16M16 4l-1.4 1.4M5.4 14.6 4 16" /></>,
    moon: <path d="M16 12.2A6.6 6.6 0 0 1 7.8 4a6.6 6.6 0 1 0 8.2 8.2Z" />,
    download: <><path d="M10 3v9" /><path d="m6.5 9 3.5 3.5L13.5 9" /><path d="M3.5 15.5h13" /></>,
    save: <><path d="M4 3h9l3 3v11H4z" /><path d="M7 3v4h6V3M7 17v-5h6v5" /></>,
    check: <path d="m3.5 10.5 4 4 9-9" />,
    alert: <><path d="M10 3 18 17H2z" /><path d="M10 8v4.5M10 15v.6" /></>,
    trash: <><path d="M3.5 5.5h13M8 5.5V3.5h4v2M5.5 5.5 6.5 17h7l1-11.5" /></>,
    play: <path d="M6 3.5 16 10 6 16.5z" />,
    compare: <><path d="M6 3v14M14 3v14" /><path d="m3 6.5 3-3 3 3M11 13.5l3 3 3-3" /></>,
    copy: <><rect x="6.5" y="6.5" width="10" height="10" rx="1" /><path d="M13 6.5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2.5" /></>,
    flask: <><path d="M8 2.5h4M8.6 2.5v5L4 15a1.6 1.6 0 0 0 1.4 2.4h9.2A1.6 1.6 0 0 0 16 15L11.4 7.5v-5" /><path d="M6.4 12h7.2" /></>,
    history: <><path d="M3.5 10a6.5 6.5 0 1 0 2-4.7" /><path d="M3 3v3.5h3.5" /><path d="M10 6v4.3l3 1.8" /></>,
    book: <><path d="M4 3.5h6a2 2 0 0 1 2 2V17a2 2 0 0 0-2-2H4z" /><path d="M16 3.5h-4a2 2 0 0 0-2 2V17a2 2 0 0 1 2-2h4z" /></>,
    chevron: <path d="m5 8 5 5 5-5" />,
    plus: <path d="M10 4v12M4 10h12" />,
    reset: <><path d="M4 10a6 6 0 1 1 1.8 4.3" /><path d="M3 14v-3.5h3.5" /></>,
    external: <><path d="M8 4H4v12h12v-4" /><path d="M11 3h6v6M17 3 9 11" /></>,
    filter: <path d="M3 4h14l-5.5 6.5V16l-3 1.5v-7z" />,
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name] ?? null}
    </svg>
  );
}

export function Button({
  children,
  variant = "default",
  size = "md",
  icon,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "primary" | "ghost" | "danger";
  size?: "sm" | "md";
  icon?: string;
}) {
  return (
    <button className={`btn btn-${variant} btn-${size}`} {...rest}>
      {icon ? <Icon name={icon} size={size === "sm" ? 14 : 16} /> : null}
      {children}
    </button>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`switch ${checked ? "on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" />
      <span className="switch-label">{label}</span>
    </button>
  );
}

export function Chip({ children, tone = "neutral", onClick, title }: { children: React.ReactNode; tone?: string; onClick?: () => void; title?: string }) {
  const Component = onClick ? "button" : "span";
  return (
    <Component className={`chip chip-${tone}`} onClick={onClick} title={title} type={onClick ? "button" : undefined}>
      {children}
    </Component>
  );
}

export function Section({
  title,
  meta,
  children,
  defaultOpen = true,
  action,
}: {
  title: string;
  meta?: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
  action?: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`rail-section ${open ? "open" : ""}`}>
      <header className="rail-section-head">
        <button type="button" className="rail-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className={`caret ${open ? "open" : ""}`}>
            <Icon name="chevron" size={12} />
          </span>
          <span className="rail-section-title">{title}</span>
          {meta ? <span className="rail-section-meta">{meta}</span> : null}
        </button>
        {action}
      </header>
      {open ? <div className="rail-section-body">{children}</div> : null}
    </section>
  );
}

export function DualRange({
  domain,
  step,
  digits,
  value,
  onChange,
  histogram,
  unit,
}: {
  domain: [number, number];
  step: number;
  digits: number;
  value: [number, number];
  onChange: (lo: number, hi: number) => void;
  histogram: number[];
  unit?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<"lo" | "hi" | null>(null);
  const [lo, hi] = value;
  const span = domain[1] - domain[0] || 1;
  const toPercent = (v: number) => Math.min(100, Math.max(0, ((v - domain[0]) / span) * 100));
  const peak = Math.max(1, ...histogram);

  const valueAt = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect) return domain[0];
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const raw = domain[0] + ratio * span;
      const snapped = Math.round(raw / step) * step;
      return Math.min(domain[1], Math.max(domain[0], Number(snapped.toFixed(6))));
    },
    [domain, span, step],
  );

  useEffect(() => {
    if (!dragging) return;
    const move = (event: PointerEvent) => {
      const next = valueAt(event.clientX);
      if (dragging === "lo") onChange(Math.min(next, hi), hi);
      else onChange(lo, Math.max(next, lo));
    };
    const up = () => setDragging(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [dragging, hi, lo, onChange, valueAt]);

  const startDrag = (which: "lo" | "hi") => (event: React.PointerEvent) => {
    event.preventDefault();
    setDragging(which);
  };

  const commitInput = (which: "lo" | "hi", raw: string) => {
    if (raw.trim() === "") {
      onChange(which === "lo" ? domain[0] : lo, which === "hi" ? domain[1] : hi);
      return;
    }
    const parsed = Number(raw);
    if (Number.isNaN(parsed)) return;
    const clamped = Math.min(domain[1], Math.max(domain[0], parsed));
    if (which === "lo") onChange(Math.min(clamped, hi), hi);
    else onChange(lo, Math.max(clamped, lo));
  };

  return (
    <div className="range">
      <div className="range-track" ref={trackRef} onPointerDown={(event) => {
        const next = valueAt(event.clientX);
        if (Math.abs(next - lo) <= Math.abs(next - hi)) onChange(Math.min(next, hi), hi);
        else onChange(lo, Math.max(next, lo));
      }}>
        <div className="range-hist" aria-hidden="true">
          {histogram.map((count, index) => (
            <span
              key={index}
              style={{ height: `${Math.max(3, (count / peak) * 100)}%` }}
              className={index / histogram.length >= (lo - domain[0]) / span && index / histogram.length <= (hi - domain[0]) / span ? "in" : ""}
            />
          ))}
        </div>
        <div className="range-window" style={{ left: `${toPercent(lo)}%`, width: `${Math.max(0, toPercent(hi) - toPercent(lo))}%` }} />
        <button
          type="button"
          className={`range-handle ${dragging === "lo" ? "active" : ""}`}
          style={{ left: `${toPercent(lo)}%` }}
          onPointerDown={startDrag("lo")}
          aria-label="lower bound"
        />
        <button
          type="button"
          className={`range-handle ${dragging === "hi" ? "active" : ""}`}
          style={{ left: `${toPercent(hi)}%` }}
          onPointerDown={startDrag("hi")}
          aria-label="upper bound"
        />
      </div>
      <div className="range-inputs">
        <input
          type="number"
          value={Number(lo.toFixed(digits))}
          step={step}
          onChange={(event) => commitInput("lo", event.target.value)}
          aria-label="minimum"
        />
        <span className="range-dash">–</span>
        <input
          type="number"
          value={Number(hi.toFixed(digits))}
          step={step}
          onChange={(event) => commitInput("hi", event.target.value)}
          aria-label="maximum"
        />
        {unit ? <span className="range-unit">{unit}</span> : null}
      </div>
    </div>
  );
}

export function Dialog({
  title,
  subtitle,
  children,
  footer,
  onClose,
  wide,
}: {
  title: string;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);

  return (
    <div className="overlay" role="dialog" aria-modal="true" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className={`dialog ${wide ? "dialog-wide" : ""}`}>
        <header className="dialog-head">
          <div>
            <h2>{title}</h2>
            {subtitle ? <p className="dialog-sub">{subtitle}</p> : null}
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="close">
            <Icon name="close" size={16} />
          </Button>
        </header>
        <div className="dialog-body">{children}</div>
        {footer ? <footer className="dialog-foot">{footer}</footer> : null}
      </div>
    </div>
  );
}

export interface ToastMessage {
  id: number;
  kind: "success" | "error" | "info";
  message: string;
}

export function Toasts({ toasts, dismiss }: { toasts: ToastMessage[]; dismiss: (id: number) => void }) {
  return (
    <div className="toasts">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.kind}`}>
          <span className="toast-icon">
            <Icon name={toast.kind === "error" ? "alert" : toast.kind === "success" ? "check" : "flask"} size={15} />
          </span>
          <span className="toast-text">{toast.message}</span>
          <button type="button" className="toast-close" onClick={() => dismiss(toast.id)} aria-label="dismiss">
            <Icon name="close" size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      icon={copied ? "check" : "copy"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? "Copied" : label}
    </Button>
  );
}
