/**
 * AdaptivePaymentSlider — interactive slider that adapts its rendering and
 * snap-point calculation to one of three payment modes.
 *
 * UNIFIED ARCHITECTURE (this revision):
 *   - `mode` prop selects between:
 *     * `single_item`         — Single non-divisible item (club, uniform, apron).
 *                               Slider snaps to 0 and 100% (Net Price). When
 *                               `allowPartial = false`, mid-values snap back to 100%.
 *     * `installment_tranche` — 1–3 tuition/transport tranches. Proportional
 *                               segments + magnetic snap points computed from
 *                               REMAINING unpaid balances (NOT gross amountDue).
 *     * `consolidated_debt`   — N segments grouped by child/service in chronological
 *                               due-date order. Snap points at each child's debt
 *                               boundary.
 *   - SNAP-POINT BUG FIX: The original `snapPoints` function used
 *     `cumulative += t.amountDue` — this snapped to the GROSS tranche amount,
 *     so a tranche that was already 30% paid would still snap at its full
 *     gross amount, forcing the user to over-pay by 30% to hit the snap.
 *     The fix: snap on REMAINING debt `max(0, amountDue - amountPaid)`.
 *   - T-498 (INV-4 parity): every remaining computation in this view now
 *     subtracts `amountPending` too (the canonical INV-4 form — an uncleared
 *     cheque covering a tranche is coverage, not open debt). The spec carries
 *     the field from the installments stream; quote line items leave it 0.
 *   - The component remains a PURE VIEW — all financial math comes from
 *     the `tranches` spec passed in by the caller (Zero-Logic Rule).
 *
 * Plan §07: "The entire slider should represent the three payment tranches.
 * Each tranche should occupy its corresponding percentage of the total
 * slider, with the 34% mark representing the beginning of the next tranche,
 * and each tranche should have its own corresponding price."
 */
import { useMemo } from "react";
import { Magnet } from "lucide-react";
import { Slider } from "../../shared/ui/slider";
import { MoneyInput } from "../../shared/ui/money-input";
import { formatDzd, formatDzdPlain } from "../../core/format/currency";
import { installmentRemaining } from "../../domain/calc/payment/queries";
import { TooltipHint } from "../../shared/ui/tooltip";

export interface PaymentTrancheSpec {
  /** Stable identifier for the tranche (e.g. "tuition-T1"). */
  readonly id: string;
  /** Display label (e.g. "Tranche 1"). */
  readonly label: string;
  /** Due-date window label (e.g. "À l'inscription" or "01–15 Déc"). */
  readonly dueWindowLabel: string;
  /** Total amount due for this tranche. */
  readonly amountDue: number;
  /** Amount already paid toward this tranche (before this payment). */
  readonly amountPaid: number;
  /** T-498 (INV-4): uncleared funds already covering this tranche (e.g. a
   *  pending cheque) — coverage, not open debt. Optional so quote-driven
   *  line items (no clearance lifecycle) can omit it. */
  readonly amountPending?: number | null;
}

/** Adaptive slider operational mode — see file header for details. */
export type PaymentSliderMode = "single_item" | "installment_tranche" | "consolidated_debt";

export interface PaymentSliderProps {
  /** The 1–3 (or N for consolidated_debt) tranches, in chronological order. */
  tranches: readonly PaymentTrancheSpec[];
  /** Current payment amount selected on the slider. */
  value: number;
  /** Callback when the value changes (drag or manual input). */
  onChange: (value: number) => void;
  /** Maximum allowed value. Defaults to the greater of gross and remaining balances. */
  max?: number;
  /** Disabled state. */
  disabled?: boolean;
  /** Operational mode — drives rendering + snap behavior. Defaults to "installment_tranche". */
  mode?: PaymentSliderMode;
  /** Whether partial payments are permitted. When `false` and `mode === "single_item"`,
   *  mid-values snap back to 100% on release. Defaults to `true`. */
  allowPartial?: boolean;
}

/** Snap threshold in DZD — if the slider is within this distance of a snap point, snap. */
const SNAP_THRESHOLD_DZD = 500;

/**
 * BUG-048 (T-578): the cumulative scale labels collided when two boundaries
 * sat close together (the last label also overflowed the right edge by half
 * its width under `-translate-x-1/2`). The guard: a label renders only when
 * the gap to its nearest included RIGHT neighbor fits both half-widths; the
 * last boundary is right-clamped only if its text would exceed the track.
 * Widths are estimated at a conservative 320 px container (the worst case —
 * wider containers only gain room). Pure + unit-tested.
 */
export interface BoundaryLabel {
  readonly index: number;
  readonly text: string;
  readonly leftPct: number;
  readonly clampRight: boolean;
}

const BOUNDARY_CHAR_PX = 5; // text-[9px] digit estimate
const BOUNDARY_CONTAINER_PX = 320; // conservative (worst-case) container width

export function visibleBoundaryLabels(
  boundaries: readonly number[],
  maxAmount: number,
  containerPx: number = BOUNDARY_CONTAINER_PX,
): BoundaryLabel[] {
  if (boundaries.length === 0 || maxAmount <= 0) return [];
  const labels = boundaries.map((b, i) => {
    const text = formatDzdPlain(b);
    const widthPct = ((text.length * BOUNDARY_CHAR_PX + 4) / containerPx) * 100;
    const leftPct = (b / maxAmount) * 100;
    return { index: i, text, leftPct, halfPct: widthPct / 2 };
  });
  const out: BoundaryLabel[] = [];
  let rightNeighborLeftEdge: number | null = null;
  for (let i = labels.length - 1; i >= 0; i--) {
    const l = labels[i];
    // Keep the origin clear when the first tranche is almost paid.
    if (l.leftPct - l.halfPct < (12 / containerPx) * 100) continue;
    if (i === labels.length - 1 && l.leftPct + l.halfPct >= 100) {
      out.unshift({ index: l.index, text: l.text, leftPct: l.leftPct, clampRight: true });
      // The clamped label occupies [100 − width, 100].
      rightNeighborLeftEdge = 100 - l.halfPct * 2;
      continue;
    }
    const myRightEdge = l.leftPct + l.halfPct;
    if (rightNeighborLeftEdge === null || myRightEdge <= rightNeighborLeftEdge - 0.5) {
      out.unshift({ index: l.index, text: l.text, leftPct: l.leftPct, clampRight: false });
      rightNeighborLeftEdge = l.leftPct - l.halfPct;
    }
  }
  return out;
}

/**
 * Compute the cumulative snap points from a list of tranches using
 * REMAINING unpaid balances.
 *
 * BUG FIX (this revision): The original implementation used
 *   `cumulative += t.amountDue`
 * which snapped to the GROSS tranche amount. If a tranche had
 * `amountDue = 100,000` and `amountPaid = 30,000`, the snap point was
 * at 100,000 — forcing the user to drag 30,000 past the actual remaining
 * debt (70,000) to hit the snap. The fix uses `max(0, amountDue - amountPaid)`.
 *
 * Snap points array:
 *   [0, Rem_1, Rem_1 + Rem_2, Rem_1 + Rem_2 + Rem_3, ...]
 *
 * Tranches that are already fully paid (`remaining === 0`) contribute
 * no new snap point — they're skipped.
 */
function snapPointsFromRemaining(tranches: readonly PaymentTrancheSpec[]): number[] {
  const points = [0];
  let cumulative = 0;
  for (const t of tranches) {
    // T-498: INV-4 form — pending coverage reduces the snap target.
    const remaining = installmentRemaining(t);
    if (remaining <= 0) continue; // skip fully-paid tranches
    cumulative += remaining;
    points.push(cumulative);
  }
  return points;
}

/**
 * Legacy snap-points function (uses gross `amountDue`).
 * Kept for backward compatibility but NOT used by default —
 * `snapPointsFromRemaining` is the correct implementation.
 */
function snapPointsFromGross(tranches: readonly PaymentTrancheSpec[]): number[] {
  const points = [0];
  let cumulative = 0;
  for (const t of tranches) {
    cumulative += t.amountDue;
    points.push(cumulative);
  }
  return points;
}

/** Apply magnetic snapping to a value. */
function snap(value: number, points: number[]): number {
  for (const p of points) {
    if (Math.abs(value - p) <= SNAP_THRESHOLD_DZD) return p;
  }
  return value;
}

const TRANCHE_COLORS = ["bg-primary", "bg-teal-600", "bg-violet-500", "bg-amber-600"] as const;
const trancheColor = (index: number) => TRANCHE_COLORS[index % TRANCHE_COLORS.length];

export function PaymentSlider({
  tranches,
  value,
  onChange,
  max,
  disabled,
  mode = "installment_tranche",
  allowPartial = true,
}: PaymentSliderProps) {
  // Total REMAINING debt across all tranches — used as the default max.
  // T-498: INV-4 form (pending uncleared funds are coverage).
  const totalRemaining = useMemo(
    () => tranches.reduce((s, t) => s + installmentRemaining(t), 0),
    [tranches],
  );
  // Total gross debt sets the default scale, including room for an advance.
  const totalDue = useMemo(
    () => tranches.reduce((s, t) => s + t.amountDue, 0),
    [tranches],
  );
  const maxAmount = max ?? Math.max(totalRemaining, totalDue);
  // CRITICAL FIX: snap points now use REMAINING balances.
  const snaps = useMemo(() => snapPointsFromRemaining(tranches), [tranches]);
  // Legacy gross snap points — kept for the cumulative-scale labels (visual).
  const grossBoundaries = useMemo(() => snapPointsFromGross(tranches), [tranches]);

  if (tranches.length === 0 || totalDue === 0) {
    return (
      <div className="rounded-lg border border-border bg-muted/20 p-4 text-center text-xs text-muted-foreground">
        Aucune tranche à afficher — sélectionnez un parent avec des échéances impayées.
      </div>
    );
  }

  // One button per amount. A shortcut changes the amount, never the
  // allocation target. Keep the second standalone amount when distinct.
  const cumulativeRemainingBoundaries = snaps.slice(1);
  const openTranches = tranches.filter((t) => installmentRemaining(t) > 0);
  const shortcuts = new Map<number, string>();
  for (const t of openTranches.slice(0, 2)) {
    shortcuts.set(installmentRemaining(t), `Montant de ${t.label}`);
  }
  openTranches.forEach((t, i) => {
    const last = i === openTranches.length - 1;
    const label = i === 0 ? `Payer ${t.label}` : last ? "Tout régler" : `Jusqu’à ${t.label}`;
    shortcuts.set(snaps[i + 1], label);
  });

  // Slider value as a percentage of maxAmount.
  const sliderPct = maxAmount > 0 ? Math.min(100, (value / maxAmount) * 100) : 0;

  // Compute "paying now" distribution per tranche (for the live preview row).
  let remainingToAllocate = value;
  const tranchePayingNow = tranches.map((t) => {
    const remaining = installmentRemaining(t);
    const allocated = Math.min(remainingToAllocate, remaining);
    remainingToAllocate -= allocated;
    return allocated;
  });
  const overpayment = Math.max(0, remainingToAllocate);

  // Mode-specific behaviors
  const handleSliderChange = (vals: number[]) => {
    const v = vals[0] ?? 0;
    let snapped = snap(v, snaps);
    // single_item + !allowPartial: snap mid-values to the net price (100%).
    if (mode === "single_item" && !allowPartial) {
      const netPrice = totalRemaining; // for single_item, totalRemaining = net price
      if (snapped > 0 && snapped < netPrice) {
        snapped = netPrice; // force to 100%
      }
    }
    onChange(snapped);
  };

  return (
    <div className="space-y-4">
      {/* Mode badge */}
      <div className="flex flex-wrap items-center justify-between gap-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {mode === "single_item" && "Article / Service unique"}
          {mode === "installment_tranche" && "Tranches (engagement annuel)"}
          {mode === "consolidated_debt" && "Reste à payer de la famille"}
        </p>
        <p className="text-[10px] text-muted-foreground flex items-center gap-1">
          <Magnet className="h-3 w-3" />
          Aimanté aux soldes restants
        </p>
      </div>

      {/* Labels get a readable column even for a nearly settled tranche.
          Only the track geometry follows the remaining balances. */}
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">Répartition du paiement</p>
        <ul
          aria-label="Couverture par tranche"
          className="grid gap-2"
          style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 8rem), 1fr))" }}
        >
          {tranches.map((t, i) => (
            <li key={t.id} className="min-w-0 text-xs [overflow-wrap:anywhere]">
              <div className="flex items-start gap-1.5 font-semibold">
                <span aria-hidden="true" className={`mt-1 h-2 w-2 shrink-0 rounded-full ${trancheColor(i)}`} />
                <span>{t.label}</span>
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">{t.dueWindowLabel}</p>
              <p className="mt-1 font-medium tabular-nums">{formatDzd(tranchePayingNow[i])}</p>
            </li>
          ))}
        </ul>
        <div aria-hidden="true" className="relative flex h-3 overflow-hidden rounded-full bg-muted">
          {tranches.map((t, i) => {
            const remaining = installmentRemaining(t);
            if (remaining <= 0 || maxAmount <= 0) return null;
            return (
              <div
                key={t.id}
                className="relative shrink-0 overflow-hidden"
                style={{ width: `${(remaining / maxAmount) * 100}%` }}
              >
                <div className={`absolute inset-0 opacity-25 ${trancheColor(i)}`} />
                <div
                  className={`h-full ${trancheColor(i)}`}
                  style={{ width: `${(tranchePayingNow[i] / remaining) * 100}%` }}
                />
              </div>
            );
          })}
          <div
            className="absolute inset-y-0 w-0.5 bg-foreground/70"
            style={{ left: `clamp(0px, ${sliderPct}%, 100% - 2px)` }}
          />
        </div>
        <div className="relative h-4 text-[10px] tabular-nums text-muted-foreground">
          <span className="absolute left-0">0</span>
          {visibleBoundaryLabels(cumulativeRemainingBoundaries, maxAmount).map((l) => (
            <span
              key={l.index}
              className={l.clampRight ? "absolute right-0 translate-x-0" : "absolute -translate-x-1/2"}
              style={l.clampRight ? undefined : { left: `${l.leftPct}%` }}
            >
              {l.text}
            </span>
          ))}
        </div>
      </div>

      {/* Slider itself */}
      <div className="pt-2">
        <Slider
          value={[value]}
          min={0}
          max={maxAmount}
          step={100}
          disabled={disabled}
          onValueChange={handleSliderChange}
          aria-label="Montant du paiement"
        />
      </div>

      {/* single_item + !allowPartial warning */}
      {mode === "single_item" && !allowPartial && value > 0 && value < totalRemaining && (
        <p className="text-[11px] text-status-warning">
          Ce service nécessite un paiement complet — le montant sera ajusté à {formatDzdPlain(totalRemaining)}.
        </p>
      )}

      {/* Manual input + quick snap buttons */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div>
          <p className="text-[10px] uppercase text-muted-foreground mb-1">Montant précis</p>
          <MoneyInput value={value} onChange={(v) => onChange(v)} disabled={disabled} />
        </div>
        <div>
          <p className="text-[10px] uppercase text-muted-foreground mb-1">Montants proposés</p>
          <div className="flex flex-wrap gap-1.5">
            <SnapButton label="0" onClick={() => onChange(0)} disabled={disabled} />
            {Array.from(shortcuts, ([target, label]) => (
              <SnapButton
                key={target}
                label={label}
                amount={target}
                onClick={() => onChange(target)}
                disabled={disabled}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Per-tranche live preview */}
      <div className="rounded-md border border-border">
        <div className="border-b border-border px-3 py-1.5 bg-muted/30">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Répartition du paiement
          </p>
        </div>
        <ul className="divide-y divide-border text-xs">
          {tranches.map((t, i) => {
            const allocated = tranchePayingNow[i];
            const newPaid = t.amountPaid + allocated;
            const willComplete = allocated > 0 && installmentRemaining({ ...t, amountPaid: newPaid }) === 0;
            const remainingAfter = installmentRemaining({ ...t, amountPaid: newPaid });
            return (
              <li key={t.id} className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2 items-center px-3 py-2 [overflow-wrap:anywhere]">
                <div className="min-w-0">
                  <p className="font-medium">{t.label}</p>
                  <p className="text-[10px] text-muted-foreground">{t.dueWindowLabel}</p>
                </div>
                <div className="min-w-0 text-muted-foreground">
                  <p>Dû : <span className="font-mono">{formatDzdPlain(t.amountDue)}</span></p>
                  <p>Déjà payé : <span className="font-mono">{formatDzdPlain(t.amountPaid)}</span></p>
                  {!!t.amountPending && <p>En attente : <span className="font-mono">{formatDzdPlain(t.amountPending)}</span></p>}
                </div>
                <div className="min-w-0 text-primary">
                  <p>Montant saisi</p>
                  <p className="font-mono font-semibold">{formatDzdPlain(allocated)}</p>
                </div>
                <div className="min-w-0 text-right">
                  {willComplete ? (
                    <span className="text-status-success font-medium">✓ Couverte après saisie</span>
                  ) : (
                    <p className="text-muted-foreground">
                      Reste : <span className="font-mono">{formatDzdPlain(remainingAfter)}</span>
                    </p>
                  )}
                </div>
              </li>
            );
          })}
          {overpayment > 0.5 && (
            <li className="px-3 py-2 bg-status-warning/10 text-status-warning">
              <div className="flex justify-between">
                <span className="font-medium">Excédent (crédit parent)</span>
                <span className="font-mono">+{formatDzdPlain(overpayment)}</span>
              </div>
            </li>
          )}
        </ul>
      </div>

      {/* Total summary */}
      <div className="rounded-md border border-border bg-muted/30 px-3 py-2 flex justify-between items-center">
        <span className="text-sm font-semibold">Paiement sélectionné</span>
        <span className="font-mono text-base font-bold text-primary">{formatDzd(value)}</span>
      </div>

      {/* Silence unused var — grossBoundaries is kept for future visualizations. */}
      <span className="hidden">{grossBoundaries.length}</span>
    </div>
  );
}

function SnapButton({
  label,
  amount,
  onClick,
  disabled,
}: {
  label: string;
  amount?: number;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <TooltipHint content={amount !== undefined ? formatDzd(amount) : label}><button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="max-w-full [overflow-wrap:anywhere] rounded-md border border-border bg-background px-2 py-1 text-[10px] hover:border-primary hover:bg-accent/5 transition-colors disabled:opacity-50 disabled:pointer-events-none"
    >
      {label}{amount !== undefined && amount > 0 ? ` · ${formatDzdPlain(amount)}` : ""}
    </button></TooltipHint>
  );
}

/**
 * Backward-compat alias — `PaymentSlider` is the canonical export, but
 * callers adopting the unified architecture can import `AdaptivePaymentSlider`
 * by name to make the intent explicit.
 */
export const AdaptivePaymentSlider = PaymentSlider;
