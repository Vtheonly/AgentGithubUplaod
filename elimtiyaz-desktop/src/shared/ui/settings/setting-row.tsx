/**
 * E6.11 (DUP-030 / SET-U1) — SettingRow moved to `shared/ui/settings/`
 * (the shared settings-ceremony family). This file is the stable BARREL:
 * existing import sites keep their paths; the implementation lives in
 * the shared module.
 */
import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Label } from "../../ui/label";
import { Textarea } from "../../ui/textarea";
import { Badge } from "../../ui/badge";
import { Switch } from "../../ui/switch";
import { StatusChip } from "../../ui/status-chip";
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from "../../ui/select";
import type { SystemSetting } from "../../../infrastructure/system-config";

export interface SettingRowProps {
  setting: SystemSetting;
  readOnly: boolean;
  onEditSecret: () => void;
  onUpdateValue: (value: unknown) => void;
}

export function SettingRow({ setting, readOnly, onEditSecret, onUpdateValue }: SettingRowProps) {
  const saved = initialLocalValue(setting);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const localValue = draft ?? saved;
  const hasChanges = localValue !== saved;
  useEffect(() => {
    if (draft === saved) setDraft(null);
  }, [draft, saved]);

  const handleSave = async () => {
    if (readOnly || saving || !hasChanges) return;
    const value = coerceValue(setting, localValue);
    if (value === undefined || (setting.is_required && !localValue.trim())) {
      setError("Valeur invalide. Vérifiez le format du champ.");
      return;
    }
    if (typeof value === "number" && (
      (setting.validation_min != null && value < setting.validation_min) ||
      (setting.validation_max != null && value > setting.validation_max)
    )) {
      setError("Valeur hors des limites autorisées.");
      return;
    }
    setSaving(true);
    try {
      // The refreshed persisted value acknowledges the draft. A rejected
      // write or a refresh of a different row must leave it editable.
      await onUpdateValue(value);
    } catch {
      setError("Échec de l’enregistrement. Réessayez.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border border-border p-3 space-y-2">
      <SettingRowHeader setting={setting} />

      <SettingRowControl
        setting={setting}
        readOnly={readOnly || saving}
        localValue={localValue}
        hasChanges={hasChanges}
        onLocalValueChange={(v) => { setDraft(v === saved ? null : v); setError(""); }}
        onEditSecret={onEditSecret}
        onSave={handleSave}
      />

      {error && <p role="alert" className="text-sm text-status-danger">{error}</p>}
      <SettingRowValidationHints setting={setting} />
    </div>
  );
}

function initialLocalValue(setting: SystemSetting): string {
  if (setting.value_type === "boolean") return String(setting.value === true);
  if (setting.value == null) return "";
  return typeof setting.value === "string" && setting.value_type !== "json"
    ? setting.value
    : JSON.stringify(setting.value ?? "");
}

function coerceValue(setting: SystemSetting, localValue: string): unknown {
  if (setting.value_type === "number") {
    const n = Number(localValue);
    return localValue.trim() && Number.isFinite(n) ? n : undefined;
  }
  if (setting.value_type === "boolean") return localValue === "true";
  if (setting.value_type === "json") {
    try { return JSON.parse(localValue); } catch { return undefined; }
  }
  return localValue;
}

function SettingRowHeader({ setting }: { setting: SystemSetting }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <Label className="font-medium text-sm">{setting.label_fr}</Label>
          {setting.is_required && (
            <Badge variant="outline" className="text-[10px]">Requis</Badge>
          )}
          {setting.is_sensitive && (
            <Badge variant="secondary" className="text-[10px]">Secret</Badge>
          )}
          {setting.is_sensitive && (
            setting.is_configured ? (
              <StatusChip label="Configuré" tone="success" />
            ) : (
              <StatusChip label="Non configuré" tone="warning" />
            )
          )}
        </div>
        {setting.description_fr && (
          <p className="text-xs text-muted-foreground mt-1">{setting.description_fr}</p>
        )}
      </div>
    </div>
  );
}

interface SettingRowControlProps {
  setting: SystemSetting;
  readOnly: boolean;
  localValue: string;
  hasChanges: boolean;
  onLocalValueChange: (v: string) => void;
  onEditSecret: () => void;
  onSave: () => void;
}

function SettingRowControl(props: SettingRowControlProps) {
  const { setting, readOnly, localValue, hasChanges, onLocalValueChange, onEditSecret, onSave } = props;

  if (setting.is_sensitive) {
    return (
      <div className="flex items-center gap-2">
        <Input
          aria-label={setting.label_fr}
          type="password"
          value={setting.is_configured ? "********" : ""}
          readOnly
          placeholder="Non configuré"
          className="font-mono"
        />
        <Button size="sm" variant="outline" onClick={onEditSecret} disabled={readOnly}>
          {setting.is_configured ? "Modifier" : "Configurer"}
        </Button>
      </div>
    );
  }

  if (setting.value_type === "boolean") {
    return (
      <div className="flex items-center gap-3">
        <Switch
          aria-label={setting.label_fr}
          checked={localValue === "true"}
          onCheckedChange={(checked) => onLocalValueChange(checked ? "true" : "false")}
          disabled={readOnly}
        />
        <span className="text-sm">{localValue === "true" ? "Activé" : "Désactivé"}</span>
        {hasChanges && (
          <Button size="sm" onClick={onSave} className="ml-auto" disabled={readOnly}>
            <Save className="h-3 w-3 mr-1" />Enregistrer
          </Button>
        )}
      </div>
    );
  }

  if (setting.options && setting.options.length > 0) {
    return (
      <div className="flex items-center gap-2">
        <Select value={localValue} onValueChange={onLocalValueChange} disabled={readOnly}>
          <SelectTrigger aria-label={setting.label_fr} className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            {setting.options.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>{opt.label_fr}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasChanges && (
          <Button size="sm" onClick={onSave} disabled={readOnly}>
            <Save className="h-3 w-3 mr-1" />Enregistrer
          </Button>
        )}
      </div>
    );
  }

  if (setting.value_type === "json") {
    return (
      <div className="space-y-2">
        <Textarea aria-label={setting.label_fr}
          value={localValue}
          onChange={(e) => onLocalValueChange(e.target.value)}
          rows={3}
          className="font-mono text-xs"
          readOnly={readOnly}
        />
        {hasChanges && (
          <Button size="sm" onClick={onSave} disabled={readOnly}>
            <Save className="h-3 w-3 mr-1" />Enregistrer
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Input
        aria-label={setting.label_fr}
        type={setting.value_type === "number" ? "number" : "text"}
        value={localValue}
        onChange={(e) => onLocalValueChange(e.target.value)}
        placeholder={setting.is_required ? "Requis" : "Optionnel"}
        readOnly={readOnly}
        {...(setting.value_type === "number" && setting.validation_min !== null
          ? { min: setting.validation_min }
          : {})}
        {...(setting.value_type === "number" && setting.validation_max !== null
          ? { max: setting.validation_max }
          : {})}
      />
      {hasChanges && (
        <Button size="sm" onClick={onSave} disabled={readOnly}>
          <Save className="h-3 w-3 mr-1" />Enregistrer
        </Button>
      )}
    </div>
  );
}

function SettingRowValidationHints({ setting }: { setting: SystemSetting }) {
  return (
    <>
      {setting.validation_pattern && (
        <p className="text-[11px] text-muted-foreground">
          Format attendu: <code className="font-mono">{setting.validation_pattern}</code>
        </p>
      )}
      {setting.validation_min !== null && setting.validation_max !== null && (
        <p className="text-[11px] text-muted-foreground">
          Entre {setting.validation_min} et {setting.validation_max}
        </p>
      )}
    </>
  );
}
