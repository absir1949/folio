/**
 * Daily Journal service (`journals/YYYY-MM-DD.md`).
 *
 * Every journal day is an ordinary Markdown document in the space's Git
 * repository, so Git history, Yjs collaboration, full-text search, backlinks,
 * graph, and offline mode work automatically. Access control uses the single
 * role resolver (`visiblePagesSql` for reads, `session.effectivePageRole` for
 * single-page access).
 */
import type {
  AppendJournalResponse,
  EnsureJournalResponse,
  JournalEntrySummary,
  JournalListResponse,
  PageMeta,
  User,
} from '../../shared/contracts.js';
import {
  JOURNAL_FOLDER,
  appendToJournalMarkdown,
  defaultJournalMarkdown,
  isJournalDate,
  journalRelPath,
  parseJournalDateFromPath,
  shiftJournalDate,
} from '../../shared/journal.js';
import { query, queryOne } from '../db/pool.js';
import { visiblePagesSql, type PageViewer } from '../accessSql.js';
import * as session from '../auth/session.js';
import * as collab from '../collab.js';
import { badRequest, forbidden } from '../errors.js';
import * as gitSync from '../gitSync.js';
import * as storage from '../storage.js';
import { substituteTemplate, todayDateStamp } from '../templateVars.js';

const DEFAULT_LIST_LIMIT = 10;
const MAX_LIST_LIMIT = 50;
const JOURNAL_TEMPLATE_PATHS = ['_templates/journal.md', '_templates/daily.md'] as const;

interface JournalIndexRow {
  id: string;
  path: string;
  title: string;
  updated_at: string;
}

interface BacklinkCountRow {
  target_page_id: string;
  cnt: number;
}

export function clampJournalLimit(raw: unknown, fallback = DEFAULT_LIST_LIMIT): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX_LIST_LIMIT, Math.max(1, Math.floor(n)));
}

/**
 * Lists visible daily journal entries of a space in reverse chronological order.
 * Also returns the full list of visible journal dates (`dates`) so the client
 * can render calendar activity dots without extra requests.
 */
export async function listJournals(
  space: string,
  viewer: PageViewer,
  options: { before?: string; limit?: number } = {},
): Promise<JournalListResponse> {
  const limit = clampJournalLimit(options.limit);
  if (options.before !== undefined && !isJournalDate(options.before)) {
    throw badRequest('before must be a valid YYYY-MM-DD date');
  }

  const params: unknown[] = [space, `${JOURNAL_FOLDER}/%`];
  const visible = visiblePagesSql('p', viewer, params, { excludeTemplates: true });
  const rows = await query<JournalIndexRow>(
    `SELECT p.id, p.path, p.title, p.updated_at
       FROM pages_index p
      WHERE p.space_slug = $1
        AND p.kind = 'doc'
        AND p.path LIKE $2
        AND ${visible}
      ORDER BY p.path DESC`,
    params,
  );

  const parsed: Array<{ date: string; row: JournalIndexRow }> = [];
  for (const row of rows) {
    const date = parseJournalDateFromPath(row.path);
    if (date) parsed.push({ date, row });
  }

  // Descending by YYYY-MM-DD (already ordered by path DESC, sort explicitly to be certain).
  parsed.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  const dates = parsed.map((p) => p.date);
  const filtered = options.before ? parsed.filter((p) => p.date < options.before!) : parsed;
  const pageSlice = filtered.slice(0, limit);
  const hasMore = filtered.length > limit;
  const nextCursor = hasMore && pageSlice.length > 0 ? pageSlice[pageSlice.length - 1].date : null;

  const backlinkCounts = await countVisibleBacklinks(
    pageSlice.map((p) => p.row.id),
    viewer,
  );

  const entries: JournalEntrySummary[] = pageSlice.map(({ date, row }) => ({
    date,
    pageId: row.id,
    path: row.path,
    title: row.title,
    updatedAt: new Date(row.updated_at).toISOString(),
    backlinkCount: backlinkCounts.get(row.id) ?? 0,
  }));

  return { space, entries, hasMore, nextCursor, dates };
}

async function countVisibleBacklinks(pageIds: readonly string[], viewer: PageViewer): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (pageIds.length === 0) return result;
  const params: unknown[] = [pageIds];
  const visible = visiblePagesSql('s', viewer, params, { excludeTemplates: true });
  const rows = await query<BacklinkCountRow>(
    `SELECT l.target_page_id, COUNT(DISTINCT l.source_page_id)::int AS cnt
       FROM page_links l
       JOIN pages_index s ON s.id = l.source_page_id
      WHERE l.target_page_id = ANY($1::text[])
        AND l.kind = 'page'
        AND ${visible}
      GROUP BY l.target_page_id`,
    params,
  );
  for (const row of rows) result.set(row.target_page_id, Number(row.cnt) || 0);
  return result;
}

async function findJournalIndexId(space: string, date: string): Promise<string | null> {
  const rel = journalRelPath(date);
  const row = await queryOne<{ id: string }>(
    `SELECT id FROM pages_index WHERE space_slug = $1 AND path = $2 AND kind = 'doc' LIMIT 1`,
    [space, rel],
  );
  return row?.id ?? null;
}

/** Reads `_templates/journal.md` or `_templates/daily.md` if present in the space. */
async function readJournalTemplateBody(space: string, date: string, authorName: string): Promise<string | null> {
  for (const tplPath of JOURNAL_TEMPLATE_PATHS) {
    const row = await queryOne<{ id: string }>(
      `SELECT id FROM pages_index WHERE space_slug = $1 AND path = $2 AND kind = 'doc' LIMIT 1`,
      [space, tplPath],
    );
    if (!row) continue;
    try {
      const raw = await storage.readFreshDocBody(row.id);
      return substituteTemplate(raw, { date, author: authorName, title: date });
    } catch {
      // Ignore unreadable template and fall back to default starter.
    }
  }
  return null;
}

/**
 * Ensures `journals/YYYY-MM-DD.md` exists in the space. Idempotent: if the page
 * already exists, returns it without overwriting. If newly created, applies
 * `_templates/journal.md` (or `_templates/daily.md`) when available.
 */
export async function ensureJournalPage(
  space: string,
  date: string,
  user: User,
  options: { initialText?: string; language?: string } = {},
): Promise<EnsureJournalResponse> {
  if (!isJournalDate(date)) throw badRequest('date must be a valid YYYY-MM-DD date');

  const existingId = await findJournalIndexId(space, date);
  if (existingId) {
    const entry = await storage.getEntry(existingId);
    if (entry) {
      const role = await session.effectivePageRole(user, entry);
      if (!role) throw forbidden('no access to this journal page');
      return { date, page: storage.toPageMeta(entry), created: false };
    }
  }

  let docBody = await readJournalTemplateBody(space, date, user.name);
  if (docBody !== null) {
    if (options.initialText?.trim()) {
      docBody = appendToJournalMarkdown(docBody, options.initialText);
    }
  } else {
    docBody = defaultJournalMarkdown(date, options.initialText);
  }

  gitSync.recordEditor(space, { name: user.name, email: user.email });
  const meta = await storage.createPage(
    { space, parentPath: JOURNAL_FOLDER, title: date, kind: 'doc', fileStem: date },
    { docBody },
    options.language,
  );
  gitSync.noteActivity(space);

  return { date, page: meta, created: true };
}

/**
 * Appends `text` (optionally under `## <heading>`) to the given day's journal,
 * creating the page first if it does not exist. Updates live Yjs rooms so open
 * browser tabs see the appended content immediately.
 */
export async function appendJournalEntry(
  space: string,
  user: User,
  options: { date?: string; text: string; heading?: string; language?: string },
): Promise<AppendJournalResponse> {
  const date = options.date ?? todayDateStamp();
  if (!isJournalDate(date)) throw badRequest('date must be a valid YYYY-MM-DD date');
  const text = options.text.trim();
  if (!text) throw badRequest('text is required');

  const existingId = await findJournalIndexId(space, date);
  if (!existingId) {
    // Create the day's journal cleanly with template (if any) and the appended entry.
    let docBody = await readJournalTemplateBody(space, date, user.name);
    if (docBody !== null) {
      docBody = appendToJournalMarkdown(docBody, text, options.heading);
    } else if (options.heading) {
      docBody = appendToJournalMarkdown(defaultJournalMarkdown(date), text, options.heading);
    } else {
      docBody = defaultJournalMarkdown(date, text);
    }

    gitSync.recordEditor(space, { name: user.name, email: user.email });
    const meta = await storage.createPage(
      { space, parentPath: JOURNAL_FOLDER, title: date, kind: 'doc', fileStem: date },
      { docBody },
      options.language,
    );
    gitSync.noteActivity(space);
    return { date, page: meta, created: true };
  }

  const entry = await storage.requireEntry(existingId);
  const role = await session.effectivePageRole(user, entry);
  if (!role || (role !== 'editor' && role !== 'admin')) {
    throw forbidden('editor role required on this journal page');
  }

  const currentBody = await storage.readFreshDocBody(entry.id);
  const nextBody = appendToJournalMarkdown(currentBody, text, options.heading);

  gitSync.recordEditor(space, { name: user.name, email: user.email });
  const updated: PageMeta = await collab.editDocBody(entry.id, nextBody);
  gitSync.noteActivity(space);
  return { date, page: updated, created: false };
}

export interface JournalReadItem {
  date: string;
  pageId: string;
  path: string;
  title: string;
  updatedAt: string;
  markdown: string;
}

/** Reads journal entries with their Markdown bodies for MCP `read_journals`. */
export async function readJournalsRange(
  space: string,
  viewer: PageViewer,
  options: { days?: number; from?: string; to?: string; limit?: number } = {},
): Promise<JournalReadItem[]> {
  if (options.from !== undefined && !isJournalDate(options.from)) {
    throw badRequest('from must be a valid YYYY-MM-DD date');
  }
  if (options.to !== undefined && !isJournalDate(options.to)) {
    throw badRequest('to must be a valid YYYY-MM-DD date');
  }

  const limit = clampJournalLimit(options.limit, 14);
  const today = todayDateStamp();
  const effectiveFrom =
    options.from ?? (options.days !== undefined ? shiftJournalDate(today, -(Math.max(1, Math.min(365, Math.floor(options.days))) - 1)) : undefined);
  const effectiveTo = options.to;

  const list = await listJournals(space, viewer, { limit: MAX_LIST_LIMIT });
  const filtered = list.entries.filter((e) => {
    if (effectiveFrom && e.date < effectiveFrom) return false;
    if (effectiveTo && e.date > effectiveTo) return false;
    return true;
  });

  const sliced = filtered.slice(0, limit);
  const items: JournalReadItem[] = [];
  for (const entry of sliced) {
    const markdown = await storage.readFreshDocBody(entry.pageId);
    items.push({
      date: entry.date,
      pageId: entry.pageId,
      path: entry.path,
      title: entry.title,
      updatedAt: entry.updatedAt,
      markdown,
    });
  }
  return items;
}
