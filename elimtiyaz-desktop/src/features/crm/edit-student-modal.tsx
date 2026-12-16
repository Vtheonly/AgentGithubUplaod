import { EDIT_CONFLICT, useEditBaseline } from "./use-edit-baseline";
/**
 * EditStudentModal — edit form for an existing student.
 *
 * FIX (missing editing feature): `updateStudent` existed in every repository
 * implementation but NO UI ever called it — the CRM was read-only after
 * registration. This modal wires the student drawer's "Modifier" action to
 * `repos.students.updateStudent`, with validation + audit (repository-side).
 *
 * Editable fields: identity (prénom/nom/genre/date de naissance),
 * placement (niveau/année/classe), status, medical notes, transport tier,
 * and payment plan.
 */
import { personNameEdit, personDisplayName } from "../../domain/model/person";
import { useEffect, useState } from "react";
import { Pencil } from "lucide-react";
import { useRepositories } from "../../app/providers/repository-provider";
import { useToast } from "../../app/providers/toast-provider";
import { useAuth } from "../../app/providers/auth-provider";
import { useObservable } from "../../shared/hooks/use-observable";
import { UnifiedModal } from "../../shared/ui/unified-modal";
import { FormField } from "../../shared/ui/form-field";
import { Input } from "../../shared/ui/input";
import { Textarea } from "../../shared/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../shared/ui/select";
import {
  GRADE_LEVEL_LABELS_FR,
  LEVEL_LABELS_FR,
  STUDENT_STATUS_LABELS_FR,
  academicLevelFromGradeLevel,
  gradeYearFromGradeLevel,
  type GradeLevel,
  type Student,
  type StudentStatus,
} from "../../domain/model/student";
import {
  findFiliere,
  getFilieresForGrade,
  getSpecialitesForFiliere,
  trackLabelFr,
} from "../../domain/model/filiere";
import type { Gender } from "../../domain/model/parent";
import type { PaymentPlan } from "../../domain/model/payment";
import {
  TRANSPORT_DESTINATIONS,
  TRANSPORT_DESTINATION_LABELS_FR,
  type TransportDestination,
} from "../../domain/model/parent";

/** Sentinel for "no transport" — Radix Select forbids empty-string values. */
const NO_TRANSPORT = "__none__";
/** Sentinel for "no class assigned". */
const NO_CLASS = "__unassigned__";
/**
 * Sentinel for "no filière" — the CATALOG'S OWN untagged code ("Générale"
 * is a real catalog entry applicable at every grade), never a foreign
 * token. T-407 fix: the previous "__general__" token matched NO SelectItem
 * (every untagged — pre-0107 — student rendered a BLANK trigger), and
 * picking the real « Générale » option set the state to the catalog code
 * "general", which the submit mapping then persisted as the literal
 * "general" instead of the canonical NULL. With the catalog code as the
 * sentinel BOTH defects close: the trigger shows « Générale » for untagged
 * students, and the submit mapping produces NULL (the SQL/mock layers
 * normalize "general" → NULL, but the UI must send the canonical form).
 */
const NO_FILIERE = "general";
/** Sentinel for "no spécialité". */
const NO_SPECIALITE = "__none__";

export function EditStudentModal({
  studentId,
  open,
  onOpenChange,
}: {
  studentId: string | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const repos = useRepositories();
  const toast = useToast();
  const { session } = useAuth();
  const liveRecord = useObservable(
    () => repos.students.observeById(studentId ?? ""),
    [studentId],
  );
  const classes = useObservable(() => repos.classes.observe(), []);

  const [middleName, setMiddleName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [gender, setGender] = useState<Gender>("unspecified");
  const [birthDate, setBirthDate] = useState("");
  const [gradeLevel, setGradeLevel] = useState<GradeLevel>("1ap");
  const [filiereCode, setFiliereCode] = useState<string>(NO_FILIERE);
  const [specialiteCode, setSpecialiteCode] = useState<string>(NO_SPECIALITE);
  const [classId, setClassId] = useState<string>(NO_CLASS);
  const [status, setStatus] = useState<StudentStatus>("active");
  const [medicalNotes, setMedicalNotes] = useState("");
  const [transportDestination, setTransportDestination] = useState<string>(NO_TRANSPORT);
  const [paymentPlan, setPaymentPlan] = useState<PaymentPlan>("tranches");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const { record: student, stale } = useEditBaseline(open, studentId, liveRecord);
  const blocked = saving || stale || !student;

  // Re-seed the form whenever the modal opens or the target student changes.
  useEffect(() => {
    if (!open || !student) return;
    setMiddleName(student.middleName ?? "");
    setFirstName(student.firstName);
    setLastName(student.lastName);
    setGender(student.gender);
    setBirthDate(student.birthDate ?? "");
    setGradeLevel(student.gradeLevel);
    setFiliereCode(student.filiereCode ?? NO_FILIERE);
    setSpecialiteCode(student.specialiteCode ?? NO_SPECIALITE);
    setClassId(student.classId ?? NO_CLASS);
    setStatus(student.status);
    setMedicalNotes(student.medicalNotes ?? "");
    setTransportDestination(
      (student.transportTier as TransportDestination | null) ?? NO_TRANSPORT,
    );
    setPaymentPlan(student.paymentPlan);
    setErrors({});
  }, [open, student]);

  // T-401: the filières available for the selected grade (the canonical
  // catalog, not a page-local list) + the spécialités under the selection.
  // A stored filière outside the grade's list stays selectable (legacy
  // data must remain visible/erasable, never silently dropped).
  const filieresForGrade = getFilieresForGrade(gradeLevel);
  const storedFiliere =
    filiereCode !== NO_FILIERE && !filieresForGrade.some((f) => f.code === filiereCode)
      ? findFiliere(filiereCode)
      : undefined;
  const filiereOptions = storedFiliere ? [...filieresForGrade, storedFiliere] : filieresForGrade;
  const specialites = getSpecialitesForFiliere(
    filiereCode === NO_FILIERE ? null : filiereCode,
  );

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (!firstName.trim()) e.firstName = "Prénom requis";
    if (!lastName.trim()) e.lastName = "Nom requis";
    if (student?.birthDate && !birthDate) e.birthDate = "Date de naissance requise";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit() {
    if (blocked || !studentId || !session || !student) return;
    if (!validate()) return;
    setSaving(true);
    try {
      const result = await repos.students.updateStudent(studentId, {
        ...personNameEdit(student, { firstName, lastName, middleName }),
        // A name correction must not re-post inferred defaults from an imported
        // profile. Sending status, for example, also rewrites is_active in SQL.
        ...(gender === student.gender ? {} : { gender }),
        ...(birthDate === (student.birthDate ?? "") ? {} : { birthDate }),
        ...(gradeLevel === student.gradeLevel ? {} : {
          level: academicLevelFromGradeLevel(gradeLevel),
          gradeYear: gradeYearFromGradeLevel(gradeLevel),
          gradeLevel,
        }),
        ...(filiereCode === (student.filiereCode ?? NO_FILIERE) ? {} : {
          filiereCode: filiereCode === NO_FILIERE ? null : filiereCode,
        }),
        ...(specialiteCode === (student.specialiteCode ?? NO_SPECIALITE) ? {} : {
          specialiteCode: specialiteCode === NO_SPECIALITE ? null : specialiteCode,
        }),
        ...(classId === (student.classId ?? NO_CLASS) ? {} : { classId: classId === NO_CLASS ? null : classId }),
        ...(medicalNotes.trim() === (student.medicalNotes ?? "").trim() ? {} : { medicalNotes: medicalNotes.trim() || null }),
        ...(transportDestination === (student.transportTier ?? NO_TRANSPORT) ? {} : {
          transportTier: transportDestination === NO_TRANSPORT ? null : transportDestination,
        }),
        ...(status === student.status ? {} : { status }),
        ...(paymentPlan === student.paymentPlan ? {} : { paymentPlan }),
      }, student.updatedAt);
      if (result.ok) {
        toast.showSuccess(
          "Élève modifié",
          `${personDisplayName(result.value)} a été mis à jour.`,
        );
        onOpenChange(false);
      } else {
        toast.showError("Échec de la modification", result.error.userMessage);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <UnifiedModal
      open={open}
      onOpenChange={onOpenChange}
      variant="dialog"
      size="md"
      icon={Pencil}
      iconTone="primary"
      title="Modifier l'élève"
      description="Les changements sont tracés dans le journal d'audit."
      submitLabel="Enregistrer"
      submitIcon={Pencil}
      onSubmit={submit}
      submitLoading={saving}
      submitDisabled={blocked}
    >
      {stale && !saving && (
        <p role="alert" className="text-sm text-destructive">
          {EDIT_CONFLICT}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <FormField label="Prénom" required error={errors.firstName}>
          <Input value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        </FormField>
        <FormField label="Deuxième prénom">
          <Input aria-label="Deuxième prénom" value={middleName} onChange={(e) => setMiddleName(e.target.value)} />
        </FormField>
        <FormField label="Nom" required error={errors.lastName}>
          <Input value={lastName} onChange={(e) => setLastName(e.target.value)} />
        </FormField>
        <FormField label="Genre">
          <Select value={gender} onValueChange={(v) => setGender(v as Gender)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="male">Garçon</SelectItem>
              <SelectItem value="female">Fille</SelectItem>
              <SelectItem value="unspecified">Non spécifié</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Date de naissance" required={!!student?.birthDate} error={errors.birthDate}>
          <Input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
        </FormField>
        <FormField
          label="Niveau scolaire"
          hint={`${LEVEL_LABELS_FR[academicLevelFromGradeLevel(gradeLevel)]} · Année ${gradeYearFromGradeLevel(gradeLevel)}`}
        >
          <Select value={gradeLevel} onValueChange={(v) => setGradeLevel(v as GradeLevel)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(GRADE_LEVEL_LABELS_FR) as GradeLevel[]).map((g) => (
                <SelectItem key={g} value={g}>{GRADE_LEVEL_LABELS_FR[g]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField
          label="Filière"
          hint={
            filieresForGrade.length <= 1
              ? "Aucune filière pour ce niveau (cours commun)"
              : storedFiliere
                ? "La filière actuelle ne s'applique pas à ce niveau"
                : undefined
          }
        >
          <Select
            value={filiereCode}
            onValueChange={(v) => {
              setFiliereCode(v);
              // The spécialité depends on the filière — reset when it changes.
              setSpecialiteCode(NO_SPECIALITE);
            }}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {filiereOptions.map((f) => (
                <SelectItem key={f.code} value={f.code}>{f.labelFr}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        {specialites.length > 0 && (
          <FormField label="Spécialité" hint={`Subdivision de ${trackLabelFr(filiereCode)}`}>
            <Select value={specialiteCode} onValueChange={setSpecialiteCode}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_SPECIALITE}>Aucune</SelectItem>
                {specialites.map((sp) => (
                  <SelectItem key={sp.code} value={sp.code}>{sp.labelFr}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        )}
        <FormField label="Classe" hint="Non assignée si aucune sélection">
          <Select value={classId} onValueChange={setClassId}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_CLASS}>Non assignée</SelectItem>
              {classes
                .filter((c) => c.isActive !== false)
                .map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Statut">
          <Select value={status} onValueChange={(v) => setStatus(v as StudentStatus)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(STUDENT_STATUS_LABELS_FR) as StudentStatus[]).map((s) => (
                <SelectItem key={s} value={s}>{STUDENT_STATUS_LABELS_FR[s]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Zone transport" hint="Sans transport si aucune sélection">
          <Select
            value={transportDestination}
            onValueChange={setTransportDestination}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_TRANSPORT}>Sans transport</SelectItem>
              {TRANSPORT_DESTINATIONS.map((d) => (
                <SelectItem key={d} value={d}>{TRANSPORT_DESTINATION_LABELS_FR[d]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Plan de paiement" hint="Scolarité : 3 tranches ou année complète">
          <Select value={paymentPlan} onValueChange={(v) => setPaymentPlan(v as PaymentPlan)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {/* E2.6 / BUG-027: the REAL policy — 5% of the scolarité
                  before June 30 of the start year (EARLY_PAYMENT_RATE /
                  earlyPaymentCutoff, school-price-matrix.ts), FI and
                  transport excluded. The old copy overstated the discount
                  and claimed a fixed-percentage split no era ever applied. */}
              <SelectItem value="tranches">3 tranches (montants par le barème)</SelectItem>
              <SelectItem value="full_annual">Année complète (−5 % de la scolarité avant le 30 juin)</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Notes médicales" className="md:col-span-2">
          <Textarea
            value={medicalNotes}
            onChange={(e) => setMedicalNotes(e.target.value)}
            placeholder="Allergies, conditions particulières…"
            rows={2}
          />
        </FormField>
      </div>
      {student && (
        <p className="mt-3 text-[11px] text-muted-foreground">
          Code élève <span className="font-mono">{student.code}</span> — non modifiable.
        </p>
      )}
    </UnifiedModal>
  );
}
