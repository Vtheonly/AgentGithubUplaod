import { EDIT_CONFLICT, useEditBaseline } from "./use-edit-baseline";
/**
 * EditParentModal — edit form for an existing parent.
 *
 * FIX (missing editing feature): `updateParent` existed in every repository
 * implementation but NO UI ever called it. This modal wires the parent
 * drawer's "Modifier" action to `repos.parents.updateParent`.
 *
 * Editable fields: identity (prénom/nom), contact (téléphone/WhatsApp/e-mail),
 * profession, address, transport zone, and preferred language.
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../shared/ui/select";
import {
  TRANSPORT_DESTINATIONS,
  TRANSPORT_DESTINATION_LABELS_FR,
  type TransportDestination,
  type Parent,
} from "../../domain/model/parent";

/** Sentinel for "no transport zone" — Radix Select forbids empty values. */
const NO_TRANSPORT = "__none__";

// T-399 (83rd session): the validators are EXPORTED so the test-data
// autofill suite pins its generator output against the REAL form
// validators (never a re-typed copy — §6). Additive change only.
export const PHONE_RE = /^[+]?[0-9\s]{8,15}$/;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const LANGUAGE_LABELS = { fr: "Français", ar: "العربية", en: "English" } as const;

export function EditParentModal({
  parentId,
  open,
  onOpenChange,
}: {
  parentId: string | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const repos = useRepositories();
  const toast = useToast();
  const { session } = useAuth();
  const liveRecord = useObservable(
    () => repos.parents.observeById(parentId ?? ""),
    [parentId],
  );

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [occupation, setOccupation] = useState("");
  const [address, setAddress] = useState("");
  const [transportDestination, setTransportDestination] = useState<string>(NO_TRANSPORT);
  const [preferredLanguage, setPreferredLanguage] = useState<"fr" | "ar" | "en">("fr");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const { record: parent, stale } = useEditBaseline(open, parentId, liveRecord);
  const blocked = saving || stale || !parent;

  // Re-seed the form whenever the modal opens or the target parent changes.
  useEffect(() => {
    if (!open || !parent) return;
    setFirstName(parent.firstName);
    setLastName(parent.lastName);
    setPhone(parent.phone);
    setWhatsapp(parent.whatsapp ?? "");
    setEmail(parent.email ?? "");
    setOccupation(parent.occupation ?? "");
    setAddress(parent.address ?? "");
    setTransportDestination(parent.transportDestination ?? NO_TRANSPORT);
    setPreferredLanguage(parent.preferredLanguage);
    setErrors({});
  }, [open, parent]);

  // Do not re-submit or revalidate legacy placeholders on unrelated edits.
  const contacts = {
    ...(phone.trim() === parent?.phone?.trim() ? {} : { phone: phone.trim() }),
    ...(whatsapp.trim() === (parent?.whatsapp ?? "").trim() ? {} : { whatsapp: whatsapp.trim() || null }),
    ...(email.trim() === (parent?.email ?? "").trim() ? {} : { email: email.trim() || null }),
  };

  function validate(): boolean {
    const e: Record<string, string> = {};
    // T-662: legacy imports legitimately carry an empty first_name (the
    // TUTEUR rules store the family name only). An UNCHANGED empty prénom
    // must not block an unrelated edit — the same "do not revalidate legacy
    // placeholders" rule as the contacts above. Only CLEARING a prénom that
    // actually had one is an error.
    if (!firstName.trim() && (parent?.firstName ?? "").trim() !== "") e.firstName = "Prénom requis";
    if (!lastName.trim()) e.lastName = "Nom requis";
    if (contacts.phone === "") e.phone = "Téléphone requis";
    else if (contacts.phone && !PHONE_RE.test(contacts.phone)) e.phone = "Format invalide (8-15 chiffres)";
    if (contacts.whatsapp && !PHONE_RE.test(contacts.whatsapp)) e.whatsapp = "Format invalide";
    if (contacts.email && !EMAIL_RE.test(contacts.email)) e.email = "E-mail invalide";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit() {
    if (blocked || !parentId || !session || !parent) return;
    if (!validate()) return;
    setSaving(true);
    try {
      const result = await repos.parents.updateParent(parentId, {
        ...personNameEdit(parent, { firstName, lastName }),
        ...contacts,
        ...(occupation.trim() === (parent.occupation ?? "").trim() ? {} : { occupation: occupation.trim() || null }),
        ...(address.trim() === (parent.address ?? "").trim() ? {} : { address: address.trim() || null }),
        ...(transportDestination === (parent.transportDestination ?? NO_TRANSPORT) ? {} : {
          transportDestination: transportDestination === NO_TRANSPORT ? null : (transportDestination as TransportDestination),
        }),
        ...(preferredLanguage === parent.preferredLanguage ? {} : { preferredLanguage }),
      }, parent.updatedAt);
      if (result.ok) {
        toast.showSuccess(
          "Parent modifié",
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
      title="Modifier le parent"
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
        <FormField label="Nom" required error={errors.lastName}>
          <Input value={lastName} onChange={(e) => setLastName(e.target.value)} />
        </FormField>
        <FormField label="Téléphone" required error={errors.phone}>
          <Input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="0550 12 34 56"
            className="font-mono"
          />
        </FormField>
        <FormField label="WhatsApp" error={errors.whatsapp}>
          <Input
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            placeholder="0550 12 34 56"
            className="font-mono"
          />
        </FormField>
        <FormField label="E-mail" error={errors.email}>
          <Input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="parent@example.com"
          />
        </FormField>
        <FormField label="Profession">
          <Input
            value={occupation}
            onChange={(e) => setOccupation(e.target.value)}
            placeholder="Ingénieur"
          />
        </FormField>
        <FormField label="Adresse" className="md:col-span-2">
          <Input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Cité 200 logements, Boumerdès"
          />
        </FormField>
        <FormField label="Zone transport" hint="Utilisée pour la tarification du transport">
          <Select value={transportDestination} onValueChange={setTransportDestination}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_TRANSPORT}>Aucune zone</SelectItem>
              {TRANSPORT_DESTINATIONS.map((d) => (
                <SelectItem key={d} value={d}>{TRANSPORT_DESTINATION_LABELS_FR[d]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Langue préférée" htmlFor="edit-parent-language">
          <Select
            value={preferredLanguage}
            onValueChange={(v) => setPreferredLanguage(v as "fr" | "ar" | "en")}
          >
            <SelectTrigger id="edit-parent-language">
              <SelectValue>{LANGUAGE_LABELS[preferredLanguage]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(LANGUAGE_LABELS).map(([code, label]) => (
                <SelectItem key={code} value={code}>{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      </div>
      {parent && (
        <p className="mt-3 text-[11px] text-muted-foreground">
          Code parent <span className="font-mono">{parent.code}</span> — non modifiable.
        </p>
      )}
    </UnifiedModal>
  );
}
