import { describe, expect, it } from 'vitest';
import {
  appendToJournalMarkdown,
  defaultJournalMarkdown,
  diffJournalDays,
  isJournalDate,
  journalRelPath,
  parseJournalDateFromPath,
  relativeJournalLabel,
  shiftJournalDate,
} from './journal.js';

describe('shared/journal', () => {
  it('validates strict calendar dates', () => {
    expect(isJournalDate('2026-12-16')).toBe(true);
    expect(isJournalDate('2024-02-29')).toBe(true);
    expect(isJournalDate('2026-02-29')).toBe(false);
    expect(isJournalDate('2026-02-30')).toBe(false);
    expect(isJournalDate('2026-13-01')).toBe(false);
    expect(isJournalDate('2026-1-1')).toBe(false);
    expect(isJournalDate('not-a-date')).toBe(false);
  });

  it('builds and parses journal paths', () => {
    expect(journalRelPath('2026-12-16')).toBe('journals/2026-12-16.md');
    expect(parseJournalDateFromPath('journals/2026-12-16.md')).toBe('2026-12-16');
    expect(parseJournalDateFromPath('journals/2026-02-30.md')).toBeNull();
    expect(parseJournalDateFromPath('notes/2026-12-16.md')).toBeNull();
    expect(parseJournalDateFromPath('journals/readme.md')).toBeNull();
  });

  it('computes relative labels and date shifts', () => {
    expect(shiftJournalDate('2026-12-16', -1)).toBe('2026-12-15');
    expect(shiftJournalDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(diffJournalDays('2026-12-16', '2026-12-15')).toBe(1);
    expect(relativeJournalLabel('2026-12-16', '2026-12-16')).toBe('Today');
    expect(relativeJournalLabel('2026-12-15', '2026-12-16')).toBe('Yesterday');
    expect(relativeJournalLabel('2026-12-17', '2026-12-16')).toBe('Tomorrow');
    expect(relativeJournalLabel('2026-12-12', '2026-12-16')).toBe('4 days ago');
    expect(relativeJournalLabel('2026-11-01', '2026-12-16')).toBeNull();
  });

  it('creates default starter markdown', () => {
    expect(defaultJournalMarkdown('2026-12-16')).toBe('# 2026-12-16\n\n');
    expect(defaultJournalMarkdown('2026-12-16', '- Shipped journal')).toBe('# 2026-12-16\n\n- Shipped journal\n');
  });

  it('appends cleanly to the end or under a matching H2 heading', () => {
    const base = '# 2026-12-16\n\n- Morning note\n';
    expect(appendToJournalMarkdown(base, '- Evening note')).toBe('# 2026-12-16\n\n- Morning note\n\n- Evening note\n');

    // Adds new H2 section when missing
    const withSection = appendToJournalMarkdown(base, '- Agent finished report', 'Agent Log');
    expect(withSection).toBe('# 2026-12-16\n\n- Morning note\n\n## Agent Log\n\n- Agent finished report\n');

    // Appends inside existing H2 section (case-insensitive) before next H2
    const multi = '# 2026-12-16\n\n## Agent Log\n\n- First item\n\n## Notes\n\n- Keep me\n';
    expect(appendToJournalMarkdown(multi, '- Second item', 'agent log')).toBe(
      '# 2026-12-16\n\n## Agent Log\n\n- First item\n- Second item\n\n## Notes\n\n- Keep me\n',
    );
  });
});
