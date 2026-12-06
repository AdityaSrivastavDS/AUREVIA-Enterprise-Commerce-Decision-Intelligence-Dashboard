import React from "react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { AlertTriangle, CheckCircle2, Info, Sparkles, XCircle } from "lucide-react";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
  subtitle?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  glow?: boolean;
  titleClassName?: string;
  subtitleClassName?: string;
}

export function GlassCard({
  title,
  subtitle,
  badge,
  actions,
  glow = false,
  titleClassName,
  subtitleClassName,
  className,
  children,
  ...rest
}: GlassCardProps) {
  return (
    <section
      className={cn(
        "aurevia-card rounded-2xl p-5 shadow-luxury [data-theme=pearl]:shadow-luxury-light",
        glow && "ring-1 ring-[var(--accent-rose)]/25",
        className
      )}
      {...rest}
    >
      {(title || subtitle || badge || actions) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {title && (
                <h3 className={cn("text-[15px] font-semibold tracking-tight text-ink-primary", titleClassName)}>
                  {title}
                </h3>
              )}
              {badge}
            </div>
            {subtitle && (
              <p className={cn("mt-0.5 text-xs text-ink-muted", subtitleClassName)}>{subtitle}</p>
            )}
          </div>
          {actions && <div className="flex items-center gap-1.5">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

type BadgeVariant = "gold" | "rose" | "positive" | "negative" | "warning" | "info" | "neutral";

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  gold: "border-[#C9A45C]/35 bg-[#C9A45C]/12 text-[var(--accent-gold)]",
  rose: "border-[#D88FA6]/35 bg-[#D88FA6]/12 text-[var(--accent-rose)]",
  positive: "border-emerald-500/30 bg-emerald-500/12 text-[var(--status-positive)]",
  negative: "border-rose-500/30 bg-rose-500/12 text-[var(--status-negative)]",
  warning: "border-amber-500/30 bg-amber-500/12 text-[var(--status-warning)]",
  info: "border-blue-500/30 bg-blue-500/12 text-[var(--status-info)]",
  neutral: "border-[var(--border-subtle)] bg-white/5 text-ink-secondary",
};

const BADGE_ICONS: Partial<Record<BadgeVariant, React.ReactNode>> = {
  positive: <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />,
  negative: <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />,
  warning: <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />,
  info: <Info className="h-3 w-3 shrink-0" aria-hidden="true" />,
  gold: <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />,
};

export function StatusBadge({
  variant = "neutral",
  withIcon = true,
  className,
  children,
}: {
  variant?: BadgeVariant;
  withIcon?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide",
        BADGE_CLASSES[variant],
        className
      )}
    >
      {withIcon && BADGE_ICONS[variant]}
      {children}
    </span>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 border-b border-[var(--border-subtle)] pb-5 md:flex-row md:items-end md:justify-between">
      <div>
        <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--accent-gold)]">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent-rose)]" />
          {eyebrow}
        </div>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink-primary sm:text-4xl">
          {title}
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-muted">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function MethodNote({
  title = "Analytical Disclosure",
  children,
  className,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-xl border border-[var(--accent-gold)]/25 bg-[var(--accent-gold)]/[0.06] px-3.5 py-2.5 text-xs text-ink-secondary",
        className
      )}
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-gold)]" aria-hidden="true" />
      <div>
        <span className="font-semibold text-[var(--accent-gold)]">{title}: </span>
        {children}
      </div>
    </div>
  );
}

export function SkeletonCard({ height = "h-64" }: { height?: string }) {
  return (
    <div className={cn("aurevia-card animate-pulse rounded-2xl p-5", height)}>
      <div className="mb-4 h-4 w-1/3 rounded bg-white/10" />
      <div className="h-[calc(100%-2rem)] w-full rounded-xl bg-white/5" />
    </div>
  );
}

export function DataErrorPanel({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="aurevia-card flex flex-col items-center justify-center rounded-2xl border-rose-500/35 p-8 text-center"
    >
      <AlertTriangle className="mb-3 h-8 w-8 text-[var(--status-negative)]" />
      <h3 className="text-base font-semibold text-ink-primary">Analytical Asset Unavailable</h3>
      <p className="mt-1 max-w-md text-xs text-ink-muted">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 rounded-lg border border-[var(--accent-rose)]/40 bg-[var(--accent-rose)]/15 px-4 py-1.5 text-xs font-medium text-ink-primary hover:bg-[var(--accent-rose)]/25"
        >
          Retry Loading
        </button>
      )}
    </div>
  );
}

export function EmptyFilterState({ onReset }: { onReset: () => void }) {
  return (
    <div className="aurevia-card flex flex-col items-center justify-center rounded-2xl p-10 text-center">
      <Info className="mb-3 h-8 w-8 text-[var(--accent-gold)]" />
      <h3 className="text-base font-semibold text-ink-primary">No Orders Match Active Filters</h3>
      <p className="mt-1 max-w-md text-xs text-ink-muted">
        Adjust the historical date range, state, category, payment method, or review score filters to view analytical results.
      </p>
      <button
        type="button"
        onClick={onReset}
        className="mt-4 rounded-lg border border-[var(--accent-gold)]/40 bg-[var(--accent-gold)]/15 px-4 py-1.5 text-xs font-medium text-ink-primary hover:bg-[var(--accent-gold)]/25"
      >
        Reset Global Filters
      </button>
    </div>
  );
}
