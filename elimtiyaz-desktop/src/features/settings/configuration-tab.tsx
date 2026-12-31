import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../app/providers/auth-provider";
import { useToast } from "../../app/providers/toast-provider";
import { Role } from "../../core/rbac/roles";
import { Card, CardContent } from "../../shared/ui/card";
import { Button } from "../../shared/ui/button";
import { StatusChip } from "../../shared/ui/status-chip";
import { AlertTriangle, RefreshCw } from "lucide-react";
// E6.11 (DUP-030 / SET-U2): the load/save/toast ceremony lives in the ONE
// shared hook (the T-560 load-generation-ref gate + the consecutive-error
// dedupe are the hook's own contract now — the tab can no longer re-grow
// the hand-rolled ceremony).
import { useSettingsSection } from "../../shared/hooks/use-settings-section";
import { useEditModal } from "../../shared/hooks/use-edit-modal";
import {
  getLocalConfigService,
  getSystemConfigService,
  type LocalConfig,
  type SystemSetting,
} from "../../infrastructure/system-config";
import { isSupabaseConfigured, useSupabase, getSupabaseClient } from "../../infrastructure/supabase/backend-access";
import { ConnectionCard } from "./configuration/connection-card";
import { SettingsCard } from "./configuration/settings-card";
import { SecretEditModal } from "./configuration/secret-edit-modal";
import {
  CATEGORY_CARDS,
  buildCardCallbacks,
  filterByCategory,
} from "./configuration/category-cards";
import type { SecretEditState, ConnectionTestResult } from "./configuration/types";
import { categoryForKey } from "./configuration/types";
import { ConfirmModal } from "../../shared/ui/unified-modal";

const connected = useSupabase && isSupabaseConfigured();

type Scope = "services" | "debt" | "backup" | "ai";

export function ConfigurationTab({ scope = "services" }: { scope?: Scope }) {
  const { session } = useAuth();
  if (session?.role !== Role.SuperAdmin) return <AccessDeniedCard />;
  return <ConfigurationPanel key={scope} scope={scope} />;
}

function ConfigurationPanel({ scope }: { scope: Scope }) {
  const probe = useRef(0);
  const [saving, setSaving] = useState(false);
  const { showSuccess, showError } = useToast();

  const [secretEdit, setSecretEdit] = useState<SecretEditState | null>(null);

  // E6.11 (DUP-030 / SET-U6): the secret editor's save ceremony lives in
  // the ONE hook (isSaving + the result toasts + close-on-success + the
  // reload). The draft state stays the modal's own (SecretEditState).
  const secretModal = useEditModal<SecretEditState>({
    onSubmit: (draft) =>
      systemConfigService.updateSecret(
        categoryForKey(settings, draft.settingKey),
        draft.settingKey,
        draft.envVarName,
        draft.value,
        draft.label,
      ),
    closeOnSuccess: () => {
      setSecretEdit(null);
      void loadSettings();
    },
    successMessage: "Secret mis à jour — les Edge Functions prendront effet dans ~60 secondes.",
    validationError: (draft) =>
      draft.value.trim() === "" ? "La valeur ne peut pas être vide" : null,
  });
  const isSavingSecret = secretModal.isSaving;

  // Local config state (Supabase connection)
  const [localConfig, setLocalConfig] = useState<LocalConfig>({});
  const [isLoadingLocal, setIsLoadingLocal] = useState(true);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [connectionTestResult, setConnectionTestResult] = useState<ConnectionTestResult | null>(null);
  // E6.6 / DUP-034 (T-576): the reset confirmation — the former bare
  // `confirm()` (a blocking native dialog with no design-system styling,
  // invisible to the app's modal contract) replaced by the canonical
  // ConfirmModal preset.
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const localConfigService = useMemo(() => getLocalConfigService(), []);
  const systemConfigService = useMemo(
    () => getSystemConfigService(connected ? getSupabaseClient() : null),
    []
  );

  // E6.11 (DUP-030 / SET-U2): the ONE ceremony — load-on-mount + explicit
  // refresh only (the T-560 gate), the consecutive-error-toast dedupe, and
  // the save wrapper. The load callback is read through the hook's ref so
  // the service's memo identity can never re-fire it.
  const { rows: settings, isLoading, refresh: loadSettings } = useSettingsSection<SystemSetting[]>({
    load: async () => {
      if (!connected) {
        return { ok: true as const, value: [] as SystemSetting[] };
      }
      return scope === "services" ? systemConfigService.listAll() : systemConfigService.listByCategory(scope);
    },
    initial: [],
    loadErrorMessage: (userMessage) => `Erreur chargement paramètres: ${userMessage}`,
  });

  useEffect(() => {
    if (scope !== "services") return;
    let current = true;
    void localConfigService.read().then((result) => {
      if (!current) return;
      if (result.ok) setLocalConfig(result.value);
      else showError(result.error.userMessage);
      setIsLoadingLocal(false);
    });
    return () => { current = false; probe.current = 0; };
  }, [localConfigService, scope, showError]);

  const cardCallbacks = buildCardCallbacks(
    systemConfigService,
    showSuccess,
    showError,
    loadSettings,
    setSecretEdit,
    // T-443 (DEBT-101): the currently-loaded rows feed the debt-threshold
    // hierarchy validation (INV-16a — grace ≤ yellow ≤ red).
    settings,
  );

  return (
    <div className="space-y-6 max-w-4xl">
      <HeaderBadges
        isLoading={isLoading || saving}
        onRefresh={loadSettings}
      />

      {scope === "services" && <ConnectionCard
        localConfig={localConfig}
        isLoading={isLoadingLocal}
        isTesting={isTestingConnection}
        saving={saving}
        testResult={connectionTestResult}
        onConfigChange={(config) => {
          probe.current++;
          setIsTestingConnection(false);
          setConnectionTestResult(null);
          setLocalConfig(config);
        }}
        onTest={async () => {
          const request = ++probe.current;
          setIsTestingConnection(true);
          const result = await localConfigService.validateConnection(
            localConfig.supabase_url ?? "",
            localConfig.supabase_anon_key ?? ""
          );
          if (request !== probe.current) return;
          if (result.ok) {
            setConnectionTestResult(result.value);
            if (result.value.connected) {
              // OPS-318/Task-29 (T-392): surface the honest note — a 200 from
              // the anon probe proves reachability + key acceptance, NOT
              // authenticated data access (0 rows = RLS hiding them).
              const detail = result.value.note
                ? `Tenant(s) trouvé(s): ${result.value.tenantCount ?? 0} — ${result.value.note}`
                : `Tenant(s) trouvé(s): ${result.value.tenantCount ?? 0}`;
              showSuccess("Connexion Supabase réussie!", detail);
            } else {
              showError(`Échec connexion: ${result.value.error}`);
            }
          } else {
            setConnectionTestResult({ connected: false, error: result.error.message });
            showError(result.error.userMessage);
          }
          setIsTestingConnection(false);
        }}
        onSave={async () => {
          setSaving(true);
          const result = await localConfigService.saveConnectionAndRestart(
            localConfig.supabase_url ?? "",
            localConfig.supabase_anon_key ?? "",
            localConfig.supabase_use_supabase ?? false
          );
          setSaving(false);
          if (!result.ok) showError(result.error.userMessage);
        }}
        onReset={async () => {
          // E6.6 / DUP-034 (T-576): the ConfirmModal opens instead of the
          // bare confirm(); the destructive reset runs on its onConfirm.
          setResetConfirmOpen(true);
        }}
      />}

      {connected && CATEGORY_CARDS.filter(cfg =>
        scope === "services" ? ["email", "storage"].includes(cfg.category) : cfg.category === scope
      ).map(cfg => {
        const rows = filterByCategory(settings, cfg.category).filter(row =>
          !cfg.keys || cfg.keys.includes(row.key)
        );
        if (!rows.length && scope === "services") return null;
        return (
          <SettingsCard
            key={cfg.category}
            {...cfg}
            settings={rows}
            isLoading={isLoading || saving}
            onEditSecret={cardCallbacks.onEditSecret}
            onUpdateValue={async (setting, value) => {
              if (saving) return;
              setSaving(true);
              try { await cardCallbacks.onUpdateValue(setting, value); }
              finally { setSaving(false); }
            }}
          />
        );
      })}

      {secretEdit && (
        <SecretEditModal
          state={secretEdit}
          isSaving={isSavingSecret}
          onSave={secretModal.submit}
          onCancel={() => setSecretEdit(null)}
        />
      )}

      {/* E6.6 / DUP-034 (T-576): the reset confirmation — the canonical
          ConfirmModal replaces the bare blocking confirm(). */}
      <ConfirmModal
        open={resetConfirmOpen}
        onOpenChange={setResetConfirmOpen}
        title="Réinitialiser la configuration"
        description="Les réglages locaux seront effacés. Au redémarrage, l’application utilisera la configuration par défaut."
        confirmLabel="Réinitialiser"
        destructive
        onConfirm={async () => {
          const result = await localConfigService.resetAndRestart();
          if (!result.ok) showError(result.error.userMessage);
        }}
      />
    </div>
  );
}

function AccessDeniedCard() {
  return (
    <Card>
      <CardContent className="py-12">
        <div className="text-center space-y-2">
          <AlertTriangle className="h-12 w-12 mx-auto text-status-warning" />
          <h3 className="text-lg font-semibold">Accès refusé</h3>
          <p className="text-muted-foreground">
            Seuls les SuperAdmin peuvent configurer les paramètres système.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

function HeaderBadges({
  isLoading,
  onRefresh,
}: {
  isLoading: boolean;
  onRefresh: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <StatusChip label={connected ? "Supabase" : "Mode démonstration"} tone={connected ? "success" : "neutral"} />
      {connected && (
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          onClick={onRefresh}
          disabled={isLoading}
        >
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? "animate-spin" : ""}`} />
          Rafraîchir
        </Button>
      )}
    </div>
  );
}
