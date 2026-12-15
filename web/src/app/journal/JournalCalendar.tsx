import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { localJournalDate } from '@shared/journal';

export interface JournalCalendarProps {
  /** All YYYY-MM-DD dates in the space that already have a journal entry. */
  existingDates: ReadonlySet<string>;
  /** Currently focused/selected date (YYYY-MM-DD). */
  selectedDate: string;
  /** Today's local YYYY-MM-DD date. */
  today?: string;
  onSelectDate: (date: string) => void;
}

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function monthLabel(year: number, month: number): string {
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month, 1)),
  );
}

/**
 * Compact monthly calendar for jumping to any journal date. Days with an
 * existing entry display a subtle indicator dot.
 */
export function JournalCalendar({ existingDates, selectedDate, today = localJournalDate(), onSelectDate }: JournalCalendarProps) {
  const initialYear = Number(selectedDate.slice(0, 4)) || Number(today.slice(0, 4));
  const initialMonth = (Number(selectedDate.slice(5, 7)) || Number(today.slice(5, 7))) - 1;
  const [viewYear, setViewYear] = useState(initialYear);
  const [viewMonth, setViewMonth] = useState(initialMonth);

  useEffect(() => {
    const y = Number(selectedDate.slice(0, 4));
    const m = Number(selectedDate.slice(5, 7)) - 1;
    if (Number.isFinite(y) && Number.isFinite(m) && m >= 0 && m <= 11) {
      setViewYear(y);
      setViewMonth(m);
    }
  }, [selectedDate]);

  const cells = useMemo(() => {
    const firstDay = new Date(Date.UTC(viewYear, viewMonth, 1));
    // Monday = 0 .. Sunday = 6
    const startOffset = (firstDay.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const out: Array<{ date: string; day: number } | null> = [];
    for (let i = 0; i < startOffset; i++) out.push(null);
    for (let day = 1; day <= daysInMonth; day++) {
      out.push({ date: `${viewYear}-${pad2(viewMonth + 1)}-${pad2(day)}`, day });
    }
    return out;
  }, [viewYear, viewMonth]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    setViewYear(Number(today.slice(0, 4)));
    setViewMonth(Number(today.slice(5, 7)) - 1);
    onSelectDate(today);
  };

  return (
    <div className="rounded-xl border border-neutral-200/90 bg-white p-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.04)] dark:border-neutral-800 dark:bg-neutral-900/80">
      <div className="mb-2.5 flex items-center justify-between gap-1">
        <span className="text-[13px] font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
          {monthLabel(viewYear, viewMonth)}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={goToday}
            className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
          >
            Today
          </button>
          <button
            type="button"
            onClick={goPrevMonth}
            aria-label="Previous month"
            className="rounded-md p-1 text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            onClick={goNextMonth}
            aria-label="Next month"
            className="rounded-md p-1 text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-y-1 text-center">
        {WEEKDAYS.map((wd) => (
          <div key={wd} className="pb-1 text-[10px] font-medium uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
            {wd}
          </div>
        ))}
        {cells.map((cell, idx) => {
          if (!cell) return <div key={`empty-${idx}`} />;
          const hasEntry = existingDates.has(cell.date);
          const isToday = cell.date === today;
          const isSelected = cell.date === selectedDate;
          return (
            <button
              key={cell.date}
              type="button"
              onClick={() => onSelectDate(cell.date)}
              title={hasEntry ? `${cell.date} — open journal` : `${cell.date} — start journal`}
              className={`relative mx-auto flex h-7 w-7 flex-col items-center justify-center rounded-md text-[12px] transition-colors ${
                isSelected
                  ? 'bg-neutral-900 font-semibold text-white dark:bg-white dark:text-neutral-950'
                  : isToday
                    ? 'font-semibold text-amber-700 ring-1 ring-amber-400/80 hover:bg-amber-50 dark:text-amber-300 dark:ring-amber-400/50 dark:hover:bg-amber-950/40'
                    : hasEntry
                      ? 'font-medium text-neutral-900 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-800'
                      : 'text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:text-neutral-500 dark:hover:bg-neutral-800/80 dark:hover:text-neutral-300'
              }`}
            >
              <span>{cell.day}</span>
              {hasEntry && (
                <span
                  aria-hidden="true"
                  className={`absolute bottom-0.5 h-1 w-1 rounded-full ${
                    isSelected ? 'bg-amber-300 dark:bg-amber-600' : 'bg-amber-500 dark:bg-amber-400'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
