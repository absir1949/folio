/**
 * Shared Journal helpers: daily log file conventions (`journals/YYYY-MM-DD.md`),
 * strict calendar date validation, and display formatting. Pure TypeScript with
 * no DOM or Node APIs so both server and web import the same rules.
 */

export const JOURNAL_FOLDER = 'journals';

const JOURNAL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const JOURNAL_PATH_RE = /^journals\/(\d{4}-\d{2}-\d{2})\.md$/;

/** Strict `YYYY-MM-DD` validation (rejects impossible dates like `2026-02-30`). */
export function isJournalDate(value: string): boolean {
  const m = JOURNAL_DATE_RE.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** Canonical relative path for a journal day inside a space. */
export function journalRelPath(date: string): string {
  return `${JOURNAL_FOLDER}/${date}.md`;
}

/** Extracts `YYYY-MM-DD` from `journals/YYYY-MM-DD.md`, or null for any other path. */
export function parseJournalDateFromPath(relPath: string): string | null {
  const m = JOURNAL_PATH_RE.exec(relPath);
  if (!m) return null;
  return isJournalDate(m[1]) ? m[1] : null;
}

/** Local calendar date (`YYYY-MM-DD`) for the given Date (defaults to now). */
export function localJournalDate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** UTC calendar date (`YYYY-MM-DD`) for the given Date (defaults to now). */
export function utcJournalDate(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Parses a validated `YYYY-MM-DD` into a UTC Date at midnight (safe from DST shifts). */
export function journalDateToUtc(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Adds `deltaDays` (positive or negative) to a `YYYY-MM-DD` date string. */
export function shiftJournalDate(date: string, deltaDays: number): string {
  const d = journalDateToUtc(date);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/** Whole-day difference `a - b` (positive when `a` is after `b`). */
export function diffJournalDays(a: string, b: string): number {
  const ms = journalDateToUtc(a).getTime() - journalDateToUtc(b).getTime();
  return Math.round(ms / 86_400_000);
}

/** Human-friendly English date heading, e.g. `Wednesday, December 16, 2026`. */
export function formatJournalLongDate(date: string): string {
  const d = journalDateToUtc(date);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

/** Relative label against `today` (`Today`, `Yesterday`, `Tomorrow`, `3 days ago`, or null). */
export function relativeJournalLabel(date: string, today: string): string | null {
  const delta = diffJournalDays(date, today);
  if (delta === 0) return 'Today';
  if (delta === -1) return 'Yesterday';
  if (delta === 1) return 'Tomorrow';
  if (delta < 0 && delta >= -14) return `${-delta} days ago`;
  if (delta > 0 && delta <= 14) return `In ${delta} days`;
  return null;
}

/** Default starter Markdown for a brand-new daily journal page (native Folio H1 date heading). */
export function defaultJournalMarkdown(date: string, initialText?: string): string {
  const body = initialText?.trim();
  return body ? `# ${date}\n\n${body}\n` : `# ${date}\n\n`;
}

/**
 * Appends `text` to an existing journal Markdown body. When `heading` is
 * provided, inserts under the matching `## <heading>` section (creating it at
 * the end of the document if missing).
 */
export function appendToJournalMarkdown(existing: string, text: string, heading?: string): string {
  const addition = text.trim();
  if (!addition) return existing;
  const normalized = existing.replace(/\r\n?/g, '\n');

  if (!heading?.trim()) {
    const trimmedEnd = normalized.replace(/\s+$/, '');
    if (!trimmedEnd) return `${addition}\n`;
    return `${trimmedEnd}\n\n${addition}\n`;
  }

  const targetHeading = heading.trim();
  const lines = normalized.split('\n');
  const headingRe = /^##\s+(.+?)\s*$/;
  let sectionStart = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = headingRe.exec(lines[i]);
    if (m && m[1].toLowerCase() === targetHeading.toLowerCase()) {
      sectionStart = i;
      break;
    }
  }

  if (sectionStart === -1) {
    const trimmedEnd = normalized.replace(/\s+$/, '');
    const prefix = trimmedEnd ? `${trimmedEnd}\n\n` : '';
    return `${prefix}## ${targetHeading}\n\n${addition}\n`;
  }

  // Find the end of this H2 section (next H1/H2 heading or EOF).
  let sectionEnd = lines.length;
  for (let i = sectionStart + 1; i < lines.length; i++) {
    if (/^#{1,2}\s+/.test(lines[i])) {
      sectionEnd = i;
      break;
    }
  }

  // Trim trailing blank lines inside the section so we insert cleanly.
  let insertAt = sectionEnd;
  while (insertAt > sectionStart + 1 && lines[insertAt - 1].trim() === '') {
    insertAt--;
  }

  const before = lines.slice(0, insertAt);
  const after = lines.slice(sectionEnd);
  const needsGapBefore = before.length > 0 && before[before.length - 1].trim() !== '' && insertAt === sectionStart + 1;
  const inserted = needsGapBefore ? ['', addition] : [addition];
  const merged = after.length > 0 ? [...before, ...inserted, '', ...after] : [...before, ...inserted];
  return `${merged.join('\n').replace(/\s+$/, '')}\n`;
}
