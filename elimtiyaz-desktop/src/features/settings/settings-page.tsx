import { useEffect, useState, type ReactElement } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { Settings, Shield, Bot, Database, Tag, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { useAuth } from "../../app/providers/auth-provider";
import { Role } from "../../core/rbac/roles";
import { Permission } from "../../core/rbac/permissions";
import { PageHeader } from "../../shared/layout/page-header";
import { PageTabs, PageTabList, PageTab, PageTabContent } from "../../shared/layout/page-tabs";
import { isSupabaseConfigured, useSupabase } from "../../infrastructure/supabase/backend-access";
import { DangerZoneCard } from "./danger-zone-card";
import { GeneralTab } from "./general-tab";
import { PricingTab } from "./pricing-tab";
import { AuditLogTab } from "./audit-log-tab";
import { RbacMatrixEditor } from "./rbac-matrix-editor";
import { ApprovalsTab } from "./approvals-tab";
import { AccountsTab } from "./accounts-tab";
import { ConfigurationTab } from "./configuration-tab";
import { SyncTab } from "./sync-tab";
import { AIConfigTab } from "../../ai/ui/ai-config-tab";
import { BackupTab } from "./backup-tab";
import { ExperimentalTab } from "./experimental-tab";
import { SupabaseDiagnosticsTab, CrudTestTab } from "./supabase-diagnostics";

interface Section {
  id: string;
  label: string;
  content: ReactElement;
  visible?: boolean;
}
interface Group {
  label: string;
  icon: LucideIcon;
  sections: Section[];
}

export function SettingsPage() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const [params, setParams] = useSearchParams();
  const admin = session?.role === Role.SuperAdmin;
  const pricing = session?.permissions.has(Permission.ManagePricing) ||
    session?.permissions.has(Permission.ViewFinancials);
  const shared = admin && useSupabase && isSupabaseConfigured();

  // Each destination has one owner. Only the selected section mounts and loads data.
  const catalog: Group[] = [
    { label: t("settings.general"), icon: Settings, sections: [
      { id: "general", label: t("settings.general"), content: <GeneralTab /> },
    ] },
    { label: t("settings.pricing"), icon: Tag, sections: [
      { id: "pricing", label: t("settings.sections.prices"), content: <PricingTab />, visible: !!pricing },
      { id: "debt", label: t("settings.sections.debt"), content: <ConfigurationTab scope="debt" />, visible: shared },
    ] },
    { label: t("settings.sections.access"), icon: Shield, sections: [
      { id: "accounts", label: t("settings.sections.accounts"), content: <AccountsTab />, visible: admin },
      { id: "approvals", label: t("settings.sections.approvals"), content: <ApprovalsTab />, visible: admin || session?.role === Role.SupportStaff },
      { id: "rbac", label: t("settings.sections.permissions"), content: <RbacMatrixEditor /> },
      { id: "audit", label: t("settings.audit"), content: <AuditLogTab />, visible: admin || session?.role === Role.FinancialOfficer },
    ] },
    { label: t("settings.sections.data"), icon: Database, sections: [
      { id: "sync", label: t("settings.sections.sync"), content: <SyncTab /> },
      { id: "backup", label: t("settings.sections.exports"), content: <BackupTab /> },
      { id: "schedule", label: t("settings.sections.schedule"), content: <ConfigurationTab scope="backup" />, visible: shared },
    ] },
    { label: t("settings.ai"), icon: Bot, sections: [
      { id: "ai", label: t("settings.sections.desktop"), content: <AIConfigTab />, visible: admin || !!session?.permissions.has(Permission.ManageAIConfig) },
      { id: "proxy", label: t("settings.sections.server"), content: <ConfigurationTab scope="ai" />, visible: shared },
    ] },
    { label: t("settings.sections.system"), icon: SlidersHorizontal, sections: [
      { id: "config", label: t("settings.sections.connection"), content: <ConfigurationTab />, visible: admin },
      { id: "diagnostics", label: t("settings.sections.diagnostics"), content: <SupabaseDiagnosticsTab />, visible: shared },
      { id: "crud", label: t("settings.sections.crud"), content: <CrudTestTab />, visible: shared },
      { id: "maintenance", label: t("settings.sections.maintenance"), content: <DangerZoneCard />, visible: shared },
      { id: "experimental", label: t("settings.sections.experimental"), content: <ExperimentalTab />, visible: admin },
    ] },
  ];
  const groups = catalog.map(group => ({
    ...group, sections: group.sections.filter(section => section.visible !== false),
  })).filter(group => group.sections.length);
  const sections = groups.flatMap(group => group.sections);
  const requested = params.get("tab");
  const target = sections.find(section => section.id === requested)?.id;
  // Preserve the current view when a caller removes the query or supplies an
  // unknown link. A known restricted link falls back without mounting its panel.
  const restricted = catalog.some(group => group.sections.some(s => s.id === requested)) && !target;
  const route = restricted || requested === "locked" ? "general" : target;
  const [last, setLast] = useState("general");
  useEffect(() => { if (route) setLast(route); }, [route]);
  const active = sections.find(section => section.id === (route ?? last)) ?? sections[0];
  const group = groups.find(g => g.sections.includes(active))!;
  function select(id: string) {
    const next = new URLSearchParams(params);
    next.set("tab", id);
    setParams(next);
  }

  return (
    <div className="flex flex-col h-full min-w-0">
      <PageHeader title={t("nav.settings")} />
      <PageTabs
        activationMode="manual"
        value={group.sections[0].id}
        onValueChange={select}
        className="flex-1 flex flex-col px-[var(--page-gutter)] pb-3 min-h-0"
      >
        <PageTabList scrollable aria-label={t("nav.settings")}>
          {groups.map(g => (
            <PageTab key={g.sections[0].id} value={g.sections[0].id} label={g.label} icon={g.icon} />
          ))}
        </PageTabList>
        {group.sections.length > 1 && (
          <nav aria-label={group.label} className="flex flex-wrap gap-x-5 gap-y-1 py-2">
            {group.sections.map(section => (
              <button key={section.id} type="button" aria-current={active === section ? "page" : undefined}
                className="py-1.5 text-sm text-muted-foreground hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-primary"
                onClick={() => { if (section !== active) select(section.id); }}>
                {section.label}
              </button>
            ))}
          </nav>
        )}
        <PageTabContent key={JSON.stringify([session?.tenantId, session?.userId, active.id])}
          value={group.sections[0].id} scrollable={active.id !== "audit"}>
          {active.content}
        </PageTabContent>
      </PageTabs>
    </div>
  );
}
