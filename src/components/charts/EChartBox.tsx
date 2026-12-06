import React, { useEffect, useRef, useState } from "react";
import * as echarts from "echarts";
import type { EChartsOption } from "echarts";
import { Download, Expand, X } from "lucide-react";
import { useDashboardStore } from "@/store/useDashboardStore";
import { cn } from "@/components/ui/Primitives";

export interface EChartBoxProps {
  option: EChartsOption;
  height?: number | string;
  className?: string;
  title?: string;
  ariaLabel: string;
  onChartClick?: (params: unknown) => void;
  allowExport?: boolean;
  allowFullscreen?: boolean;
}

export const EChartBox: React.FC<EChartBoxProps> = ({
  option,
  height = 320,
  className,
  title,
  ariaLabel,
  onChartClick,
  allowExport = true,
  allowFullscreen = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fullContainerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const fullChartRef = useRef<echarts.ECharts | null>(null);
  const [expanded, setExpanded] = useState(false);

  const theme = useDashboardStore((s) => s.theme);
  const reducedMotion = useDashboardStore((s) => s.reducedMotion);

  const buildThemedOption = React.useCallback(
    (raw: EChartsOption): EChartsOption => {
      const isDark = theme === "obsidian";
      const axisColor = isDark ? "#A1A1AA" : "#5C5763";
      const splitLineColor = isDark ? "rgba(248,245,240,0.08)" : "rgba(16,13,18,0.08)";
      const textColor = isDark ? "#F8F5F0" : "#100D12";
      return {
        backgroundColor: "transparent",
        animation: !reducedMotion,
        animationDuration: reducedMotion ? 0 : 450,
        textStyle: {
          fontFamily: '"Plus Jakarta Sans", "Inter", system-ui, sans-serif',
          color: textColor,
        },
        color: ["#C9A45C", "#D88FA6", "#60A5FA", "#4ADE80", "#E8D2A0", "#ECADC0", "#A78BFA"],
        tooltip: {
          backgroundColor: isDark ? "rgba(16,13,18,0.94)" : "rgba(255,255,255,0.96)",
          borderColor: isDark ? "rgba(201,164,92,0.35)" : "rgba(154,116,43,0.3)",
          borderWidth: 1,
          textStyle: { color: textColor, fontSize: 12 },
          ...(typeof raw.tooltip === "object" && !Array.isArray(raw.tooltip) ? raw.tooltip : {}),
        },
        ...raw,
        // Inject consistent axis line styling if cartesian
        ...(raw.xAxis && !Array.isArray(raw.xAxis)
          ? {
              xAxis: {
                axisLabel: { color: axisColor, fontSize: 11 },
                axisLine: { lineStyle: { color: splitLineColor } },
                splitLine: { lineStyle: { color: splitLineColor } },
                ...raw.xAxis,
              },
            }
          : {}),
        ...(raw.yAxis && !Array.isArray(raw.yAxis)
          ? {
              yAxis: {
                axisLabel: { color: axisColor, fontSize: 11 },
                splitLine: { lineStyle: { color: splitLineColor } },
                ...raw.yAxis,
              },
            }
          : {}),
      };
    },
    [theme, reducedMotion]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const instance = echarts.init(el);
    chartRef.current = instance;

    const ro = new ResizeObserver(() => {
      instance.resize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      instance.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const instance = chartRef.current;
    if (!instance) return;
    instance.setOption(buildThemedOption(option), { notMerge: true });
    instance.off("click");
    if (onChartClick) {
      instance.on("click", onChartClick);
    }
  }, [option, buildThemedOption, onChartClick]);

  useEffect(() => {
    if (!expanded || !fullContainerRef.current) return;
    const inst = echarts.init(fullContainerRef.current);
    fullChartRef.current = inst;
    inst.setOption(buildThemedOption(option), { notMerge: true });
    if (onChartClick) inst.on("click", onChartClick);
    const ro = new ResizeObserver(() => inst.resize());
    ro.observe(fullContainerRef.current);
    return () => {
      ro.disconnect();
      inst.dispose();
      fullChartRef.current = null;
    };
  }, [expanded, option, buildThemedOption, onChartClick]);

  const handleExportPng = () => {
    const inst = chartRef.current;
    if (!inst) return;
    const bg = theme === "obsidian" ? "#100D12" : "#F8F5F0";
    const dataUrl = inst.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: bg });
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `${(title || "aurevia-chart").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
    a.click();
  };

  return (
    <div className={cn("relative w-full", className)}>
      {(allowExport || allowFullscreen) && (
        <div className="no-print absolute right-1 top-1 z-10 flex items-center gap-1 opacity-70 transition-opacity hover:opacity-100">
          {allowExport && (
            <button
              type="button"
              onClick={handleExportPng}
              title="Export chart as PNG"
              aria-label={`Export ${title || "chart"} as PNG`}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 text-ink-muted hover:text-[var(--accent-gold)]"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          )}
          {allowFullscreen && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              title="Expand chart fullscreen"
              aria-label={`Expand ${title || "chart"} fullscreen`}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 text-ink-muted hover:text-[var(--accent-rose)]"
            >
              <Expand className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      <div
        ref={containerRef}
        role="img"
        aria-label={ariaLabel}
        style={{ height: typeof height === "number" ? `${height}px` : height, width: "100%" }}
      />

      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title || ariaLabel}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
        >
          <div className="aurevia-glass flex h-[84vh] w-full max-w-6xl flex-col rounded-2xl p-6 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h3 className="font-display text-2xl font-semibold text-ink-primary">{title || "Chart View"}</h3>
                <p className="text-xs text-ink-muted">{ariaLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-label="Close fullscreen chart"
                className="rounded-lg border border-[var(--border-subtle)] p-2 text-ink-muted hover:text-ink-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div ref={fullContainerRef} className="min-h-0 flex-1 w-full" />
          </div>
        </div>
      )}
    </div>
  );
};
