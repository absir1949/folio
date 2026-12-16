import { useEffect, useState } from 'react';
import { localJournalDate } from '@shared/journal';

/**
 * The local date, kept honest across midnight.
 *
 * A plain `useMemo(() => localJournalDate(), [])` freezes the date at mount:
 * a journal page left open over midnight keeps calling yesterday "today" —
 * the wrong day highlighted, a wrong Today button, the wrong surface. So
 * re-read the clock shortly after every local midnight, and whenever the tab
 * becomes visible again (a laptop asleep across midnight never fires the
 * timer on time; waking up does). Setting the same string is a no-op for
 * React, so ordinary re-renders cost nothing.
 */
export function useToday(): string {
  const [today, setToday] = useState(localJournalDate);
  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      const now = new Date();
      // Two seconds past midnight so the timer never beats the calendar over.
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2, 0);
      timer = window.setTimeout(() => {
        setToday(localJournalDate());
        schedule();
      }, next.getTime() - now.getTime());
    };
    const recheck = () => {
      if (document.visibilityState !== 'visible') return;
      setToday(localJournalDate());
    };
    schedule();
    document.addEventListener('visibilitychange', recheck);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', recheck);
    };
  }, []);
  return today;
}
