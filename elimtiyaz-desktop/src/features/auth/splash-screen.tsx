import { useEffect, useRef, useState } from "react";
import { AnimatedSchoolMark } from "../../shared/ui/particle-canvas";

// T-583: the brand intro is capped at ONE second (was 2,200 ms).
export const SPLASH_DURATION_MS = 350;

export function SplashScreen({
  onDone,
  durationMs = SPLASH_DURATION_MS,
}: {
  onDone: () => void;
  durationMs?: number;
}) {
  const [exiting, setExiting] = useState(false);

  // Schedule the exit transition + onDone.
  useEffect(() => {
    const t1 = setTimeout(() => setExiting(true), Math.max(0, durationMs - 150));
    const t2 = setTimeout(onDone, durationMs);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [onDone, durationMs]);

  // T-583: DISMISSIBLE — any pointerdown starts the exit immediately
  // (a 150 ms micro-fade, not an instant cut) and fires onDone. The
  // scheduled timers above are cancelled by the unmount cleanup once
  // onDone flips SplashGate's state.
  const dismissedRef = useRef(false);
  const onDismissPointerDown = () => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    setExiting(true);
    window.setTimeout(onDone, 150);
  };

  return (
    <div
      className="fixed inset-0 z-splash flex flex-col items-center justify-center bg-surface-background transition-opacity duration-150"
      style={{ opacity: exiting ? 0 : 1 }}
      aria-label="El-Imtiyaz"
      role="img"
      // T-583: click/tap-to-skip — the splash never holds the user hostage.
      onPointerDown={onDismissPointerDown}
    >
      <div className="absolute inset-x-0 top-0 bottom-[max(0px,140px-26vh)]">
        <AnimatedSchoolMark />
      </div>

      {/*
        Radial gradient overlay — gives the splash depth without flattening
        particle visibility. Mirrors the legacy "hero image" backdrop but
        uses pure CSS so the splash stays dependency-free.
      */}
      <div
        className="absolute inset-0 pointer-events-none"
        aria-hidden
        style={{
          background:
            "radial-gradient(ellipse at center, rgb(var(--brand-blue-rgb) / 0.06), transparent 65%)",
        }}
      />

      {/*
        Brand text — bottom-aligned. Fades in slightly after the particles
        settle (CSS animation).
      */}
      <div className="absolute bottom-[min(8vh,4rem)] flex flex-col items-center gap-2 animate-fade-in pointer-events-none">
        <p className="text-lg font-semibold text-foreground tracking-wide">El-Imtiyaz</p>
        <p className="text-sm text-muted-foreground">Plateforme de gestion scolaire</p>
      </div>
    </div>
  );
}
