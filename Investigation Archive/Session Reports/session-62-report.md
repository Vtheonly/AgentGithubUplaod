# Session 62 — startup/login cohesion and placeholder clarity

Date: 2026-11-29. Clean main: hub867566b / Website d0bbc699. Existing task continuation T-530/T-531/T-589 (UI-344/UI-345/UI-352). Read rules, task contracts and current implementation before edits.

Root findings: both particle wrappers and Desktop splash paint rgba(36,37,38,.22) every frame; the splash also overlays a fixed charcoal gradient, ignoring light/custom surfaces. Desktop login has two strong bordered containers under the intentional T-546 slate border contract. Placeholders use the same muted text as ordinary secondary content; the password’s sample dots also imitate a filled field. Keep global strengthened borders elsewhere, exact logo bytes/engine parity/physics, splash timing/dismissal, authentication and workflows. Refine presentation only, using active surfaces and existing components.

Acceptance: coherent startup/login in light/dark, no opaque charcoal box on light, recognizable same brand mark and reduced-motion/static fallback; restrained auth divisions; placeholder visibly distinct from typed text, readable and keyboard focus clear; no auth/timing/data changes. Rendered evidence and exact commands will follow. No financial tests against remote projects.
