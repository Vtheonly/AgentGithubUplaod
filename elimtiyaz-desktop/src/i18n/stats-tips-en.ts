import type { StatsTipDictionary } from "./stats-tips-fr";
export const STAT_TIPS_EN: StatsTipDictionary = {
  _meta: {
    measures: "Measures:",
    reading: "How to read it",
    details: "Understand this number",
    calculation: "Show calculation and formula",
    calc: "Calculation:",
    formula: "Formula:",
    vars: "Variables:",
    status: "Status:",
  },
  viewMode: {
    pilotage: {
      title: "Executive Steering view",
      measures: "The management's operational triggers: tranche waves, debt triage, family risk concentration.",
      calc: "Every card derives from the SAME repository streams as Finance (installments, payments, ledger) through the canonical domain engines.",
      status: "The active tab is highlighted; the other views remain one click away.",
    },
    diagnostic: {
      title: "Active Diagnostic view",
      measures: "The per-student exploration: crossed risk profiles (academic, attendance, financial) and analysis matrices.",
      calc: "The profiles come from a SINGLE evaluation (evaluateStudentRiskProfiles) shared by every card — never recomputed per card.",
      status: "One evaluation feeds every view: the counters cannot disagree across cards.",
    },
    charts: {
      title: "Financial Flows view",
      measures: "The descriptive statistics of the collections: methods, categories, year-over-year, aging, Pareto.",
      calc: "All aggregates start from the filtered slice (paid payments, in range, matching the slicers) — the same definition as the KPIs.",
      status: "Active filters (method/category) instantly recompute every card in this view.",
    },
  },
  header: {
    academicYear: {
      title: "Active year",
      measures: "The school year every installment-derived statistic on this page refers to.",
      calc: "Installments are scoped to the billing window (Sept 1 → next Sept 1) — the SAME scope as the Finance → Tranches tab.",
      status: "Switching the year recomputes every installment-derived metric.",
    },
  },
  slicers: {
    header: {
      title: "Dynamic Filters (Slicers)",
      measures: "The cross-filtering of every payments card in the Financial Flows view (Power BI semantics).",
      calc: "An active slicer restricts the slice to the matching PAID payments; an empty set = no filter (everything included).",
      status: "The badge counts retained / total operations and the filtered collected total.",
    },
    methods: {
      title: "Payment-method slicers",
      measures: "The collection methods: cash, check, transfer.",
      calc: "Filtering applies to payments.method over the slice already restricted to paid payments in range.",
      status: "A highlighted chip = method included; several active chips add up (logical OR).",
    },
    categories: {
      title: "Category slicers",
      measures: "The billing categories (tuition, transport, canteen, uniform, books, psychology, speech therapy, clubs…).",
      calc: "Filtering applies to payments.category; “Multi-service” is its own chip for whole-balance collections.", // (ADR-023 — the multi-services chip rule)
      status: "An empty set = all categories; the active chip filters, the inactive chip excludes.",
    },
    badge: {
      title: "Filtered count badge",
      measures: "The retained operation count over the total, and the filtered slice's collected total.",
      calc: "N retained payments / N total (without filters) · Σ of the filtered slice's amounts.",
      status: "A retained count below the total means active slicers are excluding operations.",
    },
    reset: {
      title: "Reset the filters",
      measures: "Clearing every slicer (methods and categories).",
      calc: "Restores the empty filter set — every paid operation in range becomes included again.",
      status: "The button only appears when at least one slicer is active.",
    },
  },
  statStrip: {
    total: {
      title: "Total Collected",
      reading: "Money actually collected in this selection. Pending payments are excluded.",
      measures: "The sum of the collections in the filtered slice (paid payments).",
      calc: "Σ payment.amount over the slice — the same definition as the dashboard's “Collected” KPI.",
      formula: "T=\\sum_{i=1}^{N} a_i",
      vars: "$a_i$ = amount of the $i$-th payment (DZD, integer arithmetic) · $N$ = payment count of the filtered slice $S$.",
    },
    count: {
      title: "Transaction Volume",
      reading: "Number of payments, not families. Three payments from one family count as three.",
      measures: "The number of operations (installment payments) in the filtered slice.",
      calc: "Count of the slice's payments; uncleared checks/transfers are excluded (status ≠ paid).",
      formula: "N=\\left|S\\right|",
      vars: "$S$ = the filtered slice: payments with status “paid” in range, matching the active slicers (method/category).",
    },
    mean: {
      title: "Average Payment",
      reading: "Average payment amount. One very large payment can raise it: compare it with the middle payment.",
      measures: "The average amount per collected operation.",
      calc: "Σ amounts ÷ operation count, rounded to the dinar (arithmetic mean).",
      formula: "\\bar{a}=\\operatorname{round}\\!\\left(\\frac{1}{N}\\sum_{i=1}^{N} a_i\\right)",
      vars: "$a_i$ = amount of the $i$-th payment · $N$ = the slice's volume · rounding is to whole dinars.",
    },
    median: {
      title: "Median",
      reading: "The middle payment: half are smaller and half larger. A useful guide to typical amounts when a few payments are very large.",
      measures: "The central amount of the collections distribution (50% above, 50% below).",
      calc: "Amounts sorted; the central value, or the mean of the two central values when the count is even.",
      formula: "\\tilde{a}=\\begin{cases}a_{\\left(\\frac{N+1}{2}\\right)} & N\\ \\text{odd}\\\\[2pt] \\tfrac{1}{2}\\left(a_{\\left(\\frac{N}{2}\\right)}+a_{\\left(\\frac{N}{2}+1\\right)}\\right) & N\\ \\text{even}\\end{cases}",
      vars: "$a_{(k)}$ = the $k$-th amount after ascending sort (order statistic).",
    },
    bestMonth: {
      title: "Record Month",
      reading: "The month with the most money collected. Compare complete months; a month still in progress is different.",
      measures: "The calendar month with the highest collections in the slice.",
      calc: "Grouping by calendar month of collectedAt; the month with the highest Σ (label + amount).",
      formula: "m^{*}=\\arg\\max_{m\\in\\mathcal{M}}\\ \\sum_{i\\in m} a_i",
      vars: "$\\mathcal{M}$ = the calendar months covered by collectedAt · $\\sum_{i\\in m} a_i$ = month $m$'s collected total.",
    },
    stdDev: {
      title: "Volatility (σ)",
      reading: "Small number: similar payment sizes. Large number: a mix of small and large payments. This alone proves no error.",
      measures: "The dispersion of the amounts around the average payment.",
      calc: "Sample standard deviation: √( Σ(x − mean)² ÷ (n − 1) ), rounded to the dinar. A low σ = homogeneous amounts (fixed tranches).",
      formula: "\\sigma=\\operatorname{round}\\!\\left(\\sqrt{\\frac{1}{N-1}\\sum_{i=1}^{N}(a_i-\\bar{a})^{2}}\\right)",
      vars: "$\\bar{a}$ = average payment · $N-1$ = Bessel's correction (SAMPLE standard deviation) · requires $N\\ge 2$, else $\\sigma=0$.",
    },
  },
  waveVelocity: {
    card: {
      title: "Collection Velocity per Wave",
      reading: "Each installment separates collected money, pending payments and what remains due. Check the due date before following up.",
      measures: "The ALL-CATEGORY T1/T2/T3 analysis: what was billed, collected, pending and still owed per seasonal wave.",
      calc: "Each card is the canonical POOL (domain/calc/payment/tranche-waves) of every category in the wave — the EXACT object the Finance → Tranches tab consumes: parity to the dinar by construction.",
      status: "Closed = zero remaining · Late = at least one unsettled past-due row · In progress = the rest.",
    },
    collectedPct: {
      title: "Collection rate",
      reading: "Out of every 100 DZD billed, how much is collected? 60% means 60 DZD collected. Pending payments are separate.",
      measures: "The percentage of the billed amount already collected (cleared funds) on the wave.",
      calc: "round(Σ amountPaid ÷ Σ amountDue × 100) — never capped (an over-covered wave can exceed 100%).", // (PARITY-001 — the percentage convention)
      formula: "\\%_{\\text{collected}}=\\operatorname{round}\\!\\left(\\frac{\\sum_{i\\in W}\\operatorname{round}(p_i)}{\\sum_{i\\in W}\\operatorname{round}(d_i)}\\times 100\\right)",
      vars: "$d_i$ = row $i$'s amountDue · $p_i$ = cleared amountPaid · $W$ = the wave's rows, ALL categories (the canonical pool) · never capped: an over-covered wave exceeds 100%.",
      status: "The color follows the wave's status, not the percentage.",
    },
    dossiers: {
      title: "Files (X/Y)",
      measures: "The settled commitments over the wave's total commitments, all categories.",
      calc: "Counting by the canonical isInstallmentSettled predicate: status “paid” OR zero remaining (pending funds also cover).", // (INV-4 — the settled predicate)
      formula: "X=\\left|\\left\\{i\\in W:\\ s_i=\\text{paid}\\ \\lor\\ R_i=0\\right\\}\\right|",
      vars: "$s_i$ = the row's status · $R_i=\\max(0,\\ d_i-p_i-\\pi_i)$ = the row's remaining.", // (INV-4 — the zero-floored per-row remainder)
    },
    due: {
      title: "Billed",
      measures: "The wave's total billed amount across every category.",
      calc: "Σ amountDue of the wave's rows (rounded per row, the integer-DZD domain).",
      formula: "D=\\sum_{i\\in W}\\operatorname{round}(d_i)",
      vars: "The card's control identity: $D=P+\\Pi+R$ (billed = collected + pending + remaining).",
    },
    paid: {
      title: "Collected",
      measures: "The cleared funds (cash, released checks/transfers) applied to the wave.",
      calc: "Σ amountPaid of the wave's rows — the uncleared (pending) funds are counted in “Pending”.",
      formula: "P=\\sum_{i\\in W}\\operatorname{round}(p_i)",
      vars: "$p_i$ = the row's amountPaid (cleared funds only — status “paid”).",
    },
    pending: {
      title: "Pending",
      reading: "Payments received but not yet cleared by the bank. Check clearance before asking for the money again.",
      measures: "The UNCLEARED funds sitting on the wave's tranches (checks/transfers awaiting bank clearance).",
      calc: "Σ amountPending of the wave's rows; the card's control line proves: Billed = Collected + Pending + Remaining.",
      formula: "\\Pi=\\sum_{i\\in W}\\operatorname{round}(\\pi_i)",
      vars: "$\\pi_i$ = the row's amountPending (checks/transfers not yet cleared).",
      status: "These funds become “Collected” when the payment clears, or are voided if the check bounces.",
    },
    remaining: {
      title: "Still owed",
      reading: "Money families still need to pay. Deposited but uncleared checks are tracked separately, not requested twice.",
      measures: "The balance still to collect on the wave.",
      calc: "Σ of the remaining per row: max(0, amountDue − amountPaid − amountPending).", // (INV-4 — the zero-floored per-row remainder)
      formula: "R=\\sum_{i\\in W}\\max\\!\\left(0,\\ d_i-p_i-\\pi_i\\right)",
      vars: "The per-row remaining is floored at zero: a local overpayment never subsidizes another row's deficit.", // (INV-4 — the zero-floored per-row remainder)
      status: "Red when > 0; a wave with zero remaining is “Closed”.",
    },
    families: {
      title: "Families (owing / total)",
      measures: "The families still owing on the wave, over the total billed families (union across categories — never double-counted).",
      calc: "Set-union of families per wave; the sub-label follows the phase: “late” (past due), “upcoming” (future), “unsettled”.",
      status: "Red = actually-late families; orange = owing but not yet due.",
    },
    categories: {
      title: "Categories (count + chips)",
      measures: "The number of billing categories present in the wave, and their detail (rate + still owed per category).",
      calc: "Chips = the canonical per-(category × wave) rows; each chip: round(collected ÷ billed × 100) and the compact remaining.",
      status: "A red chip signals an outstanding balance; the chips prove NO category is silently excluded.",
    },
    identity: {
      title: "Control line (reconciliation)",
      reading: "Do the amounts account for the full bill? The detail separates collected, pending and still owed money.",
      measures: "The card's arithmetic proof: Total Due = Paid + Pending + Remaining.",
      calc: "Exact identity per row: due + max(0, paid + pending − due) = paid + pending + remaining. The “covered beyond” term appears only when funds exceed the due (credit sitting on the row).",
    },
    echeance: {
      title: "Due date (range)",
      measures: "The wave's rows' actual due-date range (min → max).",
      calc: "Derived from the rows' own dates — never a hardcoded official calendar; “N days late” counts the days since the wave's earliest unsettled due date.",
      status: "Red = at least one past-due date; “in N days” = the wave is not due yet.",
    },
    phase: {
      title: "Wave status",
      measures: "The wave's verdict: Closed, Late, or In progress.",
      calc: "Closed = zero remaining · Late = at least one unsettled row past due · In progress = the rest.", // (INV-4 — the zero-floored per-row remainder)
      status: "Green (closed) · Red (late) · Blue (in progress). A verdict without its visible cause is indistinguishable from a bug (UI-316).",
    },
    breakdown: {
      title: "Per-Category Billing Detail",
      measures: "The category-by-category reading of the waves (tuition T1, transport T1, …).",
      calc: "The canonical per-(category × tranche 1..3) rows — the same grouping the main pool sums.",
      status: "“late” = this precise category carries a past-due unsettled row.",
    },
    nonWave: {
      title: "Outside the Tranches — FI & non-tranche commitments",
      measures: "The registration fees (FI) and the commitments outside the 3-tranche model: “full year”, custom schedules, legacy out-of-range rows.",
      calc: "The rows with tranche 0 (FI), no number, or outside 1..3, grouped by (kind × category) — excluded from the waves BY DESIGN, never silently.",
      status: "“settled” = zero remaining on the group; red = an open balance.",
    },
    globalBadges: {
      title: "Global badges",
      measures: "The global collection rate, the pending funds, and the total still owed across the three waves.",
      calc: "Σ over the three canonical pooled waves: round(collected ÷ billed × 100), Σ pending (info badge), Σ remaining (red badge).",
    },
  },
  triage: {
    card: {
      title: "Debt triage",
      measures: "The outstanding balance split by the real age of the delay — the action triage (reminder, intervention).",
      calc: "Every unsettled row with remaining > 0 is bucketed by days overdue (floored) using the CONFIGURABLE debt-tracking thresholds (the same ones Finance uses).",
      status: "The label bounds follow the configuration (Settings) — never a local hardcoded threshold.",
    },
    notDue: {
      title: "Not due yet",
      measures: "The outstanding balance whose due date has not passed (future tranches — not bad debt).",
      calc: "The remaining of the rows with due date ≥ today.", // (INV-4 — the zero-floored per-row remainder)
      status: "This amount explains why the raw “Total Debt” alarms wrongly: it contains the whole year.",
    },
    current: {
      title: "Delay ≤ yellow threshold (watch)",
      measures: "The transitory delay (salary cycle) under the configured yellow threshold.",
      calc: "Remaining of the rows with 0 < days overdue ≤ yellowDays (default 15 days).",
      status: "The canonical 4-tier status's yellow layer.",
    },
    reminder: {
      title: "Yellow→red delay (reminder)",
      measures: "The sustained delay justifying an active reminder (WhatsApp).",
      calc: "Remaining of the rows with yellowDays < days overdue ≤ redDays (default 60 days).",
      status: "The canonical status's orange layer.",
    },
    chronic: {
      title: "Delay > red threshold (intervention)",
      measures: "The chronic debt beyond the red threshold — account lock / management intervention.",
      calc: "Remaining of the rows with days overdue > redDays.",
      status: "The canonical status's red layer; feeds the call list.",
    },
    callList: {
      title: "Call list",
      measures: "The families beyond red, ranked by descending exposure.",
      calc: "Families whose worst due date exceeds redDays; the amount = their TOTAL outstanding (every bucket), top 10.",
      status: "The exposure can exceed the chronic bucket alone — it is the family's full balance.",
    },
  },
  erosion: {
    card: {
      title: "Discount Erosion Rate",
      reading: "Discounts granted and their share of the price before discounts. A rise is a reason to review the affected accounts.",
      measures: "The impact of the negotiated tariff concessions on the revenue potential.",
      calc: "From the ledger: the negative credit adjustments (discounts) over the gross billed base; erosion = round(discounts ÷ (gross charges + discounts) × 100).",
    },
    count: {
      title: "Discounts (count)",
      measures: "The number of negotiated discount adjustments and the families concerned.",
      calc: "Counting the “adjustment” entries with a negative amount (identified by metadata.field = REMISE).", // (T-389 — the adjustment-identification contract)
    },
    total: {
      title: "Σ Discounts",
      measures: "The total amount of granted discounts.",
      calc: "Σ |amount| of the discount entries; the “net” subtracts the double-discount cancellations (the 0063 reconciliation).",
    },
    net: {
      title: "Net discounts",
      measures: "The discounts after cancellations (the netting of the imported quotes).",
      calc: "Σ discounts − Σ cancellations (the paired positive debit entries).",
    },
    pct: {
      title: "Erosion rate",
      measures: "The share of the gross potential conceded as discounts.",
      calc: "round(discounts ÷ sticker total × 100) where sticker = gross charges + discounts (the imported quotes are already net).",
    },
    avg: {
      title: "Average / max discount",
      measures: "The typical discount and the largest concession.",
      calc: "Average = Σ discounts ÷ count; min/max over the same entries.",
    },
  },
  concentration: {
    card: {
      title: "Family risk concentration",
      reading: "How much outstanding debt belongs to the largest debtor families? A high share shows where follow-up may matter most.",
      measures: "The share of the total outstanding carried by the top 10 families (the 80/20 rule).",
      calc: "Per-family outstanding = Σ of the remaining over its unsettled rows; concentration = round(top 10 ÷ total × 100).", // (INV-4 — the zero-floored per-row remainder)
      status: "A high concentration = a few families failing to pay would be enough to open the hole.",
    },
    referenceMode: {
      title: "Reference population (the “Share” column)",
      measures: "The Share column's base: the school-wide total debt, or the top-10 families' own outstanding.",
      calc: "Whole-dataset mode: family outstanding ÷ TOTAL outstanding (not normalized). Top 10 mode: family outstanding ÷ the top 10's own total (the internal distribution, summing to 100%).",
      status: "The ranking and the top-10 selection stay fixed; only the column's denominator changes.",
    },
    top: {
      title: "Top 10 debtor families",
      measures: "The families ranked by descending outstanding, with their active children and worst delay.",
      calc: "Outstanding per family; “worst delay” = the max days overdue of their rows.", // (INV-4 — the zero-floored per-row remainder)
    },
    pct: {
      title: "Concentration (%)",
      measures: "The share of the total outstanding held by the top N.",
      calc: "round(Σ top N ÷ total outstanding × 100) — 100% would mean the whole outstanding fits in the top N.",
    },
    worst: {
      title: "Worst delay (days)",
      measures: "The age of the family's oldest delay.",
      calc: "max(floor((now − due) ÷ day)) over the family's unsettled rows.",
    },
  },
  dynamics: {
    card: {
      title: "Enrollment & siblings dynamics",
      measures: "The school population's structure: sibling index, family sizes, section balance.",
      calc: "From the ACTIVE students: families = the distinct parents of active students; no capacity ceiling is involved anywhere (owner directive).",
    },
    sibling: {
      title: "Sibling index",
      measures: "The family multiplier: how many enrolled children per family on average.",
      calc: "active students ÷ families (2 decimals); > 1 = families enroll several children (loyalty).",
    },
    sizes: {
      title: "Family sizes",
      measures: "The distribution of families by number of active children.",
      calc: "Counting by size (1, 2, 3, 4, 5+) over the active students.",
    },
    multiChild: {
      title: "Multi-child families",
      measures: "The families with ≥ 2 active children — the core of loyalty (and of concentration risk).",
      calc: "Count + share of all the families with an active child.",
    },
    imbalance: {
      title: "Section imbalance",
      measures: "The grades whose parallel sections drift apart in headcount.",
      calc: "Per grade with ≥ 2 sections: the max−min spread; flagged when spread ≥ 10 or max ≥ 1.5 × min (no artificial ceiling).",
      status: "Flagged = a redistribution candidate (not a data error).",
    },
  },
  transport: {
    card: {
      title: "Transport yield",
      measures: "The collection per transport route (normalized destination) and the fill rate.",
      calc: "The transport rows are attributed to the routes through the enrolled rider's parent; the towns are normalized (TOWN_ALIASES).",
    },
    riders: {
      title: "Transported students",
      measures: "The active students with a transport assignment (and those without).",
      calc: "Counting the non-null normalized transportTier; “unresolved” = the unknown town spellings, listed verbatim.",
    },
    routes: {
      title: "Routes per destination",
      measures: "The headcounts and the financial health per route (billed, collected, still owed).",
      calc: "Σ over the transport rows of the route's rider families; rate = round(collected ÷ billed × 100).",
    },
    unresolved: {
      title: "Unresolved values",
      measures: "The town spellings the alias table does not recognize (source data to repair).",
      calc: "Verbatim count of the non-empty transportTier values normalized to “other” — honest, never silent.",
    },
  },
  services: {
    card: {
      title: "Specialized-service revenue",
      measures: "The collections of the services beyond tuition/transport: psychology, speech therapy, clubs, canteen, uniform, books, apron, other.",
      calc: "From the period's PAID payments (the payment's category) — the same basis as the “service collections” KPI; inactive categories are omitted (an honest empty state).",
    },
    revenue: {
      title: "Revenue per service",
      measures: "The total collected per service category over the filtered period.",
      calc: "Σ payment.amount of the category's paid payments (“paid” status only).",
    },
    volume: {
      title: "Volume per service",
      measures: "The number of operations and distinct students served per category.",
      calc: "Counting the payments + the set of carried studentIds (when the payment is attributed to a student).",
    },
  },
  risk: {
    card: {
      title: "Multi-criteria vigilance radar",
      reading: "Finds students with combined grade, attendance and family-debt concerns. Review their account; it is never an automatic decision.",
      measures: "The triple-risk summary: academic, attendance, financial — and the students in tension on all three axes.",
      calc: "A SINGLE evaluation of the profiles (evaluateStudentRiskProfiles): average < 10, absences ≥ 3, open debt; the triple counter = all three at once.",
      status: "Every counter is clickable into the console for the named list.",
    },
    academic: {
      title: "Average < 10",
      measures: "The students below the passing average (10/20).",
      calc: "Counting the profiles with GPA < 10 (a null GPA = no grades: excluded, not counted as zero).",
    },
    attendance: {
      title: "Absences ≥ 3",
      measures: "The students with at least 3 recorded absences (excused or not).",
      calc: "Counting the profiles with absences ≥ 3 over the filter's period.",
    },
    financial: {
      title: "Open debt",
      measures: "The students whose family carries an open balance.",
      calc: "Counting the profiles with a family outstanding > 0 (all years).", // (INV-4 — the zero-floored per-row remainder)
    },
  },
  methodMix: {
    card: {
      title: "Payment-method mix",
      measures: "The collections split per method (cash, check, transfer).",
      calc: "Σ of the filtered slice's amounts grouped by payments.method; shares = round(amount ÷ total × 100).",
      formula: "t_k=\\operatorname{round}\\!\\left(\\frac{m_k}{\\sum_{j} m_j}\\times 100\\right)",
      vars: "$m_k$ = Σ of method $k$'s amounts (cash/check/transfer) · the denominator covers ALL methods in the filtered slice.",
    },
    donut: {
      title: "Method ring",
      measures: "The visual share of each method; the center carries the total.",
      calc: "The shares are the same as the ranked list beside it (same derivation).",
    },
  },
  categoryMix: {
    card: {
      title: "Payment-category mix",
      measures: "Cleared receipts by service or department after filtering.",
      calc: "School covers tuition, books and uniforms. School life covers transport and meals. Therapy and clubs are separate. Other and mixed payments stay included. Services beyond the first six are grouped.",
    },
    toggle: {
      title: "Amount / Operations toggle",
      measures: "The ranking by total amount or by operation count.",
      calc: "Bar length shows either amount or payment count.",
    },
  },
  yoy: {
    card: {
      title: "Year-over-year revenue comparison",
      reading: "Compare the same months across years. Lower collections may reflect payment timing: inspect payments before concluding.",
      measures: "The collections evolution of this school year vs the previous one, month by month.",
      calc: "The repository's series (revenueForRange) aligned by month label; the previous year is loaded for the same window shifted back one year.",
      status: "Δ% = round((current − previous) ÷ previous × 100); null when the previous is 0 (no trend without a base).",
    },
    mock: {
      title: "N−1 demo (simulated)",
      reading: "The simulated series is only a visual reference. It is not historical collections and cannot prove growth.",
      measures: "A preview of the comparison when no real N−1 data exists: the previous series is SIMULATED and clearly identified.",
      calc: "Each simulated month = the month's real amount × a deterministic multiplier ∈ [0.80; 1.20] (a stable label hash), rounded to 500 DZD; a real zero month stays 0.",
      status: "Demo mode only — never writes any data, never offered when the real previous year exists.",
    },
    delta: {
      title: "Monthly Δ%",
      measures: "The month's relative gap between the two years.",
      calc: "Per month: round((current − previous) ÷ previous × 100) — displayed only when the previous > 0.",
      formula: "\\Delta_m=\\operatorname{round}\\!\\left(\\frac{c_m-\\ell_m}{\\ell_m}\\times 100\\right)",
      vars: "$c_m$ = month $m$'s collected this year · $\\ell_m$ = the same month last year · displayed only if $\\ell_m>0$ (never a spurious $-100\\%$ on a zero base).",
    },
    totals: {
      title: "Compared totals",
      measures: "The two years' cumulated totals and the overall gap.",
      calc: "Σ of the displayed months per year; global Δ = round((Σ current − Σ previous) ÷ Σ previous × 100).",
    },
  },
  aging: {
    card: {
      title: "Receivables aging",
      reading: "Read left to right: older overdue amounts deserve closer attention. Amounts group overdue installments.",
      measures: "The uncollected outstanding split by age (0–30, 31–60, 61–90, 91–180, > 180 days).",
      calc: "The repository's buckets (debtByAgingForRange): every unsettled row feeds the bucket of its days overdue; the stacked bar = 100% of the outstanding.",
      formula: "V_{[a,b]}=\\sum_{i:\\ a\\le\\ell_i\\le b} R_i \\quad\\text{and}\\quad \\sum_{b} V_b = V_{\\text{OUTSTandING}}",
      vars: "$\\ell_i$ = row $i$'s days late · $R_i=\\max(0,\\ d_i-p_i-\\pi_i)$ = remaining · the 5 bands: $[1{,}30]$, $[31{,}60]$, $[61{,}90]$, $[91{,}180]$, $>180$.", // (INV-4 — the zero-floored per-row remainder)
      status: "The further right the band, the less likely the recovery — > 180 days = quasi-lost debt.",
    },
    b0_30: {
      title: "0–30 days",
      measures: "The outstanding less than one month overdue.",
      calc: "The remaining of rows 1–30 days overdue — the most recoverable layer.", // (INV-4 — the zero-floored per-row remainder)
    },
    b31_60: {
      title: "31–60 days",
      measures: "The outstanding one to two months overdue.",
      calc: "Remaining of the rows 31–60 days overdue — active reminder.",
    },
    b61_90: {
      title: "61–90 days",
      measures: "The outstanding two to three months overdue.",
      calc: "Remaining of the rows 61–90 days overdue.",
    },
    b91_180: {
      title: "91–180 days",
      measures: "The outstanding three to six months overdue.",
      calc: "Remaining of the rows 91–180 days overdue — strong pressure required.",
    },
    b180plus: {
      title: "> 180 days",
      measures: "The outstanding beyond six months of delay.",
      calc: "Remaining of the rows more than 180 days overdue — a provision/write-off candidate; feeds the delinquent-account lock (> 90 days, Finance → Receivables).",
    },
  },
  funnel: {
    card: {
      title: "Debt drift funnel",
      measures: "The debtor families' escalation: outstanding > 0 → past due → beyond yellow → critical.",
      calc: "Derived from the canonical triage (deriveDebtTriage) over the year's tranches: each family is classified by its worst due date against the CONFIGURED thresholds (the balance due settings — never hardcoded edges).", // (INV-4 — the zero-floored per-row remainder)
      formula: "F_k=\\left|\\left\\{f:\\ \\operatorname{triage}(f)\\ge k\\right\\}\\right|",
      vars: "$\\operatorname{triage}(f)$ = family $f$'s worst level (outstanding $>$ 0 $\\to$ late $\\to$ yellow threshold $\\to$ critical, CONFIGURED bounds) · the tiers nest: $F_{k+1}\\subseteq F_k$.",
      status: "The stage labels carry the configured edges (e.g. « Retard 15-60 j »): changing the configuration changes the funnel — the card follows the same source as the debt-aging surface.",
    },
  },
  overview: {
    debt: {
      title: "Annual outstanding",
      measures: "What families still owe over the selected academic year.",
      calc: "Σ of the remaining (max(0, due − paid − pending)) over the year's billing-window unsettled tranches.", // (INV-4 — the zero-floored per-row remainder)
      formula: "E=\\sum_{i\\in A} \\max\\!\\left(0,\\ d_i-p_i-\\pi_i\\right)",
      vars: "$A$ = the selected year's unsettled tranches in its billing window (Sept 1 → next Sept 1) · zero floor per row.", // (INV-4 — the zero-floored per-row remainder)
      status: "Includes future bills. Follow up on overdue amounts only.",
    },
    students: {
      title: "Students",
      measures: "School records across years.",
      calc: "Students and families counted separately, excluding deleted records.",
      status: "Check enrolments before interpreting growth.",
    },
    revenue: {
      title: "Collections",
      measures: "Cleared payments in the selected period.",
      calc: "Sum across categories excluding refunds and pending payments.",
      status: "The change compares the last two complete months with a positive baseline. Check seasonal effects.",
    },
    attendance: {
      title: "Attendance today",
      measures: "Share of today’s recorded marks.",
      formula: "100 \\times \\frac{P}{N}",
      vars: "P = present and late, N = all marks today.",
      calc: "Present and late divided by all marks today. Missing marks are excluded.",
      status: "A dash means no records. Check roll calls before following up.",
    },
    coverage: {
      title: "Annual collection",
      measures: "Settled share of this school year’s bills.",
      formula: "100 \\times \\frac{R}{F}",
      vars: "R = payments capped per installment, F = total billed.",
      calc: "Paid amounts capped per bill divided by billed amounts, excluding pending funds.",
      status: "New bills can lower this rate. Check overdue balances.",
    },
    followUp: {
      title: "Follow-up",
      measures: "Families with past-due balances this school year.",
      calc: "Each family once. The three oldest delays show overdue sums net of pending payments.",
      status: "Check configured thresholds and recent payments before contact.",
    },
    alerts: {
      title: "Notifications",
      measures: "All alerts visible before filters.",
      calc: "Unread and urgent groups may overlap.",
      status: "Review urgent alerts first.",
    },
    medianAge: {
      title: "Median age group",
      measures: "Middle group of pupils with known ages.",
      calc: "First cumulative group reaching half the known population.",
      status: "Check missing birth dates before comparing.",
    },
  },
  rhythm: {
    card: {
      title: "Weekly operating rhythm",
      measures: "The collections volume per Algerian school-week day (Sunday → Thursday), stacked by method.",
      calc: "Σ of payments (status paid) grouped by collectedAt's weekday and method — the canonical stream, never synthetic data. The weekday resolves in the school's timezone (Africa/Algiers), never raw UTC.", // (T-502 — the timezone/attribution rule)
      status: "The school week excludes Friday/Saturday; an empty day = no collection that day (an honest empty state). Payments imported from the Excel workbook are attributed to their tranche's recorded period (the ETAT sheet records no per-payment exact dates); counter collections carry their real timestamps.", // (T-502 — the timezone/attribution rule)
    },
  },
  debtMeter: {
    card: {
      title: "Balance due after this entry",
      measures: "Green shows paid amounts, amber pending amounts, blue the entry and grey the remaining amount.",
      calc: "Each installment accounts for pending cheques and transfers. Parent credit is shown separately.", // (ADR-010 — the canonical allocation derivation)
      status: "Projected coverage does not confirm clearance. Check any excess before saving.",
    },
  },
  pareto: {
    card: {
      title: "Debtor families Pareto",
      reading: "Bars show the largest debtor families. The line adds their shares from left to right. Click a family to open its account.",
      measures: "The 80/20: the share of the total outstanding carried by the biggest families (all years).",
      calc: "The repository's debt summaries, ranked by descending outstanding; the cumulative curve = round(cumulated ÷ displayed total × 100).",
      status: "If ~20% of the families carry ~80% of the outstanding, prioritize the head's recovery.",
    },
    cum: {
      title: "Cumulative curve (%)",
      reading: "The line rises as families are added. Reaching 70% quickly means a few families account for 70% of the chosen total.",
      measures: "The cumulative share of the outstanding captured going down the ranking.",
      calc: "Running Σ of the outstanding ÷ Σ of the displayed families × 100.",
      formula: "C_k=\\operatorname{round}\\!\\left(\\frac{\\sum_{j\\le k} r_j}{\\sum_{j} r_j}\\times 100\\right)",
      vars: "$r_j$ = the $j$-th family's outstanding in the descending ranking · $C_k$ = the cumulative share after $k$ families · if $C_{20\\%}\\approx 80\\%$, the 80/20 rule applies.",
    },
    referenceMode: {
      title: "Reference population of the percentages",
      measures: "The calculation base of the top-N shares: the complete dataset, or the displayed top N alone.",
      calc: "Whole-dataset mode: individual value ÷ the TOTAL value of the whole dataset (the top N is NOT normalized to 100%). Top 10 mode: individual value ÷ the top N's own total (they sum to 100% — the internal distribution).",
      status: "The top-N selection NEVER changes when the mode switches — only the denominator does: the top contributors are identified by the metric first, then you choose what their values are measured against.",
    },
  },
  payroll: {
    card: {
      title: "Personnel Costs — Actual vs Projected",
      reading: "Separates salaries already paid from funding still needed. A forecast is not money already spent.",
      measures: "The salary-cost trajectory (actual vs projection) and the monthly funding requirement.",
      calc: "The canonical forecast (computePayrollForecast) — the SAME one the Personnel and Finance pages read: active salaries + charges, month by month.", // (ADR-024 — the canonical payroll-forecast derivation)
      status: "Funding requirement = the gap between the projection and the month's expected collections.",
    },
    realized: {
      title: "Actual",
      measures: "The salary costs actually paid (history).",
      calc: "Σ of the recorded salary payments per period.",
      formula: "C^{actual}_m=\\sum_{s\\in m} \\operatorname{amount}(s)",
      vars: "$s$ = the recorded salary payments of period $m$ (actual history).",
    },
    funding: {
      title: "Funding requirement",
      measures: "The month's projected treasury hole (projected costs vs expected receipts).",
      calc: "The month's projection − the expected collections (the same convention as Finance).",
      formula: "B_m=C^{proj}_m-\\hat{E}_m",
      vars: "$C^{proj}_m$ = the month's projected payroll costs (computePayrollForecast) · $\\hat{E}_m$ = expected collections · $B_m>0$ = funding need.", // (ADR-024 — the canonical payroll-forecast derivation)
    },
  },
  console: {
    card: {
      title: "Operational query console",
      measures: "The named exploration of the risk profiles: search, filters, sorting, and the per-student 360° sheet.",
      calc: "The profiles are the single shared object evaluated once (never recomputed); the console filters/sorts that same object.",
      status: "The stats bar's counters reflect the current filter (files, cumulated receivables, cohort average).",
    },
    stats: {
      title: "Console stats bar",
      measures: "Filtered files, the selection's cumulated receivables, the cohort average.",
      calc: "The average excludes ungraded pupils. Each family balance is counted once across all years. Check due dates before following up.",
    },
  },
  crossRisk: {
    card: {
      title: "Crossed risk matrix",
      reading: "Each student has one main category: combined concerns, then grades, attendance, or debt. Open the account to see other concerns.",
      measures: "The crossing of the risk axes (academic × attendance, academic × financial, …).",
      calc: "Crossing the shared profile's binary indicators (the same thresholds as the radar).",
    },
  },
  pivot: {
    card: {
      title: "Academic pivot matrix",
      reading: "Compare groups of similar size. A large cell may simply represent a larger class.",
      measures: "The averages' distribution per class/grade (the academic pivot).",
      calc: "Aggregating the shared profiles' GPAs per class; empty classes are omitted (an honest empty state).",
    },
  },
  inspector: {
    referenceMode: {
      title: "Reference population of the inspection",
      measures: "The denominator of the contributors' percentages: the complete dataset, or the top 10 alone.",
      calc: "Both bases are precomputed by the resolution (shareOfTotalPct = amount ÷ resolved value; shareOfTop10Pct = amount ÷ the top-10 total). The context block shows the denominator, the combined top 10, and the remaining population.",
      status: "Switching the mode NEVER re-runs the resolution — the selection, the amounts and the ranking are fixed; only the percentages, the meter and the labels follow the chosen mode.",
    },
    card: {
      title: "Direct inspection / data provenance",
      reading: "Opens the people and records behind the number. A difference needs a scope check before any correction.",
      measures: "The link to the data inspector: every number's traceability down to the source rows.",
      calc: "Every trigger carries the domain, the metric and the source value; the inspector resolves the lineage — rows, definition, gaps.", // (T-389 — the data-lineage inspector)
      status: "A “Gap” in the inspector = a real data drift, never a definitional one (both sides share the derivation).",
    },
  },
};

/** The Arabic glossary tree (the i18n parity requirement — all three locales carry the key set). */
