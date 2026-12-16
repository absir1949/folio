import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { JournalEntrySummary } from '@shared/contracts';
import { localJournalDate } from '@shared/journal';
import { api } from '../api';
import { useSpaceRole } from '../auth/AuthProvider';
import { canEditContent } from '../auth/roles';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { PageContent } from '../routes/PageContent';
import { PageCrashed } from '../routes/PageCrashed';
import { useToast } from '../ui/Toast';
import { useToday } from './useToday';
import { JournalCalendar } from './JournalCalendar';

/**
 * Journal route (`/s/:space/journal`): opens one full-height native Folio
 * daily page at a time (defaulting to Today, `journals/YYYY-MM-DD.md`), with
 * the right-hand panel showing the Journal Calendar in place of the local
 * graph for instant switching to any date.
 */
export function JournalPage() {
  const { space: routeSpace = '' } = useParams();
  const location = useLocation();
  const queryClient = useQueryClient();
  const toast = useToast();

  // Global Journal: always resolves to the Vault's primary space (`home` when
  // present, otherwise the first accessible space), so switching spaces never
  // fragments or hides the user's daily journal.
  const { data: spacesData } = useQuery({
    queryKey: ['spaces'],
    queryFn: api.listSpaces,
  });
  const journalSpace = useMemo(() => {
    const spaces = spacesData?.spaces ?? [];
    if (spaces.some((s) => s.slug === 'home')) return 'home';
    if (spaces.length > 0) return spaces[0].slug;
    return routeSpace;
  }, [spacesData, routeSpace]);

  const role = useSpaceRole(journalSpace);
  const canEdit = canEditContent(role);

  // Kept honest across midnight (useToday): a page left open over the date
  // roll must not keep calling yesterday "today".
  const today = useToday();
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [creatingDate, setCreatingDate] = useState<string | null>(null);
  const [focusNonce, setFocusNonce] = useState<number>(0);

  // Cmd/Ctrl+J or clicking the sidebar Journal link snaps back to Today —
  // read at the moment of the jump, not from the `today` state: depending on
  // it here would re-fire when useToday rolls at midnight and yank the reader
  // off the page they are looking at.
  const jumpToToday = (location.state as { jumpToToday?: number } | null)?.jumpToToday;
  useEffect(() => {
    if (!jumpToToday) return;
    setSelectedDate(localJournalDate());
    setFocusNonce((n) => n + 1);
  }, [jumpToToday]);

  const journalsQuery = useQuery({
    queryKey: ['journals', journalSpace],
    queryFn: () => api.listJournals(journalSpace, { limit: 50 }),
    enabled: Boolean(journalSpace),
  });

  const entryByDate = useMemo(() => {
    const map = new Map<string, JournalEntrySummary>();
    for (const e of journalsQuery.data?.entries ?? []) map.set(e.date, e);
    return map;
  }, [journalsQuery.data]);

  const existingDates = useMemo(() => new Set<string>(journalsQuery.data?.dates ?? []), [journalsQuery.data]);

  const ensureDate = useCallback(
    async (date: string) => {
      if (!canEdit || creatingDate || !journalSpace) return;
      setCreatingDate(date);
      try {
        await api.ensureJournal(journalSpace, { date });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['journals', journalSpace] }),
          queryClient.invalidateQueries({ queryKey: ['tree', journalSpace] }),
        ]);
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Failed to create journal page', 'error');
      } finally {
        setCreatingDate(null);
      }
    },
    [journalSpace, canEdit, creatingDate, queryClient, toast],
  );

  const activeEntry = entryByDate.get(selectedDate);

  // Whether a page opens in the editor is decided ONCE — at the moment it
  // opens, against the then-current "today". A reactive `selectedDate ===
  // today` would demote the open editor to Reading at midnight under a typing
  // hand; the latch holds the surface until the reader moves to another date.
  const openedPageRef = useRef<string | null>(null);
  const [editPageId, setEditPageId] = useState<string | null>(null);
  useEffect(() => {
    const pageId = activeEntry?.pageId ?? null;
    if (pageId === openedPageRef.current) return;
    openedPageRef.current = pageId;
    const openInEdit = pageId !== null && selectedDate === today;
    setEditPageId(openInEdit ? pageId : null);
    if (openInEdit) setFocusNonce((n) => n + 1);
  }, [activeEntry, selectedDate, today]);

  const calendarPanel = (
    <aside className="hidden w-[256px] shrink-0 border-l border-neutral-200 px-3 py-3 lg:block dark:border-neutral-800">
      <div className="mb-2 px-1 text-[11px] font-medium uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
        Calendar
      </div>
      <JournalCalendar
        existingDates={existingDates}
        selectedDate={selectedDate}
        today={today}
        onSelectDate={(date) => {
          setSelectedDate(date);
          if (date === today && selectedDate === today) setFocusNonce((n) => n + 1);
        }}
      />
    </aside>
  );

  if (activeEntry) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col">
        <ErrorBoundary
          resetKey={activeEntry.pageId}
          fallback={(error, reset, eventId) => <PageCrashed onRetry={reset} eventId={eventId} error={error} />}
        >
          {/* A journal is written, not read (owner, 16.12): TODAY's entry
              opens straight in Live edit, every other date is a page like any
              other and opens in Reading — decided once per opened page (the
              latch above), and PageEditor re-reads its defaultMode whenever
              pageId changes, so switching dates resets the surface. */}
          <PageContent
            id={activeEntry.pageId}
            rightPanel={calendarPanel}
            startInEditMode={canEdit && activeEntry.pageId === editPageId}
            focusAtEnd={canEdit && activeEntry.pageId === editPageId ? focusNonce : undefined}
          />
        </ErrorBoundary>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        {journalsQuery.isLoading ? (
          <div className="p-8 text-sm text-neutral-400">Loading…</div>
        ) : (
          <div className="mx-auto w-full max-w-[46rem] px-6 py-16">
            <h1 className="text-[32px] font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {selectedDate}
            </h1>
            {canEdit ? (
              <button
                type="button"
                disabled={creatingDate === selectedDate}
                onClick={() => void ensureDate(selectedDate)}
                className="mt-4 text-sm text-neutral-500 transition-colors hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
              >
                {creatingDate === selectedDate ? 'Creating…' : 'Start writing…'}
              </button>
            ) : (
              <p className="mt-4 text-sm text-neutral-400 dark:text-neutral-500">No journal entry for this day.</p>
            )}
          </div>
        )}
      </div>
      {calendarPanel}
    </div>
  );
}
