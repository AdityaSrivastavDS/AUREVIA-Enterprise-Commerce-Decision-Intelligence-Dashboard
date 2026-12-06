import React, { useEffect, useId, useState } from "react";
import { ArrowDownRight, ArrowUpRight, HelpCircle, Maximize2, Minus } from "lucide-react";
import { cn } from "@/components/ui/Primitives";
import { useDashboardStore } from "@/store/useDashboardStore";

export interface KpiCardProps {
  title: string;
  rawValue: number | null;
  formattedValue: string;
  delta?: number | null;
  deltaLabel?: string;
  deltaSuffix?: string;
  invertDeltaColor?: boolean; // e.g., cancellation rate going up is negative
  sparkline?: number[];
  definition: string;
  accent?: "gold" | "rose" | "neutral";
  onDrilldown?: () => void;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  title,
  rawValue,
  formattedValue,
  delta,
  deltaLabel = "vs prior mo",
  deltaSuffix = "%",
  invertDeltaColor = false,
  sparkline = [],
  definition,
  accent = "gold",
  onDrilldown,
}) => {
  const reducedMotion = useDashboardStore((s) => s.reducedMotion);
  const [showTooltip, setShowTooltip] = useState(false);
  const [displayScale, setDisplayScale] = useState(reducedMotion ? 1 : 0);
  const tipId = useId();

  useEffect(() => {
    if (reducedMotion || rawValue === null) {
      setDisplayScale(1);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = 520;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplayScale(eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [rawValue, formattedValue, reducedMotion]);

  // Build clean SVG sparkline path
  const sparkPath = React.useMemo(() => {
    if (sparkline.length < 2) return null;
    const w = 88;
    const h = 28;
    const min = Math.min(...sparkline);
    const max = Math.max(...sparkline);
    const span = max - min || 1;
    const pts = sparkline.map((v, i) => {
      const x = (i / (sparkline.length - 1)) * w;
      const y = h - 3 - ((v - min) / span) * (h - 6);
      return [x, y] as const;
    });
    const d = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    return { d, last: pts[pts.length - 1] };
  }, [sparkline]);

  const hasDelta = delta !== null && delta !== undefined && !Number.isNaN(delta);
  const isPositive = hasDelta && delta > 0;
  const isNegative = hasDelta && delta < 0;
  const goodMove = invertDeltaColor ? isNegative : isPositive;
  const badMove = invertDeltaColor ? isPositive : isNegative;

  const strokeColor = accent === "rose" ? "#D88FA6" : "#C9A45C";

  return (
    <div
      className={cn(
        "aurevia-card group relative flex flex-col justify-between rounded-2xl p-4 transition-all",
        onDrilldown && "cursor-pointer hover:-translate-y-0.5 hover:shadow-rose-glow"
      )}
      onClick={onDrilldown}
      role={onDrilldown ? "button" : undefined}
      tabIndex={onDrilldown ? 0 : undefined}
      onKeyDown={(e) => {
        if (onDrilldown && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onDrilldown();
        }
      }}
      aria-label={`${title}: ${formattedValue}. ${onDrilldown ? "Click for breakdown." : ""}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
            {title}
          </span>
          <div className="relative">
            <button
              type="button"
              aria-label={`Metric definition for ${title}`}
              aria-describedby={showTooltip ? tipId : undefined}
              onClick={(e) => {
                e.stopPropagation();
                setShowTooltip((v) => !v);
              }}
              onMouseEnter={() => setShowTooltip(true)}
              onMouseLeave={() => setShowTooltip(false)}
              className="rounded-full p-0.5 text-ink-muted hover:text-[var(--accent-rose)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-rose)]"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
            {showTooltip && (
              <div
                id={tipId}
                role="tooltip"
                className="aurevia-glass absolute left-0 top-6 z-40 w-64 rounded-xl p-2.5 text-[11px] leading-relaxed text-ink-secondary shadow-xl"
              >
                {definition}
              </div>
            )}
          </div>
        </div>

        {onDrilldown && (
          <Maximize2
            className="h-3.5 w-3.5 text-ink-muted opacity-0 transition-opacity group-hover:opacity-100"
            aria-hidden="true"
          />
        )}
      </div>

      <div className="my-2.5 flex items-end justify-between gap-2">
        <div
          className="tabular-nums text-2xl font-bold tracking-tight text-ink-primary"
          style={{ opacity: 0.4 + 0.6 * displayScale }}
        >
          {formattedValue}
        </div>
        {sparkPath && (
          <svg width="88" height="28" className="shrink-0 overflow-visible" aria-hidden="true">
            <path d={sparkPath.d} fill="none" stroke={strokeColor} strokeWidth="1.75" strokeLinecap="round" />
            <circle cx={sparkPath.last[0]} cy={sparkPath.last[1]} r="2.4" fill={strokeColor} />
          </svg>
        )}
      </div>

      <div className="flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-1 font-medium">
          {!hasDelta ? (
            <span className="inline-flex items-center gap-1 text-ink-muted">
              <Minus className="h-3 w-3" aria-hidden="true" />
              N/A {deltaLabel}
            </span>
          ) : (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 tabular-nums",
                goodMove && "text-[var(--status-positive)]",
                badMove && "text-[var(--status-negative)]",
                !goodMove && !badMove && "text-ink-muted"
              )}
            >
              {isPositive ? (
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              ) : isNegative ? (
                <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Minus className="h-3 w-3" aria-hidden="true" />
              )}
              {delta > 0 ? "+" : ""}
              {delta.toFixed(2)}
              {deltaSuffix}
              <span className="ml-1 font-normal text-ink-muted">{deltaLabel}</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
