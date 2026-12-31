import { teacherDirectory } from "../../domain/calc/academics/teaching";
import { useCurrentAcademicYear } from "./hooks/use-current-academic-year";
// ============================================================================
// FILE: src/features/academics/academics-page.tsx
// ============================================================================
import { lazy, useState, useMemo, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  School,
  BookOpen,
  ClipboardList,
  ClipboardCheck,
  Trophy,
  Brain,
  Stethoscope,
  FileCheck,
  Users,
  GraduationCap,
  CalendarDays,
  Search,
} from "lucide-react";
import { PageHeader } from "../../shared/layout/page-header";
import {
  PageTabs,
  PageTabList,
  PageTab,
  PageTabContent,
} from "../../shared/layout/page-tabs";
import { useRepositories } from "../../app/providers/repository-provider";
import { useAuth } from "../../app/providers/auth-provider";
import { Permission } from "../../core/rbac/permissions";
import { can } from "../../core/rbac/session";
import { useObservable } from "../../shared/hooks/use-observable";
import { Button } from "../../shared/ui/button";
const SchoolYearsTab = lazy(() => import("./school-years-tab").then(m => ({ default: m.SchoolYearsTab })));
const ClubsTab = lazy(() => import("./clubs/clubs-tab").then(m => ({ default: m.ClubsTab })));
const PsychologyTab = lazy(() => import("./therapy/psychology-tab").then(m => ({ default: m.PsychologyTab })));
const OrthophonieTab = lazy(() => import("./therapy/orthophonie-tab").then(m => ({ default: m.OrthophonieTab })));
import { GradeLevelsClassView } from "./grade-levels-class-view";
const PromotionCyclesTab = lazy(() => import("./promotion-cycles/promotion-cycles-tab").then(m => ({ default: m.PromotionCyclesTab })));
import { TeachersTab } from "./teachers-tab";
import { SubjectsDirectoryTab } from "./subjects-directory-tab";
import { HomeworkHistoryTab } from "./homework-history-tab";
import { ExamsTab } from "./exams-tab";
import { JustificationsTab } from "./justifications-tab";
import { HomeworkPushModal } from "./homework-push-modal";
import { ExamSchedulingModal } from "./exam-scheduling-modal";
const TimetableTab = lazy(() => import("./timetable/timetable-tab").then(m => ({ default: m.TimetableTab })));
import { StudentsDirectoryTab } from "./students-directory-tab";

type AcademicsTab =
  | "school_years"
  | "classes"
  | "students_directory"
  | "teachers"
  | "subjects"
  | "promotion_cycles"
  | "timetable"
  | "homework"
  | "exams"
  | "justifications"
  | "clubs"
  | "psychology"
  | "orthophonie";

const sections: {label:string; pages:AcademicsTab[]}[] = [
  {label:"Scolarité",pages:["classes","students_directory","teachers","subjects"]},
  {label:"Organisation",pages:["timetable","homework","exams","justifications"]},
  {label:"Passage et rentrée",pages:["school_years","promotion_cycles"]},
  {label:"Accompagnement",pages:["clubs","psychology","orthophonie"]},
];

export function AcademicsPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const repos = useRepositories();
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<AcademicsTab>("classes");
  const [homeworkOpen, setHomeworkOpen] = useState(false);
  // T-525 (CROSS-201): the Pedagogy exam-scheduling surface.
  const [examModalOpen, setExamModalOpen] = useState(false);
  const [editingExam, setEditingExam] = useState<import("../../domain/model/calendar").ExamCalendarEvent | null>(null);
  // T-413: the "Open in Pédagogie" deep link — the student directory opens
  // with the referenced student pre-selected (the /crm?studentId convention).
  const [directoryStudentId, setDirectoryStudentId] = useState<string | null>(null);

  const classes = useObservable(() => repos.classes.observe(), []) ?? [];
  const students = useObservable(() => repos.students.observe(), []) ?? [];
  const subjects = useObservable(() => repos.subjects.observe(), []) ?? [];
  const clubs = useObservable(() => repos.clubs.observe(), []) ?? [];
  const psychFollowUps = useObservable(
    () => repos.psychology.observeFollowUps(),
    [],
  ) ?? [];
  const orthoFollowUps = useObservable(
    () => repos.orthophonie.observeFollowUps(),
    [],
  ) ?? [];
  const pendingJustifications = useObservable(
    () => repos.attendance.observeJustifications("submitted"),
    [],
  ) ?? [];
  const personnel = useObservable(() => repos.personnel.observe(), []) ?? [];

  // T-413: consume the /academics?studentId=… deep link (the 3-dot menu's
  // "Ouvrir dans Pédagogie" target) — switch to the students directory with
  // the canonical student pre-selected, then clean the param.
  // BUG-011 (E2.7): the consumption is an EFFECT (navigation-state mutation),
  // never a render-phase write — the old useMemo called setTab/
  // setDirectoryStudentId/setSearchParams DURING render.
  useEffect(() => {
    const sid = searchParams.get("studentId");
    if (sid) {
      setTab("students_directory");
      setDirectoryStudentId(sid);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("studentId");
          return next;
        },
        { replace: true },
      );
    }
  }, [searchParams, setSearchParams]);

  const canObj = useMemo(() => {
    return {
      viewAcademics: can(session, Permission.ViewAcademics),
      manageClasses: can(session, Permission.ManageClasses),
      promote: can(session, Permission.PromoteStudent),
      manageSubjects: can(session, Permission.ManageSubjects),
      assignHomework: can(session, Permission.AssignHomework),
      viewClubs: can(session, Permission.ViewClubs),
      manageClubs: can(session, Permission.ManageClubs),
      viewPsychology:
        can(session, Permission.ViewPsychology) ||
        can(session, Permission.ManagePsychology),
      managePsychology: can(session, Permission.ManagePsychology),
      viewOrthophonie:
        can(session, Permission.ViewOrthophonie) ||
        can(session, Permission.ManageOrthophonie),
      manageOrthophonie: can(session, Permission.ManageOrthophonie),
      viewAttendance:
        can(session, Permission.ViewAttendance) ||
        can(session, Permission.RollCall),
    };
  }, [session]);

  const teachers = useObservable(() => repos.teachers.observe(), []);
  const currentYear = useCurrentAcademicYear();
  const teacherCount = useMemo(
    () => teacherDirectory(personnel, teachers, currentYear.id).length,
    [personnel, teachers, currentYear.id],
  );

  const tabs = useMemo(() => {
    const list: Array<{
      value: AcademicsTab;
      label: string;
      icon: typeof School;
      count?: number;
      visible: boolean;
    }> = [
      {
        value: "classes",
        label: "Niveaux & Classes",
        icon: School,
        count: classes.length,
        visible: canObj.viewAcademics,
      },
      {
        value: "students_directory",
        label: "Annuaire élèves",
        icon: Search,
        count: students.length,
        visible: canObj.viewAcademics,
      },
      {
        value: "teachers",
        label: "Enseignants",
        icon: Users,
        count: teacherCount,
        visible: canObj.viewAcademics,
      },
      {
        value: "subjects",
        label: "Matières",
        icon: BookOpen,
        count: subjects.length,
        visible: canObj.viewAcademics,
      },
      {
        value: "promotion_cycles",
        label: "Cycles de promotion",
        icon: GraduationCap,
        visible: canObj.promote,
      },
      {
        value: "timetable",
        label: "Emploi du temps",
        icon: CalendarDays,
        visible: canObj.viewAcademics,
      },
      {
        value: "school_years",
        label: "Années scolaires",
        icon: School,
        visible: canObj.viewAcademics,
      },
      {
        value: "homework",
        label: "Devoirs",
        icon: ClipboardList,
        visible: canObj.assignHomework,
      },
      {
        value: "exams",
        label: "Examens",
        icon: ClipboardCheck,
        visible: canObj.assignHomework,
      },
      {
        value: "justifications",
        label: "Justificatifs",
        icon: FileCheck,
        count: pendingJustifications.filter(
          (r) => (r.justificationStatus ?? "none") === "submitted",
        ).length,
        visible: canObj.viewAttendance,
      },
      {
        value: "clubs",
        label: "Clubs",
        icon: Trophy,
        count: clubs.filter((c) => !c.isArchived).length,
        visible: canObj.viewClubs,
      },
      {
        value: "psychology",
        label: "Psychologie",
        icon: Brain,
        count: psychFollowUps.filter((f) => f.status === "active").length,
        visible: canObj.viewPsychology,
      },
      {
        value: "orthophonie",
        label: "Orthophonie",
        icon: Stethoscope,
        count: orthoFollowUps.filter((f) => f.status === "active").length,
        visible: canObj.viewOrthophonie,
      },
    ];
    return list.filter((x) => x.visible);
  }, [
    canObj,
    classes.length,
    students.length,
    teacherCount,
    subjects.length,
    clubs,
    psychFollowUps,
    orthoFollowUps,
    pendingJustifications,
  ]);

  const active = tabs.find(item => item.value === tab)?.value ?? tabs[0]?.value;
  const groups = sections.map(g => ({...g, tabs:tabs.filter(item => g.pages.includes(item.value))}))
    .filter(g => g.tabs.length);
  const section = groups.find(g => active && g.pages.includes(active));
  useEffect(() => {
    const requested = searchParams.get("tab");
    const allowed = tabs.find(item => item.value === requested);
    if (!allowed) return;
    setTab(allowed.value);
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      next.delete("tab");
      return next;
    }, {replace:true});
  },[tabs,searchParams,setSearchParams]);
  if (!active || !section) return <p className="p-6">Aucun espace pédagogique accessible.</p>;

  const descriptionFor = (active: AcademicsTab): string => {
    switch (active) {
      case "classes":
        return "Retrouvez les classes par année, cycle et niveau.";
      case "students_directory":
        return "Retrouvez un élève par nom, code, famille ou classe et consultez son parcours.";
      case "teachers":
        return "Gestion du corps enseignant, affectations aux classes et matières.";
      case "school_years":
        return "Cycle de vie des années scolaires — création, modification, archivage, restauration, suppression.";
      case "subjects":
        return "Catalogue des matières avec coefficients par cycle et niveau.";
      case "promotion_cycles":
        return "Vérifiez les résultats et confirmez les décisions de passage avant la réinscription.";
      case "homework":
        return "Historique des devoirs diffusés aux classes.";
      case "exams":
        return "Programmation des examens — dates, salles et surveillants, publiée sur le calendrier du portail web des élèves.";
      case "timetable":
        return "Génération automatique de l'emploi du temps — configuration, contraintes, essais, validation et publication.";
      case "justifications":
        return "Justificatifs d'absence soumis par les parents — examen et décision administrative.";
      case "clubs":
        return "Clubs extrascolaires : catalogue, adhésions, activités, encadrement.";
      case "psychology":
        return "Suivi psychologique des élèves — accès restreint, confidentialité renforcée.";
      case "orthophonie":
        return "Suivi orthophonique des élèves — accès restreint, évaluations et séances.";
    }
  };

  return (
    <div className="flex flex-col h-full">
      <PageHeader
        title={t("nav.academics")}
        description={descriptionFor(active)}
        actions={
          active === "homework" && canObj.assignHomework ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setHomeworkOpen(true)}
            >
              Diffuser un devoir
            </Button>
          ) : active === "exams" && canObj.assignHomework ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setEditingExam(null);
                setExamModalOpen(true);
              }}
            >
              Programmer un examen
            </Button>
          ) : null
        }
      />

      <nav aria-label="Espaces pédagogiques" className="mx-[var(--page-gutter)] mb-3 flex flex-wrap items-center gap-1 rounded-xl bg-muted/50 p-1">
        {groups.map(g => <button key={g.label} aria-pressed={g.label===section.label}
          onClick={() => setTab(g.tabs[0].value)}
          className={"rounded-lg px-4 py-2 text-sm font-medium "+(g.label===section.label ?
            "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground")}>{g.label}</button>)}
        {section.pages.includes("promotion_cycles") && can(session, Permission.CreateStudent) &&
          <Button className="ms-auto" size="sm" onClick={() => navigate("/crm?tab=reenrollment")}>Réinscription</Button>}
      </nav>
      <PageTabs
        value={active}
        onValueChange={(v) => setTab(v as AcademicsTab)}
        className="flex-1 flex flex-col px-[var(--page-gutter)] pb-3 min-h-0"
      >
        <PageTabList scrollable className="border-0 shadow-none">
          {section.tabs.map((t) => (
            <PageTab
              key={t.value}
              value={t.value}
              label={t.label}
              icon={t.icon}
              count={t.count}
            />
          ))}
        </PageTabList>

        <PageTabContent value="classes">
          <GradeLevelsClassView canCreate={canObj.manageClasses} />
        </PageTabContent>

        <PageTabContent value="students_directory">
          <StudentsDirectoryTab initialStudentId={directoryStudentId} />
        </PageTabContent>

        <PageTabContent value="teachers">
          <TeachersTab />
        </PageTabContent>

        <PageTabContent value="school_years">
          <SchoolYearsTab />
        </PageTabContent>

        <PageTabContent value="subjects">
          <SubjectsDirectoryTab />
        </PageTabContent>

        <PageTabContent value="promotion_cycles">
          <PromotionCyclesTab />
        </PageTabContent>

        <PageTabContent value="timetable">
          {/* SCHED-117: the schedule empty state's « Préparer les classes »
              routes to the classes tab (the curriculum/teacher setup). */}
          <TimetableTab onOpenClasses={() => setTab("classes")} />
        </PageTabContent>

        <PageTabContent value="homework">
          <HomeworkHistoryTab />
        </PageTabContent>

        <PageTabContent value="exams">
          <ExamsTab
            onSchedule={() => {
              setEditingExam(null);
              setExamModalOpen(true);
            }}
            onEdit={(exam) => {
              setEditingExam(exam);
              setExamModalOpen(true);
            }}
          />
        </PageTabContent>

        <PageTabContent value="justifications">
          <JustificationsTab />
        </PageTabContent>

        <PageTabContent value="clubs">
          <ClubsTab canManage={canObj.manageClubs} />
        </PageTabContent>

        <PageTabContent value="psychology">
          <PsychologyTab canManage={canObj.managePsychology} />
        </PageTabContent>

        <PageTabContent value="orthophonie">
          <OrthophonieTab canManage={canObj.manageOrthophonie} />
        </PageTabContent>
      </PageTabs>

      <HomeworkPushModal open={homeworkOpen} onOpenChange={setHomeworkOpen} />

      {examModalOpen && <ExamSchedulingModal key={editingExam?.id ?? "new"}
        open={examModalOpen}
        onOpenChange={setExamModalOpen}
        exam={editingExam}
      />}
    </div>
  );
}