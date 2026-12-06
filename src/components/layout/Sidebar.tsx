import React from "react";
import { NavLink } from "react-router-dom";
import { motion } from "framer-motion";
import {
  Activity,
  Award,
  BookOpen,
  BrainCircuit,
  ChevronLeft,
  ChevronRight,
  Compass,
  CreditCard,
  Database,
  Globe2,
  HeartHandshake,
  LayoutDashboard,
  Package,
  ShieldCheck,
  TrendingUp,
  Truck,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/components/ui/Primitives";
import { useDashboardStore } from "@/store/useDashboardStore";

export interface NavItem {
  path: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  group: "Core" | "Operations" | "Intelligence" | "Platform";
}

export const NAV_ITEMS: NavItem[] = [
  { path: "/", label: "Executive Command Center", shortLabel: "Executive", icon: LayoutDashboard, group: "Core" },
  { path: "/revenue", label: "Revenue Intelligence", shortLabel: "Revenue", icon: TrendingUp, group: "Core" },
  { path: "/customers", label: "Customer Intelligence", shortLabel: "Customers", icon: Users, group: "Core" },
  { path: "/products", label: "Product & Category Intelligence", shortLabel: "Products", icon: Package, group: "Core" },
  { path: "/sellers", label: "Seller Performance", shortLabel: "Sellers", icon: Award, group: "Operations" },
  { path: "/logistics", label: "Logistics & Fulfillment", shortLabel: "Logistics", icon: Truck, group: "Operations" },
  { path: "/payments", label: "Payment Intelligence", shortLabel: "Payments", icon: CreditCard, group: "Operations" },
  { path: "/experience", label: "Customer Experience", shortLabel: "Experience", icon: HeartHandshake, group: "Operations" },
  { path: "/geography", label: "Geographic Intelligence", shortLabel: "Geography 3D", icon: Globe2, group: "Intelligence" },
  { path: "/governance", label: "Data Quality & Governance", shortLabel: "Governance", icon: ShieldCheck, group: "Intelligence" },
  { path: "/predictive", label: "Predictive Intelligence", shortLabel: "Predictive ML", icon: Activity, group: "Intelligence" },
  { path: "/decision", label: "Decision Intelligence", shortLabel: "Decision AI", icon: BrainCircuit, group: "Intelligence" },
  { path: "/explorer", label: "Data Explorer", shortLabel: "Data Explorer", icon: Database, group: "Platform" },
  { path: "/methodology", label: "Methodology & About", shortLabel: "Methodology", icon: BookOpen, group: "Platform" },
];

export const Sidebar: React.FC<{ mobileOpen: boolean; onCloseMobile: () => void }> = ({
  mobileOpen,
  onCloseMobile,
}) => {
  const collapsed = useDashboardStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useDashboardStore((s) => s.toggleSidebar);

  const groups: Array<NavItem["group"]> = ["Core", "Operations", "Intelligence", "Platform"];

  const navContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-[var(--border-subtle)] px-3.5">
        <NavLink to="/" onClick={onCloseMobile} className="flex items-center gap-2.5 overflow-hidden">
          <img src="/branding/aurevia-mark.svg" alt="AUREVIA mark" className="h-8 w-8 shrink-0 rounded-lg" />
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <div className="font-display text-lg font-semibold tracking-[0.16em] text-ink-primary">
                AUREVIA
              </div>
              <div className="truncate text-[9px] font-medium uppercase tracking-[0.18em] text-[var(--accent-gold)]">
                Decision Suite
              </div>
            </div>
          )}
        </NavLink>
        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="rounded-lg p-1.5 text-ink-muted hover:text-ink-primary"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden rounded-lg border border-[var(--border-subtle)] p-1 text-ink-muted hover:border-[var(--accent-rose)]/40 hover:text-ink-primary lg:inline-flex"
          >
            {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>

      <nav aria-label="Primary Workspace Navigation" className="flex-1 space-y-4 overflow-y-auto px-2.5 py-4">
        {groups.map((grp) => (
          <div key={grp}>
            {(!collapsed || isMobile) && (
              <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-muted">
                {grp}
              </div>
            )}
            <ul className="space-y-0.5">
              {NAV_ITEMS.filter((i) => i.group === grp).map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.path}>
                    <NavLink
                      to={item.path}
                      end={item.path === "/"}
                      onClick={onCloseMobile}
                      title={collapsed && !isMobile ? item.label : undefined}
                      className={({ isActive }) =>
                        cn(
                          "group relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium transition-colors",
                          isActive
                            ? "text-ink-primary"
                            : "text-ink-muted hover:bg-white/[0.04] hover:text-ink-primary"
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive && (
                            <motion.span
                              layoutId={isMobile ? "nav-active-mob" : "nav-active-desk"}
                              className="absolute inset-0 rounded-xl border border-[var(--accent-rose)]/35 bg-gradient-to-r from-[var(--accent-rose)]/15 to-[var(--accent-gold)]/10"
                              transition={{ type: "spring", stiffness: 360, damping: 32 }}
                            />
                          )}
                          <Icon
                            className={cn(
                              "relative z-10 h-4 w-4 shrink-0 transition-colors",
                              isActive
                                ? "text-[var(--accent-rose)]"
                                : "text-ink-muted group-hover:text-[var(--accent-gold)]"
                            )}
                          />
                          {(!collapsed || isMobile) && (
                            <span className="relative z-10 truncate">{item.shortLabel}</span>
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {(!collapsed || isMobile) && (
        <div className="border-t border-[var(--border-subtle)] p-3">
          <div className="rounded-xl border border-[var(--accent-gold)]/20 bg-[var(--accent-gold)]/[0.06] p-2.5 text-[11px]">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--accent-gold)]">
              <Compass className="h-3.5 w-3.5" />
              Olist Historical Archive
            </div>
            <p className="mt-1 text-[10px] leading-relaxed text-ink-muted">
              Sep 2016 – Oct 2018 · 99,441 orders · 112,650 items · BRL (R$)
            </p>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside
        className={cn(
          "aurevia-glass hidden shrink-0 flex-col border-r border-[var(--border-subtle)] transition-[width] duration-200 lg:flex",
          collapsed ? "w-[68px]" : "w-[244px]"
        )}
      >
        {navContent(false)}
      </aside>

      {/* Mobile slide-over */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/65 backdrop-blur-sm" onClick={onCloseMobile} />
          <aside className="aurevia-glass relative z-10 flex w-72 flex-col border-r border-[var(--border-subtle)]">
            {navContent(true)}
          </aside>
        </div>
      )}
    </>
  );
};
