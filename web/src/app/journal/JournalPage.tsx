import { useCallback, useEffect, useMemo, useState } from 'react';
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

  const today = useMemo(() => localJournalDate(), []);
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [creatingDate, setCreatingDate] = useState<string | null>(null);

  // Cmd/Ctrl+J or clicking the sidebar Journal link snaps back to Today.
  const jumpToToday = (location.state as { jumpToToday?: number } | null)?.jumpToToday;
  useEffect(() => {
    if (jumpToToday) setSelectedDate(today);
  }, [jumpToToday, today]);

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

  const calendarPanel = (
    <aside className="hidden w-[256px] shrink-0 border-l border-neutral-200 px-3 py-3 lg:block dark:border-neutral-800">
      <div className="mb-2 px-1 text-[11px] font-medium uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
        Calendar
      </div>
      <JournalCalendar
        existingDates={existingDates}
        selectedDate={selectedDate}
        today={today}
        onSelectDate={(date) => setSelectedDate(date)}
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
              other and opens in Reading. PageEditor re-reads its defaultMode
              whenever pageId changes, so switching dates resets the surface. */}
          <PageContent
            id={activeEntry.pageId}
            rightPanel={calendarPanel}
            startInEditMode={canEdit && selectedDate === today}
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
