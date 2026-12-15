/**
 * REST routes for Daily Journals (`/api/spaces/:space/journals/*`).
 * Registered in `server/protectedRoutes.ts`. Token writes in review-mode spaces
 * are automatically handled by `refuseTokenWritesInReviewSpaces` because every
 * route starts with `/api/spaces/:space/`.
 */
import type { FastifyInstance } from 'fastify';
import {
  appendJournalBodySchema,
  ensureJournalBodySchema,
} from '../../shared/contracts.js';
import { userViewer } from '../accessSql.js';
import * as session from '../auth/session.js';
import { resolveTextLanguage } from '../serverText.js';
import { parseBody, queryString } from '../validate.js';
import { appendJournalEntry, clampJournalLimit, ensureJournalPage, listJournals } from './service.js';

export function registerJournalRoutes(app: FastifyInstance): void {
  /** GET /api/spaces/:space/journals?before=YYYY-MM-DD&limit=10 */
  app.get('/api/spaces/:space/journals', async (request) => {
    const { space } = request.params as { space: string };
    await session.requireSpaceRole(request, space, 'viewer');
    const before = queryString(request, 'before') || undefined;
    const limit = clampJournalLimit(queryString(request, 'limit'));
    return listJournals(space, userViewer(request.authUser!), { before, limit });
  });

  /** POST /api/spaces/:space/journals/ensure — lazy-create a day's journal page. */
  app.post('/api/spaces/:space/journals/ensure', async (request) => {
    const { space } = request.params as { space: string };
    await session.requireSpaceRole(request, space, 'editor');
    session.requireWriteScope(request);
    const body = parseBody(ensureJournalBodySchema, request.body);
    const user = request.authUser!;
    return ensureJournalPage(space, body.date, user, {
      initialText: body.initialText,
      language: resolveTextLanguage(user.lang, request.headers['accept-language']),
    });
  });

  /** POST /api/spaces/:space/journals/append — append text (or under a heading) to a day's journal. */
  app.post('/api/spaces/:space/journals/append', async (request) => {
    const { space } = request.params as { space: string };
    await session.requireSpaceRole(request, space, 'editor');
    session.requireWriteScope(request);
    const body = parseBody(appendJournalBodySchema, request.body);
    const user = request.authUser!;
    return appendJournalEntry(space, user, {
      date: body.date,
      text: body.text,
      heading: body.heading,
      language: resolveTextLanguage(user.lang, request.headers['accept-language']),
    });
  });
}
