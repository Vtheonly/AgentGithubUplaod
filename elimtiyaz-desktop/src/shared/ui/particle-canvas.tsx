/**
 * ParticleCanvas — React wrapper around the new `ParticleEngine`.
 *
 * Mounts a `<canvas>`, runs a `requestAnimationFrame` loop, drives the
 * engine, and forwards pointer events for mouse-reactive physics. This
 * is the reusable surface for embedding particle animations anywhere in
 * the app. Login and splash share one particle-rendered mark.
 *
 * The component degrades gracefully: if the host environment cannot
 * provide a 2D canvas context (jsdom during tests), it renders an empty
 * canvas and skips the engine setup — no errors thrown.
 */
import { useEffect, useRef, useState } from "react";
import { ParticleEngine, DEFAULT_PALETTE } from "../particle-engine";
import type { ImageSource, LogoMode, Palette, PhysicsConfig } from "../particle-engine";
import { cn } from "../ui/cn";

/**
 * Files in `public/` are copied as-is to the build output (`dist/`), so a
 * relative `./` URL resolves in the Vite dev server AND in the packaged
 * Electron app (`file://…/dist/index.html`).
 */
export const SCHOOL_LOGO_SRC = "./school-mark.svg";
export function AnimatedSchoolMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand-particle-field">
      <img src={SCHOOL_LOGO_SRC} alt="" aria-hidden className="brand-particle-fallback" />
      <ParticleCanvas density={compact ? 7 : 3} fillRatio={compact ? 0.94 : 0.82} compact={compact} />
    </div>
  );
}

export interface ParticleCanvasProps {
  /**
   * Defaults to the school emblem. Pass an empty string to use source.
   */
  imageSrc?: string;
  /** Explicit image source when `imageSrc` is empty. Lettermark fallback sources are ignored. */
  source?: ImageSource;
  /** Initial animation mode (default `logo`). */
  mode?: LogoMode;
  /** Palette override (defaults to the brand palette). */
  palette?: Palette;
  /** Physics overrides. */
  physics?: PhysicsConfig;
  /** Sample density (lower = more particles, default 3). */
  density?: number;
  /** Canvas fill ratio (0–1, default 0.7). */
  fillRatio?: number;
  /** Luminance threshold (0-255, default 128). Pixels darker than this become particles. */
  luminanceThreshold?: number;
  /** Smaller, lower-cost rendering for navigation icons. */
  compact?: boolean;
  /** Enable mouse-reactive repulsion (default true). */
  interactive?: boolean;
  /** Optional className for the canvas element. */
  className?: string;
  /** Called once when particles are seeded and the first frame is rendered. */
  onReady?: () => void;
}

export function ParticleCanvas({
  imageSrc = SCHOOL_LOGO_SRC,
  source,
  mode = "logo",
  palette = DEFAULT_PALETTE,
  physics,
  density = 3,
  fillRatio = 0.7,
  luminanceThreshold = 128,
  interactive = true,
  compact = false,
  className,
  onReady,
}: ParticleCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  const [reduced, setReduced] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(!!media?.matches);
    media?.addEventListener?.("change", update);
    return () => media?.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    setReady(false);
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    if (reduced) return;

    // A square viewBox keeps the particle overlay registered with the SVG on resize.
    const school = imageSrc === SCHOOL_LOGO_SRC;
    const rect = container.getBoundingClientRect();
    const width = school ? 400 : Math.max(rect.width, 240);
    const height = school ? 400 : Math.max(rect.height, 240);

    const ctx = canvas.getContext("2d", { willReadFrequently: false });
    if (!ctx) return;

    const dpr = school ? (compact ? 0.25 : 1.5) : Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const engine = new ParticleEngine();
    let rafId = 0;
    let wake: ReturnType<typeof setTimeout> | undefined;
    const cancelFrame = () => {
      cancelAnimationFrame(rafId);
      clearTimeout(wake);
    };
    let disposed = false;
    let readyFired = false;

    // Use the canonical pictogram (or an explicit image), never an initials fallback.
    const trimmedSrc = imageSrc?.trim() ?? "";
    const primarySource: ImageSource =
      trimmedSrc.length > 0 ? { url: trimmedSrc } : (source ?? { url: SCHOOL_LOGO_SRC });
    if (primarySource.fallback) return; // The lettermark is retired from app surfaces.

    let observer: IntersectionObserver | undefined;
    let intersecting = typeof IntersectionObserver === "undefined";
    let focused = true; // Pause on blur even when the shell mounts before initial focus.
    let visible = intersecting && focused && !document.hidden;
    let started = false;
    let resume: (() => void) | undefined;
    const startLoop = () => {
      if (disposed) return;
      let lastFrame = -Infinity;
      // The two tiny navigation marks stay animated, even on software rendering.
      const interval = 1000 / (compact ? 10 : 20);
      const colors: string[] = [];
      const rgb: number[] = [];
      const loop = (time: number) => {
        if (disposed || (!visible && readyFired)) return;
        if (visible) {
          // Don't wake on every display refresh just to discard most frames.
          if (school) {
            wake = setTimeout(() => {
              if (!disposed && visible) rafId = requestAnimationFrame(loop);
            }, Math.max(0, interval - 8));
          } else rafId = requestAnimationFrame(loop);
        }
        if (school && time - lastFrame < interval - 9) return;
        lastFrame = time;
        const frame = engine.step(school && mode === "logo" ? time : undefined);
        if (frame) {
          // Fade old pixels to transparency, so the active theme shows through.
          ctx.globalCompositeOperation = "destination-out";
          ctx.fillStyle = school ? "rgba(0, 0, 0, 0.92)" : "rgba(0, 0, 0, 0.22)";
          ctx.fillRect(0, 0, width, height);
          ctx.globalCompositeOperation = "source-over";
          for (const p of frame.particles) {
            const [r, g, b] = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            const key = (r << 16) | (g << 8) | b;
            if (rgb[p.id] !== key) {
              rgb[p.id] = key;
              colors[p.id] = `rgba(${r}, ${g}, ${b}, 0.92)`;
            }
            ctx.fillStyle = colors[p.id];
            ctx.fill();
          }
          if (!readyFired) {
            readyFired = true;
            setReady(true);
            onReady?.();
          }
        }
      };
      resume = () => { cancelFrame(); rafId = requestAnimationFrame(loop); };
      resume();
    };

    const initializeCanvas = async () => {
      try {
        await engine.initialize({
          pipeline: {
            source: primarySource.url === SCHOOL_LOGO_SRC ? { ...primarySource, alphaMask: true } : primarySource,
            canvasWidth: width,
            canvasHeight: height,
            density,
            luminanceThreshold,
            fillRatio,
            palette,
          },
          physics: physics ?? {
            damping: school ? 0.68 : 0.86,
            stiffnessRange: school ? [0.11, 0.18] : [0.06, 0.10],
            sizeRange: compact ? [5, 7.3] : school ? [1.58, 2.76] : [1.4, 2.6],
            colorProbabilities: [0.7, 0.18, 0.12],
          },
          interaction: {
            radius: school ? 50 : 90,
            force: school ? 7 : 5,
            pointerX: null,
            pointerY: null,
            active: false,
          },
          initialMode: mode,
          background: "transparent",
        });
      } catch (err) {
        if (!disposed) console.warn("ParticleCanvas: image unavailable; keeping static identity.", err);
        return;
      }
      startLoop();
    };

    const update = () => {
      const next = intersecting && focused && !document.hidden;
      if (next === visible || disposed) return;
      visible = next;
      if (visible) resume?.();
      else cancelFrame();
    };
    const focus = () => { focused = document.hasFocus(); update(); };
    const blur = () => { focused = false; update(); };
    window.addEventListener("focus", focus);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", focus);
    const detach = () => {
      observer?.disconnect();
      window.removeEventListener("focus", focus);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", focus);
    };
    // Login has two responsive layouts. Only decode and seed the visible one.
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(entries => {
        if (disposed || !entries.length) return;
        const next = entries[entries.length - 1].isIntersecting;
        intersecting = next;
        update();
        if (next && !started) {
          started = true;
          void initializeCanvas();
        }
      });
      observer.observe(canvas);
    } else {
      void initializeCanvas();
    }

    if (interactive) {
      const onMouseMove = (e: MouseEvent) => {
        const r = canvas.getBoundingClientRect();
        const scale = school ? Math.min(r.width, r.height) / width : 1;
        if (!scale) return;
        engine.setInteraction({
          pointerX: (e.clientX - r.left - r.width / 2) / scale + width / 2,
          pointerY: (e.clientY - r.top - r.height / 2) / scale + height / 2,
          active: true,
        });
      };
      const onMouseLeave = () => {
        engine.setInteraction({ pointerX: null, pointerY: null, active: false });
      };
      canvas.addEventListener("mousemove", onMouseMove);
      canvas.addEventListener("mouseleave", onMouseLeave);
      return () => {
        disposed = true;
        cancelFrame();
        canvas.removeEventListener("mousemove", onMouseMove);
        canvas.removeEventListener("mouseleave", onMouseLeave);
        detach();
        engine.destroy();
      };
    }

    return () => {
      disposed = true;
      cancelFrame();
      detach();
      engine.destroy();
    };
  }, [imageSrc, source, mode, palette, physics, density, fillRatio, luminanceThreshold, interactive, onReady, compact, reduced]);

  return (
    <div ref={containerRef} className="relative h-full w-full">
      <canvas
        ref={canvasRef}
        data-particles-ready={ready}
        className={cn("block h-full w-full", className)}
        aria-hidden
      />
    </div>
  );
}
