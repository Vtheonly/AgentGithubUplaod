/**
 * ParticleCanvas — React wrapper around the new `ParticleEngine`.
 *
 * Mounts a `<canvas>`, runs a `requestAnimationFrame` loop, drives the
 * engine, and forwards pointer events for mouse-reactive physics. This
 * is the reusable surface for embedding particle animations anywhere in
 * the app. Login and splash share one scalable mark and particle overlay.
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
export function AnimatedSchoolMark() {
  return (
    <div className="brand-particle-field">
      <img src={SCHOOL_LOGO_SRC} alt="" aria-hidden className="brand-particle-fallback" />
      <ParticleCanvas density={2} fillRatio={0.82} />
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
  className,
  onReady,
}: ParticleCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    // A square viewBox keeps the particle overlay registered with the SVG on resize.
    const school = imageSrc === SCHOOL_LOGO_SRC;
    const rect = container.getBoundingClientRect();
    const width = school ? 400 : Math.max(rect.width, 240);
    const height = school ? 400 : Math.max(rect.height, 240);

    const ctx = canvas.getContext("2d", { willReadFrequently: false });
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const engine = new ParticleEngine();
    let rafId = 0;
    let disposed = false;
    let readyFired = false;

    // Use the canonical pictogram (or an explicit image), never an initials fallback.
    const trimmedSrc = imageSrc?.trim() ?? "";
    const primarySource: ImageSource =
      trimmedSrc.length > 0 ? { url: trimmedSrc } : (source ?? { url: SCHOOL_LOGO_SRC });
    if (primarySource.fallback) return; // The lettermark is retired from app surfaces.

    let wake = () => {};
    const startLoop = () => {
      if (disposed) return;
      setReady(true);
      if (!readyFired) {
        readyFired = true;
        onReady?.();
      }

      let lastActivity = performance.now();
      const loop = (time: number) => {
        if (disposed) return;
        if (school && mode === "logo" && time - lastActivity > 850) {
          canvas.style.opacity = "0";
          rafId = 0;
          return;
        }
        const frame = engine.step();
        if (frame) {
          // Fade old pixels to transparency, so the active theme shows through.
          ctx.globalCompositeOperation = "destination-out";
          ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
          ctx.fillRect(0, 0, width, height);
          ctx.globalCompositeOperation = "source-over";
          for (const p of frame.particles) {
            const [r, g, b] = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.92)`;
            ctx.fill();
          }
        }
        rafId = requestAnimationFrame(loop);
      };
      wake = () => {
        lastActivity = performance.now();
        if (school) canvas.style.opacity = "0.32";
        if (!rafId) rafId = requestAnimationFrame(loop);
      };
      wake();
    };

    const initializeCanvas = async () => {
      setReady(false);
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
            damping: 0.86,
            stiffnessRange: [0.06, 0.10],
            sizeRange: [1.4, 2.6],
            colorProbabilities: [0.7, 0.18, 0.12],
          },
          interaction: {
            radius: school ? 50 : 90,
            force: school ? 2 : 5,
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

    void initializeCanvas();

    if (interactive) {
      const onMouseMove = (e: MouseEvent) => {
        const r = canvas.getBoundingClientRect();
        const scale = school ? Math.min(r.width, r.height) / width : 1;
        if (!scale) return;
        wake();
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
        cancelAnimationFrame(rafId);
        canvas.removeEventListener("mousemove", onMouseMove);
        canvas.removeEventListener("mouseleave", onMouseLeave);
        engine.destroy();
      };
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      engine.destroy();
    };
  }, [imageSrc, source, mode, palette, physics, density, fillRatio, luminanceThreshold, interactive, onReady]);

  return (
    <div ref={containerRef} className="relative h-full w-full">
      <canvas
        ref={canvasRef}
        data-particles-ready={ready}
        style={imageSrc === SCHOOL_LOGO_SRC ? { maskImage: `url("${SCHOOL_LOGO_SRC}")` } : undefined}
        className={cn("block h-full w-full", ready && "transition-opacity duration-700", className)}
        aria-hidden
      />
    </div>
  );
}
