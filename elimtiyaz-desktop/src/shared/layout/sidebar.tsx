import { AnimatedSchoolMark } from "../ui/particle-canvas";
/**
 * App sidebar — primary navigation (plan §03.02).
 *
 * Persistent left sidebar with 4 Hubs + Personnel + Settings.
 * Show only enabled sections. Direct route checks remain independent.
 *
 * T-541 / OPS-324 (180th session): the Routing (Tournées) entry is REMOVED —
 * the GPS Tournee driver feature was retired entirely from both clients.
 */
import { NavLink, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  LayoutDashboard,
  Users,
  GraduationCap,
  Wallet,
  UserCog,
  Workflow as WorkflowIcon,
  Settings,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import { cn } from "../ui/cn";
import {
  Dashboard,
  Crm,
  Academics,
  Financials,
  Personnel,
  WorkflowAutomation,
  Settings as SettingsNode,
} from "../../core/rbac/feature-registry";
import { useAuth } from "../../app/providers/auth-provider";
import { evaluate, alwaysOnFlagProvider } from "../../core/rbac/feature-gate";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "../ui/tooltip";

interface SidebarItemDef {
  node: typeof Dashboard;
  icon: LucideIcon;
  to: string;
}

const ITEMS: SidebarItemDef[] = [
  { node: Dashboard, icon: LayoutDashboard, to: "/" },
  { node: Crm, icon: Users, to: "/crm" },
  { node: Academics, icon: GraduationCap, to: "/academics" },
  { node: Financials, icon: Wallet, to: "/financials" },
  { node: Personnel, icon: UserCog, to: "/personnel" },
  { node: WorkflowAutomation, icon: WorkflowIcon, to: "/workflow" },
  { node: SettingsNode, icon: Settings, to: "/settings" },
];

export function Sidebar() {
  const { t } = useTranslation();
  const location = useLocation();
  const { session } = useAuth();
  const [collapsed, setCollapsed] = useState(false);

  return (
    <aside
      className="flex h-full flex-col border-r border-border bg-surface-panel transition-all duration-200"
      style={{ width: collapsed ? "var(--sidebar-width-collapsed)" : "var(--sidebar-width)" }}
    >
      <div className={`flex h-[var(--topbar-height)] shrink-0 items-center gap-2 border-b border-border ${collapsed ? "justify-center" : "px-4"}`}>
        <div className="size-10 shrink-0" role={collapsed ? "img" : undefined} aria-label={collapsed ? "El-Imtiyaz" : undefined}><AnimatedSchoolMark compact /></div>
        {!collapsed && (
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground truncate">El-Imtiyaz</p>
            <p className="text-[10px] text-muted-foreground truncate">Desktop Terminal</p>
          </div>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 overflow-y-auto p-2 no-scrollbar">
        <ul className="space-y-1">
          {ITEMS.map((item) => {
            if (evaluate(item.node.requirement, { session, flags: alwaysOnFlagProvider }).kind !== "enabled") return null;
            const label = labelFor(item.node.id, t);
            const isActive = location.pathname === item.to ||
              (item.to !== "/" && location.pathname.startsWith(item.to));
            return (
              <li key={item.node.id}>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <NavLink
                        to={item.to}
                        className={cn(
                          "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors",
                          "hover:bg-accent/10",
                          isActive && "bg-primary/15 text-primary font-medium",
                          !isActive && "text-muted-foreground",
                          collapsed && "justify-center px-0",
                        )}
                        title={collapsed ? label : undefined}
                        aria-label={collapsed ? label : undefined}
                      >
                        <item.icon className="h-4 w-4 shrink-0" />
                        {!collapsed && <span className="truncate">{label}</span>}
                      </NavLink>
                    </TooltipTrigger>
                    {collapsed && (
                      <TooltipContent side="right">{label}</TooltipContent>
                    )}
                  </Tooltip>
                </TooltipProvider>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Collapse toggle */}
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        className="flex h-10 items-center justify-center border-t border-border text-muted-foreground hover:bg-accent/10 hover:text-foreground transition-colors"
        aria-expanded={!collapsed}
        aria-label={t(collapsed ? "nav.expand" : "nav.collapse")}
      >
        {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
      </button>
    </aside>
  );
}

function labelFor(nodeId: string, t: (key: string) => string): string {
  const map: Record<string, string> = {
    "section.dashboard": t("nav.dashboard"),
    "section.crm": t("nav.crm"),
    "section.academics": t("nav.academics"),
    "section.financials": t("nav.financials"),
    "section.personnel": t("nav.personnel"),
    "section.workflow_automation": t("nav.workflow"),
    "section.settings": t("nav.settings"),
  };
  return map[nodeId] ?? nodeId;
}
