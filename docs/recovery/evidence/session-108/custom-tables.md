# T-659 · Desktop custom table inspection

46 literal table tags in 38 feature files at the Session 108 keyboard patch. Paths are relative to elimtiyaz-desktop. The preceding 650 characters were checked for tabIndex and overflow. This heuristic locates candidates only. It cannot establish tab order, custom ARIA grids or runtime reachability. Re-run after layout changes.

Start with the details modal and promotion views. Keep T-536's single vertical scroll surface. At 800 and 1024 verify focus, horizontal access to the last action, amount readability, no page overflow and return after closing detail. Use aggregate evidence only. Payment and receipt journeys are separately covered by the packaged smoke test.

| Source | Line | Static observation |
|---|---:|---|
| `src/features/academics/class-grades-tab.tsx` | 179 | Overflow only |
| `src/features/academics/class-subjects-tab.tsx` | 227 | Overflow only |
| `src/features/academics/class-subjects-tab.tsx` | 254 | Overflow only |
| `src/features/academics/grade-entry-screen.tsx` | 564 | Overflow only |
| `src/features/academics/placement/class-placement-studio-modal.tsx` | 514 | Overflow only |
| `src/features/academics/promotion-cycles/promotion-class-review-modal.tsx` | 270 | Overflow only |
| `src/features/academics/promotion-cycles/promotion-cycle-detail.tsx` | 217 | Inspect parent layout |
| `src/features/academics/promotion-cycles/promotion-cycles-tab.tsx` | 179 | Inspect parent layout |
| `src/features/academics/students-directory-tab.tsx` | 283 | Overflow only |
| `src/features/academics/subject-configurations-panel.tsx` | 250 | Overflow only |
| `src/features/academics/timetable/timetable-grid.tsx` | 234 | Overflow only |
| `src/features/academics/timetable/timetable-tab.tsx` | 1133 | Overflow only |
| `src/features/crm/excel-import-modal.tsx` | 1072 | Focus marker nearby |
| `src/features/crm/excel-import-modal.tsx` | 1130 | Focus marker nearby |
| `src/features/crm/student-detail/academic-tab.tsx` | 365 | Focus marker nearby |
| `src/features/crm/student-detail/academic-tab.tsx` | 552 | Focus marker nearby |
| `src/features/dashboard/components/analytics/aging-composition-card.tsx` | 111 | Focus marker nearby |
| `src/features/dashboard/components/analytics/data-inspector-core.tsx` | 657 | Overflow only |
| `src/features/dashboard/components/analytics/family-concentration-card.tsx` | 115 | Focus marker nearby |
| `src/features/dashboard/components/analytics/operational-query-console.tsx` | 863 | Focus marker nearby |
| `src/features/dashboard/components/analytics/operational-query-console.tsx` | 1296 | Focus marker nearby |
| `src/features/dashboard/components/analytics/pivot-matrix-card.tsx` | 125 | Focus marker nearby |
| `src/features/dashboard/components/recovery-funnel-card.tsx` | 671 | Focus marker nearby |
| `src/features/dashboard/see-details-modal.tsx` | 465 | Inspect parent layout |
| `src/features/dashboard/see-details-modal.tsx` | 732 | Inspect parent layout |
| `src/features/dashboard/see-details-modal.tsx` | 799 | Inspect parent layout |
| `src/features/financials/cross-service-matrix.tsx` | 43 | Focus marker nearby |
| `src/features/financials/financial-query-console.tsx` | 291 | Focus marker nearby |
| `src/features/financials/webhook-diagnostics-card.tsx` | 626 | Focus marker nearby |
| `src/features/personnel/management/expense-review-section.tsx` | 207 | Overflow only |
| `src/features/personnel/management/expense-review-section.tsx` | 343 | Overflow only |
| `src/features/personnel/management/payroll-management.tsx` | 420 | Overflow only |
| `src/features/personnel/management/requests-management.tsx` | 290 | Overflow only |
| `src/features/personnel/management/staff-attendance-center.tsx` | 472 | Overflow only |
| `src/features/personnel/management/upcoming-payroll-payments.tsx` | 165 | Overflow only |
| `src/features/personnel/management/upcoming-payroll-payments.tsx` | 387 | Overflow only |
| `src/features/personnel/workflow-monitor-tab.tsx` | 60 | Overflow only |
| `src/features/settings/accounts-tab.tsx` | 284 | Overflow only |
| `src/features/settings/audit-log-tab.tsx` | 577 | Overflow only |
| `src/features/settings/backup-tab.tsx` | 1020 | Overflow only |
| `src/features/settings/danger-zone-card.tsx` | 108 | Overflow only |
| `src/features/settings/pricing/pricing-year-config-bar.tsx` | 261 | Focus marker nearby |
| `src/features/settings/pricing/tuition-card.tsx` | 123 | Focus marker nearby |
| `src/features/settings/rbac-matrix-editor.tsx` | 333 | Overflow only |
| `src/features/settings/sync-tab.tsx` | 315 | Overflow only |
| `src/features/workflow/workflow-page.tsx` | 745 | Overflow only |
