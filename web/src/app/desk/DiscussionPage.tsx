import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  MessageSquare,
  Plus,
  RotateCcw,
  Send,
  Square,
  X,
  Zap,
} from 'lucide-react';
import type {
  AssistantMessage,
  DeskAdvisor,
  DeskStatus,
  TreeNode,
} from '@shared/contracts';
import { api } from '../api';
import { useAssistantRun } from '../assistant/runState';
import { AssistantMessageContent, AssistantStreamingContent } from '../assistant/AssistantMessageContent';
import { ApprovalCard } from '../assistant/ApprovalCard';
import { PageContent } from '../routes/PageContent';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { PageCrashed } from '../routes/PageCrashed';
import { useToast } from '../ui/Toast';
import { ActionGateCard } from './ActionGateCard';

interface FlatPage {
  id: string;
  title: string;
  path: string;
}

function flattenTree(nodes: readonly TreeNode[], out: FlatPage[] = []): FlatPage[] {
  for (const node of nodes) {
    if (node.id && node.kind === 'doc') {
      out.push({ id: node.id, title: node.title || node.path, path: node.path });
    }
    if (node.children?.length) flattenTree(node.children, out);
  }
  return out;
}

const FOLIO_PAGE_LINK_RE = /\/s\/[^/\s)#?]+\/p\/([A-Za-z0-9_-]{6,120})/g;

function extractPageIdsFromMessages(messages: readonly AssistantMessage[]): string[] {
  const ids = new Set<string>();
  for (const m of messages) {
    if (m.role !== 'assistant') continue;
    for (const match of m.content.matchAll(FOLIO_PAGE_LINK_RE)) {
      if (match[1]) ids.add(match[1]);
    }
  }
  return [...ids];
}

function formatShortTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const FALLBACK_ADVISORS: readonly DeskAdvisor[] = [
  { id: 'host', name: 'Host', role: 'Discussion lead', color: '#2563eb', description: '', isDefault: true },
  { id: 'red_team', name: 'Red Team', role: 'Adversarial critic', color: '#dc2626', description: '' },
  { id: 'first_principles', name: 'First Principles', role: 'Root-cause thinker', color: '#7c3aed', description: '' },
  { id: 'consistency', name: 'Consistency', role: 'Space memory guard', color: '#d97706', description: '' },
];

/**
 * Wide editorial Discussion / Session canvas (`/s/:space/desk/:conversationId`)
 * with elastic left-right focus switching between the conversation and right-side
 * space documents.
 */
export function DiscussionPage() {
  const { space = '', conversationId: rawId = 'new' } = useParams<{ space: string; conversationId: string }>();
  const [searchParams] = useSearchParams();
  const initialDocId = searchParams.get('doc');
  const isNew = rawId === 'new';
  const conversationId = isNew ? null : rawId;

  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const run = useAssistantRun();

  const [selectedAdvisorId, setSelectedAdvisorId] = useState<string>('host');
  const [draft, setDraft] = useState('');
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [showDoneInRail, setShowDoneInRail] = useState(false);
  const [pendingUserMessage, setPendingUserMessage] = useState<string | null>(null);
  const [localLinkedIds, setLocalLinkedIds] = useState<string[]>(() => (isNew && initialDocId ? [initialDocId] : []));
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Reset per-thread UI state when switching conversations.
  useEffect(() => {
    setExpandedDocId(null);
    setPickerOpen(false);
    setPendingUserMessage(null);
    if (isNew) setLocalLinkedIds(initialDocId ? [initialDocId] : []);
  }, [rawId, isNew, initialDocId]);

  const advisorsQuery = useQuery({
    queryKey: ['agents', space],
    queryFn: () => api.listAgents(space || undefined),
    staleTime: 60_000,
  });
  const advisors = advisorsQuery.data?.items ?? FALLBACK_ADVISORS;
  const advisorMap = useMemo(() => new Map(advisors.map((a) => [a.id, a])), [advisors]);
  const selectedAdvisor = advisorMap.get(selectedAdvisorId) ?? advisors[0]!;

  const deskQuery = useQuery({
    queryKey: ['assistant', 'conversations', space],
    queryFn: () => api.listSpaceDeskItems(space),
    enabled: Boolean(space),
  });

  const chatQuery = useQuery({
    queryKey: ['assistant', 'chat', conversationId],
    queryFn: () => api.getAssistantConversation(conversationId),
    enabled: Boolean(conversationId),
  });

  const treeQuery = useQuery({
    queryKey: ['tree', space],
    queryFn: () => api.getTree(space),
    enabled: Boolean(space),
  });
  const allDocs = useMemo(() => flattenTree(treeQuery.data?.tree ?? []), [treeQuery.data]);
  const docById = useMemo(() => new Map(allDocs.map((d) => [d.id, d])), [allDocs]);

  const linkedPageIds = useMemo(() => {
    const serverIds = chatQuery.data?.linkedPageIds ?? [];
    const mentionedIds = isNew ? [] : extractPageIdsFromMessages(chatQuery.data?.messages ?? []);
    return [...new Set([...serverIds, ...mentionedIds, ...localLinkedIds])];
  }, [chatQuery.data?.linkedPageIds, chatQuery.data?.messages, isNew, localLinkedIds]);

  const updateThread = useMutation({
    mutationFn: (patch: { deskStatus?: DeskStatus; linkedPageIds?: string[]; title?: string }) => {
      if (!conversationId) throw new Error('No conversation yet');
      return api.updateAssistantConversation(conversationId, patch);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'chat', conversationId] });
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations', space] });
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations'] });
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Update failed', 'error'),
  });

  const resolveGate = useMutation({
    mutationFn: ({ gateId, actionId, note }: { gateId: string; actionId: string; note: string }) =>
      api.resolveActionGate(gateId, { actionId, ...(note ? { note } : {}) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'chat', conversationId] });
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations', space] });
      toast('Decision recorded');
    },
    onError: (err) => toast(err instanceof Error ? err.message : 'Failed to resolve decision', 'error'),
  });

  const isThisRunActive = Boolean(
    conversationId && run.activeRun && run.activeRun.conversationId === conversationId && run.isRunning,
  );

  // When a run finishes, refresh the space tree & conversation so any newly
  // created/updated pages immediately show up with their titles in the right Docs rail.
  const wasRunningRef = useRef(false);
  useEffect(() => {
    if (wasRunningRef.current && !isThisRunActive && conversationId) {
      void queryClient.invalidateQueries({ queryKey: ['tree', space] });
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'chat', conversationId] });
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations', space] });
    }
    wasRunningRef.current = isThisRunActive;
  }, [isThisRunActive, conversationId, space, queryClient]);

  // Clear optimistic pending user message once the server snapshot includes it.
  useEffect(() => {
    if (!pendingUserMessage) return;
    const msgs = chatQuery.data?.messages ?? [];
    if (msgs.some((m) => m.role === 'user' && m.content === pendingUserMessage)) {
      setPendingUserMessage(null);
    }
  }, [chatQuery.data?.messages, pendingUserMessage]);

  const messages: AssistantMessage[] = useMemo(() => {
    const base = isNew ? [] : (chatQuery.data?.messages ?? []);
    const out = [...base];
    if (pendingUserMessage && !out.some((m) => m.role === 'user' && m.content === pendingUserMessage)) {
      out.push({
        id: 'pending-user',
        role: 'user',
        content: pendingUserMessage,
        createdAt: new Date().toISOString(),
      });
    }
    if (
      conversationId &&
      run.lastMessage &&
      !isThisRunActive &&
      !out.some((m) => m.id === run.lastMessage!.id) &&
      chatQuery.isFetching
    ) {
      out.push(run.lastMessage);
    }
    return out;
  }, [isNew, chatQuery.data?.messages, chatQuery.isFetching, pendingUserMessage, conversationId, run.lastMessage, isThisRunActive]);

  // Auto-scroll to bottom when messages or live stream update.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, run.streamText, isThisRunActive]);

  const handleAttachDoc = useCallback(
    (pageId: string) => {
      setPickerOpen(false);
      const next = [...new Set([...linkedPageIds, pageId])];
      setLocalLinkedIds(next);
      if (conversationId) {
        updateThread.mutate({ linkedPageIds: next });
      }
      setExpandedDocId(pageId);
    },
    [linkedPageIds, conversationId, updateThread],
  );

  const handleDetachDoc = useCallback(
    (pageId: string) => {
      const next = linkedPageIds.filter((id) => id !== pageId);
      setLocalLinkedIds(next);
      if (expandedDocId === pageId) setExpandedDocId(null);
      if (conversationId) {
        updateThread.mutate({ linkedPageIds: next });
      }
    },
    [linkedPageIds, expandedDocId, conversationId, updateThread],
  );

  const handleSend = useCallback(async () => {
    if (run.isRunning) return;
    const trimmed = draft.trim();
    const isSpecialist = selectedAdvisor.id !== 'host';
    if (!trimmed && !isSpecialist) return;

    const promptText = trimmed || `Review the current discussion as ${selectedAdvisor.name}.`;
    const displayText = isSpecialist && trimmed ? `@${selectedAdvisor.name} ${trimmed}` : isSpecialist ? `@${selectedAdvisor.name} Review the current discussion` : trimmed;

    setDraft('');
    setPendingUserMessage(displayText);
    const advisorToSend = isSpecialist ? selectedAdvisor.id : null;
    if (isSpecialist) setSelectedAdvisorId('host');

    try {
      const started = await run.start({
        message: promptText,
        displayMessage: displayText,
        conversationId: conversationId ?? undefined,
        startNew: isNew ? true : undefined,
        runMode: 'agent',
        space,
        pageId: expandedDocId ?? linkedPageIds[0] ?? null,
        currentPath: window.location.pathname,
        advisorId: advisorToSend,
        kind: 'discussion',
        linkedPageIds: linkedPageIds.length > 0 ? linkedPageIds : undefined,
      });
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations', space] });
      if (isNew && started.conversationId) {
        navigate(`/s/${encodeURIComponent(space)}/desk/${encodeURIComponent(started.conversationId)}`, { replace: true });
      }
    } catch (err) {
      setPendingUserMessage(null);
      toast(err instanceof Error ? err.message : 'Failed to start run', 'error');
    }
  }, [run, draft, selectedAdvisor, conversationId, isNew, space, expandedDocId, linkedPageIds, queryClient, navigate, toast]);

  const activeDeskItems = useMemo(
    () => (deskQuery.data?.items ?? []).filter((item) => (item.deskStatus ?? 'needs_you') !== 'done'),
    [deskQuery.data],
  );

  const currentStatus: DeskStatus = isThisRunActive
    ? 'running'
    : (chatQuery.data?.deskStatus ?? 'needs_you');
  const docFocused = expandedDocId !== null;
  const expandedDoc = expandedDocId ? docById.get(expandedDocId) : null;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-white dark:bg-neutral-950">
      {/* Top Bar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-neutral-200/80 px-4 dark:border-white/10">
        <div className="flex min-w-0 items-center gap-2 text-[13px]">
          <button
            type="button"
            onClick={() => navigate(`/s/${encodeURIComponent(space)}/desk`)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-white/10"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Desk
          </button>
          <span className="text-neutral-300 dark:text-neutral-700">/</span>
          <span className="truncate font-semibold text-neutral-900 dark:text-neutral-100">
            {isNew ? 'New Discussion' : (chatQuery.data?.title || 'Discussion')}
          </span>
          {!isNew && (
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                currentStatus === 'done'
                  ? 'bg-neutral-100 text-neutral-500 dark:bg-white/10 dark:text-neutral-400'
                  : currentStatus === 'running'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : currentStatus === 'to_review'
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                      : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
              }`}
            >
              {currentStatus === 'done'
                ? 'Done'
                : currentStatus === 'running'
                  ? 'Running'
                  : currentStatus === 'to_review'
                    ? 'To Review'
                    : 'Needs You'}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!isNew && currentStatus !== 'done' && (
            <button
              type="button"
              onClick={() => updateThread.mutate({ deskStatus: 'done' })}
              className="inline-flex items-center gap-1 rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-white/15 dark:text-neutral-200 dark:hover:bg-white/5"
            >
              <Check className="h-3.5 w-3.5" />
              Archive
            </button>
          )}
          {!isNew && currentStatus === 'done' && (
            <button
              type="button"
              onClick={() => updateThread.mutate({ deskStatus: 'needs_you' })}
              className="inline-flex items-center gap-1 rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-white/15 dark:text-neutral-200 dark:hover:bg-white/5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reopen
            </button>
          )}
        </div>
      </div>

      {/* Elastic Split Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Discussions List — roomy editorial cards, auto-collapses when right doc expands */}
        {!docFocused && (
          <aside className="hidden w-[284px] shrink-0 flex-col border-r border-neutral-200/80 bg-neutral-50/50 lg:flex dark:border-white/10 dark:bg-neutral-900/30">
            <div className="flex items-center justify-between border-b border-neutral-200/60 px-4 py-3 dark:border-white/10">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold tracking-tight text-neutral-700 dark:text-neutral-200">
                  Discussions
                </span>
                <span className="rounded-full bg-neutral-200/70 px-1.5 py-px text-[11px] font-medium tabular-nums text-neutral-600 dark:bg-white/10 dark:text-neutral-400">
                  {activeDeskItems.length}
                </span>
              </div>
              <button
                type="button"
                onClick={() => navigate(`/s/${encodeURIComponent(space)}/desk/new`)}
                className="inline-flex items-center gap-1 rounded-md border border-neutral-200/90 bg-white px-2 py-1 text-[11px] font-medium text-neutral-700 shadow-2xs transition-colors hover:border-neutral-300 hover:text-neutral-950 dark:border-white/10 dark:bg-white/5 dark:text-neutral-200 dark:hover:bg-white/10"
                title="New Discussion"
              >
                <Plus className="h-3 w-3" />
                <span>New</span>
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2.5">
              {activeDeskItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-neutral-200 px-4 py-8 text-center dark:border-white/10">
                  <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">No active discussions</p>
                  <p className="mt-1 text-[11px] text-neutral-400 dark:text-neutral-500">
                    Start one to think through ideas with your agents.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {activeDeskItems.map((item) => {
                    const active = item.conversationId === conversationId;
                    const status = item.deskStatus ?? 'needs_you';
                    const docCount = item.linkedPageIds?.length ?? 0;
                    const statusDot =
                      status === 'running'
                        ? 'animate-pulse bg-emerald-500'
                        : status === 'to_review'
                          ? 'bg-blue-500'
                          : 'bg-amber-500';
                    const statusLabel =
                      status === 'running' ? 'Running' : status === 'to_review' ? 'To review' : 'Needs you';
                    return (
                      <button
                        key={item.conversationId}
                        type="button"
                        onClick={() =>
                          navigate(`/s/${encodeURIComponent(space)}/desk/${encodeURIComponent(item.conversationId)}`)
                        }
                        className={`group flex w-full flex-col gap-2 rounded-xl border p-3 text-left transition-all ${
                          active
                            ? 'border-neutral-300/90 bg-white shadow-xs dark:border-white/15 dark:bg-white/[0.08]'
                            : 'border-transparent bg-transparent hover:border-neutral-200/80 hover:bg-white/70 dark:hover:border-white/10 dark:hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${statusDot}`} aria-hidden="true" />
                          <span
                            className={`min-w-0 flex-1 line-clamp-2 text-[13px] leading-snug ${
                              active
                                ? 'font-semibold text-neutral-950 dark:text-white'
                                : 'font-medium text-neutral-700 group-hover:text-neutral-950 dark:text-neutral-200 dark:group-hover:text-white'
                            }`}
                          >
                            {item.title || 'Untitled discussion'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pl-4 text-[11px] text-neutral-400 dark:text-neutral-500">
                          <div className="flex items-center gap-2">
                            <span>{statusLabel}</span>
                            {docCount > 0 && (
                              <span className="inline-flex items-center gap-1 rounded bg-neutral-100 px-1.5 py-px text-[10.5px] text-neutral-500 dark:bg-white/[0.07] dark:text-neutral-400">
                                <FileText className="h-2.5 w-2.5" />
                                {docCount}
                              </span>
                            )}
                          </div>
                          <span className="tabular-nums">{formatShortTime(item.updatedAt)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {(() => {
                const doneItems = (deskQuery.data?.items ?? []).filter((i) => i.deskStatus === 'done');
                if (doneItems.length === 0) return null;
                return (
                  <div className="mt-4 border-t border-neutral-200/60 pt-3 dark:border-white/10">
                    <button
                      type="button"
                      onClick={() => setShowDoneInRail((v) => !v)}
                      className="flex w-full items-center justify-between px-2 py-1 text-[11px] font-medium text-neutral-400 hover:text-neutral-600 dark:text-neutral-500 dark:hover:text-neutral-300"
                    >
                      <span>Archived ({doneItems.length})</span>
                      <span>{showDoneInRail ? 'Hide' : 'Show'}</span>
                    </button>
                    {showDoneInRail && (
                      <div className="mt-1 flex flex-col gap-1">
                        {doneItems.map((item) => {
                          const active = item.conversationId === conversationId;
                          return (
                            <button
                              key={item.conversationId}
                              type="button"
                              onClick={() =>
                                navigate(`/s/${encodeURIComponent(space)}/desk/${encodeURIComponent(item.conversationId)}`)
                              }
                              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] transition-colors ${
                                active
                                  ? 'bg-white font-medium text-neutral-900 shadow-2xs dark:bg-white/10 dark:text-white'
                                  : 'text-neutral-500 hover:bg-white/60 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-white/[0.04]'
                              }`}
                            >
                              <span className="min-w-0 flex-1 truncate">{item.title || 'Untitled discussion'}</span>
                              <span className="shrink-0 text-[10.5px] tabular-nums text-neutral-400">
                                {formatShortTime(item.updatedAt)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </aside>
        )}

        {/* Center Discussion Pane — WIDE by default; compresses left when right doc is expanded */}
        <div
          className={
            docFocused
              ? 'flex w-[360px] shrink-0 flex-col bg-neutral-50/40 transition-all dark:bg-neutral-900/30'
              : 'flex min-w-0 flex-1 flex-col bg-white transition-all dark:bg-neutral-950'
          }
        >
          {/* Editorial Long-form Stream (Zero Chat Bubbles) */}
          <div
            ref={scrollRef}
            className={`min-h-0 flex-1 overflow-y-auto ${docFocused ? 'px-4 py-4' : 'px-8 py-7'}`}
          >
            <div className="mx-auto max-w-[740px]">
              {messages.length === 0 && !isThisRunActive && (
                <div className="py-12 text-center">
                  <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                    Start a Discussion
                  </h2>
                  <p className="mx-auto mt-1.5 max-w-md text-sm text-neutral-500 dark:text-neutral-400">
                    Think through a problem with Host in wide editorial view. Call on Red Team, First Principles, or Consistency advisors whenever you need a sharper angle.
                  </p>
                </div>
              )}

              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                if (isUser) {
                  return (
                    <div key={msg.id} className="mb-6 flex justify-end">
                      <div className="max-w-[78%] rounded-2xl border border-neutral-200/70 bg-neutral-100/90 px-4 py-2.5 text-[14px] leading-relaxed text-neutral-900 dark:border-white/[0.08] dark:bg-white/[0.07] dark:text-neutral-100">
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      </div>
                    </div>
                  );
                }
                const speaker = advisorMap.get(msg.speakerAgentId ?? 'host') ?? advisors[0]!;
                return (
                  <article key={msg.id} className="mb-7">
                    <div className="mb-1.5 flex items-center gap-2">
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: speaker?.color ?? '#2563eb' }}
                      />
                      <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                        {speaker?.name ?? 'Host'}
                      </span>
                      {speaker?.role && (
                        <span className="text-[11px] text-neutral-400">{speaker.role}</span>
                      )}
                    </div>
                    <div className={docFocused ? 'text-[13.5px] leading-relaxed' : 'pl-4 text-[14.5px] leading-7'}>
                      <AssistantMessageContent
                        text={msg.content}
                        className="text-[14.5px] leading-7 [&_p]:my-2 [&_h2]:mt-4 [&_h3]:mt-3"
                      />
                    </div>
                  </article>
                );
              })}

              {(chatQuery.data?.actionGates ?? []).map((gate) => (
                <ActionGateCard
                  key={gate.id}
                  gate={gate}
                  resolving={resolveGate.isPending && resolveGate.variables?.gateId === gate.id}
                  onOpenPage={(pid) => setExpandedDocId(pid)}
                  onResolve={(gateId, action, note) =>
                    resolveGate.mutate({ gateId, actionId: action.id, note })
                  }
                />
              ))}

              {isThisRunActive && (
                <article className="mb-7">
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-blue-600" />
                    <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                      {run.step?.label || (run.step?.status === 'writing' ? 'Writing…' : 'Thinking…')}
                    </span>
                  </div>
                  {run.streamText && (
                    <div className={docFocused ? 'text-[13.5px]' : 'pl-4'}>
                      <AssistantStreamingContent
                        text={run.streamText}
                        className="text-[14.5px] leading-7 [&_p]:my-2"
                      />
                    </div>
                  )}
                  {run.approvals.length > 0 && (
                    <div className="mt-3 flex flex-col gap-2 pl-4">
                      {run.approvals.map((a) => (
                        <ApprovalCard key={a.approvalId} runId={run.activeRun!.runId} approval={a} />
                      ))}
                    </div>
                  )}
                </article>
              )}
            </div>
          </div>

          {/* Composer + Advisors Dock */}
          <div className={`shrink-0 border-t border-neutral-200/70 bg-white dark:border-white/10 dark:bg-neutral-950 ${docFocused ? 'p-3' : 'px-8 py-3.5'}`}>
            <div className="mx-auto max-w-[740px]">
              <div className="rounded-xl border border-neutral-200 bg-white focus-within:border-neutral-400 dark:border-white/15 dark:bg-neutral-900">
                <div className="flex items-center gap-1.5 px-3 pt-2 text-[11px] text-neutral-400">
                  <span>To:</span>
                  <span
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold"
                    style={{
                      backgroundColor: `${selectedAdvisor.color}15`,
                      color: selectedAdvisor.color,
                    }}
                  >
                    {selectedAdvisor.id === 'host' ? 'Host (default)' : `@${selectedAdvisor.name} (1 turn)`}
                  </span>
                </div>
                <div className="flex items-end gap-2 px-3 py-2">
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSend();
                      }
                    }}
                    placeholder={
                      selectedAdvisor.id === 'host'
                        ? 'Write your thoughts… (Enter to send, Shift+Enter for newline)'
                        : `Ask @${selectedAdvisor.name}, or press Enter to review this discussion…`
                    }
                    className="max-h-32 min-h-[24px] flex-1 resize-none bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-400 dark:text-neutral-100"
                  />
                  {isThisRunActive ? (
                    <button
                      type="button"
                      onClick={() => void run.stop()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 dark:border-white/20 dark:text-neutral-200"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleSend()}
                      disabled={!draft.trim() && selectedAdvisor.id === 'host'}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-neutral-900 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-neutral-700 disabled:opacity-40 dark:bg-white dark:text-neutral-900"
                    >
                      <Send className="h-3 w-3" />
                      Send
                    </button>
                  )}
                </div>
              </div>

              {/* Advisors Dock */}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {advisors.map((advisor) => {
                  const selected = advisor.id === selectedAdvisor.id;
                  return (
                    <button
                      key={advisor.id}
                      type="button"
                      title={advisor.description}
                      onClick={() => {
                        setSelectedAdvisorId(advisor.id);
                        inputRef.current?.focus();
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                        selected
                          ? 'border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900'
                          : 'border-neutral-200 bg-white text-neutral-600 hover:border-neutral-400 hover:text-neutral-900 dark:border-white/15 dark:bg-neutral-900 dark:text-neutral-300'
                      }`}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: selected ? 'currentColor' : advisor.color }}
                      />
                      {advisor.id === 'host' ? advisor.name : `@${advisor.name}`}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Single quiet divider handle between Discussion and right Docs pane */}
        {(docFocused || linkedPageIds.length > 0) && (
          <div className="relative hidden w-px shrink-0 bg-neutral-200/80 md:block dark:bg-white/10">
            <button
              type="button"
              onClick={() => {
                if (docFocused) {
                  setExpandedDocId(null);
                } else if (linkedPageIds[0]) {
                  setExpandedDocId(linkedPageIds[0]);
                }
              }}
              title={docFocused ? 'Expand discussion' : 'Expand doc'}
              aria-label={docFocused ? 'Expand discussion' : 'Expand doc'}
              className="absolute top-1/2 left-1/2 z-10 flex h-8 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-neutral-200/90 bg-white text-neutral-500 shadow-xs transition-colors hover:border-neutral-400 hover:text-neutral-900 dark:border-white/15 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:border-white/30 dark:hover:text-white"
            >
              {docFocused ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
            </button>
          </div>
        )}

        {/* Right Docs & Outcomes Panel — Narrow rail by default, EXPANDS WIDE on click */}
        <aside
          className={
            docFocused
              ? 'flex min-w-0 flex-1 flex-col bg-white transition-all dark:bg-neutral-950'
              : `hidden w-[240px] shrink-0 flex-col bg-neutral-50/70 transition-all md:flex dark:bg-neutral-900/40 ${linkedPageIds.length === 0 ? 'border-l border-neutral-200/80 dark:border-white/10' : ''}`
          }
        >
          {!docFocused ? (
            <div className="flex min-h-0 flex-1 flex-col p-3">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                  Docs ({linkedPageIds.length})
                </span>
                <button
                  type="button"
                  onClick={() => setPickerOpen((o) => !o)}
                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-neutral-600 hover:bg-neutral-200/60 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-white/10"
                >
                  <Plus className="h-3 w-3" />
                  Attach
                </button>
              </div>

              {pickerOpen && (
                <div className="mb-2 max-h-48 overflow-y-auto rounded-lg border border-neutral-200 bg-white p-1 shadow-sm dark:border-white/15 dark:bg-neutral-900">
                  {allDocs.length === 0 ? (
                    <div className="p-2 text-xs text-neutral-400">No docs in this space</div>
                  ) : (
                    allDocs.map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => handleAttachDoc(doc.id)}
                        className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-white/10"
                      >
                        <FileText className="h-3 w-3 shrink-0 text-neutral-400" />
                        <span className="truncate">{doc.title}</span>
                      </button>
                    ))
                  )}
                </div>
              )}

              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
                {linkedPageIds.length === 0 ? (
                  <p className="px-1 py-4 text-xs leading-relaxed text-neutral-400">
                    Attach any space doc to view or edit it wide alongside this discussion.
                  </p>
                ) : (
                  linkedPageIds.map((pid) => {
                    const meta = docById.get(pid);
                    return (
                      <div
                        key={pid}
                        onClick={() => setExpandedDocId(pid)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setExpandedDocId(pid);
                          }
                        }}
                        className="group cursor-pointer rounded-lg border border-neutral-200/90 bg-white p-2.5 transition-colors hover:border-neutral-900 dark:border-white/10 dark:bg-neutral-900 dark:hover:border-white/40"
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-neutral-800 dark:text-neutral-100">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                            <span className="truncate">{meta?.title ?? pid}</span>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDetachDoc(pid);
                            }}
                            title="Detach"
                            className="rounded p-0.5 text-neutral-400 opacity-0 hover:bg-neutral-100 hover:text-neutral-700 group-hover:opacity-100 dark:hover:bg-white/10"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                        <div className="mt-1 text-[11px] text-neutral-400">Click to expand wide</div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex h-9 shrink-0 items-center justify-between border-b border-neutral-200/70 bg-white px-4 text-xs dark:border-white/10 dark:bg-neutral-950">
                <span className="truncate font-semibold text-neutral-900 dark:text-neutral-100">
                  {expandedDoc?.title ?? expandedDocId}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    navigate(`/s/${encodeURIComponent(space)}/p/${encodeURIComponent(expandedDocId!)}`)
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-200"
                >
                  Open page
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                <ErrorBoundary
                  resetKey={expandedDocId}
                  fallback={(error, reset, eventId) => (
                    <PageCrashed onRetry={reset} eventId={eventId} error={error} />
                  )}
                >
                  <PageContent id={expandedDocId!} embedded />
                </ErrorBoundary>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
