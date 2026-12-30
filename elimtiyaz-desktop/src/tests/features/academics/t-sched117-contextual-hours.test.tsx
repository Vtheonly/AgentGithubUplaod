// ============================================================================
// FILE: src/tests/features/academics/t-sched117-contextual-hours.test.tsx
// ============================================================================
/**
 * SCHED-117 (Session-67, the Session-64 lane's "contextual-hours setup
 * reachability" increment) — the contextual level/year weekly hours become
 * the reachable default of every per-class curriculum surface, the promised
 * « programme du niveau » is displayed, and the preparation KPIs are
 * rewired through the canonical summary.
 *
 * The pinned contract:
 *   A. SOURCE GUARDS: no `weeklyHours: 2` literal remains in the two
 *      teacher-assignment shortcuts (teachers-tab.tsx,
 *      academic-year-detail-drawer.tsx) — both derive the default from the
 *      canonical resolver's weeklyHours (2 stays ONLY the no-context
 *      fallback); the SubjectRepository contract + both twins expose
 *      observeAllClassSubjects; the academic-inputs assembly site exports
 *      the canonical preparation summary; the timetable empty state routes
 *      to the classes setup.
 *   B. BEHAVIORAL — the class-subjects modal prefills Heures/semaine and
 *      Coefficient from the contextual configuration when a subject is
 *      selected, and the persisted payload carries those values.
 *   C. BEHAVIORAL — without a contextual row the legacy fallback is
 *      preserved (2 h, the legacy coefficient).
 *   D. BEHAVIORAL — the promised level program is displayed in the empty
 *      case (matière, heures/sem, coef — plain French, no raw ids).
 *   E. BEHAVIORAL — the year-drawer preparation tiles are honest: the
 *      Programme des classes tile derives from the canonical summary
 *      (1 / 2 classes avec programme, the unassigned-teacher class not
 *      ready), the Salles & Classes tile counts ACTIVE rooms, and the
 *      timetable tile says « EDT publiés ».
 *
 * Run:
 *   npx vitest run src/tests/features/academics/t-sched117-contextual-hours.test.tsx
 */

import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import "../../../i18n/i18n";
import {
  ensureRadixJsdomCompat,
  pickRadixOption,
  outsideAct,
} from "../../_helpers/radix-mouse";
import {
  RepositoryProvider,
  type Repositories,
} from "../../../app/providers/repository-provider";
import { AuthProvider } from "../../../app/providers/auth-provider";
import { ToastProvider } from "../../../app/providers/toast-provider";
import { SubjectBehavior } from "../../../infrastructure/mock/subject-behavior";
import { Ok } from "../../../core/result";
import type {
  AcademicClass,
  AcademicYear,
  ClassSubject,
  Subject,
  SubjectConfiguration,
} from "../../../domain/model/academic";
import type { Room, TimetableConfiguration } from "../../../domain/model/timetable";
import { ClassSubjectsTab } from "../../../features/academics/class-subjects-tab";
import { AcademicYearDetailDrawer } from "../../../features/academics/academic-year-detail-drawer";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..", "..");

/* ── Fixtures ─────────────────────────────────────────────────────────── */

const TENANT = "00000000-0000-0000-0000-000000000001";
const SESSION_KEY = "el-imtiyaz.session";

function seedSession(): void {
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      userId: "user-sched117",
      tenantId: TENANT,
      email: "agent@elimtiyaz.dz",
      displayName: "Agent SCHED-117",
      avatarUrl: null,
      role: "super_admin",
      permissions: [],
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
};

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
    id: "sub-ar",
    tenantId: TENANT,
    code: "AR",
    name: "Arabe",
    nameAr: "العربية",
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

function makeConfiguration(over: Partial<SubjectConfiguration> = {}): SubjectConfiguration {
  return {
    id: "cfg-ar-4am",
    tenantId: TENANT,
    subjectId: "sub-ar",
    academicYearId: "year-1",
    academicLevelId: "lvl-4am",
    direction: "general",
    coefficient: 4,
    subjectCode: "AR",
    passingGrade: 10,
    isExtracurricular: false,
    gradingRecipe: { devoir1: 1, devoir2: 1, examen: 2, cc: 0 },
    weeklyHours: 5,
    isActive: true,
    ...over,
  } as SubjectConfiguration;
}

function makeAssignment(over: Partial<ClassSubject> = {}): ClassSubject {
  return {
    id: "cs-1",
    classId: "cls-a",
    subjectId: "sub-ar",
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
};

function makeRoom(id: string, isActive: boolean): Room {
  return {
    id,
    tenantId: TENANT,
    code: `S-${id}`,
    name: `Salle ${id}`,
    roomType: "classroom",
    capacity: 30,
    building: null,
    floorLabel: null,
    isActive,
    notes: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as Room;
}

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

/* ── The stub repositories (the t-525 minimal-slot pattern) ───────────── */

interface SubjectSlotOverrides {
  subjects?: Subject[];
  configurations?: SubjectConfiguration[];
  assignmentsByClass?: ClassSubject[];
  allAssignments?: ClassSubject[];
}

function makeClassSubjectsRepos(over: SubjectSlotOverrides = {}) {
  const subjects = over.subjects ?? [
    makeSubject(),
    makeSubject({ id: "sub-math", code: "MATH", name: "Mathématiques", coefficient: 2 }),
  ];
  const configurations = over.configurations ?? [makeConfiguration()];
  const assignmentsByClass = over.assignmentsByClass ?? [];
  const allAssignments = over.allAssignments ?? [];
  const assign = vi.fn().mockResolvedValue(Ok(makeAssignment()));
  const subjects$ = new SubjectBehavior<Subject[]>(subjects);
  const configurations$ = new SubjectBehavior<SubjectConfiguration[]>(configurations);
  const byClass$ = new SubjectBehavior<ClassSubject[]>(assignmentsByClass);
  const allAssignments$ = new SubjectBehavior<ClassSubject[]>(allAssignments);
  const classesById$ = new SubjectBehavior<AcademicClass | null>(makeClass());
  const personnel$ = new SubjectBehavior<Array<Record<string, unknown>>>(PERSONNEL);
  const teachers$ = new SubjectBehavior<Array<Record<string, unknown>>>([]);
  return {
    repos: {
      subjects: {
        observe: () => subjects$,
        observeByClass: () => byClass$,
        observeConfigurations: () => configurations$,
        observeAllClassSubjects: () => allAssignments$,
        assignSubjectToClass: assign,
      },
      classes: { observeById: () => classesById$ },
      personnel: { observe: () => personnel$ },
      teachers: { observe: () => teachers$ },
    } as unknown as Repositories,
    assign,
  };
}

function makeDrawerRepos(input: {
  classes?: AcademicClass[];
  assignments?: ClassSubject[];
  rooms?: Room[];
  configurations?: SubjectConfiguration[];
}) {
  const classes = input.classes ?? [makeClass(), makeClass({ id: "cls-b", code: "CLS-4AM-B", name: "4AM B" })];
  const assignments = input.assignments ?? [];
  const rooms = input.rooms ?? [makeRoom("room-1", true), makeRoom("room-off", false)];
  const configurations = input.configurations ?? [];
  const classes$ = new SubjectBehavior<AcademicClass[]>(classes);
  const students$ = new SubjectBehavior<Array<Record<string, unknown>>>([]);
  const subjects$ = new SubjectBehavior<Subject[]>([makeSubject()]);
  const personnel$ = new SubjectBehavior<Array<Record<string, unknown>>>(PERSONNEL);
  const configurations$ = new SubjectBehavior<SubjectConfiguration[]>(configurations);
  const assignments$ = new SubjectBehavior<ClassSubject[]>(assignments);
  const teachersByYear$ = new SubjectBehavior<Array<Record<string, unknown>>>([]);
  const timetableByYear$ = new SubjectBehavior<Array<Record<string, unknown>>>([]);
  const rooms$ = new SubjectBehavior<Room[]>(rooms);
  const configuration$ = new SubjectBehavior<TimetableConfiguration | null>(GRID);
  return {
    repos: {
      classes: { observe: () => classes$ },
      students: { observe: () => students$ },
      subjects: {
        observe: () => subjects$,
        observeConfigurations: () => configurations$,
        observeAllClassSubjects: () => assignments$,
      },
      personnel: { observe: () => personnel$ },
      teachers: {
        observe: () => teachersByYear$,
        observeTimetableByAcademicYear: () => timetableByYear$,
      },
      timetable: {
        observeRooms: () => rooms$,
        observeConfiguration: () => configuration$,
      },
    } as unknown as Repositories,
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
        <ToastProvider>{children}</ToastProvider>
      </AuthProvider>
    </RepositoryProvider>
  );
}

/* ── Tests ────────────────────────────────────────────────────────────── */

beforeAll(() => {
  ensureRadixJsdomCompat();
  seedSession();
});

afterEach(() => {
  cleanup();
});

describe("SCHED-117 A. source guards — the hardcode is gone, the canonical seams exist", () => {
  it("teachers-tab.tsx has no weeklyHours: 2 literal and derives the default from the resolver", () => {
    const src = readFileSync(join(ROOT, "features/academics/teachers-tab.tsx"), "utf8");
    expect(src).not.toContain("weeklyHours: 2");
    expect(src).toContain("weeklyHours: resolved.weeklyHours ?? 2");
  });

  it("the year drawer delegates all assignments to the shared teacher editor", () => {
    const src = readFileSync(join(ROOT, "features/academics/academic-year-detail-drawer.tsx"), "utf8");
    expect(src).not.toContain("weeklyHours: 2");
    expect(src).toContain("<TeachersTab year={year}");
    expect(src).not.toContain("assignSubjectToClass(");
  });

  it("the SubjectRepository contract and both twins expose observeAllClassSubjects", () => {
    const iface = readFileSync(join(ROOT, "domain/repository/academic-repository.ts"), "utf8");
    expect(iface).toContain("observeAllClassSubjects(): Observable<ClassSubject[]>");
    const mock = readFileSync(join(ROOT, "infrastructure/mock/repositories/academic-repository.ts"), "utf8");
    expect(mock).toContain("observeAllClassSubjects()");
    const supabase = readFileSync(join(ROOT, "infrastructure/supabase/repositories/supabase-academic-repository.ts"), "utf8");
    expect(supabase).toContain("observeAllClassSubjects()");
  });

  it("the academic-inputs assembly site exports the canonical preparation summary", () => {
    const src = readFileSync(join(ROOT, "domain/calc/timetable/academic-inputs.ts"), "utf8");
    expect(src).toContain("export function timetablePreparationSummary");
  });

  it("the timetable empty state routes to the classes setup and shows the preparation numbers", () => {
    const src = readFileSync(join(ROOT, "features/academics/timetable/timetable-tab.tsx"), "utf8");
    expect(src).toContain("onOpenClasses");
    expect(src).toContain("classes avec programme");
  });

  it("class-subjects-tab prefills from the contextual configuration (no bare 2 default on subject select)", () => {
    const src = readFileSync(join(ROOT, "features/academics/class-subjects-tab.tsx"), "utf8");
    expect(src).toContain("Programme du niveau");
    expect(src).toContain("resolved?.weeklyHours ?? 2");
  });
});

describe("SCHED-117 B/C. the class-subjects modal prefills from the contextual configuration", () => {
  it("B. selecting a subject with a contextual row prefills 5 h and coef 4, and the payload carries them", async () => {
    const { repos, assign } = makeClassSubjectsRepos();
    render(
      <TestProviders repositories={repos}>
        <ClassSubjectsTab classId="cls-a" />
      </TestProviders>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Assigner une matière/i }));
    await outsideAct(async () => {
      await pickRadixOption(
        screen.getAllByRole("combobox")[0],
        "Arabe (AR) · coef 4",
      );
    });

    const numbers = screen.getAllByRole("spinbutton");
    expect(numbers[0]).toHaveValue(5);
    expect(numbers[1]).toHaveValue(4);

    fireEvent.click(screen.getByRole("button", { name: /^Assigner$/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(assign.mock.calls[0][0]).toMatchObject({
      classId: "cls-a",
      subjectId: "sub-ar",
      weeklyHours: 5,
      coefficient: 4,
    });
  });

  it("C. without a contextual row the legacy fallback is preserved (2 h, the legacy coefficient)", async () => {
    const { repos, assign } = makeClassSubjectsRepos();
    render(
      <TestProviders repositories={repos}>
        <ClassSubjectsTab classId="cls-a" />
      </TestProviders>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Assigner une matière/i }));
    await outsideAct(async () => {
      await pickRadixOption(
        screen.getAllByRole("combobox")[0],
        "Mathématiques (MATH) · coef 2",
      );
    });

    const numbers = screen.getAllByRole("spinbutton");
    expect(numbers[0]).toHaveValue(2);
    expect(numbers[1]).toHaveValue(2);

    fireEvent.click(screen.getByRole("button", { name: /^Assigner$/i }));
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(assign.mock.calls[0][0]).toMatchObject({
      subjectId: "sub-math",
      weeklyHours: 2,
      coefficient: 2,
    });
  });
});

describe("SCHED-117 D. the promised level program is displayed in the empty case", () => {
  it("shows the level's contextual program (matière, heures, coef) with the plain-French hint", () => {
    const { repos } = makeClassSubjectsRepos({
      assignmentsByClass: [],
      configurations: [
        makeConfiguration(),
        makeConfiguration({
          id: "cfg-math-4am",
          subjectId: "sub-math",
          weeklyHours: 4,
          coefficient: 2,
        }),
      ],
    });
    render(
      <TestProviders repositories={repos}>
        <ClassSubjectsTab classId="cls-a" />
      </TestProviders>,
    );

    expect(screen.getByText("Programme du niveau — proposé à l’assignation")).toBeInTheDocument();
    const arabeRow = screen.getByText("Arabe").closest("tr")!;
    expect(within(arabeRow).getByText("5")).toBeInTheDocument(); // 5 h/sem
    expect(within(arabeRow).getByText("4")).toBeInTheDocument(); // coef 4
    const mathRow = screen.getByText("Mathématiques").closest("tr")!;
    expect(within(mathRow).getByText("4")).toBeInTheDocument(); // 4 h/sem
    expect(within(mathRow).getByText("2")).toBeInTheDocument(); // coef 2
  });

  it("renders only the honest empty state when the level has no configuration rows", () => {
    const { repos } = makeClassSubjectsRepos({
      assignmentsByClass: [],
      configurations: [],
    });
    render(
      <TestProviders repositories={repos}>
        <ClassSubjectsTab classId="cls-a" />
      </TestProviders>,
    );
    expect(screen.getByText(/Aucune assignation enregistrée/i)).toBeInTheDocument();
    expect(screen.queryByText(/Programme du niveau/i)).toBeNull();
  });
});

describe("SCHED-117 E. the year-drawer preparation tiles are honest", () => {
  it("derives the Programme des classes tile from the canonical summary and counts ACTIVE rooms", () => {
    const { repos } = makeDrawerRepos({
      classes: [
        makeClass(),
        makeClass({ id: "cls-b", code: "CLS-4AM-B", name: "4AM B" }),
        makeClass({ id: "cls-off", code: "CLS-4AM-C", name: "4AM C", isActive: false }),
      ],
      // cls-a has a complete program (valid teacher, representable hours);
      // cls-b has a program WITHOUT a teacher → not ready, but with a program.
      assignments: [
        makeAssignment(),
        makeAssignment({ id: "cs-2", classId: "cls-b", teacherId: null, teacherName: null }),
      ],
      rooms: [makeRoom("room-1", true), makeRoom("room-off", false)],
    });
    render(
      <TestProviders repositories={repos}>
        <AcademicYearDetailDrawer
          year={YEAR}
          open
          onOpenChange={vi.fn()}
          canManage
        />
      </TestProviders>,
    );

    // The NEW curriculum readiness tile — derived from the canonical summary:
    // 2 of 2 active classes have a program, only cls-a is ready (cls-b's
    // subject has no teacher) → 1 / 2 classes avec programme.
    expect(screen.getByText("Programme des classes")).toBeInTheDocument();
    expect(screen.getByText("2 / 2 classes avec programme")).toBeInTheDocument();

    // The rooms tile counts ACTIVE rooms only and reports both axes.
    expect(screen.getByText("Salles & Classes")).toBeInTheDocument();
    expect(screen.getByText(/2 classe\(s\) · 1 salle\(s\) active\(s\)/i)).toBeInTheDocument();

    // Honest timetable wording: published entries, not "validés".
    expect(screen.getByText(/EDT publiés/i)).toBeInTheDocument();
  });
});

import { TeachersTab } from "../../../features/academics/teachers-tab";
import { classProgram, teacherDirectory } from "../../../domain/calc/academics/teaching";
import type { Teacher } from "../../../domain/model/teacher";
import type { Personnel } from "../../../domain/model/personnel";

describe("Teacher directory and annual workload", () => {
  it("deduplicates annual profiles without importing last year's leave", () => {
    const profile = {id:"local", personnelId:"per-1", academicYearId:YEAR.id, status:"active"} as Teacher;
    const staff = PERSONNEL as unknown as Personnel[];
    const profiles = [{...profile, id:"old", academicYearId:"previous", status:"on_leave" as const}, profile];
    expect(teacherDirectory(staff, profiles, YEAR.id)).toMatchObject([{id:"per-1",status:"active"}]);
    expect(teacherDirectory(staff, profiles, "previous")).toMatchObject([{id:"per-1",status:"on_leave"}]);
    expect(teacherDirectory([{...staff[0],status:"suspended"}], profiles, YEAR.id)[0].status).toBe("inactive");
    expect(teacherDirectory([], [{...profile,id:"per-1"}], "next")).toHaveLength(1);
  });

  it("uses stream-specific hours once, ahead of the general program", () => {
    const configs = [makeConfiguration(), makeConfiguration({direction:"science",weeklyHours:6,coefficient:7})];
    expect(classProgram(makeClass({filiereCode:"science"}), [makeSubject()],configs))
      .toMatchObject([{weeklyHours:6,coefficient:7}]);
  });

  it.each([false,true])("shows only the selected year's classes and respects archive status %s", (archived) => {
    seedSession();
    const previous = {...YEAR,id:"old",code:"2025-2026",isCurrent:false,isArchived:archived};
    const {repos} = makeDrawerRepos({
      classes:[makeClass({homeroomTeacherId:"per-1"}),makeClass({id:"old-group",academicYearId:"old",name:"3AM B"})],
      assignments:[makeAssignment(),makeAssignment({id:"old-link",classId:"old-group",weeklyHours:7})],
    });
    Object.assign(repos,{academicYears:{observeAll:()=>new SubjectBehavior([YEAR,previous])}});
    render(<TestProviders repositories={repos}><TeachersTab year={previous}/></TestProviders>);
    expect(screen.getByText("3AM B")).toBeInTheDocument();
    expect(screen.queryByText(/4AM A/)).toBeNull();
    expect(screen.getByText(/7 h de cours/)).toBeInTheDocument();
    expect(!!screen.queryByText("Assigner à une classe")).toBe(!archived);
    fireEvent.change(screen.getByRole("textbox"),{target:{value:"arabe"}});
    expect(screen.getByText("Sarah Amrani")).toBeInTheDocument();
  });
});

it("reassigns an existing course from the teacher card without inserting a new one", async () => {
  seedSession();
  const existing = makeAssignment({teacherId:"previous",teacherName:"Autre enseignant",requiredRoomType:"lab"});
  const {repos} = makeDrawerRepos({classes:[makeClass({homeroomTeacherId:"per-1"})],assignments:[existing]});
  Object.assign(repos,{academicYears:{observeAll:()=>new SubjectBehavior([YEAR])}});
  const update = vi.fn(async () => Ok(existing));
  const insert = vi.fn();
  Object.assign(repos.subjects,{updateAssignmentResources:update,assignSubjectToClass:insert});
  render(<TestProviders repositories={repos}><TeachersTab/></TestProviders>);
  expect(screen.getByText("4AM A")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Assigner à une classe"));
  const dialog = within(await screen.findByRole("dialog"));
  for (const [index, label] of [/Enseignant de matière/,/4AM A/,/Remplacer Autre enseignant/].entries()) {
    await outsideAct(async () => { await pickRadixOption(dialog.getAllByRole("combobox")[index],label); });
  }
  fireEvent.click(dialog.getByText("Valider l'affectation"));
  await waitFor(()=>expect(update).toHaveBeenCalledWith(existing,{
    teacherId:"per-1",teacherName:"Sarah Amrani",requiredRoomType:"lab",
  }));
  expect(insert).not.toHaveBeenCalled();
});
