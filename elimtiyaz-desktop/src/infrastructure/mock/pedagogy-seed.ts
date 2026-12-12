/**
 * Pédagogie seed data — School Years, Clubs, Therapy follow-ups + sessions.
 *
 * Provides realistic data for the new academic ecosystem modules so the
 * UI shows meaningful content out of the box.
 *
 * Seed dates are anchored to SEED_NOW (2025-09-15) defined in seed-data.ts.
 */
import { currentAcademicYear } from "../../core/format/date";
import { SEED_NOW, TENANT_ID } from "./seed-data";
import type { AcademicYear } from "../../domain/model/academic";
import type {
  Club,
  ClubMembership,
  ClubActivity,
} from "../../domain/model/club";
import type {
  PsychologicalFollowUp,
  PsychologicalSession,
  PsychologicalReport,
  SpeechTherapyFollowUp,
  SpeechTherapyEvaluation,
  SpeechTherapySession,
} from "../../domain/model/therapy";

const iso = (d: Date) => d.toISOString();
const daysAgo = (n: number) => iso(new Date(SEED_NOW.getTime() - n * 86_400_000));
const daysFromNow = (n: number) => iso(new Date(SEED_NOW.getTime() + n * 86_400_000));
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

// ============================================================================
// School years — fixed demo selection plus ETAT import windows
// ============================================================================

export const seedAcademicYears: AcademicYear[] = [
  {
    id: "ay-2025-2026",
    tenantId: TENANT_ID,
    code: "2025-2026",
    label: "Année scolaire 2025-2026",
    startDate: "2025-09-01",
    endDate: "2026-06-30",
    termStructure: "trimester",
    isCurrent: true,
    isArchived: false,
  },
  {
    id: "ay-2024-2025",
    tenantId: TENANT_ID,
    code: "2024-2025",
    label: "Année scolaire 2024-2025",
    startDate: "2024-09-01",
    endDate: "2025-06-30",
    termStructure: "trimester",
    isCurrent: false,
    isArchived: true,
  },
  {
    id: "ay-2026-2027",
    tenantId: TENANT_ID,
    code: "2026-2027",
    label: "Année scolaire 2026-2027",
    startDate: "2026-09-01",
    endDate: "2027-06-30",
    termStructure: "trimester",
    isCurrent: false,
    isArchived: false,
  },
];

// Keep prior import windows when the calendar rolls over. A fresh demo
// store must resolve both this year's and next year's tuition dates.
const nextStart = Number(currentAcademicYear().slice(0, 4)) + 1;
for (let start = 2027; start <= nextStart; start++) {
  const code = `${start}-${start + 1}`;
  seedAcademicYears.push({
    id: `ay-${code}`,
    tenantId: TENANT_ID,
    code,
    label: `Année scolaire ${code}`,
    startDate: `${start}-09-01`,
    endDate: `${start + 1}-06-30`,
    termStructure: "trimester",
    isCurrent: false,
    isArchived: false,
  });
}

// ============================================================================
// Clubs — 4 clubs of different categories for the current academic year
// ============================================================================

export const seedClubs: Club[] = [
  {
    id: "club-001",
    tenantId: TENANT_ID,
    code: "CLUB-CHESS-01",
    name: "Club Échecs Débutants",
    description: "Apprentissage des bases des échecs : règles, ouvertures, tactiques élémentaires. Tournois internes mensuels.",
    category: "chess",
    capacity: 24,
    supervisorId: "per-004",
    supervisorName: "M. Karim Zidane",
    academicYearId: "ay-2025-2026",
    academicYearCode: "2025-2026",
    isActive: true,
    isArchived: false,
    createdAt: daysAgo(30),
    updatedAt: daysAgo(7),
  },
  {
    id: "club-002",
    tenantId: TENANT_ID,
    code: "CLUB-ENG-01",
    name: "English Conversation Club",
    description: "Conversational English through games, drama, and project-based learning. Cambridge YLE preparation.",
    category: "english",
    capacity: 20,
    supervisorId: "per-001",
    supervisorName: "Mme Aïcha Bouhenni",
    academicYearId: "ay-2025-2026",
    academicYearCode: "2025-2026",
    isActive: true,
    isArchived: false,
    createdAt: daysAgo(28),
    updatedAt: daysAgo(5),
  },
  {
    id: "club-003",
    tenantId: TENANT_ID,
    code: "CLUB-IT-01",
    name: "Club Informatique — Scratch & Python",
    description: "Initiation à la programmation : Scratch pour les plus jeunes, Python pour les avancés. Projets personnels encadrés.",
    category: "it",
    capacity: 18,
    supervisorId: "per-005",
    supervisorName: "Mme Samira Belmiloud",
    academicYearId: "ay-2025-2026",
    academicYearCode: "2025-2026",
    isActive: true,
    isArchived: false,
    createdAt: daysAgo(25),
    updatedAt: daysAgo(3),
  },
  {
    id: "club-004",
    tenantId: TENANT_ID,
    code: "CLUB-SPORT-01",
    name: "Sport & Arts — Multidiscipline",
    description: "Football, basketball, théâtre, arts plastiques. Rotation hebdomadaire des activités.",
    category: "sports_arts",
    capacity: null, // unlimited
    supervisorId: "per-002",
    supervisorName: "M. Sofiane Larbi",
    academicYearId: "ay-2025-2026",
    academicYearCode: "2025-2026",
    isActive: false, // paused
    isArchived: false,
    createdAt: daysAgo(60),
    updatedAt: daysAgo(15),
  },
];

// ============================================================================
// Club Memberships — sample enrollments
// ============================================================================

export const seedClubMemberships: ClubMembership[] = [
  // Chess club — 3 active members
  {
    id: "cm-001",
    tenantId: TENANT_ID,
    clubId: "club-001",
    studentId: "stu-001",
    studentName: "Amine Benali",
    studentCode: "ELV-2025-0001",
    enrolledAt: daysAgo(20),
    enrolledById: "usr-001",
    enrolledByName: "Session courante",
    status: "active",
    withdrawnAt: null,
    withdrawnReason: null,
    notes: "Débutant motivé",
  },
  {
    id: "cm-002",
    tenantId: TENANT_ID,
    clubId: "club-001",
    studentId: "stu-006",
    studentName: "Lina Mansouri",
    studentCode: "ELV-2025-0006",
    enrolledAt: daysAgo(20),
    enrolledById: "usr-001",
    enrolledByName: "Session courante",
    status: "active",
    withdrawnAt: null,
    withdrawnReason: null,
    notes: null,
  },
  {
    id: "cm-003",
    tenantId: TENANT_ID,
    clubId: "club-001",
    studentId: "stu-012",
    studentName: "Yacine Boudjedid",
    studentCode: "ELV-2025-0012",
    enrolledAt: daysAgo(15),
    enrolledById: "usr-001",
    enrolledByName: "Session courante",
    status: "active",
    withdrawnAt: null,
    withdrawnReason: null,
    notes: null,
  },
  // English club — 2 active members
  {
    id: "cm-004",
    tenantId: TENANT_ID,
    clubId: "club-002",
    studentId: "stu-002",
    studentName: "Yasmine Cherif",
    studentCode: "ELV-2025-0002",
    enrolledAt: daysAgo(18),
    enrolledById: "usr-001",
    enrolledByName: "Session courante",
    status: "active",
    withdrawnAt: null,
    withdrawnReason: null,
    notes: null,
  },
  {
    id: "cm-005",
    tenantId: TENANT_ID,
    clubId: "club-002",
    studentId: "stu-009",
    studentName: "Nadia Belkacem",
    studentCode: "ELV-2025-0009",
    enrolledAt: daysAgo(18),
    enrolledById: "usr-001",
    enrolledByName: "Session courante",
    status: "active",
    withdrawnAt: null,
    withdrawnReason: null,
    notes: null,
  },
  // IT club — 1 withdrawn member (for historical data)
  {
    id: "cm-006",
    tenantId: TENANT_ID,
    clubId: "club-003",
    studentId: "stu-015",
    studentName: "Sami Khelifi",
    studentCode: "ELV-2025-0015",
    enrolledAt: daysAgo(40),
    enrolledById: "usr-001",
    enrolledByName: "Session courante",
    status: "withdrawn",
    withdrawnAt: daysAgo(10),
    withdrawnReason: "Conflit d'horaire avec soutien maths",
    notes: null,
  },
  {
    id: "cm-007",
    tenantId: TENANT_ID,
    clubId: "club-003",
    studentId: "stu-005",
    studentName: "Rania Amrani",
    studentCode: "ELV-2025-0005",
    enrolledAt: daysAgo(12),
    enrolledById: "usr-001",
    enrolledByName: "Session courante",
    status: "active",
    withdrawnAt: null,
    withdrawnReason: null,
    notes: null,
  },
];

// ============================================================================
// Club Activities — past sessions for chess + english clubs
// ============================================================================

export const seedClubActivities: ClubActivity[] = [
  {
    id: "ca-001",
    tenantId: TENANT_ID,
    clubId: "club-001",
    title: "Séance 1 — Règles du jeu",
    description: "Présentation de l'échiquier, déplacement des pièces, règle du roque. Exercices pratiques en binômes.",
    date: daysAgo(14),
    durationMinutes: 60,
    conductedById: "per-004",
    conductedByName: "M. Karim Zidane",
    attendeeStudentIds: ["stu-001", "stu-006", "stu-012"],
    createdAt: daysAgo(14),
  },
  {
    id: "ca-002",
    tenantId: TENANT_ID,
    clubId: "club-001",
    title: "Séance 2 — Ouvertures classiques",
    description: "Étude de l'ouverture italienne et de la défense sicilienne. Analyse de parties célèbres.",
    date: daysAgo(7),
    durationMinutes: 75,
    conductedById: "per-004",
    conductedByName: "M. Karim Zidane",
    attendeeStudentIds: ["stu-001", "stu-006", "stu-012"],
    createdAt: daysAgo(7),
  },
  {
    id: "ca-003",
    tenantId: TENANT_ID,
    clubId: "club-002",
    title: "Session 1 — Introductions & Icebreakers",
    description: "Each student introduced themselves in English. Played 'Two Truths and a Lie'. Assigned workbooks.",
    date: daysAgo(12),
    durationMinutes: 60,
    conductedById: "per-001",
    conductedByName: "Mme Aïcha Bouhenni",
    attendeeStudentIds: ["stu-002", "stu-009"],
    createdAt: daysAgo(12),
  },
];

// ============================================================================
// Psychological follow-ups — 2 active + 1 closed
// ============================================================================

export const seedPsychologicalFollowUps: PsychologicalFollowUp[] = [
  {
    id: "psy-fu-001",
    tenantId: TENANT_ID,
    studentId: "stu-003",
    studentName: "Mehdi Saïdi",
    studentCode: "ELV-2025-0003",
    psychologistId: "per-007",
    psychologistName: "Mme Leila Bensaïd",
    reason: "Anxiété scolaire signalée par l'enseignant — difficultés de concentration en classe.",
    startDate: daysAgo(30),
    endDate: null,
    status: "active",
    confidentialityLevel: "standard",
    parentConsent: true,
    parentConsentDate: daysAgo(32),
    notes: "Suivi hebdomadaire. Coordination avec l'enseignant principal.",
    academicYearId: "ay-2025-2026",
    academicYearCode: "2025-2026",
    createdAt: daysAgo(30),
    updatedAt: daysAgo(7),
  },
  {
    id: "psy-fu-002",
    tenantId: TENANT_ID,
    studentId: "stu-010",
    studentName: "Imène Talbi",
    studentCode: "ELV-2025-0010",
    psychologistId: "per-007",
    psychologistName: "Mme Leila Bensaïd",
    reason: "Difficultés d'intégration sociale suite à un déménagement récent.",
    startDate: daysAgo(20),
    endDate: null,
    status: "active",
    confidentialityLevel: "restricted",
    parentConsent: true,
    parentConsentDate: daysAgo(22),
    notes: "Confidentialité renforcée — situation familiale sensible.",
    academicYearId: "ay-2025-2026",
    academicYearCode: "2025-2026",
    createdAt: daysAgo(20),
    updatedAt: daysAgo(5),
  },
  {
    id: "psy-fu-003",
    tenantId: TENANT_ID,
    studentId: "stu-014",
    studentName: "Sara Yahia",
    studentCode: "ELV-2025-0014",
    psychologistId: "per-007",
    psychologistName: "Mme Leila Bensaïd",
    reason: "Évaluation de développement — fin de cycle primaire.",
    startDate: daysAgo(180),
    endDate: daysAgo(120),
    status: "closed",
    confidentialityLevel: "standard",
    parentConsent: true,
    parentConsentDate: daysAgo(182),
    notes: "Suivi clôturé — recommandations transmises à la famille.",
    academicYearId: "ay-2024-2025",
    academicYearCode: "2024-2025",
    createdAt: daysAgo(180),
    updatedAt: daysAgo(120),
  },
];

export const seedPsychologicalSessions: PsychologicalSession[] = [
  {
    id: "psy-s-001",
    tenantId: TENANT_ID,
    followUpId: "psy-fu-001",
    studentId: "stu-003",
    studentName: "Mehdi Saïdi",
    psychologistId: "per-007",
    psychologistName: "Mme Leila Bensaïd",
    date: daysAgo(28),
    durationMinutes: 45,
    type: "initial",
    summary: "Premier contact. Établissement du cadre de travail. Écoute active sur les sources d'anxiété.",
    recommendations: "Exercices de respiration à pratiquer avant les contrôles.",
    nextSessionDate: daysAgo(21),
    conductedAt: daysAgo(28),
  },
  {
    id: "psy-s-002",
    tenantId: TENANT_ID,
    followUpId: "psy-fu-001",
    studentId: "stu-003",
    studentName: "Mehdi Saïdi",
    psychologistId: "per-007",
    psychologistName: "Mme Leila Bensaïd",
    date: daysAgo(21),
    durationMinutes: 45,
    type: "follow_up",
    summary: "Suite du suivi. Amélioration constatée de la gestion du stress. Travail sur la confiance en soi.",
    recommendations: "Continuer les exercices de respiration. Parler à l'enseignant pour aménagements.",
    nextSessionDate: daysFromNow(7),
    conductedAt: daysAgo(21),
  },
  {
    id: "psy-s-003",
    tenantId: TENANT_ID,
    followUpId: "psy-fu-002",
    studentId: "stu-010",
    studentName: "Imène Talbi",
    psychologistId: "per-007",
    psychologistName: "Mme Leila Bensaïd",
    date: daysAgo(18),
    durationMinutes: 50,
    type: "initial",
    summary: "Premier entretien. Évaluation de la situation familiale et scolaire.",
    recommendations: "Rencontres hebdomadaires pendant 6 semaines.",
    nextSessionDate: daysAgo(11),
    conductedAt: daysAgo(18),
  },
];

export const seedPsychologicalReports: PsychologicalReport[] = [
  {
    id: "psy-r-001",
    tenantId: TENANT_ID,
    followUpId: "psy-fu-003",
    studentId: "stu-014",
    studentName: "Sara Yahia",
    psychologistId: "per-007",
    psychologistName: "Mme Leila Bensaïd",
    title: "Bilan de fin de cycle primaire",
    period: "T3 2024-2025",
    content:
      "## Synthèse\n\nSara a montré une progression satisfaisante au cours de l'année. Les difficultés initiales d'organisation se sont estompées grâce aux stratégies mises en place.\n\n## Recommandations\n\n- Maintenir les routines établies\n- Encourager l'autonomie dans la gestion du matériel\n- Surveillance bienveillante lors du passage au CEM",
    sharedWithParent: true,
    sharedWithAdministration: true,
    createdAt: daysAgo(120),
  },
];

// ============================================================================
// Speech therapy follow-ups — 2 active
// ============================================================================

export const seedSpeechTherapyFollowUps: SpeechTherapyFollowUp[] = [
  {
    id: "ortho-fu-001",
    tenantId: TENANT_ID,
    studentId: "stu-007",
    studentName: "Khaled Mokrani",
    studentCode: "ELV-2025-0007",
    therapistId: "per-008",
    therapistName: "Mme Amel Kaci",
    reason: "Troubles de l'articulation sur les phonèmes /s/ et /ch/. Repérés par l'enseignant en lecture à voix haute.",
    startDate: daysAgo(25),
    endDate: null,
    status: "active",
    parentConsent: true,
    parentConsentDate: daysAgo(27),
    notes: "Séances bihebdomadaires de 30 min.",
    academicYearId: "ay-2025-2026",
    academicYearCode: "2025-2026",
    createdAt: daysAgo(25),
    updatedAt: daysAgo(8),
  },
  {
    id: "ortho-fu-002",
    tenantId: TENANT_ID,
    studentId: "stu-013",
    studentName: "Lina Haddad",
    studentCode: "ELV-2025-0013",
    therapistId: "per-008",
    therapistName: "Mme Amel Kaci",
    reason: "Bégaiement apparu récemment — évaluation initiale demandée par les parents.",
    startDate: daysAgo(10),
    endDate: null,
    status: "active",
    parentConsent: true,
    parentConsentDate: daysAgo(12),
    notes: "Phase d'évaluation.",
    academicYearId: "ay-2025-2026",
    academicYearCode: "2025-2026",
    createdAt: daysAgo(10),
    updatedAt: daysAgo(3),
  },
];

export const seedSpeechTherapyEvaluations: SpeechTherapyEvaluation[] = [
  {
    id: "ortho-e-001",
    tenantId: TENANT_ID,
    followUpId: "ortho-fu-001",
    studentId: "stu-007",
    studentName: "Khaled Mokrani",
    therapistId: "per-008",
    therapistName: "Mme Amel Kaci",
    date: daysAgo(24),
    type: "initial",
    articulation: 55,
    fluency: 75,
    comprehension: 90,
    expression: 70,
    summary: "Difficultés articulatoires confirmées sur les sifflantes et chuintantes. Compréhension préservée.",
    recommendations: "Rééducation articulatoire ciblée — 2 séances/semaine pendant 12 semaines.",
    conductedAt: daysAgo(24),
  },
  {
    id: "ortho-e-002",
    tenantId: TENANT_ID,
    followUpId: "ortho-fu-002",
    studentId: "stu-013",
    studentName: "Lina Haddad",
    therapistId: "per-008",
    therapistName: "Mme Amel Kaci",
    date: daysAgo(9),
    type: "initial",
    articulation: 80,
    fluency: 60,
    comprehension: 85,
    expression: 75,
    summary: "Bégaiement modulé — aggravation en situation de stress. Articulation globalement correcte.",
    recommendations: "Suivi hebdomadaire. Travail sur la respiration et le rythme.",
    conductedAt: daysAgo(9),
  },
];

export const seedSpeechTherapySessions: SpeechTherapySession[] = [
  {
    id: "ortho-s-001",
    tenantId: TENANT_ID,
    followUpId: "ortho-fu-001",
    studentId: "stu-007",
    studentName: "Khaled Mokrani",
    therapistId: "per-008",
    therapistName: "Mme Amel Kaci",
    date: daysAgo(22),
    durationMinutes: 30,
    exercises: "Échauffement articulatoire. Répétition de syllabes avec /s/ et /ch/. Lecture de mots cibles.",
    observations: "Bonne coopération. Difficulté persistante sur le phonème /ch/ en position initiale.",
    homework: "Pratiquer 5 min/jour la fiche d'exercices /s/ fournie.",
    progress: "improving",
    nextSessionDate: daysAgo(18),
    conductedAt: daysAgo(22),
  },
  {
    id: "ortho-s-002",
    tenantId: TENANT_ID,
    followUpId: "ortho-fu-001",
    studentId: "stu-007",
    studentName: "Khaled Mokrani",
    therapistId: "per-008",
    therapistName: "Mme Amel Kaci",
    date: daysAgo(18),
    durationMinutes: 30,
    exercises: "Révision /s/. Introduction des mots avec /ch/ en position médiane. Jeu de devinettes.",
    observations: "Progrès nets sur /s/. /ch/ reste à travailler.",
    homework: "Continuer la fiche /s/. Ajouter 3 mots avec /ch/ à répéter devant le miroir.",
    progress: "improving",
    nextSessionDate: daysAgo(14),
    conductedAt: daysAgo(18),
  },
  {
    id: "ortho-s-003",
    tenantId: TENANT_ID,
    followUpId: "ortho-fu-002",
    studentId: "stu-013",
    studentName: "Lina Haddad",
    therapistId: "per-008",
    therapistName: "Mme Amel Kaci",
    date: daysAgo(7),
    durationMinutes: 45,
    exercises: "Exercices de respiration diaphragmatique. Lecture lente de textes courts.",
    observations: "Bégaiement réduit en lecture lente. Reste présent en parole spontanée.",
    homework: "Lire 1 paragraphe/jour en mode lent devant un parent.",
    progress: "stable",
    nextSessionDate: daysFromNow(7),
    conductedAt: daysAgo(7),
  },
];
