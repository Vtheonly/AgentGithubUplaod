// ============================================================================
// FILE: elimtiyaz-desktop/src/features/dashboard/components/analytics/info-tip.tsx
// ============================================================================
/**
 * InfoTip — T-447 (UI-325): the Statistics explainability tooltip.
 *
 * The owner's mandate: explanations on EVERY Statistics card, chart, metric,
 * header, slicer and control — what the element measures, how it is
 * calculated, and what its status means — bilingual (French + English),
 * NEVER hardcoded in JSX (the texts live in the centralized glossary
 * `src/i18n/stats-tips.ts`, consumed through the EXISTING react-i18next
 * system with fr fallback and ar parity).
 *
 * Usage (the tip key is a dotted path under the `statsTips` namespace):
 *   <InfoTip tip="waveVelocity.card" />
 *   <InfoTip tip="statStrip.median" className="ml-1" />
 *
 * Rendering: a small ⓘ icon button (keyboard focusable, aria-labelled with
 * the tip's title) that opens the radix Tooltip (the project's shared
 * TooltipProvider is mounted at the app shell — app.tsx). The detail dialog
 * renders the entry's fields with their section labels, all dictionary
 * strings (the labels themselves come from `statsTips._meta`).
 *
 * T-546 (UI-353/UI-354): optional calculation detail retains the FORMULA block — the optional
 * `formula` field (raw LaTeX) rendered through the shared <Latex display>
 * primitive (KaTeX — real typeset math, currentColor, both themes) with the
 * `vars` field documenting the symbols; the width grows to fit fractions
 * without clipping (the shared TooltipContent lost its overflow-hidden and
 * gained collisionPadding — see shared/ui/tooltip.tsx).
 */
import { lazy, Suspense, useState } from "react";
import { UnifiedModal } from "../../../../shared/ui/unified-modal";
import { useTranslation } from "react-i18next";
import { Info } from "lucide-react";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
} from "../../../../shared/ui/tooltip";
import { cn } from "../../../../shared/ui/cn";
// Keep KaTeX and its fonts off the default shell and dashboard paths.
const loadMath = () => import("../../../../shared/ui/latex");
const Latex = lazy(() => loadMath().then(m => ({ default: m.Latex })));
const TextWithLatex = lazy(() => loadMath().then(m => ({ default: m.TextWithLatex })));

/** The section labels (rendered from the dictionaries — never hardcoded). */
const META_FIELDS = ["measures", "calc", "status"] as const;

export interface InfoTipProps {
  /** The dotted glossary key (e.g. "waveVelocity.collectedPct") under statsTips. */
  tip: string;
  className?: string;
  /** Icon size (px) — defaults to the small inline metric size. */
  size?: number;
}

export function InfoTip({ tip, className, size = 12 }: InfoTipProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [hoverOpen, setHoverOpen] = useState(false);
  const [showCalculation, setShowCalculation] = useState(false);
  const title = t(`statsTips.${tip}.title`, { defaultValue: "" });
  // Honest-empty: a missing key renders NOTHING (the parity test + the
  // compile-time dictionary shape make this impossible in practice, but
  // the component never fabricates content).
  if (!title) return null;
  const formula = showCalculation && t(`statsTips.${tip}.formula`, { defaultValue: "" });
  const vars = showCalculation && t(`statsTips.${tip}.vars`, { defaultValue: "" });
  const reading = (open || hoverOpen) && (t(`statsTips.${tip}.reading`, { defaultValue: "" }) ||
    t(`statsTips.${tip}.measures`, { defaultValue: "" }));
  return (
    <>
    {/* Hover/focus is a short reading; clicking pins accessible detail. */}
    {/* Self-contained provider also supports standalone metric cards. */}

    <TooltipProvider delayDuration={200}>
      <Tooltip open={!open && hoverOpen} onOpenChange={setHoverOpen}>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-haspopup="dialog" onClick={(event) => { event.stopPropagation(); setOpen(true); setHoverOpen(false); setShowCalculation(false); }}
            aria-label={title}
            data-testid={`stat-tip-${tip.replace(/\./g, "-")}`}
            className={cn(
              "inline-flex items-center justify-center rounded-full text-muted-foreground/70 hover:text-primary hover:bg-primary/10 transition-colors shrink-0",
              className,
            )}
            style={{ width: Math.max(20, size + 6), height: Math.max(20, size + 6) }}
            tabIndex={0}
          >
            <Info style={{ width: size, height: size }} aria-hidden />
          </button>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          className="w-max max-w-[min(380px,85vw)] px-3 py-2.5 space-y-1.5 text-left leading-relaxed"
        >
          <p className="text-xs font-semibold text-popover-foreground">
            {title}
          </p>
          <p className="text-xs text-popover-foreground/90 leading-relaxed">{reading}</p>
          <p className="text-xs text-primary">{t("statsTips._meta.details")}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
    {open && <UnifiedModal open={open} onOpenChange={setOpen} title={title} size="sm" hideFooter>
      <div className="space-y-4 text-sm">
        <p className="leading-relaxed" data-testid="stat-tip-reading">{reading}</p>
        <button type="button" aria-expanded={showCalculation}
          onClick={() => setShowCalculation((value) => !value)}
          className="rounded text-xs font-medium text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t("statsTips._meta.calculation")}
        </button>
        {showCalculation && <div className="space-y-3" data-testid="stat-tip-calculation">
          {META_FIELDS.map((field) => {
            const value = t(`statsTips.${tip}.${field}`, { defaultValue: "" });
            if (!value || value === reading) return null;
            const label = t(`statsTips._meta.${field}`, { defaultValue: "" });
            return (
              <p key={field} className="text-sm leading-relaxed text-foreground">
                {label && (
                  <span className="font-semibold uppercase tracking-wide text-[9px] text-muted-foreground mr-1">
                    {label}
                  </span>
                )}
                {value.includes("$") ? (
                  <Suspense fallback={<span role="status">…</span>}>
                    <TextWithLatex text={value} />
                  </Suspense>
                ) : value}
              </p>
            );
          })}
          {/* The formula block: typeset math (KaTeX) + the symbol legend. */}
          {formula && (
            <Suspense fallback={<span role="status">…</span>}>
            <div
              className="mt-1 overflow-x-auto rounded-md border border-border/70 bg-muted/40 px-2 py-1.5"
              data-testid={`stat-tip-formula-${tip.replace(/\./g, "-")}`}
            >
              <span className="font-semibold uppercase tracking-wide text-[9px] text-muted-foreground mr-1">
                {t(`statsTips._meta.formula`, { defaultValue: "" })}
              </span>
              <Latex
                tex={formula}
                display
                className="text-popover-foreground"
              />
              {vars && (
                <p className="text-[10px] text-popover-foreground/80 mt-1">
                  <span className="font-semibold uppercase tracking-wide text-[9px] text-muted-foreground mr-1">
                    {t(`statsTips._meta.vars`, { defaultValue: "" })}
                  </span>
                  <TextWithLatex text={vars} />
                </p>
              )}
            </div>
            </Suspense>
          )}

        </div>}
      </div>
    </UnifiedModal>}
    </>
  );
}
