/**
 * Built-in advisor personas for Orbia Desk discussions.
 *
 * Advisors sit quietly in a discussion until explicitly called (`advisorId`).
 * The default Host leads the discussion; specialist advisors speak for a single
 * turn using their persona directive and then hand the floor back to Host.
 */
import type { DeskAdvisor } from '../../shared/contracts.js';

export interface BuiltinAdvisor extends DeskAdvisor {
  /** Directive prepended to the model input for that single turn (null for default Host). */
  turnDirective: string | null;
}

export const BUILTIN_ADVISORS: readonly BuiltinAdvisor[] = [
  {
    id: 'host',
    name: 'Host',
    role: 'Discussion lead',
    color: '#2563eb',
    description: 'Guides the discussion from rough ideas to clear decisions and updates space docs when asked.',
    isDefault: true,
    turnDirective: null,
  },
  {
    id: 'red_team',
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
  },
  {
    id: 'first_principles',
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
  },
  {
    id: 'consistency',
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
  },
];

const ADVISOR_BY_ID = new Map(BUILTIN_ADVISORS.map((a) => [a.id, a]));

export function listBuiltinAdvisors(): DeskAdvisor[] {
  return BUILTIN_ADVISORS.map(({ turnDirective: _d, ...pub }) => pub);
}

export function findBuiltinAdvisor(id: string | null | undefined): BuiltinAdvisor | null {
  if (!id) return null;
  return ADVISOR_BY_ID.get(id) ?? null;
}

/**
 * Wraps the user's message with the advisor's single-turn persona directive
 * when a non-default advisor is selected. Returns the original message untouched
 * for the default Host or unknown ids.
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
