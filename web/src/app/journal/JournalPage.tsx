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
  const { space = '' } = useParams();
  const location = useLocation();
  const role = useSpaceRole(space);
  const canEdit = canEditContent(role);
  const queryClient = useQueryClient();
  const toast = useToast();

  const today = useMemo(() => localJournalDate(), []);
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [creatingDate, setCreatingDate] = useState<string | null>(null);

  // Cmd/Ctrl+Shift+J or clicking the sidebar Journal link snaps back to Today.
  const jumpToToday = (location.state as { jumpToToday?: number } | null)?.jumpToToday;
  useEffect(() => {
    if (jumpToToday) setSelectedDate(today);
  }, [jumpToToday, today]);

  const journalsQuery = useQuery({
    queryKey: ['journals', space],
    queryFn: () => api.listJournals(space, { limit: 50 }),
    enabled: Boolean(space),
  });

  const entryByDate = useMemo(() => {
    const map = new Map<string, JournalEntrySummary>();
    for (const e of journalsQuery.data?.entries ?? []) map.set(e.date, e);
    return map;
  }, [journalsQuery.data]);

  const existingDates = useMemo(() => new Set<string>(journalsQuery.data?.dates ?? []), [journalsQuery.data]);

  const ensureDate = useCallback(
    async (date: string) => {
      if (!canEdit || creatingDate) return;
      setCreatingDate(date);
      try {
        await api.ensureJournal(space, { date });
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['journals', space] }),
          queryClient.invalidateQueries({ queryKey: ['tree', space] }),
        ]);
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Failed to create journal page', 'error');
      } finally {
        setCreatingDate(null);
      }
    },
    [space, canEdit, creatingDate, queryClient, toast],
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
          <PageContent id={activeEntry.pageId} rightPanel={calendarPanel} />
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
