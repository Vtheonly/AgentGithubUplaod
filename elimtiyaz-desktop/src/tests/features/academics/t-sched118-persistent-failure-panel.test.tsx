// ============================================================================
// FILE: src/tests/features/academics/t-sched118-persistent-failure-panel.test.tsx
// ============================================================================
/**
 * SCHED-118 (Session-68, the Session-64 lane's "persistent structured
 * issue/correction surface" increment) — a refused timetable generation
 * leaves the canonical Gate-1/Gate-2 reasons in a PERSISTENT, dismissible
 * panel with correction routes, instead of the transient wall-of-text
 * toast.
 *
 * The pinned contract:
 *   A. PANEL — a refused generation renders « Dernière génération refusée »
 *      with the canonical headline + every numbered reason verbatim (plain
 *      French, real names, no raw ids), and the toast becomes the SHORT
 *      POINTER (title + reason count → the panel), no longer the full
 *      message.
 *   B. PERSISTENCE — the panel survives a sub-tab switch (the SCHED-114
 *      owner symptom: the reasons vanished with the toast).
 *   C. SUCCESS CLEARS — the next successful generation removes the panel.
 *   D. DISMISS — the Fermer button removes the panel.
 *   E. ROUTES — the correction routes derive from the SAME canonical
 *      preparation summary: « Gérer les salles » when no active room
 *      exists (routes to the Salles sub-tab), « Ouvrir la configuration »
 *      when the year has no grid (routes to the Configuration sub-tab),
 *      and « Préparer les classes (N à compléter) » when classes are not
 *      ready (routes through the onOpenClasses callback).
 *   F. PRESERVED — the SCHED-115 toast-title distinction stays: a Gate-1
 *      refusal toasts « Génération impossible », a Gate-2 refusal toasts
 *      « Génération incomplète » (green before AND after by design).
 *
 * Run:
 *   npx vitest run src/tests/features/academics/t-sched118-persistent-failure-panel.test.tsx
 */

import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";

import "../../../i18n/i18n";
import { ensureRadixJsdomCompat } from "../../_helpers/radix-mouse";
import {
  RepositoryProvider,
  type Repositories,
} from "../../../app/providers/repository-provider";
import { AuthProvider } from "../../../app/providers/auth-provider";
import { ToastProvider } from "../../../app/providers/toast-provider";
import { SubjectBehavior } from "../../../infrastructure/mock/subject-behavior";
import { ToastViewport } from "../../../shared/layout/toast-viewport";
import { Ok, Err } from "../../../core/result";
import type {
  AcademicClass,
  AcademicYear,
  ClassSubject,
  Subject,
} from "../../../domain/model/academic";
import type {
  Room,
  TimetableConfiguration,
  TimetableVersion,
} from "../../../domain/model/timetable";
import { TimetableTab } from "../../../features/academics/timetable/timetable-tab";

/* ── Fixtures ─────────────────────────────────────────────────────────── */

const TENANT = "00000000-0000-0000-0000-000000000001";
const SESSION_KEY = "el-imtiyaz.session";

function seedSession(): void {
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      userId: "user-sched118",
      tenantId: TENANT,
      email: "agent@elimtiyaz.dz",
      displayName: "Agent SCHED-118",
      avatarUrl: null,
      role: "super_admin",
      permissions: ["manage_school_years"],
      accessToken: "test-access-token",
      refreshToken: null,
      expiresAt: Date.now() + 3600_000,
      locale: "fr",
    }),
  );
}

const YEAR: AcademicYear = {
  id: "year-1",
  tenantId: TENANT,
  code: "2026-2027",
  label: "Année 2026-2027",
  startDate: "2026-09-01",
  endDate: "2027-06-30",
  termStructure: "trimester",
  isCurrent: true,
  isArchived: false,
} as AcademicYear;

function makeClass(over: Partial<AcademicClass> = {}): AcademicClass {
  return {
    id: "cls-a",
    tenantId: TENANT,
    academicYearId: "year-1",
    academicLevelId: "lvl-4am",
    code: "CLS-4AM-A",
    name: "4AM A",
    gradeCode: "4am",
    filiereCode: null,
    specialiteCode: null,
    level: "cem",
    gradeYear: 4,
    section: "A",
    room: null,
    capacity: 30,
    enrolledCount: 24,
    homeroomTeacherId: null,
    homeroomTeacherName: null,
    notes: null,
    academicYear: "2026-2027",
    isActive: true,
    ...over,
  } as AcademicClass;
}

function makeSubject(over: Partial<Subject> = {}): Subject {
  return {
    id: "sub-math",
    tenantId: TENANT,
    code: "MATH",
    name: "Mathématiques",
    nameAr: null,
    cycle: null,
    level: "cem",
    coefficient: 3,
    passingGrade: 10,
    isExtracurricular: false,
    isActive: true,
    teacherId: null,
    teacherName: null,
    academicYearId: "year-1",
    academicYearCode: "2026-2027",
    ...over,
  } as Subject;
}

function makeAssignment(over: Partial<ClassSubject> = {}): ClassSubject {
  return {
    id: "cs-1",
    classId: "cls-a",
    subjectId: "sub-math",
    teacherId: "per-1",
    teacherName: "Sarah Amrani",
    weeklyHours: 5,
    coefficient: 4,
    consecutivePeriods: 1,
    requiredRoomType: null,
    ...over,
  } as ClassSubject;
}

const GRID: TimetableConfiguration = {
  id: "cfg-grid",
  tenantId: TENANT,
  academicYearId: "year-1",
  label: "Grille 60 min",
  schoolDays: ["sunday", "monday", "tuesday", "wednesday", "thursday"],
  periods: [
    { index: 1, label: "S1", startMinutes: 8 * 60, endMinutes: 9 * 60 },
    { index: 2, label: "S2", startMinutes: 9 * 60, endMinutes: 10 * 60 },
    { index: 3, label: "S3", startMinutes: 10 * 60, endMinutes: 11 * 60 },
  ],
  breaks: [],
  defaultLessonMinutes: 60,
  maxPeriodsPerDay: 3,
  isActive: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
} as TimetableConfiguration;

const VERSION: TimetableVersion = {
  id: "tv-1",
  tenantId: TENANT,
  academicYearId: "year-1",
  versionNumber: 1,
  status: "draft",
  label: "Essai 1",
  solverId: "ts-greedy-v1",
  solverBuild: "test",
  generationParams: {},
  statistics: { placedPeriods: 10, requiredPeriods: 10 },
  hardViolationCount: 0,
  softViolationCount: 0,
  unplacedCount: 0,
  createdBy: "user-sched118",
  createdByName: "Agent SCHED-118",
  reviewedBy: null,
  reviewedAt: null,
  reviewNote: null,
  approvedBy: null,
  approvedAt: null,
  publishedBy: null,
  publishedAt: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
} as TimetableVersion;

const PERSONNEL: Array<Record<string, unknown>> = [
  {
    id: "per-1",
    firstName: "Sarah",
    lastName: "Amrani",
    staffCategory: "teacher",
    status: "active",
    roleId: "teacher",
  },
];

const GATE1_MESSAGE = [
  "Génération impossible — les contraintes sont mathématiquement irréalisables :",
  "1. Mathématiques — 4AM A : la demande hebdomadaire (5 périodes) dépasse les créneaux disponibles (3).",
  "2. Sciences physiques — 4AM B : aucune salle du type requis (Labo sciences) n'est configurée.",
].join("\n");

const GATE2_MESSAGE = [
  "Génération incomplète — aucune impossibilité mathématique n'a été détectée par l'analyse préalable, mais le solveur n'a pas réussi à produire un emploi du temps complet et sans conflit (limite de la recherche déterministe, pas une preuve d'impossibilité). Essayez un périmètre plus réduit (une seule classe) ou allégez volumes horaires et indisponibilités :",
  "1. Arabe — 3AM A : aucun créneau libre compatible avec l'enseignant Sarah Amrani.",
].join("\n");

/* ── The stub repositories (the t-525 minimal-slot pattern) ───────────── */

interface TabSlotOverrides {
  rooms?: Room[];
  configuration?: TimetableConfiguration | null;
  classes?: AcademicClass[];
  assignments?: ClassSubject[];
  generate?: ReturnType<typeof vi.fn>;
}

function makeTabRepos(over: TabSlotOverrides = {}) {
  const classes = over.classes ?? [makeClass()];
  const assignments = over.assignments ?? [makeAssignment()];
  const rooms = over.rooms ?? [];
  const configuration = over.configuration === undefined ? GRID : over.configuration;
  const generate =
    over.generate ?? vi.fn().mockResolvedValue(Err({ code: "ERR_VALIDATION", message: GATE1_MESSAGE, userMessage: "Données invalides." }));
  const years$ = new SubjectBehavior<AcademicYear[]>([YEAR]);
  const classes$ = new SubjectBehavior<AcademicClass[]>(classes);
  const subjects$ = new SubjectBehavior<Subject[]>([makeSubject()]);
  const assignments$ = new SubjectBehavior<ClassSubject[]>(assignments);
  const personnel$ = new SubjectBehavior<Array<Record<string, unknown>>>(PERSONNEL);
  const rooms$ = new SubjectBehavior<Room[]>(rooms);
  const configuration$ = new SubjectBehavior<TimetableConfiguration | null>(configuration);
  const empty$ = new SubjectBehavior<Array<Record<string, unknown>>>([]);
  return {
    repos: {
      academicYears: { observeAll: () => years$ },
      classes: { observe: () => classes$ },
      subjects: {
        observe: () => subjects$,
        observeAllClassSubjects: () => assignments$,
      },
      personnel: { observe: () => personnel$ },
      timetable: {
        observeConfiguration: () => configuration$,
        observeRooms: () => rooms$,
        observeConstraints: () => empty$,
        observeVersions: () => empty$,
        observePublishedEntries: () => empty$,
        observeEntries: () => empty$,
        generateTimetable: generate,
      },
    } as unknown as Repositories,
    generate,
  };
}

function TestProviders({
  children,
  repositories,
}: {
  children: ReactNode;
  repositories: Repositories;
}) {
  return (
    <RepositoryProvider repositories={repositories}>
      <AuthProvider>
        <ToastProvider>
          {children}
          {/* The app layout's viewport — mounted so the toasts actually
              render (the provider alone keeps them off the DOM). */}
          <ToastViewport />
        </ToastProvider>
      </AuthProvider>
    </RepositoryProvider>
  );
}

async function refuseOnceThenSucceed(
  generate: ReturnType<typeof vi.fn>,
  refusalMessage: string,
): Promise<void> {
  generate.mockResolvedValueOnce(
    Err({ code: "ERR_VALIDATION", message: refusalMessage, userMessage: "Données invalides." }),
  );
}

/* ── Tests ────────────────────────────────────────────────────────────── */

beforeAll(() => {
  ensureRadixJsdomCompat();
  seedSession();
});

afterEach(() => {
  cleanup();
  localStorage.removeItem("toasts.el-imtiyaz");
});

describe("SCHED-118 — the persistent generation-failure panel", () => {
  it("A. renders the canonical headline + every reason in a persistent panel; the toast is the short pointer", async () => {
    const { repos } = makeTabRepos();
    render(
      <TestProviders repositories={repos}>
        <TimetableTab />
      </TestProviders>,
    );
    fireEvent.click(screen.getByText("Générer l'emploi du temps"));

    // The panel: title, reason count, canonical headline, every reason.
    expect(await screen.findByText("Dernière génération refusée")).toBeTruthy();
    expect(
      screen.getByText(
        "Génération impossible — les contraintes sont mathématiquement irréalisables",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(/Mathématiques — 4AM A : la demande hebdomadaire/),
    ).toBeTruthy();
    expect(
      screen.getByText(/Sciences physiques — 4AM B : aucune salle du type requis/),
    ).toBeTruthy();
    expect(screen.getByText("2 raisons")).toBeTruthy();

    // The toast is the SHORT POINTER (title + count → the panel) — the
    // full canonical message no longer lives in the toast.
    expect(screen.getByText(/2 raisons — détail dans le panneau/)).toBeTruthy();
    expect(
      screen.queryByText(GATE1_MESSAGE),
    ).toBeNull();
  });

  it("B. the panel survives a sub-tab switch (the reasons no longer vanish with the toast)", async () => {
    const { repos } = makeTabRepos();
    render(
      <TestProviders repositories={repos}>
        <TimetableTab />
      </TestProviders>,
    );
    fireEvent.click(screen.getByText("Générer l'emploi du temps"));
    expect(await screen.findByText("Dernière génération refusée")).toBeTruthy();

    fireEvent.click(screen.getByText("Essais & publication"));
    expect(screen.getByText("Dernière génération refusée")).toBeTruthy();
    expect(screen.getByText(/Mathématiques — 4AM A/)).toBeTruthy();
  });

  it("C. the next successful generation clears the panel", async () => {
    const generate = vi
      .fn()
      .mockResolvedValueOnce(
        Err({ code: "ERR_VALIDATION", message: GATE1_MESSAGE, userMessage: "Données invalides." }),
      )
      .mockResolvedValue(Ok(VERSION));
    const { repos } = makeTabRepos({ generate });
    render(
      <TestProviders repositories={repos}>
        <TimetableTab />
      </TestProviders>,
    );
    fireEvent.click(screen.getByText("Générer l'emploi du temps"));
    expect(await screen.findByText("Dernière génération refusée")).toBeTruthy();

    fireEvent.click(screen.getByText("Générer l'emploi du temps"));
    await screen.findByText(/Génération terminée/);
    expect(screen.queryByText("Dernière génération refusée")).toBeNull();
  });

  it("D. the Fermer button dismisses the panel", async () => {
    const { repos } = makeTabRepos();
    render(
      <TestProviders repositories={repos}>
        <TimetableTab />
      </TestProviders>,
    );
    fireEvent.click(screen.getByText("Générer l'emploi du temps"));
    expect(await screen.findByText("Dernière génération refusée")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
    expect(screen.queryByText("Dernière génération refusée")).toBeNull();
  });

  it("E1. routes to the Salles sub-tab when no active room exists (the room_missing axis)", async () => {
    const { repos } = makeTabRepos({ rooms: [] });
    render(
      <TestProviders repositories={repos}>
        <TimetableTab />
      </TestProviders>,
    );
    fireEvent.click(screen.getByText("Générer l'emploi du temps"));
    expect(await screen.findByText("Dernière génération refusée")).toBeTruthy();

    fireEvent.click(screen.getByText("Gérer les salles"));
    expect(await screen.findByText(/Aucune salle configurée/)).toBeTruthy();
  });

  it("E2. routes to the Configuration sub-tab when the year has no grid (the configuration axis)", async () => {
    const { repos } = makeTabRepos({ configuration: null });
    render(
      <TestProviders repositories={repos}>
        <TimetableTab />
      </TestProviders>,
    );
    fireEvent.click(screen.getByText("Générer l'emploi du temps"));
    expect(await screen.findByText("Dernière génération refusée")).toBeTruthy();

    fireEvent.click(screen.getByText("Ouvrir la configuration"));
    expect(await screen.findByText("Jours d'école")).toBeTruthy();
  });

  it("E3. routes to the classes setup through onOpenClasses when classes are not ready", async () => {
    const onOpenClasses = vi.fn();
    // Two classes, only one with a program row → 1 class to complete.
    const { repos } = makeTabRepos({
      classes: [
        makeClass(),
        makeClass({ id: "cls-b", code: "CLS-4AM-B", name: "4AM B" }),
      ],
    });
    render(
      <TestProviders repositories={repos}>
        <TimetableTab onOpenClasses={onOpenClasses} />
      </TestProviders>,
    );
    fireEvent.click(screen.getByText("Générer l'emploi du temps"));
    expect(await screen.findByText("Dernière génération refusée")).toBeTruthy();

    fireEvent.click(screen.getByText("Préparer les classes (1 à compléter)"));
    expect(onOpenClasses).toHaveBeenCalledTimes(1);
  });

  it("E4. offers no classes route when every class is ready (no noise)", async () => {
    const onOpenClasses = vi.fn();
    const { repos } = makeTabRepos();
    render(
      <TestProviders repositories={repos}>
        <TimetableTab onOpenClasses={onOpenClasses} />
      </TestProviders>,
    );
    fireEvent.click(screen.getByText("Générer l'emploi du temps"));
    expect(await screen.findByText("Dernière génération refusée")).toBeTruthy();
    expect(
      screen.queryByText(/à compléter/),
    ).toBeNull();
  });

  it("F. PRESERVED — the SCHED-115 toast-title distinction: Gate 1 → « Génération impossible », Gate 2 → « Génération incomplète »", async () => {
    const generate = vi.fn();
    await refuseOnceThenSucceed(generate, GATE1_MESSAGE);
    generate.mockResolvedValueOnce(
      Err({ code: "ERR_VALIDATION", message: GATE2_MESSAGE, userMessage: "Données invalides." }),
    );
    const { repos } = makeTabRepos({ generate });
    const { unmount } = render(
      <TestProviders repositories={repos}>
        <TimetableTab />
      </TestProviders>,
    );

    fireEvent.click(screen.getByText("Générer l'emploi du temps"));
    expect(await screen.findByText("Génération impossible")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
    fireEvent.click(screen.getByText("Générer l'emploi du temps"));
    expect(await screen.findByText("Génération incomplète")).toBeTruthy();
    expect(screen.getByText(/1 raison — détail dans le panneau/)).toBeTruthy();
    unmount();
  });
});
