/**
 * ChatPanel — two-pane chat interface (iteration 8; T-463 scope-split).
 *
 * ONE component, TWO chat systems (CHAT-300 — never mixed):
 *   - scope="internal" (the Personnel "Messagerie" tab): the workplace
 *     messenger — staff-to-staff, groups, departments, announcements.
 *     Channel creation allowed.
 *   - scope="portal" (the CRM "Messagerie Portail" tab): the ADR-012
 *     parent/student conversations. Channels are opened per-parent from
 *     the parent record (openParentChannel) — no free-form creation.
 *
 * Layout:
 *   - Left pane: channel list (via repos.chat.observeChannels(session.userId, scope))
 *     with last message preview + unread count (messages where
 *     !readBy.includes(session.userId))
 *   - Right pane: messages for the selected channel (via
 *     repos.chat.observeMessages(channelId))
 *
 * Features:
 *   - Channel type icons: direct (User), group (Users), department (Building2),
 *     announcement (Megaphone)
 *   - Message input at bottom with send action
 *   - New channel button (internal only) → <UnifiedModal> with type / name / description / members form
 *   - Each message: avatar, author, body, timestamp, edit/delete (own only)
 *   - Read receipts: "Lu par N personnes"
 *   - Auto mark-read on channel open
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  MessageSquare, Send, Plus, User, Users, Building2, Megaphone,
  Trash2, Pencil, Hash, Paperclip, FileText, X, Download, ExternalLink,
} from "lucide-react";
import { useRepositories } from "../../../app/providers/repository-provider";
import { useObservable } from "../../../shared/hooks/use-observable";
import { useAuth } from "../../../app/providers/auth-provider";
import { useToast } from "../../../app/providers/toast-provider";
import { DashboardSection } from "../dashboards/role-dashboard-layout";
import { Button } from "../../../shared/ui/button";
import { Input } from "../../../shared/ui/input";
import { Textarea } from "../../../shared/ui/textarea";
import { Avatar, AvatarFallback } from "../../../shared/ui/avatar";
import { FormField } from "../../../shared/ui/form-field";
import { UnifiedModal, ConfirmModal } from "../../../shared/ui/unified-modal";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "../../../shared/ui/select";
import { formatRelative, formatDateTime } from "../../../core/format/date";
import {
  CHANNEL_TYPE_LABELS_FR,
  type ChannelType, type ChatChannel, type ChatChannelScope, type ChatMessage,
  type TaskAttachment,
} from "../../../domain/model/workforce";
import type { ChatRepository } from "../../../domain/repository/workforce-repository";
import {
  uploadPrivateMedia,
  freshSignedMediaUrl,
  isChatAttachmentAllowed,
  CHAT_ATTACHMENT_MIME_TYPES,
} from "../../../infrastructure/storage/media-vault";
import { TooltipHint } from "../../../shared/ui/tooltip";

const CHANNEL_TYPES: readonly ChannelType[] = ["direct", "group", "department", "announcement"];

function channelIcon(type: ChannelType) {
  switch (type) {
    case "direct": return User;
    case "group": return Users;
    case "department": return Building2;
    case "announcement": return Megaphone;
  }
}

const AVATAR_COLORS = [
  "bg-primary/15 text-primary",
  "bg-brand-blue-deep/15 text-brand-blue-deep",
  "bg-status-info/15 text-status-info",
  "bg-status-success/15 text-status-success",
  "bg-status-warning/15 text-status-warning",
  "bg-brand-brown/15 text-brand-brown",
];

function colorFor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

/**
 * CHAT-304 (T-499): per-channel unread counts for the CHANNEL LIST.
 *
 * Every listed channel's message stream is subscribed (the repositories
 * cache one subject per channel id — the Supabase repository keeps them
 * fresh through realtime AND the post-mutation refreshes; the mock through
 * its in-memory store), and the count is the number of messages the
 * session profile neither authored nor has a read receipt for.
 *
 * The pre-fix panel computed unread counts ONLY for the open channel —
 * the unselected-channel branch was the dead ternary
 * `channel.lastMessageAt ? 0 : 0` — so a parent's reply in any other
 * conversation was invisible until the operator happened to open it.
 */
function useUnreadCounts(
  chat: ChatRepository,
  channels: readonly ChatChannel[],
  currentUserId: string,
): ReadonlyMap<string, number> {
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );
  // Refs keep the effect from re-subscribing on identity churn of the
  // repo/user while still reading the latest values inside the callback.
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const userIdRef = useRef(currentUserId);
  userIdRef.current = currentUserId;

  // A stable dependency: the comma-joined channel id list (the channel SET,
  // not the array identity — refreshChannels re-creates the array on every
  // realtime event).
  const channelKey = channels.map((c) => c.id).join(",");
  const [failed, setFailed] = useState<ChatRepository | null>(null);
  const aggregate = chat.unreadCounts && failed !== chat ? channels : null;
  useEffect(() => {
    if (!aggregate || !chat.unreadCounts) return;
    let active = true;
    void chat.unreadCounts(aggregate.map(c => c.id)).then(result => {
      if (active) setCounts(result);
    }, () => {
      // Older servers lack the RPC. Restore the original per-channel streams.
      if (active) setFailed(chat);
    });
    return () => { active = false; };
  }, [aggregate, chat, currentUserId]);
  const aggregateEnabled = !!aggregate;

  useEffect(() => {
    if (aggregateEnabled) return;
    const unsubs: Array<() => void> = [];
    const compute = (channelId: string, msgs: readonly ChatMessage[]): void => {
      const uid = userIdRef.current;
      const n = msgs.filter(
        (m) => m.authorId !== uid && !m.readBy.includes(uid),
      ).length;
      setCounts((prev) => {
        if ((prev.get(channelId) ?? 0) === n) return prev;
        const next = new Map(prev);
        next.set(channelId, n);
        return next;
      });
    };
    for (const id of channelKey ? channelKey.split(",") : []) {
      if (!id) continue;
      const unsub = chatRef.current.observeMessages(id).subscribe(
        (msgs) => compute(id, msgs),
      );
      unsubs.push(unsub);
    }
    // Prune counts for channels that left the list (archived etc.).
    setCounts((prev) => {
      const live = new Set(channelKey ? channelKey.split(",") : []);
      const stale = [...prev.keys()].filter((k) => !live.has(k));
      if (stale.length === 0) return prev;
      const next = new Map(prev);
      for (const k of stale) next.delete(k);
      return next;
    });
    return () => {
      for (const unsub of unsubs) unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelKey, aggregateEnabled, chat, currentUserId]);

  return counts;
}

interface NewChannelForm {
  type: ChannelType;
  name: string;
  description: string;
  memberIds: string[];
  departmentId: string;
}

interface ChatPanelProps {
  /** T-463 / CHAT-300: which chat system this surface shows — the two never mix. */
  readonly scope: ChatChannelScope;
  readonly openWithPersonnelId?: string | null;
  readonly onOpenWithPersonnelHandled?: () => void;
  /** T-463: a channel to auto-select once the list loads (the CRM portal
   *  deep link from the parent drawer's "Messager" action). */
  readonly initialChannelId?: string | null;
  readonly onInitialChannelHandled?: () => void;
}

export function ChatPanel({
  scope,
  openWithPersonnelId,
  onOpenWithPersonnelHandled,
  initialChannelId,
  onInitialChannelHandled,
}: ChatPanelProps) {
  const isPortal = scope === "portal";
  const repos = useRepositories();
  const { session } = useAuth();
  const toast = useToast();
  const personnel = useObservable(() => repos.personnel.observe(), []);
  const departments = useObservable(() => repos.departments.observe(), []);

  const currentUserId = session?.userId ?? "";
  const channels = useObservable(
    () => repos.chat.observeChannels(currentUserId, scope),
    [currentUserId, scope],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const messages = useObservable(
    () => repos.chat.observeMessages(selectedId ?? ""),
    [selectedId],
  );

  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  // T-464 / MEDIA-300: the attachment lifecycle state — pending files are
  // validated client-side, uploaded to the chat-attachments bucket on send
  // (a failed upload aborts the send — the homework-push pattern), and the
  // metadata rides the message's attachments jsonb.
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<NewChannelForm>({
    type: "group", name: "", description: "", memberIds: [], departmentId: "",
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);

  useEffect(() => {
    if (!openWithPersonnelId || !session) return;
    // CHAT-301 (T-480): this deep link now serves BOTH chat systems. The
    // recipient is a personnel record in either case: on the INTERNAL scope
    // it is a STAFF member (the worker dashboard's "Envoyer un message" →
    // the supervisor's DM — the 0135 scope trigger derives 'internal' from
    // the all-staff member set, so the canonical create_direct_channel RPC
    // is the same idempotent path); on the PORTAL scope it is the parent's
    // linked record. The pre-T-480 `!isPortal` early return made the
    // Personnel page's deep link dead — the only producer of this prop.
    const recipient = personnel.find(
      (person) => person.id === openWithPersonnelId,
    );
    // CHAT-302 (T-485): the unbound recipient is an HONEST dead end, not a
    // silent one — the guard stays (you cannot DM a staff record without a
    // bound account; the member set is profile-keyed), but the worker who
    // clicked "Envoyer un message" now learns WHY nothing opened (the
    // WORKFORCE-510 swallowed-failure class, found live by the eyeball
    // pass on the live DB's zero-binding state).
    if (!recipient) return;
    if (!recipient.userId) {
      toast.showWarning(
        "Messagerie indisponible",
        "Ce collaborateur n'a pas de compte de messagerie rattaché.",
      );
      onOpenWithPersonnelHandled?.();
      return;
    }
    // CHAT-303 (T-488): the self-DM edge — DM-ing your own personnel record
    // would otherwise die in the repository's opaque `others.length !== 1`
    // validation with the SAME "1 destinataire" string the reported bug
    // carried; the honest branch says WHY and consumes the handshake.
    if (recipient.userId === session.userId) {
      toast.showWarning(
        "Messagerie indisponible",
        "Vous ne pouvez pas ouvrir un message direct avec vous-même.",
      );
      onOpenWithPersonnelHandled?.();
      return;
    }

    let cancelled = false;
    void repos.chat.createChannel({
      type: "direct",
      name: recipient.firstName + " " + recipient.lastName,
      description: null,
      memberIds: [session.userId, recipient.id],
      departmentId: null,
      createdBy: session.userId,
    }).then((result) => {
      if (cancelled) return;
      if (result.ok) {
        setSelectedId(result.value.id);
      } else {
        toast.showError("Messagerie indisponible", result.error.userMessage);
      }
      onOpenWithPersonnelHandled?.();
    });
    return () => {
      cancelled = true;
    };
  }, [
    openWithPersonnelId,
    personnel,
    session?.userId,
    repos.chat,
    onOpenWithPersonnelHandled,
    toast,
  ]);

  // Auto-select the first channel when none is selected
  useEffect(() => {
    // T-463: the portal deep link wins — select the handed channel as soon
    // as the list contains it (the repository refresh may still be in
    // flight when the tab first renders).
    if (initialChannelId) {
      if (channels.some((c) => c.id === initialChannelId)) {
        setSelectedId(initialChannelId);
        onInitialChannelHandled?.();
      }
      return;
    }
    if (!selectedId && channels.length > 0) {
      setSelectedId(channels[0].id);
    }
    if (selectedId && !channels.find((c) => c.id === selectedId) && channels.length > 0) {
      setSelectedId(channels[0].id);
    }
  }, [channels, selectedId, initialChannelId, onInitialChannelHandled]);

  // Mark channel read on open
  useEffect(() => {
    if (!selectedId || !currentUserId) return;
    repos.chat.markRead(selectedId, currentUserId);
  }, [selectedId, currentUserId, messages.length, repos]);

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedId) ?? null,
    [channels, selectedId],
  );

  /**
   * CHAT-303 (T-488): the DM-able member set — staff records with a bound
   * messaging account, minus the session's own. Extracted from the inline
   * filter so the picker can ALSO render its honest empty state (the live
   * DB's zero-binding state previously showed a bare box; the submit then
   * surfaced the opaque "1 destinataire" error against an invisible
   * constraint — the exact reported bug on the empty-picker path).
   */
  const selectablePersonnel = useMemo(
    () =>
      personnel.filter(
        (p) => p.userId !== null && p.userId !== currentUserId,
      ),
    [personnel, currentUserId],
  );

  /**
   * CHAT-304 (T-499): the per-channel unread badge — each channel row
   * subscribes to the channel's OWN message stream (the repository caches
   * one subject per channel; realtime + the post-mutation refreshes keep
   * them fresh) and counts the messages not authored by the session and
   * not yet marked read by it. This replaces the pre-fix `unreadCount()`
   * whose unselected-channel branch was `channel.lastMessageAt ? 0 : 0` —
   * a dead ternary that suppressed EVERY list badge, so the unread
   * indicator only ever appeared on the already-open channel (a parent's
   * reply in another conversation was invisible until the operator
   * opened it — the unread-indicator half of the §4.2 Workflow-3
   * contract).
   */
  const unreadByChannel = useUnreadCounts(
    repos.chat,
    channels,
    currentUserId,
  );

  function pickFiles(files: FileList | null): void {
    if (!files) return;
    const accepted: File[] = [];
    for (const f of Array.from(files)) {
      if (!isChatAttachmentAllowed(f)) {
        toast.showError(
          "Pièce jointe refusée",
          `« ${f.name} » dépasse les limites du canal (10 Mo max ; images JPEG/PNG/WebP, PDF, XLSX ou texte).`,
        );
        continue;
      }
      accepted.push(f);
    }
    if (accepted.length > 0) setPendingFiles((s) => [...s, ...accepted]);
  }

  async function handleSend() {
    if ((!draft.trim() && pendingFiles.length === 0) || !selectedId || !session) return;
    // T-464 / MEDIA-300: Upload → Store happens FIRST (a message referencing
    // a missing file would be worse than a clear error now); the metadata
    // then rides the insert. A failed upload aborts the send entirely.
    const attachments: TaskAttachment[] = [];
    if (pendingFiles.length > 0) {
      const tenantId = session.tenantId ?? "";
      if (!tenantId) {
        toast.showError(
          "Aucun établissement actif",
          "Sélectionnez un établissement dans la barre supérieure, puis réessayez.",
        );
        return;
      }
      setUploading(true);
      try {
        for (const file of pendingFiles) {
          const uploaded = await uploadPrivateMedia({
            bucket: "chat-attachments",
            entityId: selectedId,
            // Explicit (not shorthand) — the T-361 UPLOAD-102 guard scans
            // for a tenant VARIABLE at every call site.
            tenantId: tenantId,
            file,
          });
          attachments.push({
            id: uploaded.path,
            filename: file.name,
            mimeType: file.type || "application/octet-stream",
            sizeBytes: file.size,
            url: uploaded.path,
          });
        }
      } catch (err) {
        toast.showError(
          "Échec du téléversement",
          err instanceof Error ? err.message : "Impossible d'envoyer les pièces jointes. Réessayez.",
        );
        setUploading(false);
        return;
      }
      setUploading(false);
    }
    const r = await repos.chat.sendMessage({
      channelId: selectedId,
      authorId: session.userId,
      authorName: session.displayName,
      body: draft.trim(),
      attachments: attachments.length > 0 ? attachments : undefined,
    });
    if (r.ok) {
      setDraft("");
      setPendingFiles([]);
    } else {
      toast.showError("Erreur", r.error.userMessage);
    }
  }

  function startEdit(m: ChatMessage) {
    setEditingId(m.id);
    setEditBody(m.body);
  }

  async function handleSaveEdit() {
    if (!editingId || !editBody.trim()) return;
    const r = await repos.chat.editMessage(editingId, editBody.trim());
    if (r.ok) {
      setEditingId(null);
      setEditBody("");
    } else {
      toast.showError("Erreur", r.error.userMessage);
    }
  }

  async function handleDelete() {
    if (!deleteId) return;
    const r = await repos.chat.deleteMessage(deleteId);
    setDeleteId(null);
    if (!r.ok) toast.showError("Erreur", r.error.userMessage);
  }

  function openNewChannel() {
    setForm({ type: "group", name: "", description: "", memberIds: [], departmentId: "" });
    setFormError(null);
    setFormOpen(true);
  }

  function toggleMember(id: string) {
    setForm((s) => ({
      ...s,
      // CHAT-303 (T-488): the direct type is a RADIO contract — a pick
      // REPLACES the selection (exactly one recipient), never appends.
      // The pre-fix append left TWO radios checked after a change of mind
      // and the submit rejected with "Un message direct nécessite
      // exactement 1 destinataire." while the user HAD a recipient
      // selected (the reported bug). Re-picking the already-selected
      // recipient keeps it (radio deselect is impossible by design).
      memberIds:
        s.type === "direct"
          ? s.memberIds[0] === id
            ? s.memberIds
            : [id]
          : s.memberIds.includes(id)
            ? s.memberIds.filter((x) => x !== id)
            : [...s.memberIds, id],
    }));
  }

  /** CHAT-303 (T-488): the direct DM's default display name — the selected
   *  recipient's own name (the deep-link shape), "Direct" as the last
   *  resort (the RPC's own coalesce default). */
  function directRecipientName(): string {
    const p = personnel.find((x) => x.id === form.memberIds[0]);
    return p ? `${p.firstName} ${p.lastName}`.trim() : "Direct";
  }

  async function handleCreateChannel() {
    if (!session) return;
    if (form.type === "direct" && form.memberIds.length !== 1) {
      setFormError("Un message direct nécessite exactement 1 destinataire.");
      return;
    }
    if (form.type === "department" && !form.departmentId) {
      setFormError("Veuillez sélectionner le département du canal.");
      return;
    }
    // CHAT-303 (T-488): a DM's display name is OPTIONAL — it defaults to the
    // recipient's own name (the deep-link shape); the generic channel types
    // keep the required-name rule.
    const channelName =
      form.type === "direct"
        ? form.name.trim() || directRecipientName()
        : form.name.trim();
    if (!channelName) {
      setFormError("Le nom du canal est obligatoire.");
      return;
    }
    setFormSubmitting(true);
    setFormError(null);
    // chat_channels_insert requires creator membership for every channel.
    const memberIds = [...new Set([session.userId, ...form.memberIds])];
    const r = await repos.chat.createChannel({
      type: form.type,
      name: channelName,
      description: form.description.trim() || null,
      memberIds,
      departmentId: form.departmentId || null,
      createdBy: session.userId,
    });
    setFormSubmitting(false);
    if (r.ok) {
      toast.showSuccess("Canal créé", `« ${r.ok ? r.value.name : form.name} » est prêt.`);
      setFormOpen(false);
      setSelectedId(r.value.id);
    } else {
      setFormError(r.error.userMessage);
    }
  }

  return (
    <DashboardSection
      title={isPortal ? "Messagerie Portail" : "Messagerie Interne"}
      icon={MessageSquare}
      description={
        isPortal
          ? "Conversations avec les parents et élèves via le portail — le canal de communication de l'administration."
          : "Conversations du personnel uniquement — employés, travailleurs et équipes. Les parents n'y ont pas accès."
      }
      action={
        // T-463 / CHAT-300: portal channels are opened per-parent from the
        // parent record (openParentChannel) — never free-form created.
        !isPortal ? (
          <Button size="sm" onClick={openNewChannel}>
            <Plus className="h-4 w-4" /> Nouveau canal
          </Button>
        ) : undefined
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-[280px_1fr] gap-3 h-[520px]">
        {/* Channel list */}
        <div className="border border-border rounded-md flex flex-col overflow-hidden">
          <div className="px-3 py-2 border-b border-border text-xs font-semibold uppercase text-muted-foreground">
            {isPortal ? "Conversations parents" : "Canaux"} ({channels.length})
          </div>
          <div className="flex-1 overflow-y-auto">
            {channels.length === 0 ? (
              <p className="p-4 text-xs text-muted-foreground text-center">
                {isPortal
                  ? "Aucune conversation portail. Ouvrez-en une depuis une fiche parent (bouton « Messager »)."
                  : "Aucun canal. Créez-en un pour démarrer."}
              </p>
            ) : (
              <ul>
                {channels.map((c) => {
                  const Icon = channelIcon(c.type);
                  const unread = unreadByChannel.get(c.id) ?? 0;
                  const active = c.id === selectedId;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(c.id)}
                        className={`w-full text-left px-3 py-2 flex items-start gap-2 border-b border-border/50 transition-colors ${
                          active ? "bg-accent/10" : "hover:bg-accent/5"
                        }`}
                      >
                        <Icon className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-medium text-foreground truncate">{c.name}</p>
                            {unread > 0 && (
                              <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-status-danger text-status-danger-foreground text-[10px] font-semibold">
                                {unread}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {c.lastMessagePreview ?? CHANNEL_TYPE_LABELS_FR[c.type]}
                          </p>
                          {c.lastMessageAt && (
                            <p className="text-[10px] text-muted-foreground">{formatRelative(c.lastMessageAt)}</p>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Messages pane */}
        <div className="border border-border rounded-md flex flex-col overflow-hidden">
          {selectedChannel ? (
            <>
              <div className="px-4 py-2 border-b border-border flex items-center gap-2">
                {(() => {
                  const Icon = channelIcon(selectedChannel.type);
                  return <Icon className="h-4 w-4 text-muted-foreground" />;
                })()}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground truncate flex items-center gap-1">
                    <Hash className="h-3.5 w-3.5 text-muted-foreground" />
                    {selectedChannel.name}
                  </p>
                  {selectedChannel.description && (
                    <p className="text-[11px] text-muted-foreground truncate">{selectedChannel.description}</p>
                  )}
                </div>
                <span className="inline-flex items-center gap-1">
                  {isPortal && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-status-info/15 text-status-info">
                      Portail
                    </span>
                  )}
                  <span className="text-[11px] text-muted-foreground">
                    {CHANNEL_TYPE_LABELS_FR[selectedChannel.type]}
                  </span>
                </span>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                {messages.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-8">
                    Aucun message. Lancez la conversation !
                  </p>
                ) : (
                  messages.map((m) => {
                    const isOwn = m.authorId === currentUserId;
                    const readCount = m.readBy.filter((id) => id !== m.authorId).length;
                    return (
                      <div key={m.id} className={`flex gap-2 ${isOwn ? "flex-row-reverse" : ""}`}>
                        <Avatar className="h-7 w-7 shrink-0">
                          <AvatarFallback className={`text-[10px] ${colorFor(m.authorId)}`}>
                            {m.authorName.slice(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className={`flex-1 min-w-0 max-w-[80%] ${isOwn ? "text-right" : ""}`}>
                          <div className={`inline-block text-left rounded-lg px-3 py-1.5 ${
                            isOwn ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
                          }`}>
                            <p className="text-[10px] opacity-80 mb-0.5">{m.authorName}</p>
                            {editingId === m.id ? (
                              <div className="space-y-1">
                                <Textarea
                                  value={editBody}
                                  onChange={(e) => setEditBody(e.target.value)}
                                  rows={2}
                                  className="bg-background text-foreground"
                                />
                                <div className="flex gap-1 justify-end">
                                  <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>Annuler</Button>
                                  <Button size="sm" onClick={handleSaveEdit}>Enregistrer</Button>
                                </div>
                              </div>
                            ) : (
                              <p className="text-sm whitespace-pre-wrap break-words">{m.body}</p>
                            )}
                            {m.voiceNoteSeconds != null && (
                              <p className="text-[10px] opacity-70 mt-1"> Note vocale ({m.voiceNoteSeconds}s)</p>
                            )}
                            {/* T-464 / MEDIA-300: the Receive → Open → View →
                                Download half of the lifecycle — images
                                preview inline via fresh signed URLs (never
                                cached), documents open/download through the
                                same signed-URL flow. */}
                            {m.attachments.length > 0 && (
                              <div className="mt-1.5 space-y-1.5">
                                {m.attachments.map((a) => (
                                  <MessageAttachment key={a.id} attachment={a} />
                                ))}
                              </div>
                            )}
                          </div>
                          <div className={`flex items-center gap-2 mt-0.5 ${isOwn ? "justify-end" : ""}`}>
                            <span className="text-[10px] text-muted-foreground">
                              {formatDateTime(m.createdAt)}
                              {m.editedAt && " · modifié"}
                            </span>
                            {readCount > 0 && (
                              <span className="text-[10px] text-muted-foreground">Lu par {readCount}</span>
                            )}
                            {isOwn && editingId !== m.id && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEdit(m)}
                                  className="text-[10px] text-muted-foreground hover:text-foreground"
                                  aria-label="Modifier"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteId(m.id)}
                                  className="text-[10px] text-muted-foreground hover:text-status-danger"
                                  aria-label="Supprimer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Input */}
              <div className="border-t border-border p-2 space-y-2">
                {/* T-464 / MEDIA-300: the pending-attachment chips (validated
                    client-side; a failed upload aborts the send). */}
                {pendingFiles.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {pendingFiles.map((f, i) => (
                      <span
                        key={`${f.name}-${i}`}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 pl-2 pr-1 py-0.5 text-[11px] max-w-[220px]"
                      >
                        <FileText className="h-3 w-3 shrink-0 text-muted-foreground" />
                        <span className="truncate flex-1">{f.name}</span>
                        <span className="text-muted-foreground shrink-0">{Math.max(1, Math.round(f.size / 1024))} Ko</span>
                        <button
                          type="button"
                          aria-label={`Retirer ${f.name}`}
                          className="rounded p-0.5 hover:bg-accent/10"
                          onClick={() => setPendingFiles((s) => s.filter((_, j) => j !== i))}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={CHAT_ATTACHMENT_MIME_TYPES.join(",")}
                    className="hidden"
                    onChange={(e) => {
                      pickFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Joindre un fichier"
                    title="Joindre une image ou un document (10 Mo max)"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Paperclip className="h-4 w-4" />
                  </Button>
                  <Input
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Écrire un message…"
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
                  />
                  <Button
                    size="icon"
                    onClick={handleSend}
                    disabled={uploading || (!draft.trim() && pendingFiles.length === 0)}
                  >
                    {uploading ? (
                      <span className="h-4 w-4 animate-pulse">…</span>
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">
              {isPortal
                ? "Sélectionnez une conversation pour voir les messages."
                : "Sélectionnez un canal pour voir les messages."}
            </div>
          )}
        </div>
      </div>

      {/* New channel modal */}
      <UnifiedModal
        open={formOpen}
        onOpenChange={setFormOpen}
        variant="dialog"
        size="md"
        icon={Plus}
        iconTone="primary"
        title="Nouveau canal"
        description="Créez un canal de discussion pour votre équipe."
        submitLabel="Créer"
        submitLoading={formSubmitting}
        onSubmit={handleCreateChannel}
        alert={formError ? { tone: "error", title: "Erreur", description: formError } : null}
        onDismissAlert={() => setFormError(null)}
      >
        <div className="space-y-3">
          <FormField label="Type de canal" required>
            <Select
              value={form.type}
              onValueChange={(v) =>
                setForm((s) => ({
                  ...s,
                  type: v as ChannelType,
                  // CHAT-303 (T-488): switching INTO the direct type trims a
                  // carried-over group selection to its first member — the
                  // radio contract (exactly one recipient) must hold at
                  // every entry point, not just the clicks.
                  memberIds: v === "direct" ? s.memberIds.slice(0, 1) : s.memberIds,
                }))
              }
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {CHANNEL_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>{CHANNEL_TYPE_LABELS_FR[t]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          {/* CHAT-303 (T-488): a DM's name is optional (defaults to the
              recipient's own name) — only the generic types require it. */}
          <FormField label="Nom du canal" required={form.type !== "direct"}>
            <Input
              value={form.name}
              onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))}
              placeholder={
                form.type === "direct"
                  ? "Nom affiché (par défaut : le destinataire)"
                  : "Ex. Projet rentrée 2025"
              }
            />
          </FormField>
          <FormField label="Description">
            <Input
              value={form.description}
              onChange={(e) => setForm((s) => ({ ...s, description: e.target.value }))}
              placeholder="Objet du canal (optionnel)"
            />
          </FormField>
          {form.type === "department" && (
            <FormField label="Département" required>
              <Select
                value={form.departmentId}
                onValueChange={(v) => setForm((s) => ({ ...s, departmentId: v }))}
              >
                <SelectTrigger><SelectValue placeholder="Sélectionner un département" /></SelectTrigger>
                <SelectContent>
                  {departments.filter((d) => !d.archivedAt).map((d) => (
                    <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          )}
          {(form.type === "group" || form.type === "direct") && (
            <FormField
              label={form.type === "direct" ? "Destinataire" : "Membres"}
              hint={form.type === "direct" ? "Sélectionnez exactement 1 personne." : "Sélectionnez les personnes à inviter."}
            >
              {selectablePersonnel.length === 0 ? (
                /* CHAT-303 (T-488): the honest empty picker — the live DB's
                 * zero-binding state made this a BARE box with no hint, and
                 * the submit surfaced the opaque "1 destinataire" error
                 * against an invisible constraint. The wording follows the
                 * CHAT-302 toast pattern + the pointer to the binding flow. */
                <p className="p-4 text-xs text-muted-foreground text-center border border-border rounded-md">
                  Aucun collaborateur n'a de compte de messagerie rattaché.
                  Créez un compte lié à un employé (Réglages → Comptes) pour
                  pouvoir lui écrire.
                </p>
              ) : (
                <div className="border border-border rounded-md max-h-44 overflow-y-auto divide-y divide-border">
                  {selectablePersonnel.map((p) => {
                  const checked = form.memberIds.includes(p.id);
                  return (
                    <label
                      key={p.id}
                      className="flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer hover:bg-accent/5"
                    >
                      <input
                        type={form.type === "direct" ? "radio" : "checkbox"}
                        /* CHAT-303 (T-488): the radios share ONE group name —
                         * the browser's mutual exclusion + the a11y tree
                         * finally match the replace-on-select semantics. */
                        name="chat-dm-recipient"
                        checked={checked}
                        onChange={() => toggleMember(p.id)}
                        className="h-4 w-4 accent-primary"
                      />
                      <span className="flex-1 truncate">{p.firstName} {p.lastName}</span>
                      <span className="text-[11px] text-muted-foreground truncate">{p.position || "—"}</span>
                    </label>
                  );
                })}
                </div>
              )}
            </FormField>
          )}
        </div>
      </UnifiedModal>

      <ConfirmModal
        open={!!deleteId}
        onOpenChange={(o) => !o && setDeleteId(null)}
        title="Supprimer le message ?"
        description="Cette action est irréversible."
        confirmLabel="Supprimer"
        destructive
        onConfirm={handleDelete}
      />
    </DashboardSection>
  );
}

// ============================================================================
// T-464 / MEDIA-300 — the attachment rendering half of the lifecycle.
// ============================================================================

/** A vaulted chat attachment (the message's attachments jsonb entries). */
interface ChatAttachmentView {
  readonly id: string;
  readonly filename: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly url: string;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${bytes} o`;
}

/**
 * MessageAttachment — renders ONE attachment: images preview inline (a fresh
 * signed URL per mount — the vault §12.07 rule: signed URLs are never
 * cached), every type gets the open (inline view) + download affordances
 * (fresh signed URLs with the download flag).
 */
function MessageAttachment({ attachment }: { attachment: ChatAttachmentView }) {
  const isImage = attachment.mimeType.startsWith("image/");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (isImage) {
      void freshSignedMediaUrl({
        bucket: "chat-attachments",
        path: attachment.url,
      }).then((url) => {
        if (!cancelled) setImageUrl(url);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [isImage, attachment.url]);

  async function openAttachment(download: boolean): Promise<void> {
    const url = await freshSignedMediaUrl({
      bucket: "chat-attachments",
      path: attachment.url,
      download,
    });
    if (!url) {
      // Distinguish the two failure shapes for the operator.
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  if (isImage && imageUrl && !failed) {
    return (
      <div className="space-y-1">
        <button
          type="button"
          className="block rounded-md overflow-hidden border border-border/40 hover:opacity-90 transition-opacity"
          onClick={() => void openAttachment(false)}
          aria-label={`Ouvrir ${attachment.filename}`}
        >
          <img
            src={imageUrl}
            alt={attachment.filename}
            className="max-h-44 max-w-[260px] object-cover"
            onError={() => setFailed(true)}
          />
        </button>
        <div className="flex items-center gap-2">
          <AttachmentMeta attachment={attachment} />
          <button
            type="button"
            className="inline-flex items-center gap-1 text-[10px] text-current opacity-80 hover:opacity-100 underline underline-offset-2"
            onClick={() => void openAttachment(true)}
          >
            <Download className="h-3 w-3" /> Télécharger
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-2 rounded-md border border-border/50 bg-background/60 px-2 py-1.5 max-w-[280px]">
      <FileText className="h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <TooltipHint content={attachment.filename}><p className="text-[11px] font-medium truncate">
          {attachment.filename}
        </p></TooltipHint>
        <p className="text-[10px] opacity-70">{formatSize(attachment.sizeBytes)}</p>
      </div>
      <TooltipHint content="Ouvrir"><button
        type="button"
        aria-label={`Ouvrir ${attachment.filename}`}
        className="rounded p-1 hover:bg-accent/10"
        onClick={() => void openAttachment(false)}
      >
        <ExternalLink className="h-3.5 w-3.5" />
      </button></TooltipHint>
      <TooltipHint content="Télécharger"><button
        type="button"
        aria-label={`Télécharger ${attachment.filename}`}
        className="rounded p-1 hover:bg-accent/10"
        onClick={() => void openAttachment(true)}
      >
        <Download className="h-3.5 w-3.5" />
      </button></TooltipHint>
    </div>
  );
}

function AttachmentMeta({ attachment }: { attachment: ChatAttachmentView }) {
  return (
    <span className="text-[10px] opacity-75 truncate">
      {attachment.filename} · {formatSize(attachment.sizeBytes)}
    </span>
  );
}
