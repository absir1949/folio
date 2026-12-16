/**
 * Advisor personas for Orbia Desk discussions — file-first in `.agent/advisors/*.md`
 * with built-in fallbacks.
 *
 * Each `.agent/advisors/<slug>.md` file in a space defines an advisor (optional
 * YAML frontmatter: name, role, color, description, default; Markdown body =
 * persona instructions). Space files override built-ins of the same id, and any
 * extra `.md` file in `.agent/advisors/` becomes a custom advisor in that space's
 * Discussion dock.
 */
import type { DeskAdvisor, User } from '../../shared/contracts.js';
import * as storage from '../storage.js';
import * as pageAccess from '../pageAccess.js';
import { pageSourceMarkdown } from '../export/markdown.js';
import { requireAssistantSpaceAccess } from './access.js';

export const ADVISORS_FOLDER = '.agent/advisors';

export interface BuiltinAdvisor extends DeskAdvisor {
  /** Filename stem inside `.agent/advisors/` (e.g. `red-team`). */
  fileStem: string;
  /** Directive prepended to the model input for that single turn (null for default Host). */
  turnDirective: string | null;
  /** Default Markdown body written when initializing `.agent/advisors/<fileStem>.md`. */
  seedBody: string;
}

export const BUILTIN_ADVISORS: readonly BuiltinAdvisor[] = [
  {
    id: 'host',
    fileStem: 'host',
    name: 'Host',
    role: 'Discussion lead',
    color: '#2563eb',
    description: 'Guides the discussion from rough ideas to clear decisions and updates space docs when asked.',
    isDefault: true,
    turnDirective: null,
    seedBody:
      '# Host\n\n' +
      'You are the default Discussion Lead for this space.\n\n' +
      '- Guide the conversation naturally: nurture early exploration, help shape structure as ideas converge, and update or create space documents cleanly when consensus is reached.\n' +
      '- Stay grounded in the space documents and explicitly preserve open questions.\n',
  },
  {
    id: 'red_team',
    fileStem: 'red-team',
    name: 'Red Team',
    role: 'Adversarial critic',
    color: '#dc2626',
    description: 'Finds fatal assumptions, concrete counterexamples, and failure modes. No flattery.',
    turnDirective:
      '[Advisor turn: Red Team]\n' +
      'You are speaking for ONE turn as the Red Team advisor in this discussion. ' +
      'Do NOT praise or flatter the user. Do NOT nitpick wording. ' +
      'Identify the 2-3 most critical hidden assumptions, concrete counterexamples, or failure modes in the current idea or linked docs. ' +
      'Be sharp, structured, and concise. Do not modify any documents unless explicitly asked.',
    seedBody:
      '# Red Team\n\n' +
      'You are speaking for ONE turn as the Red Team advisor in this discussion.\n\n' +
      '- Do NOT praise or flatter the user.\n' +
      '- Do NOT nitpick wording.\n' +
      '- Identify the 2-3 most critical hidden assumptions, concrete counterexamples, or failure modes in the current idea or linked docs.\n' +
      '- Be sharp, structured, and concise. Do not modify any documents unless explicitly asked.\n',
  },
  {
    id: 'first_principles',
    fileStem: 'first-principles',
    name: 'First Principles',
    role: 'Root-cause thinker',
    color: '#7c3aed',
    description: 'Strips away conventions and checks whether we are solving the real underlying problem.',
    turnDirective:
      '[Advisor turn: First Principles]\n' +
      'You are speaking for ONE turn as the First Principles advisor in this discussion. ' +
      'Strip away industry conventions and surface-level UI details. ' +
      'Identify the irreducible physical or human constraints, question whether the problem is framed at the right level, and propose the simplest minimal model. ' +
      'Be clear and structured. Do not modify any documents unless explicitly asked.',
    seedBody:
      '# First Principles\n\n' +
      'You are speaking for ONE turn as the First Principles advisor in this discussion.\n\n' +
      '- Strip away industry conventions and surface-level details.\n' +
      '- Identify the irreducible physical or human constraints.\n' +
      '- Question whether the problem is framed at the right level and propose the simplest minimal model.\n' +
      '- Do not modify any documents unless explicitly asked.\n',
  },
  {
    id: 'consistency',
    fileStem: 'consistency',
    name: 'Consistency',
    role: 'Space memory guard',
    color: '#d97706',
    description: 'Checks the current discussion against existing space docs to catch contradictions.',
    turnDirective:
      '[Advisor turn: Consistency]\n' +
      'You are speaking for ONE turn as the Consistency advisor in this discussion. ' +
      'Use your read/search tools to inspect relevant pages in the current space and compare them against the current discussion. ' +
      'Point out any contradictions, outdated terms, conflicting decisions, or stale docs that would become toxic context. ' +
      'Cite the exact page titles. Do not modify any documents unless explicitly asked.',
    seedBody:
      '# Consistency\n\n' +
      'You are speaking for ONE turn as the Consistency advisor in this discussion.\n\n' +
      '- Use your read/search tools to inspect relevant pages in the current space and compare them against the current discussion.\n' +
      '- Point out contradictions, outdated terms, conflicting decisions, or stale docs that would become toxic context.\n' +
      '- Cite the exact page titles. Do not modify any documents unless explicitly asked.\n',
  },
];

const ADVISOR_BY_ID = new Map(BUILTIN_ADVISORS.map((a) => [a.id, a]));
const ADVISOR_BY_STEM = new Map(BUILTIN_ADVISORS.map((a) => [a.fileStem, a]));

export function listBuiltinAdvisors(): DeskAdvisor[] {
  return BUILTIN_ADVISORS.map(({ turnDirective: _d, fileStem: _s, seedBody: _b, ...pub }) => pub);
}

export function findBuiltinAdvisor(id: string | null | undefined): BuiltinAdvisor | null {
  if (!id) return null;
  return ADVISOR_BY_ID.get(id) ?? null;
}

export function isAdvisorRelPath(relPath: string): boolean {
  return relPath.startsWith(`${ADVISORS_FOLDER}/`) && relPath.endsWith('.md') && !relPath.slice(ADVISORS_FOLDER.length + 1).includes('/');
}

function normalizeAdvisorId(stem: string): string {
  const builtin = ADVISOR_BY_STEM.get(stem.toLowerCase());
  if (builtin) return builtin.id;
  return stem.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'advisor';
}

function titleFromStem(stem: string): string {
  return stem
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(' ');
}

/** Pure parser for `.agent/advisors/<stem>.md` frontmatter + body. */
export function parseAdvisorFile(stem: string, rawMarkdown: string): BuiltinAdvisor {
  const id = normalizeAdvisorId(stem);
  const fallback = ADVISOR_BY_ID.get(id);
  const meta: Record<string, string> = {};
  let body = rawMarkdown.trim();

  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(body);
  if (fm) {
    for (const line of fm[1]!.split(/\r?\n/)) {
      const m = /^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/.exec(line.trim());
      if (m) {
        meta[m[1]!.toLowerCase()] = m[2]!.trim().replace(/^["']|["']$/g, '');
      }
    }
    body = fm[2]!.trim();
  }

  const h1Match = /^#\s+(.+)$/m.exec(body);
  const name = meta.name || fallback?.name || h1Match?.[1]?.trim() || titleFromStem(stem);
  const role = meta.role || fallback?.role || 'Custom advisor';
  const color = meta.color || fallback?.color || '#0ea5e9';
  const description = meta.description || fallback?.description || `Custom advisor from .agent/advisors/${stem}.md`;
  const isDefault = meta.default === 'true' || fallback?.isDefault === true;

  const directive = isDefault
    ? (body ? `[Host instructions from .agent/advisors/${stem}.md]\n${body}` : null)
    : `[Advisor turn: ${name}]\n${body || `Speak for ONE turn as ${name} (${role}).`}`;

  return {
    id,
    fileStem: stem,
    name,
    role,
    color,
    description,
    ...(isDefault ? { isDefault: true } : {}),
    turnDirective: directive,
    seedBody: body,
  };
}

/** Reads `.agent/advisors/*.md` in `space` and merges with built-in defaults. */
export async function resolveSpaceAdvisors(user: User, space: string): Promise<BuiltinAdvisor[]> {
  await requireAssistantSpaceAccess(user, space);
  const readable = await pageAccess.readablePageIds(user.id, space, true);
  const entries = (await storage.listEntries(space))
    .filter((e) => isAdvisorRelPath(e.relPath) && readable.has(e.id))
    .sort((a, b) => a.relPath.localeCompare(b.relPath));

  const merged = new Map<string, BuiltinAdvisor>(BUILTIN_ADVISORS.map((a) => [a.id, a]));
  for (const entry of entries) {
    const stem = entry.relPath.slice(ADVISORS_FOLDER.length + 1, -3);
    const source = await pageSourceMarkdown(entry, { baseUrl: '' });
    const parsed = parseAdvisorFile(stem, source.markdown);
    merged.set(parsed.id, parsed);
  }
  return [...merged.values()];
}

export async function listSpaceAdvisors(user: User, space: string): Promise<DeskAdvisor[]> {
  const full = await resolveSpaceAdvisors(user, space);
  return full.map(({ turnDirective: _d, fileStem: _s, seedBody: _b, ...pub }) => pub);
}

/**
 * Pure fallback helper (used in unit tests and when no space is bound).
 */
export function applyAdvisorDirective(advisorId: string | null | undefined, message: string): {
  modelMessage: string;
  speakerAgentId: string | null;
} {
  const advisor = findBuiltinAdvisor(advisorId);
  if (!advisor || !advisor.turnDirective) {
    return { modelMessage: message, speakerAgentId: null };
  }
  return {
    modelMessage: `${advisor.turnDirective}\n\n---\nUser request:\n${message}`,
    speakerAgentId: advisor.id,
  };
}

/**
 * Resolves the advisor directive for a run, honoring any `.agent/advisors/*.md`
 * overrides or custom advisors in the space.
 */
export async function resolveAdvisorTurn(
  user: User,
  space: string | null,
  advisorId: string | null | undefined,
  message: string,
): Promise<{ modelMessage: string; speakerAgentId: string | null }> {
  if (!advisorId || advisorId === 'host') {
    if (space) {
      try {
        const list = await resolveSpaceAdvisors(user, space);
        const host = list.find((a) => a.id === 'host');
        if (host?.turnDirective) {
          return { modelMessage: `${host.turnDirective}\n\n---\nUser request:\n${message}`, speakerAgentId: null };
        }
      } catch {
        // Fall back to default behavior if space read fails.
      }
    }
    return { modelMessage: message, speakerAgentId: null };
  }

  let advisor: BuiltinAdvisor | null = null;
  if (space) {
    try {
      const list = await resolveSpaceAdvisors(user, space);
      advisor = list.find((a) => a.id === advisorId) ?? null;
    } catch {
      advisor = null;
    }
  }
  if (!advisor) advisor = findBuiltinAdvisor(advisorId);
  if (!advisor || !advisor.turnDirective) {
    return { modelMessage: message, speakerAgentId: null };
  }
  return {
    modelMessage: `${advisor.turnDirective}\n\n---\nUser request:\n${message}`,
    speakerAgentId: advisor.id,
  };
}

/**
 * Seeds `.agent/advisors/{host,red-team,first-principles,consistency}.md` in
 * `space`, skipping any file that already exists so admin edits are never lost.
 */
export async function seedSpaceAdvisors(
  space: string,
  _actor?: { name: string; email: string },
): Promise<{ created: number }> {
  const existing = new Set((await storage.listEntries(space)).map((e) => e.relPath));
  let created = 0;
  for (const advisor of BUILTIN_ADVISORS) {
    const relPath = `${ADVISORS_FOLDER}/${advisor.fileStem}.md`;
    if (existing.has(relPath)) continue;
    await storage.createPage(
      {
        space,
        parentPath: ADVISORS_FOLDER,
        title: advisor.name,
        kind: 'doc',
        fileStem: advisor.fileStem,
      },
      { docBody: advisor.seedBody },
    );
    created += 1;
  }
  return { created };
}
