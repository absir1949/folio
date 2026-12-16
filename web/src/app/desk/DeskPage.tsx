import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, MessageSquare, Plus, Zap } from 'lucide-react';
import type { AssistantConversationSummary, DeskStatus } from '@shared/contracts';
import { api } from '../api';
import { useToast } from '../ui/Toast';

function formatRelative(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}

const ACTIVE_COLUMNS: ReadonlyArray<{
  key: Exclude<DeskStatus, 'done'>;
  title: string;
  emptyText: string;
  accentClass: string;
}> = [
  {
    key: 'needs_you',
    title: 'Needs You',
    emptyText: 'Nothing waiting for your input',
    accentClass: 'bg-amber-50/40 border-amber-200/60 dark:bg-amber-950/15 dark:border-amber-900/40',
  },
  {
    key: 'to_review',
    title: 'To Review',
    emptyText: 'No finished deliverables waiting',
    accentClass: 'bg-neutral-100/80 border-neutral-200/80 dark:bg-white/[0.03] dark:border-white/10',
  },
  {
    key: 'running',
    title: 'Running',
    emptyText: 'No active background runs',
    accentClass: 'bg-neutral-100/80 border-neutral-200/80 dark:bg-white/[0.03] dark:border-white/10',
  },
];

/**
 * Space Desk (`/s/:space/desk`): attention-priority live view of all active
 * Discussions and Sessions in this space.
 *
 * Column order strictly follows human attention priority:
 *   1. Needs You  2. To Review  3. Running  4. Done (collapsed by default)
 */
export function DeskPage() {
  const { space = '' } = useParams<{ space: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [doneExpanded, setDoneExpanded] = useState(false);

  const deskQuery = useQuery({
    queryKey: ['assistant', 'conversations', space],
    queryFn: () => api.listSpaceDeskItems(space),
    enabled: Boolean(space),
    refetchInterval: 10_000,
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, deskStatus }: { id: string; deskStatus: DeskStatus }) =>
      api.updateAssistantConversation(id, { deskStatus }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations', space] });
      void queryClient.invalidateQueries({ queryKey: ['assistant', 'conversations'] });
    },
    onError: (err) => {
      toast(err instanceof Error ? err.message : 'Failed to update status', 'error');
    },
  });

  const grouped = useMemo(() => {
    const map: Record<DeskStatus, AssistantConversationSummary[]> = {
      needs_you: [],
      to_review: [],
      running: [],
      done: [],
    };
    for (const item of deskQuery.data?.items ?? []) {
      const status: DeskStatus = item.activeRunId ? 'running' : (item.deskStatus ?? 'needs_you');
      map[status].push(item);
    }
    return map;
  }, [deskQuery.data]);

  const openThread = (conversationId: string) => {
    navigate(`/s/${encodeURIComponent(space)}/desk/${encodeURIComponent(conversationId)}`);
  };

  const openNewDiscussion = () => {
    navigate(`/s/${encodeURIComponent(space)}/desk/new`);
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-neutral-50/60 dark:bg-neutral-950">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-neutral-200/80 bg-white px-6 py-3 dark:border-white/10 dark:bg-neutral-900/60">
        <div className="min-w-0">
          <h1 className="text-[15px] font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">Desk</h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Active discussions and agent work in this space, ordered by what needs you first.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewDiscussion}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-neutral-700 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
        >
          <Plus className="h-3.5 w-3.5" />
          New Discussion
        </button>
      </div>

      {/* Columns */}
      <div className="min-h-0 flex-1 overflow-auto p-5">
        {deskQuery.isLoading ? (
          <div className="p-4 text-sm text-neutral-400">Loading Desk…</div>
        ) : (
          <div className="flex min-h-full items-start gap-3.5">
            {ACTIVE_COLUMNS.map((col) => {
              const items = grouped[col.key];
              return (
                <div
                  key={col.key}
                  className={`flex min-w-[250px] flex-1 flex-col rounded-xl border p-2.5 ${col.accentClass}`}
                >
                  <div className="mb-2.5 flex items-center justify-between px-1.5">
                    <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">{col.title}</span>
                    <span className="text-[11px] font-medium text-neutral-400">{items.length}</span>
                  </div>

                  {items.length === 0 ? (
                    <div className="px-2 py-6 text-center text-xs text-neutral-400 dark:text-neutral-500">
                      {col.emptyText}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {items.map((item) => (
                        <div
                          key={item.conversationId}
                          onClick={() => openThread(item.conversationId)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openThread(item.conversationId);
                            }
                          }}
                          className="group cursor-pointer rounded-lg border border-neutral-200/90 bg-white p-3 shadow-[0_1px_2px_rgb(0_0_0/0.03)] transition-colors hover:border-neutral-400 dark:border-white/10 dark:bg-neutral-900 dark:hover:border-white/25"
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-neutral-400">
                            <span className="inline-flex items-center gap-1 font-medium text-neutral-500 dark:text-neutral-400">
                              {item.kind === 'session' ? (
                                <Zap className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <MessageSquare className="h-3 w-3 text-blue-600" />
                              )}
                              {item.kind === 'session' ? 'Session' : 'Discussion'}
                            </span>
                            <span>{formatRelative(item.updatedAt)}</span>
                          </div>
                          <div className="line-clamp-2 text-[13px] font-medium leading-snug text-neutral-900 dark:text-neutral-100">
                            {item.title || 'Untitled discussion'}
                          </div>
                          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-neutral-400">
                            <span>
                              {(item.linkedPageIds?.length ?? 0) > 0
                                ? `${item.linkedPageIds!.length} linked doc${item.linkedPageIds!.length > 1 ? 's' : ''}`
                                : 'No linked docs'}
                            </span>
                            <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                              {col.key !== 'running' && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updateStatus.mutate({ id: item.conversationId, deskStatus: 'done' });
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-neutral-200 bg-neutral-50 px-1.5 py-0.5 text-[11px] font-medium text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:border-white/15 dark:bg-white/5 dark:text-neutral-300"
                                >
                                  <Check className="h-3 w-3" />
                                  Done
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Done column — collapsed by default on the right */}
            {!doneExpanded ? (
              <button
                type="button"
                onClick={() => setDoneExpanded(true)}
                title="Expand Done"
                className="flex w-11 shrink-0 flex-col items-center gap-2.5 rounded-xl border border-neutral-200/80 bg-neutral-100/80 py-3 text-neutral-500 transition-colors hover:bg-neutral-200/70 hover:text-neutral-800 dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-400 dark:hover:bg-white/[0.07]"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span
                  className="text-xs font-semibold tracking-wide"
                  style={{ writingMode: 'vertical-rl' }}
                >
                  Done ({grouped.done.length})
                </span>
              </button>
            ) : (
              <div className="flex w-[260px] shrink-0 flex-col rounded-xl border border-neutral-200/80 bg-neutral-100/70 p-2.5 dark:border-white/10 dark:bg-white/[0.03]">
                <div className="mb-2.5 flex items-center justify-between px-1.5">
                  <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                    Done ({grouped.done.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setDoneExpanded(false)}
                    className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-neutral-500 hover:bg-neutral-200/70 hover:text-neutral-800 dark:hover:bg-white/10"
                  >
                    Collapse
                    <ChevronRight className="h-3 w-3" />
                  </button>
                </div>
                {grouped.done.length === 0 ? (
                  <div className="px-2 py-6 text-center text-xs text-neutral-400">No completed items yet</div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {grouped.done.map((item) => (
                      <div
                        key={item.conversationId}
                        onClick={() => openThread(item.conversationId)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openThread(item.conversationId);
                          }
                        }}
                        className="cursor-pointer rounded-lg border border-neutral-200/70 bg-white/75 p-2.5 opacity-80 transition-opacity hover:opacity-100 dark:border-white/10 dark:bg-neutral-900/70"
                      >
                        <div className="mb-1 flex items-center justify-between text-[11px] text-neutral-400">
                          <span>Done</span>
                          <span>{formatRelative(item.updatedAt)}</span>
                        </div>
                        <div className="line-clamp-2 text-[13px] font-medium text-neutral-700 dark:text-neutral-300">
                          {item.title || 'Untitled discussion'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
