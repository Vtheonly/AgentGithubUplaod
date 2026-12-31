/**
 * App topbar — global search (Cmd+K), alerts bell, language switcher,
 * quick backup, profile menu, AI Copilot trigger (Ctrl+J / Cmd+J).
 *
 * Persistent across all hub pages. The search opens a command palette
 * (Cmd+K / Ctrl+K) for cross-entity navigation across 6 indexes:
 * parents, students, payments, expenses, audit entries, and personnel.
 *
 * Iteration 7 changes:
 *   - The Cmd+K palette now uses UnifiedModal variant="command-palette",
 *     eliminating the last raw <Dialog> exception in the codebase.
 *   - The search index now covers 6 entity types (was 2).
 *   - Recent searches are persisted to localStorage (max 8) and surfaced
 *     when the palette is opened with an empty query.
 *   - A language switcher is added between alerts and quick-backup.
 *   - All physical CSS properties (right-4, ml-auto) replaced with
 *     logical equivalents (end-4, ms-auto) for RTL support.
 *
 * T-261 (39th session): the Universal Copilot integration — a dedicated
 * "Assistant IA" button (permission UseAI), the global Ctrl+J / Cmd+J
 * shortcut, and the command palette's Enter-to-ask-the-AI action. The
 * blueprint's whole-sale Topbar replacement was REJECTED (it would have
 * deleted the palette, alerts, tenant switcher, language switcher, and
 * profile menu — §15.3); these are additive integrations instead.
 */
import { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Search,
  Bell,
  Database,
  User as UserIcon,
  UserCircle,
  LogOut,
  Settings as SettingsIcon,
  Command,
  Clock,
  Trash2,
  Wallet,
  Receipt,
  ScrollText,
  BookUser,
  Sparkles,
} from "lucide-react";
import { useAuth } from "../../app/providers/auth-provider";
import { useRepositories } from "../../app/providers/repository-provider";
import { useCopilotControls } from "../../ai/ui/ai-copilot-provider";
import { ROLE_LABELS_FR } from "../../core/rbac/roles";
import { formatRelative } from "../../core/format/date";
import {
  NOTIFICATION_TYPE_LABELS_FR,
  ALERT_PRIORITY_LABELS_FR,
  ALERT_PRIORITY_TONE,
  ALERT_SOURCE_LABELS_FR,
  sortAlertsByPriority,
  isAlertVisibleTo,
  type AppNotification,
} from "../../domain/model/operations";
import { Avatar, AvatarFallback } from "../ui/avatar";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Badge } from "../ui/badge";
import { StatusChip } from "../ui/status-chip";
import { UnifiedModal } from "../ui/unified-modal";
import { LanguageSwitcher } from "../../i18n/language-switcher";
import { TenantSwitcher } from "../../features/settings/tenant-switcher";
import { AlertDetailModal } from "../../features/dashboard/alert-detail-modal";
import { SyncIndicator } from "../../infrastructure/sync/sync-indicator";
import { AuditActivityToaster } from "./audit-activity-toaster";
import { cn } from "../ui/cn";
import {
  makeSearchIndex,
  loadRecentSearches,
  saveRecentSearch,
  clearRecentSearches,
  permittedSearchTypes,
  type SearchResult,
  type SearchResultType,
  type RecentSearch,
} from "../search-index";

const RESULT_TYPE_META: Record<SearchResultType, { label: string; icon: typeof UserIcon }> = {
  parent: { label: "Parents", icon: UserIcon },
  student: { label: "Élèves", icon: UserIcon },
  payment: { label: "Paiements", icon: Wallet },
  expense: { label: "Dépenses", icon: Receipt },
  audit: { label: "Audit", icon: ScrollText },
  personnel: { label: "Personnel", icon: BookUser },
};

export function Topbar() {
  const { session } = useAuth();
  // Remount before paint so cached labels and in-flight requests cannot
  // follow the previous account, school or grants into the next view.
  const scope = session && JSON.stringify([
    session.tenantId, session.userId, session.role, [...session.permissions].sort(),
  ]);
  return session ? <SessionTopbar key={scope} /> : null;
}

function SessionTopbar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { session, signOut } = useAuth();
  const repos = useRepositories();
  const copilot = useCopilotControls();
  const [searchOpen, setSearchOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  // Iteration 9: click-to-detail drawer (replaces "mark read only" behavior).
  const [detailAlert, setDetailAlert] = useState<AppNotification | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // T-542 / SEC-120: the search index is session-scoped — the palette
  // queries only the entity types THIS session's grants permit (the
  // unpermitted repositories are never touched). Rebuilt on session change
  // (e.g. role switch after re-sign-in).
  const searchIndex = useMemo(() => makeSearchIndex(repos, session), [repos, session]);

  // T-542: the palette chips + the recent-search rows render only the
  // permitted types — a restricted worker's empty state lists exactly what
  // they can search, and stale recents saved under a broader role are not
  // re-disclosed to a narrower one (localStorage survives role switches).
  const permittedTypes = useMemo(() => permittedSearchTypes(session), [session]);
  const visibleRecentSearches = useMemo(
    () => recentSearches.filter((r) => permittedTypes.includes(r.type)),
    [recentSearches, permittedTypes],
  );

  // Iteration 9: topbar bell shows only alerts visible to this session.
  // The list is sorted by priority (urgent first), then by recency.
  // T-052 (NOTIF-102): the badge counts unread across ALL visible alerts —
  // the 8-item slice is a DROPDOWN display limit only. Previously the count
  // was computed AFTER slicing, capping the badge at 8 even with 50 unread.
  const allVisibleNotifications = useMemo(() => {
    if (!session) return [];
    const visible = notifications.filter((n) =>
      isAlertVisibleTo(n, { userId: session.userId, role: session.role }),
    );
    return sortAlertsByPriority(visible);
  }, [notifications, session]);

  const visibleNotifications = useMemo(
    () => allVisibleNotifications.slice(0, 8),
    [allVisibleNotifications],
  );

  const unreadCount = useMemo(
    () => allVisibleNotifications.filter((n) => !n.readAt).length,
    [allVisibleNotifications],
  );

  // Subscribe to notifications (raw stream — filtering happens in visibleNotifications).
  useEffect(() => {
    const unsub = repos.notifications.observe().subscribe((items) => {
      setNotifications([...items]);
    });
    return unsub;
  }, [repos.notifications]);

  // Iteration 9: open the alert detail drawer when a topbar bell item is clicked.
  // Per spec §4.2: "Clicking any notification or alert (in the topbar or
  // notification feed) must open a dedicated detail modal/drawer displaying
  // the full context, associated entity details, and actionable options
  // rather than just marking it as read."
  function openAlertDetail(alert: AppNotification) {
    setDetailAlert(alert);
    setDetailOpen(true);
    setAlertsOpen(false);
    if (!alert.readAt) {
      void repos.notifications.markRead(alert.id);
    }
  }

  // Cmd+K / Ctrl+K shortcut (palette) — and T-261: Ctrl+J / Cmd+J opens the AI Copilot.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((s) => !s);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j" && copilot.canUse) {
        e.preventDefault();
        copilot.toggleCopilot();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [copilot.canUse, copilot.toggleCopilot]);

  // T-261: ask the AI straight from the palette — the typed query becomes
  // the copilot prompt (drawer opens if closed).
  const handleAskAI = (query: string) => {
    const q = query.trim();
    if (!q || !copilot.canUse) return;
    copilot.setIsOpen(true);
    void copilot.askAgent(q);
    setSearchOpen(false);
    setSearchQuery("");
  };

  // Refresh recent searches whenever the palette opens
  useEffect(() => {
    if (searchOpen && session) {
      setRecentSearches(loadRecentSearches(session));
    }
  }, [searchOpen, session]);

  // Debounced search across all 6 indexes
  useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      const results = await searchIndex.search(q);
      if (active) setSearchResults(results);
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [searchQuery, searchOpen, searchIndex]);

  const handleResultClick = (result: SearchResult | RecentSearch) => {
    if (!session) return;
    saveRecentSearch({
      type: result.type,
      id: result.id,
      label: result.label,
      subtitle: result.subtitle,
      route: result.route,
    }, session);
    navigate(result.route);
    setSearchOpen(false);
    setSearchQuery("");
  };

  if (!session) return null;
  const initials = session.displayName
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <>
      <header
        className="app-toolstrip flex h-[var(--topbar-height)] shrink-0 items-center gap-3 border-b border-border bg-surface-panel px-4"
      >
        {/* Search trigger */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          aria-label="Rechercher"
          className="app-search group flex min-w-0 h-9 w-full max-w-md items-center gap-2 rounded-md border border-border bg-muted/30 px-3 text-sm text-muted-foreground transition-colors hover:border-primary/50"
        >
          <Search className="h-4 w-4" />
          <span className="flex-1 text-start">Rechercher…</span>
          <kbd className="flex items-center gap-0.5 rounded border border-border bg-popover px-1.5 py-0.5 text-[10px] font-mono">
            <Command className="h-3 w-3" />K
          </kbd>
        </button>

        <div className="flex-1" />

        {/* T-261: AI Copilot trigger (Ctrl+J / Cmd+J). */}
        {copilot.canUse && (
          <Button
            variant="default"
            size="sm"
            aria-haspopup="dialog"
            aria-expanded={copilot.isOpen}
            aria-keyshortcuts="Control+j Meta+j"
            aria-label="Assistant IA"
            onClick={copilot.toggleCopilot}
            className="h-9 shrink-0 gap-2 rounded-lg bg-primary px-3 font-semibold text-primary-foreground shadow-none hover:bg-primary/90"
            title="Ouvrir le Copilot IA (Ctrl+J / Cmd+J)"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="text-xs">Assistant IA</span>
            <kbd className="assistant-shortcut text-[10px] font-medium opacity-80">Ctrl J</kbd>
          </Button>
        )}

        {/* Sync indicator — Iteration 14: shows online + queue status. */}
        <SyncIndicator />

        {/* T-299 (OFFLINE-400): the realtime attributed-activity toasts —
            every cross-platform audit INSERT renders "Actor (Role) — action ·
            target" (self-events suppressed). */}
        <AuditActivityToaster />

        {/* Alerts — Iteration 9: click opens detail drawer (not just "mark read"). */}
        <DropdownMenu open={alertsOpen} onOpenChange={setAlertsOpen}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="relative flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/10 hover:text-foreground"
              aria-label="Alertes"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute end-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-status-danger px-1 text-[9px] font-bold text-white">
                  {unreadCount}
                </span>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-96">
            <DropdownMenuLabel className="flex items-center justify-between">
              <span>{t("dashboard.alerts")}</span>
              {unreadCount > 0 && <Badge variant="danger">{unreadCount} non lues</Badge>}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {visibleNotifications.length === 0 ? (
              <div className="px-2 py-6 text-center text-xs text-muted-foreground">
                {t("common.noData")}
              </div>
            ) : (
              visibleNotifications.map((n) => (
                <DropdownMenuItem
                  key={n.id}
                  className="flex flex-col items-start gap-1 py-2 cursor-pointer"
                  onClick={() => openAlertDetail(n)}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <StatusChip
                        label={ALERT_PRIORITY_LABELS_FR[n.priority]}
                        tone={ALERT_PRIORITY_TONE[n.priority]}
                      />
                      <span className="text-xs font-medium text-foreground truncate">{n.title}</span>
                    </div>
                    {!n.readAt && <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />}
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2">{n.body}</p>
                  <div className="flex items-center justify-between w-full text-[10px] text-muted-foreground">
                    <span>{ALERT_SOURCE_LABELS_FR[n.source]} · {n.sourceLabel}</span>
                    <span>{formatRelative(n.createdAt)}</span>
                  </div>
                </DropdownMenuItem>
              ))
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-center text-xs text-primary justify-center"
              onClick={() => {
                setAlertsOpen(false);
                navigate("/");
              }}
            >
              Voir toutes les alertes →
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Language switcher — iteration 7 (P3-O) */}
        {/* T-053 (TENANT-103): global admins pick their working tenant here
            instead of silently falling back to the demo tenant. */}
        <TenantSwitcher />

        <LanguageSwitcher />

        {/* Quick backup (links to Settings → Backup tab) */}
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-foreground"
          title="Sauvegardes"
          onClick={() => navigate("/settings?tab=backup")}
        >
          <Database className="h-4 w-4" />
        </Button>

        {/* Profile */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-testid="staff-profile-menu"
              className="flex items-center gap-2 rounded-md p-1 transition-colors hover:bg-accent/10"
            >
              <Avatar className="h-7 w-7">
                <AvatarFallback>{initials}</AvatarFallback>
              </Avatar>
              <div className="hidden lg:flex flex-col items-start leading-tight max-w-36">
                <span className="max-w-full truncate text-xs font-medium text-foreground">{session.displayName}</span>
                <span className="max-w-full truncate text-[10px] text-muted-foreground">
                  {ROLE_LABELS_FR[session.role]}
                </span>
              </div>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium text-foreground">{session.displayName}</span>
                <span className="text-xs text-muted-foreground font-mono">{session.email}</span>
                <div className="mt-1">
                  <StatusChip
                    label={ROLE_LABELS_FR[session.role]}
                    tone={session.role === "super_admin" ? "info" : "neutral"}
                  />
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate("/profile")}>
              <UserCircle className="h-4 w-4" /> Mon profil
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate("/settings")}>
              <SettingsIcon className="h-4 w-4" /> {t("nav.settings")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={async () => {
                await signOut();
                navigate("/login");
              }}
              className="text-status-danger focus:text-status-danger"
            >
              <LogOut className="h-4 w-4" /> {t("auth.signOut")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {/* Command palette — iteration 7: now uses UnifiedModal variant="command-palette".
          This eliminates the last raw <Dialog> exception in the codebase.
          The visual chrome (overlay, animation, ESC behavior, backdrop click)
          is now provided by UnifiedModal — the only call-site-specific code is
          the search input header and the results list. */}
      <UnifiedModal
        open={searchOpen}
        onOpenChange={(o) => {
          setSearchOpen(o);
          if (!o) setSearchQuery("");
        }}
        variant="command-palette"
        size="lg"
        title={<span className="sr-only">{t("common.search")}</span>}
        header={
          <div className="flex items-center gap-2 p-4">
            <Search className="h-4 w-4 text-muted-foreground" />
            <Input
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                // T-261: Enter submits the typed query to the AI Copilot
                // (the palette is navigation-first; a full-sentence query
                // is almost always an AI question, not a code lookup).
                if (e.key === "Enter" && searchQuery.trim() && copilot.canUse) {
                  e.preventDefault();
                  handleAskAI(searchQuery);
                }
              }}
              placeholder="Rechercher ou poser une question à l'IA (ex : « Combien d'impayés ce mois ? »)…"
              className="border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
            />
            <kbd className="flex items-center gap-0.5 rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
              ESC
            </kbd>
          </div>
        }
        bodyClassName="p-0"
        hideFooter
        hideCloseButton
      >
        <div className="max-h-[60vh] overflow-y-auto p-2">
          {/* T-261: always-on ask-the-AI row while a query is typed. */}
          {searchQuery.trim() !== "" && copilot.canUse && (
            <button
              type="button"
              onClick={() => handleAskAI(searchQuery)}
              className="flex w-full items-center gap-3 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-start transition-colors hover:bg-primary/10"
            >
              <span className="text-primary">
                <Sparkles className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-primary">
                  Demander à l&apos;IA : « {searchQuery.trim()} »
                </p>
                <p className="text-xs text-muted-foreground">
                  Réponse raisonnée via les données réelles de l&apos;établissement
                </p>
              </div>
              <kbd className="flex items-center gap-0.5 rounded border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground">
                ↵
              </kbd>
            </button>
          )}
          {searchQuery.trim() === "" ? (
            visibleRecentSearches.length > 0 ? (
              <div>
                <div className="flex items-center justify-between px-3 py-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Recherches récentes
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      clearRecentSearches(session);
                      setRecentSearches([]);
                    }}
                    className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground"
                  >
                    <Trash2 className="h-3 w-3" /> Effacer
                  </button>
                </div>
                {visibleRecentSearches.map((r) => (
                  <ResultRow
                    key={`${r.type}-${r.id}-${r.at}`}
                    icon={RESULT_TYPE_META[r.type].icon}
                    label={r.label}
                    subtitle={r.subtitle}
                    meta={formatRelative(new Date(r.at).toISOString())}
                    onClick={() => handleResultClick(r)}
                  />
                ))}
              </div>
            ) : (
              <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                Tapez pour rechercher dans toute l'application.
                <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-[10px]">
                  {/* T-542 / SEC-120: the empty-state type chips list only the
                      types THIS session may search (permittedSearchTypes). */}
                  {permittedTypes.map((type) => (
                    <span
                      key={type}
                      className="inline-flex items-center gap-1 rounded-full bg-muted/60 px-2 py-0.5"
                    >
                      {RESULT_TYPE_META[type].label}
                    </span>
                  ))}
                </div>
              </div>
            )
          ) : searchResults.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">
              Aucun résultat pour « {searchQuery} ».
            </div>
          ) : (
            <ResultsByType results={searchResults} onSelect={handleResultClick} />
          )}
        </div>
      </UnifiedModal>

      {/* Iteration 9 — Alert detail drawer (opened when a topbar alert is clicked). */}
      <AlertDetailModal
        alert={detailAlert}
        open={detailOpen}
        onOpenChange={setDetailOpen}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function ResultsByType({
  results,
  onSelect,
}: {
  results: SearchResult[];
  onSelect: (r: SearchResult) => void;
}) {
  // Group results by type for clearer scannability
  const grouped = new Map<SearchResultType, SearchResult[]>();
  for (const r of results) {
    const list = grouped.get(r.type) ?? [];
    list.push(r);
    grouped.set(r.type, list);
  }

  return (
    <>
      {Array.from(grouped.entries()).map(([type, items]) => {
        const meta = RESULT_TYPE_META[type];
        const Icon = meta.icon;
        return (
          <div key={type} className="mb-2">
            <p className="flex items-center gap-1.5 px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              <Icon className="h-3 w-3" />
              {meta.label}
            </p>
            <div>
              {items.map((r) => (
                <ResultRow
                  key={`${r.type}-${r.id}`}
                  icon={Icon}
                  label={r.label}
                  subtitle={r.subtitle}
                  onClick={() => onSelect(r)}
                />
              ))}
            </div>
          </div>
        );
      })}
    </>
  );
}

function ResultRow({
  icon: Icon,
  label,
  subtitle,
  meta,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  subtitle: string;
  meta?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-3 rounded-md px-3 py-2 text-start transition-colors",
        "hover:bg-accent/10",
      )}
    >
      <span className="text-muted-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground truncate">{label}</p>
        <p className="text-xs text-muted-foreground font-mono truncate">{subtitle}</p>
      </div>
      {meta && (
        <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Clock className="h-3 w-3" />
          {meta}
        </span>
      )}
    </button>
  );
}
