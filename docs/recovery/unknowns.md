## Session 109 · 23 December 2026 · T-661 / T-575 TESTED

The current hosted migration history, permissions, extensions, quota and pending imports remain unknown. No runtime fallback or public key proves a correct project. A packaged production build without a validated profile uses the factory endpoint even with Vite URL overrides. Check the profile before launch. Hosted testing remains gated by the session 109 rehearsal guide.

## Session 108 · T-660 · date classification resolved, quote terms unconfirmed

The fresh 26-migration run fixed both the import and diagnostic clocks. At 2026-12-16, all 137 flagged family sums matched SQL for 280 imported payments anchored to March 15, 2027. No manual receipts were involved. At 2027-04-01 the population was empty. These dates cannot establish bank collection times. Keep the diagnostic intact. The no-catalogue control has 2,995 reconciled, one missing catalogue, two outliers, zero mismatches, zero duplicates and zero unjustified amounts.

Run `python docs/recovery/evidence/session-108/outlier-context.py` and the session-92 workbook checker from the repository root. The two source amounts match the CSV. L647 adds 400,000 to 300,000. Of 91 rows with its class label, 34 use 300,000 less J. L954 subtracts 5,000 from 2,650,000. Of 101 rows with its label, 45 use 265,000 less J. Neither has an exact normalized pupil-name match on the earlier ETAT sheet. These comparisons establish neither a typo nor an agreed correction. Obtain the signed quote or approved extra fee for L647 and the agreed gross base for L954. Keep existing historical amounts. These are independent of the 708 and 973 cross-row discount questions.

## Session 107 · the 137 date warnings are period anchors, not collection timestamps · 2026-12-16

Code evidence (repository-adapter.ts buildPaymentRows, the T-502/DATA-062 comment): the ETAT workbook records payments as tranche buckets with NO per-payment dates (the deep-inspection census: 0 date cells on the ETAT sheet — re-confirmed this session: no datetime-typed cells at all). The import anchors each payment's collectedAt to the CANONICAL period of its bucket (Sept 15 / Dec 15 / Mar 15 of the academic year) — the same anchors the installment due dates use. A diagnostic census taken "now" (2026-12-16) therefore flags every March-anchored payment as future-dated (date_semantic_conflict) — the recorded 137 warnings are dominated by this artifact, not by real future collections. The honest reassessment is the ZAI-102 recommendation: re-run the census at a FIXED as-of date covering the school year (e.g., 2027-06-30), which requires the local-stack diagnostic harness (CI). Do not rewrite collectedAt values.

## Session 107 · REMISE cross-row consumption map · 2026-12-16 · precise decision for the owner

Consumer mapping (docs/recovery/evidence/session-107/check-reduction-consumers.py, run against the original Excel/2027-2026.xlsx): 1,100 L formulas subtract their own row's J; exactly two formulas carry cross-row references.

Family rows 708/709 (two pupils, quotes 330,000 and 265,000): J708 is EMPTY and J709 = 5,000. L708 = 330000-J709 and L709 = 265000-J709, so the single 5,000 entry reduces BOTH children's annual quotes (family total reduction 10,000 DA). September-claim formulas add each row's own J, so row 708's September claim adds nothing (its J is empty) while row 709's adds 5,000.

Family rows 973/974 (two pupils, base 285,000+52,000 each): J973 = 5,000 and J974 = 5,000. Both L973 and L974 subtract only J974 — J973 is consumed by NO L formula; it only feeds row 973's CREANCE SEPT formula. Net: 5,000 comes off each child's quote (10,000 total) and the recorded J total also sums to 10,000, but through asymmetric wiring: L973 references J974 instead of J973.

Neither family records a JUSTIFICATION (K) on any of the four rows, and the dominant own-row convention cannot disambiguate intent. THE PRECISE DECISION REQUIRED, per family: was the negotiated reduction 5,000 DA PER PUPIL (each child's quote reduced by 5,000 — then family 708/709 needs J708 recorded as 5,000 for the audit trail and family 973/974 needs L973 rewired to J973, with amounts unchanged), or 5,000 DA ONCE PER FAMILY (then each family's quotes are currently 5,000 lower than intended and September-claim arithmetic is also affected)? No amount will be recalculated and no sheet edited until the owner answers; see REMAINING-TASKS.md D-2.

## Session 105 · ETAT formula review · 2026-12-16

Expanded workbook L708 = 330000-J709 (325,000 DA). J708 is empty and J709 is 5,000 DA. L709 also subtracts J709. Confirm whether both quotes should receive this reduction. L973 = 285000+52000-J974 (332,000 DA). Both J973 and J974 are 5,000 DA today. Confirm whether changes to J974 should affect both rows. Neither reference alone proves an error. Do not recalculate posted amounts. Run docs/recovery/evidence/session-105/check-reductions.py against the originals.

## Session 104 · unresolved pricing choices

- A 100,000 DA reduction on the 89,000 DA first tranche gives a 145,000 DA quote on a 245,000 DA 1AP sticker, but the remaining schedule plus FI is 156,000 DA. Reject excessive input or distribute 11,000 DA to later tuition tranches? A quote can even go negative. Do not assume either policy.
- In sticker mode the 245,000 DA student quote and 240,000 DA family total differ for a 5,000 DA negotiated reduction. Decide which amount should be presented as the family quote.
- Should the receipt and statement itemise gross, reduction and net? Should Settings transport and custom discount entries govern registration? Existing amounts and historical receipts must remain intact.
- Verify institutional per-year tariffs using an authorised offline snapshot. Missing isolated test inputs do not prove missing Settings data.

# Unknowns — Open Questions Registry

> Questions that cannot currently be answered with sufficient evidence. **No agent may silently turn an unknown into an assumption** — that is how this codebase accumulated much of its drift. Each unknown lists what is needed to resolve it and what it blocks. When an unknown is resolved, record the decision (as an ADR if architectural) and update the blocked problems/tasks.

## ~~UNKNOWN-001 — Does binding an activation code activate the user account?~~ RESOLVED 2026-09-03

- **Resolution (24th session, ADR-011 / T-146):** the owner's issue report ("entering an activation code … preventing users from **activating and accessing** their accounts") is the product decision: **binding an activation code ACTIVATES the account** (pending → active + parent role + approval link cleared; suspended/deleted hard-rejected). The semantics live in the ONE canonical hub EF; the website's drifted copy is deleted. Live round-trip 19/19: docs/recovery/t-147-live-verification.md. T-028's blocker is cleared (the consolidation is done).

- **Question:** The website's `bind-activation-code` EF sets `user_profiles.status='active'` + grants the parent role after binding; the desktop's canonical version does neither (activation is a separate admin step). Which is the intended contract?
- **Evidence:** Website EF `index.ts:174-205` activates; desktop EF `index.ts:78-133` does not; SQL RPC `bind_activation_code` (0005) only binds `parents.auth_user_id`. They cannot both be right. (Problems CROSS-009, BUSINESS-008, SEC-104.)
- **Why it matters:** whichever EF is deployed determines whether parents can self-activate or wait for staff; consolidating the two EFs is impossible until this is decided.
- **Affected components:** both bind-activation-code EFs, parent onboarding (Path A), `approve_account_request` flow.
- **Blocked:** T-028 (EF consolidation), part of SEC-110's activation side-effects.
- **Required to resolve:** business owner decision (product semantics), then an ADR.

## UNKNOWN-002 — What is the Android target write architecture?

- **Question:** Should Android mutate the server through the canonical RPCs (online direct, offline queued replay) as ADR-005 proposes, or keep the Room-first + `upsert_*_from_import` design with the import RPCs upgraded to parity?
- **Evidence:** current architecture bypasses all canonical financial RPCs (ARCH-003/CROSS-005) with silent server-side gaps (CROSS-102/103, BUSINESS-102). ADR-005 exists but is Proposed — not owner-confirmed.
- **Why it matters:** it is the single largest architectural decision left; it determines whether Android financial writes ever gain server-side validation/audit and which Room layer survives.
- **Affected components:** Android repository bindings, sync dispatcher, Room layers; canonical RPC contract.
- **Blocked:** T-045 (Room consolidation), T-059 (Android canonical writes), parts of T-038/T-069 scheduling.
- **Required to resolve:** owner sign-off on ADR-005 (or an explicit alternative decision + new ADR).

## UNKNOWN-003 — Are the payment Edge Functions the canonical gateway or dead code?

- **Question:** `collect-payment` and `refund-payment` EFs contain JWT/permission/validation/audit logic but no client ever calls them (DEAD-016). Gateway (wire clients to them) or remove (direct SQL RPC is the contract)?
- **Evidence:** zero invocation sites across all three repos; clients call SQL RPCs directly; the EFs' absorbed latent defects (WEAK-001/002, DRIFT-002/004) were never triggered.
- **Why it matters:** if they are the gateway, their defects become live and must be fixed; if removed, RLS+triggers alone carry the invariants and the security posture must be reviewed.
- **Affected components:** both EFs, desktop/Android payment write paths.
- **Blocked:** T-067.
- **Required to resolve:** owner decision; interacts with ADR-005.

## ~~UNKNOWN-004 — Do parents need server-stored downloadable receipts?~~ RESOLVED 2026-09-05 (30th session, ADR-014)

- **Question:** The `receipts` table + storage bucket are orphaned (no writer since migration 0034 dropped the old `collect_payment`); the website's Receipts tab is permanently empty. Restore server-side receipt persistence, or remove the table and keep desktop client-side PDFs?
- **Evidence:** CROSS-101 (table created 0007, written until 0034, empty since; website `useReceiptsForPayment` queries a table nothing writes).
- **Why it matters:** either parents get self-service receipt downloads (feature work) or a dead table + broken UI ships (current state).
- **Affected components:** `receipts` table, website Receipts tab, desktop generateReceipt.
- **Blocked:** T-066.
- **Required to resolve:** product decision (support/audit requirements for receipt re-download).
- **RESOLUTION:** **client-side deterministic generation** (ADR-014, `docs/decisions/ADR-014-client-side-receipt-generation.md`): receipt + statement PDFs generate client-side from the canonical payments/ledger rows on EVERY platform (desktop reference module; website pdf-lib ports — T-194/T-195). The outcome the question was really about — parents re-downloading receipts without staff intervention — is delivered with ZERO server state. The orphaned table + bucket + policies are dropped (migration 0079). Server-persisted immutable receipts stay a rejected alternative until a business need appears (revisit via a new ADR). T-066 unblocked (nothing to build).

## ~~UNKNOWN-005 — What is the chat product scope?~~ RESOLVED 2026-08-31

- **Question:** Is staff↔parent/staff↔staff chat a committed feature? No production code creates `chat_channels`; the desktop chat is an in-memory mock; the website MessagesView is permanently empty.
- **Evidence:** CHAT-103 (zero channel writers), CHAT-105 (mock chat), CHAT-104 (no last-message sorting).
- **Resolution (14th session):** the owner instructed "fix and test the chat in all platforms" —
  chat IS a committed feature. Channel creation is staff-only; the parent portal is read+reply.
  Recorded as **ADR-008** (accepted). Implementation: migration 0061 (backend completion +
  canonical `create_direct_channel` RPC), T-099 (desktop SupabaseChatRepository), T-100
  (staff↔parent entry point), T-101 (portal readiness). T-037's "if built" branch is operative.
- **Unblocked:** T-037 (implementation portion), CHAT-104. NEW scope gap documented: Android has
  no chat UI at all (task T-102 tracks it).

## UNKNOWN-006 — Is multi-tenancy a real production requirement?

- **Question:** Will more than one school (tenant) ever share a deployment? Today a single DEMO tenant (`00000000-…-0001`) is the production tenant for El-Imtiyaz Boumerdès.
- **Evidence:** the schema is multi-tenant by design (tenants, tenant_id everywhere, per-tenant roles), but the resolver/policy defects (TENANT-100/101/102) show the model was never exercised beyond one tenant.
- **Why it matters:** determines the real-world severity of all TENANT-* findings and how much hardening investment is justified.
- **Affected components:** RBAC resolver, RLS policies, tenant enumeration.
- **Blocked:** nothing hard-blocked; affects prioritisation of T-005/T-053 and acceptance criteria.
- **Required to resolve:** owner statement of deployment intent.

## UNKNOWN-007 — How should role-broadcast notification read-state work?

- **Question:** `notifications.is_read` is a single flag, but role-broadcasts target many recipients. Introduce a per-recipient read table (e.g. `notification_reads`), or accept broadcasts as read-only/undismissible?
- **Evidence:** NOTIF-100 (RLS blocks recipients from marking broadcasts read — bulk mark-read silently no-ops), NOTIF-104 (Android read-state is local-only).
- **Why it matters:** current behaviour makes the bell badge permanently non-zero and trains users to ignore notifications.
- **Affected components:** notifications table/RLS, all three bell implementations.
- **Blocked:** T-038; influences T-032's notifications filter portion.
- **Required to resolve:** product decision + schema design.

## UNKNOWN-008 — What activation-code format and rate-limit policy is acceptable?

- **Question:** Codes are 7 digits from non-crypto `random()` (10M space, brute-forceable, no rate limit). A stronger format (longer, alphanumeric, CSPRNG) trades off human readability (parents type these). What is the requirement?
- **Evidence:** WEAK-100; migration 0005 `generate_activation_code`; website activation screen without rate limiting.
- **Why it matters:** combined with SEC-110 (now fixed via T-006) brute-force enabled account takeover; even with caller verification, code enumeration remains possible.
- **Affected components:** activation code generation, binding endpoint.
- **Blocked:** T-072.
- **Required to resolve:** product/security decision (format, attempt limits, lockout).

## UNKNOWN-009 — Are demo accounts intended for production builds?

- **Question:** Desktop ships 9 quick-fill staff accounts; Android ships a divergent set with one shared password. Dev convenience or product feature (e.g. for sales demos)?
- **Evidence:** SEC-100, CROSS-100.
- **Why it matters:** determines the end-state of T-001 (delete vs dev-gate) and whether credentials must be rotated everywhere.
- **Affected components:** both login screens.
- **Blocked:** final policy of T-001 (the security fix itself is unblocked).
- **Required to resolve:** owner decision.

## UNKNOWN-010 — Is the multi-guardian family feature required?

- **Question:** `parent_student_links` exists (schema + RLS) with zero writers; every student has exactly one `parent_id`. Does the school need both parents / guardians to have portal access?
- **Evidence:** DEAD-200.
- **Why it matters:** divorced/shared-custody families currently cannot both see their child's data; sibling-discount logic may miss half-siblings.
- **Affected components:** parent-student linkage, portal auth, discount engine.
- **Blocked:** T-070.
- **Required to resolve:** product decision.

## UNKNOWN-011 — Timetable: complete the feature or remove it? — RESOLVED (BUILD)

- **Question:** The desktop has a full timetable domain model + mock CRUD + conflict detection and a UI KPI, but no table, no repository, no migration. Build it or delete the façade?
- **Resolution (2026-09-22):** BUILD — the owner's T-404 registration directed the full Automatic Timetable feature; implemented and TESTED (see docs/recovery/t-404-live-verification.md). The legacy façade's removal is the registered follow-up (SCHED-100 residual).
- **Evidence:** SCHED-100 (RESOLVED), SCHED-101 (RESOLVED at the canonical level), ADR-020, migrations 0109/0110.
- **Why it matters:** the "Couverture EDT" KPI permanently shows 0% in production mode; users may believe timetables are managed.
- **Affected components:** desktop academics module.
- **Blocked:** T-042 (now unblocked — can be closed as superseded by T-404 or repointed to the façade removal).

## UNKNOWN-020 — Overdue-alert volume: per-installment alerts or a digest?

- **Question:** After T-172 the overdue-alert feed is TRUTHFUL (alerts resolve when installments are paid), but a 691-overdue corpus still produces 691 concurrent unread `financial_officer` alerts — one per genuinely overdue installment. Should the scan instead emit ONE digest alert (e.g. "N tranches en retard — X DZD au total — Module Finances") plus a top-N detail, or keep per-installment alerts?
- **Evidence:** NOTIF-200 (live: 958 unread pre-fix, 691 truthful post-fix; the owner's "why are there 1,000 notifications?" report).
- **Why it matters:** the per-installment design is unbounded with the corpus size; the bell dropdown shows 8, the repo caps reads at 200 — the UX degrades long before the data does. A digest changes the alert→installment navigation contract consumed by the desktop alerts-tab / detail modal (link_entity_id) and Android.
- **Affected components:** `run-overdue-scan` EF + desktop `SupabaseOverdueAlertGenerator` (equivalence mandatory), Android notification rendering.
- **Blocked:** T-173 (also carries the Android Room `dismissedAt` migration).
- **Required to resolve:** product decision (digest shape + N cap), then an ADR before implementation.

---

## UNKNOWN-021 — Should parents see (some) calendar_events on the portal?

- **Question:** The website's CalendarView + dashboard query `calendar_events` (portal-queries.ts useUpcomingEvents/useEventsInRange), but the `calendar_events_select` RLS policy (migration 0019) lists STAFF roles only — every parent read silently returns an empty array. Now that the desktop writes real rows (T-175), which event kinds should parents see? (exams / meetings / school-wide events plausibly yes; follow-up calls about debt plausibly no.)
- **Evidence:** T-175 session: policy text re-read + the live table census (0 rows — the desktop was the missing writer, so the empty result was invisible); the website kind map (calendar-view.tsx) already anticipates parent-relevant kinds.
- **Why it matters:** the T-160 scoping called calendar "the only slot with a verified live cross-platform read" — but under RLS that read is staff-empty for every parent session. Fixing it requires a policy decision on audience per kind (a tightened policy or a parent-visible flag column), which is a product + security decision, not an agent guess.
- **Affected components:** migration 0019 policy; website calendar-view + dashboard-view; desktop follow-up-call creation path (should staff be warned the event may be parent-visible?).
- **Blocked:** nothing hard — but any parent-calendar task must resolve this first.
- **Required to resolve:** product decision (which kinds are parent-visible), then a policy migration.

---

## UNKNOWN-022 — The 4 UPLOAD-104-era orphaned binaries in the `student-documents` bucket: recover, delete, or leave as forensic residue?

- **Question:** The bucket carries 4 objects with NO `student_documents` row and NO `documents_json` entry (their row-insert 403'd while the storage upload succeeded — the UPLOAD-104 era). Should they become document rows now that the metadata layer is unified (SYNC-110/T-372)?
- **Evidence:** live census (70th session, 2026-09-14): 6 objects total — `birth_certificate-1789339995946.png`, `birth_certificate-1789340019994.png`, `birth_certificate-1789340134747.png` (3× the SAME 3 029 615-byte PNG re-uploaded while the flow was broken), `id_photo-1789341401507.jpeg` (104 115 bytes — the SAME size as the SUCCESSFUL `birth_certificate-1789341527070.jpeg` row 2 minutes later). Each orphan corresponds to a file the owner EVENTUALLY re-uploaded successfully.
- **Why it matters:** auto-recovering them (kind parsed from the path prefix, file_name from the path tail) would mint DUPLICATE document rows for files that are already represented — the owner would see 4 extra documents. Deleting them loses nothing (the same files exist as successful rows) but destroys the forensic trail of the failed attempts. Leaving them documents the UPLOAD-104 era honestly but keeps 3 MB×3 of dead bytes.
- **Affected components:** `student-documents` bucket only; no client reads the orphans (every list is table-driven).
- **Blocked:** nothing hard — an owner decision (default: leave as forensic residue until the owner says otherwise).
- **Required to resolve:** owner choice between (a) recover as rows (accepting duplicates), (b) delete the 4 objects (service-key storage API — the `storage.buckets` SQL-delete guard doesn't apply to objects), (c) leave as residue.

---

## Resolved unknowns

- **UNKNOWN-005 (chat product scope)** — resolved 2026-08-31, 14th session: chat is a committed
  cross-platform feature (owner instruction). Decision recorded in ADR-008; backend migration
  0061 applied live (verify_t-098 15/15); desktop T-099/T-100 and website T-101 landed.
  Unblocked T-037; spawned T-102 (Android chat UI scope gap).

- **UNKNOWN-0XX (T-401, 2026-09-22): Gestion & Économie spécialités.** The
  Algerian 3AS Gestion & Économie filière has spécialité subdivisions in some
  classifications (sciences économiques / sciences de gestion — the BAC series
  naming). The school's actual practice is UNCONFIRMED; the 0107 catalog seeds
  only the well-established génie spécialités under Technique Mathématique. The
  catalog is data: the school adds the rows when confirmed (the desktop UI
  already renders any spécialité the catalog carries). Do not seed unconfirmed
  streams — AGENTS.md §15 rule 2 (never guess business rules).


## UNKNOWN-024 — Should a student-bound portal account see the FAMILY's financial surfaces? (T-413, 2026-09-26, 97th session)

The T-413 student-bound portal resolution deliberately scopes a student login to: their own student row (self-scoped childrenList) + the family row (the context header, via `parents_student_sees_own`). The FINANCIAL rows (installments/payments/ledger) remain parent-role-gated (0019) — a student sees honest empty financial tabs, while the parent's own portal owns the billing surfaces.

This is the safe default (the parents are the billing entity per plan §04), but the owner may want students to see the family's installments (e.g., teenage students checking their own tranche status). That would require extending the installments/payments/ledger SELECT policies with the student-self path (the is_own_parent_via_student pattern) — an owner decision, not an assumption. Registered during T-413; blocked on the owner's word.


## UNKNOWN-025 — The payroll-calendar convention: should INTERIOR disbursement gaps surface as missed payrolls? (T-412 second round / WORKFORCE-506, 2026-09-26, 98th session)

The T-412 overdue carry-over (financial-rules §16 / INV-17c) surfaces the TRAILING gap — months without `salary_payments` rows between the last PRE-current recorded period and the current period (the WORKFORCE-506 repair). INTERIOR gaps — months without rows BETWEEN two older recorded periods (e.g. rows exist for 2026-05 and 2026-09 but not 2026-06..08) — deliberately do NOT surface.

The conservative choice is intentional: distinguishing "no payroll was due that month" (e.g. a school that does not pay salaries in July/August) from "payroll was missed but never recorded" requires the school's payroll-calendar convention, which the repository does not document. Surfacing every interior gap by default could fabricate false funding requirements for legitimately payroll-free summer months.

**The owner should decide:** (a) payroll runs 12 months a year → interior gaps should surface as overdue (a one-line engine change + tests); (b) payroll runs on a school calendar (e.g. September–June) → the engine needs the no-payroll month set (a documented convention, potentially a `system_settings` key) before surfacing interior gaps; (c) leave conservative (the current state). Registered during the T-412 second round; blocked on the owner's word.

Related: UNKNOWN-020's sibling class (`on_leave` staff in the eligibility basis — financial-rules §16.1's standing note) is the OTHER payroll-basis owner decision pending since the 96th session.

## UNKNOWN-026 — The cold-cache backup boundary: should a Supabase-mode runBackup WAIT for the repository caches to seed? (T-415, 2026-09-26, 99th session)

The Supabase repositories' reactive caches seed asynchronously on first `observe()` (fire-and-forget). A backup taken on a cold app — before any screen subscribed — snapshots empty collections. The archive's metadata counts honestly expose that (the Settings list + inspectArchive show 0 — the detection surface, pinned by the metadata-fidelity tests), but the honest question for the owner: should runBackup (a) pre-warm and AWAIT the seeds (needs a `whenSeeded()` surface on the shared repositories — 8 classes), (b) snapshot a fresh server read instead of the caches (a bigger re-architecture of snapshotState), or (c) keep the current documented boundary (backups are of the app's current data view; take one after the app loaded)? Until decided, the boundary is documented in the SupabaseBackupRepository header + the T-415 registry entry.

## UNKNOWN-027 — The Supabase-mode restore semantics: restore rehydrates the OFFLINE operating layer (T-300's design) — should a full server rehydration path exist for Supabase mode? (T-415, 2026-09-26, 99th session)

Per T-300, `restore()` applies the snapshot into the offline operating mode (the mock layer) and arms staging — post-restore mutations flow to the server through the sync queue. In Supabase mode the app's screens read the Supabase repositories' caches, so a restored snapshot is not what the UI shows until the data flows back through sync. The full server-side rehydration path EXISTS as the Excel-import restore (t-364/t-366, IMPORT-106 — the atomic empty-DB restore). The owner decision: (a) keep the two paths separate (local/offline restore for disaster recovery + the Excel path for server rebuilds — the current state, documented), or (b) unify (a Supabase-mode restore re-imports the whole snapshot through the canonical RPCs — a significant new surface with idempotency requirements the Excel path already solved).

## UNKNOWN-028 — The unregistered live migration 0118 + the live-schema divergence: who owns reconciling the repo's migration chain with the live database? (T-415 live discoveries, 2026-09-26, 99th session)

The live `supabase_migrations.schema_migrations` carries **0118 / purge_student_parent_domain** with NO corresponding file in the repository (the §15.14 unregistered-patch class — applied by an off-repo actor), and **migration 0007's `receipts` table is ABSENT live** (only `pending_receipts` exists) — the live database was not built by replaying the file chain verbatim. Per §57c the live schema is the authority (introspect; read the live registry for the next free number — it is **0120** after this session's 0119). The owner decision: audit + document 0118's content and the receipts divergence (a backfill file? a live-schema census doc?), or accept the divergence permanently with the introspection rule as the guard.

## UNKNOWN-029 — The FI (frais d'inscription) semantics at re-enrollment: per-student-per-year or per-family-per-year? (T-439 / BUSINESS-110, 2026-09-29, 118th session)

The T-439 audit found the three billing paths DIVERGE on the registration fee: (1) the WORKBOOK charges FI per student (each student's TOTAL CREANCE includes it — the T-425 official model books FI as a per-student tranche-0 fee row on the import path); (2) the WIZARD (`register_family_batch`, unchanged since T-397) persists ONE flat `pricingConfig.registrationFee` LEDGER entry per family (`reg-<parentCode>-fee`); (3) the RE-ENROLLMENT path (T-437) reuses the batch shape — so the family-keyed `re-<year>-<parentCode>-fee` source id means re-enrolling a SECOND sibling through the per-student modal silently DROPS that child's FI (`ON CONFLICT DO NOTHING`), while the modal's devis (computeBilling) SHOWS a per-child, per-grade FI. At most one flat FI lands regardless of how many children are re-enrolled; the shown and persisted amounts disagree for every multi-child family.

**The owner should decide:** (a) FI is per-student-per-year (the workbook's apparent model — every enrolled child pays it) → the re-enrollment builder mints per-student-year FI source ids AND the devis shows per-child FI (consistent — but the wizard's legacy family-FI rows remain a historical divergence to document); or (b) FI is per-family-per-year (the wizard's model) → the modal's devis must show the family-level FI ONCE (a shown-vs-persisted repair on computeBilling's per-grade FI) and the sibling drop becomes correct behavior to disclose; or (c) the school uses both conventions in practice (a per-case toggle).

Until decided: BUSINESS-110 stays OPEN with the engineering fixes staged behind the ruling (the per-student-year ids OR the once-per-family devis; the FI account_id alignment to the batch convention [fn_re_enroll_student stamps every ledger row with the student id — the FI's null student_ref is ignored]; the existing-obligations guard against the wizard×re-enroll double-billing window; the batch path's year stamping). Registered during the T-439 audit (the 38-commit review of T-434..T-438).

## UNKNOWN-030 — RESOLVED (2026-10-04, 140th session — T-482 / ADR-034): option (a), the server-side auto-tracking design, delivered by the owner's session mandate

The mock layer auto-appends Relevé entries when a teacher enters grades / pushes homework / submits roll call (`auto-releve.ts` — vault §09.06's "AUTOMATED operational activity ledger per teacher"). The canonical `releve_entries` contract makes that impossible as-written: RLS allows INSERT only for super_admin/financial_officer/support_staff/manager (0019), and the `prevent_self_releve_entry` trigger (0009) raises whenever `recorded_by == personnel.user_id` — a teacher's own auto-entry fires the trigger by construction, and there is no system/principal identity that holds the recorder role. The desktop Supabase-mode teacher ledger therefore shows admin-recorded entries only (the honest state after T-481's port); the mock's auto entries are mock-mode-only.

**The owner should decide:** (a) auto-tracking is wanted server-side → a canonical design is needed (a SECURITY DEFINER recorder path, an exempted auto entry kind, or a role-widened RLS with the trigger scoped to manual rows only) — an ADR + migration, not a client patch; (b) the §09.05 admin-recorded model stands → the auto-releve mock helpers should be retired entirely (and the ReleveTab copy must never claim automatic entries); or (c) defer. Registered during T-477's Personnel-page audit; T-481's port deliberately does NOT touch the server contract.

**RESOLVED — option (a), delivered (T-482 / ADR-034 / migration 0141, live-applied + verified 9/9):** the owner's 140th-session mandate ("read the full audit and fix what was listed in this audit", delivered with the full infrastructure token set) supplied the ruling the question waited for. The design: an exempted auto entry kind (`entry_source` 'manual'|'auto' + `auto_kind` 'grade_entry'|'homework_push'|'roll_call', CHECK-coupled), the `prevent_self_releve_entry` trigger re-scoped to manual rows (the §09.05 ban PRESERVED for manual entries — the live verify's C5 proves the raise still fires), and the canonical `record_auto_releve_entry` SECURITY DEFINER RPC (resolves the caller's own personnel row; kind-whitelisted; tenant-gated; granted to authenticated). The desktop's three classroom write paths call it as a fail-safe side effect (the T-314 pattern — a releve failure never breaks the grade/roll-call/homework write). The residual fabrication risk (a teacher calling the RPC directly) is accepted and documented in ADR-034's reasoning — auto rows are kind-tagged, append-only, non-payroll, and carry recorded_by for forensics. Full evidence: docs/decisions/ADR-034-auto-releve-server-recorded-entries.md + verify_t-482.sql (9/9 LIVE) + the supabase-auto-releve suite (11 tests).

## UNKNOWN-031 — OPEN (2026-11-22, Session 45 — E2.6 / BUG-027's prescolaire sub-item): the AcademicLevel taxonomy has no prescolaire level, so the registration wizard cannot enroll maternelle children

The wizard's step 2 (step2-students.tsx) offers primaire / CEM / lycée — the `AcademicLevel` union (`"primaire" | "cem" | "lycee"`, student.ts:24) has NO prescolaire value. Yet the domain carries prescolaire GRADES (`prescolaire_1`, `prescolaire_2` in the GradeLevel union — and the pricing matrices price MS/GS rows: the E2.3 census's "MS −23 000 / GS −3 000" conservation deltas). The only existing path is `gradeLevelFromLevelYear("primaire", year ≤ 0) → "prescolaire_2"` — a best-effort LEGACY-data fallback (its own docstring), unreachable from the wizard (the year dropdown starts at 1) and unable to produce `prescolaire_1`.

**The owner should decide:** (a) extend `AcademicLevel` with `"prescolaire"` (2 years) — a domain evolution rippling through every `Record<AcademicLevel, …>` map, `LEVEL_YEARS`, `gradeLevelFromLevelYear`, class-level filters, and the per-level pricing surfaces (the tsc-exhaustive pattern would surface each site), then add the wizard option; or (b) prescolaire enrollment happens OUTSIDE this wizard (a dedicated maternelle flow or admin entry) and step 2's copy should SAY so explicitly; or (c) prescolaire students are represented as primaire year-0 legacy rows deliberately (then the fallback deserves a first-class label, not "best-effort").

Until decided: the wizard stays at three levels; the BUG-027 copy fixes (the −5 % early-payment rate, the dynamic transport-destination count, the derived RBAC header counts) are delivered WITHOUT the level taxonomy change — a copy fix must not silently evolve the domain model. The other BUG-027 sub-item ("Messager interne" label + silent no-op) is GONE at HEAD — no such label exists in the tree (stale finding, closed by verification).

## UNKNOWN-032 — OPEN (2026-11-23, Session 51 — T-617): admin1/2/3@elimtiyaz.dz are super_admin accounts whose passwords nobody holds — re-password them, or retire them?

The owner lost the T-616 passwords; T-617 issued the replacement set `admin4/5/6@elimtiyaz.dz`. The three earlier accounts still exist on gvuvibcsfjhwcjikgxql as ACTIVE super_admin (profiles `664b5981-…` / `8552e09e-…` / `7c1d340d-…`, none banned, only admin1 ever signed in). Their passwords were random 100+-bit values that existed only in the recycled sandbox, so the practical risk of misuse is low — but they are standing keys to the whole tenant that no one can use or audit. §15.111(a) forbids any agent from touching them without the owner's explicit directive.

**The owner should decide:** (a) re-password them to new known values (an agent CAN do this on a one-line directive — the admin API's user-update path; the RBAC rows stay untouched); or (b) retire them (revoke the role assignments + ban the auth users — an auditable, reversible operation); or (c) leave them exactly as they are.

Until decided: all three stay frozen and untouched (§15.111a); `admin@elimtiyaz.dz` (the T-614 apply account of record) is under the same protection, and whether the owner still holds ITS password is not known to the agent — it was never tested, deliberately (a failed attempt could trip the profile's lockout counter on a frozen account).

## UNKNOWN-033 — OPEN (2026-11-23, Session 51 — T-617, discovered during the credentials work): `docs/operations/credentials.md` commits a PLAINTEXT admin password — and the repository is publicly readable

The credentials sheet's own header says "this file lives in the (private) hub repository", but the repository was cloned anonymously in a fresh sandbox (no credential helper, no token — `git ls-remote`/`git clone` over plain HTTPS succeed), and the sheet's §1 table carries the owner-pinned `admin@elimtiyaz.dz` password in clear text (plus public client identifiers). The exposed password is the OLD project's owner-pinned value (a 2026-09-10 directive that was never rotated).

**Why it matters now:** if that same value was reused for `admin@elimtiyaz.dz` on the NEW project (a super_admin account of record), the live system's top credential is public. The agent did NOT test it — see UNKNOWN-032's last paragraph for why.

**The owner should decide:** (a) remove the plaintext value from the sheet (replace it with a pointer to wherever the owner keeps it) and rewrite the header to match the repository's real visibility; (b) make the repository private; (c) both. If the value was reused on the new project, change that password regardless of (a)/(b).

Until decided: no agent writes any password into any repository file (already the rule — §15.14-14, §15.111a); T-617's sheet follows it.

## SCHED-115 residual — should input violations ALSO scope to the regenerated classes in single-class mode? (registered 2026-11-29, Session 65)

When `regenerateClassIds` is set, Gate 1's placement math (class capacity / teacher load / room fit / room pools / block fit) now covers ONLY the regenerated classes' remainder (commit 7253d35). The input-violation checks (`teacher_missing`, `curriculum_missing`, `room_missing`, `weekly_hours_not_representable`) were deliberately left UNSCOPED: every persisted version is a complete school snapshot and Gate 3 validates the FULL requirement set either way, so a broken curriculum anywhere in the year blocks the run with a precise early reason.

The open design question: a single-class regeneration whose OTHER class (not being regenerated) has, e.g., an unassigned teacher is currently refused at Gate 1 even though the run itself would place nothing for that class and Gate 3 would accept its carried coverage. Blocking is arguably the right clerk experience (the curriculum is broken and the clerk is told exactly where); allowing would hide data drift. **The owner should decide** whether non-regenerated classes' input violations should warn-but-allow or keep refusing. Until decided, the conservative refusal stays (current behavior; all gates fail-closed).

## The 0001 teacher grants vs T-234 — a pre-existing server-wider-than-desktop divergence 0011 deliberately does NOT touch (registered 2026-11-30, Session 69 / ARCH-054)

While executing ADR-040's persona matrix, the pre-0011 snapshot showed the 0001 default matrix grants the TEACHER `view_roster` and `view_academics` directly — canonical desktop codes the desktop's `DEFAULT_ROLE_PERMISSIONS[Teacher]` deliberately WITTHOLDS (T-234/RBAC-300: the CRM/Élèves and Pédagogie module-entry locks; teachers exercise rosters per-class inside their Personnel workspace). Since the Supabase-mode session derives from `current_user_permissions()` (BUG-017/T-588), this means the teacher's CRM module is ALREADY unlocked in Supabase mode today — a pre-existing divergence between the server default matrix and the desktop defaults, in the OPPOSITE direction from the legacy-vocabulary incoherence ARCH-054 just closed. Migration 0011's ADR-scoped scope is the LEGACY vocabulary only (it neither adds nor removes canonical grants), so the divergence stands. Owner decision needed: (a) deny `view_roster`/`view_academics` to the teacher through the RBAC editor (an explicit, visible override — reversible), or (b) schedule a default-matrix alignment task (a dedicated migration re-seeding the non-super_admin role defaults from `DEFAULT_ROLE_PERMISSIONS` — the same class of change the T-588 scope fence deferred). Recorded per ADR-040 rule 8: never silently widened, never silently narrowed.

## The DZD-vs-DA money-suffix convention — one suffix everywhere, or keep the contextual split? (registered 2026-11-30, Session 70 / T-613 §16.2.5)

**Context:** the §16.2.5 locale unification (Session-70 task 5) unified the FORMATTING (one canonical scrubbed path — `formatDzdPlain` + the §15.3 scrub) but deliberately preserved the family's « DA » suffix convention on the analytics/console surfaces while the canonical `formatDzd` emits « DZD » (T-586's BUG-057 unification: "ONE ' DZD'"). The task card's own contract names this a LABELING decision, not a formatting defect: the inspector/console KPI cards (« Total payé 100 000 DA », « Créance 365 000 DA (45j) ») and the presets' titles use DA; the canonical financial surfaces use DZD.

**The question for the owner:** should the whole application speak ONE money suffix (« DZD » or « DA »), or is the current contextual split (DA in the clerk-facing analytics prose, DZD in the canonical financial statements/receipts) intentional? A one-suffix sweep would touch the rendered labels only (the §16.2.5 registered preservation set) — the formatting path is already unified and pinned.

**Default while undecided:** the split stands (byte-stable; pinned by the t-613 suites' preserved-label assertions).


## Session 76 — original financial evidence still required for source adjudication

The complete isolated-workbook Auditor census distinguishes proof from suspicion. BENHASSEL old row110 and BENADOUDA new row647 contain a 400000 term in their original quote formulas; OUAGED new row954 contains 2650000 before discount. The source values are real, but correct negotiated terms versus source typo is not established. HEROUA rows770/771 and KHALEF rows1065/1090 carry conflicting values and need historical identity/payment evidence. BERDAI row840 has a confirmed source arithmetic/reference mismatch (-92000 DZD); this alone does not authorize replacing its registered debt or establish money lost. TASLGHOUA's394000 is documented carried debt, but its original year is not established. Do not invent agreements, merge payments, or rewrite financial records. See Session76 per-row evidence. These questions do not block the read-only AUDIT-512/513 repairs.


## Local Auth/REST runtime capacity — OPEN (Session82 / TEST-511)

The8GiB overlay with3.8GiB free cannot unpack the minimal Supabase CLI stack under the managed VFS daemon. No exact minimum has been certified. Needed: a runtime with sufficient image-layer/storage capacity, then successful health checks for PostgreSQL/Auth/PostgREST/Storage/Realtime. No supported disk-resize field is available in the current environment-change tool. This blocks T-612/T-613’s actual authenticated gate only; do not treat mocked-card/PGlite coverage as equivalent. Production accounts, remote configuration, RLS and all migration bytes remain untouched.

# Session 98 · 2026-12-14 · T-661 IN_PROGRESS

47d0730 and 1a840e7 preserve identities once financial writes start. 94018a5 refines two Excel review tables. [Loopback job 151294923640](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49181406349/job/151294923640) on 47d0730 confirmed recovery after 500 installments. All four other SQL signatures survived. A fresh same-account workstation and second retry both matched all five control signatures including 5,956 installments. The job FAILED the separate two-writer first import. Payment, ledger and installment POSTs hit 23505 with 2,000/5,956 installments. Other signatures matched. No proof of permanent loss or parent creation failure.

Local SQL passed 12 workbook checks including 634/634 origins, 13 expanded variants and reschedule/settle/rollback. SQL/Desktop/Website matched 25 sampled families. Both builds passed. See session-98-report.md for exact commands, earlier failures and limits. No online testing.

Next inspect [94018a5 CI](https://github.com/Vtheonly/AgentGithubUplaod/actions/runs/49181726787) including narrow preview and offline suite. Implement tenant-scoped database admission with a distinct attempt per workstation and stale-write fencing, revalidate after admission, test safe rejection and retry, concurrent ordinary edits and queued replay. Keep the strict race gate. T-659 wider visual and packaged checks, T-660 historical selection and TEST-511 remain open.

# Session 99 · 2026-12-14 · T-661 TESTED · T-660 and T-659 IN_PROGRESS

8d86665 adds migration 0015 tenant admission, scoped writer tokens and revalidation. Local Supabase job 151313967102 passed one winner, explicit refusal without business mutations, fresh retry and interrupted recovery with all five SQL signatures. Native PostgreSQL passed 5 competing same-account clients, 634 origins, 25 sampled Website/Desktop families and 13 expanded variants. d94bd92 adds ledger amount recheck and defers queue drain until release. 303e5ad stops dependent writes on errors. Browser job 151319023708 repeated the acceptance successfully on that revision. Native PostgreSQL passed all 14 controls and the 48360f5 expiry and cross-tenant probe.

707d203 improves two custom finance tables. Windows ASAR login form passed job 151316608660 at d78680b. 015f18f enables historical inspection in both grids, with unchanged database totals. Posting stays blocked until year-specific ledger and payment identities can be migrated safely. No production deployment.

Next test lease expiry with divergent imports and queued edits. See Investigation Archive/Handoffs/handoff-session-99.md and Session Reports/session-99-report.md.

## Session 102 · unresolved evidence

1. Keep historical posting closed until unassigned receipts can be resolved with independent evidence. Prove there are no changes to current enrollments, contact data, installments or assignments when posting an older file. Verify mixed-version clients before rollout.
2. An offline workbook without a server revision requires a fresh preview after admission. Test explicit reconciliation of the old queue after restore. Do not silently drain or delete the rejected entries. Verify recovery across multiple committed batches.
3. Check parent language and student edits in two authenticated packaged windows including restart. Verify portal authorization with independent tenants. The cache isolation tests do not establish database isolation.
4. Obtain the institution-approved year-specific pricing catalogue and review both unusual source quotes and the 137 date warnings. Do not amend balances from a price comparison alone.
