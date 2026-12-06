import React, { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useDashboardStore } from "@/store/useDashboardStore";

export const BrandIntro: React.FC = () => {
  const reducedMotion = useDashboardStore((s) => s.reducedMotion);
  const [visible, setVisible] = useState(() => {
    if (typeof window === "undefined") return false;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return false;
    return !window.sessionStorage.getItem("aurevia_intro_seen");
  });
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!visible || reducedMotion) {
      setVisible(false);
      return;
    }
    window.sessionStorage.setItem("aurevia_intro_seen", "1");
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        onComplete: () => setVisible(false),
      });
      tl.fromTo(".intro-mark", { scale: 0.78, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.42, ease: "power3.out" })
        .fromTo(".intro-title", { y: 14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.38, ease: "power2.out" }, "-=0.18")
        .fromTo(".intro-sub", { opacity: 0 }, { opacity: 1, duration: 0.3 }, "-=0.15")
        .to(containerRef.current, { opacity: 0, duration: 0.32, delay: 0.35, ease: "power2.inOut" });
    }, containerRef);

    return () => ctx.revert();
  }, [visible, reducedMotion]);

  if (!visible) return null;

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#09090B]/95 backdrop-blur-xl"
    >
      <img src="/branding/aurevia-mark.svg" alt="" className="intro-mark mb-4 h-16 w-16 shadow-2xl" />
      <h1 className="intro-title font-display text-4xl font-semibold tracking-[0.26em] text-[#F8F5F0]">
        AUREVIA
      </h1>
      <p className="intro-sub mt-2 text-xs uppercase tracking-[0.28em] text-[#C9A45C]">
        Enterprise Commerce & Decision Intelligence
      </p>
      <button
        type="button"
        onClick={() => setVisible(false)}
        className="mt-8 rounded-full border border-white/15 px-4 py-1 text-[11px] text-[#A1A1AA] hover:border-[#D88FA6]/50 hover:text-[#F8F5F0]"
      >
        Skip Intro
      </button>
    </div>
  );
};
