# Session 63 — remove rejected lettermark and auth outer frame

2026-11-29. Clean synced main hub b3cc3a0 / Website f6061db. Existing T-530/T-531/T-589 continuation, owner directive. Session62 accepted particle surface/placeholder refinement stays intact. Registry and next-task updated before source.

Inventory/plan: remove Desktop login/sidebar blue EI blocks and no residual empty tile; maintain visible school name and collapsed navigation controls. Remove auth enclosing border/shadow, retain proportion/tonal grouping and input focus affordances. Native Desktop png/ico still show gold EI: replace derived packaging icons with the existing pictogram, leave both canonical intro-logo files byte-identical. Website PWA/favicon are graduation-cap assets, not EI, so retain. Both particle wrappers and Desktop splash retry a programmatic EI fallback on image failure: stop that production fallback, let existing static pictogram/text provide graceful identity; shared engine API/physics remain untouched. No auth/data/SQL changes.

Acceptance: no EI letter tile or native EI icon; missing asset does not resurrect letters; responsive light/dark login has no enclosing outline/shadow and no unused brand spacing; expanded/collapsed sidebar navigation remains usable; existing mark, reduced-motion, timing and field readability preserved. Rendered proof, focused regressions, types/lint/build and final census to follow. Packaged Windows signoff remains a manual gap.

## First implementation increment

Source updated: Desktop login/sidebar initials removed; enclosing Desktop login border/shadow removed; collapsed sidebar has no empty brand placeholder. Native png/ico now derive from the existing pictogram (original intro-logo files untouched). Both app wrappers and Desktop splash stop on an image-load error instead of retrying the historical letter monogram; static identity/timers remain. Portal login uses tonal split without brand divider, canvas ring or card outline/shadow. Shared engine unchanged.

RED: two Desktop and one Website missing-image regressions failed before the change because initialize retried a monogram. GREEN: Desktop auth/startup/primitives 38/38; Website particle/identity/polish 58/58; both renderer typechecks exit0. Two old Website source assertions explicitly required the divider/glow; updated only those to the owner-requested borderless contract, preserving all behavior/brand/navigation pins. Actual rendered matrix and final full gates are underway; no completion claim yet.
