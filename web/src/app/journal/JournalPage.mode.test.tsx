// @vitest-environment jsdom
/**
 * Journal opening mode (owner, 16.12): a journal is written, not read — the
 * entry for TODAY opens straight in Live edit, any other date is a page like
 * any other and opens in Reading. Jumping back to Today re-enters Live edit.
 * The decision is latched per opened page: midnight rolling under the open
 * editor must not demote it mid-edit.
 *
 * PageContent is stubbed and only its `startInEditMode` / `id` props are
 * captured: what the editor does with them is covered by the editor's own
 * tests (defaultMode applies on mount and on pageId change).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { localJournalDate, shiftJournalDate } from '@shared/journal';
import { ToastProvider } from '../ui/Toast';
import { JournalPage } from './JournalPage';

const { listJournals, todayRef } = vi.hoisted(() => ({ listJournals: vi.fn(), todayRef: { current: '' } }));

// The clock is under the test's control: the latch test simulates midnight
// passing under the open editor.
vi.mock('./useToday', () => ({
  useToday: () => todayRef.current,
}));

/** Props of the most recent PageContent render. */
let latest: { id: string; startInEditMode?: boolean; focusAtEnd?: number } | null = null;

vi.mock('../routes/PageContent', () => ({
  PageContent: (props: { id: string; startInEditMode?: boolean; focusAtEnd?: number; rightPanel?: React.ReactNode }) => {
    latest = { id: props.id, startInEditMode: props.startInEditMode, focusAtEnd: props.focusAtEnd };
    return <div data-testid="page-content">{props.rightPanel ?? null}</div>;
  },
}));
vi.mock('../auth/AuthProvider', () => ({
  useSpaceRole: () => 'admin',
}));
vi.mock('../api', () => ({
  api: {
    listSpaces: vi.fn(async () => ({ spaces: [{ slug: 'home', title: 'Home' }] })),
    listJournals,
  },
}));

const entry = (date: string, pageId: string) => ({
  date,
  pageId,
  path: `journals/${date}.md`,
  title: date,
  updatedAt: '',
  backlinkCount: 0,
});

/** A second date that is always inside the month the calendar shows first. */
function otherVisibleDate(today: string): string {
  return Number(today.slice(8)) >= 2 ? shiftJournalDate(today, -1) : shiftJournalDate(today, 1);
}

function journalTree(client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/s/home/journal']}>
          <Routes>
            <Route path="/s/:space/journal" element={<JournalPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}

function renderJournal() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = journalTree(client);
  return { ...render(tree), tree };
}

describe('JournalPage opening mode', () => {
  beforeEach(() => {
    todayRef.current = localJournalDate();
    const today = todayRef.current;
    const other = otherVisibleDate(today);
    listJournals.mockResolvedValue({
      space: 'home',
      entries: [entry(today, 'p-today'), entry(other, 'p-other')],
      hasMore: false,
      nextCursor: null,
      dates: [today, other],
    });
  });

  afterEach(() => {
    cleanup();
    listJournals.mockReset();
    latest = null;
  });

  it('opens today in Live edit, another date in Reading, and back to Live edit on Today', async () => {
    const today = todayRef.current;
    const other = otherVisibleDate(today);
    renderJournal();

    // Landing on Today: straight into Live edit, focused at the end.
    await waitFor(() => expect(latest?.id).toBe('p-today'));
    expect(latest?.startInEditMode).toBe(true);
    const firstFocus = latest?.focusAtEnd ?? 0;
    expect(firstFocus).toBeGreaterThan(0);

    // A past (or other) day: a page like any other, Reading, no auto-focus.
    fireEvent.click(screen.getByTitle(`${other} — open journal`));
    await waitFor(() => expect(latest?.id).toBe('p-other'));
    expect(latest?.startInEditMode).toBe(false);
    expect(latest?.focusAtEnd).toBeUndefined();

    // Back to Today from the calendar: writing again, new focus token.
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => expect(latest?.id).toBe('p-today'));
    expect(latest?.startInEditMode).toBe(true);
    const secondFocus = latest?.focusAtEnd ?? 0;
    expect(secondFocus).toBeGreaterThan(firstFocus);

    // Clicking Today while already on Today bumps the focus token again.
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => expect(latest?.focusAtEnd).toBeGreaterThan(secondFocus));
  });

  it('keeps the open editor when midnight passes, and resets on the next date change', async () => {
    const today = todayRef.current;
    const other = otherVisibleDate(today);
    const { rerender, tree } = renderJournal();

    await waitFor(() => expect(latest?.id).toBe('p-today'));
    expect(latest?.startInEditMode).toBe(true);

    // Midnight rolls: useToday now reports tomorrow; the page under the
    // reader's hand must NOT be demoted to Reading mid-edit.
    todayRef.current = '2030-01-01';
    rerender(tree);
    expect(latest?.id).toBe('p-today');
    expect(latest?.startInEditMode).toBe(true);

    // The next deliberate date change decides afresh — the rolled-over page
    // is now a past day, so it opens (and re-opens) in Reading.
    fireEvent.click(screen.getByTitle(`${other} — open journal`));
    await waitFor(() => expect(latest?.id).toBe('p-other'));
    expect(latest?.startInEditMode).toBe(false);
  });
});
