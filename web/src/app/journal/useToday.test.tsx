// @vitest-environment jsdom
/**
 * useToday: the local date must stay honest across midnight. A page left open
 * over the date roll (review finding, 16.12) used to keep calling yesterday
 * "today" — the timer re-reads the clock shortly after each midnight, and a
 * visibilitychange re-check covers a laptop asleep across the roll.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useToday } from './useToday';

let shown = '';
function Probe() {
  shown = useToday();
  return null;
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 16, 23, 58, 0) });
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('useToday', () => {
  it('rolls over at midnight without a reload, and keeps scheduling', () => {
    render(<Probe />);
    expect(shown).toBe('2026-12-16');

    act(() => {
      vi.setSystemTime(new Date(2026, 11, 17, 0, 0, 3));
      // Mount was 23:58:00, the timer's deadline midnight+2s: advance past it.
      vi.advanceTimersByTime(150000);
    });
    expect(shown).toBe('2026-12-17');

    // It keeps scheduling: one tick of a full day crosses exactly the one
    // re-scheduled midnight, landing on the next day.
    act(() => {
      vi.advanceTimersByTime(86400000);
    });
    expect(shown).toBe('2026-12-18');
  });

  it('re-reads when the tab becomes visible again (wake from sleep)', () => {
    render(<Probe />);
    expect(shown).toBe('2026-12-16');

    act(() => {
      vi.setSystemTime(new Date(2026, 11, 19, 9, 30, 0));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(shown).toBe('2026-12-19');
  });
});
